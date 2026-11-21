//! The station's release of climbed drones (M2 spec §7.3; this plan's R15–R19), on the flat test world, every link inside
//! free-space range. The station-known graph comes from the neighbor lists the heartbeats carry.

mod common;
use common::{GROUND_M, World, station_view, world};
use skein_autonomy::StationBrain;
use skein_autonomy::climb::Stranded;
use skein_autonomy::release::Descent;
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
        (climbed, agl, 0.0),
        value,
        lists,
        noise_dbm,
    )
}

/// `beat`, with the drone `agl` meters above the ground whatever its `climbed` flag says, sinking at `sink` m/s: a released
/// drone on its way down.
fn beat_at(
    from: NodeId,
    sent_tick: u64,
    heard_station: u64,
    (climbed, agl, sink): (bool, f64, f64),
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
                vel: Vec3::new(0.0, 0.0, -sink),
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

/// A station that lists a helper at its first passing release turn, where the built one waits for six in a row
/// (`release::RELEASE_PASS_TURNS`). The tests of the checks themselves use it: one turn decides each of them, and the
/// hold has its own tests, on `StationBrain::default()`.
fn station() -> StationBrain {
    StationBrain::default().release_after(1)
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
    /// Drone 5, first heard from this tick already climbed, at the lowest value, listing the station.
    climbed_5: Option<u64>,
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
            inbox.push(beat(5, t - 1, t - 1, true, 0.0, &[0], -102.0));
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
    let mut s = station();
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
        &mut station(),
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
    let plans = parallel_with(&w, &mut station(), 700, &p);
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
        &mut station(),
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
        &mut station(),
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
    let mut s = station();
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
    let mut s = station();
    // Drone 1 measured −40 dBm before and after climbing: no link into it clears 13 dB, so it stays. Drone 2 stays as well:
    // without it drone 3 would hang on drone 1, and at that level the model predicts none of drone 1's links. (With drone 1
    // quiet again after its climb, 2 is released in its place: the next test's first world.)
    let plans = parallel(&w, &mut s, 1000, -40.0);
    assert_eq!(
        s.releases().helpers().keys().copied().collect::<Vec<_>>(),
        vec![1, 2],
        "not vacuous: both are helpers"
    );
    assert!(plans.is_empty(), "{plans:?}");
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
    let plans = parallel_with(&w, &mut station(), 600, &p);
    assert_eq!(
        plans.first().map(|(t, p)| (*t, p.release.clone())),
        Some((500, vec![2]))
    );
    // The station and drone 3 at −40 dBm: each climber's only link clearing 13 dB both ways runs to the other climber, a
    // helper, so neither is released.
    let mut s = station();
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
    let mut s = station();
    // The station at −73 dBm. Drone 3 reaches it through the climbers only, so drone 1's own link can end only at the
    // station: 14.5 dB from 250 m (470.6 m off) but 12.9 dB from 400 m (564.3 m off). From the pre-climb altitude it clears
    // 13 dB, so 1 is released. (Drone 2's link at 400 m, 498.4 m off, is predicted at 14.0 dB: 3 stays through it.)
    let p = Parallel {
        noise_0: Some(-73.0),
        ..Parallel::default()
    };
    let plans = parallel_with(&w, &mut s, 600, &p);
    assert_eq!(
        s.radio_report().and_then(|r| r.noise_dbm),
        Some(-73.0),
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
    let mut s = station();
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
    // It is on its way down from that heartbeat, 400 m above the ground in its last one with the flag: 200 s at 2 m/s and
    // 10 s more. That heartbeat cannot show it level; the next one does.
    assert!(s.releases().released().is_empty());
    assert_eq!(
        s.releases().helpers()[&1].down,
        Some(Descent {
            from: 609,
            by: 2709
        })
    );
    step(
        &w,
        &mut s,
        620,
        &[beat(1, 619, 619, false, 0.1, &[0, 3], -102.0)],
        &[1, 2],
    );
    assert!(!s.releases().helpers().contains_key(&1));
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
    let mut s = station();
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
    let mut direct = station();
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
        let mut s = station();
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
                // Seq 3 is the turn 10 s after it was heard again: drone 1 itself. At −40 dBm its own link fails, and the
                // model predicts no link into it, so drone 2 stays as well: without it drone 3 would hang on drone 1.
                let want = if relisted {
                    vec![RelayPlan {
                        seq: 3,
                        release: vec![1],
                    }]
                } else {
                    vec![]
                };
                assert_eq!(plans, want, "{case}");
            }
        }
    }
}

