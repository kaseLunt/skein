//! The custody auction (spec §6.5; M2 spec §5.2): a consensus-based bundle auction with bundle length 1.
//!
//! Every drone keeps the latest claim it has heard from each drone, its own included, as its
//! claimant made it. A claim names one slot (or none) by the claimant's own name for the slot's
//! track, says where the claimant held that track, and carries a bid, stamped with the tick it
//! was made; a holder's newer claim replaces its older one. Every copy of a holder's claim at a
//! given tick is identical, so merging is idempotent, commutative and associative.
//!
//! Names diverge between drones, so a drone reads the table through its own tracks (`resolve.rs`):
//! each round, every unexpired claim of another drone's is resolved to one of the reader's tracks
//! and set against that track's slot of the claim's index (`ClaimTable::read`). The claims set
//! against one slot contend: the highest bid stays, ties to the lower drone id
//! (`ClaimTable::winners`). So two custodians of one vehicle under two names meet on the reader's
//! one slot for it, and two custodians of two vehicles under one name do not. A claim that
//! resolves to no track stands under its own name; one that is about another vehicle than the
//! reader's track of that name is set against no slot. Drones that hold the same tracks and have
//! heard the same claims derive the same winners.
//!
//! Drones gossip their own claim and the winning claims they know, each as it was made. A drone
//! without a slot claims the slot where its bid is best among those it can win: unclaimed slots,
//! and slots whose winning bid its own exceeds by the hysteresis margin.

use crate::resolve::Reader;
use serde::{Deserialize, Serialize};
use skein_model::msg::{Claim, NodeId, SlotId, TrackId};
use skein_model::view::{ClaimRow, Resolution};
use std::collections::BTreeMap;

/// The latest claim of every drone heard from, indexed by drone id, each as its claimant made it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ClaimTable {
    latest: Vec<Option<Claim>>,
}

/// A claim table as one drone read it through its own tracks (`ClaimTable::read`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Read {
    /// Every unexpired claim of another drone's on a slot, in holder order, with the reader's slot
    /// it is set against; `None` for a claim about another vehicle than the reader's track of its
    /// name, which is set against none.
    claims: Vec<(Option<SlotId>, Claim)>,
    /// What each of those claims resolved to, in the same order.
    pub resolutions: Vec<Resolution>,
}

impl Read {
    /// The claims set against none of the reader's slots, in holder order: kept, and passed on
    /// with the winners, since a drone further on may hold the vehicle they are about.
    pub fn elsewhere(&self) -> impl Iterator<Item = Claim> + '_ {
        (self.claims.iter()).filter_map(|(slot, c)| slot.is_none().then_some(*c))
    }
}

