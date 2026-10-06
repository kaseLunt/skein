import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import { contrast, parseHex } from '../ui/contrast';
import { LIFT_M } from './boundaryLines';
import { heightAt } from './coords';
import {
  GRID_FINE_MPP,
  GRID_SAMPLE_M,
  GRID_STYLE,
  type GridLayers,
  disposeGrid,
  drawsGrid,
  gridFigure,
  gridLabelAnchor,
  gridLineAnchor,
  gridLines,
  gridSamples,
  gridSegments,
  gridStep,
  showGrid,
} from './grid';
import { LINE_PX } from './lineWidths';
import { COLORS, GRID_ALPHA, premixed } from './palette';
import { staticWideLines } from './wideLines';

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

test("a label stands where its line enters the visible stage, from the top for an easting and from the left for a northing, inset along the line; none for a line that misses the stage (E7; Review Focus 3)", () => {
  const out = { x: 0, y: 0 };
  expect(gridLabelAnchor(600, 900, 600, -100, STAGE, 12, 'top', out)).toBe(true);
  expect(out).toEqual({ x: 600, y: 12 });
  expect(gridLabelAnchor(100, 400, 1500, 400, STAGE, 12, 'left', out)).toBe(true);
  expect(out).toEqual({ x: 284, y: 400 });
  // A turned map: the line runs diagonally; the end with the smaller y is where it enters from the top.
  expect(gridLabelAnchor(272 + 744, 744, 272, 0, STAGE, 0, 'top', out)).toBe(true);
  expect(out).toEqual({ x: 272, y: 0 });
  expect(gridLabelAnchor(100, -50, 100, 900, STAGE, 12, 'top', out)).toBe(false);
  // A line that only grazes a corner leaves no room for its label.
  expect(gridLabelAnchor(1270, -10, 1290, 10, STAGE, 12, 'top', out)).toBe(false);
});

