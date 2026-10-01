//! Render frames: struct-of-arrays `f32` buffers for the UI. The strides are a contract with
//! `web/src/transport/frame.ts`. Frames are presentation only and never feed back into the state.

use crate::DT;
use crate::sim::Sim;
use crate::vehicles;
use skein_autonomy::Duty;
use skein_autonomy::custody::track_priority;
use skein_autonomy::ledger::TRAIL_SAMPLES;
use skein_model::msg::TrackId;
use skein_model::view::Activity;

/// `e, n, u, heading, speed, activity` (0 idle, 1 patrol, 2 search, 3 custody, 4 handover)
pub const DRONE_STRIDE: usize = 6;
/// `e, n, u, heading, holder_origin, holder_seq` — true vehicle poses, and the operator track the
/// evaluator counts as holding each one under `CUSTODY_RULE` (−1, −1 when none). Truth: the
/// Truth lens only.
pub const VEHICLE_STRIDE: usize = 6;
/// `id, e, n, u, age_s` — the ground station's picture of its fleet: each drone's last heartbeat,
/// dead-reckoned to the current tick with the heartbeat's velocity, and the heartbeat's age.
pub const FLEET_STRIDE: usize = 5;
/// `origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s, high, slots, number` — the operator
/// picture: the ground station's tracks in identity order, with the position covariance (m²), the
/// age since the last contributing measurement (s), 1 when the operator set the track to high
/// priority, the custody slots it has (1 or 2) by the drones' own rule (`track_priority`) applied
/// to the station's intent and estimate, and its station number (M1.5 notes §2.3; exact in f32).
/// `u` is the terrain height under the track.
pub const TRACK_STRIDE: usize = 14;
/// `drone, origin, seq, kind` — custody links (spec §7.2): each drone holding a slot, and the
/// operator track it holds, in drone order. `kind` is 0 for custody and 1 while handing over
/// (make-before-break), so both links show during a handoff.
pub const LINK_STRIDE: usize = 4;
/// A custodian's own track links to the operator track nearest the custodian's estimate within
/// this distance, m; identity breaks only exact ties, since identities can collide across nodes.
pub const LINK_MATCH_M: f64 = 100.0;
/// `number, e0, n0, …, e59, n59` — each operator track's last 60 s from the ground station's
/// ledger (M1.5 notes §2.3), in the track layer's order: samples newest first, the newest at
/// `Sim::trail_tick`, NaN where there is none.
pub const TRAIL_STRIDE: usize = 1 + 2 * TRAIL_SAMPLES;

/// A decision record's activity as the drone layer codes it. The web app's one code table
/// (`ACTIVITY_CODE` in `web/src/transport/frame.ts`) is checked against these through the web
/// fixtures (`activity-codes.json`).
pub fn activity_code(a: Activity) -> u8 {
    match a {
        Activity::Idle => 0,
        Activity::Patrol => 1,
        Activity::Search => 2,
        Activity::Custody => 3,
        Activity::Handover => 4,
    }
}

impl Sim {
    pub fn write_drones(&self, out: &mut Vec<f32>) {
        out.clear();
        for d in self.drones() {
            let h = d.kin.vel.horiz();
            let speed = h.norm();
            let heading = if speed > 0.1 { h.heading() } else { 0.0 };
            out.extend_from_slice(&[
                d.kin.pos.e as f32,
                d.kin.pos.n as f32,
                d.kin.pos.u as f32,
                heading as f32,
                speed as f32,
                f32::from(activity_code(d.record.activity)),
            ]);
        }
    }

    pub fn write_vehicles(&self, out: &mut Vec<f32>) {
        out.clear();
        let b = self.bundle();
        let records = self.state.evaluator.vehicles();
        for (v, rec) in self.vehicles().iter().zip(records) {
            let (p, heading) = vehicles::pose(v, &b.roads, &b.terrain);
            let (origin, seq) = rec
                .holder()
                .map_or((-1.0, -1.0), |id| (id.origin as f32, id.seq as f32));
            out.extend_from_slice(&[
                p.e as f32,
                p.n as f32,
                p.u as f32,
                heading as f32,
                origin,
                seq,
            ]);
        }
    }

