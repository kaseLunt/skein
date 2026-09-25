//! Four-state constant-velocity Kalman filter over `[e, n, ve, vn]` with continuous
//! white-noise-acceleration process noise (spec §6.2). Detections measure position, so the
//! measurement matrix is `H = [I₂ 0]` and is applied by indexing rather than multiplication.
#![allow(
    clippy::needless_range_loop,
    reason = "index loops mirror the filter equations"
)]

use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::linalg::{self, Mat2, Mat4, Vec4};

/// A state estimate and its covariance, m and m/s.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Estimate {
    pub x: Vec4,
    pub p: Mat4,
}

impl Estimate {
    pub fn pos(&self) -> Vec2 {
        Vec2::new(self.x[0], self.x[1])
    }

    pub fn vel(&self) -> Vec2 {
        Vec2::new(self.x[2], self.x[3])
    }

    pub fn pos_cov(&self) -> Mat2 {
        linalg::top_left(&self.p)
    }
}

/// A track born from one detection: its position, zero velocity with a wide prior.
pub fn initiate(z: Vec2, r: &Mat2, speed_sd: f64) -> Estimate {
    let v = speed_sd * speed_sd;
    Estimate {
        x: [z.e, z.n, 0.0, 0.0],
        p: [
            [r[0][0], r[0][1], 0.0, 0.0],
            [r[1][0], r[1][1], 0.0, 0.0],
            [0.0, 0.0, v, 0.0],
            [0.0, 0.0, 0.0, v],
        ],
    }
}

pub fn transition(dt: f64) -> Mat4 {
    let mut f = linalg::identity::<4>();
    f[0][2] = dt;
    f[1][3] = dt;
    f
}

/// Continuous white-noise acceleration with spectral density `q` per axis, integrated over `dt`.
pub fn process_noise(q: f64, dt: f64) -> Mat4 {
    let a = q * dt * dt * dt / 3.0;
    let b = q * dt * dt / 2.0;
    let c = q * dt;
    [
        [a, 0.0, b, 0.0],
        [0.0, a, 0.0, b],
        [b, 0.0, c, 0.0],
        [0.0, b, 0.0, c],
    ]
}

/// `x ← F x`, `P ← F P Fᵀ + Q`.
pub fn predict(est: &Estimate, q: f64, dt: f64) -> Estimate {
    let f = transition(dt);
    let fpf = linalg::mul(&linalg::mul(&f, &est.p), &linalg::transpose(&f));
    Estimate {
        x: linalg::mul_vec(&f, &est.x),
        p: linalg::symmetrize(&linalg::add(&fpf, &process_noise(q, dt))),
    }
}

/// The innovation of a position measurement `z` with covariance `r`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Innovation {
    pub y: [f64; 2],
    pub s: Mat2,
    /// `yᵀ S⁻¹ y`: the squared Mahalanobis distance used for gating, and the NIS.
    pub d2: f64,
}

pub fn innovation(est: &Estimate, z: Vec2, r: &Mat2) -> Option<Innovation> {
    let y = [z.e - est.x[0], z.n - est.x[1]];
    let s = linalg::add(&est.pos_cov(), r);
    let d2 = linalg::mahalanobis2(&y, &s)?;
    Some(Innovation { y, s, d2 })
}

