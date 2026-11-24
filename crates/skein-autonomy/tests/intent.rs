//! Operator intent (spec §7.5): priority watch areas and high-priority tracks pass through the
//! ground station, which keeps one `MissionIntent` and broadcasts it whole whenever it changes.
//! Drones act on the newest station-authored version they hear, from any sender (M2 spec §4.2).

mod common;

use common::{DT, World, drone_view, id, report, world};
use skein_autonomy::custody::track_priority;
use skein_autonomy::station::Receipt;
use skein_autonomy::{CustodyBrain, DroneAutonomy, Duty, PatrolBrain, StationBrain};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::{MissionArea, MissionIntent};
use skein_model::msg::{
    Claim, Claimed, Dest, GROUND_STATION, Heartbeat, Message, OperatorInput, Payload, SlotId,
    TrackId,
};
use skein_model::params::CustodyParams;
use skein_model::view::{
    Activity, Alternative, Intents, PublicMap, Reason, StationIntents, StationView,
};

const HERE: Vec2 = Vec2::new(1500.0, 1500.0);

fn square(name: &str, priority: f64, center: Vec2, half: f64) -> MissionArea {
    MissionArea {
        name: name.into(),
        priority,
        polygon: vec![
            center + Vec2::new(-half, -half),
            center + Vec2::new(half, -half),
            center + Vec2::new(half, half),
            center + Vec2::new(-half, half),
        ],
    }
}

/// One station step; returns the intents it broadcast.
fn station_step(
    w: &World,
    station: &mut StationBrain,
    tick: u64,
    inbox: &[Message],
    inputs: &[OperatorInput],
) -> Vec<MissionIntent> {
    let mut out = StationIntents::default();
    let view = StationView {
        tick,
        dt: DT,
        inbox,
        operator_inputs: inputs,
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
    };
    station.decide(&view, &mut out);
    out.outbox
        .into_iter()
        .filter_map(|o| match o.payload {
            Payload::Intent(i) => {
                assert_eq!(o.to, Dest::Broadcast);
                Some(i)
            }
            _ => None,
        })
        .collect()
}

fn intent_from(from: u32, sent_tick: u64, intent: MissionIntent) -> Message {
    Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Intent(intent),
    }
}

/// Drone `from`'s allocation gossip holding one claim: on `slot`, whose track it holds at `pos`.
fn claim_msg(from: u32, sent_tick: u64, slot: SlotId, pos: Vec2, bid: f64) -> Message {
    Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Allocation {
            claims: vec![Claim {
                holder: from,
                on: Some(Claimed { slot, pos }),
                bid,
                tick: sent_tick,
            }],
            search: None,
        },
    }
}

fn high(track: TrackId, on: bool) -> OperatorInput {
    OperatorInput::SetTrackPriority { track, high: on }
}

#[test]
fn the_station_broadcasts_its_intent_whole_whenever_it_changes() {
    let w = world();
    let mut station = StationBrain::default();
    let area = square("Junction west", 2.0, Vec2::new(800.0, 800.0), 200.0);
    let sent = station_step(
        &w,
        &mut station,
        1,
        &[],
        &[OperatorInput::AddWatchArea(area.clone())],
    );
    assert_eq!(sent.len(), 1);
    assert_eq!(
        (sent[0].version, sent[0].refresh_tick, sent[0].areas.len()),
        (1, 1, 1)
    );
    // Nothing changes, nothing is sent.
    let seen = [report(3, 1, id(3, 0), HERE, Vec2::ZERO)];
    assert!(station_step(&w, &mut station, 2, &seen, &[]).is_empty());
    // A track in the picture set to high priority: the whole intent goes out again.
    let sent = station_step(&w, &mut station, 3, &[], &[high(id(3, 0), true)]);
    assert_eq!(sent.len(), 1);
    assert_eq!(
        sent[0],
        MissionIntent {
            version: 2,
            areas: vec![area],
            high: vec![id(3, 0)],
            refresh_tick: 3,
        }
    );
    assert_eq!(station.intent(), &sent[0]);
}

