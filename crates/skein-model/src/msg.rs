//! Messages between participants and operator inputs. All information moves as messages.

use crate::geom::{Vec2, Vec3};
use crate::mission::{MissionArea, MissionIntent};
use crate::radio_observation::RadioReport;
use crate::view::Activity;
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

/// One custody slot (spec §6.5): slot `index` of track `track`. Every confirmed track has slot 0;
/// a high-priority track also has slot 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct SlotId {
    pub track: TrackId,
    pub index: u8,
}

/// What a claim is on (M2 spec §5.2): a custody slot under the claimant's own name for its track, and the claimant's
/// own estimate of that track's position at the claim's tick. Names diverge between drones, so a receiver resolves the
/// two to one of its own tracks (`skein_autonomy::resolve`). The position costs 16 bytes on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Claimed {
    pub slot: SlotId,
    pub pos: Vec2,
}

/// A drone's latest claim in the custody auction: the slot it bids for or holds, where it holds that slot's track,
/// and its bid, stamped with the tick it made the claim. `on: None` withdraws every earlier claim, and carries no
/// position. A claim is stored and passed on as its claimant made it.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Claim {
    pub holder: NodeId,
    pub on: Option<Claimed>,
    pub bid: f64,
    pub tick: u64,
}

impl Claim {
    /// The slot claimed, under the claimant's name for its track.
    pub fn slot(&self) -> Option<SlotId> {
        self.on.map(|c| c.slot)
    }
}

/// The custody slot a drone holds or hands over, as its heartbeat reports it (M2 spec §4.1). `pos`
/// is the drone's own estimate of the track's position at the heartbeat's tick; `handover` is true
/// while it hands the slot over.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Held {
    pub slot: SlotId,
    pub pos: Vec2,
    pub handover: bool,
}

/// A node's own-state report at 1 Hz (M2 spec §4.1). The station's picture of its fleet comes only
/// from these. `heard_station` is the `sent_tick` of the newest message this node has received from
/// the ground station.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Heartbeat {
    pub pos: Vec3,
    pub vel: Vec3,
    pub activity: Activity,
    pub held: Option<Held>,
    pub heard_station: Option<u64>,
    /// M2c: the newest operator-intent version this node holds (M2 spec §4.1, §4.2); 0 before any.
    pub intent_version: u32,
    /// M2c: climbed to relay (§7.4).
    pub climbed: bool,
    /// M2c: the current task's score, the option its decision record carries out (§7.4's ranking).
    pub value: f64,
    /// M2c: its flight controller's terrain guard acted since its previous heartbeat (a guard flag, U10's carry).
    pub guarded: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Payload {
    /// A node's own-state report at 1 Hz: every drone's, and since M2a the ground station's.
    Heartbeat(Heartbeat),
    /// Operator intent relayed by the ground station. Higher `seq` supersedes lower.
    PatrolArea { area: PatrolArea, seq: u64 },
    /// A confirmed track, broadcast at 2 Hz by its custodians and by drones observing a track
    /// nobody has claimed.
    TrackReport(TrackReport),
    /// Coverage gossip at 1 Hz (spec §6.4): the grid cells the sender observed at `tick`.
    Coverage { tick: u64, cells: Vec<u32> },
    /// Allocation gossip at 1 Hz (spec §6.5): the sender's own claim and the winning claims it
    /// knows, and the search goal it is flying to, if any.
    Allocation {
        claims: Vec<Claim>,
        search: Option<Vec2>,
    },
    /// The operator's intent, broadcast by the ground station whenever it changes (spec §7.5).
    Intent(MissionIntent),
    /// Radio-channel heartbeat extension. Appended so ideal messages keep their encoded bytes.
    RadioHeartbeat {
        heartbeat: Heartbeat,
        radio: RadioReport,
    },
    /// Coverage anti-entropy at 1 Hz (M2 spec §4.3): slice `index` of the sender's grid, `slice_len` contiguous cells, each
    /// cell's last-observed tick. Appended, so every earlier variant keeps its encoding.
    CoverageSlice { index: u8, seen: Vec<u32> },
    /// The station's relay plan (M2 spec §7.2): in M2c its release list only, the climbed drones it has released. M2e
    /// appends relay tasks and bridges. Appended, so every earlier variant keeps its encoding.
    RelayPlan(RelayPlan),
    /// The station's custody assignment, each second, in the central comparison arm only (design note
    /// `2026-11-22-why-decentralized`). Appended, so every earlier variant keeps its encoding.
    Assignment(Assignment),
}

/// One slot of a station's assignment: the drone that is to hold it, and the station's report of the slot's track when
/// the assignment was made, the report a teammate would send of it. By it a drone given a track it does not hold has
/// the track, and one that holds the vehicle under another identity learns the station's.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Assigned {
    pub slot: SlotId,
    pub holder: NodeId,
    pub report: TrackReport,
}

