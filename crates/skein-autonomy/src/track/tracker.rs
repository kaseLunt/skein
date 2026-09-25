//! Per-node perception (spec §6.2–6.3). A drone predicts its tracks, fuses the track reports it
//! received, associates its own detections, confirms and drops tracks, merges duplicates and
//! reports the tracks it observes. The ground station runs the same code on reports alone; its
//! tracks are the operator picture. Everything iterates in track-identity or source order, so the
//! result never depends on the order in which nodes are processed.

use crate::track::assign::assign;
use crate::track::fusion::covariance_intersection;
use crate::track::kf::{self, Estimate};
use serde::{Deserialize, Serialize};
use skein_model::linalg;
use skein_model::msg::{Dest, Message, NodeId, Payload, TrackId, TrackReport};
use skein_model::params::TrackingParams;
use skein_model::sensor::{Detection, observable};
use skein_model::view::{LocalView, Outgoing, StationView};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum TrackStatus {
    Tentative,
    Confirmed,
}

/// Where a `Perception` runs: drones track their own detections; the ground station only fuses.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Role {
    Drone,
    Station,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Track {
    pub id: TrackId,
    pub status: TrackStatus,
    /// The estimate at the node's current tick.
    pub est: Estimate,
    /// The latest tick of a measurement that contributed, own or reported.
    pub meas_tick: u64,
    /// The latest tick one of this node's own detections updated the track.
    pub own_tick: Option<u64>,
    /// Normalized innovation squared of the latest own update (spec §6.2).
    pub nis: f64,
    /// Tentative tracks: detections among sensing opportunities, newest in bit 0.
    hits: u8,
    /// Tentative tracks: sensing opportunities since birth, saturating.
    opportunities: u8,
}

impl Track {
    /// A confirmed track that this node did not observe itself, e.g. one adopted from a report.
    pub fn confirmed(id: TrackId, est: Estimate, meas_tick: u64) -> Self {
        Self {
            id,
            status: TrackStatus::Confirmed,
            est,
            meas_tick,
            own_tick: None,
            nis: 0.0,
            hits: 0,
            opportunities: 0,
        }
    }

    pub fn is_confirmed(&self) -> bool {
        self.status == TrackStatus::Confirmed
    }
}

/// A report received this tick, predicted to the receiver's tick.
struct Received {
    source: NodeId,
    id: TrackId,
    est: Estimate,
    meas_tick: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Perception {
    role: Role,
    /// Tracks in identity order.
    tracks: Vec<Track>,
    next_seq: u32,
    /// The tick the tracks are predicted to.
    tick: u64,
    /// The tick of this drone's previous report round (0 before the first).
    last_report_tick: u64,
}

/// The ground station's perception.
impl Default for Perception {
    fn default() -> Self {
        Self::new(Role::Station)
    }
}

impl Perception {
    pub fn new(role: Role) -> Self {
        Self {
            role,
            tracks: Vec::new(),
            next_seq: 0,
            tick: 0,
            last_report_tick: 0,
        }
    }

    pub fn role(&self) -> Role {
        self.role
    }

    /// Tracks in identity order.
    pub fn tracks(&self) -> &[Track] {
        &self.tracks
    }

    pub fn track(&self, id: TrackId) -> Option<&Track> {
        self.tracks
            .binary_search_by(|t| t.id.cmp(&id))
            .ok()
            .map(|i| &self.tracks[i])
    }

    /// One tick for a drone: predict, fuse received reports, associate own detections, confirm
    /// or delete tentative tracks, start new ones, drop stale tracks and merge duplicates.
    pub fn step_drone(&mut self, view: &LocalView<'_>) {
        let p = view.tracking;
        self.advance(view.tick, view.dt, p);
        self.ingest_reports(view.inbox, view.tick, view.dt, p);
        let (updated, used) = self.ingest_detections(view.observations, view.tick, p);
        self.lifecycle(view, &updated);
        self.births(view.observations, &used, view.id, view.tick, p);
        self.drop_stale(view.tick, TrackingParams::ticks(p.drone_drop_s, view.dt));
        self.merge_duplicates(p);
    }

