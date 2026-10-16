//! Receiver noise plus environmental barrage interference (M2 spec §6).
//!
//! The caller resolves source antenna positions, selects active sources in stable source order,
//! and calls `ni_by_node` once at step 4, before relinking. Schedules, live source identity and the
//! optional staggered path-loss cache belong to the caller. Neither these sources nor their true
//! positions are part of a drone's view.
//!
//! All positions are world ENU antenna coordinates in metres, with absolute terrain-frame height.
//! The loss callback supplies the unculled terrain loss from `radio::link_loss_db` (or its cached
//! value), not `links::pair_loss`, whose cull is specific to ordinary radio links. A persistent
//! staggered cache must be snapshot state. Point queries for Truth and evaluation may use fresh loss.

use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::msg::NodeId;
use skein_model::radio::RadioParams;

/// Both radios receive a 5 MHz channel (M2 spec §3.3). Independent of the source's bandwidth.
pub const RX_BANDWIDTH_MHZ: f64 = 5.0;

/// One already-active source, with its antenna height resolved by the caller. The default source
/// site is 2 m AGL (§6.1); convert that to world height before constructing this value. IDs and
/// on/off windows belong to the scenario or exercise state that owns this source.
///
/// Validate at scenario/input ingestion, before passing sources to the evaluators. The model covers
/// a barrage band containing the receive channel; narrower bands are outside that model.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct InterferenceSource {
    pub pos: Vec3,
    /// Transmitter power before antenna gain, W, in (0, 100].
    pub power_w: f64,
    /// Source antenna gain, dBi.
    pub gain_dbi: f64,
    /// Barrage bandwidth, MHz, at least `RX_BANDWIDTH_MHZ`.
    pub bandwidth_mhz: f64,
}

impl InterferenceSource {
    /// The §6.1 defaults at an already-resolved antenna position: 10 W, 3 dBi, 80 MHz.
    pub fn new(pos: Vec3) -> Self {
        Self {
            pos,
            power_w: 10.0,
            gain_dbi: 3.0,
            bandwidth_mhz: 80.0,
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        if ![self.pos.e, self.pos.n, self.pos.u]
            .iter()
            .all(|v| v.is_finite())
        {
            return Err("interference source antenna position must be finite".into());
        }
        if !(self.power_w.is_finite() && self.power_w > 0.0 && self.power_w <= 100.0) {
            return Err(format!(
                "interference source power_w must be in (0, 100], found {}",
                self.power_w
            ));
        }
        if !self.gain_dbi.is_finite() {
            return Err("interference source gain_dbi must be finite".into());
        }
        if !(self.bandwidth_mhz.is_finite() && self.bandwidth_mhz >= RX_BANDWIDTH_MHZ) {
            return Err(format!(
                "interference source bandwidth_mhz must be at least {RX_BANDWIDTH_MHZ}, found {}",
                self.bandwidth_mhz
            ));
        }
        Ok(())
    }

    fn in_channel_eirp_dbm(&self) -> f64 {
        10.0 * libm::log10(self.power_w) + 30.0 + self.gain_dbi
            - 10.0 * libm::log10(self.bandwidth_mhz / RX_BANDWIDTH_MHZ)
    }
}

/// Noise plus interference for every node, indexed by node ID (0 is the station). Refills `out`
/// to `pos.len()`, reusing its capacity; reserve the fleet size plus one before the tick loop.
///
/// `active` must contain validated sources in the same stable order for replay and native/WASM.
/// `pos` holds the station and then every drone's antenna position. The callback is evaluated once
/// per source per receiver. With no active source it is never called and every output is the exact
/// noise-floor bit pattern. No receiver's level is below the floor.
pub fn ni_by_node(
    radio: &RadioParams,
    active: &[InterferenceSource],
    pos: &[Vec3],
    loss_db: &dyn Fn(Vec3, Vec3) -> f64,
    out: &mut Vec<f64>,
) {
    out.clear();
    out.resize(pos.len(), radio.noise_floor_dbm);
    if active.is_empty() {
        return;
    }
    for (node, (&at, ni)) in pos.iter().zip(out.iter_mut()).enumerate() {
        *ni = ni_at(radio, active, at, radio.gain_dbi(node as NodeId), loss_db);
    }
}

/// The same quantity at a world antenna position with an explicit receiver gain, dBi. For Truth's
/// footprint use `radio.drone_gain_dbi` and terrain height plus 250 m; for evaluation use the
/// reporting receiver's antenna position and gain. A one-element active slice gives one source's
/// footprint. The caller supplies validated inputs and a deterministic, nonnegative path loss.
/// Positive infinity is also accepted as a completely attenuated path.
pub fn ni_at(
    radio: &RadioParams,
    active: &[InterferenceSource],
    at: Vec3,
    rx_gain_dbi: f64,
    loss_db: &dyn Fn(Vec3, Vec3) -> f64,
) -> f64 {
    // Start from the floor itself: the empty case must never make a dBm → mW → dBm round trip.
    let mut ni = radio.noise_floor_dbm;
    for source in active {
        let received = source.in_channel_eirp_dbm() - loss_db(source.pos, at) + rx_gain_dbi;
        ni = add_power_dbm(ni, received);
    }
    ni
}

/// Sum positive powers in a scaled domain, avoiding overflow/underflow of absolute mW for extreme
/// finite noise floors. Adding a source cannot reduce the running level; stable source order fixes
/// the rounding. Only the relative power is exponentiated, always with a nonpositive exponent.
fn add_power_dbm(a: f64, b: f64) -> f64 {
    if a == f64::INFINITY || b == f64::NEG_INFINITY {
        return a;
    }
    if b == f64::INFINITY {
        return b;
    }
    let (hi, lo) = (a.max(b), a.min(b));
    hi + 10.0 * libm::log10(1.0 + libm::pow(10.0, (lo - hi) / 10.0))
}
