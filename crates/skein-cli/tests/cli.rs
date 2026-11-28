use skein_cli::{
    Arm, CONTACT_BOUND_S, IdentityMeans, SeedIdentity, base64, bench_links, bench_los, bench_steps,
    bench_steps_on, check_contact, check_custody, check_identity, check_interference,
    custody_series, custody_svg, digest_stream, export_run, handoff, load_bundle, read_inputs,
    ridge_world, run, run_with_team_watch, station_coverage, test_worlds, write_test_world,
};
use skein_engine::evaluator::{
    BridgedSummary, EpisodeSummary, FromFirstAttended, IdentitySummary, NameCount, NamesSummary,
    OnDutySummary, ResolutionCounts, ResolutionSummary, SurplusSummary, UnattendedSummary,
};
use skein_engine::frame::{LINK_STRIDE, TRACK_STRIDE};
use skein_engine::scenario::{
    ChannelKind, Fleet, FleetSpec, LinkCut, MastSpec, Scenario, ScenarioBundle, tick_of,
};
use skein_engine::sim::{EventKind, Sim};
use skein_engine::testworld::{
    crossing_bundle, radio_crossing_bundle, ridge_handoff_bundle, straight_road_bundle,
    test_ridges_bundle,
};
use skein_engine::vehicles;
use skein_model::geom::Vec2;
use skein_model::params::{Allocation, Fallback, Helpers};
use skein_model::terrain::TerrainHeader;
use std::collections::BTreeMap;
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
    // Every committed scenario has its case. The other cases run fixtures: a committed scenario varied to reach a path
    // none of them runs, kept under tools/parity so that it is no world of the app's.
    let (fixtures, mut listed): (Vec<String>, Vec<String>) = cases
        .iter()
        .map(|c| c[1].clone())
        .partition(|path| path.starts_with("tools/parity/fixtures/"));
    listed.sort();
    let committed: Vec<String> = files_in("scenarios", ".json")
        .into_iter()
        .map(|n| format!("scenarios/{n}"))
        .collect();
    // One scenario has a second case, on another seed: Crossing's, whose resume falls inside an open duplicate (the
    // identity slice, v0.3.2). It runs the scenario as committed, so it needs no fixture.
    let twice: Vec<&Vec<String>> = (cases.iter())
        .filter(|c| c[1] == "scenarios/crossing.json")
        .collect();
    assert_eq!(
        twice.iter().map(|c| c[0].as_str()).collect::<Vec<_>>(),
        vec!["crossing", "crossing-open-duplicate"]
    );
    assert_ne!(twice[0][2], twice[1][2], "on two seeds");
    assert_eq!(listed.len(), committed.len() + 1);
    listed.dedup();
    assert_eq!(listed, committed);
    assert_eq!(
        fixtures,
        vec![
            PARITY_FIXTURE.to_owned(),
            CENTRAL_PARITY_FIXTURE.to_owned(),
            ALONE_PARITY_FIXTURE.to_owned(),
            SOLO_PARITY_FIXTURE.to_owned()
        ],
        "the four fixtures, and each file is listed"
    );
    assert_eq!(
        files_in("tools/parity/fixtures", ".json"),
        vec![
            "cut-off-central.json".to_owned(),
            "cut-off-controller-alone.json".to_owned(),
            "cut-off-each-for-itself.json".to_owned(),
            "stranded-default-altitudes.json".to_owned()
        ]
    );
}

const PARITY_FIXTURE: &str = "tools/parity/fixtures/stranded-default-altitudes.json";

/// The parity fixture is the committed Stranded with its altitudes left to the fleet's defaults, and nothing else: its
/// file is `scenarios/stranded.json` without the `drone` block, its terrain and roads named from where it lies, and
/// loaded it is that scenario's default-altitudes arm. The parity runners take a scenario file and no arm, so the arm
/// is written out; this holds the copy to its source.
#[test]
fn the_parity_fixture_is_stranded_at_the_default_altitudes_and_nothing_else() {
    let json = |path: &str| -> serde_json::Value {
        serde_json::from_str(&std::fs::read_to_string(repo().join(path)).unwrap()).unwrap()
    };
    let mut expected = json("scenarios/stranded.json");
    expected
        .as_object_mut()
        .unwrap()
        .remove("drone")
        .expect("Stranded sets its own altitudes");
    for key in ["terrain", "roads"] {
        expected[key] = format!("../../../scenarios/{}", expected[key].as_str().unwrap()).into();
    }
    assert_eq!(json(PARITY_FIXTURE), expected);
    let arm = Arm {
        default_altitudes: true,
        ..Arm::default()
    };
    let stranded = load_bundle(&repo().join("scenarios/stranded.json")).unwrap();
    let fixture = load_bundle(&repo().join(PARITY_FIXTURE)).unwrap();
    let mut at_defaults = arm.apply(&stranded).unwrap().scenario;
    (at_defaults.terrain, at_defaults.roads) = (
        fixture.scenario.terrain.clone(),
        fixture.scenario.roads.clone(),
    );
    assert_eq!(fixture.scenario, at_defaults);
}

const CENTRAL_PARITY_FIXTURE: &str = "tools/parity/fixtures/cut-off-central.json";

/// The central arm's parity fixture is the committed Cut Off with `custody.allocation` set to `central`, and nothing
/// else: its file is `scenarios/cut-off.json` with that one option, its terrain and roads named from where it lies, and
/// loaded it is that scenario's `--allocation central` arm. No committed scenario selects the arm; the parity runners
/// take a scenario file and no arm, so the arm is written out, and this holds the copy to its source.
#[test]
fn the_central_parity_fixture_is_cut_off_under_the_central_arm_and_nothing_else() {
    let json = |path: &str| -> serde_json::Value {
        serde_json::from_str(&std::fs::read_to_string(repo().join(path)).unwrap()).unwrap()
    };
    let mut expected = json("scenarios/cut-off.json");
    assert!(
        expected.get("custody").is_none(),
        "Cut Off sets no custody option"
    );
    expected["custody"] = serde_json::json!({ "allocation": "central" });
    for key in ["terrain", "roads"] {
        expected[key] = format!("../../../scenarios/{}", expected[key].as_str().unwrap()).into();
    }
    assert_eq!(json(CENTRAL_PARITY_FIXTURE), expected);
    let arm = Arm {
        allocation: Some(Allocation::Central),
        ..Arm::default()
    };
    assert_eq!(arm.name().as_deref(), Some("allocation central"));
    let cut_off = load_bundle(&repo().join("scenarios/cut-off.json")).unwrap();
    let fixture = load_bundle(&repo().join(CENTRAL_PARITY_FIXTURE)).unwrap();
    let mut central = arm.apply(&cut_off).unwrap().scenario;
    assert_ne!(central, cut_off.scenario);
    (central.terrain, central.roads) = (
        fixture.scenario.terrain.clone(),
        fixture.scenario.roads.clone(),
    );
    assert_eq!(fixture.scenario, central);
    // The arm changes that one option, and `--allocation auction` on the fixture is Cut Off again.
    let mut back = Arm {
        allocation: Some(Allocation::Auction),
        ..Arm::default()
    }
    .apply(&fixture)
    .unwrap()
    .scenario;
    (back.terrain, back.roads) = (
        cut_off.scenario.terrain.clone(),
        cut_off.scenario.roads.clone(),
    );
    assert_eq!(back, cut_off.scenario);
}

const ALONE_PARITY_FIXTURE: &str = "tools/parity/fixtures/cut-off-controller-alone.json";

/// The controller-alone arm's parity fixture is the committed Cut Off with `custody.allocation` set to `central` and
/// `custody.fallback` to `none`, and nothing else: loaded, it is that scenario's `--allocation central --fallback none`
/// arm, and one option away from the central arm's fixture.
#[test]
fn the_controller_alone_parity_fixture_is_cut_off_under_that_arm_and_nothing_else() {
    let json = |path: &str| -> serde_json::Value {
        serde_json::from_str(&std::fs::read_to_string(repo().join(path)).unwrap()).unwrap()
    };
    let mut expected = json(CENTRAL_PARITY_FIXTURE);
    expected["custody"]["fallback"] = "none".into();
    assert_eq!(json(ALONE_PARITY_FIXTURE), expected);
    let arm = Arm {
        allocation: Some(Allocation::Central),
        fallback: Some(Fallback::None),
        ..Arm::default()
    };
    assert_eq!(
        arm.name().as_deref(),
        Some("allocation central, fallback none")
    );
    let cut_off = load_bundle(&repo().join("scenarios/cut-off.json")).unwrap();
    let fixture = load_bundle(&repo().join(ALONE_PARITY_FIXTURE)).unwrap();
    assert!(fixture.scenario.custody.alone_without_orders());
    let mut alone = arm.apply(&cut_off).unwrap().scenario;
    (alone.terrain, alone.roads) = (
        fixture.scenario.terrain.clone(),
        fixture.scenario.roads.clone(),
    );
    assert_eq!(fixture.scenario, alone);
    // `--fallback auction` on it is the central arm's fixture.
    let central = load_bundle(&repo().join(CENTRAL_PARITY_FIXTURE)).unwrap();
    let back = Arm {
        fallback: Some(Fallback::Auction),
        ..Arm::default()
    }
    .apply(&fixture)
    .unwrap()
    .scenario;
    assert_eq!(back, central.scenario);
}

const SOLO_PARITY_FIXTURE: &str = "tools/parity/fixtures/cut-off-each-for-itself.json";

/// The each-for-itself arm's parity fixture is the central arm's with `custody.fallback` set to `solo`, and nothing
/// else: loaded, it is Cut Off's `--allocation central --fallback solo` arm.
#[test]
fn the_each_for_itself_parity_fixture_is_cut_off_under_that_arm_and_nothing_else() {
    let json = |path: &str| -> serde_json::Value {
        serde_json::from_str(&std::fs::read_to_string(repo().join(path)).unwrap()).unwrap()
    };
    let mut expected = json(CENTRAL_PARITY_FIXTURE);
    expected["custody"]["fallback"] = "solo".into();
    assert_eq!(json(SOLO_PARITY_FIXTURE), expected);
    let arm = Arm {
        allocation: Some(Allocation::Central),
        fallback: Some(Fallback::Solo),
        ..Arm::default()
    };
    assert_eq!(
        arm.name().as_deref(),
        Some("allocation central, fallback solo")
    );
    let cut_off = load_bundle(&repo().join("scenarios/cut-off.json")).unwrap();
    let fixture = load_bundle(&repo().join(SOLO_PARITY_FIXTURE)).unwrap();
    assert!(fixture.scenario.custody.solo_without_orders());
    let mut solo = arm.apply(&cut_off).unwrap().scenario;
    (solo.terrain, solo.roads) = (
        fixture.scenario.terrain.clone(),
        fixture.scenario.roads.clone(),
    );
    assert_eq!(fixture.scenario, solo);
}

/// No committed scenario selects the central arm or the controller alone: they are comparisons, reached by an arm flag
/// or a fixture alone, so no committed digest is either arm's.
#[test]
fn no_committed_scenario_selects_the_central_arm() {
    for name in files_in("scenarios", ".json") {
        let path = repo().join("scenarios").join(&name);
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(
            !text.contains("allocation") && !text.contains("fallback"),
            "{name}"
        );
        let s = Scenario::from_json(&text).unwrap();
        assert_eq!(s.custody.allocation, Allocation::Auction, "{name}");
        assert_eq!(s.custody.fallback, Fallback::Auction, "{name}");
    }
}

