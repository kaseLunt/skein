//! `skein check-reconnect` (M2 spec §13's time to reconnect, D6, D13, as amended for Stranded). The members are the last
//! fleet group; a scenario with one group is all members. A member is reconnected by §7.2's rule, the station's own
//! reading: heard, with a `heard_station` within 10 s, so a deaf member does not count.
//! - **The anchor** is the first tick any member is reconnected (the launch's first heartbeats), or a scripted jammer's
//!   first switch-on if that is later. Nothing before it is counted.
//! - **A stretch** is a run of ticks after the anchor with no member reconnected. Under 5 s (`CUT_TICKS`) it is a blip.
//! - **The episode** is the first stretch of 5 s or more, from its first tick to the first tick a member is reconnected
//!   again, censored at the run's end. Every later stretch of 5 s or more is a **later cut**.
//!
//! The check passes when every seed has an episode, no seed has a later cut, at most 4 % of the seeds are censored (over
//! that the p90 is undefined, §13), and the median and the p90 are within their bounds. Reported beside it and not gated:
//! when all members are reconnected and all heard, the climbed drones credited with the reconnection (truth: helpers
//! whose removal cuts a reconnected member from the station in the true two-way graph), each climbed drone's true level
//! before and at the top of its climb, the order's landing, and what the runs exercised of the release and the relay
//! (`Exercised`). A runner (R10): it reads the simulation's public state each tick, and only it reads truth.

use crate::{CliError, per_seed, scheduled_sim};
use serde::Serialize;
use skein_engine::jamming::InputEntry;
use skein_engine::scenario::tick_of;
use skein_engine::{CLIMB_AFTER_TICKS, ScenarioBundle, Sim, TICK_HZ};
use skein_model::msg::NodeId;
use std::sync::Arc;

/// A stretch with no member reconnected is a cut from this many ticks (5 s); a shorter one is a blip.
pub const CUT_TICKS: u64 = 50;

/// The gate's bounds on the median and the p90, s. A first baseline has no bound on a statistic it could not take.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct ReconnectBounds {
    pub median_s: Option<f64>,
    pub p90_s: Option<f64>,
}

/// The order statistics of `n` runs of which `times` reconnected, a censored run sorting last: the median X(⌈n/2⌉) and
/// the p90 X(⌈0.9·n⌉), each `None` when its rank falls among the censored (§13), and the first baseline's bounds,
/// X(⌈0.6·n⌉) and X(⌈0.96·n⌉) rounded up to whole seconds.
pub fn statistics(times: &[f64], n: usize) -> (Option<f64>, Option<f64>, ReconnectBounds) {
    let rank = |k: usize| order_stat(times.to_vec(), k);
    let baseline = ReconnectBounds {
        median_s: rank((6 * n).div_ceil(10)).map(f64::ceil),
        p90_s: rank((24 * n).div_ceil(25)).map(f64::ceil),
    };
    (rank(n.div_ceil(2)), rank((9 * n).div_ceil(10)), baseline)
}

/// One run's stretches with no member reconnected, fed a tick at a time in tick order.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Stretches {
    first: Option<u64>,
    open: Option<u64>,
    /// The tick counting starts at: the first with a member reconnected, or the jammer's switch-on if later.
    pub anchor: Option<u64>,
    /// Stretches under `CUT_TICKS`, the run's last one included if it had not yet lasted that long.
    pub blips: u32,
    /// The episode's first tick, and the first tick a member is reconnected again (`None`: censored).
    pub episode: Option<(u64, Option<u64>)>,
    pub later_cuts: u32,
    /// The longest later cut, ticks.
    pub longest_later_cut: u64,
}

impl Stretches {
    /// Tick `t`: `any` is whether some member is reconnected; `not_before` the first scripted jammer's switch-on tick, 0
    /// with none.
    pub fn observe(&mut self, t: u64, any: bool, not_before: u64) {
        if self.first.is_none() {
            if !any {
                return;
            }
            self.first = Some(t);
            self.anchor = Some(t.max(not_before));
        }
        if self.anchor.is_none_or(|a| t < a) {
            return;
        }
        match (self.open, any) {
            (None, false) => self.open = Some(t),
            (Some(from), true) => {
                self.open = None;
                self.close(from, t, false);
            }
            _ => {}
        }
    }

