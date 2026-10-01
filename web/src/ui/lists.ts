import type { FrameCache } from '../scene/frameCache';
import type { FlyGoal } from '../scene/flight';
import { heldInto, holdersOf } from '../scene/holders';
import { FRESH_S } from '../scene/palette';
import { cellOf, trackCell } from '../scene/symbolGeometry';
import { selectionKey } from '../state/selection';
import type { Lens, Selection } from '../state/store';
import { TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
import type { TrackId } from '../transport/types';
import { type NumberIndex, ownName, trackName } from './trackNames';

/** The list slot's panels (design §4.8). */
export type ListPanel = 'tracks' | 'drones' | 'areas';
/** Rows are read this often, Hz: a list re-sorts at most once a second (design §4.8). */
export const LIST_HZ = 1;
/** Unheld, short or unmeasured this long, s, a track needs the operator (F25; R7). */
export const ATTENTION_S = 10;

/**
 * A row's mark, drawn by the map's own code: a symbol's atlas cell in its ink (`friendly`, `truth`, or a track's age, s,
 * which the map's staleness ramp colours), or an area's outline at its weight.
 */
export type RowIcon = { cell: number; ink: 'friendly' | 'truth' | number } | { weight: number; pending: boolean };

export interface ListRow {
  /** Unique within its panel: `track:39`, `own:12.28`, `vehicle:7`, `drone:12`, `area:2`. */
  key: string;
  /** What a click or Enter selects; null for a row that only flies (a ghost, an area). */
  select: Selection | null;
  /** Where a click or Enter flies. */
  go: FlyGoal;
  icon: RowIcon;
  name: string;
  mono: boolean;
  status: string;
  attention: boolean;
  aside: string;
  /** The Truth lens's evaluator column, `V4` or `—`; null in the other lenses. */
  truth: string | null;
  /** What a search matches besides the name (`rowMatches`): a track's number and every identity it held. */
  number: number | null;
  ids: TrackId[];
}

export interface ListGroup {
  id: string;
  title: string;
  rows: ListRow[];
}

/** A panel's rows: its entity count, its groups top to bottom (none empty), and a muted note. */
export interface ListModel {
  count: number;
  groups: ListGroup[];
  note: string | null;
}

const GHOST = cellOf('ghost');
const drones = (ids: number[]) => ids.map((d) => `D${d}`).join(' ');

/** The row a key moves to among the rows that select (a slot card's ↑ ↓ Home End, F3); null for another key. */
export function stepRows(rows: ListRow[], current: string | null, key: string): ListRow | null {
  const live = rows.filter((r) => r.select !== null);
  const i = live.findIndex((r) => selectionKey(r.select!) === current);
  const to = key === 'Home' ? 0 : key === 'End' ? live.length - 1 : key === 'ArrowDown' ? i + 1 : key === 'ArrowUp' ? i - 1 : NaN;
  return live.length === 0 || Number.isNaN(to) ? null : live[Math.max(0, Math.min(live.length - 1, to))];
}
/**
 * Rows by station number, then by key with its numbers read as numbers: a drone's own tracks by origin, then sequence
 * (`own:2.20` before `own:12.3` before `own:12.28`), and ghosts by vehicle (`vehicle:2` before `vehicle:10`) (review m-5).
 */
const byNumber = (a: ListRow, b: ListRow) => (a.number ?? 0) - (b.number ?? 0) || a.key.localeCompare(b.key, 'en', { numeric: true });

/** Whether `row` is a truth ghost (Truth's "Not in the picture"): a vehicle, no track, so no list counts it (review m-6). */
export function isGhost(row: ListRow): boolean {
  return row.key.startsWith('vehicle:');
}

/**
 * Where the keyboard focus goes after the rows change under it (review I-2): to row `key` wherever it now stands, else to
 * the row now at its old place `index` (the last when the list grew shorter), else nowhere (no rows).
 */
export function focusAfter(keys: string[], key: string, index: number): string | null {
  if (keys.includes(key)) return key;
  return keys.length === 0 ? null : keys[Math.min(Math.max(0, index), keys.length - 1)];
}

/** The vehicle the evaluator counts track (origin, seq) as holding, `V4`, or `—`. */
function evaluatorOf(c: FrameCache, origin: number, seq: number): string {
  for (let v = 0; v < c.vehicleCount; v++) {
    const o = v * VEHICLE_STRIDE;
    if (c.vehicles[o + VEHICLE.holderOrigin] === origin && c.vehicles[o + VEHICLE.holderSeq] === seq) return `V${v + 1}`;
  }
  return '—';
}

/** Every identity station number `number` has held (`index`), the one it holds now (origin, seq) among them. */
function identitiesOf(index: Pick<NumberIndex, 'identities'>, number: number, origin: number, seq: number): TrackId[] {
  const held = index.identities.get(number) ?? [];
  return held.some((id) => id.origin === origin && id.seq === seq) ? held : [...held, { origin, seq }];
}

/**
 * The Tracks list (design §4.8, F23, F37) from the display frame the lens filled: its groups by the landed state (R7);
 * Truth's evaluator column and vehicles not in the picture; under View as, the drone's own tracks and their claimers.
 */
export function trackModel(c: FrameCache, tick: number, hz: number, index: Pick<NumberIndex, 'first' | 'identities'>, lens: Lens, viewDrone: number | null, declared: number): ListModel {
  const [attention, kept, young, known, absent]: ListRow[][] = [[], [], [], [], []];
  const held = heldInto(new Uint8Array(c.trackCount), c.tracks, c.trackCount, c.links);
  for (let i = 0; i < c.trackCount; i++) {
    const o = i * TRACK_STRIDE;
    const [origin, seq, number, age] = [c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq], c.tracks[o + TRACK.number], c.tracks[o + TRACK.age]];
    // Held by the one holder rule the map and the HUD follow (`heldInto`, any custody link); named by its holders.
    const isHeld = held[i] === 1;
    const holders = holdersOf(c.links, origin, seq);
    const high = c.tracks[o + TRACK.high] === 1;
    const base = { select: { kind: 'track' as const, origin, seq }, go: { kind: 'selection' as const }, mono: true, aside: `${Math.floor(age)} s` };
    // The map's own symbol for it: held or not by the same rule.
    const icon = { cell: trackCell(isHeld, age > FRESH_S, high), ink: age };
    if (lens === 'view') {
      // The drone's own record (F37): its identities, never a station number, which is the ground station's knowledge.
      const status = isHeld ? `claimed by ${drones([...holders.custody, ...holders.handover])}` : 'unclaimed';
      known.push({ ...base, key: `own:${origin}.${seq}`, icon, name: ownName({ origin, seq }), status, attention: false, truth: null, number: null, ids: [{ origin, seq }] });
      continue;
    }
    const slots = c.tracks[o + TRACK.slots];
    const custody = holders.custody;
    // Short of its slots counts custodians, as the card does; a track only a handover reaches is held, not short (I-1).
    const [stale, short] = [age >= ATTENTION_S, custody.length > 0 && custody.length < slots];
    const born = index.first.get(number);
    // Unheld and young by the log's first event naming its number; one the log has numbered nothing yet is young (m-10).
    const fresh = !isHeld && (number === 0 || (born !== undefined && (tick - born) / hz < ATTENTION_S));
    const needs = !fresh && (!isHeld || stale || short);
    // The status says stale from FRESH_S, as the label does; the group waits for ATTENTION_S (L16).
    const status =
      !isHeld ? 'unheld'
      : age > FRESH_S ? `stale ${Math.floor(age)} s`
      : short ? `${custody.length} of ${slots} · ${drones(custody)}`
      : custody.length === 0 ? `handing over · ${drones(holders.handover)}`
      : `held · ${drones(custody)}`;
    const truth = lens === 'truth' ? evaluatorOf(c, origin, seq) : null;
    // A track the log has numbered nothing yet (0) is named and keyed by its own identity, never `T000`.
    const row = { ...base, icon, status, attention: needs, truth };
    const named = number > 0 ? { key: `track:${number}`, number, ids: identitiesOf(index, number, origin, seq) } : { key: `track:${origin}.${seq}`, number: null, ids: [{ origin, seq }] };
    (needs ? attention : fresh ? young : kept).push({ ...row, ...named, name: trackName({ origin, seq }, number) });
  }
  for (let v = 0; lens === 'truth' && v < c.vehicleCount; v++) {
    const o = v * VEHICLE_STRIDE;
    if (c.vehicles[o + VEHICLE.holderOrigin] >= 0) continue;
    const go = { kind: 'point' as const, e: c.vehicles[o + VEHICLE.e], n: c.vehicles[o + VEHICLE.n] };
    absent.push({ key: `vehicle:${v}`, select: null, go, icon: { cell: GHOST, ink: 'truth' }, name: `V${v + 1}`, mono: true, status: 'not in picture', attention: false, aside: '', truth: null, number: null, ids: [] });
  }
  const groups =
    lens === 'view'
      ? [{ id: 'known', title: `Known to D${viewDrone}`, rows: known }]
      : [
          { id: 'attention', title: 'Needs attention', rows: attention },
          { id: 'held', title: 'Held', rows: kept },
          { id: 'young', title: 'Not yet held', rows: young },
          { id: 'absent', title: 'Not in the picture', rows: absent },
        ];
  const missing = declared - c.trackCount;
  const note = lens !== 'view' && missing > 0 ? `At least ${missing} declared vehicle${missing === 1 ? ' has' : 's have'} no track` : null;
  return { count: c.trackCount, groups: groups.filter((g) => g.rows.length > 0).map((g) => ({ ...g, rows: g.rows.sort(byNumber) })), note };
}
