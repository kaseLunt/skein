//! Render frames: struct-of-arrays `f32` buffers for the UI. The strides are a contract with
//! `web/src/transport/frame.ts`. Frames are presentation only and never feed back into the state.
//!
//! Each layer is drawn by one lens. The Picture layers (fleet, contact, mesh, the operator tracks
//! and their trails) are the ground station's knowledge; the Truth layers (drones, vehicles, radio
//! links) are world truth, for the Truth lens only (M2 spec §9, D1). The custody-link layer is the
//! station's (`Sim::custody_holders`): the drones it hears whose last heartbeat's slot matched an
//! operator track, as the contact layer's held columns carry them (M2 §9; M1c departure 5
//! retired). `frameStrides()` lists every layer.

use crate::DT;
use crate::links::LinkCache;
use crate::sim::Sim;
use crate::vehicles;
use skein_autonomy::custody::track_priority;
/// The trail layer's samples per track and their period in ticks, from the ground station's ledger: part of this
/// module's contract with `web/src/transport/frame.ts`, which the web fixtures check (`trail-layer.json`).
pub use skein_autonomy::ledger::{TRAIL_PERIOD_TICKS, TRAIL_SAMPLES};
/// The station's contact states, which CONTACT's `contact` column codes (`contact_code`): part of this module's contract,
/// which the web fixtures check (`frame-codes.json`).
pub use skein_autonomy::station::Contact;
use skein_autonomy::{FleetEntry, Track};
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::{Held, NodeId, TrackId};
use skein_model::radio::RadioParams;
use skein_model::view::Activity;

/// `e, n, u, heading, speed, activity` (0 idle, 1 patrol, 2 search, 3 custody, 4 handover)
pub const DRONE_STRIDE: usize = 6;
/// `e, n, u, heading, holder_origin, holder_seq` — true vehicle poses, and the operator track the
/// evaluator counts as holding each one under `CUSTODY_RULE` (−1, −1 when none). Truth: the
/// Truth lens only.
pub const VEHICLE_STRIDE: usize = 6;
/// `id, e, n, u, age_s` — the ground station's picture of its fleet, in ascending id: each drone at
/// the station's position for it (`Sim::picture_position`), its last heartbeat dead-reckoned with
/// the heartbeat's velocity while the station hears the drone, for at most the contact time
/// (`radio.contact_s`), then held where that left it while the drone is silent (M2 spec §9); and
/// the heartbeat's age, s, which runs on. Picture lens.
pub const FLEET_STRIDE: usize = 5;
/// `id, contact, activity, held_origin, held_seq, held_kind, group, climb` — the station's knowledge
/// of each drone it has heard: one row per FLEET row, in the same order. Picture lens: built only
/// from the station's own state (its fleet entries, its contact rule, its display groups, its own
/// radio's neighbor table and the operator picture). Every column is a code, never interpolated, and
/// none chooses a colour: how silence shows (luminance, a dash, a badge; owner decision OD22) is the
/// UI's.
/// - `contact`: 0 heard, 1 silent (`station::Contact`).
/// - `activity`: the last heartbeat's, as `activity_code` codes it.
/// - `held_origin`, `held_seq`: while the station hears the drone, the operator track nearest the
///   last heartbeat's held slot within `LINK_MATCH_M`, matched as custody links are
///   (`Sim::picture_held_track`); else −1, −1. A silent drone's slot is shown only by its report
///   (`held_kind`, and the card's `held`): its held position is stale while the picture moves on,
///   so it is never matched, which also keeps M2 §9's custody links to drones the station hears.
///   After M1.5b, tracks are named by station number (a TRACK column), and the UI maps
///   `(origin, seq)` through the TRACK rows.
/// - `held_kind`: 0 no held slot, 1 custody, 2 handing over, as last reported, heard or silent and
///   whether or not a track matches.
/// - `group`: a silent drone's display group, labeled by its lowest id (`silent_groups`); 0 when
///   heard.
/// - `climb`: 0 none, 1 climbed, 2 the team's relay, by the station's reading (`Sim::station_climb`,
///   `climb_code`): what the drone's last heartbeat reported, and whether the station's own radio
///   lists it. Never the drone's own state.
pub const CONTACT_STRIDE: usize = 8;
/// `a, b, sinr_ab, sinr_ba, flags` — the TRUE radio links: one row for each pair of nodes with a
/// directed link up, `a < b` by node id (0 is the station), in ascending `(a, b)`. Truth: the Truth
/// lens only (M2 spec D1); the station knows no link until M2c's neighbour tables. The SINRs are
/// each direction's over the cached loss, dB, whatever the cuts. `flags` sums:
/// - 1, a → b up, and 2, b → a up: the radio's state (`LinkCache::up`);
/// - 4, weak: the weaker up direction below `radio.weak_below_db()`, 19 dB by default (D25);
/// - 8, cut by a script (`LinkCache::cut`), whatever the radio's state.
/// - 16, a bridge in the two-way, uncut graph: removing the pair splits its component.
///
/// A cut row keeps bits 1 and 2, the radio's state, though no traffic crosses it: a drawer keys on
/// 8 before 1 and 2. Empty on the ideal channel.
pub const RADIO_LINK_STRIDE: usize = 5;
/// `heard, fleet, groups_out, longest_silent_s, station_antenna_m` — one row: the
/// `Mesh 46/50 · 1 group out` readout and the station's mast. Picture lens: the station's state
/// and the scenario only.
/// - `heard`: the drones the station hears (`station::Contact::Heard`).
/// - `fleet`: N, the scenario's fleet count, not the station's fleet entries, so a drone never
///   heard counts in N and not in `heard`.
/// - `groups_out`: the display groups of silent drones (`silent_groups`), counted by their labels,
///   each its group's lowest member. A drone never heard has no report to group by, so it is in
///   none.
/// - `longest_silent_s`: the longest time since a silent drone's last heartbeat was sent, s; 0 when
///   none is silent. A drone never heard counts from the run's start, once that exceeds the contact
///   time. The readout's attention at 30 s (M2 spec §9) is the UI's rule, applied to this number.
/// - `station_antenna_m`: the station's antenna above the ground, m: the mast's once it is up (M1.5
///   design §4.5's mast-up badge).
pub const MESH_STRIDE: usize = 5;
/// `origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s, high, slots, number` — the operator
/// picture: the ground station's tracks in identity order, with the position covariance (m²), the
/// age since the last contributing measurement (s), 1 when the operator set the track to high
/// priority, the custody slots it has (1 or 2) by the drones' own rule (`track_priority`) applied
/// to the station's intent and estimate, and its station number (M1.5 notes §2.3; exact in f32).
/// `u` is the terrain height under the track.
pub const TRACK_STRIDE: usize = 14;
/// `drone, origin, seq, kind` — custody links (spec §7.2), the station's (`Sim::custody_holders`):
/// each drone it hears whose last heartbeat held a slot, and the operator track that slot matched,
/// in drone order. `kind` is 0 for custody and 1 while handing over (make-before-break), as the
/// heartbeat reported it, so both links show during a handoff once both drones have reported it.
pub const LINK_STRIDE: usize = 4;
/// A held track links to the operator track nearest its position within this distance, m: a
/// heartbeat's held slot at the position it reported, against each operator track moved back to
/// the report's tick (`held_track_at`), so a vehicle passing the held one meanwhile never takes the
/// link; a custody win's track at the drone's own estimate, now. Identity breaks only exact ties,
/// since identities can collide across nodes.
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

