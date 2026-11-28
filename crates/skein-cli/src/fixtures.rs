//! The web contract: one sample of every type the web app decodes from the engine, one of each
//! enum variant, written as JSON under `web/src/transport/fixtures/`. The TypeScript mirror's
//! contract test (`web/src/transport/contract.test.ts`) decodes every file, so a Rust type that
//! changes without its mirror fails a test on one side or the other. Regenerate with
//! `cargo run -p skein-cli -- web-fixtures --out web/src/transport/fixtures`.

use skein_engine::evaluator::{CUSTODY_GATE, CUSTODY_RULE};
use skein_engine::frame::{
    Contact, RADIO_BRIDGE, RADIO_CUT, RADIO_UP_AB, RADIO_UP_BA, RADIO_WEAK, StationClimb,
    TRAIL_PERIOD_TICKS, TRAIL_SAMPLES, TRAIL_STRIDE, activity_code, climb_code, contact_code,
    held_kind_code, link_kind_code,
};
use skein_engine::query::{
    Climb, CustodyView, DroneView, SensorLimits, StationDroneInfo, ViewConfig, ViewTrack,
};
use skein_engine::scenario::{Fleet, FleetSpec, LinkCut, Policy};
use skein_engine::sim::{
    DroneInfo, Event, EventKind, LastMeasured, Neighbor, Sim, TRACK_STALE_S, TrackNumber,
};
use skein_engine::testworld::radio_crossing_bundle;
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::{CellGrid, MissionArea, MissionIntent};
use skein_model::msg::{Held, OperatorInput, PatrolArea, SlotId, TrackId};
use skein_model::params::{CustodyParams, Helpers, SearchParams, SensorParams};
use skein_model::sensor::TARGET_HEIGHT_M;
use skein_model::view::{Activity, Alternative, ClaimRow, DecisionRecord, MotionCommand, Reason};
use std::sync::Arc;

const T: TrackId = TrackId { origin: 12, seq: 3 };
const U: TrackId = TrackId { origin: 7, seq: 1 };
const SLOT: SlotId = SlotId { track: T, index: 0 };

fn watch_area() -> MissionArea {
    MissionArea {
        name: "Junction west".into(),
        priority: 2.0,
        polygon: vec![
            Vec2::new(2400.0, 4400.0),
            Vec2::new(2700.0, 4400.0),
            Vec2::new(2700.0, 4800.0),
        ],
    }
}

fn inputs() -> Vec<OperatorInput> {
    let all = vec![
        OperatorInput::SetPatrolArea(PatrolArea {
            center: Vec2::new(5115.0, 5115.0),
            radius: 4500.0,
        }),
        OperatorInput::AddWatchArea(watch_area()),
        OperatorInput::SetTrackPriority {
            track: T,
            high: true,
        },
    ];
    // Adding a variant breaks this match: add its sample above.
    for i in &all {
        match i {
            OperatorInput::SetPatrolArea(_)
            | OperatorInput::AddWatchArea(_)
            | OperatorInput::SetTrackPriority { .. } => {}
        }
    }
    all
}

