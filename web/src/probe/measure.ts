/*
 * The arithmetic of the §8.2 probe (spec §8.2), kept pure so it is tested without a browser: sample
 * summaries, layout shift by Core Web Vitals' session windows, a time to interactive from long
 * tasks, the dropped-frame share, and the throttle check that tells a measured run from one the
 * browser slowed down.
 */

/** A summary of samples, ms: how many, the median, the 95th percentile, the worst and the mean. */
export interface Summary {
  n: number;
  p50: number | null;
  p95: number | null;
  max: number | null;
  mean: number | null;
}

/** The nearest-rank percentile `p` (0–1) of `samples`: the value at ⌈p·n⌉, so the p95 of 20 samples is the 19th. */
export function percentile(samples: readonly number[], p: number): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length, Math.max(1, Math.ceil(p * sorted.length))) - 1];
}

export function summarize(samples: readonly number[]): Summary {
  const n = samples.length;
  return {
    n,
    p50: percentile(samples, 0.5),
    p95: percentile(samples, 0.95),
    max: n ? Math.max(...samples) : null,
    mean: n ? samples.reduce((a, b) => a + b, 0) / n : null,
  };
}

/**
 * Engine state to screen's samples (`FrameStats.at` to a paint), summed up with their least. A
 * negative sample is a paint before the worker had the state: the page's and the worker's clocks
 * disagree, so no figure stands, and it throws.
 */
export function latencies(samples: readonly number[]): Summary & { min: number | null } {
  const bad = samples.find((s) => !(s >= 0));
  if (bad !== undefined) throw new Error(`engine state to screen sampled ${bad} ms: shown before the worker had the state, so its clock and the page's disagree`);
  return { ...summarize(samples), min: samples.length ? Math.min(...samples) : null };
}

/** One `layout-shift` entry. */
export interface Shift {
  startTime: number;
  value: number;
  hadRecentInput: boolean;
}

/**
 * Cumulative layout shift as Core Web Vitals defines it: shifts without recent input grouped into
 * session windows (a gap under 1 s joins a window, which lasts at most 5 s), and the largest
 * window's sum.
 */
export function cumulativeLayoutShift(shifts: readonly Shift[]): number {
  let best = 0;
  let sum = 0;
  let first = Number.NEGATIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const s of shifts) {
    if (s.hadRecentInput) continue;
    if (s.startTime - last >= 1000 || s.startTime - first >= 5000) {
      sum = 0;
      first = s.startTime;
    }
    sum += s.value;
    last = s.startTime;
    best = Math.max(best, sum);
  }
  return best;
}

/**
 * Cumulative layout shift where the browser reports layout shifts (`supported`, its
 * `PerformanceObserver.supportedEntryTypes`); null where it does not (Safari, Firefox): no entries
 * there prove nothing, and are never a perfect 0.
 */
export function layoutShiftIfObserved(supported: readonly string[], shifts: readonly Shift[]): number | null {
  return supported.includes('layout-shift') ? cumulativeLayoutShift(shifts) : null;
}

/** One long task: a main-thread task over 50 ms, ms on the page's clock. */
export interface LongTask {
  start: number;
  end: number;
}

/**
 * Time to interactive, after Lighthouse: from `readyMs` (the first frame of the simulation on
 * screen), the end of the last long task before the first 5 s without one. Null while the page has
 * not been watched (`watchedUntilMs`) long enough to see that quiet window.
 */
export function timeToInteractive(readyMs: number, tasks: readonly LongTask[], watchedUntilMs: number, quietMs = 5000): number | null {
  let at = readyMs;
  for (const t of [...tasks].sort((a, b) => a.start - b.start)) {
    if (t.end <= at) continue;
    if (t.start - at >= quietMs) break;
    at = t.end;
  }
  return watchedUntilMs - at >= quietMs ? at : null;
}

/**
 * Time to interactive where the browser reports long tasks (`supported`); null where it does not
 * (Safari, Firefox), never the first frame: an empty list there proves nothing.
 */
export function interactiveIfObserved(supported: readonly string[], readyMs: number, tasks: readonly LongTask[], watchedUntilMs: number): number | null {
  return supported.includes('longtask') ? timeToInteractive(readyMs, tasks, watchedUntilMs) : null;
}

/**
 * A frame interval above this many times the page's interval at rest is a dropped frame: at the
 * display's refresh, one frame or more the display was due and the page missed.
 */
export const DROPPED_RATIO = 1.5;

/**
 * The share of `intervals` (between animation frames, ms) above `DROPPED_RATIO` times the page's
 * interval at rest, `restMs`; null for no intervals. Under vsync an interval cannot fall below the
 * display's refresh, so this is the frame verdict of a run held to it (P10).
 */
export function droppedFrames(intervals: readonly number[], restMs: number): number | null {
  if (intervals.length === 0) return null;
  const limit = DROPPED_RATIO * restMs;
  return intervals.filter((d) => d > limit).length / intervals.length;
}

/** A run is throttled when the page's frame interval at rest after it exceeds its own before it by more than this. */
export const THROTTLE_RATIO = 1.5;

/**
 * Whether the browser throttled a run, and why: the page was hidden while it was measured (a
 * `visibilitychange`, or time hidden), or the page's frame interval at rest after the run
 * (`restAfterMs`) exceeded `THROTTLE_RATIO` times its interval at rest before it (`restMs`).
 * `document.hasFocus()` cannot tell: Playwright emulates focus on every page. How the run's own
 * frames went is never a reason: a slow run is a result to report (`droppedFrames`), not a run to
 * discard.
 */
export function throttling(restMs: number, restAfterMs: number | null, visibilityChanges: number, hiddenMs: number) {
  const reasons: string[] = [];
  if (restAfterMs !== null && restAfterMs > THROTTLE_RATIO * restMs) {
    reasons.push(`at rest afterwards ${restAfterMs} ms > ${THROTTLE_RATIO} × ${restMs} ms before`);
  }
  if (visibilityChanges > 0 || hiddenMs > 0) reasons.push(`visibility changed ${visibilityChanges} times, hidden ${hiddenMs} ms`);
  return { idleFrameMs: restMs, idleFrameAfterMs: restAfterMs, ratio: THROTTLE_RATIO, visibilityChanges, hiddenMs, throttled: reasons.length > 0, reasons };
}
