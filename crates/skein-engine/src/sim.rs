//! The deterministic simulation: world truth, the fixed tick loop and operator inputs.

use crate::channel::{Air, ChannelModel, Delivery, IdealChannel, RadioChannel};
use crate::evaluator::{Evaluation, Evaluator, IdentityScratch, TeamWatch, VehicleTruth};
use crate::jamming::{ExerciseInput, InputEntry, ScheduledExercise};
use crate::kinematics::{self, Kinematics};
use crate::links::{self, LinkCache};
use crate::scenario::{ChannelKind, Policy, ScenarioBundle};
use crate::sensing::{self, SensingInput};
use crate::vehicles::{self, VehicleState};
use crate::{DT, TICK_HZ};
use core::f64::consts::TAU;
use serde::{Deserialize, Serialize};
use skein_autonomy::climb::Climb;
/// A dropped track's last measurement, in its events: re-exported so the web fixtures (`skein-cli`) name it.
pub use skein_autonomy::ledger::LastMeasured;
use skein_autonomy::station::{Contact, Receipt};
use skein_autonomy::{
    CustodyBrain, DroneAutonomy, Duty, FleetEntry, PatrolBrain, StationBrain, Track,
};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::{CellGrid, MissionArea, MissionIntent, area_priority};
use skein_model::msg::{
    GROUND_STATION, Held, Message, NodeId, OperatorInput, ScheduledInput, TrackId,
};
use skein_model::params::{CustodyParams, TrackingParams};
use skein_model::rng::{self, AgentKey, Stream};
use skein_model::sensor::Detection;
use skein_model::view::{
    DecisionRecord, Intents, LocalView, MissionPublic, MotionCommand, NavState, PublicMap, Reason,
    StationIntents, StationView,
};
use std::collections::BTreeMap;
use std::sync::Arc;

/// The decision policy running on a drone. New policies (M5 baselines) are new variants.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[allow(
    clippy::large_enum_variant,
    reason = "a fleet flies one policy, so no run holds the smaller brain beside the larger"
)]
pub enum DroneBrain {
    Patrol(PatrolBrain),
    Custody(CustodyBrain),
}

