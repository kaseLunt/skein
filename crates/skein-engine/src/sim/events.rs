//! Presentation-only timeline event derivation for `Sim`.
//!
//! All buffers in `EventTracker` sit outside `SimState` and are never hashed into the simulation
//! digest; `Sim::rebuild_event_tracker` reconstructs them deterministically on snapshot restore.

use super::{Event, EventKind, LastMeasured, Neighbor, Sim, TRACK_STALE_S};
use crate::DT;
use crate::TICK_HZ;
use crate::evaluator::displaced_another_name;
use crate::frame::LINK_MATCH_M;
use skein_autonomy::custody::track_priority;
use skein_autonomy::ledger::{PictureLedger, TRAIL_PERIOD_TICKS};
use skein_autonomy::station::Contact;
use skein_model::geom::Vec2;
use skein_model::msg::{NodeId, SlotId, TrackId};
use skein_model::params::TrackingParams;
use skein_model::view::Reason;
use std::collections::BTreeMap;

/// Presentation-only previous-tick caches used to emit edge-triggered timeline events.
/// Lives outside `SimState` (never hashed) and is rebuilt by `Sim::rebuild_event_tracker`.
pub(super) struct EventTracker {
    pub(super) picture_before: Vec<(TrackId, Vec2)>,
    pub(super) conditions: BTreeMap<u32, TrackCondition>,
    pub(super) contact_before: Vec<(bool, Option<u64>)>,
    pub(super) contact_now: Vec<(bool, Option<u64>)>,
    pub(super) custody_before: Vec<Option<Custodian>>,
    pub(super) custody_now: Vec<Option<Custodian>>,
    pub(super) degraded_before: Vec<bool>,
    pub(super) degraded_now: Vec<bool>,
    pub(super) region_raised_before: bool,
    pub(super) receipts_before: Vec<u32>,
    pub(super) receipts_now: Vec<u32>,
}

impl EventTracker {
    pub(super) fn new(drones: usize) -> Self {
        Self {
            picture_before: Vec::new(),
            conditions: BTreeMap::new(),
            contact_before: vec![(false, None); drones],
            contact_now: vec![(false, None); drones],
            custody_before: vec![None; drones],
            custody_now: vec![None; drones],
            degraded_before: vec![false; drones],
            degraded_now: vec![false; drones],
            region_raised_before: false,
            receipts_before: Vec::new(),
            receipts_now: Vec::new(),
        }
    }
}

/// A track's custody against its slots, as the operator view counts it (`custody_class`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum CustodyClass {
    Met,
    Short,
    Unheld,
}

/// The custody class of a track that `custodians` drones hold in custody, that some custody link reaches (`linked`, a
/// drone handing over included) and that has `slots` slots (the web's `custodyClassOf`, the same rule): unheld when no
/// link reaches it, short with at least one custodian and fewer than its slots, else met. A drone handing over holds the
/// track (make-before-break) but is no custodian, as M1.5b's track card counts it (`trackCard.ts`, `handingOnly`: a track
/// only handovers reach reads as handed over, not short), so such a track is met whatever its slots.
pub(super) fn custody_class(custodians: u32, linked: bool, slots: u32) -> CustodyClass {
    if !linked {
        CustodyClass::Unheld
    } else if custodians > 0 && custodians < slots {
        CustodyClass::Short
    } else {
        CustodyClass::Met
    }
}

/// Each operator track the custody links reach (`links`: each link's track, and whether its drone is handing it over, as
/// `custody_holders` gives them): its custodians, and that a link reaches it. A drone handing over links the track but is
/// no custodian (`custody_class`); a track no link reaches is not in the map. The one place the count is written.
pub(super) fn custody_counts(
    links: impl IntoIterator<Item = (TrackId, bool)>,
) -> BTreeMap<TrackId, (u32, bool)> {
    let mut counts: BTreeMap<TrackId, (u32, bool)> = BTreeMap::new();
    for (id, handover) in links {
        let l = counts.entry(id).or_insert((0, false));
        l.0 += u32::from(!handover);
        l.1 = true;
    }
    counts
}

/// A numbered track's conditions at the end of a tick: what the next tick's transition events compare with.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct TrackCondition {
    pub(super) track: TrackId,
    pub(super) class: CustodyClass,
    pub(super) custodians: u32,
    pub(super) slots: u32,
    pub(super) stale: bool,
}