/// A station-authored custody assignment: the slots it gives, in slot order, and `idle`, ascending, the drones it
/// counted on and gave none. It covers the drones it names. A drone in neither list was not counted on (the station
/// does not hear it, or knows it cannot hear the station), and the assignment is not addressed to it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Assignment {
    pub slots: Vec<Assigned>,
    pub idle: Vec<NodeId>,
}

impl Assignment {
    /// Whether this assignment is addressed to drone `id`: it holds a slot in it, or is listed idle.
    pub fn covers(&self, id: NodeId) -> bool {
        self.slots.iter().any(|s| s.holder == id) || self.idle.contains(&id)
    }
}

/// A station-authored relay plan (§7.2, §7.3). `seq` rises whenever the release list changes.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RelayPlan {
    pub seq: u32,
    pub release: Vec<NodeId>,
}

impl Payload {
    pub fn heartbeat(&self) -> Option<&Heartbeat> {
        match self {
            Self::Heartbeat(heartbeat) | Self::RadioHeartbeat { heartbeat, .. } => Some(heartbeat),
            _ => None,
        }
    }

    pub fn radio_report(&self) -> Option<&RadioReport> {
        match self {
            Self::RadioHeartbeat { radio, .. } => Some(radio),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Message {
    pub from: NodeId,
    /// The sender's own message counter (M2 spec §4.1). With `from`, it names this message uniquely: a
    /// transport header every receiver sees, as a radio's frame counter is.
    pub seq: u32,
    pub to: Dest,
    pub sent_tick: u64,
    pub payload: Payload,
}

/// Operator commands. Serialized as serde's externally tagged JSON, which the web app mirrors:
/// `{"SetPatrolArea":{"center":{"e":1.0,"n":2.0},"radius":3.0}}`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum OperatorInput {
    SetPatrolArea(PatrolArea),
    /// Draw a priority watch area (spec §7.5): it joins the scenario's mission areas.
    AddWatchArea(MissionArea),
    /// Set or clear high priority for an operator track (spec §7.5): a high-priority track has two
    /// custody slots.
    SetTrackPriority {
        track: TrackId,
        high: bool,
    },
}

impl OperatorInput {
    /// Rejects an input the engine cannot apply, naming the field.
    pub fn validate(&self) -> Result<(), String> {
        match self {
            Self::SetPatrolArea(a) => {
                if a.center.e.is_finite()
                    && a.center.n.is_finite()
                    && a.radius.is_finite()
                    && a.radius > 0.0
                {
                    Ok(())
                } else {
                    Err("SetPatrolArea needs a finite center and a finite, positive radius".into())
                }
            }
            Self::AddWatchArea(area) => {
                if area.name.trim().is_empty() {
                    return Err("AddWatchArea.name must not be empty".into());
                }
                area.validate("AddWatchArea")
            }
            Self::SetTrackPriority { .. } => Ok(()),
        }
    }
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

    /// The engine reads JSON numbers with serde_json's default parse (no `float_roundtrip`): the
    /// digits as one integer, then one division by a power of ten. A coordinate of 17 significant
    /// digits can come back 1 ULP off, so the web app quantises drawn vertices to a centimetre,
    /// which this parse reads exactly, and matches its pending inputs within a micrometre.
    #[test]
    fn the_engine_reads_centimetre_vertices_exactly() {
        let read = |text: &str| serde_json::from_str::<f64>(text).unwrap();
        // A vertex as the pointer gives it, written by JavaScript's shortest round-trip form.
        assert_eq!(read("1008.6588373062195"), 1008.6588373062197);
        assert_ne!(read("1008.6588373062195"), 1008.6588373062195);
        // Every seventh centimetre from 1,000 m to 9,000 m, as JavaScript writes
        // `Math.round(v * 100) / 100` (serde_json writes the same shortest form).
        for cm in (100_000_u32..=900_000).step_by(7) {
            let v = f64::from(cm) / 100.0;
            assert_eq!(read(&serde_json::to_string(&v).unwrap()), v, "{v}");
        }
    }

    #[test]
    fn the_new_operator_inputs_are_the_web_contract_and_validate() {
        let area = OperatorInput::AddWatchArea(MissionArea {
            name: "Junction west".into(),
            priority: 2.0,
            polygon: vec![
                Vec2::new(0.0, 0.0),
                Vec2::new(10.0, 0.0),
                Vec2::new(10.0, 10.0),
            ],
        });
        assert_eq!(
            serde_json::to_string(&area).unwrap(),
            r#"{"AddWatchArea":{"name":"Junction west","priority":2.0,"polygon":[{"e":0.0,"n":0.0},{"e":10.0,"n":0.0},{"e":10.0,"n":10.0}]}}"#
        );
        let high = OperatorInput::SetTrackPriority {
            track: TrackId { origin: 3, seq: 1 },
            high: true,
        };
        assert_eq!(
            serde_json::to_string(&high).unwrap(),
            r#"{"SetTrackPriority":{"track":{"origin":3,"seq":1},"high":true}}"#
        );
        assert!(area.validate().is_ok() && high.validate().is_ok());
        let two = OperatorInput::AddWatchArea(MissionArea {
            name: "line".into(),
            priority: 1.0,
            polygon: vec![Vec2::new(0.0, 0.0), Vec2::new(1.0, 0.0)],
        });
        assert!(two.validate().unwrap_err().contains("AddWatchArea.polygon"));
        let unnamed = OperatorInput::AddWatchArea(MissionArea {
            name: " ".into(),
            priority: 1.0,
            polygon: vec![Vec2::ZERO, Vec2::new(1.0, 0.0), Vec2::new(0.0, 1.0)],
        });
        assert!(
            unnamed
                .validate()
                .unwrap_err()
                .contains("AddWatchArea.name")
        );
        let patrol = OperatorInput::SetPatrolArea(PatrolArea {
            center: Vec2::ZERO,
            radius: 0.0,
        });
        assert!(patrol.validate().is_err());
    }

    #[test]
    fn operator_inputs_are_bounded() {
        // JSON can carry a priority of 1.79e308; it would overflow a custodian's bid.
        let huge: OperatorInput = serde_json::from_str(
            r#"{"AddWatchArea":{"name":"All","priority":1.79e308,"polygon":[{"e":0.0,"n":0.0},{"e":10.0,"n":0.0},{"e":10.0,"n":10.0}]}}"#,
        )
        .unwrap();
        let err = huge.validate().unwrap_err();
        assert!(
            err.starts_with("AddWatchArea.priority must be in (0, 100], found 179"),
            "{err}"
        );
        // JSON cannot carry infinity, but a Rust caller can.
        for radius in [f64::INFINITY, f64::NAN, -1.0] {
            let patrol = OperatorInput::SetPatrolArea(PatrolArea {
                center: Vec2::ZERO,
                radius,
            });
            assert_eq!(
                patrol.validate().unwrap_err(),
                "SetPatrolArea needs a finite center and a finite, positive radius"
            );
        }
        let patrol = OperatorInput::SetPatrolArea(PatrolArea {
            center: Vec2::ZERO,
            radius: 1e6,
        });
        assert_eq!(patrol.validate(), Ok(()));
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
            seq: 41,
            to: Dest::Broadcast,
            sent_tick: 100,
            payload: Payload::TrackReport(report),
        };
        let json = serde_json::to_string(&msg).unwrap();
        assert_eq!(serde_json::from_str::<Message>(&json).unwrap(), msg);
    }

    #[test]
    fn a_heartbeat_survives_a_round_trip() {
        let msg = Message {
            from: 3,
            seq: 17,
            to: Dest::Broadcast,
            sent_tick: 41,
            payload: Payload::Heartbeat(Heartbeat {
                pos: Vec3::new(1.0, 2.0, 3.0),
                vel: Vec3::new(-4.0, 5.0, 0.0),
                activity: Activity::Handover,
                held: Some(Held {
                    slot: SlotId {
                        track: TrackId { origin: 2, seq: 9 },
                        index: 1,
                    },
                    pos: Vec2::new(10.0, 20.0),
                    handover: true,
                }),
                heard_station: Some(40),
                intent_version: 3,
                climbed: true,
                value: 0.75,
                guarded: true,
            }),
        };
        let json = serde_json::to_string(&msg).unwrap();
        assert_eq!(serde_json::from_str::<Message>(&json).unwrap(), msg);
    }

    #[test]
    fn slots_order_by_track_then_index() {
        let slot = |origin, seq, index| SlotId {
            track: TrackId { origin, seq },
            index,
        };
        assert!(slot(1, 0, 1) < slot(1, 1, 0));
        assert!(slot(1, 1, 0) < slot(1, 1, 1));
        assert!(slot(1, 9, 1) < slot(2, 0, 0));
    }

    #[test]
    fn gossip_messages_survive_a_round_trip() {
        let claim = Claim {
            holder: 4,
            on: Some(Claimed {
                slot: SlotId {
                    track: TrackId { origin: 2, seq: 7 },
                    index: 0,
                },
                pos: Vec2::new(1200.0, 3400.5),
            }),
            bid: 0.625,
            tick: 90,
        };
        assert_eq!(claim.slot(), claim.on.map(|c| c.slot));
        let withdrawn = Claim { on: None, ..claim };
        assert_eq!(withdrawn.slot(), None);
        for payload in [
            Payload::Coverage {
                tick: 90,
                cells: vec![3, 4, 5, 107],
            },
            Payload::Allocation {
                claims: vec![claim, withdrawn],
                search: Some(Vec2::new(150.0, 250.0)),
            },
        ] {
            let msg = Message {
                from: 4,
                seq: 300,
                to: Dest::Broadcast,
                sent_tick: 90,
                payload,
            };
            let json = serde_json::to_string(&msg).unwrap();
            assert_eq!(serde_json::from_str::<Message>(&json).unwrap(), msg);
        }
    }
}
