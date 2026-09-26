//! Ground vehicles driving the road graph. They do not react to observation (M1). Every route,
//! speed and dwell choice is keyed to (seed, vehicle, leg), so a vehicle's path does not depend
//! on the tick or on anything the drones do.

use serde::{Deserialize, Serialize};
use skein_model::geom::{Vec2, Vec3};
use skein_model::rng::{Stream, draw, unit};
use skein_model::roads::{RoadClass, RoadGraph};
use skein_model::terrain::Terrain;

pub const VEHICLE_ACCEL: f64 = 2.0;
pub const DWELL_PROBABILITY: f64 = 0.1;
pub const DWELL_MIN_S: f64 = 5.0;
pub const DWELL_MAX_S: f64 = 30.0;
pub const SPEED_JITTER: f64 = 0.2;
pub const MIN_SPEED: f64 = 5.0;
pub const MAX_SPEED: f64 = 20.0;
pub const MIN_SPAWN_EDGE_M: f64 = 50.0;
const MAX_EDGE_HOPS_PER_TICK: u32 = 8;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct VehicleState {
    pub edge: u32,
    /// Distance from the edge's `a` end, meters.
    pub s: f64,
    /// Traveling from `a` toward `b`.
    pub forward: bool,
    pub speed: f64,
    pub target_speed: f64,
    pub dwell_s: f64,
    /// Edges entered so far; the counter for route randomness.
    pub legs: u64,
}

fn speed_for(class: RoadClass, bits: u64) -> f64 {
    (class.nominal_speed() * (1.0 - SPEED_JITTER + 2.0 * SPEED_JITTER * unit(bits)))
        .clamp(MIN_SPEED, MAX_SPEED)
}

/// Place vehicle `id` on the road graph: on one of `start_edges`, or on any edge at least
/// `MIN_SPAWN_EDGE_M` long when that list is empty. Scenario validation guarantees a non-empty
/// graph and valid start edges.
pub fn spawn(roads: &RoadGraph, start_edges: &[u32], seed: u64, id: u32) -> VehicleState {
    let pool: Vec<u32> = if start_edges.is_empty() {
        let all: Vec<u32> = (0..roads.edges().len() as u32).collect();
        let long: Vec<u32> = all
            .iter()
            .copied()
            .filter(|&e| roads.edge(e).length() >= MIN_SPAWN_EDGE_M)
            .collect();
        if long.is_empty() { all } else { long }
    } else {
        start_edges.to_vec()
    };
    let key = u64::from(id);
    let pick = |i: u64| draw(seed, Stream::VehicleSpawn, key, 0, i);
    let edge = pool[(pick(0) % pool.len() as u64) as usize];
    let target_speed = speed_for(
        roads.edge(edge).class,
        draw(seed, Stream::VehicleSpeed, key, 0, 0),
    );
    VehicleState {
        edge,
        s: unit(pick(1)) * roads.edge(edge).length(),
        forward: pick(2) & 1 == 0,
        speed: target_speed,
        target_speed,
        dwell_s: 0.0,
        legs: 0,
    }
}

pub fn step(v: &mut VehicleState, roads: &RoadGraph, seed: u64, id: u32, dt: f64) {
    if v.dwell_s > 0.0 {
        v.dwell_s = (v.dwell_s - dt).max(0.0);
        v.speed = 0.0;
        return;
    }
    v.speed += (v.target_speed - v.speed).clamp(-VEHICLE_ACCEL * dt, VEHICLE_ACCEL * dt);
    let key = u64::from(id);
    let mut remaining = v.speed * dt;
    let mut hops = 0;
    while remaining > 0.0 && hops < MAX_EDGE_HOPS_PER_TICK {
        let edge = roads.edge(v.edge);
        let to_end = if v.forward { edge.length() - v.s } else { v.s };
        if remaining < to_end {
            v.s += if v.forward { remaining } else { -remaining };
            return;
        }
        remaining -= to_end;
        hops += 1;
        let node = if v.forward { edge.b } else { edge.a };
        v.legs += 1;
        let options: Vec<u32> = roads
            .incident(node)
            .iter()
            .copied()
            .filter(|&e| e != v.edge)
            .collect();
        let (next, forward) = if options.is_empty() {
            (v.edge, !v.forward)
        } else {
            let choice = draw(seed, Stream::VehicleRoute, key, v.legs, 0) % options.len() as u64;
            let e = options[choice as usize];
            (e, roads.edge(e).a == node)
        };
        v.edge = next;
        v.forward = forward;
        v.s = if forward {
            0.0
        } else {
            roads.edge(next).length()
        };
        v.target_speed = speed_for(
            roads.edge(next).class,
            draw(seed, Stream::VehicleSpeed, key, v.legs, 0),
        );
        if unit(draw(seed, Stream::VehicleDwell, key, v.legs, 0)) < DWELL_PROBABILITY {
            v.dwell_s = DWELL_MIN_S
                + (DWELL_MAX_S - DWELL_MIN_S)
                    * unit(draw(seed, Stream::VehicleDwell, key, v.legs, 1));
            v.speed = 0.0;
            return;
        }
    }
}

