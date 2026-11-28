import { radioCondition } from '../scene/radio';
import type { FrameCache } from '../scene/frameCache';
import { type FlyGoal, boxOf } from '../scene/flight';
import { custodyDependsOn, heldInto, holdersOf, holdingOf } from '../scene/holders';
import { findTrack } from '../scene/linkSegments';
import { cellOf, droneCell, trackCell } from '../scene/symbolGeometry';
import { custodyClass, isStale, needsMark } from '../scene/trackState';
import { selectionKey } from '../state/selection';
import type { Hover, Lens, Selection } from '../state/store';
import { lensContact, rowActivity, rowClimb, rowGroup, rowSilent } from '../scene/contact';
import { CLIMB_CODE, CONTACT_STRIDE, type DroneState, FLEET, FLEET_STRIDE, MESH, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE, droneState } from '../transport/frame';
import type { SimEvent, TrackId } from '../transport/types';
import { type AlertLog, custodyAt, custodyOpenAt, custodySince, lostRows } from './alerts';
import type { ShownArea } from './intent';
import { ageClock, altitudeText } from './labels';
import { MESH_ATTENTION_S, listedNeverHeard } from './meshText';
import { priorityLabel } from './priority';
import { type NumberIndex, numberName, ownName, trackName } from './trackNames';

/** The list slot's panels (design §4.8). */
export type ListPanel = 'tracks' | 'drones' | 'areas';
/** What the list slot shows (design §3.1): a list, the Alerts panel, the Orders panel or the Layers panel (the legend, §4.11). */
export type SlotPanel = ListPanel | 'alerts' | 'orders' | 'layers' | 'exercise';

/** Whether slot panel `p` is a list (Tracks, Drones, Areas), with rows, a search and a count of its entities. */
export function isListPanel(p: SlotPanel): p is ListPanel {
  return p === 'tracks' || p === 'drones' || p === 'areas';
}

/**
 * A row's mark, drawn by the map's own code: a symbol's atlas cell in its ink (`friendly`, `friendly-silent` for a drone
 * out of contact or never heard, as the map's silent tone, `truth`, `alert` for a lost track's square, or a track's age, s,
 * which the map's two age inks color: `trackColorInto`), or an area's outline at its weight.
 */
export type RowIcon = { cell: number; ink: 'friendly' | 'friendly-silent' | 'truth' | 'alert' | number } | { weight: number; pending: boolean };

