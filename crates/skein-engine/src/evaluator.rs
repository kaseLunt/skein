//! The evaluator (spec §6.8): measures the operator picture against truth after every tick. It
//! lives in the engine, which alone sees truth, and nothing in the simulation reads it back.
//!
//! Custody: a track holds a vehicle when the vehicle's true position is inside the track's own 3σ
//! gate (spec §6.8) and the track passes `CUSTODY_RULE` (an owner decision, see its comment). The
//! other candidate rules' custody fractions are reported beside the selected one. Both
//! associations below are one-to-one, the most pairs and then the least total d², and settle ties
//! by spec §6.8's rule: in vehicle id order, each vehicle paired if it can be, with the lowest
//! track identity it can (`assign_by_rule`; the full association meets it directly).
//!
//! NEES and position error (owner ruling OD39) use the *full association* (`full_pairs`): the
//! same one-to-one rule as custody's (the most pairs, then the least total d²), with no age or
//! gate condition, over the pairs of a track whose 2 × 2 position covariance is positive definite
//! and the true vehicle nearest its estimate (horizontal distance, ties to the lower id).
//! - Sampling only held vehicles, as M1 did, kept only the samples whose truth lay inside the
//!   track's 3σ gate. That truncated the overconfident tail and biased NEES low; the full
//!   association keeps the tail.
//! - The nearest-vehicle condition is free of the covariance, so it conditions nothing on
//!   consistency. Without it, the most pairs first forces a complete matching, and the least total
//!   d² passes a duplicate track's displacement along a chain of neighboring vehicles: on Valley
//!   Watch (M0), seed 1, that paired fresh tracks with vehicles up to 10 km away.
//! - A NEES sample is skipped, and counted per class (`NeesSummary::skipped`), when its covariance
//!   is not positive definite or ε or ε_pos is not finite.
//! - Position error is reported over all pairs, and split by the track's measurement age: fresh
//!   within `FRESH_TICKS` (5 s), stale after.
//!
//! The maneuvering NEES class is reported, not gated (spec §13). On Straight Road its pooled
//! position mean is above its upper bound: the constant-velocity filter lags the vehicle after
//! each reversal, the failure at turns that spec §13 records as the IMM upgrade case
//! (`tests/straight_road.rs` prints both classes).
//!
//! Contact and age (M2 spec §13): after every tick it also samples whether the station hears each
//! drone (`mesh_contact`), how old the station's picture is (`picture_age`, Age of Information) and
//! the custody held per 10 s (`custody_by_10s`). All are integer counts in the state, so they
//! survive a snapshot.

use serde::{Deserialize, Serialize};
use skein_autonomy::Track;
use skein_autonomy::track::assign::assign;
use skein_model::geom::Vec2;
use skein_model::linalg;
use skein_model::msg::{NodeId, TrackId};
use skein_model::stats::mean_bounds_95;
use std::collections::BTreeMap;

/// A vehicle is held when a track contains its true position within Mahalanobis distance 3
/// ("inside its 3σ gate"), the track passes the custody rule, and the vehicle–track assignment
/// pairs them.
pub const CUSTODY_GATE: f64 = 9.0;

/// Which operator tracks can hold a vehicle, beyond the 3σ gate.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum CustodyRule {
    /// Spec §6.8 literally: the 3σ gate alone. An old track's gate grows with its covariance, so
    /// it can hold a vehicle hundreds of metres away.
    ThreeSigma,
    /// The 3σ gate, and a contributing measurement at most `max_age_s` old.
    MaxAge { max_age_s: f64 },
    /// The 3σ gate, and a position standard deviation (largest axis) of at most `max_sigma_m`.
    MaxSigma { max_sigma_m: f64 },
}

impl CustodyRule {
    /// Whether `t` may hold a vehicle at `now` under this rule (the 3σ gate is tested separately).
    pub fn admits(&self, t: &Track, now: u64, dt: f64) -> bool {
        match *self {
            Self::ThreeSigma => true,
            Self::MaxAge { max_age_s } => now.saturating_sub(t.meas_tick) as f64 * dt <= max_age_s,
            Self::MaxSigma { max_sigma_m } => {
                let [[a, b], [_, c]] = t.est.pos_cov();
                let half = 0.5 * (a - c);
                let largest = 0.5 * (a + c) + (half * half + b * b).sqrt();
                largest <= max_sigma_m * max_sigma_m
            }
        }
    }
}

/// Owner decision (M1b plan review, 2026-09-25): the custody rule behind every custody figure,
/// breaks, identity changes and swaps. The M1 Valley Watch threshold is set from the baseline
/// measured under this rule. NEES and position error use the full association instead (OD39).
pub const CUSTODY_RULE: CustodyRule = CustodyRule::MaxAge { max_age_s: 5.0 };

/// A full-association pair is *fresh* while its track's newest contributing measurement is at
/// most this many ticks old, `now − meas_tick ≤ FRESH_TICKS`, and *stale* after (spec §6.8, owner
/// ruling OD39): 5 s, the age `CUSTODY_RULE` admits.
pub const FRESH_TICKS: u64 = 50;
const _: () = assert!(matches!(
    CUSTODY_RULE,
    CustodyRule::MaxAge { max_age_s } if FRESH_TICKS as f64 * crate::DT == max_age_s
));

/// The full association's ceiling on d². Every d² is capped here, so each is a number that
/// orders: a NaN, which an overflow can give, compares false with everything and would keep the
/// first track a vehicle meets; capped, it is a d² larger than any real one. No real d² comes
/// near it.
const D2_CAP: f64 = 1.0e150;

/// Every candidate rule; `Evaluation::custody_by_rule` reports each one's custody fraction.
pub const CUSTODY_RULES: [CustodyRule; 5] = [
    CustodyRule::ThreeSigma,
    CustodyRule::MaxAge { max_age_s: 5.0 },
    CustodyRule::MaxAge { max_age_s: 10.0 },
    CustodyRule::MaxSigma { max_sigma_m: 25.0 },
    CustodyRule::MaxSigma { max_sigma_m: 50.0 },
];
/// NEES is sampled this far apart (5 s), long enough for the samples to be treated as
/// independent when the chi-square bounds are computed, once per pair of the full association
/// (see the module comment).
pub const NEES_PERIOD_TICKS: u64 = 50;
/// A vehicle is steady (straight road, constant speed) once its velocity has changed by at most
/// `STEADY_DV` per tick for `STEADY_TICKS` ticks (10 s).
pub const STEADY_TICKS: u64 = 100;
pub const STEADY_DV: f64 = 0.05;
/// A vehicle is crowded while another vehicle is within this distance, m: where global nearest
/// neighbour is expected to swap identities (spec §6.10).
pub const CROWDED_M: f64 = 100.0;
/// Upper edges of the age (s) and position-error (m) histogram bins; a last bin holds the rest.
pub const AGE_EDGES_S: [f64; 6] = [1.0, 2.0, 5.0, 10.0, 20.0, 30.0];
pub const ERROR_EDGES_M: [f64; 6] = [5.0, 10.0, 20.0, 50.0, 100.0, 200.0];
/// Ages at or above this many ticks (60 s) share `AgeCounts`' last bin: a percentile that falls
/// there is not reported, the samples there are counted (`AgeSummary::past_cap`), and the mean and
/// the maximum stay exact.
pub const AOI_CAP_TICKS: u64 = 600;
/// Custody over time is binned by this many ticks (10 s; M2 spec §13): bin `b` covers ticks
/// `100·b + 1 ..= 100·(b + 1)`, and the last bin the ticks run so far.
pub const SERIES_BIN_TICKS: u64 = 100;

/// Churn windows (the churn investigation, `docs/perf/m2a/custody-churn-investigation.md`), over
/// `gap`, the ticks since the same track's previous transfer:
/// - a flip reverses that transfer within 30 s, inclusive: `gap <= FLIP_TICKS`;
/// - a rapid transfer follows it within 60 s, exclusive: `gap < RAPID_TICKS`;
/// - a sub-second one follows it within 1 s, exclusive, and not in the same tick:
///   `0 < gap < SUB_SECOND_TICKS`. A same-tick one has `gap == 0`.
pub const FLIP_TICKS: u64 = 300;
pub const RAPID_TICKS: u64 = 600;
pub const SUB_SECOND_TICKS: u64 = 10;

/// How long `Churn` remembers a track's last transfer: the widest window any count reads. An older
/// transfer can count toward nothing, so forgetting it changes no count, and the memory holds only
/// the tracks transferred in the last minute, whatever the run's length.
const MEMORY_TICKS: u64 = RAPID_TICKS;
const _: () = assert!(FLIP_TICKS < MEMORY_TICKS && SUB_SECOND_TICKS <= MEMORY_TICKS);

/// Custody transfers, counted per operator track: the track a win's custody link names, as the
/// timeline's custody events name it, not the winner's own slot identity, which diverges across
/// nodes. When the winner's track links to no operator track, the event names, and the count is
/// keyed by, the winner's slot identity instead (`Sim::display_events`). That was measured at 1 of
/// 3,921 transfers on Valley Watch, seeds 1–20. Each track's history follows the operator picture's
/// renames (`rename`), which are applied before the transfers of the same tick.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Churn {
    /// Per track transferred within `MEMORY_TICKS`: its last transfer's tick, from and to, and how
    /// many alternating transfers end there.
    last: BTreeMap<TrackId, (u64, NodeId, NodeId, u32)>,
    transfers: u64,
    rapid: u64,
    sub_second: u64,
    same_tick: u64,
    flips: u64,
    chains: u64,
}

impl Churn {
    /// Account one transfer of `track` from `from` to `to` at `tick`, which never decreases. It first
    /// forgets every track last transferred `MEMORY_TICKS` or more before `tick`.
    pub fn transfer(&mut self, tick: u64, track: TrackId, from: NodeId, to: NodeId) {
        self.last
            .retain(|_, &mut (at, ..)| tick - at < MEMORY_TICKS);
        self.transfers += 1;
        let mut run = 1;
        if let Some(&(at, a, b, prev)) = self.last.get(&track) {
            let gap = tick - at;
            self.same_tick += u64::from(gap == 0);
            self.sub_second += u64::from(gap > 0 && gap < SUB_SECOND_TICKS);
            self.rapid += u64::from(gap < RAPID_TICKS);
            if gap <= FLIP_TICKS && a == to && b == from {
                (self.flips, run) = (self.flips + 1, prev + 1);
                self.chains += u64::from(run == 3);
            }
        }
        self.last.insert(track, (tick, from, to, run));
    }

    /// Follow the operator picture's rename of `old` to `new`: `old`'s record moves to `new`, so a
    /// track's history survives a change of identity. When `new` has a record too (a merge), the
    /// more recent one stays, and at equal ticks the one the lower identity held. Renames are
    /// applied in the order the picture made them, so a chain (T1 → T2, T2 → T3 in one step) ends
    /// at its last identity.
    pub fn rename(&mut self, old: TrackId, new: TrackId) {
        let Some(moved) = self.last.remove(&old) else {
            return;
        };
        let stays = self
            .last
            .get(&new)
            .is_some_and(|kept| kept.0 > moved.0 || (kept.0 == moved.0 && new < old));
        if !stays {
            self.last.insert(new, moved);
        }
    }

    /// The counts, with transfers per held vehicle-minute over `held_ticks` vehicle-ticks.
    pub fn summary(&self, held_ticks: u64, dt: f64) -> ChurnSummary {
        let minutes = held_ticks as f64 * dt / 60.0;
        ChurnSummary {
            transfers: self.transfers,
            per_held_vehicle_minute: (minutes > 0.0).then(|| self.transfers as f64 / minutes),
            rapid: self.rapid,
            sub_second: self.sub_second,
            same_tick: self.same_tick,
            flips: self.flips,
            chains: self.chains,
        }
    }
}

/// Custody churn as `skein run` reports it. It counts:
/// - flips, a → b → a within 30 s;
/// - chains of three or more alternating transfers;
/// - transfers within 1 s (a cascade), and in the same tick (a double win, counted twice in
///   `transfers`);
/// - `rapid`, within 60 s.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ChurnSummary {
    pub transfers: u64,
    pub per_held_vehicle_minute: Option<f64>,
    pub rapid: u64,
    pub sub_second: u64,
    pub same_tick: u64,
    pub flips: u64,
    pub chains: u64,
}

/// One vehicle's true ground position and velocity, and whether it is inside a mission area.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VehicleTruth {
    pub pos: Vec2,
    pub vel: Vec2,
    pub in_area: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct VehicleRecord {
    /// First tick inside a mission area (spec §6.8: time to first detection counts from it).
    pub first_in_area_tick: Option<u64>,
    pub first_detection_tick: Option<u64>,
    pub first_held_tick: Option<u64>,
    pub held_ticks: u64,
    /// Custody losses: held on one tick, not on the next.
    pub breaks: u64,
    /// Times the vehicle came to be held by a different identity than the one that held it last.
    pub id_changes: u64,
    /// Identity changes to an identity that last held a different vehicle.
    pub swaps: u64,
    /// Ticks with another vehicle within `CROWDED_M`, and the swaps that happened on them.
    pub crowded_ticks: u64,
    pub crowded_swaps: u64,
    holder: Option<TrackId>,
    last_holder: Option<TrackId>,
    prev_vel: Option<Vec2>,
    steady_since: u64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct NeesAccumulator {
    pub samples: u64,
    /// Sum of the 4-dof NEES over `[e, n, ve, vn]`.
    pub sum: f64,
    /// Sum of the 2-dof NEES over position alone.
    pub sum_position: f64,
    /// Samples skipped: the covariance is not positive definite, or ε or ε_pos is not finite.
    pub skipped: u64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Histogram {
    pub samples: u64,
    pub sum: f64,
    pub max: f64,
    pub counts: [u64; 7],
}

impl VehicleRecord {
    /// The operator track holding the vehicle on the latest tick, under the evaluator's rule.
    pub fn holder(&self) -> Option<TrackId> {
        self.holder
    }
}

impl Histogram {
    fn add(&mut self, edges: &[f64; 6], value: f64) {
        self.samples += 1;
        self.sum += value;
        if value > self.max {
            self.max = value;
        }
        let bin = edges.iter().position(|e| value < *e).unwrap_or(edges.len());
        self.counts[bin] += 1;
    }

    /// The samples of both: the counts, samples and sums add, and the maximum is the larger.
    fn merged(&self, other: &Self) -> Self {
        let mut counts = self.counts;
        for (c, o) in counts.iter_mut().zip(other.counts) {
            *c += o;
        }
        Self {
            samples: self.samples + other.samples,
            sum: self.sum + other.sum,
            max: self.max.max(other.max),
            counts,
        }
    }
}

/// Ages in whole ticks. `counts[a]` holds the samples `a` ticks old, and the last bin every age of
/// at least `AOI_CAP_TICKS`; `samples`, `sum` and `max` stay exact whatever the cap. Integer counts
/// only, so the summary is the same however the samples were split across a snapshot.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AgeCounts {
    counts: Vec<u64>,
    samples: u64,
    sum: u64,
    max: u64,
}

impl AgeCounts {
    /// Account one sample `ticks` old.
    pub fn add(&mut self, ticks: u64) {
        if self.counts.is_empty() {
            self.counts = vec![0; AOI_CAP_TICKS as usize + 1];
        }
        self.counts[ticks.min(AOI_CAP_TICKS) as usize] += 1;
        (self.samples, self.sum, self.max) =
            (self.samples + 1, self.sum + ticks, self.max.max(ticks));
    }

    /// The samples in seconds at `dt` s per tick. The 95th percentile is the nearest rank: the
    /// smallest age with at least ⌈0.95·n⌉ of the n samples at or below it. Seconds are ticks
    /// divided by the tick rate, `1/dt` (exactly 10 at `DT`), in one division each, so a whole number
    /// of ticks reads as its decimal (6 ticks, 0.6 s).
    pub fn summary(&self, dt: f64) -> AgeSummary {
        let (n, per_s) = (self.samples, 1.0 / dt);
        let (need, mut seen) = ((n * 95).div_ceil(100), 0);
        let p95 = self.counts.iter().position(|&c| {
            seen += c;
            seen >= need
        });
        AgeSummary {
            samples: n,
            past_cap: self
                .counts
                .get(AOI_CAP_TICKS as usize)
                .copied()
                .unwrap_or(0),
            mean_s: (n > 0).then(|| self.sum as f64 / (n as f64 * per_s)),
            p95_s: p95
                .filter(|&a| n > 0 && (a as u64) < AOI_CAP_TICKS)
                .map(|a| a as f64 / per_s),
            max_s: (n > 0).then_some(self.max as f64 / per_s),
        }
    }
}

/// Age of Information (Kaul, Yates & Gruteser 2012) over one kind of report: at each sample, the
/// time since the newest report the station holds was generated, s.
/// - `mean_s` and `max_s` are exact, past the cap too.
/// - `p95_s` is the nearest-rank 95th percentile. **`None` with samples present means it is at least
///   `AOI_CAP_TICKS` (60 s)**: more than ⌊0.05·`samples`⌋ of the samples are past the cap.
/// - `past_cap` counts the samples at or past the cap (≥ 60 s), out of `samples`: how much of the
///   picture is a minute old or more, which the percentile then cannot place.
///
/// With no samples, `mean_s`, `p95_s` and `max_s` are `None`.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct AgeSummary {
    pub samples: u64,
    pub past_cap: u64,
    pub mean_s: Option<f64>,
    pub p95_s: Option<f64>,
    pub max_s: Option<f64>,
}

