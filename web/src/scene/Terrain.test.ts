import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import type { SessionInfo, TerrainHeader } from '../transport/types';
import { LINE_PX } from './lineWidths';
import { buildTerrainGeometry } from './Terrain';
import { contextMaterial, terrainMaterial } from './terrainMaterial';

/** A session with only the terrain the mesh is built from. */
function session(cols: number, rows: number): SessionInfo {
  const header: TerrainHeader = { format: 'skein-terrain-v1', name: 'test', cols, rows, cell_m: 10, height_scale_m: 0.1, height_offset_m: 500, heights: 'height.u16' };
  return { terrain: { header, heights: Uint16Array.from({ length: cols * rows }, (_, i) => i % 97) } } as unknown as SessionInfo;
}

describe('the tile mesh', () => {
  test("reaches the tile's edges, where the context ring's seam and cut-out begin: its last row and column on the last samples (pre-flight H5)", () => {
    // Valley of Fire's 1,024 samples, every other one drawn: 0, 20, …, 10,220 m and then the last, 10,230 m.
    for (const [cols, rows] of [[1024, 1024], [1023, 1024], [128, 128]]) {
      const g = buildTerrainGeometry(session(cols, rows));
      g.computeBoundingBox();
      const box = g.boundingBox!;
      // `+ 0` reads three.js's −0 (north 0 is z −0) as 0.
      expect([box.min.x, box.max.x, -box.max.z, -box.min.z].map((v) => v + 0), `${cols} × ${rows}`).toEqual([0, (cols - 1) * 10, 0, (rows - 1) * 10]);
    }
    const pos = buildTerrainGeometry(session(1024, 1024)).getAttribute('position');
    expect(pos.count).toBe(513 * 513);
    // The last two columns of the first row: 10 m apart, on samples 1,022 and 1,023.
    expect([pos.getX(511), pos.getX(512)]).toEqual([10220, 10230]);
  });

  test('terrain and context materials default to 2D Map shading (uMode3d = 0) and support enhanced 3D relief shading', () => {
    const main = terrainMaterial();
    const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    const ctx = contextMaterial(tex, { e0: 0, n0: 0, e1: 100, n1: 100 }, { origin_e: 0, origin_n: 0, cols: 1, rows: 1, cell_m: 40 });
    expect(main.uniforms.uMode3d.value).toBe(0);
    expect(ctx.uniforms.uMode3d.value).toBe(0);
    expect((main.uniforms.uLight.value as THREE.Vector3).y).toBeCloseTo(0.8 / Math.hypot(-0.5, 0.8, 0.35), 6);
    expect(main.fragmentShader).toContain('uniform float uMode3d;');
    expect(main.fragmentShader).toContain(`smoothstep(0.0, ${LINE_PX.contour} * fwidth(f)`);
    expect(ctx.fragmentShader).toContain('uniform float uMode3d;');
    main.dispose();
    ctx.dispose();
    tex.dispose();
  });
});
