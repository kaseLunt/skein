import type { FrameCache } from '../scene/frameCache';
import type { FlyGoal } from '../scene/flight';
import { FRESH_S } from '../scene/palette';
import { cellOf, trackCell } from '../scene/symbolGeometry';
import { selectionKey } from '../state/selection';
import type { Lens, Selection } from '../state/store';
import { LINK, LINK_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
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
const byNumber = (a: ListRow, b: ListRow) => (a.number ?? 0) - (b.number ?? 0) || a.key.localeCompare(b.key);

/** The drones holding track (origin, seq) in custody, handovers apart, in drone order; under View as, its claimers. */
export function holdersOf(links: Float32Array, origin: number, seq: number): number[] {
  const out: number[] = [];
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    if (links[i + LINK.origin] === origin && links[i + LINK.seq] === seq && links[i + LINK.kind] === 0) out.push(links[i + LINK.drone]);
  }
  return out;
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
  const [attention, held, young, known, absent]: ListRow[][] = [[], [], [], [], []];
  for (let i = 0; i < c.trackCount; i++) {
    const o = i * TRACK_STRIDE;
    const [origin, seq, number, age] = [c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq], c.tracks[o + TRACK.number], c.tracks[o + TRACK.age]];
    const holders = holdersOf(c.links, origin, seq);
    const high = c.tracks[o + TRACK.high] === 1;
    const base = { select: { kind: 'track' as const, origin, seq }, go: { kind: 'selection' as const }, mono: true, aside: `${Math.floor(age)} s` };
    const icon = { cell: trackCell(holders.length > 0, age > FRESH_S, high), ink: age };
    if (lens === 'view') {
      // The drone's own record (F37): its identities, never a station number, which is the ground station's knowledge.
      const status = holders.length > 0 ? `claimed by ${drones(holders)}` : 'unclaimed';
      known.push({ ...base, key: `own:${origin}.${seq}`, icon, name: ownName({ origin, seq }), status, attention: false, truth: null, number: null, ids: [{ origin, seq }] });
      continue;
    }
    const slots = c.tracks[o + TRACK.slots];
    const [stale, short] = [age >= ATTENTION_S, holders.length > 0 && holders.length < slots];
    const born = index.first.get(number);
    const fresh = holders.length === 0 && born !== undefined && (tick - born) / hz < ATTENTION_S;
    const needs = !fresh && (holders.length === 0 || stale || short);
    // The status says stale from FRESH_S, as the label does; the group waits for ATTENTION_S (L16).
    const status =
      holders.length === 0 ? 'unheld'
      : age > FRESH_S ? `stale ${Math.floor(age)} s`
      : short ? `${holders.length} of ${slots} · ${drones(holders)}`
      : `held · ${drones(holders)}`;
    const truth = lens === 'truth' ? evaluatorOf(c, origin, seq) : null;
    // A track the log has numbered nothing yet (0) is named and keyed by its own identity, never `T000`.
    const row = { ...base, icon, status, attention: needs, truth };
    const named = number > 0 ? { key: `track:${number}`, number, ids: identitiesOf(index, number, origin, seq) } : { key: `track:${origin}.${seq}`, number: null, ids: [{ origin, seq }] };
    (needs ? attention : fresh ? young : held).push({ ...row, ...named, name: trackName({ origin, seq }, number) });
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
          { id: 'held', title: 'Held', rows: held },
          { id: 'young', title: 'Not yet held', rows: young },
          { id: 'absent', title: 'Not in the picture', rows: absent },
        ];
  const missing = declared - c.trackCount;
  const note = lens !== 'view' && missing > 0 ? `At least ${missing} declared vehicle${missing === 1 ? ' has' : 's have'} no track` : null;
  return { count: c.trackCount, groups: groups.filter((g) => g.rows.length > 0).map((g) => ({ ...g, rows: g.rows.sort(byNumber) })), note };
}
