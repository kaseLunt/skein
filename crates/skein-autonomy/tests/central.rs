//! The central comparison arm (design note `2026-11-22-why-decentralized`), driven through `decide` with hand-built
//! views: the station's round from its fleet and its picture, and a drone following an assignment, falling back to the
//! auction 10 s after the last one, and following again.

mod common;

use common::{DT, GROUND_M, World, det, drone_view, id, report, station_view, world};
use skein_autonomy::central::ORDER_LIVE_TICKS;
use skein_autonomy::observe::Planner;
use skein_autonomy::score::Scoring;
use skein_autonomy::{CustodyBrain, DroneAutonomy, Duty, StationBrain};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::MissionIntent;
use skein_model::msg::{
    Assigned, Assignment, Claim, Claimed, Dest, GROUND_STATION, Heartbeat, Held, Message, NodeId,
    OperatorInput, Payload, SlotId, TrackId, TrackReport,
};
use skein_model::params::{Allocation, Fallback};
use skein_model::sensor::Detection;
use skein_model::view::{Activity, Alternative, Intents, Reason, StationIntents};

const HERE: Vec2 = Vec2::new(1500.0, 1500.0);

/// A vehicle 200 m east of the drone, driving east at 10 m/s.
fn vehicle(tick: u64) -> Vec2 {
    Vec2::new(1700.0 + 10.0 * tick as f64 * DT, 1500.0)
}

fn slot(track: TrackId) -> SlotId {
    SlotId { track, index: 0 }
}

/// The slot drone 1 holds on the vehicle it found itself.
const OWN: SlotId = SlotId {
    track: TrackId { origin: 1, seq: 0 },
    index: 0,
};

/// The station's report of track `id`, still at `pos`, as its assignment carries it.
fn station_report(sent_tick: u64, id: TrackId, pos: Vec2) -> TrackReport {
    let Payload::TrackReport(r) = report(GROUND_STATION, sent_tick, id, pos, Vec2::ZERO).payload
    else {
        unreachable!()
    };
    r
}

/// The station's assignment made at `sent_tick`: `slots` as (slot, holder, the station's position for the track).
fn order(sent_tick: u64, slots: &[(SlotId, NodeId, Vec2)], idle: &[NodeId]) -> Message {
    order_of(
        sent_tick,
        slots
            .iter()
            .map(|&(slot, holder, pos)| Assigned {
                slot,
                holder,
                report: station_report(sent_tick, slot.track, pos),
            })
            .collect(),
        idle,
    )
}

fn order_of(sent_tick: u64, slots: Vec<Assigned>, idle: &[NodeId]) -> Message {
    Message {
        from: GROUND_STATION,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Assignment(Assignment {
            slots,
            idle: idle.to_vec(),
        }),
    }
}

/// An assignment whose report of the one slot it gives cannot be fused: its covariance is not positive definite.
fn order_unfusable(sent_tick: u64, slot: SlotId, holder: NodeId, pos: Vec2) -> Message {
    let mut report = station_report(sent_tick, slot.track, pos);
    report.cov = [[0.0; 4]; 4];
    order_of(
        sent_tick,
        vec![Assigned {
            slot,
            holder,
            report,
        }],
        &[],
    )
}

struct Run {
    w: World,
    brain: CustodyBrain,
    out: Intents,
}

impl Run {
    fn new() -> Self {
        Self::in_world(world())
    }

    /// Drone 1 in a world of the central arm, with the auction as its fallback or none (the controller alone).
    fn central(fallback: Fallback) -> Self {
        let mut w = world();
        (w.custody.allocation, w.custody.fallback) = (Allocation::Central, fallback);
        Self::in_world(w)
    }

    fn in_world(w: World) -> Self {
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

    /// One tick seeing the vehicle, with `m` in the inbox.
    fn hear(&mut self, tick: u64, m: Message) {
        self.tick(tick, &[m], &[det(tick, vehicle(tick))]);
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

    /// This tick's allocation gossip: the drone's own claim and its search goal.
    fn gossip(&self) -> Option<(Claim, Option<Vec2>)> {
        self.out.outbox.iter().find_map(|o| match &o.payload {
            Payload::Allocation { claims, search } => Some((
                *claims
                    .iter()
                    .find(|c| c.holder == 1)
                    .expect("its own claim"),
                *search,
            )),
            _ => None,
        })
    }

    /// Drone 1 holding the vehicle's slot by the auction at tick 25, with no order heard.
    fn custodian() -> Self {
        let mut r = Self::new();
        r.watch(1, 25);
        assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
        assert!(r.brain.order(25).is_none());
        r
    }
}

/// Drone `from`'s allocation gossip holding one claim, on a slot whose track it holds where these tests' world has
/// it: the vehicle's own place for `OWN`, and `THERE` for any other slot.
fn claim_msg(from: u32, sent_tick: u64, s: SlotId, bid: f64) -> Message {
    let pos = if s == OWN { vehicle(sent_tick) } else { THERE };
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

/// The option the drone's decision record marks as chosen.
fn chosen(r: &Run) -> Alternative {
    r.out.record.alternatives[usize::from(r.out.record.chosen.unwrap())]
}

// Drone 1's allocation rounds fall on ticks 9, 19, 29, ...

#[test]
fn a_drone_the_station_gives_no_slot_claims_none_and_takes_the_one_it_is_given() {
    let mut r = Run::new();
    // Counted on, and given nothing: it sees the vehicle and, where the auction would claim it at tick 19, searches.
    r.hear(5, order(4, &[], &[1]));
    for k in 6..=19 {
        r.watch(k, k);
        assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
    }
    assert_eq!(r.out.record.activity, Activity::Search);
    assert_eq!(r.gossip().unwrap().0.slot(), None);
    // A searcher under an order still reports a vehicle nobody claims, which is how the station learns of it.
    r.watch(20, 24);
    assert_eq!(r.reports(), vec![OWN.track]);
    // The station gives it the slot: its next round takes it, with its own observation point.
    r.hear(25, order(24, &[(OWN, 1, vehicle(24))], &[]));
    r.watch(26, 28);
    assert!(
        matches!(r.brain.duty(), Duty::Search { .. }),
        "not before its round"
    );
    r.watch(29, 29);
    let Duty::Custody { slot: held, point } = r.brain.duty() else {
        panic!("custody expected, found {:?}", r.brain.duty());
    };
    assert_eq!(held, OWN);
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: OWN,
            from: None
        }
    );
    let m = r.out.motion.unwrap();
    assert_eq!(
        (m.goal, m.agl, m.speed),
        (point.at, point.agl, r.w.params.max_speed)
    );
    // It gossips its claim as in the auction, so the claim table is current if it has to fall back.
    let (claim, _) = r.gossip().unwrap();
    assert_eq!(claim.slot(), Some(OWN));
    assert!(claim.bid > 0.0 && claim.bid.is_finite());
    // Its first claim on the slot is a newcomer's bid, with no continuity bonus; from its next round it bids as the
    // holder, as in the auction.
    let Alternative::Hold {
        continuity, score, ..
    } = chosen(&r)
    else {
        panic!("a slot is the chosen option");
    };
    assert_eq!((continuity, claim.bid), (0.0, score));
    r.watch(30, 39);
    let Alternative::Hold {
        continuity, score, ..
    } = chosen(&r)
    else {
        panic!("a slot is the chosen option");
    };
    assert_eq!(continuity, r.w.custody.continuity);
    assert_eq!(r.gossip().unwrap().0.bid, score);
    assert!(continuity > 0.0);
}

#[test]
fn an_assignment_that_does_not_name_a_drone_is_not_for_it() {
    // The station names the drones it counts on. One it does not hear, or knows to be deaf, is in neither list, and
    // allocates by the auction.
    let mut r = Run::new();
    r.hear(5, order(4, &[(slot(id(7, 0)), 2, Vec2::ZERO)], &[3]));
    assert!(r.brain.order(5).is_none());
    r.watch(6, 19);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    // Nor is an assignment from any node but the station an order.
    let mut forged = order(24, &[], &[1]);
    forged.from = 2;
    r.hear(25, forged);
    assert!(r.brain.order(25).is_none());
    r.watch(26, 29);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
}

#[test]
fn a_drone_whose_slot_goes_to_another_keeps_watching_until_that_one_reports() {
    let mut r = Run::custodian();
    // The station gives the slot to drone 2.
    r.hear(26, order(25, &[(OWN, 2, vehicle(25))], &[1]));
    r.watch(27, 29);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    assert_eq!(r.out.record.activity, Activity::Handover);
    assert!(matches!(r.out.record.reason, Reason::Outbid { by: 2, .. }));
    // Make-before-break, as in the auction: still reporting while handing over.
    r.watch(30, 34);
    assert_eq!(r.reports(), vec![OWN.track]);
    // Drone 2's first contributing report completes the hand-over.
    let theirs = report(2, 34, OWN.track, vehicle(34), Vec2::new(10.0, 0.0));
    r.hear(35, theirs);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::HandedOver { to: 2 });
}

/// The central arm's half of the fault, at a drone (design note `2026-11-24-identity-under-scarcity`): the station
/// names the vehicle otherwise than the drone does, and gives its slot to another drone. Read by name, the drone's own
/// slot was given to nobody: it let go at once, with no successor to wait for. Read by position the station's slot is
/// on the drone's own track, and it hands over make-before-break as in the auction.
#[test]
fn a_drone_hands_over_to_the_holder_the_station_names_under_another_name() {
    let mut r = Run::custodian();
    // The station holds the vehicle as (9, 9) and gives that slot to drone 2. Drone 1 is counted on and given none.
    let theirs = slot(id(9, 9));
    r.hear(26, order(25, &[(theirs, 2, vehicle(25))], &[1]));
    r.watch(27, 29);
    assert!(
        r.brain.perception().track(theirs.track).is_none(),
        "the premise: the drone holds no track under the station's name"
    );
    assert!(
        matches!(r.brain.duty(), Duty::Handover { to: 2, slot, .. } if slot == OWN),
        "{:?}",
        r.brain.duty()
    );
    assert!(matches!(r.out.record.reason, Reason::Outbid { by: 2, .. }));
    // Drone 2's report of the vehicle, under whatever name, completes it.
    r.watch(30, 34);
    r.hear(
        35,
        report(2, 34, theirs.track, vehicle(34), Vec2::new(10.0, 0.0)),
    );
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::HandedOver { to: 2 });
}

