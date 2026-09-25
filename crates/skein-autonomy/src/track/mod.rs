//! Perception: per-drone tracking (spec §6.2) and track-to-track fusion (§6.3).

pub mod assign;
pub mod fusion;
pub mod kf;
pub mod tracker;

pub use tracker::{Perception, Role, Track, TrackStatus};
