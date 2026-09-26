//! Search (spec §6.4): coverage grid, gossip merge and search-cell choice.

mod common;

use common::{GROUND_M, World, drone_view, world};
use skein_autonomy::search::{Coverage, best_cells, cell_of};
use skein_model::geom::Vec2;
use skein_model::mission::{CellGrid, MissionArea};
use skein_model::terrain::Terrain;
use skein_model::view::{Alternative, MissionPublic};

const HERE: Vec2 = Vec2::new(1550.0, 1550.0);

fn cell(w: &World, p: Vec2) -> u32 {
    w.mission.grid.cell_at(p).unwrap()
}

#[test]
fn gossip_merges_by_maximum_in_any_order() {
    let grid = CellGrid::covering(1000.0, 1000.0, 100.0);
    let mut a = Coverage::new(&grid);
    a.merge(50, &[1, 2]);
    a.merge(30, &[2, 3]);
    let mut b = Coverage::new(&grid);
    b.merge(30, &[2, 3]);
    b.merge(50, &[1, 2]);
    b.merge(50, &[1, 2]);
    assert_eq!(a, b);
    assert_eq!(
        (a.seen(1), a.seen(2), a.seen(3), a.seen(4)),
        (50, 50, 30, 0)
    );
    // Cells outside the grid are ignored.
    a.merge(60, &[10_000]);
    assert_eq!(a.seen(10_000), 0);
}

#[test]
fn a_drone_covers_its_footprint_in_two_interleaved_halves() {
    let w = world();
    let mut c = Coverage::new(&w.mission.grid);
    let (mut first, mut second) = (Vec::new(), Vec::new());
    c.observe(&drone_view(&w, 10, 1, HERE, &[], &[]), 0, &mut first);
    c.observe(&drone_view(&w, 20, 1, HERE, &[], &[]), 1, &mut second);
    let mut all = Vec::new();
    w.mission
        .grid
        .cells_within(HERE, w.search.footprint_m, &mut all);
    // On flat ground every footprint cell is observed, half on each update.
    assert_eq!(first.len() + second.len(), all.len());
    assert!(
        first.len().abs_diff(second.len()) * 10 <= all.len(),
        "{} vs {}",
        first.len(),
        second.len()
    );
    assert!(first.iter().all(|&k| c.seen(k) == 10));
    assert!(second.iter().all(|&k| c.seen(k) == 20));
    assert_eq!(c.seen(cell(&w, Vec2::new(2500.0, 2500.0))), 0);
}

#[test]
fn terrain_hides_cells_behind_a_wall() {
    let mut w = world();
    // A wall 600 m high along e = 1800–1830 m.
    let mut h = vec![GROUND_M; 301 * 301];
    for r in 0..301 {
        for c in 180..=183 {
            h[r * 301 + c] = GROUND_M + 600.0;
        }
    }
    w.terrain = Terrain::from_heights("wall", 301, 301, 10.0, h).unwrap();
    let mut c = Coverage::new(&w.mission.grid);
    let mut seen = Vec::new();
    for update in 0..2 {
        c.observe(
            &drone_view(&w, 10 + update, 1, HERE, &[], &[]),
            update,
            &mut seen,
        );
    }
    assert!(c.seen(cell(&w, Vec2::new(1450.0, 1550.0))) > 0);
    assert_eq!(c.seen(cell(&w, Vec2::new(1950.0, 1550.0))), 0);
}

fn search_cell(alt: &Alternative) -> u32 {
    cell_of(alt).unwrap()
}

#[test]
fn unseen_cells_come_first_then_stale_ones_then_near_ones() {
    let w = world();
    let grid = w.mission.grid;
    let far = cell(&w, Vec2::new(250.0, 250.0));
    let near = cell(&w, Vec2::new(1750.0, 1550.0));
    // At tick 3000 every cell was seen 10 s ago, except a far cell never seen and a near cell
    // last seen 100 s ago.
    let mut c = Coverage::new(&grid);
    let rest: Vec<u32> = (0..grid.len() as u32)
        .filter(|&k| k != far && k != near)
        .collect();
    c.merge(2900, &rest);
    c.merge(2000, &[near]);
    let v = drone_view(&w, 3000, 1, HERE, &[], &[]);
    let (best, _) = best_cells(&v, &v.mission.search_cells, &c, &[], None);
    assert_eq!(search_cell(&best[0]), far, "never observed: urgency 1");
    assert_eq!(search_cell(&best[1]), near, "then the stalest");
    match best[0] {
        Alternative::Search {
            staleness_s,
            penalty,
            ..
        } => assert_eq!((staleness_s, penalty), (None, 1.0)),
        Alternative::Hold { .. } => unreachable!(),
    }
    // With equal staleness everywhere, the nearest cell wins.
    let mut fresh = Coverage::new(&grid);
    fresh.merge(2900, &(0..grid.len() as u32).collect::<Vec<_>>());
    let (best, _) = best_cells(&v, &v.mission.search_cells, &fresh, &[], None);
    assert_eq!(search_cell(&best[0]), cell(&w, HERE));
}

#[test]
fn teammates_goals_and_area_priorities_steer_the_choice() {
    let mut w = world();
    let grid = w.mission.grid;
    let c = Coverage::new(&grid);
    let v = drone_view(&w, 100, 1, HERE, &[], &[]);
    let (alone, _) = best_cells(&v, &v.mission.search_cells, &c, &[], None);
    let first = search_cell(&alone[0]);
    // A teammate announces that cell: the choice moves out of its penalty radius.
    let (shared, current) = best_cells(
        &v,
        &v.mission.search_cells,
        &c,
        &[grid.center(first)],
        Some(first),
    );
    let second = search_cell(&shared[0]);
    assert!((grid.center(second) - grid.center(first)).norm() > w.search.teammate_radius_m);
    match current.unwrap() {
        Alternative::Search { penalty, .. } => assert_eq!(penalty, w.search.teammate_factor),
        Alternative::Hold { .. } => unreachable!(),
    }
    // A priority-3 area 1 km away outweighs the plain cells next to the drone.
    let hot = MissionArea {
        name: "hot".into(),
        priority: 3.0,
        polygon: vec![
            Vec2::new(2500.0, 2500.0),
            Vec2::new(2700.0, 2500.0),
            Vec2::new(2700.0, 2700.0),
            Vec2::new(2500.0, 2700.0),
        ],
    };
    let plain = MissionArea {
        name: "plain".into(),
        priority: 1.0,
        polygon: vec![
            Vec2::new(0.0, 0.0),
            Vec2::new(3000.0, 0.0),
            Vec2::new(3000.0, 3000.0),
            Vec2::new(0.0, 3000.0),
        ],
    };
    w.mission = MissionPublic::new(
        w.mission.ground_station,
        w.mission.initial_patrol,
        vec![plain, hot],
        grid,
    );
    let v = drone_view(&w, 100, 1, HERE, &[], &[]);
    let (best, _) = best_cells(&v, &v.mission.search_cells, &c, &[], None);
    let chosen = grid.center(search_cell(&best[0]));
    assert!(chosen.e > 2500.0 && chosen.n > 2500.0, "{chosen:?}");
}
