import { describe, expect, test } from 'vitest';
import type { OperatorInput, SimEvent } from '../transport/types';
import { FakeEngine, PaddedEngine } from './fakeEngine';
import { SNAPSHOT_INTERVAL } from './session';
import { packSnapshot } from './snapshotCodec';
import { LOOP_MS, PROGRESS_MS, SLICE_MS, Timeline } from './timeline';

/** One snapshot interval, ticks: the tests write their ticks in it. */
const I = SNAPSHOT_INTERVAL;

const patrol = (e: number): OperatorInput => ({ SetPatrolArea: { center: { e, n: 0 }, radius: 10 } });

type Posted = { frame: number; preview: boolean } | { seeked: number[] } | { reset: number };

/** A frame as posted: its tick, whether it is a preview, and the clock's reading when it was posted. */
interface Shown {
  tick: number;
  preview: boolean;
  at: number;
}

/**
 * A timeline over a `FakeEngine`, with what the worker would post: every frame (its tick, and
 * whether it is a preview), every settled seek and branch, and the event log the view would hold
 * (each frame's events appended, a branch's log replacing it). Its clock ticks once per reading;
 * `shown` keeps each frame with the clock's reading when it was posted, and `wait` moves the clock
 * on without a reading. With `ahead`, a second engine is the look-ahead (`true` for a `FakeEngine`),
 * and `notices` keeps what the timeline reports of its failure; `budget` is the snapshot budget.
 */
function session(duration = 50 * I, opts: { sim?: FakeEngine; ahead?: boolean | FakeEngine; budget?: number } = {}) {
  const sim = opts.sim ?? new FakeEngine(duration);
  const ahead = opts.ahead === true ? new FakeEngine(duration) : opts.ahead || null;
  const posted: Posted[] = [];
  const shown: Shown[] = [];
  const notices: string[] = [];
  let log: SimEvent[] = [];
  let clock = 0;
  const t: Timeline = new Timeline(
    sim,
    duration,
    {
      frame: (_ms, _stepped, preview) => {
        log = [...log, ...t.takeEvents()];
        posted.push({ frame: t.tick, preview });
        shown.push({ tick: t.tick, preview, at: clock });
      },
      seeked: (ids) => posted.push({ seeked: ids }),
      reset: (events, tick) => {
        log = [...events];
        posted.push({ reset: tick });
      },
      lookAheadFailed: (message) => notices.push(message),
    },
    () => clock++,
    ahead,
    opts.budget,
  );
  return {
    sim,
    ahead,
    t,
    posted,
    shown,
    notices,
    events: () => log,
    /** Playback: step `n` ticks and post the frame, as the worker's loop does. */
    play(n: number) {
      const stepped = t.advance(n);
      if (stepped > 0) t.takeEvents().forEach((e) => log.push(e));
    },
    /** Seek and let it settle. */
    seek(tick: number, id = 1) {
      t.seek(tick, id);
      while (t.settling) t.work(Number.POSITIVE_INFINITY);
    },
    /** Let a settling seek, or else the look-ahead, step for about `steps` ticks. */
    workFor(steps: number) {
      t.work(clock + steps);
    },
    /** Time passes, `ms` on the clock, with nothing done. */
    wait(ms: number) {
      clock += ms;
    },
  };
}

/** A run straight from the start to `to` with `inputs` scheduled up front: its state and its events. */
function direct(inputs: { tick: number; input: OperatorInput }[], to: number) {
  const d = new FakeEngine();
  for (const i of inputs) d.scheduleInput(BigInt(i.tick), JSON.stringify(i.input));
  while (Number(d.tick()) < to) d.step();
  return { digest: d.digest(), events: JSON.parse(d.drainEventsJson()) as SimEvent[] };
}

