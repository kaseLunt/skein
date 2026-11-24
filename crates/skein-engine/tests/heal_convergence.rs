//! Heal convergence (M2 spec §13): after a heal, no vehicle is duplicated within three allocation rounds, on random
//! static worlds with near-coincident vehicles.
//!
//! The world: one or two clusters, each a pair of vehicles standing close together, with four drones hovering 300 m
//! to 400 m from the pair. Nothing moves, so every bid is still. The drones of a cluster are two sides of a partition,
//! two a side: until the heal a drone hears its own side alone. Each side holds both vehicles, each under a name and
//! with a custodian, so that at the heal every vehicle has two custodians under two names. From the heal every drone
//! hears every other.
//!
//! The property is duplicate custody's as the evaluator counts it (`Evaluator::identity`, the spec's definition): a
//! custodian's duty is custody of a slot of a track it holds, whose estimate stands for the vehicle, and a vehicle is
//! duplicated on a tick when two of its custodians share a slot index. From three rounds after the heal, for ten
//! rounds more, no vehicle is duplicated on any tick, and every vehicle still has its custodian.
//!
//! Two families of worlds, by how the sides came to their names.
//! - **Each side names the pair for itself** (the spec's §5.1: "each side names new tracks by itself"), 25 m to 45 m
//!   apart. One vehicle then stands under two names, and no name under two vehicles. This is the spec's row. It does
//!   not need claims read by position: once the sides hear each other's reports their names for a vehicle meet, the
//!   lower surviving, and the claims contend by name within the same rounds.
//! - **The sides hold the pair's names crossed**: the name one side has for the first vehicle is the other side's for
//!   the second, as two halves of a team hold them after a pass has exchanged two tracks on one side of a cut. Here
//!   each side takes its names at the start from the reports of a drone no longer flying. Crossed names never meet:
//!   a track cannot take a name its own node holds for another. Read by name, each claim lands on the other vehicle's
//!   slot, and where the two contests are won crosswise one vehicle keeps two custodians and the other is left with
//!   none. Read by position each claim lands on its own vehicle. The rule lets a claim's own name outweigh its
//!   position between vehicles close together (`custody.claim_mismatch`), so its constants set how close. At the
//!   constants the code has (a claimant's error of 10 m, 4.0 for another identity) the name outweighs the position
//!   up to 20.6 m and the property holds from 20.7 m: it is run from 21 m to 150 m, and
//!   `at_20_m_a_claims_own_name_outweighs_its_position_unless_a_name_costs_nothing` pins the limit on one world,
//!   with what the spec's proposed 20 m did at 30 m beside it. With noise on the detections the limit is wider,
//!   and `with_noise_crossed_names_heal_from_35_m_and_cross_claims_nearer` says where.
//!
//! The drones are the custody brain itself, driven through `decide`. They do not fly: a drone hovers where the world
//! put it, at a range of its cluster from which its bids on the two vehicles are near enough alike that the drone a
//! heal frees can outbid no custodian. So the only custody to settle is the heal's, which is what the row gates. A
//! world of drones in flight goes on trading slots as they move, each trade two custodians for less than a round, and
//! the tuning cells are where that is read (`docs/perf/identity/tuning.json`).
//!
//! **Detections are exact in both families.** Every drone sees each vehicle where it is, on every tick, so every
//! drone's estimate of a vehicle is the same point: a claim's position is its reader's own estimate of the same
//! vehicle, d² is nothing, and neither the claimant's error (`custody.claim_sigma_m`) nor the gate
//! (`custody.claim_gate`) ever binds. In the spec's row, as the first family tests it, the rule's constants decide
//! nothing; in the second the cost of another name does, and the other two still do not.
//! `with_noise_on_every_detection_the_heals_duplicate_ends_within_three_rounds` is the row again with the error on
//! every detection that its covariance declares, where estimates differ from drone to drone, and says what then
//! holds and what does not; the crossed-names test with noise does the same for the second family.

