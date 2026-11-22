//! The central comparison arm in the engine (design note `docs/specs/2026-11-22-why-decentralized.md`): the station's
//! assignment is a message like any other, counted in its bytes and lost where a link is down; a drone cut off from the
//! station falls back to the auction 10 s after the last assignment it heard and follows again when one reaches it; and
//! a run resumes from a snapshot taken while orders are held.
use super::tests::{assert_resumes, bundle_at, committed, scheduled};
use super::*;
use crate::channel::{Outcome, PayloadKind};
use crate::scenario::LinkCut;
use skein_autonomy::Duty;
use skein_autonomy::central::ORDER_LIVE_TICKS;
use skein_model::params::{Allocation, Fallback};
use skein_model::view::Reason;

/// The drones Cut Off cuts from the team and the station.
const CUT: std::ops::RangeInclusive<NodeId> = 36..=50;
/// The cut, in ticks: Cut Off's own, moved from 300 s to 60 s and shortened from 120 s to 30 s, so that a debug run
/// reaches its end in seconds.
const CUT_FROM: u64 = 600;
const CUT_TO: u64 = 900;

/// Cut Off with the cut moved (`CUT_FROM`, `CUT_TO`), under `allocation`.
fn early_cut(allocation: Allocation) -> Arc<ScenarioBundle> {
    early_cut_with(allocation, Fallback::Auction)
}

/// The same, with `fallback`: `Central` with `None` is the controller alone.
fn early_cut_with(allocation: Allocation, fallback: Fallback) -> Arc<ScenarioBundle> {
    let mut b = (*committed("cut-off")).clone();
    let cut = &mut b.scenario.link_cuts[0];
    assert_eq!(cut.nodes, CUT.collect::<Vec<_>>());
    (cut.from_s, cut.to_s) = (CUT_FROM as f64 * DT, CUT_TO as f64 * DT);
    (b.scenario.custody.allocation, b.scenario.custody.fallback) = (allocation, fallback);
    b.validate().unwrap();
    Arc::new(b)
}

/// The slots the cut drones win on the run's tick: a custody duty that began on it.
fn cut_wins(s: &Sim) -> usize {
    let t = s.tick();
    s.drones()
        .iter()
        .filter(|d| CUT.contains(&d.id))
        .filter(|d| d.record.last_change_tick == t && matches!(d.record.reason, Reason::Won { .. }))
        .count()
}

/// The drones following a live order at the run's tick.
fn following(s: &Sim) -> Vec<NodeId> {
    let t = s.tick();
    s.drones()
        .iter()
        .filter(|d| d.brain.custody().is_some_and(|c| c.order(t).is_some()))
        .map(|d| d.id)
        .collect()
}

#[test]
fn no_assignment_is_sent_and_no_order_held_unless_the_scenario_selects_the_central_arm() {
    let mut s = Sim::new(early_cut(Allocation::Auction), 1);
    s.set_delivery_log(true);
    for _ in 0..300 {
        s.step();
        assert!(
            s.deliveries()
                .iter()
                .all(|d| d.kind != PayloadKind::Assignment)
        );
        assert!(following(&s).is_empty(), "tick {}", s.tick());
    }
}

