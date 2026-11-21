import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { Lens } from '../state/store';
import { type Frame, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { DroneViewResult, SimEvent, TerrainHeader } from '../transport/types';
import { alertLog } from '../ui/alerts';
import { unheldTracks } from '../ui/hudMath';
import { LAYER_DEFAULTS } from '../ui/layerToggles';
import { type LabelState, collectLabels, newLabelState } from '../ui/LabelLayer';
import { KEY, TRACK_ORIGIN } from '../ui/labelKeys';
import { type ListRow, trackModel } from '../ui/lists';
import { trackInk } from '../ui/SymbolGlyph';
import { trackCard } from '../ui/trackCard';
import { newFocus, updateFocus } from './focus';
import { type FrameCache, displayFrame, newFrameCache } from './frameCache';
import { MARK, type Marks, newMarks } from './marks';
import { COLORS } from './palette';
import { SYMBOL_CAPACITY, newSymbolScratch, writeSymbols } from './Symbols';
import { trackCell } from './symbolGeometry';
import { SymbolWriter } from './symbolWriter';
import { FRESH_S, HALF_TICK_S, custodiansPastSlots, custodyClass, custodyClassOf, isStale, needsMark } from './trackState';
import { viewLayers } from './viewLens';

test('stale from 10 s in whole ticks: the f32 age of 99 ticks is fresh, of 100 stale (OD22; ruling 3; C3)', () => {
  expect([FRESH_S, HALF_TICK_S]).toEqual([10, 0.05]);
  expect([isStale(Math.fround(9.9)), isStale(Math.fround(99 * 0.1)), isStale(Math.fround(100 * 0.1)), isStale(Math.fround(10.000001)), isStale(29.9)]).toEqual([false, false, true, true, true]);
});

test('the half tick absorbs float error and never a tick (m-1): stale exactly from FRESH_S − HALF_TICK_S, so 100 ticks summed in mixed precision is stale and 99 is fresh', () => {
  expect([isStale(FRESH_S - HALF_TICK_S), isStale(FRESH_S - HALF_TICK_S - 1e-9)]).toEqual([true, false]);
  // An age the frame carries in f32 (99 ticks: 9.8999996), moved on one tick in f64: 100 ticks, 0.0000004 s short of 10.
  expect([Math.fround(9.9) + 0.1 < FRESH_S, isStale(Math.fround(9.9) + 0.1), isStale(Math.fround(9.8) + 0.1)]).toEqual([true, true, false]);
});

test("custody against its slots, the engine's rule: unheld with no link, short with a custodian under its slots; a handover alone is met", () => {
  const h = (custody: number[], handover: number[] = []) => ({ custody, handover });
  expect([custodyClass(h([]), 1), custodyClass(h([4]), 2), custodyClass(h([4], [7]), 2), custodyClass(h([], [7]), 2), custodyClass(h([4, 5]), 2), custodyClass(h([4]), 1)]).toEqual(['unheld', 'short', 'short', 'met', 'met', 'met']);
  // The count-based core the map's per-frame loop reads (custodians, whether any link reaches it, slots): the same answers.
  expect([custodyClassOf(0, false, 1), custodyClassOf(1, true, 2), custodyClassOf(0, true, 2), custodyClassOf(2, true, 2), custodyClassOf(1, true, 1)]).toEqual(['unheld', 'short', 'met', 'met', 'met']);
});

test("the engine's custody cases, one for one: `custody_class` and this rule answer alike on each side of the boundary (C3)", () => {
  // `skein_engine::sim`'s `the_custody_class_counts_custodians_against_slots_and_a_handover_holds_without_counting`, case
  // by case: (custodians, linked, slots) and its class. A change to either rule fails one of the two tests.
  const cases: [number, boolean, number, string][] = [
    // No custody link at all: unheld, whatever the slots.
    [0, false, 1, 'unheld'],
    [0, false, 2, 'unheld'],
    // One custodian and a drone handing over, on two slots: short, since the handover holds but is no custodian.
    [1, true, 2, 'short'],
    // A handover alone holds the track: met, on one slot or two (M1.5b's track card, `handingOnly`).
    [0, true, 1, 'met'],
    [0, true, 2, 'met'],
    // Every slot held: met.
    [1, true, 1, 'met'],
    [2, true, 2, 'met'],
  ];
  for (const [custodians, linked, slots, want] of cases) expect(custodyClassOf(custodians, linked, slots), `${custodians}, ${linked}, ${slots}`).toBe(want);
  // From the holders, as the lists and the card read it: one custodian and one handover on two slots, a handover alone.
  expect([custodyClass({ custody: [4], handover: [7] }, 2), custodyClass({ custody: [], handover: [7] }, 1), custodyClass({ custody: [], handover: [] }, 2)]).toEqual(['short', 'met', 'unheld']);
});

test('custodians past the slots, by any number, and none at or under them; met by the custody rule (M1.5d Task 12a)', () => {
  const cases: [number, number][] = [[2, 1], [3, 1], [3, 2], [11, 2], [1, 1], [2, 2], [1, 2], [0, 1]];
  expect(cases.map(([custodians, slots]) => custodiansPastSlots(custodians, slots))).toEqual([1, 2, 1, 9, 0, 0, 0, 0]);
  expect([custodyClassOf(2, true, 1), custodyClassOf(3, true, 1), custodyClassOf(11, true, 2)]).toEqual(['met', 'met', 'met']);
});

test('the attention mark: at once while unheld, while stale, while short with its entry open (F44)', () => {
  expect([needsMark(false, false, false), needsMark(true, true, false), needsMark(true, false, true), needsMark(true, false, false)]).toEqual([true, true, true, false]);
});

/**
 * `name` compared with anything, on either side (Task 2 re-review m-8): `<`, `<=`, `>`, `>=`, `==`, `===`, `!=`, `!==`, or a
 * difference (a spaced `-`, as the formatter writes one), its operand a name, a member (`t.slots`, `t?.slots`) or an index
 * read (`c.tracks[o + TRACK.slots]`), with a non-null assertion (`t.slots!`) or in parentheses of its own (`(t.slots)`;
 * Task 3 review m-3). An arrow's `>` (`=>`) compares nothing, a call's argument (`custodyClass(h, t.slots) === 'short'`)
 * is no operand, and `this.slots` is `labelSolver.ts`'s own field, no track's.
 */
function comparedWith(name: string): RegExp {
  const op = String.raw`(?:<=?|(?<![=>])>=?|[=!]==?|(?<=\s)-(?=\s))`;
  const ref = String.raw`(?:[\w$]+[?!]?\.)*(?:[\w$]+\[[^\]\n]*?)?(?<!this\.)\b${name}\b!?\]?`;
  const operand = String.raw`(?:\(\s*${ref}\s*\)|${ref})`;
  return new RegExp(String.raw`${op}\s*${operand}|${operand}\s*${op}`);
}

test("no file compares an age with FRESH_S, or a count with a track's slots, but trackState.ts: one rule for every view (C3)", () => {
  const root = new URL('../', import.meta.url);
  const files = (dir: URL): URL[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? files(new URL(`${d.name}/`, dir)) : /\.tsx?$/.test(d.name) && !d.name.endsWith('.test.ts') ? [new URL(d.name, dir)] : [],
    );
  const compares = comparedWith('FRESH_S');
  const hits = files(root).filter((f) => !f.pathname.endsWith('/scene/trackState.ts') && compares.test(readFileSync(f, 'utf8')));
  expect(hits.map((f) => f.pathname.split('/src/')[1])).toEqual([]);
  // Nor a count with a track's slots: short of its slots is `custodyClass`'s alone (Task 2 review m-6).
  const againstSlots = comparedWith('slots');
  const custody = files(root).filter((f) => !f.pathname.endsWith('/scene/trackState.ts') && againstSlots.test(readFileSync(f, 'utf8')));
  expect(custody.map((f) => f.pathname.split('/src/')[1])).toEqual([]);
});

test("the scans catch a count against slots in every form, either side, and pass an arrow and the label solver's own field (Task 2 re-review m-8)", () => {
  const slots = comparedWith('slots');
  // Each a violation: the scan above fails on any of them written outside trackState.ts.
  const caught = [
    'n < t.slots',
    'n <= slots',
    'slots > n',
    'slots >= n',
    'n >= t.slots',
    'n > slots',
    'slots <= n',
    'slots < n',
    'n === t.slots',
    'slots === n',
    'n !== slots',
    'slots != n',
    'n == t.slots',
    'slots - n > 0',
    'n - t.slots < 0',
    // The raw frame read, as `lists.ts` and `Symbols.tsx` take a track's slots.
    'n < c.tracks[o + TRACK.slots]',
    'c.tracks[o + TRACK.slots] >= n',
    't?.slots > n',
    // A parenthesized operand, and a non-null assertion on either side (Task 3 review m-3).
    'n < (t.slots)',
    '(t.slots) >= n',
    'n === ( slots )',
    't.slots! > n',
    'n < t.slots!',
  ];
  for (const form of caught) expect(slots.test(form), form).toBe(true);
  // None a violation: `labelSolver.ts`'s own `slots` field, an arrow's `>`, an assignment, a call, a template, a class name.
  const passed = [
    'this.slots > n',
    'n <= this.slots',
    'if (k === key) return this.slots[mid];',
    '(t) => t.slots',
    'const slots = c.tracks[o + TRACK.slots];',
    'out.tracks[o + TRACK.slots] = VIEW_SLOTS_UNKNOWN;',
    "custodyClass(h, t.slots) === 'short'",
    'slotsText(t.slots)',
    '`${custody.length} of ${slots}`',
    "'track-slots'",
  ];
  for (const form of passed) expect(slots.test(form), form).toBe(false);
  // The age scan reads the same rule: `===` and a difference caught, an arrow and the wash's own constant passed.
  const age = comparedWith('FRESH_S');
  expect(['age === FRESH_S', 'FRESH_S - ageS > 0', 'ageS >= FRESH_S', '() => FRESH_S', 'ageS > COVERAGE_FRESH_S'].map((f) => age.test(f))).toEqual([true, true, true, false, false]);
});

/** The ages of T039, T040 and T041: 99 ticks, 100 ticks (each as the frame's f32 holds it), and past the step. */
const AGES = [Math.fround(9.9), Math.fround(10), 12.4];

/** A track row: (1, n) with station number n at `age` s, of `slots`, 100 m east of the next lower number. */
function row(n: number, age: number, slots = 1): number[] {
  const r = new Array<number>(TRACK_STRIDE).fill(0);
  Object.assign(r, { [TRACK.origin]: 1, [TRACK.seq]: n, [TRACK.number]: n, [TRACK.e]: 100 * (n - 40), [TRACK.cee]: 16, [TRACK.cnn]: 9, [TRACK.age]: age, [TRACK.slots]: slots });
  return r;
}

/** The engine frame at `tick` of track `rows` and custody `links` (drone, origin, seq, kind; kind 0 a custodian). */
function frameOf(tick: number, rows: number[][], links: number[]): Frame {
  const none = new Float32Array(0);
  return { tick, drones: none, fleet: none, vehicles: none, tracks: new Float32Array(rows.flat()), links: new Float32Array(links), contact: none, radioLinks: none, mesh: none, events: [], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: tick } };
}

