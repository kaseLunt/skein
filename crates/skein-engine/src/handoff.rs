//! The Ridge Handoff check (spec §8.1, §13): when a held vehicle crosses the ridge, does it stay in
//! some custodian's view? Evaluator code: it reads truth (the vehicle's position, every drone's
//! position and brain) and feeds nothing back.
//!
//! The crossing window opens when the vehicle, held by some drone, passes `APPROACH_M` before the
//! crest heading toward it, and closes when it is `EXIT_M` past the crest. A custodian is a drone
//! holding or handing over a slot (the world has one vehicle). The crossing succeeds when at every
//! tick of the window some custodian's sensor can observe the vehicle (field of regard and terrain
//! line of sight, `skein_model::sensor::observable`): whenever the custodian of the moment loses
//! line of sight, the next one is already in position.
//!
//! Every tick the vehicle is lost is classified, so terrain limits can be told from algorithm
//! misses. It is *infeasible* when no observation point the planner may choose could observe the
//! vehicle: the ring points around its true position at every bearing and observation altitude,
//! and every drone's own position. It is *missed* when some such point could have, but no
//! custodian was at one. Missed does not mean reachable in time: only that terrain did not forbid
//! it. The keep-station points (OD17a) are not enumerated: each is a drone's position carried
//! along its own forecast. A tick one of them could have covered would count as infeasible rather
//! than missed, never the reverse. Infeasible ticks were 0 in every measured run.

use crate::scenario::ScenarioBundle;
use crate::sim::Sim;
use crate::testworld::{RIDGE_CREST_E, RIDGE_HANDOFF_NAME};
use crate::vehicles;
use serde::Serialize;
use skein_autonomy::observe::Planner;
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::NodeId;
use skein_model::params::SensorParams;
use skein_model::sensor::observable;
use skein_model::terrain::Terrain;
use std::sync::Arc;

/// The window opens this far before the crest, m.
pub const APPROACH_M: f64 = 300.0;
/// ... and closes this far past it, m.
pub const EXIT_M: f64 = 400.0;

/// One seed's crossing.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Crossing {
    pub seed: u64,
    /// Tick the window opened and closed; `None` if no held crossing happened in the scenario.
    pub window: Option<(u64, u64)>,
    /// Ticks in the window on which no custodian observed the vehicle and no allowed observation
    /// point could have: the terrain hid it.
    pub infeasible_ticks: u64,
    /// Ticks in the window on which no custodian observed the vehicle although some allowed
    /// observation point could have.
    pub missed_ticks: u64,
    /// Drones that held the vehicle during the window: those holding it when the window opened,
    /// in id order, then each later one in the order it first held it.
    pub custodians: Vec<NodeId>,
}

impl Crossing {
    /// Ticks in the window on which no custodian observed the vehicle.
    pub fn lost_ticks(&self) -> u64 {
        self.infeasible_ticks + self.missed_ticks
    }

    pub fn success(&self) -> bool {
        self.window.is_some() && self.lost_ticks() == 0
    }

    /// Whether more than one drone held a slot during the window: custody passed from one drone to
    /// another, or a second drone held a duplicate of the vehicle's track for a while (M1b §6).
    /// Since custodians keep station (OD17a), every Ridge Handoff crossing it counts in seeds
    /// 1–1,000 is of the second kind.
    pub fn handoff(&self) -> bool {
        self.custodians.len() > 1
    }
}

/// Drones holding or handing over a slot.
fn custodians(sim: &Sim) -> Vec<NodeId> {
    sim.drones()
        .iter()
        .filter(|d| d.brain.custody().is_some_and(|b| b.slot().is_some()))
        .map(|d| d.id)
        .collect()
}

/// Whether some observation point the planner may choose could observe a vehicle at `ground`:
/// a ring point around it, or one of `stays` (drones' own positions). Uses the real sensor, not
/// the planning margin. Keep-station points are not enumerated (see the module doc).
pub fn feasible(
    planner: &Planner<'_>,
    sensor: &SensorParams,
    terrain: &Terrain,
    ground: Vec2,
    stays: impl IntoIterator<Item = Vec3>,
) -> bool {
    let sees = |p: skein_autonomy::observe::ObsPoint| {
        observable(sensor, terrain, p.sensor(terrain), ground).is_some()
    };
    planner.ring_points(ground).into_iter().any(sees)
        || stays.into_iter().any(|here| sees(planner.stay(here)))
}

