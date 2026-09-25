//! Small fixed-size linear algebra for estimation. Matrices are row-major arrays and every
//! operation uses only IEEE `+ − × ÷ sqrt` in a fixed order, so native and WASM builds agree bit
//! for bit (spec §5.4). Inverses are for symmetric positive-definite matrices (covariances) and
//! go through a Cholesky factorization.
#![allow(
    clippy::needless_range_loop,
    reason = "index loops mirror the matrix formulas"
)]

pub type Vector<const N: usize> = [f64; N];
pub type Matrix<const N: usize> = [[f64; N]; N];
pub type Vec4 = Vector<4>;
pub type Mat2 = Matrix<2>;
pub type Mat4 = Matrix<4>;

pub fn zeros<const N: usize>() -> Matrix<N> {
    [[0.0; N]; N]
}

pub fn identity<const N: usize>() -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        m[i][i] = 1.0;
    }
    m
}

pub fn diag<const N: usize>(d: [f64; N]) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        m[i][i] = d[i];
    }
    m
}

pub fn add<const N: usize>(a: &Matrix<N>, b: &Matrix<N>) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            m[i][j] = a[i][j] + b[i][j];
        }
    }
    m
}

pub fn sub<const N: usize>(a: &Matrix<N>, b: &Matrix<N>) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            m[i][j] = a[i][j] - b[i][j];
        }
    }
    m
}

pub fn scale<const N: usize>(a: &Matrix<N>, k: f64) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            m[i][j] = a[i][j] * k;
        }
    }
    m
}

pub fn mul<const N: usize>(a: &Matrix<N>, b: &Matrix<N>) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            let mut s = 0.0;
            for k in 0..N {
                s += a[i][k] * b[k][j];
            }
            m[i][j] = s;
        }
    }
    m
}

pub fn transpose<const N: usize>(a: &Matrix<N>) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            m[i][j] = a[j][i];
        }
    }
    m
}

pub fn mul_vec<const N: usize>(a: &Matrix<N>, v: &Vector<N>) -> Vector<N> {
    let mut out = [0.0; N];
    for i in 0..N {
        let mut s = 0.0;
        for k in 0..N {
            s += a[i][k] * v[k];
        }
        out[i] = s;
    }
    out
}

pub fn vec_add<const N: usize>(a: &Vector<N>, b: &Vector<N>) -> Vector<N> {
    let mut out = [0.0; N];
    for i in 0..N {
        out[i] = a[i] + b[i];
    }
    out
}

pub fn vec_sub<const N: usize>(a: &Vector<N>, b: &Vector<N>) -> Vector<N> {
    let mut out = [0.0; N];
    for i in 0..N {
        out[i] = a[i] - b[i];
    }
    out
}

pub fn trace<const N: usize>(a: &Matrix<N>) -> f64 {
    let mut s = 0.0;
    for i in 0..N {
        s += a[i][i];
    }
    s
}

/// `(a + aᵀ) / 2`: removes the asymmetry that rounding leaves in a covariance.
pub fn symmetrize<const N: usize>(a: &Matrix<N>) -> Matrix<N> {
    let mut m = zeros::<N>();
    for i in 0..N {
        for j in 0..N {
            m[i][j] = 0.5 * (a[i][j] + a[j][i]);
        }
    }
    m
}

/// The upper-left 2 × 2 block: the position covariance of a `[e, n, ve, vn]` state.
pub fn top_left(a: &Mat4) -> Mat2 {
    [[a[0][0], a[0][1]], [a[1][0], a[1][1]]]
}

/// Lower-triangular `L` with `L Lᵀ = a`, or `None` unless `a` is symmetric positive definite
/// (only the lower triangle of `a` is read).
pub fn cholesky<const N: usize>(a: &Matrix<N>) -> Option<Matrix<N>> {
    let mut l = zeros::<N>();
    for j in 0..N {
        let mut d = a[j][j];
        for k in 0..j {
            d -= l[j][k] * l[j][k];
        }
        if !(d.is_finite() && d > 0.0) {
            return None;
        }
        let ljj = d.sqrt();
        l[j][j] = ljj;
        for i in (j + 1)..N {
            let mut s = a[i][j];
            for k in 0..j {
                s -= l[i][k] * l[j][k];
            }
            l[i][j] = s / ljj;
        }
    }
    Some(l)
}

/// Inverse of a lower-triangular matrix with a non-zero diagonal, by forward substitution.
fn lower_inverse<const N: usize>(l: &Matrix<N>) -> Matrix<N> {
    let mut inv = zeros::<N>();
    for i in 0..N {
        inv[i][i] = 1.0 / l[i][i];
        for j in 0..i {
            let mut s = 0.0;
            for k in j..i {
                s -= l[i][k] * inv[k][j];
            }
            inv[i][j] = s / l[i][i];
        }
    }
    inv
}

/// Inverse of a symmetric positive-definite matrix: `a⁻¹ = L⁻ᵀ L⁻¹`. The result is exactly
/// symmetric.
pub fn spd_inverse<const N: usize>(a: &Matrix<N>) -> Option<Matrix<N>> {
    let m = lower_inverse(&cholesky(a)?);
    let mut inv = zeros::<N>();
    for i in 0..N {
        for j in 0..=i {
            let mut s = 0.0;
            for k in i..N {
                s += m[k][i] * m[k][j];
            }
            inv[i][j] = s;
            inv[j][i] = s;
        }
    }
    Some(inv)
}

