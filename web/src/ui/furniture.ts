import type { StageRect } from './layout';

/** The off-screen chevron's button, px. */
export const CHEVRON_PX = 28;
/** Clear space between the chevron and a piece it steps past, px. */
const GAP_PX = 4;

/**
 * Where the off-screen chevron stands (F16): on `inside`'s edge toward (x, y), pointing at it (radians clockwise from
 * right), stepped along the edge toward the centre past each piece it meets; null while (x, y) is in sight.
 */
export function chevronAt(inside: StageRect, x: number, y: number, pieces: readonly StageRect[], size: number): { x: number; y: number; angle: number } | null {
  if (x >= inside.left && x <= inside.right && y >= inside.top && y <= inside.bottom) return null;
  const [cx, cy, half] = [(inside.left + inside.right) / 2, (inside.top + inside.bottom) / 2, size / 2];
  const [dx, dy] = [x - cx, y - cy];
  const sx = dx === 0 ? Infinity : ((dx > 0 ? inside.right - half : inside.left + half) - cx) / dx;
  const sy = dy === 0 ? Infinity : ((dy > 0 ? inside.bottom - half : inside.top + half) - cy) / dy;
  const s = Math.min(sx, sy);
  let [px, py] = [cx + dx * s, cy + dy * s];
  // On a side edge it steps up or down; on the top or bottom edge, left or right; again until clear of a stacked cluster.
  const side = sx <= sy;
  for (let pass = 0, moved = true; moved && pass <= pieces.length; pass++) {
    moved = false;
    for (const p of pieces) {
      if (px + half <= p.left || px - half >= p.right || py + half <= p.top || py - half >= p.bottom) continue;
      if (side) py = (p.top + p.bottom) / 2 > cy ? p.top - half - GAP_PX : p.bottom + half + GAP_PX;
      else px = (p.left + p.right) / 2 > cx ? p.left - half - GAP_PX : p.right + half + GAP_PX;
      moved = true;
    }
  }
  px = Math.min(inside.right - half, Math.max(inside.left + half, px));
  py = Math.min(inside.bottom - half, Math.max(inside.top + half, py));
  return { x: px, y: py, angle: Math.atan2(dy, dx) };
}

/**
 * Where a mark at (x, y) points from, for the chevron and R10's in-sight check (review I-3): itself in front of the
 * camera. Behind a perspective camera its projection is mirrored through the centre, so the offset from `inside`'s
 * centre turns back, and is pushed past every edge (out to the rectangle's diagonal), so the mark never reads as in
 * sight. One on the view axis goes below the bottom edge: behind, on a view that looks forward and down.
 */
export function sightPoint(inside: StageRect, x: number, y: number, behind: boolean): { x: number; y: number } {
  if (!behind) return { x, y };
  const [cx, cy] = [(inside.left + inside.right) / 2, (inside.top + inside.bottom) / 2];
  const [ox, oy] = [cx - x, cy - y];
  const len = Math.hypot(ox, oy);
  const reach = Math.hypot(inside.right - inside.left, inside.bottom - inside.top);
  return len < 1 ? { x: cx, y: cy + reach } : { x: cx + (ox / len) * reach, y: cy + (oy / len) * reach };
}

/** The chevron's step, run by the label driver after each canvas frame (L10): paused and still, nothing runs. */
export const chevronDriver = { update: null as (() => void) | null };

/** Whether box `b` meets any of the first `count` boxes in `ob` (x0, y0, x1, y1 each): a yielding instrument dims (CD2). */
export function overSymbols(b: StageRect, ob: Float32Array, count: number): boolean {
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    if (ob[o] < b.right && ob[o + 2] > b.left && ob[o + 1] < b.bottom && ob[o + 3] > b.top) return true;
  }
  return false;
}
