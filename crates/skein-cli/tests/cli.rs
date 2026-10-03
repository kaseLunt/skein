use skein_cli::{
    Arm, CONTACT_BOUND_S, bench_links, bench_los, bench_steps, bench_steps_on, check_contact,
    check_custody, custody_series, custody_svg, digest_stream, handoff, load_bundle, read_inputs,
    ridge_world, run, station_coverage, test_worlds, write_test_world,
};
use skein_engine::scenario::{
    ChannelKind, Fleet, FleetSpec, LinkCut, MastSpec, Scenario, ScenarioBundle, tick_of,
};
use skein_engine::testworld::{
    crossing_bundle, radio_crossing_bundle, ridge_handoff_bundle, straight_road_bundle,
    test_ridges_bundle,
};
use std::path::{Path, PathBuf};
use std::sync::Arc;

fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// A fresh directory of this test process's own under the system's temporary directory, removed
/// when dropped: two concurrent test runs cannot share it, and none is left behind.
struct Scratch(PathBuf);

impl Scratch {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
}

impl std::ops::Deref for Scratch {
    type Target = Path;
    fn deref(&self) -> &Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn committed_test_worlds_match_the_generator() {
    let dir = repo().join("scenarios");
    let read = |p: &str| std::fs::read_to_string(dir.join(p)).unwrap();
    for (name, f) in test_worlds() {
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
fn committed_web_fixtures_match_the_generator() {
    let dir = repo().join("web/src/transport/fixtures");
    for (name, text) in skein_cli::fixtures::web_fixtures() {
        let committed = std::fs::read_to_string(dir.join(name))
            .unwrap_or_else(|e| panic!("{name}: {e}; run skein web-fixtures"));
        assert_eq!(committed, text, "{name} is stale: run skein web-fixtures");
    }
}

/// The cases a `tools/*/cases.txt` lists, each as its white-space separated fields; comments and blank lines skipped,
/// as the scripts that read them skip them.
fn case_lines(path: &str) -> Vec<Vec<String>> {
    std::fs::read_to_string(repo().join(path))
        .unwrap()
        .lines()
        .filter(|l| !l.trim().is_empty() && !l.starts_with('#'))
        .map(|l| l.split_whitespace().map(str::to_owned).collect())
        .collect()
}

/// The names of a repository directory's files with extension `ext`, sorted.
fn files_in(dir: &str, ext: &str) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(repo().join(dir))
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .filter(|n| n.ends_with(ext))
        .collect();
    names.sort();
    names
}

#[test]
fn every_scenario_has_a_full_length_parity_case_that_resumes_before_a_mid_run_raise() {
    // `name scenario seed ticks inputs`. run-wasm.mjs resumes each case from a snapshot at floor(ticks / 2), so a
    // mast raised during the run must rise after that tick and within the run for the case to resume across it.
    let cases = case_lines("tools/parity/cases.txt");
    for c in &cases {
        let (name, ticks) = (&c[0], c[3].parse::<u64>().unwrap());
        let s = Scenario::from_json(&std::fs::read_to_string(repo().join(&c[1])).unwrap()).unwrap();
        assert_eq!(
            ticks,
            tick_of(s.duration_s),
            "{name} runs its scenario's full duration"
        );
        if let Some(raise) = s.mast.map(|m| tick_of(m.up_at_s)).filter(|&r| r > 0) {
            assert!(
                ticks / 2 < raise && raise <= ticks,
                "{name} resumes at tick {} before its raise at {raise}, inside its {ticks} ticks",
                ticks / 2
            );
        }
    }
    // Far Valleys' case is the one across a raise (M2a UI Task 3).
    let far = cases
        .iter()
        .find(|c| c[1] == "scenarios/far-valleys.json")
        .expect("a Far Valleys parity case");
    let s = Scenario::from_json(&std::fs::read_to_string(repo().join(&far[1])).unwrap()).unwrap();
    assert!(
        tick_of(s.mast.unwrap().up_at_s) > 0,
        "Far Valleys raises its mast during the run"
    );
    // Every committed scenario has its case.
    let mut listed: Vec<String> = cases.iter().map(|c| c[1].clone()).collect();
    listed.sort();
    let committed: Vec<String> = files_in("scenarios", ".json")
        .into_iter()
        .map(|n| format!("scenarios/{n}"))
        .collect();
    assert_eq!(listed, committed);
}

#[test]
fn every_committed_metrics_summary_has_its_case() {
    // summaries.sh --check compares only the cases it lists, so a summary whose case were dropped would go stale
    // unseen. Its custody figure, cut-off-custody.json, the script writes itself, outside the list.
    let mut listed: Vec<String> = case_lines("tools/metrics/cases.txt")
        .iter()
        .map(|c| format!("{}.json", c[0]))
        .collect();
    listed.sort();
    let committed: Vec<String> = files_in("docs/metrics", ".json")
        .into_iter()
        .filter(|n| n != "cut-off-custody.json")
        .collect();
    assert_eq!(listed, committed);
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
    assert_eq!(
        load_bundle(&scenarios.join("crossing.json")).unwrap(),
        crossing_bundle()
    );
    assert_eq!(
        load_bundle(&scenarios.join("ridge-handoff.json")).unwrap(),
        ridge_handoff_bundle()
    );
}

#[test]
fn reports_missing_and_broken_files_by_name() {
    let err = load_bundle(Path::new("no/such/scenario.json")).unwrap_err();
    assert!(err.to_string().contains("scenario.json"), "{err}");
    let tmp = Scratch::new("skein-cli-broken");
    let bad = tmp.join("bad.json");
    std::fs::write(&bad, "{").unwrap();
    let err = load_bundle(&bad).unwrap_err();
    assert!(
        err.to_string().contains("bad.json") && err.to_string().contains("scenario JSON"),
        "{err}"
    );
}

/// A fresh copy of the test world in its own temporary directory.
fn world_copy(name: &str) -> Scratch {
    let dir = Scratch::new(name);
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
    let inputs = read_inputs(
        Some(&repo().join("scenarios/inputs/test-ridges-parity.json")),
        &bundle,
    )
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
fn an_input_log_with_an_invalid_watch_area_is_refused() {
    let dir = Scratch::new("skein-cli-bad-input");
    let path = dir.join("inputs.json");
    std::fs::write(
        &path,
        r#"[{ "tick": 5, "input": { "AddWatchArea": { "name": "line", "priority": 2.0,
            "polygon": [{ "e": 0.0, "n": 0.0 }, { "e": 10.0, "n": 0.0 }] } } }]"#,
    )
    .unwrap();
    let err = read_inputs(Some(&path), &Arc::new(test_ridges_bundle()))
        .unwrap_err()
        .to_string();
    assert!(
        err.contains("inputs.json: input 0: AddWatchArea.polygon"),
        "{err}"
    );
}

