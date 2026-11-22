//! Message transport. M0 uses an ideal channel: everything sent during tick t arrives at t + 1.
//! M2 adds `RadioChannel` beside it (§3–§4), without changing any decision code.

use crate::links::LinkCache;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::msg::{Dest, Message, NodeId, Payload};
use skein_model::radio::RadioParams;
use skein_model::rng::{self, Stream};
use skein_model::terrain::Terrain;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct IdealChannel {
    in_flight: Vec<Message>,
}

impl IdealChannel {
    pub fn send(&mut self, msg: Message) {
        self.in_flight.push(msg);
    }

    /// Deliver every message in flight. `inboxes[i]` belongs to node `i`. With a `log`, each receiver's outcome is
    /// recorded (OD36): always `Delivered` over one hop.
    pub fn deliver(
        &mut self,
        _tick: u64,
        inboxes: &mut [Vec<Message>],
        mut log: Option<&mut Vec<Delivery>>,
    ) -> u64 {
        // Inboxes are ordered by (sent_tick, from, seq), whatever the path (M2 spec §3.4, step 7).
        self.in_flight.sort_by_key(|m| (m.sent_tick, m.from, m.seq));
        let mut delivered = 0;
        for msg in self.in_flight.drain(..) {
            let mut record = |to: NodeId| {
                if let Some(log) = log.as_deref_mut() {
                    log.push(Delivery::of(&msg, to, Outcome::Delivered, 1));
                }
            };
            match msg.to {
                Dest::Broadcast => {
                    for (node, inbox) in inboxes.iter_mut().enumerate() {
                        if node as u32 != msg.from {
                            record(node as NodeId);
                            inbox.push(msg.clone());
                            delivered += 1;
                        }
                    }
                }
                Dest::Node(n) => {
                    if let Some(inbox) = inboxes.get_mut(n as usize) {
                        record(n);
                        inbox.push(msg);
                        delivered += 1;
                    }
                }
            }
        }
        delivered
    }
}

/// What the radio channel reads from the world at step 4 (M2 spec §3.4). Only the engine builds it,
/// and none of it reaches a view.
/// - `pos`: the antenna positions by node id (`links::fill_positions`), empty on the ideal channel.
/// - `ni_dbm`: noise-plus-interference at each receiving antenna, computed once before delivery.
/// - `stagger`: the refresh period in ticks, so a stagger-th of the pairs is refreshed each tick.
/// - `cuts`: which nodes lie on each active cut's side.
pub struct Air<'a> {
    pub seed: u64,
    pub tick: u64,
    pub pos: &'a [Vec3],
    pub ni_dbm: &'a [f64],
    pub terrain: &'a Terrain,
    pub radio: &'a RadioParams,
    pub stagger: u64,
    pub cuts: &'a [Vec<bool>],
}

impl Air<'_> {
    /// An empty level slice denotes the quiet floor, for quiet-channel callers and tests.
    pub fn noise_dbm(&self, node: usize) -> f64 {
        self.ni_dbm
            .get(node)
            .copied()
            .unwrap_or(self.radio.noise_floor_dbm)
    }
}

/// What the radio channel did with the messages it carried (M2 spec §13):
/// - `lost_to_error`: receptions lost on a routed path or an original sender's direct link;
/// - `unreachable`: receivers outside its component without a direct link from the sender;
/// - `max_hops`: the longest route delivered (over 10 is reported, not modeled, §3.1).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ChannelStats {
    pub lost_to_error: u64,
    pub unreachable: u64,
    pub max_hops: u32,
    pub by_class: Box<DeliveryClasses>,
}

/// Per-class original messages sent and receiver outcomes. A broadcast can have many receiver
/// outcomes for one send; attempted receptions equal delivered + lost_to_error + unreachable.
/// Capacity and shedding are not modeled in this slice.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ClassDelivery {
    pub sent: u64,
    pub delivered: u64,
    pub lost_to_error: u64,
    pub unreachable: u64,
}

/// M2 §4.1's five message classes, in fixed order for snapshots and named in CLI summaries.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DeliveryClasses {
    pub intent: ClassDelivery,
    pub coordination: ClassDelivery,
    pub reports: ClassDelivery,
    pub heartbeat: ClassDelivery,
    pub coverage: ClassDelivery,
}

impl DeliveryClasses {
    fn for_payload(&mut self, payload: &Payload) -> &mut ClassDelivery {
        self.for_kind(PayloadKind::of(payload))
    }

    /// The counts of `kind`'s class, the field `PayloadKind::class` names. Every kind is listed, so a new one cannot
    /// compile until it is given a class.
    fn for_kind(&mut self, kind: PayloadKind) -> &mut ClassDelivery {
        match kind {
            PayloadKind::Intent | PayloadKind::PatrolArea => &mut self.intent,
            PayloadKind::Allocation | PayloadKind::RelayPlan | PayloadKind::Assignment => {
                &mut self.coordination
            }
            PayloadKind::TrackReport => &mut self.reports,
            PayloadKind::Heartbeat | PayloadKind::RadioHeartbeat => &mut self.heartbeat,
            PayloadKind::Coverage | PayloadKind::CoverageSlice => &mut self.coverage,
        }
    }
}

/// The kind of a message's payload, for the delivery log (OD36): each maps to one of M2 §4.1's classes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub enum PayloadKind {
    Heartbeat,
    RadioHeartbeat,
    PatrolArea,
    TrackReport,
    Coverage,
    CoverageSlice,
    Allocation,
    Intent,
    RelayPlan,
    Assignment,
}

impl PayloadKind {
    pub fn of(p: &Payload) -> Self {
        match p {
            Payload::Heartbeat(_) => Self::Heartbeat,
            Payload::RadioHeartbeat { .. } => Self::RadioHeartbeat,
            Payload::PatrolArea { .. } => Self::PatrolArea,
            Payload::TrackReport(_) => Self::TrackReport,
            Payload::Coverage { .. } => Self::Coverage,
            Payload::CoverageSlice { .. } => Self::CoverageSlice,
            Payload::Allocation { .. } => Self::Allocation,
            Payload::Intent(_) => Self::Intent,
            Payload::RelayPlan(_) => Self::RelayPlan,
            Payload::Assignment(_) => Self::Assignment,
        }
    }

    /// Its class's name (§4.1), as `DeliveryClasses` names its fields.
    pub fn class(self) -> &'static str {
        match self {
            Self::Intent | Self::PatrolArea => "intent",
            Self::Allocation | Self::RelayPlan | Self::Assignment => "coordination",
            Self::TrackReport => "reports",
            Self::Heartbeat | Self::RadioHeartbeat => "heartbeat",
            Self::Coverage | Self::CoverageSlice => "coverage",
        }
    }
}

/// A receiver's outcome for one message.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum Outcome {
    Delivered,
    LostToError,
    Unreachable,
}

/// One receiver's outcome for one message in step 4 (the OD36 delivery log): observation only, never state, off unless a
/// runner turns it on. `version` is a durable payload's own: an intent's version, a patrol area's sequence, a relay plan's
/// `seq`. `hops` is the route's length, 1 for a one-way reception, 0 when not delivered.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Delivery {
    pub from: NodeId,
    pub seq: u32,
    pub sent_tick: u64,
    pub kind: PayloadKind,
    pub version: Option<u64>,
    pub to: NodeId,
    pub outcome: Outcome,
    pub hops: u32,
}

impl Delivery {
    fn of(msg: &Message, to: NodeId, outcome: Outcome, hops: u32) -> Self {
        Self {
            from: msg.from,
            seq: msg.seq,
            sent_tick: msg.sent_tick,
            kind: PayloadKind::of(&msg.payload),
            version: version_of(&msg.payload),
            to,
            outcome,
            hops,
        }
    }
}

