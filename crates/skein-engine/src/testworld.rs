//! Small deterministic worlds for tests, benchmarks and the parity check. `skein gen-test-tile`
//! writes these exact files to `scenarios/`.
//!
//! - `test-ridges`: 128 × 128 samples at 20 m (2.54 km square): north–south ridges with a gentle
//!   east–west swell, a perimeter road loop and two diagonal trails that meet in the middle.
//! - `straight-road`: a flat 4 × 1 km strip with one straight 3.6 km road along its middle, one
//!   vehicle and three drones patrolling the strip: the setting for the NEES consistency check
//!   (spec §13) and fusion behaviour tests. The vehicle turns back at each dead end.
//! - `crossing`: a flat 3 km square with two roads crossing at its center, four vehicles and six
//!   custody drones: identity swaps where vehicles meet (spec §8.1).

use crate::scenario::{FleetSpec, Policy, SCENARIO_FORMAT, Scenario, ScenarioBundle, VehicleSpec};
use core::f64::consts::TAU;
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::roads::{RoadClass, RoadGraph};
use skein_model::terrain::{TERRAIN_FORMAT, TerrainHeader, encode_heights};

pub const TEST_WORLD_NAME: &str = "test-ridges";
const COLS: u32 = 128;
const ROWS: u32 = 128;
const CELL: f64 = 20.0;
const OFFSET: f64 = 600.0;
const SCALE: f64 = 0.1;

pub struct TestWorldFiles {
    pub scenario_json: String,
    pub terrain_header_json: String,
    pub heights: Vec<u8>,
    pub roads_json: String,
}

fn height(e: f64, n: f64) -> f64 {
    800.0 + 50.0 * libm::sin(TAU * e / 1270.0) + 30.0 * libm::sin(TAU * n / 1905.0)
}

/// Straight polyline with a vertex at least every 100 m.
fn line(a: Vec2, b: Vec2) -> Vec<Vec2> {
    let steps = ((b - a).norm() / 100.0).ceil().max(1.0) as u32;
    (0..=steps)
        .map(|i| a + (b - a) * (f64::from(i) / f64::from(steps)))
        .collect()
}

fn test_roads() -> RoadGraph {
    let (lo, hi, mid) = (300.0, 2240.0, 1270.0);
    let nodes = vec![
        Vec2::new(lo, lo),
        Vec2::new(hi, lo),
        Vec2::new(hi, hi),
        Vec2::new(lo, hi),
        Vec2::new(mid, mid),
    ];
    let edges = vec![
        (0, 1, RoadClass::Primary, line(nodes[0], nodes[1])),
        (1, 2, RoadClass::Secondary, line(nodes[1], nodes[2])),
        (2, 3, RoadClass::Local, line(nodes[2], nodes[3])),
        (3, 0, RoadClass::Local, line(nodes[3], nodes[0])),
        (0, 4, RoadClass::Trail, line(nodes[0], nodes[4])),
        (4, 2, RoadClass::Trail, line(nodes[4], nodes[2])),
    ];
    RoadGraph::from_parts(nodes, edges).expect("test roads are valid")
}

pub fn test_ridges_files() -> TestWorldFiles {
    let mut heights_m = Vec::with_capacity((COLS * ROWS) as usize);
    for r in 0..ROWS {
        for c in 0..COLS {
            heights_m.push(height(f64::from(c) * CELL, f64::from(r) * CELL));
        }
    }
    let header = TerrainHeader {
        format: TERRAIN_FORMAT.to_owned(),
        name: TEST_WORLD_NAME.to_owned(),
        cols: COLS,
        rows: ROWS,
        cell_m: CELL,
        height_scale_m: SCALE,
        height_offset_m: OFFSET,
        heights: "height.u16".to_owned(),
        provenance: Some(serde_json::json!({ "generator": "skein_engine::testworld" })),
    };
    let center = Vec2::new(1270.0, 1270.0);
    let scenario = Scenario {
        format: SCENARIO_FORMAT.to_owned(),
        name: "Test Ridges".to_owned(),
        terrain: "tiles/test-ridges/tile.json".to_owned(),
        roads: "tiles/test-ridges/roads.json".to_owned(),
        duration_s: 600.0,
        ground_station: center,
        fleet: FleetSpec {
            count: 8,
            launch_center: center,
            launch_radius: 200.0,
            policy: Policy::Patrol,
        },
        vehicles: VehicleSpec {
            count: 4,
            start_edges: Vec::new(),
        },
        patrol: PatrolArea {
            center,
            radius: 1000.0,
        },
        areas: Vec::new(),
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
        terrain_header_json: serde_json::to_string_pretty(&header).expect("header serializes"),
        heights: encode_heights(&heights_m, OFFSET, SCALE),
        roads_json: test_roads().to_json(),
    }
}

fn bundle(f: &TestWorldFiles) -> ScenarioBundle {
    ScenarioBundle::from_parts(
        &f.scenario_json,
        &f.terrain_header_json,
        &f.heights,
        &f.roads_json,
    )
    .expect("test world is valid")
}

/// The test world exactly as the engine sees it when loaded from its files.
pub fn test_ridges_bundle() -> ScenarioBundle {
    bundle(&test_ridges_files())
}