export interface ListRow {
  /** Unique within its panel: `track:39`, `own:12.28`, `vehicle:7`, `drone:12`, `area:2`. */
  key: string;
  /** What a click or Enter selects; null for a row that only flies (a ghost, an area). */
  select: Selection | null;
  /**
   * What the row's hover or focus rings on the map (E9): its `select`; a vehicle not in the picture, its ghost; an area, its
   * outline. None for a lost track's row, which selects nothing and has no symbol to ring (its square is the alert's).
   */
  hover?: Hover;
  /** Where a click or Enter flies. null: the row has no position to fly to, and `flyNote` says why (OD28). */
  go: FlyGoal | null;
  /** Why the row flies nowhere, its tooltip: a drone the station never heard (`NO_POSITION`). */
  flyNote?: string;
  icon: RowIcon;
  name: string;
  mono: boolean;
  status: string;
  /** A status chip shown in the status's place: `NO REPORT`. */
  chip?: string;
  attention: boolean;
  aside: string;
  /** What the aside's figure measures, its tooltip, where the figure alone does not say: a track's age (Task 12e); none else. */
  asideTitle?: string;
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

/** A vehicle not in the picture: the map's own mark for it, the untracked ghost's bold cell (design §4.5). */
const GHOST = cellOf('ghost-untracked');
const LOST = cellOf('lost');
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

/** Whether `row` is a lost track's (Needs attention): a track the station dropped, so no list counts it (Task 6 review m-8). */
export function isLost(row: ListRow): boolean {
  return row.key.startsWith('lost:');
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

/**
 * A track row's age figure (`12 s`) on its tooltip, in the track card's words (`Last measured`): the third cold visitor read
 * `0 s` on every row and never learned what it measured (Task 12e).
 */
export const TRACK_AGE_TITLE = 'Time since last measured';

/** Every identity station number `number` has held (`index`), the one it holds now (origin, seq) among them. */
function identitiesOf(index: Pick<NumberIndex, 'identities'>, number: number, origin: number, seq: number): TrackId[] {
  const held = index.identities.get(number) ?? [];
  return held.some((id) => id.origin === origin && id.seq === seq) ? held : [...held, { origin, seq }];
}

/**
 * The Tracks list (design §4.8, F23, F37) from the display frame the lens filled. Needs attention holds the tracks stale by
 * the frame's age, at 10 s as the map marks them and before any stale entry opens, those with an open custody entry at its
 * tick (`alerts`, C5), and in Picture and Truth the unacknowledged losses (F23); Truth's evaluator column and vehicles not in
 * the picture; under View as, the drone's own tracks and their claimers, and no lost row (its frame numbers nothing, and a
 * loss is the station's knowledge).
 */
export function trackModel(
  c: FrameCache,
  tick: number,
  hz: number,
  index: Pick<NumberIndex, 'identities'>,
  lens: Lens,
  viewDrone: number | null,
  declared: number,
  alerts: { log: AlertLog; acks: ReadonlyMap<string, number> },
): ListModel {
  const [attention, kept, young, known, absent]: ListRow[][] = [[], [], [], [], []];
  const held = heldInto(new Uint8Array(c.trackCount), c.tracks, c.trackCount, c.links);
  for (let i = 0; i < c.trackCount; i++) {
    const o = i * TRACK_STRIDE;
    const [origin, seq, number, age] = [c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq], c.tracks[o + TRACK.number], c.tracks[o + TRACK.age]];
    // Held by the one holder rule the map and the HUD follow (`heldInto`, any custody link); named by its holders.
    const isHeld = held[i] === 1;
    const holders = holdersOf(c.links, origin, seq);
    const high = c.tracks[o + TRACK.high] === 1;
    const select = { kind: 'track' as const, origin, seq };
    const base = { select, hover: select, go: { kind: 'selection' as const }, mono: true, aside: `${Math.floor(age)} s`, asideTitle: TRACK_AGE_TITLE };
    // Stale by the one predicate the map, the label and the card read (`trackState.ts`).
    const stale = isStale(age);
    if (lens === 'view') {
      // The drone's own record (F37): its identities, never a station number, which is the ground station's knowledge.
      // Its frame numbers nothing, so no entry is open: the mark is the map's for unheld or stale (`needsMark`).
      const icon = { cell: trackCell({ held: isHeld, high, mark: needsMark(isHeld, stale, false) }), ink: age };
      const status = isHeld ? `claimed by ${drones([...holders.custody, ...holders.handover])}` : 'unclaimed';
      known.push({ ...base, key: `own:${origin}.${seq}`, icon, name: ownName({ origin, seq }), status, attention: false, truth: null, number: null, ids: [{ origin, seq }] });
      continue;
    }
    const slots = c.tracks[o + TRACK.slots];
    const custody = holders.custody;
    // Short of its slots by the one custody rule (`custodyClass`), as the card and the engine count it: custodians only, so
    // a track only a handover reaches is held, not short (I-1).
    const short = custodyClass(holders, slots) === 'short';
    // Its custody entry, open from 10 s below its slots (C5); one the log has numbered nothing yet has none (m-10).
    const open = number > 0 && custodyOpenAt(alerts.log, number, tick);
    // Needs attention: an open entry, stale or below its slots for 10 s (F23); unheld under 10 s is Not yet held.
    const needs = stale || open;
    const isYoung = !isHeld && !needs;
    // Unheld since the state began, as the entry's words count it (`custodySince`, the one duration rule; D8).
    const ep = number > 0 ? custodyAt(alerts.log, number, tick) : null;
    const since = ep ? custodySince(ep, tick)!.since : tick;
    // The status says stale on the tick the label and the symbol do.
    const status =
      !isHeld ? `unheld ${ageClock((tick - since) / hz)}`
      : stale ? `stale ${ageClock(age)}`
      : short ? `${custody.length} of ${slots} · ${drones(custody)}`
      : custody.length === 0 ? `handing over · ${drones(holders.handover)}`
      : `held · ${drones(custody)}`;
    // The map's own symbol for it: held or not by the same rule, its attention mark by the map's own rule, an open short
    // entry's included (`needsMark`), so a short track's row and its symbol agree.
    const icon = { cell: trackCell({ held: isHeld, high, mark: needsMark(isHeld, stale, open) }), ink: age };
    const truth = lens === 'truth' ? evaluatorOf(c, origin, seq) : null;
    // A track the log has numbered nothing yet (0) is named and keyed by its own identity, never `T000`.
    const row = { ...base, icon, status, attention: needs, truth };
    const named = number > 0 ? { key: `track:${number}`, number, ids: identitiesOf(index, number, origin, seq) } : { key: `track:${origin}.${seq}`, number: null, ids: [{ origin, seq }] };
    (needs ? attention : isYoung ? young : kept).push({ ...row, ...named, name: trackName({ origin, seq }, number) });
  }
  // In Picture and Truth the unacknowledged losses join Needs attention (F23; design §4.8): the track is gone, so its row
  // selects nothing and flies to where it was last measured. Under View as none: a loss is the station's knowledge.
  for (const ep of lens === 'view' ? [] : lostRows(alerts.log, tick, alerts.acks)) {
    const d = ep.detail as { kind: 'lost'; last: { e: number; n: number } };
    attention.push({ key: `lost:${ep.number}:${ep.onset}`, select: null, go: { kind: 'point', e: d.last.e, n: d.last.n }, icon: { cell: LOST, ink: 'alert' }, name: numberName(ep.number), mono: true, status: `lost ${ageClock((tick - ep.onset) / hz)}`, attention: true, aside: '', truth: null, number: ep.number, ids: [] });
  }
  for (let v = 0; lens === 'truth' && v < c.vehicleCount; v++) {
    const o = v * VEHICLE_STRIDE;
    if (c.vehicles[o + VEHICLE.holderOrigin] >= 0) continue;
    const go = { kind: 'point' as const, e: c.vehicles[o + VEHICLE.e], n: c.vehicles[o + VEHICLE.n] };
    absent.push({ key: `vehicle:${v}`, select: null, hover: { kind: 'vehicle', v }, go, icon: { cell: GHOST, ink: 'truth' }, name: `V${v + 1}`, mono: true, status: 'not in picture', attention: false, aside: '', truth: null, number: null, ids: [] });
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
  const sample = known[0]?.ids[0];
  const note =
    lens === 'view'
      ? sample
        ? `Drone's own track ids (D${sample.origin}·#${sample.seq} is drone ${sample.origin}'s #${sample.seq})`
        : null
      : missing > 0
        ? `At least ${missing} declared vehicle${missing === 1 ? ' has' : 's have'} no track`
        : null;
  return { count: c.trackCount, groups: groups.filter((g) => g.rows.length > 0).map((g) => ({ ...g, rows: g.rows.sort(byNumber) })), note };
}

/** A drone's task as the Drones list and the drone card say it (design §4.8, §4.7): `holding T039`, `handing over T039`, `searching`, `idle`. */
export function taskText(state: DroneState, held: string): string {
  return state === 'custody' ? `holding ${held}` : state === 'handover' ? `handing over ${held}` : state === 'search' ? 'searching' : 'idle';
}

/**
 * The track drone `drone` holds by the one holder rule (`holdingOf`) over `links`, named as `tracks` (the first
 * `trackCount`, by identity) number it: its station number, or its own identity where it has none (a View-as frame numbers
 * nothing, M16); `its track` when no link leaves the drone.
 */
export function heldName(links: Float32Array, tracks: Float32Array, trackCount: number, drone: number): string {
  const holding = holdingOf(links, drone);
  if (!holding) return 'its track';
  const t = findTrack(tracks, trackCount, holding.origin, holding.seq);
  return trackName(holding, t < 0 ? null : tracks[t * TRACK_STRIDE + TRACK.number]);
}

/**
 * A drone's status with its climb (heal console design, items 1 and 2), by the frame's CONTACT code: the relay reads `relay`,
 * and its task after it only while it still reports a slot (a relay holds its place: `relay · handing over T039`, never
 * `relay · searching`); a climbed drone that is not the relay reads `climbed · searching`. The station's reading in Picture
 * and Truth; under View as, the drone's own.
 */
export function climbStatus(climb: number, state: DroneState, task: string): string {
  if (climb === CLIMB_CODE.relay) return state === 'custody' || state === 'handover' ? `relay · ${task}` : 'relay';
  return climb === CLIMB_CODE.climbed ? `climbed · ${task}` : task;
}

/** A clearance-guard event this recent, s, puts a drone under Needs attention (design §4.8). */
export const GUARD_WINDOW_S = 60;

/** Why a drone the station never heard cannot be flown to (OD28): the reason on its row, its card's disabled actions and `F`'s notice. */
export const NO_POSITION = 'No position reported';

/** Whether `selection` is a drone with no position to center on: never heard by the station, outside View as (OD28). */
export function noPosition(selection: Selection | null, lens: Lens, contact: Float32Array): boolean {
  return selection?.kind === 'drone' && lensContact(lens, contact, selection.id) === 'never';
}

/**
 * What a silent drone was doing when last heard, by its last activity (no track: a silent drone has no link, `holdingOf`).
 * The row reads `1:00 · searching`: its group's header, Out of contact, already says the drone is not heard, so the row
 * spends its width on the age and the activity, whole in the list's width (the final review's F-6; it read
 * `last 1:00 · was s…` before).
 */
const LAST_ACTIVITY: Readonly<Record<DroneState, string>> = { custody: 'holding', handover: 'handing over', search: 'searching', idle: 'idle' };

/**
 * The Drones list (design §4.8, F23) from the display frame the lens filled: Out of contact first (M2a, design §4.8: each
 * silent drone by its display group, then id, with how long since the station heard it and what it was doing; then,
 * outside View as, each drone the station never heard, a `NO REPORT` row with nothing to fly to, OD28), then Needs
 * attention (a clearance guard in the last `GUARD_WINDOW_S`), Relay (a climbed drone the station hears directly:
 * `climbStatus`), Custody (holding or handing over), Searching, Idle; each drone's task and its height above the ground. The task names the track the drone's link reaches by the one holder rule
 * (`holdingOf`), by the frame's station number, or by its own identity where the frame has none: under View as always,
 * since the View-as frame numbers nothing (M16). Under View as the frame holds the viewed drone alone, heard, so the list
 * is its own record: its place, activity and claim from its query; no teammate, whose place is the station's knowledge,
 * and no `NO REPORT` row, the station's knowledge too. `events` is the operator's log, whose guards are the ones the
 * station's heartbeats reported: the list slot passes none under View as, since the drone's query holds no guard (`modelOf`,
 * review I-1).
 * The count is N, MESH's fleet, never-heard drones in it (the display frame's fleet rows before a MESH row, and under View
 * as, whose MESH row is zeros).
 */
export function droneModel(c: FrameCache, events: SimEvent[], tick: number, hz: number, lens: Lens = 'picture'): ListModel {
  // Each drone's latest guard at or before the tick shown, within the window: the log is in tick order, read from its end.
  const guards = new Map<number, number>();
  for (let i = events.length - 1; i >= 0 && tick - events[i].tick < GUARD_WINDOW_S * hz; i--) {
    const { tick: at, kind } = events[i];
    if (at <= tick && 'ClearanceGuard' in kind && !guards.has(kind.ClearanceGuard.drone)) guards.set(kind.ClearanceGuard.drone, at);
  }
  const groups: Record<'attention' | 'relay' | DroneState, ListRow[]> = { attention: [], relay: [], custody: [], handover: [], search: [], idle: [] };
  const out: { group: number; id: number; row: ListRow }[] = [];
  for (let i = 0; i < c.fleetCount; i++) {
    const id = c.fleet[i * FLEET_STRIDE + FLEET.id];
    // Its activity is the station's last-heard one (its CONTACT row), classed as the map's symbol classes it; under View as,
    // the query's.
    const state = droneState(rowActivity(c, i));
    // Its climb by its CONTACT row (the chevron on its icon, and `relay` in its status): never read from the drone.
    const climb = rowClimb(c, i);
    const climbed = climb !== CLIMB_CODE.none;
    const task = climbStatus(climb, state, taskText(state, heldName(c.links, c.tracks, c.trackCount, id)));
    const guard = guards.get(id);
    // The guard's age in the lists' clock form, `guard 0:05 · holding T039`, as `unheld 0:12` and `stale 0:12` read (Q6).
    const condition = radioCondition(id, c.contact, c.radioNodes);
    const degraded = condition === 'deaf' || condition === 'jammed';
    // Amber and the attention group only where a held track depends on it (M2 §9); the status names the condition regardless.
    const attends = degraded && custodyDependsOn(id, c.links);
    const status = degraded ? `${condition.toUpperCase()} · ${task}` : guard === undefined ? task : `guard ${ageClock((tick - guard) / hz)} · ${task}`;
    const icon = { cell: droneCell(state, false, false, climbed), ink: 'friendly' as const };
    const select = { kind: 'drone' as const, id };
    const row: ListRow = { key: `drone:${id}`, select, hover: select, go: { kind: 'selection' }, icon, name: `D${id}`, mono: true, status, attention: guard !== undefined || attends, aside: altitudeText(c.fleetAgl[i]), truth: null, number: null, ids: [] };
    // Out of contact (M2 §9): its silent tone and badge, as the map draws it; how long since the station heard it and what
    // it was doing then, amber once the Mesh readout is (`MESH_ATTENTION_S`). Its hover rings the symbol the station holds,
    // and it flies there as any drone row does.
    if (rowSilent(c, i)) {
      const age = c.fleet[i * FLEET_STRIDE + FLEET.age];
      out.push({ group: rowGroup(c, i), id, row: { ...row, icon: { cell: droneCell(state, true, false, climbed), ink: 'friendly-silent' }, status: `${ageClock(age)} · ${LAST_ACTIVITY[state]}`, attention: age >= MESH_ATTENTION_S } });
      continue;
    }
    groups[guard !== undefined || attends ? 'attention' : climb === CLIMB_CODE.relay ? 'relay' : state].push(row);
  }
  // The drones the station never heard (OD28), by id, by the one rule (`listedNeverHeard`): named only once MESH counts one
  // silent, so a run's first seconds list no `NO REPORT` row (pre-flight L-15). None under View as: the station's knowledge.
  // A roster row has no hover (as a lost track's row has none): no symbol to ring, nor a place for the chevron to point to.
  // Its icon is the drone's baseline frame, hollow, with the badge: the chip, not the fill, says what it is.
  const roster =
    lens === 'view'
      ? []
      : listedNeverHeard(c.mesh, c.contact.subarray(0, c.contactCount * CONTACT_STRIDE)).map(
          (id): ListRow => ({ key: `drone:${id}`, select: { kind: 'drone', id }, go: null, flyNote: NO_POSITION, icon: { cell: droneCell('search', true), ink: 'friendly-silent' }, name: `D${id}`, mono: true, status: '', chip: 'NO REPORT', attention: false, aside: '', truth: null, number: null, ids: [] }),
        );
  out.sort((a, b) => a.group - b.group || a.id - b.id);
  const list = [
    { id: 'out', title: 'Out of contact', rows: [...out.map((o) => o.row), ...roster] },
    { id: 'attention', title: 'Needs attention', rows: groups.attention },
    { id: 'relay', title: 'Relay', rows: groups.relay },
    { id: 'custody', title: 'Custody', rows: [...groups.custody, ...groups.handover].sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true })) },
    { id: 'search', title: 'Searching', rows: groups.search },
    { id: 'idle', title: 'Idle', rows: groups.idle },
  ];
  return { count: lens === 'view' ? c.fleetCount : c.mesh[MESH.fleet] || c.fleetCount, groups: list.filter((g) => g.rows.length > 0), note: null };
}

