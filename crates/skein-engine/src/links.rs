//! The link cache (M2 spec §3.4) and `bench-links`' timing rounds (§3.5). Node 0 is the station's
//! antenna, and nodes 1..=N are the drones.
//! - The cache holds each pair's reciprocal path loss, refreshed a stagger-th of the pairs a tick,
//!   with a range cull that skips the profile for pairs free space alone keeps down.
//! - Each directed link comes up and goes down with hysteresis; a pair is linked when both
//!   directions are up and no scripted cut lies between its ends.
//! - The linked pairs make the components, each labeled by its lowest id.
//!
//! It is world truth, computed from true positions: the radio channel delivers by it, and no agent's
//! view ever holds it.

use crate::channel::Air;
use crate::scenario::Scenario;
use crate::sim::Sim;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::msg::NodeId;
use skein_model::radio::{self, Profile, RadioParams};
use skein_model::terrain::Terrain;

/// Pairs among `n` nodes.
pub fn pair_count(n: usize) -> usize {
    n * n.saturating_sub(1) / 2
}

/// Pair (i, j), i < j < n, in row-major order of the upper triangle. `i · (2n − i − 1)` is even, so
/// the halving is exact.
pub fn pair_index(n: usize, i: usize, j: usize) -> usize {
    debug_assert!(i < j && j < n, "pair ({i}, {j}) of {n} nodes");
    i * (2 * n - i - 1) / 2 + (j - i - 1)
}

/// Whether pair `k` is refreshed at `tick`: a `stagger`-th of the pairs each tick (§3.4). A stagger
/// of 0 counts as 1, every pair every tick.
pub fn due(k: usize, tick: u64, stagger: u64) -> bool {
    (k as u64 + tick).is_multiple_of(stagger.max(1))
}

/// A directed link's next state: up at SINR_up, down below SINR_up − hysteresis (D7).
pub fn next_up(was_up: bool, sinr_db: f64, radio: &RadioParams) -> bool {
    sinr_db
        >= if was_up {
            radio.sinr_down_db()
        } else {
            radio.sinr_up_db()
        }
}

/// The antenna positions at `tick` by node id: the station's, at the scenario's antenna height over
/// the ground (the mast's once it is up), then each drone's. The station's comes from the scenario,
/// never from its heartbeat, which carries its ground position.
pub fn fill_positions(
    out: &mut Vec<Vec3>,
    sc: &Scenario,
    terrain: &Terrain,
    tick: u64,
    drones: impl Iterator<Item = Vec3>,
) {
    out.clear();
    let gs = sc.ground_station;
    out.push(gs.with_up(terrain.height_at(gs) + sc.antenna_m(tick)));
    out.extend(drones);
}

/// `LinkCache::up`'s bits: the link from the pair's lower id to its higher is up, and the reverse.
const LOW_TO_HIGH: u8 = 1;
const HIGH_TO_LOW: u8 = 2;
const UNLABELED: NodeId = NodeId::MAX;

/// For each pair: its reciprocal loss, its directed up states, and whether a cut separates it. For
/// each node: its component (§3.4). A radio world keeps it in `SimState`, inside its
/// `RadioChannel`, so snapshots, seek, digests and parity cover it.
/// - `up` is the radio's state: it holds `LOW_TO_HIGH` while the link from the lower id is up, and
///   `HIGH_TO_LOW` for the reverse.
/// - `cut` is the scripted state: whether an active cut separates the pair.
/// - A pair is linked when both directions are up and it is not cut. A cut never touches `up`, so
///   a lifted cut leaves the radio's state as it was.
/// - `component` is the lowest id in each node's component.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LinkCache {
    nodes: usize,
    loss_db: Vec<f64>,
    up: Vec<u8>,
    cut: Vec<bool>,
    component: Vec<NodeId>,
}

impl LinkCache {
    /// Every pair computed from `pos`, as at `Sim::new`, with `cuts` in force. Every directed link
    /// starts down, so it comes up only at SINR_up.
    pub fn new(pos: &[Vec3], terrain: &Terrain, radio: &RadioParams, cuts: &[Vec<bool>]) -> Self {
        Self::new_with_ni(pos, terrain, radio, cuts, &[])
    }

    /// As `new`, with the initial receiving levels. Links start down even if a source is already on.
    pub fn new_with_ni(
        pos: &[Vec3],
        terrain: &Terrain,
        radio: &RadioParams,
        cuts: &[Vec<bool>],
        ni_dbm: &[f64],
    ) -> Self {
        let (n, pairs) = (pos.len(), pair_count(pos.len()));
        let mut c = Self {
            nodes: n,
            loss_db: Vec::with_capacity(pairs),
            up: vec![0; pairs],
            cut: vec![false; pairs],
            component: vec![UNLABELED; n],
        };
        for i in 0..n {
            for j in i + 1..n {
                c.loss_db.push(pair_loss(terrain, pos, i, j, radio));
            }
        }
        c.relink(radio, cuts, ni_dbm);
        c
    }

