import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { type AreaAnchor, areaAnchor } from '../scene/Areas';
import { collectGroups } from '../scene/contact';
import { newFocus, updateFocus } from '../scene/focus';
import { newFrameCache } from '../scene/frameCache';
import { DRONE_GROUPED, DRONE_SILENT, GHOST_UNTRACKED, MARK, type Marks, TRACK_HELD, TRACK_HIGH, TRACK_SHORT, newMarks } from '../scene/marks';
import { DIM } from '../scene/palette';
import { interferenceClusters } from '../scene/radio';
import { EXTENTS, cellOf, droneCell, trackCell } from '../scene/symbolGeometry';
import { isStale, needsMark } from '../scene/trackState';
import { GRID_LABEL_INSET_PX, type GridEdge, gridFigure, gridFigureAt, gridSamples } from '../scene/grid';
import type { Selection } from '../state/store';
import { ACTIVITY_CODE, CONTACT_STRIDE, FLEET_STRIDE, type Frame, droneState } from '../transport/frame';
import type { TerrainHeader, Vec2 } from '../transport/types';
import {
  type BoundaryAnchor,
  type LabelState,
  type Pooled,
  addAreaLabels,
  addBoundaryLabel,
  addGridLabels,
  addInterferenceLabel,
  alertTarget,
  areaPriority,
  clickTarget,
  collectLabels,
  countToWrite,
  countsHidden,
  gridLabels,
  labelFrameDue,
  labelPlaces,
  labelSwitches,
  labelTarget,
  labelWidths,
  newLabelState,
  placeLabels,
  pooled,
  readsFurniture,
  SIDE_ABOVE,
  SIDE_BELOW,
  SIDE_LEFT,
  SIDE_RIGHT,
  writeLabels,
} from './LabelLayer';
import { landingShown } from './areaFigures';
import { figureClock } from './figureClock';
import { GRID_NORTHING, KEY, KEY_SPAN, isKey } from './labelKeys';
import { EVERY_SLOT, FAR_SLOT, MAX_LABELS, NEAR_GAP_PX } from './labelSolver';
import { type LabelText, PRIORITY, type Tier, gridLabelText } from './labels';
import { FIGURE_MS, QUERY_MS } from './rates';
import { dronesInside } from './reasonText';

/** 7 px per character: label widths without a browser. */
const measure = (text: string) => 7 * text.length;

/** An area's anchors as the stage publishes them (`areaAnchor`): a square `2 × half` m on a side about (e, n), on flat ground. */
const area = (text: string, e: number, n: number, pending = false, weight = 1, half = 10): AreaAnchor =>
  areaAnchor(
    text,
    [
      { e: e - half, n: n - half },
      { e: e + half, n: n - half },
      { e: e + half, n: n + half },
      { e: e - half, n: n + half },
    ],
    weight,
    pending,
    () => 0,
  );

/** A stand-in for a probe span, `px` wide per character, counting each read of its box (a forced layout in the DOM). */
function probeSpan(reads: { n: number }, px: number): HTMLElement {
  const span = {
    textContent: '',
    getBoundingClientRect: () => {
      reads.n++;
      return { width: px * span.textContent.length };
    },
  };
  return span as unknown as HTMLElement;
}

interface Mark {
  kind: number;
  a: number;
  b?: number;
  x: number;
  y: number;
  cell: number;
  state?: number;
  value?: number;
  /** A track's station number (0, or left out: none, as under View as). */
  num?: number;
}

function drone(id: number, x: number, y: number, activity: number, agl = 184): Mark {
  return { kind: MARK.drone, a: id, x, y, cell: droneCell(droneState(activity)), state: activity, value: agl };
}

/**
 * A drone the station does not hear, as `writeSymbols` writes it: its state's silent cell, `DRONE_SILENT` (and
 * `DRONE_GROUPED` in a group of two or more) in `b`, its heartbeat age, s, in `num`.
 */
function silentDrone(id: number, x: number, y: number, activity: number, ageS: number, grouped = false, agl = 184): Mark {
  return { ...drone(id, x, y, activity, agl), cell: droneCell(droneState(activity), true), b: DRONE_SILENT | (grouped ? DRONE_GROUPED : 0), num: ageS };
}

function track(origin: number, seq: number, x: number, y: number, held: boolean, high = false, age = 1): Mark {
  const flags = (held ? TRACK_HELD : 0) | (high ? TRACK_HIGH : 0);
  return { kind: MARK.track, a: origin, b: seq, x, y, cell: trackCell({ held, high, mark: needsMark(held, isStale(age), false) }), state: flags, value: age };
}

/**
 * A truth ghost of vehicle `v`, as `writeSymbols` writes it: untracked (no operator track holds it, by the evaluator's
 * rule) in the bold cell with `GHOST_UNTRACKED` in its state, else in the tracked cell with none.
 */
function ghost(v: number, x: number, y: number, untracked = false): Mark {
  return { kind: MARK.ghost, a: v, x, y, cell: cellOf(untracked ? 'ghost-untracked' : 'ghost'), state: untracked ? GHOST_UNTRACKED : 0 };
}

/** `mark` with station number `num`: a track of the operator picture. */
const numbered = (num: number, mark: Mark): Mark => ({ ...mark, num });

function scene(list: Mark[]): Marks {
  const m = newMarks();
  m.count = list.length;
  list.forEach((k, i) => {
    m.kind[i] = k.kind;
    m.a[i] = k.a;
    m.b[i] = k.b ?? 0;
    m.x[i] = k.x;
    m.y[i] = k.y;
    m.visible[i] = 1;
    m.cell[i] = k.cell;
    m.state[i] = k.state ?? 0;
    m.value[i] = k.value ?? 0;
    m.num[i] = k.num ?? 0;
  });
  return m;
}

/** The labels of one kind this frame: key and text. */
function labelsOf(st: LabelState, kind: keyof typeof KEY): { key: number; text: LabelText }[] {
  const out: { key: number; text: LabelText }[] = [];
  for (let i = 0; i < st.b.count; i++) {
    if (st.keys[i] >= KEY[kind] && st.keys[i] < KEY[kind] + KEY_SPAN) out.push({ key: st.keys[i], text: st.texts[i]! });
  }
  return out;
}

const NO_LINKS = new Float32Array(0);
/** A display frame with no drone: every area counts none inside. */
const NO_FLEET = { fleet: new Float32Array(0), fleetCount: 0 };

/**
 * `addAreaLabels` given the figures the area figures' owner would publish for `anchors` over `fleet` (the drones inside each;
 * `stepAreaFigures`, Task 12d fix I1) as version `version`: for the tests whose figures are not their subject.
 */
function addAreas(st: LabelState, anchors: AreaAnchor[], camera: THREE.Camera, w: number, h: number, fleet: { fleet: Float32Array; fleetCount: number } = NO_FLEET, version = 0): void {
  addAreaLabels(st, anchors, camera, w, h, fleet, { counts: anchors.map((a) => dronesInside(a.polygon, fleet.fleet, fleet.fleetCount)), version });
}

/** One display frame of labels: what the selection relates to comes from `links`, as each frame's focus does. */
function frame(
  st: LabelState,
  m: Marks,
  tier: Tier,
  now: number,
  selection: Selection | null = null,
  w = 800,
  h = 600,
  links: Float32Array = NO_LINKS,
): void {
  const f = newFocus();
  updateFocus(f, selection, links);
  collectLabels(st, m, tier, f, now, w, h);
  placeLabels(st, w, h);
}

/** A store frame at `tick`: a start or seek frame (no tick stepped) unless `stepped`; a seek's preview when `preview`. */
const storeFrame = (tick: number, stepped = 0, preview = false) => ({ tick, stats: { ticksStepped: stepped, preview } }) as unknown as Frame;

/**
 * One display frame of labels as the layer's driver runs it (Task 12e): the landing it shows passed as `landingShown` reads
 * it for store frame `f`, drawn in the Picture (null for none, as while playing).
 */
function landed(st: LabelState, m: Marks, now: number, f: Frame | null, tier: Tier = 'mid'): void {
  const landing = f && landingShown({ lens: 'picture', viewDrone: null, tick: f.tick }, { lens: 'picture', viewDrone: null, curr: f });
  collectLabels(st, m, tier, newFocus(), now, 800, 600, undefined, 'picture:null', undefined, landing);
  placeLabels(st, 800, 600);
}

describe("a lost track's mark and label (ruling 4; C7)", () => {
  /** A lost mark as `writeSymbols` writes it: `a` the number, `b` the onset, `value` the measured tick. */
  const lostMark = (number: number, onset: number, x: number, y: number, measured: number): Mark => ({ kind: MARK.lost, a: number, b: onset, x, y, cell: cellOf('lost'), value: measured });

  test('a click on a lost mark, or on its label, opens its entry and selects nothing; clickTarget never makes it a track (C7)', () => {
    const st = newLabelState(measure);
    const lost: Mark = { kind: MARK.lost, a: 41, b: 500, x: 300, y: 300, cell: cellOf('lost'), value: 200 };
    const m = scene([lost, drone(5, 600, 400, ACTIVITY_CODE.Search)]);
    frame(st, m, 'near', 0);
    expect([alertTarget(st, m, 300, 300), clickTarget(st, m, 300, 300, 14)]).toEqual(['lost:41:500', null]);
    // Its label, wherever the solver put it.
    const i = st.keys.indexOf(labelsOf(st, 'lost')[0].key);
    const [lx, ly] = [st.b.x[i] + 2, st.b.y[i] + 2];
    expect([alertTarget(st, m, lx, ly), clickTarget(st, m, lx, ly, 14)]).toEqual(['lost:41:500', null]);
    // Elsewhere it is no alert: the drone is still selected as before.
    expect([alertTarget(st, m, 600, 400), clickTarget(st, m, 600, 400, 14)]).toEqual([null, { kind: 'drone', id: 5 }]);
    // With no label layer mounted, the mark still opens its entry, and nothing else does.
    expect([alertTarget(null, m, 300, 300), alertTarget(null, m, 600, 400)]).toEqual(['lost:41:500', null]);
  });

  test("with two losses drawn, a click on the second one's label opens the second entry, by its number (Task 8 review P2)", () => {
    const st = newLabelState(measure);
    const m = scene([lostMark(41, 500, 200, 300, 200), lostMark(42, 520, 500, 300, 200)]);
    frame(st, m, 'near', 0);
    for (const [num, onset] of [[41, 500], [42, 520]] as const) {
      const i = st.keys.indexOf(KEY.lost + num);
      expect(st.b.slot[i], `T0${num}'s label placed`).toBeGreaterThanOrEqual(0);
      expect(alertTarget(st, m, st.b.x[i] + 2, st.b.y[i] + 2)).toBe(`lost:${num}:${onset}`);
    }
  });

  test('every kind of label keys a range of its own, a lost square\'s among them: no label is taken for another kind (Task 8 review P2)', () => {
    const starts = Object.values(KEY);
    expect(new Set(starts).size).toBe(starts.length);
    expect(starts.every((k) => k > 0 && k % KEY_SPAN === 0)).toBe(true);
    // The MGRS grid's figures take 11 (OD41 D3): 9 and 10 are M2a's (`group`, Task 7; `droneGhost`, Task 10).
    expect([KEY.group, KEY.droneGhost, KEY.grid]).toEqual([9 * KEY_SPAN, 10 * KEY_SPAN, 11 * KEY_SPAN]);
    // A lost label is no boundary's, track's or badge's, and a click on one's key names it alone.
    expect((['track', 'drone', 'station', 'badge', 'area', 'ghost', 'boundary'] as const).filter((kind) => isKey(KEY.lost + 41, kind))).toEqual([]);
    expect(isKey(KEY.lost + 41, 'lost')).toBe(true);
  });

  test('a drone drawn over a lost mark takes the click as it is drawn on top; a track label over a lost mark is no alert (P8)', () => {
    const st = newLabelState(measure);
    // Drone 5 drawn exactly over the square: the symbol drawn under the pointer, the later, is the drone.
    const m = scene([lostMark(41, 500, 300, 300, 200), drone(5, 300, 300, ACTIVITY_CODE.Search)]);
    frame(st, m, 'near', 0);
    expect([alertTarget(st, m, 300, 300), clickTarget(st, m, 300, 300, 14)]).toEqual([null, { kind: 'drone', id: 5 }]);
  });

  test("its label: the number, then LOST · LAST MEASURED and the time, at the alert priority, at every tier, never dimmed by a selection", () => {
    const st = newLabelState(measure);
    st.hz = 10;
    const m = scene([lostMark(41, 3300, 300, 300, 2800), drone(5, 600, 400, ACTIVITY_CODE.Custody)]);
    for (const tier of ['near', 'mid', 'far'] as const) {
      frame(st, m, tier, 0, { kind: 'drone', id: 5 });
      const labels = labelsOf(st, 'lost');
      expect(labels.map((l) => [l.key, l.text.line1, l.text.line2, l.text.priority]), tier).toEqual([[KEY.lost + 41, 'T041', 'LOST · LAST MEASURED T+04:40', PRIORITY.alert]]);
      // Never dimmed: an alert is the operator's whatever is selected (spec §9 rule 6 keeps alerts whole).
      const i = st.keys.indexOf(KEY.lost + 41);
      expect([st.dim[i], st.b.priority[i]], tier).toEqual([0, PRIORITY.alert]);
    }
    // At another rate its time reads in that rate's clock.
    const fast = newLabelState(measure);
    fast.hz = 20;
    frame(fast, m, 'near', 0);
    expect(labelsOf(fast, 'lost')[0].text.line2).toBe('LOST · LAST MEASURED T+02:20');
  });
});

describe('a click on a label (C5)', () => {
  test('selects the drone or track it names, and for a badge the drone nearest the click', () => {
    const st = newLabelState(measure);
    const searchers = [0, 1, 2, 3, 4].map((k) => drone(k + 20, 500 + 12 * k, 400, ACTIVITY_CODE.Search));
    const m = scene([drone(5, 200, 200, ACTIVITY_CODE.Custody), track(2, 17, 400, 300, true), ...searchers]);
    frame(st, m, 'mid', 0);
    const centre = (kind: keyof typeof KEY) => {
      const i = Array.from(st.keys.subarray(0, st.b.count)).findIndex((k) => k >= KEY[kind] && k < KEY[kind] + KEY_SPAN);
      expect(st.b.slot[i], kind).toBeGreaterThanOrEqual(0);
      return [st.b.x[i] + st.b.w[i] / 2, st.b.y[i] + st.b.h[i] / 2] as const;
    };
    expect(labelTarget(st, m, ...centre('drone'))).toEqual({ kind: 'drone', id: 5 });
    expect(labelTarget(st, m, ...centre('track'))).toEqual({ kind: 'track', origin: 2, seq: 17 });
    const [bx, by] = centre('badge');
    const nearest = searchers.reduce((a, b) => (Math.hypot(b.x - bx, b.y - by) < Math.hypot(a.x - bx, a.y - by) ? b : a));
    expect(labelTarget(st, m, bx, by)).toEqual({ kind: 'drone', id: nearest.a });
    // Off every label: nothing (the stage then picks the symbol, or clears).
    expect(labelTarget(st, m, 790, 590)).toBeNull();
  });

  test('a badge selects one of the drones it stands for, never a labelled drone nearer the click', () => {
    const st = newLabelState(measure);
    // Five searchers badged at the middle tier; a custodian, labelled, just below where the badge sits.
    const searchers = [0, 1, 2, 3, 4].map((k) => drone(k + 20, 500 + 12 * k, 400, ACTIVITY_CODE.Search));
    const m = scene([...searchers, drone(30, 612, 432, ACTIVITY_CODE.Custody)]);
    frame(st, m, 'mid', 0);
    const i = st.keys.indexOf(labelsOf(st, 'badge')[0].key);
    expect(st.b.slot[i]).toBeGreaterThanOrEqual(0);
    const [bx, by] = [st.b.x[i] + st.b.w[i] / 2, st.b.y[i] + st.b.h[i] / 2];
    // The custodian stands nearer the badge's centre than any searcher does.
    expect(Math.hypot(612 - bx, 432 - by)).toBeLessThan(Math.min(...searchers.map((s) => Math.hypot(s.x - bx, s.y - by))));
    expect(labelTarget(st, m, bx, by)).toEqual({ kind: 'drone', id: 24 });
  });

  test("a badge picks from its own screen bucket, never a drone of the next one inside the box round its drones", () => {
    const st = newLabelState(measure);
    // Three searchers in the 96 px bucket from (480, 384), and a fourth just over its right edge (x 576
    // starts the next bucket): inside the box round the three, which their 20 px arches widen past the edge.
    const own = [drone(20, 560, 390, ACTIVITY_CODE.Search), drone(21, 560, 470, ACTIVITY_CODE.Search), drone(22, 568, 450, ACTIVITY_CODE.Search)];
    const m = scene([...own, drone(30, 577, 405, ACTIVITY_CODE.Search)]);
    frame(st, m, 'mid', 0);
    expect(labelsOf(st, 'badge').map((l) => l.text.line1)).toEqual(['3 SEARCHING']);
    const i = st.keys.indexOf(labelsOf(st, 'badge')[0].key);
    // Right of the box (550–578 × 378.5–481.5), level with its center.
    expect([st.b.x[i], st.b.y[i]]).toEqual([584, 421]);
    // At the badge's top-left corner, drone 30 is the nearest drone of all, but not the badge's.
    const [cx, cy] = [584, 421];
    expect(Math.hypot(577 - cx, 405 - cy)).toBeLessThan(Math.min(...own.map((d) => Math.hypot(d.x - cx, d.y - cy))));
    expect(labelTarget(st, m, cx, cy)).toEqual({ kind: 'drone', id: 22 });
  });
});

describe('what a click selects (P8): the symbol under the pointer, then a label, then the nearest symbol', () => {
  test('a symbol an alert label covers is still selected by a click on it', () => {
    // A handover drone boxed in by searchers edge to edge: its alert label finds no free slot, and
    // covers symbols rather than hide (`COVER_PRIORITY`).
    const list: Mark[] = [drone(1, 400, 300, ACTIVITY_CODE.Handover)];
    for (let dx = -120; dx <= 120; dx += 24) {
      for (let dy = -100; dy <= 100; dy += 20) if (dx !== 0 || dy !== 0) list.push(drone(100 + list.length, 400 + dx, 300 + dy, ACTIVITY_CODE.Search));
    }
    const st = newLabelState(measure);
    const m = scene(list);
    frame(st, m, 'mid', 0);
    const i = st.keys.indexOf(KEY.drone + 1);
    expect(st.b.slot[i]).toBeGreaterThanOrEqual(0);
    const [lx0, ly0, lx1, ly1] = [st.b.x[i], st.b.y[i], st.b.x[i] + st.b.w[i], st.b.y[i] + st.b.h[i]];
    // A searcher the label covers, and a point on both.
    const e = cellOf('drone-search') * 4;
    const covered = list.findIndex(
      (d, k) => k > 0 && d.x + EXTENTS[e] < lx1 && d.x + EXTENTS[e + 2] > lx0 && d.y + EXTENTS[e + 1] < ly1 && d.y + EXTENTS[e + 3] > ly0,
    );
    expect(covered).toBeGreaterThan(0);
    const d = list[covered];
    const px = (Math.max(lx0, d.x + EXTENTS[e]) + Math.min(lx1, d.x + EXTENTS[e + 2])) / 2;
    const py = (Math.max(ly0, d.y + EXTENTS[e + 1]) + Math.min(ly1, d.y + EXTENTS[e + 3])) / 2;
    // The label names the handover drone there, but the symbol drawn under the pointer wins.
    expect(labelTarget(st, m, px, py)).toEqual({ kind: 'drone', id: 1 });
    expect(clickTarget(st, m, px, py, 14)).toEqual({ kind: 'drone', id: d.a });
  });

  test('a label wins over a symbol only within the pick radius, and the radius picks where neither is under the pointer', () => {
    // D5 is labelled right of its symbol; a lone searcher, unlabelled, stands just below the label.
    const st = newLabelState(measure);
    const m = scene([drone(5, 200, 200, ACTIVITY_CODE.Custody), drone(9, 236, 221, ACTIVITY_CODE.Search)]);
    frame(st, m, 'mid', 0);
    const i = st.keys.indexOf(KEY.drone + 5);
    // 'D5' is 22 px wide with its padding, one 18 px line, 6 px right of the symbol's 210 px edge.
    expect([st.b.x[i], st.b.y[i], st.b.w[i], st.b.h[i]]).toEqual([216, 191, 22, 18]);
    expect(labelsOf(st, 'drone')).toHaveLength(1);
    // On the label's bottom edge, 13 px above the searcher and outside its symbol's box (from 209.5 px).
    expect(clickTarget(st, m, 236, 208, 14)).toEqual({ kind: 'drone', id: 5 });
    // Inside the searcher's symbol, 3 px below the label: the symbol.
    expect(clickTarget(st, m, 236, 212, 14)).toEqual({ kind: 'drone', id: 9 });
    // Off every label and symbol, 14 px right of the searcher: the radius picks it.
    expect(clickTarget(st, m, 250, 221, 14)).toEqual({ kind: 'drone', id: 9 });
    // Nothing near: nothing (the click clears the selection).
    expect(clickTarget(st, m, 600, 500, 14)).toBeNull();
    // Without the label layer (none mounted), the radius alone.
    expect(clickTarget(null, m, 236, 208, 14)).toEqual({ kind: 'drone', id: 9 });
  });
});

