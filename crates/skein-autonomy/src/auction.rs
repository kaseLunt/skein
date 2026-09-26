//! The custody auction (spec §6.5): a consensus-based bundle auction with bundle length 1.
//!
//! Every drone keeps the latest claim it has heard from each drone, its own included. A claim
//! names one slot (or none) and a bid, stamped with the tick it was made; a holder's newer claim
//! replaces its older one. While every copy of a holder's claim at a given tick is identical,
//! merging is idempotent, commutative and associative, and every drone that has heard the same
//! claims derives the same winners: for each slot the highest unexpired bid, ties to the lower
//! drone id. After a local rename (`ClaimTable::rename`) a re-gossiped copy of an equal-tick claim
//! can differ, and the first copy to arrive stays; that is an M2 item. Drones gossip their own
//! claim and the winning claims they know. A drone without a slot claims the slot where its bid
//! is best among those it can win: unclaimed slots, and slots whose winning bid its own exceeds
//! by the hysteresis margin.

use serde::{Deserialize, Serialize};
use skein_model::msg::{Claim, NodeId, SlotId, TrackId};
use std::collections::BTreeMap;

/// The latest claim of every drone heard from, indexed by drone id.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ClaimTable {
    latest: Vec<Option<Claim>>,
}

impl ClaimTable {
    /// Merge one claim: it replaces its holder's claim only when it is newer.
    pub fn merge(&mut self, c: Claim) {
        let i = c.holder as usize;
        if self.latest.len() <= i {
            self.latest.resize(i + 1, None);
        }
        if self.latest[i].is_none_or(|old| c.tick > old.tick) {
            self.latest[i] = Some(c);
        }
    }

    pub fn get(&self, holder: NodeId) -> Option<Claim> {
        self.latest.get(holder as usize).copied().flatten()
    }

    /// Whether `c` has expired at `now`: made more than `lease` ticks ago.
    pub fn expired(c: &Claim, now: u64, lease: u64) -> bool {
        now.saturating_sub(c.tick) > lease
    }

    /// The winning claim of every slot with an unexpired claim, in slot order.
    pub fn winners(&self, now: u64, lease: u64) -> BTreeMap<SlotId, Claim> {
        let mut out: BTreeMap<SlotId, Claim> = BTreeMap::new();
        for c in self.latest.iter().flatten() {
            let Some(slot) = c.slot else { continue };
            if Self::expired(c, now, lease) {
                continue;
            }
            // Holders are visited in ascending id, so on equal bids the lower id stays.
            match out.get(&slot) {
                Some(w) if w.bid >= c.bid => {}
                _ => {
                    out.insert(slot, *c);
                }
            }
        }
        out
    }

    /// Slots whose latest claim expired at `now` (for the "lease expired" reason).
    pub fn expired_slots(&self, now: u64, lease: u64) -> Vec<SlotId> {
        let mut out: Vec<SlotId> = self
            .latest
            .iter()
            .flatten()
            .filter(|c| Self::expired(c, now, lease))
            .filter_map(|c| c.slot)
            .collect();
        out.sort();
        out.dedup();
        out
    }

    /// Rename every stored claim on track `from` to name `to` instead, keeping its slot's index,
    /// its holder, its bid and its tick. A track's identity can change (a report fusion, spec
    /// §6.3); without this, a claim on the old identity stays stored under it, and a node that
    /// applies the same rename to its own tracks sees the new identity's slot as unclaimed.
    pub fn rename(&mut self, from: TrackId, to: TrackId) {
        for c in self.latest.iter_mut().flatten() {
            if let Some(slot) = &mut c.slot
                && slot.track == from
            {
                slot.track = to;
            }
        }
    }
}

/// The bid this drone must beat to take `slot` from its winner: zero for an unclaimed slot (any
/// positive bid wins it), the winner's bid raised by the hysteresis margin otherwise. `None` when
/// this drone is the winner.
pub fn to_beat(
    winners: &BTreeMap<SlotId, Claim>,
    slot: SlotId,
    me: NodeId,
    hysteresis: f64,
) -> Option<f64> {
    match winners.get(&slot) {
        None => Some(0.0),
        Some(w) if w.holder == me => None,
        Some(w) => Some(w.bid * (1.0 + hysteresis)),
    }
}