impl DroneBrain {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents) {
        match self {
            Self::Patrol(b) => b.decide(view, out),
            Self::Custody(b) => b.decide(view, out),
        }
    }

    /// The drone's own radio observations, never a source description.
    pub fn radio_report(&self) -> Option<&skein_model::radio_observation::RadioReport> {
        match self {
            Self::Patrol(b) => b.radio_report(),
            Self::Custody(b) => b.radio_report(),
        }
    }

    pub fn heard_station(&self) -> Option<u64> {
        match self {
            Self::Patrol(b) => b.heard_station(),
            Self::Custody(b) => b.heard_station(),
        }
    }

    pub fn perception(&self) -> &skein_autonomy::Perception {
        match self {
            Self::Patrol(b) => b.perception(),
            Self::Custody(b) => b.perception(),
        }
    }

    /// The operator's intent as this drone holds it: the newest station-authored copy it heard, from any sender. Every
    /// policy holds one; only the custody brain acts on it.
    pub fn intent(&self) -> &MissionIntent {
        match self {
            Self::Patrol(b) => b.intent(),
            Self::Custody(b) => b.intent(),
        }
    }

    /// The drone's climb to relay (M2 spec §7.4), while it is climbed; `None` for a patrol brain, which never climbs.
    pub fn climb(&self) -> Option<Climb> {
        match self {
            Self::Patrol(_) => None,
            Self::Custody(b) => b.climb(),
        }
    }

    pub fn custody(&self) -> Option<&CustodyBrain> {
        match self {
            Self::Patrol(_) => None,
            Self::Custody(b) => Some(b),
        }
    }

    fn custody_mut(&mut self) -> Option<&mut CustodyBrain> {
        match self {
            Self::Patrol(_) => None,
            Self::Custody(b) => Some(b),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DroneSlot {
    pub id: NodeId,
    pub kin: Kinematics,
    pub brain: DroneBrain,
    /// The command decided last tick, flown this tick.
    pub command: Option<MotionCommand>,
    pub record: DecisionRecord,
    /// Whether this drone's terrain guard acted in the latest flight (step 2), for its view.
    pub guarded: bool,
    rng_key: AgentKey,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Metrics {
    pub clearance_interventions: u64,
    pub messages_sent: u64,
    pub messages_delivered: u64,
    pub inputs_applied: u64,
    /// Encoded (postcard) size of every message sent.
    pub bytes_sent: u64,
    /// Messages and bytes sent by each node; index = node id (0 is the ground station).
    pub sent_by_node: Vec<u64>,
    pub bytes_by_node: Vec<u64>,
    /// Custody slots that changed hands: a drone won a slot another drone held (spec §6.6).
    pub custody_transfers: u64,
    /// Messages delivered to the ground station (node 0), for the strip's rate of what the station receives.
    pub station_received: u64,
}

impl Metrics {
    fn record_send(&mut self, msg: &Message) {
        let bytes = postcard::experimental::serialized_size(msg).unwrap_or(0) as u64;
        self.messages_sent += 1;
        self.bytes_sent += bytes;
        if let Some(n) = self.sent_by_node.get_mut(msg.from as usize) {
            *n += 1;
        }
        if let Some(b) = self.bytes_by_node.get_mut(msg.from as usize) {
            *b += bytes;
        }
    }
}

/// The next sequence number of node `from`: its own counter, not reused before it wraps.
fn stamp(next_seq: &mut [u32], from: NodeId) -> u32 {
    let s = &mut next_seq[from as usize];
    // Wraps at 2^32 explicitly, so debug and release builds count alike.
    *s = s.wrapping_add(1);
    s.wrapping_sub(1)
}

/// The station's contact with one drone of the scenario's fleet (M2 spec §7.2), as `fleet_contact`
/// reads it from the station's own fleet entries.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DroneContact {
    pub id: NodeId,
    /// Whether the station hears the drone by its rule: its newest heartbeat at most the contact time
    /// old (`FleetEntry::contact` at `Sim::contact_ticks`). A drone it has never heard is not heard.
    pub heard: bool,
    /// The age of that newest heartbeat in ticks, counted from when it was sent; for a drone never
    /// heard, the ticks since the run began.
    pub age: u64,
}

/// The station's contact with each drone `1..=drones` at `now`, in id order: the one reading of its
/// contact rule that the evaluator's mesh contact and picture age and the MESH row share. It reads
/// only the station's fleet entries, never a drone or a link.
pub fn fleet_contact(
    fleet: &BTreeMap<NodeId, FleetEntry>,
    drones: u32,
    now: u64,
    contact_ticks: u64,
) -> impl Iterator<Item = DroneContact> + '_ {
    (1..=drones).map(move |id| match fleet.get(&id) {
        Some(e) => DroneContact {
            id,
            heard: e.contact(now, contact_ticks) == Contact::Heard,
            age: now.saturating_sub(e.reported_tick),
        },
        None => DroneContact {
            id,
            heard: false,
            age: now,
        },
    })
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct SimState {
    pub(crate) tick: u64,
    pub(crate) seed: u64,
    pub(crate) drones: Vec<DroneSlot>,
    pub(crate) vehicles: Vec<VehicleState>,
    pub(crate) station: StationBrain,
    pub(crate) channel: ChannelModel,
    pub(crate) pending: Vec<ScheduledInput>,
    pub(crate) metrics: Metrics,
    /// Each node's next message sequence number; index = node id (0 is the ground station).
    pub(crate) next_seq: Vec<u32>,
    /// Presentation of truth, never read by steps 1–7. It lives in the state so snapshots, seek
    /// and the parity check cover it: restored metrics equal a direct run's.
    pub(crate) evaluator: Evaluator,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Event {
    pub tick: u64,
    pub kind: EventKind,
}

/// What the timeline shows (spec §7.5). Events are derived for display from each tick's changes;
/// nothing in the simulation reads them, and they are not part of the state or its digest.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub enum EventKind {
    OperatorInput(OperatorInput),
    /// `drone`'s terrain guard acted, as the station learned it: a heartbeat it received
    /// on this tick carries the guard flag (`Heartbeat.guarded`, set when the guard acted since the drone's heartbeat
    /// before). From the station's fleet entries alone: the tick the guard acted on is world truth, which the log does
    /// not read, and a guard whose heartbeat is lost is never named.
    ClearanceGuard {
        drone: NodeId,
    },
    /// A track appeared in the operator picture: a vehicle detected and reported.
    TrackConfirmed {
        track: TrackId,
        /// Its station number.
        number: u32,
    },
    /// The operator picture dropped a track after `tracking.station_drop_s` without a
    /// measurement.
    TrackDropped {
        track: TrackId,
        /// The station number the drop retired.
        number: u32,
        /// Where and when it was last measured (the ledger's record): where the lost mark stands.
        last_measured: LastMeasured,
        /// The nearest other operator track within `LINK_MATCH_M` at that moment: a likely duplicate (`duplicate_of`).
        neighbor: Option<Neighbor>,
    },
    /// An operator-picture track took another identity (a merge, or a lower reported identity).
    TrackRenamed {
        old: TrackId,
        new: TrackId,
        /// The survivor's station number at the end of the step.
        number: u32,
        /// The station number a merge retired, when the rename merged two numbered tracks.
        retired: Option<u32>,
    },
    /// In the operator's log, a custody take the station's custody picture shows (U10,
    /// `custody_takes`): `drone` is linked to operator track `track` on this tick, the first since
    /// the picture last showed it holding that number, and not because the station's match of a
    /// report of the same slot moved off another track still in the picture (new heartbeat or not);
    /// `from` is the drone it displaced (a handoff) or nobody (a renumber, a regain or a first report
    /// names none), by the station's picture too. In the evaluator's input (never the
    /// log), a drone's own custody win (spec §6.5) with the previous holder its record names, and
    /// `track` the operator track its own track links to, or its own identity when none matches.
    Custody {
        drone: NodeId,
        track: TrackId,
        from: Option<NodeId>,
        /// `track`'s station number; always one in the log. In the evaluator's input, none when the
        /// drone's own track links to no operator track (then `track` is the drone's own identity).
        number: Option<u32>,
    },
    /// A numbered track's custody fell below its slots, it entered the picture below them, or it moved between short and
    /// unheld: `held` custodians (0 when no custody link reaches it at all) of `slots`. Presentation only.
    CustodyShort {
        track: TrackId,
        number: u32,
        held: u32,
        slots: u32,
    },
    /// Its custody reached its slots again (a drone handing over alone holds it, so it is not short).
    CustodyMet {
        track: TrackId,
        number: u32,
    },
    /// Its age reached `TRACK_STALE_S`.
    TrackStale {
        track: TrackId,
        number: u32,
    },
    /// A measurement brought its age back under `TRACK_STALE_S`.
    TrackFresh {
        track: TrackId,
        number: u32,
    },
    /// The station stopped hearing `drone` (M2 spec §7.2): its newest heartbeat, sent at `last`, passed the
    /// contact time. From the station's fleet entries alone.
    ContactLost {
        drone: NodeId,
        last: u64,
    },
    /// The station hears `drone` again after a silence; `last` is the sent tick of its heartbeat before
    /// the silence. A drone's first heartbeat is no event.
    ContactRegained {
        drone: NodeId,
        last: u64,
    },
    /// Station-observed attention condition: a heard, degraded drone is the sole custodian
    /// of an operator track. False closes the episode; a new heartbeat alone never reopens it.
    DegradedCustodian {
        drone: NodeId,
        active: bool,
    },
    /// The retained measured region became nonempty. The point is a received observation,
    /// never an emitter position. A quiet region's next rise begins another episode.
    InterferenceMeasured {
        drone: NodeId,
        e: f64,
        n: f64,
    },
    /// Who holds intent version `version`, as the station knows it: `received` of the
    /// scenario's `fleet` drones last reported a version at or above it (`Sim::receipt`, from heartbeats alone). Logged
    /// on the tick the station makes the version, and again on each tick the count changes, so the newest at or before
    /// a tick is the receipt at that tick. An order's version is the one made on the tick the station applied it.
    IntentReceipt {
        version: u32,
        received: u32,
        fleet: u32,
    },
}

/// A track turns stale when its age (ticks since its last measurement) reaches this, s: the one threshold every view of age uses (`ViewConfig::stale_after_s`; the web's `trackState.ts`).
pub const TRACK_STALE_S: f64 = 10.0;

/// The nearest other operator track a dropped track lay beside at its last measurement (`duplicate_of`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Neighbor {
    pub number: u32,
    pub distance_m: f64,
}

mod events;
mod persistence;

use events::EventTracker;
#[cfg(test)]
use events::{
    Custodian, CustodyClass, TrackCondition, custody_class, custody_counts, custody_takes,
    duplicate_of, rename_events,
};
#[cfg(test)]
use persistence::{SNAPSHOT_FORMAT, SnapshotRef};

#[derive(Clone, Debug, PartialEq)]
pub enum SimError {
    InputInPast {
        tick: u64,
        current: u64,
    },
    /// An operator input the engine cannot apply, with the reason (`OperatorInput::validate`).
    InvalidInput(String),
    InvalidExercise(String),
    /// An operator input for a tick after the run's last: the run never steps there.
    InputAfterEnd {
        tick: u64,
        last: u64,
    },
    Snapshot(String),
}

impl std::fmt::Display for SimError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InputInPast { tick, current } => {
                write!(
                    f,
                    "input scheduled for tick {tick}, but the simulation is already at tick {current}"
                )
            }
            Self::InvalidInput(m) => write!(f, "invalid operator input: {m}"),
            Self::InvalidExercise(m) => write!(f, "invalid exercise input: {m}"),
            Self::InputAfterEnd { tick, last } => write!(
                f,
                "the run ends at tick {last}; an input for tick {tick} would never be applied"
            ),
            Self::Snapshot(m) => write!(f, "snapshot: {m}"),
        }
    }
}

