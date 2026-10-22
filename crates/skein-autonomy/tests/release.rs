//! The station's release of climbed drones (M2 spec §7.3; this plan's R15–R19), on the flat test world, every link inside
//! free-space range. The station-known graph comes from the neighbor lists the heartbeats carry.

mod common;
use common::{World, station_view, world};
use skein_autonomy::StationBrain;
use skein_model::geom::Vec3;
use skein_model::msg::{Dest, Heartbeat, Message, NodeId, Payload, RelayPlan};
use skein_model::radio_observation::{
    RadioMeasurement, RadioNeighbor, RadioObservation, RadioReport,
};
use skein_model::view::{Activity, StationIntents};

/// A radio heartbeat from `from` at `sent_tick`: fresh contact with the station (`heard_station`), climbed or not, its
/// value, the nodes its radio lists, and its level.
fn beat(
    from: NodeId,
    sent_tick: u64,
    heard_station: u64,
    climbed: bool,
    value: f64,
    lists: &[NodeId],
    noise_dbm: f64,
) -> Message {
    let at = Vec3::new(
        1000.0 + 100.0 * f64::from(from),
        1500.0,
        500.0 + if climbed { 400.0 } else { 250.0 },
    );
    Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::RadioHeartbeat {
            heartbeat: Heartbeat {
                pos: at,
                vel: Vec3::ZERO,
                activity: Activity::Search,
                held: None,
                heard_station: Some(heard_station),
                intent_version: 0,
                climbed,
                value,
                guarded: false,
            },
            radio: RadioReport {
                noise_dbm: Some(noise_dbm),
                measured_tick: Some(sent_tick),
                window_start_tick: Some(sent_tick),
                jammed: false,
                neighbors: lists
                    .iter()
                    .map(|&n| RadioNeighbor {
                        node: n,
                        received_dbm: -60.0,
                        heard_tick: sent_tick,
                    })
                    .collect(),
            },
        },
    }
}

/// One station step with the station's own neighbor table `own`; returns the plans it sent.
fn step(
    w: &World,
    s: &mut StationBrain,
    tick: u64,
    inbox: &[Message],
    own: &[NodeId],
) -> Vec<RelayPlan> {
    step_measuring(w, s, tick, inbox, own, None)
}

/// `step`, the station's radio also measuring `noise_0` this tick (its own level, from the third such step).
fn step_measuring(
    w: &World,
    s: &mut StationBrain,
    tick: u64,
    inbox: &[Message],
    own: &[NodeId],
    noise_0: Option<f64>,
) -> Vec<RelayPlan> {
    let obs = RadioObservation {
        measurement: noise_0.map(|noise_dbm| RadioMeasurement { tick, noise_dbm }),
        neighbors: own
            .iter()
            .map(|&n| RadioNeighbor {
                node: n,
                received_dbm: -60.0,
                heard_tick: tick,
            })
            .collect(),
    };
    let mut view = station_view(w, tick, inbox);
    view.radio_observation = Some(&obs);
    let mut out = StationIntents::default();
    s.decide(&view, &mut out);
    out.outbox
        .into_iter()
        .filter_map(|o| match o.payload {
            Payload::RelayPlan(p) => Some(p),
            _ => None,
        })
        .collect()
}

/// Parallel helpers. The station lists 1 and 2; 1 and 2 list the station and 3; 3 lists 1 and 2. All three are heard every
/// 10 ticks but deaf (their reported `heard_station` stuck at 0) from tick 101, so the groupings at 150 and 200 hold
/// {1, 2, 3}. Drones 1 and 2 report `climbed` from 250, so each serves {1, 2, 3}. They hear the station again from 300, and
/// 3 from 400. Drone 4, which no node lists, hears the station until its last heartbeat at 249 and is silent from 300: in no
/// grouping with them, it keeps a drone cut off at every turn, so the trigger is the served members' 10 s. With no drone
/// cut off, §7.3's "or while no drone is cut off" would pass the trigger at 400.
fn parallel(w: &World, s: &mut StationBrain, until: u64, noise_1: f64) -> Vec<(u64, RelayPlan)> {
    parallel_levels(w, s, until, |_| noise_1, None, -102.0)
}

