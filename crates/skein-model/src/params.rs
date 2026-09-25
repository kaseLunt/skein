//! Per-type parameters: drone flight (spec §5.3), sensor (§6.1) and tracking (§6.2–6.3).
//! Scenario files may override any field.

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
