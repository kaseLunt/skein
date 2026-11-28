//! Radio attention events are edges in the station's received evidence, never source truth.
use super::*;
use crate::jamming::ExerciseInput;
use crate::testworld::radio_crossing_bundle;
use skein_model::msg::SlotId;
use skein_model::msg::{Dest, Heartbeat, Held, Payload};
use skein_model::radio_observation::{RadioObservation, RadioReport};
use skein_model::view::Activity;

fn world() -> Sim {
    let mut sim = Sim::new(Arc::new(radio_crossing_bundle(vec![])), 1);
    for _ in 0..30 {
        sim.step();
    }
    assert!(!sim.operator_picture().is_empty());
    sim.drain_events();
    sim
}

fn holding(sim: &Sim, handover: bool) -> Held {
    let track = &sim.operator_picture()[0];
    Held {
        slot: SlotId {
            track: track.id,
            index: 0,
        },
        pos: track.est.pos(),
        handover,
    }
}

fn heartbeat(
    id: NodeId,
    tick: u64,
    held: Option<Held>,
    jammed: bool,
    heard_station: Option<u64>,
    raised: bool,
) -> Message {
    Message {
        from: id,
        seq: tick as u32,
        to: Dest::Broadcast,
        sent_tick: tick,
        payload: Payload::RadioHeartbeat {
            heartbeat: Heartbeat {
                pos: Vec3::new(750.0, 1250.0, 321.0),
                vel: Vec3::ZERO,
                activity: if held.is_some() {
                    Activity::Custody
                } else {
                    Activity::Patrol
                },
                held,
                heard_station,
                intent_version: 0,
                climbed: false,
                value: 0.0,
                guarded: false,
            },
            radio: RadioReport {
                noise_dbm: raised.then_some(-90.0),
                measured_tick: Some(tick),
                window_start_tick: Some(tick.saturating_sub(20)),
                jammed,
                neighbors: vec![],
            },
        },
    }
}

/// The station's normal public input interface; nothing patches its private serialized fields.
fn receive(sim: &mut Sim, tick: u64, messages: &[Message]) -> Vec<Event> {
    sim.state.tick = tick;
    sim.event_tracker.picture_before = sim
        .state
        .station
        .picture()
        .iter()
        .map(|track| (track.id, track.est.pos()))
        .collect();
    let bundle = Arc::clone(&sim.bundle);
    let observation = RadioObservation::default();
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
    sim.display_events(tick);
    sim.drain_events()
        .into_iter()
        .filter(|event| {
            matches!(
                event.kind,
                EventKind::DegradedCustodian { .. } | EventKind::InterferenceMeasured { .. }
            )
        })
        .collect()
}

fn clear_fleet(sim: &mut Sim, tick: u64) {
    let reports: Vec<_> = (1..=sim.bundle.scenario.fleet.count())
        .map(|id| heartbeat(id, tick, None, false, Some(tick), false))
        .collect();
    assert!(receive(sim, tick, &reports).is_empty());
}

fn degraded(drone: NodeId, active: bool) -> EventKind {
    EventKind::DegradedCustodian { drone, active }
}

fn kinds(events: Vec<Event>) -> Vec<EventKind> {
    events.into_iter().map(|event| event.kind).collect()
}

#[test]
fn only_received_sole_custodian_degradation_opens_and_closes_attention_episodes() {
    let mut sim = world();
    clear_fleet(&mut sim, 31);
    let held = holding(&sim, false);
    assert!(
        receive(
            &mut sim,
            32,
            &[heartbeat(1, 32, Some(held), false, Some(32), false)]
        )
        .is_empty()
    );
    assert_eq!(
        kinds(receive(
            &mut sim,
            33,
            &[heartbeat(1, 33, Some(held), true, Some(33), false)]
        )),
        vec![degraded(1, true)]
    );
    let repeated = heartbeat(1, 34, Some(held), true, Some(34), false);
    assert!(receive(&mut sim, 34, std::slice::from_ref(&repeated)).is_empty());
    assert!(
        receive(&mut sim, 35, &[repeated]).is_empty(),
        "a repeated heartbeat is not a new episode"
    );
    assert_eq!(
        kinds(receive(
            &mut sim,
            36,
            &[heartbeat(2, 36, Some(held), false, Some(36), false)]
        )),
        vec![degraded(1, false)],
        "a second heard custodian removes sole dependence"
    );
    assert_eq!(
        kinds(receive(
            &mut sim,
            37,
            &[heartbeat(2, 37, None, false, Some(37), false)]
        )),
        vec![degraded(1, true)]
    );
    assert_eq!(
        kinds(receive(
            &mut sim,
            38,
            &[heartbeat(1, 38, Some(held), false, Some(38), false)]
        )),
        vec![degraded(1, false)],
        "a quiet report closes the episode"
    );
    assert!(
        receive(
            &mut sim,
            39,
            &[heartbeat(
                1,
                39,
                Some(Held {
                    handover: true,
                    ..held
                }),
                true,
                Some(39),
                false
            )]
        )
        .is_empty(),
        "a handover holder is not a custodian"
    );
    assert_eq!(
        kinds(receive(
            &mut sim,
            40,
            &[heartbeat(1, 40, Some(held), true, Some(40), false)]
        )),
        vec![degraded(1, true)]
    );
    assert_eq!(
        kinds(receive(&mut sim, 91, &[])),
        vec![degraded(1, false)],
        "silence clears the heard-custodian condition"
    );
}

