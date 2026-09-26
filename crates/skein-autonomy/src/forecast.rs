//! The road-following forecast behind predicted visibility (spec §6.6): snap a track to its
//! nearest road and propagate it along the public road graph at its estimated speed, continuing
//! straight-most through junctions. The Kalman filter itself stays unconstrained; this forecast
//! is used only for planning.

use skein_model::geom::Vec2;
use skein_model::roads::RoadGraph;

/// A track farther than this from every road is forecast at constant velocity, m.
pub const SNAP_M: f64 = 100.0;
/// A track slower than this is forecast to stay where it is, m/s.
pub const STOPPED_MPS: f64 = 0.5;
/// Junctions crossed at most per forecast; the walk stops there.
const MAX_HOPS: u32 = 64;

/// The forecast positions of a track at `pos` moving at `vel`, at each of `times` (seconds ahead,
/// ascending), written into `out`.
pub fn forecast(
    roads: &RoadGraph,
    pos: Vec2,
    vel: Vec2,
    times: impl Iterator<Item = f64>,
    out: &mut Vec<Vec2>,
) {
    out.clear();
    let speed = vel.norm();
    if speed < STOPPED_MPS {
        out.extend(times.map(|_| pos));
        return;
    }
    let Some(snap) = roads.nearest(pos).filter(|p| p.dist <= SNAP_M) else {
        out.extend(times.map(|t| pos + vel * t));
        return;
    };
    let mut edge = snap.edge;
    let mut s = snap.s;
    let mut forward = vel.dot(roads.edge(edge).point_at(s).1) >= 0.0;
    let mut travelled = 0.0;
    let mut stopped = false;
    let mut hops = 0;
    for t in times {
        let mut remaining = speed * t - travelled;
        while !stopped && remaining > 0.0 {
            let e = roads.edge(edge);
            let to_end = if forward { e.length() - s } else { s };
            if remaining <= to_end {
                s += if forward { remaining } else { -remaining };
                travelled += remaining;
                break;
            }
            remaining -= to_end;
            travelled += to_end;
            s = if forward { e.length() } else { 0.0 };
            let node = if forward { e.b } else { e.a };
            let arriving = if forward {
                e.point_at(e.length()).1
            } else {
                -e.point_at(0.0).1
            };
            let next = roads
                .incident(node)
                .iter()
                .copied()
                .filter(|&f| f != edge)
                .map(|f| (f, arriving.dot(roads.leaving(f, node))))
                .fold(None, |best: Option<(u32, f64)>, c| match best {
                    Some(b) if b.1 >= c.1 => Some(b),
                    _ => Some(c),
                });
            hops += 1;
            match next {
                Some((f, _)) if hops <= MAX_HOPS => {
                    edge = f;
                    forward = roads.edge(f).a == node;
                    s = if forward { 0.0 } else { roads.edge(f).length() };
                }
                // A dead end, or too many junctions: the forecast stops here.
                _ => stopped = true,
            }
        }
        out.push(roads.edge(edge).point_at(s).0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::roads::RoadClass;

    /// A T junction at (1000, 0): the road runs east from (0, 0) and continues to (2000, 0) and
    /// also turns north at the junction toward (1000, 800).
    fn tee() -> RoadGraph {
        let (w, j, e, n) = (
            Vec2::new(0.0, 0.0),
            Vec2::new(1000.0, 0.0),
            Vec2::new(2000.0, 0.0),
            Vec2::new(1000.0, 800.0),
        );
        RoadGraph::from_parts(
            vec![w, j, e, n],
            vec![
                (0, 1, RoadClass::Local, vec![w, j]),
                (1, 3, RoadClass::Local, vec![j, n]),
                (2, 1, RoadClass::Local, vec![e, j]),
            ],
        )
        .unwrap()
    }

    fn times() -> impl Iterator<Item = f64> {
        (0..=10).map(|k| f64::from(k) * 2.0)
    }

    fn close(a: Vec2, b: Vec2) -> bool {
        (a - b).norm() < 1e-6
    }

    #[test]
    fn a_track_on_the_road_follows_it_straight_through_the_junction() {
        let mut out = Vec::new();
        // 30 m north of the road, heading east at 15 m/s: snapped onto the road.
        forecast(
            &tee(),
            Vec2::new(800.0, 30.0),
            Vec2::new(15.0, 0.0),
            times(),
            &mut out,
        );
        assert_eq!(out.len(), 11);
        assert!(close(out[0], Vec2::new(800.0, 0.0)));
        assert!(close(out[10], Vec2::new(1100.0, 0.0)), "{:?}", out[10]);
    }

    #[test]
    fn a_track_heading_west_follows_the_road_backwards() {
        let mut out = Vec::new();
        forecast(
            &tee(),
            Vec2::new(1500.0, 0.0),
            Vec2::new(-10.0, 0.0),
            times(),
            &mut out,
        );
        assert!(close(out[10], Vec2::new(1300.0, 0.0)));
    }

    #[test]
    fn the_straightest_branch_wins_at_a_junction() {
        let mut out = Vec::new();
        // Coming down from the north: straight-most at the junction is neither branch exactly;
        // both turn 90°, so the tie goes to the lower edge (0, west).
        forecast(
            &tee(),
            Vec2::new(1000.0, 100.0),
            Vec2::new(0.0, -10.0),
            times(),
            &mut out,
        );
        assert!(close(out[10], Vec2::new(900.0, 0.0)), "{:?}", out[10]);
    }

    #[test]
    fn dead_ends_stop_the_forecast_and_slow_tracks_stay_put() {
        let mut out = Vec::new();
        forecast(
            &tee(),
            Vec2::new(1900.0, 0.0),
            Vec2::new(20.0, 0.0),
            times(),
            &mut out,
        );
        assert!(close(out[10], Vec2::new(2000.0, 0.0)));
        forecast(
            &tee(),
            Vec2::new(500.0, 0.0),
            Vec2::new(0.1, 0.2),
            times(),
            &mut out,
        );
        assert!(out.iter().all(|p| close(*p, Vec2::new(500.0, 0.0))));
    }

    #[test]
    fn far_from_every_road_the_forecast_is_constant_velocity() {
        let mut out = Vec::new();
        forecast(
            &tee(),
            Vec2::new(500.0, 400.0),
            Vec2::new(5.0, 0.0),
            times(),
            &mut out,
        );
        assert!(close(out[10], Vec2::new(600.0, 400.0)));
    }
}
