import { describe, expect, test } from 'vitest';
import { trackPriorityInput, watchAreaInput } from '../transport/inputs';
import type { MissionArea, OperatorInput, SimEvent, TerrainHeader } from '../transport/types';
import {
  type Pending,
  appliedAreas,
  areaLabel,
  drawnVertex,
  lastEventTick,
  pendingForTrack,
  placeable,
  priorityButton,
  priorityWords,
  quantised,
  sameInput,
  shownAreas,
  stillPending,
} from './intent';

const square = (name: string, priority = 2): MissionArea => ({
  name,
  priority,
  polygon: [
    { e: 0, n: 0 },
    { e: 100, n: 0 },
    { e: 100, n: 100 },
  ],
});

const applied = (tick: number, input: OperatorInput): SimEvent => ({ tick, kind: { OperatorInput: input } });
const added = (tick: number, name: string): SimEvent => applied(tick, { AddWatchArea: square(name) });
const renamed = (tick: number): SimEvent => ({ tick, kind: { TrackRenamed: { old: { origin: 1, seq: 1 }, new: { origin: 1, seq: 2 }, number: 1, retired: null } } });

let ids = 0;
/** Pending at `tick`, sent the tick before (the engine schedules an input for the next tick). */
const pendingAt = (tick: number | null, input: OperatorInput): Pending => ({ id: ++ids, sent: (tick ?? 1) - 1, tick, input });

/**
 * How the engine (serde_json 1.0 without its `float_roundtrip` feature, as the WASM build has it)
 * reads a JSON number: its digits as one integer, rounded to f64, then one division by a power of
 * ten. Up to 2^53 the integer is exact and the one rounding is the division's, so the parse is
 * exact; with 17 significant digits the integer rounds first, and the result can be 1 ULP off.
 * (`the_engine_reads_centimetre_vertices_exactly` in skein-model pins the premise on the real parser.)
 */
function engineParse(text: string): number {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) throw new Error(`not a plain decimal: ${text}`);
  const decimals = m[3] ?? '';
  const whole = Number(BigInt(m[2] + decimals));
  const v = decimals.length === 0 ? whole : whole / 10 ** decimals.length;
  return m[1] ? -v : v;
}

/** An input as the engine echoes it in its event log: sent as JSON, each number read by `engineParse`. */
function echoed(input: OperatorInput): OperatorInput {
  return JSON.parse(JSON.stringify(input), (_, v: unknown) => (typeof v === 'number' ? engineParse(JSON.stringify(v)) : v)) as OperatorInput;
}