    /// Step 4, parts 1–4 (§3.4). Refresh the pairs due at `tick` from the positions after step 2,
    /// update every directed link, apply `cuts`, and label the components.
    /// - `stagger` is the refresh period in ticks, from `radio.refresh_s`.
    /// - `cuts` are the scenario's active cuts, each indexed by node id (`Scenario::active_cuts`).
    pub fn refresh(&mut self, air: &Air<'_>) {
        let n = self.nodes;
        debug_assert_eq!(air.pos.len(), n, "the cache's nodes");
        let mut k = 0;
        for i in 0..n {
            for j in i + 1..n {
                if due(k, air.tick, air.stagger) {
                    self.loss_db[k] = pair_loss(air.terrain, air.pos, i, j, air.radio);
                }
                k += 1;
            }
        }
        self.relink(air.radio, air.cuts, air.ni_dbm);
    }

    /// Every directed link from its cached loss and its last state, then the cuts and the components.
    /// A cut sets `cut` only, so a lifted cut leaves the radio's state as it was.
    fn relink(&mut self, radio: &RadioParams, cuts: &[Vec<bool>], ni_dbm: &[f64]) {
        debug_assert!(ni_dbm.is_empty() || ni_dbm.len() == self.nodes);
        debug_assert!(
            cuts.iter().all(|side| side.len() == self.nodes),
            "a cut's sides by node id"
        );
        let n = self.nodes;
        let mut k = 0;
        for i in 0..n {
            for j in i + 1..n {
                let (a, b, l) = (i as NodeId, j as NodeId, self.loss_db[k]);
                let mut up = 0;
                let ni = |node| ni_dbm.get(node).copied().unwrap_or(radio.noise_floor_dbm);
                if next_up(
                    self.up[k] & LOW_TO_HIGH != 0,
                    radio.sinr_with_ni_db(a, b, l, ni(j)),
                    radio,
                ) {
                    up |= LOW_TO_HIGH;
                }
                if next_up(
                    self.up[k] & HIGH_TO_LOW != 0,
                    radio.sinr_with_ni_db(b, a, l, ni(i)),
                    radio,
                ) {
                    up |= HIGH_TO_LOW;
                }
                self.up[k] = up;
                self.cut[k] = cuts.iter().any(|side| side[i] != side[j]);
                k += 1;
            }
        }
        self.label();
    }

    /// BFS over linked pairs, in ascending id. Each component is labeled by its lowest id, so the
    /// station's is 0 (§3.4, step 4).
    fn label(&mut self) {
        let n = self.nodes;
        self.component.fill(UNLABELED);
        let mut queue = Vec::with_capacity(n);
        for s in 0..n {
            if self.component[s] != UNLABELED {
                continue;
            }
            self.component[s] = s as NodeId;
            queue.clear();
            queue.push(s);
            let mut head = 0;
            while head < queue.len() {
                let u = queue[head];
                head += 1;
                for v in 0..n {
                    if self.component[v] == UNLABELED && self.linked(u, v) {
                        self.component[v] = s as NodeId;
                        queue.push(v);
                    }
                }
            }
        }
    }

    fn pair(&self, i: usize, j: usize) -> usize {
        if i < j {
            pair_index(self.nodes, i, j)
        } else {
            pair_index(self.nodes, j, i)
        }
    }

    pub fn nodes(&self) -> usize {
        self.nodes
    }

    /// Whether the cache holds exactly `nodes` nodes and their pairs, as a restored snapshot must
    /// before a refresh indexes it.
    pub fn fits(&self, nodes: usize) -> bool {
        let pairs = pair_count(nodes);
        self.nodes == nodes
            && self.component.len() == nodes
            && [self.loss_db.len(), self.up.len(), self.cut.len()] == [pairs; 3]
    }

    /// The cached loss between i and j, either way round, dB.
    pub fn loss_db(&self, i: usize, j: usize) -> f64 {
        self.loss_db[self.pair(i, j)]
    }

    /// Whether the directed link from → to is up: the radio's state, whatever the cuts. Delivery
    /// uses `linked` for routes and `directed` for the original sender's one-way receptions.
    pub fn up(&self, from: usize, to: usize) -> bool {
        let bit = if from < to { LOW_TO_HIGH } else { HIGH_TO_LOW };
        from != to && self.up[self.pair(from, to)] & bit != 0
    }

    /// Whether a direct transmission from → to can be heard, including scripted cuts.
    pub fn directed(&self, from: usize, to: usize) -> bool {
        self.up(from, to) && !self.cut(from, to)
    }

    /// Whether an active cut separates i and j (§3.4, step 3), whatever the radio's state.
    pub fn cut(&self, i: usize, j: usize) -> bool {
        i != j && self.cut[self.pair(i, j)]
    }

    /// Whether i and j are linked: both directions up, and no cut between them.
    pub fn linked(&self, i: usize, j: usize) -> bool {
        i != j && {
            let k = self.pair(i, j);
            self.up[k] == LOW_TO_HIGH | HIGH_TO_LOW && !self.cut[k]
        }
    }

    /// The SINR of the directed link from → to over the cached loss, dB: the radio's state,
    /// whatever the cuts.
    pub fn sinr_db(&self, from: usize, to: usize, radio: &RadioParams, ni_dbm: f64) -> f64 {
        self.received_dbm(from, to, radio) - ni_dbm
    }