    pub fn write_operator_tracks(&self, out: &mut Vec<f32>) {
        out.clear();
        let now = self.tick();
        let terrain = &self.bundle().terrain;
        let custody = &self.bundle().scenario.custody;
        let intent = self.state.station.intent();
        let ledger = self.state.station.ledger();
        for t in self.operator_picture() {
            let p = t.est.pos();
            let age_s = now.saturating_sub(t.meas_tick) as f64 * DT;
            // Station knowledge: the intent it broadcasts and its own estimate, through the drones'
            // own slot rule. A drone whose estimate or intent version differs from the station's
            // can count differently (plan departure 5; identities converge in M2).
            let (_, slots) = track_priority(intent, &self.mission().areas, custody, t.id, p);
            out.extend_from_slice(&[
                t.id.origin as f32,
                t.id.seq as f32,
                p.e as f32,
                p.n as f32,
                terrain.height_at(p) as f32,
                t.est.x[2] as f32,
                t.est.x[3] as f32,
                t.est.p[0][0] as f32,
                t.est.p[0][1] as f32,
                t.est.p[1][1] as f32,
                age_s as f32,
                f32::from(u8::from(intent.is_high(t.id))),
                f32::from(slots),
                ledger.number(t.id).map_or(0.0, |n| n as f32),
            ]);
        }
    }

    /// The trail layer (`TRAIL_STRIDE`), one row per operator track in the track layer's order.
    pub fn write_trails(&self, out: &mut Vec<f32>) {
        out.clear();
        let ledger = self.state.station.ledger();
        for t in self.operator_picture() {
            let number = ledger.number(t.id).unwrap_or(0);
            out.push(number as f32);
            let trail = ledger.trail(number);
            for k in 0..TRAIL_SAMPLES {
                out.extend_from_slice(&trail.get(k).copied().unwrap_or([f32::NAN; 2]));
            }
        }
    }

    /// The tick of the trail layer's newest sample; 0 before the first.
    pub fn trail_tick(&self) -> u64 {
        self.state.station.ledger().trail_tick()
    }

    /// The operator track a custodian's held track (`own`, estimated at `pos`) links to: the one
    /// nearest `pos` within `LINK_MATCH_M`, else none. Among tracks at exactly equal distance, the
    /// one with the custodian's identity wins, else the lower identity. Identities can collide
    /// across nodes (one identity naming different vehicles at different nodes), so position is
    /// the reliable key and identity only breaks ties. Presentation only.
    pub(crate) fn operator_track_for(
        &self,
        own: TrackId,
        pos: skein_model::geom::Vec2,
    ) -> Option<TrackId> {
        self.operator_picture()
            .iter()
            .map(|t| (t.id, (t.est.pos() - pos).norm()))
            .filter(|(_, d)| *d <= LINK_MATCH_M)
            .min_by(|a, b| {
                a.1.total_cmp(&b.1)
                    .then((a.0 != own).cmp(&(b.0 != own)))
                    .then(a.0.cmp(&b.0))
            })
            .map(|(id, _)| id)
    }

    pub fn write_custody_links(&self, out: &mut Vec<f32>) {
        out.clear();
        for d in self.drones() {
            let Some(b) = d.brain.custody() else { continue };
            let (slot, kind) = match b.duty() {
                Duty::Custody { slot, .. } => (slot, 0.0),
                Duty::Handover { slot, .. } => (slot, 1.0),
                Duty::Search { .. } => continue,
            };
            let Some(own) = b.perception().track(slot.track) else {
                continue;
            };
            if let Some(id) = self.operator_track_for(own.id, own.est.pos()) {
                out.extend_from_slice(&[d.id as f32, id.origin as f32, id.seq as f32, kind]);
            }
        }
    }

