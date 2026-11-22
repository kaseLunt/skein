use skein_autonomy::{
    CustodyBrain, DroneAutonomy, HEARTBEAT_PERIOD_TICKS, PatrolBrain, StationBrain,
};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::CellGrid;
use skein_model::msg::{
    Dest, GROUND_STATION, Heartbeat, Message, OperatorInput, PatrolArea, Payload,
};
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::radio::RadioParams;
use skein_model::rng::AgentKey;
use skein_model::roads::RoadGraph;
use skein_model::terrain::Terrain;
use skein_model::view::{
    Activity, Intents, LocalView, MissionPublic, NavState, PublicMap, Reason, StationIntents,
    StationView,
};

struct World {
    terrain: Terrain,
    roads: RoadGraph,
    mission: MissionPublic,
    params: DroneParams,
    sensor: SensorParams,
    tracking: TrackingParams,
    search: SearchParams,
    custody: CustodyParams,
    radio: RadioParams,
}

fn world() -> World {
    // 1,000 m square, flat at 500 m.
    let area = PatrolArea {
        center: Vec2::new(500.0, 500.0),
        radius: 250.0,
    };
    World {
        terrain: Terrain::from_heights("flat", 101, 101, 10.0, vec![500.0; 101 * 101]).unwrap(),
        roads: RoadGraph::empty(),
        mission: MissionPublic::new(
            Vec2::new(500.0, 500.0),
            area,
            Vec::new(),
            CellGrid::covering(1000.0, 1000.0, 100.0),
        ),
        params: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
        radio: RadioParams::default(),
    }
}

fn view<'a>(w: &'a World, tick: u64, id: u32, pos: Vec2, inbox: &'a [Message]) -> LocalView<'a> {
    LocalView {
        tick,
        dt: 0.1,
        id,
        nav: NavState {
            pos: pos.with_up(750.0),
            vel: Vec3::ZERO,
        },
        guarded: false,
        inbox,
        observations: &[],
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
        rng_key: AgentKey::derive(9, id),
    }
}

fn area_msg(from: u32, seq: u64, center: Vec2) -> Message {
    Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick: 1,
        payload: Payload::PatrolArea {
            area: PatrolArea {
                center,
                radius: 100.0,
            },
            seq,
        },
    }
}

#[test]
fn patrol_picks_waypoints_inside_the_area() {
    let w = world();
    for tick in 0..200 {
        let mut brain = PatrolBrain::new(w.mission.initial_patrol);
        let mut out = Intents::default();
        brain.decide(&view(&w, tick, 3, Vec2::new(500.0, 500.0), &[]), &mut out);
        let wp = brain.waypoint().unwrap();
        assert!((wp - Vec2::new(500.0, 500.0)).norm() <= 250.0 + 1e-9);
        assert_eq!(out.motion.unwrap().goal, wp);
        assert_eq!(out.motion.unwrap().agl, w.params.search_agl);
    }
}

#[test]
fn patrol_waypoints_keep_a_margin_from_the_tile_edge() {
    let w = world();
    let mut brain = PatrolBrain::new(PatrolArea {
        center: Vec2::new(0.0, 0.0),
        radius: 400.0,
    });
    for tick in 0..200 {
        let mut out = Intents::default();
        let here = brain.waypoint().unwrap_or(Vec2::new(10.0, 10.0));
        brain.decide(&view(&w, tick, 4, here, &[]), &mut out);
        let wp = brain.waypoint().unwrap();
        assert!(
            (200.0..=800.0).contains(&wp.e) && (200.0..=800.0).contains(&wp.n),
            "{wp:?}"
        );
    }
}

#[test]
fn patrol_adopts_only_newer_areas_from_the_ground_station() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let mut out = Intents::default();
    let from_peer = [area_msg(3, 5, Vec2::new(100.0, 100.0))];
    brain.decide(
        &view(&w, 1, 1, Vec2::new(500.0, 500.0), &from_peer),
        &mut out,
    );
    assert_eq!(brain.area(), w.mission.initial_patrol);

    let newer = [area_msg(GROUND_STATION, 5, Vec2::new(300.0, 300.0))];
    brain.decide(&view(&w, 2, 1, Vec2::new(500.0, 500.0), &newer), &mut out);
    assert_eq!(brain.area().center, Vec2::new(300.0, 300.0));
    assert_eq!(out.record.reason, Reason::NewPatrolArea);
    assert_eq!(out.record.last_change_tick, 2);

    let older = [area_msg(GROUND_STATION, 4, Vec2::new(700.0, 700.0))];
    brain.decide(&view(&w, 3, 1, Vec2::new(500.0, 500.0), &older), &mut out);
    assert_eq!(brain.area().center, Vec2::new(300.0, 300.0));
}