    /// The last cached signal power of a physical transmitter at the receiver, dBm.
    pub fn received_dbm(&self, from: usize, to: usize, radio: &RadioParams) -> f64 {
        radio.received_dbm(from as NodeId, to as NodeId, self.loss_db(from, to))
    }

    /// The lowest id in `node`'s component.
    pub fn component(&self, node: usize) -> NodeId {
        self.component[node]
    }

    /// How many nodes share `node`'s component.
    pub fn component_size(&self, node: usize) -> usize {
        let c = self.component[node];
        self.component.iter().filter(|&&x| x == c).count()
    }
}

/// The loss a pair forced down holds, dB: more than every L_max.
pub const BLOCKED_DB: f64 = 1000.0;

/// Whether the range cull skips pair (i, j) with free-space loss `fspl` at `margin_db` (§3.4). It
/// skips when free space alone exceeds the stronger direction's L_max by the margin.
pub(crate) fn culled(fspl: f64, i: usize, j: usize, radio: &RadioParams, margin_db: f64) -> bool {
    let (a, b) = (i as NodeId, j as NodeId);
    fspl > radio.l_max_db(a, b).max(radio.l_max_db(b, a)) + margin_db
}

/// The loss the cache stores for pair (i, j) of `pos`. A culled pair is down whatever the terrain.
/// - When the margin is at least the hysteresis (the default, 2), free space is already below the
///   down threshold, so free space is cached.
/// - At a smaller margin (lever 3), free space could hold an up link inside its band, so the pair is
///   forced down.
///
/// Otherwise the model's loss is cached.
pub(crate) fn pair_loss(
    terrain: &Terrain,
    pos: &[Vec3],
    i: usize,
    j: usize,
    radio: &RadioParams,
) -> f64 {
    let (a, b) = (pos[i], pos[j]);
    let fspl = radio::fspl_db((b - a).norm(), radio.freq_mhz);
    match culled(fspl, i, j, radio, radio.cull_margin_db) {
        true if radio.cull_margin_db >= radio.hysteresis_db => fspl,
        true => BLOCKED_DB,
        false => radio::link_loss_db(terrain, a, b, radio),
    }
}

/// What `bench-links` times (§3.5): binary line of sight on M0's half-cell march; the knife-edge on
/// that march; and the model, the knife-edge on the nearest-sample profile with the cull.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LossMethod {
    LineOfSight,
    KnifeEdgeMarch,
    KnifeEdgeProfile,
}

impl LossMethod {
    /// 0, 1 or 2, as `WasmSim.benchLinkRound` takes it.
    pub fn from_code(code: u8) -> Option<Self> {
        [
            Self::LineOfSight,
            Self::KnifeEdgeMarch,
            Self::KnifeEdgeProfile,
        ]
        .get(usize::from(code))
        .copied()
    }
}

/// One round of `method` over every pair of `pos`, returning the losses' sum so the work cannot be
/// optimised away.
pub fn bench_round(
    terrain: &Terrain,
    pos: &[Vec3],
    radio: &RadioParams,
    method: LossMethod,
    step_m: f64,
    cull_margin_db: f64,
) -> f64 {
    let r = RadioParams {
        profile_step_m: step_m,
        cull_margin_db,
        ..radio.clone()
    };
    let march = Profile::Bilinear {
        step_m: terrain.cell_m() * 0.5,
    };
    let mut sum = 0.0;
    for i in 0..pos.len() {
        for j in i + 1..pos.len() {
            let (a, b) = (pos[i], pos[j]);
            sum += match method {
                LossMethod::LineOfSight if terrain.line_of_sight(a, b) => {
                    radio::fspl_db((b - a).norm(), r.freq_mhz)
                }
                LossMethod::LineOfSight => BLOCKED_DB,
                LossMethod::KnifeEdgeMarch => radio::path_loss_db(terrain, a, b, r.freq_mhz, march),
                LossMethod::KnifeEdgeProfile => pair_loss(terrain, pos, i, j, &r),
            };
        }
    }
    sum
}

/// How many pairs of `pos` the range cull skips at `margin_db`.
pub fn culled_pairs(pos: &[Vec3], radio: &RadioParams, margin_db: f64) -> usize {
    let mut n = 0;
    for (i, &a) in pos.iter().enumerate() {
        for (j, &b) in pos.iter().enumerate().skip(i + 1) {
            let fspl = radio::fspl_db((b - a).norm(), radio.freq_mhz);
            n += usize::from(culled(fspl, i, j, radio, margin_db));
        }
    }
    n
}

