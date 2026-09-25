//! Chi-square bounds for consistency tests of estimators (NEES, NIS).

/// Standard normal quantile at 0.975: the half-width of a two-sided 95 % interval.
pub const Z_975: f64 = 1.959_963_984_540_054;

/// Chi-square quantile with `dof` degrees of freedom at the standard normal quantile `z`
/// (Wilson–Hilferty; within 0.05 of the exact value for `dof` ≥ 10).
pub fn chi_square_quantile(dof: f64, z: f64) -> f64 {
    let a = 2.0 / (9.0 * dof);
    let t = 1.0 - a + z * a.sqrt();
    dof * t * t * t
}

/// Two-sided 95 % bounds on the mean of `samples` independent chi-square values with `dof`
/// degrees of freedom each: the sum is chi-square with `dof · samples` degrees of freedom.
pub fn mean_bounds_95(dof: f64, samples: u64) -> (f64, f64) {
    let n = samples as f64;
    let k = dof * n;
    (
        chi_square_quantile(k, -Z_975) / n,
        chi_square_quantile(k, Z_975) / n,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quantiles_match_tables() {
        // Exact values from chi-square tables.
        for (dof, z, exact) in [
            (10.0, Z_975, 20.483),
            (10.0, -Z_975, 3.247),
            (100.0, Z_975, 129.561),
            (100.0, -Z_975, 74.222),
        ] {
            let q = chi_square_quantile(dof, z);
            assert!((q - exact).abs() < 0.05, "dof {dof}, z {z}: {q} vs {exact}");
        }
    }

    #[test]
    fn mean_bounds_narrow_around_the_dof_as_samples_grow() {
        let (lo, hi) = mean_bounds_95(4.0, 600);
        assert!(
            (lo - 3.777).abs() < 0.002 && (hi - 4.229).abs() < 0.002,
            "{lo} {hi}"
        );
        let (lo, hi) = mean_bounds_95(2.0, 10_000);
        assert!(lo < 2.0 && hi > 2.0 && hi - lo < 0.08, "{lo} {hi}");
    }
}