pub const STRAIGHT_ROAD_NAME: &str = "straight-road";
const STRIP_COLS: u32 = 401;
const STRIP_ROWS: u32 = 101;
const STRIP_CELL: f64 = 10.0;
const STRIP_GROUND_M: f64 = 500.0;

pub fn straight_road_files() -> TestWorldFiles {
    let header = TerrainHeader {
        format: TERRAIN_FORMAT.to_owned(),
        name: STRAIGHT_ROAD_NAME.to_owned(),
        cols: STRIP_COLS,
        rows: STRIP_ROWS,
        cell_m: STRIP_CELL,
        height_scale_m: SCALE,
        height_offset_m: STRIP_GROUND_M,
        heights: "height.u16".to_owned(),
        provenance: Some(serde_json::json!({ "generator": "skein_engine::testworld" })),
    };
    let heights_m = vec![STRIP_GROUND_M; (STRIP_COLS * STRIP_ROWS) as usize];
    let (west, east) = (Vec2::new(200.0, 500.0), Vec2::new(3800.0, 500.0));
    let roads = RoadGraph::from_parts(
        vec![west, east],
        vec![(0, 1, RoadClass::Primary, line(west, east))],
    )
    .expect("the straight road is valid");
    let center = Vec2::new(2000.0, 500.0);
    let scenario = Scenario {
        format: SCENARIO_FORMAT.to_owned(),
        name: "Straight Road".to_owned(),
        terrain: "tiles/straight-road/tile.json".to_owned(),
        roads: "tiles/straight-road/roads.json".to_owned(),
        duration_s: 600.0,
        ground_station: center,
        fleet: FleetSpec {
            count: 3,
            launch_center: center,
            launch_radius: 100.0,
            policy: Policy::Patrol,
        },
        vehicles: VehicleSpec {
            count: 1,
            start_edges: Vec::new(),
        },
        // Waypoints keep 200 m from the tile edge, so the drones stay within 300 m of the road.
        patrol: PatrolArea {
            center,
            radius: 1800.0,
        },
        areas: Vec::new(),
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
        terrain_header_json: serde_json::to_string_pretty(&header).expect("header serializes"),
        heights: encode_heights(&heights_m, STRIP_GROUND_M, SCALE),
        roads_json: roads.to_json(),
    }
}

pub fn straight_road_bundle() -> ScenarioBundle {
    bundle(&straight_road_files())
}

pub const CROSSING_NAME: &str = "crossing";
const CROSSING_SIDE: u32 = 151;
const CROSSING_CELL: f64 = 20.0;
const CROSSING_GROUND_M: f64 = 400.0;

/// `crossing` (spec §8.1): a flat 3 km square with two straight roads crossing at its center, four
/// vehicles choosing a branch at random at the junction and turning back at the ends, and six
/// drones holding custody. Identity swaps where vehicles meet are counted and reported.
pub fn crossing_files() -> TestWorldFiles {
    let header = TerrainHeader {
        format: TERRAIN_FORMAT.to_owned(),
        name: CROSSING_NAME.to_owned(),
        cols: CROSSING_SIDE,
        rows: CROSSING_SIDE,
        cell_m: CROSSING_CELL,
        height_scale_m: SCALE,
        height_offset_m: CROSSING_GROUND_M,
        heights: "height.u16".to_owned(),
        provenance: Some(serde_json::json!({ "generator": "skein_engine::testworld" })),
    };
    let heights_m = vec![CROSSING_GROUND_M; (CROSSING_SIDE * CROSSING_SIDE) as usize];
    let c = Vec2::new(1500.0, 1500.0);
    let ends = [
        Vec2::new(200.0, 1500.0),
        Vec2::new(2800.0, 1500.0),
        Vec2::new(1500.0, 200.0),
        Vec2::new(1500.0, 2800.0),
    ];
    let mut nodes = vec![c];
    nodes.extend(ends);
    let roads = RoadGraph::from_parts(
        nodes,
        (0..4)
            .map(|k| (0, k + 1, RoadClass::Local, line(c, ends[k as usize])))
            .collect(),
    )
    .expect("the crossing roads are valid");
    let scenario = Scenario {
        format: SCENARIO_FORMAT.to_owned(),
        name: "Crossing".to_owned(),
        terrain: "tiles/crossing/tile.json".to_owned(),
        roads: "tiles/crossing/roads.json".to_owned(),
        duration_s: 600.0,
        ground_station: c,
        fleet: FleetSpec {
            count: 6,
            launch_center: c,
            launch_radius: 200.0,
            policy: Policy::Custody,
        },
        vehicles: VehicleSpec {
            count: 4,
            start_edges: Vec::new(),
        },
        patrol: PatrolArea {
            center: c,
            radius: 1200.0,
        },
        areas: Vec::new(),
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
        terrain_header_json: serde_json::to_string_pretty(&header).expect("header serializes"),
        heights: encode_heights(&heights_m, CROSSING_GROUND_M, SCALE),
        roads_json: roads.to_json(),
    }
}

pub fn crossing_bundle() -> ScenarioBundle {
    bundle(&crossing_files())
}
