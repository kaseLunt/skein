import { describe, expect, test } from 'vitest';
import type { Lens, Selection } from '../state/store';
import { DRONE, DRONE_STRIDE, FLEET_STRIDE, type Frame, LINK_STRIDE, TRACK, TRACK_STRIDE, VEHICLE_STRIDE } from '../transport/frame';
import type { DroneViewResult, MissionArea, SimEvent, TerrainHeader } from '../transport/types';
import { areaSources, stageAreas } from '../ui/intent';
import { newFocus, trackRelated, droneRelated } from './focus';
import { displayFrame, newFrameCache } from './frameCache';
import { coverageFreshness } from './terrainMaterial';
import { VIEW_SLOTS_UNKNOWN, advanceView, loadView, usableView, viewLayers } from './viewLens';

/** A 2 × 2 tile of 10 km cells, level at 50 m: the ground under every track is 50 m. */
const terrain = {
  header: { format: 't', name: 'flat', cols: 2, rows: 2, cell_m: 10_000, height_scale_m: 1, height_offset_m: 50, heights: '' } as TerrainHeader,
  heights: new Uint16Array(4),
  url: 'http://x/tiles/flat/tile.json',
};
const session = { terrain, tickHz: 10 };

const track = (origin: number, seq: number, e: number, ve: number, confirmed = true) => ({
  id: { origin, seq },
  e,
  n: 100,
  ve,
  vn: 0,
  cee: 16,
  cen: 0,
  cnn: 16,
  age_s: 0.5,
  confirmed,
});

/** Drone 2's own knowledge at tick 100: two confirmed tracks and a tentative one, two claims it knows. */
const result: DroneViewResult = {
  view: {
    id: 2,
    tick: 100,
    pos: { e: 300, n: 400, u: 850 },
    vel: { e: 1, n: -2, u: 0 },
    activity: 'Custody',
    tracks: [track(5, 1, 1000, 10), track(2, 7, 500, 0), track(2, 8, 700, 0, false)],
    claims: [
      { holder: 2, slot: { track: { origin: 5, seq: 1 }, index: 0 }, bid: 0.8, tick: 99 },
      { holder: 9, slot: { track: { origin: 2, seq: 7 }, index: 0 }, bid: 0.6, tick: 95 },
      { holder: 4, slot: null, bid: 0, tick: 90 },
    ],
    intent_version: 3,
    // The operator set (2, 7) to high priority, and this drone has heard it.
    intent: { version: 3, areas: [], high: [{ origin: 2, seq: 7 }] },
  },
  // Seconds since each search cell was observed, as drone 2 knows it.
  coverage: new Uint16Array([3, 60, 65535]),
};