#[test]
fn a_cut_off_drone_falls_back_10_s_into_the_cut_and_follows_again_after_it() {
    let mut s = Sim::new(early_cut(Allocation::Central), 1);
    s.set_delivery_log(true);
    // Before the cut the whole fleet follows the station.
    while s.tick() < CUT_FROM - 1 {
        s.step();
    }
    let all: Vec<NodeId> = (1..=50).collect();
    assert_eq!(following(&s), all, "tick {}", s.tick());
    // Through the cut no assignment reaches a cut drone: each is lost on the way, as any message is.
    let (mut lost, mut last_followed, mut named_after) = (0u64, 0u64, 0u64);
    let mut won_on_the_auction = 0;
    while s.tick() < CUT_TO {
        s.step();
        let t = s.tick();
        if t > CUT_FROM + ORDER_LIVE_TICKS {
            won_on_the_auction += cut_wins(&s);
        }
        for d in s.deliveries().iter().filter(|d| {
            d.kind == PayloadKind::Assignment && d.sent_tick >= CUT_FROM && CUT.contains(&d.to)
        }) {
            assert_ne!(d.outcome, Outcome::Delivered, "to D{} at tick {t}", d.to);
            lost += 1;
        }
        let cut_following: Vec<NodeId> = following(&s)
            .into_iter()
            .filter(|id| CUT.contains(id))
            .collect();
        if !cut_following.is_empty() {
            last_followed = t;
        }
        // The last assignment a cut drone heard was made before the cut: it is followed for 10 s and no longer.
        if t > CUT_FROM + ORDER_LIVE_TICKS {
            assert!(cut_following.is_empty(), "tick {t}: {cut_following:?}");
        }
        // The drones still connected go on following.
        if t.is_multiple_of(10) {
            let connected = following(&s).iter().filter(|id| !CUT.contains(id)).count();
            assert_eq!(connected, 35, "tick {t}");
        }
        // The station counts on the drones it hears: once the cut drones' last heartbeats are 5 s old, and the orders
        // made before that have reached every drone, no order names one of them.
        for d in s.drones() {
            let Some(order) = d.brain.custody().and_then(|c| c.order(t)) else {
                continue;
            };
            if order.tick > CUT_FROM + 60 {
                named_after += order.holders.len() as u64;
                assert!(
                    order
                        .holders
                        .iter()
                        .all(|(_, holder)| !CUT.contains(holder)),
                    "tick {t}: D{}'s order of tick {} names a cut drone: {:?}",
                    d.id,
                    order.tick,
                    order.holders
                );
            }
        }
    }
    assert!(lost >= 15 * (CUT_TO - CUT_FROM) / 10 - 15, "{lost} lost");
    assert!(named_after > 0, "the station went on giving slots");
    // Fallen back, the cut drones bid among themselves and win slots (the controller-alone arm's test has none).
    assert!(won_on_the_auction >= 3, "{won_on_the_auction} won");
    // They followed to within a round of the 10 s: the fallback is not early.
    assert!(
        (CUT_FROM + ORDER_LIVE_TICKS - 10..=CUT_FROM + ORDER_LIVE_TICKS).contains(&last_followed),
        "last followed at {last_followed}"
    );
    // The evaluator counts the same: no drone-tick without a live order in the 10 s before the cut, the 15 cut drones'
    // in the cut's last 10 s, by when their orders have lapsed.
    let without = s.team_watch().without_order_by_10s;
    let (from, to) = ((CUT_FROM / 100) as usize, (CUT_TO / 100) as usize);
    assert_eq!((without[from - 1], without[to - 1]), (0.0, 15.0 / 50.0));
    // The cut ends: within 5 s every drone follows again.
    while s.tick() < CUT_TO + 50 {
        s.step();
    }
    assert_eq!(following(&s), all, "tick {}", s.tick());
}

#[test]
fn the_assignment_is_counted_in_the_stations_bytes() {
    let (mut auction, mut central) = (
        Sim::new(early_cut(Allocation::Auction), 1),
        Sim::new(early_cut(Allocation::Central), 1),
    );
    central.set_delivery_log(true);
    let mut assignments = 0u64;
    for _ in 0..300 {
        auction.step();
        central.step();
        let mut sent: Vec<u32> = central
            .deliveries()
            .iter()
            .filter(|d| d.kind == PayloadKind::Assignment)
            .map(|d| d.seq)
            .collect();
        sent.dedup();
        assignments += sent.len() as u64;
    }
    // One a second from the station, the 30th still in flight, and its bytes are in the station's count.
    assert_eq!(assignments, 29);
    let station = |s: &Sim| {
        (
            s.metrics().sent_by_node[GROUND_STATION as usize],
            s.metrics().bytes_by_node[GROUND_STATION as usize],
        )
    };
    let ((am, ab), (cm, cb)) = (station(&auction), station(&central));
    assert_eq!(cm, am + 30);
    // An empty assignment is its header and two empty lists; one that names the fleet is far more.
    assert!(cb > ab + 50 * 30, "{cb} against {ab}");
}

