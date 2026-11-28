import { decodeEvents } from '../transport/decode';
import type { ExerciseInput, OperatorInput, RecordedInput, SimEvent, WorkerMemory } from '../transport/types';
import { clampTick } from '../transport/ticks';
import { EventLog, InputLog, SNAPSHOT_INTERVAL, planSeek, thinSnapshots } from './session';
import { packSnapshot, unpackSnapshot, type RetainedSnapshot } from './snapshotCodec';

/**
 * The worker's frame interval, ms: its loop posts at most one frame per interval, and so does a
 * seek, through the frame gate (`Timeline`), whatever the frame: its preview, its progress or its
 * landing (a slider drag sends a seek per input event). Controller ruling R5: 17 ms (not the plan's
 * 16 ms), so the worker posts at most ~59 frames a second, keeping within spec §4.3's "at most 60
 * frames per second".
 */
export const LOOP_MS = 17;
/** How long a seek settles before the worker reads its messages again, ms: a later seek can take over. */
export const SLICE_MS = 8;
/**
 * While a seek settles, it shows its progress, a preview of the tick it has reached, at most once
 * per this many ms after its last frame, so the scene moves toward the target (spec §8.2: a seek
 * beyond the simulated horizon shows its progress).
 */
export const PROGRESS_MS = 100;

/** What the timeline drives. `WasmSim` has all of it; ticks are `u64`, so `bigint` here. */
export interface Engine {
  tick(): bigint;
  step(): void;
  snapshot(): Uint8Array;
  loadSnapshot(bytes: Uint8Array): void;
  clearPendingInputs(): void;
  scheduleInput(tick: bigint, inputJson: string): void;
  checkInput(inputJson: string): void;
  applyInput(inputJson: string): bigint;
  checkExercise(json: string): void;
  checkExerciseAfterBranch(json: string): void;
  inject(json: string): bigint;
  scheduleExercise(tick: bigint, json: string): void;
  drainEventsJson(): string;
}

/** What the timeline asks the worker to post. */
export interface TimelineOut {
  /**
   * A frame of the engine's state now. `ticksStepped` 0 marks a start or seek frame, which the
   * view snaps to; `preview` marks a frame of a seek on its way: the snapshot it starts from, shown
   * before it settles, and the ticks it reaches as it settles.
   */
  frame(stepMs: number, ticksStepped: number, preview: boolean): void;
  /** The seeks with these request ids have settled on the tick of the frame just posted. */
  seeked(requestIds: number[]): void;
  /** A branch at `tick` discarded every later event; `events` is the log that remains. */
  reset(events: SimEvent[], tick: number): void;
  /**
   * The look-ahead failed, with `message`: it is off for the rest of the session, and what it
   * simulated past the horizon is discarded. Not the run's error: playback and seeks go on without
   * it. A genuine engine panic is deterministic, though: playback, or a seek, that reaches the same
   * tick traps there too, so this defers that error to the tick rather than avoiding it.
   */
  lookAheadFailed(message: string): void;
}

/**
 * The session's timeline, in the worker: the engine at the playhead, its snapshots, the operator
 * input log and the event log. A seek restores the latest snapshot at or before its target, shows
 * it at once as a preview, and settles on the exact tick in slices (`work`), showing its progress
 * on the way, so a later seek can take over before it lands. While a seek settles (`settling`), the
 * worker holds back what depends on where it lands (an input, a new start) and any seek behind
 * them, in order; a seek with nothing held goes through and takes over, and so does the playback
 * rate. A query goes through once no frame is owed (`whenShown`).
 *
 * The frame gate: a seek posts its frames, preview, progress and landing alike, at most one per
 * `LOOP_MS` on the timeline's clock. A frame due within that window is owed, the latest due winning,
 * and posts at the first moment the gate allows (a slice's end, or a seek). A seek whose landing
 * frame is owed has not landed: it settles on until the frame posts, its answers follow the frame,
 * and a seek meanwhile takes it over.
 *
 * Between seeks a second engine, the look-ahead, simulates past the horizon with the logged inputs
 * and adds snapshots there. So a seek ahead of the horizon, within the look-ahead's reach, also
 * starts at most one snapshot interval short of its target, while nothing is thinned. It never runs
 * while a seek settles, and posts no frame. Its events wait in the event log until a seek restores
 * one of its snapshots. An operator input changes that future, so it discards the look-ahead's
 * snapshots and events and the look-ahead starts again from the horizon. Its first error turns it
 * off for the session. Snapshots are packed independently; those past the retained-byte budget are
 * thinned with distance from the playhead (`thinSnapshots`), and a seek then may start farther back.
 */
