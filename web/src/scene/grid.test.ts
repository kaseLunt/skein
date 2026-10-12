import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import { contrast, parseHex } from '../ui/contrast';
import { LIFT_M } from './boundaryLines';
import { MAP_HEIGHT_M, MAP_MAX_TILT, placeMap } from './cameraMath';
import { heightAt } from './coords';
import {
  GRID_CULL_MARGIN_M,
  GRID_FINE_MPP,
  GRID_PAIR_EDGES,
  GRID_SAMPLE_M,
  GRID_STYLE,
  type GridEdge,
  type GridLayers,
  cullGrid,
  disposeGrid,
  drawsGrid,
  gridBoxInto,
  gridFigure,
  gridFigureAt,
  gridFigureFrom,
  gridLayout,
  gridLines,
  gridSamples,
  gridSegments,
  gridStep,
  gridStepLines,
  gridUprightAxis,
  showGrid,
} from './grid';
import { LINE_PX } from './lineWidths';
import { COLORS, GRID_ALPHA, premixed } from './palette';

const VALLEY = { cols: 1024, rows: 1024, cell_m: 10 };
const FRAME = { epsg: 32611, origin_easting: 717195, origin_northing: 4029385 };
const STAGE = { left: 272, top: 0, right: 1280, bottom: 744 };

test('the grid steps by 1 km, and by 100 m once 100 m spans 64 px (D3)', () => {
  expect(GRID_FINE_MPP).toBe(100 / 64);
  expect([13.8, 1.6, 1.5625, 1.5, 0.5].map(gridStep)).toEqual([1000, 1000, 100, 100, 100]);
});

test('lines stand on whole UTM kilometers inside the exercise area, as ENU offsets from the tile origin (notes §5)', () => {
  const km = gridLines(VALLEY, FRAME, 1000);
  expect(km.e.map((l) => l.utm)).toEqual([718000, 719000, 720000, 721000, 722000, 723000, 724000, 725000, 726000, 727000]);
  expect(km.n.map((l) => l.utm)).toEqual([4030000, 4031000, 4032000, 4033000, 4034000, 4035000, 4036000, 4037000, 4038000, 4039000]);
  expect([km.e[0].at, km.n[0].at]).toEqual([805, 615]);
  const fine = gridLines(VALLEY, FRAME, 100);
  expect([fine.e.length, fine.n.length, fine.e[0].utm, fine.e.at(-1)!.utm, fine.n.at(-1)!.utm]).toEqual([103, 103, 717200, 727400, 4039600]);
});

test('a line on the tile\'s far edge is drawn: the exercise area includes its edges', () => {
  // A tile whose far edge stands on a whole kilometer: 717,000 + 1,000 m, and 4,029,000 + 2,000 m.
  const tile = { cols: 101, rows: 201, cell_m: 10 };
  const lines = gridLines(tile, { epsg: 32611, origin_easting: 717_000, origin_northing: 4_029_000 }, 1000);
  expect([lines.e.map((l) => [l.utm, l.at]), lines.n.map((l) => [l.utm, l.at])]).toEqual([
    [
      [717000, 0],
      [718000, 1000],
    ],
    [
      [4029000, 0],
      [4030000, 1000],
      [4031000, 2000],
    ],
  ]);
});

test("a line's label is its MGRS figure within the square: two digits at 1 km, three at 100 m", () => {
  expect([gridFigure(718000, 1000), gridFigure(4034000, 1000), gridFigure(4030000, 1000), gridFigure(722300, 100), gridFigure(4039600, 100), gridFigure(700000, 1000)]).toEqual(['18', '34', '30', '223', '396', '00']);
});

/** How far (x, y) lies from the line through `count` points (x, y) of `xy`, px. */
function offLine(xy: Float64Array, count: number, x: number, y: number): number {
  let least = Infinity;
  for (let s = 0; s + 1 < count; s++) {
    const [ax, ay, bx, by] = [xy[s * 2], xy[s * 2 + 1], xy[s * 2 + 2], xy[s * 2 + 3]];
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    least = Math.min(least, Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay))));
  }
  return least;
}

/** A point's depth into `STAGE` from `edge`, px. */
const depthIn = (edge: GridEdge, x: number, y: number) => ({ top: y - STAGE.top, bottom: STAGE.bottom - y, left: x - STAGE.left, right: STAGE.right - x })[edge];

