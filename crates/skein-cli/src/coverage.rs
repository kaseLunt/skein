//! `skein coverage-map` (M2 spec §17 item 1): where the station reaches before and after its mast, and
//! where drones reach each other, by the model's own loss (§3.2). Far Valleys is designed from it.

use serde::Serialize;
use skein_engine::ScenarioBundle;
use skein_model::geom::Vec2;
use skein_model::msg::GROUND_STATION;
use skein_model::radio::{self, RadioParams};

/// The map's cells, m: the tile at the center of each whole cell (`cell_centers`), as `station_coverage` samples it.
pub const COVERAGE_CELL_M: f64 = 100.0;
/// The lattice two areas are sampled on for drone-to-drone links, m.
pub const PAIR_STEP_M: f64 = 200.0;

/// The margin, dB, by which a link must clear its budget to count as closed in the design: the radio's own hysteresis
/// (§3.4, `RadioParams::hysteresis_db`, 2 dB by default), so a closed link does not toggle with its refresh. That
/// reads reach; a shadow or no-bridge claim is read at −h instead, because a link in [−h, +h) stays up once it is up
/// (docs/perf/m2a-ui/far-valleys-design.md, "Why one margin cannot serve the whole rule").
pub fn reach_margin_db(r: &RadioParams) -> f64 {
    r.hysteresis_db
}

#[derive(Debug, Serialize)]
pub struct CoverageMap {
    pub scenario: String,
    pub station: Vec2,
    /// The station's antenna before and after the mast, m above the ground.
    pub antenna_m: [f64; 2],
    /// The margin, dB, a link had to clear to count as closed in this map (the command passes `reach_margin_db`).
    pub margin_db: f64,
    /// The drones' search altitude, m AGL, and their transmit power, dBm, from which both drone budgets the map reads
    /// start (drone to station, `l_max_db(1, GROUND_STATION)`, and drone to drone, `l_max_db(1, 2)`).
    pub search_agl: f64,
    pub drone_tx_dbm: f64,
    pub cell_m: f64,
    pub cols: u32,
    pub rows: u32,
    pub layers: Vec<CoverageLayer>,
    pub areas: Vec<AreaReach>,
    pub pairs: Vec<AreaPair>,
}

/// The station link at one drone altitude.
#[derive(Debug, Serialize)]
pub struct CoverageLayer {
    pub agl_m: f64,
    /// The share of cells whose drone-to-station link closes (the map's margin to spare) before and
    /// after the mast, and the share closed only after it: the mast's gain region.
    pub base_share: f64,
    pub mast_share: f64,
    pub gain_share: f64,
    /// With `--cells true`: each cell's margin, dB (`L_max − L`, positive closed), to 0.1 dB, row-major from
    /// the tile's south-west; empty otherwise.
    pub base_db: Vec<f32>,
    pub mast_db: Vec<f32>,
}

/// The station link over one area's whole cells at one altitude.
#[derive(Debug, Serialize)]
pub struct AreaReach {
    pub area: String,
    pub agl_m: f64,
    pub cells: u32,
    pub base_share: f64,
    pub mast_share: f64,
}

/// Drone-to-drone links between two areas at one altitude: the share of lattice pairs whose two-way
/// link closes (the map's margin to spare). A no-bridge claim reads it at −h, not +h: a pair in [−h, +h) stays linked
/// once it is up (docs/perf/m2a-ui/far-valleys-design.md).
#[derive(Debug, Serialize)]
pub struct AreaPair {
    pub a: String,
    pub b: String,
    pub agl_m: f64,
    pub samples: u32,
    pub linked_share: f64,
}

/// The altitudes the scenario's drones fly: its search height and its observation tiers, ascending, once each.
fn altitudes(b: &ScenarioBundle) -> Vec<f64> {
    let d = &b.scenario.drone;
    let mut out: Vec<f64> = std::iter::once(d.search_agl)
        .chain(d.observation_agl)
        .collect();
    out.sort_by(f64::total_cmp);
    out.dedup();
    out
}

