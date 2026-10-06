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

/**
 * The part of the segment `clip` kept last, as parameters along it, [from, to]: module scratch, so a clip allocates
 * nothing. Typed, not a pair of module `let`s: V8 boxes a double held in a module `let` on every write, which made the
 * figures' clips allocate at every sample (Task 4 review m-6; `grid.test.ts` pins it).
 */
const clipT = new Float64Array(2);

/** One edge of Liang–Barsky's clip, as the terrain tool's `clip_segment`: narrows `clipT`; false once it is empty. */
function edge(p: number, q: number): boolean {
  if (p === 0) return q >= 0;
  const t = q / p;
  if (p < 0) {
    if (t > clipT[0]) clipT[0] = t;
  } else if (t < clipT[1]) clipT[1] = t;
  return clipT[0] <= clipT[1];
}

/** Clip the segment (ax, ay)–(bx, by) to `r`: true with its visible part in `clipT`, or false when it misses. */
function clip(ax: number, ay: number, bx: number, by: number, r: StageRect): boolean {
  clipT[0] = 0;
  clipT[1] = 1;
  const dx = bx - ax;
  const dy = by - ay;
  return edge(-dx, ax - r.left) && edge(dx, r.right - ax) && edge(-dy, ay - r.top) && edge(dy, r.bottom - ay);
}

/**
 * Where a line's label stands, the line as drawn: `count` points on the screen, px, (x, y) each in `xy`, walked from its
 * end nearer the top (`from` `top`, an easting) or the left (a northing), to where it first comes into the visible stage
 * `r`, then `inset` px along it. Writes `out` and returns true; false when the line misses the stage, or no stretch of it
 * inside crosses two insets of it (it only grazes a corner). Allocates nothing.
 */
export function gridLineAnchor(xy: Float64Array, count: number, r: StageRect, inset: number, from: 'top' | 'left', out: { x: number; y: number }): boolean {
  if (count < 2) return false;
  const axis = from === 'top' ? 1 : 0;
  const forward = xy[axis] <= xy[(count - 1) * 2 + axis];
  // The visible length walked since the line last came into the stage, px; −1 while it is out of it.
  let run = -1;
  let placed = false;
  for (let s = 0; s + 1 < count; s++) {
    const i = (forward ? s : count - 1 - s) * 2;
    const j = forward ? i + 2 : i - 2;
    const ax = xy[i];
    const ay = xy[i + 1];
    const bx = xy[j];
    const by = xy[j + 1];
    if (!clip(ax, ay, bx, by, r)) {
      run = -1;
      continue;
    }
    const clipFrom = clipT[0];
    const clipTo = clipT[1];
    // A piece that starts outside the stage starts a run: the line comes in here.
    if (run < 0 || clipFrom > 0) {
      run = 0;
      placed = false;
    }
    const dx = bx - ax;
    const dy = by - ay;
    const span = Math.sqrt(dx * dx + dy * dy);
    const len = (clipTo - clipFrom) * span;
    if (!placed && len > 0 && run + len >= inset) {
      const along = inset - run;
      out.x = ax + clipFrom * dx + (dx / span) * along;
      out.y = ay + clipFrom * dy + (dy / span) * along;
      placed = true;
    }
    run += len;
    if (placed && run > 0 && run >= 2 * inset) return true;
    // A piece that ends before its segment does: the line leaves the stage, and its run ends.
    if (clipTo < 1) run = -1;
  }
  return false;
}

/** Scratch for `gridLabelAnchor`'s two points. */
const pair = new Float64Array(4);

/**
 * Where a straight line's label stands: the line from (ax, ay) to (bx, by), px, clipped to the visible stage `r`, at its
 * end nearer the top (`from` `top`, an easting) or the left (a northing), moved `inset` px along it into the stage. The
 * label layer's way on a map seen straight down, where a line draped on any ground is drawn straight between its ends
 * (`gridLineAnchor`, two points). Writes `out` and returns true; false when the line misses the stage or crosses less than
 * two insets of it. Allocates nothing.
 */
export function gridLabelAnchor(ax: number, ay: number, bx: number, by: number, r: StageRect, inset: number, from: 'top' | 'left', out: { x: number; y: number }): boolean {
  pair[0] = ax;
  pair[1] = ay;
  pair[2] = bx;
  pair[3] = by;
  return gridLineAnchor(pair, 2, r, inset, from, out);
}

/*
 * Culled to the view (M1.5d Task 10; Task 4 review m-6). The 100 m step lays 42,230 segments over the tile, and drawing all
 * of them took a frame in software rendering from 152 to 383 ms, though a view at that scale shows about a kilometre of
 * the 10 km tile. So each frame draws only the segments on the ground the canvas can show: every line is straight in the
 * map's frame and draped in whole pieces of `GRID_SAMPLE_M`, so the pieces in a box are index ranges, copied to the front
 * of the GPU buffer when the box moves. The figures are the label layer's, read from the lines' ends (`gridLabelAnchor`),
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