/// CONTACT's `contact` code (`station::Contact`): 0 heard, 1 silent.
pub fn contact_code(c: Contact) -> u8 {
    match c {
        Contact::Heard => 0,
        Contact::Silent => 1,
    }
}

/// CONTACT's `held_kind` code for a reported slot: 0 none, 1 custody, 2 handing over. The custody-link
/// layer codes the same two states 0 and 1 (`link_kind_code`); the web fixture pins both tables.
pub fn held_kind_code(held: Option<Held>) -> u8 {
    match held {
        None => 0,
        Some(h) if h.handover => 2,
        Some(_) => 1,
    }
}

/// A drone's climb as the station reads it (heal console design, items 1 and 2; M2 spec §7.4): from the last heartbeat
/// it received and its own radio's neighbor table, and nothing else. The drone's own account (`Stranded`) is View as's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StationClimb {
    /// Its last heartbeat did not report it climbed.
    NotClimbed,
    /// Its last heartbeat reported it climbed.
    Climbed,
    /// Its last heartbeat reported it climbed, the station hears it by its contact rule, and the station's own radio
    /// lists it: the station hears a climbed drone directly, so by its reading this is the drone its team is heard
    /// through. The drone's own rule also asks that it hear a teammate, which the station does not read here.
    Relay,
}

/// The reading itself, over what the station holds: the heartbeat's `climbed` flag, whether the station hears the drone
/// by its contact rule, and whether the station's own radio's neighbor table lists it.
pub fn station_climb(climbed: bool, heard: bool, listed: bool) -> StationClimb {
    match (climbed, heard && listed) {
        (false, _) => StationClimb::NotClimbed,
        (true, false) => StationClimb::Climbed,
        (true, true) => StationClimb::Relay,
    }
}

/// CONTACT's `climb` code: 0 none, 1 climbed, 2 relay. The web fixture pins the table.
pub fn climb_code(c: StationClimb) -> u8 {
    match c {
        StationClimb::NotClimbed => 0,
        StationClimb::Climbed => 1,
        StationClimb::Relay => 2,
    }
}

/// The custody-link layer's `kind`: 0 custody, 1 handing over (make-before-break).
pub fn link_kind_code(handover: bool) -> u8 {
    u8::from(handover)
}

/// RADIO_LINK's `flags` bits. A cut row keeps the radio's bits: a drawer reads `RADIO_CUT` first.
pub const RADIO_UP_AB: u8 = 1;
pub const RADIO_UP_BA: u8 = 2;
pub const RADIO_WEAK: u8 = 4;
pub const RADIO_CUT: u8 = 8;
/// A bridge of the two-way, uncut graph (M2b).
pub const RADIO_BRIDGE: u8 = 16;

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
            // can count differently (identities converge in M2).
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

    /// The operator track a custodian's held track (`own`, estimated at `pos` now) links to: the
    /// one nearest `pos` within `LINK_MATCH_M`, else none (`nearest_track_at`, nothing moved back).
    /// A drone's own custody win in the evaluator's input (its churn key) names its track so, at
    /// the drone's own current estimate; the operator's log names the station's link instead (U10).
    /// Presentation only.
    pub(crate) fn operator_track_for(&self, own: TrackId, pos: Vec2) -> Option<TrackId> {
        nearest_track_at(self.operator_picture(), own, pos, 0.0)
    }

    /// The custody holders the station knows (M2 spec §9; M1c departure 5 retired): each drone it hears whose last
    /// heartbeat's slot it matched to an operator track (`picture_held_track`), the entries CONTACT's held columns are
    /// written from, ascending by drone. One function feeds the LINK layer, the custody events (C2) and the log's custody
    /// takes (U10), so the map, the HUD, the lists, the alerts and the log agree on every tick, and a silent drone is linked
    /// to nothing.
    pub(crate) fn custody_holders(&self) -> impl Iterator<Item = (NodeId, TrackId, bool)> + '_ {
        self.station_fleet().iter().filter_map(move |(&id, e)| {
            let track = self.picture_held_track(e)?;
            Some((id, track, e.held?.handover))
        })
    }

    pub fn write_custody_links(&self, out: &mut Vec<f32>) {
        out.clear();
        for (drone, id, handover) in self.custody_holders() {
            out.extend_from_slice(&[
                drone as f32,
                id.origin as f32,
                id.seq as f32,
                f32::from(link_kind_code(handover)),
            ]);
        }
    }

    /// The FLEET layer (`FLEET_STRIDE`), for the Picture lens: the station's fleet entries only.
    pub fn write_fleet_picture(&self, out: &mut Vec<f32>) {
        out.clear();
        let now = self.tick();
        for (id, entry) in self.station_fleet() {
            let p = self.picture_position(entry);
            out.extend_from_slice(&[
                *id as f32,
                p.e as f32,
                p.n as f32,
                p.u as f32,
                (now.saturating_sub(entry.reported_tick) as f64 * DT) as f32,
            ]);
        }
    }

    /// The station's position for a drone (main spec §7.4, M2 spec §9): its last report,
    /// dead-reckoned with the reported velocity for the report's age, at most the contact time.
    /// The age is counted in whole ticks against the contact rule's own count, so the position moves
    /// exactly while the station hears the drone, through an age of `contact_ticks`, and holds once
    /// it is silent. FLEET draws a drone here, and the station's card computes its footprint here.
    /// Picture lens: the fleet entry and the scenario's contact time only.
    pub fn picture_position(&self, e: &FleetEntry) -> Vec3 {
        let age = self.tick().saturating_sub(e.reported_tick);
        e.pos + e.vel * (age.min(self.contact_ticks()) as f64 * DT)
    }

    /// The operator track a drone's reported held slot names, while the station hears the drone
    /// (`held_track_at` over the operator picture now): the slot's reported position against each
    /// operator track moved back to the report's tick, so a vehicle passing the held one since the
    /// heartbeat never takes the link. None while the drone is silent: its held position is stale
    /// while the picture moves on, so a match could name another vehicle's track. A silent drone's
    /// slot shows only by its report (M2 spec §9: custody links only to drones the station hears).
    ///
    /// A known limit of the method, not a leak (it reads the station's data alone): a track
    /// re-estimated between two heartbeats (a measurement that turns its velocity) is not recovered
    /// by the constant-velocity back-prediction, so the link can name a neighbour's track until the
    /// next heartbeat the station receives restores it (Valley Watch seed 1, D48 and T010, ticks
    /// 3,148 to 3,152). That is a heartbeat period on the ideal channel, but up to the contact time
    /// on the radio, where heartbeats are lost; and it stays under the alerts' 10 s on-delay only
    /// while `radio.contact_s` is under 10 s, which nothing ties to the on-delay (Step 6 autonomy
    /// review m-2). The operator's log names no take for such a move (`custody_takes`).
    pub(crate) fn picture_held_track(&self, e: &FleetEntry) -> Option<TrackId> {
        held_track_at(
            self.operator_picture(),
            e,
            self.tick(),
            self.contact_ticks(),
        )
    }

    /// Drone `id`'s climb as the station reads it (`StationClimb`), from its fleet entry `e`: the heartbeat's `climbed`
    /// flag, the station's contact rule, and the station's own radio's neighbor table (`StationBrain::radio_report`;
    /// none on the ideal channel, where no drone climbs). Picture lens: no brain, no true link and no truth is read.
    pub fn station_climb(&self, id: NodeId, e: &FleetEntry) -> StationClimb {
        let heard = e.contact(self.tick(), self.contact_ticks()) == Contact::Heard;
        let listed = (self.state.station.radio_report())
            .is_some_and(|r| r.neighbors.iter().any(|n| n.node == id));
        station_climb(e.climbed, heard, listed)
    }

    /// The CONTACT layer (`CONTACT_STRIDE`), for the Picture lens. It reads the station's fleet
    /// entries, its contact rule (`FleetEntry::contact` at `contact_ticks`), its display groups, its
    /// own radio's neighbor table (`station_climb`) and the operator picture, never a drone's record
    /// or a link.
    pub fn write_contact(&self, out: &mut Vec<f32>) {
        out.clear();
        let (now, contact) = (self.tick(), self.contact_ticks());
        let groups = self.state.station.silent_groups();
        for (id, e) in self.station_fleet() {
            let (origin, seq) = self
                .picture_held_track(e)
                .map_or((-1.0, -1.0), |t| (t.origin as f32, t.seq as f32));
            out.extend_from_slice(&[
                *id as f32,
                f32::from(contact_code(e.contact(now, contact))),
                f32::from(activity_code(e.activity)),
                origin,
                seq,
                f32::from(held_kind_code(e.held)),
                groups.get(id).map_or(0.0, |g| *g as f32),
                f32::from(climb_code(self.station_climb(*id, e))),
            ]);
        }
    }

    /// The RADIO_LINK layer (`RADIO_LINK_STRIDE`): world truth, for the Truth lens only (M2 spec
    /// D1). Empty on the ideal channel.
    pub fn write_radio_links(&self, out: &mut Vec<f32>) {
        out.clear();
        if let Some(c) = self.radio() {
            radio_link_rows(
                c.links(),
                &self.bundle().scenario.radio,
                |node| self.noise_dbm(node as NodeId),
                out,
            );
        }
    }

    /// The MESH row (`MESH_STRIDE`), for the Picture lens. It reads the station's contact with each
    /// drone `1..=fleet.count` (`Sim::station_contact`, the reading the evaluator's mesh contact
    /// shares), its display groups, and from the scenario the antenna's schedule; never the drones'
    /// truth or the evaluator.
    pub fn write_mesh(&self, out: &mut Vec<f32>) {
        out.clear();
        let (now, contact) = (self.tick(), self.contact_ticks());
        let sc = &self.bundle().scenario;
        let heard = self.station_contact().filter(|c| c.heard).count();
        // Each group's label is its lowest member, so each group has exactly one member labeled by
        // its own id.
        let groups = self
            .state
            .station
            .silent_groups()
            .iter()
            .filter(|(id, label)| id == label)
            .count();
        // Each silent drone's time since its last heartbeat was sent. A drone never heard is not heard
        // from the start, but counts as silent only once the run is longer than the contact time.
        let longest = self
            .station_contact()
            .filter(|c| !c.heard && c.age > contact)
            .map(|c| c.age)
            .max()
            .unwrap_or(0);
        out.extend_from_slice(&[
            heard as f32,
            sc.fleet.count() as f32,
            groups as f32,
            (longest as f64 * DT) as f32,
            sc.antenna_m(now) as f32,
        ]);
    }
}

