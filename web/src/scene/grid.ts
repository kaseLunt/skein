import type { Camera, OrthographicCamera } from 'three';
import type { TerrainHeader } from '../transport/types';
import type { StageRect } from '../ui/layout';
import type { UtmFrame } from '../ui/mgrs';
import { LIFT_M } from './boundaryLines';
import { footprintInto } from './contextRing';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { GRID_ALPHA, premixed } from './palette';
import { type WideLineStyle, type WideLines, disposeWideLines, followView, showWideLines, staticWideLines, uploadWideLines } from './wideLines';

/*
 * The MGRS grid (design §4.4 F16; D3; E7): zone 11's kilometer lines over the exercise area. ENU is the UTM grid less the
 * tile's origin (notes §5), so every line is a straight line in the map's frame and no projection is needed. 1 km, and
 * 100 m once 100 m spans 64 px; on the tactical map only; draped and drawn in paint order there (`followView`), so a tilt
 * keeps it on the ground; unobtrusive (1472H §5.17.21.1.15): between the contours and the roads in contrast. Off by
 * default; its labels are MGRS figures the label solver places at the lowest priority, each where its line, as drawn,
 * enters the visible stage.
 */

/** Closer than this, m per px, the grid steps by 100 m: where 100 m spans 64 px. */
export const GRID_FINE_MPP = 100 / 64;
/** A line is draped at this spacing, m: fine enough for the map's 30° tilt over Valley of Fire's relief. */
export const GRID_SAMPLE_M = 50;
/** A line's label stands this far along it inside the visible stage, px, clear of the stage's edge. */
export const GRID_LABEL_INSET_PX = 12;

/**
 * The grid's line: the contour ink premixed over lit terrain at `GRID_ALPHA`, above the contours and below the roads in
 * contrast, drawn opaque (a line joined from short pieces would bead translucent). It draws after the context ring and
 * before the roads and the boundary, which outrank it, so neither is cut where the grid meets it.
 */
export const GRID_STYLE: WideLineStyle = { color: premixed('contour', GRID_ALPHA, 'terrainLit'), widthPx: LINE_PX.grid, opacity: 1, renderOrder: 1, depthTest: true };

/** One grid line: its UTM easting or northing, m, and where that stands in the tile's ENU frame. */
export interface GridLine {
  utm: number;
  at: number;
}

/** The grid's step at `mpp` m per px. */
export function gridStep(mpp: number): 100 | 1000 {
  return mpp <= GRID_FINE_MPP ? 100 : 1000;
}

/** The lines every `step` m inside the tile's samples, its edges included, eastings (`e`) and northings (`n`). */
export function gridLines(tile: Pick<TerrainHeader, 'cols' | 'rows' | 'cell_m'>, frame: UtmFrame, step: number): { e: GridLine[]; n: GridLine[] } {
  const along = (origin: number, extent: number): GridLine[] => {
    const out: GridLine[] = [];
    for (let utm = Math.ceil(origin / step) * step; utm <= origin + extent; utm += step) out.push({ utm, at: utm - origin });
    return out;
  };
  return { e: along(frame.origin_easting, (tile.cols - 1) * tile.cell_m), n: along(frame.origin_northing, (tile.rows - 1) * tile.cell_m) };
}

/** A line's label: its figure within the 100 km square, two digits at 1 km (`22`), three at 100 m (`223`), as a map's margin prints them. */
export function gridFigure(utm: number, step: number): string {
  return step >= 1000 ? String(Math.floor(utm / 1000) % 100).padStart(2, '0') : String(Math.floor(utm / 100) % 1000).padStart(3, '0');
}

/** Whether the grid draws with `camera`: turned on, and on the tactical map, whose camera is orthographic; never in 3D (E7). */
export function drawsGrid(on: boolean, camera: Camera | null): boolean {
  return on && camera !== null && (camera as OrthographicCamera).isOrthographicCamera === true;
}

/**
 * A line's samples on the ground, three.js axes, three floats each: an easting (`axis` `e`, at e = `at`) from the tile's
 * south edge to its north, a northing from its west edge to its east, every `GRID_SAMPLE_M` m and at the far edge, each
 * `LIFT_M` above the ground under it, as the boundary is.
 */