/// The tile's whole `COVERAGE_CELL_M` cells: columns, rows and the cells' centers, row-major from the south-west, each
/// center standing for its own cell. `coverage_map` and `station_coverage` (M2 §3.3's table) sample these alone.
pub fn cell_centers(b: &ScenarioBundle) -> (u32, u32, Vec<Vec2>) {
    let t = &b.terrain;
    let (cols, rows) = (
        (t.width_m() / COVERAGE_CELL_M) as u32,
        (t.depth_m() / COVERAGE_CELL_M) as u32,
    );
    let center = |i: u32| f64::from(i) * COVERAGE_CELL_M + COVERAGE_CELL_M / 2.0;
    let grid = (0..rows)
        .flat_map(|row| (0..cols).map(move |col| Vec2::new(center(col), center(row))))
        .collect();
    (cols, rows, grid)
}

/// The margin, dB, by which the drone at `p`, `agl` m up, reaches the station antenna `at` m up, by the
/// weaker direction (drone to station): positive closes, 0 dB the budget exactly. The one station-link rule:
/// `coverage_map` and `station_coverage` both read it.
pub fn station_margin(b: &ScenarioBundle, r: &RadioParams, p: Vec2, agl: f64, at: f64) -> f64 {
    let t = &b.terrain;
    let gs = b.scenario.ground_station;
    let drone = p.with_up(t.height_at(p) + agl);
    let station = gs.with_up(t.height_at(gs) + at);
    r.l_max_db(1, GROUND_STATION) - radio::link_loss_db(t, drone, station, r)
}

