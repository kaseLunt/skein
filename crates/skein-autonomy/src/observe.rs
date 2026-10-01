//! Observation points and predicted visibility (spec §6.5 positioning, §6.6). Everything here uses
//! only the public map and the drone's own track estimate: the same sensor geometry the engine
//! senses with (`skein_model::sensor::observable`), applied to forecast positions. Planning
//! raises the sensor's minimum depression angle by `custody.planning_margin_deg`, so a point
//! chosen at the edge of the field of regard does not lose the vehicle to a few metres of error.

use core::f64::consts::TAU;
use serde::{Deserialize, Serialize};
use skein_model::geom::{Vec2, Vec3};
use skein_model::params::{CustodyParams, DroneParams, SensorParams};
use skein_model::sensor::observable;
use skein_model::terrain::Terrain;
use skein_model::view::LocalView;

/// A place to watch from: a ground point and a height above it.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct ObsPoint {
    pub at: Vec2,
    pub agl: f64,
}

impl ObsPoint {
    pub fn sensor(&self, terrain: &Terrain) -> Vec3 {
        self.at.with_up(terrain.height_at(self.at) + self.agl)
    }
}

/// Predicted visibility (spec §6.6): the range-weighted fraction of `path` a sensor at `at` would
/// observe, `Σ pd(rₖ) / pd_max` over the observable points divided by the number of points. Stops
/// early and returns `None` as soon as the result can no longer exceed `floor`.
pub fn visibility(
    sensor: &SensorParams,
    terrain: &Terrain,
    at: Vec3,
    path: &[Vec2],
    floor: f64,
) -> Option<f64> {
    let n = path.len() as f64;
    let mut sum = 0.0;
    for (k, &p) in path.iter().enumerate() {
        // Even if every remaining point were seen at zero range, could we still beat `floor`?
        if (sum + (path.len() - k) as f64) / n <= floor {
            return None;
        }
        if let Some(r) = observable(sensor, terrain, at, p) {
            sum += sensor.pd(r) / sensor.pd_max;
        }
    }
    let v = sum / n;
    (v > floor).then_some(v)
}

/// Seconds until the first point of `path` (sampled every `sample_s`) that a sensor at `at` could
/// not observe, or `None` if it observes all of them.
pub fn los_loss_s(
    sensor: &SensorParams,
    terrain: &Terrain,
    at: Vec3,
    path: &[Vec2],
    sample_s: f64,
) -> Option<f64> {
    path.iter()
        .position(|&p| observable(sensor, terrain, at, p).is_none())
        .map(|k| k as f64 * sample_s)
}

/// The travel factor of a point `dist` away: `1 / (1 + dist / travel_scale_m)`.
pub fn travel(c: &CustodyParams, dist: f64) -> f64 {
    1.0 / (1.0 + dist / c.travel_scale_m)
}

/// The public map and own parameters that observation planning uses.
#[derive(Clone, Debug)]
pub struct Planner<'a> {
    pub drone: &'a DroneParams,
    /// The sensor as planning assumes it: the depression limit raised by the planning margin.
    pub sensor: SensorParams,
    pub custody: &'a CustodyParams,
    pub terrain: &'a Terrain,
}

impl<'a> Planner<'a> {
    pub fn new(
        drone: &'a DroneParams,
        sensor: &SensorParams,
        custody: &'a CustodyParams,
        terrain: &'a Terrain,
    ) -> Self {
        let mut sensor = sensor.clone();
        sensor.min_depression_deg += custody.planning_margin_deg;
        Self {
            drone,
            sensor,
            custody,
            terrain,
        }
    }

    pub fn of(view: &'a LocalView<'_>) -> Self {
        Self::new(view.params, view.sensor, view.custody, view.map.terrain)
    }

    /// The "stay" candidate: where a drone at `here` already is, at its height held inside the
    /// operating band.
    pub fn stay(&self, here: Vec3) -> ObsPoint {
        let agl = here.u - self.terrain.height_at(here.horiz());
        ObsPoint {
            at: here.horiz(),
            agl: self.drone.operating_agl(agl),
        }
    }

    /// The ring candidates around `center`: every ring radius and bearing (held inside the tile)
    /// at every observation altitude (held inside the operating band), radius by radius.
    pub fn ring_points(&self, center: Vec2) -> Vec<ObsPoint> {
        let c = self.custody;
        let mut out = Vec::with_capacity(
            c.ring_radii_m.len() * c.ring_bearings as usize * self.drone.observation_agl.len(),
        );
        for &radius in &c.ring_radii_m {
            for b in 0..c.ring_bearings {
                let heading = TAU * f64::from(b) / f64::from(c.ring_bearings);
                let at = self
                    .terrain
                    .clamp(center + Vec2::from_heading(heading) * radius);
                for agl in self.drone.observation_agl {
                    out.push(ObsPoint {
                        at,
                        agl: self.drone.operating_agl(agl),
                    });
                }
            }
        }
        out
    }

