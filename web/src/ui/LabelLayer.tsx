import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { type AreaAnchor, areaLabels } from '../scene/Areas';
import { view } from '../scene/CameraRig';
import { requestFrame } from '../scene/demand';
import { LIFT_M, boundaryLabel } from '../scene/boundaryLines';
import type { ContactRows, SilentGroups } from '../scene/contact';
import { heightAt } from '../scene/coords';
import { type Focus, droneRelated, focus, trackRelated } from '../scene/focus';
import { findFleet, frameCache } from '../scene/frameCache';
import { groupRelated } from '../scene/groupOutlineGeometry';
import { drawsMeasuredRegion } from '../scene/InterferenceLayer';
import { GRID_LABEL_INSET_PX, GRID_PAIR_EDGES, type GridEdge, type GridLine, drawsGrid, gridFigure, gridFigureAt, gridFigureFrom, gridLines, gridSamples, gridStep, gridUprightAxis } from '../scene/grid';
import { LINE_PX } from '../scene/lineWidths';
import { DRONE_DEAF, DRONE_JAMMED, DRONE_DEPENDS, DRONE_GROUPED, DRONE_RELAY, DRONE_SILENT, GHOST_UNTRACKED, MARK, MAX_MARKS, type Marks, TRACK_HELD, TRACK_HIGH, TRACK_SHORT, marks, pick, pickUnder } from '../scene/marks';
import { DIM } from '../scene/palette';
import { interferenceClusters } from '../scene/radio';
import { sceneStats } from '../scene/sceneStats';
import { EXTENTS, cellOf } from '../scene/symbolGeometry';
import { isStale } from '../scene/trackState';
import { type Selection, useStore } from '../state/store';
import { type Frame, droneState } from '../transport/frame';
import type { RadioPicture, SearchGrid, SessionInfo, TerrainHeader } from '../transport/types';
import { type AreaFigures, areaFigures, landingShown, publishAreaFigures, stepAreaFiguresFrom } from './areaFigures';
import { figureClock } from './figureClock';
import { chevronDriver, overSymbols } from './furniture';
import { GRID_NORTHING, KEY, TRACK_ORIGIN, isKey, trackOfKey } from './labelKeys';
import { boxInside, evenOdd, standsIn } from './areaPlaces';
import { EVERY_SLOT, FAR_SLOT, type LabelBuffers, MAX_ALTS, MAX_CHROME, MAX_HARD, MAX_LABEL_ALTS, MAX_LABELS, MAX_OBSTACLES, NEAR_GAP_PX, SLOTS, SlotMemory, labelBuffers, leaderInto, placeOf, placesTried, slotCorner, solveLabels } from './labelSolver';
import {
  BADGE_BUCKET_PX,
  BADGE_MIN,
  type LabelText,
  PRIORITY,
  type Tier,
  type Tone,
  areaLabelText,
  badgeText,
  droneGhostLabel,
  droneLabel,
  ghostLabel,
  gridLabelText,
  groupLabel,
  lostLabel,
  notInPictureText,
  stationLabel,
  tierOf,
  trackLabel,
} from './labels';
import { type StageRect, stageBounds, watchChrome } from './layout';
import { type UtmFrame, utmFrameOf } from './mgrs';
import { QUERY_MS } from './rates';
import { dronesInside } from './reasonText';
import { trackName } from './trackNames';

/** A label line is 16 px high (12 px type); the pill pads it 1 px above and below, 4 px either side (`.label`). */
const LINE_H = 16;
const PAD_X = 4;
const PAD_Y = 1;
/** Most badge buckets along each side of the stage. */
const MAX_BUCKET_SIDE = 64;
/**
 * Labels of entities the selection does not relate to lose this much priority, so related labels
 * win space, and are drawn dimmed with their symbols (spec §9 rule 6): the words at `DIM_LABEL_TEXT`
 * on a pill that does not dim, legible over any line beneath (rule 7).
 */
const DIMMED_PENALTY = 2;
/** Text widths kept before the cache starts afresh. */
const MAX_WIDTHS = 4096;
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Text cache keys add what else a text depends on, so a new tier or a selection shows at once while
 * figures keep to their tick: the tier a text was made for, and whether the drone is selected.
 */
const TEXT_TIER: Record<Tier, number> = { far: 1e8, mid: 2e8, near: 3e8 };
const TEXT_SELECTED = 5e8;
/**
 * A track text's state in its cache key (Review Focus 2): held, high, short and stale, 0 to 15, times this, above the
 * identity. Origin ≤ `MAX_DRONES` (512), so the identity is under 512 × `TRACK_ORIGIN` = 5.12e8 < 6e8, and the largest key,
 * 15 × 6e8 + 5.13e8 ≈ 9.51e9, stays under `KEY_SPAN` (1e10): no two tracks or states share a key, nor reach the next kind.
 */
const TEXT_TRACK_STATE = 6e8;
/** The stale bit of a track text's state, above its flags (`TRACK_HELD | TRACK_HIGH | TRACK_SHORT`, 7). */
const TEXT_STALE = 8;
/**
 * An untracked ghost's text key adds this to its label's key, so a vehicle a track takes up or lets go reads its new words
 * on that frame, while its remembered slot follows the vehicle. Above any vehicle index (`MAX_VEHICLES`, 256), far under
 * `KEY_SPAN`: still the ghost's range.
 */
const TEXT_UNTRACKED = 1e8;
/**
 * A drone text's contact, grouping and radio flags in its cache key. Text keys use the negative range,
 * so added flags cannot collide with positive label keys or another entity's cached text.
 */
const TEXT_DRONE_FLAGS = 1e9;
/** Line 2's class for each tone (the truth tone inks the whole label, through its `truth` class). */
const TONE_CLASS: Record<Tone, string> = { plain: 'l2', attention: 'l2 attention', truth: 'l2' };

/** The selection ring's extent: a selected symbol's labels stand clear of the ring. */
const RING = cellOf('selection') * 4;

/** The label layer's state, allocated once per session. */
export interface LabelState {
  b: LabelBuffers;
  /** Each label's key and text this frame, indexed like the solver's labels. */
  keys: Float64Array;
  texts: (LabelText | null)[];
  /** Each label's priority before the selection dims it, and 1 where it is dimmed. */
  base: Float32Array;
  dim: Uint8Array;
  /**
   * Texts by text key, recomputed at most every `FIGURE_MS`, once a second (the figure clock, `figureClock`; null: a drone left
   * to a badge), and at once for a new lens.
   */
  cache: Map<number, LabelText | null>;
  refreshedAt: number;
  /**
   * The lens the cached texts were made for (`collectLabels`' `drawn`): a track's text depends on its station number,
   * which View as never shows, so a switch drops them (M4).
   */
  drawn: string;
  /**
   * The landing whose track names were read (`collectLabels`' `landing`, `landingShown`'s frame), so each landing names them
   * once (Task 12e); null before the first.
   */
  landing: object | null;
  /** The station number each cached track text names, by its text key: a landing makes again the names it no longer holds. */
  numbers: Map<number, number>;
  /** A text's width in label type, whole px: in Plex Mono for an identifier (`LabelText.mono`), in Sans otherwise. */
  measure: (text: string, mono: boolean) => number;
  memory: SlotMemory;
  /**
   * The raised cell the measured region's label stood by when last placed (`placeLabels`), by grid cell, not by its place in
   * the anchor order, which a new picture or a camera move rebuilds (`addInterferenceLabel`); −1 for none: not placed last
   * frame (hidden, or the region not drawn), or a landing since. `interferenceAnchors` holds this frame's anchors' cells, its
   * own anchor's first.
   */
  interferenceCell: number;
  interferenceAnchors: Int32Array;
  /** Labels the buffers had no room for this frame that count as hidden alerts (`countsHidden`). */
  dropped: number;
  /** The untracked ghosts among this frame's marks, on the stage or off it (design §4.5). */
  untracked: number;
  /** Of those, how many no label shows this frame (`writeLabels`): the lens bar's `not in picture` count. */
  untrackedHidden: number;
  /** The count the layer's driver last wrote into the lens bar (`[data-untracked-count]`); −1 for none yet. */
  shownUntracked: number;
  /** The badge buckets this frame, across and down the stage (`BADGE_BUCKET_PX` each). */
  cols: number;
  rows: number;
  /** Per badge bucket: the drones it stands for, by activity, and the box around them. */
  custody: Uint16Array;
  search: Uint16Array;
  idle: Uint16Array;
  /** Per badge bucket: the drones it stands for that the station does not hear (`3 OUT`), counted by no activity. */
  out: Uint16Array;
  /** Per badge bucket: how many of its drones the selection relates to. */
  related: Uint16Array;
  bx0: Float32Array;
  by0: Float32Array;
  bx1: Float32Array;
  by1: Float32Array;
  station: LabelText;
  /** The area anchors the labels below were made from: made again only when the stage publishes new ones. */
  areaSource: AreaAnchor[] | null;
  /**
   * The version of the area figures (`AreaFigures`) the cached area texts were made from: a new one drops them, so an area's
   * words change on the frame its figure does, and only then (Task 12d fix I1); −1 before the first.
   */
  areaVersion: number;
  areas: AreaLabel[];
  /**
   * Every area's outline on screen this frame (`addAreaLabels`): its corners, (x, y px, 1 in front of the camera) each, area
   * `k`'s from corner `outlineStart[k]` to `outlineStart[k + 1]`; whether all of them stand in front (`outlineShown`), and
   * their bounding box (x0, y0, x1, y1). Sized when the stage publishes new areas.
   */
  outline: Float64Array;
  outlineStart: Int32Array;
  outlineShown: Uint8Array;
  outlineBox: Float64Array;
  /** Scratch: an area's points along its outline, (x, y px, NaN off the stage; its edge's side inside the outline; the side outside) each. */
  areaAlt: Float64Array;
  /**
   * For each other anchor an area's label offers (the solver's `altMask` entry), the slots that side of its point holds
   * before any is refused: read by `labelPlaces` alone, to tell a place the layer refused from one that was never a place.
   */
  altSides: Uint8Array;
  /** The marks the labels were last collected from: read by `labelPlaces` alone, to name a symbol that holds a place. */
  marks: Marks | null;
  /**
   * Scratch: a group label's members on the visible stage, in the order it tries them as anchors (`addGroupMembers`), each
   * its mark and its hard obstacle (`LabelBuffers.hard`).
   */
  memberMark: Int32Array;
  memberBox: Int32Array;
  /** The stage chrome's boxes, px from the stage's top-left, (x0, y0, x1, y1) each. */
  chrome: Float32Array;
  chromeCount: number;
  /** What the host's data attributes say now, so they are written only on change. */
  shownTier: string;
  shownHiddenHigh: number;
  v: THREE.Vector3;
  leader: Float64Array;
  /** The session's ticks per second, for a lost track's `LAST MEASURED T+04:40` (`lostLabel`): 10 until the layer sets it. */
  hz: number;
}

export function newLabelState(measure: (text: string, mono: boolean) => number): LabelState {
  const cells = MAX_BUCKET_SIDE * MAX_BUCKET_SIDE;
  return {
    b: labelBuffers(),
    keys: new Float64Array(MAX_LABELS).fill(-1),
    texts: new Array<LabelText | null>(MAX_LABELS).fill(null),
    base: new Float32Array(MAX_LABELS),
    dim: new Uint8Array(MAX_LABELS),
    cache: new Map(),
    refreshedAt: -Infinity,
    drawn: '',
    landing: null,
    numbers: new Map(),
    measure,
    memory: new SlotMemory(),
    interferenceCell: -1,
    interferenceAnchors: new Int32Array(1 + MAX_LABEL_ALTS),
    dropped: 0,
    untracked: 0,
    untrackedHidden: 0,
    shownUntracked: -1,
    cols: 1,
    rows: 1,
    custody: new Uint16Array(cells),
    search: new Uint16Array(cells),
    idle: new Uint16Array(cells),
    out: new Uint16Array(cells),
    related: new Uint16Array(cells),
    bx0: new Float32Array(cells),
    by0: new Float32Array(cells),
    bx1: new Float32Array(cells),
    by1: new Float32Array(cells),
    station: stationLabel(null),
    areaSource: null,
    areaVersion: -1,
    areas: [],
    outline: new Float64Array(0),
    outlineStart: new Int32Array(1),
    outlineShown: new Uint8Array(0),
    outlineBox: new Float64Array(0),
    areaAlt: new Float64Array((MAX_LABEL_ALTS >> 1) * 4),
    altSides: new Uint8Array(MAX_ALTS),
    marks: null,
    memberMark: new Int32Array(MAX_MARKS),
    memberBox: new Int32Array(MAX_MARKS),
    chrome: new Float32Array(MAX_CHROME * 4),
    chromeCount: 0,
    shownTier: '',
    shownHiddenHigh: -1,
    v: new THREE.Vector3(),
    leader: new Float64Array(4),
    hz: 10,
  };
}

/**
 * The box the symbol drawn in atlas `cell` at (x, y) covers, into `out` at `o` (x0, y0, x1, y1): its ink, halo included, grown
 * to the selection ring's when it is selected.
 */
function cellBoxInto(out: Float32Array, o: number, x: number, y: number, cell: number, selected: boolean): void {
  const e = cell * 4;
  out[o] = x + (selected ? Math.min(EXTENTS[e], EXTENTS[RING]) : EXTENTS[e]);
  out[o + 1] = y + (selected ? Math.min(EXTENTS[e + 1], EXTENTS[RING + 1]) : EXTENTS[e + 1]);
  out[o + 2] = x + (selected ? Math.max(EXTENTS[e + 2], EXTENTS[RING + 2]) : EXTENTS[e + 2]);
  out[o + 3] = y + (selected ? Math.max(EXTENTS[e + 3], EXTENTS[RING + 3]) : EXTENTS[e + 3]);
}