/// Saved while cut-off drones still follow orders made before the cut: the snapshot carries each drone's order. Left
/// out, a restored drone has none, bids at once where the saved one waits out its 10 s, and the digests part.
#[test]
fn the_central_arm_resumes_identically_while_cut_off_drones_follow_their_last_orders() {
    let b = early_cut(Allocation::Central);
    let mut direct = Sim::new(Arc::clone(&b), 1);
    while direct.tick() < CUT_FROM + 40 {
        direct.step();
    }
    let held: Vec<NodeId> = following(&direct)
        .into_iter()
        .filter(|id| CUT.contains(id))
        .collect();
    assert_eq!(held, CUT.collect::<Vec<_>>(), "tick {}", direct.tick());
    assert_resumes(&mut direct, &b, 1, 150);
    // And from the fallen-back state, through the end of the cut and the first orders after it.
    while direct.tick() < CUT_TO - 30 {
        direct.step();
    }
    assert!(following(&direct).iter().all(|id| !CUT.contains(id)));
    assert_resumes(&mut direct, &b, 1, 100);
}

/// The parity case `cut-off-central` (`tools/parity/cases.txt`) is there so that native and WASM are compared, and a
/// run resumed, on the central arm through a cut. As built, on its seed and inputs: before the cut every drone
/// follows the station; the 15 cut drones stop following by 310 s, 10 s into the cut; at the resume, tick 3,600, they
/// have fallen back and the 35 others follow live orders; and all 50 follow again within 5 s of the heal. If the
/// engine moves the run off that, the case no longer does its work, and this test says so.
#[test]
#[ignore = "a full run of Cut Off under the central arm: run in release"]
fn the_central_parity_case_resumes_mid_cut_with_the_cut_drones_fallen_back() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let cases = std::fs::read_to_string(root.join("tools/parity/cases.txt")).unwrap();
    let case: Vec<&str> = cases
        .lines()
        .find(|l| l.starts_with("cut-off-central "))
        .expect("the case is listed")
        .split_whitespace()
        .collect();
    let (seed, ticks): (u64, u64) = (case[2].parse().unwrap(), case[3].parse().unwrap());
    let b = bundle_at(case[1]);
    assert_eq!(ticks, b.duration_ticks());
    assert_eq!(b.scenario.custody.allocation, Allocation::Central);
    let cut = &b.scenario.link_cuts[0];
    let (from, to) = ((cut.from_s / DT) as u64, (cut.to_s / DT) as u64);
    assert_eq!((from, to, ticks / 2), (3000, 4200, 3600));
    let inputs: Vec<ScheduledInput> =
        serde_json::from_str(&std::fs::read_to_string(root.join(case[4])).unwrap()).unwrap();
    let mut s = scheduled(&b, seed, &inputs);
    let cut_following = |s: &Sim| following(s).iter().filter(|id| CUT.contains(id)).count();
    while s.tick() < from - 1 {
        s.step();
    }
    assert_eq!(following(&s).len(), 50, "tick {}", s.tick());
    let mut last = 0;
    while s.tick() < ticks / 2 {
        s.step();
        if cut_following(&s) > 0 {
            last = s.tick();
        }
    }
    assert!((from + 90..=from + 100).contains(&last), "last at {last}");
    // The resume: mid-cut, the cut drones on the auction and the others on live orders.
    assert_eq!(
        (cut_following(&s), following(&s).len()),
        (0, 35),
        "tick {}",
        s.tick()
    );
    assert_resumes(&mut s, &b, seed, to + 50 - ticks / 2);
    assert_eq!(following(&s).len(), 50, "tick {}", s.tick());
}

