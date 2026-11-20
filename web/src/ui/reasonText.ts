import { FLEET, FLEET_STRIDE } from '../transport/frame';
import type { Activity, Alternative, Claim, DecisionRecord, DroneInfo, MissionArea, Reason, SlotId, TrackId, Vec2 } from '../transport/types';
import { ownName } from './trackNames';

/*
 * The words of the "Why?" panel (spec §6.7, §7.4): each decision-record reason as a sentence, each
 * option as a row with its factors, and how the options stand against what the drone does now.
 * Pure, so every wording is unit-tested against the record's variants. Each names a track as `name` does: the drone's
 * own identity by default (`D12·#3`), or as its card names them (`droneCardNames`: the station number, `T039`, outside
 * View as).
 */

/** How a sentence names a track. */
export type TrackNamer = (id: TrackId) => string;

/** A slot's name: the track's, and `slot 1` for a high-priority track's second slot. */
export function slotName(slot: SlotId, name: TrackNamer = ownName): string {
  return slot.index === 0 ? name(slot.track) : `${name(slot.track)} slot ${slot.index}`;
}

const sameSlot = (a: SlotId, b: SlotId) => a.index === b.index && a.track.origin === b.track.origin && a.track.seq === b.track.seq;

/**
 * The last reason for change as the panel says it, for a drone doing `activity` now. The engine
 * records the same `Outbid` whether the drone hands its slot over or lets it go straight away, and
 * keeps it as the reason while it searches, so only a drone handing over is said to be watching.
 */
export function reasonText(r: Reason, activity: Activity, name: TrackNamer = ownName): string {
  if (typeof r === 'string') {
    switch (r) {
      case 'None':
        return 'No decision yet';
      case 'Started':
        return 'Started the mission';
      case 'ReachedWaypoint':
        return 'Reached its waypoint';
      case 'NewPatrolArea':
        return 'Took a new patrol area from the operator';
      case 'ReachedCell':
        return 'Its search cell was observed; chose the next';
      case 'BetterCell':
        return 'Another cell outscored its goal by the switching margin; re-routed';
      case 'TrackLost':
        return 'Lost its track; back to search';
    }
  }
  if ('Won' in r) {
    const { slot, from } = r.Won;
    // No one else: a drone handing a slot over can take it back (make-before-break).
    return from === null ? `Took custody of ${slotName(slot, name)}, which nobody else held` : `Took custody of ${slotName(slot, name)} from D${from}`;
  }
  if ('Outbid' in r) {
    const { by, los_loss_s } = r.Outbid;
    const why = los_loss_s === null ? `Outbid by D${by} on score` : `Outbid by D${by}: line of sight predicted lost in ${Math.floor(los_loss_s)} s`;
    return activity === 'Handover' ? `${why}; watching until D${by} reports` : `${why}; let it go, back to search`;
  }
  if ('HandedOver' in r) return `Handed over to D${r.HandedOver.to}; back to search`;
  if ('HandoverTimedOut' in r) {
    // Task 2 pinned it: a timed-out handover releases the slot rather than retaking it.
    return `D${r.HandoverTimedOut.to} never reported; the handover timed out, so it released the slot and returned to search`;
  }
  if ('LeaseExpired' in r) return `Took ${slotName(r.LeaseExpired.slot, name)}, whose claim had lapsed`;
  return `${slotName(r.SlotRetired.slot, name)} retired: its track is no longer high priority; back to search`;
}

/** How long ago, in whole seconds up to two minutes, then whole minutes. */
export function agoText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return s < 120 ? `${s} s ago` : `${Math.floor(s / 60)} min ago`;
}

/**
 * Within this distance of its motion goal a drone is at it, m. The engine brakes to a stop within
 * half a metre of the goal (`kinematics::STOP_RADIUS_M`) and may settle a little past it: over
 * Valley Watch's run (seed 1), every custodian printed at 0 m/s lay within 0.85 m of its goal.
 */
