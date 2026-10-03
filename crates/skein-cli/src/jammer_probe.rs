//! Deterministic scenario-design probe (M2 §3.5), using the engine's approved radio functions.

use crate::CliError;
use serde::Serialize;
use skein_engine::ScenarioBundle;
use skein_engine::interference::{InterferenceSource, ni_at};
use skein_engine::links::next_up;
use skein_model::geom::Vec3;
use skein_model::mission::CellGrid;
use skein_model::radio::link_loss_db;

#[derive(Debug, Serialize)]
pub struct JammerProbe {
    pub scenario: String,
    pub grid: CellGrid,
    /// Only grid centres on the terrain tile, in cell-id order. Per-cell arrays use this order.
    pub sample_cells: Vec<u32>,
    pub cases: Vec<JammerProbeCase>,
}

#[derive(Debug, Serialize)]
pub struct JammerProbeCase {
    pub candidate: String,
    pub source: InterferenceSource,
    pub receiver_agl_m: f64,
    /// World antenna coordinates, in the report's sample_cells order.
    pub receiver_positions: Vec<Vec3>,
    pub raised_cells: Vec<u32>,
    pub raised_share: f64,
    pub median_ni_dbm: f64,
    /// Longest two-way link between sampled drone antennas, both directions starting down.
    /// Distance is the 3D antenna separation; zero means no sampled peer closes a link.
    pub longest_closable_link_m: Vec<f64>,
    pub longest_below_1km_share: f64,
    pub longest_below_2km_share: f64,
}

/// Probe each scenario source independently at the requested powers, ignoring its on/off windows,
/// plus a high-ground comparison with the first source's height/gain/bandwidth. The comparison site
/// is the highest 500 m cell centre on the tile, ties to the lower cell id. This is a fixed sampling
/// diagnostic, not an optimiser or an agent input. It constructs no Sim and changes no state.
pub fn probe_jammers(bundle: &ScenarioBundle, powers_w: &[f64]) -> Result<JammerProbe, CliError> {
    let sc = &bundle.scenario;
    if sc.channel.is_ideal() || sc.jammers.is_empty() {
        return Err(CliError(
            "probe-jammers needs a radio scenario with at least one scripted source candidate"
                .into(),
        ));
    }
    if powers_w.is_empty()
        || powers_w
            .iter()
            .any(|p| !p.is_finite() || *p <= 0.0 || *p > 100.0)
    {
        return Err(CliError("probe powers must be in (0, 100] W".into()));
    }
    let (terrain, radio) = (&bundle.terrain, &sc.radio);
    let grid = CellGrid::covering(terrain.width_m(), terrain.depth_m(), 500.0);
    let sample_cells: Vec<_> = (0..grid.len() as u32)
        .filter(|&cell| terrain.contains(grid.center(cell)))
        .collect();
    let Some(&first_cell) = sample_cells.first() else {
        return Err(CliError(
            "terrain contains no 500 m probe cell centres".into(),
        ));
    };
    let mut highest = first_cell;
    for &cell in &sample_cells {
        if terrain.height_at(grid.center(cell)) > terrain.height_at(grid.center(highest)) {
            highest = cell;
        }
    }
    let mut candidates: Vec<_> = sc
        .jammers
        .iter()
        .enumerate()
        .map(|(i, spec)| (format!("scenario-source-{}", i + 1), spec.clone()))
        .collect();
    let mut high_ground = sc.jammers[0].clone();
    high_ground.site = grid.center(highest);
    candidates.push(("highest-grid-cell".into(), high_ground));
    let mut cases = Vec::new();
    for receiver_agl_m in [250.0, 400.0] {
        let positions: Vec<Vec3> = sample_cells
            .iter()
            .map(|&cell| {
                let point = grid.center(cell);
                point.with_up(terrain.height_at(point) + receiver_agl_m)
            })
            .collect();
        // Geometry is shared by all candidate sites and powers at this altitude.
        let pairs: Vec<_> = positions
            .iter()
            .enumerate()
            .flat_map(|(i, &a)| {
                positions[i + 1..]
                    .iter()
                    .enumerate()
                    .map(move |(offset, &b)| {
                        (
                            i,
                            i + 1 + offset,
                            link_loss_db(terrain, a, b, radio),
                            (b - a).norm(),
                        )
                    })
            })
            .collect();
        for (candidate, spec) in &candidates {
            spec.validate(terrain).map_err(CliError)?;
            for &power_w in powers_w {
                let mut source = spec.source(terrain);
                source.power_w = power_w;
                let noise: Vec<_> = positions
                    .iter()
                    .map(|&at| {
                        ni_at(
                            radio,
                            std::slice::from_ref(&source),
                            at,
                            radio.drone_gain_dbi,
                            &|a, b| link_loss_db(terrain, a, b, radio),
                        )
                    })
                    .collect();
                let mut longest = vec![0.0_f64; positions.len()];
                for &(i, j, loss, distance) in &pairs {
                    // IDs 1 and 2 select the drone radio at both ends; sources remain engine types.
                    if next_up(false, radio.sinr_with_ni_db(1, 2, loss, noise[j]), radio)
                        && next_up(false, radio.sinr_with_ni_db(2, 1, loss, noise[i]), radio)
                    {
                        longest[i] = longest[i].max(distance);
                        longest[j] = longest[j].max(distance);
                    }
                }
                let raised_cells: Vec<_> = sample_cells
                    .iter()
                    .zip(&noise)
                    .filter_map(|(&cell, &ni)| (ni - radio.noise_floor_dbm >= 6.0).then_some(cell))
                    .collect();
                let mut ordered = noise;
                ordered.sort_by(f64::total_cmp);
                let middle = ordered.len() / 2;
                let median_ni_dbm = if ordered.len().is_multiple_of(2) {
                    ordered[middle - 1] * 0.5 + ordered[middle] * 0.5
                } else {
                    ordered[middle]
                };
                let share = |count: usize| count as f64 / positions.len() as f64;
                cases.push(JammerProbeCase {
                    candidate: candidate.clone(),
                    source,
                    receiver_agl_m,
                    receiver_positions: positions.clone(),
                    raised_share: share(raised_cells.len()),
                    raised_cells,
                    median_ni_dbm,
                    longest_below_1km_share: share(longest.iter().filter(|&&d| d < 1000.0).count()),
                    longest_below_2km_share: share(longest.iter().filter(|&&d| d < 2000.0).count()),
                    longest_closable_link_m: longest,
                });
            }
        }
    }
    Ok(JammerProbe {
        scenario: sc.name.clone(),
        grid,
        sample_cells,
        cases,
    })
}