describe('what the label layer keeps clear (D17)', () => {
  test("each symbol's obstacle is its drawn extent, halo included, and the selected one's reaches its ring", () => {
    const st = newLabelState(measure);
    const m = scene([drone(5, 200, 200, ACTIVITY_CODE.Custody), track(2, 1, 400, 300, true, true), track(2, 2, 600, 300, false)]);
    frame(st, m, 'mid', 0);
    const box = (k: number) => Array.from(st.b.ob.subarray(k * 4, k * 4 + 4));
    // The friend-air arch 14 × 17 with a 1 px half-stroke and a 2 px halo; a high-priority
    // track's outer frame; an unheld track's attention mark, its halo 23.2 px above the anchor.
    expect(box(0)).toEqual([190, 188.5, 210, 211.5]);
    expect(box(1)).toEqual([400 - 14.75, 300 - 14.75, 400 + 14.75, 300 + 14.75]);
    box(2).forEach((v, k) => expect(v).toBeCloseTo([600 - 12, 300 - 23.2, 600 + 12, 300 + 12][k], 4));
    // Each label keeps clear of its own symbol's box.
    const d = labelsOf(st, 'drone');
    expect(d).toHaveLength(1);
    expect(st.b.own[0]).toBe(0);
    expect(Array.from(st.b.ref.subarray(0, 4))).toEqual(box(0));
    expect(st.b.x[0]).toBe(210 + 6);

    frame(st, m, 'mid', 1, { kind: 'drone', id: 5 });
    expect(box(0)).toEqual([183, 183, 217, 217]);
  });

  // Under a docked panel a symbol is out of sight (design §3.1): nothing to keep clear, name or count. At the panel's
  // edge, within EDGE_PX, part of it still shows, so its box is kept clear.
  test('a symbol 40 px outside the visible stage is no obstacle, has no label and counts in no badge; one 10 px outside, within the 16 px band, is still an obstacle', () => {
    const st = newLabelState(measure);
    const inside = { left: 320, top: 0, right: 800, bottom: 600 };
    // A custodian, labelled at the middle tier, and three searchers, a badge's worth, all 40 px left of the visible stage.
    const at = (x: number) => [drone(1, x, 200, ACTIVITY_CODE.Custody), ...[2, 3, 4].map((id) => drone(id, x, 300 + 12 * (id - 2), ACTIVITY_CODE.Search))];
    collectLabels(st, scene(at(280)), 'mid', newFocus(), 0, 800, 600, inside);
    expect(st.b.obstacles).toBe(0);
    expect(labelsOf(st, 'drone')).toEqual([]);
    expect(labelsOf(st, 'badge')).toEqual([]);
    // The same four 10 px left of it: each an obstacle at its drawn extent, the custodian labelled, the searchers counted.
    collectLabels(st, scene(at(310)), 'mid', newFocus(), 1, 800, 600, inside);
    expect(st.b.obstacles).toBe(4);
    expect(Array.from(st.b.ob.subarray(0, 4))).toEqual([300, 188.5, 320, 211.5]);
    expect(labelsOf(st, 'drone').map((l) => l.text.line1)).toEqual(['D1']);
    expect(labelsOf(st, 'badge').map((l) => l.text.line1)).toEqual(['3 SEARCHING']);
  });
});

describe('badge figures (D5, spec §9 rule 7)', () => {
  test("change only on the figures' tick: a count that changes between ticks shows at the next", () => {
    const st = newLabelState(measure);
    const six = [0, 1, 2, 3, 4, 5].map((k) => drone(k + 1, 110 + 12 * k, 110, ACTIVITY_CODE.Search));
    frame(st, scene(six), 'mid', 0);
    const first = labelsOf(st, 'badge');
    expect(first.map((l) => l.text.line1)).toEqual(['6 SEARCHING']);
    // A seventh drone joins the cluster before the next tick: the figure holds, the badge is the same, past the queries'
    // QUERY_MS too (the furniture's rate, not the words').
    const seven = [...six, drone(7, 110, 130, ACTIVITY_CODE.Search)];
    frame(st, scene(seven), 'mid', 200);
    expect(labelsOf(st, 'badge')).toEqual(first);
    frame(st, scene(seven), 'mid', QUERY_MS);
    expect(labelsOf(st, 'badge')).toEqual(first);
    frame(st, scene(seven), 'mid', FIGURE_MS - 1);
    expect(labelsOf(st, 'badge')).toEqual(first);
    frame(st, scene(seven), 'mid', FIGURE_MS);
    expect(labelsOf(st, 'badge').map((l) => [l.key, l.text.line1])).toEqual([[first[0].key, '7 SEARCHING']]);
  });

  // A seek frame gets no refresh of its own: the regular tick is the only one, so a dragged timeline
  // changes the figures at most once a second, and a seek's new figures show at the next tick. A drag's seeks land (a
  // slider drag of 120 steps here landed 119 of them, Task 12e): each landing names its tracks again, and nothing more.
  test('while the timeline is dragged, no two refreshes are closer than FIGURE_MS, and figures change only on one; each landing names the tracks by its numbers (Task 12e)', () => {
    const st = newLabelState(measure);
    const six = [0, 1, 2, 3, 4, 5].map((k) => drone(k + 1, 110 + 12 * k, 110, ACTIVITY_CODE.Search));
    // Each seek lands on a scene whose badge count differs from the last one's, and whose number for (21, 64) does too.
    const scenes = [scene([...six, numbered(12, track(21, 64, 400, 300, true))]), scene([...six, drone(7, 110, 130, ACTIVITY_CODE.Search), numbered(15, track(21, 64, 400, 300, true))])];
    const refreshes: number[] = [];
    const changes: number[] = [];
    let shown = '';
    // A seek on every input event, 30 ms apart, for three seconds; each lands a frame.
    for (let k = 0, t = 0; t <= 3000; k++, t += 30) {
      const before = st.refreshedAt;
      landed(st, scenes[k % 2], t, storeFrame(1000 + k));
      if (st.refreshedAt !== before) refreshes.push(t);
      const text = labelsOf(st, 'badge')[0].text.line1;
      if (text !== shown) {
        changes.push(t);
        shown = text;
      }
      expect(labelsOf(st, 'track')[0].text.line1, `the landing at ${t} ms`).toBe(k % 2 === 0 ? 'T012' : 'T015');
    }
    expect(refreshes.length).toBeGreaterThanOrEqual(3);
    for (let n = 1; n < refreshes.length; n++) expect(refreshes[n] - refreshes[n - 1]).toBeGreaterThanOrEqual(FIGURE_MS);
    for (const t of changes) expect(refreshes).toContain(t);
  });

  // Rendering on demand (Task 8b): a frame that did not refresh the figures, or read the furniture, leaves them for a frame
  // that may never come. The layer asks for one when they are next due, and none once a frame refreshed both.
  test('a frame that left the figures or the furniture unread asks for one more when they fall due; one that read both asks for none', () => {
    const st = newLabelState(measure);
    const six = [0, 1, 2, 3, 4, 5].map((k) => drone(k + 1, 110 + 12 * k, 110, ACTIVITY_CODE.Search));
    frame(st, scene(six), 'mid', 1000);
    // Read at 1000 ms, figures and furniture alike: nothing is owed.
    expect(labelFrameDue(st.refreshedAt, 1000, 1000)).toBeNull();
    // A seek lands 200 ms later: its figures wait for their tick (FIGURE_MS); the furniture read falls due first.
    frame(st, scene([...six, drone(7, 110, 130, ACTIVITY_CODE.Search)]), 'mid', 1200);
    expect(labelsOf(st, 'badge')[0].text.line1).toBe('6 SEARCHING');
    expect(labelFrameDue(st.refreshedAt, 1000, 1200)).toBe(1000 + QUERY_MS);
    // That frame reads the furniture alone, the figures held; the figures' frame follows, and owes nothing.
    frame(st, scene([...six, drone(7, 110, 130, ACTIVITY_CODE.Search)]), 'mid', 1000 + QUERY_MS);
    expect(labelsOf(st, 'badge')[0].text.line1).toBe('6 SEARCHING');
    expect(labelFrameDue(st.refreshedAt, 1000 + QUERY_MS, 1000 + QUERY_MS)).toBe(1000 + FIGURE_MS);
    frame(st, scene([...six, drone(7, 110, 130, ACTIVITY_CODE.Search)]), 'mid', 1000 + FIGURE_MS);
    expect(labelsOf(st, 'badge')[0].text.line1).toBe('7 SEARCHING');
    expect(labelFrameDue(st.refreshedAt, 1000 + FIGURE_MS, 1000 + FIGURE_MS)).toBeNull();
    // The two reads fall due apart now: the frame is owed at the first.
    expect(labelFrameDue(1400, 1100, 1450)).toBe(1100 + QUERY_MS);
    expect(labelFrameDue(1450, 1100, 1450)).toBe(1100 + QUERY_MS);
    expect(labelFrameDue(1100, 1450, 1450)).toBe(1100 + FIGURE_MS);
  });

  /**
   * The label layer's cadence as its driver runs it: each frame reads the furniture when `readsFurniture` says, refreshes
   * the figures on their tick (`FIGURE_MS`, `collectLabels`), then owes the frame `labelFrameDue` names. Replays `frames`
   * (each a time and whether the visible stage moved), then only the owed frames, each drawn `latency` ms after it falls
   * due: the owed frames drawn, 100 at most. The loop stops on its own, with nothing owed, never at its cap.
   */
  function owedAfter(frames: [number, boolean][], latency: number): number {
    let [refreshedAt, chromeAt] = [-Infinity, -Infinity];
    let due: number | null = null;
    const draw = (now: number, stageMoved: boolean) => {
      if (readsFurniture(refreshedAt, chromeAt, now, stageMoved)) chromeAt = now;
      if (now - refreshedAt >= FIGURE_MS) refreshedAt = now;
      due = labelFrameDue(refreshedAt, chromeAt, now);
    };
    for (const [t, moved] of frames) draw(t, moved);
    let owed = 0;
    while (due !== null && owed < 100) {
      owed++;
      draw(due + latency, false);
    }
    expect(owed, 'the owed frames end on their own, never at the cap').toBeLessThan(3);
    expect(due, 'nothing owed once they end').toBeNull();
    return owed;
  }

  // Task 8b review C1: a stage change reads the furniture at once, off the figures' tick. Read apart, the two owed frames by
  // turns, one reading each, for ever: a paused canvas drew about 4 frames a second. With two rates (D4) the furniture is
  // read every QUERY_MS too, so a paused canvas may owe two frames, one furniture read and one figure refresh, then none.
  test('the furniture is read whenever the figures are, and every QUERY_MS besides: a stage change off their tick owes two frames at most (one furniture read, one figure refresh), then none, paused or after playing', () => {
    // The case that needs two: a refresh at 1,000 ms, a stage change at 1,200 ms, paused at 1,300 ms. The furniture falls
    // due at 1,700 ms, the figures at 2,000 ms.
    expect(owedAfter([[1000, false], [1200, true], [1300, false]], 16)).toBe(2);
    // Paused: a frame reads both at 0; a card opens (or closes, Esc) 200 ms later.
    for (const latency of [16, 200, 1100]) expect(owedAfter([[0, false], [200, true]], latency), `paused, ${latency} ms a frame`).toBeLessThanOrEqual(2);
    // Playing at 60 Hz: a click opens the card at some point of the figures' tick, then the run is paused, 100 ms after
    // the click or at 2.5 s.
    for (let click = 1000; click < 1000 + FIGURE_MS; click += 37) {
      for (const pause of [click + 100, 2500]) {
        const frames: [number, boolean][] = [];
        for (let t = 0; t <= pause; t += 1000 / 60) frames.push([t, Math.abs(t - click) < 1000 / 120]);
        for (const latency of [16, 200]) expect(owedAfter(frames, latency), `click at ${click} ms, paused at ${pause} ms, ${latency} ms a frame`).toBeLessThanOrEqual(2);
      }
    }
  });

  test('stand for the drones the tier leaves unlabelled: searchers at the middle tier, every drone at the far tier', () => {
    const st = newLabelState(measure);
    const m = scene([
      drone(1, 110, 110, ACTIVITY_CODE.Search),
      drone(2, 130, 110, ACTIVITY_CODE.Search),
      drone(3, 150, 110, ACTIVITY_CODE.Custody),
      drone(4, 170, 110, ACTIVITY_CODE.Search),
    ]);
    frame(st, m, 'mid', 0);
    expect(labelsOf(st, 'badge').map((l) => l.text.line1)).toEqual(['3 SEARCHING']);
    expect(labelsOf(st, 'drone').map((l) => l.text.line1)).toEqual(['D3']);
    frame(st, m, 'far', 1);
    expect(labelsOf(st, 'badge').map((l) => l.text.line1)).toEqual(['1 CUSTODY · 3 SEARCHING']);
    expect(labelsOf(st, 'drone')).toEqual([]);
  });

  test('sit beside their cluster, clear of every drone in it', () => {
    const st = newLabelState(measure);
    const m = scene([0, 1, 2, 3].map((k) => drone(k + 1, 110 + 14 * k, 120 + 6 * k, ACTIVITY_CODE.Search)));
    frame(st, m, 'mid', 0);
    const i = st.keys.indexOf(labelsOf(st, 'badge')[0].key);
    // The badge's reference box is the cluster's: the union of its drones' boxes.
    expect(Array.from(st.b.ref.subarray(i * 4, i * 4 + 4))).toEqual([100, 108.5, 162, 149.5]);
    expect(st.b.slot[i]).toBe(0);
    expect(st.b.x[i]).toBe(162 + 6);
  });
});

// PR #10's CI fix: the figure clock's hook for the browser tests (`window.__skeinFigureClock`). Unset, it is the shipped clock,
// which every other test here runs on; a smoke test lengthens it (the swarm test's drag windows) or holds it (the jump test's
// jump back), and puts it back after.
describe("the figure clock's test hook (`figureClock`; PR #10's CI fix)", () => {
  /** Runs `body` with the clock's period at `ms`, then puts the period back, whatever happens. */
  const withClock = (ms: number, body: () => void) => {
    const before = figureClock.ms;
    figureClock.ms = ms;
    try {
      body();
    } finally {
      figureClock.ms = before;
    }
  };
  const six = [0, 1, 2, 3, 4, 5].map((k) => drone(k + 1, 110 + 12 * k, 110, ACTIVITY_CODE.Search));
  const seven = [...six, drone(7, 110, 130, ACTIVITY_CODE.Search)];
  /** The cluster's six or seven drones and track (21, 64) numbered `num`. */
  const at = (num: number, joined = false) => scene([...(joined ? seven : six), numbered(num, track(21, 64, 400, 300, true))]);
  const shown = (st: LabelState) => [labelsOf(st, 'badge')[0].text.line1, labelsOf(st, 'track')[0].text.line1];

  test('unset, it is the shipped clock: FIGURE_MS, the period every other test here runs on, each refresh a tick it counts', () => {
    expect(figureClock.ms).toBe(FIGURE_MS);
    const st = newLabelState(measure);
    const ticks = figureClock.ticks;
    frame(st, scene(six), 'mid', 0);
    frame(st, scene(seven), 'mid', FIGURE_MS - 1);
    expect(labelsOf(st, 'badge')[0].text.line1).toBe('6 SEARCHING');
    frame(st, scene(seven), 'mid', FIGURE_MS);
    expect(labelsOf(st, 'badge')[0].text.line1).toBe('7 SEARCHING');
    expect(figureClock.ticks - ticks).toBe(2);
    expect(labelFrameDue(FIGURE_MS, FIGURE_MS, FIGURE_MS + 1)).toBe(FIGURE_MS + QUERY_MS);
    expect(labelFrameDue(FIGURE_MS, FIGURE_MS + QUERY_MS, FIGURE_MS + QUERY_MS)).toBe(2 * FIGURE_MS);
    expect(readsFurniture(0, 900, FIGURE_MS, false)).toBe(true);
  });

  test("lengthened, the texts refresh no faster than its period, and the frame owed and the furniture read follow it; a drag's landings still name the tracks at once", () => {
    const period = 3 * FIGURE_MS;
    withClock(period, () => {
      const st = newLabelState(measure);
      frame(st, scene(six), 'mid', 0);
      frame(st, scene(seven), 'mid', period - 1);
      expect(labelsOf(st, 'badge')[0].text.line1).toBe('6 SEARCHING');
      // Owed at the period, not at FIGURE_MS; the furniture read rides it, and QUERY_MS besides.
      expect(labelFrameDue(0, period - 1, period - 1)).toBe(period);
      expect(readsFurniture(0, 900, FIGURE_MS, false)).toBe(false);
      expect(readsFurniture(0, 900, 900 + QUERY_MS, false)).toBe(true);
      expect(readsFurniture(0, period - 1, period, false)).toBe(true);
      frame(st, scene(seven), 'mid', period);
      expect(labelsOf(st, 'badge')[0].text.line1).toBe('7 SEARCHING');
      // A drag, a seek landing every 30 ms for three periods, each on a scene whose badge count and number for (21, 64) differ
      // from the last one's: the refreshes a period apart, the figures changing only on one, each landing naming the track.
      const dragged = newLabelState(measure);
      const refreshes: number[] = [];
      const changes: number[] = [];
      let badge = '';
      for (let k = 0, t = 0; t <= 3 * period; k++, t += 30) {
        const before = dragged.refreshedAt;
        landed(dragged, k % 2 === 0 ? at(12) : at(15, true), t, storeFrame(1000 + k));
        if (dragged.refreshedAt !== before) refreshes.push(t);
        const [text, name] = shown(dragged);
        if (text !== badge) {
          changes.push(t);
          badge = text;
        }
        expect(name, `the landing at ${t} ms`).toBe(k % 2 === 0 ? 'T012' : 'T015');
      }
      expect(refreshes.length).toBeGreaterThanOrEqual(3);
      for (let n = 1; n < refreshes.length; n++) expect(refreshes[n] - refreshes[n - 1]).toBeGreaterThanOrEqual(period);
      for (const t of changes) expect(refreshes).toContain(t);
    });
  });

  test("held (Infinity), nothing refreshes on time and no frame is owed for the figures, the furniture still read every QUERY_MS; only a landing names a track again, so a name the landing does not give stays (the jump test's premise)", () => {
    withClock(Infinity, () => {
      const st = newLabelState(measure);
      const ticks = figureClock.ticks;
      // The layer's first frame reads all the same: nothing was read before it.
      landed(st, at(12), 0, storeFrame(5800));
      expect(shown(st)).toEqual(['6 SEARCHING', 'T012']);
      expect(figureClock.ticks - ticks).toBe(1);
      // Ten minutes of frames that show no landing, a seventh drone in the cluster and (21, 64) T015 now: nothing changes.
      for (const t of [FIGURE_MS, 10 * FIGURE_MS, 600_000]) landed(st, at(15, true), t, null);
      expect(shown(st)).toEqual(['6 SEARCHING', 'T012']);
      expect(figureClock.ticks - ticks).toBe(1);
      // No frame owed for the figures, however long after; the furniture's at QUERY_MS, and none once it is read.
      expect(labelFrameDue(0, 600_000, 600_000)).toBeNull();
      expect(labelFrameDue(0, 600_000 - 100, 600_000)).toBe(600_000 - 100 + QUERY_MS);
      expect(readsFurniture(0, 600_000, 600_000 + QUERY_MS - 1, false)).toBe(false);
      expect(readsFurniture(0, 600_000, 600_000 + QUERY_MS, false)).toBe(true);
      // A landing names (21, 64) by the landed tick's number, and nothing else: the badge's figure stays held, no tick struck.
      landed(st, at(15, true), 600_100, storeFrame(5690));
      expect(shown(st)).toEqual(['6 SEARCHING', 'T015']);
      expect(figureClock.ticks - ticks).toBe(1);
    });
    // Put back, the next frame is a tick.
    const st = newLabelState(measure);
    landed(st, at(12), 0, storeFrame(5800));
    landed(st, at(15, true), FIGURE_MS, null);
    expect(shown(st)).toEqual(['7 SEARCHING', 'T015']);
  });
});

describe('the altitude figure (D20, spec §7.2)', () => {
  test('every drone label shows it at the near tier, and the selected drone at every tier', () => {
    const st = newLabelState(measure);
    const m = scene([drone(12, 300, 300, ACTIVITY_CODE.Custody, 184), drone(13, 500, 300, ACTIVITY_CODE.Search, 247)]);
    const text = (id: number) => labelsOf(st, 'drone').find((l) => l.key === KEY.drone + id)?.text;
    frame(st, m, 'near', 0);
    expect([text(12)?.line2, text(13)?.line2]).toEqual(['180 M AGL', '250 M AGL']);
    frame(st, m, 'mid', 1);
    expect(text(12)?.line2).toBe('');
    expect(text(13)).toBeUndefined();
    // Selecting shows the figure at once, not at the next tick: a selection is not a figure.
    const selected: Selection = { kind: 'drone', id: 12 };
    frame(st, m, 'mid', 2, selected);
    expect(text(12)).toMatchObject({ line1: 'D12', line2: '180 M AGL' });
    expect(st.b.priority[st.keys.indexOf(KEY.drone + 12)]).toBe(PRIORITY.selected);
    frame(st, m, 'far', 3, { kind: 'drone', id: 13 });
    expect(text(13)).toMatchObject({ line1: 'D13', line2: '250 M AGL' });
    expect(text(12)).toBeUndefined();
  });
});