/// A durable payload's version: the newest supersedes every earlier one. Every variant is listed, so a new one cannot
/// compile until it is placed.
fn version_of(p: &Payload) -> Option<u64> {
    match p {
        Payload::Intent(i) => Some(u64::from(i.version)),
        Payload::PatrolArea { seq, .. } => Some(*seq),
        Payload::RelayPlan(plan) => Some(u64::from(plan.seq)),
        Payload::Heartbeat(_)
        | Payload::RadioHeartbeat { .. }
        | Payload::TrackReport(_)
        | Payload::Coverage { .. }
        | Payload::CoverageSlice { .. }
        | Payload::Allocation { .. }
        | Payload::Assignment(_) => None,
    }
}

/// The M2 channel (§3.4). The radios route, so a message reaches its sender's two-way component
/// within the tick, down a delivery tree, each hop surviving packet error. Its link cache and stats
/// live in `SimState`, so snapshots, seek, digests and parity cover them.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RadioChannel {
    in_flight: Vec<Message>,
    links: LinkCache,
    stats: ChannelStats,
    pub(crate) jamming: Box<crate::jamming::JammingState>,
}

const UNREACHED: u32 = u32::MAX;

/// Push one receiver's outcome to the delivery log, if there is one.
fn note(
    log: &mut Option<&mut Vec<Delivery>>,
    msg: &Message,
    to: NodeId,
    outcome: Outcome,
    hops: u32,
) {
    if let Some(log) = log.as_deref_mut() {
        log.push(Delivery::of(msg, to, outcome, hops));
    }
}

/// The uniform draw that decides the hop into `receiver` for `msg` (§3.4, step 6).
pub(crate) fn hop_draw(seed: u64, msg: &Message, receiver: NodeId) -> f64 {
    rng::unit(rng::draw(
        seed,
        Stream::Channel,
        u64::from(msg.from),
        msg.sent_tick,
        (u64::from(msg.seq) << 32) | u64::from(receiver),
    ))
}

/// One sender's delivery tree over the linked pairs (§3.4, step 5): each node's hop count and
/// parent, and the reached nodes in (hop, id) order. Scratch, rebuilt per sender and tick; never
/// state.
#[derive(Default)]
struct Tree {
    root: Option<usize>,
    hop: Vec<u32>,
    parent: Vec<usize>,
    order: Vec<usize>,
}

impl Tree {
    /// BFS from `root` in ascending id. A node's parent is the neighbor in the previous layer with
    /// the highest SINR into it. Ties go to the lower id, since the layer is scanned in ascending
    /// order and only a strictly better SINR replaces.
    fn build(&mut self, links: &LinkCache, root: usize, air: &Air<'_>) {
        let n = links.nodes();
        self.root = Some(root);
        self.hop.clear();
        self.hop.resize(n, UNREACHED);
        self.parent.clear();
        self.parent.resize(n, root);
        self.order.clear();
        self.hop[root] = 0;
        let size = links.component_size(root);
        let (mut layer, mut next, mut k) = (vec![root], Vec::new(), 0);
        // Once every member is reached and its parent chosen, the rest of the search finds nothing.
        while !layer.is_empty() && self.order.len() + 1 < size {
            next.clear();
            for &u in &layer {
                for v in 0..n {
                    if !links.linked(u, v) {
                        continue;
                    }
                    if self.hop[v] == UNREACHED {
                        (self.hop[v], self.parent[v]) = (k + 1, u);
                        next.push(v);
                    } else if self.hop[v] == k + 1
                        && links.sinr_db(u, v, air.radio, air.noise_dbm(v))
                            > links.sinr_db(self.parent[v], v, air.radio, air.noise_dbm(v))
                    {
                        self.parent[v] = u;
                    }
                }
            }
            next.sort_unstable();
            self.order.extend_from_slice(&next);
            std::mem::swap(&mut layer, &mut next);
            k += 1;
        }
    }

    /// Who receives, given whether each hop survives (`hop_ok(parent, node)`). A node receives when
    /// its own hop and every hop above it survive (§3.4, step 6).
    fn outcomes(&self, mut hop_ok: impl FnMut(usize, usize) -> bool) -> Vec<bool> {
        let mut got = vec![false; self.hop.len()];
        if let Some(root) = self.root {
            got[root] = true;
        }
        for &v in &self.order {
            got[v] = got[self.parent[v]] && hop_ok(self.parent[v], v);
        }
        got
    }
}

impl RadioChannel {
    pub fn new(links: LinkCache) -> Self {
        Self {
            in_flight: Vec::new(),
            links,
            stats: ChannelStats::default(),
            jamming: Box::default(),
        }
    }
    pub fn send(&mut self, msg: Message) {
        self.stats.by_class.for_payload(&msg.payload).sent += 1;
        self.in_flight.push(msg);
    }
    pub fn links(&self) -> &LinkCache {
        &self.links
    }
    pub fn stats(&self) -> &ChannelStats {
        &self.stats
    }

    pub(crate) fn set_links(&mut self, links: LinkCache) {
        self.links = links;
    }

    /// Step 4 (§3.4). Refresh the links, then deliver every message in flight, in (sent_tick, from,
    /// seq) order, to its sender's component, where a node receives if its hop, and every hop above
    /// it, survives packet error.
    pub fn deliver(&mut self, air: &Air<'_>, inboxes: &mut [Vec<Message>]) -> u64 {
        self.deliver_observed(air, inboxes, &mut Vec::new(), None)
    }

