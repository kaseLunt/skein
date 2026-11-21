//! Mission areas and the search grid (spec §5.5, §6.4). Both are public mission data: every drone
//! and the ground station hold the same copy from the start.

use crate::geom::Vec2;
use crate::msg::TrackId;
use serde::{Deserialize, Serialize};

/// The highest priority an area may carry. Priorities are relative weights: the committed
/// scenarios use 0.5 outside every area, 1 and 2 inside, and 2 as the high-priority threshold, and
/// the draw tool offers 1 and 2. A custodian's bid scale is `priority * (1 + continuity)` with
/// `continuity <= 1`, so this bound keeps it at most 200, where a priority near `f64::MAX` would
/// overflow it to infinity (no one could outbid that custodian, and its record would serialise
/// the score as JSON null). It leaves fifty times the highest committed priority, and an area
/// already outweighs every visibility and travel factor, each at most 1, well below it.
pub const MAX_PRIORITY: f64 = 100.0;

/// A polygonal area the operator wants watched, with its priority (spec §5.5).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MissionArea {
    pub name: String,
    /// Relative importance; 1 is ordinary.
    pub priority: f64,
    /// Vertices in order (either winding); the last connects back to the first.
    pub polygon: Vec<Vec2>,
}

impl MissionArea {
    /// Whether `p` lies inside the polygon (even–odd rule; a point exactly on an edge may fall
    /// either way).
    pub fn contains(&self, p: Vec2) -> bool {
        let v = &self.polygon;
        let mut inside = false;
        let mut j = v.len().wrapping_sub(1);
        for i in 0..v.len() {
            let (a, b) = (v[i], v[j]);
            if (a.n > p.n) != (b.n > p.n) {
                let e = a.e + (p.n - a.n) * (b.e - a.e) / (b.n - a.n);
                if p.e < e {
                    inside = !inside;
                }
            }
            j = i;
        }
        inside
    }

    /// The south-west and north-east corners of the polygon's bounding box.
    pub fn bounds(&self) -> (Vec2, Vec2) {
        let mut lo = Vec2::new(f64::INFINITY, f64::INFINITY);
        let mut hi = Vec2::new(f64::NEG_INFINITY, f64::NEG_INFINITY);
        for p in &self.polygon {
            lo = Vec2::new(lo.e.min(p.e), lo.n.min(p.n));
            hi = Vec2::new(hi.e.max(p.e), hi.n.max(p.n));
        }
        (lo, hi)
    }

    pub fn validate(&self, label: &str) -> Result<(), String> {
        if !(self.priority > 0.0 && self.priority <= MAX_PRIORITY) {
            return Err(format!(
                "{label}.priority must be in (0, {MAX_PRIORITY}], found {}",
                self.priority
            ));
        }
        if self.polygon.len() < 3 {
            return Err(format!(
                "{label}.polygon needs at least 3 vertices, found {}",
                self.polygon.len()
            ));
        }
        if self
            .polygon
            .iter()
            .any(|p| !(p.e.is_finite() && p.n.is_finite()))
        {
            return Err(format!("{label}.polygon has a non-finite vertex"));
        }
        Ok(())
    }
}

/// The highest priority among the areas containing `p`, or `None` outside all of them.
pub fn area_priority(areas: &[MissionArea], p: Vec2) -> Option<f64> {
    areas
        .iter()
        .filter(|a| a.contains(p))
        .map(|a| a.priority)
        .reduce(f64::max)
}

/// A square grid over the terrain tile, numbered row by row from the south-west corner.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct CellGrid {
    pub cell_m: f64,
    pub cols: u32,
    pub rows: u32,
}

impl CellGrid {
    /// The grid of `cell_m` cells covering a `width_m × depth_m` tile.
    pub fn covering(width_m: f64, depth_m: f64, cell_m: f64) -> Self {
        let count = |len: f64| ((len / cell_m).ceil() as u32).max(1);
        Self {
            cell_m,
            cols: count(width_m),
            rows: count(depth_m),
        }
    }