const header = { format: 't', name: 'flat', cols: 2, rows: 2, cell_m: 10_000, height_scale_m: 1, height_offset_m: 0, heights: '' } as TerrainHeader;
const terrain = { header, heights: new Uint16Array(4), url: '' };
const session = { tickHz: 10, scenario: { ground_station: { e: 0, n: 0 } }, terrain };

/** The display frame of `prev → curr` at `t` in `lens`, filled as the frame driver fills it (`displayFrame`). */
function shown(prev: Frame, curr: Frame, t: number, lens: Lens = 'picture', viewResult: DroneViewResult | null = null): FrameCache {
  const c = newFrameCache();
  displayFrame(c, newFocus(), viewLayers(), { prev, curr, selection: null, lens, viewResult, layers: LAYER_DEFAULTS }, t, session);
  c.lens = lens;
  return c;
}

/** An orthographic camera at 1 m per px on an 800 × 600 px stage, looking straight down (as `Symbols.test.ts`'s). */
function camera(): THREE.OrthographicCamera {
  const cam = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 5000);
  cam.position.set(0, 1000, 0);
  cam.up.set(0, 0, -1);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

/** 7 px per character: label widths without a browser. */
const measure = (text: string) => 7 * text.length;
const INK = { fresh: Math.fround(new THREE.Color(COLORS.trackFresh).r), stale: Math.fround(new THREE.Color(COLORS.trackStale).r) };

