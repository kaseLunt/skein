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

    /// Two drones (nodes 1 and 2) 121 dB of free space apart over flat ground: inside the default cull
    /// (122), culled at margin 0. The station (node 0) sits 2 km off their midpoint, within every
    /// cull. Returns the terrain, the nodes and the drones' distance.
    fn drones_121_db_apart() -> (Terrain, [Vec3; 3], f64) {
        let t = Terrain::from_heights("flat", 2, 2, 60_000.0, vec![0.0; 4]).unwrap();
        let d = 1000.0 * libm::pow(10.0, (121.0 - radio::fspl_db(1000.0, 2400.0)) / 20.0);
        let pos = [
            Vec3::new(1000.0 + d / 2.0, 3000.0, 300.0),
            Vec3::new(1000.0, 1000.0, 300.0),
            Vec3::new(1000.0 + d, 1000.0, 300.0),
        ];
        (t, pos, d)
    }

    #[test]
    fn at_a_cull_margin_below_the_hysteresis_a_culled_pair_is_down() {
        let (t, pos, d) = drones_121_db_apart();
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

    #[test]
    fn the_cull_takes_the_stronger_direction() {
        let r = RadioParams::default();
        // Between the station's two budgets (124 dB up, 130 down) a station pair is kept either
        // way round, and a drone pair (120) is culled.
        let between = (r.l_max_db(1, 0) + r.l_max_db(0, 1)) / 2.0;
        assert!(!culled(between, 0, 1, &r, 0.0) && !culled(between, 1, 0, &r, 0.0));
        assert!(culled(between, 1, 2, &r, 0.0));
        // Past the stronger budget, the margin decides.
        let past = r.l_max_db(0, 1) + 1.0;
        assert!(culled(past, 0, 1, &r, 0.0) && !culled(past, 0, 1, &r, 2.0));
    }

    #[test]
    fn each_bench_method_times_its_own_loss_at_the_step_and_margin_it_is_given() {
        // radio.rs's one-column ridge: a level ray at 100 m over 4,995 m on a 10 m grid, and column
        // 251 130 m high, which the 10 m profile sees (J = 23.580422 dB) and the 20 m one misses.
        let cols = 501;
        let mut h = vec![0.0; cols * 3];
        for row in 0..3 {
            h[row * cols + 251] = 130.0;
        }
        let t = Terrain::from_heights("ridge", cols as u32, 3, 10.0, h).unwrap();
        let pos = [Vec3::new(0.0, 10.0, 100.0), Vec3::new(4995.0, 10.0, 100.0)];
        let r = RadioParams::default();
        let round = |m, step_m, margin_db| bench_round(&t, &pos, &r, m, step_m, margin_db);
        let profile = |step_m| round(LossMethod::KnifeEdgeProfile, step_m, 2.0);
        let seen = profile(10.0) - profile(20.0);
        assert!((seen - 23.580422).abs() < 1e-5, "10 m − 20 m = {seen} dB");
        // The march samples every half cell whatever the step, and sees the ridge.
        let march = round(LossMethod::KnifeEdgeMarch, 10.0, 2.0);
        assert_eq!(march, round(LossMethod::KnifeEdgeMarch, 20.0, 2.0));
        let fspl = radio::fspl_db(4995.0, 2400.0);
        assert!(
            march > fspl + 20.0,
            "march {march} dB, free space {fspl} dB"
        );
        // Binary line of sight counts the blocked pair as down.
        assert_eq!(round(LossMethod::LineOfSight, 10.0, 2.0), BLOCKED_DB);
        // The margin given forces the 121 dB pair down below the hysteresis, and only that pair.
        let (flat, drones, d) = drones_121_db_apart();
        let at = |margin_db| {
            bench_round(
                &flat,
                &drones,
                &r,
                LossMethod::KnifeEdgeProfile,
                10.0,
                margin_db,
            )
        };
        let forced = at(0.0) - at(2.0);
        let expected = BLOCKED_DB - radio::fspl_db(d, 2400.0);
        assert!(
            (forced - expected).abs() < 1e-9,
            "{forced} dB, not {expected}"
        );
    }
}
