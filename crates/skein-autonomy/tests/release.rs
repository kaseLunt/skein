//! The station's release of climbed drones (M2 spec §7.3; this plan's R15–R19), on the flat test world, every link inside
//! free-space range. The station-known graph comes from the neighbor lists the heartbeats carry.

mod common;
use common::{GROUND_M, World, station_view, world};
use skein_autonomy::StationBrain;
use skein_autonomy::climb::Stranded;
use skein_model::geom::Vec3;
use skein_model::msg::{Dest, GROUND_STATION, Heartbeat, Message, NodeId, Payload, RelayPlan};
use skein_model::params::Helpers;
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
    let agl = if climbed { 400.0 } else { 250.0 };
    beat_at(
        from,
        sent_tick,
        heard_station,
        (climbed, agl),
        value,
        lists,
        noise_dbm,
    )
}

/// `beat`, with the drone `agl` meters above the ground whatever its `climbed` flag says: a released drone on its way down.
fn beat_at(
    from: NodeId,
    sent_tick: u64,
    heard_station: u64,
    (climbed, agl): (bool, f64),
    value: f64,
    lists: &[NodeId],
    noise_dbm: f64,
) -> Message {
    let at = Vec3::new(1000.0 + 100.0 * f64::from(from), 1500.0, GROUND_M + agl);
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
    parallel_with(
        w,
        s,
        until,
        &Parallel {
            noise_1: (noise_1, noise_1),
            ..Parallel::default()
        },
    )
}

/// `parallel`'s world and its variants; the default is `parallel`'s at −102 dBm.
struct Parallel {
    /// Drone 1's level before its climb (sent before 249) and from it, dBm.
    noise_1: (f64, f64),
    /// The station's own measured level, if it measures one, and drone 3's.
    noise_0: Option<f64>,
    noise_3: f64,
    value_2: f64,
    /// When drone 3 hears the station again, and the nodes it lists.
    back_3: u64,
    lists_3: Vec<NodeId>,
    /// The station's own neighbor table.
    own: Vec<NodeId>,
    drone_4: bool,
    /// Drone 5, first heard from this tick already climbed, at the lowest value, and the nodes it lists.
    climbed_5: Option<u64>,
    lists_5: Vec<NodeId>,
}

impl Default for Parallel {
    fn default() -> Self {
        Self {
            noise_1: (-102.0, -102.0),
            noise_0: None,
            noise_3: -102.0,
            value_2: 0.2,
            back_3: 400,
            lists_3: vec![1, 2],
            own: vec![1, 2],
            drone_4: true,
            climbed_5: None,
            lists_5: vec![0],
        }
    }
}

fn parallel_with(
    w: &World,
    s: &mut StationBrain,
    until: u64,
    p: &Parallel,
) -> Vec<(u64, RelayPlan)> {
    let mut plans = Vec::new();
    for t in (10..=until).step_by(10) {
        let hs = |from: u64| if t < from { 0 } else { t - 1 };
        let noise_1 = if t < 250 { p.noise_1.0 } else { p.noise_1.1 };
        let mut inbox = vec![
            beat(1, t - 1, hs(300), t >= 250, 0.1, &[0, 3], noise_1),
            beat(2, t - 1, hs(300), t >= 250, p.value_2, &[0, 3], -102.0),
            beat(3, t - 1, hs(p.back_3), false, 0.5, &p.lists_3, p.noise_3),
        ];
        if p.drone_4 && t <= 250 {
            inbox.push(beat(4, t - 1, t - 1, false, 0.9, &[], -102.0));
        }
        if p.climbed_5.is_some_and(|from| t >= from) {
            inbox.push(beat(5, t - 1, t - 1, true, 0.0, &p.lists_5, -102.0));
        }
        plans.extend(
            step_measuring(w, s, t, &inbox, &p.own, p.noise_0)
                .into_iter()
                .map(|p| (t, p)),
        );
    }
    plans
}

