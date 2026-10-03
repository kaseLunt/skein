//! The radio link budget (M2 spec §3.2): free space over the slant distance (ITU-R P.525), plus one
//! dominant knife-edge (ITU-R P.526) with earth bulge, on the public terrain.
//! - These are pure functions of positions and parameters.
//! - The engine's `RadioChannel` passes true positions.
//! - The station's grouping of silent drones passes their last reported ones (§3.6).
//!
//! Units: dBm, dB and metres.

use crate::geom::Vec3;
use crate::msg::{GROUND_STATION, NodeId};
use crate::terrain::Terrain;
use core::cmp::Ordering;
use serde::{Deserialize, Serialize};

/// The effective earth-radius factor, and the earth's radius, m.
pub const K_FACTOR: f64 = 4.0 / 3.0;
pub const EARTH_RADIUS_M: f64 = 6_371_000.0;
/// ν at and below which a knife-edge adds no loss (ITU-R P.526).
pub const NU_MIN: f64 = -0.78;
/// The speed of light, m/µs, so λ = C / f_MHz in metres.
const C_M_PER_US: f64 = 299.792_458;
/// The finest profile step a scenario may set, m. The committed tiles are sampled every 10 or 20 m,
/// so a finer step adds no terrain, while a pair's samples grow as 1/step: at 1 m a 40 km pair takes
/// 40,000, but at 1e-9 m a 5 km pair saturates the count at `u32::MAX`, which is a hang.
const MIN_PROFILE_STEP_M: f64 = 1.0;

/// Every node's radio (§3.3): representative figures, not a vendor's. A scenario's `radio` section
/// overrides any field.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct RadioParams {
    /// MHz: 2.4 GHz ISM (Silvus, Doodle Labs, Persistent Systems).
    pub freq_mhz: f64,
    /// N, dBm: kTB at 5 MHz plus a 5 dB noise figure.
    pub noise_floor_dbm: f64,
    /// The lowest rate's SNR (sensitivity −99 dBm) and the fade margin, dB: a link comes up at their sum.
    pub snr_min_db: f64,
    pub fade_margin_db: f64,
    /// An up link goes down below SINR_up minus this, dB (RFC 3626 §14; D7).
    pub hysteresis_db: f64,
    /// Transmit power and gain: a drone's (0.5 W), then the station's (2 W).
    pub drone_tx_dbm: f64,
    pub drone_gain_dbi: f64,
    pub station_tx_dbm: f64,
    pub station_gain_dbi: f64,
    /// The station's antenna height above the ground without the mast, m.
    pub station_antenna_m: f64,
    /// An up hop's packet error at SINR_up, and the ramp over which it falls to zero, dB (D5).
    pub p_edge: f64,
    pub ramp_db: f64,
    /// `bench-links`' levers (§3.5): the profile step, m; the refresh period, s; the range cull's
    /// margin over L_max, dB (2, the down threshold's loss).
    pub profile_step_m: f64,
    pub refresh_s: f64,
    pub cull_margin_db: f64,
    /// A drone is heard while the station has a heartbeat from it within this time, s (§7.2, D5).
    pub contact_s: f64,
}

impl Default for RadioParams {
    fn default() -> Self {
        Self {
            freq_mhz: 2400.0,
            noise_floor_dbm: -102.0,
            snr_min_db: 3.0,
            fade_margin_db: 10.0,
            hysteresis_db: 2.0,
            drone_tx_dbm: 27.0,
            drone_gain_dbi: 2.0,
            station_tx_dbm: 33.0,
            station_gain_dbi: 6.0,
            station_antenna_m: 2.0,
            p_edge: 0.10,
            ramp_db: 6.0,
            profile_step_m: 10.0,
            // bench-links' lever 1 (§3.5): the 10 m profile costs 0.402 ms a tick at a 1 s refresh in
            // Node's WASM, over the 0.4 ms budget, and 0.201 ms at 2 s (docs/perf/m2a/bench-links-wasm.json).
            refresh_s: 2.0,
            cull_margin_db: 2.0,
            contact_s: 5.0,
        }
    }
}