/// Cut Off's world with its cut replaced by one that names the station alone, over the early window (`CUT_FROM`,
/// `CUT_TO`): the third family of the study, "the station lost to everyone".
fn station_lost(allocation: Allocation) -> Arc<ScenarioBundle> {
    let mut b = (*committed("cut-off")).clone();
    b.scenario.link_cuts = vec![LinkCut {
        nodes: vec![GROUND_STATION],
        from_s: CUT_FROM as f64 * DT,
        to_s: CUT_TO as f64 * DT,
    }];
    b.scenario.custody.allocation = allocation;
    b.validate().unwrap();
    Arc::new(b)
}

/// The cut script can already say "the station lost to every drone, the team's own links untouched": a cut takes down
/// every link with exactly one end among its nodes, and node 0 is the station. Shown on Cut Off's world against the
/// same run with no cut: on the cut's first tick every link with the station is cut and no other link differs, and
/// through the cut nothing passes between the station and a drone while the drones go on hearing each other.
#[test]
fn a_cut_that_names_the_station_alone_takes_it_from_every_drone_and_no_drone_from_another() {
    let mut whole = (*committed("cut-off")).clone();
    whole.scenario.link_cuts.clear();
    whole.validate().unwrap();
    let (mut cut, mut whole) = (
        Sim::new(station_lost(Allocation::Auction), 1),
        Sim::new(Arc::new(whole), 1),
    );
    cut.set_delivery_log(true);
    // One run until the cut.
    while cut.tick() < CUT_FROM - 1 {
        cut.step();
        whole.step();
        assert_eq!(cut.digest(), whole.digest(), "tick {}", cut.tick());
    }
    let heard_before = cut.metrics().station_received;
    cut.step();
    whole.step();
    let nodes = cut.drones().len() + 1;
    let (a, b) = (
        cut.radio().expect("a radio world").links(),
        whole.radio().expect("a radio world").links(),
    );
    let (mut station_links, mut team_links) = (0, 0);
    for i in 1..nodes {
        assert!(a.cut(0, i) && !a.linked(0, i), "the station and D{i}");
        assert!(
            !a.directed(0, i) && !a.directed(i, 0),
            "the station and D{i}"
        );
        station_links += usize::from(b.linked(0, i));
        for j in 1..nodes {
            assert!(!a.cut(i, j), "D{i} and D{j}");
            assert_eq!(a.linked(i, j), b.linked(i, j), "D{i} and D{j}");
            assert_eq!(a.directed(i, j), b.directed(i, j), "D{i} and D{j}");
            team_links += usize::from(i < j && a.linked(i, j));
        }
    }
    // Not vacuous: uncut, the station has links, and the team has its own.
    assert!(station_links >= 10, "{station_links} station links");
    assert!(team_links >= 50, "{team_links} team links");
    // Through the cut: nothing either way between the station and a drone, and the team's messages arrive.
    let (mut to_station, mut from_station, mut within_team) = (0u64, 0u64, 0u64);
    while cut.tick() < CUT_TO - 1 {
        cut.step();
        for d in cut.deliveries() {
            if d.sent_tick < CUT_FROM {
                continue;
            }
            match (d.from == GROUND_STATION, d.to == GROUND_STATION) {
                (false, false) => within_team += u64::from(d.outcome == Outcome::Delivered),
                (station_sent, _) => {
                    assert_ne!(d.outcome, Outcome::Delivered, "{d:?}");
                    *(if station_sent {
                        &mut from_station
                    } else {
                        &mut to_station
                    }) += 1;
                }
            }
        }
    }
    assert!(to_station > 1000 && from_station > 1000);
    assert!(within_team > 100_000, "{within_team} delivered in the team");
    assert_eq!(cut.metrics().station_received, heard_before);
    // The cut over, the station hears the fleet again.
    while cut.tick() < CUT_TO + 50 {
        cut.step();
    }
    assert!(cut.metrics().station_received > heard_before + 100);
}

