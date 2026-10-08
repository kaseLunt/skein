import { describe, expect, test } from 'vitest';
import { contrast, parseHex } from '../ui/contrast';
import { areaAnchor, areaHoverStyle, areaStyle, outlineStyle } from './Areas';
import { alongOutline, centroid, drapedLoop } from './areaLines';
import { COLORS } from './palette';

/** The pieces of a draped loop as [start, end] points in three.js coordinates. */
function pieces(segs: Float32Array): [number[], number[]][] {
  const out: [number[], number[]][] = [];
  for (let o = 0; o < segs.length; o += 6) out.push([Array.from(segs.slice(o, o + 3)), Array.from(segs.slice(o + 3, o + 6))]);
  return out;
}

describe('drapedLoop', () => {
  test('closes the polygon and splits long edges so the line follows the ground', () => {
    const square = [
      { e: 0, n: 0 },
      { e: 100, n: 0 },
      { e: 100, n: 100 },
      { e: 0, n: 100 },
    ];
    // Ground rising 1 m per metre east.
    const segs = drapedLoop(square, 50, 4, (e) => e);
    // Four 100 m edges in 50 m pieces: eight segments of six floats.
    expect(segs.length).toBe(8 * 6);
    // The first segment runs east from (0, 0) to (50, 0), lifted 4 m, in three.js coordinates.
    expect(Array.from(segs.slice(0, 6))).toEqual([0, 4, -0, 50, 54, -0]);
    // The last one closes the loop back at the first vertex.
    expect(Array.from(segs.slice(-3))).toEqual([0, 4, -0]);
  });

  test('no piece is longer than the step, the pieces join end to end, and every vertex is an endpoint', () => {
    // Edges of 60, 80 and 100 m, none a whole number of 25 m steps.
    const triangle = [
      { e: 0.1, n: 0.7 },
      { e: 60.1, n: 0.7 },
      { e: 60.1, n: 80.7 },
    ];
    const list = pieces(drapedLoop(triangle, 25, 0, () => 0));
    // ⌈60/25⌉ + ⌈80/25⌉ + ⌈100/25⌉ pieces.
    expect(list).toHaveLength(3 + 4 + 4);
    for (const [a, b] of list) expect(Math.hypot(b[0] - a[0], b[2] - a[2])).toBeLessThanOrEqual(25 + 1e-4);
    for (let i = 0; i < list.length; i++) expect(list[(i + 1) % list.length][0]).toEqual(list[i][1]);
    const at = (p: { e: number; n: number }) => [Math.fround(p.e), 0, Math.fround(-p.n)];
    expect(list[0][0]).toEqual(at(triangle[0]));
    expect(list[2][1]).toEqual(at(triangle[1]));
    expect(list[3][0]).toEqual(at(triangle[1]));
    expect(list[6][1]).toEqual(at(triangle[2]));
    expect(list[7][0]).toEqual(at(triangle[2]));
    expect(list[10][1]).toEqual(at(triangle[0]));
  });

  test('every point sits the lift above the ground under it', () => {
    const ground = (e: number, n: number) => 300 + 0.25 * e - 0.5 * n;
    const segs = drapedLoop(
      [
        { e: 0, n: 0 },
        { e: 200, n: 40 },
        { e: 90, n: 170 },
      ],
      25,
      8,
      ground,
    );
    for (let o = 0; o < segs.length; o += 3) expect(segs[o + 1]).toBeCloseTo(ground(segs[o], -segs[o + 2]) + 8, 3);
  });

  test('repeated vertices add no zero-length piece', () => {
    const square = [
      { e: 0, n: 0 },
      { e: 0, n: 0 },
      { e: 60, n: 0 },
      { e: 60, n: 60 },
      { e: 60, n: 60 },
      { e: 0, n: 60 },
      { e: 0, n: 0 },
    ];
    const list = pieces(drapedLoop(square, 25, 0, () => 0));
    // Four 60 m sides in three pieces each; the three repeated vertices add nothing.
    expect(list).toHaveLength(4 * 3);
    for (const [a, b] of list) expect(Math.hypot(b[0] - a[0], b[2] - a[2])).toBeGreaterThan(0);
  });

  test('refuses a step that is not a positive length', () => {
    const tri = [
      { e: 0, n: 0 },
      { e: 10, n: 0 },
      { e: 0, n: 10 },
    ];
    for (const step of [0, -5, NaN, -Infinity]) expect(() => drapedLoop(tri, step, 0, () => 0), String(step)).toThrow(/stepM/);
  });

  test('an infinite step keeps each edge whole', () => {
    const segs = drapedLoop(
      [
        { e: 0, n: 0 },
        { e: 5000, n: 0 },
        { e: 0, n: 5000 },
      ],
      Infinity,
      0,
      () => 0,
    );
    expect(segs.length).toBe(3 * 6);
  });
});

