//! The run export (owner decision OD36): one run, one seed, one arm written as data for an evaluator
//! that never sees the engine. The format, `skein-run-export-v1`, is fixed outside this repository: a
//! header, one tick record per exported tick, and an end record, each one JSON line.
//!
//! This module builds the records from a `&Sim` after each step, and keeps only what a record needs
//! from earlier steps: the station's renames and fleet changes since the last record. Observation
//! only: nothing here changes the simulation, nothing is added to its state, and no metric is
//! computed. The writing is the CLI's (`skein export-run`), so the engine stays free of I/O.

use crate::channel::{Outcome, PayloadKind};
use crate::handoff::not_a_ridge_world;
use crate::scenario::ChannelKind;
use crate::sim::Sim;
use crate::testworld::RIDGE_CREST_E;
use crate::vehicles;
use serde::Serialize;
use skein_autonomy::custody::track_priority;
use skein_autonomy::{Duty, FleetEntry};
use skein_model::linalg::{Mat2, Mat4};
use skein_model::msg::{GROUND_STATION, NodeId, TrackId};
use std::collections::BTreeMap;

/// The format's name and version, the header's `format`.
pub const EXPORT_FORMAT: &str = "skein-run-export-v1";

/// Why an export cannot go on: a value the format cannot hold, or a run observed out of order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExportError(pub String);

impl std::fmt::Display for ExportError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ExportError {}

/// A point `[e, n]`, m.
pub type Point = [f64; 2];
/// A track identity `[origin, seq]`.
pub type Ident = [u32; 2];

fn ident(id: TrackId) -> Ident {
    [id.origin, id.seq]
}

/// What a run export is of, beyond the simulation itself: the CLI's flags.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunInfo {
    /// The scenario file's name, without its directory, so the export does not depend on where it ran.
    pub file: String,
    /// The paired arm (`Arm::name` in the CLI); `None` for the scenario as written.
    pub arm: Option<String>,
    /// The ticks the run steps: its last tick.
    pub ticks: u64,
    /// The export cadence: records for the ticks divisible by it, at least 1.
    pub every: u64,
    /// Whether the records list each receiver's outcome (the OD36 delivery log, `--deliveries true`); the caller turns the
    /// sim's log on with it.
    pub deliveries: bool,
}