/// `parallel`, with drone 1's level by the tick it is sent, the station's measured level and drone 3's level.
fn parallel_levels(
    w: &World,
    s: &mut StationBrain,
    until: u64,
    noise_1: impl Fn(u64) -> f64,
    noise_0: Option<f64>,
    noise_3: f64,
) -> Vec<(u64, RelayPlan)> {
    let mut plans = Vec::new();
    for t in (10..=until).step_by(10) {
        let hs = |from: u64| if t < from { 0 } else { t - 1 };
        let mut inbox = vec![
            beat(1, t - 1, hs(300), t >= 250, 0.1, &[0, 3], noise_1(t - 1)),
            beat(2, t - 1, hs(300), t >= 250, 0.2, &[0, 3], -102.0),
            beat(3, t - 1, hs(400), false, 0.5, &[1, 2], noise_3),
        ];
        if t <= 250 {
            inbox.push(beat(4, t - 1, t - 1, false, 0.9, &[], -102.0));
        }
        plans.extend(
            step_measuring(w, s, t, &inbox, &[1, 2], noise_0)
                .into_iter()
                .map(|p| (t, p)),
        );
    }
    plans
}

#[test]
fn a_helper_is_released_after_its_members_are_reconnected_for_10_s_and_two_parallel_helpers_never_together()
 {
    let w = world();
    let mut s = StationBrain::default();
    let plans = parallel(&w, &mut s, 1600, -102.0);
    // Not vacuous: drone 4 was last heard at 249, so a drone is cut off at every turn from 300 and the trigger at 400 is the
    // served members' 10 s alone.
    assert_eq!(s.fleet()[&4].reported_tick, 249);
    assert_eq!(
        s.releases().helpers().keys().copied().collect::<Vec<_>>(),
        vec![1, 2]
    );
    assert_eq!(
        s.releases().helpers()[&1].served,
        vec![1, 2, 3],
        "the group at the last grouping before the flag"
    );
    // 1 and 2 are reconnected from 300 and 3 from 400. The turns at 300 and 400 wait for 3's 10 s. The turn at 500 releases
    // the lower value, 1: from its pre-climb altitude, 250 m, it closes 43.5 dB to the station 470 m off. At 600, releasing 2
    // too would cut 3 off, so it is refused.
    assert_eq!(
        plans.first().map(|(t, p)| (*t, p.clone())),
        Some((
            500,
            RelayPlan {
                seq: 1,
                release: vec![1]
            }
        ))
    );
    assert!(
        plans.iter().all(|(_, p)| p.release == vec![1]),
        "never both"
    );
    assert!(
        plans.windows(2).all(|w| w[1].0 - w[0].0 <= 50),
        "re-broadcast every 5 s while non-empty"
    );
}

#[test]
fn a_climber_whose_own_link_would_not_clear_13_db_both_ways_is_kept() {
    let w = world();
    let mut s = StationBrain::default();
    // Drone 1 measured −40 dBm before and after climbing: no link into it clears 13 dB, so it stays; 2 is released instead.
    let plans = parallel(&w, &mut s, 600, -40.0);
    assert_eq!(plans.first().map(|(_, p)| p.release.clone()), Some(vec![2]));
}

/// R18 and §7.3's own link: the climber's receiver NI is the larger of its pre-climb and current levels, and the link's far
/// end is a component node that is no helper.
#[test]
fn a_climbers_own_link_counts_its_pre_climb_level_and_never_ends_at_another_helper() {
    let w = world();
    // Drone 1 measured −40 dBm before climbing and −102 after: the larger keeps it, so 2 is released instead.
    let plans = parallel_levels(
        &w,
        &mut StationBrain::default(),
        600,
        |sent| if sent < 249 { -40.0 } else { -102.0 },
        None,
        -102.0,
    );
    assert_eq!(
        plans.first().map(|(t, p)| (*t, p.release.clone())),
        Some((500, vec![2]))
    );
    // The station and drone 3 at −40 dBm: each climber's only link clearing 13 dB both ways runs to the other climber, a
    // helper, so neither is released.
    let mut s = StationBrain::default();
    let plans = parallel_levels(&w, &mut s, 1000, |_| -102.0, Some(-40.0), -40.0);
    assert_eq!(
        s.radio_report().and_then(|r| r.noise_dbm),
        Some(-40.0),
        "not vacuous: the station's own level"
    );
    assert_eq!(
        s.releases().helpers().keys().copied().collect::<Vec<_>>(),
        vec![1, 2],
        "not vacuous: both are helpers"
    );
    assert!(plans.is_empty(), "{plans:?}");
}

/// R18: the own link runs from the drone's current position at its pre-climb altitude, not from where it flies climbed.
#[test]
fn a_climbers_own_link_runs_from_its_pre_climb_altitude() {
    let w = world();
    let mut s = StationBrain::default();
    // The station at −72 dBm and drone 3 at −40: drone 1's only candidate is its uplink to the station, 13.5 dB from 250 m
    // (470.6 m off) but 11.9 dB from 400 m (564.3 m off). From the pre-climb altitude it clears 13 dB, so 1 is released.
    let plans = parallel_levels(&w, &mut s, 600, |_| -102.0, Some(-72.0), -40.0);
    assert_eq!(
        s.radio_report().and_then(|r| r.noise_dbm),
        Some(-72.0),
        "not vacuous: the station's own level"
    );
    assert_eq!(
        plans.first().map(|(t, p)| (*t, p.release.clone())),
        Some((500, vec![1]))
    );
}