/// The controller alone through the cut (`custody.fallback: none`): once their orders have lapsed, 10 s into the cut,
/// the cut drones hold only slots their last orders gave them and win none, where the auction's fallback has them
/// bidding (the test above). Saved 15 s into the cut and restored, the run is the same tick for tick to the end of
/// the cut and through the first orders after it: the snapshot carries each drone's last order, which alone tells
/// such a drone what it holds. After the cut every drone follows again.
#[test]
fn the_controller_alone_keeps_last_given_slots_through_the_cut_wins_none_and_resumes_identically() {
    let b = early_cut_with(Allocation::Central, Fallback::None);
    let mut s = Sim::new(Arc::clone(&b), 1);
    while s.tick() < CUT_FROM + 150 {
        s.step();
        assert!(s.tick() <= CUT_FROM + ORDER_LIVE_TICKS || cut_wins(&s) == 0);
    }
    let alone = |s: &Sim| {
        let t = s.tick();
        let (mut holding, mut searching) = (0, 0);
        for d in s.drones().iter().filter(|d| CUT.contains(&d.id)) {
            let c = d.brain.custody().unwrap();
            assert!(c.order(t).is_none(), "tick {t}: D{} follows", d.id);
            let given = c.last_order().and_then(|o| o.mine).map(|m| m.0);
            match c.duty() {
                Duty::Custody { slot, .. } => {
                    assert_eq!(Some(slot), given, "tick {t}: D{}", d.id);
                    holding += 1;
                }
                Duty::Handover { .. } => {}
                Duty::Search { .. } => searching += 1,
            }
        }
        (holding, searching)
    };
    // Not vacuous: a cut drone holds the slot it was given (on this seed one of the 15 does, a minute into the run),
    // and the others search.
    let (holding, searching) = alone(&s);
    assert!(
        holding >= 1 && searching >= 2,
        "{holding} holding, {searching} searching"
    );
    let mut resumed = Sim::new(Arc::clone(&b), 1);
    resumed.load_snapshot(&s.snapshot()).unwrap();
    assert!(
        resumed.state == s.state,
        "the state restored is the one saved"
    );
    while s.tick() < CUT_TO - 1 {
        s.step();
        resumed.step();
        assert_eq!(s.digest(), resumed.digest(), "tick {}", s.tick());
        assert_eq!(cut_wins(&s), 0, "tick {}", s.tick());
        alone(&s);
    }
    for _ in 0..51 {
        s.step();
        resumed.step();
        assert_eq!(s.digest(), resumed.digest(), "tick {}", s.tick());
    }
    assert_eq!(following(&s).len(), 50, "tick {}", s.tick());
}