/// And the other half: the station gives another drone a slot it names as this drone names its own track, on another
/// vehicle. Read by name this drone's slot was that drone's, and it handed its vehicle over to a drone that was never
/// coming. Read by position the station's slot is on none of its tracks, and the station gave its own to nobody:
/// released, as the station ordered.
#[test]
fn a_slot_the_station_names_as_the_drone_names_its_own_is_not_its_own_on_another_vehicle() {
    let mut r = Run::custodian();
    // The station's (1, 0) is a vehicle 600 m north, given to drone 2. Of the drone's own vehicle the station says
    // nothing: it holds no track of it.
    r.hear(26, order(25, &[(OWN, 2, Vec2::new(1700.0, 2100.0))], &[1]));
    r.watch(27, 29);
    assert!(
        matches!(r.brain.duty(), Duty::Search { .. }),
        "{:?}",
        r.brain.duty()
    );
    assert_eq!(
        r.out.record.reason,
        Reason::Outbid {
            by: GROUND_STATION,
            los_loss_s: None
        }
    );
    // The premise: the same order with the station's slot placed on the drone's vehicle is a hand-over to drone 2
    // (`a_drone_whose_slot_goes_to_another_keeps_watching_until_that_one_reports`).
    let mut same = Run::custodian();
    same.hear(26, order(25, &[(OWN, 2, vehicle(25))], &[1]));
    same.watch(27, 29);
    assert!(matches!(same.brain.duty(), Duty::Handover { to: 2, .. }));
}

/// Another vehicle's slot, 300 m north of the drone, and the station's position for its track.
const OTHER: SlotId = SlotId {
    track: TrackId { origin: 3, seq: 0 },
    index: 0,
};
const THERE: Vec2 = Vec2::new(1500.0, 1800.0);

/// Drone 1 holding the vehicle's slot, having heard at tick 26 the gossip of each of `on`: (drone, the slot it holds).
fn custodian_among(on: &[(NodeId, SlotId)]) -> Run {
    let mut r = Run::custodian();
    let gossip: Vec<Message> = on.iter().map(|&(d, s)| claim_msg(d, 25, s, 1.0)).collect();
    r.tick(26, &gossip, &[det(26, vehicle(26))]);
    r
}

#[test]
fn a_swap_the_station_orders_that_neither_drone_can_begin_waits_out_the_hand_over() {
    // The arm's known limit (the design note's third addendum). Drone 1 holds the vehicle's slot and drone 2 another.
    // The station gives each the other's, and goes on giving it. By the hand-over rule each watches on until its
    // successor reports, and its successor is the other, doing the same: drone 2 never reports drone 1's vehicle. Drone
    // 1 hands over for the whole 30 s, reporting, and only then leaves for the slot it was given.
    let swap = |k: u64| order(k, &[(OWN, 2, vehicle(k)), (OTHER, 1, THERE)], &[]);
    let mut r = custodian_among(&[(2, OTHER)]);
    for k in 27..29 + 300 {
        match k % 10 {
            6 => r.hear(k, claim_msg(2, k - 1, OTHER, 1.0)),
            7 => r.hear(k, swap(k - 1)),
            _ => r.watch(k, k),
        }
        if k == 28 {
            assert!(
                matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN),
                "not before its round"
            );
        }
        if k >= 29 {
            assert!(
                matches!(r.brain.duty(), Duty::Handover { to: 2, slot, until, .. } if slot == OWN && until == 29 + 300),
                "tick {k}: {:?}",
                r.brain.duty()
            );
        }
        // Make-before-break through the wait: it goes on reporting the vehicle.
        if k == 324 {
            assert_eq!(r.reports(), vec![OWN.track]);
        }
    }
    assert_eq!(r.out.record.last_change_tick, 29);
    // At the 30 s the hand-over is given up, and the drone's round, on that tick, takes the slot the station gave it.
    r.watch(329, 329);
    assert!(
        matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OTHER),
        "{:?}",
        r.brain.duty()
    );
    assert_eq!(
        (r.out.record.reason, r.out.record.last_change_tick),
        (
            Reason::Won {
                slot: OTHER,
                from: Some(2)
            },
            329
        )
    );
}

#[test]
fn a_drone_moved_to_another_slot_hands_its_own_over_first_and_then_takes_the_one_it_was_given() {
    // Drone 1 to drone 2's slot and drone 2 to a slot nobody holds, while drone 4, searching, is given drone 1's. Each
    // waits for its successor, and the first to move is the one with nobody to wait for.
    let third = slot(id(4, 0));
    let chain = |k: u64| {
        order(
            k,
            &[(OWN, 4, vehicle(k)), (OTHER, 1, THERE), (third, 2, HERE)],
            &[],
        )
    };
    let mut r = custodian_among(&[(2, OTHER)]);
    for k in 27..=199 {
        match k % 10 {
            7 => r.hear(k, chain(k - 1)),
            _ => r.watch(k, k),
        }
        if k >= 29 {
            assert!(
                matches!(r.brain.duty(), Duty::Handover { to: 4, slot, .. } if slot == OWN),
                "tick {k}: {:?}",
                r.brain.duty()
            );
        }
    }
    // Drone 4 arrives and reports: the hand-over ends, and drone 1's next round takes the slot it was given.
    r.hear(
        200,
        report(4, 199, OWN.track, vehicle(199), Vec2::new(10.0, 0.0)),
    );
    assert_eq!(r.out.record.reason, Reason::HandedOver { to: 4 });
    for k in 201..=209 {
        match k % 10 {
            7 => r.hear(k, chain(k - 1)),
            _ => r.watch(k, k),
        }
    }
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OTHER));
}

#[test]
fn a_drone_handing_over_under_an_order_gives_up_when_its_successor_never_reports() {
    let mut r = Run::custodian();
    // The station keeps naming drone 2, which never reports the vehicle.
    for k in 26..=29 + 300 {
        if k % 10 == 6 {
            r.hear(k, order(k - 1, &[(OWN, 2, vehicle(k - 1))], &[1]));
        } else {
            r.watch(k, k);
        }
        if (29..29 + 300).contains(&k) {
            assert!(
                matches!(r.brain.duty(), Duty::Handover { to: 2, until, .. } if until == 29 + 300),
                "tick {k}"
            );
        }
    }
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::HandoverTimedOut { to: 2 });
}

#[test]
fn a_drone_handing_over_follows_the_station_to_a_new_successor_or_back_to_itself() {
    let mut r = Run::custodian();
    r.hear(26, order(25, &[(OWN, 2, vehicle(25))], &[1]));
    r.watch(27, 29);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    // The station now names drone 3: the hand-over is to it, on the same clock.
    r.hear(30, order(29, &[(OWN, 3, vehicle(29))], &[1]));
    r.watch(31, 39);
    assert!(
        matches!(r.brain.duty(), Duty::Handover { to: 3, until, .. } if until == 29 + 300),
        "{:?}",
        r.brain.duty()
    );
    assert!(matches!(r.out.record.reason, Reason::Outbid { by: 3, .. }));
    // The station gives the slot back: it holds it again.
    r.hear(40, order(39, &[(OWN, 1, vehicle(39))], &[]));
    r.watch(41, 49);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    assert_eq!(
        (r.out.record.reason, r.out.record.last_change_tick),
        (
            Reason::Won {
                slot: OWN,
                from: None
            },
            49
        )
    );
    assert_eq!(r.gossip().unwrap().0.slot(), Some(OWN));
}

#[test]
fn a_slot_the_station_gives_to_nobody_is_let_go_at_once() {
    // Held: released at the next round, with no successor to wait for.
    let mut r = Run::custodian();
    r.hear(26, order(25, &[], &[1]));
    r.watch(27, 29);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    let released = Reason::Outbid {
        by: GROUND_STATION,
        los_loss_s: None,
    };
    assert_eq!(
        (r.out.record.reason, r.out.record.last_change_tick),
        (released, 29)
    );
    assert_eq!(r.gossip().unwrap().0.slot(), None);
    // Handing over: the same.
    let mut r = Run::custodian();
    r.hear(26, order(25, &[(OWN, 2, vehicle(25))], &[1]));
    r.watch(27, 29);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    r.hear(30, order(29, &[], &[1]));
    r.watch(31, 39);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(
        (r.out.record.reason, r.out.record.last_change_tick),
        (released, 39)
    );
}

#[test]
fn ten_seconds_after_the_last_assignment_a_drone_allocates_by_the_auction_again() {
    assert_eq!(ORDER_LIVE_TICKS, 100, "10 s at 10 Hz");
    // An order made at tick 29 is followed through tick 129, a round of drone 1's; one made at tick 28 is not.
    for (made, followed_at_129) in [(29, true), (28, false)] {
        let mut r = Run::new();
        r.hear(5, order(4, &[], &[1]));
        r.watch(6, made);
        r.hear(made + 1, order(made, &[], &[1]));
        // Counted on and given no slot: it holds none while the order lives, whatever it could win.
        for k in made + 2..=128 {
            r.watch(k, k);
            assert!(
                matches!(r.brain.duty(), Duty::Search { .. }),
                "made {made}, tick {k}"
            );
            assert!(r.brain.order(k).is_some(), "made {made}, tick {k}");
        }
        r.watch(129, 129);
        assert_eq!(r.brain.order(129).is_some(), followed_at_129, "made {made}");
        assert_eq!(
            matches!(r.brain.duty(), Duty::Search { .. }),
            followed_at_129,
            "made {made}: {:?}",
            r.brain.duty()
        );
        // The fallback is the auction: the next round claims the vehicle it has been watching.
        r.watch(130, 139);
        assert!(r.brain.order(139).is_none());
        assert!(
            matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN),
            "made {made}"
        );
        let won_at = if followed_at_129 { 139 } else { 129 };
        assert_eq!(
            (r.out.record.reason, r.out.record.last_change_tick),
            (
                Reason::Won {
                    slot: OWN,
                    from: None
                },
                won_at
            )
        );
    }
}

