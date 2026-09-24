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

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Payload {
    /// A drone's own-state report at 1 Hz. The operator's picture of its fleet comes only from these.
    Heartbeat { pos: Vec3, vel: Vec3 },
    /// Operator intent relayed by the ground station. Higher `seq` supersedes lower.
    PatrolArea { area: PatrolArea, seq: u64 },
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
}
