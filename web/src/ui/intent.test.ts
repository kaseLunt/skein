import { describe, expect, test } from 'vitest';
import { trackPriorityInput, watchAreaInput } from '../transport/inputs';
import type { MissionArea, OperatorInput, SimEvent } from '../transport/types';
import { type Pending, areaLabel, lastEventTick, pendingForTrack, placeable, sameInput, shownAreas, stillPending } from './intent';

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
const renamed = (tick: number): SimEvent => ({ tick, kind: { TrackRenamed: { old: { origin: 1, seq: 1 }, new: { origin: 1, seq: 2 } } } });

let ids = 0;
const pendingAt = (tick: number | null, input: OperatorInput): Pending => ({ id: ++ids, tick, input });

describe('operator intent in the view (spec §7.5)', () => {
  test("areas are the scenario's, those applied by the tick shown, and those pending", () => {
    const events = [added(500, 'west'), renamed(700), added(900, 'east')];
    const pending = [pendingAt(1200, { AddWatchArea: square('north') })];
    const at = (tick: number) => shownAreas([square('scenario')], events, tick, pending).map((a) => `${a.area.name}:${a.state}`);
    expect(at(1000)).toEqual(['scenario:scenario', 'west:applied', 'east:applied', 'north:pending']);
    // After a seek back to 600 the later area is not drawn: on this timeline it has not happened yet.
    expect(at(600)).toEqual(['scenario:scenario', 'west:applied', 'north:pending']);
  });

  test('an applied area reads its priority, a pending one says it is pending', () => {
    expect(areaLabel({ area: square('North arm', 2), state: 'applied' })).toBe('North arm · P2');
    expect(areaLabel({ area: square('Junction west', 1), state: 'pending' })).toBe('Junction west · pending');
    expect(areaLabel({ area: square('Junction watch', 2), state: 'scenario' })).toBe('Junction watch · P2');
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
    expect(pendingForTrack(pending, 4, 7)).toBe(true);
    expect(pendingForTrack(pending, 4, 8)).toBe(false);
  });

  test('the latest event at or before a tick: what the stage has reached of the log', () => {
    const events = [added(500, 'a'), renamed(700), added(900, 'b')];
    expect([lastEventTick(events, 100), lastEventTick(events, 500), lastEventTick(events, 899), lastEventTick(events, 5000)]).toEqual([
      -1, 500, 700, 900,
    ]);
    expect(lastEventTick([], 100)).toBe(-1);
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
