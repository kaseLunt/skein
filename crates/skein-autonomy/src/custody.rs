//! The custody brain (spec §6.4–6.7): search the mission areas, bid for custody slots, hold a
//! slot from the best observation point, hand it over make-before-break, and explain every choice
//! in a decision record. It owns the same `Perception` as every other node.
//!
//! A drone names a slot by its own name for the slot's track, and reads every other node's name for one through its
//! own tracks (M2 spec §5.2, `resolve.rs`): a teammate's claim and a slot of the station's order each say where their
//! author held the track, and stand on the track of the drone's own that the position resolves to. So the winners of
//! a round, the card's rows and the reporting authority below are all by the drone's own slots. Its own claim says
//! where it holds its track, and is the only claim it ever renames.
//!
//! The team's relay (M2 spec §7.4, `climb.rs`) is the exception: a climbed drone the station names holds its position,
//! bids for no slot, keeps no search goal, and its claim on a slot it holds stands at zero until a teammate takes it.
//!
//! In the central comparison arm (`central.rs`) a drone follows the station's newest assignment while it is live: its
//! allocation round settles the held slot against the station's holders and takes the slot the station gave it, in place
//! of the auction's winners and its own bid. Nothing else of the brain changes, and with no live order the round is the
//! auction as below.
//!
//! In the controller-alone arm (`custody.fallback: none` under the central allocation; the design note's addendum) a
//! drone whose order has lapsed does not fall back to the auction. Its last order stays in force for its own slot and
//! for nothing else: it keeps the slot it was last given while it holds that slot's track, lets a hand-over it had
//! begun run its course, searches otherwise, and makes no bid. It coordinates with no teammate by itself.
//!
//! In the arm between the two (`custody.fallback: solo`: each for itself) a drone whose order has lapsed has its own
//! initiative and no coordination: it takes a slot on a vehicle its own sensor is watching, the one it scores
//! highest, whoever else holds it, and keeps it while it holds the track. It reads no teammate's claim and gossips
//! none, so it is never outbid and begins no hand-over.
//!
//! Until its first order a drone of any arm runs the auction (the note's third addendum): the arms with a controller
//! differ only once an order has been heard and has lapsed, and with every order arriving they are one run.
//!
//! Reporting authority: a drone reports the track it holds or is handing over, and a confirmed
//! track nobody holds once the track is a report period old (so a custodian's report can reach it
//! first and give it the custodian's identity). Everyone else stays quiet.

use crate::DroneAutonomy;
use crate::auction::{ClaimTable, choose, rows, to_beat};
use crate::central::Order;
use crate::climb::{Climb, Stranded, Teammate};
use crate::contact::{Own, StationContact, heartbeat};
use crate::intent::IntentSync;
use crate::observe::{ObsPoint, Planner, los_loss_s};
use crate::patrol::HEARTBEAT_PERIOD_TICKS;
use crate::radio::RadioState;
use crate::resolve::Reader;
use crate::score::Scoring;
use crate::search::{Coverage, best_cells, cell_of, slice_index};
use crate::track::{Perception, Role, Track};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::{CellGrid, MissionArea, MissionIntent};
use skein_model::msg::{
    Claim, Claimed, Dest, GROUND_STATION, Held, NodeId, Payload, SlotId, TrackId,
};
use skein_model::params::{CustodyParams, TrackingParams};
use skein_model::view::{
    Activity, Alternative, DecisionRecord, Intents, LocalView, MotionCommand, Outgoing, Reason,
};
use std::collections::BTreeMap;

/// The priority of the track `id` at `pos` and how many custody slots it has (spec §6.5, §7.5):
/// the highest mission area containing it, the scenario's `areas` or the operator's in `intent`
/// (`custody.outside_priority` outside them all), and at least `custody.high_priority` when the
/// operator set it to high priority; two slots from `custody.high_priority` up, else one. The one
/// slot rule: drones bid for and retire slots by it with their own intent and track estimate, and
/// the operator view counts a track's custodians against it with the ground station's.
pub fn track_priority(
    intent: &MissionIntent,
    areas: &[MissionArea],
    custody: &CustodyParams,
    id: TrackId,
    pos: Vec2,
) -> (f64, u8) {
    let area = intent
        .priority(areas, pos)
        .unwrap_or(custody.outside_priority);
    let p = if intent.is_high(id) {
        area.max(custody.high_priority)
    } else {
        area
    };
    (p, if p >= custody.high_priority { 2 } else { 1 })
}

/// What the drone is doing.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum Duty {
    /// Flying to a stale cell chosen at tick `since`, or hovering when there is none.
    Search { cell: Option<u32>, since: u64 },
    /// Holding `slot`, watching from `point`.
    Custody { slot: SlotId, point: ObsPoint },
    /// Outbid by `to`: still watching `slot` until `to` reports it, at most until tick `until`.
    Handover {
        slot: SlotId,
        point: ObsPoint,
        to: NodeId,
        until: u64,
    },
}

const SEARCHING: Duty = Duty::Search {
    cell: None,
    since: 0,
};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CustodyBrain {
    perception: Perception,
    coverage: Coverage,
    claims: ClaimTable,
    /// Teammates' announced search goals.
    teammates: BTreeMap<NodeId, Vec2>,
    duty: Duty,
    record: DecisionRecord,
    /// Coverage updates made so far: selects which footprint subset the next one tests.
    updates: u64,
    /// The operator's intent, the newest station-authored copy heard from any sender, and its anti-entropy state.
    sync: IntentSync,
    /// What this drone has heard from the ground station, for its heartbeat.
    contact: StationContact,
    radio: Option<RadioState>,
    /// Whether the terrain guard acted since this drone's last heartbeat: set every tick, cleared when one is sent.
    guard_latch: bool,
    /// The stranded side's climb (§7.4): the teammates heard, this drone's climb and the newest relay plan heard.
    stranded: Stranded,
    /// The central arm: the newest station assignment that covers this drone, live or not. `None` in every other arm,
    /// where the station sends none.
    order: Option<Order>,
}