#[test]
fn an_order_that_lapses_mid_hand_over_leaves_the_hand_over_to_the_auction() {
    // The station gave the slot to drone 2 at tick 25 and is not heard again: the order lapses after tick 125, with
    // drone 1 still handing over. From its next round the auction's winners settle the hand-over.
    //
    // Drone 2's claim on the slot stands (it gossips it each second): the hand-over goes on, on the same clock.
    let mut r = Run::custodian();
    r.hear(26, order(25, &[(OWN, 2, vehicle(25))], &[1]));
    for k in 27..=29 + 300 {
        if k % 10 == 5 {
            r.hear(k, claim_msg(2, k - 1, OWN, 10.0));
        } else {
            r.watch(k, k);
        }
        if (29..29 + 300).contains(&k) {
            assert_eq!(r.brain.order(k).is_some(), k <= 125, "tick {k}");
            assert!(
                matches!(r.brain.duty(), Duty::Handover { to: 2, until, .. } if until == 29 + 300),
                "tick {k}: {:?}",
                r.brain.duty()
            );
        }
    }
    assert_eq!(r.out.record.reason, Reason::HandoverTimedOut { to: 2 });
    // No claim on the slot (the successor is out of hearing): the first round after the lapse takes the slot back.
    let mut r = Run::custodian();
    r.hear(26, order(25, &[(OWN, 2, vehicle(25))], &[1]));
    r.watch(27, 128);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    r.watch(129, 129);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    assert_eq!(
        (r.out.record.reason, r.out.record.last_change_tick),
        (
            Reason::Won {
                slot: OWN,
                from: None
            },
            129
        )
    );
}

#[test]
fn a_drone_that_fell_back_follows_again_when_an_assignment_reaches_it() {
    let mut r = Run::new();
    r.hear(5, order(4, &[], &[1]));
    r.watch(6, 119);
    // Fallen back: it claimed the vehicle by the auction at the first round after the order lapsed (tick 109).
    assert!(r.brain.order(119).is_none());
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    assert_eq!(r.out.record.last_change_tick, 109);
    // An assignment reaches it again and gives its slot to drone 2: it follows, handing over.
    r.hear(120, order(119, &[(OWN, 2, vehicle(119))], &[1]));
    assert!(r.brain.order(120).is_some());
    r.watch(121, 129);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    // An older assignment arriving late changes nothing.
    r.hear(130, order(118, &[(OWN, 1, vehicle(118))], &[]));
    r.watch(131, 139);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
}

#[test]
fn a_drone_given_a_track_it_does_not_hold_has_it_from_the_assignment_and_takes_the_slot() {
    let mut r = Run::new();
    let there = Vec2::new(2540.0, 2260.0);
    let theirs = slot(id(3, 0));
    r.tick(4, &[], &[]);
    assert!(r.brain.perception().tracks().is_empty());
    // The assignment carries the station's report of the slot's track: the drone given the slot has the track.
    r.tick(5, &[order(4, &[(theirs, 1, there)], &[])], &[]);
    let got = r.brain.perception().track(theirs.track).expect("the track");
    assert!(got.is_confirmed() && got.own_tick.is_none());
    assert!((got.est.pos() - there).norm() < 1e-6, "{:?}", got.est.pos());
    // Until its round it is already on its way there, at full speed.
    let m = r.out.motion.unwrap();
    assert_eq!((m.goal, m.speed), (there, r.w.params.max_speed));
    for k in 6..=9 {
        r.tick(k, &[], &[]);
    }
    // Its round takes the slot, with a point of its own choosing.
    let Duty::Custody { slot: held, point } = r.brain.duty() else {
        panic!("custody expected, found {:?}", r.brain.duty());
    };
    assert_eq!(held, theirs);
    assert_eq!(r.out.motion.unwrap().goal, point.at);
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: theirs,
            from: None
        }
    );
    // It has not seen the vehicle, so it reports nothing of it: only its own measurements are reported.
    for k in 10..=19 {
        r.tick(k, &[], &[]);
        assert!(r.reports().is_empty(), "tick {k}");
    }
}

#[test]
fn only_the_drone_given_a_slot_takes_the_stations_report_of_its_track() {
    let there = Vec2::new(2540.0, 2260.0);
    let given = order(4, &[(slot(id(3, 0)), 2, there)], &[1]);
    // Drone 1 is counted on and given no slot: it follows the order, and learns no track from it.
    let mut r = Run::new();
    r.tick(5, std::slice::from_ref(&given), &[]);
    assert!(r.brain.order(5).is_some());
    assert!(r.brain.perception().tracks().is_empty());
    // An assignment older than the one it follows is not taken, and neither is its report.
    let mut r = Run::new();
    r.tick(5, &[order(4, &[], &[1])], &[]);
    r.tick(6, &[order(3, &[(slot(id(3, 0)), 1, there)], &[])], &[]);
    assert_eq!(r.brain.order(6).unwrap().tick, 4);
    assert!(r.brain.perception().tracks().is_empty());
}

#[test]
fn a_report_that_cannot_be_fused_still_says_where_to_fly() {
    let mut r = Run::new();
    let there = Vec2::new(2540.0, 2260.0);
    let theirs = slot(id(3, 0));
    r.tick(5, &[order_unfusable(4, theirs, 1, there)], &[]);
    for k in 6..=9 {
        r.tick(k, &[], &[]);
    }
    // No track, so no custody: it searches, its goal the cell the station places the track in.
    assert!(r.brain.perception().tracks().is_empty());
    let cell = r.w.mission.grid.cell_at(there);
    assert!(matches!(r.brain.duty(), Duty::Search { cell: c, .. } if c == cell));
    let (claim, search) = r.gossip().unwrap();
    assert_eq!(claim.slot(), None);
    assert_eq!(search, cell.map(|c| r.w.mission.grid.center(c)));
    // It flies to the position itself, at full speed and the search altitude.
    let m = r.out.motion.unwrap();
    assert_eq!(
        (m.goal, m.agl, m.speed),
        (there, r.w.params.search_agl, r.w.params.max_speed)
    );
    assert_eq!(r.out.record.target, Some(there));
    assert_eq!(r.out.record.activity, Activity::Search);
    // A teammate's report gives it the track: its next round takes the slot.
    for k in 10..=19 {
        let inbox = [report(3, k - 1, theirs.track, there, Vec2::ZERO)];
        r.tick(k, &inbox, &[]);
    }
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == theirs));
    // Once the order lapses it is an ordinary searcher again: never in transit.
    let mut r = Run::new();
    r.tick(5, &[order_unfusable(4, theirs, 1, there)], &[]);
    for k in 6..=119 {
        r.tick(k, &[], &[]);
    }
    let m = r.out.motion.unwrap();
    assert_eq!(m.speed, r.w.params.cruise_speed);
    assert_ne!(m.goal, there);
}

#[test]
fn a_vehicle_the_station_names_otherwise_is_taken_under_the_lower_name() {
    // The station keeps a track twice as long as a drone does, so a vehicle lost and found again has a new name in
    // the fleet and its old one at the station. The station's report settles it by the rule every report does.
    //
    // The station's name is the lower: the drone's track takes it, and the slot with it.
    let w = world();
    let mut out = Intents::default();
    let mut step = |brain: &mut CustodyBrain, k: u64, inbox: &[Message]| {
        out.clear();
        let seen = [det(k, vehicle(k))];
        brain.decide(&drone_view(&w, k, 5, HERE, inbox, &seen), &mut out);
    };
    // Drone 5 (its rounds on ticks 5, 15, ...) is counted on and given nothing; it reports the vehicle as (5, 0).
    let mut brain = CustodyBrain::new(&w.mission.grid);
    for k in 1..=20 {
        let inbox = if k % 10 == 4 {
            vec![order(k - 1, &[], &[5])]
        } else {
            Vec::new()
        };
        step(&mut brain, k, &inbox);
    }
    assert!(matches!(brain.duty(), Duty::Search { .. }));
    assert!(brain.perception().track(id(5, 0)).is_some_and(|t| t.public));
    let lower = slot(id(3, 4));
    step(
        &mut brain,
        21,
        &[order(20, &[(lower, 5, vehicle(20))], &[])],
    );
    assert_eq!(brain.perception().tracks().len(), 1);
    assert_eq!(brain.perception().tracks()[0].id, lower.track);
    for k in 22..=25 {
        step(&mut brain, k, &[]);
    }
    assert!(matches!(brain.duty(), Duty::Custody { slot, .. } if slot == lower));

    // The station's name is the higher: the drone's own stands, and its slot is on its own track.
    let mut r = Run::new();
    r.hear(5, order(4, &[], &[1]));
    r.watch(6, 20);
    assert!(
        r.brain
            .perception()
            .track(OWN.track)
            .is_some_and(|t| t.public)
    );
    let higher = slot(id(3, 4));
    r.hear(
        21,
        order(
            20,
            &[(higher, 1, vehicle(20)), (slot(id(8, 8)), 2, HERE)],
            &[],
        ),
    );
    assert_eq!(r.brain.perception().tracks().len(), 1);
    assert_eq!(r.brain.perception().tracks()[0].id, OWN.track);
    let kept = r.brain.order(21).unwrap();
    assert_eq!(kept.mine.map(|m| m.0), Some(OWN));
    // The station's slots stand in its copy as the station made them, each with the station's position for it.
    let made = |slot, pos| Claimed { slot, pos };
    assert_eq!(
        kept.holders,
        vec![
            (made(higher, vehicle(20)), 1),
            (made(slot(id(8, 8)), HERE), 2)
        ]
    );
    r.watch(22, 29);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    // It holds the slot round after round, while the station goes on naming it its own way.
    for k in 30..=59 {
        if k % 10 == 1 {
            r.hear(k, order(k - 1, &[(higher, 1, vehicle(k - 1))], &[]));
        } else {
            r.watch(k, k);
        }
        assert!(
            matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN),
            "tick {k}: {:?}",
            r.brain.duty()
        );
    }
    assert_eq!(r.out.record.last_change_tick, 29, "taken once, and kept");
}

