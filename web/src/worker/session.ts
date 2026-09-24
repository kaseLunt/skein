import type { OperatorInput } from '../transport/types';

export interface ScheduledInput {
  tick: number;
  input: OperatorInput;
}

export const SNAPSHOT_INTERVAL = 100;

/**
 * The session's operator input recording. After a seek, recorded inputs replay. A new input
 * issued while replaying branches the timeline: the recorded future is discarded.
 */
export class InputLog {
  private items: ScheduledInput[] = [];
  private replaying = false;

  seeked(): void {
    this.replaying = true;
  }

  /**
   * Call before applying a live input at `currentTick`. Returns true when the timeline branched,
   * in which case the caller must clear the simulation's pending inputs and drop snapshots after
   * `currentTick`.
   */
  beginLiveInput(currentTick: number): boolean {
    if (!this.replaying) return false;
    this.replaying = false;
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
