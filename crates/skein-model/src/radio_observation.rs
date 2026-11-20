//! A radio's own sensor observations, never the world sources or true links (M2 §6.4).

use crate::msg::NodeId;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct RadioMeasurement {
    pub tick: u64,
    pub noise_dbm: f64,
}

/// A transmitter heard by this receiver's link layer, irrespective of packet decoding errors.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct RadioNeighbor {
    pub node: NodeId,
    pub received_dbm: f64,
    pub heard_tick: u64,
}

/// The engine's radio sensor output: latest 1 Hz measurement and neighbors heard within 5 s.
/// Neighbor entries are sorted by node id. Repeated views of one measurement retain its tick.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RadioObservation {
    pub measurement: Option<RadioMeasurement>,
    pub neighbors: Vec<RadioNeighbor>,
}

/// What a node reports about its own radio. The level is the rounded minimum of three distinct
/// measurements, absent until all three exist. It is an observation, not an emitter estimate.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RadioReport {
    pub noise_dbm: Option<f64>,
    pub measured_tick: Option<u64>,
    /// Oldest of the three contributing measurements; absent until the robust level is ready.
    pub window_start_tick: Option<u64>,
    pub jammed: bool,
    pub neighbors: Vec<RadioNeighbor>,
}