export class Timeline {
  readonly events = new EventLog();
  readonly log = new InputLog();
  private readonly snapshots = new Map<number, RetainedSnapshot>();
  /** Actual retained snapshot buffers, bytes; unpacked restore scratch is not kept. */
  private bytes = 0;
  /** Optional pre-simulated tour checkpoint held apart until a seek reaches or passes it. */
  private seeded: { tick: number; snapshot: RetainedSnapshot; events: SimEvent[] } | null = null;
  private settle: { target: number; waiters: number[] } | null = null;
  /** Whether the look-ahead must start again from the horizon before it goes on. */
  private restartAhead = true;
  /** When a seek last posted a frame, on the timeline's clock: the frame gate counts from there. */
  private postedAt = Number.NEGATIVE_INFINITY;
  /** The frame due while the gate is shut, posted when it opens: the latest due wins. */
  private owed: 'preview' | 'landing' | null = null;
  /** What waits for the owed frame (the worker's queries), in order. */
  private afterOwed: (() => void)[] = [];

  constructor(
    readonly sim: Engine,
    readonly duration: number,
    private readonly out: TimelineOut,
    private readonly now: () => number,
    /** The look-ahead engine, on the same scenario and seed; null for none, and once it has failed. */
    private ahead: Engine | null = null,
    /** What the snapshots may take before they are thinned (`snapshotBudget`), bytes. */
    private readonly budgetBytes = Number.POSITIVE_INFINITY,
  ) {
    this.store(0, sim.snapshot());
  }

  /** The tick the engine stands at. */
  get tick(): number {
    return Number(this.sim.tick());
  }

  /** Whether a seek is on its way to its target: until its landing frame posts. */
  get settling(): boolean {
    return this.settle !== null;
  }

  /**
   * While a seek owes only its landing frame, with no tick left to step, when the frame gate lets
   * it post, on the timeline's clock; null otherwise. The worker waits for it rather than slicing.
   */
  get landsAt(): number | null {
    return this.owed === 'landing' ? this.postedAt + LOOP_MS : null;
  }

  /**
   * Run `fn` once the view has been sent the engine as it stands: at once, or, while a frame is
   * owed, right after it posts. The worker answers queries through it, so no answer goes ahead of
   * the frame that shows the state it answers from.
   */
  whenShown(fn: () => void): void {
    if (this.owed) this.afterOwed.push(fn);
    else fn();
  }

  /** The ticks that have a snapshot, in no particular order. */
  snapshotTicks(): IterableIterator<number> {
    return this.snapshots.keys();
  }

  /**
   * Attach a pre-simulated checkpoint at `tick` (with every event logged up to `tick`). Held apart
   * from `snapshots` and `events.ahead` until a seek reaches or passes `tick`, so tick-0 start state
   * and an initial look-ahead pass cannot clobber it.
   */
  seedCheckpoint(tick: number, snapshot: RetainedSnapshot, events: SimEvent[]): void {
    if (tick <= 0 || tick > this.duration) return;
    this.seeded = { tick, snapshot, events };
  }

  /** Where the timeline stands and what its snapshots hold; the worker adds its WebAssembly memory. */
  memory(): Omit<WorkerMemory, 'wasmBytes'> {
    return {
      tick: this.tick,
      horizon: this.events.horizon,
      reach: this.events.reach,
      snapshots: this.snapshots.size,
      snapshotBytes: this.bytes,
      budgetBytes: this.budgetBytes,
    };
  }

  /** Keep a snapshot at `tick`; past the budget, thin them all with distance from the playhead. */
  private store(tick: number, bytes: Uint8Array): void {
    const retained = packSnapshot(bytes);
    this.drop(tick);
    this.snapshots.set(tick, retained);
    this.bytes += retained.bytes.byteLength;
    if (this.bytes <= this.budgetBytes) return;
    const sizes = new Map<number, number>();
    for (const [t, b] of this.snapshots) sizes.set(t, b.bytes.byteLength);
    for (const t of thinSnapshots(sizes, this.tick, this.budgetBytes)) this.drop(t);
  }

  private drop(tick: number): void {
    const b = this.snapshots.get(tick);
    if (!b) return;
    this.snapshots.delete(tick);
    this.bytes -= b.bytes.byteLength;
  }