describe('seeking', () => {
  test('shows the snapshot it starts from at once, then lands on the exact tick', () => {
    const s = session();
    s.play(30 * I);
    s.posted.length = 0;
    s.t.seek(17 * I + 77, 9);
    // At once: the snapshot at 17 intervals, as a preview; nothing has landed.
    expect(s.posted).toEqual([{ frame: 17 * I, preview: true }]);
    expect(s.t.settling).toBe(true);
    while (s.t.settling) s.t.work(Number.POSITIVE_INFINITY);
    expect(s.posted).toEqual([{ frame: 17 * I, preview: true }, { frame: 17 * I + 77, preview: false }, { seeked: [9] }]);
    expect(s.sim.digest()).toBe(direct([], 17 * I + 77).digest);
  });

  test('a later seek takes over one on its way, and both resolve when it lands', () => {
    const s = session();
    s.play(30 * I);
    s.posted.length = 0;
    s.t.seek(17 * I + 77, 1);
    // Past the frame gate, so the next seek's preview posts at once, and short of a progress frame.
    s.workFor((LOOP_MS + PROGRESS_MS) / 2);
    expect(s.t.settling).toBe(true);
    s.t.seek(29 * I + 50, 2);
    while (s.t.settling) s.t.work(Number.POSITIVE_INFINITY);
    expect(s.posted).toEqual([
      { frame: 17 * I, preview: true },
      { frame: 29 * I, preview: true },
      { frame: 29 * I + 50, preview: false },
      { seeked: [1, 2] },
    ]);
    expect(s.sim.digest()).toBe(direct([], 29 * I + 50).digest);
  });

  test('a later seek ahead of the engine, and after the snapshot it would restore, continues from where the engine stands', () => {
    const s = session();
    s.play(30 * I);
    s.t.seek(17 * I + 10, 1);
    while (s.t.settling) s.t.work(Number.POSITIVE_INFINITY);
    s.t.seek(17 * I + 50, 2);
    s.workFor(10);
    const before = s.sim.steps;
    const at = s.t.tick;
    expect(at).toBeGreaterThan(17 * I + 10);
    s.posted.length = 0;
    s.t.seek(17 * I + 90, 3);
    while (s.t.settling) s.t.work(Number.POSITIVE_INFINITY);
    // No restore, no preview: only the ticks from where it stood to the new target.
    expect(s.posted).toEqual([{ frame: 17 * I + 90, preview: false }, { seeked: [2, 3] }]);
    expect(s.sim.steps - before).toBe(17 * I + 90 - at);
    expect(s.sim.digest()).toBe(direct([], 17 * I + 90).digest);
  });

  test('a seek to where the engine stands lands at once and steps nothing', () => {
    const s = session();
    s.play(12 * I + 34);
    const before = s.sim.steps;
    s.posted.length = 0;
    s.t.seek(12 * I + 34, 5);
    expect(s.posted).toEqual([{ frame: 12 * I + 34, preview: false }, { seeked: [5] }]);
    expect([s.t.settling, s.sim.steps - before]).toEqual([false, 0]);
  });

  test("a seek onto a snapshot's own tick, with the frame gate open, restores it and posts only the landing frame", () => {
    const s = session();
    s.play(30 * I);
    // A landing shuts the gate; the wait opens it again.
    s.seek(20 * I + 50);
    s.wait(LOOP_MS);
    const before = s.sim.steps;
    s.posted.length = 0;
    s.t.seek(17 * I, 4);
    expect(s.posted).toEqual([{ frame: 17 * I, preview: false }, { seeked: [4] }]);
    expect([s.t.settling, s.sim.steps - before]).toEqual([false, 0]);
    expect(s.sim.digest()).toBe(direct([], 17 * I).digest);
  });

  test('a seek back replays the logged inputs and equals a direct run; its log keeps each tick once', () => {
    const s = session();
    s.play(I);
    const tick = s.t.input(patrol(1));
    s.play(29 * I);
    s.seek(I + 50);
    expect(s.sim.digest()).toBe(direct([{ tick, input: patrol(1) }], I + 50).digest);
    s.seek(26 * I);
    expect(s.sim.digest()).toBe(direct([{ tick, input: patrol(1) }], 26 * I).digest);
    // Ticks re-simulated by the seeks were logged once, on the way to 30 intervals.
    expect(s.events()).toEqual(direct([{ tick, input: patrol(1) }], 30 * I).events);
  });

  test('a seek ahead of the simulated horizon logs the events of every tick it passes', () => {
    const s = session();
    s.play(5 * I);
    s.seek(23 * I + 45);
    expect(s.t.events.horizon).toBe(23 * I + 45);
    expect(s.events()).toEqual(direct([], 23 * I + 45).events);
  });

  test('clamps the target into the run', () => {
    const end = 6 * I;
    const s = session(end);
    s.seek(10 * end);
    expect(s.t.tick).toBe(end);
    s.seek(-5);
    expect(s.t.tick).toBe(0);
  });

  test(`snapshots are taken every ${SNAPSHOT_INTERVAL} ticks, by playback and by seeks alike`, () => {
    const s = session();
    s.play(2 * I + 50);
    s.seek(4 * I + 20);
    expect([...s.t.snapshotTicks()].sort((a, b) => a - b)).toEqual([0, I, 2 * I, 3 * I, 4 * I]);
  });
});