#[test]
fn high_priority_follows_a_renamed_track_and_ends_when_the_picture_drops_it() {
    let w = world();
    let mut station = StationBrain::default();
    let seen =
        |tick: u64, source: u32, track: TrackId| [report(source, tick, track, HERE, Vec2::ZERO)];
    station_step(&w, &mut station, 1, &seen(0, 5, id(5, 0)), &[]);
    // The input names (5, 0); the same step's report renames it to the lower (3, 4).
    let sent = station_step(
        &w,
        &mut station,
        2,
        &seen(1, 3, id(3, 4)),
        &[high(id(5, 0), true)],
    );
    assert_eq!(station.picture()[0].id, id(3, 4));
    assert_eq!(sent.last().map(|i| i.high.clone()), Some(vec![id(3, 4)]));
    // Without a measurement for 30 s the picture drops the track, and its high priority ends in
    // that same step. Until then every copy the station sends is version 1's 10 s re-broadcast,
    // under the rename's refresh tick (R2); the drop makes version 2.
    let mut last = Vec::new();
    let mut dropped = None;
    for tick in 3..=310 {
        let sent = station_step(&w, &mut station, tick, &[], &[]);
        last.extend(sent.into_iter().map(|i| (tick, i)));
        if dropped.is_none() && station.picture().is_empty() {
            dropped = Some(tick);
        }
    }
    let dropped = dropped.expect("the picture drops the track within 31 s");
    assert!(station.picture().is_empty());
    let sent: Vec<(u64, u32, u64, usize)> = last
        .iter()
        .map(|(t, i)| (*t, i.version, i.refresh_tick, i.high.len()))
        .collect();
    assert_eq!(
        sent,
        vec![
            (100, 1, 2, 1),
            (200, 1, 2, 1),
            (300, 1, 2, 1),
            (dropped, 2, dropped, 0)
        ]
    );
}

#[test]
fn a_drone_keeps_the_newest_station_authored_intent_from_any_sender() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    let v = |version| MissionIntent {
        version,
        areas: Vec::new(),
        high: vec![id(9, version)],
        refresh_tick: 0,
    };
    let mut step = |brain: &mut CustodyBrain, tick: u64, inbox: &[Message]| {
        out.clear();
        brain.decide(&drone_view(&w, tick, 1, HERE, inbox, &[]), &mut out);
    };
    step(&mut brain, 1, &[intent_from(GROUND_STATION, 0, v(2))]);
    assert_eq!(brain.intent().version, 2);
    // An older version arriving late changes nothing.
    step(&mut brain, 2, &[intent_from(GROUND_STATION, 1, v(1))]);
    assert_eq!(brain.intent(), &v(2));
    // A teammate's copy is the station's intent relayed (M2 spec §4.2): a newer version is taken from it.
    step(&mut brain, 3, &[intent_from(4, 2, v(7))]);
    assert_eq!(brain.intent().version, 7);
    // A same-version copy with a newer refresh tick is a rename, taken from any sender; an older refresh is not.
    let renamed = MissionIntent {
        high: vec![id(8, 1)],
        refresh_tick: 9,
        ..v(7)
    };
    step(&mut brain, 4, &[intent_from(5, 3, renamed.clone())]);
    assert_eq!(brain.intent(), &renamed);
    let older = MissionIntent {
        refresh_tick: 4,
        ..v(7)
    };
    step(&mut brain, 5, &[intent_from(6, 4, older)]);
    assert_eq!(brain.intent(), &renamed);
}

#[test]
fn a_patrol_drone_holds_and_advertises_the_newest_intent() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let mut out = Intents::default();
    let i = MissionIntent {
        version: 3,
        refresh_tick: 8,
        ..MissionIntent::default()
    };
    // Drone 1 heartbeats at ticks ≡ 9 mod 10.
    brain.decide(
        &drone_view(
            &w,
            9,
            1,
            HERE,
            &[intent_from(GROUND_STATION, 8, i.clone())],
            &[],
        ),
        &mut out,
    );
    let hb = out
        .outbox
        .iter()
        .find_map(|o| o.payload.heartbeat())
        .expect("a heartbeat at its phase");
    assert_eq!(hb.intent_version, 3);
    assert_eq!(brain.intent(), &i);
}

