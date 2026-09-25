//! The evaluator (spec §6.8): measures the operator picture against truth after every tick. It
//! lives in the engine, which alone sees truth, and nothing in the simulation reads it back.
//!
//! Custody follows spec §6.8 literally: a track holds a vehicle when the vehicle's true position
//! is inside the track's own 3σ gate. The gate grows with the track's covariance, so an old track
//! with a wide covariance can hold a vehicle hundreds of metres away. Whether to cap track age
//! for custody is an owner / M1b decision to make before the M1 custody threshold is fixed.
//!
//! NEES is sampled only while the vehicle is held, that is with its true position inside the 3σ
//! gate of its associated operator track. That truncates the overconfident tail, so the reported
//! NEES is conditioned on custody and biased low. The samples left out are the sample ticks
//! without custody, so the truncated share is bounded by 1 − custody fraction.

use serde::{Deserialize, Serialize};
use skein_autonomy::Track;
use skein_autonomy::track::assign::assign;
use skein_model::geom::Vec2;
use skein_model::linalg;
use skein_model::msg::TrackId;
use skein_model::stats::mean_bounds_95;
use std::collections::BTreeMap;

/// A vehicle is held when a track contains its true position within Mahalanobis distance 3
/// ("inside its 3σ gate") and the vehicle–track assignment pairs them. The distance is scaled by
/// the track's own covariance, with no cap on track age (see the module comment).
pub const CUSTODY_GATE: f64 = 9.0;
/// NEES is sampled this far apart (5 s), long enough for the samples to be treated as
/// independent when the chi-square bounds are computed, and only while the vehicle is held (see
/// the module comment).
pub const NEES_PERIOD_TICKS: u64 = 50;
/// A vehicle is steady (straight road, constant speed) once its velocity has changed by at most
/// `STEADY_DV` per tick for `STEADY_TICKS` ticks (10 s).
pub const STEADY_TICKS: u64 = 100;
pub const STEADY_DV: f64 = 0.05;
/// A vehicle is crowded while another vehicle is within this distance, m: where global nearest
/// neighbour is expected to swap identities (spec §6.10).
pub const CROWDED_M: f64 = 100.0;
/// Upper edges of the age (s) and position-error (m) histogram bins; a last bin holds the rest.
pub const AGE_EDGES_S: [f64; 6] = [1.0, 2.0, 5.0, 10.0, 20.0, 30.0];
pub const ERROR_EDGES_M: [f64; 6] = [5.0, 10.0, 20.0, 50.0, 100.0, 200.0];

