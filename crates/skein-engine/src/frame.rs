//! Render frames: struct-of-arrays `f32` buffers for the UI. The strides are a contract with
//! `web/src/transport/frame.ts`. Frames are presentation only and never feed back into the state.

use crate::DT;
use crate::sim::Sim;
use crate::vehicles;
use skein_model::view::Activity;

/// `e, n, u, heading, speed, activity` (0 idle, 1 patrol, 2 search, 3 custody, 4 handover)
pub const DRONE_STRIDE: usize = 6;
/// `e, n, u, heading`
pub const VEHICLE_STRIDE: usize = 4;
/// `id, e, n, u, age_s` — the ground station's last heartbeat from each drone.
pub const FLEET_STRIDE: usize = 5;
/// `origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s` — the operator picture: the ground
/// station's tracks in identity order, with the position covariance (m²) and the age since the
/// last contributing measurement (s). `u` is the terrain height under the track.
pub const TRACK_STRIDE: usize = 11;

fn activity_code(a: Activity) -> f32 {
    match a {
        Activity::Idle => 0.0,
        Activity::Patrol => 1.0,
        Activity::Search => 2.0,
        Activity::Custody => 3.0,
        Activity::Handover => 4.0,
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
                activity_code(d.record.activity),
            ]);
        }
    }

    pub fn write_vehicles(&self, out: &mut Vec<f32>) {
        out.clear();
        let b = self.bundle();
        for v in self.vehicles() {
            let (p, heading) = vehicles::pose(v, &b.roads, &b.terrain);
            out.extend_from_slice(&[p.e as f32, p.n as f32, p.u as f32, heading as f32]);
        }
    }

    pub fn write_operator_tracks(&self, out: &mut Vec<f32>) {
        out.clear();
        let now = self.tick();
        let terrain = &self.bundle().terrain;
        for t in self.operator_picture() {
            let p = t.est.pos();
            let age_s = now.saturating_sub(t.meas_tick) as f64 * DT;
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
            ]);
        }
    }

    pub fn write_fleet_picture(&self, out: &mut Vec<f32>) {
        out.clear();
        let now = self.tick();
        for (id, entry) in self.station_fleet() {
            let age_s = now.saturating_sub(entry.reported_tick) as f64 * DT;
            out.extend_from_slice(&[
                *id as f32,
                entry.pos.e as f32,
                entry.pos.n as f32,
                entry.pos.u as f32,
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
        // Identities ascend, so the web app can match tracks between frames in one pass.
        let ids: Vec<(f32, f32)> = t.chunks(TRACK_STRIDE).map(|c| (c[0], c[1])).collect();
        assert!(ids.windows(2).all(|w| w[0] < w[1]));
    }
}