/** What the map says of a track: its symbol's ink and atlas cell, and its label's line 2. */
interface MapWord {
  ink: 'fresh' | 'stale' | 'other';
  cell: number;
  line2: string | null;
}

/**
 * The map's word on each track of display frame `c`, by identity (`origin.seq`): the symbol layer's ink and cell
 * (`writeSymbols`), and the label layer's line 2 (`collectLabels` on the marks it wrote, so through its text key), with
 * label state `st` at `now`.
 */
function mapOf(c: FrameCache, st: LabelState = newLabelState(measure), now = 0): Map<string, MapWord> {
  const m = newMarks();
  const w = new SymbolWriter(SYMBOL_CAPACITY, m);
  w.begin(camera(), 800, 600);
  const focus = newFocus();
  updateFocus(focus, null, c.links);
  writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focus);
  // Straight down no foot is drawn, so every instance is marked: instance and mark indices agree.
  expect(w.count).toBe(m.count);
  collectLabels(st, m, 'near', focus, now, 800, 600);
  const keys = Array.from(st.keys.subarray(0, st.b.count));
  const out = new Map<string, MapWord>();
  for (let i = 0; i < m.count; i++) {
    if (m.kind[i] !== MARK.track) continue;
    const r = w.tint.getX(i);
    const j = keys.indexOf(KEY.track + m.a[i] * TRACK_ORIGIN + m.b[i]);
    out.set(`${m.a[i]}.${m.b[i]}`, { ink: r === INK.fresh ? 'fresh' : r === INK.stale ? 'stale' : 'other', cell: w.cell.getX(i), line2: j < 0 ? null : st.texts[j]!.line2 });
  }
  return out;
}