/// The parity case `cut-off-controller-alone` is there so that native and WASM are compared, and a run resumed, on the
/// round's branch for a drone with no live order and no fallback. As built, on its seed and inputs: before the cut every
/// drone follows the station; the 15 cut drones stop following by 310 s; from then to the resume, tick 3,600, and on to
/// the heal they win no slot, and at the resume each holds the slot its last order gave it or none; and all 50 follow
/// again within 5 s of the heal. If the engine moves the run off that, the case no longer does its work.
#[test]
#[ignore = "a full run of Cut Off under the controller-alone arm: run in release"]
fn the_controller_alone_parity_case_resumes_mid_cut_with_the_cut_drones_alone() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let cases = std::fs::read_to_string(root.join("tools/parity/cases.txt")).unwrap();
    let case: Vec<&str> = cases
        .lines()
        .find(|l| l.starts_with("cut-off-controller-alone "))
        .expect("the case is listed")
        .split_whitespace()
        .collect();
    let (seed, ticks): (u64, u64) = (case[2].parse().unwrap(), case[3].parse().unwrap());
    let b = bundle_at(case[1]);
    assert_eq!(ticks, b.duration_ticks());
    assert!(b.scenario.custody.alone_without_orders());
    let cut = &b.scenario.link_cuts[0];
    let (from, to) = ((cut.from_s / DT) as u64, (cut.to_s / DT) as u64);
    assert_eq!((from, to, ticks / 2), (3000, 4200, 3600));
    let inputs: Vec<ScheduledInput> =
        serde_json::from_str(&std::fs::read_to_string(root.join(case[4])).unwrap()).unwrap();
    let mut s = scheduled(&b, seed, &inputs);
    let cut_following = |s: &Sim| following(s).iter().filter(|id| CUT.contains(id)).count();
    while s.tick() < from - 1 {
        s.step();
    }
    assert_eq!(following(&s).len(), 50, "tick {}", s.tick());
    while s.tick() < ticks / 2 {
        s.step();
        if s.tick() > from + ORDER_LIVE_TICKS {
            assert_eq!(
                (cut_following(&s), cut_wins(&s)),
                (0, 0),
                "tick {}",
                s.tick()
            );
        }
    }
    // The resume: each cut drone holds the slot its last order gave it, or none. Not vacuous: on this seed one of the 15
    // still holds its slot 50 s after the orders lapsed (the others' tracks were dropped, or they were given none).
    let mut holding = 0;
    for d in s.drones().iter().filter(|d| CUT.contains(&d.id)) {
        let c = d.brain.custody().unwrap();
        if let Duty::Custody { slot, .. } = c.duty() {
            assert_eq!(Some(slot), c.last_order().and_then(|o| o.mine).map(|m| m.0));
            holding += 1;
        }
    }
    assert!(holding >= 1, "{holding} of the cut drones hold a slot");
    assert_eq!(following(&s).len(), 35, "tick {}", s.tick());
    let mut resumed = Sim::new(Arc::clone(&b), seed);
    resumed.load_snapshot(&s.snapshot()).unwrap();
    assert!(
        resumed.state == s.state,
        "the state restored is the one saved"
    );
    while s.tick() < to + 50 {
        s.step();
        resumed.step();
        assert_eq!(s.digest(), resumed.digest(), "tick {}", s.tick());
        assert!(s.tick() >= to || cut_wins(&s) == 0, "tick {}", s.tick());
    }
    assert_eq!(following(&s).len(), 50, "tick {}", s.tick());
}

/// What the team watches against what the operator holds, with the station cut from every drone (the auction, as
/// the scenario is written). No report reaches the station, so from 5 s into the cut no track of its picture has a
/// measurement fresh enough to hold a vehicle: the operator's custody is nil, by construction. The drones go on
/// watching, and the team's watch reads it from their own tracks.
#[test]
fn with_the_station_lost_the_operator_holds_nothing_and_the_team_goes_on_watching() {
    let mut s = Sim::new(station_lost(Allocation::Auction), 1);
    while s.tick() < CUT_TO {
        s.step();
    }
    let (custody, watched) = (s.evaluation().custody_by_10s, s.team_watch().watched_by_10s);
    assert_eq!(custody.len(), watched.len());
    let (from, to) = ((CUT_FROM / 100) as usize, (CUT_TO / 100) as usize);
    // Before the cut the operator holds vehicles, and the team watches at least as many.
    assert!(custody[from - 1] > 0.2, "{custody:?}");
    assert!(watched[from - 1] >= custody[from - 1], "{watched:?}");
    // From the cut's second bin (its first 5 s the picture still holds what it last heard): nothing held, and the
    // team watching as much as before, within a vehicle of twelve. The cut ends on the last tick of its last bin, when
    // reports arrive again: that bin holds at most that one tick of a hundred.
    for b in from + 1..to {
        let most = if b + 1 < to { 0.0 } else { 0.01 };
        assert!(custody[b] <= most, "bin {b}: {custody:?}");
        assert!(
            watched[b] > watched[from - 1] - 1.0 / 12.0,
            "bin {b}: {watched:?}"
        );
    }
}

