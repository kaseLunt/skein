import { FLEET, FLEET_STRIDE } from '../transport/frame';
import type { ContactRows, SilentGroups } from './contact';
import { type Focus, droneRelated } from './focus';
import { BADGE_NE, BOX_PX } from './symbolGeometry';

/*
 * The out-of-contact groups' outlines (M2 §9, U4; X1, the owner's choice of 2026-10-12): each display group of silent drones
 * (`collectGroups`) outlined by the boundary of the union of discs of radius `OUTLINE_PAD_PX` on screen about each member's
 * anchor and its no-contact badge's centre: a compact group one blob, a scattered one beads, never a hull that takes in the
 * ground between them (the station, the heard fleet). Labeled `4 OUT` over `LAST 0:42` when it holds two or more
 * (`labeledGroup`). Pure geometry: `GroupOutlines` draws it, `writeSymbols` anchors the labels.
 */

/** An outline stands this far outside its drones' anchors and badges, CSS px: clear of a 48 px cell's frame and halo (U4). */
export const OUTLINE_PAD_PX = 16;
/**
 * A silent drone's no-contact badge stands this far right of and above its anchor on screen, CSS px: the frame's NE badge
 * slot (`BADGE_NE`, in the cell's own pixels, y down), where Task 6 draws it. Each member's second disc is centred there.
 */
export const BADGE_RIGHT_PX = BADGE_NE[0] - BOX_PX / 2;
export const BADGE_UP_PX = BOX_PX / 2 - BADGE_NE[1];
/** A group's label anchor stands this far above its anchor member, CSS px: on the top of that member's badge disc. */
export const LABEL_LIFT_PX = BADGE_UP_PX + OUTLINE_PAD_PX;
/** The most a segment may fall inside the arc it stands for, CSS px (its sagitta): under it, the segments read as a curve. */
const SAGITTA_PX = 0.25;
const TAU = 2 * Math.PI;
/** The turn one segment of an arc on the pad's circle may take, rad (18 to a whole circle): its sagitta under `SAGITTA_PX`. */
const ARC_STEP_RAD = 2 * Math.acos(1 - SAGITTA_PX / OUTLINE_PAD_PX);
/**
 * A circle's turn in bins, for the quick test that other discs cover all of it: a bin wholly inside some disc's arc is
 * covered, and a circle with all its bins covered draws nothing, the whole sweep skipped (an inner drone of a huddle).
 */
const BINS = 32;
const BIN_RAD = TAU / BINS;
/** All `BINS` bits set, as an int32. */
const ALL_BINS = -1;
/** Shellsort's gaps (Ciura's, one more): its passes over a group's centres and a circle's arcs, at most 2 × `MAX_DRONES`. */
const GAPS = [1577, 701, 301, 132, 57, 23, 10, 4, 1];
/**
 * A group's centres are thinned to the first in each square cell this many CSS px across before the union (`thinCentres`):
 * centres a pixel apart draw the same outline, and a dense column or ring of drones would otherwise give each disc hundreds
 * of overlapping neighbours. A dropped centre stands within √2 cells of a kept one, so the outline moves at most that far.
 */
const THIN_PX = 1;
/** Past this many centres after the 1 px pass, a second pass at `COARSE_THIN_PX` (the cells nest, so the bound is √2 × 4 px). */
const COARSE_AFTER = 256;
const COARSE_THIN_PX = 4;
/**
 * The segments one member standing alone draws: each of its two circles less the arc the other covers, 2π − 2 acos(d / 2r)
 * with d its badge's offset, in arcs of at most `ARC_STEP_RAD` (26: two arcs of 13). The layer's buffers hold this many for
 * every drone (`MAX_OUTLINE_SEGMENTS`).
 */
export const MEMBER_SEGMENTS = 2 * Math.ceil((TAU - 2 * Math.acos(Math.hypot(BADGE_RIGHT_PX, BADGE_UP_PX) / (2 * OUTLINE_PAD_PX))) / ARC_STEP_RAD);

/** The view the outlines are drawn for, as the camera rig publishes it (`view`). */
export interface OutlineView {
  /** Metres per CSS px at the focus. */
  mpp: number;
  /** North on screen stands this many radians clockwise from up (`Pose.azimuth`). */
  azimuth: number;
}

/**
 * A screen offset, `rightPx` right and `upPx` up, as metres east and north on the ground at the view's scale and turn, into
 * `out[0..1]`: screen right is (cos a, sin a) east and north, screen up (−sin a, cos a). At the focus's scale and with no
 * tilt, as the pad is. Returns `out`.
 */
