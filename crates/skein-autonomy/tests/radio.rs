mod common;

use common::{DT, drone_view, station_view, world};
use skein_autonomy::radio::{MeasuredRegion, RadioState};
use skein_autonomy::{DroneAutonomy, PatrolBrain, StationBrain};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::CellGrid;
use skein_model::msg::{Dest, Heartbeat, Message, Payload};
use skein_model::radio_observation::{
    RadioMeasurement, RadioNeighbor, RadioObservation, RadioReport,
};
use skein_model::view::{Activity, Intents, StationIntents};

fn hb(from: u32, tick: u64) -> Message {
    Message {
        from,
        seq: tick as u32,
        to: Dest::Broadcast,
        sent_tick: tick,
        payload: Payload::Heartbeat(Heartbeat {
            pos: Vec3::new(250.0, 250.0, 750.0),
            vel: Vec3::ZERO,
            activity: Activity::Patrol,
            held: None,
            heard_station: Some(tick),
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        }),
    }
}

fn observation(tick: u64, noise_dbm: f64) -> RadioObservation {
    RadioObservation {
        measurement: Some(RadioMeasurement { tick, noise_dbm }),
        neighbors: vec![],
    }
}

#[test]
fn three_distinct_samples_are_required_and_the_minimum_is_rounded_only_for_reporting() {
    let mut state = RadioState::default();
    state.update(0, DT, -102.0, &observation(0, -94.0), &[hb(2, 0)]);
    for now in 1..10 {
        state.update(now, DT, -102.0, &observation(0, -94.0), &[]);
    }
    assert_eq!(
        state.report().noise_dbm,
        None,
        "one sample seen ten times is still one sample"
    );
    state.update(10, DT, -102.0, &observation(10, -95.6), &[]);
    state.update(20, DT, -102.0, &observation(20, -95.2), &[]);
    assert_eq!(state.report().noise_dbm, Some(-96.0));
    assert!(
        !state.report().jammed,
        "only two seconds without a heartbeat"
    );
    state.update(30, DT, -102.0, &observation(20, -95.2), &[]);
    assert!(
        state.report().jammed,
        "raised robust level plus three seconds of silence"
    );
    state.update(40, DT, -102.0, &observation(40, -96.1), &[]);
    assert_eq!(state.report().noise_dbm, Some(-96.0));
    assert!(
        !state.report().jammed,
        "classification tests the unrounded robust level"
    );
}

#[test]
fn high_noise_without_a_delivery_history_is_not_enough_and_a_quiet_sample_clears_jam() {
    let mut state = RadioState::default();
    for tick in [0, 10, 20, 30] {
        state.update(tick, DT, -102.0, &observation(tick, -80.0), &[]);
    }
    assert!(!state.report().jammed);
    state.update(40, DT, -102.0, &observation(40, -80.0), &[hb(4, 40)]);
    state.update(70, DT, -102.0, &observation(70, -80.0), &[]);
    assert!(state.report().jammed);
    state.update(80, DT, -102.0, &observation(80, -102.0), &[]);
    assert!(!state.report().jammed);
}

#[test]
fn delivery_ratio_uses_distinct_senders_in_the_previous_window_and_is_strictly_below_half() {
    let run = |drop_some: bool| {
        let mut state = RadioState::default();
        for now in 0..=200 {
            let mut inbox = vec![];
            if now % 10 == 0 {
                if now < 100 || !drop_some || now % 20 == 0 {
                    inbox.push(hb(1, now));
                }
                if now < 100 {
                    inbox.push(hb(2, now));
                }
            }
            state.update(now, DT, -102.0, &observation(now / 10 * 10, -90.0), &inbox);
        }
        state.report().jammed
    };
    assert!(
        !run(false),
        "10 heartbeats over 10 × 2 senders is 0.5, not below it"
    );
    assert!(
        run(true),
        "5 over 20 is below 0.5, despite hearing someone within two seconds"
    );
}

#[test]
fn measured_cells_expire_each_report_and_keep_a_lower_newer_maximum() {
    let mut region = MeasuredRegion::default();
    let grid = CellGrid::covering(1500.0, 1000.0, 500.0);
    region.prepare(grid, 0, DT);
    let report = |level, oldest| RadioReport {
        noise_dbm: Some(level),
        measured_tick: Some(oldest + 20),
        window_start_tick: Some(oldest),
        ..RadioReport::default()
    };
    region.hear(1, 30, Vec3::new(100.0, 100.0, 750.0), &report(-80.0, 10));
    region.hear(2, 320, Vec3::new(200.0, 100.0, 650.0), &report(-90.0, 300));
    region.hear(3, 330, Vec3::new(700.0, 100.0, 750.0), &report(-102.0, 310));
    region.hear(4, 330, Vec3::new(1600.0, 100.0, 750.0), &report(-70.0, 310));
    let initial = region.cells(330, DT, -102.0);
    assert_eq!(
        initial.len(),
        1,
        "quiet, unsampled and outside ground is blank"
    );
    assert_eq!((initial[0].cell, initial[0].noise_dbm), (0, -80.0));
    region.prepare(grid, 611, DT);
    let later = region.cells(611, DT, -102.0);
    assert_eq!(later.len(), 1);
    assert_eq!(
        (later[0].noise_dbm, later[0].reporter, later[0].pos.u),
        (-90.0, 2, 650.0)
    );
    assert!(region.cells(901, DT, -102.0).is_empty());
}