/// A swap in a run (the early-cut world's seed 1: the station's order of tick 620 gives two drones each other's slot).
/// Both see the ring on the tick they hear it and within the second each holds the slot the other held, where by the
/// hand-over rule both would have watched on for its 30 s. Saved on the tick the order is heard, before either has
/// moved, and restored, the run is the same tick for tick: the snapshot carries what each drone saw.
#[test]
fn a_swap_in_a_run_is_carried_out_within_the_second_and_resumes_identically_from_before_it() {
    let b = early_cut(Allocation::Central);
    let mut s = Sim::new(Arc::clone(&b), 1);
    while s.tick() < 620 {
        s.step();
        assert!(
            s.drones()
                .iter()
                .all(|d| !d.brain.custody().unwrap().in_ring(s.tick())),
            "tick {}",
            s.tick()
        );
    }
    let slot_of = |s: &Sim, id: NodeId| s.drone(id).unwrap().brain.custody().unwrap().slot();
    let before: Vec<Option<skein_model::msg::SlotId>> =
        (1..=50).map(|id| slot_of(&s, id)).collect();
    s.step();
    let t = s.tick();
    let ring: Vec<NodeId> = (s.drones().iter())
        .filter(|d| d.brain.custody().unwrap().in_ring(t))
        .map(|d| d.id)
        .collect();
    assert_eq!(ring.len(), 2, "{ring:?}");
    let was = |id: NodeId| before[id as usize - 1].expect("on a slot");
    let given = |s: &Sim, id: NodeId| {
        let c = s.drone(id).unwrap().brain.custody().unwrap();
        c.order(s.tick()).unwrap().mine.unwrap().0
    };
    assert_ne!(was(ring[0]), was(ring[1]));
    assert_eq!(
        (given(&s, ring[0]), given(&s, ring[1])),
        (was(ring[1]), was(ring[0]))
    );
    let mut resumed = Sim::new(Arc::clone(&b), 1);
    resumed.load_snapshot(&s.snapshot()).unwrap();
    assert!(
        resumed.state == s.state,
        "the state restored is the one saved"
    );
    for _ in 0..10 {
        s.step();
        resumed.step();
        assert_eq!(s.digest(), resumed.digest(), "tick {}", s.tick());
    }
    // Ten ticks on, each has had its round: each holds the other's slot.
    assert_eq!(
        (slot_of(&s, ring[0]), slot_of(&s, ring[1])),
        (Some(was(ring[1])), Some(was(ring[0])))
    );
    for id in &ring {
        let c = s.drone(*id).unwrap().brain.custody().unwrap();
        assert!(
            matches!(c.duty(), Duty::Custody { .. }),
            "D{id}: {:?}",
            c.duty()
        );
    }
}

/// Each for itself through the cut (`custody.fallback: solo`): once their orders have lapsed the cut drones take slots
/// by their own score, where the drones of the controller alone take none (the test above); they follow no order and
/// are handed nothing. Saved 15 s into the cut and restored, the run is the same tick for tick to the cut's end and
/// through the first orders after it, when every drone follows again.
#[test]
fn each_for_itself_the_cut_drones_take_slots_through_the_cut_and_the_run_resumes_identically() {
    let b = early_cut_with(Allocation::Central, Fallback::Solo);
    let mut s = Sim::new(Arc::clone(&b), 1);
    // The last order a cut drone heard was made on the station's last round before the cut, 10 ticks before it, and
    // lapses 10 s later: each cut drone's next round is its first for itself.
    let lapsed = CUT_FROM - 10 + ORDER_LIVE_TICKS;
    let mut won = 0;
    while s.tick() < CUT_FROM + 150 {
        s.step();
        if s.tick() > lapsed {
            won += cut_wins(&s);
        }
    }
    let cut_following = |s: &Sim| following(s).iter().filter(|id| CUT.contains(id)).count();
    assert_eq!(cut_following(&s), 0, "tick {}", s.tick());
    let mut resumed = Sim::new(Arc::clone(&b), 1);
    resumed.load_snapshot(&s.snapshot()).unwrap();
    assert!(
        resumed.state == s.state,
        "the state restored is the one saved"
    );
    while s.tick() < CUT_TO - 1 {
        s.step();
        resumed.step();
        assert_eq!(s.digest(), resumed.digest(), "tick {}", s.tick());
        assert_eq!(cut_following(&s), 0, "tick {}", s.tick());
        won += cut_wins(&s);
        // No hand-over is begun with no live order: a cut drone is on a slot or searching.
        for d in s.drones().iter().filter(|d| CUT.contains(&d.id)) {
            let c = d.brain.custody().unwrap();
            assert!(
                !matches!(c.duty(), Duty::Handover { until, .. } if until > CUT_FROM + ORDER_LIVE_TICKS + 300),
                "tick {}: D{} began a hand-over",
                s.tick(),
                d.id
            );
        }
    }
    assert!(
        won >= 5,
        "{won} slots taken by the cut drones for themselves"
    );
    for _ in 0..51 {
        s.step();
        resumed.step();
        assert_eq!(s.digest(), resumed.digest(), "tick {}", s.tick());
    }
    assert_eq!(following(&s).len(), 50, "tick {}", s.tick());
}

