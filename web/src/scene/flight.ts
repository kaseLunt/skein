import { tierOf } from '../ui/labels';
import type { StageRect } from '../ui/layout';
import { FIT_INSET } from './cameraMath';

/** An operator-requested camera move lasts at most this long, ms, eased out (design §4.12, F33; main §9 rule 8). */
export const FLY_MS = 400;
/** A drone left to a badge (the far tier) is flown to at this scale, m/px: the middle tier (`tierOf`: 5 < mpp ≤ 16). */
export const MID_TIER_MPP = 12;
/** Each zoom button's step (F16). */
export const ZOOM_STEP = 2;

/** What a fly asks for (F35, F16): the selection, a point (a ghost), a box (an area), the exercise area, or a zoom step. */
export type FlyGoal =
  | { kind: 'selection' }
  | { kind: 'point'; e: number; n: number }
  | { kind: 'box'; e0: number; n0: number; e1: number; n1: number }
  | { kind: 'fit' }
  | { kind: 'zoom'; factor: number };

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
