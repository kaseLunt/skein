import type { RecordedInput, SimEvent } from '../transport/types';
import { DEFAULT_SNAPSHOT_BUDGET, MIN_SNAPSHOT_BUDGET } from '../transport/workerOptions';

export type ScheduledInput = RecordedInput;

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
  /** Read-only preflight: rejected input must preserve both the recorded future and replay status. */
  wouldBranch(currentTick: number, horizon: number): boolean {
    return this.replaying && currentTick < horizon;
  }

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

  all(): ScheduledInput[] { return this.items.slice(); }

  exerciseEvents(after: number, through: number): SimEvent[] {
    return this.items.flatMap((s) => 'exercise' in s && s.tick > after && s.tick <= through
      ? [{ tick: s.tick, kind: { ExerciseInput: s.exercise } }] : []);
  }
}

/**
 * The session's timeline events (spec §7.5), kept from tick 0 up to the simulated horizon. A
 * seek re-simulates ticks already logged and the engine emits their events again; those are
 * dropped, since the engine is deterministic. A branch discards the events after it. The
 * look-ahead's events past the horizon are kept apart (`addAhead`) until a seek restores one of its
 * snapshots (`promote`) or the horizon passes them.
 */
export class EventLog {
  private items: SimEvent[] = [];
  private unsent: SimEvent[] = [];
  private latest = 0;
  private ahead: SimEvent[] = [];
  private aheadTo = 0;

  /** The latest tick simulated on this timeline: a seek back keeps it, a branch moves it back. */
  get horizon(): number {
    return this.latest;
  }

  /** The latest tick whose events are known: the look-ahead's, when it is past the horizon. */
  get reach(): number {
    return Math.max(this.latest, this.aheadTo);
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
    // The timeline's own run has logged these ticks now.
    if (this.ahead.length > 0 && this.ahead[0].tick <= this.latest) this.ahead = this.ahead.filter((e) => e.tick > this.latest);
  }

  /** Keep `drained`, the look-ahead's events for ticks up to `tick`, those past what is known. */
  addAhead(drained: SimEvent[], tick: number): void {
    const known = this.reach;
    for (const e of drained) if (e.tick > known) this.ahead.push(e);
    this.aheadTo = Math.max(this.aheadTo, tick);
  }

  /**
   * A seek restores the look-ahead's snapshot at `tick`, past the horizon: the ticks up to it join
   * the timeline, with the events the look-ahead logged for them, and the horizon moves to it. It
   * happens at the restore, before the seek lands, so the seek's preview frame carries them; and it
   * stands if a later seek takes that one over, since those ticks were simulated with the logged
   * inputs all the same.
   */
  promote(tick: number): void {
    const joined = this.ahead.filter((e) => e.tick <= tick);
    this.items.push(...joined);
    this.unsent.push(...joined);
    this.ahead = this.ahead.filter((e) => e.tick > tick);
    this.latest = Math.max(this.latest, tick);
  }

  /**
   * Promote pre-simulated checkpoint events up to `tick` when a seek restores a seeded checkpoint
   * past the horizon, keeping any look-ahead events strictly after `tick`.
   */
  promoteSeeded(events: readonly SimEvent[], tick: number): void {
    for (const e of events) {
      if (e.tick > this.latest && e.tick <= tick) {
        this.items.push(e);
        this.unsent.push(e);
      }
    }
    this.latest = Math.max(this.latest, tick);
    if (this.ahead.length > 0) this.ahead = this.ahead.filter((e) => e.tick > this.latest);
  }

  /** Forget the look-ahead's events: an input changed the future it simulated, or it stopped. */
  clearAhead(): void {
    this.ahead = [];
    this.aheadTo = this.latest;
  }

  /** A branch at `tick`: discard every later event, the look-ahead's too. Returns the log that remains. */
  branch(tick: number): SimEvent[] {
    this.items = this.items.filter((e) => e.tick <= tick);
    this.unsent = this.unsent.filter((e) => e.tick <= tick);
    this.latest = tick;
    this.clearAhead();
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

/**
 * How many bytes of snapshots the worker keeps, from the device's memory in GiB
 * (`navigator.deviceMemory`): 8 MiB per GiB, from `MIN_SNAPSHOT_BUDGET` up to the laptop's
 * `DEFAULT_SNAPSHOT_BUDGET`. The device-sized budget applies only where the browser reports its
 * memory: Chromium does, rounded to a power of two (the desktop's Chromium 153 reported 32,
 * `docs/perf/m1/desktop.json`; anything from 8 up gives the 64 MiB cap), and only in a secure
 * context (HTTPS or localhost). Everywhere else, a phone opening the app over plain HTTP on the LAN included, the
 * budget is the 64 MiB default; `?snapshotBudget` sets it by hand (`workerOptions`). A smaller
 * budget keeps a narrower window of dense snapshots around the playhead (`thinSnapshots`).
 */
export function snapshotBudget(deviceMemoryGiB: number | undefined): number {
  if (deviceMemoryGiB === undefined || !(deviceMemoryGiB > 0)) return DEFAULT_SNAPSHOT_BUDGET;
  return Math.min(DEFAULT_SNAPSHOT_BUDGET, Math.max(MIN_SNAPSHOT_BUDGET, deviceMemoryGiB * 8 * 2 ** 20));
}

/**
 * The snapshots to drop so the rest fit `budgetBytes` (`sizes`: bytes by tick), thinned with
 * distance from the playhead: every snapshot within a window of it, every second one farther out
 * to twice the window, every fourth to three times, and so on (a snapshot at distance d is kept
 * when its tick is a multiple of `SNAPSHOT_INTERVAL` × 2^⌊d / window⌋). The window is the widest,
 * in ticks, that fits, and at least `SNAPSHOT_INTERVAL`, which keeps tick 0 and a few snapshots
 * about the playhead whatever the budget. Tick 0 is always kept.
 */
export function thinSnapshots(sizes: ReadonlyMap<number, number>, playhead: number, budgetBytes: number): number[] {
  let total = 0;
  for (const b of sizes.values()) total += b;
  if (total <= budgetBytes) return [];
  const keeps = (window: number, t: number) => t === 0 || t % (SNAPSHOT_INTERVAL * 2 ** Math.floor(Math.abs(t - playhead) / window)) === 0;
  const bytesKept = (window: number) => {
    let n = 0;
    for (const [t, b] of sizes) if (keeps(window, t)) n += b;
    return n;
  };
  // A wider window keeps a superset (a multiple of a coarser spacing is a multiple of a finer
  // one), so the widest that fits is found by bisection; one past every snapshot keeps them all.
  let lo = SNAPSHOT_INTERVAL;
  let hi = Math.max(...sizes.keys(), playhead) + 1;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (bytesKept(mid) <= budgetBytes) lo = mid;
    else hi = mid;
  }
  return [...sizes.keys()].filter((t) => !keeps(lo, t));
}
