import type { SearchGrid, Vec2 } from '../transport/types';
import { drapedLoop } from './areaLines';

/*
 * The footprint's outline (design §4.6 F19; plan R15): a set of search-grid cells as smooth closed ground loops. Pure and
 * position-independent: it reads a cell set and the grid, never a drone or where one is, so any cell set can be outlined.
 * The selected drone's footprint passes its query's cells (`Footprint`); M2a's station card will pass the cells computed
 * at the station's position for a silent drone (SYNC S3). The interface:
 * - `outlineLoops(cells, grid)`: the raw loops, ground metres, counter-clockwise round each inside and clockwise round a
 *   hole;
 * - `chaikin(loop, passes)`: one loop smoothed, still closed;
 * - `smoothOutline(cells, grid)`: both, with the footprint's `CHAIKIN_PASSES`, less the loops round fewer than
 *   `MIN_LOOP_CELLS` cells, which the fill alone shows (Q3);
 * - `drapeLoopsInto(out, capacity, loops, liftM, height)`: the loops on the terrain as line segments, whole loops only;
 * - `outlineDue(m, cells, grid, terrain)`: whether a cell set differs from the one last outlined.
 * The first four allocate their results: they run when the cell set changes (`outlineDue`), never per frame.
 */

/** Chaikin passes the footprint's outline takes: each doubles its points, and two round a single cell into a disc. */
export const CHAIKIN_PASSES = 2;

/**
 * The least area, in cells, a loop of the drawn outline rings (Q3). A smaller loop, an island or a hole of one cell (its ring
 * half a cell, its corners cut) or of two side by side (1.5), would draw a few pixels across and read as a point mark, so
 * it stays in the fill alone, which draws every seen cell: an island as its filled cells, a hole as a gap in the fill.
 * Three cells in a row or bent ring 2.5, and keep their outline. The rule counts cells, not pixels, so it drops the same
 * loops at every zoom.
 */
export const MIN_LOOP_CELLS = 2;

/** Boundary edges run east (0), north (1), west (2) or south (3), the inside on their left; a turn adds 1 (left) or 3 (right), modulo 4. */
const LEFT_TURN = 1;
const RIGHT_TURN = 3;
/** Where each direction's edge has its midpoint, from its start corner, in cells. */
const HALF_E = [0.5, 0, -0.5, 0];
const HALF_N = [0, 0.5, 0, -0.5];

/**
 * The outline of a set of search-grid cells: marching squares' 0.5 contour of the cells' indicator sampled at the cell
 * centres (cells numbered row by row from the south-west corner, as `CellGrid` numbers them), as closed ground loops,
 * counter-clockwise round each inside and clockwise round a hole. Each point is the midpoint of a cell edge between an
 * inside and an outside cell, so it passes midway between their centres. At a corner where two inside cells meet
 * diagonally the loop turns left, which keeps them apart (marching squares' separated saddle). A cell on the grid's edge
 * has the grid's edge for its outer edge, and a row never runs on into the next. Cells off the grid are none, and a
 * repeated cell counts once. Each loop starts at the first of its edges met row by row from the south-west.
 *
 * Linear in the cells' bounding box: a mask over it, each boundary edge found once, and each corner's leaving edges in a
 * table, so a loop is followed without a search.
 */
export function outlineLoops(cells: readonly number[], grid: SearchGrid): Vec2[][] {
  const { cols, rows } = grid;
  const count = cols * rows;
  const on = (cell: number) => Number.isInteger(cell) && cell >= 0 && cell < count;
  // The cells' bounding box, in columns and rows.
  let [c0, r0, c1, r1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const cell of cells) {
    if (!on(cell)) continue;
    const c = cell % cols;
    const r = (cell - c) / cols;
    c0 = Math.min(c0, c);
    c1 = Math.max(c1, c);
    r0 = Math.min(r0, r);
    r1 = Math.max(r1, r);
  }
  if (c0 > c1) return [];
  // The mask over the box with a border of outside cells: box cell (c, r) at (c + 1) + (r + 1) · `stride`.
  const [w, h] = [c1 - c0 + 1, r1 - r0 + 1];
  const stride = w + 2;
  const mask = new Uint8Array(stride * (h + 2));
  for (const cell of cells) {
    if (!on(cell)) continue;
    const c = cell % cols;
    mask[c - c0 + 1 + ((cell - c) / cols - r0 + 1) * stride] = 1;
  }
  // The box's corners: corner (i, j) stands i cells east and j cells north of its south-west corner, at i + j · `across`.
  const across = w + 1;
  const step = [1, across, -1, -across];
  // Each boundary edge's start corner and direction, and the edge leaving each corner in each direction (−1: none). A
  // corner has at most one leaving edge a direction, and two only where inside cells meet diagonally.
  const from = new Int32Array(4 * w * h);
  const dir = new Uint8Array(4 * w * h);
  const leaving = new Int32Array(4 * across * (h + 1)).fill(-1);
  let edges = 0;
  const add = (corner: number, d: number) => {
    from[edges] = corner;
    dir[edges] = d;
    leaving[4 * corner + d] = edges++;
  };
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const k = c + 1 + (r + 1) * stride;
      if (!mask[k]) continue;
      const sw = c + r * across;
      if (!mask[k - stride]) add(sw, 0);
      if (!mask[k + 1]) add(sw + 1, 1);
      if (!mask[k + stride]) add(sw + 1 + across, 2);
      if (!mask[k - 1]) add(sw + across, 3);
    }
  }
  // The edge after edge `e`: the one leaving its end, turning left where two do, else on, else right.
  const next = (e: number) => {
    const d = dir[e];
    const end = 4 * (from[e] + step[d]);
    const left = leaving[end + ((d + LEFT_TURN) & 3)];
    if (left >= 0) return left;
    const ahead = leaving[end + d];
    return ahead >= 0 ? ahead : leaving[end + ((d + RIGHT_TURN) & 3)];
  };
  const m = grid.cell_m;
  const seen = new Uint8Array(edges);
  const loops: Vec2[][] = [];
  for (let k = 0; k < edges; k++) {
    if (seen[k]) continue;
    const loop: Vec2[] = [];
    for (let e = k; !seen[e]; e = next(e)) {
      seen[e] = 1;
      const i = from[e] % across;
      const j = (from[e] - i) / across;
      loop.push({ e: (c0 + i + HALF_E[dir[e]]) * m, n: (r0 + j + HALF_N[dir[e]]) * m });
    }
    loops.push(loop);
  }
  return loops;
}

