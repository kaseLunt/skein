import * as THREE from 'three';
import type { TerrainHeader } from '../transport/types';
import { isAppPage } from '../worker/load';
import { downsampleFactor, heightAt, meshPosts, onTile } from './coords';

/*
 * The context ring (design §4.4 TR6, F13; build notes §6): display-only terrain round the exercise area, a 30.72 km square
 * of 40 m heights, drawn at half luminance with no contours, roads or labels. It loads after the first frame from beside
 * the tile (`context.json`, which tile.json never names), and never reaches the engine.
 */

/** The ring's cell, m, and its span in tiles: 30.72 km of 40 m cells round the 10.24 km tile. */
export const CONTEXT_CELL_M = 40;
export const RING_TILES = 3;
/** The ring's one mesh stays under this many vertices (build notes §6). */
export const MAX_RING_VERTICES = 150_000;
/** In 3D the ring fades to the stage's ground over its outer edge, m, so the horizon never shows its edge. */
export const RING_FADE_M = 2000;
/** The skirts hang this far below the seam, m, backing it in 3D, so no crack between the ring's cells and the tile's shows. */
export const SKIRT_M = 120;
/**
 * The ring draws first in the transparent pass (its material fades in 3D), after the opaque tile's own pass: under the
 * roads, and under the exercise boundary over its seam and ticks (CD7).
 */
export const RING_RENDER_ORDER = -1;
/** The performance measure (`performance.measure`) of the ring's build as it arrives, which the §8.2 probe reads. */
export const RING_BUILD = 'skein-ring-build';

/** The ring's header, `context.json` (`tools/terrain/build_tile.py --context`). */
export interface ContextHeader {
  format: string;
  cols: number;
  rows: number;
  cell_m: number;
  height_scale_m: number;
  height_offset_m: number;
  heights: string;
  /** Sample (0, 0) in the tile's ENU frame, m: the ring's south-west sample. */
  origin_e: number;
  origin_n: number;
}

export interface ContextTerrain {
  header: ContextHeader;
  heights: Uint16Array;
}

/** A square of the ground, ENU m. */
export interface Square {
  e0: number;
  n0: number;
  e1: number;
  n1: number;
}

/** The ring's outermost samples, ENU m: three tiles wide, centred on the tile. The map never shows past it. */
export function ringSquare(tile: TerrainHeader): Square {
  const half = (RING_TILES * tile.cols * tile.cell_m) / 2 - CONTEXT_CELL_M / 2;
  const [ce, cn] = [((tile.cols - 1) * tile.cell_m) / 2, ((tile.rows - 1) * tile.cell_m) / 2];
  return { e0: ce - half, n0: cn - half, e1: ce + half, n1: cn + half };
}

/** Why `c`, with `bytes` of heights, is not the ring `tile` expects; null when it is. */
export function contextProblem(c: ContextHeader, bytes: number, tile: TerrainHeader): string | null {
  if (c.format !== 'skein-context-v1') return `unknown format ${c.format}`;
  if (c.cell_m !== CONTEXT_CELL_M) return `cells of ${c.cell_m} m, not ${CONTEXT_CELL_M}`;
  const ring = ringSquare(tile);
  const [e1, n1] = [c.origin_e + (c.cols - 1) * c.cell_m, c.origin_n + (c.rows - 1) * c.cell_m];
  if (c.origin_e !== ring.e0 || c.origin_n !== ring.n0 || e1 !== ring.e1 || n1 !== ring.n1) return `spans ${c.origin_e}..${e1} × ${c.origin_n}..${n1} m, not the ring ${ring.e0}..${ring.e1} m`;
  return bytes === c.cols * c.rows * 2 ? null : `${bytes} bytes of heights, not ${c.cols * c.rows * 2}`;
}

type FetchLike = (url: string) => Promise<{ ok: boolean; headers: { get(name: string): string | null }; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }>;

