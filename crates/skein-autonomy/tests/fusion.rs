//! Track-to-track fusion at drones and the ground station (spec §6.3).

mod common;

use common::{det, drone_view, id, report, station_view, world};
use skein_autonomy::{Perception, Role, StationBrain, TrackStatus};
use skein_model::geom::Vec2;
use skein_model::msg::{Message, Payload, TrackReport};
use skein_model::view::StationIntents;

const P: Vec2 = Vec2::new(1000.0, 1000.0);
const EAST: Vec2 = Vec2::new(10.0, 0.0);

#[test]
fn the_station_adopts_a_reported_track_and_predicts_it_to_its_tick() {
    let w = world();
    let mut s = Perception::default();
    let inbox = [report(4, 10, id(4, 0), P, EAST)];
    s.step_station(&station_view(&w, 11, &inbox));
    let t = &s.tracks()[0];
    assert_eq!(
        (t.id, t.status, t.meas_tick, t.own_tick),
        (id(4, 0), TrackStatus::Confirmed, 10, None)
    );
    assert!(
        (t.est.x[0] - 1001.0).abs() < 1e-9,
        "predicted one tick at 10 m/s"
    );
}

#[test]
fn reports_about_one_vehicle_converge_on_the_lower_identity() {
    let w = world();
    let mut s = Perception::default();
    let inbox = [
        report(7, 10, id(7, 0), P, EAST),
        report(4, 10, id(4, 2), P + Vec2::new(2.0, 0.0), EAST),
    ];
    s.step_station(&station_view(&w, 11, &inbox));
    assert_eq!(s.tracks().len(), 1);
    assert_eq!(s.tracks()[0].id, id(4, 2));
}

#[test]
fn a_reporter_is_followed_by_identity_through_a_turn() {
    let w = world();
    let mut s = Perception::default();
    s.step_station(&station_view(&w, 11, &[report(4, 10, id(4, 0), P, EAST)]));
    // Half a second later (a custodian's report period) the vehicle has turned north: about 7.07 m
    // from where constant velocity puts it (P + (0, 5) against P + (5, 0)), inside the identity
    // gate, so the same identity fuses.
    let turned = [report(
        4,
        15,
        id(4, 0),
        P + Vec2::new(0.0, 5.0),
        Vec2::new(0.0, 10.0),
    )];
    s.step_station(&station_view(&w, 16, &turned));
    assert_eq!(s.tracks().len(), 1);
    let t = &s.tracks()[0];
    assert_eq!((t.id, t.meas_tick), (id(4, 0), 15));
}

// Carried forward from M1a: one identity can name different vehicles at different nodes. A
// report whose identity the station holds, but hundreds of metres from that track, must not blend
// the two vehicles: it starts a track of its own under a fresh station identity, and the original
// track is left exactly as it was.
#[test]
fn one_identity_naming_two_vehicles_never_blends_them() {
    let w = world();
    let mut s = Perception::default();
    s.step_station(&station_view(&w, 11, &[report(3, 10, id(3, 0), P, EAST)]));
    let mut alone = s.clone();
    let far = P + Vec2::new(500.0, 0.0);
    s.step_station(&station_view(
        &w,
        12,
        &[report(5, 11, id(3, 0), far, -EAST)],
    ));
    alone.step_station(&station_view(&w, 12, &[]));
    assert_eq!(s.tracks().len(), 2);
    assert_eq!(s.track(id(3, 0)), alone.track(id(3, 0)));
    let other = s.tracks().iter().find(|t| t.id != id(3, 0)).unwrap();
    assert_eq!(other.id.origin, 0, "a fresh ground-station identity");
    assert!((other.est.pos() - (far - EAST * 0.1)).norm() < 1e-6);
}

#[test]
fn station_tracks_drop_after_thirty_seconds_without_a_measurement() {
    let w = world();
    let mut s = Perception::default();
    s.step_station(&station_view(&w, 11, &[report(4, 10, id(4, 0), P, EAST)]));
    for k in 12..=310 {
        s.step_station(&station_view(&w, k, &[]));
    }
    assert_eq!(s.tracks().len(), 1, "300 ticks since the measurement");
    s.step_station(&station_view(&w, 311, &[]));
    assert!(s.tracks().is_empty());
}

#[test]
fn duplicates_from_one_source_merge_into_the_lower_identity() {
    let w = world();
    let mut s = Perception::default();
    let inbox = [
        report(4, 10, id(4, 0), P, EAST),
        report(4, 10, id(4, 1), P + Vec2::new(1.0, 0.0), EAST),
    ];
    s.step_station(&station_view(&w, 11, &inbox));
    assert_eq!(s.tracks().len(), 1);
    assert_eq!(s.tracks()[0].id, id(4, 0));
}