/// Drone 1 (heartbeat phase at ticks ≡ 9 mod 10) takes version 1 from the station's copy sent at tick 0, and drone 2's
/// heartbeats, sent at ticks ≡ 8 mod 10, advertise version 0. Steps drone 1 over ticks 1..=`ticks` and returns the ticks on
/// which it sent a copy, each checked to be a broadcast of version 1 that goes out before its heartbeat.
fn copies_for_a_stale_teammate(brain: &mut impl DroneAutonomy, w: &World, ticks: u64) -> Vec<u64> {
    let v1 = MissionIntent {
        version: 1,
        ..MissionIntent::default()
    };
    let mut out = Intents::default();
    let mut sent = Vec::new();
    for tick in 1..=ticks {
        let mut inbox = Vec::new();
        if tick == 1 {
            inbox.push(intent_from(GROUND_STATION, 0, v1.clone()));
        }
        if (tick + 1).is_multiple_of(10) {
            inbox.push(beat(2, tick - 1, 0));
        }
        out.clear();
        brain.decide(&drone_view(w, tick, 1, HERE, &inbox, &[]), &mut out);
        let heartbeat = out
            .outbox
            .iter()
            .position(|o| o.payload.heartbeat().is_some());
        let copy = out
            .outbox
            .iter()
            .position(|o| matches!(o.payload, Payload::Intent(_)));
        if let Some(k) = copy {
            assert_eq!(
                out.outbox[k].payload,
                Payload::Intent(v1.clone()),
                "tick {tick}"
            );
            assert_eq!(out.outbox[k].to, Dest::Broadcast, "tick {tick}");
            assert!(
                heartbeat.is_some_and(|h| k < h),
                "tick {tick}: the copy goes out at the heartbeat phase, before the heartbeat"
            );
            sent.push(tick);
        }
    }
    sent
}

#[test]
fn a_custody_drone_answers_a_stale_teammate_with_a_copy_before_its_heartbeat() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    // The station's copy sent at 0 suppresses copies until 50, so drone 2's stale heartbeats heard at 9 to 49 draw none.
    // The one heard at 59 does; drone 1's own copy then suppresses until 109.
    assert_eq!(copies_for_a_stale_teammate(&mut brain, &w, 99), vec![59]);
    assert_eq!(brain.intent().version, 1);
}

#[test]
fn a_patrol_drone_answers_a_stale_teammate_with_a_copy_before_its_heartbeat() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    // As a custody drone does: a patrol drone relays the intent (R6).
    assert_eq!(copies_for_a_stale_teammate(&mut brain, &w, 99), vec![59]);
    assert_eq!(brain.intent().version, 1);
}

#[test]
fn an_operator_watch_area_draws_a_searcher() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    // No scenario areas: every cell is searchable at priority 1. The operator's area, 1 km east,
    // has priority 5.
    let area = square("East watch", 5.0, Vec2::new(2500.0, 1500.0), 200.0);
    let intent = MissionIntent {
        version: 1,
        areas: vec![area.clone()],
        high: Vec::new(),
        refresh_tick: 0,
    };
    for tick in 1..=9 {
        let inbox = if tick == 5 {
            vec![intent_from(GROUND_STATION, 4, intent.clone())]
        } else {
            Vec::new()
        };
        out.clear();
        brain.decide(&drone_view(&w, tick, 1, HERE, &inbox, &[]), &mut out);
    }
    // Tick 9 is drone 1's round: its goal lies in the operator's area.
    let Duty::Search {
        cell: Some(cell), ..
    } = brain.duty()
    else {
        panic!("a search goal expected, found {:?}", brain.duty());
    };
    assert!(area.contains(w.mission.grid.center(cell)));
    let chosen = out.record.alternatives[usize::from(out.record.chosen.unwrap())];
    assert!(matches!(chosen, Alternative::Search { priority, .. } if priority == 5.0));
}