describe('the frames a seek posts', () => {
  test(`previews from successive seeks post at most one per ${LOOP_MS} ms of the clock; the landing frame follows them`, () => {
    const s = session();
    s.play(30 * I);
    s.posted.length = 0;
    s.shown.length = 0;
    // A drag back across the snapshots, a seek per input event a few ms apart: each restores an
    // earlier snapshot, and each would post its preview.
    const ids: number[] = [];
    for (let k = 1; k <= 20; k++) {
      s.t.seek((30 - k) * I + 50, k);
      ids.push(k);
      s.workFor(4);
    }
    const previews = s.shown.filter((f) => f.preview);
    expect(previews.length).toBeGreaterThan(1);
    expect(previews.length).toBeLessThan(ids.length);
    for (let i = 1; i < previews.length; i++) expect(previews[i].at - previews[i - 1].at).toBeGreaterThanOrEqual(LOOP_MS);
    while (s.t.settling) s.t.work(Number.POSITIVE_INFINITY);
    expect(s.posted.slice(-2)).toEqual([{ frame: 10 * I + 50, preview: false }, { seeked: ids }]);
    expect(s.sim.digest()).toBe(direct([], 10 * I + 50).digest);
  });

  test("a seek's preview due within the frame gate is owed, never dropped: it posts at the first slice end the gate allows", () => {
    const s = session();
    s.play(10 * I);
    s.seek(5 * I + 50);
    s.wait(LOOP_MS);
    s.shown.length = 0;
    // Far past the horizon: the snapshot at 10 intervals at once, then until a progress preview posts.
    s.t.seek(40 * I + 50, 1);
    while (s.shown.length < 2) s.workFor(SLICE_MS);
    const progress = s.shown[1];
    expect(s.shown[0]).toMatchObject({ tick: 10 * I, preview: true });
    expect(progress.preview).toBe(true);
    expect(progress.tick).toBeGreaterThan(10 * I);
    // Within the gate, a seek back: it restores an earlier snapshot, and its preview is owed. The
    // view still shows the progress frame, ticks ahead of the engine.
    const shown = s.shown.length;
    s.t.seek(3 * I + 90, 2);
    expect(s.shown.length).toBe(shown);
    let slices = 0;
    while (s.shown.length === shown) {
      s.workFor(SLICE_MS);
      slices++;
    }
    const owed = s.shown[shown];
    // The restored run, as a preview, at the first slice end at least LOOP_MS after the progress
    // frame: not at the next progress frame, nor at the landing.
    expect(owed.preview).toBe(true);
    expect(owed.tick).toBeGreaterThanOrEqual(3 * I);
    expect(owed.tick).toBeLessThan(3 * I + 90);
    expect(owed.at - progress.at).toBeGreaterThanOrEqual(LOOP_MS);
    expect(owed.at - progress.at - LOOP_MS).toBeLessThanOrEqual(SLICE_MS + 2);
    expect(slices).toBeGreaterThan(0);
    while (s.t.settling) s.workFor(SLICE_MS);
    expect(s.posted.slice(-2)).toEqual([{ frame: 3 * I + 90, preview: false }, { seeked: [1, 2] }]);
    expect(s.sim.digest()).toBe(direct([], 3 * I + 90).digest);
  });

  test(`a landing due within ${LOOP_MS} ms of the last frame is owed: the seek settles on until its frame posts, and a seek meanwhile takes it over`, () => {
    const s = session();
    s.play(30 * I);
    s.posted.length = 0;
    s.shown.length = 0;
    // The preview at once, then a few ticks: on the target well within the gate.
    s.t.seek(29 * I + 5, 1);
    s.workFor(SLICE_MS);
    expect([s.t.tick, s.t.settling]).toEqual([29 * I + 5, true]);
    expect(s.posted).toEqual([{ frame: 29 * I, preview: true }]);
    // Not landed: an input still waits, and a query waits for the frame.
    expect(() => s.t.input(patrol(1))).toThrow('while a seek settles');
    const answered: number[] = [];
    s.t.whenShown(() => answered.push(s.posted.length));
    // A seek meanwhile takes it over, as before a landing, and its waiter joins.
    s.t.seek(29 * I + 8, 2);
    while (s.t.settling) s.workFor(SLICE_MS);
    expect(s.posted).toEqual([{ frame: 29 * I, preview: true }, { frame: 29 * I + 8, preview: false }, { seeked: [1, 2] }]);
    const [preview, landing] = s.shown;
    expect(landing.at - preview.at).toBeGreaterThanOrEqual(LOOP_MS);
    // The query, after the landing frame and its answers.
    expect(answered).toEqual([3]);
  });

  test(`a burst of seeks 1 ms apart posts the seek's frames at most one per ${LOOP_MS} ms, and answers each seek after its frame`, () => {
    const s = session();
    s.play(30 * I);
    s.posted.length = 0;
    s.shown.length = 0;
    // Back and forth, some on a snapshot's own tick (which lands at once), some within reach of the
    // engine (which continues), some behind it (which restores).
    const targets = [20 * I + 50, 20 * I, 25 * I + 10, 12 * I, 12 * I + 3, 28 * I, 5 * I + 70, 5 * I + 71, 18 * I, 18 * I + 40, 7 * I, 7 * I + 1, 22 * I + 60];
    targets.forEach((to, k) => {
      s.t.seek(to, k + 1);
      s.wait(1);
    });
    while (s.t.settling) s.workFor(SLICE_MS);
    for (let i = 1; i < s.shown.length; i++) expect(s.shown[i].at - s.shown[i - 1].at).toBeGreaterThanOrEqual(LOOP_MS);
    // Each seek answered once, right after the landing frame on the last target it waited for.
    const answers = s.posted.flatMap((p, i) => ('seeked' in p ? [{ ids: p.seeked, after: s.posted[i - 1] }] : []));
    expect(answers.flatMap((a) => a.ids).sort((a, b) => a - b)).toEqual(targets.map((_, k) => k + 1));
    for (const a of answers) expect(a.after).toEqual({ frame: targets[Math.max(...a.ids) - 1], preview: false });
    expect(s.sim.digest()).toBe(direct([], targets[targets.length - 1]).digest);
  });

  test('a query that arrives while a frame is owed is answered only after that frame, from the state it shows', () => {
    const s = session();
    s.play(30 * I);
    s.t.seek(20 * I + 50, 1);
    s.posted.length = 0;
    // Within the gate, a seek back: its preview is owed, and the view still shows the one at 20 intervals.
    s.t.seek(10 * I + 50, 2);
    expect(s.posted).toEqual([]);
    const answers: { tick: number; after: Posted[] }[] = [];
    const ask = () => s.t.whenShown(() => answers.push({ tick: s.t.tick, after: [...s.posted] }));
    ask();
    expect(answers).toEqual([]);
    while (s.posted.length === 0) s.workFor(SLICE_MS);
    // Answered right after the owed preview, at the tick it shows.
    const preview = s.posted[0] as { frame: number; preview: boolean };
    expect(preview.preview).toBe(true);
    expect(answers).toEqual([{ tick: preview.frame, after: [preview] }]);
    // With no frame owed, at once.
    ask();
    expect(answers).toHaveLength(2);
  });

  test(`a long settle shows its progress, a preview at most every ${PROGRESS_MS} ms of the clock, and lands on an exact frame`, () => {
    const s = session();
    s.play(10 * I);
    s.seek(5 * I + 50);
    // Past the frame gate after that landing, so the next preview posts at once.
    s.wait(LOOP_MS);
    s.posted.length = 0;
    s.shown.length = 0;
    // Far past the horizon: from the snapshot there, thousands of ticks to simulate, in the
    // worker's slices.
    const target = 40 * I + 50;
    s.t.seek(target, 1);
    while (s.t.settling) s.workFor(SLICE_MS);
    const landing = s.shown[s.shown.length - 1];
    const previews = s.shown.slice(0, -1);
    expect(previews[0]).toMatchObject({ tick: 10 * I, preview: true });
    expect(previews.length).toBeGreaterThan(10);
    expect(previews.every((f) => f.preview)).toBe(true);
    // One at most every PROGRESS_MS after the first, each further on toward the target.
    for (let i = 1; i < previews.length; i++) {
      expect(previews[i].at - previews[i - 1].at).toBeGreaterThanOrEqual(PROGRESS_MS);
      expect(previews[i].tick).toBeGreaterThan(previews[i - 1].tick);
    }
    expect(landing).toMatchObject({ tick: target, preview: false });
    expect(s.posted[s.posted.length - 1]).toEqual({ seeked: [1] });
    expect(s.sim.digest()).toBe(direct([], target).digest);
    // The progress frames carried the events of the ticks they passed, each once.
    expect(s.events()).toEqual(direct([], target).events);
  });
});