export function gridSamples(tile: TerrainHeader, heights: Uint16Array, axis: 'e' | 'n', at: number): Float32Array {
  const extent = (axis === 'e' ? tile.rows - 1 : tile.cols - 1) * tile.cell_m;
  const count = Math.ceil(extent / GRID_SAMPLE_M) + 1;
  const out = new Float32Array(count * 3);
  for (let k = 0; k < count; k++) {
    const v = Math.min(k * GRID_SAMPLE_M, extent);
    const e = axis === 'e' ? at : v;
    const n = axis === 'e' ? v : at;
    out[k * 3] = e;
    out[k * 3 + 1] = heightAt(tile, heights, e, n) + LIFT_M;
    out[k * 3 + 2] = -n;
  }
  return out;
}

/**
 * `lines` draped from edge to edge (`gridSamples`), as line segments (three.js axes, six floats each, as `boundarySegments`
 * hands them to `staticWideLines`): the eastings' pieces in turn, then the northings'.
 */
export function gridSegments(tile: TerrainHeader, heights: Uint16Array, lines: { e: GridLine[]; n: GridLine[] }): Float32Array {
  const parts = [...lines.e.map((l) => gridSamples(tile, heights, 'e', l.at)), ...lines.n.map((l) => gridSamples(tile, heights, 'n', l.at))];
  const out = new Float32Array(parts.reduce((sum, p) => sum + Math.max(0, p.length / 3 - 1) * 6, 0));
  let o = 0;
  for (const p of parts) {
    for (let k = 0; k + 1 < p.length / 3; k++) {
      for (let j = 0; j < 6; j++) out[o + j] = p[k * 3 + j];
      o += 6;
    }
  }
  return out;
}

/*
 * Where the figures stand (Q18): one rule for both axes. Each figure is centred on its own line where that line comes into
 * the visible stage, a little way in, as a map's margin prints its figures; and each axis keeps to one pair of the stage's
 * edges, the pair its lines cross nearest to a right angle, so no edge carries both axes and a figure beside a line is
 * never read as naming the square. Seen north up, the eastings stand along the top and the northings down the left.
 */

/** A pair of the stage's edges an axis's figures stand at: the top and the bottom, or the left and the right. */
export type GridPair = 'tb' | 'lr';
/** The edge a figure stands at. */
export type GridEdge = 'top' | 'bottom' | 'left' | 'right';
/**
 * Each pair's two edges, in the order a figure tries them: its first place at the top or the left, then its other at the
 * bottom or the right, which it takes where the first is taken (Task 12c review I1).
 */
export const GRID_PAIR_EDGES: Readonly<Record<GridPair, readonly [GridEdge, GridEdge]>> = { tb: ['top', 'bottom'], lr: ['left', 'right'] };

/**
 * The axis whose figures take the top and the bottom (Q18), from an easting's direction on the screen, (ex, ey) px, and a
 * northing's, (nx, ny): the one whose lines run nearer upright, so they cross the top and the bottom nearer a right angle
 * than the other's do; the other takes the left and the right. A tie (both at 45°) gives the top and the bottom to the
 * eastings, as a map seen north up does.
 */
export function gridUprightAxis(ex: number, ey: number, nx: number, ny: number): 'e' | 'n' {
  return Math.abs(ey) / (Math.abs(ex) + Math.abs(ey)) >= Math.abs(ny) / (Math.abs(nx) + Math.abs(ny)) ? 'e' : 'n';
}

/** A point's depth into the visible stage `r` from `edge`, px: negative beyond that edge. */
function depthFrom(edge: GridEdge, r: StageRect, x: number, y: number): number {
  return edge === 'top' ? y - r.top : edge === 'bottom' ? r.bottom - y : edge === 'left' ? x - r.left : r.right - x;
}

/** Whether a point stands within `edge`'s span: between the other two edges. */
function inSpan(edge: GridEdge, r: StageRect, x: number, y: number): boolean {
  return edge === 'top' || edge === 'bottom' ? x >= r.left && x <= r.right : y >= r.top && y <= r.bottom;
}

