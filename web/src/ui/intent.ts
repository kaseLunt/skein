import { clampToTile } from '../scene/coords';
import { usableView } from '../scene/viewLens';
import { followRenames } from '../state/renames';
import type { Lens, SkeinState } from '../state/store';
import type { MissionArea, MissionIntent, OperatorInput, SimEvent, TerrainHeader, Vec2 } from '../transport/types';
import { priorityLabel } from './priority';

/*
 * The operator's intent in the view (spec §7.5, §2 principle 2): the inputs the operator sent that
 * the ground station has not applied yet, and the mission areas each lens draws. Pure.
 *
 * "Pending" ends when the ground station applies the input itself: the engine schedules an input
 * for the next tick and the station applies it at that tick (Task 4), whatever the channel does.
 * While paused, an input stays pending. Whether the drones have received the intent the station
 * then broadcasts is a different state: "applied at the station, not yet acknowledged by the
 * drones", which each drone's `intent_version` reports. M2's partitions will delay that one, not
 * this.
 */

/** An operator input sent to the ground station and not yet applied by it. */
export interface Pending {
  /** Which send this is, so its answer and a refusal find it. */
  id: number;
  /** The tick shown when it was sent: a track it names is followed through the renames since. */
  sent: number;
  /** The tick the engine scheduled it for; null until the worker answers the send. */
  tick: number | null;
  input: OperatorInput;
}

/** How a mission area came to be drawn: the scenario's, an operator's applied one, or one pending. */
export type AreaState = 'scenario' | 'applied' | 'pending';

export interface ShownArea {
  area: MissionArea;
  state: AreaState;
}

const samePoint = (a: Vec2, b: Vec2) => a.e === b.e && a.n === b.n;

/**
 * Coordinates this close are the same vertex, m. The engine reads JSON numbers without serde_json's
 * `float_roundtrip`, so a coordinate of 17 significant digits can come back 1 ULP (about 1e-13 m
 * here) off; far below a centimetre, far above that.
 */
export const SAME_VERTEX_M = 1e-6;

const nearPoint = (a: Vec2, b: Vec2) => Math.abs(a.e - b.e) <= SAME_VERTEX_M && Math.abs(a.n - b.n) <= SAME_VERTEX_M;

/** A drawn vertex is kept to this many per metre: whole centimetres, which the engine reads back exactly. */
const VERTEX_PER_M = 100;

/**
 * A vertex rounded to the centimetre, as the draw tool sends it. With at most 16 significant digits
 * a coordinate is read by the engine exactly (its integer digits fit in an f64, then one division),
 * so the event log echoes the vertex the operator drew.
 */
export function quantised(p: Vec2): Vec2 {
  return { e: Math.round(p.e * VERTEX_PER_M) / VERTEX_PER_M, n: Math.round(p.n * VERTEX_PER_M) / VERTEX_PER_M };
}

/**
 * A clicked ground point as the draw tool keeps it: on the tile, clamped to its edge (`clampToTile`),
 * and to the centimetre (`quantised`). Clamped rather than refused: the click still places a vertex,
 * drawn where it lands, on the tile's edge line, and the area covers only ground the simulation has;
 * beyond the tile there are no cells, roads or vehicles for it to mean anything.
 */
export function drawnVertex(p: Vec2, tile: TerrainHeader): Vec2 {
  return quantised(clampToTile(tile, p));
}

/**
 * Whether two inputs say the same: the variant and every field, vertex by vertex within
 * `SAME_VERTEX_M`. An input and its event are different objects (the event is decoded from the
 * engine's log) with the same content, up to how the engine reads its numbers.
 */
export function sameInput(a: OperatorInput, b: OperatorInput): boolean {
  if ('AddWatchArea' in a) {
    if (!('AddWatchArea' in b)) return false;
    const x = a.AddWatchArea;
    const y = b.AddWatchArea;
    return x.name === y.name && x.priority === y.priority && x.polygon.length === y.polygon.length && x.polygon.every((p, i) => nearPoint(p, y.polygon[i]));
  }
  if ('SetTrackPriority' in a) {
    if (!('SetTrackPriority' in b)) return false;
    const x = a.SetTrackPriority;
    const y = b.SetTrackPriority;
    return x.high === y.high && x.track.origin === y.track.origin && x.track.seq === y.track.seq;
  }
  if (!('SetPatrolArea' in b)) return false;
  return nearPoint(a.SetPatrolArea.center, b.SetPatrolArea.center) && Math.abs(a.SetPatrolArea.radius - b.SetPatrolArea.radius) <= SAME_VERTEX_M;
}

