//! Resolving another node's reference to a track to one of the reader's own tracks (M2 spec §5.2; design note
//! `docs/specs/2026-11-24-identity-under-scarcity.md`).
//!
//! A track's identity is the name one node gave it, and names diverge: two drones hold one vehicle under two names,
//! and one name stands for two vehicles at two drones. A partition makes the first by construction, since each side
//! names new tracks by itself; a pass that exchanges two tracks at one node makes the second. So a reference that
//! crosses between nodes carries, beside the name, where its author held the track and when, and the reader takes the
//! two as evidence of which of its own tracks is meant:
//!
//! - **Comparison tick.** The reader's track is taken back to the reference's tick along its velocity. Its position
//!   covariance there is the linear map's, plus process noise over the time between. So `claim_sigma_m` (σ_c) covers
//!   the author's error alone, and not the reference's age.
//! - **Cost.** d², the squared Mahalanobis distance of the reference's position from the track's at that tick, with
//!   `S = P_pos + σ_c²·I`; plus `claim_mismatch` when the reference names another identity than the track's. A name
//!   is evidence between vehicles close together, and position decides between vehicles apart.
//! - **Gate.** d² ≤ `claim_gate`, on the distance alone.
//! - **Resolution.** The gated track of least cost, ties to the lower identity. Only confirmed tracks are candidates,
//!   the ones a drone bids on. References resolve one by one, and several may resolve to one track: that is how two
//!   custodians of one vehicle under two names meet.
//! - **Leftovers.** A reference no track gates. Where no track of the reader's bears its name, it stands under that
//!   name, as in M1 (`Resolved::Unknown`). Where one does, the reference fell outside that track's own gate: by the
//!   reader's evidence it is about another vehicle, and it is set against none of the reader's tracks
//!   (`Resolved::Elsewhere`). Left under its name it would be read as a claim on the wrong vehicle.
//!
//! One function for every reader, so that no arm of a comparison resolves by a rule of its own: a drone reading a
//! teammate's claim (`auction.rs`), a drone reading the station's assignment, and the station reading the slot a
//! drone's heartbeat reports (`central.rs`).

use crate::track::Track;
use skein_model::geom::Vec2;
use skein_model::linalg;
use skein_model::msg::{Claimed, SlotId, TrackId};
use skein_model::params::{CustodyParams, TrackingParams};
use skein_model::view::Resolved;

/// Who resolves: a node's own tracks at its own tick, and the constants of the rule.
#[derive(Clone, Copy, Debug)]
pub struct Reader<'a> {
    /// The reader's tracks in identity order, each predicted to `now`.
    tracks: &'a [Track],
    now: u64,
    dt: f64,
    process_noise: f64,
    sigma_m: f64,
    mismatch: f64,
    gate: f64,
}

impl<'a> Reader<'a> {
    /// The node whose tracks are `tracks`, in identity order and predicted to tick `now`.
    pub fn new(
        tracks: &'a [Track],
        now: u64,
        dt: f64,
        tracking: &TrackingParams,
        custody: &CustodyParams,
    ) -> Self {
        Self {
            tracks,
            now,
            dt,
            process_noise: tracking.process_noise,
            sigma_m: custody.claim_sigma_m,
            mismatch: custody.claim_mismatch,
            gate: custody.claim_gate,
        }
    }

    /// The reader's own tick, to which its tracks are predicted.
    pub fn now(&self) -> u64 {
        self.now
    }

    /// d² of `pos`, held at `tick`, from track `t` at that tick; `None` when the innovation covariance is not
    /// positive definite, and the track is then no candidate.
    pub fn distance2(&self, t: &Track, pos: Vec2, tick: u64) -> Option<f64> {
        // Seconds from the reference's tick to the reader's: positive for a reference made in the past.
        let (back, span) = if self.now >= tick {
            let s = (self.now - tick) as f64 * self.dt;
            (s, s)
        } else {
            let s = (tick - self.now) as f64 * self.dt;
            (-s, s)
        };
        let (x, p) = (&t.est.x, &t.est.p);
        let at = [x[0] - back * x[2], x[1] - back * x[3]];
        // The position block of F P Fᵀ for F = [I, −back·I; 0, I], then Q's over the time between, then σ_c².
        let taken = |i: usize, j: usize| {
            p[i][j] - back * (p[i][j + 2] + p[i + 2][j]) + back * back * p[i + 2][j + 2]
        };
        let own = self.process_noise * span * span * span / 3.0 + self.sigma_m * self.sigma_m;
        let cross = taken(0, 1);
        let s = [[taken(0, 0) + own, cross], [cross, taken(1, 1) + own]];
        linalg::mahalanobis2(&[pos.e - at[0], pos.n - at[1]], &s)
    }

    /// Which of the reader's tracks a reference means: one that names `id`, made at `tick` by a node that held the
    /// track at `pos` then.
    pub fn resolve(&self, id: TrackId, pos: Vec2, tick: u64) -> Resolved {
        let mut best: Option<(f64, TrackId)> = None;
        let mut named = false;
        for t in self.tracks.iter().filter(|t| t.is_confirmed()) {
            named |= t.id == id;
            let Some(d2) = self.distance2(t, pos, tick).filter(|&d2| d2 <= self.gate) else {
                continue;
            };
            let cost = if t.id == id { d2 } else { d2 + self.mismatch };
            // In identity order, so at equal cost the lower identity stays.
            if best.is_none_or(|(least, _)| cost < least) {
                best = Some((cost, t.id));
            }
        }
        match best {
            Some((_, track)) => Resolved::Track(track),
            None if named => Resolved::Elsewhere,
            None => Resolved::Unknown,
        }
    }

    /// The reader's slot that a reference to a slot is set against: the same index of the track it resolves to; the
    /// slot under its author's name where it resolves to no track and none of the reader's bears that name; and
    /// `None` where it is about another vehicle than the reader's track of that name.
    pub fn slot(&self, on: &Claimed, tick: u64) -> (Resolved, Option<SlotId>) {
        let to = self.resolve(on.slot.track, on.pos, tick);
        let slot = match to {
            Resolved::Track(track) => Some(SlotId {
                track,
                index: on.slot.index,
            }),
            Resolved::Unknown => Some(on.slot),
            Resolved::Elsewhere => None,
        };
        (to, slot)
    }
}

#[cfg(test)]
mod tests;
