import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decodeDroneInfo, decodeReason } from '../transport/decode';
import type { Alternative, DecisionRecord, DroneInfo, MissionArea, SlotId } from '../transport/types';
import { cellCenter } from '../scene/searchGrid';
import { AT_GOAL_M, CLAIMED_CAPTION, type WhyRow, agoText, alternativeText, areaAt, bearingText, choiceOf, claimedByText, contains, containsAt, dronesInside, reasonText, searchUrgency, slotName, speedText, whyRows } from './reasonText';
import { namesOf, ownName } from './trackNames';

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
      'Took custody of D12·#3 from D7',
      'Took custody of D12·#3, which nobody else held',
      'Outbid by D7: line of sight predicted lost in 14 s; watching until D7 reports',
      'Outbid by D7 on score; watching until D7 reports',
      'Handed over to D7; back to search',
      'D7 never reported; the handover timed out, so it released the slot and returned to search',
      'Took D12·#3, whose claim had lapsed',
      'Lost its track; back to search',
      'D12·#3 retired: its track is no longer high priority; back to search',
    ]);
  });

  test('names a second slot', () => {
    expect(slotName({ ...slot, index: 1 })).toBe('D12·#3 slot 1');
    expect(reasonText({ Won: { slot: { ...slot, index: 1 }, from: null } }, 'Custody')).toBe('Took custody of D12·#3 slot 1, which nobody else held');
  });

  test("names a track by the namer it is given: the drone's own identity by default, or the station number its track links to (F38)", () => {
    const station = namesOf({ numbers: [{ track: { origin: 12, seq: 3 }, number: 39 }] });
    expect([slotName(slot), slotName(slot, ownName), slotName(slot, station), slotName({ ...slot, index: 1 }, station)]).toEqual([
      'D12·#3',
      'D12·#3',
      'T039',
      'T039 slot 1',
    ]);
    expect(reasonText({ Won: { slot, from: 7 } }, 'Custody', station)).toBe('Took custody of T039 from D7');
    expect(reasonText({ LeaseExpired: { slot } }, 'Custody', station)).toBe('Took T039, whose claim had lapsed');
    expect(reasonText({ SlotRetired: { slot } }, 'Search', station)).toBe('T039 retired: its track is no longer high priority; back to search');
    // A track the station numbers nothing for keeps the drone's own identity.
    expect(reasonText({ Won: { slot: { track: { origin: 4, seq: 1 }, index: 0 }, from: null } }, 'Custody', station)).toBe('Took custody of D4·#1, which nobody else held');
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
    expect(row).toEqual({ what: 'hold D12·#3', factors: 'weight 2.0 × visibility 0.80 × travel 0.90 × (1 + 0.05)' });
    expect(alternativeText({ Hold: hold }, () => '', () => 'T039').what).toBe('hold T039');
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
    // The drones inside an area, by the same rule over a frame's fleet (id, e, n, u, age each): the Areas list's count and
    // the area labels' rank (OD42 1). Only the first `count` entries are read.
    const fleet = new Float32Array([1, 350, 350, 0, 0, 2, 450, 350, 0, 0, 3, 5000, 5000, 0, 0, 4, 300, 300, 0, 0]);
    expect([dronesInside(areas[0].polygon, fleet, 4), dronesInside(areas[1].polygon, fleet, 4), dronesInside(areas[1].polygon, fleet, 3)]).toEqual([3, 2, 1]);
    expect([containsAt(areas[1].polygon, 350, 350), containsAt(areas[1].polygon, 450, 350)]).toEqual([contains(areas[1].polygon, { e: 350, n: 350 }), false]);
    const where = (cell: number) => (cell === 33 ? 'Junction watch' : `cell ${cell}`);
    // A cell nobody has observed is as urgent as a cell can be: urgency 1.
    expect(alternativeText({ Search: { cell: 33, priority: 2, staleness_s: null, travel_cost: 1.5, penalty: 0.25, score: 1 / 3 } }, where)).toEqual({
      what: 'search · Junction watch',
      factors: 'weight 2.0 × urgency 1.00 (never seen) ÷ travel 1.50 × teammate 0.25',
    });
    // No teammate near: the factor still shows, at 1.
    expect(alternativeText({ Search: { cell: 7, priority: 1, staleness_s: 120.5, travel_cost: 2.5, penalty: 1, score: 0.1 } }, where)).toEqual({
      what: 'search · cell 7',
      factors: 'weight 1.0 × urgency 0.25 (120 s stale) ÷ travel 2.50 × teammate 1.00',
    });
  });

  test('a search row multiplies to its score: the urgency is derived from the record, restating no engine parameter (M3)', () => {
    // As the engine scores it: urgency s / (s + 300) at 138 s stale, over a travel cost of 1.65.
    const urgency = 138 / (138 + 300);
    const s = { cell: 1, priority: 2, staleness_s: 138, travel_cost: 1.65, penalty: 0.25, score: (urgency * 2) / 1.65 * 0.25 };
    expect(searchUrgency(s)).toBeCloseTo(urgency, 12);
    expect((s.priority * searchUrgency(s)!) / s.travel_cost * s.penalty).toBeCloseTo(s.score, 12);
    expect(alternativeText({ Search: s }, () => 'x').factors).toBe('weight 2.0 × urgency 0.32 (138 s stale) ÷ travel 1.65 × teammate 0.25');
    // A zero teammate factor leaves nothing to derive the urgency from.
    expect(searchUrgency({ ...s, penalty: 0, score: 0 })).toBeNull();
    expect(alternativeText({ Search: { ...s, penalty: 0, score: 0 } }, () => 'x').factors).toBe('weight 2.0 × urgency — (138 s stale) ÷ travel 1.65 × teammate 0.00');
  });
});

