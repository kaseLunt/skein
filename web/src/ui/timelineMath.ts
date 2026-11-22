import { type FlyGoal, boxOf } from '../scene/flight';
import type { Selection } from '../state/store';
import type { DroneView, OperatorInput, SimEvent } from '../transport/types';
import { formatClock } from './format';
import { type NumberAt, lensName, numberIndex, numberName, ownName, trackName } from './trackNames';

/*
 * The timeline's events (spec §7.5): which events get a mark on the strip and what each stands for,
 * the lane each mark draws in and where, the next and previous marked event from a tick, a line describing each, the
 * notice a jump to one shows, what a jump selects, names, opens and frames, and what the strip has left to draw. Pure.
 *
 * Names follow the lens (design §5): station numbers (`T039`) in Picture and Truth, and under View as the identities
 * alone (`D3·#0`, `own`), as the drone's own tracks read, so no station number the log carries reaches that lens.
 */

/** What an event is on the strip: a detection, a handoff, a drop (lost), a likely duplicate's drop, or an operator input. */
export type Mark = 'detection' | 'handoff' | 'drop' | 'duplicate' | 'input' | 'exercise';

/** What each mark stands for, in the keys list's legend. */
export const MARK_NAMES: Readonly<Record<Mark, string>> = {
  detection: 'Track confirmed',
  handoff: 'Custody handed over',
  drop: 'Track dropped',
  duplicate: 'Track dropped: likely duplicate',
  input: 'Operator input applied',
  exercise: 'Exercise input (white cell)',
};

/** The timeline's lanes, top to bottom (design §4.3, F32); M2 adds Comms and Exercise. */
export type Lane = 'tracks' | 'custody' | 'orders' | 'exercise';
export const LANES: readonly Lane[] = ['tracks', 'custody', 'orders', 'exercise'];
export const LANE_OF: Readonly<Record<Mark, Lane>> = { detection: 'tracks', drop: 'tracks', duplicate: 'tracks', handoff: 'custody', input: 'orders', exercise: 'exercise' };
/** Each lane's name: the notice line shows it on a hover, and the keys list names them top to bottom (notes §4.1). */
export const LANE_NAMES: Readonly<Record<Lane, string>> = {
  tracks: 'Tracks lane: confirmations; a red square where a track was lost',
  custody: 'Custody lane: handoffs between drones',
  orders: 'Orders lane: operator inputs the station applied',
  exercise: 'Exercise lane: white-cell inputs applied',
};
/** A lane's height and the gap between lanes, CSS px; a lost track's square, CSS px. */
export const LANE_PX = 8;
export const LANE_GAP_PX = 2;
export const DROP_PX = 6;
/**
 * A likely duplicate's tick, CSS px: half a lane, centered. Folded, it shares the one lane with an order's full tick in an
 * ink close to its own (ΔE 13.6), so its form tells it apart, not its color alone (spec §9 rule 1; Task 10 review m-2).
 */
export const DUPLICATE_PX = LANE_PX / 2;
/** The strip folded to one lane on a short screen (C10), CSS px: M1's strip, its one lane centered in it. */
export const FOLDED_PX = 12;

/**
 * The strip's height for `lanes` lanes, CSS px: every lane and the gaps between them (28 px with three), or the folded
 * strip's. Derived from the lanes alone, so a later lane is one entry in `LANES`, `LANE_OF` and `LANE_NAMES`: the canvas
 * and the timeline's `--lanes-h` both read it.
 */
export function stripHeightPx(lanes: number): number {
  return lanes > 1 ? lanes * LANE_PX + (lanes - 1) * LANE_GAP_PX : FOLDED_PX;
}

/** Where mark `mark` draws in a strip of `lanes` lanes, `heightPx` tall, CSS px: its top, its height, and its width (null: the mark's line width). */
export function laneBox(mark: Mark, lanes: number, heightPx: number): { top: number; height: number; width: number | null } {
  const lane = lanes === 1 ? 0 : LANES.indexOf(LANE_OF[mark]);
  const top = lanes === 1 ? (heightPx - LANE_PX) / 2 : lane * (LANE_PX + LANE_GAP_PX);
  if (mark === 'drop') return { top: top + (LANE_PX - DROP_PX) / 2, height: DROP_PX, width: DROP_PX };
  if (mark === 'duplicate') return { top: top + (LANE_PX - DUPLICATE_PX) / 2, height: DUPLICATE_PX, width: null };
  return { top, height: LANE_PX, width: null };
}