impl CustodyBrain {
    pub fn new(grid: &CellGrid) -> Self {
        Self {
            perception: Perception::new(Role::Drone),
            coverage: Coverage::new(grid),
            claims: ClaimTable::default(),
            teammates: BTreeMap::new(),
            duty: SEARCHING,
            record: DecisionRecord::default(),
            updates: 0,
            sync: IntentSync::default(),
            contact: StationContact::default(),
            radio: None,
            guard_latch: false,
            stranded: Stranded::default(),
            order: None,
        }
    }

    /// The station's assignment this drone follows at `now` (the central arm): the newest that covers it, while it is at
    /// most 10 s old. `None`: it allocates by the auction, or in the controller-alone arm goes on with `last_order`.
    pub fn order(&self, now: u64) -> Option<&Order> {
        self.order.as_ref().filter(|o| o.live(now))
    }

    /// The newest assignment that covered this drone, live or not.
    pub fn last_order(&self) -> Option<&Order> {
        self.order.as_ref()
    }

    /// Where this drone flies under an order that gives it a slot it cannot watch yet (the station's report of the track
    /// could not be fused, so it holds no track of that identity; or none of its own points sees the track): the
    /// station's position for the track.
    fn transit(&self, now: u64) -> Option<Vec2> {
        let (_, pos) = self.order(now)?.mine?;
        (matches!(self.duty, Duty::Search { .. }) && self.stranded.may_bid(now)).then_some(pos)
    }

    /// This drone's climb (§7.4), while it is climbed.
    pub fn climb(&self) -> Option<Climb> {
        self.stranded.climb()
    }

    /// The teammates this drone heard within 5 s, as its climb ranks them (§7.4).
    pub fn teammates(&self) -> &BTreeMap<NodeId, Teammate> {
        self.stranded.teammates()
    }

    /// Whether this drone is the team's relay at `now` (§7.4, `Stranded::relay`): it holds its position, makes no custody
    /// bid, and gives up any slot it holds.
    pub fn relay(&self, now: u64) -> bool {
        self.stranded.relay(now)
    }

    /// Since when the station's heartbeats have listed neither this drone nor a teammate it hears (§7.4,
    /// `Stranded::unheard_since`).
    pub fn unheard_since(&self) -> Option<u64> {
        self.stranded.unheard_since()
    }

    /// The operator's intent as this drone holds it: the newest station-authored copy it heard.
    pub fn intent(&self) -> &MissionIntent {
        self.sync.intent()
    }

    pub fn radio_report(&self) -> Option<&skein_model::radio_observation::RadioReport> {
        self.radio.as_ref().map(RadioState::report)
    }

    pub fn heard_station(&self) -> Option<u64> {
        self.contact.heard()
    }

    pub fn perception(&self) -> &Perception {
        &self.perception
    }

    pub fn coverage(&self) -> &Coverage {
        &self.coverage
    }

    /// Move the coverage grid's cells out, in cell order, leaving a grid of no cells. For the
    /// engine's snapshot, which takes them from a copy of the state (`skein_engine::snapshot`):
    /// a drone never decides with an empty grid.
    pub fn take_coverage_cells(&mut self) -> Vec<u32> {
        self.coverage.take_cells()
    }

    /// Put back the cells `take_coverage_cells` moved out, for the engine's snapshot restore.
    /// Refuses, handing `cells` back, unless this brain holds no grid (its cells were taken) and
    /// `cells` has one entry per cell of `grid`.
    pub fn restore_coverage_cells(
        &mut self,
        grid: &CellGrid,
        cells: Vec<u32>,
    ) -> Result<(), Vec<u32>> {
        if !self.coverage.has_no_cells() || cells.len() != grid.len() {
            return Err(cells);
        }
        self.coverage = Coverage::from_cells(cells);
        Ok(())
    }

    pub fn claims(&self) -> &ClaimTable {
        &self.claims
    }

    pub fn duty(&self) -> Duty {
        self.duty
    }

    /// The slot this drone holds or is handing over.
    pub fn slot(&self) -> Option<SlotId> {
        match self.duty {
            Duty::Search { .. } => None,
            Duty::Custody { slot, .. } | Duty::Handover { slot, .. } => Some(slot),
        }
    }

    /// The slot this drone holds or hands over, with its own estimate of the track's position.
    fn held(&self) -> Option<Held> {
        let (slot, handover) = match self.duty {
            Duty::Custody { slot, .. } => (slot, false),
            Duty::Handover { slot, .. } => (slot, true),
            Duty::Search { .. } => return None,
        };
        Some(Held {
            slot,
            pos: self.perception.track(slot.track)?.est.pos(),
            handover,
        })
    }

    fn change(&mut self, tick: u64, reason: Reason) {
        self.record.reason = reason;
        self.record.last_change_tick = tick;
    }

    /// Follow this step's identity changes for the held slot: a report fusion can rename a
    /// track at any node.
    fn follow_renames(&mut self) {
        let renames = self.perception.renames();
        if let Duty::Custody { slot, .. } | Duty::Handover { slot, .. } = &mut self.duty {
            for &(old, new) in renames {
                if slot.track == old {
                    slot.track = new;
                }
            }
        }
    }

    /// Follow this step's identity changes in this drone's own claim and in its own slot of the station's order: both
    /// name a slot by this drone's name for its track. A teammate's claim, and the order's other slots, stand as their
    /// authors made them, and are resolved to this drone's tracks by position each round (`resolve.rs`): a rename
    /// here says nothing of what another node's name stands for.
    fn rename_claims(&mut self, me: NodeId) {
        for &(old, new) in self.perception.renames() {
            self.claims.rename(me, old, new);
            if let Some(order) = &mut self.order {
                order.rename(old, new);
            }
        }
    }

