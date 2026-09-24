//! Road network in the local ENU frame. Part of the public map every participant knows.

use crate::geom::Vec2;
use serde::{Deserialize, Serialize};

pub const ROADS_FORMAT: &str = "skein-roads-v1";
const ENDPOINT_TOLERANCE_M: f64 = 0.5;
const DUPLICATE_POINT_M: f64 = 1e-9;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RoadClass {
    Primary,
    Secondary,
    Local,
    Trail,
}

impl RoadClass {
    /// Typical travel speed for vehicles, m/s.
    pub fn nominal_speed(self) -> f64 {
        match self {
            Self::Primary => 20.0,
            Self::Secondary => 15.0,
            Self::Local => 10.0,
            Self::Trail => 6.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum RoadError {
    Json(String),
    Format(String),
    NodeIndex { edge: usize, node: u32 },
    TooFewPoints { edge: usize },
    ZeroLength { edge: usize },
    EndpointMismatch { edge: usize },
}

impl std::fmt::Display for RoadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Json(m) => write!(f, "roads JSON: {m}"),
            Self::Format(m) => write!(f, "roads: {m}"),
            Self::NodeIndex { edge, node } => {
                write!(f, "road edge {edge} refers to missing node {node}")
            }
            Self::TooFewPoints { edge } => write!(f, "road edge {edge} has fewer than two points"),
            Self::ZeroLength { edge } => write!(f, "road edge {edge} has zero length"),
            Self::EndpointMismatch { edge } => {
                write!(f, "road edge {edge} does not start and end at its nodes")
            }
        }
    }
}

impl std::error::Error for RoadError {}

#[derive(Clone, Debug, PartialEq)]
pub struct RoadEdge {
    pub a: u32,
    pub b: u32,
    pub class: RoadClass,
    points: Vec<Vec2>,
    cum: Vec<f64>,
}

impl RoadEdge {
    pub fn length(&self) -> f64 {
        self.cum[self.cum.len() - 1]
    }

    pub fn points(&self) -> &[Vec2] {
        &self.points
    }

