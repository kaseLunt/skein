import { describe, expect, test } from 'vitest';
import type { DecisionRecord, SimEvent } from '../transport/types';
import { agoFact, altitudeFact, droneSummary, fromGsText, heldSince, motionText, trackSummary } from './cardText';
import { ownName } from './trackNames';

const slot = { track: { origin: 12, seq: 3 }, index: 0 };
const hold = { Hold: { slot, priority: 1, visibility: 0.72, travel: 1, continuity: 0.05, score: 0.756 } };
const record = (r: Partial<DecisionRecord>): DecisionRecord => ({
  activity: 'Custody', target: null, slot, reason: { Won: { slot, from: 4 } }, last_change_tick: 2350,
  alternatives: [hold], chosen: 0, claims: [], nis: null, ...r,
});
const name = () => 'T039';

describe('the summaries say it plainly before the math (design §4.7, F20)', () => {
  test('a drone: what it does, since when and why, and its line-of-sight forecast', () => {
    expect(droneSummary(record({}), 10, 20, name)).toBe('Holding T039 since T+03:55, when it outbid D4. It expects to see it about 72 % of the next 20 s, weighted by range.');
    // Under View as the card names the track as the drone knows it, never by a station number (M16).
    expect(droneSummary(record({}), 10, 20, ownName)).toMatch(/^Holding D12·#3 since T\+03:55/);
    expect(droneSummary(record({ reason: { Won: { slot, from: null } } }), 10, 20, name)).toMatch(/^Holding T039 since T\+03:55, which nobody else held\./);
    expect(droneSummary(record({ activity: 'Handover', reason: { Outbid: { by: 9, los_loss_s: 4 } } }), 10, 20, name)).toBe('Handing T039 over to D9 since T+03:55; it watches until D9 reports.');
    expect(droneSummary(record({ activity: 'Search', slot: null, reason: 'ReachedCell', chosen: null }), 10, 20, name)).toBe('Searching since T+03:55. Its search cell was observed; chose the next.');
    expect(droneSummary(record({ activity: 'Idle', reason: 'None' }), 10, 20, name)).toBe('No decision yet.');
  });

  test("a track: since when it has been held and by whom now, short of its slots, then its last measurement and motion", () => {
    const t = { holders: [37, 30], slots: 2, age: 0.24, speed: 8.2, heading: 44 };
    expect(trackSummary(t, 1890, 10)).toBe('Held since T+03:09, now by D37 and D30. Last measured 0.2 s ago, moving NE at 8 m/s.');
    expect(trackSummary({ ...t, holders: [37] }, null, 10)).toBe('Held by D37, 1 of its 2 slots. Last measured 0.2 s ago, moving NE at 8 m/s.');
    expect(trackSummary({ ...t, holders: [], speed: 0.2 }, null, 10)).toBe('Unheld. Last measured 0.2 s ago, stationary.');
    // A drone handing over still watches (make-before-break): beside a custodian, and alone, when the track is held by it
    // until the next custodian reports, never unheld (Task 4 review n-2).
    expect(trackSummary({ ...t, holders: [37], handover: [12] }, 1890, 10)).toBe('Held since T+03:09, now by D37, 1 of its 2 slots; D12 handing over. Last measured 0.2 s ago, moving NE at 8 m/s.');
    expect(trackSummary({ ...t, holders: [], handover: [12] }, null, 10)).toBe('Held by D12, handing over: it watches until a new custodian reports. Last measured 0.2 s ago, moving NE at 8 m/s.');
    expect(trackSummary({ ...t, holders: [], handover: [12, 4] }, null, 10)).toMatch(/^Held by D12 and D4, handing over: they watch until a new custodian reports\./);
  });

  test("the summary's time is the track's unbroken custody, never a holder's: a second holder that joins later, a logged handoff, a moment unheld (Task 12d B1)", () => {
    const track = { origin: 15, seq: 0 };
    const at = (tick: number, kind: SimEvent['kind']): SimEvent => ({ tick, kind });
    const confirmed = (tick: number, number: number) => at(tick, { TrackConfirmed: { track, number } });
    const win = (tick: number, drone: number, from: number | null, number: number) => at(tick, { Custody: { drone, track, from, number } });
    const short = (tick: number, number: number, held: number, slots = 1) => at(tick, { CustodyShort: { track, number, held, slots } });
    const met = (tick: number, number: number) => at(tick, { CustodyMet: { track, number } });
    // T001 as Valley Watch seed 1 logs it: confirmed at tick 6, D15 → D36 → D1 by tick 19, D1 → D42 at 4038 (T+06:43), and
    // D49 joining at 6020 (T+10:02); never unheld. Held by D1 and D49 at T+10:10: since the track's custody began, now by both.
    const t001 = [confirmed(6, 1), win(14, 36, 15, 1), win(19, 1, 36, 1), win(4038, 42, 1, 1), win(6020, 49, null, 1)];
    const t = { holders: [1, 49], slots: 2, age: 0.1, speed: 11.2, heading: 268 };
    expect(trackSummary(t, heldSince(t001, 1, 6100), 10)).toBe('Held since T+00:00, now by D1 and D49. Last measured 0.1 s ago, moving W at 11 m/s.');
    // After the logged D1 → D42 handoff D1 holds it alone again, with no win of its own since T+00:01: the time is the
    // track's, never D1's.
    expect(trackSummary({ ...t, holders: [1], slots: 1 }, heldSince(t001.slice(0, 4), 1, 5000), 10)).toBe('Held since T+00:00, now by D1. Last measured 0.1 s ago, moving W at 11 m/s.');
    // Short of its slots, and a drone handing over, in the same sentence.
    expect(trackSummary({ ...t, holders: [1], handover: [42], slots: 2 }, 6, 10)).toBe('Held since T+00:00, now by D1, 1 of its 2 slots; D42 handing over. Last measured 0.1 s ago, moving W at 11 m/s.');
    // T002's moments unheld (the engine's custody transitions: none held at 4198 and 5230): the time restarts where its
    // custody came back, though its holders' wins are older; while unheld, none.
    const t002 = [confirmed(247, 2), win(247, 3, null, 2), win(1263, 47, 39, 2), short(4198, 2, 0), met(4199, 2), short(5230, 2, 0), short(5231, 2, 1, 2), met(5232, 2)];
    expect([heldSince(t002, 2, 4000), heldSince(t002, 2, 4198), heldSince(t002, 2, 5000), heldSince(t002, 2, 5231), heldSince(t002, 2, 7190)]).toEqual([247, null, 4199, 5231, 5231]);
    // Short but held is no break; another number's transitions are not its own.
    expect(heldSince([confirmed(100, 7), short(300, 7, 1, 2), met(400, 7), short(500, 8, 0)], 7, 600)).toBe(100);
    // A number the log never confirmed (an empty log): unknown, and the summary names its holders with no time.
    expect(heldSince([], 2, 100)).toBeNull();
    expect(trackSummary({ ...t, holders: [11, 39], slots: 1 }, null, 10)).toBe('Held by D11 and D39. Last measured 0.1 s ago, moving W at 11 m/s.');
  });

  test('the facts: from the station, height, motion, age', () => {
    expect(fromGsText({ e: 0, n: 0 }, { e: 400, n: 400 })).toBe('570 m · 045° grid');
    expect(fromGsText({ e: 0, n: 0 }, { e: -4200, n: 0 })).toBe('4.2 km · 270° grid');
    expect(altitudeFact(249.4, 861.2)).toBe('249 m AGL · 861 m MSL');
    expect([motionText(8.2, 44.6), motionText(0.2, 44)]).toEqual(['8 m/s · 045° grid', '0 m/s']);
    expect(agoFact(0.46)).toBe('0.4 s ago');
  });
});