export function groundOffsetInto(out: Float64Array, rightPx: number, upPx: number, v: OutlineView): Float64Array {
  const cos = Math.cos(v.azimuth);
  const sin = Math.sin(v.azimuth);
  out[0] = v.mpp * (rightPx * cos - upPx * sin);
  out[1] = v.mpp * (rightPx * sin + upPx * cos);
  return out;
}

/**
 * Whether display group `g` carries a group label (`4 OUT`, U4): two or more drones. A one-drone group's outline has no
 * label, its own label saying it; −1, a heard row's index, is in no group. The one rule the symbol layer's `DRONE_GROUPED`
 * and the label anchors read.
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

/** Sort `a[0..n)` ascending in place (shellsort). Allocates nothing. */
function sortPrefix(a: Float64Array, n: number): void {
  for (let g = 0; g < GAPS.length; g++) {
    const gap = GAPS[g];
    for (let i = gap; i < n; i++) {
      const v = a[i];
      let j = i;
      for (; j >= gap && a[j - gap] > v; j -= gap) a[j] = a[j - gap];
      a[j] = v;
    }
  }
}

/** Whether centre `a` comes before centre `b`: by x, then y (the neighbour sweep's order). */
function byX(s: OutlineScratch, a: number, b: number): boolean {
  return s.xs[a] < s.xs[b] || (s.xs[a] === s.xs[b] && s.ys[a] < s.ys[b]);
}

/** Whether centre `a` comes before centre `b`: by cell (`s.cellX`, `s.cellY`), then by index, so a cell's first centre leads. */
function byCell(s: OutlineScratch, a: number, b: number): boolean {
  const { cellX, cellY } = s;
  return cellX[a] < cellX[b] || (cellX[a] === cellX[b] && (cellY[a] < cellY[b] || (cellY[a] === cellY[b] && a < b)));
}

/** Sort `s.order[0..m)` by `before` in place (shellsort). Allocates nothing. */
function sortOrder(s: OutlineScratch, m: number, before: (s: OutlineScratch, a: number, b: number) => boolean): void {
  const { order } = s;
  for (let g = 0; g < GAPS.length; g++) {
    const gap = GAPS[g];
    for (let i = gap; i < m; i++) {
      const v = order[i];
      let j = i;
      for (; j >= gap && before(s, v, order[j - gap]); j -= gap) order[j] = order[j - gap];
      order[j] = v;
    }
  }
}

/**
 * `s.order[0..m)` thinned to the first centre (the lowest index: a member's anchor before its badge, members in frame order)
 * of each square cell `cell` m across on the ground; returns how many remain. Coincident centres share a cell, so drones
 * at one place, as a launch radius of 0 puts them, count once. Allocates nothing.
 */
function thinPass(s: OutlineScratch, m: number, cell: number): number {
  const { xs, ys, order, cellX, cellY } = s;
  for (let i = 0; i < m; i++) {
    const p = order[i];
    cellX[p] = Math.floor(xs[p] / cell);
    cellY[p] = Math.floor(ys[p] / cell);
  }
  sortOrder(s, m, byCell);
  let kept = 0;
  for (let i = 0; i < m; i++) {
    const p = order[i];
    if (kept > 0 && cellX[order[kept - 1]] === cellX[p] && cellY[order[kept - 1]] === cellY[p]) continue;
    order[kept++] = p;
  }
  return kept;
}

/**
 * Centres 0..n−1 of the scratch thinned to one a `THIN_PX` cell at the view's scale (`mpp`), and to one a `COARSE_THIN_PX`
 * cell when more than `COARSE_AFTER` remain, then sorted by x and then y into `s.order` for the neighbour sweep; returns how
 * many remain, also kept in `s.kept`, with the coarsest cell used in `s.cellPx`. Allocates nothing.
 */
function thinCentres(s: OutlineScratch, n: number, mpp: number): number {
  for (let i = 0; i < n; i++) s.order[i] = i;
  let m = thinPass(s, n, THIN_PX * mpp);
  s.cellPx = THIN_PX;
  if (m > COARSE_AFTER) {
    m = thinPass(s, m, COARSE_THIN_PX * mpp);
    s.cellPx = COARSE_THIN_PX;
  }
  sortOrder(s, m, byX);
  s.kept = m;
  return m;
}

/** The bins (`BINS`) lying wholly inside the arc from `from` to `to`, rad (0 ≤ from < 2π, to − from ≤ π), as a bit mask. */
function binsWithin(from: number, to: number): number {
  let mask = 0;
  for (let b = Math.ceil(from / BIN_RAD), last = Math.floor(to / BIN_RAD); b < last; b++) mask |= 1 << (b & (BINS - 1));
  return mask;
}