impl RadioParams {
    pub fn validate(&self) -> Result<(), String> {
        let positive = [
            ("freq_mhz", self.freq_mhz),
            ("ramp_db", self.ramp_db),
            ("refresh_s", self.refresh_s),
            ("station_antenna_m", self.station_antenna_m),
            ("contact_s", self.contact_s),
        ];
        if let Some((name, v)) = positive.iter().find(|(_, v)| !(v.is_finite() && *v > 0.0)) {
            return Err(format!("radio.{name} must be positive, found {v}"));
        }
        if !(self.profile_step_m.is_finite() && self.profile_step_m >= MIN_PROFILE_STEP_M) {
            return Err(format!(
                "radio.profile_step_m must be at least {MIN_PROFILE_STEP_M} m, found {}",
                self.profile_step_m
            ));
        }
        let at_least_0 = [
            ("hysteresis_db", self.hysteresis_db),
            ("cull_margin_db", self.cull_margin_db),
        ];
        if let Some((name, v)) = at_least_0
            .iter()
            .find(|(_, v)| !(v.is_finite() && *v >= 0.0))
        {
            return Err(format!("radio.{name} must be at least 0, found {v}"));
        }
        let finite = [
            ("noise_floor_dbm", self.noise_floor_dbm),
            ("snr_min_db", self.snr_min_db),
            ("fade_margin_db", self.fade_margin_db),
            ("drone_tx_dbm", self.drone_tx_dbm),
            ("drone_gain_dbi", self.drone_gain_dbi),
            ("station_tx_dbm", self.station_tx_dbm),
            ("station_gain_dbi", self.station_gain_dbi),
        ];
        if let Some((name, v)) = finite.iter().find(|(_, v)| !v.is_finite()) {
            return Err(format!("radio.{name} must be finite, found {v}"));
        }
        if !(0.0..=1.0).contains(&self.p_edge) {
            return Err(format!(
                "radio.p_edge must be in [0, 1], found {}",
                self.p_edge
            ));
        }
        Ok(())
    }

    /// For `skip_serializing_if`: a scenario without a `radio` section writes none.
    pub fn is_default(&self) -> bool {
        *self == Self::default()
    }
    pub fn lambda_m(&self) -> f64 {
        C_M_PER_US / self.freq_mhz
    }
    pub fn sinr_up_db(&self) -> f64 {
        self.snr_min_db + self.fade_margin_db
    }
    pub fn sinr_down_db(&self) -> f64 {
        self.sinr_up_db() - self.hysteresis_db
    }
    /// Below this SINR a link has packet error, and draws as weak (D25).
    pub fn weak_below_db(&self) -> f64 {
        self.sinr_up_db() + self.ramp_db
    }
    pub fn eirp_dbm(&self, node: NodeId) -> f64 {
        if node == GROUND_STATION {
            self.station_tx_dbm + self.station_gain_dbi
        } else {
            self.drone_tx_dbm + self.drone_gain_dbi
        }
    }
    pub fn gain_dbi(&self, node: NodeId) -> f64 {
        if node == GROUND_STATION {
            self.station_gain_dbi
        } else {
            self.drone_gain_dbi
        }
    }
    /// Received signal power for the directed link from → to over `l_db`, dBm.
    pub fn received_dbm(&self, from: NodeId, to: NodeId, l_db: f64) -> f64 {
        self.eirp_dbm(from) - l_db + self.gain_dbi(to)
    }
    /// The SINR of a directed link at the receiver's noise-plus-interference level, dBm.
    pub fn sinr_with_ni_db(&self, from: NodeId, to: NodeId, l_db: f64, ni_dbm: f64) -> f64 {
        self.received_dbm(from, to, l_db) - ni_dbm
    }
    /// The quiet-channel SINR, used by the public-terrain planner and the safe range cull.
    pub fn sinr_db(&self, from: NodeId, to: NodeId, l_db: f64) -> f64 {
        self.sinr_with_ni_db(from, to, l_db, self.noise_floor_dbm)
    }
    /// The largest loss at which from → to comes up (§3.2's table).
    pub fn l_max_db(&self, from: NodeId, to: NodeId) -> f64 {
        self.eirp_dbm(from) + self.gain_dbi(to) - self.noise_floor_dbm - self.sinr_up_db()
    }
    /// L_max between two drones, either way.
    pub fn drone_budget_db(&self) -> f64 {
        self.drone_tx_dbm + self.drone_gain_dbi + self.drone_gain_dbi
            - self.noise_floor_dbm
            - self.sinr_up_db()
    }
    /// The chance that an up hop at SINR `s` loses a packet (§3.2, D5).
    pub fn packet_error(&self, s: f64) -> f64 {
        (self.p_edge * (1.0 - (s - self.sinr_up_db()) / self.ramp_db).max(0.0)).min(1.0)
    }
}