describe('a silent drone (M2 §9, OD22)', () => {
  test("its flags are in its text's key, above every identity: drone 5 silent and drone 6 heard in one frame read their own texts, and drone 5 heard on the next frame reads its heard text at once", () => {
    const st = newLabelState(measure);
    const text = (id: number) => labelsOf(st, 'drone').find((l) => l.key === KEY.drone + id)?.text;
    frame(st, scene([silentDrone(5, 300, 300, ACTIVITY_CODE.Custody, 42), drone(6, 500, 300, ACTIVITY_CODE.Custody)]), 'near', 0);
    expect(text(5)).toEqual({ line1: 'D5', mono: true, line2: 'LAST 0:42 · 180 M AGL', tone: 'attention', priority: PRIORITY.alert });
    expect(text(6)).toEqual({ line1: 'D6', mono: true, line2: '180 M AGL', tone: 'plain', priority: PRIORITY.held });
    // 100 ms on, inside the figures' refresh: heard again, its text is its heard one on this frame; its label keeps its key.
    frame(st, scene([drone(5, 300, 300, ACTIVITY_CODE.Custody), drone(6, 500, 300, ACTIVITY_CODE.Custody)]), 'near', 100);
    expect([text(5)?.line2, text(5)?.tone, text(6)?.line2]).toEqual(['180 M AGL', 'plain', '180 M AGL']);
    // Its age figure keeps the figures' 1 Hz, as a stale track's does (spec §9 rule 7).
    frame(st, scene([silentDrone(5, 300, 300, ACTIVITY_CODE.Custody, 42)]), 'near', 200);
    frame(st, scene([silentDrone(5, 300, 300, ACTIVITY_CODE.Custody, 43.5)]), 'near', 300);
    expect(text(5)?.line2).toBe('LAST 0:42 · 180 M AGL');
    frame(st, scene([silentDrone(5, 300, 300, ACTIVITY_CODE.Custody, 43.5)]), 'near', FIGURE_MS);
    expect(text(5)?.line2).toBe('LAST 0:43 · 180 M AGL');
    // The flags stand above the tiers too, within one figure period: silent at the middle tier, then heard at the near tier,
    // drone 5 reads its heard text (flags under the tier terms, its silent middle-tier text would answer for its heard near one).
    const tiers = newLabelState(measure);
    const tierText = () => labelsOf(tiers, 'drone').find((l) => l.key === KEY.drone + 5)?.text;
    frame(tiers, scene([silentDrone(5, 300, 300, ACTIVITY_CODE.Custody, 42)]), 'mid', 0);
    expect(tierText()?.line2).toBe('LAST 0:42');
    frame(tiers, scene([drone(5, 300, 300, ACTIVITY_CODE.Custody)]), 'near', 100);
    expect(tierText()?.line2).toBe('180 M AGL');
    // The grouped bit is in the key: a lone silent drone labeled at the middle tier, then grouped within the same period, has no
    // label of its own, its group's label standing for it (U4).
    const grouped = newLabelState(measure);
    frame(grouped, scene([silentDrone(5, 300, 300, ACTIVITY_CODE.Custody, 42)]), 'mid', 0);
    expect(labelsOf(grouped, 'drone').map((l) => l.text.line2)).toEqual(['LAST 0:42']);
    frame(grouped, scene([silentDrone(5, 300, 300, ACTIVITY_CODE.Custody, 42, true)]), 'mid', 100);
    expect(labelsOf(grouped, 'drone')).toEqual([]);
  });

  test("badged, an ungrouped silent drone counts out, never as its activity; a grouped one counts in no badge, at any tier, its group's label standing for it (design batch Q1)", () => {
    const st = newLabelState(measure);
    const heard = [drone(1, 110, 110, ACTIVITY_CODE.Search), drone(2, 130, 110, ACTIVITY_CODE.Custody), drone(6, 130, 130, ACTIVITY_CODE.Search), drone(7, 170, 130, ACTIVITY_CODE.Search)];
    const alone = silentDrone(3, 150, 110, ACTIVITY_CODE.Custody, 42);
    // Drones 4 and 5 silent in a group of two or more (`DRONE_GROUPED`); drone 4 the furthest east, so it would widen the box.
    const grouped = [silentDrone(4, 185, 110, ACTIVITY_CODE.Search, 30, true), silentDrone(5, 150, 130, ACTIVITY_CODE.Custody, 30, true)];
    const m = scene([...heard, alone, ...grouped]);
    frame(st, m, 'far', 0);
    expect(labelsOf(st, 'badge').map((l) => l.text.line1)).toEqual(['1 CUSTODY · 3 SEARCHING · 1 OUT']);
    expect(labelsOf(st, 'drone')).toEqual([]);
    /** The badge's text and the box it stands beside (x0, y0, x1, y1). */
    const badge = (s: LabelState) => {
      const i = s.keys.indexOf(labelsOf(s, 'badge')[0].key);
      return [s.texts[i]!.line1, ...s.b.ref.subarray(i * 4, i * 4 + 4)];
    };
    // Neither its count nor its box: the same frame without the grouped drones draws the same badge.
    const without = newLabelState(measure);
    frame(without, scene([...heard, alone]), 'far', 0);
    expect(badge(st)).toEqual(badge(without));
    // The middle tier: the holding drone and the silent one alone in its group keep their labels; the three searchers are
    // badged, and the two grouped ones are in no badge.
    frame(st, m, 'mid', 1);
    expect(labelsOf(st, 'drone').map((l) => [l.text.line1, l.text.line2])).toEqual([
      ['D2', ''],
      ['D3', 'LAST 0:42'],
    ]);
    expect(labelsOf(st, 'badge').map((l) => l.text.line1)).toEqual(['3 SEARCHING']);
    // Out alone makes a badge when there are enough ungrouped ones; grouped, as many make none.
    const out = newLabelState(measure);
    frame(out, scene([0, 1, 2].map((k) => silentDrone(k + 1, 110 + 20 * k, 110, ACTIVITY_CODE.Custody, 10))), 'far', 0);
    expect(labelsOf(out, 'badge').map((l) => l.text.line1)).toEqual(['3 OUT']);
    const group = newLabelState(measure);
    frame(group, scene([0, 1, 2].map((k) => silentDrone(k + 1, 110 + 20 * k, 110, ACTIVITY_CODE.Custody, 10, true))), 'far', 0);
    expect(labelsOf(group, 'badge')).toEqual([]);
  });

  test("with a heard drone selected on a crowded stage, an ungrouped silent drone's own label keeps its rank and is placed over the symbols (the cover pass), at mid and at near; a grouped one's, at its own rank under the cover pass, finds no place there and counts no hidden alert, its group's label carrying the alert (Task 12b review, Q3's reasoning; the controller's ruling on Task 13)", () => {
    // A 240 × 160 px stage tiled with heard idle drones every 16 px, the silent drone in its middle: every place a label could
    // stand lies over a symbol, so only a label of the cover priority (the alert's) is placed. Heard drone 9, selected,
    // relates to nothing of drone 50's.
    for (const [tier, grouped, rank, placed] of [
      ['mid', false, PRIORITY.alert, true],
      ['near', false, PRIORITY.alert, true],
      ['near', true, PRIORITY.grouped, false],
    ] as const) {
      const list: Mark[] = [];
      for (let y = 8; y < 160; y += 16) for (let x = 8; x < 240; x += 16) list.push(drone(100 + list.length, x, y, ACTIVITY_CODE.Idle));
      list.push(drone(9, 40, 40, ACTIVITY_CODE.Idle), silentDrone(50, 120, 80, ACTIVITY_CODE.Custody, 42, grouped));
      const writes = { n: 0 };
      const host = node(writes) as unknown as HTMLElement;
      const st = newLabelState(measure);
      frame(st, scene(list), tier, 0, { kind: 'drone', id: 9 }, 240, 160);
      writeLabels(st, fakePool(writes), host, tier);
      const i = st.keys.indexOf(KEY.drone + 50);
      // Its words dimmed, its rank kept (the alert's, or a grouped drone's own), placed by the cover pass or left out, and
      // no alert counted hidden.
      expect([st.dim[i], st.b.priority[i], st.b.slot[i] >= 0, host.dataset.hiddenHigh], `${tier}${grouped ? ', grouped' : ''}`).toEqual([1, rank, placed, '0']);
    }
  });

  test("the rank kept is the silent drone's and the group's alone: a HANDOVER label the selection does not relate to still drops DIMMED_PENALTY below the alert's (Task 12b review)", () => {
    const st = newLabelState(measure);
    frame(st, scene([drone(9, 100, 100, ACTIVITY_CODE.Idle), drone(4, 300, 200, ACTIVITY_CODE.Handover), silentDrone(5, 500, 300, ACTIVITY_CODE.Custody, 42)]), 'mid', 0, { kind: 'drone', id: 9 });
    const at = (id: number) => {
      const i = st.keys.indexOf(KEY.drone + id);
      return [st.texts[i]!.line2, st.dim[i], st.b.priority[i], st.base[i]];
    };
    expect(at(4)).toEqual(['HANDOVER', 1, PRIORITY.alert - 2, PRIORITY.alert]);
    expect(at(5)).toEqual(['LAST 0:42', 1, PRIORITY.alert, PRIORITY.alert]);
  });

  test("at the near tier a grouped drone's own label stands at PRIORITY.grouped, dimmed or not (Task 12b's rule at its rank), an ungrouped one's at the alert, a HANDOVER label dimmed DIMMED_PENALTY below the alert; selected, a grouped drone's is the selection's (the controller's ruling on Task 13)", () => {
    const list = [drone(9, 100, 100, ACTIVITY_CODE.Idle), drone(4, 300, 200, ACTIVITY_CODE.Handover), silentDrone(5, 500, 300, ACTIVITY_CODE.Custody, 42), silentDrone(6, 700, 400, ACTIVITY_CODE.Search, 42, true)];
    const rankOf = (selection: Selection | null) => {
      const st = newLabelState(measure);
      frame(st, scene(list), 'near', 0, selection);
      return (id: number) => {
        const i = st.keys.indexOf(KEY.drone + id);
        return [st.dim[i], st.b.priority[i], st.base[i]];
      };
    };
    const none = rankOf(null);
    expect([none(5), none(6)]).toEqual([
      [0, PRIORITY.alert, PRIORITY.alert],
      [0, PRIORITY.grouped, PRIORITY.grouped],
    ]);
    const heard = rankOf({ kind: 'drone', id: 9 });
    expect([heard(4), heard(5), heard(6)]).toEqual([
      [1, PRIORITY.alert - 2, PRIORITY.alert],
      [1, PRIORITY.alert, PRIORITY.alert],
      [1, PRIORITY.grouped, PRIORITY.grouped],
    ]);
    expect(rankOf({ kind: 'drone', id: 6 })(6)).toEqual([0, PRIORITY.selected, PRIORITY.selected]);
  });
});

describe("an out-of-contact group's label (M2 §9, U4)", () => {
  /**
   * A display frame of two groups, D2 and D3 silent in the group labeled 2 (index 0) and D5, D6 and D7 in the group labeled 5
   * (index 1), and D9 heard: the groups the label layer dims by. Group 5's label is neither its size nor its index.
   */
  function groupsFrame() {
    const c = newFrameCache();
    [
      [2, 1, 2],
      [3, 1, 2],
      [5, 1, 5],
      [6, 1, 5],
      [7, 1, 5],
      [9, 0, 0],
    ].forEach(([id, silent, group], i) => {
      c.fleet.set([id, 100 * i, 0, 300, 61], i * FLEET_STRIDE);
      c.contact.set([id, silent, 3, -1, -1, 0, group], i * CONTACT_STRIDE);
    });
    c.fleetCount = c.contactCount = 6;
    collectGroups(c);
    return c;
  }
  /** Group 5's anchor as `writeSymbols` marks it: its label in `a`, its size in `b`, its newest heartbeat in `value`. */
  const anchor = (x: number, y: number): Mark => ({ kind: MARK.group, a: 5, b: 3, x, y, cell: cellOf('group-anchor'), value: 61.4 });

  test('`3 OUT` over `LAST 1:01` at the alert priority at every tier, keyed by its group\'s label; its anchor is no obstacle, and a click on it selects nothing', () => {
    const groups = groupsFrame();
    expect([groups.groups, ...groups.groupLabel.subarray(0, 2), ...groups.groupSize.subarray(0, 2)]).toEqual([2, 2, 5, 2, 3]);
    for (const tier of ['far', 'mid', 'near'] as const) {
      const st = newLabelState(measure);
      collectLabels(st, scene([anchor(400, 200)]), tier, newFocus(), 0, 800, 600, undefined, '', undefined, null, groups);
      placeLabels(st, 800, 600);
      expect(labelsOf(st, 'group'), tier).toEqual([{ key: KEY.group + 5, text: { line1: '3 OUT', mono: false, line2: 'LAST 1:01', tone: 'attention', priority: PRIORITY.alert } }]);
      expect([st.b.obstacles, st.b.priority[0], st.dim[0]], tier).toEqual([0, PRIORITY.alert, 0]);
      // Placed, and naming nothing to select or to open (`labelTarget`, `alertTarget`).
      expect(st.b.slot[0], tier).toBeGreaterThanOrEqual(0);
      const [cx, cy] = [st.b.x[0] + st.b.w[0] / 2, st.b.y[0] + st.b.h[0] / 2];
      expect([labelTarget(st, scene([anchor(400, 200)]), cx, cy), alertTarget(st, scene([anchor(400, 200)]), cx, cy)], tier).toEqual([null, null]);
    }
    expect(countsHidden(PRIORITY.alert)).toBe(true);
  });

  test("its words dimmed while the selection relates to none of its drones (the outlines' rule, `groupRelated`, on its own group found by label), its rank kept; full while it selects one (design batch Q3)", () => {
    const groups = groupsFrame();
    const dimOf = (selection: Selection | null) => {
      const st = newLabelState(measure);
      const f = newFocus();
      updateFocus(f, selection, NO_LINKS);
      collectLabels(st, scene([anchor(400, 200)]), 'mid', f, 0, 800, 600, undefined, '', undefined, null, groups);
      return [st.dim[0], st.b.priority[0], st.base[0]];
    };
    expect(dimOf(null)).toEqual([0, PRIORITY.alert, PRIORITY.alert]);
    // D6 is one of group 5's drones: full. D3 is the other group's: group 5's label dims its words, as the other group's would not.
    expect(dimOf({ kind: 'drone', id: 6 })).toEqual([0, PRIORITY.alert, PRIORITY.alert]);
    expect(dimOf({ kind: 'drone', id: 3 })).toEqual([1, PRIORITY.alert, PRIORITY.alert]);
    // A heard drone or a track relates to none of them: dimmed, at the alert priority still (no `DIMMED_PENALTY`), so it
    // keeps the cover pass, and an alert when left out (`countsHidden`).
    expect(dimOf({ kind: 'drone', id: 9 })).toEqual([1, PRIORITY.alert, PRIORITY.alert]);
    expect(dimOf({ kind: 'track', origin: 1, seq: 1 })).toEqual([1, PRIORITY.alert, PRIORITY.alert]);
  });

  test('with a heard drone selected on a crowded stage, the group label is placed over the symbols (the cover pass), and no alert is hidden (design batch Q3)', () => {
    const groups = groupsFrame();
    // A 240 × 160 px stage tiled with heard idle drones every 16 px, the anchor in its middle: every place a label could stand
    // lies over a symbol, so only a label of the cover priority (`COVER_PRIORITY`, the alert's) is placed. Heard drone 9,
    // selected, relates to none of group 5's drones.
    const list: Mark[] = [];
    for (let y = 8; y < 160; y += 16) for (let x = 8; x < 240; x += 16) list.push(drone(100 + list.length, x, y, ACTIVITY_CODE.Idle));
    list.push(drone(9, 40, 40, ACTIVITY_CODE.Idle), anchor(120, 80));
    const writes = { n: 0 };
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    const f = newFocus();
    updateFocus(f, { kind: 'drone', id: 9 }, NO_LINKS);
    collectLabels(st, scene(list), 'mid', f, 0, 240, 160, undefined, '', undefined, null, groups);
    placeLabels(st, 240, 160);
    writeLabels(st, fakePool(writes), host, 'mid');
    const i = st.keys.indexOf(KEY.group + 5);
    // Its words dimmed, its rank kept, placed, and no alert counted hidden.
    expect([st.dim[i], st.b.priority[i], st.b.slot[i] >= 0, host.dataset.hiddenHigh]).toEqual([1, PRIORITY.alert, true, '0']);
  });

  /**
   * At the near tier, on a `w × h` stage: group 5's anchor, its member D6 29 px below it (the label lift), and `extra` marks;
   * the group label's and D6's own label's rank, place and the hidden alerts counted.
   */
  function groupAndMember(w: number, h: number, extra: Mark[]) {
    const writes = { n: 0 };
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    const [ax, ay] = [w / 2, h / 2];
    collectLabels(st, scene([...extra, anchor(ax, ay), silentDrone(6, ax, ay + 29, ACTIVITY_CODE.Search, 61, true)]), 'near', newFocus(), 0, w, h, undefined, '', undefined, null, groupsFrame());
    placeLabels(st, w, h);
    writeLabels(st, fakePool(writes), host, 'near');
    const at = (key: number) => {
      const i = st.keys.indexOf(key);
      return [st.b.priority[i], st.b.slot[i] >= 0];
    };
    return { group: at(KEY.group + 5), member: at(KEY.drone + 6), hiddenHigh: host.dataset.hiddenHigh };
  }

  test("at the near tier a member's own label and its group's compete, the group's first: on a stage crowded with symbols only the group's, at the alert, is placed (the cover pass), and the member left out counts no hidden alert; with no place for either, the group's counts 1 and an ungrouped silent drone's 1 more (the controller's ruling on Task 13: Far Valleys' near-tier crowding)", () => {
    // A 240 × 160 px stage tiled with heard idle drones every 16 px: every place a label could stand lies over a symbol.
    const tiled: Mark[] = [];
    for (let y = 8; y < 160; y += 16) for (let x = 8; x < 240; x += 16) tiled.push(drone(100 + tiled.length, x, y, ACTIVITY_CODE.Idle));
    expect(groupAndMember(240, 160, tiled)).toEqual({ group: [PRIORITY.alert, true], member: [PRIORITY.grouped, false], hiddenHigh: '0' });
    // A stage too small for any label: the group's is a hidden alert; its member's is not; an ungrouped silent drone's is.
    expect(groupAndMember(30, 20, [])).toEqual({ group: [PRIORITY.alert, false], member: [PRIORITY.grouped, false], hiddenHigh: '1' });
    expect(groupAndMember(30, 20, [silentDrone(8, 5, 5, ACTIVITY_CODE.Search, 61)]).hiddenHigh).toBe('2');
  });
});