/// `parallel` through 600, where drone 1 is released, then drone 1 on its way down: `climbed: false` from the heartbeat
/// heard at 610, at `flight(t)`'s meters above the ground and sink rate, m/s, while 2 stays climbed and 3 hangs on both.
/// Returns each turn's release list, and the station.
fn descending(
    until: u64,
    flight: impl Fn(u64) -> (f64, f64),
) -> (Vec<(u64, Vec<NodeId>)>, StationBrain) {
    descending_measuring(until, flight, None)
}

/// `descending`, the station measuring `noise_0` from 610 (its own level, from the third such step).
fn descending_measuring(
    until: u64,
    flight: impl Fn(u64) -> (f64, f64),
    noise_0: Option<f64>,
) -> (Vec<(u64, Vec<NodeId>)>, StationBrain) {
    let w = world();
    let mut s = station();
    parallel(&w, &mut s, 600, -102.0);
    assert_eq!(s.releases().released(), &[1], "released at 500");
    let mut turns = Vec::new();
    for t in (610..=until).step_by(10) {
        let (agl, sink) = flight(t);
        let inbox = [
            beat_at(1, t - 1, t - 1, (false, agl, sink), 0.1, &[0, 3], -102.0),
            beat(2, t - 1, t - 1, true, 0.2, &[0, 3], -102.0),
            beat(3, t - 1, t - 1, false, 0.5, &[1, 2], -102.0),
        ];
        step_measuring(&w, &mut s, t, &inbox, &[1, 2], noise_0);
        if t.is_multiple_of(100) {
            turns.push((t, s.releases().released().to_vec()));
        }
    }
    (turns, s)
}

/// Drone 1 sinking 4 m/s from 400 m at 610 to `floor`. Its first heartbeat without the flag, heard at 610, still shows it
/// level: it decided that tick and has yet to move.
fn sinking_to(floor: f64) -> impl Fn(u64) -> (f64, f64) {
    move |t| {
        let agl = (400.0 - 0.4 * (t - 610) as f64).max(floor);
        (agl, if t > 610 && agl > floor { 4.0 } else { 0.0 })
    }
}

