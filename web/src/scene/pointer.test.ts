import type * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { TOP_DOWN, frameStage, placeMap, stageCameras } from './cameraMath';
import { STAMP_LENGTH, newStamp, restamp } from './pointer';

const [WIDTH, HEIGHT] = [1552, 744];

describe('the ground under the pointer is sampled only when the pointer or the view moves (pre-flight L7)', () => {
  const setup = () => {
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeMap(ortho, { target: [5000, 700, -4000], distance: 1, polar: TOP_DOWN, azimuth: 0 }, 10);
    return { ortho, persp, at: { x: 400, y: 300, on: true }, stamp: newStamp() };
  };

  test('a fresh stamp differs from any view; the same view again is no change', () => {
    const { ortho, at, stamp } = setup();
    expect(stamp.length).toBe(STAMP_LENGTH);
    expect(restamp(stamp, at, ortho, WIDTH, HEIGHT)).toBe(true);
    expect(restamp(stamp, at, ortho, WIDTH, HEIGHT)).toBe(false);
    expect(restamp(stamp, at, ortho, WIDTH, HEIGHT)).toBe(false);
  });

  test('the pointer moving, or leaving the map, is a change, once', () => {
    const { ortho, at, stamp } = setup();
    restamp(stamp, at, ortho, WIDTH, HEIGHT);
    at.x += 1;
    expect([restamp(stamp, at, ortho, WIDTH, HEIGHT), restamp(stamp, at, ortho, WIDTH, HEIGHT)]).toEqual([true, false]);
    at.y -= 0.5;
    expect([restamp(stamp, at, ortho, WIDTH, HEIGHT), restamp(stamp, at, ortho, WIDTH, HEIGHT)]).toEqual([true, false]);
    at.on = false;
    expect([restamp(stamp, at, ortho, WIDTH, HEIGHT), restamp(stamp, at, ortho, WIDTH, HEIGHT)]).toEqual([true, false]);
  });

  test('a pan, a zoom, a turn, a resize or the other camera is a change, once', () => {
    const { ortho, persp, at, stamp } = setup();
    restamp(stamp, at, ortho, WIDTH, HEIGHT);
    const once = (camera: THREE.Camera = ortho, width = WIDTH) => [restamp(stamp, at, camera, width, HEIGHT), restamp(stamp, at, camera, width, HEIGHT)];
    placeMap(ortho, { target: [5010, 700, -4000], distance: 1, polar: TOP_DOWN, azimuth: 0 }, 10);
    expect(once()).toEqual([true, false]);
    placeMap(ortho, { target: [5010, 700, -4000], distance: 1, polar: TOP_DOWN, azimuth: 0 }, 5);
    expect(once()).toEqual([true, false]);
    placeMap(ortho, { target: [5010, 700, -4000], distance: 1, polar: TOP_DOWN, azimuth: 0.3 }, 5);
    expect(once()).toEqual([true, false]);
    expect(once(ortho, WIDTH - 1)).toEqual([true, false]);
    expect(once(persp, WIDTH - 1)).toEqual([true, false]);
  });
});