/** Record the symbol drawn in atlas `cell` at (x, y) as an obstacle, its box `cellBoxInto`'s. Returns its index, −1 when full. */
function addObstacle(b: LabelBuffers, x: number, y: number, cell: number, selected: boolean): number {
  if (b.obstacles >= MAX_OBSTACLES) return -1;
  const k = b.obstacles++;
  cellBoxInto(b.ob, k * 4, x, y, cell, selected);
  return k;
}

/**
 * Add one label to the solver's input: anchored at (ax, ay), clear of the box (x0, y0)–(x1, y1),
 * its own symbol obstacle `own`; a `dim` label (the selection does not relate to it) places at
 * `DIMMED_PENALTY` less, unless it `keepsRank`: an out-of-contact group's (design batch Q3) and a silent drone's own (Task 12b
 * review), whose words dim while their priority, and so the cover pass, stay the alert's, since selecting a heard drone must
 * not delete an alert's only name; a grouped silent drone's own keeps its own rank, `PRIORITY.grouped`, just below the alert
 * its group's label carries (the controller's ruling on M2a Task 13). A HANDOVER label keeps the penalty: its drone is
 * heard, and its card names the handover.
 * With the buffers full it takes the place of the lowest-priority label if it
 * outranks it; a label left out that counts as a hidden alert (`countsHidden`), dimmed or not, is counted in `dropped`.
 * Returns its index, −1 when left out; its own anchor allows every slot, and it offers no other anchor and names no hard
 * obstacle, until its caller says otherwise (`addAreaLabels`, `addGridLabels`, `addGroupMembers`).
 */
function add(
  st: LabelState,
  key: number,
  text: LabelText,
  priority: number,
  ax: number,
  ay: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  own: number,
  dim = false,
  keepsRank = false,
): number {
  const b = st.b;
  const placed = dim && !keepsRank ? priority - DIMMED_PENALTY : priority;
  let i = b.count;
  if (i >= MAX_LABELS) {
    let low = 0;
    for (let j = 1; j < MAX_LABELS; j++) if (b.priority[j] <= b.priority[low]) low = j;
    if (b.priority[low] >= placed) {
      if (countsHidden(priority)) st.dropped++;
      return -1;
    }
    if (countsHidden(st.base[low])) st.dropped++;
    i = low;
  } else {
    b.count = i + 1;
  }
  st.keys[i] = key;
  st.texts[i] = text;
  st.base[i] = priority;
  st.dim[i] = dim ? 1 : 0;
  b.ax[i] = ax;
  b.ay[i] = ay;
  b.ref[i * 4] = x0;
  b.ref[i * 4 + 1] = y0;
  b.ref[i * 4 + 2] = x1;
  b.ref[i * 4 + 3] = y1;
  b.w[i] = labelWidth(st, text);
  b.h[i] = labelHeight(text);
  b.priority[i] = placed;
  b.own[i] = own;
  b.prev[i] = st.memory.recall(key);
  b.ownMask[i] = EVERY_SLOT;
  b.altCount[i] = 0;
  b.hardCount[i] = 0;
  return i;
}

/** A label's pill width, px: its wider line and the padding either side (`.label`). */
function labelWidth(st: LabelState, text: LabelText): number {
  return Math.max(st.measure(text.line1, text.mono === true), text.line2 ? st.measure(text.line2, false) : 0) + 2 * PAD_X;
}

/** A label's pill height, px: its lines and the padding above and below (`.label`). */
function labelHeight(text: LabelText): number {
  return (text.line2 ? 2 : 1) * LINE_H + 2 * PAD_Y;
}

/** Add the label of the symbol at (x, y) whose obstacle is `own`: it keeps clear of that box. Returns `add`'s index. */
function addFor(st: LabelState, key: number, text: LabelText, priority: number, x: number, y: number, own: number, dim: boolean, keepsRank = false): number {
  const ob = st.b.ob;
  const o = own * 4;
  if (own >= 0) return add(st, key, text, priority, x, y, ob[o], ob[o + 1], ob[o + 2], ob[o + 3], own, dim, keepsRank);
  return add(st, key, text, priority, x, y, x, y, x, y, -1, dim, keepsRank);
}

function bucketOf(v: number, n: number): number {
  return Math.min(n - 1, Math.max(0, Math.floor(v / BADGE_BUCKET_PX)));
}

/** A symbol whose centre lies within this of the visible stage still shows in part: it stays an obstacle. */
const EDGE_PX = 16;
const EVERYWHERE: StageRect = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
/** No drone named by a jump: the frames between jumps allocate nothing. */
const NO_DRONES: readonly number[] = [];

/**
 * This frame's obstacles and labels from the marks on screen (`m`), before the solver places
 * them. Every visible mark is an obstacle the size its symbol is drawn; stalk feet, which are not
 * marks, and symbols whose centre is off screen are not obstacles. Tracks, drones, the ground
 * station and tracked truth ghosts are labelled as the tier allows, a lost track's square and an untracked ghost at every
 * tier (`lostLabel`, `ghostLabel`, never dimmed); every untracked ghost is counted, on the stage or off it (`untracked`),
 * so one no label shows is counted in the lens bar (design §4.5); drones the tier leaves unlabelled count
 * toward a badge in their screen bucket (spec §9 rule 5), but for a grouped silent drone, whose group's label stands for it
 * (design batch Q1). With a selection (`f`), the labels of
 * what it does not relate to are dimmed, a badge when none of its drones is related (spec §9 rule 6), each a
 * `DIMMED_PENALTY` lower but a silent drone's and an out-of-contact group's, which keep their rank: the alert's and its cover
 * pass, or a grouped drone's own, `PRIORITY.grouped`, its alert riding on its group's label (design batch Q3; Task 12b
 * review; the controller's ruling on M2a Task 13; a HANDOVER label keeps the penalty); a ghost's name never
 * dims (design §4.5, which closes D3's limit). Texts come
 * from a cache refreshed every `FIGURE_MS` (the figure clock's period, `figureClock.ms`, which only a browser test changes;
 * each refresh a tick it counts), so figures (ages, altitudes, badge counts)
 * change at most once a second (spec §9 rule 7; D4), while a track's state (held, high, short, stale) is in its text's key,
 * so a step shows on its frame (Review Focus 2); `drawn` names the lens the marks were drawn for
 * (`lens:viewDrone`), and a new one drops the cache at once, so a station number never labels a
 * track under View as (M4). Symbols under a docked panel, outside `inside`, are out of sight:
 * neither obstacles nor labelled. The drones the last jump named (`named`, F34, R13) are labeled as the selected drone
 * is, with their altitude at every tier, at `PRIORITY.high` and never dimmed; only a drone the marks hold, so under View
 * as the viewed drone alone. A landing is a new scene (Task 12e): on the first frame that shows one (`landing`, as
 * `landingShown` reads it, each landing once), a track whose cached text names a station number it no longer holds is named
 * again by the landed one, its figures kept to their tick; a seek's preview and a played frame are no landing. Each
 * labeled out-of-contact group's anchor (`MARK.group`, U4) is labeled `4 OUT` over `LAST 0:42` at every tier, its words
 * dimmed by the display frame's groups (`groups`, the display frame the marks were written from) while the selection relates
 * to none of its drones, its priority kept (design batch Q3); it never covers one of its own members, in either pass, and may
 * stand by any member on the visible stage before it covers anything (`addGroupMembers`; Task 16). Truth's drone ghosts (`MARK.droneGhost`, U1) are labeled `D37`
 * over `TRUE POSITION` as a tracked vehicle ghost is: at the lowest priority, never dimmed, none at the far tier, and none at
 * the middle tier while the drone is grouped (design batch Q9). Allocates nothing but the texts it makes on a tick, for a
 * new label or for a name a landing changed.
 */