/// The cause of the re-cut on the stranded drafts: a released drone's heartbeat says `climbed: false` the tick it starts
/// down, while it is still near the top and still holds its links. Dropped from the helpers there, it looked like an
/// ordinary node holding the team, and the next turn released the last helper against it. It counts as a helper already
/// released until a later heartbeat shows it has levelled off.
#[test]
fn a_released_drone_on_its_way_down_counts_as_released_until_it_levels_off() {
    // Drone 1 sinks from 400 m at 610: 364 m at the turn at 700, 324 m at 800, 284 m at 900, level at its pre-climb 250 m
    // from 985. Drone 3 reaches the station through 1 and 2 only, so 2 must stay until 1 is down.
    let (turns, s) = descending(1000, sinking_to(250.0));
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

/// A released drone need not come back to its pre-climb height: its task may fly it higher (a 350 m observation point
/// from a 250 m search). It is down when it levels off, wherever that is, and is ground from then. Read by height alone
/// it stayed "on its way down" to the end of the run, and what hung on it went unprotected (the review's M1).
#[test]
fn a_released_drone_that_levels_off_above_its_pre_climb_height_counts_as_ground() {
    // Level at 350 m from 735: at the turn at 700 it is still sinking (364 m); at 800 it is ground, and 3 stays through it.
    let (turns, s) = descending(800, sinking_to(350.0));
    assert_eq!(turns, vec![(700, vec![]), (800, vec![2])]);
    assert_eq!(
        s.releases().helpers().keys().copied().collect::<Vec<_>>(),
        vec![2],
        "drone 1, level 100 m above its pre-climb height, is a helper no longer"
    );
}

/// Level is a heartbeat, after the first without the flag, that shows the drone sinking slower than 1 m/s
/// (`release::LEVEL_MPS`).
#[test]
fn a_released_drone_has_levelled_off_when_it_sinks_slower_than_1_m_s() {
    let at = |sink: f64| move |t: u64| (330.0, if t > 610 { sink } else { 0.0 });
    let (turns, s) = descending(700, at(1.0));
    assert_eq!(turns, vec![(700, vec![])], "1.0 m/s: still coming down");
    assert!(s.releases().helpers().contains_key(&1));
    let (turns, s) = descending(700, at(0.9));
    assert_eq!(turns, vec![(700, vec![2])], "0.9 m/s: level");
    assert!(!s.releases().helpers().contains_key(&1));
    // A drone that rises is not coming down: its task took it up, or the ground rises under it.
    let (turns, s) = descending(700, at(-2.0));
    assert_eq!(turns, vec![(700, vec![2])], "rising 2 m/s: level");
    assert!(!s.releases().helpers().contains_key(&1));
}

/// Behind the reading stands a bound, for a drone that never reports level (terrain falling away under it): its whole
/// height above the ground in its last heartbeat with the flag, here 400 m, at 2 m/s (`release::DOWN_RATE_MPS`), and 10 s
/// more. From the heartbeat of tick 609 that is 210 s: tick 2709.
#[test]
fn a_released_drone_counts_as_down_once_the_time_to_lose_its_height_has_passed() {
    let (turns, s) = descending(2800, |t| (330.0, if t > 610 { 4.0 } else { 0.0 }));
    let released: Vec<u64> = turns
        .iter()
        .filter(|(_, r)| r.contains(&2))
        .map(|(t, _)| *t)
        .collect();
    assert_eq!(released, vec![2800], "{turns:?}");
    assert!(!s.releases().helpers().contains_key(&1));
    // To the tick: still on its way down at 2708, down at 2709.
    let (_, mut s) = descending(2700, |t| (330.0, if t > 610 { 4.0 } else { 0.0 }));
    let w = world();
    let mut helper_at = |t: u64| {
        step(&w, &mut s, t, &[], &[1, 2]);
        s.releases().helpers().contains_key(&1)
    };
    assert!(helper_at(2708));
    assert!(!helper_at(2709));
}

/// The bound is not the height the drone climbed (the review's m1). Drone 1 climbed from a point at 350 m and is released
/// into a search at 150 m: 250 m to lose, 62.5 s at 4 m/s. Counted from its pre-climb height the bound gave it 50 m at
/// 2 m/s and 10 s, and called it down at 260 m, still sinking at its full rate; drone 2 was released against it there.
/// Drone 3 reaches the station through 1 and 2 only, so 2 must stay until 1 has levelled off.
#[test]
fn the_bound_does_not_count_a_drone_down_while_it_still_sinks_to_below_where_it_climbed_from() {
    let w = world();
    let mut s = station();
    let mut second = None;
    for t in (10..=1500u64).step_by(10) {
        let hs = |from: u64| if t < from { 0 } else { t - 1 };
        let agl = (400.0 - 0.4 * t.saturating_sub(610) as f64).max(150.0);
        let one = if t < 250 {
            (false, 350.0, 0.0)
        } else if t < 610 {
            (true, 400.0, 0.0)
        } else {
            (false, agl, if t > 610 && agl > 150.0 { 4.0 } else { 0.0 })
        };
        let mut inbox = vec![
            beat_at(1, t - 1, hs(300), one, 0.1, &[0, 3], -102.0),
            beat(2, t - 1, hs(300), t >= 250, 0.2, &[0, 3], -102.0),
            beat(3, t - 1, hs(400), false, 0.5, &[1, 2], -102.0),
        ];
        if t <= 250 {
            inbox.push(beat(4, t - 1, t - 1, false, 0.9, &[], -102.0));
        }
        step(&w, &mut s, t, &inbox, &[1, 2]);
        if t == 600 {
            assert_eq!(s.releases().released(), &[1], "drone 1 is released at 500");
        }
        if second.is_none() && s.releases().released().contains(&2) {
            second = Some((t, one));
        }
    }
    // Level at 150 m from the heartbeat heard at 1240: drone 2 goes at the next turn.
    assert_eq!(second, Some((1300, (false, 150.0, 0.0))));
}

/// The review's M1, its world: drone 1, released at 500, starts down at 610 and takes a point at 350 m. From then the
/// station reaches drones 1 and 3 only through climbed drone 2: the station lists 2; 2 lists the station and 1; 1 lists 2
/// and 3; 3 lists 1. All are heard and reconnected. `sinking_until`: drone 1 reports 4 m/s of sink through that tick.
fn chain_behind_the_last_climber(sinking_until: u64) -> (Vec<(u64, Vec<NodeId>)>, StationBrain) {
    let w = world();
    let mut s = station();
    parallel(&w, &mut s, 600, -102.0);
    assert_eq!(s.releases().released(), &[1], "released at 500");
    let mut turns = Vec::new();
    for t in (610..=1500).step_by(10) {
        let sink = if t > 610 && t <= sinking_until {
            4.0
        } else {
            0.0
        };
        let inbox = [
            beat_at(1, t - 1, t - 1, (false, 350.0, sink), 0.6, &[2, 3], -102.0),
            beat(2, t - 1, t - 1, true, 0.2, &[0, 1], -102.0),
            beat(3, t - 1, t - 1, false, 0.5, &[1], -102.0),
        ];
        step(&w, &mut s, t, &inbox, &[2]);
        if t.is_multiple_of(100) {
            turns.push((t, s.releases().released().to_vec()));
        }
    }
    (turns, s)
}

/// Drones 1 and 3 are heard, reconnected, and reach the station only through climbed drone 2: releasing 2 cuts both off.
/// Whether drone 1 has levelled off (ground, protected as any node) or is still coming down (itself not required, but
/// drone 3 hangs on it and is), drone 2 is never released.
#[test]
fn the_last_climber_is_never_released_from_under_two_reconnected_drones() {
    for sinking_until in [610, 1000] {
        let (turns, s) = chain_behind_the_last_climber(sinking_until);
        assert!(
            turns.iter().all(|(_, released)| !released.contains(&2)),
            "sinking until {sinking_until}: drone 2 was released from under drones 1 and 3: {turns:?}"
        );
        assert_eq!(
            s.releases().helpers().keys().copied().collect::<Vec<_>>(),
            vec![2],
            "sinking until {sinking_until}: by 1500 drone 1 is down"
        );
    }
}

/// A drone heard climbed again before it was back down is the helper it was: its pre-climb altitude is the one from
/// before its first climb, not the height it had sunk to.
#[test]
fn a_drone_that_climbs_again_on_its_way_down_keeps_its_pre_climb_altitude() {
    let w = world();
    let mut s = station();
    parallel(&w, &mut s, 600, -102.0);
    let before = s.releases().helpers()[&1].clone();
    assert_eq!(before.pre_climb_agl, 250.0);
    for t in (610..=700).step_by(10) {
        // Down to 330 m by 650, then climbed again.
        let one = if t <= 650 {
            beat_at(1, t - 1, t - 1, (false, 330.0, 4.0), 0.1, &[0, 3], -102.0)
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
    // The helper it was, its descent forgotten; a candidate again, it passed the turn at 700.
    let after = s.releases().helpers()[&1].clone();
    assert_eq!((after.down, after.passes), (None, 1));
    assert_eq!(
        (
            after.served,
            after.pre_climb_agl,
            after.pre_noise_dbm,
            after.since
        ),
        (
            before.served,
            before.pre_climb_agl,
            before.pre_noise_dbm,
            before.since
        )
    );
}

/// A world for the own link's far end and the links it leans on, by the station's own level. Drone 10, the candidate at the
/// lowest value, flies 500 m east of the station, drone 9 400 m east and drone 5 right above it. All three are deaf from 101;
/// 10 and 5 report `climbed` from 250, and all hear the station again from 300, so the trigger passes at the turn at 400
/// (the ids under 10 that were never heard count as cut off, so the served members' 10 s decide). 10 lists 5 and 9; 5 lists
/// the station, 9 and 10. Links into the station, as the model predicts them:
///
/// | from | at −71 dBm | at −72 dBm |
/// |---|---|---|
/// | 5 at 400 m, 398.0 m off | 13.96 dB | 14.96 dB |
/// | 9 at 250 m, 470.6 m off | 12.5 dB | 13.5 dB |
/// | 10 at 250 m, its pre-climb altitude, 558.1 m off | 11.02 dB | 12.02 dB |
///
/// So the component always holds without 10, through 5, and 10's own link never closes to the station itself.
struct Trio {
    noise_0: f64,
    /// Whether drone 9 and the station list each other.
    nine_listed: bool,
    /// Drone 5 first heard at 260, already climbed: no helper (R18).
    five_late: bool,
    /// Drone 4 too, 100 m west of the station at the lowest value: it climbs with the others, is released first (the turn
    /// at 400: from 250 m its own link reads 17.4 dB), and from 410 is on its way down, at 380 m and sinking, still listed
    /// both ways with the station and by drones 9 and 10.
    four_sinking: bool,
}

fn trio(until: u64, p: &Trio) -> (Vec<(u64, RelayPlan)>, StationBrain) {
    let w = world();
    let mut s = station();
    let mut plans = Vec::new();
    for t in (10..=until).step_by(10) {
        let hs = if t < 300 { 0 } else { t - 1 };
        let lists_9: &[NodeId] = match (p.nine_listed, p.four_sinking) {
            (true, _) => &[0, 5, 10],
            (false, true) => &[4, 5, 10],
            (false, false) => &[5, 10],
        };
        let mut inbox = vec![
            beat(9, t - 1, hs, false, 0.5, lists_9, -102.0),
            beat(10, t - 1, hs, t >= 250, 0.1, &[5, 9], -102.0),
        ];
        if p.five_late && t >= 260 {
            inbox.push(beat(5, t - 1, t - 1, true, 0.2, &[0, 9, 10], -102.0));
        } else if !p.five_late {
            inbox.push(beat(5, t - 1, hs, t >= 250, 0.2, &[0, 9, 10], -102.0));
        }
        if p.four_sinking && t <= 400 {
            inbox.push(beat(4, t - 1, hs, t >= 250, 0.05, &[0, 9, 10], -102.0));
        } else if p.four_sinking {
            let flight = (false, 380.0, if t > 410 { 4.0 } else { 0.0 });
            inbox.push(beat_at(4, t - 1, t - 1, flight, 0.05, &[0, 9, 10], -102.0));
        }
        let own: &[NodeId] = match (p.nine_listed, p.four_sinking) {
            (true, _) => &[5, 9],
            (false, true) => &[4, 5],
            (false, false) => &[5],
        };
        plans.extend(
            step_measuring(&w, &mut s, t, &inbox, own, Some(p.noise_0))
                .into_iter()
                .map(|p| (t, p)),
        );
    }
    assert_eq!(
        s.radio_report().and_then(|r| r.noise_dbm),
        Some(p.noise_0),
        "not vacuous: the station's own level"
    );
    (plans, s)
}

/// §7.3's own link, as amended: its far end reaches the station without any climbed drone.
#[test]
fn a_climbers_own_link_never_ends_at_a_node_that_reaches_the_station_only_through_a_climbed_drone()
{
    // Drone 9 reaches the station through the climbers only. Releasing 10 keeps 9 in the component, through 5, and 10 at
    // 250 m is predicted linked to 9, 100 m off: the old check passed on that link, whose path to the station is 5, climbed.
    let (plans, s) = trio(
        600,
        &Trio {
            noise_0: -71.0,
            nine_listed: false,
            five_late: false,
            four_sinking: false,
        },
    );
    assert_eq!(
        s.releases().helpers().keys().copied().collect::<Vec<_>>(),
        vec![5, 10],
        "not vacuous: both are helpers"
    );
    assert!(plans.is_empty(), "through helper 5 only: {plans:?}");
    // The same through a climbed drone that is no helper (first heard climbed, R18).
    let (plans, s) = trio(
        600,
        &Trio {
            noise_0: -71.0,
            nine_listed: false,
            five_late: true,
            four_sinking: false,
        },
    );
    assert_eq!(
        s.releases().helpers().keys().copied().collect::<Vec<_>>(),
        vec![10],
        "not vacuous: 5 is climbed and no helper"
    );
    assert!(plans.is_empty(), "through climbed drone 5 only: {plans:?}");
    // Drone 9 with its own two-way link to the station, predicted at 13.5 dB: 10's link to 9 now reaches the station
    // without a climbed drone, and 10 is released on it.
    let (plans, _) = trio(
        400,
        &Trio {
            noise_0: -72.0,
            nine_listed: true,
            five_late: false,
            four_sinking: false,
        },
    );
    assert_eq!(
        plans.first().map(|(t, p)| (*t, p.release.clone())),
        Some((400, vec![10])),
        "not vacuous: a low drone with its own link is a far end"
    );
}

/// The far end's own path to the station counts only over links the model predicts. Drone 9 and the station list each
/// other, as a neighbor table still does for 5 s after a link was last heard, but at −71 dBm the model gives 9's link
/// into the station 12.5 dB, under the 13 dB a link comes up at. Seed 96 of the 800 x 600 m stranded draft: the last
/// climber was released on a drone that had sunk out of its link 0.5 s before the station's table dropped it.
#[test]
fn a_climbers_own_link_never_ends_at_a_node_whose_listed_link_the_model_does_not_predict() {
    let (plans, _) = trio(
        600,
        &Trio {
            noise_0: -71.0,
            nine_listed: true,
            five_late: false,
            four_sinking: false,
        },
    );
    assert!(plans.is_empty(), "{plans:?}");
}

/// The same for the component check: what must stay in the component stays over links the model predicts. Drone 1,
/// released and back down at 250 m, is still listed both ways with the station, 470.6 m off: 13.5 dB into the station at
/// −72 dBm, 12.5 dB at −71. Drone 3 hangs on 1 and 2, and 2's own link from 250 m, 389.2 m off, clears 13 dB at both
/// levels (15.15 and 14.15 dB), so only the component check can hold 2.
#[test]
fn the_component_check_counts_a_listed_link_only_if_the_model_predicts_it() {
    let (turns, _) = descending_measuring(800, |_| (250.0, 0.0), Some(-72.0));
    assert_eq!(
        turns,
        vec![(700, vec![2]), (800, vec![2])],
        "13.5 dB: 3 stays through 1"
    );
    let (turns, s) = descending_measuring(1000, |_| (250.0, 0.0), Some(-71.0));
    assert_eq!(
        s.radio_report().and_then(|r| r.noise_dbm),
        Some(-71.0),
        "not vacuous: the station's own level"
    );
    assert!(
        turns.iter().all(|(_, released)| released.is_empty()),
        "12.5 dB: 3 would hang on a link the model does not predict: {turns:?}"
    );
    // A predicted link clears 13 dB both ways. Drone 3 at −40 dBm is heard as well as ever, but nothing into it clears
    // 13 dB: it is not predicted to stay through either climber, and neither is released.
    let p = Parallel {
        noise_3: -40.0,
        ..Parallel::default()
    };
    let plans = parallel_with(&world(), &mut station(), 1000, &p);
    assert!(plans.is_empty(), "{plans:?}");
}

/// §7.3: until it is back down a released drone counts as a climbed drone, so no own link ends at it or passes through it.
/// Drone 4 is on its way down at 380 m, listed both ways with the station (14.1 dB into it) and by drones 9 and 10. The
/// component holds without drone 10, through 5. Drone 10's own link from 250 m does not reach the station (11.02 dB); it
/// reaches drone 4 and, through 4, drone 9. Neither counts: 10 stays.
#[test]
fn a_climbers_own_link_never_ends_at_or_passes_a_drone_on_its_way_down() {
    let (plans, s) = trio(
        600,
        &Trio {
            noise_0: -71.0,
            nine_listed: false,
            five_late: false,
            four_sinking: true,
        },
    );
    assert_eq!(
        plans.first().map(|(t, p)| (*t, p.release.clone())),
        Some((400, vec![4])),
        "not vacuous: drone 4 was released"
    );
    assert_eq!(
        s.releases().helpers().keys().copied().collect::<Vec<_>>(),
        vec![4, 5, 10],
        "not vacuous: drone 4 is still on its way down"
    );
    assert!(
        plans
            .iter()
            .all(|(_, p)| !p.release.contains(&10) && !p.release.contains(&5)),
        "{plans:?}"
    );
}

/// `parallel`'s world on the station as built, which waits for six passing turns in a row. `noise_1(t)` is drone 1's
/// level and `heard_3(t)` the station contact drone 3 reports in the heartbeats of step `t`. Returns, for each release
/// turn from 400: how many turns in a row drones 1 and 2 have passed their checks, and the release list.
fn six_turns(
    until: u64,
    noise_1: impl Fn(u64) -> f64,
    heard_3: impl Fn(u64) -> u64,
) -> Vec<(u64, [u32; 2], Vec<NodeId>)> {
    let w = world();
    let mut s = StationBrain::default();
    let mut turns = Vec::new();
    for t in (10..=until).step_by(10) {
        let hs = |from: u64| if t < from { 0 } else { t - 1 };
        let mut inbox = vec![
            beat(1, t - 1, hs(300), t >= 250, 0.1, &[0, 3], noise_1(t)),
            beat(2, t - 1, hs(300), t >= 250, 0.2, &[0, 3], -102.0),
            beat(3, t - 1, heard_3(t), false, 0.5, &[1, 2], -102.0),
        ];
        if t <= 250 {
            inbox.push(beat(4, t - 1, t - 1, false, 0.9, &[], -102.0));
        }
        step(&w, &mut s, t, &inbox, &[1, 2]);
        if t.is_multiple_of(100) && t >= 400 {
            let passes = |id: NodeId| s.releases().helpers().get(&id).map_or(0, |h| h.passes);
            turns.push((t, [passes(1), passes(2)], s.releases().released().to_vec()));
        }
    }
    turns
}

/// Drone 3's contact in `parallel`'s world: none before 400, then every heartbeat's.
fn back_at_400(t: u64) -> u64 {
    if t < 400 { 0 } else { t - 1 }
}

/// §7.3 as amended on 2026-11-20: a helper is listed only when its checks have passed on six release turns in a row.
/// The checks read one tick's lists. Off 150 m a low drone of Stranded's team links to the station for some seconds as
/// it flies, and the station released both relays on one such link: the team was cut off again in 89 of 100 seeds at
/// the fleet's default altitudes. Here both helpers pass from the turn at 500, the first for which their members have
/// been back for 10 s; the lower value is listed at 1000, and never before.
#[test]
fn a_helper_is_listed_at_its_sixth_passing_turn_in_a_row_and_not_before() {
    assert_eq!(
        six_turns(1100, |_| -102.0, back_at_400),
        vec![
            (400, [0, 0], vec![]),
            (500, [1, 1], vec![]),
            (600, [2, 2], vec![]),
            (700, [3, 3], vec![]),
            (800, [4, 4], vec![]),
            (900, [5, 5], vec![]),
            (1000, [6, 6], vec![1]),
            // Drone 1 is listed, so no candidate; drone 2 would leave drone 3 on a helper already released.
            (1100, [0, 0], vec![1]),
        ]
    );
}

/// A turn on which a check fails starts the count again. In the heartbeat heard at 800 drone 1 reports a level of
/// -40 dBm: no link into it is predicted, so its own link fails, and it holds drone 2 up as well (a heard node with an
/// unpredicted link holds every helper, §7.3's limits). Both count from 900, and drone 1 is listed at 1400.
#[test]
fn a_turn_on_which_a_check_fails_starts_the_count_of_passing_turns_again() {
    let raised = |t: u64| if t == 800 { -40.0 } else { -102.0 };
    let turns = six_turns(1400, raised, back_at_400);
    assert_eq!(
        turns[3..=5],
        [
            (700, [3, 3], vec![]),
            (800, [0, 0], vec![]),
            (900, [1, 1], vec![])
        ]
    );
    assert_eq!(
        turns[9..],
        [(1300, [5, 5], vec![]), (1400, [6, 6], vec![1])]
    );
}

/// So does a turn on which the helper is no candidate at all. Drone 3, which both helpers serve, reports no fresh
/// contact with the station from 700 through 800, and is deaf at the turn at 800: the trigger fails. It is back from
/// 810, and has been for 10 s at the turn at 1000, from which both count again: drone 1 is listed at 1500.
#[test]
fn a_turn_on_which_the_trigger_fails_starts_the_count_again_too() {
    let deaf_a_while = |t: u64| {
        if (700..=800).contains(&t) {
            689
        } else {
            back_at_400(t)
        }
    };
    let turns = six_turns(1500, |_| -102.0, deaf_a_while);
    assert_eq!(
        turns[3..=6],
        [
            (700, [3, 3], vec![]),
            (800, [0, 0], vec![]),
            (900, [0, 0], vec![]),
            (1000, [1, 1], vec![])
        ]
    );
    assert_eq!(
        turns[10..],
        [(1400, [5, 5], vec![]), (1500, [6, 6], vec![1])]
    );
}

/// A station asked for no passing turn still needs one (`StationBrain::release_after` takes at least one): no helper is
/// listed on a turn its checks fail.
#[test]
fn a_station_asked_for_no_passing_turn_still_needs_one() {
    let w = world();
    // Drone 3 at -40 dBm: no link into it is predicted, so neither climber passes a turn.
    let p = Parallel {
        noise_3: -40.0,
        ..Parallel::default()
    };
    let mut asked_for_none = StationBrain::default().release_after(0);
    let plans = parallel_with(&w, &mut asked_for_none, 1000, &p);
    assert!(plans.is_empty(), "{plans:?}");
    // Where the checks pass, it lists as a station asked for one turn does.
    let none = parallel(
        &w,
        &mut StationBrain::default().release_after(0),
        600,
        -102.0,
    );
    assert_eq!(none, parallel(&w, &mut station(), 600, -102.0));
    assert_eq!(
        none.first().map(|(t, p)| (*t, p.release.clone())),
        Some((500, vec![1]))
    );
}