describe("the group label never covers its own members (Task 16; the design review's STOP 2)", () => {
  /**
   * A display frame whose group labeled `label` holds the silent drones `ids`: the members by which it is found; and each of
   * `others`, `[label, ids]`, another group of silent drones. Its rows ascend by id, as a frame's do.
   */
  function memberFrame(label: number, ids: number[], others: [number, number[]][] = []) {
    const c = newFrameCache();
    const rows = [[label, ids] as [number, number[]], ...others].flatMap(([l, group]) => group.map((id) => [id, l])).sort((p, q) => p[0] - q[0]);
    rows.forEach(([id, l], i) => {
      c.fleet.set([id, 100 * i, 0, 300, 61], i * FLEET_STRIDE);
      c.contact.set([id, 1, 3, -1, -1, 0, l], i * CONTACT_STRIDE);
    });
    c.fleetCount = c.contactCount = rows.length;
    collectGroups(c);
    return c;
  }
  /** A group's anchor as `writeSymbols` marks it, with its anchor member's id in `num` (Task 12c's choice; 0 for none). */
  const groupMark = (x: number, y: number, anchorMember: number, label = 5, size = 3): Mark => ({ kind: MARK.group, a: label, b: size, x, y, cell: cellOf('group-anchor'), value: 61.4, num: anchorMember });
  const member = (id: number, x: number, y: number): Mark => silentDrone(id, x, y, ACTIVITY_CODE.Search, 61, true);
  /** A mark's cell box as the symbol layer writes it (`EXTENTS`): its frame, its NE badge and its halo. */
  const cellBox = (k: Mark): number[] => {
    const e = k.cell * 4;
    return [k.x + EXTENTS[e], k.y + EXTENTS[e + 1], k.x + EXTENTS[e + 2], k.y + EXTENTS[e + 3]];
  };
  /** A mark's box while it is selected: its cell box grown to the selection ring's (`EXTENTS`), as the symbol layer draws it. */
  const ringBox = (k: Mark): number[] => {
    const [e, r] = [k.cell * 4, cellOf('selection') * 4];
    return [k.x + Math.min(EXTENTS[e], EXTENTS[r]), k.y + Math.min(EXTENTS[e + 1], EXTENTS[r + 1]), k.x + Math.max(EXTENTS[e + 2], EXTENTS[r + 2]), k.y + Math.max(EXTENTS[e + 3], EXTENTS[r + 3])];
  };
  /** Whether two boxes (x0, y0, x1, y1) overlap; touching edges do not, as the solver reads them. */
  const meets = (a: number[], b: number[]) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  /** A `w × h` px stage tiled every 16 px with `tile(id, x, y)`, ids from 100: every place a label could stand covers one. */
  const tiledStage = (tile: (id: number, x: number, y: number) => Mark, w = 240, h = 160): Mark[] => {
    const tiled: Mark[] = [];
    for (let y = 8; y < h; y += 16) for (let x = 8; x < w; x += 16) tiled.push(tile(100 + tiled.length, x, y));
    return tiled;
  };
  /** Group `label`'s hard obstacles and other anchors in `list` on an 800 × 600 stage at the middle tier (`collectLabels`). */
  function anchorsOf(list: Mark[], groups: ReturnType<typeof memberFrame>, inside?: { left: number; top: number; right: number; bottom: number }, label = 5) {
    const st = newLabelState(measure);
    collectLabels(st, scene(list), 'mid', newFocus(), 0, 800, 600, inside, '', undefined, null, groups);
    const i = st.keys.indexOf(KEY.group + label);
    const [from, n] = [st.b.altStart[i], st.b.altCount[i]];
    return { hard: st.b.hardCount[i], x: Array.from(st.b.altX.slice(from, from + n)), y: Array.from(st.b.altY.slice(from, from + n)), mask: Array.from(st.b.altMask.slice(from, from + n)) };
  }

  /**
   * `list` on a `w × h` stage at the middle tier, `selection` selected (none by default), placed and written: the group
   * label's box (null while hidden), its slot and the hidden alerts the layer counts.
   */
  function placed(list: Mark[], w: number, h: number, groups = memberFrame(5, [5, 6, 7]), label = 5, selection: Selection | null = null) {
    const writes = { n: 0 };
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    const f = newFocus();
    updateFocus(f, selection, NO_LINKS);
    collectLabels(st, scene(list), 'mid', f, 0, w, h, undefined, '', undefined, null, groups);
    placeLabels(st, w, h);
    writeLabels(st, fakePool(writes), host, 'mid');
    const i = st.keys.indexOf(KEY.group + label);
    const b = st.b;
    return { box: b.slot[i] >= 0 ? [b.x[i], b.y[i], b.x[i] + b.w[i], b.y[i] + b.h[i]] : null, slot: b.slot[i], hiddenHigh: host.dataset.hiddenHigh };
  }

  test("a group label whose first anchor's slots would cover a member takes another member's slot, in the first pass, over no symbol", () => {
    // D6, Task 12c's member, 29 px below the anchor (the lift) at the stage's top: every slot about the anchor stands off the
    // stage or over D6, so 5214b16's cover pass laid the label over D6. Heard drones take the places right of, left of and
    // below D6's box (above it is off the stage); D7 has room right of its own.
    const members = [member(6, 400, 45), member(7, 200, 300), member(5, 600, 500)];
    const heard = [drone(20, 460, 45, ACTIVITY_CODE.Idle), drone(21, 350, 45, ACTIVITY_CODE.Idle), drone(22, 400, 85, ACTIVITY_CODE.Idle)];
    const r = placed([...heard, groupMark(400, 16, 6), ...members], 800, 600);
    expect(r.box, 'placed').not.toBeNull();
    expect(members.filter((m) => meets(r.box!, cellBox(m))).map((m) => m.a), 'members covered').toEqual([]);
    expect(heard.filter((m) => meets(r.box!, cellBox(m))).map((m) => m.a), 'heard drones covered').toEqual([]);
    // D7's near slot right of its box, a slot's gap off it, centred on D7, with no leader.
    const d7 = cellBox(members[1]);
    expect([r.box![0], r.box![1], r.slot]).toEqual([Math.ceil(d7[2]) + NEAR_GAP_PX, Math.round(300 - 17), 0]);
    expect(r.hiddenHigh).toBe('0');
  });

  test('the cover pass never places it over a member, while it still may over a non-member', () => {
    // A 240 × 160 px stage tiled with heard idle drones every 16 px, the anchor in its middle and D6 29 px below it: every place
    // covers a symbol, so only the cover pass places the label: over the heard drones, never over D6, whose box the anchor's
    // first slot (right of it) covered under 5214b16.
    const tiled = tiledStage((id, x, y) => drone(id, x, y, ACTIVITY_CODE.Idle));
    const d6 = member(6, 120, 109);
    const r = placed([...tiled, groupMark(120, 80, 6), d6], 240, 160);
    expect(r.box, 'placed').not.toBeNull();
    expect(meets(r.box!, cellBox(d6)), 'over D6').toBe(false);
    expect(tiled.some((m) => meets(r.box!, cellBox(m))), 'over a heard drone').toBe(true);
    expect(r.hiddenHigh).toBe('0');
  });

  test("only its own group's silent drones are its members: another group's is neither a hard obstacle nor an anchor, and the cover pass may lay the label over it (Task 16 review m-1)", () => {
    // Group 2's D3, silent and grouped as the members are, stands between D6 and D7 on the stage: group 5's label keeps clear
    // of D6 and D7 alone, and stands by them alone.
    const [d3, d6, d7] = [member(3, 300.25, 100.75), member(6, 400.25, 100.75), member(7, 200.25, 200.75)];
    const order = [d6, d7];
    expect(anchorsOf([groupMark(400, 71, 6), d3, d6, d7], memberFrame(5, [5, 6, 7], [[2, [2, 3]]]))).toEqual({
      hard: 2,
      x: order.flatMap((m) => [Math.ceil(cellBox(m)[2]), Math.floor(cellBox(m)[0]), m.x, m.x]),
      y: order.flatMap((m) => [m.y, m.y, Math.floor(cellBox(m)[1]), Math.ceil(cellBox(m)[3])]),
      mask: order.flatMap(() => [SIDE_RIGHT, SIDE_LEFT, SIDE_ABOVE, SIDE_BELOW]),
    });
    // The 240 × 160 px stage tiled with group 2's silent drones, every place over one of them: the cover pass lays group 5's
    // label over them, never over its own D6.
    const others = tiledStage((id, x, y) => member(id, x, y));
    const member6 = member(6, 120, 109);
    const r = placed([...others, groupMark(120, 80, 6), member6], 240, 160, memberFrame(5, [5, 6, 7], [[2, others.map((m) => m.a)]]));
    expect(r.box, 'placed').not.toBeNull();
    expect(meets(r.box!, cellBox(member6)), 'over D6').toBe(false);
    expect(others.some((m) => meets(r.box!, cellBox(m))), "over a drone of group 2's").toBe(true);
    expect(r.hiddenHigh).toBe('0');
  });

  test("selected, a member keeps the label off its selection ring in the cover pass too, not off its cell box alone (Task 16 review m-2)", () => {
    // A 480 × 160 px stage tiled with heard idle drones, so only the cover pass places the label, and D6, selected, level with
    // the anchor and 90 px right of it, its own label room on its right. The anchor's first slot, right of it, ends 3 px
    // clear of D6's cell box and 4 px inside its ring: the cover pass leaves it for the next.
    const tiled = tiledStage((id, x, y) => drone(id, x, y, ACTIVITY_CODE.Idle), 480);
    const d6 = member(6, 210, 80);
    const r = placed([...tiled, groupMark(120, 80, 6), d6], 480, 160, undefined, 5, { kind: 'drone', id: 6 });
    expect(r.box, 'placed').not.toBeNull();
    const [w, h] = [r.box![2] - r.box![0], r.box![3] - r.box![1]];
    const first = [120 + NEAR_GAP_PX, Math.round(80 - h / 2), 120 + NEAR_GAP_PX + w, Math.round(80 - h / 2) + h];
    expect([meets(first, cellBox(d6)), meets(first, ringBox(d6))], "the first slot over D6's cell box, its ring").toEqual([false, true]);
    expect(meets(r.box!, ringBox(d6)), "over D6's ring").toBe(false);
    expect(r.slot, 'left of the anchor, its second slot').toBe(1);
    expect(r.hiddenHigh).toBe('0');
  });

  test('a group label with no place clear of its members is hidden, and counts 1 in `data-hidden-high`', () => {
    // A 160 × 112 px stage tiled with the group's 70 members every 16 px: a label fits on the stage, but every place covers one.
    const ids = Array.from({ length: 70 }, (_, k) => 10 + k);
    const tiled = ids.map((id, k) => member(id, 8 + 16 * (k % 10), 8 + 16 * Math.floor(k / 10)));
    expect(placed([...tiled, groupMark(80, 56, 0, 10, 70)], 160, 112, memberFrame(10, ids), 10)).toMatchObject({ box: null, hiddenHigh: '1' });
  });

  test("its other anchors in one order whatever the marks' order: Task 12c's member first, then the other members on the visible stage by screen top, ties by id, each box's four sides right, left, above and below; a member off the visible stage is no anchor, though its box is kept clear", () => {
    const ids = [5, 6, 7, 8, 9];
    // Each a quarter px off the grid (a float32 holds it exactly), so each side's point is rounded outward: a leader aligned to
    // a whole px ends on the box's edge, never inside it, where the member's own box would refuse it.
    const d = { 5: member(5, 300.25, 200.75), 6: member(6, 400.25, 100.75), 7: member(7, 200.25, 200.75), 8: member(8, 100.25, 10.75), 9: member(9, 700.25, 50.75) };
    // D9 stands right of the visible stage, under a docked panel.
    const inside = { left: 0, top: 0, right: 600, bottom: 600 };
    const altsOf = (list: Mark[]) => anchorsOf(list, memberFrame(5, ids), inside);
    // D6 (Task 12c's), then D8 (highest), then D5 and D7 at one height, by id.
    const order = [d[6], d[8], d[5], d[7]];
    const expected = {
      hard: 5,
      x: order.flatMap((m) => [Math.ceil(cellBox(m)[2]), Math.floor(cellBox(m)[0]), m.x, m.x]),
      y: order.flatMap((m) => [m.y, m.y, Math.floor(cellBox(m)[1]), Math.ceil(cellBox(m)[3])]),
      mask: order.flatMap(() => [SIDE_RIGHT, SIDE_LEFT, SIDE_ABOVE, SIDE_BELOW]),
    };
    expect(altsOf([groupMark(400, 71, 6, 5, 5), d[5], d[6], d[7], d[8], d[9]])).toEqual(expected);
    expect(altsOf([d[9], d[8], d[7], d[6], d[5], groupMark(400, 71, 6, 5, 5)])).toEqual(expected);
    expect(altsOf([d[7], groupMark(400, 71, 6, 5, 5), d[9], d[5], d[8], d[6]])).toEqual(expected);
  });
});

describe('tiers', () => {
  test('a drone a jump names keeps a label of its own at the far tier, with its altitude, where the others are badged (F34)', () => {
    const st = newLabelState(measure);
    const m = scene([0, 1, 2, 3].map((k) => drone(k + 7, 300 + 12 * k, 300, ACTIVITY_CODE.Search)));
    const f = newFocus();
    updateFocus(f, { kind: 'track', origin: 1, seq: 1 }, NO_LINKS);
    collectLabels(st, m, 'far', f, 0, 800, 600, undefined, undefined, [7]);
    expect(labelsOf(st, 'drone').map((l) => [l.key - KEY.drone, l.text.line2])).toEqual([[7, '180 M AGL']]);
    // At high priority, second only to the selection's, and never dimmed by a selection it does not relate to (R13).
    const i = st.keys.indexOf(KEY.drone + 7);
    expect([st.b.priority[i], st.dim[i]]).toEqual([PRIORITY.high, 0]);
    // The other three stand in a badge. Unnamed (the notice gone), drone 7 has no label at once, and its badge counts it
    // at the figures' next tick (spec §9 rule 7).
    expect(labelsOf(st, 'badge').map((l) => l.text.line1)).toEqual(['3 SEARCHING']);
    collectLabels(st, m, 'far', f, FIGURE_MS, 800, 600);
    expect(labelsOf(st, 'drone')).toEqual([]);
    expect(labelsOf(st, 'badge').map((l) => l.text.line1)).toEqual(['4 SEARCHING']);
  });

  test('at the far tier only the tracks that need the operator, and the selection, keep a label', () => {
    const st = newLabelState(measure);
    const m = scene([
      numbered(1, track(1, 1, 200, 200, true)),
      numbered(2, track(1, 2, 300, 200, false)),
      numbered(3, track(1, 3, 400, 200, true, false, 12)),
      numbered(4, track(1, 4, 500, 200, true)),
    ]);
    frame(st, m, 'far', 0, { kind: 'track', origin: 1, seq: 4 });
    expect(labelsOf(st, 'track').map((l) => l.text.line1)).toEqual(['T002', 'T003', 'T004']);
    frame(st, m, 'mid', 1);
    expect(labelsOf(st, 'track')).toHaveLength(4);
  });

  test('the ground station is labelled; full buffers keep the labels that matter most', () => {
    const st = newLabelState(measure);
    const list: Mark[] = [{ kind: MARK.station, a: 0, x: 20, y: 20, cell: cellOf('ground-station') }];
    for (let k = 0; k < MAX_LABELS + 20; k++) list.push(drone(k + 1, 40 + (k % 30) * 20, 40 + Math.floor(k / 30) * 20, ACTIVITY_CODE.Search));
    frame(st, scene(list), 'near', 0, { kind: 'drone', id: MAX_LABELS + 20 });
    expect(st.b.count).toBe(MAX_LABELS);
    expect(labelsOf(st, 'station').map((l) => l.text.line1)).toEqual(['GS']);
    expect(st.keys.subarray(0, st.b.count)).toContain(KEY.drone + MAX_LABELS + 20);
  });

  test("the ground station's label says its mast is up, its mark's value the mast's height, and GS alone while it is down (U12; M2a Task 8)", () => {
    const st = newLabelState(measure);
    const at = (value: number, now: number) => {
      frame(st, scene([{ kind: MARK.station, a: 0, x: 200, y: 200, cell: cellOf(value > 0 ? 'ground-station-mast' : 'ground-station'), value }]), 'near', now);
      return labelsOf(st, 'station').map((l) => [l.key, l.text.line1, l.text.line2]);
    };
    expect(at(0, 0)).toEqual([[KEY.station, 'GS', '']]);
    // The same label, its key the station's whatever it says.
    expect(at(90, 1)).toEqual([[KEY.station, 'GS', 'MAST 90 M']]);
    expect(at(0, 2)).toEqual([[KEY.station, 'GS', '']]);
  });

  test("a drone ghost's label (U1): `D5` over `TRUE POSITION` under its own key, beside the silent drone's own label and vehicle 5's ghost's, three keys for three labels; the far tier keeps neither ghost's label, as a tracked vehicle ghost's", () => {
    const droneGhost: Mark = { kind: MARK.droneGhost, a: 5, x: 300, y: 200, cell: cellOf('drone-ghost') };
    // One Truth frame: drone 5 silent where the station holds it (its own `LAST 0:42`), its ghost at its true position, and
    // vehicle 5's tracked ghost.
    const m = scene([droneGhost, ghost(5, 500, 200), silentDrone(5, 300, 400, ACTIVITY_CODE.Custody, 42)]);
    for (const tier of ['near', 'mid'] as const) {
      const st = newLabelState(measure);
      frame(st, m, tier, 0);
      expect(Array.from(st.keys.subarray(0, st.b.count)).sort((a, b) => a - b), tier).toEqual([KEY.drone + 5, KEY.ghost + 5, KEY.droneGhost + 5]);
      expect(labelsOf(st, 'droneGhost'), tier).toEqual([{ key: KEY.droneGhost + 5, text: { line1: 'D5', mono: true, line2: 'TRUE POSITION', tone: 'truth', priority: PRIORITY.ghost } }]);
      expect(labelsOf(st, 'drone')[0].text.line2, tier).toMatch(/^LAST 0:42/);
    }
    const far = newLabelState(measure);
    frame(far, m, 'far', 0);
    expect([labelsOf(far, 'droneGhost'), labelsOf(far, 'ghost')]).toEqual([[], []]);
  });

  test("a drone ghost's label follows its drone's label rule: none at the far tier, and none at the middle tier while the drone is grouped, its ghost mark carrying the flag (design batch Q9)", () => {
    // Drone 5 silent in a group of two or more, its ghost flagged `DRONE_GROUPED` in `b` as `writeSymbols` writes it; drone 6
    // silent alone, its ghost unflagged.
    const m = scene([
      { kind: MARK.droneGhost, a: 5, b: DRONE_GROUPED, x: 300, y: 200, cell: cellOf('drone-ghost') },
      { kind: MARK.droneGhost, a: 6, x: 500, y: 200, cell: cellOf('drone-ghost') },
    ]);
    const ghostsAt = (tier: Tier) => {
      const st = newLabelState(measure);
      frame(st, m, tier, 0);
      return labelsOf(st, 'droneGhost').map((l) => l.key - KEY.droneGhost);
    };
    expect([ghostsAt('near'), ghostsAt('mid'), ghostsAt('far')]).toEqual([[5, 6], [6], []]);
  });

  test("a drone ghost's label is never dimmed, is no hidden alert and no untracked vehicle (the lens bar's count stays the vehicles'), and a click on it selects nothing (U1)", () => {
    const writes = { n: 0 };
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    const m = scene([{ kind: MARK.droneGhost, a: 7, x: 400, y: 300, cell: cellOf('drone-ghost') }, drone(3, 100, 100, ACTIVITY_CODE.Custody)]);
    // Drone 3 selected, which relates to nothing of drone 7's: the ghost's label keeps its ink and its priority.
    frame(st, m, 'mid', 0, { kind: 'drone', id: 3 });
    const i = st.keys.indexOf(KEY.droneGhost + 7);
    expect([st.dim[i], st.b.priority[i], st.base[i]]).toEqual([0, PRIORITY.ghost, PRIORITY.ghost]);
    expect([countsHidden(PRIORITY.ghost), st.untracked]).toEqual([false, 0]);
    writeLabels(st, fakePool(writes), host, 'mid');
    expect(st.untrackedHidden).toBe(0);
    // A 30 px stage holds no two-line label: left out, it counts nowhere.
    const small = newLabelState(measure);
    frame(small, scene([{ kind: MARK.droneGhost, a: 7, x: 15, y: 15, cell: cellOf('drone-ghost') }]), 'near', 0, null, 30, 30);
    writeLabels(small, fakePool(writes), host, 'near');
    expect([small.b.slot[0], small.untrackedHidden, host.dataset.hiddenHigh]).toEqual([-1, 0, '0']);
    // Placed, it names nothing to select or to open (`labelTarget`, `alertTarget`).
    expect(st.b.slot[i]).toBeGreaterThanOrEqual(0);
    const [cx, cy] = [st.b.x[i] + st.b.w[i] / 2, st.b.y[i] + st.b.h[i] / 2];
    expect([labelTarget(st, m, cx, cy), alertTarget(st, m, cx, cy)]).toEqual([null, null]);
  });

  test("each line is measured in its own face: an identifier in Plex Mono, the words under it in Sans (design §4.2)", () => {
    const asked = new Set<string>();
    const st = newLabelState((text, mono) => {
      asked.add(`${text} ${mono ? 'mono' : 'sans'}`);
      return 7 * text.length;
    });
    const station: Mark = { kind: MARK.station, a: 0, x: 20, y: 20, cell: cellOf('ground-station') };
    frame(st, scene([station, drone(3, 400, 300, ACTIVITY_CODE.Custody), numbered(39, track(2, 17, 200, 400, false))]), 'near', 0);
    expect(asked).toEqual(new Set(['GS mono', 'D3 mono', '180 M AGL sans', 'T039 mono', 'UNHELD sans']));
  });

  test('a width is measured once per text and face, kept by the text itself: the same frame again builds no key and measures nothing', () => {
    const reads = { n: 0 };
    // Mono 10 px a character, Sans 7, so each width shows the probe it came from.
    const widths = labelWidths(probeSpan(reads, 7), probeSpan(reads, 10));
    const st = newLabelState(widths.measure);
    const station: Mark = { kind: MARK.station, a: 0, x: 20, y: 20, cell: cellOf('ground-station') };
    const m = scene([station, drone(3, 400, 300, ACTIVITY_CODE.Custody), numbered(39, track(2, 17, 200, 400, false))]);
    frame(st, m, 'near', 0);
    // One map per face, keyed by the label's own text: a lookup concatenates nothing.
    expect(Object.fromEntries(widths.mono)).toEqual({ GS: 20, D3: 20, T039: 40 });
    expect(Object.fromEntries(widths.sans)).toEqual({ '180 M AGL': 63, UNHELD: 42 });
    expect(reads.n).toBe(5);
    frame(st, m, 'near', 1);
    expect([reads.n, widths.mono.size, widths.sans.size]).toEqual([5, 3, 2]);
    // A face loads (`loadingdone`): every width is measured again, in it.
    widths.clear();
    frame(st, m, 'near', 2);
    expect(reads.n).toBe(10);
  });

  test("a lens switch drops the cached texts, so View as never shows a station number's label (M4)", () => {
    const st = newLabelState(measure);
    const m = scene([track(12, 28, 400, 300, true)]);
    m.num[0] = 39;
    collectLabels(st, m, 'mid', newFocus(), 0, 800, 600, undefined, 'picture:null');
    expect(labelsOf(st, 'track')[0].text.line1).toBe('T039');
    m.num[0] = 0;
    collectLabels(st, m, 'mid', newFocus(), 100, 800, 600, undefined, 'view:12');
    expect(labelsOf(st, 'track')[0].text.line1).toBe('D12·#28');
  });

  test("within one lens the text keeps to the figures' tick; a lens switch drops it at once", () => {
    const st = newLabelState(measure);
    const m = scene([track(12, 28, 400, 300, true)]);
    m.num[0] = 39;
    collectLabels(st, m, 'mid', newFocus(), 0, 800, 600, undefined, 'picture:null');
    m.num[0] = 40;
    collectLabels(st, m, 'mid', newFocus(), 100, 800, 600, undefined, 'picture:null');
    expect(labelsOf(st, 'track')[0].text.line1).toBe('T039');
    collectLabels(st, m, 'mid', newFocus(), 200, 800, 600, undefined, 'truth:null');
    expect(labelsOf(st, 'track')[0].text.line1).toBe('T040');
  });

  const trackTexts = (st: LabelState) => labelsOf(st, 'track').map((l) => [l.key - KEY.track, l.text.line1]);

  // The third cold visitor (Task 12e): jumped back from the head, the map named a track T030, a number the landed tick does not
  // hold, and T004's position T003, for up to a second: the texts were the later moment's until the figures' next tick.
  test("the first frame that shows a landing names every track by the landed tick's number; a preview frame and a plain frame wait for the figures' tick (Task 12e)", () => {
    const st = newLabelState(measure);
    // At the head: (13, 4) is T030 and (5, 216) T003.
    const head = scene([numbered(30, track(13, 4, 400, 300, true)), numbered(3, track(5, 216, 200, 300, true))]);
    landed(st, head, 0, storeFrame(12000));
    expect(trackTexts(st)).toEqual([[13_000_004, 'T030'], [5_000_216, 'T003']]);
    // Back at T+16:48 (13, 4) is T003 and (5, 216) T004. A seek's preview shows the snapshot it starts from: no landing, so
    // the words wait, as they do on a frame that stepped a tick.
    const back = scene([numbered(3, track(13, 4, 400, 300, true)), numbered(4, track(5, 216, 200, 300, true))]);
    landed(st, back, 100, storeFrame(10000, 0, true));
    expect(trackTexts(st)).toEqual([[13_000_004, 'T030'], [5_000_216, 'T003']]);
    landed(st, back, 200, storeFrame(10001, 1));
    expect(trackTexts(st)).toEqual([[13_000_004, 'T030'], [5_000_216, 'T003']]);
    // The landing's first frame: every track by the number it holds now, within the figures' tick.
    const landing = storeFrame(10080);
    landed(st, back, 300, landing);
    expect(st.refreshedAt).toBe(0);
    expect(trackTexts(st)).toEqual([[13_000_004, 'T003'], [5_000_216, 'T004']]);
    // One change per landing: a later frame of the same landing waits for the tick like any change.
    const renumbered = scene([numbered(40, track(13, 4, 400, 300, true)), numbered(4, track(5, 216, 200, 300, true))]);
    landed(st, renumbered, 400, landing);
    expect(trackTexts(st)[0]).toEqual([13_000_004, 'T003']);
    landed(st, renumbered, FIGURE_MS, landing);
    expect(trackTexts(st)[0]).toEqual([13_000_004, 'T040']);
    // A jump back to before (13, 4)'s confirmation, between ticks: the landed tick gives it no station number, so the landing's
    // first frame names it by its own identity, never by the later moment's number (Task 12e+12f review m5).
    const unconfirmed = scene([numbered(0, track(13, 4, 400, 300, true)), numbered(4, track(5, 216, 200, 300, true))]);
    landed(st, unconfirmed, FIGURE_MS + 100, storeFrame(9000));
    expect(st.refreshedAt).toBe(FIGURE_MS);
    expect(trackTexts(st)).toEqual([[13_000_004, 'D13·#4'], [5_000_216, 'T004']]);
  });

  test("a landing makes only the tracks' names again: the figures keep their tick, a badge's count and a stale track's age among them (Task 12e)", () => {
    const st = newLabelState(measure);
    const six = [0, 1, 2, 3, 4, 5].map((k) => drone(k + 1, 110 + 12 * k, 110, ACTIVITY_CODE.Search));
    const shown = (num: number, age: number, extra: Mark[] = []) => scene([...six, ...extra, numbered(num, track(21, 64, 400, 300, true, false, age))]);
    landed(st, shown(12, 10), 0, storeFrame(5800));
    const figures = () => [labelsOf(st, 'badge')[0].text.line1, labelsOf(st, 'track')[0].text.line2];
    expect(figures()).toEqual(['6 SEARCHING', 'STALE 0:10']);
    // A landing 300 ms on: (21, 64) is T015 there, a seventh drone has joined the cluster and the track's age has moved.
    const there = shown(15, 31, [drone(7, 110, 130, ACTIVITY_CODE.Search)]);
    landed(st, there, 300, storeFrame(5690));
    expect(labelsOf(st, 'track')[0].text.line1).toBe('T015');
    expect(figures()).toEqual(['6 SEARCHING', 'STALE 0:10']);
    landed(st, there, FIGURE_MS, null);
    expect(figures()).toEqual(['7 SEARCHING', 'STALE 0:31']);
  });

  test("a track's line 2 changes on the frame its state does, between the figures' refreshes; its age figure keeps their 1 Hz (Review Focus 2)", () => {
    const st = newLabelState(measure);
    const line2 = (age: number, now: number) => {
      frame(st, scene([numbered(39, track(1, 3, 300, 300, true, false, age))]), 'near', now);
      return labelsOf(st, 'track')[0].text.line2;
    };
    expect(line2(Math.fround(9.9), 0)).toBe('');
    // 100 ms on, inside the refresh: the step to stale shows at once, since the text key carries the state …
    expect(line2(10, 100)).toBe('STALE 0:10');
    // … while the age figure waits for the next refresh (spec §9 rule 7).
    expect(line2(11.2, 200)).toBe('STALE 0:10');
    expect(line2(11.2, FIGURE_MS)).toBe('STALE 0:11');
  });

  test("a track's held, high and short flags each change its text on their frame, and its label keeps its key (Review Focus 2)", () => {
    const st = newLabelState(measure);
    const shown = (flags: number, now: number) => {
      const m = scene([numbered(39, track(1, 3, 300, 300, true, false, 1))]);
      m.state[0] = flags;
      frame(st, m, 'near', now);
      const [l] = labelsOf(st, 'track');
      return [l.key - KEY.track, l.text.line2];
    };
    // Each inside one refresh: the text follows the flags at once; the label's own key, which its slot follows, never moves.
    expect(shown(TRACK_HELD, 0)).toEqual([1e6 + 3, '']);
    expect(shown(0, 50)).toEqual([1e6 + 3, 'UNHELD']);
    expect(shown(TRACK_HELD | TRACK_HIGH, 100)).toEqual([1e6 + 3, 'HIGH']);
    expect(shown(TRACK_HELD | TRACK_SHORT, 150)).toEqual([1e6 + 3, '1 OF 2']);
    expect(shown(TRACK_HELD | TRACK_HIGH | TRACK_SHORT, 200)).toEqual([1e6 + 3, '1 OF 2 · HIGH']);
  });
});

