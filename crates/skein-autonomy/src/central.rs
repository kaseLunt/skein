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
//!   and only within `custody.bid_radius_m`. The same function the drone bids with (`score.rs`), not a copy. The slot
//!   a heartbeat reports is named as the drone names its track, with the drone's position for it: the station
//!   resolves the two to a track of its picture, as a drone resolves a teammate's claim (`resolve.rs`), and the bonus
//!   goes to that track's slot of the same index;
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
//! gave it in place of bidding. The station's holders are named as the station names their tracks, each with the
//! station's position for it, and the drone resolves each to a track of its own by the rule it resolves a claim by
//! (`Order::winners`, `resolve.rs`): so it knows its successor on a vehicle the two name differently, and takes no
//! slot of another vehicle for its own because the names agree. It still chooses its own observation point, hands a
//! slot over by the same make-before-break rule, searches when it has no slot, and gossips its claim, so that the
//! auction's table is current when it has to fall back. With no live order its round is the auction, the same code as
//! in every other arm.
//!
//! **A ring of moves** is a known limit of the arm. An exact assignment can move drones in a ring, each to a slot
//! another of them holds: a swap of two, or more. Every member's successor is then itself waiting to be succeeded.
//! Most rings end within a second or two: a member already sees its new vehicle and reports it, or is not watching
//! its own and lets go at once, or the station's next order calls the moves off. Where none of that happens the
//! members wait out the hand-over's 30 s. A rule that had such a drone leave at once was built and measured, and
//! taken out (the design note's third addendum): the wait was rare, the rule carried out swaps the station would
//! have called off a second later, and it made the one hand-over that left a vehicle before its successor reported.