fn events() -> Vec<Event> {
    let mut kinds: Vec<EventKind> = inputs().into_iter().map(EventKind::OperatorInput).collect();
    kinds.extend([
        EventKind::ClearanceGuard { drone: 4 },
        EventKind::TrackConfirmed {
            track: T,
            number: 39,
        },
        EventKind::TrackDropped {
            track: U,
            number: 41,
            last_measured: LastMeasured {
                e: 1270.0,
                n: 645.0,
                tick: 2800,
            },
            neighbor: None,
        },
        EventKind::TrackDropped {
            track: TrackId { origin: 9, seq: 2 },
            number: 44,
            last_measured: LastMeasured {
                e: 1300.0,
                n: 650.0,
                tick: 2810,
            },
            neighbor: Some(Neighbor {
                number: 39,
                distance_m: 40.0,
            }),
        },
        EventKind::TrackRenamed {
            old: U,
            new: T,
            number: 39,
            retired: Some(41),
        },
        EventKind::Custody {
            drone: 12,
            track: T,
            from: Some(7),
            number: Some(39),
        },
        // A take with no previous holder, as the operator's log emits it: always a numbered operator track (U10). Only
        // the evaluator's input, which never reaches the web, carries a take with no number.
        EventKind::Custody {
            drone: 7,
            track: T,
            from: None,
            number: Some(39),
        },
        EventKind::CustodyShort {
            track: T,
            number: 39,
            held: 1,
            slots: 2,
        },
        EventKind::CustodyMet {
            track: T,
            number: 39,
        },
        EventKind::TrackStale {
            track: T,
            number: 39,
        },
        EventKind::TrackFresh {
            track: T,
            number: 39,
        },
        EventKind::ContactLost {
            drone: 37,
            last: 2980,
        },
        EventKind::ContactRegained {
            drone: 37,
            last: 2980,
        },
        EventKind::DegradedCustodian {
            drone: 37,
            active: true,
        },
        EventKind::DegradedCustodian {
            drone: 37,
            active: false,
        },
        EventKind::InterferenceMeasured {
            drone: 37,
            e: 321.0,
            n: 654.0,
        },
        EventKind::IntentReceipt {
            version: 2,
            received: 31,
            fleet: 50,
        },
    ]);
    for k in &kinds {
        match k {
            EventKind::OperatorInput(_)
            | EventKind::ClearanceGuard { .. }
            | EventKind::TrackConfirmed { .. }
            | EventKind::TrackDropped { .. }
            | EventKind::TrackRenamed { .. }
            | EventKind::Custody { .. }
            | EventKind::CustodyShort { .. }
            | EventKind::CustodyMet { .. }
            | EventKind::TrackStale { .. }
            | EventKind::TrackFresh { .. }
            | EventKind::ContactLost { .. }
            | EventKind::ContactRegained { .. }
            | EventKind::DegradedCustodian { .. }
            | EventKind::InterferenceMeasured { .. }
            | EventKind::IntentReceipt { .. } => {}
        }
    }
    kinds
        .into_iter()
        .enumerate()
        .map(|(i, kind)| Event {
            tick: 3000 + i as u64,
            kind,
        })
        .collect()
}

fn reasons() -> Vec<Reason> {
    let all = vec![
        Reason::None,
        Reason::Started,
        Reason::ReachedWaypoint,
        Reason::NewPatrolArea,
        Reason::ReachedCell,
        Reason::BetterCell,
        Reason::Won {
            slot: SLOT,
            from: Some(7),
        },
        Reason::Won {
            slot: SLOT,
            from: None,
        },
        Reason::Outbid {
            by: 7,
            los_loss_s: Some(14.0),
        },
        Reason::Outbid {
            by: 7,
            los_loss_s: None,
        },
        Reason::HandedOver { to: 7 },
        Reason::HandoverTimedOut { to: 7 },
        Reason::LeaseExpired { slot: SLOT },
        Reason::TrackLost,
        Reason::SlotRetired { slot: SLOT },
    ];
    for r in &all {
        match r {
            Reason::None
            | Reason::Started
            | Reason::ReachedWaypoint
            | Reason::NewPatrolArea
            | Reason::ReachedCell
            | Reason::BetterCell
            | Reason::Won { .. }
            | Reason::Outbid { .. }
            | Reason::HandedOver { .. }
            | Reason::HandoverTimedOut { .. }
            | Reason::LeaseExpired { .. }
            | Reason::TrackLost
            | Reason::SlotRetired { .. } => {}
        }
    }
    all
}

fn activities() -> Vec<Activity> {
    let all = vec![
        Activity::Idle,
        Activity::Patrol,
        Activity::Search,
        Activity::Custody,
        Activity::Handover,
    ];
    for a in &all {
        match a {
            Activity::Idle
            | Activity::Patrol
            | Activity::Search
            | Activity::Custody
            | Activity::Handover => {}
        }
    }
    all
}

fn hold(slot: SlotId, score: f64) -> Alternative {
    Alternative::Hold {
        slot,
        priority: 1.0,
        visibility: 0.8,
        travel: 0.9,
        continuity: 0.05,
        score,
    }
}

fn search(staleness_s: Option<f64>) -> Alternative {
    Alternative::Search {
        cell: 4711,
        priority: 2.0,
        staleness_s,
        travel_cost: 2.5,
        penalty: 1.0,
        score: 0.4,
    }
}

