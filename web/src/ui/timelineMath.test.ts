import { describe as group, expect, test } from 'vitest';
import type { SimEvent } from '../transport/types';
import { numberIndex } from './trackNames';
import { MARK_NAMES, describe, eventsToDraw, jumpNotice, markOf, nextEvent, noNextEvent, prevEvent, stripX, tipLeft } from './timelineMath';

// Station number 39 is (3, 0), then (1, 2) from a rename at 700, dropped at 900. The log never numbers (5, 1).
const events: SimEvent[] = [
  { tick: 50, kind: { TrackConfirmed: { track: { origin: 3, seq: 0 }, number: 39 } } },
  { tick: 60, kind: { Custody: { drone: 3, track: { origin: 3, seq: 0 }, from: null, number: 39 } } },
  { tick: 400, kind: { Custody: { drone: 12, track: { origin: 3, seq: 0 }, from: 3, number: 39 } } },
  { tick: 700, kind: { TrackRenamed: { old: { origin: 3, seq: 0 }, new: { origin: 1, seq: 2 }, number: 39, retired: null } } },
  { tick: 900, kind: { TrackDropped: { track: { origin: 1, seq: 2 }, number: 39 } } },
  { tick: 1000, kind: { OperatorInput: { SetTrackPriority: { track: { origin: 5, seq: 1 }, high: true } } } },
];