use proptest::prelude::*;
use proptest::strategy::ValueTree;
use proptest::test_runner::TestRunner;
use skein_autonomy::{CustodyBrain, DroneAutonomy, Duty};
use skein_engine::evaluator::{Evaluator, IdentityScratch, VehicleTruth};
use skein_model::geom::{Vec2, Vec3};
use skein_model::linalg;
use skein_model::mission::CellGrid;
use skein_model::msg::{Dest, Held, Message, NodeId, PatrolArea, Payload, TrackId, TrackReport};
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::radio::RadioParams;
use skein_model::rng::{AgentKey, Stream, draw, normal};
use skein_model::roads::RoadGraph;
use skein_model::sensor::{Detection, sort_detections};
use skein_model::terrain::Terrain;
use skein_model::view::{Intents, LocalView, MissionPublic, NavState, PublicMap};

const DT: f64 = 0.1;
const GROUND_M: f64 = 500.0;
/// One allocation round, at the default `custody.round_period_s`.
const ROUND: u64 = 10;
/// The rounds a heal is given, and the rounds watched after them.
const HEAL_ROUNDS: u64 = 3;
const WATCHED_ROUNDS: u64 = 10;
/// A drone no longer flying, whose reports gave the sides of a crossed world their names.
const GONE: NodeId = 99;

/// A drone of the world: its id, where it hovers, the cluster it watches and its side of the partition.
#[derive(Clone, Copy, Debug)]
struct Drone {
    id: NodeId,
    pos: Vec2,
    cluster: usize,
    side: bool,
}

/// The error of a detection an axis, m: what its covariance declares (25 m² an axis).
const NOISE_M: f64 = 5.0;

/// A static world: the vehicles, two to a cluster, the drones, the tick of the first delivery across the sides,
/// whether the sides hold each pair's names crossed, the key of the detections' errors, or `None` for exact
/// detections, and the rounds it is watched for after the heal's three.
#[derive(Clone, Debug)]
struct Case {
    vehicles: Vec<Vec2>,
    drones: Vec<Drone>,
    heal: u64,
    crossed: bool,
    noise: Option<u64>,
    watched: u64,
}

/// The error of drone `drone`'s detection of its cluster's vehicle `k` on a tick: normal, `NOISE_M` an axis,
/// independent from drone to drone, tick to tick and vehicle to vehicle.
fn error(key: u64, drone: NodeId, tick: u64, k: u64) -> Vec2 {
    let axis = |i: u64| {
        let bits = |j: u64| {
            draw(
                key,
                Stream::SensorNoise,
                u64::from(drone),
                tick,
                4 * k + 2 * i + j,
            )
        };
        NOISE_M * normal(bits(0), bits(1))
    };
    Vec2::new(axis(0), axis(1))
}

/// `v` at length `len`; east when `v` has none.
fn at_length(v: (f64, f64), len: f64) -> Vec2 {
    let norm = (v.0 * v.0 + v.1 * v.1).sqrt();
    if norm < 1e-6 {
        Vec2::new(len, 0.0)
    } else {
        Vec2::new(v.0 / norm * len, v.1 / norm * len)
    }
}

/// One cluster's draw: the pair's separation and direction, and each of its four drones' direction and range.
type ClusterDraw = (f64, (f64, f64), [((f64, f64), f64); 4]);

/// A cluster whose pair stands `apart` metres apart.
fn cluster(apart: std::ops::Range<f64>) -> impl Strategy<Value = ClusterDraw> {
    let direction = || (-1.0f64..1.0, -1.0f64..1.0);
    (
        apart,
        direction(),
        proptest::array::uniform4((direction(), 300.0f64..400.0)),
    )
}

/// A world of one or two clusters, each pair `apart` metres apart.
fn case(apart: std::ops::Range<f64>, crossed: bool, noisy: bool) -> impl Strategy<Value = Case> {
    (1usize..=2)
        .prop_flat_map(move |clusters| {
            (
                proptest::collection::vec(cluster(apart.clone()), clusters),
                Just((1..=4 * clusters as NodeId).collect::<Vec<NodeId>>()).prop_shuffle(),
                150u64..170,
                any::<u64>(),
            )
        })
        .prop_map(move |(clusters, ids, heal, key)| {
            let (mut vehicles, mut drones) = (Vec::new(), Vec::new());
            for (c, (separation, along, hover)) in clusters.into_iter().enumerate() {
                // Clusters 6 km apart: beyond a drone's bidding reach of the other's vehicles.
                let centre = Vec2::new(3000.0 + 6000.0 * c as f64, 3000.0);
                let half = at_length(along, separation / 2.0);
                vehicles.push(centre - half);
                vehicles.push(centre + half);
                for (k, (direction, range)) in hover.into_iter().enumerate() {
                    drones.push(Drone {
                        id: ids[4 * c + k],
                        pos: centre + at_length(direction, range),
                        cluster: c,
                        side: k >= 2,
                    });
                }
            }
            drones.sort_by_key(|d| d.id);
            Case {
                vehicles,
                drones,
                heal,
                crossed,
                noise: noisy.then_some(key),
                watched: WATCHED_ROUNDS,
            }
        })
}