#[test]
fn an_input_log_with_an_input_after_the_runs_end_is_refused_naming_file_and_input() {
    let bundle = Arc::new(test_ridges_bundle());
    let last = bundle.duration_ticks();
    let dir = Scratch::new("skein-cli-late-input");
    let path = dir.join("inputs.json");
    let input = r#"{ "SetTrackPriority": { "track": { "origin": 1, "seq": 1 }, "high": true } }"#;
    std::fs::write(
        &path,
        format!(
            r#"[{{ "tick": 5, "input": {input} }}, {{ "tick": {}, "input": {input} }}]"#,
            last + 1
        ),
    )
    .unwrap();
    let err = read_inputs(Some(&path), &bundle).unwrap_err().to_string();
    assert!(
        err.contains(&format!(
            "inputs.json: input 1: the run ends at tick {last}; an input for tick {} would never be applied",
            last + 1
        )),
        "{err}"
    );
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
    assert!(
        (load.station.messages_per_s - 1.0).abs() < 1e-9,
        "one heartbeat a second: {load:?}"
    );
    let json = serde_json::to_value(&summary).unwrap();
    assert!(json["evaluation"]["nees_steady"]["samples"].is_u64());
}

#[test]
fn the_bench_times_the_ticks_after_an_untimed_warm_up() {
    let b = test_ridges_bundle();
    // A clock that reads the sim's tick as its time, in ms: the timer opens after the 30 warm-up
    // ticks and closes after the 20 timed ones, so it measures exactly 20, 1 ms (1,000 µs) a tick.
    let r = bench_steps_on(&b, None, 1, 30, 20, |tick| tick as f64).unwrap();
    assert_eq!(
        (
            r.warm_up_ticks,
            r.ticks,
            r.drones,
            r.total_ms,
            r.mean_tick_us
        ),
        (30, 20, 8, 20.0, 1000.0)
    );
    // The timed window is the 20 ticks after the warm-up: the bench ends where 50 steps do, and
    // not where 20 from the start do.
    let after = |ticks| {
        run(Arc::new(b.clone()), 1, ticks, &[])
            .unwrap()
            .final_digest
    };
    assert_eq!(r.final_digest, after(50));
    let cold = bench_steps_on(&b, None, 1, 0, 20, |tick| tick as f64).unwrap();
    assert_eq!(
        (cold.warm_up_ticks, cold.total_ms, cold.final_digest),
        (0, 20.0, after(20))
    );
    // The wall clock, and the scale probe's fleet override.
    let wall = bench_steps(&b, Some(12), 1, 0, 1).unwrap();
    assert!(wall.drones == 12 && wall.total_ms >= 0.0, "{wall:?}");
}

