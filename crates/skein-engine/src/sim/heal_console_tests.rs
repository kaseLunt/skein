//! Heal on the console (`docs/specs/2026-11-21-heal-console.md`): what the operator's picture says of a climb, a relay,
//! an order's receipt and a clearance guard comes from what the station received or reads from its own radio, never
//! from a brain, a true link or the truth.
use super::tests::committed;
use super::*;
use crate::frame::{CONTACT_STRIDE, StationClimb, climb_code};
use crate::jamming::InputEntry;
use crate::scenario::{ChannelKind, LinkCut};
use crate::testworld::{radio_crossing_bundle, test_ridges_bundle};
use skein_autonomy::climb::RELAY_LAPSE_TICKS;
use skein_autonomy::station::Contact;
use skein_model::geom::Vec2;
use skein_model::mission::MissionArea;
use skein_model::msg::{Dest, Heartbeat, Payload};
use skein_model::radio_observation::{RadioNeighbor, RadioObservation, RadioReport};
use skein_model::view::Activity;

/// A heartbeat from `id`, sent at `tick`, reporting `climbed`.
fn heartbeat(id: NodeId, tick: u64, climbed: bool) -> Message {
    Message {
        from: id,
        seq: tick as u32,
        to: Dest::Broadcast,
        sent_tick: tick,
        payload: Payload::RadioHeartbeat {
            heartbeat: Heartbeat {
                pos: Vec3::new(750.0, 1250.0, 321.0),
                vel: Vec3::ZERO,
                activity: Activity::Search,
                held: None,
                heard_station: Some(tick),
                intent_version: 0,
                climbed,
                value: 0.0,
                guarded: false,
            },
            radio: RadioReport::default(),
        },
    }
}

/// The station's step at `tick` through its public input interface, as `radio_event_tests` drives it: `messages` in
/// its inbox, and its own radio listing `listed`. Nothing patches its fields.
fn receive(sim: &mut Sim, tick: u64, messages: &[Message], listed: &[NodeId]) {
    sim.state.tick = tick;
    let bundle = Arc::clone(&sim.bundle);
    let observation = RadioObservation {
        measurement: None,
        neighbors: (listed.iter())
            .map(|&node| RadioNeighbor {
                node,
                received_dbm: -80.0,
                heard_tick: tick,
            })
            .collect(),
    };
    let view = StationView {
        tick,
        dt: DT,
        inbox: messages,
        operator_inputs: &[],
        map: PublicMap {
            terrain: &bundle.terrain,
            roads: &bundle.roads,
        },
        mission: &sim.mission,
        tracking: &bundle.scenario.tracking,
        radio: &bundle.scenario.radio,
        radio_observation: Some(&observation),
        antenna_m: 2.0,
        drone: &bundle.scenario.drone,
        sensor: &bundle.scenario.sensor,
        custody: &bundle.scenario.custody,
    };
    sim.state
        .station
        .decide(&view, &mut StationIntents::default());
}

/// CONTACT's `climb` code for each fleet row, by drone id.
fn climb_codes(sim: &Sim) -> BTreeMap<NodeId, u8> {
    let mut rows = Vec::new();
    sim.write_contact(&mut rows);
    rows.chunks(CONTACT_STRIDE)
        .map(|r| (r[0] as NodeId, r[CONTACT_STRIDE - 1] as u8))
        .collect()
}

