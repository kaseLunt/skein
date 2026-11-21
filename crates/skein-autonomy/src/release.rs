//! The station's release of climbed drones (M2 spec §7.3, the climbers' part; relay tasks are M2e's). Every 5 s the station
//! groups the cut-off drones, silent and deaf alike, by §9's single-linkage predicate over their last reports; a drone whose
//! heartbeat first shows `climbed` becomes a helper serving the group it belonged to then (alone if never grouped), with its
//! pre-climb altitude and level from its heartbeat before. Each 10 s turn releases at most one helper: lowest value first,
//! ties to the lower id, a failure skipped. Only while every member it serves has been reconnected for 10 s, or no drone is
//! cut off; only if every node of the station's two-way component stays in it without the helper and every helper already
//! released; and only if, from its position at its pre-climb altitude, the model predicts a two-way link clearing 13 dB both
//! ways, its receiver NI the larger of its pre-climb and current levels.
//!
//! A helper is listed only when all of that has held on `RELEASE_PASS_TURNS` release turns in a row.
//!
//! Four of these rules are §7.3's since its amendments of 2026-11-20. Its first text was read more loosely, and each
//! looser reading cut a healed team off again over 100 seeds of the stranded drafts, or of Stranded off its 150 m:
//! - **A released drone is released until it has levelled off.** Its heartbeat says `climbed: false` the tick it starts
//!   down, about 150 m above where it will be. It stays a helper, counted with the helpers already released, until a later
//!   heartbeat shows it sinking slower than `LEVEL_MPS`, or the time to lose its climb has passed (`Descent::by`). Counted
//!   as an ordinary node from the flag, it held the component in the next turn's check, and the last climber was released
//!   against it. The first reading here, "within 10 m of its pre-climb altitude", need never come true: a released drone
//!   flies its task's height, which may be 100 m above where it searched, and stayed "on its way down" for the run.
//! - **The own link ends at a node that reaches the station without a climbed drone**: over the station-known graph without
//!   every helper and every drone whose heartbeat shows `climbed`. The first text's "a node in the station's two-way
//!   component that is not a helper" also admits a teammate that is in the component only through a climber, where the
//!   check proves nothing. So on a team behind terrain every climber stays up (§7.3's known limit).
//! - **What is left after a release must be predicted, not only listed.** A neighbor table keeps a link for 5 s after it
//!   was last heard, and a link once up holds 2 dB below the threshold it came up at. So the nodes that must stay in the
//!   component, and the node an own link ends at, count only over station-known links that the planning model also
//!   predicts two-way at the 13 dB up threshold, from the last reports and levels (`Known::predicted`): the own link's
//!   measure, applied to every link the release leans on. Which nodes reach the station now is still read from the lists.
//!   A receiver's level in a prediction is its last report, and never under the nominal floor (`Known::noise`).
//! - **The checks must hold for a while, not for a tick.** Each reads the lists and reports of one tick, where the trigger
//!   asks its members for 10 s. A low drone of a team behind terrain links to the station for some seconds as it flies,
//!   and both relays were released on one such link: at the fleet's default altitudes Stranded's team was cut off again in
//!   89 of 100 seeds. A helper is listed only at its sixth passing turn in a row, 50 s after the first; a turn on which a
//!   check fails, or on which it is no candidate, starts its count again. Every candidate is checked on every turn, so a
//!   turn costs a search of the graph for each.
//!
//! The component the check protects is the one without the helpers on the release list (a controller ruling on §7.3): a
//! node that reaches the station only through a listed helper is not protected, since it loses that helper anyway. A
//! helper that has started down is not on the list, and what hangs on it is protected (a ruling of 2026-11-20): it may
//! level off still carrying those nodes, so they are not lost anyway, and no other helper is released from under them
//! while it comes down. The drone coming down is itself not required: its own link was checked at its release. Nor is
//! it counted on: what must stay must stay without it.
//!
//! The release list goes out as a `RelayPlan` every 5 s while non-empty. A listed drone leaves it when its heartbeat shows
//! it started down, or when the station no longer counts it reconnected (R15 as ruled); heard again still climbed, it is a
//! candidate again. A change that empties the list goes out too, as the empty list under its new seq, every 5 s until
//! `climb::PLAN_LIVE_TICKS` have passed since the last plan that listed anyone: a drone the station dropped then hears a
//! newer plan before its stale release could bring it down without a fresh check.