/** The lane at `y` px down a strip of `lanes` lanes: null in a gap, and with one lane, where no lane is named. */
export function laneAt(y: number, lanes: number, heightPx: number): Lane | null {
  if (lanes === 1 || y < 0 || y > heightPx) return null;
  const i = Math.floor(y / (LANE_PX + LANE_GAP_PX));
  return i < LANES.length && y - i * (LANE_PX + LANE_GAP_PX) <= LANE_PX ? LANES[i] : null;
}

/** The strip's mark for an event, or `null` for events the strip leaves out. */
export function markOf(e: SimEvent): Mark | null {
  const k = e.kind;
  if ('TrackConfirmed' in k) return 'detection';
  if ('TrackDropped' in k) return k.TrackDropped.neighbor === null ? 'drop' : 'duplicate';
  if ('OperatorInput' in k) return 'input';
  if ('ExerciseInput' in k) return 'exercise';
  if ('Custody' in k && k.Custody.from !== null) return 'handoff';
  return null;
}

/** Whether any of `events` from `from` on is a mark: a run of transition events alone draws nothing new on the strip. */
export function marksInAppended(events: SimEvent[], from: number): boolean {
  for (let i = from; i < events.length; i++) if (markOf(events[i]) !== null) return true;
  return false;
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
 * The marked events at `tick`, in log order, those in lane `lane` first when one is given: a click on a lane's mark acts on
 * that lane's first mark there, which the hover named (Task 10 review m-3); with none (a key, a mark's button), the tick's
 * first mark comes first.
 */
function markedAt(events: SimEvent[], tick: number, lane: Lane | null): SimEvent[] {
  const at = events.filter((e) => e.tick === tick && markOf(e) !== null);
  if (lane === null) return at;
  const inLane = (e: SimEvent) => LANE_OF[markOf(e)!] === lane;
  return [...at.filter(inLane), ...at.filter((e) => !inLane(e))];
}

/**
 * The notice for a jump to `tick` (previous or next event, C6): `Jumped to`, the time and the first
 * marked event there (in lane `lane` first, `markedAt`), and how many more share the tick. The prefix keeps it from reading
 * as the strip's hover tip, which names a mark as `T+05:08 · …` in the same line (readability rule 4).
 * Its tracks are named by station number, from the log's (`numberIndex`), or under View as by identity (`own`).
 * `staleAfterS` is the session's age threshold, which `describe` takes.
 */
export function jumpNotice(events: SimEvent[], tick: number, tickHz: number, staleAfterS: number, own = false, lane: Lane | null = null): string {
  const at = markedAt(events, tick, lane);
  if (at.length === 0) return `Jumped to ${formatClock(tick, tickHz)}`;
  const more = at.length > 1 ? ` (and ${at.length - 1} more)` : '';
  return `Jumped to ${formatClock(tick, tickHz)} · ${describe(at[0], numberIndex(events).at, staleAfterS, own)}${more}`;
}

/**
 * A drop's words for a likely duplicate (Task 1's `neighbor`): the track it duplicated by station number, and under View
 * as by none, that number being the station's alone (the Lenses constraint); empty for a loss. The tooltip and a mark's
 * button both say it.
 */
function likelyDuplicate(neighbor: { number: number } | null, own: boolean): string {
  if (neighbor === null) return '';
  return own ? 'likely duplicate' : `likely duplicate of ${numberName(neighbor.number)}`;
}

/**
 * One line describing an event for the strip's tooltip, naming a track as the operator does (F38): a track event's by
 * the number it carries (none for a drone's own track: its own identity), a priority input's by the number `at` gives
 * its track at the input's tick. A rename says what became of the number; the fused identity stays the track card's
 * Origin fact (M6). Under View as (`own`) every track is named by its identity, never a number. A custody transition
 * says unheld when no custodian holds the track; a stale one names the session's age threshold, `staleAfterS`
 * (`ViewConfig.stale_after_s`), which callers pass from the session as they pass `tickHz`. A likely duplicate's drop names
 * the track it duplicated by number, and under View as names none: that number is the station's alone.
 */
