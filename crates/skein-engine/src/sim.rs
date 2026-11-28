//! The deterministic simulation: world truth, the fixed tick loop and operator inputs.

use crate::channel::{Air, ChannelModel, Delivery, IdealChannel, RadioChannel};
use crate::evaluator::{
    Evaluation, Evaluator, IdentityScratch, TeamWatch, VehicleTruth, displaced_another_name,
};
use crate::frame::LINK_MATCH_M;
use crate::jamming::{ExerciseInput, InputEntry, ScheduledExercise};
use crate::kinematics::{self, Kinematics};
use crate::links::{self, LinkCache};
use crate::scenario::{ChannelKind, Policy, ScenarioBundle};
use crate::sensing::{self, SensingInput};
use crate::snapshot::{self, Grid};
use crate::vehicles::{self, VehicleState};
use crate::{DT, TICK_HZ};
use core::f64::consts::TAU;
use serde::{Deserialize, Serialize};
use skein_autonomy::climb::Climb;
use skein_autonomy::custody::track_priority;
/// A dropped track's last measurement, in its events: re-exported so the web fixtures (`skein-cli`) name it.
pub use skein_autonomy::ledger::LastMeasured;
use skein_autonomy::ledger::{PictureLedger, TRAIL_PERIOD_TICKS};
use skein_autonomy::station::{Contact, Receipt};
use skein_autonomy::{
    CustodyBrain, DroneAutonomy, Duty, FleetEntry, PatrolBrain, StationBrain, Track,
};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::{CellGrid, MissionArea, MissionIntent, area_priority};
use skein_model::msg::{
    GROUND_STATION, Held, Message, NodeId, OperatorInput, ScheduledInput, SlotId, TrackId,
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
    /// policy holds one (R6); only the custody brain acts on it.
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
    /// Messages delivered to the ground station (node 0), for the strip's rate of what the station receives (F-7).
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
    /// `drone`'s terrain guard acted, as the station learned it (heal console design, item 5): a heartbeat it received
    /// on this tick carries the guard flag (`Heartbeat.guarded`, set when the guard acted since the drone's heartbeat
    /// before). From the station's fleet entries alone: the tick the guard acted on is world truth, which the log does
    /// not read, and a guard whose heartbeat is lost is never named.
    ClearanceGuard {
        drone: NodeId,
    },
    /// A track appeared in the operator picture: a vehicle detected and reported.
    TrackConfirmed {
        track: TrackId,
        /// Its station number (M1.5 notes §2.1).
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
    /// names none), by the station's picture too. In the evaluator's input (H-1, never the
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
    /// unheld: `held` custodians (0 when no custody link reaches it at all) of `slots` (M1.5 notes §3.1). Presentation only.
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
    /// Who holds intent version `version`, as the station knows it (heal console design, item 4): `received` of the
    /// scenario's `fleet` drones last reported a version at or above it (`Sim::receipt`, from heartbeats alone). Logged
    /// on the tick the station makes the version, and again on each tick the count changes, so the newest at or before
    /// a tick is the receipt at that tick. An order's version is the one made on the tick the station applied it.
    IntentReceipt {
        version: u32,
        received: u32,
        fleet: u32,
    },
}

/// A track turns stale when its age (ticks since its last measurement) reaches this, s (M1.5 notes §3.1; standards ruling
/// 3): the one threshold every view of age uses (`ViewConfig::stale_after_s`; the web's `trackState.ts`).
pub const TRACK_STALE_S: f64 = 10.0;

/// The nearest other operator track a dropped track lay beside at its last measurement (`duplicate_of`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Neighbor {
    pub number: u32,
    pub distance_m: f64,
}

/// A track's custody against its slots, as the operator view counts it (`custody_class`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum CustodyClass {
    Met,
    Short,
    Unheld,
}

/// The custody class of a track that `custodians` drones hold in custody, that some custody link reaches (`linked`, a
/// drone handing over included) and that has `slots` slots (the web's `custodyClassOf`, the same rule): unheld when no
/// link reaches it, short with at least one custodian and fewer than its slots, else met. A drone handing over holds the
/// track (make-before-break) but is no custodian, as M1.5b's track card counts it (`trackCard.ts`, `handingOnly`: a track
/// only handovers reach reads as handed over, not short), so such a track is met whatever its slots.
fn custody_class(custodians: u32, linked: bool, slots: u32) -> CustodyClass {
    if !linked {
        CustodyClass::Unheld
    } else if custodians > 0 && custodians < slots {
        CustodyClass::Short
    } else {
        CustodyClass::Met
    }
}

/// Each operator track the custody links reach (`links`: each link's track, and whether its drone is handing it over, as
/// `custody_holders` gives them): its custodians, and that a link reaches it. A drone handing over links the track but is
/// no custodian (`custody_class`); a track no link reaches is not in the map. The one place the count is written.
fn custody_counts(
    links: impl IntoIterator<Item = (TrackId, bool)>,
) -> BTreeMap<TrackId, (u32, bool)> {
    let mut counts: BTreeMap<TrackId, (u32, bool)> = BTreeMap::new();
    for (id, handover) in links {
        let l = counts.entry(id).or_insert((0, false));
        l.0 += u32::from(!handover);
        l.1 = true;
    }
    counts
}

/// A numbered track's conditions at the end of a tick: what the next tick's transition events compare with (C1).
#[derive(Clone, Copy, Debug, PartialEq)]
struct TrackCondition {
    track: TrackId,
    class: CustodyClass,
    custodians: u32,
    slots: u32,
    stale: bool,
}

/// An operator track as the duplicate rule compares it: its station number, its current estimate and its trail, newest
/// first.
type Candidate<'a> = (u32, Vec2, &'a [[f32; 2]]);

