import * as THREE from 'three';
import type { TerrainHeader, Vec2 } from '../transport/types';
import type { Ground } from './cameraMath';
import { type ContextTerrain, groundHeight } from './contextRing';
import { heightAt } from './coords';

/**
 * The most steps one pick marches (`groundAt`): no step is shorter than this share of the stretch of ray it walks, so a
 * pick reads the ground at most 1 + 4,096 + 64 (its halvings) = 4,161 times. 4,096 as measured (Task 8a review I-1): no
 * wrong pick of 17,079 in the app's 3D view at the orbit's lowest elevation, a ray grazing a silhouette within 0.6 px of
 * it, 2.5 px at worst within a degree of the horizon; 6 to 57 µs a pick on average.
 */
export const PICK_STEPS = 4096;
/**
 * The steepest the ground rises, m per metre, as the march's steps assume (`groundAt`): a step no longer than the ray's
 * height over the ground, divided by how fast that height can fall, cannot pass through ground that rises no faster.
 * Valley of Fire's bilinear ground rises at most 5.28 m per metre in any cell (its steepest post-to-post rise 5.14 m in
 * 10 m), its ring 3.39; `groundPick.test.ts` holds every committed tile and ring under this. The readout's ground joins
 * them with two steps the bound does not cover, 22.4 m at the tile's edge and 590 m at the ring's outer edge, where the
 * tile's edge carried on takes over: a step that ends under the ground still finds such a rise, and none was missed.
 */
export const MAX_GROUND_SLOPE = 8;
/** How far a level ray under the ground's highest level is followed, m: past any ground the map has. */
const REACH_M = 100_000;
/** The step that reaches the ground is halved until it is this short, m, or this many times. */
const ACCURACY_M = 1e-4;
const HALVINGS = 64;

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const origin = new THREE.Vector3();
const dir = new THREE.Vector3();
const at = new THREE.Vector3();

/** The pick's ray's height over `ground`, `t` m along it from its start. Allocates nothing. */
function above(ground: Ground, t: number): number {
  return origin.y + dir.y * t - ground.height(origin.x + dir.x * t, -(origin.z + dir.z * t));
}

/** The ground point `t` m along the pick's ray, into `out` when given. */
function pointAt(t: number, out?: Vec2): Vec2 {
  const p = out ?? { e: 0, n: 0 };
  p.e = origin.x + dir.x * t;
  p.n = -(origin.z + dir.z * t);
  return p;
}

/**
 * The ground point under stage pixel (x, y), px from the stage's top left, as `camera` shows a `width × height` stage:
 * the first ground the pixel's view ray meets, the ground drawn there, but for the near-horizon limit below.
 * - The ray is walked only where a crossing can be: from where it comes down to the ground's highest level (or from its
 *   start, under it) to where it passes the lowest (or, rising, back over the highest, or `REACH_M`).
 * - Each step is no longer than the ray's height over the ground allows at `MAX_GROUND_SLOPE`, unless that is shorter
 *   than the shortest step, the stretch's `PICK_STEPS`th part, which then governs. So a step can pass through ground only
 *   where the ray runs close over it for long, near the horizon, and then only a feature narrower than the shortest step,
 *   within a pixel or so of its silhouette: 2.5 px at worst within a degree of the horizon, measured. At most `PICK_STEPS`
 *   steps; the step that reaches the ground is halved to a tenth of a millimetre. Straight down, on the map, the first
 *   step lands on it. An exact first ground would walk the ray cell by cell over the posts, solving each bilinear cell's
 *   quadratic in turn.
 * - Null when the ray meets no ground the march finds: one that never comes down to the ground's highest level in front
 *   of the camera (above the horizon, or level over every hill), or one level or rising that leaves the stretch, and
 *   when there is no ray at all (a camera with NaN in it, a stage with no size). A ray that descends always meets ground.
 *
 * Called on a click (`DrawTool`'s `vertexAt`), and by the cursor readout on a frame the pointer or the view has moved
 * (`restamp`), never on a still one; it allocates nothing when the caller passes `out`, which it fills and returns. It
 * replaces six passes that crossed the ray with the level of the ground where it last crossed, which drift apart on ground
 * rising away from the camera faster than the view descends: in 3D the readout read Go to's square 74 m short (Task 8a).
 */