    /// Deliver and record which radios physically transmitted, independently of packet errors at
    /// their receivers. Scratch flags are enough to update every directed-up neighbor once a tick.
    /// With a `log`, each receiver's outcome is pushed in delivery order (OD36).
    pub fn deliver_observed(
        &mut self,
        air: &Air<'_>,
        inboxes: &mut [Vec<Message>],
        transmitted: &mut Vec<bool>,
        mut log: Option<&mut Vec<Delivery>>,
    ) -> u64 {
        let Self {
            in_flight,
            links,
            stats,
            ..
        } = self;
        links.refresh(air);
        in_flight.sort_by_key(|m| (m.sent_tick, m.from, m.seq));
        let n = links.nodes();
        transmitted.clear();
        transmitted.resize(n, false);
        let (mut tree, mut path, mut delivered) = (Tree::default(), Vec::new(), 0);
        for msg in in_flight.drain(..) {
            let from = msg.from as usize;
            // Only a corrupt snapshot holds a message from no node: like a unicast to no node, it
            // goes nowhere.
            if from >= n {
                continue;
            }
            let class = stats.by_class.for_payload(&msg.payload);
            if tree.root != Some(from) {
                tree.build(links, from, air);
            }
            let hop_ok = |p: usize, v: usize| {
                let pe = air
                    .radio
                    .packet_error(links.sinr_db(p, v, air.radio, air.noise_dbm(v)));
                pe <= 0.0 || hop_draw(air.seed, &msg, v as NodeId) >= pe
            };
            transmitted[from] = true;
            let mut observed_hop = |p: usize, v: usize| {
                transmitted[p] = true;
                hop_ok(p, v)
            };
            match msg.to {
                Dest::Broadcast => {
                    let got = tree.outcomes(&mut observed_hop);
                    for (v, inbox) in inboxes.iter_mut().enumerate().take(n) {
                        if v == from {
                            continue;
                        }
                        let to = v as NodeId;
                        if tree.hop[v] == UNREACHED {
                            // Only the original sender's direct transmission reaches outside its
                            // two-way component. Such receptions neither forward nor retry a route.
                            if !links.directed(from, v) {
                                stats.unreachable += 1;
                                class.unreachable += 1;
                                note(&mut log, &msg, to, Outcome::Unreachable, 0);
                            } else if hop_ok(from, v) {
                                inbox.push(msg.clone());
                                delivered += 1;
                                class.delivered += 1;
                                stats.max_hops = stats.max_hops.max(1);
                                note(&mut log, &msg, to, Outcome::Delivered, 1);
                            } else {
                                stats.lost_to_error += 1;
                                class.lost_to_error += 1;
                                note(&mut log, &msg, to, Outcome::LostToError, 0);
                            }
                        } else if got[v] {
                            inbox.push(msg.clone());
                            delivered += 1;
                            class.delivered += 1;
                            stats.max_hops = stats.max_hops.max(tree.hop[v]);
                            note(&mut log, &msg, to, Outcome::Delivered, tree.hop[v]);
                        } else {
                            stats.lost_to_error += 1;
                            class.lost_to_error += 1;
                            note(&mut log, &msg, to, Outcome::LostToError, 0);
                        }
                    }
                }
                Dest::Node(d) => {
                    let d = d as usize;
                    if d >= n {
                        continue;
                    }
                    let to = d as NodeId;
                    if tree.hop[d] == UNREACHED {
                        if !links.directed(from, d) {
                            stats.unreachable += 1;
                            class.unreachable += 1;
                            note(&mut log, &msg, to, Outcome::Unreachable, 0);
                        } else if hop_ok(from, d) {
                            note(&mut log, &msg, to, Outcome::Delivered, 1);
                            inboxes[d].push(msg);
                            delivered += 1;
                            class.delivered += 1;
                            stats.max_hops = stats.max_hops.max(1);
                        } else {
                            stats.lost_to_error += 1;
                            class.lost_to_error += 1;
                            note(&mut log, &msg, to, Outcome::LostToError, 0);
                        }
                        continue;
                    }
                    path.clear();
                    let mut v = d;
                    while v != from {
                        path.push(v);
                        v = tree.parent[v];
                    }
                    if path.iter().rev().all(|&v| observed_hop(tree.parent[v], v)) {
                        stats.max_hops = stats.max_hops.max(tree.hop[d]);
                        note(&mut log, &msg, to, Outcome::Delivered, tree.hop[d]);
                        inboxes[d].push(msg.clone());
                        delivered += 1;
                        class.delivered += 1;
                    } else {
                        stats.lost_to_error += 1;
                        class.lost_to_error += 1;
                        note(&mut log, &msg, to, Outcome::LostToError, 0);
                    }
                }
            }
        }
        delivered
    }
}

/// The channel a world runs (M2 spec §3.1). `Ideal` stays first, so an ideal state serializes, and
/// digests, exactly as before the radio channel.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum ChannelModel {
    Ideal(IdealChannel),
    Radio(RadioChannel),
}

impl ChannelModel {
    pub fn send(&mut self, msg: Message) {
        match self {
            Self::Ideal(c) => c.send(msg),
            Self::Radio(c) => c.send(msg),
        }
    }
    pub fn deliver(&mut self, air: &Air<'_>, inboxes: &mut [Vec<Message>]) -> u64 {
        match self {
            Self::Ideal(c) => c.deliver(air.tick, inboxes, None),
            Self::Radio(c) => c.deliver(air, inboxes),
        }
    }
    pub fn deliver_observed(
        &mut self,
        air: &Air<'_>,
        inboxes: &mut [Vec<Message>],
        transmitted: &mut Vec<bool>,
        log: Option<&mut Vec<Delivery>>,
    ) -> u64 {
        match self {
            Self::Ideal(c) => {
                transmitted.clear();
                c.deliver(air.tick, inboxes, log)
            }
            Self::Radio(c) => c.deliver_observed(air, inboxes, transmitted, log),
        }
    }
    pub fn radio(&self) -> Option<&RadioChannel> {
        match self {
            Self::Radio(c) => Some(c),
            Self::Ideal(_) => None,
        }
    }
    pub fn radio_mut(&mut self) -> Option<&mut RadioChannel> {
        match self {
            Self::Radio(c) => Some(c),
            Self::Ideal(_) => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::links::LinkCache;
    use proptest::prelude::*;
    use skein_model::geom::Vec3;
    use skein_model::msg::{Heartbeat, Payload};
    use skein_model::radio::{self, RadioParams};
    use skein_model::rng;
    use skein_model::terrain::Terrain;
    use skein_model::view::Activity;

    fn msg(from: u32, to: Dest) -> Message {
        Message {
            from,
            seq: 0,
            to,
            sent_tick: 4,
            payload: Payload::Heartbeat(Heartbeat {
                pos: Vec3::ZERO,
                vel: Vec3::ZERO,
                activity: Activity::Idle,
                held: None,
                heard_station: None,
                intent_version: 0,
                climbed: false,
                value: 0.0,
                guarded: false,
            }),
        }
    }

    #[test]
    fn broadcast_reaches_everyone_but_the_sender() {
        let mut c = IdealChannel::default();
        c.send(msg(2, Dest::Broadcast));
        let mut inboxes = vec![Vec::new(); 4];
        assert_eq!(c.deliver(5, &mut inboxes, None), 3);
        assert_eq!(
            inboxes.iter().map(Vec::len).collect::<Vec<_>>(),
            vec![1, 1, 0, 1]
        );
    }

    #[test]
    fn unicast_reaches_only_its_recipient_and_the_queue_empties() {
        let mut c = IdealChannel::default();
        c.send(msg(1, Dest::Node(3)));
        c.send(msg(1, Dest::Node(9)));
        let mut inboxes = vec![Vec::new(); 4];
        assert_eq!(c.deliver(5, &mut inboxes, None), 1);
        assert_eq!(inboxes[3].len(), 1);
        let mut again = vec![Vec::new(); 4];
        assert_eq!(c.deliver(6, &mut again, None), 0);
    }

    #[test]
    fn inboxes_are_in_sent_tick_sender_and_sequence_order() {
        let mut c = IdealChannel::default();
        for (from, seq) in [(2, 0), (0, 1), (1, 0), (0, 0)] {
            c.send(Message {
                seq,
                ..msg(from, Dest::Broadcast)
            });
        }
        let mut inboxes = vec![Vec::new(); 4];
        c.deliver(5, &mut inboxes, None);
        assert_eq!(
            inboxes[3]
                .iter()
                .map(|m| (m.from, m.seq))
                .collect::<Vec<_>>(),
            vec![(0, 0), (0, 1), (1, 0), (2, 0)]
        );
    }

    fn flat() -> Terrain {
        Terrain::from_heights("flat", 2, 2, 60_000.0, vec![0.0; 4]).unwrap()
    }
    /// The radio with `bench-links`' levers at the spec's values (a 1 s refresh, a 10 m step and a
    /// 2 dB cull margin): Task 4b may retune the defaults, so these tests set them here.
    fn spec() -> RadioParams {
        RadioParams {
            refresh_s: 1.0,
            profile_step_m: 10.0,
            cull_margin_db: 2.0,
            ..RadioParams::default()
        }
    }
    fn clean() -> RadioParams {
        RadioParams {
            p_edge: 0.0,
            ..spec()
        }
    }
    /// The station far off (node 0), then S (1), A (2) and R (3) in a line 8 km apart: S reaches R
    /// only through A.
    fn chain() -> Vec<Vec3> {
        [
            (59_000.0, 59_000.0),
            (10_000.0, 10_000.0),
            (18_000.0, 10_000.0),
            (26_000.0, 10_000.0),
        ]
        .map(|(e, n)| Vec3::new(e, n, 300.0))
        .to_vec()
    }
    fn air<'a>(pos: &'a [Vec3], t: &'a Terrain, r: &'a RadioParams, seed: u64) -> Air<'a> {
        Air {
            seed,
            tick: 5,
            pos,
            ni_dbm: &[],
            terrain: t,
            radio: r,
            stagger: 10,
            cuts: &[],
        }
    }
    /// Deliver one broadcast from `from` over `pos`, and say who received it.
    fn broadcast(pos: &[Vec3], r: &RadioParams, from: u32, seq: u32, seed: u64) -> Vec<bool> {
        let t = flat();
        let mut c = RadioChannel::new(LinkCache::new(pos, &t, r, &[]));
        c.send(Message {
            seq,
            ..msg(from, Dest::Broadcast)
        });
        let mut inboxes = vec![Vec::new(); pos.len()];
        c.deliver(&air(pos, &t, r, seed), &mut inboxes);
        inboxes.iter().map(|i| !i.is_empty()).collect()
    }

