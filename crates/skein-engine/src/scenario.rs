//! Scenario files and the loaded bundle the engine runs.

use crate::TICK_HZ;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::MissionArea;
use skein_model::msg::PatrolArea;
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::roads::{RoadError, RoadGraph};
use skein_model::terrain::{Terrain, TerrainError};

pub const SCENARIO_FORMAT: &str = "skein-scenario-v1";
/// Longest accepted scenario, seconds.
pub const MAX_DURATION_S: f64 = 1_000_000.0;
/// Largest accepted `fleet.count`.
pub const MAX_DRONES: u32 = 10_000;
/// Largest accepted `vehicles.count`.
pub const MAX_VEHICLES: u32 = 10_000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub format: String,
    pub name: String,
    /// Terrain header file, relative to the scenario file.
    pub terrain: String,
    /// Road graph file, relative to the scenario file.
    pub roads: String,
    pub duration_s: f64,
    pub ground_station: Vec2,
    pub fleet: FleetSpec,
    pub vehicles: VehicleSpec,
    pub patrol: PatrolArea,
    /// Mission areas and their priorities (spec §5.5); none means the whole tile at priority 1.
    #[serde(default)]
    pub areas: Vec<MissionArea>,
    #[serde(default)]
    pub drone: DroneParams,
    #[serde(default)]
    pub sensor: SensorParams,
    #[serde(default)]
    pub tracking: TrackingParams,
    #[serde(default)]
    pub search: SearchParams,
    #[serde(default)]
    pub custody: CustodyParams,
}

/// The decision policy every drone of the fleet runs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Policy {
    /// M0: random waypoints inside the patrol area, reporting every track observed.
    #[default]
    Patrol,
    /// M1: search the mission areas and hold custody of tracks (spec §6.4–6.6).
    Custody,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FleetSpec {
    pub count: u32,
    pub launch_center: Vec2,
    pub launch_radius: f64,
    #[serde(default)]
    pub policy: Policy,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VehicleSpec {
    pub count: u32,
    /// Road edges vehicles start on (spec §5.5 "start roads"); empty means any edge.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub start_edges: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum ScenarioError {
    Json(String),
    Terrain(TerrainError),
    Roads(RoadError),
    Invalid(String),
}

impl std::fmt::Display for ScenarioError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Json(m) => write!(f, "scenario JSON: {m}"),
            Self::Terrain(e) => write!(f, "terrain: {e}"),
            Self::Roads(e) => write!(f, "roads: {e}"),
            Self::Invalid(m) => write!(f, "invalid scenario: {m}"),
        }
    }
}

impl std::error::Error for ScenarioError {}

