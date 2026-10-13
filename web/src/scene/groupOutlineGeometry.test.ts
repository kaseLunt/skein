import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import type { Selection } from '../state/store';
import { FLEET, FLEET_STRIDE } from '../transport/frame';
import { MAP_HEIGHT_M, TOP_DOWN, frameStage, newPose, placeMap, stageCameras } from './cameraMath';
import { MAX_GROUPS, collectGroups } from './contact';
import { newFocus, updateFocus } from './focus';
import { MAX_DRONES, newFrameCache } from './frameCache';
import { MAX_OUTLINE_SEGMENTS } from './GroupOutlines';
import {
  BADGE_RIGHT_PX,
  BADGE_UP_PX,
  LABEL_LIFT_PX,
  OUTLINE_PAD_PX,
  type OutlineView,
  groundOffsetInto,
  labeledGroup,
  newOutlineScratch,
  outlinesInto,
} from './groupOutlineGeometry';
import { sceneStats } from './sceneStats';
import { BADGE_NE, BOX_PX } from './symbolGeometry';

type Frame = ReturnType<typeof newFrameCache>;

/** A cache whose fleet rows are (id, e, n, age) and contact rows (id, silent, group). */
function cache(rows: [number, number, number, number, 0 | 1, number][]) {
  const c = newFrameCache();
  rows.forEach(([id, e, n, age, silent, group], i) => {
    c.fleet.set([id, e, n, 300, age], i * FLEET_STRIDE);
    c.contact.set([id, silent, 3, -1, -1, 1, group], i * 7);
  });
  c.fleetCount = c.contactCount = rows.length;
  return c;
}

/**
 * A display frame of silent groups and heard drones, its groups gathered: group k's members silent, labeled k + 1, at
 * 100 (k + 1) m, so a segment's height names its group (their mean); the heard drones at 50 m, in no group.
 */
function groups(members: [number, number][][], heard: [number, number][] = []): Frame {
  const c = newFrameCache();
  let i = 0;
  const row = (e: number, n: number, u: number, silent: number, group: number) => {
    c.fleet.set([i + 1, e, n, u, 30], i * FLEET_STRIDE);
    c.contact.set([i + 1, silent, 3, -1, -1, 0, group], i * 7);
    i++;
  };
  members.forEach((g, k) => g.forEach(([e, n]) => row(e, n, 100 * (k + 1), 1, k + 1)));
  heard.forEach(([e, n]) => row(e, n, 50, 0, 0));
  c.fleetCount = c.contactCount = i;
  collectGroups(c);
  return c;
}

/** Nothing selected: every group's outline in the full set. */
const NOTHING = newFocus();

/** The segments `outlinesInto` writes for `c` in the view `v` with nothing selected, copied: [e0, n0, e1, n1, height] each. */
function draw(c: Frame, v: OutlineView, capacity = 4096): number[][] {
  const full = new Float32Array(6 * capacity);
  const n = outlinesInto(full, new Float32Array(6), { full: 0, dim: 0 }, c, NOTHING, v, newOutlineScratch(MAX_DRONES));
  expect(n.dim).toBe(0);
  return Array.from({ length: n.full }, (_, k) => [full[k * 6], -full[k * 6 + 2], full[k * 6 + 3], -full[k * 6 + 5], full[k * 6 + 1]]);
}

/** Each group's disc centres as the rule gives them: each member's anchor and its badge's centre, by group index. */
function centresOf(c: Frame, v: OutlineView): [number, number][][] {
  const b = groundOffsetInto(new Float64Array(2), BADGE_RIGHT_PX, BADGE_UP_PX, v);
  const out: [number, number][][] = Array.from({ length: c.groups }, () => []);
  for (let i = 0; i < c.fleetCount; i++) {
    const g = c.rowGroupIndex[i];
    if (g < 0) continue;
    const e = c.fleet[i * FLEET_STRIDE + FLEET.e];
    const n = c.fleet[i * FLEET_STRIDE + FLEET.n];
    out[g].push([e, n], [e + b[0], n + b[1]]);
  }
  return out;
}

/** The nearest of `centres` to (e, n), m. */
const nearest = (centres: [number, number][], e: number, n: number) => Math.min(...centres.map(([x, y]) => Math.hypot(e - x, n - y)));

