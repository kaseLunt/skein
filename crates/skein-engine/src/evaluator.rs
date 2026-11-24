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
//!
//! Identity (M2 spec §13's duplicate custody; design note `2026-11-24-identity-under-scarcity`): after every tick it
//! also reads, against the truth, which true vehicle each drone on duty stands on (`identity`) and which each drone's
//! tracks stand for (`names`), and counts duplicate custody, custodians beyond a vehicle's slots, vehicles with no
//! drone on duty, and names that diverge between drones (`IdentitySummary` defines each). Integer counts in the state,
//! as the others are. And it sets each claim a drone's round resolved to one of its own tracks (M2 spec §5.2) against
//! the vehicle the claimant held (`claims`, `resolutions`; `ResolutionSummary`).

use serde::{Deserialize, Serialize};
use skein_autonomy::Track;
use skein_autonomy::track::assign::assign;
use skein_model::geom::Vec2;
use skein_model::linalg;
use skein_model::msg::{Held, NodeId, SlotId, TrackId};
use skein_model::stats::mean_bounds_95;
use skein_model::view::{Resolution, Resolved};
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

/// An estimate stands for the true vehicle nearest it when that vehicle is at most this far from it, m (M2 spec §13,
/// duplicate custody's attribution; M1b's `custody_quality` measured with the same 50 m).
pub const ON_VEHICLE_M: f64 = 50.0;
/// An episode is over 30 s when it lasts more than this many ticks (M2 spec §13): one of 300 ticks is not, one of 301
/// is.
pub const LONG_EPISODE_TICKS: u64 = 300;
const _: () = assert!(LONG_EPISODE_TICKS as f64 * crate::DT == 30.0);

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
    /// Of `transfers`, those whose taker displaced a claim under another name (`from_another_name`).
    from_another_name: u64,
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

    /// Count the transfer just accounted as one from a claim under another name (`displaced_another_name`). It
    /// touches no other count, and no track's history.
    pub fn from_another_name(&mut self) {
        self.from_another_name += 1;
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
            transfers_from_another_name: self.from_another_name,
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
///
/// `transfers_from_another_name` is the part of `transfers` in which the claim the taker displaced named another
/// track than the taker's own for the slot (`displaced_another_name`). Before claims carried position such a take
/// was a plain win, the taker having read no claim on its slot, and no transfer: so this much of the count is
/// vehicles taken from a holder the taker would not have known it was displacing. Reported, and read by no gate.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ChurnSummary {
    pub transfers: u64,
    pub transfers_from_another_name: u64,
    pub per_held_vehicle_minute: Option<f64>,
    pub rapid: u64,
    pub sub_second: u64,
    pub same_tick: u64,
    pub flips: u64,
    pub chains: u64,
}

/// Whether a drone that took `slot` from `from` displaced a claim under another name: among the claims its round read
/// (`Intents::resolutions`), `from`'s was resolved to the track of the slot taken, and names another track than that.
/// The taker's own slot bears its own name for the track, so this is a take from a teammate that held the vehicle
/// under a name of its own.
///
/// It reads what the round exposes and nothing else. Under an order (the central arm) the holder displaced is the
/// one the station named, which is no claim: such a take counts when the taker's round also read that holder's own
/// claim onto the slot, and not otherwise.
pub fn displaced_another_name(resolutions: &[Resolution], from: NodeId, slot: SlotId) -> bool {
    (resolutions.iter())
        .any(|r| r.holder == from && r.to == Resolved::Track(slot.track) && r.named != slot.track)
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
    /// Duplicate custody and the counts beside it (`identity`, `names`).
    identity: Identity,
}

/// Episodes of one condition, vehicle by vehicle (M2 spec §13): an episode is a maximal run of consecutive ticks on
/// which the condition holds of one vehicle, and one still open when the run ends ends there. Integer counts only, so
/// a snapshot taken inside an episode resumes it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
struct Episodes {
    /// Per vehicle, the ticks its open episode has lasted; 0 while none is open.
    open: Vec<u64>,
    /// Over the episodes that have ended: how many and their ticks, those of more than `LONG_EPISODE_TICKS` and their
    /// ticks, and the longest.
    ended: u64,
    ticks: u64,
    long: u64,
    long_ticks: u64,
    longest: u64,
}

impl Episodes {
    /// Account one tick of vehicle `v`, on which the condition `holds` or does not.
    fn tick(&mut self, v: usize, holds: bool) {
        if holds {
            self.open[v] += 1;
        } else {
            let run = std::mem::take(&mut self.open[v]);
            self.end(run);
        }
    }

    /// Account an episode of `run` ticks as ended; none when `run` is 0.
    fn end(&mut self, run: u64) {
        if run == 0 {
            return;
        }
        self.ended += 1;
        self.ticks += run;
        if run > LONG_EPISODE_TICKS {
            self.long += 1;
            self.long_ticks += run;
        }
        self.longest = self.longest.max(run);
    }

    /// The episodes so far, each one still open ended here (the state is not changed).
    fn summary(&self, dt: f64) -> EpisodeSummary {
        let mut all = self.clone();
        for run in std::mem::take(&mut all.open) {
            all.end(run);
        }
        EpisodeSummary {
            episodes: all.ended,
            vehicle_ticks: all.ticks,
            over_30s: all.long,
            over_30s_vehicle_ticks: all.long_ticks,
            longest_s: all.longest as f64 / (1.0 / dt),
        }
    }
}

/// Duplicate custody's episodes with short gaps bridged (`BridgedSummary`): an episode runs from a vehicle's first
/// duplicated tick to its last, and a gap of fewer than `under` ticks with no duplicate does not end it. Integer
/// counts only, as `Episodes`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
struct Bridged {
    /// A gap of fewer than this many ticks is bridged: one allocation round, as the latest tick gave it.
    under: u64,
    /// Per vehicle, its open episode: the ticks from its first duplicated tick to its latest one, both counted, and
    /// the ticks since that latest one; `(0, 0)` while none is open.
    open: Vec<(u64, u64)>,
    /// Over the episodes that have ended: how many, those of more than `LONG_EPISODE_TICKS` from first to last, and
    /// the longest.
    ended: u64,
    long: u64,
    longest: u64,
}

impl Bridged {
    /// Account one tick of vehicle `v`, duplicated on it or not.
    fn tick(&mut self, v: usize, duplicated: bool) {
        let (span, gap) = self.open[v];
        if duplicated {
            // The gap before it, if any, was short enough to be bridged: it lies inside the episode.
            self.open[v] = (span + gap + 1, 0);
        } else if span > 0 {
            if gap + 1 < self.under {
                self.open[v] = (span, gap + 1);
            } else {
                // The gap has reached a round: the episode ended on its last duplicated tick.
                self.open[v] = (0, 0);
                self.end(span);
            }
        }
    }

    /// Account an episode of `span` ticks from first to last as ended; none when `span` is 0.
    fn end(&mut self, span: u64) {
        if span == 0 {
            return;
        }
        self.ended += 1;
        self.long += u64::from(span > LONG_EPISODE_TICKS);
        self.longest = self.longest.max(span);
    }

    /// The episodes so far, each one still open ended on its latest duplicated tick (the state is not changed).
    fn summary(&self, dt: f64) -> BridgedSummary {
        let mut all = self.clone();
        for (span, _) in std::mem::take(&mut all.open) {
            all.end(span);
        }
        BridgedSummary {
            gaps_under_ticks: self.under,
            episodes: all.ended,
            over_30s: all.long,
            longest_s: all.longest as f64 / (1.0 / dt),
        }
    }
}

/// The identity count's state (`Evaluator::identity`, `Evaluator::names`; `IdentitySummary` defines what is counted).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
struct Identity {
    /// The ticks `identity` has accounted.
    ticks: u64,
    duplicated: Episodes,
    bridged: Bridged,
    unattended: Episodes,
    /// Of `unattended`'s ended episodes, those that began on the first tick, before their vehicle was first attended:
    /// their ticks, and how many of them lasted more than `LONG_EPISODE_TICKS`.
    sought: u64,
    sought_long: u64,
    /// Custodian-ticks beyond their vehicle's slots, and those of them on a vehicle its custodians hold under two or
    /// more identities.
    surplus: u64,
    surplus_two_names: u64,
    /// Drone-ticks on duty, custodian or handing over, beyond their vehicle's slots.
    on_duty_surplus: u64,
    /// The samples `names` has taken. Then, summed over them: the identities that stood for two or more vehicles, and
    /// the samples with at least one; the vehicles that stood under two or more identities, and the samples with at
    /// least one.
    samples: u64,
    shared_names: u64,
    samples_sharing: u64,
    split_vehicles: u64,
    samples_split: u64,
    /// By drone id, its claims on a slot that a teammate may still read: the tick each was made on and the vehicle
    /// its position stood for on that tick, oldest first (`Evaluator::claims`).
    claimed: Vec<Vec<(u64, Option<u32>)>>,
    /// The claims the drones' rounds read, and how each stands against the truth (`Evaluator::resolutions`).
    resolutions: ResolutionSummary,
}

impl Identity {
    /// Make room for `vehicles` vehicles, each with no episode open: an evaluator holds none until its first tick.
    fn size(&mut self, vehicles: usize) {
        if self.unattended.open.len() < vehicles {
            self.duplicated.open.resize(vehicles, 0);
            self.bridged.open.resize(vehicles, (0, 0));
            self.unattended.open.resize(vehicles, 0);
        }
    }

    fn summary(&self, dt: f64) -> IdentitySummary {
        let per = |total: u64, n: u64| if n == 0 { 0.0 } else { total as f64 / n as f64 };
        let unattended = self.unattended.summary(dt);
        // Not yet attended: unattended from the first tick to the latest, so its one episode is as long as the run.
        let never = (self.unattended.open.iter()).filter(|&&run| run > 0 && run == self.ticks);
        // Before a vehicle is first attended: the episodes that ended when one was, and those still open since tick 1.
        let sought = self.sought + never.clone().sum::<u64>();
        let sought_long = self.sought_long
            + never
                .clone()
                .filter(|&&run| run > LONG_EPISODE_TICKS)
                .count() as u64;
        IdentitySummary {
            ticks: self.ticks,
            duplicate_custody: self.duplicated.summary(dt),
            duplicate_custody_bridged: self.bridged.summary(dt),
            surplus_custodians: SurplusSummary {
                mean: per(self.surplus, self.ticks),
                custodian_ticks: self.surplus,
                mean_under_two_names: per(self.surplus_two_names, self.ticks),
                custodian_ticks_under_two_names: self.surplus_two_names,
            },
            on_duty_beyond_slots: OnDutySummary {
                mean: per(self.on_duty_surplus, self.ticks),
                drone_ticks: self.on_duty_surplus,
            },
            unattended_vehicles: UnattendedSummary {
                mean: per(unattended.vehicle_ticks, self.ticks),
                never_attended: never.count() as u64,
                from_first_attended: FromFirstAttended {
                    mean: per(unattended.vehicle_ticks - sought, self.ticks),
                    vehicle_ticks: unattended.vehicle_ticks - sought,
                    over_30s: unattended.over_30s - sought_long,
                },
                episodes: unattended,
            },
            names: NamesSummary {
                samples: self.samples,
                names_on_two_vehicles: NameCount {
                    mean: per(self.shared_names, self.samples),
                    total: self.shared_names,
                    samples_with_any: self.samples_sharing,
                },
                vehicles_under_two_names: NameCount {
                    mean: per(self.split_vehicles, self.samples),
                    total: self.split_vehicles,
                    samples_with_any: self.samples_split,
                },
            },
            resolutions: self.resolutions.clone(),
        }
    }
}

/// The buffers `Evaluator::identity` and `Evaluator::names` fill on each call, kept by the caller so that neither
/// allocates on a tick: the engine holds them beside its other scratch, outside the state and its digest. Nothing is
/// read from what a call before left in them.
#[derive(Clone, Debug, Default)]
pub struct IdentityScratch {
    /// Per vehicle, the drones on duty on it.
    on_duty: Vec<u32>,
    /// Each custodian as (its vehicle, its slot's index, its slot's identity).
    custodians: Vec<(usize, u8, TrackId)>,
    /// Each (identity, vehicle) that some drone's confirmed track joins.
    pairs: Vec<(TrackId, usize)>,
    /// Per vehicle, the identities it stands under.
    names: Vec<u32>,
    /// One drone's confirmed tracks, in identity order, each with the vehicle it stands for.
    stands: Vec<(TrackId, Option<usize>)>,
}

/// Episodes as a run reports them (M2 spec §13): how many and their vehicle-ticks, those over 30 s (more than
/// `LONG_EPISODE_TICKS`) and their vehicle-ticks, and the longest, s. An episode open at the run's end ends there.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct EpisodeSummary {
    pub episodes: u64,
    pub vehicle_ticks: u64,
    pub over_30s: u64,
    pub over_30s_vehicle_ticks: u64,
    pub longest_s: f64,
}

