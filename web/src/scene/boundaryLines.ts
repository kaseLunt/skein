import type { TerrainHeader, Vec2 } from '../transport/types';
import { drapedLoop } from './areaLines';
import { downsampleFactor } from './coords';

/** The corner ticks carry each edge on past its corner by this much, m (design §4.4 F15). */
export const TICK_M = 400;
/** The boundary floats this far above the ground under it, m, as roads and area outlines do. */
export const LIFT_M = 8;
/** Longest piece of a tick draped without the context ring's grid, m, so it follows the ground. */
export const STEP_M = 100;
/**
 * How far inside the tile's edge the loop's inner half can lie, m. The line is 2 px wide, centred on the edge, so its
 * inner pixel row covers the ground up to 1 px inside: 15 m at the fit at 1600 × 900, about 21 m at the farthest zoom-out.
 */
export const INNER_M = 20;

/**
 * A terrain mesh's grid lines along each axis, ENU m, ascending: the context ring's (`ringLines`), which take in the tile's
 * edges. Along one of its lines the mesh runs straight from each grid line crossing it to the next, on the ground at each.
 */
export interface Lattice {
  e: ArrayLike<number>;
  n: ArrayLike<number>;
}

/**
 * The exercise boundary (design §4.4 F15): the tile's edge, where the simulated world ends, as a closed loop, and at each
 * corner two ticks carrying its edges on outward, so a corner reads where the line meets the context terrain.
 */
export function boundaryPaths(h: TerrainHeader): { loop: Vec2[]; ticks: [Vec2, Vec2][] } {
  const [w, d] = [(h.cols - 1) * h.cell_m, (h.rows - 1) * h.cell_m];
  const loop = [{ e: 0, n: 0 }, { e: w, n: 0 }, { e: w, n: d }, { e: 0, n: d }];
  const ticks = loop.flatMap((c): [Vec2, Vec2][] => [
    [c, { e: c.e + (c.e === 0 ? -TICK_M : TICK_M), n: c.n }],
    [c, { e: c.e, n: c.n + (c.n === 0 ? -TICK_M : TICK_M) }],
  ]);
  return { loop, ticks };
}

/**
 * A tick from `a` to `b`, along one axis, on the mesh `lattice` lays over `ground` (three.js axes, six floats a segment):
 * broken at every grid line it crosses, with each point on the mesh, straight between the grid lines round it, and
 * `LIFT_M` above. So it lies on the mesh all along, never through it (pre-flight L13).
 */
function tickOnMesh(a: Vec2, b: Vec2, ground: (e: number, n: number) => number, lattice: Lattice): Float32Array {
  const alongE = a.n === b.n;
  const lines = alongE ? lattice.e : lattice.n;
  const [from, to] = alongE ? [a.e, b.e] : [a.n, b.n];
  const groundAt = (v: number) => (alongE ? ground(v, a.n) : ground(a.e, v));
  const meshAt = (v: number) => {
    let [lo, hi] = [-Infinity, Infinity];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i] <= v && lines[i] > lo) lo = lines[i];
      if (lines[i] >= v && lines[i] < hi) hi = lines[i];
    }
    // On a grid line, or off the mesh's grid: the ground itself.
    if (lo === hi || lo === -Infinity || hi === Infinity) return groundAt(v);
    return groundAt(lo) + ((groundAt(hi) - groundAt(lo)) * (v - lo)) / (hi - lo);
  };
  const inner: number[] = [];
  for (let i = 0; i < lines.length; i++) if ((lines[i] - from) * (lines[i] - to) < 0) inner.push(lines[i]);
  // From the corner outward.
  const stops = [from, ...inner.sort((p, q) => Math.abs(p - from) - Math.abs(q - from)), to];
  const out = new Float32Array((stops.length - 1) * 6);
  for (let k = 0; k + 1 < stops.length; k++) {
    for (const [j, v] of [stops[k], stops[k + 1]].entries()) {
      const [e, n] = alongE ? [v, a.n] : [a.e, v];
      out.set([e, meshAt(v) + LIFT_M, -n], k * 6 + j * 3);
    }
  }
  return out;
}

/**
 * The ground the loop stands on at the post (e, n) on the tile's edge: the highest post of `ground` in the band the line's
 * inner half lies over, `INNER_M` inside the edge, with every corner of each cell of the stage's mesh (`Terrain`: every
 * `step`th post) that the band touches: inward, `step − 1` posts past `INNER_M`, and along the edge `step − 1` posts
 * either side (at a corner, the square inside it). Every point of that mesh, and of the posts' own surface, within the band
 * is a blend of those posts, and so is the line, straight between posts; so standing `LIFT_M` over the highest keeps the
 * line's inner half over the ground the tile draws (Task 7 review I-1).
 */
function crest(h: TerrainHeader, ground: (e: number, n: number) => number, e: number, n: number): number {
  const [w, d, cell] = [(h.cols - 1) * h.cell_m, (h.rows - 1) * h.cell_m, h.cell_m];
  const step = downsampleFactor(h.cols, h.rows);
  const [deep, side] = [Math.ceil(INNER_M / cell) + step - 1, step - 1];
  // Along an edge `side` posts either side; across it, inward to `deep` posts.
  const [e0, e1] = e === 0 ? [0, deep] : e === w ? [-deep, 0] : [-side, side];
  const [n0, n1] = n === 0 ? [0, deep] : n === d ? [-deep, 0] : [-side, side];
  let top = -Infinity;
  for (let i = e0; i <= e1; i++) {
    for (let j = n0; j <= n1; j++) {
      const [pe, pn] = [e + i * cell, n + j * cell];
      if (pe >= 0 && pe <= w && pn >= 0 && pn <= d) top = Math.max(top, ground(pe, pn));
    }
  }
  return top;
}

/**
 * The boundary as line segments draped on `ground` (three.js axes, six floats each): the loop, then the ticks. The loop
 * drapes post to post, a piece for each of the tile's cells (1,023 an edge), each post on the band inside it (`crest`):
 * a longer piece is a chord between its ends' posts, and a line on the edge's own height is still passed by ground that
 * climbs inside the edge; either way the depth-tested line loses its inner pixel row, 1 px of its 2 (Task 7 review I-1).
 * Built once, so the pieces cost nothing a frame. Each tick runs on along a line of the mesh beyond the tile, so given
 * that mesh's `lattice` (the context ring's) it lies on the mesh itself (`tickOnMesh`): draped in even pieces on the
 * ground's finer heights, it would pass through the coarser mesh in 3D (pre-flight L13). Without one, while there is no
 * ring, each tick drapes in pieces of `STEP_M`.
 */
export function boundarySegments(h: TerrainHeader, ground: (e: number, n: number) => number, lattice?: Lattice): Float32Array {
  const { loop, ticks } = boundaryPaths(h);
  const tick = ([a, b]: [Vec2, Vec2]) => {
    if (lattice) return tickOnMesh(a, b, ground, lattice);
    // A two-point loop runs there and back: its first half is the tick.
    const s = drapedLoop([a, b], STEP_M, LIFT_M, ground);
    return s.subarray(0, s.length / 2);
  };
  const parts = [drapedLoop(loop, h.cell_m, LIFT_M, (e, n) => crest(h, ground, e, n)), ...ticks.map(tick)];
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The boundary's label (design §4.4 F15): the tile's side as built, 1,024 cells of 10 m (`build_tile.py`). */
export function boundaryLabel(h: TerrainHeader): string {
  return `EXERCISE AREA · ${((h.cols * h.cell_m) / 1000).toFixed(2)} KM`;
}