#[test]
fn bench_drones_refuses_a_fleet_of_groups() {
    let mut b = test_ridges_bundle();
    let g = b.scenario.fleet.groups()[0].clone();
    b.scenario.fleet = Fleet::Groups(vec![
        FleetSpec {
            count: 2,
            ..g.clone()
        },
        FleetSpec { count: 3, ..g },
    ]);
    let err = bench_steps_on(&b, Some(12), 1, 0, 1, |tick| tick as f64).unwrap_err();
    assert!(
        err.0.contains("bench --drones needs a one-group fleet"),
        "{}",
        err.0
    );
    assert!(
        bench_steps_on(&b, None, 1, 0, 1, |tick| tick as f64).is_ok(),
        "without --drones the groups run as written"
    );
}

#[test]
fn los_bench_counts_pairs_in_range() {
    let r = bench_los(&test_ridges_bundle(), 20, 1_000_000.0, 1, 1);
    assert_eq!(r.pairs_in_range, 190);
}

#[test]
fn bench_links_times_every_method_and_measures_station_coverage() {
    let r = bench_links(&Arc::new(test_ridges_bundle()), 1, 10, 1);
    assert_eq!((r.nodes, r.pairs), (9, 36));
    let methods: Vec<(&str, f64)> = r.costs.iter().map(|c| (c.method, c.step_m)).collect();
    assert_eq!(
        methods,
        vec![
            ("line-of-sight", 10.0),
            ("knife-edge-march", 10.0),
            ("knife-edge-profile", 10.0),
            ("knife-edge-profile", 20.0)
        ]
    );
    assert_eq!(r.coverage.len(), 10);
    for agl in [150.0, 250.0] {
        let share = |antenna: f64| {
            r.coverage
                .iter()
                .find(|c| c.drone_agl_m == agl && c.antenna_m == antenna)
                .unwrap()
                .share
        };
        assert!(
            share(90.0) >= share(2.0),
            "a mast never loses coverage at {agl} m AGL"
        );
    }
    // The 2.54 km tile lies well inside range: a 90 m mast reaches all of it at 250 m AGL.
    assert!(
        r.coverage
            .iter()
            .any(|c| c.drone_agl_m == 250.0 && c.antenna_m == 90.0 && c.share >= 0.99)
    );
    assert!(r.agreement.iter().all(|a| a.pairs > 0));
}