export const AT_GOAL_M = 1;

/**
 * The drone's horizontal speed as the panel prints it, in whole m/s, and, for a custodian stopped at
 * its goal, why (cold visitor #9): a custodian watches its track from the observation point its
 * latest allocation round chose, and hovers there while the track moves on, until a later round
 * chooses another. That 0 m/s is the drone's true speed, the frame's and the query's alike, playing
 * or paused; a custodian that has just taken a slot flies to its point at full speed first.
 */
export function speedText(info: Pick<DroneInfo, 'pos' | 'vel' | 'command'> & { record: Pick<DecisionRecord, 'activity'> }): {
  text: string;
  title: string | null;
} {
  const speed = Math.round(Math.hypot(info.vel.e, info.vel.n));
  const text = `${speed} m/s`;
  const goal = info.command?.goal;
  const custodian = info.record.activity === 'Custody' || info.record.activity === 'Handover';
  if (speed !== 0 || !custodian || !goal || Math.hypot(info.pos.e - goal.e, info.pos.n - goal.n) > AT_GOAL_M) return { text, title: null };
  return {
    text: `${text} · hovering at its observation point`,
    title:
      'Watches its track from the observation point its latest allocation round chose along the track’s predicted path, ' +
      'and hovers there while the track moves on, until a later round (once a second) chooses another',
  };
}

/** Whether `p` lies inside `polygon` (even–odd rule, as `MissionArea::contains`). */
export function contains(polygon: Vec2[], p: Vec2): boolean {
  return containsAt(polygon, p.e, p.n);
}

/** Whether (e, n) lies inside `polygon` (even–odd rule, as `MissionArea::contains`). Allocates nothing. */
export function containsAt(polygon: Vec2[], e: number, n: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.n > n !== b.n > n && e < a.e + ((n - a.n) * (b.e - a.e)) / (b.n - a.n)) inside = !inside;
  }
  return inside;
}

/**
 * How many of the first `count` fleet entries (`FLEET_STRIDE` each) stand inside `polygon`: the Areas list's count
 * (`areaModel`) and the rank of the areas' labels (`addAreaLabels`; OD42 1), one rule. Allocates nothing.
 */
export function dronesInside(polygon: Vec2[], fleet: Float32Array, count: number): number {
  let inside = 0;
  for (let k = 0; k < count; k++) if (containsAt(polygon, fleet[k * FLEET_STRIDE + FLEET.e], fleet[k * FLEET_STRIDE + FLEET.n])) inside++;
  return inside;
}

/** The name of the highest-priority area containing `p`, or `null`. */
export function areaAt(areas: MissionArea[], p: Vec2): string | null {
  let best: MissionArea | null = null;
  for (const a of areas) if (contains(a.polygon, p) && (!best || a.priority > best.priority)) best = a;
  return best?.name ?? null;
}

/** An option's score. */
export function scoreOf(alt: Alternative): number {
  return 'Hold' in alt ? alt.Hold.score : alt.Search.score;
}

type SearchOption = Extract<Alternative, { Search: unknown }>['Search'];

/**
 * A search option's urgency, derived from the record so no engine parameter is restated: the
 * engine scores a cell `urgency × priority ÷ travel_cost × penalty`, with urgency 1 for a cell
 * never observed and rising with its staleness otherwise. Null when priority or penalty is 0 and
 * the score says nothing of it.
 */
export function searchUrgency(s: SearchOption): number | null {
  const d = s.priority * s.penalty;
  return d > 0 ? (s.score * s.travel_cost) / d : null;
}

/**
 * One option as a row: what it is, and its factors (D12: every row, not only the chosen one),
 * which multiply to its score. A slot shows `weight × visibility × travel × (1 + continuity)`; a
 * search cell names the mission area it lies in (`where`) and shows its weight, urgency (with the
 * staleness it comes from), travel cost and teammate factor. The weight is the engine's priority
 * weight, named so rather than "priority": the areas display ranks, where P1 is the highest weight
 * (`priorityLabel`, cold visitor #11), and "priority 2.0" beside "P1" would read backwards.
 */
