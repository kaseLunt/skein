//! M0 ground station: builds the operator's picture of its own fleet from heartbeats and relays
//! operator intent to the fleet.

use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::msg::{Dest, NodeId, OperatorInput, Payload};
use skein_model::view::{Outgoing, StationIntents, StationView};
use std::collections::BTreeMap;

/// The latest heartbeat received from one drone.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct FleetEntry {
    pub pos: Vec3,
    pub vel: Vec3,
    pub reported_tick: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StationBrain {
    fleet: BTreeMap<NodeId, FleetEntry>,
    patrol_seq: u64,
}

impl StationBrain {
    pub fn fleet(&self) -> &BTreeMap<NodeId, FleetEntry> {
        &self.fleet
    }

    pub fn decide(&mut self, view: &StationView<'_>, out: &mut StationIntents) {
        for msg in view.inbox {
            if let Payload::Heartbeat { pos, vel } = msg.payload
                && self
                    .fleet
                    .get(&msg.from)
                    .is_none_or(|e| msg.sent_tick >= e.reported_tick)
            {
                self.fleet.insert(
                    msg.from,
                    FleetEntry {
                        pos,
                        vel,
                        reported_tick: msg.sent_tick,
                    },
                );
            }
        }
        for input in view.operator_inputs {
            match input {
                OperatorInput::SetPatrolArea(area) => {
                    self.patrol_seq += 1;
                    out.outbox.push(Outgoing {
                        to: Dest::Broadcast,
                        payload: Payload::PatrolArea {
                            area: *area,
                            seq: self.patrol_seq,
                        },
                    });
                }
            }
        }
    }
}
