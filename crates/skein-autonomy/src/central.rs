//! The central comparison arm (design note `docs/specs/2026-11-22-why-decentralized.md`; M2 spec §14, "The comparison
//! arm"): the ground station allocates custody, and a drone follows its assignments while they reach it. Never the
//! default: `custody.allocation` selects it, and no committed scenario does.
//!
//! **The station's round**, each `custody.round_period_s` (`assign`). From its own view alone:
//! - *the drones it counts on*: those it hears (a heartbeat within `radio.contact_s`) that are not deaf (their
//!   heartbeat's `heard_station` within 10 s, D27) and whose heartbeat is not a patrol's;
//! - *the slots*: every slot of every confirmed track of its picture, by `track_priority` with its own intent;
//! - *the weight of a drone on a slot*: the drone's own bid as `Scoring::bid` scores it, from the drone's last reported
//!   position and the picture's track, with the continuity bonus where the drone's heartbeat reports holding that slot,
//!   and only within `custody.bid_radius_m`. The same function the drone bids with (`score.rs`), not a copy;
//! - *the assignment*: the greatest total there is, exactly, a tie going to the lower drone id (`assignment.rs`).
//!
//! It keeps no state for this, and uses none of the auction's mechanics: no hysteresis, no lease.
//!
//! **The assignment** names each slot it gives with the station's report of the slot's track (`Assigned::report`), the
//! `TrackReport` a teammate would send. The drone given the slot, and no other, fuses that report in its tracker with
//! the tick's other reports, by the same gates and the same identity rule (the lower public identity survives). So a
//! drone can take a slot on a track it did not hold; and where the station and the drone name one vehicle differently
//! (the station keeps a track 30 s after its last report, a drone 15 s, so a vehicle lost and found again has a new
//! name in the fleet and its old one at the station) the slot is on the drone's track the report fused into, under
//! the drone's name for it (`Order::name_mine`).
//!
//! **A drone** keeps the newest assignment that covers it (`Order`), and follows it while it is at most 10 s old
//! (`ORDER_LIVE_TICKS`). Following changes two steps of its allocation round and nothing else (`custody.rs`): the slot it
//! holds is settled against the station's holders in place of the auction's winners, and it takes the slot the station
//! gave it in place of bidding. It still chooses its own observation point, hands a slot over by the same
//! make-before-break rule, searches when it has no slot, and gossips its claim, so that the auction's table is current
//! when it has to fall back. With no live order its round is the auction, the same code as in every other arm.
//!
//! **A ring of moves** is the one hand-over that is not make-before-break. An exact assignment can move drones in a
//! ring, each to a slot another of them holds: a swap of two, or more. Every member's successor is then itself waiting
//! to be succeeded, and by the hand-over rule all of them would wait out its 30 s. A drone that sees it is in such a
//! ring when it hears the order (`Order::ring`: from the order and from who its claim table has on each slot) leaves
//! for its new slot at its next round. A chain that does not close is handed over in order, as ever.

use crate::assignment::{MAX_SIDE, MAX_WEIGHT, best_assignment};
use crate::observe::Planner;
use crate::release::DEAF_TICKS;
use crate::score::Scoring;
use crate::station::{Contact, FleetEntry};
use crate::track::Track;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::MissionIntent;
use skein_model::msg::{
    Assigned, Assignment, Claim, GROUND_STATION, Message, NodeId, Payload, SlotId, TrackId,
    TrackReport,
};
use skein_model::params::TrackingParams;
use skein_model::view::{Activity, StationView};
use std::collections::BTreeMap;

/// A drone follows an assignment for this long after the station made it: 10 s (the design note; D27's 10 s, after
/// which the station counts a drone deaf and stops assigning it).
pub const ORDER_LIVE_TICKS: u64 = 100;