    /// One tick for the ground station: predict, fuse received reports, drop stale tracks and
    /// merge duplicates.
    pub fn step_station(&mut self, view: &StationView<'_>) {
        let p = view.tracking;
        self.advance(view.tick, view.dt, p);
        self.ingest_reports(view.inbox, view.tick, view.dt, p);
        self.drop_stale(view.tick, TrackingParams::ticks(p.station_drop_s, view.dt));
        self.merge_duplicates(p);
    }

    /// On this drone's 2 Hz phase, report every confirmed track that `wanted` accepts and that one
    /// of this drone's own detections updated since its previous report round (spec §6.3).
    pub fn reports(
        &mut self,
        view: &LocalView<'_>,
        wanted: impl Fn(&Track) -> bool,
        out: &mut Vec<Outgoing>,
    ) {
        let period = view.tracking.report_period_ticks(view.dt);
        if !(view.tick + u64::from(view.id)).is_multiple_of(period) {
            return;
        }
        for t in &self.tracks {
            let fresh = t.own_tick.is_some_and(|k| k > self.last_report_tick);
            if t.is_confirmed() && fresh && wanted(t) {
                out.push(Outgoing {
                    to: Dest::Broadcast,
                    payload: Payload::TrackReport(TrackReport {
                        id: t.id,
                        state: t.est.x,
                        cov: t.est.p,
                        meas_tick: t.meas_tick,
                        source: view.id,
                    }),
                });
            }
        }
        self.last_report_tick = view.tick;
    }

    /// Predict every track to `tick`.
    fn advance(&mut self, tick: u64, dt: f64, p: &TrackingParams) {
        let span = tick.saturating_sub(self.tick) as f64 * dt;
        if span > 0.0 {
            for t in &mut self.tracks {
                t.est = kf::predict(&t.est, p.process_noise, span);
            }
        }
        self.tick = tick;
    }

    /// Fuse every received track report, one source at a time in ascending source order. A
    /// report that is not `usable` is dropped here, so it can neither start nor touch a track.
    fn ingest_reports(&mut self, inbox: &[Message], tick: u64, dt: f64, p: &TrackingParams) {
        let mut reports: Vec<Received> = inbox
            .iter()
            .filter_map(|msg| match &msg.payload {
                Payload::TrackReport(r) if usable(r) => Some(Received {
                    source: r.source,
                    id: r.id,
                    est: kf::predict(
                        &Estimate {
                            x: r.state,
                            p: r.cov,
                        },
                        p.process_noise,
                        tick.saturating_sub(msg.sent_tick) as f64 * dt,
                    ),
                    meas_tick: r.meas_tick,
                }),
                _ => None,
            })
            .collect();
        reports.sort_by(|a, b| a.source.cmp(&b.source).then(a.id.cmp(&b.id)));
        // A relayed duplicate (M2) must not create a second track with the same identity.
        reports.dedup_by(|a, b| a.source == b.source && a.id == b.id);
        let mut start = 0;
        while start < reports.len() {
            let source = reports[start].source;
            let len = reports[start..].partition_point(|r| r.source == source);
            self.ingest_source(&reports[start..start + len], p);
            start += len;
        }
    }

    /// Reports from one source: identity matches first, then gated global nearest neighbour on
    /// position; each report left over starts a confirmed track under the reporter's identity.
    fn ingest_source(&mut self, reports: &[Received], p: &TrackingParams) {
        let mut taken = vec![false; self.tracks.len()];
        let mut pending = Vec::new();
        for (i, r) in reports.iter().enumerate() {
            match self.tracks.binary_search_by(|t| t.id.cmp(&r.id)) {
                Ok(k) if !taken[k] => {
                    taken[k] = true;
                    fuse_into(&mut self.tracks[k], r);
                }
                _ => pending.push(i),
            }
        }
        let free: Vec<usize> = (0..self.tracks.len()).filter(|&k| !taken[k]).collect();
        let tracks = &self.tracks;
        let pairs = assign(pending.len(), free.len(), |a, b| {
            position_distance2(&tracks[free[b]].est, &reports[pending[a]].est)
                .filter(|&d2| d2 <= p.gate)
        });
        for (a, pick) in pairs.iter().enumerate() {
            let r = &reports[pending[a]];
            match pick {
                Some(b) => fuse_into(&mut self.tracks[free[*b]], r),
                None => self.tracks.push(Track::confirmed(r.id, r.est, r.meas_tick)),
            }
        }
        self.tracks.sort_by(|a, b| a.id.cmp(&b.id));
    }

