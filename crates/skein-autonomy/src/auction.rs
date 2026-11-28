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
mod tests;