describe('the View-as lens (spec §7.3)', () => {
  test('draws the drone and its confirmed tracks predicted to the display tick, and knows every claim', () => {
    const out = viewLayers();
    loadView(out, result);
    // Confirmed tracks only, in identity order, as the operator picture's layout requires.
    expect(out.trackCount).toBe(2);
    expect([out.tracks[TRACK.origin], out.tracks[TRACK.seq]]).toEqual([2, 7]);
    // HIGH is the drone's own copy of the intent; its slot count is not something it reports.
    expect([out.tracks[TRACK.high], out.tracks[TRACK_STRIDE + TRACK.high]]).toEqual([1, 0]);
    expect([out.tracks[TRACK.slots], out.tracks[TRACK_STRIDE + TRACK.slots]]).toEqual([VIEW_SLOTS_UNKNOWN, VIEW_SLOTS_UNKNOWN]);
    // Every winning claim it knows is a link; only its own will draw, since drone 9 is not drawn.
    expect(out.linkCount).toBe(2);
    expect(Array.from(out.linkView)).toEqual([2, 5, 1, 0, 9, 2, 7, 0]);
    // Its own activity, from the query, as the frame layer's code (custody 3).
    expect(out.activity).toBe(3);

    advanceView(out, 120, 0.1, terrain);
    // 20 ticks (2 s) later, (5, 1) has moved 20 m east by its own estimate, and aged 2 s.
    const o = TRACK_STRIDE;
    expect(out.tracks[o + TRACK.e]).toBeCloseTo(1020, 4);
    expect(out.tracks[o + TRACK.u]).toBe(50);
    expect(out.tracks[o + TRACK.age]).toBeCloseTo(2.5, 6);
    // The drone at its navigation solution, advanced by its own velocity: never a frame layer.
    expect(out.fleetCount).toBe(1);
    expect(Array.from(out.fleet)).toEqual([2, 302, 396, 850, 0]);

    // A display tick before the query's holds the query as it is: knowledge is never predicted back.
    advanceView(out, 95, 0.1, terrain);
    expect(out.tracks[o + TRACK.e]).toBe(1000);
    expect(out.tracks[o + TRACK.age]).toBe(0.5);
    expect(Array.from(out.fleet)).toEqual([2, 300, 400, 850, 0]);
  });

  test('a new query replaces the last: tracks and links it no longer knows are gone', () => {
    const out = viewLayers();
    loadView(out, result);
    loadView(out, { ...result, view: { ...result.view, tracks: [track(5, 1, 1000, 10)], claims: [] } });
    expect([out.trackCount, out.linkCount, out.linkView.length]).toEqual([1, 0, 0]);
  });
});

/*
 * The information boundary on screen (controller ruling D1): under View as, every layer draws the
 * drone query and nothing else. Every station and truth layer of the frame is poisoned with
 * sentinels, and the frame path the FrameDriver runs must keep them all out of what the layers read.
 */

/** Values no drone query here holds: any of them in the display frame is a leak. */
const SENTINELS = [123456.75, -65432.5, 98765.25, 777, 778];
const S = SENTINELS;

/** A frame whose drone (pose and activity), fleet, station track, link and vehicle layers are all sentinels. */
function poisoned(tick: number, ticksStepped = 1): Frame {
  const drone = [S[0], S[1], S[2], S[0], S[1], S[2]];
  return {
    tick,
    // Three drones, every field a sentinel.
    drones: new Float32Array([...drone, ...drone, ...drone]),
    // The station's fleet picture of drones 1–3, at sentinel positions.
    fleet: new Float32Array([1, S[0], S[1], S[2], S[0], 2, S[1], S[2], S[0], S[1], 3, S[2], S[0], S[1], S[2]]),
    // Two station tracks, identities 777.1 and 778.1, every field a sentinel, the slot count and the
    // station number too (pre-flight M1: S[0] for 777.1, S[1] for 778.1).
    tracks: new Float32Array([777, 1, S[0], S[1], S[2], S[0], S[1], S[2], S[0], S[1], S[2], 1, S[0], S[0], 778, 1, ...Array<number>(12).fill(S[1])]),
    // The station resolves drone 2's custody to its track 777.1.
    links: new Float32Array([2, 777, 1, 0, 3, 778, 1, 1]),
    // A true vehicle, held by 777.1 under the evaluator's rule.
    vehicles: new Float32Array([S[0], S[1], S[2], S[0], 777, 1]),
    events: [],
    stats: { stepMs: 0, ticksStepped, droneMessages: 0, preview: false, at: 0, horizon: tick },
  };
}

/** The sentinels found in the first `n` floats of `a`. */
function leaks(a: ArrayLike<number>, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (SENTINELS.includes(a[i])) out.push(a[i]);
  return out;
}

/**
 * One display frame of `lens`, halfway between two poisoned frames (ticks 99 and 100), or on a seek
 * frame at tick `seekTo` (the store keeps a seek frame as both frames).
 */
function show(lens: Lens, viewResult: DroneViewResult | null, selection: Selection | null = { kind: 'drone', id: 2 }, seekTo?: number) {
  const c = newFrameCache();
  const f = newFocus();
  const v = viewLayers();
  const seek = seekTo === undefined ? null : poisoned(seekTo, 0);
  const prev = seek ?? poisoned(99);
  const curr = seek ?? poisoned(100);
  displayFrame(c, f, v, { prev, curr, selection, lens, viewResult }, 0.5, session);
  return { c, f };
}

