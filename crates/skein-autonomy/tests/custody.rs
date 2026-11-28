//! The custody brain (spec §6.4–6.7) driven through `decide` with hand-built views: search, claim,
//! watch, hand over make-before-break, leases, reporting authority and the decision record.

mod common;

use common::{DT, GROUND_M, World, det, drone_view, id, report, world};
use skein_autonomy::{CustodyBrain, DroneAutonomy, Duty};
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::{
    Claim, Claimed, Dest, GROUND_STATION, Heartbeat, Message, NodeId, Payload, SlotId, TrackId,
};
use skein_model::params::Helpers;
use skein_model::radio_observation::{RadioNeighbor, RadioReport};
use skein_model::sensor::Detection;
use skein_model::view::{Activity, Alternative, Intents, Reason};

const HERE: Vec2 = Vec2::new(1500.0, 1500.0);

/// A vehicle 200 m east of the drone, driving east at 10 m/s.
fn vehicle(tick: u64) -> Vec2 {
    Vec2::new(1700.0 + 10.0 * tick as f64 * DT, 1500.0)
}

fn slot(track: TrackId) -> SlotId {
    SlotId { track, index: 0 }
}

/// Drone `from`'s allocation gossip holding one claim: on slot `s`, whose track it holds at `pos`.
fn claim_msg(from: u32, sent_tick: u64, s: SlotId, pos: Vec2, bid: f64) -> Message {
    Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Allocation {
            claims: vec![Claim {
                holder: from,
                on: Some(Claimed { slot: s, pos }),
                bid,
                tick: sent_tick,
            }],
            search: None,
        },
    }
}

struct Run {
    w: World,
    brain: CustodyBrain,
    out: Intents,
}

impl Run {
    fn new() -> Self {
        let w = world();
        let brain = CustodyBrain::new(&w.mission.grid);
        Self {
            w,
            brain,
            out: Intents::default(),
        }
    }

    /// One tick for drone 1 at `HERE`.
    fn tick(&mut self, tick: u64, inbox: &[Message], seen: &[Detection]) {
        self.out.clear();
        let v = drone_view(&self.w, tick, 1, HERE, inbox, seen);
        self.brain.decide(&v, &mut self.out);
    }

    /// Ticks `from..=to` seeing the vehicle every tick.
    fn watch(&mut self, from: u64, to: u64) {
        for k in from..=to {
            self.tick(k, &[], &[det(k, vehicle(k))]);
        }
    }

    fn reports(&self) -> Vec<TrackId> {
        self.out
            .outbox
            .iter()
            .filter_map(|o| match &o.payload {
                Payload::TrackReport(r) => Some(r.id),
                _ => None,
            })
            .collect()
    }
}

#[test]
fn a_searching_drone_claims_the_vehicle_it_finds_and_watches_it() {
    let mut r = Run::new();
    r.tick(1, &[], &[]);
    assert_eq!(r.out.record.activity, Activity::Search);
    // Drone 1's allocation round falls on ticks 9, 19, …; it gossips its search goal.
    r.tick(9, &[], &[]);
    let goal = r.out.record.target.expect("a search goal");
    assert!(r.out.outbox.iter().any(|o| matches!(
        o.payload,
        Payload::Allocation { search: Some(p), .. } if p == goal
    )));
    // It sees a vehicle from tick 10; the track confirms on the second detection and the next
    // round claims it.
    r.watch(10, 19);
    let Duty::Custody { slot: held, point } = r.brain.duty() else {
        panic!("custody expected, found {:?}", r.brain.duty());
    };
    assert_eq!(held, slot(id(1, 0)));
    assert_eq!(r.out.record.activity, Activity::Custody);
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: held,
            from: None
        }
    );
    let m = r.out.motion.unwrap();
    assert_eq!((m.goal, m.agl), (point.at, point.agl));
    assert_eq!(m.speed, r.w.params.max_speed);
    // As custodian it reports the track on its 2 Hz phase.
    r.watch(20, 24);
    assert_eq!(r.reports(), vec![id(1, 0)]);
}

#[test]
fn a_deaf_custodian_climbs_at_10_s_and_keeps_its_slot() {
    let mut r = Run::new();
    r.w.custody.helpers = Helpers::Climb;
    // Drone 1 claims the vehicle by tick 19 (as `a_searching_drone_claims…`). It never hears the station or a teammate: deaf.
    r.tick(1, &[], &[]);
    r.tick(9, &[], &[]);
    r.watch(10, 110);
    assert!(
        r.brain
            .climb()
            .is_some_and(|c| (c.tick, c.rank, c.heard) == (100, 0, 1))
    );
    assert!(
        matches!(r.brain.duty(), Duty::Custody { .. }),
        "it carries on with its task"
    );
    let m = r.out.motion.unwrap();
    assert_eq!(m.agl, r.w.params.max_agl, "at the top of the band");
    // Its next heartbeat, on tick 119, reports the climb.
    r.watch(111, 119);
    assert!(
        r.out
            .outbox
            .iter()
            .any(|o| o.payload.heartbeat().is_some_and(|hb| hb.climbed))
    );
}

/// The station's heartbeat sent at `sent_tick`, its radio listing `hears` as the transmitters it hears.
fn station_heartbeat(sent_tick: u64, hears: &[NodeId]) -> Message {
    Message {
        from: GROUND_STATION,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::RadioHeartbeat {
            heartbeat: Heartbeat {
                pos: HERE.with_up(GROUND_M),
                vel: Vec3::ZERO,
                activity: Activity::Idle,
                held: None,
                heard_station: None,
                intent_version: 0,
                climbed: false,
                value: 0.0,
                guarded: false,
            },
            radio: RadioReport {
                neighbors: hears
                    .iter()
                    .map(|&node| RadioNeighbor {
                        node,
                        received_dbm: -80.0,
                        heard_tick: sent_tick,
                    })
                    .collect(),
                ..RadioReport::default()
            },
        },
    }
}

/// A drone that hears the station while the station hears none of its side is as cut off as a deaf one (§7.2: silent),
/// and climbs 10 s after the station's heartbeats stop listing it, through the brain.
#[test]
fn a_drone_the_station_stops_hearing_climbs_at_10_s_though_it_still_hears_the_station() {
    let mut r = Run::new();
    r.w.custody.helpers = Helpers::Climb;
    // The station's heartbeat every second, heard a tick after it is sent: it lists drone 1 through tick 200, nobody from
    // 210. Drone 1 hears no teammate.
    for k in 1..=310u64 {
        let sent = k - 1;
        let hears: &[NodeId] = if sent <= 200 { &[1] } else { &[] };
        let inbox: Vec<Message> = (sent.is_multiple_of(10))
            .then(|| station_heartbeat(sent, hears))
            .into_iter()
            .collect();
        r.tick(k, &inbox, &[]);
        assert_eq!(r.brain.climb().is_some(), k == 310, "tick {k}");
    }
    assert_eq!(
        r.brain.heard_station(),
        Some(300),
        "not vacuous: it heard the station 1 s ago"
    );
    assert!(
        r.brain
            .climb()
            .is_some_and(|c| (c.tick, c.rank, c.heard) == (310, 0, 1))
    );
}

