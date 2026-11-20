//! Counter-based deterministic randomness.
//!
//! Every draw is a pure function of `(key, stream, entity, tick, index)`. Adding a draw in one
//! subsystem never shifts another, and different policies run on the same seed face the same
//! world. Stream numbers and the mixing function are part of the determinism contract: never
//! renumber a stream.

use serde::{Deserialize, Serialize};

const GOLDEN: u64 = 0x9E37_79B9_7F4A_7C15;
const TWO_POW_53: f64 = 9_007_199_254_740_992.0;

/// SplitMix64 finalizer: a fast bijective 64-bit mixer.
pub fn mix64(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

/// Named random streams.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u64)]
pub enum Stream {
    VehicleSpawn = 1,
    VehicleRoute = 2,
    VehicleSpeed = 3,
    VehicleDwell = 4,
    DroneLaunch = 5,
    SensorDetect = 6,
    SensorNoise = 7,
    /// Per-packet error: one draw per (message, receiver), keyed (from, sent_tick, seq << 32 |
    /// receiver) (M2 spec §3.4, step 6). 9 is reserved for M2b's radio measurements.
    Channel = 8,
    /// Own NI and neighbor received-power measurements, keyed (receiver, tick, index).
    RadioMeasure = 9,
    Autonomy = 100,
}

/// 64 random bits for one coordinate of the world.
pub fn draw(key: u64, stream: Stream, entity: u64, tick: u64, index: u64) -> u64 {
    let mut h = mix64(key ^ GOLDEN);
    h = mix64(h ^ (stream as u64).wrapping_mul(GOLDEN));
    h = mix64(h ^ entity);
    h = mix64(h ^ tick);
    mix64(h ^ index)
}

/// Uniform in [0, 1). Exact: the conversion is below 2^53 and the scale is a power of two.
pub fn unit(bits: u64) -> f64 {
    (bits >> 11) as f64 / TWO_POW_53
}

/// Uniform in (0, 1).
pub fn unit_open(bits: u64) -> f64 {
    ((bits >> 11) as f64 + 0.5) / TWO_POW_53
}

/// Standard normal from two draws (Box–Muller) using vendored `libm`.
pub fn normal(b1: u64, b2: u64) -> f64 {
    let radius = (-2.0 * libm::log(unit_open(b1))).sqrt();
    radius * libm::cos(core::f64::consts::TAU * unit(b2))
}

/// An agent's own randomness key, derived one-way from the world seed and agent id with BLAKE3,
/// so the key is not the seed and does not expose it directly. This is not a secrecy guarantee
/// (small seeds can be found by trying them); autonomy code must still draw only via
/// `LocalView::rng()`, which is a review rule.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentKey(u64);

impl AgentKey {
    pub fn derive(world_seed: u64, agent: u32) -> Self {
        let mut material = [0u8; 12];
        material[..8].copy_from_slice(&world_seed.to_le_bytes());
        material[8..].copy_from_slice(&agent.to_le_bytes());
        let out = blake3::derive_key("skein agent rng v1", &material);
        let mut first = [0u8; 8];
        first.copy_from_slice(&out[..8]);
        Self(u64::from_le_bytes(first))
    }
}

/// Sequential draws for one agent within one tick.
pub struct AgentRng {
    key: u64,
    tick: u64,
    next: u64,
}

impl AgentRng {
    pub fn new(key: AgentKey, tick: u64) -> Self {
        Self {
            key: key.0,
            tick,
            next: 0,
        }
    }

    pub fn next_u64(&mut self) -> u64 {
        let v = draw(self.key, Stream::Autonomy, 0, self.tick, self.next);
        self.next += 1;
        v
    }

    pub fn unit(&mut self) -> f64 {
        unit(self.next_u64())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_are_pure() {
        assert_eq!(
            draw(7, Stream::VehicleRoute, 3, 10, 0),
            draw(7, Stream::VehicleRoute, 3, 10, 0)
        );
    }

    #[test]
    fn every_coordinate_changes_the_draw() {
        let base = draw(7, Stream::VehicleRoute, 3, 10, 0);
        assert_ne!(base, draw(8, Stream::VehicleRoute, 3, 10, 0));
        assert_ne!(base, draw(7, Stream::VehicleSpeed, 3, 10, 0));
        assert_ne!(base, draw(7, Stream::VehicleRoute, 4, 10, 0));
        assert_ne!(base, draw(7, Stream::VehicleRoute, 3, 11, 0));
        assert_ne!(base, draw(7, Stream::VehicleRoute, 3, 10, 1));
    }

    #[test]
    fn unit_is_in_range_and_centered() {
        let n = 100_000u64;
        let mut sum = 0.0;
        for i in 0..n {
            let u = unit(draw(1, Stream::VehicleSpeed, 0, i, 0));
            assert!((0.0..1.0).contains(&u));
            sum += u;
        }
        let mean = sum / n as f64;
        assert!((mean - 0.5).abs() < 0.01, "mean {mean}");
    }

    #[test]
    fn normal_has_zero_mean_and_unit_variance() {
        let n = 100_000u64;
        let samples: Vec<f64> = (0..n)
            .map(|i| {
                normal(
                    draw(2, Stream::VehicleSpeed, 0, i, 0),
                    draw(2, Stream::VehicleSpeed, 0, i, 1),
                )
            })
            .collect();
        let mean = samples.iter().sum::<f64>() / n as f64;
        let var = samples.iter().map(|x| (x - mean) * (x - mean)).sum::<f64>() / n as f64;
        assert!(mean.abs() < 0.02, "mean {mean}");
        assert!((var - 1.0).abs() < 0.03, "variance {var}");
    }

    #[test]
    fn agent_keys_are_distinct_repeatable_and_not_the_seed() {
        let a = AgentKey::derive(42, 1);
        assert_eq!(a, AgentKey::derive(42, 1));
        assert_ne!(a, AgentKey::derive(42, 2));
        assert_ne!(a, AgentKey::derive(43, 1));
        assert_ne!(a.0, 42);
    }

    #[test]
    fn agent_rng_repeats_within_a_tick_and_changes_across_ticks() {
        let k = AgentKey::derive(1, 1);
        let mut r1 = AgentRng::new(k, 5);
        let mut r2 = AgentRng::new(k, 5);
        let first = r1.next_u64();
        assert_eq!(first, r2.next_u64());
        assert_ne!(first, r1.next_u64());
        assert_ne!(first, AgentRng::new(k, 6).next_u64());
    }
}