#[test]
fn radio_heartbeats_share_contact_fields_and_reach_the_station_measured_region() {
    let w = world();
    let mut drone = PatrolBrain::new(w.mission.initial_patrol);
    let mut out = Intents::default();
    let mut last = None;
    for tick in [9, 19, 29] {
        let obs = observation(tick, -90.0);
        let mut view = drone_view(&w, tick, 1, Vec2::new(250.0, 250.0), &[], &[]);
        view.radio_observation = Some(&obs);
        out.clear();
        drone.decide(&view, &mut out);
        last = out
            .outbox
            .iter()
            .find(|m| m.payload.heartbeat().is_some())
            .cloned();
    }
    let payload = last.unwrap().payload;
    assert_eq!(payload.radio_report().unwrap().noise_dbm, Some(-90.0));
    let inbox = [Message {
        from: 1,
        seq: 3,
        to: Dest::Broadcast,
        sent_tick: 29,
        payload,
    }];
    let own = observation(30, -102.0);
    let mut view = station_view(&w, 30, &inbox);
    view.radio_observation = Some(&own);
    let mut station = StationBrain::default();
    station.decide(&view, &mut StationIntents::default());
    assert!(station.fleet().contains_key(&1));
    assert_eq!(station.fleet_radio(1).unwrap().noise_dbm, Some(-90.0));
    assert_eq!(station.measured_region().cells(30, DT, -102.0).len(), 1);
}

#[test]
fn current_neighbors_are_reported_without_inventing_other_nodes_positions() {
    let mut state = RadioState::default();
    let neighbors = vec![RadioNeighbor {
        node: 4,
        received_dbm: -87.0,
        heard_tick: 11,
    }];
    let obs = RadioObservation {
        measurement: None,
        neighbors: neighbors.clone(),
    };
    state.update(11, DT, -102.0, &obs, &[]);
    assert_eq!(state.report().neighbors, neighbors);
    state.update(62, DT, -102.0, &RadioObservation::default(), &[]);
    assert!(state.report().neighbors.is_empty());
}

#[test]
fn extreme_finite_quiet_baselines_stay_exact_and_do_not_raise_a_cell() {
    for floor in [-f64::MAX, f64::MAX] {
        let mut state = RadioState::default();
        for tick in [0, 10, 20, 50] {
            let inbox = if tick == 0 { vec![hb(4, 0)] } else { vec![] };
            state.update(tick, DT, floor, &observation(tick, floor), &inbox);
        }
        assert_eq!(state.report().noise_dbm.unwrap().to_bits(), floor.to_bits());
        assert!(!state.report().jammed);
        let mut region = MeasuredRegion::default();
        region.prepare(CellGrid::covering(1000.0, 1000.0, 500.0), 50, DT);
        region.hear(1, 50, Vec3::new(100.0, 100.0, 250.0), state.report());
        assert!(region.cells(50, DT, floor).is_empty());
    }
}

#[test]
fn an_outlier_after_two_high_measurements_cannot_extend_the_oldest_observation_lifetime() {
    let mut state = RadioState::default();
    // Two elevated measurements, then a single quiet-floor +6 dB outlier. The robust report is
    // raised, but its support still includes the observations at 80 and 90, not just tick 100.
    for (tick, level) in [(80, -90.0), (90, -90.0), (100, -96.0)] {
        state.update(tick, DT, -102.0, &observation(tick, level), &[]);
    }
    let report = state.report();
    assert_eq!(report.noise_dbm, Some(-96.0));
    assert_eq!(report.measured_tick, Some(100));
    assert_eq!(report.window_start_tick, Some(80));
    let mut region = MeasuredRegion::default();
    region.prepare(CellGrid::covering(1000.0, 1000.0, 500.0), 101, DT);
    region.hear(1, 100, Vec3::new(100.0, 100.0, 250.0), report);
    let cell = region.cells(680, DT, -102.0)[0];
    assert_eq!(cell.reported_tick, 100, "heartbeat provenance stays intact");
    assert_eq!(cell.observation_tick, 80);
    assert!(region.cells(681, DT, -102.0).is_empty());
    assert!(
        region.cells(700, DT, -102.0).is_empty(),
        "no post-window grace period"
    );
}