/// Teammate `from`'s heartbeat sent at `sent_tick`: searching, not climbed, at a value above any of drone 1's.
fn teammate_heartbeat(from: NodeId, sent_tick: u64) -> Message {
    Message {
        from,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Heartbeat(Heartbeat {
            pos: Vec2::new(1400.0, 1500.0).with_up(GROUND_M + 250.0),
            vel: Vec3::ZERO,
            activity: Activity::Search,
            held: None,
            heard_station: None,
            intent_version: 0,
            climbed: false,
            value: 50.0,
            guarded: false,
        }),
    }
}

/// Drone 1's own claim and its announced search goal in the allocation gossip it sent this tick.
fn gossip(r: &Run) -> Option<(Claim, Option<Vec2>)> {
    r.out.outbox.iter().find_map(|o| match &o.payload {
        Payload::Allocation { claims, search } => {
            claims.iter().find(|c| c.holder == 1).map(|c| (*c, *search))
        }
        _ => None,
    })
}

/// §7.4's relay, searching: it holds its position and keeps no search goal. Drone 1 hears teammate 2 every second and
/// never the station until tick 151, so it climbs at tick 100. `names` is whom the station's heartbeats list from the one
/// sent at tick 150. Returns the run after tick `until`.
fn stranded_searcher(until: u64, names: &[NodeId]) -> Run {
    let mut r = Run::new();
    r.w.custody.helpers = Helpers::Climb;
    for k in 1..=until {
        let mut inbox = Vec::new();
        if k % 10 == 6 {
            inbox.push(teammate_heartbeat(2, k - 1));
        }
        if k > 150 && k % 10 == 1 {
            inbox.push(station_heartbeat(k - 1, names));
        }
        r.tick(k, &inbox, &[]);
    }
    assert_eq!(r.brain.climb().map(|c| c.tick), Some(100));
    r
}

#[test]
fn a_searching_relay_holds_its_position_and_keeps_no_search_goal() {
    // Climbed and not yet named, it searches on: it flies to its goal at the top of the band and gossips the goal.
    let r = stranded_searcher(149, &[1, 2]);
    let (_, goal) = gossip(&r).expect("drone 1's round is on tick 149");
    let goal = goal.expect("a search goal");
    let m = r.out.motion.unwrap();
    assert_eq!((m.goal, m.agl), (goal, r.w.params.max_agl));
    assert_ne!(goal, HERE);
    // Named by the heartbeat of tick 150, it holds from the tick it hears it: a hover, its own position commanded.
    let r = stranded_searcher(151, &[1, 2]);
    assert!(r.brain.relay(151));
    let m = r.out.motion.unwrap();
    assert_eq!((m.goal, m.agl), (HERE, r.w.params.max_agl));
    // At its next round it drops the goal, so no teammate is kept off that ground, and it carries out no option:
    // its heartbeat's value is 0.
    let r = stranded_searcher(159, &[1, 2]);
    let (claim, goal) = gossip(&r).expect("drone 1's round is on tick 159");
    assert_eq!((claim.slot(), goal), (None, None));
    assert_eq!(
        r.brain.duty(),
        Duty::Search {
            cell: None,
            since: 0
        }
    );
    assert_eq!((r.out.record.target, r.out.record.chosen), (None, None));
    let value = r
        .out
        .outbox
        .iter()
        .find_map(|o| o.payload.heartbeat().map(|hb| (hb.climbed, hb.value)));
    assert_eq!(value, Some((true, 0.0)), "its heartbeat is on tick 159 too");
    // The station naming a teammate only: the team is heard through someone else, and drone 1 searches on.
    let r = stranded_searcher(199, &[2]);
    assert!(!r.brain.relay(199));
    assert_ne!(r.out.motion.unwrap().goal, HERE);
    assert!(gossip(&r).expect("a round").1.is_some());
}

/// §7.4's relay and custody, one run. Drone 1 climbs at tick 100 hearing teammate 2, and sees the vehicle from tick 200.
/// - It makes no bid in the first 30 s of its climb, and claims the slot at its first round after, tick 409.
/// - Named from the station's heartbeat of tick 450, it holds its position, and keeps the slot at a bid of zero.
/// - Teammate 2 claims the slot at tick 461; drone 1 hands it over make-before-break, and 2 reports at tick 474.
/// - It makes no bid while it is the relay, though 2's claim lapses and the slot stands free.
/// - The station's last heartbeat is of tick 600. Ten seconds on it is no relay, and claims the slot again.
#[test]
fn the_relay_gives_up_its_slot_make_before_break_and_bids_again_only_once_it_is_no_relay() {
    let mut r = Run::new();
    r.w.custody.helpers = Helpers::Climb;
    let held = slot(id(1, 0));
    let hold = |r: &Run| {
        let m = r.out.motion.unwrap();
        (m.goal == HERE, m.agl)
    };
    for k in 1..=720u64 {
        let mut inbox = Vec::new();
        if k % 10 == 6 {
            inbox.push(teammate_heartbeat(2, k - 1));
        }
        if (451..=601).contains(&k) && k % 10 == 1 {
            inbox.push(station_heartbeat(k - 1, &[1, 2]));
        }
        if (462..=502).contains(&k) && k % 10 == 2 {
            inbox.push(claim_msg(2, k - 1, held, vehicle(k - 1), 0.5));
        }
        if k == 475 {
            inbox.push(report(2, 474, id(1, 0), vehicle(474), Vec2::new(10.0, 0.0)));
        }
        let seen: Vec<Detection> = (k >= 200).then(|| det(k, vehicle(k))).into_iter().collect();
        r.tick(k, &inbox, &seen);
        let case = format!("tick {k}");
        match k {
            100 => assert_eq!(r.brain.climb().map(|c| c.tick), Some(100)),
            200..=408 => assert_eq!(r.brain.slot(), None, "{case}: 30 s from its climb"),
            409 => {
                let (claim, _) = gossip(&r).expect("a round");
                assert_eq!(claim.slot(), Some(held), "{case}");
                assert!(claim.bid > 0.0);
            }
            450 => assert!(!hold(&r).0, "{case}: not named yet, it flies its custody"),
            451..=458 => {
                assert!(r.brain.relay(k), "{case}");
                assert_eq!(hold(&r), (true, r.w.params.max_agl), "{case}");
            }
            459 => {
                let (claim, _) = gossip(&r).expect("a round");
                assert_eq!((claim.slot(), claim.bid), (Some(held), 0.0), "{case}");
                assert!(matches!(r.brain.duty(), Duty::Custody { .. }), "{case}");
                assert_eq!(r.out.record.target, None, "{case}: it flies to no point");
            }
            469 => {
                assert!(
                    matches!(r.brain.duty(), Duty::Handover { to: 2, .. }),
                    "{case}: {:?}",
                    r.brain.duty()
                );
                assert!(matches!(r.out.record.reason, Reason::Outbid { by: 2, .. }));
                assert_eq!(gossip(&r).expect("a round").0.slot(), None, "{case}");
            }
            474 => assert!(matches!(r.brain.duty(), Duty::Handover { .. }), "{case}"),
            475 => {
                assert_eq!(r.out.record.reason, Reason::HandedOver { to: 2 }, "{case}");
                assert_eq!(r.brain.slot(), None);
            }
            476..=700 => {
                assert!(r.brain.relay(k), "{case}");
                assert_eq!(r.brain.slot(), None, "{case}: the relay makes no bid");
                assert_eq!(hold(&r), (true, r.w.params.max_agl), "{case}");
            }
            701..=708 => assert!(!r.brain.relay(k), "{case}: 10 s unnamed"),
            709 => {
                assert_eq!(r.brain.slot(), Some(held), "{case}: it bids again");
                assert!(!hold(&r).0, "{case}");
            }
            _ => {}
        }
    }
    // Not vacuous: teammate 2's last claim, of tick 501, had lapsed by tick 552, so the slot stood free for the relay's
    // rounds from 559 to 699.
    let lease = (r.w.custody.lease_s / DT) as u64;
    assert!(501 + lease < 559);
}

