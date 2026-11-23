//! Scenario files and the loaded bundle the engine runs.

use crate::TICK_HZ;
use serde::{Deserialize, Serialize};
use skein_autonomy::central;
use skein_model::geom::Vec2;
use skein_model::mission::MissionArea;
use skein_model::msg::{NodeId, PatrolArea};
use skein_model::params::{
    Allocation, CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams,
};
use skein_model::radio::RadioParams;
use skein_model::roads::{RoadError, RoadGraph};
use skein_model::terrain::{Terrain, TerrainError};

pub const SCENARIO_FORMAT: &str = "skein-scenario-v1";
/// Longest accepted scenario, seconds.
pub const MAX_DURATION_S: f64 = 1_000_000.0;
/// Largest accepted `fleet.count`, every group's drones together (`Fleet::count`).
pub const MAX_DRONES: u32 = 10_000;
/// Largest accepted `vehicles.count`.
pub const MAX_VEHICLES: u32 = 10_000;
/// The largest fleet the radio channel takes (499,500 pairs), a sanity bound like `MAX_DRONES`.
pub const MAX_RADIO_DRONES: u32 = 1_000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub format: String,
    pub name: String,
    /// Terrain header file, relative to the scenario file.
    pub terrain: String,
    /// Road graph file, relative to the scenario file.
    pub roads: String,
    pub duration_s: f64,
    pub ground_station: Vec2,
    pub fleet: Fleet,
    pub vehicles: VehicleSpec,
    pub patrol: PatrolArea,
    /// Mission areas and their priorities (spec §5.5); none means the whole tile at priority 1.
    #[serde(default)]
    pub areas: Vec<MissionArea>,
    #[serde(default)]
    pub drone: DroneParams,
    #[serde(default)]
    pub sensor: SensorParams,
    #[serde(default)]
    pub tracking: TrackingParams,
    #[serde(default)]
    pub search: SearchParams,
    #[serde(default)]
    pub custody: CustodyParams,
    #[serde(default, skip_serializing_if = "ChannelKind::is_ideal")]
    pub channel: ChannelKind,
    #[serde(default, skip_serializing_if = "RadioParams::is_default")]
    pub radio: RadioParams,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mast: Option<MastSpec>,
    /// Scripted link cuts. They may overlap in time and name the same pairs: at a tick, a link is
    /// down while any active cut separates its ends, so the downed set is the union of the cuts'.
    /// A cut naming every node, the station included, separates no pair and downs nothing.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub link_cuts: Vec<LinkCut>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub jammers: Vec<crate::jamming::JammerSpec>,
}

/// Which channel carries messages (M2 spec §3.1). The ideal channel delivers everything at the next
/// tick; the radio channel delivers within the sender's two-way component.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChannelKind {
    #[default]
    Ideal,
    Radio,
}

impl ChannelKind {
    pub fn is_ideal(&self) -> bool {
        *self == Self::Ideal
    }
}

/// The tethered mast (M2 spec §3.3): the station's antenna height from `up_at_s` on. The climb is
/// not modeled. Validation refuses a mast below the radio's `station_antenna_m`, which raising would
/// lower; one level with it is a no-op.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MastSpec {
    pub height_m: f64,
    pub up_at_s: f64,
}

/// A scripted link cut (M2 spec §3.4, step 3). Over `[from_s, to_s)`, every link with exactly one
/// endpoint in `nodes` is down.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LinkCut {
    pub nodes: Vec<NodeId>,
    pub from_s: f64,
    pub to_s: f64,
}

/// Seconds as the tick they fall on.
pub fn tick_of(s: f64) -> u64 {
    (s * f64::from(TICK_HZ)).round() as u64
}

impl LinkCut {
    pub fn active(&self, tick: u64) -> bool {
        tick_of(self.from_s) <= tick && tick < tick_of(self.to_s)
    }
}

/// The decision policy every drone of a fleet group runs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Policy {
    /// M0: random waypoints inside the patrol area, reporting every track observed.
    #[default]
    Patrol,
    /// M1: search the mission areas and hold custody of tracks (spec §6.4–6.6).
    Custody,
}

/// One launch group of the fleet (M2 spec §14, D23): `count` drones launched within `launch_radius`
/// of `launch_center`, each running `policy`'s brain.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FleetSpec {
    pub count: u32,
    pub launch_center: Vec2,
    pub launch_radius: f64,
    #[serde(default)]
    pub policy: Policy,
}

/// The fleet (M2 spec §14, D23): one group, written as an object as every scenario before fleet groups
/// is, or a list of groups. Drone ids run in group order from 1, and launch draws stay keyed by drone
/// id. A one-group fleet serializes as the object it was read from, so no digest moves.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Fleet {
    One(FleetSpec),
    Groups(Vec<FleetSpec>),
}

impl<'de> Deserialize<'de> for Fleet {
    /// An object is one group and an array a list. The visitor hands the file's own stream to
    /// `FleetSpec`'s derived code, so a misspelled or repeated field is refused by name at its line and
    /// column, as before fleet groups. `#[serde(untagged)]` would say only "did not match any
    /// variant", and a JSON value in between would keep a repeated field's last value.
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct FleetVisitor;
        impl<'de> serde::de::Visitor<'de> for FleetVisitor {
            type Value = Fleet;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a fleet group (an object) or a list of groups")
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(self, map: A) -> Result<Fleet, A::Error> {
                FleetSpec::deserialize(serde::de::value::MapAccessDeserializer::new(map))
                    .map(Fleet::One)
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(self, seq: A) -> Result<Fleet, A::Error> {
                Vec::<FleetSpec>::deserialize(serde::de::value::SeqAccessDeserializer::new(seq))
                    .map(Fleet::Groups)
            }
        }
        d.deserialize_any(FleetVisitor)
    }
}

