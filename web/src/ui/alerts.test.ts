import { describe, expect, test } from 'vitest';
import type { DropNeighbor, SimEvent, SimEventKind, TrackId } from '../transport/types';
import { type AlertView, alertLog, alertsAt, custodyAt, custodyOpenAt, custodySince, forEachLostMark, lostCrossed } from './alerts';

const T = { origin: 1, seq: 9 };
const ev = (tick: number, kind: SimEventKind): SimEvent => ({ tick, kind });
const short = (tick: number, number: number, held: number, slots = 2) => ev(tick, { CustodyShort: { track: T, number, held, slots } });
const met = (tick: number, number: number) => ev(tick, { CustodyMet: { track: T, number } });
const stale = (tick: number, number: number) => ev(tick, { TrackStale: { track: T, number } });
const fresh = (tick: number, number: number) => ev(tick, { TrackFresh: { track: T, number } });
const drop = (tick: number, number: number, neighbor: DropNeighbor | null = null) =>
  ev(tick, { TrackDropped: { track: T, number, last_measured: { e: 1270, n: 645, tick: tick - 300 }, neighbor } });
const renamed = (tick: number, number: number, retired: number | null) => ev(tick, { TrackRenamed: { old: T, new: { origin: 1, seq: 10 }, number, retired } });
const at = (events: SimEvent[], tick: number, acks: Map<string, number> = new Map(), duration = 12_000, own = false): AlertView =>
  alertsAt({ log: alertLog(events, 10), tick, duration, acks, place: (e, n) => `E ${e} N ${n}`, own });
const one = (v: AlertView) => [...v.active, ...v.earlier].map((e) => [e.name, e.message, e.state, e.counted]);