describe('operator inputs', () => {
  test('an input after a seek back branches: the old future, its snapshots and its events go', () => {
    const s = session();
    s.play(30 * I);
    s.seek(10 * I);
    s.posted.length = 0;
    const tick = s.t.input(patrol(2));
    expect(tick).toBe(10 * I + 1);
    expect(s.posted).toEqual([{ reset: 10 * I }]);
    expect(s.t.events.horizon).toBe(10 * I);
    expect(Math.max(...s.t.snapshotTicks())).toBe(10 * I);
    s.seek(20 * I);
    const straight = direct([{ tick, input: patrol(2) }], 20 * I);
    expect(s.sim.digest()).toBe(straight.digest);
    expect(s.events()).toEqual(straight.events);
  });

  test('an input at the horizon after a seek does not branch, and one still pending for the next tick stays', () => {
    const s = session();
    s.play(30 * I);
    const x = s.t.input(patrol(1));
    s.seek(30 * I);
    s.posted.length = 0;
    const y = s.t.input(patrol(2));
    expect([x, y]).toEqual([30 * I + 1, 30 * I + 1]);
    expect(s.posted).toEqual([]);
    s.seek(30 * I + 10);
    const straight = direct(
      [
        { tick: 30 * I + 1, input: patrol(1) },
        { tick: 30 * I + 1, input: patrol(2) },
      ],
      30 * I + 10,
    );
    expect(s.sim.digest()).toBe(straight.digest);
  });

  test('an input the engine refuses changes nothing, even behind the horizon', () => {
    const s = session();
    s.play(30 * I);
    s.seek(10 * I);
    expect(() => s.t.input({ SetPatrolArea: { center: { e: 0, n: 0 }, radius: 0 } })).toThrow('radius must be positive');
    expect([s.t.events.horizon, Math.max(...s.t.snapshotTicks())]).toEqual([30 * I, 30 * I]);
    // The old future is still the timeline: a later input there branches from it.
    s.seek(20 * I);
    expect(s.sim.digest()).toBe(direct([], 20 * I).digest);
  });

  test('an input while a seek settles is refused: the worker holds it back until the seek lands', () => {
    const s = session();
    s.play(30 * I);
    s.t.seek(17 * I + 77, 1);
    expect(() => s.t.input(patrol(1))).toThrow('while a seek settles');
  });
});

