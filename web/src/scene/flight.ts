import { type Camera, type PerspectiveCamera, Vector3 } from 'three';
import type { ViewMode } from '../state/store';
import { tierOf } from '../ui/labels';
import type { StageRect } from '../ui/layout';
import { FIT_INSET, distanceForMpp, easeOutQuart } from './cameraMath';

/** An operator-requested camera move lasts at most this long, ms, eased out (design §4.12, F33; main §9 rule 8). */
export const FLY_MS = 400;
/** Map → 3D is an arrival; 3D → map a soft return (design direction §8). Their whole lengths, ms. */
const TO_3D_MS = 400;
const TO_MAP_MS = 350;

/**
 * How long a camera move the rig runs lasts, ms, before reduced motion cuts it: the fly (`flyTo`), or the switch to `'3d'`
 * or to `'map'`, which takes `share` of its whole length (`moveShare`) and never more. The rig takes every move's length
 * from here, so each is held to main §9 rule 8's 400 ms by value (`flight.test.ts`).
 */
export function moveMs(move: 'fly' | ViewMode, share = 1): number {
  if (move === 'fly') return FLY_MS;
  return (move === '3d' ? TO_3D_MS : TO_MAP_MS) * Math.min(1, share);
}

/** A drone left to a badge (the far tier) is flown to at this scale, m/px: the middle tier (`tierOf`: 5 < mpp ≤ 16). */
export const MID_TIER_MPP = 12;
/** Each zoom button's step (F16). */
export const ZOOM_STEP = 2;
/** A 3D fly's focus rises to within this share of the camera's height over it below a goal flying higher (review R-1). */
export const FOCUS_REACH = 0.8;

/** What a fly asks for (F35, F16): the selection, a point (a ghost), a box (an area), the exercise area, or a zoom step. */
export type FlyGoal =
  | { kind: 'selection' }
  | { kind: 'point'; e: number; n: number }
  | { kind: 'box'; e0: number; n0: number; e1: number; n1: number }
  | { kind: 'fit' }
  | { kind: 'zoom'; factor: number };

/**
 * The box a fly frames for a polygon (an area's row, an area order's card, a jump to an area input): its bounds, written
 * once (D5).
 */
export function boxOf(polygon: readonly { e: number; n: number }[]): Extract<FlyGoal, { kind: 'box' }> {
  const [es, ns] = [polygon.map((v) => v.e), polygon.map((v) => v.n)];
  return { kind: 'box', e0: Math.min(...es), n0: Math.min(...ns), e1: Math.max(...es), n1: Math.max(...ns) };
}

/** Screen px per metre at a ground point: (∂x/∂e, ∂y/∂e, ∂x/∂n, ∂y/∂n). Exact on the map; the tangent in 3D. */
export type Jacobian = [number, number, number, number];

/** The ground offset, m, whose image is the screen offset (dx, dy), px. */
export function groundOffset(a: Jacobian, dx: number, dy: number): { de: number; dn: number } {
  const det = a[0] * a[3] - a[2] * a[1];
  return { de: (a[3] * dx - a[2] * dy) / det, dn: (a[0] * dy - a[1] * dx) / det };
}

/** Where the camera must look (the ground at the canvas's centre) for `goal` to stand (dx, dy) px from that centre. */
export function stageTarget(goal: { e: number; n: number }, a: Jacobian, dx: number, dy: number): { e: number; n: number } {
  const { de, dn } = groundOffset(a, dx, dy);
  return { e: goal.e - de, n: goal.n - dn };
}

/** The visible stage less the fit's inset (the lens bar's row, 24 px elsewhere): where a fly centres and the chevron stands. */
export function insetRect(v: StageRect): StageRect {
  return { left: v.left + FIT_INSET.left, top: v.top + FIT_INSET.top, right: v.right - FIT_INSET.right, bottom: v.bottom - FIT_INSET.bottom };
}

/** The inset centre's offset from the canvas's centre, px. */
export function insetCentre(canvasW: number, canvasH: number, visible: StageRect): { dx: number; dy: number } {
  const r = insetRect(visible);
  return { dx: (r.left + r.right) / 2 - canvasW / 2, dy: (r.top + r.bottom) / 2 - canvasH / 2 };
}

/** The scale a fly ends at, m/px (F35, R9). */
export function flightScale(
  goal: FlyGoal,
  at: { mpp: number; drone: boolean; insetW: number; insetH: number; fitMpp: number; minMpp: number; maxMpp: number },
): number {
  const clamp = (m: number) => Math.min(at.maxMpp, Math.max(at.minMpp, m));
  switch (goal.kind) {
    case 'selection':
      return at.drone && tierOf(at.mpp) === 'far' ? MID_TIER_MPP : at.mpp;
    case 'point':
      return at.mpp;
    case 'box':
      return clamp(1.25 * Math.max((goal.e1 - goal.e0) / at.insetW, (goal.n1 - goal.n0) / at.insetH));
    case 'fit':
      return clamp(at.fitMpp);
    case 'zoom':
      return clamp(at.mpp / goal.factor);
  }
}