export function alternativeText(alt: Alternative, where: (cell: number) => string, name: TrackNamer = ownName): { what: string; factors: string } {
  if ('Hold' in alt) {
    const h = alt.Hold;
    return {
      what: `hold ${slotName(h.slot, name)}`,
      factors: `weight ${h.priority.toFixed(1)} × visibility ${h.visibility.toFixed(2)} × travel ${h.travel.toFixed(2)} × (1 + ${h.continuity.toFixed(2)})`,
    };
  }
  const s = alt.Search;
  const stale = s.staleness_s === null ? 'never seen' : `${Math.floor(s.staleness_s)} s stale`;
  const urgency = searchUrgency(s);
  return {
    what: `search · ${where(s.cell)}`,
    factors: `weight ${s.priority.toFixed(1)} × urgency ${urgency === null ? '—' : urgency.toFixed(2)} (${stale}) ÷ travel ${s.travel_cost.toFixed(2)} × teammate ${s.penalty.toFixed(2)}`,
  };
}

/** The option a drone chose, against what it does now. */
export interface Choice {
  /** The row at `record.chosen` (Task 3: not necessarily the top one), or null for none. */
  index: number | null;
  /** False when the drone has changed slot since the round that chose it. */
  current: boolean;
  /** What the panel says under the options, or null when they speak for themselves. */
  note: string | null;
}

/**
 * The chosen option against the record's current slot. The options and `chosen` are written once
 * per allocation round (1 s) while `slot` is written every tick, so a handover, a lapsed claim taken
 * or a rename between rounds leaves the chosen row a round old: the panel says what changed rather
 * than contradict itself. A custodian whose rebid scored 0 chose nothing this round (Task 3): no row
 * is marked, and the panel says so.
 */
export function choiceOf(record: DecisionRecord, name: TrackNamer = ownName): Choice {
  const { chosen, alternatives, slot } = record;
  if (chosen === null || chosen >= alternatives.length) {
    return { index: null, current: true, note: alternatives.length === 0 ? 'No options weighed yet' : 'No option chosen this round' };
  }
  const alt = alternatives[chosen];
  const held = 'Hold' in alt ? alt.Hold.slot : null;
  const agrees = held === null ? slot === null : slot !== null && sameSlot(held, slot);
  if (agrees) return { index: chosen, current: true, note: null };
  return { index: chosen, current: false, note: `Changed since that round: it now holds ${slot ? slotName(slot, name) : 'no slot'}` };
}

/**
 * Another drone that claims `alt`'s slot, by the claims the drone knows: an option it can take only
 * by outbidding that drone beyond the switching margin. Null for a search cell, and for a slot it
 * claims itself or no drone it knows of claims.
 */
export function heldBy(alt: Alternative, claims: Claim[], me: number): number | null {
  return rivalClaim(alt, claims, me)?.holder ?? null;
}

/** The claim another drone holds on `alt`'s slot, as the drone knows it (`heldBy`): its holder and its bid. Null as `heldBy` is. */
export function rivalClaim(alt: Alternative, claims: Claim[], me: number): Claim | null {
  if (!('Hold' in alt)) return null;
  const s = alt.Hold.slot;
  const c = claims.find((k) => k.slot !== null && sameSlot(k.slot, s));
  return c && c.holder !== me ? c : null;
}

/**
 * The words beside an option another drone claims (`heldBy`): `claimed by D11`, a claim the drone knows of, matched by its
 * own slot identity, never the station's fact of who holds the track. Where the drone's picture disagrees with the
 * station's (D39 at T+06:23: its (27, 1) is the station's T012 vehicle, D11's (27, 1) the T008 one), "held by" read as the
 * station's custody (Task 12e item 2; Task 12f). With the claim's `bid`, the bid the rival holds the slot at, as the
 * drone knows it: `claimed by D11 at 1.14`, beside the drone's own score for the slot. That is what a higher score left
 * untaken needs said: the row's 0.82 did not beat the claim's bid by the auction's margin. Pure.
 */