#[test]
fn an_order_follows_the_track_to_a_new_identity_as_the_held_slot_does() {
    // The station names the slot by the identity it knows. The drone's track takes a lower identity from a teammate's
    // report before the station's next assignment: the order it holds is for the renamed slot, and it keeps it.
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    let mut step = |brain: &mut CustodyBrain, k: u64, inbox: &[Message]| {
        out.clear();
        let seen = [det(k, vehicle(k))];
        brain.decide(&drone_view(&w, k, 5, HERE, inbox, &seen), &mut out);
        out.record.clone()
    };
    // Drone 5 claims the vehicle as (5, 0) on its round at tick 5; the station's assignment gives it that slot.
    let (was, now) = (slot(id(5, 0)), slot(id(3, 4)));
    for k in 1..=14 {
        step(&mut brain, k, &[]);
    }
    assert_eq!(brain.slot(), Some(was));
    step(&mut brain, 15, &[order(14, &[(was, 5, vehicle(14))], &[])]);
    assert_eq!(brain.order(15).unwrap().mine.map(|m| m.0), Some(was));
    // Drone 3 reports the same vehicle under the lower public identity (3, 4).
    let theirs = report(3, 15, id(3, 4), vehicle(15), Vec2::new(10.0, 0.0));
    step(&mut brain, 16, &[theirs]);
    assert_eq!(brain.slot(), Some(now));
    let order = brain.order(16).unwrap();
    assert_eq!(order.mine.map(|m| m.0), Some(now));
    // Its own slot follows; the station's entry stands as the station made it.
    assert_eq!(
        order.holders,
        vec![(
            Claimed {
                slot: was,
                pos: vehicle(14)
            },
            5
        )]
    );
    // Its rounds at ticks 25 and 35 keep the slot: the order still gives it.
    let held_since = step(&mut brain, 17, &[]).last_change_tick;
    for k in 18..=35 {
        let record = step(&mut brain, k, &[]);
        assert!(
            matches!(brain.duty(), Duty::Custody { slot, .. } if slot == now),
            "tick {k}: {:?}",
            brain.duty()
        );
        assert_eq!(record.last_change_tick, held_since, "tick {k}");
    }
}

#[test]
fn the_stations_report_confirms_and_names_a_track_the_drone_holds_tentative() {
    // One detection makes a tentative track under a private name. The station's report of the slot's track is fused
    // into it: the track is confirmed under the station's name, and the round takes the slot.
    let mut r = Run::new();
    for k in 1..=6 {
        r.tick(k, &[], &[]);
    }
    r.tick(7, &[], &[det(7, vehicle(7))]);
    let own = &r.brain.perception().tracks()[0];
    assert!(!own.is_confirmed() && !own.public);
    let theirs = slot(id(3, 4));
    r.tick(8, &[order(7, &[(theirs, 1, vehicle(7))], &[])], &[]);
    assert_eq!(r.brain.perception().tracks().len(), 1);
    let own = &r.brain.perception().tracks()[0];
    assert!(own.is_confirmed() && own.id == theirs.track);
    r.tick(9, &[], &[]);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == theirs));
}

#[test]
fn a_drone_takes_no_slot_on_a_track_of_its_own_that_is_not_confirmed() {
    // As in the auction, where a drone bids on confirmed tracks alone. The order names the drone's tentative track and
    // its report cannot be fused, so nothing confirms it: the slot is not taken until the drone's own sensor does.
    let mut r = Run::new();
    for k in 1..=7 {
        r.tick(k, &[], &[]);
    }
    r.tick(
        8,
        &[order_unfusable(7, OWN, 1, vehicle(7))],
        &[det(8, vehicle(8))],
    );
    r.tick(9, &[], &[]);
    let own = r.brain.perception().track(OWN.track).expect("its track");
    assert!(!own.is_confirmed());
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    // It flies to where the station has the track, and takes the slot at its next round, the track confirmed.
    assert_eq!(r.out.motion.unwrap().goal, vehicle(7));
    r.watch(10, 19);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
}

#[test]
fn a_second_slot_the_station_gives_is_held_though_the_drones_own_count_is_one() {
    // The station's intent can be ahead of a drone's copy: it gives slot 1 of a track the drone still counts one slot
    // for. The drone holds what it was given, round after round.
    let mut r = Run::new();
    let second = SlotId {
        track: OWN.track,
        index: 1,
    };
    r.watch(1, 4);
    for k in 5..=49 {
        if k % 10 == 5 {
            r.hear(k, order(k - 1, &[(second, 1, vehicle(k - 1))], &[]));
        } else {
            r.watch(k, k);
        }
        if k >= 9 {
            assert!(
                matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == second),
                "tick {k}: {:?}",
                r.brain.duty()
            );
        }
    }
    assert_eq!(r.out.record.last_change_tick, 9, "taken once, and kept");
    // The order lapses (the last was made at tick 44): by its own count the slot does not exist, and it retires it.
    r.watch(50, 149);
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: OWN,
            from: None
        }
    );
}

// The controller alone (`custody.fallback: none`): a drone with no live order goes on with the slot it was last given
// and its own search, and coordinates with no teammate.

/// Drone 1 alone, holding the vehicle's slot by the station's order of tick 4, which lapses after tick 104.
fn alone_with_a_slot() -> Run {
    let mut r = Run::central(Fallback::None);
    r.hear(5, order(4, &[(OWN, 1, vehicle(4))], &[]));
    r.watch(6, 104);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    assert!(r.brain.order(104).is_some() && r.brain.order(105).is_none());
    r
}

#[test]
fn alone_a_drone_keeps_the_slot_it_was_last_given_whatever_a_teammate_claims() {
    let mut r = alone_with_a_slot();
    // No order is live from tick 105. Drone 2 claims the slot each second at a bid no bid of drone 1's beats.
    for k in 105..=260 {
        if k % 10 == 5 {
            r.hear(k, claim_msg(2, k - 1, OWN, 10.0));
        } else {
            r.watch(k, k);
        }
        assert!(r.brain.order(k).is_none());
        assert!(
            matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN),
            "tick {k}: {:?}",
            r.brain.duty()
        );
    }
    assert_eq!(r.out.record.last_change_tick, 9, "taken once, and kept");
    // It flies it as before, and its gossip still says what it holds.
    r.watch(261, 269);
    let Duty::Custody { point, .. } = r.brain.duty() else {
        unreachable!()
    };
    assert_eq!(r.out.motion.unwrap().goal, point.at);
    assert_eq!(r.gossip().unwrap().0.slot(), Some(OWN));
    // The claim is the holder's bid, continuity bonus and all, as when the order was live.
    let Alternative::Hold {
        continuity, score, ..
    } = chosen(&r)
    else {
        panic!("a slot is the chosen option");
    };
    assert_eq!(
        (continuity, r.gossip().unwrap().0.bid),
        (r.w.custody.continuity, score)
    );
    assert!(continuity > 0.0);
    // With the auction as its fallback the same claim takes the slot at the first round after the lapse.
    let mut r = Run::central(Fallback::Auction);
    r.hear(5, order(4, &[(OWN, 1, vehicle(4))], &[]));
    r.watch(6, 104);
    for k in 105..=109 {
        if k == 105 {
            r.hear(k, claim_msg(2, k - 1, OWN, 10.0));
        } else {
            r.watch(k, k);
        }
    }
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
}

#[test]
fn alone_a_drone_given_no_slot_takes_none_and_one_never_named_runs_the_auction() {
    // Counted on and given nothing, then silence: where the auction would claim the vehicle at tick 109, it searches on.
    let mut r = Run::central(Fallback::None);
    r.hear(5, order(4, &[], &[1]));
    for k in 6..=300 {
        r.watch(k, k);
        assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
    }
    assert_eq!(r.gossip().map(|g| g.0.slot()), None, "tick 300 is no round");
    r.watch(301, 309);
    assert_eq!(r.gossip().unwrap().0.slot(), None);
    // It still reports the vehicle nobody claims: the station hears of it if it hears the drone.
    r.watch(310, 314);
    assert_eq!(r.reports(), vec![OWN.track]);
    // With the auction as fallback it claims the vehicle at tick 109.
    let mut r = Run::central(Fallback::Auction);
    r.hear(5, order(4, &[], &[1]));
    r.watch(6, 109);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    // Never named by any assignment, a drone has no order to be alone with: it runs the auction, as a drone of every
    // arm does until its first order (the note's third addendum), and claims the vehicle at its first round.
    let mut r = Run::central(Fallback::None);
    for k in 1..=300 {
        r.watch(k, k);
        assert_eq!(
            matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN),
            k >= 9,
            "tick {k}: {:?}",
            r.brain.duty()
        );
    }
    assert!(r.brain.last_order().is_none());
}

#[test]
fn the_fallback_option_is_not_read_under_the_auction() {
    // No station assigns in that arm, so there is no order to be without: the drone bids as it always has.
    let mut w = world();
    w.custody.fallback = Fallback::None;
    let mut r = Run::in_world(w);
    r.watch(1, 19);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: OWN,
            from: None
        }
    );
}

#[test]
fn alone_a_drone_searches_once_its_slots_track_is_dropped_and_does_not_take_the_slot_again() {
    let mut r = alone_with_a_slot();
    r.watch(105, 110);
    // The vehicle is lost to it: the track is dropped 15 s after its last measurement, and the slot with it.
    let mut lost = None;
    for k in 111..=300 {
        r.tick(k, &[], &[]);
        if lost.is_none() && matches!(r.brain.duty(), Duty::Search { .. }) {
            lost = Some(k);
        }
    }
    assert_eq!(lost, Some(110 + 151));
    assert_eq!(r.out.record.reason, Reason::TrackLost);
    assert_eq!(r.brain.last_order().unwrap().mine, None, "forgotten");
    // It finds the vehicle again, and the new track is its own first, so it carries the very name the slot had: no
    // bid, and no slot. The slot went when the track did, until an assignment names the drone again.
    for k in 301..=400 {
        r.watch(k, k);
        assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
    }
    assert!(
        r.brain
            .perception()
            .track(OWN.track)
            .is_some_and(|t| t.is_confirmed())
    );
    assert_eq!(r.gossip().map(|g| g.0.slot()), None, "tick 400 is no round");
}