impl Fleet {
    /// The groups, in id order: one for the object form.
    pub fn groups(&self) -> &[FleetSpec] {
        match self {
            Self::One(g) => std::slice::from_ref(g),
            Self::Groups(v) => v,
        }
    }

    /// N, every group's drones. Validation bounds the sum by `MAX_DRONES`; it saturates only on a file
    /// validation refuses.
    pub fn count(&self) -> u32 {
        self.groups()
            .iter()
            .fold(0u32, |n, g| n.saturating_add(g.count))
    }

    /// The 0-based group of drone `id` (ids from 1, in group order); `None` outside the fleet.
    pub fn group_of(&self, id: NodeId) -> Option<usize> {
        let mut end = 0u32;
        for (i, g) in self.groups().iter().enumerate() {
            end = end.saturating_add(g.count);
            if (1..=end).contains(&id) {
                return Some(i);
            }
        }
        None
    }

    /// An object-form fleet's one group, to change in place (tests and the CLI's arms).
    pub fn one_mut(&mut self) -> Option<&mut FleetSpec> {
        match self {
            Self::One(g) => Some(g),
            Self::Groups(_) => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VehicleSpec {
    pub count: u32,
    /// Road edges vehicles start on (spec §5.5 "start roads"); empty means any edge.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub start_edges: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum ScenarioError {
    Json(String),
    Terrain(TerrainError),
    Roads(RoadError),
    Invalid(String),
}

impl std::fmt::Display for ScenarioError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Json(m) => write!(f, "scenario JSON: {m}"),
            Self::Terrain(e) => write!(f, "terrain: {e}"),
            Self::Roads(e) => write!(f, "roads: {e}"),
            Self::Invalid(m) => write!(f, "invalid scenario: {m}"),
        }
    }
}

impl std::error::Error for ScenarioError {}

impl Scenario {
    pub fn from_json(json: &str) -> Result<Self, ScenarioError> {
        serde_json::from_str(json).map_err(|e| ScenarioError::Json(e.to_string()))
    }

    /// The station's antenna height above the ground at `tick`, m: the mast's once it is up.
    pub fn antenna_m(&self, tick: u64) -> f64 {
        match self.mast {
            Some(m) if tick >= tick_of(m.up_at_s) => m.height_m,
            _ => self.radio.station_antenna_m,
        }
    }