// Controller ruling R8c: the plan's ingest_reports dedups by (source, identity) before any
// report is processed, but the plan names no test that exercises it. A report delivered twice in
// one inbox (e.g. relayed) must fuse exactly once: without the dedup, the second copy would start
// a second track under the same identity that merge_duplicates then folds back with Covariance
// Intersection, which is not exactly the same arithmetic as fusing once.
#[test]
fn a_report_delivered_twice_in_one_tick_fuses_only_once() {
    let w = world();
    let mut once = Perception::default();
    once.step_station(&station_view(&w, 11, &[report(4, 10, id(4, 0), P, EAST)]));

    let mut twice = Perception::default();
    let inbox = [
        report(4, 10, id(4, 0), P, EAST),
        report(4, 10, id(4, 0), P, EAST),
    ];
    twice.step_station(&station_view(&w, 11, &inbox));

    assert_eq!(twice.tracks().len(), 1);
    assert_eq!(twice.tracks()[0].est, once.tracks()[0].est);
}

// The bit-exact test above catches a missing dedup only through CI rounding noise. This asserts
// the identity invariant the dedup actually exists for: two copies of one source's report on the
// same identity must never leave two tracks holding that identity, however far apart their
// positions are (well beyond merge_gate, so a spatial merge cannot be what collapses them).
#[test]
fn copies_of_one_source_identity_never_yield_two_tracks_with_that_identity() {
    let w = world();
    let mut s = Perception::default();
    let inbox = [
        report(4, 10, id(4, 0), P, EAST),
        report(4, 10, id(4, 0), P + Vec2::new(300.0, 0.0), EAST), // beyond merge_gate
    ];
    s.step_station(&station_view(&w, 11, &inbox));
    assert_eq!(s.tracks().len(), 1);
}

/// `msg` with its track report edited.
fn corrupt(mut msg: Message, edit: fn(&mut TrackReport)) -> Message {
    if let Payload::TrackReport(r) = &mut msg.payload {
        edit(r);
    }
    msg
}

const NAN_STATE: fn(&mut TrackReport) = |r| r.state[2] = f64::NAN;
const NOT_POSITIVE_DEFINITE: fn(&mut TrackReport) = |r| r.cov[1][1] = -16.0;
/// Non-finite only above the diagonal, which a Cholesky factorization never reads.
const NAN_COVARIANCE: fn(&mut TrackReport) = |r| r.cov[0][3] = f64::NAN;

// Controller ruling R17 (final review): report fusion fails closed. A report whose state is not
// finite or whose covariance is not finite and positive definite is dropped at ingest: it starts
// no track and leaves an existing track exactly as it was, its measurement tick included.
#[test]
fn a_report_with_a_non_finite_state_or_a_non_positive_definite_covariance_is_ignored() {
    let w = world();
    let mut s = Perception::default();
    let inbox = [
        corrupt(report(4, 10, id(4, 0), P, EAST), NAN_STATE),
        corrupt(
            report(5, 10, id(5, 0), P + Vec2::new(500.0, 0.0), EAST),
            NOT_POSITIVE_DEFINITE,
        ),
        corrupt(
            report(6, 10, id(6, 0), P + Vec2::new(0.0, 500.0), EAST),
            NAN_COVARIANCE,
        ),
    ];
    s.step_station(&station_view(&w, 11, &inbox));
    assert!(s.tracks().is_empty(), "{:?}", s.tracks());

    let mut clean = Perception::default();
    clean.step_station(&station_view(&w, 11, &[report(4, 10, id(4, 0), P, EAST)]));
    let mut hit = clean.clone();
    clean.step_station(&station_view(&w, 21, &[]));
    // Bad reports ten ticks later: the same identity from its source, and two new identities
    // exactly where the track is predicted to be.
    let here = P + Vec2::new(10.0, 0.0);
    let inbox = [
        corrupt(report(4, 20, id(4, 0), here, EAST), NAN_STATE),
        corrupt(report(5, 20, id(5, 0), here, EAST), NOT_POSITIVE_DEFINITE),
        corrupt(report(6, 20, id(6, 0), here, EAST), NAN_COVARIANCE),
    ];
    hit.step_station(&station_view(&w, 21, &inbox));
    assert_eq!(hit.tracks(), clean.tracks());
    assert_eq!(hit.tracks()[0].meas_tick, 10);
}

#[test]
fn a_drone_fuses_a_report_into_its_own_track_and_reports_the_shared_identity() {
    let w = world();
    let here = Vec2::new(1500.0, 1500.0);
    let at = |k: u64| Vec2::new(1600.0 + k as f64, 1500.0);
    let mut p = Perception::new(Role::Drone);
    for k in 1..=2 {
        p.step_drone(&drone_view(&w, k, 5, here, &[], &[det(k, at(k))]));
    }
    assert_eq!(p.tracks()[0].id, id(5, 0));
    let inbox = [report(3, 2, id(3, 4), at(2), EAST)];
    p.step_drone(&drone_view(&w, 3, 5, here, &inbox, &[det(3, at(3))]));
    assert_eq!(p.tracks().len(), 1);
    let t = &p.tracks()[0];
    assert_eq!((t.id, t.own_tick), (id(3, 4), Some(3)));
    // Drone 5 reports on ticks where (tick + 5) is a multiple of 5.
    let seen = [det(5, at(5))];
    let v = drone_view(&w, 5, 5, here, &[], &seen);
    p.step_drone(&v);
    let mut out = Vec::new();
    p.reports(&v, |_| true, &mut out);
    assert!(
        matches!(&out[0].payload, Payload::TrackReport(r) if r.id == id(3, 4) && r.source == 5)
    );
}