const emptyIndex = { identities: new Map() };
/** No event in the log: no alert entry is open, so an unheld track is Not yet held (M1.5c Task 6; C5). */
const noAlerts = () => ({ log: alertLog([], 10), acks: new Map<string, number>() });
/** The card's store with `f` as the frame shown, in Picture. */
const storeOf = (f: Frame) => ({ lens: 'picture' as const, viewDrone: null, viewResult: null, curr: f, events: [], coordFormat: 'mgrs' as const, info: null });
const cellOfRow = (r: ListRow) => ('cell' in r.icon ? r.icon.cell : -1);

test('one frame, five readers, one answer at the 10 s step: the symbol (ink and cell), its label, its row, its card and the HUD (Review Focus 2)', () => {
  // T039, T040 and T041 at `AGES`, with 2, 1 and 1 slots: D7 holds T040 and D8 holds T041, and no link reaches T039.
  const f = frameOf(3100, [row(39, AGES[0], 2), row(40, AGES[1]), row(41, AGES[2])], [7, 1, 40, 0, 8, 1, 41, 0]);
  const c = shown(f, f, 1);
  const map = mapOf(c);
  const word = (n: number) => map.get(`1.${n}`)!;
  // T039 unheld carries the mark at once; T040 and T041, held, carry it for their staleness.
  const cells = [trackCell({ held: false, high: false, mark: true }), trackCell({ held: true, high: false, mark: true }), trackCell({ held: true, high: false, mark: true })];
  // The map: the symbol in the stale ink and cell for 40 and 41 only; the label through the label layer.
  expect([39, 40, 41].map((n) => word(n).ink)).toEqual(['fresh', 'stale', 'stale']);
  expect([39, 40, 41].map((n) => word(n).cell)).toEqual(cells);
  expect([39, 40, 41].map((n) => word(n).line2)).toEqual(['UNHELD', 'STALE 0:10', 'STALE 0:12']);
  // Its list row (status and glyph), its card (chip, glyph and its ink), and the HUD's unheld list (the HUD reads `curr`).
  // With no event in its log T039 is unheld under 10 s, so Not yet held, below Needs attention (M1.5c Task 6; C5).
  const rows = trackModel(c, 3100, 10, emptyIndex, 'picture', null, 3, noAlerts()).groups.flatMap((g) => g.rows);
  expect(rows.map((r) => r.status)).toEqual(['stale 0:10', 'stale 0:12', 'unheld 0:00']);
  expect(rows.map(cellOfRow)).toEqual([cells[1], cells[2], cells[0]]);
  const cards = [39, 40, 41].map((n) => trackCard({ origin: 1, seq: n }, storeOf(f), session));
  expect(cards.map((x) => x.chips.map((y) => y.text).join(' '))).toEqual(['UNHELD', 'STALE', 'STALE']);
  expect(cards.map((x) => x.glyph!.cell)).toEqual(cells);
  expect(cards.map((x) => trackInk(x.glyph!.age))).toEqual([COLORS.trackFresh, COLORS.trackStale, COLORS.trackStale]);
  expect(unheldTracks(f.tracks, f.links)).toEqual([{ origin: 1, seq: 39 }]);
});

