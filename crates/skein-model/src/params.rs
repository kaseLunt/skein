//! Per-type parameters: drone flight (spec §5.3), sensor (§6.1), tracking (§6.2–6.3), search
//! (§6.4) and custody (§6.5–6.6). Scenario files may override any field.

use core::f64::consts::PI;
use serde::{Deserialize, Serialize};

/// A small ISR multirotor (spec §5.3). Defaults follow public figures for two Blue UAS-cleared
/// aircraft of the class, Skydio X10D and Parrot ANAFI USA. It accelerates in any direction up to
/// its tilt limit, so its turn rate at speed follows from `max_accel` (19°/s at cruise); it has no
/// fixed turn rate.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DroneParams {
    /// m/s
    pub cruise_speed: f64,
    /// m/s
    pub max_speed: f64,
    /// m/s², horizontal: a conservative figure for the class (about 27° of tilt)
    pub max_accel: f64,
    /// m/s
    pub max_climb: f64,
    /// m/s
    pub max_descent: f64,
    /// m above ground: the terrain-following guard
    pub min_agl: f64,
    /// m above ground: the lowest altitude a drone is ever commanded to (the operating floor)
    pub min_operating_agl: f64,
    /// m above ground while searching
    pub search_agl: f64,
    /// m above ground: the operating ceiling
    pub max_agl: f64,
    /// m above ground: the altitudes a custodian chooses among for an observation point
    pub observation_agl: [f64; 3],
}

impl Default for DroneParams {
    fn default() -> Self {
        Self {
            cruise_speed: 15.0,
            max_speed: 20.0,
            max_accel: 5.0,
            max_climb: 6.0,
            max_descent: 4.0,
            min_agl: 60.0,
            min_operating_agl: 120.0,
            search_agl: 250.0,
            max_agl: 400.0,
            observation_agl: [150.0, 250.0, 350.0],
        }
    }
}

impl DroneParams {
    pub fn validate(&self) -> Result<(), String> {
        let fields = [
            ("cruise_speed", self.cruise_speed),
            ("max_speed", self.max_speed),
            ("max_accel", self.max_accel),
            ("max_climb", self.max_climb),
            ("max_descent", self.max_descent),
            ("min_agl", self.min_agl),
            ("min_operating_agl", self.min_operating_agl),
            ("search_agl", self.search_agl),
            ("max_agl", self.max_agl),
        ];
        for (name, value) in fields {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("drone.{name} must be positive, found {value}"));
            }
        }
        if self.cruise_speed > self.max_speed {
            return Err("drone.cruise_speed must not exceed drone.max_speed".into());
        }
        if !(self.min_agl < self.min_operating_agl
            && self.min_operating_agl <= self.search_agl
            && self.search_agl <= self.max_agl)
        {
            return Err(
                "drone altitudes must satisfy min_agl < min_operating_agl <= search_agl <= max_agl"
                    .into(),
            );
        }
        for agl in self.observation_agl {
            if !(self.min_operating_agl <= agl && agl <= self.max_agl) {
                return Err(format!(
                    "drone.observation_agl must lie within [min_operating_agl, max_agl] = [{}, {}], \
                     found {agl}",
                    self.min_operating_agl, self.max_agl
                ));
            }
        }
        Ok(())
    }

    /// A commanded height above ground, held inside the operating band.
    pub fn operating_agl(&self, agl: f64) -> f64 {
        agl.clamp(self.min_operating_agl, self.max_agl)
    }
}

/// An abstract gimbaled electro-optical sensor (spec §6.1).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SensorParams {
    /// Maximum slant range R, m.
    pub max_range_m: f64,
    /// Field of regard: the line of sight must point at least this far below horizontal, degrees.
    pub min_depression_deg: f64,
    /// Detection probability at zero range: `Pd(r) = pd_max · (1 − (r/R)²)` per tick.
    pub pd_max: f64,
    /// Per-axis position noise at zero range, m: `σ(r) = sigma_base_m + sigma_per_m · r`.
    pub sigma_base_m: f64,
    /// Growth of the per-axis position noise with slant range, m per m.
    pub sigma_per_m: f64,
}

impl Default for SensorParams {
    fn default() -> Self {
        Self {
            max_range_m: 1500.0,
            min_depression_deg: 10.0,
            pd_max: 0.95,
            sigma_base_m: 3.0,
            sigma_per_m: 0.01,
        }
    }
}

