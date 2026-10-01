//! Native tools: headless runs, digest streams, benchmarks, test-world files and the web
//! contract's fixtures.

pub mod fixtures;

use serde::Serialize;
use skein_engine::DT;
use skein_engine::channel::ChannelStats;
use skein_engine::evaluator::{CUSTODY_RULE, ChurnSummary, CustodyRule, Evaluation};
use skein_engine::handoff::{HandoffSummary, ridge_crossing};
use skein_engine::links::{LossMethod, bench_nodes, bench_round, culled_pairs, pair_count};
use skein_engine::scenario::{ChannelKind, Scenario, ScenarioBundle, ScenarioError};
use skein_engine::sim::{Metrics, Sim};
use skein_engine::testworld::{
    TestWorldFiles, crossing_files, ridge_handoff_bundle_with, ridge_handoff_files,
    straight_road_files, test_ridges_files,
};
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::{GROUND_STATION, ScheduledInput};
use skein_model::radio::{self, RadioParams};
use skein_model::rng::{Stream, draw, unit};
use skein_model::terrain::{TerrainError, TerrainHeader};
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[derive(Debug)]
pub struct CliError(pub String);

impl std::fmt::Display for CliError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for CliError {}

fn read_bytes(path: &Path) -> Result<Vec<u8>, CliError> {
    std::fs::read(path).map_err(|e| CliError(format!("{}: {e}", path.display())))
}

fn read_text(path: &Path) -> Result<String, CliError> {
    std::fs::read_to_string(path).map_err(|e| CliError(format!("{}: {e}", path.display())))
}

fn write_text(path: &Path, text: &str) -> Result<(), CliError> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| CliError(format!("{}: {e}", dir.display())))?;
    }
    std::fs::write(path, text).map_err(|e| CliError(format!("{}: {e}", path.display())))
}

/// Load a scenario file and the terrain and road files it references.
pub fn load_bundle(scenario_path: &Path) -> Result<ScenarioBundle, CliError> {
    let at = |path: &Path, e: &dyn std::fmt::Display| CliError(format!("{}: {e}", path.display()));
    let scenario_json = read_text(scenario_path)?;
    let scenario = Scenario::from_json(&scenario_json).map_err(|e| at(scenario_path, &e))?;
    let base = scenario_path.parent().unwrap_or(Path::new("."));
    let header_path = base.join(&scenario.terrain);
    let header_json = read_text(&header_path)?;
    let header: TerrainHeader = serde_json::from_str(&header_json)
        .map_err(|e| CliError(format!("{}: terrain header: {e}", header_path.display())))?;
    let heights_path = header_path.parent().unwrap_or(base).join(&header.heights);
    let heights = read_bytes(&heights_path)?;
    let roads_path = base.join(&scenario.roads);
    let roads_json = read_text(&roads_path)?;
    ScenarioBundle::from_parts(&scenario_json, &header_json, &heights, &roads_json).map_err(|e| {
        // Name the file that caused the error.
        let path = match &e {
            ScenarioError::Json(_) | ScenarioError::Invalid(_) => scenario_path,
            ScenarioError::Terrain(
                TerrainError::HeightBytes { .. }
                | TerrainError::HeightCount { .. }
                | TerrainError::NonFinite,
            ) => &heights_path,
            ScenarioError::Terrain(_) => &header_path,
            ScenarioError::Roads(_) => &roads_path,
        };
        at(path, &e)
    })
}

/// Read a recorded operator input log for `bundle`'s scenario, refusing any input the engine
/// cannot apply: its content, and its tick (after the start, at most the run's last). The error
/// names the file and the input.
pub fn read_inputs(
    path: Option<&Path>,
    bundle: &Arc<ScenarioBundle>,
) -> Result<Vec<ScheduledInput>, CliError> {
    let Some(p) = path else {
        return Ok(Vec::new());
    };
    let inputs: Vec<ScheduledInput> = serde_json::from_str(&read_text(p)?)
        .map_err(|e| CliError(format!("{}: {e}", p.display())))?;
    let refused =
        |i: usize, e: &dyn std::fmt::Display| CliError(format!("{}: input {i}: {e}", p.display()));
    for (i, s) in inputs.iter().enumerate() {
        s.input.validate().map_err(|e| refused(i, &e))?;
    }
    // The engine's own check of each tick, as a run schedules the log.
    let mut sim = Sim::new(Arc::clone(bundle), 0);
    for (i, s) in inputs.iter().enumerate() {
        sim.schedule(s.clone()).map_err(|e| refused(i, &e))?;
    }
    Ok(inputs)
}