    /// The run ended after tick `last`: a stretch still open is cut there.
    pub fn finish(&mut self, last: u64) {
        if let Some(from) = self.open.take() {
            self.close(from, last + 1, true);
        }
    }

    fn close(&mut self, from: u64, to: u64, at_end: bool) {
        let ticks = to - from;
        if ticks < CUT_TICKS {
            self.blips += 1;
        } else if self.episode.is_none() {
            self.episode = Some((from, (!at_end).then_some(to)));
        } else {
            self.later_cuts += 1;
            self.longest_later_cut = self.longest_later_cut.max(ticks);
        }
    }
}

#[derive(Debug, Serialize)]
pub struct ClimbLevel {
    pub drone: NodeId,
    pub climbed_s: f64,
    /// The drone's true level the tick before it climbed, and at the top of its climb (`None`: it never got there).
    pub before_dbm: f64,
    pub after_dbm: Option<f64>,
    /// When it first was the team's relay on this climb (§7.4: climbed, and named by the station's heartbeat).
    pub named_s: Option<f64>,
    /// When it started down on a release (§7.3); `None`: still up at the run's end.
    pub down_s: Option<f64>,
    /// Whether it had heard the station in the 10 s before it climbed: a climb under §7.4's other rule alone, the
    /// station's heartbeats naming none of its side (the one-way band).
    pub one_way: bool,
}

/// What a run exercised of the release (§7.3) and the relay (§7.4), beyond a climb and a hover. Reported so that a set of
/// seeds says which of those rules it never reached.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Exercised {
    pub climbs: usize,
    /// Climbs that ended: the drone started down on a release.
    pub descents: usize,
    /// Climbs by a drone that had heard the station in the 10 s before (`ClimbLevel::one_way`).
    pub one_way_climbs: usize,
    /// Drone-ticks a relay held a slot: the time its claim stood at a zero bid for a teammate's bid to take.
    pub relay_slot_ticks: u64,
    /// Times a climbed drone ceased to be the relay while still climbed: 10 s unnamed, or no teammate in hearing.
    pub relay_lapses: u32,
}

#[derive(Debug, Serialize)]
pub struct SeedReconnect {
    pub seed: u64,
    pub anchor_s: Option<f64>,
    pub blips: u32,
    pub episode_start_s: Option<f64>,
    /// The episode's length; `None` with no episode, or one censored at the run's end.
    pub reconnect_s: Option<f64>,
    pub later_cuts: u32,
    pub longest_later_cut_s: f64,
    /// From the episode's start to every member reconnected, and to every member heard.
    pub all_reconnected_s: Option<f64>,
    pub all_heard_s: Option<f64>,
    pub credited: Vec<NodeId>,
    pub climbs: Vec<ClimbLevel>,
    /// Drones that climbed in the run.
    pub climbed: usize,
    /// When the station made its first version, and from then to every member holding it.
    pub order_s: Option<f64>,
    pub order_landed_s: Option<f64>,
    /// Where the order fell inside the episode: from the episode's end to every member holding it (0 if they already did).
    pub order_after_heal_s: Option<f64>,
    /// The run's custody fraction, by the evaluator (`skein run`'s figure): what the operator kept of the vehicles.
    pub custody: f64,
    pub exercised: Exercised,
}

#[derive(Debug, Serialize)]
pub struct ReconnectCheck {
    pub scenario: String,
    pub arm: Option<String>,
    pub members: Vec<NodeId>,
    pub seeds: Vec<SeedReconnect>,
    pub no_episode: usize,
    pub censored: usize,
    pub later_cut_seeds: usize,
    pub blips: u32,
    pub median_s: Option<f64>,
    pub p90_s: Option<f64>,
    pub bounds: ReconnectBounds,
    pub baseline: bool,
    /// Seeds whose order fell inside the episode, and over them the median and the longest `order_after_heal_s`.
    pub orders_in_episode: usize,
    pub order_after_heal_median_s: Option<f64>,
    pub order_after_heal_max_s: Option<f64>,
    /// The mean of the seeds' custody fractions.
    pub custody_mean: f64,
    /// The seeds' `exercised`, summed.
    pub exercised: Exercised,
    pub passed: bool,
}

/// The station's reading of §7.2's "reconnected", the one rule its release trigger reads (`skein_engine::reconnected`).
fn reconnected(s: &Sim, id: NodeId) -> bool {
    s.station_fleet()
        .get(&id)
        .is_some_and(|e| skein_engine::reconnected(e, s.tick(), s.contact_ticks()))
}

