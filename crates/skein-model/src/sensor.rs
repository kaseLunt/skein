//! Sensor geometry shared by the engine, which senses truth, and by decision code, which predicts
//! where its own sensor could see. Detections carry no vehicle identity (spec §6.1).

use crate::geom::{Vec2, Vec3};
use crate::params::SensorParams;
use crate::terrain::Terrain;
use serde::{Deserialize, Serialize};

/// Height above the ground of the point on a vehicle that the sensor must see, m.
pub const TARGET_HEIGHT_M: f64 = 2.0;

/// One detection: a ground-plane position with its covariance, m and m².
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Detection {
    pub tick: u64,
    pub pos: Vec2,
    pub cov: [[f64; 2]; 2],
}

/// The slant range from `sensor` to a vehicle standing at `ground` when the vehicle is inside the
/// field of regard (range and depression angle) and terrain does not hide it; `None` otherwise.
pub fn observable(p: &SensorParams, terrain: &Terrain, sensor: Vec3, ground: Vec2) -> Option<f64> {
    if (sensor.horiz() - ground).norm() > p.max_range_m {
        return None;
    }
    let target = ground.with_up(terrain.height_at(ground) + TARGET_HEIGHT_M);
    let slant = (sensor - target).norm();
    if slant > p.max_range_m || sensor.u - target.u < slant * p.min_depression_sin() {
        return None;
    }
    terrain.line_of_sight(sensor, target).then_some(slant)
}

/// Order detections by position (east, then north) with a total order on `f64`, so the order of a
/// drone's detection list reveals nothing about which vehicle produced which detection.
pub fn sort_detections(list: &mut [Detection]) {
    list.sort_by(|a, b| {
        a.pos
            .e
            .total_cmp(&b.pos.e)
            .then(a.pos.n.total_cmp(&b.pos.n))
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flat() -> Terrain {
        Terrain::from_heights("flat", 301, 301, 10.0, vec![100.0; 301 * 301]).unwrap()
    }

    #[test]
    fn a_vehicle_below_the_sensor_is_observable_at_its_slant_range() {
        let t = flat();
        let p = SensorParams::default();
        let sensor = Vec3::new(1500.0, 1500.0, 352.0);
        let r = observable(&p, &t, sensor, Vec2::new(1500.0, 1500.0)).unwrap();
        assert!((r - 250.0).abs() < 1e-9, "{r}");
        let r = observable(&p, &t, sensor, Vec2::new(2100.0, 1500.0)).unwrap();
        assert!((r - (600.0f64 * 600.0 + 250.0 * 250.0).sqrt()).abs() < 1e-9);
    }

    #[test]
    fn range_and_depression_limit_the_field_of_regard() {
        let t = flat();
        let p = SensorParams::default();
        // 250 m above the target point: beyond 1,418 m horizontally the depression is under 10°.
        let sensor = Vec3::new(100.0, 1500.0, 352.0);
        assert!(observable(&p, &t, sensor, Vec2::new(1500.0, 1500.0)).is_some());
        assert!(observable(&p, &t, sensor, Vec2::new(1530.0, 1500.0)).is_none());
        // Low and far: inside 1,500 m but only about 3.8° below horizontal.
        let low = Vec3::new(100.0, 1500.0, 182.0);
        assert!(observable(&p, &t, low, Vec2::new(1300.0, 1500.0)).is_none());
        // Directly beyond the maximum slant range.
        let high = Vec3::new(100.0, 1500.0, 1700.0);
        assert!(observable(&p, &t, high, Vec2::new(100.0, 1500.0)).is_none());
    }

    #[test]
    fn terrain_hides_a_vehicle_behind_a_wall() {
        let mut h = vec![100.0; 301 * 301];
        for r in 0..301 {
            for c in 150..=152 {
                h[r * 301 + c] = 600.0;
            }
        }
        let t = Terrain::from_heights("wall", 301, 301, 10.0, h).unwrap();
        let p = SensorParams::default();
        let sensor = Vec3::new(1000.0, 1500.0, 352.0);
        assert!(observable(&p, &t, sensor, Vec2::new(1400.0, 1500.0)).is_some());
        assert!(observable(&p, &t, sensor, Vec2::new(1600.0, 1500.0)).is_none());
    }

    #[test]
    fn detection_order_does_not_depend_on_input_order() {
        let d = |e: f64, n: f64| Detection {
            tick: 1,
            pos: Vec2::new(e, n),
            cov: [[9.0, 0.0], [0.0, 9.0]],
        };
        let mut a = vec![d(5.0, 1.0), d(-2.0, 7.0), d(5.0, -1.0), d(0.0, 0.0)];
        let mut b = vec![d(0.0, 0.0), d(5.0, -1.0), d(-2.0, 7.0), d(5.0, 1.0)];
        sort_detections(&mut a);
        sort_detections(&mut b);
        assert_eq!(a, b);
        assert_eq!(a[0].pos, Vec2::new(-2.0, 7.0));
        assert_eq!(a[2].pos, Vec2::new(5.0, -1.0));
    }
}