    #[test]
    fn the_channel_stream_is_8_and_the_hop_draw_is_keyed_by_message_and_receiver() {
        assert_eq!(Stream::Channel as u64, 8);
        let m = Message {
            seq: 7,
            ..msg(3, Dest::Broadcast)
        };
        assert_eq!(
            hop_draw(11, &m, 9),
            rng::unit(rng::draw(11, Stream::Channel, 3, 4, (7 << 32) | 9))
        );
    }

    #[test]
    fn each_node_takes_the_best_sinr_parent_in_the_layer_before_it() {
        // S (1) reaches A (2) and B (3), which both reach R (4); S cannot reach R.
        let (t, r) = (flat(), clean());
        let parent_of_r = |b: f64| {
            let pos = [
                (59_000.0, 59_000.0),
                (10_000.0, 10_000.0),
                (16_000.0, 12_000.0),
                (b, 8_000.0),
                (22_000.0, 10_000.0),
            ]
            .map(|(e, n)| Vec3::new(e, n, 300.0));
            let mut tree = Tree::default();
            tree.build(&LinkCache::new(&pos, &t, &r, &[]), 1, &air(&pos, &t, &r, 1));
            assert_eq!(tree.hop[4], 2);
            tree.parent[4]
        };
        assert_eq!(parent_of_r(16_000.0), 2, "a tie goes to the lower id");
        assert_eq!(
            parent_of_r(16_500.0),
            3,
            "B is nearer R, so its hop is stronger"
        );
    }

    #[test]
    fn a_tie_goes_to_the_lower_id_in_a_layer_found_out_of_id_order() {
        // S (1) reaches P (2) and Q (3). P alone reaches Y (5) and Q alone X (4), so the second
        // layer is found as Y, then X. W (6) is as strong from X as from Y, and takes the lower id.
        let (t, r) = (flat(), clean());
        let pos = [
            (59_000.0, 59_000.0),
            (10_000.0, 10_000.0),
            (18_000.0, 14_000.0),
            (18_000.0, 6_000.0),
            (26_000.0, 6_000.0),
            (26_000.0, 14_000.0),
            (34_000.0, 10_000.0),
        ]
        .map(|(e, n)| Vec3::new(e, n, 300.0));
        let links = LinkCache::new(&pos, &t, &r, &[]);
        assert!(
            links.linked(2, 5) && links.linked(3, 4) && !links.linked(2, 4) && !links.linked(3, 5)
        );
        assert_eq!(
            links.sinr_db(4, 6, &r, r.noise_floor_dbm),
            links.sinr_db(5, 6, &r, r.noise_floor_dbm)
        );
        let mut tree = Tree::default();
        tree.build(&links, 1, &air(&pos, &t, &r, 1));
        assert_eq!(
            (tree.parent[5], tree.parent[4], tree.hop[6], tree.parent[6]),
            (2, 3, 3, 4)
        );
        assert_eq!(
            tree.order,
            vec![2, 3, 4, 5, 6],
            "reached in (hop, id) order"
        );
    }

    #[test]
    fn a_drone_takes_the_station_as_parent_by_the_stronger_downlink() {
        // From S (1), the station (0) and X (2) form layer 1, and V (3) hears both but not S. The
        // station's downlink to V is 23 dB and X's link 20 dB, but V's uplink to the station is
        // only 17 dB. The parent is the neighbor with the highest SINR into V (M2 spec §3.4, step
        // 5): the station, as when a mast relays to drones beyond the others' reach.
        let (t, r) = (flat(), clean());
        let d = |l: f64| 1000.0 * libm::pow(10.0, (l - radio::fspl_db(1000.0, 2400.0)) / 20.0);
        let pos = [
            (20_000.0 - d(120.0), 20_000.0),
            (7_000.0, 23_000.0),
            (20_000.0 - d(113.0), 20_000.0),
            (20_000.0, 20_000.0),
        ]
        .map(|(e, n)| Vec3::new(e, n, 300.0));
        let links = LinkCache::new(&pos, &t, &r, &[]);
        assert!(
            links.linked(1, 0)
                && links.linked(1, 2)
                && links.linked(0, 3)
                && links.linked(2, 3)
                && !links.linked(1, 3)
        );
        assert!(
            links.sinr_db(0, 3, &r, r.noise_floor_dbm) > links.sinr_db(2, 3, &r, r.noise_floor_dbm)
        );
        assert!(
            links.sinr_db(3, 0, &r, r.noise_floor_dbm) < links.sinr_db(3, 2, &r, r.noise_floor_dbm)
        );
        assert!(
            links.loss_db(0, 3) > links.loss_db(2, 3),
            "the station's path loses more"
        );
        let mut tree = Tree::default();
        tree.build(&links, 1, &air(&pos, &t, &r, 1));
        assert_eq!((tree.hop[3], tree.parent[3]), (2, 0));
    }

    #[test]
    fn a_loss_near_the_sender_is_shared_downstream() {
        let (t, r) = (flat(), clean());
        let mut tree = Tree::default();
        tree.build(
            &LinkCache::new(&chain(), &t, &r, &[]),
            1,
            &air(&chain(), &t, &r, 1),
        );
        assert_eq!((tree.hop[2], tree.hop[3], tree.parent[3]), (1, 2, 2));
        let got = tree.outcomes(|_, v| v != 2);
        assert_eq!(
            (got[2], got[3]),
            (false, false),
            "R's own hop survived, but A's did not"
        );
    }

    #[test]
    fn a_loss_near_the_sender_is_shared_downstream_statistically() {
        // S → A at 14 dB loses about 8 % of packets. A → R (3 km) is clean, and S cannot reach R
        // (11.9 km). Whatever R receives, A did.
        let r = spec();
        let d_sa = 1000.0 * libm::pow(10.0, (119.0 - radio::fspl_db(1000.0, 2400.0)) / 20.0);
        let pos = [
            (59_000.0, 59_000.0),
            (10_000.0, 10_000.0),
            (10_000.0 + d_sa, 10_000.0),
            (13_000.0 + d_sa, 10_000.0),
        ]
        .map(|(e, n)| Vec3::new(e, n, 300.0));
        let (mut a_lost, mut r_without_a) = (0, 0);
        for seq in 0..4000 {
            let got = broadcast(&pos, &r, 1, seq, 3);
            a_lost += usize::from(!got[2]);
            r_without_a += usize::from(got[3] && !got[2]);
        }
        let p = r.packet_error(14.0);
        assert!(
            (a_lost as f64 - 4000.0 * p).abs() < 4.0 * (4000.0 * p * (1.0 - p)).sqrt(),
            "{a_lost} lost at p = {p}"
        );
        assert_eq!(r_without_a, 0);
    }

