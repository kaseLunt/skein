use skein_cli::{bench_los, digest_stream, load_bundle, read_inputs, run, write_test_world};
use skein_engine::testworld::{
    TestWorldFiles, straight_road_bundle, straight_road_files, test_ridges_bundle,
    test_ridges_files,
};
use std::path::{Path, PathBuf};
use std::sync::Arc;

fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

#[test]
fn committed_test_worlds_match_the_generator() {
    let worlds: [(&str, TestWorldFiles); 2] = [
        ("test-ridges", test_ridges_files()),
        ("straight-road", straight_road_files()),
    ];
    let dir = repo().join("scenarios");
    let read = |p: &str| std::fs::read_to_string(dir.join(p)).unwrap();
    for (name, f) in worlds {
        assert_eq!(
            read(&format!("{name}.json")),
            format!("{}\n", f.scenario_json)
        );
        assert_eq!(
            read(&format!("tiles/{name}/tile.json")),
            format!("{}\n", f.terrain_header_json)
        );
        assert_eq!(
            read(&format!("tiles/{name}/roads.json")),
            format!("{}\n", f.roads_json)
        );
        assert_eq!(
            std::fs::read(dir.join(format!("tiles/{name}/height.u16"))).unwrap(),
            f.heights
        );
    }
}

#[test]
fn loads_the_committed_scenarios_like_the_generator() {
    let scenarios = repo().join("scenarios");
    assert_eq!(
        load_bundle(&scenarios.join("test-ridges.json")).unwrap(),
        test_ridges_bundle()
    );
    assert_eq!(
        load_bundle(&scenarios.join("straight-road.json")).unwrap(),
        straight_road_bundle()
    );
}

#[test]
fn reports_missing_and_broken_files_by_name() {
    let err = load_bundle(Path::new("no/such/scenario.json")).unwrap_err();
    assert!(err.to_string().contains("scenario.json"), "{err}");
    let tmp = std::env::temp_dir().join("skein-cli-broken");
    std::fs::create_dir_all(&tmp).unwrap();
    let bad = tmp.join("bad.json");
    std::fs::write(&bad, "{").unwrap();
    let err = load_bundle(&bad).unwrap_err();
    assert!(
        err.to_string().contains("bad.json") && err.to_string().contains("scenario JSON"),
        "{err}"
    );
}

/// A fresh copy of the test world in its own temporary directory.
fn world_copy(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(name);
    let _ = std::fs::remove_dir_all(&dir);
    write_test_world(&dir).unwrap();
    dir
}

#[test]
fn blames_a_truncated_height_file() {
    let dir = world_copy("skein-cli-truncated-heights");
    let heights = dir.join("tiles/test-ridges/height.u16");
    let bytes = std::fs::read(&heights).unwrap();
    std::fs::write(&heights, &bytes[..100]).unwrap();
    let err = load_bundle(&dir.join("test-ridges.json"))
        .unwrap_err()
        .to_string();
    assert!(err.contains("height.u16"), "{err}");
    assert!(err.contains("bytes of heights"), "{err}");
}

#[test]
fn blames_a_broken_road_file_and_not_the_scenario() {
    let dir = world_copy("skein-cli-broken-roads");
    std::fs::write(dir.join("tiles/test-ridges/roads.json"), "[").unwrap();
    let err = load_bundle(&dir.join("test-ridges.json"))
        .unwrap_err()
        .to_string();
    assert!(err.contains("roads.json"), "{err}");
    assert!(!err.contains("test-ridges.json"), "{err}");
}

#[test]
fn digest_stream_has_one_digest_per_tick_and_honors_inputs() {
    let bundle = Arc::new(test_ridges_bundle());
    let inputs = read_inputs(Some(
        &repo().join("scenarios/inputs/test-ridges-parity.json"),
    ))
    .unwrap();
    assert_eq!(inputs.len(), 3);
    let with = digest_stream(bundle.clone(), 7, 200, &inputs).unwrap();
    let without = digest_stream(bundle.clone(), 7, 200, &[]).unwrap();
    assert_eq!(with.digests.len(), 200);
    assert_eq!(
        with.digests,
        digest_stream(bundle.clone(), 7, 200, &inputs)
            .unwrap()
            .digests
    );
    // Pending inputs are part of the state, so the streams differ from the first tick.
    assert_ne!(with.digests[0], without.digests[0]);
    let summary = run(bundle, 7, 200, &inputs).unwrap();
    assert_eq!(summary.final_digest, with.digests[199]);
    assert_eq!(summary.metrics.inputs_applied, 2);
}

#[test]
fn run_summary_reports_tracking_quality_and_message_load() {
    let summary = run(Arc::new(test_ridges_bundle()), 1, 600, &[]).unwrap();
    let e = &summary.evaluation;
    assert_eq!(e.ticks, 600);
    assert_eq!(e.vehicles.len(), 4);
    assert!(e.custody_fraction > 0.0 && e.custody_fraction <= 1.0);
    // Heartbeats alone are 1 message per drone per second; track reports come on top.
    let load = &summary.load;
    assert!(load.drone_mean.messages_per_s > 1.0, "{load:?}");
    assert!(load.drone_max.bytes_per_s >= load.drone_mean.bytes_per_s);
    assert_eq!(load.station.messages_per_s, 0.0);
    let json = serde_json::to_value(&summary).unwrap();
    assert!(json["evaluation"]["nees_steady"]["samples"].is_u64());
}

#[test]
fn los_bench_counts_pairs_in_range() {
    let r = bench_los(&test_ridges_bundle(), 20, 1_000_000.0, 1, 1);
    assert_eq!(r.pairs_in_range, 190);
}

#[test]
fn writes_the_test_world_files() {
    let tmp = std::env::temp_dir().join("skein-cli-world");
    let _ = std::fs::remove_dir_all(&tmp);
    let written = write_test_world(&tmp).unwrap();
    assert_eq!(written.len(), 8);
    assert!(load_bundle(&tmp.join("test-ridges.json")).is_ok());
    assert!(load_bundle(&tmp.join("straight-road.json")).is_ok());
}