test('inside the 99→100-tick interval every reader agrees with the card on `curr`, and no label reads STALE 0:09 (Task 2 review I-1)', () => {
  // T040, held by D7, 98, 99 and 100 ticks old in three frames a tick apart, shown at points inside each interval.
  const at = (tick: number, age: number) => frameOf(tick, [row(40, age)], [7, 1, 40, 0]);
  const frames = [at(3098, Math.fround(9.8)), at(3099, Math.fround(9.9)), at(3100, Math.fround(10))];
  // One label state across both intervals, inside one refresh (16 frames 16 ms apart): its text follows the state at once.
  const st = newLabelState(measure);
  const seen: string[] = [];
  let now = 0;
  for (const [prev, curr] of [[frames[0], frames[1]], [frames[1], frames[2]]]) {
    const stale = trackCard({ origin: 1, seq: 40 }, storeOf(curr), session).chips.some((x) => x.text === 'STALE');
    for (const t of [0, 0.1, 0.25, 0.5, 0.6, 0.75, 0.9, 1]) {
      const c = shown(prev, curr, t);
      const w = mapOf(c, st, (now += 16)).get('1.40')!;
      const status = trackModel(c, curr.tick, 10, emptyIndex, 'picture', null, 1, noAlerts()).groups[0].rows[0].status;
      seen.push(w.line2!);
      const where = `${prev.tick} → ${curr.tick} at t = ${t}`;
      expect([w.ink === 'stale', w.cell === trackCell({ held: true, high: false, mark: true }), w.line2!.startsWith('STALE'), status.startsWith('stale')], where).toEqual([stale, stale, stale, stale]);
    }
  }
  expect(seen.filter((s) => /STALE 0:0\d/.test(s))).toEqual([]);
  expect([seen[0], seen.at(-1)]).toEqual(['', 'STALE 0:10']);
});

test('a measurement that resets the age lands on its frame too: 120 ticks, then 1, fresh in every reader from the first display frame (I-1)', () => {
  const prev = frameOf(3100, [row(40, Math.fround(12))], [7, 1, 40, 0]);
  const curr = frameOf(3101, [row(40, Math.fround(0.1))], [7, 1, 40, 0]);
  expect(trackCard({ origin: 1, seq: 40 }, storeOf(curr), session).chips).toEqual([]);
  for (const t of [0, 0.1, 0.5, 1]) {
    const c = shown(prev, curr, t);
    const w = mapOf(c).get('1.40')!;
    const status = trackModel(c, curr.tick, 10, emptyIndex, 'picture', null, 1, noAlerts()).groups[0].rows[0].status;
    expect([w.ink, w.cell, w.line2, status], `t = ${t}`).toEqual(['fresh', trackCell({ held: true, high: false, mark: false }), '', 'held · D7']);
  }
});