/**
 * The Areas list (design §4.8): the operator's (newest first, a pending one dashed) and the scenario's, as the lens draws
 * them (`stageAreas`); each one's rank, the drones of the display frame inside it (`counts`, in `shown`'s order: under View as
 * the drone alone, since it knows no teammate's place), and the box a click frames. The list reads both from the area
 * figures' one owner (`areaFigures`), as the area labels do, so a row and its label show one figure (Task 12d fix I1); with none
 * yet (null, Task 12e), no figure, as the label shows none.
 */
export function areaModel(shown: readonly ShownArea[], counts: readonly (number | null)[]): ListModel {
  const rows = shown.map((a, i): ListRow => {
    const p = a.area.polygon;
    // Its area's label shows this figure (`addAreaLabels`; OD43), and ranks by the same count read on each frame (OD42 1).
    const inside = counts[i];
    const go = boxOf(p);
    const status = a.state === 'pending' ? 'pending' : priorityLabel(a.area.priority);
    return { key: `area:${i}`, select: null, hover: { kind: 'area', i }, go, icon: { weight: a.area.priority, pending: a.state === 'pending' }, name: a.area.name, mono: false, status, attention: false, aside: inside === null ? '' : `${inside} inside`, truth: null, number: null, ids: [] };
  });
  const operator = rows.filter((_, i) => shown[i].state !== 'scenario').reverse();
  const scenario = rows.filter((_, i) => shown[i].state === 'scenario');
  const groups = [
    { id: 'operator', title: 'Operator', rows: operator },
    { id: 'scenario', title: 'Scenario', rows: scenario },
  ];
  return { count: rows.length, groups: groups.filter((g) => g.rows.length > 0), note: null };
}