    #[test]
    fn each_hop_survives_by_its_own_draw_and_every_reception_is_counted() {
        // The station (0) 123 dB from S (1): 14 dB up to it, 20 down. A (2) 119 dB from S (14 dB
        // both ways), R (3) 3 km past A (clean). The station reaches neither A nor R, and S not R.
        let (t, r, seed) = (flat(), spec(), 7);
        let d = |l: f64| 1000.0 * libm::pow(10.0, (l - radio::fspl_db(1000.0, 2400.0)) / 20.0);
        let (s, da, off) = (10_000.0, d(119.0), d(123.0) / 2.0_f64.sqrt());
        let pos: Vec<Vec3> = [
            (s - off, s - off),
            (s, s),
            (s + da, s),
            (s + da + 3000.0, s),
        ]
        .map(|(e, n)| Vec3::new(e, n, 300.0))
        .to_vec();
        let links = LinkCache::new(&pos, &t, &r, &[]);
        assert!(links.linked(0, 1) && links.linked(1, 2) && links.linked(2, 3));
        assert!(!links.linked(0, 2) && !links.linked(0, 3) && !links.linked(1, 3));
        // The packet error of the hop into each node, in the direction it is crossed.
        let p_up = r.packet_error(links.sinr_db(1, 0, &r, r.noise_floor_dbm));
        let p_sa = r.packet_error(links.sinr_db(1, 2, &r, r.noise_floor_dbm));
        let p_as = r.packet_error(links.sinr_db(2, 1, &r, r.noise_floor_dbm));
        assert!(p_up > 0.07 && p_sa > 0.07 && p_as > 0.07);
        assert_eq!(
            (
                r.packet_error(links.sinr_db(0, 1, &r, r.noise_floor_dbm)),
                r.packet_error(links.sinr_db(3, 2, &r, r.noise_floor_dbm))
            ),
            (0.0, 0.0)
        );
        let mut c = RadioChannel::new(links);
        let sends = |from: u32, to: Dest, seqs: std::ops::Range<u32>| {
            seqs.map(move |seq| Message {
                seq,
                ..msg(from, to)
            })
        };
        // Broadcasts from S and R, unicasts from S to R and from R to the station: in inbox order.
        let sent: Vec<Message> = sends(1, Dest::Broadcast, 0..200)
            .chain(sends(1, Dest::Node(3), 300..400))
            .chain(sends(3, Dest::Broadcast, 0..200))
            .chain(sends(3, Dest::Node(0), 300..400))
            .collect();
        for m in sent.iter().rev() {
            c.send(m.clone());
        }
        // A unicast to no node, and (as only a corrupt snapshot holds) a message from none.
        c.send(Message {
            seq: 200,
            ..msg(1, Dest::Node(9))
        });
        c.send(msg(9, Dest::Broadcast));
        let mut inboxes = vec![Vec::new(); 4];
        let delivered = c.deliver(&air(&pos, &t, &r, seed), &mut inboxes);
        // From S, the station and A each take their own draw, and R takes A's. From R the tree runs
        // R → A → S → station, and A's hop is clean. A unicast takes the same draws on its path.
        let ok = |m: &Message, v: NodeId, p: f64| hop_draw(seed, m, v) >= p;
        let (mut want, mut lost) = (vec![Vec::new(); 4], 0);
        for m in &sent {
            let got = if m.from == 1 {
                let a = ok(m, 2, p_sa);
                [ok(m, 0, p_up), false, a, a]
            } else {
                let s = ok(m, 1, p_as);
                [s && ok(m, 0, p_up), s, true, false]
            };
            let receivers: Vec<usize> = match m.to {
                Dest::Broadcast => (0..4).filter(|&v| v != m.from as usize).collect(),
                Dest::Node(d) => vec![d as usize],
            };
            for v in receivers {
                if got[v] {
                    want[v].push(m.clone());
                } else {
                    lost += 1;
                }
            }
        }
        assert_eq!(inboxes, want);
        assert_eq!(delivered, want.iter().map(Vec::len).sum::<usize>() as u64);
        assert!(lost > 20, "{lost} receptions lost");
        assert_eq!(
            c.stats(),
            &ChannelStats {
                lost_to_error: lost,
                unreachable: 0,
                max_hops: 3,
                by_class: c.stats().by_class.clone(),
            }
        );
        assert!(
            c.in_flight.is_empty(),
            "the messages to and from no node go nowhere, uncounted, and nothing waits"
        );
    }

    #[test]
    fn on_a_clean_mesh_the_radio_channel_fills_inboxes_as_the_ideal_one_does() {
        let (t, r) = (flat(), clean());
        let pos: Vec<Vec3> = (0..5)
            .map(|i| Vec3::new(1000.0 + 700.0 * f64::from(i), 1000.0, 300.0))
            .collect();
        let (mut ideal, mut radio) = (
            IdealChannel::default(),
            RadioChannel::new(LinkCache::new(&pos, &t, &r, &[])),
        );
        for (from, seq) in [(4, 0), (2, 0), (2, 1), (0, 0), (3, 0)] {
            let m = Message {
                seq,
                ..msg(from, Dest::Broadcast)
            };
            ideal.send(m.clone());
            radio.send(m);
        }
        let (mut a, mut b) = (vec![Vec::new(); 5], vec![Vec::new(); 5]);
        ideal.deliver(5, &mut a, None);
        radio.deliver(&air(&pos, &t, &r, 1), &mut b);
        assert_eq!(a, b);
        assert_eq!(
            radio.stats(),
            &ChannelStats {
                lost_to_error: 0,
                unreachable: 0,
                max_hops: 1,
                by_class: radio.stats().by_class.clone(),
            }
        );
    }

    #[test]
    fn radio_inboxes_are_in_sent_tick_sender_and_sequence_order() {
        // Mixed sent ticks, and one sender's messages out of order: a key without any one of
        // sent_tick, from and seq orders these differently.
        let (t, r) = (flat(), clean());
        let pos: Vec<Vec3> = (0..5)
            .map(|i| Vec3::new(1000.0 + 700.0 * f64::from(i), 1000.0, 300.0))
            .collect();
        let (mut ideal, mut radio) = (
            IdealChannel::default(),
            RadioChannel::new(LinkCache::new(&pos, &t, &r, &[])),
        );
        for (sent_tick, from, seq) in [(4, 0, 5), (3, 2, 0), (4, 1, 3), (3, 3, 1), (4, 0, 2)] {
            let m = Message {
                seq,
                sent_tick,
                ..msg(from, Dest::Broadcast)
            };
            ideal.send(m.clone());
            radio.send(m);
        }
        let (mut a, mut b) = (vec![Vec::new(); 5], vec![Vec::new(); 5]);
        radio.deliver(&air(&pos, &t, &r, 1), &mut a);
        ideal.deliver(5, &mut b, None);
        assert_eq!(
            a[4].iter()
                .map(|m| (m.sent_tick, m.from, m.seq))
                .collect::<Vec<_>>(),
            vec![(3, 2, 0), (3, 3, 1), (4, 0, 2), (4, 0, 5), (4, 1, 3)]
        );
        assert_eq!(a, b);
    }