/** Whether a point stands in the visible stage `r`, its edges included. */
function inStage(r: StageRect, x: number, y: number): boolean {
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/**
 * `gridFigureAt` from one edge: the line walked from its end beyond `edge` (or the nearer it), to where it comes into the
 * stage there, crossing the edge within its span or beginning inside the stage (the tile's edge in sight); then on along
 * it to the point `depth` px further in from that edge, which must lie in the stage, the line not leaving by a side first.
 */
function figureFrom(xy: Float64Array, count: number, r: StageRect, edge: GridEdge, depth: number, out: { x: number; y: number; edge: GridEdge }): boolean {
  const last = (count - 1) * 2;
  const forward = depthFrom(edge, r, xy[0], xy[1]) <= depthFrom(edge, r, xy[last], xy[last + 1]);
  // The depth from `edge` at which the figure's centre stands: NaN until the line has come in.
  let goal = Number.NaN;
  let px = 0;
  let py = 0;
  let pd = 0;
  for (let s = 0; s < count; s++) {
    const i = (forward ? s : count - 1 - s) * 2;
    const x = xy[i];
    const y = xy[i + 1];
    const d = depthFrom(edge, r, x, y);
    if (Number.isNaN(goal) && d >= 0) {
      if (s === 0) {
        // The line begins past the edge: it comes in at its end, if that stands in the stage; else by another edge.
        if (!inStage(r, x, y)) return false;
        goal = d + depth;
      } else {
        // It crosses the edge's line between the last point and this one: into the stage only within the edge's span.
        const t = -pd / (d - pd);
        if (!inSpan(edge, r, px + t * (x - px), py + t * (y - py))) return false;
        goal = depth;
      }
    }
    if (!Number.isNaN(goal)) {
      if (d >= goal) {
        const t = (goal - pd) / (d - pd);
        out.x = px + t * (x - px);
        out.y = py + t * (y - py);
        out.edge = edge;
        return inStage(r, out.x, out.y);
      }
      // Out by a side before the figure's depth: no room for it here.
      if (!inSpan(edge, r, x, y)) return false;
    }
    px = x;
    py = y;
    pd = d;
  }
  return false;
}

/**
 * Where a line's figure stands (Q18): its centre on the line as drawn, `count` points on the screen, px, (x, y) each in
 * `xy`, `depth` px in from the edge where the line comes into the visible stage `r`, at an edge of the axis's `pair`: the
 * top, else the bottom (`tb`); the left, else the right (`lr`). A line that comes in by neither edge of its pair, only
 * grazes a corner or leaves by a side before that depth gets none. The label layer passes the depth that puts the figure's
 * near side `GRID_LABEL_INSET_PX` and a slot's gap in. Writes `out` (the centre and the edge) and returns true; false for
 * none. Allocates nothing.
 */
export function gridFigureAt(xy: Float64Array, count: number, r: StageRect, pair: GridPair, depth: number, out: { x: number; y: number; edge: GridEdge }): boolean {
  const edges = GRID_PAIR_EDGES[pair];
  return gridFigureFrom(xy, count, r, edges[0], depth, out) || gridFigureFrom(xy, count, r, edges[1], depth, out);
}

/**
 * `gridFigureAt` at one `edge` alone: the place a figure takes where its line comes in by that edge. The label layer offers
 * a figure its pair's other edge this way, centred on its line there too, for when its first place is taken (Task 12c
 * review I1). Writes `out` and returns true; false for none. Allocates nothing.
 */
export function gridFigureFrom(xy: Float64Array, count: number, r: StageRect, edge: GridEdge, depth: number, out: { x: number; y: number; edge: GridEdge }): boolean {
  return count >= 2 && figureFrom(xy, count, r, edge, depth, out);
}

/*
 * Culled to the view (M1.5d Task 10; Task 4 review m-6). The 100 m step lays 42,230 segments over the tile, and drawing all
 * of them took a frame in software rendering from 152 to 383 ms, though a view at that scale shows about a kilometre of
 * the 10 km tile. So each frame draws only the segments on the ground the canvas can show: every line is straight in the
 * map's frame and draped in whole pieces of `GRID_SAMPLE_M`, so the pieces in a box are index ranges, copied to the front
 * of the GPU buffer when the box moves. The figures are the label layer's, read from the lines' samples (`gridFigureAt`),
 * and never depend on what is culled.
 */

/** The cull's margin past the canvas's ground, m: one sample, so a line at the canvas's edge keeps its width there. */
export const GRID_CULL_MARGIN_M = GRID_SAMPLE_M;
/** A box edge this close to a whole sample, in samples, snaps to it: unprojecting the canvas's corners leaves rounding. */
const SNAP_EPS = 1e-9;

/** How a step's segments lie, as `gridSegments` lays them: each easting at `e[i]` in `piecesE` pieces along the north, then each northing at `n[j]` in `piecesN` along the east. */
export interface GridLayout {
  e: Float64Array;
  n: Float64Array;
  piecesE: number;
  piecesN: number;
}

/** The layout of `lines`' segments on `tile` (`gridSegments`, `gridSamples`: a piece every `GRID_SAMPLE_M` m, the last to the far edge). */
export function gridLayout(tile: Pick<TerrainHeader, 'cols' | 'rows' | 'cell_m'>, lines: { e: GridLine[]; n: GridLine[] }): GridLayout {
  const pieces = (extent: number) => Math.ceil(extent / GRID_SAMPLE_M);
  return {
    e: Float64Array.from(lines.e, (l) => l.at),
    n: Float64Array.from(lines.n, (l) => l.at),
    piecesE: pieces((tile.rows - 1) * tile.cell_m),
    piecesN: pieces((tile.cols - 1) * tile.cell_m),
  };
}

/** The lines at `ats` (one axis, `pieces` each, from segment `first` of `all`) inside [a0, a1], each its pieces meeting [b0, b1], copied to `out` from float `o`; the floats written then. */
function cullAxis(all: Float32Array, first: number, ats: Float64Array, pieces: number, a0: number, a1: number, b0: number, b1: number, out: Float32Array, o: number): number {
  const lo = Math.max(0, Math.floor(b0 / GRID_SAMPLE_M));
  const hi = Math.min(pieces - 1, Math.floor(b1 / GRID_SAMPLE_M));
  if (!(lo <= hi)) return o;
  for (let i = 0; i < ats.length; i++) {
    if (!(ats[i] >= a0 && ats[i] <= a1)) continue;
    const to = (first + i * pieces + hi + 1) * 6;
    for (let j = (first + i * pieces + lo) * 6; j < to; j++) out[o++] = all[j];
  }
  return o;
}

/**
 * The segments of `all` (laid out as `layout`) on the ground in `box` (e0, e1, n0, n1, ENU m): each easting inside [e0, e1]
 * keeps its pieces that meet [n0, n1], and each northing inside [n0, n1] its pieces that meet [e0, e1], whole and in order,
 * copied to the front of `out`. Returns how many. Allocates nothing.
 */
export function cullGrid(all: Float32Array, layout: GridLayout, box: Float64Array, out: Float32Array): number {
  const o = cullAxis(all, 0, layout.e, layout.piecesE, box[0], box[1], box[2], box[3], out, 0);
  return cullAxis(all, layout.e.length * layout.piecesE, layout.n, layout.piecesN, box[2], box[3], box[0], box[1], out, o) / 6;
}

/** Scratch for `gridBoxInto`: the canvas's corners on the ground at two levels. */
const corners = new Float64Array(16);

/**
 * The box a frame culls the grid to, into `out` (e0, e1, n0, n1, ENU m): the ground under the canvas's four corners at the
 * grid's lowest and its highest level (`footprintInto`; a tilted map sees them apart, and every line lies between them),
 * widened by `GRID_CULL_MARGIN_M` and out to whole samples, so a pan within a sample leaves the box as it was. `camera`'s
 * matrices must be current. Allocates nothing.
 */
export function gridBoxInto(camera: Camera, low: number, high: number, out: Float64Array): Float64Array {
  footprintInto(camera, low, corners, 0);
  footprintInto(camera, high, corners, 8);
  let e0 = Infinity;
  let e1 = -Infinity;
  let n0 = Infinity;
  let n1 = -Infinity;
  for (let k = 0; k < 16; k += 2) {
    e0 = Math.min(e0, corners[k]);
    e1 = Math.max(e1, corners[k]);
    n0 = Math.min(n0, corners[k + 1]);
    n1 = Math.max(n1, corners[k + 1]);
  }
  const s = GRID_SAMPLE_M;
  const m = GRID_CULL_MARGIN_M;
  out[0] = Math.floor((e0 - m) / s + SNAP_EPS) * s;
  out[1] = Math.ceil((e1 + m) / s - SNAP_EPS) * s;
  out[2] = Math.floor((n0 - m) / s + SNAP_EPS) * s;
  out[3] = Math.ceil((n1 + m) / s - SNAP_EPS) * s;
  return out;
}

/**
 * One step of the grid as built: the lines the GPU draws (`lines`: the segments in view at the front of its buffer, which
 * holds them all), every segment of the step (`all`) and how they lie (`layout`), the lowest and the highest level a line
 * reaches (m, three.js up), and the box last culled to (NaN before the first) with the segments in it.
 */
export interface GridStepLines {
  lines: WideLines;
  all: Float32Array;
  layout: GridLayout;
  low: number;
  high: number;
  box: Float64Array;
  drawn: number;
}

/** `lines` draped on `tile` (`gridSegments`) as one step, every segment uploaded once; each frame then draws those in view (`showGrid`). */
export function gridStepLines(tile: TerrainHeader, heights: Uint16Array, lines: { e: GridLine[]; n: GridLine[] }): GridStepLines {
  const all = gridSegments(tile, heights, lines);
  let low = Infinity;
  let high = -Infinity;
  // Every point's level: the second of its three floats.
  for (let i = 1; i < all.length; i += 3) {
    low = Math.min(low, all[i]);
    high = Math.max(high, all[i]);
  }
  const w = staticWideLines(all, GRID_STYLE);
  return { lines: w, all, layout: gridLayout(tile, lines), low: Number.isFinite(low) ? low : 0, high: Number.isFinite(high) ? high : 0, box: new Float64Array(4).fill(Number.NaN), drawn: w.capacity };
}

/** The grid's two steps as drawn (`MgrsGrid`): each built the first time it is shown, and kept; null until then. */
export interface GridLayers {
  km: GridStepLines | null;
  fine: GridStepLines | null;
}

/**
 * Let the grid's built steps go (`MgrsGrid`, on a new session or unmount): each taken out of the scene and its GPU buffers
 * and material freed (the 100 m step's are about 1 MB), so the old tile's lines never draw over the new one and nothing
 * leaks; both steps are null again, to be built for the new tile.
 */
export function disposeGrid(layers: GridLayers): void {
  for (const s of [layers.km, layers.fine]) {
    if (!s) continue;
    s.lines.line.removeFromParent();
    disposeWideLines(s.lines);
  }
  layers.km = null;
  layers.fine = null;
}

/** Scratch for `showGrid`: this frame's box. */
const frameBox = new Float64Array(4);

/**
 * This frame's grid: the lines of `step`, where they are built, shown when the grid draws with `camera` (`drawsGrid`), in
 * paint order on the map (`followView`), only those on the ground the canvas shows (`gridBoxInto`, `cullGrid`: culled
 * and sent again only when that box moves); the other step hidden, and both while the grid is off or in 3D. Returns the
 * segments drawn. Every frame; allocates nothing.
 */
export function showGrid(layers: GridLayers, step: number, on: boolean, camera: Camera, width: number, height: number): number {
  const shown = drawsGrid(on, camera) ? (step === 100 ? layers.fine : layers.km) : null;
  if (layers.km) layers.km.lines.line.visible = layers.km === shown;
  if (layers.fine) layers.fine.lines.line.visible = layers.fine === shown;
  if (shown === null) return 0;
  const w = shown.lines;
  followView(w, camera);
  const box = gridBoxInto(camera, shown.low, shown.high, frameBox);
  if (box[0] !== shown.box[0] || box[1] !== shown.box[1] || box[2] !== shown.box[2] || box[3] !== shown.box[3]) {
    shown.box.set(box);
    shown.drawn = cullGrid(shown.all, shown.layout, box, w.positions);
    uploadWideLines(w, shown.drawn);
  }
  showWideLines(w, shown.drawn, width, height);
  return w.geometry.instanceCount;
}
