import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { type Frame, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { TerrainHeader } from '../transport/types';
import { unheldTracks } from '../ui/hudMath';
import { trackLabel } from '../ui/labels';
import { trackModel } from '../ui/lists';
import { trackCard } from '../ui/trackCard';
import { newFocus, updateFocus } from './focus';
import { type FrameCache, newFrameCache } from './frameCache';
import { MARK, type Marks, newMarks } from './marks';
import { COLORS } from './palette';
import { SYMBOL_CAPACITY, newSymbolScratch, writeSymbols } from './Symbols';
import { SymbolWriter } from './symbolWriter';
import { FRESH_S, HALF_TICK_S, custodyClass, custodyClassOf, isStale, needsMark } from './trackState';

test('stale from 10 s in whole ticks: the f32 age of 99 ticks is fresh, of 100 stale (OD22; ruling 3; C3)', () => {
  expect([FRESH_S, HALF_TICK_S]).toEqual([10, 0.05]);
  expect([isStale(Math.fround(9.9)), isStale(Math.fround(99 * 0.1)), isStale(Math.fround(100 * 0.1)), isStale(Math.fround(10.000001)), isStale(29.9)]).toEqual([false, false, true, true, true]);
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

test('the attention mark: at once while unheld, while stale, while short with its entry open (F44)', () => {
  expect([needsMark(false, false, false), needsMark(true, true, false), needsMark(true, false, true), needsMark(true, false, false)]).toEqual([true, true, true, false]);
});

test('no file compares an age with FRESH_S but trackState.ts: one predicate for every view (C3)', () => {
  const root = new URL('../', import.meta.url);
  const files = (dir: URL): URL[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? files(new URL(`${d.name}/`, dir)) : /\.tsx?$/.test(d.name) && !d.name.endsWith('.test.ts') ? [new URL(d.name, dir)] : [],
    );
  const compares = /[<>]=?\s*FRESH_S\b|\bFRESH_S\s*[<>]/;
  const hits = files(root).filter((f) => !f.pathname.endsWith('/scene/trackState.ts') && compares.test(readFileSync(f, 'utf8')));
  expect(hits.map((f) => f.pathname.split('/src/')[1])).toEqual([]);
});

/** The ages of T039, T040 and T041: 99 ticks, 100 ticks (each as the frame's f32 holds it), and past the step. */
const AGES = [Math.fround(9.9), Math.fround(10), 12.4];

/**
 * One table of rows read both ways, so the five readers see one picture: the display frame the map and the lists read
 * (`FrameCache`), and the engine frame the card and the HUD read (`Frame`, the store's `curr`). T039, T040 and T041 are
 * (1, 39), (1, 40) and (1, 41) at `AGES`, with 2, 1 and 1 slots; D7 holds T040 and D8 holds T041, and no link reaches T039.
 */
function threeTracks(): { c: FrameCache; f: Frame } {
  const rows = [39, 40, 41].map((n, i) => {
    const r = new Array<number>(TRACK_STRIDE).fill(0);
    Object.assign(r, { [TRACK.origin]: 1, [TRACK.seq]: n, [TRACK.number]: n, [TRACK.e]: 100 * (i - 1), [TRACK.cee]: 16, [TRACK.cnn]: 9, [TRACK.age]: AGES[i], [TRACK.slots]: [2, 1, 1][i] });
    return r;
  });
  const tracks = new Float32Array(rows.flat());
  // Links are (drone, origin, seq, kind), kind 0 a custodian.
  const links = new Float32Array([7, 1, 40, 0, 8, 1, 41, 0]);
  const c = newFrameCache();
  c.tracks.set(tracks);
  Object.assign(c, { lens: 'picture', tick: 3100, trackCount: 3, links });
  const none = new Float32Array(0);
  const f: Frame = { tick: 3100, drones: none, fleet: none, vehicles: none, tracks, links, events: [], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: 3100 } };
  return { c, f };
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

/** The instance whose mark is track `n`: marks follow the instances one for one here, since no foot is drawn (no fleet). */
function trackInstance(m: Marks, n: number): number {
  for (let i = 0; i < m.count; i++) if (m.kind[i] === MARK.track && m.num[i] === n) return i;
  return -1;
}

const emptyIndex = { first: new Map<number, number>(), identities: new Map() };
const terrain = { header: { format: 't', name: 'flat', cols: 2, rows: 2, cell_m: 10_000, height_scale_m: 1, height_offset_m: 0, heights: '' } as TerrainHeader };
const session = { tickHz: 10, scenario: { ground_station: { e: 0, n: 0 } }, terrain };
/** The card's store with `f` as the frame shown, in Picture. */
const storeOf = (f: Frame) => ({ lens: 'picture' as const, viewDrone: null, viewResult: null, curr: f, events: [], coordFormat: 'mgrs' as const, info: null });

test('one frame, five readers, one answer at the 10 s step: the symbol, its label, its row, its card and the HUD (Review Focus 2)', () => {
  const { c, f } = threeTracks();
  // The map: the symbol is drawn in the stale ink for 40 and 41 only (its tint; Task 3 leaves the cell's geometry alone).
  const m = newMarks();
  const w = new SymbolWriter(SYMBOL_CAPACITY, m);
  w.begin(camera(), 800, 600);
  const focus = newFocus();
  updateFocus(focus, null, c.links);
  writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focus);
  // The station and the three tracks, each marked: instance and mark indices agree.
  expect([w.count, m.count]).toEqual([4, 4]);
  const staleInk = new THREE.Color(COLORS.trackStale);
  const staleCells = [39, 40, 41].map((n) => w.tint.getX(trackInstance(m, n)) === Math.fround(staleInk.r));
  // Its label, its list row's status, its card's chip, and the HUD's unheld list (the HUD reads `curr`, the engine frame).
  const labels = [39, 40, 41].map((n, i) => trackLabel(n, 1, n, AGES[i], i > 0, false).line2);
  const rows = trackModel(c, 3100, 10, emptyIndex, 'picture', null, 3).groups.flatMap((g) => g.rows).map((r) => r.status);
  const chips = [39, 40, 41].map((n) => trackCard({ origin: 1, seq: n }, storeOf(f), session).chips.map((x) => x.text).join(' '));
  expect(staleCells).toEqual([false, true, true]);
  expect(labels).toEqual(['UNHELD', 'STALE 0:10', 'STALE 0:12']);
  expect(rows).toEqual(['unheld', 'stale 0:10', 'stale 0:12']);
  expect(chips).toEqual(['UNHELD', 'STALE', 'STALE']);
  expect(unheldTracks(f.tracks, f.links)).toEqual([{ origin: 1, seq: 39 }]);
});