    /// This drone as a reader of references to tracks (`resolve.rs`): its own tracks, at this tick.
    fn reader(&self, view: &LocalView<'_>) -> Reader<'_> {
        Reader::new(
            self.perception.tracks(),
            view.tick,
            view.dt,
            view.tracking,
            view.custody,
        )
    }

    /// What this drone's claim on `slot` is on (M2 spec §5.2): the slot, and its own estimate, at this tick, of where
    /// the slot's track is.
    fn claimed(&self, slot: SlotId) -> Option<Claimed> {
        let t = self
            .perception
            .track(slot.track)
            .expect("a slot is claimed on a track this drone holds");
        Some(Claimed {
            slot,
            pos: t.est.pos(),
        })
    }

    /// Merge teammates' coverage and allocation gossip.
    fn ingest(&mut self, view: &LocalView<'_>) {
        for msg in view.inbox {
            match &msg.payload {
                Payload::Coverage { tick, cells } => self.coverage.merge(*tick, cells),
                Payload::CoverageSlice { index, seen } => {
                    self.coverage.merge_slice(u32::from(*index), seen);
                }
                Payload::Allocation { claims, search } => {
                    for c in claims {
                        self.claims.merge(*c);
                    }
                    match search {
                        Some(p) => {
                            self.teammates.insert(msg.from, *p);
                        }
                        None => {
                            self.teammates.remove(&msg.from);
                        }
                    }
                }
                _ => {}
            }
        }
    }

    /// Per tick: the held track may have been dropped, and a handover may have completed or
    /// timed out.
    fn check_duty(&mut self, view: &LocalView<'_>) {
        match self.duty {
            Duty::Search { .. } => {}
            Duty::Custody { slot, .. } | Duty::Handover { slot, .. }
                if self.perception.track(slot.track).is_none() =>
            {
                self.duty = SEARCHING;
                self.change(view.tick, Reason::TrackLost);
            }
            Duty::Custody { .. } => {}
            Duty::Handover {
                slot, to, until, ..
            } => {
                if self
                    .perception
                    .fused()
                    .iter()
                    .any(|&(source, id)| source == to && id == slot.track)
                {
                    self.duty = SEARCHING;
                    self.change(view.tick, Reason::HandedOver { to });
                } else if view.tick >= until {
                    self.duty = SEARCHING;
                    self.change(view.tick, Reason::HandoverTimedOut { to });
                }
            }
        }
    }

    /// What this drone scores a bid from (`score.rs`): the public map and parameters in its view, and its own copy of
    /// the operator's intent.
    fn scoring<'a>(&'a self, view: &'a LocalView<'_>) -> Scoring<'a> {
        Scoring {
            planner: Planner::of(view),
            roads: view.map.roads,
            areas: &view.mission.areas,
            intent: self.sync.intent(),
        }
    }

    /// The priority of track `t` and how many slots it has, by this drone's own copy of the
    /// operator's intent and its own estimate of the track (`track_priority`).
    fn priority(&self, view: &LocalView<'_>, t: &Track) -> (f64, u8) {
        self.scoring(view).priority(t.id, t.est.pos())
    }

    /// Whether `slot`'s index no longer fits the track's current slot count (spec §6.5): a track
    /// keeps its second slot only while it stays high priority, so its holder releases the slot
    /// once the track leaves the area that gave it one or the operator clears its high priority.
    /// Uses the same slot-count computation `bid_for_slot` uses, so the two cannot disagree; slot
    /// 0 never retires, so no make-before-break is needed.
    fn slot_retired(&self, view: &LocalView<'_>, slot: SlotId) -> bool {
        let t = self
            .perception
            .track(slot.track)
            .expect("check_duty keeps the held or handed-over track");
        let (_, slots) = self.priority(view, t);
        slot.index >= slots
    }

    /// The forecast path of track `t` (spec §6.6).
    fn path(&self, view: &LocalView<'_>, t: &Track) -> Vec<Vec2> {
        self.scoring(view).path(t.est.pos(), t.est.vel())
    }

    /// This drone's bid for watching track `t` in `slot`, when it exceeds `floor`: the best
    /// observation point and the score breakdown (spec §6.5), from where it is and by its own
    /// estimate of the track. The score itself is `Scoring::bid`, which the station's central
    /// allocation shares.
    fn bid(
        &self,
        view: &LocalView<'_>,
        t: &Track,
        slot: SlotId,
        floor: f64,
        holder: bool,
    ) -> Option<(ObsPoint, Alternative)> {
        self.scoring(view).bid(
            view.nav.pos,
            t.id,
            t.est.pos(),
            t.est.vel(),
            slot,
            floor,
            holder,
        )
    }

    /// Whether this drone's own sensor updated `t` within the last second: only then does
    /// handing its slot over keep anything worth keeping (make-before-break).
    fn watching(view: &LocalView<'_>, t: &Track) -> bool {
        t.own_tick
            .is_some_and(|k| view.tick.saturating_sub(k) <= TrackingParams::ticks(1.0, view.dt))
    }

    /// Re-fetch the track held in `slot` and bid on it again this round: the custodian's
    /// continuity-bonus bid when `holder` is `true`, the challenger's bid made while handing
    /// over when `false`. Returns the track, the point to watch from (the previous `point` when
    /// the planner found none), the bid's score (0 when it found none) and the bid's
    /// `Alternative`, if any.
    fn rebid(
        &self,
        view: &LocalView<'_>,
        slot: SlotId,
        point: ObsPoint,
        holder: bool,
    ) -> (Track, ObsPoint, f64, Option<Alternative>) {
        let t = self
            .perception
            .track(slot.track)
            .expect("check_duty keeps the held or handed-over track")
            .clone();
        match self.bid(view, &t, slot, 0.0, holder) {
            Some((p, alt)) => (t, p, alt.score(), Some(alt)),
            None => (t, point, 0.0, None),
        }
    }

    /// Confirmed tracks within bidding reach, nearest first (ties by identity).
    fn reachable(&self, view: &LocalView<'_>) -> Vec<(f64, &Track)> {
        let here = view.nav.pos.horiz();
        let scoring = self.scoring(view);
        let mut tracks: Vec<(f64, &Track)> = self
            .perception
            .tracks()
            .iter()
            .filter(|t| t.is_confirmed())
            .filter_map(|t| scoring.reach(here, t.est.pos()).map(|d| (d, t)))
            .collect();
        tracks.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.id.cmp(&b.1.id)));
        tracks
    }

    /// The slot of track `t` that is cheapest for this drone to win, and the bid it must beat;
    /// `None` when this drone already wins every slot of `t`.
    fn cheapest_slot(
        &self,
        view: &LocalView<'_>,
        t: &Track,
        winners: &BTreeMap<SlotId, Claim>,
    ) -> Option<(SlotId, f64)> {
        let (_, slots) = self.priority(view, t);
        (0..slots)
            .map(|index| SlotId { track: t.id, index })
            .filter_map(|s| to_beat(winners, s, view.id, view.custody.hysteresis).map(|b| (s, b)))
            .min_by(|a, b| a.1.total_cmp(&b.1))
    }

    /// For the decision record only: the best slot this drone could bid for on a track other than
    /// `except`, scored without the auction's thresholds, so a slot it cannot win still shows its
    /// score. `known` holds bids already scored exactly this round; every other confirmed track
    /// within reach is scored, pruned only against the best score found so far. The decision
    /// itself keeps its pruned search.
    fn best_other_slot(
        &self,
        view: &LocalView<'_>,
        winners: &BTreeMap<SlotId, Claim>,
        except: Option<TrackId>,
        known: &[Alternative],
    ) -> Option<Alternative> {
        let track_of = |a: &Alternative| match a {
            Alternative::Hold { slot, .. } => Some(slot.track),
            Alternative::Search { .. } => None,
        };
        let mut best: Option<Alternative> = known
            .iter()
            .filter(|a| track_of(a) != except)
            .copied()
            .reduce(|a, b| if b.score() > a.score() { b } else { a });
        for (_, t) in self.reachable(view) {
            if Some(t.id) == except || known.iter().any(|a| track_of(a) == Some(t.id)) {
                continue;
            }
            let Some((slot, _)) = self.cheapest_slot(view, t, winners) else {
                continue;
            };
            let floor = best.map_or(0.0, |b| b.score());
            if let Some((_, alt)) = self.bid(view, t, slot, floor, false) {
                best = Some(alt);
            }
        }
        best
    }

    /// The decision record's options (spec §6.7): the option `chosen` this round, the best slot on
    /// another track and the best search cell other than the chosen one, best first.
    fn explain(
        &mut self,
        view: &LocalView<'_>,
        winners: &BTreeMap<SlotId, Claim>,
        chosen: Option<Alternative>,
        bids: &[Alternative],
        cells: &[Alternative],
    ) {
        let except = self.slot().map(|s| s.track);
        let best_slot = self.best_other_slot(view, winners, except, bids);
        let chosen_cell = chosen.as_ref().and_then(cell_of);
        let best_cell = cells.iter().find(|a| cell_of(a) != chosen_cell).copied();
        let mut alternatives: Vec<Alternative> = chosen
            .into_iter()
            .chain(best_slot)
            .chain(best_cell)
            .collect();
        // Stable: on equal scores the chosen option stays first.
        alternatives.sort_by(|a, b| b.score().total_cmp(&a.score()));
        self.record.chosen = chosen
            .and_then(|c| alternatives.iter().position(|a| *a == c))
            .map(|i| i as u8);
        self.record.alternatives = alternatives;
    }

    /// One allocation round (spec §6.5): settle the held slot, then bid for one or search. Returns the winning claims
    /// this drone knows once its own claim is made, by its own slots.
    fn round(&mut self, view: &LocalView<'_>, out: &mut Intents) -> BTreeMap<SlotId, Claim> {
        let c = view.custody;
        let lease = TrackingParams::ticks(c.lease_s, view.dt);
        let me = view.id;
        // Every teammate's claim, resolved to this drone's own tracks (M2 spec §5.2): the winners are keyed by this
        // drone's slots, whatever name each claimant holds the track under.
        let read = self.claims.read(&self.reader(view), me, lease);
        let winners = self.claims.winners(&read, me, view.tick, lease);
        out.resolutions.clone_from(&read.resolutions);
        // Under a live order (the central arm) the held slot is settled against the station's holders, and the slot the
        // station gave this drone is taken, in place of the auction's winners and a bid. With none, `settle` is the
        // auction's winners and every branch below marked "an order" is skipped.
        let order = self.order(view.tick).cloned();
        let ordered = order.as_ref().map(|o| o.winners(&self.reader(view), me));
        let settle = ordered.as_ref().unwrap_or(&winners);
        // Until its first order a drone of any arm runs the auction: the two arms below begin when an order has been
        // heard and has lapsed.
        let lapsed = order.is_none() && self.order.is_some();
        // The controller-alone arm, its order lapsed: the drone goes on alone. Its last order's own slot stands while it
        // holds a track of that identity, and is forgotten for good once it does not; nothing below settles a slot
        // against a teammate or bids.
        let alone = lapsed && c.alone_without_orders();
        // Each for itself, its order lapsed: a slot it holds is kept as the drone alone keeps one, and with none it
        // takes one on a vehicle it is watching, the one it scores highest. No claim is read, and none is gossiped.
        let solo = lapsed && c.solo_without_orders();
        if alone
            && let Some(last) = &mut self.order
            && let Some((given, _)) = last.mine
            && self.perception.track(given.track).is_none()
        {
            last.mine = None;
        }
        let last_given = if alone {
            self.order.as_ref().and_then(|o| o.mine)
        } else {
            None
        };
        let mine = order.as_ref().and_then(|o| o.mine).or(last_given);
        // The team's relay (§7.4) holds its position: it bids for no slot, and its claim on a slot it holds stands at
        // zero, so any teammate's bid takes the slot by the make-before-break path below.
        let relay = self.stranded.relay(view.tick);
        // The held slot's bid this round, and the slot bids a searcher scored.
        let mut held: Option<Alternative> = None;
        let mut bids: Vec<Alternative> = Vec::new();
        let mut my_claim = Claim {
            holder: me,
            on: None,
            bid: 0.0,
            tick: view.tick,
        };
        match self.duty {
            Duty::Search { .. } => {}
            // An order: the station counts a track's slots, so a slot it gave this drone is not retired by the drone's own
            // count.
            // Each for itself, a slot is kept while the track is held, however the drone came by it.
            Duty::Custody { slot, .. } | Duty::Handover { slot, .. }
                if !solo
                    && mine.is_none_or(|(s, _)| s != slot)
                    && self.slot_retired(view, slot) =>
            {
                self.duty = SEARCHING;
                self.change(view.tick, Reason::SlotRetired { slot });
            }
            // Alone: the slot it holds is the one it was last given (a slot given to another or to nobody was handed
            // over or let go within a round of that order), and it keeps it, whatever any teammate claims. Each for
            // itself: the slot it holds, given or taken, likewise.
            Duty::Custody { slot, point } if alone || solo => {
                let (_, point, bid, alt) = self.rebid(view, slot, point, true);
                held = alt;
                self.duty = Duty::Custody { slot, point };
                my_claim.on = self.claimed(slot);
                my_claim.bid = if relay { 0.0 } else { bid };
            }
            // Alone: a hand-over begun under a live order runs its course, to the successor that order named: it ends
            // on that drone's report or at its 30 s (`check_duty`), and the slot is not taken back. Each for itself: the
            // same, and once it is over the drone is free to take what it scores highest.
            Duty::Handover {
                slot,
                point,
                to,
                until,
            } if alone || solo => {
                let (_, point, _, alt) = self.rebid(view, slot, point, false);
                held = alt;
                self.duty = Duty::Handover {
                    slot,
                    point,
                    to,
                    until,
                };
            }
            Duty::Custody { slot, point } => {
                let (t, point, bid, alt) = self.rebid(view, slot, point, true);
                let bid = if relay { 0.0 } else { bid };
                held = alt;
                match settle.get(&slot) {
                    // Another drone's claim won the slot. This drone is now the challenger: it
                    // keeps the slot only with a bid beyond the hysteresis margin. Otherwise, if
                    // it is watching the vehicle, it keeps watching until the new custodian
                    // reports (make-before-break); if not, it lets go at once.
                    // Under an order the same: the station gave the slot to another drone, whose standing no bid beats.
                    Some(w) if w.holder != me && bid <= w.bid * (1.0 + c.hysteresis) => {
                        let path = self.path(view, &t);
                        let los = los_loss_s(
                            view.sensor,
                            view.map.terrain,
                            view.nav.pos,
                            &path,
                            c.sample_s,
                        );
                        self.duty = if Self::watching(view, &t) {
                            Duty::Handover {
                                slot,
                                point,
                                to: w.holder,
                                until: view.tick
                                    + TrackingParams::ticks(c.handover_timeout_s, view.dt),
                            }
                        } else {
                            SEARCHING
                        };
                        self.change(
                            view.tick,
                            Reason::Outbid {
                                by: w.holder,
                                los_loss_s: los,
                            },
                        );
                    }
                    // An order that gives the slot to nobody: released at once, with no successor to wait for.
                    None if order.is_some() => self.released_by_the_station(view),
                    _ => {
                        self.duty = Duty::Custody { slot, point };
                        my_claim.on = self.claimed(slot);
                        my_claim.bid = bid;
                    }
                }
            }
            Duty::Handover {
                slot,
                point,
                to,
                until,
            } => {
                let (_, point, bid, alt) = self.rebid(view, slot, point, false);
                held = alt;
                match settle.get(&slot) {
                    // An order that now gives the slot to nobody: the hand-over has no successor, and ends.
                    None if order.is_some() => self.released_by_the_station(view),
                    // The new custodian withdrew before reporting: take the slot back (a relay, at zero).
                    None => {
                        self.duty = Duty::Custody { slot, point };
                        self.change(view.tick, Reason::Won { slot, from: None });
                        my_claim.on = self.claimed(slot);
                        my_claim.bid = if relay { 0.0 } else { bid };
                    }
                    // An order that gives the slot back to this drone: it takes it back likewise.
                    Some(w) if order.is_some() && w.holder == me => {
                        self.duty = Duty::Custody { slot, point };
                        self.change(view.tick, Reason::Won { slot, from: None });
                        my_claim.on = self.claimed(slot);
                        my_claim.bid = if relay { 0.0 } else { bid };
                    }
                    Some(w) => {
                        self.duty = Duty::Handover {
                            slot,
                            point,
                            to: w.holder,
                            until,
                        };
                        if w.holder != to {
                            self.change(
                                view.tick,
                                Reason::Outbid {
                                    by: w.holder,
                                    los_loss_s: None,
                                },
                            );
                        }
                    }
                }
            }
        }
        // The option this drone carries out: the slot it still holds or hands over, a slot it
        // wins now, or its search goal.
        let mut chosen = if self.slot().is_some() { held } else { None };
        if matches!(self.duty, Duty::Search { .. }) && self.stranded.may_bid(view.tick) {
            let taken = match (&order, mine) {
                // Alone: no bid. The slot it was last given and had not yet taken when the order lapsed (it was still
                // handing another over, or its round had not come), if it holds that slot's track.
                (None, Some((slot, _))) if alone => {
                    self.take_ordered(view, slot, &winners, &mut bids)
                }
                (None, None) if alone => None,
                // Each for itself: a slot on a vehicle it is watching, the one it scores highest, whoever holds it.
                (None, _) if solo => self.take_for_itself(view, &mut bids),
                // The auction: bid, and claim the best slot this drone can win.
                (None, _) => self.bid_for_slot(view, &winners, &mut bids),
                // An order: the slot the station gave it, if it can watch it; if not it flies there (`transit`).
                (Some(_), Some((slot, _))) => self.take_ordered(view, slot, &winners, &mut bids),
                (Some(_), None) => None,
            };
            if let Some((slot, bid, alt)) = taken {
                my_claim.on = self.claimed(slot);
                my_claim.bid = bid;
                chosen = Some(alt);
            }
        }
        let goal = match self.duty {
            Duty::Search { cell, .. } => cell,
            _ => None,
        };
        let (cells, current) = self.best_search(view, goal);
        if relay && matches!(self.duty, Duty::Search { .. }) {
            // A holding relay keeps no search goal: its gossip names none, so it keeps no teammate off that ground.
            self.duty = SEARCHING;
        } else if let Some(pos) = self.transit(view.tick) {
            // An order's slot it cannot watch yet: its search goal is the cell the station places the track in, so its
            // gossip names the ground it is flying to. `motion` takes it to the position itself.
            let to = view.mission.grid.cell_at(pos);
            let since = match self.duty {
                Duty::Search { cell, since } if cell == to => since,
                _ => view.tick,
            };
            self.duty = Duty::Search { cell: to, since };
        } else if let Duty::Search { cell, since } = self.duty {
            self.reselect(view, &cells, cell.zip(current), since);
            if let Duty::Search {
                cell: Some(goal), ..
            } = self.duty
            {
                chosen = cells
                    .iter()
                    .chain(current.iter())
                    .find(|a| cell_of(a) == Some(goal))
                    .copied();
            }
        }
        // Each for itself, a drone claims nothing: its gossip carries its search goal and no claim, its own or another's.
        if !solo {
            self.claims.merge(my_claim);
        }
        self.explain(view, &winners, chosen, &bids, &cells);
        let winners = self.claims.winners(&read, me, view.tick, lease);
        // The card lists each winner under this drone's own name for the slot. The gossip passes each claim on as its
        // claimant made it, name and position: the winners, the claims about a vehicle this drone holds no track of
        // under their name, and its own.
        self.record.claims = rows(&winners);
        let mut claims: Vec<Claim> = (winners.values().copied())
            .chain(read.elsewhere())
            .collect();
        if !claims.iter().any(|w| w.holder == me) {
            claims.push(my_claim);
        }
        if solo {
            claims.clear();
        }
        let search = match self.duty {
            Duty::Search {
                cell: Some(cell), ..
            } => Some(view.mission.grid.center(cell)),
            _ => None,
        };
        out.outbox.push(Outgoing {
            to: Dest::Broadcast,
            payload: Payload::Allocation { claims, search },
        });
        winners
    }

    /// Under an order: the slot this drone held, or was handing over, is the station's to give, and it gave it to no
    /// drone.
    fn released_by_the_station(&mut self, view: &LocalView<'_>) {
        self.duty = SEARCHING;
        self.change(
            view.tick,
            Reason::Outbid {
                by: GROUND_STATION,
                los_loss_s: None,
            },
        );
    }

    /// Each for itself (`custody.fallback: solo`), its order lapsed and with no slot: take the slot this drone scores
    /// highest, by its own bid as in the auction (`bid`), among the first slots of the confirmed tracks within its
    /// reach that its own sensor is watching (`watching`), nearest first. A track it only knows from a teammate's
    /// report is no candidate: taking those gathered the fleet on the vehicles already found and ended the search (the
    /// note's third addendum). Whoever else holds that slot: no claim is read, so nothing is too dear to take and two
    /// drones may hold one slot. Returns the slot taken, its score and its `Alternative`.
    fn take_for_itself(
        &mut self,
        view: &LocalView<'_>,
        scored: &mut Vec<Alternative>,
    ) -> Option<(SlotId, f64, Alternative)> {
        let mut best: Option<(SlotId, ObsPoint, Alternative)> = None;
        for (_, t) in self.reachable(view) {
            if !Self::watching(view, t) {
                continue;
            }
            let slot = SlotId {
                track: t.id,
                index: 0,
            };
            let floor = best.as_ref().map_or(0.0, |b| b.2.score());
            if let Some((point, alt)) = self.bid(view, t, slot, floor, false) {
                scored.push(alt);
                best = Some((slot, point, alt));
            }
        }
        let (slot, point, alt) = best?;
        self.duty = Duty::Custody { slot, point };
        self.change(view.tick, Reason::Won { slot, from: None });
        Some((slot, alt.score(), alt))
    }

    /// Under an order, without a slot: take `slot`, which the station gave this drone, if it holds a confirmed track of
    /// that identity (it does once the station's report of it is fused, `decide`) and one of its own observation points
    /// sees it. The point and the claim's bid are its own, as in the auction (`bid`); the choice of slot is the
    /// station's. Returns the claim made and its `Alternative`.
    fn take_ordered(
        &mut self,
        view: &LocalView<'_>,
        slot: SlotId,
        winners: &BTreeMap<SlotId, Claim>,
        scored: &mut Vec<Alternative>,
    ) -> Option<(SlotId, f64, Alternative)> {
        let t = self
            .perception
            .track(slot.track)
            .filter(|t| t.is_confirmed())?
            .clone();
        let (point, alt) = self.bid(view, &t, slot, 0.0, false)?;
        scored.push(alt);
        let from = winners
            .get(&slot)
            .map(|w| w.holder)
            .filter(|&holder| holder != view.id);
        self.duty = Duty::Custody { slot, point };
        self.change(view.tick, Reason::Won { slot, from });
        Some((slot, alt.score(), alt))
    }

    /// Without a slot: bid on the slots of confirmed tracks within reach, nearest first, and claim
    /// the best one this drone can win (spec §6.5). Every bid scored is pushed onto `scored`.
    /// Returns the claim made and its `Alternative`, if any.
    fn bid_for_slot(
        &mut self,
        view: &LocalView<'_>,
        winners: &BTreeMap<SlotId, Claim>,
        scored: &mut Vec<Alternative>,
    ) -> Option<(SlotId, f64, Alternative)> {
        let c = view.custody;
        let me = view.id;
        let mut bids = Vec::new();
        let mut points: Vec<(SlotId, ObsPoint, Alternative)> = Vec::new();
        let mut best = 0.0f64;
        for (_, t) in self.reachable(view) {
            let Some((slot, threshold)) = self.cheapest_slot(view, t, winners) else {
                continue;
            };
            if let Some((point, alt)) = self.bid(view, t, slot, threshold.max(best), false) {
                best = best.max(alt.score());
                bids.push((slot, alt.score()));
                points.push((slot, point, alt));
                scored.push(alt);
            }
        }
        let (slot, bid) = choose(&bids, winners, me, c.hysteresis)?;
        let (_, point, alt) = *points
            .iter()
            .find(|(s, _, _)| *s == slot)
            .expect("every bid has a point");
        // A live winner comes first: outbidding it is a transfer from it, whatever older claim
        // on the slot has expired. Only a slot with no live winner can have been freed by a lease.
        let lease = TrackingParams::ticks(c.lease_s, view.dt);
        let reason = match winners.get(&slot) {
            Some(w) => Reason::Won {
                slot,
                from: Some(w.holder),
            },
            None if (self.claims).lapsed_on(slot, &self.reader(view), me, lease) => {
                Reason::LeaseExpired { slot }
            }
            None => Reason::Won { slot, from: None },
        };
        self.duty = Duty::Custody { slot, point };
        self.change(view.tick, reason);
        Some((slot, bid, alt))
    }

    fn best_search(
        &self,
        view: &LocalView<'_>,
        goal: Option<u32>,
    ) -> (Vec<Alternative>, Option<Alternative>) {
        let mates: Vec<Vec2> = self
            .teammates
            .iter()
            .filter(|(id, _)| **id != view.id)
            .map(|(_, p)| *p)
            .collect();
        let m = view.mission;
        let intent = self.sync.intent();
        if intent.areas.is_empty() {
            best_cells(view, &m.search_cells, &self.coverage, &mates, goal)
        } else {
            let cells = intent.search_cells(&m.grid, &m.search_cells);
            best_cells(view, &cells, &self.coverage, &mates, goal)
        }
    }

    /// Keep the search goal until someone has observed it since it was chosen, or a cell scores
    /// `reselect_ratio` times higher; choose one when there is none.
    fn reselect(
        &mut self,
        view: &LocalView<'_>,
        cells: &[Alternative],
        current: Option<(u32, Alternative)>,
        since: u64,
    ) {
        let Some(best) = cells.first() else {
            self.duty = SEARCHING;
            return;
        };
        let next = Duty::Search {
            cell: cell_of(best),
            since: view.tick,
        };
        match current {
            Some((cell, _)) if self.coverage.seen(cell) > since => {
                self.duty = next;
                self.change(view.tick, Reason::ReachedCell);
            }
            Some((_, cur)) if best.score() > cur.score() * view.search.reselect_ratio => {
                self.duty = next;
                self.change(view.tick, Reason::BetterCell);
            }
            Some(_) => {}
            None => self.duty = next,
        }
    }

    /// Whether this drone should report `t`: it holds or is handing over its slot, or nobody
    /// holds any of its slots and the track is at least one report period old.
    fn wants_report(
        &self,
        view: &LocalView<'_>,
        t: &Track,
        winners: &BTreeMap<SlotId, Claim>,
    ) -> bool {
        if self.slot().is_some_and(|s| s.track == t.id) {
            return true;
        }
        let claimed = winners.keys().any(|s| s.track == t.id);
        let settled =
            view.tick.saturating_sub(t.born) >= view.tracking.report_period_ticks(view.dt);
        !claimed && settled
    }

    /// The duty's command; a climbed drone flies it at the top of the band, its activity and duty unchanged (R14), and the
    /// relay holds where it is.
    fn motion(&mut self, view: &LocalView<'_>) -> MotionCommand {
        let here = view.nav.pos.horiz();
        let p = view.params;
        let mut cmd = match self.duty {
            Duty::Search { cell, .. } => {
                let grid = &view.mission.grid;
                self.record.activity = Activity::Search;
                // Under an order whose slot it cannot watch yet, it flies to where the station holds the track, at full
                // speed as a custodian flies to its point.
                match self.transit(view.tick) {
                    Some(pos) => {
                        self.record.target = Some(pos);
                        MotionCommand {
                            goal: pos,
                            agl: p.search_agl,
                            speed: p.max_speed,
                        }
                    }
                    None => {
                        self.record.target = cell.map(|c| grid.center(c));
                        MotionCommand {
                            goal: cell.map_or(here, |c| grid.center(c)),
                            agl: p.search_agl,
                            speed: p.cruise_speed,
                        }
                    }
                }
            }
            Duty::Custody { point, .. } | Duty::Handover { point, .. } => {
                self.record.activity = if matches!(self.duty, Duty::Custody { .. }) {
                    Activity::Custody
                } else {
                    Activity::Handover
                };
                self.record.target = Some(point.at);
                MotionCommand {
                    goal: point.at,
                    agl: point.agl,
                    speed: p.max_speed,
                }
            }
        };
        if self.stranded.climb().is_some() {
            cmd.agl = p.max_agl;
        }
        // The relay holds (§7.4): a hover, its own position commanded each tick, so it brakes at `max_accel` and stays,
        // still climbing if it is on the way up. Whatever slot it has yet to hand over, it flies to no point.
        if self.stranded.relay(view.tick) {
            cmd.goal = here;
            self.record.target = None;
        }
        cmd
    }
}

