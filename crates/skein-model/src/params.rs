//! Per-type drone parameters (spec §5.3). Scenario files may override any field.

use core::f64::consts::FRAC_PI_3;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DroneParams {
    /// m/s
    pub cruise_speed: f64,
    /// m/s
    pub max_speed: f64,
    /// m/s², horizontal
    pub max_accel: f64,
    /// rad/s
    pub max_turn_rate: f64,
    /// m/s
    pub max_climb: f64,
    /// m/s
    pub max_descent: f64,
    /// m above ground: the terrain-following guard
    pub min_agl: f64,
    /// m above ground while searching
    pub search_agl: f64,
    /// m above ground
    pub max_agl: f64,
}

impl Default for DroneParams {
    fn default() -> Self {
        Self {
            cruise_speed: 18.0,
            max_speed: 25.0,
            max_accel: 4.0,
            max_turn_rate: FRAC_PI_3,
            max_climb: 5.0,
            max_descent: 5.0,
            min_agl: 60.0,
            search_agl: 250.0,
            max_agl: 400.0,
        }
    }
}

impl DroneParams {
    pub fn validate(&self) -> Result<(), String> {
        let fields = [
            ("cruise_speed", self.cruise_speed),
            ("max_speed", self.max_speed),
            ("max_accel", self.max_accel),
            ("max_turn_rate", self.max_turn_rate),
            ("max_climb", self.max_climb),
            ("max_descent", self.max_descent),
            ("min_agl", self.min_agl),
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
        if !(self.min_agl < self.search_agl && self.search_agl <= self.max_agl) {
            return Err("drone altitudes must satisfy min_agl < search_agl <= max_agl".into());
        }
        Ok(())
    }
}
