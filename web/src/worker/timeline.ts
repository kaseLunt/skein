import { decodeEvents } from '../transport/decode';
import type { OperatorInput, SimEvent } from '../transport/types';
import { EventLog, InputLog, SNAPSHOT_INTERVAL, clampTick, planSeek } from './session';

/**
 * The worker's frame interval, ms: its loop posts at most one frame per interval, and the previews
 * of successive seeks (a slider drag sends a seek per input event) post at most one per interval
 * too. Controller ruling R5: 17 ms (not the plan's 16 ms), so the worker posts at most ~59 frames a
 * second, keeping within spec §4.3's "at most 60 frames per second".
 */
export const LOOP_MS = 17;
/** How long a seek settles before the worker reads its messages again, ms: a later seek can take over. */
export const SLICE_MS = 8;
/**
 * While a seek settles, it shows its progress, a preview of the tick it has reached, at most once
 * per this many ms after the last preview, so the scene moves toward the target (spec §8.2: a seek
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
}

/**
 * The session's timeline, in the worker: the engine at the playhead, its snapshots, the operator
 * input log and the event log. A seek restores the latest snapshot at or before its target, shows
 * it at once as a preview, and settles on the exact tick in slices (`work`), showing its progress
 * on the way, so a later seek can take over before it lands. While a seek settles (`settling`), the
 * worker holds back what depends on where it lands (an input, a new start) and any seek behind
 * them, in order; a seek with nothing held goes through and takes over, and so do the playback rate
 * and queries.
 */
export class Timeline {
  readonly events = new EventLog();
  readonly log = new InputLog();
  private readonly snapshots = new Map<number, Uint8Array>();
  private settle: { target: number; waiters: number[] } | null = null;
  /** When the latest preview was posted, on the timeline's clock: the next waits from there. */
  private previewAt = Number.NEGATIVE_INFINITY;

  constructor(
    readonly sim: Engine,
    readonly duration: number,
    private readonly out: TimelineOut,
    private readonly now: () => number,
  ) {
    this.snapshots.set(0, sim.snapshot());
  }

  /** The tick the engine stands at. */
  get tick(): number {
    return Number(this.sim.tick());
  }

  /** Whether a seek is on its way to its target. */
  get settling(): boolean {
    return this.settle !== null;
  }

  /** The ticks that have a snapshot, in no particular order. */
  snapshotTicks(): IterableIterator<number> {
    return this.snapshots.keys();
  }

  private stepOnce(): void {
    this.sim.step();
    const t = this.tick;
    if (t % SNAPSHOT_INTERVAL === 0 && !this.snapshots.has(t)) this.snapshots.set(t, this.sim.snapshot());
  }

  /** Log the engine's events up to now. */
  private drain(): void {
    this.events.add(decodeEvents(JSON.parse(this.sim.drainEventsJson())), this.tick);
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
   * it, and a preview frame shows it at once (unless a preview was posted less than `LOOP_MS` ago).
   * A seek already at its target lands at once; the rest settle in `work`.
   */
  seek(target: number, requestId: number): void {
    const to = clampTick(target, this.duration);
    const base = planSeek(this.snapshots.keys(), to);
    const at = this.tick;
    const restore = at < base || at > to;
    if (restore) {
      this.sim.loadSnapshot(this.snapshots.get(base)!);
      this.sim.clearPendingInputs();
      for (const r of this.log.after(base)) this.sim.scheduleInput(BigInt(r.tick), JSON.stringify(r.input));
    }
    if (this.settle) {
      this.settle.target = to;
      this.settle.waiters.push(requestId);
    } else {
      this.settle = { target: to, waiters: [requestId] };
    }
    // A snapshot at the target itself needs no preview: the landing frame shows it.
    if (this.tick === to) this.land();
    else if (restore) this.preview(LOOP_MS);
  }

  /**
   * Step a seek on its way until `until` on the timeline's clock, or until it lands. Short of the
   * target, it shows its progress, at most once per `PROGRESS_MS`.
   */
  work(until: number): void {
    const s = this.settle;
    if (!s) return;
    do this.stepOnce();
    while (this.tick < s.target && this.now() < until);
    // The log follows the engine, so every snapshot lies within the ticks it has logged.
    this.drain();
    if (this.tick === s.target) this.land();
    else this.preview(PROGRESS_MS);
  }

  /**
   * Post a preview frame of the engine now, unless the latest preview was posted less than `gap` ms
   * ago. One skipped is harmless: a later preview, and the landing frame, show the engine further on.
   */
  private preview(gap: number): void {
    const now = this.now();
    if (now - this.previewAt < gap) return;
    this.previewAt = now;
    this.out.frame(0, 0, true);
  }

  /** At the target: the exact frame, which always posts, then the answer to every seek it settles. */
  private land(): void {
    const s = this.settle!;
    this.settle = null;
    this.log.seeked();
    this.out.frame(0, 0, false);
    this.out.seeked(s.waiters);
  }

  /**
   * A live operator input, applied at the tick after the engine's; returns that tick. Refused
   * before anything changes when the engine refuses it. Behind the simulated horizon after a seek,
   * it branches the timeline: the logged future, its snapshots and its events are discarded.
   */
  input(input: OperatorInput): number {
    if (this.settle) throw new Error('an input while a seek settles: the worker holds it back until the seek lands');
    const json = JSON.stringify(input);
    const current = this.tick;
    // An input the engine refuses must not branch the timeline, nor one at the horizon, which
    // would discard an input still pending for the next tick.
    this.sim.checkInput(json);
    if (this.log.beginLiveInput(current, this.events.horizon)) {
      this.sim.clearPendingInputs();
      for (const t of [...this.snapshots.keys()]) if (t > current) this.snapshots.delete(t);
      this.out.reset(this.events.branch(current), current);
    }
    const tick = Number(this.sim.applyInput(json));
    this.log.push({ tick, input });
    return tick;
  }
}
