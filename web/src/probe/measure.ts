/*
 * The arithmetic of the §8.2 probe (spec §8.2), kept pure so it is tested without a browser: sample
 * summaries, layout shift by Core Web Vitals' session windows, a time to interactive from long
 * tasks, the dropped-frame share, the throttle check that tells a measured run from one the
 * browser slowed down, the options a result records, and the cold load's accounting: its entries on
 * one clock, the ring and the network's rest it waits for, its bytes by kind and what came from the
 * cache.
 */
import type { ContextLoadState } from '../scene/contextRing';
import { startFlags } from '../startParams';
import { clampTick } from '../transport/ticks';
import { type WorkerOptions, workerOptions } from '../transport/workerOptions';

/** How long the probe waits, each time, for the look-ahead to reach the run's end, ms, unless `?coverWait=<s>` says. */
export const COVER_WAIT_MS = 180_000;

/** Where the frame and cost figures are taken: this tick, paused, a custodian selected. */
export const VIEW_TICK = 3000;

/**
 * The 16× playback's tick (design §7's frame row) for the page's URL (`search`, as `location.search`): `VIEW_TICK`, where
 * every probe before M2a played from, or the URL's `?at=<s>` where it is given (U14, the start flag the app seeks to at
 * load, read by `startFlags`), clamped to the run. The full probe's other views (engine state to screen, the jumps) keep
 * `VIEW_TICK`.
 */
export function playbackTick(search: string, duration: number, tickHz: number): number {
  const at = startFlags(search).at;
  return at === null ? VIEW_TICK : clampTick(at * tickHz, duration);
}

/** What a probe result records of its URL: the worker's options, and each wait for the look-ahead, ms. */
export interface ProbeOptions extends WorkerOptions {
  /** Each wait for the look-ahead to cover the run, ms: `?coverWait=<s>`, 5 to 180 s, else 180 s. */
  coverWaitMs: number;
}

/** The options the page's URL (`search`, as `location.search`) sets for a probe run, which its result records. */
export function probeOptions(search: string): ProbeOptions {
  const raw = new URLSearchParams(search).get('coverWait');
  const s = raw === null || raw.trim() === '' ? Number.NaN : Number(raw);
  return { ...workerOptions(search), coverWaitMs: Number.isNaN(s) ? COVER_WAIT_MS : Math.min(COVER_WAIT_MS, Math.max(5000, s * 1000)) };
}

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

/** The least and the greatest of `samples`, by a loop: a spread would pass tens of thousands of arguments. */
function extremes(samples: readonly number[]): { min: number; max: number } | null {
  if (samples.length === 0) return null;
  let min = samples[0];
  let max = samples[0];
  for (const s of samples) {
    if (s < min) min = s;
    if (s > max) max = s;
  }
  return { min, max };
}

