import { describe as group, expect, test } from 'vitest';
import { COLORS } from '../scene/palette';
import type { SimEvent } from '../transport/types';
import { MARK_INK } from './EventStrip';
import { numberIndex } from './trackNames';
import {
  LANES,
  LANE_NAMES,
  LANE_OF,
  MARK_NAMES,
  describe,
  eventsToDraw,
  jumpNotice,
  jumpTarget,
  laneAt,
  laneBox,
  markName,
  markOf,
  markedTicks,
  marksInAppended,
  nextEvent,
  noNextEvent,
  prevEvent,
  stripHeightPx,
  stripX,
  tipLeft,
  viewedTarget,
} from './timelineMath';

/** The session's age threshold (`ViewConfig.stale_after_s`), which `describe` takes as the module takes `tickHz`. */
const STALE_S = 10;

// Station number 39 is (3, 0), then (1, 2) from a rename at 700, dropped at 900. The log never numbers (5, 1).
const events: SimEvent[] = [
  { tick: 50, kind: { TrackConfirmed: { track: { origin: 3, seq: 0 }, number: 39 } } },
  { tick: 60, kind: { Custody: { drone: 3, track: { origin: 3, seq: 0 }, from: null, number: 39 } } },
  { tick: 400, kind: { Custody: { drone: 12, track: { origin: 3, seq: 0 }, from: 3, number: 39 } } },
  { tick: 700, kind: { TrackRenamed: { old: { origin: 3, seq: 0 }, new: { origin: 1, seq: 2 }, number: 39, retired: null } } },
  { tick: 900, kind: { TrackDropped: { track: { origin: 1, seq: 2 }, number: 39, last_measured: { e: 0, n: 0, tick: 600 }, neighbor: null } } },
  { tick: 1000, kind: { OperatorInput: { SetTrackPriority: { track: { origin: 5, seq: 1 }, high: true } } } },
];