/// Free space over `d_m` (ITU-R P.525), dB. Distances under 1 m count as 1 m.
pub fn fspl_db(d_m: f64, freq_mhz: f64) -> f64 {
    20.0 * libm::log10(d_m.max(1.0) / 1000.0) + 20.0 * libm::log10(freq_mhz) + 32.44
}

/// Single knife-edge loss J(ν) (ITU-R P.526), dB; zero at and below ν = −0.78.
pub fn knife_edge_db(nu: f64) -> f64 {
    if nu <= NU_MIN {
        return 0.0;
    }
    let x = nu - 0.1;
    6.9 + 20.0 * libm::log10((x * x + 1.0).sqrt() + x)
}

/// How far the earth's curvature raises the ground at `d1` and `d2` from the ends, m.
pub fn earth_bulge_m(d1: f64, d2: f64) -> f64 {
    d1 * d2 / (2.0 * K_FACTOR * EARTH_RADIUS_M)
}

/// The Fresnel–Kirchhoff parameter of an edge `h` m above the ray, at horizontal `d1` and `d2`.
pub fn fresnel_nu(h: f64, d1: f64, d2: f64, lambda_m: f64) -> f64 {
    h * (2.0 * (d1 + d2) / (lambda_m * d1 * d2)).sqrt()
}

/// How a profile samples the terrain: the model's nearest sample, or bilinear heights (M0's march,
/// which `bench-links` times against it).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Profile {
    Nearest { step_m: f64 },
    Bilinear { step_m: f64 },
}

/// The path loss between antennas at `a` and `b` (§3.2). It is free space over the slant distance,
/// plus J at the largest ν on the horizontal profile, endpoints excluded. The endpoints are ordered
/// first, so the loss is exactly reciprocal.
pub fn path_loss_db(terrain: &Terrain, a: Vec3, b: Vec3, freq_mhz: f64, profile: Profile) -> f64 {
    let order =
        a.e.total_cmp(&b.e)
            .then(a.n.total_cmp(&b.n))
            .then(a.u.total_cmp(&b.u));
    let (a, b) = if order == Ordering::Greater {
        (b, a)
    } else {
        (a, b)
    };
    let fspl = fspl_db((b - a).norm(), freq_mhz);
    let (start, dh) = (a.horiz(), b.horiz() - a.horiz());
    let d = dh.norm();
    let (Profile::Nearest { step_m } | Profile::Bilinear { step_m }) = profile;
    debug_assert!(
        step_m > 0.0,
        "a profile step must be positive, found {step_m}"
    );
    let steps = (d / step_m).ceil();
    if steps < 2.0 {
        return fspl;
    }
    // Signed ν² = h|h| · 2(d1 + d2) / (λ d1 d2). J grows with ν, so keep the largest.
    let scale = 2.0 * d * freq_mhz / C_M_PER_US;
    let mut best = f64::NEG_INFINITY;
    for i in 1..steps as u32 {
        let f = f64::from(i) / steps;
        let p = start + dh * f;
        let ground = match profile {
            Profile::Nearest { .. } => terrain.nearest_height(p),
            Profile::Bilinear { .. } => terrain.height_at(p),
        };
        let (d1, d2) = (d * f, d - d * f);
        let h = ground + earth_bulge_m(d1, d2) - (a.u + (b.u - a.u) * f);
        best = best.max(h * h.abs() * scale / (d1 * d2));
    }
    fspl + knife_edge_db(if best >= 0.0 {
        best.sqrt()
    } else {
        -(-best).sqrt()
    })
}