/// The track of `picture` a held track (`own`, estimated at `pos` `back_s` seconds ago) links to:
/// each track's estimate moved back by `back_s` along its own velocity, `p − v·back_s`, to the
/// moment `pos` stood for, and of those the one nearest `pos` within `LINK_MATCH_M`, else none.
/// Among tracks at exactly equal distance, the one with the custodian's identity wins, else the
/// lower identity. Identities can collide across nodes (one identity naming different vehicles at
/// different nodes), so position is the reliable key and identity only breaks ties. `+ − ×` on f64
/// alone. Presentation only.
pub(crate) fn nearest_track_at(
    picture: &[Track],
    own: TrackId,
    pos: Vec2,
    back_s: f64,
) -> Option<TrackId> {
    picture
        .iter()
        .map(|t| {
            let then = t.est.pos() - Vec2::new(t.est.x[2] * back_s, t.est.x[3] * back_s);
            (t.id, (then - pos).norm())
        })
        .filter(|(_, d)| *d <= LINK_MATCH_M)
        .min_by(|a, b| {
            a.1.total_cmp(&b.1)
                .then((a.0 != own).cmp(&(b.0 != own)))
                .then(a.0.cmp(&b.0))
        })
        .map(|(id, _)| id)
}

/// The operator track of `picture` (the station's at `now`) that a drone's last heartbeat's held
/// slot names, while the station hears it by the contact rule at `contact_ticks`: the slot's
/// reported position matched by `nearest_track_at`, at the report's tick (`e.reported_tick`). The
/// station's own data alone: the fleet entry and the operator picture.
///
/// A departure from the literature (Step 6 autonomy review n-1): the match moves only each track's
/// mean back to the report's tick, `p − v·dt`, not its covariance, and gates at a fixed
/// `LINK_MATCH_M` (100 m) Euclidean, each drone taking its nearest track. Bar-Shalom's
/// out-of-sequence retrodiction (Bar-Shalom 2002, IEEE TAES 38(3); Bar-Shalom, Li and Kirubarajan
/// 2001) would move the covariance back too, with a process-noise term, and so allow a chi-square
/// gate that widens with `dt`. A heartbeat's `Held` carries no covariance, so such a gate would need
/// an assumed drone-side term; the match is presentation only.
pub(crate) fn held_track_at(
    picture: &[Track],
    e: &FleetEntry,
    now: u64,
    contact_ticks: u64,
) -> Option<TrackId> {
    if e.contact(now, contact_ticks) == Contact::Silent {
        return None;
    }
    let h = e.held?;
    let back_s = now.saturating_sub(e.reported_tick) as f64 * DT;
    nearest_track_at(picture, h.slot.track, h.pos, back_s)
}