test("a figure stands centred on its own line where the line comes into the visible stage, at its axis's edge pair alone: the top, else the bottom; the left, else the right (Q18)", () => {
  const out: { x: number; y: number; edge: GridEdge } = { x: 0, y: 0, edge: 'top' };
  const line = (...p: number[]) => Float64Array.from(p);
  // Seen north up: an easting at x 600 from the top, its centre 30 px in; a northing at y 400 from the left, 40 px in.
  expect(gridFigureAt(line(600, 900, 600, -100), 2, STAGE, 'tb', 30, out)).toBe(true);
  expect(out).toEqual({ x: 600, y: 30, edge: 'top' });
  expect(gridFigureAt(line(100, 400, 1500, 400), 2, STAGE, 'lr', 40, out)).toBe(true);
  expect(out).toEqual({ x: 312, y: 400, edge: 'left' });
  // Written the other way round, the same.
  expect(gridFigureAt(line(600, -100, 600, 900), 2, STAGE, 'tb', 30, out)).toBe(true);
  expect(out).toEqual({ x: 600, y: 30, edge: 'top' });
  // Under the list (x 100, left of the stage at 272) it misses the stage: none.
  expect(gridFigureAt(line(100, -50, 100, 900), 2, STAGE, 'tb', 30, out)).toBe(false);
  // In by the left edge near the top-left corner and out through the bottom: never at the left, which is the other axis's;
  // at the bottom, 30 px up the line from where it leaves (441.5, 744).
  expect(gridFigureAt(line(200, 100, 500, 900), 2, STAGE, 'tb', 30, out)).toBe(true);
  expect(out).toEqual({ x: 430.25, y: 714, edge: 'bottom' });
  // Steep enough for the top and bottom, but in by the left edge 20 px below the corner (it meets the top's line at x 262,
  // left of the stage): never at the top, where its figure would stand beside the corner it came round; at the bottom.
  const corner = line(252, -10 * Math.sqrt(3), 752, 500 * Math.sqrt(3) - 10 * Math.sqrt(3));
  expect(gridFigureAt(corner, 2, STAGE, 'tb', 30, out)).toBe(true);
  expect([out.edge, out.y, Math.round(offLine(corner, 2, out.x, out.y) * 1e9)]).toEqual(['bottom', 714, 0]);
  // In by the left and out by the right: by neither edge of its pair, so none.
  expect(gridFigureAt(line(200, 100, 1400, 600), 2, STAGE, 'tb', 30, out)).toBe(false);
  // The tile's edge in sight (the whole tile at the fit): a line that begins inside comes in at its end, the figure 30 px on.
  expect(gridFigureAt(line(600, 50, 600, 700), 2, STAGE, 'tb', 30, out)).toBe(true);
  expect(out).toEqual({ x: 600, y: 80, edge: 'top' });
  // A corner it only grazes (in at the top at x 1270, out by the right edge 10 px down): no room for the figure.
  expect(gridFigureAt(line(1265, -5, 1285, 15), 2, STAGE, 'tb', 30, out)).toBe(false);
});

test("a line's figure may also stand at its pair's other edge, where the line comes in there too, centred on it at the same depth: the bottom for the top, the right for the left (Task 12c review I1)", () => {
  const out: { x: number; y: number; edge: GridEdge } = { x: 0, y: 0, edge: 'top' };
  const line = (...p: number[]) => Float64Array.from(p);
  // The pairs' edges in the order a figure tries them: its first place, then its other.
  expect(GRID_PAIR_EDGES).toEqual({ tb: ['top', 'bottom'], lr: ['left', 'right'] });
  // Seen north up: an easting at x 600 across the whole stage comes in at the bottom too, its centre 30 px up from it; a
  // northing at y 400, at the right, 40 px in.
  expect(gridFigureFrom(line(600, 900, 600, -100), 2, STAGE, 'bottom', 30, out)).toBe(true);
  expect(out).toEqual({ x: 600, y: 714, edge: 'bottom' });
  expect(gridFigureFrom(line(100, 400, 1500, 400), 2, STAGE, 'right', 40, out)).toBe(true);
  expect(out).toEqual({ x: 1240, y: 400, edge: 'right' });
  // At its first edge, the same place as `gridFigureAt` gives.
  expect(gridFigureFrom(line(600, 900, 600, -100), 2, STAGE, 'top', 30, out)).toBe(true);
  expect(out).toEqual({ x: 600, y: 30, edge: 'top' });
  // A slanting easting, in at the top and out by the right edge: no place at the bottom.
  expect(gridFigureFrom(line(1000, -100, 1400, 300), 2, STAGE, 'bottom', 30, out)).toBe(false);
  // A slanting one in at the top and out at the bottom: centred on it at each, 30 px in.
  const slant = line(500, -100, 700, 900);
  expect(gridFigureFrom(slant, 2, STAGE, 'bottom', 30, out)).toBe(true);
  expect([out.edge, out.y, Math.round(offLine(slant, 2, out.x, out.y) * 1e9)]).toEqual(['bottom', 714, 0]);
  // One point is no line.
  expect(gridFigureFrom(line(600, 300), 1, STAGE, 'top', 30, out)).toBe(false);
});