/// The model's loss: the knife-edge on the nearest-sample profile every `radio.profile_step_m`.
pub fn link_loss_db(terrain: &Terrain, a: Vec3, b: Vec3, radio: &RadioParams) -> f64 {
    path_loss_db(
        terrain,
        a,
        b,
        radio.freq_mhz,
        Profile::Nearest {
            step_m: radio.profile_step_m,
        },
    )
}

/// Whether the model predicts a two-way drone link between `a` and `b` at the noise floor: the
/// planning use (§3.6), by which the station groups silent drones (§9).
pub fn drones_linked(terrain: &Terrain, a: Vec3, b: Vec3, radio: &RadioParams) -> bool {
    link_loss_db(terrain, a, b, radio) <= radio.drone_budget_db()
}

#[cfg(test)]
mod tests {
    use super::*;
    const MHZ: f64 = 2400.0;

    fn flat(side_m: f64) -> Terrain {
        Terrain::from_heights("flat", 2, 2, side_m, vec![0.0; 4]).unwrap()
    }

    #[test]
    fn the_defaults_are_the_specs_and_bench_links_lock() {
        let r = RadioParams::default();
        assert_eq!(
            (
                r.freq_mhz,
                r.noise_floor_dbm,
                r.snr_min_db,
                r.fade_margin_db,
                r.hysteresis_db
            ),
            (2400.0, -102.0, 3.0, 10.0, 2.0)
        );
        assert_eq!(
            (
                r.drone_tx_dbm,
                r.drone_gain_dbi,
                r.station_tx_dbm,
                r.station_gain_dbi
            ),
            (27.0, 2.0, 33.0, 6.0)
        );
        assert_eq!(
            (r.station_antenna_m, r.p_edge, r.ramp_db, r.contact_s),
            (2.0, 0.10, 6.0, 5.0)
        );
        // bench-links' levers (§3.5) as Task 4 locked them: lever 1, a 2 s refresh, with the 10 m
        // step and the 2 dB cull margin kept.
        assert_eq!(
            (r.profile_step_m, r.refresh_s, r.cull_margin_db),
            (10.0, 2.0, 2.0)
        );
    }

    #[test]
    fn the_reference_values_of_spec_3_2() {
        assert!((fspl_db(1000.0, MHZ) - 100.04).abs() < 0.005);
        assert!((knife_edge_db(0.0) - 6.03).abs() < 0.005);
        let nu = fresnel_nu(30.0, 2500.0, 2500.0, RadioParams::default().lambda_m());
        assert!((nu - 3.39).abs() < 0.01, "ν = {nu}");
        assert!(
            (knife_edge_db(nu) - 23.5).abs() < 0.05,
            "J = {}",
            knife_edge_db(nu)
        );
        assert!((earth_bulge_m(5000.0, 5000.0) - 1.47).abs() < 0.005);
    }

    #[test]
    fn the_knife_edge_starts_at_minus_0_78_and_grows_with_nu() {
        assert_eq!(knife_edge_db(-0.79), 0.0);
        assert!(knife_edge_db(-0.77) > 0.0 && knife_edge_db(-0.77) < 0.1);
        let j: Vec<f64> = (-7..=40)
            .map(|i| knife_edge_db(f64::from(i) / 10.0))
            .collect();
        assert!(j.windows(2).all(|w| w[0] <= w[1]));
    }

    #[test]
    fn the_link_budget_table() {
        let r = RadioParams::default();
        assert_eq!(
            (r.sinr_up_db(), r.sinr_down_db(), r.weak_below_db()),
            (13.0, 11.0, 19.0)
        );
        assert_eq!(
            (
                r.l_max_db(1, 2),
                r.l_max_db(1, 0),
                r.l_max_db(0, 1),
                r.drone_budget_db()
            ),
            (120.0, 124.0, 130.0, 120.0)
        );
        let range_km = |l: f64| libm::pow(10.0, (l - fspl_db(1000.0, MHZ)) / 20.0);
        for (l, km) in [(120.0, 9.95), (124.0, 15.77), (130.0, 31.46)] {
            assert!(
                (range_km(l) - km).abs() < 0.01,
                "{l} dB: {} km",
                range_km(l)
            );
        }
    }

