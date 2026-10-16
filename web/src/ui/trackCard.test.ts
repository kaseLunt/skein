import { describe, expect, test } from 'vitest';
import { newFrameCache } from '../scene/frameCache';
import { heldInto } from '../scene/holders';
import { trackCell } from '../scene/symbolGeometry';
import type { Lens } from '../state/store';
import { type Frame, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { DroneInfo, SimEvent, TerrainHeader } from '../transport/types';
import { ON_DELAY_S, alertLog } from './alerts';
import { HELD_SINCE_TITLE } from './cardText';
import { trackModel } from './lists';
import { type TrackCard, trackCard } from './trackCard';
import { numberIndex } from './trackNames';

/** A track row: (origin, seq) at (e, n), moving at (ve, vn), its station number, `age` s since measured, HIGH or not, and its slots. */
function track(origin: number, seq: number, number: number, o: { e?: number; n?: number; ve?: number; vn?: number; age?: number; high?: boolean; slots?: number } = {}): number[] {
  const r = new Array<number>(TRACK_STRIDE).fill(0);
  Object.assign(r, {
    [TRACK.origin]: origin,
    [TRACK.seq]: seq,
    [TRACK.number]: number,
    [TRACK.e]: o.e ?? 400,
    [TRACK.n]: o.n ?? 400,
    [TRACK.ve]: o.ve ?? 3,
    [TRACK.vn]: o.vn ?? 4,
    // σ 4 m east, 3 m north: the 2σ axes are 8 × 6 m.
    [TRACK.cee]: 16,
    [TRACK.cnn]: 9,
    [TRACK.age]: o.age ?? 1.25,
    [TRACK.high]: o.high ? 1 : 0,
    [TRACK.slots]: o.slots ?? (o.high ? 2 : 1),
  });
  return r;
}

/**
 * The operator picture at tick 3000, its tracks in identity order:
 * - T021 (2, 1), HIGH with two slots: D7 holds it, D4 hands it over to D7, so it is one custodian short;
 * - T022 (2, 2): D9 holds it;
 * - T023 (2, 3): nobody holds it;
 * - T010 (2, 4): only D11 reaches it, handing it over, with no custodian yet (make-before-break; Task 4 review n-2: seed 3
 *   at ticks 3879 and 3883–3884, where D11 hands T010 over);
 * - T025 (2, 5): D12 holds it, its last measurement 12.5 s old.
 * The evaluator counts vehicle V1 as held by T021. Links are (drone, origin, seq, kind).
 */
function picture(): Frame {
  const none = new Float32Array(0);
  return {
    tick: 3000,
    drones: none,
    fleet: none,
    vehicles: new Float32Array([1000, 1000, 0, 0, 2, 1, 2000, 2000, 0, 0, -1, -1]),
    tracks: new Float32Array([track(2, 1, 21, { high: true }), track(2, 2, 22, { ve: 0, vn: -2 }), track(2, 3, 23, { ve: 0, vn: 0 }), track(2, 4, 10), track(2, 5, 25, { age: 12.5 })].flat()),
    links: new Float32Array([4, 2, 1, 1, 7, 2, 1, 0, 9, 2, 2, 0, 11, 2, 4, 1, 12, 2, 5, 0]),
    contact: none,
    radioLinks: none,
    mesh: none,
    events: [],
    stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: 3000 },
  };
}

/**
 * The log: T021 confirmed, held by D4, handed to D7, then T044 merged into it; T010 confirmed, won by D11. After the tick
 * the cards show (3000), T021 unheld long enough to raise the alarm, then held again (Task 12d fix m1): a card reads the log
 * only up to the tick shown, so none of it reaches a card at 3000.
 */
const log: SimEvent[] = [
  { tick: 100, kind: { TrackConfirmed: { track: { origin: 2, seq: 1 }, number: 21 } } },
  { tick: 150, kind: { TrackConfirmed: { track: { origin: 2, seq: 4 }, number: 10 } } },
  { tick: 200, kind: { Custody: { drone: 4, track: { origin: 2, seq: 1 }, from: null, number: 21 } } },
  { tick: 2500, kind: { Custody: { drone: 11, track: { origin: 2, seq: 4 }, from: null, number: 10 } } },
  { tick: 2900, kind: { Custody: { drone: 7, track: { origin: 2, seq: 1 }, from: 4, number: 21 } } },
  { tick: 2950, kind: { TrackRenamed: { old: { origin: 9, seq: 9 }, new: { origin: 2, seq: 1 }, number: 21, retired: 44 } } },
  { tick: 3100, kind: { CustodyShort: { track: { origin: 2, seq: 1 }, number: 21, held: 0, slots: 2 } } },
  { tick: 3100 + ON_DELAY_S * 10 + 1, kind: { CustodyMet: { track: { origin: 2, seq: 1 }, number: 21 } } },
];

