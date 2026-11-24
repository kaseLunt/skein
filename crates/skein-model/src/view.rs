//! The information boundary. Decision code receives only these views and writes only intents.

use crate::geom::{Vec2, Vec3};
use crate::mission::{CellGrid, MissionArea, SearchCell, search_cells};
use crate::msg::{Dest, Message, NodeId, OperatorInput, PatrolArea, Payload, SlotId, TrackId};
use crate::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use crate::radio::RadioParams;
use crate::radio_observation::RadioObservation;
use crate::rng::{AgentKey, AgentRng};
use crate::roads::RoadGraph;
use crate::sensor::Detection;
use crate::terrain::Terrain;
use serde::{Deserialize, Serialize};

/// Knowledge every participant holds before the mission: the terrain and the road network.
#[derive(Clone, Copy)]
pub struct PublicMap<'a> {
    pub terrain: &'a Terrain,
    pub roads: &'a RoadGraph,
}

/// Public mission data: the ground station, the mission areas with their priorities (spec §5.5)
/// and the search grid over the tile (§6.4).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MissionPublic {
    pub ground_station: Vec2,
    pub initial_patrol: PatrolArea,
    pub areas: Vec<MissionArea>,
    pub grid: CellGrid,
    /// The grid cells inside mission areas, with their priority, in cell order.
    pub search_cells: Vec<SearchCell>,
}

impl MissionPublic {
    pub fn new(
        ground_station: Vec2,
        initial_patrol: PatrolArea,
        areas: Vec<MissionArea>,
        grid: CellGrid,
    ) -> Self {
        let search_cells = search_cells(&grid, &areas);
        Self {
            ground_station,
            initial_patrol,
            areas,
            grid,
            search_cells,
        }
    }
}

/// A drone's own navigation solution. M0 fills it from truth; M4 adds drift and GPS denial.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct NavState {
    pub pos: Vec3,
    pub vel: Vec3,
}

/// Everything a drone's decision may use.
pub struct LocalView<'a> {
    pub tick: u64,
    pub dt: f64,
    pub id: NodeId,
    pub nav: NavState,
    /// Whether this drone's own flight controller's terrain guard acted during this tick's flight (step 2): own state,
    /// as `nav` is, never world truth about anything else.
    pub guarded: bool,
    /// Messages delivered to this drone this tick.
    pub inbox: &'a [Message],
    /// This drone's own detections this tick, in position order (spec §6.1).
    pub observations: &'a [Detection],
    pub map: PublicMap<'a>,
    pub mission: &'a MissionPublic,
    pub params: &'a DroneParams,
    pub sensor: &'a SensorParams,
    pub tracking: &'a TrackingParams,
    pub search: &'a SearchParams,
    pub custody: &'a CustodyParams,
    /// This node's own radio type parameters and measured sensor output, never true links.
    pub radio: &'a RadioParams,
    pub radio_observation: Option<&'a RadioObservation>,
    pub rng_key: AgentKey,
}

impl LocalView<'_> {
    /// This drone's randomness for this tick.
    pub fn rng(&self) -> AgentRng {
        AgentRng::new(self.rng_key, self.tick)
    }

    /// Whether this tick is this drone's turn in a cycle of `period` ticks, staggered by id so
    /// the fleet's periodic work spreads evenly over the ticks.
    pub fn on_phase(&self, period: u64) -> bool {
        (self.tick + u64::from(self.id)).is_multiple_of(period.max(1))
    }
}

/// Horizontal goal, height above ground and speed for the flight controller.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct MotionCommand {
    pub goal: Vec2,
    pub agl: f64,
    pub speed: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Activity {
    #[default]
    Idle,
    Patrol,
    /// Flying to a stale grid cell (spec §6.4).
    Search,
    /// Holding a custody slot (spec §6.5).
    Custody,
    /// Outbid, still watching until the new custodian reports (make-before-break, spec §6.6).
    Handover,
}

/// The most recent reason the activity changed (spec §6.7).
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub enum Reason {
    #[default]
    None,
    Started,
    ReachedWaypoint,
    NewPatrolArea,
    /// Search: the goal cell was observed, by this drone or a teammate, after it was chosen.
    ReachedCell,
    /// Search: another cell scored `reselect_ratio` times higher than the goal.
    BetterCell,
    /// Custody: this drone's claim won `slot`, displacing `from` when another drone held it.
    Won {
        slot: SlotId,
        from: Option<NodeId>,
    },
    /// Custody: a higher claim by `by` displaced this drone's. `los_loss_s` is when line of sight
    /// from here to the forecast path was predicted lost, if within the horizon.
    Outbid {
        by: NodeId,
        los_loss_s: Option<f64>,
    },
    /// Handover complete: the new custodian reported a contributing detection.
    HandedOver {
        to: NodeId,
    },
    /// The new custodian did not report within the handover timeout.
    HandoverTimedOut {
        to: NodeId,
    },
    /// The winning claim on the slot was not refreshed within the lease.
    LeaseExpired {
        slot: SlotId,
    },
    /// The held track is no longer among this drone's tracks.
    TrackLost,
    /// The track's slot count no longer reaches this slot's index: it left the mission area
    /// whose priority gave it a second slot (spec §6.5).
    SlotRetired {
        slot: SlotId,
    },
}