/**
 * The pending inputs still waiting, given events the log shows (in tick order): each input stays
 * until an `OperatorInput` event of its own content appears at or after the tick it was scheduled
 * for. Another input applied meanwhile, or the same content applied earlier on this timeline, does
 * not clear it; one whose send is not answered yet has no tick and stays. Returns `pending` itself
 * when nothing cleared.
 */
export function stillPending(pending: Pending[], events: SimEvent[]): Pending[] {
  if (pending.length === 0 || events.length === 0) return pending;
  const left = pending.filter(
    (p) => p.tick === null || !events.some((e) => e.tick >= p.tick! && 'OperatorInput' in e.kind && sameInput(e.kind.OperatorInput, p.input)),
  );
  return left.length === pending.length ? pending : left;
}

/**
 * Whether an input setting track (origin, seq)'s priority is pending at `tick`: the track it names,
 * followed through the station's renames logged since it was sent, is this one (a merge keeps it
 * pending under the new identity, as the selection follows it). Read at every store change; with
 * nothing pending it allocates nothing.
 */
export function pendingForTrack(pending: Pending[], events: SimEvent[], origin: number, seq: number, tick: number): boolean {
  if (pending.length === 0) return false;
  return pending.some((p) => {
    if (!('SetTrackPriority' in p.input)) return false;
    const id = followRenames(events, p.input.SetTrackPriority.track, p.sent, tick);
    return id.origin === origin && id.seq === seq;
  });
}

/**
 * The track panel's high-priority button. A click sends the opposite of the frame's live flag
 * (`liveHigh`), so the button offers only that: `clear` for a HIGH track, `set` for another. It is
 * `pending` (no action) from the press (`sent`, live) until the station applies the input or the
 * engine refuses it, and whenever the panel's sampled figures (the HIGH chip, the slot count) do not
 * yet show the live flag. The panel resamples them the moment the flag changes, so that last case
 * lasts no longer than one render before the browser paints.
 */
export function priorityButton(s: { sent: boolean; sampled: { high: boolean }; liveHigh: boolean }): 'pending' | 'set' | 'clear' {
  if (s.sent || s.liveHigh !== s.sampled.high) return 'pending';
  return s.liveHigh ? 'clear' : 'set';
}

/**
 * The high-priority button's words for its state (`priorityButton`): the offer, or a pending order's. Paused, nothing reaches
 * the station until play, so a pending order says it applies on play (Task 12d B2); playing, it waits for the next tick.
 */
export function priorityWords(button: 'pending' | 'set' | 'clear', playing: boolean): string {
  if (button === 'pending') return playing ? 'Pending…' : 'Pending · applies on play';
  return button === 'clear' ? 'Clear high priority' : 'Set high priority';
}

/** What a refused input was, for the notice: `Watch area refused: …`. */
export function inputName(input: OperatorInput): string {
  if ('AddWatchArea' in input) return 'Watch area';
  if ('SetTrackPriority' in input) return 'High priority';
  return 'Patrol area';
}

/**
 * The operator's watch areas the event log shows the ground station applied at or before `tick`,
 * in the order applied. After a seek back, an area applied later on this timeline is not among
 * them. `events` are in tick order.
 */
export function appliedAreas(events: SimEvent[], tick: number): MissionArea[] {
  const out: MissionArea[] = [];
  for (const e of events) {
    if (e.tick > tick) break;
    const k = e.kind;
    if ('OperatorInput' in k && 'AddWatchArea' in k.OperatorInput) out.push(k.OperatorInput.AddWatchArea);
  }
  return out;
}

/**
 * The mission areas as of `tick` (spec §7.5): the scenario's, the operator's watch areas applied by
 * then (`appliedAreas`), and those still pending.
 */