test('each axis takes the edge pair its lines cross nearest to a right angle: north up and turned 30°, the eastings the top and the bottom; turned 60° or 90°, the northings; a tie at 45° the eastings (Q18)', () => {
  // On the screen (y down), turned θ: north (an easting's way) at (sin θ, −cos θ), east (a northing's) at (cos θ, sin θ).
  const at = (deg: number) => {
    const r = (deg * Math.PI) / 180;
    return gridUprightAxis(Math.sin(r), -Math.cos(r), Math.cos(r), Math.sin(r));
  };
  expect([0, 30, 45, 60, 90, 120, 150, 180, -30, -60].map(at)).toEqual(['e', 'e', 'e', 'n', 'n', 'n', 'e', 'e', 'e', 'n']);
  // A tilt shortens the north on the screen and not the east: the axes no longer cross at a right angle, and each still
  // goes by its own lines' slope.
  expect(gridUprightAxis(0.2, -0.5, 1, 0.3)).toBe('e');
  expect(gridUprightAxis(0.5, -0.2, 0.3, 1)).toBe('n');
  // An exact tie, both axes at 45° on the screen to the last bit: the eastings (Task 12c review M4).
  expect([gridUprightAxis(1, -1, 1, 1), gridUprightAxis(-3, -3, 3, -3)]).toEqual(['e', 'e']);
});

test('on a map turned 30°, 45° and 60°, no edge carries both axes, and each figure centre lies on its own line at the depth from its edge (Q18)', () => {
  const [cx, cy] = [(STAGE.left + STAGE.right) / 2, (STAGE.top + STAGE.bottom) / 2];
  for (const deg of [0, 30, 45, 60]) {
    const r = (deg * Math.PI) / 180;
    const dir = { e: [Math.sin(r), -Math.cos(r)], n: [Math.cos(r), Math.sin(r)] };
    const upright = gridUprightAxis(dir.e[0], dir.e[1], dir.n[0], dir.n[1]);
    const edges = { e: new Set<GridEdge>(), n: new Set<GridEdge>() };
    for (const axis of ['e', 'n'] as const) {
      const [dx, dy] = dir[axis];
      const pair = axis === upright ? 'tb' : 'lr';
      const depth = pair === 'tb' ? 26 : 36;
      // Lines 100 px apart across the stage, each 4,000 px long through its offset from the stage's centre.
      for (let k = -9; k <= 9; k++) {
        const [ox, oy] = [cx - dy * 100 * k, cy + dx * 100 * k];
        const xy = Float64Array.from([ox - dx * 2000, oy - dy * 2000, ox + dx * 2000, oy + dy * 2000]);
        const out: { x: number; y: number; edge: GridEdge } = { x: 0, y: 0, edge: 'top' };
        if (!gridFigureAt(xy, 2, STAGE, pair, depth, out)) continue;
        edges[axis].add(out.edge);
        expect(offLine(xy, 2, out.x, out.y), `${deg}° ${axis} ${k}`).toBeLessThan(1e-9);
        expect(depthIn(out.edge, out.x, out.y), `${deg}° ${axis} ${k}`).toBeCloseTo(depth, 9);
        expect(out.edge === 'top' || out.edge === 'bottom').toBe(pair === 'tb');
      }
    }
    expect([edges.e.size > 0, edges.n.size > 0], `${deg}°: figures on both axes`).toEqual([true, true]);
    expect([...edges.e].filter((x) => edges.n.has(x)), `${deg}°: an edge carrying both axes`).toEqual([]);
  }
});

