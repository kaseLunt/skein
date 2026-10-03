//! Behaviour on the straight-road test world: one vehicle on a 3.6 km straight road, three
//! drones patrolling the strip, the ground station fusing their reports.

use skein_engine::sim::Sim;
use skein_engine::testworld::straight_road_bundle;
use skein_model::stats::mean_bounds_95;
use std::sync::Arc;

fn run(seed: u64) -> Sim {
    let mut sim = Sim::new(Arc::new(straight_road_bundle()), seed);
    for _ in 0..sim.duration_ticks() {
        sim.step();
    }
    sim
}

/// Spec §13 (owner ruling OD39): "Steady NEES (§6.8) does not exceed its chi-square upper bound
/// (no overconfidence). … Over Straight Road seeds 1–10, the steady samples of the ten runs are
/// pooled, n of them; the criterion holds when n ≥ 500, the mean ε ≤ q(0.975, 4n) / n and the mean
/// ε_pos ≤ q(0.975, 2n) / n." The samples are the full association's pairs (§6.8). A
/// constant-velocity filter whose process noise allows for road-vehicle maneuvers is conservative
/// while the vehicle holds its speed exactly, so the test gates the side that matters to an
/// operator, overconfidence, and prints both sides, and the maneuvering class, which is reported,
/// not gated; the release note records them
/// (`cargo test -p skein-engine --test straight_road -- --nocapture`).
#[test]
fn operator_tracks_are_not_overconfident_on_straight_steady_road() {
    let (mut n, mut sum, mut sum_pos) = (0u64, 0.0, 0.0);
    let (mut m, mut msum, mut msum_pos) = (0u64, 0.0, 0.0);
    for seed in 1..=10 {
        let e = run(seed).evaluation();
        let s = &e.nees_steady;
        n += s.samples;
        sum += s.mean.unwrap_or(0.0) * s.samples as f64;
        sum_pos += s.mean_position.unwrap_or(0.0) * s.samples as f64;
        let t = &e.nees_maneuvering;
        m += t.samples;
        msum += t.mean.unwrap_or(0.0) * t.samples as f64;
        msum_pos += t.mean_position.unwrap_or(0.0) * t.samples as f64;
    }
    let (lo, hi) = mean_bounds_95(4.0, n);
    let (plo, phi) = mean_bounds_95(2.0, n);
    let (mean, mean_pos) = (sum / n as f64, sum_pos / n as f64);
    println!("steady NEES over {n} samples: {mean:.3} (95 % bounds {lo:.3}–{hi:.3})");
    println!("steady position NEES: {mean_pos:.3} (95 % bounds {plo:.3}–{phi:.3})");
    let ((mlo, mhi), (mplo, mphi)) = (mean_bounds_95(4.0, m), mean_bounds_95(2.0, m));
    println!(
        "maneuvering NEES over {m} samples: {:.3} (95 % bounds {mlo:.3}–{mhi:.3}); position {:.3} \
         ({mplo:.3}–{mphi:.3}); reported, not gated",
        msum / m as f64,
        msum_pos / m as f64
    );
    assert!(n >= 500, "only {n} steady samples");
    assert!(mean <= hi, "overconfident on straight road: {mean} > {hi}");
    assert!(
        mean_pos <= phi,
        "overconfident in position: {mean_pos} > {phi}"
    );
}

#[test]
fn the_vehicle_is_held_under_one_identity_nearly_all_the_time() {
    let sim = run(1);
    let e = sim.evaluation();
    println!(
        "custody {:.3}, breaks {}, identity changes {}",
        e.custody_fraction, e.breaks, e.id_changes
    );
    assert!(e.custody_fraction >= 0.95, "custody {}", e.custody_fraction);
    assert!(e.id_changes <= 2, "{} identity changes", e.id_changes);
    assert_eq!(e.swaps, 0);
    assert!(e.vehicles[0].first_held_s.is_some_and(|s| s < 5.0));
}

#[test]
fn every_drone_reports_and_the_station_fuses_one_picture() {
    let mut sim = Sim::new(Arc::new(straight_road_bundle()), 1);
    let mut most = 0;
    for _ in 0..sim.duration_ticks() {
        sim.step();
        most = most.max(sim.operator_picture().len());
    }
    let m = sim.metrics();
    // 600 heartbeats each over 600 s; the rest are track reports.
    for d in 1..=3 {
        assert!(
            m.sent_by_node[d] > 700,
            "drone {d} sent {}",
            m.sent_by_node[d]
        );
    }
    assert_eq!(most, 1, "one vehicle, one operator track");
}
