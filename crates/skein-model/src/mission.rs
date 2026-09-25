//! Mission areas and the search grid (spec §5.5, §6.4). Both are public mission data: every drone
//! and the ground station hold the same copy from the start.

use crate::geom::Vec2;
use serde::{Deserialize, Serialize};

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

    pub fn validate(&self, label: &str) -> Result<(), String> {
        if !(self.priority.is_finite() && self.priority > 0.0) {
            return Err(format!(
                "{label}.priority must be positive, found {}",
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

    /// Every cell whose center lies within `radius` of `p`, in cell order.
    pub fn cells_within(&self, p: Vec2, radius: f64, out: &mut Vec<u32>) {
        out.clear();
        let lo = |x: f64| (((x - radius) / self.cell_m - 0.5).ceil().max(0.0)) as u32;
        let hi = |x: f64, n: u32| {
            let v = ((x + radius) / self.cell_m - 0.5).floor();
            if v < 0.0 {
                None
            } else {
                Some((v as u32).min(n - 1))
            }
        };
        let (Some(c1), Some(r1)) = (hi(p.e, self.cols), hi(p.n, self.rows)) else {
            return;
        };
        let (c0, r0) = (lo(p.e), lo(p.n));
        for r in r0..=r1 {
            for c in c0..=c1 {
                let cell = r * self.cols + c;
                if (self.center(cell) - p).norm() <= radius {
                    out.push(cell);
                }
            }
        }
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
    fn search_cells_follow_the_areas_or_cover_everything() {
        let g = CellGrid::covering(1000.0, 1000.0, 100.0);
        assert_eq!(search_cells(&g, &[]).len(), 100);
        let cells = search_cells(&g, &[square("a", 2.0, 0.0, 300.0)]);
        assert_eq!(cells.len(), 9);
        assert!(cells.iter().all(|c| c.priority == 2.0));
        assert_eq!(cells[0].cell, 0);
    }
}