#[test]
fn the_relay_is_a_climbed_drone_the_station_hears_and_its_own_radio_lists() {
    use StationClimb::{Climbed, NotClimbed, Relay};
    // The reading itself, every case: the flag alone is a climb; listed or heard without the flag is nothing; all three
    // are the relay.
    for (climbed, heard, listed, want) in [
        (false, false, false, NotClimbed),
        (false, false, true, NotClimbed),
        (false, true, false, NotClimbed),
        (false, true, true, NotClimbed),
        (true, false, false, Climbed),
        (true, false, true, Climbed),
        (true, true, false, Climbed),
        (true, true, true, Relay),
    ] {
        assert_eq!(
            crate::frame::station_climb(climbed, heard, listed),
            want,
            "climbed {climbed}, heard {heard}, listed {listed}"
        );
    }
    assert_eq!(
        [NotClimbed, Climbed, Relay].map(climb_code),
        [0, 1, 2],
        "the codes"
    );
    // What the station is given: drone 1 reports climbed and the station's own radio does not list it (its heartbeat
    // came through a teammate); drone 2 reports climbed and is listed; drone 3 is listed and reports no climb; drone 4
    // neither. The station's reading follows from those alone.
    let mut sim = Sim::new(Arc::new(radio_crossing_bundle(vec![])), 1);
    let beats = |tick| {
        vec![
            heartbeat(1, tick, true),
            heartbeat(2, tick, true),
            heartbeat(3, tick, false),
            heartbeat(4, tick, false),
        ]
    };
    receive(&mut sim, 40, &beats(40), &[2, 3]);
    let read = |sim: &Sim| -> Vec<(NodeId, StationClimb)> {
        (sim.station_fleet().iter())
            .map(|(&id, e)| (id, sim.station_climb(id, e)))
            .collect()
    };
    assert_eq!(
        read(&sim),
        [(1, Climbed), (2, Relay), (3, NotClimbed), (4, NotClimbed)],
        "a climbed drone the station does not list is no relay; a listed drone not climbed is none"
    );
    // The frame's column and the station's card say the same, from the same reading.
    assert_eq!(
        climb_codes(&sim).into_iter().collect::<Vec<_>>(),
        [(1, 1), (2, 2), (3, 0), (4, 0)]
    );
    let card = |sim: &Sim, id| {
        let c = sim.station_drone_info(id).unwrap();
        (c.climbed, c.relay)
    };
    assert_eq!(
        [1, 2, 3, 4].map(|id| card(&sim, id)),
        [(true, false), (true, true), (false, false), (false, false)]
    );
    // Listed still, and silent by the contact rule (no heartbeat for longer than the contact time): no relay. The
    // station does not hear it, whatever its radio's table still holds.
    let contact = sim.contact_ticks();
    receive(&mut sim, 40 + contact + 1, &[], &[2, 3]);
    let e = sim.station_fleet()[&2];
    assert_eq!(e.contact(sim.tick(), contact), Contact::Silent);
    assert_eq!(sim.station_climb(2, &e), Climbed);
    assert_eq!(card(&sim, 2), (true, false));
    // Heard again and no longer listed: climbed, not the relay. Listed again: the relay.
    let t = sim.tick() + 1;
    receive(&mut sim, t, &[heartbeat(2, t, true)], &[3]);
    assert_eq!(climb_codes(&sim)[&2], 1);
    receive(&mut sim, t + 1, &[heartbeat(2, t + 1, true)], &[2, 3]);
    assert_eq!(climb_codes(&sim)[&2], 2);
    // The flag gone (it started down): nothing, listed or not.
    receive(&mut sim, t + 2, &[heartbeat(2, t + 2, false)], &[2, 3]);
    assert_eq!(climb_codes(&sim)[&2], 0);
}

/// Stranded's order (`scenarios/inputs/stranded-order.json`), scheduled into `sim`.
fn give_stranded_order(sim: &mut Sim) -> u64 {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../scenarios/inputs/stranded-order.json");
    let log: Vec<InputEntry> =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    let mut tick = 0;
    for entry in log {
        if let InputEntry::Operator(s) = &entry {
            tick = s.tick;
        }
        sim.schedule_entry(entry).unwrap();
    }
    tick
}

