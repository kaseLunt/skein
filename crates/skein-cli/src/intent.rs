//! `skein check-intent` (M2 spec §13's intent delivery, D18; the old M2b exit criterion's coverage agreement). For each
//! order the station turns into a version, the drones outside its true two-way component on that tick are cut off (this
//! plan's R11). Each one's delay is the connected time, the ticks it shares a component with a holder, until it holds the
//! version; its attempts are the intent receptions tried at it meanwhile (the delivery log). One sample per seed: the
//! slowest cut-off drone's delay. After the last scripted cut ends, every custody drone must reach, for every cell observed
//! before, the newest tick any drone held then, within `COVERAGE_BOUND_S`, or `COVERAGE_LOST_BOUND_S` where a coverage
//! reception was lost meanwhile. A runner, not evaluator state (R10): it reads the simulation's public state each tick.

use crate::{CliError, per_seed, scheduled_sim};
use serde::Serialize;
use skein_engine::channel::{Outcome, PayloadKind};
use skein_engine::jamming::InputEntry;
use skein_engine::scenario::tick_of;
use skein_engine::{DT, ScenarioBundle, Sim};
use skein_model::msg::{GROUND_STATION, NodeId};
use std::sync::Arc;

/// The design bound after a heal (§4.2), reported: the share of deliveries within it.
pub const DESIGN_BOUND_S: f64 = 12.0;
pub const COVERAGE_BOUND_S: f64 = 60.0;
pub const COVERAGE_LOST_BOUND_S: f64 = 120.0;

#[derive(Debug, Serialize)]
pub struct DroneDelivery {
    pub drone: NodeId,
    pub version: u32,
    pub delay_s: Option<f64>,
    pub attempts: u32,
}

#[derive(Debug, Serialize)]
pub struct SeedIntent {
    pub seed: u64,
    pub cut_off: Vec<DroneDelivery>,
    pub all_delivered: bool,
    /// The slowest cut-off drone's delay, s; `None` when one never held its version.
    pub slowest_s: Option<f64>,
    pub coverage_agreed_s: Option<f64>,
    pub coverage_lost: bool,
    pub coverage_ok: bool,
}

#[derive(Debug, Serialize)]
pub struct IntentCheck {
    pub scenario: String,
    pub inputs: usize,
    /// The gate's bound on X(⌈0.9·n⌉): given (`--max-p90`), or this run's X(n) rounded up, the first baseline (D18).
    pub bound_s: f64,
    pub baseline: bool,
    pub p90_s: Option<f64>,
    pub max_s: Option<f64>,
    pub within_design_share: f64,
    pub attempts_mean: f64,
    pub seeds: Vec<SeedIntent>,
    pub passed: bool,
}

/// The order statistic X(k) of `xs` (1-based), `None` when any sample is missing.
fn order_stat(xs: &[Option<f64>], k: usize) -> Option<f64> {
    let mut v: Vec<f64> = xs.iter().copied().collect::<Option<Vec<f64>>>()?;
    v.sort_by(f64::total_cmp);
    v.get(k.max(1) - 1).copied()
}

