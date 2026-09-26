import type { SimEvent, TrackId } from '../transport/types';

/** One line of a track's custody history. */
export interface HistoryLine {
  tick: number;
  text: string;
}

const same = (a: TrackId, b: TrackId) => a.origin === b.origin && a.seq === b.seq;
const name = (t: TrackId) => `T${t.origin}.${t.seq}`;

/**
 * A track's custody history from the event log (spec §7.4), newest first and at most `limit`
 * lines: when it was first confirmed, each custody win and handoff, and each rename, following it
 * back through the identities it had before. Only events up to `upTo` count: after a seek back the
 * log still holds the ticks ahead, which have not happened on screen.
 */
export function trackHistory(events: SimEvent[], id: TrackId, limit = 6, upTo = Infinity): HistoryLine[] {
  const names: TrackId[] = [id];
  const known = (t: TrackId) => names.some((n) => same(n, t));
  const out: HistoryLine[] = [];
  for (let i = events.length - 1; i >= 0 && out.length < limit; i--) {
    const { tick, kind } = events[i];
    if (tick > upTo) continue;
    if ('TrackRenamed' in kind) {
      const { old, new: to } = kind.TrackRenamed;
      if (known(to)) {
        names.push(old);
        out.push({ tick, text: `renamed from ${name(old)}` });
      }
    } else if ('TrackConfirmed' in kind) {
      if (known(kind.TrackConfirmed.track)) out.push({ tick, text: 'first confirmed' });
    } else if ('Custody' in kind) {
      const { drone, track, from } = kind.Custody;
      if (known(track)) out.push({ tick, text: from === null ? `D${drone} took custody` : `D${from} → D${drone} handoff` });
    }
  }
  return out;
}