use crate::climb::PLAN_LIVE_TICKS;
use crate::station::{Contact, FleetEntry};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::msg::{Dest, GROUND_STATION, NodeId, Payload, RelayPlan};
use skein_model::params::TrackingParams;
use skein_model::radio::{self, RadioParams};
use skein_model::radio_observation::RadioReport;
use skein_model::terrain::Terrain;
use skein_model::view::{Outgoing, StationIntents};
use std::collections::BTreeMap;

pub const GROUPING_TICKS: u64 = 50;
pub const RELEASE_TURN_TICKS: u64 = 100;
pub const RECONNECT_HOLD_TICKS: u64 = 100;
pub const PLAN_PERIOD_TICKS: u64 = 50;
pub const DEAF_TICKS: u64 = 100;
/// A released drone has levelled off once a heartbeat after its first without the flag shows it sinking slower than
/// this, m/s. The reading is its vertical speed, not its height above the ground: on a slope the ground falls away under
/// a sinking drone faster than it sinks, and its height above the ground rises while it is still coming down. A drone
/// sinks at its full rate until its altitude hold closes on the height it flies to, so a slow sink is a drone that has
/// arrived, whatever that height is.
pub const LEVEL_MPS: f64 = 1.0;
/// Behind that reading, a bound for a drone that never shows level (it follows falling ground, or is not heard): the
/// time to lose its whole height above the ground in its last heartbeat with the flag, at this rate, m/s, and
/// `DOWN_MARGIN_TICKS` more. The whole height, not the height it climbed: the station knows no floor for a released
/// drone, whose task may fly it below where it climbed from. The station is told none of the fleet's limits; this is
/// half the default descent rate (`DroneParams::max_descent`, 4 m/s), so a fleet set to sink slower than 2 m/s is
/// counted down early.
pub const DOWN_RATE_MPS: f64 = 2.0;
pub const DOWN_MARGIN_TICKS: u64 = 100;
/// A helper is listed for release only when its checks have passed on this many release turns in a row (§7.3, amended
/// 2026-11-20; *proposed*): six turns, 50 s from the first to the last. Over 100 seeds of Stranded at the fleet's default
/// altitudes the team was cut off again in 89 seeds with one turn, 78 with three, 31 with six and 5 with twelve
/// (`docs/perf/m2c/stranded-design.md`); six is the least that halves it, and each turn more keeps every climber up
/// 10 s longer after a heal.
pub const RELEASE_PASS_TURNS: u32 = 6;

/// A climbed drone the station may release, or one it released that has not yet levelled off: the members it serves
/// (ascending), from its last heartbeat before the flag its altitude above the ground and its level, and its way down
/// once it has started.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Helper {
    pub served: Vec<NodeId>,
    pub pre_climb_agl: f64,
    pub pre_noise_dbm: Option<f64>,
    pub since: u64,
    pub down: Option<Descent>,
    /// The release turns in a row, up to the latest, on which its checks passed.
    pub passes: u32,
}

/// A released helper's way down: the tick of the first heartbeat the station heard without the flag (only a later one
/// can show the drone level: that one was sent the tick it decided, before it moved), and the tick by which it counts as
/// down whatever it reports.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Descent {
    pub from: u64,
    pub by: u64,
}

/// What a release step reads: the station's own knowledge.
pub struct Known<'a> {
    pub now: u64,
    pub fleet: &'a BTreeMap<NodeId, FleetEntry>,
    pub reports: &'a BTreeMap<NodeId, RadioReport>,
    pub own: Option<&'a RadioReport>,
    pub fleet_count: u32,
    pub contact_ticks: u64,
    pub terrain: &'a Terrain,
    pub radio: &'a RadioParams,
    /// The station's antenna position: its ground position at its own antenna height (`StationView.antenna_m`).
    pub station: Vec3,
}

/// Reconnected (§7.2): heard, with a `heard_station` within 10 s. The one reading the station's grouping, its trigger and
/// the reconnect runner share.
pub fn reconnected(e: &FleetEntry, now: u64, contact_ticks: u64) -> bool {
    e.contact(now, contact_ticks) == Contact::Heard && !e.deaf(now, DEAF_TICKS)
}