/// The most drones a round counts on, and the most slots it gives: the solver takes a thousand rows and columns
/// together (`MAX_SIDE`), half each. A scenario that selects the central allocation with a larger fleet is refused when
/// it is loaded (`skein-engine`'s scenario validation). A picture with more slots than this gives the first of them,
/// in slot order, and leaves the rest to no drone.
pub const MAX_DRONES: usize = MAX_SIDE / 2;
pub const MAX_SLOTS: usize = MAX_SIDE / 2;

/// A score times this, truncated, is its weight in the assignment: scores are compared to one part in 2^32.
const QUANTUM: f64 = 4_294_967_296.0;

/// A bid's score as the solver's weight: `None` for a score that is not positive.
pub fn weight(score: f64) -> Option<i64> {
    let w = (score * QUANTUM) as i64;
    (w > 0).then_some(w.min(MAX_WEIGHT))
}

/// Whether the station counts on the drone whose last heartbeat is `e`: it hears it, the drone has heard the station
/// within 10 s, and it is no patrol drone.
fn counted(e: &FleetEntry, now: u64, contact_ticks: u64) -> bool {
    e.contact(now, contact_ticks) == Contact::Heard
        && !e.deaf(now, DEAF_TICKS)
        && !matches!(e.activity, Activity::Patrol | Activity::Idle)
}

/// The station's assignment for this round, from its view, its fleet's last heartbeats, its picture and its intent.
pub fn assign(
    view: &StationView<'_>,
    fleet: &BTreeMap<NodeId, FleetEntry>,
    picture: &[Track],
    intent: &MissionIntent,
) -> Assignment {
    assign_within(view, fleet, picture, intent, MAX_DRONES, MAX_SLOTS)
}

/// `assign`, counting on at most `most_drones` drones, the lowest ids, and giving at most `most_slots` slots, the first
/// in slot order. A drone past the bound is in neither of the assignment's lists, as one the station does not hear.
pub fn assign_within(
    view: &StationView<'_>,
    fleet: &BTreeMap<NodeId, FleetEntry>,
    picture: &[Track],
    intent: &MissionIntent,
    most_drones: usize,
    most_slots: usize,
) -> Assignment {
    assert!(
        most_drones <= MAX_DRONES && most_slots <= MAX_SLOTS,
        "{most_drones} drones and {most_slots} slots"
    );
    let contact_ticks = TrackingParams::ticks(view.radio.contact_s, view.dt);
    // Ascending id: the fleet is keyed by it.
    let drones: Vec<(NodeId, &FleetEntry)> = fleet
        .iter()
        .filter(|(_, e)| counted(e, view.tick, contact_ticks))
        .map(|(&id, e)| (id, e))
        .take(most_drones)
        .collect();
    let scoring = Scoring {
        planner: Planner::new(view.drone, view.sensor, view.custody, view.map.terrain),
        roads: view.map.roads,
        areas: &view.mission.areas,
        intent,
    };
    // Slot order: the picture is in identity order, and a track's slots follow each other.
    let slots: Vec<(SlotId, &Track)> = picture
        .iter()
        .filter(|t| t.is_confirmed())
        .flat_map(|t| {
            let (_, count) = scoring.priority(t.id, t.est.pos());
            (0..count).map(move |index| (SlotId { track: t.id, index }, t))
        })
        .take(most_slots)
        .collect();
    let (n, m) = (drones.len(), slots.len());
    let mut weights: Vec<Option<i64>> = vec![None; n * m];
    for (r, (_, e)) in drones.iter().enumerate() {
        for (c, (slot, t)) in slots.iter().enumerate() {
            if scoring.reach(e.pos.horiz(), t.est.pos()).is_none() {
                continue;
            }
            let holder = e.held.is_some_and(|h| h.slot == *slot && !h.handover);
            weights[r * m + c] = scoring
                .bid(e.pos, t.id, t.est.pos(), t.est.vel(), *slot, 0.0, holder)
                .and_then(|(_, alt)| weight(alt.score()));
        }
    }
    let picks = best_assignment(n, m, |r, c| weights[r * m + c]);
    let mut given: Vec<Assigned> = picks
        .iter()
        .zip(&drones)
        .filter_map(|(pick, (id, _))| {
            pick.map(|c| {
                let (slot, t) = slots[c];
                Assigned {
                    slot,
                    holder: *id,
                    report: TrackReport {
                        id: t.id,
                        state: t.est.x,
                        cov: t.est.p,
                        meas_tick: t.meas_tick,
                        source: GROUND_STATION,
                    },
                }
            })
        })
        .collect();
    given.sort_by_key(|a| a.slot);
    let idle = picks
        .iter()
        .zip(&drones)
        .filter(|(pick, _)| pick.is_none())
        .map(|(_, (id, _))| *id)
        .collect();
    Assignment { slots: given, idle }
}

