//! Crossing vehicles: global nearest neighbour can swap identities where tracks meet (spec §6.10
//! names JPDA or multiple-hypothesis tracking as the upgrade). These tests count swaps and print
//! them for the release note (`cargo test -p skein-autonomy --test crossing -- --nocapture`);
//! they gate only on the tracker keeping one confirmed track per vehicle while the vehicles are
//! more than 100 m apart (ticks 100 and 300).

mod common;

use common::{DT, drone_view, world};
use skein_autonomy::{Perception, Role, Track};
use skein_model::geom::Vec2;
use skein_model::msg::TrackId;
use skein_model::rng::{Stream, draw, normal, unit};
use skein_model::sensor::{Detection, sort_detections};

const CENTER: Vec2 = Vec2::new(1500.0, 1500.0);
const SIGMA: f64 = 6.0;

/// The track nearest `p`, if any lies within 30 m.
fn nearest(tracks: &[Track], p: Vec2) -> Option<TrackId> {
    tracks
        .iter()
        .map(|t| (t.id, (t.est.pos() - p).norm()))
        .filter(|(_, d)| *d < 30.0)
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(id, _)| id)
}

/// Confirmed tracks within 30 m of `p`.
fn confirmed_near(tracks: &[Track], p: Vec2) -> usize {
    tracks
        .iter()
        .filter(|t| t.is_confirmed() && (t.est.pos() - p).norm() < 30.0)
        .count()
}

/// Two vehicles pass the drone's position at the same moment (tick 150). Returns how many of
/// the two vehicles are held by a different track identity after the crossing than before.
/// At ticks 100 and 300, when the vehicles are more than 100 m apart in both tests, the drone
/// must hold exactly two confirmed tracks, one within 30 m of each vehicle.
fn swaps(seed: u64, a: fn(f64) -> Vec2, b: fn(f64) -> Vec2) -> usize {
    let w = world();
    let mut p = Perception::new(Role::Drone);
    let mut before = [None, None];
    for k in 1..=300u64 {
        let t = k as f64 * DT - 15.0;
        let mut dets = Vec::new();
        for (v, pos) in [a(t), b(t)].into_iter().enumerate() {
            let key = seed * 16 + v as u64;
            if unit(draw(key, Stream::Autonomy, 0, k, 0)) < 0.9 {
                let noise = |i| {
                    SIGMA
                        * normal(
                            draw(key, Stream::Autonomy, 1, k, i),
                            draw(key, Stream::Autonomy, 1, k, i + 1),
                        )
                };
                dets.push(Detection {
                    tick: k,
                    pos: pos + Vec2::new(noise(0), noise(2)),
                    cov: [[SIGMA * SIGMA, 0.0], [0.0, SIGMA * SIGMA]],
                });
            }
        }
        sort_detections(&mut dets);
        p.step_drone(&drone_view(&w, k, 1, CENTER, &[], &dets));
        if k == 100 || k == 300 {
            assert!((a(t) - b(t)).norm() > 100.0);
            let confirmed = p.tracks().iter().filter(|t| t.is_confirmed()).count();
            let near = [
                confirmed_near(p.tracks(), a(t)),
                confirmed_near(p.tracks(), b(t)),
            ];
            assert_eq!(
                (near, confirmed),
                ([1, 1], 2),
                "seed {seed}, tick {k}: one confirmed track per vehicle"
            );
        }
        if k == 100 {
            before = [nearest(p.tracks(), a(t)), nearest(p.tracks(), b(t))];
        }
    }
    let t = 300.0 * DT - 15.0;
    let after = [nearest(p.tracks(), a(t)), nearest(p.tracks(), b(t))];
    assert!(
        before.iter().chain(&after).all(Option::is_some),
        "a vehicle lost its track"
    );
    (0..2).filter(|&v| before[v] != after[v]).count()
}

#[test]
fn right_angle_crossing() {
    let east = |t: f64| CENTER + Vec2::new(15.0 * t, 0.0);
    let north = |t: f64| CENTER + Vec2::new(0.0, 15.0 * t);
    let total: usize = (0..20).map(|s| swaps(s, east, north)).sum();
    println!("right-angle crossing: {total} identity changes over 20 seeds × 2 vehicles");
}

#[test]
fn head_on_pass_on_one_road() {
    let east = |t: f64| CENTER + Vec2::new(15.0 * t, 0.0);
    let west = |t: f64| CENTER + Vec2::new(-15.0 * t, 4.0);
    let total: usize = (0..20).map(|s| swaps(s, east, west)).sum();
    println!("head-on pass: {total} identity changes over 20 seeds × 2 vehicles");
}