/** A look-ahead engine that traps, as a WebAssembly trap would, when it would step to tick `at`. */
class TrappingEngine extends FakeEngine {
  constructor(
    duration: number,
    private readonly at: number,
  ) {
    super(duration);
  }

  override step(): void {
    if (Number(this.tick()) + 1 === this.at) throw new Error('unreachable executed');
    super.step();
  }
}

describe('the look-ahead', () => {
  test('adds snapshots past the horizon, so a seek ahead re-simulates less than one interval', () => {
    const s = session(50 * I, { ahead: true });
    s.play(I);
    s.workFor(30 * I);
    expect(s.t.memory()).toMatchObject({ horizon: I, reach: 31 * I });
    const before = s.sim.steps;
    s.posted.length = 0;
    s.seek(29 * I + 50);
    expect(s.posted).toEqual([{ frame: 29 * I, preview: true }, { frame: 29 * I + 50, preview: false }, { seeked: [1] }]);
    expect(s.sim.steps - before).toBe(50);
    const straight = direct([], 29 * I + 50);
    expect(s.sim.digest()).toBe(straight.digest);
    // The ticks it passed over joined the log with the events the look-ahead logged for them.
    expect(s.events()).toEqual(straight.events);
    expect(s.t.events.horizon).toBe(29 * I + 50);
  });

  test('keeps its events apart until the timeline reaches them, and the log holds each tick once', () => {
    const s = session(50 * I, { ahead: true });
    s.play(I);
    s.workFor(20 * I);
    expect(Math.max(...s.events().map((e) => e.tick))).toBeLessThanOrEqual(I);
    s.play(19 * I);
    expect(s.events()).toEqual(direct([], 20 * I).events);
  });

  test('an input discards its snapshots and events, and it starts again from the horizon with the input', () => {
    const s = session(50 * I, { ahead: true });
    s.play(I);
    s.workFor(15 * I);
    const tick = s.t.input(patrol(3));
    expect(Math.max(...s.t.snapshotTicks())).toBe(I);
    expect(s.t.memory().reach).toBe(I);
    s.workFor(15 * I);
    expect(s.t.memory().reach).toBe(16 * I);
    s.seek(14 * I + 50);
    const straight = direct([{ tick, input: patrol(3) }], 14 * I + 50);
    expect(s.sim.digest()).toBe(straight.digest);
    expect(s.events()).toEqual(straight.events);
  });

  test('starts again from the horizon once playback has passed it', () => {
    const s = session(50 * I, { ahead: true });
    s.play(I);
    s.workFor(2 * I);
    s.play(10 * I);
    expect(s.t.memory()).toMatchObject({ horizon: 11 * I, reach: 11 * I });
    const before = s.ahead!.steps;
    s.workFor(50);
    // From the snapshot at 11 intervals, not from where it stood at 3.
    expect(s.ahead!.tick()).toBe(BigInt(11 * I + s.ahead!.steps - before));
    expect(s.t.memory().reach).toBeGreaterThan(11 * I);
  });

  test('catches up with a horizon between snapshots, however few ticks a slice steps', () => {
    const s = session(50 * I, { ahead: true });
    s.play(10 * I + 50);
    // Slices of 20 ticks from the snapshot at 10 intervals: the third reaches past the horizon.
    for (let i = 0; i < 5; i++) s.workFor(20);
    expect(s.t.memory().reach).toBeGreaterThan(10 * I + 50);
    expect(s.ahead!.steps).toBe(5 * 20);
  });

  test('stops at the end of the run', () => {
    const s = session(6 * I, { ahead: true });
    s.workFor(50 * I);
    expect(s.t.memory().reach).toBe(6 * I);
    const before = s.ahead!.steps;
    s.workFor(I);
    expect(s.ahead!.steps).toBe(before);
  });

  test('never runs while a seek settles, and posts no frame of its own', () => {
    const s = session(50 * I, { ahead: true });
    s.play(10 * I);
    s.posted.length = 0;
    s.t.seek(40 * I + 50, 1);
    while (s.t.settling) s.workFor(SLICE_MS);
    expect(s.ahead!.steps).toBe(0);
    const frames = s.posted.length;
    s.workFor(5 * I);
    expect(s.ahead!.steps).toBeGreaterThan(0);
    expect(s.posted).toHaveLength(frames);
  });

  test('what a seek promotes when it restores a look-ahead snapshot stands when a later seek takes it over', () => {
    const s = session(50 * I, { ahead: true });
    s.play(I);
    s.workFor(30 * I);
    // Restores the look-ahead's snapshot at 29 intervals: the ticks up to it join the timeline.
    s.t.seek(29 * I + 50, 1);
    expect(s.t.events.horizon).toBe(29 * I);
    // Taken over on its way, back to 5 intervals.
    s.t.seek(5 * I, 2);
    while (s.t.settling) s.workFor(SLICE_MS);
    expect(s.posted.slice(-2)).toEqual([{ frame: 5 * I, preview: false }, { seeked: [1, 2] }]);
    expect(s.t.events.horizon).toBe(29 * I);
    expect(s.events()).toEqual(direct([], 29 * I).events);
    // So an input there is behind the horizon, and branches.
    s.posted.length = 0;
    const tick = s.t.input(patrol(4));
    expect(s.posted).toEqual([{ reset: 5 * I }]);
    s.seek(8 * I);
    expect(s.sim.digest()).toBe(direct([{ tick, input: patrol(4) }], 8 * I).digest);
  });

  test('its first error turns it off and is reported once, with what it simulated; playback and seeks go on', () => {
    const s = session(50 * I, { ahead: new TrappingEngine(50 * I, 2 * I + 50) });
    s.play(I);
    // It stores its snapshot at 2 intervals, then traps.
    s.workFor(5 * I);
    expect(s.notices).toEqual([expect.stringContaining('unreachable executed')]);
    expect(s.t.memory()).toMatchObject({ horizon: I, reach: I });
    expect(Math.max(...s.t.snapshotTicks())).toBe(I);
    const steps = s.ahead!.steps;
    s.workFor(5 * I);
    expect(s.ahead!.steps).toBe(steps);
    expect(s.notices).toHaveLength(1);
    s.play(10 * I);
    s.seek(25 * I + 50);
    const straight = direct([], 25 * I + 50);
    expect(s.sim.digest()).toBe(straight.digest);
    expect(s.events()).toEqual(straight.events);
    expect(s.notices).toHaveLength(1);
  });
});