/// A drone's heartbeat `value` (M2 spec §4.1, §7.4): the score of the option its decision record carries out, 0 with
/// none. A custodian's score carries its continuity bonus.
pub fn value_of(record: &DecisionRecord) -> f64 {
    record
        .chosen
        .and_then(|i| record.alternatives.get(usize::from(i)))
        .map_or(0.0, Alternative::score)
}

impl DroneAutonomy for CustodyBrain {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents) {
        self.guard_latch |= view.guarded;
        // The first decision starts the record, whatever tick the drone's rounds fall on.
        if self.record.reason == Reason::None {
            self.change(view.tick, Reason::Started);
        }
        // The central arm: a newly heard assignment that gives this drone a slot comes with the station's report of the
        // slot's track, which the tracker fuses with the tick's other reports. The slot is on the track it fused into or
        // started, under this drone's name for it.
        let told = Order::hear(&mut self.order, view.inbox, view.id);
        self.perception.step_drone_told(view, told);
        if told.is_some()
            && let Some(order) = &mut self.order
            && let Some(&(_, id)) = (self.perception.fused().iter()).find(|f| f.0 == GROUND_STATION)
        {
            order.name_mine(id);
        }
        self.follow_renames();
        self.contact.hear(view.inbox);
        self.stranded.hear(view.inbox, view.id);
        self.sync.hear(view.inbox);
        if let Some(observation) = view.radio_observation {
            self.radio.get_or_insert_with(RadioState::default).update(
                view.tick,
                view.dt,
                view.radio.noise_floor_dbm,
                observation,
                view.inbox,
            );
        }
        self.ingest(view);
        self.rename_claims(view.id);
        self.check_duty(view);