describe('focus and context in the labels (spec §9 rule 6)', () => {
  // D5 holds track (2, 1), station number 7; D6 holds (2, 2), number 8 (links are drone, origin, seq, kind).
  const links = new Float32Array([5, 2, 1, 0, 6, 2, 2, 0]);
  const m = () =>
    scene([
      drone(5, 200, 200, ACTIVITY_CODE.Custody),
      drone(6, 500, 200, ACTIVITY_CODE.Custody),
      numbered(7, track(2, 1, 300, 400, true)),
      numbered(8, track(2, 2, 600, 400, true)),
    ]);
  const shown = (st: LabelState) =>
    Array.from({ length: st.b.count }, (_, i) => [st.texts[i]!.line1, st.b.priority[i], st.dim[i] === 1]).sort((a, b) =>
      String(a[0]).localeCompare(String(b[0])),
    );

  test('labels of what the selection does not relate to lose 2 priority and are dimmed; related ones keep theirs', () => {
    const st = newLabelState(measure);
    frame(st, m(), 'mid', 0, null, 800, 600, links);
    expect(shown(st)).toEqual([
      ['D5', PRIORITY.held, false],
      ['D6', PRIORITY.held, false],
      ['T007', PRIORITY.held, false],
      ['T008', PRIORITY.held, false],
    ]);
    frame(st, m(), 'mid', 1, { kind: 'drone', id: 5 }, 800, 600, links);
    expect(shown(st)).toEqual([
      ['D5', PRIORITY.selected, false],
      ['D6', PRIORITY.held - 2, true],
      ['T007', PRIORITY.held, false],
      ['T008', PRIORITY.held - 2, true],
    ]);
    // A selected track: its custodian stays; the rest dims.
    frame(st, m(), 'mid', 2, { kind: 'track', origin: 2, seq: 2 }, 800, 600, links);
    expect(shown(st).map(([name, , dim]) => [name, dim])).toEqual([
      ['D5', true],
      ['D6', false],
      ['T007', true],
      ['T008', false],
    ]);
  });

  test('a badge dims unless a drone it stands for is related, and the ground station dims with the rest', () => {
    const st = newLabelState(measure);
    const list = [0, 1, 2, 3].map((k) => drone(k + 1, 110 + 14 * k, 120, ACTIVITY_CODE.Search));
    list.push({ kind: MARK.station, a: 0, x: 600, y: 500, cell: cellOf('ground-station') });
    const dimOf = (kind: keyof typeof KEY) => st.dim[st.keys.indexOf(labelsOf(st, kind)[0].key)] === 1;
    frame(st, scene(list), 'far', 0, { kind: 'drone', id: 40 });
    expect([dimOf('badge'), dimOf('station')]).toEqual([true, true]);
    // Drone 3 is in the badge, labelled only by it at the far tier: the badge stands for it too.
    frame(st, scene(list), 'far', 1, { kind: 'track', origin: 1, seq: 1 }, 800, 600, new Float32Array([3, 1, 1, 0]));
    expect(dimOf('badge')).toBe(false);
  });

  test('a dimmed alert that finds no place still counts in data-hidden-high', () => {
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    frame(st, scene([track(3, 9, 15, 15, false)]), 'mid', 0, { kind: 'drone', id: 99 }, 30, 30);
    expect(st.b.priority[0]).toBe(PRIORITY.alert - 2);
    writeLabels(st, pool, host, 'mid');
    expect(st.b.slot[0]).toBe(-1);
    expect(host.dataset.hiddenHigh).toBe('1');
  });

  test('a dimmed label dims its words (the dim class) on a pill that stays whole, and its leader to 40 %, written only when that changes (D3b)', () => {
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    const one = scene([drone(6, 400, 300, ACTIVITY_CODE.Custody)]);
    const dimmed = () => ({
      el: pool[0].el.style.opacity ?? '',
      dim: (pool[0].el as unknown as { classes: Record<string, boolean> }).classes.dim ?? false,
      line: pool[0].line.style.opacity ?? '',
    });
    frame(st, one, 'mid', 0);
    writeLabels(st, pool, host, 'mid');
    expect(dimmed()).toEqual({ el: '', dim: false, line: '' });
    frame(st, one, 'mid', 1, { kind: 'drone', id: 5 });
    writeLabels(st, pool, host, 'mid');
    // Not the whole label at 40 %, which left its words at 3.4:1, nor its pill, which let the map's
    // lines through: the class dims only the words, to DIM_LABEL_TEXT (app.css, readability.test.ts);
    // the leader line dims as a symbol.
    expect(dimmed()).toEqual({ el: '', dim: true, line: String(DIM) });
    writes.n = 0;
    frame(st, one, 'mid', 2, { kind: 'drone', id: 5 });
    writeLabels(st, pool, host, 'mid');
    expect(writes.n).toBe(0);
    frame(st, one, 'mid', 3);
    writeLabels(st, pool, host, 'mid');
    expect(dimmed()).toEqual({ el: '', dim: false, line: '' });
  });
});

/** The stand-in nodes' parents: the `kids` list each was appended to. */
const parents = new WeakMap<object, { kids: unknown[] }>();

/**
 * A stand-in DOM node that counts every property it is given and every method called on it. Its children (`kids`) follow
 * `append` and `remove`, and words set on it replace them, as `textContent` does.
 */
function node(writes: { n: number }): Record<string, unknown> {
  const counted = (fields: Record<string, unknown>) =>
    new Proxy(fields, {
      set(t, k, v) {
        writes.n++;
        t[k as string] = v;
        if (k === 'textContent' && Array.isArray(t.kids)) {
          for (const c of t.kids as object[]) parents.delete(c);
          t.kids = [];
        }
        return true;
      },
    });
  const classes: Record<string, boolean> = {};
  const attrs: Record<string, string> = {};
  const fields: Record<string, unknown> = {
    style: counted({}),
    dataset: counted({}),
    classes,
    classList: {
      toggle: (name: string, on: boolean) => {
        writes.n++;
        classes[name] = on;
      },
    },
    attrs,
    setAttribute: (name: string, value: string) => {
      writes.n++;
      attrs[name] = value;
    },
    removeAttribute: (name: string) => {
      writes.n++;
      delete attrs[name];
    },
    kids: [] as unknown[],
  };
  const self = counted(fields);
  const leave = (c: object) => {
    const was = parents.get(c);
    if (was) was.kids.splice(was.kids.indexOf(c), 1);
    parents.delete(c);
  };
  fields.append = (...nodes: object[]) => {
    writes.n++;
    for (const c of nodes) {
      leave(c);
      (fields.kids as unknown[]).push(c);
      parents.set(c, fields as { kids: unknown[] });
    }
  };
  fields.remove = () => {
    writes.n++;
    leave(self);
  };
  return self;
}

function fakePool(writes: { n: number }): Pooled[] {
  return Array.from({ length: MAX_LABELS }, () =>
    pooled(
      node(writes) as unknown as HTMLDivElement,
      node(writes) as unknown as HTMLSpanElement,
      node(writes) as unknown as HTMLSpanElement,
      node(writes) as unknown as SVGLineElement,
      node(writes) as unknown as HTMLSpanElement,
    ),
  );
}

describe('truth ghost labels (spec §7.3; design §4.5)', () => {
  test('a tracked ghost names the true vehicle in truth grey at the lowest priority, and leaves the far tier to the alerts', () => {
    const st = newLabelState(measure);
    frame(st, scene([ghost(2, 400, 300)]), 'mid', 0);
    expect(labelsOf(st, 'ghost').map((l) => l.text)).toEqual([{ line1: 'V3', mono: true, line2: '', tone: 'truth', priority: PRIORITY.ghost }]);
    frame(st, scene([ghost(2, 400, 300)]), 'far', 1000);
    expect(labelsOf(st, 'ghost')).toEqual([]);
  });

  test('never dim, whatever is selected, and draw in the truth class (D3)', () => {
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    frame(st, scene([ghost(0, 200, 300), ghost(1, 600, 300)]), 'mid', 0, { kind: 'track', origin: 1, seq: 1 });
    expect(Array.from(st.dim.subarray(0, 2))).toEqual([0, 0]);
    // At their own priority: no dimmed label's penalty either.
    expect(Array.from(st.b.priority.subarray(0, 2))).toEqual([PRIORITY.ghost, PRIORITY.ghost]);
    writeLabels(st, pool, host, 'mid');
    const classes = (p: Pooled) => (p.el as unknown as { classes: Record<string, boolean> }).classes;
    expect([classes(pool[0]).truth, classes(pool[1]).truth, classes(pool[0]).dim ?? false, classes(pool[1]).dim ?? false]).toEqual([true, true, false, false]);
    // A drone's label in the same pooled element afterwards is plain ink again.
    frame(st, scene([drone(6, 200, 300, ACTIVITY_CODE.Custody)]), 'mid', 1000);
    writeLabels(st, pool, host, 'mid');
    expect(classes(pool[0]).truth).toBe(false);
  });

  test("a ghost's name never dims; an untracked ghost keeps its label at the far tier (design §4.5; D3)", () => {
    const st = newLabelState(measure);
    const m = scene([ghost(0, 300, 300, true), ghost(1, 340, 300), track(1, 5, 320, 300, true)]);
    const dimOf = (key: number) => st.dim[st.keys.indexOf(key)] === 1;
    frame(st, m, 'far', 0, { kind: 'track', origin: 1, seq: 5 });
    expect(labelsOf(st, 'ghost').map((l) => [l.text.line1, dimOf(l.key)])).toEqual([['V1', false]]);
    frame(st, m, 'near', 1, { kind: 'track', origin: 1, seq: 5 });
    expect(labelsOf(st, 'ghost').every((l) => !dimOf(l.key))).toBe(true);
    expect(st.untracked).toBe(1);
  });

  test('an untracked ghost that finds no place counts for the lens bar, never as a hidden alert (design §4.5; the Truth smoke reads hiddenHigh 0)', () => {
    expect([countsHidden(PRIORITY.alert), countsHidden(PRIORITY.high), countsHidden(PRIORITY.untracked), countsHidden(PRIORITY.held)]).toEqual([true, true, false, false]);
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    // A 30 px stage holds no two-line label: the ghost's finds no place.
    frame(st, scene([ghost(7, 15, 15, true)]), 'near', 0, null, 30, 30);
    writeLabels(st, pool, host, 'near');
    expect([st.b.slot[0], st.untrackedHidden, host.dataset.hiddenHigh]).toEqual([-1, 1, '0']);
  });

  test('every untracked ghost is labeled or counted: one off the stage and one under a docked panel are counted, one placed is not; the count starts afresh each frame', () => {
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    // V1 on the stage, V2 beyond its edge (not visible), V3 under a list docked over the left 272 px; V4 tracked, placed.
    const m = scene([ghost(0, 500, 300, true), ghost(1, 900, 300, true), ghost(2, 100, 300, true), ghost(3, 650, 300)]);
    m.visible[1] = 0;
    const inside = { left: 272, top: 0, right: 800, bottom: 600 };
    collectLabels(st, m, 'mid', newFocus(), 0, 800, 600, inside);
    placeLabels(st, 800, 600, inside);
    writeLabels(st, pool, host, 'mid');
    expect(labelsOf(st, 'ghost').map((l) => [l.text.line1, l.text.line2])).toEqual([['V1', 'NOT IN PICTURE'], ['V4', '']]);
    expect([st.untracked, st.untrackedHidden, host.dataset.hiddenHigh]).toEqual([3, 2, '0']);
    // The next frame holds none: nothing is carried over.
    collectLabels(st, scene([ghost(3, 650, 300)]), 'mid', newFocus(), 1, 800, 600, inside);
    placeLabels(st, 800, 600, inside);
    writeLabels(st, pool, host, 'mid');
    expect([st.untracked, st.untrackedHidden]).toEqual([0, 0]);
  });

  test("an untracked ghost's label keeps clear of its own bold cell, halo included, as every label keeps clear of its symbol", () => {
    const st = newLabelState(measure);
    frame(st, scene([ghost(4, 400, 300, true)]), 'mid', 0);
    const i = st.keys.indexOf(KEY.ghost + 4);
    expect(st.b.slot[i]).toBeGreaterThanOrEqual(0);
    const e = cellOf('ghost-untracked') * 4;
    const [gx0, gy0, gx1, gy1] = [400 + EXTENTS[e], 300 + EXTENTS[e + 1], 400 + EXTENTS[e + 2], 300 + EXTENTS[e + 3]];
    const [lx0, ly0, lx1, ly1] = [st.b.x[i], st.b.y[i], st.b.x[i] + st.b.w[i], st.b.y[i] + st.b.h[i]];
    expect(lx0 < gx1 && lx1 > gx0 && ly0 < gy1 && ly1 > gy0, 'label over its ghost').toBe(false);
  });

  test("a ghost's words follow its state on the frame it changes, not at the figures' next tick: tracked, it no longer reads NOT IN PICTURE", () => {
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    frame(st, scene([ghost(5, 400, 300, true)]), 'mid', 0);
    writeLabels(st, pool, host, 'mid');
    expect([labelsOf(st, 'ghost')[0].text.line2, st.untrackedHidden]).toEqual(['NOT IN PICTURE', 0]);
    // 10 ms later, inside one figures' tick, a track holds it: its label is a tracked ghost's at once, under the same key.
    frame(st, scene([ghost(5, 400, 300)]), 'mid', 10);
    writeLabels(st, pool, host, 'mid');
    expect(labelsOf(st, 'ghost').map((l) => [l.key, l.text.line2, l.text.priority])).toEqual([[KEY.ghost + 5, '', PRIORITY.ghost]]);
    expect([st.untracked, st.untrackedHidden]).toEqual([0, 0]);
    // And back again.
    frame(st, scene([ghost(5, 400, 300, true)]), 'mid', 20);
    expect(labelsOf(st, 'ghost')[0].text.line2).toBe('NOT IN PICTURE');
  });

  test('a full buffer counts an untracked ghost it has no room for in the lens bar, never as a hidden alert (countsHidden, in add)', () => {
    const writes = { n: 0 };
    const host = node(writes) as unknown as HTMLElement;
    // Every label HIGH: the untracked ghost, after them, finds no room.
    const highs = Array.from({ length: MAX_LABELS }, (_, k) => track(1, k, 20 + (k % 40) * 100, 20 + Math.floor(k / 40) * 60, true, true));
    const full = newLabelState(measure);
    frame(full, scene([...highs, ghost(9, 5000, 700, true)]), 'mid', 0, null, 6000, 800);
    writeLabels(full, fakePool(writes), host, 'mid');
    expect([full.b.count, full.keys.indexOf(KEY.ghost + 9), full.dropped, full.untracked, full.untrackedHidden]).toEqual([MAX_LABELS, -1, 0, 1, 1]);
    // Every label an untracked ghost's: a HIGH track's, after them, takes one's room, and that one is no hidden alert.
    const ghosts = Array.from({ length: MAX_LABELS }, (_, k) => ghost(k, 20 + (k % 40) * 100, 20 + Math.floor(k / 40) * 60, true));
    const st = newLabelState(measure);
    frame(st, scene([...ghosts, track(2, 1, 5000, 700, true, true)]), 'mid', 0, null, 6000, 800);
    expect([st.b.count, st.dropped, st.untracked]).toEqual([MAX_LABELS, 0, MAX_LABELS]);
    expect(labelsOf(st, 'track')).toHaveLength(1);
  });

  test("the Truth lens bar's count changes at most once a second at any speed: written only on the figures' tick (D7; spec §9 rule 7; M1.5c Task 11 review m-3)", () => {
    expect([countToWrite(2, 3, false), countToWrite(2, 3, true), countToWrite(3, 3, true)]).toEqual([null, 3, null]);
    // A count a lens switch has just mounted shows nothing yet (−1): it reads at once, as the labels' words do at a switch.
    expect([countToWrite(-1, 3, false), countToWrite(-1, 0, false)]).toEqual([3, 0]);
    // A count written as 0 shows no words (`notInPictureText(0)` is empty), yet it is shown: a change from it waits for the
    // figures' tick like any other (Task 2 review m2).
    expect([countToWrite(0, 3, false), countToWrite(0, 3, true)]).toEqual([null, 3]);
    // The evaluator's custody rule flapping at 16×: the hidden count alternates every 300 ms; frames at 60 Hz for 5 s.
    let [shown, refreshedAt, writes] = [-1, -Infinity, 0];
    for (let t = 0; t <= 5000; t += 1000 / 60) {
      const hidden = Math.floor(t / 300) % 2 === 0 ? 2 : 3;
      const refreshed = t - refreshedAt >= FIGURE_MS;
      if (refreshed) refreshedAt = t;
      const w = countToWrite(shown, hidden, refreshed);
      if (w !== null) [shown, writes] = [w, writes + 1];
    }
    expect(writes).toBeLessThanOrEqual(6);
  });
});