    #[test]
    fn packet_error_ramps_from_p_edge_at_13_db_to_zero_at_19() {
        let r = RadioParams::default();
        assert!(
            (r.packet_error(13.0) - 0.10).abs() < 1e-12
                && (r.packet_error(16.0) - 0.05).abs() < 1e-12
        );
        assert_eq!((r.packet_error(19.0), r.packet_error(40.0)), (0.0, 0.0));
        assert!((r.packet_error(11.0) - 0.10 * (1.0 + 2.0 / 6.0)).abs() < 1e-12);
    }

    #[test]
    fn over_flat_ground_with_clearance_the_loss_is_free_space() {
        let (t, r) = (flat(20_000.0), RadioParams::default());
        let (a, b) = (
            Vec3::new(1000.0, 1000.0, 300.0),
            Vec3::new(9000.0, 7000.0, 250.0),
        );
        assert_eq!(link_loss_db(&t, a, b, &r), fspl_db((b - a).norm(), MHZ));
    }

    #[test]
    fn a_ridge_30_m_above_the_ray_at_the_midpoint_of_5_km_costs_23_5_db() {
        // A 10 m grid, flat but for the midpoint column, which with the bulge stands 30 m above a level ray at 100 m.
        let cols = 501;
        let mut h = vec![0.0; cols * 3];
        for row in 0..3 {
            h[row * cols + 250] = 130.0 - earth_bulge_m(2500.0, 2500.0);
        }
        let t = Terrain::from_heights("ridge", cols as u32, 3, 10.0, h).unwrap();
        let r = RadioParams::default();
        let (a, b) = (Vec3::new(0.0, 10.0, 100.0), Vec3::new(5000.0, 10.0, 100.0));
        let j = link_loss_db(&t, a, b, &r) - fspl_db(5000.0, MHZ);
        assert!((j - 23.5).abs() < 0.05, "J = {j}");
        assert!(
            link_loss_db(&t, a, b, &r) > r.drone_budget_db(),
            "it breaks a drone link"
        );
    }

    #[test]
    fn a_ridge_20_m_above_a_climbing_ray_1_km_from_its_low_end_costs_21_9_db() {
        // A station-like geometry: the ray climbs from 100 m to 2,100 m over 5 km, so it is at 500 m
        // at e = 1,000 (d1 = 1 km, d2 = 4 km), where one column stands 20 m above it with the bulge.
        // By hand: ν = 20 · √(2 · 5000 / (λ · 1000 · 4000)) = 2.829406, J = 21.919782 dB. ν takes the
        // horizontal distances and the ray's height at the sample, not the slant or either end's.
        let cols = 501;
        let mut h = vec![0.0; cols * 3];
        for row in 0..3 {
            h[row * cols + 100] = 520.0 - earth_bulge_m(1000.0, 4000.0);
        }
        let t = Terrain::from_heights("ridge", cols as u32, 3, 10.0, h).unwrap();
        let r = RadioParams::default();
        let (a, b) = (Vec3::new(0.0, 10.0, 100.0), Vec3::new(5000.0, 10.0, 2100.0));
        let j = link_loss_db(&t, a, b, &r) - fspl_db((b - a).norm(), MHZ);
        assert!((j - 21.919782).abs() < 1e-5, "J = {j}");
        // The path's inline signed ν is fresnel_nu's.
        let nu = fresnel_nu(20.0, 1000.0, 4000.0, r.lambda_m());
        assert!(
            (knife_edge_db(nu) - j).abs() < 1e-9,
            "J(ν) = {}, path J = {j}",
            knife_edge_db(nu)
        );
    }

    #[test]
    fn sinr_is_directed_and_drones_link_within_the_120_db_budget() {
        let r = RadioParams::default();
        // Over 120 dB: drone → station 27 + 2 − 120 + 6 + 102 = 17; station → drone 33 + 6 − 120 + 2 + 102
        // = 23; drone → drone 27 + 2 − 120 + 2 + 102 = 13.
        assert_eq!(
            (
                r.sinr_db(1, 0, 120.0),
                r.sinr_db(0, 1, 120.0),
                r.sinr_db(1, 2, 120.0)
            ),
            (17.0, 23.0, 13.0)
        );
        // Free space is 119.9 dB at 1 km · 10^((119.9 − 100.0442) / 20) = 9,835.3 m, and 120.1 dB at
        // 10,064.4 m. Level at 300 m over flat ground, the knife-edge adds nothing.
        let t = flat(40_000.0);
        let a = Vec3::new(1000.0, 1000.0, 300.0);
        for (d, l, linked) in [(9_835.3, 119.9, true), (10_064.4, 120.1, false)] {
            assert!(
                (fspl_db(d, MHZ) - l).abs() < 0.001,
                "{d} m: {} dB",
                fspl_db(d, MHZ)
            );
            assert_eq!(
                drones_linked(&t, a, a + Vec3::new(d, 0.0, 0.0), &r),
                linked,
                "{d} m"
            );
        }
    }