/// Measurement update with the covariance in Joseph form, which stays symmetric positive
/// definite under rounding. Returns the posterior and the NIS.
pub fn update(est: &Estimate, z: Vec2, r: &Mat2) -> Option<(Estimate, f64)> {
    let inn = innovation(est, z, r)?;
    let s_inv = linalg::spd_inverse(&inn.s)?;
    // K = P Hᵀ S⁻¹: the first two columns of P times S⁻¹.
    let mut k = [[0.0; 2]; 4];
    for i in 0..4 {
        for j in 0..2 {
            k[i][j] = est.p[i][0] * s_inv[0][j] + est.p[i][1] * s_inv[1][j];
        }
    }
    let mut x = est.x;
    for i in 0..4 {
        x[i] += k[i][0] * inn.y[0] + k[i][1] * inn.y[1];
    }
    let mut a = linalg::identity::<4>();
    for i in 0..4 {
        a[i][0] -= k[i][0];
        a[i][1] -= k[i][1];
    }
    let apa = linalg::mul(&linalg::mul(&a, &est.p), &linalg::transpose(&a));
    let mut krk = linalg::zeros::<4>();
    for i in 0..4 {
        for j in 0..4 {
            let mut s = 0.0;
            for m in 0..2 {
                for n in 0..2 {
                    s += k[i][m] * r[m][n] * k[j][n];
                }
            }
            krk[i][j] = s;
        }
    }
    let p = linalg::symmetrize(&linalg::add(&apa, &krk));
    Some((Estimate { x, p }, inn.d2))
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::rng::{Stream, draw, normal, unit};
    use skein_model::stats::mean_bounds_95;

    const DT: f64 = 0.1;
    const Q: f64 = 10.0;
    const GATE: f64 = 13.8155;

    fn close(a: &Mat4, b: &Mat4, tol: f64) -> bool {
        (0..4).all(|i| (0..4).all(|j| (a[i][j] - b[i][j]).abs() <= tol))
    }

    /// One standard normal draw for test run `run`, component `c`, tick `k`.
    fn gauss(run: u64, c: u64, k: u64) -> f64 {
        normal(
            draw(run, Stream::Autonomy, c, k, 0),
            draw(run, Stream::Autonomy, c, k, 1),
        )
    }

    #[test]
    fn prediction_moves_the_state_and_adds_process_noise() {
        let est = Estimate {
            x: [0.0, 0.0, 2.0, -1.0],
            p: linalg::identity::<4>(),
        };
        let p = predict(&est, 3.0, 2.0);
        assert_eq!(p.x, [4.0, -2.0, 2.0, -1.0]);
        // Position: 1 + dt²·1 + q·dt³/3 = 1 + 4 + 8; position–velocity: dt + q·dt²/2 = 2 + 6;
        // velocity: 1 + q·dt = 7.
        assert_eq!(
            p.p,
            [
                [13.0, 0.0, 8.0, 0.0],
                [0.0, 13.0, 0.0, 8.0],
                [8.0, 0.0, 7.0, 0.0],
                [0.0, 8.0, 0.0, 7.0],
            ]
        );
    }

    #[test]
    fn two_short_predictions_equal_one_long_one() {
        let est = Estimate {
            x: [10.0, -4.0, 3.0, 1.5],
            p: [
                [9.0, 1.0, 2.0, 0.5],
                [1.0, 8.0, 0.3, 1.8],
                [2.0, 0.3, 4.0, 0.2],
                [0.5, 1.8, 0.2, 3.0],
            ],
        };
        let twice = predict(&predict(&est, Q, DT), Q, DT);
        let once = predict(&est, Q, 2.0 * DT);
        assert!(close(&twice.p, &once.p, 1e-12));
        assert!((0..4).all(|i| (twice.x[i] - once.x[i]).abs() < 1e-12));
    }

    #[test]
    fn an_update_matches_the_hand_computed_result() {
        let est = Estimate {
            x: [0.0; 4],
            p: linalg::diag([4.0, 4.0, 1.0, 1.0]),
        };
        let r = linalg::diag([4.0, 4.0]);
        let (post, nis) = update(&est, Vec2::new(2.0, 0.0), &r).unwrap();
        // S = 8 I, K = [0.5 I; 0], so x = (1, 0) and the position variance halves.
        assert!((post.x[0] - 1.0).abs() < 1e-12 && post.x[1].abs() < 1e-12);
        assert!(close(&post.p, &linalg::diag([2.0, 2.0, 1.0, 1.0]), 1e-12));
        assert!((nis - 0.5).abs() < 1e-12);
    }

    #[test]
    fn a_new_track_starts_at_the_detection_with_a_wide_velocity_prior() {
        let r = [[9.0, 1.0], [1.0, 16.0]];
        let e = initiate(Vec2::new(5.0, 6.0), &r, 15.0);
        assert_eq!(e.x, [5.0, 6.0, 0.0, 0.0]);
        assert_eq!(e.pos_cov(), r);
        assert_eq!((e.p[2][2], e.p[3][3], e.p[0][2]), (225.0, 225.0, 0.0));
    }

    /// When the truth moves exactly as the filter assumes, NEES and NIS must be chi-square
    /// distributed: the textbook consistency check (Bar-Shalom, Li and Kirubarajan, §5.4).
    #[test]
    fn the_filter_is_consistent_when_the_truth_follows_its_model() {
        let sigma = 6.0;
        let r = linalg::diag([sigma * sigma; 2]);
        let q_chol = linalg::cholesky(&process_noise(Q, DT)).unwrap();
        let (mut nees_sum, mut nees_n) = (0.0, 0u64);
        let (mut nis_sum, mut nis_n) = (0.0, 0u64);
        for run in 0..100u64 {
            let mut truth = [0.0, 0.0, 15.0, 5.0];
            let z0 = Vec2::new(sigma * gauss(run, 10, 0), sigma * gauss(run, 11, 0));
            let mut est = initiate(z0, &r, 15.0);
            for k in 1..=300u64 {
                let w = [
                    gauss(run, 0, k),
                    gauss(run, 1, k),
                    gauss(run, 2, k),
                    gauss(run, 3, k),
                ];
                truth = linalg::vec_add(
                    &linalg::mul_vec(&transition(DT), &truth),
                    &linalg::mul_vec(&q_chol, &w),
                );
                est = predict(&est, Q, DT);
                let z = Vec2::new(
                    truth[0] + sigma * gauss(run, 10, k),
                    truth[1] + sigma * gauss(run, 11, k),
                );
                let (post, nis) = update(&est, z, &r).unwrap();
                est = post;
                if k >= 20 {
                    nis_sum += nis;
                    nis_n += 1;
                }
                if k % 50 == 0 {
                    let e = linalg::vec_sub(&est.x, &truth);
                    nees_sum += linalg::mahalanobis2(&e, &est.p).unwrap();
                    nees_n += 1;
                }
            }
        }
        let nees = nees_sum / nees_n as f64;
        let (lo, hi) = mean_bounds_95(4.0, nees_n);
        assert!(lo <= nees && nees <= hi, "NEES {nees} outside [{lo}, {hi}]");
        let nis = nis_sum / nis_n as f64;
        let (lo, hi) = mean_bounds_95(2.0, nis_n);
        assert!(lo <= nis && nis <= hi, "NIS {nis} outside [{lo}, {hi}]");
    }

    /// Runs of a vehicle that drives east at `speed` and at tick 300 turns instantly (the M0
    /// vehicle model changes velocity instantly at road nodes). Returns how many of `runs` runs
    /// keep every later detection inside the gate for all but isolated ticks.
    fn holds_through(turn: fn(f64) -> Vec2, q: f64, sigma: f64, runs: u64) -> u64 {
        let r = linalg::diag([sigma * sigma; 2]);
        let speed = 18.0;
        let mut held = 0;
        for run in 0..runs {
            let mut pos = Vec2::ZERO;
            let mut est = initiate(pos, &r, 15.0);
            let mut misses = 0;
            let mut worst = 0;
            for k in 1..600u64 {
                let vel = if k < 300 {
                    Vec2::new(speed, 0.0)
                } else {
                    turn(speed)
                };
                pos += vel * DT;
                est = predict(&est, q, DT);
                if unit(draw(run, Stream::Autonomy, 20, k, 0)) >= 0.9 {
                    continue;
                }
                let z = Vec2::new(
                    pos.e + sigma * gauss(run, 10, k),
                    pos.n + sigma * gauss(run, 11, k),
                );
                if innovation(&est, z, &r).unwrap().d2 > GATE {
                    misses += 1;
                    worst = worst.max(misses);
                } else {
                    misses = 0;
                    est = update(&est, z, &r).unwrap().0;
                }
            }
            if worst < 5 {
                held += 1;
            }
        }
        held
    }

    /// The reason for `process_noise` = 10 m²/s³ with a 99.9 % gate: the filter must hold a vehicle
    /// through the M0 truth model's instantaneous turns, stops and dead-end U-turns at the
    /// closest-range noise (σ = 6 m at 300 m), where the gate is tightest.
    #[test]
    fn default_tuning_holds_vehicles_through_instant_maneuvers() {
        let uturn = |v: f64| Vec2::new(-v, 0.0);
        let right_angle = |v: f64| Vec2::new(0.0, v);
        let stop = |_: f64| Vec2::ZERO;
        assert_eq!(holds_through(right_angle, Q, 6.0, 40), 40);
        assert_eq!(holds_through(stop, Q, 6.0, 40), 40);
        let u = holds_through(uturn, Q, 6.0, 40);
        assert!(u >= 36, "held through {u} of 40 U-turns");
        // A quieter filter loses most U-turns: the tuning is not arbitrary.
        let quiet = holds_through(uturn, 2.0, 6.0, 40);
        assert!(quiet < u, "q = 2 held {quiet}, q = 10 held {u}");
    }
}