test("on a tilted map a line bends with the ground it lies on: its figure's centre stands on the line as drawn, the depth in from where it comes in; a line that leaves by a side first gives none there (E7; Review Focus 3; Q18)", () => {
  const out: { x: number; y: number; edge: GridEdge } = { x: 0, y: 0, edge: 'top' };
  // An easting's samples on the screen, south (bottom) to north (top): it runs straight up at x 600, then jogs to x 640
  // as a ridge carries it, from y 60 up past the stage's top. Its figure stands 30 px down from the top, on the jog.
  const xy = Float64Array.from([600, 900, 600, 300, 600, 60, 640, -40]);
  expect(gridFigureAt(xy, 4, STAGE, 'tb', 30, out)).toBe(true);
  // The jog from (640, −40) to (600, 60) reaches y 30 at t = 0.7: x 612.
  expect([Math.round(out.x * 1e9) / 1e9, out.y, out.edge]).toEqual([612, 30, 'top']);
  expect(offLine(xy, 4, out.x, out.y)).toBeLessThan(1e-9);
  // The same samples written north to south: the walk starts from the end beyond the edge either way.
  const again: { x: number; y: number; edge: GridEdge } = { x: 0, y: 0, edge: 'top' };
  expect(gridFigureAt(Float64Array.from([640, -40, 600, 60, 600, 300, 600, 900]), 4, STAGE, 'tb', 30, again)).toBe(true);
  expect(again).toEqual(out);
  // A piece shorter than the depth: measured across samples (in at (600, 0), the first piece holds 5 px of the 30).
  expect(gridFigureAt(Float64Array.from([600, -5, 600, 5, 600, 100]), 3, STAGE, 'tb', 30, out)).toBe(true);
  expect(out).toEqual({ x: 600, y: 30, edge: 'top' });
  // In at the top near the right corner, out by the right edge before 30 px: none at the top; it comes back by the bottom.
  const dips = Float64Array.from([1275, -5, 1275, 5, 1290, 20, 1290, 200, 1200, 260, 1200, 900]);
  expect(gridFigureAt(dips, 6, STAGE, 'tb', 30, out)).toBe(true);
  expect(out).toEqual({ x: 1200, y: 714, edge: 'bottom' });
  // In at the top near the right corner, out by the right edge at 10 px and back in at 20, short of the 30: still none at
  // the top, though the point 30 px down lies in the stage, since the figure would stand beside where the line left
  // (Task 12c review M4).
  const back = Float64Array.from([1275, -5, 1275, 5, 1290, 10, 1270, 20, 1270, 100]);
  expect(gridFigureFrom(back, 5, STAGE, 'top', 30, out)).toBe(false);
});

