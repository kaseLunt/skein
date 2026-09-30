import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { SessionInfo, TerrainHeader } from '../transport/types';
import { buildTerrainGeometry } from './Terrain';
import { INNER_M, LIFT_M, TICK_M, boundaryLabel, boundaryPaths, boundarySegments } from './boundaryLines';
import { downsampleFactor, heightAt } from './coords';

const TILE: TerrainHeader = { format: 'skein-terrain-v1', name: 'Valley of Fire, NV', cols: 1024, rows: 1024, cell_m: 10, height_scale_m: 0.1, height_offset_m: 471, heights: 'height.u16' };

/** Valley of Fire's tile, as the worker loads it. */
function valley(): { header: TerrainHeader; heights: Uint16Array } {
  const dir = new URL('../../../scenarios/tiles/valley-of-fire/', import.meta.url);
  const header = JSON.parse(readFileSync(new URL('tile.json', dir), 'utf8')) as TerrainHeader;
  const bytes = readFileSync(new URL(header.heights, dir));
  return { header, heights: new Uint16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)) };
}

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

  test('drapes on the ground, each tick once: the loop post to post, 1,023 pieces an edge, each tick in 4', () => {
    const segs = boundarySegments(TILE, () => 600);
    expect(segs.length / 6).toBe(4 * 1023 + 8 * 4);
    for (let i = 1; i < segs.length; i += 3) expect(segs[i]).toBe(608);
  });

  test("never dips under the tile's own ground: at every post along each edge, Valley of Fire's, it stands LIFT_M above it (Task 7 review I-1)", () => {
    const { header, heights } = valley();
    const ground = (e: number, n: number) => heightAt(header, heights, e, n);
    const loop = boundarySegments(header, ground).subarray(0, 4 * 1023 * 6);
    const cell = header.cell_m;
    const under: string[] = [];
    let posts = 0;
    // Every post each piece spans, at the line's height there: a piece longer than a cell cuts across the posts between.
    for (let s = 0; s < loop.length; s += 6) {
      const [e0, u0, n0, e1, u1, n1] = [loop[s], loop[s + 1], -loop[s + 2], loop[s + 3], loop[s + 4], -loop[s + 5]];
      const [a, b] = e0 === e1 ? [n0, n1] : [e0, e1];
      for (let v = Math.ceil(Math.min(a, b) / cell) * cell; v <= Math.max(a, b); v += cell) {
        const [e, n] = e0 === e1 ? [e0, v] : [v, n0];
        const line = u0 + ((u1 - u0) * (v - a)) / (b - a);
        posts++;
        if (line - ground(e, n) < LIFT_M - 0.01) under.push(`${e}, ${n}: ${(line - ground(e, n)).toFixed(1)} m`);
      }
    }
    expect(under).toEqual([]);
    // Every post was checked: each piece's two ends, so each post twice but the corners.
    expect(posts).toBe(4 * 1023 * 2);
  });

  test('stands LIFT_M above the ground the tile draws within INNER_M inside its edge, where its inner half lies (Task 7 review I-1)', () => {
    const { header, heights } = valley();
    const ground = (e: number, n: number) => heightAt(header, heights, e, n);
    const loop = boundarySegments(header, ground).subarray(0, 4 * 1023 * 6);
    // The tile's mesh as the stage draws it (`Terrain`: about every `downsampleFactor`th post), in two triangles a cell.
    // Its grid lines are read from the mesh itself, so an uneven last cell (pre-flight H5) is drawn as it is.
    const pos = buildTerrainGeometry({ terrain: { header, heights } } as SessionInfo).getAttribute('position');
    expect(downsampleFactor(header.cols, header.rows)).toBe(2);
    let side = 0;
    while (side < pos.count && pos.getZ(side) === pos.getZ(0)) side++;
    const xs = Array.from({ length: side }, (_, c) => pos.getX(c));
    const at = (c: number, r: number) => pos.getY(r * side + c);
    /** The grid cell holding v along one axis, and v's place across it. */
    const cellOf = (v: number): [number, number] => {
      let c = 0;
      while (c < side - 2 && xs[c + 1] < v) c++;
      return [c, (v - xs[c]) / (xs[c + 1] - xs[c])];
    };
    const mesh = (e: number, n: number) => {
      if (!(e >= 0 && e <= xs[side - 1] && n >= 0 && n <= xs[side - 1])) return Number.NaN;
      const [[c, u], [r, v]] = [cellOf(e), cellOf(n)];
      // Triangles (a, b, d) and (b, e, d), as `buildTerrainGeometry` indexes them.
      if (u + v <= 1) return at(c, r) + (at(c + 1, r) - at(c, r)) * u + (at(c, r + 1) - at(c, r)) * v;
      return at(c + 1, r + 1) + (at(c, r + 1) - at(c + 1, r + 1)) * (1 - u) + (at(c + 1, r) - at(c + 1, r + 1)) * (1 - v);
    };
    const [w, d] = [(header.cols - 1) * header.cell_m, (header.rows - 1) * header.cell_m];
    const under: string[] = [];
    let checked = 0;
    for (let s = 0; s < loop.length; s += 6) {
      const [e0, u0, n0, e1, u1, n1] = [loop[s], loop[s + 1], -loop[s + 2], loop[s + 3], loop[s + 4], -loop[s + 5]];
      // Inward from this edge.
      const [ie, in_] = e0 === e1 ? [e0 === 0 ? 1 : -1, 0] : [0, n0 === 0 ? 1 : -1];
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const line = u0 + (u1 - u0) * t;
        for (let inset = 0; inset <= INNER_M; inset += 2.5) {
          const [e, n] = [e0 + (e1 - e0) * t + ie * inset, n0 + (n1 - n0) * t + in_ * inset];
          if (!(e >= 0 && e <= w && n >= 0 && n <= d)) continue;
          for (const [what, h] of [['mesh', mesh(e, n)], ['ground', ground(e, n)]] as const) {
            if (Number.isNaN(h)) continue;
            checked++;
            if (line - h < LIFT_M - 0.01) under.push(`${what} at ${e.toFixed(1)}, ${n.toFixed(1)}: ${(line - h).toFixed(1)} m`);
          }
        }
      }
    }
    expect(under).toEqual([]);
    expect(checked).toBeGreaterThan(4 * 1023 * 5 * 9);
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
    const ticks = segs.subarray(4 * 1023 * 6);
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