impl SensorParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value) in [
            ("max_range_m", self.max_range_m),
            ("sigma_base_m", self.sigma_base_m),
        ] {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("sensor.{name} must be positive, found {value}"));
            }
        }
        if !(self.sigma_per_m.is_finite() && self.sigma_per_m >= 0.0) {
            return Err(format!(
                "sensor.sigma_per_m must be non-negative, found {}",
                self.sigma_per_m
            ));
        }
        if !(self.pd_max > 0.0 && self.pd_max <= 1.0) {
            return Err(format!(
                "sensor.pd_max must be in (0, 1], found {}",
                self.pd_max
            ));
        }
        if !(self.min_depression_deg >= 0.0 && self.min_depression_deg < 90.0) {
            return Err(format!(
                "sensor.min_depression_deg must be in [0, 90), found {}",
                self.min_depression_deg
            ));
        }
        Ok(())
    }

    /// Detection probability at slant range `r`; zero outside `[0, R]`.
    pub fn pd(&self, r: f64) -> f64 {
        if !(r >= 0.0 && r <= self.max_range_m) {
            return 0.0;
        }
        let x = r / self.max_range_m;
        self.pd_max * (1.0 - x * x)
    }

    /// Per-axis position noise at slant range `r`, m.
    pub fn sigma(&self, r: f64) -> f64 {
        self.sigma_base_m + self.sigma_per_m * r
    }

    /// Sine of the minimum depression angle.
    pub fn min_depression_sin(&self) -> f64 {
        libm::sin(self.min_depression_deg * (PI / 180.0))
    }
}

/// Tracking and fusion parameters (spec §6.2–6.3).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TrackingParams {
    /// Continuous white-noise-acceleration spectral density per axis, m²/s³.
    pub process_noise: f64,
    /// Per-axis velocity standard deviation of a track born from one detection, m/s.
    pub initial_speed_sd: f64,
    /// Chi-square gate on the 2-dof position Mahalanobis distance (99.9 %).
    pub gate: f64,
    /// Chi-square threshold on the 4-dof state distance below which two local tracks merge (95 %).
    pub merge_gate: f64,
    /// A tentative track is confirmed by `confirm_hits` detections within its first
    /// `confirm_window` sensing opportunities, and deleted when it cannot reach them.
    pub confirm_hits: u8,
    pub confirm_window: u8,
    /// A drone drops a track with no contributing measurement for this long, s.
    pub drone_drop_s: f64,
    /// The ground station drops a track with no contributing measurement for this long, s.
    pub station_drop_s: f64,
    /// Seconds between one drone's track reports (2 Hz).
    pub report_period_s: f64,
    /// Chi-square gate on the 2-dof position distance inside which a report fuses into the local
    /// track of the same identity (99.99 %); outside it the identity names another object.
    pub identity_gate: f64,
}

impl Default for TrackingParams {
    fn default() -> Self {
        Self {
            process_noise: 10.0,
            initial_speed_sd: 15.0,
            gate: 13.8155,
            merge_gate: 9.4877,
            confirm_hits: 2,
            confirm_window: 3,
            drone_drop_s: 15.0,
            station_drop_s: 30.0,
            report_period_s: 0.5,
            identity_gate: 18.4207,
        }
    }
}

impl TrackingParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value) in [
            ("process_noise", self.process_noise),
            ("initial_speed_sd", self.initial_speed_sd),
            ("gate", self.gate),
            ("merge_gate", self.merge_gate),
            ("drone_drop_s", self.drone_drop_s),
            ("station_drop_s", self.station_drop_s),
            ("report_period_s", self.report_period_s),
            ("identity_gate", self.identity_gate),
        ] {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("tracking.{name} must be positive, found {value}"));
            }
        }
        // Controller ruling R4: Task 4's Hungarian assignment uses 1e6 as its forbidden cost and
        // assumes gated costs are far below it, so cap both chi-square gates well under that.
        for (name, value) in [("gate", self.gate), ("merge_gate", self.merge_gate)] {
            if value > 100.0 {
                return Err(format!(
                    "tracking.{name} must be at most 100, found {value}"
                ));
            }
        }
        if !(1 <= self.confirm_hits
            && self.confirm_hits <= self.confirm_window
            && self.confirm_window <= 8)
        {
            return Err(format!(
                "tracking.confirm_hits and tracking.confirm_window must satisfy \
                 1 <= hits <= window <= 8, found {} and {}",
                self.confirm_hits, self.confirm_window
            ));
        }
        Ok(())
    }

    /// Ticks between one drone's reports, at least one.
    pub fn report_period_ticks(&self, dt: f64) -> u64 {
        (self.report_period_s / dt).round().max(1.0) as u64
    }

    /// A duration in seconds as whole ticks, at least one.
    pub fn ticks(seconds: f64, dt: f64) -> u64 {
        (seconds / dt).round().max(1.0) as u64
    }
}

