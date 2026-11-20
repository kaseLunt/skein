//! The Skein simulation engine: world truth, physics, the channel, the tick loop and frames.

pub mod channel;
pub mod evaluator;
pub mod export;
pub mod frame;
pub mod handoff;
pub mod interference;
pub mod jamming;
mod jamming_evidence;
pub mod kinematics;
pub mod links;
pub mod query;
pub mod radio_view;
pub mod scenario;
pub mod sensing;
pub mod sim;
pub mod snapshot;
pub mod testworld;
pub mod vehicles;

pub use scenario::{Scenario, ScenarioBundle, ScenarioError};
pub use sim::{Sim, SimError};
/// The drones' heartbeat period, for tools without an autonomy dependency (`skein check-contact`).
pub use skein_autonomy::HEARTBEAT_PERIOD_TICKS;
/// How long a drone is without the station before it may climb (M2 spec §7.4), for the CLI's reading of a climb.
pub use skein_autonomy::climb::CLIMB_AFTER_TICKS;
/// Reconnected (M2 spec §7.2): heard, with a `heard_station` within 10 s; the station's own reading, for the CLI.
pub use skein_autonomy::release::reconnected;
/// Who holds an intent version, the station's receipt (`Sim::receipt`).
pub use skein_autonomy::station::Receipt;

/// Engine version reported to the UI and recorded with sessions.
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");
/// Simulation ticks per second.
pub const TICK_HZ: u32 = 10;
/// Seconds per tick.
pub const DT: f64 = 0.1;
