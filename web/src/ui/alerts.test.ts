import { readFileSync } from 'node:fs';
import { describe, expect, onTestFinished, test } from 'vitest';
import { useStore } from '../state/store';
import type { DropNeighbor, SessionInfo, SimEvent, SimEventKind, TerrainHeader } from '../transport/types';
import { type AlertView, type ExternalEntry, ackTick, alertLog, alertsAt, alertsNow, annunciations, custodyAt, custodyOpenAt, custodySince, forEachLostMark, lostCrossed } from './alerts';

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

  test('the on-delay is whole: custody back, or the number ended, on its onset tick never was an entry; a fall to unheld on that tick, or before it, is the first annunciation, not a second (review m-1, m-4)', () => {
    // `CustodyMet` exactly 10 s on: never unheld for 10 s, so never an entry, and nothing for a return to reopen.
    const back = [short(100, 39, 0), met(200, 39)];
    expect([at(back, 200).active, at(back, 260).active, alertLog(back, 10).episodes[0].void]).toEqual([[], [], true]);
    expect(at([...back, short(210, 39, 0)], 210).active).toEqual([]);
    expect(at([...back, short(210, 39, 0)], 310).active.map((e) => [e.key, e.count])).toEqual([['custody:39:210', 1]]);
    // Dropped on the onset tick: the loss alone.
    expect(at([short(100, 41, 0), drop(200, 41)], 200).active.map((e) => e.cause)).toEqual(['lost']);
    // A fall to unheld on the onset tick, or inside the on-delay: the entry opens unheld, once.
    for (const fall of [200, 150]) {
      const e = at([short(100, 39, 1), short(fall, 39, 0)], 200).active[0];
      expect([e.count, e.ackKey, e.message], `fall at ${fall}`).toEqual([1, 'custody:39:100@200', `unheld for ${fall === 200 ? '0:00' : '0:05'}`]);
    }
  });

  test('custody below its slots is one entry through short and unheld; a fall to unheld re-annunciates it, unacknowledged (C5)', () => {
    const log = [short(100, 39, 1), short(250, 39, 0)];
    expect(one(at(log, 240))).toEqual([['T039', 'held by 1 of 2 for 0:14', 'active', true]]);
    const later = at(log, 260);
    // The fall at 250 is its second annunciation: its own acknowledgment key, naming its tick.
    expect([later.active[0].message, later.active[0].count, later.active[0].ackKey, later.active[0].annunciated]).toEqual(['unheld for 0:01', 2, 'custody:39:100@250', 250]);
    const acks = new Map([['custody:39:100@200', 200]]);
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
    // Its words stop at the clear: unheld from 100 to 300.
    expect(at(cleared, 350).active[0].message).toBe('unheld for 0:20');
    const back = [...cleared, short(500, 39, 0)];
    expect([at(back, 510).active[0].count, at(back, 510).active[0].ackKey, at(back, 510).active[0].state]).toEqual([2, 'custody:39:100@500', 'active']);
    // Reopened, its words count from the reopen, not across the earlier span (D8).
    expect(at(back, 510).active[0].message).toBe('unheld for 0:01');
    // Read before the reopen, the reopen is not yet history: cleared, its first annunciation (review I-2, R13).
    expect([at(back, 450).active[0].state, at(back, 450).active[0].count, at(back, 450).active[0].ackKey, at(back, 450).active[0].message]).toEqual(['cleared', 1, 'custody:39:100@200', 'unheld for 0:20']);
    const anew = [...cleared, short(700, 39, 0)];
    expect(at(anew, 799).active.map((e) => e.state)).toEqual(['cleared']);
    expect(at(anew, 800).active.map((e) => e.key)).toEqual(['custody:39:700', 'custody:39:100']);
  });

  test('a stale track opens its entry 10 s after TrackStale, unless measured first: the on-delay custody has (F25; Task 14 ruling)', () => {
    // Measured again 9.9 s on: never an entry, on no tick.
    const brief = [stale(100, 40), fresh(199, 40)];
    expect([at(brief, 150).active, at(brief, 199).active, at(brief, 260).active, alertLog(brief, 10).episodes[0].void]).toEqual([[], [], [], true]);
    // Still stale 10 s on: an entry from 200, its first annunciation, its words counting from TrackStale (stale at 10 s).
    expect(at([stale(100, 40)], 199).active).toEqual([]);
    const v = at([stale(100, 40)], 200);
    expect(one(v)).toEqual([['T040', 'not measured for 0:20', 'active', true]]);
    expect([v.worst, v.count, v.active[0].onset, v.active[0].annunciated, v.active[0].ackKey, v.active[0].go]).toEqual(['attention', 1, 200, 200, 'stale:40:100@200', { kind: 'number', number: 40 }]);
    // Cleared at TrackFresh, its words stop at the clear (review m-3).
    const cleared = at([stale(100, 40), fresh(250, 40)], 260).active[0];
    expect([cleared.state, cleared.at, cleared.message, cleared.counted]).toEqual(['cleared', 250, 'not measured for 0:25', false]);
  });

  test('the on-delay is whole for staleness too: measured again, or the number ended, on its onset tick never was an entry, and a voided spell is nothing to reopen (review m-1)', () => {
    // Measured again exactly 10 s on: never stale for 10 s past its threshold, so never an entry.
    const back = [stale(100, 40), fresh(200, 40)];
    expect([at(back, 200).active, at(back, 260).active, alertLog(back, 10).episodes[0].void]).toEqual([[], [], true]);
    // Stale again a second later: a spell of its own, after its own on-delay.
    expect(at([...back, stale(210, 40)], 309).active).toEqual([]);
    expect(at([...back, stale(210, 40)], 310).active.map((e) => [e.key, e.count, e.annunciated])).toEqual([['stale:40:210', 1, 310]]);
    // A tick longer is an entry, for its one tick.
    const tick = [stale(100, 40), fresh(201, 40)];
    expect([200, 201].map((t) => at(tick, t).active.map((e) => [e.key, e.state, e.count]))).toEqual([[['stale:40:100', 'active', 1]], [['stale:40:100', 'cleared', 1]]]);
    // Dropped on the onset tick: the loss alone.
    expect(at([stale(100, 41), drop(200, 41)], 200).active.map((e) => e.cause)).toEqual(['lost']);
  });

  test('a stale entry reopens as a custody entry does: back within 30 s of its clearing, at once and counted, however briefly; later, a new entry after its own on-delay (REOPEN_S)', () => {
    const cleared = [stale(100, 40), fresh(300, 40)];
    const read = (events: SimEvent[], tick: number) => at(events, tick).active.map((e) => [e.key, e.count, e.state, e.ackKey]);
    // Back exactly 30 s after the clear: reopened at once, ×2, a new annunciation; its words count from the reopen.
    expect(read([...cleared, stale(600, 40)], 600)).toEqual([['stale:40:100', 2, 'active', 'stale:40:100@600']]);
    expect(at([...cleared, stale(600, 40)], 650).active[0].message).toBe('not measured for 0:15');
    // A tick later: a new entry, after its own on-delay.
    expect(read([...cleared, stale(601, 40)], 700)).toEqual([['stale:40:100', 1, 'cleared', 'stale:40:100@200']]);
    expect(read([...cleared, stale(601, 40)], 701)).toEqual([
      ['stale:40:601', 1, 'active', 'stale:40:601@701'],
      ['stale:40:100', 1, 'cleared', 'stale:40:100@200'],
    ]);
    // A reopen holds no on-delay: measured again half a second on, it was annunciated all the same.
    expect(read([...cleared, stale(400, 40), fresh(405, 40)], 410)).toEqual([['stale:40:100', 2, 'cleared', 'stale:40:100@400']]);
    // The ×2 acknowledged, the ×3 arrives unacknowledged and counted (I-1 for a third annunciation).
    const chain = [...cleared, stale(400, 40), fresh(450, 40), stale(500, 40)];
    const acks = new Map([['stale:40:100@400', 400]]);
    expect([at(chain, 420, acks).active[0].state, at(chain, 420, acks).count]).toEqual(['acknowledged', 0]);
    expect([at(chain, 500, acks).active[0].state, at(chain, 500, acks).active[0].count, at(chain, 500, acks).count]).toEqual(['active', 3, 1]);
  });

  test('one on-delay rule for custody and staleness: the same spells give the same episodes, onsets, voids and annunciations, at any rate (Task 14 ruling)', () => {
    // A spell of 9.9, 10 or 10.1 s, then another 29.9, 30 or 30.1 s after it ends, of 0.5 to 20 s.
    const shape = (events: SimEvent[], hz: number) => alertLog(events, hz).episodes.map((ep) => [ep.start, ep.onset, ep.void, ep.spans, annunciations(ep)]);
    for (const hz of [10, 20])
      for (const len of [99, 100, 101])
        for (const gap of [299, 300, 301])
          for (const len2 of [5, 99, 100, 101, 200]) {
            const [a, b, c, d] = [100, 100 + len, 100 + len + gap, 100 + len + gap + len2].map((t) => (t * hz) / 10);
            const custody = shape([short(a, 39, 0), met(b, 39), short(c, 39, 0), met(d, 39)], hz);
            const staleness = shape([stale(a, 39), fresh(b, 39), stale(c, 39), fresh(d, 39)], hz);
            expect(staleness, `${hz} Hz: ${len}, ${gap}, ${len2} ticks`).toEqual(custody);
          }
    // The on-delay is in seconds: 200 ticks at 20 Hz.
    expect([alertLog([stale(100, 40)], 10).episodes[0].onset, alertLog([stale(100, 40)], 20).episodes[0].onset]).toEqual([200, 300]);
    // So is the reopen window, 600 ticks at 20 Hz, inclusive (review m-1): stale from 200 to 600 (an entry from 400), back
    // exactly 30 s after the clearing, reopened; a tick later, a new episode.
    const reopens = (events: SimEvent[]) => alertLog(events, 20).episodes.map((ep) => [ep.key, ep.spans.length]);
    expect(reopens([stale(200, 40), fresh(600, 40), stale(1200, 40)])).toEqual([['stale:40:200', 2]]);
    expect(reopens([stale(200, 40), fresh(600, 40), stale(1201, 40)])).toEqual([
      ['stale:40:200', 1],
      ['stale:40:1201', 1],
    ]);
  });

  test('the reopen window is 30 s, inclusive; a cleared entry stays under Active 60 s, exclusive (REOPEN_S, KEEP_S; review m-2)', () => {
    const cleared = [short(100, 39, 0), met(300, 39)];
    const read = (events: SimEvent[], tick: number) => at(events, tick).active.map((e) => [e.key, e.count, e.state]);
    // Back exactly 30 s after the clear: reopened, ×2. A tick later: a new entry, after its own on-delay.
    expect(read([...cleared, short(600, 39, 0)], 600)).toEqual([['custody:39:100', 2, 'active']]);
    expect(read([...cleared, short(601, 39, 0)], 601)).toEqual([['custody:39:100', 1, 'cleared']]);
    expect(read([...cleared, short(601, 39, 0)], 701)).toEqual([
      ['custody:39:601', 1, 'active'],
      ['custody:39:100', 1, 'cleared'],
    ]);
    // Cleared at 300: under Active through 899, under Earlier from 900.
    expect([at(cleared, 899).active.length, at(cleared, 900).active.length, at(cleared, 900).earlier.length]).toEqual([1, 0, 1]);
  });

  test('the annunciation an entry shows is its latest by the tick read: onset, fall, reopen, fall again, each a new key (re-review m-1)', () => {
    // Short from 100 (open at 200), unheld at 250, met at 300, unheld again at 400 (a reopen), short at 450, unheld at 470.
    const log = [short(100, 39, 1), short(250, 39, 0), met(300, 39), short(400, 39, 0), short(450, 39, 1), short(470, 39, 0)];
    const read = (tick: number) => {
      const e = at(log, tick).active[0];
      return [tick, e.annunciated, e.count, e.state, e.ackKey];
    };
    expect([200, 249, 250, 350, 400, 469, 470].map(read)).toEqual([
      [200, 200, 1, 'active', 'custody:39:100@200'],
      [249, 200, 1, 'active', 'custody:39:100@200'],
      [250, 250, 2, 'active', 'custody:39:100@250'],
      [350, 250, 2, 'cleared', 'custody:39:100@250'],
      [400, 400, 3, 'active', 'custody:39:100@400'],
      [469, 400, 3, 'active', 'custody:39:100@400'],
      [470, 470, 4, 'active', 'custody:39:100@470'],
    ]);
  });

  test('a drop ends its number’s entries; a lost track holds until acknowledged; a likely duplicate is info, never counted', () => {
    const log = [ev(90, { Custody: { drone: 37, track: T, from: null, number: 41 } }), short(100, 41, 0), drop(400, 41)];
    const v = at(log, 400);
    expect(v.active.map((e) => [e.cause, e.state, e.level])).toEqual([
      ['lost', 'active', 'alert'],
      ['custody', 'ended', 'attention'],
    ]);
    expect(v.active[0].message).toBe('lost: no measurement for 30 s · last measured E 1270 N 645 at T+00:10 · last held by D37');
    // What its row shows of it (C7; Task 7 review m-5): the last measured position and time and the last custodian, the
    // whole sentence on its tooltip; every other entry shows its message.
    expect([v.active[0].lost, v.active[1].lost]).toEqual([{ place: 'E 1270 N 645', measured: 'T+00:10', holder: 'D37' }, null]);
    expect(at([drop(400, 42)], 400).active[0].lost).toEqual({ place: 'E 1270 N 645', measured: 'T+00:10', holder: null });
    expect([v.worst, v.count, v.active[0].go]).toEqual(['alert', 1, { kind: 'point', e: 1270, n: 645 }]);
    const acked = at(log, 400, new Map([['lost:41:400@400', 400]]));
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
    // nothing; T039 ends there all the same, as its identity's number. A stale entry (open from 250) ends with it.
    const log = [ev(90, { TrackConfirmed: { track: T, number: 39 } }), short(100, 39, 0), stale(150, 39), renamed(300, 0, null)];
    expect(at(log, 310).active.map((e) => [e.key, e.state, e.at])).toEqual([
      ['stale:39:150', 'ended', 300],
      ['custody:39:100', 'ended', 300],
    ]);
    expect(at(log, 310).count).toBe(0);
    // A rename that keeps the number (re-adopted under the new identity) ends nothing, nor does the next rename of that
    // new identity: the number follows its identity.
    const kept = [ev(90, { TrackConfirmed: { track: T, number: 39 } }), short(100, 39, 0), renamed(300, 39, null), ev(400, { TrackRenamed: { old: { origin: 1, seq: 10 }, new: { origin: 2, seq: 3 }, number: 39, retired: null } })];
    expect(at(kept, 410).active.map((e) => e.state)).toEqual(['active']);
    // The survivor holds the number from the rename on: its own rename then drop in one step ends it there (review m-5).
    const later = [...kept.slice(0, 3), ev(400, { TrackRenamed: { old: { origin: 1, seq: 10 }, new: { origin: 2, seq: 3 }, number: 0, retired: null } })];
    expect([at(later, 350).active.map((e) => e.state), at(later, 410).active.map((e) => [e.state, e.at])]).toEqual([['active'], [['ended', 400]]]);
  });

  test('the queue is read at a tick: an event after it is not yet history, and an acknowledgment holds across a seek (Review Focus 1)', () => {
    const log = [drop(400, 41)];
    const acks = new Map([['lost:41:400@400', 400]]);
    expect(at(log, 399, acks).active).toEqual([]);
    expect(at(log, 500, acks).earlier[0].state).toBe('acknowledged');
    expect(at(log, 12_000, new Map(), 12_000).active.find((e) => e.cause === 'complete')?.message).toBe('the run is complete');
  });

  test('a guard is a one-off attention entry, under Active for 60 s', () => {
    const log = [ev(100, { ClearanceGuard: { drone: 12 } })];
    expect(one(at(log, 100))).toEqual([['D12', 'terrain clearance guard intervened', 'active', true]]);
    // Under Active through 699; from 700 under Earlier, its `at` the end of its 60 s (review m-7).
    expect([at(log, 699).active.length, at(log, 699).count]).toEqual([1, 1]);
    expect([at(log, 700).active.length, at(log, 700).count, at(log, 700).earlier[0].state, at(log, 700).earlier[0].at]).toEqual([0, 0, 'cleared', 700]);
  });

  test('entries from outside the log (M2a, S7) follow the same acknowledgment and badge rules', () => {
    const extra = [{ key: 'silent:2:3480', level: 'attention' as const, onset: 3480, name: 'D2, D3', message: 'out of contact for 0:42 · 2 drones', go: null, holding: true }];
    const v = alertsAt({ log: alertLog([], 10), tick: 3600, duration: 12_000, acks: new Map(), place: () => '', extra });
    expect([v.count, v.active[0].cause, v.active[0].ackKey, v.active[0].annunciated, v.active[0].lost]).toEqual([1, 'external', 'silent:2:3480@3480', 3480, null]);
    // Acknowledged: kept while it holds, uncounted (review m-6).
    const acked = alertsAt({ log: alertLog([], 10), tick: 3600, duration: 12_000, acks: new Map([['silent:2:3480@3480', 3480]]), place: () => '', extra });
    expect([acked.count, acked.active[0].state, acked.active[0].counted]).toEqual([0, 'acknowledged', false]);
    // No longer holding: under Active, uncounted, for 60 s from its onset, then cleared under Earlier.
    const over = [{ ...extra[0], holding: false }];
    const recent = alertsAt({ log: alertLog([], 10), tick: 3600, duration: 12_000, acks: new Map(), place: () => '', extra: over });
    const old = alertsAt({ log: alertLog([], 10), tick: 4080, duration: 12_000, acks: new Map(), place: () => '', extra: over });
    expect([recent.count, recent.active[0].state, old.active.length, old.earlier[0].state]).toEqual([0, 'active', 0, 'cleared']);
  });

  test("an acknowledgment key names its annunciation's tick; one that names none is dropped by the next branch (`ackTick`)", () => {
    expect([ackTick('stale:10:2545@2701'), ackTick('silent:2:3480@3480'), ackTick('lost:41:400'), ackTick('lost:41:400@'), ackTick('x@1.5')]).toEqual([2701, 3480, Infinity, Infinity, Infinity]);
    // The tick follows the last `@`, so a key from outside the log may hold `@` itself (S7).
    expect([ackTick('a@b@5'), ackTick('comms:a@b:3480@3480'), ackTick('x@0'), ackTick('x@007')]).toEqual([5, 3480, 0, 7]);
    // Only an unsigned decimal integer names a tick: no space, sign, hex, exponent or fraction (re-review m-4).
    expect(['x@ ', 'x@  ', 'x@-5', 'x@+7', 'x@0x10', 'x@1e3', 'x@3480 ', 'x@ 3480', 'x@3.0'].map(ackTick)).toEqual(Array.from({ length: 9 }, () => Infinity));
  });

  test('the episodes are read afresh at another rate: the on-delay is in seconds (review m-7)', () => {
    const events = [short(100, 39, 0)];
    expect([alertLog(events, 10).episodes[0].onset, alertLog(events, 20).episodes[0].onset]).toEqual([200, 300]);
  });

  test("the map's helpers agree with the queue at a tick", () => {
    const log = alertLog([short(100, 39, 1), met(400, 39), drop(500, 41)], 10);
    expect([custodyOpenAt(log, 39, 199), custodyOpenAt(log, 39, 200), custodyOpenAt(log, 39, 399), custodyOpenAt(log, 39, 400)]).toEqual([false, true, true, false]);
    const marks = (tick: number, acks = new Map<string, number>()) => {
      const out: number[] = [];
      forEachLostMark(log, tick, acks, 16, (ep) => out.push(ep.number));
      return out;
    };
    expect([marks(499), marks(500), marks(1099), marks(1100), marks(600, new Map([['lost:41:500@500', 500]]))]).toEqual([[], [41], [41], [], []]);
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
    // T is origin 1, seq 9: `D1·#9`. The queue keeps every entry, its count and its levels: no lens hides an alarm. Newest
    // first: the staleness opens at 250, after its on-delay, the custody at 200.
    expect(JSON.stringify(v)).not.toMatch(/\bT\d{3}\b/);
    expect(v.active.map((e) => [e.cause, e.name])).toEqual([
      ['lost', 'D1·#9'],
      ['duplicate', 'D1·#9'],
      ['stale', 'D1·#9'],
      ['custody', 'D1·#9'],
    ]);
    expect(v.active.find((e) => e.cause === 'duplicate')!.message).toBe('dropped: likely duplicate of another track, 40 m away');
    // The positive control: in the operator's names the same queue says T039, T040, T041 and T044.
    const picture = at(log, 410);
    expect([picture.count, picture.worst]).toEqual([v.count, v.worst]);
    expect(JSON.stringify(picture)).toMatch(/T039/);
  });

  test('under View as an entry names its track by the identity its number has at the tick read: after a rename, the survivor (review m-9)', () => {
    const [a, b] = [{ origin: 1, seq: 1 }, { origin: 2, seq: 2 }];
    const log = [ev(10, { TrackConfirmed: { track: a, number: 3 } }), ev(20, { CustodyShort: { track: a, number: 3, held: 0, slots: 1 } }), ev(300, { TrackRenamed: { old: a, new: b, number: 3, retired: null } })];
    expect([at(log, 250, new Map(), 12_000, true).active[0].name, at(log, 310, new Map(), 12_000, true).active[0].name, at(log, 310).active[0].name]).toEqual(['D1·#1', 'D2·#2', 'T003']);
    // On the rename tick itself the rename is history: the survivor; a tick before, the old identity (re-review m-3).
    expect([at(log, 299, new Map(), 12_000, true).active[0].name, at(log, 300, new Map(), 12_000, true).active[0].name]).toEqual(['D1·#1', 'D2·#2']);
    // A rename within one origin, (1, 1) to (1, 2), as Test Ridges' merges are: the survivor's own sequence.
    const same = [...log.slice(0, 2), ev(300, { TrackRenamed: { old: a, new: { origin: 1, seq: 2 }, number: 3, retired: null } })];
    expect(at(same, 310, new Map(), 12_000, true).active[0].name).toBe('D1·#2');
  });
});