/// Search (spec §6.4): the coverage grid, its gossip and the choice of cell to search.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SearchParams {
    /// Coverage grid cell size, m.
    pub cell_m: f64,
    /// Seconds between one drone's coverage updates, each gossiped at once (1 Hz).
    pub gossip_period_s: f64,
    /// Horizontal radius around the drone inside which a cell can count as observed, m.
    pub footprint_m: f64,
    /// Each coverage update tests one of this many interleaved subsets of the footprint, so every
    /// footprint cell is tested once per `footprint_stride` updates.
    pub footprint_stride: u32,
    /// The travel cost of a cell at distance `d` is `1 + d / travel_scale_m`.
    pub travel_scale_m: f64,
    /// Cells within this distance of a teammate's announced search goal are penalized, m.
    pub teammate_radius_m: f64,
    /// The score of a penalized cell is multiplied by this factor.
    pub teammate_factor: f64,
    /// A searching drone changes goal early only for a cell scoring this many times higher.
    pub reselect_ratio: f64,
    /// Staleness enters a cell's score as `s / (s + staleness_half_s)`, so search scores share
    /// the custody bids' 0–1 scale in decision records.
    pub staleness_half_s: f64,
}

impl Default for SearchParams {
    fn default() -> Self {
        Self {
            cell_m: 100.0,
            gossip_period_s: 1.0,
            footprint_m: 600.0,
            footprint_stride: 2,
            travel_scale_m: 1000.0,
            teammate_radius_m: 600.0,
            teammate_factor: 0.25,
            reselect_ratio: 1.5,
            staleness_half_s: 300.0,
        }
    }
}

impl SearchParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value) in [
            ("cell_m", self.cell_m),
            ("gossip_period_s", self.gossip_period_s),
            ("footprint_m", self.footprint_m),
            ("travel_scale_m", self.travel_scale_m),
            ("teammate_radius_m", self.teammate_radius_m),
            ("staleness_half_s", self.staleness_half_s),
        ] {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("search.{name} must be positive, found {value}"));
            }
        }
        if self.cell_m < 10.0 {
            return Err(format!(
                "search.cell_m must be at least 10, found {}",
                self.cell_m
            ));
        }
        if !(1..=16).contains(&self.footprint_stride) {
            return Err(format!(
                "search.footprint_stride must be in 1..=16, found {}",
                self.footprint_stride
            ));
        }
        if !(self.teammate_factor >= 0.0 && self.teammate_factor <= 1.0) {
            return Err(format!(
                "search.teammate_factor must be in [0, 1], found {}",
                self.teammate_factor
            ));
        }
        if !(self.reselect_ratio.is_finite() && self.reselect_ratio >= 1.0) {
            return Err(format!(
                "search.reselect_ratio must be at least 1, found {}",
                self.reselect_ratio
            ));
        }
        Ok(())
    }
}

/// Which help the stranded side may give itself (M2 spec §7.4, §17 item 5): none, or the climb. M2e adds relay tasks.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Helpers {
    #[default]
    None,
    Climb,
}

impl Helpers {
    pub fn is_none(&self) -> bool {
        *self == Self::None
    }
}

/// Who allocates custody (design note `2026-11-22-why-decentralized`): the drones among themselves by auction, or the
/// ground station for them, each drone falling back to the auction when the station's assignments stop reaching it. The
/// second is a comparison arm, never the default.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Allocation {
    #[default]
    Auction,
    Central,
}

impl Allocation {
    pub fn is_auction(&self) -> bool {
        *self == Self::Auction
    }
}