const V0 = new Vector3();
const V1 = new Vector3();
const V2 = new Vector3();

/** Screen px per metre east and north at (e, n, u) through `camera` (its matrices current). */
export function jacobianAt(camera: Camera, e: number, n: number, u: number, width: number, height: number): Jacobian {
  V0.set(e, u, -n).project(camera);
  V1.set(e + 1, u, -n).project(camera);
  V2.set(e, u, -n - 1).project(camera);
  const [sx, sy] = [width / 2, -height / 2];
  return [(V1.x - V0.x) * sx, (V1.y - V0.y) * sy, (V2.x - V0.x) * sx, (V2.y - V0.y) * sy];
}

/**
 * Where (e, n, u) stands on screen through `camera` (matrices current), px from the canvas's centre; null behind a
 * perspective camera, where the projection is mirrored through the centre.
 */
export function screenOffset(camera: Camera, e: number, n: number, u: number, width: number, height: number): { x: number; y: number } | null {
  V0.set(e, u, -n);
  if ((camera as PerspectiveCamera).isPerspectiveCamera && V1.copy(V0).applyMatrix4(camera.matrixWorldInverse).z >= 0) return null;
  V0.project(camera);
  return { x: (V0.x * width) / 2, y: (-V0.y * height) / 2 };
}

/**
 * A fly's solve (F35; review I-2): where the camera must look, moved over the ground with its target (its height, heading
 * and lens kept), for `goal` (at its own height) to stand (dx, dy) px from the canvas's centre. Translating the camera
 * slides every pixel's ray with it, so the goal stands on that pixel exactly when the camera moves by the goal less the
 * point where the pixel's ray now meets the goal's height (`groundAtPixel`): one step, exact on the map and in 3D, a goal
 * behind the camera included. Null where that ray never meets the goal's height in front of the camera (a goal above
 * the camera, looking down), which the caller solves at the focus for that frame.
 */
export function aimAt(
  camera: Camera,
  target: { e: number; n: number },
  goal: { e: number; n: number; u: number },
  dx: number,
  dy: number,
  width: number,
  height: number,
): { e: number; n: number } | null {
  const at = groundAtPixel(camera, dx, dy, goal.u, width, height);
  return at && { e: target.e + goal.e - at.e, n: target.n + goal.n - at.n };
}

/**
 * The ground at height `level` under the pixel (x, y), px from the canvas's centre, through `camera`: the pixel's ray met
 * at that level (a zoom's pivot, F16). Null where the ray never meets it in front of the camera (above the horizon).
 */
export function groundAtPixel(camera: Camera, x: number, y: number, level: number, width: number, height: number): { e: number; n: number } | null {
  const [nx, ny] = [(2 * x) / width, (-2 * y) / height];
  V0.set(nx, ny, -1).unproject(camera);
  V1.set(nx, ny, 1).unproject(camera);
  const f = (level - V0.y) / (V1.y - V0.y);
  if (!Number.isFinite(f) || f < 0) return null;
  return { e: V0.x + (V1.x - V0.x) * f, n: -(V0.z + (V1.z - V0.z) * f) };
}

/**
 * A 3D fly's focus level at its end (review R-1): the ground under the goal, raised where the goal (at height `goalU`)
 * flies higher over it than `FOCUS_REACH` of the camera's height over the focus (`cameraOverFocus`). At the closest zoom
 * the camera stands about 258 m over the focus, and the fleet flies 227–314 m up, so the focus rises there: the goal then
 * stands below the camera, where every pose of it can show it and `aimAt` is exact.
 */
export function focusLevel(ground: number, goalU: number, cameraOverFocus: number): number {
  return Math.max(ground, goalU - FOCUS_REACH * cameraOverFocus);
}

/**
 * A fly ends this far (relative) inside the orbit's distance limits: the controls' update measures the distance afresh
 * from the camera's position, and one an ulp past a limit is clamped back, and announced, on every update (review C-1).
 */
export const LIMIT_MARGIN = 1e-9;

/** A fly's scale at `t` (0 to 1 of its time), m/px, eased out from `fromMpp`: exactly `toMpp` at its end, never an ulp beside it. */
export function scaleAt(fromMpp: number, toMpp: number, t: number): number {
  return t >= 1 ? toMpp : fromMpp * (toMpp / fromMpp) ** easeOutQuart(t);
}

/**
 * The 3D camera's distance from its focus for a fly's scale `mpp` on a `height` px canvas: that scale's (`distanceForMpp`),
 * kept `LIMIT_MARGIN` inside the orbit's `[near, far]`, where its update never clamps it (review C-1).
 */
export function flyDistance(mpp: number, height: number, near: number, far: number): number {
  return Math.min(far * (1 - LIMIT_MARGIN), Math.max(near * (1 + LIMIT_MARGIN), distanceForMpp(mpp, height)));
}
