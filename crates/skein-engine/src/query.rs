//! Queries the operator view makes on demand (spec §4.3: the selected drone is "fetched on demand
//! through query"): what one drone knows, for the "View as" lens (§7.3), the ground its sensor
//! could observe now, and what the station last heard from it (M2 spec §9). Presentation only:
//! nothing here feeds back into the state.

use crate::DT;
use crate::evaluator::{CUSTODY_GATE, CUSTODY_RULE, CustodyRule};
use crate::frame::StationClimb;
use crate::sim::{Sim, TRACK_STALE_S};
use serde::Serialize;
pub use skein_autonomy::climb::Climb;
use skein_autonomy::station::Contact;
use skein_model::geom::Vec3;
use skein_model::mission::{CellGrid, MissionIntent};
use skein_model::msg::{Held, NodeId, TrackId};
use skein_model::params::SensorParams;
use skein_model::radio_observation::RadioReport;
use skein_model::sensor::{TARGET_HEIGHT_M, observable};
use skein_model::terrain::Terrain;
use skein_model::view::{Activity, ClaimRow};

/// The coverage age of a cell never observed.
pub const NEVER_OBSERVED: u16 = u16::MAX;

/// One track as a drone knows it, in the operator-track layout.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ViewTrack {
    pub id: TrackId,
    pub e: f64,
    pub n: f64,
    pub ve: f64,
    pub vn: f64,
    /// Position covariance, m².
    pub cee: f64,
    pub cen: f64,
    pub cnn: f64,
    /// Seconds since the latest contributing measurement.
    pub age_s: f64,
    pub confirmed: bool,
}

/// What one drone knows (spec §7.3, "View as Dnn"): its navigation solution, its activity, its
/// tracks, the claims it knows and the operator intent it holds. Its coverage grid comes
/// separately (`Sim::write_coverage_ages`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DroneView {
    pub id: NodeId,
    pub tick: u64,
    pub pos: Vec3,
    pub vel: Vec3,
    /// What it is doing, from its own decision record at `tick`, as its claims are.
    pub activity: Activity,
    pub tracks: Vec<ViewTrack>,
    /// The winning claims it knows, in slot order, each slot under its own name for it; none for a drone without
    /// custody.
    pub claims: Vec<ClaimRow>,
    /// The version of the operator's intent it last received.
    pub intent_version: u32,
    /// The drone's own copy of the operator's intent (watch areas and high-priority tracks): the
    /// newest station-authored copy it heard, from any sender, never the station's.
    pub intent: MissionIntent,
    pub radio: Option<RadioReport>,
    pub deaf: bool,
    pub heard_station: Option<u64>,
    /// Its own climb (M2 spec §7.4; heal console design, item 3): when it climbed, its rank among those not yet
    /// climbed and how many drones it heard then; `None` while it is not climbed, and for a patrol brain.
    pub climb: Option<Climb>,
    /// Whether it is its team's relay now, by its own rule (`Stranded::relay`): climbed, hearing a teammate, and named
    /// by a station heartbeat it heard within the last 10 s.
    pub relay: bool,
    /// The teammates it heard within the last 5 s, as its climb ranks them: with none, it is no relay whoever names it.
    pub teammates: u32,
}

/// The grid cells a sensor at `pos` could observe a vehicle at now, in cell order: range,
/// depression angle and terrain line of sight (`skein_model::sensor::observable`).
pub fn footprint(sensor: &SensorParams, terrain: &Terrain, grid: &CellGrid, pos: Vec3) -> Vec<u32> {
    let mut cells = Vec::new();
    grid.cells_within(pos.horiz(), sensor.max_range_m, &mut cells);
    cells.retain(|&c| observable(sensor, terrain, pos, grid.center(c)).is_some());
    cells
}

