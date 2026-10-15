import type { SimEvent } from '../transport/types';
import { numberName } from './trackNames';

/** One line of a track's custody history. */
export interface HistoryLine {
  tick: number;
  text: string;
}

/**
 * A track's custody history (spec §7.4), newest first and at most `limit` lines, from the log up to `upTo` (after a
 * seek back the log holds the ticks ahead): its confirmation, and each custody take and handoff that names its number.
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


/**
 * A number's identity history (the track card's IDENTITY section): its merges, and where its identity changed, newest
 * first, up to `upTo`. A merge names the number it retired (`T044 merged in`); a plain rename says only that the identity
 * changed, so the fused identity stays the Origin fact's alone (pre-flight M6; F38). No number, no history.
 */
export function identityHistory(events: SimEvent[], number: number, upTo = Infinity): HistoryLine[] {
  const out: HistoryLine[] = [];
  for (let i = events.length - 1; i >= 0 && number !== 0; i--) {
    const { tick, kind } = events[i];
    if (tick > upTo || !('TrackRenamed' in kind) || kind.TrackRenamed.number !== number) continue;
    const r = kind.TrackRenamed;
    out.push({ tick, text: r.retired === null ? 'identity changed (see Origin)' : `${numberName(r.retired)} merged in` });
  }
  return out;
}
