//! The best assignment of drones to custody slots (Kuhn 1955), for the central arm (`central.rs`; design note
//! `docs/specs/2026-11-22-why-decentralized.md`): each drone takes at most one slot, each slot at most one drone, and the
//! total weight of the pairs made is the greatest there is. Solved exactly, in integers.
//!
//! Many assignments can share the greatest total. The one returned is fixed by a rule that reads only the order of the
//! rows and columns: going through the rows in order, each takes the first column it can, a row left unassigned
//! counting last, among the assignments of greatest total that agree with the rows before it. Rows are drones in
//! ascending id and columns slots in slot order, so a tie goes to the lower id, and to the lower slot.
//!
//! Track-to-detection association (`track::assign`) is another problem: the most pairs first, then the least cost.
//! Here a drone is left free whenever that makes the total greater.
//!
//! How: the problem is made square. Each row gets a column of its own that means "unassigned", each column a row of its
//! own that means "unfilled", both at weight 0, and the Hungarian algorithm finds a perfect matching of greatest total
//! with its dual prices. A perfect matching is of greatest total exactly when every pair in it is tight against those
//! prices, so the rule above is a search among tight pairs alone: fix each row's first tight column that still leaves a
//! perfect matching of tight pairs for the rest.
#![allow(
    clippy::needless_range_loop,
    reason = "the algorithm is written over row and column indices"
)]

/// A weight is at most this, and the rows and columns together at most `MAX_SIDE`. A forbidden pair costs the greatest
/// weight times the side, and a price is at most the side times that, so no sum the solver forms passes
/// 2^40 x 2^10 x 2^10 = 2^60: inside an `i64`.
pub const MAX_WEIGHT: i64 = 1 << 40;
pub const MAX_SIDE: usize = 1 << 10;

const NONE: usize = usize::MAX;

/// The square problem: `n` rows and `m` columns of the caller's, then `m` rows meaning "unfilled" and `n` columns
/// meaning "unassigned". Costs are `top − weight`, so the least total cost is the greatest total weight.
struct Square {
    n: usize,
    m: usize,
    /// Row-major costs, `side × side`.
    cost: Vec<i64>,
}

impl Square {
    fn side(&self) -> usize {
        self.n + self.m
    }

    fn at(&self, r: usize, c: usize) -> i64 {
        self.cost[r * self.side() + c]
    }

    fn new(n: usize, m: usize, weight: impl Fn(usize, usize) -> Option<i64>) -> Self {
        let side = n + m;
        assert!(side <= MAX_SIDE, "{n} rows and {m} columns");
        let mut w = vec![None; n * m];
        let mut top = 1;
        for r in 0..n {
            for c in 0..m {
                let x = weight(r, c).filter(|&x| x > 0);
                assert!(x.is_none_or(|x| x <= MAX_WEIGHT), "weight {x:?}");
                top = top.max(x.unwrap_or(0));
                w[r * m + c] = x;
            }
        }
        // Dearer than any perfect matching of allowed pairs, so a forbidden pair is never in the answer: one always
        // exists without any (every row unassigned, every column unfilled).
        let forbidden = top * side as i64 + 1;
        let mut cost = vec![forbidden; side * side];
        for r in 0..side {
            for c in 0..side {
                let allowed = match (r < n, c < m) {
                    (true, true) => w[r * m + c].map(|x| top - x),
                    // A row of the caller's and its own "unassigned" column.
                    (true, false) => (c - m == r).then_some(top),
                    // A column of the caller's and its own "unfilled" row.
                    (false, true) => (r - n == c).then_some(top),
                    (false, false) => Some(top),
                };
                if let Some(x) = allowed {
                    cost[r * side + c] = x;
                }
            }
        }
        Self { n, m, cost }
    }

