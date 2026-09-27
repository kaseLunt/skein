import type { Selection } from '../state/store';
import { LINK, LINK_STRIDE } from '../transport/frame';
import { DIM } from './palette';

/** Most related drones and tracks: a track has at most two custodians and their handovers. */
const MAX_RELATED = 64;

/** What the selection relates to this frame, in buffers allocated once. */
export function newFocus() {
  return {
    selection: null as Selection | null,
    drones: new Float64Array(MAX_RELATED),
    droneCount: 0,
    /** Related tracks as (origin, seq) pairs. */
    tracks: new Float64Array(MAX_RELATED * 2),
    trackCount: 0,
  };
}

export type Focus = ReturnType<typeof newFocus>;

/**
 * Focus and context (spec §7.4, §9 rule 6): the selection and what is related to it stay at full
 * strength, everything else is drawn at `DIM`. Related to a drone: the tracks its custody links
 * reach; to a track: every drone linked to it, handovers included. The relations follow the display
 * frame's links: drone state in the Picture and Truth lenses (plan departure 5), and under View as
 * the claims the viewed drone knows. Recomputed from those links before any layer draws
 * (`FrameDriver`, after the lens has filled the frame); the symbols, links, lines and labels all
 * read it. Never React state.
 */
export const focus: Focus = newFocus();

/** Recompute what `selection` relates to from the frame's custody `links`. Allocates nothing. */
export function updateFocus(f: Focus, selection: Selection | null, links: Float32Array): void {
  f.selection = selection;
  f.droneCount = 0;
  f.trackCount = 0;
  const n = Math.floor(links.length / LINK_STRIDE);
  if (selection?.kind === 'drone') {
    f.drones[f.droneCount++] = selection.id;
    for (let i = 0; i < n && f.trackCount < MAX_RELATED; i++) {
      const o = i * LINK_STRIDE;
      if (links[o + LINK.drone] !== selection.id) continue;
      f.tracks[f.trackCount * 2] = links[o + LINK.origin];
      f.tracks[f.trackCount * 2 + 1] = links[o + LINK.seq];
      f.trackCount++;
    }
  } else if (selection?.kind === 'track') {
    f.tracks[0] = selection.origin;
    f.tracks[1] = selection.seq;
    f.trackCount = 1;
    for (let i = 0; i < n && f.droneCount < MAX_RELATED; i++) {
      const o = i * LINK_STRIDE;
      if (links[o + LINK.origin] === selection.origin && links[o + LINK.seq] === selection.seq) {
        f.drones[f.droneCount++] = links[o + LINK.drone];
      }
    }
  }
}

/** Whether drone `id` is the selection or related to it (false with nothing selected). */
export function droneRelated(f: Focus, id: number): boolean {
  for (let i = 0; i < f.droneCount; i++) if (f.drones[i] === id) return true;
  return false;
}

/** Whether track (origin, seq) is the selection or related to it (false with nothing selected). */
export function trackRelated(f: Focus, origin: number, seq: number): boolean {
  for (let i = 0; i < f.trackCount; i++) if (f.tracks[i * 2] === origin && f.tracks[i * 2 + 1] === seq) return true;
  return false;
}

/** Whether a custody link keeps full strength: with nothing selected, or with both its ends related. */
export function linkRelated(f: Focus, drone: number, origin: number, seq: number): boolean {
  return f.selection === null || (droneRelated(f, drone) && trackRelated(f, origin, seq));
}

/**
 * The opacity multiplier of something `related` to the selection or not: 1, or `DIM` for the rest
 * while something is selected. A step, not a fade: the dimming lands in the frame the selection
 * changes and lifts in the frame it clears (spec §9 rule 8: the only animation is a brief pulse).
 */
export function focusAlpha(f: Focus, related: boolean): number {
  return f.selection === null || related ? 1 : DIM;
}