/// One option a drone weighed at its latest allocation round, with its score breakdown.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum Alternative {
    /// Hold a custody slot: `score = priority × visibility × travel × (1 + continuity)`.
    Hold {
        slot: SlotId,
        priority: f64,
        /// Range-weighted fraction of the forecast path the best observation point would see.
        visibility: f64,
        travel: f64,
        continuity: f64,
        score: f64,
    },
    /// Search a cell: `score = urgency × priority ÷ travel_cost × penalty`, where urgency is
    /// `s / (s + search.staleness_half_s)` for staleness `s`, and 1 for a cell never observed.
    Search {
        cell: u32,
        priority: f64,
        /// Seconds since the cell was last observed; `None` if it never was.
        staleness_s: Option<f64>,
        travel_cost: f64,
        /// 1, or the teammate factor when a teammate's search goal is near.
        penalty: f64,
        score: f64,
    },
}

impl Alternative {
    pub fn score(&self) -> f64 {
        match self {
            Self::Hold { score, .. } | Self::Search { score, .. } => *score,
        }
    }
}

/// A winning claim as a drone's decision record lists it: who holds the slot, at what bid, claimed when. `slot` is
/// the drone's own name for it: the track of its own that the claim resolved to (M2 spec §5.2) with the claim's
/// index, or the claimant's name where the claim resolved to no track of this drone's. The claim's position stays
/// in the auction (`msg::Claim`): the card needs none.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct ClaimRow {
    pub holder: NodeId,
    pub slot: Option<SlotId>,
    pub bid: f64,
    pub tick: u64,
}

/// Why a drone is doing what it is doing (spec §6.7). Powers the "why?" panel.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DecisionRecord {
    pub activity: Activity,
    /// Where the drone is flying: a patrol waypoint, a search cell's center or an observation
    /// point.
    pub target: Option<Vec2>,
    /// The custody slot held, or being handed over.
    pub slot: Option<SlotId>,
    pub reason: Reason,
    pub last_change_tick: u64,
    /// The options weighed at the latest allocation round, best first, at most three: the option
    /// chosen, the best slot on another track and the best search cell other than the chosen
    /// one. Slot scores are this drone's bids without the auction's thresholds, so a slot it could
    /// not win still shows its score; the decision itself prunes them.
    pub alternatives: Vec<Alternative>,
    /// The index in `alternatives` of the option the drone is carrying out: the slot it holds or
    /// hands over, or its search goal. `None` before the first round, or when it has neither.
    pub chosen: Option<u8>,
    /// The winning claims this drone knows, in slot order, each slot under this drone's own name for it.
    pub claims: Vec<ClaimRow>,
    /// Normalized innovation squared of the held track's latest own update.
    pub nis: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Outgoing {
    pub to: Dest,
    pub payload: Payload,
}

/// What another node's reference to a track resolved to among the reader's own tracks (M2 spec §5.2;
/// `skein_autonomy::resolve` holds the rule).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Resolved {
    /// The reader's own track of this identity.
    Track(TrackId),
    /// No track of the reader's, and none of them bears the reference's name: it stands under that name, as in M1.
    Unknown,
    /// No track of the reader's, though one bears the reference's name: the reference is about another vehicle than
    /// that track's, and is set against none.
    Elsewhere,
}

/// One claim of another drone's as a drone's allocation round read it: the claim, by its holder and the tick it was
/// made on, the identity it names, and what that resolved to. A round lists every one it read, for the evaluator to
/// set against the truth. No decision reads the list.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Resolution {
    pub holder: NodeId,
    pub tick: u64,
    pub named: TrackId,
    pub to: Resolved,
}

/// A drone's outputs for one tick.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Intents {
    pub motion: Option<MotionCommand>,
    pub outbox: Vec<Outgoing>,
    pub record: DecisionRecord,
    /// On the tick of an allocation round, each claim of another drone's that the round read (`Resolution`); empty
    /// on every other tick.
    pub resolutions: Vec<Resolution>,
}

impl Intents {
    pub fn clear(&mut self) {
        self.motion = None;
        self.outbox.clear();
        self.record = DecisionRecord::default();
        self.resolutions.clear();
    }
}

/// Everything the ground station may use.
pub struct StationView<'a> {
    pub tick: u64,
    pub dt: f64,
    pub inbox: &'a [Message],
    /// Operator inputs applied this tick, in order.
    pub operator_inputs: &'a [OperatorInput],
    pub map: PublicMap<'a>,
    pub mission: &'a MissionPublic,
    pub tracking: &'a TrackingParams,
    /// The radio's parameters (M2 spec §10): the station's own type parameters, with which it
    /// predicts links between silent drones' last reports. Public parameters only: never the
    /// engine's links, components or cuts.
    pub radio: &'a RadioParams,
    pub radio_observation: Option<&'a RadioObservation>,
    /// The station's own antenna height above the ground, m, mast or not (M2 spec §10; M2a's R7 deferred it to its first
    /// user, the climbers' own-link check, §7.3).
    pub antenna_m: f64,
    /// The fleet's type parameters, as every drone's view holds them: public data, known before the mission. Read by the
    /// central comparison arm alone, where the station scores a drone on a custody slot as the drone itself would
    /// (design note `2026-11-22-why-decentralized`). Never a drone's state: that reaches the station by heartbeat only.
    pub drone: &'a DroneParams,
    pub sensor: &'a SensorParams,
    pub custody: &'a CustodyParams,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct StationIntents {
    pub outbox: Vec<Outgoing>,
}