describe('the alert derivation (design §4.9; notes §3.2; ruling 6)', () => {
  test('an unheld track opens its entry 10 s after CustodyShort, unless custody returns first: the on-delay (F25)', () => {
    expect(at([short(100, 39, 0)], 199).active).toEqual([]);
    const v = at([short(100, 39, 0)], 200);
    expect(one(v)).toEqual([['T039', 'unheld for 0:10', 'active', true]]);
    expect([v.worst, v.count, v.active[0].level, v.active[0].onset, v.active[0].go]).toEqual(['attention', 1, 'attention', 200, { kind: 'number', number: 39 }]);
    expect(at([short(100, 39, 0), met(150, 39)], 300).active).toEqual([]);
  });

  test('custody below its slots is one entry through short and unheld; a fall to unheld re-annunciates it, unacknowledged (C5)', () => {
    const log = [short(100, 39, 1), short(250, 39, 0)];
    expect(one(at(log, 240))).toEqual([['T039', 'held by 1 of 2 for 0:14', 'active', true]]);
    const later = at(log, 260);
    expect([later.active[0].message, later.active[0].count, later.active[0].ackKey]).toEqual(['unheld for 0:01', 2, 'custody:39:100#2']);
    const acks = new Map([['custody:39:100#1', 200]]);
    expect([at(log, 240, acks).active[0].state, at(log, 240, acks).count]).toEqual(['acknowledged', 0]);
    expect([at(log, 260, acks).active[0].state, at(log, 260, acks).count]).toEqual(['active', 1]);
  });

  test("one duration rule: the words and the Tracks list's row count from when the current state began, the fall to unheld here (D8)", () => {
    const log = alertLog([short(100, 39, 1), short(250, 39, 0)], 10);
    // Short from 100, unheld from 250: at 260 both read 0:01 (`custodySince`), not 0:16 from the entry's start.
    expect([custodySince(custodyAt(log, 39, 240)!, 240), custodySince(custodyAt(log, 39, 260)!, 260)]).toEqual([
      { since: 100, held: 1, slots: 2 },
      { since: 250, held: 0, slots: 2 },
    ]);
  });

  test('a cleared entry stays under Active for 60 s; a return within 30 s reopens it, counted; a later one opens a new entry', () => {
    const cleared = [short(100, 39, 0), met(300, 39)];
    expect([at(cleared, 350).active[0].state, at(cleared, 350).active[0].at, at(cleared, 350).count]).toEqual(['cleared', 300, 0]);
    expect([at(cleared, 901).active.length, at(cleared, 901).earlier.length]).toEqual([0, 1]);
    const back = [...cleared, short(500, 39, 0)];
    expect([at(back, 510).active[0].count, at(back, 510).active[0].ackKey, at(back, 510).active[0].state]).toEqual([2, 'custody:39:100#2', 'active']);
    const anew = [...cleared, short(700, 39, 0)];
    expect(at(anew, 799).active.map((e) => e.state)).toEqual(['cleared']);
    expect(at(anew, 800).active.map((e) => e.key)).toEqual(['custody:39:700', 'custody:39:100']);
  });

  test('stale opens at TrackStale with no on-delay and clears at TrackFresh: one tick for every view (C6)', () => {
    expect(one(at([stale(100, 40)], 100))).toEqual([['T040', 'not measured for 0:10', 'active', true]]);
    expect(at([stale(100, 40)], 150).active[0].message).toBe('not measured for 0:15');
    expect(at([stale(100, 40), fresh(200, 40)], 210).active[0].state).toBe('cleared');
  });

  test('a drop ends its number’s entries; a lost track holds until acknowledged; a likely duplicate is info, never counted', () => {
    const log = [ev(90, { Custody: { drone: 37, track: T, from: null, number: 41 } }), short(100, 41, 0), drop(400, 41)];
    const v = at(log, 400);
    expect(v.active.map((e) => [e.cause, e.state, e.level])).toEqual([
      ['lost', 'active', 'alert'],
      ['custody', 'ended', 'attention'],
    ]);
    expect(v.active[0].message).toBe('lost: no measurement for 30 s · last measured E 1270 N 645 at T+00:10 · last held by D37');
    expect([v.worst, v.count, v.active[0].go]).toEqual(['alert', 1, { kind: 'point', e: 1270, n: 645 }]);
    const acked = at(log, 400, new Map([['lost:41:400#1', 400]]));
    expect([acked.count, acked.earlier.map((e) => [e.cause, e.state])]).toEqual([0, [['lost', 'acknowledged']]]);
    const dup = at([drop(400, 44, { number: 39, distance_m: 40.4 })], 400);
    expect(one(dup)).toEqual([['T044', 'dropped: likely duplicate of T039, 40 m away', 'active', false]]);
    expect([dup.worst, dup.active[0].go]).toEqual([null, { kind: 'number', number: 39 }]);
  });

  test('a rename keeps a number’s entries; a merge that retires it ends them', () => {
    expect(at([short(100, 39, 0), renamed(300, 39, null)], 310).active[0].state).toBe('active');
    expect(at([short(100, 44, 0), renamed(300, 39, 44)], 310).active[0].state).toBe('ended');
  });

  test('a rename then a drop in one step ends the old number’s entries too, though the engine logs no TrackDropped for it (Task 1 review n-1)', () => {
    // The engine logs the rename alone, its survivor numbered 0 since it left the picture in the same step, retiring
    // nothing; T039 ends there all the same, as its identity's number. A stale entry ends with it.
    const log = [ev(90, { TrackConfirmed: { track: T, number: 39 } }), short(100, 39, 0), stale(250, 39), renamed(300, 0, null)];
    expect(at(log, 310).active.map((e) => [e.key, e.state, e.at])).toEqual([
      ['stale:39:250', 'ended', 300],
      ['custody:39:100', 'ended', 300],
    ]);
    expect(at(log, 310).count).toBe(0);
    // A rename that keeps the number (re-adopted under the new identity) ends nothing, nor does the next rename of that
    // new identity: the number follows its identity.
    const kept = [ev(90, { TrackConfirmed: { track: T, number: 39 } }), short(100, 39, 0), renamed(300, 39, null), ev(400, { TrackRenamed: { old: { origin: 1, seq: 10 }, new: { origin: 2, seq: 3 }, number: 39, retired: null } })];
    expect(at(kept, 410).active.map((e) => e.state)).toEqual(['active']);
  });

  test('the queue is read at a tick: an event after it is not yet history, and an acknowledgment holds across a seek (Review Focus 1)', () => {
    const log = [drop(400, 41)];
    const acks = new Map([['lost:41:400#1', 400]]);
    expect(at(log, 399, acks).active).toEqual([]);
    expect(at(log, 500, acks).earlier[0].state).toBe('acknowledged');
    expect(at(log, 12_000, new Map(), 12_000).active.find((e) => e.cause === 'complete')?.message).toBe('the run is complete');
  });

  test('a guard is a one-off attention entry, under Active for 60 s', () => {
    const log = [ev(100, { ClearanceGuard: { drone: 12 } })];
    expect(one(at(log, 100))).toEqual([['D12', 'terrain clearance guard intervened', 'active', true]]);
    expect([at(log, 700).active.length, at(log, 700).count]).toEqual([0, 0]);
  });

  test('entries from outside the log (M2a, S7) follow the same acknowledgment and badge rules', () => {
    const extra = [{ key: 'silent:2:3480', level: 'attention' as const, onset: 3480, name: 'D2, D3', message: 'out of contact for 0:42 · 2 drones', go: null, holding: true }];
    const v = alertsAt({ log: alertLog([], 10), tick: 3600, duration: 12_000, acks: new Map(), place: () => '', extra });
    expect([v.count, v.active[0].cause, v.active[0].ackKey]).toEqual([1, 'external', 'silent:2:3480']);
  });

  test("the map's helpers agree with the queue at a tick", () => {
    const log = alertLog([short(100, 39, 1), met(400, 39), drop(500, 41)], 10);
    expect([custodyOpenAt(log, 39, 199), custodyOpenAt(log, 39, 200), custodyOpenAt(log, 39, 399), custodyOpenAt(log, 39, 400)]).toEqual([false, true, true, false]);
    const marks = (tick: number, acks = new Map<string, number>()) => {
      const out: number[] = [];
      forEachLostMark(log, tick, acks, 16, (ep) => out.push(ep.number));
      return out;
    };
    expect([marks(499), marks(500), marks(1099), marks(1100), marks(600, new Map([['lost:41:500#1', 500]]))]).toEqual([[], [41], [41], [], []]);
    expect([lostCrossed(log, 499, 500).length, lostCrossed(log, 500, 600).length]).toEqual([1, 0]);
  });

  test('the map takes at most `max` lost marks, the newest: the writer reserves that many, so the rings drawn after them always fit', () => {
    // Twenty losses one tick apart, numbers 41 to 60 at ticks 500 to 519.
    const log = alertLog(Array.from({ length: 20 }, (_, i) => drop(500 + i, 41 + i)), 10);
    const out: number[] = [];
    forEachLostMark(log, 519, new Map(), 16, (ep) => out.push(ep.number));
    // Newest first: 60 down to 45, sixteen of them.
    expect(out).toEqual(Array.from({ length: 16 }, (_, i) => 60 - i));
  });

  test('under View as no station number names an entry: tracks by the identity their events carry, a duplicate names no second track (the Lenses constraint)', () => {
    const log = [short(100, 39, 0), stale(150, 40), drop(400, 44, { number: 39, distance_m: 40.4 }), drop(410, 41)];
    const v = at(log, 410, new Map(), 12_000, true);
    // T is origin 1, seq 9: `D1·#9`. The queue keeps every entry, its count and its levels: no lens hides an alarm.
    expect(JSON.stringify(v)).not.toMatch(/\bT\d{3}\b/);
    expect(v.active.map((e) => [e.cause, e.name])).toEqual([
      ['lost', 'D1·#9'],
      ['duplicate', 'D1·#9'],
      ['custody', 'D1·#9'],
      ['stale', 'D1·#9'],
    ]);
    expect(v.active.find((e) => e.cause === 'duplicate')!.message).toBe('dropped: likely duplicate of another track, 40 m away');
    // The positive control: in the operator's names the same queue says T039, T040, T041 and T044.
    const picture = at(log, 410);
    expect([picture.count, picture.worst]).toEqual([v.count, v.worst]);
    expect(JSON.stringify(picture)).toMatch(/T039/);
  });
});

