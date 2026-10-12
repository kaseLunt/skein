import { describe, expect, test } from 'vitest';
import type { Vec2 } from '../transport/types';
import { CHAIKIN_PASSES, MIN_LOOP_CELLS, chaikin, drapeLoopsInto, newOutlineInputs, outlineDue, outlineLoops, smoothOutline } from './footprintOutline';

const grid = { cell_m: 100, cols: 10, rows: 10 };
const area = (l: { e: number; n: number }[]) => l.reduce((a, p, i) => a + (p.e * l[(i + 1) % l.length].n - l[(i + 1) % l.length].e * p.n), 0) / 2;
const key = (p: Vec2) => `${p.e},${p.n}`;
/** Each loop's points, sorted, for a comparison that ignores where a loop starts. */
const pointSets = (loops: Vec2[][]) => loops.map((l) => l.map(key).sort()).sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));

describe('outlineLoops: marching squares on the cell mask (F19, R15)', () => {
  test('the outline passes midway between inside and outside cell centres, counter-clockwise round the inside (F19)', () => {
    const [one] = outlineLoops([55], grid);
    expect(one).toHaveLength(4);
    expect(new Set(one.map((p) => `${p.e},${p.n}`))).toEqual(new Set(['550,500', '600,550', '550,600', '500,550']));
    expect(area(one)).toBeGreaterThan(0);
  });

  test('a ring of cells has an outer loop and a hole turning the other way; diagonal cells stay apart', () => {
    const ring = [44, 45, 46, 54, 56, 64, 65, 66];
    const loops = outlineLoops(ring, grid).sort((a, b) => b.length - a.length);
    expect(loops.map((l) => l.length)).toEqual([12, 4]);
    expect([area(loops[0]) > 0, area(loops[1]) < 0]).toEqual([true, true]);
    // The hole: midway between the empty middle cell and each of its four inside neighbours, clockwise.
    expect(loops[1]).toEqual([
      { e: 550, n: 500 },
      { e: 500, n: 550 },
      { e: 550, n: 600 },
      { e: 600, n: 550 },
    ]);
    expect(outlineLoops([44, 55], grid)).toHaveLength(2);
  });

  test('a square of four cells: one loop of eight points, its corners cut by half a cell (area 3.5 cells)', () => {
    const loops = outlineLoops([33, 34, 43, 44], grid);
    expect(loops).toHaveLength(1);
    expect(loops[0]).toEqual([
      { e: 350, n: 300 },
      { e: 450, n: 300 },
      { e: 500, n: 350 },
      { e: 500, n: 450 },
      { e: 450, n: 500 },
      { e: 350, n: 500 },
      { e: 300, n: 450 },
      { e: 300, n: 350 },
    ]);
    expect(area(loops[0])).toBe(35_000);
  });

  test('an L of three cells: one loop round the inside corner, which it crosses midway between the cells', () => {
    const loops = outlineLoops([22, 23, 32], grid);
    expect(loops).toHaveLength(1);
    // From the south edge of its south-westmost cell, counter-clockwise; (300, 350) and (350, 300) stand midway between
    // the inside cells and the empty one in the L's corner.
    expect(loops[0]).toEqual([
      { e: 250, n: 200 },
      { e: 350, n: 200 },
      { e: 400, n: 250 },
      { e: 350, n: 300 },
      { e: 300, n: 350 },
      { e: 250, n: 400 },
      { e: 200, n: 350 },
      { e: 200, n: 250 },
    ]);
    // Three cells less five convex corners' cuts, plus the concave corner's: (3 − 5/8 + 1/8) cells.
    expect(area(loops[0])).toBe(25_000);
  });

  test('two islands are two loops, each counter-clockwise', () => {
    const loops = outlineLoops([11, 12, 77], grid);
    expect(pointSets(loops)).toEqual(
      pointSets([
        [
          { e: 150, n: 100 },
          { e: 250, n: 100 },
          { e: 300, n: 150 },
          { e: 250, n: 200 },
          { e: 150, n: 200 },
          { e: 100, n: 150 },
        ],
        [
          { e: 750, n: 700 },
          { e: 800, n: 750 },
          { e: 750, n: 800 },
          { e: 700, n: 750 },
        ],
      ]),
    );
    expect(loops.every((l) => area(l) > 0)).toBe(true);
  });

  test('a cell on the mask edge is outlined on the edge, and a row never wraps into the next', () => {
    // The grid's south-west and north-east cells: their outer edges lie on the grid's.
    expect(outlineLoops([0], grid)).toEqual([
      [
        { e: 50, n: 0 },
        { e: 100, n: 50 },
        { e: 50, n: 100 },
        { e: 0, n: 50 },
      ],
    ]);
    expect(pointSets(outlineLoops([99], grid))).toEqual([['1000,950', '900,950', '950,1000', '950,900']]);
    // The last cell of row 0 and the first of row 1 are consecutive indices, and far apart; so are both ends of row 1.
    expect(outlineLoops([9, 10], grid)).toHaveLength(2);
    expect(outlineLoops([10, 19], grid)).toHaveLength(2);
    // The whole grid: one loop on its edge, 40 points.
    const all = outlineLoops(
      Array.from({ length: 100 }, (_, i) => i),
      grid,
    );
    expect(all.map((l) => l.length)).toEqual([40]);
    expect(all[0].every((p) => p.e === 0 || p.n === 0 || p.e === 1000 || p.n === 1000)).toBe(true);
  });

  test('no cells, cells off the grid and repeated cells add nothing', () => {
    expect(outlineLoops([], grid)).toEqual([]);
    expect(outlineLoops([100, -1, 2.5, NaN], grid)).toEqual([]);
    expect(outlineLoops([55, 55, 100], grid)).toEqual(outlineLoops([55], grid));
  });

  test('on random masks: every point midway between an inside and an outside cell, once each; every loop closed; the areas sum to the cells less their corners (property)', () => {
    // A small linear congruential generator (Numerical Recipes): the same masks every run.
    let seed = 12345;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const g = { cell_m: 100, cols: 12, rows: 9 };
    const m = g.cell_m;
    for (let trial = 0; trial < 300; trial++) {
      const density = 0.2 + 0.6 * random();
      const cells = Array.from({ length: g.cols * g.rows }, (_, i) => i).filter(() => random() < density);
      const inside = (c: number, r: number) => c >= 0 && r >= 0 && c < g.cols && r < g.rows && cells.includes(r * g.cols + c);
      const loops = outlineLoops(cells, g);
      // Each boundary edge of the mask once: one point at its midpoint.
      let edges = 0;
      for (const cell of cells) {
        const [c, r] = [cell % g.cols, Math.floor(cell / g.cols)];
        edges += [inside(c, r - 1), inside(c + 1, r), inside(c, r + 1), inside(c - 1, r)].filter((x) => !x).length;
      }
      const points = loops.flat();
      expect(points).toHaveLength(edges);
      expect(new Set(points.map(key)).size).toBe(edges);
      for (const p of points) {
        // On a horizontal cell edge (between the cells below and above it) or a vertical one (left and right of it).
        const [x, y] = [p.e / m, p.n / m];
        const pair = Number.isInteger(y) ? [inside(Math.floor(x), y - 1), inside(Math.floor(x), y)] : [inside(x - 1, Math.floor(y)), inside(x, Math.floor(y))];
        expect(Number.isInteger(x) !== Number.isInteger(y), key(p)).toBe(true);
        expect(pair[0] !== pair[1], key(p)).toBe(true);
      }
      // Closed: each step, the last back to the first included, goes on along an edge (a cell) or turns a corner (half a
      // cell's diagonal).
      for (const l of loops) {
        for (let i = 0; i < l.length; i++) {
          const [a, b] = [l[i], l[(i + 1) % l.length]];
          expect([m, m * Math.SQRT1_2].some((d) => Math.abs(Math.hypot(b.e - a.e, b.n - a.n) - d) < 1e-9)).toBe(true);
        }
      }
      // A loop cuts each convex corner by an eighth of a cell and adds the same at each concave one; two cells meeting at
      // a corner diagonally keep apart, each cut there (the separated saddle), so the holes, clockwise, take away.
      let convex = 0;
      let concave = 0;
      for (let i = 0; i <= g.cols; i++) {
        for (let j = 0; j <= g.rows; j++) {
          const [sw, se, ne, nw] = [inside(i - 1, j - 1), inside(i, j - 1), inside(i, j), inside(i - 1, j)];
          const n = [sw, se, ne, nw].filter(Boolean).length;
          if (n === 1) convex++;
          if (n === 3) concave++;
          if (n === 2 && sw === ne) convex += 2;
        }
      }
      const total = loops.reduce((a, l) => a + area(l), 0);
      expect(total).toBeCloseTo((cells.length - (convex - concave) / 8) * m * m, 6);
    }
  });
});

