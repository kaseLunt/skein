import type { Camera, OrthographicCamera } from 'three';
import type { TerrainHeader } from '../transport/types';
import type { StageRect } from '../ui/layout';
import type { UtmFrame } from '../ui/mgrs';
import { LIFT_M } from './boundaryLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { GRID_ALPHA, premixed } from './palette';
import { type WideLineStyle, type WideLines, disposeWideLines, followView, showWideLines } from './wideLines';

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

/** The grid's two steps as drawn (`MgrsGrid`): each built the first time it is shown, and kept; null until then. */
export interface GridLayers {
  km: WideLines | null;
  fine: WideLines | null;
}

/**
 * Let the grid's built steps go (`MgrsGrid`, on a new session or unmount): each taken out of the scene and its GPU buffers
 * and material freed (the 100 m step's are about 1 MB), so the old tile's lines never draw over the new one and nothing
 * leaks; both steps are null again, to be built for the new tile.
 */
export function disposeGrid(layers: GridLayers): void {
  for (const w of [layers.km, layers.fine]) {
    if (!w) continue;
    w.line.removeFromParent();
    disposeWideLines(w);
  }
  layers.km = null;
  layers.fine = null;
}

/**
 * This frame's grid: the lines of `step`, where they are built, shown when the grid draws with `camera` (`drawsGrid`), in
 * paint order on the map (`followView`); the other step hidden, and both while the grid is off or in 3D. Returns the
 * segments drawn. Every frame; allocates nothing.
 */
export function showGrid(layers: GridLayers, step: number, on: boolean, camera: Camera, width: number, height: number): number {
  const shown = drawsGrid(on, camera) ? (step === 100 ? layers.fine : layers.km) : null;
  if (layers.km) layers.km.line.visible = layers.km === shown;
  if (layers.fine) layers.fine.line.visible = layers.fine === shown;
  if (shown === null) return 0;
  followView(shown, camera);
  showWideLines(shown, shown.capacity, width, height);
  return shown.geometry.instanceCount;
}