/// The climbed drones whose removal disconnects `member` from the station in the true two-way graph. Truth.
fn credited(s: &Sim, member: NodeId) -> Vec<NodeId> {
    let Some(c) = s.radio() else {
        return Vec::new();
    };
    let l = c.links();
    let reach = |without: Option<NodeId>| {
        let mut seen = vec![false; l.nodes()];
        let (mut queue, mut head) = (vec![0usize], 0);
        seen[0] = true;
        while let Some(&u) = queue.get(head) {
            head += 1;
            for (v, reached) in seen.iter_mut().enumerate() {
                if !*reached && Some(v as NodeId) != without && l.linked(u, v) {
                    *reached = true;
                    queue.push(v);
                }
            }
        }
        seen[member as usize]
    };
    if !reach(None) {
        return Vec::new();
    }
    s.drones()
        .iter()
        .filter(|d| d.brain.climb().is_some() && !reach(Some(d.id)))
        .map(|d| d.id)
        .collect()
}

/// The members: the last fleet group's drones, every drone when there is one group.
pub fn members(b: &ScenarioBundle) -> Vec<NodeId> {
    let fleet = &b.scenario.fleet;
    let last = fleet.groups().last().map_or(0, |g| g.count);
    (fleet.count() - last + 1..=fleet.count()).collect()
}

fn seed_run(
    b: &Arc<ScenarioBundle>,
    inputs: &[InputEntry],
    seed: u64,
) -> Result<SeedReconnect, CliError> {
    let sc = &b.scenario;
    let members = members(b);
    let on = sc
        .jammers
        .first()
        .and_then(|j| j.on.first())
        .map_or(0, |w| tick_of(w[0]));
    // Whole ticks over the tick rate: 249 ticks print as 24.9 s.
    let secs = |ticks: u64| ticks as f64 / f64::from(TICK_HZ);
    let mut sim = scheduled_sim(Arc::clone(b), seed, inputs)?;
    let mut st = Stretches::default();
    let n = sc.fleet.count() as usize + 1;
    let (mut was_climbed, mut last_ni) = (vec![false; n], vec![sc.radio.noise_floor_dbm; n]);
    let mut was_relay = vec![false; n];
    let (mut relay_slot_ticks, mut relay_lapses) = (0u64, 0u32);
    let mut climbs: Vec<ClimbLevel> = Vec::new();
    let (mut credit, mut all_reconnected, mut all_heard) = (Vec::new(), None, None);
    // The station's first version: (version, the tick it was made, the tick every member held it).
    let mut order: Option<(u32, u64, Option<u64>)> = None;
    for _ in 0..b.duration_ticks() {
        sim.step();
        let t = sim.tick();
        for d in sim.drones() {
            let (i, up) = (d.id as usize, d.brain.climb().is_some());
            let brain = d.brain.custody();
            let relay = brain.is_some_and(|b| b.relay(t));
            if up && !was_climbed[i] {
                let heard = brain.and_then(|b| b.heard_station());
                climbs.push(ClimbLevel {
                    drone: d.id,
                    climbed_s: secs(t),
                    before_dbm: last_ni[i],
                    after_dbm: None,
                    named_s: None,
                    down_s: None,
                    one_way: heard.is_some_and(|h| t.saturating_sub(h) < CLIMB_AFTER_TICKS),
                });
            }
            if !up
                && was_climbed[i]
                && let Some(c) = climbs.iter_mut().rev().find(|c| c.drone == d.id)
            {
                c.down_s = Some(secs(t));
            }
            relay_slot_ticks += u64::from(relay && brain.is_some_and(|b| b.slot().is_some()));
            relay_lapses += u32::from(up && was_relay[i] && !relay);
            was_relay[i] = relay;
            let agl = d.kin.pos.u - b.terrain.height_at(d.kin.pos.horiz());
            if up && let Some(c) = climbs.iter_mut().rev().find(|c| c.drone == d.id) {
                if c.after_dbm.is_none() && agl >= sc.drone.max_agl - 5.0 {
                    c.after_dbm = Some(sim.noise_dbm(d.id));
                }
                if c.named_s.is_none() && relay {
                    c.named_s = Some(secs(t));
                }
            }
            was_climbed[i] = up;
            last_ni[i] = sim.noise_dbm(d.id);
        }
        if order.is_none() && sim.station_intent().version >= 1 {
            order = Some((sim.station_intent().version, t, None));
        }
        if let Some((v, _, landed @ None)) = &mut order
            && members
                .iter()
                .all(|&m| sim.drone(m).is_some_and(|d| d.brain.intent().version >= *v))
        {
            *landed = Some(t);
        }
        let any = members.iter().any(|&m| reconnected(&sim, m));
        let before = st.episode;
        st.observe(t, any, on);
        if let (None, Some((_, Some(_)))) = (before, st.episode) {
            // The tick the episode ends: who, in truth, carries the reconnected members' links.
            credit = members
                .iter()
                .filter(|&&m| reconnected(&sim, m))
                .flat_map(|&m| credited(&sim, m))
                .collect();
            credit.sort_unstable();
            credit.dedup();
        }
        if let Some((from, Some(_))) = st.episode {
            if all_reconnected.is_none() && members.iter().all(|&m| reconnected(&sim, m)) {
                all_reconnected = Some(secs(t - from));
            }
            if all_heard.is_none()
                && sim
                    .station_contact()
                    .filter(|c| members.contains(&c.id))
                    .all(|c| c.heard)
            {
                all_heard = Some(secs(t - from));
            }
        }
    }
    st.finish(sim.tick());
    let mut climbed: Vec<NodeId> = climbs.iter().map(|c| c.drone).collect();
    climbed.sort_unstable();
    climbed.dedup();
    let order_after_heal_s = match (order, st.episode) {
        (Some((_, made, Some(landed))), Some((from, Some(to)))) if from <= made && made < to => {
            Some(secs(landed.saturating_sub(to)))
        }
        _ => None,
    };
    let exercised = Exercised {
        climbs: climbs.len(),
        descents: climbs.iter().filter(|c| c.down_s.is_some()).count(),
        one_way_climbs: climbs.iter().filter(|c| c.one_way).count(),
        relay_slot_ticks,
        relay_lapses,
    };
    Ok(SeedReconnect {
        seed,
        anchor_s: st.anchor.map(secs),
        blips: st.blips,
        episode_start_s: st.episode.map(|(from, _)| secs(from)),
        reconnect_s: st
            .episode
            .and_then(|(from, to)| to.map(|to| secs(to - from))),
        later_cuts: st.later_cuts,
        longest_later_cut_s: secs(st.longest_later_cut),
        all_reconnected_s: all_reconnected,
        all_heard_s: all_heard,
        credited: credit,
        climbs,
        climbed: climbed.len(),
        order_s: order.map(|(_, made, _)| secs(made)),
        order_landed_s: order.and_then(|(_, made, landed)| landed.map(|l| secs(l - made))),
        order_after_heal_s,
        custody: sim.evaluation().custody_fraction,
        exercised,
    })
}