#[test]
fn station_coverage_on_valley_watch_is_the_specs_table() {
    // M2 spec §3.3's table, %: the model's loss on the 100 m cell centres, to its printed digit.
    let table = [
        (150.0, [50.0, 57.4, 78.5, 82.2, 83.5]),
        (250.0, [54.0, 64.5, 88.0, 90.8, 91.3]),
    ];
    let measured =
        station_coverage(&load_bundle(&repo().join("scenarios/valley-watch.json")).unwrap());
    assert_eq!(measured.len(), 10);
    for (c, (agl, antenna, pct)) in measured.iter().zip(table.iter().flat_map(|(agl, row)| {
        [2.0, 30.0, 60.0, 90.0, 100.0]
            .into_iter()
            .zip(row)
            .map(move |(a, &p)| (*agl, a, p))
    })) {
        assert_eq!((c.drone_agl_m, c.antenna_m), (agl, antenna));
        assert!(
            (100.0 * c.share - pct).abs() <= 0.05,
            "{agl} m AGL, {antenna} m: {} %, the table {pct} %",
            100.0 * c.share
        );
    }
    // The committed figure D2 cites (`bench-links.json`, the release note's 54.0 → 90.8 %) is this
    // function's, share for share: the table's tolerance alone would let a shifted closure rule pass.
    let committed: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(repo().join("docs/perf/m2a/bench-links.json")).unwrap(),
    )
    .unwrap();
    let committed = committed["coverage"].as_array().unwrap();
    assert_eq!(committed.len(), measured.len());
    for (c, k) in measured.iter().zip(committed) {
        assert_eq!(
            (c.drone_agl_m, c.antenna_m),
            (
                k["drone_agl_m"].as_f64().unwrap(),
                k["antenna_m"].as_f64().unwrap()
            )
        );
        let share = k["share"].as_f64().unwrap();
        assert!(
            (c.share - share).abs() <= 1e-12,
            "{} m AGL, {} m: {} against the committed {share}",
            c.drone_agl_m,
            c.antenna_m,
            c.share
        );
    }
}

#[test]
fn writes_the_test_world_files() {
    let tmp = Scratch::new("skein-cli-world");
    let written = write_test_world(&tmp).unwrap();
    assert_eq!(written.len(), 16);
    for name in ["test-ridges", "straight-road", "ridge-handoff", "crossing"] {
        assert!(
            load_bundle(&tmp.join(format!("{name}.json"))).is_ok(),
            "{name}"
        );
    }
}

#[test]
fn the_ridge_handoff_check_reports_every_seed() {
    let s = handoff(&Arc::new(ridge_handoff_bundle()), 1, 4);
    assert_eq!(
        (s.seeds, s.crossings, s.successes, s.no_crossing),
        (4, 4, 4, 0)
    );
    assert_eq!(s.success_fraction, 1.0);
    assert!(s.failures.is_empty());
}

#[test]
fn the_tall_ridge_diagnostic_classifies_every_lost_tick() {
    assert_eq!(ridge_world(150.0).unwrap(), ridge_handoff_bundle());
    assert!(ridge_world(0.0).is_err() && ridge_world(f64::NAN).is_err());
    // On a 700 m ridge, seeds 1 and 2 each lose the vehicle during the crossing, as 9 of seeds
    // 1–20 do. Since custodians keep station (OD17a), a 350 m ridge loses it in only one seed of
    // 1–1,000 (937), too few to rest this test on.
    let s = handoff(&Arc::new(ridge_world(700.0).unwrap()), 1, 2);
    assert_eq!((s.seeds, s.crossings), (2, 2));
    assert!(s.successes < s.crossings, "{s:?}");
    assert_eq!(
        s.failed_infeasible + s.failed_missed,
        s.crossings - s.successes
    );
    let lost: u64 = s.failures.iter().map(|c| c.lost_ticks()).sum();
    assert!(lost > 0);
    assert_eq!(s.infeasible_ticks + s.missed_ticks, lost);
}

#[test]
fn the_custody_check_averages_seeds_in_order_against_the_threshold() {
    let mut bundle = crossing_bundle();
    bundle.scenario.duration_s = 60.0;
    let bundle = Arc::new(bundle);
    let c = check_custody(&bundle, 3, 0.5);
    assert_eq!(
        c.seeds.iter().map(|s| s.seed).collect::<Vec<_>>(),
        vec![1, 2, 3]
    );
    let mean = c.seeds.iter().map(|s| s.custody_fraction).sum::<f64>() / 3.0;
    assert_eq!(c.mean, mean);
    assert!(c.passed);
    assert!(!check_custody(&bundle, 3, 1.01).passed);
}