describe('writing the labels (D8)', () => {
  /**
   * A custodian with a neighbor on each near slot, the right one standing high enough to leave the
   * way to the far right slot clear (its box ends at 298.5, the leader's stroke starts at 299): its
   * label goes out there, with a leader.
   */
  const crowd = (dx: number) =>
    scene([
      drone(1, 400 + dx, 300, ACTIVITY_CODE.Custody),
      drone(2, 424 + dx, 287, ACTIVITY_CODE.Search),
      drone(3, 376 + dx, 300, ACTIVITY_CODE.Search),
      drone(4, 400 + dx, 278, ACTIVITY_CODE.Search),
      drone(5, 400 + dx, 322, ACTIVITY_CODE.Search),
    ]);

  test('touches the DOM only where something changed', () => {
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    frame(st, crowd(0), 'mid', 0);
    expect(st.b.count).toBe(1);
    expect(st.b.slot[0]).toBe(4);
    writeLabels(st, pool, host, 'mid');
    expect(writes.n).toBeGreaterThan(0);
    expect(pool[0].el.style.transform).toBe('translate(434px, 291px)');
    expect([pool[0].leader, pool[0].lx1, pool[0].ly1, pool[0].lx2, pool[0].ly2]).toEqual([true, 434, 300, 410, 300]);
    expect(host.dataset.hiddenHigh).toBe('0');
    expect(host.dataset.tier).toBe('mid');

    // The same frame again: nothing is written.
    writes.n = 0;
    frame(st, crowd(0), 'mid', 10);
    writeLabels(st, pool, host, 'mid');
    expect(writes.n).toBe(0);

    // One pixel east: the label's transform and the leader's two x ends, nothing else.
    frame(st, crowd(1), 'mid', 20);
    writeLabels(st, pool, host, 'mid');
    expect(writes.n).toBe(3);
    expect(pool[0].el.style.transform).toBe('translate(435px, 291px)');
  });

  test('counts in data-hidden-high every label of alert priority or more that found no place', () => {
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    // An unheld track in a stage too small for its two-line label.
    frame(st, scene([track(3, 9, 15, 15, false)]), 'mid', 0, null, 30, 30);
    writeLabels(st, pool, host, 'mid');
    expect(st.b.slot[0]).toBe(-1);
    expect(host.dataset.hiddenHigh).toBe('1');
    expect(pool[0].el.hidden).toBe(true);
  });

  test('each shown label carries its key in data-key, written when its element shows another label', () => {
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    frame(st, scene([drone(6, 400, 300, ACTIVITY_CODE.Custody)]), 'mid', 0);
    writeLabels(st, pool, host, 'mid');
    expect(pool[0].el.dataset.key).toBe(String(KEY.drone + 6));
    writes.n = 0;
    frame(st, scene([drone(6, 400, 300, ACTIVITY_CODE.Custody)]), 'mid', 10);
    writeLabels(st, pool, host, 'mid');
    expect(writes.n).toBe(0);
    // The same element now shows another drone's label.
    frame(st, scene([drone(7, 400, 300, ACTIVITY_CODE.Custody)]), 'mid', 20);
    writeLabels(st, pool, host, 'mid');
    expect(pool[0].el.dataset.key).toBe(String(KEY.drone + 7));
  });

  test("an identifier's line 1 takes the mono class, written only when an element changes face (design §4.2)", () => {
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    const badge = [0, 1, 2, 3].map((k) => drone(k + 1, 400 + 14 * k, 300, ACTIVITY_CODE.Search));
    frame(st, scene([drone(6, 400, 300, ACTIVITY_CODE.Custody)]), 'mid', 0);
    writeLabels(st, pool, host, 'mid');
    expect(pool[0].l1.className).toBe('l1 mono');
    writes.n = 0;
    frame(st, scene([drone(6, 400, 300, ACTIVITY_CODE.Custody)]), 'mid', 10);
    writeLabels(st, pool, host, 'mid');
    expect(writes.n).toBe(0);
    // The same element now shows a badge: words, in Sans.
    frame(st, scene(badge), 'far', 20);
    writeLabels(st, pool, host, 'far');
    expect(labelsOf(st, 'badge')).toHaveLength(1);
    expect(pool[0].l1.className).toBe('l1');
  });

  test('an alert with no free slot covers a symbol rather than hide; with the fallback switched off it hides and counts', () => {
    // A handover drone boxed in by searchers, their symbols edge to edge well past its farthest slot.
    const list: Mark[] = [drone(1, 400, 300, ACTIVITY_CODE.Handover)];
    for (let dx = -120; dx <= 120; dx += 24) {
      for (let dy = -100; dy <= 100; dy += 20) if (dx !== 0 || dy !== 0) list.push(drone(100 + list.length, 400 + dx, 300 + dy, ACTIVITY_CODE.Search));
    }
    const count = (cover: boolean) => {
      const writes = { n: 0 };
      const host = node(writes) as unknown as HTMLElement;
      const st = newLabelState(measure);
      labelSwitches.cover = cover;
      try {
        frame(st, scene(list), 'mid', 0);
      } finally {
        labelSwitches.cover = true;
      }
      writeLabels(st, fakePool(writes), host, 'mid');
      return { slot: st.b.slot[0], hidden: host.dataset.hiddenHigh };
    };
    expect(count(false)).toEqual({ slot: -1, hidden: '1' });
    const on = count(true);
    expect(on.slot).toBeGreaterThanOrEqual(0);
    expect(on.hidden).toBe('0');
  });

  test('an alert never covers the stage chrome: with the chrome over the crowd it hides and counts', () => {
    const list: Mark[] = [drone(1, 400, 300, ACTIVITY_CODE.Handover)];
    for (const [dx, dy] of [
      [24, 0],
      [-24, 0],
      [0, -20],
      [0, 20],
    ]) {
      list.push(drone(100 + list.length, 400 + dx, 300 + dy, ACTIVITY_CODE.Search));
    }
    const writes = { n: 0 };
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    // One piece of chrome over the stage round the drone's own symbol: every slot lies under it.
    st.chrome.set([200, 100, 600, 500]);
    st.chromeCount = 1;
    frame(st, scene(list), 'mid', 0);
    expect(st.b.chrome).toBe(1);
    writeLabels(st, fakePool(writes), host, 'mid');
    expect(st.b.slot[0]).toBe(-1);
    expect(host.dataset.hiddenHigh).toBe('1');
  });
});

describe('mission area labels (spec §7.5)', () => {
  /** A map camera straight down over (500, 500), 1 m per px, on an 800 × 600 stage. */
  function mapCamera(): THREE.OrthographicCamera {
    const camera = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 10_000);
    camera.position.set(500, 5000, -500);
    camera.up.set(0, 0, -1);
    camera.lookAt(500, 0, -500);
    camera.updateMatrixWorld();
    return camera;
  }

  test("follow the areas the stage publishes: a new one is labelled, a pending one says so, one gone is gone", () => {
    const st = newLabelState(measure);
    const camera = mapCamera();
    const areaFrame = (anchors: AreaAnchor[]) => {
      collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600);
      addAreas(st, anchors, camera, 800, 600);
      placeLabels(st, 800, 600);
      return labelsOf(st, 'area').map((l) => l.text.line1);
    };
    // Each with the drones inside: none here (OD43).
    const scenario = [area('Junction watch · P1', 500, 500)];
    expect(areaFrame(scenario)).toEqual(['Junction watch · P1 · 0']);
    const drawn = [...scenario, area('North arm · pending', 600, 600, true)];
    expect(areaFrame(drawn)).toEqual(['Junction watch · P1 · 0', 'North arm · pending · 0']);
    // The same list again reuses its label texts: nothing is made per frame.
    const texts = labelsOf(st, 'area').map((l) => l.text);
    areaFrame(drawn);
    expect(labelsOf(st, 'area').map((l) => l.text)).toEqual(texts);
    expect(labelsOf(st, 'area')[1].text).toBe(texts[1]);
    // Applied: its priority in place of pending. After a seek back before it: gone.
    expect(areaFrame([...scenario, area('North arm · P2', 600, 600)])).toEqual(['Junction watch · P1 · 0', 'North arm · P2 · 0']);
    expect(areaFrame(scenario)).toEqual(['Junction watch · P1 · 0']);
    // Off the stage: not labelled.
    expect(areaFrame([area('Far · P1', 5000, 500)])).toEqual([]);
  });

  test("a pending area's label outranks the other area labels, and gives way to alerts (M7)", () => {
    const st = newLabelState(measure);
    collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600);
    addAreas(st, [area('Junction watch · P1', 500, 500), area('North arm · pending', 600, 600, true)], mapCamera(), 800, 600);
    const [applied, pending] = labelsOf(st, 'area').map((l) => l.text.priority);
    expect(applied).toBe(PRIORITY.area);
    expect(pending).toBeGreaterThan(PRIORITY.area);
    expect(pending).toBeLessThan(PRIORITY.alert);
  });

  /** The index of the label `key` this frame, −1 for none. */
  const indexOf = (st: LabelState, key: number) => {
    for (let i = 0; i < st.b.count; i++) if (st.keys[i] === key) return i;
    return -1;
  };
  /** A display frame's fleet: one entry at each (e, n). */
  const fleetOf = (at: [number, number][]) => {
    const fleet = new Float32Array(at.length * FLEET_STRIDE);
    at.forEach(([e, n], k) => fleet.set([k + 1, e, n, 0, 0], k * FLEET_STRIDE));
    return { fleet, fleetCount: at.length };
  };

  test('rank by the drones inside, as the Areas list counts them, then P1 above P2, then the stage order: a step down from PRIORITY.area each, all above a searching drone, the emptiest last; a pending area keeps its own rank (OD42 1)', () => {
    const st = newLabelState(measure);
    // Three drones in B, one in A, none in C (P1) or D (P2).
    const fleet = fleetOf([
      [600, 600],
      [601, 601],
      [602, 599],
      [500, 500],
    ]);
    const anchors = [area('A · P2', 500, 500), area('B · P2', 600, 600), area('C · P1', 400, 400, false, 2), area('D · P2', 300, 350), area('E · pending', 700, 700, true)];
    collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600);
    addAreas(st, anchors, mapCamera(), 800, 600, fleet);
    const placedAt = (k: number) => st.b.priority[indexOf(st, KEY.area + k)];
    expect([0, 1, 2, 3, 4].map(placedAt)).toEqual([areaPriority(1, 5), areaPriority(0, 5), areaPriority(2, 5), areaPriority(3, 5), PRIORITY.areaPending]);
    // Steps of 1/16 for five areas, each a float32 the solver holds exactly: 3, 2.9375 … 2.75.
    expect([0, 1, 4].map((r) => areaPriority(r, 5))).toEqual([PRIORITY.area, 2.9375, 2.75]);
    const ranked = [1, 0, 2, 3].map(placedAt);
    expect(ranked.every((p, r) => r === 0 || p < ranked[r - 1])).toBe(true);
    expect(Math.min(...ranked)).toBeGreaterThan(PRIORITY.search);
    // No drone anywhere: P1 first, then the stage order.
    collectLabels(st, scene([]), 'mid', newFocus(), 1000, 800, 600);
    addAreas(st, anchors, mapCamera(), 800, 600);
    expect([0, 1, 2, 3].map(placedAt)).toEqual([areaPriority(1, 5), areaPriority(2, 5), areaPriority(0, 5), areaPriority(3, 5)]);
  });

  test("an area's label reads the drones inside as the area figures' one owner published them, the Areas list's figure: its words change on the frame a new version comes, never with the frame read now nor at the layer's own text tick, while its rank follows the frame at once (OD43; Task 12d fix I1)", () => {
    const st = newLabelState(measure);
    const camera = mapCamera();
    const anchors = [area('A · P2', 500, 500), area('B · P1', 600, 600, false, 2), area('C · pending', 700, 700, true)];
    const words = (now: number, fleet: { fleet: Float32Array; fleetCount: number }, figures: { counts: number[]; version: number }, list = anchors) => {
      collectLabels(st, scene([]), 'mid', newFocus(), now, 800, 600);
      addAreaLabels(st, list, camera, 800, 600, fleet, figures);
      return list.map((_, k) => labelsOf(st, 'area').find((l) => l.key === KEY.area + k)?.text.line1 ?? null);
    };
    // Two drones in A, one in C, none in B, as the owner read them: the pending area counts as its Areas list row does.
    const first = fleetOf([
      [500, 500],
      [501, 499],
      [700, 700],
    ]);
    expect(words(0, first, { counts: [2, 0, 1], version: 1 })).toEqual(['A · P2 · 2', 'B · P1 · 0', 'C · pending · 1']);
    // Half a second on, three in B, the figures not read again: the rank follows at once, the words hold.
    const next = fleetOf([
      [600, 600],
      [601, 601],
      [602, 599],
    ]);
    expect(words(500, next, { counts: [2, 0, 1], version: 1 })).toEqual(['A · P2 · 2', 'B · P1 · 0', 'C · pending · 1']);
    expect(st.b.priority[st.keys.indexOf(KEY.area + 1)]).toBe(areaPriority(0, 3));
    // The layer's own text tick, the same version: still the published words, never this frame's count.
    expect(words(FIGURE_MS, next, { counts: [2, 0, 1], version: 1 })).toEqual(['A · P2 · 2', 'B · P1 · 0', 'C · pending · 1']);
    // A new version between the layer's ticks: its words on that frame.
    expect(words(FIGURE_MS + 200, next, { counts: [0, 3, 0], version: 2 })).toEqual(['A · P2 · 0', 'B · P1 · 3', 'C · pending · 0']);
    // Between versions the text is the same object: nothing is made per frame.
    const held = labelsOf(st, 'area')[1].text;
    words(FIGURE_MS + 300, first, { counts: [0, 3, 0], version: 2 });
    expect(labelsOf(st, 'area')[1].text).toBe(held);
    // The stage publishes another list (C applied and D drawn), read at once with it: every area's words, never another's.
    const applied = [anchors[0], anchors[1], area('C · P2', 700, 700), area('D · pending', 300, 350, true)];
    expect(words(FIGURE_MS + 400, first, { counts: [2, 0, 1, 0], version: 3 }, applied)).toEqual(['A · P2 · 2', 'B · P1 · 0', 'C · P2 · 1', 'D · pending · 0']);
    // Each heard in words after its figure, unseen.
    expect(labelsOf(st, 'area').map((l) => l.text.heard)).toEqual([' drones inside', ' drones inside', ' drone inside', ' drones inside']);
  });

  test("an area label keeps its place when only its figure's digits change, by its remembered place, not the slot order: settled away from its first place, it stays there once that is free; one more digit widens its box away from its point, the place kept while free (OD43; Task 12d fix m7)", () => {
    const st = newLabelState(measure);
    const camera = mapCamera();
    const anchors = [area('A · P2', 500, 500)];
    const placed = (layer: LabelState, now: number, inside: number, version: number) => {
      collectLabels(layer, scene([]), 'mid', newFocus(), now, 800, 600);
      const fleet = fleetOf(Array.from({ length: inside }, (_, d): [number, number] => [495 + (d % 10), 495 + Math.floor(d / 10)]));
      addAreaLabels(layer, anchors, camera, 800, 600, fleet, { counts: [inside], version });
      placeLabels(layer, 800, 600);
      const i = indexOf(layer, KEY.area);
      return { words: layer.texts[i]!.line1, anchor: layer.b.anchor[i], slot: layer.b.slot[i], x: layer.b.x[i], y: layer.b.y[i], w: layer.b.w[i] };
    };
    // Its first place, on an empty stage: right of its vertex mean.
    const first = placed(newLabelState(measure), 0, 3, 1);
    expect([first.anchor, first.slot]).toEqual([0, 0]);
    // The stage chrome over that place and every place right of the point: the label settles elsewhere.
    st.chrome.set([first.x - 4, 200, 800, 400]);
    st.chromeCount = 1;
    const three = placed(st, 0, 3, 1);
    expect(three.words).toBe('A · P2 · 3');
    expect([three.anchor, three.slot]).not.toEqual([0, 0]);
    // The chrome gone, the first place free again: the label keeps where it stands, the same figure, then a new figure of as
    // many digits (the type's figures are tabular), its text made again: the same place, the same box.
    st.chromeCount = 0;
    expect(placed(st, 100, 3, 1)).toEqual(three);
    expect(placed(st, 200, 5, 2)).toEqual({ ...three, words: 'A · P2 · 5' });
    // One more digit: one figure wider, the place kept, the box growing away from the point it stands by.
    const twelve = placed(st, 300, 12, 3);
    expect(twelve).toEqual({ ...three, words: 'A · P2 · 12', w: three.w + 7, x: three.slot % 4 === 1 ? three.x - 7 : three.slot % 4 >= 2 ? three.x - 3.5 : three.x });
  });

  test("a label's unseen words follow its line 1 inside it, so a screen reader hears `· 44 drones inside` in one line; a label without any carries none (OD43)", () => {
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    const st = newLabelState(measure);
    const camera = mapCamera();
    const show = (now: number, fleet: { fleet: Float32Array; fleetCount: number }, marks: Mark[] = []) => {
      collectLabels(st, scene(marks), 'mid', newFocus(), now, 800, 600);
      addAreas(st, [area('A · P2', 500, 500)], camera, 800, 600, fleet, now);
      placeLabels(st, 800, 600);
      writeLabels(st, pool, host, 'mid');
      const p = pool[st.keys.indexOf(KEY.area)];
      return { words: p.l1.textContent, heard: p.heard.textContent, inside: (p.l1 as unknown as { kids: unknown[] }).kids.includes(p.heard) };
    };
    expect(show(0, fleetOf([[500, 500]]))).toEqual({ words: 'A · P2 · 1', heard: ' drone inside', inside: true });
    // A new figure: new words, and the unseen ones after them again.
    expect(show(FIGURE_MS, fleetOf([[500, 500], [501, 501]]))).toEqual({ words: 'A · P2 · 2', heard: ' drones inside', inside: true });
    // The same element showing a drone's label carries no unseen words.
    collectLabels(st, scene([drone(6, 400, 300, ACTIVITY_CODE.Custody)]), 'mid', newFocus(), 2 * FIGURE_MS, 800, 600);
    placeLabels(st, 800, 600);
    writeLabels(st, pool, host, 'mid');
    expect([pool[0].l1.textContent, (pool[0].l1 as unknown as { kids: unknown[] }).kids.includes(pool[0].heard)]).toEqual(['D6', false]);
  });

  test('with no room at its vertex mean the label stands by its own outline, just inside or outside the middle of a side: above or below a level side, beside an upright one; it keeps that place while it stays free (OD42 1)', () => {
    const st = newLabelState(measure);
    // A 200 m square about (500, 500), its sides at x 300 and 500 px and y 200 and 400 px; the stage chrome over its middle.
    st.chrome.set([330, 230, 470, 370]);
    st.chromeCount = 1;
    const square = [area('Junction watch · P1', 500, 500, false, 2, 100)];
    collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600);
    addAreas(st, square, mapCamera(), 800, 600);
    let i = indexOf(st, KEY.area);
    // The points along the outline, the middles of the south, east, north and west sides, then each side's quarters: each
    // first with the side of its edge inside the square (above the south side, left of the east one, below the north one,
    // right of the west one) where the whole box fits inside (Task 12b review I1: by a level side's quarter the 141 px label
    // would cross an upright side, so it counts as neither), then all again with the side outside.
    const masks = Array.from(st.b.altMask.slice(st.b.altStart[i], st.b.altStart[i] + st.b.altCount[i]));
    const insides = [SIDE_ABOVE, SIDE_LEFT, SIDE_BELOW, SIDE_RIGHT];
    const quarters = [0, SIDE_LEFT, 0, SIDE_RIGHT];
    const outsides = [SIDE_BELOW, SIDE_RIGHT, SIDE_ABOVE, SIDE_LEFT];
    expect(masks).toEqual([...insides, ...quarters, ...quarters, ...outsides, ...outsides, ...outsides]);
    placeLabels(st, 800, 600);
    // Above the south side's middle, centred on it `NEAR_GAP_PX` off: just inside the square, clear of the chrome.
    expect([st.b.anchor[i], st.b.slot[i], st.b.x[i], st.b.y[i] + st.b.h[i]]).toEqual([1, 2, Math.round(400 - st.b.w[i] / 2), 400 - NEAR_GAP_PX]);
    // The chrome gone, the next frame tries its place first: it stays by the outline, no jump back to the middle.
    st.chromeCount = 0;
    collectLabels(st, scene([]), 'mid', newFocus(), 1000, 800, 600);
    addAreas(st, square, mapCamera(), 800, 600);
    placeLabels(st, 800, 600);
    i = indexOf(st, KEY.area);
    expect([st.b.anchor[i], st.b.slot[i]]).toEqual([1, 2]);
  });

  test('labelPlaces reads, for the tests alone, every place an area’s label could have stood in on the frame last placed and what refused each: the eight about its vertex mean, then just inside and just outside each point of its outline, near and then far; a point’s other sides are no places of it (design §9 rule 4)', () => {
    const st = newLabelState(measure);
    // The square of the test above, the stage chrome over its middle: the label stands above the south side's middle.
    st.chrome.set([330, 230, 470, 370]);
    st.chromeCount = 1;
    collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600);
    addAreas(st, [area('Junction watch · P1', 500, 500, false, 2, 100)], mapCamera(), 800, 600);
    placeLabels(st, 800, 600);
    const read = labelPlaces(KEY.area)!;
    expect([read.key, read.text.startsWith('Junction watch · P1'), read.shown, read.priority]).toEqual([KEY.area, true, true, PRIORITY.area]);
    // Twelve points along a square, its four middles and eight quarters: eight places of its own, then a near and a far
    // place on each side of each point, every point's inside before any outside, every near before any far.
    expect(read.places.length).toBe(8 + 4 * 12);
    const points = Array.from({ length: 12 }, (_, t) => t);
    expect(read.places.slice(8).map((p) => `${p.by} ${p.point} ${p.far ? 'far' : 'near'}`)).toEqual([
      ...points.map((t) => `inside ${t} near`),
      ...points.map((t) => `outside ${t} near`),
      ...points.map((t) => `inside ${t} far`),
      ...points.map((t) => `outside ${t} far`),
    ]);
    // The side of each middle that lies inside the square, then the side outside: above the south side, left of the east
    // one, below the north one, right of the west one; the far places the same sides, four slots on.
    expect(read.places.slice(8, 12).map((p) => p.slot)).toEqual([2, 1, 3, 0]);
    expect(read.places.slice(20, 24).map((p) => p.slot)).toEqual([3, 0, 2, 1]);
    expect(read.places.slice(32, 36).map((p) => p.slot)).toEqual([6, 5, 7, 4]);
    // About its vertex mean every place is under the chrome, and the reading names it.
    expect(read.places.slice(0, 8).map((p) => [p.by, p.point, p.slot, p.refused, p.blocker, p.rank])).toEqual(points.slice(0, 8).map((slot) => ['own', -1, slot, 'chrome', 'the stage chrome', null]));
    // The first place left free is the one the solver took: just inside the south side's middle, above it.
    const free = read.places.find((p) => p.refused === null)!;
    const i = indexOf(st, KEY.area);
    expect([free.by, free.point, free.slot, free.far, st.b.anchor[i], st.b.slot[i]]).toEqual(['inside', 0, 2, false, 1, 2]);
    // By a level side's quarter the label's box would cross an upright side: no place inside there, near or far.
    for (const t of [4, 6, 8, 10]) expect(read.places.filter((p) => p.by === 'inside' && p.point === t).map((p) => p.refused), `point ${t}`).toEqual(['not wholly inside its outline', 'not wholly inside its outline']);
    // No label with that key on the frame: nothing to read.
    expect(labelPlaces(KEY.area + 7)).toBeNull();
    // The reading carries what a test needs to check a refusal for itself: the label's area, every outline on the frame,
    // each place's box and the point it stands by, and a far place's leader box where its own box was free.
    expect([read.area, read.outlines.length, read.outlines[0].shown, read.outlines[0].xy.length]).toEqual([0, 1, true, 4]);
    expect(read.places.every((p) => p.box.length === 4 && p.at.length === 2 && Math.abs(p.box[2] - p.box[0] - st.b.w[i]) < 1e-6)).toBe(true);
    expect(read.places.slice(0, 8).every((p) => p.at[0] === st.b.ax[i] && p.at[1] === st.b.ay[i])).toBe(true);
    expect([free.at[0], free.box[3] <= free.at[1], free.lead]).toEqual([st.b.altX[st.b.altStart[i]], true, null]);
    expect(read.places.filter((p) => p.far && p.refused === null).map((p) => p.lead !== null)).toEqual(read.places.filter((p) => p.far && p.refused === null).map(() => true));
    expect(read.places.filter((p) => !p.far).every((p) => p.lead === null)).toBe(true);

    // A mask that refuses a place for no reason the layer's rules give is not read as one. The same square with every
    // outside place's mask zeroed by hand: each such place reads `not allowed`, never `in a neighbour`, since the square
    // has no neighbour. Before the reading asked the outlines, it named them all `in a neighbour` by elimination.
    const zeroed = newLabelState(measure);
    zeroed.chrome.set([330, 230, 470, 370]);
    zeroed.chromeCount = 1;
    collectLabels(zeroed, scene([]), 'mid', newFocus(), 0, 800, 600);
    addAreas(zeroed, [area('Junction watch · P1', 500, 500, false, 2, 100)], mapCamera(), 800, 600);
    const z = indexOf(zeroed, KEY.area);
    const half = zeroed.b.altCount[z] >> 1;
    for (let k = 0; k < half; k++) zeroed.b.altMask[zeroed.b.altStart[z] + half + k] = 0;
    placeLabels(zeroed, 800, 600);
    const outside = labelPlaces(KEY.area)!.places.filter((p) => p.by === 'outside').map((p) => p.refused);
    expect([half, outside.length, [...new Set(outside)]]).toEqual([12, 24, ['not allowed']]);

    // Two squares side by side: the places right of the west one's vertex mean stand in the east one.
    const two = newLabelState(measure);
    collectLabels(two, scene([]), 'mid', newFocus(), 0, 800, 600);
    addAreas(two, [area('West · P2', 500, 500, false, 1, 40), area('East · P2', 580, 500, false, 1, 40)], mapCamera(), 800, 600);
    placeLabels(two, 800, 600);
    expect(labelPlaces(KEY.area)!.places.filter((p) => p.by === 'own' && (p.slot & 3) === 0).map((p) => p.refused)).toEqual(['in a neighbour', 'in a neighbour']);

    // A held track on the square's vertex mean, labelled at a higher rank: its symbol and its label each refuse places,
    // and the reading names the track and the rank its label was placed at.
    const held = newLabelState(measure);
    collectLabels(held, scene([track(1, 1, 400, 300, true)]), 'mid', newFocus(), 0, 800, 600);
    addAreas(held, [area('Junction watch · P1', 500, 500, false, 2, 100)], mapCamera(), 800, 600);
    placeLabels(held, 800, 600);
    const over = labelPlaces(KEY.area)!;
    const name = labelsOf(held, 'track')[0].text.line1;
    const by = (why: string) => over.places.filter((p) => p.refused === why).map((p) => [p.blocker, p.rank]);
    expect([by('symbol').length > 0, by('label').length > 0, over.priority < PRIORITY.held]).toEqual([true, true, true]);
    expect([...by('symbol'), ...by('label')].every(([blocker, rank]) => blocker === name && rank === PRIORITY.held)).toBe(true);
  });

  test('an area whose vertex mean is off the stage is named by its outline where that is on it (OD42 1)', () => {
    const st = newLabelState(measure);
    // A 400 m square about (1000, 500): its middle 100 px past the stage's right edge, its west side at x 700 px.
    collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600);
    addAreas(st, [area('E · P2', 1000, 500, false, 1, 200)], mapCamera(), 800, 600);
    placeLabels(st, 800, 600);
    const i = indexOf(st, KEY.area);
    // Right of the west side's middle (the fourth point), inside the square and the stage.
    expect([st.b.anchor[i], st.b.slot[i], st.b.x[i], st.b.x[i] + st.b.w[i] <= 800]).toEqual([4, 0, 700 + NEAR_GAP_PX, true]);
  });

  test("a label that takes an area label's index the next frame starts afresh: no other anchor, every slot of its own allowed (Task 12b review M3)", () => {
    const st = newLabelState(measure);
    // Two 80 m squares side by side: the west one's label, the first added, offers its outline, and its own anchor refuses
    // the places right of it, in the east square.
    collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600);
    addAreas(st, [area('West · P2', 500, 500, false, 1, 40), area('East · P2', 580, 500, false, 1, 40)], mapCamera(), 800, 600);
    const i = indexOf(st, KEY.area);
    expect([i, st.b.altCount[i] > 0, st.b.ownMask[i] & SIDE_RIGHT]).toEqual([0, true, 0]);
    placeLabels(st, 800, 600);
    // The next frame a drone's label is the first added, at that index, by its symbol at the stage's middle.
    collectLabels(st, scene([drone(5, 400, 300, ACTIVITY_CODE.Search)]), 'near', newFocus(), 1000, 800, 600);
    expect([labelsOf(st, 'drone').length, st.keys[0] === KEY.drone + 5, st.b.altCount[0], st.b.ownMask[0]]).toEqual([1, true, 0, EVERY_SLOT]);
    placeLabels(st, 800, 600);
    expect([st.b.anchor[0], st.b.slot[0]]).toEqual([0, 0]);
  });

  /** Valley Watch's five areas (`scenarios/valley-watch.json`), in the stage's order, each with its weight (2 is P1). */
  const VALLEY_WATCH: [string, number, Vec2[]][] = [
    [
      'Highway corridor · P2',
      1,
      [
        { e: 0, n: 1900 },
        { e: 6200, n: 1900 },
        { e: 10230, n: 3700 },
        { e: 10230, n: 5600 },
        { e: 6200, n: 5500 },
        { e: 3700, n: 5600 },
        { e: 1300, n: 4600 },
        { e: 0, n: 3200 },
      ],
    ],
    [
      'North road · P2',
      1,
      [
        { e: 3900, n: 5500 },
        { e: 6100, n: 5500 },
        { e: 6100, n: 8300 },
        { e: 5100, n: 10230 },
        { e: 3900, n: 10230 },
      ],
    ],
    [
      'Northwest spur · P2',
      1,
      [
        { e: 2700, n: 5500 },
        { e: 3700, n: 5500 },
        { e: 3700, n: 7800 },
        { e: 2700, n: 7800 },
      ],
    ],
    [
      'Northeast basin · P2',
      1,
      [
        { e: 8200, n: 8400 },
        { e: 10230, n: 8400 },
        { e: 10230, n: 10230 },
        { e: 8200, n: 10230 },
      ],
    ],
    [
      'Junction watch · P1',
      2,
      [
        { e: 2700, n: 4400 },
        { e: 3800, n: 4400 },
        { e: 3800, n: 5500 },
        { e: 2700, n: 5500 },
      ],
    ],
  ];
  /**
   * The 1600 × 900 fit's scale, m per px (Northwest spur's 1000 m are 65 px there), and each label's words with no drone
   * inside as wide as the browser sets them at that fit (OD43: `Highway corridor · P2 · 0`; the boxes, 8 px wider, read 141,
   * 107, 133, 135 and 131 px; one more digit adds 7.2 px).
   */
  const FIT_MPP = 15.4;
  const FIT_WORDS: Record<string, number> = { 'Highway corridor · P2 · 0': 133, 'North road · P2 · 0': 99, 'Northwest spur · P2 · 0': 125, 'Northeast basin · P2 · 0': 127, 'Junction watch · P1 · 0': 123 };
  /** The map at that scale, straight down over the tile's middle, on a 1600 × 900 stage. */
  function fitCamera(): THREE.OrthographicCamera {
    const [halfW, halfH] = [(1600 * FIT_MPP) / 2, (900 * FIT_MPP) / 2];
    const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 1, 100_000);
    camera.position.set(5115, 20_000, -5115);
    camera.up.set(0, 0, -1);
    camera.lookAt(5115, 0, -5115);
    camera.updateMatrixWorld();
    return camera;
  }
  /** Valley Watch's area labels at the fit, no drone inside any, their words as wide as `words` sets them. */
  function valleyWatchAtFit(words = FIT_WORDS): { st: LabelState; camera: THREE.OrthographicCamera } {
    const st = newLabelState((text) => words[text] ?? measure(text));
    const camera = fitCamera();
    const anchors = VALLEY_WATCH.map(([text, weight, polygon]) => areaAnchor(text, polygon, weight, false, () => 0));
    collectLabels(st, scene([]), 'mid', newFocus(), 0, 1600, 900);
    addAreas(st, anchors, camera, 1600, 900);
    return { st, camera };
  }
  /**
   * The slots area `k` allows by the point (e, n) along its outline: those of its inside block (tried first) and of its
   * outside block; −1 for a point it does not offer.
   */
  function placesAt(st: LabelState, camera: THREE.Camera, k: number, e: number, n: number): { inside: number; outside: number } {
    const i = indexOf(st, KEY.area + k);
    const p = new THREE.Vector3(e, 0, -n).project(camera);
    const [px, py] = [((p.x + 1) / 2) * 1600, ((1 - p.y) / 2) * 900];
    const [start, half] = [st.b.altStart[i], st.b.altCount[i] / 2];
    for (let t = 0; t < half; t++) {
      if (Math.abs(st.b.altX[start + t] - px) < 0.01 && Math.abs(st.b.altY[start + t] - py) < 0.01) return { inside: st.b.altMask[start + t], outside: st.b.altMask[start + half + t] };
    }
    return { inside: -1, outside: -1 };
  }

  test("an area's label never stands in a neighbour: at Valley Watch's 1600 × 900 fit, a place whose box's centre or a corner lies inside another area that does not hold the label's own point is refused, the own anchor's slots too; a place counts as inside only when its whole box lies inside its own outline (Task 12b review I1)", () => {
    const { st, camera } = valleyWatchAtFit();
    const [spur, junction] = [2, 4];
    // Northwest spur, 65 px wide, its label 133 px: east of its east side the box lies in North road, 13 px away, which does
    // not hold the side, so every place there is refused; west of its west side it stands on open ground, near and far.
    for (const n of [6650, 6075, 7225]) {
      expect(placesAt(st, camera, spur, 3700, n).outside, `east of the east side at n ${n}`).toBe(0);
      expect(placesAt(st, camera, spur, 2700, n).outside, `west of the west side at n ${n}`).toBe(SIDE_LEFT);
    }
    // North of its north side the 133 px box reaches into North road at every point, 5 px by its west quarter, more by the
    // middle and the east quarter: refused. A box that ends short of North road is allowed there: the label at its width
    // before it carried a figure, 116 px, ends 4 px short by the west quarter (and still reaches in by the middle).
    expect([2950, 3200, 3450].map((e) => placesAt(st, camera, spur, e, 7800).outside)).toEqual([0, 0, 0]);
    const narrow = valleyWatchAtFit({ ...FIT_WORDS, 'Northwest spur · P2 · 0': 108 });
    expect([2950, 3200].map((e) => placesAt(narrow.st, narrow.camera, spur, e, 7800).outside)).toEqual([SIDE_ABOVE, 0]);
    // South of its south side it would stand in Junction watch: the shared side is not strictly inside Junction watch, so it
    // does not hold the label's point.
    expect(placesAt(st, camera, spur, 3200, 5500).outside).toBe(0);
    // The review's case: right of its west side the box crosses its east side, and on into North road. Not inside.
    expect(placesAt(st, camera, spur, 2700, 6650).inside).toBe(0);
    // Its own anchor, the vertex mean: right of it, above and below, the box reaches North road; left of it, open ground.
    expect(st.b.ownMask[indexOf(st, KEY.area + spur)]).toBe(SIDE_LEFT);
    // Junction watch, inside Highway corridor but for its north-west corner: east of its east side the box lies in the
    // corridor, which holds that side too, so it may stand there; north of its north side it would stand in Northwest spur.
    expect(placesAt(st, camera, junction, 3800, 4950).outside).toBe(SIDE_RIGHT);
    expect(placesAt(st, camera, junction, 3250, 5500).outside).toBe(0);
    // Its own anchor's slots stand in the corridor, which holds the vertex mean, all but the far place above: its top-right
    // corner reaches North road.
    expect(st.b.ownMask[indexOf(st, KEY.area + junction)]).toBe(EVERY_SLOT ^ (1 << (FAR_SLOT + 2)));
    // 71 px wide for a 131 px label: no place by its outline lies wholly inside it.
    const i = indexOf(st, KEY.area + junction);
    expect(Array.from(st.b.altMask.slice(st.b.altStart[i], st.b.altStart[i] + st.b.altCount[i] / 2))).toEqual(new Array(st.b.altCount[i] / 2).fill(0));
  });
});

