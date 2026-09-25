//! Messages between participants and operator inputs. All information moves as messages.

use crate::geom::{Vec2, Vec3};
use serde::{Deserialize, Serialize};

pub type NodeId = u32;

/// The ground station is node 0; drones are nodes 1..=N.
pub const GROUND_STATION: NodeId = 0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Dest {
    Broadcast,
    Node(NodeId),
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct PatrolArea {
    pub center: Vec2,
    pub radius: f64,
}

/// A track's identity: the node that created it and that node's sequence number. The derived
/// order compares `origin`, then `seq`; when two tracks merge, the lower identity survives
/// (spec §6.3).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct TrackId {
    pub origin: NodeId,
    pub seq: u32,
}

/// One node's estimate of one track (spec §6.3).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TrackReport {
    pub id: TrackId,
    /// `[e, n, ve, vn]` at the enclosing message's `sent_tick`, m and m/s.
    pub state: [f64; 4],
    /// Covariance of `state`.
    pub cov: [[f64; 4]; 4],
    /// Tick of the latest measurement that contributed to the estimate.
    pub meas_tick: u64,
    /// The drone whose tracker produced the estimate.
    pub source: NodeId,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Payload {
    /// A drone's own-state report at 1 Hz. The operator's picture of its fleet comes only from these.
    Heartbeat { pos: Vec3, vel: Vec3 },
    /// Operator intent relayed by the ground station. Higher `seq` supersedes lower.
    PatrolArea { area: PatrolArea, seq: u64 },
    /// A confirmed track, broadcast at 2 Hz by drones that are observing it.
    TrackReport(TrackReport),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Message {
    pub from: NodeId,
    pub to: Dest,
    pub sent_tick: u64,
    pub payload: Payload,
}

/// Operator commands. Serialized as serde's externally tagged JSON, which the web app mirrors:
/// `{"SetPatrolArea":{"center":{"e":1.0,"n":2.0},"radius":3.0}}`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum OperatorInput {
    SetPatrolArea(PatrolArea),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ScheduledInput {
    pub tick: u64,
    pub input: OperatorInput,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn operator_input_json_is_the_web_contract() {
        let input = OperatorInput::SetPatrolArea(PatrolArea {
            center: Vec2::new(1.0, 2.0),
            radius: 3.0,
        });
        assert_eq!(
            serde_json::to_string(&input).unwrap(),
            r#"{"SetPatrolArea":{"center":{"e":1.0,"n":2.0},"radius":3.0}}"#
        );
        let parsed: OperatorInput =
            serde_json::from_str(r#"{"SetPatrolArea":{"center":{"e":1,"n":2},"radius":3}}"#)
                .unwrap();
        assert_eq!(parsed, input);
    }

    #[test]
    fn track_ids_order_by_origin_then_sequence() {
        let id = |origin, seq| TrackId { origin, seq };
        assert!(id(1, 9) < id(2, 0));
        assert!(id(2, 0) < id(2, 1));
        assert_eq!(id(3, 4).min(id(3, 2)), id(3, 2));
    }

    #[test]
    fn a_track_report_survives_a_round_trip() {
        let report = TrackReport {
            id: TrackId { origin: 7, seq: 3 },
            state: [1.0, 2.0, 3.0, 4.0],
            cov: [
                [4.0, 0.0, 1.0, 0.0],
                [0.0, 4.0, 0.0, 1.0],
                [1.0, 0.0, 2.0, 0.0],
                [0.0, 1.0, 0.0, 2.0],
            ],
            meas_tick: 99,
            source: 7,
        };
        let msg = Message {
            from: 7,
            to: Dest::Broadcast,
            sent_tick: 100,
            payload: Payload::TrackReport(report),
        };
        let json = serde_json::to_string(&msg).unwrap();
        assert_eq!(serde_json::from_str::<Message>(&json).unwrap(), msg);
    }
}