export function describe(e: SimEvent, at: NumberAt, staleAfterS: number, own = false): string {
  const name = lensName(own);
  const k = e.kind;
  if ('ExerciseInput' in k) {
    const i = k.ExerciseInput;
    return 'PlaceJammer' in i ? `Exercise: placed ${i.PlaceJammer.power_w} W jammer` : `Exercise: lifted jammer ${i.LiftJammer.id}`;
  }
  if ('TrackConfirmed' in k) return `${name(k.TrackConfirmed.track, k.TrackConfirmed.number)} confirmed`;
  if ('TrackDropped' in k) {
    const duplicate = likelyDuplicate(k.TrackDropped.neighbor, own);
    return `${name(k.TrackDropped.track, k.TrackDropped.number)} dropped${duplicate && ` · ${duplicate}`}`;
  }
  if ('Custody' in k) {
    const { drone, from, track, number } = k.Custody;
    return from === null ? `D${drone} took ${name(track, number)}` : `D${from} → D${drone} · ${name(track, number)}`;
  }
  if ('OperatorInput' in k) {
    const i = k.OperatorInput;
    if ('AddWatchArea' in i) return `Watch area: ${i.AddWatchArea.name}`;
    if ('SetTrackPriority' in i) {
      const { track, high } = i.SetTrackPriority;
      return `${name(track, own ? null : at(track, e.tick))} ${high ? 'set to' : 'cleared from'} high priority`;
    }
    return 'Patrol area';
  }
  if ('TrackRenamed' in k) {
    const r = k.TrackRenamed;
    if (own) return `${ownName(r.old)} took the identity ${ownName(r.new)}`;
    // Never `T000`: the engine numbers a survivor that has none 0, and such a track reads its own identity (m-3).
    return r.retired === null ? `${trackName(r.new, r.number)} took a new identity` : `${trackName(r.old, r.retired)} merged into ${trackName(r.new, r.number)}`;
  }
  if ('CustodyShort' in k) {
    const { track, number, held } = k.CustodyShort;
    return `${name(track, number)} ${held === 0 ? 'unheld' : 'short of custody'}`;
  }
  if ('CustodyMet' in k) return `${name(k.CustodyMet.track, k.CustodyMet.number)} custody restored`;
  if ('TrackStale' in k) return `${name(k.TrackStale.track, k.TrackStale.number)} not measured for ${staleAfterS} s`;
  if ('TrackFresh' in k) return `${name(k.TrackFresh.track, k.TrackFresh.number)} measured again`;
  if ('ContactLost' in k) return `D${k.ContactLost.drone} out of contact`;
  if ('ContactRegained' in k) return `D${k.ContactRegained.drone} back in contact`;
  if ('DegradedCustodian' in k) return `D${k.DegradedCustodian.drone} ${k.DegradedCustodian.active ? 'degraded sole custodian' : 'custodian degradation cleared'}`;
  if ('InterferenceMeasured' in k) return `Interference first measured by D${k.InterferenceMeasured.drone}`;
  if ('IntentReceipt' in k) return `Order ${receiptText(k.IntentReceipt)}`;
  return `Clearance guard on D${k.ClearanceGuard.drone}`;
}

/**
 * An order's receipt in words (heal console design, item 4): `received by 4 of 6`, and `received by all 6` when every drone
 * of the fleet reports holding it. The station's count from heartbeats (`Sim::receipt`); the one form the orders log reads.
 */
export function receiptText(r: { received: number; fleet: number }): string {
  return r.received >= r.fleet ? `received by all ${r.fleet}` : `received by ${r.received} of ${r.fleet}`;
}

/** The marked events at one tick of the strip, in log order: one mark, one button, one jump. */
export interface MarkedTick {
  tick: number;
  events: SimEvent[];
}

/** The strip's marked ticks in tick order, each with its marked events (`markOf`): what its buttons stand for. */
export function markedTicks(events: SimEvent[]): MarkedTick[] {
  const out: MarkedTick[] = [];
  for (const e of events) {
    if (markOf(e) === null) continue;
    const last = out[out.length - 1];
    if (last?.tick === e.tick) last.events.push(e);
    else out.push({ tick: e.tick, events: [e] });
  }
  return out;
}

/**
 * The accessible name of a marked tick's button on the strip (WCAG 4.1.2): what happened first there, which track, the
 * drones and when, in words a screen reader speaks (no arrow), as `Handover T039, D12 to D40, T+04:12`, and how many more
 * events share the tick. Names follow the lens, as `describe`'s do. `marked` holds the tick's marked events, at least one.
 */
export function markName(marked: SimEvent[], at: NumberAt, tickHz: number, staleAfterS: number, own = false): string {
  const name = lensName(own);
  const e = marked[0];
  const k = e.kind;
  let what: string;
  if ('TrackConfirmed' in k) what = `Track confirmed ${name(k.TrackConfirmed.track, k.TrackConfirmed.number)}`;
  else if ('TrackDropped' in k) {
    const duplicate = likelyDuplicate(k.TrackDropped.neighbor, own);
    what = `Track dropped ${name(k.TrackDropped.track, k.TrackDropped.number)}${duplicate && `, ${duplicate}`}`;
  }
  else if ('Custody' in k) what = `Handover ${name(k.Custody.track, k.Custody.number)}, D${k.Custody.from} to D${k.Custody.drone}`;
  else if ('OperatorInput' in k && 'AddWatchArea' in k.OperatorInput) what = `Operator input: watch area ${k.OperatorInput.AddWatchArea.name}`;
  else if ('OperatorInput' in k && 'SetPatrolArea' in k.OperatorInput) what = 'Operator input: patrol area';
  else what = 'ExerciseInput' in k ? describe(e, at, staleAfterS, own) : `Operator input: ${describe(e, at, staleAfterS, own)}`;
  const more = marked.length > 1 ? `, and ${marked.length - 1} more` : '';
  return `${what}${more}, ${formatClock(e.tick, tickHz)}`;
}

