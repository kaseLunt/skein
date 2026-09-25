//! A small deterministic world for tests, benchmarks and the parity check.
//!
//! 128 × 128 samples at 20 m (2.54 km square): north–south ridges with a gentle east–west swell,
//! a perimeter road loop and two diagonal trails that meet in the middle. `skein gen-test-tile`
//! writes these exact files to `scenarios/`.

use crate::scenario::{FleetSpec, SCENARIO_FORMAT, Scenario, ScenarioBundle, VehicleSpec};
use core::f64::consts::TAU;
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
use skein_model::params::{DroneParams, SensorParams, TrackingParams};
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
        },
        vehicles: VehicleSpec { count: 4 },
        patrol: PatrolArea {
            center,
            radius: 1000.0,
        },
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
        terrain_header_json: serde_json::to_string_pretty(&header).expect("header serializes"),
        heights: encode_heights(&heights_m, OFFSET, SCALE),
        roads_json: test_roads().to_json(),
    }
}

/// The test world exactly as the engine sees it when loaded from its files.
pub fn test_ridges_bundle() -> ScenarioBundle {
    let f = test_ridges_files();
    ScenarioBundle::from_parts(
        &f.scenario_json,
        &f.terrain_header_json,
        &f.heights,
        &f.roads_json,
    )
    .expect("test world is valid")
}
