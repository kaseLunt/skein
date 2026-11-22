import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { type Lens, type Selection, type ViewMode, noticeTrackName } from '../state/store';
import { decodeStationDrone } from '../transport/decode';
import { LAYER_DEFAULTS } from '../ui/layerToggles';
import { rosterCard, stationCard } from '../ui/stationCard';
import { alertLog } from '../ui/alerts';
import { newAreaFigures, stepAreaFigures } from '../ui/areaFigures';
import { DRONE_SILENT, MARK, marks } from './marks';
import { SYMBOL_CAPACITY, newSymbolScratch, writeSymbols } from './Symbols';
import { SymbolWriter } from './symbolWriter';
import {
  CLIMB_CODE,
  ACTIVITY_CODE,
  CONTACT,
  CONTACT_STRIDE,
  DRONE,
  DRONE_STRIDE,
  FLEET,
  FLEET_STRIDE,
  type Frame,
  LINK_STRIDE,
  TRACK,
  TRACK_STRIDE,
  TRAIL_SAMPLES,
  TRAIL_STRIDE,
  VEHICLE_STRIDE,
} from '../transport/frame';
import type { DroneInfo, DroneViewResult, MissionArea, SessionInfo, SimEvent, StationDroneInfo, TerrainHeader } from '../transport/types';
import { droneCard } from '../ui/DronePanel';
import { areaSources, stageAreas } from '../ui/intent';
import { modelOf } from '../ui/ListPanel';
import { type ListModel, droneModel } from '../ui/lists';
import { trackCard } from '../ui/trackCard';
import { rowActivity, rowClimb, rowGroup, rowSilent } from './contact';
import { type FootprintState, drawsFootprint, footprintAnswer, footprintCenter, footprintCurrent, isStationRecord } from './Footprint';
import { newFocus, trackRelated, droneRelated, updateFocus } from './focus';
import { type FrameCache, MAX_TRACKS, displayFrame, driveFrame, newFrameCache } from './frameCache';
import { TOP_DOWN_MAX_POLAR, outlineState, shownOutlinesInto } from './GroupOutlines';
import { MAP_MAX_TILT, TOP_DOWN } from './cameraMath';
import { newOutlineScratch, outlinesInto } from './groupOutlineGeometry';
import { droneCell, trackCell } from './symbolGeometry';
import { coverageFreshness } from './terrainMaterial';
import { TRAIL_STYLE, indexTrails, newTrailRows, trailBuffers, trailsInto } from './Trails';
import { VIEW_SLOTS_UNKNOWN, advanceView, loadView, usableView, viewAgeAt, viewLayers } from './viewLens';
import { wideLines } from './wideLines';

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
    intent: { version: 3, areas: [], high: [{ origin: 2, seq: 7 }], refresh_tick: 0 },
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

    advanceView(out, 120, 120, 0.1, terrain);
    // 20 ticks (2 s) later, (5, 1) has moved 20 m east by its own estimate, and aged 2 s.
    const o = TRACK_STRIDE;
    expect(out.tracks[o + TRACK.e]).toBeCloseTo(1020, 4);
    expect(out.tracks[o + TRACK.u]).toBe(50);
    expect(out.tracks[o + TRACK.age]).toBeCloseTo(2.5, 6);
    // The drone at its navigation solution, advanced by its own velocity: never a frame layer.
    expect(out.fleetCount).toBe(1);
    expect(Array.from(out.fleet)).toEqual([2, 302, 396, 850, 0]);

    // Between two frames it moves on by the display tick, and ages by the newer frame's whole ticks (Task 2 review I-1):
    // the age is a step, as the station's frame carries it.
    advanceView(out, 119.5, 120, 0.1, terrain);
    expect(out.tracks[o + TRACK.e]).toBeCloseTo(1019.5, 4);
    expect(out.tracks[o + TRACK.age]).toBe(Math.fround(2.5));

    // A display tick before the query's holds the query as it is: knowledge is never predicted back.
    advanceView(out, 95, 95, 0.1, terrain);
    expect(out.tracks[o + TRACK.e]).toBe(1000);
    expect(out.tracks[o + TRACK.age]).toBe(0.5);
    expect(Array.from(out.fleet)).toEqual([2, 300, 400, 850, 0]);
  });

  test("a track's age in View as is whole ticks from the query's, as the engine counts an age, an f32-carried one included (Task 2 review m-5)", () => {
    expect([viewAgeAt(0.5, 20, 0.1), viewAgeAt(99 * 0.1, 1, 0.1), viewAgeAt(Math.fround(9.9), 1, 0.1), viewAgeAt(0.5, -5, 0.1)]).toEqual([2.5, 10, 10, 0.5]);
  });

  test("the viewed drone's own radio observation is one node, reused frame to frame and written in place, so the View-as frame allocates nothing for it (M2b review)", () => {
    const c = newFrameCache();
    const f = newFocus();
    const v = viewLayers();
    const own = (noise: number, deaf: boolean): DroneViewResult => ({
      ...result,
      view: { ...result.view, radio: { noise_dbm: noise, measured_tick: 99, window_start_tick: 80, jammed: noise > -80, neighbors: [{ node: 0, received_dbm: noise, heard_tick: 98 }] }, deaf, heard_station: 90 },
    });
    const nodes = (viewResult: DroneViewResult | null) => {
      displayFrame(c, f, v, { prev: poisoned(99), curr: poisoned(100), selection: null, lens: 'view', viewResult, layers: LAYER_DEFAULTS }, 0.5, session);
      return c.radioNodes;
    };
    const first = nodes(own(-70, false));
    const node = first[0];
    expect(first).toEqual([{ noise_dbm: -70, measured_tick: 99, window_start_tick: 80, jammed: true, neighbors: [{ node: 0, received_dbm: -70, heard_tick: 98 }], id: 2, deaf: false, heard_station: 90 }]);
    // The next answer: the same list and node, its fields the new answer's.
    const next = own(-95, true);
    const second = nodes(next);
    expect([second === first, second[0] === node]).toEqual([true, true]);
    expect(second).toEqual([{ ...next.view.radio, id: 2, deaf: true, heard_station: 90 }]);
    // A field the report gains is carried too, into the same node: it takes the whole report, not a list of its fields.
    const grown = own(-90, false);
    Object.assign(grown.view.radio!, { snr_db: 12 });
    const third = nodes(grown);
    expect([third === first, third[0] === node]).toEqual([true, true]);
    expect(third).toEqual([{ ...grown.view.radio, id: 2, deaf: false, heard_station: 90 }]);
    expect(third[0]).toHaveProperty('snr_db', 12);
    // An answer holding no observation: none, the same empty list each frame.
    const none = nodes(result);
    expect(none).toEqual([]);
    expect(nodes(result)).toBe(none);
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
    // The station's knowledge of drones 1–3 (CONTACT, valid codes): D1 heard in custody, its last heartbeat's slot matched to
    // 777.1; D2 heard searching; D3 silent, last heard in custody, its slot by its report alone, in the group labeled 3.
    contact: new Float32Array([1, 0, 3, 777, 1, 1, 0, 0, 2, 0, 2, -1, -1, 0, 0, 0, 3, 1, 3, -1, -1, 1, 3, 0]),
    // The true radio links: a sentinel SINR each way between drones 1 and 2.
    radioLinks: new Float32Array([1, 2, S[0], S[1], 3]),
    // The mesh row: 2 heard of 3, one group out, the longest silence 42 s, the station's antenna 2 m up.
    mesh: new Float32Array([2, 3, 1, 42, 2]),
    // A true vehicle, held by 777.1 under the evaluator's rule.
    vehicles: new Float32Array([S[0], S[1], S[2], S[0], 777, 1]),
    // The station's trails of its tracks 777.1 and 778.1, by their numbers 777 and 778, every sample a sentinel.
    trail: { tick, rows: 2, data: new Float32Array([777, ...Array<number>(TRAIL_STRIDE - 1).fill(S[0]), 778, ...Array<number>(TRAIL_STRIDE - 1).fill(S[1])]) },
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
 * frame at tick `seekTo` (the store keeps a seek frame as both frames); each frame through `edit`; the Comms layer on or
 * off (`comms`, the store's `layers.comms`).
 */
function show(lens: Lens, viewResult: DroneViewResult | null, selection: Selection | null = { kind: 'drone', id: 2 }, seekTo?: number, edit = (f: Frame) => f, comms = false) {
  const c = newFrameCache();
  const f = newFocus();
  const v = viewLayers();
  const seek = seekTo === undefined ? null : edit(poisoned(seekTo, 0));
  const prev = seek ?? edit(poisoned(99));
  const curr = seek ?? edit(poisoned(100));
  displayFrame(c, f, v, { prev, curr, selection, lens, viewResult, layers: { ...LAYER_DEFAULTS, comms } }, 0.5, session);
  // Stamped with the lens it was filled for, as the frame driver stamps it (`driveFrame`): what the alert marks read.
  c.lens = lens;
  c.viewDrone = lens === 'view' ? (viewResult?.view.id ?? null) : null;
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

describe("the map's alert marks follow the lens the display frame was filled for (the Lenses constraint; Task 8)", () => {
  test('a display frame filled for View as draws no lost mark and no triangle from an entry, even with the alert log handed in (the Lenses constraint)', () => {
    const drop = { tick: 95, kind: { TrackDropped: { track: { origin: 5, seq: 1 }, number: 777, last_measured: { e: S[0], n: S[1], tick: 60 }, neighbor: null } } } as SimEvent;
    const short = { tick: 0, kind: { CustodyShort: { track: { origin: 5, seq: 1 }, number: 777, held: 1, slots: 2 } } } as SimEvent;
    const alerts = { log: alertLog([short, drop], 10), acks: new Map<string, number>(), ground: () => 0 };
    const lostMarks = (lens: Lens) => {
      const { c } = show(lens, lens === 'view' ? result : null, lens === 'view' ? { kind: 'drone', id: 2 } : null);
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, newFocus(), null, [], 1, alerts);
      return Array.from(marks.kind.subarray(0, marks.count)).filter((k) => k === MARK.lost).length;
    };
    // The positive control: the operator's lenses draw the poisoned loss.
    expect([lostMarks('picture'), lostMarks('truth'), lostMarks('view')]).toEqual([1, 1, 0]);
  });

  test("no entry's triangle under View as even should a station number reach its frame; the same frame stamped Picture draws it", () => {
    // Number 777's custody entry, short since tick 0, open from 100 (the on-delay), still open at the frame's tick 100.
    const short = { tick: 0, kind: { CustodyShort: { track: { origin: 5, seq: 1 }, number: 777, held: 1, slots: 2 } } } as SimEvent;
    const alerts = { log: alertLog([short], 10), acks: new Map<string, number>(), ground: () => 0 };
    const { c } = show('view', result);
    // The drone's own (2, 7), held by D9 and fresh, given number 777 by hand: a leak no path makes.
    expect([c.tracks[TRACK.origin], c.tracks[TRACK.seq]]).toEqual([2, 7]);
    c.tracks[TRACK.number] = 777;
    const cellOf27 = () => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, newFocus(), null, [], 1, alerts);
      for (let i = 0; i < marks.count; i++) if (marks.kind[i] === MARK.track && marks.a[i] === 2 && marks.b[i] === 7) return marks.cell[i];
      return -1;
    };
    expect(cellOf27()).toBe(trackCell({ held: true, high: true, mark: false }));
    c.lens = 'picture';
    expect(cellOf27()).toBe(trackCell({ held: true, high: true, mark: true }));
  });
});

describe('the View-as frame path reads the drone query and nothing else (D1)', () => {
  test('no station or truth value reaches the tracks, fleet, links, drones or focus the layers read', () => {
    const { c, f } = show('view', result);
    expect(leaks(c.tracks, c.trackCount * TRACK_STRIDE)).toEqual([]);
    expect(leaks(c.fleet, c.fleetCount * FLEET_STRIDE)).toEqual([]);
    expect(leaks(c.fleetGround, c.fleetCount)).toEqual([]);
    expect(leaks(c.fleetAgl, c.fleetCount)).toEqual([]);
    expect(leaks(c.links, c.links.length)).toEqual([]);
    expect(leaks(c.drones, c.droneCount * DRONE_STRIDE)).toEqual([]);
    // Nor the station's contact or mesh: the poisoned CONTACT row names 777.1, and the MESH row is not the drone's.
    expect(leaks(c.contact, c.contactCount * CONTACT_STRIDE)).toEqual([]);
    expect(Array.from(c.mesh)).toEqual([0, 0, 0, 0, 0]);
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
    // Its activity comes from the query too (custody 3), in its one CONTACT row: nothing of the DRONE layer is read.
    expect(c.contact[CONTACT.activity]).toBe(3);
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
    const heard = { ...result, view: { ...result.view, intent: { version: 4, areas: [area('Drone copy')], high: [], refresh_tick: 0 } } };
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
    expect([c.trackCount, c.fleetCount, c.contactCount, c.links.length, c.vehicleCount, c.coverage]).toEqual([0, 0, 0, 0, 0, null]);
    expect(leaks(c.drones, c.droneCount * DRONE_STRIDE)).toEqual([]);
    expect(leaks(f.tracks, f.trackCount * 2)).toEqual([]);
  });

  test('the check is not vacuous: without the swap the poison reaches the display frame', () => {
    const picture = show('picture', result);
    expect(leaks(picture.c.tracks, picture.c.trackCount * TRACK_STRIDE).length).toBeGreaterThan(0);
    expect(leaks(picture.c.fleet, picture.c.fleetCount * FLEET_STRIDE).length).toBeGreaterThan(0);
    expect(trackRelated(picture.f, 777, 1)).toBe(true);
    // The station's contact reaches Picture (its CONTACT row matched to 777.1); the drone layer is truth, Truth's alone.
    expect(leaks(picture.c.contact, picture.c.contactCount * CONTACT_STRIDE).length).toBeGreaterThan(0);
    expect(picture.c.coverage).toBeNull();
    // Truth only in the Truth lens: the evaluator's vehicles and the drone layer are in no other lens's frame.
    expect([picture.c.vehicleCount, picture.c.droneCount]).toEqual([0, 0]);
    const truth = show('truth', result);
    expect(truth.c.vehicleCount).toBe(1);
    expect(leaks(truth.c.vehicles, VEHICLE_STRIDE).length).toBeGreaterThan(0);
    expect(leaks(truth.c.drones, truth.c.droneCount * DRONE_STRIDE).length).toBeGreaterThan(0);
  });
});

/*
 * Trails are station history (TR3, F18; design §4.6): Picture and Truth draw them, View as never does, for they are not a
 * drone's knowledge. Each frame is filled as the frame driver fills it (`driveFrame`, which stamps the lens with it), and
 * its trails read as `Trails` reads them (`trailsInto`). The poisoned frames' station tracks carry the numbers of the
 * station's two sentinel trail rows, so in the operator's lenses the poison does reach the trails: the positive control.
 */
describe('trails show only in the lenses that hold the station picture (TR3, F18)', () => {
  /** A poisoned frame whose two station tracks are numbered as the sentinel trail rows, 777 and 778. */
  const numbered = (f: Frame): Frame => {
    const tracks = f.tracks.slice();
    tracks[TRACK.number] = 777;
    tracks[TRACK_STRIDE + TRACK.number] = 778;
    return { ...f, tracks };
  };
  const station = { prev: numbered(poisoned(99)), curr: numbered(poisoned(100)) };
  /** A station number put in a View-as frame by hand, on its first track (the drone's own 5.1): a leak no path makes. */
  const leak = (x: FrameCache) => {
    x.tracks[TRACK.number] = 777;
  };

  /**
   * One frame of `lens` driven into `c` as the frame driver drives it, halfway from `frames.prev` to `frames.curr`, the
   * display frame then edited by `edit`, and its trails drawn from `frames.curr`'s trail layer: the segment count, and the
   * sentinels anywhere in the line buffers.
   */
  const trailsOf = (c: FrameCache, lens: Lens, frames = station, edit: (c: FrameCache) => void = () => {}) => {
    const f = newFocus();
    const s = { ...frames, prevAt: 0, currAt: 100, selection: { kind: 'drone', id: 2 } as Selection, lens, viewDrone: lens === 'view' ? 2 : null, viewResult: result, layers: LAYER_DEFAULTS };
    driveFrame(c, f, viewLayers(), s, 150, session);
    edit(c);
    const rows = newTrailRows();
    indexTrails(rows, frames.curr.trail!);
    const out = trailBuffers(wideLines(MAX_TRACKS * TRAIL_SAMPLES, TRAIL_STYLE));
    const n = trailsInto(out, c, f, rows, [], session.tickHz, () => 0);
    return { n, leaked: leaks(out.positions, out.positions.length), out };
  };

  test('Picture and Truth draw the station trails (the positive control); View as draws none and writes nothing', () => {
    const picture = trailsOf(newFrameCache(), 'picture');
    expect(picture.n).toBe(2 * TRAIL_SAMPLES);
    expect(picture.leaked.length).toBeGreaterThan(0);
    expect(trailsOf(newFrameCache(), 'truth').n).toBe(2 * TRAIL_SAMPLES);
    const view = trailsOf(newFrameCache(), 'view');
    expect([view.n, view.leaked]).toEqual([0, []]);
  });

  test('under View as no trail draws even should a station number reach its frame: the lens the frame was filled for decides', () => {
    // The View-as frame holds the drone's own tracks, numbered 0; here its first is given a station number by hand.
    const c = newFrameCache();
    expect(trailsOf(c, 'view', station, leak).n).toBe(0);
    // Not vacuous: the same frame stamped Picture would draw that number's trail.
    c.lens = 'picture';
    const rows = newTrailRows();
    indexTrails(rows, station.curr.trail!);
    const out = trailBuffers(wideLines(MAX_TRACKS * TRAIL_SAMPLES, TRAIL_STYLE));
    const f = newFocus();
    updateFocus(f, null, c.links);
    expect(trailsInto(out, c, f, rows, [], session.tickHz, () => 0)).toBe(TRAIL_SAMPLES);
  });

  test('a lens switch shows no stale trail for one frame: the first frame filled for View as draws none, the first back draws them', () => {
    // One display frame, as the driver refills it every frame: the frame filled for View as draws none, even holding a
    // number a station trail matches.
    const c = newFrameCache();
    expect(trailsOf(c, 'picture').n).toBe(2 * TRAIL_SAMPLES);
    expect(trailsOf(c, 'view', station, leak).n).toBe(0);
    expect(trailsOf(c, 'picture').n).toBe(2 * TRAIL_SAMPLES);
  });

  test('under Picture, poisoned truth changes no trail; nor does it in Truth, which draws its own layers beside them', () => {
    const truth = (f: Frame): Frame => ({ ...f, vehicles: new Float32Array([1, 2, 3, 0, 777, 1, 4, 5, 6, 0, 778, 1]) });
    const other = { prev: truth(station.prev), curr: truth(station.curr) };
    for (const lens of ['picture', 'truth'] as const) {
      const [a, b] = [trailsOf(newFrameCache(), lens), trailsOf(newFrameCache(), lens, other)];
      expect(b.n).toBe(a.n);
      expect(Array.from(b.out.positions.subarray(0, 6 * b.n))).toEqual(Array.from(a.out.positions.subarray(0, 6 * a.n)));
      expect(Array.from(b.out.colors.subarray(0, 6 * b.n))).toEqual(Array.from(a.out.colors.subarray(0, 6 * a.n)));
    }
  });
});

/*
 * The selected drone's footprint (F19; design §4.6) is drawn from its live query, which the operator's lenses show: Picture
 * and Truth draw it; View as never does, whose stage shows the viewed drone's own knowledge alone, its coverage wash among
 * it. The query's cells and position are sentinels, so a footprint drawn under View as would be a leak. What it draws is
 * `footprintAnswer` of the store, and whether a frame shows it is the lens that frame was filled for (`drawsFootprint` of
 * `frameCache.lens`, stamped by `driveFrame`), as `Footprint` reads them.
 */
describe("the footprint shows only in the operator's lenses (F19; design §4.6)", () => {
  /** Drone `id`'s query for `tick`, its position and cells sentinels. */
  const poisonedInfo = (id: number, tick: number) => ({ id, tick, pos: { e: S[0], n: S[1], u: S[2] }, agl: S[2], footprint: [777, 778] }) as unknown as DroneInfo;
  const state = (lens: Lens, edit: Partial<FootprintState> = {}): FootprintState => ({
    lens,
    selection: { kind: 'drone', id: 2 },
    showFootprint: true,
    droneInfo: poisonedInfo(2, 100),
    stationInfo: null,
    curr: poisoned(100),
    ...edit,
  });

  test("Picture and Truth draw the selected drone's query (the positive control); View as draws none", () => {
    expect(footprintAnswer(state('picture'))?.footprint).toEqual([777, 778]);
    expect(footprintAnswer(state('truth'))?.footprint).toEqual([777, 778]);
    expect(footprintAnswer(state('view'))).toBeNull();
  });

  test("nothing for a track or no selection, a hidden footprint, another drone's answer, or one the frame may not draw yet", () => {
    expect(footprintAnswer(state('picture', { selection: { kind: 'track', origin: 777, seq: 1 } }))).toBeNull();
    expect(footprintAnswer(state('picture', { selection: null }))).toBeNull();
    expect(footprintAnswer(state('picture', { showFootprint: false }))).toBeNull();
    expect(footprintAnswer(state('picture', { droneInfo: poisonedInfo(3, 100) }))).toBeNull();
    expect(footprintAnswer(state('picture', { droneInfo: poisonedInfo(2, 101) }))).toBeNull();
    expect(footprintAnswer(state('picture', { curr: null }))).toBeNull();
  });

  test('a lens switch shows no stale footprint for one frame: the frame filled for View as hides it, whatever is drawn; the first back shows it', () => {
    const c = newFrameCache();
    const shows = (lens: Lens) => {
      const s = { prev: poisoned(99), curr: poisoned(100), prevAt: 0, currAt: 100, selection: { kind: 'drone', id: 2 } as Selection, lens, viewDrone: lens === 'view' ? 2 : null, viewResult: result, layers: LAYER_DEFAULTS };
      driveFrame(c, newFocus(), viewLayers(), s, 150, session);
      return drawsFootprint(c.lens);
    };
    expect([shows('picture'), shows('view'), shows('truth'), shows('view'), shows('picture')]).toEqual([true, false, true, false, true]);
  });
});

/*
 * The lists' information boundary (F37; build notes §7; M2 §10): every row of the three lists comes through `modelOf`, the
 * one path the list slot reads, from the display frame the lens filled and from the store as the lens allows. Besides
 * the poisoned frame layers, the station's log numbers the drone's own track 5.1 (T777) and its 777.1 (T778), holds a
 * watch area the drone has not heard of, and logs a clearance guard for every drone, the viewed one's included; the
 * operator has an area pending.
 */
describe('the lists show only what the lens knows (F37; build notes §7, M2 §10)', () => {
  const area = (name: string, e0: number): MissionArea => ({ name, priority: 2, polygon: [{ e: e0, n: 0 }, { e: e0 + 1000, n: 0 }, { e: e0 + 1000, n: 1000 }, { e: e0, n: 1000 }] });
  // In tick order, as the store keeps it. Every event kind that carries a station number carries a poisoned one (m-1).
  const log: SimEvent[] = [
    { tick: 90, kind: { TrackConfirmed: { track: { origin: 5, seq: 1 }, number: 777 } } },
    { tick: 90, kind: { TrackConfirmed: { track: { origin: 777, seq: 1 }, number: 778 } } },
    // Drone 2 takes the station's T777 from drone 3; T777's identity is renamed into 778.1, retiring 777; 778.1 drops.
    { tick: 91, kind: { Custody: { drone: 2, track: { origin: 777, seq: 1 }, from: 3, number: 777 } } },
    { tick: 91, kind: { Custody: { drone: 2, track: { origin: 5, seq: 1 }, from: 3, number: 777 } } },
    { tick: 92, kind: { OperatorInput: { AddWatchArea: area('777 station log', 0) } } },
    { tick: 93, kind: { TrackRenamed: { old: { origin: 777, seq: 1 }, new: { origin: 778, seq: 1 }, number: 778, retired: 777 } } },
    { tick: 94, kind: { TrackDropped: { track: { origin: 778, seq: 1 }, number: 778, last_measured: { e: 0, n: 0, tick: 0 }, neighbor: null } } },
    { tick: 95, kind: { ClearanceGuard: { drone: 1 } } },
    { tick: 95, kind: { ClearanceGuard: { drone: 2 } } },
    { tick: 95, kind: { ClearanceGuard: { drone: 3 } } },
  ];
  const pending = [{ id: 1, sent: 100, tick: 101, input: { AddWatchArea: area('778 pending', 2000) } }];
  /** A coordinate inside every test area of this block, east and north: where `storeFrame` stands the station's fleet. */
  const AREA_MIDDLE = 600;
  // The store's own frame: the station's fleet picture stands inside every test area, so a count taken from it, not from
  // the display frame, reads 3 inside, never a coincidental 0 (m-1).
  const storeFrame = (): Frame => ({ ...poisoned(100), fleet: new Float32Array([1, 500, 500, S[2], S[0], 2, 600, 600, S[0], S[1], 3, 700, 700, S[1], S[2]]) });
  const listSession = { tickHz: 10, vehicles: 12, scenario: { areas: [area('Scenario', 0)] } };
  // Drone 2 has heard of one operator area: its own copy of the intent.
  const heard: DroneViewResult = { ...result, view: { ...result.view, intent: { version: 4, areas: [area('Drone copy', 0)], high: [], refresh_tick: 0 } } };

  /** The Tracks, Drones and Areas lists of a display frame of `lens`, read as the list slot reads them under lens `readAs`. */
  function lists(lens: Lens, viewResult: DroneViewResult | null, readAs: Lens = lens, edit?: (f: Frame) => Frame): ListModel[] {
    const viewDrone = lens === 'view' ? 2 : null;
    const { c } = show(lens, viewResult, viewDrone === null ? null : { kind: 'drone', id: viewDrone }, undefined, edit);
    const s = { lens: readAs, viewDrone, events: log, pending, viewResult, curr: storeFrame(), acks: new Map<string, number>() };
    // The Areas rows come from the area figures' one owner (Task 12d fix I1): the areas the stage draws in the lens, from the
    // store's sources as `Areas` publishes them, with the drones of this display frame inside each.
    const figures = newAreaFigures();
    stepAreaFigures(figures, true, stageAreas(listSession.scenario.areas, areaSources(s)), `${c.lens}:${c.viewDrone}`, null, 0, c.fleet, c.fleetCount);
    return (['tracks', 'drones', 'areas'] as const).map((panel) => modelOf(panel, s, listSession, c, figures));
  }
  const rowsOf = (m: ListModel) => m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status} ${r.aside}`)]);

  test("under View as no station or truth value reaches a row: the drone's own tracks, itself alone, the areas it has heard of", () => {
    const [tracks, drones, areas] = lists('view', heard);
    // No sentinel, no station number (a T name) and no vehicle (a V) in any field of any row.
    expect(JSON.stringify([tracks, drones, areas])).not.toMatch(/123456|65432|98765|777|778|\bT\d{3}|"V\d/);
    // No lost row: the log's drop of 778.1 is the station's knowledge, whatever its words (M1.5c Task 6; the Lenses rule).
    expect(JSON.stringify(tracks)).not.toMatch(/"status":"lost /);
    // What they hold instead. Its own tracks by its own names, and who it knows claims them. Itself alone, at its
    // navigation solution, holding its own track by its own name: no teammate, whose place is the station's. No guard,
    // its own in the log included: the engine logs a guard from the world's kinematics, and the drone's query holds none
    // (review I-1). The scenario's areas and its own copy of the operator's, with itself inside.
    expect(rowsOf(tracks)).toEqual([['Known to D2', ['D2·#7 claimed by D9 0 s', 'D5·#1 claimed by D2 0 s']]]);
    expect(rowsOf(drones)).toEqual([['Custody', ['D2 holding D5·#1 800 m AGL']]]);
    expect(drones.count).toBe(1);
    expect(rowsOf(areas)).toEqual([['Operator', ['Drone copy P1 1 inside']], ['Scenario', ['Scenario P1 1 inside']]]);
  });

  test("the drones inside an area are the station's: FLEET's heartbeat positions in Picture and Truth, never the drone layer's truth (U15; OD43)", () => {
    const areasOf = (lens: Lens, edit?: (f: Frame) => Frame) => JSON.stringify(rowsOf(lists(lens, null, lens, edit)[2]));
    // The drone layer's true positions moved into the areas' middle: Truth holds that layer, and no figure follows it.
    const truthInside = (f: Frame): Frame => ({ ...f, drones: f.drones.map((v, i) => (i % DRONE_STRIDE === DRONE.e || i % DRONE_STRIDE === DRONE.n ? AREA_MIDDLE : v)) });
    for (const lens of ['picture', 'truth'] as const) expect(areasOf(lens, truthInside)).toBe(areasOf(lens));
    // The positive control: FLEET's rows moved there, the figure moves (`Scenario P1 3 inside`).
    const heardInside = (f: Frame): Frame => ({ ...f, fleet: f.fleet.map((v, i) => (i % FLEET_STRIDE === FLEET.e || i % FLEET_STRIDE === FLEET.n ? AREA_MIDDLE : v)) });
    for (const lens of ['picture', 'truth'] as const) expect(areasOf(lens, heardInside)).toMatch(/Scenario P1 3 inside/);
  });

  test('the View-as check is not vacuous: in Picture the station\'s knowledge reaches the rows', () => {
    const text = JSON.stringify(lists('picture', heard));
    // The station's numbers, its fleet picture, its log's guards, its log's watch area and the operator's pending one.
    expect(text).toMatch(/\bT\d{3}/);
    expect(text).toMatch(/"name":"D3"/);
    expect(text).toMatch(/"status":"guard 0:00 · /);
    expect(text).toMatch(/777 station log/);
    expect(text).toMatch(/778 pending/);
    // The log's drop of 778.1 at tick 94, unacknowledged: a lost row in Needs attention, 6 ticks on (M1.5c Task 6).
    expect(text).toMatch(/"name":"T778","mono":true,"status":"lost 0:00"/);
  });

  test("under Picture the display frame holds no truth for a row to show, and poisoned truth changes no row; Truth's does (a positive control)", () => {
    // Read as Truth would read it, so the check is on the Picture frame's data, not on the lens switch in the rows (M2).
    expect(JSON.stringify(lists('picture', null, 'truth'))).not.toMatch(/"truth":"V|not in picture/);
    // Poisoning the vehicle layer changes no row (notes §7): the rows are those of a frame with no vehicle at all.
    const clean = (f: Frame): Frame => ({ ...f, vehicles: new Float32Array(0) });
    expect(JSON.stringify(lists('picture', null))).toBe(JSON.stringify(lists('picture', null, 'picture', clean)));
    expect(JSON.stringify(lists('truth', null))).toMatch(/"truth":"V1"/);
  });
});

/*
 * The drone card's information boundary (M16; Task 5 review carry; design §5: under View as, "the drone's own record"):
 * every word and fact of the card comes through `droneCard`, the one path `DronePanel` reads, from its drone's query and the
 * store as the lens allows. The query numbers the drone's own track 5.1 as the station's T777 (`DroneInfo.numbers`, the
 * station's knowledge). The station's log applies a watch area the drone has not heard of, `777 station log`, over a cell
 * its WHY weighs; the drone's own copy of the intent holds `Drone copy` over another. The poisoned frame gives the drone a
 * sentinel report age in the station's fleet picture, and the station links it to 777.1, numbered with a sentinel. The
 * drone also weighs a slot on 2.7, which the claims it knows give to D9 while the station's links put D3 on it: WHY's
 * "held by" is the drone's reasoning in every lens, never the station's links (review m-1).
 */
describe('the drone card shows only what the lens knows (M16; design §5)', () => {
  const box = (name: string, e0: number, priority = 2): MissionArea => ({ name, priority, polygon: [{ e: e0, n: 0 }, { e: e0 + 1000, n: 0 }, { e: e0 + 1000, n: 1000 }, { e: e0, n: 1000 }] });
  // Ten 500 m cells in a row: cell 4's center (2250, 250) lies in the station's area, cell 8's (4250, 250) in the drone's copy.
  const search = { cell_m: 500, cols: 10, rows: 1 };
  const own = { origin: 5, seq: 1 };
  const slot = { track: own, index: 0 };
  const info: DroneInfo = {
    id: 2,
    tick: 100,
    pos: { e: 300, n: 400, u: 850 },
    vel: { e: 3, n: 4, u: 0 },
    agl: 800,
    record: {
      activity: 'Custody',
      target: null,
      slot,
      reason: { Won: { slot, from: 3 } },
      last_change_tick: 90,
      alternatives: [
        { Hold: { slot, priority: 1, visibility: 0.72, travel: 1, continuity: 0.05, score: 0.756 } },
        { Search: { cell: 4, priority: 2, staleness_s: 30, travel_cost: 1.2, penalty: 1, score: 0.5 } },
        { Search: { cell: 8, priority: 2, staleness_s: null, travel_cost: 1.4, penalty: 1, score: 0.4 } },
        // A teammate's slot: drone 2 takes it only by outbidding its holder, D9 by the claims it knows.
        { Hold: { slot: { track: { origin: 2, seq: 7 }, index: 0 }, priority: 1, visibility: 0.5, travel: 0.9, continuity: 0, score: 0.45 } },
      ],
      chosen: 0,
      claims: [
        { holder: 2, slot, bid: 0.756, tick: 99 },
        { holder: 9, slot: { track: { origin: 2, seq: 7 }, index: 0 }, bid: 0.6, tick: 95 },
      ],
      nis: 1.2,
    },
    command: { goal: { e: 320, n: 420 }, agl: 800, speed: 10 },
    footprint: [],
    // The station's knowledge, which its query carries for the operator's lenses (F38).
    numbers: [{ track: own, number: 777 }],
  };
  // In tick order, as the store keeps it.
  const log: SimEvent[] = [
    { tick: 90, kind: { TrackConfirmed: { track: own, number: 777 } } },
    { tick: 90, kind: { Custody: { drone: 2, track: { origin: 777, seq: 1 }, from: 3, number: 777 } } },
    { tick: 92, kind: { OperatorInput: { AddWatchArea: box('777 station log', 2000) } } },
  ];
  const pending = [{ id: 1, sent: 100, tick: 101, input: { AddWatchArea: box('778 pending', 2000, 3) } }];
  // Drone 2 has heard of one operator area: its own copy of the intent.
  const heard: DroneViewResult = { ...result, view: { ...result.view, intent: { version: 4, areas: [box('Drone copy', 4000)], high: [], refresh_tick: 0 } } };
  // Two fleet groups, as the roster card reads the scenario's (OD28): 36 custody drones, then 14 patrolling.
  const fleet = [
    { count: 36, launch_center: { e: 5115, n: 5115 }, launch_radius: 300, policy: 'custody' as const },
    { count: 14, launch_center: { e: 2000, n: 8000 }, launch_radius: 150 },
  ];
  const cardSession = { tickHz: 10, forecast_s: 20, search, scenario: { areas: [box('Scenario', 0, 1)], ground_station: { e: 0, n: 0 }, fleet }, terrain };
  /** Drone 2's card as `DronePanel` reads it under `lens`, View as showing `viewDrone`. */
  // The station's links put drone 3 on 2.7 too, where drone 2's claims say D9 (LINK_STRIDE: drone, origin, seq, kind).
  const curr = (): Frame => ({ ...poisoned(100), links: new Float32Array([2, 777, 1, 0, 3, 778, 1, 1, 3, 2, 7, 0]) });
  const card = (lens: Lens, viewDrone: number | null, viewResult: DroneViewResult | null = heard) =>
    droneCard(info, { lens, viewDrone, viewResult, curr: curr(), events: log, pending, coordFormat: 'mgrs' }, cardSession);
  const fact = (c: ReturnType<typeof droneCard>, label: string) => c.facts.find((f) => f.label === label)?.value;

  test('under View as no station value reaches the card: its tracks by its own identities, the areas it has heard of, no report age', () => {
    const c = card('view', 2);
    // No sentinel, no station number (a T name) and no area of the station's log or the operator's pending list, anywhere.
    expect(JSON.stringify(c)).not.toMatch(/123456|65432|98765|777|778|\bT\d{3}/);
    // What it holds instead: the drone's own record, its tracks named by its own identities.
    expect(c.summary).toBe('Holding D5·#1 since T+00:09, when it outbid D3. It expects to see it about 72 % of the next 20 s, weighted by range.');
    expect(c.reason).toBe('Took custody of D5·#1 from D3');
    // Its WHY names a cell by the areas it has heard of: the scenario's and its own copy of the operator's.
    expect(c.options.map((r) => r.what)).toEqual(['hold D5·#1', 'search · cell 4', 'search · Drone copy']);
    // The teammate's slot, apart, held by the drone the claims it knows name: D9, never the station's D3.
    expect(c.held.map((r) => [r.what, r.heldBy])).toEqual([['hold D2·#7', 9]]);
    expect(c.claims).toEqual(['D5·#1 → D2 · bid 0.76', 'D2·#7 → D9 · bid 0.60']);
    // Its task from its own record; its place and motion from its query; no report age, the station's fleet picture's.
    expect(c.facts.map((f) => [f.label, f.value])).toEqual([
      ['Position', 'E 300 m N 400 m'],
      ['Altitude', '800 m AGL · 850 m MSL'],
      ['Speed', '5 m/s · 037° grid'],
      ['Task', 'holding D5·#1'],
      ['From GS', '500 m · 037° grid'],
      ['Last report', '—'],
    ]);
    expect(c.fresh).toBe('its own record, at the time shown');
  });

  test("before its query arrives, or while View as shows another drone, the WHY names cells by the scenario's areas alone", () => {
    expect(card('view', 2, null).options.map((r) => r.what)).toEqual(['hold D5·#1', 'search · cell 4', 'search · cell 8']);
    // Drone 7's copy of the intent is not drone 2's: the card never names a cell by another drone's knowledge.
    const seven: DroneViewResult = { ...heard, view: { ...heard.view, id: 7 } };
    const c = card('view', 7, seven);
    expect(c.options.map((r) => r.what)).toEqual(['hold D5·#1', 'search · cell 4', 'search · cell 8']);
    expect(JSON.stringify(c)).not.toMatch(/123456|65432|98765|777|778|\bT\d{3}/);
  });

  test("the View-as check is not vacuous: in Picture and Truth the station's knowledge reaches the card", () => {
    for (const lens of ['picture', 'truth'] as const) {
      const c = card(lens, null, null);
      // The station number of its own track (its query's `numbers`), and the station's applied area over cell 4.
      expect(c.summary).toMatch(/^Holding T777 since T\+00:09/);
      expect(c.options.map((r) => r.what)).toEqual(['hold T777', 'search · 777 station log', 'search · cell 8']);
      // WHY is the drone's reasoning in every lens: "held by" comes from its claims (D9), not the station's links (D3).
      expect(c.held.map((r) => [r.what, r.heldBy])).toEqual([['hold D2·#7', 9]]);
      // The task by the one holder rule over the station's links (`holders.ts`), named by the frame's (poisoned) number.
      expect(fact(c, 'Task')).toBe('holding T123456.75');
      // The report's age in the station's fleet picture (a sentinel here), in the header and the facts.
      expect(fact(c, 'Last report')).toBe('-65432.5 s ago');
      expect(c.fresh).toBe('report -65432.5 s ago');
      // Never an area still pending: the drone cannot have weighed one the station has not applied.
      expect(JSON.stringify(c)).not.toMatch(/778 pending/);
    }
  });

  describe("a silent drone's card and footprint come from the station's record alone (M2 §10, D12)", () => {
    const silentCurr = (): Frame => ({ ...poisoned(100), contact: new Float32Array([1, 0, 3, 777, 1, 1, 0, 0, 2, 1, 3, -1, -1, 1, 2, 0, 3, 0, 2, -1, -1, 0, 0, 0]) });
    // Its live record at the frame's tick, every place a sentinel.
    const live = { ...info, id: 2, tick: 100, pos: { e: S[0], n: S[1], u: S[2] }, footprint: [777, 778] };
    const silentFixture = decodeStationDrone((JSON.parse(readFileSync(new URL('../transport/fixtures/station-drone.json', import.meta.url), 'utf8')) as unknown[])[0]);
    const { header } = cardSession.terrain;
    const stationSession = { ...cardSession, terrain: { header, heights: new Uint16Array(header.cols * header.rows) } };
    const answer = (lens: Lens, curr: Frame, droneInfo: DroneInfo | null, stationInfo: StationDroneInfo | null, id = 2, showFootprint = true) =>
      footprintAnswer({ lens, selection: { kind: 'drone', id }, showFootprint, droneInfo, stationInfo, curr });

    test('its live record, poisoned, reaches neither the card nor the footprint in Picture or Truth', () => {
      const station = { ...silentFixture, id: 2, tick: 100, footprint: [41, 42] };
      for (const lens of ['picture', 'truth'] as const) expect(answer(lens, silentCurr(), live, station)?.footprint).toEqual([41, 42]);
      // The store's own record, so `useStore(footprintAnswer)` sees one identity per answer, and its ring stands where the
      // station holds the drone (`picture_pos`), never at the live record's sentinel position.
      const drawn = answer('picture', silentCurr(), live, station)!;
      expect([drawn === station, isStationRecord(drawn), footprintCenter(drawn, stationSession.terrain).e]).toEqual([true, true, station.picture_pos.e]);
      expect(JSON.stringify(stationCard(station, { coordFormat: 'mgrs' }, stationSession))).not.toMatch(/123456|65432|98765|777/);
    });

    test("the station's answer for a later tick than the frame shown is not drawn (`answersFor`): a seek's preview never shows a later tick's cells (Task 9 review I-1)", () => {
      // The station poller answers for the engine's tick, past a seek's preview; the frame at 100 may draw none from 101.
      const station = { ...silentFixture, id: 2, tick: 100, footprint: [41, 42] };
      expect(answer('picture', silentCurr(), live, { ...station, tick: 101 })).toBeNull();
      // Its positive control: the frame reaches the tick, and draws it.
      expect(answer('picture', { ...silentCurr(), tick: 101 }, live, { ...station, tick: 101 })?.footprint).toEqual([41, 42]);
    });

    test('an answer of the other kind for the same drone and tick rebuilds the footprint: a drone silenced at the tick its live answer was for loses its live footprint at once (D12; Task 9 review m-1)', () => {
      const [one, two] = [{ ...session } as unknown as SessionInfo, { ...session } as unknown as SessionInfo];
      const station = { ...silentFixture, id: 2, tick: 100 };
      // Both pollers answered at tick 100: the same drone and tick, of the other kind each way.
      expect([footprintCurrent(station, live, one, one), footprintCurrent(live, station, one, one)]).toEqual([false, false]);
      // The paused pollers' repeats, of the same kind, rebuild nothing (`sameAnswer`), as before.
      expect([footprintCurrent({ ...station }, station, one, one), footprintCurrent({ ...live }, live, one, one), footprintCurrent(null, null, one, one)]).toEqual([true, true, true]);
      // Another tick, another drone, another session, and the first draw each rebuild.
      expect([
        footprintCurrent({ ...station, tick: 101 }, station, one, one),
        footprintCurrent({ ...live, id: 3 }, live, one, one),
        footprintCurrent(station, station, one, two),
        footprintCurrent(null, undefined, null, one),
      ]).toEqual([false, false, false, false]);
    });

    test('a hidden footprint is drawn for no drone, silent or heard: the showFootprint gate stands', () => {
      const station = { ...silentFixture, id: 2, tick: 100, footprint: [41, 42] };
      expect(answer('picture', silentCurr(), live, station, 2, false)).toBeNull();
      expect(answer('picture', { ...silentCurr(), contact: new Float32Array([2, 0, 3, 777, 1, 1, 0, 0]) }, live, null, 2, false)).toBeNull();
    });

    test("a never-heard drone's card reads no record at all, and it has no footprint (OD28)", () => {
      expect(answer('picture', silentCurr(), { ...live, id: 9 }, null, 9)).toBeNull();
      expect(JSON.stringify(rosterCard(9, stationSession))).not.toMatch(/123456|65432|98765|777/);
    });

    test('a heard drone keeps its live footprint (the named exception, while heard); View as draws none', () => {
      const heardCurr = { ...silentCurr(), contact: new Float32Array([2, 0, 3, 777, 1, 1, 0, 0]) };
      expect(answer('picture', heardCurr, live, null)?.footprint).toEqual([777, 778]);
      expect(answer('view', heardCurr, live, null)).toBeNull();
    });
  });
});

/*
 * The track card's information boundary (design §5; Task 2 review m1): under View as, the card is the viewed drone's own
 * record of the track, through `trackCard`, the one path `TrackPanel` reads. The station's frame holds the drone's own
 * track 5.1 too, every field a sentinel but a fresher age (0.05 s against the drone's 0.5 s), numbered T777 as the log
 * numbers it; its links put D3 on it; its evaluator counts a vehicle held by it. It also holds 3.4, which the drone has
 * confirmed but knows no claim on, and links D3 to it. The log numbers 5.1 as T777, logs custody of T777 and a merge that
 * retired T778 into it; the custodian's query (the selection's poller asks the station's custodian) carries a sentinel NIS
 * and names 5.1 as T777. So a fallback to the station's knowledge where the drone's is older or missing shows (review m-1).
 */
describe('the track card shows only what the lens knows (design §5; Task 2 review m1)', () => {
  const own = { origin: 5, seq: 1 };
  const station = (): Frame => ({
    ...poisoned(100),
    tracks: new Float32Array([
      ...[3, 4, S[0], S[1], S[2], S[0], S[1], S[2], S[0], S[1], 0.05, 1, S[0], S[1]],
      ...[5, 1, S[0], S[1], S[2], S[0], S[1], S[2], S[0], S[1], 0.05, 1, S[0], 777],
      ...[777, 1, ...Array<number>(12).fill(S[1])],
    ]),
    links: new Float32Array([3, 3, 4, 0, 3, 5, 1, 0, 2, 777, 1, 0]),
    vehicles: new Float32Array([S[0], S[1], S[2], S[0], 5, 1]),
  });
  const log: SimEvent[] = [
    { tick: 90, kind: { TrackConfirmed: { track: own, number: 777 } } },
    { tick: 91, kind: { Custody: { drone: 3, track: own, from: null, number: 777 } } },
    { tick: 93, kind: { TrackRenamed: { old: { origin: 778, seq: 2 }, new: own, number: 777, retired: 778 } } },
  ];
  const custodian = { id: 3, tick: 100, record: { nis: S[2] }, numbers: [{ track: own, number: 777 }] } as unknown as DroneInfo;
  const cardSession = { tickHz: 10, scenario: { ground_station: { e: 0, n: 0 } }, terrain };
  // Drone 2's knowledge, and 3.4: confirmed, standing still at (800, 100), claimed by nobody it has heard of.
  const knows: DroneViewResult = { ...result, view: { ...result.view, tracks: [...result.view.tracks, track(3, 4, 800, 0)] } };
  const card = (lens: Lens, id = own, viewResult: DroneViewResult | null = knows, viewDrone: number | null = lens === 'view' ? 2 : null) =>
    trackCard(id, { lens, viewDrone, viewResult, curr: station(), events: log, coordFormat: 'mgrs', info: custodian }, cardSession);
  /** No sentinel, no station number (a T name), no evaluator's vehicle and no custodian's NIS, in any field. */
  const LEAK = /123456|65432|98765|777|778|\bT\d{3}|\bV\d/;

  test("under View as no station value reaches the card: the drone's own estimate, age and claims, by its own identity", () => {
    const c = card('view');
    expect(JSON.stringify(c)).not.toMatch(LEAK);
    expect([c.source, c.found, c.name, c.fresh]).toEqual(['own', true, 'D5·#1', 'measured 0.5 s ago']);
    // Its own claims, not the station's links (D3); its own copy of the intent (5.1 is not HIGH there; 2.7 is).
    expect(c.summary).toBe("In D2's record, claimed by D2. Last measured 0.5 s ago, moving E at 10 m/s.");
    expect(c.facts.map((f) => [f.label, f.value])).toEqual([
      ['Position', 'E 1000 m N 100 m'],
      ['Speed', '10 m/s · 090° grid'],
      ['Claimed by', 'D2'],
      ['Uncertainty', '8 × 8 m (2σ)'],
      ['Last measured', '0.5 s ago'],
      ['From GS', '1.0 km · 084° grid'],
    ]);
    expect([c.chips, c.history, c.identity, c.highLine]).toEqual([[], null, null, null]);
    expect(c.glyph).toEqual({ cell: trackCell({ held: true, high: false, mark: false }), age: 0.5 });
    // The track its copy of the intent holds HIGH, claimed by a teammate it has heard of, which the station holds by no link:
    // its symbol is held and HIGH by the drone's own knowledge.
    const high = card('view', { origin: 2, seq: 7 });
    expect([high.chips, high.summary]).toEqual([[{ text: 'HIGH', tone: 'neutral' }], "In D2's record, claimed by D9. Last measured 0.5 s ago, stationary."]);
    expect(high.glyph).toEqual({ cell: trackCell({ held: true, high: true, mark: false }), age: 0.5 });
    expect(JSON.stringify(high)).not.toMatch(LEAK);
    // A track it knows no claim on, though the station links D3 to it and its estimate there is fresher: unclaimed, at its
    // own place and age, its symbol unheld (review m-1).
    const lone = card('view', { origin: 3, seq: 4 });
    expect(JSON.stringify(lone)).not.toMatch(LEAK);
    expect([lone.name, lone.summary, lone.glyph]).toEqual(['D3·#4', "In D2's record, unclaimed. Last measured 0.5 s ago, stationary.", { cell: trackCell({ held: false, high: false, mark: true }), age: 0.5 }]);
    expect(lone.facts.map((f) => [f.label, f.value]).slice(0, 3)).toEqual([
      ['Position', 'E 800 m N 100 m'],
      ['Speed', '0 m/s'],
      ['Claimed by', 'none it knows of'],
    ]);
  });

  test("under View as a track the drone does not hold is not in its picture; before its query, or with another drone's, it asks", () => {
    // 777.1 is the station's, not the drone's.
    const absent = card('view', { origin: 777, seq: 1 });
    expect([absent.found, absent.name, absent.summary, absent.facts]).toEqual([false, 'D777·#1', "Not in D2's picture at the time shown.", []]);
    expect(JSON.stringify({ ...absent, name: '' })).not.toMatch(LEAK);
    for (const c of [card('view', own, null), card('view', own, { ...result, view: { ...result.view, id: 7 } })]) {
      expect([c.found, c.fresh, c.summary]).toEqual([false, 'asking…', null]);
      expect(JSON.stringify(c)).not.toMatch(LEAK);
    }
  });

  test("the View-as check is not vacuous: in Picture and Truth the station's knowledge reaches the card", () => {
    for (const lens of ['picture', 'truth'] as const) {
      const c = card(lens);
      expect([c.source, c.name]).toEqual(['station', 'T777']);
      expect(c.summary).toMatch(/^Held since T\+00:09, now by D3, 1 of its 123456\.75 slots\. /);
      expect(c.facts.find((f) => f.label === 'Filter')?.value).toBe('NIS 98765.3 at D3 · 95 % bound 5.99');
      expect(c.identity).toEqual([{ tick: 93, text: 'T778 merged in' }]);
    }
    expect(card('truth').facts.find((f) => f.label === 'Evaluator')?.value).toBe('V1');
  });
});

/**
 * The notices' boundary (the final review's m-1): a toast names a track as `noticeTrackName` says, by the station's number in
 * the operator's lenses and by its own identity alone under View as. The station's log numbers the drone's own track 5.1 T777.
 */
describe('a notice names a track as the lens does (final review m-1)', () => {
  const log: SimEvent[] = [{ tick: 90, kind: { TrackConfirmed: { track: { origin: 5, seq: 1 }, number: 777 } } }];
  const name = (lens: Lens) => noticeTrackName({ lens, events: log, curr: poisoned(100) }, { origin: 5, seq: 1 });

  test('under View as by its own identity, never the station number; in Picture and Truth by the number (the positive control)', () => {
    expect(name('view')).toBe('D5·#1');
    expect(name('view')).not.toMatch(/777|\bT\d{3}/);
    expect([name('picture'), name('truth')]).toEqual(['T777', 'T777']);
  });
});

describe('Picture draws drones from the station alone (M2 §9, §10; departure 5 retired)', () => {
  const rowsOf = (c: FrameCache) => JSON.stringify(droneModel(c, [], 100, 10));
  const allCustody = (f: Frame) => ({ ...f, drones: f.drones.map((v, i) => (i % DRONE_STRIDE === DRONE.activity ? ACTIVITY_CODE.Custody : v)) });

  test('poisoned drone truth reaches no symbol state or list row; Picture keeps no drone layer', () => {
    const base = show('picture', null, null);
    const poisonedTruth = show('picture', null, null, undefined, allCustody);
    expect(base.c.droneCount).toBe(0);
    expect(rowsOf(poisonedTruth.c)).toEqual(rowsOf(base.c));
    expect([...poisonedTruth.c.contact.subarray(0, 21)]).toEqual([...base.c.contact.subarray(0, 21)]);
    // The symbol layer's state reads are CONTACT's: the drone layer, sentinel activity in one frame and custody in the
    // other, changes none of them (a reader of `c.drones`' activity would read 98765.25 in one and 3 in the other).
    const state = (c: FrameCache) => [0, 1, 2].map((i) => [rowActivity(c, i), rowSilent(c, i), rowGroup(c, i)]);
    expect(state(poisonedTruth.c)).toEqual(state(base.c));
  });

  test("each fleet row's state is its CONTACT row's; Truth keeps the drone layer for its ghosts (a positive control)", () => {
    const { c } = show('picture', null, null);
    expect([rowActivity(c, 0), rowActivity(c, 1), rowSilent(c, 2), rowGroup(c, 2)]).toEqual([3, 2, true, 3]);
    expect(show('truth', null, null).c.droneCount).toBe(3);
  });

  test('under View as the frame holds one heard row: the viewed drone, its own activity', () => {
    const { c } = show('view', result);
    expect([c.contactCount, ...c.contact.subarray(0, CONTACT_STRIDE)]).toEqual([1, result.view.id, 0, ACTIVITY_CODE[result.view.activity], -1, -1, 0, 0, 0]);
    expect(c.droneCount).toBe(0);
  });

  test("the climb follows the lens (heal console design, items 1 to 3): under View as the row's is the viewed drone's own, whatever the station reads; in Picture the station's, whatever the drone knows", () => {
    const own = (climb: { tick: number; rank: number; heard: number } | null, relay: boolean): DroneViewResult => ({ ...result, view: { ...result.view, climb, relay, teammates: 2 } });
    const climbOf = (lens: Lens, view: DroneViewResult, station: number) => {
      const c = newFrameCache();
      // The station's reading of the viewed drone, in the frame's own CONTACT row for it.
      const frame = (tick: number): Frame => {
        const f = poisoned(tick);
        const contact = Float32Array.from(f.contact);
        for (let o = 0; o < contact.length; o += CONTACT_STRIDE) if (contact[o + CONTACT.id] === view.view.id) contact[o + CONTACT.climb] = station;
        return { ...f, contact };
      };
      displayFrame(c, newFocus(), viewLayers(), { prev: frame(99), curr: frame(100), selection: { kind: 'drone', id: view.view.id }, lens, viewResult: view, layers: LAYER_DEFAULTS }, 0.5, session);
      const row = Array.from({ length: c.contactCount }, (_, i) => i).find((i) => c.contact[i * CONTACT_STRIDE + CONTACT.id] === view.view.id)!;
      return rowClimb(c, row);
    };
    const climbed = { tick: 60, rank: 0, heard: 3 };
    // View as: its own state alone. The station reading it as the relay shows nothing while the drone knows no climb.
    expect([climbOf('view', own(null, false), CLIMB_CODE.relay), climbOf('view', own(climbed, false), CLIMB_CODE.none), climbOf('view', own(climbed, true), CLIMB_CODE.none)]).toEqual([CLIMB_CODE.none, CLIMB_CODE.climbed, CLIMB_CODE.relay]);
    // Picture and Truth: the station's reading alone. The drone knowing itself the relay shows nothing the station has not heard.
    for (const lens of ['picture', 'truth'] as const) {
      expect([climbOf(lens, own(climbed, true), CLIMB_CODE.none), climbOf(lens, own(null, false), CLIMB_CODE.climbed), climbOf(lens, own(null, false), CLIMB_CODE.relay)], lens).toEqual([CLIMB_CODE.none, CLIMB_CODE.climbed, CLIMB_CODE.relay]);
    }
  });

  test("a lens switch on one display frame leaves no station row or mesh under View as; the first frame back holds them again", () => {
    const c = newFrameCache();
    const fill = (lens: Lens) =>
      displayFrame(c, newFocus(), viewLayers(), { prev: poisoned(99), curr: poisoned(100), selection: { kind: 'drone', id: 2 }, lens, viewResult: result, layers: LAYER_DEFAULTS }, 0.5, session);
    const read = () => [c.contactCount, ...c.contact.subarray(0, c.contactCount * CONTACT_STRIDE), ...c.mesh];
    fill('picture');
    const picture = read();
    expect(picture).toEqual([3, 1, 0, 3, 777, 1, 1, 0, 0, 2, 0, 2, -1, -1, 0, 0, 0, 3, 1, 3, -1, -1, 1, 3, 0, 2, 3, 1, 42, 2]);
    fill('view');
    expect(read()).toEqual([1, 2, 0, 3, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0]);
    fill('picture');
    expect(read()).toEqual(picture);
  });

  test("the silent tone and badge follow the lens the frame was filled for (M2a Task 6): the station's silent D3 is drawn silent in Picture and Truth; viewed as itself, it is the frame's one heard row, drawn heard", () => {
    const viewed: DroneViewResult = { ...result, view: { ...result.view, id: 3 } };
    const drawn = (lens: Lens) => {
      const { c } = show(lens, lens === 'view' ? viewed : null, lens === 'view' ? { kind: 'drone', id: 3 } : null);
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, newFocus());
      const out: number[][] = [];
      for (let i = 0; i < marks.count; i++) if (marks.kind[i] === MARK.drone) out.push([marks.a[i], marks.b[i], marks.cell[i]]);
      return out;
    };
    // The positive control: D3 silent in the station's CONTACT, last heard in custody, alone in its group.
    for (const lens of ['picture', 'truth'] as const) expect(drawn(lens).find(([id]) => id === 3), lens).toEqual([3, DRONE_SILENT, droneCell('custody', true)]);
    // Under View as: its own activity (custody), heard, no flag, no badge.
    expect(drawn('view')).toEqual([[3, 0, droneCell('custody')]]);
  });

  // D1 and D2 silent too, in D3's group, which all three now take from D1, their lowest id: labeled 1, three drones, so a
  // label read as the size (or the size as the label) reads wrong. A silent row's slot is blanked, as the engine blanks it.
  const threeOut = (f: Frame): Frame => {
    const contact = f.contact.slice();
    for (const row of [0, 1, 2]) {
      contact[row * CONTACT_STRIDE + CONTACT.contact] = 1;
      contact[row * CONTACT_STRIDE + CONTACT.group] = 1;
    }
    contact[CONTACT.heldOrigin] = -1;
    contact[CONTACT.heldSeq] = -1;
    return { ...f, contact };
  };

  test("the out-of-contact groups follow the lens the frame was filled for (M2a Task 7): the station's silent D1, D2 and D3, one group, are gathered and anchored in Picture and Truth; none on a View-as frame, filled into the same buffers, and gathered again on the way back", () => {
    const c = newFrameCache();
    const groupsOf = (lens: Lens) => {
      displayFrame(c, newFocus(), viewLayers(), { prev: threeOut(poisoned(99)), curr: threeOut(poisoned(100)), selection: null, lens, viewResult: result, layers: LAYER_DEFAULTS }, 0.5, session);
      c.lens = lens;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, newFocus());
      const anchors: number[][] = [];
      for (let i = 0; i < marks.count; i++) if (marks.kind[i] === MARK.group) anchors.push([marks.a[i], marks.b[i], marks.value[i]]);
      // What the outline layer draws from the same frame (`GroupOutlines`, through `outlinesInto`).
      const n = outlinesInto(new Float32Array(6 * 128), new Float32Array(6 * 128), { full: 0, dim: 0, cut: 0 }, c, newFocus(), { mpp: 1, azimuth: 0 }, newOutlineScratch(8));
      return { groups: c.groups, labels: [...c.groupLabel.subarray(0, c.groups)], rows: [...c.rowGroupIndex.subarray(0, c.fleetCount)], anchors, outlined: n.full + n.dim > 0 };
    };
    // The positive control: one group of three, labeled 1, its newest heartbeat the least of its rows' ages (D2's sentinel),
    // anchored and outlined.
    const operator = { groups: 1, labels: [1], rows: [0, 0, 0], anchors: [[1, 3, S[1]]], outlined: true };
    expect(groupsOf('picture')).toEqual(operator);
    expect(groupsOf('truth')).toEqual(operator);
    // The View-as frame holds one heard row: no group, no outline drawn, no `n OUT` anchor.
    expect(groupsOf('view')).toEqual({ groups: 0, labels: [], rows: [-1], anchors: [], outlined: false });
    expect(groupsOf('picture')).toEqual(operator);
  });

  /**
   * What the outline layer draws from one frame of the three-drone group in `lens`, the Comms layer on or off, the camera in
   * `mode` (`GroupOutlines`' frame loop, through `shownOutlinesInto`): the groups, their labels and `n OUT` anchors, the
   * segments counted (and refused), and whether either sentinel-filled buffer was written at all.
   */
  function outlineDrawer() {
    const c = newFrameCache();
    const full = new Float32Array(6 * 128);
    const dim = new Float32Array(6 * 128);
    return (lens: Lens, comms: boolean, mode: ViewMode = 'map', polar = TOP_DOWN) => {
      const layers = { ...LAYER_DEFAULTS, comms };
      driveFrame(c, newFocus(), viewLayers(), { prev: threeOut(poisoned(99)), curr: threeOut(poisoned(100)), prevAt: 0, currAt: 100, selection: null, lens, viewDrone: lens === 'view' ? 2 : null, viewResult: result, layers }, 150, session);
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, newFocus());
      const anchors: number[][] = [];
      for (let i = 0; i < marks.count; i++) if (marks.kind[i] === MARK.group) anchors.push([marks.a[i], marks.b[i], marks.value[i]]);
      // Sentinel-filled buffers: a gated frame writes none of them, so nothing is computed.
      full.fill(-1);
      dim.fill(-1);
      // A count the gate must clear, as a frame before it would have left it.
      const n = shownOutlinesInto(full, dim, { full: 7, dim: 7, cut: 7 }, c, newFocus(), { mpp: 1, azimuth: 0, mode, polar }, newOutlineScratch(8), layers);
      const written = full.some((v) => v !== -1) || dim.some((v) => v !== -1);
      return { groups: c.groups, labels: [...c.groupLabel.subarray(0, c.groups)], anchors, segments: n.full + n.dim, cut: n.cut, written };
    };
  }

  test("in Truth the outlines give way to the true links while the Comms layer is on (M2a Task 11, the design-lead's ruling (c)): no outline segment, nothing else of the groups changed; Truth with Comms off, Picture and View as as they were", () => {
    const drawn = outlineDrawer();
    // The positive controls: the group, its label and its outline, in Picture whatever the Comms layer, and in Truth with it off.
    const outlined = drawn('picture', false);
    expect(outlined.segments).toBeGreaterThan(0);
    expect([outlined.groups, outlined.labels, outlined.anchors, outlined.written]).toEqual([1, [1], [[1, 3, S[1]]], true]);
    expect(drawn('picture', true)).toEqual(outlined);
    expect(drawn('truth', false)).toEqual(outlined);
    // Truth with the Comms layer on: no outline segment and none written; the group and its `n OUT` anchor as they were.
    expect(drawn('truth', true)).toEqual({ ...outlined, segments: 0, cut: 0, written: false });
    // Under View as there is no group to outline, the layer on or off.
    for (const comms of [false, true]) expect(drawn('view', comms)).toEqual({ groups: 0, labels: [], anchors: [], segments: 0, cut: 0, written: false });
    // And back: Truth with the layer off outlines the group again.
    expect(drawn('truth', false)).toEqual(outlined);
  });

  test("in perspective, 3D and every switch between the modes, no out-of-contact outline is computed or written, in any lens: the ground discs would cross members' frames and leave their badges outside (the controller's ruling on Task 13 review I-2, design batch Q4); the groups, their `n OUT` anchors and labels stay; back on the map the outline returns", () => {
    const drawn = outlineDrawer();
    const outlined = drawn('picture', false);
    expect([outlined.segments > 0, outlined.written]).toEqual([true, true]);
    // The view's mode is '3d' in 3D and while a switch runs (`view.mode`: the camera drawing is the perspective one).
    for (const [lens, comms] of [
      ['picture', false],
      ['picture', true],
      ['truth', false],
    ] as const) {
      expect(drawn(lens, comms, '3d'), `${lens}${comms ? ', Comms on' : ''}`).toEqual({ ...outlined, segments: 0, cut: 0, written: false });
    }
    expect(drawn('truth', false)).toEqual(outlined);
  });

  test("on the map, only straight down: tilted by just over `TOP_DOWN_MAX_POLAR`, or to the map's 30°, no outline is computed or written; untilted as the rig rests (`TOP_DOWN`, its float noise under it, a drag's floor) it draws (the controller's ruling on Task 13 review I-2, design batch Q4)", () => {
    const drawn = outlineDrawer();
    const outlined = drawn('picture', false, 'map', TOP_DOWN);
    expect([outlined.segments > 0, outlined.written]).toEqual([true, true]);
    // At rest untilted: the rig's `TOP_DOWN`, as read back through the controls (1.4e-12 rad under it), and the floor a drag
    // back meets (1e-6).
    for (const polar of [TOP_DOWN, TOP_DOWN - 1.4e-12, 1e-6, TOP_DOWN_MAX_POLAR]) expect(drawn('picture', false, 'map', polar), `polar ${polar}`).toEqual(outlined);
    const hidden = { ...outlined, segments: 0, cut: 0, written: false };
    for (const polar of [TOP_DOWN_MAX_POLAR + 1e-12, 0.007, MAP_MAX_TILT]) {
      expect(drawn('picture', false, 'map', polar), `polar ${polar}`).toEqual(hidden);
      expect(drawn('truth', false, 'map', polar), `Truth, polar ${polar}`).toEqual(hidden);
    }
    // 3D hides them whatever the polar angle reads.
    expect(drawn('picture', false, '3d', TOP_DOWN)).toEqual(hidden);
    expect(drawn('picture', false, 'map', TOP_DOWN)).toEqual(outlined);
    // The margin is float noise's, not a tilt: under a millionth of a degree.
    expect(TOP_DOWN_MAX_POLAR - TOP_DOWN).toBeLessThan(1e-8);
  });

  test("the layer draws by one gate, `outlineState`, the one the Layers legend's row words (Task 16): it draws exactly where the gate says `drawn`, in every lens, Comms setting, mode and tilt", () => {
    const drawn = outlineDrawer();
    for (const lens of ['picture', 'truth'] as const) {
      for (const comms of [false, true]) {
        for (const [mode, polar] of [
          ['map', TOP_DOWN],
          ['map', TOP_DOWN_MAX_POLAR + 1e-12],
          ['map', MAP_MAX_TILT],
          ['3d', TOP_DOWN],
        ] as const) {
          const state = outlineState(mode, polar, lens, comms);
          expect(drawn(lens, comms, mode, polar).segments > 0, `${lens} comms ${comms} ${mode} ${polar}: ${state}`).toBe(state === 'drawn');
        }
      }
    }
  });
});

describe('the true links stay in Truth (M2 §10, D1)', () => {
  test('Picture and View as hold none, whatever the frame carries; Truth with the Comms layer on holds them', () => {
    expect(show('picture', null, null).c.radioLinks.length).toBe(0);
    expect(show('view', result).c.radioLinks.length).toBe(0);
    expect(leaks(show('truth', null, null, undefined, undefined, true).c.radioLinks, 5)).toEqual([S[0], S[1]]);
    expect(show('truth', null, null, undefined, undefined, false).c.radioLinks.length).toBe(0);
    // The layer on changes neither: the true links follow the lens the frame is filled for, not the toggle alone.
    expect(show('picture', null, null, undefined, undefined, true).c.radioLinks.length).toBe(0);
    expect(show('view', result, undefined, undefined, undefined, true).c.radioLinks.length).toBe(0);
  });

  test("Truth holds the newer frame's rows, never interpolated: the older frame's are another link's (review nit)", () => {
    // Ticks 99 and 100 carry different rows: drone 1 to 2 two-way at 99, one-way at 100.
    const byTick = (f: Frame): Frame => ({ ...f, radioLinks: new Float32Array([1, 2, S[0], S[1], f.tick === 100 ? 1 : 3]) });
    expect([...show('truth', null, null, undefined, byTick, true).c.radioLinks]).toEqual([1, 2, S[0], S[1], 1]);
  });
});

describe('the coverage wash (spec §7.3)', () => {
  test('is full within 5 s of an observation, fades to nothing at 120 s, and never observed is nothing', () => {
    expect([coverageFreshness(0), coverageFreshness(5)]).toEqual([1, 1]);
    expect(coverageFreshness(62.5)).toBeCloseTo(0.5, 9);
    expect([coverageFreshness(120), coverageFreshness(4000), coverageFreshness(65535)]).toEqual([0, 0, 0]);
  });
});


test('M2b selects station-known links in Picture and never exchanges them with true links', () => {
  const withRadio = (frame: Frame): Frame => ({ ...frame, radio: { tick: frame.tick, grid: { cols: 2, rows: 2, cell_m: 500 }, raised: [1], nodes: [], links: [0, 1, 8, 16, 7] } });
  expect([...show('picture', null, null, undefined, withRadio, true).c.radioLinks]).toEqual([0, 1, 8, 16, 7]);
  expect(show('picture', null, null, undefined, withRadio, false).c.radioLinks.length).toBe(0);
  expect(show('view', result, null, undefined, withRadio, true).c.radioLinks.length).toBe(0);
  expect(leaks(show('truth', null, null, undefined, withRadio, true).c.radioLinks, 5)).toEqual([S[0], S[1]]);
});