/// A paired arm of a scenario (M2 spec §13): the same scenario and seeds, differing only in the
/// sections it switches.
/// - `ideal` drops the radio, the mast and the cuts.
/// - `channel_radio` switches the radio on, keeping the scenario's own sections.
/// - `mast_off` drops the mast, and `cuts_off` the scripted link cuts.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Arm {
    pub ideal: bool,
    pub channel_radio: bool,
    pub mast_off: bool,
    pub cuts_off: bool,
}

impl Arm {
    /// The arm of `bundle`: a pure transform of its scenario, validated as a loaded one is.
    pub fn apply(&self, bundle: &ScenarioBundle) -> Result<ScenarioBundle, CliError> {
        let mut b = bundle.clone();
        let s = &mut b.scenario;
        if self.ideal {
            (s.channel, s.mast) = (ChannelKind::Ideal, None);
            s.link_cuts.clear();
        }
        if self.channel_radio {
            s.channel = ChannelKind::Radio;
        }
        if self.mast_off {
            s.mast = None;
        }
        if self.cuts_off {
            s.link_cuts.clear();
        }
        b.validate().map_err(|e| CliError(e.to_string()))?;
        Ok(b)
    }

    /// How a summary names the arm; `None` for the scenario as written.
    pub fn name(&self) -> Option<String> {
        let on = [
            (self.ideal, "ideal"),
            (self.channel_radio, "radio"),
            (self.mast_off, "mast off"),
            (self.cuts_off, "cuts off"),
        ];
        let parts: Vec<&str> = on
            .into_iter()
            .filter_map(|(on, name)| on.then_some(name))
            .collect();
        (!parts.is_empty()).then(|| parts.join(", "))
    }
}

fn scheduled_sim(
    bundle: Arc<ScenarioBundle>,
    seed: u64,
    inputs: &[ScheduledInput],
) -> Result<Sim, CliError> {
    let mut sim = Sim::new(bundle, seed);
    for (i, s) in inputs.iter().enumerate() {
        sim.schedule(s.clone())
            .map_err(|e| CliError(format!("input {i}: {e}")))?;
    }
    Ok(sim)
}

#[derive(Debug, Serialize)]
pub struct DigestStream {
    pub scenario: String,
    pub seed: u64,
    pub ticks: u64,
    pub digests: Vec<String>,
}

pub fn digest_stream(
    bundle: Arc<ScenarioBundle>,
    seed: u64,
    ticks: u64,
    inputs: &[ScheduledInput],
) -> Result<DigestStream, CliError> {
    let scenario = bundle.scenario.name.clone();
    let mut sim = scheduled_sim(bundle, seed, inputs)?;
    let mut digests = Vec::with_capacity(ticks as usize);
    for _ in 0..ticks {
        sim.step();
        digests.push(sim.digest_hex());
    }
    Ok(DigestStream {
        scenario,
        seed,
        ticks,
        digests,
    })
}

/// Messages and encoded bytes one node sends per second.
#[derive(Debug, PartialEq, Serialize)]
pub struct NodeLoad {
    pub messages_per_s: f64,
    pub bytes_per_s: f64,
}

/// Message load (spec §6.8): the ground station, the mean drone and the busiest drone.
#[derive(Debug, PartialEq, Serialize)]
pub struct MessageLoad {
    pub station: NodeLoad,
    pub drone_mean: NodeLoad,
    pub drone_max: NodeLoad,
    pub busiest_drone: Option<u32>,
}

pub fn message_load(m: &Metrics, seconds: f64) -> MessageLoad {
    let rate = |msgs: f64, bytes: f64| NodeLoad {
        messages_per_s: msgs / seconds.max(f64::MIN_POSITIVE),
        bytes_per_s: bytes / seconds.max(f64::MIN_POSITIVE),
    };
    let node = |i: usize| {
        (
            m.sent_by_node.get(i).copied().unwrap_or(0),
            m.bytes_by_node.get(i).copied().unwrap_or(0),
        )
    };
    let drones = m.sent_by_node.len().saturating_sub(1);
    let (mut msgs, mut bytes) = (0u64, 0u64);
    let mut busiest: Option<(usize, u64)> = None;
    for i in 1..=drones {
        let (n, b) = node(i);
        msgs += n;
        bytes += b;
        if busiest.is_none_or(|(_, most)| b > most) {
            busiest = Some((i, b));
        }
    }
    let count = drones.max(1) as f64;
    let (station_msgs, station_bytes) = node(0);
    let (max_msgs, max_bytes) = busiest.map_or((0, 0), |(i, _)| node(i));
    MessageLoad {
        station: rate(station_msgs as f64, station_bytes as f64),
        drone_mean: rate(msgs as f64 / count, bytes as f64 / count),
        drone_max: rate(max_msgs as f64, max_bytes as f64),
        busiest_drone: busiest.map(|(i, _)| i as u32),
    }
}