test("the figures' walk keeps no module-level `let`, which V8 boxes on every write (Task 4 review m-6)", () => {
  const code = readFileSync(new URL('./grid.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
  expect(code.match(/^let /gm)).toBeNull();
});

/** A small tile, 300 × 200 m in 100 m cells, its ground rising east and north. */
const SMALL: TerrainHeader = { format: 'skein-terrain-v1', name: 'test', cols: 4, rows: 3, cell_m: 100, height_scale_m: 1, height_offset_m: 500, heights: '' };
const SMALL_HEIGHTS = Uint16Array.from([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110]);

test('a line is draped from edge to edge every GRID_SAMPLE_M m and at both ends, LIFT_M above the ground, in three.js axes', () => {
  expect(GRID_SAMPLE_M).toBe(50);
  // An easting at e 130: north from 0 to 200 m, five samples.
  const e = gridSamples(SMALL, SMALL_HEIGHTS, 'e', 130);
  const want = [0, 50, 100, 150, 200].flatMap((n) => [130, heightAt(SMALL, SMALL_HEIGHTS, 130, n) + LIFT_M, -n]);
  expect(Array.from(e)).toEqual(want.map((v) => Math.fround(v)));
  // A northing at n 75: east from 0 to 300 m, seven samples, the last on the far edge.
  const n = gridSamples(SMALL, SMALL_HEIGHTS, 'n', 75);
  expect([n.length / 3, n[0], n[2], n.at(-3), n.at(-1)]).toEqual([7, 0, -75, 300, -75]);
  // An extent not a multiple of 50 m keeps its far end: Valley of Fire's 10,230 m in 205 pieces.
  const valley = { ...SMALL, cols: 1024, rows: 1024, cell_m: 10 };
  const flat = new Uint16Array(1024 * 1024);
  const s = gridSamples(valley, flat, 'e', 805);
  expect([s.length / 3, s.at(-1), s.at(-4)]).toEqual([206, -10230, -10200]);
  // As segments, six floats each, the line's pieces in turn: 20 kilometer lines of 205 pieces.
  const segs = gridSegments(valley, flat, gridLines(valley, FRAME, 1000));
  expect(segs.length / 6).toBe(20 * 205);
  expect(Array.from(segs.subarray(0, 12))).toEqual([805, 500 + LIFT_M, -0, 805, 500 + LIFT_M, -50, 805, 500 + LIFT_M, -50, 805, 500 + LIFT_M, -100]);
});

test("the grid's line: the contour ink premixed over lit terrain at GRID_ALPHA, a road's width, drawn opaque before the roads and the boundary (D3)", () => {
  expect(GRID_ALPHA).toBe(0.45);
  expect(LINE_PX.grid).toBe(1.5);
  expect(GRID_STYLE).toEqual({ color: premixed('contour', GRID_ALPHA, 'terrainLit'), widthPx: LINE_PX.grid, opacity: 1, renderOrder: 1, depthTest: true });
  // 1.67:1 on lit terrain, as the palette's comment says.
  expect(contrast(parseHex(GRID_STYLE.color), parseHex(COLORS.terrainLit)).toFixed(2)).toBe('1.67');
});

/** The map's camera: orthographic, straight down over (`e`, `n`), `mpp` m per px on an 800 × 600 stage; (500, 500) at 1 m per px by default. */
function mapCamera(e = 500, n = 500, mpp = 1): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-400 * mpp, 400 * mpp, 300 * mpp, -300 * mpp, 1, 10_000);
  camera.position.set(e, 5000, -n);
  camera.up.set(0, 0, -1);
  camera.lookAt(e, 0, -n);
  camera.updateMatrixWorld();
  return camera;
}

test('the grid draws on the tactical map only, when turned on: never in 3D (E7)', () => {
  const persp = new THREE.PerspectiveCamera();
  expect([drawsGrid(true, mapCamera()), drawsGrid(false, mapCamera()), drawsGrid(true, persp), drawsGrid(true, null)]).toEqual([true, false, false, false]);
});

test('each frame shows the step the scale asks for, drawn in paint order on the map; the other step, 3D and the toggle off draw nothing', () => {
  const flat = new Uint16Array(SMALL.cols * SMALL.rows);
  const lines = { e: [{ utm: 0, at: 100 }], n: [{ utm: 0, at: 100 }] };
  const km = gridStepLines(SMALL, flat, lines);
  const fine = gridStepLines(SMALL, flat, { e: [...lines.e, { utm: 0, at: 200 }], n: lines.n });
  const layers: GridLayers = { km, fine };
  const shown = () => [km.lines.line.visible, fine.lines.line.visible];
  // The whole small tile in view.
  const over = mapCamera(150, 100);
  // On the map: the kilometer lines, all of them in view, in paint order (`followView`: no depth test, no offset).
  expect(showGrid(layers, 1000, true, over, 800, 600)).toBe(km.lines.capacity);
  expect([shown(), km.lines.material.depthTest, km.lines.material.polygonOffset, km.lines.geometry.instanceCount]).toEqual([[true, false], false, false, km.lines.capacity]);
  expect(km.lines.material.resolution.toArray()).toEqual([800, 600]);
  // Closer: the 100 m lines instead.
  expect(showGrid(layers, 100, true, over, 800, 600)).toBe(fine.lines.capacity);
  expect(shown()).toEqual([false, true]);
  // In 3D, or turned off: nothing.
  expect(showGrid(layers, 100, true, new THREE.PerspectiveCamera(), 800, 600)).toBe(0);
  expect(shown()).toEqual([false, false]);
  expect(showGrid(layers, 1000, false, over, 800, 600)).toBe(0);
  expect(shown()).toEqual([false, false]);
  // A step not built yet draws nothing until it is.
  expect(showGrid({ km: null, fine: null }, 1000, true, over, 800, 600)).toBe(0);
});