    pub fn write_fleet_picture(&self, out: &mut Vec<f32>) {
        out.clear();
        let now = self.tick();
        for (id, entry) in self.station_fleet() {
            let age_s = now.saturating_sub(entry.reported_tick) as f64 * DT;
            let (p, v) = (entry.pos, entry.vel);
            out.extend_from_slice(&[
                *id as f32,
                (p.e + v.e * age_s) as f32,
                (p.n + v.n * age_s) as f32,
                (p.u + v.u * age_s) as f32,
                age_s as f32,
            ]);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::Sim;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::Vec2;
    use skein_model::mission::MissionArea;
    use skein_model::msg::OperatorInput;
    use skein_model::view::Alternative;
    use std::sync::Arc;

    #[test]
    fn frame_arrays_match_the_simulation() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 1);
        for _ in 0..30 {
            s.step();
        }
        let (mut d, mut v, mut f) = (Vec::new(), Vec::new(), Vec::new());
        s.write_drones(&mut d);
        s.write_vehicles(&mut v);
        s.write_fleet_picture(&mut f);
        assert_eq!(d.len(), 8 * DRONE_STRIDE);
        assert_eq!(v.len(), 4 * VEHICLE_STRIDE);
        assert_eq!(f.len(), 8 * FLEET_STRIDE);
        let first = &s.drones()[0];
        assert_eq!(d[0], first.kin.pos.e as f32);
        assert_eq!(d[1], first.kin.pos.n as f32);
        assert_eq!(d[2], first.kin.pos.u as f32);
        assert_eq!(d[5], 1.0); // patrolling
        assert_eq!(f[0], 1.0); // first fleet entry is drone 1
        assert!((0.0..=1.1).contains(&f[4])); // heartbeat age in seconds
        // Buffers are reused, not appended to.
        s.write_drones(&mut d);
        assert_eq!(d.len(), 8 * DRONE_STRIDE);
    }

