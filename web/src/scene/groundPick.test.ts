import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { MAP_MAX_TILT, TILT_3D, TOP_DOWN, frameStage, placeCamera, placeMap, stageCameras } from './cameraMath';
import { groundAt, screenOf } from './groundPick';

const [WIDTH, HEIGHT] = [1280, 700];

/** A hillside: the ground rises 0.3 m per metre east from 600 m, the way the ground under a click is rarely level. */
const slope = (e: number) => 600 + 0.3 * (e - 4000);

describe('the ground under the pointer (drawing a watch area)', () => {
  test('on the straight-down map it is a direct unproject: the height of the ground moves it by centimetres', () => {
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeMap(ortho, { target: [5000, 700, -4000], distance: 1, polar: TOP_DOWN, azimuth: 0.4 }, 10);
    const p = groundAt(ortho, 640 + 30, 350 - 20, WIDTH, HEIGHT, (e) => slope(e))!;
    // 30 px right and 20 px up of the centre at 10 m per px: 360.6 m from the focus.
    expect(Math.hypot(p.e - 5000, p.n - 4000)).toBeCloseTo(Math.hypot(300, 200), 1);
    // The pixel's unprojection at any depth: the ground's height does not move it (the map looks
    // down 1e-4 rad off vertical, so hundreds of metres of height move it by centimetres, far under
    // the 10 m a pixel covers).
    const direct = new THREE.Vector3((670 / WIDTH) * 2 - 1, 1 - (330 / HEIGHT) * 2, 0).unproject(ortho);
    expect(Math.abs(p.e - direct.x)).toBeLessThan(0.2);
    expect(Math.abs(p.n + direct.z)).toBeLessThan(0.2);
    const level = groundAt(ortho, 670, 330, WIDTH, HEIGHT, () => 100)!;
    expect(Math.abs(level.e - p.e)).toBeLessThan(0.2);
    expect(Math.abs(level.n - p.n)).toBeLessThan(0.2);
    // And back: the point stands under the pixel clicked.
    const [x, y] = screenOf(ortho, p.e, p.n, slope(p.e), WIDTH, HEIGHT);
    expect(x).toBeCloseTo(670, 3);
    expect(y).toBeCloseTo(330, 3);
  });

  test('tilted, or in perspective, the view ray meets the ground itself: the point drawn is under the pixel clicked', () => {
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    const cameras: [string, THREE.Camera][] = [];
    placeMap(ortho, { target: [5000, 700, -4000], distance: 1, polar: MAP_MAX_TILT, azimuth: 0 }, 10);
    cameras.push(['map tilted 30°', ortho]);
    placeCamera(persp, { target: [5000, 700, -4000], distance: 9000, polar: TILT_3D, azimuth: 0.4 });
    cameras.push(['3D', persp]);
    for (const [name, camera] of cameras) {
      for (const [x, y] of [
        [640, 350],
        [300, 500],
        [900, 200],
      ]) {
        const p = groundAt(camera, x, y, WIDTH, HEIGHT, (e) => slope(e));
        expect(p, name).not.toBeNull();
        const [sx, sy] = screenOf(camera, p!.e, p!.n, slope(p!.e), WIDTH, HEIGHT);
        expect(Math.abs(sx - x), `${name} x at ${x}, ${y}`).toBeLessThan(0.5);
        expect(Math.abs(sy - y), `${name} y at ${x}, ${y}`).toBeLessThan(0.5);
      }
    }
  });

  test('a ray above the horizon meets no ground', () => {
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeCamera(persp, { target: [5000, 700, -4000], distance: 9000, polar: Math.PI * 0.48, azimuth: 0 });
    expect(groundAt(persp, 640, 0, WIDTH, HEIGHT, () => 700)).toBeNull();
  });
});