export function shownAreas(scenario: MissionArea[], events: SimEvent[], tick: number, pending: Pending[]): ShownArea[] {
  const out: ShownArea[] = scenario.map((area) => ({ area, state: 'scenario' }));
  for (const area of appliedAreas(events, tick)) out.push({ area, state: 'applied' });
  for (const p of pending) if ('AddWatchArea' in p.input) out.push({ area: p.input.AddWatchArea, state: 'pending' });
  return out;
}

/** What the stage's mission areas can be drawn from. */
export interface AreaSources {
  lens: Lens;
  /** The station's event log, the tick the stage has reached, and the operator's pending inputs. */
  events: SimEvent[];
  tick: number;
  pending: Pending[];
  /** The display frame's intent: under View as, the viewed drone's own copy; null before its query lands. */
  intent: MissionIntent | null;
}

/**
 * What the stage's mission areas are drawn from, taken from the store: the one path `Areas` reads
 * (through `useShallow`, so it re-renders only when one of these changes). The tick is the latest
 * event the frame shown has reached, which moves only when an event arrives or a seek crosses one.
 * Under View as the intent is the viewed drone's own copy, from its query as the other View-as
 * layers take it (`usableView`: not before its first query, nor from a later tick); in the other
 * lenses there is none.
 */
export function areaSources(s: Pick<SkeinState, 'lens' | 'events' | 'pending' | 'viewResult' | 'curr'>): AreaSources {
  return {
    lens: s.lens,
    events: s.events,
    tick: lastEventTick(s.events, s.curr?.tick ?? 0),
    pending: s.pending,
    intent: s.lens === 'view' ? (usableView(s.viewResult, s.curr)?.view.intent ?? null) : null,
  };
}

/**
 * The mission areas the stage draws in each lens (spec §7.3). Picture and Truth: the scenario's,
 * the watch areas the ground station applied by the tick shown, and the operator's pending ones,
 * dashed. View as Dnn: the scenario's (public mission data every drone holds) and the watch areas
 * in the drone's own copy of the intent, the ones it has received; never the station's log nor the
 * operator's pending inputs, so a drone that has not heard of a new area yet shows the older ones.
 */
export function stageAreas(scenario: MissionArea[], s: AreaSources): ShownArea[] {
  if (s.lens !== 'view') return shownAreas(scenario, s.events, s.tick, s.pending);
  const out: ShownArea[] = scenario.map((area) => ({ area, state: 'scenario' }));
  for (const area of s.intent?.areas ?? []) out.push({ area, state: 'applied' });
  return out;
}

/**
 * An area's label: its name and priority as operations rank it (`priorityLabel`: weight 2 is P1),
 * or that it is pending (`Junction watch · P1`, `Junction west · pending`).
 */
export function areaLabel(shown: ShownArea): string {
  return shown.state === 'pending' ? `${shown.area.name} · pending` : `${shown.area.name} · ${priorityLabel(shown.area.priority)}`;
}

/**
 * The tick of the latest event at or before `tick` (−1 for none): how far into the log the stage
 * has reached. It moves only when an event arrives or a seek crosses one, so what is drawn from the
 * log can follow the tick without following every frame. `events` are in tick order.
 */
export function lastEventTick(events: SimEvent[], tick: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].tick <= tick) lo = mid + 1;
    else hi = mid;
  }
  return lo === 0 ? -1 : events[lo - 1].tick;
}

/**
 * Whether a drawn outline can be placed: at least three distinct finite vertices that enclose some
 * ground (not all on one line). The engine refuses fewer than three vertices; the draw tool asks
 * for an outline that also means something.
 */
export function placeable(polygon: Vec2[]): boolean {
  if (!polygon.every((p) => Number.isFinite(p.e) && Number.isFinite(p.n))) return false;
  const distinct = polygon.filter((p, i) => polygon.findIndex((q) => samePoint(p, q)) === i);
  if (distinct.length < 3) return false;
  // Twice the signed area (the shoelace formula).
  let twice = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    twice += a.e * b.n - b.e * a.n;
  }
  return twice !== 0;
}