describe('operator intent in the view (spec §7.5)', () => {
  test("areas are the scenario's, those applied by the tick shown, and those pending", () => {
    const events = [added(500, 'west'), renamed(700), added(900, 'east')];
    const pending = [pendingAt(1200, { AddWatchArea: square('north') })];
    const at = (tick: number) => shownAreas([square('scenario')], events, tick, pending).map((a) => `${a.area.name}:${a.state}`);
    expect(at(1000)).toEqual(['scenario:scenario', 'west:applied', 'east:applied', 'north:pending']);
    // After a seek back to 600 the later area is not drawn: on this timeline it has not happened yet.
    expect(at(600)).toEqual(['scenario:scenario', 'west:applied', 'north:pending']);
  });

  test('an applied area reads its priority as operations rank it, a pending one says it is pending', () => {
    // Weight 2 outranks weight 1: P1 is the highest (cold visitor #11).
    expect(areaLabel({ area: square('North arm', 1), state: 'applied' })).toBe('North arm · P2');
    expect(areaLabel({ area: square('Junction west', 1), state: 'pending' })).toBe('Junction west · pending');
    expect(areaLabel({ area: square('Junction watch', 2), state: 'scenario' })).toBe('Junction watch · P1');
  });

  test('an input stops pending once the event log shows the ground station applied it', () => {
    const pending = [
      pendingAt(501, { AddWatchArea: square('a') }),
      pendingAt(800, { SetTrackPriority: { track: { origin: 1, seq: 2 }, high: true } }),
    ];
    expect(stillPending(pending, [added(501, 'a')])).toEqual([pending[1]]);
    expect(stillPending(pending, [])).toBe(pending);
  });

  test('each pending input is cleared by its own event only (D2): not by another input applied, nor by one before its tick', () => {
    const a = pendingAt(501, watchAreaInput('Junction west', square('x').polygon, 1));
    const b = pendingAt(501, trackPriorityInput({ origin: 4, seq: 7 }, true));
    const pending = [a, b];
    // Another input applied at the same tick, or later, leaves both waiting.
    const other = applied(501, trackPriorityInput({ origin: 4, seq: 8 }, true));
    const later = applied(900, watchAreaInput('Junction east', square('x').polygon, 1));
    expect(stillPending(pending, [other, later])).toBe(pending);
    // The same area applied before its tick (earlier on this timeline) is not this input.
    expect(stillPending(pending, [applied(400, a.input)])).toBe(pending);
    // B's own event clears B alone; then A's clears A.
    expect(stillPending(pending, [other, applied(501, b.input)])).toEqual([a]);
    expect(stillPending(pending, [applied(501, a.input)])).toEqual([b]);
    // Its event decoded from the engine is a different object with the same content: it matches.
    const echoed = JSON.parse(JSON.stringify(b.input)) as OperatorInput;
    expect(stillPending(pending, [applied(502, echoed)])).toEqual([a]);
  });

  test('an input not yet scheduled (its send not answered) stays pending whatever the log shows', () => {
    const p = pendingAt(null, { AddWatchArea: square('a') });
    expect(stillPending([p], [added(10, 'a'), added(5000, 'a')])).toEqual([p]);
  });

  test('inputs are the same when their content is: priority, name and every vertex, or track and flag', () => {
    const area = watchAreaInput('A', square('x').polygon, 2);
    expect(sameInput(area, watchAreaInput('A', square('x').polygon, 2))).toBe(true);
    expect(sameInput(area, watchAreaInput('B', square('x').polygon, 2))).toBe(false);
    expect(sameInput(area, watchAreaInput('A', square('x').polygon, 1))).toBe(false);
    expect(sameInput(area, watchAreaInput('A', [...square('x').polygon, { e: 0, n: 50 }], 2))).toBe(false);
    expect(sameInput(area, watchAreaInput('A', [{ e: 0, n: 0 }, { e: 100, n: 0 }, { e: 100, n: 101 }], 2))).toBe(false);
    const high = trackPriorityInput({ origin: 4, seq: 7 }, true);
    expect(sameInput(high, trackPriorityInput({ origin: 4, seq: 7 }, true))).toBe(true);
    expect(sameInput(high, trackPriorityInput({ origin: 4, seq: 7 }, false))).toBe(false);
    expect(sameInput(high, trackPriorityInput({ origin: 4, seq: 8 }, true))).toBe(false);
    expect(sameInput(high, area)).toBe(false);
  });

  test('a track waits while an input setting its priority is pending', () => {
    const pending = [pendingAt(null, trackPriorityInput({ origin: 4, seq: 7 }, true)), pendingAt(900, { AddWatchArea: square('a') })];
    expect(pendingForTrack(pending, [], 4, 7, 900)).toBe(true);
    expect(pendingForTrack(pending, [], 4, 8, 900)).toBe(false);
  });

  test('a track the station renames while its priority input is pending still waits, under its new identity (M6)', () => {
    const pending = [pendingAt(101, trackPriorityInput({ origin: 4, seq: 7 }, true))];
    const merge: SimEvent = { tick: 101, kind: { TrackRenamed: { old: { origin: 4, seq: 7 }, new: { origin: 2, seq: 3 }, number: 1, retired: null } } };
    // Before the rename, under its old identity; after it, under its new one only.
    expect(pendingForTrack(pending, [merge], 4, 7, 100)).toBe(true);
    expect(pendingForTrack(pending, [merge], 2, 3, 101)).toBe(true);
    expect(pendingForTrack(pending, [merge], 4, 7, 101)).toBe(false);
  });

  test('a vertex of 17 significant digits comes back from the engine 1 ULP off: matched within a micrometre, it still clears (C1)', () => {
    // A vertex as the pointer gives it, and as the engine echoes it.
    const e = 1008.6588373062195;
    expect(JSON.stringify(e)).toBe('1008.6588373062195');
    expect(engineParse('1008.6588373062195')).toBe(1008.6588373062197);
    const sent = watchAreaInput(
      'Junction west',
      [
        { e, n: 2000 },
        { e: 1600, n: 2000 },
        { e: 1600, n: 2600 },
      ],
      2,
    );
    const back = echoed(sent);
    // An exact comparison of the vertices never matches, and the input would pend for ever.
    const echoedArea = (back as { AddWatchArea: MissionArea }).AddWatchArea;
    expect(echoedArea.polygon[0].e === e).toBe(false);
    // The match within 1e-6 m clears it.
    const p = pendingAt(501, sent);
    expect(stillPending([p], [applied(501, back)])).toEqual([]);
    // A vertex a millimetre away is still another area.
    const moved = watchAreaInput(
      'Junction west',
      [
        { e: e + 0.001, n: 2000 },
        { e: 1600, n: 2000 },
        { e: 1600, n: 2600 },
      ],
      2,
    );
    expect(sameInput(sent, moved)).toBe(false);
  });

  test('vertices quantised to a centimetre come back from the engine exactly; raw pointer coordinates often do not (C1)', () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let lossyRaw = 0;
    let lossyQuantised = 0;
    for (let i = 0; i < 20_000; i++) {
      const p = { e: 1000 + 8000 * random(), n: 1000 + 8000 * random() };
      const q = quantised(p);
      expect(Math.abs(q.e - p.e)).toBeLessThanOrEqual(0.005);
      expect(Math.abs(q.n - p.n)).toBeLessThanOrEqual(0.005);
      if (engineParse(JSON.stringify(q.e)) !== q.e || engineParse(JSON.stringify(q.n)) !== q.n) lossyQuantised++;
      if (engineParse(JSON.stringify(p.e)) !== p.e) lossyRaw++;
    }
    expect(lossyQuantised).toBe(0);
    // The emulation is not vacuous: about one raw coordinate in twenty comes back changed.
    expect(lossyRaw).toBeGreaterThan(500);
  });

  test("the operator's applied areas are one walk of the log up to the tick shown (M8)", () => {
    const events = [added(500, 'west'), renamed(700), added(900, 'east')];
    expect(appliedAreas(events, 899).map((a) => a.name)).toEqual(['west']);
    expect(appliedAreas(events, 900).map((a) => a.name)).toEqual(['west', 'east']);
    expect(appliedAreas([], 900)).toEqual([]);
  });

  test('the priority button never offers the opposite of what a click sends, even when the station applies the input between two samples (N1)', () => {
    // What a click sends (`toggleHighPriority`): the opposite of the frame's live flag.
    const clickSetsHigh = (liveHigh: boolean) => !liveHigh;
    const offers = (label: string, liveHigh: boolean, when: string) => {
      if (label === 'set') expect(clickSetsHigh(liveHigh), `${when}: offers Set`).toBe(true);
      if (label === 'clear') expect(clickSetsHigh(liveHigh), `${when}: offers Clear`).toBe(false);
    };
    // Playing: the press at 0 ms; the station applies it at 150 ms, before any sample at the figures' 1 Hz
    // has landed since the press; the next sample at 1,000 ms.
    const moments = [
      { when: 'before the press', sent: false, liveHigh: false, sampledHigh: false, label: 'set' },
      { when: 'pressed', sent: true, liveHigh: false, sampledHigh: false, label: 'pending' },
      { when: 'applied, no sample yet', sent: false, liveHigh: true, sampledHigh: false, label: 'pending' },
      { when: 'the next sample', sent: false, liveHigh: true, sampledHigh: true, label: 'clear' },
    ];
    for (const m of moments) {
      const label = priorityButton({ sent: m.sent, sampled: { high: m.sampledHigh }, liveHigh: m.liveHigh });
      offers(label, m.liveHigh, m.when);
      expect(label, m.when).toBe(m.label);
    }
    // A refusal leaves the flag as it was: the offer is back at once.
    expect(priorityButton({ sent: false, sampled: { high: false }, liveHigh: false })).toBe('set');
    // Every state: an action is offered only when it is what a click does.
    for (const sent of [false, true]) {
      for (const liveHigh of [false, true]) {
        for (const high of [false, true]) offers(priorityButton({ sent, sampled: { high }, liveHigh }), liveHigh, `${sent} ${liveHigh} ${high}`);
      }
    }
  });

  test("the button's words: a pending order, while paused, says it applies on play, and while playing waits as before; at the run's end the offer stands, the button off (Task 12d B2, B3)", () => {
    expect([priorityWords('pending', false), priorityWords('pending', true)]).toEqual(['Pending · applies on play', 'Pending…']);
    expect([priorityWords('set', false), priorityWords('set', true), priorityWords('clear', false), priorityWords('clear', true)]).toEqual(['Set high priority', 'Set high priority', 'Clear high priority', 'Clear high priority']);
  });

  test('the latest event at or before a tick: what the stage has reached of the log', () => {
    const events = [added(500, 'a'), renamed(700), added(900, 'b')];
    expect([lastEventTick(events, 100), lastEventTick(events, 500), lastEventTick(events, 899), lastEventTick(events, 5000)]).toEqual([
      -1, 500, 700, 900,
    ]);
    expect(lastEventTick([], 100)).toBe(-1);
  });

  test('a vertex clicked off the tile is kept on its edge, to the centimetre (M4)', () => {
    // Valley Watch's tile: 1,024 posts of 10 m each way, 10,230 m across.
    const tile = { cols: 1024, rows: 1024, cell_m: 10 } as TerrainHeader;
    expect(drawnVertex({ e: -250.4, n: 3000.123 }, tile)).toEqual({ e: 0, n: 3000.12 });
    expect(drawnVertex({ e: 12000, n: 10500.5 }, tile)).toEqual({ e: 10230, n: 10230 });
    expect(drawnVertex({ e: 500.004, n: 600 }, tile)).toEqual({ e: 500, n: 600 });
  });

  test('an outline needs three distinct vertices that enclose some ground', () => {
    expect(placeable([{ e: 0, n: 0 }, { e: 1, n: 0 }])).toBe(false);
    expect(placeable([{ e: 0, n: 0 }, { e: 1, n: 0 }, { e: 1, n: 0 }])).toBe(false);
    // Three distinct points on one line enclose nothing.
    expect(placeable([{ e: 0, n: 0 }, { e: 50, n: 0 }, { e: 100, n: 0 }])).toBe(false);
    expect(placeable([{ e: 0, n: 0 }, { e: 1, n: 0 }, { e: Number.NaN, n: 1 }])).toBe(false);
    expect(placeable([{ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 0, n: 10 }])).toBe(true);
  });
});