describe('the View-as frame path reads the drone query and nothing else (D1)', () => {
  test('no station or truth value reaches the tracks, fleet, links, drones or focus the layers read', () => {
    const { c, f } = show('view', result);
    expect(leaks(c.tracks, c.trackCount * TRACK_STRIDE)).toEqual([]);
    expect(leaks(c.fleet, c.fleetCount * FLEET_STRIDE)).toEqual([]);
    expect(leaks(c.fleetGround, c.fleetCount)).toEqual([]);
    expect(leaks(c.fleetAgl, c.fleetCount)).toEqual([]);
    expect(leaks(c.links, c.links.length)).toEqual([]);
    expect(leaks(c.drones, c.droneCount * DRONE_STRIDE)).toEqual([]);
    // Truth is never in the View-as frame.
    expect(c.vehicleCount).toBe(0);
    // The focus comes from the drone's own claims after the swap, never the station's links.
    expect(leaks(f.tracks, f.trackCount * 2)).toEqual([]);
    expect(leaks(f.drones, f.droneCount)).toEqual([]);
    expect(trackRelated(f, 5, 1)).toBe(true);
    expect(trackRelated(f, 777, 1)).toBe(false);
    expect(droneRelated(f, 2)).toBe(true);

    // What it draws instead: the drone's tracks. The display tick 99.5 is before its query's (100),
    // so they stand where the query put them: knowledge is never predicted back.
    expect(c.trackCount).toBe(2);
    expect(c.tracks[TRACK_STRIDE + TRACK.e]).toBe(1000);
    expect(c.tracks[TRACK.slots]).toBe(VIEW_SLOTS_UNKNOWN);
    // Only itself, at its navigation solution, 800 m above the 50 m ground.
    expect(c.fleetCount).toBe(1);
    expect(Array.from(c.fleet.subarray(0, FLEET_STRIDE))).toEqual([2, 300, 400, 850, 0]);
    expect(c.fleetAgl[0]).toBe(800);
    expect(Array.from(c.links)).toEqual([2, 5, 1, 0, 9, 2, 7, 0]);
    expect(c.links.length).toBe(2 * LINK_STRIDE);
    // Its activity comes from the query too (custody 3): nothing of the DRONE layer is read.
    expect(c.drones[DRONE_STRIDE + DRONE.activity]).toBe(3);
    // The coverage the terrain washes is its own.
    expect(c.coverage).toBe(result.coverage);
  });

  test('after a seek, a query from another tick is not drawn: no tracks, no drone, no claims, no wash', () => {
    // A seek back from 3,100 to 1,000: the answer to a query made before the seek, at 3,100, holds
    // tracks the drone only has at 3,100, and coverage it has not gathered by 1,000.
    const later = { ...result, view: { ...result.view, tick: 3100 } };
    const { c, f } = show('view', later, { kind: 'drone', id: 2 }, 1000);
    expect([c.trackCount, c.fleetCount, c.links.length, c.droneCount, c.vehicleCount]).toEqual([0, 0, 0, 0, 0]);
    expect(c.coverage).toBeNull();
    expect(f.trackCount).toBe(0);
    // A query from the seek's own tick is drawn at once.
    const now = { ...result, view: { ...result.view, tick: 1000 } };
    const landed = show('view', now, { kind: 'drone', id: 2 }, 1000);
    expect([landed.c.trackCount, landed.c.fleetCount]).toEqual([2, 1]);
  });

  test("the watch areas drawn are the drone's own copy of the intent: never the station's log nor the operator's pending inputs", () => {
    const area = (name: string): MissionArea => ({ name, priority: 2, polygon: [{ e: 0, n: 0 }, { e: 1, n: 0 }, { e: 0, n: 1 }] });
    // The drone has heard of one operator area; the station's log and the operator's pending list
    // hold sentinel areas it has not.
    const heard = { ...result, view: { ...result.view, intent: { version: 4, areas: [area('Drone copy')], high: [] } } };
    const log: SimEvent[] = [{ tick: 50, kind: { OperatorInput: { AddWatchArea: area('777 station log') } } }];
    const pending = [{ id: 1, sent: 100, tick: 101, input: { AddWatchArea: area('778 pending') } }];
    // The store as `Areas` reads it: its sources come from `areaSources`, the one path it takes.
    const names = (lens: Lens, viewResult: DroneViewResult | null, curr = poisoned(100)) =>
      stageAreas([area('Scenario')], areaSources({ lens, events: log, pending, viewResult, curr })).map((a) => `${a.area.name}:${a.state}`);
    expect(names('view', heard)).toEqual(['Scenario:scenario', 'Drone copy:applied']);
    // Before its query lands, or with a query from a later tick (asked before a seek back): the
    // scenario's public areas alone.
    expect(names('view', null)).toEqual(['Scenario:scenario']);
    expect(names('view', { ...heard, view: { ...heard.view, tick: 3100 } }, poisoned(1000, 0))).toEqual(['Scenario:scenario']);
    // Not vacuous: the operator's lenses draw the station's log and the pending inputs.
    expect(names('picture', heard)).toEqual(['Scenario:scenario', '777 station log:applied', '778 pending:pending']);
    expect(names('truth', heard)).toEqual(['Scenario:scenario', '777 station log:applied', '778 pending:pending']);
  });

  test("a query is drawn only from the frame of its own tick on: the areas and the layers read one rule (M3)", () => {
    const at = (tick: number) => ({ tick }) as Frame;
    expect(usableView(result, at(100))).toBe(result);
    expect(usableView(result, at(250))).toBe(result);
    // Asked before a seek back, answered for a later tick: not drawn.
    expect(usableView(result, at(99))).toBeNull();
    expect(usableView(null, at(100))).toBeNull();
    expect(usableView(result, null)).toBeNull();
  });

  test('before its first query arrives, View as draws nothing of anyone', () => {
    const { c, f } = show('view', null);
    expect([c.trackCount, c.fleetCount, c.links.length, c.vehicleCount, c.coverage]).toEqual([0, 0, 0, 0, null]);
    expect(leaks(c.drones, c.droneCount * DRONE_STRIDE)).toEqual([]);
    expect(leaks(f.tracks, f.trackCount * 2)).toEqual([]);
  });

  test('the check is not vacuous: without the swap the poison reaches the display frame', () => {
    const picture = show('picture', result);
    expect(leaks(picture.c.tracks, picture.c.trackCount * TRACK_STRIDE).length).toBeGreaterThan(0);
    expect(leaks(picture.c.fleet, picture.c.fleetCount * FLEET_STRIDE).length).toBeGreaterThan(0);
    expect(trackRelated(picture.f, 777, 1)).toBe(true);
    expect(leaks(picture.c.drones, picture.c.droneCount * DRONE_STRIDE).length).toBeGreaterThan(0);
    expect(picture.c.coverage).toBeNull();
    // Truth only in the Truth lens: the evaluator's vehicles are in no other lens's frame.
    expect(picture.c.vehicleCount).toBe(0);
    const truth = show('truth', result);
    expect(truth.c.vehicleCount).toBe(1);
    expect(leaks(truth.c.vehicles, VEHICLE_STRIDE).length).toBeGreaterThan(0);
  });
});

describe('the coverage wash (spec §7.3)', () => {
  test('is full within 5 s of an observation, fades to nothing at 120 s, and never observed is nothing', () => {
    expect([coverageFreshness(0), coverageFreshness(5)]).toEqual([1, 1]);
    expect(coverageFreshness(62.5)).toBeCloseTo(0.5, 9);
    expect([coverageFreshness(120), coverageFreshness(4000), coverageFreshness(65535)]).toEqual([0, 0, 0]);
  });
});
