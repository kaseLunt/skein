//! Height-map terrain on a regular grid in the local ENU frame.
//!
//! Sample (c, r) sits at east = c·cell, north = r·cell. Row 0 is the southern edge. Queries
//! outside the tile clamp to the nearest edge.

use crate::geom::{Vec2, Vec3};
use serde::{Deserialize, Serialize};

pub const TERRAIN_FORMAT: &str = "skein-terrain-v1";

/// The `tile.json` header that accompanies a little-endian u16 height file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TerrainHeader {
    pub format: String,
    pub name: String,
    pub cols: u32,
    pub rows: u32,
    pub cell_m: f64,
    pub height_scale_m: f64,
    pub height_offset_m: f64,
    /// Height file name, relative to the header file.
    pub heights: String,
    /// Source datasets and projection. Informational; the engine ignores it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provenance: Option<serde_json::Value>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum TerrainError {
    Header(String),
    Dimensions { cols: u32, rows: u32 },
    Cell(f64),
    TooLarge { cols: u32, rows: u32 },
    HeightCount { expected: usize, actual: usize },
    HeightBytes { expected: usize, actual: usize },
    NonFinite,
}

impl std::fmt::Display for TerrainError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Header(m) => write!(f, "terrain header: {m}"),
            Self::Dimensions { cols, rows } => {
                write!(
                    f,
                    "terrain must be at least 2 × 2 samples, found {cols} × {rows}"
                )
            }
            Self::Cell(c) => write!(f, "terrain cell size must be positive, found {c}"),
            Self::TooLarge { cols, rows } => {
                write!(f, "terrain of {cols} × {rows} samples is too large")
            }
            Self::HeightCount { expected, actual } => {
                write!(f, "expected {expected} height samples, found {actual}")
            }
            Self::HeightBytes { expected, actual } => {
                write!(f, "expected {expected} bytes of heights, found {actual}")
            }
            Self::NonFinite => write!(f, "terrain contains a non-finite height"),
        }
    }
}

impl std::error::Error for TerrainError {}

/// Samples in a `cols × rows` grid. Checked, because `usize` is 32 bits on wasm32.
fn sample_count(cols: u32, rows: u32) -> Result<usize, TerrainError> {
    (cols as usize)
        .checked_mul(rows as usize)
        .ok_or(TerrainError::TooLarge { cols, rows })
}

#[derive(Clone, Debug, PartialEq)]
pub struct Terrain {
    name: String,
    cols: u32,
    rows: u32,
    cell: f64,
    heights: Vec<f64>,
}

impl Terrain {
    pub fn from_heights(
        name: &str,
        cols: u32,
        rows: u32,
        cell_m: f64,
        heights: Vec<f64>,
    ) -> Result<Self, TerrainError> {
        if cols < 2 || rows < 2 {
            return Err(TerrainError::Dimensions { cols, rows });
        }
        if !(cell_m.is_finite() && cell_m > 0.0) {
            return Err(TerrainError::Cell(cell_m));
        }
        let expected = sample_count(cols, rows)?;
        if heights.len() != expected {
            return Err(TerrainError::HeightCount {
                expected,
                actual: heights.len(),
            });
        }
        if heights.iter().any(|h| !h.is_finite()) {
            return Err(TerrainError::NonFinite);
        }
        Ok(Self {
            name: name.to_owned(),
            cols,
            rows,
            cell: cell_m,
            heights,
        })
    }

    pub fn from_parts(header_json: &str, height_bytes: &[u8]) -> Result<Self, TerrainError> {
        let h: TerrainHeader =
            serde_json::from_str(header_json).map_err(|e| TerrainError::Header(e.to_string()))?;
        if h.format != TERRAIN_FORMAT {
            return Err(TerrainError::Header(format!(
                "expected format {TERRAIN_FORMAT}, found {}",
                h.format
            )));
        }
        let expected =
            sample_count(h.cols, h.rows)?
                .checked_mul(2)
                .ok_or(TerrainError::TooLarge {
                    cols: h.cols,
                    rows: h.rows,
                })?;
        if height_bytes.len() != expected {
            return Err(TerrainError::HeightBytes {
                expected,
                actual: height_bytes.len(),
            });
        }
        let heights = height_bytes
            .chunks_exact(2)
            .map(|b| {
                h.height_offset_m + f64::from(u16::from_le_bytes([b[0], b[1]])) * h.height_scale_m
            })
            .collect();
        Self::from_heights(&h.name, h.cols, h.rows, h.cell_m, heights)
    }