/// Ground velocity, m/s: zero while dwelling.
pub fn velocity(v: &VehicleState, roads: &RoadGraph) -> Vec2 {
    let (_, tangent) = roads.edge(v.edge).point_at(v.s);
    let dir = if v.forward { tangent } else { -tangent };
    dir * v.speed
}

/// Ground position and heading (clockwise from north).
pub fn pose(v: &VehicleState, roads: &RoadGraph, terrain: &Terrain) -> (Vec3, f64) {
    let (p, tangent) = roads.edge(v.edge).point_at(v.s);
    let dir = if v.forward { tangent } else { -tangent };
    (p.with_up(terrain.height_at(p)), dir.heading())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::wrap_angle;
    use skein_model::roads::{RoadClass, RoadGraph};

    const DT: f64 = 0.1;

    #[test]
    fn spawn_is_deterministic_and_on_the_graph() {
        let b = test_ridges_bundle();
        for id in 0..20 {
            let v = spawn(&b.roads, &[], 7, id);
            assert_eq!(v, spawn(&b.roads, &[], 7, id));
            assert!((v.edge as usize) < b.roads.edges().len());
            assert!((0.0..=b.roads.edge(v.edge).length()).contains(&v.s));
        }
        assert_ne!(spawn(&b.roads, &[], 7, 0), spawn(&b.roads, &[], 8, 0));
    }

    #[test]
    fn long_runs_stay_on_the_graph_with_bounded_speed() {
        let b = test_ridges_bundle();
        for id in 0..4 {
            let mut v = spawn(&b.roads, &[], 3, id);
            for _ in 0..20_000 {
                let before = v.speed;
                step(&mut v, &b.roads, 3, id, DT);
                let len = b.roads.edge(v.edge).length();
                assert!((0.0..=len).contains(&v.s), "s {} of {}", v.s, len);
                assert!((0.0..=MAX_SPEED).contains(&v.speed));
                assert!(v.speed == 0.0 || (v.speed - before).abs() <= VEHICLE_ACCEL * DT + 1e-9);
                let (p, heading) = pose(&v, &b.roads, &b.terrain);
                assert!(
                    p.e.is_finite() && p.n.is_finite() && p.u.is_finite() && heading.is_finite()
                );
            }
        }
    }

    #[test]
    fn velocity_has_the_speed_and_heading_of_the_pose() {
        let b = test_ridges_bundle();
        let mut v = spawn(&b.roads, &[], 3, 1);
        for _ in 0..3000 {
            step(&mut v, &b.roads, 3, 1, DT);
            let vel = velocity(&v, &b.roads);
            assert!((vel.norm() - v.speed).abs() < 1e-9);
            if v.speed > 0.0 {
                let (_, heading) = pose(&v, &b.roads, &b.terrain);
                assert!(wrap_angle(vel.heading() - heading).abs() < 1e-9);
            }
        }
    }

    #[test]
    fn vehicles_sometimes_dwell() {
        let b = test_ridges_bundle();
        let mut dwell_ticks = 0;
        for id in 0..8 {
            let mut v = spawn(&b.roads, &[], 11, id);
            for _ in 0..20_000 {
                step(&mut v, &b.roads, 11, id, DT);
                if v.dwell_s > 0.0 {
                    dwell_ticks += 1;
                }
            }
        }
        assert!(dwell_ticks > 0);
    }

    #[test]
    fn dead_ends_turn_around() {
        let roads = RoadGraph::from_parts(
            vec![Vec2::new(0.0, 0.0), Vec2::new(200.0, 0.0)],
            vec![(
                0,
                1,
                RoadClass::Primary,
                vec![Vec2::new(0.0, 0.0), Vec2::new(200.0, 0.0)],
            )],
        )
        .unwrap();
        let mut v = spawn(&roads, &[], 1, 0);
        let mut saw_forward = false;
        let mut saw_backward = false;
        for _ in 0..5_000 {
            step(&mut v, &roads, 1, 0, DT);
            assert_eq!(v.edge, 0);
            assert!((0.0..=200.0).contains(&v.s));
            saw_forward |= v.forward;
            saw_backward |= !v.forward;
        }
        assert!(saw_forward && saw_backward);
    }

    #[test]
    fn routes_depend_on_legs_not_ticks() {
        // The same vehicle, once held for 5 s at the start, takes the same route choices: route
        // randomness is keyed to legs, so a delay shifts timing but not the path.
        let b = test_ridges_bundle();
        let mut a = spawn(&b.roads, &[], 5, 2);
        let mut c = a;
        c.dwell_s = 5.0;
        let mut edges_a = vec![a.edge];
        let mut edges_c = vec![c.edge];
        for _ in 0..8_000 {
            step(&mut a, &b.roads, 5, 2, DT);
            if edges_a.last() != Some(&a.edge) {
                edges_a.push(a.edge);
            }
        }
        for _ in 0..8_050 {
            step(&mut c, &b.roads, 5, 2, DT);
            if edges_c.last() != Some(&c.edge) {
                edges_c.push(c.edge);
            }
        }
        let n = edges_a.len().min(edges_c.len());
        assert!(n > 3);
        assert_eq!(edges_a[..n], edges_c[..n]);
    }
}
