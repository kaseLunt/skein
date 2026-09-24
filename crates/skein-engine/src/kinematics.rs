//! Drone point-mass kinematics: speed, acceleration, turn-rate and climb limits, terrain
//! following, and a clearance guard that should never fire in normal flight.

use serde::{Deserialize, Serialize};
use skein_model::geom::{Vec2, Vec3, wrap_angle};
use skein_model::params::DroneParams;
use skein_model::terrain::Terrain;
use skein_model::view::MotionCommand;

/// Terrain look-ahead for climbing, seconds.
pub const LOOKAHEAD_S: f64 = 3.0;
/// Time constant of the altitude-hold loop, seconds.
pub const VERTICAL_TIME_CONSTANT_S: f64 = 2.0;
/// The guard lifts a drone that sinks below this fraction of `min_agl`.
pub const GUARD_FRACTION: f64 = 0.5;
/// Slowest horizontal speed, as a fraction of the commanded speed, when climbing hard.
pub const MIN_SPEED_FRACTION: f64 = 0.2;
/// Below this horizontal speed the drone may turn freely (a multirotor can pivot in place).
pub const TURN_MIN_SPEED: f64 = 2.0;
/// Within this distance of the goal the drone brakes to a stop.
pub const STOP_RADIUS_M: f64 = 0.5;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Kinematics {
    pub pos: Vec3,
    pub vel: Vec3,
}

/// Advance one tick. Returns `true` when the clearance guard had to lift the drone.
pub fn step(
    k: &mut Kinematics,
    cmd: Option<&MotionCommand>,
    p: &DroneParams,
    terrain: &Terrain,
    dt: f64,
) -> bool {
    let here = k.pos.horiz();
    let vel_h = k.vel.horiz();

    let mut desired = match cmd {
        Some(c) => arrive_velocity(here, c, p),
        None => Vec2::ZERO,
    };
    // Slow down when the terrain ahead rises faster than the drone can climb.
    let ground_ahead = terrain.height_at(terrain.clamp(here + desired * LOOKAHEAD_S));
    let needed_climb = (ground_ahead + p.min_agl - k.pos.u) / LOOKAHEAD_S;
    if needed_climb > p.max_climb {
        desired = desired * (p.max_climb / needed_climb).max(MIN_SPEED_FRACTION);
    }

    let desired = limit_turn(vel_h, desired, p.max_turn_rate * dt);
    let dv = desired - vel_h;
    let dv_mag = dv.norm();
    let max_dv = p.max_accel * dt;
    let new_h = if dv_mag > max_dv {
        vel_h + dv * (max_dv / dv_mag)
    } else {
        desired
    };

    let agl = cmd
        .map_or(p.search_agl, |c| c.agl)
        .clamp(p.min_agl, p.max_agl);
    let target_u = (terrain.height_at(here) + agl).max(ground_ahead + p.min_agl);
    let vz = ((target_u - k.pos.u) / VERTICAL_TIME_CONSTANT_S).clamp(-p.max_descent, p.max_climb);

    let mut vel = new_h.with_up(vz);
    let mut pos = k.pos + vel * dt;
    let inside = terrain.clamp(pos.horiz());
    if inside != pos.horiz() {
        pos = inside.with_up(pos.u);
        vel = Vec3::new(0.0, 0.0, vel.u);
    }
    let floor = terrain.height_at(pos.horiz()) + GUARD_FRACTION * p.min_agl;
    let guarded = pos.u < floor;
    if guarded {
        pos.u = floor;
        // An explicit comparison: `f64::max` may return either zero when given ±0, and native
        // and WASM builds need not agree on which.
        if vel.u < 0.0 {
            vel.u = 0.0;
        }
    }
    *k = Kinematics { pos, vel };
    guarded
}

fn arrive_velocity(here: Vec2, cmd: &MotionCommand, p: &DroneParams) -> Vec2 {
    let to_goal = cmd.goal - here;
    let dist = to_goal.norm();
    if dist < STOP_RADIUS_M {
        return Vec2::ZERO;
    }
    let braking = (2.0 * p.max_accel * dist).sqrt();
    let speed = cmd.speed.min(p.max_speed).min(braking);
    to_goal * (speed / dist)
}