fn alternatives() -> Vec<Alternative> {
    let all = vec![hold(SLOT, 0.756), search(Some(120.5)), search(None)];
    for a in &all {
        match a {
            Alternative::Hold { .. } | Alternative::Search { .. } => {}
        }
    }
    all
}

fn drone_info() -> DroneInfo {
    DroneInfo {
        id: 12,
        tick: 3000,
        pos: Vec3::new(3200.0, 4600.0, 900.0),
        vel: Vec3::new(4.0, -3.0, 0.0),
        agl: 180.0,
        record: DecisionRecord {
            activity: Activity::Custody,
            target: Some(Vec2::new(3300.0, 4700.0)),
            slot: Some(SLOT),
            reason: Reason::Won {
                slot: SLOT,
                from: Some(7),
            },
            last_change_tick: 2980,
            alternatives: vec![
                hold(SLOT, 0.756),
                search(None),
                hold(SlotId { track: U, index: 1 }, 0.3),
            ],
            chosen: Some(0),
            claims: vec![ClaimRow {
                holder: 12,
                slot: Some(SLOT),
                bid: 0.756,
                tick: 2980,
            }],
            nis: Some(1.9),
        },
        command: Some(MotionCommand {
            goal: Vec2::new(3300.0, 4700.0),
            agl: 150.0,
            speed: 20.0,
        }),
        footprint: vec![4509, 4510, 4611],
        numbers: vec![TrackNumber {
            track: T,
            number: 39,
        }],
        climb: Some(Climb {
            tick: 2900,
            rank: 1,
            heard: 6,
        }),
        relay: false,
        teammates: 3,
    }
}

fn drone_view() -> DroneView {
    DroneView {
        id: 12,
        tick: 3000,
        pos: Vec3::new(3200.0, 4600.0, 900.0),
        vel: Vec3::new(4.0, -3.0, 0.0),
        activity: Activity::Handover,
        tracks: vec![ViewTrack {
            id: T,
            e: 3250.0,
            n: 4680.0,
            ve: 8.0,
            vn: 1.5,
            cee: 16.0,
            cen: 2.0,
            cnn: 12.0,
            age_s: 0.4,
            confirmed: true,
        }],
        claims: vec![ClaimRow {
            holder: 7,
            slot: None,
            bid: 0.0,
            tick: 2990,
        }],
        intent_version: 2,
        intent: MissionIntent {
            version: 2,
            areas: vec![watch_area()],
            high: vec![T],
            refresh_tick: 3300,
        },
        radio: None,
        deaf: false,
        heard_station: None,
        climb: Some(Climb {
            tick: 2900,
            rank: 0,
            heard: 6,
        }),
        relay: true,
        teammates: 5,
    }
}

/// The engine defaults over a 10,230 m tile: the Valley Watch grid.
fn view_config() -> ViewConfig {
    let sensor = SensorParams::default();
    ViewConfig {
        search: CellGrid::covering(10_230.0, 10_230.0, SearchParams::default().cell_m),
        sensor: SensorLimits {
            max_range_m: sensor.max_range_m,
            min_depression_deg: sensor.min_depression_deg,
            vehicle_height_m: TARGET_HEIGHT_M,
        },
        custody: CustodyView {
            rule: CUSTODY_RULE,
            gate_sigma: CUSTODY_GATE.sqrt(),
        },
        forecast_s: CustodyParams::default().horizon_s,
        stale_after_s: TRACK_STALE_S,
    }
}

/// The drone layer's activity codes (`frame::activity_code`), by activity name: the web app's one
/// code table is checked against them.
fn activity_codes() -> serde_json::Map<String, serde_json::Value> {
    activities()
        .into_iter()
        .map(|a| {
            let name = serde_json::to_value(a).expect("activities serialize");
            let name = name
                .as_str()
                .expect("an activity is a unit variant")
                .to_owned();
            (name, activity_code(a).into())
        })
        .collect()
}