/// A relay's handover whose taker withdraws before reporting: the relay takes the slot back, as any custodian does, and
/// its claim stands at zero again for the next teammate.
#[test]
fn a_relay_takes_back_a_slot_its_taker_drops_at_a_zero_bid() {
    let mut r = Run::new();
    r.w.custody.helpers = Helpers::Climb;
    let held = slot(id(1, 0));
    for k in 1..=479u64 {
        let mut inbox = Vec::new();
        if k % 10 == 6 {
            inbox.push(teammate_heartbeat(2, k - 1));
        }
        if k > 450 && k % 10 == 1 {
            inbox.push(station_heartbeat(k - 1, &[1, 2]));
        }
        // Teammate 2 claims the slot at tick 461 and withdraws at 471.
        if k == 462 {
            inbox.push(claim_msg(2, 461, held, vehicle(461), 0.5));
        }
        if k == 472 {
            let mut withdrawn = claim_msg(2, 471, held, vehicle(471), 0.0);
            if let Payload::Allocation { claims, .. } = &mut withdrawn.payload {
                claims[0].on = None;
            }
            inbox.push(withdrawn);
        }
        let seen: Vec<Detection> = (k >= 400).then(|| det(k, vehicle(k))).into_iter().collect();
        r.tick(k, &inbox, &seen);
        if k == 469 {
            assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
        }
    }
    assert!(r.brain.relay(479));
    assert!(matches!(r.brain.duty(), Duty::Custody { .. }));
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: held,
            from: None
        }
    );
    let (claim, _) = gossip(&r).expect("a round on tick 479");
    assert_eq!((claim.slot(), claim.bid), (Some(held), 0.0));
}

#[test]
fn the_decision_record_explains_a_custodian() {
    let mut r = Run::new();
    r.watch(1, 19);
    let rec = &r.out.record;
    assert_eq!(rec.slot, Some(slot(id(1, 0))));
    assert!(rec.nis.is_some());
    assert!((1..=3).contains(&rec.alternatives.len()));
    assert!(
        rec.alternatives
            .windows(2)
            .all(|w| w[0].score() >= w[1].score())
    );
    // The option carried out is the slot won this round, wherever its score ranks.
    let chosen = rec.alternatives[usize::from(rec.chosen.expect("a chosen option"))];
    let Alternative::Hold {
        slot: held,
        priority,
        visibility,
        travel,
        continuity,
        score,
    } = chosen
    else {
        panic!("{chosen:?}");
    };
    assert_eq!(held, slot(id(1, 0)));
    assert!((score - priority * visibility * travel * (1.0 + continuity)).abs() < 1e-12);
    assert!(visibility > 0.0 && travel > 0.0);
    // Beside it, the best search cell it passed over.
    assert!(
        rec.alternatives
            .iter()
            .any(|a| matches!(a, Alternative::Search { .. }))
    );
    assert!(
        rec.claims
            .iter()
            .any(|c| c.holder == 1 && c.slot == Some(slot(id(1, 0))))
    );
}

#[test]
fn a_custodians_record_shows_the_slot_and_the_cell_it_passed_over() {
    let mut r = Run::new();
    // A second vehicle 400 m north, known from drone 3's reports and held by drone 2 at a bid
    // drone 1 cannot beat.
    let other = Vec2::new(1500.0, 1900.0);
    let theirs = slot(id(3, 0));
    for k in 1..=29 {
        let mut inbox = vec![report(3, k - 1, id(3, 0), other, Vec2::ZERO)];
        if k % 10 == 1 {
            inbox.push(claim_msg(2, k - 1, theirs, other, 10.0));
        }
        r.tick(k, &inbox, &[det(k, vehicle(k))]);
    }
    // Tick 29 is drone 1's first round as custodian of its own vehicle.
    let rec = &r.out.record;
    assert_eq!(rec.slot, Some(slot(id(1, 0))));
    assert_eq!(rec.alternatives.len(), 3);
    let chosen = rec.alternatives[usize::from(rec.chosen.expect("a chosen option"))];
    assert!(
        matches!(chosen, Alternative::Hold { slot: s, continuity, .. } if s == slot(id(1, 0)) && continuity > 0.0),
        "{chosen:?}"
    );
    // The auction never scores a slot it cannot win; the record does.
    assert!(
        rec.alternatives.iter().any(
            |a| matches!(a, Alternative::Hold { slot: s, score, .. } if *s == theirs && *score > 0.0)
        ),
        "{:?}",
        rec.alternatives
    );
    assert!(
        rec.alternatives
            .iter()
            .any(|a| matches!(a, Alternative::Search { .. }))
    );
    assert!(
        rec.alternatives
            .windows(2)
            .all(|w| w[0].score() >= w[1].score())
    );
}

#[test]
fn a_searchers_record_scores_a_slot_it_cannot_win() {
    let mut r = Run::new();
    let other = Vec2::new(1500.0, 1900.0);
    let theirs = slot(id(3, 0));
    for k in 1..=9 {
        let mut inbox = vec![report(3, k - 1, id(3, 0), other, Vec2::ZERO)];
        if k == 1 {
            inbox.push(claim_msg(2, 0, theirs, other, 10.0));
        }
        r.tick(k, &inbox, &[]);
    }
    assert!(matches!(r.brain.duty(), Duty::Search { cell: Some(_), .. }));
    let rec = &r.out.record;
    let chosen = rec.alternatives[usize::from(rec.chosen.expect("a chosen option"))];
    // The chosen option is the search goal, the cell the drone flies to.
    let Alternative::Search { cell, .. } = chosen else {
        panic!("{chosen:?}");
    };
    assert_eq!(Some(r.w.mission.grid.center(cell)), rec.target);
    assert!(
        rec.alternatives.iter().any(
            |a| matches!(a, Alternative::Hold { slot: s, score, .. } if *s == theirs && *score > 0.0)
        ),
        "{:?}",
        rec.alternatives
    );
}