export function collectLabels(
  st: LabelState,
  m: Marks,
  tier: Tier,
  f: Focus,
  now: number,
  width: number,
  height: number,
  inside: StageRect = EVERYWHERE,
  drawn = '',
  named: readonly number[] = NO_DRONES,
  landing: object | null = null,
  groups: ContactRows & SilentGroups = frameCache,
): void {
  const b = st.b;
  // The selected label is what shows the selection in this frame (`Focus.shown`); anything selected dims the rest.
  const selection = f.shown;
  const focused = f.selection !== null;
  if (drawn !== st.drawn) {
    st.drawn = drawn;
    st.cache.clear();
    st.numbers.clear();
  }
  if (now - st.refreshedAt >= figureClock.ms) {
    st.refreshedAt = now;
    figureClock.ticks++;
    st.cache.clear();
    st.numbers.clear();
  }
  const newLanding = landing !== null && landing !== st.landing;
  if (newLanding) {
    st.landing = landing;
    // A new scene: the measured region's label takes its cell afresh.
    st.interferenceCell = -1;
  }
  b.count = 0;
  b.alts = 0;
  b.hards = 0;
  b.obstacles = 0;
  st.dropped = 0;
  st.untracked = 0;
  st.marks = m;
  const cols = Math.max(1, Math.min(MAX_BUCKET_SIDE, Math.ceil(width / BADGE_BUCKET_PX)));
  const rows = Math.max(1, Math.min(MAX_BUCKET_SIDE, Math.ceil(height / BADGE_BUCKET_PX)));
  const cells = cols * rows;
  st.cols = cols;
  st.rows = rows;
  st.custody.fill(0, 0, cells);
  st.search.fill(0, 0, cells);
  st.idle.fill(0, 0, cells);
  st.out.fill(0, 0, cells);
  st.related.fill(0, 0, cells);
  st.bx0.fill(Infinity, 0, cells);
  st.by0.fill(Infinity, 0, cells);
  st.bx1.fill(-Infinity, 0, cells);
  st.by1.fill(-Infinity, 0, cells);

  for (let k = 0; k < m.count; k++) {
    const kind = m.kind[k];
    // Every untracked ghost is counted wherever it stands, so the one no label shows is the lens bar's (design §4.5).
    if (kind === MARK.ghost && (m.state[k] & GHOST_UNTRACKED) !== 0) st.untracked++;
    if (!m.visible[k]) continue;
    const a = m.a[k];
    const x = m.x[k];
    const y = m.y[k];
    if (x < inside.left - EDGE_PX || x > inside.right + EDGE_PX || y < inside.top - EDGE_PX || y > inside.bottom + EDGE_PX) continue;
    const selected =
      selection !== null &&
      ((kind === MARK.drone && selection.kind === 'drone' && selection.id === a) ||
        (kind === MARK.track && selection.kind === 'track' && selection.origin === a && selection.seq === m.b[k]));
    // A group's anchor draws nothing (`SymbolWriter.mark`): no obstacle, so nothing keeps clear of it and no yielding
    // instrument dims over it; its label places about the point.
    const own = kind === MARK.group ? -1 : addObstacle(b, x, y, m.cell[k], selected);
    if (kind === MARK.track) {
      const seq = m.b[k];
      const key = KEY.track + a * TRACK_ORIGIN + seq;
      // Its text under a key that carries its state, so a step shows on its frame and its age figure keeps the figures' 1 Hz; the
      // label's own key, which its remembered slot follows, is the identity's.
      const flags = m.state[k];
      const state = (flags & (TRACK_HELD | TRACK_HIGH | TRACK_SHORT)) | (isStale(m.value[k]) ? TEXT_STALE : 0);
      const textKey = key + state * TEXT_TRACK_STATE;
      const num = m.num[k];
      let text = st.cache.get(textKey);
      if (!text) {
        text = trackLabel(num, a, seq, m.value[k], (flags & TRACK_HELD) !== 0, (flags & TRACK_HIGH) !== 0, (flags & TRACK_SHORT) !== 0);
        st.cache.set(textKey, text);
        st.numbers.set(textKey, num);
      } else if (newLanding && st.numbers.get(textKey) !== num) {
        // The landed tick's name for it (Task 12e): a number from another moment never labels it; line 2's figure waits.
        text = { ...text, line1: trackName({ origin: a, seq }, num) };
        st.cache.set(textKey, text);
        st.numbers.set(textKey, num);
      }
      // At the far tier only the tracks that need the operator keep a label.
      if (tier === 'far' && text.priority < PRIORITY.alert && !selected) continue;
      const dim = focused && !selected && !trackRelated(f, a, seq);
      addFor(st, key, text, selected ? PRIORITY.selected : text.priority, x, y, own, dim);
    } else if (kind === MARK.drone) {
      // The activity is the station's in Picture and Truth (`Sim::custody_holders`, CONTACT's activity); under View as, the viewed drone's own, from
      // its query (the symbol's mark carries it).
      const activity = m.state[k];
      const key = KEY.drone + a;
      // Out of contact (M2 §9, OD22): the symbol's flags (`DRONE_SILENT`, `DRONE_GROUPED`) and its heartbeat age, s. Under
      // View as the frame holds one heard row, so none is silent.
      const flags = m.b[k];
      const silentS = (flags & DRONE_SILENT) !== 0 ? m.num[k] : null;
      // A drone the last jump named (F34, R13): labeled at every tier, high, never dimmed, until the notice clears.
      const namedDrone = named.includes(a);
      // The selected drone, and a named one, are labeled as at the near tier, so its altitude shows at every tier.
      const textTier = selected || namedDrone ? 'near' : tier;
      // The flags in the text's key, so a drone that falls silent or is heard again between the figures' refreshes reads
      // its new words on that frame; its age figure keeps their 1 Hz. The label's own key, which its slot follows, is the id's.
      const textKey = -(key + TEXT_TIER[textTier] + (selected || namedDrone ? TEXT_SELECTED : 0) + flags * TEXT_DRONE_FLAGS);
      let text = st.cache.get(textKey);
      if (text === undefined) {
        text = droneLabel(a, activity, m.value[k], textTier, silentS, (flags & DRONE_GROUPED) !== 0, (flags & DRONE_JAMMED) !== 0 ? 'jammed' : (flags & DRONE_DEAF) !== 0 ? 'deaf' : null, Number.isNaN(m.num[k]) ? null : m.num[k], (flags & DRONE_DEPENDS) !== 0, (flags & DRONE_RELAY) !== 0);
        st.cache.set(textKey, text);
      }
      // Related through the display frame's links: the station's in Picture and Truth
      // (`Sim::custody_holders`), or under View as the claims the viewed drone knows.
      const related = droneRelated(f, a);
      if (text) {
        // A silent drone's label keeps its rank when dimmed (`keepsRank`, Task 12b review), as its group's does: the alert's,
        // or a grouped drone's own (`PRIORITY.grouped`, the text's); a HANDOVER label, the other alert a drone's label can be,
        // does not.
        addFor(st, key, text, selected ? PRIORITY.selected : namedDrone ? PRIORITY.high : text.priority, x, y, own, focused && !selected && !namedDrone && !related, silentS !== null);
        continue;
      }
      // A grouped silent drone already has a label that stands for it, its group's `4 OUT`: it goes into no badge, neither
      // its count nor its box (design batch Q1). Its symbol stays an obstacle.
      if (silentS !== null && (flags & DRONE_GROUPED) !== 0) continue;
      // Left to a badge: counted in its screen bucket, whose box grows around it; an ungrouped silent drone as out, never by
      // the activity last heard.
      const cell = bucketOf(y, rows) * cols + bucketOf(x, cols);
      const state = droneState(activity);
      if (silentS !== null) st.out[cell]++;
      else if (state === 'custody' || state === 'handover') st.custody[cell]++;
      else if (state === 'idle') st.idle[cell]++;
      else st.search[cell]++;
      if (related) st.related[cell]++;
      const o = own * 4;
      st.bx0[cell] = Math.min(st.bx0[cell], own >= 0 ? b.ob[o] : x);
      st.by0[cell] = Math.min(st.by0[cell], own >= 0 ? b.ob[o + 1] : y);
      st.bx1[cell] = Math.max(st.bx1[cell], own >= 0 ? b.ob[o + 2] : x);
      st.by1[cell] = Math.max(st.by1[cell], own >= 0 ? b.ob[o + 3] : y);
    } else if (kind === MARK.jammer) {
      const key = KEY.jammer + a;
      let text = st.cache.get(key);
      if (!text) {
        text = { line1: `J${a} · ${m.value[k]} W`, line2: 'FOOTPRINT AT 250 M AGL', tone: 'truth', priority: PRIORITY.ghost };
        st.cache.set(key, text);
      }
      addFor(st, key, text, text.priority, x, y, own, false);
    } else if (kind === MARK.station) {
      // `GS`, and `MAST 90 M` beneath it while its mast is up (U12): the mark's value, the mast's height, 0 while it is down
      // and under View as (`writeSymbols`). The words with the mast are made on a figure refresh, as a drone's are; without
      // it, the state's own (`stationLabel(null)`).
      const mast = m.value[k];
      let text = mast > 0 ? st.cache.get(KEY.station + mast) : st.station;
      if (!text) {
        text = stationLabel(mast);
        st.cache.set(KEY.station + mast, text);
      }
      addFor(st, KEY.station, text, text.priority, x, y, own, focused);
    } else if (kind === MARK.ghost) {
      // A truth ghost. Tracked, it leaves the far tier to the operator picture's alerts; untracked (no operator track holds
      // its vehicle), it keeps its label there, just below a selected or HIGH label (design §4.5).
      const untracked = (m.state[k] & GHOST_UNTRACKED) !== 0;
      if (tier === 'far' && !untracked) continue;
      const key = KEY.ghost + a;
      const textKey = key + (untracked ? TEXT_UNTRACKED : 0);
      let text = st.cache.get(textKey);
      if (!text) {
        text = ghostLabel(a, untracked);
        st.cache.set(textKey, text);
      }
      // Never dimmed: a ghost's name keeps the evaluator's ink at full strength whatever is selected (design §4.5; D3).
      addFor(st, key, text, text.priority, x, y, own, false);
    } else if (kind === MARK.droneGhost) {
      // Truth's drone ghost (U1), the drone's id in `a`: `D37` over `TRUE POSITION`, by a tracked vehicle ghost's tier rule,
      // leaving the far tier to the operator picture's alerts. Under a key range of its own (`KEY.droneGhost`): never a
      // vehicle ghost's (`KEY.ghost`), nor the drone's own label's (`KEY.drone`, its `LAST 0:42`), so no two labels share a
      // remembered slot or a cached text. At `PRIORITY.ghost`: no hidden alert (`countsHidden`), never counted among the
      // untracked vehicles (`untracked`). Never dimmed, as a vehicle ghost's name; a click on it selects nothing (`labelTarget`).
      // It follows its drone's label rule (design batch Q9): none at the middle tier while the drone is grouped (the mark's
      // `b`, `DRONE_GROUPED`), where its group's `4 OUT` stands for it as it does for the drone's own label.
      // The selected drone's ghost is labeled at every tier, with its true height above the ground (the mark's `value`),
      // at the selection's rank: the figure the station's own label for the drone cannot know. Its words under a key of
      // their own, so the plain label's are never served for it; the figure keeps the figures' 1 Hz.
      const picked = selection !== null && selection.kind === 'drone' && selection.id === a;
      if (!picked && (tier === 'far' || (tier === 'mid' && (m.b[k] & DRONE_GROUPED) !== 0))) continue;
      const key = KEY.droneGhost + a;
      const textKey = picked ? -(key + TEXT_SELECTED) : key;
      let text = st.cache.get(textKey);
      if (!text) {
        text = droneGhostLabel(a, picked ? m.value[k] : null);
        st.cache.set(textKey, text);
      }
      addFor(st, key, text, text.priority, x, y, own, false);
    } else if (kind === MARK.lost) {
      // A lost track's square (ruling 4), its number in `a` and its last measured tick in `value`: an alert, labeled at
      // every tier and never dimmed. Only the operator's lenses draw it (`writeSymbols`).
      const key = KEY.lost + a;
      let text = st.cache.get(key);
      if (!text) {
        text = lostLabel(a, m.value[k], st.hz);
        st.cache.set(key, text);
      }
      addFor(st, key, text, text.priority, x, y, own, false);
    } else if (kind === MARK.group) {
      // An out-of-contact group's label (M2 §9, U4), its label in `a`, its size in `b` and its newest heartbeat age in
      // `value`: `4 OUT` over `LAST 0:42` at the alert priority at every tier, so one left out counts as a hidden alert
      // (`countsHidden`); its words dimmed while a selection relates to none of its drones (`groupRelated`, the outlines'
      // rule), its rank kept (no `DIMMED_PENALTY`, design batch Q3), so the only name its drones have keeps the cover pass. Its key
      // is the group's label, so a count or an age that changes between the figures' refreshes waits for the next, as a
      // badge's does (spec §9 rule 7). A click on it selects nothing (`labelTarget`).
      const key = KEY.group + a;
      let text = st.cache.get(key);
      if (!text) {
        text = groupLabel(m.b[k], m.value[k]);
        st.cache.set(key, text);
      }
      let g = 0;
      while (g < groups.groups && groups.groupLabel[g] !== a) g++;
      const i = addFor(st, key, text, text.priority, x, y, own, focused && !groupRelated(groups, f, g < groups.groups ? g : -1), true);
      // It never covers its own members, and may stand by any on the stage, Task 12c's first (the mark's `num`; Task 16).
      if (i >= 0 && g < groups.groups) addGroupMembers(st, m, i, g, groups, inside, selection, m.num[k]);
    }
  }

  // The stage chrome sits over the labels: keep them out from under it, alerts too (`b.chrome`).
  const symbols = b.obstacles;
  for (let c = 0; c < st.chromeCount && b.obstacles < MAX_OBSTACLES; c++) {
    const o = b.obstacles++ * 4;
    for (let j = 0; j < 4; j++) b.ob[o + j] = st.chrome[c * 4 + j];
  }
  b.chrome = b.obstacles - symbols;

  // One badge per bucket of enough drones, beside the box around them. Its key is the bucket, not
  // the counts, so a count that changes between ticks waits for the next one like any figure.
  for (let cell = 0; cell < cells; cell++) {
    const custody = st.custody[cell];
    const search = st.search[cell];
    const idle = st.idle[cell];
    const out = st.out[cell];
    if (custody + search + idle + out < BADGE_MIN) continue;
    const key = KEY.badge + cell;
    const textKey = key + TEXT_TIER[tier];
    let text = st.cache.get(textKey);
    if (!text) {
      text = { line1: badgeText(custody, search, idle, out), line2: '', tone: 'plain', priority: PRIORITY.search };
      st.cache.set(textKey, text);
    }
    const x0 = st.bx0[cell];
    const y0 = st.by0[cell];
    const x1 = st.bx1[cell];
    const y1 = st.by1[cell];
    add(st, key, text, text.priority, (x0 + x1) / 2, (y0 + y1) / 2, x0, y0, x1, y1, -1, focused && st.related[cell] === 0);
  }
}

/** An area's label as the layer keeps it between the stage's lists (`addAreaLabels`): its text, anchors and rank's inputs. */
interface AreaLabel {
  /** Its name and priority (`Highway corridor · P2`), as the stage gives them; its label adds the drones inside (`areaLabelText`). */
  text: string;
  /** Its vertex mean on the ground, three.js axes. */
  x: number;
  y: number;
  z: number;
  pending: boolean;
  weight: number;
  polygon: AreaAnchor['polygon'];
  corners: Float32Array;
  along: Float32Array;
  /** The drones inside it this frame. */
  inside: number;
}

/** Most corners of one area's outline the layer reads on screen; an edge from a corner past it offers no point. */
const MAX_AREA_CORNERS = 256;
/**
 * The slots on each side of a point along an area's outline (OD42 1), the near slot and the far one behind it: above,
 * below, right, left. Beside a level edge a point offers above and below, with an upright leader from a far place; beside
 * an upright one, right and left, with a level leader. So the label stands just inside or just outside the outline, and a
 * leader meets it across, never along it.
 */
export const SIDE_ABOVE = (1 << 2) | (1 << 6);
export const SIDE_BELOW = (1 << 3) | (1 << 7);
export const SIDE_RIGHT = (1 << 0) | (1 << 4);
export const SIDE_LEFT = (1 << 1) | (1 << 5);

/**
 * The out-of-contact group labels' share of the other anchors (`MAX_ALTS`): half. They are offered first, in `collectLabels`,
 * so the areas' and the grid's, offered after them, keep at least the 1024 they had before a group label offered any: whatever
 * the group labels leave, the whole `MAX_ALTS` with none on the stage (Task 16).
 */
const GROUP_ALTS = MAX_ALTS >> 1;
/** The anchors a member's box gives a group label: its four sides (`addGroupMembers`). */
const MEMBER_SIDES = 4;

/** Whether member mark `j` comes before member mark `k` as a group label's anchor: Task 12c's member (`first`), then the higher on the screen, then the lower id. */
function memberBefore(m: Marks, j: number, k: number, first: number): boolean {
  const jFirst = m.a[j] === first;
  if (jFirst !== (m.a[k] === first)) return jFirst;
  return m.y[j] !== m.y[k] ? m.y[j] < m.y[k] : m.a[j] < m.a[k];
}

/**
 * The members of the out-of-contact group label `i`, display group `g` of `groups` (Task 16; the Step 6 design review's STOP 2):
 * each drone mark drawn whose drone the station does not hear (`DRONE_SILENT`) and whose fleet row is in group `g`.
 * - Each one's cell box (`cellBoxInto`: its frame, NE badge and halo, the ring's while it is selected) is a hard obstacle for
 *   the label (`LabelBuffers.hardCount`), kept clear in both passes, the cover pass's too, wherever the member stands: the
 *   label may cover a non-member's symbol as an alert does, never a member's.
 * - Each one on the visible stage (`inside`) is an other anchor: Task 12c's member first (`first`, the one the symbol layer
 *   lifted the label's anchor above, 0 for none), then the rest by screen top, ties by id, whatever the marks' order. A
 *   member's box gives four points, one on each side's edge, rounded outward to a whole px so that a leader ends on the
 *   edge and never inside the box, each allowing that side's slots: right, left, above and below (`SIDE_RIGHT` to
 *   `SIDE_BELOW`), the solver's own order. The solver tries every point's near slot, member by member, then their far
 *   slots with a leader (`placeAt`), all before any cover pass; so with no place by its own anchor the label stands beside a
 *   member rather than over one, and with none anywhere it hides, a hidden alert (`countsHidden`).
 * At most `MAX_LABEL_ALTS / 4` members are anchors, within the group labels' share (`GROUP_ALTS`). Allocates nothing.
 */