test("a step's segments lie as `gridSegments` lays them: each easting in its pieces along the north, then each northing along the east, every GRID_SAMPLE_M m", () => {
  const lines = { e: [{ utm: 0, at: 100 }, { utm: 0, at: 200 }], n: [{ utm: 0, at: 100 }] };
  const layout = gridLayout(SMALL, lines);
  expect([Array.from(layout.e), Array.from(layout.n), layout.piecesE, layout.piecesN]).toEqual([[100, 200], [100], 4, 6]);
  expect(gridSegments(SMALL, new Uint16Array(12), lines).length / 6).toBe(2 * 4 + 6);
  // Valley of Fire's 10,230 m in 205 pieces, as `gridSamples` drapes them.
  const valley = gridLayout({ cols: 1024, rows: 1024, cell_m: 10 }, gridLines(VALLEY, FRAME, 100));
  expect([valley.e.length, valley.n.length, valley.piecesE, valley.piecesN]).toEqual([103, 103, 205, 205]);
});

test('only the segments in view are drawn: each line inside the box keeps the whole pieces of it that meet the box, in order, and nothing else (M1.5d Task 10; Task 4 review m-6)', () => {
  const heights = Uint16Array.from({ length: 12 }, (_, i) => i * 3);
  const lines = { e: [{ utm: 0, at: 100 }, { utm: 0, at: 200 }], n: [{ utm: 0, at: 100 }] };
  const all = gridSegments(SMALL, heights, lines);
  const layout = gridLayout(SMALL, lines);
  const out = new Float32Array(all.length);
  const segs = (from: number, count: number) => Array.from(all.subarray(from * 6, (from + count) * 6));
  const kept = (n: number) => Array.from(out.subarray(0, n * 6));
  // The east half, near the south edge: the easting at 200's first two pieces (0–50 m and 50–100 m north); no northing.
  let n = cullGrid(all, layout, Float64Array.from([150, 300, 0, 60]), out);
  expect([n, kept(n)]).toEqual([2, segs(4, 2)]);
  // A band across the middle: both eastings' pieces about 100 m north, and the whole northing at 100.
  n = cullGrid(all, layout, Float64Array.from([0, 300, 90, 110]), out);
  expect([n, kept(n)]).toEqual([10, [...segs(1, 2), ...segs(5, 2), ...segs(8, 6)]]);
  // The whole tile, and more: every segment, as laid out.
  n = cullGrid(all, layout, Float64Array.from([-10, 310, -10, 210]), out);
  expect([n, kept(n)]).toEqual([14, Array.from(all)]);
  // Off the tile: none.
  expect(cullGrid(all, layout, Float64Array.from([400, 500, 0, 200]), out)).toBe(0);
});

test("the box a frame culls to: the ground under the canvas's corners at the grid's lowest and highest level, widened by a margin and out to whole samples, so a pan inside a sample culls nothing again", () => {
  expect(GRID_CULL_MARGIN_M).toBe(GRID_SAMPLE_M);
  const box = new Float64Array(4);
  // Straight down over (500, 500) at 1 m per px: the canvas spans 100–900 m east and 200–800 m north at any level.
  expect(Array.from(gridBoxInto(mapCamera(), 400, 600, box))).toEqual([50, 950, 150, 850]);
  // A few metres over: out to the same whole samples.
  expect(Array.from(gridBoxInto(mapCamera(503, 498), 400, 600, box))).toEqual([50, 1000, 100, 850]);
  // Turned 90°: the canvas's 800 px run north and its 600 px east.
  const turned = mapCamera();
  turned.up.set(1, 0, 0);
  turned.lookAt(500, 0, -500);
  turned.updateMatrixWorld();
  expect(Array.from(gridBoxInto(turned, 400, 600, box))).toEqual([150, 850, 50, 950]);
  // Tilted, the levels see different ground: the box takes both.
  const tilted = mapCamera();
  tilted.position.set(500, 5000, -500 + 5000 * Math.tan(Math.PI / 6));
  tilted.lookAt(500, 0, -500);
  tilted.updateMatrixWorld();
  const [low, high] = [Array.from(gridBoxInto(tilted, 0, 0, box)), Array.from(gridBoxInto(tilted, 600, 600, new Float64Array(4)))];
  const both = Array.from(gridBoxInto(tilted, 0, 600, new Float64Array(4)));
  expect(both).toEqual([Math.min(low[0], high[0]), Math.max(low[1], high[1]), Math.min(low[2], high[2]), Math.max(low[3], high[3])]);
  expect(both[3] - both[2]).toBeGreaterThan(low[3] - low[2]);
});