/**
 * Whether segments `segs` enclose (e, n): an odd count of them crosses the ray from it eastward. The union's boundary is
 * closed loops, so the parity is the enclosure (a point in a hole of the union counts as outside, as it is).
 */
function encloses(segs: number[][], e: number, n: number): boolean {
  let odd = false;
  for (const [x0, y0, x1, y1] of segs) if (y0 > n !== y1 > n && e < x0 + ((n - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
  return odd;
}

/**
 * The closed loops segments `segs` form, as their sizes in segments, ascending: each end of each segment meets exactly one
 * end of another within `tol` m. Null when an end is open or meets two or more.
 */
function loops(segs: number[][], tol = 1e-3): number[] | null {
  const parent = segs.map((_, k) => k);
  const root = (k: number): number => (parent[k] === k ? k : (parent[k] = root(parent[k])));
  const ends = segs.flatMap(([x0, y0, x1, y1], k) => [
    [x0, y0, k],
    [x1, y1, k],
  ]);
  for (let p = 0; p < ends.length; p++) {
    const meets = ends.filter((q, j) => j !== p && q[2] !== ends[p][2] && Math.hypot(q[0] - ends[p][0], q[1] - ends[p][1]) <= tol);
    if (meets.length !== 1) return null;
    parent[root(ends[p][2])] = root(meets[0][2]);
  }
  const sizes = new Map<number, number>();
  for (let k = 0; k < segs.length; k++) sizes.set(root(k), (sizes.get(root(k)) ?? 0) + 1);
  return [...sizes.values()].sort((a, b) => a - b);
}

/** A seeded uniform generator in [0, 1) (mulberry32): the same scatter on every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * To the segments' own resolution: they are the GPU's Float32 positions, whose step below 8192 m is at most 2^-11 m, so each
 * coordinate rounds by half of it and a distance by at most √2 × 2^-12; the fleet rows the centres come from are Float32 too.
 */
const EPS = 2 ** -10;

/** A north-up map at 1 m per CSS px: the pad 16 m, the badge 15 m east and 13 m north of each anchor (19.8 m off). */
const UNIT: OutlineView = { mpp: 1, azimuth: 0 };

/** The segments one member alone draws: each of its two circles less the arc the other covers, 13 segments each. */
const LONE = 26;

describe('out-of-contact groups (M2 §9, U4)', () => {
  test("the display frame's groups: each silent group by its label, its size, its newest heartbeat; heard drones in none", () => {
    const c = cache([[1, 0, 0, 0.4, 0, 0], [2, 100, 0, 61, 1, 2], [3, 200, 50, 42, 1, 2], [5, 900, 900, 30, 1, 5]]);
    collectGroups(c);
    expect(c.groups).toBe(2);
    expect([...c.groupLabel.subarray(0, 2)]).toEqual([2, 5]);
    expect([...c.groupSize.subarray(0, 2)]).toEqual([2, 1]);
    expect([...c.groupAge.subarray(0, 2)]).toEqual([42, 30]);
    expect([...c.rowGroupIndex.subarray(0, 4)]).toEqual([-1, 0, 0, 1]);
    // A group label for two or more; a one-drone group's ring has none (its own label says it); a heard row is in none.
    expect([labeledGroup(c, 0), labeledGroup(c, 1), labeledGroup(c, c.rowGroupIndex[0])]).toEqual([true, false, false]);
  });

  test("a member's second centre is its no-contact badge's: the NE slot, 15 px right of and 13 px above its anchor on screen, on a north-up map and a turned one alike (X1, item 4)", () => {
    // Read from the slot the badge is drawn in (`BADGE_NE`, the cell's pixels, y down), never written again.
    expect([BADGE_RIGHT_PX, BADGE_UP_PX]).toEqual([BADGE_NE[0] - BOX_PX / 2, BOX_PX / 2 - BADGE_NE[1]]);
    expect([BADGE_RIGHT_PX, BADGE_UP_PX, LABEL_LIFT_PX]).toEqual([15, 13, 13 + OUTLINE_PAD_PX]);
    // On the app's own map camera (`placeMap`) at 3 m per px over (4000, 5000) at 600 m, turned through four azimuths: the
    // centre lands where the badge does, 15 px right and 13 px up (screen y grows down), as the symbol's sprite draws it.
    const [width, height] = [800, 600];
    for (const azimuth of [0, 0.7, Math.PI / 2, -2.4]) {
      const { ortho, persp } = stageCameras();
      frameStage(ortho, persp, width, height);
      const pose = newPose();
      Object.assign(pose, { target: [4000, 600, -5000], distance: MAP_HEIGHT_M, polar: TOP_DOWN, azimuth });
      placeMap(ortho, pose, 3);
      ortho.updateMatrixWorld();
      const px = (e: number, n: number) => {
        const p = new THREE.Vector3(e, 600, -n).project(ortho);
        return [((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height];
      };
      const b = groundOffsetInto(new Float64Array(2), BADGE_RIGHT_PX, BADGE_UP_PX, { mpp: 3, azimuth });
      const [ax, ay] = px(4100, 5050);
      const [bx, by] = px(4100 + b[0], 5050 + b[1]);
      expect(bx - ax, `azimuth ${azimuth}`).toBeCloseTo(BADGE_NE[0] - BOX_PX / 2, 3);
      expect(by - ay, `azimuth ${azimuth}`).toBeCloseTo(BADGE_NE[1] - BOX_PX / 2, 3);
    }
  });

  test('pad: every outline vertex stands at least the pad from every centre of its group, its anchors and badge centres alike, and within the pad of one (Task 13 Step 3, reworded, as geometry)', () => {
    const rnd = rng(7);
    // A huddle that merges into one blob, a scatter that stays beads, and a diagonal chain, near and far, north up and turned.
    const huddle: [number, number][] = Array.from({ length: 6 }, () => [3000 + 40 * rnd(), 3000 + 40 * rnd()]);
    const scatter: [number, number][] = Array.from({ length: 10 }, () => [1000 + 6000 * rnd(), 1000 + 6000 * rnd()]);
    const chain: [number, number][] = Array.from({ length: 8 }, (_, k) => [5000 + 18 * k, 1000 + 17 * k]);
    const c = groups([huddle, scatter, chain]);
    for (const v of [UNIT, { mpp: 4, azimuth: 0.7 }, { mpp: 12, azimuth: -2.4 }, { mpp: 30, azimuth: Math.PI / 2 }]) {
      const r = OUTLINE_PAD_PX * v.mpp;
      const centres = centresOf(c, v);
      const segs = draw(c, v);
      const vertices = [0, 0, 0];
      for (const [e0, n0, e1, n1, u] of segs) {
        const g = u / 100 - 1;
        vertices[g] += 2;
        for (const [e, n] of [[e0, n0], [e1, n1]]) {
          const d = nearest(centres[g], e, n);
          expect(d, `group ${g} at ${v.mpp} m/px, turned ${v.azimuth}`).toBeGreaterThanOrEqual(r - EPS);
          expect(d, `group ${g} at ${v.mpp} m/px, turned ${v.azimuth}`).toBeLessThanOrEqual(r + EPS);
        }
      }
      // Every group outlined: the check above reads each.
      expect(vertices.every((k) => k > 0), `${v.mpp} m/px`).toBe(true);
    }
  });

  test("X1's point: the ground station or a heard drone between two clusters about 6 km apart, where the hull stood, lies in no disc and inside no outline (the owner's choice, 2026-10-12)", () => {
    // Cut Off's shape: a western cluster of 7 and an eastern one of 8, their centres 6.1 km apart.
    const west: [number, number][] = [[0, 0], [220, 140], [-180, 260], [90, -310], [330, -120], [-260, -90], [150, 380]].map(([e, n]) => [1500 + e, 2500 + n]);
    const east: [number, number][] = [[0, 0], [-240, 120], [200, 280], [-90, -330], [310, -160], [-300, -40], [120, 400], [380, 60]].map(([e, n]) => [7300 + e, 4300 + n]);
    // Each point on the line between a western and an eastern member, so inside any hull of the group: the station halfway
    // between the clusters' first members, a heard drone 65 % of the way from west[3] to east[5].
    const station: [number, number] = [(west[0][0] + east[0][0]) / 2, (west[0][1] + east[0][1]) / 2];
    const heard: [number, number] = [0.35 * west[3][0] + 0.65 * east[5][0], 0.35 * west[3][1] + 0.65 * east[5][1]];
    const c = groups([[...west, ...east]], [heard]);
    // The heard drone is no member.
    expect([c.groups, c.rowGroupIndex[west.length + east.length]]).toEqual([1, -1]);
    // Near, mid and far, by the label tiers' scales (5 and 16 m per px).
    for (const mpp of [4, 10, 30]) {
      const v = { mpp, azimuth: 0 };
      const r = OUTLINE_PAD_PX * mpp;
      const segs = draw(c, v);
      const centres = centresOf(c, v)[0];
      for (const [name, [e, n]] of [['station', station], ['heard drone', heard]] as const) {
        expect(nearest(centres, e, n), `${name} at ${mpp} m/px`).toBeGreaterThan(r);
        expect(encloses(segs, e, n), `${name} at ${mpp} m/px`).toBe(false);
      }
      // The check can say yes: every member's anchor is inside the outline.
      for (const [e, n] of [...west, ...east]) expect(encloses(segs, e, n), `member (${e}, ${n}) at ${mpp} m/px`).toBe(true);
    }
  });

  test('merge: two members nearer than 2r draw one closed boundary with no arc inside the union; farther than 2r and the badge offset, two beads; discs never merge across groups', () => {
    const r = OUTLINE_PAD_PX;
    // 20 m apart at 1 m per px: under 2r (32 m), so all four discs merge.
    const near = groups([[[1000, 1000], [1020, 1000]]]);
    const one = draw(near, UNIT);
    expect(loops(one)).toEqual([one.length]);
    const centres = centresOf(near, UNIT)[0];
    for (const [e0, n0, e1, n1] of one) for (const [e, n] of [[e0, n0], [e1, n1]]) expect(nearest(centres, e, n)).toBeGreaterThanOrEqual(r - EPS);
    // Fewer than two members' outlines: the arcs inside the union are gone.
    expect(one.length).toBeLessThan(2 * LONE);
    // 60 m apart: past 2r and the badge's 19.8 m (51.8 m), so each member is a bead of its own, one member's outline each.
    expect(loops(draw(groups([[[1000, 1000], [1060, 1000]]]), UNIT))).toEqual([LONE, LONE]);
    // The near pair in two groups: two whole outlines that overlap, each group's discs merged only with its own.
    const across = draw(groups([[[1000, 1000]], [[1020, 1000]]]), UNIT);
    expect(loops(across.filter((s) => s[4] === 100))).toEqual([LONE]);
    expect(loops(across.filter((s) => s[4] === 200))).toEqual([LONE]);
  });

  test("coincident members (a launch radius of 0) draw exactly one member's outline, its two discs; one member alone is the union of its two discs", () => {
    const v = { mpp: 2, azimuth: 0 };
    const r = OUTLINE_PAD_PX * v.mpp;
    const c = groups([[[2000, 3000]]]);
    const lone = draw(c, v);
    expect(loops(lone)).toEqual([LONE]);
    // Each vertex on one of its two circles (the pad from one centre) and outside the other.
    const [anchor, badge] = centresOf(c, v)[0];
    for (const [e0, n0, e1, n1] of lone) {
      for (const [e, n] of [[e0, n0], [e1, n1]]) {
        const [da, db] = [Math.hypot(e - anchor[0], n - anchor[1]), Math.hypot(e - badge[0], n - badge[1])];
        expect(Math.min(da, db)).toBeCloseTo(r, 3);
        expect(Math.max(da, db)).toBeGreaterThanOrEqual(r - EPS);
      }
    }
    for (const n of [2, 3]) expect(draw(groups([Array.from({ length: n }, (): [number, number] => [2000, 3000])]), v), `${n} at one point`).toEqual(lone);
  });

  test('each arc is cut into the fewest segments that keep its sagitta under 0.25 px', () => {
    const v = { mpp: 3, azimuth: 0 };
    const segs = draw(groups([[[2000, 3000]]]), v);
    /** A chord of `len` px on the 16 px circle falls this far inside its arc, px. */
    const sagitta = (len: number) => OUTLINE_PAD_PX - Math.sqrt(OUTLINE_PAD_PX ** 2 - (len / 2) ** 2);
    for (const [e0, n0, e1, n1] of segs) expect(sagitta(Math.hypot(e1 - e0, n1 - n0) / v.mpp)).toBeLessThanOrEqual(0.25 + 1e-6);
    // Each of the two arcs, 2π less the 2 acos(19.8 / 32) the other disc covers, in equal segments: one fewer would sag more.
    const arc = 2 * Math.PI - 2 * Math.acos(Math.hypot(BADGE_RIGHT_PX, BADGE_UP_PX) / (2 * OUTLINE_PAD_PX));
    const each = segs.length / 2;
    expect(OUTLINE_PAD_PX * (1 - Math.cos(arc / each / 2))).toBeLessThanOrEqual(0.25);
    expect(OUTLINE_PAD_PX * (1 - Math.cos(arc / (each - 1) / 2))).toBeGreaterThan(0.25);
  });

  test("a group at the fleet's maximum size at far zoom writes no more than the layer's buffers hold and throws nothing; a frame past them is cut at the buffer's end", () => {
    const rnd = rng(12);
    const scatter: [number, number][] = Array.from({ length: MAX_DRONES }, () => [8000 * rnd(), 8000 * rnd()]);
    const huddle: [number, number][] = Array.from({ length: MAX_DRONES }, () => [5000 + 300 * rnd(), 5000 + 300 * rnd()]);
    const written: number[] = [];
    for (const [members, mpp] of [[scatter, 30], [scatter, 5], [huddle, 30], [huddle, 1]] as const) {
      const c = groups([members]);
      expect(c.groupSize[0]).toBe(MAX_DRONES);
      // The layer's own capacity per set, each with a guard band past its end that no write may reach.
      const sets = [0, 1].map(() => {
        const buf = new ArrayBuffer(4 * 6 * (MAX_OUTLINE_SEGMENTS + 8));
        new Float32Array(buf).fill(-7);
        return { out: new Float32Array(buf, 0, 6 * MAX_OUTLINE_SEGMENTS), guard: new Float32Array(buf, 4 * 6 * MAX_OUTLINE_SEGMENTS) };
      });
      const n = outlinesInto(sets[0].out, sets[1].out, { full: 0, dim: 0 }, c, NOTHING, { mpp, azimuth: 0 }, newOutlineScratch(MAX_DRONES));
      expect(n.full).toBeLessThanOrEqual(MAX_OUTLINE_SEGMENTS);
      expect(n.dim).toBe(0);
      for (const s of sets) expect(s.guard.every((x) => x === -7)).toBe(true);
      written.push(n.full);
    }
    // The scatter near enough to stay beads would take some 13,000 segments: cut at the buffer's end. The rest fit.
    expect(written[1]).toBe(MAX_OUTLINE_SEGMENTS);
    expect([written[0], written[2], written[3]].every((k) => k > 0 && k < MAX_OUTLINE_SEGMENTS)).toBe(true);
  });

  test('a member whose position is no number is left out, and a group past the scratch is cut at its room: the outlines still end, every float written a number (a mutant hung the sweep on NaN, Task 12c)', () => {
    // Two members far apart and a third at NaN: the two drawn alone, nothing else.
    const c = groups([[[1000, 1000], [3000, 1000], [NaN, 2000]]]);
    const full = new Float32Array(6 * 256);
    const n = outlinesInto(full, new Float32Array(6), { full: 0, dim: 0 }, c, NOTHING, UNIT, newOutlineScratch(8));
    expect(n.full).toBe(2 * LONE);
    expect(full.subarray(0, 6 * n.full).every(Number.isFinite)).toBe(true);
    // Ten members, 100 m apart, into a scratch with room for four: the first four drawn, then it ends.
    const ten = groups([Array.from({ length: 10 }, (_, k): [number, number] => [1000 + 100 * k, 1000])]);
    const m = outlinesInto(full, new Float32Array(6), { full: 0, dim: 0 }, ten, NOTHING, UNIT, newOutlineScratch(4));
    expect(m.full).toBe(4 * LONE);
    expect(full.subarray(0, 6 * m.full).every(Number.isFinite)).toBe(true);
  });

  test("the layer's outlines: a group of two at its drones' mean height, one drone alone; full with nothing selected or a member selected, dimmed otherwise", () => {
    // Group 2 is D2 and D3, 100 m apart, at 300 m and 500 m; group 5 is D5 alone at 300 m; D1 is heard. At 1.25 m per px the
    // pad is 20 m and the badge 24.8 m off: D2 and D3 are two beads.
    const c = cache([[1, 0, 0, 0.4, 0, 0], [2, 0, 0, 61, 1, 2], [3, 100, 0, 42, 1, 2], [5, 900, 900, 30, 1, 5]]);
    c.fleet[2 * FLEET_STRIDE + 3] = 500;
    collectGroups(c);
    const full = new Float32Array(6 * 128);
    const dim = new Float32Array(6 * 128);
    const s = newOutlineScratch(8);
    const v = { mpp: 1.25, azimuth: 0 };
    const draw = (selection: Selection | null) => {
      const f = newFocus();
      updateFocus(f, selection, new Float32Array(0));
      return { ...outlinesInto(full, dim, { full: 0, dim: 0 }, c, f, v, s) };
    };
    expect(draw(null)).toEqual({ full: 2 * LONE + LONE, dim: 0 });
    const heights = (out: Float32Array, from: number, to: number) => [...new Set(Array.from({ length: to - from }, (_, k) => out[(from + k) * 6 + 1]))];
    expect([heights(full, 0, 2 * LONE), heights(full, 2 * LONE, 3 * LONE)]).toEqual([[400], [300]]);
    // D5 selected: its outline full, the other group dimmed; a heard drone or a track selected: both dimmed.
    expect(draw({ kind: 'drone', id: 5 })).toEqual({ full: LONE, dim: 2 * LONE });
    expect(draw({ kind: 'drone', id: 1 })).toEqual({ full: 0, dim: 3 * LONE });
    expect(draw({ kind: 'track', origin: 1, seq: 1 })).toEqual({ full: 0, dim: 3 * LONE });
    // No groups (as under View as): nothing written.
    c.groups = 0;
    expect(draw(null)).toEqual({ full: 0, dim: 0 });
  });

  test('at most MAX_GROUPS groups are gathered: a further group is in none, so neither outlined nor anchored', () => {
    // MAX_GROUPS + 1 silent drones, each alone in a group of its own, 100 m apart.
    const c = cache(Array.from({ length: MAX_GROUPS + 1 }, (_, i): [number, number, number, number, 0 | 1, number] => [i + 1, 100 * i, 0, 30, 1, i + 1]));
    collectGroups(c);
    expect([c.groups, c.groupLabel[MAX_GROUPS - 1], c.rowGroupIndex[MAX_GROUPS - 1], c.rowGroupIndex[MAX_GROUPS]]).toEqual([MAX_GROUPS, MAX_GROUPS, MAX_GROUPS - 1, -1]);
    const n = outlinesInto(new Float32Array(6 * LONE * (MAX_GROUPS + 1)), new Float32Array(6), { full: 0, dim: 0 }, c, newFocus(), UNIT, newOutlineScratch(8));
    expect(n).toEqual({ full: LONE * MAX_GROUPS, dim: 0 });
  });

  test("the outline layer frees both its line sets when it unmounts (M1.5c Task 12's review: a remount leaked a layer's buffers)", () => {
    const layer = readFileSync(new URL('./GroupOutlines.tsx', import.meta.url), 'utf8');
    expect(layer).toMatch(/useEffect\(\s*\(\)\s*=>\s*\(\)\s*=>\s*\{\s*disposeWideLines\(res\.full\);\s*disposeWideLines\(res\.dim\);\s*\},\s*\[res\],?\s*\);/);
  });

  test("the outline layer's frame loop hands the gate the store's own layers and the camera rig's view, and reports what both its sets drew as `outlineSegments` (M2a Task 11: the design-lead's ruling (c); review M-1)", () => {
    // Comments aside: a name in a comment proves nothing of the code.
    const layer = readFileSync(new URL('./GroupOutlines.tsx', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(layer).toMatch(/const layers = useStore\.getState\(\)\.layers;\s*const n = shownOutlinesInto\([^;]*, layers\);/);
    // The discs and badges at the view the camera rig publishes: its scale and its turn (`view.mpp`, `view.azimuth`; Task 12c).
    expect(layer).toMatch(/shownOutlinesInto\([^;]*, focus, view, res\.scratch, layers\);/);
    expect(layer).toMatch(/sceneStats\.outlineSegments = res\.full\.geometry\.instanceCount \+ res\.dim\.geometry\.instanceCount;/);
    // The field the browser tests read (`window.__skeinSceneStats`), beside the Comms layer's.
    expect(Object.keys(sceneStats)).toEqual(expect.arrayContaining(['commsSegments', 'outlineSegments']));
  });
});
