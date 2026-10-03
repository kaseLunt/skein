import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
import type { Selection } from '../state/store';
import { numberName } from '../ui/trackNames';
import { collectLabels, newLabelState } from '../ui/LabelLayer';
import { newFocus, updateFocus } from './focus';
import { type FrameCache, MAX_DRONES, MAX_TRACKS, MAX_VEHICLES, newFrameCache } from './frameCache';
import { MARK, MAX_MARKS, TRACK_HELD, TRACK_HIGH, marks } from './marks';
import { MAX_NAMED } from '../ui/timelineMath';
import { COLORS, DIM } from './palette';
import { sceneStats } from './sceneStats';
import { SYMBOL_CAPACITY, newSymbolScratch, writeSymbols } from './Symbols';
import { BOX_PX, SYMBOLS, cellOf, droneCell, trackCell } from './symbolGeometry';
import { SymbolWriter } from './symbolWriter';
import { LIFT_M } from './Tracks';

/** A display frame at its maxima: every drone 500 m above the ground, every track, custody on each, every vehicle. */
function fullFrame(): FrameCache {
  const c = newFrameCache();
  c.droneCount = MAX_DRONES;
  c.fleetCount = MAX_DRONES;
  for (let i = 0; i < MAX_DRONES; i++) {
    const o = i * FLEET_STRIDE;
    c.fleet[o + FLEET.id] = i + 1;
    c.fleet[o + FLEET.e] = i;
    c.fleet[o + FLEET.u] = 500;
    c.fleetGround[i] = 0;
    c.drones[i * DRONE_STRIDE + DRONE.activity] = 3;
  }
  c.trackCount = MAX_TRACKS;
  for (let i = 0; i < MAX_TRACKS; i++) {
    const o = i * TRACK_STRIDE;
    c.tracks[o + TRACK.origin] = 1;
    c.tracks[o + TRACK.seq] = i;
    c.tracks[o + TRACK.e] = i;
  }
  c.vehicleCount = MAX_VEHICLES;
  for (let v = 0; v < MAX_VEHICLES; v++) {
    c.vehicles[v * VEHICLE_STRIDE + VEHICLE.e] = v;
    c.vehicles[v * VEHICLE_STRIDE + VEHICLE.holderOrigin] = -1;
  }
  return c;
}

/** An orthographic camera at 1 m per px on an 800 × 600 px stage, looking north (side on) or straight down. */
function camera(sideOn: boolean): THREE.OrthographicCamera {
  const cam = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 5000);
  if (sideOn) cam.position.set(0, 0, 1000);
  else {
    cam.position.set(0, 1000, 0);
    cam.up.set(0, 0, -1);
  }
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

/** The focus a frame of `c` has with `selection`: what its links relate to it. */
function focusOn(c: FrameCache, selection: Selection | null) {
  const f = newFocus();
  updateFocus(f, selection, c.links);
  return f;
}

const count = (kind: number) => Array.from(marks.kind.subarray(0, marks.count)).filter((k) => k === kind).length;

