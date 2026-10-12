import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { Selection } from '../state/store';
import { FLEET_STRIDE } from '../transport/frame';
import { MAX_GROUPS, collectGroups } from './contact';
import { newFocus, updateFocus } from './focus';
import { newFrameCache } from './frameCache';
import { convexHull, labeledGroup, newOutlineScratch, outlinesInto, roundedOutlineInto } from './groupOutlineGeometry';
import { sceneStats } from './sceneStats';

/** A cache whose fleet rows are (id, e, n, age) and contact rows (id, silent, group). */
function cache(rows: [number, number, number, number, 0 | 1, number][]) {
  const c = newFrameCache();
  rows.forEach(([id, e, n, age, silent, group], i) => {
    c.fleet.set([id, e, n, 300, age], i * FLEET_STRIDE);
    c.contact.set([id, silent, 3, -1, -1, 1, group], i * 7);
  });
  c.fleetCount = c.contactCount = rows.length;
  return c;
}

describe('out-of-contact groups (M2 §9, U4)', () => {
  test("the display frame's groups: each silent group by its label, its size, its newest heartbeat; heard drones in none", () => {
    const c = cache([[1, 0, 0, 0.4, 0, 0], [2, 100, 0, 61, 1, 2], [3, 200, 50, 42, 1, 2], [5, 900, 900, 30, 1, 5]]);
    collectGroups(c);
    expect(c.groups).toBe(2);
    expect([...c.groupLabel.subarray(0, 2)]).toEqual([2, 5]);
    expect([...c.groupSize.subarray(0, 2)]).toEqual([2, 1]);
    expect([...c.groupAge.subarray(0, 2)]).toEqual([42, 30]);
    expect([...c.rowGroupIndex.subarray(0, 4)]).toEqual([-1, 0, 0, 1]);
    // A group label for two or more; a one-drone group's ring has none (its own label says it); a heard row is in none.
    expect([labeledGroup(c, 0), labeledGroup(c, 1), labeledGroup(c, c.rowGroupIndex[0])]).toEqual([true, false, false]);
  });

  test('the hull of a square and a point inside it is the square, counter-clockwise', () => {
    const xs = new Float64Array([0, 10, 10, 0, 5]);
    const ys = new Float64Array([0, 0, 10, 10, 5]);
    const out = new Int32Array(5);
    const h = convexHull(xs, ys, 5, out);
    expect([...out.subarray(0, h)]).toEqual([0, 1, 2, 3]);
  });

  test('the rounded outline keeps every drone inside by the pad: a ring round one, a stadium round two', () => {
    const seg = new Float32Array(6 * 200);
    const one = roundedOutlineInto(seg, 0, new Float64Array([50]), new Float64Array([50]), new Int32Array([0]), 1, 20, 300);
    // To the segments' own resolution: they are the GPU's Float32 positions, whose step between 64 and 128 m is 2^-17 m, so
    // each coordinate rounds by half of it and the radius by at most √2 × 2^-18 (the plan's 5e-7 is finer than Float32
    // holds there: 1.22e-6 measured; 1.1e-14 in Float64).
    for (let k = 0; k < one; k++) expect(Math.abs(Math.hypot(seg[k * 6] - 50, -seg[k * 6 + 2] - 50) - 20)).toBeLessThanOrEqual(2 ** -17);
    const two = roundedOutlineInto(seg, 0, new Float64Array([0, 100]), new Float64Array([0, 0]), new Int32Array([0, 1]), 2, 20, 300);
    let length = 0;
    for (let k = 0; k < two; k++) length += Math.hypot(seg[k * 6 + 3] - seg[k * 6], seg[k * 6 + 5] - seg[k * 6 + 2]);
    expect(length).toBeGreaterThan(0.97 * (200 + 2 * Math.PI * 20));
    expect(length).toBeLessThan(200 + 2 * Math.PI * 20);
  });

  test("round a triangle, every point of the outline stands outside it and exactly the pad from it: sides pushed out along their normals, corners round", () => {
    const xs = new Float64Array([0, 100, 30]);
    const ys = new Float64Array([0, 0, 80]);
    const hull = new Int32Array(3);
    const h = convexHull(xs, ys, 3, hull);
    expect(h).toBe(3);
    const seg = new Float32Array(6 * 64);
    const n = roundedOutlineInto(seg, 0, xs, ys, hull, h, 20, 300);
    /** Distance from (x, y) to the triangle's boundary, and whether it lies inside. */
    const toHull = (x: number, y: number) => {
      let d = Infinity;
      let inside = true;
      for (let i = 0; i < 3; i++) {
        const [ax, ay, bx, by] = [xs[hull[i]], ys[hull[i]], xs[hull[(i + 1) % 3]], ys[hull[(i + 1) % 3]]];
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        d = Math.min(d, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
        // Counter-clockwise: inside is left of every side.
        if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) inside = false;
      }
      return { d, inside };
    };
    for (let k = 0; k < n; k++) {
      for (const [x, y] of [[seg[k * 6], -seg[k * 6 + 2]], [seg[k * 6 + 3], -seg[k * 6 + 5]]]) {
        const { d, inside } = toHull(x, y);
        expect(inside, `segment ${k}`).toBe(false);
        expect(Math.abs(d - 20), `segment ${k}`).toBeLessThanOrEqual(2 ** -16);
      }
    }
  });

  test("the layer's outlines: a stadium round a group of two at its drones' mean height, a ring round one; full with nothing selected or a member selected, dimmed otherwise", () => {
    // Group 2 is D2 and D3, 100 m apart, at 300 m and 500 m; group 5 is D5 alone at 300 m; D1 is heard.
    const c = cache([[1, 0, 0, 0.4, 0, 0], [2, 0, 0, 61, 1, 2], [3, 100, 0, 42, 1, 2], [5, 900, 900, 30, 1, 5]]);
    c.fleet[2 * FLEET_STRIDE + 3] = 500;
    collectGroups(c);
    const full = new Float32Array(6 * 64);
    const dim = new Float32Array(6 * 64);
    const s = newOutlineScratch(8);
    const draw = (selection: Selection | null) => {
      const f = newFocus();
      updateFocus(f, selection, new Float32Array(0));
      return { ...outlinesInto(full, dim, { full: 0, dim: 0 }, c, f, 20, s) };
    };
    // A stadium: its two sides and two half turns of 8 segments each; a ring: 16 segments.
    expect(draw(null)).toEqual({ full: 18 + 16, dim: 0 });
    const heights = (out: Float32Array, from: number, to: number) => [...new Set(Array.from({ length: to - from }, (_, k) => out[(from + k) * 6 + 1]))];
    expect([heights(full, 0, 18), heights(full, 18, 34)]).toEqual([[400], [300]]);
    // The ring round D5, 20 m out, to Float32's resolution between 512 and 1024 m (a step of 2^-14 m).
    for (let k = 18; k < 34; k++) expect(Math.abs(Math.hypot(full[k * 6] - 900, -full[k * 6 + 2] - 900) - 20)).toBeLessThanOrEqual(2 ** -14);
    // D5 selected: its ring full, the other group dimmed; a heard drone or a track selected: both dimmed.
    expect(draw({ kind: 'drone', id: 5 })).toEqual({ full: 16, dim: 18 });
    expect(draw({ kind: 'drone', id: 1 })).toEqual({ full: 0, dim: 34 });
    expect(draw({ kind: 'track', origin: 1, seq: 1 })).toEqual({ full: 0, dim: 34 });
    // No groups (as under View as): nothing written.
    c.groups = 0;
    expect(draw(null)).toEqual({ full: 0, dim: 0 });
  });

  test('two or three drones at one point (a launch radius of 0) are ringed as one drone is: a collapsed hull draws the ring, never zero-length sides', () => {
    for (const n of [2, 3]) {
      const xs = new Float64Array(n).fill(50);
      const ys = new Float64Array(n).fill(50);
      const hull = new Int32Array(n);
      const h = convexHull(xs, ys, n, hull);
      const seg = new Float32Array(6 * 64);
      const k = roundedOutlineInto(seg, 0, xs, ys, hull, h, 20, 300);
      expect(k, `${n} at one point`).toBe(16);
      for (let s = 0; s < k; s++) {
        for (const [x, y] of [[seg[s * 6], -seg[s * 6 + 2]], [seg[s * 6 + 3], -seg[s * 6 + 5]]]) expect(Math.abs(Math.hypot(x - 50, y - 50) - 20), `${n} at one point`).toBeLessThanOrEqual(2 ** -17);
      }
    }
  });

  test('at most MAX_GROUPS groups are gathered: a further group is in none, so neither outlined nor anchored', () => {
    // MAX_GROUPS + 1 silent drones, each alone in a group of its own, 100 m apart.
    const c = cache(Array.from({ length: MAX_GROUPS + 1 }, (_, i): [number, number, number, number, 0 | 1, number] => [i + 1, 100 * i, 0, 30, 1, i + 1]));
    collectGroups(c);
    expect([c.groups, c.groupLabel[MAX_GROUPS - 1], c.rowGroupIndex[MAX_GROUPS - 1], c.rowGroupIndex[MAX_GROUPS]]).toEqual([MAX_GROUPS, MAX_GROUPS, MAX_GROUPS - 1, -1]);
    const ring = 16;
    const n = outlinesInto(new Float32Array(6 * ring * (MAX_GROUPS + 1)), new Float32Array(6), { full: 0, dim: 0 }, c, newFocus(), 20, newOutlineScratch(8));
    expect(n).toEqual({ full: ring * MAX_GROUPS, dim: 0 });
  });

  test("the outline layer frees both its line sets when it unmounts (M1.5c Task 12's review: a remount leaked a layer's buffers)", () => {
    const layer = readFileSync(new URL('./GroupOutlines.tsx', import.meta.url), 'utf8');
    expect(layer).toMatch(/useEffect\(\s*\(\)\s*=>\s*\(\)\s*=>\s*\{\s*disposeWideLines\(res\.full\);\s*disposeWideLines\(res\.dim\);\s*\},\s*\[res\],?\s*\);/);
  });

  test("the outline layer's frame loop hands the gate the store's own layers, and reports what both its sets drew as `outlineSegments` (M2a Task 11: the design-lead's ruling (c); review M-1)", () => {
    // Comments aside: a name in a comment proves nothing of the code.
    const layer = readFileSync(new URL('./GroupOutlines.tsx', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(layer).toMatch(/const layers = useStore\.getState\(\)\.layers;\s*const n = shownOutlinesInto\([^;]*, layers\);/);
    expect(layer).toMatch(/sceneStats\.outlineSegments = res\.full\.geometry\.instanceCount \+ res\.dim\.geometry\.instanceCount;/);
    // The field the browser tests read (`window.__skeinSceneStats`), beside the Comms layer's.
    expect(Object.keys(sceneStats)).toEqual(expect.arrayContaining(['commsSegments', 'outlineSegments']));
  });
});