/// The slot a drone without one should claim: the highest bid that beats `to_beat`, ties to the
/// lower slot. `bids` holds this drone's bid for each slot it considered.
pub fn choose(
    bids: &[(SlotId, f64)],
    winners: &BTreeMap<SlotId, Claim>,
    me: NodeId,
    hysteresis: f64,
) -> Option<(SlotId, f64)> {
    let mut best: Option<(SlotId, f64)> = None;
    for &(slot, bid) in bids {
        let Some(threshold) = to_beat(winners, slot, me, hysteresis) else {
            continue;
        };
        if bid > threshold
            && bid > 0.0
            && best.is_none_or(|b| bid > b.1 || (bid == b.1 && slot < b.0))
        {
            best = Some((slot, bid));
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;
    use skein_model::msg::TrackId;

    fn slot(seq: u32) -> SlotId {
        SlotId {
            track: TrackId { origin: 1, seq },
            index: 0,
        }
    }

    fn claim(holder: NodeId, s: Option<u32>, bid: f64, tick: u64) -> Claim {
        Claim {
            holder,
            slot: s.map(slot),
            bid,
            tick,
        }
    }

    #[test]
    fn a_holders_newer_claim_replaces_its_older_one_in_any_order() {
        let old = claim(3, Some(0), 0.9, 10);
        let new = claim(3, Some(0), 0.4, 20);
        let mut a = ClaimTable::default();
        a.merge(old);
        a.merge(new);
        let mut b = ClaimTable::default();
        b.merge(new);
        b.merge(old);
        b.merge(new);
        assert_eq!(a, b);
        assert_eq!(a.get(3), Some(new));
    }

    #[test]
    fn the_highest_bid_wins_and_ties_go_to_the_lower_id() {
        let mut t = ClaimTable::default();
        for c in [
            claim(5, Some(0), 0.5, 1),
            claim(2, Some(0), 0.5, 1),
            claim(7, Some(1), 0.3, 1),
            claim(9, Some(1), 0.8, 1),
            claim(4, None, 0.0, 1),
        ] {
            t.merge(c);
        }
        let w = t.winners(1, 50);
        assert_eq!(w.len(), 2);
        assert_eq!(w[&slot(0)].holder, 2);
        assert_eq!(w[&slot(1)].holder, 9);
    }

    #[test]
    fn claims_expire_after_the_lease() {
        let mut t = ClaimTable::default();
        t.merge(claim(2, Some(0), 0.9, 100));
        assert_eq!(t.winners(150, 50).len(), 1);
        assert!(t.winners(151, 50).is_empty());
        assert_eq!(t.expired_slots(151, 50), vec![slot(0)]);
    }

    #[test]
    fn renaming_a_track_moves_its_claims_slot_but_keeps_everything_else() {
        let mut t = ClaimTable::default();
        t.merge(claim(2, Some(0), 0.5, 10));
        // A claim on a different track is untouched.
        t.merge(claim(5, Some(1), 0.3, 10));
        let renamed = TrackId { origin: 1, seq: 9 };
        t.rename(TrackId { origin: 1, seq: 0 }, renamed);
        assert_eq!(
            t.get(2),
            Some(Claim {
                holder: 2,
                slot: Some(SlotId {
                    track: renamed,
                    index: 0,
                }),
                bid: 0.5,
                tick: 10,
            })
        );
        assert_eq!(t.get(5), Some(claim(5, Some(1), 0.3, 10)));
    }

    #[test]
    fn a_challenger_needs_the_hysteresis_margin() {
        let mut t = ClaimTable::default();
        t.merge(claim(2, Some(0), 0.5, 1));
        let w = t.winners(1, 50);
        assert_eq!(choose(&[(slot(0), 0.54)], &w, 3, 0.1), None);
        assert_eq!(
            choose(&[(slot(0), 0.56)], &w, 3, 0.1),
            Some((slot(0), 0.56))
        );
        // An unclaimed slot is won by any positive bid, and the best eligible slot is chosen.
        assert_eq!(
            choose(&[(slot(0), 0.54), (slot(1), 0.2)], &w, 3, 0.1),
            Some((slot(1), 0.2))
        );
        // The winner itself has nothing to beat.
        assert_eq!(to_beat(&w, slot(0), 2, 0.1), None);
    }

    /// One synchronous round for `n` drones with static bids: each merges the claims announced
    /// in the previous round, then a drone that lost its slot releases it and a drone without a
    /// slot claims the best slot it can win. Returns the claims announced this round.
    fn round(
        tables: &mut [ClaimTable],
        held: &mut [Option<SlotId>],
        bids: &[Vec<f64>],
        inbox: &[Claim],
        now: u64,
        h: f64,
    ) -> Vec<Claim> {
        let lease = 1000;
        let mut out = Vec::new();
        for d in 0..tables.len() {
            let me = d as NodeId + 1;
            for c in inbox {
                tables[d].merge(*c);
            }
            let w = tables[d].winners(now, lease);
            if let Some(s) = held[d]
                && w.get(&s).is_some_and(|c| c.holder != me)
            {
                held[d] = None;
            }
            if held[d].is_none() {
                let mine: Vec<(SlotId, f64)> = bids[d]
                    .iter()
                    .enumerate()
                    .map(|(k, &b)| (slot(k as u32), b))
                    .collect();
                held[d] = choose(&mine, &w, me, h).map(|(s, _)| s);
            }
            let c = Claim {
                holder: me,
                slot: held[d],
                bid: held[d].map_or(0.0, |s| bids[d][s.track.seq as usize]),
                tick: now,
            };
            tables[d].merge(c);
            out.push(c);
        }
        out
    }

    /// The number of rounds after which a static case's assignment never changed again, over
    /// `rounds` synchronous rounds.
    fn settled_after(bids: &[Vec<f64>], h: f64, rounds: usize) -> usize {
        let mut tables = vec![ClaimTable::default(); bids.len()];
        let mut held = vec![None; bids.len()];
        let mut inbox = Vec::new();
        let mut last = held.clone();
        let mut settled = 0;
        for r in 0..rounds {
            inbox = round(&mut tables, &mut held, bids, &inbox, r as u64 + 1, h);
            if held != last {
                last = held.clone();
                settled = r + 1;
            }
        }
        settled
    }

    /// How fast the auction settles in practice, on 5,000 static cases of 1–12 drones and 1–10
    /// slots drawn from counter-based randomness. Printed for the release and study notes:
    /// `cargo test -p skein-autonomy --lib settles -- --nocapture`.
    #[test]
    fn the_auction_settles_within_a_few_rounds() {
        use skein_model::rng::{Stream, draw, unit};
        let cases = 5000u64;
        let (mut sum, mut worst) = (0, 0);
        for case in 0..cases {
            let drones = 1 + (draw(case, Stream::Autonomy, 0, 0, 0) % 12) as usize;
            let slots = 1 + (draw(case, Stream::Autonomy, 0, 0, 1) % 10) as usize;
            let bids: Vec<Vec<f64>> = (0..drones)
                .map(|d| {
                    (0..slots)
                        .map(|s| {
                            0.01 + 0.99 * unit(draw(case, Stream::Autonomy, 1, d as u64, s as u64))
                        })
                        .collect()
                })
                .collect();
            let bound = drones * slots + 2;
            let r = settled_after(&bids, 0.1, bound + 20);
            assert!(
                r <= bound,
                "case {case}: settled after {r} rounds, bound {bound}"
            );
            sum += r;
            worst = worst.max(r);
        }
        println!(
            "auction: {cases} static cases of 1–12 drones × 1–10 slots settled after {:.2} rounds \
             on average, {worst} at worst",
            sum as f64 / cases as f64
        );
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(256))]

        /// Spec §8.1 Convergence: on random static cases the auction reaches a conflict-free
        /// assignment within a bounded number of rounds, and nothing is reassigned afterwards.
        #[test]
        fn the_auction_converges_to_a_stable_conflict_free_assignment(
            drones in 1usize..12,
            slots in 1usize..10,
            seed in proptest::collection::vec(0.01f64..1.0, 12 * 10),
        ) {
            let h = 0.1;
            let bids: Vec<Vec<f64>> =
                (0..drones).map(|d| (0..slots).map(|s| seed[d * 10 + s]).collect()).collect();
            let mut tables = vec![ClaimTable::default(); drones];
            let mut held = vec![None; drones];
            let mut inbox = Vec::new();
            // Bids are static, so a holder loses a slot only when outbid: each slot's winning bid
            // strictly rises among the drones' finitely many fixed bids, so no drone wins the same
            // slot twice and the slot changes hands at most once per drone. That bounds the
            // rounds by drones × slots, plus the release rounds.
            let bound = drones * slots + 2;
            let mut settled_at = None;
            let mut last = held.clone();
            for r in 0..bound + 20 {
                inbox = round(&mut tables, &mut held, &bids, &inbox, r as u64 + 1, h);
                if held == last {
                    settled_at.get_or_insert(r);
                } else {
                    prop_assert!(settled_at.is_none(), "reassigned after settling: round {}", r);
                    last = held.clone();
                }
            }
            prop_assert!(settled_at.is_some_and(|r| r <= bound), "settled at {:?}", settled_at);
            // Conflict-free: no slot held twice; every drone's view agrees on who holds what.
            let mut taken: Vec<SlotId> = held.iter().flatten().copied().collect();
            let n = taken.len();
            taken.sort();
            taken.dedup();
            prop_assert_eq!(taken.len(), n);
            let w = tables[0].winners(bound as u64 + 21, 1000);
            for (d, s) in held.iter().enumerate() {
                if let Some(s) = s {
                    prop_assert_eq!(w[s].holder, d as NodeId + 1);
                }
            }
            let holders = |w: &BTreeMap<SlotId, Claim>| -> Vec<(SlotId, NodeId, f64)> {
                w.iter().map(|(s, c)| (*s, c.holder, c.bid)).collect()
            };
            for t in &tables {
                prop_assert_eq!(holders(&t.winners(bound as u64 + 21, 1000)), holders(&w));
            }
            // Maximal: a drone without a slot could not have won any slot.
            for (d, s) in held.iter().enumerate() {
                if s.is_none() {
                    for (k, &b) in bids[d].iter().enumerate() {
                        let beat = to_beat(&w, slot(k as u32), d as NodeId + 1, h).unwrap();
                        prop_assert!(b <= beat, "drone {} idle but bids {} > {} on slot {}", d, b, beat, k);
                    }
                }
            }
        }
    }
}