group('the event strip (spec §7.5: detections, handoffs, drops)', () => {
  test('marks detections, handoffs, drops and operator inputs, and nothing else', () => {
    expect(events.map(markOf)).toEqual(['detection', null, 'handoff', null, 'drop', 'input']);
  });

  test('a jump says what it landed on: the time and the first marked event there, and how many more (C6)', () => {
    // "Jumped to": never read as the strip's hover tip, which names a mark as `T+00:40 · …` (rule 4).
    expect(jumpNotice(events, 400, 10)).toBe('Jumped to T+00:40 · D3 → D12 · T039');
    const two: SimEvent[] = [...events, { tick: 900, kind: { TrackConfirmed: { track: { origin: 7, seq: 1 }, number: 40 } } }];
    expect(jumpNotice(two, 900, 10)).toBe('Jumped to T+01:30 · T039 dropped (and 1 more)');
    // A priority input names its track by the number the log gave it by then (F38), or its own identity without one.
    expect(jumpNotice(events, 1000, 10)).toBe('Jumped to T+01:40 · D5·#1 set to high priority');
    const numbered: SimEvent[] = [...events.slice(0, 5), { tick: 980, kind: { TrackConfirmed: { track: { origin: 5, seq: 1 }, number: 41 } } }, events[5]];
    expect(jumpNotice(numbered, 1000, 10)).toBe('Jumped to T+01:40 · T041 set to high priority');
    // A rename at the tick is not a mark: only the time.
    expect(jumpNotice(events, 700, 10)).toBe('Jumped to T+01:10');
  });

  test('the legend names every mark the strip draws', () => {
    expect(Object.keys(MARK_NAMES).sort()).toEqual(['detection', 'drop', 'handoff', 'input']);
  });

  test('steps to the next and previous marked event', () => {
    expect(nextEvent(events, 50)).toBe(400);
    expect(nextEvent(events, 1000)).toBeNull();
    expect(prevEvent(events, 905, 10)).toBe(400);
    expect(prevEvent(events, 911, 10)).toBe(900);
    expect(prevEvent(events, 55, 10)).toBeNull();
  });

  test('finds the same events as a scan from the start, over a long log with several events a tick', () => {
    // A deterministic log of 600 events in tick order, a quarter of them unmarked renames.
    const kinds: SimEvent['kind'][] = [
      { TrackConfirmed: { track: { origin: 1, seq: 0 }, number: 1 } },
      { TrackRenamed: { old: { origin: 1, seq: 0 }, new: { origin: 1, seq: 1 }, number: 1, retired: null } },
      { Custody: { drone: 2, track: { origin: 1, seq: 1 }, from: 4, number: null } },
      { TrackDropped: { track: { origin: 1, seq: 1 }, number: 1 } },
    ];
    const log: SimEvent[] = [];
    let tick = 0;
    for (let i = 0; i < 600; i++) {
      tick += (i * 7919) % 5;
      log.push({ tick, kind: kinds[(i * 31) % 4] });
    }
    const scanNext = (t: number) => log.find((e) => e.tick > t && markOf(e))?.tick ?? null;
    const scanPrev = (t: number) => [...log].reverse().find((e) => e.tick < t - 10 && markOf(e))?.tick ?? null;
    for (let t = -5; t <= tick + 15; t++) {
      expect(nextEvent(log, t), `next from ${t}`).toBe(scanNext(t));
      expect(prevEvent(log, t, 10), `previous from ${t}`).toBe(scanPrev(t));
    }
  });

  test('places a tick where the slider thumb stands for it: inset half a thumb at each end', () => {
    // A 16 px thumb on an 816 px track: its centre travels from 8 px to 808 px.
    expect(stripX(0, 12000, 816, 16)).toBe(8);
    expect(stripX(12000, 12000, 816, 16)).toBe(808);
    expect(stripX(3000, 12000, 816, 16)).toBe(208);
    // Past either end, it stays on the track.
    expect(stripX(-50, 12000, 816, 16)).toBe(8);
    expect(stripX(20000, 12000, 816, 16)).toBe(808);
  });

  test('says why there is no next event: none simulated yet, or none left in the run', () => {
    expect(noNextEvent(3100, 12000)).toBe('No event simulated yet');
    expect(noNextEvent(12000, 12000)).toBe('No later event');
  });

  test('describes an event in a line, naming a track by its station number (F38)', () => {
    const { at } = numberIndex(events);
    expect(describe(events[0], at)).toBe('T039 confirmed');
    expect(describe(events[1], at)).toBe('D3 took T039');
    expect(describe(events[2], at)).toBe('D3 → D12 · T039');
    expect(describe(events[4], at)).toBe('T039 dropped');
    // A priority input carries no number: the log's, at its tick.
    expect(describe(events[5], at)).toBe('D5·#1 set to high priority');
    expect(describe(events[5], (id, tick) => (id.origin === 5 && id.seq === 1 && tick === 1000 ? 41 : null))).toBe('T041 set to high priority');
  });

  test("a drone's own track with no station number reads its own identity, never a T name", () => {
    const at = () => null;
    expect(describe({ tick: 5, kind: { Custody: { drone: 3, track: { origin: 3, seq: 0 }, from: null, number: null } } }, at)).toBe('D3 took D3·#0');
    expect(describe({ tick: 5, kind: { TrackConfirmed: { track: { origin: 12, seq: 26 }, number: 0 } } }, at)).toBe('D12·#26 confirmed');
  });

  test('a rename says what happened to the number; the fused identity is the Origin fact alone (M6)', () => {
    const at = () => null;
    expect(describe(events[3], at)).toBe('T039 took a new identity');
    const merge: SimEvent = { tick: 710, kind: { TrackRenamed: { old: { origin: 9, seq: 2 }, new: { origin: 1, seq: 2 }, number: 39, retired: 44 } } };
    expect(describe(merge, at)).toBe('T044 merged into T039');
  });

  test('draws only the events appended since the last draw, and everything after a branch or a resize', () => {
    const first = events.slice(0, 3);
    const later = [...first, ...events.slice(3)];
    // Nothing drawn yet: every event.
    expect(eventsToDraw(null, first, 800)).toEqual({ clear: true, from: 0 });
    // The same list (a frame without new events): nothing to draw.
    expect(eventsToDraw({ events: first, width: 800 }, first, 800)).toBeNull();
    // Events appended: only those.
    expect(eventsToDraw({ events: first, width: 800 }, later, 800)).toEqual({ clear: false, from: 3 });
    // A resize redraws everything.
    expect(eventsToDraw({ events: later, width: 800 }, later, 640)).toEqual({ clear: true, from: 0 });
    // A branch replaced the log: a shorter list, or one that does not extend the drawn one.
    expect(eventsToDraw({ events: later, width: 800 }, first, 800)).toEqual({ clear: true, from: 0 });
    const rewritten = [...first.slice(0, 2), events[4], events[5]];
    expect(eventsToDraw({ events: first, width: 800 }, rewritten, 800)).toEqual({ clear: true, from: 0 });
  });
});

test("the strip's hover tip stays on the strip: centred on its mark, held in at the ends (design §4.3)", () => {
  expect([tipLeft(300, 120, 800), tipLeft(20, 120, 800), tipLeft(790, 120, 800), tipLeft(50, 900, 800)]).toEqual([240, 0, 680, 0]);
});