/// What a drone does under the central allocation when no assignment of the station's is live for it (the design
/// note's addenda). Read only under `Allocation::Central`.
/// - `Auction`: it falls back to the auction, the arm first measured.
/// - `Solo`: each for itself. It takes the slot it scores highest and keeps it while it holds the track; it reads no
///   teammate's claim and sends none, so nothing is outbid and no hand-over is begun.
/// - `None`: the controller alone. It goes on with the slot it was last given and its own search, and takes no slot
///   until an order names it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Fallback {
    #[default]
    Auction,
    None,
    Solo,
}

impl Fallback {
    pub fn is_auction(&self) -> bool {
        *self == Self::Auction
    }
}

/// Custody allocation (spec §6.5) and anticipatory handoff (§6.6).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct CustodyParams {
    /// Seconds between one drone's allocation rounds (1 Hz).
    pub round_period_s: f64,
    /// A claim its holder has not refreshed for this long expires, s.
    pub lease_s: f64,
    /// A bid displaces the current holder only when it exceeds the holder's bid by this fraction.
    pub hysteresis: f64,
    /// A holder's bid for the slot it holds is raised by this fraction.
    pub continuity: f64,
    /// Priority of a track outside every mission area.
    pub outside_priority: f64,
    /// A track inside a mission area of at least this priority is high priority: two slots.
    pub high_priority: f64,
    /// Predicted visibility looks this far ahead along the forecast path, s.
    pub horizon_s: f64,
    /// ... sampling it this often, s.
    pub sample_s: f64,
    /// Observation-point candidates lie on rings this far from the predicted position, m.
    pub ring_radii_m: [f64; 2],
    /// Candidates per ring and altitude.
    pub ring_bearings: u32,
    /// The travel factor of a point at distance `d` is `1 / (1 + d / travel_scale_m)`.
    pub travel_scale_m: f64,
    /// A drone bids only on tracks within this distance, m.
    pub bid_radius_m: f64,
    /// A custodian that was outbid keeps watching until its successor reports, at most this long, s.
    pub handover_timeout_s: f64,
    /// Observation planning treats the sensor's minimum depression angle as this much larger,
    /// degrees, so a chosen point keeps a margin inside the field of regard.
    pub planning_margin_deg: f64,
    /// Help the stranded side gives itself (§7.4): `none` by default, so a scenario opts in (this plan's R12).
    #[serde(skip_serializing_if = "Helpers::is_none")]
    pub helpers: Helpers,
    /// Who allocates custody: the auction by default, so a scenario or an arm opts into the central comparison arm.
    #[serde(skip_serializing_if = "Allocation::is_auction")]
    pub allocation: Allocation,
    /// Under the central allocation, what a drone with no live assignment does: the auction by default, so a scenario or
    /// an arm opts into the controller-alone comparison arm.
    #[serde(skip_serializing_if = "Fallback::is_auction")]
    pub fallback: Fallback,
    /// Resolving a claim to one of the reader's own tracks (M2 spec §5.2), and by the same rule a slot of the
    /// station's assignment and the slot a heartbeat reports. σ_c, m: the error of the claimant's estimate of its
    /// track's position, per axis, added to the reader's own covariance at the claim's tick. Each of the three is
    /// written only where a scenario sets it, so a scenario that does not is unchanged when the default is.
    #[serde(skip_serializing_if = "is_claim_sigma_m")]
    pub claim_sigma_m: f64,
    /// ... the cost, in units of d², of resolving a claim to a track of another identity than the claim names.
    #[serde(skip_serializing_if = "is_claim_mismatch")]
    pub claim_mismatch: f64,
    /// ... the gate on d², the squared Mahalanobis distance of the claim's position from the track's at the claim's
    /// tick: a claim resolves to no track beyond it.
    #[serde(skip_serializing_if = "is_claim_gate")]
    pub claim_gate: f64,
}

/// The constants for resolving a claim (M2 spec §5.2): a claimant's error of 10 m, 4.0 for another identity, and the
/// chi-square gate of 2 degrees of freedom at 99.99 %. The spec proposed 20 m for the first and these for the other
/// two. The grid of `docs/perf/identity/tuning.json` chose this point by the design note's rule: the proposed point's
/// share of claims resolved wrongly or missed was more than a twentieth above the lowest of the grid, and of the
/// points within a twentieth of the lowest this one resolved the fewest wrongly.
pub const CLAIM_SIGMA_M: f64 = 10.0;
pub const CLAIM_MISMATCH: f64 = 4.0;
pub const CLAIM_GATE: f64 = 18.42;

