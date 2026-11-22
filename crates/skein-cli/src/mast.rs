//! `skein check-mast` (M2 spec §14, M2a's exit criterion): with the mast down a group is out of
//! contact; raised, it is heard within `MAST_BOUND_S`; and against the paired `--mast off` arm, the
//! station hears measurably more after the raise.

use crate::{Arm, CliError, per_seed};
use serde::Serialize;
use skein_engine::frame::CONTACT_STRIDE;
use skein_engine::scenario::tick_of;
use skein_engine::sim::Sim;
use skein_engine::{ScenarioBundle, TICK_HZ};
use skein_model::msg::NodeId;
use std::sync::Arc;

/// Every drone silent before the raise is heard within this long after it, s (M2 §14, M2a).
pub const MAST_BOUND_S: f64 = 5.0;
/// Silent drones in display groups of two or more the tick before the raise, at least (all 6 are out; OD38).
pub const MAST_MIN_OUT: u32 = 3;
/// The mesh contact the mast adds after the raise, at least: the share of drone-ticks the station hears from
/// the raise to the end with the mast, less the `--mast off` arm's over the same ticks. Measured 0.998 against
/// 0.0 on seeds 1 to 20 (`docs/perf/m2a-ui/check-mast.json`), a figure set by the heartbeat and link-refresh
/// timing rather than the seed; 0.9 keeps clear of it and still fails a slower recovery. Never loosened.
pub const MAST_MIN_GAIN: f64 = 0.9;

#[derive(Debug, Serialize)]
pub struct MastCheck {
    pub scenario: String,
    pub raise_tick: u64,
    /// The bounds each seed is judged by: `MAST_BOUND_S`, `MAST_MIN_OUT` and `MAST_MIN_GAIN`.
    pub bound_s: f64,
    pub min_out: u32,
    pub min_gain: f64,
    pub seeds: Vec<SeedMast>,
    pub passed: bool,
}

#[derive(Debug, Serialize)]
pub struct SeedMast {
    pub seed: u64,
    /// The tick before the raise: silent drones in display groups of two or more, and those groups.
    pub out_before: u32,
    pub groups_before: u32,
    /// From the raise until every drone the station did not hear the tick before it is heard, s; `None` if
    /// one never is. By the station's contact rule, so a drone it never heard is waited for too.
    pub heard_after_s: Option<f64>,
    /// `MAST_BOUND_S` after the raise: the drones the station does not hear, a drone it never heard
    /// included (the gate: none).
    pub out_after: u32,
    /// Drone-ticks heard over drone-ticks, from the raise to the end: as written, and `--mast off`.
    pub mesh_after_up: f64,
    pub mesh_after_off: f64,
    /// The same per fleet group, `[up, off]`, in group order (one entry under OD38, equal to `mesh_after_*`).
    pub groups_after: Vec<[f64; 2]>,
}

impl SeedMast {
    /// The gate on one seed: a group out before the raise, every drone then unheard heard within
    /// `MAST_BOUND_S` and none unheard at it, and the mast's gain over its `--mast off` arm.
    fn passes(&self) -> bool {
        self.out_before >= MAST_MIN_OUT
            && self.groups_before >= 1
            && self.heard_after_s.is_some_and(|h| h <= MAST_BOUND_S)
            && self.out_after == 0
            && self.mesh_after_off + MAST_MIN_GAIN <= self.mesh_after_up
    }
}

/// One run's contact from `raise` on, and the groups the tick before it.
struct Run {
    out_before: u32,
    groups_before: u32,
    out_after: u32,
    heard_after: Option<u64>,
    heard_ticks: Vec<u64>,
    ticks: u64,
}

/// Silent drones in display groups of two or more, and those groups, by CONTACT's group column (each
/// group labeled by its lowest member). A drone the station never heard has no CONTACT row, so it is in
/// no group, as on the map.
fn grouped(contact: &[f32]) -> (u32, u32) {
    let mut sizes = std::collections::BTreeMap::new();
    for row in contact.chunks(CONTACT_STRIDE) {
        if row[1] == 1.0 {
            *sizes.entry(row[6] as u32).or_insert(0u32) += 1;
        }
    }
    let big = sizes.values().filter(|&&k| k >= 2);
    (big.clone().sum(), big.count() as u32)
}