/// `skein run`'s summary is as committed unless the team's watch is asked for: the key is absent, and nothing else of the
/// summary differs with it there. The watch itself is a share per 10 s, bin for bin with custody's.
#[test]
fn a_run_reports_what_the_team_watched_only_when_asked() {
    let bundle = Arc::new(radio_crossing_bundle(Vec::new()));
    let plain = run(Arc::clone(&bundle), 1, 600, &[]).unwrap();
    let asked = run_with_team_watch(Arc::clone(&bundle), 1, 600, &[]).unwrap();
    let (mut a, b) = (
        serde_json::to_value(&asked).unwrap(),
        serde_json::to_value(&plain).unwrap(),
    );
    assert!(b.get("team_watch").is_none());
    let watch = a
        .as_object_mut()
        .unwrap()
        .remove("team_watch")
        .expect("asked for");
    assert_eq!(a, b);
    assert_eq!(watch["sample_period_s"], 1.0);
    let series = watch["watched_by_10s"].as_array().unwrap();
    assert_eq!(series.len(), plain.evaluation.custody_by_10s.len());
    let fraction = watch["watched_fraction"].as_f64().unwrap();
    assert!(fraction > 0.2 && fraction <= 1.0, "{fraction}");
    let mean = series.iter().map(|x| x.as_f64().unwrap()).sum::<f64>() / series.len() as f64;
    assert!(
        (mean - fraction).abs() < 1e-12,
        "six full bins: {mean} against {fraction}"
    );
    // Under the auction no drone ever has an order of the station's.
    assert_eq!(watch["without_order_fraction"], 1.0);
    assert!(
        watch["without_order_by_10s"]
            .as_array()
            .unwrap()
            .iter()
            .all(|x| *x == 1.0)
    );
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
fn mixed_operator_and_exercise_logs_replay_through_the_native_cli() {
    use skein_engine::jamming::InputEntry;
    let dir = Scratch::new("skein-cli-mixed-inputs");
    let path = dir.join("inputs.json");
    std::fs::write(
        &path,
        r#"[
        {"tick":5,"input":{"SetPatrolArea":{"center":{"e":1000,"n":1000},"radius":500}}},
        {"tick":10,"exercise":{"PlaceJammer":{"site":{"e":1000,"n":1000},"power_w":0.1}}},
        {"tick":70,"exercise":{"LiftJammer":{"id":1}}}
    ]"#,
    )
    .unwrap();
    let bundle = Arc::new(radio_crossing_bundle(vec![]));
    let inputs = read_inputs(Some(&path), &bundle).unwrap();
    assert!(matches!(inputs[0], InputEntry::Operator(_)));
    assert!(matches!(inputs[1], InputEntry::Exercise(_)));
    let a = digest_stream(Arc::clone(&bundle), 7, 100, &inputs).unwrap();
    let b = run(Arc::clone(&bundle), 7, 100, &inputs).unwrap();
    assert_eq!(a.digests.last().unwrap(), &b.final_digest);
    assert_eq!(
        a.digests,
        digest_stream(bundle, 7, 100, &inputs).unwrap().digests
    );
    let ideal = Arc::new(crossing_bundle());
    let error = read_inputs(Some(&path), &ideal).unwrap_err().to_string();
    assert!(
        error.contains("inputs.json: input 1:") && error.contains("radio channel"),
        "{error}"
    );
}