test('at the 100 m step a frame draws the segments in view, well under the step\'s all; the view moving culls again, and a still view uploads nothing (M1.5d Task 10; Task 4 review m-6)', () => {
  const valley = { ...SMALL, cols: 1024, rows: 1024, cell_m: 10 };
  const flat = new Uint16Array(1024 * 1024);
  const fine = gridStepLines(valley, flat, gridLines(valley, FRAME, 100));
  expect(fine.lines.capacity).toBe(42_230);
  const layers: GridLayers = { km: null, fine };
  // 1.5 m per px over the tile's middle: about 1.2 by 0.9 km of 10.2 km square.
  const camera = mapCamera(5115, 5115, 1.5);
  const drawn = showGrid(layers, 100, true, camera, 800, 600);
  expect([drawn > 0, drawn < 42_230 / 20]).toEqual([true, true]);
  // What it drew is what the cull keeps, at the front of the buffer, uploaded.
  const want = new Float32Array(fine.all.length);
  const n = cullGrid(fine.all, fine.layout, gridBoxInto(camera, fine.low, fine.high, new Float64Array(4)), want);
  expect([n, Array.from(fine.lines.positions.subarray(0, n * 6)).every((v, i) => v === want[i]), fine.lines.geometry.instanceCount]).toEqual([drawn, true, drawn]);
  const data = (fine.lines.geometry.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute).data;
  const version = data.version;
  // The same view again: nothing culled or sent.
  expect(showGrid(layers, 100, true, camera, 800, 600)).toBe(drawn);
  expect(data.version).toBe(version);
  // Moved a kilometre east: culled again and sent.
  showGrid(layers, 100, true, mapCamera(6115, 5115, 1.5), 800, 600);
  expect(data.version).toBeGreaterThan(version);
  // Then a kilometre north alone, the box's east and west edges unchanged: culled again and sent, the new ground's segments
  // drawn (Task 10 review m-2).
  const east = data.version;
  const north = mapCamera(6115, 6115, 1.5);
  const n2 = showGrid(layers, 100, true, north, 800, 600);
  const want2 = new Float32Array(fine.all.length);
  expect([data.version > east, n2, cullGrid(fine.all, fine.layout, gridBoxInto(north, fine.low, fine.high, new Float64Array(4)), want2)]).toEqual([true, n2, n2]);
  expect(Array.from(fine.lines.positions.subarray(0, n2 * 6)).every((v, i) => v === want2[i])).toBe(true);
});

/** A small deterministic generator for the views and the relief below. */
function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

/** Whether the screen segment (ax, ay)–(bx, by), px, meets [−pad, w + pad] × [−pad, h + pad] (Liang–Barsky). */
function meetsCanvas(ax: number, ay: number, bx: number, by: number, w: number, h: number, pad: number): boolean {
  let [t0, t1] = [0, 1];
  const clipEdge = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  const [dx, dy] = [bx - ax, by - ay];
  return clipEdge(-dx, ax + pad) && clipEdge(dx, w + pad - ax) && clipEdge(-dy, ay + pad) && clipEdge(dy, h + pad - ay);
}