/// `skein run` output; committed per scenario under `docs/metrics/` (spec §8.1).
#[derive(Debug, Serialize)]
pub struct RunSummary {
    pub scenario: String,
    pub seed: u64,
    pub ticks: u64,
    pub final_digest: String,
    pub drones: usize,
    pub vehicles: usize,
    pub metrics: Metrics,
    pub load: MessageLoad,
    pub evaluation: Evaluation,
    /// The paired arm run (`Arm::name`); absent for the scenario as written.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arm: Option<String>,
    /// The radio's delivery figures (M2 spec §13); absent on the ideal channel.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel: Option<ChannelStats>,
}

pub fn run(
    bundle: Arc<ScenarioBundle>,
    seed: u64,
    ticks: u64,
    inputs: &[ScheduledInput],
) -> Result<RunSummary, CliError> {
    let scenario = bundle.scenario.name.clone();
    let mut sim = scheduled_sim(bundle, seed, inputs)?;
    for _ in 0..ticks {
        sim.step();
    }
    Ok(RunSummary {
        scenario,
        seed,
        ticks,
        final_digest: sim.digest_hex(),
        drones: sim.drones().len(),
        vehicles: sim.vehicles().len(),
        metrics: sim.metrics().clone(),
        load: message_load(sim.metrics(), ticks as f64 * DT),
        evaluation: sim.evaluation(),
        arm: None,
        channel: sim.radio().map(|c| c.stats().clone()),
    })
}

/// Run `f` for each seed on every core, returning the results in seed order. Each run is an
/// independent deterministic simulation, so the result does not depend on the thread count.
fn per_seed<T: Send>(seeds: &[u64], f: impl Fn(u64) -> T + Sync) -> Vec<T> {
    let workers = std::thread::available_parallelism()
        .map_or(1, |n| n.get())
        .clamp(1, seeds.len().max(1));
    let chunk = seeds.len().div_ceil(workers).max(1);
    let f = &f;
    std::thread::scope(|scope| {
        let handles: Vec<_> = seeds
            .chunks(chunk)
            .map(|part| scope.spawn(move || part.iter().map(|&s| f(s)).collect::<Vec<T>>()))
            .collect();
        handles
            .into_iter()
            .flat_map(|h| h.join().expect("a seed run panicked"))
            .collect()
    })
}

/// The Ridge Handoff check (spec §8.1, §13) over seeds `first .. first + seeds`.
pub fn handoff(bundle: &Arc<ScenarioBundle>, first: u64, seeds: u64) -> HandoffSummary {
    let list: Vec<u64> = (first..first + seeds).collect();
    HandoffSummary::of(per_seed(&list, |seed| ridge_crossing(bundle, seed)))
}

/// The Ridge Handoff world generated with a ridge `height_m` high, for the tall-ridge diagnostic
/// (`skein handoff --ridge-height`). The committed world is 150 m.
pub fn ridge_world(height_m: f64) -> Result<ScenarioBundle, CliError> {
    if !(height_m.is_finite() && height_m > 0.0 && height_m <= 1000.0) {
        return Err(CliError(format!(
            "--ridge-height must be in (0, 1000] m, found {height_m}"
        )));
    }
    Ok(ridge_handoff_bundle_with(height_m))
}

#[derive(Debug, PartialEq, Serialize)]
pub struct SeedCustody {
    pub seed: u64,
    pub custody_fraction: f64,
    pub churn: ChurnSummary,
}