/// Why `bundle` cannot be checked for a ridge crossing, or `None` when it can. The check follows
/// vehicle 0 across the crest line of the generated Ridge Handoff world
/// (`testworld::ridge_handoff_files_with`), so it needs that world's terrain and exactly one
/// vehicle.
pub fn not_a_ridge_world(bundle: &ScenarioBundle) -> Option<String> {
    let terrain = bundle.terrain.name();
    if terrain != RIDGE_HANDOFF_NAME {
        return Some(format!(
            "not the Ridge Handoff world: its terrain is \"{terrain}\", not \"{RIDGE_HANDOFF_NAME}\""
        ));
    }
    let vehicles = bundle.scenario.vehicles.count;
    if vehicles != 1 {
        return Some(format!(
            "not the Ridge Handoff world: it has {vehicles} vehicles, not 1"
        ));
    }
    None
}

/// Run `seed` until the first held crossing of the ridge has finished, or the scenario ends.
pub fn ridge_crossing(bundle: &Arc<ScenarioBundle>, seed: u64) -> Crossing {
    let mut sim = Sim::new(Arc::clone(bundle), seed);
    let b = Arc::clone(bundle);
    let sc = &b.scenario;
    let planner = Planner::new(&sc.drone, &sc.sensor, &sc.custody, &b.terrain);
    let mut out = Crossing {
        seed,
        window: None,
        infeasible_ticks: 0,
        missed_ticks: 0,
        custodians: Vec::new(),
    };
    let mut open: Option<(u64, f64)> = None;
    let mut before = f64::NAN;
    for _ in 0..sim.duration_ticks() {
        sim.step();
        let v = &sim.vehicles()[0];
        let e = vehicles::pose(v, &b.roads, &b.terrain).0.e;
        let x = e - RIDGE_CREST_E;
        match open {
            None => {
                // Crossing the approach line toward the crest, from either side.
                let entered = (before < -APPROACH_M && x >= -APPROACH_M)
                    || (before > APPROACH_M && x <= APPROACH_M);
                let held = custodians(&sim);
                if entered && !held.is_empty() {
                    open = Some((sim.tick(), -x.signum()));
                    out.custodians = held;
                }
            }
            Some((start, heading)) => {
                let ground = vehicles::pose(v, &b.roads, &b.terrain).0.horiz();
                let held = custodians(&sim);
                for id in &held {
                    if !out.custodians.contains(id) {
                        out.custodians.push(*id);
                    }
                }
                let seen = held.iter().any(|&id| {
                    let d = sim.drone(id).expect("custodians are drones");
                    observable(&sc.sensor, &b.terrain, d.kin.pos, ground).is_some()
                });
                if !seen {
                    let stays = sim.drones().iter().map(|d| d.kin.pos);
                    if feasible(&planner, &sc.sensor, &b.terrain, ground, stays) {
                        out.missed_ticks += 1;
                    } else {
                        out.infeasible_ticks += 1;
                    }
                }
                if x * heading >= EXIT_M {
                    out.window = Some((start, sim.tick()));
                    return out;
                }
            }
        }
        before = x;
    }
    out
}

/// The Ridge Handoff result over many seeds.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HandoffSummary {
    pub seeds: u64,
    /// Seeds with a held crossing.
    pub crossings: u64,
    pub successes: u64,
    /// Seeds in which more than one drone held a slot during the crossing (`Crossing::handoff`),
    /// and how many of those kept the vehicle in sight throughout.
    pub handoffs: u64,
    pub handoffs_in_time: u64,
    /// Seeds with no held crossing before the scenario ended (counted as failures).
    pub no_crossing: u64,
    /// Failed crossings whose lost ticks were all infeasible, and those with at least one missed
    /// tick.
    pub failed_infeasible: u64,
    pub failed_missed: u64,
    /// Lost ticks over all crossings, by class.
    pub infeasible_ticks: u64,
    pub missed_ticks: u64,
    pub success_fraction: f64,
    pub failures: Vec<Crossing>,
}