test("a step's levels are its lines' lowest and highest points over the ground, so a tilted, turned map over relief draws every segment it shows, at the tile's edges and corners too (Task 10 review m-2)", () => {
  // 2.55 km of ridges several hundred metres high, as Valley of Fire's.
  const N = 256;
  const tile: TerrainHeader = { format: 'skein-terrain-v1', name: 'relief', cols: N, rows: N, cell_m: 10, height_scale_m: 0.25, height_offset_m: 400, heights: '' };
  const rnd = lcg(12345);
  const heights = Uint16Array.from({ length: N * N }, (_, i) => Math.round(1200 + 900 * Math.sin((i % N) / 17) * Math.cos(Math.floor(i / N) / 23) + 600 * Math.sin((i % N) + Math.floor(i / N)) / 3 + 200 * rnd()));
  const lines = gridLines(tile, { epsg: 32611, origin_easting: 717_000, origin_northing: 4_029_000 }, 100);
  const s = gridStepLines(tile, heights, lines);
  // The levels: every draped point's, the ground's lowest and highest along the lines, each LIFT_M above it.
  const all = gridSegments(tile, heights, lines);
  const ys = Array.from({ length: all.length / 3 }, (_, k) => all[k * 3 + 1]);
  expect([s.low, s.high]).toEqual([Math.min(...ys), Math.max(...ys)]);
  expect(s.high - s.low).toBeGreaterThan(300);
  // Random map views, tilted up to the map's limit and turned any way, over the tile, its edges and corners, and past them:
  // every segment whose projection meets the canvas (padded by half the line and a pixel) is among those drawn.
  const layers: GridLayers = { km: null, fine: s };
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 100, 2 * MAP_HEIGHT_M);
  const [p, q] = [new THREE.Vector3(), new THREE.Vector3()];
  const misses: string[] = [];
  let visible = 0;
  for (let k = 0; k < 80; k++) {
    const [w, h] = [Math.round(400 + rnd() * 1200), Math.round(300 + rnd() * 600)];
    Object.assign(camera, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 });
    const mpp = 0.3 + rnd() * 1.2;
    const pick = () => (rnd() < 0.4 ? (rnd() < 0.5 ? 0 : 2550) + (rnd() - 0.5) * 400 : rnd() * 2550);
    const [e, n] = [pick(), pick()];
    const polar = rnd() < 0.5 ? MAP_MAX_TILT : rnd() * MAP_MAX_TILT;
    placeMap(camera, { target: [e, 400 + rnd() * 600, -n], distance: MAP_HEIGHT_M, polar, azimuth: rnd() * 2 * Math.PI }, mpp);
    const drawn = showGrid(layers, 100, true, camera, w, h);
    const kept = new Set<string>();
    for (let i = 0; i < drawn; i++) kept.add(s.lines.positions.subarray(i * 6, i * 6 + 6).join(','));
    for (let i = 0; i < all.length / 6; i++) {
      p.set(all[i * 6], all[i * 6 + 1], all[i * 6 + 2]).project(camera);
      q.set(all[i * 6 + 3], all[i * 6 + 4], all[i * 6 + 5]).project(camera);
      if (!meetsCanvas(((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h, ((q.x + 1) / 2) * w, ((1 - q.y) / 2) * h, w, h, 0.75 + 1)) continue;
      visible++;
      if (!kept.has(all.subarray(i * 6, i * 6 + 6).join(','))) misses.push(`view ${k} segment ${i}`);
    }
  }
  expect(misses.slice(0, 5)).toEqual([]);
  expect(visible).toBeGreaterThan(5000);
});

test("a new session lets the grid go: both steps out of the scene, their buffers and materials freed, built again for the new tile (Task 4 review m-3)", () => {
  const flat = new Uint16Array(SMALL.cols * SMALL.rows);
  const lines = { e: [{ utm: 0, at: 100 }], n: [{ utm: 0, at: 100 }] };
  const [kmStep, fineStep] = [gridStepLines(SMALL, flat, lines), gridStepLines(SMALL, flat, lines)];
  const [km, fine] = [kmStep.lines, fineStep.lines];
  const group = new THREE.Group();
  group.add(km.line, fine.line);
  const freed: string[] = [];
  for (const [name, w] of [['km', km], ['fine', fine]] as const) {
    w.geometry.addEventListener('dispose', () => freed.push(`${name} geometry`));
    w.material.addEventListener('dispose', () => freed.push(`${name} material`));
  }
  const layers: GridLayers = { km: kmStep, fine: fineStep };
  disposeGrid(layers);
  expect([layers.km, layers.fine, group.children.length, freed.sort()]).toEqual([null, null, 0, ['fine geometry', 'fine material', 'km geometry', 'km material']]);
  // Nothing built: nothing to free.
  disposeGrid(layers);
  expect(freed).toHaveLength(4);
  // The layer runs it as its session effect's cleanup, so a new session, or unmount, lets the old tile's lines go.
  const layer = readFileSync(new URL('./MgrsGrid.tsx', import.meta.url), 'utf8');
  expect(layer).toMatch(/useEffect\(\(\) => \{\s*const (\w+) = layers\.current;\s*return \(\) => disposeGrid\(\1\);\s*\}, \[session\]\);/);
});