/**
 * `passes` of Chaikin's corner cutting on the closed loop `loop`: each edge, the one from the last point back to the first
 * included, gives its points at a quarter and three quarters, so each pass doubles the points, keeps the loop closed and
 * turning its own way, and never grows what it encloses. A copy for no pass.
 */
export function chaikin(loop: readonly Vec2[], passes: number): Vec2[] {
  let pts = loop.slice();
  for (let p = 0; p < passes; p++) {
    const n = pts.length;
    const out: Vec2[] = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[i + 1 === n ? 0 : i + 1];
      out.push({ e: 0.75 * a.e + 0.25 * b.e, n: 0.75 * a.n + 0.25 * b.n }, { e: 0.25 * a.e + 0.75 * b.e, n: 0.25 * a.n + 0.75 * b.n });
    }
    pts = out;
  }
  return pts;
}

/** The area a raw loop rings, signed (positive counter-clockwise, round an inside; negative round a hole), m². */
function loopArea(loop: readonly Vec2[]): number {
  let twice = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[i + 1 === loop.length ? 0 : i + 1];
    twice += a.e * b.n - b.e * a.n;
  }
  return twice / 2;
}

/**
 * The smoothed outline of a set of search-grid cells, as the footprint draws it: `outlineLoops`, each loop `CHAIKIN_PASSES`
 * of `chaikin`, but those that ring less than `MIN_LOOP_CELLS` cells of area, an island or a hole, which stay in the fill
 * alone (Q3).
 */
export function smoothOutline(cells: readonly number[], grid: SearchGrid): Vec2[][] {
  const least = MIN_LOOP_CELLS * grid.cell_m * grid.cell_m;
  return outlineLoops(cells, grid)
    .filter((l) => Math.abs(loopArea(l)) >= least)
    .map((l) => chaikin(l, CHAIKIN_PASSES));
}

/**
 * Loops `loops` draped on the terrain into `out`, six floats a segment in three.js coordinates (`drapedLoop`, every edge
 * whole: a smoothed loop's edges are a few tens of metres, and each vertex sits `liftM` above the ground under it), up to
 * `capacity` segments. Whole loops only: one that would not fit in what is left is left out whole, never drawn open, and
 * a later one that fits is still drawn. Returns the loops and segments written and the segments left out (L15).
 */
export function drapeLoopsInto(
  out: Float32Array,
  capacity: number,
  loops: readonly Vec2[][],
  liftM: number,
  height: (e: number, n: number) => number,
): { loops: number; segments: number; clipped: number } {
  let [written, segments, clipped] = [0, 0, 0];
  for (const loop of loops) {
    const segs = drapedLoop(loop as Vec2[], Infinity, liftM, height);
    const n = segs.length / 6;
    if (segments + n > capacity) {
      clipped += n;
      continue;
    }
    out.set(segs, segments * 6);
    segments += n;
    written++;
  }
  return { loops: written, segments, clipped };
}

/** The cell set an outline was last computed for, and the grid and terrain it was laid on (`outlineDue`). */
export interface OutlineInputs {
  cells: readonly number[];
  grid: SearchGrid | null;
  terrain: object | null;
}

export function newOutlineInputs(): OutlineInputs {
  return { cells: [], grid: null, terrain: null };
}

/**
 * Whether the outline of `cells` must be computed again: whether they, the grid or the terrain differ from those `m`
 * holds, which take the new ones. Cells by value, in order (the engine lists a footprint in cell order), so an answer for a
 * new tick with the same cells, as a hovering drone's are, computes nothing; the grid and terrain by identity (a session's
 * own). Allocates nothing.
 */
export function outlineDue(m: OutlineInputs, cells: readonly number[], grid: SearchGrid, terrain: object): boolean {
  let due = m.grid !== grid || m.terrain !== terrain || m.cells.length !== cells.length;
  for (let i = 0; !due && i < cells.length; i++) due = m.cells[i] !== cells[i];
  m.cells = cells;
  m.grid = grid;
  m.terrain = terrain;
  return due;
}
