//! Native tools: headless runs, digest streams, benchmarks, test-world files and the web
//! contract's fixtures.

pub mod coverage;
pub mod fixtures;
pub mod intent;
pub mod jammer_probe;
pub mod mast;
pub mod reconnect;

pub use coverage::coverage_map;
pub use intent::check_intent;
pub use mast::check_mast;
pub use reconnect::check_reconnect;

use serde::Serialize;
use skein_engine::channel::ChannelStats;
use skein_engine::evaluator::{
    CUSTODY_RULE, ChurnSummary, CustodyRule, Evaluation, IdentitySummary, ResolutionSummary,
    SERIES_BIN_TICKS, TeamWatch,
};
use skein_engine::export::{self, EndRecord, Exporter, RunInfo, TerrainGrid};
use skein_engine::handoff::{HandoffSummary, ridge_crossing};
use skein_engine::jamming::{InputEntry, JammingEvidence};
use skein_engine::links::{LossMethod, bench_nodes, bench_round, culled_pairs, pair_count};
use skein_engine::scenario::{
    ChannelKind, LinkCut, Scenario, ScenarioBundle, ScenarioError, tick_of,
};
use skein_engine::sim::{Metrics, Sim};
use skein_engine::testworld::{
    TestWorldFiles, crossing_files, ridge_handoff_bundle_with, ridge_handoff_files,
    straight_road_files, test_ridges_files,
};
use skein_engine::{DT, HEARTBEAT_PERIOD_TICKS, TICK_HZ};
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::{GROUND_STATION, NodeId};
use skein_model::params::{Allocation, DroneParams, Fallback, Helpers, TrackingParams};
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
    let TileFiles {
        header_path,
        header_json,
        heights_path,
        heights,
        ..
    } = read_tile(scenario_path, &scenario.terrain)?;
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

/// Read a recorded operator/exercise input log for `bundle`'s scenario, refusing any input the engine
/// cannot apply: its content, and its tick (after the start, at most the run's last). The error
/// names the file and the input.
pub fn read_inputs(
    path: Option<&Path>,
    bundle: &Arc<ScenarioBundle>,
) -> Result<Vec<InputEntry>, CliError> {
    let Some(p) = path else {
        return Ok(Vec::new());
    };
    let inputs: Vec<InputEntry> = serde_json::from_str(&read_text(p)?)
        .map_err(|e| CliError(format!("{}: {e}", p.display())))?;
    let refused =
        |i: usize, e: &dyn std::fmt::Display| CliError(format!("{}: input {i}: {e}", p.display()));
    for (i, s) in inputs.iter().enumerate() {
        if let InputEntry::Operator(s) = s {
            s.input.validate().map_err(|e| refused(i, &e))?;
        }
    }
    // The engine checks content, time and the whole future exercise queue in log order.
    let mut sim = Sim::new(Arc::clone(bundle), 0);
    for (i, s) in inputs.iter().enumerate() {
        sim.schedule_entry(s.clone()).map_err(|e| refused(i, &e))?;
    }
    Ok(inputs)
}

/// A paired arm of a scenario (M2 spec §13): the same scenario and seeds, differing only in the
/// sections it switches.
/// - `ideal` drops the radio, the mast, the cuts and the jammers.
/// - `channel_radio` switches the radio on, keeping the scenario's own sections.
/// - `mast_off` drops the mast, and `cuts_off` the scripted link cuts.
/// - `helpers` sets the help the stranded side gives itself, `custody.helpers` (§7.4, §17 item 5).
/// - `default_altitudes` flies the fleet at its default search and observation altitudes, whatever the scenario sets:
///   Stranded is written for 150 m, and its reading at the defaults is this arm's.
/// - `allocation` sets who allocates custody, `custody.allocation`: the central comparison arm, or the auction on a
///   scenario written for that arm (design note `2026-11-22-why-decentralized`).
/// - `fallback` sets what a drone does under the central allocation with no live assignment, `custody.fallback`: the
///   auction, each for itself, or nothing of its own (the arms of the note's addenda).
/// - `drones` sets the fleet's size, `fleet.count`, and nothing else of the fleet: drone ids run from 1 and launch
///   draws are keyed by id, so a smaller fleet is the first drones of the larger one, launched where they were (design
///   note `2026-11-24-identity-under-scarcity`). Only a one-group fleet takes it, and a list of groups is refused, as
///   `bench --drones` refuses one: which group would shrink is a choice no flag makes. It is applied after the
///   switches above and the scenario is validated again, so a scripted cut that names a drone the smaller fleet has
///   not got is refused by name unless `cuts_off` drops it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Arm {
    pub ideal: bool,
    pub channel_radio: bool,
    pub mast_off: bool,
    pub cuts_off: bool,
    pub jammers_off: bool,
    pub helpers: Option<Helpers>,
    pub default_altitudes: bool,
    pub allocation: Option<Allocation>,
    pub fallback: Option<Fallback>,
    pub drones: Option<u32>,
}