/** The real event logs `tools/fixtures/alert-logs.mjs` writes from the engine (`--check` says whether they are current). */
const LOGS = JSON.parse(readFileSync(new URL('./fixtures/alert-logs.json', import.meta.url), 'utf8')) as Record<'custody' | 'reopens' | 'onDelay' | 'heldAgain' | 'patrol', { events: SimEvent[] }>;

/*
 * A custody world's real log, for contrast (Task 1 review n-3): Valley Watch, seed 1, its events for T013, T014 and T016
 * from 2,200 to 3,315 (Custody events aside), as the engine logs them. Custodians take a track as it is confirmed, so it
 * enters unheld for a tick at most (T016 at 2,450, until the station hears its custodian's heartbeat), and a later spell
 * short of custody lasts a few ticks: T013's, from 3,311 to 3,315. Over the whole run, all 35 of its spells under the
 * station's links end inside the on-delay, the longest 0.6 s. So do its two stale spells, T014's (0.1 s) and T016's
 * (2.1 s).
 */
const CUSTODY: SimEvent[] = LOGS.custody.events;

describe("a custody world's real log: the on-delay keeps a track unheld or stale only briefly from opening an entry (Task 1 review n-3; Task 14 ruling)", () => {
  test('no spell opens an entry: each short of custody or stale is over inside 10 s, and the queue holds nothing on any tick', () => {
    const log = alertLog(CUSTODY, 10);
    // Two spells short of custody and two stale ones, each over inside 10 s: never an entry.
    expect(log.episodes.map((e) => [e.key, e.void])).toEqual([
      ['stale:14:2346', true],
      ['custody:16:2450', true],
      ['stale:16:2609', true],
      ['custody:13:3311', true],
    ]);
    for (let tick = 2200; tick <= 3400; tick++) expect([13, 14, 16].some((n) => custodyOpenAt(log, n, tick)), `tick ${tick}`).toBe(false);
    // While T016 is stale, from 2,609 to 2,630, and T013 unheld, from 3,311 to 3,315, the queue names nothing, there or on
    // any tick from 2,200 to 3,400.
    for (let tick = 2200; tick <= 3400; tick++) {
      const v = at(CUSTODY, tick);
      expect([v.active.length, v.earlier.length, v.count], `tick ${tick}`).toEqual([0, 0, 0]);
    }
  });
});