#[test]
fn arriving_selects_a_new_waypoint() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let mut out = Intents::default();
    brain.decide(&view(&w, 1, 2, Vec2::new(500.0, 500.0), &[]), &mut out);
    let first = brain.waypoint().unwrap();
    brain.decide(&view(&w, 2, 2, first, &[]), &mut out);
    assert_ne!(brain.waypoint().unwrap(), first);
    assert_eq!(out.record.reason, Reason::ReachedWaypoint);
}

#[test]
fn heartbeat_once_per_period() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let mut beats = 0;
    for tick in 0..100 {
        let mut out = Intents::default();
        brain.decide(&view(&w, tick, 7, Vec2::new(500.0, 500.0), &[]), &mut out);
        beats += out
            .outbox
            .iter()
            .filter(|o| matches!(o.payload, Payload::Heartbeat(_)))
            .count();
    }
    assert_eq!(beats as u64, 100 / HEARTBEAT_PERIOD_TICKS);
}

#[test]
fn station_keeps_the_newest_heartbeat_and_relays_operator_intent() {
    let w = world();
    let map = PublicMap {
        terrain: &w.terrain,
        roads: &w.roads,
    };
    let beat = |sent_tick, e| Message {
        from: 4,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Heartbeat(Heartbeat {
            pos: Vec3::new(e, 0.0, 0.0),
            vel: Vec3::ZERO,
            activity: Activity::Patrol,
            held: None,
            heard_station: Some(sent_tick - 1),
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        }),
    };
    let mut station = StationBrain::default();
    let mut out = StationIntents::default();
    let inbox = [beat(20, 2.0), beat(10, 1.0)];
    let radio = RadioParams::default();
    let first = OperatorInput::SetPatrolArea(PatrolArea {
        center: Vec2::new(1.0, 1.0),
        radius: 10.0,
    });
    let second = OperatorInput::SetPatrolArea(PatrolArea {
        center: Vec2::new(2.0, 2.0),
        radius: 10.0,
    });
    let inputs = [first, second];
    station.decide(
        &StationView {
            tick: 21,
            dt: 0.1,
            inbox: &inbox,
            operator_inputs: &inputs,
            map,
            mission: &w.mission,
            tracking: &w.tracking,
            radio: &radio,
            radio_observation: None,
            antenna_m: 2.0,
            drone: &w.params,
            sensor: &w.sensor,
            custody: &w.custody,
        },
        &mut out,
    );
    let entry = station.fleet()[&4];
    assert_eq!((entry.reported_tick, entry.pos.e), (20, 2.0));
    assert_eq!(entry.heard_station, Some(19));
    let seqs: Vec<u64> = out
        .outbox
        .iter()
        .map(|o| match &o.payload {
            Payload::PatrolArea { seq, .. } => *seq,
            other => panic!("the station sends only patrol areas, found {other:?}"),
        })
        .collect();
    assert_eq!(seqs, vec![1, 2]);
    assert!(out.outbox.iter().all(|o| o.to == Dest::Broadcast));
}

#[test]
fn a_drones_heartbeat_reports_the_newest_message_it_heard_from_the_station() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let from = |from, sent_tick| Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::PatrolArea {
            area: w.mission.initial_patrol,
            seq: 1,
        },
    };
    let mut out = Intents::default();
    // Drone 7 heartbeats at ticks ≡ 3 mod HEARTBEAT_PERIOD_TICKS.
    brain.decide(
        &view(
            &w,
            33,
            7,
            Vec2::new(500.0, 500.0),
            &[from(GROUND_STATION, 30), from(4, 32)],
        ),
        &mut out,
    );
    let beats: Vec<Heartbeat> = out
        .outbox
        .iter()
        .filter_map(|o| match &o.payload {
            Payload::Heartbeat(h) => Some(*h),
            _ => None,
        })
        .collect();
    assert_eq!(beats.len(), 1);
    assert_eq!(
        (beats[0].heard_station, beats[0].activity, beats[0].held),
        (Some(30), Activity::Patrol, None)
    );
}

