import { readFileSync } from 'node:fs';
import { describe, expect, onTestFinished, test } from 'vitest';
import { type SkeinState, useStore } from '../state/store';
import type { Frame } from '../transport/frame';
import type { SimEvent } from '../transport/types';
import { alertLog, alertsAt } from './alerts';
import { commsEntries, commsExtra, dronesName } from './commsAlerts';

describe("the alert queue's comms rows (design §4.9; notes §3.2)", () => {
  test('one attention row per group silent 30 s or more, from 30 s after its newest heartbeat; one back-in-contact row per batch', () => {
    // Drone 1 heard; drones 2 and 3 a group (newest heartbeat 42 s old); drone 4 alone, 12 s.
    const contact = new Float32Array([1, 0, 3, -1, -1, 1, 0, 2, 1, 3, -1, -1, 1, 2, 3, 1, 2, -1, -1, 0, 2, 4, 1, 2, -1, -1, 0, 4]);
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
    expect(rows[0].key).toBe('silent:2:3480');
    // Go to frames the group by M1.5c's one box rule (`boxOf`); drones with no row in the landed frame, by the first.
    expect(rows[0].go).toEqual({ kind: 'box', e0: 100, n0: 100, e1: 300, n1: 200 });
    expect([rows[1].key, rows[1].go]).toEqual(['regained:7:3000', { kind: 'drone', id: 7 }]);
    // An event past the landed tick is not yet history.
    expect(commsEntries(events, contact, fleet, 2999, 10).filter((r) => r.level === 'info')).toEqual([]);
  });

  test("a lone drone's row goes to its point, never a box of no size; no Go to is ever an infinite box", () => {
    const contact = new Float32Array([4, 1, 2, -1, -1, 0, 4]);
    const fleet = new Float32Array([4, 900, 900, 300, 31]);
    const [row] = commsEntries([], contact, fleet, 3600, 10);
    expect([row.name, row.go]).toEqual(['D4', { kind: 'point', e: 900, n: 900 }]);
  });

  test('a run of three or more ids is a range, with an ASCII hyphen (Plex Mono, which sets the name, draws no en dash)', () => {
    expect([dronesName([36, 37, 38, 39]), dronesName([7, 9]), dronesName([2, 3])]).toEqual(['D36-D39', 'D7, D9', 'D2, D3']);
  });

  test("M1.5c's queue takes them as entries from outside the log (S7): the attention row counted, the info row not; acknowledged by key@onset", () => {
    onTestFinished(() => useStore.setState({ acks: new Map(), events: [], pending: [], horizon: 0 }));
    const contact = new Float32Array([2, 1, 3, -1, -1, 1, 2, 3, 1, 2, -1, -1, 0, 2]);
    const fleet = new Float32Array([2, 100, 100, 300, 61, 3, 300, 200, 300, 42]);
    // The regain 70 s before the landed tick, clear of the queue's 60 s keep (`KEEP_S`) on either side of its comparison.
    const extra = commsEntries([{ tick: 2900, kind: { ContactRegained: { drone: 7, last: 2000 } } }], contact, fleet, 3600, 10);
    const at = (acks: ReadonlyMap<string, number>) => alertsAt({ log: alertLog([], 10), tick: 3600, duration: 12_000, acks, place: () => '', extra });
    const v = at(new Map());
    expect([v.count, v.worst, v.active.map((e) => [e.cause, e.level, e.counted])]).toEqual([1, 'attention', [['external', 'attention', true]]]);
    // An entry from outside the log annunciates once, at its onset: its acknowledgment key is `key@onset`, which the row's
    // Acknowledge passes to the store's `ackAlert` alone, and which names its own tick for a branch's rule (M1.5c Task 6).
    const row = v.active[0];
    expect([row.key, row.ackKey, row.annunciated]).toEqual(['silent:2:3480', 'silent:2:3480@3480', 3480]);
    useStore.getState().ackAlert(row.ackKey);
    expect([...useStore.getState().acks]).toEqual([['silent:2:3480@3480', 3480]]);
    const acked = at(useStore.getState().acks);
    expect([acked.count, acked.worst, acked.active[0].state]).toEqual([0, null, 'acknowledged']);
    // A branch before the onset drops it: that future may open another group there.
    useStore.getState().resetEvents([], 3400);
    expect(useStore.getState().acks.size).toBe(0);
  });

  test("the rows now (`commsExtra`) are the landed frame's at the landed tick, one array until what they read changes, and none before a frame lands", () => {
    const contact = new Float32Array([2, 1, 3, -1, -1, 1, 2, 3, 1, 2, -1, -1, 0, 2]);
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
    // A new log, frame or session is read anew.
    expect(commsExtra({ ...s, events: [...events] })).not.toBe(again);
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