/**
 * The arc of the circle of radius `r` about (cx, cy) from angle `a0` to `a1`, rad (a0 < a1), in the fewest equal segments
 * whose sagitta stays under `SAGITTA_PX` (each turning at most `ARC_STEP_RAD`), at height `y`, into `out` from segment `k`;
 * its ends exactly at `a0` and `a1`. A segment past `out`'s end is refused and counted in `s.cut`. Returns the next segment.
 * Allocates nothing.
 */
function arcInto(out: Float32Array, k: number, s: OutlineScratch, cx: number, cy: number, r: number, a0: number, a1: number, y: number): number {
  const steps = Math.ceil((a1 - a0) / ARC_STEP_RAD);
  let e0 = cx + r * Math.cos(a0);
  let n0 = cy + r * Math.sin(a0);
  for (let t = 1; t <= steps; t++) {
    const a = t === steps ? a1 : a0 + ((a1 - a0) * t) / steps;
    const e1 = cx + r * Math.cos(a);
    const n1 = cy + r * Math.sin(a);
    const next = put(out, k, y, e0, n0, e1, n1);
    if (next === k) s.cut++;
    k = next;
    e0 = e1;
    n0 = n1;
  }
  return k;
}

/**
 * The arcs of the circle of radius `r` about (cx, cy) that no other disc covers, given the covered arcs `s.starts` and
 * `s.ends[0..n)` (rad; one wrapping past 2π also given once less 2π), into `out` from segment `k` at height `y`: the
 * coverage depth swept from 0 to 2π, its opening and closing angles each in its own sorted order (which counts the depth
 * exactly), the circle shown wherever it is 0. A gap from 0 is held back to join one that runs to 2π, so an arc through
 * angle 0 is one arc. With nothing covered, the whole circle. Returns the next segment. Allocates nothing.
 */
function gapsInto(out: Float32Array, k: number, s: OutlineScratch, n: number, cx: number, cy: number, r: number, y: number): number {
  if (n === 0) return arcInto(out, k, s, cx, cy, r, 0, TAU, y);
  const { starts, ends } = s;
  sortPrefix(starts, n);
  sortPrefix(ends, n);
  let depth = 0;
  let from = 0;
  let closed = false;
  let head = -1;
  // A cover closes only on a true comparison, so a step that compares nothing opens one: the sweep ends in at most 2n steps
  // whatever the numbers (a NaN once spun it forever).
  for (let i = 0, j = 0; i < n; ) {
    if (j < n && ends[j] < starts[i]) {
      if (--depth === 0) {
        from = ends[j];
        closed = true;
      }
      j++;
    } else {
      const to = Math.min(starts[i], TAU);
      if (depth === 0 && to > from) {
        if (closed) k = arcInto(out, k, s, cx, cy, r, from, to, y);
        else head = to;
      }
      depth++;
      i++;
    }
  }
  // Every cover closes by the last end: from there to 2π the circle shows, joined to the gap from 0 if there is one.
  const tail = ends[n - 1];
  if (tail < TAU) k = arcInto(out, k, s, cx, cy, r, tail, head >= 0 ? TAU + head : TAU, y);
  else if (head >= 0) k = arcInto(out, k, s, cx, cy, r, 0, head, y);
  return k;
}

/**
 * The arc of the circle about (cx, cy) that centre `j`'s disc covers, appended to the scratch's covered arcs (`s.arcs` of
 * them; one wrapping past 2π twice, the second less 2π): about the direction to `j`, ± acos(d / 2r), for `j` nearer than
 * `reach` (2r). Returns the bins it covers wholly (`binsWithin`), 0 for none. Allocates nothing.
 */
function coverInto(s: OutlineScratch, cx: number, cy: number, j: number, reach: number): number {
  const dx = s.xs[j] - cx;
  const dy = s.ys[j] - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= reach * reach) return 0;
  const half = Math.acos(Math.sqrt(d2) / reach);
  let from = Math.atan2(dy, dx) - half;
  if (from < 0) from += TAU;
  const to = from + 2 * half;
  s.starts[s.arcs] = from;
  s.ends[s.arcs++] = to;
  if (to > TAU) {
    s.starts[s.arcs] = from - TAU;
    s.ends[s.arcs++] = to - TAU;
  }
  return binsWithin(from, to);
}

/**
 * The boundary of the union of the discs of radius `r` m about the scratch's centres `s.order[0..m)` (thinned, sorted by
 * x: `thinCentres`), as segments at height `y` written into `out` from segment `at`: for each circle, every arc inside no
 * other disc (`coverInto`, `gapsInto`). Its neighbours are found by a sweep along x, nearest first on both sides at once
 * and none 2r or more away in x, so a large group stays cheap; a circle the quick bin test finds covered (an inner drone of
 * a huddle) is passed over as soon as it is. Never writes past `out`'s end: what does not fit is counted in `s.cut`.
 * Returns the segments written. Allocates nothing.
 */