describe("chaikin: corner cutting on a closed loop (R15)", () => {
  test('each Chaikin pass cuts every corner at a quarter and three quarters, and never grows the area', () => {
    const square = [{ e: 0, n: 0 }, { e: 4, n: 0 }, { e: 4, n: 4 }, { e: 0, n: 4 }];
    const once = chaikin(square, 1);
    expect(once.slice(0, 2)).toEqual([{ e: 1, n: 0 }, { e: 3, n: 0 }]);
    expect([once.length, chaikin(square, 2).length]).toEqual([8, 16]);
    expect(area(chaikin(square, 2))).toBeLessThan(area(once));
  });

  test('the loop stays closed: the edge from the last point back to the first is cut like every other', () => {
    const square = [{ e: 0, n: 0 }, { e: 4, n: 0 }, { e: 4, n: 4 }, { e: 0, n: 4 }];
    const once = chaikin(square, 1);
    // The closing edge (0, 4) → (0, 0) gives the last two points, and the corner at (0, 0) is cut from the last to the first.
    expect(once.slice(6)).toEqual([{ e: 0, n: 3 }, { e: 0, n: 1 }]);
    const cuts = once.map((p, i) => Math.hypot(once[(i + 1) % 8].e - p.e, once[(i + 1) % 8].n - p.n));
    expect(cuts.filter((_, i) => i % 2 === 1)).toEqual([Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2]);
    // No pass at all is the loop itself, copied.
    const none = chaikin(square, 0);
    expect(none).toEqual(square);
    expect(none).not.toBe(square);
  });

  test('a hole stays a hole: smoothing keeps each loop turning its own way', () => {
    // A 4 × 4 block round a 2 × 2 hole: a hole of four cells, past the outline's least (`MIN_LOOP_CELLS`).
    const loops = smoothOutline([33, 34, 35, 36, 43, 46, 53, 56, 63, 64, 65, 66], grid).sort((a, b) => b.length - a.length);
    expect(CHAIKIN_PASSES).toBe(2);
    expect(loops.map((l) => l.length)).toEqual([64, 32]);
    expect([area(loops[0]) > 0, area(loops[1]) < 0]).toEqual([true, true]);
  });
});