impl Known<'_> {
    fn heard(&self, id: NodeId) -> bool {
        self.fleet
            .get(&id)
            .is_some_and(|e| e.contact(self.now, self.contact_ticks) == Contact::Heard)
    }

    pub fn reconnected(&self, id: NodeId) -> bool {
        self.fleet
            .get(&id)
            .is_some_and(|e| reconnected(e, self.now, self.contact_ticks))
    }

    /// Node `id`'s receiver level for a prediction: its last reported level, and never under the radio's nominal floor. A
    /// report is the lowest of three noisy measurements (§6.4), so in the quiet it reads under the floor more often than
    /// not, and a link predicted at that level is one the floor does not close.
    fn noise(&self, id: NodeId) -> f64 {
        let r = if id == GROUND_STATION {
            self.own
        } else {
            self.reports.get(&id)
        };
        let floor = self.radio.noise_floor_dbm;
        r.and_then(|r| r.noise_dbm).map_or(floor, |n| n.max(floor))
    }

    /// Whether `a`'s current neighbor table lists `b`: the station's own, or a heard drone's last report (never a silent
    /// drone's stale list, §7.3).
    fn lists(&self, a: NodeId, b: NodeId) -> bool {
        let r = if a == GROUND_STATION {
            self.own
        } else if self.heard(a) {
            self.reports.get(&a)
        } else {
            None
        };
        r.is_some_and(|r| r.neighbors.iter().any(|n| n.node == b))
    }

    /// Where the model takes node `id` to be: the station's antenna, or a drone's last report.
    fn at(&self, id: NodeId) -> Option<Vec3> {
        if id == GROUND_STATION {
            Some(self.station)
        } else {
            self.fleet.get(&id).map(|e| e.pos)
        }
    }

    /// Whether the planning model predicts a two-way link between `a`, taken to be at `at_a` with receiver level `ni_a`,
    /// and `b` at its last report and level: both directions clear the up threshold, as §7.3's own link must.
    fn predicted_from(&self, a: NodeId, at_a: Vec3, ni_a: f64, b: NodeId) -> bool {
        let Some(at_b) = self.at(b) else {
            return false;
        };
        let l = radio::link_loss_db(self.terrain, at_a, at_b, self.radio);
        let up = self.radio.sinr_up_db();
        self.radio.received_dbm(a, b, l) - self.noise(b) >= up
            && self.radio.received_dbm(b, a, l) - ni_a >= up
    }

    /// `predicted_from`, both nodes at their last reports and levels.
    fn predicted(&self, a: NodeId, b: NodeId) -> bool {
        self.at(a)
            .is_some_and(|at_a| self.predicted_from(a, at_a, self.noise(a), b))
    }

    /// The nodes the station reaches without `out` over the links `linked` accepts: BFS in ascending id, sorted.
    fn reach(&self, out: &[NodeId], mut linked: impl FnMut(NodeId, NodeId) -> bool) -> Vec<NodeId> {
        let mut seen = vec![false; self.fleet_count as usize + 1];
        let (mut queue, mut head) = (vec![GROUND_STATION], 0);
        seen[0] = true;
        while let Some(&u) = queue.get(head) {
            head += 1;
            for v in 0..=self.fleet_count {
                if !seen[v as usize] && !out.contains(&v) && linked(u, v) {
                    seen[v as usize] = true;
                    queue.push(v);
                }
            }
        }
        queue.sort_unstable();
        queue
    }

    /// The nodes the station reaches over station-known two-way links without `out`: who reaches it now.
    fn component(&self, out: &[NodeId]) -> Vec<NodeId> {
        self.reach(out, |u, v| self.lists(u, v) && self.lists(v, u))
    }

    /// `component` over the station-known links the model also predicts: who a release may count on. `memo` holds this
    /// turn's predictions by (lower id, higher id), each a pure function of the reports.
    fn solid(&self, out: &[NodeId], memo: &mut BTreeMap<(NodeId, NodeId), bool>) -> Vec<NodeId> {
        self.reach(out, |u, v| {
            self.lists(u, v)
                && self.lists(v, u)
                && *memo
                    .entry((u.min(v), u.max(v)))
                    .or_insert_with(|| self.predicted(u, v))
        })
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Releases {
    groups: Vec<Vec<NodeId>>,
    reconnected_since: BTreeMap<NodeId, u64>,
    helpers: BTreeMap<NodeId, Helper>,
    released: Vec<NodeId>,
    plan_seq: u32,
    /// When the latest plan went out, and the latest plan that listed anyone.
    last_plan: Option<u64>,
    last_listing: Option<u64>,
    /// The passing turns in a row a helper needs: `RELEASE_PASS_TURNS`, unless a test of the checks themselves asked for
    /// fewer (`StationBrain::release_after`). State, so that a restored station asks for what the saved one did.
    pub(crate) pass_turns: u32,
}

impl Default for Releases {
    fn default() -> Self {
        Self {
            groups: Vec::new(),
            reconnected_since: BTreeMap::new(),
            helpers: BTreeMap::new(),
            released: Vec::new(),
            plan_seq: 0,
            last_plan: None,
            last_listing: None,
            pass_turns: RELEASE_PASS_TURNS,
        }
    }
}

impl Releases {
    pub fn helpers(&self) -> &BTreeMap<NodeId, Helper> {
        &self.helpers
    }

    pub fn released(&self) -> &[NodeId] {
        &self.released
    }

    pub fn groups(&self) -> &[Vec<NodeId>] {
        &self.groups
    }

    /// Drone `id`'s heartbeat first shows `climbed`; `pre` is its entry from the heartbeat before (R18). A drone that
    /// climbs again on its way down is the helper it was: `pre` is then a point of its descent, not its pre-climb state.
    pub fn note_climb(
        &mut self,
        id: NodeId,
        pre: &FleetEntry,
        pre_noise_dbm: Option<f64>,
        terrain: &Terrain,
        now: u64,
    ) {
        if let Some(h) = self.helpers.get_mut(&id) {
            h.down = None;
            return;
        }
        let served = self
            .groups
            .iter()
            .find(|g| g.contains(&id))
            .cloned()
            .unwrap_or_else(|| vec![id]);
        let pre_climb_agl = pre.pos.u - terrain.height_at(pre.pos.horiz());
        self.helpers.insert(
            id,
            Helper {
                served,
                pre_climb_agl,
                pre_noise_dbm,
                since: now,
                down: None,
                passes: 0,
            },
        );
    }

    /// Drone `id`'s heartbeat sent at `sent` no longer shows `climbed`, where `last`, the one before, did: it started down
    /// and is no longer listed. It stays a helper, on its way down, until `step` hears it level or its time is up. Returns
    /// whether the list changed.
    pub fn note_descent(
        &mut self,
        id: NodeId,
        last: &FleetEntry,
        sent: u64,
        terrain: &Terrain,
        dt: f64,
    ) -> bool {
        if let Some(h) = self.helpers.get_mut(&id) {
            let to_lose = last.pos.u - terrain.height_at(last.pos.horiz());
            h.down = Some(Descent {
                from: sent,
                by: sent + TrackingParams::ticks(to_lose / DOWN_RATE_MPS, dt) + DOWN_MARGIN_TICKS,
            });
        }
        let before = self.released.len();
        self.released.retain(|&r| r != id);
        before != self.released.len()
    }

    /// The climbers' own link (§7.3): from `id`'s position at its pre-climb altitude, a predicted two-way link clearing the
    /// up threshold both ways to a node of `ground`, the nodes that reach the station without a climbed drone.
    fn own_link(k: &Known, id: NodeId, h: &Helper, ground: &[NodeId]) -> bool {
        let Some(e) = k.fleet.get(&id) else {
            return false;
        };
        let at = e.pos.horiz();
        let a = at.with_up(k.terrain.height_at(at) + h.pre_climb_agl);
        let ni = h
            .pre_noise_dbm
            .unwrap_or(k.radio.noise_floor_dbm)
            .max(k.noise(id));
        ground
            .iter()
            .any(|&c| c != id && k.predicted_from(id, a, ni, c))
    }

    /// One station step. `groups`, on a grouping tick, is this step's grouping of the cut-off drones (each group's members
    /// ascending, groups by their lowest member), which the station computes by its single linkage (`cut_off_groups`).
    pub fn step(
        &mut self,
        k: &Known,
        descended: bool,
        groups: Option<Vec<Vec<NodeId>>>,
        out: &mut StationIntents,
    ) {
        for id in 1..=k.fleet_count {
            if k.reconnected(id) {
                self.reconnected_since.entry(id).or_insert(k.now);
            } else {
                self.reconnected_since.remove(&id);
            }
        }
        if let Some(g) = groups {
            self.groups = g;
        }
        // A helper on its way down is one no longer, and an ordinary node, once a heartbeat after its first without the flag
        // shows it level, or its time is up.
        self.helpers.retain(|id, h| {
            h.down.is_none_or(|d| {
                let level = k
                    .fleet
                    .get(id)
                    .is_some_and(|e| e.reported_tick > d.from && e.vel.u > -LEVEL_MPS);
                !level && k.now < d.by
            })
        });
        // R15 as ruled: a listed drone the station no longer counts reconnected leaves the list. Heard again still climbed, it
        // is a helper again and passes the checks below before any new release; on the drone, the stale release lapses
        // `climb::PLAN_LIVE_TICKS` after the last plan that listed it.
        let listed = self.released.len();
        self.released.retain(|&id| k.reconnected(id));
        let mut changed = descended || self.released.len() != listed;
        if k.now.is_multiple_of(RELEASE_TURN_TICKS) && !self.helpers.is_empty() {
            let cut_any = (1..=k.fleet_count).any(|d| !k.reconnected(d));
            let held = |m: &NodeId| {
                self.reconnected_since
                    .get(m)
                    .is_some_and(|&s| k.now >= s + RECONNECT_HOLD_TICKS)
            };
            // The helpers already released: those listed, and those that started down and have not yet levelled off.
            let mut leaving = self.released.clone();
            leaving.extend(
                self.helpers
                    .iter()
                    .filter(|(_, h)| h.down.is_some())
                    .map(|(&id, _)| id),
            );
            let mut order: Vec<(f64, NodeId)> = self
                .helpers
                .iter()
                .filter(|(id, h)| !leaving.contains(id) && (!cut_any || h.served.iter().all(held)))
                .map(|(&id, _)| (k.fleet.get(&id).map_or(0.0, |e| e.value), id))
                .collect();
            order.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            // A helper that is no candidate this turn has not passed it.
            for (id, h) in &mut self.helpers {
                if !order.iter().any(|&(_, c)| c == *id) {
                    h.passes = 0;
                }
            }
            // The graphs are read only for a candidate: with none, a turn builds no graph and predicts no link.
            if !order.is_empty() {
                // What must stay: every node that reaches the station now without a listed helper. A helper on its way
                // down still carries here, so what hangs on it is protected; below it is left out of what is left, and is
                // itself not required.
                let comp = k.component(&self.released);
                let mut memo = BTreeMap::new();
                // The nodes that reach the station without a climbed drone: no helper, and no drone whose heartbeat
                // shows `climbed` (one first heard climbed is no helper, R18, and is climbed all the same).
                let mut climbed: Vec<NodeId> = self.helpers.keys().copied().collect();
                climbed.extend(
                    k.fleet
                        .iter()
                        .filter(|(id, e)| e.climbed && !self.helpers.contains_key(id))
                        .map(|(&id, _)| id),
                );
                let ground = k.solid(&climbed, &mut memo);
                // Every candidate is checked, each against the helpers already released before this turn; the first in
                // order to have passed its turns in a row is listed.
                let mut listed = None;
                for (_, id) in order {
                    let mut without = leaving.clone();
                    without.push(id);
                    let after = k.solid(&without, &mut memo);
                    let keeps = comp
                        .iter()
                        .filter(|n| !without.contains(n))
                        .all(|n| after.binary_search(n).is_ok());
                    let pass = keeps && Self::own_link(k, id, &self.helpers[&id], &ground);
                    let h = self.helpers.get_mut(&id).expect("a candidate is a helper");
                    h.passes = if pass { h.passes.saturating_add(1) } else { 0 };
                    if listed.is_none() && h.passes >= self.pass_turns {
                        listed = Some(id);
                    }
                }
                if let Some(id) = listed {
                    self.released.push(id);
                    changed = true;
                }
            }
        }
        if changed {
            self.plan_seq += 1;
        }
        // The list goes out while non-empty, and once emptied while a release in the last plan that listed anyone may still
        // be live on a drone (the release-list ruling).
        let live = !self.released.is_empty()
            || self
                .last_listing
                .is_some_and(|t| k.now <= t + PLAN_LIVE_TICKS);
        if live
            && (changed
                || self
                    .last_plan
                    .is_none_or(|t| k.now >= t + PLAN_PERIOD_TICKS))
        {
            self.last_plan = Some(k.now);
            if !self.released.is_empty() {
                self.last_listing = Some(k.now);
            }
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::RelayPlan(RelayPlan {
                    seq: self.plan_seq,
                    release: self.released.clone(),
                }),
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::radio_observation::RadioNeighbor;
    use skein_model::view::Activity;

    /// The station-known graph (§7.3) holds two-way links from the station's own table and heard drones' last reports only.
    #[test]
    fn the_component_reads_the_lists_of_heard_drones_only() {
        let terrain = Terrain::from_heights("flat", 2, 2, 1000.0, vec![0.0; 4]).unwrap();
        let radio = RadioParams::default();
        let entry = |reported_tick| FleetEntry {
            pos: Vec3::new(0.0, 0.0, 250.0),
            vel: Vec3::ZERO,
            reported_tick,
            activity: Activity::Search,
            held: None,
            heard_station: Some(reported_tick),
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        };
        let lists = |nodes: &[NodeId]| RadioReport {
            neighbors: nodes
                .iter()
                .map(|&node| RadioNeighbor {
                    node,
                    received_dbm: -60.0,
                    heard_tick: 0,
                })
                .collect(),
            ..RadioReport::default()
        };
        // The station lists 1; 1 lists the station and 2; 2's last report listed 1.
        let reports = BTreeMap::from([(1, lists(&[0, 2])), (2, lists(&[1]))]);
        let own = lists(&[1]);
        let silent = BTreeMap::from([(1, entry(100)), (2, entry(10))]);
        let k = Known {
            now: 100,
            fleet: &silent,
            reports: &reports,
            own: Some(&own),
            fleet_count: 2,
            contact_ticks: 50,
            terrain: &terrain,
            radio: &radio,
            station: Vec3::ZERO,
        };
        assert_eq!(
            k.component(&[]),
            vec![0, 1],
            "2, last heard at 10, is silent: its stale list links nothing"
        );
        let heard = BTreeMap::from([(1, entry(100)), (2, entry(90))]);
        let k = Known { fleet: &heard, ..k };
        assert_eq!(k.component(&[]), vec![0, 1, 2], "heard, its list links it");
        assert_eq!(k.component(&[1]), vec![0], "only through 1");
    }

    /// A level reported under the radio's nominal floor reads as the floor. A report is the lowest of three measurements,
    /// each with 2 dB of noise, so it sits about 1.7 dB under the true level, and nothing lowers a receiver's floor. Read
    /// as reported, a quiet station at −106 dBm made a link 1.4 dB short of the up threshold a predicted one (the
    /// 800 x 600 m stranded draft, seed 96).
    #[test]
    fn a_level_reported_under_the_noise_floor_reads_as_the_floor() {
        let terrain = Terrain::from_heights("flat", 2, 2, 30_000.0, vec![0.0; 4]).unwrap();
        let radio = RadioParams::default();
        let at = |e| FleetEntry {
            pos: Vec3::new(e, 1000.0, 250.0),
            vel: Vec3::ZERO,
            reported_tick: 100,
            activity: Activity::Search,
            held: None,
            heard_station: Some(100),
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        };
        let level = |noise_dbm| RadioReport {
            noise_dbm: Some(noise_dbm),
            ..RadioReport::default()
        };
        // Drone 1 is 12 km from the station and drone 2 17.7 km: 121.6 and 125.0 dB of free space, so 15.4 and 12.0 dB into
        // a station at the −102 dBm floor.
        let fleet = BTreeMap::from([(1, at(13_000.0)), (2, at(18_700.0)), (3, at(18_700.0))]);
        let reports = BTreeMap::from([(1, level(-106.0)), (2, level(-104.0)), (3, level(-95.0))]);
        let own = level(-106.0);
        let k = Known {
            now: 100,
            fleet: &fleet,
            reports: &reports,
            own: Some(&own),
            fleet_count: 4,
            contact_ticks: 50,
            terrain: &terrain,
            radio: &radio,
            station: Vec3::new(1000.0, 1000.0, 2.0),
        };
        assert!(k.predicted(GROUND_STATION, 1), "15.4 dB");
        assert!(
            !k.predicted(GROUND_STATION, 2),
            "12.0 dB at the floor; 16.0 dB at the −106 dBm reported"
        );
        assert_eq!(k.noise(GROUND_STATION), -102.0);
        assert_eq!(k.noise(1), -102.0);
        assert_eq!(k.noise(3), -95.0, "a raised level is read as reported");
        assert_eq!(k.noise(4), -102.0, "no report: the floor");
    }
}