    pub fn len(&self) -> usize {
        self.cols as usize * self.rows as usize
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// The cell containing `p`, or `None` outside the grid.
    pub fn cell_at(&self, p: Vec2) -> Option<u32> {
        if !(p.e >= 0.0 && p.n >= 0.0) {
            return None;
        }
        let c = (p.e / self.cell_m) as u32;
        let r = (p.n / self.cell_m) as u32;
        (c < self.cols && r < self.rows).then_some(r * self.cols + c)
    }

    pub fn center(&self, cell: u32) -> Vec2 {
        let (c, r) = (cell % self.cols, cell / self.cols);
        Vec2::new(
            (f64::from(c) + 0.5) * self.cell_m,
            (f64::from(r) + 0.5) * self.cell_m,
        )
    }

    /// Every cell whose center lies inside the box from `lo` to `hi` (corners included), in cell
    /// order.
    pub fn cells_in_box(&self, lo: Vec2, hi: Vec2, out: &mut Vec<u32>) {
        out.clear();
        let (Some((c0, c1)), Some((r0, r1))) = (
            self.axis_range(lo.e, hi.e, self.cols),
            self.axis_range(lo.n, hi.n, self.rows),
        ) else {
            return;
        };
        for r in r0..=r1 {
            for c in c0..=c1 {
                out.push(r * self.cols + c);
            }
        }
    }

    /// Every cell whose center lies within `radius` of `p`, in cell order.
    pub fn cells_within(&self, p: Vec2, radius: f64, out: &mut Vec<u32>) {
        out.clear();
        let (Some((c0, c1)), Some((r0, r1))) = (
            self.axis_range(p.e - radius, p.e + radius, self.cols),
            self.axis_range(p.n - radius, p.n + radius, self.rows),
        ) else {
            return;
        };
        for r in r0..=r1 {
            for c in c0..=c1 {
                let cell = r * self.cols + c;
                if (self.center(cell) - p).norm() <= radius {
                    out.push(cell);
                }
            }
        }
    }

    /// The first and last index, along an axis of `n` cells, of the cells whose centers lie from
    /// `lo` to `hi` (the range is empty when `lo` lies past the last center), or `None` when `hi`
    /// lies before the first center.
    fn axis_range(&self, lo: f64, hi: f64, n: u32) -> Option<(u32, u32)> {
        let last = (hi / self.cell_m - 0.5).floor();
        (last >= 0.0).then(|| {
            let first = ((lo / self.cell_m - 0.5).ceil().max(0.0)) as u32;
            (first, (last as u32).min(n - 1))
        })
    }
}

/// A cell a searching drone may choose, with the priority of the areas containing its center.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct SearchCell {
    pub cell: u32,
    pub priority: f64,
}

/// The cells worth searching: every cell whose center lies in a mission area, with that area's
/// priority. Without mission areas the whole grid is searched at priority 1.
pub fn search_cells(grid: &CellGrid, areas: &[MissionArea]) -> Vec<SearchCell> {
    (0..grid.len() as u32)
        .filter_map(|cell| {
            let priority = if areas.is_empty() {
                Some(1.0)
            } else {
                area_priority(areas, grid.center(cell))
            };
            priority.map(|priority| SearchCell { cell, priority })
        })
        .collect()
}

/// The operator's intent as the ground station relays it (spec §7.5): watch areas added on top of
/// the scenario's mission areas, and tracks set to high priority. An operator change, or high
/// priority ending with a dropped track, raises `version`; a rename refreshes it (D21). A node
/// keeps the highest version it has received.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MissionIntent {
    pub version: u32,
    /// Priority watch areas the operator drew, in the order drawn.
    pub areas: Vec<MissionArea>,
    /// Tracks the operator set to high priority, in identity order.
    pub high: Vec<TrackId>,
    /// The tick of the station's latest copy under this version (M2 spec §4.2, D21). A rename moves it and never the
    /// version; a receiver takes a same-version copy whose refresh tick is newer.
    pub refresh_tick: u64,
}

impl MissionIntent {
    /// The highest priority at `p` among the scenario's `areas` and the operator's, or `None`
    /// outside all of them.
    pub fn priority(&self, areas: &[MissionArea], p: Vec2) -> Option<f64> {
        [area_priority(areas, p), area_priority(&self.areas, p)]
            .into_iter()
            .flatten()
            .reduce(f64::max)
    }

    pub fn is_high(&self, id: TrackId) -> bool {
        self.high.binary_search(&id).is_ok()
    }

    /// Set or clear high priority for `id`, keeping `high` in identity order.
    pub fn set_high(&mut self, id: TrackId, high: bool) {
        match (self.high.binary_search(&id), high) {
            (Err(at), true) => self.high.insert(at, id),
            (Ok(at), false) => {
                self.high.remove(at);
            }
            _ => {}
        }
    }