#[test]
fn stranded_the_picture_learns_of_the_climb_from_a_heartbeat_after_the_drone_knows_it() {
    let mut s = Sim::new(committed("stranded"), 1);
    give_stranded_order(&mut s);
    // The first tick a drone's own brain is climbed (truth), the first tick the station's picture marks a climb, and the
    // first tick it reads a relay; and the drone's own first tick as the relay.
    let (mut climbed, mut marked, mut relay, mut own_relay) = (None, None, None, None);
    // Ticks on which a climbed drone's row still reads no climb: the picture cannot know yet.
    let mut unknown = 0;
    // Ticks on which the station's relay reading and the drone's own disagree, each way.
    let (mut station_only, mut own_only, mut both) = (0u64, 0u64, 0u64);
    while s.tick() < 900 {
        s.step();
        let t = s.tick();
        let codes = climb_codes(&s);
        for d in s.drones() {
            let brain = d.brain.custody().unwrap();
            let own = (
                brain.climb(),
                brain.relay(t),
                brain.teammates().len() as u32,
            );
            // View as: the drone's own account is its brain's, field for field.
            let v = s.drone_view(d.id).unwrap();
            assert_eq!((v.climb, v.relay, v.teammates), own, "D{} at {t}", d.id);
            // And so is the drone's own record's query, which a heard drone's card reads (M2 D12).
            let info = s.drone_info(d.id).unwrap();
            assert_eq!((info.climb, info.relay, info.teammates), own, "D{}", d.id);
            let code = codes.get(&d.id).copied().unwrap_or(0);
            // The picture's column is the station's reading of its own fleet entry, and the card's.
            if let Some(e) = s.station_fleet().get(&d.id) {
                assert_eq!(code, climb_code(s.station_climb(d.id, e)), "D{}", d.id);
                assert!(code == 0 || e.climbed, "D{}: marked without the flag", d.id);
                let card = s.station_drone_info(d.id).unwrap();
                assert_eq!((card.climbed, card.relay), (code >= 1, code == 2));
            }
            if own.0.is_some() {
                climbed = climbed.or(Some((t, d.id)));
                if code == 0 {
                    unknown += 1;
                }
            }
            if code >= 1 {
                marked = marked.or(Some((t, d.id)));
            }
            if code == 2 {
                relay = relay.or(Some((t, d.id)));
            }
            if own.1 {
                own_relay = own_relay.or(Some((t, d.id)));
            }
            match (code == 2, own.1) {
                (true, true) => both += 1,
                (true, false) => station_only += 1,
                (false, true) => own_only += 1,
                (false, false) => {}
            }
        }
    }
    let (climbed, marked, relay, own_relay) = (
        climbed.expect("a drone climbs"),
        marked.expect("the station hears of the climb"),
        relay.expect("the station reads a relay"),
        own_relay.expect("the drone is the relay by its own rule"),
    );
    // One drone, the same one throughout; the picture marks it only later, when a heartbeat with the flag arrives.
    assert_eq!(
        [marked.1, relay.1, own_relay.1],
        [climbed.1; 3],
        "the climber"
    );
    assert!(
        marked.0 > climbed.0 && unknown as u64 == marked.0 - climbed.0,
        "climbed at {}, marked at {}, {unknown} ticks unknown to the picture",
        climbed.0,
        marked.0
    );
    // The station reads the relay on the tick it first hears the climber: its radio lists the sender of the heartbeat
    // that carries the flag. The drone calls itself the relay a little later, once it has heard a station heartbeat that
    // names it.
    assert_eq!(relay.0, marked.0, "listed on the tick it is heard climbed");
    assert!(
        own_relay.0 > relay.0 && own_relay.0 - relay.0 <= RELAY_LAPSE_TICKS,
        "the station's reading at {}, the drone's own at {}",
        relay.0,
        own_relay.0
    );
    // How far the two readings agree over these 90 s: together for most of it, the station's alone for the ticks before
    // the drone hears itself named, and the drone's own never alone.
    assert!(
        both > 0 && own_only == 0 && station_only == own_relay.0 - relay.0,
        "both {both}, the station's alone {station_only}, the drone's own alone {own_only}"
    );
}

