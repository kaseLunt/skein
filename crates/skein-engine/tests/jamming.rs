use std::sync::Arc;

use skein_engine::jamming::{
    ExerciseInput, InputEntry, JammerSpec, JammingState, ScheduledExercise,
};
use skein_engine::scenario::ChannelKind;
use skein_engine::testworld::{crossing_bundle, radio_crossing_bundle};
use skein_engine::{ScenarioBundle, Sim};
use skein_model::geom::Vec2;
use skein_model::msg::{OperatorInput, PatrolArea, ScheduledInput};

fn jammer(windows: Vec<[f64; 2]>) -> JammerSpec {
    JammerSpec {
        site: Vec2::new(1500.0, 1500.0),
        height_m: 2.0,
        power_w: 10.0,
        gain_dbi: 3.0,
        bandwidth_mhz: 80.0,
        on: windows,
    }
}

fn bundle(jammers: Vec<JammerSpec>) -> Arc<ScenarioBundle> {
    let mut b = radio_crossing_bundle(vec![]);
    b.scenario.jammers = jammers;
    b.validate().unwrap();
    Arc::new(b)
}

fn place() -> ExerciseInput {
    ExerciseInput::PlaceJammer {
        site: Vec2::new(1500.0, 1500.0),
        power_w: 10.0,
    }
}

fn scheduled(tick: u64, exercise: ExerciseInput) -> ScheduledExercise {
    ScheduledExercise { tick, exercise }
}

fn run_to(sim: &mut Sim, tick: u64) {
    while sim.tick() < tick {
        sim.step();
    }
}

#[test]
fn vehicle_truth_is_bit_identical_across_ideal_radio_and_jammed_arms() {
    let ideal_world = crossing_bundle();
    let radio_world = radio_crossing_bundle(vec![skein_engine::scenario::LinkCut {
        nodes: vec![0],
        from_s: 5.0,
        to_s: 15.0,
    }]);
    let mut jammed_world = radio_world.clone();
    jammed_world.scenario.jammers = vec![JammerSpec {
        power_w: 100.0,
        ..jammer(vec![[20.0, 100.0]])
    }];
    jammed_world.validate().unwrap();
    let mut ideal = Sim::new(Arc::new(ideal_world), 17);
    let mut radio = Sim::new(Arc::new(radio_world), 17);
    let mut jammed = Sim::new(Arc::new(jammed_world), 17);
    // The full truth state includes distance, speed, dwell and route-leg counters. Postcard keeps
    // their exact floating-point bits, beyond the numeric equality of reported positions.
    let truth = |sim: &Sim| postcard::to_allocvec(sim.vehicles()).unwrap();
    let initial = truth(&ideal);
    let floor = radio.bundle().scenario.radio.noise_floor_dbm;
    let mut cut_changed_delivery = false;
    let mut source_raised_noise = false;
    let mut source_changed_links = false;
    for tick in 1..=1200 {
        let before = (
            ideal.metrics().messages_delivered,
            radio.metrics().messages_delivered,
        );
        ideal.step();
        radio.step();
        jammed.step();
        let expected = truth(&ideal);
        assert_eq!(
            truth(&radio),
            expected,
            "radio vehicle truth at tick {tick}"
        );
        assert_eq!(
            truth(&jammed),
            expected,
            "jammed vehicle truth at tick {tick}"
        );
        if (50..150).contains(&tick) {
            cut_changed_delivery |= ideal.metrics().messages_delivered - before.0
                > radio.metrics().messages_delivered - before.1;
        }
        for node in 0..=radio.bundle().scenario.fleet.count() {
            assert_eq!(radio.noise_dbm(node).to_bits(), floor.to_bits());
            if (200..1000).contains(&tick) {
                source_raised_noise |= jammed.noise_dbm(node) > floor;
                for peer in 0..=radio.bundle().scenario.fleet.count() {
                    source_changed_links |= radio
                        .radio()
                        .unwrap()
                        .links()
                        .directed(node as usize, peer as usize)
                        != jammed
                            .radio()
                            .unwrap()
                            .links()
                            .directed(node as usize, peer as usize);
                }
            } else {
                assert_eq!(jammed.noise_dbm(node).to_bits(), floor.to_bits());
            }
        }
    }
    assert_ne!(truth(&ideal), initial, "vehicles must actually move");
    assert!(
        ideal.vehicles().iter().any(|v| v.legs > 0),
        "the comparison must cross a route decision"
    );
    assert!(
        cut_changed_delivery,
        "ideal and radio must experience different delivery"
    );
    assert!(
        source_raised_noise && source_changed_links,
        "the source must affect both NI and links"
    );
    assert!(
        jammed.radio().unwrap().stats().unreachable > radio.radio().unwrap().stats().unreachable
    );
}

