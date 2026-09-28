import type { OperatorInput, SimEvent } from '../transport/types';

export interface ScheduledInput {
  tick: number;
  input: OperatorInput;
}

export const SNAPSHOT_INTERVAL = 100;

/**
 * The session's operator input recording. After a seek, recorded inputs replay. A new input issued
 * while replaying, behind the simulated horizon, branches the timeline: the recorded future is
 * discarded. At the horizon there is no recorded future to discard, so an input still pending for
 * the next tick stays.
 */
export class InputLog {
  private items: ScheduledInput[] = [];
  private replaying = false;

  seeked(): void {
    this.replaying = true;
  }

  /**
   * Call before applying a live input at `currentTick`, with `horizon` the latest tick simulated
   * (`EventLog.horizon`). Returns true when the timeline branched: only after a seek, and only when
   * `currentTick` is behind the horizon. The caller must then clear the simulation's pending inputs
   * and drop snapshots and events after `currentTick`.
   */
  beginLiveInput(currentTick: number, horizon: number): boolean {
    if (!this.replaying) return false;
    this.replaying = false;
    if (currentTick >= horizon) return false;
    this.items = this.items.filter((s) => s.tick <= currentTick);
    return true;
  }

  push(s: ScheduledInput): void {
    this.items.push(s);
  }

  after(tick: number): ScheduledInput[] {
    return this.items.filter((s) => s.tick > tick);
  }
}

/**
 * The session's timeline events (spec §7.5), kept from tick 0 up to the simulated horizon. A
 * seek re-simulates ticks already logged and the engine emits their events again; those are
 * dropped, since the engine is deterministic. A branch discards the events after it.
 */
export class EventLog {
  private items: SimEvent[] = [];
  private unsent: SimEvent[] = [];
  private latest = 0;

  /** The latest tick simulated on this timeline: a seek back keeps it, a branch moves it back. */
  get horizon(): number {
    return this.latest;
  }

  /** Log `drained`, the engine's events for ticks up to `tick`, keeping those past the horizon. */
  add(drained: SimEvent[], tick: number): void {
    for (const e of drained) {
      if (e.tick > this.latest) {
        this.items.push(e);
        this.unsent.push(e);
      }
    }
    this.latest = Math.max(this.latest, tick);
  }

  /** A branch at `tick`: discard every later event. Returns the log that remains. */
  branch(tick: number): SimEvent[] {
    this.items = this.items.filter((e) => e.tick <= tick);
    this.unsent = this.unsent.filter((e) => e.tick <= tick);
    this.latest = tick;
    return [...this.items];
  }

  /** Events logged since the previous call. */
  takeUnsent(): SimEvent[] {
    const out = this.unsent;
    this.unsent = [];
    return out;
  }
}

/** The latest snapshot tick at or before `target` (0 always exists). */
export function planSeek(snapshotTicks: Iterable<number>, target: number): number {
  let best = 0;
  for (const t of snapshotTicks) if (t <= target && t > best) best = t;
  return best;
}

export function clampTick(tick: number, duration: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.min(duration, Math.max(0, Math.round(tick)));
}