impl std::error::Error for SimError {}

/// Reused per-tick working buffers allocated once at `Sim::new` so stepping allocates nothing
/// in steady state. Excluded from `SimState` and never hashed into the simulation digest.
pub(crate) struct StepScratch {
    pub(crate) inboxes: Vec<Vec<Message>>,
    pub(crate) intents: Vec<Intents>,
    pub(crate) station_intents: StationIntents,
    pub(crate) due_inputs: Vec<OperatorInput>,
    /// Step 3 output, consumed in step 5 of the same tick: each drone's detections.
    pub(crate) observations: Vec<Vec<Detection>>,
    /// Which vehicles some drone detected this tick (for the evaluator).
    pub(crate) detected: Vec<bool>,
    pub(crate) vehicle_ground: Vec<Vec2>,
    pub(crate) vehicle_truth: Vec<VehicleTruth>,
    /// Step 8 inputs for duplicate-custody and identity accounting.
    pub(crate) vehicle_slots: Vec<u8>,
    pub(crate) on_duty: Vec<Held>,
    pub(crate) identity_scratch: IdentityScratch,
    /// Step 4 antenna positions and receiver noise-plus-interference levels on the radio channel.
    pub(crate) positions: Vec<Vec3>,
    pub(crate) ni_dbm: Vec<f64>,
    pub(crate) transmitted: Vec<bool>,
    /// Step 8 heartbeat ages in drone id order.
    pub(crate) heartbeat_ages: Vec<u64>,
}

impl StepScratch {
    fn new(drones: usize, vehicles: usize) -> Self {
        Self {
            inboxes: vec![Vec::new(); drones + 1],
            intents: vec![Intents::default(); drones],
            station_intents: StationIntents::default(),
            due_inputs: Vec::new(),
            observations: vec![Vec::new(); drones],
            detected: vec![false; vehicles],
            vehicle_ground: Vec::with_capacity(vehicles),
            vehicle_truth: Vec::with_capacity(vehicles),
            vehicle_slots: Vec::with_capacity(vehicles),
            on_duty: Vec::with_capacity(drones),
            identity_scratch: IdentityScratch::default(),
            positions: Vec::new(),
            ni_dbm: Vec::with_capacity(drones + 1),
            transmitted: Vec::with_capacity(drones + 1),
            heartbeat_ages: Vec::with_capacity(drones),
        }
    }
}

pub struct Sim {
    pub(super) bundle: Arc<ScenarioBundle>,
    pub(super) mission: MissionPublic,
    pub(crate) state: SimState,
    pub(crate) scratch: StepScratch,
    event_tracker: EventTracker,
    pub(crate) truth_interference: std::cell::RefCell<Option<crate::radio_view::InterferenceTruth>>,
    /// Per-tick receiver delivery log; `None` unless enabled by a diagnostic runner (never in WASM).
    delivery_log: Option<Vec<Delivery>>,
    pub(super) events: Vec<Event>,
    /// Test-only unfiltered event stream (includes raw drone wins before station-only filtering).
    #[cfg(test)]
    pub(super) unfiltered: Vec<Event>,
    /// Test-only unfiltered clearance guard stream (all truth-step guards before heartbeat filtering).
    #[cfg(test)]
    pub(super) unfiltered_guards: Vec<Event>,
    /// Test hook: run decisions in reverse drone order to prove order independence.
    pub(crate) decide_reversed: bool,
}

