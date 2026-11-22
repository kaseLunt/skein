//! The ground station: builds the operator's picture of its own fleet from heartbeats, fuses the
//! drones' track reports into the operator picture (M1a) and relays operator intent to the fleet:
//! patrol areas (M0), and priority watch areas and high-priority tracks (M1c), which it keeps as
//! one `MissionIntent` and broadcasts whole whenever it changes, and since M2c every 10 s once an
//! order exists. Since M2a it heartbeats at 1 Hz, so each drone can tell how recently it heard the
//! station; and it knows which drones IT hears (`Contact`), grouping the silent ones by the links
//! the model predicts between their last reports (M2 spec §7.2, §9).

use crate::intent::REBROADCAST_TICKS;
use crate::ledger::PictureLedger;
use crate::patrol::HEARTBEAT_PERIOD_TICKS;
use crate::radio::{MeasuredRegion, REGION_CELL_M, RadioState};
use crate::release::{self, GROUPING_TICKS, Known, Releases};
use crate::track::{Perception, Track};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::mission::{CellGrid, MissionIntent};
use skein_model::msg::{Dest, GROUND_STATION, Heartbeat, Held, NodeId, OperatorInput, Payload};
use skein_model::params::{Allocation, TrackingParams};
use skein_model::radio;
use skein_model::radio_observation::RadioReport;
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
    /// As reported (§4.1, §7.4): the intent version the drone holds, whether it climbed to relay, the score of its task,
    /// and whether its terrain guard acted since its previous heartbeat.
    pub intent_version: u32,
    pub climbed: bool,
    pub value: f64,
    pub guarded: bool,
}

/// Whether THE STATION hears a drone (M2 spec §7.2): heard while the latest heartbeat it received
/// from the drone is at most `radio.contact_s` old, silent after. The station's own knowledge. The
/// other direction, what a drone has heard from the station, is `contact::StationContact`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Contact {
    Heard,
    Silent,
}

impl FleetEntry {
    /// A heard drone is deaf when its reported station contact is over 10 s old. Callers use
    /// this alongside `contact`: a silent drone is already out of contact.
    pub fn deaf(&self, now: u64, deaf_ticks: u64) -> bool {
        now.saturating_sub(self.heard_station.unwrap_or(0)) > deaf_ticks
    }

    /// Whether the station hears this drone at `now`: heard while `now - reported_tick` is at most
    /// `contact_ticks`, silent after. It reads only the report's tick, never the drone's link.
    pub fn contact(&self, now: u64, contact_ticks: u64) -> Contact {
        if now.saturating_sub(self.reported_tick) > contact_ticks {
            Contact::Silent
        } else {
            Contact::Heard
        }
    }
}

/// The station's link predictions for pairs of silent drones, by (lower id, higher id). A
/// prediction is reused only for the very positions it was made from, and the terrain and radio are
/// the run's constants, so it is a pure function of the last reports and cannot change a result.
/// Each step keeps only the pairs whose drones are both still silent: a drone heard again holds a
/// new report, and a dropped prediction is only made again. The 5 s grouping of cut-off drones
/// (§7.2) adds deaf pairs, which the next step drops. The memo stays out of the snapshot and
/// the digest: a restored station rebuilds it on demand (M2 spec §11), and two memos always compare
/// equal.
#[derive(Clone, Debug, Default)]
struct LinkMemo(BTreeMap<(NodeId, NodeId), Prediction>);

impl PartialEq for LinkMemo {
    fn eq(&self, _: &Self) -> bool {
        true
    }
}

/// Whether the model links two reports, and their positions, lower id first, bit for bit.
#[derive(Clone, Copy, Debug)]
struct Prediction {
    from: [[u64; 3]; 2],
    linked: bool,
}