/** The ring beside `tileUrl`, or null when the tile has none (the server answers with the app's page); a ring that does not fit is refused, with a warning. */
export async function loadContext(tileUrl: string, tile: TerrainHeader, fetchFn: FetchLike = (u) => fetch(u)): Promise<ContextTerrain | null> {
  const headerAt = new URL('context.json', tileUrl).href;
  const r = await fetchFn(headerAt);
  if (!r.ok || isAppPage(r.headers)) return null;
  const header = (await r.json()) as ContextHeader;
  const h = await fetchFn(new URL(header.heights, headerAt).href);
  if (!h.ok || isAppPage(h.headers)) return null;
  const buffer = await h.arrayBuffer();
  const problem = contextProblem(header, buffer.byteLength, tile);
  if (problem) console.warn(`context terrain refused: ${problem}`);
  return problem ? null : { header, heights: new Uint16Array(buffer) };
}

/** Where the ring's load stands: not begun, under way, landed, none beside the tile, or failed. */
export type ContextLoadState = 'idle' | 'loading' | 'loaded' | 'none' | 'failed';

/**
 * The ring's load, for the §8.2 probe's cold load, which waits while it is under way (a ring is invisible to resource timing
 * until its last fetch completes, and the store has it only once both have): its state, and the load it belongs to. A
 * plain object, never the store and never React state; nothing the view draws reads it.
 */
export const contextLoad = { state: 'idle' as ContextLoadState, seq: 0 };

/**
 * `loadContext`, recording where the load stands in `at` (`contextLoad`): under way from the call, then landed, none or
 * failed. A load begun after this one owns `at` from then on, so a stale load's end never writes it. Throws what
 * `loadContext` throws.
 */
export async function loadContextTracked(tileUrl: string, tile: TerrainHeader, fetchFn: FetchLike = (u) => fetch(u), at = contextLoad): Promise<ContextTerrain | null> {
  const seq = ++at.seq;
  const settle = (state: ContextLoadState) => {
    if (at.seq === seq) at.state = state;
  };
  at.state = 'loading';
  try {
    const c = await loadContext(tileUrl, tile, fetchFn);
    settle(c ? 'loaded' : 'none');
    return c;
  } catch (e) {
    settle('failed');
    throw e;
  }
}

/** The ground's height at (e, n), m: the tile's on the tile, the ring's (bilinear) beyond it, NaN past the ring. Allocates nothing. */
export function groundHeight(tile: TerrainHeader, tileHeights: Uint16Array, ctx: ContextTerrain | null, e: number, n: number): number {
  if (onTile(tile, e, n)) return heightAt(tile, tileHeights, e, n);
  if (!ctx) return Number.NaN;
  const c = ctx.header;
  const fx = (e - c.origin_e) / c.cell_m;
  const fy = (n - c.origin_n) / c.cell_m;
  if (!(fx >= 0 && fx <= c.cols - 1 && fy >= 0 && fy <= c.rows - 1)) return Number.NaN;
  const c0 = Math.min(Math.floor(fx), c.cols - 2);
  const r0 = Math.min(Math.floor(fy), c.rows - 2);
  const [tx, ty, h] = [fx - c0, fy - r0, ctx.heights];
  const south = h[r0 * c.cols + c0] + (h[r0 * c.cols + c0 + 1] - h[r0 * c.cols + c0]) * tx;
  const north = h[(r0 + 1) * c.cols + c0] + (h[(r0 + 1) * c.cols + c0 + 1] - h[(r0 + 1) * c.cols + c0]) * tx;
  return c.height_offset_m + (south + (north - south) * ty) * c.height_scale_m;
}

/** The mesh's grid lines along one axis, m (R6): every other ring sample, then the last, with the tile's edges 0 and `side` inserted, so no cell straddles the seam. */
export function ringLines(origin: number, cols: number, cell: number, side: number): Float64Array {
  const lines: number[] = [];
  for (let i = 0; i < cols - 2; i += 2) lines.push(origin + i * cell);
  lines.push(origin + (cols - 1) * cell, 0, side);
  lines.sort((a, b) => a - b);
  return Float64Array.from(lines.filter((v, i) => i === 0 || v !== lines[i - 1]));
}

/**
 * The ring mesh's grid lines along each axis, ENU m, ascending (`ringLines`): the one lattice `ringGeometry` lays the mesh
 * on and the exercise boundary lays its ticks on (`boundarySegments`), so the ticks lie on the mesh (Task 7 review M4).
 */
