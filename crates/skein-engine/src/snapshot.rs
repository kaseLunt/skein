//! How a snapshot stores the drones' coverage grids (spec §6.4). Teammates merge each other's
//! coverage gossip, so their grids are nearly equal. A snapshot keeps the first custody drone's
//! grid whole and each later one as the cells that differ from the grid before it. Only the
//! snapshot's bytes change: the digest hashes the state as it is (`Sim::digest`).

use serde::{Deserialize, Serialize};

/// One drone's coverage grid in a snapshot: the last tick each cell was observed.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Grid {
    /// Every cell, in cell order.
    Whole(Vec<u32>),
    /// The cells that differ from the previous grid, in cell order, each as (cells since the
    /// previous listed cell, or since cell 0 for the first; tick).
    Patch(Vec<(u32, u32)>),
}

/// A patch is kept only while it lists at most one cell in this many, so it is never larger than
/// the grid whole: a listed cell takes at most 10 bytes (two `u32` varints), a whole grid at least
/// 1 byte a cell plus its length.
pub const PATCH_DENSITY: usize = 10;

/// Encode `grids` in order: the first whole, each later one as a patch against the one before it,
/// or whole when the lengths differ or a patch would list more than one cell in `PATCH_DENSITY`.
pub fn encode(grids: &[Vec<u32>]) -> Vec<Grid> {
    let mut out = Vec::with_capacity(grids.len());
    let mut prev: Option<&Vec<u32>> = None;
    for g in grids {
        out.push(match prev {
            Some(p) if p.len() == g.len() => patch(p, g),
            _ => Grid::Whole(g.clone()),
        });
        prev = Some(g);
    }
    out
}

fn patch(prev: &[u32], g: &[u32]) -> Grid {
    let mut cells = Vec::new();
    let mut last = 0;
    for (i, (&a, &b)) in prev.iter().zip(g).enumerate() {
        if a == b {
            continue;
        }
        if (cells.len() + 1) * PATCH_DENSITY > g.len() {
            return Grid::Whole(g.to_vec());
        }
        let i = i as u32;
        cells.push((i - last, b));
        last = i;
    }
    Grid::Patch(cells)
}

/// Decode `grids`, each of which must hold `cells` cells.
pub fn decode(grids: Vec<Grid>, cells: usize) -> Result<Vec<Vec<u32>>, String> {
    let mut out: Vec<Vec<u32>> = Vec::with_capacity(grids.len());
    for (k, g) in grids.into_iter().enumerate() {
        let grid = match g {
            Grid::Whole(v) => v,
            Grid::Patch(p) => {
                let mut v = out
                    .last()
                    .cloned()
                    .ok_or_else(|| format!("grid {k} is a patch with no grid before it"))?;
                let mut at = 0usize;
                for (gap, tick) in p {
                    at = at.saturating_add(gap as usize);
                    *v.get_mut(at)
                        .ok_or_else(|| format!("grid {k} patches cell {at} of {cells}"))? = tick;
                }
                v
            }
        };
        if grid.len() != cells {
            return Err(format!("grid {k} has {} cells, not {cells}", grid.len()));
        }
        out.push(grid);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn a_patch_lists_only_the_cells_that_differ() {
        let a: Vec<u32> = (0..100).collect();
        let mut b = a.clone();
        b[3] = 900;
        b[40] = 901;
        let grids = encode(&[a.clone(), b.clone(), b.clone()]);
        assert_eq!(
            grids,
            vec![
                Grid::Whole(a.clone()),
                Grid::Patch(vec![(3, 900), (37, 901)]),
                Grid::Patch(Vec::new()),
            ]
        );
        assert_eq!(decode(grids, 100).unwrap(), vec![a, b.clone(), b]);
    }

    #[test]
    fn a_grid_that_differs_in_more_than_one_cell_in_ten_is_kept_whole() {
        let a = vec![0u32; 20];
        let two: Vec<u32> = (0..20).map(|i| u32::from(i < 2)).collect();
        let three: Vec<u32> = (0..20).map(|i| u32::from(i < 3)).collect();
        assert_eq!(
            encode(&[a.clone(), two])[1],
            Grid::Patch(vec![(0, 1), (1, 1)])
        );
        assert_eq!(encode(&[a, three.clone()])[1], Grid::Whole(three));
    }

    #[test]
    fn a_patch_outside_the_grid_or_before_any_grid_is_refused() {
        let err = decode(vec![Grid::Whole(vec![0; 4]), Grid::Patch(vec![(4, 1)])], 4);
        assert_eq!(err.unwrap_err(), "grid 1 patches cell 4 of 4");
        let err = decode(vec![Grid::Patch(Vec::new())], 4);
        assert_eq!(err.unwrap_err(), "grid 0 is a patch with no grid before it");
        let err = decode(vec![Grid::Whole(vec![0; 3])], 4);
        assert_eq!(err.unwrap_err(), "grid 0 has 3 cells, not 4");
    }

    proptest! {
        #[test]
        fn any_grids_decode_to_themselves_and_no_patch_is_larger_than_its_grid_whole(
            base in prop::collection::vec(any::<u32>(), 1..300),
            edits in prop::collection::vec(
                prop::collection::vec((0usize..300, any::<u32>()), 0..60),
                1..6,
            ),
        ) {
            let mut grids = vec![base.clone()];
            for e in &edits {
                let mut g = grids.last().unwrap().clone();
                for &(i, t) in e {
                    let n = g.len();
                    g[i % n] = t;
                }
                grids.push(g);
            }
            let codes = encode(&grids);
            for (code, g) in codes.iter().zip(&grids) {
                let coded = postcard::to_allocvec(code).unwrap().len();
                let whole = postcard::to_allocvec(&Grid::Whole(g.clone())).unwrap().len();
                prop_assert!(coded <= whole, "{} > {}", coded, whole);
            }
            prop_assert_eq!(decode(codes, base.len()).unwrap(), grids);
        }
    }
}
