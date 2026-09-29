import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decodeDroneInfo, decodeReason } from '../transport/decode';
import type { Alternative, DecisionRecord, DroneInfo, MissionArea, SlotId } from '../transport/types';
import { AT_GOAL_M, agoText, alternativeText, areaAt, choiceOf, reasonText, searchUrgency, slotName, speedText } from './reasonText';

const slot: SlotId = { track: { origin: 12, seq: 3 }, index: 0 };

describe('reasonText', () => {
  test('words every reason the engine can record', () => {
    // The Rust-generated fixture holds one of each variant (see contract.test.ts).
    const all = (JSON.parse(readFileSync(new URL('../transport/fixtures/reasons.json', import.meta.url), 'utf8')) as unknown[]).map(
      (r) => decodeReason(r),
    );
    // Worded for a drone still handing over; the Outbid sentences depend on the activity (below).
    expect(all.map((r) => reasonText(r, 'Handover'))).toEqual([
      'No decision yet',
      'Started the mission',
      'Reached its waypoint',
      'Took a new patrol area from the operator',
      'Its search cell was observed; chose the next',
      'Another cell outscored its goal by the switching margin; re-routed',
      'Took custody of T12.3 from D7',
      'Took custody of T12.3, which nobody else held',
      'Outbid by D7: line of sight predicted lost in 14 s; watching until D7 reports',
      'Outbid by D7 on score; watching until D7 reports',
      'Handed over to D7; back to search',
      'D7 never reported; the handover timed out, so it released the slot and returned to search',
      'Took T12.3, whose claim had lapsed',
      'Lost its track; back to search',
      'T12.3 retired: its track is no longer high priority; back to search',
    ]);
  });

  test('names a second slot', () => {
    expect(slotName({ ...slot, index: 1 })).toBe('T12.3 slot 1');
    expect(reasonText({ Won: { slot: { ...slot, index: 1 }, from: null } }, 'Custody')).toBe('Took custody of T12.3 slot 1, which nobody else held');
  });

  test('says an outbid drone is watching only while it hands over; one that let go is back to search (I2)', () => {
    // The engine records the same Outbid whether the drone hands over or goes straight to search,
    // and keeps it as the reason while it searches.
    const los = { Outbid: { by: 7, los_loss_s: 14.6 } } as const;
    const score = { Outbid: { by: 7, los_loss_s: null } } as const;
    expect(reasonText(los, 'Handover')).toBe('Outbid by D7: line of sight predicted lost in 14 s; watching until D7 reports');
    expect(reasonText(los, 'Search')).toBe('Outbid by D7: line of sight predicted lost in 14 s; let it go, back to search');
    expect(reasonText(score, 'Handover')).toBe('Outbid by D7 on score; watching until D7 reports');
    expect(reasonText(score, 'Search')).toBe('Outbid by D7 on score; let it go, back to search');
  });

  test('says how long ago, in whole seconds, then minutes', () => {
    expect([agoText(0), agoText(14.9), agoText(119), agoText(125), agoText(3600)]).toEqual([
      '0 s ago',
      '14 s ago',
      '119 s ago',
      '2 min ago',
      '60 min ago',
    ]);
  });
});

describe('alternatives: every row shows its factors (D12)', () => {
  test('a slot shows its factors, whose product is the score', () => {
    const hold = { slot, priority: 2, visibility: 0.8, travel: 0.9, continuity: 0.05, score: 1.512 };
    const row = alternativeText({ Hold: hold }, () => '');
    expect(row).toEqual({ what: 'hold T12.3', factors: 'priority 2.0 × visibility 0.80 × travel 0.90 × (1 + 0.05)' });
    expect(hold.priority * hold.visibility * hold.travel * (1 + hold.continuity)).toBeCloseTo(hold.score, 12);
  });

  test('a search cell is named by the area it lies in, with its priority, staleness, travel cost and teammate factor', () => {
    const areas: MissionArea[] = [
      { name: 'Wide', priority: 1, polygon: [{ e: 0, n: 0 }, { e: 1000, n: 0 }, { e: 1000, n: 1000 }, { e: 0, n: 1000 }] },
      { name: 'Junction watch', priority: 2, polygon: [{ e: 200, n: 200 }, { e: 400, n: 200 }, { e: 400, n: 400 }, { e: 200, n: 400 }] },
    ];
    // The higher-priority area wins where they overlap; outside every area there is none.
    expect(areaAt(areas, { e: 350, n: 350 })).toBe('Junction watch');
    expect(areaAt(areas, { e: 450, n: 350 })).toBe('Wide');
    expect(areaAt(areas, { e: 5000, n: 5000 })).toBeNull();
    const where = (cell: number) => (cell === 33 ? 'Junction watch' : `cell ${cell}`);
    // A cell nobody has observed is as urgent as a cell can be: urgency 1.
    expect(alternativeText({ Search: { cell: 33, priority: 2, staleness_s: null, travel_cost: 1.5, penalty: 0.25, score: 1 / 3 } }, where)).toEqual({
      what: 'search · Junction watch',
      factors: 'priority 2.0 × urgency 1.00 (never seen) ÷ travel 1.50 × teammate 0.25',
    });
    // No teammate near: the factor still shows, at 1.
    expect(alternativeText({ Search: { cell: 7, priority: 1, staleness_s: 120.5, travel_cost: 2.5, penalty: 1, score: 0.1 } }, where)).toEqual({
      what: 'search · cell 7',
      factors: 'priority 1.0 × urgency 0.25 (120 s stale) ÷ travel 2.50 × teammate 1.00',
    });
  });

  test('a search row multiplies to its score: the urgency is derived from the record, restating no engine parameter (M3)', () => {
    // As the engine scores it: urgency s / (s + 300) at 138 s stale, over a travel cost of 1.65.
    const urgency = 138 / (138 + 300);
    const s = { cell: 1, priority: 2, staleness_s: 138, travel_cost: 1.65, penalty: 0.25, score: (urgency * 2) / 1.65 * 0.25 };
    expect(searchUrgency(s)).toBeCloseTo(urgency, 12);
    expect((s.priority * searchUrgency(s)!) / s.travel_cost * s.penalty).toBeCloseTo(s.score, 12);
    expect(alternativeText({ Search: s }, () => 'x').factors).toBe('priority 2.0 × urgency 0.32 (138 s stale) ÷ travel 1.65 × teammate 0.25');
    // A zero teammate factor leaves nothing to derive the urgency from.
    expect(searchUrgency({ ...s, penalty: 0, score: 0 })).toBeNull();
    expect(alternativeText({ Search: { ...s, penalty: 0, score: 0 } }, () => 'x').factors).toBe('priority 2.0 × urgency — (138 s stale) ÷ travel 1.65 × teammate 0.00');
  });
});