/// `n` worlds of a family, drawn once: the generator's seed is fixed, so they are the same worlds on every run.
fn drawn_once(family: impl Strategy<Value = Case>, n: usize) -> Vec<Case> {
    let mut runner = TestRunner::deterministic();
    (0..n)
        .map(|_| family.new_tree(&mut runner).unwrap().current())
        .collect()
}

/// A drone's duty as duplicate custody reads it (M2 spec §13): the slot it holds or hands over, with its own estimate
/// of the position of the track it holds under that slot's identity.
fn on_duty(brain: &CustodyBrain) -> Option<Held> {
    let (slot, handover) = match brain.duty() {
        Duty::Search { .. } => return None,
        Duty::Custody { slot, .. } => (slot, false),
        Duty::Handover { slot, .. } => (slot, true),
    };
    Some(Held {
        slot,
        pos: brain.perception().track(slot.track)?.est.pos(),
        handover,
    })
}

/// The report of the drone no longer flying that names the vehicle at `pos` `(GONE, seq)`, heard on tick 2.
fn named_by_the_gone(seq: u32, pos: Vec2) -> Message {
    Message {
        from: GONE,
        seq: 0,
        to: Dest::Broadcast,
        sent_tick: 1,
        payload: Payload::TrackReport(TrackReport {
            id: TrackId { origin: GONE, seq },
            state: [pos.e, pos.n, 0.0, 0.0],
            cov: linalg::diag([25.0, 25.0, 9.0, 9.0]),
            meas_tick: 1,
            source: GONE,
        }),
    }
}

/// What a run of a case found.
#[derive(Debug)]
struct Found {
    /// Over the 20 ticks before the heal: the duplicated vehicle-ticks. On its last tick: whether every vehicle's
    /// custodians were one of each side under two identities, and whether each pair's names were crossed between
    /// the sides, one side's name for its first vehicle being the other side's for its second, both ways.
    duplicated_before: u64,
    two_names_a_side_each: bool,
    names_crossed: bool,
    /// Over the ticks watched, from three rounds after the heal: the duplicated vehicle-ticks, and the fewest
    /// custodians any vehicle had on any of them.
    duplicated_after: u64,
    fewest_custodians: usize,
    /// From the heal's tick to the run's end, a row a tick: each vehicle's custodians.
    since_heal: Vec<Vec<usize>>,
}

/// One vehicle's duplicate custody from the heal on: how many ticks the duplicate open at the heal went on for, and
/// each later episode as (the ticks after the heal it began, its length in ticks).
fn duplicates_of(found: &Found, vehicle: usize) -> (usize, Vec<(usize, usize)>) {
    let duplicated: Vec<bool> = (found.since_heal.iter())
        .map(|custodians| custodians[vehicle] >= 2)
        .collect();
    let heals = duplicated.iter().take_while(|&&d| d).count();
    let mut later = Vec::new();
    let mut open: Option<usize> = None;
    for (tick, &d) in duplicated.iter().enumerate().skip(heals) {
        match (d, open) {
            (true, None) => open = Some(tick),
            (false, Some(began)) => {
                later.push((began, tick - began));
                open = None;
            }
            _ => {}
        }
    }
    if let Some(began) = open {
        later.push((began, duplicated.len() - began));
    }
    (heals, later)
}

/// The longest run of ticks on which the vehicle had no custodian, from three rounds after the heal.
fn longest_unheld(found: &Found, vehicle: usize) -> usize {
    let (mut longest, mut run) = (0, 0);
    for custodians in &found.since_heal[(HEAL_ROUNDS * ROUND) as usize..] {
        run = if custodians[vehicle] == 0 { run + 1 } else { 0 };
        longest = longest.max(run);
    }
    longest
}