fn is_claim_sigma_m(v: &f64) -> bool {
    *v == CLAIM_SIGMA_M
}

fn is_claim_mismatch(v: &f64) -> bool {
    *v == CLAIM_MISMATCH
}

fn is_claim_gate(v: &f64) -> bool {
    *v == CLAIM_GATE
}

impl CustodyParams {
    /// Whether a drone with no live assignment goes on alone (the controller-alone arm): the central allocation with no
    /// fallback. Under the auction allocation `fallback` is not read.
    pub fn alone_without_orders(&self) -> bool {
        self.allocation == Allocation::Central && self.fallback == Fallback::None
    }

    /// Whether a drone with no live assignment is each for itself: the central allocation with the `solo` fallback.
    pub fn solo_without_orders(&self) -> bool {
        self.allocation == Allocation::Central && self.fallback == Fallback::Solo
    }
}

impl Default for CustodyParams {
    fn default() -> Self {
        Self {
            round_period_s: 1.0,
            lease_s: 5.0,
            hysteresis: 0.10,
            continuity: 0.05,
            outside_priority: 0.5,
            high_priority: 2.0,
            horizon_s: 20.0,
            sample_s: 2.0,
            ring_radii_m: [350.0, 700.0],
            ring_bearings: 8,
            travel_scale_m: 500.0,
            bid_radius_m: 3000.0,
            handover_timeout_s: 30.0,
            planning_margin_deg: 3.0,
            helpers: Helpers::None,
            allocation: Allocation::Auction,
            fallback: Fallback::Auction,
            claim_sigma_m: CLAIM_SIGMA_M,
            claim_mismatch: CLAIM_MISMATCH,
            claim_gate: CLAIM_GATE,
        }
    }
}