#[test]
fn startup_is_not_counted_as_deaf_before_the_ten_second_deadline() {
    let mut sim = Sim::new(bundle(vec![]), 1);
    for _ in 0..100 {
        sim.step();
        assert_eq!(sim.jamming_evidence().unwrap().deaf_node_ticks, 0);
        for drone in sim.drones() {
            assert!(!sim.drone_view(drone.id).unwrap().deaf);
        }
    }
}

#[test]
fn scripted_jammers_use_half_open_tick_windows_and_scenario_defaults() {
    let spec: JammerSpec =
        serde_json::from_str(r#"{"site":{"e":1500,"n":1500},"on":[[1,2],[3,4]]}"#).unwrap();
    assert_eq!(spec, jammer(vec![[1.0, 2.0], [3.0, 4.0]]));
    assert!(!spec.active(9));
    assert!(spec.active(10));
    assert!(spec.active(19));
    assert!(!spec.active(20));
    assert!(spec.active(30));
    assert!(!spec.active(40));
    let b = bundle(vec![spec]);
    let mut sim = Sim::new(b.clone(), 4);
    let floor = b.scenario.radio.noise_floor_dbm.to_bits();
    run_to(&mut sim, 9);
    assert_eq!(sim.noise_dbm(1).to_bits(), floor);
    sim.step();
    assert!(sim.noise_dbm(1) > b.scenario.radio.noise_floor_dbm);
    run_to(&mut sim, 20);
    assert_eq!(sim.noise_dbm(1).to_bits(), floor);
}

#[test]
fn scenario_jammers_are_radio_only_bounded_and_absent_from_old_json() {
    let ideal = crossing_bundle();
    let old_json = serde_json::to_string(&ideal.scenario).unwrap();
    assert!(!old_json.contains("jammers"));
    let mut bad = ideal.clone();
    bad.scenario.jammers = vec![jammer(vec![[1.0, 2.0]])];
    assert!(bad.validate().is_err());
    bad.scenario.channel = ChannelKind::Radio;
    assert!(bad.validate().is_ok());
    bad.scenario.jammers = vec![jammer(vec![]); 5];
    assert!(
        bad.validate().is_err(),
        "inactive sources still count toward the bound"
    );
    for power in [0.0, -1.0, 100.01, f64::NAN] {
        bad.scenario.jammers = vec![JammerSpec {
            power_w: power,
            ..jammer(vec![])
        }];
        assert!(bad.validate().is_err());
    }
    for windows in [
        vec![[-1.0, 2.0]],
        vec![[2.0, 2.0]],
        vec![[2.0, 1.0]],
        vec![[1.0, 1.001]],
    ] {
        bad.scenario.jammers = vec![jammer(windows)];
        assert!(bad.validate().is_err());
    }
}

#[test]
fn lifting_a_scripted_source_is_permanent_and_frees_one_of_the_four_slots() {
    let b = bundle(vec![jammer(vec![[1.0, 2.0], [3.0, 4.0]]); 4]);
    let mut state = JammingState::default();
    state.initialize(&b.scenario, b.scenario.fleet.count() as usize + 1);
    assert!(state.active(&b.scenario, &b.terrain, 0).is_empty());
    assert!(state.apply(&place(), &b.scenario, &b.terrain).is_err());
    state
        .apply(
            &ExerciseInput::LiftJammer { id: 1 },
            &b.scenario,
            &b.terrain,
        )
        .unwrap();
    state.apply(&place(), &b.scenario, &b.terrain).unwrap();
    let active = state.active(&b.scenario, &b.terrain, 30);
    assert_eq!(
        active.iter().map(|(id, _)| *id).collect::<Vec<_>>(),
        vec![2, 3, 4, 5]
    );
    assert!(
        state
            .apply(
                &ExerciseInput::LiftJammer { id: 1 },
                &b.scenario,
                &b.terrain
            )
            .is_err()
    );
    state
        .apply(
            &ExerciseInput::LiftJammer { id: 5 },
            &b.scenario,
            &b.terrain,
        )
        .unwrap();
    state.apply(&place(), &b.scenario, &b.terrain).unwrap();
    assert_eq!(state.placed[0].id, 6, "a lifted id is never reused");
}

#[test]
fn live_validation_includes_pending_inputs_and_never_mutates_on_rejection() {
    let b = bundle(vec![]);
    let mut sim = Sim::new(b, 3);
    for _ in 0..4 {
        assert_eq!(sim.inject(place()).unwrap().tick, 1);
    }
    let before = sim.digest();
    assert!(sim.check_exercise(&place()).is_err());
    assert!(sim.inject(place()).is_err());
    assert_eq!(
        sim.digest(),
        before,
        "a queued fifth source does not alter state"
    );
    sim.inject(ExerciseInput::LiftJammer { id: 1 }).unwrap();
    sim.inject(place()).unwrap();
    sim.step();
    assert!(sim.noise_dbm(1) > sim.bundle().scenario.radio.noise_floor_dbm);
    let before = sim.digest();
    for input in [
        ExerciseInput::PlaceJammer {
            site: Vec2::new(-1.0, 0.0),
            power_w: 10.0,
        },
        ExerciseInput::PlaceJammer {
            site: Vec2::ZERO,
            power_w: 0.0,
        },
        ExerciseInput::LiftJammer { id: 99 },
    ] {
        assert!(sim.inject(input).is_err());
        assert_eq!(sim.digest(), before);
    }
    assert!(sim.schedule_exercise(scheduled(1, place())).is_err());
    assert!(
        sim.schedule_exercise(scheduled(sim.duration_ticks() + 1, place()))
            .is_err()
    );
    let mut ideal = Sim::new(Arc::new(crossing_bundle()), 3);
    assert!(ideal.inject(place()).is_err());
}

#[test]
fn inserting_an_input_that_invalidates_a_later_lift_is_transactionally_refused() {
    let mut sim = Sim::new(bundle(vec![]), 2);
    sim.schedule_exercise(scheduled(20, place())).unwrap();
    sim.schedule_exercise(scheduled(30, ExerciseInput::LiftJammer { id: 1 }))
        .unwrap();
    let before = sim.digest();
    assert!(
        sim.schedule_exercise(scheduled(25, ExerciseInput::LiftJammer { id: 1 }))
            .is_err()
    );
    assert_eq!(sim.digest(), before);
    run_to(&mut sim, 29);
    assert!(sim.noise_dbm(1) > sim.bundle().scenario.radio.noise_floor_dbm);
    sim.step();
    assert_eq!(
        sim.noise_dbm(1).to_bits(),
        sim.bundle().scenario.radio.noise_floor_dbm.to_bits()
    );
}

#[test]
fn snapshot_resume_with_an_active_source_and_pending_lift_matches_every_tick() {
    let b = bundle(vec![]);
    let mut direct = Sim::new(b.clone(), 8);
    direct.schedule_exercise(scheduled(10, place())).unwrap();
    direct
        .schedule_exercise(scheduled(65, ExerciseInput::LiftJammer { id: 1 }))
        .unwrap();
    run_to(&mut direct, 35);
    assert!(direct.noise_dbm(1) > b.scenario.radio.noise_floor_dbm);
    let before = direct.digest();
    let snapshot = direct.snapshot();
    let mut restored = Sim::new(b.clone(), 999);
    restored.load_snapshot(&snapshot).unwrap();
    assert_eq!(
        restored.digest(),
        before,
        "restore only reconstructs derived receiver NI"
    );
    for node in 0..=b.scenario.fleet.count() {
        assert_eq!(
            restored.noise_dbm(node).to_bits(),
            direct.noise_dbm(node).to_bits()
        );
    }
    for _ in 35..90 {
        direct.step();
        restored.step();
        assert_eq!(restored.digest(), direct.digest(), "tick {}", direct.tick());
        assert_eq!(
            restored.noise_dbm(1).to_bits(),
            direct.noise_dbm(1).to_bits()
        );
    }
    assert_eq!(
        direct.noise_dbm(1).to_bits(),
        b.scenario.radio.noise_floor_dbm.to_bits()
    );
}

#[test]
fn a_quiet_snapshot_restores_the_exact_floor_and_a_seek_replays_the_mixed_input_log() {
    let b = bundle(vec![]);
    let inputs = vec![
        InputEntry::Exercise(scheduled(10, place())),
        InputEntry::Operator(ScheduledInput {
            tick: 20,
            input: OperatorInput::SetPatrolArea(PatrolArea {
                center: Vec2::new(1000.0, 1000.0),
                radius: 500.0,
            }),
        }),
        InputEntry::Exercise(scheduled(60, ExerciseInput::LiftJammer { id: 1 })),
    ];
    let json = serde_json::to_string(&inputs).unwrap();
    let read: Vec<InputEntry> = serde_json::from_str(&json).unwrap();
    assert_eq!(read, inputs);
    let mut direct = Sim::new(b.clone(), 11);
    for entry in inputs.iter().cloned() {
        direct.schedule_entry(entry).unwrap();
    }
    run_to(&mut direct, 5);
    let early = direct.snapshot();
    run_to(&mut direct, 80);
    let mut seek = Sim::new(b.clone(), 11);
    seek.load_snapshot(&early).unwrap();
    let before = seek.digest();
    for node in 0..=b.scenario.fleet.count() {
        assert_eq!(
            seek.noise_dbm(node).to_bits(),
            b.scenario.radio.noise_floor_dbm.to_bits()
        );
    }
    assert_eq!(seek.digest(), before);
    seek.clear_pending_inputs();
    for entry in read {
        seek.schedule_entry(entry).unwrap();
    }
    run_to(&mut seek, 80);
    assert_eq!(seek.digest(), direct.digest());
    assert_eq!(
        seek.noise_dbm(1).to_bits(),
        b.scenario.radio.noise_floor_dbm.to_bits()
    );
}

#[test]
fn quiet_radio_evidence_has_no_measured_raise_or_activation() {
    let mut sim = Sim::new(bundle(vec![]), 13);
    run_to(&mut sim, 150);
    let evidence = sim.jamming_evidence().unwrap();
    assert_eq!(evidence.explained_raises, 0);
    assert_eq!(evidence.noise_explained_raises, 0);
    assert_eq!(evidence.unexplained_raises, 0);
    assert_eq!(evidence.quiet_raised_ticks, 0);
    assert_eq!(evidence.activation_started, 0);
    assert_eq!(evidence.raised_cell_samples, 0);
}

#[test]
fn an_unmeasured_activation_times_out_after_sixty_seconds_and_a_short_window_is_censored() {
    let mut b = radio_crossing_bundle(vec![skein_engine::scenario::LinkCut {
        nodes: vec![0],
        from_s: 0.0,
        to_s: 80.0,
    }]);
    b.scenario.duration_s = 80.0;
    b.scenario.jammers = vec![jammer(vec![[1.0, 70.0], [75.0, 79.0]])];
    b.validate().unwrap();
    let mut sim = Sim::new(Arc::new(b), 4);
    run_to(&mut sim, 609);
    assert_eq!(sim.jamming_evidence().unwrap().activation_timeouts, 0);
    sim.step();
    assert_eq!(sim.jamming_evidence().unwrap().activation_timeouts, 1);
    run_to(&mut sim, 799);
    let evidence = sim.jamming_evidence().unwrap();
    assert_eq!(evidence.activation_started, 2);
    assert_eq!(evidence.activation_met, 0);
    assert_eq!(evidence.activation_timeouts, 1);
    assert_eq!(evidence.activation_censored, 1);
    assert_eq!(evidence.first_active_tick, Some(10));
    assert_eq!(evidence.first_raised_tick, None);
}

#[test]
fn a_seek_branch_validates_against_applied_sources_without_the_abandoned_future() {
    let b = bundle(vec![]);
    let mut sim = Sim::new(b.clone(), 19);
    sim.schedule_exercise(scheduled(1, place())).unwrap();
    sim.schedule_exercise(scheduled(11, ExerciseInput::LiftJammer { id: 1 }))
        .unwrap();
    run_to(&mut sim, 5);
    let at_five = sim.snapshot();
    run_to(&mut sim, 12);
    assert_eq!(
        sim.noise_dbm(1).to_bits(),
        b.scenario.radio.noise_floor_dbm.to_bits()
    );
    sim.load_snapshot(&at_five).unwrap();
    assert!(sim.noise_dbm(1) > b.scenario.radio.noise_floor_dbm);
    let lift = ExerciseInput::LiftJammer { id: 1 };
    let before = sim.snapshot();
    assert!(
        sim.check_exercise(&lift).is_err(),
        "an ordinary insertion would invalidate the already queued tick-11 lift"
    );
    assert!(
        sim.check_exercise_after_branch(&lift).is_ok(),
        "a branch abandons that tick-11 lift"
    );
    assert_eq!(
        sim.snapshot(),
        before,
        "prospective validation itself never edits the future"
    );
    sim.clear_pending_inputs();
    assert_eq!(sim.inject(lift).unwrap().tick, 6);
    sim.step();
    assert_eq!(
        sim.noise_dbm(1).to_bits(),
        b.scenario.radio.noise_floor_dbm.to_bits()
    );
    run_to(&mut sim, 12);
    let mut replay = Sim::new(b, 19);
    replay.schedule_exercise(scheduled(1, place())).unwrap();
    replay
        .schedule_exercise(scheduled(6, ExerciseInput::LiftJammer { id: 1 }))
        .unwrap();
    run_to(&mut replay, 12);
    assert_eq!(
        sim.digest(),
        replay.digest(),
        "branch equals its new input log, with no abandoned lift"
    );
}

#[test]
fn refusing_a_prospective_branch_preserves_pending_inputs_state_and_undrained_events() {
    let b = bundle(vec![]);
    let make = || {
        let mut sim = Sim::new(b.clone(), 23);
        sim.schedule_exercise(scheduled(1, place())).unwrap();
        sim.schedule_exercise(scheduled(11, ExerciseInput::LiftJammer { id: 1 }))
            .unwrap();
        sim.schedule(ScheduledInput {
            tick: 5,
            input: OperatorInput::SetPatrolArea(PatrolArea {
                center: Vec2::new(1000.0, 1000.0),
                radius: 500.0,
            }),
        })
        .unwrap();
        run_to(&mut sim, 5);
        sim
    };
    let mut control = make();
    let expected_events = control.drain_events();
    assert!(
        !expected_events.is_empty(),
        "the event-preservation check must have something to lose"
    );
    let mut branch = make();
    let (digest, snapshot) = (branch.digest(), branch.snapshot());
    for invalid in [
        ExerciseInput::LiftJammer { id: 99 },
        ExerciseInput::PlaceJammer {
            site: Vec2::new(-1.0, 100.0),
            power_w: 10.0,
        },
        ExerciseInput::PlaceJammer {
            site: Vec2::new(100.0, 100.0),
            power_w: 101.0,
        },
    ] {
        assert!(branch.check_exercise_after_branch(&invalid).is_err());
        assert_eq!(branch.digest(), digest);
        assert_eq!(
            branch.snapshot(),
            snapshot,
            "refusal must keep queued exercise and operator inputs"
        );
    }
    assert_eq!(branch.drain_events(), expected_events);
    assert!(
        branch
            .check_exercise(&ExerciseInput::LiftJammer { id: 1 })
            .is_err(),
        "the old tick-11 lift still exists"
    );
    run_to(&mut branch, 12);
    run_to(&mut control, 12);
    assert_eq!(branch.digest(), control.digest());
    assert_eq!(branch.drain_events(), control.drain_events());
}