/// The duplicate rule (M1.5 notes §3.1, I-A; F26): the nearest of `others` (number, current estimate, trail newest first
/// at `trail_tick`) within `LINK_MATCH_M` of a dropped track at its last measurement `last`, both at the same moment. The
/// other track stands where its trail sampled it at the last whole second at or before `last.tick` (at most 1 s earlier,
/// under 20 m at 20 m/s); one with no sample that old is compared at the drop instead, the dropped track's coasted estimate
/// `coasted` against its current estimate. Ties go to the smaller number. Presentation only.
pub(crate) fn duplicate_of(
    last: LastMeasured,
    coasted: Vec2,
    others: &[Candidate<'_>],
    trail_tick: u64,
) -> Option<Neighbor> {
    let whole = last.tick - last.tick % TRAIL_PERIOD_TICKS;
    let at = Vec2::new(last.e, last.n);
    let mut best: Option<Neighbor> = None;
    for &(number, now, trail) in others {
        let sample = (whole <= trail_tick)
            .then(|| ((trail_tick - whole) / TRAIL_PERIOD_TICKS) as usize)
            .and_then(|k| trail.get(k));
        let distance_m = match sample {
            Some(&[e, n]) => (Vec2::new(f64::from(e), f64::from(n)) - at).norm(),
            None => (now - coasted).norm(),
        };
        if distance_m <= LINK_MATCH_M
            && best.is_none_or(|b| {
                distance_m
                    .total_cmp(&b.distance_m)
                    .then(number.cmp(&b.number))
                    .is_lt()
            })
        {
            best = Some(Neighbor { number, distance_m });
        }
    }
    best
}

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

pub struct Sim {
    bundle: Arc<ScenarioBundle>,
    mission: MissionPublic,
    pub(crate) state: SimState,
    inboxes: Vec<Vec<Message>>,
    intents: Vec<Intents>,
    station_intents: StationIntents,
    due_inputs: Vec<OperatorInput>,
    /// Step 3 output, consumed in step 5 of the same tick: each drone's detections.
    observations: Vec<Vec<Detection>>,
    /// Which vehicles some drone detected this tick (for the evaluator).
    detected: Vec<bool>,
    vehicle_ground: Vec<Vec2>,
    vehicle_truth: Vec<VehicleTruth>,
    /// Step 8's input to the evaluator's identity count, refilled every tick: how many custody slots each vehicle has
    /// by the truth (`true_slots`), and each drone's duty with its own estimate of its slot's track; then the count's
    /// own buffers. Scratch, outside the state and the digest.
    vehicle_slots: Vec<u8>,
    on_duty: Vec<Held>,
    identity_scratch: IdentityScratch,
    /// The operator picture's identities and estimates before this tick's station step: a drop's coasted estimate, the
    /// duplicate rule's fallback; refilled from the state in step 7, so exact after a restore.
    picture_before: Vec<(TrackId, Vec2)>,
    /// Each numbered track's conditions at the end of the latest tick (C1): the transition events' "before". Recomputed
    /// from the state at the end of `load_snapshot`, so a restored run emits what a straight run does. Outside the state.
    conditions: BTreeMap<u32, TrackCondition>,
    /// Each drone's contact and newest heartbeat's sent tick at the end of the latest tick, ids 1..=N, by the station's
    /// rule (`contact_into`): the contact events' "before", and the tick against which a heartbeat is new to the
    /// station (the clearance guard's, read from its flag).
    /// Recomputed from the state in `load_snapshot`; `(false, None)` for each drone before the first tick. Presentation,
    /// outside the state and the digest.
    contact_before: Vec<(bool, Option<u64>)>,
    /// Scratch for this tick's contact in `display_events`, swapped with `contact_before`: no allocation per tick.
    contact_now: Vec<(bool, Option<u64>)>,
    /// Each drone's custody by the station's custody picture at the end of the latest tick (`custody_into`), ids 1..=N:
    /// the custody takes' "before" (U10). A cache of the state, not state: `load_snapshot` rebuilds it from the restored
    /// fleet entries, operator picture and ledger, as `custody_into` reads them; none for each drone before the first tick.
    /// Presentation, outside the state and the digest.
    custody_before: Vec<Option<Custodian>>,
    /// Scratch for this tick's custody in `display_events`, swapped with `custody_before`: no allocation per tick.
    custody_now: Vec<Option<Custodian>>,
    /// Station-derived alert predicates, outside state/digest, rebuilt after snapshot restore.
    degraded_before: Vec<bool>,
    degraded_now: Vec<bool>,
    region_raised_before: bool,
    /// Each intent version's receipt count at the end of the latest tick (`receipts_into`), version `i + 1` at index
    /// `i`: the receipt events' "before". A cache of the state, rebuilt in `load_snapshot`; empty before the first order.
    /// Presentation, outside the state and the digest.
    receipts_before: Vec<u32>,
    /// Scratch for this tick's receipts in `display_events`, swapped with `receipts_before`.
    receipts_now: Vec<u32>,
    /// Step 4's antenna positions by node id, on the radio channel; scratch, refilled every tick.
    positions: Vec<Vec3>,
    /// Derived receiver levels and physical transmitters; rebuilt after restore, never hashed.
    ni_dbm: Vec<f64>,
    pub(crate) truth_interference: std::cell::RefCell<Option<crate::radio_view::InterferenceTruth>>,
    transmitted: Vec<bool>,
    /// The OD36 delivery log: this tick's receiver outcomes, `None` unless a runner turns it on. Observation only, outside
    /// the state, the digest and a snapshot; never on in the WASM build.
    delivery_log: Option<Vec<Delivery>>,
    /// Step 8's ages of the station's newest heartbeat from each drone, in drone order; scratch,
    /// refilled every tick.
    heartbeat_ages: Vec<u64>,
    events: Vec<Event>,
    /// Test only: each tick's display events as the evaluator loop reads them (H-1), the drones' own custody wins where the
    /// operator's log has the station's takes (U10), so the churn tests re-derive the evaluator's count from its input.
    /// Never in the state, the digest or a snapshot.
    #[cfg(test)]
    unfiltered: Vec<Event>,
    /// Test only: every clearance guard of the truth step before the operator-log filter (U10), so the guard tests compare
    /// the log with exactly the guards the station heard. Never in the state, the digest or a snapshot.
    #[cfg(test)]
    unfiltered_guards: Vec<Event>,
    /// Test hook: run decisions in reverse order to prove order independence.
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
            inboxes: vec![Vec::new(); n + 1],
            intents: vec![Intents::default(); n],
            station_intents: StationIntents::default(),
            due_inputs: Vec::new(),
            observations: vec![Vec::new(); n],
            detected: vec![false; vehicle_count],
            vehicle_ground: Vec::with_capacity(vehicle_count),
            vehicle_truth: Vec::with_capacity(vehicle_count),
            vehicle_slots: Vec::with_capacity(vehicle_count),
            on_duty: Vec::with_capacity(n),
            identity_scratch: IdentityScratch::default(),
            picture_before: Vec::new(),
            conditions: BTreeMap::new(),
            contact_before: vec![(false, None); n],
            contact_now: vec![(false, None); n],
            custody_before: vec![None; n],
            custody_now: vec![None; n],
            degraded_before: vec![false; n],
            degraded_now: vec![false; n],
            region_raised_before: false,
            receipts_before: Vec::new(),
            receipts_now: Vec::new(),
            positions: Vec::new(),
            ni_dbm: Vec::with_capacity(n + 1),
            truth_interference: std::cell::RefCell::new(None),
            transmitted: Vec::with_capacity(n + 1),
            delivery_log: None,
            heartbeat_ages: Vec::with_capacity(n),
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
        self.positions.clear();
        if let Some(c) = self.state.channel.radio_mut() {
            links::fill_positions(
                &mut self.positions,
                sc,
                &self.bundle.terrain,
                self.state.tick,
                self.state.drones.iter().map(|d| d.kin.pos),
            );
            if initialize {
                c.jamming.refresh(
                    sc,
                    &self.bundle.terrain,
                    &self.positions,
                    self.state.tick,
                    TrackingParams::ticks(sc.radio.refresh_s, DT),
                    &mut self.ni_dbm,
                );
                c.set_links(LinkCache::new_with_ni(
                    &self.positions,
                    &self.bundle.terrain,
                    &sc.radio,
                    &sc.active_cuts(self.state.tick, self.positions.len()),
                    &self.ni_dbm,
                ));
            } else {
                c.jamming
                    .fill_ni(&sc.radio, &self.positions, &mut self.ni_dbm);
            }
        }
    }

    pub fn jamming_evidence(&self) -> Option<&crate::jamming::JammingEvidence> {
        self.state.channel.radio().map(|c| &c.jamming.evidence)
    }

    pub fn noise_dbm(&self, node: NodeId) -> f64 {
        self.ni_dbm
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
        &self.observations
    }
    /// Which vehicles some drone's sensor detected in the latest tick's sensing step, by vehicle
    /// index: world truth, for the evaluator and the run export. A `Sim` field outside `SimState`,
    /// so the digest never reads it.
    pub fn detected(&self) -> &[bool] {
        &self.detected
    }
    pub fn metrics(&self) -> &Metrics {
        &self.state.metrics
    }
    /// Record each receiver's outcome in step 4 (the OD36 delivery log), from the next step on. Observation only: it changes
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

    /// Test only: the display events since the last call as the evaluator loop read them (H-1): the evaluator's input,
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
        self.due_inputs.clear();
        for s in st.pending.drain(..due) {
            self.events.push(Event {
                tick: t,
                kind: EventKind::OperatorInput(s.input.clone()),
            });
            self.due_inputs.push(s.input);
        }
        st.metrics.inputs_applied += self.due_inputs.len() as u64;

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
                // learns of a guard from the drone's next heartbeat (`display_events`; heal console design, item 5).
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
        self.vehicle_ground.clear();
        self.vehicle_ground.extend(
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
                vehicles: &self.vehicle_ground,
            },
            st.drones.iter().map(|d| (d.id, d.kin.pos)),
            &mut self.observations,
            &mut self.detected,
        );

        // 4. The channel delivers what was sent during the previous tick (M2 spec §3.4), from the
        // antennas' positions after step 2.
        let sc = &bundle.scenario;
        self.positions.clear();
        if !sc.channel.is_ideal() {
            links::fill_positions(
                &mut self.positions,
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
                &self.positions,
                t,
                TrackingParams::ticks(sc.radio.refresh_s, DT),
                &mut self.ni_dbm,
            );
        }
        let air = Air {
            seed,
            tick: t,
            pos: &self.positions,
            terrain,
            radio: &sc.radio,
            stagger: TrackingParams::ticks(sc.radio.refresh_s, DT),
            cuts: &cuts,
            ni_dbm: &self.ni_dbm,
        };
        if let Some(log) = self.delivery_log.as_mut() {
            log.clear();
        }
        st.metrics.messages_delivered += st.channel.deliver_observed(
            &air,
            &mut self.inboxes,
            &mut self.transmitted,
            self.delivery_log.as_mut(),
        );
        st.metrics.station_received += self.inboxes[GROUND_STATION as usize].len() as u64;
        if let Some(c) = st.channel.radio_mut() {
            c.observe_radio(&air, &self.transmitted);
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
                inbox: &self.inboxes[d.id as usize],
                observations: &self.observations[i],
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
            let out = &mut self.intents[i];
            out.clear();
            d.brain.decide(&view, out);
        }

        // 6. Apply every drone's intents together.
        for (d, out) in st.drones.iter_mut().zip(self.intents.iter_mut()) {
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
            inbox: &self.inboxes[GROUND_STATION as usize],
            operator_inputs: &self.due_inputs,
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
        self.station_intents.outbox.clear();
        self.picture_before.clear();
        self.picture_before
            .extend(st.station.picture().iter().map(|t| (t.id, t.est.pos())));
        st.station.decide(&station_view, &mut self.station_intents);
        for o in self.station_intents.outbox.drain(..) {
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
                &self.inboxes[GROUND_STATION as usize],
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
        self.vehicle_truth.clear();
        self.vehicle_truth.extend(
            st.vehicles
                .iter()
                .zip(&self.vehicle_ground)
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
            &self.vehicle_truth,
            st.station.picture(),
            &self.detected,
        );
        // What the team watches, from each drone's own tracks, heard by the station or not.
        st.evaluator.watch(
            t,
            DT,
            &self.vehicle_truth,
            st.drones.iter().map(|d| d.brain.perception().tracks()),
        );
        // Duplicate custody and the counts beside it (M2 spec §13), on the state at the end of the tick: each vehicle's
        // slots by the truth, and each drone's duty by its own state. Read here and by nothing else.
        let intent = st.station.intent();
        self.vehicle_slots.clear();
        self.vehicle_slots.extend(
            self.vehicle_truth
                .iter()
                .map(|v| true_slots(intent, &self.mission.areas, custody, v.pos)),
        );
        self.on_duty.clear();
        self.on_duty
            .extend(st.drones.iter().filter_map(|d| on_duty(d.brain.custody()?)));
        st.evaluator.identity(
            &mut self.identity_scratch,
            &self.vehicle_truth,
            &self.vehicle_slots,
            &self.on_duty,
            TrackingParams::ticks(custody.round_period_s, DT),
        );
        st.evaluator.names(
            &mut self.identity_scratch,
            &self.vehicle_truth,
            st.drones.iter().map(|d| d.brain.perception().tracks()),
        );
        // The claims resolved against the truth (M2 spec §5.2). Each claim made this tick is kept with the vehicle its
        // position stands for, and each round of this tick hands over the claims it read with what each resolved to:
        // the brain resolves, and only here is the truth set beside it.
        st.evaluator.claims(
            t,
            TrackingParams::ticks(custody.lease_s, DT),
            &self.vehicle_truth,
            st.drones.iter().filter_map(|d| {
                let claim = d.brain.custody()?.claims().get(d.id)?;
                (claim.tick == t).then_some((d.id, claim.on?.pos))
            }),
        );
        for (d, out) in st.drones.iter().zip(&self.intents) {
            if !out.resolutions.is_empty() {
                st.evaluator.resolutions(
                    &mut self.identity_scratch,
                    &self.vehicle_truth,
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
        self.heartbeat_ages.clear();
        let mut heard = 0;
        for c in fleet_contact(st.station.fleet(), sc.fleet.count(), t, contact) {
            heard += u64::from(c.heard);
            self.heartbeat_ages.push(c.age);
        }
        st.evaluator.contact(&self.heartbeat_ages, heard);

        // Inboxes are consumed.
        for inbox in &mut self.inboxes {
            inbox.clear();
        }
        st.tick = t;
        self.display_events(t);
    }

    /// Each intent version's receipt count now, versions 1 to the station's, into `out` (reused): `Sim::receipt`'s
    /// `received`, the one count the receipt events and the order's card read. Nothing while no order has been given.
    fn receipts_into(&self, out: &mut Vec<u32>) {
        out.clear();
        out.extend((1..=self.state.station.intent().version).map(|v| self.receipt(v).received));
    }

    /// Each drone's contact and newest heartbeat's sent tick, by the station's rule, ids 1..=N, into
    /// `out` (reused: no allocation per tick).
    fn contact_into(&self, out: &mut Vec<(bool, Option<u64>)>) {
        out.clear();
        let fleet = self.station_fleet();
        out.extend(
            self.station_contact()
                .map(|c| (c.heard, fleet.get(&c.id).map(|e| e.reported_tick))),
        );
    }

    /// The timeline's events for tick `t` (spec §7.5), from the operator picture's changes during
    /// the station step, the custody takes the station's custody picture shows (U10), and each
    /// numbered track's custody and age against its conditions at the end of the last tick.
    /// Presentation only, like frames. The drones' own custody wins feed the evaluator's churn
    /// count instead, which nothing reads back, after the picture's renames, which come first in
    /// the order the picture made them.
    fn display_events(&mut self, t: u64) {
        // The station's contact with each drone, and its custody picture, at the end of this tick (U10), into the reused
        // buffers.
        let mut contact = std::mem::take(&mut self.contact_now);
        self.contact_into(&mut contact);
        let mut custody = std::mem::take(&mut self.custody_now);
        self.custody_into(&mut custody);
        let mut degraded = std::mem::take(&mut self.degraded_now);
        self.degraded_into(&custody, &mut degraded);
        let mut receipts = std::mem::take(&mut self.receipts_now);
        self.receipts_into(&mut receipts);
        let raised = self
            .state
            .station
            .measured_region()
            .first_raised(t, DT, self.bundle.scenario.radio.noise_floor_dbm)
            .copied();
        let now = self.track_conditions();
        let station = &self.state.station;
        let (picture, renames, ledger) = (
            station.picture(),
            station.picture_renames(),
            station.ledger(),
        );
        let mut out = Vec::new();
        let mut push = |kind| out.push(Event { tick: t, kind });
        for kind in rename_events(renames, ledger) {
            push(kind);
        }
        let has = |id: &TrackId| picture.binary_search_by(|t| t.id.cmp(id)).is_ok();
        // Every operator track after the step, as the duplicate rule compares it (number, estimate, trail): built only on a
        // tick that drops a track, so the other ticks allocate nothing for it (pre-flight L19).
        let mut others: Option<Vec<Candidate<'_>>> = None;
        for &(id, coasted) in &self.picture_before {
            if !has(&id) && !renames.iter().any(|(old, _)| *old == id) {
                // Every track of the picture before the step has a number and a last measurement.
                let dropped = ledger.dropped().iter().find(|d| d.id == id);
                debug_assert!(
                    dropped.is_some(),
                    "tick {t}: the ledger did not record {id:?}'s drop"
                );
                let number = dropped.map_or(0, |d| d.number);
                let last_measured = dropped.map_or(
                    LastMeasured {
                        e: coasted.e,
                        n: coasted.n,
                        tick: t,
                    },
                    |d| d.last,
                );
                let others = others.get_or_insert_with(|| {
                    (picture.iter())
                        .filter_map(|tr| {
                            let n = ledger.number(tr.id)?;
                            Some((n, tr.est.pos(), ledger.trail(n)))
                        })
                        .collect()
                });
                let neighbor = duplicate_of(last_measured, coasted, others, ledger.trail_tick());
                push(EventKind::TrackDropped {
                    track: id,
                    number,
                    last_measured,
                    neighbor,
                });
            }
        }
        for tr in picture {
            let was = (self.picture_before)
                .binary_search_by(|(id, _)| id.cmp(&tr.id))
                .is_ok();
            if !was && !renames.iter().any(|(_, new)| *new == tr.id) {
                push(EventKind::TrackConfirmed {
                    track: tr.id,
                    number: ledger.number(tr.id).unwrap_or(0),
                });
            }
        }
        // Contact transitions (U10), against the tick before; `load_snapshot` recomputes the before
        // state, so a resumed run logs what a straight one does.
        for (i, (&(was, before), &(is, reported))) in
            self.contact_before.iter().zip(&contact).enumerate()
        {
            let drone = i as NodeId + 1;
            match (was, is, before) {
                (true, false, _) => push(EventKind::ContactLost {
                    drone,
                    last: reported.unwrap_or(0),
                }),
                (false, true, Some(last)) => push(EventKind::ContactRegained { drone, last }),
                _ => {}
            }
        }
        // A clearance guard, as the station learned it (heal console design, item 5): a heartbeat received on this tick
        // (the fleet entry's sent tick moved since the tick before) that carries the guard flag. The station's fleet
        // entries alone: `kinematics::step`'s answer in step 2 is truth, counted in the metric and never logged.
        for (i, (&(_, before), &(_, reported))) in
            self.contact_before.iter().zip(&contact).enumerate()
        {
            let drone = i as NodeId + 1;
            if reported != before && station.fleet().get(&drone).is_some_and(|e| e.guarded) {
                push(EventKind::ClearanceGuard { drone });
            }
        }
        // An order's receipt (heal console design, item 4): each intent version's count by `Sim::receipt`, on the tick
        // the station makes the version (no count before) and on each tick the count moves. Heartbeats alone.
        let fleet = self.bundle.scenario.fleet.count();
        for (i, &received) in receipts.iter().enumerate() {
            if self.receipts_before.get(i) != Some(&received) {
                push(EventKind::IntentReceipt {
                    version: i as u32 + 1,
                    received,
                    fleet,
                });
            }
        }
        for (i, (&was, &is)) in self.degraded_before.iter().zip(&degraded).enumerate() {
            if was != is {
                push(EventKind::DegradedCustodian {
                    drone: i as NodeId + 1,
                    active: is,
                });
            }
        }
        if !self.region_raised_before
            && let Some(report) = raised
        {
            push(EventKind::InterferenceMeasured {
                drone: report.reporter,
                e: report.pos.e,
                n: report.pos.n,
            });
        }
        // The drones' own custody wins (world truth): the evaluator's input, which the operator's log replaces with the
        // station's takes below. A take is from a claim under another name when the round that made it, on this tick,
        // read the displaced holder's claim onto the slot taken under another name than the taker's own: the takers of
        // such are noted for the churn count, from what each round exposed and nothing else.
        let wins = out.len();
        let mut from_another_name: Vec<NodeId> = Vec::new();
        for (d, round) in self.state.drones.iter().zip(&self.intents) {
            if d.record.last_change_tick != t {
                continue;
            }
            let (slot, from) = match d.record.reason {
                Reason::Won { slot, from } => (slot, from),
                Reason::LeaseExpired { slot } => (slot, None),
                _ => continue,
            };
            if from.is_some_and(|from| displaced_another_name(&round.resolutions, from, slot)) {
                from_another_name.push(d.id);
            }
            let matched = d
                .brain
                .perception()
                .track(slot.track)
                .and_then(|own| self.operator_track_for(own.id, own.est.pos()));
            let number = matched.and_then(|id| ledger.number(id));
            out.push(Event {
                tick: t,
                kind: EventKind::Custody {
                    drone: d.id,
                    track: matched.unwrap_or(slot.track),
                    from,
                    number,
                },
            });
        }
        let wins = wins..out.len();
        let mut push = |kind| out.push(Event { tick: t, kind });
        // The transitions (M1.5 notes §3.1): each numbered track against its conditions at the end of the last tick. A
        // track new to the picture compares with "met and fresh", so one that enters unheld reports it. A number a merge
        // retired or a drop ended leaves `now` and emits nothing: the web closes its entries at the `TrackRenamed.retired`
        // or the `TrackDropped` (notes §3.2).
        for (&number, c) in &now {
            let before = self.conditions.get(&number);
            let was = before.map_or(CustodyClass::Met, |b| b.class);
            if c.class != CustodyClass::Met && c.class != was {
                let held = if c.class == CustodyClass::Unheld {
                    0
                } else {
                    c.custodians
                };
                push(EventKind::CustodyShort {
                    track: c.track,
                    number,
                    held,
                    slots: c.slots,
                });
            } else if c.class == CustodyClass::Met && was != CustodyClass::Met {
                push(EventKind::CustodyMet {
                    track: c.track,
                    number,
                });
            }
            let was_stale = before.is_some_and(|b| b.stale);
            if c.stale && !was_stale {
                push(EventKind::TrackStale {
                    track: c.track,
                    number,
                });
            } else if !c.stale && was_stale {
                push(EventKind::TrackFresh {
                    track: c.track,
                    number,
                });
            }
        }
        for e in &out {
            match e.kind {
                EventKind::TrackRenamed { old, new, .. } => self.state.evaluator.rename(old, new),
                EventKind::Custody {
                    drone,
                    track,
                    from: Some(from),
                    ..
                } => {
                    // A drone changes its duty once a tick, so a taker noted above took this slot.
                    let another_name = from_another_name.contains(&drone);
                    self.state
                        .evaluator
                        .transfer(t, track, from, drone, another_name);
                }
                _ => {}
            }
        }
        // Test only: the evaluator loop's input, the drones' own wins among it, taken before the swap below.
        #[cfg(test)]
        self.unfiltered.extend(out.iter().cloned());
        // The operator's log names a custody event only from the station's own data (U10): in the drones' wins' place, the
        // takes its custody picture shows (`custody_takes`), every numbered track of the picture now in `now`. After the
        // evaluator loop, so the churn count, world truth in the state, still counts every transfer and no digest moves (H-1).
        let heard_before = |i: usize| self.contact_before.get(i).is_some_and(|c| c.0);
        let takes = custody_takes(
            &self.custody_before,
            &custody,
            |n| now.contains_key(&n),
            heard_before,
        );
        out.splice(wins, takes.map(|kind| Event { tick: t, kind }));
        self.events.extend(out);
        self.conditions = now;
        self.contact_now = std::mem::replace(&mut self.contact_before, contact);
        self.custody_now = std::mem::replace(&mut self.custody_before, custody);
        self.degraded_now = std::mem::replace(&mut self.degraded_before, degraded);
        self.receipts_now = std::mem::replace(&mut self.receipts_before, receipts);
        self.region_raised_before = raised.is_some();
    }

    /// Heard, degraded sole custodians, from received heartbeats and station-matched custody.
    /// `custody_into` excludes silent drones and handovers; no decision record or source is read.
    /// Deaf-only alarms wait one heartbeat after contact returns, or for a heartbeat sent after
    /// the return. The first report may predate the drone hearing the station again. Jam reports
    /// remain immediate; D27's deaf classification itself is unchanged.
    fn degraded_into(&self, custody: &[Option<Custodian>], out: &mut Vec<bool>) {
        out.clear();
        for (i, held) in custody.iter().enumerate() {
            let id = i as NodeId + 1;
            let degraded = self.station_fleet().get(&id).is_some_and(|entry| {
                entry.contact(self.tick(), self.contact_ticks()) == Contact::Heard
                    && ((entry.deaf(self.tick(), 10 * u64::from(TICK_HZ))
                        && self.state.station.contact_confirmed(
                            id,
                            self.tick(),
                            self.contact_ticks(),
                        ))
                        || self.state.station.fleet_radio(id).is_some_and(|r| r.jammed))
            });
            out.push(
                degraded
                    && held.is_some_and(|held| {
                        custody
                            .iter()
                            .flatten()
                            .filter(|other| other.number == held.number)
                            .count()
                            == 1
                    }),
            );
        }
    }

    /// Each drone's custody by the station's custody picture now, ids 1..=N, into `out` (reused: no allocation per tick):
    /// the number and identity of the operator track `custody_holders` links it to in custody, and the slot its last
    /// heartbeat reported; none for a drone handing over (a holder but no custodian, as `custody_counts` counts it) or one
    /// the station links to nothing. Station data only: the fleet entries, the operator picture and the ledger.
    fn custody_into(&self, out: &mut Vec<Option<Custodian>>) {
        out.clear();
        out.resize(self.state.drones.len(), None);
        let (fleet, ledger) = (self.station_fleet(), self.state.station.ledger());
        for (drone, track, handover) in self.custody_holders() {
            let slot = fleet.get(&drone).and_then(|e| e.held).map(|h| h.slot);
            let at = (drone.checked_sub(1)).and_then(|i| out.get_mut(i as usize));
            if let (false, Some(number), Some(slot), Some(at)) =
                (handover, ledger.number(track), slot, at)
            {
                *at = Some(Custodian {
                    number,
                    track,
                    slot,
                });
            }
        }
    }

    /// Each numbered operator track's conditions now (C1, C2): its custody against its slots by the custody-link rule
    /// (`custody_holders`), its slots by the station's own priority rule (as the TRACK layer's), and whether its age has
    /// reached `TRACK_STALE_S`, counted in whole ticks.
    fn track_conditions(&self) -> BTreeMap<u32, TrackCondition> {
        // Per operator track: its custodians, and whether any link (a handover included) reaches it.
        let links = custody_counts(
            self.custody_holders()
                .map(|(_, id, handover)| (id, handover)),
        );
        let (intent, ledger) = (self.state.station.intent(), self.state.station.ledger());
        let custody = &self.bundle().scenario.custody;
        let stale_ticks = TrackingParams::ticks(TRACK_STALE_S, DT);
        let now = self.tick();
        let mut out = BTreeMap::new();
        for t in self.operator_picture() {
            let Some(number) = ledger.number(t.id) else {
                continue;
            };
            let (_, slots) =
                track_priority(intent, &self.mission().areas, custody, t.id, t.est.pos());
            let slots = u32::from(slots);
            let (custodians, linked) = links.get(&t.id).copied().unwrap_or((0, false));
            let class = custody_class(custodians, linked, slots);
            let stale = now.saturating_sub(t.meas_tick) >= stale_ticks;
            out.insert(
                number,
                TrackCondition {
                    track: t.id,
                    class,
                    custodians,
                    slots,
                    stale,
                },
            );
        }
        out
    }
}

/// The timeline's `TrackRenamed` events for one station step, from its identity changes in order
/// (`picture_renames`) and the ledger after the step. Each names the number its survivor holds at
/// the end of the step, followed through the step's later renames (a chain `A → B`, `B → C` names
/// C's number on both events), and the number a merge retired. Presentation only.
fn rename_events(
    renames: &[(TrackId, TrackId)],
    ledger: &PictureLedger,
) -> impl Iterator<Item = EventKind> {
    renames.iter().enumerate().map(|(i, &(old, new))| {
        let last = renames[i + 1..]
            .iter()
            .fold(new, |id, &(o, n)| if o == id { n } else { id });
        EventKind::TrackRenamed {
            old,
            new,
            number: ledger.number(last).unwrap_or(0),
            retired: ledger.retired().get(i).copied().flatten(),
        }
    })
}

/// A drone's custody as the station's custody picture shows it (`Sim::custody_into`): the station number and identity of
/// the operator track it holds, and the slot its last heartbeat reported holding (`Held::slot`, the auction's identity).
#[derive(Clone, Copy, Debug, PartialEq)]
struct Custodian {
    number: u32,
    track: TrackId,
    slot: SlotId,
}

/// The operator log's custody takes on one tick (U10), from each drone's custody in the station's custody picture at the
/// end of the tick before (`before`) and now (`now`), ids 1..=N, which numbers the picture holds now (`live`) and which
/// drones the station heard at the end of the tick before (`heard_before`, by index). A drone shown holding a number it was
/// not shown holding before takes that track, in drone order; a number, unlike an identity, survives the picture's renames.
/// Not a take: a link move, the drone shown on another number the tick before that the picture still holds, on the slot it
/// reports now, whether or not a new heartbeat brought the move. The drone reports the slot it reported before; the
/// station's match of it moved (the D48/T010 limit of `picture_held_track`), and a take would write "took custody" on both
/// tracks and name the drone the neighbour's last custodian. Nor is a loss and a win again between two heartbeats: the new
/// report names the slot the last one did, so the station sees no change, or, where it moves the match onto another number
/// still in the picture, a link move (Valley Watch seed 1, D23 at 11,107). A take onto a number's successor (the old number
/// merged or dropped) and a drone heard again stay takes: the station's picture continues there. Keyed by number, a drone
/// moving between two slots of one track takes nothing (engine review n-2); the drone that takes the slot it left names it,
/// as it names any drone that let go of the taker's very slot (engine re-review m-1).
///
/// Its previous holder is the lowest drone shown on the tick before holding that number on the very slot the taker now
/// reports, whether it still holds it (make-before-break keeps a displaced custodian reporting its slot until its own round
/// notices the challenger and it hands over, so two drones reporting one slot is what the station sees of a handover) or
/// has let go of it. A drone that held or let go of another slot of the track is no previous holder: two slots that change
/// on one tick are no handover (engine review m-1). A drone the station did not hear on the tick before names none: its
/// first report after a silence says it holds the slot, not that it took it from anyone (engine review I-1). Nor does a
/// renumber, the slot the taker reported the tick before carried onto its old number's successor: continuity, not a
/// handover (the controller's ruling on engine re-review m-2). Else none.
/// Station data only: nothing here reads a drone's record, so where two drones reported one slot the lowest is named.
fn custody_takes<'a>(
    before: &'a [Option<Custodian>],
    now: &'a [Option<Custodian>],
    live: impl Fn(u32) -> bool + 'a,
    heard_before: impl Fn(usize) -> bool + 'a,
) -> impl Iterator<Item = EventKind> + 'a {
    now.iter().enumerate().filter_map(move |(i, held)| {
        let c = (*held)?;
        let was = before.get(i).copied().flatten();
        if was.is_some_and(|w| w.number == c.number || (w.slot == c.slot && live(w.number))) {
            return None;
        }
        // A renumber: the slot it reported the tick before, on a number now gone (on a live one it was a link move, above).
        let renumber = was.is_some_and(|w| w.slot == c.slot);
        let on_the_slot =
            |b: &Option<Custodian>| b.is_some_and(|b| b.number == c.number && b.slot == c.slot);
        let from = (heard_before(i) && !renumber)
            .then(|| before.iter().position(on_the_slot))
            .flatten()
            .map(|j| j as NodeId + 1);
        Some(EventKind::Custody {
            drone: i as NodeId + 1,
            track: c.track,
            from,
            number: Some(c.number),
        })
    })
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

/// Must change whenever a snapshot's layout changes: `SimState`'s serialized layout or how the
/// snapshot encodes it (2: M1a's tracking state; 3: M1b's custody brain, track identity state and
/// decision records; 4: M1c's decision-record choice and operator intent; 5: M1d's coverage grids
/// kept apart, as patches; 6: M2a's churn count, keep-station, message sequence numbers, heartbeats
/// with activity, the held slot and `heard_station` (what each drone has heard from the station,
/// its `contact::StationContact`, and the station's `FleetEntry`), the radio channel
/// (`ChannelModel::Radio`, after `Ideal` so an ideal state's bytes are unchanged: its messages in
/// flight, link cache and stats), the station's display groups of the drones it does not hear
/// (`StationBrain::silent_groups`; whether the station hears a drone, `station::Contact`, derives
/// from `FleetEntry.reported_tick` and is not stored, nor is the groups' link memo) and evaluator
/// series (custody per 10 s, and the counts behind mesh contact and picture age); M1.5's station
/// ledger, numbers, last measured positions and trails, was also 6 on its own branch; 7: the two
/// merged, M2a's state with M1.5's ledger after the station's display groups; 8: the evaluator's
/// full association, its position error split fresh and stale and its NEES skips counted, owner
/// ruling OD39; 9: merge that evaluator with M2b's source registry, exercise queue, source-path
/// cache and radio sensor history, measurement-derived reports/classifier/region state,
/// measurement-window timestamps, the appended radio heartbeat payload, per-class delivery
/// counts and jamming evidence. M2b used 8 on its isolated branch, so the merged layout is 9; 10: M2c's heartbeat
/// fields (intent version, climbed, value, guard), the station's copies of them, each drone's guard and its brain's
/// guard latch; each brain's intent sync (bursts, last copy and send, pending advertisers); the station's received count;
/// each custody brain's stranded state (teammates heard, climb, the plan heard, since when the station's heartbeats
/// list none of its side, and while climbed the last one that named it) and the appended relay plan payload; the
/// station's releases: cut-off groups, reconnected-since ticks, helpers with their served sets, pre-climb altitudes
/// and levels, their passing turns in a row and, once they start down, their descents, the release list and its plan
/// schedule (the seq, the last plan sent and the last that listed anyone), and the passing turns a helper needs; 11:
/// each custody brain's order, the newest station assignment that covers it (`central::Order`: `None` in every arm but
/// the central comparison arm), the appended assignment payload, and the evaluator's counts per 10 s of what the team
/// watches and of the drone-ticks spent with no live order (`Evaluator::watch`, `Evaluator::orders`); 12: the
/// evaluator's identity count (`Evaluator::identity`, `Evaluator::names`): the ticks and samples counted; the episodes
/// of duplicate custody, of the same with gaps under a round bridged (and that round) and of vehicles with no drone
/// on duty, each vehicle's open one with them; the search's part of the last; the custodian-ticks and the drone-ticks
/// on duty beyond a vehicle's slots; and the names on two vehicles and the vehicles under two names); 13: the
/// identity slice's second step: a claim's position (`msg::Claimed`), in each brain's claim table and in the
/// allocation gossip in flight, with every claim stored as its claimant made it; an order's slots as the station made
/// them, each with the station's position for its track (`central::Order::holders`); a decision record's claims as
/// rows by the drone's own slots (`view::ClaimRow`); the evaluator's count of the claims resolved, with each
/// drone's claims of the last lease and the vehicle each stood for (`Evaluator::claims`, `Evaluator::resolutions`);
/// and the churn count's transfers from a claim under another name.
/// A number names one layout among the builds that may meet. A milestone grown on one branch kept one number while
/// its layout grew (10 was M2c's, released as v0.2; the central arm's took 11, released as v0.3). The identity
/// slice's two steps may be merged apart, so each has its own: two layouts under one number is what the number is
/// there to prevent. No snapshot outlives a build.
const SNAPSHOT_FORMAT: u32 = 13;

/// A snapshot's bytes: the fields of `SnapshotHeader`, then those of `SnapshotBody`, which
/// `load_snapshot` reads in that order.
#[derive(Serialize)]
struct SnapshotRef<'a> {
    format: u32,
    scenario: &'a str,
    drones: u32,
    vehicles: u32,
    /// The custody drones' coverage grids in drone order (`snapshot::encode`); `state` holds them
    /// empty.
    coverage: &'a [Grid],
    state: &'a SimState,
}

/// The fields every snapshot format so far begins with, read and checked before the rest so that
/// a snapshot of another format or world is refused as such.
#[derive(Deserialize)]
struct SnapshotHeader {
    format: u32,
    scenario: String,
    drones: u32,
    vehicles: u32,
}

/// The rest of a snapshot, after its header.
#[derive(Deserialize)]
struct SnapshotBody {
    coverage: Vec<Grid>,
    state: SimState,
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
    /// `operator_track_for`), with that track's station number: how the view names them (F38).
    /// Station knowledge, not the drone's: for the Picture and Truth lenses only, never under View
    /// as, where the drone's own names stand (M1.5b pre-flight M16).
    pub numbers: Vec<TrackNumber>,
    /// Its own climb (M2 spec §7.4), while climbed: when, the teammates already climbed then, and the drones it heard,
    /// itself among them. The drone's own state, as its record is: View as and, by D12, a heard drone's card read it.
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

impl Sim {
    /// BLAKE3 digest of the complete simulation state.
    pub fn digest(&self) -> [u8; 32] {
        let bytes = postcard::to_allocvec(&self.state).expect("simulation state always serializes");
        *blake3::hash(&bytes).as_bytes()
    }

    pub fn digest_hex(&self) -> String {
        blake3::Hash::from(self.digest()).to_hex().to_string()
    }

    /// The state, restorable by `load_snapshot`. Unlike the digest's canonical bytes, it keeps the
    /// coverage grids apart, each after the first as the cells that differ from the one before
    /// (`snapshot::encode`).
    pub fn snapshot(&self) -> Vec<u8> {
        let sc = &self.bundle.scenario;
        let mut state = self.state.clone();
        let grids: Vec<Vec<u32>> = state
            .drones
            .iter_mut()
            .filter_map(|d| d.brain.custody_mut())
            .map(CustodyBrain::take_coverage_cells)
            .collect();
        postcard::to_allocvec(&SnapshotRef {
            format: SNAPSHOT_FORMAT,
            scenario: &sc.name,
            drones: sc.fleet.count(),
            vehicles: sc.vehicles.count,
            coverage: &snapshot::encode(&grids),
            state: &state,
        })
        .expect("snapshot always serializes")
    }

    pub fn load_snapshot(&mut self, bytes: &[u8]) -> Result<(), SimError> {
        let unreadable =
            |e: postcard::Error| SimError::Snapshot(format!("unreadable snapshot: {e}"));
        let (head, rest) =
            postcard::take_from_bytes::<SnapshotHeader>(bytes).map_err(unreadable)?;
        if head.format != SNAPSHOT_FORMAT {
            return Err(SimError::Snapshot(format!(
                "snapshot format {} is not supported (expected {SNAPSHOT_FORMAT})",
                head.format
            )));
        }
        let sc = &self.bundle.scenario;
        let foreign = || {
            SimError::Snapshot(format!(
                "snapshot is for \"{}\" with {} drones and {} vehicles, not \"{}\" with {} and {}",
                head.scenario,
                head.drones,
                head.vehicles,
                sc.name,
                sc.fleet.count(),
                sc.vehicles.count
            ))
        };
        if head.scenario != sc.name
            || head.drones != sc.fleet.count()
            || head.vehicles != sc.vehicles.count
        {
            return Err(foreign());
        }
        let body: SnapshotBody = postcard::from_bytes(rest).map_err(unreadable)?;
        if body.state.drones.len() != sc.fleet.count() as usize
            || body.state.vehicles.len() != sc.vehicles.count as usize
        {
            return Err(foreign());
        }
        if body.state.next_seq.len() != sc.fleet.count() as usize + 1 {
            return Err(SimError::Snapshot(format!(
                "corrupt state: {} sequence counters for {} nodes",
                body.state.next_seq.len(),
                sc.fleet.count() + 1
            )));
        }
        // A world's ideal and radio arms share its name and sizes, so the header passes either.
        match body.state.channel.radio() {
            Some(_) if sc.channel.is_ideal() => {
                return Err(SimError::Snapshot(
                    "snapshot is for another channel: radio, not ideal".into(),
                ));
            }
            None if !sc.channel.is_ideal() => {
                return Err(SimError::Snapshot(
                    "snapshot is for another channel: ideal, not radio".into(),
                ));
            }
            Some(c) if !c.links().fits(sc.fleet.count() as usize + 1) => {
                return Err(SimError::Snapshot(
                    "corrupt state: the link cache does not fit the fleet".into(),
                ));
            }
            _ => {}
        }
        // Count the grids before building any: `decode` copies a grid for every patch.
        let custody = body
            .state
            .drones
            .iter()
            .filter(|d| d.brain.custody().is_some())
            .count();
        if body.coverage.len() != custody {
            return Err(SimError::Snapshot(format!(
                "corrupt coverage: {} grids for {custody} custody drones",
                body.coverage.len()
            )));
        }
        if let Some(c) = body.state.channel.radio() {
            c.jamming
                .validate(
                    sc,
                    &self.bundle.terrain,
                    sc.fleet.count() as usize + 1,
                    body.state.tick,
                )
                .map_err(SimError::Snapshot)?;
        }
        let grids = snapshot::decode(body.coverage, self.mission.grid.len())
            .map_err(|e| SimError::Snapshot(format!("corrupt coverage: {e}")))?;
        let mut state = body.state;
        let brains = state.drones.iter_mut().filter_map(|d| {
            let id = d.id;
            d.brain.custody_mut().map(|b| (id, b))
        });
        for ((id, b), cells) in brains.zip(grids) {
            b.restore_coverage_cells(&self.mission.grid, cells)
                .map_err(|_| {
                    SimError::Snapshot(format!(
                        "corrupt coverage: drone {id}'s grid is already in the state"
                    ))
                })?;
        }
        self.state = state;
        for inbox in &mut self.inboxes {
            inbox.clear();
        }
        for list in &mut self.observations {
            list.clear();
        }
        self.events.clear();
        #[cfg(test)]
        self.unfiltered.clear();
        #[cfg(test)]
        self.unfiltered_guards.clear();
        self.conditions = self.track_conditions();
        // The contact events' "before" and the guard's contact as the next tick begins, from the restored state (U10).
        let mut contact = Vec::new();
        self.contact_into(&mut contact);
        self.contact_before = contact;
        // The custody takes' "before", from the restored state (U10).
        let mut custody = Vec::new();
        self.custody_into(&mut custody);
        self.custody_before = custody;
        let mut degraded = Vec::new();
        self.degraded_into(&self.custody_before, &mut degraded);
        self.degraded_before = degraded;
        // The receipt events' "before", from the restored station (heal console design, item 4).
        let mut receipts = Vec::new();
        self.receipts_into(&mut receipts);
        self.receipts_before = receipts;
        self.region_raised_before = self
            .state
            .station
            .measured_region()
            .first_raised(self.tick(), DT, self.bundle.scenario.radio.noise_floor_dbm)
            .is_some();
        self.restore_radio_scratch(false);
        Ok(())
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::evaluator::{Churn, ChurnSummary};
    use crate::frame::{CONTACT_STRIDE, LINK_STRIDE, TRACK_STRIDE};
    use crate::scenario::{Fleet, FleetSpec, LinkCut, MastSpec};
    use crate::testworld::{crossing_bundle, radio_crossing_bundle, test_ridges_bundle};
    use skein_autonomy::resolve::Reader;
    use skein_autonomy::search::Coverage;
    use skein_autonomy::station::Contact;
    use skein_autonomy::{Duty, HEARTBEAT_PERIOD_TICKS};
    use skein_model::geom::Vec2;
    use skein_model::mission::MissionArea;
    use skein_model::msg::{Held, PatrolArea, Payload, SlotId};
    use skein_model::params::{Helpers, TrackingParams};
    use skein_model::view::{Activity, Reason, Resolved};

    fn sim(seed: u64) -> Sim {
        Sim::new(Arc::new(test_ridges_bundle()), seed)
    }

    fn area(e: f64, n: f64) -> OperatorInput {
        OperatorInput::SetPatrolArea(PatrolArea {
            center: Vec2::new(e, n),
            radius: 300.0,
        })
    }

    fn patrol_area(s: &Sim, id: NodeId) -> PatrolArea {
        match &s.drone(id).unwrap().brain {
            DroneBrain::Patrol(b) => b.area(),
            DroneBrain::Custody(_) => panic!("test-ridges patrols"),
        }
    }

    #[test]
    fn heartbeats_build_the_operator_fleet_picture() {
        let mut s = sim(1);
        for _ in 0..12 {
            s.step();
        }
        assert_eq!(s.station_fleet().len(), 8);
        for entry in s.station_fleet().values() {
            assert!(s.tick() - entry.reported_tick <= 11);
        }
        assert!(s.metrics().messages_sent >= 8);
        assert!(s.metrics().messages_delivered > s.metrics().messages_sent);
    }

    #[test]
    fn operator_input_reaches_drones_through_the_ground_station() {
        let mut s = sim(1);
        let scheduled = s.apply(area(600.0, 600.0)).unwrap();
        assert_eq!(scheduled.tick, 1);
        s.step(); // tick 1: the station relays
        assert_ne!(patrol_area(&s, 1).center, Vec2::new(600.0, 600.0));
        s.step(); // tick 2: drones receive it
        for d in s.drones() {
            assert_eq!(patrol_area(&s, d.id).center, Vec2::new(600.0, 600.0));
            assert_eq!(d.record.reason, Reason::NewPatrolArea);
            assert_eq!(d.record.last_change_tick, 2);
        }
        let events = s.drain_events();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].tick, 1);
        assert!(s.drain_events().is_empty());
    }

    #[test]
    fn inputs_in_the_same_tick_apply_in_order_and_the_last_one_wins() {
        let mut s = sim(1);
        s.apply(area(600.0, 600.0)).unwrap();
        s.apply(area(1800.0, 1800.0)).unwrap();
        s.step();
        s.step();
        assert_eq!(patrol_area(&s, 3).center, Vec2::new(1800.0, 1800.0));
        assert_eq!(s.metrics().inputs_applied, 2);
    }

    #[test]
    fn schedule_rejects_the_past_and_clear_drops_pending() {
        let mut s = sim(1);
        for _ in 0..5 {
            s.step();
        }
        let past = ScheduledInput {
            tick: 5,
            input: area(1.0, 1.0),
        };
        assert_eq!(
            s.schedule(past),
            Err(SimError::InputInPast {
                tick: 5,
                current: 5
            })
        );
        s.schedule(ScheduledInput {
            tick: 9,
            input: area(600.0, 600.0),
        })
        .unwrap();
        s.schedule(ScheduledInput {
            tick: 7,
            input: area(700.0, 700.0),
        })
        .unwrap();
        assert_eq!(
            s.pending_inputs()
                .iter()
                .map(|p| p.tick)
                .collect::<Vec<_>>(),
            vec![7, 9]
        );
        s.clear_pending_inputs();
        assert!(s.pending_inputs().is_empty());
    }

    #[test]
    fn decisions_do_not_depend_on_iteration_order() {
        let bundle = Arc::new(test_ridges_bundle());
        let mut forward = Sim::new(bundle.clone(), 3);
        let mut reversed = Sim::new(bundle, 3);
        reversed.decide_reversed = true;
        forward.apply(area(800.0, 1600.0)).unwrap();
        reversed.apply(area(800.0, 1600.0)).unwrap();
        for _ in 0..600 {
            forward.step();
            reversed.step();
        }
        assert_eq!(forward.state, reversed.state);
    }

    #[test]
    fn drones_detect_vehicles_and_the_station_builds_an_operator_picture() {
        let mut s = sim(1);
        for _ in 0..600 {
            s.step();
        }
        let b = s.bundle();
        let truth: Vec<Vec2> = s
            .vehicles()
            .iter()
            .map(|v| vehicles::pose(v, &b.roads, &b.terrain).0.horiz())
            .collect();
        let fresh: Vec<_> = s
            .operator_picture()
            .iter()
            .filter(|t| s.tick() - t.meas_tick <= 10)
            .collect();
        assert!(!fresh.is_empty(), "no fresh operator track after 60 s");
        for t in fresh {
            let miss = truth
                .iter()
                .map(|p| (*p - t.est.pos()).norm())
                .fold(f64::INFINITY, f64::min);
            assert!(
                miss < 60.0,
                "track {:?} is {miss} m from every vehicle",
                t.id
            );
        }
    }

    #[test]
    fn identities_stay_unique_and_covariances_healthy_through_a_long_run() {
        let mut s = sim(5);
        for _ in 0..3000 {
            s.step();
            let mut pictures: Vec<&[Track]> = s
                .drones()
                .iter()
                .map(|d| d.brain.perception().tracks())
                .collect();
            pictures.push(s.operator_picture());
            for tracks in pictures {
                // Strictly ascending identities: sorted and never duplicated.
                assert!(tracks.windows(2).all(|w| w[0].id < w[1].id));
                for t in tracks {
                    assert!(t.est.x.iter().all(|v| v.is_finite()));
                    assert!(
                        skein_model::linalg::cholesky(&t.est.p).is_some(),
                        "covariance of {:?} is not positive definite at tick {}",
                        t.id,
                        s.tick()
                    );
                }
            }
        }
    }

    #[test]
    fn the_evaluator_never_feeds_back_into_the_simulation() {
        let mut a = sim(4);
        let mut b = sim(4);
        for _ in 0..600 {
            a.step();
            b.step();
            // Wipe b's evaluator every tick: nothing else may change.
            b.state.evaluator = Evaluator::new(b.vehicles().len());
        }
        assert!(a.evaluation().custody_fraction > 0.0);
        let mut wiped = a.state.clone();
        wiped.evaluator = b.state.evaluator.clone();
        assert_eq!(wiped, b.state);
        // The same on the radio channel through a cut, where the evaluator also samples the
        // station's contact and the heartbeats' ages.
        let (mut a, mut b) = (Sim::new(cut_world(), 1), Sim::new(cut_world(), 1));
        for _ in 0..600 {
            a.step();
            b.step();
            b.state.evaluator = Evaluator::new(b.vehicles().len());
        }
        assert!(a.evaluation().mesh_contact.unwrap() < 0.9);
        // The identity count had drones on duty to read, and duplicates among them.
        let identity = a.evaluation().identity;
        let vehicles = a.vehicles().len() as u64;
        assert_eq!(identity.ticks, 600);
        assert!(identity.unattended_vehicles.episodes.vehicle_ticks < 600 * vehicles);
        assert!(identity.duplicate_custody.vehicle_ticks > 0);
        assert!(identity.names.vehicles_under_two_names.total > 0);
        let mut wiped = a.state.clone();
        wiped.evaluator = b.state.evaluator.clone();
        assert_eq!(wiped, b.state);
    }

    #[test]
    fn a_vehicle_has_the_slots_of_its_true_position_under_the_operators_intent() {
        let custody = CustodyParams::default();
        let square = |priority: f64, lo: f64, hi: f64| MissionArea {
            name: "a".into(),
            priority,
            polygon: vec![
                Vec2::new(lo, lo),
                Vec2::new(hi, lo),
                Vec2::new(hi, hi),
                Vec2::new(lo, hi),
            ],
        };
        // The scenario's areas: priority 1 from 0 to 100 m, priority 2 from 200 to 300 m.
        let areas = [square(1.0, 0.0, 100.0), square(2.0, 200.0, 300.0)];
        let (ordinary, high, outside) = (
            Vec2::new(50.0, 50.0),
            Vec2::new(250.0, 250.0),
            Vec2::new(500.0, 500.0),
        );
        let mut intent = MissionIntent::default();
        let slots = |intent: &MissionIntent, pos: Vec2| true_slots(intent, &areas, &custody, pos);
        // Two slots inside the priority-2 area, one in the ordinary area and one outside them all.
        assert_eq!(
            (
                slots(&intent, ordinary),
                slots(&intent, high),
                slots(&intent, outside)
            ),
            (1, 2, 1)
        );
        // An area the operator drew counts as the scenario's do, by the station's copy of the intent.
        intent.areas.push(square(2.0, 400.0, 600.0));
        assert_eq!(
            (
                slots(&intent, ordinary),
                slots(&intent, high),
                slots(&intent, outside)
            ),
            (1, 2, 2)
        );
        // A track the operator set to high priority has two slots by its identity, wherever it is; no vehicle has
        // them by that. The vehicles' slots are the slot rule's for any other track, as the drones and the
        // operator's view apply it.
        let (set_high, other) = (TrackId { origin: 3, seq: 1 }, TrackId { origin: 4, seq: 1 });
        intent.set_high(set_high, true);
        for pos in [ordinary, high, outside, Vec2::new(150.0, 150.0)] {
            assert_eq!(
                track_priority(&intent, &areas, &custody, set_high, pos).1,
                2
            );
            let rule = track_priority(&intent, &areas, &custody, other, pos).1;
            assert_eq!(slots(&intent, pos), rule);
        }
        // The threshold is `custody.high_priority`, inclusive: an area just under it gives one slot.
        let under = [square(1.99, 0.0, 100.0)];
        assert_eq!(
            true_slots(&MissionIntent::default(), &under, &custody, ordinary),
            1
        );
    }

    #[test]
    fn the_identity_count_is_a_recount_of_the_drones_own_state_against_the_truth() {
        // Crossing, seed 215, to its end: six drones and four vehicles that pass each other. The evaluator's count is
        // made again here from each drone's duty and tracks and the vehicles' true poses, tick by tick, as M1b's
        // `custody_quality` read them, and from a snapshot taken inside a duplicate, and all three agree.
        //
        // The seed is the one of Crossing's first 300 that still has a duplicate over 30 s once claims are resolved
        // by position, at the constants written here: the run is this test's, whatever the defaults become.
        let mut b = crossing_bundle();
        let c = &mut b.scenario.custody;
        (c.claim_sigma_m, c.claim_mismatch, c.claim_gate) = (20.0, 4.0, 18.42);
        b.validate().unwrap();
        let b = Arc::new(b);
        const SEED: u64 = 215;
        let mut s = Sim::new(Arc::clone(&b), SEED);
        let mut resumed: Option<Sim> = None;
        let n = s.vehicles().len();
        // The claims resolved, counted again: each claim made, by its holder and tick, with the vehicle its position
        // stood for then; and the two readings of each claim a round read, as (right under the claim's name, right
        // under another, wrong under its name, wrong under another, missed, unresolved, claimant on no vehicle,
        // track on no vehicle).
        let mut made: BTreeMap<(NodeId, u64), Option<usize>> = BTreeMap::new();
        let (mut by_rule, mut by_name, mut claims_read) = ([0u64; 8], [0u64; 8], 0u64);
        let (mut none_missed, mut none_unresolved) = (0u64, 0u64);
        // The custody transfers, and those from a claim under another name.
        let (mut transfers, mut from_another_name) = (0u64, 0u64);
        // One run-length count: the episodes that ended (their lengths) and each vehicle's open one.
        #[derive(Default)]
        struct Runs {
            ended: Vec<u64>,
            open: Vec<u64>,
        }
        impl Runs {
            fn tick(&mut self, k: usize, holds: bool) {
                if holds {
                    self.open[k] += 1;
                } else if self.open[k] > 0 {
                    self.ended.push(std::mem::take(&mut self.open[k]));
                }
            }
            /// `(episodes, their ticks, those over 30 s, their ticks, the longest in ticks)`, open ones ended here.
            fn figures(&self) -> (u64, u64, u64, u64, u64) {
                let all: Vec<u64> = (self.ended.iter().chain(&self.open))
                    .copied()
                    .filter(|&r| r > 0)
                    .collect();
                let long: Vec<u64> = all.iter().copied().filter(|&r| r > 300).collect();
                (
                    all.len() as u64,
                    all.iter().sum(),
                    long.len() as u64,
                    long.iter().sum(),
                    all.iter().copied().max().unwrap_or(0),
                )
            }
        }
        let fresh = || Runs {
            ended: Vec::new(),
            open: vec![0; n],
        };
        fn distinct<T: Ord>(mut list: Vec<T>) -> usize {
            list.sort_unstable();
            list.dedup();
            list.len()
        }
        let (mut duplicated, mut unattended) = (fresh(), fresh());
        let (mut surplus, mut surplus_two_names) = (0u64, 0u64);
        let (mut shared_names, mut split_vehicles) = (0u64, 0u64);
        // Per vehicle and tick, for the figures made after the run: whether it was duplicated, and the drones on duty.
        let mut history: Vec<Vec<(bool, u32)>> = vec![Vec::new(); n];
        // The true vehicle nearest `p`, ties to the lower index, if within 50 m.
        let stands_for = |truth: &[Vec2], p: Vec2| {
            truth
                .iter()
                .enumerate()
                .map(|(k, g)| (k, (*g - p).norm()))
                .min_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)))
                .filter(|&(_, gap)| gap <= 50.0)
                .map(|(k, _)| k)
        };
        for _ in 0..s.duration_ticks() {
            s.step();
            if let Some(r) = &mut resumed {
                r.step();
            }
            let truth: Vec<Vec2> = s
                .vehicles()
                .iter()
                .map(|v| vehicles::pose(v, &b.roads, &b.terrain).0.horiz())
                .collect();
            // Per vehicle: its custodians' slots, and how many drones are on duty on it.
            let mut custodians: Vec<Vec<SlotId>> = vec![Vec::new(); n];
            let mut on = vec![0u32; n];
            let mut vehicles_of: BTreeMap<TrackId, Vec<usize>> = BTreeMap::new();
            let mut names_of: Vec<Vec<TrackId>> = vec![Vec::new(); n];
            for d in s.drones() {
                let brain = d.brain.custody().expect("Crossing flies the custody brain");
                for t in brain.perception().tracks() {
                    if let Some(k) = stands_for(&truth, t.est.pos()).filter(|_| t.is_confirmed()) {
                        vehicles_of.entry(t.id).or_default().push(k);
                        names_of[k].push(t.id);
                    }
                }
                let (slot, custody) = match brain.duty() {
                    Duty::Search { .. } => continue,
                    Duty::Custody { slot, .. } => (slot, true),
                    Duty::Handover { slot, .. } => (slot, false),
                };
                let Some(track) = brain.perception().track(slot.track) else {
                    continue;
                };
                let Some(k) = stands_for(&truth, track.est.pos()) else {
                    continue;
                };
                on[k] += 1;
                if custody {
                    custodians[k].push(slot);
                }
            }
            for k in 0..n {
                let c = &custodians[k];
                let shares_an_index =
                    (0..c.len()).any(|i| (0..i).any(|j| c[i].index == c[j].index));
                duplicated.tick(k, shares_an_index);
                unattended.tick(k, on[k] == 0);
                history[k].push((shares_an_index, on[k]));
                // Crossing has no areas and this run no orders: every vehicle has the one slot.
                let extra = (c.len() as u64).saturating_sub(1);
                surplus += extra;
                if distinct(c.iter().map(|slot| slot.track).collect()) > 1 {
                    surplus_two_names += extra;
                }
                split_vehicles += u64::from(distinct(names_of[k].clone()) > 1);
            }
            shared_names += (vehicles_of.into_values())
                .filter(|on| distinct(on.clone()) > 1)
                .count() as u64;
            // The claims resolved. A drone's own claim in its own table, stamped this tick, is the claim it made
            // this tick; a drone whose round fell on this tick read its table through its own tracks, and reading it
            // again now gives what its round read, since nothing has reached the table or the tracks since.
            let (t, sc) = (s.tick(), &b.scenario);
            let lease = TrackingParams::ticks(sc.custody.lease_s, DT);
            for d in s.drones() {
                let brain = d.brain.custody().expect("Crossing flies the custody brain");
                if let Some(claim) = brain.claims().get(d.id).filter(|c| c.tick == t)
                    && let Some(on) = claim.on
                {
                    made.insert((d.id, t), stands_for(&truth, on.pos));
                }
            }
            for d in s.drones() {
                if !(t + u64::from(d.id)).is_multiple_of(10) {
                    continue;
                }
                let brain = d.brain.custody().expect("Crossing flies the custody brain");
                let tracks = brain.perception().tracks();
                let reader = Reader::new(tracks, t, DT, &sc.tracking, &sc.custody);
                // The vehicle one of this drone's confirmed tracks stands for.
                let vehicle_of = |id: TrackId| {
                    let track = tracks.iter().find(|x| x.id == id && x.is_confirmed());
                    track.map(|x| stands_for(&truth, x.est.pos()))
                };
                for r in brain.claims().read(&reader, d.id, lease).resolutions {
                    claims_read += 1;
                    let claimant = made[&(r.holder, r.tick)];
                    let holds = (tracks.iter().filter(|x| x.is_confirmed()))
                        .any(|x| claimant.is_some() && stands_for(&truth, x.est.pos()) == claimant);
                    let class = |on: Option<(TrackId, Option<usize>)>| match (claimant, on) {
                        (None, _) => 6,
                        (Some(_), Some((_, None))) => 7,
                        (Some(v), Some((id, Some(k)))) => {
                            2 * usize::from(k != v) + usize::from(id != r.named)
                        }
                        (Some(_), None) => 4 + usize::from(!holds),
                    };
                    let ruled = class(match r.to {
                        Resolved::Track(id) => {
                            Some((id, vehicle_of(id).expect("a confirmed track")))
                        }
                        Resolved::Unknown | Resolved::Elsewhere => None,
                    });
                    by_rule[ruled] += 1;
                    none_missed += u64::from(r.to == Resolved::Elsewhere && ruled == 4);
                    none_unresolved += u64::from(r.to == Resolved::Elsewhere && ruled == 5);
                    by_name[class(vehicle_of(r.named).map(|k| (r.named, k)))] += 1;
                }
            }
            // The transfers. A drone whose record changed on this tick to a slot won from a holder took it in its
            // round, and its table still holds the displaced holder's claim as that round read it: the name that
            // claim bears is set against the taker's own name for the slot. The count itself reads the round's list
            // of what each claim resolved to, and never the table.
            for d in s.drones() {
                let Reason::Won {
                    slot,
                    from: Some(from),
                } = d.record.reason
                else {
                    continue;
                };
                if d.record.last_change_tick != t {
                    continue;
                }
                let brain = d.brain.custody().expect("Crossing flies the custody brain");
                let displaced = (brain.claims().get(from))
                    .and_then(|c| c.on)
                    .expect("the displaced holder's claim on a slot");
                transfers += 1;
                from_another_name += u64::from(displaced.slot.track != slot.track);
            }
            // Inside a duplicate that has lasted 10 s: a second run goes on from a snapshot of this one.
            if resumed.is_none() && duplicated.open.iter().any(|&run| run >= 100) {
                let mut r = Sim::new(Arc::clone(&b), SEED);
                r.load_snapshot(&s.snapshot()).unwrap();
                resumed = Some(r);
            }
        }
        let i = s.evaluation().identity;
        let figures = |e: &crate::evaluator::EpisodeSummary| {
            (
                e.episodes,
                e.vehicle_ticks,
                e.over_30s,
                e.over_30s_vehicle_ticks,
                (e.longest_s * 10.0).round() as u64,
            )
        };
        assert_eq!(figures(&i.duplicate_custody), duplicated.figures());
        assert_eq!(
            figures(&i.unattended_vehicles.episodes),
            unattended.figures()
        );
        let c = &i.surplus_custodians;
        assert_eq!(
            (c.custodian_ticks, c.custodian_ticks_under_two_names),
            (surplus, surplus_two_names)
        );
        assert_eq!(
            (
                i.names.names_on_two_vehicles.total,
                i.names.vehicles_under_two_names.total
            ),
            (shared_names, split_vehicles)
        );
        // The figures made from each vehicle's whole history, where the evaluator keeps a running state.
        // The drones on duty beyond a vehicle's one slot, a drone handing over among them.
        let on_duty_surplus: u64 = (history.iter().flatten())
            .map(|&(_, on)| u64::from(on.saturating_sub(1)))
            .sum();
        assert_eq!(i.on_duty_beyond_slots.drone_ticks, on_duty_surplus);
        // The duplicated ticks as episodes that a gap of less than a round does not end: each runs from its first
        // duplicated tick to its last.
        let round = TrackingParams::ticks(b.scenario.custody.round_period_s, DT) as usize;
        let mut spans: Vec<usize> = Vec::new();
        for of_vehicle in &history {
            let ticks: Vec<usize> = (0..of_vehicle.len()).filter(|&t| of_vehicle[t].0).collect();
            let mut first = ticks.first().copied();
            for (j, &t) in ticks.iter().enumerate() {
                let next = ticks.get(j + 1).copied();
                // The ticks between this duplicated tick and the next: a round of them or more ends the episode.
                let gap = next.map(|next| next - t - 1);
                if gap.is_none_or(|gap| gap >= round) {
                    spans.push(t - first.unwrap() + 1);
                    first = next;
                }
            }
        }
        let bridged = &i.duplicate_custody_bridged;
        assert_eq!(
            (
                bridged.gaps_under_ticks as usize,
                bridged.episodes as usize,
                bridged.over_30s as usize,
                (bridged.longest_s * 10.0).round() as usize
            ),
            (
                round,
                spans.len(),
                spans.iter().filter(|&&span| span > 300).count(),
                spans.iter().copied().max().unwrap_or(0)
            )
        );
        // The unattended ticks after each vehicle's first attended one, and the stretches of them over 30 s.
        let (mut after_first, mut long_after_first) = (0u64, 0u64);
        for of_vehicle in &history {
            let Some(found) = of_vehicle.iter().position(|&(_, on)| on > 0) else {
                continue;
            };
            for stretch in of_vehicle[found..].chunk_by(|a, b| (a.1 == 0) == (b.1 == 0)) {
                if stretch[0].1 == 0 {
                    after_first += stretch.len() as u64;
                    long_after_first += u64::from(stretch.len() > 300);
                }
            }
        }
        let from_first = &i.unattended_vehicles.from_first_attended;
        assert_eq!(
            (from_first.vehicle_ticks, from_first.over_30s),
            (after_first, long_after_first)
        );
        // The premises: the run has what the count is for, a duplicate over 30 s among them.
        assert_eq!(i.ticks, s.duration_ticks());
        assert!(i.duplicate_custody.over_30s >= 1 && i.duplicate_custody.episodes > 10);
        assert!(i.unattended_vehicles.episodes.vehicle_ticks > 0);
        assert!(surplus_two_names > 0 && surplus_two_names < surplus);
        assert!(shared_names > 0 && split_vehicles > 0);
        // A drone handing over stood beside a custodian; a gap was bridged, and one was too long to be; a vehicle was
        // left after it was found, and the search before it was found is the rest.
        assert!(on_duty_surplus > surplus);
        assert_eq!(round, 10);
        assert!(spans.len() > 1 && (spans.len() as u64) < i.duplicate_custody.episodes);
        assert!(after_first > 0 && after_first < i.unattended_vehicles.episodes.vehicle_ticks);
        // The claims resolved, in both readings, and the premises: claims were read as on a track under another name
        // than their own, rightly and wrongly; read by name, such claims are missed; and every claim read was kept.
        let listed = |c: &crate::evaluator::ResolutionCounts| {
            [
                c.right_same_name,
                c.right_other_name,
                c.wrong_same_name,
                c.wrong_other_name,
                c.missed,
                c.unresolved,
                c.claimant_on_no_vehicle,
                c.track_on_no_vehicle,
            ]
        };
        let r = &i.resolutions;
        assert_eq!((listed(&r.by_rule), listed(&r.by_name)), (by_rule, by_name));
        assert_eq!(
            (
                r.read,
                r.set_against_none_missed,
                r.set_against_none_unresolved,
                r.claims_not_kept
            ),
            (claims_read, none_missed, none_unresolved, 0)
        );
        assert_eq!(by_rule.iter().sum::<u64>(), claims_read);
        assert!(by_rule[1] > 0 && by_rule[2] + by_rule[3] > 0, "{by_rule:?}");
        assert!(
            by_name[4] > 0 && by_name[1] == 0 && by_name[3] == 0,
            "{by_name:?}"
        );
        assert!(by_name[4] > by_rule[4] && by_name[2] > by_rule[2] + by_rule[3]);
        // The transfers from a claim under another name, and the premise: some takes displaced such a claim and
        // some a claim under the taker's own name for the vehicle.
        let churn = s.evaluation().churn;
        assert_eq!(
            (churn.transfers, churn.transfers_from_another_name),
            (transfers, from_another_name)
        );
        assert!(
            from_another_name > 0 && from_another_name < transfers,
            "{from_another_name} of {transfers}"
        );
        // The resumed run ends on the same count and the same state.
        let resumed = resumed.expect("a duplicate lasted 10 s");
        assert_eq!(resumed.evaluation().identity, i);
        assert_eq!(resumed.evaluation().churn, churn);
        assert_eq!(resumed.digest(), s.digest());

        // A drone on duty is read as its heartbeat would report it: its slot, and its own estimate of the track it
        // holds under the slot's identity. With no track under that identity it is not on duty, whatever its duty
        // says: here a custodian's brain with its tracks taken away.
        let brain = (s.drones().iter())
            .filter_map(|d| d.brain.custody())
            .find(|c| matches!(c.duty(), Duty::Custody { .. }))
            .expect("a custodian at the run's end");
        let slot = brain.slot().unwrap();
        assert_eq!(
            on_duty(brain),
            Some(Held {
                slot,
                pos: brain.perception().track(slot.track).unwrap().est.pos(),
                handover: false,
            })
        );
        let mut bare = serde_json::to_value(brain).unwrap();
        bare["perception"]["tracks"] = serde_json::json!([]);
        let bare: CustodyBrain = serde_json::from_value(bare).unwrap();
        assert_eq!(bare.slot(), Some(slot));
        assert_eq!(on_duty(&bare), None);
    }

    /// A claim's position costs 16 bytes on the wire, and a claim that withdraws carries none (M2 spec §5.2): on a slot
    /// the claim is the fields it had with two `f64` beside the slot, and with no slot it is as it was. So the
    /// allocation gossip grows by 16 bytes for each claim on a slot it carries, which is what the bytes report shows.
    #[test]
    fn a_claims_position_is_16_bytes_on_a_slot_and_none_on_a_withdrawal() {
        use skein_model::msg::{Claim, Claimed};
        let slot = SlotId {
            track: TrackId {
                origin: 12,
                seq: 345,
            },
            index: 1,
        };
        let on = Claim {
            holder: 37,
            on: Some(Claimed {
                slot,
                pos: Vec2::new(5115.25, 4680.5),
            }),
            bid: 0.756,
            tick: 11_990,
        };
        let off = Claim { on: None, ..on };
        let bytes = |c: &Claim| postcard::to_allocvec(c).unwrap().len();
        // As a claim was encoded before: its holder, its slot or none, its bid and its tick.
        let was = |slot: Option<SlotId>| {
            postcard::to_allocvec(&(37u32, slot, 0.756f64, 11_990u64))
                .unwrap()
                .len()
        };
        assert_eq!(bytes(&on), was(Some(slot)) + 16);
        assert_eq!(bytes(&off), was(None));
        let gossip = |claims: Vec<Claim>| {
            let payload = Payload::Allocation {
                claims,
                search: None,
            };
            postcard::to_allocvec(&payload).unwrap().len()
        };
        assert_eq!(
            gossip(vec![on, on, off]),
            gossip(Vec::new()) + 2 * (was(Some(slot)) + 16) + was(None)
        );
    }

    #[test]
    fn a_bridged_gap_is_shorter_than_the_scenarios_own_allocation_round() {
        // Crossing as written allocates once a second, ten ticks: the count bridges gaps of fewer. With a round of 2 s
        // in the scenario, it bridges gaps of fewer than twenty.
        let bridges = |round_period_s: f64| {
            let mut b = crossing_bundle();
            b.scenario.custody.round_period_s = round_period_s;
            b.validate().unwrap();
            let mut s = Sim::new(Arc::new(b), 3);
            for _ in 0..3 {
                s.step();
            }
            let bridged = s.evaluation().identity.duplicate_custody_bridged;
            bridged.gaps_under_ticks
        };
        assert_eq!(crossing_bundle().scenario.custody.round_period_s, 1.0);
        assert_eq!((bridges(1.0), bridges(2.0), bridges(0.5)), (10, 20, 5));
    }

    /// Each vehicle's custodians at the end of the latest tick, counted from the drones' own state: the drones
    /// whose duty is custody of a slot of a track they hold, whose estimate lies within 50 m of the vehicle and
    /// nearer it than any other.
    fn custodians_by_vehicle(s: &Sim) -> Vec<u64> {
        let b = s.bundle();
        let truth: Vec<Vec2> = s
            .vehicles()
            .iter()
            .map(|v| vehicles::pose(v, &b.roads, &b.terrain).0.horiz())
            .collect();
        let mut on = vec![0u64; truth.len()];
        for brain in s.drones().iter().filter_map(|d| d.brain.custody()) {
            let Duty::Custody { slot, .. } = brain.duty() else {
                continue;
            };
            let at = brain.perception().track(slot.track).unwrap().est.pos();
            let nearest = (0..truth.len())
                .min_by(|&a, &b| (truth[a] - at).norm().total_cmp(&(truth[b] - at).norm()))
                .unwrap();
            if (truth[nearest] - at).norm() <= 50.0 {
                on[nearest] += 1;
            }
        }
        on
    }

    #[test]
    fn a_vehicles_slots_are_read_from_the_scenarios_areas_and_from_the_operators_at_the_station() {
        let whole_tile = |b: &ScenarioBundle| MissionArea {
            name: "everywhere".into(),
            priority: 2.0,
            polygon: vec![
                Vec2::new(0.0, 0.0),
                Vec2::new(b.terrain.width_m(), 0.0),
                Vec2::new(b.terrain.width_m(), b.terrain.depth_m()),
                Vec2::new(0.0, b.terrain.depth_m()),
            ],
        };
        // The custodians beyond a vehicle's slots, summed over a run, were every vehicle to have `slots(tick)`.
        let surplus = |ticks: &[Vec<u64>], slots: &dyn Fn(usize) -> u64| -> u64 {
            (ticks.iter().enumerate())
                .map(|(t, on)| on.iter().map(|n| n.saturating_sub(slots(t))).sum::<u64>())
                .sum()
        };
        let counted = |s: &Sim| s.evaluation().identity.surplus_custodians.custodian_ticks;

        // Crossing with a priority-2 area over the whole tile in its scenario: every vehicle has two slots, so a
        // second custodian is not one too many, and a third is.
        let mut b = crossing_bundle();
        b.scenario.areas = vec![whole_tile(&b)];
        let mut s = Sim::new(Arc::new(b), 3);
        let mut ticks = Vec::new();
        for _ in 0..2500 {
            s.step();
            ticks.push(custodians_by_vehicle(&s));
        }
        assert_eq!(counted(&s), surplus(&ticks, &|_| 2));
        // The premise: by one slot a vehicle the count would differ, and some vehicle had three custodians.
        assert!(surplus(&ticks, &|_| 1) > counted(&s) && counted(&s) > 0);

        // Crossing as written, and the operator draws that area at tick 3,000: one slot a vehicle until the station
        // holds the order, two from that tick on, by the station's copy of the intent and no drone's.
        let b = Arc::new(crossing_bundle());
        let mut s = Sim::new(Arc::clone(&b), 3);
        s.schedule(ScheduledInput {
            tick: 3000,
            input: OperatorInput::AddWatchArea(whole_tile(&b)),
        })
        .unwrap();
        let (mut ticks, mut held_from) = (Vec::new(), None);
        for _ in 0..s.duration_ticks() {
            s.step();
            if held_from.is_none() && !s.station_intent().areas.is_empty() {
                held_from = Some(ticks.len());
            }
            ticks.push(custodians_by_vehicle(&s));
        }
        // Tick 3,000 is the 3,000th counted, at index 2,999.
        assert_eq!(held_from, Some(2999));
        let by_the_order = surplus(&ticks, &|t| if t < 2999 { 1 } else { 2 });
        assert_eq!(counted(&s), by_the_order);
        // The premise: both spans count, so neither one slot nor two throughout gives the same.
        assert!(surplus(&ticks, &|_| 1) > by_the_order && by_the_order > surplus(&ticks, &|_| 2));
    }

    #[test]
    fn observations_are_this_ticks_and_sorted() {
        let mut s = sim(2);
        let mut seen = 0;
        for _ in 0..200 {
            s.step();
            for list in s.observations() {
                seen += list.len();
                assert!(list.iter().all(|d| d.tick == s.tick()));
                assert!(list.windows(2).all(|w| w[0].pos.e <= w[1].pos.e));
            }
        }
        assert!(seen > 0);
    }

    #[test]
    fn every_message_is_counted_with_its_encoded_size() {
        let mut s = sim(1);
        for _ in 0..300 {
            s.step();
        }
        let m = s.metrics();
        assert_eq!(m.sent_by_node.len(), 9);
        assert_eq!(m.sent_by_node.iter().sum::<u64>(), m.messages_sent);
        assert_eq!(m.bytes_by_node.iter().sum::<u64>(), m.bytes_sent);
        assert_eq!(
            m.sent_by_node[0], 30,
            "the station heartbeats once a second (M2 D4)"
        );
        let mean = m.bytes_sent as f64 / m.messages_sent as f64;
        // Heartbeats encode to about 60 bytes (about 80 with a held slot) and track reports to
        // about 175.
        assert!((40.0..200.0).contains(&mean), "mean message size {mean}");
    }

    #[test]
    fn every_message_takes_its_senders_next_sequence_number() {
        let mut s = sim(1);
        s.apply(area(600.0, 600.0)).unwrap();
        for _ in 0..50 {
            s.step();
        }
        let counters: Vec<u64> = s.state.next_seq.iter().map(|&n| u64::from(n)).collect();
        assert_eq!(counters, s.metrics().sent_by_node);
        assert!(counters[0] >= 1, "the station's own counter moved");
    }

    #[test]
    fn a_nodes_counter_wraps_the_same_in_debug_and_release() {
        let mut next_seq = vec![0, u32::MAX];
        assert_eq!(stamp(&mut next_seq, 1), u32::MAX);
        assert_eq!(stamp(&mut next_seq, 1), 0);
        assert_eq!(next_seq, vec![0, 1]);
    }

    #[test]
    fn a_long_run_stays_finite_and_needs_no_guard() {
        let mut s = sim(9);
        for _ in 0..6000 {
            s.step();
        }
        assert_eq!(s.metrics().clearance_interventions, 0);
        for d in s.drones() {
            assert!(s.bundle().terrain.contains(d.kin.pos.horiz()));
            assert!(d.kin.pos.u.is_finite());
        }
        assert_eq!(s.vehicles().len(), 4);
    }

    fn digests(s: &mut Sim, ticks: u64) -> Vec<String> {
        (0..ticks)
            .map(|_| {
                s.step();
                s.digest_hex()
            })
            .collect()
    }

    #[test]
    fn same_seed_same_digests_different_seed_different_digests() {
        let a = digests(&mut sim(4), 1000);
        assert_eq!(a, digests(&mut sim(4), 1000));
        assert_ne!(a[999], digests(&mut sim(5), 1000)[999]);
    }

    #[test]
    fn restore_resumes_identically_including_pending_inputs() {
        let mut a = sim(6);
        a.schedule(ScheduledInput {
            tick: 700,
            input: area(900.0, 900.0),
        })
        .unwrap();
        for _ in 0..400 {
            a.step();
        }
        let snap = a.snapshot();
        let rest_a = digests(&mut a, 600);
        let mut b = sim(6);
        b.load_snapshot(&snap).unwrap();
        assert_eq!(b.tick(), 400);
        assert_eq!(digests(&mut b, 600), rest_a);
    }

    #[test]
    fn clear_and_reschedule_after_restore_matches_a_direct_run() {
        // The worker's seek: restore an earlier snapshot, drop its pending inputs, reschedule
        // from the session log.
        let log = [
            ScheduledInput {
                tick: 150,
                input: area(600.0, 1800.0),
            },
            ScheduledInput {
                tick: 900,
                input: area(1800.0, 600.0),
            },
        ];
        let mut direct = sim(2);
        for s in &log {
            direct.schedule(s.clone()).unwrap();
        }
        let mut early = sim(2);
        early.apply(area(10.0, 10.0)).unwrap(); // an input the log does not contain
        let mut seeking = sim(2);
        seeking.load_snapshot(&early.snapshot()).unwrap();
        seeking.clear_pending_inputs();
        for s in &log {
            seeking.schedule(s.clone()).unwrap();
        }
        assert_eq!(digests(&mut seeking, 1000), digests(&mut direct, 1000));
    }

    fn custody_sim(seed: u64) -> Sim {
        Sim::new(Arc::new(crate::testworld::crossing_bundle()), seed)
    }

    #[test]
    fn custody_decisions_do_not_depend_on_iteration_order() {
        let mut forward = custody_sim(3);
        let mut reversed = custody_sim(3);
        reversed.decide_reversed = true;
        for _ in 0..1200 {
            forward.step();
            reversed.step();
        }
        assert!(forward.drones().iter().any(|d| d.record.slot.is_some()));
        assert_eq!(forward.state, reversed.state);
    }

    #[test]
    fn the_ledger_is_bookkeeping_only() {
        // Cleared after every step, the ledger changes nothing else: no decision reads it (M1.5
        // notes §2.1). Crossing's custody drones, the station's picture, intent and channel, the
        // metrics and the evaluator all stay equal, tick by tick.
        let (mut a, mut b) = (custody_sim(2), custody_sim(2));
        for _ in 0..1500 {
            a.step();
            b.step();
            b.state.station.clear_ledger();
            // The positive control: the hook clears (a no-op `clear_ledger` would pass the check below).
            assert!(*b.state.station.ledger() == PictureLedger::default());
            let mut stripped = a.state.clone();
            stripped.station.clear_ledger();
            assert!(
                stripped == b.state,
                "tick {}: the runs differ outside the ledger",
                a.tick()
            );
        }
        assert_eq!(
            a.state.station.ledger().trail_tick(),
            1500,
            "the ledger was kept"
        );
    }

    #[test]
    fn heartbeats_carry_activity_the_held_slot_and_what_was_heard_from_the_station() {
        let mut s = custody_sim(3);
        // Off-schedule station messages, patrol areas that custody drones ignore, each arriving on
        // one drone's heartbeat tick: drone 6's at 204, drone 5's at 405, …, drone 1's at 1209.
        // The station's heartbeats arrive on ticks ≡ 1 mod 10, when none of the six heartbeats.
        for tick in [203, 404, 605, 806, 1007, 1208] {
            let input = area(600.0, 600.0);
            s.schedule(ScheduledInput { tick, input }).unwrap();
        }
        // The slot as the drone's own duty and track estimate give it after its decision, which
        // nothing after its heartbeat changes.
        let own_held = |d: &DroneSlot| match &d.brain {
            DroneBrain::Custody(b) => b.slot().map(|slot| Held {
                slot,
                pos: b.perception().track(slot.track).unwrap().est.pos(),
                handover: matches!(b.duty(), Duty::Handover { .. }),
            }),
            DroneBrain::Patrol(_) => None,
        };
        // The station's message count, and the newest tick it sent on.
        let (mut station_sent, mut station_newest) = (0, None);
        type Sent = (
            NodeId,
            u64,
            Activity,
            Option<SlotId>,
            Option<Held>,
            Option<u64>,
        );
        let mut sent: Vec<Sent> = Vec::new();
        let (ticks, mut checked) = (2400, 0);
        for _ in 0..ticks {
            s.step();
            let t = s.tick();
            // Last tick's heartbeats, which the station received in this step.
            for (id, at, activity, slot, held, newest) in std::mem::take(&mut sent) {
                let e = s.station_fleet()[&id];
                assert_eq!(
                    (e.reported_tick, e.activity, e.held.map(|h| h.slot)),
                    (at, activity, slot)
                );
                assert_eq!(e.held, held, "{id} at {at}");
                // The ideal channel delivers every station message the tick after it is sent, so
                // a heartbeat reports the newest one sent before it: from the station's first
                // heartbeat on, strictly earlier and at most a heartbeat period old.
                assert_eq!(e.heard_station, newest, "{id} at {at}");
                assert!(
                    at <= HEARTBEAT_PERIOD_TICKS
                        || e.heard_station
                            .is_some_and(|h| h < at && at - h <= HEARTBEAT_PERIOD_TICKS),
                    "{id} at {at}: {:?}",
                    e.heard_station
                );
                checked += 1;
            }
            // This tick's heartbeats, on odd and even ticks alike.
            sent = s
                .drones()
                .iter()
                .filter(|d| (t + u64::from(d.id)).is_multiple_of(HEARTBEAT_PERIOD_TICKS))
                .map(|d| {
                    let r = &d.record;
                    (d.id, t, r.activity, r.slot, own_held(d), station_newest)
                })
                .collect();
            if s.metrics().sent_by_node[0] > station_sent {
                station_sent = s.metrics().sent_by_node[0];
                station_newest = Some(t);
            }
        }
        let every = s.drones().len() as u64 * ticks / HEARTBEAT_PERIOD_TICKS;
        assert_eq!(checked, every, "every drone's heartbeats");
    }

    #[test]
    fn every_drone_records_that_it_started_on_its_first_tick() {
        let mut s = custody_sim(1);
        s.step();
        for d in s.drones() {
            assert_eq!(
                (d.record.reason, d.record.last_change_tick),
                (Reason::Started, 1),
                "drone {}",
                d.id
            );
        }
    }

    fn watch_area() -> OperatorInput {
        OperatorInput::AddWatchArea(skein_model::mission::MissionArea {
            name: "North arm".into(),
            priority: 2.0,
            polygon: vec![
                Vec2::new(1300.0, 2000.0),
                Vec2::new(1700.0, 2000.0),
                Vec2::new(1700.0, 2700.0),
                Vec2::new(1300.0, 2700.0),
            ],
        })
    }

    fn intent_version(s: &Sim, id: NodeId) -> u32 {
        s.drone(id)
            .unwrap()
            .brain
            .custody()
            .unwrap()
            .intent()
            .version
    }

    #[test]
    fn operator_intent_reaches_every_drone_through_the_ground_station() {
        let mut s = custody_sim(1);
        assert_eq!(s.apply(watch_area()).unwrap().tick, 1);
        s.step(); // tick 1: the station applies the input and broadcasts its intent
        assert_eq!(s.state.station.intent().version, 1);
        assert!(s.drones().iter().all(|d| intent_version(&s, d.id) == 0));
        s.step(); // tick 2: every drone receives it
        assert!(s.drones().iter().all(|d| intent_version(&s, d.id) == 1));
        let events = s.drain_events();
        assert!(matches!(
            &events[0].kind,
            EventKind::OperatorInput(OperatorInput::AddWatchArea(a)) if a.name == "North arm"
        ));
    }

    #[test]
    fn on_the_ideal_channel_every_drone_holds_the_order_the_tick_after_the_station() {
        let mut s = custody_sim(1);
        s.apply(watch_area()).unwrap();
        for _ in 0..1200 {
            s.step();
            // The station applies the order at tick 1 and broadcasts it; every drone holds it from tick 2.
            if s.tick() >= 2 {
                assert!(
                    s.drones().iter().all(|d| d.brain.intent().version == 1),
                    "tick {}",
                    s.tick()
                );
            }
        }
    }

    /// Review Focus 1's two orders, while drones 5 and 6 are cut off from tick 200: a watch area the station applies at
    /// tick 301 (version 1), then a patrol area and a second watch area at tick 351 (version 2).
    fn give_two_orders_during_the_cut(s: &mut Sim) {
        for _ in 0..300 {
            s.step();
        }
        s.apply(watch_area()).unwrap();
        for _ in 0..50 {
            s.step();
        }
        s.apply(OperatorInput::SetPatrolArea(PatrolArea {
            center: Vec2::new(1500.0, 1500.0),
            radius: 900.0,
        }))
        .unwrap();
        s.apply(OperatorInput::AddWatchArea(MissionArea {
            name: "North".into(),
            priority: 1.0,
            polygon: vec![
                Vec2::new(1000.0, 2000.0),
                Vec2::new(2000.0, 2000.0),
                Vec2::new(2000.0, 2500.0),
            ],
        }))
        .unwrap();
    }

    #[test]
    fn two_orders_during_a_cut_complete_together_after_the_heal() {
        let mut s = Sim::new(cut_world(), 3);
        give_two_orders_during_the_cut(&mut s);
        while s.tick() < 499 {
            s.step();
            for id in [5, 6] {
                assert_eq!(
                    s.drone(id).unwrap().brain.intent().version,
                    0,
                    "cut until tick 500"
                );
            }
        }
        while s.tick() < 500 + 120 {
            s.step();
        }
        for id in [5, 6] {
            assert_eq!(
                s.drone(id).unwrap().brain.intent().version,
                2,
                "the newest, within the 12 s bound"
            );
        }
        assert_eq!((s.receipt(1).received, s.receipt(2).received), (6, 6));
    }

    #[test]
    fn a_healed_group_takes_the_newest_order_from_teammates_before_the_stations_next_rebroadcast() {
        // The cut over ticks [200, 450) heals off the station's 10 s re-broadcast (ticks ≡ 0 mod 100): its next one, sent at
        // 500, is heard at 501. So drones 5 and 6 can hold the newest order by tick 500 only through their teammates'
        // copies, answering the stale heartbeats they send once the cut heals.
        let world = Arc::new(radio_crossing_bundle(vec![cut(vec![5, 6], 20.0, 45.0)]));
        let mut s = Sim::new(world, 3);
        give_two_orders_during_the_cut(&mut s);
        while s.tick() < 449 {
            s.step();
            for id in [5, 6] {
                assert_eq!(
                    s.drone(id).unwrap().brain.intent().version,
                    0,
                    "cut until tick 450"
                );
            }
        }
        let mut held = None;
        while s.tick() < 500 {
            s.step();
            let both = [5, 6]
                .iter()
                .all(|&id| s.drone(id).unwrap().brain.intent().version == 2);
            if both && held.is_none() {
                held = Some(s.tick());
            }
        }
        // The station authored nothing after the second order: no rename, no drop, and no re-broadcast they could hear.
        let station = s.station_intent();
        assert_eq!((station.version, station.refresh_tick), (2, 351));
        // Drone 6's first heartbeat after the heal, sent at 454 (its phase, ticks ≡ 4 mod 10), is heard at 455; the
        // holders' last copy is the station's re-broadcast at 400, so drone 4, at its phase at 456, sends one, heard at 457.
        assert_eq!(
            held,
            Some(457),
            "teammates' copies reach drones 5 and 6 before the station's re-broadcast at 500 is heard"
        );
        assert_eq!((s.receipt(1).received, s.receipt(2).received), (6, 6));
    }

    #[test]
    fn a_high_priority_track_draws_a_second_custodian() {
        let mut s = custody_sim(1);
        for _ in 0..600 {
            s.step();
        }
        // Drone 2 holds the operator track (4, 0) at tick 600 (seed 1).
        let track = TrackId { origin: 4, seq: 0 };
        assert!(s.operator_picture().iter().any(|t| t.id == track));
        let second = |s: &Sim| {
            s.drones().iter().any(|d| {
                d.brain.custody().unwrap().slot()
                    == Some(skein_model::msg::SlotId { track, index: 1 })
            })
        };
        assert!(!second(&s));
        s.apply(OperatorInput::SetTrackPriority { track, high: true })
            .unwrap();
        let mut drawn = None;
        for _ in 0..300 {
            s.step();
            if second(&s) {
                drawn = Some(s.tick());
                break;
            }
        }
        assert!(drawn.is_some(), "no drone took the second slot within 30 s");
    }

    #[test]
    fn operator_inputs_resume_identically_from_a_snapshot() {
        let log = [
            ScheduledInput {
                tick: 300,
                input: watch_area(),
            },
            ScheduledInput {
                tick: 601,
                input: OperatorInput::SetTrackPriority {
                    track: TrackId { origin: 4, seq: 0 },
                    high: true,
                },
            },
        ];
        let mut a = custody_sim(1);
        for input in &log {
            a.schedule(input.clone()).unwrap();
        }
        for _ in 0..700 {
            a.step();
        }
        assert_eq!(a.state.station.intent().version, 2);
        let snap = a.snapshot();
        let rest_a = digests(&mut a, 600);
        let mut b = custody_sim(1);
        b.load_snapshot(&snap).unwrap();
        assert_eq!(digests(&mut b, 600), rest_a);
        // The inputs changed the run, so the equality above is not vacuous.
        let mut plain = custody_sim(1);
        for _ in 0..700 {
            plain.step();
        }
        assert_ne!(digests(&mut plain, 600), rest_a);
    }

    /// By when a named handoff's previous holder must have released the slot, derived from the
    /// scenario's own `CustodyParams` (spec §6.6), not restated: one tick for the challenger's
    /// claim to be delivered, up to one round period for the outgoing holder's own round to
    /// notice it, up to the handover timeout for the handover to complete or be forced, and a
    /// small margin for slack.
    fn handover_release_ticks(s: &Sim) -> u64 {
        const MARGIN_TICKS: u64 = 20;
        let c = &s.bundle().scenario.custody;
        1 + TrackingParams::ticks(c.round_period_s, DT)
            + TrackingParams::ticks(c.handover_timeout_s, DT)
            + MARGIN_TICKS
    }

    /// Runs `ticks` ticks, checks every display event against the state it describes, and returns
    /// how many of each kind occurred (confirmed, dropped, renamed, custody) and the handoffs.
    /// A custody take (U10) is checked against the station's custody picture (`custody_holders`,
    /// custody links only, read here apart from `custody_takes`) and against the drones' own state:
    /// - its drone is linked to its `track`, a picture track numbered as the event says, and was not
    ///   linked to that number the tick before; the drone holds a slot (its own
    ///   `CustodyBrain::slot()`), and when a picture track lies within `LINK_MATCH_M` of the drone's
    ///   own estimate of it, `track` is one of them (checked by distance, not the match's rule);
    /// - a handoff's named previous holder was linked to that number the tick before, and either is
    ///   not now or still reports the taker's slot; it held a slot of its own the tick before, and
    ///   lets go of it within `handover_release_ticks`.
    ///
    /// A rename is checked against the picture too, tolerant of a same-tick chain (A renamed to
    /// B, then B to C): an identity that is some other rename's `new` (or `old`) this tick need
    /// not itself be in the picture before (or after).
    fn tally_events(s: &mut Sim, ticks: u64) -> ([usize; 4], usize) {
        let release_ticks = handover_release_ticks(s);
        let mut previous: Vec<TrackId> = Vec::new();
        let mut kinds = [0usize; 4];
        let mut handoffs = 0;
        let mut slots: Vec<Option<SlotId>> = s
            .drones()
            .iter()
            .map(|d| d.brain.custody().and_then(CustodyBrain::slot))
            .collect();
        // Each drone's custody link by the station's picture, as (number, the slot its heartbeat reported), the tick before.
        let linked = |s: &Sim| -> Vec<Option<(u32, SlotId)>> {
            let ledger = s.state.station.ledger();
            let mut out = vec![None; s.drones().len()];
            for (d, id, handover) in s.custody_holders() {
                let held = s.station_fleet()[&d].held.expect("a link has a held slot");
                if !handover {
                    out[d as usize - 1] = Some((ledger.number(id).expect("numbered"), held.slot));
                }
            }
            out
        };
        let mut links_before = linked(s);
        // (deadline tick, drone index, slot it must have released by then).
        let mut releases: Vec<(u64, usize, SlotId)> = Vec::new();
        for _ in 0..ticks {
            s.step();
            let now: Vec<TrackId> = s.operator_picture().iter().map(|t| t.id).collect();
            let after: Vec<Option<SlotId>> = s
                .drones()
                .iter()
                .map(|d| d.brain.custody().and_then(CustodyBrain::slot))
                .collect();
            let links_now = linked(s);
            releases.retain(|&(deadline, idx, slot)| {
                if s.tick() < deadline {
                    return true;
                }
                assert_ne!(
                    after[idx],
                    Some(slot),
                    "drone {} still holds {slot:?} {release_ticks} ticks after its handoff",
                    idx + 1
                );
                false
            });
            let events = s.drain_events();
            let renamed_olds: Vec<TrackId> = events
                .iter()
                .filter_map(|e| match e.kind {
                    EventKind::TrackRenamed { old, .. } => Some(old),
                    _ => None,
                })
                .collect();
            let renamed_news: Vec<TrackId> = events
                .iter()
                .filter_map(|e| match e.kind {
                    EventKind::TrackRenamed { new, .. } => Some(new),
                    _ => None,
                })
                .collect();
            for e in events {
                assert_eq!(e.tick, s.tick());
                match e.kind {
                    EventKind::TrackConfirmed { track, .. } => {
                        assert!(now.contains(&track) && !previous.contains(&track));
                        kinds[0] += 1;
                    }
                    EventKind::TrackDropped { track, .. } => {
                        assert!(previous.contains(&track) && !now.contains(&track));
                        kinds[1] += 1;
                    }
                    EventKind::TrackRenamed { old, new, .. } => {
                        // A chain (A->B, then B->C) makes the intermediate B neither an identity
                        // the previous picture held nor one the new picture shows.
                        assert!(
                            previous.contains(&old) || renamed_news.contains(&old),
                            "renamed-from {old:?} was in neither the previous picture nor an \
                             earlier rename's new identity this tick"
                        );
                        assert!(
                            now.contains(&new) || renamed_olds.contains(&new),
                            "renamed-to {new:?} is in neither the picture nor renamed again \
                             this tick"
                        );
                        kinds[2] += 1;
                    }
                    EventKind::Custody {
                        drone,
                        track,
                        from,
                        number,
                    } => {
                        let t = s.tick();
                        // The station's picture: linked now to `track`, by its number, and not to that number before.
                        let number = number.expect("a take names a numbered track");
                        assert!(
                            now.contains(&track)
                                && s.state.station.ledger().number(track) == Some(number)
                        );
                        let i = (drone - 1) as usize;
                        let (n, reported) = links_now[i]
                            .unwrap_or_else(|| panic!("tick {t}: D{drone} is linked to nothing"));
                        assert_eq!(n, number, "tick {t}: D{drone}'s link");
                        assert_ne!(
                            links_before[i].map(|l| l.0),
                            Some(number),
                            "tick {t}: D{drone} held it before"
                        );
                        // The drone's own state: it holds a slot, and the event's track is a picture track within
                        // `LINK_MATCH_M` of the drone's own estimate of it when any is.
                        let d = s.drone(drone).unwrap();
                        let slot =
                            after[i].unwrap_or_else(|| panic!("tick {t}: D{drone} holds no slot"));
                        let own_pos = (d.brain.perception().track(slot.track))
                            .expect("the held track exists")
                            .est
                            .pos();
                        let picture = s.operator_picture();
                        let near = |t: &Track| (t.est.pos() - own_pos).norm() <= LINK_MATCH_M;
                        if picture.iter().any(near) {
                            assert!(
                                picture.iter().any(|t| t.id == track && near(t)),
                                "custody event's track {track:?} is not a picture track within \
                                 {LINK_MATCH_M} m of drone {drone}'s own held track"
                            );
                        }
                        if let Some(from) = from {
                            let j = (from - 1) as usize;
                            assert_eq!(
                                links_before[j],
                                Some((number, reported)),
                                "tick {t}: D{from} held T{number:03} before, on the slot D{drone} reports"
                            );
                            let held = slots[j]
                                .unwrap_or_else(|| panic!("tick {t}: D{from} held no slot before"));
                            releases.push((t + release_ticks, j, held));
                            handoffs += 1;
                        }
                        kinds[3] += 1;
                    }
                    // The transitions have their own test against the frame layers; here, each names a track of the
                    // picture after the step by the number the station gives it (alert rows name tracks by it).
                    EventKind::CustodyShort { track, number, .. }
                    | EventKind::CustodyMet { track, number }
                    | EventKind::TrackStale { track, number }
                    | EventKind::TrackFresh { track, number } => {
                        assert!(
                            now.contains(&track),
                            "a transition names {track:?}, not in the picture"
                        );
                        assert_eq!(s.state.station.ledger().number(track), Some(number));
                    }
                    // Its worlds are on the ideal channel, where no drone falls silent; the arm keeps a radio world from
                    // panicking.
                    EventKind::ContactLost { .. } | EventKind::ContactRegained { .. } => {}
                    other => panic!("unexpected {other:?}"),
                }
            }
            previous = now;
            slots = after;
            links_before = links_now;
        }
        (kinds, handoffs)
    }

    #[test]
    fn display_events_follow_the_operator_picture_and_custody() {
        // Patrol drones find, lose and re-find vehicles: tracks confirm, merge and drop.
        let (kinds, _) = tally_events(&mut sim(1), 3000);
        assert!(kinds[..3].iter().all(|&k| k > 0), "{kinds:?}");
        // Custody drones win slots and hand them over (Crossing, seed 1). Every take and handoff
        // tallied above was checked against the station's custody picture and the drones' own custody
        // slots, not against the `Reason::Won` field the metrics read.
        let mut s = custody_sim(1);
        let (kinds, handoffs) = tally_events(&mut s, 3000);
        assert!(kinds[3] > 0 && handoffs > 0, "{kinds:?}");
        // On the ideal channel the station names every custody transfer of the metrics, a tick late
        // (U10: on the taker's heartbeat), and no other.
        assert_eq!(handoffs as u64, s.metrics().custody_transfers);
    }

    #[test]
    fn display_events_carry_the_station_numbers() {
        // Patrol drones confirm, rename and drop tracks; custody drones win and hand over.
        let worlds: [fn(u64) -> Sim; 2] = [sim, custody_sim];
        let (mut renamed, mut numbered) = (0, 0);
        for make in worlds {
            let mut s = make(1);
            for _ in 0..3000 {
                s.step();
                let events = s.drain_events();
                let ledger = s.state.station.ledger();
                for e in events {
                    match e.kind {
                        EventKind::TrackConfirmed { track, number } => {
                            assert_eq!(ledger.number(track), Some(number))
                        }
                        EventKind::TrackDropped { track, number, .. } => {
                            assert!(
                                ledger
                                    .dropped()
                                    .iter()
                                    .any(|d| d.id == track && d.number == number)
                            );
                        }
                        EventKind::TrackRenamed {
                            number, retired, ..
                        } => {
                            assert!(
                                ledger.last_measured(number).is_some(),
                                "the survivor's number is live"
                            );
                            if let Some(r) = retired {
                                assert!(
                                    r > number && ledger.last_measured(r).is_none(),
                                    "a merge retires the larger"
                                );
                            }
                            renamed += 1;
                        }
                        EventKind::Custody {
                            track,
                            number: Some(n),
                            ..
                        } => {
                            assert_eq!(ledger.number(track), Some(n));
                            numbered += 1;
                        }
                        _ => {}
                    }
                }
            }
        }
        assert!(
            renamed > 0 && numbered > 0,
            "renames {renamed}, numbered custody wins {numbered}"
        );
    }

    #[test]
    fn a_rename_chain_names_the_survivors_number_at_the_end_of_the_step() {
        // Review Minor 1: no chain happens in the test runs, so a fold that ignored the step's
        // later renames would pass them; these steps pin it on a hand-built ledger.
        use skein_autonomy::track::kf::Estimate;
        let id = |seq| TrackId { origin: 1, seq };
        let at = |t: TrackId| {
            let est = Estimate {
                x: [0.0; 4],
                p: skein_model::linalg::diag([16.0, 16.0, 9.0, 9.0]),
            };
            Track::confirmed(t, est, 1)
        };
        // Each event's (number, retired).
        let named =
            |renames: &[(TrackId, TrackId)], l: &PictureLedger| -> Vec<(u32, Option<u32>)> {
                rename_events(renames, l)
                    .map(|k| match k {
                        EventKind::TrackRenamed {
                            number, retired, ..
                        } => (number, retired),
                        other => panic!("not a rename: {other:?}"),
                    })
                    .collect()
            };
        let (a, b, c, d, e) = (id(1), id(2), id(3), id(4), id(5));
        // a (number 1) becomes b, then e, with c (number 2) renamed to d between the two links.
        let mut l = PictureLedger::default();
        l.update(1, &[at(a), at(c)], &[]);
        let chain = [(a, b), (c, d), (b, e)];
        l.update(2, &[at(d), at(e)], &chain);
        assert_eq!((l.number(e), l.number(d)), (Some(1), Some(2)));
        assert_eq!(named(&chain, &l), [(1, None), (2, None), (1, None)]);
        // A chain ending in a merge: x (number 1) is older than a (number 2); a becomes b, then
        // merges into x. Both events name the survivor's number, 1, not a's own 2, and the merge
        // retires 2.
        let x = TrackId { origin: 0, seq: 9 };
        let mut l = PictureLedger::default();
        l.update(1, &[at(x), at(a)], &[]);
        assert_eq!((l.number(x), l.number(a)), (Some(1), Some(2)));
        let merge = [(a, b), (b, x)];
        l.update(2, &[at(x)], &merge);
        assert_eq!(named(&merge, &l), [(1, None), (1, Some(2))]);
    }

    #[test]
    fn a_lone_custodian_never_hands_off() {
        // Crossing with every drone but one removed: nobody exists to hand a slot to or from, so
        // the log must never report one, however many slots the lone drone wins. Seed 2: since
        // custodians keep station (OD17a), seed 1 reaches, at tick 2900, a rename that
        // `tally_events` refuses and this test is not about. The station starts T1.43 from a
        // report and merges it into T1.5 in the same step, so the timeline renames an identity
        // the operator never saw. Seeds 7 and 18 did so before (M2a Task 2's report).
        let mut bundle = crate::testworld::crossing_bundle();
        bundle.scenario.fleet.one_mut().unwrap().count = 1;
        let mut s = Sim::new(Arc::new(bundle), 2);
        let (kinds, handoffs) = tally_events(&mut s, 3000);
        // The premise, from the evaluator's input (the drones' own wins, H-1): the lone drone wins
        // slots, the first at tick 9, before the station first hears it; the log names each take
        // once a heartbeat reports it (U10). Neither the log nor the evaluator's input names a
        // handoff.
        let wins: Vec<Option<NodeId>> = (s.drain_unfiltered_events().into_iter())
            .filter_map(|e| match e.kind {
                EventKind::Custody { from, .. } => Some(from),
                _ => None,
            })
            .collect();
        assert!(
            !wins.is_empty(),
            "the lone drone never won a slot: {kinds:?}"
        );
        assert!(wins.iter().all(Option::is_none), "{wins:?}");
        assert_eq!(handoffs, 0);
    }

    #[test]
    fn a_custodian_about_to_lose_sight_hands_over_before_it_does() {
        // Spec §6.6, end to end. A drone outbids a custodian whose own forecast predicts losing
        // sight of the vehicle. The custodian keeps watching until the new one reports
        // (make-before-break), then hands over. Since custodians keep station (OD17a), no Ridge
        // Handoff crossing in seeds 1–1,000 passes custody on: the two its summary counts are
        // duplicate custody (M2a Task 2, fix round 1). Crossing seed 6 does: at tick 1229 D2
        // outbids D1, which predicts the loss 14 s ahead, and D1 hands over at tick 1234.
        let mut s = custody_sim(6);
        let timeout = TrackingParams::ticks(s.bundle().scenario.custody.handover_timeout_s, DT);
        // Handing over after an anticipated loss: (drone, outbid by, predicted loss s, tick).
        let mut open: Vec<(NodeId, NodeId, f64, u64)> = Vec::new();
        let mut episodes = Vec::new();
        for _ in 0..1300 {
            s.step();
            for d in s.drones() {
                if d.record.last_change_tick != s.tick() {
                    continue;
                }
                let pending = open
                    .iter()
                    .position(|o| o.0 == d.id)
                    .map(|i| open.remove(i));
                match d.record.reason {
                    Reason::Outbid {
                        by,
                        los_loss_s: Some(loss),
                    } if d.record.activity == skein_model::view::Activity::Handover => {
                        open.push((d.id, by, loss, s.tick()));
                    }
                    Reason::HandedOver { to } => {
                        if let Some((drone, by, loss, at)) = pending.filter(|o| o.1 == to) {
                            episodes.push((drone, by, loss, at, s.tick()));
                        }
                    }
                    _ => {}
                }
            }
        }
        // The loss lay ahead, so the custodian still saw the vehicle when it was outbid, and the
        // new custodian reported within the handover timeout.
        assert!(
            episodes
                .iter()
                .any(|&(_, _, loss, at, done)| loss > 0.0 && done - at <= timeout),
            "{episodes:?}"
        );
        // If a behavior change moves this, pick a seed that still shows such a handover.
        assert_eq!(episodes.first(), Some(&(1, 2, 14.0, 1229, 1234)));
    }

    #[test]
    fn display_events_regenerate_identically_after_a_restore() {
        // The patrol world (track events, unheld tracks and staleness) and the custody world (Crossing: custody events and
        // handoffs, which read the drones' records and the operator picture, and custody recoveries). Each restores at
        // tick 600, replayed to the end, and at every tick that emits a transition event, replayed for 15 s, so that the
        // restored "before" (`conditions`) holds stale and unheld tracks. Every snapshot loads into a sim already run to
        // the end, a backward seek, whose own conditions must not survive it (C1). Test Ridges seed 3 is the first whose
        // stale track is measured again; Crossing seed 5 is the first with a handoff after tick 600 since claims are
        // resolved by position (v0.3.2); seeds 1 to 4 hand off only before it.
        const END: u64 = 3000;
        const WINDOW: u64 = 150;
        let transition = |k: &EventKind| {
            matches!(
                k,
                EventKind::CustodyShort { .. }
                    | EventKind::CustodyMet { .. }
                    | EventKind::TrackStale { .. }
                    | EventKind::TrackFresh { .. }
            )
        };
        let worlds: [fn(u64) -> Sim; 2] = [sim, custody_sim];
        for (world, (make, seed)) in worlds.into_iter().zip([3, 5]).enumerate() {
            // The straight run: each tick's events, and at each restore point a snapshot and the conditions it ends on.
            let mut a = make(seed);
            let mut by_tick = vec![Vec::new()];
            let mut snaps = Vec::new();
            for _ in 0..END {
                a.step();
                let events = a.drain_events();
                let t = a.tick();
                if t == 600 || (t + WINDOW <= END && events.iter().any(|e| transition(&e.kind))) {
                    snaps.push((t, a.snapshot(), a.conditions.clone()));
                }
                by_tick.push(events);
            }
            let holding = |f: fn(&TrackCondition) -> bool| {
                (snaps.iter()).filter(|(.., c)| c.values().any(f)).count()
            };
            let (stale, unheld) = (
                holding(|c| c.stale),
                holding(|c| c.class == CustodyClass::Unheld),
            );
            assert!(
                unheld > 0 && (world == 1 || stale > 0),
                "world {world}: restore points holding a stale track {stale}, an unheld one {unheld}"
            );
            let mut b = make(seed);
            for _ in 0..END {
                b.step();
            }
            b.drain_events();
            for (t, snap, conditions) in snaps.iter().rev() {
                b.load_snapshot(snap).unwrap();
                assert_eq!(
                    &b.conditions, conditions,
                    "world {world}: the conditions restored at tick {t}"
                );
                let to = if *t == 600 { END } else { t + WINDOW };
                let mut got = Vec::new();
                while b.tick() < to {
                    b.step();
                    got.extend(b.drain_events());
                }
                let want = by_tick[*t as usize + 1..=to as usize].concat();
                assert_eq!(
                    got, want,
                    "world {world}: the events after a restore at tick {t}"
                );
            }
            // What the replay from tick 600 covers.
            let after: Vec<&Event> = by_tick[601..].iter().flatten().collect();
            assert!(after.len() >= 3, "world {world}: {} events", after.len());
            let any = |k: fn(&EventKind) -> bool| after.iter().any(|e| k(&e.kind));
            if world == 0 {
                // The patrol world's unheld tracks and staleness, and a stale track measured again.
                assert!(
                    any(|k| matches!(k, EventKind::CustodyShort { .. }))
                        && any(|k| matches!(k, EventKind::TrackStale { .. }))
                        && any(|k| matches!(k, EventKind::TrackFresh { .. }))
                );
            } else {
                assert!(
                    any(|k| matches!(k, EventKind::Custody { from: Some(_), .. })),
                    "no handoff after the restore"
                );
                assert!(
                    any(|k| matches!(k, EventKind::CustodyMet { .. })),
                    "no custody recovered after the restore"
                );
            }
        }
    }

    #[test]
    fn contact_events_regenerate_identically_after_a_restore() {
        // The cut world, restored on the tick before each contact transition of the straight run (D6's and D5's losses and
        // regains) and inside the silence (tick 300), into a sim already run to tick 600: the events to tick 600 are the
        // straight run's, the regain among them (`load_snapshot` recomputes `contact_before`). A restore on the tick before
        // a transition is the one a stale or reset "before" gets wrong, on its first tick: the transition reads it.
        let make = || {
            Sim::new(
                Arc::new(radio_crossing_bundle(vec![cut(vec![5, 6], 20.0, 50.0)])),
                1,
            )
        };
        let mut a = make();
        let mut by_tick = vec![Vec::new()];
        for _ in 0..600 {
            a.step();
            by_tick.push(a.drain_events());
        }
        // The transitions: (tick, lost).
        let transitions: Vec<(u64, bool)> = (by_tick.iter().flatten())
            .filter_map(|e| match e.kind {
                EventKind::ContactLost { .. } => Some((e.tick, true)),
                EventKind::ContactRegained { .. } => Some((e.tick, false)),
                _ => None,
            })
            .collect();
        assert!(
            transitions.iter().any(|t| t.1) && transitions.iter().any(|t| !t.1),
            "{transitions:?}"
        );
        let mut points: Vec<u64> = (transitions.iter().map(|&(t, _)| t - 1))
            .chain([300])
            .collect();
        points.sort_unstable();
        points.dedup();
        // Each point's snapshot, from a second straight run. At tick 300 a drone is silent.
        let mut c = make();
        let mut snaps = Vec::new();
        for &t in &points {
            while c.tick() < t {
                c.step();
            }
            if t == 300 {
                assert!(
                    c.station_contact().any(|x| !x.heard),
                    "a drone silent at tick 300"
                );
            }
            snaps.push((t, c.snapshot()));
        }
        let mut b = make();
        for _ in 0..600 {
            b.step();
        }
        b.drain_events();
        for (t, snap) in snaps.iter().rev() {
            b.load_snapshot(snap).unwrap();
            let mut got = Vec::new();
            while b.tick() < 600 {
                b.step();
                got.extend(b.drain_events());
            }
            let want = by_tick[*t as usize + 1..=600].concat();
            assert!(
                want.iter()
                    .any(|e| matches!(e.kind, EventKind::ContactRegained { .. })),
                "restored at {t}: the regain is replayed"
            );
            assert_eq!(got, want, "the events after a restore at tick {t}");
        }
    }

    #[test]
    fn the_duplicate_rule_compares_both_tracks_at_the_last_measurement() {
        // The dropped track was last measured at tick 1234 at (500, 500); the newest trail sample is at tick 1300.
        let last = LastMeasured {
            e: 500.0,
            n: 500.0,
            tick: 1234,
        };
        let coasted = Vec2::new(900.0, 500.0);
        // Number 7's sample at the whole second 1230 (index (1300 − 1230) / 10 = 7) lay 60 m away; it has moved on since.
        let mut near = vec![[0.0f32, 0.0]; 60];
        near[7] = [560.0, 500.0];
        // Number 3 stands 40 m from the coasted estimate now, but at 1230 it lay 400 m from the measurement.
        let mut far = vec![[0.0f32, 0.0]; 60];
        far[7] = [500.0, 900.0];
        let others = [
            (3, Vec2::new(940.0, 500.0), &far[..]),
            (7, Vec2::new(2000.0, 0.0), &near[..]),
        ];
        assert_eq!(
            duplicate_of(last, coasted, &others, 1300),
            Some(Neighbor {
                number: 7,
                distance_m: 60.0
            })
        );
        // A track younger than the measurement (no sample that old) is compared at the drop: coasted against its estimate.
        let young = [(9, Vec2::new(950.0, 500.0), &near[..2])];
        assert_eq!(
            duplicate_of(last, coasted, &young, 1300),
            Some(Neighbor {
                number: 9,
                distance_m: 50.0
            })
        );
        // Beyond the custody links' 100 m, none; at equal distances, the smaller number.
        assert_eq!(
            duplicate_of(
                last,
                coasted,
                &[(9, Vec2::new(1100.0, 500.0), &near[..2])],
                1300
            ),
            None
        );
        let tie = [
            (9, Vec2::new(950.0, 500.0), &near[..2]),
            (4, Vec2::new(850.0, 500.0), &near[..2]),
        ];
        assert_eq!(
            duplicate_of(last, coasted, &tie, 1300).map(|n| n.number),
            Some(4)
        );
    }

    #[test]
    fn custodians_are_counted_per_track_and_a_drone_handing_over_links_without_counting() {
        let t = |seq| TrackId { origin: 1, seq };
        // Custody links only (two custodians); a handover alone; a custodian and a handover; a track no link reaches.
        let counts = custody_counts([
            (t(1), false),
            (t(2), true),
            (t(3), false),
            (t(1), false),
            (t(3), true),
        ]);
        assert_eq!(counts.get(&t(1)), Some(&(2, true)));
        assert_eq!(counts.get(&t(2)), Some(&(0, true)));
        assert_eq!(counts.get(&t(3)), Some(&(1, true)));
        assert_eq!(counts.get(&t(4)), None);
    }

    #[test]
    fn the_custody_class_counts_custodians_against_slots_and_a_handover_holds_without_counting() {
        // No custody link at all: unheld, whatever the slots.
        assert_eq!(custody_class(0, false, 1), CustodyClass::Unheld);
        assert_eq!(custody_class(0, false, 2), CustodyClass::Unheld);
        // One custodian and a drone handing over, on two slots: short, since the handover holds but is no custodian.
        assert_eq!(custody_class(1, true, 2), CustodyClass::Short);
        // A handover alone holds the track: met, on one slot or two (M1.5b's track card, `handingOnly`).
        assert_eq!(custody_class(0, true, 1), CustodyClass::Met);
        assert_eq!(custody_class(0, true, 2), CustodyClass::Met);
        // Every slot held: met.
        assert_eq!(custody_class(1, true, 1), CustodyClass::Met);
        assert_eq!(custody_class(2, true, 2), CustodyClass::Met);
    }

    #[test]
    fn transition_events_agree_with_the_frame_layers_on_every_tick() {
        // The web reads a track's custody from the LINK layer and its age and slots from the TRACK layer (`trackState.ts`),
        // and its alerts from these events: on every tick they must agree, or the map and the queue disagree (Review Focus
        // 2). The stale test is the web's own predicate on the f32 age, against the engine's count of whole ticks; a short
        // event's `held` and `slots` are the LINK layer's custodians and the TRACK layer's slots on its tick. Three worlds:
        // - the patrol world, seed 3: every track unheld; the first seed whose stale track is measured again (seed 1's one
        //   stale track drops);
        // - Crossing, seed 1: one slot a track, custody won and recovered; it never goes stale;
        // - Crossing, seed 5, with every confirmed track set to high priority: two slots a track, so tracks held by 1 of 2;
        //   the first seed in which a drone handing over a two-slot track decides its class, so that counting it as a
        //   custodian fails here (C2).
        let worlds: [fn(u64) -> Sim; 3] = [sim, custody_sim, custody_sim];
        // Short and unheld, short with a custodian, met, stale, fresh, and track-ticks a handover's count would change.
        let mut seen = [0usize; 6];
        let (mut tracks, mut links) = (Vec::new(), Vec::new());
        for (make, (seed, high)) in worlds.into_iter().zip([(3, false), (1, false), (5, true)]) {
            let mut s = make(seed);
            // Per number, from the events alone: 0 met, 1 short, 2 unheld; and stale.
            let mut from_events: BTreeMap<u32, (u8, bool)> = BTreeMap::new();
            for _ in 0..3000 {
                s.step();
                // This tick's short events: number, held and slots.
                let mut short = Vec::new();
                for e in s.drain_events() {
                    match e.kind {
                        EventKind::TrackConfirmed { track, .. } if high => {
                            s.apply(OperatorInput::SetTrackPriority { track, high: true })
                                .unwrap();
                        }
                        EventKind::CustodyShort {
                            number,
                            held,
                            slots,
                            ..
                        } => {
                            from_events.entry(number).or_default().0 =
                                if held == 0 { 2 } else { 1 };
                            seen[usize::from(held > 0)] += 1;
                            short.push((number, held, slots));
                        }
                        EventKind::CustodyMet { number, .. } => {
                            from_events.entry(number).or_default().0 = 0;
                            seen[2] += 1;
                        }
                        EventKind::TrackStale { number, .. } => {
                            from_events.entry(number).or_default().1 = true;
                            seen[3] += 1;
                        }
                        EventKind::TrackFresh { number, .. } => {
                            from_events.entry(number).or_default().1 = false;
                            seen[4] += 1;
                        }
                        _ => {}
                    }
                }
                s.write_operator_tracks(&mut tracks);
                s.write_custody_links(&mut links);
                let mut matched = 0;
                // TRACK: origin 0, seq 1, age 10, slots 12, number 13. LINK: drone 0, origin 1, seq 2, kind 3 (1: handover).
                for row in tracks.chunks(TRACK_STRIDE) {
                    let mine: Vec<&[f32]> = links
                        .chunks(LINK_STRIDE)
                        .filter(|l| l[1] == row[0] && l[2] == row[1])
                        .collect();
                    let custodians = mine.iter().filter(|l| l[3] == 0.0).count() as u32;
                    let slots = row[12] as u32;
                    let class_of = |custodians: u32| {
                        if mine.is_empty() {
                            2
                        } else if custodians > 0 && custodians < slots {
                            1
                        } else {
                            0
                        }
                    };
                    let class = class_of(custodians);
                    seen[5] += usize::from(class_of(mine.len() as u32) != class);
                    let stale = f64::from(row[10]) >= TRACK_STALE_S - DT / 2.0;
                    let number = row[13] as u32;
                    let got = from_events.get(&number).copied().unwrap_or((0, false));
                    assert_eq!(got, (class, stale), "tick {} T{number:03}", s.tick());
                    if let Some(&(_, held, of)) = short.iter().find(|(n, ..)| *n == number) {
                        assert_eq!(
                            (held, of),
                            (custodians, slots),
                            "tick {} T{number:03}: held of slots",
                            s.tick()
                        );
                        matched += 1;
                    }
                }
                assert_eq!(
                    matched,
                    short.len(),
                    "tick {}: a short event names a track the frame lacks",
                    s.tick()
                );
            }
        }
        assert!(
            seen.iter().all(|&n| n > 0),
            "every kind occurs, a short track with a custodian and a class a handover decides among them: {seen:?}"
        );
    }

    #[test]
    fn the_patrol_world_drops_a_numbered_track_last_measured_before_its_drop() {
        // What every run checks: a drop names its station number and a measurement from before the drop. Test Ridges seed 1
        // drops one track in 3,000 ticks, beside no other, so the neighbor branch below never runs here: a likely duplicate's
        // neighbor, and the last measurement's place, are pinned on Valley Watch seed 8's drop (`tests/drop_record.rs`).
        let (mut drops, mut neighbors) = (0, 0);
        let mut s = sim(1);
        for _ in 0..3000 {
            s.step();
            let live: Vec<u32> = s
                .operator_picture()
                .iter()
                .filter_map(|t| s.state.station.ledger().number(t.id))
                .collect();
            for e in s.drain_events() {
                if let EventKind::TrackDropped {
                    number,
                    last_measured,
                    neighbor,
                    ..
                } = e.kind
                {
                    drops += 1;
                    assert!(
                        number > 0 && last_measured.tick < e.tick,
                        "tick {}: {last_measured:?}",
                        e.tick
                    );
                    if let Some(n) = neighbor {
                        neighbors += 1;
                        assert!(
                            n.distance_m <= LINK_MATCH_M
                                && n.number != number
                                && live.contains(&n.number),
                            "{n:?}"
                        );
                    }
                }
            }
        }
        assert!(drops > 0, "the patrol world drops tracks");
        // Recorded, not gated: the release note quotes how many drops the rule called likely duplicates.
        println!("drops {drops}, likely duplicates {neighbors}");
    }

    #[test]
    fn the_engine_refuses_an_input_it_cannot_apply() {
        // JSON cannot carry NaN, but a Rust caller can: such an area never equals itself, so the
        // station would find its intent changed and rebroadcast it every step.
        let nan = OperatorInput::AddWatchArea(skein_model::mission::MissionArea {
            name: "North arm".into(),
            priority: 2.0,
            polygon: vec![
                Vec2::new(f64::NAN, 2000.0),
                Vec2::new(1700.0, 2000.0),
                Vec2::new(1700.0, 2700.0),
            ],
        });
        let mut s = custody_sim(1);
        let err = s.apply(nan.clone()).unwrap_err();
        assert_eq!(
            err,
            SimError::InvalidInput("AddWatchArea.polygon has a non-finite vertex".into())
        );
        assert_eq!(
            err.to_string(),
            "invalid operator input: AddWatchArea.polygon has a non-finite vertex"
        );
        let err = s
            .schedule(ScheduledInput {
                tick: 5,
                input: nan,
            })
            .unwrap_err();
        assert!(matches!(err, SimError::InvalidInput(_)), "{err}");
        assert!(s.pending_inputs().is_empty());
        for _ in 0..10 {
            s.step();
            // What the station sent this step is still in flight: deliver a copy of it.
            let mut inboxes = vec![Vec::new(); s.drones().len() + 1];
            let b = s.bundle();
            let air = Air {
                seed: s.seed(),
                tick: s.tick() + 1,
                pos: &[],
                terrain: &b.terrain,
                radio: &b.scenario.radio,
                ni_dbm: &[],
                stagger: 1,
                cuts: &[],
            };
            s.state.channel.clone().deliver(&air, &mut inboxes);
            let from_station: Vec<&Payload> = inboxes[1]
                .iter()
                .filter(|m| m.from == GROUND_STATION)
                .map(|m| &m.payload)
                .collect();
            // The copy holds the station's heartbeat at tick 10, so it would hold an intent too.
            assert_eq!(from_station.len(), usize::from(s.tick() == 10));
            assert!(
                !from_station.iter().any(|p| matches!(p, Payload::Intent(_))),
                "the station sent no intent at tick {}: {from_station:?}",
                s.tick()
            );
        }
        assert_eq!(s.metrics().inputs_applied, 0);
        assert_eq!(
            s.metrics().sent_by_node[0],
            1,
            "only the station's heartbeat at tick 10"
        );
        assert_eq!(
            s.state.station.intent(),
            &skein_model::mission::MissionIntent::default()
        );
    }

    #[test]
    fn the_engine_refuses_an_input_the_run_would_never_apply() {
        // The run steps up to its last tick and no further, so an input for the tick after it
        // would wait for ever (the view would show it pending for ever).
        let mut s = sim(1);
        let last = s.duration_ticks();
        s.state.tick = last - 1;
        // The last tick is stepped: an input for it applies.
        assert_eq!(s.check_input(&area(1.0, 1.0)), Ok(()));
        assert_eq!(s.apply(area(1.0, 1.0)).unwrap().tick, last);
        s.state.tick = last;
        let after = SimError::InputAfterEnd {
            tick: last + 1,
            last,
        };
        assert_eq!(s.check_input(&area(2.0, 2.0)), Err(after.clone()));
        assert_eq!(s.apply(area(2.0, 2.0)), Err(after.clone()));
        assert_eq!(
            after.to_string(),
            format!(
                "the run ends at tick {last}; an input for tick {} would never be applied",
                last + 1
            )
        );
        // Replay is held to the same bound.
        assert_eq!(
            s.schedule(ScheduledInput {
                tick: last + 5,
                input: area(3.0, 3.0),
            }),
            Err(SimError::InputAfterEnd {
                tick: last + 5,
                last
            })
        );
        // A content refusal still names the content.
        let line = OperatorInput::AddWatchArea(skein_model::mission::MissionArea {
            name: "Line".into(),
            priority: 2.0,
            polygon: vec![Vec2::new(0.0, 0.0), Vec2::new(10.0, 0.0)],
        });
        assert!(matches!(
            s.check_input(&line),
            Err(SimError::InvalidInput(_))
        ));
        assert_eq!(s.pending_inputs().len(), 1);
    }

    /// The operator clicks a track in the frame on screen, which trails the engine by a frame or
    /// more. If the station renamed the track in between, the input names an identity the picture
    /// no longer holds: the station would drop it while the log showed it applied (the autonomy
    /// review's S1). The engine refuses it instead, and nothing changes. Replay (`schedule`) is
    /// not held to the picture, since a recorded input's tick can lie ahead of its track's birth.
    #[test]
    fn a_priority_input_naming_a_track_the_picture_no_longer_holds_is_refused() {
        let mut s = custody_sim(1);
        let mut found = None;
        for _ in 0..6000 {
            let before: Vec<TrackId> = s.operator_picture().iter().map(|t| t.id).collect();
            s.step();
            found = s
                .state
                .station
                .picture_renames()
                .iter()
                .copied()
                .find(|(old, new)| {
                    before.contains(old) && s.operator_picture().iter().any(|t| t.id == *new)
                });
            if found.is_some() {
                break;
            }
        }
        let (old, new) = found.expect("the picture renames a track the operator could see");
        // Crossing seed 1: the review's probe case. Since custodians keep station (OD17a), the
        // same rename comes at tick 215, not 158.
        assert_eq!(
            (s.tick(), old, new),
            (
                215,
                TrackId { origin: 5, seq: 44 },
                TrackId { origin: 5, seq: 1 }
            )
        );
        let intent = s.state.station.intent().clone();
        let station_sent = s.metrics().sent_by_node[0];
        let refusal = SimError::InvalidInput(
            "SetTrackPriority.track T5.44 is not in the operator picture; it may have been \
             renamed or dropped"
                .into(),
        );
        for high in [true, false] {
            let input = OperatorInput::SetTrackPriority { track: old, high };
            assert_eq!(s.check_input(&input), Err(refusal.clone()));
            assert_eq!(s.apply(input), Err(refusal.clone()));
        }
        assert!(s.pending_inputs().is_empty());
        // The track under its current identity is accepted.
        let current = OperatorInput::SetTrackPriority {
            track: new,
            high: true,
        };
        assert_eq!(s.check_input(&current), Ok(()));
        s.drain_events();
        s.step();
        assert!(
            !s.drain_events()
                .iter()
                .any(|e| matches!(e.kind, EventKind::OperatorInput(_)))
        );
        assert_eq!(s.metrics().inputs_applied, 0);
        assert_eq!(s.state.station.intent(), &intent);
        assert_eq!(s.metrics().sent_by_node[0], station_sent);
        // Replay takes the same input for a tick when the track does not exist yet.
        let mut replay = custody_sim(1);
        assert!(replay.operator_picture().is_empty());
        assert_eq!(
            replay.schedule(ScheduledInput {
                tick: 216,
                input: OperatorInput::SetTrackPriority {
                    track: old,
                    high: true
                },
            }),
            Ok(())
        );
    }

    /// A committed scenario, loaded from `scenarios/` the way `skein run` and the parity check
    /// load it.
    pub(super) fn committed(name: &str) -> Arc<ScenarioBundle> {
        bundle_at(&format!("scenarios/{name}.json"))
    }

    /// The scenario file at `path` in the repository, its terrain and roads read from beside it.
    pub(super) fn bundle_at(path: &str) -> Arc<ScenarioBundle> {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .join(path);
        let dir = path.parent().unwrap();
        let read = |p: &std::path::Path| {
            std::fs::read_to_string(p).unwrap_or_else(|e| panic!("{}: {e}", p.display()))
        };
        let scenario_json = read(&path);
        let scenario = crate::scenario::Scenario::from_json(&scenario_json).unwrap();
        let header_path = dir.join(&scenario.terrain);
        let header_json = read(&header_path);
        let header: skein_model::terrain::TerrainHeader =
            serde_json::from_str(&header_json).unwrap();
        let heights = std::fs::read(header_path.parent().unwrap().join(&header.heights)).unwrap();
        let roads_json = read(&dir.join(&scenario.roads));
        Arc::new(
            ScenarioBundle::from_parts(&scenario_json, &header_json, &heights, &roads_json)
                .unwrap(),
        )
    }

    /// A scenario's committed parity input log (`scenarios/inputs/NAME-parity.json`).
    fn parity_inputs(name: &str) -> Vec<ScheduledInput> {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join(format!("../../scenarios/inputs/{name}-parity.json"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    pub(super) fn scheduled(
        bundle: &Arc<ScenarioBundle>,
        seed: u64,
        inputs: &[ScheduledInput],
    ) -> Sim {
        let mut s = Sim::new(Arc::clone(bundle), seed);
        for i in inputs {
            s.schedule(i.clone()).unwrap();
        }
        s
    }

    /// A run of `bundle` over its full duration with `inputs`, as the parity check runs it.
    fn full_run(bundle: &Arc<ScenarioBundle>, seed: u64, inputs: &[ScheduledInput]) -> Sim {
        let mut s = scheduled(bundle, seed, inputs);
        for _ in 0..s.duration_ticks() {
            s.step();
        }
        s
    }

    fn is_watch_area(i: &OperatorInput) -> bool {
        matches!(i, OperatorInput::AddWatchArea(_))
    }

    fn is_track_priority(i: &OperatorInput) -> bool {
        matches!(i, OperatorInput::SetTrackPriority { .. })
    }

    fn without(log: &[ScheduledInput], kind: fn(&OperatorInput) -> bool) -> Vec<ScheduledInput> {
        log.iter().filter(|s| !kind(&s.input)).cloned().collect()
    }

    /// Whether the drones behaved differently in two runs: the evaluation of the operator picture
    /// against truth, or the drones' own messages, bytes and custody transfers. The station's
    /// messages, their deliveries and `inputs_applied` are left out: any input changes those.
    fn drones_behaved_differently(a: &Sim, b: &Sim) -> bool {
        let (ma, mb) = (a.metrics(), b.metrics());
        a.evaluation() != b.evaluation()
            || ma.sent_by_node[1..] != mb.sent_by_node[1..]
            || ma.bytes_by_node[1..] != mb.bytes_by_node[1..]
            || ma.custody_transfers != mb.custody_transfers
    }

    /// Each operator input the Crossing parity case (seed 3, full length) replays does what the
    /// case relies on it for. Without it the final digest differs, but the digest also hashes the
    /// pending inputs and `inputs_applied`, so that would hold for an input that did nothing; each
    /// input is also checked for its effect. The watch area changes how the drones behave. High
    /// priority on (1, 2) changes the station's intent and its broadcasts, and gives the track's name a
    /// second slot at every drone, which two of them take on two vehicles (see below).
    #[test]
    fn crossing_parity_inputs_change_the_digest_and_do_what_they_are_for() {
        let bundle = committed("crossing");
        let log = parity_inputs("crossing");
        let track = TrackId { origin: 1, seq: 2 };
        let mut all = scheduled(&bundle, 3, &log);
        let mut no_high = scheduled(&bundle, 3, &without(&log, is_track_priority));
        let mut high_ticks = 0;
        // The first second slot a drone holds in each run: when, which drone, which slot.
        let second_slot = |s: &Sim| {
            (s.drones().iter()).find_map(|d| {
                let slot = d.brain.custody()?.slot().filter(|slot| slot.index == 1)?;
                Some((s.tick(), d.id, slot))
            })
        };
        let (mut first_with, mut first_without) = (None, None);
        // The drones that know a confirmed track under (1, 2); the ticks drones 1 and 2 each hold its second slot
        // before the watch area's order; and, while both do, the least distance between their estimates of it.
        let mut know: BTreeMap<NodeId, u64> = BTreeMap::new();
        let mut held_second = [0u64; 2];
        let mut least_apart = f64::INFINITY;
        for _ in 0..all.duration_ticks() {
            all.step();
            no_high.step();
            high_ticks += u64::from(all.state.station.intent().is_high(track));
            assert!(no_high.state.station.intent().high.is_empty());
            first_with = first_with.or_else(|| second_slot(&all));
            first_without = first_without.or_else(|| second_slot(&no_high));
            for d in all.drones() {
                let brain = d.brain.custody().unwrap();
                if (brain.perception().track(track)).is_some_and(|t| t.is_confirmed()) {
                    *know.entry(d.id).or_default() += 1;
                }
            }
            let second = SlotId { track, index: 1 };
            let holds = |id: NodeId| {
                let brain = all.drone(id).unwrap().brain.custody().unwrap();
                (brain.slot() == Some(second))
                    .then(|| brain.perception().track(track).unwrap().est.pos())
            };
            let (one, two) = (holds(1), holds(2));
            if all.tick() < 2000 {
                held_second[0] += u64::from(one.is_some());
                held_second[1] += u64::from(two.is_some());
                if let (Some(a), Some(b)) = (one, two) {
                    least_apart = least_apart.min((a - b).norm());
                }
            }
        }

        // The watch area changes how the drones behave.
        let no_area = full_run(&bundle, 3, &without(&log, is_watch_area));
        assert_ne!(all.digest(), no_area.digest());
        assert!(drones_behaved_differently(&all, &no_area));

        // High priority on (1, 2). The track is in the operator picture from tick 10 to the run's end, and every
        // drone holds a confirmed track under that identity throughout. High priority is matched by identity (the
        // limit D22), so the order gives the name a second slot at every drone.
        //
        // The name does not stand for one vehicle at every drone. At drones 1 and 3, as at the station, it is the
        // vehicle drone 3 holds; at drone 2 it is another, which drone 4 holds as (4, 0). So two drones take a second
        // slot under it, on two vehicles: drone 2 at its first round after the order, tick 1008, and drone 1 at its
        // own, a tick later, and each holds it to the watch area's order, their estimates of "the track" never
        // within 400 m of each other. Without the order no drone holds a second slot before the watch area's order
        // gives them, at tick 2000.
        //
        // The input named (2, 5) until the rule's constants were tuned (v0.3.2). At the tuned constants the run is
        // another, the station holds that vehicle under another name, and an order on (2, 5) names no track of the
        // picture and is not applied. M2 spec section 5.3's references, which carry the station's estimate, are not
        // built: an order still reaches a drone by the name it holds, whatever vehicle that is.
        assert_eq!(know.len(), 6, "{know:?}");
        assert!(know.values().all(|&ticks| ticks > 5900), "{know:?}");
        let second = SlotId { track, index: 1 };
        assert_eq!(first_with, Some((1008, 2, second)));
        assert!(
            first_without.is_some_and(|(tick, ..)| tick > 2000),
            "{first_without:?}"
        );
        assert!(
            held_second.iter().all(|&ticks| ticks > 900),
            "{held_second:?} ticks of the 992 to tick 2000"
        );
        assert!(least_apart > 400.0, "{least_apart} m");
        assert!(drones_behaved_differently(&all, &no_high));
        assert_ne!(all.digest(), no_high.digest());
        // Set at tick 1000 and cleared at tick 3500, with the track in the picture throughout.
        assert_eq!(high_ticks, 2500);
        // Setting it is the first order: one broadcast at 1000, then the 10 s re-broadcasts at 1100 to 1900, before the
        // watch area's order at 2000 starts them without it (R2). Clearing it at 3500 takes the place of a re-broadcast
        // both runs send.
        assert_eq!(
            all.metrics().sent_by_node[0],
            no_high.metrics().sent_by_node[0] + 1 + 9
        );
        assert_eq!(
            (
                all.state.station.intent().version,
                no_high.state.station.intent().version
            ),
            (3, 1)
        );
    }

    /// Each operator input the Valley Watch parity case (seed 1, full length) replays changes how
    /// the drones behave, not only the final digest (which also hashes the pending inputs and
    /// `inputs_applied`). Three full Valley Watch runs take about 45 s in release and far longer in
    /// the default debug build, so it is ignored by default. Run it with:
    ///
    /// ```text
    /// cargo test --release -p skein-engine --lib valley_watch_parity_inputs -- --ignored
    /// ```
    #[test]
    #[ignore = "three full Valley Watch runs; run with --release -- --ignored"]
    fn valley_watch_parity_inputs_change_the_digest_and_how_the_drones_behave() {
        let bundle = committed("valley-watch");
        let log = parity_inputs("valley-watch");
        let all = full_run(&bundle, 1, &log);
        let kinds: [fn(&OperatorInput) -> bool; 2] = [is_track_priority, is_watch_area];
        for kind in kinds {
            let other = full_run(&bundle, 1, &without(&log, kind));
            assert_ne!(all.digest(), other.digest());
            assert!(drones_behaved_differently(&all, &other));
        }
    }

    #[test]
    fn a_snapshot_keeps_teammates_coverage_as_the_cells_that_differ() {
        // Teammates share coverage by gossip, so their grids are nearly equal. The digest's
        // canonical bytes keep every grid whole; the snapshot keeps the first whole and saves at
        // least four fifths of every other grid's whole size. Gossip runs at 1 Hz, so at tick 905
        // the grids differ and the patches list cells (at multiples of 100 they are empty here).
        let mut s = custody_sim(6);
        for _ in 0..905 {
            s.step();
        }
        let grids: Vec<usize> = s
            .drones()
            .iter()
            .filter_map(|d| d.brain.custody())
            .map(|b| postcard::to_allocvec(b.coverage()).unwrap().len())
            .collect();
        assert!(grids.len() > 1, "a custody world with teammates");
        let teammates: usize = grids[1..].iter().sum();
        let canonical = postcard::to_allocvec(&s.state).unwrap().len();
        let snapshot = s.snapshot().len();
        assert!(
            snapshot + teammates * 4 / 5 <= canonical,
            "snapshot {snapshot} B, canonical state {canonical} B, teammates' grids {teammates} B"
        );
    }

    #[test]
    fn a_snapshot_restores_each_drones_own_coverage() {
        // At tick 905 teammates' grids differ, so a restore that gives a drone another's grid
        // changes the state. A later digest need not show it: merging gossip takes the maximum,
        // so swapped grids converge again.
        let mut a = custody_sim(6);
        for _ in 0..905 {
            a.step();
        }
        let grids: Vec<&Coverage> = a
            .drones()
            .iter()
            .filter_map(|d| d.brain.custody())
            .map(|b| b.coverage())
            .collect();
        assert!(
            grids.windows(2).any(|w| w[0] != w[1]),
            "teammates' grids differ"
        );
        let mut b = custody_sim(6);
        b.load_snapshot(&a.snapshot()).unwrap();
        assert!(b.state == a.state, "the restored state is the state");
    }

    #[test]
    fn a_snapshot_whose_coverage_does_not_fit_the_world_is_refused() {
        let s = custody_sim(6);
        let sc = &s.bundle().scenario;
        let n = s
            .drones()
            .iter()
            .filter(|d| d.brain.custody().is_some())
            .count();
        assert!(n > 1, "a custody world with teammates");
        let mut state = s.state.clone();
        for b in state
            .drones
            .iter_mut()
            .filter_map(|d| d.brain.custody_mut())
        {
            b.take_coverage_cells();
        }
        let with_state = |state: &SimState, coverage: Vec<Grid>| {
            postcard::to_allocvec(&SnapshotRef {
                format: SNAPSHOT_FORMAT,
                scenario: &sc.name,
                drones: sc.fleet.count(),
                vehicles: sc.vehicles.count,
                coverage: &coverage,
                state,
            })
            .unwrap()
        };
        let with = |coverage: Vec<Grid>| with_state(&state, coverage);
        let whole = |grids: usize, cells: usize| vec![Grid::Whole(vec![0; cells]); grids];
        // A refused load leaves the simulation as it was.
        let refused = |bytes: Vec<u8>| {
            let mut t = custody_sim(6);
            for _ in 0..10 {
                t.step();
            }
            let before = t.state.clone();
            let err = t.load_snapshot(&bytes).unwrap_err().to_string();
            assert!(t.state == before, "a refused load changed the state: {err}");
            err
        };
        let cells = s.mission().grid.len();
        for k in [n - 1, n + 1] {
            let err = refused(with(whole(k, cells)));
            assert!(
                err.contains(&format!("{k} grids for {n} custody drones")),
                "{err}"
            );
        }
        // The table's length is checked before any grid is built from it.
        let err = refused(with(whole(n + 1, 3)));
        assert!(err.contains(&format!("{} grids for {n}", n + 1)), "{err}");
        let err = refused(with(whole(n, 3)));
        assert!(err.contains("grid 0 has 3 cells"), "{err}");
        // A state that still holds the drones' grids is refused: a grid comes back only into a
        // brain whose cells were taken.
        let err = refused(with_state(&s.state, whole(n, cells)));
        assert!(err.contains("grid is already in the state"), "{err}");
        assert!(custody_sim(6).load_snapshot(&with(whole(n, cells))).is_ok());
    }

    fn cut(nodes: Vec<NodeId>, from_s: f64, to_s: f64) -> LinkCut {
        LinkCut {
            nodes,
            from_s,
            to_s,
        }
    }
    fn cut_world() -> Arc<ScenarioBundle> {
        Arc::new(radio_crossing_bundle(vec![cut(vec![5, 6], 20.0, 50.0)]))
    }

    #[test]
    fn the_delivery_log_is_off_by_default_moves_no_digest_and_counts_what_the_station_receives() {
        use crate::channel::Outcome;
        let (mut off, mut on) = (Sim::new(cut_world(), 4), Sim::new(cut_world(), 4));
        on.set_delivery_log(true);
        let mut to_station = 0u64;
        for _ in 0..400 {
            off.step();
            on.step();
            assert_eq!(off.digest(), on.digest());
            assert!(off.deliveries().is_empty());
            to_station += on
                .deliveries()
                .iter()
                .filter(|d| d.to == GROUND_STATION && d.outcome == Outcome::Delivered)
                .count() as u64;
        }
        assert!(to_station > 0, "the station hears something");
        assert_eq!(on.metrics().station_received, to_station);
    }

    #[test]
    fn on_the_ideal_channel_no_drone_ever_resends() {
        use crate::channel::PayloadKind;
        let mut s = custody_sim(1);
        s.set_delivery_log(true);
        s.apply(watch_area()).unwrap();
        let (mut from_drones, mut from_station) = (0, 0);
        for _ in 0..1200 {
            s.step();
            for d in s
                .deliveries()
                .iter()
                .filter(|d| d.kind == PayloadKind::Intent && d.to == 1)
            {
                if d.from == GROUND_STATION {
                    from_station += 1
                } else {
                    from_drones += 1
                }
            }
        }
        // Every drone held the order a tick after the station sent it, so no heartbeat was ever stale.
        assert_eq!(from_drones, 0);
        // The order at tick 1 and the re-broadcasts at 100, 200, …, 1100 (the copy sent at 1200 lands at 1201).
        assert_eq!(from_station, 12);
    }

    #[test]
    fn after_a_cut_heals_both_sides_agree_on_every_cell_observed_before_it_within_60_s() {
        let mut s = Sim::new(cut_world(), 2);
        while s.tick() < 500 {
            s.step();
        }
        let grid = s.mission().grid;
        let seen = |s: &Sim, id: NodeId, c: u32| {
            s.drone(id)
                .unwrap()
                .brain
                .custody()
                .unwrap()
                .coverage()
                .seen(c)
        };
        let target: Vec<(u32, u64)> = (0..grid.len() as u32)
            .map(|c| (c, (1..=6).map(|id| seen(&s, id, c)).max().unwrap()))
            .filter(|&(_, t)| t > 0)
            .collect();
        while s.tick() < 500 + 600 {
            s.step();
        }
        for &(c, t) in &target {
            for id in 1..=6 {
                assert!(seen(&s, id, c) >= t, "D{id}, cell {c}");
            }
        }
    }

    #[test]
    fn with_helpers_a_cut_pair_climbs_one_drone_and_never_on_the_ideal_channel() {
        let helped = |mut b: ScenarioBundle| {
            b.scenario.custody.helpers = Helpers::Climb;
            Arc::new(b)
        };
        let mut cut = Sim::new(
            helped(radio_crossing_bundle(vec![cut(vec![5, 6], 20.0, 80.0)])),
            2,
        );
        let mut ideal = Sim::new(helped(crate::testworld::crossing_bundle()), 2);
        for _ in 0..700 {
            cut.step();
            ideal.step();
            assert!(ideal.drones().iter().all(|d| d.brain.climb().is_none()));
        }
        let climbed: Vec<NodeId> = cut
            .drones()
            .iter()
            .filter(|d| d.brain.climb().is_some())
            .map(|d| d.id)
            .collect();
        assert_eq!(
            climbed.len(),
            1,
            "two cut drones hear each other: the cap is one"
        );
        assert!(climbed[0] == 5 || climbed[0] == 6);
    }

    /// Radio Crossing with `bench-links`' levers at the spec's values (a 1 s refresh, a 10 m step
    /// and a 2 dB cull margin), since Task 4b may retune the defaults, then `edit`.
    fn radio_world(edit: impl FnOnce(&mut ScenarioBundle)) -> Arc<ScenarioBundle> {
        let mut b = radio_crossing_bundle(Vec::new());
        let r = &mut b.scenario.radio;
        (r.refresh_s, r.profile_step_m, r.cull_margin_db) = (1.0, 10.0, 2.0);
        edit(&mut b);
        b.validate().unwrap();
        Arc::new(b)
    }

    #[test]
    fn vehicle_truth_is_identical_on_the_ideal_and_radio_channels() {
        let (mut ideal, mut radio) = (
            Sim::new(Arc::new(crate::testworld::crossing_bundle()), 2),
            Sim::new(cut_world(), 2),
        );
        for _ in 0..800 {
            ideal.step();
            radio.step();
            assert_eq!(ideal.vehicles(), radio.vehicles(), "tick {}", ideal.tick());
        }
    }

    #[test]
    fn a_radio_world_resumes_identically_from_a_snapshot_taken_during_a_cut() {
        let mut direct = Sim::new(cut_world(), 4);
        for _ in 0..300 {
            direct.step();
        }
        let mut resumed = Sim::new(cut_world(), 4);
        resumed.load_snapshot(&direct.snapshot()).unwrap();
        for _ in 0..400 {
            direct.step();
            resumed.step();
            assert_eq!(direct.digest(), resumed.digest(), "tick {}", direct.tick());
        }
        let err = custody_sim(4)
            .load_snapshot(&direct.snapshot())
            .unwrap_err()
            .to_string();
        assert!(
            err.contains("another channel"),
            "a radio snapshot is refused by the ideal arm: {err}"
        );
    }

    #[test]
    fn a_cut_drone_is_unreachable_and_heard_again_after() {
        let mut s = Sim::new(cut_world(), 1);
        // Drone 5's component after stepping to `tick`.
        fn component_at(s: &mut Sim, tick: u64) -> NodeId {
            while s.tick() < tick {
                s.step();
            }
            s.radio().unwrap().links().component(5)
        }
        // The cut holds over ticks [200, 500), whole ticks from its first to its last.
        assert_eq!(
            (component_at(&mut s, 199), component_at(&mut s, 200)),
            (0, 5)
        );
        assert_eq!(component_at(&mut s, 450), 5);
        assert!(
            s.station_fleet()[&5].reported_tick < 200,
            "no heartbeat crosses the cut"
        );
        assert!(s.radio().unwrap().stats().unreachable > 0);
        assert_eq!(
            (component_at(&mut s, 499), component_at(&mut s, 500)),
            (5, 0)
        );
        assert_eq!(component_at(&mut s, 510), 0);
        assert!(s.station_fleet()[&5].reported_tick >= 500);
        // The station's own messages cross again too. Every Crossing hop is above 19 dB, so the radio
        // loses nothing here and the values are exact: the station's heartbeat sent at tick 500, the
        // first after the cut, reaches drone 5 at 501, and the drone's heartbeat at 505 says so.
        let e = s.station_fleet()[&5];
        assert_eq!(
            (e.reported_tick, e.heard_station),
            (505, Some(500)),
            "{e:?}"
        );
        assert_eq!(s.radio().unwrap().stats().lost_to_error, 0);
    }

    #[test]
    fn a_cut_pair_falls_silent_at_the_station_as_one_group_and_is_heard_again_after() {
        // Drones 5 and 6 last report at 195 and 194, before the cut over [200, 500), so they fall
        // silent at 246 and 245. Their next heartbeats, sent at 505 and 504, arrive a tick later.
        // Their last reports are within the 3 km Crossing, so the model links them.
        let mut s = Sim::new(cut_world(), 1);
        let contact =
            |s: &Sim, id: NodeId| s.station_fleet()[&id].contact(s.tick(), s.contact_ticks());
        // After every tick the groups hold exactly the drones silent by the engine's contact rule;
        // and each change of a drone's contact, with its tick.
        let (mut last, mut changes) = (BTreeMap::new(), Vec::new());
        let mut run = |s: &mut Sim, ticks: u64| {
            for _ in 0..ticks {
                s.step();
                let now: BTreeMap<NodeId, Contact> = s
                    .station_fleet()
                    .keys()
                    .map(|&id| (id, contact(s, id)))
                    .collect();
                let silent = now.iter().filter(|(_, c)| **c == Contact::Silent);
                assert!(
                    s.state
                        .station
                        .silent_groups()
                        .keys()
                        .eq(silent.map(|(id, _)| id)),
                    "tick {}",
                    s.tick()
                );
                for (id, c) in &now {
                    if last.get(id).is_some_and(|l| l != c) {
                        changes.push((s.tick(), *id, *c));
                    }
                }
                last = now;
            }
        };
        run(&mut s, 250);
        assert_eq!(
            (contact(&s, 5), contact(&s, 6)),
            (Contact::Silent, Contact::Silent)
        );
        assert!((1..=4).all(|id| contact(&s, id) == Contact::Heard));
        assert_eq!(
            s.state.station.silent_groups(),
            &BTreeMap::from([(5, 5), (6, 5)])
        );
        run(&mut s, 260);
        assert!(
            s.state.station.silent_groups().is_empty(),
            "heard again by tick 510"
        );
        use Contact::{Heard, Silent};
        assert_eq!(
            changes,
            [
                (245, 6, Silent),
                (246, 5, Silent),
                (505, 6, Heard),
                (506, 5, Heard)
            ]
        );
    }

    #[test]
    fn the_station_hears_by_the_scenarios_contact_rule() {
        // At 2.5 s (25 ticks), drones 6 and 5, whose last reports were sent at 194 and 195, fall
        // silent at 220 and 221.
        let mut b = radio_crossing_bundle(vec![cut(vec![5, 6], 20.0, 50.0)]);
        b.scenario.radio.contact_s = 2.5;
        let mut s = Sim::new(Arc::new(b), 1);
        let groups = |s: &mut Sim| {
            s.step();
            s.state.station.silent_groups().clone()
        };
        for _ in 0..219 {
            assert!(groups(&mut s).is_empty(), "tick {}", s.tick());
        }
        assert_eq!(groups(&mut s), BTreeMap::from([(6, 6)]));
        assert_eq!(groups(&mut s), BTreeMap::from([(5, 5), (6, 5)]));
    }

    #[test]
    fn separately_cut_drones_share_a_group_by_their_reports_not_by_truth() {
        // Each of 5 and 6 is cut from every other node, each other included: two components in
        // truth. Their last reports lie within the 3 km Crossing, so the model links them.
        let world = radio_world(|b| {
            b.scenario.link_cuts = vec![cut(vec![5], 20.0, 50.0), cut(vec![6], 20.0, 50.0)];
        });
        let mut s = Sim::new(world, 1);
        for _ in 0..250 {
            s.step();
        }
        let links = s.radio().unwrap().links();
        assert_eq!(
            (links.component(5), links.component(6)),
            (5, 6),
            "truly apart"
        );
        assert_eq!(
            s.state.station.silent_groups(),
            &BTreeMap::from([(5, 5), (6, 5)])
        );
    }

    #[test]
    fn a_restored_station_regroups_its_silent_drones_as_the_direct_run_does() {
        let mut direct = Sim::new(cut_world(), 1);
        for _ in 0..260 {
            direct.step();
        }
        assert_eq!(
            direct.state.station.silent_groups(),
            &BTreeMap::from([(5, 5), (6, 5)]),
            "the snapshot is taken while the pair is silent"
        );
        let mut resumed = Sim::new(cut_world(), 1);
        resumed.load_snapshot(&direct.snapshot()).unwrap();
        // The snapshot carries the groups, and the direct run's link memo, which the snapshot
        // leaves out, is not state.
        assert!(
            resumed.state == direct.state,
            "the restored state is the state"
        );
        for _ in 0..40 {
            direct.step();
            resumed.step();
            assert_eq!(
                direct.state.station.silent_groups(),
                resumed.state.station.silent_groups()
            );
            assert_eq!(direct.digest(), resumed.digest());
        }
    }

    #[test]
    fn custody_over_time_averages_to_the_custody_fraction() {
        let mut s = custody_sim(1);
        for _ in 0..1250 {
            s.step();
        }
        let e = s.evaluation();
        assert_eq!(e.custody_by_10s.len(), 13);
        let weighted: f64 = e
            .custody_by_10s
            .iter()
            .enumerate()
            .map(|(b, c)| c * (1250 - 100 * b as u64).min(100) as f64)
            .sum::<f64>()
            / 1250.0;
        assert!(
            (weighted - e.custody_fraction).abs() < 1e-12,
            "{weighted} vs {}",
            e.custody_fraction
        );
    }

    /// The cut world with `bench-links`' levers pinned (`radio_world`), so the expectations below
    /// hold whatever the defaults become.
    fn pinned_cut_world() -> Arc<ScenarioBundle> {
        radio_world(|b| b.scenario.link_cuts = vec![cut(vec![5, 6], 20.0, 50.0)])
    }

    #[test]
    fn mesh_contact_and_heartbeat_age_follow_the_stations_contact() {
        let (mut ideal, mut cut_off) = (custody_sim(1), Sim::new(pinned_cut_world(), 1));
        for _ in 0..600 {
            ideal.step();
            cut_off.step();
        }
        let (a, b) = (ideal.evaluation(), cut_off.evaluation());
        assert!(a.mesh_contact.unwrap() > 0.98 && a.picture_age.heartbeat.p95_s.unwrap() <= 1.0);
        let m = b.mesh_contact.unwrap();
        assert!((0.80..0.90).contains(&m), "{m}");
        assert!(b.picture_age.heartbeat.max_s.unwrap() >= 30.0);
        // Exactly: of 3,600 drone-ticks, the ideal world loses the 39 before the first heartbeats
        // land (drone i's at tick 11 − i), and the cut world those 39 and the 520 while drones 5 and
        // 6 are silent, from ticks 246 and 245 until the station hears them at 506 and 505. Their
        // last reports before the cut, sent at 195 and 194, are 310 ticks old at 505 and 504, and
        // each of the two takes every age from 1 to 310 once. Every other sample is at most 10
        // ticks old, so the 5 % above the 95th percentile's rank (180 of 3,600) are the pair's ages
        // above a, 2·(310 − a) ≤ 180: a = 220 ticks, 22 s.
        assert_eq!(a.mesh_contact, Some(3561.0 / 3600.0));
        assert_eq!(b.mesh_contact, Some(3041.0 / 3600.0));
        let h = &b.picture_age.heartbeat;
        assert_eq!(
            (h.samples, h.p95_s, h.max_s),
            (3600, Some(22.0), Some(31.0))
        );
        let h = &a.picture_age.heartbeat;
        assert_eq!((h.samples, h.p95_s, h.max_s), (3600, Some(1.0), Some(1.0)));
        // In the ideal world drone i's ages are 1 … 10 − i before its first heartbeat lands (the
        // tick itself), then cycle 1 … 10 over its other 590 + i ticks: a sum of
        // 3,245 + i(i + 1)/2 + (10 − i)(11 − i)/2, and 19,681 ticks over the six: 19,681 tenths of
        // a second over 3,600 samples.
        assert_eq!(h.mean_s, Some(19681.0 / 36000.0));
        // At a 2.5 s contact rule (25 ticks) drones 6 and 5 fall silent at 220 and 221, 25 ticks
        // earlier each, and are heard again as before.
        let mut short = Sim::new(
            radio_world(|b| {
                b.scenario.link_cuts = vec![cut(vec![5, 6], 20.0, 50.0)];
                b.scenario.radio.contact_s = 2.5;
            }),
            1,
        );
        for _ in 0..600 {
            short.step();
        }
        assert_eq!(short.evaluation().mesh_contact, Some(2991.0 / 3600.0));
        // Before a tick there is no contact to report, and no age.
        let e = Sim::new(pinned_cut_world(), 1).evaluation();
        assert_eq!((e.mesh_contact, e.picture_age.heartbeat.samples), (None, 0));
    }

    #[test]
    fn a_third_of_the_fleet_never_heard_puts_the_heartbeat_p95_past_the_cap_and_counts_it() {
        // Drones 2 and 6 are cut off from the start to 100 s: the station never hears them over
        // ticks 1–1000, so their heartbeat ages are the tick itself, at or past the 600-tick cap on
        // ticks 600–1000: 2 × 401 = 802 of 6,000 samples, more than 5 %. The other four lose only
        // the start-up ticks before their first heartbeats land, 9 + 7 + 6 + 5 = 27.
        let mut s = Sim::new(
            radio_world(|b| b.scenario.link_cuts = vec![cut(vec![2, 6], 0.0, 100.0)]),
            1,
        );
        for _ in 0..1000 {
            s.step();
        }
        let e = s.evaluation();
        let h = &e.picture_age.heartbeat;
        assert_eq!(
            (h.samples, h.past_cap, h.p95_s, h.max_s),
            (6000, 802, None, Some(100.0))
        );
        assert_eq!(e.mesh_contact, Some(3973.0 / 6000.0));
    }

    #[test]
    fn contact_ages_and_custody_bins_survive_a_restore_inside_the_cut() {
        // The snapshot is taken at tick 350, inside the cut and mid-bin, with drones 5 and 6 silent.
        let mut direct = Sim::new(pinned_cut_world(), 1);
        for _ in 0..350 {
            direct.step();
        }
        let mut resumed = Sim::new(pinned_cut_world(), 1);
        resumed.load_snapshot(&direct.snapshot()).unwrap();
        assert_eq!(resumed.evaluation(), direct.evaluation());
        for _ in 0..300 {
            direct.step();
            resumed.step();
        }
        let (d, r) = (direct.evaluation(), resumed.evaluation());
        assert_eq!(
            (&r.mesh_contact, &r.picture_age, &r.custody_by_10s),
            (&d.mesh_contact, &d.picture_age, &d.custody_by_10s)
        );
        assert_eq!(d.custody_by_10s.len(), 7);
        assert!(d.picture_age.track.samples > 0);
    }

    #[test]
    fn fleet_contact_reads_each_drone_by_the_stations_rule_and_never_wraps() {
        let entry = |reported_tick| FleetEntry {
            pos: Vec3::ZERO,
            vel: Vec3::ZERO,
            reported_tick,
            activity: Activity::Idle,
            held: None,
            heard_station: None,
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        };
        // At tick 100 with a 50-tick rule: drone 1 reported 50 ticks ago (heard, at the edge), drone
        // 2 51 ago (silent), drone 3 never (not heard, as old as the run), and drone 4 at tick 120,
        // as only a crafted snapshot could hold it: age 0, not a wrapped subtraction.
        let fleet = BTreeMap::from([(1, entry(50)), (2, entry(49)), (4, entry(120))]);
        let got: Vec<(NodeId, bool, u64)> = fleet_contact(&fleet, 4, 100, 50)
            .map(|c| (c.id, c.heard, c.age))
            .collect();
        assert_eq!(
            got,
            [(1, true, 50), (2, false, 51), (3, false, 100), (4, true, 0)]
        );
        // The engine's own reading at a tick is the same function over its fleet and contact rule.
        let mut s = Sim::new(pinned_cut_world(), 1);
        for _ in 0..300 {
            s.step();
        }
        let silent: Vec<NodeId> = s
            .station_contact()
            .filter(|c| !c.heard)
            .map(|c| c.id)
            .collect();
        assert_eq!(silent, [5, 6]);
    }

    #[test]
    fn the_radio_channel_refreshes_from_the_antennas_after_step_2_with_the_mast_as_it_stands() {
        // At a 1 s refresh the stagger is 10: pair (0, 1), the cache's first, is refreshed at
        // multiples of 10, and pair (0, 2) a tick before. The mast rises to 90 m at tick 610 (not a
        // multiple of 20), whose refresh of (0, 1) must already use it, while (0, 2) keeps what it
        // measured at tick 609.
        let world = radio_world(|b| {
            b.scenario.mast = Some(MastSpec {
                height_m: 90.0,
                up_at_s: 61.0,
            })
        });
        let mut s = Sim::new(world, 1);
        for _ in 0..609 {
            s.step();
        }
        let before = links::bench_nodes(&s);
        s.step();
        let (b, cache, now) = (
            s.bundle(),
            s.radio().unwrap().links(),
            links::bench_nodes(&s),
        );
        let ground = b.terrain.height_at(b.scenario.ground_station);
        assert_eq!((before[0].u, now[0].u), (ground + 2.0, ground + 90.0));
        let loss = |pos: &[Vec3], j| links::pair_loss(&b.terrain, pos, 0, j, &b.scenario.radio);
        assert_eq!(
            (cache.loss_db(0, 1), cache.loss_db(0, 2)),
            (loss(&now, 1), loss(&before, 2))
        );
        assert!(
            loss(&now, 2) != loss(&before, 2) && loss(&now, 1) != loss(&before, 1),
            "the mast changes the losses"
        );
    }

    #[test]
    fn the_stagger_follows_refresh_s() {
        // At a 2 s refresh the stagger is 20, so pair (0, 1) is refreshed at ticks 600 and 620, and
        // at 610 still holds tick 600's loss, though the mast rose and the drones moved.
        let world = radio_world(|b| {
            b.scenario.radio.refresh_s = 2.0;
            b.scenario.mast = Some(MastSpec {
                height_m: 90.0,
                up_at_s: 61.0,
            });
        });
        let mut s = Sim::new(world, 1);
        for _ in 0..600 {
            s.step();
        }
        let at_600 = links::bench_nodes(&s);
        for _ in 600..610 {
            s.step();
        }
        let (b, cache, now) = (
            s.bundle(),
            s.radio().unwrap().links(),
            links::bench_nodes(&s),
        );
        let loss = |pos: &[Vec3], j| links::pair_loss(&b.terrain, pos, 0, j, &b.scenario.radio);
        assert_ne!(loss(&now, 1), loss(&at_600, 1));
        assert_eq!(cache.loss_db(0, 1), loss(&at_600, 1));
    }

    #[test]
    fn the_channel_draws_on_the_worlds_seed() {
        // A 60 dB ramp makes most Crossing hops lossy once the drones spread. Each step's delivery
        // must be the one a copy of the channel makes with the world's seed, and not another's: a
        // constant seed would give every run one loss pattern.
        let mut s = Sim::new(radio_world(|b| b.scenario.radio.ramp_db = 60.0), 5);
        for _ in 0..600 {
            s.step();
        }
        let mut other_differs = false;
        for _ in 0..50 {
            let before = s.state.channel.clone();
            s.step();
            let (b, pos) = (s.bundle(), links::bench_nodes(&s));
            let cuts = b.scenario.active_cuts(s.tick(), pos.len());
            let stats = |seed: u64| {
                let mut c = before.clone();
                let air = Air {
                    seed,
                    tick: s.tick(),
                    pos: &pos,
                    terrain: &b.terrain,
                    radio: &b.scenario.radio,
                    stagger: TrackingParams::ticks(b.scenario.radio.refresh_s, DT),
                    cuts: &cuts,
                    ni_dbm: &[],
                };
                c.deliver(&air, &mut vec![Vec::new(); pos.len()]);
                c.radio().unwrap().stats().clone()
            };
            let mut got = s.radio().unwrap().stats().clone();
            // The full step also sends the next tick's messages after delivery. Compare all
            // receiver outcomes here while keeping sent counts at the delivery-only boundary.
            let sent = stats(s.seed());
            let (a, b) = (&mut *got.by_class, &*sent.by_class);
            for (actual, expected) in [
                (&mut a.intent, &b.intent),
                (&mut a.coordination, &b.coordination),
                (&mut a.reports, &b.reports),
                (&mut a.heartbeat, &b.heartbeat),
                (&mut a.coverage, &b.coverage),
            ] {
                actual.sent = expected.sent;
            }
            assert_eq!(stats(s.seed()), got, "tick {}", s.tick());
            other_differs |= stats(s.seed() + 1) != got;
        }
        assert!(other_differs, "another seed draws other losses");
        assert!(s.radio().unwrap().stats().lost_to_error > 0);
    }

    #[test]
    fn a_snapshot_from_the_other_channel_or_with_a_cache_that_does_not_fit_is_refused() {
        // The arms share the scenario's name and sizes, so only the channel tells them apart.
        let (mut radio, mut ideal) = (Sim::new(cut_world(), 4), custody_sim(4));
        for _ in 0..30 {
            radio.step();
            ideal.step();
        }
        let err = Sim::new(cut_world(), 4)
            .load_snapshot(&ideal.snapshot())
            .unwrap_err()
            .to_string();
        assert!(
            err.contains("snapshot is for another channel: ideal, not radio"),
            "{err}"
        );
        let err = custody_sim(4)
            .load_snapshot(&radio.snapshot())
            .unwrap_err()
            .to_string();
        assert!(
            err.contains("snapshot is for another channel: radio, not ideal"),
            "{err}"
        );
        // A link cache over one node too few.
        let (b, mut pos) = (radio.bundle(), Vec::new());
        links::fill_positions(
            &mut pos,
            &b.scenario,
            &b.terrain,
            30,
            radio.drones().iter().skip(1).map(|d| d.kin.pos),
        );
        let mut state = radio.state.clone();
        state.channel = ChannelModel::Radio(RadioChannel::new(LinkCache::new(
            &pos,
            &b.terrain,
            &b.scenario.radio,
            &[],
        )));
        let sc = &b.scenario;
        let bytes = postcard::to_allocvec(&SnapshotRef {
            format: SNAPSHOT_FORMAT,
            scenario: &sc.name,
            drones: sc.fleet.count(),
            vehicles: sc.vehicles.count,
            coverage: &[],
            state: &state,
        })
        .unwrap();
        let err = Sim::new(cut_world(), 4)
            .load_snapshot(&bytes)
            .unwrap_err()
            .to_string();
        assert!(
            err.contains("corrupt state: the link cache does not fit the fleet"),
            "{err}"
        );
    }

    /// `direct`, saved now and restored into a fresh run: the restored state is the saved one field for field (a field left
    /// out of the snapshot is not, and the digest alone would not show it, being made of the same saved fields), and the
    /// two runs keep one digest for `ticks` more.
    pub(super) fn assert_resumes(direct: &mut Sim, b: &Arc<ScenarioBundle>, seed: u64, ticks: u64) {
        let mut resumed = Sim::new(Arc::clone(b), seed);
        resumed.load_snapshot(&direct.snapshot()).unwrap();
        assert!(
            resumed.state == direct.state,
            "the state restored at tick {} is not the one saved",
            direct.tick()
        );
        for _ in 0..ticks {
            direct.step();
            resumed.step();
            assert_eq!(direct.digest(), resumed.digest(), "tick {}", direct.tick());
        }
    }

    /// Whether a drone is the team's relay now (M2 spec §7.4).
    fn has_relay(s: &Sim) -> bool {
        let t = s.tick();
        s.drones()
            .iter()
            .any(|d| d.brain.custody().is_some_and(|c| c.relay(t)))
    }

    /// Stranded, restored with a drone climbed and the team's relay (M2 spec §7.4): the snapshot carries the climb, the
    /// station's helpers and the tick the station's heartbeat last named the relay. Left out of the snapshot, that tick
    /// is forgotten on restore: the drone is no relay until the next heartbeat names it, flies on, and the digests part.
    #[test]
    fn stranded_resumes_identically_with_a_drone_climbed() {
        let b = committed("stranded");
        let mut direct = Sim::new(Arc::clone(&b), 1);
        while !has_relay(&direct) {
            direct.step();
            assert!(
                direct.tick() < 3000,
                "a drone climbs and the station names it"
            );
        }
        // The station's heartbeat lands on ticks ending in 1. Saved on one ending in 3, the restored relay stands on the
        // saved naming alone for the next 8 ticks.
        while direct.tick() % 10 != 3 {
            direct.step();
        }
        assert!(
            has_relay(&direct),
            "still the relay at tick {}",
            direct.tick()
        );
        assert!(direct.drones().iter().any(|d| d.brain.climb().is_some()));
        assert_resumes(&mut direct, &b, 1, 300);
    }

    /// Stranded, restored from the two states before the relay: the tick a drone climbs, and the stretch in which the
    /// climbing drone hears the station's heartbeats while they list neither it nor a teammate it hears (§7.4's one-way
    /// band: the snapshot carries since when). The station names it within the ticks compared.
    #[test]
    fn stranded_resumes_identically_from_a_climb_the_station_does_not_yet_hear() {
        let b = committed("stranded");
        let mut direct = Sim::new(Arc::clone(&b), 1);
        let climber = |s: &Sim, unheard: bool| {
            s.drones().iter().any(|d| {
                d.brain.custody().is_some_and(|c| {
                    c.climb().is_some() && (!unheard || c.unheard_since().is_some())
                })
            })
        };
        while !climber(&direct, false) {
            direct.step();
            assert!(direct.tick() < 3000, "a drone climbs");
        }
        assert!(!has_relay(&direct) && !climber(&direct, true));
        assert_resumes(&mut direct, &b, 1, 50);
        let mut direct = Sim::new(Arc::clone(&b), 1);
        while !climber(&direct, true) {
            direct.step();
            assert!(
                direct.tick() < 3000,
                "the climber hears the station before the station hears its side"
            );
        }
        assert!(!has_relay(&direct));
        assert_resumes(&mut direct, &b, 1, 300);
        assert!(has_relay(&direct), "not vacuous: named within the 30 s");
    }

    /// Stranded with the station cut off from every drone from 60 s to 75 s, restored 5 s into the cut: the relay stands
    /// on a naming 5 s old, lapses when it is 10 s old (§7.4), and is the relay again once the station names it after the
    /// cut. The snapshot carries the naming's tick, so the restored relay lapses on the same tick.
    #[test]
    fn stranded_resumes_identically_inside_the_relays_10_s_lapse() {
        let mut b = (*committed("stranded")).clone();
        b.scenario.link_cuts = vec![cut(vec![GROUND_STATION], 60.0, 75.0)];
        b.validate().unwrap();
        let b = Arc::new(b);
        let mut direct = Sim::new(Arc::clone(&b), 1);
        while direct.tick() < 650 {
            direct.step();
        }
        assert!(has_relay(&direct), "the relay, named before the cut");
        let mut resumed = Sim::new(Arc::clone(&b), 1);
        resumed.load_snapshot(&direct.snapshot()).unwrap();
        assert!(resumed.state == direct.state);
        let mut lapsed = None;
        for _ in 0..300 {
            direct.step();
            resumed.step();
            assert_eq!(direct.digest(), resumed.digest(), "tick {}", direct.tick());
            if lapsed.is_none() && !has_relay(&direct) {
                lapsed = Some(direct.tick());
            }
        }
        // Named last by the station's heartbeat of tick 590, the last before the cut, it lapses 10.1 s after it.
        assert_eq!(
            lapsed,
            Some(691),
            "not vacuous: the relay lapses in the cut"
        );
        assert!(has_relay(&direct), "and is the relay again after it");
    }

    /// Radio Crossing with drones 5 and 6 cut off from 20 s to 80 s and the climb on (§7.4): one of the pair climbs, the
    /// cut ends, and the station hears the climber again.
    fn cut_pair_with_climb(seed: u64) -> Sim {
        let mut b = radio_crossing_bundle(vec![cut(vec![5, 6], 20.0, 80.0)]);
        b.scenario.custody.helpers = Helpers::Climb;
        Sim::new(Arc::new(b), seed)
    }

    /// A release in flight, start to end (§7.3): the station lists the climber once the cut has ended, its members are
    /// back for 10 s and its checks have passed on six turns in a row (the first at tick 900, the sixth at 1,400), the
    /// drone starts down, and it is a helper, on its way down, until the station hears it level. On
    /// seed 1 that is at its search height. On seed 78 it wins a slot on the tick its descent begins and holds the
    /// height it had, 148 m above the height it climbed from: read by height it would have been on its way down for the
    /// rest of the run.
    #[test]
    fn a_released_climber_is_on_its_way_down_until_it_levels_off_at_its_search_height_or_above_it()
    {
        for (seed, level_agl) in [(1, 250.0), (78, 398.4)] {
            let mut s = cut_pair_with_climb(seed);
            let releases = |s: &Sim| s.state.station.releases().clone();
            while releases(&s).released().is_empty() {
                s.step();
                assert!(s.tick() < 1700, "seed {seed}: a climber is released");
            }
            assert_eq!(s.tick(), 1400, "seed {seed}: at its sixth passing turn");
            let id = releases(&s).released()[0];
            let pre_climb_agl = releases(&s).helpers()[&id].pre_climb_agl;
            let down = loop {
                s.step();
                assert!(s.tick() < 1700, "seed {seed}: it starts down");
                if let Some(d) = releases(&s).helpers().get(&id).and_then(|h| h.down) {
                    break d;
                }
            };
            let kin = |s: &Sim| s.drone(id).unwrap().kin;
            let agl = |s: &Sim| kin(s).pos.u - s.bundle.terrain.height_at(kin(s).pos.horiz());
            assert!(s.drone(id).unwrap().brain.climb().is_none(), "seed {seed}");
            assert!(releases(&s).released().is_empty(), "seed {seed}");
            assert!(agl(&s) > 390.0, "seed {seed}: still near the top");
            while releases(&s).helpers().contains_key(&id) {
                s.step();
                assert!(
                    s.tick() < down.by,
                    "seed {seed}: heard level before its time was up"
                );
            }
            let (agl, sink) = (agl(&s), -kin(&s).vel.u);
            assert!(
                sink < 1.0 && (agl - level_agl).abs() < 2.5,
                "seed {seed}: level at {agl:.1} m, sinking {sink:.2} m/s"
            );
            assert!(
                (agl > pre_climb_agl + 100.0) == (seed == 78),
                "seed {seed}: {agl:.1} m against {pre_climb_agl:.1} m before the climb"
            );
            // What holds it up is a slot: the drone that levels off high is a custodian, and the other searches.
            let brain = s.drone(id).unwrap().brain.custody().unwrap();
            assert_eq!(
                matches!(brain.duty(), Duty::Custody { .. }),
                seed == 78,
                "seed {seed}: {:?}",
                brain.duty()
            );
            assert!(releases(&s).helpers().is_empty(), "seed {seed}");
        }
    }

    /// The same release, restored at the tick the station hears the drone start down: the snapshot carries the helper's
    /// descent, its first heartbeat without the flag and the tick by which it counts as down. Left out, the restored
    /// station holds a helper with no descent, never counts it as down, and the states differ from the first tick.
    #[test]
    fn a_cut_pair_resumes_identically_with_a_released_climber_on_its_way_down() {
        let mut direct = cut_pair_with_climb(1);
        let coming_down = |s: &Sim| {
            let helpers = s.state.station.releases().helpers();
            helpers.values().any(|h| h.down.is_some())
        };
        while !coming_down(&direct) {
            direct.step();
            assert!(direct.tick() < 1700, "a released climber starts down");
        }
        let b = Arc::clone(&direct.bundle);
        assert_resumes(&mut direct, &b, 1, 450);
        assert!(
            direct.state.station.releases().helpers().is_empty(),
            "not vacuous: it levels off within the ticks compared"
        );
    }

    /// The same world, restored while the station is counting a helper's passing turns (§7.3: six in a row before it is
    /// listed): the snapshot carries the count. Left out, the restored station starts the count again and lists the
    /// climber three turns late.
    #[test]
    fn a_cut_pair_resumes_identically_while_a_helpers_passing_turns_are_counted() {
        let mut direct = cut_pair_with_climb(1);
        let counted = |s: &Sim| {
            let helpers = s.state.station.releases().helpers();
            helpers.values().map(|h| h.passes).max().unwrap_or(0)
        };
        while counted(&direct) < 3 {
            direct.step();
            assert!(direct.tick() < 1700, "a climber passes three turns");
        }
        assert!(direct.state.station.releases().released().is_empty());
        let b = Arc::clone(&direct.bundle);
        assert_resumes(&mut direct, &b, 1, 350);
        assert!(
            direct
                .state
                .station
                .releases()
                .helpers()
                .values()
                .any(|h| h.down.is_some()),
            "not vacuous: listed at its sixth turn and on its way down within the ticks compared"
        );
    }

    /// The parity case that reaches a release (`tools/parity/cases.txt`, `stranded-default-altitudes`): Stranded at the
    /// fleet's default altitudes, where the station does release climbers. `run-wasm.mjs` resumes every case from a
    /// snapshot at half its ticks, and this case is there for that resume to fall while a released climber is on its way
    /// down: the listing, the plan and the descent's start before it, the levelling-off after. As built: drone 4 is listed
    /// at tick 4,300, hears the plan and starts down at 4,301, is at 320 m and sinking at the resume, tick 4,500, and is
    /// counted down at 4,527. If the engine moves the run off that, the case no longer compares native and WASM on a
    /// release, and this test says so: choose a seed again from
    /// `docs/perf/m2c/check-reconnect-default-altitudes.json`.
    #[test]
    fn the_default_altitudes_parity_case_resumes_with_a_released_climber_on_its_way_down() {
        use crate::channel::{Outcome, PayloadKind};
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let cases = std::fs::read_to_string(root.join("tools/parity/cases.txt")).unwrap();
        let case: Vec<&str> = cases
            .lines()
            .find(|l| l.starts_with("stranded-default-altitudes "))
            .expect("the case is listed")
            .split_whitespace()
            .collect();
        let (seed, ticks): (u64, u64) = (case[2].parse().unwrap(), case[3].parse().unwrap());
        let b = bundle_at(case[1]);
        assert_eq!(ticks, b.duration_ticks());
        let inputs: Vec<ScheduledInput> =
            serde_json::from_str(&std::fs::read_to_string(root.join(case[4])).unwrap()).unwrap();
        let mut s = scheduled(&b, seed, &inputs);
        s.set_delivery_log(true);
        let releases = |s: &Sim| s.state.station.releases().clone();
        // Before the resume: the station lists a climber, the climber hears the plan, and it starts down.
        let (mut listed, mut heard, mut down) = (None, None, None);
        while s.tick() < ticks / 2 {
            s.step();
            let t = s.tick();
            listed = listed.or(releases(&s).released().first().map(|&id| (t, id)));
            let Some((_, id)) = listed else { continue };
            let plan = |d: &crate::channel::Delivery| {
                d.kind == PayloadKind::RelayPlan && d.to == id && d.outcome == Outcome::Delivered
            };
            heard = heard.or(s.deliveries().iter().any(plan).then_some(t));
            down = down.or(s.drone(id).unwrap().brain.climb().is_none().then_some(t));
        }
        let (listed, id) = listed.expect("a climber is listed before the resume");
        let (heard, down) = (
            heard.expect("it hears the plan"),
            down.expect("it starts down"),
        );
        assert!(listed < heard && heard <= down && down < ticks / 2);
        // At the resume: no longer listed, a helper still, its descent noted and not over, and the drone sinking.
        assert!(releases(&s).released().is_empty());
        let descent = releases(&s).helpers()[&id].down.expect("on its way down");
        assert!(descent.from > down && s.tick() < descent.by);
        assert!(s.drone(id).unwrap().kin.vel.u < -1.0, "still sinking");
        // Restored from there, as the WASM runner does, the run goes on tick for tick through the levelling-off.
        assert_resumes(&mut s, &b, seed, 100);
        assert!(
            !releases(&s).helpers().contains_key(&id),
            "counted down within 10 s of the resume"
        );
        assert!(s.drone(id).unwrap().kin.vel.u > -1.0, "level");
    }

    /// The parity case that resumes inside an open duplicate (`tools/parity/cases.txt`, `crossing-open-duplicate`):
    /// Crossing with its parity inputs on seed 2509, whose resume, at half its ticks, falls 9 ticks into a duplicate
    /// that lasts 13. The snapshot there carries what the identity slice added (v0.3.2): every claim with its
    /// position, as its claimant made it, the open episode's length, and the claims the evaluator keeps to set later
    /// readings against. Left out, the restored count would begin the episode again at the resume and end it 4 ticks
    /// long, where it is the longest the run has had.
    ///
    /// Thirteen ticks is as long as a duplicate open at the resume gets in Crossing at the constants the code has:
    /// of its first 3,000 seeds, 33 have one open there, and this is one of the two longest. The duplicate over 30 s
    /// that this case stood on while the claimant's error was 20 m (seed 215, 77 s between two vehicles 27 m apart,
    /// whose names were crossed between two drones) is not in that run at 10 m. Here two vehicles stand a metre apart
    /// at a road node inside the parity inputs' watch area, where each has two slots, and four drones hold them. The
    /// count sets an estimate against the nearest vehicle, the lower id where two stand at one point, so all four are
    /// one vehicle's custodians, two to a slot index. (The other seed that long, 1136, is two vehicles passing 23 m
    /// apart; seed 2052 resumes 3 ticks into a plain trade of 10, a drone outbid and not yet at its next round, which
    /// is no longer than an earlier one in its run.) If the constants or the engine move the run off it, this test
    /// says so: choose a seed again whose half falls inside a duplicate.
    #[test]
    fn the_open_duplicate_parity_case_resumes_inside_a_duplicate_with_its_claims_positions() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let cases = std::fs::read_to_string(root.join("tools/parity/cases.txt")).unwrap();
        let case: Vec<&str> = cases
            .lines()
            .find(|l| l.starts_with("crossing-open-duplicate "))
            .expect("the case is listed")
            .split_whitespace()
            .collect();
        let (seed, ticks): (u64, u64) = (case[2].parse().unwrap(), case[3].parse().unwrap());
        let b = bundle_at(case[1]);
        assert_eq!(ticks, b.duration_ticks());
        let inputs: Vec<ScheduledInput> =
            serde_json::from_str(&std::fs::read_to_string(root.join(case[4])).unwrap()).unwrap();
        let mut s = scheduled(&b, seed, &inputs);
        // Each vehicle's custodians at the end of the latest tick, by the evaluator's definition: (slot index, drone).
        let custodians = |s: &Sim| -> Vec<Vec<(u8, NodeId)>> {
            let truth: Vec<Vec2> = (s.vehicles().iter())
                .map(|v| vehicles::pose(v, &b.roads, &b.terrain).0.horiz())
                .collect();
            let mut by = vec![Vec::new(); truth.len()];
            for d in s.drones() {
                let brain = d.brain.custody().expect("Crossing flies the custody brain");
                let Some(held) = on_duty(brain).filter(|h| !h.handover) else {
                    continue;
                };
                let gap = |k: usize| (truth[k] - held.pos).norm();
                let nearest = (0..truth.len())
                    .min_by(|&a, &c| gap(a).total_cmp(&gap(c)))
                    .unwrap();
                if gap(nearest) <= 50.0 {
                    by[nearest].push((held.slot.index, d.id));
                }
            }
            by
        };
        // The two custodians of the first vehicle with two on one slot index, if any.
        let duplicate = |s: &Sim| {
            custodians(s).iter().enumerate().find_map(|(v, c)| {
                let (i, j) = (0..c.len())
                    .flat_map(|i| (0..i).map(move |j| (j, i)))
                    .find(|&(j, i)| c[i].0 == c[j].0)?;
                Some((v, c[i].1, c[j].1))
            })
        };
        // To the resume, counting how long the duplicate open there has been open.
        let mut open = 0u64;
        while s.tick() < ticks / 2 {
            s.step();
            open = if duplicate(&s).is_some() { open + 1 } else { 0 };
        }
        // The premise: a vehicle is duplicated at the resume, and has been for some ticks, so the episode's length so
        // far is state that only the snapshot can carry.
        let (vehicle, one, other) = duplicate(&s).expect("a vehicle is duplicated at the resume");
        assert!(open > 1, "open for {open} ticks at the resume");
        let before = s.evaluation().identity.duplicate_custody;
        // The snapshot's claims carry their positions: each of the two custodians holds the other's claim as that drone
        // made it, on the vehicle and on the slot index they share.
        let claim_of = |s: &Sim, reader: NodeId, holder: NodeId| {
            let brain = s.drone(reader).unwrap().brain.custody().unwrap();
            (brain.claims().get(holder).and_then(|c| c.on))
                .expect("the other custodian's claim, on a slot")
        };
        let truth = vehicles::pose(&s.vehicles()[vehicle], &b.roads, &b.terrain)
            .0
            .horiz();
        let (a, c) = (claim_of(&s, one, other), claim_of(&s, other, one));
        assert!((a.pos - truth).norm() < 50.0 && (c.pos - truth).norm() < 50.0);
        assert_eq!(a.slot.index, c.slot.index);
        // Restored from there, as the WASM runner does, the run goes on tick for tick to the duplicate's end and
        // 10 s past it, and the restored count has the whole episode.
        let mut resumed = Sim::new(Arc::clone(&b), seed);
        resumed.load_snapshot(&s.snapshot()).unwrap();
        assert!(
            resumed.state == s.state,
            "the state restored is the one saved"
        );
        let (mut length, mut after) = (open, 0);
        while after < 100 {
            s.step();
            resumed.step();
            assert_eq!(s.digest(), resumed.digest(), "tick {}", s.tick());
            if after == 0 && duplicate(&s).is_some_and(|d| d.0 == vehicle) {
                length += 1;
            } else {
                after += 1;
            }
        }
        // The duplicate went on past the resume, and the restored count has it whole: it is the longest of the run so
        // far, which it is only by its ticks on both sides of the resume.
        assert!(
            length > open,
            "{length} ticks, {open} of them before the resume"
        );
        let after = resumed.evaluation().identity.duplicate_custody;
        assert_eq!(after, s.evaluation().identity.duplicate_custody);
        assert_eq!((after.longest_s * 10.0).round() as u64, length);
        assert!(((before.longest_s * 10.0).round() as u64) < length);
    }

    /// The relay gives up a slot in flight (§7.4). Drone 5 holds a slot when it is cut off, and climbs holding it. The
    /// team on the other side hands the slot on meanwhile, and when the cut ends drone 5's bid takes it back from drone
    /// 3. A second later the station names drone 5: the relay's claim stands at a zero bid, drone 3's bid takes the slot,
    /// and drone 5 holds none, still climbed and still the relay.
    #[test]
    fn a_relay_holding_a_slot_gives_it_up_to_a_teammates_bid_in_flight() {
        let mut s = cut_pair_with_climb(1);
        let slot_of = |s: &Sim, id: NodeId| s.drone(id).unwrap().brain.custody().unwrap().slot();
        let climbed = |s: &Sim, id: NodeId| s.drone(id).unwrap().brain.climb().is_some();
        let is_relay = |s: &Sim, id: NodeId| {
            s.drone(id)
                .unwrap()
                .brain
                .custody()
                .unwrap()
                .relay(s.tick())
        };
        let holders = |s: &Sim, slot| -> Vec<NodeId> {
            s.drones()
                .iter()
                .filter(|d| d.brain.custody().is_some_and(|c| c.slot() == Some(slot)))
                .map(|d| d.id)
                .collect()
        };
        let (relay, slot) = loop {
            s.step();
            assert!(
                s.tick() < 1000,
                "a climbed drone that holds a slot is named"
            );
            let t = s.tick();
            let found = s.drones().iter().find_map(|d| {
                let c = d.brain.custody()?;
                c.relay(t).then_some((d.id, c.slot()?))
            });
            if let Some(found) = found {
                break found;
            }
        };
        assert_eq!(
            holders(&s, slot),
            vec![relay],
            "the slot is the relay's alone when the station names it"
        );
        let mut taker = None;
        while slot_of(&s, relay).is_some() {
            s.step();
            assert!(
                is_relay(&s, relay) && climbed(&s, relay),
                "tick {}: the relay still holds the slot when it is released",
                s.tick()
            );
            taker = taker.or(holders(&s, slot).into_iter().find(|&id| id != relay));
        }
        let taker = taker.expect("a teammate took the slot before the relay let go of it");
        assert_eq!(holders(&s, slot), vec![taker]);
        assert!(!climbed(&s, taker));
    }

    #[test]
    fn a_custody_world_resumes_identically_from_a_snapshot() {
        let mut a = custody_sim(6);
        for _ in 0..900 {
            a.step();
        }
        let snap = a.snapshot();
        let rest_a = digests(&mut a, 600);
        let mut b = custody_sim(6);
        b.load_snapshot(&snap).unwrap();
        assert_eq!(digests(&mut b, 600), rest_a);
    }

    #[test]
    fn the_drone_query_carries_the_decision_record() {
        let mut s = custody_sim(1);
        for _ in 0..600 {
            s.step();
        }
        let custodian = s
            .drones()
            .iter()
            .find(|d| d.record.slot.is_some())
            .expect("someone holds a slot after a minute")
            .id;
        let json = serde_json::to_value(s.drone_info(custodian).unwrap()).unwrap();
        // The tick it was asked at: the view draws a query only at the tick it answers for.
        assert_eq!(json["tick"], 600);
        let record = &json["record"];
        assert!(matches!(
            record["activity"].as_str(),
            Some("Custody" | "Handover")
        ));
        assert!(record["slot"]["track"]["origin"].is_u64());
        let alternatives = record["alternatives"].as_array().unwrap();
        assert!((1..=3).contains(&alternatives.len()));
        // The chosen option is the held slot.
        let chosen = record["chosen"]
            .as_u64()
            .expect("a custodian has a chosen option");
        let hold = &alternatives[chosen as usize]["Hold"];
        assert_eq!(hold["slot"], record["slot"]);
        for key in ["priority", "visibility", "travel", "continuity", "score"] {
            assert!(hold[key].is_f64(), "{key} in {hold}");
        }
        assert!(!record["claims"].as_array().unwrap().is_empty());
        assert!(record["nis"].is_f64());
        assert!(record["last_change_tick"].as_u64().unwrap() > 0);
        // A searcher explains its cell choice with the search breakdown.
        let searcher = s
            .drones()
            .iter()
            .find(|d| d.record.activity == skein_model::view::Activity::Search)
            .expect("someone searches")
            .id;
        let json = serde_json::to_value(s.drone_info(searcher).unwrap()).unwrap();
        let alternatives = json["record"]["alternatives"].as_array().unwrap();
        let search = alternatives
            .iter()
            .find_map(|a| a.get("Search"))
            .expect("a searcher's alternatives include a Search entry");
        for key in ["priority", "travel_cost", "penalty", "score"] {
            assert!(search[key].is_f64(), "{key} in {search}");
        }
    }

    #[test]
    fn custody_transfers_are_counted_when_a_slot_changes_hands() {
        // With one drone, no slot ever changes hands: nothing else can bid for the slots this
        // drone holds, so `custody_transfers` stays 0 over a run of a few thousand ticks.
        let mut lone = crate::testworld::crossing_bundle();
        lone.scenario.fleet.one_mut().unwrap().count = 1;
        let mut solo = Sim::new(Arc::new(lone), 1);
        let mut held = 0;
        for _ in 0..3000 {
            solo.step();
            held += usize::from(solo.drones()[0].record.slot.is_some());
        }
        // The lone drone does hold a slot, so the zero below is not vacuous.
        assert!(held > 0, "the lone drone never held a slot");
        assert_eq!(solo.metrics().custody_transfers, 0);

        // In the crossing world's full fleet, custody does change hands over the same run.
        let mut s = custody_sim(1);
        for _ in 0..3000 {
            s.step();
        }
        assert!(
            s.metrics().custody_transfers > 0,
            "custody changes hands in the crossing world"
        );
    }

    #[test]
    fn rejects_foreign_or_corrupt_snapshots() {
        let mut s = sim(1);
        assert!(matches!(
            s.load_snapshot(&[1, 2, 3]),
            Err(SimError::Snapshot(_))
        ));
        let mut other = (*s.bundle()).clone();
        other.scenario.fleet.one_mut().unwrap().count = 3;
        let foreign = Sim::new(Arc::new(other), 1).snapshot();
        let err = s.load_snapshot(&foreign).unwrap_err();
        assert!(err.to_string().contains("3 drones"), "{err}");
    }

    #[test]
    fn a_snapshot_carries_one_sequence_counter_per_node_or_is_refused() {
        let mut s = sim(1);
        s.apply(area(600.0, 600.0)).unwrap();
        for _ in 0..50 {
            s.step();
        }
        assert!(s.state.next_seq.iter().all(|&n| n > 0), "every node sent");
        let sc = &s.bundle().scenario;
        let nodes = sc.fleet.count() as usize + 1;
        let with_counters = |len: usize| {
            let mut state = s.state.clone();
            state.next_seq.resize(len, 7);
            postcard::to_allocvec(&SnapshotRef {
                format: SNAPSHOT_FORMAT,
                scenario: &sc.name,
                drones: sc.fleet.count(),
                vehicles: sc.vehicles.count,
                coverage: &[],
                state: &state,
            })
            .unwrap()
        };
        for len in [nodes - 1, nodes + 1] {
            let err = sim(1).load_snapshot(&with_counters(len)).unwrap_err();
            assert!(
                err.to_string()
                    .contains(&format!("{len} sequence counters for {nodes} nodes")),
                "{err}"
            );
        }
        let mut restored = sim(1);
        restored.load_snapshot(&with_counters(nodes)).unwrap();
        assert_eq!(restored.state.next_seq, s.state.next_seq);
    }

    #[test]
    fn a_snapshot_of_an_earlier_format_is_refused_by_its_format() {
        // Format 4 (M1c) had no coverage table: the state followed the header directly.
        #[derive(Serialize)]
        struct Format4<'a> {
            format: u32,
            scenario: &'a str,
            drones: u32,
            vehicles: u32,
            state: &'a SimState,
        }
        let mut s = custody_sim(6);
        for _ in 0..905 {
            s.step();
        }
        let sc = &s.bundle().scenario;
        let old = postcard::to_allocvec(&Format4 {
            format: 4,
            scenario: &sc.name,
            drones: sc.fleet.count(),
            vehicles: sc.vehicles.count,
            state: &s.state,
        })
        .unwrap();
        let err = custody_sim(6).load_snapshot(&old).unwrap_err().to_string();
        assert!(
            err.contains(&format!(
                "snapshot format 4 is not supported (expected {SNAPSHOT_FORMAT})"
            )),
            "{err}"
        );
        // Both pre-merge branches used format 8 for different state layouts. A snapshot labelled
        // with either previous format is refused before its body is decoded.
        let mut older = s.snapshot();
        assert_eq!(
            u32::from(older[0]),
            SNAPSHOT_FORMAT,
            "the format leads the snapshot, a one-byte postcard varint"
        );
        older[0] -= 1;
        let err = custody_sim(6)
            .load_snapshot(&older)
            .unwrap_err()
            .to_string();
        let want = format!(
            "snapshot format {} is not supported (expected {SNAPSHOT_FORMAT})",
            SNAPSHOT_FORMAT - 1
        );
        assert!(err.contains(&want), "{err}");
    }

    /// The churn counts that the timeline's events carry: every one but the transfers from a claim under another
    /// name, which the count reads from the takers' rounds and no event names. A replay of the events has none.
    fn of_the_events(c: &ChurnSummary) -> ChurnSummary {
        ChurnSummary {
            transfers_from_another_name: 0,
            ..c.clone()
        }
    }

    /// The timeline's events replayed into a fresh churn count, in the order they were emitted:
    /// every transfer (a custody event with a displaced holder), and every rename if `renames`.
    fn replay_churn(events: &[Event], renames: bool) -> Churn {
        let mut c = Churn::default();
        for e in events {
            match e.kind {
                EventKind::TrackRenamed { old, new, .. } if renames => c.rename(old, new),
                EventKind::Custody {
                    drone,
                    track,
                    from: Some(from),
                    ..
                } => c.transfer(e.tick, track, from, drone),
                _ => {}
            }
        }
        c
    }

    /// The vehicle-ticks held so far, which the churn summary's rate divides by.
    fn held_ticks(s: &Sim) -> u64 {
        s.state
            .evaluator
            .vehicles()
            .iter()
            .map(|v| v.held_ticks)
            .sum()
    }

    // Every run moved when claims came to be read by position (v0.3.2), and Valley Watch seed 13, which this stood on,
    // no longer flips and chains in its first 1,000 ticks. Found again by its premise once the identity gate had been
    // read (docs/specs/2026-11-24-identity-under-scarcity.md): a run that flips and chains, and whose counts a constant
    // key changes.
    #[test]
    fn churn_is_counted_from_every_transfer_keyed_by_the_operator_track_it_names() {
        // Valley Watch seed 91, 600 ticks: T8.0 changes hands at ticks 214, 403 (a flip) and 554 (a chain) among 16
        // transfers. A constant key counts rapid 15, flips 1 and chains 0 against 14, 2 and 1, so a key other than the
        // operator track each event names changes the counts. Replaying the evaluator's input (the drones' own
        // custody wins, every transfer among them, H-1), keyed as they name it and following its renames, must give
        // the evaluator's count exactly. Since custodians keep station (OD17a), no Crossing seed in 1–300 flips and
        // chains, even at full length.
        let mut s = Sim::new(committed("valley-watch"), 91);
        let mut events = Vec::new();
        for _ in 0..600 {
            s.step();
            events.extend(s.drain_unfiltered_events());
        }
        let held = held_ticks(&s);
        let c = s.evaluation().churn;
        assert_eq!(
            of_the_events(&c),
            replay_churn(&events, true).summary(held, DT)
        );
        assert_eq!(c.transfers, s.metrics().custody_transfers);
        // If a behavior change removes these, pick a seed that still flips and chains, and whose
        // counts a constant key changes.
        assert!(c.flips > 0 && c.chains > 0, "{c:?}");
        let mut one_key = Churn::default();
        for e in &events {
            if let EventKind::Custody {
                drone,
                from: Some(from),
                ..
            } = e.kind
            {
                one_key.transfer(e.tick, TrackId { origin: 0, seq: 0 }, from, drone);
            }
        }
        assert_ne!(
            of_the_events(&c),
            one_key.summary(held, DT),
            "every transfer under one key counts as the evaluator does: the run does not show what the key is for"
        );
        assert!(c.rapid <= c.transfers && c.chains <= c.flips && c.flips <= c.transfers);
    }

    // As the test above: it stood on Valley Watch seed 13's chain, which left that run's first 850 ticks at the tuned
    // constants (v0.3.2), and is found again on seed 91's. The churn memory through a snapshot is also held by the
    // evaluator's own test (`the_churn_memory_survives_a_snapshot_between_a_rename_and_the_reverse`).
    #[test]
    fn a_snapshot_carries_the_churn_memory_a_later_chain_reads() {
        // Valley Watch seed 91: T8.0 flips at tick 403 and completes a chain at 554, the run's
        // only chain in its first 600 ticks. A snapshot at tick 480 falls between them, so the
        // restored run counts the chain only if the snapshot carried the churn memory. (Crossing
        // seed 141 no longer flips since custodians keep station, OD17a.)
        let bundle = committed("valley-watch");
        let mut a = Sim::new(Arc::clone(&bundle), 91);
        for _ in 0..480 {
            a.step();
        }
        assert!(a.state.evaluator.churn_memory() > 0);
        // The premise: the flip is behind the snapshot and the chain ahead of it.
        let before = a.evaluation().churn;
        assert!(before.flips > 0 && before.chains == 0, "{before:?}");
        let mut b = Sim::new(bundle, 91);
        b.load_snapshot(&a.snapshot()).unwrap();
        assert_eq!(b.digest_hex(), a.digest_hex());
        assert_eq!(digests(&mut b, 120), digests(&mut a, 120));
        let c = a.evaluation().churn;
        assert_eq!(b.evaluation().churn, c);
        assert!(c.chains > 0, "{c:?}");
    }

    // At the tuned constants (v0.3.2) Valley Watch seed 16's first 100 ticks no longer have a transfer that is rapid
    // only through the picture's renames. Found again by that premise once the identity gate had been read
    // (docs/specs/2026-11-24-identity-under-scarcity.md): of Valley Watch's seeds 1 to 120, nine have such a transfer
    // in their first 400 ticks, and seed 120's is the earliest.
    #[test]
    fn churn_follows_the_operator_pictures_renames_through_a_snapshot() {
        // Valley Watch seed 120. T8.0's last transfer (tick 11, D42 → D19) moves to T2.32 when the picture
        // renames it (tick 44). D30 → D4 on T2.32 at tick 56 is then rapid only through that rename. A snapshot
        // at tick 50 falls between the rename and that transfer. (When this stood on seed 16, no seed in 1–200
        // had a flip that depends on a rename in its first 2,000 ticks; the evaluator's own tests pin that case.)
        // The replay reads the evaluator's input, the drones' own wins (H-1): a transfer by drones the station
        // has not yet heard is not in the log as such (U10).
        let bundle = committed("valley-watch");
        let mut a = Sim::new(Arc::clone(&bundle), 120);
        let mut events = Vec::new();
        for _ in 0..50 {
            a.step();
            events.extend(a.drain_unfiltered_events());
        }
        assert!(a.state.evaluator.churn_memory() > 0);
        // The premise: at the snapshot the renames have changed no count yet, so the transfer that reads them is
        // ahead of it.
        assert_eq!(
            replay_churn(&events, true).summary(1, DT),
            replay_churn(&events, false).summary(1, DT)
        );
        assert!(
            events
                .iter()
                .any(|e| matches!(e.kind, EventKind::TrackRenamed { .. })),
            "a rename is behind the snapshot"
        );
        let mut b = Sim::new(bundle, 120);
        b.load_snapshot(&a.snapshot()).unwrap();
        for _ in 0..50 {
            a.step();
            b.step();
            events.extend(a.drain_unfiltered_events());
            b.drain_events();
        }
        assert_eq!(b.digest_hex(), a.digest_hex());
        let c = a.evaluation().churn;
        assert_eq!(b.evaluation().churn, c);
        let held = held_ticks(&a);
        assert_eq!(
            of_the_events(&c),
            replay_churn(&events, true).summary(held, DT)
        );
        // Ignoring the renames counts differently, so the run exercises them.
        assert_ne!(
            of_the_events(&c),
            replay_churn(&events, false).summary(held, DT)
        );
    }

    #[test]
    fn churn_applies_a_ticks_renames_before_its_transfers() {
        // Crossing seed 727: D4 → D3 on T4.4 at tick 7. At tick 9 the picture renames T4.4 to T2.3
        // and D3 → D1 takes T2.3. That transfer follows the renamed record by 2 ticks, rapid and
        // sub-second, only if the tick's renames are applied before its transfers. (If a behavior
        // change moves this, find a run where a rename and a transfer that reads it share a tick.)
        // Both transfers come before the station first hears D3 and D1, so the operator's log names
        // their takes a tick later, from the station's picture (U10): the replay reads the evaluator's
        // input, the drones' own wins (H-1).
        let mut s = custody_sim(727);
        let mut events = Vec::new();
        for _ in 0..10 {
            s.step();
            events.extend(s.drain_unfiltered_events());
        }
        let c = s.evaluation().churn;
        assert_eq!(
            of_the_events(&c),
            replay_churn(&events, true).summary(held_ticks(&s), DT)
        );
        assert_eq!((c.transfers, c.rapid, c.sub_second), (2, 1, 1), "{c:?}");
    }

    #[test]
    fn fleet_groups_launch_from_their_own_area_with_their_own_brain_and_keep_draws_by_id() {
        let one = test_ridges_bundle();
        let g = one.scenario.fleet.groups()[0].clone();
        // The same fleet split in two, same launch area and policy: the same launches and the same run.
        let mut split = one.clone();
        split.scenario.fleet = Fleet::Groups(vec![
            FleetSpec {
                count: 2,
                ..g.clone()
            },
            FleetSpec {
                count: g.count - 2,
                ..g.clone()
            },
        ]);
        let (mut a, mut b) = (
            Sim::new(Arc::new(one.clone()), 7),
            Sim::new(Arc::new(split), 7),
        );
        for _ in 0..300 {
            a.step();
            b.step();
        }
        assert_eq!(
            a.digest(),
            b.digest(),
            "launch draws stay keyed by drone id"
        );
        // Test Ridges flies `Policy::Patrol`, so the first group is given custody: each drone must run its own group's
        // brain. The second group, on patrol, launches with no radius at its own center, 721 m from the first group's
        // and well outside its 200 m: its drone starts exactly there, and the first group's drones start within their
        // own group's radius of their own center.
        assert_eq!(g.policy, Policy::Patrol, "the world this test changes");
        let there = g.launch_center + Vec2::new(600.0, -400.0);
        let mut two = one;
        two.scenario.fleet = Fleet::Groups(vec![
            FleetSpec {
                count: 2,
                policy: Policy::Custody,
                ..g.clone()
            },
            FleetSpec {
                count: 1,
                launch_center: there,
                launch_radius: 0.0,
                policy: Policy::Patrol,
            },
        ]);
        let sim = Sim::new(Arc::new(two), 7);
        let third = &sim.drones()[2];
        assert_eq!((third.id, third.kin.pos.horiz()), (3, there));
        assert!(
            sim.drones()[..2]
                .iter()
                .all(|d| (d.kin.pos.horiz() - g.launch_center).norm() <= g.launch_radius),
            "drones 1–2: group 1's launch area"
        );
        assert!(
            sim.drones()[..2]
                .iter()
                .all(|d| matches!(d.brain, DroneBrain::Custody(_))),
            "drones 1–2: group 1's custody"
        );
        assert!(
            matches!(third.brain, DroneBrain::Patrol(_)),
            "drone 3: group 2's patrol"
        );
    }

    #[test]
    fn a_split_fleet_reads_n_as_the_object_does() {
        // N is every group's drones wherever it is read. The radio bound counts both groups.
        let mut big = test_ridges_bundle();
        big.scenario.channel = ChannelKind::Radio;
        let g = big.scenario.fleet.groups()[0].clone();
        big.scenario.fleet = Fleet::Groups(vec![
            FleetSpec {
                count: 600,
                ..g.clone()
            },
            FleetSpec { count: 600, ..g },
        ]);
        let err = big.validate().unwrap_err().to_string();
        assert!(
            err.contains("the radio channel takes at most 1000 drones, found 1200"),
            "{err}"
        );
        // A cut may name the second group's drones. Over a radio run through the cut, the 3 + 3 fleet
        // and the one-element list keep the object form's state, station contact and MESH row.
        let one = radio_crossing_bundle(vec![LinkCut {
            nodes: vec![5, 6],
            from_s: 5.0,
            to_s: 20.0,
        }]);
        let g = one.scenario.fleet.groups()[0].clone();
        let (mut split, mut list) = (one.clone(), one.clone());
        split.scenario.fleet = Fleet::Groups(vec![
            FleetSpec {
                count: 3,
                ..g.clone()
            },
            FleetSpec {
                count: 3,
                ..g.clone()
            },
        ]);
        list.scenario.fleet = Fleet::Groups(vec![g]);
        split
            .validate()
            .expect("a cut naming drones 5 and 6 of a 3 + 3 fleet is valid");
        let mut sims = [one, split, list].map(|b| Sim::new(Arc::new(b), 4));
        // The contact and the MESH row every tick; the state every 100 ticks, which keeps the debug build's
        // hashing short.
        let read = |s: &Sim| {
            let mut mesh = Vec::new();
            s.write_mesh(&mut mesh);
            let contact: Vec<_> = s
                .station_contact()
                .map(|c| (c.id, c.heard, c.age))
                .collect();
            let digest = s.tick().is_multiple_of(100).then(|| s.digest());
            (digest, contact, mesh)
        };
        for _ in 0..500 {
            sims.iter_mut().for_each(Sim::step);
            let want = read(&sims[0]);
            assert_eq!(read(&sims[1]), want, "the split, tick {}", sims[0].tick());
            assert_eq!(read(&sims[2]), want, "the list, tick {}", sims[0].tick());
        }
    }

    #[test]
    fn the_log_follows_the_stations_contact_and_names_no_take_or_guard_it_did_not_hear() {
        let cut = LinkCut {
            nodes: vec![5, 6],
            from_s: 20.0,
            to_s: 50.0,
        };
        let mut sim = Sim::new(Arc::new(radio_crossing_bundle(vec![cut])), 1);
        let mut log = Vec::new();
        for _ in 0..700 {
            sim.step();
            let events = sim.drain_events();
            // A take names a drone the station links to its track on its tick (U10): a heartbeat it holds reports a slot
            // the station matches to that track.
            for e in &events {
                if let EventKind::Custody { drone, track, .. } = e.kind {
                    assert!(
                        sim.custody_holders().any(|h| h == (drone, track, false)),
                        "{e:?}: not in the station's custody picture"
                    );
                }
            }
            log.extend(events);
        }
        let lost: Vec<(u64, NodeId, u64)> = log
            .iter()
            .filter_map(|e| match e.kind {
                EventKind::ContactLost { drone, last } => Some((e.tick, drone, last)),
                _ => None,
            })
            .collect();
        let back: Vec<(u64, NodeId, u64)> = log
            .iter()
            .filter_map(|e| match e.kind {
                EventKind::ContactRegained { drone, last } => Some((e.tick, drone, last)),
                _ => None,
            })
            .collect();
        // Silent within the contact time of the cut's start (tick 200), heard again soon after its end (500). Each cut drone
        // once, in either order: the log runs by tick, and the heartbeats' stagger can put drone 6's silence first.
        let ids = |l: &[(u64, NodeId, u64)]| {
            let mut ids: Vec<NodeId> = l.iter().map(|e| e.1).collect();
            ids.sort_unstable();
            ids
        };
        assert_eq!(ids(&lost), [5, 6], "{lost:?}");
        assert!(
            lost.iter()
                .all(|&(t, _, last)| (200..=250).contains(&t) && last < 200),
            "{lost:?}"
        );
        assert_eq!(ids(&back), [5, 6], "{back:?}");
        assert!(
            back.iter()
                .all(|&(t, _, last)| (500..=550).contains(&t) && last < 200),
            "{back:?}"
        );
        // No drone's first heartbeat is an event: every drone is heard by the end, so each had a first heartbeat, and the
        // two lists above name only the cut drones, each once, after the cut. (Without this premise a drone the station
        // never heard would pass the lists with no first heartbeat to judge.)
        assert!(
            sim.station_contact().all(|c| c.heard),
            "every drone heard at tick {}",
            sim.tick()
        );
        // While the station does not hear them, the operator's log names neither a take nor a guard of theirs: a take only
        // from the station's custody picture (above), which links a silent drone to nothing; a guard only from a heartbeat
        // received on its tick (`heal_console_tests`), so its drone is heard on that tick.
        let silent = |d: NodeId, t: u64| {
            lost.iter().any(|l| l.1 == d && t >= l.0) && !back.iter().any(|b| b.1 == d && t >= b.0)
        };
        for e in &log {
            match e.kind {
                EventKind::Custody { drone, .. } => assert!(!silent(drone, e.tick), "{e:?}"),
                EventKind::ClearanceGuard { drone } => assert!(!silent(drone, e.tick), "{e:?}"),
                _ => {}
            }
        }
        // The churn count is world truth, in the state: it counts the drones' own transfers (the controller's H-1 ruling),
        // and the log names the station's, so neither bounds the other in a cut (a drone heard again names the drone whose
        // slot it reports). `the_evaluator_counts_every_transfer_and_the_log_names_only_takes_the_station_heard` checks the
        // count against its input; Cut Off's committed `evaluation.churn` and `final_digest` are the exact check
        // (`summaries.sh --check`, Step 2).
    }

    #[test]
    fn the_evaluator_counts_every_transfer_and_the_log_names_only_takes_the_station_heard() {
        // The evaluator's input is the drones' own wins (H-1); the operator's log holds the takes the station's custody
        // picture shows (U10), each checked by `check_log`.
        let transfers = |l: &[(u64, NodeId, Option<NodeId>)]| -> Vec<u64> {
            l.iter().filter(|w| w.2.is_some()).map(|w| w.0).collect()
        };
        // Crossing seed 727: D4 → D3 at tick 7 and D3 → D1 at tick 9, before the station first hears D3 and D1. The
        // evaluator counts both; the log names each take a tick later, on the first heartbeat, which reports the slot held
        // and no previous holder (engine review I-1: a drone the station did not hear on the tick before names none).
        let mut s = custody_sim(727);
        let c = check_log(&mut s, 30);
        assert_eq!(transfers(&c.wins), [7, 9], "{:?}", c.wins);
        assert!(c.sound(), "{c:?}");
        assert_eq!(
            s.evaluation().churn.transfers as usize,
            transfers(&c.wins).len(),
            "the evaluator sees every transfer"
        );
        assert!(
            c.takes.contains(&(8, 3, None)) && c.takes.contains(&(10, 1, None)),
            "{:?}",
            c.takes
        );
        // The cut world, seed 2: D5, heard and then cut off at tick 200, wins a slot at 255 while the station does not hear
        // it (contact 5 s); falls silent on 255, the tick it wins (5.9 s); or is still heard, by a heartbeat sent before the
        // cut (7 s). No heartbeat reports that take before the cut ends, so the log names no take of D5 after the cut.
        let contact = |contact_s| {
            let mut b = radio_crossing_bundle(vec![cut(vec![5, 6], 20.0, 50.0)]);
            b.scenario.radio.contact_s = contact_s;
            Arc::new(b)
        };
        for contact_s in [5.0, 5.9, 7.0] {
            let mut s = Sim::new(contact(contact_s), 2);
            let c = check_log(&mut s, 400);
            assert!(
                c.wins.iter().any(|w| (w.0, w.1) == (255, 5)),
                "{contact_s} s: {:?}",
                c.wins
            );
            assert!(c.sound(), "{contact_s} s: {c:?}");
            let after: Vec<_> = (c.takes.iter())
                .filter(|t| t.1 == 5 && t.0 >= 200)
                .collect();
            assert!(after.is_empty(), "{contact_s} s: {after:?}");
        }
    }

    #[test]
    fn the_custody_links_are_the_stations_and_match_contacts_held_columns_on_every_tick() {
        let cut = LinkCut {
            nodes: vec![5, 6],
            from_s: 20.0,
            to_s: 50.0,
        };
        let mut sim = Sim::new(Arc::new(radio_crossing_bundle(vec![cut])), 1);
        let (mut links, mut contact, mut tracks) = (Vec::new(), Vec::new(), Vec::new());
        let mut silent_holder_seen = false;
        // Per number, from the custody events alone: 0 met, 1 short, 2 unheld (review m-3); and the track-ticks not met.
        let mut from_events: BTreeMap<u32, u8> = BTreeMap::new();
        let mut not_met = 0;
        for _ in 0..700 {
            sim.step();
            for e in sim.drain_events() {
                match e.kind {
                    EventKind::CustodyShort { number, held, .. } => {
                        from_events.insert(number, if held == 0 { 2 } else { 1 });
                    }
                    EventKind::CustodyMet { number, .. } => {
                        from_events.insert(number, 0);
                    }
                    _ => {}
                }
            }
            sim.write_custody_links(&mut links);
            sim.write_contact(&mut contact);
            sim.write_operator_tracks(&mut tracks);
            // The events and the LINK layer agree on every numbered track's class, on a world where drones fall silent:
            // TRACK origin 0, seq 1, slots 12, number 13; LINK drone 0, origin 1, seq 2, kind 3 (1 a handover).
            for row in tracks.chunks(TRACK_STRIDE).filter(|r| r[13] > 0.0) {
                let mine: Vec<&[f32]> = (links.chunks(LINK_STRIDE))
                    .filter(|l| l[1] == row[0] && l[2] == row[1])
                    .collect();
                let custodians = mine.iter().filter(|l| l[3] == 0.0).count() as u32;
                let class = match custody_class(custodians, !mine.is_empty(), row[12] as u32) {
                    CustodyClass::Met => 0,
                    CustodyClass::Short => 1,
                    CustodyClass::Unheld => 2,
                };
                let number = row[13] as u32;
                let told = from_events.get(&number).copied().unwrap_or(0);
                assert_eq!(told, class, "tick {} T{number:03}", sim.tick());
                not_met += usize::from(class != 0);
            }
            // The rows CONTACT's held columns give (M2 §14: links only where contact is 0): heard, matched, kind 1 a handover.
            let expected: Vec<f32> = contact
                .chunks(CONTACT_STRIDE)
                .filter(|r| r[1] == 0.0 && r[3] >= 0.0 && r[5] != 0.0)
                .flat_map(|r| [r[0], r[3], r[4], if r[5] == 2.0 { 1.0 } else { 0.0 }])
                .collect();
            assert_eq!(links, expected, "tick {}", sim.tick());
            // The silent-links check (Review Focus 1): a silent drone whose last heartbeat held a slot is linked to nothing.
            // The premise after the loop makes this radio world silence such a custodian, so the check can fail.
            for (id, e) in sim.station_fleet() {
                if e.held.is_some() && e.contact(sim.tick(), sim.contact_ticks()) == Contact::Silent
                {
                    silent_holder_seen = true;
                    assert!(
                        !links.chunks(LINK_STRIDE).any(|l| l[0] == *id as f32),
                        "tick {}, drone {id}",
                        sim.tick()
                    );
                }
            }
        }
        assert!(silent_holder_seen, "the cut world silences a custodian");
        assert!(
            not_met > 0,
            "the events and the links agree on a track not met"
        );
    }

    #[test]
    fn a_cut_custodians_track_goes_short_at_the_station_within_the_contact_time() {
        // Task 4's cut world: drones 5 and 6 cut off from 20 s to 50 s, silent at the station a contact time later. A track
        // a cut drone holds as the cut begins (tick 200) loses its link when the station stops hearing that drone, so it goes
        // short by the drone's `ContactLost` plus the contact time and a margin, unless drones the station hears hold all its
        // slots by then. Tracks are followed by station number, which survives a rename.
        let cut = LinkCut {
            nodes: vec![5, 6],
            from_s: 20.0,
            to_s: 50.0,
        };
        let mut sim = Sim::new(Arc::new(radio_crossing_bundle(vec![cut])), 1);
        // Per tick (index = tick): each holder by `custody_holders`, a drone the station hears, as (drone, number, handover),
        // and each number's slots (the TRACK layer's).
        type Holders = Vec<(NodeId, u32, bool)>;
        let (mut holders, mut slots): (Vec<Holders>, Vec<BTreeMap<u32, u32>>) =
            (vec![Vec::new()], vec![BTreeMap::new()]);
        let (mut log, mut tracks) = (Vec::new(), Vec::new());
        for _ in 0..500 {
            sim.step();
            let ledger = sim.state.station.ledger();
            holders.push(
                sim.custody_holders()
                    .map(|(d, id, handover)| {
                        let number = ledger.number(id).expect("a linked track is numbered");
                        (d, number, handover)
                    })
                    .collect(),
            );
            sim.write_operator_tracks(&mut tracks);
            slots.push(
                tracks
                    .chunks(TRACK_STRIDE)
                    .map(|r| (r[13] as u32, r[12] as u32))
                    .collect(),
            );
            log.extend(sim.drain_events());
        }
        let cut_held: Vec<(NodeId, u32)> = holders[200]
            .iter()
            .filter(|h| [5, 6].contains(&h.0))
            .map(|h| (h.0, h.1))
            .collect();
        assert!(
            !cut_held.is_empty(),
            "a cut drone holds a slot at tick 200: {:?}",
            holders[200]
        );
        let window = sim.contact_ticks() + 10;
        let mut shorts = 0;
        for (drone, number) in cut_held {
            let lost = log
                .iter()
                .find_map(|e| match e.kind {
                    EventKind::ContactLost { drone: d, .. } if d == drone && e.tick > 200 => {
                        Some(e.tick)
                    }
                    _ => None,
                })
                .unwrap_or_else(|| panic!("drone {drone} falls silent at the station"));
            let by = lost + window;
            let short = log.iter().any(|e| {
                (lost..=by).contains(&e.tick)
                    && matches!(e.kind, EventKind::CustodyShort { number: n, .. } if n == number)
            });
            // Drones the station hears holding the track in custody at `by` (`custody_holders`' alone), against its slots then.
            let at = by as usize;
            let custodians = (holders[at].iter())
                .filter(|h| h.1 == number && !h.2)
                .count() as u32;
            let covered = slots[at].get(&number).is_some_and(|&s| custodians >= s);
            assert!(
                short || covered,
                "T{number:03}, held by drone {drone} at tick 200: no CustodyShort from its ContactLost at {lost} to \
                 {by}, and drones the station hears hold {custodians} of its slots then"
            );
            shorts += usize::from(short);
        }
        assert!(shorts > 0, "a cut custodian's track goes short");
    }

    // Every run moved when claims came to be read by position (v0.3.2), and this one's moment with it: it stood on
    // Valley Watch seed 1's D2, T004 and T005 from tick 1,641 to 1,648. Found again by its premise once the identity
    // gate had been read (docs/specs/2026-11-24-identity-under-scarcity.md), on the same seed at the same place in
    // its run, with other names.
    #[test]
    fn a_drone_stays_linked_to_the_track_its_report_named_while_another_stands_nearer_now() {
        // The traced case of review I-1 that pins the match at the report's tick. On Valley Watch seed 1, D14's last
        // heartbeat (1,636) names its slot on T010 (identity 13.28); from 1,640 to 1,646 T011 (identity 12.0) stands
        // nearer that report's position than T010 does now, so a match against the picture now linked D14 to T011.
        // Matched at the report's tick, D14 links T010 throughout, until its next heartbeat at 1,646 names it afresh.
        // (D7, on the same track, shows the same from 1,639 to 1,643.) A known limit: a track re-estimated between two
        // heartbeats is not recovered by the constant-velocity back-prediction, so the link can name a neighbour until
        // the next heartbeat restores it.
        const DRONE: NodeId = 14;
        let mut s = Sim::new(committed("valley-watch"), 1);
        while s.tick() < 1639 {
            s.step();
        }
        let mut reports = Vec::new();
        for _ in 1640..=1646 {
            s.step();
            let e = s.station_fleet()[&DRONE];
            let held = e.held.expect("the drone's last heartbeat holds a slot");
            reports.push(e.reported_tick);
            let link = s.custody_holders().find(|h| h.0 == DRONE).map(|h| h.1);
            assert_eq!(
                link,
                Some(held.slot.track),
                "tick {}: the drone links the track its report named",
                s.tick()
            );
            // The premise: by the picture now, another track is the nearer to the reported position.
            let now = s.operator_track_for(held.slot.track, held.pos);
            assert!(
                now.is_some_and(|id| id != held.slot.track),
                "tick {}: by the picture now the reported position matches {now:?}, not another track than {:?}",
                s.tick(),
                held.slot.track
            );
        }
        // One heartbeat stands through the window, older than every tick of it: the match is made at its tick.
        assert!(
            reports.iter().all(|&r| r == reports[0] && r < 1640),
            "{reports:?}"
        );
    }

    /// The station's custody picture at the end of `s`'s latest tick, as the web reads it: each drone's custody link (the
    /// LINK layer's kind 0; a drone handing over holds no custody) with its track's station number (the TRACK layer), and
    /// the slot the drone's last heartbeat reported (its fleet entry), by drone, ids 1..=N.
    fn picture_custody(
        s: &Sim,
        tracks: &mut Vec<f32>,
        links: &mut Vec<f32>,
    ) -> Vec<Option<(u32, TrackId, SlotId)>> {
        s.write_operator_tracks(tracks);
        s.write_custody_links(links);
        let mut out = vec![None; s.drones().len()];
        // LINK: drone 0, origin 1, seq 2, kind 3. TRACK: origin 0, seq 1, number 13.
        for l in links.chunks(LINK_STRIDE).filter(|l| l[3] == 0.0) {
            let row = (tracks.chunks(TRACK_STRIDE))
                .find(|r| r[..2] == l[1..3])
                .expect("a link names a picture track");
            let id = TrackId {
                origin: row[0] as u32,
                seq: row[1] as u32,
            };
            let drone = l[0] as NodeId;
            let held = s.station_fleet()[&drone]
                .held
                .expect("a custody link has a held slot");
            out[drone as usize - 1] = Some((row[13] as u32, id, held.slot));
        }
        out
    }

    /// What `check_log` found over a run.
    #[derive(Debug, Default)]
    struct LogCheck {
        /// The custody events in the operator's log, and the transfers among them (a previous holder named).
        logged: usize,
        transfers: usize,
        /// Events whose take the station's own data did not show on their tick: (tick, drone, number).
        unshown: Vec<(u64, NodeId, Option<u32>)>,
        /// Of those, how many ticks later the station received a heartbeat its drone sent at or after the event's tick, ...
        late: Vec<u64>,
        /// ... or the ones whose drone the station lost first, so that no heartbeat ever reported them: (tick, drone).
        never: Vec<(u64, NodeId)>,
        /// Shown events whose previous holder is not the station's: (tick, drone, logged, the station's).
        wrong_from: Vec<(u64, NodeId, Option<NodeId>, Option<NodeId>)>,
        /// Takes the station's picture showed that the log did not name: (tick, drone, number).
        missed: Vec<(u64, NodeId, u32)>,
        /// Shown events whose previous holder is the one the drone's own win within the last heartbeat period named (none
        /// without such a win; the evaluator's input, H-1), and the others: (tick, drone, logged, the record's).
        agree: usize,
        differ: Vec<(u64, NodeId, Option<NodeId>, Option<NodeId>)>,
        /// The drones' own wins (the evaluator's input) and the log's takes: (tick, drone, previous holder).
        wins: Vec<(u64, NodeId, Option<NodeId>)>,
        takes: Vec<(u64, NodeId, Option<NodeId>)>,
        /// Wins of the very slot the station's last heartbeat from the drone already reported held: a loss and a win again
        /// between two heartbeats, which no station data shows (tick, drone).
        rewins: Vec<(u64, NodeId)>,
        /// Wins the station cannot place: on the win's tick no operator track stands within `LINK_MATCH_M` of the drone's
        /// own estimate of the track it won, so the slot its heartbeat reports matches none (tick, drone).
        unplaceable: Vec<(u64, NodeId)>,
    }

    impl LogCheck {
        fn sound(&self) -> bool {
            self.unshown.is_empty() && self.wrong_from.is_empty() && self.missed.is_empty()
        }
    }

    /// Runs `s` for `ticks` ticks and checks every custody event of the operator's log against the station's own data (U10):
    /// on its tick the station holds a heartbeat from its drone (`reported_tick` at most the tick) whose held slot it matches
    /// to the event's track (the LINK layer's custody link), which it did not match to that number on the tick before; the
    /// event's number is that track's; its previous holder is the lowest drone the station's picture linked to that number,
    /// on the slot the taker reports, on the tick before, if the station heard the taker on the tick before and the take is
    /// no renumber (the taker linked the tick before, on the same slot, to a number now gone), else none.
    /// This re-derives the code's own rule from the frame layers (both read `custody_holders`): a consistency check that the
    /// log names what the map draws, not independent evidence that the rule is right (engine review m-3). A link move is
    /// no take: the drone linked the tick before to another number the TRACK layer still holds, on the slot it reports now.
    /// Every other take the picture shows must be logged. An event that fails is followed until the station receives a
    /// heartbeat its drone sent at or after the event's tick (late), or loses the drone first (never heard: the review's
    /// probe, `log_vs_heartbeats`).
    fn check_log(s: &mut Sim, ticks: u64) -> LogCheck {
        let (mut tracks, mut links) = (Vec::new(), Vec::new());
        let mut before = picture_custody(s, &mut tracks, &mut links);
        let number = |p: &[Option<(u32, TrackId, SlotId)>], i: usize| p[i].map(|h| h.0);
        let mut c = LogCheck::default();
        // Failed events not yet resolved: (tick, drone).
        let mut open: Vec<(u64, NodeId)> = Vec::new();
        // Each drone's latest win in the evaluator's input: its tick and previous holder.
        let mut record: Vec<Option<(u64, Option<NodeId>)>> = vec![None; s.drones().len()];
        // Whether the station heard each drone at the end of the tick before.
        let mut heard_before: Vec<bool> = s.station_contact().map(|c| c.heard).collect();
        for _ in 0..ticks {
            s.step();
            let t = s.tick();
            let now = picture_custody(s, &mut tracks, &mut links);
            // TRACK: number 13.
            let live: Vec<u32> = tracks.chunks(TRACK_STRIDE).map(|r| r[13] as u32).collect();
            let moved = |i: usize| {
                before[i].is_some_and(|b| {
                    now[i].is_some_and(|h| h.0 != b.0 && h.2 == b.2) && live.contains(&b.0)
                })
            };
            for e in s.drain_unfiltered_events() {
                if let EventKind::Custody { drone, from, .. } = e.kind {
                    record[drone as usize - 1] = Some((e.tick, from));
                    c.wins.push((e.tick, drone, from));
                    let won = s.drone(drone).and_then(|d| d.record.slot);
                    let held = (s.station_fleet().get(&drone)).and_then(|f| f.held.map(|h| h.slot));
                    if won.is_some() && won == held {
                        c.rewins.push((e.tick, drone));
                    }
                    let own = s.drone(drone).and_then(|d| {
                        let track = d.brain.perception().track(d.record.slot?.track)?;
                        Some(track.est.pos())
                    });
                    let picture = s.operator_picture();
                    if own.is_some_and(|p| {
                        (picture.iter()).all(|t| (t.est.pos() - p).norm() > LINK_MATCH_M)
                    }) {
                        c.unplaceable.push((e.tick, drone));
                    }
                }
            }
            let events = s.drain_events();
            let lost: Vec<NodeId> = (events.iter())
                .filter_map(|e| match e.kind {
                    EventKind::ContactLost { drone, .. } => Some(drone),
                    _ => None,
                })
                .collect();
            let fleet = s.station_fleet();
            open.retain(|&(at, d)| {
                if fleet.get(&d).is_some_and(|f| f.reported_tick >= at) {
                    c.late.push(t - at);
                    false
                } else if lost.contains(&d) {
                    c.never.push((at, d));
                    false
                } else {
                    true
                }
            });
            let mut named = Vec::new();
            for e in &events {
                let EventKind::Custody {
                    drone,
                    track,
                    from,
                    number: n,
                } = e.kind
                else {
                    continue;
                };
                c.logged += 1;
                c.transfers += usize::from(from.is_some());
                c.takes.push((t, drone, from));
                named.push(drone);
                let i = drone as usize - 1;
                let heartbeat = (s.station_fleet().get(&drone))
                    .is_some_and(|f| f.reported_tick <= t && f.held.is_some_and(|h| !h.handover));
                let shown = heartbeat
                    && n.is_some()
                    && now[i].map(|h| (h.0, h.1)) == n.map(|n| (n, track))
                    && number(&before, i) != n
                    && !moved(i);
                if !shown {
                    c.unshown.push((t, drone, n));
                    open.push((t, drone));
                    continue;
                }
                let slot = now[i].map(|h| h.2);
                // A renumber, the drone's unchanged report carried onto its old number's successor (past `moved`, a slot
                // it reported the tick before is on a number gone from the picture), names none.
                let renumber = before[i].is_some_and(|b| Some(b.2) == slot);
                let station = (0..before.len())
                    .find(|&j| {
                        heard_before[i]
                            && !renumber
                            && number(&before, j) == n
                            && before[j].map(|h| h.2) == slot
                    })
                    .map(|j| j as NodeId + 1);
                if from != station {
                    c.wrong_from.push((t, drone, from, station));
                }
                let mine = record[i]
                    .filter(|w| t - w.0 <= HEARTBEAT_PERIOD_TICKS)
                    .and_then(|w| w.1);
                if mine == from {
                    c.agree += 1;
                } else {
                    c.differ.push((t, drone, from, mine));
                }
            }
            for (i, held) in now.iter().enumerate() {
                let drone = i as NodeId + 1;
                if let Some((n, ..)) = *held
                    && number(&before, i) != Some(n)
                    && !moved(i)
                    && !named.contains(&drone)
                {
                    c.missed.push((t, drone, n));
                }
            }
            before = now;
            heard_before = s.station_contact().map(|c| c.heard).collect();
        }
        c
    }

    /// The cut world (drones 5 and 6 cut from 20 s to 50 s) with a contact time of 7 s: the station still hears a cut drone
    /// up to 7 s after its last heartbeat before the cut, past the 5 s lease, so a cut drone's takeover of a slot whose lease
    /// it saw lapse falls while the station still hears it, as Cut Off's cut drones' do at its cut (review I-1).
    fn long_contact_cut_world() -> Arc<ScenarioBundle> {
        let mut b = radio_crossing_bundle(vec![cut(vec![5, 6], 20.0, 50.0)]);
        b.scenario.radio.contact_s = 7.0;
        Arc::new(b)
    }

    #[test]
    fn the_log_names_a_take_only_from_the_stations_own_data() {
        // U10 restated (Step 6 autonomy review I-1). Crossing seed 1 (ideal) and the long-contact cut world, seed 2: every
        // custody event of the operator's log is a take the station's custody picture shows on its tick, from a heartbeat
        // the station holds, with the station's previous holder; and the log names every take the picture shows.
        let worlds = [
            ("Crossing", custody_sim(1), 3000),
            ("the cut world", Sim::new(long_contact_cut_world(), 2), 700),
        ];
        for (name, mut s, ticks) in worlds {
            let c = check_log(&mut s, ticks);
            assert!(c.logged > 0, "{name}: {c:?}");
            assert!(
                c.sound(),
                "{name}: {} logged, {} not shown on their tick (late by {:?}; never heard {:?}), wrong previous holder \
                 {:?}, missed {:?}",
                c.logged,
                c.unshown.len(),
                c.late,
                c.never,
                c.wrong_from,
                c.missed
            );
        }
    }

    #[test]
    fn a_take_is_logged_when_the_heartbeat_reporting_it_arrives_not_at_the_win() {
        // Each drone-side win (the evaluator's input, H-1) at tick t, reported by the next heartbeat the station receives from
        // its drone at tick t + k: when the station's picture then first shows the drone holding a track, the log names the
        // take at t + k, and no take of that drone from t to t + k − 1. Crossing seed 1 (ideal): k is 1, a heartbeat sent on
        // the win's tick (allocation rounds and heartbeats share the drone's phase) arriving on the next. Radio Crossing seed
        // 1 with D6's links cut from 0.5 s to 1.2 s: D6 wins at tick 4, the cut loses the heartbeat it sends then (delivered
        // at 5), and its next, sent at 14, arrives at 15, so the log names the take at 15 (k = 11).
        let worlds = [
            ("Crossing", custody_sim(1)),
            (
                "radio Crossing, D6 cut",
                Sim::new(
                    Arc::new(radio_crossing_bundle(vec![cut(vec![6], 0.5, 1.2)])),
                    1,
                ),
            ),
        ];
        let mut lags = Vec::new();
        for (name, mut s) in worlds {
            let (mut tracks, mut links) = (Vec::new(), Vec::new());
            let mut before = picture_custody(&s, &mut tracks, &mut links);
            // Wins waiting for the heartbeat that reports them: (tick, drone, slot).
            let mut open: Vec<(u64, NodeId, SlotId)> = Vec::new();
            let mut takes: Vec<(u64, NodeId)> = Vec::new();
            let mut ks = Vec::new();
            for _ in 0..3000 {
                s.step();
                let t = s.tick();
                let now = picture_custody(&s, &mut tracks, &mut links);
                for e in s.drain_unfiltered_events() {
                    if let EventKind::Custody { drone, .. } = e.kind {
                        let slot =
                            (s.drone(drone).unwrap().record.slot).expect("a win holds its slot");
                        open.push((t, drone, slot));
                    }
                }
                takes.extend(s.drain_events().into_iter().filter_map(|e| match e.kind {
                    EventKind::Custody { drone, .. } => Some((e.tick, drone)),
                    _ => None,
                }));
                open.retain(|&(won, d, slot)| {
                    let Some(f) = (s.station_fleet().get(&d)).filter(|f| f.reported_tick >= won) else {
                        return true;
                    };
                    let i = d as usize - 1;
                    let newly = now[i].is_some_and(|(n, ..)| before[i].map(|b| b.0) != Some(n));
                    if f.held.is_some_and(|h| h.slot == slot && !h.handover) && newly {
                        assert!(
                            !takes.iter().any(|&(u, x)| x == d && (won..t).contains(&u)),
                            "{name}: D{d} won at {won}, its report arrived at {t}, and the log named a take of it before: \
                             {takes:?}"
                        );
                        assert!(
                            takes.contains(&(t, d)),
                            "{name}: D{d} won at {won}, its report arrived at {t}, unlogged"
                        );
                        ks.push((d, won, t - won));
                    }
                    false
                });
                before = now;
            }
            lags.push((name, ks));
        }
        println!("{lags:?}");
        let [(_, ideal), (_, radio)] = &lags[..] else {
            unreachable!()
        };
        assert!(
            !ideal.is_empty() && ideal.iter().all(|&(.., k)| k == 1),
            "{lags:?}"
        );
        assert!(radio.contains(&(6, 4, 11)), "D6's lost heartbeat: {lags:?}");
    }

    #[test]
    fn a_drone_cut_before_it_reports_a_take_is_never_named_for_it() {
        // The long-contact cut world, seed 2: a cut drone takes a slot while the station still hears it by the contact rule
        // (7 s), its newest heartbeat sent before the cut at tick 200. No heartbeat reports that take before the cut ends, so
        // the log names no take of a cut drone from the cut until the station hears it again.
        let mut s = Sim::new(long_contact_cut_world(), 2);
        let (mut wins, mut log) = (Vec::new(), Vec::new());
        let mut regained: BTreeMap<NodeId, u64> = BTreeMap::new();
        for _ in 0..700 {
            s.step();
            let t = s.tick();
            for e in s.drain_unfiltered_events() {
                if let EventKind::Custody { drone, .. } = e.kind
                    && [5, 6].contains(&drone)
                    && (200..500).contains(&t)
                {
                    let f = s.station_fleet()[&drone];
                    let heard = f.contact(t, s.contact_ticks()) == Contact::Heard;
                    wins.push((t, drone, heard, f.reported_tick));
                }
            }
            for e in s.drain_events() {
                match e.kind {
                    EventKind::Custody { drone, .. } => log.push((e.tick, drone)),
                    EventKind::ContactRegained { drone, .. } => {
                        regained.entry(drone).or_insert(e.tick);
                    }
                    _ => {}
                }
            }
        }
        // The premise: a cut drone wins while the station hears it by a heartbeat sent before the cut.
        assert!(
            wins.iter().any(|&(_, _, heard, sent)| heard && sent < 200),
            "{wins:?}"
        );
        for d in [5, 6] {
            let back = regained[&d];
            let named: Vec<&(u64, NodeId)> = (log.iter())
                .filter(|&&(t, e)| e == d && (200..back).contains(&t))
                .collect();
            assert!(
                named.is_empty(),
                "D{d}, cut from 200 and heard again at {back}: {named:?}; its wins {wins:?}"
            );
        }
    }

    #[test]
    fn a_takes_previous_holder_is_the_stations_never_the_decision_records() {
        // Every logged take names the station's previous holder (`check_log`), never the decision record's. Crossing seed 1
        // (ideal): each of its 3 handoffs is named, as the drone's own win names it, a tick later (make-before-break: the
        // displaced custodian still reports the slot). The cut world, seed 2: D6, cut from 20 s to 50 s, is heard again at
        // tick 505 reporting the slot D1 held. A first report after a silence says the drone holds the slot, not that it
        // took it from anyone (engine review I-1): its take names no previous holder, as D6's record names none. So does
        // D4's first report, at tick 7, though its record names D5.
        let (mut crossing, mut cut_off) = (custody_sim(1), Sim::new(cut_world(), 2));
        let c = check_log(&mut crossing, 3000);
        assert!(c.wrong_from.is_empty(), "Crossing: {:?}", c.wrong_from);
        let transfers =
            |l: &[(u64, NodeId, Option<NodeId>)]| l.iter().filter(|e| e.2.is_some()).count();
        assert_eq!(
            (c.transfers, transfers(&c.wins)),
            (3, 3),
            "Crossing: every handoff named, as many as the drones' own"
        );
        assert!(c.differ.is_empty(), "Crossing: {:?}", c.differ);
        let c = check_log(&mut cut_off, 700);
        assert!(c.wrong_from.is_empty(), "the cut world: {:?}", c.wrong_from);
        assert!(
            c.takes.contains(&(505, 6, None)),
            "the cut world: {:?}",
            c.takes
        );
        assert_eq!(c.differ, [(7, 4, None, Some(5))], "the cut world");
    }

    #[test]
    #[ignore = "four full runs of committed scenarios: run in release"]
    fn the_log_names_no_take_the_station_never_heard_at_cut_off_or_on_valley_watch_radio() {
        // Step 6 autonomy review I-1, its probe committed. Cut Off seeds 1–3 and Valley Watch radio seed 1 at full length:
        // every custody event of the operator's log names a drone and a track for which the station holds a heartbeat whose
        // held slot it matches to that track, on the event's tick (`check_log`). Before the fix the log named Cut Off's cut
        // drones taking slots at ticks 3040–3048, on the tick the station last counted them heard: no heartbeat ever reported
        // those takes (7, 5 and 6 on seeds 1–3); and it named every other take a tick before the heartbeat reporting it. Cut
        // Off seed 1's takes and transfers were pinned: 128 and 50 at b94186e; 119 and 50 with link moves left out (its 9 link
        // moves, none a transfer); 119 and 48 with a regain naming no previous holder (D41's take at 4,200 named D18, and
        // D38's at 4,203 named D28: each the drone that took the slot while the regained one was cut, engine review I-1).
        // Since claims are read by position (v0.3.2) the run has 168 and 54, and the two regains are others: the counts are
        // printed and no longer pinned, and what the last pin stood for is asserted on each of Cut Off's seeds. This
        // probe is a measurement for a release run, not a CI gate (engine review m-2): plain `cargo test` covers the leak with
        // `cut_offs_cut_drones_are_never_named_for_takes_no_heartbeat_reported`, and its figures are consistency results of
        // `check_log` (m-3).
        let mut failed = Vec::new();
        for (name, seed) in [
            ("cut-off", 1),
            ("cut-off", 2),
            ("cut-off", 3),
            ("valley-watch-radio", 1),
        ] {
            let mut s = Sim::new(committed(name), seed);
            let ticks = s.duration_ticks();
            let c = check_log(&mut s, ticks);
            let mut late = c.late.clone();
            late.sort_unstable();
            println!(
                "{name} seed {seed}: {} logged ({} transfers; previous holder as the drone's own {}, differing {:?}); {} \
                 not shown on their tick: {} late (by {:?}), {} never heard {:?}, {} unresolved; wrong previous holder {}; \
                 missed {}",
                c.logged,
                c.transfers,
                c.agree,
                c.differ,
                c.unshown.len(),
                late.len(),
                (late.first(), late.last()),
                c.never.len(),
                c.never,
                c.unshown.len() - late.len() - c.never.len(),
                c.wrong_from.len(),
                c.missed.len()
            );
            if !c.sound() {
                failed.push((name, seed, c.unshown.len(), c.never.len()));
            }
            if name == "cut-off" {
                // The cut heals at 4,200, and every cut drone is heard again inside a second. A first report after a
                // silence says the drone holds the slot, not that it took it from anyone (engine review I-1): each take the
                // log names for a cut drone in that second names no previous holder, and there is one to name.
                let regains: Vec<_> = (c.takes.iter())
                    .filter(|&&(t, d, _)| (4200..4210).contains(&t) && (36..=50).contains(&d))
                    .collect();
                assert!(
                    !regains.is_empty() && regains.iter().all(|take| take.2.is_none()),
                    "Cut Off seed {seed}: the regains from 4,200 name no previous holder: {regains:?}"
                );
                assert!(
                    c.transfers > 0 && c.transfers < c.logged,
                    "Cut Off seed {seed}: {} logged, {} transfers",
                    c.logged,
                    c.transfers
                );
            }
        }
        assert!(
            failed.is_empty(),
            "(scenario, seed, not shown on their tick, never heard): {failed:?}"
        );
    }

    #[test]
    #[ignore = "a full run of Valley Watch: run in release"]
    fn every_win_on_valley_watch_is_logged_within_a_heartbeat_period() {
        // On the ideal channel a drone sends a heartbeat on the tick of each allocation round (their shared 1 Hz phase) and it
        // arrives on the next, so the station's picture shows each win a tick later: the log names every win within one
        // heartbeat period but two kinds, which no station data shows then.
        // - A win of the very slot the drone's last heartbeat already reported: a loss and a win again between two
        //   heartbeats.
        // - A win the station cannot place: no operator track stands within `LINK_MATCH_M` of the drone's own estimate of
        //   the track it won, so the slot its heartbeat reports matches none (`held_track_at`). Either the drone has
        //   confirmed a track and not yet reported it, and the take is logged when the picture holds the track, a second
        //   or two on; or its own estimate of a track the picture holds has coasted away from the picture's, and no take
        //   is logged unless the two meet again. This seed has one of each: a win 30 m from a vehicle, on a track the
        //   picture comes to hold 16 ticks later, and a win 193 m from the picture's track of the same name, let go 121
        //   ticks later and never linked.
        // The second kind is as old as the link's rule. This test asserted the first alone and pinned its run (178 wins,
        // one of them won again) until claims were read by position (v0.3.2) and seed 1 became another run. Counted once
        // on seeds 1 to 20, by a probe that is not kept: the picture links 8 of 2,673 wins to nothing for a heartbeat
        // period, re-wins apart, seven of them on a track not yet reported; on the code before the change 9 of 2,805, in
        // six seeds, and seed 1 had none. One of those nine was a slot let go a tick after it was won, a third kind this
        // run does not have and the assertion below does not allow.
        // Counted against the evaluator's input (H-1), with each win's take against the previous holder the drone's record
        // names (reported: the station names one only from its own picture). The log has takes beyond the wins: a
        // renumber, a drone's custody continuing on the number its own merged into, is a take with no win and names no
        // previous holder (the controller's ruling on engine re-review m-2).
        let mut s = Sim::new(committed("valley-watch"), 1);
        let ticks = s.duration_ticks();
        let c = check_log(&mut s, ticks);
        let mut lags = BTreeMap::new();
        // Each win's take: naming the drone's own previous holder, and the others (tick, drone, the record's, the log's).
        let (mut missing, mut same, mut other) = (Vec::new(), 0, Vec::new());
        for &(t, d, from) in &c.wins {
            let logged = (c.takes.iter())
                .find(|&&(u, e, _)| e == d && (t..=t + HEARTBEAT_PERIOD_TICKS).contains(&u));
            match logged {
                Some(&(u, _, named)) => {
                    *lags.entry(u - t).or_insert(0) += 1;
                    if named == from {
                        same += 1;
                    } else {
                        other.push((t, d, from, named));
                    }
                }
                None => missing.push((t, d, from)),
            }
        }
        let transfers =
            |l: &[(u64, NodeId, Option<NodeId>)]| l.iter().filter(|e| e.2.is_some()).count();
        println!(
            "valley-watch seed 1: {} wins ({} transfers) in the evaluator's input, {} takes ({} transfers) logged; lag in \
             ticks {lags:?}; a win's take naming the record's previous holder {same}, another {other:?}; any take naming \
             the previous holder of its drone's win within a heartbeat period {}, not {:?}; wins unlogged within a \
             heartbeat period {missing:?}, wins of the slot the last heartbeat already reported {:?}",
            c.wins.len(),
            transfers(&c.wins),
            c.logged,
            c.transfers,
            c.agree,
            c.differ,
            c.rewins,
        );
        assert!(c.sound(), "{c:?}");
        // Every win the log does not name in time is of one of the two kinds, and this run has the second.
        let unplaced: Vec<_> = (missing.iter())
            .filter(|&&(t, d, _)| !c.rewins.contains(&(t, d)))
            .collect();
        println!("wins unlogged within a heartbeat period that are no win again: {unplaced:?}");
        assert!(
            (unplaced.iter()).all(|&&(t, d, _)| c.unplaceable.contains(&(t, d))),
            "wins the station could place, named late or never: {unplaced:?} of {missing:?}"
        );
        assert!(
            !unplaced.is_empty(),
            "no win the station cannot place in this run: {missing:?}"
        );
    }

    #[test]
    fn a_take_names_the_previous_holder_the_station_saw_let_go_or_still_report_the_slot() {
        // `custody_takes` alone, on station-side custody (number, identity, reported slot) for drones 1..=N, before and now.
        let id = |seq| TrackId { origin: 1, seq };
        let on = |number, seq, index| {
            Some(Custodian {
                number,
                track: id(seq),
                slot: SlotId {
                    track: id(seq),
                    index,
                },
            })
        };
        let takes = |before: &[Option<Custodian>], now: &[Option<Custodian>]| {
            (custody_takes(before, now, |_| true, |_| true))
                .map(|k| match k {
                    EventKind::Custody {
                        drone,
                        number: Some(n),
                        from,
                        ..
                    } => (drone, n, from),
                    other => panic!("{other:?}"),
                })
                .collect::<Vec<_>>()
        };
        // (i) Let go: D1 held slot 0 of T007 and holds nothing now (silent, searching or handing over); D2 is shown on
        // that slot.
        assert_eq!(
            takes(&[on(7, 1, 0), None], &[None, on(7, 1, 0)]),
            [(2, 7, Some(1))]
        );
        // Slot-exact (review m-1): D1 let go of T007's other slot, 1, as D2 takes slot 0. Two slots that changed on one
        // tick are no handover: no previous holder.
        assert_eq!(
            takes(&[on(7, 1, 1), None], &[None, on(7, 1, 0)]),
            [(2, 7, None)]
        );
        // ... and a drone on the taker's very slot outranks a lower one that let go of another: D3, not D1.
        assert_eq!(
            takes(
                &[on(7, 1, 1), None, on(7, 1, 0)],
                &[None, on(7, 1, 0), on(7, 1, 0)]
            ),
            [(2, 7, Some(3))]
        );
        // (ii) Make-before-break: D1 still reports slot 0 of 1.1, the slot D2 now reports.
        assert_eq!(
            takes(&[on(7, 1, 0), None], &[on(7, 1, 0), on(7, 1, 0)]),
            [(2, 7, Some(1))]
        );
        // (iii) Co-custody: D1 still holds T007, on its other slot: no previous holder.
        assert_eq!(
            takes(&[on(7, 1, 1), None], &[on(7, 1, 1), on(7, 1, 0)]),
            [(2, 7, None)]
        );
        // A mover (engine re-review m-1): D1 moves from slot 0 of T007 to its slot 1 as D2 takes slot 0. D1 takes nothing
        // (the same number), and it let go of the taker's very slot, so it is D2's previous holder, as in (i).
        assert_eq!(
            takes(&[on(7, 1, 0), None], &[on(7, 1, 1), on(7, 1, 0)]),
            [(2, 7, Some(1))]
        );
        // A custodian of another track wins a slot: D1 left T008 for slot 0 of T007, which D2 still reports. A handover
        // (ii), though D1 held custody the tick before: a slot it did not report then is no renumber.
        assert_eq!(
            takes(&[on(8, 3, 0), on(7, 1, 0)], &[on(7, 1, 0), on(7, 1, 0)]),
            [(1, 7, Some(2))]
        );
        // Two drones reporting the slot before, both still: the lower is named.
        assert_eq!(
            takes(
                &[on(7, 1, 0), on(7, 1, 0), None],
                &[on(7, 1, 0), on(7, 1, 0), on(7, 1, 0)]
            ),
            [(3, 7, Some(1))]
        );
        // Nobody on the track before: no previous holder.
        assert_eq!(takes(&[None, None], &[on(7, 1, 0), None]), [(1, 7, None)]);
        // A regain names no previous holder (engine review I-1): D2, which the station did not hear on the tick before, is
        // heard again on the slot D1 still reports. Its first report after the silence says it holds the slot, not that it
        // took it from D1; heard on the tick before, it would name D1.
        let regained = (custody_takes(
            &[on(7, 1, 0), None],
            &[on(7, 1, 0), on(7, 1, 0)],
            |_| true,
            |i| i != 1,
        ))
        .collect::<Vec<_>>();
        assert!(
            matches!(
                regained[..],
                [EventKind::Custody {
                    drone: 2,
                    from: None,
                    ..
                }]
            ),
            "{regained:?}"
        );
        // A number, not an identity: D1's track renamed (1.1 to 1.2, still T007), its slot with it, is no take.
        assert_eq!(takes(&[on(7, 1, 0)], &[on(7, 2, 0)]), []);
        // D1 moves from T007 to T008, beside D3 on T008's other slot: a take with no previous holder, and D1 is the previous
        // holder of D2's take of T007, which D1 let go.
        assert_eq!(
            takes(
                &[on(7, 1, 0), None, on(8, 3, 0)],
                &[on(8, 3, 1), on(7, 1, 0), on(8, 3, 0)]
            ),
            [(1, 8, None), (2, 7, Some(1))]
        );
    }

    #[test]
    fn a_link_move_onto_a_track_still_in_the_picture_is_no_take_but_a_renumber_a_regain_and_a_new_slot_are()
     {
        // `custody_takes` alone. D1 reports slot 0 of its own track 1.48 throughout, unless it wins another.
        let id = |seq| TrackId { origin: 1, seq };
        let reported = SlotId {
            track: id(48),
            index: 0,
        };
        let shown = |number, seq| {
            Some(Custodian {
                number,
                track: id(seq),
                slot: reported,
            })
        };
        // The takes as (drone, number, previous holder), with the numbers in the picture now (`live`) and the drones, by
        // index, the station did not hear on the tick before (`silent`).
        let takes = |before: &[Option<Custodian>],
                     now: &[Option<Custodian>],
                     live: &[u32],
                     silent: &[usize]| {
            (custody_takes(before, now, |n| live.contains(&n), |i| !silent.contains(&i)))
                .map(|k| match k {
                    EventKind::Custody {
                        drone,
                        number: Some(n),
                        from,
                        ..
                    } => (drone, n, from),
                    other => panic!("{other:?}"),
                })
                .collect::<Vec<_>>()
        };
        // The D48 flip (Valley Watch seed 1, ticks 3,148 and 3,153): T010 and T001 both in the picture, the station's match
        // of D1's unchanged report moves to T001 and back. Neither is a take.
        assert_eq!(takes(&[shown(10, 22)], &[shown(1, 5)], &[1, 10], &[]), []);
        assert_eq!(takes(&[shown(1, 5)], &[shown(10, 22)], &[1, 10], &[]), []);
        // A renumber: T010 merged into T012 (or dropped beside it), D1's report on the successor. A take: the successor's
        // history and last custodian continue there.
        assert_eq!(
            takes(&[shown(10, 22)], &[shown(12, 30)], &[12], &[]),
            [(1, 12, None)]
        );
        // ... and it names no previous holder even where another drone reported the slot on the successor the tick before
        // (the controller's ruling on engine re-review m-2): D1's custody carried onto the successor is continuity, not a
        // handover. Valley Watch seed 1 at 11,101: D11 renumbered from T027 onto T004, where D23 was shown on the same slot
        // since a link move at 11,100, would have named D23 a second time, after D11's take of T027 from D23 at 11,100.
        assert_eq!(
            takes(
                &[shown(10, 22), shown(12, 30)],
                &[shown(12, 30), shown(12, 30)],
                &[12],
                &[]
            ),
            [(1, 12, None)]
        );
        // A renumber is the same slot only: D1's T010 left the picture as D1 won the slot D2 still reports on T012. A new
        // slot, so a handover, D2 named.
        let theirs = Some(Custodian {
            number: 12,
            track: id(30),
            slot: SlotId {
                track: id(30),
                index: 1,
            },
        });
        assert_eq!(
            takes(&[shown(10, 22), theirs], &[theirs, theirs], &[12], &[]),
            [(1, 12, Some(2))]
        );
        // A drone heard again: silent on the tick before, so shown on nothing, and on T010 now. A take, and with no previous
        // holder though D2 reported the slot on T010 the tick before (a regain, engine review I-1).
        assert_eq!(
            takes(
                &[None, shown(10, 22)],
                &[shown(10, 22), shown(10, 22)],
                &[10],
                &[0]
            ),
            [(1, 10, None)]
        );
        // A new slot reported (a win) on another track still in the picture. A take.
        let won = Some(Custodian {
            number: 1,
            track: id(5),
            slot: SlotId {
                track: id(5),
                index: 0,
            },
        });
        assert_eq!(
            takes(&[shown(10, 22)], &[won], &[1, 10], &[]),
            [(1, 1, None)]
        );
    }

    /// `custody_takes` alone for the two limits below, every drone heard on the tick before: each take as (drone, number,
    /// previous holder). A custodian reports slot 0 of its own track 1.48 unless it says otherwise.
    fn limit_takes(
        before: &[Option<Custodian>],
        now: &[Option<Custodian>],
        live: &[u32],
    ) -> Vec<(NodeId, u32, Option<NodeId>)> {
        (custody_takes(before, now, |n| live.contains(&n), |_| true))
            .map(|k| match k {
                EventKind::Custody {
                    drone,
                    number: Some(n),
                    from,
                    ..
                } => (drone, n, from),
                other => panic!("{other:?}"),
            })
            .collect()
    }

    /// A custodian shown on operator track `seq` numbered `number`, reporting slot 0 of track 1.48.
    fn on_slot_48(number: u32, seq: u32) -> Option<Custodian> {
        let id = |seq| TrackId { origin: 1, seq };
        Some(Custodian {
            number,
            track: id(seq),
            slot: SlotId {
                track: id(48),
                index: 0,
            },
        })
    }

    #[test]
    fn a_limit_a_handover_on_the_tick_its_tracks_number_merges_logs_two_plain_takes() {
        // A limit of the keyed rule, pinned as it is (engine re-review n-1; the controller's ruling: a limit, not a fix). The
        // previous holder is looked for on the taker's number on the tick before, and on a merge's tick the tick before held
        // the retired number, not the survivor's. D1 reports the slot on T010; T010 merges into T012 as D2 takes that slot,
        // D1 still reporting it (make-before-break). The log shows D1's renumber onto T012 and "D2 took T012", neither
        // naming a previous holder, where a handover from D1 to D2 happened. Carrying the tick before through the step's
        // renames would name D1. Counted at full length in measurements.md (Task 15, "Two limits of the keyed rule").
        assert_eq!(
            limit_takes(
                &[on_slot_48(10, 22), None],
                &[on_slot_48(12, 30), on_slot_48(12, 30)],
                &[12]
            ),
            [(1, 12, None), (2, 12, None)]
        );
    }

    #[test]
    fn a_limit_a_re_match_onto_a_neighbour_as_its_number_merges_away_is_logged_as_a_renumber_take()
    {
        // A limit of the link-move filter, pinned as it is (engine re-review n-2; the controller's ruling: a limit, not a
        // fix). The filter asks whether the drone's old number is still in the picture, not whether its new number is the
        // old one's successor. D1 reports the slot on T010; T010 merges into T012, but on the same tick the station's match
        // moves D1's unchanged report onto the neighbour T007. The log shows "D1 took T007", a renumber naming no previous
        // holder, though D1 reported nothing new. Telling a successor from a neighbour would need the step's renames.
        // Counted at full length in measurements.md (Task 15, "Two limits of the keyed rule").
        assert_eq!(
            limit_takes(&[on_slot_48(10, 22)], &[on_slot_48(7, 7)], &[7, 12]),
            [(1, 7, None)]
        );
    }

    #[test]
    fn cut_offs_cut_drones_are_never_named_for_takes_no_heartbeat_reported() {
        // Review I-1's leak in the plain test run: Cut Off seed 1 with its cut moved from 300 s to 60 s, the same drones
        // (D36 to D50) for the same 120 s, run to tick 700. The mechanism is Cut Off's own: the cut drones stop hearing their
        // teammates, see their 5 s leases lapse, and take those slots on the tick the station's 5 s contact rule last hears
        // them, so no heartbeat ever reports the takes. The cut moves only so that a debug run takes seconds; the scenario at
        // full length is `the_log_names_no_take_the_station_never_heard_at_cut_off_or_on_valley_watch_radio` (ignored, for a
        // release build). Before the fix, the log named 10 such takes, at ticks 640 to 648. Since claims are resolved by
        // position (v0.3.2) the cut drones take 7 slots there, where they took 10: fewer of them take a vehicle another
        // cut drone holds under another name.
        let mut b = (*committed("cut-off")).clone();
        let cut = &mut b.scenario.link_cuts[0];
        (cut.from_s, cut.to_s) = (60.0, 180.0);
        b.validate().unwrap();
        let mut s = Sim::new(Arc::new(b), 1);
        let c = check_log(&mut s, 700);
        // The premise: the cut drones win slots as their leases lapse, ticks 640 to 648.
        let lapsed: Vec<&(u64, NodeId, Option<NodeId>)> = (c.wins.iter())
            .filter(|w| (36..=50).contains(&w.1) && (640..=648).contains(&w.0))
            .collect();
        assert!(lapsed.len() >= 7, "{lapsed:?}");
        assert!(
            c.sound() && c.never.is_empty(),
            "{} logged, not shown on their tick {:?}, never heard {:?}, wrong previous holder {:?}, missed {:?}",
            c.logged,
            c.unshown,
            c.never,
            c.wrong_from,
            c.missed
        );
    }

    #[test]
    fn the_logs_takes_regenerate_identically_after_a_restore_on_or_before_a_takes_tick() {
        // The takes' "before" (`custody_before`) is a cache, not state: `load_snapshot` rebuilds it from the restored fleet
        // entries, operator picture and ledger. Crossing seed 1 (ideal) and the cut world, seed 2 (radio): a snapshot on the
        // tick of the first handoff (Crossing's) or the first take (the cut world names no handoff in its first 700 ticks),
        // and of the first take on a regain (the cut world's D6 at 505), and on the tick before each, is loaded into a sim
        // already run past it (a backward seek) and replayed for 15 s: the log is the straight run's, event for event, and so
        // is the restored cache.
        const END: u64 = 700;
        const WINDOW: u64 = 150;
        for name in ["Crossing", "the cut world"] {
            let make = || match name {
                "Crossing" => custody_sim(1),
                _ => Sim::new(cut_world(), 2),
            };
            // The straight run's events by tick, and the ticks to restore at.
            let mut a = make();
            let mut by_tick = vec![Vec::new()];
            for _ in 0..END {
                a.step();
                by_tick.push(a.drain_events());
            }
            let first = |p: &dyn Fn(&[Event]) -> bool| {
                (by_tick.iter().position(|e| p(e)))
                    .unwrap_or_else(|| panic!("{name}: no such tick")) as u64
            };
            let take = if name == "Crossing" {
                first(&|e| {
                    e.iter()
                        .any(|e| matches!(e.kind, EventKind::Custody { from: Some(_), .. }))
                })
            } else {
                first(&|e| {
                    e.iter()
                        .any(|e| matches!(e.kind, EventKind::Custody { .. }))
                })
            };
            let mut at = vec![take - 1, take];
            if name == "the cut world" {
                let regain = first(&|e| {
                    e.iter().any(|x| match x.kind {
                        EventKind::ContactRegained { drone, .. } => (e.iter()).any(
                            |y| matches!(y.kind, EventKind::Custody { drone: d, .. } if d == drone),
                        ),
                        _ => false,
                    })
                });
                assert_eq!(regain, 505, "{name}: D6's take on its regain");
                at.extend([regain - 1, regain]);
            }
            // Snapshots and caches at those ticks, from a second straight run.
            let mut a = make();
            let mut snaps = Vec::new();
            while a.tick() < END {
                a.step();
                a.drain_events();
                if at.contains(&a.tick()) {
                    snaps.push((a.tick(), a.snapshot(), a.custody_before.clone()));
                }
            }
            let mut b = make();
            for _ in 0..END {
                b.step();
            }
            b.drain_events();
            for (t, snap, cache) in snaps.iter().rev() {
                b.load_snapshot(snap).unwrap();
                assert_eq!(
                    &b.custody_before, cache,
                    "{name}: the cache restored at {t}"
                );
                let mut got = Vec::new();
                while b.tick() < t + WINDOW {
                    b.step();
                    got.extend(b.drain_events());
                }
                let want = by_tick[*t as usize + 1..=(t + WINDOW) as usize].concat();
                // Restored on the tick before a take, the replay's first tick logs it; restored on its tick, the replay must
                // not log it again.
                let next =
                    |e: &Event| e.tick == t + 1 && matches!(e.kind, EventKind::Custody { .. });
                assert!(
                    !at.contains(&(t + 1)) || want.iter().any(next),
                    "{name}: a take on the tick after {t}"
                );
                assert_eq!(got, want, "{name}: the log after a restore at {t}");
            }
        }
    }
    #[test]
    fn heartbeats_report_the_intent_version_their_value_and_no_climb() {
        let mut s = custody_sim(1);
        s.apply(watch_area()).unwrap();
        for _ in 0..300 {
            s.step();
        }
        for (id, e) in s.station_fleet() {
            assert_eq!((e.intent_version, e.climbed), (1, false), "D{id}");
            assert!(e.value.is_finite() && e.value >= 0.0, "D{id}: {}", e.value);
        }
        assert!(
            s.station_fleet().values().any(|e| e.value > 0.0),
            "the chosen option's score"
        );
    }

    #[test]
    fn a_guard_is_reported_in_the_drones_next_heartbeat_and_only_there() {
        // Launched 1 m above the ground and climbing at most 0.2 m/s, as the log's guard test is, so the guard acts.
        let mut b = test_ridges_bundle();
        b.scenario.drone.search_agl = 1.0;
        b.scenario.drone.max_climb = 0.2;
        let mut s = Sim::new(Arc::new(b), 7);
        let (mut guards, mut beats) = (
            Vec::<(NodeId, u64)>::new(),
            Vec::<(NodeId, u64, bool)>::new(),
        );
        let mut last: BTreeMap<NodeId, u64> = BTreeMap::new();
        for _ in 0..3000 {
            s.step();
            for e in s.drain_unfiltered_guards() {
                if let EventKind::ClearanceGuard { drone } = e.kind {
                    guards.push((drone, e.tick));
                }
            }
            for (&id, e) in s.station_fleet() {
                if last.insert(id, e.reported_tick) != Some(e.reported_tick) {
                    beats.push((id, e.reported_tick, e.guarded));
                }
            }
        }
        assert!(
            !guards.is_empty(),
            "Test Ridges' drones meet the terrain guard"
        );
        assert!(beats.iter().any(|b| b.2), "some heartbeat reports a guard");
        // A heartbeat sent at s reports a guard exactly when one acted on its drone after its previous heartbeat, at p:
        // the guard of step 2 at tick t reaches the view of step 5 at t, so p < t <= s.
        let mut prev: BTreeMap<NodeId, u64> = BTreeMap::new();
        for &(id, sent, flag) in &beats {
            let p = prev.insert(id, sent).unwrap_or(0);
            let expected = guards.iter().any(|&(d, t)| d == id && p < t && t <= sent);
            assert_eq!(flag, expected, "D{id}'s heartbeat at {sent}");
        }
    }
}

#[cfg(test)]
mod central_tests;
#[cfg(test)]
mod heal_console_tests;
#[cfg(test)]
mod radio_event_tests;
