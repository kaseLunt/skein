use criterion::{Criterion, criterion_group, criterion_main};
use skein_engine::sim::Sim;
use skein_engine::testworld::test_ridges_bundle;
use std::hint::black_box;
use std::sync::Arc;

fn step(c: &mut Criterion) {
    let bundle = Arc::new(test_ridges_bundle());
    c.bench_function("step/test-ridges (8 drones, 4 vehicles)", |b| {
        let mut sim = Sim::new(bundle.clone(), 1);
        b.iter(|| {
            sim.step();
            black_box(sim.tick())
        });
    });
    c.bench_function("digest/test-ridges", |b| {
        let mut sim = Sim::new(bundle.clone(), 1);
        for _ in 0..100 {
            sim.step();
        }
        b.iter(|| black_box(sim.digest()));
    });
}

criterion_group!(benches, step);
criterion_main!(benches);