#[test]
fn an_outbid_custodian_keeps_watching_until_the_new_one_reports() {
    let mut r = Run::new();
    r.watch(1, 25);
    // Drone 2 claims the slot with a far higher bid.
    r.tick(
        26,
        &[claim_msg(2, 25, slot(id(1, 0)), vehicle(25), 10.0)],
        &[det(26, vehicle(26))],
    );
    r.watch(27, 29);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    assert_eq!(r.out.record.activity, Activity::Handover);
    assert!(matches!(r.out.record.reason, Reason::Outbid { by: 2, .. }));
    // Still reporting while handing over (make-before-break).
    r.watch(30, 34);
    assert_eq!(r.reports(), vec![id(1, 0)]);
    // Drone 2's first contributing report completes the handover.
    let theirs = report(2, 34, id(1, 0), vehicle(34), Vec2::new(10.0, 0.0));
    r.tick(35, &[theirs], &[det(35, vehicle(35))]);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::HandedOver { to: 2 });
}

#[test]
fn an_outbid_custodian_gives_up_when_the_new_one_never_reports() {
    let mut r = Run::new();
    r.watch(1, 25);
    let s = slot(id(1, 0));
    // Drone 2 outbids drone 1 and keeps its claim alive every round, but never reports the
    // vehicle: the handover cannot complete.
    r.tick(
        26,
        &[claim_msg(2, 25, s, vehicle(25), 10.0)],
        &[det(26, vehicle(26))],
    );
    r.watch(27, 29);
    let Duty::Handover { until, .. } = r.brain.duty() else {
        panic!("handover expected, found {:?}", r.brain.duty());
    };
    // Drone 1's round is on tick 29; the handover timeout is 30 s.
    assert_eq!(until, 29 + 300);
    for k in 30..until {
        let inbox = if k % 10 == 5 {
            vec![claim_msg(2, k - 1, s, vehicle(k - 1), 10.0)]
        } else {
            Vec::new()
        };
        r.tick(k, &inbox, &[det(k, vehicle(k))]);
        assert!(
            matches!(r.brain.duty(), Duty::Handover { to: 2, .. }),
            "tick {k}"
        );
    }
    r.tick(until, &[], &[det(until, vehicle(until))]);
    // The slot is released, not retaken: drone 1 returns to search and claims nothing.
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::HandoverTimedOut { to: 2 });
    assert_eq!(r.out.record.last_change_tick, until);
    assert_eq!(r.out.record.slot, None);
}

#[test]
fn a_custodian_handing_over_takes_the_slot_back_when_the_new_claim_lapses() {
    let mut r = Run::new();
    r.watch(1, 25);
    let s = slot(id(1, 0));
    r.tick(
        26,
        &[claim_msg(2, 25, s, vehicle(25), 10.0)],
        &[det(26, vehicle(26))],
    );
    r.watch(27, 29);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    // Drone 2 falls silent: its claim, made at tick 25, expires once it is more than 50 ticks
    // (the 5 s lease) old. Drone 1's rounds fall on ticks 39, 49, … 79.
    r.watch(30, 78);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    r.watch(79, 79);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == s));
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: s,
            from: None
        }
    );
    assert_eq!(r.out.record.last_change_tick, 79);
}

#[test]
fn a_drones_first_decision_records_that_it_started() {
    let mut r = Run::new();
    // Tick 3 is not drone 1's allocation round (ticks 9, 19, …).
    r.tick(3, &[], &[]);
    assert_eq!(r.out.record.reason, Reason::Started);
    assert_eq!(r.out.record.last_change_tick, 3);
    // Later decisions keep it until something changes.
    r.tick(9, &[], &[]);
    assert_eq!(
        (r.out.record.reason, r.out.record.last_change_tick),
        (Reason::Started, 3)
    );
}

#[test]
fn an_outbid_drone_that_never_saw_the_vehicle_lets_go_at_once() {
    let mut r = Run::new();
    // Drone 1 knows the vehicle only from drone 3's reports.
    let far = Vec2::new(1900.0, 1500.0);
    for k in 1..=9 {
        let inbox = [report(3, k - 1, id(3, 0), far, Vec2::ZERO)];
        r.tick(k, &inbox, &[]);
    }
    assert!(matches!(r.brain.duty(), Duty::Custody { .. }));
    let inbox = [
        report(3, 18, id(3, 0), far, Vec2::ZERO),
        claim_msg(2, 18, slot(id(3, 0)), far, 10.0),
    ];
    r.tick(19, &inbox, &[]);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert!(matches!(r.out.record.reason, Reason::Outbid { by: 2, .. }));
}

#[test]
fn a_slot_whose_lease_expired_is_free_to_claim() {
    let mut r = Run::new();
    let far = Vec2::new(1900.0, 1500.0);
    // Drone 2 claimed the track at tick 5 and then fell silent.
    let first = [
        report(3, 4, id(3, 0), far, Vec2::ZERO),
        claim_msg(2, 5, slot(id(3, 0)), far, 10.0),
    ];
    r.tick(6, &first, &[]);
    for k in (9..=59).step_by(10) {
        r.tick(k, &[report(3, k - 1, id(3, 0), far, Vec2::ZERO)], &[]);
        if k < 59 {
            assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
        }
    }
    // Tick 59 is more than 50 ticks (the 5 s lease) after drone 2's claim.
    assert_eq!(
        r.out.record.reason,
        Reason::LeaseExpired {
            slot: slot(id(3, 0))
        }
    );
}

#[test]
fn outbidding_a_live_holder_is_a_win_from_it_even_after_an_earlier_lease_expired() {
    let mut r = Run::new();
    let far = Vec2::new(1900.0, 1500.0);
    let s = slot(id(3, 0));
    // Drone 2 (A) claimed the slot at tick 5 and then fell silent.
    let first = [
        report(3, 4, id(3, 0), far, Vec2::ZERO),
        claim_msg(2, 5, s, far, 10.0),
    ];
    r.tick(6, &first, &[]);
    for k in (9..=49).step_by(10) {
        r.tick(k, &[report(3, k - 1, id(3, 0), far, Vec2::ZERO)], &[]);
        assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
    }
    // A's lease lapsed (tick 58 is more than 50 ticks after its claim), and drone 4 (B) took the
    // slot with a low bid. Drone 1 (C) outbids B at its round: the slot changes hands from B,
    // however long ago A's claim expired.
    let inbox = [
        report(3, 58, id(3, 0), far, Vec2::ZERO),
        claim_msg(4, 58, s, far, 0.001),
    ];
    r.tick(59, &inbox, &[]);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == s));
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: s,
            from: Some(4)
        }
    );
}

