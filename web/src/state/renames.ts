import type { SimEvent, TrackId } from '../transport/types';
import type { TrackSelection } from './selection';

/** The index of the first event of `events` (in tick order) after tick `from`. */
function firstAfter(events: SimEvent[], from: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].tick <= from) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The identity `id` has at tick `to`, following the operator picture's renames logged after tick
 * `from` up to `to`, in log order, so a chain of renames within one tick is followed through. The
 * ground station follows high priority through its renames the same way (`follow_picture`), so a
 * pending priority keeps its track through a merge, and so does a numberless selection (`followSelection`). `events` are
 * in tick order; `id` itself comes back when nothing renamed it.
 */
export function followRenames(events: SimEvent[], id: TrackId, from: number, to: number): TrackId {
  let now = id;
  for (let i = firstAfter(events, from); i < events.length && events[i].tick <= to; i++) {
    const kind = events[i].kind;
    if (!('TrackRenamed' in kind)) continue;
    const { old, new: next } = kind.TrackRenamed;
    if (old.origin === now.origin && old.seq === now.seq) now = next;
  }
  return now;
}

/**
 * Track selection `sel` at tick `to`, followed through the renames logged after `from` up to `to`, in log order. A numbered
 * one follows its station number (F38): a merge that retires it moves it to the survivor's number (`TrackRenamed.retired`,
 * `number`), and each rename whose survivor holds the number moves its identity there; a rename of any other track, one
 * that takes the identity the selection last held among them, leaves it alone, so a dropped track's selection never
 * becomes the track that later reuses its identity. A numberless one follows its identity, as `followRenames` does. The
 * selection itself comes back when nothing moved it. Forward only: the store asks for the ticks a landing passed over.
 */
export function followSelection(events: SimEvent[], sel: TrackSelection, from: number, to: number): TrackSelection {
  if (!sel.number) {
    const id = followRenames(events, sel, from, to);
    return id === sel ? sel : { kind: 'track', origin: id.origin, seq: id.seq };
  }
  let [number, origin, seq] = [sel.number, sel.origin, sel.seq];
  for (let i = firstAfter(events, from); i < events.length && events[i].tick <= to; i++) {
    const kind = events[i].kind;
    if (!('TrackRenamed' in kind)) continue;
    const r = kind.TrackRenamed;
    if (r.retired === number && r.number > 0) number = r.number;
    if (r.number === number) [origin, seq] = [r.new.origin, r.new.seq];
  }
  return number === sel.number && origin === sel.origin && seq === sel.seq ? sel : { kind: 'track', origin, seq, number };
}