  private stepOnce(): void {
    this.sim.step();
    const t = this.tick;
    if (t % SNAPSHOT_INTERVAL === 0 && !this.snapshots.has(t)) this.store(t, this.sim.snapshot());
  }

  /** Log the engine's events up to now. */
  private drain(): void {
    const events = decodeEvents(JSON.parse(this.sim.drainEventsJson()));
    events.push(...this.log.exerciseEvents(this.events.horizon, this.tick));
    events.sort((a, b) => a.tick - b.tick);
    this.events.add(events, this.tick);
  }

  /** Log the engine's events up to now and return those not yet sent, for a frame. */
  takeEvents(): SimEvent[] {
    this.drain();
    return this.events.takeUnsent();
  }

  /** Playback: step up to `n` ticks, never past the end. Returns the ticks stepped. */
  advance(n: number): number {
    let stepped = 0;
    while (stepped < n && this.tick < this.duration) {
      this.stepOnce();
      stepped++;
    }
    return stepped;
  }

  /**
   * Seek to `target` (clamped into the run). The engine continues from where it stands when that
   * lies between the snapshot the seek would restore and the target, as it does when a later seek
   * takes over one on its way; otherwise it restores that snapshot, replays the logged inputs after
   * it, and a preview frame shows it: at once if the frame gate allows, else owed until it opens. A
   * snapshot past the horizon is the look-ahead's: the ticks up to it join the timeline as it is
   * restored, with the events the look-ahead logged for them (`EventLog.promote`). A seek already at
   * its target lands when its frame posts; the rest settle in `work`.
   */
  seek(target: number, requestId: number): void {
    const to = clampTick(target, this.duration);
    if (this.seeded && this.seeded.tick <= to) {
      const { tick: st, snapshot, events } = this.seeded;
      this.seeded = null;
      if (!this.snapshots.has(st)) {
        this.snapshots.set(st, snapshot);
        this.bytes += snapshot.bytes.byteLength;
      }
      if (st > this.events.horizon) {
        this.events.promoteSeeded(events, st);
        this.restartAhead = true;
      }
    }
    const base = planSeek(this.snapshots.keys(), to);
    const at = this.tick;
    const restore = at < base || at > to;
    if (restore) {
      this.sim.loadSnapshot(unpackSnapshot(this.snapshots.get(base)!));
      this.sim.clearPendingInputs();
      for (const r of this.log.after(base)) scheduleRecorded(this.sim, r);
      // A look-ahead snapshot: the ticks up to it join the timeline, with the events logged ahead.
      if (base > this.events.horizon) this.events.promote(base);
    }
    if (this.settle) {
      this.settle.target = to;
      this.settle.waiters.push(requestId);
    } else {
      this.settle = { target: to, waiters: [requestId] };
    }
    // A frame still owed shows the engine as the seek taken over left it: now this seek's preview.
    if (this.owed) this.owed = 'preview';
    // A snapshot at the target itself needs no preview: the landing frame shows it.
    if (this.tick === to) this.owed = 'landing';
    else if (restore) this.owed = 'preview';
    this.postOwed();
  }

  /**
   * Step a seek on its way until `until` on the timeline's clock, or to its target. Then, through
   * the frame gate: at the target, the landing; short of it, a frame owed, or else its progress, at
   * most once per `PROGRESS_MS`. With no seek on its way, run the look-ahead until `until`.
   */
  work(until: number): void {
    const s = this.settle;
    if (!s) {
      this.lookAhead(until);
      return;
    }
    // At its target, a seek owing its landing frame has nothing to step.
    if (this.tick < s.target) {
      do this.stepOnce();
      while (this.tick < s.target && this.now() < until);
      // The log follows the engine, so every snapshot lies within the ticks it has logged.
      this.drain();
    }
    if (this.tick === s.target) this.owed = 'landing';
    if (this.owed) {
      this.postOwed();
    } else {
      const now = this.now();
      if (now - this.postedAt >= PROGRESS_MS) this.post(false, now);
    }
  }