/// Duplicate custody's episodes with every gap of fewer than `gaps_under_ticks` bridged: how many, those of more than
/// `LONG_EPISODE_TICKS` from the first duplicated tick to the last, and the longest so measured, s. A bridged gap's
/// ticks lie inside the episode's length and are not duplicated ticks: the vehicle-ticks are `duplicate_custody`'s.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct BridgedSummary {
    pub gaps_under_ticks: u64,
    pub episodes: u64,
    pub over_30s: u64,
    pub longest_s: f64,
}

/// Custodians beyond their vehicle's slots: per tick the mean number of them, and the custodian-ticks behind it; then
/// the part of both on a vehicle whose custodians hold it under two or more identities.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SurplusSummary {
    pub mean: f64,
    pub custodian_ticks: u64,
    pub mean_under_two_names: f64,
    pub custodian_ticks_under_two_names: u64,
}

/// Drones on duty beyond their vehicle's slots, a drone handing over among them: per tick the mean number of them, and
/// the drone-ticks behind it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct OnDutySummary {
    pub mean: f64,
    pub drone_ticks: u64,
}

/// The part of the unattended vehicle-ticks that falls after a vehicle was first attended: those vehicle-ticks, their
/// mean per tick over the run's ticks (the denominator of `UnattendedSummary::mean`, which is this and the part
/// before), and the episodes of them that last over 30 s.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct FromFirstAttended {
    pub mean: f64,
    pub vehicle_ticks: u64,
    pub over_30s: u64,
}

/// Vehicles with no drone on duty: per tick the mean number of them, the vehicles with none on any tick of the run,
/// the part of both after a vehicle was first attended, and the episodes, whose vehicle-ticks are the mean's.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct UnattendedSummary {
    pub mean: f64,
    pub never_attended: u64,
    pub from_first_attended: FromFirstAttended,
    pub episodes: EpisodeSummary,
}

/// One count of `names`: per sample its mean, its total over the samples, and the samples on which it was not zero.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NameCount {
    pub mean: f64,
    pub total: u64,
    pub samples_with_any: u64,
}

/// The names the drones' tracks stand under, against the truth, one sample a tick. Every tick, where the team's watch
/// is sampled once a second: a sample is one pass over the drones' tracks with no association to solve, and the
/// whole identity count, this the most of it, adds about 0.03 ms to a browser's tick of 2.0 ms
/// (`docs/perf/identity/wasm-tick.json` beside `wasm-tick-before.json`, measured in one session).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NamesSummary {
    pub samples: u64,
    pub names_on_two_vehicles: NameCount,
    pub vehicles_under_two_names: NameCount,
}

/// One reading of the claims the drones' rounds read, each set against the truth. The claimant's vehicle is the one
/// its claim's position stood for on the tick the claim was made. A claim is
/// - *right* when it is read as on a track of the reader's that stands for that vehicle now: `right_same_name` where
///   that track bears the claim's own identity, `right_other_name` where it bears another;
/// - *wrong* when it is read as on a track of the reader's that stands for another vehicle, split likewise;
/// - *missed* when it is read as on no track of the reader's while the reader holds a confirmed track that stands
///   for that vehicle;
/// - *unresolved*, rightly, when it is read as on none and the reader holds no such track.
///
/// Counted apart, and in none of those: `claimant_on_no_vehicle`, a claim whose position stood for no vehicle when
/// it was made; and `track_on_no_vehicle`, a claim read as on a track of the reader's that stands for none now.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ResolutionCounts {
    pub right_same_name: u64,
    pub right_other_name: u64,
    pub wrong_same_name: u64,
    pub wrong_other_name: u64,
    pub missed: u64,
    pub unresolved: u64,
    pub claimant_on_no_vehicle: u64,
    pub track_on_no_vehicle: u64,
}

/// How one claim stands in one reading (`ResolutionCounts`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Standing {
    Right { same_name: bool },
    Wrong { same_name: bool },
    Missed,
    Unresolved,
    ClaimantOnNoVehicle,
    TrackOnNoVehicle,
}

impl ResolutionCounts {
    /// These counts and `other`'s, added figure by figure.
    pub fn plus(&self, other: &Self) -> Self {
        Self {
            right_same_name: self.right_same_name + other.right_same_name,
            right_other_name: self.right_other_name + other.right_other_name,
            wrong_same_name: self.wrong_same_name + other.wrong_same_name,
            wrong_other_name: self.wrong_other_name + other.wrong_other_name,
            missed: self.missed + other.missed,
            unresolved: self.unresolved + other.unresolved,
            claimant_on_no_vehicle: self.claimant_on_no_vehicle + other.claimant_on_no_vehicle,
            track_on_no_vehicle: self.track_on_no_vehicle + other.track_on_no_vehicle,
        }
    }

    fn count(&mut self, standing: Standing) {
        *match standing {
            Standing::Right { same_name: true } => &mut self.right_same_name,
            Standing::Right { same_name: false } => &mut self.right_other_name,
            Standing::Wrong { same_name: true } => &mut self.wrong_same_name,
            Standing::Wrong { same_name: false } => &mut self.wrong_other_name,
            Standing::Missed => &mut self.missed,
            Standing::Unresolved => &mut self.unresolved,
            Standing::ClaimantOnNoVehicle => &mut self.claimant_on_no_vehicle,
            Standing::TrackOnNoVehicle => &mut self.track_on_no_vehicle,
        } += 1;
    }
}

/// The claims the drones' allocation rounds read, against the truth (M2 spec §5.2's misresolutions; design note
/// `2026-11-24-identity-under-scarcity`, its addendum's rule for the constants). `read` counts each claim of another
/// drone's on a slot that a drone's round resolved, once for each round that read it.
/// - `by_rule`: the claim as the round read it, resolved by position and name to one of the reader's confirmed
///   tracks, or to none.
/// - `by_name`: the same claim as it was read before claims carried position, in the same run: on the reader's
///   confirmed track of the claim's own identity, if it holds one, and on none otherwise. It moves no decision.
/// - `set_against_none_missed` and `set_against_none_unresolved`: of `by_rule`'s missed and unresolved claims, those
///   set against none of the reader's slots because the reader holds a track of the claim's name and the claim fell
///   outside its gate. The rest of the two stand under their own name.
/// - `claims_not_kept`: claims read whose claimant's vehicle was not kept, which are in neither reading. None in a
///   run from its first tick: a claim is kept while a round may read it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ResolutionSummary {
    pub read: u64,
    pub by_rule: ResolutionCounts,
    pub by_name: ResolutionCounts,
    pub set_against_none_missed: u64,
    pub set_against_none_unresolved: u64,
    pub claims_not_kept: u64,
}

impl ResolutionSummary {
    /// This summary and `other`'s, added figure by figure: several runs' claims as one count.
    pub fn plus(&self, other: &Self) -> Self {
        Self {
            read: self.read + other.read,
            by_rule: self.by_rule.plus(&other.by_rule),
            by_name: self.by_name.plus(&other.by_name),
            set_against_none_missed: self.set_against_none_missed + other.set_against_none_missed,
            set_against_none_unresolved: self.set_against_none_unresolved
                + other.set_against_none_unresolved,
            claims_not_kept: self.claims_not_kept + other.claims_not_kept,
        }
    }
}