fn run(case: &Case, custody: &CustodyParams) -> Found {
    let terrain = Terrain::from_heights("flat", 2, 2, 12_000.0, vec![GROUND_M; 4]).unwrap();
    let roads = RoadGraph::empty();
    let centre = Vec2::new(6000.0, 6000.0);
    let patrol = PatrolArea {
        center: centre,
        radius: 1000.0,
    };
    let grid = CellGrid::covering(12_000.0, 12_000.0, 400.0);
    let mission = MissionPublic::new(centre, patrol, Vec::new(), grid);
    let (params, sensor, tracking, search, radio) = (
        DroneParams::default(),
        SensorParams::default(),
        TrackingParams::default(),
        SearchParams::default(),
        RadioParams::default(),
    );
    assert_eq!(
        TrackingParams::ticks(custody.round_period_s, DT),
        ROUND,
        "a round is ten ticks"
    );
    let truth: Vec<VehicleTruth> = (case.vehicles.iter())
        .map(|&pos| VehicleTruth {
            pos,
            vel: Vec2::ZERO,
            in_area: true,
        })
        .collect();
    // No mission area: every vehicle has the one slot.
    let slots = vec![1u8; truth.len()];
    let mut brains: Vec<CustodyBrain> = (case.drones.iter())
        .map(|_| CustodyBrain::new(&mission.grid))
        .collect();
    let side_of = |id: NodeId| case.drones.iter().find(|d| d.id == id).unwrap().side;
    let mut sent: Vec<Message> = Vec::new();
    let mut out = Intents::default();
    let after = case.heal + HEAL_ROUNDS * ROUND;
    let end = after + case.watched * ROUND;
    let (mut before, mut watched) = (Evaluator::new(truth.len()), Evaluator::new(truth.len()));
    let mut scratch = IdentityScratch::default();
    let mut found = Found {
        duplicated_before: 0,
        two_names_a_side_each: false,
        names_crossed: false,
        duplicated_after: 0,
        fewest_custodians: usize::MAX,
        since_heal: Vec::new(),
    };
    for tick in 1..=end {
        // What was sent last tick, to each drone that hears its sender: its own side until the heal, every drone
        // from it.
        let healed = tick >= case.heal;
        let mut next = Vec::new();
        for (d, brain) in case.drones.iter().zip(&mut brains) {
            let mut inbox: Vec<Message> = (sent.iter())
                .filter(|m| m.from != d.id && (healed || side_of(m.from) == d.side))
                .cloned()
                .collect();
            let pair = &case.vehicles[2 * d.cluster..2 * d.cluster + 2];
            if case.crossed && tick == 2 {
                // The names the drone no longer flying left behind, on its tracks' first tick: one side heard it
                // name the pair one way round, and the other side the other.
                let first = 2 * d.cluster as u32;
                let (a, b) = if d.side { (1, 0) } else { (0, 1) };
                inbox.push(named_by_the_gone(first, pair[a]));
                inbox.push(named_by_the_gone(first + 1, pair[b]));
            }
            // Each drone sees the two vehicles of its cluster on every tick: where they are, or, in a noisy world,
            // with the error its covariance declares.
            let mut seen: Vec<Detection> = (pair.iter().enumerate())
                .map(|(k, &pos)| Detection {
                    tick,
                    pos: pos
                        + (case.noise).map_or(Vec2::ZERO, |key| error(key, d.id, tick, k as u64)),
                    cov: [[NOISE_M * NOISE_M, 0.0], [0.0, NOISE_M * NOISE_M]],
                })
                .collect();
            sort_detections(&mut seen);
            let view = LocalView {
                tick,
                dt: DT,
                id: d.id,
                nav: NavState {
                    pos: d.pos.with_up(GROUND_M + 250.0),
                    vel: Vec3::ZERO,
                },
                guarded: false,
                inbox: &inbox,
                observations: &seen,
                map: PublicMap {
                    terrain: &terrain,
                    roads: &roads,
                },
                mission: &mission,
                params: &params,
                sensor: &sensor,
                tracking: &tracking,
                search: &search,
                custody,
                radio: &radio,
                radio_observation: None,
                rng_key: AgentKey::derive(1, d.id),
            };
            out.clear();
            brain.decide(&view, &mut out);
            next.extend(out.outbox.drain(..).map(|o| {
                assert_eq!(o.to, Dest::Broadcast, "the custody brain broadcasts");
                Message {
                    from: d.id,
                    seq: 0,
                    to: o.to,
                    sent_tick: tick,
                    payload: o.payload,
                }
            }));
        }
        sent = next;
        let duties: Vec<Held> = brains.iter().filter_map(on_duty).collect();
        if (case.heal - 20..case.heal).contains(&tick) {
            before.identity(&mut scratch, &truth, &slots, &duties, ROUND);
        }
        // Each vehicle's custodians by the same definition: (side, the identity it holds the vehicle under).
        let custodians = |v: usize| -> Vec<(bool, TrackId)> {
            (case.drones.iter().zip(&brains))
                .filter_map(|(d, brain)| {
                    let held = on_duty(brain).filter(|h| !h.handover)?;
                    let nearest = (0..truth.len()).min_by(|&a, &b| {
                        let gap = |k: usize| (truth[k].pos - held.pos).norm();
                        gap(a).total_cmp(&gap(b))
                    })?;
                    let on = nearest == v && (truth[v].pos - held.pos).norm() <= 50.0;
                    on.then_some((d.side, held.slot.track))
                })
                .collect()
        };
        if tick + 1 == case.heal {
            found.two_names_a_side_each = (0..truth.len()).all(|v| {
                let c = custodians(v);
                c.len() == 2 && c[0].0 != c[1].0 && c[0].1 != c[1].1
            });
            // The name a side's custodian holds vehicle `v` under.
            let name = |v: usize, side: bool| {
                (custodians(v).into_iter().find(|c| c.0 == side)).map(|c| c.1)
            };
            found.names_crossed = (0..truth.len() / 2).all(|c| {
                let (first, second) = (2 * c, 2 * c + 1);
                name(first, false).is_some()
                    && name(first, false) == name(second, true)
                    && name(second, false).is_some()
                    && name(second, false) == name(first, true)
            });
        }
        if tick >= case.heal {
            let row = (0..truth.len()).map(|v| custodians(v).len()).collect();
            found.since_heal.push(row);
        }
        if tick >= after {
            watched.identity(&mut scratch, &truth, &slots, &duties, ROUND);
            let fewest = (0..truth.len()).map(|v| custodians(v).len()).min().unwrap();
            found.fewest_custodians = found.fewest_custodians.min(fewest);
        }
    }
    found.duplicated_before = before.summary(DT).identity.duplicate_custody.vehicle_ticks;
    let after = watched.summary(DT).identity;
    assert_eq!(after.ticks, case.watched * ROUND + 1);
    found.duplicated_after = after.duplicate_custody.vehicle_ticks;
    found
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(256))]

    /// The spec's row: each side names the pair for itself.
    #[test]
    fn after_a_heal_no_vehicle_is_duplicated_within_three_allocation_rounds(case in case(25.0..45.0, false, false)) {
        let found = run(&case, &CustodyParams::default());
        // The premise: at the heal every vehicle is duplicated, by one custodian of each side under two names, and
        // has been on each of the 20 ticks before it. No name is on two vehicles.
        prop_assert!(found.two_names_a_side_each && !found.names_crossed, "{:?}", found);
        prop_assert_eq!(found.duplicated_before, 20 * case.vehicles.len() as u64, "{:?}", found);
        // Three rounds on, and for ten more, no vehicle is duplicated on any tick, and none has lost its custodian.
        prop_assert_eq!(found.duplicated_after, 0, "{:?}", found);
        prop_assert_eq!(found.fewest_custodians, 1, "{:?}", found);
    }

    /// The sides hold each pair's names crossed, the pair 21 m to 150 m apart: the worlds that need claims read by
    /// position. Read by name, a claim on one vehicle lands on the other's slot. The lower end is the rule's, as
    /// found at the constants the code has: on worlds drawn once the property fails in pairs up to 20.6 m apart and
    /// holds in every pair from 20.7 m, and to 250 m, the farthest tried.
    #[test]
    fn after_a_heal_of_crossed_names_no_vehicle_is_duplicated_within_three_rounds(case in case(21.0..150.0, true, false)) {
        let found = run(&case, &CustodyParams::default());
        // The premise: every vehicle is duplicated at the heal as above, and each pair's two names are each on both
        // of its vehicles, one at each side.
        prop_assert!(found.two_names_a_side_each && found.names_crossed, "{:?}", found);
        prop_assert_eq!(found.duplicated_before, 20 * case.vehicles.len() as u64, "{:?}", found);
        prop_assert_eq!(found.duplicated_after, 0, "{:?}", found);
        prop_assert_eq!(found.fewest_custodians, 1, "{:?}", found);
    }
}