/// `plan`, sent every 5 s from `from` through `until`.
fn every_5_s(from: u64, until: u64, plan: &RelayPlan) -> Vec<(u64, RelayPlan)> {
    (from..=until)
        .step_by(50)
        .map(|t| (t, plan.clone()))
        .collect()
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
    // too would cut 3 off, so it is refused, never both. The list goes out every 5 s while non-empty, under one seq.
    let one = RelayPlan {
        seq: 1,
        release: vec![1],
    };
    assert_eq!(plans, every_5_s(500, 1600, &one));
}

/// §7.3's "or while no drone is cut off": the brief's own world, without drone 4. Drone 3 is reconnected at 400, not yet for
/// 10 s, but no drone is cut off there, so the trigger passes at 400.
#[test]
fn with_no_drone_cut_off_the_trigger_passes_before_the_members_10_s() {
    let w = world();
    let plans = parallel_with(
        &w,
        &mut StationBrain::default(),
        600,
        &Parallel {
            drone_4: false,
            ..Parallel::default()
        },
    );
    assert_eq!(
        plans.first(),
        Some(&(
            400,
            RelayPlan {
                seq: 1,
                release: vec![1]
            }
        ))
    );
}

/// R19, one release per turn: drone 3 also links to the station itself, so both helpers pass every check at 500. 1, the
/// lower value, goes at 500, and 2 only at the next turn.
#[test]
fn two_helpers_both_free_to_leave_are_released_one_turn_apart() {
    let w = world();
    let p = Parallel {
        lists_3: vec![0, 1, 2],
        own: vec![1, 2, 3],
        ..Parallel::default()
    };
    let plans = parallel_with(&w, &mut StationBrain::default(), 700, &p);
    let mut want = every_5_s(
        500,
        550,
        &RelayPlan {
            seq: 1,
            release: vec![1],
        },
    );
    want.extend(every_5_s(
        600,
        700,
        &RelayPlan {
            seq: 2,
            release: vec![1, 2],
        },
    ));
    assert_eq!(plans, want);
}

/// Turns run at ticks ≡ 0 mod 100 (R19): drone 3 hears the station again from 350, so every member is held from 450, but
/// the release waits for the turn at 500.
#[test]
fn a_release_waits_for_the_turn_at_a_multiple_of_10_s() {
    let w = world();
    let plans = parallel_with(
        &w,
        &mut StationBrain::default(),
        600,
        &Parallel {
            back_3: 350,
            ..Parallel::default()
        },
    );
    assert_eq!(
        plans.first(),
        Some(&(
            500,
            RelayPlan {
                seq: 1,
                release: vec![1]
            }
        ))
    );
}

/// Equal values go to the lower id: drones 1 and 2 both at 0.1.
#[test]
fn equal_values_release_the_lower_id_first() {
    let w = world();
    let plans = parallel_with(
        &w,
        &mut StationBrain::default(),
        600,
        &Parallel {
            value_2: 0.1,
            ..Parallel::default()
        },
    );
    assert_eq!(
        plans.first(),
        Some(&(
            500,
            RelayPlan {
                seq: 1,
                release: vec![1]
            }
        ))
    );
}