const id = (origin: number, seq: number): TrackId => ({ origin, seq });

/*
 * A custody world's real log, for contrast (Task 1 review n-3): Valley Watch, seed 1, its events for T008, T009 and T010
 * from 2,450 to 3,315 (Custody events aside), as the engine logs them. Custodians take a track as it is confirmed, so it
 * never enters unheld, and a later spell short of custody lasts a few ticks: T010's, the one-unheld scene's (2,596 to
 * 2,605), and T009's and T008's before the merge at 3,315. Over the whole run, all 29 of its spells end inside the
 * on-delay; the only entry the queue holds before the run's end is T010's staleness.
 */
const CUSTODY: SimEvent[] = [
  ev(2450, { TrackConfirmed: { track: id(1, 22), number: 10 } }),
  ev(2545, { TrackStale: { track: id(1, 22), number: 10 } }),
  ev(2596, { CustodyShort: { track: id(1, 22), number: 10, held: 0, slots: 1 } }),
  ev(2605, { CustodyMet: { track: id(1, 22), number: 10 } }),
  ev(2605, { TrackFresh: { track: id(1, 22), number: 10 } }),
  ev(2701, { TrackStale: { track: id(1, 22), number: 10 } }),
  ev(2713, { TrackFresh: { track: id(1, 22), number: 10 } }),
  ev(3306, { CustodyShort: { track: id(39, 60), number: 9, held: 0, slots: 1 } }),
  ev(3307, { CustodyShort: { track: id(27, 1), number: 8, held: 0, slots: 1 } }),
  ev(3307, { CustodyMet: { track: id(39, 60), number: 9 } }),
  ev(3310, { CustodyMet: { track: id(27, 1), number: 8 } }),
  ev(3313, { CustodyShort: { track: id(27, 1), number: 8, held: 0, slots: 1 } }),
  ev(3315, { TrackRenamed: { old: id(39, 60), new: id(27, 1), number: 8, retired: 9 } }),
  ev(3315, { CustodyMet: { track: id(27, 1), number: 8 } }),
];