/// The trail layer's shape (M1.5 notes §2.3): its samples per track, their period in ticks and its row stride. The web
/// app reads sample `s` of a row as `tick − s × period`, so its constants are checked against these.
fn trail_layer() -> serde_json::Value {
    serde_json::json!({
        "samples": TRAIL_SAMPLES,
        "period_ticks": TRAIL_PERIOD_TICKS,
        "stride": TRAIL_STRIDE,
    })
}

/// The frame's code tables (`frame.rs`): CONTACT's `contact`, `held_kind` and `climb`, the custody-link `kind` and
/// RADIO_LINK's flags; the web app's tables are held to these (M2a Task 12 review M-2).
fn frame_codes() -> serde_json::Value {
    let held = |handover| Held {
        slot: SlotId {
            track: TrackId { origin: 1, seq: 1 },
            index: 0,
        },
        pos: Vec2::new(0.0, 0.0),
        handover,
    };
    serde_json::json!({
        "contact": { "heard": contact_code(Contact::Heard), "silent": contact_code(Contact::Silent) },
        "held_kind": { "none": held_kind_code(None), "custody": held_kind_code(Some(held(false))), "handover": held_kind_code(Some(held(true))) },
        "link_kind": { "custody": link_kind_code(false), "handover": link_kind_code(true) },
        "climb": { "none": climb_code(StationClimb::NotClimbed), "climbed": climb_code(StationClimb::Climbed), "relay": climb_code(StationClimb::Relay) },
        "radio_flags": { "ab_up": RADIO_UP_AB, "ba_up": RADIO_UP_BA, "weak": RADIO_WEAK, "cut": RADIO_CUT, "bridge": RADIO_BRIDGE },
    })
}

/// The station's card (`StationDroneInfo`): a silent drone, its slot shown by its report alone, and a heard
/// one handing over, its slot matched to an operator track, climbed and the relay by the station's reading. The
/// web decoder pins the keys and the nested `held` (M2a Task 12 review M-5).
fn station_drones() -> Vec<StationDroneInfo> {
    let held = Held {
        slot: SlotId {
            track: TrackId { origin: 12, seq: 3 },
            index: 0,
        },
        pos: Vec2::new(4100.0, 3900.0),
        handover: false,
    };
    let silent = StationDroneInfo {
        id: 37,
        tick: 3600,
        reported_tick: 3180,
        contact: Contact::Silent,
        group: Some(36),
        pos: Vec3::new(4000.0, 3800.0, 950.0),
        vel: Vec3::new(4.0, -3.0, 0.0),
        picture_pos: Vec3::new(4020.0, 3785.0, 950.0),
        activity: Activity::Custody,
        held: Some(held),
        held_track: None,
        heard_station: Some(3170),
        footprint: vec![4140, 4141, 4243],
        radio: None,
        deaf: false,
        climbed: false,
        relay: false,
    };
    let heard = StationDroneInfo {
        id: 5,
        reported_tick: 3595,
        contact: Contact::Heard,
        group: None,
        held: Some(Held {
            handover: true,
            ..held
        }),
        held_track: Some(TrackId { origin: 12, seq: 3 }),
        heard_station: Some(3590),
        climbed: true,
        relay: true,
        ..silent.clone()
    };
    vec![silent, heard]
}