impl HandoffSummary {
    pub fn of(crossings: impl IntoIterator<Item = Crossing>) -> Self {
        let mut s = Self {
            seeds: 0,
            crossings: 0,
            successes: 0,
            handoffs: 0,
            handoffs_in_time: 0,
            no_crossing: 0,
            failed_infeasible: 0,
            failed_missed: 0,
            infeasible_ticks: 0,
            missed_ticks: 0,
            success_fraction: 0.0,
            failures: Vec::new(),
        };
        for c in crossings {
            s.seeds += 1;
            s.handoffs += u64::from(c.handoff());
            s.handoffs_in_time += u64::from(c.handoff() && c.success());
            s.infeasible_ticks += c.infeasible_ticks;
            s.missed_ticks += c.missed_ticks;
            if c.window.is_none() {
                s.no_crossing += 1;
            } else {
                s.crossings += 1;
                if c.missed_ticks > 0 {
                    s.failed_missed += 1;
                } else if c.infeasible_ticks > 0 {
                    s.failed_infeasible += 1;
                }
            }
            if c.success() {
                s.successes += 1;
            } else {
                s.failures.push(c);
            }
        }
        s.success_fraction = s.successes as f64 / s.seeds.max(1) as f64;
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::ridge_handoff_bundle;
    use skein_model::params::{CustodyParams, DroneParams};

    #[test]
    fn custody_crosses_the_ridge_in_sight() {
        let b = Arc::new(ridge_handoff_bundle());
        let s = HandoffSummary::of((1..=10).map(|seed| ridge_crossing(&b, seed)));
        assert_eq!(s.successes, 10, "{:?}", s.failures);
        // OD17a re-frames handoff as "hand off when you must": a custodian that can follow its
        // vehicle over the ridge does. Main §8.1 never gated the count. The handover itself is
        // exercised end to end by `sim::tests::a_custodian_about_to_lose_sight_hands_over_before_it_does`.
        println!("{} of 10 crossings handed off", s.handoffs);
        assert_eq!(s.handoffs_in_time, s.handoffs);
        assert_eq!((s.infeasible_ticks, s.missed_ticks), (0, 0));
    }

    #[test]
    fn the_summary_counts_failures_and_missing_crossings() {
        let c = |seed, window, infeasible_ticks, missed_ticks, custodians: &[NodeId]| Crossing {
            seed,
            window,
            infeasible_ticks,
            missed_ticks,
            custodians: custodians.to_vec(),
        };
        let s = HandoffSummary::of([
            c(1, Some((10, 20)), 0, 0, &[1, 2]),
            c(2, Some((10, 20)), 3, 0, &[1, 2]),
            c(3, None, 0, 0, &[]),
            c(4, Some((10, 20)), 0, 0, &[4]),
            c(5, Some((10, 20)), 2, 5, &[4]),
        ]);
        assert_eq!(
            (
                s.seeds,
                s.crossings,
                s.successes,
                s.handoffs,
                s.handoffs_in_time
            ),
            (5, 4, 2, 2, 1)
        );
        assert_eq!((s.no_crossing, s.success_fraction), (1, 0.4));
        assert_eq!((s.failed_infeasible, s.failed_missed), (1, 1));
        assert_eq!((s.infeasible_ticks, s.missed_ticks), (5, 5));
        assert_eq!(
            s.failures.iter().map(|f| f.seed).collect::<Vec<_>>(),
            vec![2, 3, 5]
        );
    }

    #[test]
    fn only_the_ridge_world_can_be_checked() {
        assert_eq!(not_a_ridge_world(&ridge_handoff_bundle()), None);
        let crossing = crate::testworld::crossing_bundle();
        let why = not_a_ridge_world(&crossing).unwrap();
        assert!(why.contains("its terrain is \"crossing\""), "{why}");
        let mut empty = ridge_handoff_bundle();
        empty.scenario.vehicles.count = 0;
        let why = not_a_ridge_world(&empty).unwrap();
        assert!(why.contains("it has 0 vehicles, not 1"), "{why}");
    }

    /// A plateau at 1,100 m with a pit 600 m deep (its floor at 500 m) and about 200 m across at
    /// (1500, 1500).
    fn pit() -> Terrain {
        let (n, cell) = (301u32, 10.0);
        let mut h = vec![1100.0; (n * n) as usize];
        for r in 140..=160 {
            for c in 140..=160 {
                h[(r * n + c) as usize] = 500.0;
            }
        }
        Terrain::from_heights("pit", n, n, cell, h).unwrap()
    }

    #[test]
    fn a_vehicle_the_terrain_hides_from_every_allowed_point_is_infeasible() {
        let t = pit();
        let (d, s, c) = (
            DroneParams::default(),
            SensorParams::default(),
            CustodyParams::default(),
        );
        let planner = Planner::new(&d, &s, &c, &t);
        let bottom = Vec2::new(1500.0, 1500.0);
        // No ring point sees into the pit from 350 or 700 m away.
        assert!(!feasible(&planner, &s, &t, bottom, []));
        // A drone hovering over the pit could.
        assert!(feasible(
            &planner,
            &s,
            &t,
            bottom,
            [Vec3::new(1500.0, 1500.0, 800.0)]
        ));
        // On the plateau the rings see it.
        assert!(feasible(&planner, &s, &t, Vec2::new(500.0, 500.0), []));
    }
}