    pub fn name(&self) -> &str {
        &self.name
    }
    pub fn cols(&self) -> u32 {
        self.cols
    }
    pub fn rows(&self) -> u32 {
        self.rows
    }
    pub fn cell_m(&self) -> f64 {
        self.cell
    }
    pub fn width_m(&self) -> f64 {
        f64::from(self.cols - 1) * self.cell
    }
    pub fn depth_m(&self) -> f64 {
        f64::from(self.rows - 1) * self.cell
    }

    pub fn contains(&self, p: Vec2) -> bool {
        (0.0..=self.width_m()).contains(&p.e) && (0.0..=self.depth_m()).contains(&p.n)
    }

    pub fn clamp(&self, p: Vec2) -> Vec2 {
        Vec2::new(
            p.e.clamp(0.0, self.width_m()),
            p.n.clamp(0.0, self.depth_m()),
        )
    }

    /// Clamp into the tile shrunk by `margin` on every side (collapsing to the center line when
    /// the margin exceeds half the tile).
    pub fn clamp_with_margin(&self, p: Vec2, margin: f64) -> Vec2 {
        let me = margin.min(self.width_m() * 0.5);
        let mn = margin.min(self.depth_m() * 0.5);
        Vec2::new(
            p.e.clamp(me, self.width_m() - me),
            p.n.clamp(mn, self.depth_m() - mn),
        )
    }

    pub fn sample(&self, c: u32, r: u32) -> f64 {
        self.heights[r as usize * self.cols as usize + c as usize]
    }

    /// Bilinear height, clamped to the tile.
    pub fn height_at(&self, p: Vec2) -> f64 {
        let q = self.clamp(p);
        let fx = q.e / self.cell;
        let fy = q.n / self.cell;
        let c0 = (fx.floor() as u32).min(self.cols - 2);
        let r0 = (fy.floor() as u32).min(self.rows - 2);
        let tx = fx - f64::from(c0);
        let ty = fy - f64::from(r0);
        let h00 = self.sample(c0, r0);
        let h10 = self.sample(c0 + 1, r0);
        let h01 = self.sample(c0, r0 + 1);
        let h11 = self.sample(c0 + 1, r0 + 1);
        let south = h00 + (h10 - h00) * tx;
        let north = h01 + (h11 - h01) * tx;
        south + (north - south) * ty
    }

    /// The height of the grid sample nearest `p`, clamped to the tile: the radio profile's terrain
    /// (M2 spec §3.2). On the clamped, non-negative domain, `(x + 0.5) as u32` is `x.round()` with no
    /// software call, which matters in the hottest loop the model has. The one exception is the
    /// double just below 0.5, whose sum rounds to 1: it takes sample 1, not 0, deterministically.
    pub fn nearest_height(&self, p: Vec2) -> f64 {
        let c = ((p.e / self.cell).clamp(0.0, f64::from(self.cols - 1)) + 0.5) as u32;
        let r = ((p.n / self.cell).clamp(0.0, f64::from(self.rows - 1)) + 0.5) as u32;
        self.sample(c, r)
    }

    /// Unit surface normal from central differences.
    pub fn normal_at(&self, p: Vec2) -> Vec3 {
        let d = self.cell;
        let dx = (self.height_at(Vec2::new(p.e + d, p.n))
            - self.height_at(Vec2::new(p.e - d, p.n)))
            / (2.0 * d);
        let dy = (self.height_at(Vec2::new(p.e, p.n + d))
            - self.height_at(Vec2::new(p.e, p.n - d)))
            / (2.0 * d);
        let n = Vec3::new(-dx, -dy, 1.0);
        n * (1.0 / n.norm())
    }

    /// True when no terrain lies on or above the segment between the endpoints, tested every
    /// half cell (endpoints excluded).
    pub fn line_of_sight(&self, from: Vec3, to: Vec3) -> bool {
        let d = to - from;
        let steps = (d.horiz().norm() / (self.cell * 0.5)).ceil().max(1.0) as u32;
        for i in 1..steps {
            let p = from + d * (f64::from(i) / f64::from(steps));
            if p.u <= self.height_at(p.horiz()) {
                return false;
            }
        }
        true
    }

    pub fn height_range(&self) -> (f64, f64) {
        self.heights
            .iter()
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), &h| {
                (lo.min(h), hi.max(h))
            })
    }
}