#[test]
fn a_high_priority_track_has_two_slots_until_the_operator_clears_it() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    let far = Vec2::new(1900.0, 1500.0);
    let first = SlotId {
        track: id(3, 0),
        index: 0,
    };
    let second = SlotId {
        track: id(3, 0),
        index: 1,
    };
    let set = |version, on: bool| MissionIntent {
        version,
        areas: Vec::new(),
        high: if on { vec![id(3, 0)] } else { Vec::new() },
        refresh_tick: 0,
    };
    // Drone 1 knows the vehicle only from drone 3's reports; drone 2 holds its first slot.
    for tick in 1..=19 {
        let mut inbox = vec![report(3, tick - 1, id(3, 0), far, Vec2::ZERO)];
        match tick {
            1 => {
                inbox.push(claim_msg(2, 0, first, far, 10.0));
                inbox.push(intent_from(GROUND_STATION, 0, set(1, true)));
            }
            11 => inbox.push(claim_msg(2, 10, first, far, 10.0)),
            // The operator clears high priority before drone 1's round on tick 19.
            15 => inbox.push(intent_from(GROUND_STATION, 14, set(2, false))),
            _ => {}
        }
        out.clear();
        brain.decide(&drone_view(&w, tick, 1, HERE, &inbox, &[]), &mut out);
        if tick == 9 {
            // Its first round: the second slot, at high priority.
            assert!(matches!(brain.duty(), Duty::Custody { slot, .. } if slot == second));
            let held = out.record.alternatives[usize::from(out.record.chosen.unwrap())];
            let Alternative::Hold { priority, .. } = held else {
                panic!("{held:?}");
            };
            assert_eq!(priority, w.custody.high_priority);
        }
    }
    assert!(matches!(brain.duty(), Duty::Search { .. }));
    assert_eq!(out.record.reason, Reason::SlotRetired { slot: second });
}

/// The station and drone 1 each learn one vehicle from reports: the station under `station_id`,
/// drone 1 under `drone_id`. The operator sets the station's track to high priority and drone 1
/// receives the broadcast. Returns the priority drone 1 gives its bid on its track in its first
/// round (tick 9).
fn priority_given(w: &World, station_id: TrackId, drone_id: TrackId) -> f64 {
    let far = Vec2::new(1900.0, 1500.0);
    let mut station = StationBrain::default();
    let seen = [report(station_id.origin, 0, station_id, far, Vec2::ZERO)];
    station_step(w, &mut station, 1, &seen, &[]);
    let named = station.picture()[0].id;
    let sent = station_step(w, &mut station, 2, &[], &[high(named, true)]);
    assert_eq!(sent[0].high, vec![station_id]);
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    for tick in 1..=9 {
        let mut inbox = vec![report(drone_id.origin, tick - 1, drone_id, far, Vec2::ZERO)];
        if tick == 3 {
            inbox.push(intent_from(GROUND_STATION, 2, sent[0].clone()));
        }
        out.clear();
        brain.decide(&drone_view(w, tick, 1, HERE, &inbox, &[]), &mut out);
    }
    assert_eq!(brain.intent(), &sent[0]);
    let chosen = out.record.alternatives[usize::from(out.record.chosen.unwrap())];
    let Alternative::Hold { slot, priority, .. } = chosen else {
        panic!("{chosen:?}");
    };
    assert_eq!(slot.track, drone_id);
    priority
}

#[test]
fn a_drone_raises_a_high_priority_track_that_carries_the_stations_identity() {
    let w = world();
    // Drone 1 and the station both know the vehicle as (3, 0), from drone 3's reports.
    assert_eq!(
        priority_given(&w, id(3, 0), id(3, 0)),
        w.custody.high_priority
    );
    // High priority is matched by identity: a drone that knows the vehicle under an identity other
    // than the station's keeps the vehicle's area priority (a named limit; M2 resolves identity
    // collisions across nodes).
    assert_eq!(
        priority_given(&w, id(3, 0), id(5, 0)),
        w.custody.outside_priority
    );
}