#[test]
fn check_custody_reports_churn_per_seed() {
    let mut b = crossing_bundle();
    b.scenario.duration_s = 120.0;
    let c = check_custody(&Arc::new(b), 2, 0.0);
    assert!(
        c.seeds
            .iter()
            .all(|s| s.churn.rapid <= s.churn.transfers && s.churn.flips <= s.churn.transfers)
    );
    assert!(serde_json::to_value(&c).unwrap()["seeds"][0]["churn"]["chains"].is_u64());
}

fn cut_world() -> skein_engine::ScenarioBundle {
    radio_crossing_bundle(vec![LinkCut {
        nodes: vec![5, 6],
        from_s: 20.0,
        to_s: 50.0,
    }])
}

/// `cut_world` 60 s long, with `cuts` instead of its own.
fn cut_world_with(cuts: Vec<LinkCut>) -> skein_engine::ScenarioBundle {
    let mut b = radio_crossing_bundle(cuts);
    b.scenario.duration_s = 60.0;
    b
}

#[test]
fn the_custody_chart_draws_each_arm_and_shades_each_cut() {
    let mut b = cut_world();
    b.scenario.duration_s = 60.0;
    let b = Arc::new(b);
    let s = custody_series(&b, 1).unwrap();
    assert_eq!(
        s.arms.iter().map(|a| a.arm.as_str()).collect::<Vec<_>>(),
        vec!["ideal channel", "radio, as scripted"]
    );
    assert_eq!((s.bin_s, s.windows_s.clone()), (10.0, vec![[20.0, 50.0]]));
    // Each arm is its own whole run: the ideal arm, then the scenario as written.
    let ideal = Arm {
        ideal: true,
        ..Arm::default()
    };
    for (arm, bundle) in s
        .arms
        .iter()
        .zip([Arc::new(ideal.apply(&b).unwrap()), Arc::clone(&b)])
    {
        let e = run(bundle, 1, b.duration_ticks(), &[]).unwrap().evaluation;
        assert_eq!(
            (arm.custody_fraction, &arm.custody_by_10s),
            (e.custody_fraction, &e.custody_by_10s),
            "{}",
            arm.arm
        );
        assert_eq!(arm.custody_by_10s.len(), 6);
    }
    let svg = custody_svg(&s);
    assert!(svg.starts_with("<svg") && svg.trim_end().ends_with("</svg>"));
    assert_eq!(svg.matches("link cut").count(), 1);
    let lines: Vec<&str> = svg.lines().filter(|l| l.starts_with("<polyline")).collect();
    assert_eq!(lines.len(), 2);
    // Drawn last arm first, so the ideal arm's dashed line lies on top.
    assert!(lines[1].contains("stroke-dasharray") && !lines[0].contains("stroke-dasharray"));
    for (line, arm) in lines.iter().zip(s.arms.iter().rev()) {
        let points = line
            .split("points=\"")
            .nth(1)
            .unwrap()
            .split('"')
            .next()
            .unwrap();
        assert_eq!(
            points.split(' ').count(),
            arm.custody_by_10s.len(),
            "one point per 10 s bin"
        );
    }
}

#[test]
fn an_ideal_scenario_has_the_one_arm_and_no_radio_arm_named() {
    // As written it would repeat its ideal arm, so the chart has one line, named by its channel.
    let mut b = crossing_bundle();
    b.scenario.duration_s = 30.0;
    let s = custody_series(&Arc::new(b), 1).unwrap();
    assert_eq!(
        s.arms.iter().map(|a| a.arm.as_str()).collect::<Vec<_>>(),
        ["ideal channel"]
    );
    let svg = custody_svg(&s);
    assert_eq!(
        svg.lines().filter(|l| l.starts_with("<polyline")).count(),
        1
    );
    assert!(!svg.contains("radio") && !svg.contains("link cut"));
}

