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
//! NEES and position error use the *full association* (`full_pairs`): the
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
/// measured under this rule. NEES and position error use the full association instead.
pub const CUSTODY_RULE: CustodyRule = CustodyRule::MaxAge { max_age_s: 5.0 };

/// A full-association pair is *fresh* while its track's newest contributing measurement is at
/// most this many ticks old, `now − meas_tick ≤ FRESH_TICKS`, and *stale* after (spec §6.8): 5 s, the age `CUSTODY_RULE` admits.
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

mod identity;
mod summaries;

pub use identity::{
    BridgedSummary, EpisodeSummary, FromFirstAttended, IdentityScratch, IdentitySummary, NameCount,
    NamesSummary, OnDutySummary, ResolutionCounts, ResolutionSummary, SurplusSummary,
    UnattendedSummary,
};
use identity::{Identity, Standing};
pub use summaries::{
    DetectionSummary, ErrorSummary, Evaluation, HistogramSummary, NeesSummary, RuleCustody,
    VehicleSummary,
};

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

    /// The full association (spec §6.8): for each vehicle, the index of its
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

#[cfg(test)]
mod tests;
