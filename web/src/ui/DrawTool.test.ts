import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { MAP_HEIGHT_M, TILT_3D, TOP_DOWN, distanceForMpp, frameStage, placeCamera, placeMap, stageCameras } from '../scene/cameraMath';
import { heightAt } from '../scene/coords';
import { groundAt, pickGround, screenOf } from '../scene/groundPick';
import type { TerrainHeader } from '../transport/types';
import { vertexAt } from './DrawTool';
import { drawnVertex } from './intent';

const [WIDTH, HEIGHT] = [1280, 700];

/** Valley of Fire's tile, as the worker passes it to the scene. */
function valley(): { header: TerrainHeader; heights: Uint16Array } {
  const dir = new URL('../../../scenarios/tiles/valley-of-fire/', import.meta.url);
  const header = JSON.parse(readFileSync(new URL('tile.json', dir), 'utf8')) as TerrainHeader;
  const b = readFileSync(new URL(header.heights, dir));
  return { header, heights: new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) };
}

describe('a watch area drawn in 3D (Task 8a)', () => {
  test("a click on steep ground puts the vertex on the ground under the pointer: at 11S QA 2231 3450, where the ground rises 1.4 m per metre away from the camera, the old pick put it 74 m short", () => {
    const { header, heights } = valley();
    const u = heightAt(header, heights, 5120, 5120);
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeCamera(persp, { target: [5120, u, -5120], distance: distanceForMpp(1.926, HEIGHT), polar: TILT_3D, azimuth: 0 });
    persp.updateMatrixWorld();
    for (const [x, y] of [
      [WIDTH / 2, HEIGHT / 2],
      [400, 500],
      [900, 250],
    ]) {
      const v = vertexAt(persp, x, y, WIDTH, HEIGHT, header, heights);
      expect(v, `at ${x}, ${y}`).not.toBeNull();
      // Under the pixel clicked, to the vertex's centimetre (`drawnVertex` rounds it so the engine echoes it exactly).
      const [sx, sy] = screenOf(persp, v!.e, v!.n, heightAt(header, heights, v!.e, v!.n), WIDTH, HEIGHT);
      expect(Math.hypot(sx - x, sy - y), `at ${x}, ${y}: ${JSON.stringify(v)}`).toBeLessThan(0.5);
    }
    const centre = vertexAt(persp, WIDTH / 2, HEIGHT / 2, WIDTH, HEIGHT, header, heights)!;
    expect(Math.hypot(centre.e - 5120, centre.n - 5120), JSON.stringify(centre)).toBeLessThan(0.5);
  });

  test('a vertex is the ground under the click kept on the tile and to the centimetre: a click past the edge lands on it; with no ray, no vertex (Task 8a review m-2, m-3)', () => {
    const { header, heights } = valley();
    // Straight down at 10 m per px, 500 m in from the tile's west edge: the canvas's left reaches some 5.9 km past it.
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeMap(ortho, { target: [500, heightAt(header, heights, 500, 5000), -5000], distance: MAP_HEIGHT_M, polar: TOP_DOWN, azimuth: 0 }, 10);
    ortho.updateMatrixWorld();
    const ground = pickGround(header, heights, null);
    for (const [x, y] of [
      [640, 350],
      [10, 350],
      [900.4, 123.7],
    ]) {
      const v = vertexAt(ortho, x, y, WIDTH, HEIGHT, header, heights)!;
      // The pick, as `drawnVertex` keeps it: on the tile, to the centimetre, so the engine echoes it exactly.
      expect(v, `at ${x}, ${y}`).toEqual(drawnVertex(groundAt(ortho, x, y, WIDTH, HEIGHT, ground)!, header));
      for (const c of [v.e, v.n]) expect(Math.abs(c * 100 - Math.round(c * 100)), `${c} at ${x}, ${y}`).toBeLessThan(1e-6);
    }
    // Past the west edge, on it.
    expect(vertexAt(ortho, 10, 350, WIDTH, HEIGHT, header, heights)!.e).toBe(0);
    // No ray (a stage with no size, or a camera with NaN in it): no vertex, never a NaN one.
    expect(vertexAt(ortho, 0, 0, 0, 0, header, heights)).toBeNull();
    const broken = persp.clone();
    broken.position.set(Number.NaN, Number.NaN, Number.NaN);
    broken.updateMatrixWorld();
    expect(vertexAt(broken, 640, 350, WIDTH, HEIGHT, header, heights)).toBeNull();
  });
});