impl Arm {
    /// The arm of `bundle`: a pure transform of its scenario, validated as a loaded one is.
    pub fn apply(&self, bundle: &ScenarioBundle) -> Result<ScenarioBundle, CliError> {
        let mut b = bundle.clone();
        let s = &mut b.scenario;
        if self.ideal {
            (s.channel, s.mast) = (ChannelKind::Ideal, None);
            s.link_cuts.clear();
            s.jammers.clear();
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
        if self.jammers_off {
            s.jammers.clear();
        }
        if let Some(h) = self.helpers {
            s.custody.helpers = h;
        }
        if self.default_altitudes {
            let d = DroneParams::default();
            (s.drone.search_agl, s.drone.observation_agl) = (d.search_agl, d.observation_agl);
        }
        if let Some(a) = self.allocation {
            s.custody.allocation = a;
        }
        if let Some(f) = self.fallback {
            s.custody.fallback = f;
        }
        if let Some(n) = self.drones {
            let Some(group) = s.fleet.one_mut() else {
                return Err(CliError(
                    "--drones needs a one-group fleet, and this scenario's is a list of groups"
                        .into(),
                ));
            };
            group.count = n;
        }
        b.validate().map_err(|e| CliError(e.to_string()))?;
        Ok(b)
    }

    /// How a summary names the arm; `None` for the scenario as written.
    /// The name records the switches asked for, not what they changed: `--channel radio` on a radio
    /// scenario, or `--mast off` on one without a mast, is still named.
    pub fn name(&self) -> Option<String> {
        let on = [
            (self.ideal, "ideal"),
            (self.channel_radio, "radio"),
            (self.mast_off, "mast off"),
            (self.cuts_off, "cuts off"),
            (self.jammers_off, "jammers off"),
            (self.helpers == Some(Helpers::None), "helpers none"),
            (self.helpers == Some(Helpers::Climb), "helpers climb"),
            (self.default_altitudes, "default altitudes"),
            (
                self.allocation == Some(Allocation::Auction),
                "allocation auction",
            ),
            (
                self.allocation == Some(Allocation::Central),
                "allocation central",
            ),
            (self.fallback == Some(Fallback::Auction), "fallback auction"),
            (self.fallback == Some(Fallback::None), "fallback none"),
            (self.fallback == Some(Fallback::Solo), "fallback solo"),
        ];
        let mut parts: Vec<String> = on
            .into_iter()
            .filter(|(on, _)| *on)
            .map(|(_, name)| name.to_owned())
            .collect();
        parts.extend(self.drones.map(|n| format!("drones {n}")));
        (!parts.is_empty()).then(|| parts.join(", "))
    }
}

pub(crate) fn scheduled_sim(
    bundle: Arc<ScenarioBundle>,
    seed: u64,
    inputs: &[InputEntry],
) -> Result<Sim, CliError> {
    let mut sim = Sim::new(bundle, seed);
    for (i, s) in inputs.iter().enumerate() {
        sim.schedule_entry(s.clone())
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
    inputs: &[InputEntry],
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
    /// What the team watched, from its drones' own tracks (`skein run --team-watch true`); absent unless asked for, so
    /// a summary as committed is unchanged.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub team_watch: Option<TeamWatch>,
}

pub fn run(
    bundle: Arc<ScenarioBundle>,
    seed: u64,
    ticks: u64,
    inputs: &[InputEntry],
) -> Result<RunSummary, CliError> {
    run_with(bundle, seed, ticks, inputs, false)
}

/// `run`, with what the team watched beside the evaluation (`RunSummary::team_watch`).
pub fn run_with_team_watch(
    bundle: Arc<ScenarioBundle>,
    seed: u64,
    ticks: u64,
    inputs: &[InputEntry],
) -> Result<RunSummary, CliError> {
    run_with(bundle, seed, ticks, inputs, true)
}

fn run_with(
    bundle: Arc<ScenarioBundle>,
    seed: u64,
    ticks: u64,
    inputs: &[InputEntry],
    team_watch: bool,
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
        team_watch: team_watch.then(|| sim.team_watch()),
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

/// The mean custody fraction over seeds `1..=seeds` (`check_custody`), or over `seeds` of them from another first
/// seed (`check_custody_from`), run to each scenario's full duration, under the evaluator's custody rule (spec §13:
/// the Valley Watch threshold).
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
    check_custody_from(bundle, 1, seeds, threshold)
}

/// `check_custody` over seeds `first .. first + seeds` (`skein check-custody --first N`): the gate's own seeds are 1
/// to 20, and a reading on others, to tune on, leaves those unread.
pub fn check_custody_from(
    bundle: &Arc<ScenarioBundle>,
    first: u64,
    seeds: u64,
    threshold: f64,
) -> CustodyCheck {
    let list: Vec<u64> = (first..first.saturating_add(seeds)).collect();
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

/// One seed of `check-identity`: the evaluator's identity count over the run (`IdentitySummary` defines each figure),
/// and the final digest that names the run, `skein run`'s for the same scenario, arm and seed.
#[derive(Debug, PartialEq, Serialize)]
pub struct SeedIdentity {
    pub seed: u64,
    pub final_digest: String,
    pub identity: IdentitySummary,
}

/// `check-identity`'s figures over its seeds: each the mean over the seeds of the per-seed figure it is named after,
/// but the three `longest_s`, which are the longest episode in any seed.
/// - `duplicate_*`: `duplicate_custody`'s episodes, their vehicle-ticks, the episodes over 30 s (the M2 spec's Identity
///   gate reads this figure seed by seed) and their vehicle-ticks.
/// - `duplicate_bridged_*`: `duplicate_custody_bridged`'s episodes, those over 30 s and the longest.
/// - `surplus_custodians` and `surplus_custodians_under_two_names`: the two per-tick means of `surplus_custodians`.
/// - `on_duty_beyond_slots`: `on_duty_beyond_slots.mean`.
/// - `unattended_vehicles`: `unattended_vehicles.mean`; `never_attended`, `unattended_over_30s` and
///   `unattended_longest_s` from the same section; `unattended_from_first_attended` and its `_over_30s` are
///   `from_first_attended`'s mean and episodes over 30 s.
/// - `names_on_two_vehicles`, `vehicles_under_two_names`: the two per-sample means of `names`.
#[derive(Debug, PartialEq, Serialize)]
pub struct IdentityMeans {
    pub duplicate_episodes: f64,
    pub duplicate_vehicle_ticks: f64,
    pub duplicate_over_30s: f64,
    pub duplicate_over_30s_vehicle_ticks: f64,
    pub duplicate_longest_s: f64,
    pub duplicate_bridged_episodes: f64,
    pub duplicate_bridged_over_30s: f64,
    pub duplicate_bridged_longest_s: f64,
    pub surplus_custodians: f64,
    pub surplus_custodians_under_two_names: f64,
    pub on_duty_beyond_slots: f64,
    pub unattended_vehicles: f64,
    pub never_attended: f64,
    pub unattended_over_30s: f64,
    pub unattended_longest_s: f64,
    pub unattended_from_first_attended: f64,
    pub unattended_from_first_attended_over_30s: f64,
    pub names_on_two_vehicles: f64,
    pub vehicles_under_two_names: f64,
}

impl IdentityMeans {
    pub fn of(seeds: &[SeedIdentity]) -> Self {
        let n = seeds.len().max(1) as f64;
        // In seed order, so the sum is the same on every machine.
        let mean = |figure: &dyn Fn(&IdentitySummary) -> f64| {
            seeds.iter().map(|s| figure(&s.identity)).sum::<f64>() / n
        };
        let longest = |figure: &dyn Fn(&IdentitySummary) -> f64| {
            (seeds.iter().map(|s| figure(&s.identity))).fold(0.0, f64::max)
        };
        Self {
            duplicate_episodes: mean(&|i| i.duplicate_custody.episodes as f64),
            duplicate_vehicle_ticks: mean(&|i| i.duplicate_custody.vehicle_ticks as f64),
            duplicate_over_30s: mean(&|i| i.duplicate_custody.over_30s as f64),
            duplicate_over_30s_vehicle_ticks: mean(&|i| {
                i.duplicate_custody.over_30s_vehicle_ticks as f64
            }),
            duplicate_longest_s: longest(&|i| i.duplicate_custody.longest_s),
            duplicate_bridged_episodes: mean(&|i| i.duplicate_custody_bridged.episodes as f64),
            duplicate_bridged_over_30s: mean(&|i| i.duplicate_custody_bridged.over_30s as f64),
            duplicate_bridged_longest_s: longest(&|i| i.duplicate_custody_bridged.longest_s),
            surplus_custodians: mean(&|i| i.surplus_custodians.mean),
            surplus_custodians_under_two_names: mean(&|i| {
                i.surplus_custodians.mean_under_two_names
            }),
            on_duty_beyond_slots: mean(&|i| i.on_duty_beyond_slots.mean),
            unattended_vehicles: mean(&|i| i.unattended_vehicles.mean),
            never_attended: mean(&|i| i.unattended_vehicles.never_attended as f64),
            unattended_over_30s: mean(&|i| i.unattended_vehicles.episodes.over_30s as f64),
            unattended_longest_s: longest(&|i| i.unattended_vehicles.episodes.longest_s),
            unattended_from_first_attended: mean(&|i| {
                i.unattended_vehicles.from_first_attended.mean
            }),
            unattended_from_first_attended_over_30s: mean(&|i| {
                i.unattended_vehicles.from_first_attended.over_30s as f64
            }),
            names_on_two_vehicles: mean(&|i| i.names.names_on_two_vehicles.mean),
            vehicles_under_two_names: mean(&|i| i.names.vehicles_under_two_names.mean),
        }
    }
}

/// `skein check-identity`: the identity count of each seed `first .. first + seeds`, run to the scenario's full
/// duration, and their means. It reads the truth and reports it, with no bound: the gate is a paired reduction
/// against a reading of this command committed before a change (M2 spec §13). `resolutions` is the seeds' claims
/// resolved as one count, each figure the sum of the seeds' (`ResolutionSummary`).
#[derive(Debug, PartialEq, Serialize)]
pub struct IdentityCheck {
    pub scenario: String,
    /// The paired arm run (`Arm::name`); absent for the scenario as written.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arm: Option<String>,
    pub drones: u32,
    pub vehicles: u32,
    pub ticks: u64,
    pub mean: IdentityMeans,
    pub resolutions: ResolutionSummary,
    pub seeds: Vec<SeedIdentity>,
}

pub fn check_identity(bundle: &Arc<ScenarioBundle>, first: u64, seeds: u64) -> IdentityCheck {
    let list: Vec<u64> = (first..first.saturating_add(seeds)).collect();
    let ticks = bundle.duration_ticks();
    let seeds: Vec<SeedIdentity> = per_seed(&list, |seed| {
        let mut sim = Sim::new(Arc::clone(bundle), seed);
        for _ in 0..ticks {
            sim.step();
        }
        SeedIdentity {
            seed,
            final_digest: sim.digest_hex(),
            identity: sim.evaluation().identity,
        }
    });
    IdentityCheck {
        scenario: bundle.scenario.name.clone(),
        arm: None,
        drones: bundle.scenario.fleet.count(),
        vehicles: bundle.scenario.vehicles.count,
        ticks,
        mean: IdentityMeans::of(&seeds),
        resolutions: (seeds.iter()).fold(ResolutionSummary::default(), |sum, s| {
            sum.plus(&s.identity.resolutions)
        }),
        seeds,
    }
}

/// The longest a drone may stay silent at the station with no scripted cut to explain it; in
/// particular, how soon a cut drone must be heard again once its cut ends. The M2a engine's gate on
/// Cut Off (M2 spec §14, *Slice order*: "a cut group falls silent at the station within 5 s and is
/// heard again within 5 s of the heal").
pub const CONTACT_BOUND_S: f64 = 5.0;

/// One seed of `check-contact`, read through the station's own contact rule
/// (`Sim::station_contact`). Over the drones that a scripted cut separates from the station, the
/// longest:
/// - `silent_after_s`: from the cut's start until the station marks the drone silent; `None` if
///   one is never marked silent during its cut;
/// - `heard_again_s`: from the cut's end until the station hears the drone again; `None` if one is
///   not heard again within the ticks checked.
///
/// `stayed_silent`: no cut drone was heard during its cut once the station had marked it silent.
///
/// Silence no active cut explains, from tick `contact + HEARTBEAT_PERIOD_TICKS + 1` on (by then
/// every drone the station can hear has heartbeated, and a drone heard once and then lost has had
/// time to fall silent by the station's rule):
/// - `other_silent_s`, its drone-seconds: a cut drone's silence after its cut ends counts here;
/// - `longest_other_silent_s`, the longest one drone stayed silent so.
///
/// `other_silent_s` is a different quantity from `1 − mesh_contact` (`Evaluation`): that share
/// counts every drone-tick not heard from tick 1, cut or not, a never-heard drone included, and so
/// also the first second before the first heartbeats land.
#[derive(Debug, PartialEq, Serialize)]
pub struct SeedContact {
    pub seed: u64,
    pub silent_after_s: Option<f64>,
    pub stayed_silent: bool,
    pub heard_again_s: Option<f64>,
    pub other_silent_s: f64,
    pub longest_other_silent_s: f64,
    pub max_hops: u32,
    pub lost_to_error: u64,
}

/// `skein check-contact` (M2 spec §14, the M2a engine's gate). It passes when, in every seed:
/// - every drone each scripted cut separates from the station falls silent there within
///   `contact_s` of the cut's start, and stays silent until the cut ends;
/// - no drone stays silent longer than `bound_s` with no cut to explain it: so each cut drone is
///   heard again within `bound_s` of its cut's end.
///
/// Each seed runs the whole scenario. A scenario the check cannot judge is refused: one with no
/// cut, a cut that separates no drone or lasts no longer than `contact_s`, two cuts of one drone
/// no more than `bound_s` apart, a run ending less than `bound_s` after a cut, or no seed.
#[derive(Debug, PartialEq, Serialize)]
pub struct ContactCheck {
    pub scenario: String,
    pub contact_s: f64,
    pub bound_s: f64,
    pub seeds: Vec<SeedContact>,
    pub passed: bool,
}

/// Whether `cut` separates drone `id` from the station: exactly one of the two on its cut side.
fn separates(cut: &LinkCut, id: NodeId) -> bool {
    cut.nodes.contains(&id) != cut.nodes.contains(&GROUND_STATION)
}

/// A drone that a scripted cut over ticks `[from, to)` separates from the station.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct CutDrone {
    from: u64,
    to: u64,
    id: NodeId,
}

/// One seed's contact record in ticks, a tick at a time (`SeedContact` before it is printed).
#[derive(Debug)]
struct ContactTally {
    /// For each cut drone: ticks from its cut's start until silent, and from its end until heard.
    silent_after: Vec<Option<u64>>,
    heard_again: Vec<Option<u64>>,
    /// A cut drone was heard during its cut after it had fallen silent.
    leaked: bool,
    /// Drone-ticks silent with no cut active to explain it, after the warm-up; each drone's current
    /// run of them, and the longest run.
    other: u64,
    run: Vec<u64>,
    longest: u64,
}

impl ContactTally {
    fn new(cut_drones: usize, drones: usize) -> Self {
        Self {
            silent_after: vec![None; cut_drones],
            heard_again: vec![None; cut_drones],
            leaked: false,
            other: 0,
            run: vec![0; drones],
            longest: 0,
        }
    }

    /// Tick `t`: `silent[i]` is whether the station marks drone `i + 1` silent, and `cut[i]` whether
    /// a cut active at `t` separates it from the station. Silence counts as unexplained only after
    /// tick `warm_up`.
    fn observe(
        &mut self,
        t: u64,
        cut_drones: &[CutDrone],
        silent: &[bool],
        cut: &[bool],
        warm_up: u64,
    ) {
        for (m, d) in cut_drones.iter().enumerate() {
            let s = silent[d.id as usize - 1];
            if (d.from..d.to).contains(&t) {
                if s && self.silent_after[m].is_none() {
                    self.silent_after[m] = Some(t - d.from);
                }
                self.leaked |= !s && self.silent_after[m].is_some();
            } else if t >= d.to && !s && self.heard_again[m].is_none() {
                self.heard_again[m] = Some(t - d.to);
            }
        }
        if t > warm_up {
            for ((run, &s), &c) in self.run.iter_mut().zip(silent).zip(cut) {
                let unexplained = s && !c;
                *run = if unexplained { *run + 1 } else { 0 };
                self.other += u64::from(unexplained);
                self.longest = self.longest.max(*run);
            }
        }
    }

    /// The longest of `each`, or `None` if one is missing.
    fn longest_of(each: &[Option<u64>]) -> Option<u64> {
        each.iter().try_fold(0, |most, x| x.map(|x| most.max(x)))
    }

    /// Whether the seed passes with the contact rule `contact` and the bound `bound`, in ticks.
    fn passes(&self, contact: u64, bound: u64) -> bool {
        Self::longest_of(&self.silent_after).is_some_and(|a| a <= contact)
            && !self.leaked
            && Self::longest_of(&self.heard_again).is_some_and(|h| h <= bound)
            && self.longest <= bound
    }
}

/// `skein check-contact` over seeds `1..=seeds` (`ContactCheck`).
pub fn check_contact(bundle: &Arc<ScenarioBundle>, seeds: u64) -> Result<ContactCheck, CliError> {
    let sc = &bundle.scenario;
    let refuse = |why: String| Err(CliError(format!("{}: check-contact needs {why}", sc.name)));
    if sc.link_cuts.is_empty() {
        return refuse("a scenario with link cuts".into());
    }
    let (contact, bound) = (
        TrackingParams::ticks(sc.radio.contact_s, DT),
        tick_of(CONTACT_BOUND_S),
    );
    let mut cut_drones = Vec::new();
    for (i, c) in sc.link_cuts.iter().enumerate() {
        let (from, to) = (tick_of(c.from_s), tick_of(c.to_s));
        let before = cut_drones.len();
        cut_drones.extend(
            (1..=sc.fleet.count())
                .filter(|&id| separates(c, id))
                .map(|id| CutDrone { from, to, id }),
        );
        if cut_drones.len() == before {
            return refuse(format!(
                "link_cuts[{i}] to separate a drone from the station"
            ));
        }
        if to - from <= contact {
            return refuse(format!(
                "link_cuts[{i}] to last longer than contact_s, {} s",
                sc.radio.contact_s
            ));
        }
    }
    // A drone's next cut must not begin before its last one's bound has run out.
    for (k, a) in cut_drones.iter().enumerate() {
        if let Some(b) = cut_drones[k + 1..]
            .iter()
            .find(|b| b.id == a.id && a.from.max(b.from) <= a.to.min(b.to) + bound)
        {
            return refuse(format!(
                "drone {}'s cuts more than {CONTACT_BOUND_S} s apart, found ticks [{}, {}) and [{}, {})",
                a.id, a.from, a.to, b.from, b.to
            ));
        }
    }
    let ticks = bundle.duration_ticks();
    if cut_drones.iter().any(|d| d.to + bound > ticks) {
        return refuse(format!(
            "the run to last {CONTACT_BOUND_S} s past every cut"
        ));
    }
    if seeds == 0 {
        return refuse("a seed".into());
    }
    let warm_up = contact + HEARTBEAT_PERIOD_TICKS;
    let drones = sc.fleet.count() as usize;
    let list: Vec<u64> = (1..=seeds).collect();
    let tallies = per_seed(&list, |seed| {
        let mut sim = Sim::new(Arc::clone(bundle), seed);
        let mut tally = ContactTally::new(cut_drones.len(), drones);
        let (mut silent, mut cut) = (Vec::with_capacity(drones), Vec::with_capacity(drones));
        for _ in 0..ticks {
            sim.step();
            let t = sim.tick();
            silent.clear();
            silent.extend(sim.station_contact().map(|c| !c.heard));
            cut.clear();
            cut.extend(
                (1..=sc.fleet.count())
                    .map(|id| sc.link_cuts.iter().any(|c| c.active(t) && separates(c, id))),
            );
            tally.observe(t, &cut_drones, &silent, &cut, warm_up);
        }
        let stats = sim.radio().map(|c| c.stats().clone()).unwrap_or_default();
        (seed, tally, stats)
    });
    let secs = |ticks: u64| ticks as f64 / f64::from(TICK_HZ);
    let passed = tallies.iter().all(|(_, t, _)| t.passes(contact, bound));
    let seeds = tallies
        .into_iter()
        .map(|(seed, t, stats)| SeedContact {
            seed,
            silent_after_s: ContactTally::longest_of(&t.silent_after).map(secs),
            stayed_silent: !t.leaked,
            heard_again_s: ContactTally::longest_of(&t.heard_again).map(secs),
            other_silent_s: secs(t.other),
            longest_other_silent_s: secs(t.longest),
            max_hops: stats.max_hops,
            lost_to_error: stats.lost_to_error,
        })
        .collect();
    Ok(ContactCheck {
        scenario: sc.name.clone(),
        contact_s: sc.radio.contact_s,
        bound_s: CONTACT_BOUND_S,
        seeds,
        passed,
    })
}

/// Maximum time from the first active source to the first measured-region raise (M2 §12).
pub const INTERFERENCE_BOUND_S: u64 = 60;

#[derive(Clone, Debug, Serialize)]
pub struct SeedInterference {
    pub seed: u64,
    pub evidence: JammingEvidence,
    pub channel: ChannelStats,
    pub raised_after_s: Option<f64>,
    pub passed: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct InterferenceCheck {
    pub scenario: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arm: Option<String>,
    pub bound_s: u64,
    /// The contested gate requires a measured activation in every seed; quiet arms do not.
    pub require_activation: bool,
    pub explained_raises: u64,
    pub noise_explained_raises: u64,
    pub unexplained_raises: u64,
    pub quiet_raised_ticks: u64,
    pub seeds: Vec<SeedInterference>,
    pub passed: bool,
}

impl InterferenceCheck {
    /// Prevent a contested gate from passing vacuously when its sources never activate or all
    /// activation windows are censored. This is explicit so quiet control arms remain valid.
    pub fn require_activation(&mut self) {
        self.require_activation = true;
        for seed in &mut self.seeds {
            seed.passed &= seed.evidence.activation_met > 0;
        }
        self.passed &= self.seeds.iter().all(|seed| seed.passed);
    }
}

impl SeedInterference {
    fn from_evidence(seed: u64, evidence: JammingEvidence) -> Self {
        let latency = evidence.first_active_tick.and_then(|active| {
            evidence
                .first_raised_tick
                .and_then(|raised| raised.checked_sub(active))
        });
        let detected = evidence.activation_timeouts == 0
            && evidence.activation_met + evidence.activation_censored
                == evidence.activation_started
            && evidence.max_raise_delay_ticks <= INTERFERENCE_BOUND_S * u64::from(TICK_HZ);
        let passed =
            evidence.unexplained_raises == 0 && evidence.quiet_raised_ticks == 0 && detected;
        Self {
            seed,
            evidence,
            channel: ChannelStats::default(),
            raised_after_s: latency.map(|ticks| ticks as f64 * DT),
            passed,
        }
    }
}

/// Verify measured-region provenance and detection across one arm's seeds. A quiet arm must never
/// raise a region; a source-on arm must raise within 60 s. D24 permits at most one noise-explained
/// raise across the whole arm, never one allowance per seed. Source and NI truth remain in engine.
pub fn check_interference(
    bundle: &Arc<ScenarioBundle>,
    seeds: u64,
) -> Result<InterferenceCheck, CliError> {
    if bundle.scenario.channel.is_ideal() || seeds == 0 {
        return Err(CliError(
            "check-interference needs the radio channel and at least one seed".into(),
        ));
    }
    let list: Vec<_> = (1..=seeds).collect();
    let seeds = per_seed(&list, |seed| {
        let mut sim = Sim::new(Arc::clone(bundle), seed);
        for _ in 0..bundle.duration_ticks() {
            sim.step();
        }
        let mut result = SeedInterference::from_evidence(
            seed,
            sim.jamming_evidence().expect("radio evidence").clone(),
        );
        result.channel = sim.radio().expect("radio scenario").stats().clone();
        result
    });
    Ok(summarize_interference(bundle.scenario.name.clone(), seeds))
}

fn summarize_interference(scenario: String, seeds: Vec<SeedInterference>) -> InterferenceCheck {
    let explained_raises = seeds.iter().map(|s| s.evidence.explained_raises).sum();
    let noise_explained_raises = seeds
        .iter()
        .map(|s| s.evidence.noise_explained_raises)
        .sum::<u64>();
    let unexplained_raises = seeds.iter().map(|s| s.evidence.unexplained_raises).sum();
    let quiet_raised_ticks = seeds.iter().map(|s| s.evidence.quiet_raised_ticks).sum();
    let passed = seeds.iter().all(|s| s.passed) && noise_explained_raises <= 1;
    InterferenceCheck {
        scenario,
        arm: None,
        bound_s: INTERFERENCE_BOUND_S,
        require_activation: false,
        explained_raises,
        noise_explained_raises,
        unexplained_raises,
        quiet_raised_ticks,
        seeds,
        passed,
    }
}

/// One arm's custody over time.
#[derive(Debug, Serialize)]
pub struct SeriesArm {
    pub arm: String,
    pub custody_fraction: f64,
    pub custody_by_10s: Vec<f64>,
}

/// Custody over time for a scenario and its ideal arm, on one seed: M2 spec §13's evidence figure,
/// in M2a with a link cut. `windows_s` holds the scenario's scripted cut windows, s, and bin `b`
/// of an arm covers `(b·bin_s, (b + 1)·bin_s]`.
#[derive(Debug, Serialize)]
pub struct CustodySeries {
    pub scenario: String,
    pub seed: u64,
    pub bin_s: f64,
    pub windows_s: Vec<[f64; 2]>,
    pub arms: Vec<SeriesArm>,
}

/// `skein custody-series`: the scenario on the ideal channel and, if it is on the radio, as written
/// too, each run to its full duration on `seed`. An ideal scenario has the one arm: as written it
/// would repeat the ideal arm, since a mast or a cut acts only on the radio.
pub fn custody_series(bundle: &Arc<ScenarioBundle>, seed: u64) -> Result<CustodySeries, CliError> {
    let mut arms = vec![(
        "ideal channel",
        Arm {
            ideal: true,
            ..Arm::default()
        },
    )];
    if !bundle.scenario.channel.is_ideal() {
        arms.push(("radio, as scripted", Arm::default()));
    }
    let bundles = arms
        .iter()
        .map(|(_, a)| a.apply(bundle).map(Arc::new))
        .collect::<Result<Vec<_>, _>>()?;
    let ks: Vec<u64> = (0..bundles.len() as u64).collect();
    let runs = per_seed(&ks, |k| {
        let b = &bundles[k as usize];
        let mut sim = Sim::new(Arc::clone(b), seed);
        for _ in 0..b.duration_ticks() {
            sim.step();
        }
        sim.evaluation()
    });
    Ok(CustodySeries {
        scenario: bundle.scenario.name.clone(),
        seed,
        bin_s: SERIES_BIN_TICKS as f64 * DT,
        windows_s: bundle
            .scenario
            .link_cuts
            .iter()
            .map(|c| [c.from_s, c.to_s])
            .collect(),
        arms: arms
            .iter()
            .zip(runs)
            .map(|((name, _), e)| SeriesArm {
                arm: (*name).to_owned(),
                custody_fraction: e.custody_fraction,
                custody_by_10s: e.custody_by_10s,
            })
            .collect(),
    })
}

/// `text` escaped for SVG character data.
fn xml(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

/// Seconds as `m:ss`.
fn clock(secs: u64) -> String {
    format!("{}:{:02}", secs / 60, secs % 60)
}

/// A generous average advance for the chart's font, IBM Plex Sans at 12 px, px per character:
/// wider than Arial's, so a label sized by it fits in either.
const GLYPH_PX: f64 = 7.5;

/// The lines of the label of a cut from `a` to `b` s, `link cut m:ss–m:ss`, for a band `band_px`
/// wide: one line if it fits with 5 px either side, else the times on a line of their own.
fn cut_label(a: f64, b: f64, band_px: f64) -> Vec<String> {
    let times = format!("{}–{}", clock(a as u64), clock(b as u64));
    let one = format!("link cut {times}");
    if one.chars().count() as f64 * GLYPH_PX + 10.0 <= band_px {
        vec![one]
    } else {
        vec!["link cut".to_owned(), times]
    }
}

/// Custody over time as an SVG line chart, drawn without a plotting library (M2 spec §2): each
/// arm's share of vehicles held per 10 s bin, plotted at the bin's centre on a 0–1 axis, with each
/// scripted window shaded and labelled along its foot. The legend sits above the plot, clear of the
/// lines and the time axis; the data is the series JSON beside it.
/// - The ideal arm is a dashed grey reference and the scenario's arm solid blue, so identity reads
///   by dash as well as hue.
/// - The arms are drawn last to first, so the dashed reference lies on top and both show where
///   they coincide (paired arms agree until the scenario's sections first act).
pub fn custody_svg(s: &CustodySeries) -> String {
    const W: f64 = 720.0;
    const H: f64 = 330.0;
    const X0: f64 = 64.0;
    const X1: f64 = 700.0;
    const Y0: f64 = 70.0;
    const Y1: f64 = 270.0;
    const INK: &str = "#1f2933";
    const MUTED: &str = "#616e7c";
    const GRID: &str = "#e4e7eb";
    let bins = s
        .arms
        .iter()
        .map(|a| a.custody_by_10s.len())
        .max()
        .unwrap_or(1)
        .max(1);
    let span = bins as f64 * s.bin_s;
    let x = |t: f64| X0 + (X1 - X0) * t / span;
    let y = |c: f64| Y1 - (Y1 - Y0) * c;
    let title = format!("Custody over time · {} · seed {}", xml(&s.scenario), s.seed);
    let mut out = format!(
        concat!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {W} {H}\" width=\"{W}\" height=\"{H}\" ",
            "role=\"img\" font-family=\"IBM Plex Sans, Arial, sans-serif\" font-size=\"12\" fill=\"{INK}\">\n",
            "<title>{title}</title>\n",
            "<rect width=\"{W}\" height=\"{H}\" fill=\"#ffffff\"/>\n",
            "<text x=\"{X0}\" y=\"22\" font-size=\"14\" font-weight=\"600\">{title}</text>\n",
            "<text x=\"{X0}\" y=\"40\" fill=\"{MUTED}\">Share of vehicles in custody per {bin} s, ",
            "plotted at each bin's centre</text>\n"
        ),
        W = W,
        H = H,
        X0 = X0,
        INK = INK,
        MUTED = MUTED,
        title = title,
        bin = s.bin_s,
    );
    for [a, b] in &s.windows_s {
        out += &format!(
            "<rect x=\"{:.1}\" y=\"{Y0}\" width=\"{:.1}\" height=\"{:.1}\" fill=\"#9aa5b1\" fill-opacity=\"0.22\"/>\n",
            x(*a),
            x(*b) - x(*a),
            Y1 - Y0
        );
        let lines = cut_label(*a, *b, x(*b) - x(*a));
        let top = Y1 - 8.0 - 14.0 * (lines.len() - 1) as f64;
        for (i, line) in lines.iter().enumerate() {
            out += &format!(
                "<text x=\"{:.1}\" y=\"{:.1}\" fill=\"{MUTED}\">{line}</text>\n",
                x(*a) + 5.0,
                top + 14.0 * i as f64
            );
        }
    }
    for c in [0.0, 0.25, 0.5, 0.75, 1.0] {
        out += &format!(
            "<line x1=\"{X0}\" x2=\"{X1}\" y1=\"{:.1}\" y2=\"{:.1}\" stroke=\"{GRID}\" stroke-width=\"1\"/>\n",
            y(c),
            y(c)
        );
        out += &format!(
            "<text x=\"{:.1}\" y=\"{:.1}\" text-anchor=\"end\" fill=\"{MUTED}\">{c}</text>\n",
            X0 - 8.0,
            y(c) + 4.0
        );
    }
    // Time ticks: the finest step that keeps at most eight labels.
    let step = [10, 30, 60, 120, 300, 600, 1200, 3600]
        .into_iter()
        .find(|&k| span / k as f64 <= 8.0)
        .unwrap_or(3600);
    for secs in (0..=span as u64).step_by(step) {
        out += &format!(
            "<text x=\"{:.1}\" y=\"{:.1}\" text-anchor=\"middle\" fill=\"{MUTED}\">{}</text>\n",
            x(secs as f64),
            Y1 + 18.0,
            clock(secs)
        );
    }
    out += &format!(
        "<text x=\"{:.1}\" y=\"{:.1}\" text-anchor=\"middle\" fill=\"{MUTED}\">time since the run began, m:ss</text>\n",
        (X0 + X1) / 2.0,
        Y1 + 40.0
    );
    out += &format!(
        "<text transform=\"translate(18 {:.1}) rotate(-90)\" text-anchor=\"middle\" fill=\"{MUTED}\">share in custody</text>\n",
        (Y0 + Y1) / 2.0
    );
    let styles = [("#52606d", " stroke-dasharray=\"6 4\""), ("#2a78d6", "")];
    for (arm, (color, dash)) in s.arms.iter().zip(styles).rev() {
        let points: Vec<String> = arm
            .custody_by_10s
            .iter()
            .enumerate()
            .map(|(i, c)| format!("{:.1},{:.1}", x((i as f64 + 0.5) * s.bin_s), y(*c)))
            .collect();
        out += &format!(
            "<polyline fill=\"none\" stroke=\"{color}\" stroke-width=\"2\" stroke-linejoin=\"round\" stroke-linecap=\"round\"{dash} points=\"{}\"/>\n",
            points.join(" ")
        );
    }
    let mut lx = X0;
    for (arm, (color, dash)) in s.arms.iter().zip(styles) {
        out += &format!(
            "<line x1=\"{lx:.1}\" x2=\"{:.1}\" y1=\"56\" y2=\"56\" stroke=\"{color}\" stroke-width=\"2\"{dash}/>\n",
            lx + 28.0
        );
        out += &format!(
            "<text x=\"{:.1}\" y=\"60\">{} · mean {:.3}</text>\n",
            lx + 34.0,
            xml(&arm.arm),
            arm.custody_fraction
        );
        lx += 260.0;
    }
    out + "</svg>\n"
}

#[allow(
    clippy::disallowed_methods,
    reason = "benchmark timing is measurement, not simulation"
)]
fn now() -> std::time::Instant {
    std::time::Instant::now()
}

/// `skein bench`: `ticks` steps timed after `warm_up_ticks` untimed ones. `final_digest` names the
/// state the timed window ended in.
#[derive(Debug, Serialize)]
pub struct StepBench {
    pub scenario: String,
    pub drones: u32,
    pub vehicles: u32,
    pub warm_up_ticks: u64,
    pub ticks: u64,
    pub total_ms: f64,
    pub mean_tick_us: f64,
    pub final_digest: String,
}

/// Time `ticks` steps after `warm_up` untimed ones, optionally overriding the fleet size (the scale
/// probe), which only a one-group fleet takes: a fleet of groups is refused. The warm-up lets the
/// timed window start past the launch, when the drones still fly within one hop of each other and a
/// delivery tree is a single layer.
pub fn bench_steps(
    bundle: &ScenarioBundle,
    drones: Option<u32>,
    seed: u64,
    warm_up: u64,
    ticks: u64,
) -> Result<StepBench, CliError> {
    let base = now();
    bench_steps_on(bundle, drones, seed, warm_up, ticks, |_| {
        base.elapsed().as_secs_f64() * 1000.0
    })
}

/// `bench_steps`, reading the time in ms from `clock`, which is handed the sim's tick at each read:
/// once as the timed window opens, after the warm-up, and once as it closes.
pub fn bench_steps_on(
    bundle: &ScenarioBundle,
    drones: Option<u32>,
    seed: u64,
    warm_up: u64,
    ticks: u64,
    mut clock: impl FnMut(u64) -> f64,
) -> Result<StepBench, CliError> {
    let mut b = bundle.clone();
    if let Some(n) = drones {
        let Some(g) = b.scenario.fleet.one_mut() else {
            return Err(CliError("bench --drones needs a one-group fleet".into()));
        };
        g.count = n;
    }
    let (scenario, count, vehicles) = (
        b.scenario.name.clone(),
        b.scenario.fleet.count(),
        b.scenario.vehicles.count,
    );
    let mut sim = Sim::new(Arc::new(b), seed);
    for _ in 0..warm_up {
        sim.step();
    }
    let start = clock(sim.tick());
    for _ in 0..ticks {
        sim.step();
    }
    let total_ms = clock(sim.tick()) - start;
    Ok(StepBench {
        scenario,
        drones: count,
        vehicles,
        warm_up_ticks: warm_up,
        ticks,
        total_ms,
        mean_tick_us: total_ms * 1000.0 / ticks as f64,
        final_digest: sim.digest_hex(),
    })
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
/// model's loss and the default radio, on `coverage::cell_centers` by `coverage::station_margin`
/// (a cell closes at 0 dB or more), the one grid and rule `coverage-map` reads too.
pub fn station_coverage(bundle: &ScenarioBundle) -> Vec<StationCoverage> {
    let r = RadioParams::default();
    let (_, _, grid) = coverage::cell_centers(bundle);
    let mut out = Vec::new();
    for drone_agl_m in [150.0, 250.0] {
        for antenna_m in [2.0, 30.0, 60.0, 90.0, 100.0] {
            let closed = grid
                .iter()
                .filter(|&&q| {
                    coverage::station_margin(bundle, &r, q, drone_agl_m, antenna_m) >= 0.0
                })
                .count();
            out.push(StationCoverage {
                drone_agl_m,
                antenna_m,
                share: closed as f64 / grid.len() as f64,
            });
        }
    }
    out
}

/// `bytes` in base64 (RFC 4648, the standard alphabet, padded): the run export's terrain heights.
pub fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        // Three bytes, zero-filled past the end, as four 6-bit digits; a chunk of n bytes shows n + 1
        // of them and pads to four with `=`.
        let byte = |i: usize| u32::from(chunk.get(i).copied().unwrap_or(0));
        let n = byte(0) << 16 | byte(1) << 8 | byte(2);
        for i in 0..4 {
            out.push(if i <= chunk.len() {
                char::from(ALPHABET[(n >> (18 - 6 * i) & 63) as usize])
            } else {
                '='
            });
        }
    }
    out
}