#[test]
fn alone_a_hand_over_begun_under_an_order_runs_its_course_and_the_slot_is_not_taken_back() {
    // The station gave the slot to drone 2 at tick 125, its last order heard. Drone 2 never reports and claims nothing.
    let start = || {
        let mut r = alone_with_a_slot();
        r.watch(105, 125);
        r.hear(126, order(125, &[(OWN, 2, vehicle(125))], &[1]));
        r.watch(127, 129);
        assert!(
            matches!(r.brain.duty(), Duty::Handover { to: 2, until, .. } if until == 129 + 300)
        );
        r
    };
    let mut r = start();
    for k in 130..129 + 300 {
        r.watch(k, k);
        assert!(
            matches!(r.brain.duty(), Duty::Handover { to: 2, until, .. } if until == 129 + 300),
            "tick {k}: {:?}",
            r.brain.duty()
        );
    }
    // It watched for the 30 s, reporting; then it lets go, and takes nothing.
    assert_eq!(r.brain.order(428), None);
    for k in 429..=520 {
        r.watch(k, k);
        assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
    }
    assert_eq!(
        (r.out.record.reason, r.out.record.last_change_tick),
        (Reason::HandoverTimedOut { to: 2 }, 429)
    );
    // The successor's report ends it as under a live order.
    let mut r = start();
    r.watch(130, 249);
    r.hear(
        250,
        report(2, 249, OWN.track, vehicle(249), Vec2::new(10.0, 0.0)),
    );
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::HandedOver { to: 2 });
}

#[test]
fn alone_a_slot_given_and_not_yet_taken_is_taken_once_the_drone_is_free_if_it_holds_the_track() {
    // The last order heard moves drone 1 from the vehicle's slot to another, `theirs`, 300 m off. It is still handing
    // the first over when the order lapses.
    let there = Vec2::new(1500.0, 1800.0);
    let theirs = slot(id(3, 0));
    let start = || {
        let mut r = alone_with_a_slot();
        r.watch(105, 125);
        let last = order(125, &[(OWN, 2, vehicle(125)), (theirs, 1, there)], &[]);
        r.hear(126, last);
        r.watch(127, 129);
        assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
        r
    };
    // A teammate goes on reporting the second track, so the drone holds it. Drone 2 reports at tick 300: the hand-over
    // ends, and the next round takes the slot the last order gave.
    let mut r = start();
    for k in 130..=309 {
        let mut inbox = vec![report(3, k - 1, theirs.track, there, Vec2::ZERO)];
        if k == 300 {
            inbox.push(report(
                2,
                k - 1,
                OWN.track,
                vehicle(k - 1),
                Vec2::new(10.0, 0.0),
            ));
        }
        r.tick(k, &inbox, &[det(k, vehicle(k))]);
        if k < 300 {
            assert!(
                matches!(r.brain.duty(), Duty::Handover { to: 2, .. }),
                "tick {k}"
            );
        }
    }
    assert!(r.brain.order(309).is_none());
    assert!(
        matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == theirs),
        "{:?}",
        r.brain.duty()
    );
    assert_eq!(r.out.record.last_change_tick, 309);
    // Nobody reports the second track: the drone's copy, from the station's report, is dropped 15 s after its last
    // measurement, and the slot is forgotten. Free, it searches.
    let mut r = start();
    for k in 130..=309 {
        if k == 300 {
            r.hear(
                k,
                report(2, k - 1, OWN.track, vehicle(k - 1), Vec2::new(10.0, 0.0)),
            );
        } else {
            r.watch(k, k);
        }
    }
    assert!(r.brain.perception().track(theirs.track).is_none());
    assert_eq!(r.brain.last_order().unwrap().mine, None);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
}

#[test]
fn alone_a_second_slot_the_station_gave_is_kept_after_the_order_lapses() {
    // The drone's own count gives the track one slot; the station gave it the second. Alone, it keeps what it was given.
    let second = SlotId {
        track: OWN.track,
        index: 1,
    };
    let mut r = Run::central(Fallback::None);
    r.hear(5, order(4, &[(second, 1, vehicle(4))], &[]));
    for k in 6..=300 {
        r.watch(k, k);
        if k >= 9 {
            assert!(
                matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == second),
                "tick {k}: {:?}",
                r.brain.duty()
            );
        }
    }
    assert_eq!(r.out.record.last_change_tick, 9);
}

#[test]
fn alone_a_drone_follows_again_when_an_assignment_names_it() {
    let mut r = alone_with_a_slot();
    r.watch(105, 299);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    // The station is heard again and gives the slot to drone 2: the hand-over, as in the central arm.
    r.hear(300, order(299, &[(OWN, 2, vehicle(299))], &[1]));
    assert!(r.brain.order(300).is_some());
    r.watch(301, 309);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    // And a drone that searched alone takes the slot a new assignment gives it.
    let mut r = Run::central(Fallback::None);
    r.hear(5, order(4, &[], &[1]));
    r.watch(6, 299);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    r.hear(300, order(299, &[(OWN, 1, vehicle(299))], &[]));
    r.watch(301, 309);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
}

#[test]
fn until_the_first_order_and_while_one_is_live_the_three_arms_decide_tick_for_tick_as_one() {
    // The arms with a controller differ only where an order has been heard and has lapsed. Before the first order each
    // runs the auction (the note's third addendum): here the first order is heard at tick 15, after the drone's first
    // round, where it takes the vehicle's slot by the auction. From then a script keeps an order live throughout (the
    // slot given to the drone, to another, to nobody, and back). The three brains are equal on every tick from the
    // first, with equal intents.
    let script = |k: u64| -> Option<Message> {
        (k % 10 == 5 && k >= 15).then(|| match (k / 10) % 6 {
            0 | 1 => order(k - 1, &[(OWN, 1, vehicle(k - 1))], &[]),
            2 | 3 => order(k - 1, &[(OWN, 2, vehicle(k - 1))], &[1]),
            4 => order(k - 1, &[], &[1]),
            _ => order(k - 1, &[(OWN, 1, vehicle(k - 1))], &[2]),
        })
    };
    let (mut a, mut b, mut c) = (
        Run::central(Fallback::Auction),
        Run::central(Fallback::None),
        Run::central(Fallback::Solo),
    );
    let mut duties = [false; 3];
    for k in 1..=600 {
        let inbox: Vec<Message> = script(k).into_iter().collect();
        for r in [&mut a, &mut b, &mut c] {
            r.tick(k, &inbox, &[det(k, vehicle(k))]);
        }
        let live = [&a, &b, &c].map(|r| r.brain.order(k).is_some());
        assert_eq!(live, [k >= 15; 3], "tick {k}");
        assert!(a.brain == b.brain && a.brain == c.brain, "tick {k}");
        assert_eq!(format!("{:?}", a.out), format!("{:?}", b.out), "tick {k}");
        assert_eq!(format!("{:?}", a.out), format!("{:?}", c.out), "tick {k}");
        // Not vacuous before the first order: a round has passed, and the auction gave the drone the slot.
        if k == 14 {
            assert!(a.brain.last_order().is_none());
            assert!(matches!(a.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
            assert_eq!(a.out.record.last_change_tick, 9);
        }
        duties[match a.brain.duty() {
            Duty::Search { .. } => 0,
            Duty::Custody { .. } => 1,
            Duty::Handover { .. } => 2,
        }] = true;
    }
    assert_eq!(duties, [true; 3], "searched, held and handed over");
}

// Each for itself (`custody.fallback: solo`): a drone whose order has lapsed takes a slot on a vehicle its own sensor
// is watching, the one it scores highest, and keeps it while it holds the track. It reads no teammate's claim and
// sends none.

/// The claims in this tick's allocation gossip, if it is a round's tick.
fn gossiped(r: &Run) -> Option<Vec<Claim>> {
    r.out.outbox.iter().find_map(|o| match &o.payload {
        Payload::Allocation { claims, .. } => Some(claims.clone()),
        _ => None,
    })
}

/// Drone 1, each for itself: named by the station's order of tick 4 and given nothing, heard at tick 5 with nothing
/// seen. The order lapses after tick 104, and the drone's first round for itself is tick 109.
fn for_itself() -> Run {
    for_itself_in(|_| ())
}

fn for_itself_in(change: impl FnOnce(&mut World)) -> Run {
    let mut w = world();
    (w.custody.allocation, w.custody.fallback) = (Allocation::Central, Fallback::Solo);
    change(&mut w);
    let mut r = Run::in_world(w);
    r.tick(5, &[order(4, &[], &[1])], &[]);
    assert!(r.brain.order(104).is_some() && r.brain.order(105).is_none());
    r
}

#[test]
fn each_for_itself_a_drone_takes_the_vehicle_it_watches_whoever_claims_it() {
    // Drone 2 claims the vehicle's slot each second at a bid no bid of drone 1's beats: in the auction drone 1 could
    // not take it. While its order lives the drone, given nothing, searches. Its order lapsed, it reads no claim, and
    // takes the slot at its first round.
    let script = |r: &mut Run| {
        for k in 6..=300 {
            if k % 10 == 5 {
                r.hear(k, claim_msg(2, k - 1, OWN, 10.0));
            } else {
                r.watch(k, k);
            }
            if k < 109 {
                assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
            }
        }
    };
    let mut r = for_itself();
    script(&mut r);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    // Taken once, as a newcomer, and never handed over though it is outbid every second.
    assert_eq!(
        (r.out.record.reason, r.out.record.last_change_tick),
        (
            Reason::Won {
                slot: OWN,
                from: None
            },
            109
        )
    );
    // The auction, as the central arm's fallback, with the same claim heard: no slot.
    let mut r = Run::central(Fallback::Auction);
    r.tick(5, &[order(4, &[], &[1])], &[]);
    script(&mut r);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
}

#[test]
fn each_for_itself_a_drone_takes_only_a_vehicle_its_own_sensor_is_watching() {
    // Two vehicles: the one the drone sees, 200 m east and driving off, and one a teammate reports, standing 150 m
    // north. Its own bid scores the reported one higher, and in the auction it would bid for that. For itself it acts
    // on what it senses (the note's third addendum): it takes the one it is watching.
    let near = Vec2::new(1500.0, 1650.0);
    let mut r = for_itself();
    for k in 6..=109 {
        let inbox = [report(3, k - 1, OTHER.track, near, Vec2::ZERO)];
        r.tick(k, &inbox, &[det(k, vehicle(k))]);
    }
    let (own, other) = (
        r.brain.perception().track(OWN.track).unwrap().est,
        r.brain.perception().track(OTHER.track).unwrap().est,
    );
    let (s_own, s_other) = (
        score_moving(&r.w, HERE, OWN, own.pos(), own.vel(), false),
        score_moving(&r.w, HERE, OTHER, other.pos(), other.vel(), false),
    );
    assert!(s_own > 0.0 && s_other > s_own, "{s_own} {s_other}");
    let Duty::Custody { slot, .. } = r.brain.duty() else {
        panic!("custody expected, found {:?}", r.brain.duty());
    };
    assert_eq!(slot, OWN);
    // Its record carries the shared score for the slot it took.
    assert_eq!(chosen(&r).score(), s_own);
    // With only the reported vehicle, confirmed and in reach, it takes nothing and searches on.
    let mut r = for_itself();
    for k in 6..=300 {
        r.tick(k, &[report(3, k - 1, OTHER.track, near, Vec2::ZERO)], &[]);
        assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
    }
    assert!(
        r.brain
            .perception()
            .track(OTHER.track)
            .is_some_and(|t| t.is_confirmed())
    );
    // The auction, as the central arm's fallback, bids for it.
    let mut r = Run::central(Fallback::Auction);
    r.tick(5, &[order(4, &[], &[1])], &[]);
    for k in 6..=119 {
        r.tick(k, &[report(3, k - 1, OTHER.track, near, Vec2::ZERO)], &[]);
    }
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OTHER));
}