use crate::assignment::{MAX_SIDE, MAX_WEIGHT, best_assignment};
use crate::observe::Planner;
use crate::release::DEAF_TICKS;
use crate::resolve::Reader;
use crate::score::Scoring;
use crate::station::{Contact, FleetEntry};
use crate::track::Track;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::MissionIntent;
use skein_model::msg::{
    Assigned, Assignment, Claim, Claimed, GROUND_STATION, Message, NodeId, Payload, SlotId,
    TrackId, TrackReport,
};
use skein_model::params::TrackingParams;
use skein_model::view::{Activity, Resolved, StationView};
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
    // The slot of the picture each drone holds, by its last heartbeat: the slot it reports, under its own name for
    // the track and with its own position for it at that heartbeat's tick, resolved to a track of the picture. A drone
    // handing its slot over holds none, and neither does one whose slot resolves to no track of the picture.
    let reader = Reader::new(picture, view.tick, view.dt, view.tracking, view.custody);
    let holds: Vec<Option<SlotId>> = drones
        .iter()
        .map(|(_, e)| {
            let held = e.held.filter(|h| !h.handover)?;
            match reader.resolve(held.slot.track, held.pos, e.reported_tick) {
                Resolved::Track(track) => Some(SlotId {
                    track,
                    index: held.slot.index,
                }),
                Resolved::Unknown | Resolved::Elsewhere => None,
            }
        })
        .collect();
    let mut weights: Vec<Option<i64>> = vec![None; n * m];
    for (r, (_, e)) in drones.iter().enumerate() {
        for (c, (slot, t)) in slots.iter().enumerate() {
            if scoring.reach(e.pos.horiz(), t.est.pos()).is_none() {
                continue;
            }
            let holder = holds[r] == Some(*slot);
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
    /// The assignment's `sent_tick`: the tick the station's positions hold at, since its report of a track is its
    /// picture's estimate on the tick it decides.
    pub tick: u64,
    /// This drone's slot, under the drone's own name for its track (`name_mine`), and where the station holds that
    /// track; `None`: counted on, and given no slot.
    pub mine: Option<(SlotId, Vec2)>,
    /// Every slot the assignment gives, as the station made it, and its holder, in the station's slot order: the
    /// slot under the station's name for its track, and where the station held that track at `tick`.
    pub holders: Vec<(Claimed, NodeId)>,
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
            let held_at = |s: &Assigned| Vec2::new(s.report.state[0], s.report.state[1]);
            *kept = Some(Self {
                tick: m.sent_tick,
                mine: mine.map(|s| (s.slot, held_at(s))),
                holders: (a.slots.iter())
                    .map(|s| {
                        let on = Claimed {
                            slot: s.slot,
                            pos: held_at(s),
                        };
                        (on, s.holder)
                    })
                    .collect(),
            });
            told = mine.map(|s| (&s.report, m.sent_tick));
        }
        told
    }

    /// This drone's slot is on its own track `id`: the track the station's report of the slot fused into, or started,
    /// in the drone's tracker. Where that is another name than the station's, the drone's stands in its copy of the
    /// order, for its own slot alone. The station's other slots stand as it made them: which of the drone's tracks
    /// each is on is resolved by position, round by round (`winners`).
    pub fn name_mine(&mut self, id: TrackId) {
        if let Some((slot, _)) = &mut self.mine {
            slot.track = id;
        }
    }

    /// Whether the drone still follows this order at `now`: through 10 s after the station made it.
    pub fn live(&self, now: u64) -> bool {
        now.saturating_sub(self.tick) <= ORDER_LIVE_TICKS
    }

    /// The order's holders as the auction's winners are held, by drone `me`'s own slots, so that its round settles a
    /// held slot against either by the same code. A holder the station named cannot be outbid: its bid stands at
    /// infinity.
    ///
    /// Each of the station's slots is resolved to one of the drone's tracks as a teammate's claim is (`resolve.rs`),
    /// at the tick the station made the order, and stands on that track's slot of the same index; one about another
    /// vehicle than the drone's track of that name stands on none. Two that land on one slot (the station holds one
    /// vehicle as two tracks) leave the lower drone id. The drone's own slot is not resolved: it is the slot `mine`
    /// names, and there the drone stands, whoever else the station's names put on it, since the station gave it that
    /// slot.
    ///
    /// An order is followed for 10 s, twice a claim's lease, and the gate grows with the age of what it places: at
    /// that limit it reaches between 280 m and 300 m around a tight track, some 250 m of it process noise over the
    /// 10 s, so a slot of the station's on another vehicle that near resolves to the drone's track.
    pub fn winners(&self, reader: &Reader<'_>, me: NodeId) -> BTreeMap<SlotId, Claim> {
        let standing = |on: Claimed, holder: NodeId| Claim {
            holder,
            on: Some(on),
            bid: f64::INFINITY,
            tick: self.tick,
        };
        let mut out: BTreeMap<SlotId, Claim> = BTreeMap::new();
        for &(on, holder) in &self.holders {
            if holder == me {
                continue;
            }
            let Some(slot) = reader.slot(&on, self.tick).1 else {
                continue;
            };
            if out.get(&slot).is_none_or(|w| holder < w.holder) {
                out.insert(slot, standing(on, holder));
            }
        }
        if let Some((slot, pos)) = self.mine {
            out.insert(slot, standing(Claimed { slot, pos }, me));
        }
        out
    }

    /// Follow one of this drone's own identity changes in its own slot, as its own claim does
    /// (`ClaimTable::rename`). The station's slots keep the station's names.
    pub fn rename(&mut self, from: TrackId, to: TrackId) {
        if let Some((slot, _)) = &mut self.mine
            && slot.track == from
        {
            slot.track = to;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::track::kf::Estimate;
    use skein_model::linalg;
    use skein_model::msg::Dest;
    use skein_model::params::CustodyParams;

    const DT: f64 = 0.1;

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

    /// The station's slot on track `seq` as an order keeps it: under the station's name, where `report` has it.
    fn made(seq: u32) -> Claimed {
        Claimed {
            slot: slot(seq),
            pos: Vec2::new(f64::from(seq), 0.0),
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

    /// A confirmed track of the drone's at `pos`, moving at `vel`, 4 m and 3 m/s per axis.
    fn track(id: TrackId, pos: Vec2, vel: Vec2) -> Track {
        Track::confirmed(
            id,
            Estimate {
                x: [pos.e, pos.n, vel.e, vel.n],
                p: linalg::diag([16.0, 16.0, 9.0, 9.0]),
            },
            0,
        )
    }

    /// The order's winners as drone `me` reads them at `now` through `tracks`.
    fn winners(o: &Order, tracks: &[Track], me: NodeId, now: u64) -> BTreeMap<SlotId, Claim> {
        let (tracking, custody) = (TrackingParams::default(), CustodyParams::default());
        o.winners(&Reader::new(tracks, now, DT, &tracking, &custody), me)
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
        // Drone 3 is idle in it: kept, and with no slot there is no report for it. Every slot is kept as the station
        // made it, with the station's position for its track.
        assert_eq!(Order::hear(&mut kept, &first, 3), None);
        let idle = Order {
            tick: 100,
            mine: None,
            holders: vec![(made(7), 2)],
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
                holders: vec![(made(7), 2), (made(9), 3)],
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
            holders: vec![(made(1), 6), (made(2), 3)],
        };
        // A drone with no track of its own: each slot stands under the station's name for it.
        let w = winners(&o, &[], 9, 45);
        assert_eq!(w.len(), 2);
        assert_eq!((w[&slot(1)].holder, w[&slot(2)].holder), (6, 3));
        assert!(w.values().all(|c| c.bid == f64::INFINITY && c.tick == 40));
        assert_eq!(w[&slot(1)].on, Some(made(1)), "as the station made it");
    }

    /// The central arm's half of the fault (design note `2026-11-24-identity-under-scarcity`, "What is built", 3): a
    /// drone read the station's holders by name. The station and a drone name one vehicle differently, so by name the
    /// drone did not know its successor; and where the station's name for another vehicle was the drone's own for
    /// its track, by name the drone gave its vehicle up.
    #[test]
    fn an_orders_slots_are_read_through_the_drones_own_tracks() {
        let (x, s, far) = (slot(4).track, slot(9).track, Vec2::new(5000.0, 0.0));
        let here = Vec2::new(2000.0, 3000.0);
        let on = |track, pos| Claimed {
            slot: SlotId { track, index: 0 },
            pos,
        };
        // The drone, 5, holds a vehicle as X. The station holds it as S, and gives its slot to drone 6.
        let tracks = [track(x, here, Vec2::ZERO)];
        let o = Order {
            tick: 40,
            mine: None,
            holders: vec![(on(s, here + Vec2::new(6.0, -3.0)), 6)],
        };
        assert!(
            tracks.iter().all(|t| t.id != s),
            "the premise: the drone has no track S"
        );
        let w = winners(&o, &tracks, 5, 40);
        assert_eq!(w.len(), 1);
        assert_eq!(w[&slot(4)].holder, 6, "on the drone's slot of its track X");
        // The station gives drone 3 a slot it names X, on another vehicle 3 km off: by name it is the drone's slot,
        // and by position it is on no track of the drone's, and stands on none of its slots.
        let o = Order {
            tick: 40,
            mine: None,
            holders: vec![(on(x, far), 3)],
        };
        assert_eq!(
            o.holders[0].0.slot,
            slot(4),
            "the premise: the drone's own name"
        );
        assert!(winners(&o, &tracks, 5, 40).is_empty());
        // The slot's index is the station's.
        let second = Claimed {
            slot: SlotId { track: s, index: 1 },
            pos: here,
        };
        let o = Order {
            tick: 40,
            mine: None,
            holders: vec![(on(s, here), 6), (second, 7)],
        };
        let w = winners(&o, &tracks, 5, 40);
        let at = |index| SlotId { track: x, index };
        assert_eq!((w[&at(0)].holder, w[&at(1)].holder, w.len()), (6, 7, 2));
    }

    #[test]
    fn two_of_the_stations_slots_on_one_of_the_drones_leave_the_lower_id() {
        let (x, s, t) = (slot(4).track, slot(8).track, slot(9).track);
        let here = Vec2::new(2000.0, 3000.0);
        let tracks = [track(x, here, Vec2::ZERO)];
        let on = |track| Claimed {
            slot: SlotId { track, index: 0 },
            pos: here,
        };
        // The station holds the vehicle as two tracks, and gives one to drone 7 and one to drone 6.
        for holders in [vec![(on(s), 7), (on(t), 6)], vec![(on(s), 6), (on(t), 7)]] {
            let o = Order {
                tick: 40,
                mine: None,
                holders,
            };
            let w = winners(&o, &tracks, 5, 40);
            assert_eq!((w.len(), w[&slot(4)].holder), (1, 6));
        }
    }

    #[test]
    fn a_drone_stands_on_its_own_slot_whoever_else_the_stations_names_put_there() {
        let (x, s, t) = (slot(4).track, slot(8).track, slot(9).track);
        let here = Vec2::new(2000.0, 3000.0);
        let tracks = [track(x, here, Vec2::ZERO)];
        let on = |track| Claimed {
            slot: SlotId { track, index: 0 },
            pos: here,
        };
        // The station holds the drone's vehicle as S and as T. It gave the drone the slot on S, which the drone took
        // under its own name X; the slot on T it gave to another drone, of a lower id or a higher.
        for (me, other) in [(5, 3), (5, 7)] {
            let o = Order {
                tick: 40,
                mine: Some((slot(4), here)),
                holders: vec![(on(s), me), (on(t), other)],
            };
            let reader_alone = Order {
                mine: None,
                ..o.clone()
            };
            assert_eq!(
                winners(&reader_alone, &tracks, 0, 40)[&slot(4)].holder,
                me.min(other),
                "the premise: resolved like any other, the lower id would stand"
            );
            let w = winners(&o, &tracks, me, 40);
            assert_eq!((w.len(), w[&slot(4)].holder), (1, me), "other {other}");
            assert_eq!(
                w[&slot(4)].on,
                Some(Claimed {
                    slot: slot(4),
                    pos: here
                })
            );
        }
        // Its own entry is not resolved: the station places its track 3 km from where the drone holds it, and it
        // stands on its slot all the same. The station's entry for it, by the station's name, is not read twice.
        let o = Order {
            tick: 40,
            mine: Some((slot(4), Vec2::new(5000.0, 3000.0))),
            holders: vec![(
                Claimed {
                    slot: SlotId { track: s, index: 0 },
                    pos: Vec2::new(5000.0, 3000.0),
                },
                5,
            )],
        };
        let w = winners(&o, &tracks, 5, 40);
        assert_eq!((w.len(), w[&slot(4)].holder), (1, 5));
    }

    #[test]
    fn the_stations_position_is_compared_at_the_tick_the_order_was_made() {
        let (x, s) = (slot(4).track, slot(9).track);
        // The drone's track is at 2,150 m east at tick 100, driving east at 15 m/s: 10 s before, when the station made
        // the order, it was at 2,000 m, which is where the station held it.
        let tracks = [track(x, Vec2::new(2150.0, 3000.0), Vec2::new(15.0, 0.0))];
        let o = Order {
            tick: 0,
            mine: None,
            holders: vec![(
                Claimed {
                    slot: SlotId { track: s, index: 0 },
                    pos: Vec2::new(2000.0, 3000.0),
                },
                6,
            )],
        };
        assert_eq!(winners(&o, &tracks, 5, 100)[&slot(4)].holder, 6);
        // The premise: read as the track's place now, 150 m off, it is outside a gate that reaches under 90 m.
        let stale = Order { tick: 100, ..o };
        assert!(!winners(&stale, &tracks, 5, 100).contains_key(&slot(4)));
    }

    /// How far the gate reaches at the order's age limit, which is twice a claim's: an order is followed for 10 s,
    /// and over 10 s process noise alone is 58 m an axis. Around a tight track at rest the gate then reaches between
    /// 280 m and 300 m (293 m with the claimant's error at 20 m, 283 m at 10 m), where around a fresh claim it
    /// reaches under 90 m. A limit of the arm as built, stated and not bounded in code.
    #[test]
    fn at_the_orders_age_limit_the_gate_reaches_nearly_300_m() {
        let (x, s) = (slot(4).track, slot(9).track);
        let here = Vec2::new(2000.0, 3000.0);
        let tracks = [track(x, here, Vec2::ZERO)];
        let reached = |off: f64, age: u64| {
            let o = Order {
                tick: 0,
                mine: None,
                holders: vec![(
                    Claimed {
                        slot: SlotId { track: s, index: 0 },
                        pos: here + Vec2::new(off, 0.0),
                    },
                    6,
                )],
            };
            assert!(o.live(age) && !o.live(ORDER_LIVE_TICKS + 1));
            winners(&o, &tracks, 5, age).contains_key(&slot(4))
        };
        assert!(reached(280.0, ORDER_LIVE_TICKS));
        assert!(!reached(300.0, ORDER_LIVE_TICKS));
        // The premise: it is the order's age that carries it so far. On the tick the order is made the same slot,
        // 280 m off, is on none of the drone's tracks, and nothing past 90 m is.
        assert!(!reached(280.0, 0));
        assert!(!reached(90.0, 0));
        assert!(reached(40.0, 0));
    }

    #[test]
    fn a_drones_slot_takes_the_drones_name_for_its_track() {
        let (me, other) = (5, 6);
        let order = || Order {
            tick: 40,
            mine: Some((slot(9), Vec2::ZERO)),
            holders: vec![(made(2), other), (made(9), me)],
        };
        let track = |seq| slot(seq).track;
        // The same name: nothing moves.
        let mut o = order();
        o.name_mine(track(9));
        assert_eq!(o, order());
        // The drone holds the vehicle as track 4: its slot is on that track, and the station's slots stand as the
        // station made them, its own for this drone among them.
        o.name_mine(track(4));
        assert_eq!(o.mine, Some((slot(4), Vec2::ZERO)));
        assert_eq!(o.holders, order().holders);
        // The station gave another drone a slot under the drone's name for its own: that entry stands too, and is
        // read by its position.
        let mut o = order();
        o.name_mine(track(2));
        assert_eq!(o.mine, Some((slot(2), Vec2::ZERO)));
        assert_eq!(o.holders, order().holders);
        // The slot's index is the station's: the second slot of a track stays its second.
        let second = SlotId {
            track: track(9),
            index: 1,
        };
        let mut o = Order {
            tick: 40,
            mine: Some((second, Vec2::ZERO)),
            holders: vec![],
        };
        o.name_mine(track(4));
        assert_eq!(
            o.mine.unwrap().0,
            SlotId {
                index: 1,
                ..slot(4)
            }
        );
        // Counted on and given no slot: nothing to name.
        let mut idle = Order {
            tick: 40,
            mine: None,
            holders: vec![(made(9), other)],
        };
        idle.name_mine(track(4));
        assert_eq!((idle.mine, idle.holders), (None, vec![(made(9), other)]));
    }

    #[test]
    fn an_order_follows_the_drones_own_renames_in_its_own_slot_alone() {
        let mut o = Order {
            tick: 40,
            mine: Some((slot(9), Vec2::ZERO)),
            holders: vec![(made(2), 3), (made(9), 5)],
        };
        o.rename(TrackId { origin: 1, seq: 9 }, TrackId { origin: 1, seq: 0 });
        assert_eq!(o.mine, Some((slot(0), Vec2::ZERO)));
        assert_eq!(
            o.holders,
            vec![(made(2), 3), (made(9), 5)],
            "the station's names stand"
        );
        // A rename of a track the drone's slot is not on moves nothing.
        let before = o.clone();
        o.rename(TrackId { origin: 1, seq: 2 }, TrackId { origin: 1, seq: 7 });
        assert_eq!(o, before);
    }
}