fn seed_run(
    bundle: &Arc<ScenarioBundle>,
    inputs: &[InputEntry],
    seed: u64,
) -> Result<SeedIntent, CliError> {
    let sc = &bundle.scenario;
    let mut sim = scheduled_sim(Arc::clone(bundle), seed, inputs)?;
    sim.set_delivery_log(true);
    let fleet = sc.fleet.count();
    let comp = |s: &Sim, n: NodeId| s.radio().map_or(0, |c| c.links().component(n as usize));
    let held = |s: &Sim, d: NodeId| s.drone(d).map_or(0, |x| x.brain.intent().version);
    let heal = sc.link_cuts.iter().map(|c| tick_of(c.to_s)).max();
    // Per (version, cut-off drone): connected ticks so far, attempts, delivered delay.
    let mut track: Vec<(u32, NodeId, u64, u32, Option<u64>)> = Vec::new();
    let (mut known, mut target, mut agreed, mut lost) =
        (0u32, Vec::<(u32, u64)>::new(), None, false);
    for _ in 0..bundle.duration_ticks() {
        sim.step();
        let t = sim.tick();
        let v = sim.station_intent().version;
        for version in known + 1..=v {
            let gs = comp(&sim, GROUND_STATION);
            track.extend(
                (1..=fleet)
                    .filter(|&d| comp(&sim, d) != gs)
                    .map(|d| (version, d, 0, 0, None)),
            );
        }
        known = v;
        for (version, d, connected, attempts, delivered) in
            track.iter_mut().filter(|x| x.4.is_none())
        {
            *attempts += sim
                .deliveries()
                .iter()
                .filter(|x| {
                    x.to == *d
                        && x.kind == PayloadKind::Intent
                        && x.version.is_some_and(|w| w >= u64::from(*version))
                })
                .count() as u32;
            if held(&sim, *d) >= *version {
                *delivered = Some(*connected);
                continue;
            }
            let c = comp(&sim, *d);
            let holder = comp(&sim, GROUND_STATION) == c
                || (1..=fleet).any(|h| h != *d && held(&sim, h) >= *version && comp(&sim, h) == c);
            *connected += u64::from(holder);
        }
        let grid = sim.mission().grid;
        let seen = |s: &Sim, d: NodeId, cell: u32| {
            s.drone(d)
                .and_then(|x| x.brain.custody())
                .map_or(u64::MAX, |b| b.coverage().seen(cell))
        };
        if Some(t) == heal {
            target = (0..grid.len() as u32)
                .filter_map(|cell| {
                    let m = (1..=fleet)
                        .filter_map(|d| {
                            sim.drone(d)
                                .and_then(|x| x.brain.custody())
                                .map(|b| b.coverage().seen(cell))
                        })
                        .max()
                        .unwrap_or(0);
                    (m > 0).then_some((cell, m))
                })
                .collect();
        }
        if let Some(h) = heal
            && t > h
            && agreed.is_none()
        {
            lost |= sim
                .deliveries()
                .iter()
                .any(|x| x.outcome == Outcome::LostToError && x.kind.class() == "coverage");
            if t.is_multiple_of(10)
                && target
                    .iter()
                    .all(|&(cell, m)| (1..=fleet).all(|d| seen(&sim, d, cell) >= m))
            {
                agreed = Some(t - h);
            }
        }
    }
    let cut_off: Vec<DroneDelivery> = track
        .iter()
        .map(|&(version, drone, _, attempts, delivered)| DroneDelivery {
            drone,
            version,
            delay_s: delivered.map(|k| k as f64 * DT),
            attempts,
        })
        .collect();
    let all_delivered = cut_off.iter().all(|d| d.delay_s.is_some());
    let slowest_s =
        all_delivered.then(|| cut_off.iter().filter_map(|d| d.delay_s).fold(0.0, f64::max));
    let coverage_agreed_s = agreed.map(|k| k as f64 * DT);
    let bound = if lost {
        COVERAGE_LOST_BOUND_S
    } else {
        COVERAGE_BOUND_S
    };
    let coverage_ok = heal.is_none() || coverage_agreed_s.is_some_and(|s| s <= bound);
    Ok(SeedIntent {
        seed,
        cut_off,
        all_delivered,
        slowest_s,
        coverage_agreed_s,
        coverage_lost: lost,
        coverage_ok,
    })
}

pub fn check_intent(
    bundle: &Arc<ScenarioBundle>,
    inputs: &[InputEntry],
    seeds: u64,
    max_p90: Option<f64>,
) -> Result<IntentCheck, CliError> {
    if !inputs.iter().any(|e| matches!(e, InputEntry::Operator(_))) {
        return Err(CliError(format!(
            "{}: check-intent needs an operator order (--inputs)",
            bundle.scenario.name
        )));
    }
    let list: Vec<u64> = (1..=seeds).collect();
    let seeds: Vec<SeedIntent> = per_seed(&list, |s| seed_run(bundle, inputs, s))
        .into_iter()
        .collect::<Result<_, _>>()?;
    let samples: Vec<Option<f64>> = seeds.iter().map(|s| s.slowest_s).collect();
    let n = samples.len();
    let p90_s = order_stat(&samples, (9 * n).div_ceil(10));
    let max_s = order_stat(&samples, n);
    let bound_s = max_p90.unwrap_or_else(|| max_s.map_or(f64::INFINITY, f64::ceil));
    let deliveries: Vec<&DroneDelivery> = seeds.iter().flat_map(|s| &s.cut_off).collect();
    let share = |f: &dyn Fn(&DroneDelivery) -> bool| {
        deliveries.iter().filter(|d| f(d)).count() as f64 / deliveries.len().max(1) as f64
    };
    let passed = seeds.iter().all(|s| s.all_delivered && s.coverage_ok)
        && p90_s.is_some_and(|p| p <= bound_s);
    Ok(IntentCheck {
        scenario: bundle.scenario.name.clone(),
        inputs: inputs.len(),
        bound_s,
        baseline: max_p90.is_none(),
        p90_s,
        max_s,
        within_design_share: share(&|d| d.delay_s.is_some_and(|x| x <= DESIGN_BOUND_S)),
        attempts_mean: deliveries
            .iter()
            .map(|d| f64::from(d.attempts))
            .sum::<f64>()
            / deliveries.len().max(1) as f64,
        seeds,
        passed,
    })
}