/// One run of `b`. Who is out reads the station's contact rule (`Sim::station_contact`), which counts a
/// drone it never heard as unheard; only the groups before the raise read CONTACT.
fn run(b: &Arc<ScenarioBundle>, seed: u64, raise: u64, bound: u64) -> Run {
    let sc = &b.scenario;
    let mut sim = Sim::new(Arc::clone(b), seed);
    let mut contact = Vec::new();
    let mut out = Run {
        out_before: 0,
        groups_before: 0,
        out_after: 0,
        heard_after: None,
        heard_ticks: vec![0; sc.fleet.groups().len()],
        ticks: 0,
    };
    // The drones the station does not hear the tick before the raise.
    let mut waiting: Vec<NodeId> = Vec::new();
    let mut heard: Vec<bool> = Vec::new();
    for _ in 0..b.duration_ticks() {
        sim.step();
        let t = sim.tick();
        if t + 1 == raise {
            sim.write_contact(&mut contact);
            (out.out_before, out.groups_before) = grouped(&contact);
            waiting = sim
                .station_contact()
                .filter(|c| !c.heard)
                .map(|c| c.id)
                .collect();
        }
        if t >= raise {
            out.ticks += 1;
            heard.clear();
            heard.extend(sim.station_contact().map(|c| c.heard));
            for (id, &h) in (1..).zip(&heard) {
                if h {
                    out.heard_ticks[sc.fleet.group_of(id).unwrap_or(0)] += 1;
                }
            }
            if out.heard_after.is_none() && waiting.iter().all(|&id| heard[id as usize - 1]) {
                out.heard_after = Some(t - raise);
            }
            if t == raise + bound {
                out.out_after = heard.iter().filter(|&&h| !h).count() as u32;
            }
        }
    }
    out
}

