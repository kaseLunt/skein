//! Heal convergence (M2 spec §13): after a heal, no vehicle is duplicated within three allocation rounds, on random
//! static worlds with near-coincident vehicles.
//!
//! The world: one or two clusters, each a pair of vehicles standing 25 m to 45 m apart, with four drones hovering
//! 300 m to 400 m from the pair. Nothing moves, so every bid is still. The drones of a cluster are two sides of a
//! partition, two a side: until the heal a drone hears its own side alone. Each side finds both vehicles, names them
//! with identities of its own, and gives each a custodian, so that at the heal every vehicle has two custodians under
//! two names (the M2 spec's §5.1: "a partition creates collisions by construction, because each side names new tracks
//! by itself"). From the heal every drone hears every other.
//!
//! The property is duplicate custody's as the evaluator counts it (`Evaluator::identity`, the spec's definition): a
//! custodian's duty is custody of a slot of a track it holds, whose estimate stands for the vehicle, and a vehicle is
//! duplicated on a tick when two of its custodians share a slot index. From three rounds after the heal, for ten
//! rounds more, no vehicle is duplicated on any tick, and every vehicle still has its custodian.
//!
//! The drones are the custody brain itself, driven through `decide`. They do not fly: a drone hovers where the world
//! put it, at a range of its cluster from which its bids on the two vehicles are near enough alike that the drone a
//! heal frees can outbid no custodian. So the only custody to settle is the heal's, which is what the row gates. A
//! world of drones in flight goes on trading slots as they move, each trade two custodians for less than a round, and
//! the tuning cells are where that is read (`docs/perf/identity/tuning.json`).

use proptest::prelude::*;
use skein_autonomy::{CustodyBrain, DroneAutonomy, Duty};
use skein_engine::evaluator::{Evaluator, IdentityScratch, VehicleTruth};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::CellGrid;
use skein_model::msg::{Dest, Held, Message, NodeId, PatrolArea, TrackId};
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::radio::RadioParams;
use skein_model::rng::AgentKey;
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

/// A drone of the world: its id, where it hovers, the cluster it watches and its side of the partition.
#[derive(Clone, Copy, Debug)]
struct Drone {
    id: NodeId,
    pos: Vec2,
    cluster: usize,
    side: bool,
}

/// A static world: the vehicles, two to a cluster, the drones, and the tick of the first delivery across the sides.
#[derive(Clone, Debug)]
struct Case {
    vehicles: Vec<Vec2>,
    drones: Vec<Drone>,
    heal: u64,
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

fn cluster() -> impl Strategy<Value = ClusterDraw> {
    let direction = || (-1.0f64..1.0, -1.0f64..1.0);
    (
        25.0f64..45.0,
        direction(),
        proptest::array::uniform4((direction(), 300.0f64..400.0)),
    )
}

fn case() -> impl Strategy<Value = Case> {
    (1usize..=2)
        .prop_flat_map(|clusters| {
            (
                proptest::collection::vec(cluster(), clusters),
                Just((1..=4 * clusters as NodeId).collect::<Vec<NodeId>>()).prop_shuffle(),
                150u64..170,
            )
        })
        .prop_map(|(clusters, ids, heal)| {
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
            }
        })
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

/// What a run of a case found.
#[derive(Debug)]
struct Found {
    /// Over the 20 ticks before the heal: the duplicated vehicle-ticks, and whether on its last tick every vehicle's
    /// custodians were one of each side under two identities.
    duplicated_before: u64,
    two_names_a_side_each: bool,
    /// Over the ticks watched, from three rounds after the heal: the duplicated vehicle-ticks, and the fewest
    /// custodians any vehicle had on any of them.
    duplicated_after: u64,
    fewest_custodians: usize,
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
    let end = after + WATCHED_ROUNDS * ROUND;
    let (mut before, mut watched) = (Evaluator::new(truth.len()), Evaluator::new(truth.len()));
    let mut scratch = IdentityScratch::default();
    let mut found = Found {
        duplicated_before: 0,
        two_names_a_side_each: false,
        duplicated_after: 0,
        fewest_custodians: usize::MAX,
    };
    for tick in 1..=end {
        // What was sent last tick, to each drone that hears its sender: its own side until the heal, every drone
        // from it.
        let healed = tick >= case.heal;
        let mut next = Vec::new();
        for (d, brain) in case.drones.iter().zip(&mut brains) {
            let inbox: Vec<Message> = (sent.iter())
                .filter(|m| m.from != d.id && (healed || side_of(m.from) == d.side))
                .cloned()
                .collect();
            // Each drone sees the two vehicles of its cluster on every tick, where they are.
            let mut seen: Vec<Detection> = (case.vehicles[2 * d.cluster..2 * d.cluster + 2].iter())
                .map(|&pos| Detection {
                    tick,
                    pos,
                    cov: [[25.0, 0.0], [0.0, 25.0]],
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
        }
        if tick >= after {
            watched.identity(&mut scratch, &truth, &slots, &duties, ROUND);
            let fewest = (0..truth.len()).map(|v| custodians(v).len()).min().unwrap();
            found.fewest_custodians = found.fewest_custodians.min(fewest);
        }
    }
    found.duplicated_before = before.summary(DT).identity.duplicate_custody.vehicle_ticks;
    let after = watched.summary(DT).identity;
    assert_eq!(after.ticks, WATCHED_ROUNDS * ROUND + 1);
    found.duplicated_after = after.duplicate_custody.vehicle_ticks;
    found
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(256))]

    #[test]
    fn after_a_heal_no_vehicle_is_duplicated_within_three_allocation_rounds(case in case()) {
        let found = run(&case, &CustodyParams::default());
        // The premise: at the heal every vehicle is duplicated, by one custodian of each side under two names, and
        // has been on each of the 20 ticks before it.
        prop_assert!(found.two_names_a_side_each, "{:?}", found);
        prop_assert_eq!(found.duplicated_before, 20 * case.vehicles.len() as u64, "{:?}", found);
        // Three rounds on, and for ten more, no vehicle is duplicated on any tick, and none has lost its custodian.
        prop_assert_eq!(found.duplicated_after, 0, "{:?}", found);
        prop_assert_eq!(found.fewest_custodians, 1, "{:?}", found);
    }
}

/// One world of the property's, written out: a pair 30 m apart, drones 3 and 1 on one side and 4 and 2 on the other.
/// Each side holds both vehicles before the heal, so each is duplicated on each of the 20 ticks before it; three rounds
/// after it neither is, and each has its one custodian.
#[test]
fn one_pair_held_by_two_sides_is_held_once_three_rounds_after_the_heal() {
    let pair = |centre: Vec2| [centre - Vec2::new(15.0, 0.0), centre + Vec2::new(15.0, 0.0)];
    let centre = Vec2::new(3000.0, 3000.0);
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
    let case = Case {
        vehicles: pair(centre).to_vec(),
        drones,
        heal: 160,
    };
    let by_position = run(&case, &CustodyParams::default());
    assert!(by_position.two_names_a_side_each, "{by_position:?}");
    assert_eq!(
        (by_position.duplicated_before, by_position.duplicated_after),
        (40, 0),
        "{by_position:?}"
    );
    assert_eq!(by_position.fewest_custodians, 1);
}
