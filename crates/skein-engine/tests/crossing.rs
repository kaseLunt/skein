//! Crossing (spec §8.1): four vehicles meet at a junction under custody. Identity swaps where they
//! meet are counted and reported, not gated (global nearest neighbour swaps identities where
//! tracks meet; spec §6.10 names JPDA or multiple-hypothesis tracking as the upgrade). Printed for
//! the release note: `cargo test -p skein-engine --test crossing -- --nocapture`.

use skein_engine::sim::Sim;
use skein_engine::testworld::crossing_bundle;
use std::sync::Arc;

#[test]
fn identity_swaps_at_the_crossing_are_counted_and_reported() {
    let b = Arc::new(crossing_bundle());
    let (mut swaps, mut crowded, mut changes, mut custody) = (0, 0, 0, 0.0);
    let mut transfers = 0;
    let seeds = 10;
    for seed in 1..=seeds {
        let mut sim = Sim::new(Arc::clone(&b), seed);
        for _ in 0..sim.duration_ticks() {
            sim.step();
        }
        let e = sim.evaluation();
        swaps += e.swaps;
        crowded += e.crowded_swaps;
        changes += e.id_changes;
        custody += e.custody_fraction / seeds as f64;
        transfers += sim.metrics().custody_transfers;
        // The vehicles do meet: each seed has crowded ticks.
        assert!(
            e.vehicles.iter().any(|v| v.crowded_fraction > 0.0),
            "seed {seed}"
        );
    }
    println!(
        "crossing, {seeds} seeds × 4 vehicles × 600 s: custody {custody:.4}, identity changes \
         {changes}, swaps {swaps} ({crowded} with another vehicle within 100 m), custody \
         transfers {transfers}"
    );
    assert!(custody > 0.9, "custody {custody}");
}