export function summarize(samples: readonly number[]): Summary {
  const n = samples.length;
  return {
    n,
    p50: percentile(samples, 0.5),
    p95: percentile(samples, 0.95),
    max: extremes(samples)?.max ?? null,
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
  return { ...summarize(samples), min: extremes(samples)?.min ?? null };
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

/** The context ring's build as the page measured it (`RING_BUILD`): when it began and how long it took, ms on the page's clock. */
export interface RingBuild {
  start: number;
  duration: number;
}

/** How long after the ring's build the probe looks for the long tasks that follow it, ms: its first frame is drawn then. */
export const RING_AFTER_MS = 1000;

/**
 * The long-task API reports a task's start and length to the millisecond or coarser, while a measure is finer: a task
 * holds the build when it spans it within this much, ms.
 */
const TASK_SLACK_MS = 1;

/** What the context ring cost the main thread as it arrived, beside time to interactive (`ringLoad`). */
export interface RingLoad {
  /** When its build began, ms from navigation start. */
  arrivedMs: number;
  /** Its mesh, normals and material built, ms. */
  buildMs: number;
  /** Whether the browser reports long tasks: without them, the task figures below prove nothing. */
  longTasksObserved: boolean;
  /** The long task that held the build, ms; null when that task stayed under 50 ms (or none is reported). */
  taskMs: number | null;
  /** The long tasks that began within `RING_AFTER_MS` after it, ms: the first frame that draws the ring compiles its shader and uploads its buffers. */
  laterTasksMs: number[];
  /** Whether time to interactive fell at or after the ring's arrival, so that a long task from the ring on set it; null without one. */
  interactiveAfter: boolean | null;
}

/**
 * The context ring's arrival on the main thread (Task 8 review M1): its build (`build`, null before it arrives), the long
 * task that held it, the long tasks just after it, and whether time to interactive (`tti`) fell at or after it.
 */
export function ringLoad(build: RingBuild | null, supported: readonly string[], tasks: readonly LongTask[], tti: number | null): RingLoad | null {
  if (!build) return null;
  const observed = supported.includes('longtask');
  const end = build.start + build.duration;
  const held = observed ? (tasks.find((t) => t.start <= build.start + TASK_SLACK_MS && t.end >= end - TASK_SLACK_MS) ?? null) : null;
  const from = held?.end ?? end;
  return {
    arrivedMs: build.start,
    buildMs: build.duration,
    longTasksObserved: observed,
    taskMs: held ? held.end - held.start : null,
    laterTasksMs: observed ? tasks.filter((t) => t !== held && t.start >= from - TASK_SLACK_MS && t.start < from + RING_AFTER_MS).map((t) => t.end - t.start) : [],
    interactiveAfter: tti === null ? null : tti >= build.start,
  };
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

/** One reading of the worker's reach (`WorkerMemory`), for the look-ahead's pace. */
export interface ReachSample {
  /** When it was read, ms on the page's clock. */
  at: number;
  /** The latest tick simulated, the look-ahead's included. */
  reach: number;
  /** The timeline's horizon then: only a reach above it is the look-ahead's. */
  horizon: number;
  /**
   * How many times a seek or an input had begun or ended when it was read: an interval across a
   * change is not the look-ahead's alone.
   */
  disturbances: number;
  /** Whether a seek was on its way, or an input pending, while it was read. */
  busy: boolean;
}

/** The look-ahead's pace needs at least this many clean intervals… */
export const PACE_MIN_INTERVALS = 4;
/** …spanning at least this long, ms; else it is null, with the reason. */
export const PACE_MIN_SPAN_MS = 1000;

/** The look-ahead's pace over a window, and the cover it implies (`lookAheadPace`). */
export interface Pace {
  /** Ticks the look-ahead simulated per second, over the clean intervals; null with `reason`. */
  ticksPerSecond: number | null;
  /** The clean intervals, their total span, ms, and the ticks the reach gained over them. */
  intervals: number;
  spanMs: number;
  ticks: number;
  /**
   * The reach at the window's first reading (`samples[0]`), which comes up to one reading interval
   * after the moment the window starts from, such as a seek's landing.
   */
  fromTick: number | null;
  /** ESTIMATED: the ticks left at the window's first reading (the run's end less `fromTick`) at that pace, ms. */
  coverEstimateMs: number | null;
  reason: string | null;
}

/**
 * The look-ahead's pace over a window of reach `samples`, in ticks a second. Only the intervals where
 * nothing but the look-ahead moved the reach count: none spanning a seek or an input (their
 * `disturbances` differ, or either end is `busy`; a seek steps playback's engine while the
 * look-ahead waits, and an input discards what it simulated), none where it is not ahead of the
 * horizon at both ends (catching up behind it after an input, or off, when playback moves the
 * reach), and none ending at the run's `end`, where it stops. The pace is the ticks gained over those
 * intervals by their total time, and the cover estimate the ticks left at the window's first reading
 * at that pace. With fewer than `PACE_MIN_INTERVALS` intervals, or under `PACE_MIN_SPAN_MS` of them,
 * both are null and `reason` says why: never a made-up number.
 */
export function lookAheadPace(samples: readonly ReachSample[], end: number): Pace {
  const none = { ticksPerSecond: null, coverEstimateMs: null };
  if (samples.length === 0) return { ...none, intervals: 0, spanMs: 0, ticks: 0, fromTick: null, reason: 'no samples' };
  let intervals = 0;
  let spanMs = 0;
  let ticks = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    const clean =
      a.disturbances === b.disturbances && !a.busy && !b.busy && a.reach > a.horizon && b.reach > b.horizon && b.reach < end && b.reach >= a.reach && b.at > a.at;
    if (!clean) continue;
    intervals++;
    spanMs += b.at - a.at;
    ticks += b.reach - a.reach;
  }
  const counts = { intervals, spanMs, ticks, fromTick: samples[0].reach };
  if (!samples.some((s) => s.reach > s.horizon)) return { ...none, ...counts, reason: 'the look-ahead was never ahead of the horizon: off, or failed' };
  if (intervals < PACE_MIN_INTERVALS || spanMs < PACE_MIN_SPAN_MS) {
    const n = `${intervals} clean interval${intervals === 1 ? '' : 's'}`;
    return { ...none, ...counts, reason: `${n} over ${Math.trunc(spanMs)} ms: at least ${PACE_MIN_INTERVALS} over ${PACE_MIN_SPAN_MS} ms needed` };
  }
  const ticksPerSecond = (ticks / spanMs) * 1000;
  return { ...counts, ticksPerSecond, coverEstimateMs: ((end - counts.fromTick) / ticksPerSecond) * 1000, reason: null };
}

/** Why a wait for the look-ahead's cover ended: the run covered, the deadline passed, or the reach stopped moving. */
export type CoverEnd = 'covered' | 'wait' | 'stalled';

/** A reach that has not moved for this long, ms, is a look-ahead that is off (`?lookahead=0`) or failed. */
export const STALLED_MS = 10_000;

/**
 * Where a wait, begun at `since`, for the look-ahead to cover the run stands at `now`, from the reach
 * `samples`: covered at the first sample since `since` at the run's `end` read with nothing on its
 * way; else `stalled` once the reach has not moved for `stalledMs`; else `wait` from `deadline` on;
 * else null, still waiting. Times are ms on the page's clock.
 */
export function coverWait(
  samples: readonly ReachSample[],
  end: number,
  since: number,
  now: number,
  deadline: number,
  stalledMs = STALLED_MS,
): { at: number | null; ended: CoverEnd } | null {
  let movedAt = since;
  let prev: ReachSample | null = null;
  for (const s of samples) {
    if (s.at < since) continue;
    if (s.reach >= end && !s.busy) return { at: s.at, ended: 'covered' };
    if (prev !== null && s.reach !== prev.reach) movedAt = s.at;
    prev = s;
  }
  if (now - movedAt >= stalledMs) return { at: null, ended: 'stalled' };
  if (now >= deadline) return { at: null, ended: 'wait' };
  return null;
}

/*
 * The long animation frames' window (`loafsDuring`, `LONG_FRAME_MS`) is defined beside the observer that gathers them
 * (`observe.ts`, in the page's entry chunk from its first moments), and read from here as the rest of the arithmetic is:
 * defined here, `observe.ts` would carry this whole file into the entry chunk.
 */
export { LONG_FRAME_MS, type Loaf, loafsDuring } from './observe';

/**
 * What a fetched resource is, by its file (`transferred`): the page itself (`document`, its navigation entry), scripts and
 * stylesheets, the WASM, the tile's files, fonts, a scenario, anything else; `imagery` is kept apart from the cold load's
 * kinds.
 */
export type ResourceKind = 'document' | 'script' | 'wasm' | 'tile' | 'font' | 'scenario' | 'other';

/** The tile's own files besides its heights (`.u16`): its header, its roads and the context ring's header. */
const TILE_FILES = new Set(['tile.json', 'roads.json', 'context.json']);

/** The kind of the resource at `url`, by its file name, or `imagery` for the drape's files (`imagery.json`, `imagery-*.jpg`). */
function kindOf(url: string): ResourceKind | 'imagery' {
  const path = url.replace(/[?#].*$/, '');
  const file = path.slice(path.lastIndexOf('/') + 1);
  // The page's own address, its directory or its HTML file.
  if (file === '' || file.endsWith('.html')) return 'document';
  if (file.startsWith('imagery')) return 'imagery';
  if (/\.(js|css)$/.test(file)) return 'script';
  if (file.endsWith('.wasm')) return 'wasm';
  if (file.endsWith('.u16') || TILE_FILES.has(file)) return 'tile';
  if (file.endsWith('.woff2')) return 'font';
  if (file.endsWith('.json')) return 'scenario';
  return 'other';
}

/**
 * What a visit transferred (design §7's cold load, at most 5 MB; E15): the sum of every resource's `transferSize` (a cached
 * resource's is 0, which is what this visit moved), by kind, a key only for a kind present, and the imagery's apart from
 * the kinds (the drape is fetched only on a switch, and has its own budget). `entries` are the page's and the worker's.
 */
export function transferred(entries: readonly { name: string; transferSize: number }[]): { total: number; byKind: Partial<Record<ResourceKind, number>>; imagery: number } {
  let total = 0;
  let imagery = 0;
  const byKind: Partial<Record<ResourceKind, number>> = {};
  for (const e of entries) {
    total += e.transferSize;
    const kind = kindOf(e.name);
    if (kind === 'imagery') imagery += e.transferSize;
    else byKind[kind] = (byKind[kind] ?? 0) + e.transferSize;
  }
  return { total, byKind, imagery };
}

/**
 * How many of `entries` came from the cache: a transfer of 0 for a body that has bytes. The cold load is measured from a
 * cold cache (`perf.spec.ts`'s fresh page); a visit with any of these is a warm one, and its bytes are not the cold load's.
 */
export function fromCache(entries: readonly { transferSize: number; encodedBodySize: number }[]): number {
  return entries.filter((e) => e.transferSize === 0 && e.encodedBodySize > 0).length;
}

/** One fetched resource as the cold load counts it: its URL, the bytes moved and the body's encoded bytes, and its start, ms on the epoch clock the page and the worker share. */
export interface Fetched {
  name: string;
  transferSize: number;
  encodedBodySize: number;
  startTime: number;
}

/** The probe's own chunk, which a visit without `?probe` never fetches. */
export const PROBE_CHUNK = /\/ProbePanel-[^/?#]*\.js(?:[?#]|$)/;

/**
 * The page's entries for the cold load: its navigation entry and its resource entries, as the page's resource timing gives
 * them (start, ms on the page's clock), each moved onto the epoch clock (`timeOrigin` plus its start), as the worker's are;
 * the probe's own chunk left out, and its file named in `leftOut`.
 */
export function pageFetches(entries: readonly Fetched[], timeOrigin: number): { kept: Fetched[]; leftOut: string[] } {
  const kept: Fetched[] = [];
  const leftOut: string[] = [];
  for (const e of entries) {
    const path = e.name.replace(/[?#].*$/, '');
    if (PROBE_CHUNK.test(e.name)) leftOut.push(path.slice(path.lastIndexOf('/') + 1));
    else kept.push({ name: e.name, transferSize: e.transferSize, encodedBodySize: e.encodedBodySize, startTime: timeOrigin + e.startTime });
  }
  return { kept, leftOut };
}

/**
 * Whether the context ring still holds the cold load open (`contextLoad.state`, `scene/contextRing.ts`): its load not begun
 * or under way (its fetches are invisible to resource timing until they complete), or landed (`loaded`) and not yet
 * `built`; settled once built, or none, or failed.
 */
export function ringPending(state: ContextLoadState, built: boolean): boolean {
  return state === 'idle' || state === 'loading' || (state === 'loaded' && !built);
}

/** The network rests once neither the page nor the worker has started a resource for this long, ms. */
export const NETWORK_REST_MS = 2000;

/**
 * Whether the network has rested for the cold load (E15) at `nowEpoch`: the ring settled (`ringPending` false), and neither
 * the `page` nor the `worker` has started a resource for `restMs`, every start on the epoch clock.
 */
export function networkRested(page: readonly { startTime: number }[], worker: readonly { startTime: number }[], ringPending: boolean, nowEpoch: number, restMs = NETWORK_REST_MS): boolean {
  if (ringPending) return false;
  let latest = Number.NEGATIVE_INFINITY;
  for (const e of page) latest = Math.max(latest, e.startTime);
  for (const e of worker) latest = Math.max(latest, e.startTime);
  return nowEpoch - latest >= restMs;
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