#[test]
fn check_contact_passes_when_a_cut_pair_falls_silent_and_is_heard_again() {
    let mut b = cut_world();
    b.scenario.duration_s = 60.0;
    let c = check_contact(&Arc::new(b), 2).unwrap();
    assert!(c.passed, "{c:?}");
    assert_eq!(
        (c.contact_s, c.bound_s, c.seeds.len()),
        (5.0, CONTACT_BOUND_S, 2)
    );
    // The cut spans ticks [200, 500), on a loss-free flat world. Drones 5 and 6 heartbeat at ticks
    // ending in 5 and 4: last heard from ticks 195 and 194, silent at 246 and 245 (4.6 s); heard
    // again from ticks 505 and 504, at 506 and 505 (0.6 s). That second, 6 + 5 ticks, is the only
    // silence no cut explains.
    for s in &c.seeds {
        assert_eq!(
            (
                s.silent_after_s,
                s.stayed_silent,
                s.heard_again_s,
                s.other_silent_s,
                s.longest_other_silent_s
            ),
            (Some(4.6), true, Some(0.6), 1.1, 0.6),
            "{s:?}"
        );
        assert!(s.max_hops >= 1, "{s:?}");
    }
    assert!(
        check_contact(&Arc::new(crossing_bundle()), 1)
            .unwrap_err()
            .0
            .contains("check-contact needs a scenario with link cuts"),
        "it needs a cut"
    );
}

#[test]
fn check_contact_reads_every_group() {
    // The cut names drones 5 and 6, both in the second group of a 3 + 3 fleet: the check finds them
    // and reads the run as it reads the object form's.
    let mut one = radio_crossing_bundle(vec![LinkCut {
        nodes: vec![5, 6],
        from_s: 10.0,
        to_s: 25.0,
    }]);
    one.scenario.duration_s = 40.0;
    let g = one.scenario.fleet.groups()[0].clone();
    let mut two = one.clone();
    two.scenario.fleet = Fleet::Groups(vec![
        FleetSpec {
            count: 3,
            ..g.clone()
        },
        FleetSpec { count: 3, ..g },
    ]);
    let read = |b: ScenarioBundle| {
        check_contact(&Arc::new(b), 1)
            .map(|c| serde_json::to_string(&c).unwrap())
            .map_err(|e| e.0)
    };
    let a = read(one);
    assert!(a.is_ok(), "{a:?}");
    assert_eq!(read(two), a);
}

#[test]
fn a_cut_naming_the_station_separates_the_drones_it_does_not_name() {
    // The station keeps 5 and 6; drones 1–4 are cut off. Drone 1's heartbeat sent at tick 199
    // meets the cut at 200, so it is last heard from 189 and silent at 240; drone 2's, sent at 198,
    // lands, so it is silent at 249 (4.9 s). Drone 1's sent at 499 lands at 500, as the cut ends;
    // drone 2's sent at 498 does not, and it is heard again from 508, at 509 (0.9 s).
    let c = check_contact(
        &Arc::new(cut_world_with(vec![LinkCut {
            nodes: vec![0, 5, 6],
            from_s: 20.0,
            to_s: 50.0,
        }])),
        1,
    )
    .unwrap();
    assert!(c.passed, "{c:?}");
    let s = &c.seeds[0];
    assert_eq!(
        (s.silent_after_s, s.heard_again_s, s.other_silent_s),
        (Some(4.9), Some(0.9), 2.4),
        "{s:?}"
    );
}

#[test]
fn check_contact_fails_a_world_whose_drones_are_silent_with_no_cut_to_explain_it() {
    // The station's antenna loses 106 dB: it hears no drone, cut or not, though the drones still
    // hear each other.
    let mut b = cut_world_with(cut_world().scenario.link_cuts);
    b.scenario.radio.station_gain_dbi = -100.0;
    b.validate().unwrap();
    let c = check_contact(&Arc::new(b), 1).unwrap();
    assert!(!c.passed, "{c:?}");
    // Drones 1–4 are silent from tick 61, after the warm-up, to 600: 54 s each. Drones 5 and 6 are
    // silent before their cut, from 61 to 199, and after it, from 500 to 600: 24 s each, and
    // never heard again.
    let s = &c.seeds[0];
    assert_eq!(
        (
            s.silent_after_s,
            s.stayed_silent,
            s.heard_again_s,
            s.other_silent_s,
            s.longest_other_silent_s
        ),
        (Some(0.0), true, None, 264.0, 54.0),
        "{s:?}"
    );
}