/// The spec's row with noise: every detection carries the error its covariance declares, 5 m an axis, drawn afresh
/// for each drone, tick and vehicle. So each drone's estimate of a vehicle is its own, a claim's position is some
/// metres from its reader's estimate, and a bid moves from round to round with the estimate it is made from. The
/// worlds are 256 of the first family (each side names the pair for itself, 25 m to 45 m apart), drawn once, and
/// each is watched for 40 rounds after the heal's three, not ten.
///
/// What holds as it does with exact detections: every vehicle is duplicated at the heal, and its duplicate ends
/// within three rounds. In the ten rounds after them, the row's own window, no vehicle is duplicated on any tick.
///
/// What does not, and the tolerance as found on these worlds: over the 40 rounds, seven later episodes of
/// duplicate custody in three of the 256 worlds, 81 vehicle-ticks in all, the longest 30 ticks, the first of them
/// 236 ticks after the heal; and no vehicle without a custodian on any tick. Five of the seven are in one world,
/// its pair 25.6 m apart, which is where the tracker begins to lose a pair. They are new duplicates and not the
/// heal's: a custodian is outbid by a bid that moved, and holds on for up to three rounds before it yields.
///
/// They are not the rule's doing. The same 256 worlds, run on the code as it was before claims carried position
/// (`d6ce1ee`, claims read by name), give seven episodes too, six of them these on the same ticks. The seventh, in
/// the world at 25.6 m, began 15 ticks later there and lasted 6 ticks where it lasts 30 here, and one vehicle went
/// 3 ticks with no custodian there. (At a claimant's error of 20 m, the spec's proposal, all seven and the 3 ticks
/// were the same as by name, tick for tick.) What reading by position changes here is how soon the heal's own
/// duplicate ends: within one round on 724 of the 812 vehicles, against 529 read by name.
#[test]
fn with_noise_on_every_detection_the_heals_duplicate_ends_within_three_rounds() {
    const WATCHED: u64 = 40;
    let custody = CustodyParams::default();
    let (mut vehicles, mut worlds_with_later, mut unheld) = (0, 0, 0);
    let mut later: Vec<(usize, usize)> = Vec::new();
    for mut case in drawn_once(case(25.0..45.0, false, true), 256) {
        case.watched = WATCHED;
        let found = run(&case, &custody);
        // The premise, as in the exact worlds: at the heal every vehicle is duplicated, by one custodian of each
        // side under two names, and has been on each of the 20 ticks before it.
        assert!(
            found.two_names_a_side_each && !found.names_crossed,
            "{case:?}: {found:?}"
        );
        assert_eq!(found.duplicated_before, 20 * case.vehicles.len() as u64);
        assert_eq!(
            found.since_heal.len() as u64,
            (HEAL_ROUNDS + WATCHED) * ROUND + 1
        );
        let before = later.len();
        for v in 0..case.vehicles.len() {
            let (heals, after) = duplicates_of(&found, v);
            assert!(
                heals as u64 <= HEAL_ROUNDS * ROUND,
                "the heal's duplicate went on for {heals} ticks: {case:?}"
            );
            later.extend(after);
            unheld = unheld.max(longest_unheld(&found, v));
            vehicles += 1;
        }
        worlds_with_later += usize::from(later.len() > before);
    }
    assert_eq!(vehicles, 812);
    // The row's own window: nothing in the ten rounds after the three.
    let window = ((HEAL_ROUNDS + WATCHED_ROUNDS) * ROUND) as usize;
    assert!(later.iter().all(|&(began, _)| began > window), "{later:?}");
    // The tolerance over the 40 rounds, as found.
    let ticks: usize = later.iter().map(|&(_, length)| length).sum();
    let longest = later.iter().map(|&(_, length)| length).max().unwrap_or(0);
    assert!(
        later.len() <= 7 && worlds_with_later <= 3 && ticks <= 81 && longest <= 30,
        "{} later episodes in {worlds_with_later} worlds, {ticks} ticks, the longest {longest}: {later:?}",
        later.len()
    );
    assert_eq!(unheld, 0, "a vehicle went {unheld} ticks with no custodian");
    // The premise of the tolerance: noise does bring later duplicates on these worlds, so the bounds are read.
    assert!(!later.is_empty());
}