/// The nodes `bench-links` times: the station's antenna as the scenario raises it, then every
/// drone.
pub fn bench_nodes(sim: &Sim) -> Vec<Vec3> {
    let (b, mut pos) = (sim.bundle(), Vec::new());
    fill_positions(
        &mut pos,
        &b.scenario,
        &b.terrain,
        sim.tick(),
        sim.drones().iter().map(|d| d.kin.pos),
    );
    pos
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Two drones (nodes 1 and 2) 121 dB of free space apart over flat ground: inside the default cull
    /// (122), culled at margin 0. The station (node 0) sits 2 km off their midpoint, within every
    /// cull. Returns the terrain, the nodes and the drones' distance.
    fn drones_121_db_apart() -> (Terrain, [Vec3; 3], f64) {
        let t = Terrain::from_heights("flat", 2, 2, 60_000.0, vec![0.0; 4]).unwrap();
        let d = 1000.0 * libm::pow(10.0, (121.0 - radio::fspl_db(1000.0, 2400.0)) / 20.0);
        let pos = [
            Vec3::new(1000.0 + d / 2.0, 3000.0, 300.0),
            Vec3::new(1000.0, 1000.0, 300.0),
            Vec3::new(1000.0 + d, 1000.0, 300.0),
        ];
        (t, pos, d)
    }

    #[test]
    fn at_a_cull_margin_below_the_hysteresis_a_culled_pair_is_down() {
        let (t, pos, d) = drones_121_db_apart();
        let r = RadioParams {
            cull_margin_db: 0.0,
            ..RadioParams::default()
        };
        assert_eq!(
            pair_loss(&t, &pos, 1, 2, &r),
            BLOCKED_DB,
            "forced down: free space would hold an up link in the band"
        );
        assert_eq!(
            pair_loss(&t, &pos, 1, 2, &RadioParams::default()),
            radio::fspl_db(d, 2400.0),
            "not culled at the default"
        );
    }

    #[test]
    fn the_cull_takes_the_stronger_direction() {
        let r = RadioParams::default();
        // Between the station's two budgets (124 dB up, 130 down) a station pair is kept either
        // way round, and a drone pair (120) is culled.
        let between = (r.l_max_db(1, 0) + r.l_max_db(0, 1)) / 2.0;
        assert!(!culled(between, 0, 1, &r, 0.0) && !culled(between, 1, 0, &r, 0.0));
        assert!(culled(between, 1, 2, &r, 0.0));
        // Past the stronger budget, the margin decides.
        let past = r.l_max_db(0, 1) + 1.0;
        assert!(culled(past, 0, 1, &r, 0.0) && !culled(past, 0, 1, &r, 2.0));
    }

    #[test]
    fn each_bench_method_times_its_own_loss_at_the_step_and_margin_it_is_given() {
        // radio.rs's one-column ridge: a level ray at 100 m over 4,995 m on a 10 m grid, and column
        // 251 130 m high, which the 10 m profile sees (J = 23.580422 dB) and the 20 m one misses.
        let cols = 501;
        let mut h = vec![0.0; cols * 3];
        for row in 0..3 {
            h[row * cols + 251] = 130.0;
        }
        let t = Terrain::from_heights("ridge", cols as u32, 3, 10.0, h).unwrap();
        let pos = [Vec3::new(0.0, 10.0, 100.0), Vec3::new(4995.0, 10.0, 100.0)];
        let r = RadioParams::default();
        let round = |m, step_m, margin_db| bench_round(&t, &pos, &r, m, step_m, margin_db);
        let profile = |step_m| round(LossMethod::KnifeEdgeProfile, step_m, 2.0);
        let seen = profile(10.0) - profile(20.0);
        assert!((seen - 23.580422).abs() < 1e-5, "10 m − 20 m = {seen} dB");
        // The march samples every half cell whatever the step, and sees the ridge.
        let march = round(LossMethod::KnifeEdgeMarch, 10.0, 2.0);
        assert_eq!(march, round(LossMethod::KnifeEdgeMarch, 20.0, 2.0));
        let fspl = radio::fspl_db(4995.0, 2400.0);
        assert!(
            march > fspl + 20.0,
            "march {march} dB, free space {fspl} dB"
        );
        // Binary line of sight counts the blocked pair as down.
        assert_eq!(round(LossMethod::LineOfSight, 10.0, 2.0), BLOCKED_DB);
        // The margin given forces the 121 dB pair down below the hysteresis, and only that pair.
        let (flat, drones, d) = drones_121_db_apart();
        let at = |margin_db| {
            bench_round(
                &flat,
                &drones,
                &r,
                LossMethod::KnifeEdgeProfile,
                10.0,
                margin_db,
            )
        };
        let forced = at(0.0) - at(2.0);
        let expected = BLOCKED_DB - radio::fspl_db(d, 2400.0);
        assert!(
            (forced - expected).abs() < 1e-9,
            "{forced} dB, not {expected}"
        );
    }

    use proptest::prelude::*;

    /// A flat 60 km square, over which the loss is free space.
    fn flat() -> Terrain {
        Terrain::from_heights("flat", 2, 2, 60_000.0, vec![0.0; 4]).unwrap()
    }
    fn at(e: f64, n: f64) -> Vec3 {
        Vec3::new(e, n, 300.0)
    }
    /// The distance at which free space is `l_db`.
    fn dist_for(l_db: f64) -> f64 {
        1000.0 * libm::pow(10.0, (l_db - radio::fspl_db(1000.0, 2400.0)) / 20.0)
    }
    /// The radio with `bench-links`' levers at the spec's values: a 1 s refresh, a 10 m step and a
    /// 2 dB cull margin. Task 4b may retune the defaults, so the cache's tests set them here.
    fn radio_1s() -> RadioParams {
        RadioParams {
            refresh_s: 1.0,
            profile_step_m: 10.0,
            cull_margin_db: 2.0,
            ..RadioParams::default()
        }
    }
    /// A stagger of 1 refreshes every pair at every tick.
    const EVERY_TICK: u64 = 1;

    #[test]
    fn pair_index_numbers_every_pair_once() {
        let n = 7;
        let mut seen = vec![false; pair_count(n)];
        for i in 0..n {
            for j in i + 1..n {
                assert!(!std::mem::replace(&mut seen[pair_index(n, i, j)], true));
            }
        }
        assert!(seen.iter().all(|&s| s));
        // Row-major over the upper triangle, the order the cache stores and refreshes pairs in.
        let mut k = 0;
        for i in 0..n {
            for j in i + 1..n {
                assert_eq!(pair_index(n, i, j), k, "({i}, {j})");
                k += 1;
            }
        }
        assert_eq!(pair_index(3, 1, 2), 2);
    }

    #[test]
    fn due_picks_each_pair_once_per_stagger() {
        // Over any 10 ticks a stagger of 10 picks each of 51 nodes' 1,275 pairs once.
        for k in 0..1275 {
            assert_eq!((0..10u64).filter(|&t| due(k, t, 10)).count(), 1, "pair {k}");
        }
        // A stagger of 1, or a degenerate 0, refreshes every pair at every tick.
        assert!((0..50).all(|k| (0..5u64).all(|t| due(k, t, EVERY_TICK) && due(k, t, 0))));
    }

    #[test]
    fn each_pair_caches_its_own_loss_and_takes_the_new_one_at_its_due_tick() {
        // Five nodes whose ten pair distances all differ, so a loss in another pair's slot shows.
        // Two or three nodes cannot tell row-major storage from column-major; five can.
        let (t, r) = (flat(), radio_1s());
        let xs = [0.0, 1_000.0, 3_000.0, 7_000.0, 15_000.0];
        let old: Vec<Vec3> = xs.iter().map(|&x| at(1000.0 + x, 1000.0)).collect();
        let new: Vec<Vec3> = xs
            .iter()
            .enumerate()
            .map(|(k, &x)| at(1000.0 + x, 1000.0 + 500.0 * (k as f64 + 1.0)))
            .collect();
        let loss = |p: &[Vec3], i: usize, j: usize| pair_loss(&t, p, i, j, &r);
        let mut c = LinkCache::new(&old, &t, &r, &[]);
        for i in 0..5 {
            for j in i + 1..5 {
                assert_eq!(c.loss_db(i, j), loss(&old, i, j), "({i}, {j}) at new");
            }
        }
        for tick in 1..=10u64 {
            c.refresh(&Air {
                seed: 1,
                tick,
                stagger: 10,
                pos: &new,
                terrain: &t,
                radio: &r,
                cuts: &[],
                ni_dbm: &[],
            });
            for i in 0..5 {
                for j in i + 1..5 {
                    let k = pair_index(5, i, j);
                    let due_at = (1..=10u64).find(|&d| due(k, d, 10)).unwrap();
                    let want = if tick >= due_at {
                        loss(&new, i, j)
                    } else {
                        loss(&old, i, j)
                    };
                    assert_eq!(c.loss_db(i, j), want, "({i}, {j}), pair {k}, tick {tick}");
                }
            }
        }
    }

    #[test]
    fn a_link_comes_up_at_13_db_and_goes_down_below_11() {
        let r = radio_1s();
        assert!(!next_up(false, 12.9, &r) && next_up(false, 13.0, &r));
        assert!(next_up(true, 11.0, &r) && !next_up(true, 10.9, &r));
    }

    #[test]
    fn a_moved_node_keeps_its_links_until_its_pair_is_due() {
        let (t, r) = (flat(), radio_1s());
        let mut pos = vec![
            at(59_000.0, 59_000.0),
            at(1000.0, 1000.0),
            at(3000.0, 1000.0),
        ];
        let mut c = LinkCache::new(&pos, &t, &r, &[]);
        assert!(c.linked(1, 2));
        pos[2] = at(30_000.0, 1000.0);
        let due_tick = (1..=10u64)
            .find(|&tick| due(pair_index(3, 1, 2), tick, 10))
            .unwrap();
        assert_eq!(
            due_tick, 8,
            "pair 2 is due when 2 + tick is a multiple of 10"
        );
        for tick in 1..=10 {
            c.refresh(&Air {
                seed: 1,
                tick,
                stagger: 10,
                pos: &pos,
                terrain: &t,
                radio: &r,
                cuts: &[],
                ni_dbm: &[],
            });
            assert_eq!(
                c.linked(1, 2),
                tick < due_tick,
                "tick {tick}, due at {due_tick}"
            );
        }
    }

    #[test]
    fn a_cache_fits_only_its_own_nodes_and_pairs() {
        let (t, r) = (flat(), radio_1s());
        let pos = [at(1000.0, 1000.0), at(2000.0, 1000.0), at(3000.0, 1000.0)];
        let c = LinkCache::new(&pos, &t, &r, &[]);
        assert!(c.fits(3) && !c.fits(2) && !c.fits(4));
        let shorten: [fn(&mut LinkCache) -> bool; 4] = [
            |c| c.loss_db.pop().is_some(),
            |c| c.up.pop().is_some(),
            |c| c.cut.pop().is_some(),
            |c| c.component.pop().is_some(),
        ];
        for (i, shorten) in shorten.iter().enumerate() {
            let mut short = c.clone();
            assert!(shorten(&mut short) && !short.fits(3), "field {i}");
        }
    }

    #[test]
    fn the_station_pair_is_one_way_between_its_two_budgets() {
        // At 127 dB the station reaches the drone (130), but the drone does not reach the station (124).
        let (t, r) = (flat(), radio_1s());
        let c = LinkCache::new(
            &[at(1000.0, 1000.0), at(1000.0 + dist_for(127.0), 1000.0)],
            &t,
            &r,
            &[],
        );
        assert!(c.up(0, 1) && !c.up(1, 0) && !c.linked(0, 1));
        assert_eq!((c.component(0), c.component(1)), (0, 1));
        // 33 + 6 − 127 + 2 + 102 = 16 dB down to the drone; 27 + 2 − 127 + 6 + 102 = 10 dB up.
        assert!(
            (c.sinr_db(0, 1, &r, r.noise_floor_dbm) - 16.0).abs() < 1e-9
                && (c.sinr_db(1, 0, &r, r.noise_floor_dbm) - 10.0).abs() < 1e-9
        );
        assert_eq!(c.loss_db(1, 0), c.loss_db(0, 1));
        assert_eq!((c.nodes(), c.component_size(0)), (2, 1));
    }

    #[test]
    fn a_pair_beyond_the_cull_caches_free_space() {
        // 133 dB is past the stronger budget (130) by more than the 2 dB margin. The margin equals
        // the hysteresis, the boundary at which free space is cached rather than a forced block.
        let (t, r) = (flat(), radio_1s());
        assert_eq!(r.cull_margin_db, r.hysteresis_db);
        let pos = [at(1000.0, 1000.0), at(1000.0 + dist_for(133.0), 1000.0)];
        let c = LinkCache::new(&pos, &t, &r, &[]);
        assert_eq!(
            c.loss_db(0, 1),
            radio::fspl_db((pos[1] - pos[0]).norm(), r.freq_mhz)
        );
        assert!(!c.up(0, 1) && !c.up(1, 0));
    }

    #[test]
    fn a_cut_downs_exactly_the_links_it_crosses_and_components_take_the_lowest_id() {
        let (t, r) = (flat(), radio_1s());
        let pos: Vec<Vec3> = (1..=4).map(|k| at(1000.0 * f64::from(k), 1000.0)).collect();
        let mut c = LinkCache::new(&pos, &t, &r, &[vec![false, false, true, true]]);
        assert!(c.linked(0, 1) && c.linked(2, 3) && !c.linked(1, 2) && !c.linked(0, 3));
        assert!(
            c.up(1, 2) && c.up(2, 1),
            "the cut leaves the radio's own state alone"
        );
        assert_eq!(
            (0..4).map(|i| c.component(i)).collect::<Vec<_>>(),
            vec![0, 0, 2, 2]
        );
        assert_eq!(c.component_size(3), 2);
        // Lifted, the cut leaves nothing behind: with no pair due, every link is back at once.
        let stagger = 10;
        assert!(
            (0..pair_count(4)).all(|k| !due(k, 1, stagger)),
            "no pair is due at tick 1"
        );
        c.refresh(&Air {
            seed: 1,
            tick: 1,
            stagger,
            pos: &pos,
            terrain: &t,
            radio: &r,
            cuts: &[],
            ni_dbm: &[],
        });
        assert!(c.linked(1, 2) && c.linked(0, 3));
        assert_eq!(
            (
                (0..4).map(|i| c.component(i)).collect::<Vec<_>>(),
                c.component_size(3)
            ),
            (vec![0; 4], 4)
        );
    }

    #[test]
    fn overlapping_cuts_down_the_union_of_the_links_they_cross() {
        // Node 1 is cut off by one cut, node 3 by another: only 0–2 is left.
        let (t, r) = (flat(), radio_1s());
        let pos: Vec<Vec3> = (1..=4).map(|k| at(1000.0 * f64::from(k), 1000.0)).collect();
        let cuts = [
            vec![false, true, false, false],
            vec![false, false, false, true],
        ];
        let c = LinkCache::new(&pos, &t, &r, &cuts);
        let linked: Vec<(usize, usize)> = (0..4)
            .flat_map(|i| (i + 1..4).map(move |j| (i, j)))
            .filter(|&(i, j)| c.linked(i, j))
            .collect();
        assert_eq!(linked, vec![(0, 2)]);
        assert_eq!(
            (0..4).map(|i| c.component(i)).collect::<Vec<_>>(),
            vec![0, 1, 0, 3]
        );
        assert_eq!((c.component_size(2), c.component_size(1)), (2, 1));
    }

    #[test]
    fn a_cut_is_reported_apart_from_the_radio_state_it_leaves_alone() {
        // Nodes 0–2 a kilometre apart, node 3 out of everyone's range; nodes 2 and 3 cut off.
        let (t, r) = (flat(), radio_1s());
        let pos = [
            at(1000.0, 1000.0),
            at(2000.0, 1000.0),
            at(3000.0, 1000.0),
            at(50_000.0, 1000.0),
        ];
        let mut c = LinkCache::new(&pos, &t, &r, &[vec![false, false, true, true]]);
        // The cut separates exactly the pairs with one end on each side, either way round.
        let cut: Vec<(usize, usize)> = (0..4)
            .flat_map(|i| (0..4).map(move |j| (i, j)))
            .filter(|&(i, j)| c.cut(i, j))
            .collect();
        let crossing = [(0, 2), (0, 3), (1, 2), (1, 3)];
        let both_ways: Vec<(usize, usize)> = (0..4)
            .flat_map(|i| (0..4).map(move |j| (i, j)))
            .filter(|&(i, j)| crossing.contains(&(i.min(j), i.max(j))))
            .collect();
        assert_eq!(cut, both_ways);
        // Through the cut, up and sinr_db report the radio's state: 1–2 is up both ways at the
        // SINR of its kilometre, but not linked.
        assert!(c.up(1, 2) && c.up(2, 1) && !c.linked(1, 2));
        let sinr = r.sinr_db(1, 2, radio::fspl_db(1000.0, r.freq_mhz));
        assert!(sinr > r.sinr_up_db() && c.sinr_db(1, 2, &r, r.noise_floor_dbm) == sinr);
        // The cut is reported where the radio is down too: no link reaches node 3.
        assert!(c.cut(0, 3) && !c.up(0, 3) && !c.up(3, 0));
        // Lifted, no pair is cut.
        c.refresh(&Air {
            seed: 1,
            tick: 1,
            stagger: 10,
            pos: &pos,
            terrain: &t,
            radio: &r,
            cuts: &[],
            ni_dbm: &[],
        });
        assert!((0..4).all(|i| (0..4).all(|j| !c.cut(i, j))));
        assert!(c.linked(1, 2));
    }

    #[test]
    fn a_drone_link_in_the_band_keeps_its_last_state_across_refreshes() {
        // Two drones (nodes 1 and 2), the station far off; every pair refreshed every tick. Drone to
        // drone the SINR is 133 − L: 14 dB at 119 (up), 12 at 121 (the band), 10 at 123 (down).
        let (t, r) = (flat(), radio_1s());
        let pos = |l_db: f64| {
            vec![
                at(59_000.0, 59_000.0),
                at(1000.0, 1000.0),
                at(1000.0 + dist_for(l_db), 1000.0),
            ]
        };
        let mut c = LinkCache::new(&pos(119.0), &t, &r, &[]);
        assert!(c.linked(1, 2) && c.component(2) == 1);
        for (tick, l_db, linked) in [
            (1, 121.0, true),
            (2, 123.0, false),
            (3, 121.0, false),
            (4, 119.0, true),
        ] {
            c.refresh(&Air {
                seed: 1,
                tick,
                stagger: EVERY_TICK,
                pos: &pos(l_db),
                terrain: &t,
                radio: &r,
                cuts: &[],
                ni_dbm: &[],
            });
            assert_eq!(
                (c.up(1, 2), c.up(2, 1), c.linked(1, 2)),
                (linked, linked, linked),
                "tick {tick}, {l_db} dB"
            );
            assert_eq!(c.component(2), if linked { 1 } else { 2 }, "tick {tick}");
        }
    }

    #[test]
    fn at_a_cull_margin_below_the_hysteresis_a_linked_pair_moved_into_the_band_unlinks() {
        // Drones 1 and 2 linked at 119 dB (SINR 14) move to 121 dB (12, in the band), the station
        // far off, every pair refreshed every tick (R4).
        // - At a 2 dB margin, 121 dB is inside the cull (122): the profile's free space holds it up.
        // - At 0 dB, 121 dB is past the drone budget (120): the pair is culled and forced down.
        let t = flat();
        let pos = |l_db: f64| {
            vec![
                at(59_000.0, 59_000.0),
                at(1000.0, 1000.0),
                at(1000.0 + dist_for(l_db), 1000.0),
            ]
        };
        let (near, far) = (pos(119.0), pos(121.0));
        let fspl = radio::fspl_db((far[2] - far[1]).norm(), radio_1s().freq_mhz);
        for (margin_db, linked, loss_db) in [(2.0, true, fspl), (0.0, false, BLOCKED_DB)] {
            let r = RadioParams {
                cull_margin_db: margin_db,
                ..radio_1s()
            };
            let mut c = LinkCache::new(&near, &t, &r, &[]);
            assert!(c.linked(1, 2), "{margin_db} dB: linked at 119 dB");
            c.refresh(&Air {
                seed: 1,
                tick: 1,
                stagger: EVERY_TICK,
                pos: &far,
                terrain: &t,
                radio: &r,
                cuts: &[],
                ni_dbm: &[],
            });
            assert_eq!(
                (c.linked(1, 2), c.loss_db(1, 2)),
                (linked, loss_db),
                "{margin_db} dB"
            );
        }
    }

    #[test]
    fn each_direction_of_the_station_pair_keeps_its_own_state() {
        // Station to drone the SINR is 143 − L, drone to station 137 − L. Each step puts one
        // direction in the band while the other's state differs, so neither reads the other's.
        // - 127 dB: down 16 (up), up 10 (down).
        // - 125 dB: down 18 (up), up 12, in the band and down before, so it stays down.
        // - 131 dB: down 12, in the band and up before, so it stays up; up 6 (down).
        let (t, r) = (flat(), radio_1s());
        let pos = |l_db: f64| [at(1000.0, 1000.0), at(1000.0 + dist_for(l_db), 1000.0)];
        let mut c = LinkCache::new(&pos(127.0), &t, &r, &[]);
        assert_eq!((c.up(0, 1), c.up(1, 0)), (true, false));
        for (tick, l_db) in [(1, 125.0), (2, 131.0), (3, 131.0)] {
            c.refresh(&Air {
                seed: 1,
                tick,
                stagger: EVERY_TICK,
                pos: &pos(l_db),
                terrain: &t,
                radio: &r,
                cuts: &[],
                ni_dbm: &[],
            });
            assert_eq!(
                (c.up(0, 1), c.up(1, 0), c.linked(0, 1)),
                (true, false, false),
                "tick {tick}, {l_db} dB"
            );
        }
    }

    #[test]
    fn the_station_antenna_stands_on_the_ground_and_rises_with_the_mast() {
        use crate::scenario::MastSpec;
        let b = crate::testworld::test_ridges_bundle();
        let mut sc = b.scenario.clone();
        sc.mast = Some(MastSpec {
            height_m: 90.0,
            up_at_s: 60.0,
        });
        let gs = sc.ground_station;
        let ground = b.terrain.height_at(gs);
        let drones = [Vec3::new(10.0, 20.0, 300.0), Vec3::new(30.0, 40.0, 350.0)];
        let mut out = vec![Vec3::new(-1.0, -1.0, -1.0); 5];
        for (tick, antenna_m) in [(599, sc.radio.station_antenna_m), (600, 90.0)] {
            fill_positions(&mut out, &sc, &b.terrain, tick, drones.iter().copied());
            assert_eq!(
                out,
                vec![gs.with_up(ground + antenna_m), drones[0], drones[1]],
                "tick {tick}"
            );
        }
    }

    #[test]
    fn receiving_noise_changes_each_direction_immediately_with_hysteresis() {
        let (t, r) = (flat(), radio_1s());
        let pos = [at(1000.0, 1000.0), at(2000.0, 1000.0)];
        let power = r.received_dbm(0, 1, pair_loss(&t, &pos, 0, 1, &r));
        let mut ni = [r.noise_floor_dbm, power - 12.0];
        let mut c = LinkCache::new_with_ni(&pos, &t, &r, &[], &ni);
        assert!(
            !c.directed(0, 1),
            "a new link in the hysteresis band stays down"
        );
        assert!(c.directed(1, 0));
        for (tick, sinr, want) in [
            (1, 13.0, true),
            (2, 11.0, true),
            (3, 10.9, false),
            (4, 12.0, false),
            (5, 13.0, true),
        ] {
            ni[1] = power - sinr;
            c.refresh(&Air {
                seed: 1,
                tick,
                stagger: 999,
                pos: &pos,
                terrain: &t,
                radio: &r,
                cuts: &[],
                ni_dbm: &ni,
            });
            assert_eq!(c.directed(0, 1), want, "SINR {sinr}");
            assert!(
                c.directed(1, 0),
                "a receiver's level never changes its outgoing link"
            );
            assert_eq!(c.linked(0, 1), want);
            assert_eq!(c.component(1), if want { 0 } else { 1 });
        }
    }

    #[test]
    fn a_stronger_signal_burns_through_the_same_interference() {
        let (t, r) = (flat(), radio_1s());
        let far = [at(1000.0, 1000.0), at(3000.0, 1000.0)];
        let near = [far[0], at(2000.0, 1000.0)];
        let power = r.received_dbm(0, 1, pair_loss(&t, &far, 0, 1, &r));
        let ni = [r.noise_floor_dbm, power - 10.0];
        let mut c = LinkCache::new_with_ni(&far, &t, &r, &[], &ni);
        assert!(!c.directed(0, 1) && c.directed(1, 0));
        c.refresh(&Air {
            seed: 1,
            tick: 1,
            stagger: 1,
            pos: &near,
            terrain: &t,
            radio: &r,
            cuts: &[],
            ni_dbm: &ni,
        });
        assert!(c.linked(0, 1));
        assert!(c.sinr_db(0, 1, &r, ni[1]) > 16.0);
    }

    proptest! {
        #[test]
        fn components_are_the_reachability_classes_labeled_by_their_lowest_id(xs in prop::collection::vec((0.0..40_000.0f64, 0.0..40_000.0f64), 2..12)) {
            let pos: Vec<Vec3> = xs.iter().map(|&(e, n)| at(e, n)).collect();
            let c = LinkCache::new(&pos, &flat(), &radio_1s(), &[]);
            let n = pos.len();
            // Union-find over the linked pairs, merging towards the lower id.
            let mut root: Vec<usize> = (0..n).collect();
            fn find(root: &[usize], mut i: usize) -> usize { while root[i] != i { i = root[i]; } i }
            for i in 0..n { for j in i + 1..n { if c.linked(i, j) { let (a, b) = (find(&root, i), find(&root, j)); root[a.max(b)] = a.min(b); } } }
            for i in 0..n { prop_assert_eq!(c.component(i) as usize, find(&root, i)); prop_assert!(!c.linked(i, i)); }
        }
    }
}