    /// Position at distance `s` from end `a` (clamped), and the unit tangent pointing toward `b`.
    pub fn point_at(&self, s: f64) -> (Vec2, Vec2) {
        let s = s.clamp(0.0, self.length());
        let i = self
            .cum
            .partition_point(|&c| c < s)
            .clamp(1, self.points.len() - 1);
        let (p0, p1) = (self.points[i - 1], self.points[i]);
        let seg = self.cum[i] - self.cum[i - 1];
        let d = p1 - p0;
        (p0 + d * ((s - self.cum[i - 1]) / seg), d * (1.0 / seg))
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct RoadGraph {
    nodes: Vec<Vec2>,
    edges: Vec<RoadEdge>,
    incident: Vec<Vec<u32>>,
}

#[derive(Serialize, Deserialize)]
struct RoadsFile {
    format: String,
    nodes: Vec<[f64; 2]>,
    edges: Vec<EdgeFile>,
}

#[derive(Serialize, Deserialize)]
struct EdgeFile {
    a: u32,
    b: u32,
    class: RoadClass,
    points: Vec<[f64; 2]>,
}

impl RoadGraph {
    pub fn empty() -> Self {
        Self::default()
    }

    pub fn from_parts(
        nodes: Vec<Vec2>,
        edges: Vec<(u32, u32, RoadClass, Vec<Vec2>)>,
    ) -> Result<Self, RoadError> {
        let mut built = Vec::with_capacity(edges.len());
        for (i, (a, b, class, raw)) in edges.into_iter().enumerate() {
            for node in [a, b] {
                if node as usize >= nodes.len() {
                    return Err(RoadError::NodeIndex { edge: i, node });
                }
            }
            if raw.len() < 2 {
                return Err(RoadError::TooFewPoints { edge: i });
            }
            let mut points: Vec<Vec2> = Vec::with_capacity(raw.len());
            for p in raw {
                if points
                    .last()
                    .is_none_or(|q| (p - *q).norm() > DUPLICATE_POINT_M)
                {
                    points.push(p);
                }
            }
            if points.len() < 2 {
                return Err(RoadError::ZeroLength { edge: i });
            }
            let last = points[points.len() - 1];
            if (points[0] - nodes[a as usize]).norm() > ENDPOINT_TOLERANCE_M
                || (last - nodes[b as usize]).norm() > ENDPOINT_TOLERANCE_M
            {
                return Err(RoadError::EndpointMismatch { edge: i });
            }
            let mut cum = Vec::with_capacity(points.len());
            cum.push(0.0);
            for w in points.windows(2) {
                cum.push(cum[cum.len() - 1] + (w[1] - w[0]).norm());
            }
            built.push(RoadEdge {
                a,
                b,
                class,
                points,
                cum,
            });
        }
        let mut incident = vec![Vec::new(); nodes.len()];
        for (i, e) in built.iter().enumerate() {
            incident[e.a as usize].push(i as u32);
            if e.b != e.a {
                incident[e.b as usize].push(i as u32);
            }
        }
        Ok(Self {
            nodes,
            edges: built,
            incident,
        })
    }

    pub fn from_json(json: &str) -> Result<Self, RoadError> {
        let file: RoadsFile =
            serde_json::from_str(json).map_err(|e| RoadError::Json(e.to_string()))?;
        if file.format != ROADS_FORMAT {
            return Err(RoadError::Format(format!(
                "expected format {ROADS_FORMAT}, found {}",
                file.format
            )));
        }
        let nodes = file.nodes.iter().map(|p| Vec2::new(p[0], p[1])).collect();
        let edges = file
            .edges
            .into_iter()
            .map(|e| {
                (
                    e.a,
                    e.b,
                    e.class,
                    e.points.iter().map(|p| Vec2::new(p[0], p[1])).collect(),
                )
            })
            .collect();
        Self::from_parts(nodes, edges)
    }

    pub fn to_json(&self) -> String {
        let file = RoadsFile {
            format: ROADS_FORMAT.to_owned(),
            nodes: self.nodes.iter().map(|p| [p.e, p.n]).collect(),
            edges: self
                .edges
                .iter()
                .map(|e| EdgeFile {
                    a: e.a,
                    b: e.b,
                    class: e.class,
                    points: e.points.iter().map(|p| [p.e, p.n]).collect(),
                })
                .collect(),
        };
        serde_json::to_string(&file).expect("road graph always serializes")
    }

    pub fn nodes(&self) -> &[Vec2] {
        &self.nodes
    }
    pub fn edges(&self) -> &[RoadEdge] {
        &self.edges
    }
    pub fn edge(&self, id: u32) -> &RoadEdge {
        &self.edges[id as usize]
    }
    pub fn incident(&self, node: u32) -> &[u32] {
        &self.incident[node as usize]
    }
    pub fn other_end(&self, edge: u32, node: u32) -> u32 {
        let e = self.edge(edge);
        if e.a == node { e.b } else { e.a }
    }
    pub fn is_empty(&self) -> bool {
        self.edges.is_empty()
    }
    pub fn total_length(&self) -> f64 {
        self.edges.iter().map(RoadEdge::length).sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geom::Vec2;

    fn l_shape() -> RoadGraph {
        RoadGraph::from_parts(
            vec![
                Vec2::new(0.0, 0.0),
                Vec2::new(100.0, 0.0),
                Vec2::new(100.0, 50.0),
            ],
            vec![
                (
                    0,
                    1,
                    RoadClass::Local,
                    vec![
                        Vec2::new(0.0, 0.0),
                        Vec2::new(50.0, 0.0),
                        Vec2::new(100.0, 0.0),
                    ],
                ),
                (
                    1,
                    2,
                    RoadClass::Trail,
                    vec![Vec2::new(100.0, 0.0), Vec2::new(100.0, 50.0)],
                ),
            ],
        )
        .unwrap()
    }

    fn close(a: Vec2, b: Vec2) -> bool {
        (a - b).norm() < 1e-9
    }

    #[test]
    fn point_at_walks_the_polyline_and_clamps() {
        let g = l_shape();
        let (p, t) = g.edge(0).point_at(75.0);
        assert!(close(p, Vec2::new(75.0, 0.0)) && close(t, Vec2::new(1.0, 0.0)));
        let (p, t) = g.edge(1).point_at(20.0);
        assert!(close(p, Vec2::new(100.0, 20.0)) && close(t, Vec2::new(0.0, 1.0)));
        assert!(close(g.edge(0).point_at(-5.0).0, Vec2::new(0.0, 0.0)));
        assert!(close(g.edge(0).point_at(500.0).0, Vec2::new(100.0, 0.0)));
    }

    #[test]
    fn lengths_and_incidence() {
        let g = l_shape();
        assert_eq!(g.edge(0).length(), 100.0);
        assert_eq!(g.edge(1).length(), 50.0);
        assert_eq!(g.incident(0), &[0]);
        assert_eq!(g.incident(1), &[0, 1]);
        assert_eq!(g.other_end(1, 1), 2);
        assert_eq!(g.total_length(), 150.0);
        assert!(!g.is_empty());
        assert!(RoadGraph::empty().is_empty());
    }

    #[test]
    fn json_round_trip_is_exact() {
        let g = l_shape();
        assert_eq!(RoadGraph::from_json(&g.to_json()).unwrap(), g);
    }

    #[test]
    fn duplicate_points_are_dropped() {
        let g = RoadGraph::from_parts(
            vec![Vec2::new(0.0, 0.0), Vec2::new(10.0, 0.0)],
            vec![(
                0,
                1,
                RoadClass::Primary,
                vec![
                    Vec2::new(0.0, 0.0),
                    Vec2::new(0.0, 0.0),
                    Vec2::new(10.0, 0.0),
                ],
            )],
        )
        .unwrap();
        assert_eq!(g.edge(0).points().len(), 2);
        assert_eq!(g.edge(0).length(), 10.0);
    }

    #[test]
    fn rejects_invalid_edges() {
        let nodes = vec![Vec2::new(0.0, 0.0), Vec2::new(10.0, 0.0)];
        let line = vec![Vec2::new(0.0, 0.0), Vec2::new(10.0, 0.0)];
        assert_eq!(
            RoadGraph::from_parts(nodes.clone(), vec![(0, 5, RoadClass::Local, line.clone())]),
            Err(RoadError::NodeIndex { edge: 0, node: 5 })
        );
        assert_eq!(
            RoadGraph::from_parts(
                nodes.clone(),
                vec![(0, 1, RoadClass::Local, vec![Vec2::new(0.0, 0.0)])]
            ),
            Err(RoadError::TooFewPoints { edge: 0 })
        );
        assert_eq!(
            RoadGraph::from_parts(
                nodes.clone(),
                vec![(
                    0,
                    0,
                    RoadClass::Local,
                    vec![Vec2::new(0.0, 0.0), Vec2::new(0.0, 0.0)]
                )]
            ),
            Err(RoadError::ZeroLength { edge: 0 })
        );
        assert_eq!(
            RoadGraph::from_parts(
                nodes,
                vec![(
                    0,
                    1,
                    RoadClass::Local,
                    vec![Vec2::new(0.0, 0.0), Vec2::new(30.0, 0.0)]
                )]
            ),
            Err(RoadError::EndpointMismatch { edge: 0 })
        );
        assert!(matches!(
            RoadGraph::from_json(r#"{"format":"other","nodes":[],"edges":[]}"#),
            Err(RoadError::Format(_))
        ));
        assert!(matches!(RoadGraph::from_json("["), Err(RoadError::Json(_))));
    }
}