#[test]
fn invalid_exercise_logs_name_the_file_and_entry() {
    let dir = Scratch::new("skein-cli-invalid-exercise");
    let path = dir.join("inputs.json");
    std::fs::write(&path, r#"[{"tick":5,"exercise":{"LiftJammer":{"id":99}}}]"#).unwrap();
    let error = read_inputs(Some(&path), &Arc::new(radio_crossing_bundle(vec![])))
        .unwrap_err()
        .to_string();
    assert!(
        error.contains("inputs.json: input 0:") && error.contains("jammer 99"),
        "{error}"
    );
}

#[test]
fn interference_gate_supports_a_quiet_arm_and_refuses_ideal_or_no_seeds() {
    let mut bundle = radio_crossing_bundle(vec![]);
    bundle.scenario.duration_s = 5.0;
    let check = check_interference(&Arc::new(bundle.clone()), 2).unwrap();
    assert!(check.passed);
    assert_eq!((check.quiet_raised_ticks, check.unexplained_raises), (0, 0));
    assert!(
        check
            .seeds
            .iter()
            .all(|s| s.evidence.first_active_tick.is_none())
    );
    assert!(check_interference(&Arc::new(bundle), 0).is_err());
    assert!(check_interference(&Arc::new(crossing_bundle()), 1).is_err());
}

#[test]
fn contested_quiet_and_ideal_arms_remove_sources_and_keep_other_sections() {
    let contested = load_bundle(&repo().join("scenarios/valley-watch-contested.json")).unwrap();
    assert_eq!(contested.scenario.jammers.len(), 1);
    let radio = load_bundle(&repo().join("scenarios/valley-watch-radio.json")).unwrap();
    let quiet = Arm {
        jammers_off: true,
        ..Arm::default()
    }
    .apply(&contested)
    .unwrap();
    let mut normalized = quiet.scenario;
    normalized.name.clone_from(&radio.scenario.name);
    assert_eq!(normalized, radio.scenario);
    let ideal = Arm {
        ideal: true,
        ..Arm::default()
    }
    .apply(&contested)
    .unwrap();
    assert!(ideal.scenario.channel.is_ideal() && ideal.scenario.jammers.is_empty());
    assert_eq!(
        Arm {
            jammers_off: true,
            ..Arm::default()
        }
        .name()
        .as_deref(),
        Some("jammers off")
    );
    read_inputs(
        Some(&repo().join("scenarios/inputs/valley-watch-contested-parity.json")),
        &Arc::new(contested),
    )
    .unwrap();
}

#[test]
fn the_helpers_arm_sets_the_scenarios_helpers_and_is_named() {
    let none = radio_crossing_bundle(vec![]);
    assert_eq!(none.scenario.custody.helpers, Helpers::None);
    let mut climb = none.clone();
    climb.scenario.custody.helpers = Helpers::Climb;
    for (helpers, name, from, to) in [
        (Helpers::None, "helpers none", &climb, &none),
        (Helpers::Climb, "helpers climb", &none, &climb),
    ] {
        let arm = Arm {
            helpers: Some(helpers),
            ..Arm::default()
        };
        assert_eq!(arm.name().as_deref(), Some(name));
        assert_eq!(arm.apply(from).unwrap().scenario, to.scenario);
    }
    assert_eq!(
        Arm::default().apply(&climb).unwrap().scenario,
        climb.scenario,
        "without the flag the scenario keeps its own"
    );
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
    // Position error over the full association, and its fresh and stale parts (spec §6.8).
    let (fresh, stale) = (&e.position_error_fresh_m, &e.position_error_stale_m);
    assert_eq!(e.position_error_m.samples, fresh.samples + stale.samples);
    for key in [
        "position_error_m",
        "position_error_fresh_m",
        "position_error_stale_m",
    ] {
        assert!(json["evaluation"][key]["samples"].is_u64(), "{key}");
        assert!(json["evaluation"][key].get("p95").is_some(), "{key}");
    }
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
fn check_custody_from_another_first_seed_runs_those_seeds_as_the_gate_runs_its_own() {
    let mut bundle = crossing_bundle();
    bundle.scenario.duration_s = 60.0;
    let bundle = Arc::new(bundle);
    // Seeds 2 and 3 from a first seed of 2 are the second and third of the gate's 1 to 3, run for run.
    let from_two = skein_cli::check_custody_from(&bundle, 2, 2, 0.5);
    let from_one = check_custody(&bundle, 3, 0.5);
    assert_eq!(
        from_two.seeds.iter().map(|s| s.seed).collect::<Vec<_>>(),
        vec![2, 3]
    );
    assert_eq!(from_two.seeds[..], from_one.seeds[1..]);
    let mean = from_two
        .seeds
        .iter()
        .map(|s| s.custody_fraction)
        .sum::<f64>()
        / 2.0;
    assert_eq!(from_two.mean, mean);
    // The premise: the seeds do not read alike, so the two means differ.
    assert_ne!(from_two.mean, from_one.mean);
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
    // Beside the transfers, and part of them: those from a claim under another name.
    assert!((c.seeds.iter()).all(|s| s.churn.transfers_from_another_name <= s.churn.transfers));
    let churn = &serde_json::to_value(&c).unwrap()["seeds"][0]["churn"];
    assert!(churn["transfers_from_another_name"].is_u64(), "{churn}");
}

/// A seed's identity count with a different number in every figure, each a multiple of `k`.
fn identity_figures(seed: u64, k: u64) -> SeedIdentity {
    let f = k as f64;
    let episodes = |base: u64| EpisodeSummary {
        episodes: base * k,
        vehicle_ticks: (base + 1) * k,
        over_30s: (base + 2) * k,
        over_30s_vehicle_ticks: (base + 3) * k,
        longest_s: (base + 4) as f64 * f,
    };
    let count = |base: u64| NameCount {
        mean: base as f64 * f,
        total: (base + 1) * k,
        samples_with_any: (base + 2) * k,
    };
    SeedIdentity {
        seed,
        final_digest: format!("digest {seed}"),
        identity: IdentitySummary {
            ticks: 100 * k,
            duplicate_custody: episodes(10),
            duplicate_custody_bridged: BridgedSummary {
                gaps_under_ticks: 10,
                episodes: 15 * k,
                over_30s: 16 * k,
                longest_s: 17.0 * f,
            },
            surplus_custodians: SurplusSummary {
                mean: 20.0 * f,
                custodian_ticks: 21 * k,
                mean_under_two_names: 22.0 * f,
                custodian_ticks_under_two_names: 23 * k,
            },
            on_duty_beyond_slots: OnDutySummary {
                mean: 25.0 * f,
                drone_ticks: 26 * k,
            },
            unattended_vehicles: UnattendedSummary {
                mean: 30.0 * f,
                never_attended: 31 * k,
                from_first_attended: FromFirstAttended {
                    mean: 35.0 * f,
                    vehicle_ticks: 36 * k,
                    over_30s: 37 * k,
                },
                episodes: episodes(40),
            },
            names: NamesSummary {
                samples: 50 * k,
                names_on_two_vehicles: count(60),
                vehicles_under_two_names: count(70),
            },
            resolutions: resolution_figures(k),
        },
    }
}

/// A count of the claims resolved with a different number in every figure, each a multiple of `k`.
fn resolution_figures(k: u64) -> ResolutionSummary {
    let counts = |base: u64| ResolutionCounts {
        right_same_name: base * k,
        right_other_name: (base + 1) * k,
        wrong_same_name: (base + 2) * k,
        wrong_other_name: (base + 3) * k,
        missed: (base + 4) * k,
        unresolved: (base + 5) * k,
        claimant_on_no_vehicle: (base + 6) * k,
        track_on_no_vehicle: (base + 7) * k,
    };
    ResolutionSummary {
        read: 80 * k,
        by_rule: counts(81),
        by_name: counts(91),
        set_against_none_missed: 101 * k,
        set_against_none_unresolved: 102 * k,
        claims_not_kept: 103 * k,
    }
}

#[test]
fn the_identity_means_are_each_figures_mean_over_the_seeds_and_the_longest_in_any() {
    // Three seeds whose every figure is 1, 2 and 6 times a number of its own: each mean is 3 times that number, and
    // each longest 6 times it, so a figure read from another's field shows.
    let seeds = [
        identity_figures(1, 2),
        identity_figures(2, 6),
        identity_figures(3, 1),
    ];
    assert_eq!(
        IdentityMeans::of(&seeds),
        IdentityMeans {
            duplicate_episodes: 30.0,
            duplicate_vehicle_ticks: 33.0,
            duplicate_over_30s: 36.0,
            duplicate_over_30s_vehicle_ticks: 39.0,
            duplicate_longest_s: 84.0,
            duplicate_bridged_episodes: 45.0,
            duplicate_bridged_over_30s: 48.0,
            duplicate_bridged_longest_s: 102.0,
            surplus_custodians: 60.0,
            surplus_custodians_under_two_names: 66.0,
            on_duty_beyond_slots: 75.0,
            unattended_vehicles: 90.0,
            never_attended: 93.0,
            unattended_over_30s: 126.0,
            unattended_longest_s: 264.0,
            unattended_from_first_attended: 105.0,
            unattended_from_first_attended_over_30s: 111.0,
            names_on_two_vehicles: 180.0,
            vehicles_under_two_names: 210.0,
        }
    );
    // One seed's means are its own figures.
    let one = IdentityMeans::of(&seeds[..1]);
    assert_eq!(
        (one.duplicate_over_30s, one.duplicate_longest_s),
        (24.0, 28.0)
    );
}

#[test]
fn check_identity_counts_each_seed_as_the_run_does_and_averages_them_in_order() {
    let mut b = crossing_bundle();
    b.scenario.duration_s = 150.0;
    let bundle = Arc::new(b);
    let c = check_identity(&bundle, 5, 2);
    assert_eq!(
        c.seeds.iter().map(|s| s.seed).collect::<Vec<_>>(),
        vec![5, 6]
    );
    assert_eq!(
        (c.scenario.as_str(), c.drones, c.vehicles, c.ticks, &c.arm),
        ("Crossing", 6, 4, 1500, &None)
    );
    // Each seed's count is `skein run`'s for that seed, beside the digest that names the run.
    for s in &c.seeds {
        let r = run(Arc::clone(&bundle), s.seed, 1500, &[]).unwrap();
        assert_eq!(
            (&s.final_digest, &s.identity),
            (&r.final_digest, &r.evaluation.identity)
        );
        assert_eq!((s.identity.ticks, s.identity.names.samples), (1500, 1500));
    }
    assert_eq!(c.mean, IdentityMeans::of(&c.seeds));
    // The premise: there is something to count, and the two seeds do not count the same.
    let (a, b) = (&c.seeds[0].identity, &c.seeds[1].identity);
    assert!(a.duplicate_custody.episodes > 0 && b.unattended_vehicles.episodes.vehicle_ticks > 0);
    assert_ne!(a, b);
    // The claims resolved are the seeds' as one count: each figure is the sum of theirs. Both seeds read claims, in
    // different numbers, and some under another name than the track they were read as on.
    assert_eq!(c.resolutions, a.resolutions.plus(&b.resolutions));
    assert!(a.resolutions.read > 0 && b.resolutions.read > 0);
    assert_ne!(a.resolutions.read, b.resolutions.read);
    assert!(c.resolutions.by_rule.right_other_name > 0);
    assert_eq!(
        c.resolutions.by_rule.right_other_name,
        a.resolutions.by_rule.right_other_name + b.resolutions.by_rule.right_other_name
    );
    // As written it names no arm; the figures are integers and seconds under the names a reader pairs them by.
    let json = serde_json::to_value(&c).unwrap();
    assert!(json.get("arm").is_none());
    let first = &json["seeds"][0]["identity"];
    assert!(first["duplicate_custody"]["over_30s"].is_u64());
    assert!(first["unattended_vehicles"]["episodes"]["longest_s"].is_f64());
    assert!(json["mean"]["duplicate_over_30s"].is_f64());
    assert!(json["resolutions"]["by_rule"]["wrong_other_name"].is_u64());
    assert!(first["resolutions"]["by_name"]["missed"].is_u64());
    assert!(first["resolutions"]["read"].is_u64());
}

#[test]
fn several_seeds_claims_resolved_are_summed_figure_by_figure() {
    // Three seeds whose every figure is 2, 6 and 1 times a number of its own: each sum is 9 times that number, so a
    // figure summed into another's field shows.
    let seeds = [
        identity_figures(1, 2),
        identity_figures(2, 6),
        identity_figures(3, 1),
    ];
    let sum = (seeds.iter()).fold(ResolutionSummary::default(), |sum, s| {
        sum.plus(&s.identity.resolutions)
    });
    assert_eq!(sum, resolution_figures(9));
}

#[test]
fn the_drones_arm_changes_the_fleets_count_and_nothing_else() {
    let valley = scenario_file("valley-watch.json");
    let arm = Arm {
        drones: Some(12),
        ..Arm::default()
    };
    assert_eq!(arm.name().as_deref(), Some("drones 12"));
    let twelve = arm.apply(&valley).unwrap();
    // The scenario file with its count edited, read: the same scenario, on the same ground.
    let text = std::fs::read_to_string(repo().join("scenarios/valley-watch.json")).unwrap();
    let mut json: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(json["fleet"]["count"], 50);
    json["fleet"]["count"] = 12.into();
    assert_eq!(
        twelve.scenario,
        Scenario::from_json(&json.to_string()).unwrap()
    );
    assert!(same_ground(&twelve, &valley));
    // At its own size it is the scenario as written, though the arm is still named.
    let fifty = Arm {
        drones: Some(50),
        ..Arm::default()
    };
    assert_eq!(fifty.apply(&valley).unwrap(), valley);
    assert_eq!(fifty.name().as_deref(), Some("drones 50"));
    // The smaller fleet is the first twelve drones of the fifty, launched where they were, over the same vehicles.
    let (small, full) = (Sim::new(Arc::new(twelve), 7), Sim::new(Arc::new(valley), 7));
    assert_eq!((small.drones().len(), full.drones().len()), (12, 50));
    for (a, b) in small.drones().iter().zip(full.drones()) {
        assert_eq!((a.id, a.kin), (b.id, b.kin));
    }
    assert_eq!(small.vehicles(), full.vehicles());
}

#[test]
fn the_drones_arm_refuses_a_cut_naming_a_drone_it_drops_and_a_fleet_of_groups() {
    let cut_off = scenario_file("cut-off.json");
    let drones = |n: u32| Arm {
        drones: Some(n),
        ..Arm::default()
    };
    // Cut Off's cut names drones a fleet of twelve has not got: refused by name, as the file would be.
    let err = drones(12).apply(&cut_off).unwrap_err().0;
    assert!(
        err.contains("link_cuts[0].nodes names node")
            && err.contains("but the fleet has 12 drones"),
        "{err}"
    );
    // The cut names the fleet's last drone, so no smaller fleet is taken with it, and a larger one is.
    let highest = (cut_off.scenario.link_cuts.iter())
        .flat_map(|c| &c.nodes)
        .copied()
        .max()
        .unwrap();
    assert_eq!(highest, cut_off.scenario.fleet.count());
    let err = drones(highest - 1).apply(&cut_off).unwrap_err().0;
    assert!(err.contains(&format!("names node {highest}")), "{err}");
    assert!(drones(highest).apply(&cut_off).is_ok());
    assert!(drones(highest + 10).apply(&cut_off).is_ok());
    // With the cuts switched off the smaller fleet is taken: the fleet's size is set after the other switches.
    let uncut = Arm {
        cuts_off: true,
        ..drones(12)
    };
    assert_eq!(uncut.name().as_deref(), Some("cuts off, drones 12"));
    let b = uncut.apply(&cut_off).unwrap();
    assert_eq!(
        (b.scenario.fleet.count(), b.scenario.link_cuts.len()),
        (12, 0)
    );
    // A list of groups is refused: the flag does not choose which group shrinks.
    let mut grouped = test_ridges_bundle();
    let g = grouped.scenario.fleet.groups()[0].clone();
    grouped.scenario.fleet = Fleet::Groups(vec![
        FleetSpec {
            count: 2,
            ..g.clone()
        },
        FleetSpec { count: 3, ..g },
    ]);
    let err = drones(4).apply(&grouped).unwrap_err().0;
    assert!(err.contains("--drones needs a one-group fleet"), "{err}");
    assert!(Arm::default().apply(&grouped).is_ok());
    // The scenario's other bounds on a fleet still hold: more drones than the engine takes are refused.
    let err = drones(10_001).apply(&test_ridges_bundle()).unwrap_err().0;
    assert!(err.contains("fleet.count must be at most 10000"), "{err}");
}

fn watch_area_input() -> skein_model::msg::OperatorInput {
    skein_model::msg::OperatorInput::AddWatchArea(skein_model::mission::MissionArea {
        name: "Junction west".into(),
        priority: 2.0,
        polygon: vec![
            Vec2::new(1300.0, 2000.0),
            Vec2::new(1700.0, 2000.0),
            Vec2::new(1700.0, 2700.0),
            Vec2::new(1300.0, 2700.0),
        ],
    })
}

#[test]
fn check_intent_delivers_an_order_given_during_a_cut_to_every_cut_drone() {
    use skein_cli::check_intent;
    use skein_cli::intent::DESIGN_BOUND_S;
    use skein_engine::jamming::InputEntry;
    use skein_model::msg::ScheduledInput;
    let mut b = skein_engine::testworld::radio_crossing_bundle(vec![LinkCut {
        nodes: vec![5, 6],
        from_s: 20.0,
        to_s: 50.0,
    }]);
    b.scenario.duration_s = 130.0;
    let order = vec![InputEntry::Operator(ScheduledInput {
        tick: 300,
        input: watch_area_input(),
    })];
    let c = check_intent(&Arc::new(b), &order, 3, None).unwrap();
    assert!(c.passed, "{c:?}");
    for s in &c.seeds {
        assert!(s.all_delivered && s.coverage_ok, "{s:?}");
        assert_eq!(
            s.cut_off.iter().map(|d| d.drone).collect::<Vec<_>>(),
            vec![5, 6]
        );
        assert!(s.slowest_s.is_some_and(|x| x <= DESIGN_BOUND_S), "{s:?}");
    }
    assert_eq!(
        c.bound_s,
        c.seeds
            .iter()
            .filter_map(|s| s.slowest_s)
            .fold(0.0, f64::max)
            .ceil()
    );
    assert!(
        check_intent(&Arc::new(crossing_bundle()), &[], 1, None).is_err(),
        "it needs an order"
    );
}

fn intent_world(from_s: f64, to_s: f64, duration_s: f64) -> Arc<skein_engine::ScenarioBundle> {
    let mut b = radio_crossing_bundle(vec![LinkCut {
        nodes: vec![5, 6],
        from_s,
        to_s,
    }]);
    b.scenario.duration_s = duration_s;
    Arc::new(b)
}

fn order_at(tick: u64) -> Vec<skein_engine::jamming::InputEntry> {
    vec![skein_engine::jamming::InputEntry::Operator(
        skein_model::msg::ScheduledInput {
            tick,
            input: watch_area_input(),
        },
    )]
}

#[test]
fn check_intent_fails_when_its_bound_is_below_the_slowest_delivery() {
    use skein_cli::check_intent;
    let b = intent_world(20.0, 50.0, 130.0);
    let c = check_intent(&b, &order_at(300), 3, Some(0.05)).unwrap();
    assert!(!c.baseline && c.bound_s == 0.05);
    // Every seed is fine on its own; only the order statistic is over the bound.
    assert!(
        c.seeds
            .iter()
            .all(|s| s.measured && s.all_delivered && s.coverage_ok),
        "{c:?}"
    );
    assert!(c.p90_s.is_some_and(|p| p > 0.05), "{c:?}");
    assert!(!c.passed);
    let ok = check_intent(&b, &order_at(300), 3, Some(c.p90_s.unwrap())).unwrap();
    assert!(ok.passed, "a bound at the statistic passes");
}

#[test]
fn check_intent_refuses_a_scenario_without_link_cuts_and_fails_a_seed_with_nothing_cut_off() {
    use skein_cli::check_intent;
    let mut none = radio_crossing_bundle(vec![]);
    none.scenario.duration_s = 60.0;
    let e = check_intent(&Arc::new(none), &order_at(300), 1, None).unwrap_err();
    assert!(
        e.to_string().contains("needs a scenario with link cuts"),
        "{e}"
    );
    // The order at tick 100, before the cut at 20 s: nobody is cut off from that version.
    let early = check_intent(&intent_world(20.0, 50.0, 130.0), &order_at(100), 2, None).unwrap();
    assert!(
        early
            .seeds
            .iter()
            .all(|s| s.cut_off.is_empty() && !s.measured),
        "{early:?}"
    );
    assert!(!early.passed, "nothing measured is no pass");
}

#[test]
fn check_intent_fails_a_version_a_cut_drone_never_holds() {
    use skein_cli::check_intent;
    // The run ends at 40 s with 5 and 6 still cut off (the cut runs to 50 s).
    let c = check_intent(&intent_world(20.0, 50.0, 40.0), &order_at(300), 2, None).unwrap();
    for s in &c.seeds {
        assert!(
            s.measured && !s.all_delivered && s.slowest_s.is_none(),
            "{s:?}"
        );
        assert!(s.cut_off.iter().all(|d| d.delay_s.is_none()));
    }
    assert!(c.p90_s.is_none() && !c.passed);
}

#[test]
fn check_intent_fails_a_seed_whose_coverage_does_not_agree_in_time() {
    use skein_cli::check_intent;
    // The cut ends at 50 s and the run at 60 s: delivered, but only 10 s to agree on coverage.
    let c = check_intent(&intent_world(20.0, 50.0, 60.0), &order_at(300), 2, None).unwrap();
    for s in &c.seeds {
        assert!(s.measured && s.all_delivered, "{s:?}");
        assert!(!s.coverage_ok && s.coverage_agreed_s.is_none(), "{s:?}");
    }
    assert!(!c.passed);
}

#[test]
fn check_intent_delivers_by_the_drones_re_sends_when_the_heal_is_off_a_re_broadcast() {
    use skein_cli::check_intent;
    use skein_cli::intent::DESIGN_BOUND_S;
    use skein_engine::channel::{Outcome, PayloadKind};
    // The cut ends at tick 537, 37 ticks after the station's re-broadcast at 500: R5 holds the teammates' re-sends for
    // 50 ticks after that copy, so the first connected tick cannot deliver.
    let b = intent_world(20.0, 53.7, 130.0);
    let c = check_intent(&b, &order_at(300), 3, None).unwrap();
    assert!(c.passed, "{c:?}");
    for s in &c.seeds {
        assert!(s.all_delivered && s.measured, "{s:?}");
        assert!(
            s.cut_off.iter().all(|d| d.delay_s.is_some_and(|x| x > 0.1)),
            "more than one connected tick: {s:?}"
        );
        assert!(s.slowest_s.is_some_and(|x| x <= DESIGN_BOUND_S), "{s:?}");
    }
    // The copy that lands comes from a teammate, not the station: the station's next is the one at 600.
    let mut sim = Sim::new(Arc::clone(&b), 1);
    for e in order_at(300) {
        sim.schedule_entry(e).unwrap();
    }
    sim.set_delivery_log(true);
    let mut first_from_drone = None;
    for _ in 0..599 {
        sim.step();
        if first_from_drone.is_none() {
            first_from_drone = sim
                .deliveries()
                .iter()
                .find(|d| {
                    d.kind == PayloadKind::Intent
                        && d.outcome == Outcome::Delivered
                        && (d.to == 5 || d.to == 6)
                        && d.from != 0
                        && d.version.is_some_and(|v| v >= 1)
                })
                .map(|d| (d.from, sim.tick()));
        }
    }
    let (_, tick) = first_from_drone
        .expect("a drone re-sent the order to a cut drone before the station's copy at 600");
    assert!((537..600).contains(&tick), "{tick}");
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

// The run export (OD36): `skein export-run`, read back against the format and a second run.

/// The run export read back strictly, as `EXPORT-FORMAT.md` describes it: every field named, none
/// extra (`deny_unknown_fields`), none defaulted, and a nullable field present even when it is null.
/// Lines are read through `quote_numbers`, so each number is parsed from its own text.
mod format {
    use serde::Deserialize;
    use serde::de::{Deserializer, Error};

    /// A JSON number, parsed from its own text by Rust's exact parser: serde_json's default parse
    /// can miss a double's last bit, and the export's numbers are compared bit for bit.
    #[derive(Clone, Copy, Debug, PartialEq)]
    pub struct F(pub f64);

    /// A JSON integer: digits only, so a float written where the format has an integer is refused.
    #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
    pub struct I(pub u64);

    fn number_text<'de, D: Deserializer<'de>>(d: D) -> Result<String, D::Error> {
        let s = String::deserialize(d)?;
        match s.strip_prefix('#') {
            Some(t) => Ok(t.to_owned()),
            None => Err(D::Error::custom(format!(
                "expected a number, found the string {s:?}"
            ))),
        }
    }

    impl<'de> Deserialize<'de> for F {
        fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
            let t = number_text(d)?;
            t.parse()
                .map(F)
                .map_err(|_| D::Error::custom(format!("not a number: {t}")))
        }
    }

    impl<'de> Deserialize<'de> for I {
        fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
            let t = number_text(d)?;
            t.parse()
                .map(I)
                .map_err(|_| D::Error::custom(format!("not an integer: {t}")))
        }
    }

    /// A field that must be present and may be null: serde would read a missing `Option` as `None`.
    pub fn nullable<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
        d: D,
    ) -> Result<Option<T>, D::Error> {
        Option::deserialize(d)
    }

    pub type Point = [F; 2];
    pub type Ident = [I; 2];

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Header {
        #[serde(rename = "type")]
        pub kind: String,
        pub format: String,
        pub engine_version: String,
        pub scenario: ScenarioName,
        pub seed: I,
        #[serde(deserialize_with = "nullable")]
        pub arm: Option<String>,
        pub channel: String,
        pub tick_hz: I,
        pub ticks: I,
        pub every: I,
        pub station: Station,
        pub drones: Vec<I>,
        pub fleet_groups: Vec<Vec<I>>,
        pub vehicles: Vec<I>,
        pub areas: Vec<Area>,
        pub params: Params,
        pub link_cuts: Vec<Cut>,
        pub roads: Roads,
        pub terrain: Terrain,
        #[serde(deserialize_with = "nullable")]
        pub ridge_crest: Option<RidgeCrest>,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct ScenarioName {
        pub name: String,
        pub file: String,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Station {
        pub id: I,
        pub e: F,
        pub n: F,
        #[serde(deserialize_with = "nullable")]
        pub mast: Option<Mast>,
    }

    #[derive(Debug, Deserialize, PartialEq)]
    #[serde(deny_unknown_fields)]
    pub struct Mast {
        pub height_m: F,
        pub up_at_s: F,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Area {
        pub name: String,
        pub priority: F,
        pub polygon: Vec<Point>,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Params {
        pub sensor: Sensor,
        pub tracking: Tracking,
        pub radio: Radio,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Sensor {
        pub max_range_m: F,
        pub min_depression_deg: F,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Tracking {
        pub station_drop_s: F,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Radio {
        pub contact_s: F,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Cut {
        pub nodes: Vec<I>,
        pub from_s: F,
        pub to_s: F,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Roads {
        pub nodes: Vec<Point>,
        pub edges: Vec<Edge>,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Edge {
        pub a: I,
        pub b: I,
        pub points: Vec<Point>,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Terrain {
        pub cols: I,
        pub rows: I,
        pub cell_m: F,
        pub height_scale_m: F,
        pub height_offset_m: F,
        pub heights_b64: String,
    }

    #[derive(Debug, Deserialize, PartialEq)]
    #[serde(deny_unknown_fields)]
    pub struct RidgeCrest {
        pub points: Vec<Point>,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Tick {
        #[serde(rename = "type")]
        pub kind: String,
        pub tick: I,
        pub vehicles: Vec<Vehicle>,
        pub drones: Vec<Drone>,
        pub detected: Vec<I>,
        pub tracks: Vec<Track>,
        pub renames: Vec<Rename>,
        pub links: Vec<Link>,
        pub fleet_updates: Vec<FleetUpdate>,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Vehicle {
        pub id: I,
        pub e: F,
        pub n: F,
        pub u: F,
        pub ve: F,
        pub vn: F,
        pub heading_deg: F,
        pub edge: I,
        pub dwelling: bool,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Drone {
        pub id: I,
        pub e: F,
        pub n: F,
        pub u: F,
        #[serde(deserialize_with = "nullable")]
        pub duty: Option<Duty>,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Duty {
        pub kind: String,
        pub track: Ident,
        pub slot: I,
        #[serde(deserialize_with = "nullable")]
        pub e: Option<F>,
        #[serde(deserialize_with = "nullable")]
        pub n: Option<F>,
        #[serde(deserialize_with = "nullable")]
        pub cov: Option<[[F; 2]; 2]>,
        #[serde(deserialize_with = "nullable")]
        pub to: Option<I>,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Track {
        pub id: Ident,
        pub number: I,
        pub e: F,
        pub n: F,
        pub ve: F,
        pub vn: F,
        pub cov: [[F; 4]; 4],
        pub meas_tick: I,
        pub slots: I,
        pub high: bool,
    }

    #[derive(Debug, Deserialize, PartialEq)]
    #[serde(deny_unknown_fields)]
    pub struct Rename {
        pub tick: I,
        pub old: Ident,
        pub new: Ident,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct Link {
        pub drone: I,
        pub track: Ident,
        pub kind: String,
    }

    #[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
    #[serde(deny_unknown_fields)]
    pub struct FleetUpdate {
        pub id: I,
        pub reported_tick: I,
        pub received_tick: I,
        #[serde(deserialize_with = "nullable")]
        pub heard_station: Option<I>,
        #[serde(deserialize_with = "nullable")]
        pub held: Option<Held>,
    }

    #[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
    #[serde(deny_unknown_fields)]
    pub struct Held {
        pub track: Ident,
        pub slot: I,
        pub e: F,
        pub n: F,
        pub handover: bool,
    }

    #[derive(Debug, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub struct End {
        #[serde(rename = "type")]
        pub kind: String,
        pub records: I,
        pub last_tick: I,
        pub final_digest: String,
    }
}

/// `line` with every JSON number outside a string written as a string marked `#`, so `format`'s
/// number types read each one's own text.
fn quote_numbers(line: &str) -> String {
    let mut out = String::with_capacity(2 * line.len());
    let mut chars = line.chars().peekable();
    let (mut in_string, mut escaped) = (false, false);
    while let Some(c) = chars.next() {
        if in_string {
            out.push(c);
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                in_string = false;
            }
            continue;
        }
        match c {
            '"' => {
                in_string = true;
                out.push(c);
            }
            '-' | '0'..='9' => {
                out.push_str("\"#");
                out.push(c);
                while let Some(&d) = chars.peek() {
                    if !(d.is_ascii_digit() || matches!(d, '.' | 'e' | 'E' | '+' | '-')) {
                        break;
                    }
                    out.push(d);
                    chars.next();
                }
                out.push('"');
            }
            _ => out.push(c),
        }
    }
    out
}

fn parse<'a, T: serde::Deserialize<'a>>(quoted: &'a str) -> Result<T, serde_json::Error> {
    serde_json::from_str(quoted)
}

/// A JSON value's object keys in the order written, to hold each object to the format's field order.
enum Shape {
    Object(Vec<(String, Shape)>),
    Array(Vec<Shape>),
    Leaf,
}

impl<'de> serde::Deserialize<'de> for Shape {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> serde::de::Visitor<'de> for V {
            type Value = Shape;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("any JSON value")
            }
            fn visit_bool<E>(self, _: bool) -> Result<Shape, E> {
                Ok(Shape::Leaf)
            }
            fn visit_i64<E>(self, _: i64) -> Result<Shape, E> {
                Ok(Shape::Leaf)
            }
            fn visit_u64<E>(self, _: u64) -> Result<Shape, E> {
                Ok(Shape::Leaf)
            }
            fn visit_f64<E>(self, _: f64) -> Result<Shape, E> {
                Ok(Shape::Leaf)
            }
            fn visit_str<E>(self, _: &str) -> Result<Shape, E> {
                Ok(Shape::Leaf)
            }
            fn visit_unit<E>(self) -> Result<Shape, E> {
                Ok(Shape::Leaf)
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(self, mut a: A) -> Result<Shape, A::Error> {
                let mut items = Vec::new();
                while let Some(s) = a.next_element()? {
                    items.push(s);
                }
                Ok(Shape::Array(items))
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(self, mut a: A) -> Result<Shape, A::Error> {
                let mut fields = Vec::new();
                while let Some(kv) = a.next_entry()? {
                    fields.push(kv);
                }
                Ok(Shape::Object(fields))
            }
        }
        d.deserialize_any(V)
    }
}

/// Every object of the format, its fields in the order `EXPORT-FORMAT.md` lists them. No two share a
/// set of names, so an object is matched to its order by its names.
const FIELD_ORDERS: [&[&str]; 24] = [
    &[
        "type",
        "format",
        "engine_version",
        "scenario",
        "seed",
        "arm",
        "channel",
        "tick_hz",
        "ticks",
        "every",
        "station",
        "drones",
        "fleet_groups",
        "vehicles",
        "areas",
        "params",
        "link_cuts",
        "roads",
        "terrain",
        "ridge_crest",
    ],
    &["name", "file"],
    &["id", "e", "n", "mast"],
    &["height_m", "up_at_s"],
    &["name", "priority", "polygon"],
    &["sensor", "tracking", "radio"],
    &["max_range_m", "min_depression_deg"],
    &["station_drop_s"],
    &["contact_s"],
    &["nodes", "from_s", "to_s"],
    &["nodes", "edges"],
    &["a", "b", "points"],
    &[
        "cols",
        "rows",
        "cell_m",
        "height_scale_m",
        "height_offset_m",
        "heights_b64",
    ],
    &["points"],
    &[
        "type",
        "tick",
        "vehicles",
        "drones",
        "detected",
        "tracks",
        "renames",
        "links",
        "fleet_updates",
    ],
    &[
        "id",
        "e",
        "n",
        "u",
        "ve",
        "vn",
        "heading_deg",
        "edge",
        "dwelling",
    ],
    &["id", "e", "n", "u", "duty"],
    &["kind", "track", "slot", "e", "n", "cov", "to"],
    &[
        "id",
        "number",
        "e",
        "n",
        "ve",
        "vn",
        "cov",
        "meas_tick",
        "slots",
        "high",
    ],
    &["tick", "old", "new"],
    &["drone", "track", "kind"],
    &[
        "id",
        "reported_tick",
        "received_tick",
        "heard_station",
        "held",
    ],
    &["track", "slot", "e", "n", "handover"],
    &["type", "records", "last_tick", "final_digest"],
];

fn check_field_order(shape: &Shape, line: usize) {
    match shape {
        Shape::Leaf => {}
        Shape::Array(items) => items.iter().for_each(|s| check_field_order(s, line)),
        Shape::Object(fields) => {
            let names: Vec<&str> = fields.iter().map(|(k, _)| k.as_str()).collect();
            let mut sorted = names.clone();
            sorted.sort_unstable();
            let order = FIELD_ORDERS.iter().find(|o| {
                let mut s = o.to_vec();
                s.sort_unstable();
                s == sorted
            });
            assert_eq!(
                Some(&names[..]),
                order.map(|o| &o[..]),
                "line {line}: an object the format does not describe, or its fields out of order"
            );
            fields.iter().for_each(|(_, s)| check_field_order(s, line));
        }
    }
}

/// RFC 4648 base64, decoded: the test's own reading of `heights_b64`.
fn unbase64(text: &str) -> Vec<u8> {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    assert_eq!(text.len() % 4, 0, "padded to whole quads");
    let mut out = Vec::new();
    for quad in text.as_bytes().chunks(4) {
        let pad = quad.iter().filter(|&&c| c == b'=').count();
        let mut n = 0u32;
        for &c in quad {
            let v = if c == b'=' {
                0
            } else {
                ALPHABET
                    .iter()
                    .position(|&a| a == c)
                    .expect("base64 alphabet") as u32
            };
            n = n << 6 | v;
        }
        out.extend_from_slice(&n.to_be_bytes()[1..4 - pad]);
    }
    out
}

fn same(a: format::F, b: f64) -> bool {
    a.0.to_bits() == b.to_bits()
}

fn ident(id: skein_model::msg::TrackId) -> format::Ident {
    [
        format::I(u64::from(id.origin)),
        format::I(u64::from(id.seq)),
    ]
}

/// A fleet update as the format holds it: a station fleet entry's fields for drone `id`, taken in at
/// tick `received`.
fn fleet_update(
    id: u32,
    reported_tick: u64,
    heard_station: Option<u64>,
    held: Option<skein_model::msg::Held>,
    received: u64,
) -> format::FleetUpdate {
    format::FleetUpdate {
        id: format::I(u64::from(id)),
        reported_tick: format::I(reported_tick),
        received_tick: format::I(received),
        heard_station: heard_station.map(format::I),
        held: held.map(|h| format::Held {
            track: ident(h.slot.track),
            slot: format::I(u64::from(h.slot.index)),
            e: format::F(h.pos.e),
            n: format::F(h.pos.n),
            handover: h.handover,
        }),
    }
}

/// What a checked export exercised, so a test can require that its world still does.
#[derive(Debug, Default)]
struct Exercised {
    records: usize,
    renames_off_cadence: usize,
    west_headings: usize,
    handovers: usize,
    links: usize,
    held_updates: usize,
    two_slot_tracks: usize,
}

/// The export at `out`, read strictly as the format describes it and checked in lockstep with a
/// second run of `scenario` (as the arm `arm`) at `seed` for `ticks`, stepped beside the reader:
/// the header against the scenario and its tile files, each record against the run's own accessors
/// at its tick, the renames and fleet changes against every step since the record before, and the
/// format's §6 rules. `ridge` says whether the scenario is Ridge Handoff.
fn check_export(
    scenario: &Path,
    arm: Arm,
    seed: u64,
    ticks: u64,
    every: u64,
    ridge: bool,
    out: &Path,
) -> Exercised {
    use format::{F, I};
    let bundle = Arc::new(arm.apply(&load_bundle(scenario).unwrap()).unwrap());
    let sc = &bundle.scenario;
    let text = std::fs::read_to_string(out).unwrap();
    // JSON Lines: LF, no blank line, a final LF.
    assert!(text.ends_with('\n') && !text.contains("\n\n") && !text.contains('\r'));
    let lines: Vec<&str> = text.lines().collect();
    for (i, line) in lines.iter().enumerate() {
        check_field_order(&serde_json::from_str(line).unwrap(), i + 1);
    }
    let quoted: Vec<String> = lines.iter().map(|l| quote_numbers(l)).collect();
    // §6: a header of this format first, an end record last.
    let h: format::Header = parse(&quoted[0]).unwrap();
    let end: format::End = parse(quoted.last().unwrap()).unwrap();
    assert_eq!(
        (
            h.kind.as_str(),
            h.format.as_str(),
            h.engine_version.as_str()
        ),
        (
            "header",
            "skein-run-export-v1",
            skein_engine::ENGINE_VERSION
        )
    );
    assert_eq!(
        (h.scenario.name.as_str(), h.scenario.file.as_str()),
        (
            sc.name.as_str(),
            scenario.file_name().unwrap().to_str().unwrap()
        )
    );
    assert_eq!(
        (h.seed, h.arm.as_deref(), h.tick_hz, h.ticks, h.every),
        (I(seed), arm.name().as_deref(), I(10), I(ticks), I(every))
    );
    let channel = match sc.channel {
        ChannelKind::Ideal => "ideal",
        ChannelKind::Radio => "radio",
    };
    assert_eq!(h.channel, channel);
    assert_eq!(h.station.id, I(0));
    assert!(same(h.station.e, sc.ground_station.e) && same(h.station.n, sc.ground_station.n));
    assert_eq!(
        h.station.mast,
        sc.mast.map(|m| format::Mast {
            height_m: F(m.height_m),
            up_at_s: F(m.up_at_s),
        })
    );
    let ids = |r: std::ops::Range<u64>| r.map(I).collect::<Vec<_>>();
    assert_eq!(h.drones, ids(1..u64::from(sc.fleet.count()) + 1));
    let mut first = 0;
    let groups: Vec<Vec<I>> = (sc.fleet.groups().iter())
        .map(|g| {
            first += u64::from(g.count);
            ids(first - u64::from(g.count) + 1..first + 1)
        })
        .collect();
    assert_eq!(h.fleet_groups, groups);
    assert_eq!(h.vehicles, ids(0..u64::from(sc.vehicles.count)));
    let point = |p: &Vec2| [F(p.e), F(p.n)];
    assert_eq!(h.areas.len(), sc.areas.len());
    for (w, a) in h.areas.iter().zip(&sc.areas) {
        assert!(w.name == a.name && same(w.priority, a.priority));
        assert_eq!(w.polygon, a.polygon.iter().map(point).collect::<Vec<_>>());
    }
    let p = &h.params;
    assert!(
        same(p.sensor.max_range_m, sc.sensor.max_range_m)
            && same(p.sensor.min_depression_deg, sc.sensor.min_depression_deg)
            && same(p.tracking.station_drop_s, sc.tracking.station_drop_s)
            && same(p.radio.contact_s, sc.radio.contact_s)
    );
    assert_eq!(h.link_cuts.len(), sc.link_cuts.len());
    for (w, c) in h.link_cuts.iter().zip(&sc.link_cuts) {
        let nodes: Vec<I> = c.nodes.iter().map(|&n| I(n.into())).collect();
        assert!(w.nodes == nodes && same(w.from_s, c.from_s) && same(w.to_s, c.to_s));
    }
    let roads = &bundle.roads;
    assert_eq!(
        h.roads.nodes,
        roads.nodes().iter().map(point).collect::<Vec<_>>()
    );
    assert_eq!(h.roads.edges.len(), roads.edges().len());
    for (w, e) in h.roads.edges.iter().zip(roads.edges()) {
        assert_eq!((w.a, w.b), (I(e.a.into()), I(e.b.into())));
        assert_eq!(w.points, e.points().iter().map(point).collect::<Vec<_>>());
    }
    // The terrain as its own files hold it.
    let tile_path = scenario.parent().unwrap().join(&sc.terrain);
    let tile: TerrainHeader =
        serde_json::from_str(&std::fs::read_to_string(&tile_path).unwrap()).unwrap();
    let heights = std::fs::read(tile_path.parent().unwrap().join(&tile.heights)).unwrap();
    let t = &h.terrain;
    assert_eq!((t.cols, t.rows), (I(tile.cols.into()), I(tile.rows.into())));
    assert!(
        same(t.cell_m, tile.cell_m)
            && same(t.height_scale_m, tile.height_scale_m)
            && same(t.height_offset_m, tile.height_offset_m)
    );
    assert!(
        unbase64(&t.heights_b64) == heights,
        "heights_b64 is the tile's own height file"
    );
    let crest = ridge.then(|| format::RidgeCrest {
        points: vec![[F(2000.0), F(0.0)], [F(2000.0), F(2000.0)]],
    });
    assert_eq!(h.ridge_crest, crest);

    let records = &quoted[1..quoted.len() - 1];
    let mut sim = Sim::new(Arc::clone(&bundle), seed);
    let mut seen = Exercised::default();
    let (mut renames, mut changes) = (Vec::new(), Vec::new());
    let mut fleet = sim.station_fleet().clone();
    let mut replay: BTreeMap<I, format::FleetUpdate> = BTreeMap::new();
    let (mut track_rows, mut link_rows) = (Vec::new(), Vec::new());
    let mut k = 0;
    for _ in 0..ticks {
        sim.step();
        let t = sim.tick();
        for e in sim.drain_events() {
            if let EventKind::TrackRenamed { old, new, .. } = e.kind {
                seen.renames_off_cadence += usize::from(!t.is_multiple_of(every));
                renames.push(format::Rename {
                    tick: I(e.tick),
                    old: ident(old),
                    new: ident(new),
                });
            }
        }
        for (&id, e) in sim.station_fleet() {
            if fleet.get(&id) != Some(e) {
                changes.push(fleet_update(
                    id,
                    e.reported_tick,
                    e.heard_station,
                    e.held,
                    t,
                ));
            }
        }
        fleet = sim.station_fleet().clone();
        if !t.is_multiple_of(every) {
            continue;
        }
        // §6: each record's tick is the next multiple of `every`.
        let r: format::Tick = parse(&records[k]).unwrap_or_else(|e| panic!("record {k}: {e}"));
        k += 1;
        assert_eq!((r.kind.as_str(), r.tick), ("tick", I(t)));

        // §6: the header's vehicles and drones, each as the run has it.
        let vehicle_ids: Vec<I> = r.vehicles.iter().map(|v| v.id).collect();
        assert_eq!(vehicle_ids, h.vehicles);
        for (w, v) in r.vehicles.iter().zip(sim.vehicles()) {
            let (p, heading) = vehicles::pose(v, roads, &bundle.terrain);
            let vel = vehicles::velocity(v, roads);
            assert!(
                same(w.e, p.e)
                    && same(w.n, p.n)
                    && same(w.u, p.u)
                    && same(w.ve, vel.e)
                    && same(w.vn, vel.n),
                "tick {t}"
            );
            let deg = heading.to_degrees();
            let want = if deg < 0.0 { deg + 360.0 } else { deg };
            let written = w.heading_deg.0;
            assert!(
                (0.0..360.0).contains(&written)
                    && ((written - want).abs() < 1e-9
                        || ((want - 360.0).abs() < 1e-9 && written == 0.0)),
                "tick {t}: heading {heading} rad written as {written}°"
            );
            seen.west_headings += usize::from(heading < 0.0);
            assert_eq!((w.edge, w.dwelling), (I(v.edge.into()), v.dwell_s > 0.0));
        }
        let drone_ids: Vec<I> = r.drones.iter().map(|d| d.id).collect();
        assert_eq!(drone_ids, h.drones);
        for (w, d) in r.drones.iter().zip(sim.drones()) {
            assert!(same(w.e, d.kin.pos.e) && same(w.n, d.kin.pos.n) && same(w.u, d.kin.pos.u));
            let slot = d.brain.custody().and_then(|c| c.slot());
            match (&w.duty, slot) {
                (None, None) => {}
                (Some(duty), Some(slot)) => {
                    assert_eq!(
                        (duty.track, duty.slot),
                        (ident(slot.track), I(slot.index.into()))
                    );
                    assert!(
                        matches!(
                            (duty.kind.as_str(), duty.to),
                            ("custody", None) | ("handover", Some(_))
                        ),
                        "tick {t}: {duty:?}"
                    );
                    seen.handovers += usize::from(duty.to.is_some());
                    match d.brain.perception().track(slot.track) {
                        None => assert!(duty.e.is_none() && duty.n.is_none() && duty.cov.is_none()),
                        Some(tr) => {
                            let cov = tr.est.pos_cov();
                            let written = duty.cov.unwrap();
                            assert!(
                                same(duty.e.unwrap(), tr.est.x[0])
                                    && same(duty.n.unwrap(), tr.est.x[1])
                                    && (0..4)
                                        .all(|i| same(written[i / 2][i % 2], cov[i / 2][i % 2]))
                            );
                        }
                    }
                }
                other => panic!("tick {t} drone {}: {other:?}", d.id),
            }
        }
        let detected: Vec<I> = (0..sim.detected().len())
            .filter(|&v| sim.detected()[v])
            .map(|v| I(v as u64))
            .collect();
        assert_eq!(r.detected, detected, "tick {t}");

        // The operator picture: identities, values bit for bit, and the TRACK layer's numbers and slots.
        sim.write_operator_tracks(&mut track_rows);
        let picture = sim.operator_picture();
        assert_eq!(r.tracks.len(), picture.len());
        for ((w, tr), row) in r
            .tracks
            .iter()
            .zip(picture)
            .zip(track_rows.chunks(TRACK_STRIDE))
        {
            assert_eq!(
                (w.id, w.number, w.slots, w.high, w.meas_tick),
                (
                    ident(tr.id),
                    I(row[13] as u64),
                    I(row[12] as u64),
                    row[11] == 1.0,
                    I(tr.meas_tick)
                )
            );
            seen.two_slot_tracks += usize::from(w.slots == I(2));
            assert!(
                [w.e, w.n, w.ve, w.vn]
                    .iter()
                    .zip(tr.est.x)
                    .all(|(&a, b)| same(a, b))
            );
            assert!(
                (w.cov.iter().flatten())
                    .zip(tr.est.p.iter().flatten())
                    .all(|(&a, &b)| same(a, b))
            );
        }
        // Links: the LINK layer's rows, which `custody_holders` writes.
        sim.write_custody_links(&mut link_rows);
        let want: Vec<(I, format::Ident, &str)> = (link_rows.chunks(LINK_STRIDE))
            .map(|l| {
                let kind = if l[3] == 1.0 { "handover" } else { "custody" };
                (I(l[0] as u64), [I(l[1] as u64), I(l[2] as u64)], kind)
            })
            .collect();
        let got: Vec<(I, format::Ident, &str)> = (r.links.iter())
            .map(|l| (l.drone, l.track, l.kind.as_str()))
            .collect();
        assert_eq!(got, want, "tick {t}");
        for l in &r.links {
            assert!(
                h.drones.contains(&l.drone) && r.tracks.iter().any(|tr| tr.id == l.track),
                "§6: tick {t}: {l:?}"
            );
        }
        seen.links += r.links.len();

        // Every rename and every fleet change since the record before, each once, with its tick.
        assert_eq!(r.renames, std::mem::take(&mut renames), "tick {t}");
        changes.sort_by_key(|u: &format::FleetUpdate| u.id);
        assert_eq!(r.fleet_updates, std::mem::take(&mut changes), "tick {t}");
        for u in &r.fleet_updates {
            seen.held_updates += usize::from(u.held.is_some());
            replay.insert(u.id, *u);
        }
        // Replaying them gives the station's fleet knowledge.
        let station: Vec<format::FleetUpdate> = (sim.station_fleet().iter())
            .map(|(&id, e)| fleet_update(id, e.reported_tick, e.heard_station, e.held, 0))
            .collect();
        let replayed: Vec<format::FleetUpdate> = (replay.values())
            .map(|u| format::FleetUpdate {
                received_tick: I(0),
                ..*u
            })
            .collect();
        assert_eq!(replayed, station, "tick {t}");
    }
    // §6: the count agrees with `records`.
    assert_eq!(k, records.len());
    assert_eq!(
        (end.kind.as_str(), end.records, end.last_tick),
        ("end", I(k as u64), I(ticks / every * every))
    );
    assert_eq!(end.final_digest, sim.digest_hex());
    seen.records = k;
    seen
}

/// Crossing on the radio, drones 5 and 6 cut from the rest over [10, 20) s, 30 s long, written over
/// `dir`'s copy of the test world: within 300 ticks of seed 1 the station renames tracks at ticks
/// off a 7-tick cadence (the first at 211), drones hand tracks over, and vehicles drive west.
fn cut_world_file(dir: &Path) -> PathBuf {
    let path = dir.join("crossing.json");
    let mut json: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    json["duration_s"] = 30.0.into();
    json["channel"] = "radio".into();
    json["link_cuts"] = serde_json::json!([{ "nodes": [5, 6], "from_s": 10.0, "to_s": 20.0 }]);
    std::fs::write(&path, json.to_string()).unwrap();
    path
}

#[test]
fn an_export_reads_back_as_the_format_says_beside_a_second_run() {
    // Ridge Handoff and the cut world, each for 300 ticks at every tick and for 294 (42 × 7) at every
    // 7th, and an arm. Kills a dropped, renamed or extra field (the strict reader); fields out of the
    // format's order; fleet updates emitted at every record, or missed; renames lost between records
    // at a cadence over 1 (the cut world renames at tick 211); a heading in radians or in (−180, 180]
    // (its vehicles drive west); and links other than the LINK layer's.
    let dir = world_copy("skein-cli-export-format");
    let ridge = dir.join("ridge-handoff.json");
    let cut = cut_world_file(&dir);
    for (scenario, is_ridge) in [(&ridge, true), (&cut, false)] {
        let bundle = Arc::new(load_bundle(scenario).unwrap());
        for every in [1, 7] {
            // A cadence must divide the run.
            let ticks = 300 / every * every;
            let out = dir.join(format!("export-{every}.jsonl"));
            let end = export_run(
                Arc::clone(&bundle),
                scenario,
                1,
                ticks,
                every,
                &Arm::default(),
                &out,
                false,
            )
            .unwrap();
            let seen = check_export(scenario, Arm::default(), 1, ticks, every, is_ridge, &out);
            assert_eq!(end.records, seen.records as u64);
            if !is_ridge {
                // Handovers last a few ticks, none on a multiple of 7; renames fall between those.
                assert!(
                    seen.west_headings > 0
                        && seen.links > 0
                        && seen.held_updates > 0
                        && if every == 1 {
                            seen.handovers > 0
                        } else {
                            seen.renames_off_cadence > 0
                        },
                    "the cut world no longer exercises the export: {seen:?}"
                );
            }
        }
    }
    // The cut world with one area of priority 2 over the whole tile, so every track has two slots, as
    // its arm without cuts, at another seed, 100 ticks at every 50th: records at 50 and 100. Kills
    // slots not counted by the station's slot rule.
    let mut json: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&cut).unwrap()).unwrap();
    json["areas"] = serde_json::json!([{
        "name": "Whole tile",
        "priority": 2.0,
        "polygon": [[0.0, 0.0], [3000.0, 0.0], [3000.0, 3000.0], [0.0, 3000.0]]
    }]);
    let high = dir.join("crossing-high.json");
    std::fs::write(&high, json.to_string()).unwrap();
    let arm = Arm {
        cuts_off: true,
        ..Arm::default()
    };
    let bundle = Arc::new(arm.apply(&load_bundle(&high).unwrap()).unwrap());
    let out = dir.join("arm.jsonl");
    export_run(bundle, &high, 2, 100, 50, &arm, &out, false).unwrap();
    let seen = check_export(&high, arm, 2, 100, 50, false, &out);
    assert!(seen.records == 2 && seen.two_slot_tracks > 0, "{seen:?}");
}

#[test]
fn an_export_carries_the_mast_and_the_fleet_groups_as_written_and_as_the_mast_off_arm() {
    // The cut world with a mast of 90 m from 10 s and a fleet of two groups, 2 and 4 drones, as
    // written and as `--mast off`, 60 ticks: the header's mast is the arm's, its two numbers in
    // place, and its groups the scenario's. Kills the mast read before the arm, its height and time
    // swapped, and the groups written as one (review M-1's R15, R16, R19).
    let dir = world_copy("skein-cli-export-mast");
    let cut = cut_world_file(&dir);
    let mut json: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&cut).unwrap()).unwrap();
    json["mast"] = serde_json::json!({ "height_m": 90.0, "up_at_s": 10.0 });
    let (mut first, mut second) = (json["fleet"].clone(), json["fleet"].clone());
    first["count"] = 2.into();
    second["count"] = 4.into();
    json["fleet"] = serde_json::json!([first, second]);
    let path = dir.join("crossing-mast.json");
    std::fs::write(&path, json.to_string()).unwrap();
    let mast_off = Arm {
        mast_off: true,
        ..Arm::default()
    };
    for arm in [Arm::default(), mast_off] {
        let bundle = Arc::new(arm.apply(&load_bundle(&path).unwrap()).unwrap());
        assert_eq!(bundle.scenario.mast.is_some(), !arm.mast_off);
        let out = dir.join("mast.jsonl");
        export_run(bundle, &path, 1, 60, 1, &arm, &out, false).unwrap();
        check_export(&path, arm, 1, 60, 1, false, &out);
    }
}

#[test]
fn an_export_leaves_the_runs_digest_as_it_was() {
    // The end record's digest is `skein run`'s on Ridge Handoff (300 ticks) and on the cut world,
    // and a digest stream after an export is the one before it. Kills an export that steps the run
    // short of or past `--ticks`.
    let dir = world_copy("skein-cli-export-digest");
    let ridge = dir.join("ridge-handoff.json");
    let cut = cut_world_file(&dir);
    for scenario in [&ridge, &cut] {
        let bundle = Arc::new(load_bundle(scenario).unwrap());
        let before = digest_stream(Arc::clone(&bundle), 1, 300, &[])
            .unwrap()
            .digests;
        let out = dir.join("run.jsonl");
        let end = export_run(
            Arc::clone(&bundle),
            scenario,
            1,
            300,
            1,
            &Arm::default(),
            &out,
            false,
        )
        .unwrap();
        let summary = run(Arc::clone(&bundle), 1, 300, &[]).unwrap();
        assert_eq!(end.final_digest, summary.final_digest);
        assert_eq!(before.last(), Some(&end.final_digest));
        assert_eq!(digest_stream(bundle, 1, 300, &[]).unwrap().digests, before);
    }
}

#[test]
fn an_export_without_deliveries_is_unchanged_and_with_them_lists_each_outcome() {
    let dir = world_copy("skein-cli-export-deliveries");
    let cut = cut_world_file(&dir);
    let bundle = Arc::new(load_bundle(&cut).unwrap());
    let (plain, logged) = (dir.join("plain.jsonl"), dir.join("logged.jsonl"));
    export_run(
        Arc::clone(&bundle),
        &cut,
        1,
        60,
        10,
        &Arm::default(),
        &plain,
        false,
    )
    .unwrap();
    export_run(bundle, &cut, 1, 60, 10, &Arm::default(), &logged, true).unwrap();
    // Without the flag the export is the format as the strict reader knows it.
    check_export(&cut, Arm::default(), 1, 60, 10, false, &plain);
    assert!(
        !std::fs::read_to_string(&plain)
            .unwrap()
            .contains("deliveries")
    );
    let text = std::fs::read_to_string(&logged).unwrap();
    let ticks: Vec<&str> = text
        .lines()
        .filter(|l| l.contains(r#""type":"tick""#))
        .collect();
    assert_eq!(ticks.len(), 6);
    assert!(
        ticks.iter().all(|l| l.contains(r#""deliveries":[{"#)),
        "every record carries the outcomes since the one before"
    );
}

#[test]
fn two_exports_of_one_run_are_byte_identical_wherever_they_run() {
    // The cut world copied into two directories. Kills a time stamp, an unordered collection or a
    // directory in the output.
    let export = |name: &str| {
        let dir = world_copy(name);
        let scenario = cut_world_file(&dir);
        let out = dir.join("run.jsonl");
        let bundle = Arc::new(load_bundle(&scenario).unwrap());
        export_run(bundle, &scenario, 1, 300, 1, &Arm::default(), &out, false).unwrap();
        std::fs::read(&out).unwrap()
    };
    let (a, b) = (export("skein-cli-export-a"), export("skein-cli-export-b"));
    assert!(a == b, "two exports of one run differ");
    let header = std::str::from_utf8(&a).unwrap().lines().next().unwrap();
    assert!(
        header.contains(r#""scenario":{"name":"Crossing","file":"crossing.json"}"#),
        "{header}"
    );
}

#[test]
fn base64_meets_rfc_4648_and_round_trips_the_ridge_handoff_tile() {
    // RFC 4648 §10's vectors, then bytes that reach the alphabet's last two characters. Kills a
    // wrong alphabet, a missing or extra `=`, and a bit out of place.
    let vectors: [(&[u8], &str); 10] = [
        (b"", ""),
        (b"f", "Zg=="),
        (b"fo", "Zm8="),
        (b"foo", "Zm9v"),
        (b"foob", "Zm9vYg=="),
        (b"fooba", "Zm9vYmE="),
        (b"foobar", "Zm9vYmFy"),
        (&[0xfb, 0xef, 0xbe], "++++"),
        (&[0xff, 0xff, 0xff], "////"),
        (&[0xfb, 0xff], "+/8="),
    ];
    for (bytes, text) in vectors {
        assert_eq!(base64(bytes), text);
        assert_eq!(unbase64(text), bytes);
    }
    let tile = std::fs::read(repo().join("scenarios/tiles/ridge-handoff/height.u16")).unwrap();
    assert!(unbase64(&base64(&tile)) == tile);
}

#[test]
fn the_strict_reader_refuses_a_missing_an_extra_or_a_renamed_field() {
    // The round trip's reader is strict, so an export missing, adding or renaming a field fails it.
    let line = r#"{"type":"tick","tick":7,"vehicles":[{"id":0,"e":1.5,"n":2.0,"u":3.0,"ve":0.0,"vn":-1.0,"heading_deg":180.0,"edge":2,"dwelling":false}],"drones":[{"id":1,"e":1.0,"n":2.0,"u":3.0,"duty":null}],"detected":[0],"tracks":[],"renames":[],"links":[],"fleet_updates":[]}"#;
    let read = |l: &str| {
        parse::<format::Tick>(&quote_numbers(l))
            .map(|_| ())
            .map_err(|e| e.to_string())
    };
    read(line).unwrap();
    for (broken, why) in [
        (line.replace(r#","duty":null"#, ""), "missing field `duty`"),
        (
            line.replace("heading_deg", "heading"),
            "unknown field `heading`",
        ),
        (
            line.replace(r#""dwelling":false"#, r#""dwelling":false,"speed":1.0"#),
            "unknown field `speed`",
        ),
        (
            line.replace(r#""tick":7"#, r#""tick":7.0"#),
            "not an integer: 7.0",
        ),
        (
            line.replace(r#""e":1.5"#, r#""e":"1.5""#),
            "expected a number",
        ),
    ] {
        let err = read(&broken).unwrap_err();
        assert!(err.contains(why), "{broken}: {err}");
    }
}

/// A scenario's station map at one altitude, 250 m, with no areas: the 10,400-cell station grid alone, so the debug
/// build reads it quickly.
fn station_map_at_250(name: &str, jammed: bool) -> skein_cli::coverage::CoverageMap {
    let mut b = load_bundle(&repo().join("scenarios").join(name)).unwrap();
    b.scenario.areas.clear();
    b.scenario.drone.search_agl = 250.0;
    b.scenario.drone.observation_agl = [250.0; 3];
    let h = skein_cli::coverage::reach_margin_db(&b.scenario.radio);
    skein_cli::coverage::coverage_map(&b, true, h, jammed)
}

#[test]
fn the_jammed_map_of_valley_watch_contested_reaches_less_of_the_tile_than_the_quiet_one() {
    let (quiet, jammed) = (
        station_map_at_250("valley-watch-contested.json", false),
        station_map_at_250("valley-watch-contested.json", true),
    );
    assert!(!quiet.jammed && jammed.jammed);
    let (q, j) = (&quiet.layers[0], &jammed.layers[0]);
    assert_eq!((q.agl_m, j.agl_m), (250.0, 250.0));
    assert!(
        j.base_share < q.base_share && j.mast_share < q.mast_share,
        "jammed {j:?} against quiet {q:?}"
    );
}

#[test]
fn a_map_with_no_jammer_reads_the_same_jammed_or_quiet() {
    let (quiet, jammed) = (
        station_map_at_250("valley-watch-radio.json", false),
        station_map_at_250("valley-watch-radio.json", true),
    );
    let strip = |m: &skein_cli::coverage::CoverageMap| {
        let mut v = serde_json::to_value(m).unwrap();
        v.as_object_mut().unwrap().remove("jammed");
        v
    };
    assert_eq!(strip(&quiet), strip(&jammed), "every cell's margin too");
}

/// Radio Crossing with `cuts` on drones 5 and 6, run for `duration_s`. With `split`, the fleet is two groups, drones 1 to 4
/// and drones 5 and 6, so the cut drones are the members; without, it is one group.
fn reconnect_world(cuts: &[[f64; 2]], duration_s: f64, split: bool) -> Arc<ScenarioBundle> {
    let cuts = cuts
        .iter()
        .map(|&[from_s, to_s]| LinkCut {
            nodes: vec![5, 6],
            from_s,
            to_s,
        })
        .collect();
    let mut b = radio_crossing_bundle(cuts);
    b.scenario.duration_s = duration_s;
    if split {
        let g = b.scenario.fleet.groups()[0].clone();
        b.scenario.fleet = Fleet::Groups(vec![
            FleetSpec {
                count: g.count - 2,
                ..g.clone()
            },
            FleetSpec { count: 2, ..g },
        ]);
    }
    b.validate().expect("a valid world");
    Arc::new(b)
}

#[test]
fn check_reconnect_finds_the_episode_and_censors_a_group_that_never_returns() {
    use skein_cli::check_reconnect;
    // Drones 5 and 6, the last fleet group, cut from 20 s for the rest of the run: an episode that never ends. No jammer and
    // no second team is needed; the anchor is the first heartbeats after launch.
    let c = check_reconnect(&reconnect_world(&[[20.0, 600.0]], 60.0, true), &[], 2, None).unwrap();
    assert_eq!(c.members, vec![5, 6]);
    for s in &c.seeds {
        assert!(s.anchor_s.is_some_and(|a| a <= 1.5), "{s:?}");
        let e = s.episode_start_s.expect("the cut strands the group");
        assert!(e > 20.0 && e <= 25.1 && s.reconnect_s.is_none(), "{s:?}");
        assert_eq!((s.later_cuts, s.climbed), (0, 0), "{s:?}");
    }
    assert_eq!((c.no_episode, c.censored), (0, 2));
    assert!(!c.passed, "a p90 with every run censored fails");
    // The ideal channel cuts no drone off: refused.
    assert!(check_reconnect(&Arc::new(crossing_bundle()), &[], 1, None).is_err());
}

#[test]
fn check_reconnect_takes_every_drone_as_a_member_when_there_is_one_group() {
    use skein_cli::check_reconnect;
    let c = check_reconnect(
        &reconnect_world(&[[20.0, 600.0]], 60.0, false),
        &[],
        2,
        None,
    )
    .unwrap();
    assert_eq!(c.members, vec![1, 2, 3, 4, 5, 6]);
    // Drones 1 to 4 stay reconnected, so some member always is: no episode, and a seed without one fails the check.
    assert!(c.seeds.iter().all(|s| s.episode_start_s.is_none()), "{c:?}");
    assert_eq!(c.no_episode, 2);
    assert!(!c.passed);
}

#[test]
fn check_reconnect_fails_a_seed_that_is_cut_off_again_and_counts_a_short_cut_as_a_blip() {
    use skein_cli::check_reconnect;
    // One cut, 20 to 50 s: an episode that ends, and the first baseline passes on its own bounds.
    let one =
        check_reconnect(&reconnect_world(&[[20.0, 50.0]], 130.0, true), &[], 3, None).unwrap();
    assert!(one.passed && one.baseline, "{one:?}");
    for s in &one.seeds {
        let r = s.reconnect_s.expect("heard again after the cut");
        assert!(r > 25.0 && r < 32.0, "{s:?}");
        assert_eq!((s.later_cuts, s.blips), (0, 0), "{s:?}");
        assert!(s.all_reconnected_s.is_some_and(|a| a >= r) && s.all_heard_s.is_some());
    }
    assert_eq!(
        one.bounds.p90_s,
        Some(
            one.seeds
                .iter()
                .filter_map(|s| s.reconnect_s)
                .fold(0.0, f64::max)
                .ceil()
        ),
        "X(3 of 3), rounded up"
    );
    // A second cut, 80 to 110 s: a later cut in every seed, and the check fails whatever the bounds.
    let two = check_reconnect(
        &reconnect_world(&[[20.0, 50.0], [80.0, 110.0]], 130.0, true),
        &[],
        3,
        None,
    )
    .unwrap();
    for s in &two.seeds {
        assert_eq!(s.later_cuts, 1, "{s:?}");
        assert!(
            s.longest_later_cut_s > 25.0 && s.longest_later_cut_s < 32.0,
            "{s:?}"
        );
    }
    assert_eq!(two.later_cut_seeds, 3);
    assert!(!two.passed, "a later cut fails the check");
    // A cut of 8 s leaves no member reconnected for under 5 s (a heartbeat is fresh for 5 s): a blip, never an episode.
    let blip =
        check_reconnect(&reconnect_world(&[[20.0, 28.0]], 60.0, true), &[], 3, None).unwrap();
    for s in &blip.seeds {
        assert!(s.blips == 1 && s.episode_start_s.is_none(), "{s:?}");
    }
    assert_eq!((blip.blips, blip.no_episode), (3, 3));
}

#[test]
fn check_reconnect_reports_an_order_given_inside_the_episode_from_the_heal() {
    use skein_cli::check_reconnect;
    use skein_engine::jamming::InputEntry;
    use skein_model::msg::ScheduledInput;
    let order = |tick| {
        vec![InputEntry::Operator(ScheduledInput {
            tick,
            input: watch_area_input(),
        })]
    };
    let world = reconnect_world(&[[20.0, 50.0]], 130.0, true);
    // The order at 30 s falls inside the episode (about 25 to 51 s) and lands as the cut lifts. Reported from the heal: the
    // time from the episode's end to every member holding it, 0 when they hold it by then (here the members hear the
    // station a few ticks before the station counts one of them reconnected).
    let c = check_reconnect(&world, &order(300), 3, None).unwrap();
    for s in &c.seeds {
        let (start, len) = (s.episode_start_s.unwrap(), s.reconnect_s.unwrap());
        assert_eq!(s.order_s, Some(30.0), "{s:?}");
        let after = s.order_after_heal_s.expect("an order inside the episode");
        let landed = s.order_landed_s.expect("it lands");
        assert!(landed > 19.0 && landed < 22.0, "{s:?}");
        let from_heal = (30.0 + landed - (start + len)).max(0.0);
        assert!((after - from_heal).abs() < 1e-9 && after <= 12.0, "{s:?}");
    }
    assert_eq!(c.orders_in_episode, 3);
    assert!(c.order_after_heal_median_s.is_some());
    assert!(c.order_after_heal_max_s >= c.order_after_heal_median_s);
    // The same order at 5 s, before the cut: it lands at once, and nothing is reported from the heal.
    let c = check_reconnect(&world, &order(50), 3, None).unwrap();
    for s in &c.seeds {
        assert!(s.order_landed_s.is_some_and(|l| l <= 2.0), "{s:?}");
        assert_eq!(s.order_after_heal_s, None, "{s:?}");
    }
    assert_eq!(
        (c.orders_in_episode, c.order_after_heal_median_s),
        (0, None)
    );
}

#[test]
fn export_run_replays_an_input_log() {
    use skein_cli::export_run_with;
    use skein_engine::jamming::InputEntry;
    use skein_model::msg::ScheduledInput;
    let dir = world_copy("skein-cli-export-inputs");
    let scenario = cut_world_file(&dir);
    let bundle = Arc::new(load_bundle(&scenario).unwrap());
    let order = vec![InputEntry::Operator(ScheduledInput {
        tick: 100,
        input: watch_area_input(),
    })];
    let export = |name: &str, inputs: &[InputEntry]| {
        let out = dir.join(name);
        export_run_with(
            Arc::clone(&bundle),
            &scenario,
            1,
            300,
            100,
            &Arm::default(),
            &out,
            false,
            inputs,
        )
        .unwrap()
        .final_digest
    };
    let with = export("with.jsonl", &order);
    // The run exported is the one `skein digest --inputs` steps, and not the run without the order.
    let stream = digest_stream(Arc::clone(&bundle), 1, 300, &order).unwrap();
    assert_eq!(Some(&with), stream.digests.last());
    assert_ne!(with, export("without.jsonl", &[]));
}

/// A run that is censored beside one that reconnects, through the gate itself: Stranded cut short at 50 s. Seed 1 is cut
/// off at 24.9 s and heard again 18.9 s later; seed 2 is cut off at 38.8 s and is still cut off when the run ends. The
/// censored run sorts last among the two, so the median is seed 1's time and there is no p90, and no bound to gate on.
#[test]
fn check_reconnect_ranks_a_censored_run_last_among_its_seeds() {
    use skein_cli::check_reconnect;
    let mut b = load_bundle(&repo().join("scenarios/stranded.json")).unwrap();
    b.scenario.duration_s = 50.0;
    b.validate().expect("a valid world");
    let c = check_reconnect(&Arc::new(b), &[], 2, None).unwrap();
    assert_eq!(
        c.seeds
            .iter()
            .map(|s| (s.episode_start_s, s.reconnect_s))
            .collect::<Vec<_>>(),
        vec![(Some(24.9), Some(18.9)), (Some(38.8), None)]
    );
    assert_eq!((c.no_episode, c.censored), (0, 1));
    assert_eq!((c.median_s, c.p90_s), (Some(18.9), None));
    assert_eq!((c.bounds.median_s, c.bounds.p90_s), (None, None));
    assert!(!c.passed);
}

/// The default-altitudes arm flies a scenario at the fleet's default search and observation altitudes and changes
/// nothing else: Stranded, written for 150 m, flies at 250 m and at 150, 250 and 350 m, and a scenario that sets no
/// altitude is the scenario as written.
#[test]
fn the_default_altitudes_arm_resets_a_scenarios_altitudes_and_nothing_else() {
    use skein_model::params::DroneParams;
    let arm = Arm {
        default_altitudes: true,
        ..Arm::default()
    };
    assert_eq!(arm.name().as_deref(), Some("default altitudes"));
    let stranded = load_bundle(&repo().join("scenarios/stranded.json")).unwrap();
    assert_eq!(
        (
            stranded.scenario.drone.search_agl,
            stranded.scenario.drone.observation_agl
        ),
        (150.0, [150.0; 3]),
        "not vacuous: Stranded sets its own"
    );
    let at_defaults = arm.apply(&stranded).unwrap();
    let d = DroneParams::default();
    assert_eq!(
        (
            at_defaults.scenario.drone.search_agl,
            at_defaults.scenario.drone.observation_agl
        ),
        (d.search_agl, d.observation_agl)
    );
    let mut back = at_defaults.scenario.clone();
    back.drone = stranded.scenario.drone.clone();
    assert_eq!(back, stranded.scenario, "nothing else moved");
    let cut_off = load_bundle(&repo().join("scenarios/cut-off.json")).unwrap();
    assert_eq!(arm.apply(&cut_off).unwrap().scenario, cut_off.scenario);
}

/// §13: "A member that is heard but deaf does not end it." Radio Crossing with a station that transmits 100 dB down: it
/// hears every drone, and no drone hears it. A drone that has never heard the station is deaf from 10 s on (§7.2), so the
/// members count as reconnected from their first heartbeats to 10.0 s and none does after, to the end of the run, though
/// the station hears them all.
#[test]
fn check_reconnect_counts_a_member_the_station_hears_as_cut_off_while_it_is_deaf() {
    use skein_cli::check_reconnect;
    let mut b = (*reconnect_world(&[], 60.0, false)).clone();
    b.scenario.radio.station_tx_dbm -= 100.0;
    let b = Arc::new(b);
    let c = check_reconnect(&b, &[], 1, None).unwrap();
    let s = &c.seeds[0];
    assert!(s.anchor_s.is_some_and(|a| a <= 1.5), "{s:?}");
    assert_eq!(
        (s.episode_start_s, s.reconnect_s),
        (Some(10.1), None),
        "{s:?}"
    );
    assert_eq!((c.no_episode, c.censored), (0, 1));
    let mut sim = Sim::new(Arc::clone(&b), 1);
    for _ in 0..b.duration_ticks() {
        sim.step();
    }
    assert!(
        sim.station_contact().all(|c| c.heard),
        "not vacuous: the station hears every drone at the run's end"
    );
}

/// With a scripted jammer the count starts at its first switch-on, not at the launch (§13's anchor). Radio Crossing, its
/// members cut off over [5, 20) s and again over [35, 55) s. Without a jammer the first cut is the episode and the second
/// a later cut. With a source that switches on at 25 s, at a power that raises no level, the first cut is before the
/// anchor and is not counted: the second is the episode.
#[test]
fn check_reconnect_starts_its_count_at_a_scripted_jammers_first_switch_on() {
    use skein_cli::check_reconnect;
    let world = reconnect_world(&[[5.0, 20.0], [35.0, 55.0]], 80.0, true);
    let plain = check_reconnect(&world, &[], 2, None).unwrap();
    for s in &plain.seeds {
        assert!(s.anchor_s.is_some_and(|a| a <= 1.5), "{s:?}");
        assert!(s.episode_start_s.is_some_and(|e| e < 20.0), "{s:?}");
        assert_eq!(s.later_cuts, 1, "{s:?}");
    }
    let mut b = (*world).clone();
    b.scenario.jammers = vec![
        serde_json::from_value(serde_json::json!({
            "site": { "e": 1500.0, "n": 1500.0 },
            "power_w": 1e-12,
            "on": [[25.0, 80.0]]
        }))
        .unwrap(),
    ];
    b.validate().expect("a valid world");
    let jammed = check_reconnect(&Arc::new(b), &[], 2, None).unwrap();
    for s in &jammed.seeds {
        assert_eq!(s.anchor_s, Some(25.0), "{s:?}");
        assert!(s.episode_start_s.is_some_and(|e| e > 35.0), "{s:?}");
        assert_eq!((s.later_cuts, s.blips), (0, 0), "{s:?}");
    }
}

/// What a run exercised of the release and the relay (reported, not gated), on a world that reaches them: drones 5 and 6
/// cut off from 20 to 80 s and again from 85 to 120 s, with the climb on. One of the pair climbs at 29 s. After the first
/// cut the station names it, and on seed 1 it holds its slot for 1.6 s as the relay before a teammate's bid takes it. In
/// the second cut it goes 10 s unnamed and lapses. After that cut its checks pass from 130 s, the station lists it at its
/// sixth passing turn, and it starts down at 180.1 s.
#[test]
fn check_reconnect_reports_what_a_run_exercised_of_the_release_and_the_relay() {
    use skein_cli::check_reconnect;
    use skein_cli::reconnect::Exercised;
    let world = reconnect_world(&[[20.0, 80.0], [85.0, 120.0]], 220.0, true);
    let mut b = (*world).clone();
    b.scenario.custody.helpers = Helpers::Climb;
    let c = check_reconnect(&Arc::new(b), &[], 2, None).unwrap();
    let seed_1 = Exercised {
        climbs: 1,
        descents: 1,
        one_way_climbs: 0,
        relay_slot_ticks: 16,
        relay_lapses: 1,
    };
    let seed_2 = Exercised {
        relay_slot_ticks: 0,
        ..seed_1
    };
    assert_eq!(
        c.seeds.iter().map(|s| s.exercised).collect::<Vec<_>>(),
        vec![seed_1, seed_2]
    );
    assert_eq!(
        c.exercised,
        Exercised {
            climbs: 2,
            descents: 2,
            one_way_climbs: 0,
            relay_slot_ticks: 16,
            relay_lapses: 2,
        }
    );
    for s in &c.seeds {
        let climb = &s.climbs[0];
        assert_eq!(
            (climb.climbed_s, climb.down_s, climb.one_way),
            (29.0, Some(180.1), false),
            "{s:?}"
        );
    }
    // The same world without the climb reaches none of it.
    let none = check_reconnect(&world, &[], 1, None).unwrap();
    assert_eq!(none.exercised, Exercised::default());
}

/// Stranded as committed, seed 1, both arms: the team is cut off by terrain, a drone climbs, the station names it
/// and the team is heard again; with no help it stays cut off to the end of the run. Loose bounds: the baselines in
/// `docs/perf/m2c/` hold the figures.
#[test]
fn stranded_is_cut_off_and_heard_again_by_a_climb_and_never_without_one() {
    use skein_cli::check_reconnect;
    let bundle = Arc::new(load_bundle(&repo().join("scenarios/stranded.json")).unwrap());
    let climb = check_reconnect(&bundle, &[], 1, None).unwrap();
    assert_eq!(
        climb.members,
        vec![1, 2, 3, 4, 5, 6],
        "one team: every drone"
    );
    for s in &climb.seeds {
        let (start, len) = (s.episode_start_s.unwrap(), s.reconnect_s.unwrap());
        assert!(start > 10.0 && (5.0..=120.0).contains(&len), "{s:?}");
        assert_eq!(s.later_cuts, 0, "{s:?}");
        // A drone climbs inside the episode and carries the heal. The station hears it, then names it in its next
        // heartbeat: it is the relay within 2 s of the episode's end.
        let first = &s.climbs[0];
        assert!(
            first.climbed_s > start && first.climbed_s < start + len,
            "{s:?}"
        );
        assert!(
            first.named_s.is_some_and(|n| n <= start + len + 2.0),
            "{s:?}"
        );
        assert!(s.credited.contains(&first.drone), "{s:?}");
        assert!(s.custody > 0.5, "{s:?}");
        // The climber is still up at the run's end, and had not heard the station for 10 s when it climbed.
        assert_eq!((first.down_s, first.one_way), (None, false), "{s:?}");
    }
    assert!(climb.passed && climb.custody_mean > 0.5);
    // Of the release and the relay, seed 1 reaches the hover alone: no descent, no slot held as the relay, no lapse.
    assert_eq!(
        climb.exercised,
        skein_cli::reconnect::Exercised {
            climbs: 1,
            ..Default::default()
        }
    );
    let arm = Arm {
        helpers: Some(Helpers::None),
        ..Arm::default()
    };
    let none = check_reconnect(&Arc::new(arm.apply(&bundle).unwrap()), &[], 1, None).unwrap();
    for s in &none.seeds {
        assert!(
            s.episode_start_s.is_some() && s.reconnect_s.is_none(),
            "{s:?}"
        );
        assert_eq!((s.climbed, s.credited.len()), (0, 0), "{s:?}");
        assert!(s.custody < 0.1, "{s:?}");
    }
    assert_eq!(none.censored, 1);
    assert!(!none.passed);
}