impl Sim {
    pub fn new(bundle: Arc<ScenarioBundle>, seed: u64) -> Self {
        let sc = &bundle.scenario;
        let grid = CellGrid::covering(
            bundle.terrain.width_m(),
            bundle.terrain.depth_m(),
            sc.search.cell_m,
        );
        let drones: Vec<DroneSlot> = (1..=sc.fleet.count())
            .map(|id| {
                // Each id from 1 to N has a group: `Fleet::group_of` sums the counts as `count` does.
                let g = &sc.fleet.groups()[sc
                    .fleet
                    .group_of(id)
                    .expect("ids 1..=N run over the groups")];
                let key = u64::from(id);
                let a = rng::unit(rng::draw(seed, Stream::DroneLaunch, key, 0, 0));
                let b = rng::unit(rng::draw(seed, Stream::DroneLaunch, key, 0, 1));
                let offset = Vec2::from_heading(TAU * b) * (g.launch_radius * a.sqrt());
                let p = bundle.terrain.clamp(g.launch_center + offset);
                let pos = p.with_up(bundle.terrain.height_at(p) + sc.drone.search_agl);
                DroneSlot {
                    id,
                    kin: Kinematics {
                        pos,
                        vel: Vec3::ZERO,
                    },
                    brain: match g.policy {
                        Policy::Patrol => DroneBrain::Patrol(PatrolBrain::new(sc.patrol)),
                        Policy::Custody => DroneBrain::Custody(CustodyBrain::new(&grid)),
                    },
                    command: None,
                    record: DecisionRecord::default(),
                    guarded: false,
                    rng_key: AgentKey::derive(seed, id),
                }
            })
            .collect();
        let vehicles = (0..sc.vehicles.count)
            .map(|i| vehicles::spawn(&bundle.roads, &sc.vehicles.start_edges, seed, i))
            .collect();
        let mission = MissionPublic::new(sc.ground_station, sc.patrol, sc.areas.clone(), grid);
        let channel = match sc.channel {
            ChannelKind::Ideal => ChannelModel::Ideal(IdealChannel::default()),
            ChannelKind::Radio => {
                let mut pos = Vec::new();
                links::fill_positions(
                    &mut pos,
                    sc,
                    &bundle.terrain,
                    0,
                    drones.iter().map(|d| d.kin.pos),
                );
                let cuts = sc.active_cuts(0, pos.len());
                ChannelModel::Radio(RadioChannel::new(LinkCache::new(
                    &pos,
                    &bundle.terrain,
                    &sc.radio,
                    &cuts,
                )))
            }
        };
        let n = drones.len();
        let vehicle_count = sc.vehicles.count as usize;
        let mut sim = Self {
            mission,
            state: SimState {
                tick: 0,
                seed,
                drones,
                vehicles,
                station: StationBrain::default(),
                channel,
                pending: Vec::new(),
                metrics: Metrics {
                    sent_by_node: vec![0; n + 1],
                    bytes_by_node: vec![0; n + 1],
                    ..Metrics::default()
                },
                next_seq: vec![0; n + 1],
                evaluator: Evaluator::new(vehicle_count),
            },
            scratch: StepScratch::new(n, vehicle_count),
            event_tracker: EventTracker::new(n),
            truth_interference: std::cell::RefCell::new(None),
            delivery_log: None,
            events: Vec::new(),
            #[cfg(test)]
            unfiltered: Vec::new(),
            #[cfg(test)]
            unfiltered_guards: Vec::new(),
            decide_reversed: false,
            bundle,
        };
        if let Some(c) = sim.state.channel.radio_mut() {
            c.jamming.initialize(&sim.bundle.scenario, n + 1);
        }
        sim.restore_radio_scratch(true);
        sim
    }

    /// At construction compute source loss before initial hysteresis; at restore preserve cached loss.
    fn restore_radio_scratch(&mut self, initialize: bool) {
        let sc = &self.bundle.scenario;
        self.scratch.positions.clear();
        if let Some(c) = self.state.channel.radio_mut() {
            links::fill_positions(
                &mut self.scratch.positions,
                sc,
                &self.bundle.terrain,
                self.state.tick,
                self.state.drones.iter().map(|d| d.kin.pos),
            );
            if initialize {
                c.jamming.refresh(
                    sc,
                    &self.bundle.terrain,
                    &self.scratch.positions,
                    self.state.tick,
                    TrackingParams::ticks(sc.radio.refresh_s, DT),
                    &mut self.scratch.ni_dbm,
                );
                c.set_links(LinkCache::new_with_ni(
                    &self.scratch.positions,
                    &self.bundle.terrain,
                    &sc.radio,
                    &sc.active_cuts(self.state.tick, self.scratch.positions.len()),
                    &self.scratch.ni_dbm,
                ));
            } else {
                c.jamming
                    .fill_ni(&sc.radio, &self.scratch.positions, &mut self.scratch.ni_dbm);
            }
        }
    }

    pub fn jamming_evidence(&self) -> Option<&crate::jamming::JammingEvidence> {
        self.state.channel.radio().map(|c| &c.jamming.evidence)
    }

    pub fn noise_dbm(&self, node: NodeId) -> f64 {
        self.scratch
            .ni_dbm
            .get(node as usize)
            .copied()
            .unwrap_or(self.bundle.scenario.radio.noise_floor_dbm)
    }