/// The RADIO_LINK rows for `links` (`RADIO_LINK_STRIDE`): world truth.
fn radio_link_rows(
    links: &LinkCache,
    radio: &RadioParams,
    ni: impl Fn(usize) -> f64,
    out: &mut Vec<f32>,
) {
    out.clear();
    let n = links.nodes();
    let bridges = crate::radio_view::bridge_pairs(n, |a, b| links.linked(a, b));
    for a in 0..n {
        for b in a + 1..n {
            let (ab, ba) = (links.up(a, b), links.up(b, a));
            if !ab && !ba {
                continue;
            }
            let (sab, sba) = (
                links.sinr_db(a, b, radio, ni(b)),
                links.sinr_db(b, a, radio, ni(a)),
            );
            let weakest = match (ab, ba) {
                (true, true) => sab.min(sba),
                (true, false) => sab,
                _ => sba,
            };
            let bit = |on: bool, flag: u8| if on { flag } else { 0 };
            let flags = bit(ab, RADIO_UP_AB)
                | bit(ba, RADIO_UP_BA)
                | bit(weakest < radio.weak_below_db(), RADIO_WEAK)
                | bit(links.cut(a, b), RADIO_CUT)
                | bit(bridges.binary_search(&(a, b)).is_ok(), RADIO_BRIDGE);
            out.extend_from_slice(&[a as f32, b as f32, sab as f32, sba as f32, f32::from(flags)]);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kinematics::Kinematics;
    use crate::query;
    use crate::scenario::{LinkCut, MastSpec};
    use crate::sim::Sim;
    use crate::testworld::{crossing_bundle, radio_crossing_bundle, test_ridges_bundle};
    use skein_autonomy::track::kf::Estimate;
    use skein_model::geom::{Vec2, Vec3};
    use skein_model::mission::MissionArea;
    use skein_model::msg::OperatorInput;
    use skein_model::msg::SlotId;
    use skein_model::radio::{self, RadioParams};
    use skein_model::terrain::Terrain;
    use skein_model::view::Alternative;
    use std::sync::Arc;

    fn cut_world() -> Sim {
        Sim::new(
            Arc::new(radio_crossing_bundle(vec![LinkCut {
                nodes: vec![5, 6],
                from_s: 20.0,
                to_s: 50.0,
            }])),
            1,
        )
    }

    #[test]
    fn the_contact_layer_is_station_knowledge_and_a_silent_drone_stops_moving() {
        let mut s = cut_world();
        for _ in 0..300 {
            s.step();
        }
        let (mut c, mut f) = (Vec::new(), Vec::new());
        s.write_contact(&mut c);
        s.write_fleet_picture(&mut f);
        assert_eq!(c.len(), 6 * CONTACT_STRIDE);
        let row = |id: usize| c[(id - 1) * CONTACT_STRIDE..id * CONTACT_STRIDE].to_vec();
        assert_eq!(
            (row(5)[1], row(5)[6], row(6)[6], row(1)[1], row(1)[6]),
            (1.0, 5.0, 5.0, 0.0, 0.0)
        );
        // Drone 5 reports flying due north (`vel.e` is exactly 0), so the whole position is compared.
        let east_north_up = 4 * FLEET_STRIDE + 1..4 * FLEET_STRIDE + 4;
        let at_300 = f[east_north_up.clone()].to_vec();
        for _ in 0..100 {
            s.step();
        }
        s.write_fleet_picture(&mut f);
        assert_eq!(f[east_north_up], at_300, "held after 5 s of dead reckoning");
    }

    #[test]
    fn the_mesh_row_reads_heard_over_fleet_groups_out_and_the_antenna() {
        let mut s = cut_world();
        for _ in 0..300 {
            s.step();
        }
        let mut m = Vec::new();
        s.write_mesh(&mut m);
        assert_eq!(
            (m.len(), &m[..3], m[4]),
            (MESH_STRIDE, &[4.0, 6.0, 1.0][..], 2.0)
        );
        assert!(m[3] >= 10.0, "silent for {} s", m[3]);
    }

    #[test]
    fn radio_links_list_every_up_pair_and_flag_the_cut_ones() {
        let (mut s, mut l) = (cut_world(), Vec::new());
        s.step();
        s.write_radio_links(&mut l);
        assert_eq!(
            l.len(),
            21 * RADIO_LINK_STRIDE,
            "seven nodes, every pair up"
        );
        assert!(
            l.chunks(RADIO_LINK_STRIDE)
                .all(|r| r[4] == 3.0 && r[0] < r[1])
        );
        for _ in 0..250 {
            s.step();
        }
        s.write_radio_links(&mut l);
        assert_eq!(
            l.chunks(RADIO_LINK_STRIDE).filter(|r| r[4] == 11.0).count(),
            10,
            "each cut drone's links to the other five nodes"
        );
        let mut ideal = Sim::new(Arc::new(test_ridges_bundle()), 1);
        ideal.step();
        ideal.write_radio_links(&mut l);
        assert!(l.is_empty());
    }

    #[test]
    fn the_station_drone_query_holds_the_last_heartbeat_not_the_drone() {
        let mut s = cut_world();
        // Drone 5 heartbeats at ticks ≡ 5 mod 10: its last before the cut is tick 195.
        for _ in 0..195 {
            s.step();
        }
        let reported = s.drone(5).unwrap().kin.pos;
        let (vel, activity) = (
            s.drone(5).unwrap().kin.vel,
            s.drone(5).unwrap().record.activity,
        );
        for _ in 0..105 {
            s.step();
        }
        let info = s.station_drone_info(5).unwrap();
        assert_eq!(
            (info.contact, info.group, info.reported_tick, info.pos),
            (Contact::Silent, Some(5), 195, reported)
        );
        // The heartbeat's fields at 195, when the station's own heartbeat of 190 was the newest it
        // had heard; the card answers for tick 300.
        assert_eq!(
            (info.tick, info.vel, info.activity, info.heard_station),
            (300, vel, activity, Some(190))
        );
        assert_ne!(vel, s.drone(5).unwrap().kin.vel, "the drone flies on");
        // Silent, it is drawn where the contact time's reckoning left it, and its footprint is the
        // ground its sensor could observe from there (main §7.4, M2 §9).
        let held = reported + vel * (s.contact_ticks() as f64 * DT);
        let b = s.bundle();
        assert_eq!(
            (info.picture_pos, &info.footprint),
            (
                held,
                &query::footprint(&b.scenario.sensor, &b.terrain, &s.mission().grid, held)
            )
        );
        assert!(!info.footprint.is_empty());
        assert_eq!(serde_json::to_value(&info).unwrap()["contact"], "Silent");
        assert!(s.station_drone_info(99).is_none());
    }

    #[test]
    fn the_fleet_picture_dead_reckons_through_exactly_the_contact_time_then_holds() {
        // Drone 5's last heartbeat before the cut is sent at tick 195. The station hears it while
        // that report is at most the contact time old, so through tick 195 + contact (Task 10's
        // rule), and the row moves until then and holds from the first silent tick.
        for (contact_s, contact) in [(5.0, 50), (2.5, 25)] {
            let mut b = radio_crossing_bundle(vec![LinkCut {
                nodes: vec![5, 6],
                from_s: 20.0,
                to_s: 50.0,
            }]);
            b.scenario.radio.contact_s = contact_s;
            let mut s = Sim::new(Arc::new(b), 1);
            let (mut f, mut c) = (Vec::new(), Vec::new());
            // Drone 5's FLEET row and its contact code at `tick`.
            let mut at = |s: &mut Sim, tick: u64| {
                while s.tick() < tick {
                    s.step();
                }
                s.write_fleet_picture(&mut f);
                s.write_contact(&mut c);
                (
                    f[4 * FLEET_STRIDE..5 * FLEET_STRIDE].to_vec(),
                    c[4 * CONTACT_STRIDE + 1],
                )
            };
            let heard_to = 195 + contact;
            let (before, last_heard, first_silent) = (
                at(&mut s, heard_to - 1),
                at(&mut s, heard_to),
                at(&mut s, heard_to + 1),
            );
            let e = s.station_fleet()[&5];
            assert_eq!(e.reported_tick, 195);
            let reckoned = |ticks: u64| {
                let t = ticks as f64 * DT;
                vec![
                    5.0,
                    (e.pos.e + e.vel.e * t) as f32,
                    (e.pos.n + e.vel.n * t) as f32,
                    (e.pos.u + e.vel.u * t) as f32,
                    t as f32,
                ]
            };
            // Heard a tick before the contact time, and at exactly it: still moving.
            assert_eq!(before, (reckoned(contact - 1), 0.0), "{contact_s} s");
            assert_eq!(last_heard, (reckoned(contact), 0.0), "{contact_s} s");
            assert_ne!(before.0[1..3], last_heard.0[1..3], "it is flying");
            // Silent from the next tick: held where the contact time left it, while its age runs on.
            let mut held = reckoned(contact);
            held[4] = ((contact + 1) as f64 * DT) as f32;
            assert_eq!(first_silent, (held, 1.0), "{contact_s} s");
            let later = at(&mut s, 400);
            assert_eq!(later.0[1..4], first_silent.0[1..4], "{contact_s} s");
            assert_eq!(later.0[4], (205.0 * DT) as f32);
        }
    }

    /// A flat 60 km square, over which the loss is free space.
    fn flat() -> Terrain {
        Terrain::from_heights("flat", 2, 2, 60_000.0, vec![0.0; 4]).unwrap()
    }
    /// The distance at which free space is `l_db`.
    fn dist_for(l_db: f64) -> f64 {
        1000.0 * libm::pow(10.0, (l_db - radio::fspl_db(1000.0, 2400.0)) / 20.0)
    }
    /// The station at (30, 30) km and drones at the free-space losses `(east, north)` from it, all
    /// 300 m up, linked from `LinkCache::new` under `cuts`.
    fn cache(radio: &RadioParams, losses: &[(f64, f64)], cuts: &[Vec<bool>]) -> LinkCache {
        let c = Vec2::new(30_000.0, 30_000.0);
        let off = |l: f64| dist_for(l.abs()).copysign(l) * f64::from(u8::from(l != 0.0));
        let pos: Vec<Vec3> = std::iter::once(c)
            .chain(losses.iter().map(|&(e, n)| c + Vec2::new(off(e), off(n))))
            .map(|p| p.with_up(300.0))
            .collect();
        LinkCache::new(&pos, &flat(), radio, cuts)
    }

    #[test]
    fn radio_link_rows_flag_each_direction_the_weaker_ones_and_scripted_cuts() {
        // Default radios: station → drone runs 6 dB above drone → station (143 − L against 137 − L),
        // and a drone pair is 133 − L either way. Up at 13 dB, weak below 19.
        // - Drone 1, 100 dB east: 43 and 37 dB, strong both ways.
        // - Drone 2, 121 dB north: 22 dB down to it, 16 dB up from it, so weak.
        // - Drone 3, 127 dB west: 16 dB down to it (weak), 10 dB up from it (down), one-way.
        // - Drone 4, 100 dB south: strong, as is its 103 dB to drone 1.
        // Every other pair is beyond 120 dB, down. A cut lifts drones 3 and 4 off the rest.
        let r = RadioParams::default();
        let side = vec![vec![false, false, false, true, true]];
        let links = cache(
            &r,
            &[(100.0, 0.0), (0.0, 121.0), (-127.0, 0.0), (0.0, -100.0)],
            &side,
        );
        let mut out = Vec::new();
        radio_link_rows(&links, &r, |_| r.noise_floor_dbm, &mut out);
        let rows: Vec<[f32; 3]> = out
            .chunks(RADIO_LINK_STRIDE)
            .map(|x| [x[0], x[1], x[4]])
            .collect();
        assert_eq!(
            rows,
            [
                [0.0, 1.0, 19.0],
                [0.0, 2.0, 23.0],
                [0.0, 3.0, 13.0],
                [0.0, 4.0, 11.0],
                [1.0, 4.0, 11.0]
            ],
            "1 a→b up, 2 b→a up, 4 weak, 8 cut, 16 bridge"
        );
        for x in out.chunks(RADIO_LINK_STRIDE) {
            let (a, b) = (x[0] as usize, x[1] as usize);
            assert_eq!(
                (x[2], x[3]),
                (
                    links.sinr_db(a, b, &r, r.noise_floor_dbm) as f32,
                    links.sinr_db(b, a, &r, r.noise_floor_dbm) as f32
                )
            );
        }
        // The one-way pair is cut by the script, though it is not linked either way: the flag is
        // the script's state, not a reading of the radio's.
        assert!(links.cut(0, 3) && !links.up(3, 0));
        // A cut row keeps the radio's direction bits, though no traffic crosses it: (0, 4) and
        // (1, 4) read 1 | 2 | 8, up both ways and not linked. A drawer keys on 8 before 1 | 2.
        let mut cut_rows = 0;
        for x in out
            .chunks(RADIO_LINK_STRIDE)
            .filter(|x| x[4] as u8 & 8 != 0)
        {
            let (a, b) = (x[0] as usize, x[1] as usize);
            let radio = u8::from(links.up(a, b)) | u8::from(links.up(b, a)) << 1;
            assert_eq!(x[4] as u8 & 3, radio, "({a}, {b})");
            assert!(!links.linked(a, b), "({a}, {b}) carries nothing");
            cut_rows += 1;
        }
        assert_eq!(cut_rows, 3);
        // Weak means strictly below the threshold: at exactly it, a link is not weak. The ramp is
        // set so the threshold equals the weaker direction's SINR bit for bit (13 + (s − 13) = s,
        // both steps exact).
        let links = cache(&r, &[(121.0, 0.0)], &[]);
        let s = links.sinr_db(1, 0, &r, r.noise_floor_dbm);
        let at = RadioParams {
            ramp_db: s - r.sinr_up_db(),
            ..r.clone()
        };
        assert_eq!(at.weak_below_db(), s);
        radio_link_rows(&links, &at, |_| at.noise_floor_dbm, &mut out);
        assert_eq!(
            out[4],
            19.0,
            "{s} dB is not below {} dB",
            at.weak_below_db()
        );
        // A quiet station (10 dBm: 120 − L down to a drone, 137 − L up from it) gives the reverse.
        // - Drone 1, 110 dB east: 27 dB up only.
        // - Drone 2, 121 dB north: 16 dB up only, weak.
        // - Drone 3, 104 dB south: 16 dB down to it (weak), 33 dB up from it; 3.5 km from drone 1.
        let quiet = RadioParams {
            station_tx_dbm: 10.0,
            ..RadioParams::default()
        };
        let links = cache(&quiet, &[(110.0, 0.0), (0.0, 121.0), (0.0, -104.0)], &[]);
        radio_link_rows(&links, &quiet, |_| quiet.noise_floor_dbm, &mut out);
        let rows: Vec<[f32; 3]> = out
            .chunks(RADIO_LINK_STRIDE)
            .map(|x| [x[0], x[1], x[4]])
            .collect();
        assert_eq!(
            rows,
            [
                [0.0, 1.0, 2.0],
                [0.0, 2.0, 6.0],
                [0.0, 3.0, 23.0],
                [1.0, 3.0, 19.0]
            ]
        );
        // A loud station (40 dBm: 150 − L down to a drone, 137 − L up from it): a one-way link is
        // weak by its up direction only. Drone 1, 128 dB east: 22 dB down to it, 9 dB up from it.
        let loud = RadioParams {
            station_tx_dbm: 40.0,
            ..RadioParams::default()
        };
        radio_link_rows(
            &cache(&loud, &[(128.0, 0.0)], &[]),
            &loud,
            |_| loud.noise_floor_dbm,
            &mut out,
        );
        assert_eq!((out.len(), out[4]), (RADIO_LINK_STRIDE, 1.0), "{out:?}");
    }

    /// Writes one frame layer.
    type Writer = fn(&Sim, &mut Vec<f32>);
    /// The Picture lens's layers: the station's knowledge.
    const PICTURE: [(&str, Writer); 3] = [
        ("fleet", Sim::write_fleet_picture),
        ("contact", Sim::write_contact),
        ("mesh", Sim::write_mesh),
    ];

    #[test]
    fn the_picture_layers_do_not_see_the_true_links() {
        // Two worlds the station cannot tell apart: drones 5 and 6 cut off together, or each on its
        // own. Nothing either sends reaches the station or drones 1–4 while the cuts last, so the
        // station's state is the same in both, while in truth 5 and 6 are linked in one world only.
        let cut = |nodes| LinkCut {
            nodes,
            from_s: 20.0,
            to_s: 50.0,
        };
        let mut together = cut_world();
        let mut apart = Sim::new(
            Arc::new(radio_crossing_bundle(vec![cut(vec![5]), cut(vec![6])])),
            1,
        );
        let (mut a, mut b) = (Vec::new(), Vec::new());
        for _ in 0..300 {
            together.step();
            apart.step();
            let tick = together.tick();
            assert!(
                together.state.station == apart.state.station,
                "tick {tick}: the station's state"
            );
            for (name, write) in PICTURE {
                write(&together, &mut a);
                write(&apart, &mut b);
                assert_eq!(a, b, "tick {tick}: {name}");
            }
        }
        let (t, p) = (
            together.radio().unwrap().links(),
            apart.radio().unwrap().links(),
        );
        assert!(t.linked(5, 6) && !t.cut(5, 6), "together: linked");
        assert!(!p.linked(5, 6) && p.cut(5, 6), "apart: cut from each other");
        assert_eq!((t.component(6), p.component(6)), (5, 6));
        // The Truth lens's layer shows the difference: the 5–6 row is cut in one world only.
        together.write_radio_links(&mut a);
        apart.write_radio_links(&mut b);
        let row = |l: &[f32]| {
            l.chunks(RADIO_LINK_STRIDE)
                .find(|r| (r[0], r[1]) == (5.0, 6.0))
                .unwrap()[4]
        };
        assert_eq!((row(&a), row(&b)), (19.0, 11.0));
        // The station groups the silent pair by their reports, in both.
        together.write_contact(&mut a);
        assert_eq!(
            (a[4 * CONTACT_STRIDE + 6], a[5 * CONTACT_STRIDE + 6]),
            (5.0, 5.0)
        );
        for id in 0..=7 {
            assert_eq!(
                together.station_drone_info(id),
                apart.station_drone_info(id),
                "drone {id}"
            );
        }
    }

    #[test]
    fn the_picture_layers_and_the_station_card_read_no_drone_truth() {
        let mut s = cut_world();
        for _ in 0..300 {
            s.step();
        }
        // The same world, with every drone's truth and decision record poisoned.
        let mut poisoned = cut_world();
        poisoned.load_snapshot(&s.snapshot()).unwrap();
        for d in &mut poisoned.state.drones {
            d.kin = Kinematics {
                pos: Vec3::new(-5000.0, -5000.0, 9000.0),
                vel: Vec3::new(40.0, -40.0, 5.0),
            };
            d.record.activity = Activity::Idle;
            d.record.slot = None;
        }
        let (mut a, mut b) = (Vec::new(), Vec::new());
        s.write_drones(&mut a);
        poisoned.write_drones(&mut b);
        assert_ne!(a, b, "the truth layer draws the poison");
        for (name, write) in PICTURE {
            write(&s, &mut a);
            write(&poisoned, &mut b);
            assert_eq!(a, b, "{name}");
        }
        for id in 0..=7 {
            assert_eq!(
                s.station_drone_info(id),
                poisoned.station_drone_info(id),
                "drone {id}"
            );
        }
    }

    #[test]
    fn the_picture_layers_and_the_station_card_read_no_true_link_or_vehicle() {
        // The cut world at tick 300, with its whole channel replaced by an uncut world's, in which
        // drones 5 and 6 are in the station's component, and its vehicles by another seed's at the
        // same tick: other vehicles in other places, not the same ones reordered, so a reading
        // that does not depend on their order is caught too.
        let (mut s, mut uncut, mut other) = (
            cut_world(),
            Sim::new(Arc::new(radio_crossing_bundle(Vec::new())), 1),
            Sim::new(Arc::new(cut_world().bundle().clone()), 2),
        );
        for _ in 0..300 {
            s.step();
            uncut.step();
            other.step();
        }
        let mut poisoned = cut_world();
        poisoned.load_snapshot(&s.snapshot()).unwrap();
        poisoned.state.channel = uncut.state.channel.clone();
        poisoned.state.vehicles = other.state.vehicles.clone();
        assert_eq!(poisoned.state.vehicles.len(), s.state.vehicles.len());
        let place = |v: &crate::vehicles::VehicleState| (v.edge, v.s.to_bits());
        assert!(
            s.state.vehicles.iter().all(|v| poisoned
                .state
                .vehicles
                .iter()
                .all(|w| place(w) != place(v))),
            "no vehicle where one of the world's is"
        );
        let links = |s: &Sim| s.radio().unwrap().links().component(5);
        assert_eq!((links(&s), links(&poisoned)), (5, 0));
        let (mut a, mut b) = (Vec::new(), Vec::new());
        let truth: [(&str, Writer); 2] = [
            ("radio links", Sim::write_radio_links),
            ("vehicles", Sim::write_vehicles),
        ];
        for (name, write) in truth {
            write(&s, &mut a);
            write(&poisoned, &mut b);
            assert_ne!(a, b, "{name}: the Truth lens draws the poison");
        }
        for (name, write) in PICTURE {
            write(&s, &mut a);
            write(&poisoned, &mut b);
            assert_eq!(a, b, "{name}");
        }
        for id in 0..=7 {
            assert_eq!(
                s.station_drone_info(id),
                poisoned.station_drone_info(id),
                "drone {id}"
            );
        }
    }

    #[test]
    fn a_silent_custodians_slot_shows_only_by_its_report() {
        // Drones 1–3 are cut off over [60, 200) s, and custodians among them fall silent while the
        // operator picture moves on. Their stale held positions must not be matched against it.
        let mut s = Sim::new(
            Arc::new(radio_crossing_bundle(vec![LinkCut {
                nodes: vec![1, 2, 3],
                from_s: 60.0,
                to_s: 200.0,
            }])),
            1,
        );
        let mut c = Vec::new();
        let (mut silent, mut rematchable, mut heard_matched) = (0, 0, 0);
        while s.tick() < 1000 {
            s.step();
            s.write_contact(&mut c);
            for (row, (id, e)) in c.chunks(CONTACT_STRIDE).zip(s.station_fleet()) {
                let Some(h) = e.held else { continue };
                let card = s.station_drone_info(*id).unwrap();
                // The report's slot, heard or silent.
                let kind = if h.handover { 2.0 } else { 1.0 };
                assert_eq!((row[5], card.held), (kind, Some(h)));
                if row[1] == 1.0 {
                    assert_eq!(
                        (row[3], row[4], card.held_track),
                        (-1.0, -1.0, None),
                        "tick {}: silent drone {id} names no operator track",
                        s.tick()
                    );
                    silent += 1;
                    rematchable += usize::from(s.operator_track_for(h.slot.track, h.pos).is_some());
                } else {
                    heard_matched += usize::from(row[3] >= 0.0 && card.held_track.is_some());
                }
            }
        }
        assert!(
            rematchable > 0 && heard_matched > 0,
            "{silent} silent rows holding a slot, {rematchable} of them near some operator track; \
             {heard_matched} heard rows matched"
        );
        // The three silent drones' reports lie within the 3 km Crossing, so they are one display
        // group: one out, of three members.
        let mut m = Vec::new();
        s.write_mesh(&mut m);
        assert_eq!(
            (&m[..3], s.state.station.silent_groups().len()),
            (&[3.0, 6.0, 1.0][..], 3)
        );
    }

    #[test]
    fn the_cards_footprint_is_under_the_fleet_symbol_heard_or_silent() {
        // At tick 300 drone 1 is heard, reckoned for its report's age; drone 5 is silent, held where
        // the contact time's reckoning left it.
        let mut s = cut_world();
        for _ in 0..300 {
            s.step();
        }
        let mut f = Vec::new();
        s.write_fleet_picture(&mut f);
        let b = s.bundle();
        let ground =
            |p: Vec3| query::footprint(&b.scenario.sensor, &b.terrain, &s.mission().grid, p);
        for (id, contact) in [(1, Contact::Heard), (5, Contact::Silent)] {
            let card = s.station_drone_info(id).unwrap();
            let row = &f[(id as usize - 1) * FLEET_STRIDE..id as usize * FLEET_STRIDE];
            let p = card.picture_pos;
            assert_eq!(
                (card.contact, [p.e as f32, p.n as f32, p.u as f32]),
                (contact, [row[1], row[2], row[3]]),
                "drone {id}: the card's position is the FLEET symbol's"
            );
            assert_eq!(card.footprint, ground(p), "drone {id}");
            assert_ne!(
                card.footprint,
                ground(card.pos),
                "drone {id}: not at its report"
            );
        }
    }

    #[test]
    fn the_mesh_row_counts_the_scenarios_fleet_with_a_drone_never_heard() {
        // Drone 6 is cut off from the start, so the station holds no entry for it; the mast goes up
        // at 10 s.
        let mut b = radio_crossing_bundle(vec![LinkCut {
            nodes: vec![6],
            from_s: 0.0,
            to_s: 50.0,
        }]);
        b.scenario.mast = Some(MastSpec {
            height_m: 90.0,
            up_at_s: 10.0,
        });
        let mut s = Sim::new(Arc::new(b), 1);
        let mut m = Vec::new();
        let mut at = |s: &mut Sim, tick: u64| {
            while s.tick() < tick {
                s.step();
            }
            s.write_mesh(&mut m);
            m.clone()
        };
        let secs = |ticks: u64| (ticks as f64 * DT) as f32;
        // Drone 6 counts in the fleet from the start, and as silent once the contact time has run
        // since the run began, with no report to group it by.
        assert_eq!(at(&mut s, 50), [5.0, 6.0, 0.0, 0.0, 2.0]);
        assert_eq!(at(&mut s, 51), [5.0, 6.0, 0.0, secs(51), 2.0]);
        assert_eq!(at(&mut s, 99)[4], 2.0);
        assert_eq!(at(&mut s, 100)[4], 90.0, "the mast is up");
        assert_eq!(at(&mut s, 300), [5.0, 6.0, 0.0, secs(300), 90.0]);
        assert!(!s.station_fleet().contains_key(&6));
        let mut c = Vec::new();
        s.write_contact(&mut c);
        assert_eq!(c.len(), 5 * CONTACT_STRIDE, "a row per fleet entry");
        assert!(s.station_drone_info(6).is_none());
        // Heard again once the cut lifts.
        assert_eq!(at(&mut s, 520), [6.0, 6.0, 0.0, 0.0, 90.0]);
    }

    /// Operator track `t` where its own velocity puts it at the report of fleet entry `e`, `now`:
    /// where the station matches the report's held slot (`held_track_at`).
    fn at_report(t: &Track, e: &FleetEntry, now: u64) -> Vec2 {
        t.est.pos() - t.est.vel() * (now.saturating_sub(e.reported_tick) as f64 * DT)
    }

    #[test]
    fn the_contact_layer_names_the_operator_track_each_reported_slot_matches() {
        // Seed 3: from tick 815 a custodian's own track identity names another vehicle in the
        // operator picture, so the held slot's identity alone would name the wrong track.
        let mut s = Sim::new(Arc::new(crossing_bundle()), 3);
        let mut c = Vec::new();
        let (mut kinds, mut renamed) = ([0usize; 3], 0);
        for _ in 0..3000 {
            s.step();
            s.write_contact(&mut c);
            assert_eq!(c.len(), s.station_fleet().len() * CONTACT_STRIDE);
            let picture = s.operator_picture();
            for (row, (id, e)) in c.chunks(CONTACT_STRIDE).zip(s.station_fleet()) {
                assert_eq!(row[0], *id as f32);
                // The heartbeat's activity, not the drone's own record.
                assert_eq!(row[2], f32::from(activity_code(e.activity)));
                let card = s.station_drone_info(*id).unwrap();
                let Some(h) = e.held else {
                    assert_eq!(
                        (&row[3..6], card.held_track),
                        (&[-1.0, -1.0, 0.0][..], None)
                    );
                    kinds[0] += 1;
                    continue;
                };
                assert_eq!(row[5], if h.handover { 2.0 } else { 1.0 });
                kinds[row[5] as usize] += 1;
                // Each operator track at the report's tick, as the station matches the slot (review I-1).
                let nearest = picture
                    .iter()
                    .map(|t| (at_report(t, e, s.tick()) - h.pos).norm())
                    .fold(f64::INFINITY, f64::min);
                match card.held_track {
                    Some(t) => {
                        assert_eq!((row[3], row[4]), (t.origin as f32, t.seq as f32));
                        let op = picture.iter().find(|x| x.id == t).unwrap();
                        let gap = (at_report(op, e, s.tick()) - h.pos).norm();
                        assert!(gap <= LINK_MATCH_M && gap == nearest, "{gap} m");
                        renamed += usize::from(t != h.slot.track);
                    }
                    None => {
                        assert_eq!((row[3], row[4]), (-1.0, -1.0));
                        assert!(nearest > LINK_MATCH_M);
                    }
                }
            }
        }
        assert!(
            kinds.iter().all(|&k| k > 0) && renamed > 0,
            "none, custody, handover: {kinds:?}; another identity: {renamed}"
        );
    }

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
                // A link is the station's (M2 §9; departure 5 retired): the drone's last heartbeat held a slot, and the
                // linked operator track, at the report's tick, lies within `LINK_MATCH_M` of the position that slot reported.
                let drone = l[0] as NodeId;
                let e = &s.station_fleet()[&drone];
                let held = e
                    .held
                    .expect("a link names a drone whose last heartbeat held a slot");
                assert_eq!(
                    l[3] == 1.0,
                    held.handover,
                    "tick {}: drone {drone}'s link kind is its heartbeat's",
                    s.tick()
                );
                let id = TrackId {
                    origin: l[1] as u32,
                    seq: l[2] as u32,
                };
                let op = picture
                    .iter()
                    .find(|t| t.id == id)
                    .unwrap_or_else(|| panic!("{id:?} is an operator track"));
                // Nearness is not truth: a neighbouring vehicle's track can still be the nearest (`custody_quality`).
                let gap = (at_report(op, e, s.tick()) - held.pos).norm();
                assert!(
                    gap <= LINK_MATCH_M,
                    "tick {}: drone {drone} links to {id:?}, {gap:.0} m from the slot its last heartbeat reported",
                    s.tick()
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

    /// A confirmed operator track `id` at (e, n) moving (ve, vn) m/s: the station's estimate now.
    fn op_track(id: TrackId, e: f64, n: f64, ve: f64, vn: f64) -> Track {
        let mut p = [[0.0; 4]; 4];
        for (k, row) in p.iter_mut().enumerate() {
            row[k] = 25.0;
        }
        Track::confirmed(
            id,
            Estimate {
                x: [e, n, ve, vn],
                p,
            },
            0,
        )
    }

    /// The fleet entry of a drone whose heartbeat, sent at tick `reported`, held a custody slot on
    /// `track` at `pos`.
    fn holding(track: TrackId, pos: Vec2, reported: u64) -> FleetEntry {
        FleetEntry {
            pos: Vec3 {
                e: pos.e,
                n: pos.n,
                u: 400.0,
            },
            vel: Vec3::ZERO,
            reported_tick: reported,
            activity: Activity::Custody,
            held: Some(Held {
                slot: SlotId { track, index: 0 },
                pos,
                handover: false,
            }),
            heard_station: None,
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        }
    }

    #[test]
    fn a_heartbeats_slot_is_matched_at_its_report_so_a_passing_vehicle_never_takes_the_link() {
        // Two vehicles pass on one road: A (the held one, identity 4.1) eastbound at 10 m/s, B (9.2)
        // westbound at 10 m/s. The drone's heartbeat sent at tick 100 put A at the origin. 8 ticks
        // (0.8 s) later the station has A 8 m east of that point and B, oncoming, 5 m west of it.
        // Matched against the picture now, B is the nearer and takes the link (the flicker, review
        // I-1); moved back to the report's tick, A stands on the point and B 3 m east of it.
        let (a, b) = (TrackId { origin: 4, seq: 1 }, TrackId { origin: 9, seq: 2 });
        let origin = Vec2::new(0.0, 0.0);
        let picture = [
            op_track(a, 8.0, 0.0, 10.0, 0.0),
            op_track(b, -5.0, 0.0, -10.0, 0.0),
        ];
        // The premise: by the picture now, B is the nearer.
        assert_eq!(nearest_track_at(&picture, a, origin, 0.0), Some(b));
        let e = holding(a, origin, 100);
        assert_eq!(held_track_at(&picture, &e, 108, 50), Some(a));
        // On the report's own tick nothing moves back.
        let then = [
            op_track(a, 0.0, 0.0, 10.0, 0.0),
            op_track(b, 3.0, 0.0, -10.0, 0.0),
        ];
        assert_eq!(held_track_at(&then, &e, 100, 50), Some(a));
        // The slot naming B's identity changes nothing: position decides, identity only breaks ties.
        assert_eq!(
            held_track_at(&picture, &holding(b, origin, 100), 108, 50),
            Some(a)
        );
        // Silent (the report older than the contact time): no link, however near.
        assert_eq!(held_track_at(&picture, &e, 151, 50), None);
    }

    #[test]
    fn the_heartbeat_match_is_gated_at_link_match_m_at_the_reports_tick() {
        // Review m-2: the gate on the heartbeat path. A still track 99 m from the reported point links;
        // 101 m does not.
        let a = TrackId { origin: 4, seq: 1 };
        let e = holding(a, Vec2::new(0.0, 0.0), 100);
        assert_eq!(
            held_track_at(&[op_track(a, 99.0, 0.0, 0.0, 0.0)], &e, 104, 50),
            Some(a)
        );
        assert_eq!(
            held_track_at(&[op_track(a, 101.0, 0.0, 0.0, 0.0)], &e, 104, 50),
            None
        );
        // The gate is taken at the report's tick, 0.4 s back: eastbound at 10 m/s, 103 m off now is
        // 99 m then (a link); westbound, 97 m off now is 101 m then (none).
        assert_eq!(
            held_track_at(&[op_track(a, 103.0, 0.0, 10.0, 0.0)], &e, 104, 50),
            Some(a)
        );
        assert_eq!(
            held_track_at(&[op_track(a, 97.0, 0.0, -10.0, 0.0)], &e, 104, 50),
            None
        );
    }

    #[test]
    fn an_exact_tie_goes_to_the_slots_identity_else_the_lower_identity() {
        // Two still tracks 10 m either side of the reported point: the slot's own identity wins the tie, and a slot naming
        // neither leaves it to the lower identity.
        let (a, b, c) = (
            TrackId { origin: 4, seq: 1 },
            TrackId { origin: 9, seq: 2 },
            TrackId { origin: 7, seq: 7 },
        );
        let picture = [
            op_track(a, -10.0, 0.0, 0.0, 0.0),
            op_track(b, 10.0, 0.0, 0.0, 0.0),
        ];
        let origin = Vec2::new(0.0, 0.0);
        assert_eq!(
            held_track_at(&picture, &holding(b, origin, 100), 104, 50),
            Some(b)
        );
        assert_eq!(
            held_track_at(&picture, &holding(a, origin, 100), 104, 50),
            Some(a)
        );
        assert_eq!(
            held_track_at(&picture, &holding(c, origin, 100), 104, 50),
            Some(a)
        );
    }
}
