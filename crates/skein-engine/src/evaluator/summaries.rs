//! Read-only summary structs emitted by `Evaluator::summary`.

use super::{ChurnSummary, CustodyRule, Histogram, IdentitySummary, NeesAccumulator, PictureAge};
use serde::Serialize;
use skein_model::stats::mean_bounds_95;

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
    pub(super) fn of(a: &NeesAccumulator) -> Self {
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
    pub(super) fn of(h: &Histogram, edges: &[f64; 6]) -> Self {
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
    /// The nearest rank over the bins: the upper edge of the first bin at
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
    pub(super) fn of(h: &Histogram, edges: &[f64; 6]) -> Self {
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
