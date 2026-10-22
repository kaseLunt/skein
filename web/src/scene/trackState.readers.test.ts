import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { type Frame, TRACK, TRACK_STRIDE, TRAIL_SAMPLES, TRAIL_STRIDE } from '../transport/frame';
import type { DroneViewResult, TerrainHeader } from '../transport/types';
import { collectLabels, newLabelState } from '../ui/LabelLayer';
import { KEY, TRACK_ORIGIN } from '../ui/labelKeys';
import { alertLog } from '../ui/alerts';
import { LAYER_DEFAULTS } from '../ui/layerToggles';
import { trackModel } from '../ui/lists';
import { trackInk } from '../ui/SymbolGlyph';
import { trackCard } from '../ui/trackCard';
import { newFocus, updateFocus } from './focus';
import { type FrameCache, MAX_TRACKS, displayFrame, newFrameCache } from './frameCache';
import { MARK, type Marks, newMarks } from './marks';
import { COLORS } from './palette';
import { SYMBOL_CAPACITY, newSymbolScratch, writeSymbols } from './Symbols';
import { trackCell } from './symbolGeometry';
import { SymbolWriter } from './symbolWriter';
import { DR_STYLE, TRAIL_STYLE, deadReckonedBuffers, indexTrails, newTrailRows, trailBuffers, trailsInto } from './Trails';
import { viewLayers } from './viewLens';
import { wideLines } from './wideLines';

/*
 * One predicate for every view (C3; Task 2 review I-2), enforced: here `isStale` says stale from 12 s, not 10. Every
 * reader that asks it (the symbol's ink and cell, the label and its text key, the list row, the card and its glyph's ink,
 * the View-as card, the trails' dotted tail) follows it; a reader that writes its own threshold (`>= 10`, `> 10`,
 * `ATTENTION_S`, `9.95`) disagrees at 10 or 11 s, and fails, whatever its literal. `trackState.test.ts` checks the real
 * threshold.
 */
vi.mock('./trackState', async (importOriginal) => {
  const real = await importOriginal<typeof import('./trackState')>();
  return { ...real, isStale: (ageS: number) => ageS >= 12 - real.HALF_TICK_S };
});

/** T039 to T042, held, at 99, 100, 110 and 120 ticks: under the mock only T042 is stale. */
const AGES = [Math.fround(9.9), Math.fround(10), Math.fround(11), Math.fround(12)];
const NUMBERS = [39, 40, 41, 42];
const STALE = [false, false, false, true];

/** A track row: (1, n) with station number n at `age` s, one slot, 100 m east of the next lower number. */
function row(n: number, age: number): number[] {
  const r = new Array<number>(TRACK_STRIDE).fill(0);
  Object.assign(r, { [TRACK.origin]: 1, [TRACK.seq]: n, [TRACK.number]: n, [TRACK.e]: 100 * (n - 40), [TRACK.cee]: 16, [TRACK.cnn]: 9, [TRACK.age]: age, [TRACK.slots]: 1 });
  return r;
}

/** The engine frame at `tick` of track `rows`, each held by one custodian, D(n − 30). */
function frameOf(tick: number, rows: number[][]): Frame {
  const none = new Float32Array(0);
  const links = rows.flatMap((r) => [r[TRACK.number] - 30, 1, r[TRACK.seq], 0]);
  return { tick, drones: none, fleet: none, vehicles: none, tracks: new Float32Array(rows.flat()), links: new Float32Array(links), contact: none, radioLinks: none, mesh: none, events: [], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: tick } };
}

const header = { format: 't', name: 'flat', cols: 2, rows: 2, cell_m: 10_000, height_scale_m: 1, height_offset_m: 0, heights: '' } as TerrainHeader;
const session = { tickHz: 10, scenario: { ground_station: { e: 0, n: 0 } }, terrain: { header, heights: new Uint16Array(4), url: '' } };
const measure = (text: string) => 7 * text.length;

