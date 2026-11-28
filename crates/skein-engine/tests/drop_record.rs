//! A drop's last measurement and its likely duplicate on a committed scenario (M1.5 notes §3.1; M1.5c Task 1): Valley
//! Watch seed 29 drops T005 at tick 1615 (T+02:41), last measured beside T004. Each drop's `last_measured` must be the
//! station ledger's record as of the tick before, rebuilt here from the operator picture by the ledger's own rule, and its
//! `neighbor` the nearest other operator track within `LINK_MATCH_M` at that measurement, rebuilt from the trail layer,
//! with the drop-tick fallback for a track younger than the measurement. If a behavior change moves this drop, pick a seed
//! that still drops a track beside another. About 16 s in the default debug build, 2 s in release.

use skein_engine::frame::{
    LINK_MATCH_M, TRACK_STRIDE, TRAIL_PERIOD_TICKS, TRAIL_SAMPLES, TRAIL_STRIDE,
};
use skein_engine::scenario::{Scenario, ScenarioBundle};
use skein_engine::sim::{EventKind, LastMeasured, Neighbor, Sim};
use skein_model::geom::Vec2;
use skein_model::msg::{NodeId, TrackId};
use skein_model::terrain::TerrainHeader;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

fn valley_watch() -> ScenarioBundle {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scenarios");
    let read =
        |p: &Path| std::fs::read_to_string(p).unwrap_or_else(|e| panic!("{}: {e}", p.display()));
    let scenario_json = read(&dir.join("valley-watch.json"));
    let scenario = Scenario::from_json(&scenario_json).expect("valley-watch.json parses");
    let header_path = dir.join(&scenario.terrain);
    let header_json = read(&header_path);
    let header: TerrainHeader = serde_json::from_str(&header_json).expect("terrain header parses");
    let heights_path = header_path
        .parent()
        .expect("a tile directory")
        .join(&header.heights);
    let heights =
        std::fs::read(&heights_path).unwrap_or_else(|e| panic!("{}: {e}", heights_path.display()));
    let roads_json = read(&dir.join(&scenario.roads));
    ScenarioBundle::from_parts(&scenario_json, &header_json, &heights, &roads_json)
        .expect("Valley Watch loads")
}

/// Each operator track's station number and estimate now, by the TRACK layer's numbers (exact in f32).
fn picture(s: &Sim, rows: &mut Vec<f32>) -> BTreeMap<u32, (Vec2, u64)> {
    s.write_operator_tracks(rows);
    let numbers: BTreeMap<TrackId, u32> = rows
        .chunks(TRACK_STRIDE)
        .map(|r| {
            let id = TrackId {
                origin: r[0] as NodeId,
                seq: r[1] as u32,
            };
            (id, r[13] as u32)
        })
        .collect();
    (s.operator_picture().iter())
        .map(|t| (numbers[&t.id], (t.est.pos(), t.meas_tick)))
        .collect()
}

/// The nearest operator track within `LINK_MATCH_M` of a track dropped this tick, both at its last measurement `last`: each
/// other track where the trail layer sampled it at the last whole second at or before `last.tick`, or, with no sample that
/// old, where it stands now against the dropped track's coasted estimate `coasted`. Ties go to the smaller number.
fn nearest(
    s: &Sim,
    last: LastMeasured,
    coasted: Vec2,
    now: &BTreeMap<u32, (Vec2, u64)>,
) -> Option<Neighbor> {
    let mut trails = Vec::new();
    s.write_trails(&mut trails);
    let whole = last.tick / TRAIL_PERIOD_TICKS * TRAIL_PERIOD_TICKS;
    let k = ((s.trail_tick() - whole) / TRAIL_PERIOD_TICKS) as usize;
    let mut best: Option<Neighbor> = None;
    for row in trails.chunks(TRAIL_STRIDE) {
        let number = row[0] as u32;
        let sample = (k < TRAIL_SAMPLES)
            .then(|| (row[1 + 2 * k], row[2 + 2 * k]))
            .filter(|(e, _)| !e.is_nan());
        let distance_m = match sample {
            Some((e, n)) => {
                (Vec2::new(f64::from(e), f64::from(n)) - Vec2::new(last.e, last.n)).norm()
            }
            None => (now[&number].0 - coasted).norm(),
        };
        let nearer = |b: Neighbor| {
            distance_m < b.distance_m || (distance_m == b.distance_m && number < b.number)
        };
        if distance_m <= LINK_MATCH_M && best.is_none_or(nearer) {
            best = Some(Neighbor { number, distance_m });
        }
    }
    best
}

