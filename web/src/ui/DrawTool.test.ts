import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { TILT_3D, distanceForMpp, frameStage, placeCamera, stageCameras } from '../scene/cameraMath';
import { heightAt } from '../scene/coords';
import { screenOf } from '../scene/groundPick';
import type { TerrainHeader } from '../transport/types';
import { vertexAt } from './DrawTool';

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
});
