//! Per-drone tracking: association, confirmation over sensing opportunities, coasting, reports.

mod common;

use common::{det, drone_view, id, world};
use skein_autonomy::{DroneAutonomy, PatrolBrain, Perception, Role, TrackStatus};
use skein_model::geom::Vec2;
use skein_model::msg::{Payload, TrackReport};
use skein_model::view::Intents;

const HERE: Vec2 = Vec2::new(1500.0, 1500.0);
/// Out of sensor range of the vehicle below.
const AWAY: Vec2 = Vec2::new(100.0, 100.0);

/// A vehicle driving east at 10 m/s, 100 m from the drone at `HERE`.
fn vehicle(tick: u64) -> Vec2 {
    Vec2::new(1600.0 + tick as f64, 1500.0)
}

#[test]
fn two_detections_in_three_opportunities_confirm_a_track() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    p.step_drone(&drone_view(&w, 1, 3, HERE, &[], &[det(1, vehicle(1))]));
    assert_eq!(p.tracks().len(), 1);
    assert_eq!(
        (p.tracks()[0].id, p.tracks()[0].status),
        (id(3, 0), TrackStatus::Tentative)
    );
    // Missed while in view, then seen again: two hits in three opportunities.
    p.step_drone(&drone_view(&w, 2, 3, HERE, &[], &[]));
    assert_eq!(p.tracks()[0].status, TrackStatus::Tentative);
    p.step_drone(&drone_view(&w, 3, 3, HERE, &[], &[det(3, vehicle(3))]));
    let t = &p.tracks()[0];
    assert_eq!(
        (t.status, t.own_tick, t.meas_tick),
        (TrackStatus::Confirmed, Some(3), 3)
    );
    assert!((t.est.pos() - vehicle(3)).norm() < 1.0);
}

#[test]
fn a_tentative_track_missed_twice_while_in_view_is_deleted() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    p.step_drone(&drone_view(&w, 1, 3, HERE, &[], &[det(1, vehicle(1))]));
    p.step_drone(&drone_view(&w, 2, 3, HERE, &[], &[]));
    assert_eq!(p.tracks().len(), 1);
    p.step_drone(&drone_view(&w, 3, 3, HERE, &[], &[]));
    assert!(p.tracks().is_empty());
}

#[test]
fn a_miss_while_the_track_is_out_of_view_is_not_an_opportunity() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    p.step_drone(&drone_view(&w, 1, 3, HERE, &[], &[det(1, vehicle(1))]));
    // The drone flies out of range: nine ticks without detections do not count against it.
    for k in 2..=10 {
        p.step_drone(&drone_view(&w, k, 3, AWAY, &[], &[]));
    }
    assert_eq!(p.tracks()[0].status, TrackStatus::Tentative);
    p.step_drone(&drone_view(&w, 11, 3, HERE, &[], &[det(11, vehicle(11))]));
    assert_eq!(p.tracks()[0].status, TrackStatus::Confirmed);
}

#[test]
fn a_confirmed_track_coasts_then_drops_after_fifteen_seconds() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    for k in 1..=2 {
        p.step_drone(&drone_view(&w, k, 3, HERE, &[], &[det(k, vehicle(k))]));
    }
    assert_eq!(p.tracks()[0].status, TrackStatus::Confirmed);
    for k in 3..=152 {
        p.step_drone(&drone_view(&w, k, 3, HERE, &[], &[]));
    }
    assert_eq!(p.tracks().len(), 1, "150 ticks without a measurement");
    p.step_drone(&drone_view(&w, 153, 3, HERE, &[], &[]));
    assert!(p.tracks().is_empty());
}

/// Run drone 3 for `ticks` ticks, detecting the vehicle while `sees(tick)`, and collect its reports.
fn reports_of(
    ticks: u64,
    sees: fn(u64) -> bool,
    wanted: fn(u64) -> bool,
) -> Vec<(u64, TrackReport)> {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    let mut sent = Vec::new();
    for k in 1..=ticks {
        let d = if sees(k) {
            vec![det(k, vehicle(k))]
        } else {
            vec![]
        };
        let v = drone_view(&w, k, 3, HERE, &[], &d);
        p.step_drone(&v);
        let mut out = Vec::new();
        p.reports(&v, |_| wanted(k), &mut out);
        for o in out {
            if let Payload::TrackReport(r) = o.payload {
                sent.push((k, r));
            }
        }
    }
    sent
}

#[test]
fn reports_follow_the_two_hertz_phase_and_carry_only_observed_confirmed_tracks() {
    // Drone 3 reports when (tick + 3) is a multiple of 5: ticks 2, 7, 12, …
    let sent = reports_of(17, |k| k <= 7, |_| true);
    assert_eq!(sent.iter().map(|(k, _)| *k).collect::<Vec<_>>(), vec![2, 7]);
    let r = &sent[1].1;
    assert_eq!((r.id, r.source, r.meas_tick), (id(3, 0), 3, 7));
    assert!((r.state[0] - vehicle(7).e).abs() < 1.0);
    // The brain decides which tracks go out: a custody brain (M1b) reports only what it holds.
    assert!(
        reports_of(17, |k| k <= 7, |k| k != 7)
            .iter()
            .all(|(k, _)| *k == 2)
    );
}

