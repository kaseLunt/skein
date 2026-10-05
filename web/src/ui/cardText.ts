import { custodyClass } from '../scene/trackState';
import type { DecisionRecord, SimEvent, TrackId, Vec2 } from '../transport/types';
import { formatClock } from './format';
import { reasonText } from './reasonText';

/*
 * The card's words (design §4.7, F20): fixed templates filled from the decision record, the track layer and the event log,
 * and nothing else (notes §4). Pure, so each has its test. Bearings are grid bearings (notes §5).
 */

/** Slower than this, m/s, a track or a drone has no heading worth giving. */
export const MIN_HEADING_SPEED = 0.5;

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const grid = (deg: number) => `${String(Math.round(((deg % 360) + 360) % 360) % 360).padStart(3, '0')}° grid`;
const and = (ids: number[]) => (ids.length === 1 ? `D${ids[0]}` : `${ids.slice(0, -1).map((d) => `D${d}`).join(', ')} and D${ids[ids.length - 1]}`);

/**
 * The drone card's summary: what it does, since when and why, and what its choice expects to see. `visibility` is the
 * range-weighted fraction of the track's forecast path a sensor there observes (`observe.rs`), so the words say so (M5).
 */
export function droneSummary(r: DecisionRecord, hz: number, forecastS: number, name: (id: TrackId) => string): string {
  const since = formatClock(r.last_change_tick, hz);
  const held = r.slot ? name(r.slot.track) : 'its track';
  const why = r.reason;
  const chosen = r.chosen === null ? undefined : r.alternatives[r.chosen];
  switch (r.activity) {
    case 'Custody': {
      const how =
        typeof why === 'object' && 'Won' in why ? (why.Won.from === null ? ', which nobody else held' : `, when it outbid D${why.Won.from}`)
        : typeof why === 'object' && 'LeaseExpired' in why ? ', whose claim had lapsed'
        : '';
      const sight = chosen && 'Hold' in chosen ? ` It expects to see it about ${Math.round(chosen.Hold.visibility * 100)} % of the next ${forecastS} s, weighted by range.` : '';
      return `Holding ${held} since ${since}${how}.${sight}`;
    }
    case 'Handover': {
      const by = typeof why === 'object' && 'Outbid' in why ? `D${why.Outbid.by}` : 'another drone';
      return `Handing ${held} over to ${by} since ${since}; it watches until ${by} reports.`;
    }
    case 'Search':
    case 'Patrol':
      return `Searching since ${since}. ${reasonText(why, r.activity, name)}.`;
    default:
      return 'No decision yet.';
  }
}

/**
 * The track card's summary: its custodians and since when, short of its slots, the drones handing it over, then its last
 * measurement and motion. A track only a handover reaches is held by the drone handing over, as the one holder rule has it
 * (`holders.ts`): never unheld (Task 4 review n-2).
 */
export function trackSummary(t: { holders: number[]; handover?: number[]; slots: number; age: number; speed: number; heading: number }, since: number | null, hz: number): string {
  const measured = measuredText(t.age, t.speed, t.heading);
  const handing = t.handover ?? [];
  if (t.holders.length === 0) {
    if (handing.length === 0) return `Unheld. ${measured}`;
    // Make-before-break (spec §7.2): no custodian yet, but the drone handing over watches until the next one reports.
    return `Held by ${and(handing)}, handing over: ${handing.length === 1 ? 'it watches' : 'they watch'} until a new custodian reports. ${measured}`;
  }
  const when = since === null ? '' : ` since ${formatClock(since, hz)}`;
  // Short of its slots by the one custody rule (`custodyClass`): custodians only, a drone handing over never counts.
  const short = custodyClass({ custody: t.holders, handover: handing }, t.slots) === 'short' ? `, ${t.holders.length} of its ${t.slots} slots` : '';
  const over = handing.length === 0 ? '' : `; ${and(handing)} handing over`;
  return `Held by ${and(t.holders)}${when}${short}${over}. ${measured}`;
}

/** A record's last measurement and motion: `Last measured 0.4 s ago, moving NE at 8 m/s.`, or `…, stationary.` */
export function measuredText(age: number, speed: number, heading: number): string {
  const moving = speed < MIN_HEADING_SPEED ? 'stationary' : `moving ${POINTS[Math.round(heading / 45) % 8]} at ${Math.round(speed)} m/s`;
  return `Last measured ${(Math.floor(age * 10) / 10).toFixed(1)} s ago, ${moving}.`;
}

/** Since when the custodians have held number `number`: the earliest of each one's latest win on it up to `upTo`; null if one has none. */
export function heldSince(events: SimEvent[], number: number, holders: number[], upTo: number): number | null {
  let since: number | null = null;
  for (const d of holders) {
    let won = -1;
    for (const e of events) if (e.tick <= upTo && 'Custody' in e.kind && e.kind.Custody.number === number && e.kind.Custody.drone === d) won = e.tick;
    if (won < 0) return null;
    since = since === null ? won : Math.min(since, won);
  }
  return since;
}

/** Distance and grid bearing from the ground station: `570 m · 045° grid`, `4.2 km · 270° grid`. */
export function fromGsText(gs: Vec2, p: Vec2): string {
  const d = Math.hypot(p.e - gs.e, p.n - gs.n);
  const far = d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
  return `${far} · ${grid((Math.atan2(p.e - gs.e, p.n - gs.n) * 180) / Math.PI)}`;
}

/** Height above the ground under it, and above sea level: `249 m AGL · 861 m MSL`. */
export function altitudeFact(agl: number, msl: number): string {
  return `${Math.round(agl)} m AGL · ${Math.round(msl)} m MSL`;
}

/** Speed and grid heading, `8 m/s · 045° grid`; the speed alone when too slow to have a heading. */
export function motionText(speed: number, heading: number): string {
  return speed < MIN_HEADING_SPEED ? `${Math.round(speed)} m/s` : `${Math.round(speed)} m/s · ${grid(heading)}`;
}

/** How long ago, truncated to a tenth of a second: `0.4 s ago`. */
export function agoFact(seconds: number): string {
  return `${(Math.floor(seconds * 10) / 10).toFixed(1)} s ago`;
}