/// The mean custody fraction over seeds `1..=seeds`, run to each scenario's full duration, under
/// the evaluator's custody rule (spec §13: the Valley Watch threshold).
#[derive(Debug, PartialEq, Serialize)]
pub struct CustodyCheck {
    pub scenario: String,
    pub rule: CustodyRule,
    pub seeds: Vec<SeedCustody>,
    pub mean: f64,
    pub threshold: f64,
    pub passed: bool,
    /// The paired arm checked (`Arm::name`); absent for the scenario as written, so the ideal gate's
    /// output is unchanged.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arm: Option<String>,
}

pub fn check_custody(bundle: &Arc<ScenarioBundle>, seeds: u64, threshold: f64) -> CustodyCheck {
    let list: Vec<u64> = (1..=seeds).collect();
    let ticks = bundle.duration_ticks();
    let seeds: Vec<SeedCustody> = per_seed(&list, |seed| {
        let mut sim = Sim::new(Arc::clone(bundle), seed);
        for _ in 0..ticks {
            sim.step();
        }
        let evaluation = sim.evaluation();
        SeedCustody {
            seed,
            custody_fraction: evaluation.custody_fraction,
            churn: evaluation.churn,
        }
    });
    let mean = seeds.iter().map(|s| s.custody_fraction).sum::<f64>() / seeds.len().max(1) as f64;
    CustodyCheck {
        scenario: bundle.scenario.name.clone(),
        rule: CUSTODY_RULE,
        seeds,
        mean,
        threshold,
        passed: mean >= threshold,
        arm: None,
    }
}

#[allow(
    clippy::disallowed_methods,
    reason = "benchmark timing is measurement, not simulation"
)]
fn now() -> std::time::Instant {
    std::time::Instant::now()
}

#[derive(Debug, Serialize)]
pub struct StepBench {
    pub scenario: String,
    pub drones: u32,
    pub vehicles: u32,
    pub ticks: u64,
    pub total_ms: f64,
    pub mean_tick_us: f64,
}

/// Time `ticks` steps, optionally overriding the fleet size (the scale probe).
pub fn bench_steps(
    bundle: &ScenarioBundle,
    drones: Option<u32>,
    seed: u64,
    ticks: u64,
) -> StepBench {
    let mut b = bundle.clone();
    if let Some(n) = drones {
        b.scenario.fleet.count = n;
    }
    let (scenario, count, vehicles) = (
        b.scenario.name.clone(),
        b.scenario.fleet.count,
        b.scenario.vehicles.count,
    );
    let mut sim = Sim::new(Arc::new(b), seed);
    let start = now();
    for _ in 0..ticks {
        sim.step();
    }
    let total_ms = start.elapsed().as_secs_f64() * 1000.0;
    StepBench {
        scenario,
        drones: count,
        vehicles,
        ticks,
        total_ms,
        mean_tick_us: total_ms * 1000.0 / ticks as f64,
    }
}

#[derive(Debug, Serialize)]
pub struct LosBench {
    pub drones: u32,
    pub range_m: f64,
    pub pairs_in_range: u64,
    pub rounds: u32,
    pub mean_round_ms: f64,
    pub mean_pair_us: f64,
}

/// Cost of one round of pairwise terrain line-of-sight checks among `drones` at search altitude,
/// limited to pairs within `range_m`. Informs the M2 radio model's browser budget.
pub fn bench_los(
    bundle: &ScenarioBundle,
    drones: u32,
    range_m: f64,
    rounds: u32,
    seed: u64,
) -> LosBench {
    let t = &bundle.terrain;
    let agl = bundle.scenario.drone.search_agl;
    let points: Vec<_> = (0..u64::from(drones))
        .map(|i| {
            let p = Vec2::new(
                unit(draw(seed, Stream::DroneLaunch, i, 1, 0)) * t.width_m(),
                unit(draw(seed, Stream::DroneLaunch, i, 1, 1)) * t.depth_m(),
            );
            p.with_up(t.height_at(p) + agl)
        })
        .collect();
    let mut pairs = 0u64;
    let mut visible = 0u64;
    let start = now();
    for _ in 0..rounds.max(1) {
        pairs = 0;
        for (i, &a) in points.iter().enumerate() {
            for &b in &points[i + 1..] {
                if (a - b).norm() <= range_m {
                    pairs += 1;
                    visible += u64::from(t.line_of_sight(a, b));
                }
            }
        }
    }
    std::hint::black_box(visible);
    let rounds = rounds.max(1);
    let total_ms = start.elapsed().as_secs_f64() * 1000.0;
    let mean_round_ms = total_ms / f64::from(rounds);
    LosBench {
        drones,
        range_m,
        pairs_in_range: pairs,
        rounds,
        mean_round_ms,
        mean_pair_us: if pairs == 0 {
            0.0
        } else {
            mean_round_ms * 1000.0 / pairs as f64
        },
    }
}

