//! Track-to-track fusion (spec §6.3). Covariance Intersection fuses two estimates of the same
//! state whose cross-correlation is unknown, as in any mesh where reports echo through several
//! nodes: `P⁻¹ = ω A⁻¹ + (1 − ω) B⁻¹` and `x = P (ω A⁻¹ a + (1 − ω) B⁻¹ b)`, with `ω ∈ [0, 1]`
//! chosen to minimize `trace P`.

use crate::track::kf::Estimate;
use skein_model::linalg::{self, Mat4};

/// Golden-section iterations for the weight: the bracket shrinks to 0.618^24 ≈ 1e-5.
pub const CI_ITERATIONS: u32 = 24;
const INV_PHI: f64 = 0.618_033_988_749_894_9;

/// A fused estimate and the weight given to the first input.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fused {
    pub est: Estimate,
    pub omega: f64,
}

fn blend(ai: &Mat4, bi: &Mat4, omega: f64) -> Mat4 {
    linalg::add(&linalg::scale(ai, omega), &linalg::scale(bi, 1.0 - omega))
}

/// Covariance Intersection of `a` and `b` (see the module comment). When one covariance is
/// smaller than the other in every direction, that estimate is the exact minimizer and is
/// returned unchanged. `None` only when a covariance is not positive definite.
pub fn covariance_intersection(a: &Estimate, b: &Estimate) -> Option<Fused> {
    if linalg::cholesky(&linalg::sub(&a.p, &b.p)).is_some() {
        return Some(Fused {
            est: *b,
            omega: 0.0,
        });
    }
    if linalg::cholesky(&linalg::sub(&b.p, &a.p)).is_some() {
        return Some(Fused {
            est: *a,
            omega: 1.0,
        });
    }
    let ai = linalg::spd_inverse(&a.p)?;
    let bi = linalg::spd_inverse(&b.p)?;
    let trace_at = |w: f64| linalg::spd_inverse_trace(&blend(&ai, &bi, w));
    let (mut lo, mut hi) = (0.0, 1.0);
    let mut x1 = hi - INV_PHI * (hi - lo);
    let mut x2 = lo + INV_PHI * (hi - lo);
    let mut f1 = trace_at(x1)?;
    let mut f2 = trace_at(x2)?;
    for _ in 0..CI_ITERATIONS {
        if f1 <= f2 {
            hi = x2;
            x2 = x1;
            f2 = f1;
            x1 = hi - INV_PHI * (hi - lo);
            f1 = trace_at(x1)?;
        } else {
            lo = x1;
            x1 = x2;
            f1 = f2;
            x2 = lo + INV_PHI * (hi - lo);
            f2 = trace_at(x2)?;
        }
    }
    let mut omega = 0.5 * (lo + hi);
    let mut best = trace_at(omega)?;
    for edge in [0.0, 1.0] {
        let t = trace_at(edge)?;
        if t < best {
            best = t;
            omega = edge;
        }
    }
    let p = linalg::spd_inverse(&blend(&ai, &bi, omega))?;
    let info = linalg::vec_add(
        &linalg::mul_vec(&linalg::scale(&ai, omega), &a.x),
        &linalg::mul_vec(&linalg::scale(&bi, 1.0 - omega), &b.x),
    );
    Some(Fused {
        est: Estimate {
            x: linalg::mul_vec(&p, &info),
            p,
        },
        omega,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::track::kf::Estimate;
    use skein_model::linalg::{self, Mat4};
    use skein_model::rng::{Stream, draw, unit};

    fn est(x: [f64; 4], p: Mat4) -> Estimate {
        Estimate { x, p }
    }

    fn close(a: &Mat4, b: &Mat4, tol: f64) -> bool {
        (0..4).all(|i| (0..4).all(|j| (a[i][j] - b[i][j]).abs() <= tol))
    }

    #[test]
    fn fusing_an_estimate_with_itself_returns_it() {
        let a = est(
            [1.0, 2.0, 3.0, 4.0],
            [
                [9.0, 1.0, 2.0, 0.5],
                [1.0, 8.0, 0.3, 1.8],
                [2.0, 0.3, 4.0, 0.2],
                [0.5, 1.8, 0.2, 3.0],
            ],
        );
        let f = covariance_intersection(&a, &a).unwrap();
        assert!(close(&f.est.p, &a.p, 1e-9));
        assert!((0..4).all(|i| (f.est.x[i] - a.x[i]).abs() < 1e-9));
    }

    #[test]
    fn an_estimate_better_in_every_direction_wins_outright() {
        let a = est([0.0; 4], linalg::diag([4.0, 4.0, 4.0, 4.0]));
        let b = est([1.0, 1.0, 0.0, 0.0], linalg::identity::<4>());
        let f = covariance_intersection(&a, &b).unwrap();
        assert_eq!((f.est, f.omega), (b, 0.0));
        let f = covariance_intersection(&b, &a).unwrap();
        assert_eq!((f.est, f.omega), (b, 1.0));
    }

    #[test]
    fn crossing_ellipses_fuse_tighter_than_either() {
        // a knows east well, b knows north well.
        let a = est([0.0, 0.0, 0.0, 0.0], linalg::diag([1.0, 100.0, 4.0, 4.0]));
        let b = est([10.0, 10.0, 0.0, 0.0], linalg::diag([100.0, 1.0, 4.0, 4.0]));
        let f = covariance_intersection(&a, &b).unwrap();
        assert!((f.omega - 0.5).abs() < 1e-4, "ω {}", f.omega);
        let t = linalg::trace(&f.est.p);
        assert!(t < linalg::trace(&a.p) && t < linalg::trace(&b.p));
        // P = diag(1.98, 1.98, 4, 4); x = (0.099, 9.9, 0, 0).
        assert!((f.est.p[0][0] - 200.0 / 101.0).abs() < 1e-6);
        assert!((f.est.x[0] - 0.099).abs() < 1e-3 && (f.est.x[1] - 9.9).abs() < 1e-3);
    }

    fn random_spd(seed: u64) -> Mat4 {
        let m: Mat4 = std::array::from_fn(|i| {
            std::array::from_fn(|j| {
                2.0 * unit(draw(seed, Stream::Autonomy, i as u64, j as u64, 0)) - 1.0
            })
        });
        linalg::add(
            &linalg::mul(&linalg::transpose(&m), &m),
            &linalg::scale(&linalg::identity::<4>(), 0.2),
        )
    }

    /// Covariance Intersection never under-reports its error, whatever the correlation between
    /// the inputs' errors (Julier and Uhlmann, 1997). For errors with covariances A, B and
    /// cross-covariance C, the fused error covariance is Wa A Waᵀ + Wa C Wbᵀ + Wb Cᵀ Waᵀ + Wb B Wbᵀ
    /// with Wa = ω P A⁻¹ and Wb = (1 − ω) P B⁻¹; it must never exceed P.
    #[test]
    fn ci_is_consistent_for_any_cross_correlation() {
        let swap = [
            [0.0, 1.0, 0.0, 0.0],
            [1.0, 0.0, 0.0, 0.0],
            [0.0, 0.0, 0.0, 1.0],
            [0.0, 0.0, 1.0, 0.0],
        ];
        for seed in 0..20u64 {
            let (pa, pb) = (random_spd(2 * seed), random_spd(2 * seed + 1));
            let a = est([0.0; 4], pa);
            let b = est([1.0, -1.0, 0.5, 0.0], pb);
            let f = covariance_intersection(&a, &b).unwrap();
            let p = f.est.p;
            let wa = linalg::mul(
                &linalg::scale(&p, f.omega),
                &linalg::spd_inverse(&pa).unwrap(),
            );
            let wb = linalg::mul(
                &linalg::scale(&p, 1.0 - f.omega),
                &linalg::spd_inverse(&pb).unwrap(),
            );
            let (la, lb) = (
                linalg::cholesky(&pa).unwrap(),
                linalg::cholesky(&pb).unwrap(),
            );
            for m in [linalg::identity::<4>(), swap] {
                for rho in [-1.0, -0.5, 0.0, 0.5, 0.9, 1.0] {
                    // C = ρ La M Lbᵀ keeps the joint covariance positive semi-definite.
                    let c = linalg::scale(
                        &linalg::mul(&linalg::mul(&la, &m), &linalg::transpose(&lb)),
                        rho,
                    );
                    let t = |x: &Mat4, y: &Mat4, z: &Mat4| {
                        linalg::mul(&linalg::mul(x, y), &linalg::transpose(z))
                    };
                    let actual = linalg::add(
                        &linalg::add(&t(&wa, &pa, &wa), &t(&wb, &pb, &wb)),
                        &linalg::add(&t(&wa, &c, &wb), &t(&wb, &linalg::transpose(&c), &wa)),
                    );
                    let slack = linalg::add(
                        &linalg::sub(&p, &actual),
                        &linalg::scale(&linalg::identity::<4>(), 1e-9),
                    );
                    assert!(
                        linalg::cholesky(&linalg::symmetrize(&slack)).is_some(),
                        "seed {seed}, ρ {rho}: fused covariance under-reports the error"
                    );
                }
            }
        }
    }
}
