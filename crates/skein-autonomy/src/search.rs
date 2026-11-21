//! Search (spec §6.4). Each drone keeps a coverage grid of the last tick every cell was observed,
//! by itself or by a teammate whose gossip it received. Merging takes the maximum, so it is
//! idempotent and order-independent. A searching drone flies to the cell with the best
//! `staleness × area priority ÷ travel cost`, penalized near teammates' announced search goals.
//! Staleness saturates, `s / (s + staleness_half_s)`, so a search score lies on the same 0–1
//! scale as a custody bid and the decision record can rank them together.

use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::{CellGrid, SearchCell};
use skein_model::msg::NodeId;
use skein_model::sensor::observable;
use skein_model::view::{Alternative, LocalView};

/// The last tick each grid cell was observed; 0 means never (tick 0 is never simulated).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Coverage {
    seen: Vec<u32>,
}

/// Slices per grid (M2 spec §4.3): one a second from each drone, so 50 drones cover the grid in 11 s.
pub const SLICES: u32 = 60;

/// Cells per slice for a grid of `cells` cells, the last slice shorter: 177 on Valley Watch's 10,609.
pub fn slice_len(cells: usize) -> usize {
    cells.div_ceil(SLICES as usize).max(1)
}

/// The slice drone `id` sends in the second holding `tick`: `(second + id) mod SLICES`, `per_second` ticks a second.
pub fn slice_index(tick: u64, id: NodeId, per_second: u64) -> u32 {
    ((tick / per_second.max(1) + u64::from(id)) % u64::from(SLICES)) as u32
}

fn tick32(tick: u64) -> u32 {
    u32::try_from(tick).unwrap_or(u32::MAX)
}

impl Coverage {
    pub fn new(grid: &CellGrid) -> Self {
        Self {
            seen: vec![0; grid.len()],
        }
    }

    /// The tick `cell` was last observed, 0 if never.
    pub fn seen(&self, cell: u32) -> u64 {
        self.seen.get(cell as usize).map_or(0, |&t| u64::from(t))
    }

    /// A grid holding these last-observed ticks, in cell order: a snapshot's copy (`take_cells`).
    /// Only `CustodyBrain::restore_coverage_cells` calls it, after checking the length.
    pub(crate) fn from_cells(seen: Vec<u32>) -> Self {
        Self { seen }
    }

    /// Move the last-observed ticks out, in cell order, leaving a grid of no cells. For a
    /// snapshot's copy of the state only (`CustodyBrain::take_coverage_cells`): a drone never
    /// runs with an empty grid.
    pub(crate) fn take_cells(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.seen)
    }

    /// Whether the grid has no cells, as `take_cells` leaves it.
    pub(crate) fn has_no_cells(&self) -> bool {
        self.seen.is_empty()
    }

    /// Merge a teammate's gossip: the cells it observed at `tick`.
    pub fn merge(&mut self, tick: u64, cells: &[u32]) {
        let t = tick32(tick);
        for &c in cells {
            if let Some(s) = self.seen.get_mut(c as usize)
                && *s < t
            {
                *s = t;
            }
        }
    }

    /// Slice `index`'s last-observed ticks, in cell order.
    pub fn slice(&self, index: u32) -> Vec<u32> {
        let n = slice_len(self.seen.len());
        let start = (index as usize * n).min(self.seen.len());
        self.seen[start..(start + n).min(self.seen.len())].to_vec()
    }

    /// Merge a teammate's slice by the maximum, cell by cell, as `merge` does: idempotent and order-free. Cells past its
    /// run or the grid are ignored.
    pub fn merge_slice(&mut self, index: u32, seen: &[u32]) {
        let n = slice_len(self.seen.len());
        let start = index as usize * n;
        for (k, &t) in seen.iter().take(n).enumerate() {
            if let Some(s) = self.seen.get_mut(start + k)
                && *s < t
            {
                *s = t;
            }
        }
    }

    /// This drone's own coverage update: test one interleaved subset of the footprint cells
    /// (`update` picks which) for observability from the drone's position, mark those observed
    /// now and write them into `out` for gossip.
    pub fn observe(&mut self, view: &LocalView<'_>, update: u64, out: &mut Vec<u32>) {
        let grid = &view.mission.grid;
        let p = view.search;
        let here = view.nav.pos;
        let stride = u64::from(p.footprint_stride);
        let mut near = Vec::new();
        grid.cells_within(here.horiz(), p.footprint_m, &mut near);
        out.clear();
        let t = tick32(view.tick);
        for cell in near {
            let (c, r) = (cell % grid.cols, cell / grid.cols);
            if !(u64::from(c) + u64::from(r) + update).is_multiple_of(stride) {
                continue;
            }
            let center = grid.center(cell);
            if observable(view.sensor, view.map.terrain, here, center).is_some() {
                self.seen[cell as usize] = t;
                out.push(cell);
            }
        }
    }
}