    #[test]
    fn a_unicast_follows_its_tree_and_a_node_outside_the_component_is_unreachable() {
        let (t, r, pos) = (flat(), clean(), chain());
        let mut c = RadioChannel::new(LinkCache::new(&pos, &t, &r, &[]));
        c.send(msg(1, Dest::Node(3)));
        c.send(Message {
            seq: 1,
            ..msg(1, Dest::Node(0))
        });
        let mut inboxes = vec![Vec::new(); 4];
        c.deliver(&air(&pos, &t, &r, 1), &mut inboxes);
        assert_eq!(
            inboxes.iter().map(Vec::len).collect::<Vec<_>>(),
            vec![0, 0, 0, 1]
        );
        assert_eq!((c.stats().unreachable, c.stats().max_hops), (1, 2));
    }

    #[test]
    fn a_deaf_drone_reports_directly_while_its_orders_do_not_arrive() {
        use crate::interference::{InterferenceSource, ni_by_node};
        use skein_model::mission::MissionIntent;
        use skein_model::msg::{TrackId, TrackReport};

        let (t, r) = (flat(), clean());
        let pos = [
            Vec3::new(1000.0, 1000.0, 300.0),
            Vec3::new(2000.0, 1000.0, 300.0),
        ];
        let source = InterferenceSource {
            power_w: 0.01,
            ..InterferenceSource::new(Vec3::new(2010.0, 1000.0, 300.0))
        };
        let mut ni = Vec::new();
        ni_by_node(
            &r,
            &[source],
            &pos,
            &|from, to| radio::link_loss_db(&t, from, to, &r),
            &mut ni,
        );
        let mut a = air(&pos, &t, &r, 1);
        a.ni_dbm = &ni;
        let mut c = RadioChannel::new(LinkCache::new_with_ni(&pos, &t, &r, &[], &ni));
        let intent = Message {
            payload: Payload::Intent(MissionIntent {
                version: 1,
                areas: vec![],
                high: vec![],
                refresh_tick: 0,
            }),
            ..msg(0, Dest::Broadcast)
        };
        let report = Message {
            payload: Payload::TrackReport(TrackReport {
                id: TrackId { origin: 1, seq: 0 },
                state: [0.0; 4],
                cov: [[0.0; 4]; 4],
                meas_tick: 4,
                source: 1,
            }),
            ..msg(1, Dest::Broadcast)
        };
        c.send(intent);
        c.send(report.clone());
        let mut inboxes = vec![Vec::new(); 2];
        assert_eq!(c.deliver(&a, &mut inboxes), 1);
        assert_eq!(inboxes[0], vec![report]);
        assert!(inboxes[1].is_empty());
        assert_ne!(c.links().component(0), c.links().component(1));
        assert_eq!((c.stats().unreachable, c.stats().max_hops), (1, 1));
    }

    #[test]
    fn direct_unicasts_use_receiver_noise_and_the_same_packet_error_draw() {
        let (t, r) = (flat(), spec());
        let pos = [
            Vec3::new(1000.0, 1000.0, 300.0),
            Vec3::new(2000.0, 1000.0, 300.0),
        ];
        let loss = radio::link_loss_db(&t, pos[0], pos[1], &r);
        let ni = [
            r.received_dbm(1, 0, loss) - 13.0,
            r.received_dbm(0, 1, loss) - 10.0,
        ];
        let mut a = air(&pos, &t, &r, 7);
        a.ni_dbm = &ni;
        let mut c = RadioChannel::new(LinkCache::new_with_ni(&pos, &t, &r, &[], &ni));
        let sent: Vec<_> = (0..100)
            .map(|seq| Message {
                seq,
                ..msg(1, Dest::Node(0))
            })
            .collect();
        for m in &sent {
            c.send(m.clone());
        }
        let pe = r.packet_error(c.links().sinr_db(1, 0, &r, ni[0]));
        let expected: Vec<_> = sent
            .into_iter()
            .filter(|m| hop_draw(a.seed, m, 0) >= pe)
            .collect();
        assert!(!expected.is_empty() && expected.len() < 100);
        let mut inboxes = vec![Vec::new(); 2];
        c.deliver(&a, &mut inboxes);
        assert_eq!(inboxes[0], expected);
        assert_eq!(c.stats().lost_to_error, 100 - expected.len() as u64);
        assert_eq!(c.stats().unreachable, 0);
    }

    #[test]
    fn a_cut_blocks_one_way_reception_and_its_neighbor_visibility() {
        let (t, r) = (flat(), clean());
        let pos = [
            Vec3::new(1000.0, 1000.0, 300.0),
            Vec3::new(2000.0, 1000.0, 300.0),
        ];
        let loss = radio::link_loss_db(&t, pos[0], pos[1], &r);
        let ni = [r.noise_floor_dbm, r.received_dbm(0, 1, loss) - 10.0];
        let cuts = [vec![true, false]];
        let mut a = air(&pos, &t, &r, 1);
        a.ni_dbm = &ni;
        a.cuts = &cuts;
        let mut c = RadioChannel::new(LinkCache::new_with_ni(&pos, &t, &r, &cuts, &ni));
        c.send(msg(1, Dest::Broadcast));
        let mut inboxes = vec![Vec::new(); 2];
        let mut transmitted = Vec::new();
        assert_eq!(
            c.deliver_observed(&a, &mut inboxes, &mut transmitted, None),
            0
        );
        assert!(c.links().up(1, 0) && !c.links().directed(1, 0));
        assert_eq!(transmitted, vec![false, true]);
    }

    #[test]
    fn a_one_way_reception_never_forwards_into_its_own_component() {
        let (t, r, pos) = (flat(), clean(), chain());
        let loss = radio::link_loss_db(&t, pos[2], pos[1], &r);
        let mut ni = vec![r.noise_floor_dbm; pos.len()];
        ni[1] = r.received_dbm(2, 1, loss) - 10.0;
        let mut a = air(&pos, &t, &r, 1);
        a.ni_dbm = &ni;
        let mut c = RadioChannel::new(LinkCache::new_with_ni(&pos, &t, &r, &[], &ni));
        assert!(c.links().directed(1, 2) && !c.links().directed(2, 1));
        assert!(c.links().linked(2, 3));
        c.send(msg(1, Dest::Broadcast));
        let mut inboxes = vec![Vec::new(); 4];
        let mut transmitted = Vec::new();
        c.deliver_observed(&a, &mut inboxes, &mut transmitted, None);
        assert_eq!(
            inboxes.iter().map(Vec::len).collect::<Vec<_>>(),
            vec![0, 0, 1, 0]
        );
        assert_eq!(transmitted, vec![false, true, false, false]);
    }

    #[test]
    fn forwarders_do_not_deliver_one_way_outside_the_original_senders_component() {
        let (t, r) = (flat(), clean());
        let pos = [
            (59000.0, 59000.0),
            (14000.0, 10000.0),
            (18000.0, 10000.0),
            (27000.0, 10000.0),
        ]
        .map(|(e, n)| Vec3::new(e, n, 300.0));
        let loss = radio::link_loss_db(&t, pos[3], pos[2], &r);
        let mut ni = vec![r.noise_floor_dbm; pos.len()];
        ni[2] = r.received_dbm(3, 2, loss) - 10.0;
        let mut a = air(&pos, &t, &r, 1);
        a.ni_dbm = &ni;
        let mut c = RadioChannel::new(LinkCache::new_with_ni(&pos, &t, &r, &[], &ni));
        assert!(c.links().linked(1, 2) && c.links().directed(2, 3));
        assert!(!c.links().directed(1, 3) && !c.links().directed(3, 2));
        c.send(msg(1, Dest::Broadcast));
        let mut inboxes = vec![Vec::new(); 4];
        c.deliver(&a, &mut inboxes);
        assert_eq!(
            inboxes.iter().map(Vec::len).collect::<Vec<_>>(),
            vec![0, 0, 1, 0]
        );
    }