#[test]
fn only_the_custodian_reports_a_held_track() {
    let mut r = Run::new();
    // Drone 2 holds the vehicle as (2, 0) and reports it; drone 1 sees it too.
    for k in 1..=40 {
        let theirs = report(2, k - 1, id(2, 0), vehicle(k - 1), Vec2::new(10.0, 0.0));
        let claim = claim_msg(2, k - 1, slot(id(2, 0)), vehicle(k - 1), 10.0);
        r.tick(k, &[theirs, claim], &[det(k, vehicle(k))]);
        assert!(r.reports().is_empty(), "drone 1 reported at tick {k}");
    }
    assert_eq!(r.brain.perception().tracks()[0].id, id(2, 0));
}

#[test]
fn a_busy_custodian_announces_a_vehicle_nobody_holds_once_its_track_settles() {
    let mut r = Run::new();
    r.watch(1, 19);
    assert!(matches!(r.brain.duty(), Duty::Custody { .. }));
    // From tick 20 a second vehicle stands 200 m north. Drone 1 keeps its slot, so the new track
    // stays unclaimed; drone 1 reports it from its first report phase at least 0.5 s after birth.
    let other = Vec2::new(1500.0, 1700.0);
    let mut first = None;
    for k in 20..=34 {
        let mut seen = [det(k, vehicle(k)), det(k, other)];
        skein_model::sensor::sort_detections(&mut seen);
        r.tick(k, &[], &seen);
        if first.is_none() && r.reports().contains(&id(1, 1)) {
            first = Some(k);
        }
    }
    // Born at tick 20; report phases 24 (too young), 29.
    assert_eq!(first, Some(29));
    assert_eq!(r.brain.slot(), Some(slot(id(1, 0))));
}

#[test]
fn a_custodians_slot_follows_its_track_to_a_new_identity() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    let mut step = |brain: &mut CustodyBrain, k: u64, inbox: &[Message]| {
        out.clear();
        let seen = [det(k, vehicle(k))];
        brain.decide(&drone_view(&w, k, 5, HERE, inbox, &seen), &mut out);
        out.outbox.clone()
    };
    // Drone 5 claims the vehicle as (5, 0) on its round at tick 5 and reports it (public).
    for k in 1..=15 {
        step(&mut brain, k, &[]);
    }
    assert_eq!(brain.slot(), Some(slot(id(5, 0))));
    // Drone 3 reports the same vehicle under the lower public identity (3, 4): the track takes
    // it, and the held slot follows at once.
    let theirs = report(3, 15, id(3, 4), vehicle(15), Vec2::new(10.0, 0.0));
    step(&mut brain, 16, &[theirs]);
    assert_eq!(brain.slot(), Some(slot(id(3, 4))));
    assert!(matches!(brain.duty(), Duty::Custody { .. }));
    // The next round claims the renamed slot.
    let mut claims = Vec::new();
    for k in 17..=25 {
        for o in step(&mut brain, k, &[]) {
            if let Payload::Allocation { claims: c, .. } = o.payload {
                claims.extend(c);
            }
        }
    }
    assert!(
        claims
            .iter()
            .any(|c| c.holder == 5 && c.slot() == Some(slot(id(3, 4))))
    );
}

#[test]
fn a_vehicle_outside_every_mission_area_is_held_at_the_outside_priority() {
    let mut r = Run::new();
    let far_away = skein_model::mission::MissionArea {
        name: "south-west".into(),
        priority: 1.0,
        polygon: vec![
            Vec2::new(0.0, 0.0),
            Vec2::new(500.0, 0.0),
            Vec2::new(500.0, 500.0),
            Vec2::new(0.0, 500.0),
        ],
    };
    r.w.mission = skein_model::view::MissionPublic::new(
        r.w.mission.ground_station,
        r.w.mission.initial_patrol,
        vec![far_away],
        r.w.mission.grid,
    );
    r.watch(1, 19);
    assert!(matches!(r.brain.duty(), Duty::Custody { .. }));
    let Alternative::Hold { priority, .. } = r.out.record.alternatives[0] else {
        panic!("{:?}", r.out.record.alternatives[0]);
    };
    assert_eq!(priority, r.w.custody.outside_priority);
}

#[test]
fn a_second_slot_is_retired_when_the_track_leaves_the_high_priority_area() {
    let mut r = Run::new();
    let hot = skein_model::mission::MissionArea {
        name: "hot".into(),
        priority: 2.0,
        polygon: vec![
            Vec2::new(1800.0, 1400.0),
            Vec2::new(2000.0, 1400.0),
            Vec2::new(2000.0, 1600.0),
            Vec2::new(1800.0, 1600.0),
        ],
    };
    r.w.mission = skein_model::view::MissionPublic::new(
        r.w.mission.ground_station,
        r.w.mission.initial_patrol,
        vec![hot],
        r.w.mission.grid,
    );
    let far = Vec2::new(1900.0, 1500.0);
    // Drone 1 knows the vehicle only from drone 3's reports; drone 2 already holds the track's
    // first slot, so drone 1's cheapest slot to win is its second, high-priority-only slot.
    for k in 1..=9 {
        let mut inbox = vec![report(3, k - 1, id(3, 0), far, Vec2::ZERO)];
        if k == 1 {
            inbox.push(claim_msg(2, 1, slot(id(3, 0)), far, 10.0));
        }
        r.tick(k, &inbox, &[]);
    }
    let second = SlotId {
        track: id(3, 0),
        index: 1,
    };
    let Duty::Custody { slot: held, .. } = r.brain.duty() else {
        panic!(
            "custody of the second slot expected, found {:?}",
            r.brain.duty()
        );
    };
    assert_eq!(held, second);
    // The area's priority drops: the track keeps only its first slot, held by drone 2.
    r.w.mission = skein_model::view::MissionPublic::new(
        r.w.mission.ground_station,
        r.w.mission.initial_patrol,
        Vec::new(),
        r.w.mission.grid,
    );
    for k in 10..=18 {
        r.tick(k, &[report(3, k - 1, id(3, 0), far, Vec2::ZERO)], &[]);
    }
    r.tick(19, &[report(3, 18, id(3, 0), far, Vec2::ZERO)], &[]);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::SlotRetired { slot: second });
}