    /// Associate this tick's detections with tracks (gated global nearest neighbour) and update
    /// the matched tracks. Returns which tracks were updated and which detections were used.
    fn ingest_detections(
        &mut self,
        dets: &[Detection],
        tick: u64,
        p: &TrackingParams,
    ) -> (Vec<bool>, Vec<bool>) {
        let mut updated = vec![false; self.tracks.len()];
        let mut used = vec![false; dets.len()];
        // Confirmed tracks choose first, so a new track's wide gate cannot take a detection that
        // an established track explains.
        for confirmed in [true, false] {
            let rows: Vec<usize> = (0..self.tracks.len())
                .filter(|&t| self.tracks[t].is_confirmed() == confirmed)
                .collect();
            let cols: Vec<usize> = (0..dets.len()).filter(|&d| !used[d]).collect();
            let tracks = &self.tracks;
            let pairs = assign(rows.len(), cols.len(), |a, b| {
                let det = &dets[cols[b]];
                kf::innovation(&tracks[rows[a]].est, det.pos, &det.cov)
                    .map(|inn| inn.d2)
                    .filter(|&d2| d2 <= p.gate)
            });
            for (a, pick) in pairs.iter().enumerate() {
                let Some(b) = *pick else { continue };
                let (t, d) = (rows[a], cols[b]);
                if let Some((est, nis)) = kf::update(&self.tracks[t].est, dets[d].pos, &dets[d].cov)
                {
                    let track = &mut self.tracks[t];
                    track.est = est;
                    track.nis = nis;
                    track.meas_tick = tick;
                    track.own_tick = Some(tick);
                    updated[t] = true;
                    used[d] = true;
                }
            }
        }
        (updated, used)
    }

    /// Confirm or delete tentative tracks. A sensing opportunity is a tick on which this drone
    /// detected the track, or on which the track's predicted position is inside this drone's
    /// field of regard with terrain line of sight on the public map.
    fn lifecycle(&mut self, view: &LocalView<'_>, updated: &[bool]) {
        let p = view.tracking;
        let window = (1u16 << p.confirm_window) - 1;
        let mut keep = vec![true; self.tracks.len()];
        for (k, t) in self.tracks.iter_mut().enumerate() {
            if t.is_confirmed() {
                continue;
            }
            let hit = updated[k];
            if !hit
                && observable(view.sensor, view.map.terrain, view.nav.pos, t.est.pos()).is_none()
            {
                continue;
            }
            t.hits = (t.hits << 1) | u8::from(hit);
            t.opportunities = t.opportunities.saturating_add(1);
            if (u16::from(t.hits) & window).count_ones() >= u32::from(p.confirm_hits) {
                t.status = TrackStatus::Confirmed;
            } else if t.opportunities >= p.confirm_window {
                keep[k] = false;
            }
        }
        let mut flags = keep.into_iter();
        self.tracks.retain(|_| flags.next().unwrap_or(true));
    }

    /// Start a tentative track for every detection no track took: its first sensing opportunity
    /// and its first hit.
    fn births(
        &mut self,
        dets: &[Detection],
        used: &[bool],
        node: NodeId,
        tick: u64,
        p: &TrackingParams,
    ) {
        for (det, _) in dets.iter().zip(used).filter(|(_, u)| !**u) {
            let id = TrackId {
                origin: node,
                seq: self.next_seq,
            };
            self.next_seq += 1;
            self.tracks.push(Track {
                id,
                status: TrackStatus::Tentative,
                est: kf::initiate(det.pos, &det.cov, p.initial_speed_sd),
                meas_tick: tick,
                own_tick: Some(tick),
                nis: 0.0,
                hits: 1,
                opportunities: 1,
            });
        }
        self.tracks.sort_by(|a, b| a.id.cmp(&b.id));
    }

    fn drop_stale(&mut self, tick: u64, after: u64) {
        self.tracks
            .retain(|t| tick.saturating_sub(t.meas_tick) <= after);
    }