#[test]
fn a_heard_deaf_custodian_needs_no_jam_classification_to_raise_attention() {
    let mut sim = world();
    clear_fleet(&mut sim, 101);
    let held = holding(&sim, false);
    assert_eq!(
        kinds(receive(
            &mut sim,
            102,
            &[heartbeat(1, 102, Some(held), false, Some(1), false)]
        )),
        vec![degraded(1, true)]
    );
    assert_eq!(
        kinds(receive(
            &mut sim,
            103,
            &[heartbeat(1, 103, Some(held), false, Some(103), false)]
        )),
        vec![degraded(1, false)]
    );
}

fn returning_custodian(jammed: bool) -> (Sim, Held, Vec<Event>) {
    let mut sim = world();
    clear_fleet(&mut sim, 31);
    let held = holding(&sim, false);
    assert!(receive(&mut sim, 82, &[]).is_empty());
    assert_eq!(
        sim.station_fleet()[&1].contact(82, sim.contact_ticks()),
        Contact::Silent
    );
    let events = receive(
        &mut sim,
        132,
        &[heartbeat(1, 132, Some(held), jammed, Some(1), false)],
    );
    assert!(
        sim.station_fleet()[&1].deaf(132, 100),
        "D27 still marks the first report deaf"
    );
    assert_eq!(
        sim.station_fleet()[&1].contact(132, sim.contact_ticks()),
        Contact::Heard
    );
    (sim, held, events)
}

#[test]
fn a_stale_first_heartbeat_after_contact_returns_does_not_raise_a_fleeting_alarm() {
    let (mut sim, held, first) = returning_custodian(false);
    assert!(first.is_empty());
    for tick in 133..142 {
        assert!(receive(&mut sim, tick, &[]).is_empty());
    }
    assert!(
        receive(
            &mut sim,
            142,
            &[heartbeat(1, 142, Some(held), false, Some(140), false)]
        )
        .is_empty(),
        "the next normal heartbeat clears deafness before any alarm"
    );
}

#[test]
fn persistent_deafness_raises_after_one_heartbeat_and_survives_restore_during_the_wait() {
    let (mut direct, held, first) = returning_custodian(false);
    assert!(first.is_empty());
    assert!(receive(&mut direct, 136, &[]).is_empty());
    let mut resumed = world();
    resumed.load_snapshot(&direct.snapshot()).unwrap();
    assert_eq!(direct.digest(), resumed.digest());
    for tick in 137..=143 {
        let reports = if tick == 143 {
            vec![heartbeat(1, tick, Some(held), false, Some(tick), false)]
        } else {
            vec![]
        };
        let actual = receive(&mut direct, tick, &reports);
        assert_eq!(
            receive(&mut resumed, tick, &reports),
            actual,
            "restored alarm at {tick}"
        );
        assert_eq!(direct.digest(), resumed.digest());
        let expected = match tick {
            142 => vec![degraded(1, true)],
            143 => vec![degraded(1, false)],
            _ => vec![],
        };
        assert_eq!(kinds(actual), expected, "alarm at {tick}");
    }
}

#[test]
fn a_distinct_heartbeat_sent_after_the_return_confirms_deafness_but_old_reports_do_not() {
    let (mut sim, held, first) = returning_custodian(false);
    assert!(first.is_empty());
    for (tick, sent) in [(133, 132), (134, 131)] {
        assert!(
            receive(
                &mut sim,
                tick,
                &[heartbeat(1, sent, Some(held), false, Some(1), false)]
            )
            .is_empty(),
            "duplicate or older heartbeat does not confirm"
        );
    }
    assert_eq!(
        kinds(receive(
            &mut sim,
            138,
            &[heartbeat(1, 137, Some(held), false, Some(1), false)]
        )),
        vec![degraded(1, true)]
    );
}

#[test]
fn a_jammed_sole_custodian_raises_immediately_on_its_first_returned_heartbeat() {
    let (_, _, events) = returning_custodian(true);
    assert_eq!(kinds(events), vec![degraded(1, true)]);
}

