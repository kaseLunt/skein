//! Decision logic for drones and the ground station.
//!
//! This crate depends only on `skein-model`, so it cannot name world truth. Everything a
//! decision uses arrives through a `LocalView` or a `StationView`.

pub mod assignment;
pub mod auction;
pub mod central;
pub mod climb;
pub mod contact;
pub mod custody;
pub mod forecast;
pub mod intent;
pub mod ledger;
pub mod observe;
pub mod patrol;
pub mod radio;
pub mod release;
pub mod resolve;
pub mod score;
pub mod search;
pub mod station;
pub mod track;

pub use custody::{CustodyBrain, Duty};
pub use patrol::{ARRIVAL_RADIUS_M, EDGE_MARGIN_M, HEARTBEAT_PERIOD_TICKS, PatrolBrain};
pub use station::{FleetEntry, StationBrain};
pub use track::{Perception, Role, Track, TrackStatus};

use skein_model::view::{Intents, LocalView};

/// A drone decision policy, called once per tick with the drone's local view.
pub trait DroneAutonomy {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents);
}
