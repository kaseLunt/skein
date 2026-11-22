import { readFileSync } from 'node:fs';
import { describe, expect, onTestFinished, test } from 'vitest';
import { type SkeinState, useStore } from '../state/store';
import type { Frame } from '../transport/frame';
import type { SimEvent } from '../transport/types';
import { type AlertView, type ExternalEntry, alertLog, alertsAt } from './alerts';
import { attentionKeys, attentionNote } from './AlertsPanel';
import { REGAIN_BATCH_S, jammingEntries, commsEntries, commsExtra, dronesName } from './commsAlerts';

describe("the alert queue's comms rows (design §4.9; notes §3.2)", () => {
  test('one attention row per group silent 30 s or more, from 30 s after its newest heartbeat; one back-in-contact row per batch', () => {
    // Drone 1 heard; drones 2 and 3 a group (newest heartbeat 42 s old); drone 4 alone, 12 s.
    const contact = new Float32Array([1, 0, 3, -1, -1, 1, 0, 0, 2, 1, 3, -1, -1, 1, 2, 0, 3, 1, 2, -1, -1, 0, 2, 0, 4, 1, 2, -1, -1, 0, 4, 0]);
    const fleet = new Float32Array([1, 0, 0, 300, 0.2, 2, 100, 100, 300, 61, 3, 300, 200, 300, 42, 4, 900, 900, 300, 12]);
    const events: SimEvent[] = [
      { tick: 3000, kind: { ContactRegained: { drone: 7, last: 2000 } } },
      { tick: 3010, kind: { ContactRegained: { drone: 8, last: 2001 } } },
      { tick: 3200, kind: { ContactRegained: { drone: 9, last: 3100 } } },
    ];
    const rows = commsEntries(events, contact, fleet, 3600, 10);
    expect(rows.map((r) => [r.level, r.name, r.onset, r.message, r.holding])).toEqual([
      ['attention', 'D2, D3', 3480, 'out of contact for 0:42 · 2 drones', true],
      ['info', 'D7, D8', 3000, 'back in contact after 1:40', false],
    ]);
    // Keyed by its anchor, the member with the newest heartbeat (D3), and its onset (Task 12 review I-1).
    expect(rows[0].key).toBe('silent:3:3480');
    // Go to frames the group by M1.5c's one box rule (`boxOf`); drones with no row in the landed frame, by the first.
    expect(rows[0].go).toEqual({ kind: 'box', e0: 100, n0: 100, e1: 300, n1: 200 });
    expect([rows[1].key, rows[1].go]).toEqual(['regained:7:3000', { kind: 'drone', id: 7 }]);
    // An event past the landed tick is not yet history.
    expect(commsEntries(events, contact, fleet, 2999, 10).filter((r) => r.level === 'info')).toEqual([]);
  });

  test("a lone drone's row goes to its point, never a box of no size; no Go to is ever an infinite box", () => {
    const contact = new Float32Array([4, 1, 2, -1, -1, 0, 4, 0]);
    const fleet = new Float32Array([4, 900, 900, 300, 31]);
    const [row] = commsEntries([], contact, fleet, 3600, 10);
    expect([row.name, row.go]).toEqual(['D4', { kind: 'point', e: 900, n: 900 }]);
  });

  test('a run of three or more ids is a range, with an ASCII hyphen (Plex Mono, which sets the name, draws no en dash)', () => {
    expect([dronesName([36, 37, 38, 39]), dronesName([7, 9]), dronesName([2, 3])]).toEqual(['D36-D39', 'D7, D9', 'D2, D3']);
  });

  test("M1.5c's queue takes them as entries from outside the log (S7): the attention row counted, the info row not; acknowledged by key@onset", () => {
    onTestFinished(() => useStore.setState({ acks: new Map(), events: [], pending: [], horizon: 0 }));
    const contact = new Float32Array([2, 1, 3, -1, -1, 1, 2, 0, 3, 1, 2, -1, -1, 0, 2, 0]);
    const fleet = new Float32Array([2, 100, 100, 300, 61, 3, 300, 200, 300, 42]);
    // The regain 70 s before the landed tick, clear of the queue's 60 s keep (`KEEP_S`) on either side of its comparison.
    const extra = commsEntries([{ tick: 2900, kind: { ContactRegained: { drone: 7, last: 2000 } } }], contact, fleet, 3600, 10);
    const at = (acks: ReadonlyMap<string, number>) => alertsAt({ log: alertLog([], 10), tick: 3600, duration: 12_000, acks, place: () => '', extra });
    const v = at(new Map());
    expect([v.count, v.worst, v.active.map((e) => [e.cause, e.level, e.counted])]).toEqual([1, 'attention', [['external', 'attention', true]]]);
    // An entry from outside the log annunciates once, at its onset: its acknowledgment key is `key@onset`, which the row's
    // Acknowledge passes to the store's `ackAlert` alone, and which names its own tick for a branch's rule (M1.5c Task 6).
    const row = v.active[0];
    expect([row.key, row.ackKey, row.annunciated]).toEqual(['silent:3:3480', 'silent:3:3480@3480', 3480]);
    useStore.getState().ackAlert(row.ackKey);
    expect([...useStore.getState().acks]).toEqual([['silent:3:3480@3480', 3480]]);
    const acked = at(useStore.getState().acks);
    expect([acked.count, acked.worst, acked.active[0].state]).toEqual([0, null, 'acknowledged']);
    // A branch before the onset drops it: that future may open another group there.
    useStore.getState().resetEvents([], 3400);
    expect(useStore.getState().acks.size).toBe(0);
  });

  test("the rows now (`commsExtra`) are the landed frame's at the landed tick, one array until what they read changes, and none before a frame lands", () => {
    const contact = new Float32Array([2, 1, 3, -1, -1, 1, 2, 0, 3, 1, 2, -1, -1, 0, 2, 0]);
    const fleet = new Float32Array([2, 100, 100, 300, 61, 3, 300, 200, 300, 42]);
    const events: SimEvent[] = [{ tick: 3000, kind: { ContactRegained: { drone: 7, last: 2000 } } }];
    const landedFrame = { tick: 3590, contact, fleet } as unknown as Frame;
    const session = { tickHz: 10 } as unknown as SkeinState['session'];
    const s = { events, landedFrame, landed: 3600, session };
    const rows = commsExtra(s);
    // At the store's landed tick, which the frame's own tick stands for only when none has landed.
    expect(rows).toEqual(commsEntries(events, contact, fleet, 3600, 10));
    expect(commsExtra({ ...s, landed: null }).map((r) => r.onset)).toEqual([3470, 3000]);
    // The same array for the same reading, so `alertsNow`'s identity check on `extra` holds for the bell and the panel alike.
    expect(commsExtra({ ...s, landed: 3600 })).toBe(commsExtra({ ...s, landed: 3600 }));
    const again = commsExtra(s);
    expect(commsExtra(s)).toBe(again);
    // A new log, a new landed frame or a new session is read anew: each is in the memo's key (Task 12 review m-2).
    expect(commsExtra({ ...s, events: [...events] })).not.toBe(again);
    const read = commsExtra(s);
    expect(commsExtra({ ...s, landedFrame: { ...landedFrame } })).not.toBe(read);
    const reread = commsExtra(s);
    expect(commsExtra({ ...s, session: { tickHz: 10 } as unknown as SkeinState['session'] })).not.toBe(reread);
    // No frame landed, or no session: no rows.
    expect([commsExtra({ ...s, landedFrame: null }), commsExtra({ ...s, session: null })]).toEqual([[], []]);
  });

  test("the bell, the rail and the panel read one queue with the comms rows (S7): the badge's sample and the panel's reading both through `queueNow`, so the badge never counts a row the panel does not list", () => {
    const source = readFileSync(new URL('./AlertsPanel.tsx', import.meta.url), 'utf8');
    const body = (name: string) => {
      const from = source.indexOf(name);
      return source.slice(from, source.indexOf('\n}', from));
    };
    expect(source).toMatch(/const queueNow = \(s: SkeinState\): AlertView => alertsNow\(s, commsExtra\(s\)\);/);
    for (const name of ['function sampleBadge(', 'const readPanel = ']) {
      expect(body(name), name).toMatch(/\bqueueNow\(s\)/);
      expect(body(name), name).not.toMatch(/\balertsNow\(/);
    }
    // `alertsNow` is called once in the file, by `queueNow`.
    expect(source.match(/\balertsNow\(/g)).toHaveLength(1);
  });
});

/**
 * A landed frame's CONTACT and FLEET from rows `[id, group, age]`, ascending by id as the engine writes them: group 0 is a
 * drone the station hears, any other its display group's label; each drone at (100·id, 100·id).
 */
function frameOf(rows: [id: number, group: number, age: number][]): { contact: Float32Array; fleet: Float32Array } {
  return {
    contact: new Float32Array(rows.flatMap(([id, group]) => [id, group === 0 ? 0 : 1, 2, -1, -1, 0, group, 0])),
    fleet: new Float32Array(rows.flatMap(([id, , age]) => [id, 100 * id, 100 * id, 300, age])),
  };
}

/** The comms rows at `tick` from rows `[id, group, age]` and the log `events`, at 10 Hz. */
const entriesAt = (tick: number, rows: [number, number, number][], events: SimEvent[] = []) => {
  const f = frameOf(rows);
  return commsEntries(events, f.contact, f.fleet, tick, 10);
};

/** M1.5c's queue at `tick` with only these rows from outside the log. */
const queueAt = (extra: readonly ExternalEntry[], tick: number, acks: ReadonlyMap<string, number> = new Map()): AlertView =>
  alertsAt({ log: alertLog([], 10), tick, duration: 12_000, acks, place: () => '', extra });

/** An acknowledgment of `key@onset`, as the store's `ackAlert` keeps it. */
const acked = (...ackKeys: string[]) => new Map(ackKeys.map((k) => [k, Number(k.slice(k.lastIndexOf('@') + 1))]));

const regained = (tick: number, drone: number, last: number): SimEvent => ({ tick, kind: { ContactRegained: { drone, last } } });

describe("the comms rows' keys hold while their condition does (design §4.9: kept while it holds, repeats merged into one open entry, C8's one pulse; Task 12 review I-1)", () => {
  test('a group keeps its key and its acknowledgment when its label changes: the anchor is the member with the newest heartbeat', () => {
    // D2 (50 s) and D3 (42 s) in group 2; then D2 heard, and D3 alone, the station's group 3.
    const at3600 = entriesAt(3600, [[2, 2, 50], [3, 2, 42]]);
    const at3610 = entriesAt(3610, [[2, 0, 0.1], [3, 3, 43]]);
    expect([at3600.map((r) => r.key), at3610.map((r) => r.key)]).toEqual([['silent:3:3480'], ['silent:3:3480']]);
    const v3600 = queueAt(at3600, 3600);
    const v3610 = queueAt(at3610, 3610, acked('silent:3:3480@3480'));
    expect([v3610.count, v3610.worst, v3610.active[0].state]).toEqual([0, null, 'acknowledged']);
    // One annunciation: nothing new to say, acknowledged or not.
    expect([attentionNote(v3610, attentionKeys(v3600)), attentionNote(queueAt(at3610, 3610), attentionKeys(v3600))]).toEqual([null, null]);
  });

  test('a tie for the newest heartbeat goes to the lower id', () => {
    expect(entriesAt(3600, [[4, 4, 42], [5, 4, 42]]).map((r) => r.key)).toEqual(['silent:4:3480']);
    expect(entriesAt(3600, [[4, 9, 42], [5, 9, 42], [6, 9, 50]]).map((r) => r.key)).toEqual(['silent:4:3480']);
  });

  test("a split keeps the anchor's row and its acknowledgment; a fragment without the anchor opens a row of its own (limit (c): no lineage in the landed frame)", () => {
    // The chain D2 (60 s), D3 (55 s), D4 (42 s): one group, its anchor D4.
    expect(entriesAt(3600, [[2, 2, 60], [3, 2, 55], [4, 2, 42]]).map((r) => r.key)).toEqual(['silent:4:3480']);
    // D3 heard: {D4} keeps the key, still acknowledged; {D2}, whose newest heartbeat is its own, is a new entry, counted.
    const split = entriesAt(3610, [[2, 2, 61], [3, 0, 0.1], [4, 4, 43]]);
    expect(split.map((r) => [r.key, r.name])).toEqual([
      ['silent:2:3300', 'D2'],
      ['silent:4:3480', 'D4'],
    ]);
    const v = queueAt(split, 3610, acked('silent:4:3480@3480'));
    expect(v.active.map((e) => [e.key, e.state, e.counted])).toEqual([
      ['silent:4:3480', 'acknowledged', false],
      ['silent:2:3300', 'active', true],
    ]);
  });

  test('the anchor heard while the others stay out opens a new entry (limit (b): its group, regrouped, carries no lineage)', () => {
    expect(entriesAt(3600, [[2, 2, 50], [3, 2, 42]]).map((r) => r.key)).toEqual(['silent:3:3480']);
    const after = entriesAt(3610, [[2, 2, 51], [3, 0, 0.1]]);
    expect(after.map((r) => r.key)).toEqual(['silent:2:3400']);
    expect(queueAt(after, 3610, acked('silent:3:3480@3480')).count).toBe(1);
  });

  test('a new silence annunciates: a second group reaching 30 s gets its own key, counted and said, while the acknowledged group stays acknowledged', () => {
    const acks = acked('silent:2:3480@3480');
    const v3600 = queueAt(entriesAt(3600, [[2, 2, 42]]), 3600, acks);
    const v3700 = queueAt(entriesAt(3700, [[2, 2, 52], [6, 6, 30.5]]), 3700, acks);
    expect(v3700.active.map((e) => [e.key, e.state])).toEqual([
      ['silent:6:3695', 'active'],
      ['silent:2:3480', 'acknowledged'],
    ]);
    expect([v3600.count, v3700.count]).toEqual([0, 1]);
    expect(attentionNote(v3700, attentionKeys(v3600))).toBe('Needs attention: D6, out of contact for 0:30 · 1 drone');
  });

  test('a fresh member joining an acknowledged group: no row until it is 30 s silent, then a new counted key (m-3, a limit the study note records)', () => {
    const acks = acked('silent:2:3480@3480');
    expect(entriesAt(3600, [[2, 2, 42]]).map((r) => r.key)).toEqual(['silent:2:3480']);
    // D4 (6 s) joins: the group's newest heartbeat is 6 s old, short of the 30 s, so no row.
    expect(entriesAt(3610, [[2, 2, 43], [4, 2, 6]])).toEqual([]);
    // At 30 s the group annunciates anew, under D4: the acknowledgment of the earlier key does not carry.
    const later = entriesAt(3850, [[2, 2, 67], [4, 2, 30]]);
    expect(later.map((r) => r.key)).toEqual(['silent:4:3850']);
    expect(queueAt(later, 3850, acks).count).toBe(1);
  });

  test('a back-in-contact batch keeps its key as it fills, from its opener, the first regain in the log; its name lists its drones in order whatever order they came back in', () => {
    const events = [regained(4200, 41, 2989), regained(4201, 40, 2990), regained(4201, 50, 2990), regained(4202, 39, 2991)];
    expect(entriesAt(4200, [], events).map((r) => [r.key, r.name])).toEqual([['regained:41:4200', 'D41']]);
    expect(entriesAt(4202, [], events).map((r) => [r.key, r.name])).toEqual([['regained:41:4200', 'D39-D41, D50']]);
  });

  test('the boundaries: a newest heartbeat of exactly 30 s is a row; a regain after exactly 30 s is one; a regain exactly `REGAIN_BATCH_S` after the batch opens joins it; an event at the landed tick counts', () => {
    expect(entriesAt(3600, [[4, 4, 30]]).map((r) => [r.key, r.onset])).toEqual([['silent:4:3600', 3600]]);
    expect(entriesAt(3300, [], [regained(3300, 7, 3000)]).map((r) => [r.key, r.message])).toEqual([['regained:7:3300', 'back in contact after 0:30']]);
    expect(entriesAt(3300, [], [regained(3300, 7, 3001)])).toEqual([]);
    expect(REGAIN_BATCH_S).toBe(5);
    const edge = [regained(3000, 7, 2000), regained(3050, 8, 2000), regained(3051, 9, 2000)];
    expect(entriesAt(3100, [], edge).map((r) => [r.key, r.name])).toEqual([
      ['regained:7:3000', 'D7, D8'],
      ['regained:9:3051', 'D9'],
    ]);
    expect(entriesAt(3000, [], [regained(3000, 7, 2000)]).map((r) => r.key)).toEqual(['regained:7:3000']);
  });
});


test('jamming alert onset and acknowledgment survive reports, clear, seek and reopen without source truth', () => {
  const events: SimEvent[] = [
    {tick: 10, kind: {InterferenceMeasured: {drone: 3, e: 100, n: 200}}},
    {tick: 20, kind: {DegradedCustodian: {drone: 3, active: true}}},
    {tick: 30, kind: {DegradedCustodian: {drone: 3, active: true}}},
    {tick: 40, kind: {DegradedCustodian: {drone: 3, active: false}}},
    {tick: 70, kind: {DegradedCustodian: {drone: 3, active: true}}},
  ];
  const rows = jammingEntries(events, 35);
  expect(rows.map((r) => [r.key, r.level, r.holding])).toEqual([['interference:3:10', 'info', false], ['degraded:3:20', 'attention', true]]);
  const at = (tick: number, acks = new Map<string, number>()) => alertsAt({log: alertLog([], 10), tick, duration: 1000, acks, place: () => '', extra: jammingEntries(events, tick)});
  expect(at(35).count).toBe(1);
  expect(at(35, new Map([['degraded:3:20@20', 20]])).count).toBe(0);
  expect(at(45).active.find((r) => r.key === 'degraded:3:20')).toMatchObject({state: 'cleared', at: 40, counted: false});
  expect(at(75).count).toBe(1);
  expect(jammingEntries(events, 15)).toHaveLength(1);
  expect(jammingEntries(events, 75).filter((r) => r.level === 'attention').map((r) => [r.onset, r.holding])).toEqual([[20, false], [70, true]]);
  expect(rows[0].go).toEqual({kind: 'point', e: 100, n: 200});
});