function discUnionInto(out: Float32Array, at: number, s: OutlineScratch, m: number, r: number, y: number): number {
  const { xs, ys, order } = s;
  const reach = 2 * r;
  let k = at;
  for (let p = 0; p < m; p++) {
    const cx = xs[order[p]];
    const cy = ys[order[p]];
    s.arcs = 0;
    let bins = 0;
    for (let lo = p - 1, hi = p + 1; bins !== ALL_BINS && (lo >= 0 || hi < m); ) {
      if (lo >= 0) {
        if (cx - xs[order[lo]] >= reach) lo = -1;
        else bins |= coverInto(s, cx, cy, order[lo--], reach);
      }
      if (hi < m) {
        if (xs[order[hi]] - cx >= reach) hi = m;
        else bins |= coverInto(s, cx, cy, order[hi++], reach);
      }
    }
    if (bins !== ALL_BINS) k = gapsInto(out, k, s, s.arcs, cx, cy, r, y);
  }
  return k - at;
}

/** How many segments `outlinesInto` wrote into each set, and how many it refused past their buffers' ends (`cut`). */
export interface OutlineCounts {
  full: number;
  dim: number;
  cut: number;
}

/**
 * `outlinesInto`'s working buffers, for up to `rows` drones in a group: its disc centres (two a member), their cells for the
 * thinning, their order, one circle's covered arcs (each neighbour's, a wrapping one twice) and how many, and the badge's
 * offset this frame. After a call, the last group's kept centres (`order[0..kept)`), the coarsest thinning cell used, px
 * (`cellPx`), and the segments refused (`cut`).
 */
export function newOutlineScratch(rows: number) {
  const centres = 2 * rows;
  return {
    xs: new Float64Array(centres),
    ys: new Float64Array(centres),
    cellX: new Float64Array(centres),
    cellY: new Float64Array(centres),
    order: new Int32Array(centres),
    starts: new Float64Array(2 * centres),
    ends: new Float64Array(2 * centres),
    arcs: 0,
    badge: new Float64Array(2),
    kept: 0,
    cellPx: THIN_PX,
    cut: 0,
  };
}

export type OutlineScratch = ReturnType<typeof newOutlineScratch>;

/**
 * Every display group of `c` (`collectGroups`) as the boundary of the union of its discs (`discUnionInto`), each of radius
 * `OUTLINE_PAD_PX` at the view's scale, about each member's position and its no-contact badge's centre (`BADGE_RIGHT_PX`
 * right, `BADGE_UP_PX` up the screen, turned with the map), thinned to one a pixel cell (`thinCentres`), at the members'
 * mean height; discs merge within a group, never across groups. Into `full` with nothing selected or while the selection
 * relates to one of its drones (`groupRelated`), else into `dim` (spec §9 rule 6); each set stops at its buffer's end, and
 * the segments refused there are counted (`cut`). A member whose position or height is no finite number is left out, and a
 * group is read to the scratch's room and no further (`newOutlineScratch`; the layer's holds every drone). Under View as
 * the frame holds no group, so nothing is written. Allocates nothing.
 */
export function outlinesInto(full: Float32Array, dim: Float32Array, counts: OutlineCounts, c: ContactRows & SilentGroups, f: Focus, v: OutlineView, s: OutlineScratch): OutlineCounts {
  counts.full = 0;
  counts.dim = 0;
  s.cut = 0;
  const r = OUTLINE_PAD_PX * v.mpp;
  const badge = groundOffsetInto(s.badge, BADGE_RIGHT_PX, BADGE_UP_PX, v);
  const room = s.xs.length / 2;
  for (let g = 0; g < c.groups; g++) {
    let n = 0;
    let u = 0;
    for (let i = 0; i < c.fleetCount && n < room; i++) {
      if (c.rowGroupIndex[i] !== g) continue;
      const o = i * FLEET_STRIDE;
      const e = c.fleet[o + FLEET.e];
      const north = c.fleet[o + FLEET.n];
      const up = c.fleet[o + FLEET.u];
      if (!Number.isFinite(e) || !Number.isFinite(north) || !Number.isFinite(up)) continue;
      s.xs[2 * n] = e;
      s.ys[2 * n] = north;
      s.xs[2 * n + 1] = e + badge[0];
      s.ys[2 * n + 1] = north + badge[1];
      u += up;
      n++;
    }
    if (n === 0) continue;
    const m = thinCentres(s, 2 * n, v.mpp);
    if (f.selection === null || groupRelated(c, f, g)) counts.full += discUnionInto(full, counts.full, s, m, r, u / n);
    else counts.dim += discUnionInto(dim, counts.dim, s, m, r, u / n);
  }
  counts.cut = s.cut;
  return counts;
}