    #[test]
    fn a_one_column_ridge_is_seen_at_a_10_m_step_and_missed_at_20_m() {
        // A level ray at 100 m over 4,995 m, and a ridge 130 m high in the odd column 251 (e = 2,510).
        // - At 10 m, ceil(499.5) = 500 samples 9.99 m apart; sample 251 is at 2,507.49 m, in column 251:
        //   d1 = 2,507.49, d2 = 2,487.51, h = 30 + bulge 0.367137 = 30.367137 m, ν = 3.438586,
        //   J = 23.580422 dB.
        // - At 20 m, ceil(249.75) = 250 samples 19.98 m apart fall at 2,497.50 and 2,517.48 m, in
        //   columns 250 and 252, so the ridge is missed. (floor's 249 samples would hit it at 2,507.53.)
        let cols = 501;
        let mut h = vec![0.0; cols * 3];
        for row in 0..3 {
            h[row * cols + 251] = 130.0;
        }
        let t = Terrain::from_heights("ridge", cols as u32, 3, 10.0, h).unwrap();
        let (a, b) = (Vec3::new(0.0, 10.0, 100.0), Vec3::new(4995.0, 10.0, 100.0));
        let fspl = fspl_db(4995.0, MHZ);
        let j = path_loss_db(&t, a, b, MHZ, Profile::Nearest { step_m: 10.0 }) - fspl;
        assert!((j - 23.580422).abs() < 1e-5, "J = {j}");
        assert_eq!(
            path_loss_db(&t, a, b, MHZ, Profile::Nearest { step_m: 20.0 }),
            fspl
        );
        assert_eq!(
            link_loss_db(&t, a, b, &RadioParams::default()),
            fspl + j,
            "the model's step is 10 m"
        );
    }

    #[test]
    fn the_bilinear_profile_interpolates_where_the_nearest_takes_the_sample() {
        // A level ray at 100 m from e = 2.5 to 5,002.5, so the 10 m samples fall a quarter cell past
        // each column; column 100 is 160 m high. At e = 1,002.5 (d1 = 1 km, d2 = 4 km, bulge
        // 0.235442 m):
        // - nearest takes column 100: h = 160 + 0.235442 − 100 = 60.235442, ν = 8.521526, J = 31.458873;
        // - bilinear takes 160 · 0.75 = 120: h = 20.235442, ν = 2.862714, J = 22.018778.
        // At e = 992.5 bilinear gives 160 · 0.25 = 40, below the ray, and nearest takes column 99 (0 m).
        let cols = 501;
        let mut h = vec![0.0; cols * 3];
        for row in 0..3 {
            h[row * cols + 100] = 160.0;
        }
        let t = Terrain::from_heights("ridge", cols as u32, 3, 10.0, h).unwrap();
        let (a, b) = (Vec3::new(2.5, 10.0, 100.0), Vec3::new(5002.5, 10.0, 100.0));
        let fspl = fspl_db(5000.0, MHZ);
        let near = path_loss_db(&t, a, b, MHZ, Profile::Nearest { step_m: 10.0 }) - fspl;
        let bilinear = path_loss_db(&t, a, b, MHZ, Profile::Bilinear { step_m: 10.0 }) - fspl;
        assert!((near - 31.458873).abs() < 1e-5, "nearest J = {near}");
        assert!(
            (bilinear - 22.018778).abs() < 1e-5,
            "bilinear J = {bilinear}"
        );
    }

