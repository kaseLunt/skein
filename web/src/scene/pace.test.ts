import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { type SkeinState, useStore } from '../state/store';
import type { Frame } from '../transport/frame';
import type { DroneInfo, DroneViewResult, SessionInfo, StationDroneInfo } from '../transport/types';
import { render, requestFrame } from './demand';
import { PULSE_MS } from '../ui/rates';
import { QUIET_KEYS, drawnChange, keepRendering, pulsePhase, pulsing } from './pace';

const session = { durationTicks: 12_000 } as SessionInfo;
const at = (tick: number) => ({ tick }) as Frame;
/** Paused and still: the newest frame arrived 100 ms after the one before, 1 s ago; no jump's pulse. */
const still = { playing: false, seekTo: null, prevAt: 900, currAt: 1000, curr: at(300), session, named: null };

describe('rendering on demand: when the canvas keeps drawing frame after frame (Task 8b, CD1)', () => {
  test('never paused and still, once the newest frame shows whole', () => {
    expect(keepRendering(still, false, 2000)).toBe(false);
    // Whole exactly one span after it arrived: alphaAt reaches 1.
    expect(keepRendering(still, false, 1100)).toBe(false);
    // A start or seek frame snaps (no span): nothing to interpolate.
    expect(keepRendering({ ...still, prevAt: 1000 }, false, 1000)).toBe(false);
  });

  test('while it plays, while a seek settles, while the camera switches modes, and until the newest frame shows whole', () => {
    expect(keepRendering({ ...still, playing: true }, false, 2000)).toBe(true);
    expect(keepRendering({ ...still, seekTo: 4000 }, false, 2000)).toBe(true);
    expect(keepRendering(still, true, 2000)).toBe(true);
    // Paused a moment ago: the last span's interpolation still runs (the probe's state-to-screen reads through it).
    expect(keepRendering(still, false, 1050)).toBe(true);
    expect(keepRendering(still, false, 1099.9)).toBe(true);
  });

  test("not at the run's end, where playing moves nothing: only the last frame's interpolation runs out", () => {
    const ended = { ...still, playing: true, curr: at(12_000) };
    expect(keepRendering(ended, false, 2000)).toBe(false);
    expect(keepRendering(ended, false, 1050)).toBe(true);
    // A seek back from the end settles, and plays on from where it lands.
    expect(keepRendering({ ...ended, seekTo: 100 }, false, 2000)).toBe(true);
    expect(keepRendering({ ...ended, curr: at(100) }, false, 2000)).toBe(true);
  });

  test("while a jump's pulse runs, measured on the display frame's clock (F34)", () => {
    expect(keepRendering({ ...still, named: { drones: [3], at: 1900 } }, false, 2000)).toBe(true);
    expect(keepRendering({ ...still, named: { drones: [3], at: 2000 - PULSE_MS } }, false, 2000)).toBe(false);
    expect([pulsing(null, 2000), pulsing({ drones: [3], at: 2000 - PULSE_MS + 1 }, 2000)]).toEqual([false, true]);
  });

  test("a pulse's phase: 0 at its start, 1 once it ends or with none, and 1 throughout under reduced motion, which draws no ring (Task 10 review m3)", () => {
    const named = { drones: [3], at: 1000 };
    expect([pulsePhase(named, 1000, false), pulsePhase(named, 1000 + PULSE_MS / 2, false), pulsePhase(named, 1000 + PULSE_MS, false)]).toEqual([0, 0.5, 1]);
    expect([pulsePhase(named, 2000, false), pulsePhase(null, 1000, false), pulsePhase(named, 1000 + PULSE_MS / 2, true)]).toEqual([1, 1, 1]);
    // A frame stamped a moment before the names (never, on one clock): the ring's start, not before it.
    expect(pulsePhase(named, 990, false)).toBe(0);
  });

  test('never for a pulse under reduced motion, where it draws nothing (design §4.12): its labels alone show', () => {
    expect(keepRendering({ ...still, named: { drones: [3], at: 1900 } }, false, 2000, false)).toBe(false);
    // Everything else that moves still draws.
    expect(keepRendering({ ...still, playing: true }, false, 2000, false)).toBe(true);
    expect(keepRendering(still, true, 2000, false)).toBe(true);
  });

  test('a frame asked for before the canvas is mounted asks nothing; once mounted, the canvas draws one', () => {
    const before = render.request;
    let asked = 0;
    try {
      requestFrame();
      render.request = () => asked++;
      requestFrame();
      expect(asked).toBe(1);
    } finally {
      render.request = before;
    }
  });
});

