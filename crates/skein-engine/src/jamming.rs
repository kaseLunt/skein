//! Engine-owned environmental sources, exercise inputs and deterministic path-loss cache.
//! Source data never enters an autonomy view. The physical model lives in `interference`.

use crate::interference::{self, InterferenceSource};
use crate::links;
use crate::scenario::{Scenario, tick_of};
use serde::{Deserialize, Serialize};
use skein_model::geom::{Vec2, Vec3};
use skein_model::radio::{self, RadioParams};
use skein_model::radio_observation::RadioObservation;
use skein_model::terrain::Terrain;
use std::collections::BTreeMap;

pub const MAX_JAMMERS: usize = 4;
fn height() -> f64 {
    2.0
}
fn power() -> f64 {
    10.0
}
fn gain() -> f64 {
    3.0
}
fn bandwidth() -> f64 {
    80.0
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct JammerSpec {
    pub site: Vec2,
    #[serde(default = "height")]
    pub height_m: f64,
    #[serde(default = "power")]
    pub power_w: f64,
    #[serde(default = "gain")]
    pub gain_dbi: f64,
    #[serde(default = "bandwidth")]
    pub bandwidth_mhz: f64,
    pub on: Vec<[f64; 2]>,
}

impl JammerSpec {
    pub fn active(&self, tick: u64) -> bool {
        self.on
            .iter()
            .any(|[a, b]| tick_of(*a) <= tick && tick < tick_of(*b))
    }
    pub fn source(&self, terrain: &Terrain) -> InterferenceSource {
        InterferenceSource {
            pos: self
                .site
                .with_up(terrain.height_at(self.site) + self.height_m),
            power_w: self.power_w,
            gain_dbi: self.gain_dbi,
            bandwidth_mhz: self.bandwidth_mhz,
        }
    }
    pub fn validate(&self, terrain: &Terrain) -> Result<(), String> {
        if !(self.site.e.is_finite() && self.site.n.is_finite() && terrain.contains(self.site)) {
            return Err("jammer site must be on the terrain tile".into());
        }
        if !(self.height_m.is_finite() && self.height_m > 0.0 && self.height_m <= 500.0) {
            return Err("jammer height_m must be in (0, 500]".into());
        }
        self.source(terrain).validate()?;
        for [from, to] in &self.on {
            if !(from.is_finite()
                && to.is_finite()
                && *from >= 0.0
                && *from < *to
                && tick_of(*from) < tick_of(*to))
            {
                return Err(
                    "jammer on windows need 0 <= start_s < end_s and at least one tick".into(),
                );
            }
        }
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub enum ExerciseInput {
    PlaceJammer { site: Vec2, power_w: f64 },
    LiftJammer { id: u32 },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ScheduledExercise {
    pub tick: u64,
    pub exercise: ExerciseInput,
}

/// Existing `{tick,input}` entries stay byte-for-byte valid JSON; exercise entries are engine-only.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum InputEntry {
    Operator(skein_model::msg::ScheduledInput),
    Exercise(ScheduledExercise),
}

impl<'de> Deserialize<'de> for InputEntry {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Operator {
            tick: u64,
            input: skein_model::msg::OperatorInput,
        }
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum Entry {
            Operator(Operator),
            Exercise(ScheduledExercise),
        }
        let entry = Entry::deserialize(d)?;
        match entry {
            Entry::Operator(Operator { tick, input }) => {
                Ok(Self::Operator(skein_model::msg::ScheduledInput {
                    tick,
                    input,
                }))
            }
            Entry::Exercise(exercise) => Ok(Self::Exercise(exercise)),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PlacedJammer {
    pub id: u32,
    pub spec: JammerSpec,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct CachedSource {
    id: u32,
    source: InterferenceSource,
    loss_db: Vec<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct TrueMeasurement {
    pub tick: u64,
    pub pos: Vec3,
    pub true_dbm: f64,
    pub measured_dbm: f64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct JammingEvidence {
    pub explained_raises: u64,
    pub noise_explained_raises: u64,
    pub unexplained_raises: u64,
    pub quiet_raised_ticks: u64,
    pub first_active_tick: Option<u64>,
    pub first_raised_tick: Option<u64>,
    pub jammed_node_ticks: u64,
    pub deaf_node_ticks: u64,
    pub jammed_inside_footprint_node_ticks: u64,
    pub jammed_outside_footprint_node_ticks: u64,
    /// First quiet-region violation: (evaluation tick, reporter, heartbeat sent tick).
    pub first_quiet_raise: Option<(u64, u32, u64)>,
    pub activation_started: u64,
    pub activation_met: u64,
    pub activation_timeouts: u64,
    pub activation_censored: u64,
    pub max_raise_delay_ticks: u64,
    /// Raised cells sampled at 1 Hz; footprint comparison is the union of source footprints at 250 m AGL.
    pub raised_cell_samples: u64,
    pub raised_inside_footprint_samples: u64,
    pub raised_outside_footprint_samples: u64,
}

/// Persistent radio-only state: a combined format-9 layout. Derived NI stays in Sim scratch.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct JammingState {
    pub placed: Vec<PlacedJammer>,
    pub lifted: Vec<u32>,
    pub next_id: u32,
    pub pending: Vec<ScheduledExercise>,
    cache: Vec<CachedSource>,
    pub observations: Vec<RadioObservation>,
    pub measurements: Vec<Vec<TrueMeasurement>>,
    pub evidence: JammingEvidence,
    pub last_active_tick: Option<u64>,
    pub noise_explained_reports: Vec<(u32, u64)>,
    pub previous_active_ids: Vec<u32>,
    pub pending_activation: Vec<(u32, u64)>,
}

impl JammingState {
    pub fn initialize(&mut self, sc: &Scenario, nodes: usize) {
        self.next_id = sc.jammers.len() as u32 + 1;
        self.observations
            .resize_with(nodes, RadioObservation::default);
        self.measurements.resize_with(nodes, Vec::new);
    }

    /// Includes inactive scripted sources. A lifted scripted id never returns at a later window.
    pub fn sources<'a>(&'a self, sc: &'a Scenario) -> Vec<(u32, &'a JammerSpec, bool)> {
        let mut result: Vec<_> = sc
            .jammers
            .iter()
            .enumerate()
            .filter(|(i, _)| !self.lifted.contains(&(*i as u32 + 1)))
            .map(|(i, s)| (i as u32 + 1, s, false))
            .collect();
        result.extend(self.placed.iter().map(|p| (p.id, &p.spec, true)));
        result.sort_by_key(|(id, _, _)| *id);
        result
    }

    pub fn active(
        &self,
        sc: &Scenario,
        terrain: &Terrain,
        tick: u64,
    ) -> Vec<(u32, InterferenceSource)> {
        self.sources(sc)
            .into_iter()
            .filter(|(_, s, live)| *live || s.active(tick))
            .map(|(id, s, _)| (id, s.source(terrain)))
            .collect()
    }

    pub fn apply(
        &mut self,
        input: &ExerciseInput,
        sc: &Scenario,
        terrain: &Terrain,
    ) -> Result<(), String> {
        if sc.channel.is_ideal() {
            return Err("exercise jammers need the radio channel".into());
        }
        match *input {
            ExerciseInput::PlaceJammer { site, power_w } => {
                if self.sources(sc).len() >= MAX_JAMMERS {
                    return Err("at most four jammers may exist; lift one first".into());
                }
                let spec = JammerSpec {
                    site,
                    height_m: height(),
                    power_w,
                    gain_dbi: gain(),
                    bandwidth_mhz: bandwidth(),
                    on: Vec::new(),
                };
                spec.validate(terrain)?;
                let next = self
                    .next_id
                    .checked_add(1)
                    .ok_or("jammer id space exhausted")?;
                self.placed.push(PlacedJammer {
                    id: self.next_id,
                    spec,
                });
                self.next_id = next;
            }
            ExerciseInput::LiftJammer { id } => {
                if !self.sources(sc).iter().any(|(i, _, _)| *i == id) {
                    return Err(format!("jammer {id} does not exist or was already lifted"));
                }
                if id <= sc.jammers.len() as u32 {
                    self.lifted.push(id);
                    self.lifted.sort_unstable();
                } else {
                    self.placed.retain(|p| p.id != id);
                }
                self.cache.retain(|c| c.id != id);
            }
        }
        Ok(())
    }

    /// Transactionally validate the whole future queue: insertion order within a tick matters.
    pub fn schedule(
        &mut self,
        input: ScheduledExercise,
        sc: &Scenario,
        terrain: &Terrain,
    ) -> Result<(), String> {
        let mut pending = self.pending.clone();
        let at = pending.partition_point(|s| s.tick <= input.tick);
        pending.insert(at, input);
        let mut prospective = self.clone();
        for s in &pending {
            prospective.apply(&s.exercise, sc, terrain)?;
        }
        self.pending = pending;
        Ok(())
    }

    pub fn apply_due(&mut self, tick: u64, sc: &Scenario, terrain: &Terrain) {
        let due = self.pending.partition_point(|s| s.tick <= tick);
        let inputs: Vec<_> = self.pending.drain(..due).collect();
        for s in inputs {
            // All queue edits are validated transactionally; snapshot validation repeats that check.
            self.apply(&s.exercise, sc, terrain)
                .expect("validated exercise queue");
        }
    }

    pub fn refresh(
        &mut self,
        sc: &Scenario,
        terrain: &Terrain,
        pos: &[Vec3],
        tick: u64,
        stagger: u64,
        out: &mut Vec<f64>,
    ) {
        let active = self.active(sc, terrain, tick);
        self.cache
            .retain(|c| active.iter().any(|(id, _)| *id == c.id));
        for (id, source) in active {
            if let Some(c) = self.cache.iter_mut().find(|c| c.id == id) {
                for (node, &at) in pos.iter().enumerate() {
                    // Refresh every measured receiver now: its noisy observation and the gate's
                    // exact point query refer to the same antenna position, even across a ridge.
                    let phase =
                        ((u64::from(id) - 1) * pos.len() as u64 + node as u64) % stagger.max(1);
                    if links::due(phase as usize, tick, stagger)
                        || (tick + node as u64).is_multiple_of(10)
                    {
                        c.loss_db[node] = radio::link_loss_db(terrain, source.pos, at, &sc.radio);
                    }
                }
            } else {
                let loss_db = pos
                    .iter()
                    .map(|&at| radio::link_loss_db(terrain, source.pos, at, &sc.radio))
                    .collect();
                self.cache.push(CachedSource {
                    id,
                    source,
                    loss_db,
                });
            }
        }
        self.cache.sort_by_key(|c| c.id);
        for first in 0..self.cache.len() {
            let (before, after) = self.cache.split_at_mut(first + 1);
            for other in after {
                if other.source.pos == before[first].source.pos {
                    other.loss_db.clone_from(&before[first].loss_db);
                }
            }
        }
        self.fill_ni(&sc.radio, pos, out);
    }

    /// Reconstruct scratch after restore without refreshing persistent losses or changing the digest.
    pub fn fill_ni(&self, radio: &RadioParams, pos: &[Vec3], out: &mut Vec<f64>) {
        let sources: Vec<_> = self.cache.iter().map(|c| c.source.clone()).collect();
        if sources.is_empty() {
            interference::ni_by_node(radio, &sources, pos, &|_, _| unreachable!(), out);
            return;
        }
        // Exact-position keys avoid a callback-order dependency. Co-located receivers can have
        // different cached histories: evaluate each node separately when positions coincide.
        let key = |p: Vec3| (p.e.to_bits(), p.n.to_bits(), p.u.to_bits());
        let receivers: BTreeMap<_, _> = pos.iter().enumerate().map(|(i, &p)| (key(p), i)).collect();
        if receivers.len() != pos.len() {
            out.clear();
            for (node, &at) in pos.iter().enumerate() {
                out.push(interference::ni_at(
                    radio,
                    &sources,
                    at,
                    radio.gain_dbi(node as u32),
                    &|from, _| {
                        self.cache
                            .iter()
                            .find(|c| c.source.pos == from)
                            .expect("active source")
                            .loss_db[node]
                    },
                ));
            }
            return;
        }
        interference::ni_by_node(
            radio,
            &sources,
            pos,
            &|from, to| {
                self.cache
                    .iter()
                    .find(|c| c.source.pos == from)
                    .expect("active source")
                    .loss_db[receivers[&key(to)]]
            },
            out,
        );
    }

    pub fn validate(
        &self,
        sc: &Scenario,
        terrain: &Terrain,
        nodes: usize,
        tick: u64,
    ) -> Result<(), String> {
        let fail = || "corrupt jamming state".to_string();
        if self.next_id <= sc.jammers.len() as u32
            || self.observations.len() != nodes
            || self.measurements.len() != nodes
            || self.sources(sc).len() > MAX_JAMMERS
            || self
                .lifted
                .iter()
                .any(|&id| id == 0 || id > sc.jammers.len() as u32)
            || self.lifted.windows(2).any(|w| w[0] >= w[1])
        {
            return Err(fail());
        }
        let mut last = sc.jammers.len() as u32;
        for p in &self.placed {
            if p.id <= last || p.id >= self.next_id {
                return Err(fail());
            }
            p.spec.validate(terrain)?;
            last = p.id;
        }
        let active = self.active(sc, terrain, tick);
        if self.cache.len() != active.len() {
            return Err(fail());
        }
        for (c, (id, source)) in self.cache.iter().zip(active) {
            if c.id != id
                || c.source != source
                || c.loss_db.len() != nodes
                || c.loss_db.iter().any(|v| !v.is_finite())
            {
                return Err(fail());
            }
        }
        for (node, o) in self.observations.iter().enumerate() {
            if o.measurement
                .is_some_and(|m| !m.noise_dbm.is_finite() || m.tick > tick)
                || o.neighbors.windows(2).any(|w| w[0].node >= w[1].node)
                || o.neighbors.iter().any(|n| {
                    n.node as usize >= nodes
                        || n.node as usize == node
                        || !n.received_dbm.is_finite()
                        || n.heard_tick > tick
                })
            {
                return Err(fail());
            }
        }
        for samples in &self.measurements {
            if samples.len() > 4
                || samples.windows(2).any(|w| w[0].tick >= w[1].tick)
                || samples.iter().any(|s| {
                    s.tick > tick
                        || ![s.pos.e, s.pos.n, s.pos.u, s.true_dbm, s.measured_dbm]
                            .iter()
                            .all(|v| v.is_finite())
                })
            {
                return Err(fail());
            }
        }
        if self.pending.windows(2).any(|w| w[0].tick > w[1].tick)
            || self
                .pending
                .iter()
                .any(|p| p.tick <= tick || p.tick > tick_of(sc.duration_s))
        {
            return Err(fail());
        }
        let mut prospective = self.clone();
        for p in &self.pending {
            prospective.apply(&p.exercise, sc, terrain)?;
        }
        Ok(())
    }
}

impl crate::channel::RadioChannel {
    /// Own radio observations at step 4. Reception power is link-layer sensing, independent of PER.
    pub(crate) fn observe_radio(&mut self, air: &crate::channel::Air<'_>, transmitted: &[bool]) {
        use skein_model::radio_observation::{RadioMeasurement, RadioNeighbor};
        use skein_model::rng::{self, Stream};
        let noise = |node: usize, index: u64| {
            2.0 * rng::normal(
                rng::draw(air.seed, Stream::RadioMeasure, node as u64, air.tick, index),
                rng::draw(
                    air.seed,
                    Stream::RadioMeasure,
                    node as u64,
                    air.tick,
                    index + 1,
                ),
            )
        };
        for node in 0..air.pos.len() {
            self.jamming.observations[node]
                .neighbors
                .retain(|n| air.tick.saturating_sub(n.heard_tick) <= 50);
            if (air.tick + node as u64).is_multiple_of(10) {
                let true_dbm = air.ni_dbm[node];
                let measured_dbm = true_dbm + noise(node, 0);
                self.jamming.observations[node].measurement = Some(RadioMeasurement {
                    tick: air.tick,
                    noise_dbm: measured_dbm,
                });
                let samples = &mut self.jamming.measurements[node];
                if samples.len() == 4 {
                    samples.remove(0);
                }
                samples.push(TrueMeasurement {
                    tick: air.tick,
                    pos: air.pos[node],
                    true_dbm,
                    measured_dbm,
                });
            }
            for (from, &sent) in transmitted.iter().enumerate() {
                if !sent || !self.links().directed(from, node) {
                    continue;
                }
                let received_dbm = self.links().received_dbm(from, node, air.radio)
                    + noise(node, 2 + 2 * from as u64);
                let neighbors = &mut self.jamming.observations[node].neighbors;
                let entry = RadioNeighbor {
                    node: from as u32,
                    received_dbm,
                    heard_tick: air.tick,
                };
                match neighbors.binary_search_by_key(&(from as u32), |n| n.node) {
                    Ok(i) => neighbors[i] = entry,
                    Err(i) => neighbors.insert(i, entry),
                }
            }
        }
    }
}
