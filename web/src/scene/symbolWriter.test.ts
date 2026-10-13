import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { MARK, marks } from './marks';
import { BOX_PX } from './symbolGeometry';
import { SymbolWriter } from './symbolWriter';

/** A map camera over the origin, north up, 1 m per px on an 800 × 600 px stage. */
function mapCamera(): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 5000);
  camera.position.set(0, 1000, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

describe('SymbolWriter', () => {
  test('writes each instance and records where each pickable symbol lands on screen', () => {
    const w = new SymbolWriter(8, marks);
    const tint = new THREE.Color(0.25, 0.5, 0.75);
    w.begin(mapCamera(), 800, 600);
    // A drone at e 100, n 50 (three.js x = e, z = −n), 400 m up; a foot with no mark; a track off the stage.
    w.put(100, 400, -50, 3, tint, 1, MARK.drone, 7);
    w.put(100, 0, -50, 5, tint, 0.8, 0);
    w.put(500, 0, 0, 9, tint, 1, MARK.track, 2, 11);
    expect(w.finish()).toBe(3);
    expect([w.anchor.getX(0), w.anchor.getY(0), w.anchor.getZ(0)]).toEqual([100, 400, -50]);
    expect([w.cell.getX(1), w.alpha.getX(1), w.size.getX(1)]).toEqual([5, Math.fround(0.8), BOX_PX]);
    expect([w.tint.getX(2), w.tint.getY(2), w.tint.getZ(2)]).toEqual([0.25, 0.5, 0.75]);
    // Two marks: the foot is not pickable.
    expect(marks.count).toBe(2);
    expect([marks.kind[0], marks.a[0], marks.x[0], marks.y[0], marks.visible[0]]).toEqual([MARK.drone, 7, 500, 250, 1]);
    expect([marks.kind[1], marks.a[1], marks.b[1], marks.visible[1]]).toEqual([MARK.track, 2, 11, 0]);
    expect(marks.x[1]).toBeCloseTo(900, 3);
  });

  test("records each mark's atlas cell and label data: its state code, value and a track's station number", () => {
    const w = new SymbolWriter(4, marks);
    const tint = new THREE.Color();
    w.begin(mapCamera(), 800, 600);
    w.put(100, 400, -50, 1, tint, 1, MARK.drone, 7, 0, 3, 182.5);
    w.put(0, 0, 0, 9, tint, 1, MARK.track, 2, 11, 3, 14.25, 39);
    w.put(0, 0, 0, 12, tint, 1, MARK.station);
    w.finish();
    expect([marks.cell[0], marks.state[0], marks.value[0], marks.num[0]]).toEqual([1, 3, 182.5, 0]);
    expect([marks.cell[1], marks.state[1], marks.value[1], marks.num[1]]).toEqual([9, 3, 14.25, 39]);
    expect([marks.cell[2], marks.state[2], marks.value[2], marks.num[2]]).toEqual([12, 0, 0, 0]);
    // The next frame's mark in that place gets its own number, never the last one's.
    w.begin(mapCamera(), 800, 600);
    w.put(0, 0, 0, 9, tint, 1, MARK.drone, 3);
    w.put(0, 0, 0, 9, tint, 1, MARK.track, 2, 12, 0, 0);
    w.finish();
    expect([marks.num[0], marks.num[1]]).toEqual([0, 0]);
  });

  test('stops at its capacity, starts each frame empty and flags every attribute for upload', () => {
    const w = new SymbolWriter(2, marks);
    const tint = new THREE.Color();
    const versions = () => w.attributes.map((a) => a.version);
    const before = versions();
    w.begin(mapCamera(), 800, 600);
    for (let i = 0; i < 5; i++) w.put(0, 0, 0, 0, tint, 1, MARK.drone, i);
    expect(w.finish()).toBe(2);
    expect(marks.count).toBe(2);
    expect(versions()).toEqual(before.map((v) => v + 1));
    w.begin(mapCamera(), 800, 600);
    expect([w.finish(), marks.count]).toEqual([0, 0]);
  });

  test("tells whether a point stands inside a rect at least `topInset` px below its top, the edge included, and leaves its screen y in `withinY` (Task 12c ruling (1))", () => {
    const w = new SymbolWriter(4, marks);
    w.begin(mapCamera(), 800, 600);
    const rect = (top: number) => ({ left: 0, top, right: 800, bottom: 600 });
    // A drone at e 100, n 50, 400 m up: on screen at y 250.
    expect(w.within(100, 400, -50, rect(0))).toBe(true);
    const y = w.withinY;
    expect(y).toBeCloseTo(250, 9);
    // Exactly the inset below the top counts (inclusive); a hair less does not; with no inset the top alone bounds it.
    expect(w.within(100, 400, -50, rect(y - 29), 29)).toBe(true);
    expect(w.within(100, 400, -50, rect(y - 28.5), 29)).toBe(false);
    expect(w.within(100, 400, -50, rect(y - 28.5))).toBe(true);
    expect(w.within(100, 400, -50, rect(y + 0.5))).toBe(false);
  });

  test('measures a stalk on screen: its full length from the side, nothing from straight above', () => {
    const w = new SymbolWriter(1, marks);
    w.begin(mapCamera(), 800, 600);
    expect(w.screenDistance(100, 400, -50, 100, 0, -50)).toBeCloseTo(0, 6);
    const side = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 5000);
    side.position.set(0, 0, 1000);
    side.lookAt(0, 0, 0);
    side.updateMatrixWorld();
    side.updateProjectionMatrix();
    w.begin(side, 800, 600);
    expect(w.screenDistance(100, 200, 0, 100, 0, 0)).toBeCloseTo(200, 3);
  });
});

test('flags a mark behind a perspective camera, whose projection is mirrored through the centre; the map has none behind (review I-3)', () => {
  const tint = new THREE.Color();
  const camera = new THREE.PerspectiveCamera(45, 800 / 600, 10, 200_000);
  camera.position.set(0, 500, 700);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const w = new SymbolWriter(4, marks);
  w.begin(camera, 800, 600);
  // In front of the camera (north of it, three.js −z), then behind it (south).
  w.put(0, 100, -300, 3, tint, 1, MARK.drone, 1);
  w.put(0, 100, 2000, 3, tint, 1, MARK.drone, 2);
  w.finish();
  expect([marks.behind[0], marks.behind[1], marks.visible[1]]).toEqual([0, 1, 0]);
  w.begin(mapCamera(), 800, 600);
  w.put(0, 100, 2000, 3, tint, 1, MARK.drone, 2);
  w.finish();
  expect(marks.behind[0]).toBe(0);
});
