//! A custody bid's score (spec §6.5), in one place for whoever scores it: a drone for itself in the auction
//! (`custody.rs`), and the ground station for each drone of its fleet in the central arm (`central.rs`). Both call
//! `Scoring::bid`; neither has a copy.
//!
//! `score = priority × (1 + continuity) × visibility × travel`, over the best observation point for the track's forecast
//! path. What goes in is public data, the scorer's copy of the operator's intent, one track's identity, position and
//! velocity, and where the drone is. A drone scores with its own position and its own estimate of the track; the station
//! with the drone's last reported position and its picture's.

use crate::custody::track_priority;
use crate::forecast::forecast;
use crate::observe::{ObsPoint, Planner};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::{MissionArea, MissionIntent};
use skein_model::msg::{SlotId, TrackId};
use skein_model::roads::RoadGraph;
use skein_model::view::Alternative;

/// Everything a bid is scored from but the track and the drone's position.
#[derive(Clone, Debug)]
pub struct Scoring<'a> {
    /// The fleet's drone and custody parameters, the sensor as planning assumes it, and the terrain.
    pub planner: Planner<'a>,
    pub roads: &'a RoadGraph,
    /// The scenario's mission areas.
    pub areas: &'a [MissionArea],
    /// The scorer's copy of the operator's intent.
    pub intent: &'a MissionIntent,
}

impl Scoring<'_> {
    /// How far a drone at `here` is from a track at `pos`, if it is within bidding reach (`custody.bid_radius_m`).
    pub fn reach(&self, here: Vec2, pos: Vec2) -> Option<f64> {
        let d = (pos - here).norm();
        (d <= self.planner.custody.bid_radius_m).then_some(d)
    }

    /// The priority of the track `id` at `pos`, and how many custody slots it has (`track_priority`).
    pub fn priority(&self, id: TrackId, pos: Vec2) -> (f64, u8) {
        track_priority(self.intent, self.areas, self.planner.custody, id, pos)
    }

    /// The forecast path of a track at `pos` moving at `vel` (spec §6.6).
    pub fn path(&self, pos: Vec2, vel: Vec2) -> Vec<Vec2> {
        let mut path = Vec::new();
        forecast(
            self.roads,
            pos,
            vel,
            self.planner.custody.sample_times(),
            &mut path,
        );
        path
    }

    /// The bid of a drone at `here` for watching the track `id`, at `pos` moving at `vel`, in `slot`, when it exceeds
    /// `floor`: the best observation point and the score's breakdown. `holder`: the drone holds the slot, and its bid
    /// carries the continuity bonus.
    #[allow(
        clippy::too_many_arguments,
        reason = "a track's three fields and a drone's one, kept apart so that either scorer passes its own"
    )]
    pub fn bid(
        &self,
        here: Vec3,
        id: TrackId,
        pos: Vec2,
        vel: Vec2,
        slot: SlotId,
        floor: f64,
        holder: bool,
    ) -> Option<(ObsPoint, Alternative)> {
        let (priority, _) = self.priority(id, pos);
        let continuity = if holder {
            self.planner.custody.continuity
        } else {
            0.0
        };
        let scale = priority * (1.0 + continuity);
        let path = self.path(pos, vel);
        let (point, visibility, travel) = self.planner.best_point(here, &path, floor / scale)?;
        Some((
            point,
            Alternative::Hold {
                slot,
                priority,
                visibility,
                travel,
                continuity,
                score: scale * visibility * travel,
            },
        ))
    }
}