#[test]
fn the_station_brain_builds_the_operator_picture() {
    let w = world();
    let mut station = StationBrain::default();
    let mut out = StationIntents::default();
    station.decide(
        &station_view(&w, 11, &[report(4, 10, id(4, 0), P, EAST)]),
        &mut out,
    );
    assert_eq!(station.picture().len(), 1);
    assert_eq!(station.picture()[0].id, id(4, 0));
}

/// Drone 5 tracking a vehicle moving east from (1600, 1500) at 10 m/s for ticks `1..=last`.
fn tracked_by_drone_5(last: u64) -> (common::World, Perception) {
    let w = world();
    let here = Vec2::new(1500.0, 1500.0);
    let mut p = Perception::new(Role::Drone);
    for k in 1..=last {
        let at = Vec2::new(1600.0 + k as f64, 1500.0);
        p.step_drone(&drone_view(&w, k, 5, here, &[], &[det(k, at)]));
    }
    (w, p)
}

#[test]
fn a_private_identity_yields_to_a_reported_one_and_the_rename_is_logged() {
    let (w, mut p) = tracked_by_drone_5(2);
    assert_eq!((p.tracks()[0].id, p.tracks()[0].public), (id(5, 0), false));
    // A higher identity from drone 9: the private (5, 0) yields rather than competing.
    let at = Vec2::new(1603.0, 1500.0);
    let inbox = [report(9, 2, id(9, 2), Vec2::new(1602.0, 1500.0), EAST)];
    p.step_drone(&drone_view(
        &w,
        3,
        5,
        Vec2::new(1500.0, 1500.0),
        &inbox,
        &[det(3, at)],
    ));
    let t = &p.tracks()[0];
    assert_eq!((p.tracks().len(), t.id, t.public), (1, id(9, 2), true));
    assert_eq!(p.renames(), &[(id(5, 0), id(9, 2))]);
    assert_eq!(p.fused(), &[(9, id(9, 2))]);
}

#[test]
fn between_public_identities_the_lower_wins() {
    let (w, mut p) = tracked_by_drone_5(5);
    // Reporting makes (5, 0) public.
    let v = drone_view(&w, 5, 5, Vec2::new(1500.0, 1500.0), &[], &[]);
    let mut out = Vec::new();
    p.reports(&v, |_| true, &mut out);
    assert!(p.tracks()[0].public && !out.is_empty());
    let here = Vec2::new(1500.0, 1500.0);
    let higher = [report(9, 5, id(9, 2), Vec2::new(1605.0, 1500.0), EAST)];
    p.step_drone(&drone_view(&w, 6, 5, here, &higher, &[]));
    assert_eq!(p.tracks()[0].id, id(5, 0));
    let lower = [report(2, 6, id(2, 8), Vec2::new(1606.0, 1500.0), EAST)];
    p.step_drone(&drone_view(&w, 7, 5, here, &lower, &[]));
    assert_eq!(p.tracks()[0].id, id(2, 8));
    assert_eq!(p.renames(), &[(id(5, 0), id(2, 8))]);
}

// Controller ruling (Task 2 review, finding 2): a report-born track under a fresh local identity
// must be private, or it can never yield — between two public identities the lower wins, and a
// fresh station identity (origin 0) is the lowest one there is, so a public fresh identity would
// keep it forever, even after the collision that forced the fresh identity is long gone.
#[test]
fn a_report_born_track_under_a_fresh_identity_is_private_and_still_yields() {
    let w = world();
    let mut s = Perception::default();
    s.step_station(&station_view(&w, 11, &[report(3, 10, id(3, 0), P, EAST)]));
    // Drone 5's report collides with the local (3, 0) track by identity but is a different
    // vehicle 500 m away, so it is born under a fresh station identity instead.
    let far = P + Vec2::new(500.0, 0.0);
    s.step_station(&station_view(
        &w,
        12,
        &[report(5, 11, id(3, 0), far, -EAST)],
    ));
    let fresh = s.tracks().iter().find(|t| t.id != id(3, 0)).unwrap().id;
    assert_eq!(fresh.origin, 0, "a fresh ground-station identity");
    assert!(
        !s.track(fresh).unwrap().public,
        "nobody else can know an identity this node just minted"
    );
    // The same object, now reported under a higher, previously unheld identity. A public fresh
    // identity would win a lower-wins contest against it forever; a private one must yield.
    s.step_station(&station_view(
        &w,
        13,
        &[report(5, 12, id(5, 7), far, -EAST)],
    ));
    assert_eq!(s.tracks().len(), 2);
    assert!(s.track(fresh).is_none(), "the fresh identity is retired");
    assert!(s.track(id(5, 7)).unwrap().public);
    assert_eq!(s.renames(), &[(fresh, id(5, 7))]);
    assert_eq!(s.fused(), &[(5, id(5, 7))]);
}