describe('the snapshot budget', () => {
  test('keeps every independently packed checkpoint and restores look-ahead and covered seeks exactly', () => {
    const s = session(120 * I, { sim: new PaddedEngine(), ahead: new PaddedEngine(), budget: 64 * 1024 });
    s.play(30 * I);
    s.workFor(120 * I);
    const kept = [...s.t.snapshotTicks()].sort((a, b) => a - b);
    expect(kept).toEqual(Array.from({ length: 121 }, (_, i) => i * I));
    expect(kept.length * s.sim.snapshot().length).toBeGreaterThan(s.t.memory().budgetBytes);
    expect(s.t.memory().snapshotBytes).toBeLessThan(s.t.memory().budgetBytes);
    // Promote a packed look-ahead checkpoint, then restore earlier checkpoints. Each covered
    // seek needs fewer than 100 ticks of simulation, regardless of its distance from the playhead.
    for (const to of [11777, 1050, 2199, 1777, 2950, 1399]) {
      const before = s.sim.steps;
      s.seek(to);
      expect(s.sim.steps - before).toBeLessThan(I);
      expect(s.sim.digest()).toBe(direct([], to).digest);
      expect(s.events().filter((event) => event.tick <= to)).toEqual(direct([], to).events);
    }
  });

  test('charges replacement checkpoints once and counts owned encoded buffers', () => {
    const s = session(1000, { sim: new PaddedEngine() });
    s.sim.scheduleInput(1n, JSON.stringify(patrol(17)));
    const replacement = s.sim.snapshot();
    // Exercise replacement directly: normal stepping avoids storing an already retained tick.
    const store = Reflect.get(s.t, 'store') as (tick: number, bytes: Uint8Array) => void;
    store.call(s.t, 0, replacement);
    store.call(s.t, 0, replacement);
    expect(s.t.memory().snapshots).toBe(1);
    expect(s.t.memory().snapshotBytes).toBe(packSnapshot(replacement).bytes.byteLength);
    expect(s.t.memory().snapshotBytes).toBeLessThan(replacement.byteLength);
  });

  test('still thins packed checkpoints under a smaller budget and restores exactly', () => {
    const budget = 6 * packSnapshot(new PaddedEngine().snapshot()).bytes.byteLength;
    const s = session(50 * I, { sim: new PaddedEngine(), budget });
    s.play(30 * I);
    expect(s.t.memory().snapshots).toBeLessThan(31);
    expect([...s.t.snapshotTicks()]).toContain(0);
    expect(s.t.memory().snapshotBytes).toBeLessThanOrEqual(budget);
    s.seek(3 * I + 70);
    expect(s.sim.digest()).toBe(direct([], 3 * I + 70).digest);
    expect(s.events().filter((event) => event.tick <= 3 * I + 70)).toEqual(direct([], 3 * I + 70).events);
  });

  test('thins snapshots with distance from the playhead to fit it, keeping tick 0', () => {
    const size = new FakeEngine().snapshot().length;
    const s = session(50 * I, { budget: 12 * size });
    s.play(30 * I);
    const kept = [...s.t.snapshotTicks()].sort((a, b) => a - b);
    const m = s.t.memory();
    expect(m.snapshotBytes).toBeLessThanOrEqual(m.budgetBytes);
    expect(m.snapshots).toBe(kept.length);
    expect(kept[0]).toBe(0);
    // Dense near the playhead, sparser farther back; fewer than the 31 from 0 to 30 intervals.
    expect(kept).toEqual(expect.arrayContaining([28 * I, 29 * I, 30 * I]));
    expect(kept.length).toBeLessThan(31);
    const gaps = kept.slice(1).map((t, i) => t - kept[i]);
    expect(gaps[0]).toBeGreaterThan(gaps[gaps.length - 1]);
  });

  test('a seek from a thinned snapshot still lands exactly', () => {
    const size = new FakeEngine().snapshot().length;
    const s = session(50 * I, { budget: 12 * size });
    s.play(30 * I);
    s.seek(3 * I + 70);
    expect(s.sim.digest()).toBe(direct([], 3 * I + 70).digest);
    expect(s.t.memory().snapshotBytes).toBeLessThanOrEqual(12 * size);
  });
});

