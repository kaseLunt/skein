import { useSyncExternalStore } from 'react';
import { type SkeinState, settleStatus, timelineTick, useStore } from '../state/store';
import { type TimeState, sameTimeState, timeState } from './hudMath';
import { CLOCK_HZ } from './rates';

/**
 * The one mission clock the HUD and the timeline both show, and a seek's status with it: a single
 * sample, `CLOCK_HZ` times a second, of where the timeline stands (`timelineTick`) and of the status
 * (`settleStatus`), so the header, the timeline and `Simulating to … · at …` never disagree. Two
 * samplers of their own, a quarter second apart, showed times a second or more apart at 4× (cold
 * visitor, C1). A seek that starts, is taken over or lands is read at once, a drag of the slider
 * included: the clocks follow the pointer together, and the status goes with the landing. The time
 * state (`timeState`: at the head, behind it, the run complete) is read in the same sample, so the
 * strip's time chip and the slider's head mark move with the clocks, never a sample apart.
 */
class Clock {
  private tick = 0;
  private settle: string | null = null;
  private state: TimeState = { kind: 'head' };
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private offSeeks: (() => void) | null = null;

  /** The time state at `tick`, or the one held when it shows the same chip: its identity is the snapshot React compares. */
  private stateAt(s: SkeinState, tick: number): TimeState {
    const next = timeState(tick, s.horizon, s.session?.durationTicks ?? Infinity);
    return sameTimeState(next, this.state) ? this.state : next;
  }

  /** Read where the timeline stands, the seek's status and the time state; tell the listeners if any changed. */
  sample = (): void => {
    const s = useStore.getState();
    const tick = timelineTick(s);
    const settle = settleStatus(s, performance.now());
    const state = this.stateAt(s, tick);
    if (tick === this.tick && settle === this.settle && state === this.state) return;
    this.tick = tick;
    this.settle = settle;
    this.state = state;
    for (const l of this.listeners) l();
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.timer === null) {
      const s = useStore.getState();
      this.tick = timelineTick(s);
      this.settle = settleStatus(s, performance.now());
      this.state = this.stateAt(s, this.tick);
      this.timer = setInterval(this.sample, 1000 / CLOCK_HZ);
      this.offSeeks = useStore.subscribe((next, prev) => {
        if (next.seekTo !== prev.seekTo) this.sample();
      });
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size > 0 || this.timer === null) return;
      clearInterval(this.timer);
      this.timer = null;
      this.offSeeks?.();
      this.offSeeks = null;
    };
  };

  /** The clock's tick. */
  read = (): number => this.tick;

  /** The status of a seek on its way, from the same sample (`settleStatus`), or null. */
  status = (): string | null => this.settle;

  /** Where the playhead stands against the run, from the same sample (`timeState`). */
  time = (): TimeState => this.state;
}

export const clock = new Clock();

/** The mission clock's tick, the same in every component that shows it. */
export function useClockTick(): number {
  return useSyncExternalStore(clock.subscribe, clock.read);
}

/** A long seek's status, sampled with the clock it names (`Simulating to T+20:00 · at T+03:20`), or null. */
export function useSettleStatus(): string | null {
  return useSyncExternalStore(clock.subscribe, clock.status);
}

/** The time state (design §4.3, F9), sampled with the clock: the strip's time chip and the slider's head mark read it. */
export function useTimeState(): TimeState {
  return useSyncExternalStore(clock.subscribe, clock.time);
}