test("on a tilted map a line bends with the ground it lies on: its label stands on the line as drawn, where that enters the stage, inset along it; a run too short for the label gives none (E7; Review Focus 3)", () => {
  const out = { x: 0, y: 0 };
  // An easting's samples on the screen, south (bottom) to north (top): it runs straight up at x 600, then jogs to x 640
  // as a ridge carries it, from y 60 up past the stage's top. Its label stands 12 px down the jog's part inside the stage.
  const xy = Float64Array.from([600, 900, 600, 300, 600, 60, 640, -40]);
  expect(gridLineAnchor(xy, 4, STAGE, 12, 'top', out)).toBe(true);
  // Where the jog meets y 0: 40 px across over 100 px up, from (600, 60), at t = 0.6: (624, 0); then 12 px back along it.
  const [ux, uy] = [-40 / Math.hypot(40, 100), 100 / Math.hypot(40, 100)];
  expect([out.x, out.y].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([624 + 12 * ux, 12 * uy].map((v) => Math.round(v * 1e6) / 1e6));
  // The same samples written north to south: the walk starts from the end nearer the top either way.
  const reversed = Float64Array.from([640, -40, 600, 60, 600, 300, 600, 900]);
  const again = { x: 0, y: 0 };
  expect(gridLineAnchor(reversed, 4, STAGE, 12, 'top', again)).toBe(true);
  expect(again).toEqual(out);
  // A line that dips into the stage for less than two insets (a corner) and leaves: no label there; it comes back later
  // and is labelled where it comes back.
  const dips = Float64Array.from([1290, 2, 1275, 5, 1290, 8, 1290, 200, 1200, 260, 1200, 900]);
  expect(gridLineAnchor(dips, 6, STAGE, 12, 'top', out)).toBe(true);
  expect(out.y).toBeGreaterThan(200);
  // Two points are the straight line `gridLabelAnchor` reads.
  expect(gridLineAnchor(Float64Array.from([600, 900, 600, -100]), 2, STAGE, 12, 'top', out)).toBe(true);
  expect(out).toEqual({ x: 600, y: 12 });
  expect(gridLineAnchor(Float64Array.from([100, -50, 100, 900]), 2, STAGE, 12, 'top', out)).toBe(false);
});

// The review's two tests (Task 4 review m-2; its U1 and U2): the anchor's two room rules.
test('a line inside the stage for more than one inset but less than two gets no label: no room for its figure (U1)', () => {
  const out = { x: 0, y: 0 };
  // From (1265, −5) to (1285, 15): in through the top at (1270, 0), out through the right edge at (1280, 10), 14.1 px inside.
  expect(gridLabelAnchor(1265, -5, 1285, 15, STAGE, 12, 'top', out)).toBe(false);
});

test('an entry piece shorter than the inset: the figure stands the inset from the entry, measured across samples (U2)', () => {
  const out = { x: 0, y: 0 };
  // In at (600, 0); the first piece holds 5 px of the 12, the next the other 7.
  expect(gridLineAnchor(Float64Array.from([600, -5, 600, 5, 600, 100]), 3, STAGE, 12, 'top', out)).toBe(true);
  expect(out).toEqual({ x: 600, y: 12 });
});

test("the anchor's clip keeps its scratch typed: no module-level `let`, which V8 boxes on every write (Task 4 review m-6)", () => {
  const code = readFileSync(new URL('./grid.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
  expect(code.match(/^let /gm)).toBeNull();
  expect(code).toMatch(/^const clipT = new Float64Array\(2\);$/m);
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

/** The map's camera: orthographic, straight down over (500, 500), 1 m per px on an 800 × 600 stage. */
function mapCamera(): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 10_000);
  camera.position.set(500, 5000, -500);
  camera.up.set(0, 0, -1);
  camera.lookAt(500, 0, -500);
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
  const km = staticWideLines(gridSegments(SMALL, flat, lines), GRID_STYLE);
  const fine = staticWideLines(gridSegments(SMALL, flat, { e: [...lines.e, { utm: 0, at: 200 }], n: lines.n }), GRID_STYLE);
  const layers: GridLayers = { km, fine };
  const shown = () => [km.line.visible, fine.line.visible];
  // On the map: the kilometer lines, all of them, in paint order (`followView`: no depth test, no offset).
  expect(showGrid(layers, 1000, true, mapCamera(), 800, 600)).toBe(km.capacity);
  expect([shown(), km.material.depthTest, km.material.polygonOffset, km.geometry.instanceCount]).toEqual([[true, false], false, false, km.capacity]);
  expect(km.material.resolution.toArray()).toEqual([800, 600]);
  // Closer: the 100 m lines instead.
  expect(showGrid(layers, 100, true, mapCamera(), 800, 600)).toBe(fine.capacity);
  expect(shown()).toEqual([false, true]);
  // In 3D, or turned off: nothing.
  expect(showGrid(layers, 100, true, new THREE.PerspectiveCamera(), 800, 600)).toBe(0);
  expect(shown()).toEqual([false, false]);
  expect(showGrid(layers, 1000, false, mapCamera(), 800, 600)).toBe(0);
  expect(shown()).toEqual([false, false]);
  // A step not built yet draws nothing until it is.
  expect(showGrid({ km: null, fine: null }, 1000, true, mapCamera(), 800, 600)).toBe(0);
});

test("a new session lets the grid go: both steps out of the scene, their buffers and materials freed, built again for the new tile (Task 4 review m-3)", () => {
  const flat = new Uint16Array(SMALL.cols * SMALL.rows);
  const lines = { e: [{ utm: 0, at: 100 }], n: [{ utm: 0, at: 100 }] };
  const [km, fine] = [staticWideLines(gridSegments(SMALL, flat, lines), GRID_STYLE), staticWideLines(gridSegments(SMALL, flat, lines), GRID_STYLE)];
  const group = new THREE.Group();
  group.add(km.line, fine.line);
  const freed: string[] = [];
  for (const [name, w] of [['km', km], ['fine', fine]] as const) {
    w.geometry.addEventListener('dispose', () => freed.push(`${name} geometry`));
    w.material.addEventListener('dispose', () => freed.push(`${name} material`));
  }
  const layers: GridLayers = { km, fine };
  disposeGrid(layers);
  expect([layers.km, layers.fine, group.children.length, freed.sort()]).toEqual([null, null, 0, ['fine geometry', 'fine material', 'km geometry', 'km material']]);
  // Nothing built: nothing to free.
  disposeGrid(layers);
  expect(freed).toHaveLength(4);
  // The layer runs it as its session effect's cleanup, so a new session, or unmount, lets the old tile's lines go.
  const layer = readFileSync(new URL('./MgrsGrid.tsx', import.meta.url), 'utf8');
  expect(layer).toMatch(/useEffect\(\(\) => \{\s*const (\w+) = layers\.current;\s*return \(\) => disposeGrid\(\1\);\s*\}, \[session\]\);/);
});