/// The station's report of the track of the slot a newly heard assignment gives a drone, and the tick it was made on:
/// what the drone's tracker fuses (`Perception::step_drone_told`).
pub type Told<'a> = (&'a TrackReport, u64);

/// The newest assignment that covers a drone, as the drone keeps it: when the station made it, the drone's own slot
/// with the station's position for its track, and who holds each slot.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Order {
    /// The assignment's `sent_tick`.
    pub tick: u64,
    /// This drone's slot and where the station holds its track; `None`: counted on, and given no slot.
    pub mine: Option<(SlotId, Vec2)>,
    /// Every slot the assignment gives and its holder, in slot order.
    pub holders: Vec<(SlotId, NodeId)>,
}

impl Order {
    /// Take the newest assignment in `inbox` that the station addressed to `me`, if it is newer than the one `kept`.
    /// Returns the station's report of the track of the slot it gives `me`, if one was taken and gives it a slot.
    pub fn hear<'a>(kept: &mut Option<Self>, inbox: &'a [Message], me: NodeId) -> Option<Told<'a>> {
        let mut told = None;
        for m in inbox {
            let Payload::Assignment(a) = &m.payload else {
                continue;
            };
            if m.from != GROUND_STATION
                || !a.covers(me)
                || kept.as_ref().is_some_and(|k| m.sent_tick <= k.tick)
            {
                continue;
            }
            let mine = a.slots.iter().find(|s| s.holder == me);
            *kept = Some(Self {
                tick: m.sent_tick,
                mine: mine.map(|s| (s.slot, Vec2::new(s.report.state[0], s.report.state[1]))),
                holders: a.slots.iter().map(|s| (s.slot, s.holder)).collect(),
            });
            told = mine.map(|s| (&s.report, m.sent_tick));
        }
        told
    }

    /// This drone's slot is on its own track `id`: the track the station's report of the slot fused into, or started,
    /// in the drone's tracker. Where that is another name than the station's, the drone's stands in its copy of the
    /// order, for its own slot alone; an entry the station made under that name for another drone gives way to it, since
    /// by the drone's tracker the two are one vehicle and the station gave this drone a slot on it.
    pub fn name_mine(&mut self, id: TrackId, me: NodeId) {
        let Some((slot, _)) = &mut self.mine else {
            return;
        };
        let was = *slot;
        if was.track == id {
            return;
        }
        slot.track = id;
        let now = *slot;
        self.holders
            .retain(|&(s, holder)| s != now && (s, holder) != (was, me));
        self.holders.push((now, me));
        self.holders.sort_by_key(|h| h.0);
    }

    /// Whether drone `me`, on the slot `held` when it hears this order, is in a ring of the order's moves: the order
    /// gives it another slot, the drone on that slot now is given another, and so on until one is given `held`. `on`
    /// says which drone is on each slot now, as `me`'s claim table has it. A slot with no drone on it, or a drone the
    /// order gives no slot, ends a chain that is no ring: there the hand-over waits for each successor in turn.
    pub fn ring(&self, me: NodeId, held: SlotId, on: &BTreeMap<SlotId, Claim>) -> bool {
        let Some((mut slot, _)) = self.mine else {
            return false;
        };
        // An order gives each drone one slot, so the walk passes each drone once at most.
        for _ in 0..self.holders.len() {
            if slot == held {
                return false;
            }
            let Some(there) = on.get(&slot).map(|c| c.holder).filter(|&d| d != me) else {
                return false;
            };
            let Some(&(next, _)) = self.holders.iter().find(|h| h.1 == there) else {
                return false;
            };
            if next == held {
                return true;
            }
            if next == slot {
                return false;
            }
            slot = next;
        }
        false
    }

    /// Whether the drone still follows this order at `now`: through 10 s after the station made it.
    pub fn live(&self, now: u64) -> bool {
        now.saturating_sub(self.tick) <= ORDER_LIVE_TICKS
    }

    /// The order's holders as the auction's winners are held, so that the round settles a held slot against either by
    /// the same code. A holder the station named cannot be outbid: its bid stands at infinity.
    pub fn winners(&self) -> BTreeMap<SlotId, Claim> {
        self.holders
            .iter()
            .map(|&(slot, holder)| {
                (
                    slot,
                    Claim {
                        holder,
                        slot: Some(slot),
                        bid: f64::INFINITY,
                        tick: self.tick,
                    },
                )
            })
            .collect()
    }

    /// Follow one of this drone's own identity changes, as its claim table does (`ClaimTable::rename`).
    pub fn rename(&mut self, from: TrackId, to: TrackId) {
        if let Some((slot, _)) = &mut self.mine
            && slot.track == from
        {
            slot.track = to;
        }
        for (slot, _) in &mut self.holders {
            if slot.track == from {
                slot.track = to;
            }
        }
        self.holders.sort_by_key(|h| h.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::msg::Dest;

    fn slot(seq: u32) -> SlotId {
        SlotId {
            track: TrackId { origin: 1, seq },
            index: 0,
        }
    }

    /// The station's report of track `seq`, at (`seq`, 0).
    fn report(seq: u32) -> TrackReport {
        TrackReport {
            id: slot(seq).track,
            state: [f64::from(seq), 0.0, 0.0, 0.0],
            cov: [[0.0; 4]; 4],
            meas_tick: 0,
            source: GROUND_STATION,
        }
    }

    fn assignment(
        from: NodeId,
        sent_tick: u64,
        slots: &[(u32, NodeId)],
        idle: &[NodeId],
    ) -> Message {
        Message {
            from,
            seq: 0,
            to: Dest::Broadcast,
            sent_tick,
            payload: Payload::Assignment(Assignment {
                slots: slots
                    .iter()
                    .map(|&(seq, holder)| Assigned {
                        slot: slot(seq),
                        holder,
                        report: report(seq),
                    })
                    .collect(),
                idle: idle.to_vec(),
            }),
        }
    }

    #[test]
    fn a_score_is_weighed_to_one_part_in_2_to_the_32_and_only_if_positive() {
        assert_eq!(weight(1.0), Some(1 << 32));
        assert_eq!(weight(0.5), Some(1 << 31));
        assert_eq!(weight(105.0), Some(105 << 32));
        assert_eq!(weight(1.0 / QUANTUM), Some(1));
        assert_eq!(weight(0.9 / QUANTUM), None, "under one quantum");
        assert_eq!(weight(0.0), None);
        assert_eq!(weight(-1.0), None);
        assert_eq!(weight(f64::NAN), None);
        assert_eq!(weight(f64::INFINITY), Some(MAX_WEIGHT));
    }

    #[test]
    fn a_drone_keeps_the_newest_assignment_that_covers_it() {
        let mut kept = None;
        // Addressed to drones 2 and 3 only: drone 4 keeps nothing.
        let first = [assignment(0, 100, &[(7, 2)], &[3])];
        assert_eq!(Order::hear(&mut kept, &first, 4), None);
        assert_eq!(kept, None);
        // Drone 3 is idle in it: kept, and with no slot there is no report for it.
        assert_eq!(Order::hear(&mut kept, &first, 3), None);
        let idle = Order {
            tick: 100,
            mine: None,
            holders: vec![(slot(7), 2)],
        };
        assert_eq!(kept, Some(idle.clone()));
        // An older one, and one of the same tick, change nothing; nor does a newer one that does not cover it, nor one
        // that is not the station's.
        for m in [
            assignment(0, 90, &[(7, 3)], &[]),
            assignment(0, 100, &[(7, 3)], &[]),
            assignment(0, 110, &[(7, 2)], &[]),
            assignment(5, 120, &[(7, 3)], &[]),
        ] {
            assert_eq!(Order::hear(&mut kept, &[m], 3), None);
            assert_eq!(kept, Some(idle.clone()));
        }
        // A newer one that gives it a slot: with it, the station's report of that slot's track, and no other's.
        let newer = [assignment(0, 110, &[(7, 2), (9, 3)], &[])];
        assert_eq!(Order::hear(&mut kept, &newer, 3), Some((&report(9), 110)));
        // Heard again, it is not newer: nothing is taken, and nothing told.
        assert_eq!(Order::hear(&mut kept, &newer, 3), None);
        assert_eq!(
            kept,
            Some(Order {
                tick: 110,
                mine: Some((slot(9), Vec2::new(9.0, 0.0))),
                holders: vec![(slot(7), 2), (slot(9), 3)],
            })
        );
    }

    #[test]
    fn an_order_is_followed_through_10_s_and_not_after() {
        let o = Order {
            tick: 100,
            mine: None,
            holders: vec![],
        };
        assert!(o.live(100) && o.live(100 + ORDER_LIVE_TICKS));
        assert!(!o.live(101 + ORDER_LIVE_TICKS));
        assert_eq!(ORDER_LIVE_TICKS, 100, "10 s");
    }

    #[test]
    fn an_orders_holders_stand_as_winners_no_bid_can_beat() {
        let o = Order {
            tick: 40,
            mine: None,
            holders: vec![(slot(1), 6), (slot(2), 3)],
        };
        let w = o.winners();
        assert_eq!(w.len(), 2);
        assert_eq!((w[&slot(1)].holder, w[&slot(2)].holder), (6, 3));
        assert!(w.values().all(|c| c.bid == f64::INFINITY && c.tick == 40));
    }

    #[test]
    fn a_drones_slot_takes_the_drones_name_for_its_track() {
        let (me, other) = (5, 6);
        let order = || Order {
            tick: 40,
            mine: Some((slot(9), Vec2::ZERO)),
            holders: vec![(slot(2), other), (slot(9), me)],
        };
        let track = |seq| slot(seq).track;
        // The same name: nothing moves.
        let mut o = order();
        o.name_mine(track(9), me);
        assert_eq!(o, order());
        // The drone holds the vehicle as track 4: its slot is on that track, and the station's other slots stand.
        o.name_mine(track(4), me);
        assert_eq!(o.mine, Some((slot(4), Vec2::ZERO)));
        assert_eq!(o.holders, vec![(slot(2), other), (slot(4), me)]);
        // The station gave another drone a slot under the drone's name for its own: this drone's stands.
        let mut o = order();
        o.name_mine(track(2), me);
        assert_eq!(o.mine, Some((slot(2), Vec2::ZERO)));
        assert_eq!(o.holders, vec![(slot(2), me)]);
        // The slot's index is the station's: the second slot of a track stays its second.
        let second = SlotId {
            track: track(9),
            index: 1,
        };
        let mut o = Order {
            tick: 40,
            mine: Some((second, Vec2::ZERO)),
            holders: vec![(slot(9), other), (second, me)],
        };
        o.name_mine(track(4), me);
        assert_eq!(
            o.mine.unwrap().0,
            SlotId {
                index: 1,
                ..slot(4)
            }
        );
        assert_eq!(
            o.holders,
            vec![
                (
                    SlotId {
                        index: 1,
                        ..slot(4)
                    },
                    me
                ),
                (slot(9), other)
            ]
        );
        // Counted on and given no slot: nothing to name.
        let mut idle = Order {
            tick: 40,
            mine: None,
            holders: vec![(slot(9), other)],
        };
        idle.name_mine(track(4), me);
        assert_eq!(idle.holders, vec![(slot(9), other)]);
    }

    /// Who is on each slot now: (slot's track, drone) pairs.
    fn on(now: &[(u32, NodeId)]) -> BTreeMap<SlotId, Claim> {
        now.iter()
            .map(|&(seq, holder)| {
                let claim = Claim {
                    holder,
                    slot: Some(slot(seq)),
                    bid: 1.0,
                    tick: 0,
                };
                (slot(seq), claim)
            })
            .collect()
    }

    /// Drone 1's order: it is given track `mine`'s slot, and `others` are (track, drone) pairs.
    fn moves(mine: u32, others: &[(u32, NodeId)]) -> Order {
        let mut holders: Vec<(SlotId, NodeId)> =
            others.iter().map(|&(seq, d)| (slot(seq), d)).collect();
        holders.push((slot(mine), 1));
        holders.sort_by_key(|h| h.0);
        Order {
            tick: 40,
            mine: Some((slot(mine), Vec2::ZERO)),
            holders,
        }
    }

    #[test]
    fn a_ring_is_an_order_whose_moves_lead_back_to_the_drones_own_slot() {
        // Drone 1 is on track 10's slot. A swap: it is given 20, where drone 2 is, and drone 2 is given 10.
        assert!(moves(20, &[(10, 2)]).ring(1, slot(10), &on(&[(10, 1), (20, 2)])));
        // A ring of three: 1 to 20 where 2 is, 2 to 30 where 3 is, 3 to 10.
        let three = moves(20, &[(30, 2), (10, 3)]);
        let now = on(&[(10, 1), (20, 2), (30, 3)]);
        assert!(three.ring(1, slot(10), &now));
        // Every member sees it: drone 2's own copy of the same order, from its slot.
        let mut second = three.clone();
        second.mine = Some((slot(30), Vec2::ZERO));
        assert!(second.ring(2, slot(20), &now));
        // A chain that does not close: drone 3 is given 40, where nobody is. And one whose last drone is given nothing.
        assert!(!moves(20, &[(30, 2), (40, 3), (10, 4)]).ring(1, slot(10), &now));
        assert!(!moves(20, &[(30, 2), (10, 4)]).ring(1, slot(10), &now));
        // Its new slot has no drone on it, or the drone on it is given nothing, or stays: a hand-over like any other.
        assert!(!moves(20, &[(10, 2)]).ring(1, slot(10), &on(&[(10, 1)])));
        assert!(!moves(20, &[(10, 3)]).ring(1, slot(10), &on(&[(10, 1), (20, 2)])));
        // It is given the slot it is on, or no slot: no move at all.
        assert!(!moves(10, &[(20, 2)]).ring(1, slot(10), &on(&[(10, 1), (20, 2)])));
        let mut idle = moves(20, &[(10, 2)]);
        idle.mine = None;
        assert!(!idle.ring(1, slot(10), &on(&[(10, 1), (20, 2)])));
        // The table has this drone itself on its new slot (a stale claim): no ring to wait in.
        assert!(!moves(20, &[(10, 2)]).ring(1, slot(10), &on(&[(10, 1), (20, 1)])));
    }

    #[test]
    fn an_order_follows_the_drones_own_renames() {
        let mut o = Order {
            tick: 40,
            mine: Some((slot(9), Vec2::ZERO)),
            holders: vec![(slot(2), 3), (slot(9), 5)],
        };
        o.rename(TrackId { origin: 1, seq: 9 }, TrackId { origin: 1, seq: 0 });
        assert_eq!(o.mine, Some((slot(0), Vec2::ZERO)));
        assert_eq!(o.holders, vec![(slot(0), 5), (slot(2), 3)], "in slot order");
    }
}
