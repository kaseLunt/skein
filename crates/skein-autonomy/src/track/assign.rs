//! Optimal assignment for global-nearest-neighbour association (spec §6.2): the Hungarian
//! (Kuhn–Munkres) algorithm on a rectangular cost matrix whose gated-out pairs are forbidden.
//! The result has the most allowed pairs possible and, among those, the least total cost.
#![allow(
    clippy::needless_range_loop,
    reason = "the algorithm is written over 1-based indices"
)]

/// Cost standing in for a forbidden pair. Allowed costs must be non-negative and sum to far less
/// than this (gated squared distances are below 20 each).
const FORBIDDEN: f64 = 1.0e6;

/// Validate a cost: finite, non-negative costs are allowed; `None`, non-finite, and negative
/// costs are all treated as forbidden.
fn allowed(c: Option<f64>) -> Option<f64> {
    c.filter(|v| v.is_finite() && *v >= 0.0)
}

/// Assign rows to columns. `cost(r, c)` is `None` for a forbidden pair, and non-finite or
/// negative costs are also treated as forbidden. Returns, for each row, its column or `None`.
/// Ties resolve by index order, so the result is deterministic.
pub fn assign(
    rows: usize,
    cols: usize,
    cost: impl Fn(usize, usize) -> Option<f64>,
) -> Vec<Option<usize>> {
    let mut out = vec![None; rows];
    if rows == 0 || cols == 0 {
        return out;
    }
    // The algorithm below needs at most as many rows as columns; transpose otherwise.
    let transposed = rows > cols;
    let (n, m) = if transposed {
        (cols, rows)
    } else {
        (rows, cols)
    };
    let at = |i: usize, j: usize| -> f64 {
        let c = if transposed { cost(j, i) } else { cost(i, j) };
        allowed(c).unwrap_or(FORBIDDEN)
    };
    let mut a = vec![0.0; (n + 1) * (m + 1)];
    for i in 1..=n {
        for j in 1..=m {
            a[i * (m + 1) + j] = at(i - 1, j - 1);
        }
    }
    // Potentials u (rows) and v (columns); p[j] is the row matched to column j (0 = none).
    let mut u = vec![0.0; n + 1];
    let mut v = vec![0.0; m + 1];
    let mut p = vec![0usize; m + 1];
    let mut way = vec![0usize; m + 1];
    for i in 1..=n {
        p[0] = i;
        let mut j0 = 0;
        let mut minv = vec![f64::INFINITY; m + 1];
        let mut used = vec![false; m + 1];
        loop {
            used[j0] = true;
            let i0 = p[j0];
            let mut delta = f64::INFINITY;
            let mut j1 = 0;
            for j in 1..=m {
                if !used[j] {
                    let cur = a[i0 * (m + 1) + j] - u[i0] - v[j];
                    if cur < minv[j] {
                        minv[j] = cur;
                        way[j] = j0;
                    }
                    if minv[j] < delta {
                        delta = minv[j];
                        j1 = j;
                    }
                }
            }
            for j in 0..=m {
                if used[j] {
                    u[p[j]] += delta;
                    v[j] -= delta;
                } else {
                    minv[j] -= delta;
                }
            }
            j0 = j1;
            if p[j0] == 0 {
                break;
            }
        }
        loop {
            let j1 = way[j0];
            p[j0] = p[j1];
            j0 = j1;
            if j0 == 0 {
                break;
            }
        }
    }
    for j in 1..=m {
        let i = p[j];
        if i == 0 {
            continue;
        }
        let (r, c) = if transposed {
            (j - 1, i - 1)
        } else {
            (i - 1, j - 1)
        };
        if allowed(cost(r, c)).is_some() {
            out[r] = Some(c);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn table(t: &[Vec<Option<f64>>]) -> impl Fn(usize, usize) -> Option<f64> + '_ {
        move |r, c| t[r][c]
    }

    /// (pairs, total cost) of an assignment.
    fn score(t: &[Vec<Option<f64>>], a: &[Option<usize>]) -> (usize, f64) {
        let mut pairs = 0;
        let mut total = 0.0;
        for (r, c) in a.iter().enumerate() {
            if let Some(c) = c {
                pairs += 1;
                total += t[r][*c].expect("only allowed pairs are returned");
            }
        }
        (pairs, total)
    }

    /// Every partial matching of allowed pairs: the most pairs, then the least cost.
    fn brute(t: &[Vec<Option<f64>>], row: usize, used: &mut Vec<bool>) -> (usize, f64) {
        if row == t.len() {
            return (0, 0.0);
        }
        let mut best = brute(t, row + 1, used);
        for c in 0..used.len() {
            if let (false, Some(cost)) = (used[c], t[row][c]) {
                used[c] = true;
                let (p, s) = brute(t, row + 1, used);
                used[c] = false;
                let cand = (p + 1, s + cost);
                if cand.0 > best.0 || (cand.0 == best.0 && cand.1 < best.1) {
                    best = cand;
                }
            }
        }
        best
    }

    #[test]
    fn picks_the_cheaper_global_assignment_over_the_greedy_one() {
        // Greedy would give row 0 its cheapest column (0) and leave row 1 with cost 9.
        let t = vec![vec![Some(1.0), Some(2.0)], vec![Some(2.0), Some(9.0)]];
        assert_eq!(assign(2, 2, table(&t)), vec![Some(1), Some(0)]);
    }

    #[test]
    fn prefers_more_pairs_and_leaves_forbidden_pairs_unassigned() {
        // Row 1 can only take column 0, so row 0 takes column 1 even though column 0 is cheaper.
        let t = vec![vec![Some(1.0), Some(8.0)], vec![Some(8.0), None]];
        assert_eq!(assign(2, 2, table(&t)), vec![Some(1), Some(0)]);
        let none = vec![vec![None, None], vec![None, None], vec![None, None]];
        assert_eq!(assign(3, 2, table(&none)), vec![None, None, None]);
        assert!(assign(0, 3, |_, _| Some(1.0)).is_empty());
        assert_eq!(assign(2, 0, |_, _| Some(1.0)), vec![None, None]);
    }

    #[test]
    fn handles_more_rows_than_columns() {
        let t = vec![vec![Some(5.0)], vec![Some(1.0)], vec![Some(3.0)]];
        assert_eq!(assign(3, 1, table(&t)), vec![None, Some(0), None]);
    }

    #[test]
    fn non_finite_or_negative_costs_are_treated_as_forbidden() {
        // NaN, INFINITY, and negative costs should all result in no assignment.
        assert_eq!(assign(1, 1, |_, _| Some(f64::NAN)), vec![None]);
        assert_eq!(assign(1, 1, |_, _| Some(f64::INFINITY)), vec![None]);
        assert_eq!(assign(1, 1, |_, _| Some(-1.0)), vec![None]);

        // 2×2 case: one pair is NaN, other valid pairs should assign optimally
        let t = vec![vec![Some(f64::NAN), Some(1.0)], vec![Some(2.0), Some(3.0)]];
        assert_eq!(assign(2, 2, table(&t)), vec![Some(1), Some(0)]);
    }

    proptest! {
        #[test]
        fn matches_brute_force_on_small_matrices(
            rows in 1usize..=5,
            cols in 1usize..=5,
            cells in proptest::collection::vec(proptest::option::weighted(0.7, 0.0f64..14.0), 25),
        ) {
            let t: Vec<Vec<Option<f64>>> =
                (0..rows).map(|r| (0..cols).map(|c| cells[r * 5 + c]).collect()).collect();
            let a = assign(rows, cols, table(&t));
            prop_assert_eq!(a.len(), rows);
            let mut seen = vec![false; cols];
            for c in a.iter().flatten() {
                prop_assert!(!seen[*c], "column {} assigned twice", c);
                seen[*c] = true;
            }
            let (pairs, total) = score(&t, &a);
            let (best_pairs, best_total) = brute(&t, 0, &mut vec![false; cols]);
            prop_assert_eq!(pairs, best_pairs);
            prop_assert!((total - best_total).abs() < 1e-9, "{} vs {}", total, best_total);
        }
    }
}