/// Set `c` against `slot`: of the claims on one slot the higher bid stays, and of equal bids the
/// lower drone id's, in whatever order they come.
fn contend(winners: &mut BTreeMap<SlotId, Claim>, slot: SlotId, c: Claim) {
    match winners.get(&slot) {
        Some(w) if w.bid > c.bid || (w.bid == c.bid && w.holder < c.holder) => {}
        _ => {
            winners.insert(slot, c);
        }
    }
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

    /// Read the table as drone `me` does at the reader's tick: every unexpired claim of another
    /// drone's on a slot, resolved through the reader's own tracks at the claim's own tick
    /// (M2 spec §5.2). The drone's own claim is not read here: it names the drone's own slot.
    pub fn read(&self, reader: &Reader<'_>, me: NodeId, lease: u64) -> Read {
        let mut read = Read::default();
        for c in self.latest.iter().flatten() {
            let Some(on) = c.on else { continue };
            if c.holder == me || Self::expired(c, reader.now(), lease) {
                continue;
            }
            let (to, slot) = reader.slot(&on, c.tick);
            read.claims.push((slot, *c));
            read.resolutions.push(Resolution {
                holder: c.holder,
                tick: c.tick,
                named: on.slot.track,
                to,
            });
        }
        read
    }

    /// The winning claim of every slot with an unexpired claim, in slot order, keyed by drone
    /// `me`'s own name for the slot: the claims `read` set against it, and the drone's own claim
    /// as the table holds it at `now`. Each claim stands as it was made, so a winner's own slot
    /// may name the track otherwise than its key does.
    pub fn winners(
        &self,
        read: &Read,
        me: NodeId,
        now: u64,
        lease: u64,
    ) -> BTreeMap<SlotId, Claim> {
        let mut out: BTreeMap<SlotId, Claim> = BTreeMap::new();
        for &(slot, c) in &read.claims {
            if let Some(slot) = slot {
                contend(&mut out, slot, c);
            }
        }
        if let Some(own) = self.get(me).filter(|c| !Self::expired(c, now, lease))
            && let Some(slot) = own.slot()
        {
            contend(&mut out, slot, own);
        }
        out
    }

    /// Whether a claim on drone `me`'s slot `slot` has lately expired at the reader's tick (for
    /// the "lease expired" reason): a claim of another drone's that resolves to that slot as a
    /// live one would, at its own tick, or the drone's own on it.
    ///
    /// Lately: expired, and no more than one lease ago. A slot stands free because its lease ran
    /// out for about as long as the lease was. And a claim is placed by a gate that grows with
    /// its age (process noise over the time since it was made), which a live claim's age bounds
    /// at one lease. A minute on, that gate reaches kilometres, and a claim that lapsed so long
    /// ago on one vehicle would be read as lapsed on any slot near it.
    pub fn lapsed_on(&self, slot: SlotId, reader: &Reader<'_>, me: NodeId, lease: u64) -> bool {
        let lately = |c: &Claim| {
            let age = reader.now().saturating_sub(c.tick);
            age > lease && age <= lease.saturating_mul(2)
        };
        self.latest.iter().flatten().any(|c| {
            lately(c)
                && c.on.is_some_and(|on| {
                    if c.holder == me {
                        on.slot == slot
                    } else {
                        reader.slot(&on, c.tick).1 == Some(slot)
                    }
                })
        })
    }

    /// Follow one of drone `me`'s own identity changes in its own claim: on track `from`, it
    /// names `to` instead, and keeps its index, its position, its bid and its tick. A track's
    /// identity can change (a report fusion, spec §6.3), and the drone's claim names its slot by
    /// its own name. Another drone's claim is left as that drone made it: whether its name and
    /// one of this drone's stand for one vehicle is what resolving by position decides, each
    /// round.
    pub fn rename(&mut self, me: NodeId, from: TrackId, to: TrackId) {
        if let Some(Some(c)) = self.latest.get_mut(me as usize)
            && let Some(on) = &mut c.on
            && on.slot.track == from
        {
            on.slot.track = to;
        }
    }
}