    #[test]
    fn the_loss_is_exactly_reciprocal() {
        let side = 200usize;
        let h = (0..side * side)
            .map(|k| {
                let (c, r) = ((k % side) as f64, (k / side) as f64);
                500.0 + 120.0 * libm::sin(c / 9.0) * libm::cos(r / 13.0)
            })
            .collect();
        let t = Terrain::from_heights("hills", side as u32, side as u32, 20.0, h).unwrap();
        let r = RadioParams::default();
        let p = |s: u32| {
            Vec3::new(
                f64::from((s * 7919) % 3980),
                f64::from((s * 104_729) % 3980),
                450.0 + f64::from(s % 300),
            )
        };
        for k in 0..200u32 {
            let (a, b) = (p(2 * k), p(2 * k + 1));
            assert_eq!(
                link_loss_db(&t, a, b, &r).to_bits(),
                link_loss_db(&t, b, a, &r).to_bits(),
                "{a:?} {b:?}"
            );
        }
    }

    #[test]
    fn params_are_validated_by_name() {
        type Edit = fn(&mut RadioParams);
        let check = |edit: Edit| {
            let mut r = RadioParams::default();
            edit(&mut r);
            r.validate().err()
        };
        // Each of the 9 bounded fields just past its bound, then each finite-only field.
        let bad: [(&str, Edit); 18] = [
            ("radio.freq_mhz", |r| r.freq_mhz = f64::NAN),
            ("radio.ramp_db", |r| r.ramp_db = 0.0),
            ("radio.refresh_s", |r| r.refresh_s = 0.0),
            ("radio.station_antenna_m", |r| r.station_antenna_m = -1.0),
            ("radio.contact_s", |r| r.contact_s = f64::INFINITY),
            ("radio.profile_step_m", |r| r.profile_step_m = 0.999),
            ("radio.profile_step_m", |r| r.profile_step_m = 1e-9),
            ("radio.hysteresis_db", |r| r.hysteresis_db = -1.0),
            ("radio.cull_margin_db", |r| r.cull_margin_db = -0.5),
            ("radio.p_edge", |r| r.p_edge = 1.5),
            ("radio.p_edge", |r| r.p_edge = -0.1),
            ("radio.noise_floor_dbm", |r| r.noise_floor_dbm = f64::NAN),
            ("radio.snr_min_db", |r| r.snr_min_db = f64::INFINITY),
            ("radio.fade_margin_db", |r| r.fade_margin_db = f64::NAN),
            ("radio.drone_tx_dbm", |r| r.drone_tx_dbm = f64::NEG_INFINITY),
            ("radio.drone_gain_dbi", |r| r.drone_gain_dbi = f64::NAN),
            ("radio.station_tx_dbm", |r| r.station_tx_dbm = f64::NAN),
            ("radio.station_gain_dbi", |r| {
                r.station_gain_dbi = f64::INFINITY
            }),
        ];
        for (name, edit) in bad {
            let e =
                check(edit).unwrap_or_else(|| panic!("{name}: an out-of-bound value was accepted"));
            assert!(e.contains(name), "{name}: {e}");
        }
        // The bounds themselves pass, as do Task 4's levers: a 20 m step, a 2 s refresh, a 0 dB margin.
        let good: [Edit; 4] = [
            |r| r.profile_step_m = 1.0,
            |r| (r.profile_step_m, r.refresh_s, r.cull_margin_db) = (20.0, 2.0, 0.0),
            |r| (r.hysteresis_db, r.p_edge) = (0.0, 0.0),
            |r| r.p_edge = 1.0,
        ];
        for edit in good {
            assert_eq!(check(edit), None);
        }
        assert!(RadioParams::default().validate().is_ok() && RadioParams::default().is_default());
    }

    #[test]
    #[cfg(debug_assertions)]
    #[should_panic(expected = "a profile step must be positive")]
    fn a_debug_build_refuses_a_step_that_is_not_positive() {
        // Negative, not zero: without the assert this returns free space at once rather than hanging.
        let (a, b) = (Vec3::new(0.0, 0.0, 10.0), Vec3::new(500.0, 0.0, 10.0));
        path_loss_db(
            &flat(1000.0),
            a,
            b,
            MHZ,
            Profile::Bilinear { step_m: -10.0 },
        );
    }
}