/// R18: drone 5 is first heard already climbed, at the lowest value, a leaf on the station that every check would pass. It
/// is no helper, and never released.
#[test]
fn a_drone_first_heard_already_climbed_is_never_a_helper() {
    let w = world();
    let mut s = StationBrain::default();
    let plans = parallel_with(
        &w,
        &mut s,
        800,
        &Parallel {
            own: vec![1, 2, 5],
            climbed_5: Some(260),
            ..Parallel::default()
        },
    );
    assert!(s.fleet()[&5].climbed, "not vacuous: heard, climbed");
    assert_eq!(
        s.releases().helpers().keys().copied().collect::<Vec<_>>(),
        vec![1, 2]
    );
    assert!(
        plans.iter().all(|(_, p)| !p.release.contains(&5)),
        "{plans:?}"
    );
    assert_eq!(
        plans.first(),
        Some(&(
            500,
            RelayPlan {
                seq: 1,
                release: vec![1]
            }
        ))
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
    let p = Parallel {
        noise_1: (-40.0, -102.0),
        ..Parallel::default()
    };
    let plans = parallel_with(&w, &mut StationBrain::default(), 600, &p);
    assert_eq!(
        plans.first().map(|(t, p)| (*t, p.release.clone())),
        Some((500, vec![2]))
    );
    // The station and drone 3 at −40 dBm: each climber's only link clearing 13 dB both ways runs to the other climber, a
    // helper, so neither is released.
    let mut s = StationBrain::default();
    let p = Parallel {
        noise_0: Some(-40.0),
        noise_3: -40.0,
        ..Parallel::default()
    };
    let plans = parallel_with(&w, &mut s, 1000, &p);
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
    let p = Parallel {
        noise_0: Some(-72.0),
        noise_3: -40.0,
        ..Parallel::default()
    };
    let plans = parallel_with(&w, &mut s, 600, &p);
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
fn a_descended_drone_leaves_the_release_list_under_a_new_seq() {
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
    // The change empties the list, so its new seq goes out as the empty plan (the release-list ruling).
    assert_eq!(
        after,
        vec![RelayPlan {
            seq: 2,
            release: vec![]
        }]
    );
    assert!(s.releases().released().is_empty() && !s.releases().helpers().contains_key(&1));
}

/// The release-list ruling's last part: a change that empties the list goes out as the empty plan under its new seq, every
/// 5 s, until the last plan that listed anyone has lapsed on the drones (`climb::PLAN_LIVE_TICKS`, 15 s). Drone 1 alone: deaf
/// from 210, it climbs at 309 and is heard climbed and reconnected from 320. Released at 400, it is listed through the plan
/// of 550. The station hears it last at 549 and drops it at 600, while the drone still hears the station: past its 30 s
/// minimum at 609, the stale release from 550 would bring it down without a fresh check. Heard again from 620 at −40 dBm, it
/// fails its own link at the turn at 700, and the empty plans stop after 700, 15 s after 550.
#[test]
fn an_emptied_release_list_goes_out_until_the_last_listing_lapses_and_keeps_the_dropped_drone_up() {
    let w = world();
    let mut s = StationBrain::default();
    let mut plans = Vec::new();
    for t in (10..=900).step_by(10) {
        let inbox = match t {
            ..=200 => vec![beat(1, t - 1, t - 1, false, 0.1, &[0], -102.0)],
            210..=310 => vec![beat(1, t - 1, 199, false, 0.1, &[], -102.0)],
            320..=550 => vec![beat(1, t - 1, t - 1, true, 0.1, &[0], -102.0)],
            560..=610 => vec![],
            _ => vec![beat(1, t - 1, t - 1, true, 0.1, &[0], -40.0)],
        };
        let own: &[NodeId] = if inbox.is_empty() { &[] } else { &[1] };
        plans.extend(step(&w, &mut s, t, &inbox, own).into_iter().map(|p| (t, p)));
    }
    let mut want = every_5_s(
        400,
        550,
        &RelayPlan {
            seq: 1,
            release: vec![1],
        },
    );
    want.extend(every_5_s(
        600,
        700,
        &RelayPlan {
            seq: 2,
            release: vec![],
        },
    ));
    assert_eq!(plans, want);
    assert!(
        s.fleet()[&1].climbed && s.releases().helpers().contains_key(&1),
        "heard again climbed: a helper again"
    );
    // Drone 1's side: `kept` hears every plan, a tick after it is sent; `stale` misses the empty ones, as before this rule.
    let (mut kept, mut stale) = (Stranded::default(), Stranded::default());
    for t in 309..=900 {
        let heard: Vec<Message> = plans
            .iter()
            .filter(|(sent, _)| sent + 1 == t)
            .map(|(sent, p)| Message {
                from: GROUND_STATION,
                seq: 0,
                to: Dest::Broadcast,
                sent_tick: *sent,
                payload: Payload::RelayPlan(p.clone()),
            })
            .collect();
        kept.hear(&heard, 1);
        stale.hear(
            &heard
                .iter()
                .filter(|m| !matches!(&m.payload, Payload::RelayPlan(p) if p.release.is_empty()))
                .cloned()
                .collect::<Vec<_>>(),
            1,
        );
        let station = Some(if t == 309 { 199 } else { t - 1 });
        assert!(
            kept.step(t, 1, false, 0.1, station, Helpers::Climb),
            "kept up at {t}"
        );
        assert_eq!(
            stale.step(t, 1, false, 0.1, station, Helpers::Climb),
            t < 609,
            "not vacuous: the stale release, at {t}"
        );
    }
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
            if t >= cut && t < back + 100 {
                // Seq 2 is the drop, which empties the list: it goes out at once and every 5 s until 15 s after the last
                // plan that listed drone 1, the one 50 ticks before the drop.
                let empty = (t - cut).is_multiple_of(50) && t <= cut + 100;
                let want = if empty {
                    vec![RelayPlan {
                        seq: 2,
                        release: vec![],
                    }]
                } else {
                    vec![]
                };
                assert_eq!(plans, want, "{case}");
            }
            if t == back + 100 {
                // Seq 3 is the turn 10 s after it was heard again: drone 1 itself, or, its own link failing, drone 2.
                let release = if relisted { vec![1] } else { vec![2] };
                assert_eq!(plans, vec![RelayPlan { seq: 3, release }], "{case}");
            }
        }
    }
}

