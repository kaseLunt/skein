//! The ground station: builds the operator's picture of its own fleet from heartbeats, fuses the
//! drones' track reports into the operator picture (M1a) and relays operator intent to the fleet:
//! patrol areas (M0), and priority watch areas and high-priority tracks (M1c), which it keeps as
//! one `MissionIntent` and broadcasts whole whenever it changes. Since M2a it heartbeats at 1 Hz,
//! so each drone can tell how recently it heard the station.

use crate::patrol::HEARTBEAT_PERIOD_TICKS;
use crate::track::{Perception, Track};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::mission::MissionIntent;
use skein_model::msg::{Dest, GROUND_STATION, Heartbeat, Held, NodeId, OperatorInput, Payload};
use skein_model::view::{Activity, Outgoing, StationIntents, StationView};
use std::collections::BTreeMap;

/// The latest heartbeat received from one drone: its navigation state at `reported_tick` (the
/// heartbeat's `sent_tick`), what it was doing, the slot it held and what it had heard from the
/// station, all as the drone reported them.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct FleetEntry {
    pub pos: Vec3,
    pub vel: Vec3,
    pub reported_tick: u64,
    pub activity: Activity,
    pub held: Option<Held>,
    pub heard_station: Option<u64>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StationBrain {
    fleet: BTreeMap<NodeId, FleetEntry>,
    patrol_seq: u64,
    picture: Perception,
    intent: MissionIntent,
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

    pub fn decide(&mut self, view: &StationView<'_>, out: &mut StationIntents) {
        self.picture.step_station(view);
        for msg in view.inbox {
            if let Payload::Heartbeat(hb) = &msg.payload
                && msg.from != GROUND_STATION
                && self
                    .fleet
                    .get(&msg.from)
                    .is_none_or(|e| msg.sent_tick >= e.reported_tick)
            {
                let entry = FleetEntry {
                    pos: hb.pos,
                    vel: hb.vel,
                    reported_tick: msg.sent_tick,
                    activity: hb.activity,
                    held: hb.held,
                    heard_station: hb.heard_station,
                };
                self.fleet.insert(msg.from, entry);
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
        // The station heartbeats at 1 Hz on node 0's phase, so a connected drone's `heard_station`
        // is at most about 1 s old (M2 spec §4.1, D4). It reports the station's ground position,
        // not its antenna's: the antenna height waits for ruling R7.
        if view.tick.is_multiple_of(HEARTBEAT_PERIOD_TICKS) {
            let gs = view.mission.ground_station;
            let hb = Heartbeat {
                pos: gs.with_up(view.map.terrain.height_at(gs)),
                vel: Vec3::ZERO,
                activity: Activity::Idle,
                held: None,
                heard_station: None,
            };
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::Heartbeat(hb),
            });
        }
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