describe("smoothOutline: a loop that would read as a point mark stays in the fill alone (Q3)", () => {
  test('a loop round less than two cells is left out of the drawn outline, its cells still filled: a one-cell island, two cells side by side, a one-cell hole; three cells and more keep theirs', () => {
    const cells = (l: Vec2[][]) => l.map((x) => Math.abs(area(x)) / grid.cell_m ** 2);
    // A one-cell island: marching squares rings it (half a cell's area, its corners cut), a ring a few pixels across that
    // would read as a point mark, so the drawn outline leaves it to the fill.
    expect(cells(outlineLoops([55], grid))).toEqual([0.5]);
    expect(smoothOutline([55], grid)).toEqual([]);
    // Beside a larger area, the area keeps its outline and the island has none.
    const beside = [11, 12, 13, 21, 22, 23, 31, 32, 33, 77];
    expect(outlineLoops(beside, grid)).toHaveLength(2);
    expect(smoothOutline(beside, grid)).toEqual([chaikin(outlineLoops(beside, grid)[0], CHAIKIN_PASSES)]);
    // Two cells side by side ring 1.5 cells: under two, left out. Three in a row, or bent, ring 2.5: kept.
    expect([smoothOutline([55, 56], grid), smoothOutline([55, 56, 57], grid).length, smoothOutline([55, 56, 66], grid).length]).toEqual([[], 1, 1]);
    // A one-cell hole (a 3 × 3 block's centre missing), as most such small rings inside a footprint are: its ring, clockwise,
    // is left out too, so the unseen cell shows only as a gap in the fill; the block keeps its outline.
    const ring = [44, 45, 46, 54, 56, 64, 65, 66];
    expect(cells(outlineLoops(ring, grid)).sort((a, b) => b - a)).toEqual([8.5, 0.5]);
    expect(smoothOutline(ring, grid).map((l) => l.length)).toEqual([48]);
    // The least, in cells of area, as the loop rings them.
    expect(MIN_LOOP_CELLS).toBe(2);
  });
});