    /// A perfect matching of least total cost, as each row's column, with the dual prices `(u, v)` of the rows and the
    /// columns: `u[r] + v[c] <= cost(r, c)` everywhere, with equality on the matching's pairs.
    fn solve(&self) -> (Vec<usize>, Vec<i64>, Vec<i64>) {
        let s = self.side();
        // 1-based, as the algorithm is usually written; index 0 is the dummy column.
        let (mut u, mut v) = (vec![0i64; s + 1], vec![0i64; s + 1]);
        let (mut p, mut way) = (vec![0usize; s + 1], vec![0usize; s + 1]);
        for i in 1..=s {
            p[0] = i;
            let mut j0 = 0;
            let mut least = vec![i64::MAX; s + 1];
            let mut used = vec![false; s + 1];
            loop {
                used[j0] = true;
                let i0 = p[j0];
                let (mut delta, mut j1) = (i64::MAX, 0);
                for j in 1..=s {
                    if used[j] {
                        continue;
                    }
                    let slack = self.at(i0 - 1, j - 1) - u[i0] - v[j];
                    if slack < least[j] {
                        least[j] = slack;
                        way[j] = j0;
                    }
                    if least[j] < delta {
                        delta = least[j];
                        j1 = j;
                    }
                }
                for j in 0..=s {
                    if used[j] {
                        u[p[j]] += delta;
                        v[j] -= delta;
                    } else {
                        least[j] -= delta;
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
        let mut col_of = vec![NONE; s];
        for j in 1..=s {
            col_of[p[j] - 1] = j - 1;
        }
        (col_of, u[1..].to_vec(), v[1..].to_vec())
    }
}

/// A matching over tight pairs, and which rows and columns the rule has fixed.
struct Tight<'a> {
    square: &'a Square,
    u: Vec<i64>,
    v: Vec<i64>,
    col_of: Vec<usize>,
    row_of: Vec<usize>,
    fixed_col: Vec<bool>,
}

impl Tight<'_> {
    fn tight(&self, r: usize, c: usize) -> bool {
        self.square.at(r, c) - self.u[r] - self.v[c] == 0
    }

    /// Match row `r`, which has no column, moving other rows along tight pairs if it must, and never onto a fixed column
    /// (so never moving a fixed row, whose column is fixed).
    fn place(&mut self, r: usize, seen: &mut [bool]) -> bool {
        for c in 0..self.square.side() {
            if seen[c] || self.fixed_col[c] || !self.tight(r, c) {
                continue;
            }
            seen[c] = true;
            let holder = self.row_of[c];
            if holder == NONE || self.place(holder, seen) {
                self.row_of[c] = r;
                self.col_of[r] = c;
                return true;
            }
        }
        false
    }

    /// Give row `r` column `c` and fix both, if no earlier row has it fixed and the other rows not yet fixed can still
    /// all be matched.
    fn fix(&mut self, r: usize, c: usize) -> bool {
        if self.fixed_col[c] {
            return false;
        }
        if self.col_of[r] == c {
            self.fixed_col[c] = true;
            return true;
        }
        let (col_of, row_of) = (self.col_of.clone(), self.row_of.clone());
        let (freed, displaced) = (self.col_of[r], self.row_of[c]);
        self.row_of[freed] = NONE;
        self.col_of[r] = c;
        self.row_of[c] = r;
        self.fixed_col[c] = true;
        // A perfect matching: column `c` had a row, which now needs another column.
        self.col_of[displaced] = NONE;
        if self.place(displaced, &mut vec![false; self.square.side()]) {
            return true;
        }
        (self.col_of, self.row_of) = (col_of, row_of);
        self.fixed_col[c] = false;
        false
    }
}

/// The assignment of `rows` to `cols` of the greatest total weight: for each row, its column or `None`. `weight(r, c)`
/// is the weight of row `r` on column `c`, at most `MAX_WEIGHT`; `None`, zero or a negative weight forbids the pair.
/// Among assignments of the greatest total: the rows in order, each takes the first column it can, `None` last.
pub fn best_assignment(
    rows: usize,
    cols: usize,
    weight: impl Fn(usize, usize) -> Option<i64>,
) -> Vec<Option<usize>> {
    if rows == 0 {
        return Vec::new();
    }
    let square = Square::new(rows, cols, weight);
    let (col_of, u, v) = square.solve();
    let side = square.side();
    let mut row_of = vec![NONE; side];
    for (r, &c) in col_of.iter().enumerate() {
        row_of[c] = r;
    }
    let mut t = Tight {
        square: &square,
        u,
        v,
        col_of,
        row_of,
        fixed_col: vec![false; side],
    };
    for r in 0..rows {
        // Its columns in order, then its own "unassigned" column. The column it holds is tight and among them, so
        // one of them is fixed.
        let fixed = (0..cols)
            .chain([cols + r])
            .any(|c| t.tight(r, c) && t.fix(r, c));
        debug_assert!(fixed, "row {r} holds a tight column");
    }
    t.col_of[..rows]
        .iter()
        .map(|&c| (c < cols).then_some(c))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::rng::{Stream, draw};

    fn table(t: &[Vec<Option<i64>>]) -> impl Fn(usize, usize) -> Option<i64> + '_ {
        |r, c| t[r][c]
    }

    fn solve(t: &[Vec<Option<i64>>]) -> Vec<Option<usize>> {
        best_assignment(t.len(), t.first().map_or(0, Vec::len), table(t))
    }

    /// Every assignment, rows in order and each row's columns in order with `None` last: the first of the greatest total
    /// is the one the rule names. With it, how many assignments have that total.
    fn brute_counting(t: &[Vec<Option<i64>>]) -> (Vec<Option<usize>>, usize) {
        fn go(
            t: &[Vec<Option<i64>>],
            r: usize,
            used: &mut Vec<bool>,
            now: &mut Vec<Option<usize>>,
            sum: i64,
            best: &mut Option<(i64, Vec<Option<usize>>, usize)>,
        ) {
            if r == t.len() {
                match best {
                    Some(b) if sum == b.0 => b.2 += 1,
                    Some(b) if sum < b.0 => {}
                    _ => *best = Some((sum, now.clone(), 1)),
                }
                return;
            }
            for c in 0..used.len() {
                if let Some(w) = t[r][c].filter(|&w| w > 0 && !used[c]) {
                    used[c] = true;
                    now.push(Some(c));
                    go(t, r + 1, used, now, sum + w, best);
                    now.pop();
                    used[c] = false;
                }
            }
            now.push(None);
            go(t, r + 1, used, now, sum, best);
            now.pop();
        }
        let cols = t.first().map_or(0, Vec::len);
        let mut best = None;
        go(t, 0, &mut vec![false; cols], &mut Vec::new(), 0, &mut best);
        let (_, first, count) = best.expect("the empty assignment exists");
        (first, count)
    }

    fn brute(t: &[Vec<Option<i64>>]) -> Vec<Option<usize>> {
        brute_counting(t).0
    }

    #[test]
    fn the_best_total_beats_the_greedy_choice() {
        // Greedy gives row 0 its best column, 10, and leaves row 1 with 1: 11. The best total is 9 + 8.
        let t = vec![vec![Some(10), Some(9)], vec![Some(8), Some(1)]];
        assert_eq!(solve(&t), vec![Some(1), Some(0)]);
    }

    #[test]
    fn a_row_is_left_free_when_that_makes_the_total_greater() {
        // Pairing both rows gives 1 + 1; row 0 alone on column 0 gives 10.
        let t = vec![vec![Some(10), Some(1)], vec![Some(1), None]];
        assert_eq!(solve(&t), vec![Some(0), None]);
        // The tracker's association (`track::assign`) is another rule, the most pairs first: on the same table, a
        // weight turned into the cost 11 less it, it pairs both rows.
        let most_pairs =
            crate::track::assign::assign(2, 2, |r, c| t[r][c].map(|w| (11 - w) as f64));
        assert_eq!(most_pairs, vec![Some(1), Some(0)]);
    }

    #[test]
    fn equal_totals_go_to_the_lower_row_and_then_to_the_lower_column() {
        // Two rows that weigh one column the same: the first has it.
        assert_eq!(solve(&[vec![Some(5)], vec![Some(5)]]), vec![Some(0), None]);
        // One row that weighs two columns the same: it has the first.
        assert_eq!(solve(&[vec![Some(5), Some(5)]]), vec![Some(0)]);
        // 3 + 3 either way round: row 0 takes column 0.
        let t = vec![vec![Some(3), Some(3)], vec![Some(3), Some(3)]];
        assert_eq!(solve(&t), vec![Some(0), Some(1)]);
        // Row 0 could take column 0 or 1 at the same total only if row 1 then takes the other at the same weight;
        // here column 0 for row 0 costs the total nothing, so it stands.
        let t = vec![vec![Some(4), Some(4)], vec![Some(2), Some(2)]];
        assert_eq!(solve(&t), vec![Some(0), Some(1)]);
        // A later row's better weight is not given up for an earlier row's tie: 4 + 7 beats 4 + 2.
        let t = vec![vec![Some(4), Some(4)], vec![Some(7), Some(2)]];
        assert_eq!(solve(&t), vec![Some(1), Some(0)]);
    }

    #[test]
    fn a_forbidden_zero_or_negative_pair_is_never_made() {
        let t = vec![vec![None, Some(0)], vec![Some(-3), Some(2)]];
        assert_eq!(solve(&t), vec![None, Some(1)]);
        assert_eq!(solve(&[vec![None, None]]), vec![None]);
        // A zero weight adds nothing to the total, and is no pair for that: with the column free, the row stays free.
        assert_eq!(solve(&[vec![Some(0)]]), vec![None]);
        let t = vec![vec![Some(0), Some(0)], vec![Some(-1), Some(2)]];
        assert_eq!(solve(&t), vec![None, Some(1)]);
    }

    #[test]
    fn it_takes_no_rows_no_columns_and_either_side_longer() {
        assert_eq!(best_assignment(0, 3, |_, _| Some(1)), vec![]);
        assert_eq!(best_assignment(2, 0, |_, _| Some(1)), vec![None, None]);
        // Three rows, one column: the heaviest has it.
        let t = vec![vec![Some(2)], vec![Some(9)], vec![Some(4)]];
        assert_eq!(solve(&t), vec![None, Some(0), None]);
        // One row, three columns.
        assert_eq!(solve(&[vec![Some(2), Some(9), Some(4)]]), vec![Some(1)]);
    }

    #[test]
    fn the_greatest_weights_do_not_overflow() {
        let t = vec![vec![Some(MAX_WEIGHT); 6]; 6];
        assert_eq!(solve(&t), (0..6).map(Some).collect::<Vec<_>>());
        let near = vec![
            vec![Some(MAX_WEIGHT), Some(MAX_WEIGHT - 1)],
            vec![Some(MAX_WEIGHT), Some(1)],
        ];
        assert_eq!(solve(&near), vec![Some(1), Some(0)]);
    }

    /// Against every assignment there is, on 20,000 small cases: up to five rows and four columns, weights from a few
    /// small values so that ties are common, a third of the pairs forbidden. The solver's answer is the one the rule
    /// names among those of the greatest total, pair for pair.
    #[test]
    fn it_is_the_assignment_the_rule_names_on_every_small_case() {
        const WEIGHTS: [Option<i64>; 6] = [None, None, Some(1), Some(2), Some(3), Some(5)];
        let mut ties = 0;
        for case in 0..20_000u64 {
            let rows = (draw(case, Stream::Autonomy, 7, 0, 0) % 6) as usize;
            let cols = (draw(case, Stream::Autonomy, 7, 0, 1) % 5) as usize;
            let t: Vec<Vec<Option<i64>>> = (0..rows)
                .map(|r| {
                    (0..cols)
                        .map(|c| {
                            let k = draw(case, Stream::Autonomy, 8, r as u64, c as u64) % 6;
                            WEIGHTS[k as usize]
                        })
                        .collect()
                })
                .collect();
            let (want, count) = brute_counting(&t);
            let got = best_assignment(rows, cols, table(&t));
            assert_eq!(got, want, "case {case}: {t:?}");
            ties += usize::from(count > 1);
        }
        // Not vacuous: in about a fifth of the cases more than one assignment has the greatest total (3,892 of them).
        assert!(ties > 3_000, "only {ties} cases had a tie to break");
    }

    /// And on wide weights, where no tie is likely: 2,000 cases, weights up to `MAX_WEIGHT`.
    #[test]
    fn it_is_the_best_total_on_wide_weights() {
        for case in 0..2_000u64 {
            let rows = 1 + (draw(case, Stream::Autonomy, 9, 0, 0) % 5) as usize;
            let cols = 1 + (draw(case, Stream::Autonomy, 9, 0, 1) % 4) as usize;
            let t: Vec<Vec<Option<i64>>> = (0..rows)
                .map(|r| {
                    (0..cols)
                        .map(|c| {
                            let x = draw(case, Stream::Autonomy, 10, r as u64, c as u64);
                            (!x.is_multiple_of(5)).then_some(1 + (x >> 8) as i64 % MAX_WEIGHT)
                        })
                        .collect()
                })
                .collect();
            assert_eq!(solve(&t), brute(&t), "case {case}: {t:?}");
        }
    }
}