describe("the exercise boundary's label (design §4.4 F15)", () => {
  /** A map camera straight down over (500, 500), 1 m per px, on an 800 × 600 stage. */
  function mapCamera(): THREE.OrthographicCamera {
    const camera = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 10_000);
    camera.position.set(500, 5000, -500);
    camera.up.set(0, 0, -1);
    camera.lookAt(500, 0, -500);
    camera.updateMatrixWorld();
    return camera;
  }
  const label: LabelText = { line1: 'EXERCISE AREA · 10.24 KM', line2: '', tone: 'plain', priority: PRIORITY.boundary };
  /** The tile's north-west corner at (150, 750), 50 px in from the stage's top left. */
  const corner: BoundaryAnchor = { label, x: 150, y: 0, z: -750 };
  const at = (st: LabelState, key: number) => {
    for (let i = 0; i < st.b.count; i++) if (st.keys[i] === key) return i;
    return -1;
  };

  test('stands beside the corner as the camera sees it, along the north edge; none while the corner is off the stage', () => {
    const st = newLabelState(measure);
    collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600);
    addBoundaryLabel(st, corner, mapCamera(), 800, 600);
    placeLabels(st, 800, 600);
    const i = at(st, KEY.boundary);
    expect(labelsOf(st, 'boundary').map((l) => l.text)).toEqual([label]);
    expect([st.b.ax[i], st.b.ay[i]].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([50, 50]);
    // Its first place: right of the corner, centred on the edge line, so it reads along the north edge from the corner.
    expect([st.b.slot[i], st.b.x[i], st.b.y[i]]).toEqual([0, 56, 50 - 9]);
    collectLabels(st, scene([]), 'mid', newFocus(), 1000, 800, 600);
    addBoundaryLabel(st, { ...corner, x: 5000 }, mapCamera(), 800, 600);
    expect(labelsOf(st, 'boundary')).toEqual([]);
  });

  test("yields to an area label: with room for one label there, the area's takes it, whichever is added first", () => {
    for (const boundaryFirst of [true, false]) {
      const st = newLabelState(measure);
      collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600);
      const junction = () => addAreas(st, [area('Junction watch · P1', 150, 750)], mapCamera(), 800, 600);
      const boundary = () => addBoundaryLabel(st, corner, mapCamera(), 800, 600);
      // Added first, the boundary label would take the place on a tie (the solver keeps the order of equal priorities).
      if (boundaryFirst) {
        boundary();
        junction();
      } else {
        junction();
        boundary();
      }
      // A strip 40 px high from the corner's column rightward: one label's row, and only right of the anchor.
      placeLabels(st, 800, 600, { left: 50, top: 30, right: 800, bottom: 70 });
      expect([st.b.slot[at(st, KEY.area)], st.b.slot[at(st, KEY.boundary)]], boundaryFirst ? 'boundary added first' : 'area added first').toEqual([0, -1]);
    }
  });

  test('ranks below every label the layer adds, one the selection dims too, so it hides first', () => {
    const st = newLabelState(measure);
    const f = newFocus();
    // A selection that relates to nothing on the stage: the drone's and the station's labels dim; a ghost's never does
    // (design §4.5), and still ranks above the boundary's.
    updateFocus(f, { kind: 'track', origin: 99, seq: 1 }, NO_LINKS);
    const station: Mark = { kind: MARK.station, a: 0, x: 400, y: 200, cell: cellOf('ground-station') };
    collectLabels(st, scene([ghost(0, 200, 300), station, drone(3, 600, 300, ACTIVITY_CODE.Search)]), 'near', f, 0, 800, 600);
    addAreas(st, [area('Junction watch · P1', 500, 500)], mapCamera(), 800, 600);
    addBoundaryLabel(st, corner, mapCamera(), 800, 600);
    const i = at(st, KEY.boundary);
    expect(Array.from(st.dim.subarray(0, 3))).toEqual([0, 1, 1]);
    expect(st.b.count).toBe(5);
    for (let k = 0; k < st.b.count; k++) if (k !== i) expect(st.b.priority[k], String(st.keys[k])).toBeGreaterThan(st.b.priority[i]);
    // Never dimmed itself: it is the map's structure, as an area's label is.
    expect(st.dim[i]).toBe(0);
  });
});

