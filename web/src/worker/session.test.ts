import { describe, expect, test } from 'vitest';
import type { OperatorInput } from '../transport/types';
import { InputLog, clampTick, planSeek } from './session';

const input = (e: number): OperatorInput => ({ SetPatrolArea: { center: { e, n: 0 }, radius: 10 } });

describe('InputLog', () => {
  test('keeps live inputs, including two in the same tick', () => {
    const log = new InputLog();
    expect(log.beginLiveInput(10)).toBe(false);
    log.push({ tick: 11, input: input(1) });
    expect(log.beginLiveInput(10)).toBe(false);
    log.push({ tick: 11, input: input(2) });
    expect(log.after(10)).toHaveLength(2);
  });

  test('replays after a seek, and branches when a new input arrives', () => {
    const log = new InputLog();
    log.push({ tick: 50, input: input(1) });
    log.push({ tick: 300, input: input(2) });
    log.seeked();
    expect(log.after(100).map((s) => s.tick)).toEqual([300]);
    expect(log.beginLiveInput(120)).toBe(true);
    expect(log.after(0).map((s) => s.tick)).toEqual([50]);
    expect(log.beginLiveInput(121)).toBe(false);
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