/// The map of `b`'s station, mast and areas (`CoverageMap`), a link counting as closed with `margin_db`
/// to spare (the CLI passes `reach_margin_db`, the radio's hysteresis; `station_coverage`'s table is the 0 dB
/// map); `cells` keeps every cell's margins.
pub fn coverage_map(b: &ScenarioBundle, cells: bool, margin_db: f64) -> CoverageMap {
    let (t, r) = (&b.terrain, &b.scenario.radio);
    let sc = &b.scenario;
    let base = r.station_antenna_m;
    let mast = sc.mast.map_or(base, |m| m.height_m);
    let (cols, rows, grid) = cell_centers(b);
    let share = |n: usize, of: usize| if of == 0 { 0.0 } else { n as f64 / of as f64 };
    let (mut layers, mut areas, mut pairs) = (Vec::new(), Vec::new(), Vec::new());
    for agl in altitudes(b) {
        let base_db: Vec<f64> = grid
            .iter()
            .map(|&p| station_margin(b, r, p, agl, base))
            .collect();
        let mast_db: Vec<f64> = grid
            .iter()
            .map(|&p| station_margin(b, r, p, agl, mast))
            .collect();
        let closed = |m: f64| m >= margin_db;
        let n = grid.len();
        layers.push(CoverageLayer {
            agl_m: agl,
            base_share: share(base_db.iter().filter(|&&m| closed(m)).count(), n),
            mast_share: share(mast_db.iter().filter(|&&m| closed(m)).count(), n),
            gain_share: share(
                base_db
                    .iter()
                    .zip(&mast_db)
                    .filter(|&(&a, &m)| !closed(a) && closed(m))
                    .count(),
                n,
            ),
            base_db: if cells {
                base_db
                    .iter()
                    .map(|&m| ((m * 10.0).round() / 10.0) as f32)
                    .collect()
            } else {
                Vec::new()
            },
            mast_db: if cells {
                mast_db
                    .iter()
                    .map(|&m| ((m * 10.0).round() / 10.0) as f32)
                    .collect()
            } else {
                Vec::new()
            },
        });
        for area in &sc.areas {
            let inside: Vec<usize> = (0..n).filter(|&k| area.contains(grid[k])).collect();
            areas.push(AreaReach {
                area: area.name.clone(),
                agl_m: agl,
                cells: inside.len() as u32,
                base_share: share(
                    inside.iter().filter(|&&k| closed(base_db[k])).count(),
                    inside.len(),
                ),
                mast_share: share(
                    inside.iter().filter(|&&k| closed(mast_db[k])).count(),
                    inside.len(),
                ),
            });
        }
        let lattice = |a: &skein_model::mission::MissionArea| -> Vec<Vec2> {
            let steps = |len: f64| (len / PAIR_STEP_M) as u32;
            (0..steps(t.depth_m()))
                .flat_map(|j| {
                    (0..steps(t.width_m())).map(move |i| {
                        Vec2::new(
                            (f64::from(i) + 0.5) * PAIR_STEP_M,
                            (f64::from(j) + 0.5) * PAIR_STEP_M,
                        )
                    })
                })
                .filter(|&p| a.contains(p))
                .collect()
        };
        for (i, a) in sc.areas.iter().enumerate() {
            for bb in &sc.areas[i + 1..] {
                let (pa, pb) = (lattice(a), lattice(bb));
                let up = |p: Vec2| p.with_up(t.height_at(p) + agl);
                let linked = pa
                    .iter()
                    .flat_map(|&p| pb.iter().map(move |&q| (p, q)))
                    .filter(|&(p, q)| {
                        r.l_max_db(1, 2) - radio::link_loss_db(t, up(p), up(q), r) >= margin_db
                    })
                    .count();
                pairs.push(AreaPair {
                    a: a.name.clone(),
                    b: bb.name.clone(),
                    agl_m: agl,
                    samples: (pa.len() * pb.len()) as u32,
                    linked_share: share(linked, pa.len() * pb.len()),
                });
            }
        }
    }
    CoverageMap {
        scenario: sc.name.clone(),
        station: sc.ground_station,
        antenna_m: [base, mast],
        margin_db,
        search_agl: sc.drone.search_agl,
        drone_tx_dbm: r.drone_tx_dbm,
        cell_m: COVERAGE_CELL_M,
        cols,
        rows,
        layers,
        areas,
        pairs,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::load_bundle;
    use skein_model::mission::MissionArea;
    use std::path::Path;

    /// Valley Watch (radio) flying two altitudes, its areas replaced by `areas`. The debug build runs these tests
    /// (`cargo test --workspace`, CI's Rust job): the station grid is about 10,400 cells, two antennas, two altitudes,
    /// and Valley Watch's own five areas would add the Highway corridor's ~750 lattice points to every pair, so the
    /// table test takes no areas and the structure test two 1 km squares (25 lattice points each).
    fn valley_watch(areas: Vec<MissionArea>) -> ScenarioBundle {
        let mut b = load_bundle(Path::new("../../scenarios/valley-watch-radio.json")).unwrap();
        b.scenario.drone.search_agl = 250.0;
        b.scenario.drone.observation_agl = [150.0, 250.0, 250.0];
        b.scenario.areas = areas;
        b
    }

    fn square(name: &str, e: f64, n: f64) -> MissionArea {
        let p = |de: f64, dn: f64| Vec2::new(e + de, n + dn);
        MissionArea {
            name: name.into(),
            priority: 1.0,
            polygon: vec![
                p(0.0, 0.0),
                p(1000.0, 0.0),
                p(1000.0, 1000.0),
                p(0.0, 1000.0),
            ],
        }
    }

    /// M2 §3.3's reach table at Valley Watch's site, %: drone altitude, then the 2 m antenna and the 90 m mast.
    const SPEC_TABLE: [(f64, f64, f64); 2] = [(150.0, 50.0, 82.2), (250.0, 54.0, 90.8)];

    #[test]
    fn the_map_reproduces_the_specs_reach_table() {
        // M2 §3.3, at `station_coverage`'s 0 dB margin: Valley Watch's site, 2 m against the 90 m mast,
        // 50.0 → 82.2 % at 150 m AGL and 54.0 → 90.8 % at 250 m, to the printed digit (the landed table test's ±0.05).
        let m = coverage_map(&valley_watch(Vec::new()), false, 0.0);
        let at = |agl: f64| m.layers.iter().find(|l| l.agl_m == agl).unwrap();
        let near = |share: f64, pct: f64| (100.0 * share - pct).abs() <= 0.05;
        for (agl, base, mast) in SPEC_TABLE {
            assert!(
                near(at(agl).base_share, base) && near(at(agl).mast_share, mast),
                "{:?}",
                at(agl)
            );
        }
        assert_eq!(m.antenna_m, [2.0, 90.0]);
        assert!(
            m.layers.iter().all(|l| l.base_db.is_empty()),
            "the summary leaves out the cells"
        );
        assert!(
            m.areas.is_empty() && m.pairs.is_empty(),
            "no areas, no pairs"
        );
    }

    #[test]
    fn areas_and_pairs_are_measured_at_every_altitude_the_scenario_flies() {
        let areas = vec![
            square("West", 2000.0, 5000.0),
            square("East", 7000.0, 5000.0),
        ];
        let b = valley_watch(areas);
        // The margin is the radio's own hysteresis, not a second constant: a scenario that sets another is read as written.
        let r = RadioParams {
            hysteresis_db: 3.5,
            ..b.scenario.radio.clone()
        };
        assert_eq!(
            (reach_margin_db(&b.scenario.radio), reach_margin_db(&r)),
            (b.scenario.radio.hysteresis_db, 3.5)
        );
        let m = coverage_map(&b, true, reach_margin_db(&b.scenario.radio));
        assert_eq!(
            m.layers.iter().map(|l| l.agl_m).collect::<Vec<_>>(),
            [150.0, 250.0],
            "deduplicated, ascending"
        );
        // Closed with the margin to spare, fewer cells close than in the table's 0 dB reading, before and after the mast.
        for ((agl, base, mast), l) in SPEC_TABLE.into_iter().zip(&m.layers) {
            assert!(
                l.agl_m == agl
                    && 100.0 * l.base_share < base - 0.05
                    && 100.0 * l.mast_share < mast - 0.05,
                "{l:?}"
            );
        }
        let cells = (m.cols * m.rows) as usize;
        assert!(
            m.layers
                .iter()
                .all(|l| l.base_db.len() == cells && l.mast_db.len() == cells)
        );
        assert_eq!(
            m.areas
                .iter()
                .map(|a| (a.area.as_str(), a.agl_m))
                .collect::<Vec<_>>(),
            [
                ("West", 150.0),
                ("East", 150.0),
                ("West", 250.0),
                ("East", 250.0)
            ]
        );
        assert!(
            m.areas.iter().all(|a| a.cells == 100),
            "a 1 km square holds 100 whole cells"
        );
        // West lies in the station's shadow at 2 m, which the mast lifts: each area reads its own antenna's margins.
        assert!(
            m.areas
                .iter()
                .filter(|a| a.area == "West")
                .all(|a| a.base_share < a.mast_share),
            "{:?}",
            m.areas
        );
        assert_eq!(m.pairs.len(), 2, "one unordered pair at each altitude");
        assert!(
            m.pairs
                .iter()
                .all(|p| p.samples == 25 * 25 && (0.0..=1.0).contains(&p.linked_share))
        );
        // Drones 100 m higher see over more of the ground between the squares: the pairs fly at each layer's altitude,
        // and a pair counts when its margin clears, not when it falls short.
        assert!(
            m.pairs[0].linked_share < m.pairs[1].linked_share,
            "{:?}",
            m.pairs
        );
        // Each pair against the model's own drone budget (`drone_budget_db`, the one `radio::drones_linked` reads), less
        // the map's margin: every West–East pair of the squares' 5 × 5 lattice points, at the pair's altitude.
        let (t, r) = (&b.terrain, &b.scenario.radio);
        let lattice = |e: f64| -> Vec<Vec2> {
            (0..5)
                .flat_map(|j| {
                    (0..5).map(move |i| {
                        Vec2::new(
                            e + 100.0 + 200.0 * f64::from(i),
                            5100.0 + 200.0 * f64::from(j),
                        )
                    })
                })
                .collect()
        };
        for p in &m.pairs {
            let up = |q: Vec2| q.with_up(t.height_at(q) + p.agl_m);
            let linked = lattice(2000.0)
                .into_iter()
                .flat_map(|w| lattice(7000.0).into_iter().map(move |e| (w, e)))
                .filter(|&(w, e)| {
                    radio::link_loss_db(t, up(w), up(e), r)
                        <= r.drone_budget_db() - reach_margin_db(r)
                })
                .count();
            assert_eq!((p.linked_share * 625.0).round() as usize, linked, "{p:?}");
        }
    }

    #[test]
    fn the_map_reads_the_scenarios_mast_and_says_what_it_read() {
        // One altitude (200 m) to keep the debug build quick; a 60 m mast and a 28 dBm drone radio, read at 1.25 dB.
        let mut b = valley_watch(Vec::new());
        b.scenario.drone.search_agl = 200.0;
        b.scenario.drone.observation_agl = [200.0; 3];
        b.scenario.radio.drone_tx_dbm = 28.0;
        b.scenario.mast = Some(skein_engine::scenario::MastSpec {
            height_m: 60.0,
            up_at_s: 0.0,
        });
        let m = coverage_map(&b, false, 1.25);
        assert_eq!(
            (m.antenna_m, m.margin_db, m.search_agl, m.drone_tx_dbm),
            ([2.0, 60.0], 1.25, 200.0, 28.0)
        );
        assert_eq!(
            m.layers.iter().map(|l| l.agl_m).collect::<Vec<_>>(),
            [200.0]
        );
        // With no mast the station keeps its 2 m antenna: the "after" layer is the "before" one, and nothing is gained.
        b.scenario.mast = None;
        let none = coverage_map(&b, false, 1.25);
        assert_eq!(none.antenna_m, [2.0, 2.0]);
        assert!(
            none.layers
                .iter()
                .all(|l| l.mast_share == l.base_share && l.gain_share == 0.0 && l.base_share > 0.0),
            "{:?}",
            none.layers
        );
        assert!(
            m.layers[0].mast_share > none.layers[0].mast_share,
            "a 60 m mast reaches farther than 2 m"
        );
    }

    /// Far Valleys (OD38: M2 §3.3's sparse team, the design's F3), designed from this map:
    /// docs/perf/m2a-ui/far-valleys-design.md.
    fn far_valleys() -> ScenarioBundle {
        load_bundle(Path::new("../../scenarios/far-valleys.json")).unwrap()
    }

    /// The distance from `p` to the nearest edge of `a`'s polygon, m.
    fn to_edge(a: &MissionArea, p: Vec2) -> f64 {
        let n = a.polygon.len();
        (0..n)
            .map(|i| {
                let (u, v) = (a.polygon[i], a.polygon[(i + 1) % n]);
                let d = v - u;
                let f = ((p - u).dot(d) / d.dot(d)).clamp(0.0, 1.0);
                (p - (u + d * f)).norm()
            })
            .fold(f64::INFINITY, f64::min)
    }

    #[test]
    fn far_valleys_keeps_its_design_rule_at_every_altitude_it_flies() {
        let b = far_valleys();
        let (sc, r) = (&b.scenario, &b.scenario.radio);
        let h = reach_margin_db(r);
        let m = coverage_map(&b, true, h);
        // Its station's reach with h to spare, as the design record prints it (to the printed digit, ±0.05 points).
        let printed = [
            (150.0, 49.3, 81.7),
            (250.0, 53.6, 90.4),
            (350.0, 56.8, 94.1),
        ];
        assert_eq!(m.layers.len(), printed.len());
        for ((agl, base, mast), l) in printed.into_iter().zip(&m.layers) {
            let near = |share: f64, pct: f64| (100.0 * share - pct).abs() <= 0.05;
            assert!(
                l.agl_m == agl && near(l.base_share, base) && near(l.mast_share, mast),
                "{l:?}"
            );
        }
        // The committed summary (docs/perf/m2a-ui/coverage-far-valleys.json) is this map: its margin, and its shares
        // within rounding.
        let committed: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string("../../docs/perf/m2a-ui/coverage-far-valleys.json").unwrap(),
        )
        .unwrap();
        assert_eq!(committed["margin_db"].as_f64(), Some(h));
        let shares = |rows: &serde_json::Value, keys: &[&str]| -> Vec<f64> {
            let rows = rows.as_array().unwrap();
            rows.iter()
                .flat_map(|row| keys.iter().map(|k| row[*k].as_f64().unwrap()))
                .collect()
        };
        let computed = serde_json::to_value(&m).unwrap();
        for (part, keys) in [
            (
                "layers",
                &["agl_m", "base_share", "mast_share", "gain_share"][..],
            ),
            ("areas", &["agl_m", "base_share", "mast_share"][..]),
        ] {
            let (was, now) = (
                shares(&committed[part], keys),
                shares(&computed[part], keys),
            );
            assert!(
                was.len() == now.len() && was.iter().zip(&now).all(|(x, y)| (x - y).abs() <= 1e-12),
                "{part}"
            );
        }
        // The record's timeline was measured on exactly this run: 960 s, the mast up at 481 s, six drones within 150 m
        // of their launch point, six vehicles.
        assert_eq!(
            (sc.duration_s, sc.mast.map(|m| (m.height_m, m.up_at_s))),
            (960.0, Some((90.0, 481.0)))
        );
        let g = &sc.fleet.groups()[0];
        assert_eq!((g.count, g.launch_radius, sc.vehicles.count), (6, 150.0, 6));
        assert_eq!(sc.areas.len(), 1, "the far team's valley alone (F3)");
        let far = &sc.areas[0];
        assert_eq!(far.name, "Far valley");
        // R1 and R2 as the rule writes them, then cell by cell at both readings: no cell's 2 m link comes within h of
        // closing, so a link up at launch cannot hold into the valley, and every cell closes with h to spare at 90 m.
        assert!(
            m.areas
                .iter()
                .all(|a| a.base_share <= 0.10 && a.mast_share >= 0.95),
            "{:?}",
            m.areas
        );
        let (cols, _, grid) = cell_centers(&b);
        let inside: Vec<usize> = (0..grid.len()).filter(|&k| far.contains(grid[k])).collect();
        assert_eq!(inside.len(), 256, "a 1.6 km square");
        for l in &m.layers {
            let (base, mast) = (
                |k: usize| f64::from(l.base_db[k]),
                |k: usize| f64::from(l.mast_db[k]),
            );
            assert!(
                inside.iter().all(|&k| base(k) < -h && mast(k) >= h),
                "{} m",
                l.agl_m
            );
        }
        // R5: the vehicles start on roads inside the valley.
        let edges = &sc.vehicles.start_edges;
        assert!(
            !edges.is_empty()
                && edges
                    .iter()
                    .all(|&e| b.roads.edge(e).points().iter().all(|&p| far.contains(p)))
        );
        // R6: one group, launched outside the valley and within 1.5 km of it, from a cell whose 2 m link closes with h
        // to spare at the search altitude.
        assert_eq!(sc.fleet.groups().len(), 1);
        let c = sc.fleet.groups()[0].launch_center;
        assert!(!far.contains(c) && to_edge(far, c) <= 1500.0, "{c:?}");
        let search = m
            .layers
            .iter()
            .find(|l| l.agl_m == sc.drone.search_agl)
            .unwrap();
        let cell =
            (c.n / COVERAGE_CELL_M) as usize * cols as usize + (c.e / COVERAGE_CELL_M) as usize;
        assert!((grid[cell] - c).norm() < COVERAGE_CELL_M && f64::from(search.base_db[cell]) >= h);
    }

    #[test]
    fn far_valleys_team_is_heard_at_launch_then_falls_silent_in_one_group() {
        use skein_engine::frame::CONTACT_STRIDE;
        use skein_engine::sim::Sim;
        // R6 in the engine: the station hears all six within 2 s of launch and none a minute in, all in one display
        // group (the design record's timeline: the last falls silent by 27 s on seeds 1–3).
        let mut sim = Sim::new(std::sync::Arc::new(far_valleys()), 1);
        let heard = |sim: &Sim| sim.station_contact().filter(|c| c.heard).count();
        let to = |sim: &mut Sim, s: u64| {
            while sim.tick() < s * u64::from(skein_engine::TICK_HZ) {
                sim.step();
            }
        };
        to(&mut sim, 2);
        assert_eq!(heard(&sim), 6);
        to(&mut sim, 60);
        assert_eq!(heard(&sim), 0);
        let mut contact = Vec::new();
        sim.write_contact(&mut contact);
        let rows: Vec<&[f32]> = contact.chunks(CONTACT_STRIDE).collect();
        assert_eq!(rows.len(), 6);
        assert!(
            rows.iter()
                .all(|row| row[1] == 1.0 && row[6] > 0.0 && row[6] == rows[0][6]),
            "{rows:?}"
        );
    }
}