/// How old the station's picture is, sampled after every tick (M2 spec §13):
/// - `track`: per operator track, the time since its newest contributing measurement
///   (`now − meas_tick`), one sample per track per tick. A track the station drops after
///   `tracking.station_drop_s` (30 s) without a measurement stops being sampled, so the age is cut
///   off there, and **losing a track lowers the mean**: read it beside custody. It samples exactly
///   the track-ticks of M1's `Evaluation::track_age_s`; this summary is the canonical track age from
///   M2 on, with the exact mean and a percentile, and `track_age_s` keeps M1's histogram of the same
///   samples.
/// - `heartbeat`: per drone, the time since the newest heartbeat the station has received from it
///   was sent (`now − reported_tick`), or since the run began while none has arrived, one sample
///   per drone per tick.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct PictureAge {
    pub track: AgeSummary,
    pub heartbeat: AgeSummary,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Evaluator {
    ticks: u64,
    rule: CustodyRule,
    vehicles: Vec<VehicleRecord>,
    /// Held ticks per vehicle under each of `CUSTODY_RULES`.
    held_by_rule: Vec<Vec<u64>>,
    /// The vehicle each identity in the operator picture last held.
    last_vehicle: BTreeMap<TrackId, u32>,
    nees_steady: NeesAccumulator,
    nees_maneuver: NeesAccumulator,
    /// Position error over the full association's fresh pairs and its stale ones (`FRESH_TICKS`).
    error_fresh: Histogram,
    error_stale: Histogram,
    age: Histogram,
    churn: Churn,
    /// Drone-ticks the station heard each drone by its contact rule, out of `drone_ticks`.
    heard_ticks: u64,
    drone_ticks: u64,
    /// Ages of the operator tracks' newest measurements and of the drones' newest heartbeats, in
    /// ticks, one sample per track or drone per tick (`PictureAge`).
    track_aoi: AgeCounts,
    heartbeat_aoi: AgeCounts,
    /// Vehicle-ticks held under the custody rule per `SERIES_BIN_TICKS` from tick 1.
    held_by_bin: Vec<u64>,
    /// Vehicle-samples watched by the team per `SERIES_BIN_TICKS` from tick 1 (`watch`), a sample every
    /// `WATCH_PERIOD_TICKS`.
    watched_by_bin: Vec<u64>,
    /// Per `SERIES_BIN_TICKS` from tick 1 (`orders`): the drone-ticks of custody drones, and those of them spent with
    /// no live order of the station's.
    order_ticks_by_bin: Vec<[u64; 2]>,
}

/// The team's watch is sampled once a second, where custody is counted every tick. A sample runs the custody
/// association once for each drone, fifty times the picture's one, and a vehicle's watch changes over seconds, not
/// ticks, so one sample a second reads the same share. At that rate its cost does not show in the browser's tick
/// (`docs/perf/why-decentralized/wasm-tick.json`, measured before and after in one session).
pub const WATCH_PERIOD_TICKS: u64 = 10;

/// What the team watches, by the custody rule read from the drones' own tracks in place of the operator's picture
/// (design note `2026-11-22-why-decentralized`, addendum): a vehicle is watched while some drone's own confirmed track
/// holds it, inside the same 3σ gate and with a measurement as fresh as the rule asks, in that drone's own custody
/// association. It is what the team is doing whether or not the station hears it. Not part of `Evaluation`: a runner
/// asks for it (`skein run --team-watch true`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TeamWatch {
    /// Seconds between samples.
    pub sample_period_s: f64,
    /// The share of vehicle-samples watched over the run.
    pub watched_fraction: f64,
    /// The same per 10 s, bin for bin with `Evaluation::custody_by_10s`.
    pub watched_by_10s: Vec<f64>,
    /// The share of drone-ticks a custody drone spent with no live order of the station's: every one of them where the
    /// drones allocate among themselves, and in the arms with a controller the time a drone was on its own.
    pub without_order_fraction: f64,
    /// The same per 10 s.
    pub without_order_by_10s: Vec<f64>,
}

/// The one-to-one set over the allowed pairs that spec §6.8 picks (`cost` is `None` for the
/// others): the most pairs, then the least total cost, and among the sets that tie, the least in
/// the spec's order. Two sets are compared vehicle by vehicle in increasing id: at the first
/// vehicle they treat differently, the one that pairs it comes first, and if both pair it, the one
/// whose track has the lower identity. The tracks are indexed in identity order, as the operator
/// picture keeps them, so the lower identity is the lower index.
///
/// `assign` alone does not follow that order on a tie (its index order depends on the path its
/// augmentations take, and it transposes a matrix with more rows than columns), so the order is
/// imposed here, without changing `assign`, which decision code uses.
/// - The allowed pairs fall into connected components that share no vehicle or track, and each
///   is settled on its own.
/// - Within a component, the vehicles are fixed in id order. Each takes the first of its options
///   (its free tracks in index order, then none) whose best completion, the rest of the
///   component solved by `assign`, reaches the best score of all its options. That is the least
///   optimal set in the spec's order.
/// - A score is the number of pairs and the total cost, summed in ascending order of cost, so
///   two sets with the same costs, as on vehicles at one position, total exactly the same.
///
/// Costs must keep `assign`'s contract: allowed costs sum to far less than its stand-in for a
/// forbidden pair. Gated d² (at most `CUSTODY_GATE` each) do.
fn assign_by_rule(
    vehicles: usize,
    tracks: usize,
    cost: impl Fn(usize, usize) -> Option<f64>,
) -> Vec<Option<usize>> {
    let c: Vec<Vec<Option<f64>>> = (0..vehicles)
        .map(|v| {
            (0..tracks)
                .map(|k| cost(v, k).filter(|x| x.is_finite() && *x >= 0.0))
                .collect()
        })
        .collect();
    let mut out = vec![None; vehicles];
    let (mut seen_v, mut seen_k) = (vec![false; vehicles], vec![false; tracks]);
    for start in 0..vehicles {
        if seen_v[start] {
            continue;
        }
        // The component of `start`, by breadth-first search over the allowed pairs.
        seen_v[start] = true;
        let (mut vs, mut ks) = (vec![start], Vec::new());
        let (mut i, mut j) = (0, 0);
        while i < vs.len() || j < ks.len() {
            if i < vs.len() {
                let v = vs[i];
                i += 1;
                for k in 0..tracks {
                    if c[v][k].is_some() && !seen_k[k] {
                        seen_k[k] = true;
                        ks.push(k);
                    }
                }
            } else {
                let k = ks[j];
                j += 1;
                for v in 0..vehicles {
                    if c[v][k].is_some() && !seen_v[v] {
                        seen_v[v] = true;
                        vs.push(v);
                    }
                }
            }
        }
        vs.sort_unstable();
        ks.sort_unstable();
        settle_component(&c, &vs, ks, &mut out);
    }
    out
}

/// One component of `assign_by_rule`: fixes its vehicles `vs` (in increasing id) to tracks among
/// `free` (in increasing index), writing each pick to `out`.
fn settle_component(
    c: &[Vec<Option<f64>>],
    vs: &[usize],
    mut free: Vec<usize>,
    out: &mut [Option<usize>],
) {
    let mut fixed: Vec<f64> = Vec::new();
    for (i, &v) in vs.iter().enumerate() {
        let rest = &vs[i + 1..];
        let options = free
            .iter()
            .filter(|&&k| c[v][k].is_some())
            .map(|&k| Some(k))
            .chain(std::iter::once(None));
        let mut best: Option<((usize, f64), Option<usize>)> = None;
        for option in options {
            let left: Vec<usize> = free
                .iter()
                .copied()
                .filter(|&k| Some(k) != option)
                .collect();
            let mut costs = fixed.clone();
            costs.extend(option.and_then(|k| c[v][k]));
            let completion = assign(rest.len(), left.len(), |a, b| c[rest[a]][left[b]]);
            costs.extend(
                completion
                    .iter()
                    .enumerate()
                    .filter_map(|(a, b)| b.and_then(|b| c[rest[a]][left[b]])),
            );
            costs.sort_by(f64::total_cmp);
            let score = (costs.len(), costs.iter().sum::<f64>());
            if best
                .as_ref()
                .is_none_or(|&((n, total), _)| score.0 > n || (score.0 == n && score.1 < total))
            {
                best = Some((score, option));
            }
        }
        if let Some((_, Some(k))) = best {
            fixed.extend(c[v][k]);
            free.retain(|&f| f != k);
            out[v] = Some(k);
        }
    }
}

impl Default for CustodyRule {
    fn default() -> Self {
        CUSTODY_RULE
    }
}

impl Evaluator {
    pub fn new(vehicles: usize) -> Self {
        Self::with_rule(vehicles, CUSTODY_RULE)
    }

    pub fn with_rule(vehicles: usize, rule: CustodyRule) -> Self {
        Self {
            rule,
            vehicles: vec![VehicleRecord::default(); vehicles],
            held_by_rule: vec![vec![0; vehicles]; CUSTODY_RULES.len()],
            ..Self::default()
        }
    }

    /// The vehicle–track pairs under `rule`, the custody association (spec §6.8): for each vehicle,
    /// the index of its holding track.
    fn pairs(
        rule: CustodyRule,
        tick: u64,
        dt: f64,
        truth: &[VehicleTruth],
        picture: &[Track],
    ) -> Vec<Option<usize>> {
        Self::pairs_among(rule, tick, dt, truth, picture, |_| true)
    }

    /// `pairs` over the tracks of `picture` that `counts` accepts; the others hold nothing and keep their index.
    fn pairs_among(
        rule: CustodyRule,
        tick: u64,
        dt: f64,
        truth: &[VehicleTruth],
        picture: &[Track],
        counts: impl Fn(&Track) -> bool,
    ) -> Vec<Option<usize>> {
        assign_by_rule(truth.len(), picture.len(), |v, t| {
            let track = &picture[t];
            if !counts(track) || !rule.admits(track, tick, dt) {
                return None;
            }
            let d = [
                truth[v].pos.e - track.est.x[0],
                truth[v].pos.n - track.est.x[1],
            ];
            linalg::mahalanobis2(&d, &track.est.pos_cov()).filter(|&d2| d2 <= CUSTODY_GATE)
        })
    }

    /// The full association (spec §6.8, owner ruling OD39): for each vehicle, the index of its
    /// paired track. A pair is allowed when the track's 2 × 2 position covariance is positive
    /// definite and the vehicle is the true vehicle nearest the track's estimated position
    /// (`nearest_vehicle`), with no age or gate condition. Over the allowed pairs it is one-to-one:
    /// the most pairs, then the least total d².
    ///
    /// Each track is allowed with one vehicle only, so the vehicles share no track: the most pairs
    /// give every vehicle with an allowed track one of them, and the least total d² gives each its
    /// own least d², ties to the lower track index: the spec's tie rule, since the vehicles'
    /// choices are independent and each takes its lowest identity. That is computed directly, not
    /// through
    /// `assign`: the disallowed pairs there would be `None`, and its stand-in cost for a forbidden
    /// pair (1e6) is below many real d² (6 km off a 5 m track is 1.44e6), so a forbidden pair could
    /// win a track and be dropped, leaving its allowed vehicle unpaired.
    fn full_pairs(truth: &[VehicleTruth], picture: &[Track]) -> Vec<Option<usize>> {
        let mut best: Vec<Option<(f64, usize)>> = vec![None; truth.len()];
        for (k, t) in picture.iter().enumerate() {
            let Some(v) = Self::nearest_vehicle(truth, t.est.pos()) else {
                continue;
            };
            let d = [truth[v].pos.e - t.est.x[0], truth[v].pos.n - t.est.x[1]];
            // `None` exactly when the covariance has no Cholesky factor: not positive definite.
            let Some(d2) = linalg::mahalanobis2(&d, &t.est.pos_cov()) else {
                continue;
            };
            let d2 = d2.min(D2_CAP);
            if best[v].is_none_or(|(least, _)| d2 < least) {
                best[v] = Some((d2, k));
            }
        }
        best.into_iter().map(|b| b.map(|(_, k)| k)).collect()
    }

    /// The true vehicle nearest `pos` by horizontal distance, ties to the lower vehicle id (as
    /// duplicate custody attributes an estimate, M2 spec §13); `None` with no vehicles.
    fn nearest_vehicle(truth: &[VehicleTruth], pos: Vec2) -> Option<usize> {
        let mut nearest: Option<(f64, usize)> = None;
        for (v, t) in truth.iter().enumerate() {
            let r2 = (t.pos - pos).dot(t.pos - pos);
            if nearest.is_none_or(|(least, _)| r2 < least) {
                nearest = Some((r2, v));
            }
        }
        nearest.map(|(_, v)| v)
    }

    pub fn vehicles(&self) -> &[VehicleRecord] {
        &self.vehicles
    }