impl Scenario {
    pub fn from_json(json: &str) -> Result<Self, ScenarioError> {
        serde_json::from_str(json).map_err(|e| ScenarioError::Json(e.to_string()))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct ScenarioBundle {
    pub scenario: Scenario,
    pub terrain: Terrain,
    pub roads: RoadGraph,
}

fn invalid(message: String) -> Result<(), ScenarioError> {
    Err(ScenarioError::Invalid(message))
}

impl ScenarioBundle {
    pub fn from_parts(
        scenario_json: &str,
        terrain_header_json: &str,
        height_bytes: &[u8],
        roads_json: &str,
    ) -> Result<Self, ScenarioError> {
        let scenario = Scenario::from_json(scenario_json)?;
        let terrain = Terrain::from_parts(terrain_header_json, height_bytes)
            .map_err(ScenarioError::Terrain)?;
        let roads = RoadGraph::from_json(roads_json).map_err(ScenarioError::Roads)?;
        let bundle = Self {
            scenario,
            terrain,
            roads,
        };
        bundle.validate()?;
        Ok(bundle)
    }

    pub fn validate(&self) -> Result<(), ScenarioError> {
        let s = &self.scenario;
        if s.format != SCENARIO_FORMAT {
            return invalid(format!(
                "expected format {SCENARIO_FORMAT}, found {}",
                s.format
            ));
        }
        if !(s.duration_s.is_finite() && s.duration_s > 0.0) {
            return invalid(format!(
                "duration_s must be positive, found {}",
                s.duration_s
            ));
        }
        // Sanity bounds: far beyond any real scenario, they turn a corrupt file into a clear error.
        if s.duration_s > MAX_DURATION_S {
            return invalid(format!(
                "duration_s must be at most {MAX_DURATION_S}, found {}",
                s.duration_s
            ));
        }
        for (label, count, max) in [
            ("fleet.count", s.fleet.count, MAX_DRONES),
            ("vehicles.count", s.vehicles.count, MAX_VEHICLES),
        ] {
            if count > max {
                return invalid(format!("{label} must be at most {max}, found {count}"));
            }
        }
        for (label, p) in [
            ("ground_station", s.ground_station),
            ("fleet.launch_center", s.fleet.launch_center),
            ("patrol.center", s.patrol.center),
        ] {
            if !self.terrain.contains(p) {
                return invalid(format!(
                    "{label} ({:.0}, {:.0}) is outside the {:.0} × {:.0} m tile",
                    p.e,
                    p.n,
                    self.terrain.width_m(),
                    self.terrain.depth_m()
                ));
            }
        }
        if !(s.fleet.launch_radius.is_finite() && s.fleet.launch_radius >= 0.0) {
            return invalid(format!(
                "fleet.launch_radius must be non-negative, found {}",
                s.fleet.launch_radius
            ));
        }
        if !(s.patrol.radius.is_finite() && s.patrol.radius > 0.0) {
            return invalid(format!(
                "patrol.radius must be positive, found {}",
                s.patrol.radius
            ));
        }
        if s.vehicles.count > 0 && self.roads.is_empty() {
            return invalid(format!(
                "vehicles.count is {} but the road graph is empty",
                s.vehicles.count
            ));
        }
        let edges = self.roads.edges().len();
        if let Some(e) = s
            .vehicles
            .start_edges
            .iter()
            .find(|&&e| e as usize >= edges)
        {
            return invalid(format!(
                "vehicles.start_edges names edge {e}, but the road graph has {edges} edges"
            ));
        }
        for (i, area) in s.areas.iter().enumerate() {
            area.validate(&format!("areas[{i}]"))
                .map_err(ScenarioError::Invalid)?;
        }
        s.drone.validate().map_err(ScenarioError::Invalid)?;
        s.sensor.validate().map_err(ScenarioError::Invalid)?;
        s.tracking.validate().map_err(ScenarioError::Invalid)?;
        s.search.validate().map_err(ScenarioError::Invalid)?;
        s.custody.validate().map_err(ScenarioError::Invalid)
    }

    pub fn duration_ticks(&self) -> u64 {
        (self.scenario.duration_s * f64::from(TICK_HZ)).round() as u64
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::test_ridges_files;

    fn with(edit: impl FnOnce(&mut Scenario)) -> Result<ScenarioBundle, ScenarioError> {
        let f = test_ridges_files();
        let mut s = Scenario::from_json(&f.scenario_json).unwrap();
        edit(&mut s);
        ScenarioBundle::from_parts(
            &serde_json::to_string(&s).unwrap(),
            &f.terrain_header_json,
            &f.heights,
            &f.roads_json,
        )
    }

    #[test]
    fn test_world_files_form_a_valid_bundle() {
        let b = with(|_| {}).unwrap();
        assert_eq!(b.terrain.name(), "test-ridges");
        assert_eq!(b.scenario.fleet.count, 8);
        assert_eq!(b.duration_ticks(), 6000);
        assert!(!b.roads.is_empty());
    }

    #[test]
    fn rejects_points_outside_the_tile() {
        let err = with(|s| s.ground_station = Vec2::new(-10.0, 50.0)).unwrap_err();
        assert!(err.to_string().contains("ground_station"), "{err}");
        let err = with(|s| s.patrol.center = Vec2::new(10_000.0, 50.0)).unwrap_err();
        assert!(err.to_string().contains("patrol.center"), "{err}");
    }

    #[test]
    fn rejects_bad_values() {
        assert!(with(|s| s.duration_s = 0.0).is_err());
        assert!(with(|s| s.patrol.radius = -1.0).is_err());
        assert!(with(|s| s.fleet.launch_radius = f64::NAN).is_err());
        assert!(with(|s| s.format = "other".into()).is_err());
        let err = with(|s| s.drone.min_agl = 500.0).unwrap_err();
        assert!(err.to_string().contains("min_agl"), "{err}");
        let err = with(|s| s.sensor.max_range_m = -1.0).unwrap_err();
        assert!(err.to_string().contains("sensor.max_range_m"), "{err}");
        let err = with(|s| s.tracking.confirm_window = 1).unwrap_err();
        assert!(err.to_string().contains("tracking.confirm_hits"), "{err}");
    }

    #[test]
    fn sensor_and_tracking_sections_are_optional_and_strict() {
        let f = test_ridges_files();
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        let obj = v.as_object_mut().unwrap();
        obj.remove("sensor");
        obj.remove("tracking");
        let s = Scenario::from_json(&v.to_string()).unwrap();
        assert_eq!(s.sensor, SensorParams::default());
        assert_eq!(s.tracking, TrackingParams::default());
        let typo = f
            .scenario_json
            .replacen("\"max_range_m\"", "\"max_rang_m\"", 1);
        assert!(Scenario::from_json(&typo).is_err());
    }

    #[test]
    fn mission_areas_and_start_edges_load_and_validate() {
        let b = with(|s| {
            s.vehicles.start_edges = vec![0, 2];
            s.areas = vec![MissionArea {
                name: "north".into(),
                priority: 2.0,
                polygon: vec![
                    Vec2::new(0.0, 1500.0),
                    Vec2::new(2540.0, 1500.0),
                    Vec2::new(2540.0, 2540.0),
                ],
            }];
        })
        .unwrap();
        assert_eq!(b.scenario.areas[0].priority, 2.0);
        assert_eq!(b.scenario.vehicles.start_edges, vec![0, 2]);
        let err = with(|s| s.vehicles.start_edges = vec![99]).unwrap_err();
        assert!(
            err.to_string()
                .contains("vehicles.start_edges names edge 99"),
            "{err}"
        );
        let err = with(|s| {
            s.areas = vec![MissionArea {
                name: "line".into(),
                priority: 1.0,
                polygon: vec![Vec2::new(0.0, 0.0), Vec2::new(1.0, 1.0)],
            }]
        })
        .unwrap_err();
        assert!(err.to_string().contains("areas[0].polygon"), "{err}");
        let err = with(|s| s.custody.lease_s = 0.5).unwrap_err();
        assert!(err.to_string().contains("custody.lease_s"), "{err}");
        let err = with(|s| s.search.cell_m = 1.0).unwrap_err();
        assert!(err.to_string().contains("search.cell_m"), "{err}");
    }

    #[test]
    fn the_new_sections_are_optional_and_strict() {
        let f = test_ridges_files();
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        let obj = v.as_object_mut().unwrap();
        for key in ["areas", "search", "custody"] {
            obj.remove(key);
        }
        let s = Scenario::from_json(&v.to_string()).unwrap();
        assert!(s.areas.is_empty() && s.vehicles.start_edges.is_empty());
        assert_eq!(s.search, SearchParams::default());
        assert_eq!(s.custody, CustodyParams::default());
        let typo = f.scenario_json.replacen("\"lease_s\"", "\"lease\"", 1);
        assert!(Scenario::from_json(&typo).is_err());
    }

    #[test]
    fn the_fleet_policy_defaults_to_patrol_and_reads_custody() {
        let f = test_ridges_files();
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        v["fleet"].as_object_mut().unwrap().remove("policy");
        assert_eq!(
            Scenario::from_json(&v.to_string()).unwrap().fleet.policy,
            Policy::Patrol
        );
        v["fleet"]["policy"] = serde_json::json!("custody");
        assert_eq!(
            Scenario::from_json(&v.to_string()).unwrap().fleet.policy,
            Policy::Custody
        );
        v["fleet"]["policy"] = serde_json::json!("auction");
        assert!(Scenario::from_json(&v.to_string()).is_err());
    }

    #[test]
    fn rejects_sizes_beyond_the_sanity_bounds() {
        assert!(with(|s| s.duration_s = 1_000_000.0).is_ok());
        let err = with(|s| s.duration_s = 1_000_000.5).unwrap_err();
        assert!(
            err.to_string()
                .contains("duration_s must be at most 1000000"),
            "{err}"
        );
        assert!(with(|s| s.fleet.count = 10_000).is_ok());
        let err = with(|s| s.fleet.count = 10_001).unwrap_err();
        assert!(
            err.to_string()
                .contains("fleet.count must be at most 10000"),
            "{err}"
        );
        assert!(with(|s| s.vehicles.count = 10_000).is_ok());
        let err = with(|s| s.vehicles.count = 10_001).unwrap_err();
        assert!(
            err.to_string()
                .contains("vehicles.count must be at most 10000"),
            "{err}"
        );
    }

    #[test]
    fn rejects_vehicles_without_roads() {
        let f = test_ridges_files();
        let empty = r#"{"format":"skein-roads-v1","nodes":[],"edges":[]}"#;
        let err =
            ScenarioBundle::from_parts(&f.scenario_json, &f.terrain_header_json, &f.heights, empty)
                .unwrap_err();
        assert!(err.to_string().contains("road graph is empty"), "{err}");
    }

    #[test]
    fn reports_which_file_is_broken() {
        let f = test_ridges_files();
        let e = ScenarioBundle::from_parts("{", &f.terrain_header_json, &f.heights, &f.roads_json)
            .unwrap_err();
        assert!(e.to_string().starts_with("scenario JSON"), "{e}");
        let e = ScenarioBundle::from_parts(
            &f.scenario_json,
            &f.terrain_header_json,
            &f.heights[1..],
            &f.roads_json,
        )
        .unwrap_err();
        assert!(e.to_string().starts_with("terrain"), "{e}");
        let e =
            ScenarioBundle::from_parts(&f.scenario_json, &f.terrain_header_json, &f.heights, "[")
                .unwrap_err();
        assert!(e.to_string().starts_with("roads"), "{e}");
        let unknown = f.scenario_json.replacen('{', r#"{"surprise": 1,"#, 1);
        assert!(
            ScenarioBundle::from_parts(&unknown, &f.terrain_header_json, &f.heights, &f.roads_json)
                .is_err()
        );
    }
}