/** Every value the store holds, each key classed by the test: drawn (a change redraws the canvas) or quiet. */
const DRAWN: (keyof SkeinState)[] = [
  'session',
  'prev',
  'curr',
  'prevAt',
  'currAt',
  'playing',
  'seekTo',
  'selection',
  'events',
  'pending',
  'toast',
  'toastSeq',
  'drawing',
  'tool',
  'viewMode',
  'showFootprint',
  'context',
  'lens',
  'viewDrone',
  'droneInfo',
  'viewResult',
  // The station's record of the selected drone (M2a Task 9; D12): a silent drone's footprint draws from it.
  'stationInfo',
  // The Trails layer draws it (M1.5b Task 8).
  'trails',
  // A list row's hover ring on the map (M1.5b Task 4, R8; H3).
  'hover',
  // The drones a jump names: their labels at every tier, and their pulse (M1.5b Task 10, R13; H3).
  'named',
  // The acknowledged alert entries (M1.5c Task 6; notes §3.2): the map's lost marks go when acknowledged (Task 8).
  'acks',
  // The red toast (M1.5c Task 8; design §4.9), as `toast`: stage furniture, which the labels keep clear of.
  'alertToast',
  // The Layers panel's toggles (M1.5c Task 13; C13): each layer reads its own in its frame loop, so a toggle draws one frame.
  'layers',
  // The basemap and its loaded drape (M1.5d Task 3; design §4.4 F14): the terrain draws a frame for a switch and for the
  // drape's arrival.
  'basemap',
  'imagery',
];

const info = (id: number, tick: number) => ({ id, tick, footprint: [1, 2] }) as unknown as DroneInfo;
const view = (id: number, tick: number) => ({ view: { id, tick }, coverage: new Uint16Array(4) }) as unknown as DroneViewResult;

