//! State hashing (`digest`) and delta-compressed binary snapshots (`snapshot`, `load_snapshot`).

use super::{Sim, SimError, SimState};
use crate::snapshot::{self, Grid};
use serde::{Deserialize, Serialize};
use skein_autonomy::CustodyBrain;

/// Snapshot wire-format version. Increment whenever `SimState` or snapshot encoding changes.
pub(super) const SNAPSHOT_FORMAT: u32 = 13;

/// A snapshot's bytes: the fields of `SnapshotHeader`, then those of `SnapshotBody`, which
/// `load_snapshot` reads in that order.
#[derive(Serialize)]
pub(super) struct SnapshotRef<'a> {
    pub(super) format: u32,
    pub(super) scenario: &'a str,
    pub(super) drones: u32,
    pub(super) vehicles: u32,
    /// The custody drones' coverage grids in drone order (`snapshot::encode`); `state` holds them
    /// empty.
    pub(super) coverage: &'a [Grid],
    pub(super) state: &'a SimState,
}

/// The fields every snapshot format so far begins with, read and checked before the rest so that
/// a snapshot of another format or world is refused as such.
#[derive(Deserialize)]
struct SnapshotHeader {
    format: u32,
    scenario: String,
    drones: u32,
    vehicles: u32,
}

/// The rest of a snapshot, after its header.
#[derive(Deserialize)]
struct SnapshotBody {
    coverage: Vec<Grid>,
    state: SimState,
}

impl Sim {
    /// BLAKE3 digest of the complete simulation state.
    pub fn digest(&self) -> [u8; 32] {
        let bytes = postcard::to_allocvec(&self.state).expect("simulation state always serializes");
        *blake3::hash(&bytes).as_bytes()
    }

    pub fn digest_hex(&self) -> String {
        blake3::Hash::from(self.digest()).to_hex().to_string()
    }

    /// The state, restorable by `load_snapshot`. Unlike the digest's canonical bytes, it keeps the
    /// coverage grids apart, each after the first as the cells that differ from the one before
    /// (`snapshot::encode`).
    pub fn snapshot(&self) -> Vec<u8> {
        let sc = &self.bundle.scenario;
        let mut state = self.state.clone();
        let grids: Vec<Vec<u32>> = state
            .drones
            .iter_mut()
            .filter_map(|d| d.brain.custody_mut())
            .map(CustodyBrain::take_coverage_cells)
            .collect();
        postcard::to_allocvec(&SnapshotRef {
            format: SNAPSHOT_FORMAT,
            scenario: &sc.name,
            drones: sc.fleet.count(),
            vehicles: sc.vehicles.count,
            coverage: &snapshot::encode(&grids),
            state: &state,
        })
        .expect("snapshot always serializes")
    }

    pub fn load_snapshot(&mut self, bytes: &[u8]) -> Result<(), SimError> {
        let unreadable =
            |e: postcard::Error| SimError::Snapshot(format!("unreadable snapshot: {e}"));
        let (head, rest) =
            postcard::take_from_bytes::<SnapshotHeader>(bytes).map_err(unreadable)?;
        if head.format != SNAPSHOT_FORMAT {
            return Err(SimError::Snapshot(format!(
                "snapshot format {} is not supported (expected {SNAPSHOT_FORMAT})",
                head.format
            )));
        }
        let sc = &self.bundle.scenario;
        let foreign = || {
            SimError::Snapshot(format!(
                "snapshot is for \"{}\" with {} drones and {} vehicles, not \"{}\" with {} and {}",
                head.scenario,
                head.drones,
                head.vehicles,
                sc.name,
                sc.fleet.count(),
                sc.vehicles.count
            ))
        };
        if head.scenario != sc.name
            || head.drones != sc.fleet.count()
            || head.vehicles != sc.vehicles.count
        {
            return Err(foreign());
        }
        let body: SnapshotBody = postcard::from_bytes(rest).map_err(unreadable)?;
        if body.state.drones.len() != sc.fleet.count() as usize
            || body.state.vehicles.len() != sc.vehicles.count as usize
        {
            return Err(foreign());
        }
        if body.state.next_seq.len() != sc.fleet.count() as usize + 1 {
            return Err(SimError::Snapshot(format!(
                "corrupt state: {} sequence counters for {} nodes",
                body.state.next_seq.len(),
                sc.fleet.count() + 1
            )));
        }
        // A world's ideal and radio arms share its name and sizes, so the header passes either.
        match body.state.channel.radio() {
            Some(_) if sc.channel.is_ideal() => {
                return Err(SimError::Snapshot(
                    "snapshot is for another channel: radio, not ideal".into(),
                ));
            }
            None if !sc.channel.is_ideal() => {
                return Err(SimError::Snapshot(
                    "snapshot is for another channel: ideal, not radio".into(),
                ));
            }
            Some(c) if !c.links().fits(sc.fleet.count() as usize + 1) => {
                return Err(SimError::Snapshot(
                    "corrupt state: the link cache does not fit the fleet".into(),
                ));
            }
            _ => {}
        }
        // Count the grids before building any: `decode` copies a grid for every patch.
        let custody = body
            .state
            .drones
            .iter()
            .filter(|d| d.brain.custody().is_some())
            .count();
        if body.coverage.len() != custody {
            return Err(SimError::Snapshot(format!(
                "corrupt coverage: {} grids for {custody} custody drones",
                body.coverage.len()
            )));
        }
        if let Some(c) = body.state.channel.radio() {
            c.jamming
                .validate(
                    sc,
                    &self.bundle.terrain,
                    sc.fleet.count() as usize + 1,
                    body.state.tick,
                )
                .map_err(SimError::Snapshot)?;
        }
        let grids = snapshot::decode(body.coverage, self.mission.grid.len())
            .map_err(|e| SimError::Snapshot(format!("corrupt coverage: {e}")))?;
        let mut state = body.state;
        let brains = state.drones.iter_mut().filter_map(|d| {
            let id = d.id;
            d.brain.custody_mut().map(|b| (id, b))
        });
        for ((id, b), cells) in brains.zip(grids) {
            b.restore_coverage_cells(&self.mission.grid, cells)
                .map_err(|_| {
                    SimError::Snapshot(format!(
                        "corrupt coverage: drone {id}'s grid is already in the state"
                    ))
                })?;
        }
        self.state = state;
        for inbox in &mut self.scratch.inboxes {
            inbox.clear();
        }
        for list in &mut self.scratch.observations {
            list.clear();
        }
        self.events.clear();
        #[cfg(test)]
        self.unfiltered.clear();
        #[cfg(test)]
        self.unfiltered_guards.clear();
        self.rebuild_event_tracker();
        self.restore_radio_scratch(false);
        Ok(())
    }
}
