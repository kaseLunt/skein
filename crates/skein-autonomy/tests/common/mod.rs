//! A flat test world and view builders shared by the perception tests.
#![allow(dead_code, reason = "each test file uses a different subset")]

use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::CellGrid;
use skein_model::msg::{Dest, Message, PatrolArea, Payload, TrackId, TrackReport};
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::radio::RadioParams;
use skein_model::rng::AgentKey;
use skein_model::roads::RoadGraph;
use skein_model::sensor::Detection;
use skein_model::terrain::Terrain;
use skein_model::view::{LocalView, MissionPublic, NavState, PublicMap, StationView};

pub const DT: f64 = 0.1;
pub const GROUND_M: f64 = 500.0;

pub struct World {
    pub terrain: Terrain,
    pub roads: RoadGraph,
    pub mission: MissionPublic,
    pub params: DroneParams,
    pub sensor: SensorParams,
    pub tracking: TrackingParams,
    pub search: SearchParams,
    pub custody: CustodyParams,
    pub radio: RadioParams,
}

/// 3,000 m square, flat at 500 m.
pub fn world() -> World {
    let area = PatrolArea {
        center: Vec2::new(1500.0, 1500.0),
        radius: 1000.0,
    };
    World {
        terrain: Terrain::from_heights("flat", 301, 301, 10.0, vec![GROUND_M; 301 * 301]).unwrap(),
        roads: RoadGraph::empty(),
        mission: MissionPublic::new(
            Vec2::new(1500.0, 1500.0),
            area,
            Vec::new(),
            CellGrid::covering(3000.0, 3000.0, 100.0),
        ),
        params: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
        radio: RadioParams::default(),
    }
}

/// A drone at `pos`, 250 m above the ground.
pub fn drone_view<'a>(
    w: &'a World,
    tick: u64,
    id: u32,
    pos: Vec2,
    inbox: &'a [Message],
    observations: &'a [Detection],
) -> LocalView<'a> {
    LocalView {
        tick,
        dt: DT,
        id,
        nav: NavState {
            pos: pos.with_up(GROUND_M + 250.0),
            vel: Vec3::ZERO,
        },
        guarded: false,
        inbox,
        observations,
        map: PublicMap {
            terrain: &w.terrain,
            roads: &w.roads,
        },
        mission: &w.mission,
        params: &w.params,
        sensor: &w.sensor,
        tracking: &w.tracking,
        search: &w.search,
        custody: &w.custody,
        radio: &w.radio,
        radio_observation: None,
        rng_key: AgentKey::derive(1, id),
    }
}

pub fn station_view<'a>(w: &'a World, tick: u64, inbox: &'a [Message]) -> StationView<'a> {
    StationView {
        tick,
        dt: DT,
        inbox,
        operator_inputs: &[],
        map: PublicMap {
            terrain: &w.terrain,
            roads: &w.roads,
        },
        mission: &w.mission,
        tracking: &w.tracking,
        radio: &w.radio,
        radio_observation: None,
        antenna_m: 2.0,
        drone: &w.params,
        sensor: &w.sensor,
        custody: &w.custody,
    }
}

/// A detection at `pos` with 5 m noise per axis.
pub fn det(tick: u64, pos: Vec2) -> Detection {
    Detection {
        tick,
        pos,
        cov: [[25.0, 0.0], [0.0, 25.0]],
    }
}

/// A broadcast report of track `id` from `source`, sent at `sent_tick`.
pub fn report(source: u32, sent_tick: u64, id: TrackId, pos: Vec2, vel: Vec2) -> Message {
    Message {
        from: source,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::TrackReport(TrackReport {
            id,
            state: [pos.e, pos.n, vel.e, vel.n],
            cov: [
                [16.0, 0.0, 4.0, 0.0],
                [0.0, 16.0, 0.0, 4.0],
                [4.0, 0.0, 9.0, 0.0],
                [0.0, 4.0, 0.0, 9.0],
            ],
            meas_tick: sent_tick,
            source,
        }),
    }
}

pub fn id(origin: u32, seq: u32) -> TrackId {
    TrackId { origin, seq }
}