/// Duplicate custody and the counts beside it, against the truth, on the state at the end of each tick. Every one
/// reads a drone's own state and the true vehicles' positions, and nothing reads them back. Every one runs from the
/// first tick, so a run's figures hold its opening search with the rest.
///
/// **Standing for a vehicle.** An estimate stands for vehicle v when v is the true vehicle nearest its position
/// (horizontal distance, ties to the lower vehicle id) and at most `ON_VEHICLE_M` (50 m) from it. An estimate farther
/// than that from every vehicle stands for none. The vehicle is found afresh on every tick, with no memory of the
/// tick before: while two vehicles pass each other an estimate can stand for one and then the other, and two
/// vehicles dwelling at one road node stand at one point, where every estimate stands for the lower id.
///
/// **On duty** (M2 spec §13). A drone is on duty on v when its duty is custody or hand-over of a slot of a track, it
/// holds an estimate of that track under the slot's identity, and that estimate stands for v. It is a *custodian* of v
/// on the slot's index when the duty is custody: a drone handing over is on duty and is no custodian.
///
/// **A vehicle's slots.** Two where the operator's intent as the station holds it gives the vehicle's true position
/// an area of at least `custody.high_priority`, and one otherwise (`Sim` hands them in). A track the operator sets to
/// high priority has a second slot by its identity, which the truth cannot give to a vehicle: while such an order
/// stands, the drone on that slot counts as one beyond the vehicle's slots.
///
/// - `duplicate_custody`: v is duplicated on a tick when two or more of its custodians share a slot index, under one
///   identity or under several. Its episodes are the spec's, and `over_30s` is the spec's gate figure. Two custodians
///   on slots 0 and 1 of one vehicle are not a duplicate, and neither is a custodian beside a drone handing over.
/// - `duplicate_custody_bridged`: the same duplicated ticks, as episodes that a gap of less than one allocation round
///   (`custody.round_period_s`, in ticks) does not end. One duplicate that a tick of hand-over cuts in two is one
///   episode here. A gap of a round or more ends the episode here as it does in `duplicate_custody`: a slot let go
///   and taken again comes back a round or more later, and a pass can hold the mapping on the other vehicle for
///   seconds. Neither of those lowers the duplicated vehicle-ticks or `on_duty_beyond_slots`.
/// - `surplus_custodians`: per tick, the sum over vehicles of its custodians less its slots, where that is positive:
///   the custodians, and no drone handing over. `under_two_names` is the part on a vehicle whose custodians' slots
///   name two or more identities, which the auction, reading a claim by its identity, takes for two vehicles. It is
///   an upper bound on what the names cost: it takes all the surplus of such a vehicle, a second custodian under one
///   of the names with it.
/// - `on_duty_beyond_slots`: per tick, the sum over vehicles of the drones on duty on it less its slots, where that
///   is positive: the drones on a vehicle whose slots are already filled, a drone handing over among them. Two
///   drones that take turns on one vehicle, each handing over to the other, are in this figure and in neither above.
/// - `unattended_vehicles`: v is unattended on a tick when no drone is on duty on it, custodian or handing over.
///   `never_attended` counts the vehicles unattended on every tick so far. Most of the figure is the search: a
///   vehicle not yet found is unattended. `from_first_attended` is the part after a vehicle's first attended tick,
///   which is what rises when drones leave the vehicles they hold.
/// - `names`, over every drone's confirmed tracks that stand for a vehicle, each (identity, vehicle) pair once:
///   `names_on_two_vehicles` counts the identities that stand for two or more vehicles, which is always at two
///   drones, a drone holding one track under one identity; `vehicles_under_two_names` counts the vehicles that stand
///   under two or more identities.
/// - `resolutions`: each claim a drone's round read, by what it was resolved to and by what its name alone gives
///   (`ResolutionSummary`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct IdentitySummary {
    /// The ticks counted: the denominator of each per-tick mean.
    pub ticks: u64,
    pub duplicate_custody: EpisodeSummary,
    pub duplicate_custody_bridged: BridgedSummary,
    pub surplus_custodians: SurplusSummary,
    pub on_duty_beyond_slots: OnDutySummary,
    pub unattended_vehicles: UnattendedSummary,
    pub names: NamesSummary,
    pub resolutions: ResolutionSummary,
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

    /// The true vehicle an estimate at `pos` stands for (`IdentitySummary`): the nearest, when it is at most
    /// `ON_VEHICLE_M` away.
    fn vehicle_at(truth: &[VehicleTruth], pos: Vec2) -> Option<usize> {
        Self::nearest_vehicle(truth, pos).filter(|&v| (truth[v].pos - pos).norm() <= ON_VEHICLE_M)
    }

    pub fn vehicles(&self) -> &[VehicleRecord] {
        &self.vehicles
    }

    /// Account a custody transfer: every `EventKind::Custody` with a displaced holder that the engine's display events
    /// derive, whether or not the station heard the winner. The operator's log leaves out the wins of drones the station
    /// does not hear, after this count has seen them (U10, H-1). `another_name` says that the taker displaced a claim
    /// under another name than its own for the slot (`displaced_another_name`), which is counted beside the transfers
    /// and changes no other count.
    pub fn transfer(
        &mut self,
        tick: u64,
        track: TrackId,
        from: NodeId,
        to: NodeId,
        another_name: bool,
    ) {
        self.churn.transfer(tick, track, from, to);
        if another_name {
            self.churn.from_another_name();
        }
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

    /// Account one tick of duplicate custody, the drones beyond a vehicle's slots and the vehicles with no drone on
    /// duty (`IdentitySummary`).
    /// - `on_duty` holds, for each drone whose duty is custody or hand-over and that holds a track under its slot's
    ///   identity, that slot with the drone's own estimate of the track's position, as its heartbeat would report it.
    /// - `slots[v]` is how many custody slots vehicle `v` has by the truth.
    /// - `round_ticks` is one allocation round: a gap of fewer ticks does not end a bridged episode.
    pub fn identity(
        &mut self,
        scratch: &mut IdentityScratch,
        truth: &[VehicleTruth],
        slots: &[u8],
        on_duty: &[Held],
        round_ticks: u64,
    ) {
        debug_assert_eq!(truth.len(), slots.len(), "one slot count for each vehicle");
        let count = &mut self.identity;
        count.size(truth.len());
        count.ticks += 1;
        count.bridged.under = round_ticks;
        let IdentityScratch {
            on_duty: on,
            custodians,
            ..
        } = scratch;
        on.clear();
        on.resize(truth.len(), 0);
        custodians.clear();
        for held in on_duty {
            let Some(v) = Self::vehicle_at(truth, held.pos) else {
                continue;
            };
            on[v] += 1;
            if !held.handover {
                custodians.push((v, held.slot.index, held.slot.track));
            }
        }
        // By vehicle, and within a vehicle by slot index: custodians that share an index are neighbours.
        custodians.sort_unstable();
        let mut rest = custodians.as_slice();
        for (v, &drones) in on.iter().enumerate() {
            let (holding, later) = rest.split_at(rest.iter().take_while(|c| c.0 == v).count());
            rest = later;
            let duplicated = holding.windows(2).any(|w| w[0].1 == w[1].1);
            count.duplicated.tick(v, duplicated);
            count.bridged.tick(v, duplicated);
            // A vehicle unattended on every tick before this one is attended for the first time: the episode that ends
            // here is its search's.
            let sought = count.unattended.open[v];
            if drones > 0 && sought > 0 && sought + 1 == count.ticks {
                count.sought += sought;
                count.sought_long += u64::from(sought > LONG_EPISODE_TICKS);
            }
            count.unattended.tick(v, drones == 0);
            let slots = u64::from(slots[v]);
            let surplus = (holding.len() as u64).saturating_sub(slots);
            count.surplus += surplus;
            if holding.iter().any(|c| c.2 != holding[0].2) {
                count.surplus_two_names += surplus;
            }
            count.on_duty_surplus += u64::from(drones).saturating_sub(slots);
        }
    }

    /// Account one tick's sample of the names the drones' tracks stand under (`IdentitySummary`'s `names`). `drones`
    /// gives each drone's own tracks, as its tracker keeps them.
    pub fn names<'a>(
        &mut self,
        scratch: &mut IdentityScratch,
        truth: &[VehicleTruth],
        drones: impl Iterator<Item = &'a [Track]>,
    ) {
        let IdentityScratch { pairs, names, .. } = scratch;
        // Each (identity, vehicle) that some drone's confirmed track joins, once.
        pairs.clear();
        for tracks in drones {
            for t in tracks.iter().filter(|t| t.is_confirmed()) {
                if let Some(v) = Self::vehicle_at(truth, t.est.pos()) {
                    pairs.push((t.id, v));
                }
            }
        }
        pairs.sort_unstable();
        pairs.dedup();
        // An identity on two vehicles has two pairs, and so has a vehicle under two identities.
        let shared = pairs
            .chunk_by(|a, b| a.0 == b.0)
            .filter(|of_one_name| of_one_name.len() > 1)
            .count() as u64;
        names.clear();
        names.resize(truth.len(), 0);
        for &(_, v) in pairs.iter() {
            names[v] += 1;
        }
        let split = names.iter().filter(|&&n| n > 1).count() as u64;
        let count = &mut self.identity;
        count.samples += 1;
        count.shared_names += shared;
        count.samples_sharing += u64::from(shared > 0);
        count.split_vehicles += split;
        count.samples_split += u64::from(split > 0);
    }

    /// Account the claims made on this tick, so that a round that reads one later can be set against the truth
    /// (`ResolutionSummary`): `made` gives each drone that made a claim on a slot this tick, with the claim's
    /// position, its own estimate of the slot's track. The vehicle that position stands for now is kept beside the
    /// tick, for as long as a teammate may read the claim: `lease` ticks.
    pub fn claims(
        &mut self,
        tick: u64,
        lease: u64,
        truth: &[VehicleTruth],
        made: impl Iterator<Item = (NodeId, Vec2)>,
    ) {
        let kept = &mut self.identity.claimed;
        for (drone, pos) in made {
            let i = drone as usize;
            if kept.len() <= i {
                kept.resize(i + 1, Vec::new());
            }
            kept[i].retain(|&(made, _)| tick.saturating_sub(made) <= lease);
            kept[i].push((tick, Self::vehicle_at(truth, pos).map(|v| v as u32)));
        }
    }

    /// Account one drone's allocation round (`ResolutionSummary`): `resolutions` lists each claim the round read and
    /// what it resolved to, and `tracks` are that drone's own tracks, as its tracker keeps them at the end of the
    /// tick, which is as the round read them.
    pub fn resolutions(
        &mut self,
        scratch: &mut IdentityScratch,
        truth: &[VehicleTruth],
        tracks: &[Track],
        resolutions: &[Resolution],
    ) {
        let stands = &mut scratch.stands;
        stands.clear();
        stands.extend(
            (tracks.iter().filter(|t| t.is_confirmed()))
                .map(|t| (t.id, Self::vehicle_at(truth, t.est.pos()))),
        );
        // The reader's confirmed track of an identity, with the vehicle it stands for.
        let of = |id: TrackId| {
            (stands.binary_search_by(|s| s.0.cmp(&id)).ok()).map(|i| (id, stands[i].1))
        };
        let Identity {
            claimed,
            resolutions: count,
            ..
        } = &mut self.identity;
        for r in resolutions {
            count.read += 1;
            let kept =
                (claimed.get(r.holder as usize)).and_then(|c| c.iter().find(|c| c.0 == r.tick));
            let Some(&(_, claimant)) = kept else {
                count.claims_not_kept += 1;
                continue;
            };
            let claimant = claimant.map(|v| v as usize);
            let holds = claimant.is_some_and(|v| stands.iter().any(|s| s.1 == Some(v)));
            let stand = |to: Option<(TrackId, Option<usize>)>| match (claimant, to) {
                (None, _) => Standing::ClaimantOnNoVehicle,
                (Some(_), Some((_, None))) => Standing::TrackOnNoVehicle,
                (Some(v), Some((track, Some(on)))) => {
                    let same_name = track == r.named;
                    if on == v {
                        Standing::Right { same_name }
                    } else {
                        Standing::Wrong { same_name }
                    }
                }
                (Some(_), None) if holds => Standing::Missed,
                (Some(_), None) => Standing::Unresolved,
            };
            let by_rule = stand(match r.to {
                // A track the round resolved to is one of the reader's confirmed tracks.
                Resolved::Track(id) => Some(of(id).unwrap_or((id, None))),
                Resolved::Unknown | Resolved::Elsewhere => None,
            });
            count.by_rule.count(by_rule);
            if r.to == Resolved::Elsewhere {
                count.set_against_none_missed += u64::from(by_rule == Standing::Missed);
                count.set_against_none_unresolved += u64::from(by_rule == Standing::Unresolved);
            }
            count.by_name.count(stand(of(r.named)));
        }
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
            identity: self.identity.summary(dt),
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
    /// Duplicate custody, the custodians beyond a vehicle's slots, the vehicles with no drone on duty and the names
    /// that diverge between drones, against the truth (M2 spec §13).
    pub identity: IdentitySummary,
    pub vehicles: Vec<VehicleSummary>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;
    use skein_autonomy::TrackStatus;
    use skein_autonomy::track::kf::Estimate;
    use skein_model::msg::SlotId;

    const DT: f64 = 0.1;
    /// One allocation round in ticks, as the committed scenarios have it.
    const ROUND: u64 = 10;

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
        ev.transfer(100, id(7, 1), 1, 2, true);
        ev.rename(id(7, 1), id(3, 4));
        let mut restored: Evaluator =
            postcard::from_bytes(&postcard::to_allocvec(&ev).unwrap()).unwrap();
        assert_eq!(restored, ev);
        for e in [&mut ev, &mut restored] {
            e.transfer(200, id(3, 4), 2, 1, false);
        }
        let c = restored.summary(DT).churn;
        assert_eq!(c, ev.summary(DT).churn);
        assert_eq!((c.transfers, c.rapid, c.flips), (2, 1, 1));
        // The one transfer from a claim under another name, made before the snapshot, is carried through it.
        assert_eq!(c.transfers_from_another_name, 1);
    }

    /// A take is from a claim under another name when the displaced holder's claim, read onto the track of the slot
    /// taken, names another track.
    #[test]
    fn a_take_displaces_a_claim_under_another_name_when_that_claim_was_read_onto_its_slot_and_names_another_track()
     {
        let (mine, theirs, other) = (id(1, 0), id(4, 2), id(1, 7));
        let slot = SlotId {
            track: mine,
            index: 0,
        };
        let read = |holder, named, to| Resolution {
            holder,
            tick: 90,
            named,
            to,
        };
        // Drone 4's claim names its own track and was read onto the taker's: another name.
        let renamed = [read(4, theirs, Resolved::Track(mine))];
        assert!(displaced_another_name(&renamed, 4, slot));
        // The same claim under the taker's own name for the track is a transfer as it always was.
        assert!(!displaced_another_name(
            &[read(4, mine, Resolved::Track(mine))],
            4,
            slot
        ));
        // Another holder's claim under another name is not the displaced one's, whoever else was read onto the slot.
        assert!(!displaced_another_name(&renamed, 5, slot));
        let both = [
            read(4, mine, Resolved::Track(mine)),
            read(5, theirs, Resolved::Track(mine)),
        ];
        assert!(!displaced_another_name(&both, 4, slot));
        assert!(displaced_another_name(&both, 5, slot));
        // The displaced holder's claim read onto another track of the taker's, or onto none, is not on the slot.
        for to in [
            Resolved::Track(other),
            Resolved::Unknown,
            Resolved::Elsewhere,
        ] {
            assert!(!displaced_another_name(&[read(4, theirs, to)], 4, slot));
        }
        // With no claim read (a holder the station named, the central arm), nothing is counted.
        assert!(!displaced_another_name(&[], 4, slot));
        // The slot's index does not enter: the name is the track's.
        let second = SlotId {
            track: mine,
            index: 1,
        };
        assert!(displaced_another_name(&renamed, 4, second));
    }

    /// The count stands beside the transfers and inside them: it moves no other count and no track's history.
    #[test]
    fn a_transfer_from_another_name_is_a_transfer_counted_once_more_beside_the_rest() {
        let run = |flags: [bool; 3]| {
            let mut ev = Evaluator::new(0);
            // T7.1: 1 to 2, back within 30 s (a flip), and to 3 a second later.
            ev.transfer(100, id(7, 1), 1, 2, flags[0]);
            ev.transfer(200, id(7, 1), 2, 1, flags[1]);
            ev.transfer(205, id(7, 1), 1, 3, flags[2]);
            ev.summary(DT).churn
        };
        let plain = run([false; 3]);
        assert_eq!((plain.transfers, plain.transfers_from_another_name), (3, 0));
        assert_eq!((plain.rapid, plain.sub_second, plain.flips), (2, 1, 1));
        for (flags, counted) in [
            ([true, false, false], 1),
            ([false, true, true], 2),
            ([true; 3], 3),
        ] {
            let c = run(flags);
            assert_eq!(c.transfers_from_another_name, counted, "{flags:?}");
            assert_eq!(
                ChurnSummary {
                    transfers_from_another_name: 0,
                    ..c
                },
                plain,
                "{flags:?}"
            );
        }
    }

    /// A drone on duty: slot `index` of the track `name`, which its own estimate puts at `e` on the road.
    fn on(name: TrackId, index: u8, e: f64) -> Held {
        Held {
            slot: SlotId { track: name, index },
            pos: Vec2::new(e, 0.0),
            handover: false,
        }
    }

    fn handing_over(name: TrackId, index: u8, e: f64) -> Held {
        Held {
            handover: true,
            ..on(name, index, e)
        }
    }

    /// The identity count after one tick of `on_duty`, over vehicles with `slots` each.
    fn identity_of(v: &[VehicleTruth], slots: &[u8], on_duty: &[Held]) -> IdentitySummary {
        let mut ev = Evaluator::new(v.len());
        ev.identity(&mut IdentityScratch::default(), v, slots, on_duty, ROUND);
        ev.summary(DT).identity
    }

    /// `(episodes, vehicle-ticks, over 30 s, their vehicle-ticks, longest in s)`.
    fn episodes(e: &EpisodeSummary) -> (u64, u64, u64, u64, f64) {
        (
            e.episodes,
            e.vehicle_ticks,
            e.over_30s,
            e.over_30s_vehicle_ticks,
            e.longest_s,
        )
    }

    #[test]
    fn two_custodians_on_one_slot_index_of_one_vehicle_are_a_duplicate_under_one_name_or_two() {
        // Two vehicles 1 km apart, one slot each. Two drones hold slot 0 on vehicle 0, 3 m and 4 m from it.
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let (x, y) = (id(1, 0), id(2, 0));
        // Under one name: a duplicate, and one custodian more than the vehicle has slots, under no second name.
        let s = identity_of(&v, &[1, 1], &[on(x, 0, 3.0), on(x, 0, -4.0)]);
        assert_eq!(episodes(&s.duplicate_custody), (1, 1, 0, 0, 0.1));
        let c = &s.surplus_custodians;
        assert_eq!(
            (c.custodian_ticks, c.custodian_ticks_under_two_names),
            (1, 0)
        );
        // Under two names: the same duplicate, and the custodian too many is under a second name.
        let s = identity_of(&v, &[1, 1], &[on(x, 0, 3.0), on(y, 0, -4.0)]);
        assert_eq!(episodes(&s.duplicate_custody), (1, 1, 0, 0, 0.1));
        let c = &s.surplus_custodians;
        assert_eq!(
            (c.custodian_ticks, c.custodian_ticks_under_two_names),
            (1, 1)
        );
        assert_eq!((c.mean, c.mean_under_two_names), (1.0, 1.0));
        // One drone on each vehicle under one name is two vehicles under one name, and no duplicate.
        let s = identity_of(&v, &[1, 1], &[on(x, 0, 3.0), on(x, 0, 1004.0)]);
        assert_eq!(episodes(&s.duplicate_custody), (0, 0, 0, 0, 0.0));
        assert_eq!(s.surplus_custodians.custodian_ticks, 0);
        assert_eq!(s.unattended_vehicles.episodes.vehicle_ticks, 0);
    }

    #[test]
    fn a_second_slot_of_a_two_slot_vehicle_is_not_a_duplicate() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let (x, y) = (id(1, 0), id(2, 0));
        // Vehicle 0 has two slots, and its two custodians hold slots 0 and 1: no duplicate, nobody too many.
        let s = identity_of(&v, &[2, 1], &[on(x, 0, 3.0), on(x, 1, -4.0)]);
        assert_eq!(episodes(&s.duplicate_custody), (0, 0, 0, 0, 0.0));
        assert_eq!(s.surplus_custodians.custodian_ticks, 0);
        // The same under two names: still no shared slot index.
        let s = identity_of(&v, &[2, 1], &[on(x, 0, 3.0), on(y, 1, -4.0)]);
        assert_eq!(episodes(&s.duplicate_custody), (0, 0, 0, 0, 0.0));
        assert_eq!(s.surplus_custodians.custodian_ticks, 0);
        // A third custodian, on slot 0 under another name, shares that index: a duplicate, and one too many.
        let s = identity_of(&v, &[2, 1], &[on(x, 0, 3.0), on(x, 1, -4.0), on(y, 0, 5.0)]);
        assert_eq!(episodes(&s.duplicate_custody), (1, 1, 0, 0, 0.1));
        let c = &s.surplus_custodians;
        assert_eq!(
            (c.custodian_ticks, c.custodian_ticks_under_two_names),
            (1, 1)
        );
        // By the truth the vehicle has one slot, and the drones hold two of one name: no slot index is shared, so no
        // duplicate, and the second custodian is one too many, under no second name.
        let s = identity_of(&v, &[1, 1], &[on(x, 0, 3.0), on(x, 1, -4.0)]);
        assert_eq!(episodes(&s.duplicate_custody), (0, 0, 0, 0, 0.0));
        let c = &s.surplus_custodians;
        assert_eq!(
            (c.custodian_ticks, c.custodian_ticks_under_two_names),
            (1, 0)
        );
        // Four custodians of a two-slot vehicle are two too many, whichever indices they share.
        let four = [on(x, 0, 1.0), on(x, 1, 2.0), on(y, 0, 3.0), on(y, 1, 4.0)];
        let s = identity_of(&v, &[2, 1], &four);
        assert_eq!(episodes(&s.duplicate_custody), (1, 1, 0, 0, 0.1));
        let c = &s.surplus_custodians;
        assert_eq!(
            (c.custodian_ticks, c.custodian_ticks_under_two_names),
            (2, 2)
        );
        // Two vehicles, each with one custodian too many: the sum is over the vehicles.
        let both = [
            on(x, 0, 1.0),
            on(x, 0, 2.0),
            on(y, 0, 1001.0),
            on(x, 0, 1002.0),
        ];
        let s = identity_of(&v, &[1, 1], &both);
        assert_eq!(episodes(&s.duplicate_custody), (2, 2, 0, 0, 0.1));
        let c = &s.surplus_custodians;
        assert_eq!(
            (c.custodian_ticks, c.custodian_ticks_under_two_names),
            (2, 1)
        );
        // Each mean is its own count over the ticks, one here.
        assert_eq!((c.mean, c.mean_under_two_names), (2.0, 1.0));
    }

    #[test]
    fn a_drone_handing_over_is_on_duty_and_is_no_custodian() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let x = id(1, 0);
        // The successor holds the slot and its predecessor hands it over: an overlap made on purpose, so no duplicate
        // and nobody too many. Vehicle 1 has only a drone handing over on it: attended, with no custodian.
        let duties = [
            on(x, 0, 3.0),
            handing_over(x, 0, -4.0),
            handing_over(id(2, 0), 0, 1001.0),
        ];
        let s = identity_of(&v, &[1, 1], &duties);
        assert_eq!(episodes(&s.duplicate_custody), (0, 0, 0, 0, 0.0));
        assert_eq!(s.surplus_custodians.custodian_ticks, 0);
        assert_eq!(episodes(&s.unattended_vehicles.episodes), (0, 0, 0, 0, 0.0));
        // Two drones handing over on one vehicle are still no custodians.
        let s = identity_of(
            &v,
            &[1, 1],
            &[handing_over(x, 0, 3.0), handing_over(x, 0, -4.0)],
        );
        assert_eq!(episodes(&s.duplicate_custody), (0, 0, 0, 0, 0.0));
        assert_eq!(s.surplus_custodians.custodian_ticks, 0);
        assert_eq!(s.unattended_vehicles.episodes.vehicle_ticks, 1);
    }

    #[test]
    fn a_vehicle_with_no_drone_on_duty_is_unattended() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0), truth(2000.0, 0.0)];
        let x = id(1, 0);
        let mut ev = Evaluator::new(3);
        // Ten ticks with a custodian on vehicle 0 alone; then ten with one on vehicle 1 too. Nobody is ever on vehicle 2.
        for _ in 0..10 {
            ev.identity(
                &mut IdentityScratch::default(),
                &v,
                &[1, 1, 1],
                &[on(x, 0, 3.0)],
                ROUND,
            );
        }
        let s = ev.summary(DT).identity;
        assert_eq!(s.ticks, 10);
        // Two of the three vehicles on every tick, both since the first.
        assert_eq!(
            (
                s.unattended_vehicles.mean,
                s.unattended_vehicles.never_attended
            ),
            (2.0, 2)
        );
        assert_eq!(
            episodes(&s.unattended_vehicles.episodes),
            (2, 20, 0, 0, 1.0)
        );
        for _ in 0..10 {
            ev.identity(
                &mut IdentityScratch::default(),
                &v,
                &[1, 1, 1],
                &[on(x, 0, 3.0), on(id(2, 0), 0, 1003.0)],
                ROUND,
            );
        }
        let s = ev.summary(DT).identity;
        // Vehicle 1: 10 ticks; vehicle 2: 20. Over 20 ticks that is 1.5 vehicles a tick, and one never attended.
        assert_eq!(
            (
                s.unattended_vehicles.mean,
                s.unattended_vehicles.never_attended
            ),
            (1.5, 1)
        );
        assert_eq!(
            episodes(&s.unattended_vehicles.episodes),
            (2, 30, 0, 0, 2.0)
        );
        // Left again, vehicle 1 opens a second episode: it was attended once, so it is not "never".
        ev.identity(
            &mut IdentityScratch::default(),
            &v,
            &[1, 1, 1],
            &[on(x, 0, 3.0)],
            ROUND,
        );
        let s = ev.summary(DT).identity;
        assert_eq!(s.unattended_vehicles.never_attended, 1);
        assert_eq!(
            episodes(&s.unattended_vehicles.episodes),
            (3, 32, 0, 0, 2.1)
        );
        // Before any tick there is nothing to count, and no mean.
        let s = Evaluator::new(3).summary(DT).identity;
        assert_eq!(
            (
                s.ticks,
                s.unattended_vehicles.mean,
                s.unattended_vehicles.never_attended
            ),
            (0, 0.0, 0)
        );
        assert_eq!(
            (
                s.surplus_custodians.mean,
                s.surplus_custodians.mean_under_two_names
            ),
            (0.0, 0.0)
        );
    }

    #[test]
    fn an_estimate_stands_for_the_nearest_true_vehicle_at_most_50_m_away() {
        // Vehicles 60 m apart, and a third far off.
        let v = [truth(0.0, 0.0), truth(60.0, 0.0), truth(5000.0, 0.0)];
        let x = id(1, 0);
        let attended = |e: f64| {
            let mut ev = Evaluator::new(3);
            ev.identity(
                &mut IdentityScratch::default(),
                &v,
                &[1, 1, 1],
                &[on(x, 0, e)],
                ROUND,
            );
            let open = &ev.identity.unattended.open;
            (0..3).filter(|&k| open[k] == 0).collect::<Vec<_>>()
        };
        // Nearer vehicle 0; midway, the lower id; nearer vehicle 1.
        assert_eq!(attended(29.0), vec![0]);
        assert_eq!(attended(30.0), vec![0]);
        assert_eq!(attended(31.0), vec![1]);
        // Exactly 50 m from the nearest vehicle it stands for it; farther, for none.
        assert_eq!(attended(-50.0), vec![0]);
        assert_eq!(attended(110.0), vec![1]);
        assert_eq!(attended(-50.5), Vec::<usize>::new());
        assert_eq!(attended(110.5), Vec::<usize>::new());
        assert_eq!(attended(4950.0), vec![2]);
        assert_eq!(attended(4949.0), Vec::<usize>::new());
        // The distance is over the ground, north as well as east: 30 m east and 40 m north is 50 m.
        let mut ev = Evaluator::new(3);
        let mut off_road = on(x, 0, -30.0);
        off_road.pos.n = 40.0;
        ev.identity(
            &mut IdentityScratch::default(),
            &v,
            &[1, 1, 1],
            &[off_road],
            ROUND,
        );
        assert_eq!(ev.identity.unattended.open, vec![0, 1, 1]);
        off_road.pos.n = 40.5;
        ev.identity(
            &mut IdentityScratch::default(),
            &v,
            &[1, 1, 1],
            &[off_road],
            ROUND,
        );
        assert_eq!(ev.identity.unattended.open, vec![1, 2, 2]);
        // A custodian that stands for no vehicle duplicates nothing: two of them on one slot, 80 m from vehicle 0.
        let s = identity_of(&v, &[1, 1, 1], &[on(x, 0, -80.0), on(x, 0, -80.0)]);
        assert_eq!(episodes(&s.duplicate_custody), (0, 0, 0, 0, 0.0));
        assert_eq!(s.surplus_custodians.custodian_ticks, 0);
        // Two estimates 70 m apart, one each side of a vehicle and both within 50 m of it, are a duplicate.
        let s = identity_of(&v, &[1, 1, 1], &[on(x, 0, 4965.0), on(id(2, 0), 0, 5035.0)]);
        assert_eq!(episodes(&s.duplicate_custody), (1, 1, 0, 0, 0.1));
    }

    /// Run `ticks` ticks on which vehicle 0 of two is duplicated (two custodians on its slot 0) or is not.
    fn run_duplicated(ev: &mut Evaluator, ticks: u64, duplicated: bool) {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let both = [
            on(id(1, 0), 0, 3.0),
            on(id(2, 0), 0, -4.0),
            on(id(3, 0), 0, 1000.0),
        ];
        let duties = if duplicated { &both[..] } else { &both[1..] };
        for _ in 0..ticks {
            ev.identity(&mut IdentityScratch::default(), &v, &[1, 1], duties, ROUND);
        }
    }

    #[test]
    fn an_episode_of_300_ticks_is_not_over_30_s_and_one_of_301_is() {
        let mut ev = Evaluator::new(2);
        run_duplicated(&mut ev, 300, true);
        run_duplicated(&mut ev, 1, false);
        assert_eq!(
            episodes(&ev.summary(DT).identity.duplicate_custody),
            (1, 300, 0, 0, 30.0)
        );
        run_duplicated(&mut ev, 301, true);
        run_duplicated(&mut ev, 1, false);
        assert_eq!(
            episodes(&ev.summary(DT).identity.duplicate_custody),
            (2, 601, 1, 301, 30.1)
        );
        // A shorter one after the longest leaves the longest standing, and a gap of one tick makes two episodes.
        run_duplicated(&mut ev, 7, true);
        run_duplicated(&mut ev, 1, false);
        run_duplicated(&mut ev, 5, true);
        run_duplicated(&mut ev, 1, false);
        assert_eq!(
            episodes(&ev.summary(DT).identity.duplicate_custody),
            (4, 613, 1, 301, 30.1)
        );
        // The surplus is counted tick by tick, not by episode: one custodian too many on each duplicated tick.
        let s = ev.summary(DT).identity;
        assert_eq!((s.ticks, s.surplus_custodians.custodian_ticks), (617, 613));
        assert_eq!(s.surplus_custodians.mean, 613.0 / 617.0);
        // The unattended count has its own episodes: nobody was ever off vehicle 1.
        assert_eq!(episodes(&s.unattended_vehicles.episodes), (0, 0, 0, 0, 0.0));
    }

    #[test]
    fn an_episode_open_at_the_runs_end_ends_there() {
        let mut ev = Evaluator::new(2);
        run_duplicated(&mut ev, 20, false);
        run_duplicated(&mut ev, 3, true);
        // Open after 3 ticks: the summary counts it as it stands, and reading it changes nothing. Its length is its
        // ticks over the tick rate in one division, 0.3 s, where 3 × 0.1 is 0.30000000000000004.
        let before = ev.clone();
        assert_eq!(
            episodes(&ev.summary(DT).identity.duplicate_custody),
            (1, 3, 0, 0, 0.3)
        );
        assert_eq!(ev, before);
        // It runs on to 300 ticks, still one episode and not over 30 s; one tick more and it is.
        run_duplicated(&mut ev, 297, true);
        assert_eq!(
            episodes(&ev.summary(DT).identity.duplicate_custody),
            (1, 300, 0, 0, 30.0)
        );
        run_duplicated(&mut ev, 1, true);
        assert_eq!(
            episodes(&ev.summary(DT).identity.duplicate_custody),
            (1, 301, 1, 301, 30.1)
        );
    }

    #[test]
    fn each_vehicle_has_its_own_episodes() {
        // Vehicle 0 is duplicated on ticks 1 to 10 and vehicle 1 on ticks 6 to 20, overlapping on 6 to 10.
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let (x, y) = (id(1, 0), id(2, 0));
        let mut ev = Evaluator::new(2);
        for t in 1..=25u64 {
            let mut duties = vec![on(x, 0, 0.0), on(y, 0, 1000.0)];
            if t <= 10 {
                duties.push(on(y, 0, 1.0));
            }
            if (6..=20).contains(&t) {
                duties.push(on(x, 0, 1001.0));
            }
            ev.identity(&mut IdentityScratch::default(), &v, &[1, 1], &duties, ROUND);
        }
        // Two episodes of 10 and 15 ticks, not one of 20: the longest is 1.5 s.
        assert_eq!(
            episodes(&ev.summary(DT).identity.duplicate_custody),
            (2, 25, 0, 0, 1.5)
        );
    }

    #[test]
    fn the_identity_count_resumes_an_episode_from_a_snapshot_taken_inside_it() {
        // Saved 200 ticks into a duplicate and into vehicle 1's time with no drone on it, as it is in a snapshot's
        // state, and run 101 ticks more: the restored count has one episode of 301 ticks, over 30 s, where a count
        // that began again at the save would have two short ones.
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let duties = [on(id(1, 0), 0, 3.0), on(id(2, 0), 0, -4.0)];
        let tracks = [vec![track(id(1, 0), Vec2::new(0.0, 0.0), Vec2::ZERO, 0)]];
        let step = |ev: &mut Evaluator| {
            ev.identity(&mut IdentityScratch::default(), &v, &[1, 1], &duties, ROUND);
            ev.names(
                &mut IdentityScratch::default(),
                &v,
                tracks.iter().map(Vec::as_slice),
            );
        };
        let mut ev = Evaluator::new(2);
        (1..=200).for_each(|_| step(&mut ev));
        let mut restored: Evaluator =
            postcard::from_bytes(&postcard::to_allocvec(&ev).unwrap()).unwrap();
        assert_eq!(restored, ev);
        for e in [&mut ev, &mut restored] {
            (201..=301).for_each(|_| step(e));
        }
        assert_eq!(restored, ev);
        let s = restored.summary(DT).identity;
        assert_eq!(s, ev.summary(DT).identity);
        assert_eq!(episodes(&s.duplicate_custody), (1, 301, 1, 301, 30.1));
        assert_eq!(
            episodes(&s.unattended_vehicles.episodes),
            (1, 301, 1, 301, 30.1)
        );
        assert_eq!((s.ticks, s.surplus_custodians.custodian_ticks), (301, 301));
        assert_eq!(s.unattended_vehicles.never_attended, 1);
        assert_eq!(s.names.samples, 301);
    }

    /// The names count after one sample of each drone's tracks: `(names on two vehicles, vehicles under two names)`.
    fn names_of(v: &[VehicleTruth], drones: &[Vec<Track>]) -> (u64, u64) {
        let mut ev = Evaluator::new(v.len());
        ev.names(
            &mut IdentityScratch::default(),
            v,
            drones.iter().map(Vec::as_slice),
        );
        let n = ev.summary(DT).identity.names;
        assert_eq!(n.samples, 1);
        // One sample: each count is its total, and the sample has any of it when it is not zero.
        for c in [&n.names_on_two_vehicles, &n.vehicles_under_two_names] {
            assert_eq!(
                (c.mean, c.samples_with_any),
                (c.total as f64, u64::from(c.total > 0))
            );
        }
        (
            n.names_on_two_vehicles.total,
            n.vehicles_under_two_names.total,
        )
    }

    #[test]
    fn names_count_one_name_on_two_vehicles_and_one_vehicle_under_two_names() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0), truth(2000.0, 0.0)];
        let at = |name: TrackId, e: f64| track(name, Vec2::new(e, 0.0), Vec2::ZERO, 0);
        let (x, y, z) = (id(1, 0), id(2, 0), id(3, 0));
        // Every drone calls each vehicle by one name: nothing to count, however many drones hold a track of it.
        let agreed = vec![
            vec![at(x, 3.0), at(y, 1003.0)],
            vec![at(x, -2.0), at(y, 998.0), at(z, 2001.0)],
            vec![],
        ];
        assert_eq!(names_of(&v, &agreed), (0, 0));
        // One name on two vehicles at two drones: X is vehicle 0 at the first drone and vehicle 1 at the second. Each
        // of those vehicles then stands under one name only.
        let two_vehicles = vec![vec![at(x, 3.0)], vec![at(x, 1003.0)]];
        assert_eq!(names_of(&v, &two_vehicles), (1, 0));
        // One vehicle under two names: vehicle 0 is X at one drone and Y at another.
        let two_names = vec![vec![at(x, 3.0)], vec![at(y, -2.0)]];
        assert_eq!(names_of(&v, &two_names), (0, 1));
        // Both at once, and a second vehicle under two names: X is vehicles 0 and 1; vehicle 0 is X and Y, vehicle 1
        // is X and Z.
        let both = vec![
            vec![at(x, 3.0), at(z, 1001.0)],
            vec![at(y, -2.0), at(x, 1003.0)],
        ];
        assert_eq!(names_of(&v, &both), (1, 2));
        // One drone's two tracks of one vehicle put it under two names too.
        assert_eq!(names_of(&v, &[vec![at(x, 3.0), at(y, 4.0)]]), (0, 1));
        // A name on three vehicles is one name, and a vehicle under three names one vehicle.
        let three = vec![vec![at(x, 0.0)], vec![at(x, 1000.0)], vec![at(x, 2000.0)]];
        assert_eq!(names_of(&v, &three), (1, 0));
        let three = vec![vec![at(x, 0.0)], vec![at(y, 1.0)], vec![at(z, 2.0)]];
        assert_eq!(names_of(&v, &three), (0, 1));
    }

    #[test]
    fn names_read_confirmed_tracks_that_stand_for_a_vehicle_and_no_others() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let at = |name: TrackId, e: f64| track(name, Vec2::new(e, 0.0), Vec2::ZERO, 0);
        let (x, y) = (id(1, 0), id(2, 0));
        let tentative = |name: TrackId, e: f64| {
            let mut t = at(name, e);
            t.status = TrackStatus::Tentative;
            t
        };
        // A tentative track is not a drone's picture: vehicle 0 under X, and a tentative Y beside it, is one name.
        assert_eq!(
            names_of(&v, &[vec![at(x, 3.0)], vec![tentative(y, -2.0)]]),
            (0, 0)
        );
        // Nor does a tentative X on vehicle 1 put the name on two vehicles. Confirmed, each does.
        assert_eq!(
            names_of(&v, &[vec![at(x, 3.0)], vec![tentative(x, 1003.0)]]),
            (0, 0)
        );
        assert_eq!(names_of(&v, &[vec![at(x, 3.0)], vec![at(y, -2.0)]]), (0, 1));
        assert_eq!(
            names_of(&v, &[vec![at(x, 3.0)], vec![at(x, 1003.0)]]),
            (1, 0)
        );
        // A track more than 50 m from every vehicle stands for none: Y, 51 m from vehicle 0, is not a second name
        // for it, and X, 51 m from vehicle 1, is not on a second vehicle. At 50 m both are.
        assert_eq!(
            names_of(&v, &[vec![at(x, 3.0)], vec![at(y, -51.0)]]),
            (0, 0)
        );
        assert_eq!(
            names_of(&v, &[vec![at(x, 3.0)], vec![at(x, 1051.0)]]),
            (0, 0)
        );
        assert_eq!(
            names_of(&v, &[vec![at(x, 3.0)], vec![at(y, -50.0)]]),
            (0, 1)
        );
        assert_eq!(
            names_of(&v, &[vec![at(x, 3.0)], vec![at(x, 1050.0)]]),
            (1, 0)
        );
    }

    #[test]
    fn names_are_sampled_every_tick_and_summed_over_the_samples() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let at = |name: TrackId, e: f64| track(name, Vec2::new(e, 0.0), Vec2::ZERO, 0);
        let (x, y) = (id(1, 0), id(2, 0));
        let apart = vec![vec![at(x, 3.0)], vec![at(x, 1003.0), at(y, 0.0)]];
        let agreed = vec![vec![at(x, 3.0)], vec![at(y, 1003.0)]];
        let mut ev = Evaluator::new(2);
        // Three samples with X on two vehicles and vehicle 0 under two names, then one with neither.
        for k in 1..=4 {
            let drones = if k <= 3 { &apart } else { &agreed };
            ev.names(
                &mut IdentityScratch::default(),
                &v,
                drones.iter().map(Vec::as_slice),
            );
        }
        let n = ev.summary(DT).identity.names;
        assert_eq!(n.samples, 4);
        let c = &n.names_on_two_vehicles;
        assert_eq!((c.total, c.samples_with_any, c.mean), (3, 3, 0.75));
        let c = &n.vehicles_under_two_names;
        assert_eq!((c.total, c.samples_with_any, c.mean), (3, 3, 0.75));
        // No sample, no mean.
        let n = Evaluator::new(2).summary(DT).identity.names;
        let (a, b) = (n.names_on_two_vehicles, n.vehicles_under_two_names);
        assert_eq!((n.samples, a.mean, b.mean), (0, 0.0, 0.0));
    }

    /// `(episodes, over 30 s, longest in s)` of the bridged episodes.
    fn bridged(i: &IdentitySummary) -> (u64, u64, f64) {
        let b = &i.duplicate_custody_bridged;
        (b.episodes, b.over_30s, b.longest_s)
    }

    /// Two drones on one vehicle for 200 s: 2,000 ticks, two vehicles 1 km apart with one slot each, drones 1 and 2
    /// on vehicle 0 on every tick, 3 m and 4 m from it, under two names, and nobody on vehicle 1. `handing(t)` names
    /// the drone, if any, whose duty on tick `t` is hand-over and not custody. Returns that schedule with the count.
    fn two_on_one_vehicle(
        handing: impl Fn(u64) -> Option<u32>,
    ) -> (Vec<Option<u32>>, IdentitySummary) {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let mut ev = Evaluator::new(2);
        let mut scratch = IdentityScratch::default();
        let schedule: Vec<Option<u32>> = (1..=2000).map(handing).collect();
        for who in &schedule {
            let duty = |drone: u32, e: f64| Held {
                handover: *who == Some(drone),
                ..on(id(drone, 0), 0, e)
            };
            ev.identity(
                &mut scratch,
                &v,
                &[1, 1],
                &[duty(1, 3.0), duty(2, -4.0)],
                ROUND,
            );
        }
        (schedule, ev.summary(DT).identity)
    }

    /// What every figure reads of vehicle 1, which nobody is ever on, in `two_on_one_vehicle`: one vehicle a tick, never
    /// attended, in one episode as long as the run, and none of it after a first attended tick.
    fn assert_the_other_vehicle_is_bare(i: &IdentitySummary) {
        let u = &i.unattended_vehicles;
        assert_eq!((i.ticks, u.mean, u.never_attended), (2000, 1.0, 1));
        assert_eq!(episodes(&u.episodes), (1, 2000, 1, 2000, 200.0));
        let after = &u.from_first_attended;
        assert_eq!(
            (after.vehicle_ticks, after.mean, after.over_30s),
            (0, 0.0, 0)
        );
    }

    #[test]
    fn two_custodians_of_one_vehicle_throughout_are_in_every_figure() {
        let (schedule, i) = two_on_one_vehicle(|_| None);
        // The fixture: nobody hands over on any tick, so both are custodians on all 2,000.
        assert!(schedule.iter().all(Option::is_none));
        // One duplicate of 200 s by the spec's episodes and by the bridged ones; one custodian too many, under a second
        // name; and one drone on duty too many.
        assert_eq!(episodes(&i.duplicate_custody), (1, 2000, 1, 2000, 200.0));
        assert_eq!(bridged(&i), (1, 1, 200.0));
        let c = &i.surplus_custodians;
        assert_eq!(
            (c.custodian_ticks, c.mean, c.mean_under_two_names),
            (2000, 1.0, 1.0)
        );
        let d = &i.on_duty_beyond_slots;
        assert_eq!((d.drone_ticks, d.mean), (2000, 1.0));
        assert_the_other_vehicle_is_bare(&i);
    }

    #[test]
    fn one_tick_of_hand_over_every_25_s_cuts_the_spec_episodes_and_not_the_bridged_one() {
        let (schedule, i) = two_on_one_vehicle(|t| (t % 250 == 0).then_some(2));
        // The fixture: drone 2 hands over on eight single ticks, 250, 500, … 2,000, and both are custodians on the
        // other 1,992; between two of those ticks lie 249 with both in custody, under the 300 an episode must pass.
        let handing: Vec<usize> = (0..2000).filter(|&k| schedule[k].is_some()).collect();
        assert_eq!(handing, (1..=8).map(|n| 250 * n - 1).collect::<Vec<_>>());
        assert!(schedule.iter().flatten().all(|&who| who == 2));
        // By the spec's episodes the same two drones on the same vehicle read as eight duplicates of 24.9 s, none over
        // 30 s. Bridged, each gap being one tick, it is one episode from tick 1 to tick 1,999, the last duplicated.
        assert_eq!(episodes(&i.duplicate_custody), (8, 1992, 0, 0, 24.9));
        assert_eq!(bridged(&i), (1, 1, 199.9));
        // A custodian too many on the 1,992 duplicated ticks; a drone on duty too many on all 2,000.
        let c = &i.surplus_custodians;
        assert_eq!(
            (c.custodian_ticks, c.mean, c.mean_under_two_names),
            (1992, 0.996, 0.996)
        );
        let d = &i.on_duty_beyond_slots;
        assert_eq!((d.drone_ticks, d.mean), (2000, 1.0));
        assert_the_other_vehicle_is_bare(&i);
    }

    #[test]
    fn two_drones_taking_turns_to_hand_over_are_in_no_figure_but_the_drones_on_duty() {
        let (schedule, i) = two_on_one_vehicle(|t| Some(if (t / 250) % 2 == 0 { 1 } else { 2 }));
        // The fixture: on every tick exactly one of the two hands over and the other holds the slot, and they change
        // places every 250 ticks, 25 s, drone 1 first.
        assert!(schedule.iter().all(Option::is_some));
        let turns: Vec<usize> = schedule.chunk_by(|a, b| a == b).map(<[_]>::len).collect();
        assert_eq!(turns, [vec![249], vec![250; 7], vec![1]].concat());
        assert_eq!(
            (schedule[0], schedule[249], schedule[1999]),
            (Some(1), Some(2), Some(1))
        );
        // One custodian on every tick: no duplicate by either reading, and no custodian too many.
        assert_eq!(episodes(&i.duplicate_custody), (0, 0, 0, 0, 0.0));
        assert_eq!(bridged(&i), (0, 0, 0.0));
        let c = &i.surplus_custodians;
        assert_eq!(
            (c.custodian_ticks, c.mean, c.mean_under_two_names),
            (0, 0.0, 0.0)
        );
        // Two drones on duty on a vehicle with one slot, on every tick: the one figure that sees them.
        let d = &i.on_duty_beyond_slots;
        assert_eq!((d.drone_ticks, d.mean), (2000, 1.0));
        assert_the_other_vehicle_is_bare(&i);
    }

    /// Run vehicle 0 of two through `spans`, each a number of ticks duplicated or not, with `round` ticks to a round.
    fn run_spans(ev: &mut Evaluator, round: u64, spans: &[(u64, bool)]) {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let both = [
            on(id(1, 0), 0, 3.0),
            on(id(2, 0), 0, -4.0),
            on(id(3, 0), 0, 1000.0),
        ];
        let mut scratch = IdentityScratch::default();
        for &(ticks, duplicated) in spans {
            let duties = if duplicated { &both[..] } else { &both[1..] };
            for _ in 0..ticks {
                ev.identity(&mut scratch, &v, &[1, 1], duties, round);
            }
        }
    }

    fn after_spans(round: u64, spans: &[(u64, bool)]) -> IdentitySummary {
        let mut ev = Evaluator::new(2);
        run_spans(&mut ev, round, spans);
        ev.summary(DT).identity
    }

    #[test]
    fn a_gap_shorter_than_a_round_is_bridged_and_a_gap_of_a_round_is_not() {
        // 100 duplicated ticks, a gap of 9, 100 more: two episodes by the spec, and one of 209 ticks when gaps under
        // the round of 10 are bridged. The gap's ticks are in its length and are not duplicated ticks.
        let i = after_spans(ROUND, &[(100, true), (9, false), (100, true), (30, false)]);
        assert_eq!(episodes(&i.duplicate_custody), (2, 200, 0, 0, 10.0));
        assert_eq!(bridged(&i), (1, 0, 20.9));
        assert_eq!(i.duplicate_custody_bridged.gaps_under_ticks, 10);
        // A gap of 10, a whole round, ends it: two episodes, the longer 100 ticks.
        let i = after_spans(ROUND, &[(100, true), (10, false), (60, true), (30, false)]);
        assert_eq!(bridged(&i), (2, 0, 10.0));
        // The round is the caller's: at 20 ticks to a round the same gap of 10 is bridged, and at one tick to a round
        // no gap is, so the bridged episodes are the spec's.
        let spans = [
            (100, true),
            (10, false),
            (60, true),
            (1, false),
            (5, true),
            (30, false),
        ];
        assert_eq!(bridged(&after_spans(20, &spans)), (1, 0, 17.6));
        let unbridged = after_spans(1, &spans);
        let d = &unbridged.duplicate_custody;
        assert_eq!(bridged(&unbridged), (d.episodes, d.over_30s, d.longest_s));
        assert_eq!(bridged(&unbridged), (3, 0, 10.0));
        assert_eq!(unbridged.duplicate_custody_bridged.gaps_under_ticks, 1);
        // Three parts joined by two short gaps are one episode: gaps are bridged one after another.
        let i = after_spans(
            ROUND,
            &[
                (50, true),
                (9, false),
                (50, true),
                (1, false),
                (50, true),
                (30, false),
            ],
        );
        assert_eq!(bridged(&i), (1, 0, 16.0));
    }

    #[test]
    fn a_bridged_episode_is_over_30_s_when_first_to_last_is_more_than_300_ticks() {
        // Two parts of 150 duplicated ticks a tick apart: neither is over 30 s by the spec, and bridged the episode is
        // 301 ticks from its first to its last, which is.
        let i = after_spans(ROUND, &[(150, true), (1, false), (150, true), (30, false)]);
        assert_eq!(episodes(&i.duplicate_custody), (2, 300, 0, 0, 15.0));
        assert_eq!(bridged(&i), (1, 1, 30.1));
        // One tick fewer, 300 from first to last, is not.
        let i = after_spans(ROUND, &[(150, true), (1, false), (149, true), (30, false)]);
        assert_eq!(bridged(&i), (1, 0, 30.0));
        // An episode still open ends on its last duplicated tick: the ticks after it are no part of its length, whether
        // the gap they make is still short or has run on past a round.
        let i = after_spans(ROUND, &[(150, true), (9, false), (142, true), (5, false)]);
        assert_eq!(bridged(&i), (1, 1, 30.1));
        let i = after_spans(ROUND, &[(150, true), (9, false), (141, true), (400, false)]);
        assert_eq!(bridged(&i), (1, 0, 30.0));
        // Open inside a duplicate, it is as long as it has run.
        let i = after_spans(ROUND, &[(20, false), (150, true), (9, false), (142, true)]);
        assert_eq!(bridged(&i), (1, 1, 30.1));
        // A later, shorter episode leaves the longest standing.
        let i = after_spans(ROUND, &[(301, true), (10, false), (7, true), (10, false)]);
        assert_eq!(bridged(&i), (2, 1, 30.1));
    }

    #[test]
    fn the_drones_on_duty_beyond_a_vehicles_slots_count_a_drone_handing_over() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let (x, y) = (id(1, 0), id(2, 0));
        let read = |slots: &[u8], duties: &[Held]| {
            let i = identity_of(&v, slots, duties);
            let (c, d) = (&i.surplus_custodians, &i.on_duty_beyond_slots);
            assert_eq!(d.mean, d.drone_ticks as f64);
            (c.custodian_ticks, d.drone_ticks)
        };
        // A custodian and a drone handing over on a vehicle with one slot: no custodian too many, one drone on duty
        // too many. With two slots, neither.
        let pair = [on(x, 0, 3.0), handing_over(x, 0, -4.0)];
        assert_eq!(read(&[1, 1], &pair), (0, 1));
        assert_eq!(read(&[2, 1], &pair), (0, 0));
        // Two custodians and one handing over on two slots: one drone beyond them, and it is not a custodian.
        let three = [on(x, 0, 3.0), on(x, 1, 4.0), handing_over(y, 0, -4.0)];
        assert_eq!(read(&[2, 1], &three), (0, 1));
        assert_eq!(read(&[1, 1], &three), (1, 2));
        // Two drones handing over and no custodian: one beyond the vehicle's one slot.
        let leaving = [handing_over(x, 0, 3.0), handing_over(y, 0, -4.0)];
        assert_eq!(read(&[1, 1], &leaving), (0, 1));
        // The sum is over the vehicles, each against its own slots; a drone that stands for no vehicle is on none.
        let spread = [
            on(x, 0, 3.0),
            on(y, 0, 4.0),
            handing_over(y, 0, 5.0),
            on(x, 0, 1003.0),
            handing_over(x, 0, 1004.0),
            handing_over(y, 0, 500.0),
        ];
        assert_eq!(read(&[1, 1], &spread), (1, 3));
        assert_eq!(read(&[1, 2], &spread), (1, 2));
        // Over a run it is drone-ticks, and the mean is over the ticks.
        let mut ev = Evaluator::new(2);
        let mut scratch = IdentityScratch::default();
        for k in 0..8 {
            let duties = if k < 6 { &pair[..] } else { &pair[..1] };
            ev.identity(&mut scratch, &v, &[1, 1], duties, ROUND);
        }
        let d = ev.summary(DT).identity.on_duty_beyond_slots;
        assert_eq!((d.drone_ticks, d.mean), (6, 0.75));
    }

    #[test]
    fn unattended_time_is_split_at_each_vehicles_first_attended_tick() {
        // Vehicle 0 has a drone on duty from the first tick. Vehicle 1 is found after 400 ticks, held for 100, left for
        // 350, held for 10 and left for 20. Vehicle 2 is never attended. 880 ticks.
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0), truth(2000.0, 0.0)];
        let (alone, both) = (
            [on(id(1, 0), 0, 3.0)],
            [on(id(1, 0), 0, 3.0), handing_over(id(2, 0), 0, 1003.0)],
        );
        let mut ev = Evaluator::new(3);
        let mut scratch = IdentityScratch::default();
        let mut run = |ev: &mut Evaluator, ticks: u64, attended: bool| {
            let duties = if attended { &both[..] } else { &alone[..] };
            for _ in 0..ticks {
                ev.identity(&mut scratch, &v, &[1, 1, 1], duties, ROUND);
            }
        };
        run(&mut ev, 400, false);
        // Not yet attended, both are open since tick 1: all of it is before a first attended tick.
        let u = ev.summary(DT).identity.unattended_vehicles;
        assert_eq!((u.mean, u.never_attended), (2.0, 2));
        let after = &u.from_first_attended;
        assert_eq!(
            (after.vehicle_ticks, after.mean, after.over_30s),
            (0, 0.0, 0)
        );
        run(&mut ev, 100, true);
        run(&mut ev, 350, false);
        run(&mut ev, 10, true);
        run(&mut ev, 20, false);
        let i = ev.summary(DT).identity;
        let u = &i.unattended_vehicles;
        // In all: vehicle 1 for 400 + 350 + 20 ticks and vehicle 2 for 880, three of the four episodes over 30 s.
        assert_eq!(i.ticks, 880);
        assert_eq!(episodes(&u.episodes), (4, 1650, 3, 1630, 88.0));
        assert_eq!((u.mean, u.never_attended), (1650.0 / 880.0, 1));
        // From first attended: vehicle 1's 350 and 20, one of them over 30 s. Vehicle 2 has no such tick.
        let after = &u.from_first_attended;
        assert_eq!((after.vehicle_ticks, after.over_30s), (370, 1));
        assert_eq!(after.mean, 370.0 / 880.0);
        // The two parts are the whole, over the one denominator: 1,280 vehicle-ticks before, 370 after.
        assert_eq!(u.episodes.vehicle_ticks - after.vehicle_ticks, 400 + 880);
        // A vehicle attended on the first tick has nothing before it, and one first attended on the second has a tick.
        let mut ev = Evaluator::new(3);
        run(&mut ev, 1, true);
        run(&mut ev, 5, false);
        let u = ev.summary(DT).identity.unattended_vehicles;
        assert_eq!(
            (
                u.episodes.vehicle_ticks,
                u.from_first_attended.vehicle_ticks
            ),
            (11, 5)
        );
        let mut ev = Evaluator::new(3);
        run(&mut ev, 1, false);
        run(&mut ev, 1, true);
        run(&mut ev, 5, false);
        let u = ev.summary(DT).identity.unattended_vehicles;
        assert_eq!(
            (
                u.episodes.vehicle_ticks,
                u.from_first_attended.vehicle_ticks
            ),
            (13, 5)
        );
        // A search of exactly 300 ticks is not an episode over 30 s, so it takes none from the count after it.
        let mut ev = Evaluator::new(3);
        run(&mut ev, 300, false);
        run(&mut ev, 1, true);
        run(&mut ev, 301, false);
        let u = ev.summary(DT).identity.unattended_vehicles;
        assert_eq!(
            (u.episodes.over_30s, u.from_first_attended.over_30s),
            (2, 1)
        );
        assert_eq!(u.from_first_attended.vehicle_ticks, 301);
    }

    #[test]
    fn the_new_counts_resume_from_a_snapshot_inside_a_bridged_gap_and_a_search() {
        // Saved five ticks into a gap after 100 duplicated ticks, with vehicle 1 not yet attended. After the restore the
        // duplicate comes back for 250 ticks and vehicle 1 is found, held for a tick and left.
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let duties = [
            on(id(1, 0), 0, 3.0),
            on(id(2, 0), 0, -4.0),
            handing_over(id(3, 0), 0, 1000.0),
        ];
        let mut scratch = IdentityScratch::default();
        let mut run = |ev: &mut Evaluator, ticks: u64, duties: &[Held]| {
            for _ in 0..ticks {
                ev.identity(&mut scratch, &v, &[1, 1], duties, ROUND);
            }
        };
        let mut ev = Evaluator::new(2);
        run(&mut ev, 100, &duties[..2]);
        run(&mut ev, 5, &duties[..1]);
        let mut restored: Evaluator =
            postcard::from_bytes(&postcard::to_allocvec(&ev).unwrap()).unwrap();
        assert_eq!(restored, ev);
        for e in [&mut ev, &mut restored] {
            run(e, 250, &duties[..2]);
            run(e, 1, &duties);
            run(e, 40, &duties[..1]);
        }
        assert_eq!(restored, ev);
        let i = restored.summary(DT).identity;
        assert_eq!(i, ev.summary(DT).identity);
        // One bridged episode of 100 + 5 + 251 ticks, over 30 s, where a count begun again at the save would have one
        // of 251. Vehicle 1 was unattended for 355 ticks before it was found and 40 after.
        assert_eq!(bridged(&i), (1, 1, 35.6));
        assert_eq!(episodes(&i.duplicate_custody), (2, 351, 0, 0, 25.1));
        let u = &i.unattended_vehicles;
        assert_eq!((u.episodes.vehicle_ticks, u.episodes.over_30s), (395, 1));
        let after = &u.from_first_attended;
        assert_eq!(
            (after.vehicle_ticks, after.over_30s, u.never_attended),
            (40, 0, 0)
        );
        // One drone on duty beyond vehicle 0's slot on the 351 duplicated ticks, the one with the hand-over among them.
        assert_eq!(i.on_duty_beyond_slots.drone_ticks, 351);
    }

    #[test]
    fn the_counts_buffers_carry_nothing_from_one_tick_into_the_next() {
        // Ticks that differ in everything the buffers hold: who is on duty where, under which slots, and which tracks
        // stand for which vehicle. One pair of buffers through all of them reads as fresh ones on every call do.
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0), truth(2000.0, 0.0)];
        let at = |name: TrackId, e: f64| track(name, Vec2::new(e, 0.0), Vec2::ZERO, 0);
        let (x, y, z) = (id(1, 0), id(2, 0), id(3, 0));
        let duties = [
            vec![
                on(x, 0, 3.0),
                on(y, 0, 4.0),
                handing_over(z, 0, 2001.0),
                handing_over(z, 1, 5.0),
            ],
            vec![],
            vec![on(z, 1, 1003.0), on(x, 1, 1004.0), on(y, 0, 1005.0)],
            vec![handing_over(x, 0, 2.0)],
        ];
        let tracks = [
            vec![
                vec![at(x, 3.0), at(y, 1001.0)],
                vec![at(x, 1003.0), at(z, 2.0)],
            ],
            vec![vec![]],
            vec![
                vec![at(y, 2001.0)],
                vec![at(z, 2002.0)],
                vec![at(x, 2003.0)],
            ],
            vec![vec![at(x, 3.0)]],
        ];
        let (mut reused, mut fresh) = (Evaluator::new(3), Evaluator::new(3));
        let mut scratch = IdentityScratch::default();
        for k in 0..40 {
            let (d, t) = (&duties[k % 4], &tracks[(k / 2) % 4]);
            reused.identity(&mut scratch, &v, &[1, 2, 1], d, ROUND);
            reused.names(&mut scratch, &v, t.iter().map(Vec::as_slice));
            fresh.identity(&mut IdentityScratch::default(), &v, &[1, 2, 1], d, ROUND);
            fresh.names(
                &mut IdentityScratch::default(),
                &v,
                t.iter().map(Vec::as_slice),
            );
        }
        assert_eq!(reused, fresh);
        // The premise: the run has something of each figure, so a count carried over would show.
        let i = fresh.summary(DT).identity;
        assert!(i.duplicate_custody.vehicle_ticks > 0 && i.surplus_custodians.custodian_ticks > 0);
        assert!(i.on_duty_beyond_slots.drone_ticks > i.surplus_custodians.custodian_ticks);
        let u = &i.unattended_vehicles;
        assert!(u.from_first_attended.vehicle_ticks > 0 && u.never_attended == 0);
        let n = &i.names;
        assert!(n.names_on_two_vehicles.total > 0 && n.vehicles_under_two_names.total > 0);
        assert!(n.names_on_two_vehicles.samples_with_any < n.samples);
    }

    #[test]
    fn an_evaluator_made_with_no_vehicles_counts_those_it_is_handed() {
        // `Evaluator::default()` holds no vehicle: its first tick makes room for those of the truth, and it counts as
        // one made for them does.
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let duties = [on(id(1, 0), 0, 3.0), on(id(2, 0), 0, -4.0)];
        let tracks = [vec![track(id(1, 0), Vec2::new(0.0, 0.0), Vec2::ZERO, 0)]];
        let (mut bare, mut sized) = (Evaluator::default(), Evaluator::new(2));
        // Read before any tick, it has nothing to report and does not fail.
        assert_eq!(bare.summary(DT).identity, sized.summary(DT).identity);
        let mut scratch = IdentityScratch::default();
        for ev in [&mut bare, &mut sized] {
            for _ in 0..3 {
                ev.identity(&mut scratch, &v, &[1, 1], &duties, ROUND);
                ev.names(&mut scratch, &v, tracks.iter().map(Vec::as_slice));
            }
        }
        let i = bare.summary(DT).identity;
        assert_eq!(i, sized.summary(DT).identity);
        assert_eq!((i.ticks, i.duplicate_custody.vehicle_ticks), (3, 3));
        assert_eq!(i.unattended_vehicles.never_attended, 1);
    }

    #[test]
    fn two_names_on_two_vehicles_in_one_sample_are_two_names_and_one_sample() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0), truth(2000.0, 0.0)];
        let at = |name: TrackId, e: f64| track(name, Vec2::new(e, 0.0), Vec2::ZERO, 0);
        let (x, y) = (id(1, 0), id(2, 0));
        // X is vehicles 0 and 1, and Y is vehicles 1 and 2: two names on two vehicles each, and vehicle 1 under two
        // names. `names_of` holds the one sample to one sample with any, whatever the count in it.
        let drones = vec![
            vec![at(x, 0.0), at(y, 1000.0)],
            vec![at(x, 1001.0), at(y, 2000.0)],
        ];
        assert_eq!(names_of(&v, &drones), (2, 1));
        // Over two such samples and one with neither: four names and two vehicles in all, in two samples of the three.
        let agreed = vec![vec![at(x, 0.0), at(y, 1000.0)]];
        let mut ev = Evaluator::new(3);
        let mut scratch = IdentityScratch::default();
        for sample in [&drones, &agreed, &drones] {
            ev.names(&mut scratch, &v, sample.iter().map(Vec::as_slice));
        }
        let n = ev.summary(DT).identity.names;
        let (a, b) = (&n.names_on_two_vehicles, &n.vehicles_under_two_names);
        assert_eq!((n.samples, a.total, a.samples_with_any), (3, 4, 2));
        assert_eq!((b.total, b.samples_with_any), (2, 2));
        assert_eq!((a.mean, b.mean), (4.0 / 3.0, 2.0 / 3.0));
    }

    /// A claim drone `holder` made on tick `tick`, naming `named`, as a round resolved it.
    fn read(holder: NodeId, tick: u64, named: TrackId, to: Resolved) -> Resolution {
        Resolution {
            holder,
            tick,
            named,
            to,
        }
    }

    /// The count of the claims resolved after one round: the claims `made` (drone, tick, where it held its track)
    /// against the truth `v`, then a round that read `resolutions` through `tracks`, against the same truth.
    fn resolved(
        v: &[VehicleTruth],
        tracks: &[Track],
        made: &[(NodeId, u64, f64)],
        resolutions: &[Resolution],
    ) -> ResolutionSummary {
        let mut ev = Evaluator::new(v.len());
        for &(drone, tick, e) in made {
            ev.claims(tick, 50, v, [(drone, Vec2::new(e, 0.0))].into_iter());
        }
        ev.resolutions(&mut IdentityScratch::default(), v, tracks, resolutions);
        ev.summary(DT).identity.resolutions
    }

    /// A count with `by_rule` and `by_name` as given and `read` their one claim each.
    fn one(by_rule: ResolutionCounts, by_name: ResolutionCounts) -> ResolutionSummary {
        ResolutionSummary {
            read: 1,
            by_rule,
            by_name,
            ..ResolutionSummary::default()
        }
    }

    const NONE: ResolutionCounts = ResolutionCounts {
        right_same_name: 0,
        right_other_name: 0,
        wrong_same_name: 0,
        wrong_other_name: 0,
        missed: 0,
        unresolved: 0,
        claimant_on_no_vehicle: 0,
        track_on_no_vehicle: 0,
    };

    #[test]
    fn a_claim_read_as_on_a_track_is_right_or_wrong_by_the_vehicle_that_track_stands_for() {
        // Vehicles 0, 1 and 2 a kilometre apart. The reader holds vehicle 0 as A and vehicle 1 as B, and a track C far
        // from every vehicle.
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0), truth(2000.0, 0.0)];
        let (a, b, c, x) = (id(1, 0), id(1, 1), id(1, 2), id(7, 7));
        let tracks = [
            track(a, Vec2::new(3.0, 0.0), Vec2::ZERO, 0),
            track(b, Vec2::new(1004.0, 0.0), Vec2::ZERO, 0),
            track(c, Vec2::new(5000.0, 0.0), Vec2::ZERO, 0),
        ];
        // Drone 2 holds vehicle 0 and drone 3 vehicle 1, each a few metres off.
        let made = [(2, 10, 2.0), (3, 10, 1001.0)];
        let right_same = ResolutionCounts {
            right_same_name: 1,
            ..NONE
        };
        let right_other = ResolutionCounts {
            right_other_name: 1,
            ..NONE
        };
        let wrong_same = ResolutionCounts {
            wrong_same_name: 1,
            ..NONE
        };
        let wrong_other = ResolutionCounts {
            wrong_other_name: 1,
            ..NONE
        };
        let missed = ResolutionCounts { missed: 1, ..NONE };
        // Drone 2's claim on vehicle 0, under the reader's own name for it, read as on A: right by both readings.
        assert_eq!(
            resolved(&v, &tracks, &made, &[read(2, 10, a, Resolved::Track(a))]),
            one(right_same.clone(), right_same.clone())
        );
        // Under a name the reader has no track of, read as on A: right by the rule, and by name on no track, with a
        // track of the vehicle in hand: missed.
        assert_eq!(
            resolved(&v, &tracks, &made, &[read(2, 10, x, Resolved::Track(a))]),
            one(right_other.clone(), missed.clone())
        );
        // Under the reader's name for vehicle 1, read as on A: right by the rule; by name it is on B, the wrong
        // vehicle's track.
        assert_eq!(
            resolved(&v, &tracks, &made, &[read(2, 10, b, Resolved::Track(a))]),
            one(right_other, wrong_same.clone())
        );
        // Drone 3's claim on vehicle 1, read as on A under A's own name: wrong by both.
        assert_eq!(
            resolved(&v, &tracks, &made, &[read(3, 10, a, Resolved::Track(a))]),
            one(wrong_same.clone(), wrong_same)
        );
        // The same under another name: wrong by the rule; by name, missed.
        assert_eq!(
            resolved(&v, &tracks, &made, &[read(3, 10, x, Resolved::Track(a))]),
            one(wrong_other, missed)
        );
        // Read as on C, which stands for no vehicle: counted apart, in neither right nor wrong.
        let on_none = ResolutionCounts {
            track_on_no_vehicle: 1,
            ..NONE
        };
        assert_eq!(
            resolved(&v, &tracks, &made, &[read(2, 10, c, Resolved::Track(c))]),
            one(on_none.clone(), on_none)
        );
    }

    #[test]
    fn a_claim_read_as_on_no_track_is_missed_only_if_the_reader_holds_the_vehicle() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0), truth(2000.0, 0.0)];
        let (a, x) = (id(1, 0), id(7, 7));
        // The reader holds vehicle 0 as A, and nothing of vehicles 1 and 2.
        let tracks = [track(a, Vec2::new(3.0, 0.0), Vec2::ZERO, 0)];
        // Drone 2 holds vehicle 0, drone 3 vehicle 1, and drone 5's claim is 400 m from any vehicle.
        let made = [(2, 10, 2.0), (3, 10, 1001.0), (5, 10, 1500.0)];
        let missed = ResolutionCounts { missed: 1, ..NONE };
        let unresolved = ResolutionCounts {
            unresolved: 1,
            ..NONE
        };
        let wrong_same = ResolutionCounts {
            wrong_same_name: 1,
            ..NONE
        };
        // On vehicle 0, which the reader holds: missed, whichever way it came to no track.
        assert_eq!(
            resolved(&v, &tracks, &made, &[read(2, 10, x, Resolved::Unknown)]),
            one(missed.clone(), missed.clone())
        );
        // On vehicle 1, which the reader holds no track of: rightly unresolved.
        assert_eq!(
            resolved(&v, &tracks, &made, &[read(3, 10, x, Resolved::Unknown)]),
            one(unresolved.clone(), unresolved.clone())
        );
        // Under the reader's name A and set against none, since A is another vehicle: rightly unresolved by the rule,
        // and counted among the claims set against none. By name it is on A: the wrong vehicle.
        assert_eq!(
            resolved(&v, &tracks, &made, &[read(3, 10, a, Resolved::Elsewhere)]),
            ResolutionSummary {
                set_against_none_unresolved: 1,
                ..one(unresolved, wrong_same)
            }
        );
        // Set against none though the reader's A is the claimant's vehicle: missed by the rule, and right by name.
        assert_eq!(
            resolved(&v, &tracks, &made, &[read(2, 10, a, Resolved::Elsewhere)]),
            ResolutionSummary {
                set_against_none_missed: 1,
                ..one(
                    missed,
                    ResolutionCounts {
                        right_same_name: 1,
                        ..NONE
                    }
                )
            }
        );
        // A claim whose position stood for no vehicle is counted apart, whatever it was read as.
        let apart = ResolutionCounts {
            claimant_on_no_vehicle: 1,
            ..NONE
        };
        for to in [Resolved::Track(a), Resolved::Unknown, Resolved::Elsewhere] {
            assert_eq!(
                resolved(&v, &tracks, &made, &[read(5, 10, a, to)]),
                one(apart.clone(), apart.clone()),
                "{to:?}"
            );
        }
    }

    #[test]
    fn only_a_confirmed_track_is_the_readers_track_of_a_name_or_of_a_vehicle() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let x = id(7, 7);
        // The reader's one track is on vehicle 0 under the claim's name, and tentative: by name the claim is on no
        // track, and the reader holds no track of the vehicle to have missed.
        let mut tentative = track(x, Vec2::new(3.0, 0.0), Vec2::ZERO, 0);
        tentative.status = TrackStatus::Tentative;
        let unresolved = ResolutionCounts {
            unresolved: 1,
            ..NONE
        };
        assert_eq!(
            resolved(
                &v,
                &[tentative],
                &[(2, 10, 2.0)],
                &[read(2, 10, x, Resolved::Unknown)]
            ),
            one(unresolved.clone(), unresolved)
        );
    }

    #[test]
    fn the_claimants_vehicle_is_the_one_its_claim_stood_for_when_it_was_made() {
        // Drone 2 claims at tick 10, holding its track at 2 m: vehicle 0 is there then. By the round that reads the
        // claim the vehicles have changed places, and vehicle 1 is there.
        let then = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let now = [truth(1000.0, 0.0), truth(0.0, 0.0)];
        let a = id(1, 0);
        // The reader's track A follows vehicle 0 to where it is now.
        let tracks = [track(a, Vec2::new(1003.0, 0.0), Vec2::ZERO, 0)];
        let mut ev = Evaluator::new(2);
        ev.claims(10, 50, &then, [(2, Vec2::new(2.0, 0.0))].into_iter());
        ev.resolutions(
            &mut IdentityScratch::default(),
            &now,
            &tracks,
            &[read(2, 10, a, Resolved::Track(a))],
        );
        let r = ev.summary(DT).identity.resolutions;
        assert_eq!(
            (r.by_rule.right_same_name, r.by_rule.wrong_same_name),
            (1, 0),
            "vehicle 0 then, and the reader's track stands for vehicle 0 now"
        );
        // The premise: read against the vehicle at the claim's position now, it would be wrong.
        let mut late = Evaluator::new(2);
        late.claims(10, 50, &now, [(2, Vec2::new(2.0, 0.0))].into_iter());
        late.resolutions(
            &mut IdentityScratch::default(),
            &now,
            &tracks,
            &[read(2, 10, a, Resolved::Track(a))],
        );
        assert_eq!(
            late.summary(DT)
                .identity
                .resolutions
                .by_rule
                .wrong_same_name,
            1
        );
    }

    #[test]
    fn a_claim_is_kept_through_its_lease_and_found_by_its_holder_and_tick() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let a = id(1, 0);
        let tracks = [track(a, Vec2::new(3.0, 0.0), Vec2::ZERO, 0)];
        let mut ev = Evaluator::new(2);
        let claim = |ev: &mut Evaluator, drone: NodeId, tick: u64, e: f64| {
            ev.claims(tick, 50, &v, [(drone, Vec2::new(e, 0.0))].into_iter());
        };
        // Drone 2 claims on vehicle 0 at tick 10 and on vehicle 1 at tick 20; drone 3 on vehicle 1 at tick 10.
        claim(&mut ev, 2, 10, 2.0);
        claim(&mut ev, 3, 10, 1001.0);
        claim(&mut ev, 2, 20, 1001.0);
        let count = |ev: &mut Evaluator, r: Resolution| {
            let before = ev.summary(DT).identity.resolutions;
            ev.resolutions(&mut IdentityScratch::default(), &v, &tracks, &[r]);
            let after = ev.summary(DT).identity.resolutions;
            (
                after.by_rule.right_same_name - before.by_rule.right_same_name,
                after.by_rule.wrong_same_name - before.by_rule.wrong_same_name,
                after.claims_not_kept - before.claims_not_kept,
            )
        };
        // Each claim read is set against its own claimant's vehicle at its own tick.
        assert_eq!(
            count(&mut ev, read(2, 10, a, Resolved::Track(a))),
            (1, 0, 0)
        );
        assert_eq!(
            count(&mut ev, read(2, 20, a, Resolved::Track(a))),
            (0, 1, 0)
        );
        assert_eq!(
            count(&mut ev, read(3, 10, a, Resolved::Track(a))),
            (0, 1, 0)
        );
        // A claim nobody made, by a drone that made others or by one that made none: in neither reading.
        assert_eq!(
            count(&mut ev, read(2, 15, a, Resolved::Track(a))),
            (0, 0, 1)
        );
        assert_eq!(
            count(&mut ev, read(9, 10, a, Resolved::Track(a))),
            (0, 0, 1)
        );
        // A claim is kept while it is at most a lease old at its holder's next claim, and dropped after: at tick 60
        // the claim of tick 10 is 50 ticks old and stays; at tick 61 it would be 51.
        claim(&mut ev, 2, 60, 2.0);
        assert_eq!(
            count(&mut ev, read(2, 10, a, Resolved::Track(a))),
            (1, 0, 0)
        );
        claim(&mut ev, 3, 61, 2.0);
        assert_eq!(
            count(&mut ev, read(3, 10, a, Resolved::Track(a))),
            (0, 0, 1)
        );
        assert_eq!(
            ev.identity.claimed[2],
            vec![(10, Some(0)), (20, Some(1)), (60, Some(0))]
        );
        assert_eq!(ev.identity.claimed[3], vec![(61, Some(0))]);
        let r = ev.summary(DT).identity.resolutions;
        assert_eq!(r.read, 7);
        assert_eq!(r.claims_not_kept, 3);
    }

    #[test]
    fn the_count_of_claims_resolved_resumes_from_a_snapshot_between_a_claim_and_its_reading() {
        let v = [truth(0.0, 0.0), truth(1000.0, 0.0)];
        let a = id(1, 0);
        let tracks = [track(a, Vec2::new(3.0, 0.0), Vec2::ZERO, 0)];
        let mut ev = Evaluator::new(2);
        ev.claims(10, 50, &v, [(2, Vec2::new(2.0, 0.0))].into_iter());
        ev.resolutions(
            &mut IdentityScratch::default(),
            &v,
            &tracks,
            &[read(2, 10, a, Resolved::Track(a))],
        );
        // Saved with the claim of tick 10 kept and one reading of it counted.
        let mut restored: Evaluator =
            postcard::from_bytes(&postcard::to_allocvec(&ev).unwrap()).unwrap();
        assert_eq!(restored, ev);
        for e in [&mut ev, &mut restored] {
            e.resolutions(
                &mut IdentityScratch::default(),
                &v,
                &tracks,
                &[read(2, 10, id(7, 7), Resolved::Track(a))],
            );
        }
        assert_eq!(restored, ev);
        let r = restored.summary(DT).identity.resolutions;
        assert_eq!(
            (
                r.read,
                r.by_rule.right_same_name,
                r.by_rule.right_other_name,
                r.claims_not_kept
            ),
            (2, 1, 1, 0),
            "a count begun again at the save would not know the claim"
        );
    }

    #[test]
    fn several_runs_claims_add_figure_by_figure() {
        let numbered = |k: u64| ResolutionCounts {
            right_same_name: k,
            right_other_name: 2 * k,
            wrong_same_name: 3 * k,
            wrong_other_name: 4 * k,
            missed: 5 * k,
            unresolved: 6 * k,
            claimant_on_no_vehicle: 7 * k,
            track_on_no_vehicle: 8 * k,
        };
        let summary = |k: u64| ResolutionSummary {
            read: 100 * k,
            by_rule: numbered(k),
            by_name: numbered(10 * k),
            set_against_none_missed: 9 * k,
            set_against_none_unresolved: 11 * k,
            claims_not_kept: 13 * k,
        };
        assert_eq!(summary(1).plus(&summary(2)), summary(3));
        assert_eq!(
            ResolutionSummary::default().plus(&summary(4)),
            summary(4),
            "nothing added to a count is the count"
        );
    }
}