describe('seeded checkpoints', () => {
  function bakeCheckpoint(tick: number) {
    const e = new FakeEngine();
    while (Number(e.tick()) < tick) e.step();
    return {
      snapshot: packSnapshot(e.snapshot()),
      events: JSON.parse(e.drainEventsJson()) as SimEvent[],
      digest: e.digest(),
    };
  }

  test('seeking to a seeded checkpoint restores it with zero simulation steps and exact events', () => {
    const target = 2 * I + 50;
    const baked = bakeCheckpoint(target);
    const s = session(50 * I);
    s.t.seedCheckpoint(target, baked.snapshot, baked.events);
    const stepsBefore = s.sim.steps;
    s.posted.length = 0;
    s.seek(target, 7);
    expect(s.sim.steps - stepsBefore).toBe(0);
    expect(s.t.tick).toBe(target);
    expect(s.t.events.horizon).toBe(target);
    expect(s.sim.digest()).toBe(baked.digest);
    expect(s.events()).toEqual(baked.events);
    expect(s.posted).toEqual([{ frame: target, preview: false }, { seeked: [7] }]);
  });

  test('look-ahead work before the initial seek does not clobber seeded checkpoint events, and resumes from the checkpoint after landing', () => {
    const target = 3 * I + 30;
    const baked = bakeCheckpoint(target);
    const s = session(50 * I, { ahead: true });
    s.t.seedCheckpoint(target, baked.snapshot, baked.events);
    // Initial look-ahead runs at tick 0 before the seek arrives.
    s.workFor(50);
    expect(s.t.events.horizon).toBe(0);
    const stepsBefore = s.sim.steps;
    s.seek(target, 3);
    expect(s.sim.steps - stepsBefore).toBe(0);
    expect(s.sim.digest()).toBe(baked.digest);
    expect(s.events()).toEqual(baked.events);
    // Next look-ahead pass restarts from the restored checkpoint instead of re-simulating from 0.
    const aheadBefore = s.ahead!.steps;
    s.workFor(20);
    expect(Number(s.ahead!.tick())).toBe(target + (s.ahead!.steps - aheadBefore));
  });

  test('a live input before seeking discards the seeded checkpoint', () => {
    const target = 2 * I + 50;
    const baked = bakeCheckpoint(target);
    const s = session(50 * I);
    s.t.seedCheckpoint(target, baked.snapshot, baked.events);
    const tick = s.t.input(patrol(9));
    s.seek(target);
    const straight = direct([{ tick, input: patrol(9) }], target);
    expect(s.sim.digest()).toBe(straight.digest);
    expect(s.events()).toEqual(straight.events);
  });
});