export function ringLattice(tile: TerrainHeader, ctx: ContextTerrain): { e: Float64Array; n: Float64Array } {
  const c = ctx.header;
  return { e: ringLines(c.origin_e, c.cols, c.cell_m, (tile.cols - 1) * tile.cell_m), n: ringLines(c.origin_n, c.rows, c.cell_m, (tile.rows - 1) * tile.cell_m) };
}

/**
 * The ground the exercise boundary drapes on (`boundarySegments`), and the lattice its ticks lie on: without a ring, the
 * tile's (clamped past it); with one, the ring's heights beyond the tile, on the ring's lattice. On the tile's edge it takes
 * the higher of the tile's ground and the ring's own edge there, which runs straight between the ring's seam vertices
 * (`ringGeometry`): in 3D, where that edge spans a dip in the tile's, its lip stands in front of a line draped on the tile
 * alone and hides it (CD7). In the map the line draws in paint order, so there the lift changes nothing.
 */
export function boundaryGround(tile: TerrainHeader, tileHeights: Uint16Array, ctx: ContextTerrain | null): { ground: (e: number, n: number) => number; lattice: { e: Float64Array; n: Float64Array } | undefined } {
  const base = (e: number, n: number) => {
    const h = groundHeight(tile, tileHeights, ctx, e, n);
    return Number.isNaN(h) ? heightAt(tile, tileHeights, e, n) : h;
  };
  if (!ctx) return { ground: base, lattice: undefined };
  const lattice = ringLattice(tile, ctx);
  const [w, d] = [(tile.cols - 1) * tile.cell_m, (tile.rows - 1) * tile.cell_m];
  /** The ring's edge at (e, n) on the tile's edge, m; NaN elsewhere. */
  const lip = (e: number, n: number) => {
    const alongE = (n === 0 || n === d) && e >= 0 && e <= w;
    if (!alongE && !((e === 0 || e === w) && n >= 0 && n <= d)) return Number.NaN;
    const [lines, v, side] = alongE ? [lattice.e, e, w] : [lattice.n, n, d];
    let [lo, hi] = [0, side];
    for (const x of lines) {
      if (x <= v && x > lo) lo = x;
      if (x >= v && x < hi) hi = x;
    }
    const at = (x: number) => (alongE ? heightAt(tile, tileHeights, x, n) : heightAt(tile, tileHeights, e, x));
    return lo === hi ? at(lo) : at(lo) + ((at(hi) - at(lo)) * (v - lo)) / (hi - lo);
  };
  return {
    ground: (e, n) => {
      const [g, r] = [base(e, n), lip(e, n)];
      return r > g ? r : g;
    },
    lattice,
  };
}

/**
 * The ring as one mesh (build notes §6): a grid on `ringLattice` with the exercise area cut out, and none of the grid's
 * vertices inside it. Its seam vertices take the tile's own edge heights, so the ring never steps against the tile. Its
 * edge runs straight between them, every 80 m, and the tile's drawn edge between its mesh's posts, every 20 m, so in 3D
 * either can stand above the other by a few metres: two skirts hang `SKIRT_M` below the seam, one under each edge, so the
 * gap shows ground from either side, never the stage behind. 137,224 vertices for Valley of Fire. Three.js axes; the
 * shader reads each point's ground (e, n) from its position.
 */