#[test]
fn a_renamed_slots_claim_still_shows_its_holder_to_a_teammate() {
    let mut r = Run::new();
    // Drone 1 first knows the vehicle as (5, 0), reported and claimed by drone 5.
    let theirs = report(5, 1, id(5, 0), vehicle(1), Vec2::new(10.0, 0.0));
    let claim = claim_msg(5, 1, slot(id(5, 0)), vehicle(1), 10.0);
    r.tick(1, &[theirs, claim], &[]);
    // Drone 3 reports the same vehicle under the lower identity (3, 4): drone 1's own copy of
    // the track renames (as in `a_custodians_slot_follows_its_track_to_a_new_identity`). Drone 5's
    // claim stands as drone 5 made it, on (5, 0), a name drone 1 now holds no track under.
    let theirs2 = report(3, 2, id(3, 4), vehicle(2), Vec2::new(10.0, 0.0));
    r.tick(2, &[theirs2], &[]);
    assert_eq!(
        r.brain
            .perception()
            .tracks()
            .iter()
            .map(|t| t.id)
            .collect::<Vec<_>>(),
        vec![id(3, 4)]
    );
    assert_eq!(
        r.brain.claims().get(5).and_then(|c| c.slot()),
        Some(slot(id(5, 0)))
    );
    // At its own next allocation round, drone 1 is still a searcher: the claim's position resolves it to
    // drone 1's renamed track, so the slot's holder is visible and it cannot claim the slot for free in
    // the window before drone 5's next round. Its card lists drone 5 on the slot by drone 1's own name.
    for k in 3..=9 {
        r.tick(k, &[], &[]);
    }
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    let rows = &r.out.record.claims;
    assert_eq!(
        rows.iter().map(|c| (c.holder, c.slot)).collect::<Vec<_>>(),
        vec![(5, Some(slot(id(3, 4))))]
    );
    // And it passes the claim on as drone 5 made it.
    let relayed = r.out.outbox.iter().find_map(|o| match &o.payload {
        Payload::Allocation { claims, .. } => claims.iter().find(|c| c.holder == 5).copied(),
        _ => None,
    });
    assert_eq!(
        relayed.and_then(|c| c.on),
        Some(Claimed {
            slot: slot(id(5, 0)),
            pos: vehicle(1)
        })
    );
}

#[test]
fn a_claim_arriving_with_the_renaming_report_still_shows_its_holder() {
    let mut r = Run::new();
    // Drone 1 first knows the vehicle as (5, 0), but has not yet heard drone 5's claim on it.
    r.tick(
        1,
        &[report(5, 1, id(5, 0), vehicle(1), Vec2::new(10.0, 0.0))],
        &[],
    );
    // Drone 3's renaming report and drone 5's claim on the pre-rename identity (5, 0) arrive in
    // the very same inbox. The claim is kept as it was made, naming a slot drone 1 tracks nothing
    // under any more, and is read through the track it resolves to.
    let theirs = report(3, 2, id(3, 4), vehicle(2), Vec2::new(10.0, 0.0));
    let claim = claim_msg(5, 1, slot(id(5, 0)), vehicle(1), 10.0);
    r.tick(2, &[theirs, claim], &[]);
    assert_eq!(
        r.brain.claims().get(5).and_then(|c| c.slot()),
        Some(slot(id(5, 0)))
    );
    // At its own next allocation round, drone 1 is still a searcher: it must not win the renamed
    // slot for free before drone 5's next round.
    for k in 3..=9 {
        r.tick(k, &[], &[]);
    }
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
}

/// The fault this slice is for (M2 spec §5.1), at a searcher: a teammate holds the vehicle under a name this drone
/// has no track of. Read by name, the slot of this drone's own track stood free and it took it: two custodians of one
/// vehicle, neither ever contending with the other.
#[test]
fn a_drone_does_not_claim_a_vehicle_a_teammate_holds_under_another_name() {
    let mut r = Run::new();
    // Drone 1 sees the vehicle from tick 1 and names it (1, 0). Drone 2 holds it as (2, 0) at a bid drone 1 cannot
    // beat, and gossips its claim each second. Drone 1 hears no report of drone 2's, so the two names never meet.
    let mut reported = Vec::new();
    for k in 1..=39 {
        let inbox = if k % 10 == 1 {
            vec![claim_msg(2, k - 1, slot(id(2, 0)), vehicle(k - 1), 10.0)]
        } else {
            Vec::new()
        };
        r.tick(k, &inbox, &[det(k, vehicle(k))]);
        reported.extend(r.reports());
    }
    // The premise: its one track of the vehicle is its own (1, 0), confirmed, and it holds none named (2, 0).
    let tracks = r.brain.perception().tracks();
    assert_eq!(
        tracks.iter().map(|t| t.id).collect::<Vec<_>>(),
        vec![id(1, 0)]
    );
    assert!(tracks[0].is_confirmed());
    // Its rounds at ticks 9 to 39 leave it searching: the slot of its own track is drone 2's, as its card lists it.
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(
        (r.out.record.claims.iter())
            .map(|c| (c.holder, c.slot))
            .collect::<Vec<_>>(),
        vec![(2, Some(slot(id(1, 0))))]
    );
    // And it leaves the reporting to the holder: a track somebody holds is not announced.
    assert_eq!(reported, Vec::<TrackId>::new());
    // The premise: with no claim heard it takes the slot at its second round, and reports the track.
    let mut alone = Run::new();
    alone.watch(1, 19);
    assert!(matches!(alone.brain.duty(), Duty::Custody { slot: s, .. } if s == slot(id(1, 0))));
}

/// The same fault at a custodian: a claim on its vehicle under another name, at a higher bid, outbids it, and the
/// hand-over ends on the new custodian's report under that other name.
#[test]
fn a_custodian_is_outbid_by_a_claim_on_its_vehicle_under_another_name() {
    let mut r = Run::new();
    r.watch(1, 25);
    let own = slot(id(1, 0));
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == own));
    // Drone 2 claims the vehicle as (2, 0), a few metres from where drone 1 holds it, with a far higher bid.
    let theirs = claim_msg(
        2,
        25,
        slot(id(2, 0)),
        vehicle(25) + Vec2::new(4.0, -3.0),
        10.0,
    );
    r.tick(26, &[theirs], &[det(26, vehicle(26))]);
    r.watch(27, 29);
    assert!(
        r.brain.perception().track(id(2, 0)).is_none(),
        "the premise: drone 1 holds no track under the claim's name"
    );
    assert!(
        matches!(r.brain.duty(), Duty::Handover { to: 2, slot, .. } if slot == own),
        "{:?}",
        r.brain.duty()
    );
    assert!(matches!(r.out.record.reason, Reason::Outbid { by: 2, .. }));
    // Make-before-break across the two names: drone 2's report of (2, 0) fuses into drone 1's track by position.
    r.watch(30, 34);
    let theirs = report(2, 34, id(2, 0), vehicle(34), Vec2::new(10.0, 0.0));
    r.tick(35, &[theirs], &[det(35, vehicle(35))]);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::HandedOver { to: 2 });
}

/// The other half of the fault: a claim under this drone's own name for its track, on another vehicle. Read by name
/// it took the drone's slot (`an_outbid_custodian_keeps_watching_until_the_new_one_reports` is that claim placed on
/// the drone's own vehicle). Read by position it is set against none of the drone's slots, and is still passed on.
#[test]
fn a_claim_under_the_drones_own_name_on_another_vehicle_does_not_take_its_slot() {
    let mut r = Run::new();
    r.watch(1, 25);
    let own = slot(id(1, 0));
    // Drone 2 holds a vehicle 600 m north under the name (1, 0), and bids far higher, second after second.
    let there = Vec2::new(1700.0, 2100.0);
    for k in 26..=59 {
        let inbox = if k % 10 == 6 {
            vec![claim_msg(2, k - 1, own, there, 10.0)]
        } else {
            Vec::new()
        };
        r.tick(k, &inbox, &[det(k, vehicle(k))]);
        assert!(
            matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == own),
            "tick {k}: {:?}",
            r.brain.duty()
        );
    }
    // Tick 59 is a round. The card lists the drone alone on its slot; the gossip carries drone 2's claim as it was
    // made, for a drone further on that may hold that vehicle.
    assert_eq!(
        (r.out.record.claims.iter())
            .map(|c| (c.holder, c.slot))
            .collect::<Vec<_>>(),
        vec![(1, Some(own))]
    );
    let relayed = r.out.outbox.iter().find_map(|o| match &o.payload {
        Payload::Allocation { claims, .. } => claims.iter().find(|c| c.holder == 2).copied(),
        _ => None,
    });
    assert_eq!(
        relayed,
        Some(Claim {
            holder: 2,
            on: Some(Claimed {
                slot: own,
                pos: there
            }),
            bid: 10.0,
            tick: 55,
        })
    );
}