/// An operator track as the duplicate rule compares it: its station number, its current estimate and its trail, newest
/// first.
type Candidate<'a> = (u32, Vec2, &'a [[f32; 2]]);

/// The duplicate rule: the nearest of `others` (number, current estimate, trail newest first
/// at `trail_tick`) within `LINK_MATCH_M` of a dropped track at its last measurement `last`, both at the same moment. The
/// other track stands where its trail sampled it at the last whole second at or before `last.tick` (at most 1 s earlier,
/// under 20 m at 20 m/s); one with no sample that old is compared at the drop instead, the dropped track's coasted estimate
/// `coasted` against its current estimate. Ties go to the smaller number. Presentation only.
pub(crate) fn duplicate_of(
    last: LastMeasured,
    coasted: Vec2,
    others: &[Candidate<'_>],
    trail_tick: u64,
) -> Option<Neighbor> {
    let whole = last.tick - last.tick % TRAIL_PERIOD_TICKS;
    let at = Vec2::new(last.e, last.n);
    let mut best: Option<Neighbor> = None;
    for &(number, now, trail) in others {
        let sample = (whole <= trail_tick)
            .then(|| ((trail_tick - whole) / TRAIL_PERIOD_TICKS) as usize)
            .and_then(|k| trail.get(k));
        let distance_m = match sample {
            Some(&[e, n]) => (Vec2::new(f64::from(e), f64::from(n)) - at).norm(),
            None => (now - coasted).norm(),
        };
        if distance_m <= LINK_MATCH_M
            && best.is_none_or(|b| {
                distance_m
                    .total_cmp(&b.distance_m)
                    .then(number.cmp(&b.number))
                    .is_lt()
            })
        {
            best = Some(Neighbor { number, distance_m });
        }
    }
    best
}

impl Sim {
    /// Rebuild all previous-tick event caches from the current `SimState` after a snapshot restore.
    pub(super) fn rebuild_event_tracker(&mut self) {
        self.event_tracker.conditions = self.track_conditions();
        let mut contact = Vec::new();
        self.contact_into(&mut contact);
        self.event_tracker.contact_before = contact;
        let mut custody = Vec::new();
        self.custody_into(&mut custody);
        self.event_tracker.custody_before = custody;
        let mut degraded = Vec::new();
        self.degraded_into(&self.event_tracker.custody_before, &mut degraded);
        self.event_tracker.degraded_before = degraded;
        let mut receipts = Vec::new();
        self.receipts_into(&mut receipts);
        self.event_tracker.receipts_before = receipts;
        self.event_tracker.region_raised_before = self
            .state
            .station
            .measured_region()
            .first_raised(self.tick(), DT, self.bundle.scenario.radio.noise_floor_dbm)
            .is_some();
    }

    /// Each intent version's receipt count now, versions 1 to the station's, into `out` (reused): `Sim::receipt`'s
    /// `received`, the one count the receipt events and the order's card read. Nothing while no order has been given.
    fn receipts_into(&self, out: &mut Vec<u32>) {
        out.clear();
        out.extend((1..=self.state.station.intent().version).map(|v| self.receipt(v).received));
    }

    /// Each drone's contact and newest heartbeat's sent tick, by the station's rule, ids 1..=N, into
    /// `out` (reused: no allocation per tick).
    fn contact_into(&self, out: &mut Vec<(bool, Option<u64>)>) {
        out.clear();
        let fleet = self.station_fleet();
        out.extend(
            self.station_contact()
                .map(|c| (c.heard, fleet.get(&c.id).map(|e| e.reported_tick))),
        );
    }

    /// The timeline's events for tick `t` (spec §7.5), from the operator picture's changes during
    /// the station step, the custody takes the station's custody picture shows, and each
    /// numbered track's custody and age against its conditions at the end of the last tick.
    /// Presentation only, like frames. The drones' own custody wins feed the evaluator's churn
    /// count instead, which nothing reads back, after the picture's renames, which come first in
    /// the order the picture made them.
    pub(super) fn display_events(&mut self, t: u64) {
        // The station's contact with each drone, and its custody picture, at the end of this tick, into the reused
        // buffers.
        let mut contact = std::mem::take(&mut self.event_tracker.contact_now);
        self.contact_into(&mut contact);
        let mut custody = std::mem::take(&mut self.event_tracker.custody_now);
        self.custody_into(&mut custody);
        let mut degraded = std::mem::take(&mut self.event_tracker.degraded_now);
        self.degraded_into(&custody, &mut degraded);
        let mut receipts = std::mem::take(&mut self.event_tracker.receipts_now);
        self.receipts_into(&mut receipts);
        let raised = self
            .state
            .station
            .measured_region()
            .first_raised(t, DT, self.bundle.scenario.radio.noise_floor_dbm)
            .copied();
        let now = self.track_conditions();
        let station = &self.state.station;
        let (picture, renames, ledger) = (
            station.picture(),
            station.picture_renames(),
            station.ledger(),
        );
        let mut out = Vec::new();
        let mut push = |kind| out.push(Event { tick: t, kind });
        for kind in rename_events(renames, ledger) {
            push(kind);
        }
        let has = |id: &TrackId| picture.binary_search_by(|t| t.id.cmp(id)).is_ok();
        // Every operator track after the step, as the duplicate rule compares it (number, estimate, trail): built only on a
        // tick that drops a track, so the other ticks allocate nothing for it.
        let mut others: Option<Vec<Candidate<'_>>> = None;
        for &(id, coasted) in &self.event_tracker.picture_before {
            if !has(&id) && !renames.iter().any(|(old, _)| *old == id) {
                // Every track of the picture before the step has a number and a last measurement.
                let dropped = ledger.dropped().iter().find(|d| d.id == id);
                debug_assert!(
                    dropped.is_some(),
                    "tick {t}: the ledger did not record {id:?}'s drop"
                );
                let number = dropped.map_or(0, |d| d.number);
                let last_measured = dropped.map_or(
                    LastMeasured {
                        e: coasted.e,
                        n: coasted.n,
                        tick: t,
                    },
                    |d| d.last,
                );
                let others = others.get_or_insert_with(|| {
                    (picture.iter())
                        .filter_map(|tr| {
                            let n = ledger.number(tr.id)?;
                            Some((n, tr.est.pos(), ledger.trail(n)))
                        })
                        .collect()
                });
                let neighbor = duplicate_of(last_measured, coasted, others, ledger.trail_tick());
                push(EventKind::TrackDropped {
                    track: id,
                    number,
                    last_measured,
                    neighbor,
                });
            }
        }
        for tr in picture {
            let was = (self.event_tracker.picture_before)
                .binary_search_by(|(id, _)| id.cmp(&tr.id))
                .is_ok();
            if !was && !renames.iter().any(|(_, new)| *new == tr.id) {
                push(EventKind::TrackConfirmed {
                    track: tr.id,
                    number: ledger.number(tr.id).unwrap_or(0),
                });
            }
        }
        // Contact transitions, against the tick before; `load_snapshot` recomputes the before
        // state, so a resumed run logs what a straight one does.
        for (i, (&(was, before), &(is, reported))) in self
            .event_tracker
            .contact_before
            .iter()
            .zip(&contact)
            .enumerate()
        {
            let drone = i as NodeId + 1;
            match (was, is, before) {
                (true, false, _) => push(EventKind::ContactLost {
                    drone,
                    last: reported.unwrap_or(0),
                }),
                (false, true, Some(last)) => push(EventKind::ContactRegained { drone, last }),
                _ => {}
            }
        }
        // A clearance guard, as the station learned it: a heartbeat received on this tick
        // (the fleet entry's sent tick moved since the tick before) that carries the guard flag. The station's fleet
        // entries alone: `kinematics::step`'s answer in step 2 is truth, counted in the metric and never logged.
        for (i, (&(_, before), &(_, reported))) in self
            .event_tracker
            .contact_before
            .iter()
            .zip(&contact)
            .enumerate()
        {
            let drone = i as NodeId + 1;
            if reported != before && station.fleet().get(&drone).is_some_and(|e| e.guarded) {
                push(EventKind::ClearanceGuard { drone });
            }
        }
        // An order's receipt: each intent version's count by `Sim::receipt`, on the tick
        // the station makes the version (no count before) and on each tick the count moves. Heartbeats alone.
        let fleet = self.bundle.scenario.fleet.count();
        for (i, &received) in receipts.iter().enumerate() {
            if self.event_tracker.receipts_before.get(i) != Some(&received) {
                push(EventKind::IntentReceipt {
                    version: i as u32 + 1,
                    received,
                    fleet,
                });
            }
        }
        for (i, (&was, &is)) in self
            .event_tracker
            .degraded_before
            .iter()
            .zip(&degraded)
            .enumerate()
        {
            if was != is {
                push(EventKind::DegradedCustodian {
                    drone: i as NodeId + 1,
                    active: is,
                });
            }
        }
        if !self.event_tracker.region_raised_before
            && let Some(report) = raised
        {
            push(EventKind::InterferenceMeasured {
                drone: report.reporter,
                e: report.pos.e,
                n: report.pos.n,
            });
        }
        // The drones' own custody wins (world truth): the evaluator's input, which the operator's log replaces with the
        // station's takes below. A take is from a claim under another name when the round that made it, on this tick,
        // read the displaced holder's claim onto the slot taken under another name than the taker's own: the takers of
        // such are noted for the churn count, from what each round exposed and nothing else.
        let wins = out.len();
        let mut from_another_name: Vec<NodeId> = Vec::new();
        for (d, round) in self.state.drones.iter().zip(&self.scratch.intents) {
            if d.record.last_change_tick != t {
                continue;
            }
            let (slot, from) = match d.record.reason {
                Reason::Won { slot, from } => (slot, from),
                Reason::LeaseExpired { slot } => (slot, None),
                _ => continue,
            };
            if from.is_some_and(|from| displaced_another_name(&round.resolutions, from, slot)) {
                from_another_name.push(d.id);
            }
            let matched = d
                .brain
                .perception()
                .track(slot.track)
                .and_then(|own| self.operator_track_for(own.id, own.est.pos()));
            let number = matched.and_then(|id| ledger.number(id));
            out.push(Event {
                tick: t,
                kind: EventKind::Custody {
                    drone: d.id,
                    track: matched.unwrap_or(slot.track),
                    from,
                    number,
                },
            });
        }
        let wins = wins..out.len();
        let mut push = |kind| out.push(Event { tick: t, kind });
        // The transitions: each numbered track against its conditions at the end of the last tick. A
        // track new to the picture compares with "met and fresh", so one that enters unheld reports it. A number a merge
        // retired or a drop ended leaves `now` and emits nothing: the web closes its entries at the `TrackRenamed.retired`
        // or the `TrackDropped`.
        for (&number, c) in &now {
            let before = self.event_tracker.conditions.get(&number);
            let was = before.map_or(CustodyClass::Met, |b| b.class);
            if c.class != CustodyClass::Met && c.class != was {
                let held = if c.class == CustodyClass::Unheld {
                    0
                } else {
                    c.custodians
                };
                push(EventKind::CustodyShort {
                    track: c.track,
                    number,
                    held,
                    slots: c.slots,
                });
            } else if c.class == CustodyClass::Met && was != CustodyClass::Met {
                push(EventKind::CustodyMet {
                    track: c.track,
                    number,
                });
            }
            let was_stale = before.is_some_and(|b| b.stale);
            if c.stale && !was_stale {
                push(EventKind::TrackStale {
                    track: c.track,
                    number,
                });
            } else if !c.stale && was_stale {
                push(EventKind::TrackFresh {
                    track: c.track,
                    number,
                });
            }
        }
        for e in &out {
            match e.kind {
                EventKind::TrackRenamed { old, new, .. } => self.state.evaluator.rename(old, new),
                EventKind::Custody {
                    drone,
                    track,
                    from: Some(from),
                    ..
                } => {
                    // A drone changes its duty once a tick, so a taker noted above took this slot.
                    let another_name = from_another_name.contains(&drone);
                    self.state
                        .evaluator
                        .transfer(t, track, from, drone, another_name);
                }
                _ => {}
            }
        }
        // Test only: the evaluator loop's input, the drones' own wins among it, taken before the swap below.
        #[cfg(test)]
        self.unfiltered.extend(out.iter().cloned());
        // The operator's log names a custody event only from the station's own data: in the drones' wins' place, the
        // takes its custody picture shows (`custody_takes`), every numbered track of the picture now in `now`. After the
        // evaluator loop, so the churn count, world truth in the state, still counts every transfer and no digest moves.
        let heard_before = |i: usize| {
            self.event_tracker
                .contact_before
                .get(i)
                .is_some_and(|c| c.0)
        };
        let takes = custody_takes(
            &self.event_tracker.custody_before,
            &custody,
            |n| now.contains_key(&n),
            heard_before,
        );
        out.splice(wins, takes.map(|kind| Event { tick: t, kind }));
        self.events.extend(out);
        self.event_tracker.conditions = now;
        self.event_tracker.contact_now =
            std::mem::replace(&mut self.event_tracker.contact_before, contact);
        self.event_tracker.custody_now =
            std::mem::replace(&mut self.event_tracker.custody_before, custody);
        self.event_tracker.degraded_now =
            std::mem::replace(&mut self.event_tracker.degraded_before, degraded);
        self.event_tracker.receipts_now =
            std::mem::replace(&mut self.event_tracker.receipts_before, receipts);
        self.event_tracker.region_raised_before = raised.is_some();
    }

    /// Heard, degraded sole custodians, from received heartbeats and station-matched custody.
    /// `custody_into` excludes silent drones and handovers; no decision record or source is read.
    /// Deaf-only alarms wait one heartbeat after contact returns, or for a heartbeat sent after
    /// the return. The first report may predate the drone hearing the station again. Jam reports
    /// remain immediate.
    fn degraded_into(&self, custody: &[Option<Custodian>], out: &mut Vec<bool>) {
        out.clear();
        for (i, held) in custody.iter().enumerate() {
            let id = i as NodeId + 1;
            let degraded = self.station_fleet().get(&id).is_some_and(|entry| {
                entry.contact(self.tick(), self.contact_ticks()) == Contact::Heard
                    && ((entry.deaf(self.tick(), 10 * u64::from(TICK_HZ))
                        && self.state.station.contact_confirmed(
                            id,
                            self.tick(),
                            self.contact_ticks(),
                        ))
                        || self.state.station.fleet_radio(id).is_some_and(|r| r.jammed))
            });
            out.push(
                degraded
                    && held.is_some_and(|held| {
                        custody
                            .iter()
                            .flatten()
                            .filter(|other| other.number == held.number)
                            .count()
                            == 1
                    }),
            );
        }
    }

    /// Each drone's custody by the station's custody picture now, ids 1..=N, into `out` (reused: no allocation per tick):
    /// the number and identity of the operator track `custody_holders` links it to in custody, and the slot its last
    /// heartbeat reported; none for a drone handing over (a holder but no custodian, as `custody_counts` counts it) or one
    /// the station links to nothing. Station data only: the fleet entries, the operator picture and the ledger.
    fn custody_into(&self, out: &mut Vec<Option<Custodian>>) {
        out.clear();
        out.resize(self.state.drones.len(), None);
        let (fleet, ledger) = (self.station_fleet(), self.state.station.ledger());
        for (drone, track, handover) in self.custody_holders() {
            let slot = fleet.get(&drone).and_then(|e| e.held).map(|h| h.slot);
            let at = (drone.checked_sub(1)).and_then(|i| out.get_mut(i as usize));
            if let (false, Some(number), Some(slot), Some(at)) =
                (handover, ledger.number(track), slot, at)
            {
                *at = Some(Custodian {
                    number,
                    track,
                    slot,
                });
            }
        }
    }

    /// Each numbered operator track's conditions now: its custody against its slots by the custody-link rule
    /// (`custody_holders`), its slots by the station's own priority rule (as the TRACK layer's), and whether its age has
    /// reached `TRACK_STALE_S`, counted in whole ticks.
    fn track_conditions(&self) -> BTreeMap<u32, TrackCondition> {
        // Per operator track: its custodians, and whether any link (a handover included) reaches it.
        let links = custody_counts(
            self.custody_holders()
                .map(|(_, id, handover)| (id, handover)),
        );
        let (intent, ledger) = (self.state.station.intent(), self.state.station.ledger());
        let custody = &self.bundle().scenario.custody;
        let stale_ticks = TrackingParams::ticks(TRACK_STALE_S, DT);
        let now = self.tick();
        let mut out = BTreeMap::new();
        for t in self.operator_picture() {
            let Some(number) = ledger.number(t.id) else {
                continue;
            };
            let (_, slots) =
                track_priority(intent, &self.mission().areas, custody, t.id, t.est.pos());
            let slots = u32::from(slots);
            let (custodians, linked) = links.get(&t.id).copied().unwrap_or((0, false));
            let class = custody_class(custodians, linked, slots);
            let stale = now.saturating_sub(t.meas_tick) >= stale_ticks;
            out.insert(
                number,
                TrackCondition {
                    track: t.id,
                    class,
                    custodians,
                    slots,
                    stale,
                },
            );
        }
        out
    }
}

/// The timeline's `TrackRenamed` events for one station step, from its identity changes in order
/// (`picture_renames`) and the ledger after the step. Each names the number its survivor holds at
/// the end of the step, followed through the step's later renames (a chain `A → B`, `B → C` names
/// C's number on both events), and the number a merge retired. Presentation only.
pub(super) fn rename_events(
    renames: &[(TrackId, TrackId)],
    ledger: &PictureLedger,
) -> impl Iterator<Item = EventKind> {
    renames.iter().enumerate().map(|(i, &(old, new))| {
        let last = renames[i + 1..]
            .iter()
            .fold(new, |id, &(o, n)| if o == id { n } else { id });
        EventKind::TrackRenamed {
            old,
            new,
            number: ledger.number(last).unwrap_or(0),
            retired: ledger.retired().get(i).copied().flatten(),
        }
    })
}

/// A drone's custody as the station's custody picture shows it (`Sim::custody_into`): the station number and identity of
/// the operator track it holds, and the slot its last heartbeat reported holding (`Held::slot`, the auction's identity).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Custodian {
    pub(super) number: u32,
    pub(super) track: TrackId,
    pub(super) slot: SlotId,
}