#[test]
fn a_tracks_slots_come_from_its_area_or_the_operators_high_priority() {
    // One rule for the drones' bids and slot retirement and for the operator view's slot count.
    let c = CustodyParams::default();
    let scenario = [
        square("Wide", 1.0, HERE, 1000.0),
        square("Junction", 2.0, HERE + Vec2::new(500.0, 0.0), 100.0),
    ];
    let t = TrackId { origin: 3, seq: 1 };
    let mut intent = MissionIntent::default();
    let junction = HERE + Vec2::new(500.0, 0.0);
    // Inside a priority-2 area: two slots; inside only priority 1: one; outside every area: one.
    assert_eq!(
        track_priority(&intent, &scenario, &c, t, junction),
        (2.0, 2)
    );
    assert_eq!(track_priority(&intent, &scenario, &c, t, HERE), (1.0, 1));
    let far = HERE + Vec2::new(5000.0, 0.0);
    assert_eq!(
        track_priority(&intent, &scenario, &c, t, far),
        (c.outside_priority, 1)
    );
    // The operator's high priority gives two anywhere, and at least `high_priority`.
    intent.set_high(t, true);
    assert_eq!(
        track_priority(&intent, &scenario, &c, t, far),
        (c.high_priority, 2)
    );
    assert_eq!(
        track_priority(&intent, &scenario, &c, t, HERE),
        (c.high_priority, 2)
    );
    // An operator watch area counts like a scenario area.
    let mut drawn = MissionIntent::default();
    drawn.areas.push(square("Drawn", 2.0, far, 100.0));
    assert_eq!(track_priority(&drawn, &scenario, &c, t, far), (2.0, 2));
}

fn beat(from: u32, sent_tick: u64, intent_version: u32) -> Message {
    Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Heartbeat(Heartbeat {
            pos: Vec3::new(1500.0, 1500.0, 750.0),
            vel: Vec3::ZERO,
            activity: Activity::Search,
            held: None,
            heard_station: Some(sent_tick),
            intent_version,
            climbed: false,
            value: 0.0,
            guarded: false,
        }),
    }
}

#[test]
fn a_station_rename_rides_under_the_same_version_with_a_newer_refresh_tick() {
    let w = world();
    let mut station = StationBrain::default();
    station_step(
        &w,
        &mut station,
        1,
        &[report(5, 0, id(5, 0), HERE, Vec2::ZERO)],
        &[],
    );
    let sent = station_step(&w, &mut station, 2, &[], &[high(id(5, 0), true)]);
    assert_eq!((sent[0].version, sent[0].refresh_tick), (1, 2));
    // A lower identity reported for the same vehicle renames the track: a copy under the same version.
    let sent = station_step(
        &w,
        &mut station,
        3,
        &[report(3, 2, id(3, 4), HERE, Vec2::ZERO)],
        &[],
    );
    assert_eq!(
        sent,
        vec![MissionIntent {
            version: 1,
            areas: Vec::new(),
            high: vec![id(3, 4)],
            refresh_tick: 3
        }]
    );
}

#[test]
fn a_heartbeat_at_a_later_version_confirms_every_earlier_one() {
    let w = world();
    let mut station = StationBrain::default();
    station_step(
        &w,
        &mut station,
        1,
        &[beat(1, 0, 2), beat(2, 0, 1), beat(3, 0, 3)],
        &[],
    );
    assert_eq!(
        station.receipt(1, 3),
        Receipt {
            version: 1,
            received: 3,
            fleet: 3,
            missing: vec![]
        }
    );
    assert_eq!(
        station.receipt(2, 3),
        Receipt {
            version: 2,
            received: 2,
            fleet: 3,
            missing: vec![2]
        }
    );
    assert_eq!(
        station.receipt(3, 3),
        Receipt {
            version: 3,
            received: 1,
            fleet: 3,
            missing: vec![1, 2]
        }
    );
}