/** A drone's query as the selection's poller holds it: its id and the NIS of its latest measurement. */
const query = (id: number, nis: number | null) => ({ id, tick: 3000, record: { nis } }) as unknown as DroneInfo;

const terrain = { header: { format: 't', name: 'flat', cols: 2, rows: 2, cell_m: 10_000, height_scale_m: 1, height_offset_m: 0, heights: '' } as TerrainHeader };
const session = { tickHz: 10, scenario: { ground_station: { e: 0, n: 0 } }, terrain };

function card(origin: number, seq: number, o: { lens?: Lens; info?: DroneInfo | null } = {}): TrackCard {
  const s = { lens: o.lens ?? 'picture', viewDrone: null, viewResult: null, curr: picture(), events: log, coordFormat: 'mgrs' as const, info: o.info ?? null };
  return trackCard({ origin, seq }, s, session);
}
const facts = (c: TrackCard) => c.facts.map((f) => [f.label, f.value, f.warn ?? false]);
const chips = (c: TrackCard) => c.chips.map((x) => `${x.tone} ${x.text}`);

describe('the track card (design §4.7, F20, F38)', () => {
  test('by its station number: a summary first, eight facts, its custody history and its identity, the Origin fact alone giving the fused identity', () => {
    const c = card(2, 1, { info: query(7, 1.23) });
    expect([c.source, c.found, c.name]).toEqual(['station', true, 'T021']);
    // HIGH, and one custodian short of its two slots, as its list row says (Task 4's rules).
    expect(chips(c)).toEqual(['neutral HIGH', 'attention SHORT 1 OF 2']);
    expect(c.glyph).toEqual({ cell: trackCell({ held: true, high: true, mark: false }), age: 1.2 });
    expect(c.fresh).toBe('measured 1.2 s ago');
    // Held since it was confirmed (T+00:10), never unheld by the tick shown: the track's custody, through D4's handoff to D7
    // at T+04:50; its break at T+05:10, after the tick, is not read (Task 12d fix m1). The tooltip says what the time means.
    expect(c.summary).toBe('Held since T+00:10, now by D7, 1 of its 2 slots; D4 handing over. Last measured 1.2 s ago, moving NE at 5 m/s.');
    expect(c.summaryTitle).toBe(`Held since: the track's unbroken custody; a gap under ${ON_DELAY_S} s, which raises no alert, does not restart it`);
    expect(HELD_SINCE_TITLE).toBe("Held since: the track's unbroken custody; a gap under 10 s, which raises no alert, does not restart it");
    expect(facts(c)).toEqual([
      ['Position', 'E 400 m N 400 m', false],
      ['Speed', '5 m/s · 037° grid', false],
      ['Custodians', '1 of 2', true],
      ['Uncertainty', '8 × 6 m (2σ)', false],
      ['Last measured', '1.2 s ago', false],
      ['From GS', '570 m · 045° grid', false],
      // The custodian's own filter, asked of it (`queriedDrone`: the custodian, not the drone handing over).
      ['Filter', 'NIS 1.2 at D7 · 95 % bound 5.99', false],
      ['Origin', 'origin D2 · #1', false],
    ]);
    // The test ids the smoke and capture specs read stay on the parts that replaced the old ones (H5).
    expect(c.facts.filter((f) => f.testId).map((f) => [f.label, f.testId])).toEqual([
      ['Custodians', 'custody-count'],
      ['Filter', 'track-nis'],
    ]);
    expect(c.history).toEqual([
      { tick: 2900, text: 'D4 → D7 handoff' },
      { tick: 200, text: 'D4 took custody' },
      { tick: 100, text: 'first confirmed' },
    ]);
    // Its merges by station number; a plain rename would read "identity changed (see Origin)" (M6).
    expect(c.identity).toEqual([{ tick: 2950, text: 'T044 merged in' }]);
    expect([c.high, c.highLine]).toEqual([true, 'HIGH PRIORITY · 2 slots']);
    expect(c.covariance).toMatchObject({ cee: 16, cen: 0, cnn: 9, major: 4, minor: 3 });
  });

  test("the Filter fact waits for the custodian's answer, and says when nobody holds the track to ask", () => {
    const filter = (c: TrackCard) => c.facts.find((f) => f.label === 'Filter')!.value;
    expect(filter(card(2, 1))).toBe('asking D7…');
    expect(filter(card(2, 1, { info: query(9, 0.4) }))).toBe('asking D7…');
    expect(filter(card(2, 1, { info: query(7, null) }))).toBe('NIS — at D7 · 95 % bound 5.99');
    // Across both columns, on one line (review m-3); the other facts take half the card.
    expect(card(2, 1).facts.filter((f) => f.wide).map((f) => f.label)).toEqual(['Filter']);
    expect(filter(card(2, 3, { info: query(7, 1.23) }))).toBe('no custodian to ask');
  });

  test('the chips and facts follow the list rows: one custodian holds it, nobody does, or its last measurement is stale', () => {
    const one = card(2, 2);
    expect(chips(one)).toEqual([]);
    expect(facts(one).find(([l]) => l === 'Custodians')).toEqual(['Custodians', '1 of 1', false]);
    expect(one.summary).toBe('Held by D9. Last measured 1.2 s ago, moving S at 2 m/s.');
    // No time in the summary (the log never confirmed T022 here), so no tooltip for one; nor while unheld.
    expect([one.summaryTitle, card(2, 3).summaryTitle]).toEqual([null, null]);
    const unheld = card(2, 3);
    expect(chips(unheld)).toEqual(['attention UNHELD']);
    expect(facts(unheld).find(([l]) => l === 'Custodians')).toEqual(['Custodians', '0 of 1', true]);
    expect(unheld.summary).toBe('Unheld. Last measured 1.2 s ago, stationary.');
    expect(unheld.glyph).toEqual({ cell: trackCell({ held: false, high: false, mark: true }), age: 1.2 });
    const stale = card(2, 5);
    expect(chips(stale)).toEqual(['attention STALE']);
    expect(stale.fresh).toBe('measured 12.5 s ago');
    expect(stale.glyph).toEqual({ cell: trackCell({ held: true, high: false, mark: true }), age: 12.5 });
    // Nothing logged of it: no history, and its identity unchanged since confirmed.
    expect([stale.history, stale.identity]).toEqual([[], []]);
  });

  test('one condition chip, the worst (ruling 3): a track short of its slots and stale reads STALE; unheld and stale reads UNHELD (Task 2 review m-4)', () => {
    // T026 (2, 6) of 2 slots, 12.5 s since measured: D12 alone holds it (short); with no link, it is unheld.
    const of = (links: number[]) => {
      const s = { lens: 'picture' as const, viewDrone: null, viewResult: null, curr: { ...picture(), tracks: new Float32Array(track(2, 6, 26, { age: 12.5, slots: 2 })), links: new Float32Array(links) }, events: log, coordFormat: 'mgrs' as const, info: null };
      return trackCard({ origin: 2, seq: 6 }, s, session);
    };
    expect(chips(of([12, 2, 6, 0]))).toEqual(['attention STALE']);
    expect(facts(of([12, 2, 6, 0])).find(([l]) => l === 'Custodians')).toEqual(['Custodians', '1 of 2', true]);
    expect(chips(of([]))).toEqual(['attention UNHELD']);
  });

  test('a track only a handover reaches reads held, handing over, as its list row, the map and the HUD read it, never "0 of 1" in the attention ink (Task 4 review n-2)', () => {
    const c = card(2, 4, { info: query(11, 2.5) });
    expect(chips(c)).toEqual([]);
    expect(c.glyph).toEqual({ cell: trackCell({ held: true, high: false, mark: false }), age: 1.2 });
    expect(c.summary).toBe('Held by D11, handing over: it watches until a new custodian reports. Last measured 1.2 s ago, moving NE at 5 m/s.');
    expect(facts(c).find(([l]) => l === 'Custodians')).toEqual(['Custodians', 'handing over · D11', false]);
    expect(c.facts.find((f) => f.label === 'Filter')!.value).toBe('NIS 2.5 at D11 · 95 % bound 5.99');
    // The list, the map's symbol and the HUD on the same frame: held, in Held, with the same words (`holders.ts`).
    const f = picture();
    const cache = newFrameCache();
    cache.tracks.set(f.tracks);
    Object.assign(cache, { trackCount: f.tracks.length / TRACK_STRIDE, links: f.links });
    // Its own log, with no `CustodyShort` of T010 in it, so no entry opens for it (M1.5c Task 6).
    const rows = trackModel(cache, 3000, 10, numberIndex(log), 'picture', null, 5, { log: alertLog(log, 10), acks: new Map() }).groups.flatMap((g) => g.rows.map((r) => [g.title, r.name, r.status, r.icon]));
    expect(rows.find(([, name]) => name === 'T010')).toEqual(['Held', 'T010', 'handing over · D11', { cell: c.glyph!.cell, ink: 1.25 }]);
    expect(heldInto(new Uint8Array(5), f.tracks, 5, f.links)[3]).toBe(1);
  });

  test('more custodians than slots reads met, its slots and how many more hold it, names no handover the log does not show, and the summary names every one (M1.5d Task 12a review I1)', () => {
    // T008 (27, 1) of one slot, as Valley Watch seed 1 has it at tick 4,000: D11 and D39, each holding its own track of
    // the vehicle, both by custody links, and no handoff into it in the log.
    const s = { lens: 'picture' as const, viewDrone: null, viewResult: null, curr: { ...picture(), tracks: new Float32Array(track(27, 1, 8)), links: new Float32Array([11, 27, 1, 0, 39, 27, 1, 0]) }, events: [], coordFormat: 'mgrs' as const, info: null };
    const c = trackCard({ origin: 27, seq: 1 }, s, session);
    expect(chips(c)).toEqual([]);
    expect(facts(c).find(([l]) => l === 'Custodians')).toEqual(['Custodians', '1 of 1 · +1 holding', false]);
    // Both causes the links cannot tell apart, and no duration: the custody can stay so for minutes (T008: 05:31 to 09:30).
    expect(c.facts.find((f) => f.label === 'Custodians')!.title).toBe(
      "More drones hold it than it has slots: a handover under way, the new custodian holding before the old one lets go (make-before-break); drones that claimed it in the same round, until each hears the other; or drones each holding their own track of the vehicle, which the ground station's picture joins into one. The summary above names the drones.",
    );
    expect(c.summary).toBe('Held by D11 and D39. Last measured 1.2 s ago, moving NE at 5 m/s.');
    expect(c.history).toEqual([]);
    // Three of one slot: two more, and the summary names all three.
    const three = trackCard({ origin: 27, seq: 1 }, { ...s, curr: { ...s.curr, links: new Float32Array([11, 27, 1, 0, 39, 27, 1, 0, 23, 27, 1, 0]) } }, session);
    expect(facts(three).find(([l]) => l === 'Custodians')).toEqual(['Custodians', '1 of 1 · +2 holding', false]);
    expect(three.summary).toBe('Held by D11, D39 and D23. Last measured 1.2 s ago, moving NE at 5 m/s.');
    // One custodian of one slot keeps the plain count and its own title.
    expect(card(2, 2).facts.find((f) => f.label === 'Custodians')!.title).toMatch(/^Drones holding it in custody/);
  });

  test('in Truth alone, the evaluator fact: the vehicle it holds, or none', () => {
    expect(card(2, 1).facts.some((f) => f.label === 'Evaluator')).toBe(false);
    const truth = card(2, 1, { lens: 'truth' });
    expect(truth.facts.length).toBe(9);
    expect(facts(truth).at(-1)).toEqual(['Evaluator', 'V1', false]);
    expect(facts(card(2, 2, { lens: 'truth' })).at(-1)).toEqual(['Evaluator', 'no vehicle', false]);
  });

  test('a track the picture no longer holds: named by the number the log last gave it, or its own identity, and nothing more', () => {
    const gone = card(9, 9);
    expect([gone.found, gone.name, gone.summary, gone.facts, gone.chips, gone.history]).toEqual([false, 'D9·#9', 'Not in the operator picture at the time shown.', [], [], null]);
    const s = { lens: 'picture' as const, viewDrone: null, viewResult: null, curr: { ...picture(), tracks: new Float32Array(0) }, events: log, coordFormat: 'mgrs' as const, info: null };
    expect(trackCard({ origin: 2, seq: 4 }, s, session).name).toBe('T010');
  });
});