/// Up to three best of the search `cells` (normally `view.mission.search_cells`, with any
/// operator watch areas added) from `here` at `tick`, best first, as decision-record
/// alternatives. `teammates` are teammates' announced search goals. The current `goal`, if any,
/// is also scored and returned separately so the caller can compare against it.
pub fn best_cells(
    view: &LocalView<'_>,
    cells: &[SearchCell],
    coverage: &Coverage,
    teammates: &[Vec2],
    goal: Option<u32>,
) -> (Vec<Alternative>, Option<Alternative>) {
    let grid = &view.mission.grid;
    let p = view.search;
    let here = view.nav.pos.horiz();
    let mut near = vec![false; grid.len()];
    let mut close = Vec::new();
    for &t in teammates {
        grid.cells_within(t, p.teammate_radius_m, &mut close);
        for &c in &close {
            near[c as usize] = true;
        }
    }
    let mut best: Vec<Alternative> = Vec::with_capacity(4);
    let mut current = None;
    for sc in cells {
        let seen = coverage.seen(sc.cell);
        // A cell nobody has observed is as stale as a cell can be.
        let staleness_s = (seen > 0).then(|| view.tick.saturating_sub(seen) as f64 * view.dt);
        let travel_cost = 1.0 + (grid.center(sc.cell) - here).norm() / p.travel_scale_m;
        let penalty = if near[sc.cell as usize] {
            p.teammate_factor
        } else {
            1.0
        };
        let urgency = staleness_s.map_or(1.0, |s| s / (s + p.staleness_half_s));
        let score = urgency * sc.priority / travel_cost * penalty;
        let alt = Alternative::Search {
            cell: sc.cell,
            priority: sc.priority,
            staleness_s,
            travel_cost,
            penalty,
            score,
        };
        if Some(sc.cell) == goal {
            current = Some(alt);
        }
        // Keep the three best; ties keep the earlier (lower) cell.
        let at = best.partition_point(|b| b.score() >= score);
        if at < 3 {
            best.insert(at, alt);
            best.truncate(3);
        }
    }
    (best, current)
}

/// The cell index of a search alternative.
pub fn cell_of(alt: &Alternative) -> Option<u32> {
    match alt {
        Alternative::Search { cell, .. } => Some(*cell),
        Alternative::Hold { .. } => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sixty_slices_cover_valley_watchs_grid_once_each() {
        let cells = 10_609;
        let n = slice_len(cells);
        assert_eq!(n, 177);
        let mut hit = vec![0u8; cells];
        for k in 0..SLICES as usize {
            for h in &mut hit[(k * n).min(cells)..((k + 1) * n).min(cells)] {
                *h += 1;
            }
        }
        assert!(hit.iter().all(|&h| h == 1));
        assert_eq!(cells - 59 * n, 166, "the last slice is shorter");
    }

    #[test]
    fn drones_1_to_50_cover_every_slice_in_11_seconds_and_not_in_10() {
        let covered = |seconds: u64| {
            (0..seconds)
                .flat_map(|s| (1..=50).map(move |id| slice_index(s * 10, id, 10)))
                .collect::<std::collections::BTreeSet<u32>>()
        };
        assert_eq!(covered(11).len(), 60);
        assert_eq!(covered(10).len(), 59);
    }

    #[test]
    fn a_slice_merges_as_the_cellwise_maximum_in_any_order() {
        let g = CellGrid::covering(1200.0, 1000.0, 100.0);
        let (mut a, mut b) = (Coverage::new(&g), Coverage::new(&g));
        a.merge(30, &[0, 1, 2]);
        b.merge(40, &[1]);
        let (sa, sb) = (a.slice(0), b.slice(0));
        let (mut x, mut y) = (Coverage::new(&g), Coverage::new(&g));
        x.merge_slice(0, &sa);
        x.merge_slice(0, &sb);
        x.merge_slice(0, &sa);
        y.merge_slice(0, &sb);
        y.merge_slice(0, &sa);
        assert_eq!(x, y);
        // The grid is small, so a slice is only a few cells: the test names the cells slice 0 holds.
        let n = slice_len(g.len()) as u32;
        assert!(
            n >= 2 && n < g.len() as u32,
            "anti-vacuity: slice 0 holds cells 0 and 1 but not the whole grid"
        );
        assert_eq!((x.seen(0), x.seen(1)), (30, 40));
        assert_eq!(x.seen(n), 0, "a cell outside slice 0 is not touched by it");
        x.merge_slice(59, &[7; 500]);
        assert_eq!(
            x.seen(g.len() as u32 - 1),
            7,
            "a slice longer than its run is cut at the grid's end"
        );
    }
}
