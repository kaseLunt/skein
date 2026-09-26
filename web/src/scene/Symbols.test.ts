import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import { type FrameCache, MAX_DRONES, MAX_TRACKS, newFrameCache } from './frameCache';
import { MARK, MAX_MARKS, marks } from './marks';
import { SYMBOL_CAPACITY, newSymbolScratch, writeSymbols } from './Symbols';
import { cellOf } from './symbolGeometry';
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

const count = (kind: number) => Array.from(marks.kind.subarray(0, marks.count)).filter((k) => k === kind).length;

describe('writeSymbols', () => {
  test('the buffer holds the worst case: the station, every drone with its foot, every track and a selection', () => {
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(true), 800, 600);
    writeSymbols(w, fullFrame(), newSymbolScratch(), { x: 0, y: 0, z: 0 }, { kind: 'drone', id: MAX_DRONES });
    expect(SYMBOL_CAPACITY).toBe(1 + MAX_DRONES + MAX_TRACKS + MAX_DRONES + 2);
    expect(w.finish()).toBe(SYMBOL_CAPACITY);
    // Every drone is drawn and pickable, the last put ones included.
    expect([count(MARK.station), count(MARK.track), count(MARK.drone)]).toEqual([1, MAX_TRACKS, MAX_DRONES]);
    expect(marks.count).toBeLessThanOrEqual(MAX_MARKS);
    expect(w.cell.getX(SYMBOL_CAPACITY - 1)).toBe(cellOf('selection'));
  });

  test('draws no foot where the stalk is too short on screen: looking straight down it has no length', () => {
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, fullFrame(), newSymbolScratch(), { x: 0, y: 0, z: 0 }, null);
    expect(w.finish()).toBe(1 + MAX_TRACKS + MAX_DRONES);
    for (let i = 0; i < w.count; i++) expect(w.cell.getX(i)).not.toBe(cellOf('foot'));
  });
});
