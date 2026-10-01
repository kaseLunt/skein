//! The ground station: builds the operator's picture of its own fleet from heartbeats, fuses the
//! drones' track reports into the operator picture (M1a) and relays operator intent to the fleet:
//! patrol areas (M0), and priority watch areas and high-priority tracks (M1c), which it keeps as
//! one `MissionIntent` and broadcasts whole whenever it changes.

use crate::ledger::PictureLedger;
use crate::track::{Perception, Track};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::mission::MissionIntent;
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
    picture: Perception,
    intent: MissionIntent,
    /// The operator view's numbers, last measured positions and trails (M1.5 notes §2.1); no
    /// decision reads it.
    ledger: PictureLedger,
}

impl StationBrain {
    pub fn fleet(&self) -> &BTreeMap<NodeId, FleetEntry> {
        &self.fleet
    }

    /// The operator picture: the station's fused tracks, in identity order (spec §6.3).
    pub fn picture(&self) -> &[Track] {
        self.picture.tracks()
    }

    /// The operator picture's identity changes during the latest step, in order: `(old, new)`.
    pub fn picture_renames(&self) -> &[(skein_model::msg::TrackId, skein_model::msg::TrackId)] {
        self.picture.renames()
    }

    /// The operator's intent as the station last broadcast it.
    pub fn intent(&self) -> &MissionIntent {
        &self.intent
    }

    /// The operator view's bookkeeping: station numbers, last measured positions and trails.
    pub fn ledger(&self) -> &PictureLedger {
        &self.ledger
    }

    /// Test hook: the engine's `the_ledger_is_bookkeeping_only` clears it after every step. It is
    /// compiled only into tests (this crate's, or with the `test-hooks` feature, which only
    /// skein-engine's dev-dependencies enable). Never call it on a seek or a branch: numbering
    /// would restart, and numbers already shown would name other tracks.
    #[cfg(any(test, feature = "test-hooks"))]
    #[doc(hidden)]
    pub fn clear_ledger(&mut self) {
        self.ledger = PictureLedger::default();
    }

    pub fn decide(&mut self, view: &StationView<'_>, out: &mut StationIntents) {
        self.picture.step_station(view);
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
        let before = self.intent.clone();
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
                OperatorInput::AddWatchArea(area) => self.intent.areas.push(area.clone()),
                OperatorInput::SetTrackPriority { track, high } => {
                    self.intent.set_high(*track, *high);
                }
            }
        }
        self.follow_picture();
        if self.intent != before {
            self.intent.version = before.version + 1;
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::Intent(self.intent.clone()),
            });
        }
        // Last, and read by nothing above: the operator view's bookkeeping.
        self.ledger
            .update(view.tick, self.picture.tracks(), self.picture.renames());
    }

    /// High priority follows a track through this step's renames in the operator picture, and
    /// ends when the picture drops the track. Inputs are applied first, so an input naming a track
    /// that this step renamed follows it too.
    fn follow_picture(&mut self) {
        let mut high = std::mem::take(&mut self.intent.high);
        for &(old, new) in self.picture.renames() {
            for id in &mut high {
                if *id == old {
                    *id = new;
                }
            }
        }
        high.retain(|id| self.picture.track(*id).is_some());
        for id in high {
            self.intent.set_high(id, true);
        }
    }
}