/** The display frame of `f` in `lens`, as the frame driver fills it. */
function shown(f: Frame, lens: 'picture' | 'view' = 'picture', viewResult: DroneViewResult | null = null): FrameCache {
  const c = newFrameCache();
  displayFrame(c, newFocus(), viewLayers(), { prev: f, curr: f, selection: null, lens, viewResult, layers: LAYER_DEFAULTS }, 1, session);
  c.lens = lens;
  return c;
}

/** The symbol layer's marks and instances for `c`, seen straight down (no foot: instance and mark indices agree). */
function symbols(c: FrameCache): { m: Marks; w: SymbolWriter } {
  const cam = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 5000);
  cam.position.set(0, 1000, 0);
  cam.up.set(0, 0, -1);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const m = newMarks();
  const w = new SymbolWriter(SYMBOL_CAPACITY, m);
  w.begin(cam, 800, 600);
  const focus = newFocus();
  updateFocus(focus, null, c.links);
  writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focus);
  expect(w.count).toBe(m.count);
  return { m, w };
}

/** Each track's label line 2 in `c` by identity, through the label layer (its text key included), at `now` of `st`. */
function labelsOf(c: FrameCache, st = newLabelState(measure), now = 0): Map<string, string> {
  const { m } = symbols(c);
  const focus = newFocus();
  updateFocus(focus, null, c.links);
  collectLabels(st, m, 'near', focus, now, 800, 600);
  const keys = Array.from(st.keys.subarray(0, st.b.count));
  const out = new Map<string, string>();
  for (let i = 0; i < m.count; i++) if (m.kind[i] === MARK.track) out.set(`${m.a[i]}.${m.b[i]}`, st.texts[keys.indexOf(KEY.track + m.a[i] * TRACK_ORIGIN + m.b[i])]!.line2);
  return out;
}

test("with `isStale` moved to 12 s, every reader of the station's picture follows it: none writes a threshold of its own (C3; Task 2 review I-2)", () => {
  const f = frameOf(3100, NUMBERS.map((n, i) => row(n, AGES[i])));
  const c = shown(f);
  // Held, so each one's attention mark is its staleness alone (`needsMark`), by the moved predicate.
  const cells = STALE.map((mark) => trackCell({ held: true, high: false, mark }));
  // The map: the symbol's ink and cell, and the label (through the label layer's text key).
  const { m, w } = symbols(c);
  const index = (n: number) => Array.from(m.num.subarray(0, m.count)).indexOf(n);
  const staleR = Math.fround(new THREE.Color(COLORS.trackStale).r);
  expect(NUMBERS.map((n) => w.tint.getX(index(n)) === staleR)).toEqual(STALE);
  expect(NUMBERS.map((n) => w.cell.getX(index(n)))).toEqual(cells);
  const labels = labelsOf(c);
  expect(NUMBERS.map((n) => labels.get(`1.${n}`))).toEqual(['', '', '', 'STALE 0:12']);
  // The list row's status and glyph, by number (a stale row stands first, in Needs attention).
  const rows = trackModel(c, 3100, 10, { identities: new Map() }, 'picture', null, 4, { log: alertLog([], 10), acks: new Map() }).groups.flatMap((g) => g.rows);
  const rowOf = (n: number) => rows.find((r) => r.number === n)!;
  expect(NUMBERS.map((n) => rowOf(n).status)).toEqual(['held · D9', 'held · D10', 'held · D11', 'stale 0:12']);
  expect(NUMBERS.map((n) => rowOf(n).icon)).toEqual(cells.map((cell, i) => ({ cell, ink: AGES[i] })));
  // The card's chip, its glyph and the glyph's ink (`trackInk`, `trackColorInto`, the trails' and ellipses' ink too).
  const store = { lens: 'picture' as const, viewDrone: null, viewResult: null, curr: f, events: [], coordFormat: 'mgrs' as const, info: null };
  const cards = NUMBERS.map((n) => trackCard({ origin: 1, seq: n }, store, session));
  expect(cards.map((x) => x.chips.map((y) => y.text).join(' '))).toEqual(['', '', '', 'STALE']);
  expect(cards.map((x) => x.glyph!.cell)).toEqual(cells);
  expect(cards.map((x) => trackInk(x.glyph!.age))).toEqual(STALE.map((s) => (s ? COLORS.trackStale : COLORS.trackFresh)));
});