#[test]
fn check_contact_refuses_a_scenario_it_cannot_judge() {
    let cut = |nodes: Vec<u32>, from_s, to_s| LinkCut {
        nodes,
        from_s,
        to_s,
    };
    let refusal = |cuts: Vec<LinkCut>, seeds| {
        check_contact(&Arc::new(cut_world_with(cuts)), seeds)
            .unwrap_err()
            .0
    };
    let every_node = (0..=6).collect();
    for (cuts, seeds, why) in [
        (
            vec![cut(every_node, 20.0, 50.0)],
            1,
            "link_cuts[0] to separate a drone from the station",
        ),
        (
            vec![cut(vec![5], 20.0, 50.0), cut(vec![6], 20.0, 25.0)],
            1,
            "link_cuts[1] to last longer than contact_s, 5 s",
        ),
        (
            vec![cut(vec![5], 10.0, 20.0), cut(vec![4, 5], 25.0, 40.0)],
            1,
            "drone 5's cuts more than 5 s apart, found ticks [100, 200) and [250, 400)",
        ),
        (
            vec![cut(vec![5], 20.0, 55.1)],
            1,
            "the run to last 5 s past every cut",
        ),
        (vec![cut(vec![5], 20.0, 50.0)], 0, "a seed"),
    ] {
        let err = refusal(cuts, seeds);
        assert!(err.contains(why), "{why}: {err}");
    }
    // A drone's cuts more than the bound apart are judged one by one, and a cut may end the bound
    // before the run does.
    for cuts in [
        vec![cut(vec![5], 10.0, 20.0), cut(vec![5], 25.1, 40.0)],
        vec![cut(vec![5], 20.0, 55.0)],
    ] {
        let c = check_contact(&Arc::new(cut_world_with(cuts)), 1).unwrap();
        assert!(c.passed, "{c:?}");
    }
}

/// A committed scenario, loaded.
fn scenario_file(name: &str) -> ScenarioBundle {
    load_bundle(&repo().join("scenarios").join(name)).unwrap()
}

/// `s` under `base`'s name and duration, the two fields a scenario derived from it renames.
fn renamed_as(mut s: Scenario, base: &Scenario) -> Scenario {
    (s.name, s.duration_s) = (base.name.clone(), base.duration_s);
    s
}

/// `s` with `base`'s name, duration, channel, mast and cuts: what is left must be `base`'s.
fn normalized(s: Scenario, base: &Scenario) -> Scenario {
    let mut s = renamed_as(s, base);
    (s.channel, s.mast, s.link_cuts) = (base.channel, base.mast, base.link_cuts.clone());
    s
}

/// Whether two bundles share their terrain and roads (compared apart, so a failure does not print
/// a whole tile).
fn same_ground(a: &ScenarioBundle, b: &ScenarioBundle) -> bool {
    a.terrain == b.terrain && a.roads == b.roads
}

#[test]
fn the_radio_scenarios_are_valley_watch_with_their_radio_sections() {
    let base = scenario_file("valley-watch.json");
    let mast = Some(MastSpec {
        height_m: 90.0,
        up_at_s: 0.0,
    });
    let cut = LinkCut {
        nodes: (36..=50).collect(),
        from_s: 300.0,
        to_s: 420.0,
    };
    for (file, name, duration_s, cuts) in [
        (
            "valley-watch-radio.json",
            "Valley Watch (radio) — Valley of Fire, NV",
            1200.0,
            vec![],
        ),
        (
            "cut-off.json",
            "Cut Off — Valley of Fire, NV",
            720.0,
            vec![cut],
        ),
    ] {
        let b = scenario_file(file);
        let s = &b.scenario;
        assert_eq!(
            (
                s.name.as_str(),
                s.duration_s,
                s.channel,
                s.mast,
                &s.link_cuts
            ),
            (name, duration_s, ChannelKind::Radio, mast, &cuts),
            "{file}"
        );
        // Everything else is Valley Watch's: the radio's parameters (its defaults), the patrol, the
        // areas, the fleet, the vehicles, the station, and the terrain and roads.
        assert_eq!(
            normalized(s.clone(), &base.scenario),
            base.scenario,
            "{file}"
        );
        assert!(same_ground(&b, &base), "{file}: terrain or roads differ");
    }
}