        if view.on_phase(TrackingParams::ticks(view.search.gossip_period_s, view.dt)) {
            let mut cells = Vec::new();
            self.coverage.observe(view, self.updates, &mut cells);
            self.updates += 1;
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::Coverage {
                    tick: view.tick,
                    cells,
                },
            });
            let index = slice_index(view.tick, view.id, TrackingParams::ticks(1.0, view.dt));
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::CoverageSlice {
                    index: index as u8,
                    seen: self.coverage.slice(index),
                },
            });
        }
        let rounded = view
            .on_phase(TrackingParams::ticks(view.custody.round_period_s, view.dt))
            .then(|| self.round(view, out));
        self.stranded.step(
            view.tick,
            view.id,
            self.slot().is_some(),
            value_of(&self.record),
            self.contact.heard(),
            view.custody.helpers,
        );
        out.motion = Some(self.motion(view));

        if view.on_phase(HEARTBEAT_PERIOD_TICKS) {
            if let Some(i) = self.sync.resend(view.tick) {
                out.outbox.push(Outgoing {
                    to: Dest::Broadcast,
                    payload: Payload::Intent(i),
                });
            }
            out.outbox.push(heartbeat(
                view,
                Own {
                    activity: self.record.activity,
                    held: self.held(),
                    intent_version: self.sync.intent().version,
                    climbed: self.stranded.climb().is_some(),
                    value: value_of(&self.record),
                    guarded: self.guard_latch,
                },
                self.contact,
                self.radio_report(),
            ));
            self.guard_latch = false;
        }
        // Reporting authority reads the winners by this drone's own slots, as its round does. Only on its report
        // phase, the one tick `Perception::reports` reports on: off it nothing is read. A round on this tick has
        // read them already, from the same table and tracks.
        if (view.tick + u64::from(view.id))
            .is_multiple_of(view.tracking.report_period_ticks(view.dt))
        {
            let lease = TrackingParams::ticks(view.custody.lease_s, view.dt);
            let winners = rounded.unwrap_or_else(|| {
                let read = self.claims.read(&self.reader(view), view.id, lease);
                self.claims.winners(&read, view.id, view.tick, lease)
            });
            let wanted: Vec<TrackId> = self
                .perception
                .tracks()
                .iter()
                .filter(|t| self.wants_report(view, t, &winners))
                .map(|t| t.id)
                .collect();
            self.perception
                .reports(view, |t| wanted.contains(&t.id), &mut out.outbox);
        }

        self.record.slot = self.slot();
        self.record.nis = self
            .slot()
            .and_then(|s| self.perception.track(s.track))
            .filter(|t| t.own_tick.is_some())
            .map(|t| t.nis);
        out.record = self.record.clone();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_value_is_the_score_of_the_option_carried_out() {
        let mut r = DecisionRecord::default();
        assert_eq!(value_of(&r), 0.0);
        r.alternatives = vec![
            Alternative::Search {
                cell: 1,
                priority: 1.0,
                staleness_s: None,
                travel_cost: 2.0,
                penalty: 1.0,
                score: 0.5,
            },
            Alternative::Search {
                cell: 2,
                priority: 1.0,
                staleness_s: None,
                travel_cost: 4.0,
                penalty: 1.0,
                score: 0.25,
            },
        ];
        r.chosen = Some(1);
        assert_eq!(value_of(&r), 0.25);
    }
}