/// A scenario's terrain tile as its files hold it, found as `load_bundle` finds it: the header file
/// named relative to the scenario file, the height file relative to the header.
struct TileFiles {
    header_path: PathBuf,
    header_json: String,
    header: TerrainHeader,
    heights_path: PathBuf,
    heights: Vec<u8>,
}

fn read_tile(scenario_path: &Path, terrain: &str) -> Result<TileFiles, CliError> {
    let base = scenario_path.parent().unwrap_or(Path::new("."));
    let header_path = base.join(terrain);
    let header_json = read_text(&header_path)?;
    let header: TerrainHeader = serde_json::from_str(&header_json)
        .map_err(|e| CliError(format!("{}: terrain header: {e}", header_path.display())))?;
    let heights_path = header_path.parent().unwrap_or(base).join(&header.heights);
    let heights = read_bytes(&heights_path)?;
    Ok(TileFiles {
        header_path,
        header_json,
        header,
        heights_path,
        heights,
    })
}

/// `skein export-run`: one run of `bundle` (the scenario at `scenario_path` as `arm`) at `seed` for
/// `ticks`, written to `out` as the run export (`skein_engine::export`): a header, a tick record
/// for each tick divisible by `every`, and an end record, one JSON line each. The tile's raw
/// heights are read again from its files. Nothing is computed beyond the records, and the run is
/// only observed: its end record's digest is `skein run`'s. A failure once `out` is created removes
/// it, so no export short of its end record is left. With `deliveries`, each tick record also lists every receiver's
/// outcome since the record before (the OD36 delivery log); without it the export is byte-identical to one that never
/// had the option.
// The brief fixes this signature: every caller passes the run's eight facts as they are.
#[allow(clippy::too_many_arguments)]
pub fn export_run(
    bundle: Arc<ScenarioBundle>,
    scenario_path: &Path,
    seed: u64,
    ticks: u64,
    every: u64,
    arm: &Arm,
    out: &Path,
    deliveries: bool,
) -> Result<EndRecord, CliError> {
    export_run_with(
        bundle,
        scenario_path,
        seed,
        ticks,
        every,
        arm,
        out,
        deliveries,
        &[],
    )
}