#[test]
fn each_for_itself_of_two_vehicles_it_watches_a_drone_takes_the_one_it_scores_higher() {
    // The drone watches two vehicles: the one 200 m east, driving off (309 m away at its first round for itself), and
    // one standing `d` metres north. It takes the one its own bid scores higher by the shared score, whichever is the
    // nearer: the standing one at 150 m (nearer, higher) and at 350 m (farther, still higher), the moving one where the
    // other stands at 500 m (farther, lower).
    for (d, standing_is_higher) in [(150.0, true), (350.0, true), (500.0, false)] {
        let there = Vec2::new(1500.0, 1500.0 + d);
        let mut r = for_itself();
        for k in 6..=109 {
            r.tick(k, &[], &[det(k, vehicle(k)), det(k, there)]);
        }
        let standing = slot(id(1, 1));
        let score_of = |s: SlotId| {
            let t = r.brain.perception().track(s.track).expect("its own track");
            assert!(t.is_confirmed() && t.own_tick == Some(109), "watched");
            score_moving(&r.w, HERE, s, t.est.pos(), t.est.vel(), false)
        };
        let (s_moving, s_standing) = (score_of(OWN), score_of(standing));
        assert_eq!(
            s_standing > s_moving,
            standing_is_higher,
            "{d} m: {s_standing} {s_moving}"
        );
        assert!(s_moving > 0.0 && s_standing > 0.0);
        let (higher, score) = if standing_is_higher {
            (standing, s_standing)
        } else {
            (OWN, s_moving)
        };
        assert!(
            matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == higher),
            "{d} m: {:?}",
            r.brain.duty()
        );
        assert_eq!(chosen(&r).score(), score, "{d} m");
        assert_eq!(r.out.record.last_change_tick, 109);
    }
}

#[test]
fn each_for_itself_a_vehicle_watched_from_beyond_bidding_reach_is_not_taken() {
    // The reach is the auction's (`custody.bid_radius_m`). The vehicle is 200 m off and driving away: with a reach of
    // 150 m the drone watches it, holds its track confirmed, and takes nothing.
    let mut r = for_itself_in(|w| w.custody.bid_radius_m = 150.0);
    for k in 6..=300 {
        r.watch(k, k);
        assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
    }
    assert!(
        r.brain
            .perception()
            .track(OWN.track)
            .is_some_and(|t| t.is_confirmed() && t.own_tick == Some(300))
    );
    // Within reach it is taken at the first round for itself (the test above, at the scenario's 3 km).
    let mut r = for_itself_in(|w| w.custody.bid_radius_m = 1500.0);
    r.watch(6, 109);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
}

#[test]
fn each_for_itself_a_drone_gossips_its_search_goal_and_no_claim() {
    // Its order lapsed, searching, with nothing seen: the goal, and an empty list of claims, though it has heard a
    // teammate's.
    let mut r = for_itself();
    for k in 6..=109 {
        r.tick(k, &[claim_msg(2, k - 1, OTHER, 1.0)], &[]);
    }
    assert!(r.out.outbox.iter().any(|o| matches!(
        &o.payload,
        Payload::Allocation { claims, search: Some(_) } if claims.is_empty()
    )));
    // Holding a slot: still no claim, its own or the one it heard.
    r.watch(110, 129);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    assert_eq!(gossiped(&r), Some(vec![]));
    assert!(
        r.out.record.claims.iter().all(|c| c.holder != 1),
        "it claims nothing"
    );
    // Under a live order it gossips as the central arm does: its own claim, and the claims it knows.
    r.hear(130, order(129, &[(OWN, 1, vehicle(129))], &[]));
    r.watch(131, 138);
    r.hear(139, claim_msg(2, 138, OTHER, 1.0));
    let claims = gossiped(&r).unwrap();
    assert!(
        claims
            .iter()
            .any(|c| c.holder == 1 && c.slot() == Some(OWN)),
        "{claims:?}"
    );
    assert!(
        claims
            .iter()
            .any(|c| c.holder == 2 && c.slot() == Some(OTHER)),
        "{claims:?}"
    );
    // The order lapses after tick 229: no claim again.
    r.watch(140, 239);
    assert!(r.brain.order(239).is_none());
    assert_eq!(gossiped(&r), Some(vec![]));
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
}

#[test]
fn each_for_itself_a_slot_is_kept_while_the_track_is_held_and_another_taken_when_it_is_not() {
    let mut r = for_itself();
    r.watch(6, 199);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    assert_eq!(r.out.record.last_change_tick, 109);
    // Kept, it is scored as its holder's, continuity bonus and all.
    let Alternative::Hold { continuity, .. } = chosen(&r) else {
        panic!("a slot is the chosen option");
    };
    assert_eq!(continuity, r.w.custody.continuity);
    // The vehicle is lost: the track is dropped 15 s after its last measurement, and the drone searches.
    for k in 200..=360 {
        r.tick(k, &[], &[]);
    }
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::TrackLost);
    // Seen again, it is taken again: the drone's own initiative, where the drone alone would search on.
    r.watch(361, 379);
    assert!(
        matches!(r.brain.duty(), Duty::Custody { .. }),
        "{:?}",
        r.brain.duty()
    );
    // A slot the station gave is kept likewise after its order lapses, a second slot of the track included, though
    // the drone's own count gives the track one.
    let second = SlotId {
        track: OWN.track,
        index: 1,
    };
    let mut r = Run::central(Fallback::Solo);
    r.hear(5, order(4, &[(second, 1, vehicle(4))], &[]));
    for k in 6..=300 {
        r.watch(k, k);
        if k >= 9 {
            assert!(
                matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == second),
                "tick {k}: {:?}",
                r.brain.duty()
            );
        }
    }
}

#[test]
fn each_for_itself_a_hand_over_begun_under_an_order_runs_its_course_and_none_is_begun() {
    // Under a live order the station gave the drone's slot to drone 2: it hands over. The order lapses; the hand-over
    // goes on to its end, as for the drone alone.
    let mut r = Run::central(Fallback::Solo);
    r.hear(5, order(4, &[(OWN, 1, vehicle(4))], &[]));
    r.watch(6, 25);
    r.hear(26, order(25, &[(OWN, 2, vehicle(25))], &[1]));
    r.watch(27, 29);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, until, .. } if until == 29 + 300));
    for k in 30..29 + 300 {
        r.watch(k, k);
        assert!(
            matches!(r.brain.duty(), Duty::Handover { to: 2, .. }),
            "tick {k}"
        );
    }
    // At its 30 s the drone is free, and its round, on that tick, takes what it scores highest: the vehicle it sees.
    r.watch(329, 329);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    assert_eq!(
        (r.out.record.reason, r.out.record.last_change_tick),
        (
            Reason::Won {
                slot: OWN,
                from: None
            },
            329
        )
    );
    // Holding it, with no live order, it begins no hand-over whatever claim it hears.
    for k in 340..=500 {
        if k % 10 == 5 {
            r.hear(k, claim_msg(2, k - 1, OWN, 10.0));
        } else {
            r.watch(k, k);
        }
        assert!(
            matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN),
            "tick {k}"
        );
    }
}

#[test]
fn each_for_itself_a_drone_follows_again_when_an_assignment_names_it() {
    // Until its first order it runs the auction, and holds the vehicle's slot by it.
    let mut r = Run::central(Fallback::Solo);
    r.watch(1, 99);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    assert_eq!(r.out.record.last_change_tick, 9);
    // The station names it and gives its slot to nobody: let go, and nothing taken while the order lives.
    r.hear(100, order(99, &[], &[1]));
    for k in 101..=199 {
        r.watch(k, k);
        if k >= 109 {
            assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
        }
    }
    // The order lapses after tick 199: for itself again, at its next round.
    r.watch(200, 209);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == OWN));
    assert_eq!(r.out.record.last_change_tick, 209);
}

// The station.

