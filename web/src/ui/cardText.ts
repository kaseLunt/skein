import { custodyClass } from '../scene/trackState';
import type { DecisionRecord, SimEvent, TrackId, Vec2 } from '../transport/types';
import { ON_DELAY_S } from './alerts';
import type { Fact } from './Card';
import { formatClock } from './format';
import { type CoordFormat, type UtmFrame, gridText, localText } from './mgrs';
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
 * The track card's summary: since when the track has been held without a break (`since`, `heldSince`) and by whom now, short
 * of its slots, the drones handing it over, then its last measurement and motion: `Held since T+00:00, now by D1 and D49.`
 * (Task 12d B1: the time is the track's custody, never each custodian's); with no time known, `Held by D11 and D39.` A track
 * only a handover reaches is held by the drone handing over, as the one holder rule has it (`holders.ts`): never unheld (Task
 * 4 review n-2).
 */
export function trackSummary(t: { holders: number[]; handover?: number[]; slots: number; age: number; speed: number; heading: number }, since: number | null, hz: number): string {
  const measured = measuredText(t.age, t.speed, t.heading);
  const handing = t.handover ?? [];
  if (t.holders.length === 0) {
    if (handing.length === 0) return `Unheld. ${measured}`;
    // Make-before-break (spec §7.2): no custodian yet, but the drone handing over watches until the next one reports.
    return `Held by ${and(handing)}, handing over: ${handing.length === 1 ? 'it watches' : 'they watch'} until a new custodian reports. ${measured}`;
  }
  // The time is the track's (`heldSince`), so it leads and the custodians follow as they are now: never read as each one's.
  const held = since === null ? `Held by ${and(t.holders)}` : `Held since ${formatClock(since, hz)}, now by ${and(t.holders)}`;
  // Short of its slots by the one custody rule (`custodyClass`): custodians only, a drone handing over never counts.
  const short = custodyClass({ custody: t.holders, handover: handing }, t.slots) === 'short' ? `, ${t.holders.length} of its ${t.slots} slots` : '';
  const over = handing.length === 0 ? '' : `; ${and(handing)} handing over`;
  return `${held}${short}${over}. ${measured}`;
}

/** What the summary's time means and what restarts it, by the alarms' on-delay (`heldSince`; Task 12d fix I2). */
export const HELD_SINCE_TITLE = `Held since: the track's unbroken custody; a gap under ${ON_DELAY_S} s, which raises no alert, does not restart it`;

/** The track card summary's tooltip: while it says since when the track has been held (`trackSummary`), what that means. */
export function trackSummaryTitle(holders: readonly number[], since: number | null): string | null {
  return since !== null && holders.length > 0 ? HELD_SINCE_TITLE : null;
}

/** A record's last measurement and motion: `Last measured 0.4 s ago, moving NE at 8 m/s.`, or `…, stationary.` */
export function measuredText(age: number, speed: number, heading: number): string {
  const moving = speed < MIN_HEADING_SPEED ? 'stationary' : `moving ${POINTS[Math.round(heading / 45) % 8]} at ${Math.round(speed)} m/s`;
  return `Last measured ${(Math.floor(age * 10) / 10).toFixed(1)} s ago, ${moving}.`;
}

/**
 * Since when track number `number` has been held without a break, as of `upTo` (Task 12d B1), at `hz` ticks a second: the
 * tick its custody last came back from none held after a gap that raised the alarm, by the engine's custody transitions for
 * the number (`CustodyShort` with none held, then `CustodyShort` or `CustodyMet`: unheld by the one holder rule, a drone
 * handing over holding it), else the tick it was confirmed; null while it is unheld, or when the log never confirmed the
 * number. A break is the alarms' one rule (F25's on-delay, `ON_DELAY_S`; Task 12d fix I2): a gap that ends before the alarm's
 * onset raises no alert and does not restart the time. The track's custody, never a holder's: a drone that joins later, or
 * one a handoff brought back with no win logged for the number, does not move it.
 */
export function heldSince(events: SimEvent[], number: number, upTo: number, hz: number): number | null {
  // The alarms' on-delay in ticks, as `arise` counts it from the tick the condition began.
  const onDelay = Math.round(ON_DELAY_S * hz);
  let since: number | null = null;
  // The tick its custody last broke (none held), −1 while held.
  let broke = -1;
  for (const e of events) {
    if (e.tick > upTo) break;
    const k = e.kind;
    if ('TrackConfirmed' in k && k.TrackConfirmed.number === number) [since, broke] = [e.tick, -1];
    // None held: its custody broke (a track that enters the picture unheld says so in its first tick too).
    else if ('CustodyShort' in k && k.CustodyShort.number === number && k.CustodyShort.held === 0) broke = broke < 0 ? e.tick : broke;
    // Held again, short of its slots or met: its custody came back. Unheld still on the alarm's onset tick, `ON_DELAY_S` on
    // (an alarm's span is half-open, so one back on that tick never held there: `clear`), the gap raised the alert, and the
    // time restarts here; a shorter gap, which raises none, does not break it. Nor does custody that never was: a track that
    // entered the picture unheld is held from here.
    else if (broke >= 0 && (('CustodyShort' in k && k.CustodyShort.number === number) || ('CustodyMet' in k && k.CustodyMet.number === number))) {
      if (e.tick - broke > onDelay || broke === since) since = e.tick;
      broke = -1;
    }
  }
  return broke >= 0 ? null : since;
}

/** Distance and grid bearing from the ground station: `570 m · 045° grid`, `4.2 km · 270° grid`. */
export function fromGsText(gs: Vec2, p: Vec2): string {
  const d = Math.hypot(p.e - gs.e, p.n - gs.n);
  const far = d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
  return `${far} · ${grid((Math.atan2(p.e - gs.e, p.n - gs.n) * 180) / Math.PI)}`;
}

/**
 * The Position fact, a coordinate set in Plex Mono (design §4.2, F8): MGRS or latitude and longitude, else the tile's own.
 * Every card's: the drone card's, the track card's and the station card's (M2a Task 9), so each reads one source.
 */
export function positionFact(e: number, n: number, frame: UtmFrame | null, format: CoordFormat): Fact {
  return { label: 'Position', value: frame ? gridText(e, n, frame, format) : localText(e, n), mono: true };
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
