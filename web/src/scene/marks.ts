import { MAX_DRONES, MAX_TRACKS, MAX_VEHICLES } from './frameCache';
import { EXTENTS } from './symbolGeometry';

/** Kinds of drawn symbol that are labelled; drones and tracks can also be picked. */
export const MARK = { drone: 1, track: 2, station: 3, ghost: 4, jammer: 5 } as const;
export type MarkKind = (typeof MARK)[keyof typeof MARK];

/** Most symbols tracked on screen per frame: every truth ghost, the ground station, every track and every drone. */
export const MAX_MARKS = MAX_VEHICLES + 1 + MAX_TRACKS + MAX_DRONES + 4;

/**
 * Track flags in `marks.state`: held, high priority, and short of its slots (`custodyClass`; the label layer reads it now,
 * and the symbol layer sets it once it reads the custody entry, M1.5c Task 8).
 */
export const TRACK_HELD = 1;
export const TRACK_HIGH = 2;
export const TRACK_SHORT = 4;

/** Buffers for `MAX_MARKS` marks, allocated once. */
export function newMarks() {
  return {
    count: 0,
    kind: new Uint8Array(MAX_MARKS),
    a: new Float64Array(MAX_MARKS),
    b: new Float64Array(MAX_MARKS),
    x: new Float32Array(MAX_MARKS),
    y: new Float32Array(MAX_MARKS),
    /** Inside the view and in front of the camera. */
    visible: new Uint8Array(MAX_MARKS),
    /**
     * Behind a perspective camera (3D), where `x` and `y` are its projection mirrored through the centre: the off-screen
     * chevron turns it back (`sightPoint`, review I-3). Never on the map. Not `visible`.
     */
    behind: new Uint8Array(MAX_MARKS),
    /** The atlas cell drawn (`symbolGeometry`): how far the symbol's ink reaches. */
    cell: new Uint8Array(MAX_MARKS),
    /** A drone's activity code; a track's flags (`TRACK_HELD`, `TRACK_HIGH`, `TRACK_SHORT`); 1 for a ghost the selection relates to. */
    state: new Uint8Array(MAX_MARKS),
    /** A drone's height above ground, m; a track's age, s. */
    value: new Float32Array(MAX_MARKS),
    /** A track's station number, which names its label (F38); 0 for none (under View as) and for every other mark. */
    num: new Float64Array(MAX_MARKS),
  };
}

export type Marks = ReturnType<typeof newMarks>;

/**
 * Where each symbol landed on screen this frame, in CSS pixels from the stage's top-left, for
 * picking and labels. `a` and `b` identify it: a drone's id; a track's (origin, seq); a ghost's
 * vehicle index. Written by the symbol layer every frame; never React state.
 */
export const marks: Marks = newMarks();

/** A click selects the symbol within this many px of the pointer (`pick`). */
export const PICK_PX = 14;

/**
 * The mark nearest to (x, y) within `radius` px among the visible drones and tracks, the symbols
 * that can be selected, or −1. The ground station and truth ghosts are never picked, so they
 * cannot take a click meant for a drone beside them. Ties keep the later mark, the one drawn on top.
 */
export function pick(m: Marks, x: number, y: number, radius: number): number {
  let best = -1;
  let bestD = radius * radius;
  for (let i = 0; i < m.count; i++) {
    if (!m.visible[i] || (m.kind[i] !== MARK.drone && m.kind[i] !== MARK.track)) continue;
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

/**
 * The visible drone or track whose symbol, as drawn, covers (x, y): the box its ink covers about its
 * anchor, halo included (`EXTENTS`), or −1. Of several, the one whose anchor is nearest; ties keep
 * the later mark, the one drawn on top. A click there means that symbol, whatever lies over it.
 */
export function pickUnder(m: Marks, x: number, y: number): number {
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  for (let i = 0; i < m.count; i++) {
    if (!m.visible[i] || (m.kind[i] !== MARK.drone && m.kind[i] !== MARK.track)) continue;
    const e = m.cell[i] * 4;
    const dx = x - m.x[i];
    const dy = y - m.y[i];
    if (dx < EXTENTS[e] || dx > EXTENTS[e + 2] || dy < EXTENTS[e + 1] || dy > EXTENTS[e + 3]) continue;
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}