    /// Account a custody transfer: every `EventKind::Custody` with a displaced holder that the engine's display events
    /// derive, whether or not the station heard the winner. The operator's log leaves out the wins of drones the station
    /// does not hear, after this count has seen them (U10, H-1).
    pub fn transfer(&mut self, tick: u64, track: TrackId, from: NodeId, to: NodeId) {
        self.churn.transfer(tick, track, from, to);
    }

    /// Follow an operator-picture rename (`EventKind::TrackRenamed`, which the operator's log
    /// shows whole) in the churn count, before that tick's transfers.
    pub fn rename(&mut self, old: TrackId, new: TrackId) {
        self.churn.rename(old, new);
    }

    /// How many tracks the churn count remembers a recent transfer of.
    #[cfg(test)]
    pub(crate) fn churn_memory(&self) -> usize {
        self.churn.last.len()
    }

    /// Account one tick. `picture` is the operator picture in identity order, as the ground
    /// station keeps it (the tie rule reads identity order as index order); `detected[v]` tells
    /// whether some drone detected vehicle `v` this tick.
    pub fn update(
        &mut self,
        tick: u64,
        dt: f64,
        truth: &[VehicleTruth],
        picture: &[Track],
        detected: &[bool],
    ) {
        debug_assert!(
            picture.windows(2).all(|w| w[0].id < w[1].id),
            "the operator picture is in identity order"
        );
        self.ticks += 1;
        // The custody association under every candidate rule, keeping the selected rule's.
        let mut selected = None;
        for (k, rule) in CUSTODY_RULES.iter().enumerate() {
            let pairs = Self::pairs(*rule, tick, dt, truth, picture);
            for (v, pick) in pairs.iter().enumerate() {
                if pick.is_some() {
                    self.held_by_rule[k][v] += 1;
                }
            }
            if *rule == self.rule && selected.is_none() {
                selected = Some(pairs);
            }
        }
        let pairs = selected.unwrap_or_else(|| Self::pairs(self.rule, tick, dt, truth, picture));
        let bin = (tick.saturating_sub(1) / SERIES_BIN_TICKS) as usize;
        if self.held_by_bin.len() <= bin {
            self.held_by_bin.resize(bin + 1, 0);
        }
        self.held_by_bin[bin] += pairs.iter().filter(|p| p.is_some()).count() as u64;
        for (v, rec) in self.vehicles.iter_mut().enumerate() {
            let now = truth[v];
            if now.in_area && rec.first_in_area_tick.is_none() {
                rec.first_in_area_tick = Some(tick);
            }
            let crowded = truth
                .iter()
                .enumerate()
                .any(|(u, other)| u != v && (other.pos - now.pos).norm() < CROWDED_M);
            if crowded {
                rec.crowded_ticks += 1;
            }
            if rec
                .prev_vel
                .is_none_or(|p| (now.vel - p).norm() > STEADY_DV)
            {
                rec.steady_since = tick;
            }
            rec.prev_vel = Some(now.vel);
            if detected[v] && rec.first_detection_tick.is_none() {
                rec.first_detection_tick = Some(tick);
            }
            let Some(t) = pairs[v].map(|k| &picture[k]) else {
                if rec.holder.take().is_some() {
                    rec.breaks += 1;
                }
                continue;
            };
            rec.held_ticks += 1;
            rec.first_held_tick.get_or_insert(tick);
            if rec.last_holder.is_some_and(|last| last != t.id) {
                rec.id_changes += 1;
                if self.last_vehicle.get(&t.id).is_some_and(|&u| u != v as u32) {
                    rec.swaps += 1;
                    if crowded {
                        rec.crowded_swaps += 1;
                    }
                }
            }
            rec.holder = Some(t.id);
            rec.last_holder = Some(t.id);
            self.last_vehicle.insert(t.id, v as u32);
        }
        // Position error and NEES over the full association, after every vehicle's steadiness
        // is brought up to this tick above.
        let nees_tick = tick.is_multiple_of(NEES_PERIOD_TICKS);
        for (v, pick) in Self::full_pairs(truth, picture).into_iter().enumerate() {
            let Some(t) = pick.map(|k| &picture[k]) else {
                continue;
            };
            let now = truth[v];
            let error = if tick.saturating_sub(t.meas_tick) <= FRESH_TICKS {
                &mut self.error_fresh
            } else {
                &mut self.error_stale
            };
            error.add(&ERROR_EDGES_M, (t.est.pos() - now.pos).norm());
            if !nees_tick {
                continue;
            }
            let e = [
                t.est.x[0] - now.pos.e,
                t.est.x[1] - now.pos.n,
                t.est.x[2] - now.vel.e,
                t.est.x[3] - now.vel.n,
            ];
            let acc = if tick - self.vehicles[v].steady_since >= STEADY_TICKS {
                &mut self.nees_steady
            } else {
                &mut self.nees_maneuver
            };
            match (
                linalg::mahalanobis2(&e, &t.est.p),
                linalg::mahalanobis2(&[e[0], e[1]], &t.est.pos_cov()),
            ) {
                (Some(full), Some(pos)) if full.is_finite() && pos.is_finite() => {
                    acc.samples += 1;
                    acc.sum += full;
                    acc.sum_position += pos;
                }
                _ => acc.skipped += 1,
            }
        }
        for t in picture {
            self.age
                .add(&AGE_EDGES_S, tick.saturating_sub(t.meas_tick) as f64 * dt);
            self.track_aoi.add(tick.saturating_sub(t.meas_tick));
        }
        self.last_vehicle
            .retain(|id, _| picture.binary_search_by(|t| t.id.cmp(id)).is_ok());
    }