#[test]
fn a_descended_drone_leaves_the_release_list_and_a_new_seq_goes_out_only_while_it_is_non_empty() {
    let w = world();
    let mut s = StationBrain::default();
    parallel(&w, &mut s, 600, -102.0);
    assert_eq!(s.releases().released(), &[1]);
    let after = step(
        &w,
        &mut s,
        610,
        &[beat(1, 609, 609, false, 0.1, &[0, 3], -102.0)],
        &[1, 2],
    );
    assert!(
        after.is_empty()
            && s.releases().released().is_empty()
            && !s.releases().helpers().contains_key(&1)
    );
}

#[test]
fn a_restore_inside_a_release_turn_resumes_identically() {
    let w = world();
    let mut direct = StationBrain::default();
    parallel(&w, &mut direct, 450, -102.0);
    let mut restored = direct.clone();
    // Clone is the in-crate stand-in; the engine's snapshot round trip is Task 9's Stranded resume test.
    let mut sent = 0;
    for t in (460..=800).step_by(10) {
        let inbox = [
            beat(1, t - 1, t - 1, true, 0.1, &[0, 3], -102.0),
            beat(2, t - 1, t - 1, true, 0.2, &[0, 3], -102.0),
            beat(3, t - 1, t - 1, false, 0.5, &[1, 2], -102.0),
        ];
        let plans = step(&w, &mut direct, t, &inbox, &[1, 2]);
        assert_eq!(
            plans,
            step(&w, &mut restored, t, &inbox, &[1, 2]),
            "tick {t}"
        );
        sent += plans.len();
    }
    assert!(
        sent > 0,
        "not vacuous: the turn at 500 releases inside the window"
    );
}

/// The controller's ruling on R15: a released drone the station loses, silent or deaf by its `heard_station`'s age, leaves
/// the release list. Heard again still climbed, it is a helper again, listed only once it passes §7.3's checks afresh: the
/// trigger's 10 s (drone 4 keeps a drone cut off), and its own link, which a raised level fails for good.
#[test]
fn a_released_drone_cut_off_leaves_the_list_and_heard_again_climbed_waits_for_the_checks() {
    // (deaf rather than silent, the tick the station counts drone 1 cut off, the tick it is heard reconnected again, its
    // level from then, whether it is listed again 10 s later)
    for (deaf, cut, back, noise_1, relisted) in [
        (false, 650, 700, -102.0, true),
        (true, 700, 800, -102.0, true),
        (false, 650, 700, -40.0, false),
    ] {
        let w = world();
        let mut s = StationBrain::default();
        parallel(&w, &mut s, 600, -102.0);
        assert_eq!(s.releases().released(), &[1], "released at 500");
        for t in (610..=back + 200).step_by(10) {
            let mut inbox = vec![
                beat(2, t - 1, t - 1, true, 0.2, &[0, 3], -102.0),
                beat(3, t - 1, t - 1, false, 0.5, &[1, 2], -102.0),
            ];
            // Silent: no heartbeat, and the station's own table drops it. Deaf: heard, its `heard_station` stuck at 599 and
            // the station gone from its list, so it counts cut off from 700.
            if t >= back {
                inbox.push(beat(1, t - 1, t - 1, true, 0.1, &[0, 3], noise_1));
            } else if deaf {
                inbox.push(beat(1, t - 1, 599, true, 0.1, &[3], -102.0));
            }
            let own: &[NodeId] = if t >= back || deaf { &[1, 2] } else { &[2] };
            let plans = step(&w, &mut s, t, &inbox, own);
            let listed = t < cut || (relisted && t >= back + 100);
            let case = format!("deaf {deaf}, level {noise_1}, tick {t}");
            assert_eq!(s.releases().released().contains(&1), listed, "{case}");
            assert!(
                plans.iter().all(|p| p.release.contains(&1) == listed),
                "{case}: {plans:?}"
            );
            assert!(
                s.releases().helpers().contains_key(&1),
                "{case}: still a helper"
            );
            if t == back + 100 {
                // Seq 2 dropped drone 1 and sent nothing; seq 3 is the turn 10 s after it was heard again: drone 1 itself,
                // or, its own link failing, drone 2.
                let release = if relisted { vec![1] } else { vec![2] };
                assert_eq!(plans, vec![RelayPlan { seq: 3, release }], "{case}");
            }
        }
    }
}