/// One link-budget method's cost over a whole round of pairs (M2 spec §3.5), at a tenth of the round
/// per tick (a 1 s refresh) and a twentieth (the 2 s lever).
#[derive(Debug, Serialize)]
pub struct MethodCost {
    pub method: &'static str,
    pub step_m: f64,
    pub round_ms: f64,
    pub pair_us: f64,
    pub per_tick_ms_at_1s: f64,
    pub per_tick_ms_at_2s: f64,
}

/// Line of sight against the knife-edge among random pairs within 8 km at one altitude. `disagreement`
/// is the share of pairs whose drone link (120 dB) one model has up and the other down.
#[derive(Debug, Serialize)]
pub struct Agreement {
    pub agl_m: f64,
    pub pairs: u64,
    pub line_of_sight: f64,
    pub disagreement: f64,
}

/// The share of the tile (on a 100 m grid) where a drone at `drone_agl_m` closes a two-way link with a
/// station antenna `antenna_m` high: drone to station, the weaker way, at most 124 dB.
#[derive(Debug, Serialize)]
pub struct StationCoverage {
    pub drone_agl_m: f64,
    pub antenna_m: f64,
    pub share: f64,
}

/// `skein bench-links` (M2 spec §3.5).
#[derive(Debug, Serialize)]
pub struct LinksBench {
    pub scenario: String,
    pub at_tick: u64,
    pub nodes: usize,
    pub pairs: usize,
    pub culled_pairs_2db: usize,
    pub culled_pairs_0db: usize,
    pub costs: Vec<MethodCost>,
    pub agreement: Vec<Agreement>,
    pub coverage: Vec<StationCoverage>,
}

pub fn bench_links(
    bundle: &Arc<ScenarioBundle>,
    seed: u64,
    at_tick: u64,
    rounds: u32,
) -> LinksBench {
    let mut sim = Sim::new(Arc::clone(bundle), seed);
    for _ in 0..at_tick {
        sim.step();
    }
    let (t, r, rounds) = (&bundle.terrain, RadioParams::default(), rounds.max(1));
    let nodes = bench_nodes(&sim);
    let pairs = pair_count(nodes.len());
    let cost = |method, name, step_m| {
        let start = now();
        let sum: f64 = (0..rounds)
            .map(|_| bench_round(t, &nodes, &r, method, step_m, r.cull_margin_db))
            .sum();
        std::hint::black_box(sum);
        let round_ms = start.elapsed().as_secs_f64() * 1000.0 / f64::from(rounds);
        MethodCost {
            method: name,
            step_m,
            round_ms,
            pair_us: round_ms * 1000.0 / pairs.max(1) as f64,
            per_tick_ms_at_1s: round_ms / 10.0,
            per_tick_ms_at_2s: round_ms / 20.0,
        }
    };
    let half = t.cell_m() * 0.5;
    let costs = vec![
        cost(LossMethod::LineOfSight, "line-of-sight", half),
        cost(LossMethod::KnifeEdgeMarch, "knife-edge-march", half),
        cost(LossMethod::KnifeEdgeProfile, "knife-edge-profile", 10.0),
        cost(LossMethod::KnifeEdgeProfile, "knife-edge-profile", 20.0),
    ];
    let points: Vec<Vec2> = (0..200u64)
        .map(|i| {
            Vec2::new(
                unit(draw(seed, Stream::DroneLaunch, i, 2, 0)) * t.width_m(),
                unit(draw(seed, Stream::DroneLaunch, i, 2, 1)) * t.depth_m(),
            )
        })
        .collect();
    let agreement = [60.0, 150.0, 250.0]
        .into_iter()
        .map(|agl_m| {
            let p: Vec<Vec3> = points
                .iter()
                .map(|&q| q.with_up(t.height_at(q) + agl_m))
                .collect();
            let (mut n, mut clear, mut differ) = (0u64, 0u64, 0u64);
            for (i, &a) in p.iter().enumerate() {
                for &b in &p[i + 1..] {
                    if (b.horiz() - a.horiz()).norm() > 8000.0 {
                        continue;
                    }
                    let los = t.line_of_sight(a, b);
                    let los_up =
                        los && radio::fspl_db((b - a).norm(), r.freq_mhz) <= r.drone_budget_db();
                    (n, clear, differ) = (
                        n + 1,
                        clear + u64::from(los),
                        differ + u64::from(los_up != radio::drones_linked(t, a, b, &r)),
                    );
                }
            }
            let share = |k: u64| k as f64 / n.max(1) as f64;
            Agreement {
                agl_m,
                pairs: n,
                line_of_sight: share(clear),
                disagreement: share(differ),
            }
        })
        .collect();
    LinksBench {
        scenario: bundle.scenario.name.clone(),
        at_tick,
        nodes: nodes.len(),
        pairs,
        culled_pairs_2db: culled_pairs(&nodes, &r, 2.0),
        culled_pairs_0db: culled_pairs(&nodes, &r, 0.0),
        costs,
        agreement,
        coverage: station_coverage(bundle),
    }
}