#[test]
fn a_drones_claim_says_where_it_holds_the_slots_track_on_the_tick_it_is_made() {
    let mut r = Run::new();
    // A searcher's claim is on no slot, and carries no position.
    r.tick(9, &[], &[]);
    assert_eq!(gossip(&r).expect("a round on tick 9").0.on, None);
    // It claims the vehicle at tick 19: the claim carries its own estimate of the track's position then.
    r.watch(10, 19);
    let own = slot(id(1, 0));
    let held_at = |r: &Run| r.brain.perception().track(own.track).unwrap().est.pos();
    let (claim, _) = gossip(&r).expect("a round on tick 19");
    let first = held_at(&r);
    assert_eq!(
        (claim.on, claim.tick),
        (
            Some(Claimed {
                slot: own,
                pos: first
            }),
            19
        )
    );
    assert!((first - vehicle(19)).norm() < 10.0, "{first:?}");
    // A second on the vehicle has driven 10 m, and the next claim says so.
    r.watch(20, 29);
    let (claim, _) = gossip(&r).expect("a round on tick 29");
    assert_eq!(
        (claim.on, claim.tick),
        (
            Some(Claimed {
                slot: own,
                pos: held_at(&r)
            }),
            29
        )
    );
    assert!(held_at(&r).e > first.e + 5.0);
    // Its own claim in its table is the one it sent.
    assert_eq!(r.brain.claims().get(1), Some(claim));
}

/// A round lists each claim of another drone's that it read, with what it resolved to, for the evaluator; a tick with
/// no round lists none, and the drone's own claim is never among them.
#[test]
fn a_round_lists_the_claims_it_read_and_what_each_resolved_to() {
    use skein_model::view::{Resolution, Resolved};
    let mut r = Run::new();
    r.watch(1, 25);
    let own = slot(id(1, 0));
    // Three claims heard at tick 26: on the drone's vehicle under another name; under its own name on a vehicle 600 m
    // north; and under a name it does not know, 900 m south.
    let inbox = [
        claim_msg(2, 25, slot(id(2, 0)), vehicle(25), 0.01),
        claim_msg(3, 25, own, Vec2::new(1700.0, 2100.0), 0.01),
        claim_msg(4, 25, slot(id(4, 7)), Vec2::new(1700.0, 600.0), 0.01),
    ];
    r.tick(26, &inbox, &[det(26, vehicle(26))]);
    assert_eq!(r.out.resolutions, Vec::new(), "tick 26 is no round");
    r.watch(27, 28);
    assert_eq!(r.out.resolutions, Vec::new());
    r.watch(29, 29);
    let read = |holder, named, to| Resolution {
        holder,
        tick: 25,
        named,
        to,
    };
    assert_eq!(
        r.out.resolutions,
        vec![
            read(2, id(2, 0), Resolved::Track(id(1, 0))),
            read(3, id(1, 0), Resolved::Elsewhere),
            read(4, id(4, 7), Resolved::Unknown),
        ]
    );
    // The next tick's list is empty again, and a round a lease later reads none of them.
    r.watch(30, 30);
    assert_eq!(r.out.resolutions, Vec::new());
    r.watch(31, 79);
    assert_eq!(r.out.resolutions, Vec::new(), "tick 79: every claim lapsed");
}

/// A vehicle 200 m west of the drone, driving east at 40 m/s: it covers the gate's reach around a fresh claim in two
/// to three seconds.
fn fast(tick: u64) -> Vec2 {
    Vec2::new(1300.0 + 40.0 * tick as f64 * DT, 1500.0)
}

/// A claim is placed where the reader's track was on the tick the claim was made (M2 spec §5.2, the comparison
/// tick), while it is live and when it has lapsed. Drone 2 claims a fast vehicle once, under its own name, and falls
/// silent. By drone 1's later rounds the vehicle is far outside the gate around where that claim placed it: compared
/// with the vehicle's place now, the claim would be on no track of drone 1's, the slot would stand free, and drone 1
/// would take a vehicle its teammate holds.
#[test]
fn a_claim_is_placed_where_the_vehicle_was_on_the_tick_it_was_made() {
    let own = slot(id(1, 0));
    let mut r = Run::new();
    // Drone 2's one claim, made at tick 0 where the vehicle was then and heard at tick 1. Drone 1 sees the vehicle
    // from tick 1.
    for k in 1..=59 {
        let inbox = if k == 1 {
            vec![claim_msg(2, 0, slot(id(2, 0)), fast(0), 10.0)]
        } else {
            Vec::new()
        };
        r.tick(k, &inbox, &[det(k, fast(k))]);
        if k % 10 == 9 && k < 59 {
            // Each round while the claim is live: the slot of drone 1's own track is drone 2's.
            assert!(
                matches!(r.brain.duty(), Duty::Search { .. }),
                "tick {k}: {:?}",
                r.brain.duty()
            );
            assert_eq!(
                (r.out.record.claims.iter())
                    .map(|c| (c.holder, c.slot))
                    .collect::<Vec<_>>(),
                vec![(2, Some(own))],
                "tick {k}"
            );
        }
        if k == 49 {
            // The premise: by now the vehicle is nearly 200 m from where the claim placed it, twice the gate's reach
            // around a fresh claim, and drone 1's track is on the vehicle.
            let held = r.brain.perception().track(own.track).unwrap().est.pos();
            assert!((held - fast(49)).norm() < 10.0, "{held:?}");
            assert!((held - fast(0)).norm() > 180.0, "{held:?}");
        }
    }
    // Tick 59: the claim, 5.9 s old, has lapsed, and drone 1 takes the slot. It lapsed on this slot: placed at its own
    // tick it is still on drone 1's track, 236 m back along the road.
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == own));
    assert_eq!(r.out.record.reason, Reason::LeaseExpired { slot: own });
    // The premise: with no claim heard, drone 1 takes the vehicle at its first round.
    let mut alone = Run::new();
    for k in 1..=9 {
        alone.tick(k, &[], &[det(k, fast(k))]);
    }
    assert!(matches!(alone.brain.duty(), Duty::Custody { slot, .. } if slot == own));
}

