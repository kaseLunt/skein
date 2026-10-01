import { describe, expect, test } from 'vitest';
import type { SimEvent } from '../transport/types';
import { identityHistory, trackHistory } from './trackHistory';

const t = (origin: number, seq: number) => ({ origin, seq });

describe('trackHistory', () => {
  // Number 1 is first (7, 1), then (3, 4) from a rename at 300; number 2 is (9, 0). D6's own track at 460 links to no
  // operator track, so it carries no number.
  const events: SimEvent[] = [
    { tick: 100, kind: { TrackConfirmed: { track: t(7, 1), number: 1 } } },
    { tick: 120, kind: { Custody: { drone: 7, track: t(7, 1), from: null, number: 1 } } },
    { tick: 130, kind: { TrackConfirmed: { track: t(9, 0), number: 2 } } },
    { tick: 300, kind: { TrackRenamed: { old: t(7, 1), new: t(3, 4), number: 1, retired: null } } },
    { tick: 420, kind: { Custody: { drone: 12, track: t(3, 4), from: 7, number: 1 } } },
    { tick: 450, kind: { Custody: { drone: 5, track: t(9, 0), from: null, number: 2 } } },
    { tick: 460, kind: { Custody: { drone: 6, track: t(6, 6), from: null, number: null } } },
  ];

  test('a station number keeps its history through a new identity, newest first (F38)', () => {
    expect(trackHistory(events, 1)).toEqual([
      { tick: 420, text: 'D7 → D12 handoff' },
      { tick: 120, text: 'D7 took custody' },
      { tick: 100, text: 'first confirmed' },
    ]);
  });

  test("keeps another number's events out, and caps the list", () => {
    expect(trackHistory(events, 2)).toEqual([
      { tick: 450, text: 'D5 took custody' },
      { tick: 130, text: 'first confirmed' },
    ]);
    expect(trackHistory(events, 1, 2)).toEqual([
      { tick: 420, text: 'D7 → D12 handoff' },
      { tick: 120, text: 'D7 took custody' },
    ]);
  });

  test('stops at the tick shown: a track seen after a seek back has no future', () => {
    expect(trackHistory(events, 1, 6, 200)).toEqual([
      { tick: 120, text: 'D7 took custody' },
      { tick: 100, text: 'first confirmed' },
    ]);
  });

  test("no number, no history: a drone's own track that links to none is never matched", () => {
    expect(trackHistory(events, 0)).toEqual([]);
  });

  test("a number's merges and identity changes, newest first, up to the tick shown; the fused identity stays Origin's (the IDENTITY section, M6)", () => {
    const renamed = (tick: number, old: [number, number], to: [number, number], number: number, retired: number | null): SimEvent => ({
      tick,
      kind: { TrackRenamed: { old: { origin: old[0], seq: old[1] }, new: { origin: to[0], seq: to[1] }, number, retired } },
    });
    const events = [renamed(100, [7, 1], [2, 4], 39, null), renamed(200, [9, 9], [2, 4], 39, 44), renamed(300, [2, 4], [1, 1], 12, null)];
    expect(identityHistory(events, 39, 250)).toEqual([
      { tick: 200, text: 'T044 merged in' },
      { tick: 100, text: 'identity changed (see Origin)' },
    ]);
    // A rename of a track the log has numbered nothing yet carries 0: never matched.
    expect(identityHistory([renamed(400, [5, 5], [6, 6], 0, null)], 0)).toEqual([]);
  });
});