/**
 * Most drones one jump names (`nameDrones`): four handoffs at one tick. The labels it forces and the pulses it draws stay
 * bounded (`SYMBOL_CAPACITY`).
 */
export const MAX_NAMED = 8;

/**
 * What a jump to `tick` selects, names, opens and frames (F34, R13; cold visitor #7; C16). It selects the first marked
 * event's track (a detection, a handoff, a priority input), or a handoff's winning drone when its track has no number, and
 * nothing for a drop or an area input. It names every drone the tick's handoffs name, each once. A loss (a drop with no
 * neighbor) gives its entry's key (`alert`, the Alerts panel's `lost:` key) and its last measured position to frame; an
 * area input, its area's box (`boxOf`, the area order's card's own) and its input (`order`), by which `jumpTo` finds the
 * card (`orderOf`). A likely duplicate's drop opens and frames nothing. "First" is the first in lane `lane` when a lane's
 * mark was clicked (`markedAt`), else the tick's first. In the operator's lenses; under View as, `viewedTarget` keeps what
 * the viewed drone knows, and `jumpTo` neither opens nor frames. M1.5c's alerts reuse it (sync point B4): keep its
 * parameters; M1.5c added `lane` after them, and `alert`, `frame` and `order` to the result.
 */
export function jumpTarget(
  events: SimEvent[],
  tick: number,
  lane: Lane | null = null,
): { select: Selection | null; drones: number[]; alert: string | null; frame: FlyGoal | null; order: OperatorInput | null } {
  const marked = markedAt(events, tick, lane);
  const drones = marked.flatMap((e) => ('Custody' in e.kind && e.kind.Custody.from !== null ? [e.kind.Custody.drone, e.kind.Custody.from] : []));
  const k = marked[0]?.kind;
  let select: Selection | null = null;
  if (k && 'TrackConfirmed' in k) select = { kind: 'track', ...k.TrackConfirmed.track };
  else if (k && 'Custody' in k) select = k.Custody.number !== null ? { kind: 'track', ...k.Custody.track } : { kind: 'drone', id: k.Custody.drone };
  else if (k && 'OperatorInput' in k && 'SetTrackPriority' in k.OperatorInput) select = { kind: 'track', ...k.OperatorInput.SetTrackPriority.track };
  let alert: string | null = null;
  let frame: FlyGoal | null = null;
  let order: OperatorInput | null = null;
  if (k && 'TrackDropped' in k && k.TrackDropped.neighbor === null) {
    alert = `lost:${k.TrackDropped.number}:${tick}`;
    frame = { kind: 'point', e: k.TrackDropped.last_measured.e, n: k.TrackDropped.last_measured.n };
  } else if (k && 'OperatorInput' in k && 'AddWatchArea' in k.OperatorInput && k.OperatorInput.AddWatchArea.polygon.length > 0) {
    // An outline with no vertex has no box (`boxOf` would give infinite bounds): nothing to frame.
    frame = boxOf(k.OperatorInput.AddWatchArea.polygon);
    order = k.OperatorInput;
  }
  return { select, drones: [...new Set(drones)], alert, frame, order };
}

/**
 * What a jump selects under View as Dnn (design §5; the information boundary): only what drone `viewDrone` knows. The
 * event's track when the drone's own view at the tick (`view`, its `view` query) holds it confirmed, by identity, as the
 * View-as card finds its record; otherwise, and for any drone the event names, the drone itself, never an entity the
 * station alone knows. Nothing for an event that selects nothing (`select` null). Pure.
 */
export function viewedTarget(
  select: Selection | null,
  viewDrone: number,
  view: { id: number; tracks: Pick<DroneView['tracks'][number], 'id' | 'confirmed'>[] } | null,
): Selection | null {
  if (select === null) return null;
  const itself: Selection = { kind: 'drone', id: viewDrone };
  if (select.kind === 'drone') return itself;
  const known = view !== null && view.id === viewDrone && view.tracks.some((t) => t.confirmed && t.id.origin === select.origin && t.id.seq === select.seq);
  return known ? select : itself;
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
