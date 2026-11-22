//! The station's knowledge of its fleet's contact (M2 spec §7.2, §9). A drone is heard within 5 s of
//! its last heartbeat, and silent after. Silent drones are grouped by the links the model predicts
//! between their last reports.

use proptest::prelude::*;
use skein_autonomy::station::{Contact, StationBrain};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::CellGrid;
use skein_model::msg::{Dest, Heartbeat, Message, PatrolArea, Payload};
use skein_model::params::{CustodyParams, DroneParams, SensorParams, TrackingParams};
use skein_model::radio::{RadioParams, drones_linked};
use skein_model::roads::RoadGraph;
use skein_model::terrain::Terrain;
use skein_model::view::{Activity, MissionPublic, PublicMap, StationIntents, StationView};
use std::collections::BTreeMap;

struct World {
    terrain: Terrain,
    roads: RoadGraph,
    mission: MissionPublic,
    tracking: TrackingParams,
    radio: RadioParams,
    drone: DroneParams,
    sensor: SensorParams,
    custody: CustodyParams,
}

/// Flat and 30 km square: a pair more than 10 km apart has no link.
fn world() -> World {
    let c = Vec2::new(15_000.0, 15_000.0);
    World {
        terrain: Terrain::from_heights("flat", 2, 2, 30_000.0, vec![0.0; 4]).unwrap(),
        roads: RoadGraph::empty(),
        mission: MissionPublic::new(
            c,
            PatrolArea {
                center: c,
                radius: 1000.0,
            },
            Vec::new(),
            CellGrid::covering(30_000.0, 30_000.0, 1000.0),
        ),
        tracking: TrackingParams::default(),
        radio: RadioParams::default(),
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        custody: CustodyParams::default(),
    }
}

fn contact_ticks(w: &World) -> u64 {
    TrackingParams::ticks(w.radio.contact_s, 0.1)
}

/// A heartbeat from 250 m up.
fn beat(from: u32, sent_tick: u64, e: f64, n: f64) -> Message {
    beat_at(from, sent_tick, Vec3::new(e, n, 250.0))
}

fn beat_at(from: u32, sent_tick: u64, pos: Vec3) -> Message {
    let hb = Heartbeat {
        pos,
        vel: Vec3::ZERO,
        activity: Activity::Search,
        held: None,
        heard_station: None,
        intent_version: 0,
        climbed: false,
        value: 0.0,
        guarded: false,
    };
    Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Heartbeat(hb),
    }
}

fn step(w: &World, s: &mut StationBrain, tick: u64, inbox: &[Message]) {
    let map = PublicMap {
        terrain: &w.terrain,
        roads: &w.roads,
    };
    let view = StationView {
        tick,
        dt: 0.1,
        inbox,
        operator_inputs: &[],
        map,
        mission: &w.mission,
        tracking: &w.tracking,
        radio: &w.radio,
        radio_observation: None,
        antenna_m: 2.0,
        drone: &w.drone,
        sensor: &w.sensor,
        custody: &w.custody,
    };
    s.decide(&view, &mut StationIntents::default());
}

#[test]
fn a_drone_is_heard_for_5_s_after_its_heartbeat_then_silent() {
    let (w, mut s) = (world(), StationBrain::default());
    step(&w, &mut s, 11, &[beat(1, 10, 1000.0, 1000.0)]);
    let k = contact_ticks(&w);
    assert_eq!(
        (
            s.fleet()[&1].contact(10 + k, k),
            s.fleet()[&1].contact(11 + k, k)
        ),
        (Contact::Heard, Contact::Silent)
    );
}

#[test]
fn silent_drones_group_by_the_links_between_their_last_reports() {
    let (w, mut s) = (world(), StationBrain::default());
    step(
        &w,
        &mut s,
        11,
        &[
            beat(1, 10, 1000.0, 1000.0),
            beat(2, 10, 3000.0, 1000.0),
            beat(3, 10, 25_000.0, 25_000.0),
        ],
    );
    for tick in 12..=70u64 {
        let inbox = if tick.is_multiple_of(10) {
            vec![beat(4, tick - 1, 15_000.0, 15_000.0)]
        } else {
            Vec::new()
        };
        step(&w, &mut s, tick, &inbox);
    }
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 1), (3, 3)]));
    step(&w, &mut s, 81, &[beat(2, 80, 3000.0, 1000.0)]);
    assert_eq!(
        s.silent_groups(),
        &BTreeMap::from([(1, 1), (3, 3)]),
        "drone 2 is heard again"
    );
}

#[test]
fn silent_drones_group_by_their_last_reports() {
    // Two drones 19 km apart when last heard stand in separate groups. The station knows nothing
    // else of where they are.
    let (w, mut s) = (world(), StationBrain::default());
    step(
        &w,
        &mut s,
        11,
        &[beat(1, 10, 1000.0, 1000.0), beat(2, 10, 20_000.0, 1000.0)],
    );
    step(&w, &mut s, 70, &[]);
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 2)]));
}

#[test]
fn silent_drones_linked_only_through_a_third_share_its_group() {
    // Single linkage: 1 and 3 are 16 km apart, beyond a drone link, but each is 8 km from 2. The
    // group is labeled by its lowest id, though 1 links only to 2.
    let (w, mut s) = (world(), StationBrain::default());
    step(
        &w,
        &mut s,
        11,
        &[
            beat(3, 10, 17_000.0, 1000.0),
            beat(1, 10, 1000.0, 1000.0),
            beat(2, 10, 9000.0, 1000.0),
        ],
    );
    step(&w, &mut s, 70, &[]);
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 1), (3, 1)]));
}