    pub fn bundle(&self) -> &ScenarioBundle {
        &self.bundle
    }
    pub fn tick(&self) -> u64 {
        self.state.tick
    }
    pub fn seed(&self) -> u64 {
        self.state.seed
    }
    pub fn tick_hz(&self) -> u32 {
        TICK_HZ
    }
    pub fn duration_ticks(&self) -> u64 {
        self.bundle.duration_ticks()
    }
    pub fn drones(&self) -> &[DroneSlot] {
        &self.state.drones
    }
    pub fn drone(&self, id: NodeId) -> Option<&DroneSlot> {
        self.state.drones.get((id as usize).checked_sub(1)?)
    }
    pub fn vehicles(&self) -> &[VehicleState] {
        &self.state.vehicles
    }
    pub fn station_fleet(&self) -> &BTreeMap<NodeId, FleetEntry> {
        self.state.station.fleet()
    }
    /// The operator picture: the ground station's tracks, in identity order.
    pub fn operator_picture(&self) -> &[Track] {
        self.state.station.picture()
    }
    /// Tracking quality so far, measured against truth (spec §6.8).
    pub fn evaluation(&self) -> Evaluation {
        self.state.evaluator.summary(DT)
    }
    /// What the team has watched so far, from its drones' own tracks against the truth (`evaluator::TeamWatch`).
    pub fn team_watch(&self) -> TeamWatch {
        self.state.evaluator.team_watch(DT)
    }
    /// Each drone's detections from the latest tick, by drone index.
    pub fn observations(&self) -> &[Vec<Detection>] {
        &self.scratch.observations
    }
    /// Which vehicles some drone's sensor detected in the latest tick's sensing step, by vehicle
    /// index: world truth, for the evaluator and the run export. A `Sim` field outside `SimState`,
    /// so the digest never reads it.
    pub fn detected(&self) -> &[bool] {
        &self.scratch.detected
    }
    pub fn metrics(&self) -> &Metrics {
        &self.state.metrics
    }
    /// Record each receiver's outcome in step 4, from the next step on. Observation only: it changes
    /// no state and no digest. The WASM build never turns it on.
    pub fn set_delivery_log(&mut self, on: bool) {
        self.delivery_log = on.then(Vec::new);
    }
    /// This tick's outcomes, in delivery order; empty while the log is off.
    pub fn deliveries(&self) -> &[Delivery] {
        self.delivery_log.as_deref().unwrap_or(&[])
    }
    /// The station's contact rule in ticks (M2 spec §7.2): it hears a drone while its latest
    /// heartbeat is at most this old.
    pub fn contact_ticks(&self) -> u64 {
        TrackingParams::ticks(self.bundle.scenario.radio.contact_s, DT)
    }
    /// The station's contact with each drone of the fleet as of the latest tick (`fleet_contact`).
    pub fn station_contact(&self) -> impl Iterator<Item = DroneContact> + '_ {
        fleet_contact(
            self.station_fleet(),
            self.bundle.scenario.fleet.count(),
            self.tick(),
            self.contact_ticks(),
        )
    }
    /// The station's receipt for `version` over the scenario's fleet (`StationBrain::receipt`): station knowledge.
    pub fn receipt(&self, version: u32) -> Receipt {
        self.state
            .station
            .receipt(version, self.bundle.scenario.fleet.count())
    }
    /// The operator's intent as the station last authored it.
    pub fn station_intent(&self) -> &MissionIntent {
        self.state.station.intent()
    }
    pub fn pending_inputs(&self) -> &[ScheduledInput] {
        &self.state.pending
    }
    /// The radio channel, its links and its stats; `None` on the ideal channel. World truth: no
    /// view reads it.
    pub fn radio(&self) -> Option<&RadioChannel> {
        self.state.channel.radio()
    }
    pub fn drain_events(&mut self) -> Vec<Event> {
        std::mem::take(&mut self.events)
    }

    /// Test only: the display events since the last call as the evaluator loop read them: the evaluator's input,
    /// with the drones' own custody wins, every transfer among them, heard or not, where the log has the station's takes.
    #[cfg(test)]
    pub(crate) fn drain_unfiltered_events(&mut self) -> Vec<Event> {
        std::mem::take(&mut self.unfiltered)
    }

    /// Test only: the clearance guards since the last call, every one the metric counts, before the operator-log filter.
    #[cfg(test)]
    pub(crate) fn drain_unfiltered_guards(&mut self) -> Vec<Event> {
        std::mem::take(&mut self.unfiltered_guards)
    }

    /// Queue an operator input for the next tick and return its scheduled form for the session log.
    /// An input the engine cannot apply is refused with the reason, as `check_input` refuses it.
    pub fn apply(&mut self, input: OperatorInput) -> Result<ScheduledInput, SimError> {
        self.check_input(&input)?;
        let s = ScheduledInput {
            tick: self.state.tick + 1,
            input,
        };
        self.insert_pending(s.clone())?;
        Ok(s)
    }

    /// Queue an input for a future tick (replay). Inputs for the same tick keep insertion order.
    /// An input the engine cannot apply is refused with the reason.
    pub fn schedule(&mut self, s: ScheduledInput) -> Result<(), SimError> {
        if s.tick <= self.state.tick {
            return Err(SimError::InputInPast {
                tick: s.tick,
                current: self.state.tick,
            });
        }
        self.insert_pending(s)
    }

    pub fn clear_pending_inputs(&mut self) {
        self.state.pending.clear();
        if let Some(c) = self.state.channel.radio_mut() {
            c.jamming.pending.clear();
        }
    }

    pub fn check_exercise(&self, input: &ExerciseInput) -> Result<(), SimError> {
        self.check_exercise_in_future(input, false)
    }

    /// Validate a new replay branch without its abandoned future inputs. Pure: refusal leaves
    /// pending inputs, display events, snapshots and the current state untouched.
    pub fn check_exercise_after_branch(&self, input: &ExerciseInput) -> Result<(), SimError> {
        self.check_exercise_in_future(input, true)
    }

    fn check_exercise_in_future(
        &self,
        input: &ExerciseInput,
        branch: bool,
    ) -> Result<(), SimError> {
        let tick = self.tick() + 1;
        if tick > self.duration_ticks() {
            return Err(SimError::InputAfterEnd {
                tick,
                last: self.duration_ticks(),
            });
        }
        let c = self.state.channel.radio().ok_or_else(|| {
            SimError::InvalidExercise("exercise jammers need the radio channel".into())
        })?;
        let mut prospective = c.jamming.clone();
        if branch {
            prospective.pending.clear();
        }
        prospective
            .schedule(
                ScheduledExercise {
                    tick,
                    exercise: input.clone(),
                },
                &self.bundle.scenario,
                &self.bundle.terrain,
            )
            .map_err(SimError::InvalidExercise)
    }

    pub fn inject(&mut self, exercise: ExerciseInput) -> Result<ScheduledExercise, SimError> {
        self.check_exercise(&exercise)?;
        let s = ScheduledExercise {
            tick: self.tick() + 1,
            exercise,
        };
        self.schedule_exercise(s.clone())?;
        Ok(s)
    }

    pub fn schedule_exercise(&mut self, s: ScheduledExercise) -> Result<(), SimError> {
        if s.tick <= self.tick() {
            return Err(SimError::InputInPast {
                tick: s.tick,
                current: self.tick(),
            });
        }
        if s.tick > self.duration_ticks() {
            return Err(SimError::InputAfterEnd {
                tick: s.tick,
                last: self.duration_ticks(),
            });
        }
        let c = self.state.channel.radio_mut().ok_or_else(|| {
            SimError::InvalidExercise("exercise jammers need the radio channel".into())
        })?;
        c.jamming
            .schedule(s, &self.bundle.scenario, &self.bundle.terrain)
            .map_err(SimError::InvalidExercise)
    }

    pub fn schedule_entry(&mut self, entry: InputEntry) -> Result<(), SimError> {
        match entry {
            InputEntry::Operator(s) => self.schedule(s),
            InputEntry::Exercise(s) => self.schedule_exercise(s),
        }
    }

    /// Whether `apply` would take `input` now, without queueing it: a caller that must not act on
    /// a refused input (the worker branches the timeline for an input after a seek) asks first.
    pub fn check_input(&self, input: &OperatorInput) -> Result<(), SimError> {
        self.admit(input, self.state.tick + 1)?;
        self.in_picture(input)
    }

    /// A live input (`apply`, `check_input`) must name a track the operator picture holds now. The
    /// operator picks a track in a frame that trails the engine; if the station renamed or dropped
    /// it since, the station would discard the input while the log showed it applied. The station
    /// applies it next tick, following that step's own renames. A track the station drops in that
    /// very step still takes the input silently: high priority ends with the track. Replay
    /// (`schedule`) is not held to this: a recorded input's tick can lie ahead of its track's birth.
    fn in_picture(&self, input: &OperatorInput) -> Result<(), SimError> {
        if let OperatorInput::SetTrackPriority { track, .. } = input
            && !self.operator_picture().iter().any(|t| t.id == *track)
        {
            return Err(SimError::InvalidInput(format!(
                "SetTrackPriority.track T{}.{} is not in the operator picture; it may have been \
                 renamed or dropped",
                track.origin, track.seq
            )));
        }
        Ok(())
    }

    /// An input the engine can apply at `tick`: one `OperatorInput::validate` accepts (a
    /// non-finite watch area would otherwise differ from itself and make the station rebroadcast
    /// its intent every step), for a tick the run reaches (it steps up to `duration_ticks` and no
    /// further, so a later input would wait for ever).
    fn admit(&self, input: &OperatorInput, tick: u64) -> Result<(), SimError> {
        input.validate().map_err(SimError::InvalidInput)?;
        let last = self.duration_ticks();
        if tick > last {
            return Err(SimError::InputAfterEnd { tick, last });
        }
        Ok(())
    }

    /// The one way into the pending queue: refuses an input `admit` refuses, else queues it after
    /// the inputs already due at its tick.
    fn insert_pending(&mut self, s: ScheduledInput) -> Result<(), SimError> {
        self.admit(&s.input, s.tick)?;
        let at = self.state.pending.partition_point(|p| p.tick <= s.tick);
        self.state.pending.insert(at, s);
        Ok(())
    }

    /// Advance one tick in the fixed order of spec §5.1.
    pub fn step(&mut self) {
        let t = self.state.tick + 1;
        let bundle = Arc::clone(&self.bundle);
        let terrain = &bundle.terrain;
        let roads = &bundle.roads;
        let params = &bundle.scenario.drone;
        let sensor = &bundle.scenario.sensor;
        let tracking = &bundle.scenario.tracking;
        let search = &bundle.scenario.search;
        let custody = &bundle.scenario.custody;
        let seed = self.state.seed;
        let contact = self.contact_ticks();
        let st = &mut self.state;

        // 1. Operator inputs scheduled for this tick.
        let due = st.pending.partition_point(|p| p.tick <= t);
        self.scratch.due_inputs.clear();
        for s in st.pending.drain(..due) {
            self.events.push(Event {
                tick: t,
                kind: EventKind::OperatorInput(s.input.clone()),
            });
            self.scratch.due_inputs.push(s.input);
        }
        st.metrics.inputs_applied += self.scratch.due_inputs.len() as u64;

        if let Some(c) = st.channel.radio_mut() {
            c.jamming.apply_due(t, &bundle.scenario, terrain);
        }

        // 2. World truth advances under last tick's commands.
        for (i, v) in st.vehicles.iter_mut().enumerate() {
            vehicles::step(v, roads, seed, i as u32, DT);
        }
        for d in &mut st.drones {
            d.guarded = kinematics::step(&mut d.kin, d.command.as_ref(), params, terrain, DT);
            if d.guarded {
                // The metric, world truth in the state, counts every guard. The operator's log names none here: it
                // learns of a guard from the drone's next heartbeat (`display_events`).
                st.metrics.clearance_interventions += 1;
                // Test only: every guard, on the tick it acted.
                #[cfg(test)]
                self.unfiltered_guards.push(Event {
                    tick: t,
                    kind: EventKind::ClearanceGuard { drone: d.id },
                });
            }
        }

        // 3. Sensing: each drone's detections of the vehicles it can see.
        self.scratch.vehicle_ground.clear();
        self.scratch.vehicle_ground.extend(
            st.vehicles
                .iter()
                .map(|v| vehicles::pose(v, roads, terrain).0.horiz()),
        );
        sensing::sense(
            &SensingInput {
                seed,
                tick: t,
                params: sensor,
                terrain,
                vehicles: &self.scratch.vehicle_ground,
            },
            st.drones.iter().map(|d| (d.id, d.kin.pos)),
            &mut self.scratch.observations,
            &mut self.scratch.detected,
        );

        // 4. The channel delivers what was sent during the previous tick (M2 spec §3.4), from the
        // antennas' positions after step 2.
        let sc = &bundle.scenario;
        self.scratch.positions.clear();
        if !sc.channel.is_ideal() {
            links::fill_positions(
                &mut self.scratch.positions,
                sc,
                terrain,
                t,
                st.drones.iter().map(|d| d.kin.pos),
            );
        }
        let cuts = sc.active_cuts(t, st.drones.len() + 1);
        if let Some(c) = st.channel.radio_mut() {
            c.jamming.refresh(
                sc,
                terrain,
                &self.scratch.positions,
                t,
                TrackingParams::ticks(sc.radio.refresh_s, DT),
                &mut self.scratch.ni_dbm,
            );
        }
        let air = Air {
            seed,
            tick: t,
            pos: &self.scratch.positions,
            terrain,
            radio: &sc.radio,
            stagger: TrackingParams::ticks(sc.radio.refresh_s, DT),
            cuts: &cuts,
            ni_dbm: &self.scratch.ni_dbm,
        };
        if let Some(log) = self.delivery_log.as_mut() {
            log.clear();
        }
        st.metrics.messages_delivered += st.channel.deliver_observed(
            &air,
            &mut self.scratch.inboxes,
            &mut self.scratch.transmitted,
            self.delivery_log.as_mut(),
        );
        st.metrics.station_received += self.scratch.inboxes[GROUND_STATION as usize].len() as u64;
        if let Some(c) = st.channel.radio_mut() {
            c.observe_radio(&air, &self.scratch.transmitted);
        }

        // 5. Every drone decides against the same frozen state.
        let map = PublicMap { terrain, roads };
        let n = st.drones.len();
        for k in 0..n {
            let i = if self.decide_reversed { n - 1 - k } else { k };
            let d = &mut st.drones[i];
            let view = LocalView {
                tick: t,
                dt: DT,
                id: d.id,
                nav: NavState {
                    pos: d.kin.pos,
                    vel: d.kin.vel,
                },
                guarded: d.guarded,
                inbox: &self.scratch.inboxes[d.id as usize],
                observations: &self.scratch.observations[i],
                map,
                mission: &self.mission,
                params,
                sensor,
                tracking,
                search,
                custody,
                radio: &sc.radio,
                radio_observation: st
                    .channel
                    .radio()
                    .and_then(|c| c.jamming.observations.get(d.id as usize)),
                rng_key: d.rng_key,
            };
            let out = &mut self.scratch.intents[i];
            out.clear();
            d.brain.decide(&view, out);
        }

        // 6. Apply every drone's intents together.
        for (d, out) in st.drones.iter_mut().zip(self.scratch.intents.iter_mut()) {
            d.command = out.motion;
            if out.record.last_change_tick == t
                && matches!(out.record.reason, Reason::Won { from: Some(_), .. })
            {
                st.metrics.custody_transfers += 1;
            }
            d.record = out.record.clone();
            for o in out.outbox.drain(..) {
                let msg = Message {
                    from: d.id,
                    seq: stamp(&mut st.next_seq, d.id),
                    to: o.to,
                    sent_tick: t,
                    payload: o.payload,
                };
                st.metrics.record_send(&msg);
                st.channel.send(msg);
            }
        }

        // 7. The ground station processes what it received and relays operator intent.
        let station_view = StationView {
            tick: t,
            dt: DT,
            inbox: &self.scratch.inboxes[GROUND_STATION as usize],
            operator_inputs: &self.scratch.due_inputs,
            map,
            mission: &self.mission,
            tracking,
            radio: &sc.radio,
            radio_observation: st
                .channel
                .radio()
                .and_then(|c| c.jamming.observations.first()),
            antenna_m: sc.antenna_m(t),
            drone: params,
            sensor,
            custody,
        };
        self.scratch.station_intents.outbox.clear();
        self.event_tracker.picture_before.clear();
        self.event_tracker
            .picture_before
            .extend(st.station.picture().iter().map(|t| (t.id, t.est.pos())));
        st.station
            .decide(&station_view, &mut self.scratch.station_intents);
        for o in self.scratch.station_intents.outbox.drain(..) {
            let msg = Message {
                from: GROUND_STATION,
                seq: stamp(&mut st.next_seq, GROUND_STATION),
                to: o.to,
                sent_tick: t,
                payload: o.payload,
            };
            st.metrics.record_send(&msg);
            st.channel.send(msg);
        }

        // 8. The evaluator compares the operator picture with truth. Nothing reads it back.
        if let Some(channel) = st.channel.radio_mut() {
            crate::jamming_evidence::evaluate_tick(
                channel,
                &st.station,
                &self.scratch.inboxes[GROUND_STATION as usize],
                sc,
                terrain,
                t,
            );
            crate::jamming_evidence::evaluate_classifications(
                channel,
                sc,
                terrain,
                t,
                st.drones.iter().map(|drone| {
                    (
                        drone.kin.pos,
                        drone
                            .brain
                            .radio_report()
                            .is_some_and(|report| report.jammed),
                    )
                }),
            );
            for drone in &st.drones {
                channel.jamming.evidence.jammed_node_ticks += u64::from(
                    drone
                        .brain
                        .radio_report()
                        .is_some_and(|report| report.jammed),
                );
                channel.jamming.evidence.deaf_node_ticks +=
                    u64::from(t.saturating_sub(drone.brain.heard_station().unwrap_or(0)) > 100);
            }
        }
        self.scratch.vehicle_truth.clear();
        self.scratch.vehicle_truth.extend(
            st.vehicles
                .iter()
                .zip(&self.scratch.vehicle_ground)
                .map(|(v, &pos)| VehicleTruth {
                    pos,
                    vel: vehicles::velocity(v, roads),
                    in_area: self.mission.areas.is_empty()
                        || area_priority(&self.mission.areas, pos).is_some(),
                }),
        );
        st.evaluator.update(
            t,
            DT,
            &self.scratch.vehicle_truth,
            st.station.picture(),
            &self.scratch.detected,
        );
        // What the team watches, from each drone's own tracks, heard by the station or not.
        st.evaluator.watch(
            t,
            DT,
            &self.scratch.vehicle_truth,
            st.drones.iter().map(|d| d.brain.perception().tracks()),
        );
        // Duplicate custody and the counts beside it (M2 spec §13), on the state at the end of the tick: each vehicle's
        // slots by the truth, and each drone's duty by its own state. Read here and by nothing else.
        let intent = st.station.intent();
        self.scratch.vehicle_slots.clear();
        self.scratch.vehicle_slots.extend(
            self.scratch
                .vehicle_truth
                .iter()
                .map(|v| true_slots(intent, &self.mission.areas, custody, v.pos)),
        );
        self.scratch.on_duty.clear();
        self.scratch
            .on_duty
            .extend(st.drones.iter().filter_map(|d| on_duty(d.brain.custody()?)));
        st.evaluator.identity(
            &mut self.scratch.identity_scratch,
            &self.scratch.vehicle_truth,
            &self.scratch.vehicle_slots,
            &self.scratch.on_duty,
            TrackingParams::ticks(custody.round_period_s, DT),
        );
        st.evaluator.names(
            &mut self.scratch.identity_scratch,
            &self.scratch.vehicle_truth,
            st.drones.iter().map(|d| d.brain.perception().tracks()),
        );
        // The claims resolved against the truth (M2 spec §5.2). Each claim made this tick is kept with the vehicle its
        // position stands for, and each round of this tick hands over the claims it read with what each resolved to:
        // the brain resolves, and only here is the truth set beside it.
        st.evaluator.claims(
            t,
            TrackingParams::ticks(custody.lease_s, DT),
            &self.scratch.vehicle_truth,
            st.drones.iter().filter_map(|d| {
                let claim = d.brain.custody()?.claims().get(d.id)?;
                (claim.tick == t).then_some((d.id, claim.on?.pos))
            }),
        );
        for (d, out) in st.drones.iter().zip(&self.scratch.intents) {
            if !out.resolutions.is_empty() {
                st.evaluator.resolutions(
                    &mut self.scratch.identity_scratch,
                    &self.scratch.vehicle_truth,
                    d.brain.perception().tracks(),
                    &out.resolutions,
                );
            }
        }
        // How many custody drones have no live order of the station's: all of them, unless the station allocates.
        let (mut custody_drones, mut without_order) = (0, 0);
        for c in st.drones.iter().filter_map(|d| d.brain.custody()) {
            custody_drones += 1;
            without_order += u64::from(c.order(t).is_none());
        }
        st.evaluator.orders(t, without_order, custody_drones);
        // The station's contact with each drone, by its own rule (M2 spec §7.2), as of this tick.
        self.scratch.heartbeat_ages.clear();
        let mut heard = 0;
        for c in fleet_contact(st.station.fleet(), sc.fleet.count(), t, contact) {
            heard += u64::from(c.heard);
            self.scratch.heartbeat_ages.push(c.age);
        }
        st.evaluator.contact(&self.scratch.heartbeat_ages, heard);

        // Inboxes are consumed.
        for inbox in &mut self.scratch.inboxes {
            inbox.clear();
        }
        st.tick = t;
        self.display_events(t);
    }

    pub fn drone_info(&self, id: NodeId) -> Option<DroneInfo> {
        let b = &self.bundle;
        self.drone(id).map(|d| DroneInfo {
            id: d.id,
            tick: self.state.tick,
            pos: d.kin.pos,
            vel: d.kin.vel,
            agl: d.kin.pos.u - b.terrain.height_at(d.kin.pos.horiz()),
            record: d.record.clone(),
            command: d.command,
            footprint: crate::query::footprint(
                &b.scenario.sensor,
                &b.terrain,
                &self.mission.grid,
                d.kin.pos,
            ),
            numbers: (d.brain.perception().tracks().iter())
                .filter_map(|t| {
                    let op = self.operator_track_for(t.id, t.est.pos())?;
                    Some(TrackNumber {
                        track: t.id,
                        number: self.state.station.ledger().number(op)?,
                    })
                })
                .collect(),
            climb: d.brain.climb(),
            relay: (d.brain.custody()).is_some_and(|c| c.relay(self.state.tick)),
            teammates: (d.brain.custody()).map_or(0, |c| c.teammates().len() as u32),
        })
    }

    /// The scenario's public mission data: ground station, mission areas and search grid.
    pub fn mission(&self) -> &MissionPublic {
        &self.mission
    }

    /// Messages sent by drones since the start (the ground station's are left out).
    pub fn drone_messages_sent(&self) -> u64 {
        self.state.metrics.sent_by_node.iter().skip(1).sum()
    }
}