/// The terrain tile's grid as its files hold it: the header's numbers and the raw height bytes,
/// base64. The CLI reads them from the tile's files; the engine's own heights are decoded and are
/// never re-quantized here.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TerrainGrid {
    pub cols: u32,
    pub rows: u32,
    pub cell_m: f64,
    pub height_scale_m: f64,
    pub height_offset_m: f64,
    pub heights_b64: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ScenarioName {
    pub name: String,
    pub file: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Mast {
    pub height_m: f64,
    pub up_at_s: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Station {
    pub id: NodeId,
    pub e: f64,
    pub n: f64,
    pub mast: Option<Mast>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Area {
    pub name: String,
    pub priority: f64,
    pub polygon: Vec<Point>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct SensorConstants {
    pub max_range_m: f64,
    pub min_depression_deg: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct TrackingConstants {
    pub station_drop_s: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct RadioConstants {
    pub contact_s: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Params {
    pub sensor: SensorConstants,
    pub tracking: TrackingConstants,
    pub radio: RadioConstants,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Cut {
    pub nodes: Vec<NodeId>,
    pub from_s: f64,
    pub to_s: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Edge {
    pub a: u32,
    pub b: u32,
    pub points: Vec<Point>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Roads {
    pub nodes: Vec<Point>,
    pub edges: Vec<Edge>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RidgeCrest {
    pub points: Vec<Point>,
}

/// The export's first line (format §3).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ExportHeader {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub format: &'static str,
    pub engine_version: &'static str,
    pub scenario: ScenarioName,
    pub seed: u64,
    pub arm: Option<String>,
    pub channel: ChannelKind,
    pub tick_hz: u32,
    pub ticks: u64,
    pub every: u64,
    pub station: Station,
    pub drones: Vec<NodeId>,
    pub fleet_groups: Vec<Vec<NodeId>>,
    pub vehicles: Vec<u32>,
    pub areas: Vec<Area>,
    pub params: Params,
    pub link_cuts: Vec<Cut>,
    pub roads: Roads,
    pub terrain: TerrainGrid,
    pub ridge_crest: Option<RidgeCrest>,
}

/// A vehicle's truth at the end of a tick (format §4.1).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Vehicle {
    pub id: u32,
    pub e: f64,
    pub n: f64,
    pub u: f64,
    pub ve: f64,
    pub vn: f64,
    pub heading_deg: f64,
    pub edge: u32,
    pub dwelling: bool,
}

/// Whether a drone holds its slot or is handing it over (make-before-break).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SlotKind {
    Custody,
    Handover,
}

/// The slot a drone holds by its own state, with its own estimate of the held track.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct DroneDuty {
    pub kind: SlotKind,
    pub track: Ident,
    pub slot: u8,
    pub e: Option<f64>,
    pub n: Option<f64>,
    pub cov: Option<Mat2>,
    pub to: Option<NodeId>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Drone {
    pub id: NodeId,
    pub e: f64,
    pub n: f64,
    pub u: f64,
    pub duty: Option<DroneDuty>,
}

/// An operator track at the ground station (format §4.2).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct OperatorTrack {
    pub id: Ident,
    pub number: u32,
    pub e: f64,
    pub n: f64,
    pub ve: f64,
    pub vn: f64,
    pub cov: Mat4,
    pub meas_tick: u64,
    pub slots: u8,
    pub high: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Rename {
    pub tick: u64,
    pub old: Ident,
    pub new: Ident,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Link {
    pub drone: NodeId,
    pub track: Ident,
    pub kind: SlotKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct HeldSlot {
    pub track: Ident,
    pub slot: u8,
    pub e: f64,
    pub n: f64,
    pub handover: bool,
}

/// A drone's entry in the station's fleet knowledge, whole, as it changed.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct FleetUpdate {
    pub id: NodeId,
    pub reported_tick: u64,
    pub received_tick: u64,
    pub heard_station: Option<u64>,
    pub held: Option<HeldSlot>,
}

/// One exported tick (format §4).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TickRecord {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub tick: u64,
    pub vehicles: Vec<Vehicle>,
    pub drones: Vec<Drone>,
    pub detected: Vec<u32>,
    pub tracks: Vec<OperatorTrack>,
    pub renames: Vec<Rename>,
    pub links: Vec<Link>,
    pub fleet_updates: Vec<FleetUpdate>,
    /// Each receiver's outcome for each message since the record before, in delivery order. Present only with
    /// `--deliveries true`; without it the line is the format as the strict reader knows it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deliveries: Option<Vec<DeliveryRecord>>,
}

/// One receiver's outcome for one message, at the tick of the step that delivered it (the OD36 delivery log).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DeliveryRecord {
    pub tick: u64,
    pub from: NodeId,
    pub seq: u32,
    pub sent_tick: u64,
    pub kind: PayloadKind,
    pub version: Option<u64>,
    pub to: NodeId,
    pub outcome: Outcome,
    pub hops: u32,
}

/// The export's last line (format §5).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct EndRecord {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub records: u64,
    pub last_tick: u64,
    pub final_digest: String,
}

/// A heading in radians, clockwise from north in [−π, π] as `Vec2::heading` gives it (`atan2` returns
/// −π for a −0 east and a negative north; both ±π are 180), in degrees in [0, 360): times 180/π, plus
/// 360 when negative. No float remainder.
pub fn heading_deg(rad: f64) -> f64 {
    let deg = rad * (180.0 / core::f64::consts::PI);
    let deg = if deg < 0.0 { deg + 360.0 } else { deg };
    // A negative angle too small to move 360 rounds up to it exactly, which is north; `+ 0.0` turns
    // −0 into 0.
    if deg >= 360.0 { 0.0 } else { deg + 0.0 }
}

/// The first value a record holds that is not finite, by the field that holds it: serde_json would
/// write it as `null` without complaint, and the format holds no NaN or infinity.
struct Finite {
    at: String,
    bad: Option<(String, f64)>,
}

impl Finite {
    fn new(at: String) -> Self {
        Self { at, bad: None }
    }

    /// `x`, noting `field` if it is the first non-finite value seen.
    fn num(&mut self, x: f64, field: impl FnOnce() -> String) -> f64 {
        if !x.is_finite() && self.bad.is_none() {
            self.bad = Some((field(), x));
        }
        x
    }

    fn nums<const N: usize>(&mut self, xs: [f64; N], field: impl Fn() -> String) -> [f64; N] {
        for x in xs {
            self.num(x, &field);
        }
        xs
    }

    fn matrix<const N: usize>(
        &mut self,
        m: [[f64; N]; N],
        field: impl Fn() -> String,
    ) -> [[f64; N]; N] {
        for row in m {
            self.nums(row, &field);
        }
        m
    }

    fn done(self) -> Result<(), ExportError> {
        match self.bad {
            None => Ok(()),
            Some((field, x)) => Err(ExportError(format!(
                "{}: {field} is {x}; the format holds no NaN or infinity",
                self.at
            ))),
        }
    }
}

/// The header of `sim`'s run, before its first step (format §3). `terrain` is the run's tile as its
/// files hold it; a grid other than the run's own is refused.
pub fn header(sim: &Sim, run: &RunInfo, terrain: TerrainGrid) -> Result<ExportHeader, ExportError> {
    let b = sim.bundle();
    let sc = &b.scenario;
    let t = &b.terrain;
    if (terrain.cols, terrain.rows, terrain.cell_m) != (t.cols(), t.rows(), t.cell_m()) {
        return Err(ExportError(format!(
            "the terrain files hold a {} × {} grid at {} m, but the run's tile is {} × {} at {} m",
            terrain.cols,
            terrain.rows,
            terrain.cell_m,
            t.cols(),
            t.rows(),
            t.cell_m()
        )));
    }
    let mut fin = Finite::new("header".to_owned());
    let mut points = |what: &str, ps: &mut dyn Iterator<Item = skein_model::geom::Vec2>| {
        ps.map(|p| fin.nums([p.e, p.n], || what.to_owned()))
            .collect::<Vec<Point>>()
    };
    let mut first = 0u32;
    let fleet_groups = (sc.fleet.groups().iter())
        .map(|g| {
            let ids = (first + 1..=first + g.count).collect();
            first += g.count;
            ids
        })
        .collect();
    let areas = (sc.areas.iter())
        .map(|a| Area {
            name: a.name.clone(),
            priority: a.priority,
            polygon: points("areas.polygon", &mut a.polygon.iter().copied()),
        })
        .collect();
    let road_nodes = points("roads.nodes", &mut b.roads.nodes().iter().copied());
    let edges = (b.roads.edges().iter())
        .map(|e| Edge {
            a: e.a,
            b: e.b,
            points: points("roads.edges.points", &mut e.points().iter().copied()),
        })
        .collect();
    for a in &sc.areas {
        fin.num(a.priority, || "areas.priority".to_owned());
    }
    let ridge_crest = not_a_ridge_world(b).is_none().then(|| RidgeCrest {
        points: vec![
            [RIDGE_CREST_E, 0.0],
            [RIDGE_CREST_E, f64::from(t.rows() - 1) * t.cell_m()],
        ],
    });
    let gs = sim.mission().ground_station;
    let header = ExportHeader {
        kind: "header",
        format: EXPORT_FORMAT,
        engine_version: crate::ENGINE_VERSION,
        scenario: ScenarioName {
            name: sc.name.clone(),
            file: run.file.clone(),
        },
        seed: sim.seed(),
        arm: run.arm.clone(),
        channel: sc.channel,
        tick_hz: sim.tick_hz(),
        ticks: run.ticks,
        every: run.every,
        station: Station {
            id: GROUND_STATION,
            e: fin.num(gs.e, || "station.e".to_owned()),
            n: fin.num(gs.n, || "station.n".to_owned()),
            mast: sc.mast.map(|m| Mast {
                height_m: fin.num(m.height_m, || "station.mast.height_m".to_owned()),
                up_at_s: fin.num(m.up_at_s, || "station.mast.up_at_s".to_owned()),
            }),
        },
        drones: sim.drones().iter().map(|d| d.id).collect(),
        fleet_groups,
        vehicles: (0..sim.vehicles().len() as u32).collect(),
        areas,
        params: Params {
            sensor: SensorConstants {
                max_range_m: fin.num(sc.sensor.max_range_m, || {
                    "params.sensor.max_range_m".to_owned()
                }),
                min_depression_deg: fin.num(sc.sensor.min_depression_deg, || {
                    "params.sensor.min_depression_deg".to_owned()
                }),
            },
            tracking: TrackingConstants {
                station_drop_s: fin.num(sc.tracking.station_drop_s, || {
                    "params.tracking.station_drop_s".to_owned()
                }),
            },
            radio: RadioConstants {
                contact_s: fin.num(sc.radio.contact_s, || "params.radio.contact_s".to_owned()),
            },
        },
        link_cuts: (sc.link_cuts.iter())
            .map(|c| Cut {
                nodes: c.nodes.clone(),
                from_s: fin.num(c.from_s, || "link_cuts.from_s".to_owned()),
                to_s: fin.num(c.to_s, || "link_cuts.to_s".to_owned()),
            })
            .collect(),
        roads: Roads {
            nodes: road_nodes,
            edges,
        },
        terrain: TerrainGrid {
            cell_m: fin.num(terrain.cell_m, || "terrain.cell_m".to_owned()),
            height_scale_m: fin.num(terrain.height_scale_m, || {
                "terrain.height_scale_m".to_owned()
            }),
            height_offset_m: fin.num(terrain.height_offset_m, || {
                "terrain.height_offset_m".to_owned()
            }),
            ..terrain
        },
        ridge_crest,
    };
    fin.done()?;
    Ok(header)
}

/// What an export carries from step to step: the station's renames and fleet changes since the last
/// record, each with the tick of the step it was made in, and the fleet as of the latest step.
#[derive(Clone, Debug)]
pub struct Exporter {
    every: u64,
    ticks: u64,
    /// The tick of the latest step observed; 0 before the first.
    tick: u64,
    /// The station's fleet entries as of the latest step observed.
    fleet: BTreeMap<NodeId, FleetEntry>,
    renames: Vec<Rename>,
    updates: Vec<FleetUpdate>,
    /// The delivery log's outcomes since the last record; `None` when the export carries none.
    deliveries: Option<Vec<DeliveryRecord>>,
    records: u64,
    last_tick: u64,
}

impl Exporter {
    /// An export of a run from tick 0. Refused: `every` 0; a cadence longer than the run, whose
    /// export would hold no tick record and so no last record's tick; and a cadence that does not
    /// divide the run, whose changes after the last record would be written nowhere, though the
    /// format lists each change exactly once.
    pub fn new(run: &RunInfo) -> Result<Self, ExportError> {
        if run.every == 0 {
            return Err(ExportError("the export cadence must be at least 1".into()));
        }
        if run.every > run.ticks {
            return Err(ExportError(format!(
                "an export every {} ticks of a {}-tick run would hold no tick record",
                run.every, run.ticks
            )));
        }
        if !run.ticks.is_multiple_of(run.every) {
            return Err(ExportError(format!(
                "an export every {} ticks of a {}-tick run would drop the changes after its last \
                 record, at tick {}: the cadence must divide the run",
                run.every,
                run.ticks,
                run.ticks / run.every * run.every
            )));
        }
        Ok(Self {
            every: run.every,
            ticks: run.ticks,
            tick: 0,
            fleet: BTreeMap::new(),
            renames: Vec::new(),
            updates: Vec::new(),
            deliveries: run.deliveries.then(Vec::new),
            records: 0,
            last_tick: 0,
        })
    }

    /// Observe the step `sim` has just taken, which must be the step after the one observed last:
    /// gather its renames and fleet changes, and return its tick record when its tick is a multiple
    /// of `every`. Every step is observed, so the records between carry every change.
    pub fn observe(&mut self, sim: &Sim) -> Result<Option<TickRecord>, ExportError> {
        let t = sim.tick();
        if t != self.tick + 1 {
            return Err(ExportError(format!(
                "tick {t} observed after tick {}: every step must be observed",
                self.tick
            )));
        }
        if t > self.ticks {
            return Err(ExportError(format!(
                "tick {t} is past the export's last tick, {}",
                self.ticks
            )));
        }
        self.tick = t;
        let station = &sim.state.station;
        self.renames.extend(
            (station.picture_renames().iter()).map(|&(old, new)| Rename {
                tick: t,
                old: ident(old),
                new: ident(new),
            }),
        );
        self.observe_fleet(sim.station_fleet(), t)?;
        if let Some(buffer) = self.deliveries.as_mut() {
            buffer.extend(sim.deliveries().iter().map(|d| DeliveryRecord {
                tick: t,
                from: d.from,
                seq: d.seq,
                sent_tick: d.sent_tick,
                kind: d.kind,
                version: d.version,
                to: d.to,
                outcome: d.outcome,
                hops: d.hops,
            }));
        }
        if !t.is_multiple_of(self.every) {
            return Ok(None);
        }
        let record = self.record(sim, t)?;
        self.records += 1;
        self.last_tick = t;
        Ok(Some(record))
    }

    /// Note each fleet entry that differs from the one seen at the step before, as a change the
    /// station took in at tick `t`.
    fn observe_fleet(
        &mut self,
        fleet: &BTreeMap<NodeId, FleetEntry>,
        t: u64,
    ) -> Result<(), ExportError> {
        if let Some(id) = self.fleet.keys().find(|id| !fleet.contains_key(id)) {
            return Err(ExportError(format!(
                "tick {t}: the station's fleet no longer holds drone {id}, and the format cannot \
                 remove an entry"
            )));
        }
        let mut fin = Finite::new(format!("tick {t}"));
        for (&id, entry) in fleet {
            if self.fleet.get(&id) == Some(entry) {
                continue;
            }
            let field = move || format!("fleet_updates id {id} held");
            self.updates.push(FleetUpdate {
                id,
                reported_tick: entry.reported_tick,
                received_tick: t,
                heard_station: entry.heard_station,
                held: entry.held.map(|h| HeldSlot {
                    track: ident(h.slot.track),
                    slot: h.slot.index,
                    e: fin.num(h.pos.e, field),
                    n: fin.num(h.pos.n, field),
                    handover: h.handover,
                }),
            });
            self.fleet.insert(id, *entry);
        }
        fin.done()
    }

    /// The fleet changes since the last record, by drone and, for one drone, in the order made.
    fn take_updates(&mut self) -> Vec<FleetUpdate> {
        // A stable sort: one drone's changes keep the order they were made in.
        self.updates.sort_by_key(|u| u.id);
        std::mem::take(&mut self.updates)
    }

    fn record(&mut self, sim: &Sim, t: u64) -> Result<TickRecord, ExportError> {
        let b = sim.bundle();
        let mut fin = Finite::new(format!("tick {t}"));
        let vehicles = (sim.vehicles().iter().enumerate())
            .map(|(i, v)| {
                let (p, heading) = vehicles::pose(v, &b.roads, &b.terrain);
                let vel = vehicles::velocity(v, &b.roads);
                let field = |f: &'static str| move || format!("vehicles id {i} {f}");
                Vehicle {
                    id: i as u32,
                    e: fin.num(p.e, field("e")),
                    n: fin.num(p.n, field("n")),
                    u: fin.num(p.u, field("u")),
                    ve: fin.num(vel.e, field("ve")),
                    vn: fin.num(vel.n, field("vn")),
                    heading_deg: fin.num(heading_deg(heading), field("heading_deg")),
                    edge: v.edge,
                    dwelling: v.dwell_s > 0.0,
                }
            })
            .collect();
        let mut drones = Vec::with_capacity(sim.drones().len());
        for d in sim.drones() {
            let id = d.id;
            let field = |f: &'static str| move || format!("drones id {id} {f}");
            let duty = d.brain.custody().and_then(|c| {
                let (kind, slot, to) = match c.duty() {
                    Duty::Custody { slot, .. } => (SlotKind::Custody, slot, None),
                    Duty::Handover { slot, to, .. } => (SlotKind::Handover, slot, Some(to)),
                    Duty::Search { .. } => return None,
                };
                let est = c.perception().track(slot.track).map(|tr| &tr.est);
                Some(DroneDuty {
                    kind,
                    track: ident(slot.track),
                    slot: slot.index,
                    e: est.map(|est| fin.num(est.x[0], field("duty.e"))),
                    n: est.map(|est| fin.num(est.x[1], field("duty.n"))),
                    cov: est.map(|est| fin.matrix(est.pos_cov(), field("duty.cov"))),
                    to,
                })
            });
            drones.push(Drone {
                id,
                e: fin.num(d.kin.pos.e, field("e")),
                n: fin.num(d.kin.pos.n, field("n")),
                u: fin.num(d.kin.pos.u, field("u")),
                duty,
            });
        }
        let detected = (sim.detected().iter().enumerate())
            .filter(|&(_, &seen)| seen)
            .map(|(i, _)| i as u32)
            .collect();
        let station = &sim.state.station;
        let (intent, ledger) = (station.intent(), station.ledger());
        let custody = &b.scenario.custody;
        let mut tracks = Vec::with_capacity(sim.operator_picture().len());
        for tr in sim.operator_picture() {
            let field = |f: &'static str| move || format!("tracks {:?} {f}", ident(tr.id));
            let number = ledger.number(tr.id).ok_or_else(|| {
                ExportError(format!(
                    "tick {t}: operator track {:?} has no station number",
                    ident(tr.id)
                ))
            })?;
            // The slots as the TRACK layer counts them (`write_operator_tracks`): the station's intent
            // and estimate through the drones' own slot rule.
            let (_, slots) =
                track_priority(intent, &sim.mission().areas, custody, tr.id, tr.est.pos());
            let [e, n, ve, vn] = fin.nums(tr.est.x, field("e, n, ve, vn"));
            tracks.push(OperatorTrack {
                id: ident(tr.id),
                number,
                e,
                n,
                ve,
                vn,
                cov: fin.matrix(tr.est.p, field("cov")),
                meas_tick: tr.meas_tick,
                slots,
                // A known limit: `skein export-run` takes no operator inputs, so `high` is always false there.
                high: intent.is_high(tr.id),
            });
        }
        // `Sim::custody_holders`, the one function behind the LINK layer: the station's custody links
        // (M2 §9), each drone it hears whose last heartbeat's slot matched an operator track.
        let links = (sim.custody_holders())
            .map(|(drone, id, handover)| Link {
                drone,
                track: ident(id),
                kind: if handover {
                    SlotKind::Handover
                } else {
                    SlotKind::Custody
                },
            })
            .collect();
        fin.done()?;
        Ok(TickRecord {
            kind: "tick",
            tick: t,
            vehicles,
            drones,
            detected,
            tracks,
            renames: std::mem::take(&mut self.renames),
            links,
            fleet_updates: self.take_updates(),
            deliveries: self.deliveries.as_mut().map(std::mem::take),
        })
    }

    /// The end record after the run's last step (format §5). A run stopped short of its `ticks`, or
    /// stepped past them, is refused.
    pub fn end(&self, sim: &Sim) -> Result<EndRecord, ExportError> {
        if sim.tick() != self.ticks {
            return Err(ExportError(format!(
                "the run is at tick {}, but the export is of {} ticks",
                sim.tick(),
                self.ticks
            )));
        }
        Ok(EndRecord {
            kind: "end",
            records: self.records,
            last_tick: self.last_tick,
            final_digest: sim.digest_hex(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scenario::{LinkCut, ScenarioBundle};
    use crate::testworld::radio_crossing_bundle;
    use core::f64::consts::{FRAC_PI_2, PI};
    use skein_autonomy::station::Contact;
    use skein_model::geom::{Vec2, Vec3};
    use skein_model::msg::{Held, SlotId};
    use skein_model::view::Activity;
    use std::sync::Arc;

    fn run(every: u64, ticks: u64) -> RunInfo {
        RunInfo {
            file: "cut.json".to_owned(),
            arm: None,
            ticks,
            every,
            deliveries: false,
        }
    }

    /// Crossing on the radio, drones 5 and 6 cut from the rest over [10, 20) s, 30 s long: within 300
    /// ticks of seed 1 the station renames tracks at ticks off a 7-tick cadence (the first at 211), and
    /// drones hand tracks over.
    fn cut_world() -> ScenarioBundle {
        let mut b = radio_crossing_bundle(vec![LinkCut {
            nodes: vec![5, 6],
            from_s: 10.0,
            to_s: 20.0,
        }]);
        b.scenario.duration_s = 30.0;
        b
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-12
    }

    #[test]
    fn headings_become_degrees_clockwise_from_north_in_0_to_360() {
        // Kills a heading left in radians (90° would read 1.57) and one left in (−180, 180] (west
        // would read −90).
        for (rad, deg) in [
            (0.0, 0.0),
            (FRAC_PI_2, 90.0),
            (PI, 180.0),
            (-FRAC_PI_2, 270.0),
            (Vec2::new(-1.0, -1.0).heading(), 225.0),
            (Vec2::new(-1.0, 1.0).heading(), 315.0),
        ] {
            assert!(
                close(heading_deg(rad), deg),
                "{rad} rad: {}",
                heading_deg(rad)
            );
        }
        // A negative angle too small to move 360 rounds up to 360 exactly, which is north: 0. And −0 is 0.
        assert_eq!(heading_deg(-1e-17).to_bits(), 0.0f64.to_bits());
        assert_eq!(heading_deg(-0.0).to_bits(), 0.0f64.to_bits());
        for k in -1000..=1000 {
            let h = heading_deg(PI * f64::from(k) / 1000.0);
            assert!((0.0..360.0).contains(&h), "{k}: {h}");
        }
    }

    #[test]
    fn a_value_that_is_not_finite_is_refused_naming_the_tick_and_the_field() {
        // Kills NaN written as `null`: serde_json writes a non-finite f64 as `null` without complaint.
        let b = Arc::new(cut_world());
        let mut sim = Sim::new(Arc::clone(&b), 1);
        let mut ex = Exporter::new(&run(1, 10)).unwrap();
        sim.step();
        sim.state.drones[1].kin.pos.u = f64::NAN;
        assert_eq!(
            ex.observe(&sim).unwrap_err().0,
            "tick 1: drones id 2 u is NaN; the format holds no NaN or infinity"
        );
        // A vehicle driving infinitely fast has no finite velocity.
        let mut sim = Sim::new(Arc::clone(&b), 1);
        let mut ex = Exporter::new(&run(1, 10)).unwrap();
        sim.step();
        sim.state.vehicles[0].speed = f64::INFINITY;
        let err = ex.observe(&sim).unwrap_err().0;
        assert!(err.starts_with("tick 1: vehicles id 0 v"), "{err}");
        // The header's numbers too: an area vertex.
        let mut poisoned = cut_world();
        poisoned.scenario.areas = vec![skein_model::mission::MissionArea {
            name: "A".to_owned(),
            priority: 1.0,
            polygon: vec![
                Vec2::new(0.0, 0.0),
                Vec2::new(f64::NAN, 1.0),
                Vec2::new(1.0, 1.0),
            ],
        }];
        let sim = Sim::new(Arc::new(poisoned), 1);
        let t = &sim.bundle().terrain;
        let grid = TerrainGrid {
            cols: t.cols(),
            rows: t.rows(),
            cell_m: t.cell_m(),
            height_scale_m: 0.1,
            height_offset_m: 400.0,
            heights_b64: String::new(),
        };
        assert_eq!(
            header(&sim, &run(1, 10), grid).unwrap_err().0,
            "header: areas.polygon is NaN; the format holds no NaN or infinity"
        );
    }

    fn entry(reported_tick: u64, handover: bool) -> FleetEntry {
        FleetEntry {
            pos: Vec3 {
                e: 1.0,
                n: 2.0,
                u: 3.0,
            },
            vel: Vec3::ZERO,
            reported_tick,
            activity: Activity::Custody,
            held: Some(Held {
                slot: SlotId {
                    track: TrackId { origin: 2, seq: 5 },
                    index: 1,
                },
                pos: Vec2::new(10.0, 20.0),
                handover,
            }),
            heard_station: Some(reported_tick - 3),
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        }
    }

    #[test]
    fn a_fleet_entry_is_updated_whenever_its_content_changes_even_under_the_same_report_tick() {
        // Kills an update emitted only when `reported_tick` changes, and one emitted at every step.
        let mut ex = Exporter::new(&run(1, 100)).unwrap();
        let fleet = |e: FleetEntry| BTreeMap::from([(3, e)]);
        ex.observe_fleet(&fleet(entry(10, false)), 11).unwrap();
        ex.observe_fleet(&fleet(entry(10, false)), 12).unwrap();
        ex.observe_fleet(&fleet(entry(10, true)), 13).unwrap();
        let update = |received_tick, handover| FleetUpdate {
            id: 3,
            reported_tick: 10,
            received_tick,
            heard_station: Some(7),
            held: Some(HeldSlot {
                track: [2, 5],
                slot: 1,
                e: 10.0,
                n: 20.0,
                handover,
            }),
        };
        assert_eq!(ex.take_updates(), vec![update(11, false), update(13, true)]);
        ex.observe_fleet(&fleet(entry(10, true)), 14).unwrap();
        assert_eq!(ex.take_updates(), vec![], "each change once");
    }

    #[test]
    fn fleet_changes_between_records_come_by_drone_and_each_drones_in_the_order_made() {
        // Kills updates left in the order seen, and one change per drone kept of several.
        let mut ex = Exporter::new(&run(25, 100)).unwrap();
        ex.observe_fleet(&BTreeMap::from([(2, entry(10, false))]), 11)
            .unwrap();
        let both = BTreeMap::from([(1, entry(12, false)), (2, entry(10, false))]);
        ex.observe_fleet(&both, 13).unwrap();
        let both = BTreeMap::from([(1, entry(12, false)), (2, entry(20, false))]);
        ex.observe_fleet(&both, 21).unwrap();
        let got: Vec<(NodeId, u64, u64)> = (ex.take_updates().iter())
            .map(|u| (u.id, u.reported_tick, u.received_tick))
            .collect();
        assert_eq!(got, [(1, 12, 13), (2, 10, 11), (2, 20, 21)]);
    }

    #[test]
    fn a_fleet_entry_the_station_no_longer_holds_is_refused() {
        let mut ex = Exporter::new(&run(1, 100)).unwrap();
        let both = BTreeMap::from([(1, entry(12, false)), (2, entry(10, false))]);
        ex.observe_fleet(&both, 13).unwrap();
        assert_eq!(
            ex.observe_fleet(&BTreeMap::from([(1, entry(12, false))]), 14)
                .unwrap_err()
                .0,
            "tick 14: the station's fleet no longer holds drone 2, and the format cannot remove an entry"
        );
    }

    #[test]
    fn an_export_observes_every_step_to_its_last_tick_and_no_further() {
        assert_eq!(
            Exporter::new(&run(0, 3)).unwrap_err().0,
            "the export cadence must be at least 1"
        );
        assert_eq!(
            Exporter::new(&run(7, 6)).unwrap_err().0,
            "an export every 7 ticks of a 6-tick run would hold no tick record"
        );
        // A cadence that does not divide the run would drop the changes after its last record, which
        // the format lists exactly once (the controller's M-4 ruling). Kills that refusal turned off.
        for ticks in [20, 22] {
            assert_eq!(
                Exporter::new(&run(7, ticks)).unwrap_err().0,
                format!(
                    "an export every 7 ticks of a {ticks}-tick run would drop the changes after \
                     its last record, at tick {}: the cadence must divide the run",
                    ticks / 7 * 7
                )
            );
        }
        for ticks in [7, 21] {
            assert!(Exporter::new(&run(7, ticks)).is_ok(), "{ticks} ticks");
        }
        let b = Arc::new(cut_world());
        let mut sim = Sim::new(Arc::clone(&b), 1);
        let mut ex = Exporter::new(&run(2, 4)).unwrap();
        sim.step();
        assert_eq!(ex.observe(&sim).unwrap(), None);
        sim.step();
        assert_eq!(ex.observe(&sim).unwrap().map(|r| r.tick), Some(2));
        assert_eq!(
            ex.end(&sim).unwrap_err().0,
            "the run is at tick 2, but the export is of 4 ticks"
        );
        sim.step();
        assert_eq!(ex.observe(&sim).unwrap(), None);
        sim.step();
        assert_eq!(ex.observe(&sim).unwrap().map(|r| r.tick), Some(4));
        let end = ex.end(&sim).unwrap();
        assert_eq!(
            (end.records, end.last_tick, end.final_digest),
            (2, 4, sim.digest_hex())
        );
        sim.step();
        assert_eq!(
            ex.observe(&sim).unwrap_err().0,
            "tick 5 is past the export's last tick, 4"
        );
        // A step left unobserved would lose its renames and fleet changes.
        let mut ex = Exporter::new(&run(1, 10)).unwrap();
        assert_eq!(
            ex.observe(&sim).unwrap_err().0,
            "tick 5 observed after tick 0: every step must be observed"
        );
    }

    #[test]
    fn the_last_tick_of_a_dwell_is_at_rest_and_not_dwelling() {
        // On the step a dwell runs out, `dwell_s` reaches 0 with the vehicle still at rest: it is no
        // longer dwelling (the evaluator splits its samples by this flag). Kills `dwelling` read from a
        // zero speed (review M-2's R12), and inverted or never true (R10, R11).
        let b = Arc::new(cut_world());
        let mut sim = Sim::new(Arc::clone(&b), 1);
        let mut ex = Exporter::new(&run(1, 10)).unwrap();
        sim.state.vehicles[0].dwell_s = 0.05;
        sim.step();
        let r = ex.observe(&sim).unwrap().unwrap();
        let v = &sim.vehicles()[0];
        assert_eq!((v.dwell_s, v.speed), (0.0, 0.0));
        assert!(!r.vehicles[0].dwelling, "the dwell is over, at rest");
        sim.state.vehicles[0].dwell_s = 5.0;
        sim.step();
        let r = ex.observe(&sim).unwrap().unwrap();
        assert!(r.vehicles[0].dwelling);
    }

    #[test]
    fn records_read_the_sim_after_each_step() {
        // Every tick of 294 (42 × 7) on the cut world: links through `custody_holders`, each drone's
        // duty from its own brain, detections, station numbers and slots, and the step's renames. Beside
        // it, an export at a 7-tick cadence holds the same state at its ticks and the renames of every
        // step since its last record. Kills renames read only at record ticks (the first is at tick 211).
        let b = Arc::new(cut_world());
        let mut sim = Sim::new(Arc::clone(&b), 1);
        let (mut ex, mut ex7) = (
            Exporter::new(&run(1, 294)).unwrap(),
            Exporter::new(&run(7, 294)).unwrap(),
        );
        let mut renames = Vec::new();
        let (mut renames_off_cadence, mut handovers, mut links) = (0, 0, 0);
        for _ in 0..294 {
            sim.step();
            let t = sim.tick();
            let step: Vec<Rename> = (sim.state.station.picture_renames().iter())
                .map(|&(old, new)| Rename {
                    tick: t,
                    old: ident(old),
                    new: ident(new),
                })
                .collect();
            renames_off_cadence += if t.is_multiple_of(7) { 0 } else { step.len() };
            renames.extend_from_slice(&step);
            let r = ex.observe(&sim).unwrap().unwrap();
            assert_eq!((r.kind, r.tick), ("tick", t));
            assert_eq!(r.renames, step, "tick {t}");
            match ex7.observe(&sim).unwrap() {
                None => assert!(!t.is_multiple_of(7)),
                Some(r7) => {
                    assert!(t.is_multiple_of(7));
                    assert_eq!(r7.renames, std::mem::take(&mut renames), "tick {t}");
                    assert_eq!(
                        TickRecord {
                            renames: r.renames.clone(),
                            fleet_updates: r.fleet_updates.clone(),
                            ..r7
                        },
                        r,
                        "tick {t}"
                    );
                }
            }
            let held: Vec<(NodeId, Ident, bool)> = (sim.custody_holders())
                .map(|(d, id, handover)| (d, ident(id), handover))
                .collect();
            let written: Vec<(NodeId, Ident, bool)> = (r.links.iter())
                .map(|l| (l.drone, l.track, l.kind == SlotKind::Handover))
                .collect();
            assert_eq!(written, held, "tick {t}");
            links += held.len();
            assert_eq!(r.drones.len(), sim.drones().len());
            for (w, d) in r.drones.iter().zip(sim.drones()) {
                assert_eq!(
                    (w.id, w.e, w.n, w.u),
                    (d.id, d.kin.pos.e, d.kin.pos.n, d.kin.pos.u)
                );
                let brain = d.brain.custody().unwrap();
                let (kind, slot, to) = match brain.duty() {
                    Duty::Search { .. } => {
                        assert_eq!(w.duty, None, "tick {t} drone {}", d.id);
                        continue;
                    }
                    Duty::Custody { slot, .. } => (SlotKind::Custody, slot, None),
                    Duty::Handover { slot, to, .. } => (SlotKind::Handover, slot, Some(to)),
                };
                handovers += usize::from(to.is_some());
                let duty = w.duty.unwrap();
                assert_eq!(
                    (duty.kind, duty.track, duty.slot, duty.to),
                    (kind, ident(slot.track), slot.index, to)
                );
                let est = brain.perception().track(slot.track).map(|tr| tr.est);
                assert_eq!(duty.e, est.map(|e| e.x[0]));
                assert_eq!(duty.n, est.map(|e| e.x[1]));
                assert_eq!(duty.cov, est.map(|e| e.pos_cov()));
            }
            let seen: Vec<u32> = (0..sim.vehicles().len() as u32)
                .filter(|&v| sim.detected()[v as usize])
                .collect();
            assert_eq!(r.detected, seen);
            let station = &sim.state.station;
            let picture = sim.operator_picture();
            assert_eq!(r.tracks.len(), picture.len());
            for (w, tr) in r.tracks.iter().zip(picture) {
                let (_, slots) = track_priority(
                    station.intent(),
                    &sim.mission().areas,
                    &b.scenario.custody,
                    tr.id,
                    tr.est.pos(),
                );
                assert_eq!(
                    (w.id, Some(w.number), w.slots, w.high, w.cov, w.meas_tick),
                    (
                        ident(tr.id),
                        station.ledger().number(tr.id),
                        slots,
                        station.intent().is_high(tr.id),
                        tr.est.p,
                        tr.meas_tick
                    )
                );
                assert_eq!([w.e, w.n, w.ve, w.vn], tr.est.x);
            }
        }
        assert!(
            renames_off_cadence > 0 && handovers > 0 && links > 0,
            "the world no longer exercises the export: {renames_off_cadence} renames off the cadence, \
             {handovers} handovers, {links} links"
        );
    }

    #[test]
    fn the_exported_links_are_the_stations_where_the_drones_own_duties_differ() {
        // Task 4's cut world (drones 5 and 6 cut off from 20 s to 50 s), to tick 300: the station hears no drone in the
        // first second, hears a custody change up to a heartbeat late, and stops hearing the cut drones a contact time
        // after the cut begins (ticks 245 and 246), while they keep their duties. On every tick the export's links are the
        // station's (`custody_holders`); the premises make the drones' own duties (M1c departure 5's links) differ from
        // them on some ticks, a silent custodian's among them, so a mutant taking the export's links from the drones'
        // duties fails here.
        let b = Arc::new(radio_crossing_bundle(vec![LinkCut {
            nodes: vec![5, 6],
            from_s: 20.0,
            to_s: 50.0,
        }]));
        let mut sim = Sim::new(Arc::clone(&b), 1);
        let ticks = 300;
        let mut ex = Exporter::new(&run(1, ticks)).unwrap();
        let (mut differ, mut silent_duty) = (0, 0);
        for _ in 0..ticks {
            sim.step();
            let t = sim.tick();
            let r = ex.observe(&sim).unwrap().unwrap();
            let written: Vec<(NodeId, Ident, bool)> = (r.links.iter())
                .map(|l| (l.drone, l.track, l.kind == SlotKind::Handover))
                .collect();
            let station: Vec<(NodeId, Ident, bool)> = (sim.custody_holders())
                .map(|(d, id, handover)| (d, ident(id), handover))
                .collect();
            assert_eq!(written, station, "tick {t}");
            // The mutant's links: each custodian's own duty, its own track matched to the operator picture.
            let duties: Vec<(NodeId, Ident, bool)> = (sim.drones().iter())
                .filter_map(|d| {
                    let c = d.brain.custody()?;
                    let (slot, handover) = match c.duty() {
                        Duty::Custody { slot, .. } => (slot, false),
                        Duty::Handover { slot, .. } => (slot, true),
                        Duty::Search { .. } => return None,
                    };
                    let own = c.perception().track(slot.track)?;
                    let id = sim.operator_track_for(own.id, own.est.pos())?;
                    Some((d.id, ident(id), handover))
                })
                .collect();
            differ += usize::from(duties != station);
            let (now, contact) = (t, sim.contact_ticks());
            silent_duty += (duties.iter())
                .filter(|(d, ..)| {
                    sim.station_fleet()
                        .get(d)
                        .is_none_or(|e| e.contact(now, contact) == Contact::Silent)
                })
                .count();
        }
        assert!(
            differ > 0 && silent_duty > 0,
            "the drones' duties never differ from the station's links: {differ} ticks differ, \
             {silent_duty} duty-ticks of drones the station does not hear"
        );
    }
}
