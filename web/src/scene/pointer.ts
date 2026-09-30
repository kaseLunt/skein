import type { Camera } from 'three';

/**
 * Where the pointer stands over the map, px from the stage's top left, published by the stage (`Scene`) as it moves. `on`
 * is false off the stage (over the tool rail, a panel or the timeline) and over the stage's interactive furniture, which
 * takes the pointer itself: the lens switch, Map · 3D, the draw popover and the probe (pre-flight L14). The rest of the
 * furniture takes no pointer events (the lens tag, the compass, the scale bar, a notice), nor do the labels, so over them
 * the pointer is still over the map. The cursor readout reads it. Never React state.
 */
export const pointer = { x: 0, y: 0, on: false };

/** What the ground under the pointer depends on: the pointer, the stage's size and the camera's two matrices. */
export const STAMP_LENGTH = 5 + 16 + 16;

/** A stamp no view matches, so the first `restamp` is a change. */
export function newStamp(): Float64Array {
  return new Float64Array(STAMP_LENGTH).fill(Number.NaN);
}

/**
 * Whether the pointer or the view has changed since `stamp`, which then records them. The cursor readout samples the ground
 * only when they have (pre-flight L7): a still pointer over a still map costs it these comparisons a frame, and nothing
 * is allocated.
 */
export function restamp(stamp: Float64Array, at: { x: number; y: number; on: boolean }, camera: Camera, width: number, height: number): boolean {
  let changed = false;
  const on = at.on ? 1 : 0;
  if (stamp[0] !== on || stamp[1] !== at.x || stamp[2] !== at.y || stamp[3] !== width || stamp[4] !== height) {
    stamp[0] = on;
    stamp[1] = at.x;
    stamp[2] = at.y;
    stamp[3] = width;
    stamp[4] = height;
    changed = true;
  }
  const world = camera.matrixWorld.elements;
  const projection = camera.projectionMatrix.elements;
  for (let i = 0; i < 16; i++) {
    if (stamp[5 + i] !== world[i]) {
      stamp[5 + i] = world[i];
      changed = true;
    }
    if (stamp[21 + i] !== projection[i]) {
      stamp[21 + i] = projection[i];
      changed = true;
    }
  }
  return changed;
}