#[test]
fn a_drone_that_falls_silent_again_regroups_by_its_new_report() {
    // The station's link predictions follow the reports: drone 2, heard again from 19 km away, no
    // longer shares drone 1's group when it falls silent there.
    let (w, mut s) = (world(), StationBrain::default());
    step(
        &w,
        &mut s,
        11,
        &[beat(1, 10, 1000.0, 1000.0), beat(2, 10, 3000.0, 1000.0)],
    );
    step(&w, &mut s, 70, &[]);
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 1)]));
    step(&w, &mut s, 71, &[beat(2, 70, 20_000.0, 1000.0)]);
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1)]));
    step(&w, &mut s, 130, &[]);
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 2)]));
}

#[test]
fn a_link_prediction_is_reused_only_for_the_positions_it_was_made_from() {
    // The station keeps a heartbeat whose tick equals the one it holds, so a report's tick alone
    // does not fix its position. Here drone 2's report of tick 10 is replaced while both are
    // silent, and the pair is predicted again from the new position.
    let (w, mut s) = (world(), StationBrain::default());
    step(
        &w,
        &mut s,
        11,
        &[beat(1, 10, 1000.0, 1000.0), beat(2, 10, 3000.0, 1000.0)],
    );
    step(&w, &mut s, 70, &[]);
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 1)]));
    step(&w, &mut s, 71, &[beat(2, 10, 20_000.0, 1000.0)]);
    assert_eq!(s.fleet()[&2].pos.e, 20_000.0);
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 2)]));
}

#[test]
fn a_link_prediction_follows_a_report_that_changes_only_its_altitude() {
    // 9.9 km apart, both 250 m up: free space is 119.96 dB, inside the 120 dB drone budget. With
    // drone 2 raised 1,500 m the slant is 10.01 km and 120.06 dB, beyond it. Over flat ground the
    // knife-edge adds nothing either way.
    let (w, mut s) = (world(), StationBrain::default());
    step(
        &w,
        &mut s,
        11,
        &[beat(1, 10, 1000.0, 1000.0), beat(2, 10, 10_900.0, 1000.0)],
    );
    step(&w, &mut s, 70, &[]);
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 1)]));
    step(
        &w,
        &mut s,
        71,
        &[beat_at(2, 10, Vec3::new(10_900.0, 1000.0, 1750.0))],
    );
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 2)]));
}

/// The display groups from scratch at `now`: single linkage by `drones_linked` over the silent
/// drones' last reports, each labeled by its lowest id, with no memo.
fn groups_from_scratch(w: &World, s: &StationBrain, now: u64) -> BTreeMap<u32, u32> {
    let k = contact_ticks(w);
    let silent: Vec<(u32, Vec3)> = s
        .fleet()
        .iter()
        .filter(|(_, e)| e.contact(now, k) == Contact::Silent)
        .map(|(&id, e)| (id, e.pos))
        .collect();
    let n = silent.len();
    let linked: Vec<bool> = (0..n * n)
        .map(|c| {
            let (i, j) = (c / n, c % n);
            i != j && drones_linked(&w.terrain, silent[i].1, silent[j].1, &w.radio)
        })
        .collect();
    let mut label: Vec<u32> = silent.iter().map(|&(id, _)| id).collect();
    loop {
        let next: Vec<u32> = (0..n)
            .map(|i| {
                (0..n)
                    .filter(|&j| linked[i * n + j])
                    .map(|j| label[j])
                    .fold(label[i], u32::min)
            })
            .collect();
        if next == label {
            break;
        }
        label = next;
    }
    silent.iter().map(|&(id, _)| id).zip(label).collect()
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Drones report from random places and altitudes at random gaps, some longer than the contact
    /// rule, so they fall silent and are heard again. In a 12 km box between 100 and 2,500 m up,
    /// some pairs' links turn on altitude. After every step the station's groups are those
    /// computed from scratch from its reports, so its memo never changes a result.
    #[test]
    fn the_groups_are_always_those_computed_from_scratch_from_the_reports(
        reports in proptest::collection::vec(
            proptest::collection::vec(
                (1u64..=90, 0.0f64..12_000.0, 0.0f64..12_000.0, 100.0f64..2500.0),
                1..=4,
            ),
            2..=6,
        ),
    ) {
        // Flat ground, so the profile step changes no loss; a coarse one keeps the test fast.
        let mut w = world();
        w.radio.profile_step_m = 1000.0;
        let mut inboxes: BTreeMap<u64, Vec<Message>> = BTreeMap::new();
        for (d, list) in reports.iter().enumerate() {
            let mut sent = 0;
            for &(gap, e, n, u) in list {
                sent += gap;
                let msg = beat_at(d as u32 + 1, sent, Vec3::new(e, n, u));
                inboxes.entry(sent + 1).or_default().push(msg);
            }
        }
        let mut s = StationBrain::default();
        let mut silent_seen = 0;
        for tick in 1..=420u64 {
            step(&w, &mut s, tick, inboxes.get(&tick).map_or(&[], Vec::as_slice));
            let expected = groups_from_scratch(&w, &s, tick);
            prop_assert_eq!(s.silent_groups(), &expected, "tick {}", tick);
            silent_seen += expected.len();
        }
        prop_assert!(silent_seen > 0, "every drone falls silent after its last report");
    }
}