/*
 * A chattering staleness, from the real log (re-review m-1): Valley Watch, seed 5, T009's events from its confirmation at
 * 1,779 to 2,348 (Custody events aside). It goes stale at 1,923, 2,083 and 2,192, each within 30 s of the measurement
 * before. Before staleness took the on-delay, that was one entry annunciated three times; now the first two spells (0.6 and
 * 1.4 s) are over inside it, and only the third, stale until 2,348, opens: a voided spell is nothing to reopen. Of its
 * custody spells under the station's links the first three never open; the last, from 2,247 to 2,348, lasts one tick
 * longer than the on-delay and is an entry for that tick. A spell of the on-delay exactly is `ON_DELAY`'s, below.
 */
const REOPENS: SimEvent[] = LOGS.reopens.events;

describe("a chattering staleness, from the real log: spells inside the on-delay never open, nor reopen one another; one that holds opens 10 s on (re-review m-1; Task 14 ruling)", () => {
  const stale = (tick: number, acks = new Map<string, number>()) => at(REOPENS, tick, acks).active.find((e) => e.cause === 'stale');

  test('each spell is its own episode; the third alone opens, at 2,292, and clears at 2,348', () => {
    expect(alertLog(REOPENS, 10).episodes.filter((e) => e.cause === 'stale').map((e) => [e.key, e.void, e.onset])).toEqual([
      ['stale:9:1923', true, 2023],
      ['stale:9:2083', true, 2183],
      ['stale:9:2192', false, 2292],
    ]);
    // The ticks its entry once reopened on hold nothing now; the third spell is unannunciated until 10 s on.
    expect([1923, 2083, 2192, 2291].map((t) => [t, stale(t)])).toEqual([1923, 2083, 2192, 2291].map((t) => [t, undefined]));
    expect([2292, 2347, 2348].map((t) => [t, stale(t)?.ackKey, stale(t)?.count, stale(t)?.state, stale(t)?.message])).toEqual([
      [2292, 'stale:9:2192@2292', 1, 'active', 'not measured for 0:20'],
      [2347, 'stale:9:2192@2292', 1, 'active', 'not measured for 0:25'],
      [2348, 'stale:9:2192@2292', 1, 'cleared', 'not measured for 0:25'],
    ]);
  });

  test("an acknowledgment names its annunciation, 10 s after the condition began: a branch inside the on-delay drops it, so a new future's entry annunciates unacknowledged (review I-1)", () => {
    onTestFinished(() => useStore.setState({ acks: new Map(), events: [], pending: [], horizon: 0 }));
    // T009's real events: stale at 2,192, its entry open from 2,292, measured again at 2,348.
    const e = stale(2330)!;
    expect([e.key, e.count, e.state, e.ackKey, e.annunciated]).toEqual(['stale:9:2192', 1, 'active', 'stale:9:2192@2292', 2292]);
    useStore.setState({ acks: new Map(), events: REOPENS, pending: [] });
    // As the queue's row acknowledges it: the key alone, which names the annunciation's tick.
    useStore.getState().ackAlert(e.ackKey);
    expect([...useStore.getState().acks]).toEqual([['stale:9:2192@2292', 2292]]);
    expect(stale(2330, new Map(useStore.getState().acks))!.state).toBe('acknowledged');
    // A branch after the onset keeps it: the same event in every future from there.
    useStore.getState().resetEvents(REOPENS.filter((x) => x.tick <= 2310), 2310);
    expect(stale(2330, new Map(useStore.getState().acks))!.state).toBe('acknowledged');
    // A seek back to 2,240 and an input there: stale since 2,192, but not yet an entry. The branch discards the annunciation
    // acknowledged, though the episode's key names an older tick, its start.
    const past = REOPENS.filter((x) => x.tick <= 2240);
    useStore.getState().resetEvents(past, 2240);
    // The new future holds the staleness to 2,292: the same key, `stale:9:2192@2292`, for an annunciation the operator never
    // saw. Only the branch rule tells them apart (re-review m-5).
    const v = at(past, 2330, new Map(useStore.getState().acks));
    expect([v.active[0].ackKey, v.active[0].count, v.active[0].state, v.active[0].counted, v.count]).toEqual(['stale:9:2192@2292', 1, 'active', true, 1]);
  });

  test('its first three custody spells are void; the last, one tick longer than the on-delay, is an entry for that tick', () => {
    const custody = (tick: number) => at(REOPENS, tick).active.filter((e) => e.cause === 'custody').map((e) => [e.key, e.state, e.annunciated]);
    expect([custody(2247), custody(2346), custody(2347), custody(2348)]).toEqual([[], [], [['custody:9:2247', 'active', 2347]], [['custody:9:2247', 'cleared', 2347]]]);
    const episodes = alertLog(REOPENS, 10).episodes.filter((e) => e.cause === 'custody');
    expect(episodes.map((e) => [e.key, e.void])).toEqual([
      ['custody:9:1779', true],
      ['custody:9:1927', true],
      ['custody:9:2097', true],
      ['custody:9:2247', false],
    ]);
    // 101 ticks: its onset is the tick before it clears.
    const last = episodes[episodes.length - 1];
    expect([last.onset, last.spans]).toEqual([2347, [[2247, 2348]]]);
  });
});