/** The Rust-generated drone query: a custodian of T12.3 slot 0 whose chosen option is holding it. */
function info(): DroneInfo {
  const raw = JSON.parse(readFileSync(new URL('../transport/fixtures/drone-info.json', import.meta.url), 'utf8')) as unknown;
  return decodeDroneInfo(raw);
}

function record(change: Partial<DecisionRecord>): DecisionRecord {
  return { ...info().record, ...change };
}

describe('the speed readout (cold visitor #9)', () => {
  test('a custodian stopped at its goal hovers at its observation point, and says so', () => {
    // The fixture's custodian flies at 5 m/s toward its goal, 141 m away.
    const flying = info();
    expect(speedText(flying)).toEqual({ text: '5 m/s', title: null });
    // At its goal (within a metre, as the engine stops) and stopped: the 0 is its true speed.
    const at = { ...flying, pos: { ...flying.command!.goal, u: flying.pos.u }, vel: { e: 0.2, n: -0.1, u: 0.4 } };
    const hovering = speedText(at);
    expect(hovering.text).toBe('0 m/s · hovering at its observation point');
    expect(hovering.title).toMatch(/^Watches .* from the observation point its latest allocation round chose/);
    expect(speedText({ ...at, record: { ...at.record, activity: 'Handover' } }).text).toBe('0 m/s · hovering at its observation point');
    // Stopped short of its goal (turning back through zero), or a searcher stopped: no reason claimed.
    const short = { ...at, pos: { ...at.pos, e: at.pos.e + AT_GOAL_M + 0.5 } };
    expect(speedText(short)).toEqual({ text: '0 m/s', title: null });
    expect(speedText({ ...at, record: { ...at.record, activity: 'Search' } })).toEqual({ text: '0 m/s', title: null });
    expect(speedText({ ...at, command: null })).toEqual({ text: '0 m/s', title: null });
  });
});

const holdOther: Alternative = { Hold: { slot: { track: { origin: 7, seq: 1 }, index: 1 }, priority: 1, visibility: 0.5, travel: 0.6, continuity: 0, score: 0.3 } };
const searchCell: Alternative = { Search: { cell: 4711, priority: 2, staleness_s: null, travel_cost: 2.5, penalty: 1, score: 0.4 } };

describe('the chosen option against the drone now', () => {
  test('agrees when the drone still carries out the option it chose', () => {
    expect(choiceOf(record({}))).toEqual({ index: 0, current: true, note: null });
    expect(choiceOf(record({ activity: 'Search', slot: null, alternatives: [searchCell, holdOther], chosen: 0 }))).toEqual({
      index: 0,
      current: true,
      note: null,
    });
  });

  test('a custodian whose rebid scored 0 chose nothing this round: no row is marked, and the panel says so', () => {
    // Task 3: no held-slot option, `chosen` None, while the drone still holds (or hands over) its slot.
    for (const activity of ['Custody', 'Handover'] as const) {
      expect(choiceOf(record({ activity, alternatives: [searchCell, holdOther], chosen: null }))).toEqual({
        index: null,
        current: true,
        note: 'No option chosen this round',
      });
    }
    expect(choiceOf(record({ activity: 'Search', slot: null, alternatives: [], chosen: null })).note).toBe('No options weighed yet');
  });

  test('the options are a round old: a handover or rename since then is said, not contradicted', () => {
    // Chosen at the round: hold T12.3. Since then it handed the slot over (every tick updates the slot).
    expect(choiceOf(record({ activity: 'Search', slot: null }))).toEqual({
      index: 0,
      current: false,
      note: 'Changed since that round: it now holds no slot',
    });
    // The station merged the track and the drone renamed its slot since the round.
    expect(choiceOf(record({ slot: { track: { origin: 3, seq: 4 }, index: 0 } }))).toEqual({
      index: 0,
      current: false,
      note: 'Changed since that round: it now holds T3.4',
    });
    // Chose a search cell, then took a slot whose claim had lapsed before the next round.
    expect(choiceOf(record({ alternatives: [searchCell, holdOther], chosen: 0 }))).toEqual({
      index: 0,
      current: false,
      note: 'Changed since that round: it now holds T12.3',
    });
  });
});