group('the event strip (spec §7.5: detections, handoffs, drops)', () => {
  test('marks detections, handoffs, drops and operator inputs, and nothing else', () => {
    expect(events.map(markOf)).toEqual(['detection', null, 'handoff', null, 'drop', 'input']);
  });

  test('a jump says what it landed on: the time and the first marked event there, and how many more (C6)', () => {
    // "Jumped to": never read as the strip's hover tip, which names a mark as `T+00:40 · …` (rule 4).
    expect(jumpNotice(events, 400, 10, STALE_S)).toBe('Jumped to T+00:40 · D3 → D12 · T039');
    const two: SimEvent[] = [...events, { tick: 900, kind: { TrackConfirmed: { track: { origin: 7, seq: 1 }, number: 40 } } }];
    expect(jumpNotice(two, 900, 10, STALE_S)).toBe('Jumped to T+01:30 · T039 dropped (and 1 more)');
    // A priority input names its track by the number the log gave it by then (F38), or its own identity without one.
    expect(jumpNotice(events, 1000, 10, STALE_S)).toBe('Jumped to T+01:40 · D5·#1 set to high priority');
    const numbered: SimEvent[] = [...events.slice(0, 5), { tick: 980, kind: { TrackConfirmed: { track: { origin: 5, seq: 1 }, number: 41 } } }, events[5]];
    expect(jumpNotice(numbered, 1000, 10, STALE_S)).toBe('Jumped to T+01:40 · T041 set to high priority');
    // A rename at the tick is not a mark: only the time.
    expect(jumpNotice(events, 700, 10, STALE_S)).toBe('Jumped to T+01:10');
  });

  test('the legend names every mark the strip draws, and every lane, each mark in one', () => {
    expect(Object.keys(MARK_NAMES).sort()).toEqual(['detection', 'drop', 'duplicate', 'exercise', 'handoff', 'input']);
    expect(Object.keys(LANE_OF).sort()).toEqual(Object.keys(MARK_NAMES).sort());
    expect(Object.keys(LANE_NAMES)).toEqual([...LANES]);
  });

  test("each mark's ink is its meaning: a loss alone in the red, a likely duplicate in the muted ink, orders in the operator's intent (design §4.3; Task 10 review R1, R2)", () => {
    expect(MARK_INK).toEqual({ detection: COLORS.trackFresh, handoff: COLORS.friendly, drop: COLORS.alert, duplicate: COLORS.boundary, input: COLORS.intent, exercise: COLORS.intent });
    // The session's own exercise inputs are drawn as the operator's inputs are, never in Truth's ink (M2b web review, Task 3).
    expect(MARK_INK.exercise).not.toBe(COLORS.truth);
  });

  test('each mark has its lane: a loss is a drop, a likely duplicate its own mark; the strip folds to one lane on a short screen (F32; C10)', () => {
    const drop = (neighbor: { number: number; distance_m: number } | null): SimEvent => ({ tick: 400, kind: { TrackDropped: { track: { origin: 1, seq: 1 }, number: 41, last_measured: { e: 0, n: 0, tick: 100 }, neighbor } } });
    expect([markOf(drop(null)), markOf(drop({ number: 39, distance_m: 40 }))]).toEqual(['drop', 'duplicate']);
    expect(LANES).toEqual(['tracks', 'custody', 'orders', 'exercise']);
    expect([LANE_OF.detection, LANE_OF.drop, LANE_OF.duplicate, LANE_OF.handoff, LANE_OF.input]).toEqual(['tracks', 'tracks', 'tracks', 'custody', 'orders']);
    // The strip's height from its lanes alone: three 8 px lanes 2 px apart, 28 px; folded to one, 12 px.
    expect([stripHeightPx(3), stripHeightPx(1)]).toEqual([28, 12]);
    // Three 8 px lanes 2 px apart in a 28 px strip; a drop a 6 px square centered in its lane; one lane fills a 12 px strip.
    expect([laneBox('handoff', 3, 28), laneBox('drop', 3, 28), laneBox('input', 1, 12)]).toEqual([
      { top: 10, height: 8, width: null },
      { top: 1, height: 6, width: 6 },
      { top: 2, height: 8, width: null },
    ]);
    expect([laneBox('detection', 3, 28), laneBox('input', 3, 28), laneBox('drop', 1, 12)]).toEqual([
      { top: 0, height: 8, width: null },
      { top: 20, height: 8, width: null },
      { top: 3, height: 6, width: 6 },
    ]);
    // A likely duplicate's tick: half a lane, centered, in its lane and folded alike, so the folded strip tells it from an
    // order's full tick by its form, not by two close inks alone (spec §9 rule 1; Task 10 review m-2).
    expect([laneBox('duplicate', 3, 28), laneBox('duplicate', 1, 12), laneBox('input', 1, 12)]).toEqual([
      { top: 2, height: 4, width: null },
      { top: 4, height: 4, width: null },
      { top: 2, height: 8, width: null },
    ]);
    // The lane under a pointer: y 0–8 Tracks, 10–18 Custody, 20–28 Orders, the 2 px gaps none; one lane holds everything.
    expect([laneAt(4, 3, 28), laneAt(9, 3, 28), laneAt(14, 3, 28), laneAt(27, 3, 28), laneAt(6, 1, 12)]).toEqual(['tracks', null, 'custody', 'orders', null]);
    // Each lane's edges, and off the strip.
    expect([laneAt(0, 3, 28), laneAt(8, 3, 28), laneAt(10, 3, 28), laneAt(19, 3, 28), laneAt(20, 3, 28), laneAt(28, 3, 28), laneAt(-1, 3, 28), laneAt(29, 3, 28)]).toEqual([
      'tracks',
      'tracks',
      'custody',
      null,
      'orders',
      'orders',
      null,
      null,
    ]);
    // Under View as a likely duplicate's neighbor is named by no number.
    expect([describe(drop({ number: 39, distance_m: 40 }), () => 41, STALE_S), describe(drop({ number: 39, distance_m: 40 }), () => 41, STALE_S, true)]).toEqual([
      'T041 dropped · likely duplicate of T039',
      'D1·#1 dropped · likely duplicate',
    ]);
    // A loss reads as before, in either lens.
    expect([describe(drop(null), () => 41, STALE_S), describe(drop(null), () => 41, STALE_S, true)]).toEqual(['T041 dropped', 'D1·#1 dropped']);
    // A mark's button says it too, as the strip draws the two apart (WCAG 4.1.2), under View as by no number.
    const at = () => 41;
    expect([markName([drop({ number: 39, distance_m: 40 })], at, 10, STALE_S), markName([drop({ number: 39, distance_m: 40 })], at, 10, STALE_S, true), markName([drop(null)], at, 10, STALE_S)]).toEqual([
      'Track dropped T041, likely duplicate of T039, T+00:40',
      'Track dropped D1·#1, likely duplicate, T+00:40',
      'Track dropped T041, T+00:40',
    ]);
  });

  test('a jump to a lost track opens its entry and frames its last position; to an area input, the area (C16)', () => {
    const lost: SimEvent = { tick: 400, kind: { TrackDropped: { track: { origin: 1, seq: 1 }, number: 41, last_measured: { e: 1270, n: 645, tick: 100 }, neighbor: null } } };
    expect(jumpTarget([lost], 400)).toMatchObject({ select: null, alert: 'lost:41:400', frame: { kind: 'point', e: 1270, n: 645 } });
    const area: SimEvent = { tick: 500, kind: { OperatorInput: { AddWatchArea: { name: 'R', priority: 1, polygon: [{ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 20 }] } } } };
    expect(jumpTarget([area], 500)).toMatchObject({ select: null, alert: null, frame: { kind: 'box', e0: 0, n0: 0, e1: 10, n1: 20 } });
    // A likely duplicate's drop is no loss: no entry to open, nothing to frame.
    const duplicate: SimEvent = { tick: 400, kind: { TrackDropped: { ...(lost.kind as { TrackDropped: object }).TrackDropped, neighbor: { number: 39, distance_m: 40 } } } } as SimEvent;
    expect(jumpTarget([duplicate], 400)).toMatchObject({ select: null, alert: null, frame: null });
    // The first marked event decides: a loss after a confirmation at the tick selects the track and opens nothing.
    const confirmed: SimEvent = { tick: 400, kind: { TrackConfirmed: { track: { origin: 2, seq: 7 }, number: 40 } } };
    expect(jumpTarget([confirmed, lost], 400)).toEqual({ select: { kind: 'track', origin: 2, seq: 7 }, drones: [], alert: null, frame: null, order: null });
    // An area input names its own input, by which the jump finds its order card (C16; Task 10 review m-4).
    expect(jumpTarget([area], 500).order).toEqual((area.kind as { OperatorInput: object }).OperatorInput);
  });

  test("a click on a lane's mark acts on that lane's first mark at the tick, and names it first (Task 10 review m-3)", () => {
    const t = 400;
    const confirmed: SimEvent = { tick: t, kind: { TrackConfirmed: { track: { origin: 2, seq: 7 }, number: 40 } } };
    const handoff: SimEvent = { tick: t, kind: { Custody: { drone: 6, track: { origin: 8, seq: 1 }, from: 4, number: 44 } } };
    const lost: SimEvent = { tick: t, kind: { TrackDropped: { track: { origin: 1, seq: 1 }, number: 41, last_measured: { e: 1270, n: 645, tick: 100 }, neighbor: null } } };
    const log = [confirmed, handoff, lost];
    // The Custody lane: the handoff's track, and still every drone the tick's handoffs name.
    expect(jumpTarget(log, t, 'custody')).toEqual({ select: { kind: 'track', origin: 8, seq: 1 }, drones: [6, 4], alert: null, frame: null, order: null });
    // The Tracks lane, and no lane: the tick's first mark, the confirmation; a loss behind it opens nothing.
    expect([jumpTarget(log, t, 'tracks'), jumpTarget(log, t)]).toEqual([jumpTarget(log, t, null), jumpTarget(log, t, null)]);
    expect(jumpTarget(log, t).select).toEqual({ kind: 'track', origin: 2, seq: 7 });
    // A loss first in its lane opens its entry when that lane's mark is clicked, and not for a handoff's.
    expect([jumpTarget([handoff, lost], t, 'tracks').alert, jumpTarget([handoff, lost], t, 'custody').alert, jumpTarget([handoff, lost], t).alert]).toEqual(['lost:41:400', null, null]);
    // The notice names the clicked lane's mark first; a lane with no mark at the tick names the tick's first.
    expect([jumpNotice(log, t, 10, STALE_S, false, 'custody'), jumpNotice(log, t, 10, STALE_S), jumpNotice(log, t, 10, STALE_S, false, 'orders')]).toEqual([
      'Jumped to T+00:40 · D4 → D6 · T044 (and 2 more)',
      'Jumped to T+00:40 · T040 confirmed (and 2 more)',
      'Jumped to T+00:40 · T040 confirmed (and 2 more)',
    ]);
  });

  test('an appended run of events with no mark needs no redraw of the strip', () => {
    const met: SimEvent = { tick: 10, kind: { CustodyMet: { track: { origin: 1, seq: 1 }, number: 39 } } };
    const confirmed: SimEvent = { tick: 11, kind: { TrackConfirmed: { track: { origin: 1, seq: 1 }, number: 39 } } };
    expect([marksInAppended([confirmed, met], 1), marksInAppended([met, confirmed], 1)]).toEqual([false, true]);
    // Nothing appended holds no mark; the whole list from its start, its marks.
    expect([marksInAppended([confirmed], 1), marksInAppended([confirmed, met], 0)]).toEqual([false, true]);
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
      { TrackDropped: { track: { origin: 1, seq: 1 }, number: 1, last_measured: { e: 0, n: 0, tick: 0 }, neighbor: null } },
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
    expect(describe(events[0], at, STALE_S)).toBe('T039 confirmed');
    expect(describe(events[1], at, STALE_S)).toBe('D3 took T039');
    expect(describe(events[2], at, STALE_S)).toBe('D3 → D12 · T039');
    expect(describe(events[4], at, STALE_S)).toBe('T039 dropped');
    // A priority input carries no number: the log's, at its tick.
    expect(describe(events[5], at, STALE_S)).toBe('D5·#1 set to high priority');
    expect(describe(events[5], (id, tick) => (id.origin === 5 && id.seq === 1 && tick === 1000 ? 41 : null), STALE_S)).toBe('T041 set to high priority');
  });

  test("a drone's own track with no station number reads its own identity, never a T name", () => {
    const at = () => null;
    expect(describe({ tick: 5, kind: { Custody: { drone: 3, track: { origin: 3, seq: 0 }, from: null, number: null } } }, at, STALE_S)).toBe('D3 took D3·#0');
    expect(describe({ tick: 5, kind: { TrackConfirmed: { track: { origin: 12, seq: 26 }, number: 0 } } }, at, STALE_S)).toBe('D12·#26 confirmed');
  });

  test('a rename says what happened to the number; the fused identity is the Origin fact alone (M6)', () => {
    const at = () => null;
    expect(describe(events[3], at, STALE_S)).toBe('T039 took a new identity');
    const merge: SimEvent = { tick: 710, kind: { TrackRenamed: { old: { origin: 9, seq: 2 }, new: { origin: 1, seq: 2 }, number: 39, retired: 44 } } };
    expect(describe(merge, at, STALE_S)).toBe('T044 merged into T039');
  });

  test("a rename whose survivor has no number (the engine's 0) reads its own identity, never T000 (final review m-3)", () => {
    const at = () => null;
    const unnumbered: SimEvent = { tick: 720, kind: { TrackRenamed: { old: { origin: 9, seq: 2 }, new: { origin: 1, seq: 2 }, number: 0, retired: null } } };
    expect(describe(unnumbered, at, STALE_S)).toBe('D1·#2 took a new identity');
    const merged: SimEvent = { tick: 720, kind: { TrackRenamed: { old: { origin: 9, seq: 2 }, new: { origin: 1, seq: 2 }, number: 0, retired: 44 } } };
    expect(describe(merged, at, STALE_S)).toBe('T044 merged into D1·#2');
    expect(describe(unnumbered, at, STALE_S) + describe(merged, at, STALE_S)).not.toMatch(/T000/);
  });

  test("a transition's words: unheld or short by its count, stale at the session's threshold, by identity under View as (M1.5c)", () => {
    const at = () => null;
    const t = { origin: 12, seq: 3 };
    const ev = (kind: SimEvent['kind']): SimEvent => ({ tick: 500, kind });
    expect(describe(ev({ CustodyShort: { track: t, number: 39, held: 0, slots: 1 } }), at, STALE_S)).toBe('T039 unheld');
    expect(describe(ev({ CustodyShort: { track: t, number: 39, held: 1, slots: 2 } }), at, STALE_S)).toBe('T039 short of custody');
    expect(describe(ev({ CustodyMet: { track: t, number: 39 } }), at, STALE_S)).toBe('T039 custody restored');
    // The threshold is the session's, never a figure of its own.
    expect(describe(ev({ TrackStale: { track: t, number: 39 } }), at, 12.5)).toBe('T039 not measured for 12.5 s');
    expect(describe(ev({ TrackFresh: { track: t, number: 39 } }), at, STALE_S)).toBe('T039 measured again');
    expect(describe(ev({ TrackStale: { track: t, number: 39 } }), at, STALE_S, true)).toBe('D12·#3 not measured for 10 s');
    expect(describe(ev({ CustodyShort: { track: t, number: 39, held: 0, slots: 1 } }), at, STALE_S, true)).toBe('D12·#3 unheld');
  });

  test("a contact event names its drone by id, no track, and draws no mark on the strip (M2a U10)", () => {
    expect([describe({ tick: 3000, kind: { ContactLost: { drone: 37, last: 2980 } } }, () => null, 10), describe({ tick: 3010, kind: { ContactRegained: { drone: 37, last: 2980 } } }, () => null, 10), markOf({ tick: 3000, kind: { ContactLost: { drone: 37, last: 2980 } } })]).toEqual(['D37 out of contact', 'D37 back in contact', null]);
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

group('a jump to an event (F34, R13; cold visitor #7)', () => {
  test('a jump selects what its first marked event names and names the drones its handoffs name (F34, R13)', () => {
    const t = { origin: 12, seq: 3 };
    const at = (kind: SimEvent['kind']): SimEvent => ({ tick: 500, kind });
    expect(jumpTarget([at({ Custody: { drone: 7, track: t, from: 4, number: 39 } }), at({ Custody: { drone: 9, track: t, from: 2, number: 39 } })], 500)).toEqual({
      select: { kind: 'track', origin: 12, seq: 3 },
      drones: [7, 4, 9, 2],
      alert: null,
      frame: null,
      order: null,
    });
    expect(jumpTarget([at({ Custody: { drone: 7, track: t, from: 4, number: null } })], 500).select).toEqual({ kind: 'drone', id: 7 });
    expect(jumpTarget([at({ TrackConfirmed: { track: t, number: 39 } })], 500)).toEqual({ select: { kind: 'track', origin: 12, seq: 3 }, drones: [], alert: null, frame: null, order: null });
    expect(jumpTarget([at({ TrackDropped: { track: t, number: 39, last_measured: { e: 0, n: 0, tick: 200 }, neighbor: null } })], 500).select).toBeNull();
  });

  test('a priority input selects its track, an area input nothing; only the marked events at the tick count, each drone named once', () => {
    const t = { origin: 5, seq: 1 };
    expect(jumpTarget(events, 1000)).toEqual({ select: { kind: 'track', origin: 5, seq: 1 }, drones: [], alert: null, frame: null, order: null });
    const area: SimEvent = { tick: 30, kind: { OperatorInput: { AddWatchArea: { name: 'Ford', priority: 2, polygon: [] } } } };
    expect(jumpTarget([area], 30)).toEqual({ select: null, drones: [], alert: null, frame: null, order: null });
    // A drone's first custody is no mark (no handoff): it neither selects nor names. The same drone twice is named once.
    const log: SimEvent[] = [
      { tick: 70, kind: { Custody: { drone: 2, track: t, from: null, number: 41 } } },
      { tick: 70, kind: { Custody: { drone: 8, track: t, from: 2, number: 41 } } },
      { tick: 70, kind: { Custody: { drone: 2, track: { origin: 6, seq: 1 }, from: 8, number: 42 } } },
      { tick: 71, kind: { Custody: { drone: 3, track: t, from: 8, number: 41 } } },
    ];
    expect(jumpTarget(log, 70)).toEqual({ select: { kind: 'track', origin: 5, seq: 1 }, drones: [8, 2], alert: null, frame: null, order: null });
    expect(jumpTarget(log, 69)).toEqual({ select: null, drones: [], alert: null, frame: null, order: null });
  });

  test('under View as it selects only what the viewed drone knows: a track its own picture holds, or the drone itself (design §5)', () => {
    const view = {
      id: 7,
      tracks: [
        { id: { origin: 12, seq: 3 }, confirmed: true },
        { id: { origin: 4, seq: 1 }, confirmed: false },
      ],
    };
    expect(viewedTarget({ kind: 'track', origin: 12, seq: 3 }, 7, view)).toEqual({ kind: 'track', origin: 12, seq: 3 });
    expect(viewedTarget({ kind: 'drone', id: 7 }, 7, view)).toEqual({ kind: 'drone', id: 7 });
    // Poison: the station's knowledge never reaches the selection. A track the drone holds only tentatively (the View-as
    // card's rule: confirmed alone), one it does not hold, another drone, another drone's view or none: the drone itself.
    expect(viewedTarget({ kind: 'track', origin: 4, seq: 1 }, 7, view)).toEqual({ kind: 'drone', id: 7 });
    expect(viewedTarget({ kind: 'track', origin: 9, seq: 9 }, 7, view)).toEqual({ kind: 'drone', id: 7 });
    expect(viewedTarget({ kind: 'drone', id: 9 }, 7, view)).toEqual({ kind: 'drone', id: 7 });
    expect(viewedTarget({ kind: 'track', origin: 12, seq: 3 }, 8, view)).toEqual({ kind: 'drone', id: 8 });
    expect(viewedTarget({ kind: 'track', origin: 12, seq: 3 }, 7, null)).toEqual({ kind: 'drone', id: 7 });
    // An event that selects nothing selects nothing under any lens.
    expect(viewedTarget(null, 7, view)).toBeNull();
  });

  test("under View as the notice and the strip name tracks by the drone's own identities, never a station number the log carries", () => {
    // Poisoned: every event carries a number, 777, that no name under View as may show.
    const poison: SimEvent[] = [
      { tick: 50, kind: { TrackConfirmed: { track: { origin: 3, seq: 0 }, number: 777 } } },
      { tick: 400, kind: { Custody: { drone: 12, track: { origin: 3, seq: 0 }, from: 3, number: 777 } } },
      { tick: 900, kind: { TrackDropped: { track: { origin: 1, seq: 2 }, number: 777, last_measured: { e: 0, n: 0, tick: 600 }, neighbor: null } } },
      { tick: 1000, kind: { OperatorInput: { SetTrackPriority: { track: { origin: 3, seq: 0 }, high: true } } } },
    ];
    const at = numberIndex(poison).at;
    expect(jumpNotice(poison, 400, 10, STALE_S, true)).toBe('Jumped to T+00:40 · D3 → D12 · D3·#0');
    expect(poison.map((e) => describe(e, at, STALE_S, true))).toEqual(['D3·#0 confirmed', 'D3 → D12 · D3·#0', 'D1·#2 dropped', 'D3·#0 set to high priority']);
    expect(markedTicks(poison).map((m) => markName(m.events, at, 10, STALE_S, true))).toEqual([
      'Track confirmed D3·#0, T+00:05',
      'Handover D3·#0, D3 to D12, T+00:40',
      'Track dropped D1·#2, T+01:30',
      'Operator input: D3·#0 set to high priority, T+01:40',
    ]);
    // The positive control: the same log in the operator's lenses names the station number.
    expect(jumpNotice(poison, 400, 10, STALE_S)).toBe('Jumped to T+00:40 · D3 → D12 · T777');
    expect(markName(markedTicks(poison)[3].events, at, 10, STALE_S)).toBe('Operator input: T777 set to high priority, T+01:40');
  });

  test('each marked tick is a button named for what happened, which track, the drones and when (WCAG 4.1.2)', () => {
    const { at } = numberIndex(events);
    // In tick order, as the log is: a second mark at 900, after the drop.
    const two: SimEvent[] = [...events.slice(0, 5), { tick: 900, kind: { TrackConfirmed: { track: { origin: 7, seq: 1 }, number: 40 } } }, events[5]];
    expect(markedTicks(two).map((m) => [m.tick, m.events.length])).toEqual([
      [50, 1],
      [400, 1],
      [900, 2],
      [1000, 1],
    ]);
    expect(markedTicks(two).map((m) => markName(m.events, at, 10, STALE_S))).toEqual([
      'Track confirmed T039, T+00:05',
      'Handover T039, D3 to D12, T+00:40',
      'Track dropped T039, and 1 more, T+01:30',
      'Operator input: D5·#1 set to high priority, T+01:40',
    ]);
    const area: SimEvent = { tick: 30, kind: { OperatorInput: { AddWatchArea: { name: 'Ford', priority: 2, polygon: [] } } } };
    expect(markName([area], at, 10, STALE_S)).toBe('Operator input: watch area Ford, T+00:03');
  });
});

test("the strip's hover tip stays on the strip: centred on its mark, held in at the ends (design §4.3)", () => {
  expect([tipLeft(300, 120, 800), tipLeft(20, 120, 800), tipLeft(790, 120, 800), tipLeft(50, 900, 800)]).toEqual([240, 0, 680, 0]);
});


test('exercise inputs use the appended lane and replay description, without a station number under View as', () => {
  const e: SimEvent = {tick: 20, kind: {ExerciseInput: {PlaceJammer: {site: {e: 10, n: 20}, power_w: 1}}}};
  expect(markOf(e)).toBe('exercise');
  expect(LANE_OF.exercise).toBe('exercise');
  expect(laneBox('exercise', LANES.length, stripHeightPx(LANES.length))).toEqual({top: 30, height: 8, width: null});
  expect(describe(e, () => null, 10, true)).toBe('Exercise: placed 1 W jammer');
});