/// The winners as a decision record lists them: each under the key's slot, the reader's own name
/// for it.
pub fn rows(winners: &BTreeMap<SlotId, Claim>) -> Vec<ClaimRow> {
    winners
        .iter()
        .map(|(slot, c)| ClaimRow {
            holder: c.holder,
            slot: Some(*slot),
            bid: c.bid,
            tick: c.tick,
        })
        .collect()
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
    use crate::track::Track;
    use crate::track::kf::Estimate;
    use proptest::prelude::*;
    use skein_model::geom::Vec2;
    use skein_model::linalg;
    use skein_model::msg::{Claimed, TrackId};
    use skein_model::params::{CustodyParams, TrackingParams};
    use skein_model::view::Resolved;

    const DT: f64 = 0.1;

    fn slot(seq: u32) -> SlotId {
        SlotId {
            track: TrackId { origin: 1, seq },
            index: 0,
        }
    }

    /// Where the claimant of track `seq` holds it: the tracks stand 1 km apart along the east axis.
    fn place(seq: u32) -> Vec2 {
        Vec2::new(1000.0 * f64::from(seq), 0.0)
    }

    fn claim(holder: NodeId, s: Option<u32>, bid: f64, tick: u64) -> Claim {
        Claim {
            holder,
            on: s.map(|seq| Claimed {
                slot: slot(seq),
                pos: place(seq),
            }),
            bid,
            tick,
        }
    }

    /// A claim on `slot`, by `holder`, of a track it holds at `pos`.
    fn claim_at(holder: NodeId, slot: SlotId, pos: Vec2, bid: f64, tick: u64) -> Claim {
        Claim {
            holder,
            on: Some(Claimed { slot, pos }),
            bid,
            tick,
        }
    }

    /// A confirmed track at `pos`, at rest, 4 m per axis.
    fn track(id: TrackId, pos: Vec2) -> Track {
        Track::confirmed(
            id,
            Estimate {
                x: [pos.e, pos.n, 0.0, 0.0],
                p: linalg::diag([16.0, 16.0, 9.0, 9.0]),
            },
            0,
        )
    }

    fn params() -> (TrackingParams, CustodyParams) {
        (TrackingParams::default(), CustodyParams::default())
    }

    /// The winners drone `me` reads at `now` from `t` through `tracks`.
    fn winners_through(
        t: &ClaimTable,
        tracks: &[Track],
        me: NodeId,
        now: u64,
        lease: u64,
    ) -> BTreeMap<SlotId, Claim> {
        let p = params();
        let reader = Reader::new(tracks, now, DT, &p.0, &p.1);
        t.winners(&t.read(&reader, me, lease), me, now, lease)
    }

    /// The winners a drone with no track of its own reads, which is no drone of the table's: every claim stands
    /// under its own name, as in M1.
    fn winners(t: &ClaimTable, now: u64, lease: u64) -> BTreeMap<SlotId, Claim> {
        winners_through(t, &[], 0, now, lease)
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
        let w = winners(&t, 1, 50);
        assert_eq!(w.len(), 2);
        assert_eq!(w[&slot(0)].holder, 2);
        assert_eq!(w[&slot(1)].holder, 9);
    }

    #[test]
    fn claims_expire_after_the_lease() {
        let mut t = ClaimTable::default();
        t.merge(claim(2, Some(0), 0.9, 100));
        assert_eq!(winners(&t, 150, 50).len(), 1);
        assert!(winners(&t, 151, 50).is_empty());
        let p = params();
        let lapsed =
            |now: u64, s: SlotId| t.lapsed_on(s, &Reader::new(&[], now, DT, &p.0, &p.1), 0, 50);
        assert!(lapsed(151, slot(0)));
        assert!(!lapsed(150, slot(0)), "not yet expired");
        assert!(!lapsed(151, slot(1)), "another slot");
        // An expired claim is not read: it is in no resolution, and passed on by nobody.
        let reader = Reader::new(&[], 151, DT, &p.0, &p.1);
        let read = t.read(&reader, 0, 50);
        assert!(read.resolutions.is_empty() && read.elsewhere().next().is_none());
        assert_eq!(
            t.read(&Reader::new(&[], 150, DT, &p.0, &p.1), 0, 50)
                .resolutions
                .len(),
            1
        );
    }

    #[test]
    fn a_drones_rename_moves_its_own_claim_and_no_other_drones() {
        let mut t = ClaimTable::default();
        // Drones 2 and 5 both claim on track 0, each as it holds it; drone 7 claims on track 1.
        t.merge(claim(2, Some(0), 0.5, 10));
        t.merge(claim(5, Some(0), 0.4, 10));
        t.merge(claim(7, Some(1), 0.3, 10));
        let renamed = TrackId { origin: 1, seq: 9 };
        // Drone 2 renames its track 0: its own claim follows, with its index, position, bid and tick.
        t.rename(2, TrackId { origin: 1, seq: 0 }, renamed);
        assert_eq!(
            t.get(2),
            Some(Claim {
                holder: 2,
                on: Some(Claimed {
                    slot: SlotId {
                        track: renamed,
                        index: 0,
                    },
                    pos: place(0),
                }),
                bid: 0.5,
                tick: 10,
            })
        );
        // Drone 5's claim on the same old name stands as drone 5 made it, and so does a claim on another track.
        assert_eq!(t.get(5), Some(claim(5, Some(0), 0.4, 10)));
        assert_eq!(t.get(7), Some(claim(7, Some(1), 0.3, 10)));
        // A drone with no claim in the table, or one that withdrew, renames nothing.
        let before = t.clone();
        t.rename(30, TrackId { origin: 1, seq: 0 }, renamed);
        t.merge(claim(8, None, 0.0, 10));
        let withdrawn = t.clone();
        t.rename(8, TrackId { origin: 1, seq: 0 }, renamed);
        assert_eq!(t, withdrawn);
        assert_eq!(before.get(5), t.get(5));
    }

    /// The fault this slice is for (M2 spec §5.1): two custodians of one vehicle under two names. Read by name
    /// they hold two slots and never contend; read through the reader's own track of the vehicle they hold one.
    #[test]
    fn two_claims_on_one_vehicle_under_two_names_contend_for_the_readers_one_slot() {
        let (mine, theirs, other) = (
            TrackId { origin: 1, seq: 0 },
            TrackId { origin: 4, seq: 2 },
            TrackId { origin: 6, seq: 1 },
        );
        let here = Vec2::new(2000.0, 3000.0);
        let my_slot = SlotId {
            track: mine,
            index: 0,
        };
        // The reader, drone 1, holds the vehicle as `mine`. Drones 4 and 6 claim it under their own names, each a
        // few metres off; drone 6 bids higher.
        let tracks = [track(mine, here)];
        let mut t = ClaimTable::default();
        let low = claim_at(
            4,
            SlotId {
                track: theirs,
                index: 0,
            },
            here + Vec2::new(8.0, 0.0),
            0.4,
            10,
        );
        let high = claim_at(
            6,
            SlotId {
                track: other,
                index: 0,
            },
            here + Vec2::new(0.0, -6.0),
            0.7,
            10,
        );
        t.merge(low);
        t.merge(high);
        // The premise: by name the two claims are on two slots, neither of them the reader's.
        assert_eq!(winners(&t, 10, 50).len(), 2);
        assert!(!winners(&t, 10, 50).contains_key(&my_slot));
        // Through the reader's track they are both on its slot, and the higher bid stays, as it was made.
        let w = winners_through(&t, &tracks, 1, 10, 50);
        assert_eq!(w.len(), 1);
        assert_eq!(w[&my_slot], high);
        assert_eq!(
            w[&my_slot].slot().map(|s| s.track),
            Some(other),
            "the claim keeps its claimant's name"
        );
        // The reader's own claim on its slot contends with them: outbid by drone 6, and the winner over drone 4.
        let mut own = t.clone();
        own.merge(claim_at(1, my_slot, here, 0.5, 10));
        assert_eq!(winners_through(&own, &tracks, 1, 10, 50)[&my_slot], high);
        let mut alone = ClaimTable::default();
        alone.merge(low);
        alone.merge(claim_at(1, my_slot, here, 0.5, 10));
        assert_eq!(
            winners_through(&alone, &tracks, 1, 10, 50)[&my_slot].holder,
            1
        );
        // Each claim read is listed with what it resolved to, in holder order.
        let p = params();
        let read = t.read(&Reader::new(&tracks, 10, DT, &p.0, &p.1), 1, 50);
        assert_eq!(
            read.resolutions,
            vec![
                Resolution {
                    holder: 4,
                    tick: 10,
                    named: theirs,
                    to: Resolved::Track(mine)
                },
                Resolution {
                    holder: 6,
                    tick: 10,
                    named: other,
                    to: Resolved::Track(mine)
                },
            ]
        );
    }

    /// The other half of the fault: one name on two vehicles. Read by name the two custodians contend for one slot,
    /// and one of them yields a vehicle nobody else holds.
    #[test]
    fn two_claims_on_two_vehicles_under_one_name_do_not_contend() {
        let shared = TrackId { origin: 1, seq: 0 };
        let s = SlotId {
            track: shared,
            index: 0,
        };
        let (here, there) = (Vec2::new(2000.0, 3000.0), Vec2::new(2600.0, 3000.0));
        // The reader, drone 1, holds its vehicle as `shared` and claims it. Drone 4 holds another vehicle, 600 m
        // away, under the same name, at a higher bid.
        let mut t = ClaimTable::default();
        let own = claim_at(1, s, here, 0.5, 10);
        let far = claim_at(4, s, there, 0.9, 10);
        t.merge(own);
        t.merge(far);
        // The premise: by name the higher bid takes the reader's slot.
        assert_eq!(winners(&t, 10, 50)[&s], far);
        // Through the reader's track the claim is about another vehicle: the reader keeps its slot, and the claim
        // is set against none, and is still passed on.
        let tracks = [track(shared, here)];
        let w = winners_through(&t, &tracks, 1, 10, 50);
        assert_eq!(w.len(), 1);
        assert_eq!(w[&s], own);
        let p = params();
        let read = t.read(&Reader::new(&tracks, 10, DT, &p.0, &p.1), 1, 50);
        assert_eq!(read.elsewhere().collect::<Vec<_>>(), vec![far]);
        assert_eq!(read.resolutions[0].to, Resolved::Elsewhere);
        // A reader that holds both vehicles sets each claim against its own track of it.
        let second = TrackId { origin: 1, seq: 7 };
        let both = [track(shared, here), track(second, there)];
        let w = winners_through(&t, &both, 1, 10, 50);
        assert_eq!(w[&s], own);
        assert_eq!(
            w[&SlotId {
                track: second,
                index: 0
            }],
            far
        );
        assert_eq!(w.len(), 2);
    }

    #[test]
    fn a_claim_keeps_its_index_on_the_track_it_resolves_to() {
        let (mine, theirs) = (TrackId { origin: 1, seq: 0 }, TrackId { origin: 4, seq: 2 });
        let here = Vec2::new(2000.0, 3000.0);
        let tracks = [track(mine, here)];
        let mut t = ClaimTable::default();
        // Two claims on the vehicle under another name, on its first slot and its second: they do not contend.
        for (holder, index, bid) in [(4, 0, 0.4), (6, 1, 0.9)] {
            t.merge(claim_at(
                holder,
                SlotId {
                    track: theirs,
                    index,
                },
                here,
                bid,
                10,
            ));
        }
        let w = winners_through(&t, &tracks, 1, 10, 50);
        let at = |index| SlotId { track: mine, index };
        assert_eq!((w[&at(0)].holder, w[&at(1)].holder, w.len()), (4, 6, 2));
    }

    #[test]
    fn a_drones_own_claim_names_its_own_slot_and_is_not_resolved() {
        let mine = TrackId { origin: 1, seq: 0 };
        let s = SlotId {
            track: mine,
            index: 0,
        };
        // The drone's track has moved 400 m since its claim, far outside any gate of the claim's position.
        let tracks = [track(mine, Vec2::new(2400.0, 3000.0))];
        let mut t = ClaimTable::default();
        let own = claim_at(1, s, Vec2::new(2000.0, 3000.0), 0.5, 10);
        t.merge(own);
        let p = params();
        let reader = Reader::new(&tracks, 10, DT, &p.0, &p.1);
        assert_eq!(
            reader.slot(&own.on.unwrap(), 10),
            (Resolved::Elsewhere, None),
            "the premise: resolved as another's, it would be set against none"
        );
        let read = t.read(&reader, 1, 50);
        assert!(read.resolutions.is_empty() && read.elsewhere().next().is_none());
        assert_eq!(t.winners(&read, 1, 10, 50)[&s], own);
        // Read by another drone, the same claim is resolved like any other.
        assert_eq!(t.read(&reader, 2, 50).resolutions.len(), 1);
        assert!(t.winners(&t.read(&reader, 2, 50), 2, 10, 50).is_empty());
        // Its own claim expires as any does.
        assert!(t.winners(&t.read(&reader, 1, 50), 1, 61, 50).is_empty());
    }

    #[test]
    fn equal_bids_on_one_slot_go_to_the_lower_id_whichever_is_the_readers_own() {
        let mine = TrackId { origin: 1, seq: 0 };
        let theirs = TrackId { origin: 9, seq: 9 };
        let here = Vec2::new(2000.0, 3000.0);
        let s = SlotId {
            track: mine,
            index: 0,
        };
        let tracks = [track(mine, here)];
        for (me, other, winner) in [(3, 5, 3), (5, 3, 3)] {
            let mut t = ClaimTable::default();
            t.merge(claim_at(me, s, here, 0.5, 10));
            t.merge(claim_at(
                other,
                SlotId {
                    track: theirs,
                    index: 0,
                },
                here,
                0.5,
                10,
            ));
            let w = winners_through(&t, &tracks, me, 10, 50);
            assert_eq!((w.len(), w[&s].holder), (1, winner), "reader {me}");
        }
    }

    #[test]
    fn a_lapsed_claim_under_another_name_is_found_on_the_readers_slot() {
        let (mine, theirs) = (TrackId { origin: 1, seq: 0 }, TrackId { origin: 4, seq: 2 });
        let here = Vec2::new(2000.0, 3000.0);
        let tracks = [track(mine, here)];
        let mut t = ClaimTable::default();
        t.merge(claim_at(
            4,
            SlotId {
                track: theirs,
                index: 0,
            },
            here,
            0.4,
            10,
        ));
        let p = params();
        let reader = Reader::new(&tracks, 61, DT, &p.0, &p.1);
        let at = |track, index| SlotId { track, index };
        assert!(t.lapsed_on(at(mine, 0), &reader, 1, 50));
        // Not under its own name, which the reader holds no slot by; not on another index; not while it is live.
        assert!(!t.lapsed_on(at(theirs, 0), &reader, 1, 50));
        assert!(!t.lapsed_on(at(mine, 1), &reader, 1, 50));
        assert!(!t.lapsed_on(
            at(mine, 0),
            &Reader::new(&tracks, 60, DT, &p.0, &p.1),
            1,
            50
        ));
        // The drone's own lapsed claim is on the slot it names.
        let mut own = ClaimTable::default();
        own.merge(claim_at(1, at(mine, 0), Vec2::new(9000.0, 0.0), 0.4, 10));
        assert!(own.lapsed_on(at(mine, 0), &reader, 1, 50));
        // Lately: through one lease after it expired, and no longer. The claim of tick 10 expired at tick 61.
        let at_tick = |now: u64| Reader::new(&tracks, now, DT, &p.0, &p.1);
        for table in [&t, &own] {
            assert!(table.lapsed_on(at(mine, 0), &at_tick(110), 1, 50));
            assert!(!table.lapsed_on(at(mine, 0), &at_tick(111), 1, 50));
        }
    }

    /// A claim that lapsed long ago is not why a slot stands free, and cannot be placed: the gate around a claim
    /// grows with its age. A minute after it was made, a claim 3 km from the reader's only track is inside that
    /// track's gate, and read with no bound it would mark the track's slot as one whose lease had expired.
    #[test]
    fn a_claim_that_lapsed_a_minute_ago_3_km_away_has_not_lapsed_on_the_readers_slot() {
        let (mine, theirs) = (TrackId { origin: 1, seq: 0 }, TrackId { origin: 4, seq: 2 });
        let here = Vec2::new(2000.0, 3000.0);
        let tracks = [track(mine, here)];
        let at = |track, index| SlotId { track, index };
        let far = claim_at(4, at(theirs, 0), here + Vec2::new(3000.0, 0.0), 0.4, 10);
        let mut t = ClaimTable::default();
        t.merge(far);
        let p = params();
        let reader = Reader::new(&tracks, 10 + 600, DT, &p.0, &p.1);
        // The premise: placed at its own tick from a minute on, the claim resolves to the reader's track.
        assert_eq!(
            reader.slot(&far.on.unwrap(), far.tick),
            (Resolved::Track(mine), Some(at(mine, 0)))
        );
        assert!(!t.lapsed_on(at(mine, 0), &reader, 1, 50));
        // While it could still be why the slot is free, a lease after it expired, it is 3 km outside the gate.
        let lately = Reader::new(&tracks, 10 + 100, DT, &p.0, &p.1);
        assert_eq!(lately.slot(&far.on.unwrap(), far.tick).0, Resolved::Unknown);
        assert!(!t.lapsed_on(at(mine, 0), &lately, 1, 50));
    }

    #[test]
    fn the_cards_rows_name_each_slot_as_the_reader_does() {
        let (mine, theirs) = (TrackId { origin: 1, seq: 0 }, TrackId { origin: 4, seq: 2 });
        let here = Vec2::new(2000.0, 3000.0);
        let tracks = [track(mine, here)];
        let mut t = ClaimTable::default();
        t.merge(claim_at(
            4,
            SlotId {
                track: theirs,
                index: 0,
            },
            here,
            0.4,
            10,
        ));
        let w = winners_through(&t, &tracks, 1, 12, 50);
        assert_eq!(
            rows(&w),
            vec![ClaimRow {
                holder: 4,
                slot: Some(SlotId {
                    track: mine,
                    index: 0
                }),
                bid: 0.4,
                tick: 10,
            }]
        );
    }

    #[test]
    fn a_challenger_needs_the_hysteresis_margin() {
        let mut t = ClaimTable::default();
        t.merge(claim(2, Some(0), 0.5, 1));
        let w = winners(&t, 1, 50);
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

    /// The tracks every drone of a static case holds: one per slot, where its claimants place it.
    fn shared_tracks(slots: usize) -> Vec<Track> {
        (0..slots as u32)
            .map(|seq| track(slot(seq).track, place(seq)))
            .collect()
    }

    /// One synchronous round for `n` drones with static bids: each merges the claims announced
    /// in the previous round, then a drone that lost its slot releases it and a drone without a
    /// slot claims the best slot it can win. Every drone holds `tracks` and reads the claims
    /// through them. Returns the claims announced this round.
    fn round(
        tables: &mut [ClaimTable],
        held: &mut [Option<SlotId>],
        bids: &[Vec<f64>],
        inbox: &[Claim],
        now: u64,
        h: f64,
        tracks: &[Track],
    ) -> Vec<Claim> {
        let lease = 1000;
        let mut out = Vec::new();
        for d in 0..tables.len() {
            let me = d as NodeId + 1;
            for c in inbox {
                tables[d].merge(*c);
            }
            let w = winners_through(&tables[d], tracks, me, now, lease);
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
                on: held[d].map(|slot| Claimed {
                    slot,
                    pos: place(slot.track.seq),
                }),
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
        let tracks = shared_tracks(bids[0].len());
        for r in 0..rounds {
            inbox = round(
                &mut tables,
                &mut held,
                bids,
                &inbox,
                r as u64 + 1,
                h,
                &tracks,
            );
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
            let tracks = shared_tracks(slots);
            for r in 0..bound + 20 {
                inbox = round(&mut tables, &mut held, &bids, &inbox, r as u64 + 1, h, &tracks);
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
            let end = bound as u64 + 21;
            let w = winners_through(&tables[0], &tracks, 1, end, 1000);
            for (d, s) in held.iter().enumerate() {
                if let Some(s) = s {
                    prop_assert_eq!(w[s].holder, d as NodeId + 1);
                }
            }
            let holders = |w: &BTreeMap<SlotId, Claim>| -> Vec<(SlotId, NodeId, f64)> {
                w.iter().map(|(s, c)| (*s, c.holder, c.bid)).collect()
            };
            for (d, t) in tables.iter().enumerate() {
                let theirs = winners_through(t, &tracks, d as NodeId + 1, end, 1000);
                prop_assert_eq!(holders(&theirs), holders(&w));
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