/// What the station last heard from one drone: the card of a drone out of contact (M2 spec §9,
/// D12). Picture lens: station knowledge only. These are its last heartbeat's fields as the
/// station holds them (`FleetEntry`), never its live record, so no field is world truth.
/// - `tick`: the tick it answers for; `reported_tick`, the heartbeat's `sent_tick`, from which the
///   card's age (`last 0:42`) runs.
/// - `contact`: `"Heard"` or `"Silent"` by the station's rule; `group`, a silent drone's display
///   group (its lowest member's id), `null` while heard.
/// - `pos` and `vel`: as reported, not dead-reckoned.
/// - `picture_pos`: the station's position for it (`Sim::picture_position`), where the FLEET layer
///   draws it: `pos` dead-reckoned for at most the contact time, then held.
/// - `held`: `{slot: {track: {origin, seq}, index}, pos: {e, n}, handover}`, the reported slot,
///   heard or silent.
/// - `held_track`: the operator track `held` matches while the station hears the drone, as the
///   contact layer matches it (`Sim::picture_held_track`); `null` while it is silent, when the slot
///   shows only by `held`.
/// - `heard_station`: the `sent_tick` of the newest station message the drone had heard.
/// - `footprint`: the cells its sensor could observe from `picture_pos`, in cell order: the
///   footprint drawn at the station's position for it (main spec §7.4, M2 spec §9, D12).
/// - `climbed`: whether its last heartbeat reported it climbed; `relay`: whether, besides, the station
///   hears it and the station's own radio lists it (`Sim::station_climb`, CONTACT's `climb` column).
///   The station's reading, not the drone's own rule, which also asks that it hear a teammate.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct StationDroneInfo {
    pub id: NodeId,
    pub tick: u64,
    pub reported_tick: u64,
    pub contact: Contact,
    pub group: Option<NodeId>,
    pub pos: Vec3,
    pub vel: Vec3,
    pub picture_pos: Vec3,
    pub activity: Activity,
    pub held: Option<Held>,
    pub held_track: Option<TrackId>,
    pub heard_station: Option<u64>,
    pub footprint: Vec<u32>,
    pub radio: Option<RadioReport>,
    pub deaf: bool,
    pub climbed: bool,
    pub relay: bool,
}

/// The sensor limits the footprint is cut by (`skein_model::sensor::observable`): the operator
/// view draws the field of regard where they meet flat ground.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct SensorLimits {
    /// Maximum slant range, m.
    pub max_range_m: f64,
    /// The line of sight points at least this far below horizontal, degrees.
    pub min_depression_deg: f64,
    /// The line of sight ends this high above the ground: a vehicle's top, m.
    pub vehicle_height_m: f64,
}

/// The resolved configuration the operator view draws with: the search grid the drones' cells
/// index and the sensor limits, after the scenario's overrides, so the web app restates no engine
/// default. Presentation only, read once when a session starts.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct ViewConfig {
    pub search: CellGrid,
    pub sensor: SensorLimits,
    pub custody: CustodyView,
    /// A custody option's line-of-sight forecast horizon, s (`CustodyParams::horizon_s`): WHY's
    /// visibility factor covers it, and the drone card's summary says so.
    pub forecast_s: f64,
    /// A track turns stale at this age, s (`sim::TRACK_STALE_S`): the web's one age threshold (`trackState.ts`).
    pub stale_after_s: f64,
}

/// The evaluator's custody test, which the Truth lens puts in words: a track holds a vehicle
/// inside its `gate_sigma` gate that passes `rule` (`evaluator::CUSTODY_RULE`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct CustodyView {
    pub rule: CustodyRule,
    /// The gate's Mahalanobis radius, sigma: the square root of `evaluator::CUSTODY_GATE`.
    pub gate_sigma: f64,
}

impl Sim {
    pub fn view_config(&self) -> ViewConfig {
        let sensor = &self.bundle().scenario.sensor;
        ViewConfig {
            search: self.mission().grid,
            sensor: SensorLimits {
                max_range_m: sensor.max_range_m,
                min_depression_deg: sensor.min_depression_deg,
                vehicle_height_m: TARGET_HEIGHT_M,
            },
            custody: CustodyView {
                rule: CUSTODY_RULE,
                gate_sigma: CUSTODY_GATE.sqrt(),
            },
            forecast_s: self.bundle().scenario.custody.horizon_s,
            stale_after_s: TRACK_STALE_S,
        }
    }

    pub fn drone_view(&self, id: NodeId) -> Option<DroneView> {
        let d = self.drone(id)?;
        let now = self.tick();
        let tracks = d
            .brain
            .perception()
            .tracks()
            .iter()
            .map(|t| {
                let [[cee, cen], [_, cnn]] = t.est.pos_cov();
                ViewTrack {
                    id: t.id,
                    e: t.est.x[0],
                    n: t.est.x[1],
                    ve: t.est.x[2],
                    vn: t.est.x[3],
                    cee,
                    cen,
                    cnn,
                    age_s: now.saturating_sub(t.meas_tick) as f64 * DT,
                    confirmed: t.is_confirmed(),
                }
            })
            .collect();
        let intent = d.brain.intent().clone();
        let custody = d.brain.custody();
        Some(DroneView {
            id,
            tick: now,
            pos: d.kin.pos,
            vel: d.kin.vel,
            activity: d.record.activity,
            tracks,
            claims: d.record.claims.clone(),
            intent_version: intent.version,
            intent,
            radio: d.brain.radio_report().cloned(),
            heard_station: d.brain.heard_station(),
            deaf: d.brain.radio_report().is_some()
                && now.saturating_sub(d.brain.heard_station().unwrap_or(0))
                    > 10 * u64::from(crate::TICK_HZ),
            climb: d.brain.climb(),
            relay: custody.is_some_and(|c| c.relay(now)),
            teammates: custody.map_or(0, |c| c.teammates().len() as u32),
        })
    }