    /// The search cells with the operator's areas added to `base`, the scenario's search cells
    /// over `grid`: a cell's priority is the highest of its scenario priority and those of the
    /// operator areas containing its center. With scenario areas this equals `search_cells` over
    /// both sets of areas; without them the whole grid stays searchable.
    pub fn search_cells(&self, grid: &CellGrid, base: &[SearchCell]) -> Vec<SearchCell> {
        if self.areas.is_empty() {
            return base.to_vec();
        }
        let mut priority = vec![0.0f64; grid.len()];
        for c in base {
            priority[c.cell as usize] = c.priority;
        }
        let mut cells = Vec::new();
        for a in &self.areas {
            let (lo, hi) = a.bounds();
            grid.cells_in_box(lo, hi, &mut cells);
            for &cell in &cells {
                if a.contains(grid.center(cell)) {
                    let p = &mut priority[cell as usize];
                    *p = p.max(a.priority);
                }
            }
        }
        priority
            .iter()
            .enumerate()
            .filter(|(_, p)| **p > 0.0)
            .map(|(cell, &priority)| SearchCell {
                cell: cell as u32,
                priority,
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(name: &str, priority: f64, lo: f64, hi: f64) -> MissionArea {
        MissionArea {
            name: name.into(),
            priority,
            polygon: vec![
                Vec2::new(lo, lo),
                Vec2::new(hi, lo),
                Vec2::new(hi, hi),
                Vec2::new(lo, hi),
            ],
        }
    }

    #[test]
    fn polygons_contain_their_inside_only() {
        // An L shape: the notch at the north-east is outside.
        let l = MissionArea {
            name: "L".into(),
            priority: 1.0,
            polygon: vec![
                Vec2::new(0.0, 0.0),
                Vec2::new(200.0, 0.0),
                Vec2::new(200.0, 100.0),
                Vec2::new(100.0, 100.0),
                Vec2::new(100.0, 200.0),
                Vec2::new(0.0, 200.0),
            ],
        };
        assert!(l.contains(Vec2::new(50.0, 50.0)));
        assert!(l.contains(Vec2::new(150.0, 50.0)));
        assert!(l.contains(Vec2::new(50.0, 150.0)));
        assert!(!l.contains(Vec2::new(150.0, 150.0)));
        assert!(!l.contains(Vec2::new(-1.0, 50.0)));
        assert!(!l.contains(Vec2::new(50.0, 201.0)));
    }

    #[test]
    fn the_highest_containing_priority_wins() {
        let areas = [
            square("wide", 1.0, 0.0, 1000.0),
            square("hot", 3.0, 400.0, 600.0),
        ];
        assert_eq!(area_priority(&areas, Vec2::new(100.0, 100.0)), Some(1.0));
        assert_eq!(area_priority(&areas, Vec2::new(500.0, 500.0)), Some(3.0));
        assert_eq!(area_priority(&areas, Vec2::new(1500.0, 500.0)), None);
    }

    #[test]
    fn areas_validate_with_the_field_name() {
        let mut a = square("a", 1.0, 0.0, 10.0);
        assert!(a.validate("areas[0]").is_ok());
        a.priority = 0.0;
        assert!(
            a.validate("areas[0]")
                .unwrap_err()
                .contains("areas[0].priority")
        );
        let mut b = square("b", 1.0, 0.0, 10.0);
        b.polygon.truncate(2);
        assert!(
            b.validate("areas[1]")
                .unwrap_err()
                .contains("areas[1].polygon")
        );
        let mut c = square("c", 1.0, 0.0, 10.0);
        c.polygon[0].e = f64::NAN;
        assert!(
            c.validate("areas[2]")
                .unwrap_err()
                .contains("areas[2].polygon")
        );
    }

    #[test]
    fn area_priorities_are_bounded_above() {
        let mut a = square("a", MAX_PRIORITY, 0.0, 10.0);
        assert!(a.validate("areas[0]").is_ok());
        // 1.79e308 is finite and JSON can carry it, but a custodian's bid scale
        // `priority * (1 + continuity)` overflows to infinity.
        for priority in [MAX_PRIORITY + 0.5, 1.79e308, f64::INFINITY, f64::NAN] {
            a.priority = priority;
            assert_eq!(
                a.validate("areas[0]").unwrap_err(),
                format!("areas[0].priority must be in (0, 100], found {priority}")
            );
        }
    }

    #[test]
    fn the_grid_maps_points_to_cells_and_back() {
        let g = CellGrid::covering(1030.0, 500.0, 100.0);
        assert_eq!((g.cols, g.rows, g.len()), (11, 5, 55));
        assert_eq!(g.cell_at(Vec2::new(0.0, 0.0)), Some(0));
        assert_eq!(g.cell_at(Vec2::new(1029.0, 499.0)), Some(54));
        assert_eq!(g.cell_at(Vec2::new(250.0, 150.0)), Some(13));
        assert_eq!(g.center(13), Vec2::new(250.0, 150.0));
        assert_eq!(g.cell_at(Vec2::new(-0.1, 10.0)), None);
        assert_eq!(g.cell_at(Vec2::new(10.0, 500.0)), None);
    }

    #[test]
    fn cells_within_a_radius_are_those_whose_centers_are_inside() {
        let g = CellGrid::covering(1000.0, 1000.0, 100.0);
        let mut out = Vec::new();
        g.cells_within(Vec2::new(500.0, 500.0), 100.0, &mut out);
        // Centers at (450|550, 450|550) are 70.7 m away; the next ring is 158 m away.
        assert_eq!(out, vec![44, 45, 54, 55]);
        let brute: Vec<u32> = (0..100)
            .filter(|&c| (g.center(c) - Vec2::new(130.0, 870.0)).norm() <= 260.0)
            .collect();
        g.cells_within(Vec2::new(130.0, 870.0), 260.0, &mut out);
        assert_eq!(out, brute);
        g.cells_within(Vec2::new(-900.0, 500.0), 100.0, &mut out);
        assert!(out.is_empty());
    }

    #[test]
    fn cells_in_a_box_are_those_whose_centers_are_inside() {
        let g = CellGrid::covering(1000.0, 1000.0, 100.0);
        let mut out = Vec::new();
        g.cells_in_box(Vec2::new(120.0, 250.0), Vec2::new(350.0, 350.0), &mut out);
        // Centers at e = 150, 250, 350 and n = 250, 350.
        assert_eq!(out, vec![21, 22, 23, 31, 32, 33]);
        let brute: Vec<u32> = (0..100)
            .filter(|&c| {
                let p = g.center(c);
                (-40.0..=610.0).contains(&p.e) && (480.0..=2000.0).contains(&p.n)
            })
            .collect();
        g.cells_in_box(Vec2::new(-40.0, 480.0), Vec2::new(610.0, 2000.0), &mut out);
        assert_eq!(out, brute);
        g.cells_in_box(Vec2::new(-500.0, 0.0), Vec2::new(-10.0, 900.0), &mut out);
        assert!(out.is_empty());
    }

    #[test]
    fn operator_areas_add_to_the_scenarios_search_cells() {
        let g = CellGrid::covering(1000.0, 1000.0, 100.0);
        let scenario = [square("a", 1.0, 0.0, 300.0), square("b", 2.0, 600.0, 900.0)];
        let intent = MissionIntent {
            version: 1,
            areas: vec![
                square("overlaps a", 3.0, 200.0, 500.0),
                square("inside b", 1.5, 650.0, 750.0),
            ],
            high: Vec::new(),
            refresh_tick: 1,
        };
        // Adding the operator's areas equals rebuilding the cells from both sets.
        let both: Vec<MissionArea> = scenario.iter().chain(&intent.areas).cloned().collect();
        let base = search_cells(&g, &scenario);
        assert_eq!(intent.search_cells(&g, &base), search_cells(&g, &both));
        // A lower-priority operator area never lowers a scenario cell.
        let inside_b = g.cell_at(Vec2::new(700.0, 700.0)).unwrap();
        let cells = intent.search_cells(&g, &base);
        let at = |cell| cells.iter().find(|c| c.cell == cell).map(|c| c.priority);
        assert_eq!(at(inside_b), Some(2.0));
        assert_eq!(
            intent.priority(&scenario, Vec2::new(250.0, 250.0)),
            Some(3.0)
        );
        assert_eq!(intent.priority(&scenario, Vec2::new(950.0, 50.0)), None);
        // Without scenario areas the whole grid stays searchable at priority 1.
        let open = intent.search_cells(&g, &search_cells(&g, &[]));
        assert_eq!(open.len(), 100);
        assert_eq!(at_cell(&open, 44), 3.0);
        assert_eq!(at_cell(&open, 0), 1.0);
    }

    fn at_cell(cells: &[SearchCell], cell: u32) -> f64 {
        cells.iter().find(|c| c.cell == cell).unwrap().priority
    }

    #[test]
    fn high_priority_tracks_stay_in_identity_order() {
        let id = |origin, seq| TrackId { origin, seq };
        let mut intent = MissionIntent::default();
        intent.set_high(id(4, 1), true);
        intent.set_high(id(2, 9), true);
        intent.set_high(id(2, 9), true);
        assert_eq!(intent.high, vec![id(2, 9), id(4, 1)]);
        assert!(intent.is_high(id(4, 1)) && !intent.is_high(id(4, 2)));
        intent.set_high(id(2, 9), false);
        intent.set_high(id(7, 0), false);
        assert_eq!(intent.high, vec![id(4, 1)]);
    }

    #[test]
    fn search_cells_follow_the_areas_or_cover_everything() {
        let g = CellGrid::covering(1000.0, 1000.0, 100.0);
        assert_eq!(search_cells(&g, &[]).len(), 100);
        let cells = search_cells(&g, &[square("a", 2.0, 0.0, 300.0)]);
        assert_eq!(cells.len(), 9);
        assert!(cells.iter().all(|c| c.priority == 2.0));
        assert_eq!(cells[0].cell, 0);
    }
}