describe("a custody world's real log: the on-delay keeps a track unheld only briefly from opening an entry (Task 1 review n-3)", () => {
  test('no custody spell opens an entry; the staleness opens at once, and reopens counted', () => {
    const log = alertLog(CUSTODY, 10);
    // Four spells short of custody, each over inside 10 s: never an entry, on no tick.
    expect(log.episodes.filter((e) => e.cause === 'custody').map((e) => [e.key, e.void])).toEqual([
      ['custody:10:2596', true],
      ['custody:9:3306', true],
      ['custody:8:3307', true],
      ['custody:8:3313', true],
    ]);
    for (let tick = 2450; tick <= 3400; tick++) expect([8, 9, 10].some((n) => custodyOpenAt(log, n, tick)), `tick ${tick}`).toBe(false);
    // At the one-unheld scene's tick, T010 is unheld 0.4 s: the queue names only its staleness.
    expect(one(at(CUSTODY, 2600))).toEqual([['T010', 'not measured for 0:15', 'active', true]]);
    // Stale again 9.6 s after it was measured: the same entry, reopened (×2), so acknowledged again.
    expect([at(CUSTODY, 2701).active[0].count, at(CUSTODY, 2701).active[0].ackKey]).toEqual([2, 'stale:10:2545#2']);
    expect([at(CUSTODY, 3400).count, at(CUSTODY, 3400).earlier.map((e) => `${e.name} ${e.state}`)]).toEqual([0, ['T010 cleared']]);
  });
});

/*
 * A patrol world's real log (Task 1 review n-3): Test Ridges, seed 1, the whole of it, as the engine logs it (positions
 * rounded to the meter: the queue reads them only as words). Patrol drones never take custody, so every track enters
 * unheld (`CustodyShort { held: 0 }` on the tick it is confirmed) and is never held: no `CustodyMet` in the log.
 */