/// `trace(a⁻¹)` for a symmetric positive-definite matrix without forming the inverse: the sum of
/// the squared entries of `L⁻¹`.
pub fn spd_inverse_trace<const N: usize>(a: &Matrix<N>) -> Option<f64> {
    let m = lower_inverse(&cholesky(a)?);
    let mut s = 0.0;
    for i in 0..N {
        for j in 0..=i {
            s += m[i][j] * m[i][j];
        }
    }
    Some(s)
}

/// Squared Mahalanobis distance `dᵀ s⁻¹ d` for a symmetric positive-definite `s`.
pub fn mahalanobis2<const N: usize>(d: &Vector<N>, s: &Matrix<N>) -> Option<f64> {
    let l = cholesky(s)?;
    let mut y = [0.0; N];
    let mut sum = 0.0;
    for i in 0..N {
        let mut v = d[i];
        for k in 0..i {
            v -= l[i][k] * y[k];
        }
        y[i] = v / l[i][i];
        sum += y[i] * y[i];
    }
    Some(sum)
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn close<const N: usize>(a: &Matrix<N>, b: &Matrix<N>, tol: f64) -> bool {
        (0..N).all(|i| (0..N).all(|j| (a[i][j] - b[i][j]).abs() <= tol))
    }

    #[test]
    fn products_transposes_and_traces() {
        let a = [[1.0, 2.0], [3.0, 4.0]];
        let b = [[0.0, 1.0], [1.0, 0.0]];
        assert_eq!(mul(&a, &b), [[2.0, 1.0], [4.0, 3.0]]);
        assert_eq!(transpose(&a), [[1.0, 3.0], [2.0, 4.0]]);
        assert_eq!(trace(&a), 5.0);
        assert_eq!(mul_vec(&a, &[1.0, 1.0]), [3.0, 7.0]);
        assert_eq!(add(&a, &b), [[1.0, 3.0], [4.0, 4.0]]);
        assert_eq!(sub(&a, &a), zeros::<2>());
        assert_eq!(scale(&identity::<2>(), 3.0), diag([3.0, 3.0]));
        assert_eq!(symmetrize(&a), [[1.0, 2.5], [2.5, 4.0]]);
    }

    #[test]
    fn cholesky_and_inverse_of_known_matrices() {
        let a = [[4.0, 2.0], [2.0, 3.0]];
        let l = cholesky(&a).unwrap();
        assert!(close(&l, &[[2.0, 0.0], [1.0, 2.0f64.sqrt()]], 1e-15));
        let inv = spd_inverse(&a).unwrap();
        assert!(close(&inv, &[[0.375, -0.25], [-0.25, 0.5]], 1e-15));
        assert!((spd_inverse_trace(&a).unwrap() - 0.875).abs() < 1e-15);
        // dᵀ a⁻¹ d for d = (1, 2): 0.375 − 1.0 + 2.0.
        assert!((mahalanobis2(&[1.0, 2.0], &a).unwrap() - 1.375).abs() < 1e-15);

        let d = diag([1.0, 4.0, 9.0, 16.0]);
        assert_eq!(cholesky(&d).unwrap(), diag([1.0, 2.0, 3.0, 4.0]));
        assert!(close(
            &spd_inverse(&d).unwrap(),
            &diag([1.0, 0.25, 1.0 / 9.0, 0.0625]),
            1e-16
        ));
    }

    #[test]
    fn rejects_matrices_that_are_not_positive_definite() {
        assert!(cholesky(&[[1.0, 2.0], [2.0, 1.0]]).is_none());
        assert!(cholesky(&zeros::<4>()).is_none());
        assert!(spd_inverse(&[[f64::NAN, 0.0], [0.0, 1.0]]).is_none());
        assert!(mahalanobis2(&[1.0, 1.0], &[[-1.0, 0.0], [0.0, 1.0]]).is_none());
    }

    fn spd4(b: [f64; 16]) -> Mat4 {
        let mut m = zeros::<4>();
        for i in 0..4 {
            for j in 0..4 {
                m[i][j] = b[i * 4 + j];
            }
        }
        // bᵀ b + I/2 is symmetric positive definite and well conditioned for entries in [-1, 1].
        add(&mul(&transpose(&m), &m), &scale(&identity::<4>(), 0.5))
    }

    proptest! {
        #[test]
        fn inverse_times_matrix_is_the_identity(b in proptest::array::uniform16(-1.0f64..1.0)) {
            let a = spd4(b);
            let inv = spd_inverse(&a).unwrap();
            prop_assert!(close(&mul(&a, &inv), &identity::<4>(), 1e-9));
            prop_assert_eq!(inv, transpose(&inv));
            let t = spd_inverse_trace(&a).unwrap();
            prop_assert!((t - trace(&inv)).abs() <= 1e-9 * t.abs().max(1.0));
            let d = [b[0], b[5], b[10], b[15]];
            let direct = {
                let v = mul_vec(&inv, &d);
                d[0] * v[0] + d[1] * v[1] + d[2] * v[2] + d[3] * v[3]
            };
            prop_assert!((mahalanobis2(&d, &a).unwrap() - direct).abs() <= 1e-9);
        }
    }
}