describe('the measured region\'s label (M2 §6.5, §9): "Interference (measured)" on its main cluster', () => {
  /** A map camera straight down over (500, 500), 1 m per px, on an 800 × 600 stage: (e, n) at (e − 100, 800 − n) px. */
  function mapCamera(): THREE.OrthographicCamera {
    const camera = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 10_000);
    camera.position.set(500, 5000, -500);
    camera.up.set(0, 0, -1);
    camera.lookAt(500, 0, -500);
    camera.updateMatrixWorld();
    return camera;
  }
  // 100 m cells, 10 × 10. A 2 × 2 cluster (46, 47, 56, 57; centres 650 to 750 m east, 450 to 550 m north) and cell 22
  // alone (centre 250, 250), which the report lists first: the label once stood on `raised[0]`.
  const grid = { cell_m: 100, cols: 10, rows: 10 };
  const clusters = interferenceClusters([22, 46, 47, 56, 57], grid);
  const stage = { left: 0, top: 0, right: 800, bottom: 600 };
  const px = (v: number) => Math.round(v * 1e6) / 1e6;
  /** The label this frame on the visible stage `inside`: its anchor and its other anchors, px, or null when it has none. */
  const anchors = (inside: typeof stage) => {
    const st = newLabelState(measure);
    collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600);
    addInterferenceLabel(st, clusters, grid, () => 0, mapCamera(), 800, 600, inside);
    const labels = labelsOf(st, 'interference');
    if (labels.length === 0) return null;
    expect(labels).toEqual([{ key: KEY.interference, text: { line1: 'Interference (measured)', line2: '', tone: 'plain', priority: PRIORITY.area } }]);
    const b = st.b;
    const i = Array.from(st.keys.subarray(0, b.count)).indexOf(KEY.interference);
    const others = Array.from({ length: b.altCount[i] }, (_, k) => [px(b.altX[b.altStart[i] + k]), px(b.altY[b.altStart[i] + k])]);
    expect(Array.from(b.altMask.subarray(b.altStart[i], b.altStart[i] + b.altCount[i]))).toEqual(others.map(() => EVERY_SLOT));
    return { at: [px(b.ax[i]), px(b.ay[i])], others };
  };

  test("stands on the largest cluster's cell nearest its centroid while it is on the stage, not on the cell the report lists first", () => {
    expect(clusters).toEqual([[46, 47, 56, 57], [22]]);
    // Cell 46's centre, (650, 450) m; where it has no room, by 47, 56 and 57 in turn, never by cell 22, another cluster.
    expect(anchors(stage)).toEqual({ at: [550, 350], others: [[650, 350], [550, 250], [650, 250]] });
  });

  test("moves to the cluster's next cell the visible stage shows, then to the next cluster, and is not drawn when no raised cell is on the stage", () => {
    // A panel over the stage's left 600 px leaves 47 (750, 450) and 57 the cluster's only cells in sight: 47 first, then 57.
    expect(anchors({ ...stage, left: 600 })).toEqual({ at: [650, 350], others: [[650, 250]] });
    // The cluster off the visible stage (a panel over its right half): cell 22, the next cluster, at (250, 250) m.
    expect(anchors({ ...stage, right: 400 })).toEqual({ at: [150, 550], others: [] });
    // No raised cell in sight: no label, rather than one off the stage.
    expect(anchors({ left: 0, top: 0, right: 100, bottom: 100 })).toBeNull();
  });

  /**
   * One frame of the layer on `st` for a picture's raised cells: on the visible stage `inside`, with symbol boxes (x0, y0,
   * x1, y1) in the way, after a landing when given, the region drawn unless `drawn` is false. The cell the label stands by
   * (`interferenceCell`), its box's top-left corner (null when hidden or not drawn), and its anchors' cells.
   */
  const frame = (st: LabelState, raised: number[], { inside = stage, walls = [] as number[][], landing = null as object | null, drawn = true } = {}) => {
    collectLabels(st, scene([]), 'mid', newFocus(), 0, 800, 600, inside, '', undefined, landing);
    for (const wall of walls) st.b.ob.set(wall, 4 * st.b.obstacles++);
    if (drawn) addInterferenceLabel(st, interferenceClusters(raised, grid), grid, () => 0, mapCamera(), 800, 600, inside);
    placeLabels(st, 800, 600, inside);
    const i = Array.from(st.keys.subarray(0, st.b.count)).indexOf(KEY.interference);
    const at = i >= 0 && st.b.slot[i] >= 0 ? [st.b.x[i], st.b.y[i]] : null;
    const cells = i >= 0 ? Array.from(st.interferenceAnchors.subarray(0, 1 + st.b.altCount[i])) : [];
    return { cell: st.interferenceCell, at, cells };
  };
  /**
   * A 2 × 2 cluster west of the stage centre: 43 and 44 (centres 350 and 450 m east, 450 m north), 53 and 54 a row north.
   * Right of cell 43's centre, (250, 350) px, a slot's gap off it; of cell 44's, (350, 350) px; the label is 169 × 18 px.
   */
  const SQUARE = [43, 44, 53, 54];
  const BY_43 = [256, 341];
  const BY_44 = [356, 341];
  /** Symbols round cell 43's centre that take all eight of its slots, and none of cell 44's right one. */
  const ROUND_43 = [
    [260, 340, 300, 360],
    [100, 340, 200, 360],
    [170, 310, 220, 340],
    [170, 358, 220, 390],
  ];

  test('keeps the cell it stood by, not its place in the order, when a new picture reorders the cluster: the cell nearest the centroid, or the one it stood by because that had no room, and its slot there', () => {
    const st = newLabelState(measure);
    expect(st.interferenceCell).toBe(-1);
    expect(frame(st, SQUARE)).toEqual({ cell: 43, at: BY_43, cells: [43, 44, 53, 54] });
    // Two more cells east: 44 and 54 are now nearest the centroid, and head the order.
    expect(interferenceClusters([43, 44, 45, 53, 54, 55], grid)).toEqual([[44, 54, 43, 45, 53, 55]]);
    expect(frame(st, [43, 44, 45, 53, 54, 55])).toEqual({ cell: 43, at: BY_43, cells: [43, 44, 54, 45, 53, 55] });
    // Cell 43 walled in: the label stands by 44, its next anchor, and keeps that cell once 43 is free, in a picture whose
    // order puts 53 second, where 44 stood.
    const walled = newLabelState(measure);
    expect(frame(walled, SQUARE, { walls: ROUND_43 })).toEqual({ cell: 44, at: BY_44, cells: [43, 44, 53, 54] });
    expect(interferenceClusters([42, 43, 44, 53, 54], grid)).toEqual([[43, 53, 44, 54, 42]]);
    expect(frame(walled, [42, 43, 44, 53, 54])).toEqual({ cell: 44, at: BY_44, cells: [44, 43, 53, 54, 42] });
    // Walled on its right, it stands left of 43, and stays left of 43 in the reordered picture, not left of 44.
    const left = newLabelState(measure);
    expect(frame(left, SQUARE, { walls: [ROUND_43[0]] })).toMatchObject({ cell: 43, at: [75, 341] });
    expect(frame(left, [43, 44, 45, 53, 54, 55])).toMatchObject({ cell: 43, at: [75, 341] });
  });

  test("lets the cell go when it is no longer raised, when it leaves the cluster the label stands on, or when it leaves the visible stage: the label then stands by the order's first cell", () => {
    const at43 = () => {
      const st = newLabelState(measure);
      expect(frame(st, SQUARE).cell).toBe(43);
      return st;
    };
    // No longer raised: the new cluster's cell nearest its centroid, 54, at (350, 250) px.
    expect(interferenceClusters([44, 53, 54, 64], grid)).toEqual([[54, 53, 44, 64]]);
    expect(frame(at43(), [44, 53, 54, 64])).toMatchObject({ cell: 54, at: [356, 241] });
    // Raised still, and on the stage, but alone: the largest cluster is elsewhere, its first cell 21, at (50, 550) px.
    expect(interferenceClusters([43, 11, 12, 21, 22, 31], grid)).toEqual([[21, 22, 11, 12, 31], [43]]);
    expect(frame(at43(), [43, 11, 12, 21, 22, 31])).toMatchObject({ cell: 21, at: [56, 541] });
    // Off the visible stage (a panel over its left 300 px): 44, the cluster's first cell in sight; and the panel gone, the
    // label keeps 44, which is still raised, in the cluster and on the stage.
    const st = at43();
    expect(frame(st, SQUARE, { inside: { ...stage, left: 300 } })).toMatchObject({ cell: 44, at: BY_44 });
    expect(frame(st, SQUARE)).toMatchObject({ cell: 44, at: BY_44 });
  });

  test('forgets the cell where the layer forgets its scene: at a landing, while the region is not drawn, and while the label has no place', () => {
    const walledAt44 = () => {
      const st = newLabelState(measure);
      expect(frame(st, SQUARE, { walls: ROUND_43 }).cell).toBe(44);
      return st;
    };
    // A landing is a new scene: the order's first cell again.
    expect(frame(walledAt44(), SQUARE, { landing: {} })).toMatchObject({ cell: 43, at: BY_43 });
    // A frame with the region not drawn (Truth with Comms on), then drawn again.
    const undrawn = walledAt44();
    expect(frame(undrawn, SQUARE, { drawn: false })).toEqual({ cell: -1, at: null, cells: [] });
    expect(frame(undrawn, SQUARE)).toMatchObject({ cell: 43, at: BY_43 });
    // A visible stage too narrow for the label by any of its cells.
    const crowded = walledAt44();
    expect(frame(crowded, SQUARE, { inside: { left: 240, top: 240, right: 360, bottom: 360 } })).toMatchObject({ cell: -1, at: null });
    expect(frame(crowded, SQUARE)).toMatchObject({ cell: 43, at: BY_43 });
  });
});

describe("the MGRS grid's figures (design §4.4 F16; D3; E7)", () => {
  test("grid labels rank below everything, the boundary's label included, so they hide first; they read in Plex Mono and never dim (D3)", () => {
    expect(PRIORITY.grid).toBeLessThan(PRIORITY.boundary);
    expect(Math.min(...Object.values(PRIORITY))).toBe(PRIORITY.grid);
    expect(gridLabelText('22')).toEqual({ line1: '22', line2: '', tone: 'plain', priority: PRIORITY.grid, mono: true });
  });

  /**
   * A 1,000 m tile in 10 m cells, flat but for a ridge running north and south, 50 m high at e 600 and gone by e 400 and
   * e 800, whose south-west sample stands at 11S 717,050 4,029,050: the 100 m lines at 50, 150, …, 950 m each way.
   */
  const TILE: TerrainHeader = {
    format: 'skein-terrain-v1',
    name: 'test',
    cols: 101,
    rows: 101,
    cell_m: 10,
    height_scale_m: 1,
    height_offset_m: 0,
    heights: '',
    provenance: { elevation: '', roads: '', epsg: 32611, origin_easting: 717_050, origin_northing: 4_029_050, center_lat: 36.4, center_lon: -114.5 },
  };
  const HEIGHTS = Uint16Array.from({ length: 101 * 101 }, (_, i) => Math.round(Math.max(0, 50 * (1 - Math.abs((i % 101) - 60) / 20))));
  const FRAME = { epsg: 32611, origin_easting: 717_050, origin_northing: 4_029_050 };
  /**
   * The map's camera over (500, 500), 1 m per px on an 800 × 600 stage: straight down, or tilted `tilt` toward the north; and
   * turned `turn`, the screen's up that far east of north.
   */
  function mapCamera(tilt = 0, turn = 0): THREE.OrthographicCamera {
    const camera = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 20_000);
    camera.position.set(500, 5000 * Math.cos(tilt), -500 + 5000 * Math.sin(tilt));
    camera.up.set(Math.sin(turn), 0, -Math.cos(turn));
    camera.lookAt(500, 0, -500);
    camera.updateMatrixWorld();
    return camera;
  }
  const VIEWPORT = { left: 0, top: 0, right: 800, bottom: 600 };
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const grid = (st: LabelState) => labelsOf(st, 'grid').map(({ key }) => st.keys.indexOf(key));

  test("each line in sight is labelled with its figure where it enters the visible stage, 12 px in: an easting from the top, a northing from the left; a line out of sight is not; keyed by the line, never dimmed by a selection", () => {
    const st = newLabelState(measure);
    const f = newFocus();
    // A selection that relates to nothing on the stage: a label it dims would show it.
    updateFocus(f, { kind: 'track', origin: 99, seq: 1 }, NO_LINKS);
    collectLabels(st, scene([]), 'near', f, 0, 800, 600);
    const labels = gridLabels(TILE, HEIGHTS, FRAME, 100);
    addGridLabels(st, labels, mapCamera(), 800, 600, VIEWPORT);
    // Straight down, 1 m per px: an easting at `at` stands at x = at − 100, a northing at y = 800 − at. In sight: the
    // eastings at 150 … 850 m and the northings at 250 … 750 m; the ridge moves nothing seen from above.
    const want = [
      ...[150, 250, 350, 450, 550, 650, 750, 850].map((at) => ({ key: KEY.grid + 717_050 + at, x: at - 100, y: 12, figure: gridFigure(717_050 + at, 100) })),
      ...[250, 350, 450, 550, 650, 750].map((at) => ({ key: KEY.grid + GRID_NORTHING + 4_029_050 + at, x: 12, y: 800 - at, figure: gridFigure(4_029_050 + at, 100) })),
    ];
    const got = grid(st).map((i) => ({ key: st.keys[i], x: round(st.b.ax[i]), y: round(st.b.ay[i]), figure: st.texts[i]!.line1 }));
    expect(got).toEqual(want);
    expect([want[0].figure, want[8].figure]).toEqual(['172', '293']);
    // Each at the grid's priority, in Mono, and none dimmed: map structure, as the boundary's label is.
    for (const i of grid(st)) {
      expect([st.texts[i], st.b.priority[i], st.dim[i]]).toEqual([gridLabelText(st.texts[i]!.line1), PRIORITY.grid, 0]);
      expect(isKey(st.keys[i], 'grid')).toBe(true);
    }
    // Shown, each grid figure is out of the accessibility tree (Task 4 review m-8), and an element that shows another kind
    // of label next is back in it.
    const writes = { n: 0 };
    const pool = fakePool(writes);
    const host = node(writes) as unknown as HTMLElement;
    placeLabels(st, 800, 600, VIEWPORT);
    writeLabels(st, pool, host, 'near');
    const hidden = (p: Pooled) => (p.el as unknown as { attrs: Record<string, string> }).attrs['aria-hidden'];
    const first = pool.slice(0, 4);
    expect(first.map((p) => [p.shown, isKey(p.key, 'grid'), hidden(p)])).toEqual(first.map(() => [true, true, 'true']));
    // The same four elements, next frame, each showing a drone's label: in the tree again.
    collectLabels(st, scene([0, 1, 2, 3].map((k) => drone(k, 150 + k * 160, 300, ACTIVITY_CODE.Custody))), 'near', newFocus(), 1, 800, 600);
    placeLabels(st, 800, 600, VIEWPORT);
    writeLabels(st, pool, host, 'near');
    expect(first.map((p) => [p.shown, isKey(p.key, 'drone'), hidden(p)])).toEqual(first.map(() => [true, true, undefined]));
    // At 1 km: the one easting and the one northing on this tile, 718,000 and 4,030,000, both 950 m in: out of sight.
    const km = newLabelState(measure);
    collectLabels(km, scene([]), 'near', newFocus(), 0, 800, 600);
    addGridLabels(km, gridLabels(TILE, HEIGHTS, FRAME, 1000), mapCamera(), 800, 600, VIEWPORT);
    expect(labelsOf(km, 'grid')).toEqual([]);
  });

  test("on a tilted map each label stands on its line as drawn over the ridge, where the line enters the stage, not on the straight line between its ends (Review Focus 3)", () => {
    // Tilted 30° toward the north: a northing, running across the screen, rides up over the ridge by half its height.
    const camera = mapCamera(Math.PI / 6);
    // The northing at 450 m, as the map draws it: its samples on the ground, projected.
    const samples = gridSamples(TILE, HEIGHTS, 'n', 450);
    const v = new THREE.Vector3();
    const screen: [number, number][] = [];
    for (let k = 0; k < samples.length; k += 3) {
      v.set(samples[k], samples[k + 1], samples[k + 2]).project(camera);
      screen.push([((v.x + 1) / 2) * 800, ((1 - v.y) / 2) * 600]);
    }
    // The visible stage's left edge on the ridge's crest, where the line rides 25 px above its ends' chord.
    const crest = screen[12];
    const inside = { left: Math.round(crest[0]), top: 0, right: 800, bottom: 600 };
    const st = newLabelState(measure);
    collectLabels(st, scene([]), 'near', newFocus(), 0, 800, 600);
    addGridLabels(st, gridLabels(TILE, HEIGHTS, FRAME, 100), camera, 800, 600, inside);
    const i = st.keys.indexOf(KEY.grid + GRID_NORTHING + 4_029_500);
    expect(i).toBeGreaterThanOrEqual(0);
    // The figure's centre, from the anchor its one slot (right of it, from the left edge) stands off: a gap and half its width.
    expect(st.b.ownMask[i]).toBe(1 << 0);
    const [x, y] = [st.b.ax[i] + NEAR_GAP_PX + st.b.w[i] / 2, st.b.ay[i]];
    // On the line as drawn: within a hundredth of a pixel of one of its projected pieces.
    const off = (px: number, py: number, [ax, ay]: [number, number], [bx, by]: [number, number]) => {
      const t = Math.min(1, Math.max(0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      return Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay)));
    };
    expect(Math.min(...screen.slice(1).map((b, k) => off(x, y, screen[k], b)))).toBeLessThan(0.01);
    // Its near side 12 px and a slot's gap inside the stage's left edge, the line running almost straight across the screen.
    expect(x - st.b.w[i] / 2 - inside.left).toBeCloseTo(GRID_LABEL_INSET_PX + NEAR_GAP_PX, 6);
    // The straight line between the ends would have put it well off the line drawn: some 20 px below it.
    const chord: { x: number; y: number; edge: GridEdge } = { x: 0, y: 0, edge: 'top' };
    expect(gridFigureAt(Float64Array.from([...screen[0], ...screen.at(-1)!]), 2, inside, 'lr', x - inside.left, chord)).toBe(true);
    expect(chord.y - y).toBeGreaterThan(15);
  });

  test("each figure is centred on its own line, its near side 12 px and a slot's gap in from the edge where the line comes into the stage, and no edge carries both axes: north up and turned 30°, 45° and 60° (Q18)", () => {
    // The solver's slots by the edge a figure stands at: below its anchor from the top, above from the bottom, right of it
    // from the left, left of it from the right.
    const EDGE_OF = ['left', 'right', 'bottom', 'top'];
    for (const deg of [0, 30, 45, 60]) {
      const camera = mapCamera(0, (deg * Math.PI) / 180);
      const st = newLabelState(measure);
      collectLabels(st, scene([]), 'near', newFocus(), 0, 800, 600);
      const labels = gridLabels(TILE, HEIGHTS, FRAME, 100);
      addGridLabels(st, labels, camera, 800, 600, VIEWPORT);
      placeLabels(st, 800, 600, VIEWPORT);
      const edges = { e: new Set<string>(), n: new Set<string>() };
      for (const i of grid(st)) {
        if (st.b.slot[i] < 0) continue;
        const line = labels.lines.find((l) => l.key === st.keys[i])!;
        // The line on the screen: straight down, a line draped over any ground draws straight between its ends.
        const [[ax, ay], [bx, by]] = [0, line.pts.length - 3].map((k) => {
          const v = new THREE.Vector3(line.pts[k], line.pts[k + 1], line.pts[k + 2]).project(camera);
          return [((v.x + 1) / 2) * 800, ((1 - v.y) / 2) * 600];
        });
        const [x0, y0, w, h] = [st.b.x[i], st.b.y[i], st.b.w[i], st.b.h[i]];
        const [cx, cy] = [x0 + w / 2, y0 + h / 2];
        const what = `${deg}° ${line.axis} ${st.texts[i]!.line1}`;
        // On its line, to the corner's rounding onto whole pixels (half a pixel each way).
        expect(Math.abs((bx - ax) * (ay - cy) - (ax - cx) * (by - ay)) / Math.hypot(bx - ax, by - ay), what).toBeLessThanOrEqual(Math.SQRT1_2 + 1e-9);
        const edge = EDGE_OF[st.b.slot[i]];
        const gap = { top: y0 - VIEWPORT.top, bottom: VIEWPORT.bottom - (y0 + h), left: x0 - VIEWPORT.left, right: VIEWPORT.right - (x0 + w) }[edge]!;
        expect(Math.abs(gap - (GRID_LABEL_INSET_PX + NEAR_GAP_PX)), what).toBeLessThanOrEqual(0.5);
        edges[line.axis].add(edge);
      }
      expect([edges.e.size > 0, edges.n.size > 0], `${deg}°: figures on both axes`).toEqual([true, true]);
      expect([...edges.e].filter((e) => edges.n.has(e)), `${deg}°: an edge carrying both axes`).toEqual([]);
      // North up, the eastings along the top and the northings down the left, as a map's margin prints them.
      if (deg === 0) expect([[...edges.e], [...edges.n]]).toEqual([['top'], ['left']]);
    }
  });

  test('a grid with no line in it adds no figure and reads no line, so the frame goes on (Task 12c review M4)', () => {
    const st = newLabelState(measure);
    collectLabels(st, scene([]), 'near', newFocus(), 0, 800, 600);
    const before = st.b.count;
    expect(() => addGridLabels(st, { lines: [], relief: 0, xy: new Float64Array(0) }, mapCamera(), 800, 600, VIEWPORT)).not.toThrow();
    expect([st.b.count - before, labelsOf(st, 'grid')]).toEqual([0, []]);
  });

  test("a figure whose place at its pair's first edge is taken stands at the pair's other edge, centred on its line, never at an edge of the other axis (Task 12c review I1)", () => {
    // The solver's slots by the edge a figure stands at, as above.
    const EDGE_OF = ['left', 'right', 'bottom', 'top'];
    const st = newLabelState(measure);
    // A bar of chrome along the stage's top, as the lens bar lies: every easting's place at the top is under it.
    st.chrome.set([0, 0, 800, 30]);
    st.chromeCount = 1;
    collectLabels(st, scene([]), 'near', newFocus(), 0, 800, 600);
    const labels = gridLabels(TILE, HEIGHTS, FRAME, 100);
    addGridLabels(st, labels, mapCamera(), 800, 600, VIEWPORT);
    placeLabels(st, 800, 600, VIEWPORT);
    const got = grid(st).map((i) => {
      const line = labels.lines.find((l) => l.key === st.keys[i])!;
      const [x0, y0, w, h] = [st.b.x[i], st.b.y[i], st.b.w[i], st.b.h[i]];
      const edge = st.b.slot[i] < 0 ? 'hidden' : EDGE_OF[st.b.slot[i]];
      // Straight down, 1 m per px: an easting at `at` m runs down x = at − 100, a northing across y = 800 − at.
      const at = line.axis === 'e' ? line.key - KEY.grid - 717_050 : line.key - KEY.grid - GRID_NORTHING - 4_029_050;
      const off = line.axis === 'e' ? x0 + w / 2 - (at - 100) : y0 + h / 2 - (800 - at);
      const gaps: Record<string, number> = { top: y0, bottom: 600 - (y0 + h), left: x0, right: 800 - (x0 + w), hidden: NaN };
      return { axis: line.axis, at, edge, centred: Math.abs(off) <= 0.5, gap: Math.round(gaps[edge]) };
    });
    const inset = GRID_LABEL_INSET_PX + NEAR_GAP_PX;
    // Every easting in sight at the bottom, centred on its line, as far in from the bottom as it would stand from the top.
    expect(got.filter((g) => g.axis === 'e')).toEqual([150, 250, 350, 450, 550, 650, 750, 850].map((at) => ({ axis: 'e', at, edge: 'bottom', centred: true, gap: inset })));
    // The northings keep the left; no easting stands at the left or the right, the northings' pair.
    expect(got.filter((g) => g.axis === 'n')).toEqual([250, 350, 450, 550, 650, 750].map((at) => ({ axis: 'n', at, edge: 'left', centred: true, gap: inset })));
    // Each easting's own anchor is its place at the top, refused; it stands by its one other anchor, the bottom's.
    for (const i of grid(st).filter((i) => labels.lines.find((l) => l.key === st.keys[i])!.axis === 'e')) {
      expect([st.b.altCount[i], st.b.anchor[i]]).toEqual([1, 1]);
    }
    // With the top clear, each easting takes its first place again, at the top, by its own anchor.
    const clear = newLabelState(measure);
    collectLabels(clear, scene([]), 'near', newFocus(), 0, 800, 600);
    addGridLabels(clear, labels, mapCamera(), 800, 600, VIEWPORT);
    placeLabels(clear, 800, 600, VIEWPORT);
    const eastings = grid(clear).filter((i) => labels.lines.find((l) => l.key === clear.keys[i])!.axis === 'e');
    expect(eastings.map((i) => [EDGE_OF[clear.b.slot[i]], clear.b.anchor[i]])).toEqual(eastings.map(() => ['top', 0]));
  });
});