describe('which store changes redraw the canvas', () => {
  const base = useStore.getState();
  const changed = (patch: Partial<SkeinState>) => drawnChange({ ...base, ...patch }, base);

  test('every value in the store is classed, drawn or quiet: a new one must be classed here before it can ship', () => {
    const values = Object.keys(base).filter((k) => typeof base[k as keyof SkeinState] !== 'function');
    const classed = new Set<string>([...DRAWN, ...QUIET_KEYS]);
    expect(values.filter((k) => !classed.has(k))).toEqual([]);
    expect(DRAWN.filter((k) => QUIET_KEYS.has(k))).toEqual([]);
  });

  // Task 8b review M4: a key the initial state leaves out (an optional one) escapes the check above; this reads the
  // interface itself. Its methods are the actions, which never draw; its properties are the values.
  test("every value SkeinState declares is classed too, an optional one included (store.ts's interface, read as source)", () => {
    const source = readFileSync(new URL('../state/store.ts', import.meta.url), 'utf8');
    const body = source.slice(source.indexOf('export interface SkeinState {'), source.indexOf('\n}\n', source.indexOf('export interface SkeinState {')));
    const declared = [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
    expect(declared.length).toBeGreaterThan(20);
    const classed = new Set<string>([...DRAWN, ...QUIET_KEYS]);
    expect(declared.filter((k) => !classed.has(k))).toEqual([]);
  });

  // Task 8b review M4: a quiet key is quiet only while nothing the canvas draws reads it. The scene's code and the label
  // layer's, comments and strings aside, name none of them: a layer that starts reading one must class it drawn first.
  // Its limits (Task 8b review N3): a read inside a template's `${…}` is stripped with the string, and the canvas's helpers
  // outside `scene/` (`ui/intent.ts`, `ui/labels.ts`, `ui/labelSolver.ts`, `state/queryRule.ts`) are not scanned.
  test('no quiet key is read by the scene or the label layer', () => {
    const files = readdirSync(new URL('.', import.meta.url))
      .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts') && f !== 'pace.ts')
      .map((f) => new URL(f, import.meta.url));
    files.push(new URL('../ui/LabelLayer.tsx', import.meta.url));
    const quiet = new RegExp(`\\b(${[...QUIET_KEYS].join('|')})\\b`, 'g');
    // Comments and string literals, each matched from where it starts, so an apostrophe in a comment starts no string.
    const noise = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;
    const reads = files.flatMap((f) => [...readFileSync(f, 'utf8').replace(noise, ' ').matchAll(quiet)].map((m) => `${f.pathname.split('/').pop()}: ${m[1]}`));
    expect(files.length).toBeGreaterThan(30);
    expect(reads).toEqual([]);
  });

  test('a change to what the canvas or its labels draw redraws it; the rest does not', () => {
    const fresh: Record<string, unknown> = { prevAt: 1, currAt: 2, playing: true, seekTo: 5, toastSeq: 9, drawing: true, viewMode: '3d', showFootprint: false, viewDrone: 3 };
    for (const k of DRAWN) {
      // Each a query's answer, with its own `sameAnswer` case below.
      if (k === 'droneInfo' || k === 'viewResult' || k === 'stationInfo') continue;
      const value = k in fresh ? fresh[k] : { changed: k };
      expect(changed({ [k]: value } as Partial<SkeinState>), k).toBe(true);
    }
    const quiet: Record<string, unknown> = { rate: 160, horizon: 99, jumpNote: 'Jumped', jumpSeq: 4, pendingSeq: 7, keysOpen: true, nisSamples: [1], nisTick: 5, coordFormat: 'latlon', seeks: 3, landed: 12, seekSince: 50, error: 'x', transport: {}, epochMs: 7, epochIgnored: true, landedFrame: {}, alertFocus: 'lost:41:400', attentionNote: 'Needs attention: T006, unheld for 0:10', attentionNoteSeq: 3, orders: [{}] };
    for (const k of QUIET_KEYS) expect(changed({ [k]: k in quiet ? quiet[k] : { changed: k } } as Partial<SkeinState>), k).toBe(false);
    // A test that swaps an action (the notices held, the probe timing the store) draws nothing new.
    expect(changed({ showToast: () => {} })).toBe(false);
    expect(drawnChange(base, base)).toBe(false);
  });

  test("a drone's query answered again for the same tick, as the 2 Hz pollers do while paused, draws nothing new; a new tick or drone does", () => {
    const a = { ...base, droneInfo: info(4, 300), viewResult: view(4, 300) };
    expect(drawnChange({ ...a, droneInfo: info(4, 300) }, a)).toBe(false);
    expect(drawnChange({ ...a, viewResult: view(4, 300) }, a)).toBe(false);
    expect(drawnChange({ ...a, droneInfo: info(4, 301) }, a)).toBe(true);
    expect(drawnChange({ ...a, droneInfo: info(5, 300) }, a)).toBe(true);
    expect(drawnChange({ ...a, droneInfo: null }, a)).toBe(true);
    expect(drawnChange({ ...a, viewResult: view(4, 301) }, a)).toBe(true);
    expect(drawnChange({ ...a, viewResult: view(6, 300) }, a)).toBe(true);
    expect(drawnChange({ ...a, viewResult: null }, a)).toBe(true);
    expect(drawnChange(a, { ...a, viewResult: null })).toBe(true);
  });

  test("the station card's answer again for the same drone and tick, as its 2 Hz poller gives while paused, draws nothing new; a new tick, drone or none does (M2a Task 9)", () => {
    const station = (id: number, tick: number) => ({ id, tick, footprint: [1, 2] }) as unknown as StationDroneInfo;
    const a = { ...base, stationInfo: station(37, 300) };
    expect(drawnChange({ ...a, stationInfo: station(37, 300) }, a)).toBe(false);
    expect(drawnChange({ ...a, stationInfo: station(37, 301) }, a)).toBe(true);
    expect(drawnChange({ ...a, stationInfo: station(5, 300) }, a)).toBe(true);
    expect(drawnChange({ ...a, stationInfo: null }, a)).toBe(true);
    expect(drawnChange(a, { ...a, stationInfo: null })).toBe(true);
  });
});