    #[test]
    fn observed_transmitters_include_forwarders_only_after_their_reception() {
        let (t, r, pos) = (flat(), clean(), chain());
        let mut c = RadioChannel::new(LinkCache::new(&pos, &t, &r, &[]));
        c.send(msg(1, Dest::Broadcast));
        let mut inboxes = vec![Vec::new(); 4];
        let mut transmitted = vec![true; 10];
        c.deliver_observed(&air(&pos, &t, &r, 1), &mut inboxes, &mut transmitted, None);
        assert_eq!(transmitted, vec![false, true, true, false]);
        assert_eq!(
            inboxes.iter().map(Vec::len).collect::<Vec<_>>(),
            vec![0, 0, 1, 1]
        );

        let r = RadioParams { p_edge: 1.0, ..r };
        let mut ni = vec![r.noise_floor_dbm; pos.len()];
        ni[2] = c.links().received_dbm(1, 2, &r) - 12.0;
        let mut a = air(&pos, &t, &r, 1);
        a.ni_dbm = &ni;
        c.send(msg(1, Dest::Broadcast));
        let mut inboxes = vec![Vec::new(); 4];
        c.deliver_observed(&a, &mut inboxes, &mut transmitted, None);
        assert!(
            c.links().directed(1, 2),
            "a failed packet still has a visible physical sender"
        );
        assert_eq!(transmitted, vec![false, true, false, false]);
        assert!(inboxes.iter().all(Vec::is_empty));
        c.deliver_observed(&a, &mut inboxes, &mut transmitted, None);
        assert_eq!(
            transmitted,
            vec![false; 4],
            "quiet ticks clear the scratch flags"
        );
    }

    #[test]
    fn the_delivery_log_holds_one_outcome_per_receiver_and_conserves_every_class() {
        let (pos, t, r) = (chain(), flat(), spec());
        let mut c = RadioChannel::new(LinkCache::new(&pos, &t, &r, &[]));
        for from in 0..pos.len() as u32 {
            c.send(msg(from, Dest::Broadcast));
        }
        let (mut inboxes, mut sent, mut log) =
            (vec![Vec::new(); pos.len()], Vec::new(), Vec::new());
        let delivered = c.deliver_observed(
            &air(&pos, &t, &r, 9),
            &mut inboxes,
            &mut sent,
            Some(&mut log),
        );
        assert_eq!(
            log.len(),
            pos.len() * (pos.len() - 1),
            "one outcome per (message, receiver)"
        );
        assert_eq!(
            log.iter()
                .filter(|d| d.outcome == Outcome::Delivered)
                .count() as u64,
            delivered
        );
        let s = c.stats();
        let n = |o: Outcome| log.iter().filter(|d| d.outcome == o).count() as u64;
        assert_eq!(
            (n(Outcome::LostToError), n(Outcome::Unreachable)),
            (s.lost_to_error, s.unreachable)
        );
        assert!(
            log.windows(2)
                .all(|w| (w[0].sent_tick, w[0].from, w[0].seq, w[0].to)
                    < (w[1].sent_tick, w[1].from, w[1].seq, w[1].to))
        );
    }

    /// The chain world's log at `seed`: every node broadcasts one heartbeat.
    fn chain_log(seed: u64) -> (Vec<Delivery>, ChannelStats) {
        let (pos, t, r) = (chain(), flat(), spec());
        let mut c = RadioChannel::new(LinkCache::new(&pos, &t, &r, &[]));
        for from in 0..pos.len() as u32 {
            c.send(msg(from, Dest::Broadcast));
        }
        let (mut inboxes, mut sent, mut log) =
            (vec![Vec::new(); pos.len()], Vec::new(), Vec::new());
        c.deliver_observed(
            &air(&pos, &t, &r, seed),
            &mut inboxes,
            &mut sent,
            Some(&mut log),
        );
        (log, c.stats().clone())
    }

    #[test]
    fn the_delivery_log_records_a_lost_reception_and_matches_the_stats_that_count_it() {
        // Seed 6 loses two receptions on the chain world (seeds 1-50: 6, 7, 11, 13, 14, ... do).
        let (log, s) = chain_log(6);
        let lost = log
            .iter()
            .filter(|d| d.outcome == Outcome::LostToError)
            .count() as u64;
        assert!(
            lost > 0 && s.lost_to_error > 0,
            "the seed no longer loses one"
        );
        assert_eq!(lost, s.lost_to_error);
        assert!(
            log.iter()
                .filter(|d| d.outcome != Outcome::Delivered)
                .all(|d| d.hops == 0),
            "an undelivered reception has no route"
        );
    }

    #[test]
    fn the_delivery_log_names_the_routes_hops_one_way_receptions_and_unicasts() {
        // The chain world: node 1 reaches node 3 over two hops.
        let (log, _) = chain_log(9);
        assert!(
            log.iter()
                .any(|d| (d.from, d.to, d.outcome, d.hops) == (1, 3, Outcome::Delivered, 2)),
            "{log:?}"
        );
        assert!(
            log.iter()
                .filter(|d| d.outcome == Outcome::Delivered)
                .all(|d| d.hops >= 1)
        );

        // The three-node world of the class-conservation test: node 1 is heard by node 0 one way, node 2 is out of
        // reach. Twenty broadcasts and twenty unicasts to node 0, at an edge error of one half.
        let (t, r) = (
            flat(),
            RadioParams {
                p_edge: 0.5,
                ..spec()
            },
        );
        let pos = [
            Vec3::new(1000.0, 1000.0, 300.0),
            Vec3::new(2000.0, 1000.0, 300.0),
            Vec3::new(59000.0, 59000.0, 300.0),
        ];
        let loss = radio::link_loss_db(&t, pos[0], pos[1], &r);
        let ni = [
            r.received_dbm(1, 0, loss) - 13.0,
            r.received_dbm(0, 1, loss) - 10.0,
            r.noise_floor_dbm,
        ];
        let mut a = air(&pos, &t, &r, 1);
        a.ni_dbm = &ni;
        let mut c = RadioChannel::new(LinkCache::new_with_ni(&pos, &t, &r, &[], &ni));
        for seq in 0..40 {
            let to = if seq % 2 == 0 {
                Dest::Broadcast
            } else {
                Dest::Node(0)
            };
            c.send(Message { seq, ..msg(1, to) });
        }
        let (mut inboxes, mut sent, mut log) = (vec![Vec::new(); 3], Vec::new(), Vec::new());
        c.deliver_observed(&a, &mut inboxes, &mut sent, Some(&mut log));
        assert_eq!(
            log.len(),
            20 * 2 + 20,
            "a broadcast has two receivers, a unicast one"
        );
        let to = |n: NodeId| log.iter().filter(move |d| d.to == n);
        assert_eq!(to(2).count(), 20);
        assert!(to(2).all(|d| d.outcome == Outcome::Unreachable && d.hops == 0));
        assert_eq!(to(0).count(), 40);
        assert!(
            to(0).any(|d| d.outcome == Outcome::Delivered && d.hops == 1),
            "a one-way reception is one hop"
        );
        assert!(to(0).any(|d| d.outcome == Outcome::LostToError && d.hops == 0));
        assert!(
            log.iter().filter(|d| d.to == 0 && d.seq % 2 == 1).count() == 20,
            "every unicast has its one entry"
        );
    }