function addGroupMembers(st: LabelState, m: Marks, i: number, g: number, groups: ContactRows & SilentGroups, inside: StageRect, selection: Selection | null, first: number): void {
  const b = st.b;
  const order = st.memberMark;
  const boxOf = st.memberBox;
  let n = 0;
  b.hardStart[i] = b.hards;
  for (let k = 0; k < m.count; k++) {
    if (m.kind[k] !== MARK.drone || !m.visible[k] || (m.b[k] & DRONE_SILENT) === 0 || b.hards >= MAX_HARD) continue;
    const id = m.a[k];
    const row = findFleet(groups.fleet, groups.fleetCount, id);
    if (row < 0 || groups.rowGroupIndex[row] !== g) continue;
    const box = b.hards++;
    cellBoxInto(b.hard, box * 4, m.x[k], m.y[k], m.cell[k], selection !== null && selection.kind === 'drone' && selection.id === id);
    const x = m.x[k];
    const y = m.y[k];
    if (x < inside.left || x > inside.right || y < inside.top || y > inside.bottom) continue;
    let j = n++;
    for (; j > 0 && memberBefore(m, k, order[j - 1], first); j--) {
      order[j] = order[j - 1];
      boxOf[j] = boxOf[j - 1];
    }
    order[j] = k;
    boxOf[j] = box;
  }
  b.hardCount[i] = b.hards - b.hardStart[i];
  const offered = Math.min(n, Math.floor(MAX_LABEL_ALTS / MEMBER_SIDES), Math.floor(Math.max(0, GROUP_ALTS - b.alts) / MEMBER_SIDES));
  if (offered === 0) return;
  b.altStart[i] = b.alts;
  b.altCount[i] = MEMBER_SIDES * offered;
  for (let c = 0; c < offered; c++) {
    const o = boxOf[c] * 4;
    const x = m.x[order[c]];
    const y = m.y[order[c]];
    const a = b.alts;
    b.altX[a] = Math.ceil(b.hard[o + 2]);
    b.altY[a] = y;
    b.altMask[a] = SIDE_RIGHT;
    b.altX[a + 1] = Math.floor(b.hard[o]);
    b.altY[a + 1] = y;
    b.altMask[a + 1] = SIDE_LEFT;
    b.altX[a + 2] = x;
    b.altY[a + 2] = Math.floor(b.hard[o + 1]);
    b.altMask[a + 2] = SIDE_ABOVE;
    b.altX[a + 3] = x;
    b.altY[a + 3] = Math.ceil(b.hard[o + 3]);
    b.altMask[a + 3] = SIDE_BELOW;
    b.alts += MEMBER_SIDES;
  }
}

/** Whether area `a`, the `j`th, ranks before area `b`, the `k`th: more drones inside, then P1 above P2, then the stage's order (OD42 1). */
function areaBefore(a: AreaLabel, j: number, b: AreaLabel, k: number): boolean {
  return a.inside !== b.inside ? a.inside > b.inside : a.weight !== b.weight ? a.weight > b.weight : j < k;
}

/**
 * The priority an applied area's label is placed at, ranked `rank` (0 first) of `count` (OD42 1): `PRIORITY.area` for the
 * first, then a step down for each, all above a searching drone's (`PRIORITY.search`), so the area with the fewest drones
 * inside gives way first and none outranks a held track or drone; never near an alert's (`COVER_PRIORITY`), so none covers
 * a symbol. A pending area keeps its own rank (`PRIORITY.areaPending`). The step is a power of two, at most half of 1 over
 * the count, so every rank is a float32 the solver holds exactly and the last stays above `PRIORITY.area - 0.5`.
 */
export function areaPriority(rank: number, count: number): number {
  return PRIORITY.area - rank / 2 ** Math.ceil(Math.log2(2 * Math.max(1, count)));
}

/** Scratch: a slot's top-left corner (`slotCorner`). */
const slotAt = new Float64Array(2);

/**
 * Whether the box (x0, y0)–(x1, y1) of area `k`'s label, standing by its point (px, py), stands in a neighbour (`standsIn`):
 * another area's outline, wholly in front of the camera, holds the box's centre or a corner but not the point.
 */
function inNeighbour(st: LabelState, k: number, x0: number, y0: number, x1: number, y1: number, px: number, py: number): boolean {
  const box = st.outlineBox;
  for (let j = 0; j < st.areas.length; j++) {
    const o = j * 4;
    if (j === k || st.outlineShown[j] === 0 || x1 <= box[o] || x0 >= box[o + 2] || y1 <= box[o + 1] || y0 >= box[o + 3]) continue;
    const from = st.outlineStart[j];
    if (standsIn(st.outline, from, st.outlineStart[j + 1] - from, x0, y0, x1, y1, px, py)) return true;
  }
  return false;
}

/**
 * Of the slots in `mask` about the point (px, py), those label `i` of area `k` may take (Task 12b review I1): none whose box
 * stands in a neighbour (`inNeighbour`), and with `inside`, none whose box does not lie wholly inside its own outline
 * (`boxInside`), which then must stand wholly in front of the camera. 0 for a NaN point. Allocates nothing.
 */
function allowedSlots(st: LabelState, k: number, i: number, px: number, py: number, mask: number, inside: boolean): number {
  if (Number.isNaN(px) || Number.isNaN(py)) return 0;
  const w = st.b.w[i];
  const h = st.b.h[i];
  const from = st.outlineStart[k];
  const count = st.outlineStart[k + 1] - from;
  let allowed = 0;
  for (let s = 0; s < SLOTS; s++) {
    if ((mask & (1 << s)) === 0) continue;
    slotCorner(px, py, px, py, px, py, w, h, s, slotAt);
    const x0 = slotAt[0];
    const y0 = slotAt[1];
    if (inside && (st.outlineShown[k] === 0 || !boxInside(st.outline, from, count, x0, y0, x0 + w, y0 + h))) continue;
    if (inNeighbour(st, k, x0, y0, x0 + w, y0 + h, px, py)) continue;
    allowed |= 1 << s;
  }
  return allowed;
}

/**
 * Add the labels of the mission areas the stage draws (`anchors`, published by `Areas`), each at its area's vertex mean as
 * `camera` sees it now, and, where that has no room, at the points along its own outline (`alongOutline`; OD42 1), just
 * inside it where its whole box fits inside and else just outside (`SIDE_ABOVE` to `SIDE_LEFT`), a leader across to the
 * outline from a far place. No place, the vertex mean's included, stands in a neighbour: a box whose centre or corner lies
 * inside another area that does not also hold the label's own point is refused (`allowedSlots`; Task 12b review I1). Ranked
 * among themselves by the drones of `fleet` (the display frame's, as the Areas list counts them) inside each, then P1 above
 * P2, then the stage's order (`areaPriority`). An area none of whose anchors is on the stage gets no label. Each label reads
 * its name, its priority and its figure in `figures` (`areaLabelText`, OD43: `Highway corridor · P2 · 44`): the drones inside
 * as the one owner read them for the label and the Areas list both (`stepAreaFigures`, in `anchors`' order; Task 12d fix I1),
 * its text made again only when they have a new version, or the list is new, never per frame and never from the frame read
 * now; the rank, the outlines and the points on screen are read each frame, allocating nothing. A figure that changes keeps
 * the label's remembered place while the place stays free and allowed; one more digit widens the box by one figure's width,
 * away from the point it stands by (centred across for a place above or below), and the place is tried again at that width.
 */
export function addAreaLabels(
  st: LabelState,
  anchors: AreaAnchor[],
  camera: THREE.Camera,
  width: number,
  height: number,
  fleet: { fleet: Float32Array; fleetCount: number },
  figures: Pick<AreaFigures, 'counts' | 'version'>,
): void {
  if (anchors !== st.areaSource) {
    // Each area's words are cached under its place in the list: a new list makes them all again at once, never another's.
    for (let k = Math.max(st.areas.length, anchors.length) - 1; k >= 0; k--) st.cache.delete(KEY.area + k);
    st.areaSource = anchors;
    st.areas = anchors.map((a) => ({
      text: a.text,
      x: a.e,
      y: a.u,
      z: -a.n,
      pending: a.pending,
      weight: a.weight,
      polygon: a.polygon,
      corners: a.corners,
      along: a.along,
      inside: 0,
    }));
    st.outlineStart = new Int32Array(anchors.length + 1);
    for (let k = 0; k < anchors.length; k++) st.outlineStart[k + 1] = st.outlineStart[k] + Math.min(anchors[k].corners.length / 3, MAX_AREA_CORNERS);
    st.outline = new Float64Array(st.outlineStart[anchors.length] * 3);
    st.outlineShown = new Uint8Array(anchors.length);
    st.outlineBox = new Float64Array(anchors.length * 4);
  }
  const count = st.areas.length;
  // New figures: every area's words made again from them (`figures`), on this frame and no other.
  if (figures.version !== st.areaVersion) {
    for (let k = count - 1; k >= 0; k--) st.cache.delete(KEY.area + k);
    st.areaVersion = figures.version;
  }
  for (let k = 0; k < count; k++) st.areas[k].inside = dronesInside(st.areas[k].polygon, fleet.fleet, fleet.fleetCount);
  // Every outline's corners on the stage, px, each with whether it stands in front of the camera, and the box round them.
  const corner = st.outline;
  for (let k = 0; k < count; k++) {
    const area = st.areas[k];
    const from = st.outlineStart[k];
    const corners = st.outlineStart[k + 1] - from;
    let front = corners >= 3;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let q = 0; q < corners; q++) {
      const c = st.v.set(area.corners[q * 3], area.corners[q * 3 + 1], area.corners[q * 3 + 2]).project(camera);
      const o = (from + q) * 3;
      corner[o] = ((c.x + 1) / 2) * width;
      corner[o + 1] = ((1 - c.y) / 2) * height;
      corner[o + 2] = Math.abs(c.z) <= 1 ? 1 : 0;
      front &&= corner[o + 2] === 1;
      x0 = Math.min(x0, corner[o]);
      y0 = Math.min(y0, corner[o + 1]);
      x1 = Math.max(x1, corner[o]);
      y1 = Math.max(y1, corner[o + 1]);
    }
    st.outlineShown[k] = front ? 1 : 0;
    st.outlineBox[k * 4] = x0;
    st.outlineBox[k * 4 + 1] = y0;
    st.outlineBox[k * 4 + 2] = x1;
    st.outlineBox[k * 4 + 3] = y1;
  }
  const b = st.b;
  const alt = st.areaAlt;
  for (let k = 0; k < count; k++) {
    const area = st.areas[k];
    let rank = 0;
    for (let j = 0; j < count; j++) if (j !== k && areaBefore(st.areas[j], j, area, k)) rank++;
    // Its vertex mean, NaN off the stage, where it never places.
    const v = st.v.set(area.x, area.y, area.z).project(camera);
    const shown = Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && Math.abs(v.z) <= 1;
    const x = shown ? ((v.x + 1) / 2) * width : NaN;
    const y = shown ? ((1 - v.y) / 2) * height : NaN;
    const first = st.outlineStart[k];
    const corners = st.outlineStart[k + 1] - first;
    // The points along it, each on the stage or NaN, so each keeps its place in the list (the label's remembered anchor);
    // each with the side of its edge that lies inside the outline and the side outside.
    const points = Math.min(area.along.length / 4, MAX_LABEL_ALTS >> 1);
    let usable = 0;
    for (let t = 0; t < points; t++) {
      const o = t * 4;
      const edge = area.along[o + 3];
      const from = (first + edge) * 3;
      const to = (first + ((edge + 1) % corners)) * 3;
      const p = st.v.set(area.along[o], area.along[o + 1], area.along[o + 2]).project(camera);
      const ok = Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1 && edge < corners && corner[from + 2] === 1 && corner[to + 2] === 1;
      const px = ok ? ((p.x + 1) / 2) * width : NaN;
      const py = ok ? ((1 - p.y) / 2) * height : NaN;
      // Level when its edge runs more across the stage than up it: then above and below, else right and left. Which side
      // of the edge is inside, read a pixel off it there; whether a place there counts as inside is the box's (below).
      const level = Math.abs(corner[to] - corner[from]) >= Math.abs(corner[to + 1] - corner[from + 1]);
      const firstInside = level ? evenOdd(corner, first, corners, px, py - 1) : evenOdd(corner, first, corners, px + 1, py);
      alt[o] = px;
      alt[o + 1] = py;
      alt[o + 2] = level ? (firstInside ? SIDE_ABOVE : SIDE_BELOW) : firstInside ? SIDE_RIGHT : SIDE_LEFT;
      alt[o + 3] = level ? (firstInside ? SIDE_BELOW : SIDE_ABOVE) : firstInside ? SIDE_LEFT : SIDE_RIGHT;
      if (ok) usable++;
    }
    if (!shown && usable === 0) continue;
    // Its words with the drones inside (OD43), the figure the Areas list shows for it (`figures`, Task 12d fix I1): made when the
    // figures have a new version, at the owner's tick or at once for a new list, lens, landing or View-as answer (none yet before
    // it, its name alone: Task 12e), never from this frame's count,
    // so the label and its row change on the same frame (D4). Its key is its label's, so its remembered place holds.
    const key = KEY.area + k;
    let text = st.cache.get(key);
    if (!text) {
      text = areaLabelText(area.text, figures.counts[k], area.pending);
      st.cache.set(key, text);
    }
    const i = add(st, key, text, area.pending ? PRIORITY.areaPending : areaPriority(rank, count), x, y, x, y, x, y, -1);
    if (i < 0) continue;
    // The vertex mean's slots, none in a neighbour.
    b.ownMask[i] = allowedSlots(st, k, i, x, y, EVERY_SLOT, false);
    // Every point's inside, in order, then every point's outside: the solver tries each anchor's near slots in turn, then their
    // far slots, so the label stands wholly inside its outline wherever it can, and just outside only where it cannot. A
    // place whose box would straddle the outline counts as neither, and none stands in a neighbour.
    const offered = Math.min(points, (MAX_ALTS - b.alts) >> 1);
    b.altStart[i] = b.alts;
    b.altCount[i] = 2 * offered;
    for (let side = 0; side < 2; side++) {
      for (let t = 0; t < offered; t++) {
        const px = alt[t * 4];
        const py = alt[t * 4 + 1];
        b.altX[b.alts] = px;
        b.altY[b.alts] = py;
        b.altMask[b.alts] = allowedSlots(st, k, i, px, py, alt[t * 4 + 2 + side], side === 0);
        st.altSides[b.alts] = alt[t * 4 + 2 + side];
        b.alts++;
      }
    }
  }
}