export function ringGeometry(tile: TerrainHeader, tileHeights: Uint16Array, ctx: ContextTerrain): THREE.BufferGeometry {
  const { e: xs, n: ys } = ringLattice(tile, ctx);
  const [w, d] = [(tile.cols - 1) * tile.cell_m, (tile.rows - 1) * tile.cell_m];
  const [nx, ny] = [xs.length, ys.length];
  const [i0, i1, j0, j1] = [xs.indexOf(0), xs.indexOf(w), ys.indexOf(0), ys.indexOf(d)];
  // Each grid crossing's vertex, but those strictly inside the exercise area, which no cell of the ring uses (−1).
  const id = new Int32Array(nx * ny).fill(-1);
  let grid = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (!(i > i0 && i < i1 && j > j0 && j < j1)) id[j * nx + i] = grid++;
  const at = (i: number, j: number) => id[j * nx + i];
  // The seam: the grid's vertices on the tile's edge, once round.
  const seam: number[] = [];
  for (let i = i0; i < i1; i++) seam.push(at(i, j0));
  for (let j = j0; j < j1; j++) seam.push(at(i1, j));
  for (let i = i1; i > i0; i--) seam.push(at(i, j1));
  for (let j = j1; j > j0; j--) seam.push(at(i0, j));
  // The tile mesh's own edge, once round: the samples it runs straight between (`meshPosts`, as `buildTerrainGeometry`).
  const step = downsampleFactor(tile.cols, tile.rows);
  const [pc, pr] = [meshPosts(tile.cols, step), meshPosts(tile.rows, step)];
  const posts: number[] = [];
  for (let k = 0; k < pc.length - 1; k++) posts.push(pc[k], 0);
  for (let k = 0; k < pr.length - 1; k++) posts.push(tile.cols - 1, pr[k]);
  for (let k = pc.length - 1; k > 0; k--) posts.push(pc[k], tile.rows - 1);
  for (let k = pr.length - 1; k > 0; k--) posts.push(0, pr[k]);
  const edge = posts.length / 2;
  const [skirt, tileSkirt] = [grid, grid + seam.length];
  const positions = new Float32Array((tileSkirt + 2 * edge) * 3);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (at(i, j) < 0) continue;
      const v = at(i, j) * 3;
      positions[v] = xs[i];
      positions[v + 1] = groundHeight(tile, tileHeights, ctx, xs[i], ys[j]);
      positions[v + 2] = -ys[j];
    }
  }
  // Under the ring's own edge: it backs a gap where the ring's straight edge stands above the tile's drawn edge.
  seam.forEach((s, k) => positions.set([positions[s * 3], positions[s * 3 + 1] - SKIRT_M, positions[s * 3 + 2]], (skirt + k) * 3));
  // Under the tile's drawn edge, post by post, at the heights the tile draws: it backs a gap where that edge stands above
  // the ring's, seen from outside. Drawn with the ring, so a tile with none shows no curtain.
  for (let k = 0; k < edge; k++) {
    const [c, r] = [posts[k * 2], posts[k * 2 + 1]];
    const h = tile.height_offset_m + tileHeights[r * tile.cols + c] * tile.height_scale_m;
    positions.set([c * tile.cell_m, h, -r * tile.cell_m, c * tile.cell_m, h - SKIRT_M, -r * tile.cell_m], (tileSkirt + 2 * k) * 3);
  }
  // The exercise area is the tile's to draw.
  const kept = (i: number, j: number) => !onTile(tile, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2);
  let cells = 0;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) if (kept(i, j)) cells++;
  const index = new Uint32Array((cells + seam.length + edge) * 6);
  let q = 0;
  const quad = (a: number, b: number, c: number, e: number) => {
    index[q] = a;
    index[q + 1] = b;
    index[q + 2] = c;
    index[q + 3] = b;
    index[q + 4] = e;
    index[q + 5] = c;
    q += 6;
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      // Counter-clockwise seen from above, as the tile's (`buildTerrainGeometry`).
      if (kept(i, j)) quad(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
    }
  }
  seam.forEach((s, k) => {
    const next = (k + 1) % seam.length;
    quad(s, seam[next], skirt + k, skirt + next);
  });
  for (let k = 0; k < edge; k++) {
    const next = (k + 1) % edge;
    quad(tileSkirt + 2 * k, tileSkirt + 2 * next, tileSkirt + 2 * k + 1, tileSkirt + 2 * next + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

/** Each ring sample's surface normal in three.js axes, packed into RGBA8, from central differences of the 40 m heights: the shader lights the ring per pixel from these, filtered. */
export function contextNormals(ctx: ContextTerrain): Uint8Array {
  const c = ctx.header;
  const out = new Uint8Array(c.cols * c.rows * 4);
  const h = (col: number, row: number) => ctx.heights[Math.min(c.rows - 1, Math.max(0, row)) * c.cols + Math.min(c.cols - 1, Math.max(0, col))] * c.height_scale_m;
  for (let r = 0; r < c.rows; r++) {
    for (let k = 0; k < c.cols; k++) {
      const he = (h(k + 1, r) - h(k - 1, r)) / (2 * c.cell_m);
      const hn = (h(k, r + 1) - h(k, r - 1)) / (2 * c.cell_m);
      // The surface y = h(x, −z): its normal is (−∂h/∂e, 1, ∂h/∂n), normalised.
      const len = Math.hypot(he, 1, hn);
      const o = (r * c.cols + k) * 4;
      out[o] = Math.round(((1 - he / len) / 2) * 255);
      out[o + 1] = Math.round(((1 + 1 / len) / 2) * 255);
      out[o + 2] = Math.round(((1 + hn / len) / 2) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

/** The lowest and highest ground the ring holds, m. */
export function contextRange(ctx: ContextTerrain): { min: number; max: number } {
  let [lo, hi] = [Infinity, -Infinity];
  for (const q of ctx.heights) {
    if (q < lo) lo = q;
    if (q > hi) hi = q;
  }
  const c = ctx.header;
  return { min: c.height_offset_m + lo * c.height_scale_m, max: c.height_offset_m + hi * c.height_scale_m };
}

/** The farthest zoom-out, m per px: the canvas's longer side spans the ring (R5). */
export function ringMaxMpp(ring: Square, width: number, height: number): number {
  return (ring.e1 - ring.e0) / Math.max(1, width, height);
}

const [near, far] = [new THREE.Vector3(), new THREE.Vector3()];

/**
 * The ground under the canvas's four corners at the level `level`, m, into `out` from `at` (e0, n0, …, e3, n3: bottom
 * left, bottom right, top right, top left): the canvas's footprint on the map, whose orthographic camera, straight down or
 * tilted, looks along parallel rays. `camera`'s matrices must be current. Allocates nothing.
 */
export function footprintInto(camera: THREE.Camera, level: number, out: Float64Array, at = 0): Float64Array {
  for (let k = 0; k < 4; k++) {
    const x = k === 1 || k === 2 ? 1 : -1;
    const y = k >= 2 ? 1 : -1;
    near.set(x, y, -1).unproject(camera);
    far.set(x, y, 1).unproject(camera);
    const t = (level - near.y) / (far.y - near.y);
    out[at + k * 2] = near.x + (far.x - near.x) * t;
    out[at + k * 2 + 1] = -(near.z + (far.z - near.z) * t);
  }
  return out;
}

/** Level `level`'s footprint in `fp` (`footprintInto`'s corners, 8 values a level) along `axis` (0 east, 1 north): its centre, the middle of its diagonal, where the camera's axis meets that level, and its extent. */
function levelSpan(fp: ArrayLike<number>, level: number, axis: number, out: { centre: number; lo: number; hi: number }): { centre: number; lo: number; hi: number } {
  const o = level * 8 + axis;
  out.centre = (fp[o] + fp[o + 4]) / 2;
  out.lo = Math.min(fp[o], fp[o + 2], fp[o + 4], fp[o + 6]);
  out.hi = Math.max(fp[o], fp[o + 2], fp[o + 4], fp[o + 6]);
  return out;
}

const [spanA, spanB] = [{ centre: 0, lo: 0, hi: 0 }, { centre: 0, lo: 0, hi: 0 }];

/**
 * How to keep the canvas inside the ring (R5), into `out`, for its footprint `fp` at one level or several (`footprintInto`'s
 * four corners, 8 values a level): `scale` ≥ 1 zooms in until every level fits, then (de, dn), m, moves the view so that
 * they lie inside. An orthographic zoom shrinks each level's corners about that level's own centre, where the camera's
 * axis meets it; on a tilted map those stand apart, so a level's far side and another's near side span their centres'
 * distance plus their reaches shrunk by the scale, and the scale is the least that fits every such pair in the ring's side
 * (Task 8 review M2). So one clamp fits exactly. Allocates nothing.
 */
export function ringClamp(fp: ArrayLike<number>, ring: Square, out: { scale: number; de: number; dn: number }): { scale: number; de: number; dn: number } {
  const levels = fp.length >> 3;
  let need = 1;
  for (let axis = 0; axis < 2; axis++) {
    const side = axis === 0 ? ring.e1 - ring.e0 : ring.n1 - ring.n0;
    for (let a = 0; a < levels; a++) {
      const far = levelSpan(fp, a, axis, spanA);
      for (let b = 0; b < levels; b++) {
        const near = levelSpan(fp, b, axis, spanB);
        const reach = far.hi - far.centre + (near.centre - near.lo);
        const room = side - (far.centre - near.centre);
        // Centres farther apart than the ring's side no zoom can bring in: the move alone does what it can.
        if (reach > 0 && room > 0) need = Math.max(need, reach / room);
      }
    }
  }
  const scale = need > 1 + 1e-9 ? need : 1;
  out.scale = scale;
  for (let axis = 0; axis < 2; axis++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let l = 0; l < levels; l++) {
      const s = levelSpan(fp, l, axis, spanA);
      lo = Math.min(lo, s.centre + (s.lo - s.centre) / scale);
      hi = Math.max(hi, s.centre + (s.hi - s.centre) / scale);
    }
    const r0 = axis === 0 ? ring.e0 : ring.n0;
    const r1 = axis === 0 ? ring.e1 : ring.n1;
    const d = lo < r0 ? r0 - lo : hi > r1 ? r1 - hi : 0;
    if (axis === 0) out.de = d;
    else out.dn = d;
  }
  return out;
}

/**
 * How far the map can zoom out from its footprint `fp` before the clamp would stop it (R5; Task 8 review I-1): the factor
 * by which every level's reach about its own centre can grow while each pair `ringClamp` fits still fits the ring's side.
 * An orthographic zoom by k scales each level's reach by k about its centre and leaves the centres put (a move shifts them
 * alike), so the map's farthest scale is its scale times this. North up and untilted it is `ringMaxMpp` over that scale;
 * turned, or tilted (the levels part), less; and 1 once the clamp has fitted the canvas. Infinity where no pair binds.
 * Allocates nothing.
 */
export function ringSlack(fp: ArrayLike<number>, ring: Square): number {
  const levels = fp.length >> 3;
  let slack = Infinity;
  for (let axis = 0; axis < 2; axis++) {
    const side = axis === 0 ? ring.e1 - ring.e0 : ring.n1 - ring.n0;
    for (let a = 0; a < levels; a++) {
      const far = levelSpan(fp, a, axis, spanA);
      for (let b = 0; b < levels; b++) {
        const near = levelSpan(fp, b, axis, spanB);
        const reach = far.hi - far.centre + (near.centre - near.lo);
        const room = side - (far.centre - near.centre);
        // As `ringClamp` takes them: centres farther apart than the side bind no zoom.
        if (reach > 0 && room > 0) slack = Math.min(slack, room / reach);
      }
    }
  }
  return slack;
}

/** A move the clamp leaves undone, m: far under a pixel at the closest zoom (0.5 m per px), and above rounding. */
export const CLAMP_EPS_M = 1e-6;
/** How many times the clamp looks again at its own move in one frame, at most: it fits after one (`ringClamp`). */
const CLAMP_PASSES = 3;

/**
 * Keep the map's canvas inside the ring (R5), tilted or turned: zoom the map camera `ortho` in, and move it and its controls'
 * `target` alike, as far as they must (`ringClamp`), for the ground under the canvas's corners at the lowest and the highest
 * level it reaches (`low`, `high`). Then look again in the same frame until it fits, so nothing is left for a later frame,
 * which rendering on demand may never draw (Task 8 review M2). Leaves the footprint the camera shows at both levels in
 * `fp` (`footprintInto`: 16 values, `low` first) and its matrices current. Returns whether it moved the camera, so the
 * caller can ask for another frame. Allocates nothing.
 */
export function clampToRing(
  ortho: THREE.OrthographicCamera,
  target: THREE.Vector3,
  ring: Square,
  low: number,
  high: number,
  fp: Float64Array,
  out: { scale: number; de: number; dn: number },
): boolean {
  let moved = false;
  for (let pass = 0; ; pass++) {
    ortho.updateMatrixWorld();
    footprintInto(ortho, low, fp, 0);
    footprintInto(ortho, high, fp, 8);
    const c = ringClamp(fp, ring, out);
    const fits = c.scale === 1 && Math.abs(c.de) <= CLAMP_EPS_M && Math.abs(c.dn) <= CLAMP_EPS_M;
    if (fits || pass === CLAMP_PASSES) return moved;
    ortho.zoom *= c.scale;
    ortho.updateProjectionMatrix();
    target.x += c.de;
    target.z -= c.dn;
    ortho.position.x += c.de;
    ortho.position.z -= c.dn;
    moved = true;
  }
}