    /// Merge pairs of tracks whose full states agree within `merge_gate` (4-dof chi-square). The
    /// lower identity survives (spec §6.3).
    fn merge_duplicates(&mut self, p: &TrackingParams) {
        'scan: loop {
            for i in 0..self.tracks.len() {
                for j in (i + 1)..self.tracks.len() {
                    if same_object(&self.tracks[i].est, &self.tracks[j].est, p.merge_gate) {
                        let gone = self.tracks.remove(j);
                        merge_into(&mut self.tracks[i], &gone);
                        continue 'scan;
                    }
                }
            }
            break;
        }
    }
}

/// Squared Mahalanobis distance between two position estimates, `S = Pa + Pb`.
fn position_distance2(a: &Estimate, b: &Estimate) -> Option<f64> {
    let d = [b.x[0] - a.x[0], b.x[1] - a.x[1]];
    linalg::mahalanobis2(&d, &linalg::add(&a.pos_cov(), &b.pos_cov()))
}

/// Whether two estimates' full states agree within `gate`, with `S = Pa + Pb`. The full distance
/// is at least `|Δp|² / trace(S_pos)`, which rejects most pairs without a factorization.
fn same_object(a: &Estimate, b: &Estimate, gate: f64) -> bool {
    let (de, dn) = (b.x[0] - a.x[0], b.x[1] - a.x[1]);
    let pos_trace = a.p[0][0] + a.p[1][1] + b.p[0][0] + b.p[1][1];
    if de * de + dn * dn > gate * pos_trace {
        return false;
    }
    let d = linalg::vec_sub(&b.x, &a.x);
    linalg::mahalanobis2(&d, &linalg::add(&a.p, &b.p)).is_some_and(|d2| d2 < gate)
}

/// Whether a received report can be fused: a finite state and a finite, positive-definite
/// covariance.
fn usable(r: &TrackReport) -> bool {
    r.state.iter().all(|v| v.is_finite())
        && r.cov.iter().flatten().all(|v| v.is_finite())
        && linalg::cholesky(&r.cov).is_some()
}

/// Fuse a report into a track. When Covariance Intersection fails the report contributes
/// nothing, so the track keeps its estimate, measurement tick, identity and status.
fn fuse_into(track: &mut Track, r: &Received) {
    let Some(f) = covariance_intersection(&track.est, &r.est) else {
        return;
    };
    track.est = f.est;
    track.meas_tick = track.meas_tick.max(r.meas_tick);
    track.id = track.id.min(r.id);
    track.status = TrackStatus::Confirmed;
}

fn merge_into(keep: &mut Track, gone: &Track) {
    if let Some(f) = covariance_intersection(&keep.est, &gone.est) {
        keep.est = f.est;
    }
    keep.meas_tick = keep.meas_tick.max(gone.meas_tick);
    keep.own_tick = keep.own_tick.max(gone.own_tick);
    if gone.is_confirmed() {
        keep.status = TrackStatus::Confirmed;
    }
    keep.hits |= gone.hits;
    keep.opportunities = keep.opportunities.max(gone.opportunities);
}

#[cfg(test)]
mod tests {
    use super::*;

    // Controller ruling R17 (final review): when Covariance Intersection fails, the report
    // contributes nothing, so the track must not look refreshed, renamed or confirmed by it.
    #[test]
    fn a_failed_intersection_leaves_the_track_untouched() {
        let est = Estimate {
            x: [1000.0, 1000.0, 10.0, 0.0],
            p: linalg::diag([16.0, 16.0, 9.0, 9.0]),
        };
        let mut track = Track {
            status: TrackStatus::Tentative,
            ..Track::confirmed(TrackId { origin: 7, seq: 3 }, est, 10)
        };
        let before = track.clone();
        // A lower identity, a later measurement and a covariance CI cannot use.
        let r = Received {
            source: 2,
            id: TrackId { origin: 1, seq: 0 },
            est: Estimate {
                x: est.x,
                p: [[f64::NAN; 4]; 4],
            },
            meas_tick: 20,
        };
        assert!(covariance_intersection(&track.est, &r.est).is_none());
        fuse_into(&mut track, &r);
        assert_eq!(track, before);
    }
}