  /**
   * Simulate past the horizon with the look-ahead engine until `until`, adding a snapshot every
   * `SNAPSHOT_INTERVAL` ticks there and keeping its events apart. It starts again from the latest
   * snapshot at or before the horizon after an input, and when playback has passed it by that
   * snapshot; short of it, it catches up, however few ticks a slice steps. Its first error turns it
   * off, and what it simulated past the horizon goes with it: a snapshot stored in the slice that
   * failed has no events logged ahead.
   */
  private lookAhead(until: number): void {
    const a = this.ahead;
    if (!a) return;
    try {
      const base = planSeek(this.snapshots.keys(), this.events.horizon);
      if (this.restartAhead || Number(a.tick()) < base) {
        a.loadSnapshot(unpackSnapshot(this.snapshots.get(base)!));
        a.clearPendingInputs();
        for (const r of this.log.after(base)) scheduleRecorded(a, r);
        this.events.clearAhead();
        this.restartAhead = false;
      }
      const from = Number(a.tick());
      let t = from;
      while (t < this.duration && this.now() < until) {
        a.step();
        t++;
        if (t % SNAPSHOT_INTERVAL === 0 && t > this.events.horizon && !this.snapshots.has(t)) this.store(t, a.snapshot());
      }
      if (t > from) {
        const events = decodeEvents(JSON.parse(a.drainEventsJson()));
        events.push(...this.log.exerciseEvents(this.events.reach, t));
        events.sort((x, y) => x.tick - y.tick);
        this.events.addAhead(events, t);
      }
    } catch (e) {
      this.ahead = null;
      this.dropAhead();
      this.out.lookAheadFailed(e instanceof Error ? e.message : String(e));
    }
  }

  /** Discard what the look-ahead simulated: its snapshots, every one past the horizon, and its events. */
  private dropAhead(): void {
    const horizon = this.events.horizon;
    for (const t of [...this.snapshots.keys()]) if (t > horizon) this.drop(t);
    this.events.clearAhead();
  }

  /** Post the frame owed, once the gate has been shut for `LOOP_MS` since the seek's last frame. */
  private postOwed(): void {
    if (!this.owed) return;
    const now = this.now();
    if (now - this.postedAt >= LOOP_MS) this.post(this.owed === 'landing', now);
  }

  /**
   * Post a frame at `now`: a preview, or the landing, the exact frame then the answer to every seek
   * it settles. Then what waited for an owed frame runs.
   */
  private post(landing: boolean, now: number): void {
    this.postedAt = now;
    this.owed = null;
    if (landing) {
      const s = this.settle!;
      this.settle = null;
      this.log.seeked();
      this.out.frame(0, 0, false);
      this.out.seeked(s.waiters);
    } else {
      this.out.frame(0, 0, true);
    }
    const waiting = this.afterOwed;
    this.afterOwed = [];
    for (const fn of waiting) fn();
  }

  /**
   * A live operator input, applied at the tick after the engine's; returns that tick. Refused
   * before anything changes when the engine refuses it. Behind the simulated horizon after a seek,
   * it branches the timeline: the logged future, its snapshots and its events are discarded. The
   * look-ahead's future is discarded whatever the input, and it starts again from the horizon.
   */
  input(input: OperatorInput): number {
    return this.live({ input });
  }

  exercise(exercise: ExerciseInput): number { return this.live({ exercise }); }

  private live(entry: {input: OperatorInput} | {exercise: ExerciseInput}): number {
    if (this.settle) throw new Error('an input while a seek settles: the worker holds it back until the seek lands');
    const json = JSON.stringify('input' in entry ? entry.input : entry.exercise);
    const current = this.tick;
    // An input the engine refuses must not branch the timeline, nor one at the horizon, which
    // would discard an input still pending for the next tick.
    if ('input' in entry) this.sim.checkInput(json);
    else if (this.log.wouldBranch(current, this.events.horizon)) this.sim.checkExerciseAfterBranch(json);
    else this.sim.checkExercise(json);
    if (this.log.beginLiveInput(current, this.events.horizon)) {
      this.sim.clearPendingInputs();
      this.out.reset(this.events.branch(current), current);
    }
    // The future after `current` changes: the logged one on a branch, the look-ahead's always.
    for (const t of [...this.snapshots.keys()]) if (t > current) this.drop(t);
    if (this.seeded && this.seeded.tick > current) this.seeded = null;
    this.events.clearAhead();
    this.restartAhead = true;
    const tick = Number('input' in entry ? this.sim.applyInput(json) : this.sim.inject(json));
    this.log.push({ tick, ...entry });
    return tick;
  }
}

/** Both kinds replay in their original input-log order. */
export function scheduleRecorded(engine: Engine, r: RecordedInput): void {
  if ('input' in r) engine.scheduleInput(BigInt(r.tick), JSON.stringify(r.input));
  else engine.scheduleExercise(BigInt(r.tick), JSON.stringify(r.exercise));
}