/// `parallel` through 600, where drone 1 is released, then drone 1 on its way down: `climbed: false` from the heartbeat
/// heard at 610, `agl_1(t)` meters above the ground, while 2 stays climbed and 3 hangs on both. Returns each turn's
/// release list, and the station.
fn descending(until: u64, agl_1: impl Fn(u64) -> f64) -> (Vec<(u64, Vec<NodeId>)>, StationBrain) {
    let w = world();
    let mut s = StationBrain::default();
    parallel(&w, &mut s, 600, -102.0);
    assert_eq!(s.releases().released(), &[1], "released at 500");
    let mut turns = Vec::new();
    for t in (610..=until).step_by(10) {
        let inbox = [
            beat_at(1, t - 1, t - 1, (false, agl_1(t)), 0.1, &[0, 3], -102.0),
            beat(2, t - 1, t - 1, true, 0.2, &[0, 3], -102.0),
            beat(3, t - 1, t - 1, false, 0.5, &[1, 2], -102.0),
        ];
        step(&w, &mut s, t, &inbox, &[1, 2]);
        if t.is_multiple_of(100) {
            turns.push((t, s.releases().released().to_vec()));
        }
    }
    (turns, s)
}

/// The cause of the re-cut on the stranded drafts: a released drone's heartbeat says `climbed: false` the tick it starts
/// down, while it is still near the top and still holds its links. Dropped from the helpers there, it looked like an
/// ordinary node holding the team, and the next turn released the last helper against it. It counts as a helper already
/// released until it reports within 10 m of its pre-climb altitude.
#[test]
fn a_released_drone_on_its_way_down_counts_as_released_until_it_is_back_at_its_pre_climb_altitude()
{
    // Drone 1 sinks 4 m/s from 400 m at 610: 364 m at the turn at 700, 324 m at 800, 284 m at 900, and at its pre-climb
    // 250 m from 985. Drone 3 reaches the station through 1 and 2 only, so 2 must stay until 1 is down.
    let (turns, s) = descending(1000, |t| (400.0 - 0.4 * (t - 610) as f64).max(250.0));
    assert_eq!(
        turns,
        vec![(700, vec![]), (800, vec![]), (900, vec![]), (1000, vec![2])],
        "2 is released only at the first turn after 1 is down, when 1's links are a low drone's"
    );
    assert_eq!(
        s.releases().helpers().keys().copied().collect::<Vec<_>>(),
        vec![2]
    );
}