#[test]
fn an_arm_switches_only_its_sections_and_stays_valid() {
    let ideal = Arm {
        ideal: true,
        ..Arm::default()
    }
    .apply(&cut_world())
    .unwrap()
    .scenario;
    assert_eq!(
        (ideal.channel, ideal.mast, ideal.link_cuts.len()),
        (ChannelKind::Ideal, None, 0)
    );
    let uncut = Arm {
        cuts_off: true,
        ..Arm::default()
    }
    .apply(&cut_world())
    .unwrap()
    .scenario;
    assert_eq!(
        (uncut.channel, uncut.link_cuts.len()),
        (ChannelKind::Radio, 0)
    );
    assert_eq!(
        Arm {
            channel_radio: true,
            ..Arm::default()
        }
        .apply(&test_ridges_bundle())
        .unwrap()
        .scenario
        .channel,
        ChannelKind::Radio
    );
    assert_eq!(
        (
            Arm::default().name(),
            Arm {
                ideal: true,
                ..Arm::default()
            }
            .name()
            .as_deref()
        ),
        (None, Some("ideal"))
    );
    // Only: applied to Cut Off, the ideal arm is Valley Watch and the uncut arm Valley Watch
    // (radio), each but for Cut Off's name and length.
    let cut_off = scenario_file("cut-off.json");
    for (arm, file) in [
        (
            Arm {
                ideal: true,
                ..Arm::default()
            },
            "valley-watch.json",
        ),
        (
            Arm {
                cuts_off: true,
                ..Arm::default()
            },
            "valley-watch-radio.json",
        ),
    ] {
        let base = scenario_file(file);
        let b = arm.apply(&cut_off).unwrap();
        assert_eq!(
            renamed_as(b.scenario.clone(), &base.scenario),
            base.scenario,
            "{arm:?}"
        );
        assert!(same_ground(&b, &base), "{arm:?}: terrain or roads differ");
    }
}

#[test]
fn a_radio_run_reports_its_channel() {
    let s = run(Arc::new(cut_world()), 1, 600, &[]).unwrap();
    let ch = s.channel.as_ref().unwrap();
    assert!(ch.unreachable > 0 && ch.max_hops >= 1);
    assert!(serde_json::to_value(&s).unwrap()["evaluation"]["mesh_contact"].is_f64());
    assert!(
        serde_json::to_value(run(Arc::new(test_ridges_bundle()), 1, 10, &[]).unwrap())
            .unwrap()
            .get("channel")
            .is_none()
    );
}

#[test]
fn the_mast_and_cut_arms_each_leave_the_other_section_and_the_radio() {
    let mut masted = cut_world();
    masted.scenario.mast = Some(MastSpec {
        height_m: 90.0,
        up_at_s: 0.0,
    });
    let arm = |a: Arm| a.apply(&masted).unwrap().scenario;
    let no_mast = arm(Arm {
        mast_off: true,
        ..Arm::default()
    });
    assert_eq!(
        (no_mast.channel, no_mast.mast, &no_mast.link_cuts),
        (ChannelKind::Radio, None, &masted.scenario.link_cuts)
    );
    let uncut = arm(Arm {
        cuts_off: true,
        ..Arm::default()
    });
    assert_eq!(
        (uncut.channel, uncut.mast, uncut.link_cuts.len()),
        (ChannelKind::Radio, masted.scenario.mast, 0)
    );
    // The scenario as written is itself, and an arm touches nothing but its sections.
    assert_eq!(arm(Arm::default()), masted.scenario);
    let mut back = uncut.clone();
    back.link_cuts = masted.scenario.link_cuts.clone();
    assert_eq!(back, masted.scenario);
    assert_eq!(
        Arm {
            mast_off: true,
            cuts_off: true,
            ..Arm::default()
        }
        .name()
        .as_deref(),
        Some("mast off, cuts off")
    );
    // An arm is validated as a loaded scenario is: the radio takes at most 1,000 drones.
    let mut big = test_ridges_bundle();
    big.scenario.fleet.one_mut().unwrap().count = 1001;
    let radio = Arm {
        channel_radio: true,
        ..Arm::default()
    };
    assert!(
        radio
            .apply(&big)
            .unwrap_err()
            .0
            .contains("the radio channel takes at most 1000 drones")
    );
}