/// A heartbeat from 250 m above the ground.
fn beat(from: NodeId, sent_tick: u64, pos: Vec2) -> Heartbeat3 {
    Heartbeat3 {
        from,
        sent_tick,
        hb: Heartbeat {
            pos: pos.with_up(GROUND_M + 250.0),
            vel: Vec3::ZERO,
            activity: Activity::Search,
            held: None,
            heard_station: None,
            intent_version: 0,
            climbed: false,
            value: 0.0,
            guarded: false,
        },
    }
}

/// A heartbeat being built.
struct Heartbeat3 {
    from: NodeId,
    sent_tick: u64,
    hb: Heartbeat,
}

impl Heartbeat3 {
    /// Reporting that it holds `slot`, or hands it over, on a track it holds at `pos`.
    fn holding(mut self, slot: SlotId, pos: Vec2, handover: bool) -> Self {
        self.hb.activity = if handover {
            Activity::Handover
        } else {
            Activity::Custody
        };
        self.hb.held = Some(Held {
            slot,
            pos,
            handover,
        });
        self
    }

    fn heard_station(mut self, tick: u64) -> Self {
        self.hb.heard_station = Some(tick);
        self
    }

    fn doing(mut self, activity: Activity) -> Self {
        self.hb.activity = activity;
        self
    }

    fn msg(self) -> Message {
        Message {
            from: self.from,
            seq: 0,
            to: Dest::Broadcast,
            sent_tick: self.sent_tick,
            payload: Payload::Heartbeat(self.hb),
        }
    }
}

/// A flat world whose scenario selects the central arm.
fn central() -> World {
    let mut w = world();
    w.custody.allocation = Allocation::Central;
    w
}

/// The station's assignments on tick `tick`, after `inbox` reaches it on that tick and nothing before.
fn assignments(w: &World, s: &mut StationBrain, tick: u64, inbox: &[Message]) -> Vec<Assignment> {
    let mut out = StationIntents::default();
    s.decide(&station_view(w, tick, inbox), &mut out);
    out.outbox
        .into_iter()
        .filter_map(|o| match o.payload {
            Payload::Assignment(a) => {
                assert_eq!(o.to, Dest::Broadcast);
                Some(a)
            }
            _ => None,
        })
        .collect()
}

/// The one assignment of a station that hears `inbox` on tick 9 and holds its round on tick 10.
fn round(w: &World, inbox: &[Message]) -> (Assignment, StationBrain) {
    let mut s = StationBrain::default();
    assert_eq!(
        assignments(w, &mut s, 9, inbox),
        vec![],
        "no round on tick 9"
    );
    let mut sent = assignments(w, &mut s, 10, &[]);
    assert_eq!(sent.len(), 1, "one assignment a round");
    (sent.remove(0), s)
}

/// The score of a drone at `here`, 250 m up, on `slot` of a still track at `pos`, as the shared function gives it.
fn score(w: &World, here: Vec2, slot: SlotId, pos: Vec2, holder: bool) -> f64 {
    score_moving(w, here, slot, pos, Vec2::ZERO, holder)
}

/// The same for a track at `pos` moving at `vel`.
fn score_moving(w: &World, here: Vec2, slot: SlotId, pos: Vec2, vel: Vec2, holder: bool) -> f64 {
    let intent = MissionIntent::default();
    let scoring = Scoring {
        planner: Planner::new(&w.params, &w.sensor, &w.custody, &w.terrain),
        roads: &w.roads,
        areas: &w.mission.areas,
        intent: &intent,
    };
    scoring
        .bid(
            here.with_up(GROUND_M + 250.0),
            slot.track,
            pos,
            vel,
            slot,
            0.0,
            holder,
        )
        .map_or(0.0, |(_, alt)| alt.score())
}

const A: Vec2 = Vec2::new(1000.0, 1500.0);
const B: Vec2 = Vec2::new(2000.0, 1500.0);

#[test]
fn the_station_sends_an_assignment_each_round_only_in_the_central_arm() {
    let inbox = [
        beat(1, 8, Vec2::new(900.0, 1500.0)).msg(),
        report(1, 8, id(1, 0), A, Vec2::ZERO),
    ];
    // By default the drones allocate among themselves, and the station sends none.
    let w = world();
    let mut s = StationBrain::default();
    for tick in 1..=30 {
        let inbox = if tick == 9 { &inbox[..] } else { &[] };
        assert_eq!(assignments(&w, &mut s, tick, inbox), vec![], "tick {tick}");
    }
    // Selected: one a second, on the station's phase.
    let w = central();
    let mut s = StationBrain::default();
    for tick in 1..=30 {
        let inbox = if tick == 9 { &inbox[..] } else { &[] };
        let sent = assignments(&w, &mut s, tick, inbox);
        assert_eq!(sent.len(), usize::from(tick % 10 == 0), "tick {tick}");
        if tick == 10 {
            // The slot's report is the picture's track at the round: its estimate and when it was last measured.
            let t = &s.picture()[0];
            assert_eq!(
                sent[0],
                Assignment {
                    slots: vec![Assigned {
                        slot: slot(id(1, 0)),
                        holder: 1,
                        report: TrackReport {
                            id: id(1, 0),
                            state: t.est.x,
                            cov: t.est.p,
                            meas_tick: 8,
                            source: GROUND_STATION,
                        },
                    }],
                    idle: vec![],
                }
            );
        }
    }
}

#[test]
fn the_station_gives_a_slot_to_the_drone_that_scores_best_on_it_from_its_last_heartbeat() {
    let w = central();
    let s0 = slot(id(4, 0));
    let (near, far) = (Vec2::new(1100.0, 1500.0), Vec2::new(1900.0, 1500.0));
    assert!(score(&w, near, s0, A, false) > score(&w, far, s0, A, false));
    assert!(score(&w, far, s0, A, false) > 0.0);
    // The higher id is nearer: the score decides, not the id.
    let (a, _) = round(
        &w,
        &[
            beat(1, 8, far).msg(),
            beat(2, 8, near).msg(),
            report(4, 8, id(4, 0), A, Vec2::ZERO),
        ],
    );
    assert_eq!(
        (a.slots.len(), a.slots[0].slot, a.slots[0].holder),
        (1, s0, 2)
    );
    assert_eq!(a.idle, vec![1]);
    // A drone's newest heartbeat is where the station has it: the same two drones, their places exchanged since.
    let (a, _) = round(
        &w,
        &[
            beat(1, 7, far).msg(),
            beat(2, 7, near).msg(),
            beat(1, 8, near).msg(),
            beat(2, 8, far).msg(),
            report(4, 8, id(4, 0), A, Vec2::ZERO),
        ],
    );
    assert_eq!((a.slots[0].holder, &a.idle), (1, &vec![2]));
}

#[test]
fn the_station_scores_a_moving_track_along_its_forecast_as_a_drone_does() {
    // A vehicle driving east at 20 m/s, a drone 300 m west of it and one 500 m east. Where the vehicle is, the western
    // drone is the nearer; over the 20 s a bid looks ahead the vehicle comes to the eastern one. The station gives the
    // slot by the forecast, as each drone's own bid would have it.
    let w = central();
    let s0 = slot(id(4, 0));
    let (west, east) = (Vec2::new(700.0, 1500.0), Vec2::new(1500.0, 1500.0));
    let east_at_20 = Vec2::new(20.0, 0.0);
    let (a, s) = round(
        &w,
        &[
            beat(1, 8, west).msg(),
            beat(2, 8, east).msg(),
            report(4, 8, id(4, 0), A, east_at_20),
        ],
    );
    // The premise, by the shared score from the station's own estimate of the track: the eastern drone scores higher
    // on the moving track, the western on the same track standing still.
    let t = &s.picture()[0];
    let (pos, vel) = (t.est.pos(), t.est.vel());
    assert!((vel - east_at_20).norm() < 1.0, "{vel:?}");
    assert!(
        score_moving(&w, east, s0, pos, vel, false) > score_moving(&w, west, s0, pos, vel, false)
    );
    assert!(score(&w, west, s0, pos, false) > score(&w, east, s0, pos, false));
    assert_eq!((a.slots[0].slot, a.slots[0].holder), (s0, 2));
    assert_eq!(a.idle, vec![1]);
}

#[test]
fn the_station_counts_on_no_more_drones_and_gives_no_more_slots_than_its_round_is_bounded_to() {
    use skein_autonomy::central::{MAX_DRONES, MAX_SLOTS, assign, assign_within};
    assert_eq!((MAX_DRONES, MAX_SLOTS), (512, 512));
    // Three drones and two vehicles, each vehicle with a drone beside it.
    let w = central();
    let inbox = [
        beat(1, 8, Vec2::new(2600.0, 2600.0)).msg(),
        beat(2, 8, Vec2::new(1050.0, 1500.0)).msg(),
        beat(3, 8, Vec2::new(2050.0, 1500.0)).msg(),
        report(7, 8, id(7, 0), A, Vec2::ZERO),
        report(7, 8, id(7, 1), B, Vec2::ZERO),
    ];
    let (whole, s) = round(&w, &inbox);
    let given = |a: &Assignment| -> Vec<(u32, NodeId)> {
        a.slots
            .iter()
            .map(|x| (x.slot.track.seq, x.holder))
            .collect()
    };
    assert_eq!(
        (given(&whole), whole.idle.clone()),
        (vec![(0, 2), (1, 3)], vec![1])
    );
    let view = station_view(&w, 10, &[]);
    let bounded =
        |drones, slots| assign_within(&view, s.fleet(), s.picture(), s.intent(), drones, slots);
    // The whole bound is the round as it is.
    assert_eq!(assign(&view, s.fleet(), s.picture(), s.intent()), whole);
    assert_eq!(bounded(MAX_DRONES, MAX_SLOTS), whole);
    // Two drones: the two lowest ids are counted on, and the third is in neither list, as a drone not heard is. The
    // second vehicle's slot goes to drone 1, the only one left for it, or to nobody if it is out of its reach.
    let two = bounded(2, MAX_SLOTS);
    assert!(!two.covers(3) && two.covers(1) && two.covers(2), "{two:?}");
    assert_eq!(given(&two)[0], (0, 2));
    // One slot: the first in slot order is given, and the drone beside the second vehicle is idle.
    let one = bounded(MAX_DRONES, 1);
    assert_eq!((given(&one), one.idle.clone()), (vec![(0, 2)], vec![1, 3]));
    // Neither: nothing given, the first drone idle.
    let none = bounded(1, 0);
    assert_eq!((given(&none), none.idle.clone()), (vec![], vec![1]));
}