/// One vehicle's true ground position and velocity.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VehicleTruth {
    pub pos: Vec2,
    pub vel: Vec2,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct VehicleRecord {
    pub first_detection_tick: Option<u64>,
    pub first_held_tick: Option<u64>,
    pub held_ticks: u64,
    /// Custody losses: held on one tick, not on the next.
    pub breaks: u64,
    /// Times the vehicle came to be held by a different identity than the one that held it last.
    pub id_changes: u64,
    /// Identity changes to an identity that last held a different vehicle.
    pub swaps: u64,
    /// Ticks with another vehicle within `CROWDED_M`, and the swaps that happened on them.
    pub crowded_ticks: u64,
    pub crowded_swaps: u64,
    holder: Option<TrackId>,
    last_holder: Option<TrackId>,
    prev_vel: Option<Vec2>,
    steady_since: u64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct NeesAccumulator {
    pub samples: u64,
    /// Sum of the 4-dof NEES over `[e, n, ve, vn]`.
    pub sum: f64,
    /// Sum of the 2-dof NEES over position alone.
    pub sum_position: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Histogram {
    pub samples: u64,
    pub sum: f64,
    pub max: f64,
    pub counts: [u64; 7],
}

impl Histogram {
    fn add(&mut self, edges: &[f64; 6], value: f64) {
        self.samples += 1;
        self.sum += value;
        if value > self.max {
            self.max = value;
        }
        let bin = edges.iter().position(|e| value < *e).unwrap_or(edges.len());
        self.counts[bin] += 1;
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Evaluator {
    ticks: u64,
    vehicles: Vec<VehicleRecord>,
    /// The vehicle each identity in the operator picture last held.
    last_vehicle: BTreeMap<TrackId, u32>,
    nees_steady: NeesAccumulator,
    nees_maneuver: NeesAccumulator,
    error: Histogram,
    age: Histogram,
}

impl Evaluator {
    pub fn new(vehicles: usize) -> Self {
        Self {
            vehicles: vec![VehicleRecord::default(); vehicles],
            ..Self::default()
        }
    }

    pub fn vehicles(&self) -> &[VehicleRecord] {
        &self.vehicles
    }

    /// Account one tick. `picture` is the operator picture in identity order, as the ground
    /// station keeps it; `detected[v]` tells whether some drone detected vehicle `v` this tick.
    pub fn update(
        &mut self,
        tick: u64,
        dt: f64,
        truth: &[VehicleTruth],
        picture: &[Track],
        detected: &[bool],
    ) {
        self.ticks += 1;
        let pairs = assign(truth.len(), picture.len(), |v, t| {
            let d = [
                truth[v].pos.e - picture[t].est.x[0],
                truth[v].pos.n - picture[t].est.x[1],
            ];
            linalg::mahalanobis2(&d, &picture[t].est.pos_cov()).filter(|&d2| d2 <= CUSTODY_GATE)
        });
        for (v, rec) in self.vehicles.iter_mut().enumerate() {
            let now = truth[v];
            let crowded = truth
                .iter()
                .enumerate()
                .any(|(u, other)| u != v && (other.pos - now.pos).norm() < CROWDED_M);
            if crowded {
                rec.crowded_ticks += 1;
            }
            if rec
                .prev_vel
                .is_none_or(|p| (now.vel - p).norm() > STEADY_DV)
            {
                rec.steady_since = tick;
            }
            rec.prev_vel = Some(now.vel);
            if detected[v] && rec.first_detection_tick.is_none() {
                rec.first_detection_tick = Some(tick);
            }
            let Some(t) = pairs[v].map(|k| &picture[k]) else {
                if rec.holder.take().is_some() {
                    rec.breaks += 1;
                }
                continue;
            };
            rec.held_ticks += 1;
            rec.first_held_tick.get_or_insert(tick);
            if rec.last_holder.is_some_and(|last| last != t.id) {
                rec.id_changes += 1;
                if self.last_vehicle.get(&t.id).is_some_and(|&u| u != v as u32) {
                    rec.swaps += 1;
                    if crowded {
                        rec.crowded_swaps += 1;
                    }
                }
            }
            rec.holder = Some(t.id);
            rec.last_holder = Some(t.id);
            self.last_vehicle.insert(t.id, v as u32);
            self.error
                .add(&ERROR_EDGES_M, (t.est.pos() - now.pos).norm());
            if tick.is_multiple_of(NEES_PERIOD_TICKS) {
                let e = [
                    t.est.x[0] - now.pos.e,
                    t.est.x[1] - now.pos.n,
                    t.est.x[2] - now.vel.e,
                    t.est.x[3] - now.vel.n,
                ];
                if let (Some(full), Some(pos)) = (
                    linalg::mahalanobis2(&e, &t.est.p),
                    linalg::mahalanobis2(&[e[0], e[1]], &t.est.pos_cov()),
                ) {
                    let acc = if tick - rec.steady_since >= STEADY_TICKS {
                        &mut self.nees_steady
                    } else {
                        &mut self.nees_maneuver
                    };
                    acc.samples += 1;
                    acc.sum += full;
                    acc.sum_position += pos;
                }
            }
        }
        for t in picture {
            self.age
                .add(&AGE_EDGES_S, tick.saturating_sub(t.meas_tick) as f64 * dt);
        }
        self.last_vehicle
            .retain(|id, _| picture.binary_search_by(|t| t.id.cmp(id)).is_ok());
    }

    /// The results as reported by `skein run` (spec §6.8).
    pub fn summary(&self, dt: f64) -> Evaluation {
        let ticks = self.ticks.max(1) as f64;
        let vehicles: Vec<VehicleSummary> = self
            .vehicles
            .iter()
            .enumerate()
            .map(|(v, r)| VehicleSummary {
                vehicle: v as u32,
                custody_fraction: r.held_ticks as f64 / ticks,
                first_detection_s: r.first_detection_tick.map(|k| k as f64 * dt),
                first_held_s: r.first_held_tick.map(|k| k as f64 * dt),
                breaks: r.breaks,
                id_changes: r.id_changes,
                swaps: r.swaps,
                crowded_fraction: r.crowded_ticks as f64 / ticks,
                crowded_swaps: r.crowded_swaps,
            })
            .collect();
        let n = vehicles.len().max(1) as f64;
        Evaluation {
            ticks: self.ticks,
            custody_fraction: vehicles.iter().map(|v| v.custody_fraction).sum::<f64>() / n,
            breaks: vehicles.iter().map(|v| v.breaks).sum(),
            id_changes: vehicles.iter().map(|v| v.id_changes).sum(),
            swaps: vehicles.iter().map(|v| v.swaps).sum(),
            crowded_swaps: vehicles.iter().map(|v| v.crowded_swaps).sum(),
            nees_steady: NeesSummary::of(&self.nees_steady),
            nees_maneuvering: NeesSummary::of(&self.nees_maneuver),
            position_error_m: HistogramSummary::of(&self.error, &ERROR_EDGES_M),
            track_age_s: HistogramSummary::of(&self.age, &AGE_EDGES_S),
            vehicles,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct VehicleSummary {
    pub vehicle: u32,
    pub custody_fraction: f64,
    pub first_detection_s: Option<f64>,
    pub first_held_s: Option<f64>,
    pub breaks: u64,
    pub id_changes: u64,
    pub swaps: u64,
    /// Fraction of ticks with another vehicle within `CROWDED_M`, and the swaps made then.
    pub crowded_fraction: f64,
    pub crowded_swaps: u64,
}

/// Mean NEES with two-sided 95 % chi-square bounds for the number of samples.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NeesSummary {
    pub samples: u64,
    /// 4-dof NEES over `[e, n, ve, vn]`; consistent when inside `bounds`.
    pub mean: Option<f64>,
    pub bounds: Option<(f64, f64)>,
    /// 2-dof NEES over position alone.
    pub mean_position: Option<f64>,
    pub bounds_position: Option<(f64, f64)>,
}

impl NeesSummary {
    fn of(a: &NeesAccumulator) -> Self {
        let n = a.samples;
        let mean = |sum: f64| (n > 0).then(|| sum / n as f64);
        let bounds = |dof: f64| (n > 0).then(|| mean_bounds_95(dof, n));
        Self {
            samples: n,
            mean: mean(a.sum),
            bounds: bounds(4.0),
            mean_position: mean(a.sum_position),
            bounds_position: bounds(2.0),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HistogramSummary {
    pub samples: u64,
    pub mean: Option<f64>,
    pub max: f64,
    /// Upper bin edges; `counts` has one more entry for values at or above the last edge.
    pub edges: Vec<f64>,
    pub counts: Vec<u64>,
}

impl HistogramSummary {
    fn of(h: &Histogram, edges: &[f64; 6]) -> Self {
        Self {
            samples: h.samples,
            mean: (h.samples > 0).then(|| h.sum / h.samples as f64),
            max: h.max,
            edges: edges.to_vec(),
            counts: h.counts.to_vec(),
        }
    }
}

/// What `skein run` reports about tracking quality.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Evaluation {
    pub ticks: u64,
    /// Mean over vehicles of the fraction of ticks each vehicle was held.
    pub custody_fraction: f64,
    pub breaks: u64,
    pub id_changes: u64,
    pub swaps: u64,
    /// Swaps made while another vehicle was within `CROWDED_M` of the swapped vehicle.
    pub crowded_swaps: u64,
    /// NEES while the vehicle was steady (straight, constant speed) and while it maneuvered.
    pub nees_steady: NeesSummary,
    pub nees_maneuvering: NeesSummary,
    /// Position error of held vehicles' tracks, m.
    pub position_error_m: HistogramSummary,
    /// Age of every operator track since its last contributing measurement, s.
    pub track_age_s: HistogramSummary,
    pub vehicles: Vec<VehicleSummary>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_autonomy::track::kf::Estimate;

    const DT: f64 = 0.1;

    fn id(origin: u32, seq: u32) -> TrackId {
        TrackId { origin, seq }
    }

    /// An operator track at `pos` with 5 m position and 1 m/s velocity standard deviations.
    fn track(id: TrackId, pos: Vec2, vel: Vec2, meas_tick: u64) -> Track {
        Track::confirmed(
            id,
            Estimate {
                x: [pos.e, pos.n, vel.e, vel.n],
                p: linalg::diag([25.0, 25.0, 1.0, 1.0]),
            },
            meas_tick,
        )
    }

    fn truth(e: f64, ve: f64) -> VehicleTruth {
        VehicleTruth {
            pos: Vec2::new(e, 0.0),
            vel: Vec2::new(ve, 0.0),
        }
    }

    #[test]
    fn custody_needs_the_truth_inside_three_sigma_and_losing_it_is_a_break() {
        let mut ev = Evaluator::new(1);
        let v = [truth(100.0, 10.0)];
        // 10 m off with σ = 5 m: distance 2, held.
        ev.update(
            1,
            DT,
            &v,
            &[track(id(1, 0), Vec2::new(110.0, 0.0), Vec2::ZERO, 1)],
            &[true],
        );
        // 20 m off: distance 4, outside the gate.
        ev.update(
            2,
            DT,
            &v,
            &[track(id(1, 0), Vec2::new(120.0, 0.0), Vec2::ZERO, 2)],
            &[false],
        );
        let r = &ev.vehicles()[0];
        assert_eq!((r.held_ticks, r.breaks), (1, 1));
        assert_eq!(
            (r.first_detection_tick, r.first_held_tick),
            (Some(1), Some(1))
        );
        let s = ev.summary(DT);
        assert_eq!(s.custody_fraction, 0.5);
        assert_eq!(s.vehicles[0].first_held_s, Some(0.1));
    }

    #[test]
    fn identity_changes_and_swaps_are_counted() {
        let mut ev = Evaluator::new(2);
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let (a, b) = (Vec2::new(0.0, 0.0), Vec2::new(1000.0, 0.0));
        ev.update(
            1,
            DT,
            &v,
            &[
                track(id(1, 0), a, Vec2::ZERO, 1),
                track(id(2, 0), b, Vec2::ZERO, 1),
            ],
            &[true, true],
        );
        // The identities trade places: both vehicles change identity, and each new identity
        // last held the other vehicle.
        ev.update(
            2,
            DT,
            &v,
            &[
                track(id(1, 0), b, Vec2::ZERO, 2),
                track(id(2, 0), a, Vec2::ZERO, 2),
            ],
            &[true, true],
        );
        // Vehicle 0 is re-acquired by a brand-new identity: a change but not a swap.
        ev.update(
            3,
            DT,
            &v,
            &[
                track(id(1, 0), b, Vec2::ZERO, 3),
                track(id(3, 0), a, Vec2::ZERO, 3),
            ],
            &[true, true],
        );
        let s = ev.summary(DT);
        assert_eq!((s.vehicles[0].id_changes, s.vehicles[0].swaps), (2, 1));
        assert_eq!((s.vehicles[1].id_changes, s.vehicles[1].swaps), (1, 1));
        assert_eq!(s.breaks, 0);
        // The vehicles are 1 km apart: these swaps are not attributed to crowding.
        assert_eq!((s.crowded_swaps, s.vehicles[0].crowded_fraction), (0, 0.0));
    }

    #[test]
    fn vehicles_close_together_count_as_crowded() {
        let mut ev = Evaluator::new(3);
        let v = [truth(0.0, 0.0), truth(60.0, 0.0), truth(5000.0, 0.0)];
        ev.update(1, DT, &v, &[], &[false; 3]);
        let s = ev.summary(DT);
        let crowded: Vec<f64> = s.vehicles.iter().map(|v| v.crowded_fraction).collect();
        assert_eq!(crowded, vec![1.0, 1.0, 0.0]);
    }

    #[test]
    fn nees_is_sampled_every_five_seconds_and_split_by_steadiness() {
        let mut ev = Evaluator::new(1);
        for tick in 1..=250u64 {
            let e = tick as f64;
            // One metre of position error east: NEES = 1/25 = 0.04 in either form.
            let t = track(
                id(1, 0),
                Vec2::new(e + 1.0, 0.0),
                Vec2::new(10.0, 0.0),
                tick,
            );
            ev.update(tick, DT, &[truth(e, 10.0)], &[t], &[true]);
        }
        let s = ev.summary(DT);
        // Samples at ticks 50 … 250; the vehicle has been steady since tick 1, so ticks 150,
        // 200 and 250 are at least 100 ticks into the steady stretch.
        assert_eq!((s.nees_maneuvering.samples, s.nees_steady.samples), (2, 3));
        assert!((s.nees_steady.mean.unwrap() - 0.04).abs() < 1e-12);
        assert!((s.nees_steady.mean_position.unwrap() - 0.04).abs() < 1e-12);
        let (lo, hi) = s.nees_steady.bounds.unwrap();
        assert!(lo < 4.0 && 4.0 < hi);
    }

    #[test]
    fn ages_and_errors_fill_their_histograms() {
        let mut ev = Evaluator::new(1);
        let picture = [
            track(id(1, 0), Vec2::new(103.0, 0.0), Vec2::ZERO, 95),
            track(id(2, 0), Vec2::new(5000.0, 0.0), Vec2::ZERO, 0),
        ];
        ev.update(100, DT, &[truth(100.0, 0.0)], &picture, &[false]);
        let s = ev.summary(DT);
        // Ages 0.5 s and 10 s: bins [0, 1) and [10, 20).
        assert_eq!(s.track_age_s.counts, vec![1, 0, 0, 0, 1, 0, 0]);
        assert_eq!(s.position_error_m.counts, vec![1, 0, 0, 0, 0, 0, 0]);
        assert!((s.position_error_m.mean.unwrap() - 3.0).abs() < 1e-9);
        assert_eq!(s.vehicles[0].first_detection_s, None);
    }

    /// Controller-mandated (ruling R3): the brief's test set never drives `crowded_swaps` above
    /// zero, though Review Focus 1 promises crowded-swap accounting is tested. Two vehicles 50 m
    /// apart trade identities (a swap while crowded); two vehicles 1 km apart do the same at the
    /// same tick (a swap, but not crowded), showing the two counters track different things.
    #[test]
    fn crowded_swaps_are_counted_separately_from_ordinary_swaps() {
        let mut ev = Evaluator::new(4);
        let v = [
            truth(0.0, 0.0),
            truth(50.0, 0.0),
            truth(2000.0, 0.0),
            truth(3000.0, 0.0),
        ];
        let (a, b, c, d) = (
            Vec2::new(0.0, 0.0),
            Vec2::new(50.0, 0.0),
            Vec2::new(2000.0, 0.0),
            Vec2::new(3000.0, 0.0),
        );
        ev.update(
            1,
            DT,
            &v,
            &[
                track(id(1, 0), a, Vec2::ZERO, 1),
                track(id(2, 0), b, Vec2::ZERO, 1),
                track(id(3, 0), c, Vec2::ZERO, 1),
                track(id(4, 0), d, Vec2::ZERO, 1),
            ],
            &[true; 4],
        );
        // Both pairs trade identities: vehicles 0 and 1 (50 m apart, crowded) and vehicles 2
        // and 3 (1 km apart, not crowded).
        ev.update(
            2,
            DT,
            &v,
            &[
                track(id(1, 0), b, Vec2::ZERO, 2),
                track(id(2, 0), a, Vec2::ZERO, 2),
                track(id(3, 0), d, Vec2::ZERO, 2),
                track(id(4, 0), c, Vec2::ZERO, 2),
            ],
            &[true; 4],
        );
        let s = ev.summary(DT);
        assert_eq!((s.vehicles[0].swaps, s.vehicles[0].crowded_swaps), (1, 1));
        assert_eq!((s.vehicles[1].swaps, s.vehicles[1].crowded_swaps), (1, 1));
        assert_eq!((s.vehicles[2].swaps, s.vehicles[2].crowded_swaps), (1, 0));
        assert_eq!((s.vehicles[3].swaps, s.vehicles[3].crowded_swaps), (1, 0));
        assert_eq!((s.swaps, s.crowded_swaps), (4, 2));
    }
}