#[test]
fn the_station_heartbeats_once_a_second_on_its_own_phase() {
    let w = world();
    let map = PublicMap {
        terrain: &w.terrain,
        roads: &w.roads,
    };
    let mut station = StationBrain::default();
    let radio = RadioParams::default();
    let mut beats = |tick| {
        let mut out = StationIntents::default();
        let view = StationView {
            tick,
            dt: 0.1,
            inbox: &[],
            operator_inputs: &[],
            map,
            mission: &w.mission,
            tracking: &w.tracking,
            radio: &radio,
            radio_observation: None,
            antenna_m: 2.0,
            drone: &w.params,
            sensor: &w.sensor,
            custody: &w.custody,
        };
        station.decide(&view, &mut out);
        out.outbox
            .iter()
            .filter(|o| {
                matches!(
                    o.payload,
                    Payload::Heartbeat(Heartbeat {
                        held: None,
                        heard_station: None,
                        ..
                    })
                )
            })
            .count()
    };
    assert_eq!(beats(40), 1);
    assert_eq!(beats(41), 0);
}

#[test]
fn heard_station_comes_only_from_station_messages_in_the_inbox() {
    let w = world();
    let station = |sent_tick| Message {
        from: GROUND_STATION,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::PatrolArea {
            area: w.mission.initial_patrol,
            seq: 1,
        },
    };
    // Both drone policies heartbeat through `contact::heartbeat`, each with its own contact.
    let mut patrol = PatrolBrain::new(w.mission.initial_patrol);
    let mut custody = CustodyBrain::new(&w.mission.grid);
    let brains: [(&str, &mut dyn DroneAutonomy); 2] =
        [("patrol", &mut patrol), ("custody", &mut custody)];
    for (name, brain) in brains {
        // Drone 7 heartbeats at ticks ≡ 3 mod HEARTBEAT_PERIOD_TICKS.
        let mut heard = |tick, inbox: &[Message]| {
            let mut out = Intents::default();
            brain.decide(&view(&w, tick, 7, Vec2::new(500.0, 500.0), inbox), &mut out);
            out.outbox
                .iter()
                .find_map(|o| match &o.payload {
                    Payload::Heartbeat(h) => Some(h.heard_station),
                    _ => None,
                })
                .expect("a heartbeat on the drone's phase")
        };
        assert_eq!(
            heard(43, &[]),
            None,
            "{name}: nothing heard yet, whatever the tick"
        );
        assert_eq!(
            heard(53, &[station(27)]),
            Some(27),
            "{name}: an off-schedule station message, heard in this tick's inbox"
        );
        assert_eq!(
            heard(63, &[]),
            Some(27),
            "{name}: nothing heard since: unchanged"
        );
    }
}

#[test]
fn the_station_never_takes_its_own_heartbeat_for_a_drone() {
    let w = world();
    let own = Message {
        from: GROUND_STATION,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick: 10,
        payload: Payload::Heartbeat(Heartbeat {
            pos: Vec3::new(500.0, 500.0, 500.0),
            vel: Vec3::ZERO,
            activity: Activity::Idle,
            held: None,
            heard_station: None,
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        }),
    };
    let mut station = StationBrain::default();
    let radio = RadioParams::default();
    let view = StationView {
        tick: 11,
        dt: 0.1,
        inbox: &[own],
        operator_inputs: &[],
        map: PublicMap {
            terrain: &w.terrain,
            roads: &w.roads,
        },
        mission: &w.mission,
        tracking: &w.tracking,
        radio: &radio,
        radio_observation: None,
        antenna_m: 2.0,
        drone: &w.params,
        sensor: &w.sensor,
        custody: &w.custody,
    };
    station.decide(&view, &mut StationIntents::default());
    assert!(station.fleet().is_empty(), "{:?}", station.fleet());
}