/*
 * A spell of the on-delay exactly, from the real log: Valley Watch, seed 3, T012's events from its confirmation at 4,023 to
 * 4,360 (Custody events aside). Unheld at the station from 4,260, it is held again at 4,360, the tick a merge retires T013
 * into it and it is measured again: 100 ticks, the boundary on a real log. Its staleness, from 4,199, holds past the
 * on-delay: an entry from 4,299, cleared on that same tick, 4,360.
 */
const ON_DELAY: SimEvent[] = LOGS.onDelay.events;

describe('a spell of the on-delay exactly, from the real log: one cleared on its onset tick never opens (Task 14 ruling)', () => {
  test('every custody spell is void, the last at exactly the on-delay; the staleness beside it, 6.1 s longer, opens', () => {
    const of = (cause: string, tick: number) => at(ON_DELAY, tick).active.filter((e) => e.cause === cause).map((e) => [e.key, e.state, e.annunciated]);
    expect([of('custody', 4260), of('custody', 4359), of('custody', 4360)]).toEqual([[], [], []]);
    const episodes = alertLog(ON_DELAY, 10).episodes.filter((e) => e.cause === 'custody');
    expect(episodes.map((e) => [e.key, e.void])).toEqual([
      ['custody:12:4023', true],
      ['custody:12:4083', true],
      ['custody:12:4260', true],
    ]);
    // 100 ticks, the on-delay exactly: its onset is the tick it clears, and a span is half-open, [on, off).
    const last = episodes[episodes.length - 1];
    expect([last.onset, last.spans]).toEqual([4360, [[4260, 4360]]]);
    // The positive control, on the same ticks: stale from 4,199, an entry from 4,299 until the same clearing.
    expect([of('stale', 4298), of('stale', 4299), of('stale', 4359), of('stale', 4360)]).toEqual([
      [],
      [['stale:12:4199', 'active', 4299]],
      [['stale:12:4199', 'active', 4299]],
      [['stale:12:4199', 'cleared', 4299]],
    ]);
  });
});

