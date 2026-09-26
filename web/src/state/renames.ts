import type { SimEvent, TrackId } from '../transport/types';

/**
 * The identity `id` has at tick `to`, following the operator picture's renames logged after tick
 * `from` up to `to`, in log order, so a chain of renames within one tick is followed through. The
 * ground station follows high priority through its renames the same way (`follow_picture`), so a
 * selected track keeps its ring through a merge. `events` are in tick order; `id` itself comes back
 * when nothing renamed it.
 */
export function followRenames(events: SimEvent[], id: TrackId, from: number, to: number): TrackId {
  // The first event after `from`: the log is in tick order.
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].tick <= from) lo = mid + 1;
    else hi = mid;
  }
  let now = id;
  for (let i = lo; i < events.length && events[i].tick <= to; i++) {
    const kind = events[i].kind;
    if (!('TrackRenamed' in kind)) continue;
    const { old, new: next } = kind.TrackRenamed;
    if (old.origin === now.origin && old.seq === now.seq) now = next;
  }
  return now;
}
