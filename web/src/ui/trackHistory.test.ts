import { describe, expect, test } from 'vitest';
import type { SimEvent } from '../transport/types';
import { trackHistory } from './trackHistory';

const t = (origin: number, seq: number) => ({ origin, seq });

describe('trackHistory', () => {
  const events: SimEvent[] = [
    { tick: 100, kind: { TrackConfirmed: { track: t(7, 1), number: 1 } } },
    { tick: 120, kind: { Custody: { drone: 7, track: t(7, 1), from: null, number: null } } },
    { tick: 130, kind: { TrackConfirmed: { track: t(9, 0), number: 1 } } },
    { tick: 300, kind: { TrackRenamed: { old: t(7, 1), new: t(3, 4), number: 1, retired: null } } },
    { tick: 420, kind: { Custody: { drone: 12, track: t(3, 4), from: 7, number: null } } },
    { tick: 450, kind: { Custody: { drone: 5, track: t(9, 0), from: null, number: null } } },
  ];

  test('follows the track back through its renames, newest first', () => {
    expect(trackHistory(events, t(3, 4))).toEqual([
      { tick: 420, text: 'D7 → D12 handoff' },
      { tick: 300, text: 'renamed from T7.1' },
      { tick: 120, text: 'D7 took custody' },
      { tick: 100, text: 'first confirmed' },
    ]);
  });

  test("keeps another track's events out, and caps the list", () => {
    expect(trackHistory(events, t(9, 0))).toEqual([
      { tick: 450, text: 'D5 took custody' },
      { tick: 130, text: 'first confirmed' },
    ]);
    expect(trackHistory(events, t(3, 4), 2)).toEqual([
      { tick: 420, text: 'D7 → D12 handoff' },
      { tick: 300, text: 'renamed from T7.1' },
    ]);
  });

  test('stops at the tick shown: a track seen after a seek back has no future', () => {
    expect(trackHistory(events, t(7, 1), 6, 200)).toEqual([
      { tick: 120, text: 'D7 took custody' },
      { tick: 100, text: 'first confirmed' },
    ]);
  });
});