/// Back down is within 10 m of the pre-climb altitude (`release::DOWN_TOLERANCE_M`), here 250 m.
#[test]
fn a_released_drone_is_back_down_within_10_m_of_its_pre_climb_altitude() {
    let (turns, s) = descending(700, |_| 260.5);
    assert_eq!(
        turns,
        vec![(700, vec![])],
        "10.5 m above: still coming down"
    );
    assert!(s.releases().helpers().contains_key(&1));
    let (turns, s) = descending(700, |_| 260.0);
    assert_eq!(turns, vec![(700, vec![2])], "10 m above: down");
    assert!(!s.releases().helpers().contains_key(&1));
}

/// A drone heard climbed again before it was back down is the helper it was: its pre-climb altitude is the one from
/// before its first climb, not the height it had sunk to.
#[test]
fn a_drone_that_climbs_again_on_its_way_down_keeps_its_pre_climb_altitude() {
    let w = world();
    let mut s = StationBrain::default();
    parallel(&w, &mut s, 600, -102.0);
    let before = s.releases().helpers()[&1].clone();
    assert_eq!(before.pre_climb_agl, 250.0);
    for t in (610..=700).step_by(10) {
        // Down to 330 m by 650, then climbed again.
        let one = if t <= 650 {
            beat_at(1, t - 1, t - 1, (false, 330.0), 0.1, &[0, 3], -102.0)
        } else {
            beat(1, t - 1, t - 1, true, 0.1, &[0, 3], -102.0)
        };
        let inbox = [
            one,
            beat(2, t - 1, t - 1, true, 0.2, &[0, 3], -102.0),
            beat(3, t - 1, t - 1, false, 0.5, &[1, 2], -102.0),
        ];
        step(&w, &mut s, t, &inbox, &[1, 2]);
    }
    assert!(s.fleet()[&1].climbed, "not vacuous: heard climbed again");
    assert_eq!(s.releases().helpers()[&1], before);
}

/// §7.3's own link, as amended: its far end reaches the station without any climbed drone. The station measures −40 dBm,
/// so no drone's link into it is predicted; drone 3, at the floor, is 200 m from drone 1.
#[test]
fn a_climbers_own_link_never_ends_at_a_node_that_reaches_the_station_only_through_a_climbed_drone()
{
    let w = world();
    // Drone 3 reaches the station through the climbers 1 and 2 only. Releasing 1 keeps 3 in the component, through 2, and
    // 1 at 250 m is predicted linked to 3: the old check passed on that link, whose path to the station is 2, climbed.
    let mut s = StationBrain::default();
    let p = Parallel {
        noise_0: Some(-40.0),
        ..Parallel::default()
    };
    let plans = parallel_with(&w, &mut s, 1000, &p);
    assert_eq!(
        s.releases().helpers().keys().copied().collect::<Vec<_>>(),
        vec![1, 2],
        "not vacuous: both are helpers"
    );
    assert!(plans.is_empty(), "through helper 2 only: {plans:?}");
    // The same through drone 5, climbed and no helper (first heard climbed, R18): 3 also reaches the station through it.
    let p = Parallel {
        noise_0: Some(-40.0),
        own: vec![1, 2, 5],
        lists_3: vec![1, 2, 5],
        climbed_5: Some(260),
        lists_5: vec![0, 3],
        ..Parallel::default()
    };
    let plans = parallel_with(&w, &mut StationBrain::default(), 1000, &p);
    assert!(plans.is_empty(), "through climbed drone 5: {plans:?}");
    // Drone 3 with its own two-way link to the station: 1's link to 3 now reaches the station without a climbed drone, and
    // 1 is released on it.
    let p = Parallel {
        noise_0: Some(-40.0),
        own: vec![1, 2, 3],
        lists_3: vec![0, 1, 2],
        ..Parallel::default()
    };
    let plans = parallel_with(&w, &mut StationBrain::default(), 600, &p);
    assert_eq!(
        plans.first().map(|(t, p)| (*t, p.release.clone())),
        Some((500, vec![1])),
        "not vacuous: a low drone with its own link is a far end"
    );
}
