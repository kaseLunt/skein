import { describe, expect, test } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import { LIFT_M, TICK_M, boundaryLabel, boundaryPaths, boundarySegments } from './boundaryLines';

const TILE: TerrainHeader = { format: 'skein-terrain-v1', name: 'Valley of Fire, NV', cols: 1024, rows: 1024, cell_m: 10, height_scale_m: 0.1, height_offset_m: 471, heights: 'height.u16' };

describe('the exercise boundary (design §4.4 F15)', () => {
  test("is the tile's edge, labelled with the tile's side as built", () => {
    expect(boundaryLabel(TILE)).toBe('EXERCISE AREA · 10.24 KM');
    expect(boundaryPaths(TILE).loop).toEqual([{ e: 0, n: 0 }, { e: 10230, n: 0 }, { e: 10230, n: 10230 }, { e: 0, n: 10230 }]);
  });

  test('carries each edge on past each corner, outward, 400 m', () => {
    const { ticks } = boundaryPaths(TILE);
    expect(ticks).toHaveLength(8);
    for (const [a, b] of ticks) {
      expect(Math.hypot(b.e - a.e, b.n - a.n)).toBe(TICK_M);
      expect(Math.hypot(b.e - 5115, b.n - 5115)).toBeGreaterThan(Math.hypot(a.e - 5115, a.n - 5115));
    }
  });

  test('drapes on the ground, each tick once: the loop in 100 m pieces, 103 an edge, each tick in 4', () => {
    const segs = boundarySegments(TILE, () => 600);
    expect(segs.length / 6).toBe(4 * 103 + 8 * 4);
    for (let i = 1; i < segs.length; i += 3) expect(segs[i]).toBe(608);
  });

  test("on a mesh's grid, each tick breaks where the grid does and lies on the mesh between, never through it (pre-flight L13)", () => {
    // The context ring's grid lines as Task 8 lays them (`ringLines`): every 80 m from −10,225 m, the tile's edges added.
    const lines = Float64Array.from([...Array.from({ length: 384 }, (_, i) => -10225 + 80 * i), 0, 10230].sort((a, b) => a - b));
    // Ground no straight piece follows: a tick draped on it in even pieces would cut through the mesh.
    const ground = (e: number, n: number) => 600 + 40 * Math.sin(e / 53) * Math.cos(n / 71);
    /** The mesh along a grid line: on the ground at each grid line crossing it, straight between. */
    const mesh = (e: number, n: number, along: 'e' | 'n') => {
      const v = along === 'e' ? e : n;
      let i = 0;
      while (lines[i + 1] < v) i++;
      const [v0, v1] = [lines[i], lines[i + 1]];
      const at = (w: number) => (along === 'e' ? ground(w, n) : ground(e, w));
      return at(v0) + ((at(v1) - at(v0)) * (v - v0)) / (v1 - v0);
    };
    const segs = boundarySegments(TILE, ground, { e: lines, n: lines });
    const ticks = segs.subarray(4 * 103 * 6);
    // Each 400 m tick crosses five grid lines, so it lies in six pieces.
    expect(ticks.length / 6).toBe(8 * 6);
    for (let s = 0; s < ticks.length; s += 6) {
      const [e0, u0, n0, e1, u1, n1] = [ticks[s], ticks[s + 1], -ticks[s + 2], ticks[s + 3], ticks[s + 4], -ticks[s + 5]];
      const along = n0 === n1 ? 'e' : 'n';
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const [e, n, u] = [e0 + (e1 - e0) * t, n0 + (n1 - n0) * t, u0 + (u1 - u0) * t];
        expect(u - mesh(e, n, along), `${along} tick at ${e.toFixed(1)}, ${n.toFixed(1)}`).toBeCloseTo(LIFT_M, 2);
      }
    }
  });
});
