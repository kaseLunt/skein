import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { Selection } from '../state/store';
import { newFocus, updateFocus } from './focus';
import { type FrameCache, MAX_DRONES, MAX_TRACKS, newFrameCache } from './frameCache';
import { MARK, MAX_MARKS, TRACK_HELD, TRACK_HIGH, marks } from './marks';
import { DIM } from './palette';
import { SYMBOL_CAPACITY, newSymbolScratch, writeSymbols } from './Symbols';
import { cellOf, droneCell, trackCell } from './symbolGeometry';
import { SymbolWriter } from './symbolWriter';

/** A display frame at its maxima: every drone 500 m above the ground, every track, custody on each. */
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
  test('the buffer holds the worst case: the station, every drone with its foot, every track and a selection', () => {
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(true), 800, 600);
    const c = fullFrame();
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, { kind: 'drone', id: MAX_DRONES }));
    expect(SYMBOL_CAPACITY).toBe(1 + MAX_DRONES + MAX_TRACKS + MAX_DRONES + 2);
    expect(w.finish()).toBe(SYMBOL_CAPACITY);
    // Every drone is drawn and pickable, the last put ones included.
    expect([count(MARK.station), count(MARK.track), count(MARK.drone)]).toEqual([1, MAX_TRACKS, MAX_DRONES]);
    expect(marks.count).toBeLessThanOrEqual(MAX_MARKS);
    expect(w.cell.getX(SYMBOL_CAPACITY - 1)).toBe(cellOf('selection'));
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
    const d1 = at(MARK.drone, 1);
    const d2 = at(MARK.drone, 2);
    expect([marks.state[d1], marks.value[d1], marks.cell[d1]]).toEqual([3, 310, droneCell('custody')]);
    expect([marks.state[d2], marks.value[d2], marks.cell[d2]]).toEqual([2, 309, droneCell('search')]);
    expect(marks.cell[at(MARK.station, 0)]).toBe(cellOf('ground-station'));
  });

  test('draws no foot where the stalk is too short on screen: looking straight down it has no length', () => {
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    const c = fullFrame();
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, null));
    expect(w.finish()).toBe(1 + MAX_TRACKS + MAX_DRONES);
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
    }
    // Drone 1 holds track 1.1, drone 2 hands it over; drone 3 holds track 1.2.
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
        const name = kind === MARK.station ? 'station' : kind === MARK.drone ? `D${marks.a[i]}` : `T${marks.a[i]}.${marks.b[i]}`;
        out[name] = w.alpha.getX(i);
      }
      return out;
    };
    // The alpha attribute holds 32-bit floats.
    const dim = Math.fround(DIM);
    expect(alphas(null)).toEqual({ station: 1, 'T1.1': 1, 'T1.2': 1, D1: 1, D2: 1, D3: 1 });
    expect(alphas({ kind: 'drone', id: 1 })).toEqual({ station: dim, 'T1.1': 1, 'T1.2': dim, D1: 1, D2: dim, D3: dim });
    // A selected track: every drone linked to it, the one handing over included.
    expect(alphas({ kind: 'track', origin: 1, seq: 1 })).toEqual({ station: dim, 'T1.1': 1, 'T1.2': dim, D1: 1, D2: 1, D3: dim });
  });
});