impl CustodyParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value) in [
            ("round_period_s", self.round_period_s),
            ("lease_s", self.lease_s),
            ("outside_priority", self.outside_priority),
            ("high_priority", self.high_priority),
            ("horizon_s", self.horizon_s),
            ("sample_s", self.sample_s),
            ("ring_radii_m[0]", self.ring_radii_m[0]),
            ("ring_radii_m[1]", self.ring_radii_m[1]),
            ("travel_scale_m", self.travel_scale_m),
            ("bid_radius_m", self.bid_radius_m),
            ("handover_timeout_s", self.handover_timeout_s),
        ] {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("custody.{name} must be positive, found {value}"));
            }
        }
        for (name, value) in [
            ("hysteresis", self.hysteresis),
            ("continuity", self.continuity),
        ] {
            if !(value.is_finite() && (0.0..=1.0).contains(&value)) {
                return Err(format!("custody.{name} must be in [0, 1], found {value}"));
            }
        }
        if !(self.claim_gate.is_finite() && self.claim_gate > 0.0) {
            return Err(format!(
                "custody.claim_gate must be positive, found {}",
                self.claim_gate
            ));
        }
        for (name, value) in [
            ("claim_sigma_m", self.claim_sigma_m),
            ("claim_mismatch", self.claim_mismatch),
        ] {
            if !(value.is_finite() && value >= 0.0) {
                return Err(format!(
                    "custody.{name} must be zero or more, found {value}"
                ));
            }
        }
        if !(self.planning_margin_deg >= 0.0 && self.planning_margin_deg < 30.0) {
            return Err(format!(
                "custody.planning_margin_deg must be in [0, 30), found {}",
                self.planning_margin_deg
            ));
        }
        if self.lease_s < 2.0 * self.round_period_s {
            return Err(format!(
                "custody.lease_s ({}) must be at least two allocation rounds ({} s)",
                self.lease_s,
                2.0 * self.round_period_s
            ));
        }
        let samples = self.horizon_s / self.sample_s;
        if !(1.0..=64.0).contains(&samples) {
            return Err(format!(
                "custody.horizon_s / custody.sample_s must give 1 to 64 samples, found {samples}"
            ));
        }
        if !(1..=32).contains(&self.ring_bearings) {
            return Err(format!(
                "custody.ring_bearings must be in 1..=32, found {}",
                self.ring_bearings
            ));
        }
        Ok(())
    }

    /// Forecast sample times in seconds: `0, sample_s, …` up to `horizon_s`.
    pub fn sample_times(&self) -> impl Iterator<Item = f64> + '_ {
        let n = (self.horizon_s / self.sample_s).floor() as u32;
        (0..=n).map(|k| f64::from(k) * self.sample_s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drone_defaults_describe_a_small_isr_multirotor() {
        let d = DroneParams::default();
        assert!(d.validate().is_ok());
        assert_eq!(
            (d.cruise_speed, d.max_speed, d.max_accel),
            (15.0, 20.0, 5.0)
        );
        assert_eq!((d.max_climb, d.max_descent), (6.0, 4.0));
        // A turn at cruise is bounded by the acceleration limit: radius v²/a = 45 m.
        assert_eq!(d.cruise_speed * d.cruise_speed / d.max_accel, 45.0);
        assert_eq!(
            (d.min_agl, d.min_operating_agl, d.max_agl),
            (60.0, 120.0, 400.0)
        );
        assert_eq!(d.observation_agl, [150.0, 250.0, 350.0]);
    }

    #[test]
    fn commanded_heights_stay_inside_the_operating_band() {
        let d = DroneParams::default();
        assert_eq!(d.operating_agl(60.0), 120.0);
        assert_eq!(d.operating_agl(250.0), 250.0);
        assert_eq!(d.operating_agl(900.0), 400.0);
    }

    #[test]
    fn drone_validation_names_the_field() {
        let bad = |edit: fn(&mut DroneParams)| {
            let mut d = DroneParams::default();
            edit(&mut d);
            d.validate().unwrap_err()
        };
        assert!(bad(|d| d.min_operating_agl = 50.0).contains("min_operating_agl"));
        assert!(bad(|d| d.min_operating_agl = 300.0).contains("min_operating_agl"));
        assert!(bad(|d| d.observation_agl[0] = 100.0).contains("drone.observation_agl"));
        assert!(bad(|d| d.observation_agl[2] = 450.0).contains("drone.observation_agl"));
        assert!(bad(|d| d.max_accel = 0.0).contains("drone.max_accel"));
    }

    #[test]
    fn search_and_custody_defaults_follow_the_spec() {
        let s = SearchParams::default();
        assert!(s.validate().is_ok());
        assert_eq!((s.cell_m, s.gossip_period_s), (100.0, 1.0));
        let c = CustodyParams::default();
        assert!(c.validate().is_ok());
        assert_eq!(
            (c.round_period_s, c.lease_s, c.hysteresis),
            (1.0, 5.0, 0.10)
        );
        assert_eq!((c.horizon_s, c.sample_s), (20.0, 2.0));
        let times: Vec<f64> = c.sample_times().collect();
        assert_eq!(times.len(), 11);
        assert_eq!((times[0], times[10]), (0.0, 20.0));
    }

    #[test]
    fn custody_helpers_default_to_none_and_are_written_only_when_set() {
        let c = CustodyParams::default();
        assert_eq!(c.helpers, Helpers::None);
        let json = serde_json::to_value(&c).unwrap();
        assert!(json.get("helpers").is_none(), "{json}");
        let climb: CustodyParams = serde_json::from_str(r#"{"helpers":"climb"}"#).unwrap();
        assert_eq!(climb.helpers, Helpers::Climb);
        assert_eq!(serde_json::to_value(&climb).unwrap()["helpers"], "climb");
        assert!(serde_json::from_str::<CustodyParams>(r#"{"helpers":"full"}"#).is_err());
    }

    #[test]
    fn custody_allocation_defaults_to_the_auction_and_is_written_only_when_central() {
        let c = CustodyParams::default();
        assert_eq!(c.allocation, Allocation::Auction);
        let json = serde_json::to_value(&c).unwrap();
        assert!(json.get("allocation").is_none(), "{json}");
        let central: CustodyParams = serde_json::from_str(r#"{"allocation":"central"}"#).unwrap();
        assert_eq!(central.allocation, Allocation::Central);
        assert_eq!(
            serde_json::to_value(&central).unwrap()["allocation"],
            "central"
        );
        assert!(serde_json::from_str::<CustodyParams>(r#"{"allocation":"station"}"#).is_err());
    }

    #[test]
    fn custody_fallback_defaults_to_the_auction_is_written_only_when_none_and_read_only_under_central()
     {
        let c = CustodyParams::default();
        assert_eq!(c.fallback, Fallback::Auction);
        assert!(!c.alone_without_orders());
        let json = serde_json::to_value(&c).unwrap();
        assert!(json.get("fallback").is_none(), "{json}");
        let alone: CustodyParams =
            serde_json::from_str(r#"{"allocation":"central","fallback":"none"}"#).unwrap();
        assert_eq!(alone.fallback, Fallback::None);
        assert!(alone.alone_without_orders());
        assert_eq!(serde_json::to_value(&alone).unwrap()["fallback"], "none");
        // The central arm as first measured: the auction is its fallback.
        let central: CustodyParams = serde_json::from_str(r#"{"allocation":"central"}"#).unwrap();
        assert!(!central.alone_without_orders());
        assert!(
            serde_json::to_value(&central)
                .unwrap()
                .get("fallback")
                .is_none()
        );
        // Under the auction there are no orders to be without: the option is not read.
        let unread: CustodyParams = serde_json::from_str(r#"{"fallback":"none"}"#).unwrap();
        assert!(!unread.alone_without_orders());
        // Each for itself: its own option, read under central alone, and neither of the others.
        let solo: CustodyParams =
            serde_json::from_str(r#"{"allocation":"central","fallback":"solo"}"#).unwrap();
        assert_eq!(solo.fallback, Fallback::Solo);
        assert!(solo.solo_without_orders() && !solo.alone_without_orders());
        assert!(!alone.solo_without_orders() && !central.solo_without_orders());
        assert_eq!(serde_json::to_value(&solo).unwrap()["fallback"], "solo");
        let unread: CustodyParams = serde_json::from_str(r#"{"fallback":"solo"}"#).unwrap();
        assert!(!unread.solo_without_orders());
        assert!(serde_json::from_str::<CustodyParams>(r#"{"fallback":"search"}"#).is_err());
    }

    #[test]
    fn search_and_custody_validation_names_the_field() {
        let s = |edit: fn(&mut SearchParams)| {
            let mut p = SearchParams::default();
            edit(&mut p);
            p.validate().unwrap_err()
        };
        assert!(s(|p| p.cell_m = 5.0).contains("search.cell_m"));
        assert!(s(|p| p.footprint_stride = 0).contains("search.footprint_stride"));
        assert!(s(|p| p.teammate_factor = 1.5).contains("search.teammate_factor"));
        assert!(s(|p| p.reselect_ratio = 0.5).contains("search.reselect_ratio"));
        let c = |edit: fn(&mut CustodyParams)| {
            let mut p = CustodyParams::default();
            edit(&mut p);
            p.validate().unwrap_err()
        };
        assert!(c(|p| p.lease_s = 1.0).contains("custody.lease_s"));
        assert!(c(|p| p.hysteresis = -0.1).contains("custody.hysteresis"));
        assert!(c(|p| p.sample_s = 0.1).contains("custody.horizon_s / custody.sample_s"));
        assert!(c(|p| p.ring_bearings = 0).contains("custody.ring_bearings"));
        assert!(c(|p| p.planning_margin_deg = 45.0).contains("custody.planning_margin_deg"));
        assert!(c(|p| p.ring_radii_m[1] = f64::NAN).contains("custody.ring_radii_m[1]"));
        assert!(c(|p| p.claim_gate = 0.0).contains("custody.claim_gate"));
        assert!(c(|p| p.claim_gate = f64::INFINITY).contains("custody.claim_gate"));
        assert!(c(|p| p.claim_sigma_m = -1.0).contains("custody.claim_sigma_m"));
        assert!(c(|p| p.claim_mismatch = f64::NAN).contains("custody.claim_mismatch"));
    }

    /// The three constants by which a claim is resolved are the tuned point by default (the M2 spec's proposals but
    /// for the claimant's error, 10 m where the spec proposed 20), a scenario may set any of them, and one that sets
    /// none writes none.
    #[test]
    fn a_claims_resolution_has_the_tuned_constants_unless_a_scenario_sets_them() {
        let d = CustodyParams::default();
        assert_eq!(
            (d.claim_sigma_m, d.claim_mismatch, d.claim_gate),
            (10.0, 4.0, 18.42)
        );
        let written = serde_json::to_value(&d).unwrap();
        for key in ["claim_sigma_m", "claim_mismatch", "claim_gate"] {
            assert!(
                written.get(key).is_none(),
                "{key} is written at its default"
            );
        }
        let set: CustodyParams = serde_json::from_str(
            r#"{"claim_sigma_m":30.0,"claim_mismatch":0.0,"claim_gate":9.21}"#,
        )
        .unwrap();
        assert_eq!(
            (set.claim_sigma_m, set.claim_mismatch, set.claim_gate),
            (30.0, 0.0, 9.21)
        );
        // Zero is a value of the first two: a claimant taken at its word, and an identity that weighs nothing.
        assert_eq!(set.validate(), Ok(()));
        assert_eq!(
            CustodyParams {
                claim_sigma_m: 0.0,
                ..set.clone()
            }
            .validate(),
            Ok(())
        );
        let again = serde_json::to_value(&set).unwrap();
        assert_eq!(
            (
                &again["claim_sigma_m"],
                &again["claim_mismatch"],
                &again["claim_gate"]
            ),
            (
                &serde_json::json!(30.0),
                &serde_json::json!(0.0),
                &serde_json::json!(9.21)
            )
        );
        assert_eq!(serde_json::from_value::<CustodyParams>(again).unwrap(), set);
    }

    #[test]
    fn sensor_defaults_follow_the_spec() {
        let s = SensorParams::default();
        assert!(s.validate().is_ok());
        assert_eq!(s.pd(0.0), 0.95);
        assert_eq!(s.pd(750.0), 0.95 * 0.75);
        assert_eq!(s.pd(1500.0), 0.0);
        assert_eq!(s.pd(1500.1), 0.0);
        assert_eq!(s.pd(-1.0), 0.0);
        assert_eq!(s.sigma(0.0), 3.0);
        assert_eq!(s.sigma(1000.0), 13.0);
        assert!((s.min_depression_sin() - 0.173_648_177_666_930_3).abs() < 1e-15);
    }

    #[test]
    fn sensor_validation_names_the_field() {
        let bad = |edit: fn(&mut SensorParams)| {
            let mut s = SensorParams::default();
            edit(&mut s);
            s.validate().unwrap_err()
        };
        assert!(bad(|s| s.max_range_m = 0.0).contains("sensor.max_range_m"));
        assert!(bad(|s| s.pd_max = 1.5).contains("sensor.pd_max"));
        assert!(bad(|s| s.pd_max = f64::NAN).contains("sensor.pd_max"));
        assert!(bad(|s| s.min_depression_deg = 90.0).contains("sensor.min_depression_deg"));
        assert!(bad(|s| s.sigma_per_m = -0.1).contains("sensor.sigma_per_m"));
    }

    #[test]
    fn tracking_defaults_are_valid_and_convert_to_ticks() {
        let t = TrackingParams::default();
        assert!(t.validate().is_ok());
        assert_eq!(t.report_period_ticks(0.1), 5);
        assert_eq!(TrackingParams::ticks(t.drone_drop_s, 0.1), 150);
        assert_eq!(TrackingParams::ticks(t.station_drop_s, 0.1), 300);
    }

    #[test]
    fn periods_shorter_than_a_tick_round_up_to_one_tick() {
        let t = TrackingParams {
            report_period_s: 0.01,
            ..TrackingParams::default()
        };
        assert_eq!(t.report_period_ticks(0.1), 1);
        assert_eq!(TrackingParams::ticks(0.001, 0.1), 1);
    }

    #[test]
    fn tracking_validation_names_the_field() {
        let bad = |edit: fn(&mut TrackingParams)| {
            let mut t = TrackingParams::default();
            edit(&mut t);
            t.validate().unwrap_err()
        };
        assert!(bad(|t| t.process_noise = 0.0).contains("tracking.process_noise"));
        assert!(bad(|t| t.gate = f64::INFINITY).contains("tracking.gate"));
        assert!(bad(|t| t.confirm_hits = 0).contains("tracking.confirm_hits"));
        assert!(bad(|t| t.confirm_hits = 4).contains("tracking.confirm_hits"));
        assert!(bad(|t| t.confirm_window = 9).contains("tracking.confirm_window"));
        assert!(bad(|t| t.identity_gate = 0.0).contains("tracking.identity_gate"));
        // Controller ruling R4: Task 4's Hungarian assignment uses 1e6 as its forbidden cost and
        // assumes gated costs are far below it, so gate and merge_gate are capped at 100.
        assert!(bad(|t| t.gate = 250.0).contains("tracking.gate must be at most 100, found 250"));
        assert!(
            bad(|t| t.merge_gate = 150.0)
                .contains("tracking.merge_gate must be at most 100, found 150")
        );
    }
}