fn bits(p: Vec3) -> [u64; 3] {
    [p.e.to_bits(), p.n.to_bits(), p.u.to_bits()]
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StationBrain {
    fleet: BTreeMap<NodeId, FleetEntry>,
    patrol_seq: u64,
    picture: Perception,
    intent: MissionIntent,
    /// Each silent drone's display group (§9), labeled by its lowest member's id; recomputed every
    /// step from the fleet's reports.
    groups: BTreeMap<NodeId, NodeId>,
    #[serde(skip)]
    memo: LinkMemo,
    /// The operator view's numbers, last measured positions and trails (M1.5 notes §2.1); no
    /// decision reads it.
    ledger: PictureLedger,
    radio: Option<RadioState>,
    fleet_radio: BTreeMap<NodeId, RadioReport>,
    measured_region: MeasuredRegion,
    /// The release of climbed drones (§7.3): cut-off groups, helpers and the release list.
    releases: Releases,
}

impl StationBrain {
    pub fn fleet(&self) -> &BTreeMap<NodeId, FleetEntry> {
        &self.fleet
    }

    /// The release of climbed drones (§7.3): the helpers, the release list and the latest cut-off grouping.
    pub fn releases(&self) -> &Releases {
        &self.releases
    }

    /// This station, listing a helper for release after `turns` passing turns in a row where the built one waits for
    /// `release::RELEASE_PASS_TURNS`. For tests of the release checks themselves, each of which one turn decides. At
    /// least one: with none a helper would be listed on a turn its checks fail.
    pub fn release_after(mut self, turns: u32) -> Self {
        self.releases.pass_turns = turns.max(1);
        self
    }

    pub fn radio_report(&self) -> Option<&RadioReport> {
        self.radio.as_ref().map(RadioState::report)
    }

    pub fn fleet_radio(&self, id: NodeId) -> Option<&RadioReport> {
        self.fleet_radio.get(&id)
    }

    /// Whether a heard contact has outlasted its first heartbeat, using received messages only.
    /// This qualifies deaf-only alarms; it does not change the drone's reported deafness.
    pub fn contact_confirmed(&self, id: NodeId, now: u64, contact_ticks: u64) -> bool {
        self.radio
            .as_ref()
            .is_some_and(|r| r.contact_confirmed(id, now, contact_ticks))
    }

    pub fn measured_region(&self) -> &MeasuredRegion {
        &self.measured_region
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

    /// The display groups of the drones the station does not hear (§9): each silent drone, and
    /// its group's label, the group's lowest id.
    pub fn silent_groups(&self) -> &BTreeMap<NodeId, NodeId> {
        &self.groups
    }

    pub fn decide(&mut self, view: &StationView<'_>, out: &mut StationIntents) {
        self.picture.step_station(view);
        if let Some(observation) = view.radio_observation {
            self.radio
                .get_or_insert_with(RadioState::default)
                .update_retaining(
                    view.tick,
                    view.dt,
                    view.radio.noise_floor_dbm,
                    observation,
                    view.inbox,
                    TrackingParams::ticks(view.radio.contact_s, view.dt)
                        .saturating_add(HEARTBEAT_PERIOD_TICKS),
                );
            self.measured_region.prepare(
                CellGrid::covering(
                    view.map.terrain.width_m(),
                    view.map.terrain.depth_m(),
                    REGION_CELL_M,
                ),
                view.tick,
                view.dt,
            );
        }
        let mut descended = false;
        for msg in view.inbox {
            if let Some(hb) = msg.payload.heartbeat()
                && msg.from != GROUND_STATION
                && self
                    .fleet
                    .get(&msg.from)
                    .is_none_or(|e| msg.sent_tick >= e.reported_tick)
            {
                let old = self.fleet.get(&msg.from).copied();
                let old_noise = self.fleet_radio.get(&msg.from).and_then(|r| r.noise_dbm);
                let entry = FleetEntry {
                    pos: hb.pos,
                    vel: hb.vel,
                    reported_tick: msg.sent_tick,
                    activity: hb.activity,
                    held: hb.held,
                    heard_station: hb.heard_station,
                    intent_version: hb.intent_version,
                    climbed: hb.climbed,
                    value: hb.value,
                    guarded: hb.guarded,
                };
                self.fleet.insert(msg.from, entry);
                if let Some(report) = msg.payload.radio_report() {
                    self.fleet_radio.insert(msg.from, report.clone());
                    self.measured_region
                        .hear(msg.from, msg.sent_tick, hb.pos, report);
                }
                // R18: the heartbeat before the flag gives the pre-climb altitude and level; a drone first heard climbed
                // is no helper.
                match (hb.climbed, old.map(|o| o.climbed)) {
                    (true, Some(false)) => self.releases.note_climb(
                        msg.from,
                        old.as_ref().expect("matched"),
                        old_noise,
                        view.map.terrain,
                        view.tick,
                    ),
                    (false, Some(true)) => {
                        descended |= self.releases.note_descent(
                            msg.from,
                            old.as_ref().expect("matched"),
                            msg.sent_tick,
                            view.map.terrain,
                            view.dt,
                        );
                    }
                    _ => {}
                }
            }
        }
        self.regroup(view);
        let groups = view
            .tick
            .is_multiple_of(GROUPING_TICKS)
            .then(|| self.cut_off_groups(view));
        let gs = view.mission.ground_station;
        let known = Known {
            now: view.tick,
            fleet: &self.fleet,
            reports: &self.fleet_radio,
            own: self.radio.as_ref().map(RadioState::report),
            // The largest id the station has heard: it does not know N, and a drone never heard has no report to group or
            // release.
            fleet_count: self.fleet.keys().next_back().copied().unwrap_or(0),
            contact_ticks: TrackingParams::ticks(view.radio.contact_s, view.dt),
            terrain: view.map.terrain,
            radio: view.radio,
            station: gs.with_up(view.map.terrain.height_at(gs) + view.antenna_m),
        };
        self.releases.step(&known, descended, groups, out);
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
        // D21, net effect: what the intent would be had no input arrived this step, with the picture
        // followed. The inputs make a new version only by what they change against it; a drop of a
        // high track in that baseline still does.
        let mut baseline = before.clone();
        let dropped = self.follow_picture(&mut baseline);
        let mut intent = std::mem::take(&mut self.intent);
        self.follow_picture(&mut intent);
        self.intent = intent;
        let ordered = self.intent.areas != baseline.areas || self.intent.high != baseline.high;
        let renamed = self.intent.high != before.high;
        if ordered || dropped || renamed {
            // D21: only an operator change, or high priority ending with a dropped track, makes a new version.
            if ordered || dropped {
                self.intent.version = before.version + 1;
            }
            self.intent.refresh_tick = view.tick;
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::Intent(self.intent.clone()),
            });
        } else if self.intent.version >= 1 && view.tick.is_multiple_of(REBROADCAST_TICKS) {
            // The 10 s re-broadcast, once an order exists (M2 spec §4.2, R2): the floor of the drones' anti-entropy. It
            // neither counts as a burst nor backs off, and the station never re-sends on a stale heartbeat.
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::Intent(self.intent.clone()),
            });
        }
        // The central comparison arm (`central.rs`): each round the station allocates custody over its picture and its
        // fleet's last heartbeats, and broadcasts the assignment. A scenario or an arm opts in; by default the drones
        // allocate among themselves and the station sends none.
        if view.custody.allocation == Allocation::Central
            && view
                .tick
                .is_multiple_of(TrackingParams::ticks(view.custody.round_period_s, view.dt))
        {
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::Assignment(crate::central::assign(
                    view,
                    &self.fleet,
                    self.picture.tracks(),
                    &self.intent,
                )),
            });
        }
        // The station heartbeats at 1 Hz on node 0's phase, so a connected drone's `heard_station`
        // is at most about 1 s old (M2 spec §4.1, D4). It reports the station's ground position,
        // not its antenna's: only the climbers' own-link check reads `view.antenna_m` (R17).
        if view.tick.is_multiple_of(HEARTBEAT_PERIOD_TICKS) {
            let gs = view.mission.ground_station;
            let hb = Heartbeat {
                pos: gs.with_up(view.map.terrain.height_at(gs)),
                vel: Vec3::ZERO,
                activity: Activity::Idle,
                held: None,
                heard_station: None,
                intent_version: self.intent.version,
                climbed: false,
                value: 0.0,
                guarded: false,
            };
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: match self.radio_report() {
                    Some(radio) => Payload::RadioHeartbeat {
                        heartbeat: hb,
                        radio: radio.clone(),
                    },
                    None => Payload::Heartbeat(hb),
                },
            });
        }
        // Last, and read by nothing above: the operator view's bookkeeping.
        self.ledger
            .update(view.tick, self.picture.tracks(), self.picture.renames());
    }

    /// Single linkage over the silent drones (§9). Two share a group when the model predicts a
    /// two-way drone link at the noise floor between their last reported positions, over the public
    /// terrain. Breadth-first in ascending id, so each group is labeled by its lowest id.
    fn regroup(&mut self, view: &StationView<'_>) {
        let contact = TrackingParams::ticks(view.radio.contact_s, view.dt);
        let silent: Vec<NodeId> = self
            .fleet
            .iter()
            .filter(|(_, e)| e.contact(view.tick, contact) == Contact::Silent)
            .map(|(&id, _)| id)
            .collect();
        let groups = self.single_linkage(&silent, view);
        self.memo
            .0
            .retain(|(a, b), _| groups.contains_key(a) && groups.contains_key(b));
        self.groups = groups;
    }

    /// Single linkage over `members` (ascending ids of drones the station has heard): each member to its group's lowest id,
    /// through the memo, breadth-first in ascending id.
    fn single_linkage(
        &mut self,
        members: &[NodeId],
        view: &StationView<'_>,
    ) -> BTreeMap<NodeId, NodeId> {
        let mut groups = BTreeMap::new();
        let mut queue = Vec::new();
        for &first in members {
            if groups.contains_key(&first) {
                continue;
            }
            groups.insert(first, first);
            queue.clear();
            queue.push(first);
            let mut head = 0;
            while let Some(&u) = queue.get(head) {
                head += 1;
                for &v in members {
                    if !groups.contains_key(&v) && self.predicted_link(u, v, view) {
                        groups.insert(v, first);
                        queue.push(v);
                    }
                }
            }
        }
        groups
    }

    /// This step's grouping of the cut-off drones (§7.2's grouping, membership only, R16): silent and deaf alike, by the
    /// display groups' single linkage over their last reports. Each group's members ascending; groups by their lowest member.
    /// The memo keeps only pairs of silent drones, so a deaf pair's prediction is made again at the next grouping: a pure
    /// function of the reports, so this changes no result.
    fn cut_off_groups(&mut self, view: &StationView<'_>) -> Vec<Vec<NodeId>> {
        let contact = TrackingParams::ticks(view.radio.contact_s, view.dt);
        let cut_off: Vec<NodeId> = self
            .fleet
            .iter()
            .filter(|(_, e)| !release::reconnected(e, view.tick, contact))
            .map(|(&id, _)| id)
            .collect();
        let mut groups: BTreeMap<NodeId, Vec<NodeId>> = BTreeMap::new();
        for (id, label) in self.single_linkage(&cut_off, view) {
            groups.entry(label).or_default().push(id);
        }
        groups.into_values().collect()
    }

    /// Whether the model links the last reports of drones `a` and `b` (`radio::drones_linked`),
    /// through the memo.
    fn predicted_link(&mut self, a: NodeId, b: NodeId, view: &StationView<'_>) -> bool {
        let key = (a.min(b), a.max(b));
        let (lo, hi) = (self.fleet[&key.0].pos, self.fleet[&key.1].pos);
        let from = [bits(lo), bits(hi)];
        if let Some(p) = self.memo.0.get(&key)
            && p.from == from
        {
            return p.linked;
        }
        let linked = radio::drones_linked(view.map.terrain, lo, hi, view.radio);
        self.memo.0.insert(key, Prediction { from, linked });
        linked
    }

    /// High priority follows a track through this step's renames in the operator picture, and
    /// ends when the picture drops the track. Inputs are applied first, so an input naming a track
    /// that this step renamed follows it too.
    /// Returns whether it removed a track the picture dropped. It works on the `intent` it is
    /// given, so the step can also follow the picture on the intent it held before any input.
    fn follow_picture(&self, intent: &mut MissionIntent) -> bool {
        let mut high = std::mem::take(&mut intent.high);
        for &(old, new) in self.picture.renames() {
            for id in &mut high {
                if *id == old {
                    *id = new;
                }
            }
        }
        let kept = high.len();
        high.retain(|id| self.picture.track(*id).is_some());
        let dropped = high.len() < kept;
        for id in high {
            intent.set_high(id, true);
        }
        dropped
    }
}

