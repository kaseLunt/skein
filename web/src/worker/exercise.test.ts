import { expect, test } from 'vitest';
import { replayInputs } from '../startParams';
import type { SimEvent } from '../transport/types';
import { FakeEngine, PaddedEngine } from './fakeEngine';
import { Timeline } from './timeline';
function setup(ahead = false, sim = new FakeEngine(1000)) {
    const events: SimEvent[] = [];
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

test('packed checkpoints preserve mixed inputs, exercise marks and a branch through both restore paths', () => {
    const sim = new PaddedEngine(1000), ahead = new PaddedEngine(1000);
    let clock = 0;
    let events: SimEvent[] = [];
    const t: Timeline = new Timeline(sim, 1000, {
        frame: () => events.push(...t.takeEvents()),
        reset: (kept) => { events = kept; },
        seeked: () => {}, lookAheadFailed: (message) => { throw new Error(message); },
    }, () => clock++, ahead, 4096);
    const seek = (tick: number) => { t.seek(tick, 1); while (t.settling) t.work(Infinity); };
    const play = (ticks: number) => { t.advance(ticks); events.push(...t.takeEvents()); };
    t.exercise({ PlaceJammer: { site: { e: 500, n: 600 }, power_w: 10 } });
    play(150);
    t.input({ SetPatrolArea: { center: { e: 100, n: 200 }, radius: 300 } });
    play(150);
    t.exercise({ LiftJammer: { id: 1 } });
    t.work(Infinity); // Restart the look-ahead from a packed checkpoint with both kinds of input.
    expect(t.memory().snapshots).toBe(11);
    seek(750);
    const digest = sim.digest(), originalEvents = [...events];
    seek(50); seek(750);
    expect(sim.digest()).toBe(digest);
    expect(events).toEqual(originalEvents);
    expect(events.filter((event) => 'ExerciseInput' in event.kind)).toEqual([
        { tick: 1, kind: { ExerciseInput: { PlaceJammer: { site: { e: 500, n: 600 }, power_w: 10 } } } },
        { tick: 301, kind: { ExerciseInput: { LiftJammer: { id: 1 } } } },
    ]);
    seek(250);
    t.exercise({ LiftJammer: { id: 1 } });
    expect(t.log.all().map((entry) => entry.tick)).toEqual([1, 151, 251]);
    t.work(Infinity);
    seek(750);
    const branched = sim.digest(), branchEvents = [...events];
    expect(branched).not.toBe(digest);
    expect(events.filter((event) => 'ExerciseInput' in event.kind).map((event) => event.tick)).toEqual([1, 251]);
    seek(0); seek(750);
    expect(sim.digest()).toBe(branched);
    expect(events).toEqual(branchEvents);
    expect(t.memory().snapshotBytes).toBeLessThanOrEqual(4096);
});


/** Exercise preflight models the registry rule: a second lift is refused, including queued future inputs. */
class RegistryEngine extends FakeEngine {
  private validate(json: string, branch: boolean): void {
    super.checkExercise(json);
    const state = JSON.parse(this.digest()) as {tick: number; applied: string[]; pending: {tick: number; json: string; exercise?: boolean}[]};
    let next = 1;
    const live = new Set<number>();
    const apply = (text: string) => {
      const input = JSON.parse(text);
      if ('PlaceJammer' in input) live.add(next++);
      if ('LiftJammer' in input && !live.delete(input.LiftJammer.id)) throw new Error('source is not present');
    };
    for (const entry of state.applied) apply(entry.slice(entry.indexOf(':') + 1));
    const queue = branch ? [] : state.pending.filter((p) => p.exercise);
    queue.push({tick: state.tick + 1, json, exercise: true});
    queue.sort((a, b) => a.tick - b.tick);
    for (const entry of queue) apply(entry.json);
  }
  checkExercise(json: string): void { this.validate(json, false); }
  checkExerciseAfterBranch(json: string): void { this.validate(json, true); }
}

test('a lift after a backward seek validates the prospective branch, ignoring an obsolete queued lift', () => {
  const {sim, t, seek} = setup(false, new RegistryEngine(1000));
  t.exercise({PlaceJammer: {site: {e: 500, n: 600}, power_w: 1}});
  t.advance(10); t.takeEvents();
  t.exercise({LiftJammer: {id: 1}});
  t.advance(20); t.takeEvents();
  seek(5);
  const before = sim.digest(), log = t.log.all();
  expect(() => t.exercise({LiftJammer: {id: 999}})).toThrow('source is not present');
  expect(sim.digest()).toBe(before);
  expect(t.log.all()).toEqual(log);
  expect(() => sim.checkExercise(JSON.stringify({LiftJammer: {id: 1}}))).toThrow('source is not present');
  expect(t.exercise({LiftJammer: {id: 1}})).toBe(6);
  expect(t.log.all()).toEqual([log[0], {tick: 6, exercise: {LiftJammer: {id: 1}}}]);
  t.advance(25); t.takeEvents();
  const branch = sim.digest();
  seek(0); seek(30);
  expect(sim.digest()).toBe(branch);
});
