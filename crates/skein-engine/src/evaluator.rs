//! The evaluator (spec §6.8): measures the operator picture against truth after every tick. It
//! lives in the engine, which alone sees truth, and nothing in the simulation reads it back.
//!
//! Custody: a track holds a vehicle when the vehicle's true position is inside the track's own 3σ
//! gate (spec §6.8) and the track passes `CUSTODY_RULE` (an owner decision, see its comment). The
//! other candidate rules' custody fractions are reported beside the selected one.
//!
//! NEES is sampled only while the vehicle is held, that is with its true position inside the 3σ
//! gate of its associated operator track. That truncates the overconfident tail, so the reported
//! NEES is conditioned on custody and biased low. The samples left out are the sample ticks
//! without custody, so the truncated share is bounded by 1 − custody fraction.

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
/// breaks, identity changes, NEES sampling and position error. The M1 Valley Watch threshold is
/// set from the baseline measured under this rule.
pub const CUSTODY_RULE: CustodyRule = CustodyRule::MaxAge { max_age_s: 5.0 };

/// Every candidate rule; `Evaluation::custody_by_rule` reports each one's custody fraction.
pub const CUSTODY_RULES: [CustodyRule; 5] = [
    CustodyRule::ThreeSigma,
    CustodyRule::MaxAge { max_age_s: 5.0 },
    CustodyRule::MaxAge { max_age_s: 10.0 },
    CustodyRule::MaxSigma { max_sigma_m: 25.0 },
    CustodyRule::MaxSigma { max_sigma_m: 50.0 },
];
/// NEES is sampled this far apart (5 s), long enough for the samples to be treated as
/// independent when the chi-square bounds are computed, and only while the vehicle is held (see
/// the module comment).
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
/// 3,921 transfers on Valley Watch, seeds 1–20.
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
    error: Histogram,
    age: Histogram,
    churn: Churn,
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

    /// The vehicle–track pairs under `rule`: for each vehicle, the index of its holding track.
    fn pairs(
        rule: CustodyRule,
        tick: u64,
        dt: f64,
        truth: &[VehicleTruth],
        picture: &[Track],
    ) -> Vec<Option<usize>> {
        assign(truth.len(), picture.len(), |v, t| {
            let track = &picture[t];
            if !rule.admits(track, tick, dt) {
                return None;
            }
            let d = [
                truth[v].pos.e - track.est.x[0],
                truth[v].pos.n - track.est.x[1],
            ];
            linalg::mahalanobis2(&d, &track.est.pos_cov()).filter(|&d2| d2 <= CUSTODY_GATE)
        })
    }

    pub fn vehicles(&self) -> &[VehicleRecord] {
        &self.vehicles
    }

    /// Account a custody transfer the timeline shows (`EventKind::Custody` with a displaced holder).
    pub fn transfer(&mut self, tick: u64, track: TrackId, from: NodeId, to: NodeId) {
        self.churn.transfer(tick, track, from, to);
    }

    /// How many tracks the churn count remembers a recent transfer of.
    #[cfg(test)]
    pub(crate) fn churn_memory(&self) -> usize {
        self.churn.last.len()
    }

    /// Account one tick. `picture` is the operator picture in identity order, as the ground
    /// station keeps it; `detected[v]` tells whether some drone detected vehicle `v` this tick.
    pub fn update(
        &mut self,
        tick: u64,
        dt: f64,
        truth: &[VehicleTruth],
        picture: &[Track],
        detected: &[bool],
    ) {
        self.ticks += 1;
        for (k, rule) in CUSTODY_RULES.iter().enumerate() {
            for (v, pick) in Self::pairs(*rule, tick, dt, truth, picture)
                .iter()
                .enumerate()
            {
                if pick.is_some() {
                    self.held_by_rule[k][v] += 1;
                }
            }
        }
        let pairs = Self::pairs(self.rule, tick, dt, truth, picture);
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
            self.error
                .add(&ERROR_EDGES_M, (t.est.pos() - now.pos).norm());
            if tick.is_multiple_of(NEES_PERIOD_TICKS) {
                let e = [
                    t.est.x[0] - now.pos.e,
                    t.est.x[1] - now.pos.n,
                    t.est.x[2] - now.vel.e,
                    t.est.x[3] - now.vel.n,
                ];
                if let (Some(full), Some(pos)) = (
                    linalg::mahalanobis2(&e, &t.est.p),
                    linalg::mahalanobis2(&[e[0], e[1]], &t.est.pos_cov()),
                ) {
                    let acc = if tick - rec.steady_since >= STEADY_TICKS {
                        &mut self.nees_steady
                    } else {
                        &mut self.nees_maneuver
                    };
                    acc.samples += 1;
                    acc.sum += full;
                    acc.sum_position += pos;
                }
            }
        }
        for t in picture {
            self.age
                .add(&AGE_EDGES_S, tick.saturating_sub(t.meas_tick) as f64 * dt);
        }
        self.last_vehicle
            .retain(|id, _| picture.binary_search_by(|t| t.id.cmp(id)).is_ok());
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
            position_error_m: HistogramSummary::of(&self.error, &ERROR_EDGES_M),
            track_age_s: HistogramSummary::of(&self.age, &AGE_EDGES_S),
            churn: self
                .churn
                .summary(self.vehicles.iter().map(|v| v.held_ticks).sum(), dt),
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
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HistogramSummary {
    pub samples: u64,
    pub mean: Option<f64>,
    pub max: f64,
    /// Upper bin edges; `counts` has one more entry for values at or above the last edge.
    pub edges: Vec<f64>,
    pub counts: Vec<u64>,
}

impl HistogramSummary {
    fn of(h: &Histogram, edges: &[f64; 6]) -> Self {
        Self {
            samples: h.samples,
            mean: (h.samples > 0).then(|| h.sum / h.samples as f64),
            max: h.max,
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
    /// NEES while the vehicle was steady (straight, constant speed) and while it maneuvered.
    pub nees_steady: NeesSummary,
    pub nees_maneuvering: NeesSummary,
    /// Position error of held vehicles' tracks, m.
    pub position_error_m: HistogramSummary,
    /// Age of every operator track since its last contributing measurement, s.
    pub track_age_s: HistogramSummary,
    pub churn: ChurnSummary,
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
    }
}