/// The order statistic X(k) of `xs` (1-based): `None` when fewer than `k` samples are finite, a missing one sorting last.
fn order_stat(mut xs: Vec<f64>, k: usize) -> Option<f64> {
    xs.sort_by(f64::total_cmp);
    k.checked_sub(1).and_then(|i| xs.get(i).copied())
}

/// Whether the gate passes over `n` seeds (§13, as amended): every seed has an episode, none has a later cut, at most
/// 4 % of them are censored, and both statistics are within their bounds.
pub fn verdict(
    n: usize,
    no_episode: usize,
    censored: usize,
    later_cut_seeds: usize,
    stats: (Option<f64>, Option<f64>),
    bounds: ReconnectBounds,
) -> bool {
    no_episode == 0
        && later_cut_seeds == 0
        && censored * 25 <= n
        && matches!((stats.0, bounds.median_s), (Some(m), Some(b)) if m <= b)
        && matches!((stats.1, bounds.p90_s), (Some(p), Some(b)) if p <= b)
}

/// `skein check-reconnect` over seeds `1..=seeds`. Without `bounds` the run is the first baseline: its bounds are its own
/// X(⌈0.6·n⌉) and X(⌈0.96·n⌉), rounded up to whole seconds.
pub fn check_reconnect(
    b: &Arc<ScenarioBundle>,
    inputs: &[InputEntry],
    seeds: u64,
    bounds: Option<ReconnectBounds>,
) -> Result<ReconnectCheck, CliError> {
    let sc = &b.scenario;
    if sc.channel.is_ideal() {
        return Err(CliError(format!(
            "{}: check-reconnect needs the radio channel: on the ideal one no drone is ever cut off",
            sc.name
        )));
    }
    let list: Vec<u64> = (1..=seeds).collect();
    let seeds: Vec<SeedReconnect> = per_seed(&list, |s| seed_run(b, inputs, s))
        .into_iter()
        .collect::<Result<_, _>>()?;
    let n = seeds.len();
    let times: Vec<f64> = seeds.iter().filter_map(|s| s.reconnect_s).collect();
    let no_episode = seeds.iter().filter(|s| s.episode_start_s.is_none()).count();
    let censored = n - no_episode - times.len();
    let (median_s, p90_s, own) = statistics(&times, n);
    let baseline = bounds.is_none();
    let bounds = bounds.unwrap_or(own);
    let later_cut_seeds = seeds.iter().filter(|s| s.later_cuts > 0).count();
    let after: Vec<f64> = seeds.iter().filter_map(|s| s.order_after_heal_s).collect();
    Ok(ReconnectCheck {
        scenario: sc.name.clone(),
        arm: None,
        members: members(b),
        no_episode,
        censored,
        later_cut_seeds,
        blips: seeds.iter().map(|s| s.blips).sum(),
        median_s,
        p90_s,
        bounds,
        baseline,
        orders_in_episode: after.len(),
        order_after_heal_median_s: order_stat(after.clone(), after.len().div_ceil(2)),
        order_after_heal_max_s: order_stat(after.clone(), after.len()),
        custody_mean: seeds.iter().map(|s| s.custody).sum::<f64>() / n.max(1) as f64,
        exercised: seeds.iter().fold(Exercised::default(), |a, s| Exercised {
            climbs: a.climbs + s.exercised.climbs,
            descents: a.descents + s.exercised.descents,
            one_way_climbs: a.one_way_climbs + s.exercised.one_way_climbs,
            relay_slot_ticks: a.relay_slot_ticks + s.exercised.relay_slot_ticks,
            relay_lapses: a.relay_lapses + s.exercised.relay_lapses,
        }),
        passed: verdict(
            n,
            no_episode,
            censored,
            later_cut_seeds,
            (median_s, p90_s),
            bounds,
        ),
        seeds,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Feed `series` from tick 1: each entry is how many ticks follow with some member reconnected (`true`) or none.
    fn stretches(series: &[(bool, u64)], not_before: u64) -> Stretches {
        let (mut st, mut t) = (Stretches::default(), 0);
        for &(any, ticks) in series {
            for _ in 0..ticks {
                t += 1;
                st.observe(t, any, not_before);
            }
        }
        st.finish(t);
        st
    }

    #[test]
    fn the_episode_is_the_first_stretch_of_5_s_or_more_and_a_shorter_one_is_a_blip() {
        // Heard from tick 6. 4.9 s with no member is a blip; 5.0 s is the episode, from its first tick to the first tick a
        // member is reconnected again.
        let st = stretches(
            &[
                (false, 5),
                (true, 100),
                (false, 49),
                (true, 10),
                (false, 50),
                (true, 10),
            ],
            0,
        );
        assert_eq!((st.anchor, st.blips), (Some(6), 1));
        assert_eq!(st.episode, Some((165, Some(215))));
        assert_eq!((st.later_cuts, st.longest_later_cut), (0, 0));
    }

    #[test]
    fn nothing_counts_before_the_anchor_the_first_reconnection_or_a_later_switch_on() {
        // 30 s with no member before the first heartbeat lands is the launch, not an episode.
        let st = stretches(&[(false, 300), (true, 50)], 0);
        assert_eq!((st.anchor, st.episode, st.blips), (Some(301), None, 0));
        // A jammer on at tick 500: the 10 s with no member from tick 101 is before it and not counted; a stretch that
        // begins before the switch-on and runs past it counts from the switch-on.
        let st = stretches(
            &[
                (true, 100),
                (false, 100),
                (true, 250),
                (false, 100),
                (true, 10),
            ],
            500,
        );
        assert_eq!(st.anchor, Some(500));
        assert_eq!((st.episode, st.blips), (Some((500, Some(551))), 0));
    }

    #[test]
    fn a_stretch_of_5_s_or_more_after_the_episode_is_a_later_cut_and_a_shorter_one_a_blip() {
        let st = stretches(
            &[
                (true, 10),
                (false, 60),
                (true, 10),
                (false, 49),
                (true, 10),
                (false, 50),
                (true, 5),
                (false, 70),
                (true, 5),
            ],
            0,
        );
        assert_eq!(st.episode, Some((11, Some(71))));
        assert_eq!((st.blips, st.later_cuts, st.longest_later_cut), (1, 2, 70));
    }

    #[test]
    fn a_stretch_open_at_the_runs_end_is_censored_if_it_has_lasted_5_s() {
        let st = stretches(&[(true, 10), (false, 50)], 0);
        assert_eq!(
            st.episode,
            Some((11, None)),
            "5.0 s and no return: censored"
        );
        let st = stretches(&[(true, 10), (false, 49)], 0);
        assert_eq!(
            (st.episode, st.blips),
            (None, 1),
            "4.9 s when the run ends: a blip"
        );
        let st = stretches(&[(true, 10), (false, 60), (true, 10), (false, 50)], 0);
        assert_eq!(
            (st.later_cuts, st.longest_later_cut),
            (1, 50),
            "a later cut the run's end cuts short"
        );
    }

    #[test]
    fn the_gate_needs_an_episode_in_every_seed_no_later_cut_and_few_enough_censored() {
        let b = ReconnectBounds {
            median_s: Some(20.0),
            p90_s: Some(40.0),
        };
        let ok = (Some(20.0), Some(40.0));
        assert!(
            verdict(100, 0, 4, 0, ok, b),
            "4 of 100 censored, both statistics at their bounds"
        );
        assert!(!verdict(100, 0, 5, 0, ok, b), "5 of 100 censored: no p90");
        assert!(!verdict(100, 1, 0, 0, ok, b), "a seed without an episode");
        assert!(!verdict(100, 0, 0, 1, ok, b), "a seed with a later cut");
        assert!(
            !verdict(100, 0, 0, 0, (Some(20.1), Some(40.0)), b),
            "the median over its bound"
        );
        assert!(
            !verdict(100, 0, 0, 0, (Some(20.0), Some(40.1)), b),
            "the p90 over its bound"
        );
        assert!(!verdict(100, 0, 0, 0, (Some(20.0), None), b), "no p90");
        // The census scales with the seeds: 4 % of 25 is one.
        assert!(verdict(25, 0, 1, 0, ok, b) && !verdict(25, 0, 2, 0, ok, b));
        // A statistic with no bound to meet fails, as a missing statistic does.
        let no_p90 = ReconnectBounds { p90_s: None, ..b };
        assert!(!verdict(100, 0, 0, 0, ok, no_p90));
    }

    /// A censored run sorts last, so the statistics are ranks among all `n` runs, not among those that reconnected.
    #[test]
    fn the_statistics_rank_the_censored_runs_last_and_the_baselines_bounds_are_x60_and_x96() {
        // 100 runs: 96 reconnect after 1.5, 2.5, ... 96.5 s and 4 never do.
        let times: Vec<f64> = (1..=96).rev().map(|i| f64::from(i) + 0.5).collect();
        let (median, p90, bounds) = statistics(&times, 100);
        assert_eq!(
            (median, p90),
            (Some(50.5), Some(90.5)),
            "X(50) and X(90) of 100"
        );
        assert_eq!(
            bounds,
            ReconnectBounds {
                median_s: Some(61.0),
                p90_s: Some(97.0)
            },
            "X(60) and X(96), rounded up"
        );
        // 95 reconnect: X(96) is a censored run, and the baseline has no bound on the p90.
        let (median, p90, bounds) = statistics(&times[1..], 100);
        assert_eq!((median, p90), (Some(50.5), Some(90.5)));
        assert_eq!((bounds.median_s, bounds.p90_s), (Some(61.0), None));
        // 89 reconnect: no p90. 49: no median either.
        assert_eq!(statistics(&times[7..], 100).1, None);
        assert_eq!(statistics(&times[47..], 100).0, None);
        assert_eq!(
            statistics(&[], 3),
            (
                None,
                None,
                ReconnectBounds {
                    median_s: None,
                    p90_s: None
                }
            )
        );
    }

    #[test]
    fn an_order_statistic_is_missing_when_too_few_samples_are_finite() {
        assert_eq!(order_stat(vec![3.0, 1.0, 2.0], 2), Some(2.0));
        assert_eq!(order_stat(vec![3.0, 1.0], 3), None, "the third of two");
        assert_eq!(order_stat(vec![], 0), None);
    }
}