export function groundAt(camera: THREE.Camera, x: number, y: number, width: number, height: number, ground: Ground, out?: Vec2): Vec2 | null {
  ndc.set((x / width) * 2 - 1, 1 - (y / height) * 2);
  ray.setFromCamera(ndc, camera);
  origin.copy(ray.ray.origin);
  dir.copy(ray.ray.direction);
  // No ray to follow: a camera with NaN in it, or a stage with no size (Task 8a review m-2).
  if (!(Number.isFinite(origin.x + origin.y + origin.z) && Number.isFinite(dir.x + dir.y + dir.z))) return null;
  let t0 = 0;
  let t1 = REACH_M;
  if (dir.y < 0) {
    t0 = Math.max(0, (origin.y - ground.max) / -dir.y);
    t1 = Math.max(t0, (origin.y - ground.min) / -dir.y);
  } else if (origin.y > ground.max) {
    return null;
  } else if (dir.y > 0) {
    t1 = Math.min(REACH_M, (ground.max - origin.y) / dir.y);
  }
  let a = t0;
  let gap = above(ground, a);
  // On or under the ground where the stretch begins (the camera under it, or the ground at its highest there): that.
  if (gap <= 0) return pointAt(a, out);
  // How fast the ray's height over the ground can fall, per metre along the ray, and the shortest step.
  const closing = -dir.y + MAX_GROUND_SLOPE * Math.sqrt(dir.x * dir.x + dir.z * dir.z);
  const shortest = (t1 - t0) / PICK_STEPS;
  let b = -1;
  for (let i = 0; i < PICK_STEPS && a < t1; i++) {
    const t = i === PICK_STEPS - 1 ? t1 : Math.min(t1, a + Math.max(shortest, closing > 0 ? gap / closing : shortest));
    const g = above(ground, t);
    if (g <= 0) {
      b = t;
      break;
    }
    a = t;
    gap = g;
  }
  if (b < 0) {
    // At its stretch's end a descending ray stands at the ground's lowest level, on or under the ground whatever rounding
    // says about its last hair; one level or rising met none.
    if (dir.y >= 0) return null;
    b = t1;
  }
  // `a` over the ground, `b` on or under it: halve the step between them.
  for (let k = 0; k < HALVINGS && b - a > ACCURACY_M; k++) {
    const m = (a + b) / 2;
    if (above(ground, m) > 0) a = m;
    else b = m;
  }
  return pointAt(b, out);
}

/** Each heights array's lowest and highest heights, m, read once. */
const ranges = new WeakMap<Uint16Array, { min: number; max: number }>();

function postRange(heights: Uint16Array, offset: number, scale: number): { min: number; max: number } {
  let r = ranges.get(heights);
  if (!r) {
    let [lo, hi] = [Infinity, -Infinity];
    for (const q of heights) {
      if (q < lo) lo = q;
      if (q > hi) hi = q;
    }
    const [p, q] = [offset + lo * scale, offset + hi * scale];
    r = { min: Math.min(p, q), max: Math.max(p, q) };
    ranges.set(heights, r);
  }
  return r;
}

/**
 * The ground a pick reads (`groundAt`): the tile's heights, the context ring's where it has loaded (`ctx`), and past both
 * the tile's edge carried on (`heightAt` clamps), with the lowest and highest levels any of them reaches, read once per
 * heights array. The cursor readout passes the ring, so a 3D pick lands where the ring is drawn; the draw tool passes none,
 * its vertices kept on the tile.
 */
export function pickGround(header: TerrainHeader, heights: Uint16Array, ctx: ContextTerrain | null): Ground {
  const tile = postRange(heights, header.height_offset_m, header.height_scale_m);
  const ring = ctx ? postRange(ctx.heights, ctx.header.height_offset_m, ctx.header.height_scale_m) : tile;
  const height = ctx
    ? (e: number, n: number) => {
        const h = groundHeight(header, heights, ctx, e, n);
        return Number.isNaN(h) ? heightAt(header, heights, e, n) : h;
      }
    : (e: number, n: number) => heightAt(header, heights, e, n);
  return { height, min: Math.min(tile.min, ring.min), max: Math.max(tile.max, ring.max) };
}

/** Where ground point (e, n) at height u, m, shows on a `width × height` stage through `camera`, px from its top left. */
export function screenOf(camera: THREE.Camera, e: number, n: number, u: number, width: number, height: number): [number, number] {
  at.set(e, u, -n).project(camera);
  return [((at.x + 1) / 2) * width, ((1 - at.y) / 2) * height];
}