export function claimedByText(drone: number, bid?: number | null): string {
  return bid === undefined || bid === null ? `claimed by D${drone}` : `claimed by D${drone} at ${bid.toFixed(2)}`;
}

/** The caption over the options other drones claim (`whyRows`' `held`): claims as the drone knows them (Task 12f), each at its bid. */
export const CLAIMED_CAPTION = 'Claimed by another drone, at the bid shown, as it knows: taken only by a bid a margin above it';

/** The compass points, clockwise from north. */
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/**
 * Where `to` lies from `from`, as an operator reads a place: its distance (to 10 m under a
 * kilometre, else to a tenth of a kilometre) and its compass point, clockwise from north (`600 m N`,
 * `1.3 km NE`).
 */
export function bearingText(from: Vec2, to: Vec2): string {
  const de = to.e - from.e;
  const dn = to.n - from.n;
  const d = Math.hypot(de, dn);
  const deg = (Math.atan2(de, dn) * 180) / Math.PI;
  const point = COMPASS[(Math.round(deg / 45) + 8) % 8];
  return `${d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`} ${point}`;
}

/** One option of the WHY list, as the panel shows it. */
export interface WhyRow {
  /** Its index in the record's `alternatives`. */
  index: number;
  what: string;
  factors: string;
  score: number;
  /** The option the drone chose (`choiceOf`). */
  chosen: boolean;
  /** Another drone claiming its slot, as the drone knows (`heldBy`), or null. */
  heldBy: number | null;
  /** The bid that drone holds the slot at, as the drone knows (`rivalClaim`), or null with no such drone. */
  heldBid: number | null;
}

/** How the panel names a search cell: its area, where it lies (ENU m), and where the drone is. */
export interface CellPlace {
  where(cell: number): string;
  center(cell: number): Vec2;
  from: Vec2;
}

/**
 * The WHY list (spec §7.4, cold visitor #3), in the order an operator reads it: the option the drone
 * chose first, then the rest best first; the options another drone claims (`heldBy`) apart, since the
 * drone takes one only by outbidding that claim, which it may not, whatever the score. The chosen
 * option stays on top even when another drone now claims its slot (a drone handing over). Search
 * rows that would read the same, the same area, name what tells them apart: where the cell lies from
 * the drone and how stale it is (`search · Junction watch · 680 m N, 157 s stale`).
 */
export function whyRows(
  record: DecisionRecord,
  me: number,
  choice: Choice,
  place: CellPlace,
  name: TrackNamer = ownName,
): { options: WhyRow[]; held: WhyRow[] } {
  const all: WhyRow[] = record.alternatives.map((alt, index) => {
    const text = alternativeText(alt, place.where, name);
    const rival = rivalClaim(alt, record.claims, me);
    return { index, ...text, score: scoreOf(alt), chosen: index === choice.index, heldBy: rival?.holder ?? null, heldBid: rival?.bid ?? null };
  });
  const alike = all.filter((row) => all.filter((r) => r.what === row.what).length > 1);
  for (const row of alike) {
    const alt = record.alternatives[row.index];
    if (!('Search' in alt)) continue;
    const s = alt.Search;
    const stale = s.staleness_s === null ? 'never seen' : `${Math.floor(s.staleness_s)} s stale`;
    row.what = `${row.what} · ${bearingText(place.from, place.center(s.cell))}, ${stale}`;
  }
  const rest = all.filter((r) => !r.chosen).sort((a, b) => b.score - a.score);
  return {
    options: [...all.filter((r) => r.chosen), ...rest.filter((r) => r.heldBy === null)],
    held: rest.filter((r) => r.heldBy !== null),
  };
}