    #[test]
    fn operator_tracks_follow_the_picture_in_identity_order() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 1);
        for _ in 0..300 {
            s.step();
        }
        let mut t = Vec::new();
        s.write_operator_tracks(&mut t);
        let picture = s.operator_picture();
        assert!(!picture.is_empty());
        assert_eq!(t.len(), picture.len() * TRACK_STRIDE);
        let first = &picture[0];
        assert_eq!((t[0], t[1]), (first.id.origin as f32, first.id.seq as f32));
        assert_eq!((t[2], t[3]), (first.est.x[0] as f32, first.est.x[1] as f32));
        assert_eq!(t[8], first.est.p[0][1] as f32);
        assert!(t[7] > 0.0 && t[9] > 0.0);
        assert_eq!(t[10], ((s.tick() - first.meas_tick) as f64 * DT) as f32);
        assert_eq!(t[11], 0.0); // nobody set it to high priority
        assert_eq!(t[12], 1.0); // the test world has no area of priority 2: one slot
        assert_eq!(
            t[13],
            s.state.station.ledger().number(first.id).unwrap() as f32,
            "its station number"
        );
        // Identities ascend, so the web app can match tracks between frames in one pass.
        let ids: Vec<(f32, f32)> = t.chunks(TRACK_STRIDE).map(|c| (c[0], c[1])).collect();
        assert!(ids.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn each_operator_track_carries_its_station_number_and_its_trail() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 1);
        for _ in 0..905 {
            s.step();
        }
        let (mut t, mut tr) = (Vec::new(), Vec::new());
        s.write_operator_tracks(&mut t);
        s.write_trails(&mut tr);
        let ledger = s.state.station.ledger();
        assert_eq!(s.trail_tick(), 900);
        assert_eq!(tr.len(), s.operator_picture().len() * TRAIL_STRIDE);
        for ((row, trail), track) in t
            .chunks(TRACK_STRIDE)
            .zip(tr.chunks(TRAIL_STRIDE))
            .zip(s.operator_picture())
        {
            let number = ledger
                .number(track.id)
                .expect("every picture track has a number");
            assert_eq!((row[13], trail[0]), (number as f32, number as f32));
            let own = ledger.trail(number);
            for k in 0..TRAIL_SAMPLES {
                let (e, n) = (trail[1 + 2 * k], trail[2 + 2 * k]);
                match own.get(k) {
                    Some(p) => assert_eq!([e, n], *p),
                    None => assert!(e.is_nan() && n.is_nan()),
                }
            }
        }
        assert!(
            t.chunks(TRACK_STRIDE).any(|row| row[13] > 1.0),
            "numbers were given"
        );
    }

    #[test]
    fn each_operator_track_carries_the_slots_the_drones_give_it() {
        // Crossing (custody drones, no scenario areas): a priority-2 watch area drawn around a
        // track some drone holds under the station's own identity. The slots column is checked
        // against the area's geometry (two slots inside, one outside), not against the rule that
        // computed it, and against the slot count the drones themselves use for the same track.
        let mut s = Sim::new(Arc::new(crate::testworld::crossing_bundle()), 1);
        for _ in 0..600 {
            s.step();
        }
        let held = s
            .drones()
            .iter()
            .filter_map(|d| d.record.slot)
            .map(|slot| slot.track)
            .find(|id| s.operator_picture().iter().any(|t| t.id == *id))
            .expect("a drone holds a track under the station's identity at tick 600");
        let centre = s
            .operator_picture()
            .iter()
            .find(|t| t.id == held)
            .unwrap()
            .est
            .pos();
        const HALF: f64 = 400.0;
        let d = Vec2::new(HALF, HALF);
        s.apply(OperatorInput::AddWatchArea(MissionArea {
            name: "Junction".into(),
            priority: 2.0,
            polygon: vec![
                centre - d,
                centre + Vec2::new(d.e, -d.n),
                centre + d,
                centre + Vec2::new(-d.e, d.n),
            ],
        }))
        .unwrap();
        // The station applies the area, the drones receive it, and each runs allocation rounds
        // (1 Hz) with it.
        for _ in 0..30 {
            s.step();
        }
        let mut t = Vec::new();
        s.write_operator_tracks(&mut t);
        let high = s.bundle().scenario.custody.high_priority;
        let station = s.state.station.intent().version;
        // A track's distance inside (positive) or outside (negative) the square's border.
        let depth = |p: Vec2| HALF - (p.e - centre.e).abs().max((p.n - centre.n).abs());
        let (mut inside, mut compared) = (0, [0usize; 2]);
        for (row, track) in t.chunks(TRACK_STRIDE).zip(s.operator_picture()) {
            let p = track.est.pos();
            let expected = if depth(p) > 0.0 { 2.0 } else { 1.0 };
            assert_eq!(row[12], expected, "track {:?} at {p:?}", track.id);
            // The high flag stays the operator's alone: the area gives slots, not HIGH.
            assert_eq!(row[11], 0.0);
            inside += usize::from(expected == 2.0);
            // The drones' own count, where a drone agrees with the station on the intent and on
            // the track's identity (its own estimate within `LINK_MATCH_M`), away from the border
            // where the two estimates can fall on either side of it.
            if depth(p).abs() < 100.0 {
                continue;
            }
            for drone in s.drones() {
                let brain = drone.brain.custody().unwrap();
                if brain.intent().version != station {
                    continue;
                }
                let Some(own) = brain.perception().track(track.id) else {
                    continue;
                };
                if (own.est.pos() - p).norm() > LINK_MATCH_M {
                    continue;
                }
                for a in &drone.record.alternatives {
                    if let Alternative::Hold { slot, priority, .. } = a
                        && slot.track == track.id
                    {
                        let slots = if *priority >= high { 2.0 } else { 1.0 };
                        assert_eq!(
                            row[12], slots,
                            "drone {} gives {:?} {slots} slots",
                            drone.id, track.id
                        );
                        compared[usize::from(slots == 2.0)] += 1;
                    }
                }
            }
        }
        assert!(inside >= 1, "the watch area gives a track two slots");
        assert!(
            compared[0] >= 1 && compared[1] >= 1,
            "drones scored tracks both outside and inside the area: {compared:?}"
        );
    }

    #[test]
    fn the_fleet_picture_dead_reckons_each_drones_last_heartbeat() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 1);
        for _ in 0..35 {
            s.step();
        }
        let mut f = Vec::new();
        s.write_fleet_picture(&mut f);
        for (row, (id, entry)) in f.chunks(FLEET_STRIDE).zip(s.station_fleet()) {
            let age = row[4] as f64;
            assert_eq!(row[0], *id as f32);
            assert!(
                (0.0..=1.1).contains(&age),
                "heartbeats are at most a second old"
            );
            let at = entry.pos.e + entry.vel.e * age;
            assert!((row[1] as f64 - at).abs() < 0.01);
            // Within a few metres of where the drone really is.
            let truth = s.drone(*id).unwrap().kin.pos.horiz();
            let gap = (skein_model::geom::Vec2::new(row[1] as f64, row[2] as f64) - truth).norm();
            assert!(gap < 5.0, "drone {id} dead-reckoned {gap:.1} m off");
        }
    }

    #[test]
    fn vehicles_carry_the_evaluators_custody_holder() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 1);
        let mut v = Vec::new();
        let mut held = 0;
        for _ in 0..600 {
            s.step();
            s.write_vehicles(&mut v);
            for row in v.chunks(VEHICLE_STRIDE) {
                if row[4] >= 0.0 {
                    let id = TrackId {
                        origin: row[4] as u32,
                        seq: row[5] as u32,
                    };
                    assert!(s.operator_picture().iter().any(|t| t.id == id));
                    held += 1;
                } else {
                    assert_eq!(row[5], -1.0);
                }
            }
        }
        assert!(held > 0);
    }

    #[test]
    fn custody_links_join_custodians_to_operator_tracks() {
        use crate::testworld::crossing_bundle;
        // Seed 3: from tick 815 a custodian's track identity names a different vehicle in the
        // operator picture, so an identity-only match would draw the link to the wrong vehicle.
        let mut s = Sim::new(Arc::new(crossing_bundle()), 3);
        let mut seen_links = 0;
        let mut handovers = 0;
        let mut links = Vec::new();
        for _ in 0..3000 {
            s.step();
            s.write_custody_links(&mut links);
            assert_eq!(links.len() % LINK_STRIDE, 0);
            let picture = s.operator_picture();
            for l in links.chunks(LINK_STRIDE) {
                let drone = s.drone(l[0] as u32).expect("links name drones");
                let brain = drone.brain.custody().unwrap();
                let own = brain
                    .perception()
                    .track(brain.slot().expect("a link names a custodian").track)
                    .expect("a custodian has its slot's track");
                let id = TrackId {
                    origin: l[1] as u32,
                    seq: l[2] as u32,
                };
                let op = picture
                    .iter()
                    .find(|t| t.id == id)
                    .unwrap_or_else(|| panic!("{id:?} is an operator track"));
                // The link's operator track lies within `LINK_MATCH_M` of the custodian's own
                // estimate, whatever identity each node gives it. Nearness is not truth: a
                // neighbouring vehicle's track can still be the nearest (`custody_quality`).
                let gap = (op.est.pos() - own.est.pos()).norm();
                assert!(
                    gap <= LINK_MATCH_M,
                    "tick {}: drone {} links to {id:?}, {gap:.0} m from its own estimate of {:?}",
                    s.tick(),
                    drone.id,
                    own.id
                );
                handovers += usize::from(l[3] == 1.0);
                seen_links += 1;
            }
            // Drone order, like the drone layer.
            assert!(links.chunks(LINK_STRIDE).map(|l| l[0]).is_sorted());
        }
        assert!(seen_links > 1000, "{seen_links} links");
        assert!(handovers > 0, "make-before-break shows both links");
    }
}
