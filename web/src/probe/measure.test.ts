import { describe, expect, test } from 'vitest';
import {
  cumulativeLayoutShift,
  droppedFrames,
  interactiveIfObserved,
  latencies,
  layoutShiftIfObserved,
  percentile,
  summarize,
  throttling,
  timeToInteractive,
} from './measure';

describe('the probe arithmetic', () => {
  test('percentiles by nearest rank: the p95 of twenty samples is the nineteenth', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => 20 - i);
    expect(percentile(twenty, 0.95)).toBe(19);
    expect(percentile(twenty, 0.5)).toBe(10);
    expect(percentile([7], 0.95)).toBe(7);
    expect(percentile([], 0.5)).toBeNull();
    expect(summarize([3, 1, 2])).toEqual({ n: 3, p50: 2, p95: 3, max: 3, mean: 2 });
  });

  test("layout shift is the largest session window's sum, without shifts that follow input", () => {
    const shifts = [
      { startTime: 100, value: 0.05, hadRecentInput: false },
      { startTime: 900, value: 0.04, hadRecentInput: false },
      // A gap of a second or more starts a new window.
      { startTime: 1900, value: 0.02, hadRecentInput: false },
      { startTime: 2000, value: 0.5, hadRecentInput: true },
    ];
    expect(cumulativeLayoutShift(shifts)).toBeCloseTo(0.09, 10);
    // A window lasts at most 5 s, however close its shifts.
    const steady = Array.from({ length: 12 }, (_, i) => ({ startTime: i * 800, value: 0.01, hadRecentInput: false }));
    expect(cumulativeLayoutShift(steady)).toBeCloseTo(0.07, 10);
    expect(cumulativeLayoutShift([])).toBe(0);
  });

  test('time to interactive: the end of the last long task before 5 s without one, once seen', () => {
    expect(timeToInteractive(400, [], 6000)).toBe(400);
    expect(timeToInteractive(400, [{ start: 300, end: 700 }, { start: 1500, end: 1600 }], 7000)).toBe(1600);
    // A long task after the quiet window does not count.
    expect(timeToInteractive(400, [{ start: 6000, end: 6100 }], 9000)).toBe(400);
    // Not watched for 5 s past the last long task yet.
    expect(timeToInteractive(400, [{ start: 1500, end: 1600 }], 6000)).toBeNull();
  });

  test('a browser that reports no long tasks gives no time to interactive: null, never the first frame', () => {
    // Safari and Firefox have no `longtask` entries: an empty list there proves nothing.
    expect(interactiveIfObserved(['layout-shift', 'largest-contentful-paint'], 400, [], 6000)).toBeNull();
    expect(interactiveIfObserved(['longtask'], 400, [], 6000)).toBe(400);
    expect(interactiveIfObserved(['longtask'], 400, [{ start: 1500, end: 1600 }], 6000)).toBeNull();
  });

  test('a browser that reports no layout shifts gives no layout shift: null, never a perfect 0', () => {
    expect(layoutShiftIfObserved(['longtask'], [])).toBeNull();
    expect(layoutShiftIfObserved(['layout-shift'], [])).toBe(0);
    expect(layoutShiftIfObserved(['layout-shift'], [{ startTime: 100, value: 0.05, hadRecentInput: false }])).toBe(0.05);
  });

  test('a run is throttled only when the page was hidden, or its frames at rest slowed after it', () => {
    expect(throttling(2.8, 2.79, 0, 0).throttled).toBe(false);
    // A slow run is a result, not a throttle: playback's frames do not enter the check.
    expect(throttling(16.7, 16.7, 0, 0).reasons).toEqual([]);
    expect(throttling(2.8, 16.7, 0, 0).reasons).toEqual(['at rest afterwards 16.7 ms > 1.5 × 2.8 ms before']);
    expect(throttling(16.7, 16.7, 1, 0).reasons).toEqual(['visibility changed 1 times, hidden 0 ms']);
    expect(throttling(16.7, 16.6, 0, 250).reasons).toEqual(['visibility changed 0 times, hidden 250 ms']);
    expect(throttling(16.7, null, 0, 0).throttled).toBe(false);
  });

  test('dropped frames: the share of frame intervals above 1.5 × the interval at rest', () => {
    expect(droppedFrames([16.7, 16.6, 33.4, 16.8], 16.7)).toBe(0.25);
    // 1.5 × 16.7 is 25.05: an interval of 25 ms is not dropped, one of 25.06 ms is.
    expect(droppedFrames([25, 25.06], 16.7)).toBe(0.5);
    expect(droppedFrames([], 16.7)).toBeNull();
  });

  test('engine state to screen: the samples summed up with their least, and a negative one fails the probe', () => {
    expect(latencies([12, 3, 7])).toEqual({ n: 3, p50: 7, p95: 12, max: 12, mean: 22 / 3, min: 3 });
    expect(latencies([])).toEqual({ n: 0, p50: null, p95: null, max: null, mean: null, min: null });
    // Shown before the worker had the state: the page's and the worker's clocks disagree, and no figure stands.
    expect(() => latencies([12, -0.4, 7])).toThrow('-0.4 ms');
  });
});
