/*
 * The label layer's numeric keys (`LabelLayer`): a key names one label from frame to frame, for its
 * remembered slot, and each shown label carries it (`data-key`). Free of React, so the browser tests
 * import the layout rather than restate it.
 */

/** Kinds stand this far apart: every identity below a kind stays under it. */
export const KEY_SPAN = 1e10;

/** A track's identity in its key: its origin times this, plus its seq (a seq stays under it). */
export const TRACK_ORIGIN = 1e6;

/** An MGRS grid northing's identity in its key: its UTM northing plus this, above every easting (all under 1e6). */
export const GRID_NORTHING = 1e7;

/**
 * Each kind's first key, the kind in the high digits and the identity below: a track is
 * origin × `TRACK_ORIGIN` + seq, a drone its id, a badge its screen bucket, an area its index, a
 * ghost its vehicle's index, a lost track's square its station number, an out-of-contact group its label (its lowest
 * member's id; M2a Task 7), a drone ghost its drone's id (Truth's, M2a Task 10: a range of its own, so drone 5's ghost
 * shares no slot or text with vehicle 5's ghost nor with drone 5's own label), an MGRS grid line its UTM easting, or its
 * northing plus `GRID_NORTHING` (under 2e7). The exercise boundary has one label.
 */
export const KEY = {
  track: 1 * KEY_SPAN,
  drone: 2 * KEY_SPAN,
  station: 3 * KEY_SPAN,
  badge: 4 * KEY_SPAN,
  area: 5 * KEY_SPAN,
  ghost: 6 * KEY_SPAN,
  boundary: 7 * KEY_SPAN,
  lost: 8 * KEY_SPAN,
  group: 9 * KEY_SPAN,
  droneGhost: 10 * KEY_SPAN,
  grid: 11 * KEY_SPAN,
  jammer: 12 * KEY_SPAN,
  interference: 13 * KEY_SPAN,
} as const;

/** Whether `key` is a label of `kind`. */
export function isKey(key: number, kind: keyof typeof KEY): boolean {
  return key >= KEY[kind] && key < KEY[kind] + KEY_SPAN;
}

/** The track a track label's key names. */
export function trackOfKey(key: number): { origin: number; seq: number } {
  const id = key - KEY.track;
  return { origin: Math.floor(id / TRACK_ORIGIN), seq: id % TRACK_ORIGIN };
}
