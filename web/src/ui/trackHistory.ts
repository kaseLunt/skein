import type { SimEvent } from '../transport/types';

/** One line of a track's custody history. */
export interface HistoryLine {
  tick: number;
  text: string;
}

/**
 * A track's custody history (spec §7.4), newest first and at most `limit` lines, from the log up to `upTo` (after a
 * seek back the log holds the ticks ahead): its confirmation, and each custody win and handoff that names its number.
 */
export function trackHistory(events: SimEvent[], number: number, limit = 6, upTo = Infinity): HistoryLine[] {
  const out: HistoryLine[] = [];
  for (let i = events.length - 1; i >= 0 && out.length < limit && number !== 0; i--) {
    const { tick, kind } = events[i];
    if (tick > upTo) continue;
    if ('TrackConfirmed' in kind && kind.TrackConfirmed.number === number) out.push({ tick, text: 'first confirmed' });
    else if ('Custody' in kind && kind.Custody.number === number) {
      const { drone, from } = kind.Custody;
      out.push({ tick, text: from === null ? `D${drone} took custody` : `D${from} → D${drone} handoff` });
    }
  }
  return out;
}