test('under View as the age steps on the newer frame too, in the map and the card alike, an f32-carried age included (I-1, m-5)', () => {
  // D2's query at tick 3099: 5.1 measured 99 ticks before, as the engine writes an age (ticks × 0.1), and 5.2 at the same
  // age as an f32 would carry it (9.8999996). D2 claims both, so each reads held.
  const own = (seq: number, age: number) => ({ id: { origin: 5, seq }, e: 100 * seq, n: 0, ve: 0, vn: 0, cee: 16, cen: 0, cnn: 16, age_s: age, confirmed: true });
  const claim = (seq: number) => ({ holder: 2, slot: { track: { origin: 5, seq }, index: 0 }, bid: 1, tick: 3099 });
  const viewResult: DroneViewResult = {
    view: { id: 2, tick: 3099, pos: { e: 0, n: -200, u: 300 }, vel: { e: 0, n: 0, u: 0 }, activity: 'Custody', tracks: [own(1, 99 * 0.1), own(2, Math.fround(9.9))], claims: [claim(1), claim(2)], intent_version: 0, intent: { version: 0, areas: [], high: [], refresh_tick: 0 } },
    coverage: new Uint16Array(0),
  };
  const [prev, curr] = [frameOf(3099, [], []), frameOf(3100, [], [])];
  // The card one tick on, from the query: 100 ticks, stale, as the map draws it.
  const store = { lens: 'view' as const, viewDrone: 2, viewResult, curr, events: [], coordFormat: 'mgrs' as const, info: null };
  const stale = trackCell({ held: true, high: false, mark: true });
  expect([1, 2].map((seq) => trackCard({ origin: 5, seq }, store, session).glyph!.cell)).toEqual([stale, stale]);
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const map = mapOf(shown(prev, curr, t, 'view', viewResult));
    expect([1, 2].map((seq) => Object.values(map.get(`5.${seq}`)!)), `t = ${t}`).toEqual([1, 2].map(() => ['stale', stale, 'STALE 0:10']));
  }
});

/**
 * T042 alone, as `threeTracks` builds its rows: age 1 s, two slots, one custody link from drone 7; the engine frame at `tick`
 * (`f`) and its display frame (`c`) in Picture.
 */
function oneShortTrack(tick: number): { c: FrameCache; f: Frame } {
  const f = frameOf(tick, [row(42, 1, 2)], [7, 1, 42, 0]);
  return { c: shown(f, f, 1), f };
}

/** The instance index of the track (1, seq) in the frame marked in `m` (straight down no foot is drawn: instance and mark agree). */
function trackInstance(m: Marks, seq: number): number {
  for (let i = 0; i < m.count; i++) if (m.kind[i] === MARK.track && m.a[i] === 1 && m.b[i] === seq) return i;
  return -1;
}

test('a short track carries the triangle in its symbol, its row and its card from the tick its custody entry opens, not before (F44; C5)', () => {
  // T042: two slots, one custodian (drone 7), short since tick 3000; its entry opens 10 s later, at 3100.
  const log = [{ tick: 3000, kind: { CustodyShort: { track: { origin: 1, seq: 42 }, number: 42, held: 1, slots: 2 } } }] as SimEvent[];
  for (const [tick, mark] of [[3099, false], [3100, true]] as const) {
    const { c, f } = oneShortTrack(tick);
    const want = trackCell({ held: true, high: false, mark });
    const m = newMarks();
    const w = new SymbolWriter(SYMBOL_CAPACITY, m);
    w.begin(camera(), 800, 600);
    const focus = newFocus();
    updateFocus(focus, null, c.links);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focus, null, [], 1, { log: alertLog(log, 10), acks: new Map(), ground: () => 0 });
    const row42 = trackModel(c, tick, 10, emptyIndex, 'picture', null, 1, { log: alertLog(log, 10), acks: new Map() }).groups.flatMap((g) => g.rows)[0];
    const card = trackCard({ origin: 1, seq: 42 }, { ...storeOf(f), events: log }, session);
    expect([w.cell.getX(trackInstance(m, 42)), (row42.icon as { cell: number }).cell, card.glyph?.cell], `tick ${tick}`).toEqual([want, want, want]);
  }
});