/** The exercise boundary's label and where it stands, three.js axes: over the tile's north-west corner. */
export interface BoundaryAnchor {
  label: LabelText;
  x: number;
  y: number;
  z: number;
}

/**
 * Add the exercise boundary's label (design §4.4 F15) at its north-west corner as `camera` sees it, where the corner is on
 * the stage: at the lowest priority, so it is placed after every other label and hides first; never dimmed, being the
 * map's structure, as an area's label is. Its first place is right of the corner, along the north edge.
 */
export function addBoundaryLabel(st: LabelState, anchor: BoundaryAnchor, camera: THREE.Camera, width: number, height: number): void {
  const v = st.v.set(anchor.x, anchor.y, anchor.z).project(camera);
  if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || Math.abs(v.z) > 1) return;
  // Two numbers, not an array: this runs every frame, and allocates nothing.
  const x = ((v.x + 1) / 2) * width;
  const y = ((1 - v.y) / 2) * height;
  add(st, KEY.boundary, anchor.label, anchor.label.priority, x, y, x, y, x, y, -1);
}

/** The measured region's one label (M2 §6.5, §9), at the area's priority: placed with the map's structure, under the alerts. */
const INTERFERENCE_LABEL: LabelText = { line1: 'Interference (measured)', line2: '', tone: 'plain', priority: PRIORITY.area };

/** Scratch: a raised cell's centre on the stage, px (`cellOnStage`). */
const cellAt = new Float64Array(2);

/** Whether `cell`'s centre, `LIFT_M` over the ground, stands inside the visible stage `inside` as `camera` sees it; if so, where, into `cellAt`. */
function cellOnStage(st: LabelState, cell: number, grid: SearchGrid, ground: (e: number, n: number) => number, camera: THREE.Camera, width: number, height: number, inside: StageRect): boolean {
  const e = ((cell % grid.cols) + 0.5) * grid.cell_m;
  const n = (Math.floor(cell / grid.cols) + 0.5) * grid.cell_m;
  const v = st.v.set(e, ground(e, n) + LIFT_M, -n).project(camera);
  if (Math.abs(v.z) > 1) return false;
  cellAt[0] = ((v.x + 1) / 2) * width;
  cellAt[1] = ((1 - v.y) / 2) * height;
  return cellAt[0] >= inside.left && cellAt[0] <= inside.right && cellAt[1] >= inside.top && cellAt[1] <= inside.bottom;
}

/**
 * Add the measured region's label, `clusters` being the raised cells' clusters, largest first, each nearest its centroid
 * first (`interferenceClusters`): anchored at the centre of the first cell `camera` shows inside the visible stage `inside`,
 * `LIFT_M` over the ground (`ground`, m), so on the largest cluster while any of its cells is on the stage, else on the
 * next cluster with one, and none when no raised cell is. That cluster's other cells on the stage, in the same order, are
 * its other anchors (`altCount`, at most `MAX_LABEL_ALTS` within the frame's `MAX_ALTS`), as an area's points along its
 * outline are: where its first cell has no room, among the drones a source degrades, it stands by another cell of the same
 * cluster, never by another cluster's. The cell it stood by when last placed (`interferenceCell`) comes first, in its slot
 * then, while that cell is in this cluster and on the stage, so a new picture or a camera move that reorders the cells moves
 * the label only when its cell or its cluster changes (main spec §9 rules 7 and 8). Allocates nothing.
 */
export function addInterferenceLabel(st: LabelState, clusters: readonly (readonly number[])[], grid: SearchGrid, ground: (e: number, n: number) => number, camera: THREE.Camera, width: number, height: number, inside: StageRect): void {
  const b = st.b;
  const kept = st.interferenceCell;
  for (let c = 0; c < clusters.length; c++) {
    const cells = clusters[c];
    // Projected here, its place is in `cellAt` for the pass below to take first.
    const first = kept >= 0 && cells.includes(kept) && cellOnStage(st, kept, grid, ground, camera, width, height, inside) ? kept : -1;
    let i = -1;
    for (let k = first >= 0 ? -1 : 0; k < cells.length; k++) {
      const cell = k < 0 ? first : cells[k];
      if (k >= 0 && (cell === first || !cellOnStage(st, cell, grid, ground, camera, width, height, inside))) continue;
      const x = cellAt[0];
      const y = cellAt[1];
      if (i < 0) {
        i = add(st, KEY.interference, INTERFERENCE_LABEL, INTERFERENCE_LABEL.priority, x, y, x, y, x, y, -1);
        if (i < 0) return;
        b.altStart[i] = b.alts;
        st.interferenceAnchors[0] = cell;
        continue;
      }
      if (b.altCount[i] >= MAX_LABEL_ALTS || b.alts >= MAX_ALTS) break;
      b.altX[b.alts] = x;
      b.altY[b.alts] = y;
      b.altMask[b.alts] = EVERY_SLOT;
      b.alts++;
      b.altCount[i]++;
      st.interferenceAnchors[b.altCount[i]] = cell;
    }
    if (i < 0) continue;
    // The solver's memory names an anchor by its place in last frame's order: by the kept cell, now its own anchor, its slot
    // alone; without that cell, no place.
    b.prev[i] = first >= 0 && b.prev[i] >= 0 ? b.prev[i] % SLOTS : -1;
    return;
  }
}

/** One MGRS grid line as the label layer places its figure (`gridLabels`). */
interface GridLabelLine {
  /** `KEY.grid` and the line's UTM easting, or its northing plus `GRID_NORTHING`: its remembered slot follows the line. */
  key: number;
  text: LabelText;
  /** Its axis: an easting (`e`, a line running north) or a northing (`n`): its figures keep to one edge pair (Q18). */
  axis: 'e' | 'n';
  /** The line as the map draws it: its samples on the ground, three.js axes (`gridSamples`). */
  pts: Float32Array;
}

/** A step's grid lines as the label layer places their figures, made the first time the step is shown. */
export interface GridLabels {
  lines: GridLabelLine[];
  /** The highest sample less the lowest, m: the most a tilt can carry a line off the straight line between its ends. */
  relief: number;
  /** Scratch: one line's samples on the screen, (x, y) px each, room for the longest. */
  xy: Float64Array;
}

/** The figures of the grid's lines every `step` m on `tile` (`gridLines`), with `gridLabelText`'s words, and each line's samples. */
export function gridLabels(tile: TerrainHeader, heights: Uint16Array, frame: UtmFrame, step: number): GridLabels {
  const { e, n } = gridLines(tile, frame, step);
  const line =
    (axis: 'e' | 'n') =>
    (l: GridLine): GridLabelLine => ({
      key: KEY.grid + (axis === 'n' ? GRID_NORTHING : 0) + l.utm,
      text: gridLabelText(gridFigure(l.utm, step)),
      axis,
      pts: gridSamples(tile, heights, axis, l.at),
    });
  const lines = [...e.map(line('e')), ...n.map(line('n'))];
  let [lo, hi, longest] = [Infinity, -Infinity, 0];
  for (const l of lines) {
    for (let k = 1; k < l.pts.length; k += 3) {
      lo = Math.min(lo, l.pts[k]);
      hi = Math.max(hi, l.pts[k]);
    }
    longest = Math.max(longest, l.pts.length / 3);
  }
  return { lines, relief: lines.length > 0 ? hi - lo : 0, xy: new Float64Array(longest * 2) };
}

/** The camera's projection times its view, made once a frame for the grid's points (`addGridLabels`). */
const gridMatrix = new THREE.Matrix4();
/** Scratch: where a grid figure's centre stands, and the edge it stands at (`gridFigureAt`, `gridFigureFrom`). */
const gridAt: { x: number; y: number; edge: GridEdge } = { x: 0, y: 0, edge: 'top' };
/** Scratch: the anchor a grid figure's one slot stands off (`gridAnchorInto`), px. */
const gridAnchor = new Float64Array(2);
/** Scratch: a point on the ground and the points a kilometre north and east of it, on the screen, px: each axis's direction. */
const gridDir = new Float64Array(6);
/** The near slots, as a mask: the four that stand a slot's gap off the anchor. */
const NEAR_SLOTS = (1 << FAR_SLOT) - 1;
/**
 * The slot that centres a figure on its line, as a mask, by the edge it stands at: the near half of the side it stands on,
 * below the anchor from the top, above it from the bottom, right of it from the left, left of it from the right.
 */
const INTO: Readonly<Record<GridEdge, number>> = {
  top: SIDE_BELOW & NEAR_SLOTS,
  bottom: SIDE_ABOVE & NEAR_SLOTS,
  left: SIDE_RIGHT & NEAR_SLOTS,
  right: SIDE_LEFT & NEAR_SLOTS,
};

/**
 * The anchor whose slot `INTO[at.edge]` centres a figure on `at`, its centre: `back` px from it toward the edge it stands
 * at (a slot's gap and half the figure across that edge), into `gridAnchor`.
 */
function gridAnchorInto(at: { x: number; y: number; edge: GridEdge }, back: number): void {
  gridAnchor[0] = at.edge === 'left' ? at.x - back : at.edge === 'right' ? at.x + back : at.x;
  gridAnchor[1] = at.edge === 'top' ? at.y - back : at.edge === 'bottom' ? at.y + back : at.y;
}

