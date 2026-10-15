import { type TrackSelection, selectedTrackRow } from '../state/selection';
import type { Selection } from '../state/store';
import { LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import { DIM } from './palette';

/** Most related drones and tracks: a track has at most two custodians and their handovers. */
const MAX_RELATED = 64;

const NO_TRACKS = new Float32Array(0);

/** What the selection relates to this frame, in buffers allocated once. */
export function newFocus() {
  return {
    /** What is selected: with anything selected, what it does not relate to dims, though the frame shows none of it. */
    selection: null as Selection | null,
    /**
     * What shows the selection in this frame, the one rule's (`showsTrack`): the selected drone; the track holding a numbered
     * track selection's station number, under whatever identity it holds here (written into `track`, so nothing is
     * allocated), or null when no track here holds it; a numberless one, or any under View as, by its identity. The ring,
     * the selected label and the chevrons read it.
     */
    shown: null as Selection | null,
    /** Where `shown` is written for a numbered track selection. */
    track: { kind: 'track', origin: 0, seq: 0, number: 0 } as TrackSelection,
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
 * frame's links: the station's in Picture and Truth (`Sim::custody_holders`), and under View as
 * the claims the viewed drone knows. Recomputed from those links before any layer draws
 * (`FrameDriver`, after the lens has filled the frame); the symbols, links, lines and labels all
 * read it. Never React state.
 */
export const focus: Focus = newFocus();

/**
 * Recompute what `selection` relates to from the frame's custody `links`, and what shows it among the frame's first `rows`
 * tracks (`tracks`; `own` under View as, whose tracks the drone names itself): `shown`, by the one rule (`selectedTrackRow`).
 * Allocates nothing.
 */
export function updateFocus(f: Focus, selection: Selection | null, links: Float32Array, tracks: Float32Array = NO_TRACKS, rows = 0, own = false): void {
  f.selection = selection;
  f.shown = selection;
  f.droneCount = 0;
  f.trackCount = 0;
  if (selection?.kind === 'track' && selection.number && !own) {
    const row = selectedTrackRow(selection, tracks, rows, own);
    f.shown = row < 0 ? null : f.track;
    if (row >= 0) {
      // Plain assignments: a destructuring one builds an array every frame.
      f.track.origin = tracks[row * TRACK_STRIDE + TRACK.origin];
      f.track.seq = tracks[row * TRACK_STRIDE + TRACK.seq];
      f.track.number = selection.number;
    }
  }
  // Related to what shows it: a track selection the frame holds no track for relates to nothing, and the rest dims.
  const shown = f.shown;
  const n = Math.floor(links.length / LINK_STRIDE);
  if (shown?.kind === 'drone') {
    f.drones[f.droneCount++] = shown.id;
    for (let i = 0; i < n && f.trackCount < MAX_RELATED; i++) {
      const o = i * LINK_STRIDE;
      if (links[o + LINK.drone] !== shown.id) continue;
      f.tracks[f.trackCount * 2] = links[o + LINK.origin];
      f.tracks[f.trackCount * 2 + 1] = links[o + LINK.seq];
      f.trackCount++;
    }
  } else if (shown?.kind === 'track') {
    f.tracks[0] = shown.origin;
    f.tracks[1] = shown.seq;
    f.trackCount = 1;
    for (let i = 0; i < n && f.droneCount < MAX_RELATED; i++) {
      const o = i * LINK_STRIDE;
      if (links[o + LINK.origin] === shown.origin && links[o + LINK.seq] === shown.seq) {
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