/// One cluster: a pair `apart` metres apart along the east axis, drones 3 and 1 on one side and 4 and 2 on the other.
fn one_pair(apart: f64, crossed: bool) -> Case {
    let centre = Vec2::new(3000.0, 3000.0);
    let half = Vec2::new(apart / 2.0, 0.0);
    let hover = [
        (3, Vec2::new(330.0, 20.0), false),
        (1, Vec2::new(-40.0, 350.0), false),
        (4, Vec2::new(-310.0, -90.0), true),
        (2, Vec2::new(60.0, -380.0), true),
    ];
    let mut drones: Vec<Drone> = (hover.iter())
        .map(|&(id, offset, side)| Drone {
            id,
            pos: centre + offset,
            cluster: 0,
            side,
        })
        .collect();
    drones.sort_by_key(|d| d.id);
    Case {
        vehicles: vec![centre - half, centre + half],
        drones,
        heal: 160,
        crossed,
        noise: None,
        watched: WATCHED_ROUNDS,
    }
}

/// One world of the spec's row, written out: a pair 30 m apart. Each side holds both vehicles before the heal, so each
/// is duplicated on each of the 20 ticks before it; three rounds after it neither is, and each has its one custodian.
#[test]
fn one_pair_held_by_two_sides_is_held_once_three_rounds_after_the_heal() {
    let found = run(&one_pair(30.0, false), &CustodyParams::default());
    assert!(
        found.two_names_a_side_each && !found.names_crossed,
        "{found:?}"
    );
    assert_eq!(
        (found.duplicated_before, found.duplicated_after),
        (40, 0),
        "{found:?}"
    );
    assert_eq!(found.fewest_custodians, 1);
}

