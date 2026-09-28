import { describe, expect, test } from 'vitest';
import type { OperatorInput, SimEvent } from '../transport/types';
import { clampTick } from '../transport/ticks';
import { EventLog, InputLog, planSeek } from './session';

const input = (e: number): OperatorInput => ({ SetPatrolArea: { center: { e, n: 0 }, radius: 10 } });

const confirmed = (tick: number, seq: number): SimEvent => ({
  tick,
  kind: { TrackConfirmed: { track: { origin: 1, seq } } },
});

describe('EventLog', () => {
  test('keeps each tick once when a seek re-simulates it', () => {
    const log = new EventLog();
    log.add([confirmed(5, 0), confirmed(40, 1)], 50);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([5, 40]);
    // Seek back to 10 and play on to 60: ticks 1–50 come again; only 51–60 are new.
    log.add([confirmed(5, 0)], 10);
    log.add([confirmed(40, 1), confirmed(55, 2)], 60);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([55]);
    expect(log.takeUnsent()).toEqual([]);
  });

  test('a branch discards the events after it, and the new future is logged', () => {
    const log = new EventLog();
    log.add([confirmed(5, 0), confirmed(40, 1), confirmed(80, 2)], 100);
    log.takeUnsent();
    expect(log.branch(30).map((e) => e.tick)).toEqual([5]);
    log.add([confirmed(41, 3)], 60);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([41]);
  });

  test('knows its horizon: the latest tick simulated, kept by a seek back, moved back by a branch', () => {
    const log = new EventLog();
    log.add([], 50);
    expect(log.horizon).toBe(50);
    log.add([], 10);
    expect(log.horizon).toBe(50);
    log.branch(30);
    expect(log.horizon).toBe(30);
  });
});

describe('InputLog', () => {
  test('keeps live inputs, including two in the same tick', () => {
    const log = new InputLog();
    expect(log.beginLiveInput(10, 10)).toBe(false);
    log.push({ tick: 11, input: input(1) });
    expect(log.beginLiveInput(10, 10)).toBe(false);
    log.push({ tick: 11, input: input(2) });
    expect(log.after(10)).toHaveLength(2);
  });

  test('replays after a seek back, and branches when an input arrives behind the simulated horizon', () => {
    const log = new InputLog();
    log.push({ tick: 50, input: input(1) });
    log.push({ tick: 300, input: input(2) });
    // A seek back to 100 replays what comes after it; an input at 120, with 400 simulated, branches.
    log.seeked();
    expect(log.after(100).map((s) => s.tick)).toEqual([300]);
    expect(log.beginLiveInput(120, 400)).toBe(true);
    expect(log.after(0).map((s) => s.tick)).toEqual([50]);
    // The branch is the new horizon.
    expect(log.beginLiveInput(121, 121)).toBe(false);
  });

  test('an input at the horizon does not branch: one still pending for the next tick stays (M2)', () => {
    // Paused at 3,100, the horizon, with X sent for 3,101; a seek to 3,100 itself, then Y.
    const log = new InputLog();
    log.push({ tick: 3101, input: input(1) });
    log.seeked();
    expect(log.beginLiveInput(3100, 3100)).toBe(false);
    log.push({ tick: 3101, input: input(2) });
    expect(log.after(3100).map((s) => s.input)).toEqual([input(1), input(2)]);
  });
});

describe('seek planning', () => {
  test('uses the latest snapshot at or before the target', () => {
    expect(planSeek([0, 100, 200, 300], 250)).toBe(200);
    expect(planSeek([0, 100], 100)).toBe(100);
    expect(planSeek([], 40)).toBe(0);
  });

  test('clamps targets into the scenario', () => {
    expect(clampTick(-5, 6000)).toBe(0);
    expect(clampTick(9999, 6000)).toBe(6000);
    expect(clampTick(12.6, 6000)).toBe(13);
    expect(clampTick(Number.NaN, 6000)).toBe(0);
  });
});
