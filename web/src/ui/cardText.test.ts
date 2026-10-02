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

  test('a track: its holders since their earliest win, short of its slots, then its last measurement and motion', () => {
    const t = { holders: [37, 30], slots: 2, age: 0.24, speed: 8.2, heading: 44 };
    expect(trackSummary(t, 1890, 10)).toBe('Held by D37 and D30 since T+03:09. Last measured 0.2 s ago, moving NE at 8 m/s.');
    expect(trackSummary({ ...t, holders: [37] }, null, 10)).toBe('Held by D37, 1 of its 2 slots. Last measured 0.2 s ago, moving NE at 8 m/s.');
    expect(trackSummary({ ...t, holders: [], speed: 0.2 }, null, 10)).toBe('Unheld. Last measured 0.2 s ago, stationary.');
    // A drone handing over still watches (make-before-break): beside a custodian, and alone, when the track is held by it
    // until the next custodian reports, never unheld (Task 4 review n-2).
    expect(trackSummary({ ...t, holders: [37], handover: [12] }, 1890, 10)).toBe('Held by D37 since T+03:09, 1 of its 2 slots; D12 handing over. Last measured 0.2 s ago, moving NE at 8 m/s.');
    expect(trackSummary({ ...t, holders: [], handover: [12] }, null, 10)).toBe('Held by D12, handing over: it watches until a new custodian reports. Last measured 0.2 s ago, moving NE at 8 m/s.');
    expect(trackSummary({ ...t, holders: [], handover: [12, 4] }, null, 10)).toMatch(/^Held by D12 and D4, handing over: they watch until a new custodian reports\./);
  });

  test("the held-since tick is the earliest of the custodians' latest wins on the number, and unknown when one has none", () => {
    const win = (tick: number, drone: number, number: number): SimEvent => ({ tick, kind: { Custody: { drone, track: { origin: 1, seq: 1 }, from: null, number } } });
    const events = [win(1000, 37, 39), win(1890, 30, 39), win(2000, 37, 39), win(2100, 5, 40)];
    expect(heldSince(events, 39, [37, 30], 3000)).toBe(1890);
    expect(heldSince(events, 39, [37, 30], 1900)).toBe(1000);
    expect(heldSince(events, 39, [37, 12], 3000)).toBeNull();
  });

  test('the facts: from the station, height, motion, age', () => {
    expect(fromGsText({ e: 0, n: 0 }, { e: 400, n: 400 })).toBe('570 m · 045° grid');
    expect(fromGsText({ e: 0, n: 0 }, { e: -4200, n: 0 })).toBe('4.2 km · 270° grid');
    expect(altitudeFact(249.4, 861.2)).toBe('249 m AGL · 861 m MSL');
    expect([motionText(8.2, 44.6), motionText(0.2, 44)]).toEqual(['8 m/s · 045° grid', '0 m/s']);
    expect(agoFact(0.46)).toBe('0.4 s ago');
  });
});