#[test]
fn the_receipt_counts_the_whole_fleet_and_never_falls_when_a_holder_falls_silent() {
    let w = world();
    let mut station = StationBrain::default();
    station_step(
        &w,
        &mut station,
        1,
        &[beat(1, 0, 1), beat(2, 0, 1), beat(3, 0, 0)],
        &[],
    );
    // Drone 4 was never heard: it is missing, counted in the fleet.
    assert_eq!(
        station.receipt(1, 4),
        Receipt {
            version: 1,
            received: 2,
            fleet: 4,
            missing: vec![3, 4]
        }
    );
    for tick in 2..=200 {
        station_step(&w, &mut station, tick, &[], &[]);
    }
    assert_eq!(
        station.receipt(1, 4).received,
        2,
        "a silent holder's last heartbeat still counts"
    );
}

/// The first tick at which a lone report at tick 0 for (5, 0) is gone from the station's picture.
fn drop_tick(w: &World) -> u64 {
    let mut station = StationBrain::default();
    station_step(
        w,
        &mut station,
        1,
        &[report(5, 0, id(5, 0), HERE, Vec2::ZERO)],
        &[],
    );
    (2..=400)
        .find(|&tick| {
            station_step(w, &mut station, tick, &[], &[]);
            station.picture().is_empty()
        })
        .expect("the picture drops the track")
}

#[test]
fn an_input_with_no_net_effect_makes_no_new_version() {
    let w = world();
    let seen = [report(5, 0, id(5, 0), HERE, Vec2::ZERO)];
    // (a) High priority on a track the picture drops in that very step: nothing to send.
    let drop = drop_tick(&w);
    let mut station = StationBrain::default();
    station_step(&w, &mut station, 1, &seen, &[]);
    for tick in 2..drop {
        station_step(&w, &mut station, tick, &[], &[]);
    }
    assert_eq!(station.picture().len(), 1);
    let sent = station_step(&w, &mut station, drop, &[], &[high(id(5, 0), true)]);
    assert!(station.picture().is_empty());
    assert!(sent.is_empty(), "sent {sent:?}");
    assert_eq!(station.intent().version, 0);
    assert!(station.intent().high.is_empty());
    // (b) A repeated high on an already-high track: nothing to send.
    let mut station = StationBrain::default();
    station_step(&w, &mut station, 1, &seen, &[]);
    let sent = station_step(&w, &mut station, 2, &[], &[high(id(5, 0), true)]);
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0].version, 1);
    assert!(station_step(&w, &mut station, 3, &[], &[high(id(5, 0), true)]).is_empty());
    assert_eq!(station.intent().version, 1);
    // (c) A real order still raises the version, and so does clearing the track.
    let sent = station_step(&w, &mut station, 4, &[], &[high(id(5, 0), false)]);
    assert_eq!((sent.len(), sent[0].version), (1, 2));
    let sent = station_step(&w, &mut station, 5, &[], &[high(id(5, 0), true)]);
    assert_eq!((sent.len(), sent[0].version), (1, 3));
}

#[test]
fn a_drone_follows_a_same_version_copy_with_a_newer_refresh_tick_only() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    let copy = |refresh_tick: u64, high: TrackId| MissionIntent {
        version: 1,
        areas: Vec::new(),
        high: vec![high],
        refresh_tick,
    };
    let mut hear = |brain: &mut CustodyBrain, tick: u64, intent: MissionIntent| {
        out.clear();
        let inbox = [intent_from(GROUND_STATION, tick - 1, intent)];
        brain.decide(&drone_view(&w, tick, 1, HERE, &inbox, &[]), &mut out);
        brain.intent().clone()
    };
    assert_eq!(hear(&mut brain, 1, copy(2, id(5, 0))), copy(2, id(5, 0)));
    // A rename: the same version, a newer refresh tick.
    assert_eq!(hear(&mut brain, 2, copy(3, id(3, 4))), copy(3, id(3, 4)));
    // A late copy and a repeat of the held one change nothing.
    assert_eq!(hear(&mut brain, 3, copy(2, id(5, 0))), copy(3, id(3, 4)));
    assert_eq!(hear(&mut brain, 4, copy(3, id(9, 9))), copy(3, id(3, 4)));
}
