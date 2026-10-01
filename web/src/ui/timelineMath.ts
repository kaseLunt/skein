import type { SimEvent } from '../transport/types';
import { formatClock } from './format';
import { type NumberAt, numberIndex, numberName, trackName } from './trackNames';

/*
 * The timeline's events (spec §7.5): which events get a mark on the strip and what each stands for,
 * the next and previous marked event from a tick, a line describing each, the notice a jump to one
 * shows, and what the strip has left to draw. Pure.
 */

/** What an event is on the strip: a detection, a handoff, a drop or an operator input. */
export type Mark = 'detection' | 'handoff' | 'drop' | 'input';

/** What each mark stands for, in the keys list's legend. */
export const MARK_NAMES: Readonly<Record<Mark, string>> = {
  detection: 'Track confirmed',
  handoff: 'Custody handed over',
  drop: 'Track dropped',
  input: 'Operator input',
};

/** The strip's mark for an event, or `null` for events the strip leaves out. */
export function markOf(e: SimEvent): Mark | null {
  const k = e.kind;
  if ('TrackConfirmed' in k) return 'detection';
  if ('TrackDropped' in k) return 'drop';
  if ('OperatorInput' in k) return 'input';
  if ('Custody' in k && k.Custody.from !== null) return 'handoff';
  return null;
}

/**
 * The index of the first event after `tick` (`strict`) or at or after it, or `events.length`: the
 * log is in tick order, so a binary search finds it.
 */
function firstFrom(events: SimEvent[], tick: number, strict: boolean): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (strict ? events[mid].tick > tick : events[mid].tick >= tick) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Why there is no next event: the timeline is simulated only to `horizon`, or the run is over. */
export function noNextEvent(horizon: number, duration: number): string {
  return horizon >= duration ? 'No later event' : 'No event simulated yet';
}

/**
 * The slider thumb's width, px. The timeline styles the thumb at this width, so the event strip can
 * place each tick where the thumb's centre stands for it.
 */
export const THUMB_PX = 16;

/** Where the strip's hover tip starts, px: centred on its mark, held inside the strip, so it never reaches under the event buttons (design §4.3; the M1 re-audit). */
export function tipLeft(markX: number, tipW: number, stripW: number): number {
  return Math.round(Math.min(Math.max(markX - tipW / 2, 0), Math.max(0, stripW - tipW)));
}

/**
 * Where tick `tick` of `duration` sits along a strip `width` px wide over a slider whose thumb is
 * `thumb` px wide: the thumb's centre travels from half a thumb to `width` less half a thumb, so the
 * strip maps ticks through the same range, clamped to it.
 */
export function stripX(tick: number, duration: number, width: number, thumb: number): number {
  const f = Math.min(1, Math.max(0, tick / duration));
  return thumb / 2 + f * (width - thumb);
}

/** The first marked event after `tick`, or `null` when none has been simulated yet. */
export function nextEvent(events: SimEvent[], tick: number): number | null {
  for (let i = firstFrom(events, tick, true); i < events.length; i++) if (markOf(events[i])) return events[i].tick;
  return null;
}

/** The last marked event more than a second before `tick`, so pressing again keeps going back. */
export function prevEvent(events: SimEvent[], tick: number, tickHz: number): number | null {
  // The events from `tick − tickHz` on are not more than a second back.
  for (let i = firstFrom(events, tick - tickHz, false) - 1; i >= 0; i--) if (markOf(events[i])) return events[i].tick;
  return null;
}

/**
 * The notice for a jump to `tick` (previous or next event, C6): `Jumped to`, the time and the first
 * marked event there, and how many more share the tick. The prefix keeps it from reading as the
 * strip's hover tip, which names a mark as `T+05:08 · …` in the same line (readability rule 4).
 * Its tracks are named by station number, from the log's (`numberIndex`).
 */
export function jumpNotice(events: SimEvent[], tick: number, tickHz: number): string {
  const at = events.filter((e) => e.tick === tick && markOf(e) !== null);
  if (at.length === 0) return `Jumped to ${formatClock(tick, tickHz)}`;
  const more = at.length > 1 ? ` (and ${at.length - 1} more)` : '';
  return `Jumped to ${formatClock(tick, tickHz)} · ${describe(at[0], numberIndex(events).at)}${more}`;
}

/**
 * One line describing an event for the strip's tooltip, naming a track as the operator does (F38): a track event's by
 * the number it carries (none for a drone's own track: its own identity), a priority input's by the number `at` gives
 * its track at the input's tick. A rename says what became of the number; the fused identity stays the track card's
 * Origin fact (M6).
 */
export function describe(e: SimEvent, at: NumberAt): string {
  const k = e.kind;
  if ('TrackConfirmed' in k) return `${trackName(k.TrackConfirmed.track, k.TrackConfirmed.number)} confirmed`;
  if ('TrackDropped' in k) return `${trackName(k.TrackDropped.track, k.TrackDropped.number)} dropped`;
  if ('Custody' in k) {
    const { drone, from, track, number } = k.Custody;
    return from === null ? `D${drone} took ${trackName(track, number)}` : `D${from} → D${drone} · ${trackName(track, number)}`;
  }
  if ('OperatorInput' in k) {
    const i = k.OperatorInput;
    if ('AddWatchArea' in i) return `Watch area: ${i.AddWatchArea.name}`;
    if ('SetTrackPriority' in i) {
      const { track, high } = i.SetTrackPriority;
      return `${trackName(track, at(track, e.tick))} ${high ? 'set to' : 'cleared from'} high priority`;
    }
    return 'Patrol area';
  }
  if ('TrackRenamed' in k) {
    const r = k.TrackRenamed;
    return r.retired === null ? `${numberName(r.number)} took a new identity` : `${numberName(r.retired)} merged into ${numberName(r.number)}`;
  }
  return `Clearance guard on D${k.ClearanceGuard.drone}`;
}

/** What the strip last drew: the event list and the canvas width, px, it was drawn at. */
export interface StripDrawn {
  events: SimEvent[];
  width: number;
}

/**
 * What the strip must draw for `events` at `width` after drawing `drawn`: nothing (`null`) when
 * the list is the one drawn, only the events appended since (`from`) when it extends it, and
 * everything on a cleared canvas (`clear`) the first time, after a resize or after a branch
 * replaced the log. The store appends a frame's events to a new list and keeps the list itself
 * when a frame brings none, so identity tells the cases apart.
 */
export function eventsToDraw(drawn: StripDrawn | null, events: SimEvent[], width: number): { clear: boolean; from: number } | null {
  if (!drawn || drawn.width !== width) return { clear: true, from: 0 };
  if (drawn.events === events) return null;
  const n = drawn.events.length;
  const appended = events.length >= n && (n === 0 || events[n - 1] === drawn.events[n - 1]);
  return appended ? { clear: false, from: n } : { clear: true, from: 0 };
}