    /// For each link cut active at `tick`, which nodes lie on its cut side, indexed by node id.
    /// - `nodes` is `fleet.count + 1`: index 0 is the station, and 1..=N the drones. Validation then
    ///   guarantees that every id a cut names fits.
    /// - A shorter `nodes` would drop ids and give another partition, so a debug build refuses one
    ///   that any cut, active or not, overruns.
    pub fn active_cuts(&self, tick: u64, nodes: usize) -> Vec<Vec<bool>> {
        debug_assert!(
            self.link_cuts
                .iter()
                .flat_map(|c| &c.nodes)
                .all(|&n| (n as usize) < nodes),
            "active_cuts takes fleet.count + 1 = {} nodes, found {nodes}, which drops a cut's node",
            u64::from(self.fleet.count()) + 1
        );
        self.link_cuts
            .iter()
            .filter(|c| c.active(tick))
            .map(|c| {
                let mut side = vec![false; nodes];
                for &n in &c.nodes {
                    if let Some(s) = side.get_mut(n as usize) {
                        *s = true;
                    }
                }
                side
            })
            .collect()
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct ScenarioBundle {
    pub scenario: Scenario,
    pub terrain: Terrain,
    pub roads: RoadGraph,
}

fn invalid(message: String) -> Result<(), ScenarioError> {
    Err(ScenarioError::Invalid(message))
}

impl ScenarioBundle {
    pub fn from_parts(
        scenario_json: &str,
        terrain_header_json: &str,
        height_bytes: &[u8],
        roads_json: &str,
    ) -> Result<Self, ScenarioError> {
        let scenario = Scenario::from_json(scenario_json)?;
        let terrain = Terrain::from_parts(terrain_header_json, height_bytes)
            .map_err(ScenarioError::Terrain)?;
        let roads = RoadGraph::from_json(roads_json).map_err(ScenarioError::Roads)?;
        let bundle = Self {
            scenario,
            terrain,
            roads,
        };
        bundle.validate()?;
        Ok(bundle)
    }

    pub fn validate(&self) -> Result<(), ScenarioError> {
        let s = &self.scenario;
        if s.format != SCENARIO_FORMAT {
            return invalid(format!(
                "expected format {SCENARIO_FORMAT}, found {}",
                s.format
            ));
        }
        if !(s.duration_s.is_finite() && s.duration_s > 0.0) {
            return invalid(format!(
                "duration_s must be positive, found {}",
                s.duration_s
            ));
        }
        // Sanity bounds: far beyond any real scenario, they turn a corrupt file into a clear error.
        if s.duration_s > MAX_DURATION_S {
            return invalid(format!(
                "duration_s must be at most {MAX_DURATION_S}, found {}",
                s.duration_s
            ));
        }
        let groups = s.fleet.groups();
        if groups.is_empty() {
            return invalid("fleet must list at least one group".into());
        }
        let total: u64 = groups.iter().map(|g| u64::from(g.count)).sum();
        if total > u64::from(MAX_DRONES) {
            return invalid(format!(
                "fleet.count must be at most {MAX_DRONES}, found {total}"
            ));
        }
        // A group's fields are named `fleet.x` in the object form and `fleet[i].x` in a list.
        let label = |i: usize, field: &str| match s.fleet {
            Fleet::One(_) => format!("fleet.{field}"),
            Fleet::Groups(_) => format!("fleet[{i}].{field}"),
        };
        for (i, g) in groups.iter().enumerate() {
            if matches!(s.fleet, Fleet::Groups(_)) && g.count == 0 {
                return invalid(format!("{} must be at least 1", label(i, "count")));
            }
            if !self.terrain.contains(g.launch_center) {
                return invalid(format!(
                    "{} ({:.0}, {:.0}) is outside the {:.0} × {:.0} m tile",
                    label(i, "launch_center"),
                    g.launch_center.e,
                    g.launch_center.n,
                    self.terrain.width_m(),
                    self.terrain.depth_m()
                ));
            }
            if !(g.launch_radius.is_finite() && g.launch_radius >= 0.0) {
                return invalid(format!(
                    "{} must be non-negative, found {}",
                    label(i, "launch_radius"),
                    g.launch_radius
                ));
            }
        }
        if s.vehicles.count > MAX_VEHICLES {
            return invalid(format!(
                "vehicles.count must be at most {MAX_VEHICLES}, found {}",
                s.vehicles.count
            ));
        }
        for (label, p) in [
            ("ground_station", s.ground_station),
            ("patrol.center", s.patrol.center),
        ] {
            if !self.terrain.contains(p) {
                return invalid(format!(
                    "{label} ({:.0}, {:.0}) is outside the {:.0} × {:.0} m tile",
                    p.e,
                    p.n,
                    self.terrain.width_m(),
                    self.terrain.depth_m()
                ));
            }
        }
        if !(s.patrol.radius.is_finite() && s.patrol.radius > 0.0) {
            return invalid(format!(
                "patrol.radius must be positive, found {}",
                s.patrol.radius
            ));
        }
        if s.vehicles.count > 0 && self.roads.is_empty() {
            return invalid(format!(
                "vehicles.count is {} but the road graph is empty",
                s.vehicles.count
            ));
        }
        let edges = self.roads.edges().len();
        if let Some(e) = s
            .vehicles
            .start_edges
            .iter()
            .find(|&&e| e as usize >= edges)
        {
            return invalid(format!(
                "vehicles.start_edges names edge {e}, but the road graph has {edges} edges"
            ));
        }
        for (i, area) in s.areas.iter().enumerate() {
            area.validate(&format!("areas[{i}]"))
                .map_err(ScenarioError::Invalid)?;
        }
        s.drone.validate().map_err(ScenarioError::Invalid)?;
        s.sensor.validate().map_err(ScenarioError::Invalid)?;
        s.tracking.validate().map_err(ScenarioError::Invalid)?;
        s.search.validate().map_err(ScenarioError::Invalid)?;
        s.custody.validate().map_err(ScenarioError::Invalid)?;
        s.radio.validate().map_err(ScenarioError::Invalid)?;
        if s.channel.is_ideal() && !s.jammers.is_empty() {
            return invalid("jammers need \"channel\": \"radio\"".into());
        }
        if s.jammers.len() > crate::jamming::MAX_JAMMERS {
            return invalid("at most four jammers may exist".into());
        }
        for (i, jammer) in s.jammers.iter().enumerate() {
            jammer
                .validate(&self.terrain)
                .map_err(|e| ScenarioError::Invalid(format!("jammers[{i}]: {e}")))?;
        }
        if s.channel.is_ideal() && (s.mast.is_some() || !s.link_cuts.is_empty()) {
            return invalid("mast and link_cuts need \"channel\": \"radio\"".into());
        }
        if !s.channel.is_ideal() && s.fleet.count() > MAX_RADIO_DRONES {
            return invalid(format!(
                "the radio channel takes at most {MAX_RADIO_DRONES} drones, found {}",
                s.fleet.count()
            ));
        }
        // The station's round under the central allocation counts on a bounded fleet (`central::MAX_DRONES`): a larger
        // one is refused here, where it would otherwise run with the drones past the bound never given an order.
        if s.custody.allocation == Allocation::Central
            && s.fleet.count() as usize > central::MAX_DRONES
        {
            return invalid(format!(
                "custody.allocation central takes at most {} drones, found {}",
                central::MAX_DRONES,
                s.fleet.count()
            ));
        }
        if let Some(m) = s.mast
            && !(m.height_m.is_finite()
                && m.height_m > 0.0
                && m.height_m <= 500.0
                && m.up_at_s.is_finite()
                && m.up_at_s >= 0.0)
        {
            return invalid(format!(
                "mast needs height_m in (0, 500] and up_at_s ≥ 0, found {} and {}",
                m.height_m, m.up_at_s
            ));
        }
        if let Some(m) = s.mast
            && m.height_m < s.radio.station_antenna_m
        {
            return invalid(format!(
                "mast.height_m must be at least radio.station_antenna_m ({} m), which raising it \
                 would lower, found {}",
                s.radio.station_antenna_m, m.height_m
            ));
        }
        for (i, c) in s.link_cuts.iter().enumerate() {
            if c.nodes.is_empty() {
                return invalid(format!("link_cuts[{i}].nodes must not be empty"));
            }
            if let Some(n) = c.nodes.iter().find(|&&n| n > s.fleet.count()) {
                return invalid(format!(
                    "link_cuts[{i}].nodes names node {n}, but the fleet has {} drones",
                    s.fleet.count()
                ));
            }
            if !(c.from_s.is_finite() && c.to_s.is_finite() && 0.0 <= c.from_s && c.from_s < c.to_s)
            {
                return invalid(format!(
                    "link_cuts[{i}] needs 0 ≤ from_s < to_s, found {} and {}",
                    c.from_s, c.to_s
                ));
            }
            // A cut acts on whole ticks, [tick_of(from_s), tick_of(to_s)), so one shorter is refused.
            let (from, to) = (tick_of(c.from_s), tick_of(c.to_s));
            if from >= to {
                return invalid(format!(
                    "link_cuts[{i}] spans no whole tick: {} s and {} s fall on ticks {from} and {to}",
                    c.from_s, c.to_s
                ));
            }
        }
        Ok(())
    }

    pub fn duration_ticks(&self) -> u64 {
        (self.scenario.duration_s * f64::from(TICK_HZ)).round() as u64
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::test_ridges_files;

    fn with(edit: impl FnOnce(&mut Scenario)) -> Result<ScenarioBundle, ScenarioError> {
        let f = test_ridges_files();
        let mut s = Scenario::from_json(&f.scenario_json).unwrap();
        edit(&mut s);
        ScenarioBundle::from_parts(
            &serde_json::to_string(&s).unwrap(),
            &f.terrain_header_json,
            &f.heights,
            &f.roads_json,
        )
    }

    fn radio(edit: impl FnOnce(&mut Scenario)) -> Result<ScenarioBundle, ScenarioError> {
        with(|s| {
            s.channel = ChannelKind::Radio;
            edit(s);
        })
    }

    fn cut(nodes: Vec<u32>, from_s: f64, to_s: f64) -> LinkCut {
        LinkCut {
            nodes,
            from_s,
            to_s,
        }
    }

    #[test]
    fn the_radio_sections_parse_strictly_and_stay_out_of_ideal_files() {
        let f = test_ridges_files();
        assert!(!f.scenario_json.contains("channel") && !f.scenario_json.contains("radio"));
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        v["channel"] = "radio".into();
        v["radio"] = serde_json::json!({ "p_edge": 0.2 });
        v["mast"] = serde_json::json!({ "height_m": 90.0, "up_at_s": 60.0 });
        v["link_cuts"] = serde_json::json!([{ "nodes": [7, 8], "from_s": 20.0, "to_s": 50.0 }]);
        let s = Scenario::from_json(&v.to_string()).unwrap();
        assert_eq!(
            (s.channel, s.radio.p_edge, s.mast.unwrap().height_m),
            (ChannelKind::Radio, 0.2, 90.0)
        );
        v["radio"] = serde_json::json!({ "p_egde": 0.2 });
        assert!(Scenario::from_json(&v.to_string()).is_err());
        (v["radio"], v["channel"]) = (serde_json::json!({}), "radioo".into());
        assert!(Scenario::from_json(&v.to_string()).is_err());
    }

    #[test]
    fn radio_sections_are_validated_by_name() {
        let msg = |r: Result<ScenarioBundle, ScenarioError>| r.unwrap_err().to_string();
        assert!(
            msg(with(|s| s.mast = Some(MastSpec {
                height_m: 90.0,
                up_at_s: 0.0
            })))
            .contains("\"channel\": \"radio\"")
        );
        assert!(
            msg(radio(|s| s.link_cuts = vec![cut(vec![9], 1.0, 2.0)]))
                .contains("link_cuts[0].nodes names node 9")
        );
        assert!(
            msg(radio(|s| s.link_cuts = vec![cut(vec![1], 2.0, 2.0)]))
                .contains("link_cuts[0] needs 0 ≤ from_s < to_s")
        );
        assert!(msg(radio(|s| s.radio.ramp_db = 0.0)).contains("radio.ramp_db"));
        assert!(
            msg(radio(|s| s.mast = Some(MastSpec {
                height_m: 900.0,
                up_at_s: 0.0
            })))
            .contains("mast needs")
        );
        assert!(radio(|s| s.link_cuts = vec![cut(vec![0, 8], 0.0, 1.0)]).is_ok());
    }

    #[test]
    fn the_mast_and_cuts_act_on_whole_ticks() {
        let b = radio(|s| {
            s.mast = Some(MastSpec {
                height_m: 90.0,
                up_at_s: 60.0,
            });
            s.link_cuts = vec![cut(vec![7, 8], 20.0, 50.0)];
        })
        .unwrap();
        let s = &b.scenario;
        // Before the mast is up, the antenna is the radio section's (the default here).
        assert_eq!(
            (s.antenna_m(599), s.antenna_m(600)),
            (RadioParams::default().station_antenna_m, 90.0)
        );
        assert!(s.active_cuts(199, 9).is_empty() && s.active_cuts(500, 9).is_empty());
        let side = &s.active_cuts(200, 9)[0];
        assert!(side[7] && side[8] && side.iter().filter(|&&x| x).count() == 2);
        assert_eq!(s.active_cuts(499, 9).len(), 1);
    }

    #[test]
    fn a_mast_stands_at_least_as_high_as_the_stations_own_antenna() {
        // On a 30 m tower, a 20 m mast would lower the antenna when raised; one level with it is a
        // no-op, and allowed.
        let on_a_30_m_tower = |height_m| {
            radio(|s| {
                s.radio.station_antenna_m = 30.0;
                s.mast = Some(MastSpec {
                    height_m,
                    up_at_s: 0.0,
                });
            })
        };
        let err = on_a_30_m_tower(20.0).unwrap_err();
        assert!(
            err.to_string()
                .contains("mast.height_m must be at least radio.station_antenna_m"),
            "{err}"
        );
        assert!(on_a_30_m_tower(30.0).is_ok());
    }

    #[test]
    fn a_link_cut_must_span_a_whole_tick() {
        // 0.01 and 0.04 s both fall on tick 0, so [0, 0) holds no tick: refused, not rounded up.
        // 0.04 to 0.06 s is [0, 1), one tick.
        let err = radio(|s| s.link_cuts = vec![cut(vec![1], 1.0, 2.0), cut(vec![1], 0.01, 0.04)])
            .unwrap_err();
        assert!(
            err.to_string().contains("link_cuts[1] spans no whole tick"),
            "{err}"
        );
        let b = radio(|s| s.link_cuts = vec![cut(vec![1], 0.04, 0.06)]).unwrap();
        let c = &b.scenario.link_cuts[0];
        assert!(c.active(0) && !c.active(1));
    }

    #[test]
    #[cfg(debug_assertions)]
    #[should_panic(expected = "active_cuts takes fleet.count + 1 = 9 nodes, found 8")]
    fn a_debug_build_refuses_active_cuts_too_short_for_the_nodes_cut() {
        // Passing fleet.count (8) would drop node 8, giving another partition; the station makes
        // it 9. The call is refused at any tick, before the cut starts too.
        let b = radio(|s| s.link_cuts = vec![cut(vec![7, 8], 20.0, 50.0)]).unwrap();
        b.scenario.active_cuts(0, 8);
    }

    #[test]
    fn every_radio_refusal_has_its_reason_and_the_bounds_pass() {
        let msg = |r: Result<ScenarioBundle, ScenarioError>| r.unwrap_err().to_string();
        let mast = |height_m, up_at_s| Some(MastSpec { height_m, up_at_s });
        // Cuts, like the mast, need the radio channel; a cut names at least one node, and each cut
        // is named by its index.
        assert!(
            msg(with(|s| s.link_cuts = vec![cut(vec![1], 1.0, 2.0)]))
                .contains("mast and link_cuts need \"channel\": \"radio\"")
        );
        assert!(
            msg(radio(|s| s.link_cuts = vec![cut(vec![], 1.0, 2.0)]))
                .contains("link_cuts[0].nodes must not be empty")
        );
        let second = |c| radio(|s| s.link_cuts = vec![cut(vec![1], 1.0, 2.0), c]);
        assert!(msg(second(cut(vec![1], -1.0, 2.0))).contains("link_cuts[1] needs"));
        assert!(msg(second(cut(vec![1], 3.0, 2.0))).contains("link_cuts[1] needs"));
        // The mast: a height in (0, 500] m, raised at a time ≥ 0.
        assert!(
            msg(radio(|s| s.mast = mast(0.0, 0.0))).contains("mast needs height_m in (0, 500]")
        );
        assert!(msg(radio(|s| s.mast = mast(500.1, 0.0))).contains("mast needs"));
        assert!(msg(radio(|s| s.mast = mast(90.0, -1.0))).contains("up_at_s ≥ 0"));
        assert!(radio(|s| s.mast = mast(500.0, 0.0)).is_ok());
        // JSON cannot write a non-finite number, but a bundle built in code is validated too.
        let mut b = radio(|_| {}).unwrap();
        b.scenario.link_cuts = vec![cut(vec![1], 1.0, f64::INFINITY)];
        assert!(
            b.validate()
                .unwrap_err()
                .to_string()
                .contains("link_cuts[0] needs")
        );
        (b.scenario.link_cuts, b.scenario.mast) = (Vec::new(), mast(90.0, f64::NAN));
        assert!(b.validate().unwrap_err().to_string().contains("mast needs"));
        // The radio channel's fleet bound; the ideal channel keeps MAX_DRONES.
        assert!(radio(|s| s.fleet.one_mut().unwrap().count = MAX_RADIO_DRONES).is_ok());
        assert!(
            msg(radio(
                |s| s.fleet.one_mut().unwrap().count = MAX_RADIO_DRONES + 1
            ))
            .contains("the radio channel takes at most 1000 drones, found 1001")
        );
        assert!(with(|s| s.fleet.one_mut().unwrap().count = MAX_RADIO_DRONES + 1).is_ok());
        // The mast and the cuts refuse unknown and missing fields.
        let f = test_ridges_files();
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        v["channel"] = "radio".into();
        for (key, bad) in [
            (
                "mast",
                serde_json::json!({ "height_m": 90.0, "up_at_s": 0.0, "climb_s": 5.0 }),
            ),
            ("mast", serde_json::json!({ "height_m": 90.0 })),
            (
                "link_cuts",
                serde_json::json!([{ "nodes": [1], "from_s": 0.0, "to_s": 1.0, "both": true }]),
            ),
            (
                "link_cuts",
                serde_json::json!([{ "nodes": [1], "from_s": 0.0 }]),
            ),
        ] {
            let mut w = v.clone();
            w[key] = bad;
            assert!(Scenario::from_json(&w.to_string()).is_err(), "{w}");
        }
    }

    #[test]
    fn test_world_files_form_a_valid_bundle() {
        let b = with(|_| {}).unwrap();
        assert_eq!(b.terrain.name(), "test-ridges");
        assert_eq!(b.scenario.fleet.count(), 8);
        assert_eq!(b.duration_ticks(), 6000);
        assert!(!b.roads.is_empty());
    }

    #[test]
    fn rejects_points_outside_the_tile() {
        let err = with(|s| s.ground_station = Vec2::new(-10.0, 50.0)).unwrap_err();
        assert!(err.to_string().contains("ground_station"), "{err}");
        let err = with(|s| s.patrol.center = Vec2::new(10_000.0, 50.0)).unwrap_err();
        assert!(err.to_string().contains("patrol.center"), "{err}");
    }

    #[test]
    fn rejects_bad_values() {
        assert!(with(|s| s.duration_s = 0.0).is_err());
        assert!(with(|s| s.patrol.radius = -1.0).is_err());
        assert!(with(|s| s.fleet.one_mut().unwrap().launch_radius = f64::NAN).is_err());
        assert!(with(|s| s.format = "other".into()).is_err());
        let err = with(|s| s.drone.min_agl = 500.0).unwrap_err();
        assert!(err.to_string().contains("min_agl"), "{err}");
        let err = with(|s| s.sensor.max_range_m = -1.0).unwrap_err();
        assert!(err.to_string().contains("sensor.max_range_m"), "{err}");
        let err = with(|s| s.tracking.confirm_window = 1).unwrap_err();
        assert!(err.to_string().contains("tracking.confirm_hits"), "{err}");
    }

    #[test]
    fn sensor_and_tracking_sections_are_optional_and_strict() {
        let f = test_ridges_files();
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        let obj = v.as_object_mut().unwrap();
        obj.remove("sensor");
        obj.remove("tracking");
        let s = Scenario::from_json(&v.to_string()).unwrap();
        assert_eq!(s.sensor, SensorParams::default());
        assert_eq!(s.tracking, TrackingParams::default());
        let typo = f
            .scenario_json
            .replacen("\"max_range_m\"", "\"max_rang_m\"", 1);
        assert!(Scenario::from_json(&typo).is_err());
    }

    #[test]
    fn mission_areas_and_start_edges_load_and_validate() {
        let b = with(|s| {
            s.vehicles.start_edges = vec![0, 2];
            s.areas = vec![MissionArea {
                name: "north".into(),
                priority: 2.0,
                polygon: vec![
                    Vec2::new(0.0, 1500.0),
                    Vec2::new(2540.0, 1500.0),
                    Vec2::new(2540.0, 2540.0),
                ],
            }];
        })
        .unwrap();
        assert_eq!(b.scenario.areas[0].priority, 2.0);
        assert_eq!(b.scenario.vehicles.start_edges, vec![0, 2]);
        let err = with(|s| s.vehicles.start_edges = vec![99]).unwrap_err();
        assert!(
            err.to_string()
                .contains("vehicles.start_edges names edge 99"),
            "{err}"
        );
        let err = with(|s| {
            s.areas = vec![MissionArea {
                name: "line".into(),
                priority: 1.0,
                polygon: vec![Vec2::new(0.0, 0.0), Vec2::new(1.0, 1.0)],
            }]
        })
        .unwrap_err();
        assert!(err.to_string().contains("areas[0].polygon"), "{err}");
        let err = with(|s| s.custody.lease_s = 0.5).unwrap_err();
        assert!(err.to_string().contains("custody.lease_s"), "{err}");
        let err = with(|s| s.search.cell_m = 1.0).unwrap_err();
        assert!(err.to_string().contains("search.cell_m"), "{err}");
    }

    #[test]
    fn the_new_sections_are_optional_and_strict() {
        let f = test_ridges_files();
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        let obj = v.as_object_mut().unwrap();
        for key in ["areas", "search", "custody"] {
            obj.remove(key);
        }
        let s = Scenario::from_json(&v.to_string()).unwrap();
        assert!(s.areas.is_empty() && s.vehicles.start_edges.is_empty());
        assert_eq!(s.search, SearchParams::default());
        assert_eq!(s.custody, CustodyParams::default());
        let typo = f.scenario_json.replacen("\"lease_s\"", "\"lease\"", 1);
        assert!(Scenario::from_json(&typo).is_err());
    }

    #[test]
    fn the_fleet_policy_defaults_to_patrol_and_reads_custody() {
        let f = test_ridges_files();
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        v["fleet"].as_object_mut().unwrap().remove("policy");
        assert_eq!(
            Scenario::from_json(&v.to_string()).unwrap().fleet.groups()[0].policy,
            Policy::Patrol
        );
        v["fleet"]["policy"] = serde_json::json!("custody");
        assert_eq!(
            Scenario::from_json(&v.to_string()).unwrap().fleet.groups()[0].policy,
            Policy::Custody
        );
        v["fleet"]["policy"] = serde_json::json!("auction");
        assert!(Scenario::from_json(&v.to_string()).is_err());
    }

    #[test]
    fn rejects_sizes_beyond_the_sanity_bounds() {
        assert!(with(|s| s.duration_s = 1_000_000.0).is_ok());
        let err = with(|s| s.duration_s = 1_000_000.5).unwrap_err();
        assert!(
            err.to_string()
                .contains("duration_s must be at most 1000000"),
            "{err}"
        );
        assert!(with(|s| s.fleet.one_mut().unwrap().count = 10_000).is_ok());
        let err = with(|s| s.fleet.one_mut().unwrap().count = 10_001).unwrap_err();
        assert!(
            err.to_string()
                .contains("fleet.count must be at most 10000"),
            "{err}"
        );
        assert!(with(|s| s.vehicles.count = 10_000).is_ok());
        let err = with(|s| s.vehicles.count = 10_001).unwrap_err();
        assert!(
            err.to_string()
                .contains("vehicles.count must be at most 10000"),
            "{err}"
        );
    }

    #[test]
    fn rejects_vehicles_without_roads() {
        let f = test_ridges_files();
        let empty = r#"{"format":"skein-roads-v1","nodes":[],"edges":[]}"#;
        let err =
            ScenarioBundle::from_parts(&f.scenario_json, &f.terrain_header_json, &f.heights, empty)
                .unwrap_err();
        assert!(err.to_string().contains("road graph is empty"), "{err}");
    }

    #[test]
    fn reports_which_file_is_broken() {
        let f = test_ridges_files();
        let e = ScenarioBundle::from_parts("{", &f.terrain_header_json, &f.heights, &f.roads_json)
            .unwrap_err();
        assert!(e.to_string().starts_with("scenario JSON"), "{e}");
        let e = ScenarioBundle::from_parts(
            &f.scenario_json,
            &f.terrain_header_json,
            &f.heights[1..],
            &f.roads_json,
        )
        .unwrap_err();
        assert!(e.to_string().starts_with("terrain"), "{e}");
        let e =
            ScenarioBundle::from_parts(&f.scenario_json, &f.terrain_header_json, &f.heights, "[")
                .unwrap_err();
        assert!(e.to_string().starts_with("roads"), "{e}");
        let unknown = f.scenario_json.replacen('{', r#"{"surprise": 1,"#, 1);
        assert!(
            ScenarioBundle::from_parts(&unknown, &f.terrain_header_json, &f.heights, &f.roads_json)
                .is_err()
        );
    }

    #[test]
    fn a_one_group_fleet_reads_and_writes_as_the_object_it_always_was() {
        let json = r#"{"count":3,"launch_center":{"e":10.0,"n":20.0},"launch_radius":5.0,"policy":"custody"}"#;
        let fleet: Fleet = serde_json::from_str(json).unwrap();
        assert!(matches!(fleet, Fleet::One(ref g) if g.count == 3));
        let back = serde_json::to_value(&fleet).unwrap();
        assert_eq!(
            back,
            serde_json::from_str::<serde_json::Value>(json).unwrap()
        );
        // A misspelled field is still named, in either form.
        let typo = r#"{"count":3,"launch_centre":{"e":10.0,"n":20.0},"launch_radius":5.0}"#;
        let err = serde_json::from_str::<Fleet>(typo).unwrap_err().to_string();
        assert!(err.contains("launch_centre"), "{err}");
        let err = serde_json::from_str::<Fleet>(&format!("[{typo}]"))
            .unwrap_err()
            .to_string();
        assert!(err.contains("launch_centre"), "{err}");
    }

    #[test]
    fn a_repeated_fleet_field_is_refused_where_it_stands() {
        // The fleet is read from the file's own stream, as every other section is: a repeated field is refused at its
        // line and column, in either form, never read as its last value.
        let f = test_ridges_files();
        let (once, twice) = ("\"count\": 8,", "\"count\": 8, \"count\": 3,");
        let dup = f.scenario_json.replacen(once, twice, 1);
        assert_ne!(dup, f.scenario_json, "the test repeats the fleet's count");
        // serde_json places the error just past the repeated key.
        let at = dup.find(twice).unwrap() + "\"count\": 8, \"count\"".len();
        let line = dup[..at].matches('\n').count() + 1;
        let column = at - dup[..at].rfind('\n').map_or(0, |i| i + 1);
        assert_eq!(
            Scenario::from_json(&dup).unwrap_err().to_string(),
            format!("scenario JSON: duplicate field `count` at line {line} column {column}")
        );
        let list =
            r#"[{"count":2,"launch_center":{"e":1.0,"n":1.0},"launch_radius":0.0,"count":3}]"#;
        let err = serde_json::from_str::<Fleet>(list).unwrap_err().to_string();
        assert!(
            err.starts_with("duplicate field `count` at line 1"),
            "{err}"
        );
    }

    #[test]
    fn a_fleet_of_groups_numbers_its_drones_in_group_order() {
        let fleet: Fleet = serde_json::from_str(
            r#"[{"count":2,"launch_center":{"e":100.0,"n":100.0},"launch_radius":0.0,"policy":"custody"},
                {"count":3,"launch_center":{"e":900.0,"n":900.0},"launch_radius":0.0}]"#,
        )
        .unwrap();
        assert_eq!(fleet.count(), 5);
        let groups: Vec<Option<usize>> = (0..=6).map(|id| fleet.group_of(id)).collect();
        assert_eq!(
            groups,
            [None, Some(0), Some(0), Some(1), Some(1), Some(1), None]
        );
        assert_eq!(
            fleet.groups()[1].policy,
            Policy::Patrol,
            "the policy defaults per group"
        );
    }

    #[test]
    fn the_central_allocation_is_refused_above_the_fleet_its_round_counts_on() {
        let fleet = |count: u32| {
            Fleet::Groups(vec![FleetSpec {
                count,
                launch_center: Vec2::new(500.0, 500.0),
                launch_radius: 0.0,
                policy: Policy::Custody,
            }])
        };
        let central = |count| {
            with(|s| {
                s.fleet = fleet(count);
                s.custody.allocation = Allocation::Central;
            })
        };
        assert_eq!(skein_autonomy::central::MAX_DRONES, 512);
        assert!(central(512).is_ok());
        assert_eq!(
            central(513).unwrap_err().to_string(),
            "invalid scenario: custody.allocation central takes at most 512 drones, found 513"
        );
        // The auction has no station's round, and no such bound.
        assert!(with(|s| s.fleet = fleet(513)).is_ok());
    }

    #[test]
    fn fleet_groups_are_validated_one_by_one() {
        let group = |count: u32, e: f64| FleetSpec {
            count,
            launch_center: Vec2::new(e, 500.0),
            launch_radius: 0.0,
            policy: Policy::Patrol,
        };
        let err = |edit: Fleet| with(|s| s.fleet = edit).unwrap_err().to_string();
        assert_eq!(
            err(Fleet::Groups(vec![])),
            "invalid scenario: fleet must list at least one group"
        );
        assert_eq!(
            err(Fleet::Groups(vec![group(2, 500.0), group(0, 500.0)])),
            "invalid scenario: fleet[1].count must be at least 1"
        );
        assert!(
            err(Fleet::Groups(vec![group(2, 500.0), group(1, -50.0)]))
                .contains("fleet[1].launch_center")
        );
        assert!(
            err(Fleet::Groups(vec![
                group(MAX_DRONES, 500.0),
                group(1, 500.0)
            ]))
            .contains("fleet.count")
        );
        assert!(with(|s| s.fleet = Fleet::Groups(vec![group(2, 500.0), group(1, 600.0)])).is_ok());
        // Each group's radius is checked as its center is. The object form keeps its names, `fleet.x`,
        // and accepts what it accepted before fleet groups, an empty fleet included. (-1, not NaN:
        // `with` writes the scenario as JSON, where NaN is null and fails to parse, not to validate.)
        let negative = FleetSpec {
            launch_radius: -1.0,
            ..group(1, 500.0)
        };
        assert!(
            err(Fleet::Groups(vec![group(2, 500.0), negative])).contains("fleet[1].launch_radius")
        );
        let one = |edit: fn(&mut FleetSpec)| with(|s| edit(s.fleet.one_mut().unwrap()));
        let named = |edit: fn(&mut FleetSpec)| one(edit).unwrap_err().to_string();
        assert!(
            named(|g| g.launch_center = Vec2::new(-50.0, 500.0))
                .starts_with("invalid scenario: fleet.launch_center (-50, 500) is outside")
        );
        assert_eq!(
            named(|g| g.launch_radius = -1.0),
            "invalid scenario: fleet.launch_radius must be non-negative, found -1"
        );
        assert!(
            one(|g| g.count = 0).is_ok(),
            "an empty one-group fleet passes, as before"
        );
    }

    #[test]
    fn validation_itself_refuses_a_radius_that_is_not_finite_and_a_total_past_u32() {
        // JSON carries neither NaN nor infinity, but a bundle built in code is validated too. The total
        // is summed in u64, so groups whose u32 sum would wrap past zero are still refused.
        let b = with(|_| {}).unwrap();
        let radius = |r: f64| {
            let mut b = b.clone();
            b.scenario.fleet.one_mut().unwrap().launch_radius = r;
            b.validate().unwrap_err().to_string()
        };
        assert_eq!(
            radius(f64::NAN),
            "invalid scenario: fleet.launch_radius must be non-negative, found NaN"
        );
        assert_eq!(
            radius(f64::INFINITY),
            "invalid scenario: fleet.launch_radius must be non-negative, found inf"
        );
        let mut wide = b.clone();
        let g = wide.scenario.fleet.groups()[0].clone();
        wide.scenario.fleet = Fleet::Groups(vec![
            FleetSpec {
                count: u32::MAX,
                ..g.clone()
            },
            FleetSpec { count: 1, ..g },
        ]);
        assert_eq!(
            wide.validate().unwrap_err().to_string(),
            "invalid scenario: fleet.count must be at most 10000, found 4294967296"
        );
    }
}