/// One engine run's CONTACT and MESH rows at one tick, beside the station's card for every CONTACT row's drone at that
/// tick (M2a Task 4 review m-5). The web test reads each column by `frame.ts`'s offsets and checks it against a reading
/// that does not depend on the column order: a CONTACT column against the card's named field for its drone, a MESH
/// column against a count from the CONTACT rows and the cards, and the antenna against the world's setting. The world is
/// the radio Crossing, seed 1, with drones 1 and 6 cut apart from 20 s to 50 s and a weak drone radio (2 dBm), so that at
/// tick 300 the station hears four drones, the two silent ones form two groups, a silent drone reports a held slot and a
/// heard one holds a matched track. Its 12 m station antenna keeps the MESH row's five values apart. The cards'
/// footprints are left out: no column reads them.
///
/// `climb` is a second run for CONTACT's `climb` column (heal console design, items 1 and 2), since no drone of the
/// first climbs: the radio Crossing with climbing on, seed 2, drones 5 and 6 cut from the rest from 20 s to 80 s, at
/// the first tick the station reads a relay. One of the pair climbed during the cut; once the cut ends the station
/// hears it climbed and its own radio lists it. Its CONTACT rows beside the cards, as above.
fn contact_layer() -> serde_json::Value {
    let cut = |node| LinkCut {
        nodes: vec![node],
        from_s: 20.0,
        to_s: 50.0,
    };
    let mut b = radio_crossing_bundle(vec![cut(1), cut(6)]);
    b.scenario.radio.drone_tx_dbm = 2.0;
    b.scenario.radio.station_antenna_m = 12.0;
    let antenna = b.scenario.radio.station_antenna_m;
    let mut sim = Sim::new(Arc::new(b), 1);
    while sim.tick() < 300 {
        sim.step();
    }
    let (mut contact, mut mesh) = (Vec::new(), Vec::new());
    sim.write_contact(&mut contact);
    sim.write_mesh(&mut mesh);
    let station: Vec<StationDroneInfo> = (sim.station_fleet().keys())
        .filter_map(|&id| sim.station_drone_info(id))
        .map(|card| StationDroneInfo {
            footprint: Vec::new(),
            ..card
        })
        .collect();
    let cards = |sim: &Sim| -> Vec<StationDroneInfo> {
        (sim.station_fleet().keys())
            .filter_map(|&id| sim.station_drone_info(id))
            .map(|card| StationDroneInfo {
                footprint: Vec::new(),
                ..card
            })
            .collect()
    };
    let mut b = radio_crossing_bundle(vec![LinkCut {
        nodes: vec![5, 6],
        from_s: 20.0,
        to_s: 80.0,
    }]);
    b.scenario.custody.helpers = Helpers::Climb;
    let mut climbed = Sim::new(Arc::new(b), 2);
    while !cards(&climbed).iter().any(|c| c.relay) {
        climbed.step();
        assert!(
            climbed.tick() < 1200,
            "the station reads a relay once the cut has ended"
        );
    }
    let mut climb_contact = Vec::new();
    climbed.write_contact(&mut climb_contact);
    serde_json::json!({
        "tick": sim.tick(),
        "tick_hz": sim.tick_hz(),
        "station_antenna_m": antenna,
        "contact": contact,
        "mesh": mesh,
        "station": station,
        "climb": {
            "tick": climbed.tick(),
            "contact": climb_contact,
            "station": cards(&climbed),
        },
    })
}

/// Fleet groups (D23): a two-group fleet and each id's group by `Fleet::group_of`, ids 0 to N + 1 (`None` outside the
/// fleet). The web's `fleetGroupOf`, which the roster card's tasking reads, is held to it.
fn fleet_groups() -> serde_json::Value {
    let group = |count: u32, policy: Policy| FleetSpec {
        count,
        launch_center: Vec2::new(5115.0, 5115.0),
        launch_radius: 300.0,
        policy,
    };
    let fleet = Fleet::Groups(vec![group(3, Policy::Custody), group(2, Policy::Patrol)]);
    let groups: Vec<Option<usize>> = (0..=fleet.count() + 1)
        .map(|id| fleet.group_of(id))
        .collect();
    serde_json::json!({ "fleet": fleet, "groups": groups })
}

fn pretty<T: serde::Serialize>(value: &T) -> String {
    format!(
        "{}\n",
        serde_json::to_string_pretty(value).expect("fixtures serialize")
    )
}

/// The fixture files: name and contents.
pub fn web_fixtures() -> Vec<(&'static str, String)> {
    vec![
        ("inputs.json", pretty(&inputs())),
        ("events.json", pretty(&events())),
        ("reasons.json", pretty(&reasons())),
        ("activities.json", pretty(&activities())),
        ("activity-codes.json", pretty(&activity_codes())),
        ("alternatives.json", pretty(&alternatives())),
        ("drone-info.json", pretty(&drone_info())),
        ("drone-view.json", pretty(&drone_view())),
        ("view-config.json", pretty(&view_config())),
        ("trail-layer.json", pretty(&trail_layer())),
        ("frame-codes.json", pretty(&frame_codes())),
        ("station-drone.json", pretty(&station_drones())),
        ("contact-layer.json", pretty(&contact_layer())),
        ("fleet-groups.json", pretty(&fleet_groups())),
    ]
}