/// A claim is read at the reader's own tick: it has lapsed when it is more than a lease old on the tick of the round
/// that reads it, and not a tick sooner. Drone 1's round falls on tick 59, with a lease of 50 ticks.
#[test]
fn a_claim_lapses_when_it_is_more_than_a_lease_old_on_the_tick_of_the_round() {
    let own = slot(id(1, 0));
    // Drone 2's one claim, made on tick `made` and heard a tick later; drone 1 sees the vehicle from tick 11, after
    // it has heard the claim either way. Returns the run after tick 59.
    let run = |made: u64| {
        let mut r = Run::new();
        for k in 1..=59 {
            let inbox = if k == made + 1 {
                vec![claim_msg(2, made, slot(id(2, 0)), vehicle(made), 10.0)]
            } else {
                Vec::new()
            };
            let seen: Vec<Detection> = (k >= 11).then(|| det(k, vehicle(k))).into_iter().collect();
            r.tick(k, &inbox, &seen);
            if k == 49 {
                assert!(
                    matches!(r.brain.duty(), Duty::Search { .. }),
                    "made at {made}: the claim holds the slot at tick 49"
                );
            }
        }
        r
    };
    assert_eq!(Run::new().w.custody.lease_s / DT, 50.0);
    // Made at tick 8: 51 ticks old at the round. Lapsed, and drone 1 takes the slot whose lease expired.
    let r = run(8);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == own));
    assert_eq!(r.out.record.reason, Reason::LeaseExpired { slot: own });
    // Made at tick 9: 50 ticks old at the round. Live, and the slot is still drone 2's.
    let r = run(9);
    assert!(
        matches!(r.brain.duty(), Duty::Search { .. }),
        "{:?}",
        r.brain.duty()
    );
    assert_eq!(
        (r.out.record.claims.iter())
            .map(|c| (c.holder, c.slot))
            .collect::<Vec<_>>(),
        vec![(2, Some(own))]
    );
}

/// A drone's own claim follows its own rename, so that it stands on its slot between its rounds. Drone 5 holds the
/// vehicle; a teammate's report gives its track a lower name; a second teammate claims the vehicle at a bid just
/// under drone 5's. At drone 5's next round its own claim, under the new name, is the higher on its slot, and it
/// keeps the slot. Left under the old name its claim would be on a slot of no track, the lower bid would stand alone
/// on the slot it holds, and it would hand its vehicle over to a drone that bid less.
#[test]
fn a_custodian_stands_on_its_slot_through_its_own_rename() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    let mut step = |brain: &mut CustodyBrain, k: u64, inbox: &[Message]| {
        out.clear();
        let seen = [det(k, vehicle(k))];
        brain.decide(&drone_view(&w, k, 5, HERE, inbox, &seen), &mut out);
        out.clone()
    };
    // Drone 5 claims the vehicle as (5, 0) at tick 5; its claim at its round on tick 15 carries its bid.
    let mut bid = None;
    for k in 1..=15 {
        let sent = step(&mut brain, k, &[]);
        for o in &sent.outbox {
            if let Payload::Allocation { claims, .. } = &o.payload {
                bid = claims.iter().find(|c| c.holder == 5).map(|c| c.bid);
            }
        }
    }
    let (was, now) = (slot(id(5, 0)), slot(id(3, 4)));
    assert_eq!(brain.slot(), Some(was));
    let bid = bid.expect("drone 5's claim at tick 15");
    assert_eq!(
        brain.claims().get(5).map(|c| (c.slot(), c.bid)),
        Some((Some(was), bid))
    );
    // Tick 16: drone 3 reports the vehicle under the lower name (3, 4), and drone 2 claims it, under a name of its
    // own, at 3 % under drone 5's bid: inside the hysteresis margin, so drone 5's bid a second later cannot beat it
    // as a challenger's would have to.
    let lower = report(3, 15, id(3, 4), vehicle(15), Vec2::new(10.0, 0.0));
    let theirs = claim_msg(2, 15, slot(id(2, 7)), vehicle(15), 0.97 * bid);
    step(&mut brain, 16, &[lower, theirs]);
    assert_eq!(brain.slot(), Some(now), "the held slot follows the rename");
    // The rule: its own claim in its table follows too, bid and tick as they were.
    assert_eq!(
        brain.claims().get(5).map(|c| (c.slot(), c.bid, c.tick)),
        Some((Some(now), bid, 15))
    );
    // Its round at tick 25 keeps the slot: on it, its own claim is the higher.
    for k in 17..=25 {
        let sent = step(&mut brain, k, &[]);
        assert!(
            matches!(brain.duty(), Duty::Custody { slot, .. } if slot == now),
            "tick {k}: {:?}",
            brain.duty()
        );
        if k == 25 {
            assert_eq!(
                (sent.record.claims.iter())
                    .map(|c| (c.holder, c.slot))
                    .collect::<Vec<_>>(),
                vec![(5, Some(now))],
                "drone 2's claim is on drone 5's slot, and the lower"
            );
        }
    }
}

/// A plain win is not a lease that expired because some claim lapsed long ago: the gate around a claim grows with its
/// age, and a minute on it reaches kilometres. Drone 2 claimed a vehicle 3 km north, once, a minute before drone 1
/// finds its own.
#[test]
fn a_win_a_minute_after_a_far_claim_lapsed_is_not_a_lease_that_expired() {
    let own = slot(id(1, 0));
    let mut r = Run::new();
    let far = Vec2::new(1700.0, 4500.0);
    r.tick(6, &[claim_msg(2, 5, slot(id(2, 0)), far, 10.0)], &[]);
    for k in 7..=619 {
        r.tick(k, &[], &[]);
    }
    // Drone 1 sees its vehicle from tick 620 and takes its slot at its round on tick 629.
    r.watch(620, 629);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == own));
    // The premise: the lapsed claim is still in its table, 3 km from the vehicle and 62 s old.
    let lapsed = r
        .brain
        .claims()
        .get(2)
        .and_then(|c| c.on)
        .expect("drone 2's claim");
    assert!((lapsed.pos - vehicle(629)).norm() > 2900.0);
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: own,
            from: None
        }
    );
}

#[test]
fn coverage_cells_go_back_only_into_an_emptied_brain_and_only_one_per_grid_cell() {
    let w = world();
    let grid = &w.mission.grid;
    let n = grid.len();
    let mut brain = CustodyBrain::new(grid);
    // A brain that still holds its grid refuses cells and hands them back.
    assert_eq!(
        brain.restore_coverage_cells(grid, vec![7; n]),
        Err(vec![7; n])
    );
    let mut cells = brain.take_coverage_cells();
    assert_eq!(cells, vec![0; n]);
    // Emptied, it still refuses one cell too few or too many.
    for wrong in [n - 1, n + 1] {
        assert_eq!(
            brain.restore_coverage_cells(grid, vec![7; wrong]),
            Err(vec![7; wrong])
        );
    }
    cells[3] = 42;
    assert_eq!(brain.restore_coverage_cells(grid, cells.clone()), Ok(()));
    assert_eq!(brain.coverage().seen(3), 42);
    assert_eq!(brain.take_coverage_cells(), cells);
}