describe('areaStyle', () => {
  test('a priority-2 area is thicker and a stronger mix of the intent colour, not another hue', () => {
    const one = areaStyle(1);
    const two = areaStyle(2);
    expect(two.widthPx).toBeGreaterThan(one.widthPx);
    const ground = parseHex(COLORS.terrainLit);
    expect(contrast(parseHex(two.color), ground)).toBeGreaterThan(contrast(parseHex(one.color), ground));
    // Both lie on the line from the lit terrain to the intent colour: the same hue at two strengths.
    const intent = parseHex(COLORS.intent);
    for (const style of [one, two]) {
      const c = parseHex(style.color);
      const t = (c.b - ground.b) / (intent.b - ground.b);
      expect(t).toBeGreaterThan(0.5);
      for (const k of ['r', 'g'] as const) expect(c[k]).toBeCloseTo(ground[k] + (intent[k] - ground[k]) * t, 2);
    }
  });

  test("a hovered area's outline is drawn again over its own, in the hover ring's control neutral at a weight-2 width, brighter on the ground than either weight; dashed while pending (E9)", () => {
    const [hover, pending] = [areaHoverStyle(), areaHoverStyle(true)];
    expect([hover.color, hover.widthPx, hover.opacity, hover.depthTest, hover.dash]).toEqual([COLORS.control, areaStyle(2).widthPx, 1, true, undefined]);
    expect(pending.dash).toEqual(areaStyle(1, true).dash);
    // Over the areas' own outlines, under the error lines and the trails.
    expect(hover.renderOrder).toBeGreaterThan(areaStyle(2).renderOrder);
    expect(hover.renderOrder).toBeLessThan(4);
    const ground = parseHex(COLORS.terrainLit);
    for (const weight of [1, 2]) expect(contrast(parseHex(hover.color), ground)).toBeGreaterThan(contrast(parseHex(areaStyle(weight).color), ground));
  });

  test("the style an area draws in follows its state: hovered, a pending area's line is dashed, so a hover never makes it look applied, and an applied or scenario area's solid; unhovered, its own outline (E9; Task 9 review m-1)", () => {
    const shown = (state: 'pending' | 'applied' | 'scenario', priority = 2) => ({ area: { name: 'A', priority, polygon: [] }, state });
    expect(outlineStyle(shown('pending'), true)).toEqual(areaHoverStyle(true));
    expect(outlineStyle(shown('pending'), true).dash).toEqual(areaStyle(2, true).dash);
    for (const state of ['applied', 'scenario'] as const) expect([state, outlineStyle(shown(state), true)]).toEqual([state, areaHoverStyle()]);
    for (const state of ['pending', 'applied', 'scenario'] as const) for (const priority of [1, 2]) expect(outlineStyle(shown(state, priority))).toEqual(areaStyle(priority, state === 'pending'));
  });
});

describe('centroid', () => {
  test('is the vertex mean', () => {
    expect(
      centroid([
        { e: 0, n: 0 },
        { e: 300, n: 0 },
        { e: 0, n: 600 },
      ]),
    ).toEqual({ e: 100, n: 200 });
  });
});

describe('the points along an outline its label may stand by (OD42 1)', () => {
  const triangle = [
    { e: 0, n: 0 },
    { e: 400, n: 0 },
    { e: 0, n: 800 },
  ];

  test("every side's middle, side by side, then every side's quarters; no corner; a side of no length offers none", () => {
    expect(alongOutline(triangle)).toEqual([
      { e: 200, n: 0, edge: 0 },
      { e: 200, n: 400, edge: 1 },
      { e: 0, n: 400, edge: 2 },
      { e: 100, n: 0, edge: 0 },
      { e: 300, n: 200, edge: 1 },
      { e: 0, n: 600, edge: 2 },
      { e: 300, n: 0, edge: 0 },
      { e: 100, n: 600, edge: 1 },
      { e: 0, n: 200, edge: 2 },
    ]);
    expect(alongOutline([triangle[0], triangle[0], triangle[1]]).map((p) => p.edge)).toEqual([1, 2, 1, 2, 1, 2]);
  });

  test("the stage publishes them on the ground in three.js axes, after its corners, with each one's side; the label first at the vertex mean", () => {
    const a = areaAnchor('Spur · P1', triangle, 2, false, (e, n) => e + n);
    expect([a.e, a.n, a.u, a.weight, a.pending]).toEqual([400 / 3, 800 / 3, 400, 2, false]);
    expect(Array.from(a.corners)).toEqual([0, 0, -0, 400, 400, -0, 0, 800, -800]);
    expect(Array.from(a.along.slice(0, 8))).toEqual([200, 200, -0, 0, 200, 600, -400, 1]);
    expect(a.along.length).toBe(9 * 4);
  });
});
