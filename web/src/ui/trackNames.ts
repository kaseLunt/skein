import type { DroneInfo, SimEvent, TrackId } from '../transport/types';

/*
 * How the view names a track (F38, cold visitor #2): by its station number, `T039`, the operator's only track name; a
 * node's own identity, `D12·#26`, where there is none (a drone's own track, under View as); and the fused identity only
 * as the track card's Origin fact. Pure.
 */

/** A station number as the operator reads it (F38): `T` and at least three digits, `T007`, `T039`, `T1204`. */
export function numberName(n: number): string {
  return `T${String(n).padStart(3, '0')}`;
}

const node = (origin: number) => (origin === 0 ? 'GS' : `D${origin}`);

/** A node's own identity, never a `T` name (design §5; notes §4): `D12·#26`, and the ground station's own `GS·#5`. */
export function ownName(id: TrackId): string {
  return `${node(id.origin)}·#${id.seq}`;
}

/** The fused identity as the track card's Origin fact gives it, and nowhere else (F38): `origin D12 · #26`. */
export function originText(id: TrackId): string {
  return `origin ${node(id.origin)} · #${id.seq}`;
}

/** A track as the operator names it: its station number, or its own identity when it has none (0 or null). */
export function trackName(id: TrackId, number: number | null): string {
  return number ? numberName(number) : ownName(id);
}

const byNumber = (id: TrackId, number: number | null): string => trackName(id, number);
const byIdentity = (id: TrackId): string => ownName(id);

/**
 * How a lens names a track (F38; the Lenses constraint): in Picture and Truth by its station number (`trackName`: its own
 * identity when it has none, never `T000`), under View as (`own`) by its identity alone, never a number. The one
 * lens-aware namer: the timeline (`describe`, `markName`), the notices (`noticeTrackName`), the alert queue, the red toast
 * and the order cards name tracks through it. Allocates nothing: two namers, made once.
 */
export function lensName(own: boolean): (id: TrackId, number: number | null) => string {
  return own ? byIdentity : byNumber;
}

/** How a drone's card names its own tracks: by the station number of the operator track each links to (R4). */
export function namesOf(info: Pick<DroneInfo, 'numbers'>): (id: TrackId) => string {
  return (id) => trackName(id, info.numbers.find((x) => x.track.origin === id.origin && x.track.seq === id.seq)?.number ?? null);
}

/**
 * How a drone's card names its tracks in the lens shown: by station number (`namesOf`) in the Picture and Truth lenses,
 * and under View as by the drone's own identities alone (M16): `DroneInfo.numbers` is the station's knowledge.
 */
export function droneCardNames(viewAs: boolean, info: Pick<DroneInfo, 'numbers'>): (id: TrackId) => string {
  return viewAs ? ownName : namesOf(info);
}

/** The station number identity `id` held at `tick`, or null. */
export type NumberAt = (id: TrackId, tick: number) => number | null;

/** A value built over the event log: extended as the log grows, rebuilt when it is replaced (a branch, a session). */
export interface Grown<T> {
  events: SimEvent[] | null;
  n: number;
  value: T;
}

/**
 * `g`'s value over `events`, adding only the events appended since the last call (M9): the store appends each frame's
 * events to a new array, and a branch replaces the log, which `eventsToDraw` tells apart the same way.
 */
export function grow<T>(g: Grown<T>, events: SimEvent[], fresh: () => T, add: (value: T, e: SimEvent) => void): T {
  const appended = g.events !== null && events.length >= g.n && (g.n === 0 || events[g.n - 1] === g.events[g.n - 1]);
  // Plain assignments: a destructuring one builds an array on every call, and the trails call this every frame (Task 8).
  if (!appended) {
    g.value = fresh();
    g.n = 0;
  }
  for (let i = g.n; i < events.length; i++) add(g.value, events[i]);
  g.events = events;
  g.n = events.length;
  return g.value;
}

/** What the log tells of the numbers: each identity's (tick, number) pairs, each number's identities and first tick. */
export interface NumberIndex {
  byId: Map<string, [number, number][]>;
  identities: Map<number, TrackId[]>;
  first: Map<number, number>;
  at: NumberAt;
}

function newIndex(): NumberIndex {
  const byId = new Map<string, [number, number][]>();
  const at: NumberAt = (id, tick) => {
    let n: number | null = null;
    for (const [t, num] of byId.get(`${id.origin}.${id.seq}`) ?? []) if (t <= tick) n = num;
    return n;
  };
  return { byId, identities: new Map(), first: new Map(), at };
}

function addEvent(ix: NumberIndex, { tick, kind }: SimEvent): void {
  const named =
    'TrackConfirmed' in kind
      ? { id: kind.TrackConfirmed.track, n: kind.TrackConfirmed.number, old: null }
      : 'TrackRenamed' in kind
        ? { id: kind.TrackRenamed.new, n: kind.TrackRenamed.number, old: kind.TrackRenamed.old }
        : null;
  if (!named || named.n === 0) return;
  const key = `${named.id.origin}.${named.id.seq}`;
  ix.byId.set(key, [...(ix.byId.get(key) ?? []), [tick, named.n]]);
  const ids = ix.identities.get(named.n) ?? [];
  for (const id of named.old ? [named.old, named.id] : [named.id]) if (!ids.some((x) => x.origin === id.origin && x.seq === id.seq)) ids.push(id);
  ix.identities.set(named.n, ids);
  if (!ix.first.has(named.n)) ix.first.set(named.n, tick);
}

const log: Grown<NumberIndex> = { events: null, n: 0, value: newIndex() };

/**
 * The log's numbers (notes §3.1): an identity holds a number from its confirmation or rename on (re-adopted, a new one);
 * a number's identities include those merged into it. Grown with the log (`grow`).
 */
export function numberIndex(events: SimEvent[]): NumberIndex {
  return grow(log, events, newIndex, addEvent);
}