/// The operator log's custody takes on one tick, from each drone's custody in the station's custody picture at the
/// end of the tick before (`before`) and now (`now`), ids 1..=N, which numbers the picture holds now (`live`) and which
/// drones the station heard at the end of the tick before (`heard_before`, by index). A drone shown holding a number it was
/// not shown holding before takes that track, in drone order; a number, unlike an identity, survives the picture's renames.
/// Not a take: a link move, the drone shown on another number the tick before that the picture still holds, on the slot it
/// reports now, whether or not a new heartbeat brought the move. The drone reports the slot it reported before; the
/// station's match of it moved, and a take would write "took custody" on both
/// tracks and name the drone the neighbour's last custodian. Nor is a loss and a win again between two heartbeats: the new
/// report names the slot the last one did, so the station sees no change, or, where it moves the match onto another number
/// still in the picture, a link move (Valley Watch seed 1, D23 at 11,107). A take onto a number's successor (the old number
/// merged or dropped) and a drone heard again stay takes: the station's picture continues there. Keyed by number, a drone
/// moving between two slots of one track takes nothing; the drone that takes the slot it left names it,
/// as it names any drone that let go of the taker's very slot.
///
/// Its previous holder is the lowest drone shown on the tick before holding that number on the very slot the taker now
/// reports, whether it still holds it (make-before-break keeps a displaced custodian reporting its slot until its own round
/// notices the challenger and it hands over, so two drones reporting one slot is what the station sees of a handover) or
/// has let go of it. A drone that held or let go of another slot of the track is no previous holder: two slots that change
/// on one tick are no handover. A drone the station did not hear on the tick before names none: its
/// first report after a silence says it holds the slot, not that it took it from anyone. Nor does a
/// renumber, the slot the taker reported the tick before carried onto its old number's successor: continuity, not a
/// handover. Else none.
/// Station data only: nothing here reads a drone's record, so where two drones reported one slot the lowest is named.
pub(super) fn custody_takes<'a>(
    before: &'a [Option<Custodian>],
    now: &'a [Option<Custodian>],
    live: impl Fn(u32) -> bool + 'a,
    heard_before: impl Fn(usize) -> bool + 'a,
) -> impl Iterator<Item = EventKind> + 'a {
    now.iter().enumerate().filter_map(move |(i, held)| {
        let c = (*held)?;
        let was = before.get(i).copied().flatten();
        if was.is_some_and(|w| w.number == c.number || (w.slot == c.slot && live(w.number))) {
            return None;
        }
        // A renumber: the slot it reported the tick before, on a number now gone (on a live one it was a link move, above).
        let renumber = was.is_some_and(|w| w.slot == c.slot);
        let on_the_slot =
            |b: &Option<Custodian>| b.is_some_and(|b| b.number == c.number && b.slot == c.slot);
        let from = (heard_before(i) && !renumber)
            .then(|| before.iter().position(on_the_slot))
            .flatten()
            .map(|j| j as NodeId + 1);
        Some(EventKind::Custody {
            drone: i as NodeId + 1,
            track: c.track,
            from,
            number: Some(c.number),
        })
    })
}