describe('writeSymbols', () => {
  test('heard, silent, deaf and jammed drones keep distinct visible cues in every implemented activity (§9)', () => {
    const tokens = new Map<string, string>();
    for (const [activity, role] of [[0, 'idle'], [2, 'search'], [3, 'custody'], [4, 'handover']] as const) {
      for (const condition of ['heard', 'silent', 'deaf', 'jammed'] as const) {
        const c = newFrameCache();
        c.tick = 200;
        c.droneCount = c.fleetCount = 1;
        c.fleet.set([1, 0, 0, 250, 20]);
        c.fleetAgl[0] = 250;
        c.drones[DRONE.activity] = activity;
        c.contact = new Float32Array([1, condition === 'silent' ? 1 : 0, activity, -1, -1, 0, 0]);
        c.radioNodes = [{ id: 1, noise_dbm: condition === 'jammed' ? -88 : -102, measured_tick: 200,
          window_start_tick: 180, jammed: condition === 'jammed', deaf: condition === 'deaf',
          heard_station: condition === 'deaf' ? 0 : 200, neighbors: [] }];
        const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
        w.begin(camera(false), 800, 600);
        const focus = focusOn(c, null);
        writeSymbols(w, c, newSymbolScratch(), { x: 1000, y: 0, z: 0 }, focus);
        w.finish();
        const mark = Array.from(marks.kind.subarray(0, marks.count)).indexOf(MARK.drone);
        expect(mark).toBeGreaterThanOrEqual(0);
        const symbol = SYMBOLS[marks.cell[mark]];
        const labels = newLabelState((text) => text.length * 7);
        collectLabels(labels, marks, 'near', focus, 1000, 800, 600);
        const label = labels.texts.slice(0, labels.b.count).find((text) => text?.line1 === 'D1');
        expect(label, `${role} ${condition} keeps a label`).toBeDefined();
        // Compare rendered geometry and words, never distinct enum names or atlas indices. Deaf and
        // jammed intentionally share the degraded modifier; their visible DEAF/JAMMED labels separate them.
        const token = JSON.stringify([symbol.shapes, symbol.attention, label!.line2, label!.tone]);
        expect(tokens.get(token), `${role} ${condition} must not repeat another state`).toBeUndefined();
        tokens.set(token, `${role} ${condition}`);
        if (condition === 'silent') expect(label!.line2).toMatch(/^last /);
        if (condition === 'deaf') expect(label!.line2).toMatch(/^DEAF /);
        if (condition === 'jammed') expect(label!.line2).toBe('JAMMED');
      }
    }
    expect(tokens.size).toBe(16);
  });

  test("the buffer holds the worst case: every ghost, the station, every drone with its foot, every track, a selection, a hover and a jump's pulses", () => {
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(true), 800, 600);
    const c = fullFrame();
    c.radioNodes=Array.from({length:MAX_DRONES},(_,i)=>({id:i+1,noise_dbm:-88,measured_tick:10,window_start_tick:0,jammed:true,deaf:false,heard_station:10,neighbors:[]}));
    const jammers=Array.from({length:4},(_,i)=>({id:i,site:{e:i,n:0},pos:{e:i,n:0,u:2},power_w:10,active:true,footprint:[]}));
    const named = Array.from({ length: MAX_NAMED }, (_, i) => i + 1);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, { kind: 'drone', id: MAX_DRONES }), { kind: 'drone', id: 1 }, named, 0,jammers);
    expect(SYMBOL_CAPACITY).toBe(MAX_VEHICLES + 1 + MAX_DRONES + MAX_TRACKS + MAX_DRONES * 2 + 3 + 1 + MAX_NAMED + 4);
    expect(w.finish()).toBe(SYMBOL_CAPACITY);
    // Every drone is drawn and pickable, the last put ones included.
    expect([count(MARK.ghost), count(MARK.station), count(MARK.track), count(MARK.drone)]).toEqual([MAX_VEHICLES, 1, MAX_TRACKS, MAX_DRONES]);
    expect(marks.count).toBe(MAX_MARKS);
    expect(w.cell.getX(SYMBOL_CAPACITY - 1)).toBe(cellOf('selection'));
  });

  test('truth ghosts: hollow and grey at each true vehicle, drawn first, beneath everything', () => {
    const c = newFrameCache();
    c.trackCount = 2;
    for (let i = 0; i < 2; i++) {
      c.tracks[i * TRACK_STRIDE + TRACK.origin] = 1;
      c.tracks[i * TRACK_STRIDE + TRACK.seq] = i + 1;
    }
    // Vehicle 0 is held by track 1.1 under the evaluator's rule; vehicle 1 by none.
    c.vehicleCount = 2;
    c.vehicles.set([100, 200, 30, 0, 1, 1, 400, 250, 35, 0, -1, -1]);
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, null));
    w.finish();
    const truth = new THREE.Color(COLORS.truth);
    for (const v of [0, 1]) {
      expect([marks.kind[v], marks.a[v], w.cell.getX(v), w.alpha.getX(v)]).toEqual([MARK.ghost, v, cellOf('ghost'), 1]);
      [truth.r, truth.g, truth.b].forEach((ch, k) => expect(w.tint.getComponent(v, k)).toBeCloseTo(ch, 6));
    }
    expect([w.anchor.getX(0), w.anchor.getY(0), w.anchor.getZ(0)]).toEqual([100, 30 + LIFT_M, -200]);
    expect(marks.kind[2]).toBe(MARK.station);

    // With a track selected, the ghost of the vehicle it holds stays at full strength; the other dims.
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, { kind: 'track', origin: 1, seq: 1 }));
    w.finish();
    expect([w.alpha.getX(0), w.alpha.getX(1)]).toEqual([1, Math.fround(DIM)]);
    // The mark carries whether the selection relates to it, for its label.
    expect([marks.state[0], marks.state[1]]).toEqual([1, 0]);
  });

  test('no ghost where the display frame holds no vehicles: every lens but Truth', () => {
    const c = newFrameCache();
    c.vehicleCount = 0;
    c.vehicles.set([100, 200, 30, 0, 1, 1]);
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, null));
    w.finish();
    expect(count(MARK.ghost)).toBe(0);
  });

  test("marks carry the labels' data: a track's held and high flags and age, a drone's activity and height above ground", () => {
    const c = newFrameCache();
    c.droneCount = 2;
    c.fleetCount = 2;
    for (let i = 0; i < 2; i++) {
      const o = i * FLEET_STRIDE;
      c.fleet[o + FLEET.id] = i + 1;
      c.fleet[o + FLEET.u] = 400;
      c.fleetGround[i] = 90 + i;
      c.fleetAgl[i] = 310 - i;
    }
    c.drones[DRONE.activity] = 3;
    c.drones[DRONE_STRIDE + DRONE.activity] = 2;
    c.trackCount = 2;
    for (let i = 0; i < 2; i++) {
      const o = i * TRACK_STRIDE;
      c.tracks[o + TRACK.origin] = 1;
      c.tracks[o + TRACK.seq] = i + 1;
      c.tracks[o + TRACK.age] = 3 + 10 * i;
      c.tracks[o + TRACK.high] = i;
      c.tracks[o + TRACK.number] = 39 + i;
    }
    // Drone 1 holds track 1.1.
    c.links = new Float32Array([1, 1, 1, 0]);
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, null));
    w.finish();
    const at = (kind: number, a: number, b = 0) => {
      for (let i = 0; i < marks.count; i++) if (marks.kind[i] === kind && marks.a[i] === a && marks.b[i] === b) return i;
      return -1;
    };
    const t1 = at(MARK.track, 1, 1);
    const t2 = at(MARK.track, 1, 2);
    expect([marks.state[t1], marks.value[t1], marks.cell[t1]]).toEqual([TRACK_HELD, 3, trackCell(true, false, false)]);
    expect([marks.state[t2], marks.value[t2], marks.cell[t2]]).toEqual([TRACK_HIGH, 13, trackCell(false, true, true)]);
    // Each track's station number, which names its label (F38); every other mark carries none.
    expect([marks.num[t1], marks.num[t2]]).toEqual([39, 40]);
    const d1 = at(MARK.drone, 1);
    const d2 = at(MARK.drone, 2);
    expect([marks.state[d1], marks.value[d1], marks.cell[d1]]).toEqual([3, 310, droneCell('custody')]);
    expect([marks.state[d2], marks.value[d2], marks.cell[d2]]).toEqual([2, 309, droneCell('search')]);
    expect(marks.cell[at(MARK.station, 0)]).toBe(cellOf('ground-station'));
    expect([marks.num[d1], marks.num[d2], marks.num[at(MARK.station, 0)]]).toEqual([0, 0, 0]);
  });

  test("a list row's hover rings its entity in the control neutral, and adds nothing to the selection's own ring (R8)", () => {
    const c = fullFrame();
    const s = newSymbolScratch();
    const run = (selection: Selection | null, hover: Selection | null) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0 }, focusOn(c, selection), hover);
      return w;
    };
    const none = run(null, null).finish();
    const w = run(null, { kind: 'drone', id: 7 });
    expect(w.finish()).toBe(none + 1);
    expect([w.cell.getX(none), w.tint.getX(none)]).toEqual([cellOf('selection'), Math.fround(s.control.r)]);
    expect(run({ kind: 'drone', id: 7 }, { kind: 'drone', id: 7 }).finish()).toBe(none + 2);
  });

  test('a drone a jump names pulses once: a friendly ring growing and fading, and none once the pulse is over (F34)', () => {
    const c = fullFrame();
    const s = newSymbolScratch();
    const run = (phase: number, named: number[] = [3, 4]) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0 }, focusOn(c, null), null, named, phase);
      return w;
    };
    const none = run(1).finish();
    const drawn = sceneStats.pulsesDrawn;
    const w = run(0.5);
    expect(w.finish()).toBe(none + 2);
    // Halfway: 1.4 × the symbol's box, at half strength, in the friendly blue; unrecorded in the marks (no pick, no label).
    expect([w.cell.getX(none), w.size.getX(none), w.alpha.getX(none), w.tint.getX(none)]).toEqual([cellOf('selection'), Math.fround(BOX_PX * 1.4), 0.5, Math.fround(s.friendly.r)]);
    expect([w.anchor.getX(none), w.anchor.getY(none)]).toEqual([2, 500]);
    // At its start the ring is the symbol's own size at full strength; every ring drawn is counted, never reset.
    const start = run(0);
    expect([start.size.getX(none), start.alpha.getX(none)]).toEqual([BOX_PX, 1]);
    expect(sceneStats.pulsesDrawn - drawn).toBe(4);
    // A drone the frame does not hold (under View as, any but the viewed one) draws none.
    expect(run(0.5, [3, MAX_DRONES + 5]).finish()).toBe(none + 1);
    expect(run(0.5, []).finish()).toBe(none);
    // Unrecorded, on a frame far from the marks' capacity, where a recorded ring would show (review m3).
    const small = newFrameCache();
    small.droneCount = 2;
    small.fleetCount = 2;
    for (let i = 0; i < 2; i++) small.fleet[i * FLEET_STRIDE + FLEET.id] = i + 1;
    const marked = (phase: number) => {
      const v = new SymbolWriter(SYMBOL_CAPACITY, marks);
      v.begin(camera(false), 800, 600);
      writeSymbols(v, small, s, { x: 0, y: 0, z: 0 }, focusOn(small, null), null, [1, 2], phase);
      return [v.finish(), marks.count];
    };
    const [count1, marks1] = marked(1);
    expect(marked(0.5)).toEqual([count1 + 2, marks1]);
  });

  test('draws no foot where the stalk is too short on screen: looking straight down it has no length', () => {
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    const c = fullFrame();
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, null));
    expect(w.finish()).toBe(MAX_VEHICLES + 1 + MAX_TRACKS + MAX_DRONES);
    for (let i = 0; i < w.count; i++) expect(w.cell.getX(i)).not.toBe(cellOf('foot'));
  });
  test('with a selection, what it does not relate to is drawn at 40 % in the same frame; it and its relations at full strength', () => {
    const c = newFrameCache();
    c.droneCount = 3;
    c.fleetCount = 3;
    for (let i = 0; i < 3; i++) {
      c.fleet[i * FLEET_STRIDE + FLEET.id] = i + 1;
      c.fleet[i * FLEET_STRIDE + FLEET.e] = 100 * i;
      c.fleet[i * FLEET_STRIDE + FLEET.u] = 400;
      c.fleet[i * FLEET_STRIDE + FLEET.n] = 50;
      c.drones[i * DRONE_STRIDE + DRONE.activity] = 3;
    }
    c.trackCount = 2;
    for (let i = 0; i < 2; i++) {
      c.tracks[i * TRACK_STRIDE + TRACK.origin] = 1;
      c.tracks[i * TRACK_STRIDE + TRACK.seq] = i + 1;
      c.tracks[i * TRACK_STRIDE + TRACK.e] = 100 * i;
      c.tracks[i * TRACK_STRIDE + TRACK.number] = 11 + i;
    }
    // Drone 1 holds track 1.1 (T011), drone 2 hands it over; drone 3 holds track 1.2 (T012).
    c.links = new Float32Array([1, 1, 1, 0, 2, 1, 1, 1, 3, 1, 2, 0]);
    /** Each marked symbol's opacity. Looking straight down no foot is drawn, so symbol k is mark k. */
    const alphas = (selection: Selection | null) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, selection));
      w.finish();
      const out: Record<string, number> = {};
      for (let i = 0; i < marks.count; i++) {
        const kind = marks.kind[i];
        const name = kind === MARK.station ? 'station' : kind === MARK.drone ? `D${marks.a[i]}` : numberName(marks.num[i]);
        out[name] = w.alpha.getX(i);
      }
      return out;
    };
    // The alpha attribute holds 32-bit floats.
    const dim = Math.fround(DIM);
    expect(alphas(null)).toEqual({ station: 1, T011: 1, T012: 1, D1: 1, D2: 1, D3: 1 });
    expect(alphas({ kind: 'drone', id: 1 })).toEqual({ station: dim, T011: 1, T012: dim, D1: 1, D2: dim, D3: dim });
    // A selected track: every drone linked to it, the one handing over included.
    expect(alphas({ kind: 'track', origin: 1, seq: 1 })).toEqual({ station: dim, T011: 1, T012: dim, D1: 1, D2: 1, D3: dim });
  });
});
