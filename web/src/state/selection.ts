import { TRACK, TRACK_STRIDE } from '../transport/frame';
import type { TrackId } from '../transport/types';
import type { Hover, Selection } from './store';

/*
 * A leaf module (pre-flight L13): it imports nothing but types and the track layer's layout (a module of constants), so the
 * store, the lists and the scene can all use it with no import cycle.
 */

/** A track selection: the identity it was made on, followed forward, and the station number it names (F38). */
export type TrackSelection = Extract<Selection, { kind: 'track' }>;

/** What the one rule reads of a track selection: its identity and the station number it names, absent for none. */
type Selected = TrackId & { number?: number };

/** A selection's key, as the inspector's `data-selected` and a row's `data-sel` give it: `drone:12`, `track:12.3`. */
export function selectionKey(s: Selection): string {
  return s.kind === 'drone' ? `drone:${s.id}` : `track:${s.origin}.${s.seq}`;
}

/** Whether two selections name the same drone or track. Allocates nothing. */
export function sameSelection(a: Selection, b: Selection | null): boolean {
  if (b === null || a.kind !== b.kind) return false;
  return a.kind === 'drone' ? a.id === (b as typeof a).id : a.origin === (b as typeof a).origin && a.seq === (b as typeof a).seq;
}

/**
 * Whether two hovers ring the same thing (E9): a drone or a track as `sameSelection` compares them, a vehicle not in the
 * picture by its index, an area by its place among the areas drawn; never two of different kinds. Allocates nothing.
 */
export function sameHover(a: Hover, b: Hover | null): boolean {
  if (b === null || a.kind !== b.kind) return false;
  if (a.kind === 'vehicle') return a.v === (b as typeof a).v;
  if (a.kind === 'area') return a.i === (b as typeof a).i;
  return sameSelection(a, b as Selection);
}

/**
 * Whether the track (`origin`, `seq`) holding station number `number` at the time shown is track selection `sel`: the one
 * rule every reader of a selected track follows (the card, the ring, the focus, the list row, the custodian query, the HUD
 * and the chevrons), so none of them can show another track than the rest. A track selection is the operator track it was
 * made on, named by its station number (F38; M1.5 design: the station number, the operator's only track name): the track
 * holding that number, under whatever identity it holds then. Identities are reused (a dropped track's identity can come
 * back under a new number: Cut Off seed 1's D1·#13 is T006 to tick 3,299 and T014 from 4,204), numbers never are. A
 * numberless selection (a drone's own track, or one made under View as) and every selection under View as (`own`, whose
 * tracks are the drone's own, by its own identities) go by the identity. Allocates nothing.
 */
export function showsTrack(sel: Selected, origin: number, seq: number, number: number, own: boolean): boolean {
  return own || !sel.number ? origin === sel.origin && seq === sel.seq : number === sel.number;
}

/** The row of a track layer (`tracks`, its first `rows` rows) that shows track selection `sel` (`showsTrack`), or −1. Allocates nothing. */
export function selectedTrackRow(sel: Selected, tracks: Float32Array, rows: number, own: boolean): number {
  for (let i = 0; i < rows && (i + 1) * TRACK_STRIDE <= tracks.length; i++) {
    const o = i * TRACK_STRIDE;
    if (showsTrack(sel, tracks[o + TRACK.origin], tracks[o + TRACK.seq], tracks[o + TRACK.number], own)) return i;
  }
  return -1;
}

/**
 * Selection `s` as a frame with track layer `tracks` shows it (`selectedTrackRow`): a drone as it is; a numbered track
 * outside View as as the identity its number holds in that frame (the selection itself when that is its own), or null when
 * no track there holds the number; a numberless one, or any under View as, as it is (by its identity, as it always was).
 */
export function shownSelection(s: Selection | null, tracks: Float32Array | undefined, own: boolean): Selection | null {
  if (s?.kind !== 'track' || own || !s.number) return s;
  const row = tracks ? selectedTrackRow(s, tracks, Math.floor(tracks.length / TRACK_STRIDE), false) : -1;
  if (row < 0) return null;
  const [origin, seq] = [tracks![row * TRACK_STRIDE + TRACK.origin], tracks![row * TRACK_STRIDE + TRACK.seq]];
  return origin === s.origin && seq === s.seq ? s : { kind: 'track', origin, seq, number: s.number };
}