/** Point (x, y, z), three.js axes, on a `width × height` stage through `m`, a camera's projection times its view, px, into `out` at `o`. */
function screenInto(m: THREE.Matrix4Tuple, x: number, y: number, z: number, width: number, height: number, out: Float64Array, o: number): void {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  out[o] = (((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2) * width;
  out[o + 1] = ((1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2) * height;
}

/**
 * Add the MGRS grid's figures (design §4.4 F16; D3; E7; Q18): each line of `grid` labelled where it comes into the visible
 * stage `inside` as `camera`, the map's, draws it, the figure centred on its line (`gridFigureAt`), its near side
 * `GRID_LABEL_INSET_PX` and a slot's gap in. Each axis keeps to the edge pair its lines cross nearest to a right angle
 * (`gridUprightAxis`), so no edge carries both axes: north up, the eastings along the top and the northings down the left;
 * a line that comes in by neither edge of its pair has no figure. The figure takes the one slot that centres it there
 * (`INTO`, `LabelBuffers.ownMask`); that place taken, the one that centres it at its pair's other edge, where its line comes
 * in there too (an other anchor, `gridFigureFrom`; Task 12c review I1); else it hides. Seen straight down, a line draped
 * over any ground is drawn straight between its ends, and those two are all it reads; tilted, a line rides over the ridges
 * it crosses, so its samples are read and the figure stands on the line as drawn (Review Focus 3). At the grid's priority,
 * the lowest: placed after every other label, so it displaces none and hides first; never dimmed, being the map's
 * structure, as the boundary's label is. Allocates nothing.
 */
export function addGridLabels(st: LabelState, grid: GridLabels, camera: THREE.Camera, width: number, height: number, inside: StageRect): void {
  if (grid.lines.length === 0) return;
  const m = gridMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
  // How far a meter of height moves a point on the screen, px: nothing on a map seen straight down.
  const hx = (m[4] * width) / 2;
  const hy = (m[5] * height) / 2;
  const tilted = Math.sqrt(hx * hx + hy * hy) * grid.relief >= 0.5;
  // Each axis's direction on the screen: an easting runs north (three.js −z), a northing east (+x).
  const o = grid.lines[0].pts;
  screenInto(m, o[0], o[1], o[2], width, height, gridDir, 0);
  screenInto(m, o[0], o[1], o[2] - 1000, width, height, gridDir, 2);
  screenInto(m, o[0] + 1000, o[1], o[2], width, height, gridDir, 4);
  const upright = gridUprightAxis(gridDir[2] - gridDir[0], gridDir[3] - gridDir[1], gridDir[4] - gridDir[0], gridDir[5] - gridDir[1]);
  const xy = grid.xy;
  for (let k = 0; k < grid.lines.length; k++) {
    const line = grid.lines[k];
    const p = line.pts;
    const tb = line.axis === upright;
    // From the figure's centre back to the anchor its slot stands off: a slot's gap and half the figure, across the edge.
    const back = NEAR_GAP_PX + (tb ? labelHeight(line.text) : labelWidth(st, line.text)) / 2;
    let count = p.length / 3;
    if (tilted) {
      for (let s = 0; s < count; s++) screenInto(m, p[s * 3], p[s * 3 + 1], p[s * 3 + 2], width, height, xy, s * 2);
    } else {
      const last = (count - 1) * 3;
      screenInto(m, p[0], p[1], p[2], width, height, xy, 0);
      screenInto(m, p[last], p[last + 1], p[last + 2], width, height, xy, 2);
      count = 2;
    }
    const pair = tb ? 'tb' : 'lr';
    const depth = GRID_LABEL_INSET_PX + back;
    if (!gridFigureAt(xy, count, inside, pair, depth, gridAt)) continue;
    const first = gridAt.edge;
    gridAnchorInto(gridAt, back);
    const ax = gridAnchor[0];
    const ay = gridAnchor[1];
    const i = add(st, line.key, line.text, PRIORITY.grid, ax, ay, ax, ay, ax, ay, -1);
    if (i < 0) continue;
    const b = st.b;
    b.ownMask[i] = INTO[first];
    // Its pair's other edge, where the line comes in there too: one other place, centred on the line, should the first be
    // taken (Task 12c review I1). A figure already at the other edge (its line not in by the first) has none.
    const other = GRID_PAIR_EDGES[pair][1];
    if (first === other || b.alts >= MAX_ALTS || !gridFigureFrom(xy, count, inside, other, depth, gridAt)) continue;
    gridAnchorInto(gridAt, back);
    b.altStart[i] = b.alts;
    b.altCount[i] = 1;
    b.altX[b.alts] = gridAnchor[0];
    b.altY[b.alts] = gridAnchor[1];
    b.altMask[b.alts] = INTO[other];
    b.alts++;
  }
}

/**
 * A switch for the browser tests (`window.__skeinLabelSwitches`), never turned in the app: `cover`
 * off keeps alerts from covering symbols (`COVER_PRIORITY`), so the readability suite can measure
 * how many would hide without it.
 */
export const labelSwitches = { cover: true };

/**
 * Place this frame's labels, inside the visible stage (`inside`) when given, and remember each placed label's slot by key
 * for the next frame, and the cell the measured region's label stands by (`interferenceCell`).
 */
export function placeLabels(st: LabelState, width: number, height: number, inside?: StageRect): void {
  const b = st.b;
  solveLabels(b, width, height, labelSwitches.cover, inside);
  st.interferenceCell = -1;
  for (let i = 0; i < b.count; i++) {
    if (b.slot[i] < 0) continue;
    st.memory.remember(st.keys[i], placeOf(b, i));
    if (st.keys[i] === KEY.interference) st.interferenceCell = st.interferenceAnchors[b.anchor[i]];
  }
  st.memory.commit();
  placedLast.st = st;
  placedLast.width = width;
  placedLast.height = height;
  placedLast.inside = inside;
}

/** The frame last placed (`placeLabels`), kept for `labelPlaces` alone: the layer's state and the stage it placed in. */
const placedLast: { st: LabelState | null; width: number; height: number; inside: StageRect | undefined } = { st: null, width: 0, height: 0, inside: undefined };

/** One place a label could have stood in on the frame last placed (`labelPlaces`). */
export interface PlaceRead {
  /**
   * The anchor it stands by: the label's `own` (an area's vertex mean); for an area, point `point` along its outline, the
   * side of it `inside` the outline or the side `outside`; `other` for any other label's other anchor.
   */
  by: 'own' | 'inside' | 'outside' | 'other';
  /** The point along the outline, in the order the solver tries them (each side's middle, then its quarters); −1 by its own anchor. */
  point: number;
  /** The slot about that anchor: right, left, above, below, then the same four far, each with a leader. */
  slot: number;
  far: boolean;
  /**
   * What refused it, or null where it was free. From the layer, each read again off the outlines on the frame and
   * never by elimination: `in a neighbour` (`inNeighbour`), `not wholly inside its outline` (an inside place whose box
   * crosses the outline: the same side is no place), `point off the stage`; and `not allowed` where the layer's mask
   * refused the place and none of those three is so, which no rule of design §9 gives. From the solver (`placesTried`):
   * `off the stage`, `symbol`, `chrome`, `label`, `leader` (another label's), `hard`.
   */
  refused: string | null;
  /** The label's box in this place (x0, y0, x1, y1), stage px: NaN by a point that is not on the stage. */
  box: [number, number, number, number];
  /** The point the place stands by, stage px: the label's own anchor, or the point along its outline. */
  at: [number, number];
  /** For a far place whose own box was free, its leader's box: what `refused` was read against where `leader` is true. Null for any other place. */
  lead: [number, number, number, number] | null;
  /** What stood there: a label's first line, or its leader's label's; a symbol's own label's first line, or its mark's name. */
  blocker: string;
  /**
   * The rank the blocker is placed at: the label's for a label or its leader; for a symbol, its own label's where it has
   * one (a held track's, a custody drone's), null where it has none (a drone left to a badge). Null for anything else.
   */
  rank: number | null;
  /** A far place whose box was free and whose leader's way was not: `refused` and `blocker` say what the leader met. */
  leader: boolean;
}

/** A label on the frame last placed, with every place it could have stood in (`labelPlaces`). */
export interface LabelRead {
  key: number;
  /** Its first line as written, the rank it was placed at, and whether it found a place. */
  text: string;
  priority: number;
  shown: boolean;
  places: PlaceRead[];
  /** For an area's label, its area's place in the stage's list; −1 for any other label. */
  area: number;
  /**
   * For an area's label, every area's outline on the frame, in the stage's order: its corners (x, y), stage px, and
   * whether all of them stood in front of the camera. What a test needs to read `in a neighbour` and `not wholly inside
   * its outline` for itself. Empty for any other label.
   */
  outlines: { shown: boolean; xy: [number, number][] }[];
}

/**
 * A reading for the browser tests (`window.__skeinLabelPlaces`), never used by the app and changing nothing on screen: of
 * the label with `key` on the frame last placed, every place it could have stood in, in the order the solver tries them
 * from no remembered place, each with what refused it and that thing's rank (`placesTried`, the solver's rules replayed
 * against what stood when the label's turn came). Null where the frame holds no such label.
 *
 * An area's label (design §9 rule 4, OD42 1): the eight places about its vertex mean; then by each point along its
 * outline the near place just inside it, then each one's near place just outside; then the far places in the same order,
 * each with a leader. A point's other sides are no places of its label and are not listed.
 */
export function labelPlaces(key: number): LabelRead | null {
  const { st, width, height, inside } = placedLast;
  if (st === null) return null;
  const b = st.b;
  let i = -1;
  for (let j = 0; j < b.count; j++) if (st.keys[j] === key) i = j;
  if (i < 0) return null;
  const area = isKey(key, 'area') ? key - KEY.area : -1;
  const offered = b.altCount[i] >> 1;
  /** The symbol behind obstacle `k`: its own label's first line and rank, else the name of the mark drawn there. */
  const symbolOf = (k: number): { blocker: string; rank: number | null } => {
    for (let j = 0; j < b.count; j++) if (b.own[j] === k) return { blocker: st.texts[j]?.line1 ?? '', rank: b.priority[j] };
    const m = st.marks;
    const [cx, cy] = [(b.ob[k * 4] + b.ob[k * 4 + 2]) / 2, (b.ob[k * 4 + 1] + b.ob[k * 4 + 3]) / 2];
    let [best, at] = [Infinity, -1];
    for (let q = 0; m !== null && q < m.count; q++) {
      const d = Math.hypot(m.x[q] - cx, m.y[q] - cy);
      if (m.visible[q] && d < best) [best, at] = [d, q];
    }
    if (m === null || at < 0) return { blocker: 'a symbol', rank: null };
    const kind = m.kind[at];
    return { blocker: kind === MARK.drone ? `D${m.a[at]}` : kind === MARK.track ? trackName({ origin: m.a[at], seq: m.b[at] }, m.num[at] > 0 ? m.num[at] : null) : kind === MARK.station ? 'GS' : 'a symbol', rank: null };
  };
  const places: PlaceRead[] = [];
  for (const p of placesTried(b, i, width, height, inside)) {
    const a = (p.place / SLOTS) | 0;
    const slot = p.place - a * SLOTS;
    // An area's other anchor holds one side of its point: the other three are no places of its label.
    if (area >= 0 && a > 0 && (st.altSides[b.altStart[i] + a - 1] & (1 << slot)) === 0) continue;
    const by = a === 0 ? 'own' : area < 0 ? 'other' : a <= offered ? 'inside' : 'outside';
    // The point it stands by: the label's own anchor, which the solver's reading left as it was given, or its other anchor's.
    const at: [number, number] = a === 0 ? [b.ax[i], b.ay[i]] : [b.altX[b.altStart[i] + a - 1], b.altY[b.altStart[i] + a - 1]];
    const read: PlaceRead = { by, point: a === 0 ? -1 : area < 0 ? a - 1 : (a - 1) % offered, slot, far: slot >= FAR_SLOT, refused: p.why, blocker: '', rank: null, leader: p.leader, box: p.box, at, lead: p.lead };
    if (p.why === 'not allowed' && area >= 0) {
      // Why the layer's mask refused it, read again off the outlines by the layer's own rules, in the layer's order
      // (`allowedSlots`). A place the mask refused for none of them keeps the mask's word, `not allowed`: a refusal with
      // no reason, which a test must not take for one.
      const from = st.outlineStart[area];
      const [x0, y0, x1, y1] = p.box;
      if (Number.isNaN(x0) || Number.isNaN(y0)) read.refused = 'point off the stage';
      else if (by === 'inside' && (st.outlineShown[area] === 0 || !boxInside(st.outline, from, st.outlineStart[area + 1] - from, x0, y0, x1, y1))) read.refused = 'not wholly inside its outline';
      else if (inNeighbour(st, area, x0, y0, x1, y1, at[0], at[1])) read.refused = 'in a neighbour';
    } else if (p.why === 'label' || p.why === 'leader') {
      read.blocker = st.texts[p.by]?.line1 ?? '';
      read.rank = b.priority[p.by];
    } else if (p.why === 'symbol') {
      Object.assign(read, symbolOf(p.by));
    } else if (p.why === 'chrome') {
      read.blocker = 'the stage chrome';
    }
    places.push(read);
  }
  const outlines: LabelRead['outlines'] = [];
  for (let k = 0; area >= 0 && k < st.areas.length; k++) {
    const xy: [number, number][] = [];
    for (let q = st.outlineStart[k]; q < st.outlineStart[k + 1]; q++) xy.push([st.outline[q * 3], st.outline[q * 3 + 1]]);
    outlines.push({ shown: st.outlineShown[k] === 1, xy });
  }
  return { key, text: st.texts[i]?.line1 ?? '', priority: b.priority[i], shown: b.slot[i] >= 0, places, area, outlines };
}

/** A pooled DOM label and its leader line, with what they show now: the DOM is written only on change. */
export interface Pooled {
  el: HTMLDivElement;
  l1: HTMLSpanElement;
  l2: HTMLSpanElement;
  /** Line 1's unseen words (`LabelText.heard`), inside line 1 after its words while it has any, so they are heard as one line. */
  heard: HTMLSpanElement;
  line: SVGLineElement;
  shown: boolean;
  /** The key of the label shown (`data-key`), so a test can follow one label from frame to frame. */
  key: number;
  line1: string;
  /** Line 1 set in Plex Mono (the `mono` class): an identifier's. */
  mono: boolean;
  line2: string;
  /** The unseen words written into `heard`, and whether it stands in line 1 now. */
  heardText: string;
  heardIn: boolean;
  tone: Tone;
  priority: number;
  selected: boolean;
  /** Drawn at `DIM`: the selection does not relate to it. */
  dim: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  leader: boolean;
  lx1: number;
  ly1: number;
  lx2: number;
  ly2: number;
}

/** Wrap a label's elements for the pool, hidden until placed. */
export function pooled(el: HTMLDivElement, l1: HTMLSpanElement, l2: HTMLSpanElement, line: SVGLineElement, heard: HTMLSpanElement): Pooled {
  el.className = 'label';
  el.hidden = true;
  l1.className = 'l1';
  l2.className = TONE_CLASS.plain;
  l2.hidden = true;
  heard.className = 'visually-hidden';
  line.setAttribute('stroke-width', String(LINE_PX.labelLeader));
  line.style.display = 'none';
  return {
    el,
    l1,
    l2,
    heard,
    line,
    shown: false,
    key: NaN,
    line1: '',
    mono: false,
    line2: '',
    heardText: '',
    heardIn: false,
    tone: 'plain',
    priority: NaN,
    selected: false,
    dim: false,
    x: NaN,
    y: NaN,
    w: NaN,
    h: NaN,
    leader: false,
    lx1: NaN,
    ly1: NaN,
    lx2: NaN,
    ly2: NaN,
  };
}

function hide(p: Pooled): void {
  if (p.shown) {
    p.shown = false;
    p.el.hidden = true;
  }
  if (p.leader) {
    p.leader = false;
    p.line.style.display = 'none';
  }
}

/** Show placed label `i` in `p`, writing only what changed since the last frame. */
function show(st: LabelState, p: Pooled, i: number): void {
  const b = st.b;
  const text = st.texts[i]!;
  if (!p.shown) {
    p.shown = true;
    p.el.hidden = false;
  }
  if (p.key !== st.keys[i]) {
    // The MGRS grid's figures stay out of the accessibility tree (Task 4 review m-8): 20 to 30 bare numbers among the
    // track names would only bury them, and the cursor readout and the glossary say what a figure is.
    const grid = isKey(st.keys[i], 'grid');
    if (grid !== isKey(p.key, 'grid')) {
      if (grid) p.el.setAttribute('aria-hidden', 'true');
      else p.el.removeAttribute('aria-hidden');
    }
    p.key = st.keys[i];
    p.el.dataset.key = String(p.key);
  }
  if (p.line1 !== text.line1) {
    p.line1 = text.line1;
    // New words replace all line 1 holds, its unseen words too: put back below.
    p.l1.textContent = text.line1;
    p.heardIn = false;
  }
  // An area label's figure in words (OD43), heard straight after line 1's own and never shown.
  const heard = text.heard ?? '';
  if (p.heardText !== heard) {
    p.heardText = heard;
    p.heard.textContent = heard;
  }
  if (p.heardIn !== (heard !== '')) {
    p.heardIn = heard !== '';
    if (p.heardIn) p.l1.append(p.heard);
    else p.heard.remove();
  }
  const mono = text.mono === true;
  if (p.mono !== mono) {
    p.mono = mono;
    p.l1.className = mono ? 'l1 mono' : 'l1';
  }
  if (p.line2 !== text.line2) {
    if ((p.line2 === '') !== (text.line2 === '')) p.l2.hidden = text.line2 === '';
    p.line2 = text.line2;
    p.l2.textContent = text.line2;
  }
  if (p.tone !== text.tone) {
    if ((p.tone === 'truth') !== (text.tone === 'truth')) p.el.classList.toggle('truth', text.tone === 'truth');
    p.tone = text.tone;
    p.l2.className = TONE_CLASS[text.tone];
  }
  const priority = b.priority[i];
  if (p.priority !== priority) {
    p.priority = priority;
    p.el.dataset.priority = String(priority);
  }
  const selected = priority === PRIORITY.selected;
  if (p.selected !== selected) {
    p.selected = selected;
    p.el.classList.toggle('selected', selected);
  }
  const dim = st.dim[i] === 1;
  if (p.dim !== dim) {
    p.dim = dim;
    // The words dim to `DIM_LABEL_TEXT` through the `dim` class (app.css), on a pill that does not
    // dim, so a context label stays legible over any line beneath (spec §9 rules 6 and 7); the leader
    // line dims as a symbol does.
    p.el.classList.toggle('dim', dim);
    p.line.style.opacity = dim ? String(DIM) : '';
  }
  if (p.w !== b.w[i]) {
    p.w = b.w[i];
    p.el.style.width = `${p.w}px`;
  }
  if (p.h !== b.h[i]) {
    p.h = b.h[i];
    p.el.style.height = `${p.h}px`;
  }
  if (p.x !== b.x[i] || p.y !== b.y[i]) {
    p.x = b.x[i];
    p.y = b.y[i];
    p.el.style.transform = `translate(${p.x}px, ${p.y}px)`;
  }
  // A label out in a far slot points back at what it names, along the leader the solver checked,
  // aligned so its stroke covers whole pixels at full ink.
  if (b.slot[i] >= FAR_SLOT) {
    const l = st.leader;
    leaderInto(b, i, l);
    const x1 = l[0];
    const y1 = l[1];
    const x2 = l[2];
    const y2 = l[3];
    if (p.lx1 !== x1) p.line.setAttribute('x1', String((p.lx1 = x1)));
    if (p.ly1 !== y1) p.line.setAttribute('y1', String((p.ly1 = y1)));
    if (p.lx2 !== x2) p.line.setAttribute('x2', String((p.lx2 = x2)));
    if (p.ly2 !== y2) p.line.setAttribute('y2', String((p.ly2 = y2)));
    if (!p.leader) {
      p.leader = true;
      p.line.style.display = '';
    }
  } else if (p.leader) {
    p.leader = false;
    p.line.style.display = 'none';
  }
}

/**
 * Whether a label left out counts as a hidden alert: alert priority or more, but an untracked ghost, which the lens bar
 * counts instead (design §4.5). The one rule for what `dropped` and `data-hidden-high` count.
 */
export function countsHidden(priority: number): boolean {
  return priority >= PRIORITY.alert && priority !== PRIORITY.untracked;
}

/**
 * Show each placed label in its pooled element and hide the rest, writing only what changed. The
 * host publishes the tier (`data-tier`) and how many labels that count as hidden alerts found no
 * place this frame (`data-hidden-high`, `countsHidden`), and each shown label its key (`data-key`), for the tests. How
 * many untracked ghosts no label shows goes to `st.untrackedHidden`, for the lens bar: no document is touched for it here.
 */
export function writeLabels(st: LabelState, pool: Pooled[], host: HTMLElement, tier: Tier): void {
  const b = st.b;
  let hiddenHigh = st.dropped;
  let untrackedShown = 0;
  for (let i = 0; i < pool.length; i++) {
    const p = pool[i];
    if (i < b.count && b.slot[i] >= 0) {
      show(st, p, i);
      // No other label stands at the untracked ghost's priority (`labels.test.ts`).
      if (st.base[i] === PRIORITY.untracked) untrackedShown++;
      continue;
    }
    // A dimmed alert that found no place is still an alert out of sight.
    if (i < b.count && countsHidden(st.base[i])) hiddenHigh++;
    hide(p);
  }
  st.untrackedHidden = st.untracked - untrackedShown;
  if (st.shownTier !== tier) {
    st.shownTier = tier;
    host.dataset.tier = tier;
  }
  if (st.shownHiddenHigh !== hiddenHigh) {
    st.shownHiddenHigh = hiddenHigh;
    host.dataset.hiddenHigh = String(hiddenHigh);
  }
}

/**
 * When the label layer is owed a frame after one drawn at `now` (ms, one clock), or null: the figures are refreshed at most
 * every `FIGURE_MS` (last at `refreshedAt`; the figure clock's period, `figureClock.ms`) and the furniture read at most every
 * `QUERY_MS` (last at `chromeAt`), two rates (D4), so a frame that did not read one of them leaves it for a frame at or after
 * its next read, the earlier of the two. The canvas renders on demand (Task 8b) and may draw no such frame of its own: a
 * paused seek's figures would never show, nor the labels move off a notice that came. A frame that read both owes nothing;
 * nor is a frame owed for the figures while a browser test holds the clock (`Infinity`).
 */
export function labelFrameDue(refreshedAt: number, chromeAt: number, now: number): number | null {
  const due = Math.min(refreshedAt < now ? refreshedAt + figureClock.ms : Infinity, chromeAt < now ? chromeAt + QUERY_MS : Infinity);
  return due === Infinity ? null : due;
}

/**
 * Whether a label frame at `now` reads the stage furniture again: whenever it refreshes the figures (last at `refreshedAt`,
 * every `FIGURE_MS`, the figure clock's period), every `QUERY_MS` besides (last read at `chromeAt`), so labels clear a notice
 * within half a second, and at once when the visible stage moved (a panel opened or closed, a resize). Read with every figure
 * refresh, the two never keep apart for long: a stage change read off the figures' tick is read again at most once at
 * `QUERY_MS`, and again with the figures at their next tick, which reads both. So a paused canvas, rendering on demand, owes
 * at most two frames after a change (`labelFrameDue`: one furniture read, one figure refresh), then none, never one to each
 * by turns for as long as it is paused (Task 8b review C1).
 */
export function readsFurniture(refreshedAt: number, chromeAt: number, now: number, stageMoved: boolean): boolean {
  return now - refreshedAt >= figureClock.ms || now - chromeAt >= QUERY_MS || stageMoved;
}

/**
 * The Truth count to write this frame (D7): the hidden count (`hidden`), on a frame that refreshed the figures
 * (`refreshed`), when it differs from the one shown (`shown`); else null. So the lens bar's `not in picture` changes at most
 * once a second at any speed, as the labels' figures do (spec §9 rule 7), and a change while paused shows at the figures'
 * owed frame. A count that shows nothing yet (`shown` −1: a lens switch has just mounted it) reads at once, as a lens
 * switch makes the labels' words anew at once.
 */
export function countToWrite(shown: number, hidden: number, refreshed: boolean): number | null {
  return (refreshed || shown < 0) && hidden !== shown ? hidden : null;
}

/** The stage chrome's boxes (every `[data-chrome]` element in `stage`), relative to `host`, into `st.chrome`. */
function readChrome(st: LabelState, stage: HTMLElement, host: HTMLElement): void {
  const origin = host.getBoundingClientRect();
  st.chromeCount = 0;
  for (const el of stage.querySelectorAll<HTMLElement>('[data-chrome]')) {
    if (st.chromeCount >= MAX_CHROME) break;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const o = st.chromeCount++ * 4;
    st.chrome[o] = r.left - origin.left;
    st.chrome[o + 1] = r.top - origin.top;
    st.chrome[o + 2] = r.right - origin.left;
    st.chrome[o + 3] = r.bottom - origin.top;
    // An instrument that yields (the compass and the scale bar: CD2) dims while a symbol stands under it.
    if ('yield' in el.dataset) {
      const box = { left: st.chrome[o], top: st.chrome[o + 1], right: st.chrome[o + 2], bottom: st.chrome[o + 3] };
      const over = overSymbols(box, st.b.ob, st.b.obstacles - st.b.chrome) ? '1' : '0';
      if (el.dataset.over !== over) el.dataset.over = over;
    }
  }
}

/**
 * What the label layer costs, for the §8.2 probe: each update's time, ms, in order while `times`
 * has room (`updates` counts them all), and the texts measured in the DOM, each a forced layout, with
 * their time. The probe resets the counts; nothing else reads them.
 */
export const labelCost = { times: new Float32Array(4096), updates: 0, measured: 0, measureMs: 0 };

/** The mounted layer's state, for a click on a label (`clickTarget`); null while none is mounted. */
export const labelHits: { st: LabelState | null } = { st: null };

/** Whether a drone has a label of its own this frame (a drone without one is left to a badge). */
function labelled(st: LabelState, id: number): boolean {
  const key = KEY.drone + id;
  for (let i = 0; i < st.b.count; i++) if (st.keys[i] === key) return true;
  return false;
}

/**
 * The drone the badge of bucket `cell` stands for nearest (x, y): a visible drone without a label of
 * its own whose anchor lies in that bucket, or −1. The bucket itself, not the box around its drones,
 * which their symbols widen into the next buckets.
 */
function badgeDrone(st: LabelState, m: Marks, cell: number, x: number, y: number): number {
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  for (let k = 0; k < m.count; k++) {
    if (m.kind[k] !== MARK.drone || !m.visible[k]) continue;
    const px = m.x[k];
    const py = m.y[k];
    if (bucketOf(py, st.rows) * st.cols + bucketOf(px, st.cols) !== cell || labelled(st, m.a[k])) continue;
    const d = Math.hypot(px - x, py - y);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

/**
 * What a click at (x, y), stage px, on a shown label selects (C5): the drone or track it names; for a
 * count badge, the drone it stands for nearest the click. Null off every label, and on the labels of
 * areas, the ground station, truth ghosts (a drone's among them) and the exercise boundary, which name nothing to select.
 * Labels take no pointer events, so a press on one still pans the map; the stage asks this on a
 * click (`clickTarget`).
 */
export function labelTarget(st: LabelState, m: Marks, x: number, y: number): Selection | null {
  const b = st.b;
  for (let i = 0; i < b.count; i++) {
    if (b.slot[i] < 0 || x < b.x[i] || x > b.x[i] + b.w[i] || y < b.y[i] || y > b.y[i] + b.h[i]) continue;
    const key = st.keys[i];
    if (isKey(key, 'track')) return { kind: 'track', ...trackOfKey(key) };
    if (isKey(key, 'drone')) return { kind: 'drone', id: key - KEY.drone };
    if (isKey(key, 'badge')) {
      const k = badgeDrone(st, m, key - KEY.badge, x, y);
      return k < 0 ? null : { kind: 'drone', id: m.a[k] };
    }
    return null;
  }
  return null;
}

/** The selection a picked mark `i` (a drone or a track) stands for. */
function selectionOf(m: Marks, i: number): Selection {
  return m.kind[i] === MARK.drone ? { kind: 'drone', id: m.a[i] } : { kind: 'track', origin: m.a[i], seq: m.b[i] };
}

/**
 * What a click at (x, y), stage px, selects, in this order (P8): the drone or track whose symbol is
 * drawn under the pointer (`pickUnder`), so a label never takes a click meant for a symbol it covers
 * (an alert's label may cover symbols, `COVER_PRIORITY`); then what a label under the pointer names
 * (`labelTarget`, with the layer's state `st`, null while none is mounted); then the drone or track
 * within `radius` px (`pick`). Null for none: the click clears the selection. A lost track's square drawn under the pointer
 * selects nothing, never a bogus track: the stage asks `alertTarget` first, which opens its entry (C7).
 */
export function clickTarget(st: LabelState | null, m: Marks, x: number, y: number, radius: number): Selection | null {
  const under = pickUnder(m, x, y);
  if (under >= 0) return m.kind[under] === MARK.lost ? null : selectionOf(m, under);
  const named = st ? labelTarget(st, m, x, y) : null;
  if (named) return named;
  const near = pick(m, x, y, radius);
  return near >= 0 ? selectionOf(m, near) : null;
}

/**
 * The alert entry a click at (x, y), stage px, opens (C7): a lost track's square drawn under the pointer, or a lost
 * square's label under it, by its entry's key (`lost:41:500`, the number and the drop's tick the mark carries); null for
 * anything else, a symbol drawn over the square included (P8). The stage asks this before `clickTarget`, behind its input
 * gate (a tool that owns the map, today the draw tool, takes the click first).
 */
export function alertTarget(st: LabelState | null, m: Marks, x: number, y: number): string | null {
  const under = pickUnder(m, x, y);
  if (under >= 0) return m.kind[under] === MARK.lost ? `lost:${m.a[under]}:${m.b[under]}` : null;
  if (!st) return null;
  const b = st.b;
  for (let i = 0; i < b.count; i++) {
    if (b.slot[i] < 0 || x < b.x[i] || x > b.x[i] + b.w[i] || y < b.y[i] || y > b.y[i] + b.h[i]) continue;
    if (!isKey(st.keys[i], 'lost')) return null;
    const number = st.keys[i] - KEY.lost;
    for (let k = 0; k < m.count; k++) if (m.kind[k] === MARK.lost && m.a[k] === number) return `lost:${number}:${m.b[k]}`;
    return null;
  }
  return null;
}

/** The per-frame update the canvas calls (`LabelDriver`), registered by `LabelLayer`. */
const driver: { update: ((width: number, height: number) => void) | null } = { update: null };

/** Inside the canvas, mounted after the symbols: place the labels once the symbols are placed this frame. */
export function LabelDriver() {
  useFrame((state) => {
    driver.update?.(state.size.width, state.size.height);
    // The off-screen chevron steps on the marks of this frame too, once the labels are placed on them (F16, L10).
    chevronDriver.update?.();
  });
  return null;
}

/** The labels' text widths, measured in the DOM once per text and face (`labelWidths`). */
export interface LabelWidths {
  /** A text's width in label type, whole px: in Plex Mono for an identifier, in Sans otherwise. */
  measure: (text: string, mono: boolean) => number;
  /** Forget every width, so each is measured again: a face has loaded (build notes §6). */
  clear: () => void;
  /** The widths kept, by the text itself, one map per face. */
  sans: Map<string, number>;
  mono: Map<string, number>;
}

/**
 * Text widths in the labels' own faces, each measured once in its face's probe (`ruler`, `rulerMono`)
 * and kept by the text itself, one map per face: a width already kept costs one lookup, and every
 * label is measured in every frame, so the lookup builds no key (the per-frame path allocates nothing).
 */
export function labelWidths(ruler: HTMLElement, rulerMono: HTMLElement): LabelWidths {
  const sans = new Map<string, number>();
  const mono = new Map<string, number>();
  const measure = (text: string, isMono: boolean): number => {
    const cache = isMono ? mono : sans;
    let w = cache.get(text);
    if (w === undefined) {
      if (cache.size >= MAX_WIDTHS) cache.clear();
      const t0 = performance.now();
      const r = isMono ? rulerMono : ruler;
      r.textContent = text;
      w = Math.ceil(r.getBoundingClientRect().width);
      labelCost.measureMs += performance.now() - t0;
      labelCost.measured++;
      cache.set(text, w);
    }
    return w;
  };
  const clear = () => {
    sans.clear();
    mono.clear();
  };
  return { measure, clear, sans, mono };
}

/**
 * The label layer (spec §9 rules 4, 5 and 7): a fixed pool of DOM labels over the stage, placed
 * every frame by `solveLabels` clear of one another, of every visible mark but their own and of the
 * stage chrome, the most important first; a displaced label's leader line, in the label's ink,
 * runs clear of them too. Detail follows zoom: at the far tier every drone is badged and only the
 * tracks that need the operator keep a label; at the middle tier drones not holding custody are
 * badged; near, every drone is labeled with its altitude, as the selected drone and the drones a jump names are at
 * every tier (R13).
 * Positions are written straight to the DOM, and only what changed; figures change at most twice a
 * second, whether the simulation runs or the timeline is dragged. Widths are
 * measured once per text, in the labels' own type. The labels take no pointer events: the stage asks
 * the mounted layer's state (`labelHits`) what a click on one selects (`clickTarget`).
 */
export function LabelLayer({ session }: { session: SessionInfo }) {
  const root = useRef<HTMLDivElement>(null);
  const leaders = useRef<SVGSVGElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const probeMono = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const host = root.current;
    const svg = leaders.current;
    const ruler = probe.current;
    const rulerMono = probeMono.current;
    if (!host || !svg || !ruler || !rulerMono) return;
    const pool: Pooled[] = [];
    for (let i = 0; i < MAX_LABELS; i++) {
      const el = document.createElement('div');
      const l1 = document.createElement('span');
      const l2 = document.createElement('span');
      el.append(l1, l2);
      host.append(el);
      const line = document.createElementNS(SVG_NS, 'line');
      svg.append(line);
      pool.push(pooled(el, l1, l2, line, document.createElement('span')));
    }
    // Widths in the labels' own faces, measured again once a face loads: a width taken in the
    // metric-matched fallback never outlives it (build notes §6). The canvas renders on demand, so
    // the labels are placed again in a frame asked for (Task 8b).
    const widths = labelWidths(ruler, rulerMono);
    const remeasure = () => {
      widths.clear();
      requestFrame();
    };
    document.fonts.addEventListener('loadingdone', remeasure);
    void document.fonts.ready.then(remeasure);
    const st = newLabelState(widths.measure);
    st.hz = session.tickHz;
    labelHits.st = st;
    // The exercise boundary's label, over the tile's north-west corner (design §4.4 F15).
    const { header, heights } = session.terrain;
    const north = (header.rows - 1) * header.cell_m;
    const boundary: BoundaryAnchor = {
      label: { line1: boundaryLabel(header), line2: '', tone: 'plain', priority: PRIORITY.boundary },
      x: 0,
      y: heightAt(header, heights, 0, north) + LIFT_M,
      z: -north,
    };
    // The MGRS grid's figures (D3; E7), on a tile with a UTM frame: each step's lines made the first time it is shown.
    const gridFrame = utmFrameOf(header);
    let gridKm: GridLabels | null = null;
    let gridFine: GridLabels | null = null;
    const gridFor = (step: number, frame: UtmFrame): GridLabels =>
      step === 100 ? (gridFine ??= gridLabels(header, heights, frame, 100)) : (gridKm ??= gridLabels(header, heights, frame, 1000));
    // The measured region's clusters, its cells in the order its label tries them (`interferenceClusters`), made again only
    // for a new radio picture, which the store keeps as one object until the worker decodes the next (`carryRadio`;
    // `sceneStats.measuredClusterBuilds` counts each); the ground its label stands over.
    let interferenceFor: RadioPicture | null = null;
    let measuredClusters: number[][] = [];
    const ground = (e: number, n: number) => heightAt(header, heights, e, n);
    const stage = host.parentElement;
    let chromeAt = -Infinity;
    let chromeEpoch = -1; // a panel opening moves the furniture: read it again at once
    // The frame the layer is owed (`labelFrameDue`), asked for when it falls due: one timer, moved only to an earlier time.
    let owed: ReturnType<typeof setTimeout> | undefined;
    let owedAt = Infinity;
    const owe = (due: number | null, now: number) => {
      if (due === null || due >= owedAt) return;
      clearTimeout(owed);
      owedAt = due;
      owed = setTimeout(() => {
        owedAt = Infinity;
        requestFrame();
      }, Math.ceil(due - now));
    };
    // The furniture that comes, goes or resizes with no change to the store behind it (the draw popover and its banner, the
    // probe's pill) still gets a frame: the canvas renders on demand (Task 8b).
    const unwatch = stage ? watchChrome(stage, requestFrame) : () => {};
    // The lens the display frame was filled for (`frameCache.lens`, M3), as `collectLabels`' `drawn` (M4): its words made
    // again only when it changes, so a frame allocates none.
    let drawnLens: string | null = null;
    let drawnDrone: number | null = null;
    let drawn = '';
    // The lens bar's `not in picture` count (design §4.5), written only on a frame that refreshed the figures, and only when
    // it changes (`countToWrite`, D7): at most once a second at any speed. Its element is Truth's alone (`StageChrome`), so
    // it is looked up only on a frame filled for Truth, and again only once the one held has left the page (a lens switch
    // mounts a new one, which shows nothing until written, and is written at once).
    let countEl: HTMLElement | null = null;
    const writeCount = (now: number) => {
      if (countEl === null || !countEl.isConnected) {
        countEl = frameCache.lens === 'truth' && stage ? stage.querySelector<HTMLElement>('[data-untracked-count]') : null;
        st.shownUntracked = -1;
        if (countEl === null) return;
      }
      const write = countToWrite(st.shownUntracked, st.untrackedHidden, st.refreshedAt === now);
      if (write === null) return;
      st.shownUntracked = write;
      countEl.textContent = notInPictureText(write);
    };
    // The area figures' one owner (`stepAreaFigures`; Task 12d fix I1): read at this layer's figure tick (`tick`), and at once
    // for a new list of areas and the first frame drawn for a lens, whether or not a label stands, so the Areas list follows
    // them with no label drawn; a new version is published to the list. The first frame that shows a landing (`landingShown`)
    // reads them at once only a quiet `FIGURE_MS` after their last reading, else the figure tick this layer owes itself does,
    // so a drag's landings change them at most once a second (Task 12f). None yet only at a switch to a frame that cannot give
    // them (`figuresReady`: under View as, before the viewed drone's answer; Task 12e); within the lens such a frame (a
    // landing's, the answer dropped with the old tick) reads nothing, and the answer is read as a landing (Task 12e+12f I1).
    // The fleet and its readiness come from the one display frame (`stepAreaFiguresFrom`; Task 12e+12f review m4).
    const readFigures = (tick: boolean, landing: Frame | null, now: number) => {
      if (stepAreaFiguresFrom(areaFigures, tick, areaLabels.shown, drawn, landing, now, frameCache)) publishAreaFigures();
    };
    driver.update = (width, height) => {
      const now = performance.now();
      const tier = tierOf(view.mpp);
      const camera = view.camera;
      if (frameCache.lens !== drawnLens || frameCache.viewDrone !== drawnDrone) {
        [drawnLens, drawnDrone] = [frameCache.lens, frameCache.viewDrone];
        drawn = `${drawnLens}:${drawnDrone}`;
      }
      // A start or seek frame gets no refresh of its own: its figures show at the next text tick
      // (`FIGURE_MS`), like any change, so however fast the timeline is dragged they change at most
      // once a second (spec §9 rule 7). What a landing changes at once, on the first frame that shows it (`landingShown`):
      // the tracks' names, so no label names a track by a number the landed tick does not give it (Task 12e;
      // `collectLabels`), and the area figures, the label and its Areas row together, but only a quiet second after their last
      // reading (`readFigures`; Task 12f).
      const landing = landingShown(frameCache, useStore.getState());
      if (!camera) {
        // Nothing is placed until the camera rig has framed the stage; the area figures are read for the list all the same.
        st.b.count = 0;
        st.dropped = 0;
        st.untracked = 0;
        writeLabels(st, pool, host, tier);
        writeCount(now);
        readFigures(false, landing, now);
        return;
      }
      if (stage && readsFurniture(st.refreshedAt, chromeAt, now, chromeEpoch !== stageBounds.epoch)) {
        chromeAt = now;
        chromeEpoch = stageBounds.epoch;
        readChrome(st, stage, host);
      }
      collectLabels(st, marks, tier, focus, now, width, height, stageBounds, drawn, useStore.getState().named?.drones ?? NO_DRONES, landing, frameCache);
      readFigures(st.refreshedAt === now, landing, now);
      addAreaLabels(st, areaLabels.anchors, camera, width, height, frameCache, areaFigures);
      addBoundaryLabel(st, boundary, camera, width, height);
      // The grid's figures on the map while the grid is on, the step the scale asks for (`gridStep`), as `MgrsGrid` draws it.
      if (gridFrame && drawsGrid(useStore.getState().layers.grid, camera)) addGridLabels(st, gridFor(gridStep(view.mpp), gridFrame), camera, width, height, stageBounds);
      // The measured region's label while the region is drawn (`drawsMeasuredRegion`, its layer's gate), on its main cluster.
      const radio = useStore.getState().curr?.radio ?? null;
      if (radio && drawsMeasuredRegion(frameCache.lens, useStore.getState().layers)) {
        if (radio !== interferenceFor) {
          interferenceFor = radio;
          measuredClusters = interferenceClusters(radio.raised, radio.grid);
          sceneStats.measuredClusterBuilds++;
        }
        addInterferenceLabel(st, measuredClusters, radio.grid, ground, camera, width, height, stageBounds);
      }
      placeLabels(st, width, height, stageBounds);
      writeLabels(st, pool, host, tier);
      writeCount(now);
      owe(labelFrameDue(st.refreshedAt, stage ? chromeAt : now, now), now);
      if (labelCost.updates < labelCost.times.length) labelCost.times[labelCost.updates] = performance.now() - now;
      labelCost.updates++;
    };
    // The canvas may have drawn its first frames before the layer mounted: place the labels now.
    requestFrame();
    return () => {
      document.fonts.removeEventListener('loadingdone', remeasure);
      clearTimeout(owed);
      unwatch();
      driver.update = null;
      if (labelHits.st === st) labelHits.st = null;
      for (const p of pool) {
        p.el.remove();
        p.line.remove();
      }
    };
  }, [session]);

  return (
    <div ref={root} className="labels" data-testid="labels">
      <svg ref={leaders} className="leaders" aria-hidden="true" />
      <span ref={probe} className="label-probe" aria-hidden="true" />
      <span ref={probeMono} className="label-probe mono" aria-hidden="true" />
    </div>
  );
}
