//! Separate radio views: received reports form Picture; engine sources appear only in Truth.

use crate::interference::{InterferenceSource, ni_at};
use crate::sim::Sim;
use crate::{DT, TICK_HZ};
use serde::Serialize;
use skein_autonomy::radio::{RAISED_DB, REGION_CELL_M};
use skein_autonomy::station::Contact;
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::CellGrid;
use skein_model::msg::NodeId;
use skein_model::radio::{RadioParams, link_loss_db};
use skein_model::radio_observation::RadioReport;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RadioNode {
    pub id: NodeId,
    #[serde(flatten)]
    pub radio: RadioReport,
    pub deaf: bool,
    pub heard_station: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RadioPicture {
    pub tick: u64,
    pub grid: CellGrid,
    pub raised: Vec<u32>,
    pub nodes: Vec<RadioNode>,
    /// The RADIO_LINK stride, from received neighbor reports. An unknown direction has its bit
    /// clear and a finite sentinel of -1000 dB. These are observed estimates, never true links.
    pub links: Vec<f32>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TruthJammer {
    pub id: u32,
    pub site: Vec2,
    pub pos: Vec3,
    pub power_w: f64,
    pub active: bool,
    pub footprint: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct InterferenceTruth {
    pub tick: u64,
    pub grid: CellGrid,
    pub jammers: Vec<TruthJammer>,
    /// The complete immutable source parameters key the presentation cache, including values the
    /// UI does not display. This field never crosses the view boundary or enters a snapshot.
    #[serde(skip)]
    source_keys: Vec<InterferenceSource>,
}

/// Graph bridges in the two-way graph only, in ascending endpoint order. The deterministic DFS
/// scans neighbors by id; single-direction observations never join two components here.
pub(crate) fn bridge_pairs(n: usize, linked: impl Fn(usize, usize) -> bool) -> Vec<(usize, usize)> {
    struct Search<F> {
        linked: F,
        clock: usize,
        entered: Vec<usize>,
        low: Vec<usize>,
        edges: Vec<(usize, usize)>,
    }
    impl<F: Fn(usize, usize) -> bool> Search<F> {
        fn visit(&mut self, u: usize, parent: usize) {
            self.clock += 1;
            self.entered[u] = self.clock;
            self.low[u] = self.clock;
            for v in 0..self.entered.len() {
                if v == parent || !(self.linked)(u, v) {
                    continue;
                }
                if self.entered[v] == 0 {
                    self.visit(v, u);
                    self.low[u] = self.low[u].min(self.low[v]);
                    if self.low[v] > self.entered[u] {
                        self.edges.push((u.min(v), u.max(v)));
                    }
                } else {
                    self.low[u] = self.low[u].min(self.entered[v]);
                }
            }
        }
    }
    let mut search = Search {
        linked,
        clock: 0,
        entered: vec![0; n],
        low: vec![0; n],
        edges: Vec::new(),
    };
    for node in 0..n {
        if search.entered[node] == 0 {
            search.visit(node, usize::MAX);
        }
    }
    search.edges.sort_unstable();
    search.edges
}

fn known_links(nodes: &[RadioNode], now: u64, radio: &RadioParams) -> Vec<f32> {
    let finite_f32 = |value: f64| value.clamp(f64::from(f32::MIN), f64::from(f32::MAX)) as f32;
    let n = nodes.last().map_or(0, |last| last.id as usize + 1);
    let mut by_id = vec![None; n];
    for node in nodes {
        by_id[node.id as usize] = Some(node);
    }
    let level = |from: usize, to: usize| {
        let report = &by_id.get(to).copied().flatten()?.radio;
        let noise = report.noise_dbm?;
        let neighbor = report.neighbors.iter().find(|neighbor| {
            neighbor.node as usize == from
                && neighbor.heard_tick <= now
                && now - neighbor.heard_tick <= 5 * u64::from(TICK_HZ)
        })?;
        let sinr = neighbor.received_dbm - noise;
        sinr.is_finite().then_some(sinr)
    };
    let bridges = bridge_pairs(n, |a, b| {
        a != b && level(a, b).is_some() && level(b, a).is_some()
    });
    let mut rows = Vec::new();
    for a in 0..n {
        for b in a + 1..n {
            let (ab, ba) = (level(a, b), level(b, a));
            if ab.is_none() && ba.is_none() {
                continue;
            }
            let weakest = ab.into_iter().chain(ba).fold(f64::INFINITY, f64::min);
            let flags = u8::from(ab.is_some())
                | u8::from(ba.is_some()) << 1
                | u8::from(weakest < radio.weak_below_db()) << 2
                | u8::from(bridges.binary_search(&(a, b)).is_ok()) << 4;
            rows.extend_from_slice(&[
                a as f32,
                b as f32,
                finite_f32(ab.unwrap_or(-1000.0)),
                finite_f32(ba.unwrap_or(-1000.0)),
                f32::from(flags),
            ]);
        }
    }
    rows
}

impl Sim {
    pub fn radio_picture(&self) -> RadioPicture {
        let (now, bundle) = (self.tick(), self.bundle());
        let station = &self.state.station;
        let grid = CellGrid::covering(
            bundle.terrain.width_m(),
            bundle.terrain.depth_m(),
            REGION_CELL_M,
        );
        let mut nodes = Vec::new();
        if let Some(report) = station.radio_report() {
            nodes.push(RadioNode {
                id: 0,
                radio: report.clone(),
                deaf: false,
                heard_station: None,
            });
        }
        for (&id, entry) in station.fleet() {
            if let Some(report) = station.fleet_radio(id) {
                nodes.push(RadioNode {
                    id,
                    radio: report.clone(),
                    deaf: entry.contact(now, self.contact_ticks()) == Contact::Heard
                        && entry.deaf(now, 10 * u64::from(TICK_HZ)),
                    heard_station: entry.heard_station,
                });
            }
        }
        let raised = station
            .measured_region()
            .cells(now, DT, bundle.scenario.radio.noise_floor_dbm)
            .into_iter()
            .map(|cell| cell.cell)
            .collect();
        let links = known_links(&nodes, now, &bundle.scenario.radio);
        RadioPicture {
            tick: now,
            grid,
            raised,
            nodes,
            links,
        }
    }

    /// Source-only footprints at 250 m AGL. Cached between source changes: frame queries never
    /// alter engine state, consume randomness, or refresh the staggered radio cache.
    pub fn interference_truth(&self) -> InterferenceTruth {
        let (now, bundle) = (self.tick(), self.bundle());
        let grid = CellGrid::covering(
            bundle.terrain.width_m(),
            bundle.terrain.depth_m(),
            REGION_CELL_M,
        );
        let mut truth = InterferenceTruth {
            tick: now,
            grid,
            jammers: Vec::new(),
            source_keys: Vec::new(),
        };
        if let Some(channel) = self.radio() {
            for (id, spec, live) in channel.jamming.sources(&bundle.scenario) {
                let source = spec.source(&bundle.terrain);
                truth.jammers.push(TruthJammer {
                    id,
                    site: spec.site,
                    pos: source.pos,
                    power_w: spec.power_w,
                    active: live || spec.active(now),
                    footprint: Vec::new(),
                });
                truth.source_keys.push(source);
            }
        }
        let unchanged = |old: &InterferenceTruth| {
            old.grid == truth.grid
                && old.source_keys == truth.source_keys
                && old.jammers.len() == truth.jammers.len()
                && old
                    .jammers
                    .iter()
                    .zip(&truth.jammers)
                    .all(|(a, b)| a.id == b.id && a.active == b.active)
        };
        if let Some(old) = self
            .truth_interference
            .borrow()
            .as_ref()
            .filter(|old| unchanged(old))
        {
            let mut cached = old.clone();
            cached.tick = now;
            return cached;
        }
        let radio = &bundle.scenario.radio;
        for (jammer, source) in truth.jammers.iter_mut().zip(&truth.source_keys) {
            if !jammer.active {
                continue;
            }
            for cell in 0..grid.len() as u32 {
                let at = grid.center(cell);
                let at = at.with_up(bundle.terrain.height_at(at) + 250.0);
                let ni = ni_at(
                    radio,
                    std::slice::from_ref(source),
                    at,
                    radio.drone_gain_dbi,
                    &|from, to| link_loss_db(&bundle.terrain, from, to, radio),
                );
                if ni - radio.noise_floor_dbm >= RAISED_DB {
                    jammer.footprint.push(cell);
                }
            }
        }
        *self.truth_interference.borrow_mut() = Some(truth.clone());
        truth
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jamming::{ExerciseInput, JammerSpec};
    use crate::testworld::radio_crossing_bundle;
    use skein_model::radio_observation::RadioNeighbor;
    use std::sync::Arc;

    #[test]
    fn bridges_exclude_cycles_and_one_way_links() {
        let edges = [(0, 1), (1, 2), (0, 2), (2, 3), (4, 5)];
        assert_eq!(
            bridge_pairs(6, |a, b| edges.contains(&(a.min(b), a.max(b)))),
            vec![(2, 3), (4, 5)]
        );
    }

    #[test]
    fn picture_links_use_receiver_reports_and_expire_at_five_seconds() {
        let node = |id, neighbor, received| RadioNode {
            id,
            deaf: false,
            heard_station: Some(100),
            radio: RadioReport {
                noise_dbm: Some(-90.0 + f64::from(id)),
                neighbors: vec![RadioNeighbor {
                    node: neighbor,
                    received_dbm: received,
                    heard_tick: 100,
                }],
                ..RadioReport::default()
            },
        };
        let nodes = [node(0, 1, -70.0), node(1, 0, -60.0), node(2, 1, -60.0)];
        let rows = known_links(&nodes, 150, &RadioParams::default());
        assert_eq!(
            rows,
            vec![0.0, 1.0, 29.0, 20.0, 19.0, 1.0, 2.0, 28.0, -1000.0, 1.0]
        );
        assert!(known_links(&nodes, 151, &RadioParams::default()).is_empty());
    }

    #[test]
    fn truth_sources_never_enter_picture_or_a_drones_own_view() {
        let bundle = Arc::new(radio_crossing_bundle(vec![]));
        let mut sim = Sim::new(Arc::clone(&bundle), 1);
        for _ in 0..40 {
            sim.step();
        }
        let picture = sim.radio_picture();
        let own = sim.drone_view(1);
        let card = sim.station_drone_info(1);
        let site = bundle.scenario.ground_station;
        sim.state
            .channel
            .radio_mut()
            .unwrap()
            .jamming
            .apply(
                &ExerciseInput::PlaceJammer {
                    site,
                    power_w: 10.0,
                },
                &bundle.scenario,
                &bundle.terrain,
            )
            .unwrap();
        assert_eq!(sim.radio_picture(), picture);
        assert_eq!(sim.drone_view(1), own);
        assert_eq!(sim.station_drone_info(1), card);
        let before = sim.digest_hex();
        let truth = sim.interference_truth();
        assert_eq!(truth.jammers.len(), 1);
        assert!(!truth.jammers[0].footprint.is_empty());
        assert_eq!(sim.interference_truth(), truth);
        assert_eq!(
            sim.digest_hex(),
            before,
            "presentation caches never change the digest"
        );
        let json = serde_json::to_value(&picture).unwrap();
        assert!(json.get("jammers").is_none());
    }

    #[test]
    fn truth_footprint_cache_tracks_activation_and_snapshot_restore() {
        let mut bundle = radio_crossing_bundle(vec![]);
        bundle.scenario.jammers.push(JammerSpec {
            site: bundle.scenario.ground_station,
            height_m: 2.0,
            power_w: 10.0,
            gain_dbi: 3.0,
            bandwidth_mhz: 80.0,
            on: vec![[0.1, 1.0]],
        });
        let mut sim = Sim::new(Arc::new(bundle), 1);
        let quiet = sim.snapshot();
        assert!(!sim.interference_truth().jammers[0].active);
        sim.step();
        let active = sim.interference_truth();
        assert!(active.jammers[0].active && !active.jammers[0].footprint.is_empty());
        sim.load_snapshot(&quiet).unwrap();
        let restored = sim.interference_truth();
        assert!(!restored.jammers[0].active && restored.jammers[0].footprint.is_empty());
    }
}