#[test]
fn an_established_track_keeps_a_detection_that_a_new_tracks_wide_gate_also_covers() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    for k in 1..=50 {
        p.step_drone(&drone_view(&w, k, 3, HERE, &[], &[det(k, vehicle(k))]));
    }
    // A 40 m outlier falls outside the established track's gate and starts a tentative track.
    let outlier = [det(51, vehicle(51) - Vec2::new(40.0, 0.0))];
    p.step_drone(&drone_view(&w, 51, 3, HERE, &[], &outlier));
    assert_eq!(p.tracks().len(), 2);
    // The next detection lies inside both gates, and closer (in Mahalanobis terms) to the new
    // track's wide one. Confirmed tracks choose first, so the established track takes it.
    let next = [det(52, vehicle(52) - Vec2::new(20.0, 0.0))];
    p.step_drone(&drone_view(&w, 52, 3, HERE, &[], &next));
    assert_eq!(p.track(id(3, 0)).unwrap().own_tick, Some(52));
    assert_eq!(p.track(id(3, 1)).unwrap().own_tick, Some(51));
}

#[test]
fn two_vehicles_side_by_side_keep_their_own_tracks() {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    let other = |k: u64| vehicle(k) + Vec2::new(0.0, 60.0);
    for k in 1..=100 {
        let mut d = vec![det(k, vehicle(k)), det(k, other(k))];
        skein_model::sensor::sort_detections(&mut d);
        p.step_drone(&drone_view(&w, k, 3, HERE, &[], &d));
    }
    let t = p.tracks();
    assert_eq!(t.len(), 2);
    assert_eq!((t[0].id, t[1].id), (id(3, 0), id(3, 1)));
    assert!((t[0].est.pos() - vehicle(100)).norm() < 1.0);
    assert!((t[1].est.pos() - other(100)).norm() < 1.0);
    assert!(
        t.iter()
            .all(|t| (t.est.vel() - Vec2::new(10.0, 0.0)).norm() < 0.5)
    );
}

/// Vehicle A (`vehicle`) is tracked alone for 5 s. From tick 51 vehicle B drives beside it,
/// `offset(tick)` metres to the north, so at A's velocity while the offset is constant.
/// Detections are noiseless (declared σ = 5 m). Returns the most tracks the drone held after any
/// tick and its tracks after tick 400.
fn beside_a_tracked_vehicle(offset: impl Fn(u64) -> f64) -> (usize, usize) {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    let mut most = 0;
    for k in 1..=400 {
        let mut d = vec![det(k, vehicle(k))];
        if k > 50 {
            d.push(det(k, vehicle(k) + Vec2::new(0.0, offset(k))));
        }
        skein_model::sensor::sort_detections(&mut d);
        p.step_drone(&drone_view(&w, k, 3, HERE, &[], &d));
        most = most.max(p.tracks().len());
    }
    (most, p.tracks().len())
}

// Final review Important 2: the limit on vehicles close together is new-track suppression. A
// track born from B's first detection has a 25 m² position covariance and a zero velocity with a
// 15 m/s standard deviation, so within about 16 m of A's track the full-state merge gate folds it
// into A's track the tick it is born, and B never gets a track of its own. Two tracks that
// already exist are not merged at that spacing. Printed for the release note
// (`cargo test -p skein-autonomy --test tracking -- --nocapture`).
#[test]
fn a_vehicle_first_seen_close_beside_a_tracked_one_is_absorbed_into_its_track() {
    for metres in [8.0, 12.0, 16.0, 17.0, 20.0] {
        let (_, end) = beside_a_tracked_vehicle(|_| metres);
        println!(
            "vehicle B first seen {metres} m beside tracked vehicle A: {end} track(s) at the end"
        );
    }
    assert_eq!(beside_a_tracked_vehicle(|_| 12.0), (1, 1));
    assert_eq!(beside_a_tracked_vehicle(|_| 20.0), (2, 2));
    // B first seen 20 m away, then closing at 0.5 m/s to 12 m (ticks 101–260) and holding there.
    let closing = |k: u64| 20.0 - 0.05 * (k.clamp(100, 260) - 100) as f64;
    let (_, end) = beside_a_tracked_vehicle(closing);
    println!(
        "vehicle B first seen 20 m beside A, then held 12 m beside it: {end} track(s) at the end"
    );
    assert_eq!(end, 2);
}

#[test]
fn the_patrol_brain_tracks_what_it_sees_and_reports_it() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let mut out = Intents::default();
    for k in 1..=2 {
        out.clear();
        brain.decide(
            &drone_view(&w, k, 3, HERE, &[], &[det(k, vehicle(k))]),
            &mut out,
        );
    }
    assert_eq!(brain.perception().tracks().len(), 1);
    assert!(
        out.outbox
            .iter()
            .any(|o| matches!(&o.payload, Payload::TrackReport(r) if r.id == id(3, 0)))
    );
}