/*
 * A custody entry real events open and clear (M2a Task 5, the controller's ruling): Valley Watch, seed 37, T013's events
 * from its confirmation at 4,310 to 4,796 (Custody events aside). Unheld at the station from its confirmation, it holds past
 * the on-delay, so its entry annunciates at 4,410, and it is held at 4,570. It is unheld again from 4,691 to 4,700 and from
 * 4,795 to 4,796, each within 30 s of the clearing before, so each reopens the entry at once. Its two stale spells, from
 * 4,666 and from 4,786, are over inside the on-delay.
 */
const HELD_AGAIN: SimEvent[] = LOGS.heldAgain.events;

describe('a custody entry from the real log: a spell that outlasts the on-delay opens 10 s on and clears when held again (M2a Task 5)', () => {
  test('the spell from 4,310 opens at 4,410 and is cleared at 4,570; the shorter stale spells never open', () => {
    const custody = (tick: number) => at(HELD_AGAIN, tick).active.filter((e) => e.cause === 'custody').map((e) => [e.key, e.state, e.annunciated]);
    expect([custody(4409), custody(4410), custody(4569), custody(4570)]).toEqual([
      [],
      [['custody:13:4310', 'active', 4410]],
      [['custody:13:4310', 'active', 4410]],
      [['custody:13:4310', 'cleared', 4410]],
    ]);
    expect(alertLog(HELD_AGAIN, 10).episodes.map((e) => [e.key, e.void, e.onset, e.spans])).toEqual([
      ['custody:13:4310', false, 4410, [[4310, 4570], [4691, 4700], [4795, 4796]]],
      ['stale:13:4666', true, 4766, [[4666, 4691]]],
      ['stale:13:4786', true, 4886, [[4786, 4795]]],
    ]);
  });

  test('unheld again within 30 s of its clearing, the same entry reopens at once, counted, on the tick it falls', () => {
    const entry = (tick: number) => at(HELD_AGAIN, tick).active.filter((e) => e.cause === 'custody').map((e) => [e.key, e.state, e.annunciated, e.count]);
    expect([entry(4690), entry(4691), entry(4700), entry(4795), entry(4796)]).toEqual([
      [['custody:13:4310', 'cleared', 4410, 1]],
      [['custody:13:4310', 'active', 4691, 2]],
      [['custody:13:4310', 'cleared', 4691, 2]],
      [['custody:13:4310', 'active', 4795, 3]],
      [['custody:13:4310', 'cleared', 4795, 3]],
    ]);
  });
});