    #[test]
    fn the_delivery_log_carries_the_version_of_durable_payloads_only() {
        use skein_model::geom::Vec2;
        use skein_model::mission::MissionIntent;
        use skein_model::msg::{PatrolArea, RelayPlan};

        let (pos, t, r) = (chain(), flat(), spec());
        let mut c = RadioChannel::new(LinkCache::new(&pos, &t, &r, &[]));
        let intent = MissionIntent {
            version: 7,
            ..MissionIntent::default()
        };
        let area = PatrolArea {
            center: Vec2::ZERO,
            radius: 1.0,
        };
        let payloads = [
            Payload::Intent(intent),
            Payload::PatrolArea { area, seq: 42 },
            msg(1, Dest::Broadcast).payload,
            Payload::RelayPlan(RelayPlan {
                seq: 3,
                release: vec![2],
            }),
        ];
        for (seq, payload) in payloads.into_iter().enumerate() {
            c.send(Message {
                seq: seq as u32,
                payload,
                ..msg(1, Dest::Broadcast)
            });
        }
        let (mut inboxes, mut sent, mut log) = (vec![Vec::new(); 4], Vec::new(), Vec::new());
        c.deliver_observed(
            &air(&pos, &t, &r, 9),
            &mut inboxes,
            &mut sent,
            Some(&mut log),
        );
        let of = |k: PayloadKind| log.iter().filter(move |d| d.kind == k).collect::<Vec<_>>();
        for (kind, version) in [
            (PayloadKind::Intent, Some(7)),
            (PayloadKind::PatrolArea, Some(42)),
            (PayloadKind::Heartbeat, None),
            (PayloadKind::RelayPlan, Some(3)),
        ] {
            let entries = of(kind);
            assert_eq!(entries.len(), 3, "{kind:?}: one per receiver");
            assert!(entries.iter().all(|d| d.version == version), "{kind:?}");
        }
    }

    #[test]
    fn every_payload_kind_counts_in_the_class_it_names() {
        assert_eq!(PayloadKind::RelayPlan.class(), "coordination");
        assert_eq!(PayloadKind::Assignment.class(), "coordination");
        for kind in [
            PayloadKind::Heartbeat,
            PayloadKind::RadioHeartbeat,
            PayloadKind::PatrolArea,
            PayloadKind::TrackReport,
            PayloadKind::Coverage,
            PayloadKind::CoverageSlice,
            PayloadKind::Allocation,
            PayloadKind::Intent,
            PayloadKind::RelayPlan,
            PayloadKind::Assignment,
        ] {
            let mut classes = DeliveryClasses::default();
            classes.for_kind(kind).sent = 1;
            let json = serde_json::to_value(&classes).unwrap();
            assert_eq!(json[kind.class()]["sent"], 1, "{kind:?}");
        }
    }

    #[test]
    fn delivery_classes_conserve_routed_and_direct_reception_outcomes() {
        use skein_model::geom::Vec2;
        use skein_model::mission::MissionIntent;
        use skein_model::msg::{PatrolArea, TrackId, TrackReport};
        use skein_model::radio_observation::RadioReport;

        let (t, r) = (
            flat(),
            RadioParams {
                p_edge: 0.5,
                ..spec()
            },
        );
        let pos = [
            Vec3::new(1000.0, 1000.0, 300.0),
            Vec3::new(2000.0, 1000.0, 300.0),
            Vec3::new(59000.0, 59000.0, 300.0),
        ];
        let loss = radio::link_loss_db(&t, pos[0], pos[1], &r);
        let ni = [
            r.received_dbm(1, 0, loss) - 13.0,
            r.received_dbm(0, 1, loss) - 10.0,
            r.noise_floor_dbm,
        ];
        let mut a = air(&pos, &t, &r, 1);
        a.ni_dbm = &ni;
        let mut channel = RadioChannel::new(LinkCache::new_with_ni(&pos, &t, &r, &[], &ni));
        assert!(channel.links().directed(1, 0) && !channel.links().linked(1, 0));
        let mut messages = Vec::new();
        for seq in 0..500 {
            let mut message = Message {
                seq,
                ..msg(1, Dest::Broadcast)
            };
            message.payload = match seq % 5 {
                0 if seq % 10 == 0 => Payload::Intent(MissionIntent::default()),
                0 => Payload::PatrolArea {
                    area: PatrolArea {
                        center: Vec2::ZERO,
                        radius: 1.0,
                    },
                    seq: u64::from(seq),
                },
                1 => Payload::Allocation {
                    claims: vec![],
                    search: None,
                },
                2 => Payload::TrackReport(TrackReport {
                    id: TrackId { origin: 1, seq },
                    state: [0.0; 4],
                    cov: [[0.0; 4]; 4],
                    meas_tick: 4,
                    source: 1,
                }),
                3 if seq % 10 == 3 => message.payload,
                3 => Payload::RadioHeartbeat {
                    heartbeat: *message.payload.heartbeat().unwrap(),
                    radio: RadioReport::default(),
                },
                _ => Payload::Coverage {
                    tick: 4,
                    cells: vec![],
                },
            };
            messages.push(message.clone());
            channel.send(message);
        }
        let mut inboxes = vec![Vec::new(); 3];
        let delivered = channel.deliver(&a, &mut inboxes);
        let stats = channel.stats();
        let by = &stats.by_class;
        let classes = [
            &by.intent,
            &by.coordination,
            &by.reports,
            &by.heartbeat,
            &by.coverage,
        ];
        for counts in classes {
            assert_eq!(counts.sent, 100);
            assert_eq!(counts.unreachable, 100);
            assert_eq!(
                counts.delivered + counts.lost_to_error + counts.unreachable,
                2 * counts.sent
            );
            assert!(counts.delivered > 0 && counts.lost_to_error > 0);
        }
        assert_eq!(delivered, classes.iter().map(|c| c.delivered).sum::<u64>());
        assert_eq!(
            stats.lost_to_error,
            classes.iter().map(|c| c.lost_to_error).sum::<u64>()
        );
        assert_eq!(stats.unreachable, 500);
        assert_eq!(inboxes[0].len() as u64, delivered);
        assert!(inboxes[1].is_empty() && inboxes[2].is_empty());

        // Lift the noise: the same two nodes now route over their two-way pair. These clean
        // receptions add to the same counters without losing the earlier direct outcomes.
        for message in messages {
            channel.send(message);
        }
        a.ni_dbm = &[];
        a.tick += 1;
        assert_eq!(channel.deliver(&a, &mut inboxes), 500);
        assert!(channel.links().linked(1, 0));
        let by = &channel.stats().by_class;
        for counts in [
            &by.intent,
            &by.coordination,
            &by.reports,
            &by.heartbeat,
            &by.coverage,
        ] {
            assert_eq!(counts.sent, 200);
            assert_eq!(counts.unreachable, 200);
            assert_eq!(
                counts.delivered + counts.lost_to_error + counts.unreachable,
                2 * counts.sent
            );
        }
    }

    proptest! {
        #[test]
        fn loss_free_delivery_is_the_component_plus_direct_receptions(xs in prop::collection::vec((0.0..40_000.0f64, 0.0..40_000.0f64), 2..10), from in 0usize..10) {
            let pos: Vec<Vec3> = xs.iter().map(|&(e, n)| Vec3::new(e, n, 300.0)).collect();
            let from = from % pos.len();
            let links = LinkCache::new(&pos, &flat(), &clean(), &[]);
            for (v, got) in broadcast(&pos, &clean(), from as u32, 0, 1).into_iter().enumerate() {
                prop_assert_eq!(got, v != from && (links.component(v) == links.component(from) || links.directed(from, v)), "node {}", v);
            }
        }
    }
}

#[cfg(test)]
mod reconciliation_tests;