/// The rule's limit between vehicles close together, at the constants the code has (a claimant's error of 10 m, 4.0
/// for another identity, gate 18.42), and beside it at the M2 spec's proposal (20 m), written out.
///
/// A pair's names are crossed between the sides. A claim on one vehicle bears the name the reader holds the other
/// vehicle under: d² to that track is the pair's separation squared over σ_c² and the track's own variance, and the
/// claim's own vehicle's track costs 4.0 for bearing another name. So under about twice σ_c the name wins, each
/// claim is read onto the other vehicle's slot, as reading by name read it, and in this world the two contests are
/// won crosswise: one vehicle keeps two custodians and the other is left with none, for as long as the names stay
/// crossed. With no cost for another identity the position decides, and the heal ends as it should.
///
/// At the code's constants that is a pair 20 m apart, and at 21.5 m the position decides. At the spec's proposal it
/// was a pair 30 m apart, which the code's constants heal: the tuning moved the limit from about 40 m to 20.7 m.
#[test]
fn at_20_m_a_claims_own_name_outweighs_its_position_unless_a_name_costs_nothing() {
    let tuned = CustodyParams::default();
    assert_eq!(
        (tuned.claim_sigma_m, tuned.claim_mismatch, tuned.claim_gate),
        (10.0, 4.0, 18.42),
        "the limit is pinned at the constants the code has"
    );
    let proposed = CustodyParams {
        claim_sigma_m: 20.0,
        ..tuned.clone()
    };
    let by_position_alone = CustodyParams {
        claim_mismatch: 0.0,
        ..tuned.clone()
    };
    for (apart, custody, duplicated, fewest) in [
        (20.0, &tuned, true, 0),
        (20.0, &by_position_alone, false, 1),
        (21.5, &tuned, false, 1),
        (30.0, &tuned, false, 1),
        (30.0, &proposed, true, 0),
        (60.0, &proposed, false, 1),
    ] {
        let found = run(&one_pair(apart, true), custody);
        let case = format!(
            "{apart} m, error {} m, mismatch {}: {found:?}",
            custody.claim_sigma_m, custody.claim_mismatch
        );
        // The premise, in each: every vehicle duplicated at the heal, and the pair's names crossed.
        assert!(found.two_names_a_side_each && found.names_crossed, "{case}");
        assert_eq!(found.duplicated_before, 40, "{case}");
        assert_eq!(found.duplicated_after > 0, duplicated, "{case}");
        assert_eq!(found.fewest_custodians, fewest, "{case}");
        if duplicated {
            // Not a hand-over in progress: one vehicle is duplicated on every tick watched.
            assert_eq!(found.duplicated_after, WATCHED_ROUNDS * ROUND + 1, "{case}");
        }
    }
}