/// Encode heights as little-endian u16 samples (for tile writers and tests).
pub fn encode_heights(heights: &[f64], offset_m: f64, scale_m: f64) -> Vec<u8> {
    heights
        .iter()
        .flat_map(|h| {
            let q = ((h - offset_m) / scale_m).round().clamp(0.0, 65535.0) as u16;
            q.to_le_bytes()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geom::{Vec2, Vec3};
    use proptest::prelude::*;

    /// h = 100 + 3e + 2n, sampled on the grid. Bilinear interpolation of a plane is exact.
    fn plane() -> Terrain {
        let (cols, rows, cell) = (11u32, 7u32, 10.0);
        let mut h = Vec::new();
        for r in 0..rows {
            for c in 0..cols {
                h.push(100.0 + 3.0 * f64::from(c) * cell + 2.0 * f64::from(r) * cell);
            }
        }
        Terrain::from_heights("plane", cols, rows, cell, h).unwrap()
    }

    fn ridges() -> Terrain {
        let (cols, rows, cell) = (64u32, 64u32, 20.0);
        let mut h = Vec::new();
        for r in 0..rows {
            for c in 0..cols {
                let (e, n) = (f64::from(c) * cell, f64::from(r) * cell);
                h.push(
                    800.0
                        + 50.0 * libm::sin(core::f64::consts::TAU * e / 1270.0)
                        + 30.0 * libm::sin(core::f64::consts::TAU * n / 1905.0),
                );
            }
        }
        Terrain::from_heights("ridges", cols, rows, cell, h).unwrap()
    }

    #[test]
    fn bilinear_is_exact_on_a_plane() {
        let t = plane();
        for (e, n) in [(0.0, 0.0), (12.5, 33.3), (100.0, 60.0), (57.1, 0.2)] {
            let expected = 100.0 + 3.0 * e + 2.0 * n;
            assert!(
                (t.height_at(Vec2::new(e, n)) - expected).abs() < 1e-9,
                "at ({e}, {n})"
            );
        }
    }

    #[test]
    fn queries_outside_the_tile_clamp_to_the_edge() {
        let t = plane();
        assert_eq!(
            t.height_at(Vec2::new(-50.0, 30.0)),
            t.height_at(Vec2::new(0.0, 30.0))
        );
        assert_eq!(
            t.height_at(Vec2::new(500.0, 500.0)),
            t.height_at(Vec2::new(100.0, 60.0))
        );
        assert_eq!(t.clamp(Vec2::new(-1.0, 99.0)), Vec2::new(0.0, 60.0));
        assert!(t.contains(Vec2::new(100.0, 60.0)));
        assert!(!t.contains(Vec2::new(100.1, 60.0)));
    }

    #[test]
    fn clamp_with_margin_keeps_points_inside_a_band() {
        let t = plane(); // 100 × 60 m
        assert_eq!(
            t.clamp_with_margin(Vec2::new(-5.0, 70.0), 10.0),
            Vec2::new(10.0, 50.0)
        );
        // A margin wider than half the tile collapses to the center line.
        assert_eq!(
            t.clamp_with_margin(Vec2::new(0.0, 0.0), 500.0),
            Vec2::new(50.0, 30.0)
        );
    }

    #[test]
    fn normal_of_a_plane() {
        let n = plane().normal_at(Vec2::new(50.0, 30.0));
        let k = 14.0f64.sqrt();
        assert!((n.e + 3.0 / k).abs() < 1e-9);
        assert!((n.n + 2.0 / k).abs() < 1e-9);
        assert!((n.u - 1.0 / k).abs() < 1e-9);
    }

    #[test]
    fn rejects_bad_dimensions_and_sizes() {
        assert_eq!(
            Terrain::from_heights("x", 1, 5, 10.0, vec![0.0; 5]),
            Err(TerrainError::Dimensions { cols: 1, rows: 5 })
        );
        assert_eq!(
            Terrain::from_heights("x", 2, 2, 10.0, vec![0.0; 3]),
            Err(TerrainError::HeightCount {
                expected: 4,
                actual: 3
            })
        );
        assert_eq!(
            Terrain::from_heights("x", 2, 2, 0.0, vec![0.0; 4]),
            Err(TerrainError::Cell(0.0))
        );
        let header = r#"{"format":"skein-terrain-v1","name":"t","cols":2,"rows":2,"cell_m":10,
            "height_scale_m":0.1,"height_offset_m":0,"heights":"height.u16"}"#;
        assert_eq!(
            Terrain::from_parts(header, &[0, 0, 0]),
            Err(TerrainError::HeightBytes {
                expected: 8,
                actual: 3
            })
        );
        let wrong = header.replace("skein-terrain-v1", "other");
        assert!(matches!(
            Terrain::from_parts(&wrong, &[0; 8]),
            Err(TerrainError::Header(_))
        ));
        assert!(matches!(
            Terrain::from_parts("{", &[0; 8]),
            Err(TerrainError::Header(_))
        ));
    }

    #[test]
    fn rejects_a_header_whose_size_overflows() {
        let header = r#"{"format":"skein-terrain-v1","name":"t","cols":4294967295,"rows":4294967295,
            "cell_m":10,"height_scale_m":0.1,"height_offset_m":0,"heights":"height.u16"}"#;
        let err = Terrain::from_parts(header, &[0; 8]).unwrap_err();
        assert!(
            err.to_string()
                .contains("4294967295 × 4294967295 samples is too large"),
            "{err}"
        );
    }

    #[test]
    fn from_parts_decodes_quantized_heights() {
        let header = r#"{"format":"skein-terrain-v1","name":"t","cols":2,"rows":2,"cell_m":10,
            "height_scale_m":0.1,"height_offset_m":500,"heights":"height.u16"}"#;
        let heights = [500.0, 510.5, 520.0, 530.2];
        let t = Terrain::from_parts(header, &encode_heights(&heights, 500.0, 0.1)).unwrap();
        for (i, h) in heights.iter().enumerate() {
            let (c, r) = ((i % 2) as u32, (i / 2) as u32);
            assert!((t.sample(c, r) - h).abs() < 0.051);
        }
        assert_eq!(t.name(), "t");
    }

    #[test]
    fn line_of_sight_over_flat_ground_and_through_a_wall() {
        let flat = Terrain::from_heights("flat", 21, 21, 10.0, vec![0.0; 441]).unwrap();
        assert!(flat.line_of_sight(Vec3::new(0.0, 0.0, 10.0), Vec3::new(200.0, 0.0, 10.0)));
        let mut h = vec![0.0; 441];
        for r in 0..21 {
            for c in 5..=6 {
                h[r * 21 + c] = 100.0;
            }
        }
        let wall = Terrain::from_heights("wall", 21, 21, 10.0, h).unwrap();
        assert!(!wall.line_of_sight(Vec3::new(0.0, 100.0, 10.0), Vec3::new(200.0, 100.0, 10.0)));
        assert!(wall.line_of_sight(Vec3::new(0.0, 100.0, 150.0), Vec3::new(200.0, 100.0, 150.0)));
    }

    #[test]
    fn nearest_height_takes_the_closest_sample_and_clamps() {
        let t = Terrain::from_heights(
            "3x3",
            3,
            3,
            10.0,
            vec![0.0, 1.0, 2.0, 10.0, 11.0, 12.0, 20.0, 21.0, 22.0],
        )
        .unwrap();
        assert_eq!(t.nearest_height(Vec2::new(14.0, 6.0)), 11.0);
        assert_eq!(
            t.nearest_height(Vec2::new(15.0, 25.0)),
            22.0,
            "a half rounds up, as f64::round does here"
        );
        assert_eq!(t.nearest_height(Vec2::new(-5.0, -5.0)), 0.0);
        assert_eq!(
            t.nearest_height(Vec2::new(24.0, 6.0)),
            12.0,
            "east picks the column, north the row"
        );
    }

    proptest! {
        #[test]
        fn line_of_sight_matches_dense_sampling(
            ae in 0.0f64..1260.0, an in 0.0f64..1260.0, du in 1.0f64..300.0,
            be in 0.0f64..1260.0, bn in 0.0f64..1260.0, dv in 1.0f64..300.0,
        ) {
            let t = ridges();
            let a = Vec3::new(ae, an, t.height_at(Vec2::new(ae, an)) + du);
            let b = Vec3::new(be, bn, t.height_at(Vec2::new(be, bn)) + dv);
            let mut min_clearance = f64::INFINITY;
            for i in 1..2000 {
                let p = a + (b - a) * (f64::from(i) / 2000.0);
                min_clearance = min_clearance.min(p.u - t.height_at(p.horiz()));
            }
            // Skip grazing rays, where coarse and dense sampling may legitimately differ.
            prop_assume!(min_clearance.abs() > 5.0);
            prop_assert_eq!(t.line_of_sight(a, b), min_clearance > 0.0);
        }
    }
}