#[test]
fn the_station_takes_the_best_total_where_each_drones_best_slot_is_not_it() {
    // Drone 1 stands between two vehicles, nearer A; drone 2 reaches A alone. Each drone's own best is A, and an
    // allocation that gave drone 1 its best would leave B unwatched.
    let mut w = central();
    w.custody.bid_radius_m = 1000.0;
    let (d1, d2) = (Vec2::new(1450.0, 1500.0), Vec2::new(600.0, 1500.0));
    let (sa, sb) = (slot(id(7, 0)), slot(id(7, 1)));
    let (one_a, one_b, two_a) = (
        score(&w, d1, sa, A, false),
        score(&w, d1, sb, B, false),
        score(&w, d2, sa, A, false),
    );
    assert!(one_a > one_b && one_b > 0.0, "{one_a} {one_b}");
    assert!(one_b + two_a > one_a, "{one_b} + {two_a} > {one_a}");
    assert!((B - d2).norm() > w.custody.bid_radius_m);
    let (a, _) = round(
        &w,
        &[
            beat(1, 8, d1).msg(),
            beat(2, 8, d2).msg(),
            report(7, 8, id(7, 0), A, Vec2::ZERO),
            report(7, 8, id(7, 1), B, Vec2::ZERO),
        ],
    );
    let given: Vec<(SlotId, NodeId)> = a.slots.iter().map(|s| (s.slot, s.holder)).collect();
    assert_eq!(given, vec![(sa, 2), (sb, 1)]);
    assert!(a.idle.is_empty(), "{a:?}");
}

#[test]
fn a_drone_out_of_reach_of_every_track_is_counted_on_and_given_none() {
    let mut w = central();
    w.custody.bid_radius_m = 1000.0;
    let (a, _) = round(
        &w,
        &[
            beat(1, 8, Vec2::new(2600.0, 1500.0)).msg(),
            report(7, 8, id(7, 0), A, Vec2::ZERO),
        ],
    );
    assert_eq!((a.slots.len(), a.idle), (0, vec![1]));
}

#[test]
fn equal_scores_go_to_the_lower_id_and_a_holder_keeps_its_slot() {
    let w = central();
    let s0 = slot(id(4, 0));
    // Two drones a mirror image of each other about the track.
    let (west, east) = (Vec2::new(700.0, 1500.0), Vec2::new(1300.0, 1500.0));
    let tie = score(&w, west, s0, A, false);
    assert_eq!(tie, score(&w, east, s0, A, false));
    let holder_of = |inbox: &[Message]| round(&w, inbox).0.slots[0].holder;
    let track = report(4, 8, id(4, 0), A, Vec2::ZERO);
    // Neither holds it: the lower id, whichever side it is on.
    assert_eq!(
        holder_of(&[
            beat(1, 8, west).msg(),
            beat(2, 8, east).msg(),
            track.clone()
        ]),
        1
    );
    assert_eq!(
        holder_of(&[
            beat(1, 8, east).msg(),
            beat(2, 8, west).msg(),
            track.clone()
        ]),
        1
    );
    // The higher id reports holding it: the continuity bonus is its own bid's, and it keeps the slot.
    assert!(score(&w, east, s0, A, true) > tie);
    let with = |held: Heartbeat3| holder_of(&[beat(1, 8, west).msg(), held.msg(), track.clone()]);
    assert_eq!(with(beat(2, 8, east).holding(s0, A, false)), 2);
    // It holds the vehicle under another name than the station's, a few metres from where the station has it: the
    // slot it reports is the picture's track's by its position, and it keeps it. Read by name it would lose it.
    let own_name = slot(id(9, 9));
    assert_eq!(
        with(beat(2, 8, east).holding(own_name, A + Vec2::new(5.0, -3.0), false)),
        2
    );
    // It holds another vehicle, 1 km east, under the name the station has for this one: no bonus. Read by name it
    // would be given one, on a slot it does not hold.
    assert_eq!(with(beat(2, 8, east).holding(s0, B, false)), 1);
    // Holding another vehicle under another name earns none, nor does the track's second slot, nor handing this one
    // over: a drone handing over bids as a challenger.
    assert_eq!(with(beat(2, 8, east).holding(own_name, B, false)), 1);
    let second = SlotId { index: 1, ..s0 };
    assert_eq!(with(beat(2, 8, east).holding(second, A, false)), 1);
    assert_eq!(with(beat(2, 8, east).holding(s0, A, true)), 1);
}

#[test]
fn the_slot_a_heartbeat_reports_is_placed_at_the_heartbeats_tick() {
    let w = central();
    let s0 = slot(id(4, 0));
    let (west, east) = (Vec2::new(700.0, 1500.0), Vec2::new(1300.0, 1500.0));
    // The vehicle drives north at 40 m/s: at the round, tick 60, the picture has it 200 m north of where drone 2's
    // heartbeat of tick 10 placed it, under the drone's own name.
    let at = |tick: u64| A + Vec2::new(0.0, 4.0 * tick as f64);
    let run = |held_at: Vec2| {
        let mut s = StationBrain::default();
        let mut sent = Vec::new();
        for tick in 1..=60 {
            let mut inbox = Vec::new();
            // Drone 1's heartbeats keep it heard; drone 2's newest is the one of tick 10 until tick 59.
            if tick % 10 == 1 {
                inbox.push(beat(1, tick - 1, west).msg());
            }
            if tick == 11 {
                inbox.push(
                    beat(2, 10, east)
                        .holding(slot(id(9, 9)), held_at, false)
                        .msg(),
                );
            }
            if tick % 5 == 1 {
                inbox.push(report(
                    4,
                    tick - 1,
                    id(4, 0),
                    at(tick - 1),
                    Vec2::new(0.0, 40.0),
                ));
            }
            sent = assignments(&w, &mut s, tick, &inbox);
        }
        let now = s.picture()[0].est.pos();
        assert!((now - at(60)).norm() < 5.0, "the picture has it at {now:?}");
        sent.remove(0).slots[0].holder
    };
    assert_eq!(s0.track, id(4, 0));
    // Where the vehicle was at tick 10: the drone holds the picture's track, and keeps the slot.
    assert_eq!(run(at(10)), 2);
    // Placed where the vehicle is at the round, the heartbeat's slot is 200 m from where the track was at the
    // heartbeat's tick, outside its gate there, and the drone holds no slot of the picture's.
    assert_eq!(run(at(60)), 1);
}

#[test]
fn the_station_counts_on_the_drones_it_hears_that_hear_it_and_fly_custody() {
    let w = central();
    let s0 = slot(id(4, 0));
    let near = Vec2::new(1100.0, 1500.0);
    let mut s = StationBrain::default();
    // By tick 200 (contact is 5 s, and a drone is deaf 10 s after it last heard the station):
    let inbox = [
        // not heard for 5.1 s;
        beat(1, 149, near).heard_station(199).msg(),
        // heard, but it last heard the station 10.1 s ago;
        beat(2, 199, near).heard_station(99).msg(),
        // heard and hearing, a patrol drone;
        beat(3, 199, near)
            .heard_station(199)
            .doing(Activity::Patrol)
            .msg(),
        // heard 5.0 s ago, and it had heard the station 10.0 s before now: counted on, on both edges;
        beat(4, 150, Vec2::new(1900.0, 1500.0))
            .heard_station(100)
            .msg(),
        // and one in full contact, farther than any.
        beat(5, 199, Vec2::new(2300.0, 1500.0))
            .heard_station(199)
            .msg(),
        report(4, 199, id(4, 0), A, Vec2::ZERO),
    ];
    let mut sent = Vec::new();
    for tick in 1..=200 {
        let heard: Vec<Message> = inbox
            .iter()
            .filter(|m| m.sent_tick + 1 == tick)
            .cloned()
            .collect();
        sent = assignments(&w, &mut s, tick, &heard);
    }
    assert_eq!(sent.len(), 1);
    let a = &sent[0];
    // The three nearest drones are not counted on: the slot goes to drone 4, and drone 5 is idle.
    assert_eq!(
        (a.slots.len(), a.slots[0].slot, a.slots[0].holder),
        (1, s0, 4)
    );
    assert_eq!(a.idle, vec![5]);
    for id in [1, 2, 3] {
        assert!(!a.covers(id), "drone {id}");
    }
}

#[test]
fn the_station_gives_both_slots_of_a_track_its_own_intent_holds_high() {
    let w = central();
    let mut s = StationBrain::default();
    let inbox = [
        beat(1, 8, Vec2::new(900.0, 1500.0)).msg(),
        beat(2, 8, Vec2::new(1200.0, 1500.0)).msg(),
        beat(3, 8, Vec2::new(1900.0, 1500.0)).msg(),
        report(4, 8, id(4, 0), A, Vec2::ZERO),
    ];
    assignments(&w, &mut s, 9, &inbox);
    let a = assignments(&w, &mut s, 10, &[]).remove(0);
    assert_eq!((a.slots.len(), a.idle.len()), (1, 2));
    // The operator sets the track high: two slots, by the station's intent.
    let high = [OperatorInput::SetTrackPriority {
        track: id(4, 0),
        high: true,
    }];
    let mut out = StationIntents::default();
    let mut view = station_view(&w, 11, &[]);
    view.operator_inputs = &high;
    s.decide(&view, &mut out);
    for tick in 12..20 {
        assignments(&w, &mut s, tick, &[]);
    }
    let a = assignments(&w, &mut s, 20, &[]).remove(0);
    let given: Vec<(u8, NodeId)> = a.slots.iter().map(|s| (s.slot.index, s.holder)).collect();
    assert_eq!(given.len(), 2, "{a:?}");
    assert_eq!(a.idle, vec![3]);
    assert!(a.slots.iter().all(|s| s.slot.track == id(4, 0)));
}
