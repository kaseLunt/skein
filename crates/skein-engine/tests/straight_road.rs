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

/// Spec §13's criterion on the pooled steady samples (owner ruling OD39): at least 500 of them,
/// none skipped, the mean ε at most q(0.975, 4n) / n and the mean ε_pos at most q(0.975, 2n) / n.
/// The lower bounds are reported, not gated. A mean that is not a number fails.
fn steady_gate(n: u64, skipped: u64, mean: f64, mean_pos: f64) -> Result<(), String> {
    let ((_, hi), (_, phi)) = (mean_bounds_95(4.0, n), mean_bounds_95(2.0, n));
    if n < 500 {
        return Err(format!("only {n} steady samples"));
    }
    if skipped > 0 {
        return Err(format!("{skipped} steady samples skipped"));
    }
    if mean.is_nan() || mean > hi {
        return Err(format!("overconfident on straight road: {mean} > {hi}"));
    }
    if mean_pos.is_nan() || mean_pos > phi {
        return Err(format!("overconfident in position: {mean_pos} > {phi}"));
    }
    Ok(())
}

#[test]
fn the_steady_gate_reads_the_upper_bounds_the_count_and_the_skips() {
    // n = 1,000: the 4-dof bounds are about [3.83, 4.18] and the 2-dof ones about [1.88, 2.12].
    let n = 1000;
    let ((lo, hi), (plo, phi)) = (mean_bounds_95(4.0, n), mean_bounds_95(2.0, n));
    // Conservative, below the lower bounds: passes (the lower side is not gated).
    assert_eq!(steady_gate(n, 0, 0.5 * lo, 0.5 * plo), Ok(()));
    // Inside the bounds, above the lower ones: passes. Kills a gate on the lower bound.
    assert_eq!(
        steady_gate(n, 0, 0.5 * (lo + hi), 0.5 * (plo + phi)),
        Ok(())
    );
    // At the upper bounds: passes; just above either: fails.
    assert_eq!(steady_gate(n, 0, hi, phi), Ok(()));
    assert!(steady_gate(n, 0, hi * (1.0 + 1e-12), phi).is_err());
    assert!(steady_gate(n, 0, hi, phi * (1.0 + 1e-12)).is_err());
    // A skipped sample, too few samples, or a mean that is not a number: fails.
    assert!(steady_gate(n, 1, lo, plo).is_err());
    assert!(steady_gate(499, 0, 4.0, 2.0).is_err());
    assert_eq!(steady_gate(500, 0, 4.0, 2.0), Ok(()));
    assert!(steady_gate(n, 0, f64::NAN, plo).is_err());
    assert!(steady_gate(n, 0, lo, f64::NAN).is_err());
}

/// Spec §13 (owner ruling OD39): "Steady NEES (§6.8) does not exceed its chi-square upper bound
/// (no overconfidence). … Over Straight Road seeds 1–10, the steady samples of the ten runs are
/// pooled, n of them; the criterion holds when n ≥ 500, no steady sample is skipped, the mean
/// ε ≤ q(0.975, 4n) / n and the mean ε_pos ≤ q(0.975, 2n) / n" (`steady_gate`). The samples are
/// the full association's pairs (§6.8). A constant-velocity filter whose process noise allows for
/// road-vehicle maneuvers is conservative while the vehicle holds its speed exactly, so the test
/// gates the side that matters to an operator, overconfidence, and prints both sides, and the
/// maneuvering class, which is reported, not gated; the release note records them
/// (`cargo test -p skein-engine --test straight_road -- --nocapture`).
#[test]
fn operator_tracks_are_not_overconfident_on_straight_steady_road() {
    let (mut n, mut skipped, mut sum, mut sum_pos) = (0u64, 0u64, 0.0, 0.0);
    let (mut m, mut msum, mut msum_pos) = (0u64, 0.0, 0.0);
    for seed in 1..=10 {
        let e = run(seed).evaluation();
        let s = &e.nees_steady;
        n += s.samples;
        skipped += s.skipped;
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
    println!(
        "steady NEES over {n} samples ({skipped} skipped): {mean:.3} (95 % bounds {lo:.3}–{hi:.3})"
    );
    println!("steady position NEES: {mean_pos:.3} (95 % bounds {plo:.3}–{phi:.3})");
    let ((mlo, mhi), (mplo, mphi)) = (mean_bounds_95(4.0, m), mean_bounds_95(2.0, m));
    println!(
        "maneuvering NEES over {m} samples: {:.3} (95 % bounds {mlo:.3}–{mhi:.3}); position {:.3} \
         ({mplo:.3}–{mphi:.3}); reported, not gated",
        msum / m as f64,
        msum_pos / m as f64
    );
    assert_eq!(skipped, 0, "steady samples skipped");
    assert_eq!(steady_gate(n, skipped, mean, mean_pos), Ok(()));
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
