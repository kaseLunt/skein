//! Sensing, tick step 3 (spec §6.1): which drones detect which vehicles this tick, with
//! range-dependent detection probability and position noise. Only the engine sees truth; each
//! drone receives detections without identity, sorted by position.

use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::NodeId;
use skein_model::params::SensorParams;
use skein_model::rng::{self, Stream};
use skein_model::sensor::{Detection, observable, sort_detections};
use skein_model::terrain::Terrain;

/// What the sensors look at this tick.
pub struct SensingInput<'a> {
    pub seed: u64,
    pub tick: u64,
    pub params: &'a SensorParams,
    pub terrain: &'a Terrain,
    /// Ground position of every vehicle, by vehicle index.
    pub vehicles: &'a [Vec2],
}

/// The randomness key of one (drone, vehicle) pair: its draws never shift when other drones or
/// vehicles are added.
pub fn pair_key(drone: NodeId, vehicle: u32) -> u64 {
    (u64::from(drone) << 32) | u64::from(vehicle)
}

/// Fill `out[i]` with the detections of the `i`-th sensor and set `detected[v]` when any sensor
/// detected vehicle `v`. Only pairs inside the field of regard pay for a terrain ray test.
pub fn sense(
    input: &SensingInput<'_>,
    sensors: impl Iterator<Item = (NodeId, Vec3)>,
    out: &mut [Vec<Detection>],
    detected: &mut [bool],
) {
    let p = input.params;
    detected.fill(false);
    for ((drone, pos), list) in sensors.zip(out.iter_mut()) {
        list.clear();
        for (v, &ground) in input.vehicles.iter().enumerate() {
            let Some(range) = observable(p, input.terrain, pos, ground) else {
                continue;
            };
            let key = pair_key(drone, v as u32);
            let draw = |stream, index| rng::draw(input.seed, stream, key, input.tick, index);
            if rng::unit(draw(Stream::SensorDetect, 0)) >= p.pd(range) {
                continue;
            }
            let sigma = p.sigma(range);
            let noise = |i| {
                sigma
                    * rng::normal(
                        draw(Stream::SensorNoise, i),
                        draw(Stream::SensorNoise, i + 1),
                    )
            };
            list.push(Detection {
                tick: input.tick,
                pos: ground + Vec2::new(noise(0), noise(2)),
                cov: [[sigma * sigma, 0.0], [0.0, sigma * sigma]],
            });
            detected[v] = true;
        }
        sort_detections(list);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flat() -> Terrain {
        Terrain::from_heights("flat", 301, 301, 10.0, vec![100.0; 301 * 301]).unwrap()
    }

    #[test]
    fn detection_rate_and_noise_follow_the_sensor_model() {
        let terrain = flat();
        let params = SensorParams::default();
        // Straight down, 500 m slant range to the target point 2 m above the ground.
        let sensor = Vec3::new(1500.0, 1500.0, 602.0);
        let vehicle = [Vec2::new(1500.0, 1500.0)];
        let (mut hits, mut sum, mut sum_sq) = (0u32, 0.0, 0.0);
        let n = 20_000;
        let mut out = vec![Vec::new()];
        let mut detected = vec![false];
        for tick in 0..n {
            let input = SensingInput {
                seed: 3,
                tick,
                params: &params,
                terrain: &terrain,
                vehicles: &vehicle,
            };
            sense(&input, [(1, sensor)].into_iter(), &mut out, &mut detected);
            assert_eq!(detected[0], !out[0].is_empty());
            if let Some(d) = out[0].first() {
                hits += 1;
                let e = d.pos.e - 1500.0;
                sum += e;
                sum_sq += e * e;
                assert_eq!(d.cov, [[64.0, 0.0], [0.0, 64.0]]);
            }
        }
        let rate = f64::from(hits) / n as f64;
        assert!((rate - params.pd(500.0)).abs() < 0.01, "rate {rate}");
        let mean = sum / f64::from(hits);
        let sd = (sum_sq / f64::from(hits) - mean * mean).sqrt();
        assert!(
            mean.abs() < 0.2 && (sd - 8.0).abs() < 0.25,
            "mean {mean}, sd {sd}"
        );
    }

    #[test]
    fn a_pairs_draws_do_not_depend_on_other_drones() {
        let terrain = flat();
        let params = SensorParams::default();
        let vehicles = [Vec2::new(1400.0, 1500.0), Vec2::new(1600.0, 1520.0)];
        let a = Vec3::new(1500.0, 1500.0, 352.0);
        let b = Vec3::new(1450.0, 1450.0, 352.0);
        for tick in 0..50 {
            let input = SensingInput {
                seed: 9,
                tick,
                params: &params,
                terrain: &terrain,
                vehicles: &vehicles,
            };
            let mut both = vec![Vec::new(), Vec::new()];
            let mut alone = vec![Vec::new()];
            let mut detected = vec![false; 2];
            sense(
                &input,
                [(1, a), (2, b)].into_iter(),
                &mut both,
                &mut detected,
            );
            sense(&input, [(2, b)].into_iter(), &mut alone, &mut detected);
            assert_eq!(both[1], alone[0]);
        }
    }

    #[test]
    fn each_drones_detections_are_sorted_by_position() {
        let terrain = flat();
        let params = SensorParams {
            pd_max: 1.0,
            ..SensorParams::default()
        };
        let vehicles: Vec<Vec2> = (0..8)
            .map(|i| {
                Vec2::new(
                    1700.0 - 50.0 * f64::from(i),
                    1500.0 + 7.0 * f64::from(i % 3),
                )
            })
            .collect();
        let input = SensingInput {
            seed: 1,
            tick: 1,
            params: &params,
            terrain: &terrain,
            vehicles: &vehicles,
        };
        let mut out = vec![Vec::new()];
        let mut detected = vec![false; 8];
        sense(
            &input,
            [(4, Vec3::new(1500.0, 1500.0, 352.0))].into_iter(),
            &mut out,
            &mut detected,
        );
        assert_eq!(out[0].len(), detected.iter().filter(|d| **d).count());
        assert!(out[0].len() >= 6, "{} of 8 detected", out[0].len());
        assert!(out[0].windows(2).all(|w| w[0].pos.e <= w[1].pos.e));
    }
}