/// What a family of worlds drawn once did after the heal: how many of them were duplicated at the heal as the
/// premise has it, how many of their vehicles there were, the longest the heal's own duplicate went on for on any of
/// them, each later episode as (the ticks after the heal it began, its length), the worlds with one, and the longest
/// any vehicle went with no custodian.
#[derive(Debug, Default)]
struct Family {
    premise: usize,
    vehicles: usize,
    heals_within: usize,
    later: Vec<(usize, usize)>,
    worlds_with_later: usize,
    unheld: usize,
}

/// 256 worlds drawn once, the pairs `apart` metres apart, with noise on every detection, at the code's constants.
/// A world that noise kept from the premise (every vehicle duplicated at the heal, one custodian a side under two
/// names, crossed or not as asked) is left out of the rest.
fn noisy_family(apart: std::ops::Range<f64>, crossed: bool) -> Family {
    let custody = CustodyParams::default();
    let mut family = Family::default();
    for case in drawn_once(case(apart, crossed, true), 256) {
        let found = run(&case, &custody);
        let premise = found.two_names_a_side_each
            && found.names_crossed == crossed
            && found.duplicated_before == 20 * case.vehicles.len() as u64;
        if !premise {
            continue;
        }
        family.premise += 1;
        let before = family.later.len();
        for v in 0..case.vehicles.len() {
            let (heals, later) = duplicates_of(&found, v);
            family.vehicles += 1;
            family.heals_within = family.heals_within.max(heals);
            family.later.extend(later);
            family.unheld = family.unheld.max(longest_unheld(&found, v));
        }
        family.worlds_with_later += usize::from(family.later.len() > before);
    }
    family
}

/// Crossed names with noise: every detection carries the error its covariance declares, 5 m an axis, so a claim's
/// position and its reader's estimate of the same vehicle differ by some metres, and the room between the right
/// track and the track of the claim's own name is that much less. Worlds drawn once, at the constants the code has,
/// watched for the row's ten rounds after the heal's three.
///
/// From 35 m to 150 m the row holds as it does with exact detections: in the 255 of 256 worlds that noise left
/// duplicated at the heal as the premise has it, the heal's duplicate ends within three rounds on each of the 760
/// vehicles, none is duplicated in the ten rounds after, and none is left with no custodian.
///
/// From 25 m to 35 m the heal's duplicate still ends within three rounds on every vehicle, and then the names go on
/// crossing claims: as found, 28 later episodes in 22 of the 255 worlds, none longer than a round, and a vehicle
/// with no custodian for up to 5 ticks. This is the rule's limit and not the auction's noise: the same worlds with
/// each side's own names have no later episode. Nearer than 25 m it is most worlds (577 episodes in 218 of 245 at
/// 23 m to 25 m), where with exact detections the rule heals every pair from 20.7 m.
#[test]
fn with_noise_crossed_names_heal_from_35_m_and_cross_claims_nearer() {
    let three_rounds = (HEAL_ROUNDS * ROUND) as usize;
    let far = noisy_family(35.0..150.0, true);
    assert_eq!((far.premise, far.vehicles), (255, 760), "{far:?}");
    assert!(far.heals_within <= three_rounds, "{far:?}");
    assert!(far.later.is_empty() && far.unheld == 0, "{far:?}");

    let near = noisy_family(25.0..35.0, true);
    assert_eq!((near.premise, near.vehicles), (255, 760), "{near:?}");
    assert!(near.heals_within <= three_rounds, "{near:?}");
    let longest = near.later.iter().map(|&(_, length)| length).max();
    // The tolerance as found, and its premise: the names do go on crossing claims here.
    assert!(
        !near.later.is_empty() && near.later.len() <= 28 && near.worlds_with_later <= 22,
        "{near:?}"
    );
    assert!(
        longest <= Some(ROUND as usize) && near.unheld <= 5,
        "{near:?}"
    );
    // The same worlds with each side's own names: nothing after the heal.
    let own = noisy_family(25.0..35.0, false);
    assert_eq!(own.premise, 256, "{own:?}");
    assert!(own.heals_within <= three_rounds, "{own:?}");
    assert!(own.later.is_empty() && own.unheld == 0, "{own:?}");
}
