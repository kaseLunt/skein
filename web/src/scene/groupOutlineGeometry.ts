import { FLEET, FLEET_STRIDE } from '../transport/frame';
import type { ContactRows, SilentGroups } from './contact';
import { type Focus, droneRelated } from './focus';

/*
 * The out-of-contact groups' outlines (M2 §9, U4): each display group of silent drones (`collectGroups`) ringed by the
 * rounded convex hull of its members' symbols, `OUTLINE_PAD_PX` out on screen, and labeled `4 OUT` over `LAST 0:42`
 * when it holds two or more (`labeledGroup`). Pure geometry: `GroupOutlines` draws it, `writeSymbols` anchors the labels.
 */

/** An outline stands this far outside its drones' anchors, CSS px: clear of a 48 px cell's frame and halo (U4). */
export const OUTLINE_PAD_PX = 16;
/** Segments on each rounded corner, per quarter turn. */
const ARC_STEPS = 4;

/**
 * Whether display group `g` carries a group label (`4 OUT`, U4): two or more drones. A one-drone group's ring has none,
 * its own label saying it; −1, a heard row's index, is in no group. The one rule the symbol layer's `DRONE_GROUPED` and
 * the label anchors read.
 */
export function labeledGroup(c: Pick<SilentGroups, 'groupSize'>, g: number): boolean {
  return g >= 0 && c.groupSize[g] >= 2;
}

/**
 * Whether any drone of display group `g` relates to the selection (`droneRelated`; false with nothing selected): its
 * outline and its label keep full strength while one does (spec §9 rule 6). The one rule the outlines and the group
 * labels read. A silent drone has no custody link, so in practice only the selection of a member relates. Allocates nothing.
 */
export function groupRelated(c: ContactRows & SilentGroups, f: Focus, g: number): boolean {
  if (g < 0 || f.droneCount === 0) return false;
  for (let i = 0; i < c.fleetCount; i++) if (c.rowGroupIndex[i] === g && droneRelated(f, c.fleet[i * FLEET_STRIDE + FLEET.id])) return true;
  return false;
}

/** The hull's working buffer: the one module buffer, grown once past 512 points. */
let HULL = new Int32Array(2 * 512);

/** The turn o → a → b: positive counter-clockwise. */
function cross(xs: Float64Array, ys: Float64Array, o: number, a: number, b: number): number {
  return (xs[a] - xs[o]) * (ys[b] - ys[o]) - (ys[a] - ys[o]) * (xs[b] - xs[o]);
}

/** The convex hull of points 0..n−1 (Andrew's monotone chain), counter-clockwise, into `out`; returns its size. */
export function convexHull(xs: Float64Array, ys: Float64Array, n: number, out: Int32Array): number {
  // Insertion sort by (x, y) on the indices: n is a group's size, small.
  const idx = out;
  for (let i = 0; i < n; i++) idx[i] = i;
  for (let i = 1; i < n; i++) {
    const v = idx[i];
    let j = i - 1;
    while (j >= 0 && (xs[idx[j]] > xs[v] || (xs[idx[j]] === xs[v] && ys[idx[j]] > ys[v]))) idx[j + 1] = idx[j--];
    idx[j + 1] = v;
  }
  if (n < 3) return n;
  const hull = HULL.length >= 2 * n ? HULL : (HULL = new Int32Array(2 * n));
  let k = 0;
  for (let i = 0; i < n; i++) {
    while (k >= 2 && cross(xs, ys, hull[k - 2], hull[k - 1], idx[i]) <= 0) k--;
    hull[k++] = idx[i];
  }
  for (let i = n - 2, t = k + 1; i >= 0; i--) {
    while (k >= t && cross(xs, ys, hull[k - 2], hull[k - 1], idx[i]) <= 0) k--;
    hull[k++] = idx[i];
  }
  for (let i = 0; i < k - 1; i++) out[i] = hull[i];
  return k - 1;
}

/** Segment `k` of `out` from (e0, n0) to (e1, n1) at height `y`, in three.js coordinates; returns the next segment, `k` when full. */
function put(out: Float32Array, k: number, y: number, e0: number, n0: number, e1: number, n1: number): number {
  if ((k + 1) * 6 > out.length) return k;
  const o = k * 6;
  out[o] = e0;
  out[o + 1] = y;
  out[o + 2] = -n0;
  out[o + 3] = e1;
  out[o + 4] = y;
  out[o + 5] = -n1;
  return k + 1;
}