#[test]
fn a_long_custom_contact_horizon_does_not_restart_confirmation_when_history_would_expire() {
    let mut sim = world();
    Arc::make_mut(&mut sim.bundle).scenario.radio.contact_s = 30.0;
    clear_fleet(&mut sim, 31);
    let held = holding(&sim, false);
    assert!(
        receive(
            &mut sim,
            32,
            &[heartbeat(1, 32, Some(held), false, Some(32), false)]
        )
        .is_empty()
    );
    for tick in 33..=250 {
        let messages = if tick == 250 {
            vec![heartbeat(
                1,
                tick,
                Some(holding(&sim, false)),
                false,
                Some(32),
                false,
            )]
        } else {
            vec![]
        };
        let events = kinds(receive(&mut sim, tick, &messages));
        assert_eq!(
            events,
            if tick == 133 {
                vec![degraded(1, true)]
            } else {
                vec![]
            },
            "tick {tick}"
        );
    }
    assert!(
        sim.state
            .station
            .contact_confirmed(1, 250, sim.contact_ticks())
    );
}

#[test]
fn measured_region_events_name_received_observation_positions_and_only_new_episodes() {
    let mut sim = world();
    clear_fleet(&mut sim, 31);
    let report = heartbeat(3, 32, None, false, Some(32), true);
    let expected = EventKind::InterferenceMeasured {
        drone: 3,
        e: 750.0,
        n: 1250.0,
    };
    assert_eq!(
        kinds(receive(&mut sim, 32, std::slice::from_ref(&report))),
        vec![expected.clone()]
    );
    assert!(receive(&mut sim, 33, &[report]).is_empty());
    assert!(
        receive(&mut sim, 612, &[]).is_empty(),
        "expiry is not another raise"
    );
    assert!(receive(&mut sim, 613, &[]).is_empty());
    assert_eq!(
        kinds(receive(
            &mut sim,
            614,
            &[heartbeat(3, 614, None, false, Some(614), true)]
        )),
        vec![expected]
    );
    assert!(
        sim.bundle.scenario.jammers.is_empty(),
        "this test has no sources to locate"
    );
}

#[test]
fn source_and_drone_truth_cannot_raise_station_attention_without_reports() {
    let mut clean = world();
    clear_fleet(&mut clean, 31);
    let snapshot = clean.snapshot();
    let mut poisoned = world();
    poisoned.load_snapshot(&snapshot).unwrap();
    poisoned
        .state
        .channel
        .radio_mut()
        .unwrap()
        .jamming
        .apply(
            &ExerciseInput::PlaceJammer {
                site: Vec2::new(1900.0, 2100.0),
                power_w: 100.0,
            },
            &poisoned.bundle.scenario,
            &poisoned.bundle.terrain,
        )
        .unwrap();
    poisoned.scratch.ni_dbm.fill(0.0);
    for drone in &mut poisoned.state.drones {
        drone.kin.pos = Vec3::new(10.0, 10.0, 100.0);
        drone.record.activity = Activity::Custody;
    }
    assert!(receive(&mut clean, 32, &[]).is_empty());
    assert!(receive(&mut poisoned, 32, &[]).is_empty());
    let held = holding(&clean, false);
    let report = heartbeat(1, 33, Some(held), true, Some(33), true);
    let expected = receive(&mut clean, 33, std::slice::from_ref(&report));
    assert_eq!(
        expected.len(),
        2,
        "the shared report causes both conditions"
    );
    assert_eq!(
        receive(&mut poisoned, 33, &[report]),
        expected,
        "source positions and drone truth cannot change the event or its location"
    );
}

#[test]
fn radio_attention_snapshot_continuation_does_not_repeat_open_episodes() {
    let mut direct = world();
    clear_fleet(&mut direct, 31);
    let held = holding(&direct, false);
    assert_eq!(
        receive(
            &mut direct,
            32,
            &[heartbeat(1, 32, Some(held), true, Some(32), true)]
        )
        .len(),
        2
    );
    let snapshot = direct.snapshot();
    let mut resumed = world();
    resumed.load_snapshot(&snapshot).unwrap();
    assert_eq!(resumed.digest(), direct.digest());
    for (tick, jammed) in [(33, true), (34, false), (35, true), (36, false)] {
        let reports = [heartbeat(1, tick, Some(held), jammed, Some(tick), true)];
        let expected = receive(&mut direct, tick, &reports);
        assert_eq!(
            receive(&mut resumed, tick, &reports),
            expected,
            "restored event stream at tick {tick}"
        );
        assert_eq!(resumed.digest(), direct.digest());
        if tick == 33 {
            assert!(
                expected.is_empty(),
                "restoring an open episode must not reopen it"
            );
        } else {
            assert_eq!(kinds(expected), vec![degraded(1, jammed)]);
        }
    }
}
