//! The information boundary. Decision code receives only these views and writes only intents.

use crate::geom::{Vec2, Vec3};
use crate::msg::{Dest, Message, NodeId, OperatorInput, PatrolArea, Payload};
use crate::params::{DroneParams, SensorParams, TrackingParams};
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

/// Public mission data.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MissionPublic {
    pub ground_station: Vec2,
    pub initial_patrol: PatrolArea,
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
    /// Messages delivered to this drone this tick.
    pub inbox: &'a [Message],
    /// This drone's own detections this tick, in position order (spec §6.1).
    pub observations: &'a [Detection],
    pub map: PublicMap<'a>,
    pub mission: &'a MissionPublic,
    pub params: &'a DroneParams,
    pub sensor: &'a SensorParams,
    pub tracking: &'a TrackingParams,
    pub rng_key: AgentKey,
}

impl LocalView<'_> {
    /// This drone's randomness for this tick.
    pub fn rng(&self) -> AgentRng {
        AgentRng::new(self.rng_key, self.tick)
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
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Reason {
    #[default]
    None,
    Started,
    ReachedWaypoint,
    NewPatrolArea,
}

/// Why a drone is doing what it is doing. Powers the "why?" panel.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DecisionRecord {
    pub activity: Activity,
    pub target: Option<Vec2>,
    pub reason: Reason,
    pub last_change_tick: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Outgoing {
    pub to: Dest,
    pub payload: Payload,
}

/// A drone's outputs for one tick.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Intents {
    pub motion: Option<MotionCommand>,
    pub outbox: Vec<Outgoing>,
    pub record: DecisionRecord,
}

impl Intents {
    pub fn clear(&mut self) {
        self.motion = None;
        self.outbox.clear();
        self.record = DecisionRecord::default();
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
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct StationIntents {
    pub outbox: Vec<Outgoing>,
}