/// How many custody slots a vehicle at `pos` has by the truth, for the evaluator's count of the custodians beyond them
/// (`IdentitySummary`): the slot rule (`track_priority`) at the vehicle's true position, under the operator's intent as
/// the station holds it, for a track the operator has not set to high priority. That setting gives a second slot to
/// an identity and to no place, so the truth cannot say which vehicle has it: a vehicle's slots are its position's.
fn true_slots(
    intent: &MissionIntent,
    areas: &[MissionArea],
    custody: &CustodyParams,
    pos: Vec2,
) -> u8 {
    let priority = intent.priority(areas, pos);
    if priority.unwrap_or(custody.outside_priority) >= custody.high_priority {
        2
    } else {
        1
    }
}

/// A drone's duty as the evaluator's identity count reads it (M2 spec §13): the slot it holds or hands over, with its
/// own estimate of the position of the track it holds under that slot's identity. None while it searches, or holds no
/// track under that identity.
fn on_duty(brain: &CustodyBrain) -> Option<Held> {
    let (slot, handover) = match brain.duty() {
        Duty::Search { .. } => return None,
        Duty::Custody { slot, .. } => (slot, false),
        Duty::Handover { slot, .. } => (slot, true),
    };
    Some(Held {
        slot,
        pos: brain.perception().track(slot.track)?.est.pos(),
        handover,
    })
}

