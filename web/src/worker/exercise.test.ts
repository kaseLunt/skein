import { expect, test } from 'vitest';
import { replayInputs } from '../startParams';
import type { SimEvent } from '../transport/types';
import { FakeEngine } from './fakeEngine';
import { Timeline } from './timeline';
function setup(ahead = false) {
    const sim = new FakeEngine(1000), events: SimEvent[] = [];
    let now = 0;
    const t: Timeline = new Timeline(sim, 1000, { frame: () => events.push(...t.takeEvents()), reset: () => { }, seeked: () => { }, lookAheadFailed: () => { } }, () => now++, ahead ? new FakeEngine(1000) : null);
    const seek = (tick: number) => { t.seek(tick, 1); for (let n = 0; t.settling && n < 10000; n++)
        t.work(now + 50); };
    return { sim, t, events, seek };
}
test('exercise placement and lift replay through seek and look-ahead with identical state and one mark each', () => {
    const { sim, t, seek } = setup(true);
    t.exercise({ PlaceJammer: { site: { e: 500, n: 600 }, power_w: 10 } });
    t.advance(30);
    t.takeEvents();
    t.exercise({ LiftJammer: { id: 1 } });
    t.advance(20);
    const state = sim.digest(), marks = t.takeEvents();
    expect(marks.filter(e => 'ExerciseInput' in e.kind)).toHaveLength(1);
    seek(0);
    seek(50);
    expect(sim.digest()).toBe(state);
    expect(t.log.all()).toHaveLength(2);
});
test('a refused exercise input preserves recorded future; an accepted one after seeking branches both log kinds', () => {
    const { sim, t, seek } = setup();
    t.exercise({ PlaceJammer: { site: { e: 500, n: 600 }, power_w: 1 } });
    t.advance(10);
    t.takeEvents();
    t.input({ SetPatrolArea: { center: { e: 100, n: 100 }, radius: 300 } });
    t.advance(10);
    t.takeEvents();
    seek(5);
    const before = sim.digest();
    expect(() => t.exercise({ PlaceJammer: { site: { e: 0, n: 0 }, power_w: 0 } })).toThrow();
    expect(sim.digest()).toBe(before);
    expect(t.log.all()).toHaveLength(2);
    t.exercise({ LiftJammer: { id: 1 } });
    expect(t.log.all()).toHaveLength(2);
    expect(t.log.all()[1]).toEqual({ tick: 6, exercise: { LiftJammer: { id: 1 } } });
});
test('replay links preserve mixed input logs and reject ambiguous entries', () => {
    const inputs = [{ tick: 3, exercise: { PlaceJammer: { site: { e: 12, n: 34 }, power_w: 1 } } }, { tick: 6, input: { SetPatrolArea: { center: { e: 0, n: 0 }, radius: 100 } } }];
    expect(replayInputs(`?inputs=${encodeURIComponent(JSON.stringify(inputs))}`)).toEqual(inputs);
    expect(() => replayInputs(`?inputs=${encodeURIComponent(JSON.stringify([{ ...inputs[0], input: inputs[1].input }]))}`)).toThrow();
});