test("the trails' dotted tail follows the predicate: only the track it calls stale has its coasting dotted (M1.5c Task 12; ruling 4)", () => {
  const c = shown(frameOf(3100, NUMBERS.map((n, i) => row(n, AGES[i]))));
  // Each track sampled at ticks 3100 and 3090, 10 m and 20 m east of it: two segments, both coasted (measured 99 ticks ago
  // or more), so each is dotted exactly when its track is stale.
  const data = new Float32Array(NUMBERS.length * TRAIL_STRIDE).fill(NaN);
  NUMBERS.forEach((n, i) => data.set([n, 100 * (n - 40) + 10, 0, 100 * (n - 40) + 20, 0], i * TRAIL_STRIDE));
  const rows = newTrailRows();
  indexTrails(rows, { tick: 3100, rows: NUMBERS.length, data });
  const focus = newFocus();
  updateFocus(focus, null, c.links);
  const dr = deadReckonedBuffers(wideLines(MAX_TRACKS * TRAIL_SAMPLES, DR_STYLE));
  expect([trailsInto(trailBuffers(wideLines(MAX_TRACKS * TRAIL_SAMPLES, TRAIL_STYLE)), c, focus, rows, [], 10, () => 0, dr), dr.count]).toEqual([6, 2]);
  // The dotted pair is T042's, from its symbol at e = 200.
  expect(dr.positions[0]).toBe(200);
});

test("the label's text key follows the predicate: a track 11 s old, then 12, inside one refresh, reads '' and then STALE 0:12 (I-2)", () => {
  const st = newLabelState(measure);
  const at = (age: number, now: number) => labelsOf(shown(frameOf(3100, [row(40, age)])), st, now).get('1.40');
  expect(at(Math.fround(11), 0)).toBe('');
  expect(at(Math.fround(12), 100)).toBe('STALE 0:12');
});

test("under View as the drone's own card and map follow the predicate too (I-2)", () => {
  // D2's query at tick 3100 of its own tracks 5.1 to 5.3, 100, 110 and 120 ticks old, each claimed by D2: held.
  const own = (seq: number, ticks: number) => ({ id: { origin: 5, seq }, e: 100 * (seq - 2), n: 0, ve: 0, vn: 0, cee: 16, cen: 0, cnn: 16, age_s: ticks * 0.1, confirmed: true });
  const claim = (seq: number) => ({ holder: 2, slot: { track: { origin: 5, seq }, index: 0 }, bid: 1, tick: 3100 });
  const viewResult: DroneViewResult = {
    view: { id: 2, tick: 3100, pos: { e: 0, n: -200, u: 300 }, vel: { e: 0, n: 0, u: 0 }, activity: 'Custody', tracks: [own(1, 100), own(2, 110), own(3, 120)], claims: [claim(1), claim(2), claim(3)], intent_version: 0, intent: { version: 0, areas: [], high: [], refresh_tick: 0 } },
    coverage: new Uint16Array(0),
  };
  const f = frameOf(3100, []);
  const store = { lens: 'view' as const, viewDrone: 2, viewResult, curr: f, events: [], coordFormat: 'mgrs' as const, info: null };
  const cells = [false, false, true].map((mark) => trackCell({ held: true, high: false, mark }));
  expect([1, 2, 3].map((seq) => trackCard({ origin: 5, seq }, store, session).glyph!.cell)).toEqual(cells);
  const c = shown(f, 'view', viewResult);
  const { m, w } = symbols(c);
  const index = (seq: number) => Array.from({ length: m.count }, (_, i) => i).find((i) => m.kind[i] === MARK.track && m.b[i] === seq)!;
  expect([1, 2, 3].map((seq) => w.cell.getX(index(seq)))).toEqual(cells);
  const labels = labelsOf(c);
  expect([1, 2, 3].map((seq) => labels.get(`5.${seq}`))).toEqual(['', '', 'STALE 0:12']);
});