#[test]
fn an_orders_receipt_is_logged_from_heartbeats_as_the_stations_count_moves() {
    // Stranded, seed 1, with its order: the team is out when the order is made, so its receipt opens at none of the
    // fleet, stands there, and completes once the team is heard again through the climb.
    let b = committed("stranded");
    let mut s = Sim::new(Arc::clone(&b), 1);
    let ordered = give_stranded_order(&mut s);
    let fleet = b.scenario.fleet.count();
    // The log's newest receipt for each version, and every event with its tick.
    let mut newest: BTreeMap<u32, (u32, u32)> = BTreeMap::new();
    let mut events: Vec<(u64, u32, u32)> = Vec::new();
    let mut snapshot = None;
    let mut after_snapshot = Vec::new();
    while s.tick() < 900 {
        s.step();
        let t = s.tick();
        for e in s.drain_events() {
            if let EventKind::IntentReceipt {
                version,
                received,
                fleet,
            } = e.kind
            {
                assert_eq!(e.tick, t);
                newest.insert(version, (received, fleet));
                events.push((t, version, received));
                if snapshot.is_some() {
                    after_snapshot.push(e);
                }
            }
        }
        // At every tick the log's newest receipt is the station's count, counted here from its fleet entries and not
        // through `Sim::receipt`: the drones whose last heartbeat reported the version or a later one.
        let version = s.station_intent().version;
        assert_eq!(
            newest.keys().copied().collect::<Vec<_>>(),
            (1..=version).collect::<Vec<_>>(),
            "tick {t}: a receipt for every version made"
        );
        for (&v, &got) in &newest {
            let holding = (s.station_fleet().values())
                .filter(|e| e.intent_version >= v)
                .count() as u32;
            assert_eq!(got, (holding, fleet), "tick {t}, version {v}");
            assert_eq!(s.receipt(v).received, holding);
        }
        // Saved while the count stands at none: a resumed run must log the rest and nothing again.
        if snapshot.is_none() && t == ordered + 20 {
            snapshot = Some(s.snapshot());
        }
    }
    // One version, made on the tick the order was applied, received by none then; the count only rises, an event for
    // each move and none between; and it ends at the whole fleet.
    assert_eq!(s.station_intent().version, 1);
    assert_eq!(events[0], (ordered, 1, 0), "made with the order");
    assert!(
        events
            .windows(2)
            .all(|w| w[1].2 > w[0].2 && w[1].0 > w[0].0),
        "{events:?}"
    );
    assert_eq!(events.last().unwrap().2, fleet, "{events:?}");
    // It stood at none for longer than a heartbeat period: the team was out, not merely late.
    assert!(events[1].0 - events[0].0 > 50, "{events:?}");
    // A run resumed from the snapshot logs the same receipts after it, and none for the count it resumed with.
    let mut resumed = Sim::new(Arc::clone(&b), 1);
    resumed.load_snapshot(&snapshot.unwrap()).unwrap();
    let mut again = Vec::new();
    while resumed.tick() < 900 {
        resumed.step();
        again.extend(
            (resumed.drain_events().into_iter())
                .filter(|e| matches!(e.kind, EventKind::IntentReceipt { .. })),
        );
    }
    assert!(!after_snapshot.is_empty());
    assert_eq!(again, after_snapshot);
}

#[test]
fn a_second_order_has_its_own_receipt_and_the_first_keeps_counting() {
    // The cut Crossing: drones 5 and 6 cut from the rest from 20 s to 50 s, an order at 30 s and another at 35 s.
    let cut = LinkCut {
        nodes: vec![5, 6],
        from_s: 20.0,
        to_s: 50.0,
    };
    let mut s = Sim::new(Arc::new(radio_crossing_bundle(vec![cut])), 3);
    let area = |name: &str, e: f64| {
        OperatorInput::AddWatchArea(MissionArea {
            name: name.into(),
            priority: 2.0,
            polygon: vec![
                Vec2::new(e, 2000.0),
                Vec2::new(e + 400.0, 2000.0),
                Vec2::new(e + 400.0, 2700.0),
            ],
        })
    };
    let mut log: Vec<(u64, u32, u32)> = Vec::new();
    let mut made = Vec::new();
    while s.tick() < 700 {
        if s.tick() == 300 || s.tick() == 350 {
            let name = if s.tick() == 300 { "First" } else { "Second" };
            made.push(s.apply(area(name, 1300.0 + s.tick() as f64)).unwrap().tick);
        }
        s.step();
        for e in s.drain_events() {
            if let EventKind::IntentReceipt {
                version, received, ..
            } = e.kind
            {
                log.push((e.tick, version, received));
            }
        }
    }
    let of = |v: u32| -> Vec<(u64, u32)> {
        (log.iter())
            .filter(|e| e.1 == v)
            .map(|e| (e.0, e.2))
            .collect()
    };
    // Each version opens on the tick its order was applied, at none.
    assert_eq!([of(1)[0], of(2)[0]], [(made[0], 0), (made[1], 0)]);
    // Through the cut both stand at the four drones the station hears; after it both complete.
    let during = |v: u32| of(v).into_iter().rfind(|e| e.0 < 500).unwrap().1;
    assert_eq!([during(1), during(2)], [4, 4]);
    assert_eq!([of(1).last().unwrap().1, of(2).last().unwrap().1], [6, 6]);
}