/// Station coverage (M2 spec §3.3's table) at 150 and 250 m AGL for antennas of 2–100 m, with the
/// model's loss and the default radio. The tile is sampled at the centre of each whole 100 m cell, so
/// each sample stands for its own cell.
pub fn station_coverage(bundle: &ScenarioBundle) -> Vec<StationCoverage> {
    let (t, r) = (&bundle.terrain, RadioParams::default());
    let gs = bundle.scenario.ground_station;
    let (cols, rows) = ((t.width_m() / 100.0) as u32, (t.depth_m() / 100.0) as u32);
    let centre = |i: u32| f64::from(i) * 100.0 + 50.0;
    let grid: Vec<Vec2> = (0..rows)
        .flat_map(|row| (0..cols).map(move |col| Vec2::new(centre(col), centre(row))))
        .collect();
    let mut coverage = Vec::new();
    for drone_agl_m in [150.0, 250.0] {
        for antenna_m in [2.0, 30.0, 60.0, 90.0, 100.0] {
            let station = gs.with_up(t.height_at(gs) + antenna_m);
            let closed = grid
                .iter()
                .filter(|&&q| {
                    let drone = q.with_up(t.height_at(q) + drone_agl_m);
                    radio::link_loss_db(t, drone, station, &r) <= r.l_max_db(1, GROUND_STATION)
                })
                .count();
            coverage.push(StationCoverage {
                drone_agl_m,
                antenna_m,
                share: closed as f64 / grid.len() as f64,
            });
        }
    }
    coverage
}

/// Every generated world: its name and files.
pub fn test_worlds() -> [(&'static str, TestWorldFiles); 4] {
    [
        ("test-ridges", test_ridges_files()),
        ("straight-road", straight_road_files()),
        ("ridge-handoff", ridge_handoff_files()),
        ("crossing", crossing_files()),
    ]
}

/// Write the synthetic test worlds into `scenarios_dir` (normally the repository's `scenarios/`).
pub fn write_test_world(scenarios_dir: &Path) -> Result<Vec<PathBuf>, CliError> {
    let mut written = Vec::new();
    for (name, files) in test_worlds() {
        written.extend(write_world(scenarios_dir, name, &files)?);
    }
    Ok(written)
}

/// Write the web contract's fixtures into `dir` (normally `web/src/transport/fixtures`).
pub fn write_web_fixtures(dir: &Path) -> Result<Vec<PathBuf>, CliError> {
    let mut written = Vec::new();
    for (name, text) in fixtures::web_fixtures() {
        let path = dir.join(name);
        write_text(&path, &text)?;
        written.push(path);
    }
    Ok(written)
}

fn write_world(
    scenarios_dir: &Path,
    name: &str,
    f: &TestWorldFiles,
) -> Result<Vec<PathBuf>, CliError> {
    let tile = scenarios_dir.join("tiles").join(name);
    let files = [
        (
            scenarios_dir.join(format!("{name}.json")),
            format!("{}\n", f.scenario_json),
        ),
        (
            tile.join("tile.json"),
            format!("{}\n", f.terrain_header_json),
        ),
        (tile.join("roads.json"), format!("{}\n", f.roads_json)),
    ];
    let mut written = Vec::new();
    for (path, text) in files {
        write_text(&path, &text)?;
        written.push(path);
    }
    let heights = tile.join("height.u16");
    std::fs::write(&heights, &f.heights)
        .map_err(|e| CliError(format!("{}: {e}", heights.display())))?;
    written.push(heights);
    Ok(written)
}
