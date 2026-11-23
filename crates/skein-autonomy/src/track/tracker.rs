//! Per-node perception (spec §6.2–6.3). A drone predicts its tracks, fuses the track reports it
//! received, associates its own detections, confirms and drops tracks, merges duplicates and
//! reports the tracks it is asked to. The ground station runs the same code on reports alone; its
//! tracks are the operator picture. Everything iterates in track-identity or source order, so the
//! result never depends on the order in which nodes are processed.
//!
//! Identity (spec §6.3, sharpened in M1b). A track's identity is *private* until this node
//! reports it; a track adopted from a report is *public*. When a report fuses into a track, a
//! private identity yields to the report's; between two public identities the lower wins. A
//! report matches the local track of the same identity only inside `identity_gate`; outside it
//! the identity names a different object at the reporter, so the report is associated by position
//! alone and never renames a track to an identity another local track already holds; a report
//! that starts a track under such a colliding identity gets a fresh identity from this node.

use crate::track::assign::assign;
use crate::track::fusion::covariance_intersection;
use crate::track::kf::{self, Estimate};
use serde::{Deserialize, Serialize};
use skein_model::linalg;
use skein_model::msg::{Dest, GROUND_STATION, Message, NodeId, Payload, TrackId, TrackReport};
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
    /// Whether other nodes may know this identity: adopted from a report, or reported by this node.
    pub public: bool,
    /// The tick of the measurement the track started from at this node: this node's own first
    /// detection, or the reporter's measurement tick for a track born from a report.
    pub born: u64,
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
            public: true,
            born: meas_tick,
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
    /// Identity changes during the latest step, in order: `(old, new)`.
    renames: Vec<(TrackId, TrackId)>,
    /// Report fusions and report-born tracks during the latest step: the source and the identity
    /// of the track it fused into, or was born under, as of the end of the step.
    fused: Vec<(NodeId, TrackId)>,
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
            renames: Vec::new(),
            fused: Vec::new(),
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

    /// Identity changes during the latest step, in order: `(old, new)`. Following them from an
    /// identity held before the step leads to its identity after the step.
    pub fn renames(&self) -> &[(TrackId, TrackId)] {
        &self.renames
    }

    /// Report fusions and report-born tracks during the latest step: `(source, identity of the
    /// track it fused into or was born under)`.
    pub fn fused(&self) -> &[(NodeId, TrackId)] {
        &self.fused
    }

    /// One tick for a drone: predict, fuse received reports, associate own detections, confirm
    /// or delete tentative tracks, start new ones, drop stale tracks and merge duplicates.
    pub fn step_drone(&mut self, view: &LocalView<'_>) {
        self.step_drone_told(view, None);
    }

    /// `step_drone`, with one report more than the inbox's: `told`, the station's report of the track of the slot its
    /// assignment gives this drone (the central comparison arm, `central.rs`), made on the tick beside it. It is fused
    /// as a teammate's report is, from source 0, so the fusion log names the track it fused into or started.
    pub fn step_drone_told(&mut self, view: &LocalView<'_>, told: Option<(&TrackReport, u64)>) {
        let p = view.tracking;
        self.renames.clear();
        self.fused.clear();
        self.advance(view.tick, view.dt, p);
        self.ingest_reports(view.inbox, told, view.tick, view.dt, view.id, p);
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
        self.renames.clear();
        self.fused.clear();
        self.advance(view.tick, view.dt, p);
        self.ingest_reports(view.inbox, None, view.tick, view.dt, GROUND_STATION, p);
        self.drop_stale(view.tick, TrackingParams::ticks(p.station_drop_s, view.dt));
        self.merge_duplicates(p);
    }

    /// On this drone's 2 Hz phase, report every confirmed track that `wanted` accepts and that one
    /// of this drone's own detections updated since its previous report round (spec §6.3). A
    /// reported identity becomes public.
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
        for t in &mut self.tracks {
            let fresh = t.own_tick.is_some_and(|k| k > self.last_report_tick);
            if t.is_confirmed() && fresh && wanted(t) {
                t.public = true;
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

    /// Fuse every received track report, one source at a time in ascending source order: the inbox's, and `told`, a
    /// report with the tick it was sent on (`step_drone_told`). A report that is not `usable` is dropped here, so it can
    /// neither start nor touch a track.
    fn ingest_reports(
        &mut self,
        inbox: &[Message],
        told: Option<(&TrackReport, u64)>,
        tick: u64,
        dt: f64,
        node: NodeId,
        p: &TrackingParams,
    ) {
        let received = |r: &TrackReport, sent_tick: u64| Received {
            source: r.source,
            id: r.id,
            est: kf::predict(
                &Estimate {
                    x: r.state,
                    p: r.cov,
                },
                p.process_noise,
                tick.saturating_sub(sent_tick) as f64 * dt,
            ),
            meas_tick: r.meas_tick,
        };
        let mut reports: Vec<Received> = inbox
            .iter()
            .filter_map(|msg| match &msg.payload {
                Payload::TrackReport(r) if usable(r) => Some(received(r, msg.sent_tick)),
                _ => None,
            })
            .chain(
                told.filter(|(r, _)| usable(r))
                    .map(|(r, sent_tick)| received(r, sent_tick)),
            )
            .collect();
        reports.sort_by(|a, b| a.source.cmp(&b.source).then(a.id.cmp(&b.id)));
        // A relayed duplicate (M2) must not create a second track with the same identity.
        reports.dedup_by(|a, b| a.source == b.source && a.id == b.id);
        let mut start = 0;
        while start < reports.len() {
            let source = reports[start].source;
            let len = reports[start..].partition_point(|r| r.source == source);
            self.ingest_source(&reports[start..start + len], node, p);
            start += len;
        }
    }

    /// Reports from one source: identity matches inside `identity_gate` first, then gated global
    /// nearest neighbour on position; each report left over starts a confirmed track under the
    /// reporter's identity, or under a fresh identity when a local track already holds that one.
    fn ingest_source(&mut self, reports: &[Received], node: NodeId, p: &TrackingParams) {
        let mut taken = vec![false; self.tracks.len()];
        let mut pending = Vec::new();
        for (i, r) in reports.iter().enumerate() {
            match self.tracks.binary_search_by(|t| t.id.cmp(&r.id)) {
                Ok(k)
                    if !taken[k]
                        && position_distance2(&self.tracks[k].est, &r.est)
                            .is_none_or(|d2| d2 <= p.identity_gate) =>
                {
                    taken[k] = true;
                    self.fuse(k, r);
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
        let mut born = Vec::new();
        for (a, pick) in pairs.iter().enumerate() {
            let r = &reports[pending[a]];
            match pick {
                Some(b) => self.fuse(free[*b], r),
                None => born.push(pending[a]),
            }
        }
        for i in born {
            let r = &reports[i];
            let id = if self.holds(r.id) {
                self.fresh_id(node)
            } else {
                r.id
            };
            self.tracks.push(Track {
                public: id == r.id,
                ..Track::confirmed(id, r.est, r.meas_tick)
            });
            self.fused.push((r.source, id));
        }
        self.tracks.sort_by(|a, b| a.id.cmp(&b.id));
    }

    /// Whether some local track holds identity `id`.
    fn holds(&self, id: TrackId) -> bool {
        self.tracks.iter().any(|t| t.id == id)
    }

    fn fresh_id(&mut self, node: NodeId) -> TrackId {
        let id = TrackId {
            origin: node,
            seq: self.next_seq,
        };
        self.next_seq += 1;
        id
    }

    /// Fuse a report into track `k`. When Covariance Intersection fails the report contributes
    /// nothing, so the track keeps its estimate, measurement tick, identity and status. Otherwise
    /// the track takes the report's identity when its own is private, or the lower of the two
    /// when both are public, unless another local track already holds the report's identity.
    fn fuse(&mut self, k: usize, r: &Received) {
        let Some(f) = covariance_intersection(&self.tracks[k].est, &r.est) else {
            return;
        };
        let old = self.tracks[k].id;
        let new = if self.tracks[k].public {
            old.min(r.id)
        } else {
            r.id
        };
        let new = if new != old && self.holds(new) {
            old
        } else {
            new
        };
        let t = &mut self.tracks[k];
        t.est = f.est;
        t.meas_tick = t.meas_tick.max(r.meas_tick);
        t.status = TrackStatus::Confirmed;
        if new != old {
            t.id = new;
            t.public = true;
            self.rename(old, new);
        }
        self.fused.push((r.source, new));
    }

    /// Record that identity `old` is now `new`, following it in this step's fusion log.
    fn rename(&mut self, old: TrackId, new: TrackId) {
        self.renames.push((old, new));
        for f in &mut self.fused {
            if f.1 == old {
                f.1 = new;
            }
        }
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

    /// Start a tentative track with a private identity for every detection no track took: its
    /// first sensing opportunity and its first hit.
    fn births(
        &mut self,
        dets: &[Detection],
        used: &[bool],
        node: NodeId,
        tick: u64,
        p: &TrackingParams,
    ) {
        for (det, _) in dets.iter().zip(used).filter(|(_, u)| !**u) {
            let id = self.fresh_id(node);
            self.tracks.push(Track {
                id,
                status: TrackStatus::Tentative,
                est: kf::initiate(det.pos, &det.cov, p.initial_speed_sd),
                meas_tick: tick,
                own_tick: Some(tick),
                nis: 0.0,
                public: false,
                born: tick,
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
    /// survivor takes the public identity when exactly one of the two is public, and the lower
    /// identity otherwise (spec §6.3).
    fn merge_duplicates(&mut self, p: &TrackingParams) {
        'scan: loop {
            for i in 0..self.tracks.len() {
                for j in (i + 1)..self.tracks.len() {
                    if same_object(&self.tracks[i].est, &self.tracks[j].est, p.merge_gate) {
                        let gone = self.tracks.remove(j);
                        let keep_old = self.tracks[i].id;
                        let survivor = if gone.public && !self.tracks[i].public {
                            gone.id
                        } else {
                            keep_old
                        };
                        merge_into(&mut self.tracks[i], &gone);
                        if survivor != keep_old {
                            self.tracks[i].id = survivor;
                            self.tracks[i].public = true;
                            self.rename(keep_old, survivor);
                            self.tracks.sort_by(|a, b| a.id.cmp(&b.id));
                        } else {
                            self.rename(gone.id, keep_old);
                        }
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

/// Fold a duplicate into the track that survives. When Covariance Intersection fails the
/// duplicate contributes nothing: the survivor keeps its estimate, measurement ticks, status and
/// confirmation history.
fn merge_into(keep: &mut Track, gone: &Track) {
    let Some(f) = covariance_intersection(&keep.est, &gone.est) else {
        return;
    };
    keep.est = f.est;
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

    fn est(e: f64) -> Estimate {
        Estimate {
            x: [e, 1000.0, 10.0, 0.0],
            p: linalg::diag([16.0, 16.0, 9.0, 9.0]),
        }
    }

    // Controller ruling R17 (final review): when Covariance Intersection fails, the report
    // contributes nothing, so the track must not look refreshed, renamed or confirmed by it.
    #[test]
    fn a_failed_intersection_leaves_the_track_untouched() {
        let mut p = Perception::default();
        p.tracks.push(Track {
            status: TrackStatus::Tentative,
            ..Track::confirmed(TrackId { origin: 7, seq: 3 }, est(1000.0), 10)
        });
        let before = p.tracks[0].clone();
        // A lower identity, a later measurement and a covariance CI cannot use.
        let r = Received {
            source: 2,
            id: TrackId { origin: 1, seq: 0 },
            est: Estimate {
                x: before.est.x,
                p: [[f64::NAN; 4]; 4],
            },
            meas_tick: 20,
        };
        assert!(covariance_intersection(&before.est, &r.est).is_none());
        p.fuse(0, &r);
        assert_eq!(p.tracks[0], before);
        assert!(p.renames().is_empty() && p.fused().is_empty());
    }

    // Carried forward from M1a: merging a duplicate fails closed like report fusion does.
    #[test]
    fn a_failed_merge_leaves_the_survivor_untouched() {
        let mut keep = Track {
            status: TrackStatus::Tentative,
            own_tick: Some(10),
            hits: 0b1,
            opportunities: 1,
            ..Track::confirmed(TrackId { origin: 1, seq: 0 }, est(1000.0), 10)
        };
        let before = keep.clone();
        let gone = Track {
            est: Estimate {
                x: est(1000.0).x,
                p: [[f64::NAN; 4]; 4],
            },
            own_tick: Some(20),
            hits: 0b110,
            opportunities: 3,
            ..Track::confirmed(TrackId { origin: 1, seq: 1 }, est(1000.0), 20)
        };
        merge_into(&mut keep, &gone);
        assert_eq!(keep, before);
        // With a usable duplicate the merge refreshes the survivor as before.
        let good = Track {
            own_tick: Some(20),
            ..Track::confirmed(TrackId { origin: 1, seq: 1 }, est(1001.0), 20)
        };
        merge_into(&mut keep, &good);
        assert_eq!(
            (keep.meas_tick, keep.own_tick, keep.status),
            (20, Some(20), TrackStatus::Confirmed)
        );
    }
}