#[test]
fn the_log_names_a_guard_when_a_heartbeat_reports_it_and_never_from_truth() {
    // Test Ridges on the radio channel, drones 1 to 3 cut from 20 s to 50 s, launched 1 m above the ground and climbing
    // at most 0.2 m/s: the guard lifts drones before the station first hears them, while it hears them, and while it has
    // lost the cut ones. The test-only record holds every lift (the truth, which the metric counts). The operator's log
    // names a guard exactly when the station receives a heartbeat that carries the flag: read here from its fleet
    // entries, a new sent tick with `guarded` set.
    let mut b = test_ridges_bundle();
    b.scenario.drone.search_agl = 1.0;
    b.scenario.drone.max_climb = 0.2;
    b.scenario.channel = ChannelKind::Radio;
    b.scenario.link_cuts = vec![LinkCut {
        nodes: vec![1, 2, 3],
        from_s: 20.0,
        to_s: 50.0,
    }];
    let mut s = Sim::new(Arc::new(b), 1);
    let n = s.drones().len();
    let mut last: Vec<Option<u64>> = vec![None; n];
    let (mut lifts, mut named) = (0u64, 0u64);
    // Lifts on a tick the log names no guard of that drone; guards named on a tick the drone's guard did not act; and
    // lifts on a drone the station does not hear at the end of that tick.
    let (mut unnamed, mut later, mut unheard) = (0u64, 0u64, 0u64);
    for _ in 0..700 {
        s.step();
        let t = s.tick();
        let acted: Vec<NodeId> = (s.drain_unfiltered_guards().into_iter())
            .map(|e| match e.kind {
                EventKind::ClearanceGuard { drone } => drone,
                _ => panic!("{e:?} in the guard record"),
            })
            .collect();
        let mut reported = Vec::new();
        for (&id, e) in s.station_fleet() {
            let i = id as usize - 1;
            if last[i] != Some(e.reported_tick) {
                last[i] = Some(e.reported_tick);
                if e.guarded {
                    reported.push(Event {
                        tick: t,
                        kind: EventKind::ClearanceGuard { drone: id },
                    });
                }
            }
        }
        let logged: Vec<Event> = (s.drain_events().into_iter())
            .filter(|e| matches!(e.kind, EventKind::ClearanceGuard { .. }))
            .collect();
        assert_eq!(logged, reported, "the guards logged at tick {t}");
        let heard: Vec<bool> = s.station_contact().map(|c| c.heard).collect();
        let names =
            |d: NodeId| (logged.iter()).any(|e| e.kind == EventKind::ClearanceGuard { drone: d });
        for &d in &acted {
            lifts += 1;
            if !names(d) {
                unnamed += 1;
            }
            if !heard[d as usize - 1] {
                unheard += 1;
            }
        }
        for e in &logged {
            let EventKind::ClearanceGuard { drone } = e.kind else {
                unreachable!()
            };
            named += 1;
            // A named guard is on a drone the station hears: its heartbeat arrived on this tick.
            assert!(heard[drone as usize - 1], "{e:?}");
            if !acted.contains(&drone) {
                later += 1;
            }
        }
    }
    // The check can fail each way. The truth acted on ticks the log names nothing, and on drones the station did not
    // hear; the log named guards on ticks the guard did not act, a heartbeat later; and it names one per heartbeat, so
    // fewer than the lifts. The record holds every lift the metric counts.
    assert!(
        named > 0 && unnamed > 0 && later > 0 && unheard > 0 && named < lifts,
        "lifts {lifts}, named {named}; lifts unnamed on their tick {unnamed}, on a drone unheard {unheard}; named a \
         heartbeat later {later}"
    );
    assert_eq!(lifts, s.metrics().clearance_interventions);
}

#[test]
fn a_guard_whose_heartbeats_are_lost_is_never_named() {
    // The same world with drones 1 to 3 cut from 2 s on: their guards act (the truth), and the log, which receives no
    // heartbeat of theirs sent after the cut began, names none of them from a second later on.
    let mut b = test_ridges_bundle();
    b.scenario.drone.search_agl = 1.0;
    b.scenario.drone.max_climb = 0.2;
    b.scenario.channel = ChannelKind::Radio;
    b.scenario.link_cuts = vec![LinkCut {
        nodes: vec![1, 2, 3],
        from_s: 2.0,
        to_s: 70.0,
    }];
    let mut s = Sim::new(Arc::new(b), 1);
    let (mut lifts, mut named) = (0u64, 0u64);
    for _ in 0..600 {
        s.step();
        let t = s.tick();
        let cut = |d: NodeId| d <= 3 && t > 30;
        lifts += (s.drain_unfiltered_guards().iter())
            .filter(|e| matches!(e.kind, EventKind::ClearanceGuard { drone } if cut(drone)))
            .count() as u64;
        named += (s.drain_events().iter())
            .filter(|e| matches!(e.kind, EventKind::ClearanceGuard { drone } if cut(drone)))
            .count() as u64;
    }
    assert!(lifts > 0, "the cut drones' guards act");
    assert_eq!(named, 0, "{lifts} lifts on drones the station cannot hear");
}
