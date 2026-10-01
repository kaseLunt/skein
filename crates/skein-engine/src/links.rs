//! The link cache (M2 spec §3.4; Task 8) and `bench-links`' timing rounds (§3.5). Node 0 is the
//! station's antenna, and nodes 1..=N are the drones.

use crate::sim::Sim;
use skein_model::geom::Vec3;
use skein_model::msg::NodeId;
use skein_model::radio::{self, Profile, RadioParams};
use skein_model::terrain::Terrain;

/// Pairs among `n` nodes.
pub fn pair_count(n: usize) -> usize {
    n * n.saturating_sub(1) / 2
}

/// The loss a pair forced down holds, dB: more than every L_max.
pub const BLOCKED_DB: f64 = 1000.0;

/// Whether the range cull skips pair (i, j) with free-space loss `fspl` at `margin_db` (§3.4). It
/// skips when free space alone exceeds the stronger direction's L_max by the margin.
pub(crate) fn culled(fspl: f64, i: usize, j: usize, radio: &RadioParams, margin_db: f64) -> bool {
    let (a, b) = (i as NodeId, j as NodeId);
    fspl > radio.l_max_db(a, b).max(radio.l_max_db(b, a)) + margin_db
}

/// The loss the cache stores for pair (i, j) of `pos`. A culled pair is down whatever the terrain.
/// - When the margin is at least the hysteresis (the default, 2), free space is already below the
///   down threshold, so free space is cached.
/// - At a smaller margin (lever 3), free space could hold an up link inside its band, so the pair is
///   forced down.
///
/// Otherwise the model's loss is cached.
pub(crate) fn pair_loss(
    terrain: &Terrain,
    pos: &[Vec3],
    i: usize,
    j: usize,
    radio: &RadioParams,
) -> f64 {
    let (a, b) = (pos[i], pos[j]);
    let fspl = radio::fspl_db((b - a).norm(), radio.freq_mhz);
    match culled(fspl, i, j, radio, radio.cull_margin_db) {
        true if radio.cull_margin_db >= radio.hysteresis_db => fspl,
        true => BLOCKED_DB,
        false => radio::link_loss_db(terrain, a, b, radio),
    }
}

/// What `bench-links` times (§3.5): binary line of sight on M0's half-cell march; the knife-edge on
/// that march; and the model, the knife-edge on the nearest-sample profile with the cull.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LossMethod {
    LineOfSight,
    KnifeEdgeMarch,
    KnifeEdgeProfile,
}

impl LossMethod {
    /// 0, 1 or 2, as `WasmSim.benchLinkRound` takes it.
    pub fn from_code(code: u8) -> Option<Self> {
        [
            Self::LineOfSight,
            Self::KnifeEdgeMarch,
            Self::KnifeEdgeProfile,
        ]
        .get(usize::from(code))
        .copied()
    }
}

/// One round of `method` over every pair of `pos`, returning the losses' sum so the work cannot be
/// optimised away.
pub fn bench_round(
    terrain: &Terrain,
    pos: &[Vec3],
    radio: &RadioParams,
    method: LossMethod,
    step_m: f64,
    cull_margin_db: f64,
) -> f64 {
    let r = RadioParams {
        profile_step_m: step_m,
        cull_margin_db,
        ..radio.clone()
    };
    let march = Profile::Bilinear {
        step_m: terrain.cell_m() * 0.5,
    };
    let mut sum = 0.0;
    for i in 0..pos.len() {
        for j in i + 1..pos.len() {
            let (a, b) = (pos[i], pos[j]);
            sum += match method {
                LossMethod::LineOfSight if terrain.line_of_sight(a, b) => {
                    radio::fspl_db((b - a).norm(), r.freq_mhz)
                }
                LossMethod::LineOfSight => BLOCKED_DB,
                LossMethod::KnifeEdgeMarch => radio::path_loss_db(terrain, a, b, r.freq_mhz, march),
                LossMethod::KnifeEdgeProfile => pair_loss(terrain, pos, i, j, &r),
            };
        }
    }
    sum
}

/// How many pairs of `pos` the range cull skips at `margin_db`.
pub fn culled_pairs(pos: &[Vec3], radio: &RadioParams, margin_db: f64) -> usize {
    let mut n = 0;
    for (i, &a) in pos.iter().enumerate() {
        for (j, &b) in pos.iter().enumerate().skip(i + 1) {
            let fspl = radio::fspl_db((b - a).norm(), radio.freq_mhz);
            n += usize::from(culled(fspl, i, j, radio, margin_db));
        }
    }
    n
}

/// The nodes `bench-links` times: the station's antenna at the default 2 m, then every drone.
pub fn bench_nodes(sim: &Sim) -> Vec<Vec3> {
    let gs = sim.mission().ground_station;
    let station =
        gs.with_up(sim.bundle().terrain.height_at(gs) + RadioParams::default().station_antenna_m);
    std::iter::once(station)
        .chain(sim.drones().iter().map(|d| d.kin.pos))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn at_a_cull_margin_below_the_hysteresis_a_culled_pair_is_down() {
        // Two drones at 121 dB of free space: inside the default cull (122), culled at margin 0.
        let t = Terrain::from_heights("flat", 2, 2, 60_000.0, vec![0.0; 4]).unwrap();
        let d = 1000.0 * libm::pow(10.0, (121.0 - radio::fspl_db(1000.0, 2400.0)) / 20.0);
        let pos = [
            Vec3::new(59_000.0, 59_000.0, 300.0),
            Vec3::new(1000.0, 1000.0, 300.0),
            Vec3::new(1000.0 + d, 1000.0, 300.0),
        ];
        let r = RadioParams {
            cull_margin_db: 0.0,
            ..RadioParams::default()
        };
        assert_eq!(
            pair_loss(&t, &pos, 1, 2, &r),
            BLOCKED_DB,
            "forced down: free space would hold an up link in the band"
        );
        assert_eq!(
            pair_loss(&t, &pos, 1, 2, &RadioParams::default()),
            radio::fspl_db(d, 2400.0),
            "not culled at the default"
        );
    }
}