    /// The station's card for drone `id` (`StationDroneInfo`), for the Picture lens; `None` for a
    /// drone the station has never heard. It reads the station's fleet entry, contact rule, display
    /// groups and operator picture, and the public terrain and sensor for the footprint.
    pub fn station_drone_info(&self, id: NodeId) -> Option<StationDroneInfo> {
        let e = *self.station_fleet().get(&id)?;
        let (b, now) = (self.bundle(), self.tick());
        let at = self.picture_position(&e);
        let climb = self.station_climb(id, &e);
        Some(StationDroneInfo {
            id,
            tick: now,
            reported_tick: e.reported_tick,
            contact: e.contact(now, self.contact_ticks()),
            group: self.state.station.silent_groups().get(&id).copied(),
            pos: e.pos,
            vel: e.vel,
            picture_pos: at,
            activity: e.activity,
            held: e.held,
            held_track: self.picture_held_track(&e),
            heard_station: e.heard_station,
            footprint: footprint(&b.scenario.sensor, &b.terrain, &self.mission().grid, at),
            radio: self.state.station.fleet_radio(id).cloned(),
            deaf: self.state.station.fleet_radio(id).is_some()
                && e.contact(now, self.contact_ticks()) == Contact::Heard
                && e.deaf(now, 10 * u64::from(crate::TICK_HZ)),
            climbed: climb != StationClimb::NotClimbed,
            relay: climb == StationClimb::Relay,
        })
    }