// Every run moved when claims came to be read by position (v0.3.2), and the drop this stood on with it: Valley Watch
// seed 8's T007, at tick 1666 beside T005. Found again by its premise once the identity gate had been read
// (docs/specs/2026-11-24-identity-under-scarcity.md): a seed that still drops a track beside another. Drops are rarer
// now. Of Valley Watch's seeds 1 to 40, six drop a track at all and three of those beside another: seed 10 (T006 at
// tick 429), seed 17 (T003 at 1880) and seed 29, which the alert logs' fixture reads too
// (tools/fixtures/alert-logs.mjs).
#[test]
fn valley_watch_drops_a_track_where_it_was_last_measured_beside_another() {
    /// The tick of the drop: T005's, last measured at 1317 beside T004, 45.3 m off.
    const DROP: u64 = 1615;
    let mut s = Sim::new(Arc::new(valley_watch()), 29);
    let mut rows = Vec::new();
    // The ledger's rule, per number: where its track stood at the end of the latest step in which its measurement tick
    // advanced, with that measurement tick; a merge keeps the more recent of the two (`PictureLedger::update`).
    let mut records: BTreeMap<u32, (LastMeasured, u64)> = BTreeMap::new();
    // The picture at the end of the previous tick: a dropped track's coasted estimate.
    let mut before: BTreeMap<u32, (Vec2, u64)> = BTreeMap::new();
    let mut drops = Vec::new();
    while s.tick() < DROP {
        s.step();
        let t = s.tick();
        let now = picture(&s, &mut rows);
        for e in s.drain_events() {
            match e.kind {
                EventKind::TrackRenamed {
                    number,
                    retired: Some(gone),
                    ..
                } => {
                    let lost = records.remove(&gone).expect("a merged number has a record");
                    let kept = records.get_mut(&number).expect("a survivor has a record");
                    if lost.1 > kept.1 {
                        *kept = lost;
                    }
                }
                EventKind::TrackDropped {
                    number,
                    last_measured,
                    neighbor,
                    ..
                } => {
                    let record = records.get(&number).map(|r| r.0);
                    assert_eq!(
                        Some(last_measured),
                        record,
                        "tick {t}: T{number:03}'s last measurement"
                    );
                    let coasted = before[&number].0;
                    assert_eq!(
                        neighbor,
                        nearest(&s, last_measured, coasted, &now),
                        "tick {t}: T{number:03}'s neighbor"
                    );
                    drops.push((t, number, last_measured, neighbor));
                }
                _ => {}
            }
        }
        for (&number, &(pos, meas_tick)) in &now {
            let here = LastMeasured {
                e: pos.e,
                n: pos.n,
                tick: t,
            };
            let record = records.entry(number).or_insert((here, meas_tick));
            if meas_tick > record.1 {
                *record = (here, meas_tick);
            }
        }
        records.retain(|number, _| now.contains_key(number));
        before = now;
    }
    // The premise, which the loop's checks stand on: the run's last tick drops a track, long after its last measurement,
    // and that measurement was beside another track. Which track, where and how far are the run's, and not pinned.
    let &(at, number, last, neighbor) = drops
        .last()
        .expect("Valley Watch seed 29 drops a track by tick 1615");
    assert_eq!(at, DROP, "{drops:?}");
    assert!(last.tick < at, "{drops:?}");
    let n = neighbor.expect("the dropped track was last measured beside another track");
    assert!(
        n.number != number && n.distance_m > 0.0 && n.distance_m <= LINK_MATCH_M,
        "T{number:03} beside {n:?}"
    );
}