/// Who holds an intent version, as the station knows it from heartbeats (M2 spec §4.2, §9's pending orders): of the
/// scenario's drones `1..=fleet`, those whose last heartbeat reported a version at or above `version`; `missing`, the
/// rest in ascending id, a drone never heard among them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Receipt {
    pub version: u32,
    pub received: u32,
    pub fleet: u32,
    pub missing: Vec<NodeId>,
}

impl StationBrain {
    pub fn receipt(&self, version: u32, fleet: u32) -> Receipt {
        let missing: Vec<NodeId> = (1..=fleet)
            .filter(|id| {
                self.fleet
                    .get(id)
                    .is_none_or(|e| e.intent_version < version)
            })
            .collect();
        Receipt {
            version,
            received: fleet - missing.len() as u32,
            fleet,
            missing,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::geom::Vec2;
    use skein_model::mission::CellGrid;
    use skein_model::msg::{Message, PatrolArea};
    use skein_model::params::{CustodyParams, DroneParams, SensorParams};
    use skein_model::radio::RadioParams;
    use skein_model::roads::RoadGraph;
    use skein_model::terrain::Terrain;
    use skein_model::view::{MissionPublic, PublicMap};

    #[test]
    fn the_memo_keeps_only_pairs_of_silent_drones_and_empties_once_all_are_heard() {
        // On flat ground, 1 and 2 are 2 km apart and 3 is 22 km off; all fall silent after tick 60
        // and are then heard again in turn.
        let terrain = Terrain::from_heights("flat", 2, 2, 30_000.0, vec![0.0; 4]).unwrap();
        let roads = RoadGraph::empty();
        let c = Vec2::new(15_000.0, 15_000.0);
        let area = PatrolArea {
            center: c,
            radius: 1000.0,
        };
        let grid = CellGrid::covering(30_000.0, 30_000.0, 1000.0);
        let mission = MissionPublic::new(c, area, Vec::new(), grid);
        let (tracking, radio) = (TrackingParams::default(), RadioParams::default());
        let (drone, sensor, custody) = (
            DroneParams::default(),
            SensorParams::default(),
            CustodyParams::default(),
        );
        let beat = |from, sent_tick, e| Message {
            from,
            seq: 0,
            to: Dest::Broadcast,
            sent_tick,
            payload: Payload::Heartbeat(Heartbeat {
                pos: Vec3::new(e, 1000.0, 250.0),
                vel: Vec3::ZERO,
                activity: Activity::Search,
                held: None,
                heard_station: None,
                intent_version: 0,
                climbed: false,
                value: 0.0,
                guarded: false,
            }),
        };
        // One station step; the memo's pairs after it.
        let step = |s: &mut StationBrain, tick: u64, inbox: &[Message]| {
            let map = PublicMap {
                terrain: &terrain,
                roads: &roads,
            };
            let view = StationView {
                tick,
                dt: 0.1,
                inbox,
                operator_inputs: &[],
                map,
                mission: &mission,
                tracking: &tracking,
                radio: &radio,
                radio_observation: None,
                antenna_m: 2.0,
                drone: &drone,
                sensor: &sensor,
                custody: &custody,
            };
            s.decide(&view, &mut StationIntents::default());
            s.memo.0.keys().copied().collect::<Vec<_>>()
        };
        let mut s = StationBrain::default();
        let first = [
            beat(1, 10, 1000.0),
            beat(2, 10, 3000.0),
            beat(3, 10, 25_000.0),
        ];
        assert!(step(&mut s, 11, &first).is_empty());
        assert_eq!(step(&mut s, 70, &[]), [(1, 2), (1, 3), (2, 3)]);
        assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 1), (3, 3)]));
        assert_eq!(step(&mut s, 71, &[beat(2, 70, 3000.0)]), [(1, 3)]);
        let rest = [beat(1, 71, 1000.0), beat(3, 71, 25_000.0)];
        assert!(step(&mut s, 72, &rest).is_empty(), "every drone is heard");
    }
}