/*
 * A patrol world's real log (Task 1 review n-3): Test Ridges, seed 1, the whole of it, as the engine logs it. Patrol drones
 * never take custody, so every track enters unheld (`CustodyShort { held: 0 }` on the tick it is confirmed) and is never
 * held: no `CustodyMet` in the log.
 */
const PATROL: SimEvent[] = LOGS.patrol.events;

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
    // Every other entry ended with its number (T003, T004, T005, T007 by merges; T001's custody and staleness by the drop).
    // T002's staleness, measured again exactly 10 s on (4,404 to 4,504), was never an entry: the on-delay is whole.
    expect(alertLog(PATROL, 10).episodes.filter((e) => e.cause === 'stale').map((e) => [e.key, e.void, e.onset])).toEqual([
      ['stale:1:1049', false, 1149],
      ['stale:2:4404', true, 4504],
      ['stale:4:4712', false, 4812],
    ]);
    expect(end.earlier.map((e) => `${e.name} ${e.cause} ${e.state}`).sort()).toEqual([
      'T001 custody ended',
      'T001 stale ended',
      'T003 custody ended',
      'T004 custody ended',
      'T004 stale ended',
      'T005 custody ended',
      'T007 custody ended',
    ]);
  });
});

describe("the queue now: `alertsNow` reads the log at the landed tick, in the operator's coordinates and the lens (notes §3.2; review I-2)", () => {
  const header = JSON.parse(readFileSync(new URL('../../../scenarios/tiles/valley-of-fire/tile.json', import.meta.url), 'utf8')) as TerrainHeader;
  const session = { tickHz: 10, durationTicks: 12_000, terrain: { header } } as unknown as SessionInfo;
  // A loss at 400, and another at 500 that the look-ahead has simulated past the landed tick.
  const events = [drop(400, 41), drop(500, 42)];
  const base = { events, landed: 400, acks: new Map<string, number>(), coordFormat: 'mgrs' as const, session, lens: 'picture' as const };

  test("the landed tick, never the log's head: an event after it is not yet history", () => {
    expect(alertsNow({ ...base, landed: 399 }).active).toEqual([]);
    expect(alertsNow(base).active.map((e) => [e.name, e.state])).toEqual([['T041', 'active']]);
    expect(alertsNow({ ...base, landed: null }).active).toEqual([]);
  });

  test('one reading per change: the same inputs give the same view; an acknowledgment or the coordinates give a new one', () => {
    const view = alertsNow(base);
    expect(alertsNow({ ...base })).toBe(view);
    const acked = alertsNow({ ...base, acks: new Map([['lost:41:400@400', 400]]) });
    expect([acked.count, acked.earlier.map((e) => [e.name, e.state])]).toEqual([0, [['T041', 'acknowledged']]]);
    // The place in the operator's coordinates: MGRS, then latitude and longitude.
    expect(alertsNow(base).active[0].message).toMatch(/^lost: no measurement for 30 s · last measured 11S [A-Z]{2} \d{4} \d{4} at T\+00:10$/);
    expect(alertsNow({ ...base, coordFormat: 'latlon' }).active[0].message).toMatch(/last measured [\d.]+° N [\d.]+° W at T\+00:10$/);
    // Its row's facts in the same coordinates, latitude and longitude to four places with both hemispheres, the message
    // keeping the full form (Task 8 review m-3).
    expect(alertsNow(base).active[0].lost?.place).toMatch(/^11S [A-Z]{2} \d{4} \d{4}$/);
    expect(alertsNow({ ...base, coordFormat: 'latlon' }).active[0].lost?.place).toMatch(/^\d{1,2}\.\d{4}°N \d{1,3}\.\d{4}°W$/);
  });

  test('each input of its memo, changed alone, reads the queue afresh, whatever was read before (re-review m-2)', () => {
    type Now = Parameters<typeof alertsNow>[0];
    const names = (v: AlertView) => v.active.map((e) => e.name);
    /** The Picture view of `base`, then the one with `patch` alone changed (or `extra` alone given). */
    const afresh = (patch: Partial<Now>, extra?: readonly ExternalEntry[]) => {
      const before = alertsNow(base);
      expect(names(before)).toEqual(['T041']);
      const after = alertsNow({ ...base, ...patch }, extra);
      expect(after).not.toBe(before);
      return after;
    };
    // Paused, View as changes the lens alone: no station number may come back from the memo.
    expect(names(afresh({ lens: 'view' }))).toEqual(['D1·#9']);
    expect(names(afresh({ landed: 399 }))).toEqual([]);
    // A new log at the same landed tick (a branch's, or another loss logged at it).
    expect(names(afresh({ events: [drop(400, 41), drop(400, 43)] }))).toEqual(['T041', 'T043']);
    expect(names(afresh({ session: null }))).toEqual([]);
    expect(afresh({ acks: new Map([['lost:41:400@400', 400]]) }).count).toBe(0);
    expect(afresh({ coordFormat: 'latlon' }).active[0].message).toMatch(/° N /);
    // M2a's entries from outside the log (S7).
    const extra = [{ key: 'silent:2:390', level: 'attention' as const, onset: 390, name: 'D2, D3', message: 'out of contact for 0:01 · 2 drones', go: null, holding: true }];
    expect(names(afresh({}, extra))).toEqual(['T041', 'D2, D3']);
  });

  test('under View as the same entries and count, named by identity: no station number (the Lenses constraint)', () => {
    expect(alertsNow(base).active[0].name).toBe('T041');
    const view = alertsNow({ ...base, lens: 'view' });
    expect([view.count, view.active.map((e) => e.name)]).toEqual([1, ['D1·#9']]);
    expect(JSON.stringify(view)).not.toMatch(/\bT\d{3}\b/);
  });

  test('no session, no queue', () => {
    expect(alertsNow({ ...base, session: null })).toEqual({ active: [], earlier: [], worst: null, count: 0 });
  });
});
