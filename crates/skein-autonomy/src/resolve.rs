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
mod tests {
    use super::*;
    use crate::track::TrackStatus;
    use crate::track::kf::{self, Estimate};
    use proptest::prelude::*;

    const DT: f64 = 0.1;

    /// A confirmed track at `pos` moving at `vel`, 4 m and 3 m/s per axis.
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

    fn params(sigma: f64, mismatch: f64, gate: f64) -> (TrackingParams, CustodyParams) {
        let custody = CustodyParams {
            claim_sigma_m: sigma,
            claim_mismatch: mismatch,
            claim_gate: gate,
            ..CustodyParams::default()
        };
        (TrackingParams::default(), custody)
    }

    fn reader<'a>(
        tracks: &'a [Track],
        now: u64,
        p: &'a (TrackingParams, CustodyParams),
    ) -> Reader<'a> {
        Reader::new(tracks, now, DT, &p.0, &p.1)
    }

    const X: TrackId = TrackId { origin: 1, seq: 0 };
    const Y: TrackId = TrackId { origin: 2, seq: 5 };
    const Z: TrackId = TrackId { origin: 3, seq: 1 };

    #[test]
    fn at_the_readers_own_tick_d2_is_the_distance_over_the_tracks_variance_and_sigma_c() {
        let p = params(20.0, 4.0, 18.42);
        let tracks = [track(X, Vec2::new(1000.0, 2000.0), Vec2::new(10.0, 0.0))];
        let r = reader(&tracks, 100, &p);
        // 30 m east and 40 m north: 50 m, over 16 + 400 per axis.
        let d2 = r
            .distance2(&tracks[0], Vec2::new(1030.0, 2040.0), 100)
            .unwrap();
        assert!((d2 - 2500.0 / 416.0).abs() < 1e-12, "{d2}");
        // σ_c is the claimant's error: with none, the track's own 16 m² is all there is.
        let exact = params(0.0, 4.0, 18.42);
        let d2 = reader(&tracks, 100, &exact)
            .distance2(&tracks[0], Vec2::new(1030.0, 2040.0), 100)
            .unwrap();
        assert!((d2 - 2500.0 / 16.0).abs() < 1e-12, "{d2}");
    }

    #[test]
    fn a_track_is_compared_where_it_was_at_the_claims_tick() {
        let p = params(20.0, 4.0, 18.42);
        // At tick 100 the track is at 1,000 m east, driving east at 10 m/s: 3 s before it was at 970 m.
        let tracks = [track(X, Vec2::new(1000.0, 2000.0), Vec2::new(10.0, 0.0))];
        let r = reader(&tracks, 100, &p);
        let then = r
            .distance2(&tracks[0], Vec2::new(970.0, 2000.0), 70)
            .unwrap();
        assert_eq!(then, 0.0, "the claim is where the track was");
        // The same position read as the track's place now is 30 m off.
        let now = r
            .distance2(&tracks[0], Vec2::new(970.0, 2000.0), 100)
            .unwrap();
        assert!((now - 900.0 / 416.0).abs() < 1e-12, "{now}");
        // The covariance there is the linear map's and process noise over the 3 s: per axis
        // 16 + 3²·9 + 10·3³/3 + 400 = 587 m², with no cross term in this track. 50 m north of where it was:
        let off = r
            .distance2(&tracks[0], Vec2::new(970.0, 2050.0), 70)
            .unwrap();
        assert!((off - 2500.0 / 587.0).abs() < 1e-12, "{off}");
        // It is the filter's own prediction over 3 s, read backwards: the same covariance, by `kf::predict`.
        let ahead = kf::predict(&tracks[0].est, p.0.process_noise, 3.0);
        assert!((ahead.p[1][1] + 400.0 - 587.0).abs() < 1e-9);
    }

    #[test]
    fn a_tracks_velocity_cross_covariance_enters_the_map_with_its_sign() {
        let p = params(0.0, 0.0, 18.42);
        // Position and velocity errors correlated at +4 per axis: taken back 2 s, the position variance is
        // 16 − 2·2·4 + 4·9 + 10·8/3 = 62.666…, where an uncorrelated track's would be 78.666….
        let mut t = track(X, Vec2::new(0.0, 0.0), Vec2::ZERO);
        (t.est.p[0][2], t.est.p[2][0], t.est.p[1][3], t.est.p[3][1]) = (4.0, 4.0, 4.0, 4.0);
        let tracks = [t];
        let d2 = reader(&tracks, 20, &p)
            .distance2(&tracks[0], Vec2::new(10.0, 0.0), 0)
            .unwrap();
        let var = 16.0 - 16.0 + 36.0 + 80.0 / 3.0;
        assert!((d2 - 100.0 / var).abs() < 1e-12, "{d2}");
        // A claim stamped after the reader's tick is taken forward by the same map: the cross term adds.
        let d2 = reader(&tracks, 0, &p)
            .distance2(&tracks[0], Vec2::new(10.0, 0.0), 20)
            .unwrap();
        let var = 16.0 + 16.0 + 36.0 + 80.0 / 3.0;
        assert!((d2 - 100.0 / var).abs() < 1e-12, "{d2}");
    }

    #[test]
    fn a_claim_resolves_to_the_track_at_its_position_under_another_name() {
        let p = params(20.0, 4.0, 18.42);
        // The reader holds the vehicle as X; the claimant holds it as Y, 10 m off.
        let tracks = [
            track(X, Vec2::new(1000.0, 2000.0), Vec2::ZERO),
            track(Z, Vec2::new(3000.0, 2000.0), Vec2::ZERO),
        ];
        let r = reader(&tracks, 50, &p);
        assert!(
            tracks.iter().all(|t| t.id != Y),
            "the reader has no track Y"
        );
        assert_eq!(
            r.resolve(Y, Vec2::new(1010.0, 2000.0), 50),
            Resolved::Track(X)
        );
        let on = Claimed {
            slot: SlotId { track: Y, index: 1 },
            pos: Vec2::new(1010.0, 2000.0),
        };
        // The slot it is set against is the reader's track's, at the claim's own index.
        assert_eq!(
            r.slot(&on, 50),
            (Resolved::Track(X), Some(SlotId { track: X, index: 1 }))
        );
    }

    #[test]
    fn a_claim_under_the_readers_name_for_another_vehicle_is_set_against_none() {
        let p = params(20.0, 4.0, 18.42);
        // The reader's X is one vehicle; the claimant's X is another, 500 m away, where the reader has no track.
        let tracks = [track(X, Vec2::new(1000.0, 2000.0), Vec2::ZERO)];
        let r = reader(&tracks, 50, &p);
        let there = Vec2::new(1500.0, 2000.0);
        assert!(
            r.distance2(&tracks[0], there, 50).unwrap() > 18.42,
            "outside X's gate"
        );
        assert_eq!(r.resolve(X, there, 50), Resolved::Elsewhere);
        let on = Claimed {
            slot: SlotId { track: X, index: 0 },
            pos: there,
        };
        assert_eq!(r.slot(&on, 50), (Resolved::Elsewhere, None));
        // The reader holds the claimant's vehicle under another name: the claim goes to that track.
        let tracks = [tracks[0].clone(), track(Z, there, Vec2::ZERO)];
        let r = reader(&tracks, 50, &p);
        assert_eq!(r.resolve(X, there, 50), Resolved::Track(Z));
    }

    #[test]
    fn a_claim_no_track_gates_under_a_name_the_reader_has_not_stands_under_its_own() {
        let p = params(20.0, 4.0, 18.42);
        let tracks = [track(X, Vec2::new(1000.0, 2000.0), Vec2::ZERO)];
        let r = reader(&tracks, 50, &p);
        let on = Claimed {
            slot: SlotId { track: Y, index: 0 },
            pos: Vec2::new(1500.0, 2000.0),
        };
        assert_eq!(r.slot(&on, 50), (Resolved::Unknown, Some(on.slot)));
        // And with no track at all.
        assert_eq!(
            reader(&[], 50, &p).slot(&on, 50),
            (Resolved::Unknown, Some(on.slot))
        );
    }

    #[test]
    fn only_confirmed_tracks_are_candidates() {
        let p = params(20.0, 4.0, 18.42);
        let here = Vec2::new(1000.0, 2000.0);
        let mut tentative = track(X, here, Vec2::ZERO);
        tentative.status = TrackStatus::Tentative;
        // A tentative track at the claim's position, under the claim's name or another: no candidate, and its name
        // does not make the claim one about another vehicle.
        let tracks = [tentative];
        let r = reader(&tracks, 50, &p);
        assert_eq!(r.distance2(&tracks[0], here, 50), Some(0.0));
        assert_eq!(r.resolve(X, here, 50), Resolved::Unknown);
        assert_eq!(r.resolve(Y, here, 50), Resolved::Unknown);
        let far = Vec2::new(5000.0, 2000.0);
        assert_eq!(r.resolve(X, far, 50), Resolved::Unknown);
    }

    #[test]
    fn the_gate_is_on_d2_alone_and_holds_at_its_edge() {
        // One track, no σ_c: d² = r² / 16. At 16 m, d² is exactly 16.
        let tracks = [track(X, Vec2::new(0.0, 0.0), Vec2::ZERO)];
        let at = Vec2::new(16.0, 0.0);
        let on_edge = params(0.0, 4.0, 16.0);
        let r = reader(&tracks, 50, &on_edge);
        assert_eq!(r.distance2(&tracks[0], at, 50), Some(16.0));
        assert_eq!(
            r.resolve(X, at, 50),
            Resolved::Track(X),
            "at the gate is inside it"
        );
        // Another name's cost of 4 does not move the gate: d² = 16 still gates under the name Y, at a cost of 20.
        assert_eq!(r.resolve(Y, at, 50), Resolved::Track(X));
        let inside = params(0.0, 4.0, 15.999);
        let r = reader(&tracks, 50, &inside);
        assert_eq!(r.resolve(X, at, 50), Resolved::Elsewhere);
        assert_eq!(r.resolve(Y, at, 50), Resolved::Unknown);
    }

    #[test]
    fn between_two_gated_tracks_the_name_decides_near_and_the_position_far() {
        let p = params(20.0, 4.0, 18.42);
        // Two vehicles 30 m apart, the reader's X west and Z east. S is 416 per axis.
        let tracks = [
            track(X, Vec2::new(1000.0, 2000.0), Vec2::ZERO),
            track(Z, Vec2::new(1030.0, 2000.0), Vec2::ZERO),
        ];
        let r = reader(&tracks, 50, &p);
        // A claim under Z, placed 5 m from X and 25 m from Z: by position alone it is X's (0.06 against 1.5), and
        // the name outweighs that, since X costs 4 more.
        let near_x = Vec2::new(1005.0, 2000.0);
        let (dx, dz) = (
            r.distance2(&tracks[0], near_x, 50).unwrap(),
            r.distance2(&tracks[1], near_x, 50).unwrap(),
        );
        assert!(dx < dz && dz < dx + 4.0, "{dx} {dz}");
        assert_eq!(r.resolve(Z, near_x, 50), Resolved::Track(Z));
        assert_eq!(r.resolve(X, near_x, 50), Resolved::Track(X));
        // A third name has no say: the nearer track.
        assert_eq!(r.resolve(Y, near_x, 50), Resolved::Track(X));
        // With no cost for another name, position alone decides.
        let unweighted = params(20.0, 0.0, 18.42);
        assert_eq!(
            reader(&tracks, 50, &unweighted).resolve(Z, near_x, 50),
            Resolved::Track(X)
        );
        // Two vehicles 100 m apart: a claim under Z placed on X is X's, the name notwithstanding (d² to Z is 24:
        // outside the gate, and beyond the cost of the name even were it inside).
        let apart = [
            track(X, Vec2::new(1000.0, 2000.0), Vec2::ZERO),
            track(Z, Vec2::new(1100.0, 2000.0), Vec2::ZERO),
        ];
        let r = reader(&apart, 50, &p);
        assert_eq!(
            r.resolve(Z, Vec2::new(1000.0, 2000.0), 50),
            Resolved::Track(X)
        );
        // 60 m apart both gate (d² to Z is 8.65), and the position still wins over the name.
        let closer = [
            track(X, Vec2::new(1000.0, 2000.0), Vec2::ZERO),
            track(Z, Vec2::new(1060.0, 2000.0), Vec2::ZERO),
        ];
        let r = reader(&closer, 50, &p);
        let dz = r
            .distance2(&closer[1], Vec2::new(1000.0, 2000.0), 50)
            .unwrap();
        assert!(dz <= 18.42 && dz > 4.0, "{dz}");
        assert_eq!(
            r.resolve(Z, Vec2::new(1000.0, 2000.0), 50),
            Resolved::Track(X)
        );
    }

    #[test]
    fn at_equal_cost_the_lower_identity_is_taken() {
        let p = params(20.0, 4.0, 18.42);
        // Two tracks at one point, neither under the claim's name: equal d², equal cost.
        let here = Vec2::new(1000.0, 2000.0);
        let tracks = [track(X, here, Vec2::ZERO), track(Z, here, Vec2::ZERO)];
        assert!(X < Z);
        let r = reader(&tracks, 50, &p);
        assert_eq!(
            r.distance2(&tracks[0], here, 50),
            r.distance2(&tracks[1], here, 50)
        );
        assert_eq!(r.resolve(Y, here, 50), Resolved::Track(X));
    }

    #[test]
    fn a_covariance_that_is_not_positive_definite_makes_no_candidate() {
        let p = params(0.0, 4.0, 18.42);
        let mut t = track(X, Vec2::new(0.0, 0.0), Vec2::ZERO);
        t.est.p = [[f64::NAN; 4]; 4];
        let tracks = [t];
        let r = reader(&tracks, 50, &p);
        assert_eq!(r.distance2(&tracks[0], Vec2::new(0.0, 0.0), 50), None);
        // It bears the claim's name and gates nothing: the claim is set against none.
        assert_eq!(r.resolve(X, Vec2::new(0.0, 0.0), 50), Resolved::Elsewhere);
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(256))]

        /// Taken back to the claim's tick, a track that has only coasted since is where its filter had it then, and
        /// its covariance there is no smaller than the filter's was: d² by the rule never exceeds d² against the
        /// track as it stood at that tick with σ_c added. So age alone gates no claim out.
        #[test]
        fn a_coasting_track_gates_at_the_claims_tick_whatever_the_claims_age(
            e in -50.0f64..50.0, n in -50.0f64..50.0,
            ve in -20.0f64..20.0, vn in -20.0f64..20.0,
            age in 0u64..100,
        ) {
            let p = params(20.0, 4.0, 18.42);
            let then = track(X, Vec2::new(1000.0, 2000.0), Vec2::new(ve, vn));
            let mut now = then.clone();
            now.est = kf::predict(&then.est, p.0.process_noise, age as f64 * DT);
            let claim = Vec2::new(1000.0 + e, 2000.0 + n);
            let tracks = [now];
            let d2 = reader(&tracks, 200 + age, &p).distance2(&tracks[0], claim, 200).unwrap();
            let at_the_time = (e * e + n * n) / (16.0 + 400.0);
            prop_assert!(d2 <= at_the_time + 1e-9, "{} > {}", d2, at_the_time);
        }
    }
}