/// The parity case `cut-off-each-for-itself` is there so that native and WASM are compared, and a run resumed, on the
/// round's branch for a drone that is each for itself. As built, on its seed and inputs: before the cut every drone
/// follows the station; the cut drones' orders lapse by 310 s and at their next rounds they take slots by their own
/// score; at the resume, tick 3,600, none of them follows an order and some hold slots; and all 50 follow again within
/// 5 s of the heal. If the engine moves the run off that, the case no longer does its work.
#[test]
#[ignore = "a full run of Cut Off under the each-for-itself arm: run in release"]
fn the_each_for_itself_parity_case_resumes_mid_cut_with_the_cut_drones_for_themselves() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let cases = std::fs::read_to_string(root.join("tools/parity/cases.txt")).unwrap();
    let case: Vec<&str> = cases
        .lines()
        .find(|l| l.starts_with("cut-off-each-for-itself "))
        .expect("the case is listed")
        .split_whitespace()
        .collect();
    let (seed, ticks): (u64, u64) = (case[2].parse().unwrap(), case[3].parse().unwrap());
    let b = bundle_at(case[1]);
    assert_eq!(ticks, b.duration_ticks());
    assert!(b.scenario.custody.solo_without_orders());
    let cut = &b.scenario.link_cuts[0];
    let (from, to) = ((cut.from_s / DT) as u64, (cut.to_s / DT) as u64);
    assert_eq!((from, to, ticks / 2), (3000, 4200, 3600));
    let inputs: Vec<ScheduledInput> =
        serde_json::from_str(&std::fs::read_to_string(root.join(case[4])).unwrap()).unwrap();
    let mut s = scheduled(&b, seed, &inputs);
    let cut_following = |s: &Sim| following(s).iter().filter(|id| CUT.contains(id)).count();
    while s.tick() < from - 1 {
        s.step();
    }
    assert_eq!(following(&s).len(), 50, "tick {}", s.tick());
    let mut won = 0;
    while s.tick() < ticks / 2 {
        s.step();
        if s.tick() > from - 10 + ORDER_LIVE_TICKS {
            assert_eq!(cut_following(&s), 0, "tick {}", s.tick());
            won += cut_wins(&s);
        }
    }
    assert!(
        won >= 5,
        "{won} slots taken by the cut drones for themselves"
    );
    let holding = (s.drones().iter())
        .filter(|d| CUT.contains(&d.id))
        .filter(|d| matches!(d.brain.custody().unwrap().duty(), Duty::Custody { .. }))
        .count();
    assert!(holding >= 2, "{holding} of the cut drones hold a slot");
    assert_eq!(following(&s).len(), 35, "tick {}", s.tick());
    assert_resumes(&mut s, &b, seed, to + 50 - ticks / 2);
    assert_eq!(following(&s).len(), 50, "tick {}", s.tick());
}
