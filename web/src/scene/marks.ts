/** Kinds of drawn symbol that can be picked and labelled. */
export const MARK = { drone: 1, track: 2, station: 3, ghost: 4 } as const;
export type MarkKind = (typeof MARK)[keyof typeof MARK];

/** Most symbols tracked on screen per frame. */
export const MAX_MARKS = 1024;

/**
 * Where each symbol landed on screen this frame, in CSS pixels from the stage's top-left, for
 * picking and labels. `a` and `b` identify it: a drone's id; a track's (origin, seq); a ghost's
 * vehicle index. Written by the symbol layer every frame; never React state.
 */
export const marks = {
  count: 0,
  kind: new Uint8Array(MAX_MARKS),
  a: new Float64Array(MAX_MARKS),
  b: new Float64Array(MAX_MARKS),
  x: new Float32Array(MAX_MARKS),
  y: new Float32Array(MAX_MARKS),
  /** Inside the view and in front of the camera. */
  visible: new Uint8Array(MAX_MARKS),
};

export type Marks = typeof marks;

/**
 * The mark nearest to (x, y) within `radius` px, among visible drones, tracks and the ground
 * station, or −1. Ties keep the later mark, the one drawn on top.
 */
export function pick(m: Marks, x: number, y: number, radius: number): number {
  let best = -1;
  let bestD = radius * radius;
  for (let i = 0; i < m.count; i++) {
    if (!m.visible[i] || m.kind[i] === MARK.ghost) continue;
    const dx = m.x[i] - x;
    const dy = m.y[i] - y;
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}
