import type { Alternative, DecisionRecord, MissionArea, Reason, SlotId, Vec2 } from '../transport/types';

/*
 * The words of the "Why?" panel (spec §6.7, §7.4): each decision-record reason as a sentence, each
 * option as a row with its factors, and how the options stand against what the drone does now.
 * Pure, so every wording is unit-tested against the record's variants.
 */

/** A drone's own name for a track: `T12.3` is origin drone 12, sequence 3. */
export function trackName(slot: SlotId): string {
  return `T${slot.track.origin}.${slot.track.seq}`;
}

/** A slot's name: the track, and `slot 1` for a high-priority track's second slot. */
export function slotName(slot: SlotId): string {
  return slot.index === 0 ? trackName(slot) : `${trackName(slot)} slot ${slot.index}`;
}

const sameSlot = (a: SlotId, b: SlotId) => a.index === b.index && a.track.origin === b.track.origin && a.track.seq === b.track.seq;

/** The last reason for change as the panel says it. */
export function reasonText(r: Reason): string {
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
    return from === null ? `Took custody of ${slotName(slot)}, which nobody held` : `Took custody of ${slotName(slot)} from D${from}`;
  }
  if ('Outbid' in r) {
    const { by, los_loss_s } = r.Outbid;
    return los_loss_s === null
      ? `Outbid by D${by} on score; watching until D${by} reports`
      : `Outbid by D${by}: line of sight predicted lost in ${Math.floor(los_loss_s)} s; watching until D${by} reports`;
  }
  if ('HandedOver' in r) return `Handed over to D${r.HandedOver.to}; back to search`;
  if ('HandoverTimedOut' in r) {
    // Task 2 pinned it: a timed-out handover releases the slot rather than retaking it.
    return `D${r.HandoverTimedOut.to} never reported; the handover timed out, so it released the slot and returned to search`;
  }
  if ('LeaseExpired' in r) return `Took ${slotName(r.LeaseExpired.slot)}, whose claim had lapsed`;
  return `${slotName(r.SlotRetired.slot)} retired: its track is no longer high priority; back to search`;
}

/** How long ago, in whole seconds up to two minutes, then whole minutes. */
export function agoText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return s < 120 ? `${s} s ago` : `${Math.floor(s / 60)} min ago`;
}

/** Whether `p` lies inside `polygon` (even–odd rule, as `MissionArea::contains`). */
export function contains(polygon: Vec2[], p: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.n > p.n !== b.n > p.n && p.e < a.e + ((p.n - a.n) * (b.e - a.e)) / (b.n - a.n)) inside = !inside;
  }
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

/**
 * One option as a row: what it is, and its factors (D12: every row, not only the chosen one). A
 * slot's four factors multiply to its score; a search cell names the mission area it lies in
 * (`where`) and shows its priority, staleness, travel cost and teammate factor.
 */
export function alternativeText(alt: Alternative, where: (cell: number) => string): { what: string; factors: string } {
  if ('Hold' in alt) {
    const h = alt.Hold;
    return {
      what: `hold ${slotName(h.slot)}`,
      factors: `priority ${h.priority.toFixed(1)} × visibility ${h.visibility.toFixed(2)} × travel ${h.travel.toFixed(2)} × (1 + ${h.continuity.toFixed(2)})`,
    };
  }
  const s = alt.Search;
  const stale = s.staleness_s === null ? 'never seen' : `${Math.floor(s.staleness_s)} s stale`;
  return {
    what: `search · ${where(s.cell)}`,
    factors: `priority ${s.priority.toFixed(1)} · ${stale} · travel ÷${s.travel_cost.toFixed(2)} · teammate ×${s.penalty.toFixed(2)}`,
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
export function choiceOf(record: DecisionRecord): Choice {
  const { chosen, alternatives, slot } = record;
  if (chosen === null || chosen >= alternatives.length) {
    return { index: null, current: true, note: alternatives.length === 0 ? 'No options weighed yet' : 'No option chosen this round' };
  }
  const alt = alternatives[chosen];
  const held = 'Hold' in alt ? alt.Hold.slot : null;
  const agrees = held === null ? slot === null : slot !== null && sameSlot(held, slot);
  if (agrees) return { index: chosen, current: true, note: null };
  return { index: chosen, current: false, note: `Changed since that round: it now holds ${slot ? slotName(slot) : 'no slot'}` };
}