describe('outlineDue: an outline is computed again only for another cell set (render on demand)', () => {
  const terrain = {};
  test('the same cells in a new answer, as a hovering drone sends, are not due; another cell, grid or terrain is', () => {
    const m = newOutlineInputs();
    expect(outlineDue(m, [4, 5, 6], grid, terrain), 'the first').toBe(true);
    expect(outlineDue(m, [4, 5, 6], grid, terrain), 'the same cells, another array').toBe(false);
    expect(outlineDue(m, [4, 5, 7], grid, terrain), 'one cell moved').toBe(true);
    expect(outlineDue(m, [4, 5], grid, terrain), 'one cell fewer').toBe(true);
    expect(outlineDue(m, [4, 5], { ...grid }, terrain), 'another grid').toBe(true);
    expect(outlineDue(m, [4, 5], m.grid!, {}), 'another terrain').toBe(true);
    expect(outlineDue(m, [], m.grid!, m.terrain!), 'none').toBe(true);
    expect(outlineDue(m, [], m.grid!, m.terrain!), 'none again').toBe(false);
  });
});

describe('drapeLoopsInto: the outline on the ground, up to the capacity (L15)', () => {
  const height = (e: number, n: number) => e / 10 + n / 100;
  const diamond = (e: number, n: number): Vec2[] => [
    { e: e + 50, n },
    { e: e + 100, n: n + 50 },
    { e: e + 50, n: n + 100 },
    { e, n: n + 50 },
  ];

  test('every point on the ground under it, lifted, in three.js coordinates (x = e, y = u, z = −n); each loop closed', () => {
    const out = new Float32Array(4 * 6);
    expect(drapeLoopsInto(out, 4, [diamond(0, 0)], 4, height)).toEqual({ loops: 1, segments: 4, clipped: 0 });
    expect(Array.from(out.subarray(0, 6))).toEqual([50, 9, -0, 100, 14.5, -50]);
    // The last segment ends where the first began.
    expect(Array.from(out.subarray(18, 24))).toEqual([0, 4.5, -50, 50, 9, -0]);
  });

  test('a loop that does not fit is left out whole, counted as clipped, and a later one that fits is still drawn', () => {
    const big = chaikin(diamond(0, 0), 1);
    const out = new Float32Array(10 * 6);
    expect(drapeLoopsInto(out, 10, [diamond(0, 0), big, diamond(500, 500)], 0, () => 0)).toEqual({ loops: 2, segments: 8, clipped: 8 });
    // The third loop follows the first directly: no open fragment of the second.
    expect(Array.from(out.subarray(24, 27))).toEqual([550, 0, -500]);
  });
});