/// `skein check-mast` over seeds `1..=seeds` (`MastCheck`).
pub fn check_mast(b: &Arc<ScenarioBundle>, seeds: u64) -> Result<MastCheck, CliError> {
    let sc = &b.scenario;
    let refuse = |why: &str| Err(CliError(format!("{}: check-mast needs {why}", sc.name)));
    let Some(mast) = sc.mast else {
        return refuse("a mast");
    };
    let raise = tick_of(mast.up_at_s);
    let bound = tick_of(MAST_BOUND_S);
    if raise <= tick_of(2.0 * sc.radio.contact_s) {
        return refuse("a mast raised after the fleet's first contact time has run twice");
    }
    if raise + bound > b.duration_ticks() {
        return refuse(&format!("the run to last {MAST_BOUND_S} s past the raise"));
    }
    if seeds == 0 {
        return refuse("a seed");
    }
    let off = Arc::new(
        Arm {
            mast_off: true,
            ..Arm::default()
        }
        .apply(b)?,
    );
    let list: Vec<u64> = (1..=seeds).collect();
    let rows = per_seed(&list, |seed| {
        let (up, down) = (run(b, seed, raise, bound), run(&off, seed, raise, bound));
        let share = |r: &Run, k: usize| {
            r.heard_ticks[k] as f64 / (r.ticks as f64 * f64::from(sc.fleet.groups()[k].count))
        };
        let all = |r: &Run| {
            r.heard_ticks.iter().sum::<u64>() as f64
                / (r.ticks as f64 * f64::from(sc.fleet.count()))
        };
        SeedMast {
            seed,
            out_before: up.out_before,
            groups_before: up.groups_before,
            heard_after_s: up.heard_after.map(|t| t as f64 / f64::from(TICK_HZ)),
            out_after: up.out_after,
            mesh_after_up: all(&up),
            mesh_after_off: all(&down),
            groups_after: (0..sc.fleet.groups().len())
                .map(|k| [share(&up, k), share(&down, k)])
                .collect(),
        }
    });
    let passed = rows.iter().all(SeedMast::passes);
    Ok(MastCheck {
        scenario: sc.name.clone(),
        raise_tick: raise,
        bound_s: MAST_BOUND_S,
        min_out: MAST_MIN_OUT,
        min_gain: MAST_MIN_GAIN,
        seeds: rows,
        passed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::load_bundle;
    use skein_engine::scenario::{Fleet, FleetSpec, LinkCut};
    use std::path::Path;
    use std::sync::Arc;

    fn far_valleys() -> Arc<ScenarioBundle> {
        Arc::new(load_bundle(Path::new("../../scenarios/far-valleys.json")).unwrap())
    }

    /// Far Valleys cut to the raise + 60 s: the gate's window, both arms, in a run the debug build can afford (the full
    /// 960 s, twice, is the release gate's, Step 3).
    fn far_valleys_to_raise_plus_60() -> Arc<ScenarioBundle> {
        let mut b = (*far_valleys()).clone();
        b.scenario.duration_s = b.scenario.mast.unwrap().up_at_s + 60.0;
        Arc::new(b)
    }

    #[test]
    fn far_valleys_outlines_a_group_before_the_raise_and_hears_it_within_5_s_after() {
        let c = check_mast(&far_valleys_to_raise_plus_60(), 1).unwrap();
        let s = &c.seeds[0];
        assert!(
            s.out_before >= MAST_MIN_OUT && s.groups_before >= 1,
            "{s:?}"
        );
        assert!(
            s.heard_after_s.is_some_and(|h| h <= MAST_BOUND_S) && s.out_after == 0,
            "{s:?}"
        );
        assert!(s.mesh_after_off + MAST_MIN_GAIN <= s.mesh_after_up, "{s:?}");
        // The measurable difference: after the raise the team is heard with the mast (all 6 within about a second of
        // the 60 s window, so above 0.95) and never without it.
        assert!(s.mesh_after_up >= 0.95 && s.mesh_after_off == 0.0, "{s:?}");
        assert_eq!(s.groups_after, [[s.mesh_after_up, s.mesh_after_off]]);
        assert!(c.passed);
    }

    #[test]
    fn a_snapshot_taken_around_the_raise_resumes_to_the_same_digests() {
        let b = far_valleys();
        let raise = tick_of(b.scenario.mast.unwrap().up_at_s);
        // Before it, at it, inside the 2 s refresh that follows it (a stagger of 20 ticks), and after. One straight run
        // snapshots at each and keeps every digest after the first, so the debug build steps to the raise once, not four
        // times; each snapshot then resumes for 40 ticks against the straight run's digests.
        let ats = [raise - 1, raise, raise + 7, raise + 25];
        let end = raise + 25 + 40;
        let mut straight = Sim::new(Arc::clone(&b), 1);
        let (mut snaps, mut digests) = (Vec::new(), std::collections::BTreeMap::new());
        while straight.tick() < end {
            straight.step();
            let t = straight.tick();
            if ats.contains(&t) {
                snaps.push((t, straight.snapshot()));
            }
            if t > ats[0] {
                digests.insert(t, straight.digest());
            }
        }
        assert_eq!(snaps.len(), ats.len());
        for (at, snap) in snaps {
            let mut resumed = Sim::new(Arc::clone(&b), 1);
            resumed.load_snapshot(&snap).unwrap();
            for _ in 0..40 {
                resumed.step();
                assert_eq!(
                    Some(&resumed.digest()),
                    digests.get(&resumed.tick()),
                    "resumed at {at}, tick {}",
                    resumed.tick()
                );
            }
        }
    }

    #[test]
    fn a_scenario_the_check_cannot_judge_is_refused() {
        let mut b = (*far_valleys()).clone();
        b.scenario.mast = None;
        assert!(
            check_mast(&Arc::new(b), 1)
                .unwrap_err()
                .0
                .contains("needs a mast")
        );
        let mut early = (*far_valleys()).clone();
        early.scenario.mast.as_mut().unwrap().up_at_s = 3.0;
        assert!(
            check_mast(&Arc::new(early), 1)
                .unwrap_err()
                .0
                .contains("raised after")
        );
        assert!(
            check_mast(&far_valleys(), 0)
                .unwrap_err()
                .0
                .contains("a seed")
        );
    }

    /// Far Valleys with the mast raised at 60 s, once the team has been silent for about half a minute, and the run
    /// lasting 40 s past it, so the second the team takes to be heard costs the gain little (0.986): the gate's shape in
    /// two arms of 1,000 ticks.
    fn far_valleys_raised_at_60() -> ScenarioBundle {
        let mut b = (*far_valleys()).clone();
        b.scenario.mast.as_mut().unwrap().up_at_s = 60.0;
        b.scenario.duration_s = 100.0;
        b
    }

    #[test]
    fn a_drone_the_station_never_heard_is_waited_for_and_counted_out() {
        // The early raise passes as the team is written.
        let written = far_valleys_raised_at_60();
        let c = check_mast(&Arc::new(written.clone()), 1).unwrap();
        assert!(c.passed, "{c:?}");
        // Drone 6 cut from every node until 8 s after the raise: the station has never heard it by the raise, nor at
        // the bound, so CONTACT has no row for it then and no display group holds it. Heard from then on, it leaves
        // the gain above the floor. A gate that read who it waits for, and who is still out, from CONTACT's silent rows
        // would wait only for the five it heard, count none out, and pass; through the station's contact rule it waits
        // for drone 6 too, and fails on those two counts alone.
        let mut cut = written;
        cut.scenario.link_cuts = vec![LinkCut {
            nodes: vec![6],
            from_s: 0.0,
            to_s: 68.0,
        }];
        cut.validate().unwrap();
        let c = check_mast(&Arc::new(cut), 1).unwrap();
        let s = &c.seeds[0];
        assert_eq!(s.out_before, 5, "the groups are CONTACT's: {s:?}");
        assert!(
            s.heard_after_s.is_some_and(|h| h > MAST_BOUND_S) && s.out_after == 1,
            "{s:?}"
        );
        assert!(s.mesh_after_off + MAST_MIN_GAIN <= s.mesh_after_up, "{s:?}");
        assert!(!c.passed);
    }

    #[test]
    fn a_drone_first_heard_exactly_at_the_bound_passes() {
        // Drone 1 heartbeats on ticks 9 mod 10. Cut until 64.5 s, its first heartbeat after the cut lands at 65.0 s, the
        // raise + MAST_BOUND_S exactly: heard on the bound's own tick, which is the tick `out_after` reads.
        let mut b = far_valleys_raised_at_60();
        b.scenario.link_cuts = vec![LinkCut {
            nodes: vec![1],
            from_s: 0.0,
            to_s: 64.5,
        }];
        b.validate().unwrap();
        let c = check_mast(&Arc::new(b), 1).unwrap();
        let s = &c.seeds[0];
        assert_eq!(
            (s.heard_after_s, s.out_after),
            (Some(MAST_BOUND_S), 0),
            "{s:?}"
        );
        assert!(c.passed, "{c:?}");
    }

    #[test]
    fn each_seed_runs_its_own_world() {
        // Raised at 20 s, before some seeds' team has fallen silent: the seeds differ before the raise (seed 1 has none
        // out, seed 4 four), so a check that ran one seed's world for all would read them alike.
        let mut b = (*far_valleys()).clone();
        b.scenario.mast.as_mut().unwrap().up_at_s = 20.0;
        b.scenario.duration_s = 30.0;
        let c = check_mast(&Arc::new(b), 4).unwrap();
        let seeds: Vec<u64> = c.seeds.iter().map(|s| s.seed).collect();
        assert_eq!(seeds, [1, 2, 3, 4]);
        assert_ne!(
            c.seeds[0].out_before, c.seeds[3].out_before,
            "{:?}",
            c.seeds
        );
    }

    #[test]
    fn the_refusals_stop_exactly_at_their_bounds() {
        // Far Valleys' station hears a drone for 5 s after its heartbeat, so the mast must rise after 10 s; and the run
        // must last 5 s past the raise.
        assert_eq!(far_valleys().scenario.radio.contact_s, 5.0);
        let with = |up_at_s: f64, duration_s: f64| {
            let mut b = (*far_valleys()).clone();
            b.scenario.mast.as_mut().unwrap().up_at_s = up_at_s;
            b.scenario.duration_s = duration_s;
            check_mast(&Arc::new(b), 1)
        };
        assert!(with(10.0, 15.1).unwrap_err().0.contains("raised after"));
        assert!(
            with(10.1, 15.0)
                .unwrap_err()
                .0
                .contains("needs the run to last 5 s past the raise")
        );
        // Taken, and its record names the bounds it was judged by, as check-custody's names its threshold.
        let c = serde_json::to_value(with(10.1, 15.1).unwrap()).unwrap();
        assert_eq!(
            (&c["bound_s"], &c["min_out"], &c["min_gain"]),
            (
                &serde_json::json!(5.0),
                &serde_json::json!(3),
                &serde_json::json!(0.9)
            )
        );
    }

    #[test]
    fn only_groups_of_two_or_more_count_as_out() {
        // CONTACT rows, `id, contact, activity, held_origin, held_seq, held_kind, group, climb`: drones 1, 2 and 4 silent
        // in group 1, drone 5 silent alone in group 5, drone 3 heard; none climbed.
        let row = |id: f32, silent: f32, group: f32| [id, silent, 0.0, -1.0, -1.0, 0.0, group, 0.0];
        let mut rows = vec![
            row(1.0, 1.0, 1.0),
            row(2.0, 1.0, 1.0),
            row(3.0, 0.0, 0.0),
            row(4.0, 1.0, 1.0),
            row(5.0, 1.0, 5.0),
        ];
        assert_eq!(grouped(&rows.concat()), (3, 1));
        // Drone 6 silent beside drone 5 makes group 5 a pair: five drones out in two groups.
        rows.push(row(6.0, 1.0, 5.0));
        assert_eq!(grouped(&rows.concat()), (5, 2));
    }

    #[test]
    fn a_seed_passes_only_inside_every_bound() {
        // Every figure at its bound, in the gate's numbers: 3 out in a group, heard within 5 s, a gain of 0.9.
        let at_bounds = || SeedMast {
            seed: 1,
            out_before: 3,
            groups_before: 1,
            heard_after_s: Some(5.0),
            out_after: 0,
            mesh_after_up: 0.9,
            mesh_after_off: 0.0,
            groups_after: vec![[0.9, 0.0]],
        };
        assert!(at_bounds().passes());
        let with = |change: fn(&mut SeedMast)| {
            let mut s = at_bounds();
            change(&mut s);
            s.passes()
        };
        assert!(!with(|s| s.out_before = 2));
        assert!(!with(|s| s.groups_before = 0));
        assert!(!with(|s| s.heard_after_s = Some(5.1)));
        assert!(!with(|s| s.heard_after_s = None));
        assert!(!with(|s| s.out_after = 1));
        assert!(!with(|s| s.mesh_after_up = 0.89));
        assert!(!with(|s| s.mesh_after_off = 0.01));
        // A gain of 0.95 passes and one of 0.85 fails, with the mast-off arm silent or not.
        assert!(with(|s| s.mesh_after_up = 0.95));
        assert!(!with(|s| s.mesh_after_up = 0.85));
        assert!(with(|s| (s.mesh_after_up, s.mesh_after_off) = (1.0, 0.05)));
        assert!(!with(|s| (s.mesh_after_up, s.mesh_after_off) = (1.0, 0.15)));
    }

    #[test]
    fn each_fleet_groups_share_counts_its_own_drones() {
        // The early raise with the team split into groups of 4 and 2, and the first group cut from every node for the
        // whole run: only the second group is ever heard, so its share is three times the fleet's, and the first's 0.
        let mut b = far_valleys_raised_at_60();
        let g = b.scenario.fleet.groups()[0].clone();
        b.scenario.fleet = Fleet::Groups(vec![
            FleetSpec {
                count: 4,
                ..g.clone()
            },
            FleetSpec { count: 2, ..g },
        ]);
        b.scenario.link_cuts = vec![LinkCut {
            nodes: vec![1, 2, 3, 4],
            from_s: 0.0,
            to_s: b.scenario.duration_s + 1.0,
        }];
        b.validate().unwrap();
        let c = check_mast(&Arc::new(b), 1).unwrap();
        let s = &c.seeds[0];
        assert_eq!(s.groups_after.len(), 2, "{s:?}");
        assert_eq!(s.groups_after[0], [0.0, 0.0], "{s:?}");
        let [up, off] = s.groups_after[1];
        assert!(
            up > 0.5 && (up - 3.0 * s.mesh_after_up).abs() <= 1e-12,
            "{s:?}"
        );
        assert_eq!((off, s.mesh_after_off), (0.0, 0.0), "{s:?}");
    }
}