/**
 * The hull `hull[0..h)` of (xs, ys) grown by `pad` m with rounded corners, as segments in three.js coordinates at height `y`
 * (six floats each), written into `out` from segment `at`; returns the segments written. One point gives a ring, two a
 * stadium. A hull collapsed to one point (drones at one place, as a launch radius of 0 puts them) is ringed as one drone
 * is: its sides would have no length and its corners no turn. Allocates nothing.
 */
export function roundedOutlineInto(out: Float32Array, at: number, xs: Float64Array, ys: Float64Array, hull: Int32Array, h: number, pad: number, y: number): number {
  let k = at;
  let collapsed = true;
  for (let i = 1; i < h && collapsed; i++) collapsed = xs[hull[i]] === xs[hull[0]] && ys[hull[i]] === ys[hull[0]];
  if (collapsed) {
    const e = xs[hull[0]];
    const n = ys[hull[0]];
    const steps = 4 * ARC_STEPS;
    for (let s = 0; s < steps; s++) {
      const a0 = (2 * Math.PI * s) / steps;
      const a1 = (2 * Math.PI * (s + 1)) / steps;
      k = put(out, k, y, e + pad * Math.cos(a0), n + pad * Math.sin(a0), e + pad * Math.cos(a1), n + pad * Math.sin(a1));
    }
    return k - at;
  }
  for (let i = 0; i < h; i++) {
    const p = hull[i];
    const q = hull[(i + 1) % h];
    const len = Math.hypot(xs[q] - xs[p], ys[q] - ys[p]) || 1;
    // The edge's outward normal: right of p → q for a counter-clockwise hull.
    const nx = (ys[q] - ys[p]) / len;
    const ny = -(xs[q] - xs[p]) / len;
    k = put(out, k, y, xs[p] + nx * pad, ys[p] + ny * pad, xs[q] + nx * pad, ys[q] + ny * pad);
    // The corner at q, from this edge's normal to the next edge's.
    const r = hull[(i + 2) % h];
    const len2 = Math.hypot(xs[r] - xs[q], ys[r] - ys[q]) || 1;
    const a0 = Math.atan2(ny, nx);
    let a1 = Math.atan2(-(xs[r] - xs[q]) / len2, (ys[r] - ys[q]) / len2);
    while (a1 < a0) a1 += 2 * Math.PI;
    const steps = Math.max(1, Math.ceil(((a1 - a0) / (Math.PI / 2)) * ARC_STEPS));
    for (let s = 0; s < steps; s++) {
      const b0 = a0 + ((a1 - a0) * s) / steps;
      const b1 = a0 + ((a1 - a0) * (s + 1)) / steps;
      k = put(out, k, y, xs[q] + pad * Math.cos(b0), ys[q] + pad * Math.sin(b0), xs[q] + pad * Math.cos(b1), ys[q] + pad * Math.sin(b1));
    }
  }
  return k - at;
}

/** How many segments `outlinesInto` wrote into each set. */
export interface OutlineCounts {
  full: number;
  dim: number;
}

/** `outlinesInto`'s working buffers, for up to `rows` drones in a group: its members' positions and its hull. */
export function newOutlineScratch(rows: number) {
  return { xs: new Float64Array(rows), ys: new Float64Array(rows), hull: new Int32Array(rows) };
}

export type OutlineScratch = ReturnType<typeof newOutlineScratch>;

/**
 * Every display group of `c` (`collectGroups`) as its rounded outline (`roundedOutlineInto`), `pad` m out from its members'
 * positions at their mean height: into `full` with nothing selected or while the selection relates to one of its drones
 * (`groupRelated`), else into `dim` (spec §9 rule 6). Under View as the frame holds no group, so nothing is written.
 * Allocates nothing.
 */
export function outlinesInto(full: Float32Array, dim: Float32Array, counts: OutlineCounts, c: ContactRows & SilentGroups, f: Focus, pad: number, s: OutlineScratch): OutlineCounts {
  counts.full = 0;
  counts.dim = 0;
  for (let g = 0; g < c.groups; g++) {
    let n = 0;
    let u = 0;
    for (let i = 0; i < c.fleetCount; i++) {
      if (c.rowGroupIndex[i] !== g) continue;
      const o = i * FLEET_STRIDE;
      s.xs[n] = c.fleet[o + FLEET.e];
      s.ys[n] = c.fleet[o + FLEET.n];
      u += c.fleet[o + FLEET.u];
      n++;
    }
    if (n === 0) continue;
    const h = convexHull(s.xs, s.ys, n, s.hull);
    if (f.selection === null || groupRelated(c, f, g)) counts.full += roundedOutlineInto(full, counts.full, s.xs, s.ys, s.hull, h, pad, u / n);
    else counts.dim += roundedOutlineInto(dim, counts.dim, s.xs, s.ys, s.hull, h, pad, u / n);
  }
  return counts;
}