/** The Rust-generated drone query: a custodian of track (12, 3) slot 0, station number 39, whose chosen option is holding it. */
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
    // Chosen at the round: hold (12, 3). Since then it handed the slot over (every tick updates the slot).
    expect(choiceOf(record({ activity: 'Search', slot: null }))).toEqual({
      index: 0,
      current: false,
      note: 'Changed since that round: it now holds no slot',
    });
    // The station merged the track and the drone renamed its slot since the round.
    expect(choiceOf(record({ slot: { track: { origin: 3, seq: 4 }, index: 0 } }))).toEqual({
      index: 0,
      current: false,
      note: 'Changed since that round: it now holds D3·#4',
    });
    // Chose a search cell, then took a slot whose claim had lapsed before the next round.
    expect(choiceOf(record({ alternatives: [searchCell, holdOther], chosen: 0 }))).toEqual({
      index: 0,
      current: false,
      note: 'Changed since that round: it now holds D12·#3',
    });
    // By the station number its track links to, where the card names tracks so (the Picture and Truth lenses).
    expect(choiceOf(record({ alternatives: [searchCell, holdOther], chosen: 0 }), namesOf(info())).note).toBe('Changed since that round: it now holds T039');
  });
});

describe('the WHY list: the choice first, options another drone holds set apart, look-alike rows told apart (cold visitor #3)', () => {
  const t = (origin: number, seq: number, index = 0): SlotId => ({ track: { origin, seq }, index });
  const hold = (slot: SlotId, score: number): Alternative => ({ Hold: { slot, priority: 1, visibility: score, travel: 1, continuity: 0, score } });
  const search = (cell: number, staleness_s: number | null, score: number): Alternative => ({
    Search: { cell, priority: 2, staleness_s, travel_cost: 1.6, penalty: 0.25, score },
  });
  const claim = (holder: number, slot: SlotId) => ({ holder, slot, bid: 1, tick: 0 });
  // A 100 m grid, 103 columns, as Valley Watch's; the drone stands where D31 stood at 10:54.
  const grid = { cols: 103, rows: 103, cell_m: 100 };
  const place = { where: () => 'Junction watch', center: (cell: number) => cellCenter(cell, grid), from: { e: 2620.5, n: 4682.5 } };
  const rows = (r: DecisionRecord, me: number, name = ownName) => {
    const { options, held } = whyRows(r, me, choiceOf(r, name), place, name);
    const line = (w: WhyRow) => `${w.chosen ? '▸ ' : ''}${w.what}${w.heldBy === null ? '' : ` · ${claimedByText(w.heldBy)}`} ${w.score.toFixed(2)}`;
    return { options: options.map(line), held: held.map(line) };
  };

  test("D37 at 03:48: its choice on top; the better option D1 holds, apart and marked", () => {
    const r = record({
      activity: 'Custody',
      slot: t(15, 0),
      alternatives: [hold(t(30, 4), 0.89), hold(t(15, 0), 0.66), { Search: { cell: 1, priority: 1, staleness_s: null, travel_cost: 1.54, penalty: 1, score: 0.65 } }],
      chosen: 1,
      claims: [claim(1, t(30, 4)), claim(37, t(15, 0))],
    });
    expect(rows(r, 37)).toEqual({
      options: ['▸ hold D15·#0 0.66', 'search · Junction watch 0.65'],
      held: ['hold D30·#4 · claimed by D1 0.89'],
    });
  });

  test("the card names each slot as its namer does: by station number in the Picture, by the drone's own identity under View as (M16)", () => {
    const r = record({
      activity: 'Custody',
      slot: t(15, 0),
      alternatives: [hold(t(30, 4), 0.89), hold(t(15, 0), 0.66)],
      chosen: 1,
      claims: [claim(1, t(30, 4)), claim(37, t(15, 0))],
    });
    const station = namesOf({ numbers: [{ track: { origin: 15, seq: 0 }, number: 39 }, { track: { origin: 30, seq: 4 }, number: 41 }] });
    expect(rows(r, 37, station)).toEqual({ options: ['▸ hold T039 0.66'], held: ['hold T041 · claimed by D1 0.89'] });
    expect(rows(r, 37, ownName)).toEqual({ options: ['▸ hold D15·#0 0.66'], held: ['hold D30·#4 · claimed by D1 0.89'] });
  });

  test('D31 at 10:54: two search rows in one area name their place and staleness; the slot D7 holds stands apart', () => {
    const r = record({
      activity: 'Search',
      slot: null,
      alternatives: [hold(t(12, 28, 1), 1.27), search(5486, 157.4, 0.1023), search(5384, 147.4, 0.1021)],
      chosen: 1,
      claims: [claim(20, t(12, 28)), claim(7, t(12, 28, 1))],
    });
    expect(rows(r, 31)).toEqual({
      options: ['▸ search · Junction watch · 680 m N, 157 s stale 0.10', 'search · Junction watch · 610 m N, 147 s stale 0.10'],
      held: ['hold D12·#28 slot 1 · claimed by D7 1.27'],
    });
  });

  test('a lone search row keeps its plain name; the rest follow best first; a chosen slot another drone now claims stays on top', () => {
    const r = record({
      activity: 'Handover',
      slot: t(12, 3),
      alternatives: [search(9, null, 0.9), hold(t(12, 3), 0.5), hold(t(4, 4), 0.7)],
      chosen: 1,
      claims: [claim(8, t(12, 3))],
    });
    expect(rows(r, 5)).toEqual({ options: ['▸ hold D12·#3 · claimed by D8 0.50', 'search · Junction watch 0.90', 'hold D4·#4 0.70'], held: [] });
    // Nothing chosen this round: best first.
    expect(rows({ ...r, chosen: null }, 5).options[0]).toBe('search · Junction watch 0.90');
  });

  // The third cold visitor's D39 at T+06:23 (Task 12e item 2): its own (27, 1) is the station's T012 vehicle, D11's (27, 1)
  // the T008 one. "held by D11" read as the station's fact; it is D39's knowledge of a claim, so the card says so.
  test("an option another drone claims names that drone as a claim the drone knows, never as who holds the track: `hold T012 · claimed by D11`, under the caption that says so (Task 12f)", () => {
    expect([claimedByText(11), CLAIMED_CAPTION]).toEqual(['claimed by D11', 'Claimed by another drone, at the bid shown, as it knows: taken only by a bid a margin above it']);
    // With the claim's bid, as the drone knows it: what a higher score left untaken needs said beside it.
    expect([claimedByText(11, 1.14), claimedByText(20, 0.9), claimedByText(11, null)]).toEqual(['claimed by D11 at 1.14', 'claimed by D20 at 0.90', 'claimed by D11']);
    const r = record({
      activity: 'Custody',
      slot: t(39, 60),
      alternatives: [hold(t(39, 60), 0.9), hold(t(27, 1), 1.02)],
      chosen: 0,
      claims: [claim(39, t(39, 60)), claim(11, t(27, 1))],
    });
    const station = namesOf({ numbers: [{ track: { origin: 27, seq: 1 }, number: 12 }, { track: { origin: 39, seq: 60 }, number: 8 }] });
    expect(rows(r, 39, station)).toEqual({ options: ['▸ hold T008 0.90'], held: ['hold T012 · claimed by D11 1.02'] });
    // The card renders these words, and no other: no "held by" from the drone's claims, no caption of its own.
    const card = readFileSync(new URL('./DronePanel.tsx', import.meta.url), 'utf8');
    expect([card.includes('claimedByText(row.heldBy, row.heldBid)'), card.includes('{CLAIMED_CAPTION}'), /held by D|Held by another/.test(card)]).toEqual([true, true, false]);
    // Each such row carries the rival's bid from the claim the drone knows, and a row no other drone claims carries none.
    const { options, held } = whyRows(r, 39, choiceOf(r, station), place, station);
    expect([options.map((w) => [w.heldBy, w.heldBid]), held.map((w) => [w.heldBy, w.heldBid])]).toEqual([[[null, null]], [[11, 1]]]);
    const dear = record({ activity: 'Custody', slot: t(39, 60), alternatives: [hold(t(39, 60), 0.62), hold(t(27, 1), 0.82)], chosen: 0, claims: [claim(39, t(39, 60)), { holder: 20, slot: t(27, 1), bid: 0.9, tick: 0 }] });
    const row = whyRows(dear, 39, choiceOf(dear, station), place, station).held[0];
    expect(`${row.what} · ${claimedByText(row.heldBy!, row.heldBid)} ${row.score.toFixed(2)}`).toBe('hold T012 · claimed by D20 at 0.90 0.82');
  });

  test('a place is its distance and compass point from the drone', () => {
    const o = { e: 0, n: 0 };
    expect([bearingText(o, { e: 0, n: 600 }), bearingText(o, { e: 900, n: 900 }), bearingText(o, { e: -1500, n: 0 }), bearingText(o, { e: 10, n: -2345 })]).toEqual([
      '600 m N',
      '1.3 km NE',
      '1.5 km W',
      '2.3 km S',
    ]);
  });
});