/// `export_run`, replaying the input log `inputs` (`skein export-run --inputs FILE`), scheduled as `skein digest` and
/// the gates schedule theirs: the run is the one they measure, and its end record's digest is theirs. The export's
/// format is unchanged, so its header does not name the log; the records show what the orders did.
#[allow(clippy::too_many_arguments)]
pub fn export_run_with(
    bundle: Arc<ScenarioBundle>,
    scenario_path: &Path,
    seed: u64,
    ticks: u64,
    every: u64,
    arm: &Arm,
    out: &Path,
    deliveries: bool,
    inputs: &[InputEntry],
) -> Result<EndRecord, CliError> {
    use std::io::Write;
    let at = |e: &dyn std::fmt::Display| CliError(format!("{}: {e}", out.display()));
    let tile = read_tile(scenario_path, &bundle.scenario.terrain)?;
    let h = &tile.header;
    let terrain = TerrainGrid {
        cols: h.cols,
        rows: h.rows,
        cell_m: h.cell_m,
        height_scale_m: h.height_scale_m,
        height_offset_m: h.height_offset_m,
        heights_b64: base64(&tile.heights),
    };
    let info = RunInfo {
        // The file's name only, so the export does not depend on where it ran.
        file: (scenario_path.file_name())
            .map_or_else(String::new, |f| f.to_string_lossy().into_owned()),
        arm: arm.name(),
        ticks,
        every,
        deliveries,
    };
    let mut exporter = Exporter::new(&info).map_err(|e| at(&e))?;
    let mut sim = scheduled_sim(bundle, seed, inputs)?;
    sim.set_delivery_log(deliveries);
    let header = export::header(&sim, &info, terrain).map_err(|e| at(&e))?;
    if let Some(dir) = out.parent() {
        std::fs::create_dir_all(dir).map_err(|e| CliError(format!("{}: {e}", dir.display())))?;
    }
    let file = std::fs::File::create(out).map_err(|e| at(&e))?;
    let mut w = std::io::BufWriter::new(file);
    let mut written = || {
        write_line(&mut w, &header).map_err(|e| at(&e))?;
        for _ in 0..ticks {
            sim.step();
            if let Some(record) = exporter.observe(&sim).map_err(|e| at(&e))? {
                write_line(&mut w, &record).map_err(|e| at(&e))?;
            }
        }
        let end = exporter.end(&sim).map_err(|e| at(&e))?;
        write_line(&mut w, &end).map_err(|e| at(&e))?;
        w.flush().map_err(|e| at(&e))?;
        Ok(end)
    };
    let written = written();
    if written.is_err() {
        // The file is closed first: an open file cannot be removed on Windows.
        drop(w);
        let _ = std::fs::remove_file(out);
    }
    written
}