    /// Account one tick of what the team watches (`TeamWatch`), sampled on every `WATCH_PERIOD_TICKS`th tick. `drones`
    /// gives each drone's own tracks in identity order, as its tracker keeps them. A drone's confirmed tracks are its
    /// picture: the custody association runs on each drone's alone, under the evaluator's rule, and a vehicle is watched
    /// if any drone's association holds it.
    pub fn watch<'a>(
        &mut self,
        tick: u64,
        dt: f64,
        truth: &[VehicleTruth],
        drones: impl Iterator<Item = &'a [Track]>,
    ) {
        if !tick.is_multiple_of(WATCH_PERIOD_TICKS) {
            return;
        }
        let mut watched = vec![false; truth.len()];
        for tracks in drones {
            if watched.iter().all(|w| *w) {
                break;
            }
            let pairs = Self::pairs_among(self.rule, tick, dt, truth, tracks, Track::is_confirmed);
            for (w, pick) in watched.iter_mut().zip(pairs) {
                *w |= pick.is_some();
            }
        }
        let bin = (tick.saturating_sub(1) / SERIES_BIN_TICKS) as usize;
        if self.watched_by_bin.len() <= bin {
            self.watched_by_bin.resize(bin + 1, 0);
        }
        self.watched_by_bin[bin] += watched.iter().filter(|w| **w).count() as u64;
    }

    /// Account one tick of the fleet's orders: of its `drones` that run the custody brain, `without` have no live order
    /// of the station's on this tick.
    pub fn orders(&mut self, tick: u64, without: u64, drones: u64) {
        let bin = (tick.saturating_sub(1) / SERIES_BIN_TICKS) as usize;
        if self.order_ticks_by_bin.len() <= bin {
            self.order_ticks_by_bin.resize(bin + 1, [0; 2]);
        }
        self.order_ticks_by_bin[bin][0] += drones;
        self.order_ticks_by_bin[bin][1] += without;
    }

    /// What the team watched (`watch`): over the run, and per `SERIES_BIN_TICKS` as the custody series is.
    pub fn team_watch(&self, dt: f64) -> TeamWatch {
        let v = self.vehicles.len() as u64;
        // The samples taken through tick `t`: one on each multiple of the period.
        let through = |t: u64| t.min(self.ticks) / WATCH_PERIOD_TICKS;
        let share = |watched: u64, samples: u64| {
            if samples == 0 || v == 0 {
                0.0
            } else {
                watched as f64 / (v * samples) as f64
            }
        };
        let without = |[drones, without]: [u64; 2]| {
            if drones == 0 {
                0.0
            } else {
                without as f64 / drones as f64
            }
        };
        TeamWatch {
            sample_period_s: WATCH_PERIOD_TICKS as f64 * dt,
            watched_fraction: share(self.watched_by_bin.iter().sum(), through(self.ticks)),
            watched_by_10s: (0..self.held_by_bin.len() as u64)
                .map(|b| {
                    let watched = self.watched_by_bin.get(b as usize).copied().unwrap_or(0);
                    let samples =
                        through((b + 1) * SERIES_BIN_TICKS) - through(b * SERIES_BIN_TICKS);
                    share(watched, samples)
                })
                .collect(),
            without_order_fraction: without(
                self.order_ticks_by_bin
                    .iter()
                    .fold([0; 2], |sum, b| [sum[0] + b[0], sum[1] + b[1]]),
            ),
            without_order_by_10s: (0..self.held_by_bin.len())
                .map(|b| without(self.order_ticks_by_bin.get(b).copied().unwrap_or([0; 2])))
                .collect(),
        }
    }

    /// Account one tick of the station's contact (M2 spec §13). `heartbeat_ages[i]` is the age in
    /// ticks of the newest heartbeat the station holds from drone i + 1, counted from when it was
    /// sent (the tick itself if none has arrived); `heard` is how many drones it hears by its
    /// contact rule (§7.2).
    pub fn contact(&mut self, heartbeat_ages: &[u64], heard: u64) {
        heartbeat_ages
            .iter()
            .for_each(|&a| self.heartbeat_aoi.add(a));
        self.drone_ticks += heartbeat_ages.len() as u64;
        self.heard_ticks += heard;
    }

    /// The share of vehicles held in each `SERIES_BIN_TICKS` bin: its held vehicle-ticks over the
    /// vehicles times the ticks it has run so far (a full 100 but for the last).
    fn custody_series(&self) -> Vec<f64> {
        let v = self.vehicles.len() as f64;
        self.held_by_bin
            .iter()
            .enumerate()
            .map(|(b, &held)| {
                let ticks = self
                    .ticks
                    .saturating_sub(b as u64 * SERIES_BIN_TICKS)
                    .min(SERIES_BIN_TICKS);
                if ticks == 0 || v == 0.0 {
                    0.0
                } else {
                    held as f64 / (v * ticks as f64)
                }
            })
            .collect()
    }

    /// The results as reported by `skein run` (spec §6.8).
    pub fn summary(&self, dt: f64) -> Evaluation {
        let ticks = self.ticks.max(1) as f64;
        let vehicles: Vec<VehicleSummary> = self
            .vehicles
            .iter()
            .enumerate()
            .map(|(v, r)| VehicleSummary {
                vehicle: v as u32,
                custody_fraction: r.held_ticks as f64 / ticks,
                first_in_area_s: r.first_in_area_tick.map(|k| k as f64 * dt),
                time_to_first_detection_s: r
                    .first_in_area_tick
                    .zip(r.first_detection_tick)
                    .map(|(entry, seen)| seen.saturating_sub(entry) as f64 * dt),
                first_detection_s: r.first_detection_tick.map(|k| k as f64 * dt),
                first_held_s: r.first_held_tick.map(|k| k as f64 * dt),
                breaks: r.breaks,
                id_changes: r.id_changes,
                swaps: r.swaps,
                crowded_fraction: r.crowded_ticks as f64 / ticks,
                crowded_swaps: r.crowded_swaps,
            })
            .collect();
        let n = vehicles.len().max(1) as f64;
        let entered: Vec<&VehicleSummary> = vehicles
            .iter()
            .filter(|v| v.first_in_area_s.is_some())
            .collect();
        let found: Vec<f64> = entered
            .iter()
            .filter_map(|v| v.time_to_first_detection_s)
            .collect();
        Evaluation {
            ticks: self.ticks,
            custody_rule: self.rule,
            custody_fraction: vehicles.iter().map(|v| v.custody_fraction).sum::<f64>() / n,
            custody_by_rule: CUSTODY_RULES
                .iter()
                .zip(&self.held_by_rule)
                .map(|(rule, held)| RuleCustody {
                    rule: *rule,
                    custody_fraction: held.iter().map(|&h| h as f64 / ticks).sum::<f64>() / n,
                })
                .collect(),
            time_to_first_detection: DetectionSummary {
                entered: entered.len() as u64,
                detected: found.len() as u64,
                mean_s: (!found.is_empty()).then(|| found.iter().sum::<f64>() / found.len() as f64),
                max_s: found.iter().copied().reduce(f64::max),
            },
            breaks: vehicles.iter().map(|v| v.breaks).sum(),
            id_changes: vehicles.iter().map(|v| v.id_changes).sum(),
            swaps: vehicles.iter().map(|v| v.swaps).sum(),
            crowded_swaps: vehicles.iter().map(|v| v.crowded_swaps).sum(),
            nees_steady: NeesSummary::of(&self.nees_steady),
            nees_maneuvering: NeesSummary::of(&self.nees_maneuver),
            position_error_m: ErrorSummary::of(
                &self.error_fresh.merged(&self.error_stale),
                &ERROR_EDGES_M,
            ),
            position_error_fresh_m: ErrorSummary::of(&self.error_fresh, &ERROR_EDGES_M),
            position_error_stale_m: ErrorSummary::of(&self.error_stale, &ERROR_EDGES_M),
            track_age_s: HistogramSummary::of(&self.age, &AGE_EDGES_S),
            churn: self
                .churn
                .summary(self.vehicles.iter().map(|v| v.held_ticks).sum(), dt),
            mesh_contact: (self.drone_ticks > 0)
                .then(|| self.heard_ticks as f64 / self.drone_ticks as f64),
            picture_age: PictureAge {
                track: self.track_aoi.summary(dt),
                heartbeat: self.heartbeat_aoi.summary(dt),
            },
            custody_by_10s: self.custody_series(),
            vehicles,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct VehicleSummary {
    pub vehicle: u32,
    pub custody_fraction: f64,
    /// When the vehicle first entered a mission area, and how long it then took to detect it.
    pub first_in_area_s: Option<f64>,
    pub time_to_first_detection_s: Option<f64>,
    pub first_detection_s: Option<f64>,
    pub first_held_s: Option<f64>,
    pub breaks: u64,
    pub id_changes: u64,
    pub swaps: u64,
    /// Fraction of ticks with another vehicle within `CROWDED_M`, and the swaps made then.
    pub crowded_fraction: f64,
    pub crowded_swaps: u64,
}

/// Mean NEES with two-sided 95 % chi-square bounds for the number of samples.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NeesSummary {
    pub samples: u64,
    /// 4-dof NEES over `[e, n, ve, vn]`; consistent when inside `bounds`.
    pub mean: Option<f64>,
    pub bounds: Option<(f64, f64)>,
    /// 2-dof NEES over position alone.
    pub mean_position: Option<f64>,
    pub bounds_position: Option<(f64, f64)>,
    /// Samples skipped, outside `samples`: the covariance is not positive definite, or ε or ε_pos
    /// is not finite.
    pub skipped: u64,
}

impl NeesSummary {
    fn of(a: &NeesAccumulator) -> Self {
        let n = a.samples;
        let mean = |sum: f64| (n > 0).then(|| sum / n as f64);
        let bounds = |dof: f64| (n > 0).then(|| mean_bounds_95(dof, n));
        Self {
            samples: n,
            mean: mean(a.sum),
            bounds: bounds(4.0),
            mean_position: mean(a.sum_position),
            bounds_position: bounds(2.0),
            skipped: a.skipped,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HistogramSummary {
    pub samples: u64,
    /// The mean and the maximum; `None` with no samples.
    pub mean: Option<f64>,
    pub max: Option<f64>,
    /// Upper bin edges; `counts` has one more entry for values at or above the last edge.
    pub edges: Vec<f64>,
    pub counts: Vec<u64>,
}

impl HistogramSummary {
    fn of(h: &Histogram, edges: &[f64; 6]) -> Self {
        Self {
            samples: h.samples,
            mean: (h.samples > 0).then(|| h.sum / h.samples as f64),
            max: (h.samples > 0).then_some(h.max),
            edges: edges.to_vec(),
            counts: h.counts.to_vec(),
        }
    }
}

/// A position-error summary (spec §6.8): `HistogramSummary`'s figures and a 95th percentile.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ErrorSummary {
    pub samples: u64,
    pub mean: Option<f64>,
    /// The nearest rank over the bins (owner ruling OD39): the upper edge of the first bin at
    /// which the bins' running count reaches ⌈0.95·n⌉ of the n samples. `None` with no samples,
    /// or when that bin is the last, which has no upper edge (at least 200 m).
    pub p95: Option<f64>,
    /// `None` with no samples, as `mean` is.
    pub max: Option<f64>,
    /// Upper bin edges; `counts` has one more entry for values at or above the last edge.
    pub edges: Vec<f64>,
    pub counts: Vec<u64>,
}

impl ErrorSummary {
    fn of(h: &Histogram, edges: &[f64; 6]) -> Self {
        let n = h.samples;
        let (need, mut seen) = ((n * 95).div_ceil(100), 0);
        let rank = h.counts.iter().position(|&c| {
            seen += c;
            seen >= need
        });
        Self {
            samples: n,
            mean: (n > 0).then(|| h.sum / n as f64),
            p95: rank
                .filter(|_| n > 0)
                .and_then(|bin| edges.get(bin).copied()),
            max: (n > 0).then_some(h.max),
            edges: edges.to_vec(),
            counts: h.counts.to_vec(),
        }
    }
}

/// One custody rule's custody fraction.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RuleCustody {
    pub rule: CustodyRule,
    pub custody_fraction: f64,
}

/// Time to first detection from first entry into a mission area (spec §6.8), over the vehicles
/// that entered one.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DetectionSummary {
    pub entered: u64,
    pub detected: u64,
    pub mean_s: Option<f64>,
    pub max_s: Option<f64>,
}

/// What `skein run` reports about tracking quality.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Evaluation {
    pub ticks: u64,
    /// The custody rule behind `custody_fraction` and every per-vehicle figure.
    pub custody_rule: CustodyRule,
    /// Mean over vehicles of the fraction of ticks each vehicle was held.
    pub custody_fraction: f64,
    /// The custody fraction under every candidate rule.
    pub custody_by_rule: Vec<RuleCustody>,
    pub time_to_first_detection: DetectionSummary,
    pub breaks: u64,
    pub id_changes: u64,
    pub swaps: u64,
    /// Swaps made while another vehicle was within `CROWDED_M` of the swapped vehicle.
    pub crowded_swaps: u64,
    /// NEES of the full association's pairs against their tracks, every 5 s (spec §6.8): while
    /// the vehicle was steady (straight, constant speed) and while it maneuvered.
    pub nees_steady: NeesSummary,
    pub nees_maneuvering: NeesSummary,
    /// Position error of the full association's pairs, m, on every tick (spec §6.8).
    pub position_error_m: ErrorSummary,
    /// The same over the fresh pairs (the track measured within `FRESH_TICKS`, 5 s) and over the
    /// stale ones; the two add up to `position_error_m`.
    pub position_error_fresh_m: ErrorSummary,
    pub position_error_stale_m: ErrorSummary,
    /// Age of every operator track since its last contributing measurement, s: M1's histogram. The
    /// same samples' canonical summary is `picture_age.track`.
    pub track_age_s: HistogramSummary,
    pub churn: ChurnSummary,
    /// Drone-seconds the station heard (M2 spec §7.2: the drone's newest heartbeat at most
    /// `radio.contact_s` old) over drone-seconds, sampled after every tick; `None` before a tick.
    /// A drone the station has never heard counts as not heard, so an ideal run reads just under 1:
    /// Valley Watch, seed 1, reads 0.99954 for the first second, before each drone's first heartbeat
    /// lands (`docs/metrics/valley-watch.json`).
    pub mesh_contact: Option<f64>,
    /// Age of Information of the operator tracks and of the drones' heartbeats, s.
    pub picture_age: PictureAge,
    /// The share of vehicles in custody per 10 s (`SERIES_BIN_TICKS`), from tick 1; the last bin
    /// covers the ticks run so far.
    pub custody_by_10s: Vec<f64>,
    pub vehicles: Vec<VehicleSummary>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;
    use skein_autonomy::track::kf::Estimate;

    const DT: f64 = 0.1;

    fn id(origin: u32, seq: u32) -> TrackId {
        TrackId { origin, seq }
    }

    /// An operator track at `pos` with 5 m position and 1 m/s velocity standard deviations.
    fn track(id: TrackId, pos: Vec2, vel: Vec2, meas_tick: u64) -> Track {
        Track::confirmed(
            id,
            Estimate {
                x: [pos.e, pos.n, vel.e, vel.n],
                p: linalg::diag([25.0, 25.0, 1.0, 1.0]),
            },
            meas_tick,
        )
    }

    fn truth(e: f64, ve: f64) -> VehicleTruth {
        VehicleTruth {
            pos: Vec2::new(e, 0.0),
            vel: Vec2::new(ve, 0.0),
            in_area: true,
        }
    }

    /// The team's watch on one sampled tick, from each drone's own tracks.
    fn watched_at(tick: u64, v: &[VehicleTruth], drones: &[Vec<Track>]) -> f64 {
        let mut ev = Evaluator::new(v.len());
        for k in 1..=tick {
            ev.update(k, DT, v, &[], &vec![false; v.len()]);
        }
        ev.watch(tick, DT, v, drones.iter().map(Vec::as_slice));
        // One sample, on a tick that is sampled: the vehicles it counted, over the vehicles.
        assert_eq!(tick % WATCH_PERIOD_TICKS, 0);
        ev.watched_by_bin.iter().sum::<u64>() as f64 / v.len() as f64
    }

    #[test]
    fn the_team_watches_a_vehicle_some_drones_own_track_holds_by_the_custody_rule() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let at =
            |seq, e: f64, meas_tick| track(id(1, seq), Vec2::new(e, 0.0), Vec2::ZERO, meas_tick);
        // One drone holds vehicle 0 (3 m off, σ = 5 m, measured now). Vehicle 1: one drone's track of it was last measured
        // 5.1 s ago, another's is 30 m off (d² = 36, outside the gate). Half the vehicles are watched.
        let drones = vec![
            vec![at(0, 3.0, 100)],
            vec![at(1, 1003.0, 49)],
            vec![at(2, 1030.0, 100)],
            vec![],
        ];
        assert_eq!(watched_at(100, &v, &drones), 0.5);
        // Measured 5.0 s ago, the second drone's track holds vehicle 1: both are watched, by different drones.
        let mut both = drones.clone();
        both[1] = vec![at(1, 1003.0, 50)];
        assert_eq!(watched_at(100, &v, &both), 1.0);
        // The operator's picture is not read: it was empty throughout, and custody is nil.
        let mut ev = Evaluator::new(2);
        for k in 1..=100 {
            ev.update(k, DT, &v, &[], &[false; 2]);
            ev.watch(k, DT, &v, both.iter().map(Vec::as_slice));
        }
        assert_eq!(ev.summary(DT).custody_fraction, 0.0);
        // Both tracks are fresh on each of the ten samples.
        assert_eq!(ev.team_watch(DT).watched_by_10s, vec![1.0]);
        // No drone, or none with a track: nothing is watched.
        assert_eq!(watched_at(100, &v, &[]), 0.0);
        assert_eq!(watched_at(100, &v, &[vec![], vec![]]), 0.0);
    }

    #[test]
    fn a_tentative_track_watches_nothing() {
        // A drone's picture is its confirmed tracks: one detection is not yet a track anyone would report or hold.
        let v = [truth(0.0, 0.0)];
        let mut tentative = track(id(1, 0), Vec2::new(3.0, 0.0), Vec2::ZERO, 100);
        tentative.status = skein_autonomy::TrackStatus::Tentative;
        assert_eq!(watched_at(100, &v, &[vec![tentative.clone()]]), 0.0);
        // It holds nothing, and keeps nothing from the confirmed track after it in the drone's list.
        let confirmed = track(id(1, 1), Vec2::new(4.0, 0.0), Vec2::ZERO, 100);
        assert_eq!(watched_at(100, &v, &[vec![tentative, confirmed]]), 1.0);
    }

    #[test]
    fn a_drones_track_holds_one_vehicle_as_a_picture_track_does() {
        // Two vehicles at one position and a drone with one track inside both gates: by the custody association that
        // track holds one of them, the lower id. A second drone with one such track of its own holds the same one.
        let v = [truth(0.0, 0.0), truth(0.0, 0.0)];
        let one = |origin| vec![track(id(origin, 0), Vec2::new(3.0, 0.0), Vec2::ZERO, 100)];
        assert_eq!(watched_at(100, &v, &[one(1)]), 0.5);
        assert_eq!(watched_at(100, &v, &[one(1), one(2)]), 0.5);
        // A drone with two tracks there holds both.
        let two = vec![
            track(id(3, 0), Vec2::new(3.0, 0.0), Vec2::ZERO, 100),
            track(id(3, 1), Vec2::new(-3.0, 0.0), Vec2::ZERO, 100),
        ];
        assert_eq!(watched_at(100, &v, &[one(1), two]), 1.0);
    }

    #[test]
    fn drone_ticks_with_no_live_order_are_counted_over_the_run_and_per_bin() {
        let v = [truth(0.0, 0.0)];
        let mut ev = Evaluator::new(1);
        // 250 ticks of 50 drones: all under orders for 100 ticks, 15 without for the next 100, every one without after.
        for k in 1..=250u64 {
            ev.update(k, DT, &v, &[], &[false]);
            ev.orders(k, [0, 15, 50][((k - 1) / 100) as usize], 50);
        }
        let w = ev.team_watch(DT);
        assert_eq!(w.without_order_by_10s, vec![0.0, 0.3, 1.0]);
        assert_eq!(
            w.without_order_fraction,
            (15.0 * 100.0 + 50.0 * 50.0) / (50.0 * 250.0)
        );
        // No custody drone, nothing counted: no share to give.
        let mut none = Evaluator::new(1);
        none.update(1, DT, &v, &[], &[false]);
        none.orders(1, 0, 0);
        assert_eq!(none.team_watch(DT).without_order_fraction, 0.0);
        assert_eq!(none.team_watch(DT).without_order_by_10s, vec![0.0]);
    }

    #[test]
    fn the_teams_watch_is_sampled_once_a_second_and_binned_as_custody_is() {
        assert_eq!(WATCH_PERIOD_TICKS, 10);
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let mut ev = Evaluator::new(2);
        // 250 ticks. A drone's track holds vehicle 0 through tick 100 and on tick 105 alone after it; from tick 201 two
        // drones hold both vehicles.
        for k in 1..=250u64 {
            ev.update(k, DT, &v, &[], &[false; 2]);
            let first = track(id(1, 0), Vec2::new(3.0, 0.0), Vec2::ZERO, k);
            let second = track(id(2, 0), Vec2::new(1003.0, 0.0), Vec2::ZERO, k);
            let drones: Vec<Vec<Track>> = match k {
                1..=100 | 105 => vec![vec![first]],
                201.. => vec![vec![first], vec![second]],
                _ => vec![],
            };
            ev.watch(k, DT, &v, drones.iter().map(Vec::as_slice));
        }
        let w = ev.team_watch(DT);
        assert_eq!(w.sample_period_s, 1.0);
        // Bin for bin with the custody series: ten samples in each full bin, five in the last. Tick 105 is no sample.
        assert_eq!(w.watched_by_10s.len(), ev.summary(DT).custody_by_10s.len());
        assert_eq!(w.watched_by_10s, vec![0.5, 0.0, 1.0]);
        // Over the run: 10 samples of one vehicle and 5 of two, of 25 samples of two vehicles.
        assert_eq!(w.watched_fraction, 20.0 / 50.0);
        // Before the first sample there is nothing to divide by.
        let mut early = Evaluator::new(2);
        early.update(1, DT, &v, &[], &[false; 2]);
        early.watch(1, DT, &v, std::iter::empty());
        assert_eq!(early.team_watch(DT).watched_fraction, 0.0);
        assert_eq!(early.team_watch(DT).watched_by_10s, vec![0.0]);
    }

    #[test]
    fn custody_needs_the_truth_inside_three_sigma_and_losing_it_is_a_break() {
        let mut ev = Evaluator::new(1);
        let v = [truth(100.0, 10.0)];
        // 10 m off with σ = 5 m: distance 2, held.
        ev.update(
            1,
            DT,
            &v,
            &[track(id(1, 0), Vec2::new(110.0, 0.0), Vec2::ZERO, 1)],
            &[true],
        );
        // 20 m off: distance 4, outside the gate.
        ev.update(
            2,
            DT,
            &v,
            &[track(id(1, 0), Vec2::new(120.0, 0.0), Vec2::ZERO, 2)],
            &[false],
        );
        let r = &ev.vehicles()[0];
        assert_eq!((r.held_ticks, r.breaks), (1, 1));
        assert_eq!(
            (r.first_detection_tick, r.first_held_tick),
            (Some(1), Some(1))
        );
        let s = ev.summary(DT);
        assert_eq!(s.custody_fraction, 0.5);
        assert_eq!(s.vehicles[0].first_held_s, Some(0.1));
    }

    #[test]
    fn custody_rules_differ_only_in_which_tracks_may_hold() {
        // One vehicle; a track 10 m off with σ = 5 m, last measured 8 s ago.
        let v = [truth(100.0, 0.0)];
        let old = [track(id(1, 0), Vec2::new(110.0, 0.0), Vec2::ZERO, 20)];
        let held = |rule| {
            let mut ev = Evaluator::with_rule(1, rule);
            ev.update(100, DT, &v, &old, &[false]);
            ev.summary(DT).custody_fraction
        };
        assert_eq!(held(CustodyRule::ThreeSigma), 1.0);
        assert_eq!(held(CustodyRule::MaxAge { max_age_s: 10.0 }), 1.0);
        assert_eq!(held(CustodyRule::MaxAge { max_age_s: 5.0 }), 0.0);
        assert_eq!(held(CustodyRule::MaxSigma { max_sigma_m: 5.0 }), 1.0);
        assert_eq!(held(CustodyRule::MaxSigma { max_sigma_m: 4.9 }), 0.0);
        // Every candidate rule is reported beside the selected one.
        let mut ev = Evaluator::with_rule(1, CustodyRule::ThreeSigma);
        ev.update(100, DT, &v, &old, &[false]);
        let s = ev.summary(DT);
        assert_eq!(s.custody_rule, CustodyRule::ThreeSigma);
        let by: Vec<(CustodyRule, f64)> = s
            .custody_by_rule
            .iter()
            .map(|r| (r.rule, r.custody_fraction))
            .collect();
        assert_eq!(by.len(), CUSTODY_RULES.len());
        assert!(by.contains(&(CustodyRule::MaxAge { max_age_s: 5.0 }, 0.0)));
        assert!(by.contains(&(CustodyRule::ThreeSigma, 1.0)));
    }

    #[test]
    fn time_to_first_detection_counts_from_first_entry_into_a_mission_area() {
        let mut ev = Evaluator::new(3);
        let at = |in_area| VehicleTruth {
            in_area,
            ..truth(0.0, 0.0)
        };
        // Vehicle 0 enters an area at tick 10 and is detected at 25; vehicle 1 is detected at 5,
        // before it enters at 30 (time 0); vehicle 2 never enters and is never detected.
        for tick in 1..=40u64 {
            let v = [at(tick >= 10), at(tick >= 30), at(false)];
            ev.update(tick, DT, &v, &[], &[tick == 25, tick == 5, false]);
        }
        let s = ev.summary(DT);
        assert_eq!(s.vehicles[0].first_in_area_s, Some(1.0));
        assert_eq!(s.vehicles[0].time_to_first_detection_s, Some(1.5));
        assert_eq!(s.vehicles[1].time_to_first_detection_s, Some(0.0));
        assert_eq!(s.vehicles[2].first_in_area_s, None);
        let d = &s.time_to_first_detection;
        assert_eq!((d.entered, d.detected), (2, 2));
        assert_eq!((d.mean_s, d.max_s), (Some(0.75), Some(1.5)));
    }

    #[test]
    fn identity_changes_and_swaps_are_counted() {
        let mut ev = Evaluator::new(2);
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let (a, b) = (Vec2::new(0.0, 0.0), Vec2::new(1000.0, 0.0));
        ev.update(
            1,
            DT,
            &v,
            &[
                track(id(1, 0), a, Vec2::ZERO, 1),
                track(id(2, 0), b, Vec2::ZERO, 1),
            ],
            &[true, true],
        );
        // The identities trade places: both vehicles change identity, and each new identity
        // last held the other vehicle.
        ev.update(
            2,
            DT,
            &v,
            &[
                track(id(1, 0), b, Vec2::ZERO, 2),
                track(id(2, 0), a, Vec2::ZERO, 2),
            ],
            &[true, true],
        );
        // Vehicle 0 is re-acquired by a brand-new identity: a change but not a swap.
        ev.update(
            3,
            DT,
            &v,
            &[
                track(id(1, 0), b, Vec2::ZERO, 3),
                track(id(3, 0), a, Vec2::ZERO, 3),
            ],
            &[true, true],
        );
        let s = ev.summary(DT);
        assert_eq!((s.vehicles[0].id_changes, s.vehicles[0].swaps), (2, 1));
        assert_eq!((s.vehicles[1].id_changes, s.vehicles[1].swaps), (1, 1));
        assert_eq!(s.breaks, 0);
        // The vehicles are 1 km apart: these swaps are not attributed to crowding.
        assert_eq!((s.crowded_swaps, s.vehicles[0].crowded_fraction), (0, 0.0));
    }

    #[test]
    fn vehicles_close_together_count_as_crowded() {
        let mut ev = Evaluator::new(3);
        let v = [truth(0.0, 0.0), truth(60.0, 0.0), truth(5000.0, 0.0)];
        ev.update(1, DT, &v, &[], &[false; 3]);
        let s = ev.summary(DT);
        let crowded: Vec<f64> = s.vehicles.iter().map(|v| v.crowded_fraction).collect();
        assert_eq!(crowded, vec![1.0, 1.0, 0.0]);
    }

    #[test]
    fn nees_is_sampled_every_five_seconds_and_split_by_steadiness() {
        let mut ev = Evaluator::new(1);
        for tick in 1..=250u64 {
            let e = tick as f64;
            // One metre of position error east: NEES = 1/25 = 0.04 in either form.
            let t = track(
                id(1, 0),
                Vec2::new(e + 1.0, 0.0),
                Vec2::new(10.0, 0.0),
                tick,
            );
            ev.update(tick, DT, &[truth(e, 10.0)], &[t], &[true]);
        }
        let s = ev.summary(DT);
        // Samples at ticks 50 … 250; the vehicle has been steady since tick 1, so ticks 150,
        // 200 and 250 are at least 100 ticks into the steady stretch.
        assert_eq!((s.nees_maneuvering.samples, s.nees_steady.samples), (2, 3));
        assert!((s.nees_steady.mean.unwrap() - 0.04).abs() < 1e-12);
        assert!((s.nees_steady.mean_position.unwrap() - 0.04).abs() < 1e-12);
        let (lo, hi) = s.nees_steady.bounds.unwrap();
        assert!(lo < 4.0 && 4.0 < hi);
    }

    #[test]
    fn ages_and_errors_fill_their_histograms() {
        let mut ev = Evaluator::new(1);
        let picture = [
            track(id(1, 0), Vec2::new(103.0, 0.0), Vec2::ZERO, 95),
            track(id(2, 0), Vec2::new(5000.0, 0.0), Vec2::ZERO, 0),
        ];
        ev.update(100, DT, &[truth(100.0, 0.0)], &picture, &[false]);
        let s = ev.summary(DT);
        // Ages 0.5 s and 10 s: bins [0, 1) and [10, 20).
        assert_eq!(s.track_age_s.counts, vec![1, 0, 0, 0, 1, 0, 0]);
        assert_eq!(s.position_error_m.counts, vec![1, 0, 0, 0, 0, 0, 0]);
        assert!((s.position_error_m.mean.unwrap() - 3.0).abs() < 1e-9);
        assert_eq!(s.vehicles[0].first_detection_s, None);
        // The vehicle pairs with the track 3 m off, measured 0.5 s ago: a fresh sample. The far
        // track, 10 s old, has no vehicle left to pair with. An empty summary has no mean,
        // percentile or maximum.
        assert_eq!(s.position_error_fresh_m, s.position_error_m);
        let stale = &s.position_error_stale_m;
        assert_eq!(
            (stale.samples, stale.mean, stale.p95, stale.max),
            (0, None, None, None)
        );
    }

    #[test]
    fn a_pair_is_fresh_up_to_fifty_ticks_after_its_measurement_and_stale_after() {
        // Three vehicles 1 km apart, 1, 2 and 4 m from their own tracks, measured 49, 50 and 51
        // ticks before tick 100. Kills stale samples counted as fresh, and the boundary moved
        // either way (< 50 makes the 50-tick pair stale; ≤ 51 makes the 51-tick pair fresh).
        let mut ev = Evaluator::new(3);
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0), truth(2000.0, 0.0)];
        let picture = [
            track(id(1, 0), Vec2::new(1.0, 0.0), Vec2::ZERO, 51),
            track(id(2, 0), Vec2::new(1002.0, 0.0), Vec2::ZERO, 50),
            track(id(3, 0), Vec2::new(2004.0, 0.0), Vec2::ZERO, 49),
        ];
        ev.update(100, DT, &v, &picture, &[false; 3]);
        let s = ev.summary(DT);
        let (all, fresh, stale) = (
            &s.position_error_m,
            &s.position_error_fresh_m,
            &s.position_error_stale_m,
        );
        assert_eq!(
            (fresh.samples, fresh.mean, fresh.max),
            (2, Some(1.5), Some(2.0))
        );
        assert_eq!(
            (stale.samples, stale.mean, stale.max),
            (1, Some(4.0), Some(4.0))
        );
        // All pairs: the two together.
        assert_eq!((all.samples, all.max), (3, Some(4.0)));
        assert!((all.mean.unwrap() - 7.0 / 3.0).abs() < 1e-12);
        assert_eq!(all.counts, vec![3, 0, 0, 0, 0, 0, 0]);
        assert_eq!(
            (all.p95, fresh.p95, stale.p95),
            (Some(5.0), Some(5.0), Some(5.0))
        );
        // NEES is not split: one sample per pair.
        assert_eq!(s.nees_maneuvering.samples, 3);
    }

    #[test]
    fn the_error_p95_is_the_nearest_rank_over_the_bins() {
        let summary = |values: &[f64]| {
            let mut h = Histogram::default();
            values.iter().for_each(|&x| h.add(&ERROR_EDGES_M, x));
            ErrorSummary::of(&h, &ERROR_EDGES_M)
        };
        // ⌈0.95 · 20⌉ = 19: 19 samples under 5 m reach the rank in the first bin. Kills a rank one
        // higher (the 20th sample is in [5, 10)).
        let mut v = vec![1.0; 19];
        v.push(7.0);
        assert_eq!(summary(&v).p95, Some(5.0));
        // ⌈0.95 · 21⌉ = 20: the 20th sample is in [5, 10). Kills a rank one lower, or ⌊0.95·n⌋.
        v.push(7.0);
        assert_eq!(summary(&v).p95, Some(10.0));
        // 100 samples, 5 of them at 200 m or more: the 95th is in [100, 200).
        let mut w = vec![150.0; 95];
        w.extend([200.0, 250.0, 300.0, 1000.0, 5000.0]);
        assert_eq!(summary(&w).p95, Some(200.0));
        // A sixth there: the rank falls in the last bin, which has no upper edge.
        w[0] = 900.0;
        let s = summary(&w);
        assert_eq!((s.p95, s.max, s.counts[6]), (None, Some(5000.0), 6));
        // No samples, no percentile (the rank of none would otherwise be the first bin).
        assert_eq!(summary(&[]).p95, None);
    }

    /// A track at `pos`, still, with position variance `var` m² on each axis.
    fn tight(id: TrackId, pos: Vec2, var: f64, meas_tick: u64) -> Track {
        Track::confirmed(
            id,
            Estimate {
                x: [pos.e, pos.n, 0.0, 0.0],
                p: linalg::diag([var, var, 1.0, 1.0]),
            },
            meas_tick,
        )
    }

    /// A still track at `pos` whose 2 × 2 position covariance, `[[25, 25], [25, 25]]`, is
    /// singular: not positive definite.
    fn singular(id: TrackId, pos: Vec2, meas_tick: u64) -> Track {
        let mut p = linalg::diag([25.0, 25.0, 1.0, 1.0]);
        (p[0][1], p[1][0]) = (25.0, 25.0);
        Track::confirmed(
            id,
            Estimate {
                x: [pos.e, pos.n, 0.0, 0.0],
                p,
            },
            meas_tick,
        )
    }

    #[test]
    fn nees_and_error_sample_every_pair_of_the_full_association_stale_or_outside_the_gate() {
        // Kills held-only sampling (M1's rule), which samples neither pair. Vehicle 0's track is
        // inside its 3σ gate (3 m off, σ = 5 m) but last measured 10 s ago; vehicle 1's is fresh
        // but 30 m off, d² = 36, outside the gate. Neither vehicle is held.
        let mut ev = Evaluator::new(2);
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let picture = [
            track(id(1, 0), Vec2::new(3.0, 0.0), Vec2::ZERO, 0),
            track(id(2, 0), Vec2::new(1030.0, 0.0), Vec2::ZERO, 100),
        ];
        ev.update(100, DT, &v, &picture, &[false, false]);
        let s = ev.summary(DT);
        // Custody stays on the custody association: nobody is held under the 5 s rule, and the
        // 3σ gate alone holds vehicle 0.
        assert_eq!((s.custody_fraction, s.breaks, s.id_changes), (0.0, 0, 0));
        assert_eq!(s.custody_by_10s, vec![0.0]);
        let gate_alone = s
            .custody_by_rule
            .iter()
            .find(|r| r.rule == CustodyRule::ThreeSigma)
            .unwrap();
        assert_eq!(gate_alone.custody_fraction, 0.5);
        // Both pairs are sampled: errors 3 m and 30 m. Tick 100 is a NEES tick, and the vehicles
        // are first seen on it, so both samples are maneuvering: 9/25 and 900/25.
        assert_eq!(s.position_error_m.samples, 2);
        assert_eq!(s.position_error_m.counts, vec![1, 0, 0, 1, 0, 0, 0]);
        assert_eq!(s.position_error_m.max, Some(30.0));
        assert_eq!((s.nees_maneuvering.samples, s.nees_steady.samples), (2, 0));
        assert!((s.nees_maneuvering.mean.unwrap() - 18.18).abs() < 1e-9);
        assert!((s.nees_maneuvering.mean_position.unwrap() - 18.18).abs() < 1e-9);
    }

    #[test]
    fn custody_keeps_its_own_association_while_the_full_one_pairs_the_nearest_track() {
        // Track 1 is 2 m off (d² = 0.16) but last measured 10 s ago; track 2 is 10 m off (d² = 4),
        // fresh and inside the gate. Custody may use only track 2; the full association, the
        // least d², takes track 1. Kills custody read from the full association (holder track 1)
        // and error read from the custody association (10 m).
        let mut ev = Evaluator::new(1);
        let picture = [
            track(id(1, 0), Vec2::new(2.0, 0.0), Vec2::ZERO, 0),
            track(id(2, 0), Vec2::new(10.0, 0.0), Vec2::ZERO, 100),
        ];
        ev.update(100, DT, &[truth(0.0, 0.0)], &picture, &[false]);
        assert_eq!(ev.vehicles()[0].holder(), Some(id(2, 0)));
        let s = ev.summary(DT);
        assert_eq!(s.custody_fraction, 1.0);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (1, Some(2.0))
        );
        assert!((s.nees_maneuvering.mean_position.unwrap() - 0.16).abs() < 1e-12);
    }

    #[test]
    fn a_track_whose_position_covariance_is_not_positive_definite_is_left_out() {
        // Vehicle 0 sits on a singular track; vehicle 1's track is 30 m off (d² = 36), outside the
        // gate. Only vehicle 1 pairs. Kills keeping the singular track at any d²: vehicle 0 is its
        // nearest, so it would pair too.
        let mut ev = Evaluator::new(2);
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let picture = [
            singular(id(1, 0), Vec2::new(0.0, 0.0), 100),
            track(id(2, 0), Vec2::new(1030.0, 0.0), Vec2::ZERO, 100),
        ];
        ev.update(100, DT, &v, &picture, &[false, false]);
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (1, Some(30.0))
        );
        assert_eq!(s.nees_maneuvering.samples, 1);
    }

    #[test]
    fn a_far_tight_pair_above_the_assignments_forbidden_cost_still_pairs() {
        // 6 km off with σ = 5 m: d² = 6000² / 25 = 1.44e6, above the cost `assign` stands in for a
        // forbidden pair (1e6). Kills an assignment through `assign` given `None` for the singular
        // track, or for any pair: that placeholder undercuts the real pair, wins, and is dropped,
        // leaving the vehicle unpaired.
        let mut ev = Evaluator::new(1);
        let picture = [
            singular(id(1, 0), Vec2::new(0.0, 0.0), 100),
            track(id(2, 0), Vec2::new(6000.0, 0.0), Vec2::ZERO, 100),
        ];
        ev.update(100, DT, &[truth(0.0, 0.0)], &picture, &[false]);
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (1, Some(6000.0))
        );
        assert_eq!(s.nees_maneuvering.samples, 1);
        assert!((s.nees_maneuvering.mean_position.unwrap() - 1.44e6).abs() < 1e-6);
        // Two vehicles and two tracks, every d² above 1e6: both pair, at the least total d²
        // (vehicle 0 with the west track, 1.44e6, and vehicle 1 with the east one, 1.3924e6),
        // not the other way round (1.44e6 + 1.4884e6).
        let mut ev = Evaluator::new(2);
        let picture = [
            track(id(1, 0), Vec2::new(6000.0, 0.0), Vec2::ZERO, 100),
            track(id(2, 0), Vec2::new(-6000.0, 0.0), Vec2::ZERO, 100),
        ];
        ev.update(
            99,
            DT,
            &[truth(0.0, 0.0), truth(100.0, 0.0)],
            &picture,
            &[false; 2],
        );
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (2, Some(6000.0))
        );
        assert_eq!(s.position_error_m.mean, Some(5950.0));
    }

    #[test]
    fn a_squared_distance_too_large_for_a_double_still_pairs() {
        // σ² = 1e-300 m² at 100 km: d² = 1e10 / 1e-300 overflows to infinity, and the pair still
        // forms (`assign` would treat an infinite cost as forbidden). Tick 99 takes no NEES
        // sample.
        let mut ev = Evaluator::new(1);
        let picture = [tight(id(1, 0), Vec2::new(1.0e5, 0.0), 1.0e-300, 99)];
        ev.update(99, DT, &[truth(0.0, 0.0)], &picture, &[false]);
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (1, Some(1.0e5))
        );
    }

    /// A still vehicle at `(e, n)`.
    fn at(e: f64, n: f64) -> VehicleTruth {
        VehicleTruth {
            pos: Vec2::new(e, n),
            vel: Vec2::ZERO,
            in_area: true,
        }
    }

    /// A still track at `pos` with position variances `var_e` and `var_n`, m².
    fn elongated(id: TrackId, pos: Vec2, var_e: f64, var_n: f64, meas_tick: u64) -> Track {
        Track::confirmed(
            id,
            Estimate {
                x: [pos.e, pos.n, 0.0, 0.0],
                p: linalg::diag([var_e, var_n, 1.0, 1.0]),
            },
            meas_tick,
        )
    }

    #[test]
    fn two_vehicles_at_one_position_and_one_track_the_lower_id_holds() {
        // Spec §6.8's tie rule: of the two equal sets, the one that pairs vehicle 0. Kills ties
        // to the higher id in the custody association.
        let mut ev = Evaluator::new(2);
        let picture = [track(id(1, 0), Vec2::new(3.0, 0.0), Vec2::ZERO, 100)];
        ev.update(
            100,
            DT,
            &[truth(0.0, 0.0), truth(0.0, 0.0)],
            &picture,
            &[false; 2],
        );
        let held: Vec<Option<TrackId>> = ev.vehicles().iter().map(|r| r.holder()).collect();
        assert_eq!(held, vec![Some(id(1, 0)), None]);
    }

    #[test]
    fn one_vehicle_and_two_tracks_at_equal_d2_the_lower_identity_pairs() {
        // Both tracks are 3 m off (d² = 0.36); track 2 also carries a 1 m/s velocity error, so
        // its NEES would be 1.36, not 0.36. Kills ties to the higher identity in both
        // associations.
        let mut ev = Evaluator::new(1);
        let picture = [
            track(id(1, 0), Vec2::new(3.0, 0.0), Vec2::ZERO, 100),
            track(id(2, 0), Vec2::new(-3.0, 0.0), Vec2::new(1.0, 0.0), 100),
        ];
        ev.update(100, DT, &[truth(0.0, 0.0)], &picture, &[false]);
        assert_eq!(ev.vehicles()[0].holder(), Some(id(1, 0)));
        let s = ev.summary(DT);
        assert!((s.nees_maneuvering.mean.unwrap() - 0.36).abs() < 1e-12);
    }

    #[test]
    fn three_vehicles_at_one_position_take_their_tracks_in_identity_order() {
        // Tracks 0.1, 0.2 and 2.9 m off three vehicles at one position (σ = 1 m): every
        // assignment of the three costs the same d² in exact arithmetic, but summed in a different
        // order the doubles differ (0.01 + 0.04 + 8.41 is 8.46, 8.41 + 0.01 + 0.04 is
        // 8.459999999999999). Totals summed in ascending order tie exactly, so the rule gives the
        // vehicles the identities in order. Kills totals summed in the order the pairs were taken.
        let mut ev = Evaluator::new(3);
        let picture = [
            tight(id(1, 0), Vec2::new(0.1, 0.0), 1.0, 100),
            tight(id(2, 0), Vec2::new(0.2, 0.0), 1.0, 100),
            tight(id(3, 0), Vec2::new(2.9, 0.0), 1.0, 100),
        ];
        ev.update(100, DT, &[at(0.0, 0.0); 3], &picture, &[false; 3]);
        let held: Vec<Option<TrackId>> = ev.vehicles().iter().map(|r| r.holder()).collect();
        assert_eq!(held, vec![Some(id(1, 0)), Some(id(2, 0)), Some(id(3, 0))]);
    }

    #[test]
    fn the_custody_tie_rule_holds_where_the_assignment_alone_breaks_it() {
        // Vehicles 0 and 2 share a position; vehicle 1 sits on track 3. Tracks 1 (1 m off, d² 1)
        // and 2 (on them, d² 0) can go to vehicles 0 and 2 either way at the same total. The
        // rule gives vehicle 0 the lower identity, track 1; `assign` alone gives it track 2.
        // σ = 1 m. Track 3 is at d² 5 from vehicles 0 and 2, so a set giving it to either totals
        // more; the optimum (total 1) is unique but for the swap.
        let mut ev = Evaluator::new(3);
        let picture = [
            tight(id(1, 0), Vec2::new(0.0, 2.0), 1.0, 100),
            tight(id(2, 0), Vec2::new(1.0, 2.0), 1.0, 100),
            tight(id(3, 0), Vec2::new(0.0, 0.0), 1.0, 100),
        ];
        let (a, b) = (at(1.0, 2.0), at(0.0, 0.0));
        ev.update(100, DT, &[a, b, a], &picture, &[false; 3]);
        let held: Vec<Option<TrackId>> = ev.vehicles().iter().map(|r| r.holder()).collect();
        assert_eq!(held, vec![Some(id(1, 0)), Some(id(3, 0)), Some(id(2, 0))]);
    }

    #[test]
    fn a_nees_sample_that_is_not_finite_is_skipped_and_counted() {
        // σ² = 1e-300 m² at 100 km on a NEES tick: ε = ε_pos = ∞. The pair still gives its error
        // sample. Kills a non-finite ε counted, which makes the mean infinite.
        let mut ev = Evaluator::new(1);
        let picture = [tight(id(1, 0), Vec2::new(1.0e5, 0.0), 1.0e-300, 100)];
        ev.update(100, DT, &[truth(0.0, 0.0)], &picture, &[false]);
        let s = ev.summary(DT);
        assert_eq!(s.position_error_m.samples, 1);
        let m = &s.nees_maneuvering;
        assert_eq!(
            (m.samples, m.mean, m.mean_position, m.skipped),
            (0, None, None, 1)
        );
        assert_eq!(s.nees_steady.skipped, 0);
        // A 4 × 4 covariance that is not positive definite (no velocity variance), over a
        // positive-definite position block: the pair is sampled for error, its NEES skipped and
        // counted too.
        let mut ev = Evaluator::new(1);
        let picture = [Track::confirmed(
            id(1, 0),
            Estimate {
                x: [1.0, 0.0, 0.0, 0.0],
                p: linalg::diag([25.0, 25.0, 0.0, 0.0]),
            },
            100,
        )];
        ev.update(100, DT, &[truth(0.0, 0.0)], &picture, &[false]);
        let s = ev.summary(DT);
        assert_eq!(s.position_error_m.samples, 1);
        let m = &s.nees_maneuvering;
        assert_eq!((m.samples, m.skipped), (0, 1));
    }

    #[test]
    fn an_infinite_epsilon_with_a_finite_position_epsilon_is_skipped() {
        // No velocity variance to speak of (σ² = 1e-320) and a 1 m/s velocity error: ε = ∞ while
        // ε_pos = 1/25. Kills a finiteness check on ε_pos alone.
        let mut ev = Evaluator::new(1);
        let picture = [Track::confirmed(
            id(1, 0),
            Estimate {
                x: [1.0, 0.0, 1.0, 0.0],
                p: linalg::diag([25.0, 25.0, 1.0e-320, 1.0e-320]),
            },
            100,
        )];
        ev.update(100, DT, &[truth(0.0, 0.0)], &picture, &[false]);
        let m = ev.summary(DT).nees_maneuvering;
        assert_eq!((m.samples, m.skipped), (0, 1));
    }

    #[test]
    fn a_skipped_sample_on_a_steady_tick_counts_in_the_steady_class() {
        // Steady since tick 1; at tick 150 the covariance has no velocity variance, so that
        // sample, a steady one, is skipped. Kills every skip counted as maneuvering.
        let mut ev = Evaluator::new(1);
        for tick in 1..=150u64 {
            let e = tick as f64;
            let var_v = if tick == 150 { 0.0 } else { 1.0 };
            let t = Track::confirmed(
                id(1, 0),
                Estimate {
                    x: [e + 1.0, 0.0, 10.0, 0.0],
                    p: linalg::diag([25.0, 25.0, var_v, var_v]),
                },
                tick,
            );
            ev.update(tick, DT, &[truth(e, 10.0)], &[t], &[true]);
        }
        let s = ev.summary(DT);
        assert_eq!((s.nees_steady.skipped, s.nees_maneuvering.skipped), (1, 0));
    }

    #[test]
    fn a_vehicle_is_steady_exactly_100_ticks_after_its_last_velocity_change() {
        // The velocity steps from 10 to 12 m/s at tick 50: the samples at ticks 50 and 100 are
        // maneuvering, and tick 150, 100 ticks on, is steady. Kills a window of more than 100.
        let mut ev = Evaluator::new(1);
        for tick in 1..=150u64 {
            let ve = if tick >= 50 { 12.0 } else { 10.0 };
            let t = track(id(1, 0), Vec2::new(1.0, 0.0), Vec2::new(ve, 0.0), tick);
            ev.update(tick, DT, &[truth(0.0, ve)], &[t], &[true]);
        }
        let s = ev.summary(DT);
        assert_eq!((s.nees_steady.samples, s.nees_maneuvering.samples), (1, 2));
    }

    #[test]
    fn a_velocity_change_of_exactly_0_05_m_s_keeps_the_vehicle_steady() {
        // At tick 60 the velocity changes by exactly `STEADY_DV`, which does not break the steady
        // stretch begun at tick 1, so tick 150 is steady. Kills an inclusive threshold.
        let mut ev = Evaluator::new(1);
        for tick in 1..=150u64 {
            let ve = if tick >= 60 { STEADY_DV } else { 0.0 };
            let t = track(id(1, 0), Vec2::new(1.0, 0.0), Vec2::new(ve, 0.0), tick);
            ev.update(tick, DT, &[truth(0.0, ve)], &[t], &[true]);
        }
        let s = ev.summary(DT);
        assert_eq!((s.nees_steady.samples, s.nees_maneuvering.samples), (1, 2));
    }

    #[test]
    fn far_tracks_of_one_vehicle_pair_by_the_least_d2() {
        // 7 km (d² 1.96e6, listed first) and 6 km (1.44e6): the nearer pairs. Kills a cap at or
        // below the real d², under which both tie and the first listed wins.
        let mut ev = Evaluator::new(1);
        let picture = [
            track(id(1, 0), Vec2::new(7000.0, 0.0), Vec2::ZERO, 99),
            track(id(2, 0), Vec2::new(6000.0, 0.0), Vec2::ZERO, 99),
        ];
        ev.update(99, DT, &[truth(0.0, 0.0)], &picture, &[false]);
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (1, Some(6000.0))
        );
    }

    #[test]
    fn a_track_pairs_only_with_the_true_vehicle_nearest_its_estimate() {
        // The track (σ 100 m east, 1 m north) is 10 m from vehicle 0, due north (d² = 100), and
        // 50 m from vehicle 1, due east (d² = 0.25). Vehicle 0 is the nearer, so only it may pair.
        // Kills the restriction removed (the least d² takes vehicle 1, 50 m) and nearest by d²
        // instead of horizontal distance.
        let mut ev = Evaluator::new(2);
        let picture = [elongated(id(1, 0), Vec2::ZERO, 1.0e4, 1.0, 99)];
        ev.update(
            99,
            DT,
            &[at(0.0, 10.0), at(50.0, 0.0)],
            &picture,
            &[false; 2],
        );
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (1, Some(10.0))
        );
    }

    #[test]
    fn a_duplicate_track_does_not_push_pairs_along_a_chain_of_neighbors() {
        // Vehicles 100 m apart in a line; vehicle 0 has two tracks (0 and 2 m off), vehicle 1 one
        // (1 m off), vehicle 2 none. Ungated, the most pairs (three) at the least total d² chain
        // the duplicate on: vehicle 1 takes vehicle 0's second track (98 m) and vehicle 2 takes
        // vehicle 1's (99 m). Nearest-vehicle pairs leave vehicle 2 unpaired. Kills the
        // restriction removed, and every track sampled against its nearest vehicle (both of
        // vehicle 0's tracks).
        let mut ev = Evaluator::new(3);
        let v = [truth(0.0, 0.0), truth(100.0, 0.0), truth(200.0, 0.0)];
        let picture = [
            track(id(1, 0), Vec2::new(0.0, 0.0), Vec2::ZERO, 99),
            track(id(2, 0), Vec2::new(2.0, 0.0), Vec2::ZERO, 99),
            track(id(3, 0), Vec2::new(101.0, 0.0), Vec2::ZERO, 99),
        ];
        ev.update(99, DT, &v, &picture, &[false; 3]);
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (2, Some(1.0))
        );
    }

    #[test]
    fn a_vehicle_with_two_tracks_pairs_with_one_the_least_d2() {
        // Kills every track sampled against its nearest vehicle: one vehicle, two samples.
        let mut ev = Evaluator::new(1);
        let picture = [
            track(id(1, 0), Vec2::new(3.0, 0.0), Vec2::ZERO, 99),
            track(id(2, 0), Vec2::new(1.0, 0.0), Vec2::ZERO, 99),
        ];
        ev.update(99, DT, &[truth(0.0, 0.0)], &picture, &[false]);
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (1, Some(1.0))
        );
    }

    #[test]
    fn a_track_midway_between_two_vehicles_is_the_lower_ids() {
        // Track M is 10 m from both vehicles; track 2 sits on vehicle 1. M may pair only with
        // vehicle 0, the lower id, so both vehicles pair. Kills ties to the higher id: M is then
        // vehicle 1's, which takes track 2, and vehicle 0 is unpaired.
        let mut ev = Evaluator::new(2);
        let picture = [
            track(id(1, 0), Vec2::new(10.0, 0.0), Vec2::ZERO, 99),
            track(id(2, 0), Vec2::new(20.0, 0.0), Vec2::ZERO, 99),
        ];
        ev.update(
            99,
            DT,
            &[truth(0.0, 0.0), truth(20.0, 0.0)],
            &picture,
            &[false; 2],
        );
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (2, Some(10.0))
        );
    }

    #[test]
    fn a_far_track_pairs_with_its_nearest_vehicle_beside_one_it_may_not_pair_with() {
        // The track is 6 km from vehicle 0 (d² = 1.44e6) and 16 km from vehicle 1. Kills the
        // restriction passed to `assign` as `None`: its stand-in cost for a forbidden pair (1e6)
        // undercuts 1.44e6, vehicle 1 wins the track and is dropped, and nobody pairs.
        let mut ev = Evaluator::new(2);
        let picture = [track(id(1, 0), Vec2::new(-6000.0, 0.0), Vec2::ZERO, 99)];
        ev.update(
            99,
            DT,
            &[truth(0.0, 0.0), truth(10_000.0, 0.0)],
            &picture,
            &[false; 2],
        );
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (1, Some(6000.0))
        );
    }

    #[test]
    fn a_squared_distance_that_is_not_a_number_orders_above_every_real_one() {
        // Track 1, 1e150 m off with σ² = 1e-320 m², gives d² = ∞ + NaN = NaN; track 2 is 1 m off.
        // Capped, the NaN is the larger, and track 2 pairs. Kills the cap removed: NaN compares
        // false, so track 1, met first, stays.
        let mut ev = Evaluator::new(1);
        let picture = [
            tight(id(1, 0), Vec2::new(-1.0e150, 0.0), 1.0e-320, 99),
            track(id(2, 0), Vec2::new(1.0, 0.0), Vec2::ZERO, 99),
        ];
        ev.update(99, DT, &[truth(0.0, 0.0)], &picture, &[false]);
        let s = ev.summary(DT);
        assert_eq!(
            (s.position_error_m.samples, s.position_error_m.max),
            (1, Some(1.0))
        );
    }

    /// The one-to-one set spec §6.8 picks over the allowed pairs (`cost` is `None` for the
    /// others), by exhaustion: the most pairs, then the least total cost, then the tie rule:
    /// vehicle by vehicle in id order, a pair before none, and the lower track identity (the
    /// picture's index order). The search is depth first in that order of preference, and a set
    /// replaces the best only when strictly better, so the first optimum it meets is the one the
    /// tie rule picks. Exact while the sums are (the tests use multiples of 1/16).
    fn brute_lex(
        vehicles: usize,
        tracks: usize,
        cost: &dyn Fn(usize, usize) -> Option<f64>,
    ) -> Vec<Option<usize>> {
        type Best = Option<(usize, f64, Vec<Option<usize>>)>;
        fn go(
            cost: &dyn Fn(usize, usize) -> Option<f64>,
            used: &mut [bool],
            pick: &mut [Option<usize>],
            v: usize,
            (n, total): (usize, f64),
            best: &mut Best,
        ) {
            if v == pick.len() {
                if best
                    .as_ref()
                    .is_none_or(|b| n > b.0 || (n == b.0 && total < b.1))
                {
                    *best = Some((n, total, pick.to_vec()));
                }
                return;
            }
            for k in 0..used.len() {
                if let (false, Some(c)) = (used[k], cost(v, k)) {
                    used[k] = true;
                    pick[v] = Some(k);
                    go(cost, used, pick, v + 1, (n + 1, total + c), best);
                    (used[k], pick[v]) = (false, None);
                }
            }
            go(cost, used, pick, v + 1, (n, total), best);
        }
        let mut best = None;
        let (mut used, mut pick) = (vec![false; tracks], vec![None; vehicles]);
        go(cost, &mut used, &mut pick, 0, (0, 0.0), &mut best);
        best.map(|b| b.2).unwrap_or_default()
    }

    /// The d² of vehicle `v` from `track` when the pair is allowed in the full association.
    fn allowed_d2(truth: &[VehicleTruth], track: &Track, v: usize) -> Option<f64> {
        let p = track.est.pos();
        let dist = |u: usize| (truth[u].pos - p).norm();
        let nearest =
            (0..truth.len()).min_by(|&a, &b| dist(a).total_cmp(&dist(b)).then(a.cmp(&b)))?;
        let d = [truth[v].pos.e - p.e, truth[v].pos.n - p.n];
        (nearest == v)
            .then(|| linalg::mahalanobis2(&d, &track.est.pos_cov()))
            .flatten()
    }

    proptest! {
        #[test]
        fn the_full_association_is_the_specs_set_of_nearest_vehicle_pairs_ties_included(
            vehicles in prop::collection::vec((0u8..4, 0u8..2), 0..5),
            tracks in prop::collection::vec((0u8..7, 0u8..3, 0u8..4), 0..6),
        ) {
            // On a coarse grid, so vehicles share positions and tracks sit midway or tie on d²;
            // σ² of 1, 4 or 16 m², so every d² is a multiple of 1/16 and its sums are exact. One
            // track in four is singular.
            let truth: Vec<VehicleTruth> = vehicles
                .iter()
                .map(|&(e, n)| at(10.0 * f64::from(e), 10.0 * f64::from(n)))
                .collect();
            let picture: Vec<Track> = tracks
                .iter()
                .enumerate()
                .map(|(k, &(e, n, var))| {
                    let pos = Vec2::new(5.0 * f64::from(e), 5.0 * f64::from(n));
                    match var {
                        3 => singular(id(k as u32, 0), pos, 0),
                        _ => tight(id(k as u32, 0), pos, [1.0, 4.0, 16.0][usize::from(var)], 0),
                    }
                })
                .collect();
            let want = brute_lex(truth.len(), picture.len(), &|v, k| allowed_d2(&truth, &picture[k], v));
            prop_assert_eq!(Evaluator::full_pairs(&truth, &picture), want);
        }

        #[test]
        fn the_custody_association_is_the_specs_set_of_gated_pairs_ties_included(
            vehicles in prop::collection::vec((0u8..4, 0u8..3), 0..6),
            tracks in prop::collection::vec((0u8..4, 0u8..3, 0u8..3, 0usize..3), 0..7),
        ) {
            // Metres on a small grid, so vehicles share positions and gated pairs tie; σ² of 1, 4
            // or 16 m², so every d² is a multiple of 1/16 and its sums are exact. Tracks last
            // measured 0, 7 or 10 s before tick 100, so the candidate rules admit different ones.
            let truth: Vec<VehicleTruth> = vehicles
                .iter()
                .map(|&(e, n)| at(f64::from(e), f64::from(n)))
                .collect();
            let picture: Vec<Track> = tracks
                .iter()
                .enumerate()
                .map(|(k, &(e, n, var, age))| {
                    let pos = Vec2::new(f64::from(e), f64::from(n));
                    let var = [1.0, 4.0, 16.0][usize::from(var)];
                    tight(id(k as u32, 0), pos, var, [100, 30, 0][age])
                })
                .collect();
            for rule in CUSTODY_RULES {
                let gated = |v: usize, k: usize| {
                    let t = &picture[k];
                    let d = [truth[v].pos.e - t.est.x[0], truth[v].pos.n - t.est.x[1]];
                    rule.admits(t, 100, DT)
                        .then(|| linalg::mahalanobis2(&d, &t.est.pos_cov()))
                        .flatten()
                        .filter(|&d2| d2 <= CUSTODY_GATE)
                };
                let want = brute_lex(truth.len(), picture.len(), &gated);
                prop_assert_eq!(Evaluator::pairs(rule, 100, DT, &truth, &picture), want, "{:?}", rule);
            }
        }
    }

    /// Controller-mandated (ruling R3): the brief's test set never drives `crowded_swaps` above
    /// zero, though Review Focus 1 promises crowded-swap accounting is tested. Two vehicles 50 m
    /// apart trade identities (a swap while crowded); two vehicles 1 km apart do the same at the
    /// same tick (a swap, but not crowded), showing the two counters track different things.
    #[test]
    fn crowded_swaps_are_counted_separately_from_ordinary_swaps() {
        let mut ev = Evaluator::new(4);
        let v = [
            truth(0.0, 0.0),
            truth(50.0, 0.0),
            truth(2000.0, 0.0),
            truth(3000.0, 0.0),
        ];
        let (a, b, c, d) = (
            Vec2::new(0.0, 0.0),
            Vec2::new(50.0, 0.0),
            Vec2::new(2000.0, 0.0),
            Vec2::new(3000.0, 0.0),
        );
        ev.update(
            1,
            DT,
            &v,
            &[
                track(id(1, 0), a, Vec2::ZERO, 1),
                track(id(2, 0), b, Vec2::ZERO, 1),
                track(id(3, 0), c, Vec2::ZERO, 1),
                track(id(4, 0), d, Vec2::ZERO, 1),
            ],
            &[true; 4],
        );
        // Both pairs trade identities: vehicles 0 and 1 (50 m apart, crowded) and vehicles 2
        // and 3 (1 km apart, not crowded).
        ev.update(
            2,
            DT,
            &v,
            &[
                track(id(1, 0), b, Vec2::ZERO, 2),
                track(id(2, 0), a, Vec2::ZERO, 2),
                track(id(3, 0), d, Vec2::ZERO, 2),
                track(id(4, 0), c, Vec2::ZERO, 2),
            ],
            &[true; 4],
        );
        let s = ev.summary(DT);
        assert_eq!((s.vehicles[0].swaps, s.vehicles[0].crowded_swaps), (1, 1));
        assert_eq!((s.vehicles[1].swaps, s.vehicles[1].crowded_swaps), (1, 1));
        assert_eq!((s.vehicles[2].swaps, s.vehicles[2].crowded_swaps), (1, 0));
        assert_eq!((s.vehicles[3].swaps, s.vehicles[3].crowded_swaps), (1, 0));
        assert_eq!((s.swaps, s.crowded_swaps), (4, 2));
    }

    #[test]
    fn churn_counts_flips_chains_and_fast_transfers_per_track() {
        let (t1, t2) = (TrackId { origin: 1, seq: 0 }, TrackId { origin: 2, seq: 0 });
        let mut c = Churn::default();
        for (tick, track, from, to) in [
            (100, t1, 3, 4),
            (200, t1, 4, 3),
            (250, t1, 3, 4),
            (255, t1, 4, 5),
            (255, t1, 4, 6),
            (1000, t2, 7, 8),
            (1700, t1, 6, 4),
        ] {
            c.transfer(tick, track, from, to);
        }
        let s = c.summary(6000, DT);
        assert_eq!(
            (
                s.transfers,
                s.rapid,
                s.sub_second,
                s.same_tick,
                s.flips,
                s.chains
            ),
            (7, 4, 1, 1, 2, 1)
        );
        assert_eq!(s.per_held_vehicle_minute, Some(0.7));
    }

    #[test]
    fn churn_keeps_each_tracks_history_apart() {
        // Two tracks' transfers interleave. Each flip is found against its own track's previous
        // transfer: one key for both tracks would find no flip, and one more rapid transfer.
        let (t1, t2) = (id(1, 0), id(2, 0));
        let mut c = Churn::default();
        for (tick, track, from, to) in [
            (100, t1, 3, 4),
            (150, t2, 5, 6),
            (200, t1, 4, 3),
            (250, t2, 6, 5),
        ] {
            c.transfer(tick, track, from, to);
        }
        let s = c.summary(0, DT);
        assert_eq!((s.transfers, s.rapid, s.flips), (4, 2, 2));
        assert_eq!(s.per_held_vehicle_minute, None);
    }

    #[test]
    fn churn_windows_hold_a_flip_at_300_ticks_but_not_301_and_exclude_their_other_bounds() {
        // One track per boundary: transferred at tick 1000, then again `gap` ticks later, back to
        // its first holder (`back`) or on to a third drone.
        let cases = [
            (1, SUB_SECOND_TICKS - 1, false),
            (2, SUB_SECOND_TICKS, false),
            (3, FLIP_TICKS, true),
            (4, FLIP_TICKS + 1, true),
            (5, RAPID_TICKS - 1, false),
            (6, RAPID_TICKS, false),
        ];
        let mut c = Churn::default();
        for &(t, _, _) in &cases {
            c.transfer(1000, id(t, 0), 3, 4);
        }
        for &(t, gap, back) in &cases {
            c.transfer(1000 + gap, id(t, 0), 4, if back { 3 } else { 5 });
        }
        let s = c.summary(0, DT);
        // Sub-second: 9 ticks, not 10. Flip: 300 ticks, not 301. Rapid: every gap but 600.
        assert_eq!(
            (s.sub_second, s.flips, s.rapid, s.same_tick, s.chains),
            (1, 1, 5, 0, 0)
        );
    }

    /// Gaps between transfers, dense around every window's bound.
    const GAPS: [u64; 12] = [0, 1, 9, 10, 100, 299, 300, 301, 599, 600, 601, 5000];

    /// The counts with no memory limit, as `[transfers, rapid, sub_second, same_tick, flips,
    /// chains]`: each transfer compared with its track's previous one, found by scanning back
    /// through every earlier transfer.
    fn unpruned_counts(transfers: &[(u64, TrackId, NodeId, NodeId)]) -> [u64; 6] {
        let mut runs = vec![1u32; transfers.len()];
        let mut n = [0u64; 6];
        for (i, &(tick, track, from, to)) in transfers.iter().enumerate() {
            n[0] += 1;
            let Some(j) = (0..i).rev().find(|&j| transfers[j].1 == track) else {
                continue;
            };
            let (at, _, a, b) = transfers[j];
            let gap = tick - at;
            n[1] += u64::from(gap < RAPID_TICKS);
            n[2] += u64::from(gap > 0 && gap < SUB_SECOND_TICKS);
            n[3] += u64::from(gap == 0);
            if gap <= FLIP_TICKS && a == to && b == from {
                runs[i] = runs[j] + 1;
                n[4] += 1;
                n[5] += u64::from(runs[i] == 3);
            }
        }
        n
    }

    proptest! {
        #[test]
        fn forgetting_old_transfers_changes_no_churn_count(
            steps in prop::collection::vec((0..GAPS.len(), 0u32..4, 1u32..5, 1u32..5), 1..300),
        ) {
            let mut tick = 0;
            let mut transfers = Vec::new();
            for (g, t, from, to) in steps {
                tick += GAPS[g];
                transfers.push((tick, id(t, 0), from, to));
            }
            let mut c = Churn::default();
            for &(tick, track, from, to) in &transfers {
                c.transfer(tick, track, from, to);
            }
            let s = c.summary(0, DT);
            prop_assert_eq!(
                [s.transfers, s.rapid, s.sub_second, s.same_tick, s.flips, s.chains],
                unpruned_counts(&transfers)
            );
            // Only tracks transferred within `MEMORY_TICKS` of the latest transfer are remembered.
            prop_assert!(c.last.values().all(|&(at, ..)| tick - at < MEMORY_TICKS), "{:?}", c.last);
        }

        #[test]
        fn forgetting_old_transfers_changes_no_churn_count_across_renames(
            steps in prop::collection::vec(
                (0u8..4, 0..GAPS.len(), 0u32..4, 0u32..4, 1u32..5, 1u32..5),
                1..300,
            ),
        ) {
            // One step in four renames a track (to another of the four, which may have history).
            let mut tick = 0;
            let mut ops = Vec::new();
            for (kind, g, t, u, from, to) in steps {
                if kind == 0 {
                    if t != u {
                        ops.push(Op::Rename(id(t, 0), id(u, 0)));
                    }
                } else {
                    tick += GAPS[g];
                    ops.push(Op::Transfer(tick, id(t, 0), from, to));
                }
            }
            let mut c = Churn::default();
            for op in &ops {
                match *op {
                    Op::Transfer(tick, track, from, to) => c.transfer(tick, track, from, to),
                    Op::Rename(old, new) => c.rename(old, new),
                }
            }
            let s = c.summary(0, DT);
            prop_assert_eq!(
                [s.transfers, s.rapid, s.sub_second, s.same_tick, s.flips, s.chains],
                never_forgetting(&ops)
            );
        }
    }

    #[derive(Clone, Copy, Debug)]
    enum Op {
        Transfer(u64, TrackId, NodeId, NodeId),
        Rename(TrackId, TrackId),
    }

    /// The counts, as `unpruned_counts` orders them, from a model that never forgets: one record
    /// per track, moved by each rename. On a merge the record with the later tick stays, and at
    /// equal ticks the one the lower identity held.
    fn never_forgetting(ops: &[Op]) -> [u64; 6] {
        let mut last: BTreeMap<TrackId, (u64, NodeId, NodeId, u32)> = BTreeMap::new();
        let mut n = [0u64; 6];
        for op in ops {
            match *op {
                Op::Rename(old, new) => {
                    if let Some(moved) = last.remove(&old)
                        && last.get(&new).is_none_or(|k| (k.0, old) <= (moved.0, new))
                    {
                        last.insert(new, moved);
                    }
                }
                Op::Transfer(tick, track, from, to) => {
                    n[0] += 1;
                    let mut run = 1;
                    if let Some(&(at, a, b, prev)) = last.get(&track) {
                        let gap = tick - at;
                        n[1] += u64::from(gap < RAPID_TICKS);
                        n[2] += u64::from(gap > 0 && gap < SUB_SECOND_TICKS);
                        n[3] += u64::from(gap == 0);
                        if gap <= FLIP_TICKS && a == to && b == from {
                            run = prev + 1;
                            n[4] += 1;
                            n[5] += u64::from(run == 3);
                        }
                    }
                    last.insert(track, (tick, from, to, run));
                }
            }
        }
        n
    }

    #[test]
    fn churn_follows_a_rename_between_a_transfer_and_its_reverse() {
        // The Codex review's case: D1 → D2 on T7.1 at tick 100; the operator picture renames T7.1
        // to T3.4 at 150; D2 → D1 on T3.4 at 200. That is one flip and one rapid transfer, as it
        // would be with no rename, and the old identity keeps no history.
        let mut c = Churn::default();
        c.transfer(100, id(7, 1), 1, 2);
        c.rename(id(7, 1), id(3, 4));
        c.transfer(200, id(3, 4), 2, 1);
        let s = c.summary(0, DT);
        assert_eq!((s.transfers, s.rapid, s.flips), (2, 1, 1));
        assert_eq!(c.last.keys().copied().collect::<Vec<_>>(), vec![id(3, 4)]);
    }

    #[test]
    fn a_churn_merge_keeps_the_more_recent_record_and_at_a_tie_the_lower_identitys() {
        // `old` and `new` each have a record, `(tick, from, to)`, when `old` is renamed `new`;
        // then a transfer on `new` at tick 200 reverses `back`. It is a flip only if the record
        // it reverses is the one the merge kept.
        let (low, high) = (id(1, 0), id(2, 0));
        let flips = |old: TrackId,
                     old_rec: (u64, u32, u32),
                     new: TrackId,
                     new_rec: (u64, u32, u32),
                     back: (u32, u32)| {
            let mut c = Churn::default();
            let mut recs = [(old_rec, old), (new_rec, new)];
            recs.sort_by_key(|((tick, ..), _)| *tick);
            for ((tick, from, to), track) in recs {
                c.transfer(tick, track, from, to);
            }
            c.rename(old, new);
            c.transfer(200, new, back.0, back.1);
            c.summary(0, DT).flips
        };
        // The moved record is the more recent: it replaces the kept identity's.
        assert_eq!(flips(low, (150, 1, 2), high, (100, 3, 4), (2, 1)), 1);
        assert_eq!(flips(low, (150, 1, 2), high, (100, 3, 4), (4, 3)), 0);
        // The kept identity's record is the more recent: it stays.
        assert_eq!(flips(low, (100, 1, 2), high, (150, 3, 4), (4, 3)), 1);
        assert_eq!(flips(low, (100, 1, 2), high, (150, 3, 4), (2, 1)), 0);
        // Equal ticks: the lower identity's record stays, whichever way the rename goes.
        assert_eq!(flips(low, (100, 1, 2), high, (100, 3, 4), (2, 1)), 1);
        assert_eq!(flips(low, (100, 1, 2), high, (100, 3, 4), (4, 3)), 0);
        assert_eq!(flips(high, (100, 3, 4), low, (100, 1, 2), (2, 1)), 1);
        assert_eq!(flips(high, (100, 3, 4), low, (100, 1, 2), (4, 3)), 0);
    }

    #[test]
    fn a_churn_rename_chain_folds_to_its_final_identity_in_emission_order() {
        let (t1, t2, t3) = (id(1, 0), id(2, 0), id(3, 0));
        // T1 → T2, then T2 → T3, in one step: T1's record ends at T3.
        let mut c = Churn::default();
        c.transfer(100, t1, 1, 2);
        c.rename(t1, t2);
        c.rename(t2, t3);
        assert_eq!(c.last.keys().copied().collect::<Vec<_>>(), vec![t3]);
        c.transfer(200, t3, 2, 1);
        assert_eq!(c.summary(0, DT).flips, 1);
        // The same renames emitted the other way round: T1's record stops at T2.
        let mut c = Churn::default();
        c.transfer(100, t1, 1, 2);
        c.rename(t2, t3);
        c.rename(t1, t2);
        assert_eq!(c.last.keys().copied().collect::<Vec<_>>(), vec![t2]);
    }

    #[test]
    fn age_counts_give_the_mean_the_95th_percentile_and_the_max() {
        let mut a = AgeCounts::default();
        for t in 1..=100 {
            a.add(t);
        }
        let s = a.summary(DT);
        assert_eq!(s.samples, 100);
        assert!((s.mean_s.unwrap() - 5.05).abs() < 1e-12);
        assert_eq!((s.p95_s, s.max_s), (Some(9.5), Some(10.0)));
        a.add(5000);
        assert_eq!(a.summary(DT).max_s, Some(500.0));
        let mut late = AgeCounts::default();
        late.add(AOI_CAP_TICKS);
        assert_eq!(
            late.summary(DT).p95_s,
            None,
            "at or past the cap it is no percentile"
        );
        assert_eq!(AgeCounts::default().summary(DT).mean_s, None);
        // The mean stays exact past the cap: it is the exact sum's, not the capped bins'.
        let mut a = AgeCounts::default();
        a.add(1);
        a.add(5000);
        assert_eq!(a.summary(1.0).mean_s, Some(2500.5));
    }

    #[test]
    fn ages_read_in_seconds_as_ticks_over_the_tick_rate_in_one_rounding() {
        // 6 ticks is 0.6 s, not 6 × 0.1 = 0.6000000000000001.
        let mut a = AgeCounts::default();
        a.add(6);
        let s = a.summary(DT);
        assert_eq!(
            (s.mean_s, s.p95_s, s.max_s),
            (Some(0.6), Some(0.6), Some(0.6))
        );
        // The mean divides the sum by the samples times the tick rate at once: 5 ticks over 3
        // samples is 5/30 s, the double nearest 1/6, not (5/3)/10, a double further from it.
        let mut a = AgeCounts::default();
        [1, 2, 2].iter().for_each(|&t| a.add(t));
        assert_eq!(a.summary(DT).mean_s, Some(5.0 / 30.0));
    }

    #[test]
    fn past_the_cap_the_percentile_gives_way_to_a_count_of_the_samples_there() {
        // 95 fresh samples and 5 at or past the cap (5 %): the percentile is still reported.
        let mut a = AgeCounts::default();
        (0..95).for_each(|_| a.add(10));
        [AOI_CAP_TICKS, AOI_CAP_TICKS, 700, 700, 5000]
            .iter()
            .for_each(|&t| a.add(t));
        let s = a.summary(1.0);
        assert_eq!((s.samples, s.past_cap, s.p95_s), (100, 5, Some(10.0)));
        // One more past the cap, 6 of 101, more than ⌊0.05 · 101⌋ = 5: the percentile is at least
        // 60 s, so it is not reported, and `past_cap` says how many samples are there.
        a.add(AOI_CAP_TICKS + 1);
        let s = a.summary(1.0);
        assert_eq!(
            (s.samples, s.past_cap, s.p95_s, s.max_s),
            (101, 6, None, Some(5000.0))
        );
        // Just below the cap is not past it; no samples, none past it.
        let mut b = AgeCounts::default();
        b.add(AOI_CAP_TICKS - 1);
        assert_eq!(b.summary(1.0).past_cap, 0);
        assert_eq!(AgeCounts::default().summary(1.0).past_cap, 0);
    }

    #[test]
    fn picture_age_samples_each_track_and_drone_and_mesh_contact_counts_drone_ticks_heard() {
        let mut ev = Evaluator::new(1);
        let s = ev.summary(DT);
        assert_eq!((s.mesh_contact, s.picture_age.track.samples), (None, 0));
        assert_eq!(s.custody_by_10s, Vec::<f64>::new());
        // At tick 100: tracks last measured 5 and 100 ticks ago; drones heard 3 and 7 ticks ago,
        // one heard by the contact rule.
        let picture = [
            track(id(1, 0), Vec2::new(103.0, 0.0), Vec2::ZERO, 95),
            track(id(2, 0), Vec2::new(5000.0, 0.0), Vec2::ZERO, 0),
        ];
        ev.update(100, DT, &[truth(100.0, 0.0)], &picture, &[false]);
        ev.contact(&[3, 7], 1);
        // At tick 101: a third drone never heard (its age is the tick), and none heard.
        ev.update(101, DT, &[truth(100.0, 0.0)], &picture, &[false]);
        ev.contact(&[4, 8, 101], 0);
        // At 1 s a tick, so that the ages read in whole ticks.
        let s = ev.summary(1.0);
        assert_eq!(s.mesh_contact, Some(0.2));
        let (t, h) = (&s.picture_age.track, &s.picture_age.heartbeat);
        // Track ages 5, 100, 6, 101 ticks; heartbeat ages 3, 7, 4, 8, 101.
        assert_eq!(
            (t.samples, t.mean_s, t.p95_s, t.max_s),
            (4, Some(53.0), Some(101.0), Some(101.0))
        );
        assert_eq!(
            (h.samples, h.mean_s, h.p95_s, h.max_s),
            (5, Some(24.6), Some(101.0), Some(101.0))
        );
        // At 0.1 s a tick, 212 ticks over 4 samples is 5.3 s to the nearest double, not 53 × 0.1.
        assert_eq!(ev.summary(DT).picture_age.track.mean_s, Some(5.3));
        assert_eq!(ev.summary(DT).picture_age.track.max_s, Some(10.1));
        // The 95th percentile is the nearest rank, ⌈0.95·n⌉: the 19th of 20 samples, the 20th of 21.
        let mut a = AgeCounts::default();
        (1..=20).for_each(|t| a.add(t));
        assert_eq!(a.summary(1.0).p95_s, Some(19.0));
        a.add(21);
        assert_eq!(a.summary(1.0).p95_s, Some(20.0));
        // Below the cap the percentile is reported; at or past it, not.
        let mut a = AgeCounts::default();
        a.add(AOI_CAP_TICKS - 1);
        assert_eq!(a.summary(1.0).p95_s, Some((AOI_CAP_TICKS - 1) as f64));
        a.add(AOI_CAP_TICKS + 1);
        assert_eq!(a.summary(1.0).p95_s, None);
        assert_eq!(a.summary(1.0).max_s, Some((AOI_CAP_TICKS + 1) as f64));
    }

    #[test]
    fn custody_over_time_bins_from_tick_one_and_the_last_bin_covers_the_ticks_run() {
        // One vehicle, held on ticks 1–100, 151–160, 201–225 and 301, and not otherwise. Bin b
        // covers ticks 100·b + 1 to 100·(b + 1).
        let mut ev = Evaluator::new(1);
        let v = [truth(100.0, 0.0)];
        let step = |ev: &mut Evaluator, tick: u64| {
            let held = [1..=100, 151..=160, 201..=225, 301..=301]
                .iter()
                .any(|r| r.contains(&tick));
            let at = if held { 100.0 } else { 5000.0 };
            let picture = [track(id(1, 0), Vec2::new(at, 0.0), Vec2::ZERO, tick)];
            ev.update(tick, DT, &v, &picture, &[false]);
        };
        (1..=250).for_each(|t| step(&mut ev, t));
        // The third bin has run 50 ticks, 25 of them held.
        assert_eq!(ev.summary(DT).custody_by_10s, vec![1.0, 0.1, 0.5]);
        (251..=301).for_each(|t| step(&mut ev, t));
        // Tick 301 opens a fourth bin of one tick, held.
        assert_eq!(ev.summary(DT).custody_by_10s, vec![1.0, 0.1, 0.25, 1.0]);
    }

    #[test]
    fn custody_over_time_follows_the_custody_rule_not_the_gate() {
        // On the vehicle and inside its 3σ gate throughout, but last measured at tick 0: older than
        // CUSTODY_RULE's 5 s after tick 50.
        let mut ev = Evaluator::new(1);
        let v = [truth(100.0, 0.0)];
        for t in 1..=100u64 {
            let picture = [track(id(1, 0), Vec2::new(100.0, 0.0), Vec2::ZERO, 0)];
            ev.update(t, DT, &v, &picture, &[false]);
        }
        let s = ev.summary(DT);
        assert_eq!(s.custody_by_10s, vec![s.custody_fraction]);
        assert_eq!(s.custody_by_10s, vec![0.5]);
    }

    #[test]
    fn the_churn_memory_survives_a_snapshot_between_a_rename_and_the_reverse() {
        // The evaluator round-trips through postcard, as it does in a snapshot's state, after the
        // rename and before the reverse transfer. The restored count finds the flip.
        let mut ev = Evaluator::new(0);
        ev.transfer(100, id(7, 1), 1, 2);
        ev.rename(id(7, 1), id(3, 4));
        let mut restored: Evaluator =
            postcard::from_bytes(&postcard::to_allocvec(&ev).unwrap()).unwrap();
        assert_eq!(restored, ev);
        for e in [&mut ev, &mut restored] {
            e.transfer(200, id(3, 4), 2, 1);
        }
        let c = restored.summary(DT).churn;
        assert_eq!(c, ev.summary(DT).churn);
        assert_eq!((c.transfers, c.rapid, c.flips), (2, 1, 1));
    }
}
