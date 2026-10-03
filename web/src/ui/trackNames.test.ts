import { describe, expect, test } from 'vitest';
import type { SimEvent } from '../transport/types';
import { droneCardNames, lensName, namesOf, numberIndex, numberName, originText, ownName, trackName } from './trackNames';

describe('track names (F38)', () => {
  test('one lens-aware namer: the station number in Picture and Truth, the identity where there is none, the identity alone under View as (D2)', () => {
    const id = { origin: 12, seq: 3 };
    expect([lensName(false)(id, 39), lensName(false)(id, 0), lensName(false)(id, null), lensName(true)(id, 39)]).toEqual(['T039', 'D12·#3', 'D12·#3', 'D12·#3']);
    // Made once: the timeline, the notices and the alert queue call it per name, and it allocates nothing.
    expect([lensName(false) === lensName(false), lensName(true) === lensName(true)]).toEqual([true, true]);
  });

  test("a station number is T and at least three digits; a node's own identity never takes a T", () => {
    expect([numberName(7), numberName(39), numberName(1204)]).toEqual(['T007', 'T039', 'T1204']);
    expect([ownName({ origin: 12, seq: 26 }), ownName({ origin: 0, seq: 5 })]).toEqual(['D12·#26', 'GS·#5']);
    expect(originText({ origin: 12, seq: 26 })).toBe('origin D12 · #26');
    expect([trackName({ origin: 12, seq: 26 }, 39), trackName({ origin: 12, seq: 26 }, 0)]).toEqual(['T039', 'D12·#26']);
    const names = namesOf({ numbers: [{ track: { origin: 12, seq: 26 }, number: 39 }] });
    expect([names({ origin: 12, seq: 26 }), names({ origin: 4, seq: 1 })]).toEqual(['T039', 'D4·#1']);
  });

  test("a drone's card names its tracks by station number, and under View as by its own identities alone (M16)", () => {
    const info = { numbers: [{ track: { origin: 12, seq: 26 }, number: 39 }] };
    expect(droneCardNames(false, info)({ origin: 12, seq: 26 })).toBe('T039');
    // `DroneInfo.numbers` is the station's knowledge: never shown under View as, even when the query carries it.
    expect(droneCardNames(true, info)({ origin: 12, seq: 26 })).toBe('D12·#26');
  });

  test('the log gives each identity its number from the tick it took it, and each number every identity it held', () => {
    const ev = (tick: number, kind: SimEvent['kind']): SimEvent => ({ tick, kind });
    const events = [
      ev(10, { TrackConfirmed: { track: { origin: 7, seq: 1 }, number: 3 } }),
      ev(20, { TrackRenamed: { old: { origin: 7, seq: 1 }, new: { origin: 2, seq: 4 }, number: 3, retired: null } }),
      ev(30, { TrackDropped: { track: { origin: 2, seq: 4 }, number: 3, last_measured: { e: 0, n: 0, tick: 0 }, neighbor: null } }),
      ev(40, { TrackConfirmed: { track: { origin: 7, seq: 1 }, number: 8 } }),
    ];
    const { at, identities, first } = numberIndex(events);
    expect([at({ origin: 7, seq: 1 }, 15), at({ origin: 7, seq: 1 }, 45), at({ origin: 2, seq: 4 }, 25), at({ origin: 9, seq: 9 }, 45)]).toEqual([3, 8, 3, null]);
    expect(identities.get(3)).toEqual([{ origin: 7, seq: 1 }, { origin: 2, seq: 4 }]);
    expect([first.get(3), first.get(8)]).toEqual([10, 40]);
    // Built once per log, and extended, not rebuilt, as the log grows (M9).
    const index = numberIndex(events);
    const more = [...events, ev(50, { TrackConfirmed: { track: { origin: 4, seq: 4 }, number: 9 } })];
    expect(numberIndex(more)).toBe(index);
    expect(index.at({ origin: 4, seq: 4 }, 60)).toBe(9);
  });

  test('a log that does not extend the last one (a branch, a new session) is indexed afresh', () => {
    const confirmed = (tick: number, origin: number, number: number): SimEvent => ({ tick, kind: { TrackConfirmed: { track: { origin, seq: 1 }, number } } });
    const before = numberIndex([confirmed(10, 1, 1), confirmed(20, 2, 2)]);
    expect(before.at({ origin: 2, seq: 1 }, 30)).toBe(2);
    // The branch at 15 kept the first event and wrote another future: (2, 1) never took 2 on it.
    const branched = numberIndex([confirmed(10, 1, 1), confirmed(25, 3, 2)]);
    expect(branched).not.toBe(before);
    expect([branched.at({ origin: 2, seq: 1 }, 30), branched.at({ origin: 3, seq: 1 }, 30)]).toEqual([null, 2]);
  });

  test('a log shorter than the last, its own first events kept (a seek back that cut the log), is indexed afresh (Task 2 review m3)', () => {
    const confirmed = (tick: number, origin: number, number: number): SimEvent => ({ tick, kind: { TrackConfirmed: { track: { origin, seq: 1 }, number } } });
    const events = [confirmed(10, 1, 1), confirmed(20, 2, 2), confirmed(30, 3, 3)];
    const long = numberIndex(events);
    expect([long.at({ origin: 3, seq: 1 }, 40), long.first.get(3)]).toEqual([3, 30]);
    // The same event objects, fewer of them: nothing past the cut stays in the index.
    const short = numberIndex(events.slice(0, 2));
    expect(short).not.toBe(long);
    expect([short.at({ origin: 2, seq: 1 }, 40), short.at({ origin: 3, seq: 1 }, 40), short.first.has(3), short.identities.has(3)]).toEqual([2, null, false, false]);
    // And it grows again from there, extended rather than rebuilt.
    expect(numberIndex(events)).toBe(short);
    expect(short.at({ origin: 3, seq: 1 }, 40)).toBe(3);
  });
});
