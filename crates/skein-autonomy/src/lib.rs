//! Decision logic for drones and the ground station.
//!
//! This crate depends only on `skein-model`, so it cannot name world truth. Everything a
//! decision uses arrives through a `LocalView` or a `StationView`.
