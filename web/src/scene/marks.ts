import { MAX_GROUPS } from './contact';
import { MAX_DRONES, MAX_TRACKS, MAX_VEHICLES } from './frameCache';
import { EXTENTS } from './symbolGeometry';

/**
 * Kinds of drawn symbol that are labelled; drones and tracks can also be picked. A lost track's square (`lost`, ruling 4) is
 * labelled, and a click on it opens its alert entry (C7): it is drawn under the pointer (`pickUnder`), never picked by
 * nearness (`pick`), and never a selection. An out-of-contact group's label anchor (`group`, M2a Task 7; `SymbolWriter.mark`)
 * draws nothing and is labelled `4 OUT`: neither picked nor drawn under the pointer, so never clicked. Truth's drone ghost
 * (`droneGhost`, M2a Task 10; U1), its `a` the drone's id, its `b` the drone's `DRONE_GROUPED` (design batch Q9) and its
 * `state` 0, is labelled `D37` over `TRUE POSITION`: as a vehicle's ghost, neither picked nor drawn under the pointer, so a
 * click on it selects nothing.
 */
export const MARK = { drone: 1, track: 2, station: 3, ghost: 4, lost: 5, group: 6, droneGhost: 7, jammer: 8 } as const;
export type MarkKind = (typeof MARK)[keyof typeof MARK];

/** Most lost tracks' squares drawn at once, the newest (`forEachLostMark`): the rings drawn after them always fit. */
export const MAX_LOST_MARKS = 16;

/**
 * Most symbols tracked on screen per frame: every truth ghost, the ground station, every track, every drone, the lost marks,
 * an anchor for each out-of-contact group gathered (`MAX_GROUPS`), and a ghost for every drone (Truth's, M2a Task 10), so
 * no drone ghost's mark, and its label, is dropped once the rest are taken.
 */
export const MAX_MARKS = MAX_VEHICLES + 1 + MAX_TRACKS + MAX_DRONES + MAX_LOST_MARKS + MAX_GROUPS + MAX_DRONES + 4;

/**
 * Track flags in `marks.state`: held, high priority, short of its slots (`custodyClassOf`, from the frame's counts), and
 * the attention mark the symbol carries (`needsMark`, the custody entry's included: M1.5c Task 8).
 */
export const TRACK_HELD = 1;
export const TRACK_HIGH = 2;
export const TRACK_SHORT = 4;
export const TRACK_MARK = 8;

/**
 * A truth ghost's flag in `marks.state` (design §4.5): no operator track holds its vehicle, by the evaluator's rule, so it
 * is drawn in the bold cell over every picture symbol and labeled `NOT IN PICTURE`, or counted in the lens bar.
 */
export const GHOST_UNTRACKED = 2;

/**
 * A drone mark's `b`: the station does not hear it; and it is in a display group of two or more (its label yields to the
 * group's). A drone ghost's `b` carries its drone's `DRONE_GROUPED`.
 */
export const DRONE_SILENT = 1;
export const DRONE_GROUPED = 2;
export const DRONE_DEAF = 4;
export const DRONE_JAMMED = 8;
export const DRONE_DEPENDS = 16;
/** Its last heartbeat reported it climbed (the chevron), and it is the relay by the station's reading (`RELAY` on its label): CONTACT's `climb`. */
export const DRONE_CLIMBED = 32;
export const DRONE_RELAY = 64;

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
    /**
     * A drone's activity code; a track's flags (`TRACK_HELD`, `TRACK_HIGH`, `TRACK_SHORT`, `TRACK_MARK`); a ghost's
     * (`GHOST_UNTRACKED`).
     */
    state: new Uint8Array(MAX_MARKS),
    /** A drone's height above ground, m; a track's age, s; a lost track's last measured tick; a group's newest heartbeat age, s. */
    value: new Float32Array(MAX_MARKS),
    /**
     * A track's station number, which names its label (F38), 0 for none (under View as); a drone's heartbeat age, s
     * (`LAST 0:42`); a group anchor's member, the drone it stands above (Task 16), 0 for none; 0 for every other mark.
     */
    num: new Float64Array(MAX_MARKS),
  };
}

export type Marks = ReturnType<typeof newMarks>;

/**
 * Where each symbol landed on screen this frame, in CSS pixels from the stage's top-left, for
 * picking and labels. `a` and `b` identify it: a drone's id (its `b` its flags, `DRONE_SILENT` and `DRONE_GROUPED`); a
 * track's (origin, seq); a ghost's vehicle index; a drone ghost's drone id; a lost track's station number and its drop's
 * tick (its entry's key, `lost:41:500`); an out-of-contact group's label (its lowest member's id) and its size. Written by the
 * symbol layer every frame; never React state.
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
 * The visible drone, track or lost track's square whose symbol, as drawn, covers (x, y): the box its ink covers about its
 * anchor, halo included (`EXTENTS`), or −1. Of several, the one whose anchor is nearest; ties keep
 * the later mark, the one drawn on top. A click there means that symbol, whatever lies over it: a lost mark its alert
 * entry (`alertTarget`, C7), which selects nothing.
 */
export function pickUnder(m: Marks, x: number, y: number): number {
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  for (let i = 0; i < m.count; i++) {
    const kind = m.kind[i];
    if (!m.visible[i] || (kind !== MARK.drone && kind !== MARK.track && kind !== MARK.lost)) continue;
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