    /// The best observation point for watching `path`, for a drone at `here`, with its breakdown
    /// `(point, visibility, travel)`. Candidates: staying where the drone is; keeping station with
    /// the vehicle; and the ring points around the forecast position at mid-horizon. A candidate
    /// scores `visibility × travel`; candidates are tried in order of falling travel factor, so the
    /// search stops once travel alone cannot beat the best, and on a tie the earlier candidate
    /// wins. `None` for an empty path or when nothing scores above `floor`.
    pub fn best_point(
        &self,
        here: Vec3,
        path: &[Vec2],
        floor: f64,
    ) -> Option<(ObsPoint, f64, f64)> {
        if path.is_empty() {
            return None;
        }
        let mid = path[path.len() / 2];
        let rings = self.ring_points(mid);
        let mut candidates: Vec<(f64, ObsPoint)> = Vec::with_capacity(2 + rings.len());
        let stay = self.stay(here);
        candidates.push((1.0, stay));
        // Keep station (OD17a): the drone's offset from the forecast's start point (the track
        // snapped to its road), carried to its mid-horizon point, at the stay point's height and
        // no travel cost. A custodian then moves with its vehicle instead of hovering while its
        // bid decays (the churn investigation, `docs/perf/m2a/custody-churn-investigation.md`).
        // Every bidder gets it: a challenger's keep bid means it would follow the vehicle from
        // where it is. On a stationary path it is the stay point, and the stay point wins the tie.
        let keep = ObsPoint {
            at: self.terrain.clamp(here.horiz() + (mid - path[0])),
            agl: stay.agl,
        };
        candidates.push((1.0, keep));
        for point in rings {
            candidates.push((
                travel(self.custody, (point.at - here.horiz()).norm()),
                point,
            ));
        }
        // Stable sort: equal travel keeps generation order.
        candidates.sort_by(|a, b| b.0.total_cmp(&a.0));
        let mut best: Option<(ObsPoint, f64, f64)> = None;
        let mut best_score = floor;
        for (t, point) in candidates {
            if t <= best_score {
                break;
            }
            let at = point.sensor(self.terrain);
            if let Some(v) = visibility(&self.sensor, self.terrain, at, path, best_score / t) {
                best_score = v * t;
                best = Some((point, v, t));
            }
        }
        best
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Flat ground at 500 m with a wall 300 m high along e = 1500 m, north to south.
    fn walled() -> Terrain {
        let (n, cell) = (301u32, 10.0);
        let mut h = vec![500.0; (n * n) as usize];
        for r in 0..n {
            for c in 148..=152 {
                h[(r * n + c) as usize] = 800.0;
            }
        }
        Terrain::from_heights("wall", n, n, cell, h).unwrap()
    }

    fn line(from: Vec2, step: Vec2, n: usize) -> Vec<Vec2> {
        (0..n).map(|k| from + step * k as f64).collect()
    }

    fn planner<'a>(d: &'a DroneParams, c: &'a CustodyParams, t: &'a Terrain) -> Planner<'a> {
        Planner::new(d, &SensorParams::default(), c, t)
    }

    #[test]
    fn visibility_weights_range_and_stops_early() {
        let t = walled();
        let s = SensorParams::default();
        let above = Vec2::new(1000.0, 1500.0).with_up(750.0);
        // Straight below: range 248 m, Pd ratio 1 − (248/1500)² ≈ 0.973.
        let v = visibility(&s, &t, above, &[Vec2::new(1000.0, 1500.0)], 0.0).unwrap();
        assert!(
            (v - (1.0 - (248.0f64 / 1500.0) * (248.0 / 1500.0))).abs() < 1e-9,
            "{v}"
        );
        // Half the path lies behind the wall.
        let path = line(Vec2::new(1300.0, 1500.0), Vec2::new(100.0, 0.0), 6);
        let v = visibility(&s, &t, above, &path, 0.0).unwrap();
        assert!(v > 0.3 && v < 0.5, "{v}");
        assert_eq!(visibility(&s, &t, above, &path, 0.5), None);
    }

    #[test]
    fn line_of_sight_loss_is_timed_along_the_path() {
        let t = walled();
        let s = SensorParams::default();
        let west = Vec2::new(1200.0, 1500.0).with_up(750.0);
        let path = line(Vec2::new(1300.0, 1500.0), Vec2::new(50.0, 0.0), 11);
        // Points at e = 1300, 1350, 1400, 1450 are visible; 1500 is in the wall.
        assert_eq!(los_loss_s(&s, &t, west, &path, 2.0), Some(8.0));
        let open = line(Vec2::new(1000.0, 1500.0), Vec2::new(0.0, 20.0), 11);
        assert_eq!(los_loss_s(&s, &t, west, &open, 2.0), None);
    }

    #[test]
    fn the_best_point_for_a_path_beyond_the_wall_is_not_behind_it() {
        let t = walled();
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        let p = planner(&d, &c, &t);
        let here = Vec2::new(1400.0, 1500.0).with_up(750.0);
        // A vehicle east of the wall heading east; the drone is west of the wall. Keeping station
        // (OD17a) carries the drone's offset 150 m east, past the wall, at no travel cost: the
        // keep point wins, and the drone follows the vehicle over the wall.
        let east = line(Vec2::new(1700.0, 1500.0), Vec2::new(30.0, 0.0), 11);
        let (point, v, tr) = p.best_point(here, &east, 0.0).unwrap();
        assert_eq!(
            (point.at, point.agl, tr),
            (Vec2::new(1550.0, 1500.0), 250.0, 1.0)
        );
        assert!(v > 0.5, "{v}");
        // The vehicle heading north along the far side instead: the keep point stays behind the
        // wall with the drone, blind, so a ring point pays travel to see past it.
        let north = line(Vec2::new(1700.0, 1400.0), Vec2::new(0.0, 30.0), 11);
        let (point, v, tr) = p.best_point(here, &north, 0.0).unwrap();
        // On or beyond the wall, never behind it where the drone is.
        assert!(point.at.e >= 1480.0, "{point:?}");
        assert!(v > 0.5 && tr < 1.0, "{v} {tr}");
        assert!(d.observation_agl.contains(&point.agl));
    }

    #[test]
    fn best_point_of_an_empty_path_is_none() {
        let t = walled();
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        let here = Vec2::new(900.0, 1500.0).with_up(700.0);
        assert_eq!(planner(&d, &c, &t).best_point(here, &[], 0.0), None);
    }

    #[test]
    fn a_drone_already_watching_well_stays() {
        let t = walled();
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        let path = line(Vec2::new(900.0, 1400.0), Vec2::new(0.0, 20.0), 11);
        let here = Vec2::new(900.0, 1500.0);
        let (point, v, tr) = planner(&d, &c, &t)
            .best_point(here.with_up(700.0), &path, 0.0)
            .unwrap();
        assert_eq!((point.at, point.agl, tr), (here, 200.0, 1.0));
        assert!(v > 0.9);
    }

    #[test]
    fn a_custodian_keeps_station_with_a_vehicle_driving_away() {
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        let t = Terrain::from_heights("flat", 301, 301, 10.0, vec![500.0; 301 * 301]).unwrap();
        // The vehicle drives north at 10 m/s from 800 m north of the drone, sampled every 2 s for
        // 20 s. The keep point carries the drone's offset forward by the mid-horizon displacement,
        // 100 m, at the drone's own height (280 m above the ground, none of the observation
        // altitudes) and no travel cost. From it the path is 700–900 m away; from the stay point,
        // 800–1,000 m. `pd` falls with range, so keeping station scores strictly higher at the
        // same travel, 1.0. The nearest ring point, 700 m south of the mid-horizon position, lies
        // 200 m off at travel 0.71 and scores less.
        let path = line(Vec2::new(1500.0, 1300.0), Vec2::new(0.0, 20.0), 11);
        let here = Vec3::new(1500.0, 500.0, 780.0);
        let (point, _, travel) = planner(&d, &c, &t).best_point(here, &path, 0.0).unwrap();
        assert_eq!(
            (point.at, point.agl, travel),
            (Vec2::new(1500.0, 600.0), 280.0, 1.0)
        );
    }

    #[test]
    fn planning_keeps_a_margin_inside_the_field_of_regard() {
        let t = walled();
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        let p = planner(&d, &c, &t);
        // 250 m above the observed point: the sensor reaches 10° below horizontal out to 1,418 m;
        // the plan (10° + 3° margin) only to 1,083 m. At 1,200 m the sensor sees what the plan
        // refuses to count on; at 900 m both agree.
        let sensor = Vec2::new(100.0, 1500.0).with_up(752.0);
        let far = [Vec2::new(1300.0, 1500.0)];
        assert!(observable(&SensorParams::default(), &t, sensor, far[0]).is_some());
        assert_eq!(visibility(&p.sensor, &t, sensor, &far, 0.0), None);
        let near = [Vec2::new(1000.0, 1500.0)];
        assert!(visibility(&p.sensor, &t, sensor, &near, 0.0).is_some());
    }

    #[test]
    fn observation_altitudes_respect_the_operating_floor() {
        let d = DroneParams {
            min_operating_agl: 200.0,
            observation_agl: [150.0, 250.0, 350.0],
            ..DroneParams::default()
        };
        // Validation rejects such a set; the clamp still keeps any candidate above the floor.
        assert!(d.validate().is_err());
        assert_eq!(d.operating_agl(150.0), 200.0);
        assert_eq!(d.operating_agl(1000.0), 400.0);

        let t = walled();
        let c = CustodyParams::default();
        let p = planner(&d, &c, &t);
        let center = Vec2::new(1000.0, 1500.0);
        for point in p.ring_points(center) {
            assert!(
                point.agl >= d.min_operating_agl && point.agl <= d.max_agl,
                "{point:?}"
            );
        }
        // Flying 100 m above the ground (500 m), below the 200 m floor.
        let here = center.with_up(600.0);
        assert_eq!(p.stay(here).agl, 200.0);
        let path = line(Vec2::new(900.0, 1400.0), Vec2::new(0.0, 20.0), 11);
        if let Some((point, _, _)) = p.best_point(here, &path, 0.0) {
            assert!(point.agl >= 200.0, "{point:?}");
        }
    }
}