/// What the "why?" query returns for one drone.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DroneInfo {
    pub id: NodeId,
    /// The tick it answers for: the view draws a query only with a frame at or after that tick,
    /// and drops it on a seek until a fresh one arrives.
    pub tick: u64,
    pub pos: Vec3,
    pub vel: Vec3,
    /// Height above the terrain under the drone, m.
    pub agl: f64,
    pub record: DecisionRecord,
    pub command: Option<MotionCommand>,
    /// The grid cells its sensor could observe a vehicle at now (`query::footprint`).
    pub footprint: Vec<u32>,
    /// Each of its own tracks that links to an operator track (the custody links' rule,
    /// `operator_track_for`), with that track's station number: how the view names them.
    /// Station knowledge, not the drone's: for the Picture and Truth lenses only, never under View
    /// as, where the drone's own names stand.
    pub numbers: Vec<TrackNumber>,
    /// Its own climb (M2 spec §7.4), while climbed: when, the teammates already climbed then, and the drones it heard,
    /// itself among them. The drone's own state, as its record is: View as and, a heard drone's card read it.
    pub climb: Option<Climb>,
    /// Whether it is its team's relay now, by its own rule (`Stranded::relay`).
    pub relay: bool,
    /// The teammates it heard within the last 5 s.
    pub teammates: u32,
}

/// A drone's own track and the station number of the operator track it links to.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct TrackNumber {
    pub track: TrackId,
    pub number: u32,
}

#[cfg(test)]
mod central_tests;
#[cfg(test)]
mod heal_console_tests;
#[cfg(test)]
mod radio_event_tests;
#[cfg(test)]
mod tests;