/// `value` as one line of JSON: serde_json's compact form (keys in field order, each float the
/// shortest text that reads back to it), then LF.
fn write_line<T: Serialize>(w: &mut impl std::io::Write, value: &T) -> std::io::Result<()> {
    serde_json::to_writer(&mut *w, value)?;
    w.write_all(b"\n")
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_activation_must_be_detected_or_censored_before_its_deadline() {
        let mut evidence = JammingEvidence::default();
        assert!(SeedInterference::from_evidence(1, evidence.clone()).passed);
        evidence.first_active_tick = Some(3000);
        evidence.activation_started = 1;
        assert!(
            !SeedInterference::from_evidence(1, evidence.clone()).passed,
            "unfinished activation"
        );
        evidence.first_raised_tick = Some(3600);
        evidence.activation_met = 1;
        evidence.max_raise_delay_ticks = 600;
        let exact = SeedInterference::from_evidence(1, evidence.clone());
        assert!(exact.passed);
        assert_eq!(exact.raised_after_s, Some(60.0));
        evidence.activation_started = 2;
        evidence.activation_timeouts = 1;
        assert!(
            !SeedInterference::from_evidence(1, evidence.clone()).passed,
            "later activation timed out"
        );
        evidence.activation_timeouts = 0;
        evidence.activation_censored = 1;
        assert!(
            SeedInterference::from_evidence(1, evidence.clone()).passed,
            "short second window is censored"
        );
        evidence.unexplained_raises = 1;
        assert!(!SeedInterference::from_evidence(1, evidence.clone()).passed);
        evidence.unexplained_raises = 0;
        evidence.quiet_raised_ticks = 1;
        assert!(!SeedInterference::from_evidence(1, evidence).passed);
    }

    #[test]
    fn the_noise_explained_allowance_is_one_for_the_whole_arm() {
        let seed = |id| {
            SeedInterference::from_evidence(
                id,
                JammingEvidence {
                    noise_explained_raises: 1,
                    first_active_tick: Some(1),
                    first_raised_tick: Some(10),
                    ..JammingEvidence::default()
                },
            )
        };
        assert!(summarize_interference("one".into(), vec![seed(1)]).passed);
        let two = summarize_interference("two".into(), vec![seed(1), seed(2)]);
        assert_eq!(two.noise_explained_raises, 2);
        assert!(!two.passed);
    }

    #[test]
    fn contested_mode_requires_a_met_activation_in_every_seed() {
        let met = JammingEvidence {
            activation_started: 1,
            activation_met: 1,
            ..JammingEvidence::default()
        };
        let censored = JammingEvidence {
            activation_started: 1,
            activation_censored: 1,
            ..JammingEvidence::default()
        };
        for missing in [JammingEvidence::default(), censored] {
            let mut check = summarize_interference(
                "control".into(),
                vec![
                    SeedInterference::from_evidence(1, met.clone()),
                    SeedInterference::from_evidence(2, missing),
                ],
            );
            assert!(
                check.passed,
                "quiet and short-window control arms remain valid"
            );
            check.require_activation();
            assert!(check.require_activation);
            assert!(check.seeds[0].passed);
            assert!(!check.seeds[1].passed);
            assert!(
                !check.passed,
                "one detected seed cannot cover an undetected seed"
            );
        }
        let mut check = summarize_interference(
            "contested".into(),
            vec![SeedInterference::from_evidence(1, met)],
        );
        check.require_activation();
        assert!(check.passed);
    }

    /// Drone 1 is cut over ticks [100, 200); drone 2 never is.
    const CUT: [CutDrone; 1] = [CutDrone {
        from: 100,
        to: 200,
        id: 1,
    }];

    /// Ticks 1–`last` of two drones, `silent(t, id)` at the station, with a 60-tick warm-up.
    fn tally_to(
        last: u64,
        cut_drones: &[CutDrone],
        silent: impl Fn(u64, NodeId) -> bool,
    ) -> ContactTally {
        let mut tally = ContactTally::new(cut_drones.len(), 2);
        for t in 1..=last {
            let s: Vec<bool> = (1..=2).map(|id| silent(t, id)).collect();
            let c: Vec<bool> = (1..=2)
                .map(|id| {
                    cut_drones
                        .iter()
                        .any(|d| d.id == id && (d.from..d.to).contains(&t))
                })
                .collect();
            tally.observe(t, cut_drones, &s, &c, 60);
        }
        tally
    }

    /// Ticks 1–300.
    fn tally(cut_drones: &[CutDrone], silent: impl Fn(u64, NodeId) -> bool) -> ContactTally {
        tally_to(300, cut_drones, silent)
    }

    /// Whether the trace passes with a contact rule and a bound of 50 ticks.
    fn passes(cut_drones: &[CutDrone], silent: impl Fn(u64, NodeId) -> bool) -> bool {
        tally(cut_drones, silent).passes(50, 50)
    }

    /// Drone 1 falls silent 40 ticks into its cut and is heard again 5 ticks after it.
    fn base(t: u64, id: NodeId) -> bool {
        id == 1 && (140..205).contains(&t)
    }

    #[test]
    fn a_cut_label_takes_two_lines_when_one_does_not_fit_its_band() {
        // 18 characters at 7.5 px and 5 px either side take 145 px: Cut Off's 120 s band on the
        // 720 s chart is 106 px wide, so its times go on a line of their own, of 9 characters.
        assert_eq!(cut_label(300.0, 420.0, 106.0), ["link cut", "5:00–7:00"]);
        assert_eq!(cut_label(20.0, 50.0, 145.0), ["link cut 0:20–0:50"]);
        assert_eq!(cut_label(20.0, 50.0, 144.9).len(), 2);
    }

    #[test]
    fn a_seed_passes_only_when_cut_drones_fall_silent_stay_silent_and_are_heard_again() {
        let b = tally(&CUT, base);
        assert_eq!(
            (b.silent_after[0], b.heard_again[0], b.leaked),
            (Some(40), Some(5), false)
        );
        assert_eq!(
            (b.other, b.longest),
            (5, 5),
            "only the 5 ticks after the cut"
        );
        assert!(b.passes(50, 50));
        // Silent within the contact time of the cut's start, and not later; never silent fails.
        assert!(passes(&CUT, |t, id| id == 1 && (150..205).contains(&t)));
        assert!(!passes(&CUT, |t, id| id == 1 && (151..205).contains(&t)));
        assert!(!passes(&CUT, |_, _| false), "never silent");
        // Heard during the cut once silent.
        assert!(!passes(&CUT, |t, id| base(t, id) && t != 170));
        // Heard again within the bound of the cut's end, and not later; never heard again fails.
        assert!(passes(&CUT, |t, id| id == 1 && (140..250).contains(&t)));
        assert!(!passes(&CUT, |t, id| id == 1 && (140..251).contains(&t)));
        assert!(
            !passes(&CUT, |t, id| id == 1 && t >= 140),
            "never heard again"
        );
    }

    #[test]
    fn a_seed_fails_when_a_drone_stays_silent_longer_than_the_bound_with_no_cut_to_explain_it() {
        // Drone 2, never cut, may be silent for the bound and not a tick longer.
        assert!(passes(&CUT, |t, id| base(t, id)
            || id == 2 && (230..280).contains(&t)));
        let t = tally(&CUT, |t, id| {
            base(t, id) || id == 2 && (230..281).contains(&t)
        });
        assert_eq!((t.other, t.longest), (5 + 51, 51));
        assert!(!t.passes(50, 50));
        // The warm-up's 60 ticks do not count: silent through tick 110 is 50 ticks, through 111 is 51.
        assert!(passes(&CUT, |t, id| base(t, id) || id == 2 && t <= 110));
        assert!(!passes(&CUT, |t, id| base(t, id) || id == 2 && t <= 111));
        // Silence a cut explains never counts: drone 1 silent from the start through its cut.
        let cut_through = tally(&CUT, |t, id| id == 1 && t < 205);
        assert_eq!((cut_through.other, cut_through.longest), (39 + 5, 39));
    }

    #[test]
    fn a_cut_ending_in_the_warm_up_is_still_heard_again_within_the_bound() {
        // The cut ends at tick 55, inside the warm-up, so only its own check sees the silence before
        // tick 61: heard again 50 ticks after the cut passes, and 52 fails.
        let early = [CutDrone {
            from: 1,
            to: 55,
            id: 1,
        }];
        assert!(passes(&early, |t, id| id == 1 && t < 105));
        let late = tally(&early, |t, id| id == 1 && t < 107);
        assert_eq!((late.heard_again[0], late.longest), (Some(52), 46));
        assert!(!late.passes(50, 50));
        // Never heard again in a run that ends 50 ticks after the cut: only 45 ticks count after
        // the warm-up, but the drone was not heard again.
        let never = tally_to(105, &early, |_, id| id == 1);
        assert_eq!((never.heard_again[0], never.longest), (None, 45));
        assert!(!never.passes(50, 50));
    }
}