    /// Seconds since each grid cell was last observed, as drone `id` knows it: `NEVER_OBSERVED`
    /// for never, and at most one less otherwise. `false` when the drone keeps no coverage grid.
    pub fn write_coverage_ages(&self, id: NodeId, out: &mut Vec<u16>) -> bool {
        out.clear();
        let Some(b) = self.drone(id).and_then(|d| d.brain.custody()) else {
            return false;
        };
        let now = self.tick();
        let cap = f64::from(NEVER_OBSERVED - 1);
        out.extend((0..self.mission().grid.len() as u32).map(
            |cell| match b.coverage().seen(cell) {
                0 => NEVER_OBSERVED,
                seen => (now.saturating_sub(seen) as f64 * DT).min(cap) as u16,
            },
        ));
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::crossing_bundle;
    use skein_model::geom::Vec2;
    use skein_model::mission::MissionArea;
    use skein_model::msg::OperatorInput;
    use std::sync::Arc;

    #[test]
    fn a_drones_view_is_its_own_knowledge() {
        let mut s = Sim::new(Arc::new(crossing_bundle()), 1);
        for _ in 0..600 {
            s.step();
        }
        let custodian = s
            .drones()
            .iter()
            .find(|d| d.record.slot.is_some())
            .unwrap()
            .id;
        let v = s.drone_view(custodian).unwrap();
        let brain = s.drone(custodian).unwrap().brain.custody().unwrap();
        let own: Vec<TrackId> = brain.perception().tracks().iter().map(|t| t.id).collect();
        assert_eq!(v.tracks.iter().map(|t| t.id).collect::<Vec<_>>(), own);
        assert!(v.tracks.iter().all(|t| t.cee > 0.0 && t.age_s >= 0.0));
        assert_eq!(v.claims, s.drone(custodian).unwrap().record.claims);
        assert!(!v.claims.is_empty());
        // Its activity is its own decision record's, at the same tick as its claims.
        assert_eq!(v.activity, s.drone(custodian).unwrap().record.activity);
        assert!(matches!(v.activity, Activity::Custody | Activity::Handover));
        let mut ages = Vec::new();
        assert!(s.write_coverage_ages(custodian, &mut ages));
        assert_eq!(ages.len(), s.mission().grid.len());
        // It has observed the ground under it within the last few seconds, but not everything.
        let under = s.mission().grid.cell_at(v.pos.horiz()).unwrap() as usize;
        assert!(ages[under] <= 5, "{}", ages[under]);
        assert!(ages.contains(&NEVER_OBSERVED));
    }

    #[test]
    fn a_drones_view_holds_its_own_copy_of_the_operator_intent() {
        let mut s = Sim::new(Arc::new(crossing_bundle()), 1);
        for _ in 0..300 {
            s.step();
        }
        let track = s.operator_picture()[0].id;
        s.apply(OperatorInput::AddWatchArea(MissionArea {
            name: "North arm".into(),
            priority: 2.0,
            polygon: vec![
                Vec2::new(1300.0, 2000.0),
                Vec2::new(1700.0, 2000.0),
                Vec2::new(1700.0, 2700.0),
                Vec2::new(1300.0, 2700.0),
            ],
        }))
        .unwrap();
        s.step(); // the station applies the area and broadcasts its intent
        s.step(); // every drone receives it
        s.apply(OperatorInput::SetTrackPriority { track, high: true })
            .unwrap();
        s.step(); // the station applies the priority; no drone has received it yet
        let station = s.state.station.intent().clone();
        assert!(station.is_high(track));
        for d in s.drones() {
            let own = d.brain.custody().unwrap().intent();
            let v = s.drone_view(d.id).unwrap();
            // The drone's copy, one version behind the station's: the area, but not the priority.
            assert_eq!(&v.intent, own, "drone {}", d.id);
            assert_eq!(v.intent_version, own.version);
            assert!(own.version < station.version);
            assert_eq!(v.intent.areas.len(), 1);
            assert!(!v.intent.is_high(track));
            assert_ne!(v.intent, station);
        }
        let json = serde_json::to_value(s.drone_view(1).unwrap()).unwrap();
        assert_eq!(
            json["intent"]["version"],
            s.drone_view(1).unwrap().intent.version
        );
        assert_eq!(json["intent"]["areas"][0]["name"], "North arm");
        assert_eq!(json["intent"]["high"], serde_json::json!([]));
        s.step(); // every drone receives the priority
        for d in s.drones() {
            let v = s.drone_view(d.id).unwrap();
            assert_eq!(&v.intent, d.brain.custody().unwrap().intent());
            assert!(v.intent.is_high(track));
        }
    }

    #[test]
    fn the_footprint_is_the_ground_the_sensor_could_observe() {
        let s = Sim::new(Arc::new(crossing_bundle()), 1);
        let d = &s.drones()[0];
        let b = s.bundle();
        let (sensor, grid) = (&b.scenario.sensor, &s.mission().grid);
        let cells = footprint(sensor, &b.terrain, grid, d.kin.pos);
        assert!(cells.windows(2).all(|w| w[0] < w[1]));
        // Flat ground, 250 m up: the line of sight to a vehicle's top (2 m up) dips at least the
        // minimum depression out to about 1,406 m, inside the 1,500 m maximum range, and terrain
        // hides nothing. So the footprint is every cell within that limit and none beyond it.
        let drop = 250.0 - TARGET_HEIGHT_M;
        let sin = sensor.min_depression_sin();
        let limit = drop * (1.0 - sin * sin).sqrt() / sin;
        assert!((limit - 1406.5).abs() < 0.1, "{limit}");
        let mut inside = 0;
        for c in 0..grid.len() as u32 {
            let center = grid.center(c);
            let dist = (center - d.kin.pos.horiz()).norm();
            let shown = cells.binary_search(&c).is_ok();
            // Exactly the cells the real sensor model could observe from here.
            let seen = observable(sensor, &b.terrain, d.kin.pos, center).is_some();
            assert_eq!(shown, seen, "cell {c} at {dist:.1} m");
            if dist < limit - 1.0 {
                assert!(shown, "cell {c} at {dist:.1} m is within the limit");
                inside += 1;
            } else if dist > limit + 1.0 {
                assert!(!shown, "cell {c} at {dist:.1} m is beyond the limit");
            }
        }
        assert!(inside > 0);
        let info = s.drone_info(d.id).unwrap();
        assert_eq!(info.footprint, cells);
        assert!((info.agl - 250.0).abs() < 1e-9, "{}", info.agl);
    }

    #[test]
    fn the_view_config_is_the_resolved_grid_and_sensor_the_engine_runs() {
        // Scenario overrides, not the defaults: the view must draw with what the engine resolved.
        let mut bundle = crossing_bundle();
        bundle.scenario.search.cell_m = 200.0;
        bundle.scenario.sensor.max_range_m = 1200.0;
        bundle.scenario.sensor.min_depression_deg = 12.5;
        bundle.scenario.custody.horizon_s = 16.0;
        let s = Sim::new(Arc::new(bundle), 1);
        let c = s.view_config();
        assert_eq!(c.search, s.mission().grid);
        assert_eq!(c.search.cell_m, 200.0);
        assert_eq!(
            c.sensor,
            SensorLimits {
                max_range_m: 1200.0,
                min_depression_deg: 12.5,
                vehicle_height_m: TARGET_HEIGHT_M,
            }
        );
        let json = serde_json::to_value(c).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "search": { "cell_m": 200.0, "cols": c.search.cols, "rows": c.search.rows },
                "sensor": { "max_range_m": 1200.0, "min_depression_deg": 12.5, "vehicle_height_m": 2.0 },
                // The evaluator's custody rule and gate, which the Truth lens words.
                "custody": { "rule": { "MaxAge": { "max_age_s": 5.0 } }, "gate_sigma": 3.0 },
                // The custody forecast horizon, which the drone card's summary names.
                "forecast_s": 16.0,
                // The age a track turns stale at, the web's one age threshold.
                "stale_after_s": 10.0,
            })
        );
    }
}