/// Rotate `desired` so its heading differs from `current` by at most `max_angle`.
fn limit_turn(current: Vec2, desired: Vec2, max_angle: f64) -> Vec2 {
    let speed = desired.norm();
    if current.norm() < TURN_MIN_SPEED || speed < 1e-9 {
        return desired;
    }
    let from = current.heading();
    let delta = wrap_angle(desired.heading() - from);
    if delta.abs() <= max_angle {
        return desired;
    }
    Vec2::from_heading(from + max_angle.copysign(delta)) * speed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::{Vec2, Vec3, wrap_angle};
    use skein_model::params::DroneParams;
    use skein_model::terrain::Terrain;
    use skein_model::view::MotionCommand;

    const DT: f64 = 0.1;

    fn cmd(e: f64, n: f64) -> MotionCommand {
        MotionCommand {
            goal: Vec2::new(e, n),
            agl: 250.0,
            speed: 18.0,
        }
    }

    fn flat() -> Terrain {
        Terrain::from_heights("flat", 201, 201, 10.0, vec![0.0; 201 * 201]).unwrap()
    }

    #[test]
    fn respects_acceleration_turn_and_climb_limits() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics {
            pos: Vec3::new(1000.0, 200.0, 250.0),
            vel: Vec3::new(0.0, 18.0, 0.0),
        };
        // Reverse direction and climb: every limit is exercised.
        let c = MotionCommand {
            goal: Vec2::new(1000.0, 100.0),
            agl: 400.0,
            speed: 18.0,
        };
        for _ in 0..300 {
            let before = k;
            step(&mut k, Some(&c), &p, &t, DT);
            let dv = (k.vel.horiz() - before.vel.horiz()).norm();
            assert!(dv <= p.max_accel * DT + 1e-9, "dv {dv}");
            if before.vel.horiz().norm() >= TURN_MIN_SPEED && k.vel.horiz().norm() >= TURN_MIN_SPEED
            {
                let turn = wrap_angle(k.vel.horiz().heading() - before.vel.horiz().heading()).abs();
                assert!(turn <= p.max_turn_rate * DT + 1e-9, "turn {turn}");
            }
            assert!((-p.max_descent - 1e-9..=p.max_climb + 1e-9).contains(&k.vel.u));
            assert!(k.vel.horiz().norm() <= p.max_speed + 1e-9);
        }
    }

    #[test]
    fn arrives_and_stops_near_the_goal() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics {
            pos: Vec3::new(100.0, 100.0, 250.0),
            vel: Vec3::ZERO,
        };
        for _ in 0..900 {
            step(&mut k, Some(&cmd(900.0, 700.0)), &p, &t, DT);
        }
        assert!((k.pos.horiz() - Vec2::new(900.0, 700.0)).norm() < 2.0);
        assert!(k.vel.horiz().norm() < 0.5);
        assert!((k.pos.u - 250.0).abs() < 1.0);
    }

    #[test]
    fn follows_the_test_ridges_without_the_guard() {
        let b = test_ridges_bundle();
        let p = &b.scenario.drone;
        let goals = [
            (300.0, 300.0),
            (2200.0, 2200.0),
            (300.0, 2200.0),
            (2200.0, 300.0),
        ];
        let start = Vec2::new(1270.0, 1270.0);
        let mut k = Kinematics {
            pos: start.with_up(b.terrain.height_at(start) + p.search_agl),
            vel: Vec3::ZERO,
        };
        for (i, &(e, n)) in goals.iter().cycle().take(12).enumerate() {
            for _ in 0..1500 {
                assert!(
                    !step(&mut k, Some(&cmd(e, n)), p, &b.terrain, DT),
                    "guard fired on leg {i}"
                );
                let agl = k.pos.u - b.terrain.height_at(k.pos.horiz());
                assert!(agl >= p.min_agl, "agl {agl}");
            }
        }
    }

    #[test]
    fn slows_to_climb_a_steep_slope_without_the_guard() {
        // Flat valley, then a slope of 0.8 rising 300 m.
        let (cols, cell) = (201u32, 10.0);
        let mut h = Vec::new();
        for _ in 0..cols {
            for c in 0..cols {
                let e = f64::from(c) * cell;
                h.push(((e - 800.0) * 0.8).clamp(0.0, 300.0));
            }
        }
        let t = Terrain::from_heights("slope", cols, cols, cell, h).unwrap();
        let p = DroneParams::default();
        let mut k = Kinematics {
            pos: Vec3::new(200.0, 1000.0, 100.0),
            vel: Vec3::new(18.0, 0.0, 0.0),
        };
        let c = MotionCommand {
            goal: Vec2::new(1900.0, 1000.0),
            agl: 100.0,
            speed: 18.0,
        };
        let mut slowest: f64 = 18.0;
        for _ in 0..2000 {
            assert!(!step(&mut k, Some(&c), &p, &t, DT));
            slowest = slowest.min(k.vel.horiz().norm());
        }
        assert!(
            slowest < 10.0,
            "should slow down to climb, slowest {slowest}"
        );
        assert!(
            k.pos.e > 1500.0,
            "should still make progress, at {}",
            k.pos.e
        );
    }

    #[test]
    fn stays_inside_the_tile() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics {
            pos: Vec3::new(1990.0, 1000.0, 250.0),
            vel: Vec3::new(18.0, 0.0, 0.0),
        };
        for _ in 0..100 {
            step(&mut k, Some(&cmd(5000.0, 1000.0)), &p, &t, DT);
            assert!(t.contains(k.pos.horiz()));
        }
    }

    #[test]
    fn hovers_without_a_command() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics {
            pos: Vec3::new(500.0, 500.0, 250.0),
            vel: Vec3::new(10.0, 0.0, 0.0),
        };
        for _ in 0..100 {
            step(&mut k, None, &p, &t, DT);
        }
        assert!(k.vel.horiz().norm() < 1e-9);
    }
}