const confirmed = (tick: number, track: TrackId, number: number) => ev(tick, { TrackConfirmed: { track, number } });
const enters = (tick: number, track: TrackId, number: number) => ev(tick, { CustodyShort: { track, number, held: 0, slots: 1 } });
const merged = (tick: number, old: TrackId, retired: number) => ev(tick, { TrackRenamed: { old, new: id(1, 1), number: 2, retired } });
const PATROL: SimEvent[] = [
  confirmed(5, id(1, 0), 1),
  confirmed(5, id(1, 1), 2),
  confirmed(5, id(1, 2), 3),
  confirmed(5, id(1, 3), 4),
  enters(5, id(1, 0), 1),
  enters(5, id(1, 1), 2),
  enters(5, id(1, 2), 3),
  enters(5, id(1, 3), 4),
  merged(342, id(1, 2), 3),
  confirmed(385, id(1, 20), 5),
  enters(385, id(1, 20), 5),
  ev(1049, { TrackStale: { track: id(1, 0), number: 1 } }),
  ev(1250, { TrackDropped: { track: id(1, 0), number: 1, last_measured: { e: 323, n: 302, tick: 952 }, neighbor: null } }),
  merged(1347, id(1, 20), 5),
  confirmed(1361, id(5, 4), 6),
  enters(1361, id(5, 4), 6),
  confirmed(1450, id(6, 28), 7),
  enters(1450, id(6, 28), 7),
  ev(4404, { TrackStale: { track: id(1, 1), number: 2 } }),
  merged(4504, id(6, 28), 7),
  ev(4504, { TrackFresh: { track: id(1, 1), number: 2 } }),
  ev(4712, { TrackStale: { track: id(1, 3), number: 4 } }),
  merged(4838, id(1, 3), 4),
  confirmed(4854, id(7, 52), 8),
  enters(4854, id(7, 52), 8),
  confirmed(4949, id(7, 54), 9),
  enters(4949, id(7, 54), 9),
];

describe("a patrol world's real log: tracks never held open their entries after the on-delay, by design (Task 1 review n-3)", () => {
  const read = (tick: number) => at(PATROL, tick, new Map(), 6000);

  test('nothing opens in the first 10 s; then one entry a track, unheld, until a merge or a drop ends its number', () => {
    expect(read(104).active).toEqual([]);
    expect(one(read(105))).toEqual(['T001', 'T002', 'T003', 'T004'].map((name) => [name, 'unheld for 0:10', 'active', true]));
    // The merge at 342 retires T003: its entry ends there, under Active for 60 s, uncounted.
    expect(read(342).active.filter((e) => e.state === 'ended').map((e) => e.name)).toEqual(['T003']);
    expect(read(342).count).toBe(3);
  });

  test('at the run’s end: the four live tracks unheld, the lost one unacknowledged, the rest ended or cleared; five counted', () => {
    const end = read(6000);
    expect(end.active.map((e) => [e.name, e.cause, e.state])).toEqual([
      ['Run', 'complete', 'active'],
      ['T009', 'custody', 'active'],
      ['T008', 'custody', 'active'],
      ['T006', 'custody', 'active'],
      ['T001', 'lost', 'active'],
      ['T002', 'custody', 'active'],
    ]);
    expect([end.count, end.worst]).toEqual([5, 'alert']);
    // Every other entry ended with its number (T003, T004, T005, T007 by merges; T001's custody and staleness by the drop),
    // or cleared (T002's staleness at 4504).
    expect(end.earlier.map((e) => `${e.name} ${e.cause} ${e.state}`).sort()).toEqual([
      'T001 custody ended',
      'T001 stale ended',
      'T002 stale cleared',
      'T003 custody ended',
      'T004 custody ended',
      'T004 stale ended',
      'T005 custody ended',
      'T007 custody ended',
    ]);
  });
});
