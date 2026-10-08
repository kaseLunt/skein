import type { LongTask, Shift } from './measure';

/** A long animation frame, ms: design §7's budget reads "none over 50 ms during 16× playback". */
export const LONG_FRAME_MS = 50;

/** One `long-animation-frame` entry, ms on the page's clock. */
export interface Loaf {
  startTime: number;
  duration: number;
}

/**
 * The long animation frames of a window: of `entries`, those that began in [`from`, `to`), ms on the page's clock (one that
 * began before it is the window's start, not its own), how many lasted over `overMs` (50 ms itself is not over), and the
 * longest of them all; null with none.
 */
export function loafsDuring(entries: readonly Loaf[], from: number, to: number, overMs = LONG_FRAME_MS): { over: number; worstMs: number | null } {
  let over = 0;
  let worstMs: number | null = null;
  for (const e of entries) {
    if (!(e.startTime >= from && e.startTime < to)) continue;
    if (e.duration > overMs) over++;
    if (worstMs === null || e.duration > worstMs) worstMs = e.duration;
  }
  return { over, worstMs };
}


/**
 * What the page records from its first moments for the §8.2 probe, when the URL asks for one
 * (`?probe`): largest contentful paint, layout shifts, long tasks and long animation frames, gathered
 * from the start, when the first frame of the simulation reached the screen, and whether the page was
 * hidden. A browser without an entry type (Safari has no long tasks or LCP; only Chromium reports long
 * animation frames) leaves it out of `supported`, and the probe reports that figure as null, never as
 * a perfect score.
 */
export const early = {
  on: false,
  lcp: null as { ms: number; element: string } | null,
  shifts: [] as Shift[],
  longTasks: [] as LongTask[],
  /** Every `long-animation-frame` entry: an animation frame whose work, render and paint took over 50 ms. */
  loafs: [] as Loaf[],
  /** The first frame of the simulation on screen, ms on the page's clock. */
  firstFramePaintMs: null as number | null,
  supported: [] as string[],
  /** `visibilitychange` events since the page started, and how long it was hidden, ms. */
  visibility: { changes: 0, hiddenMs: 0, hiddenSince: null as number | null },
};

/** The probe the URL asks for (`?probe=1`, `?probe=light`), or null: none, or `?probe=0`, off as `?lookahead=0` is. */
export function probeRequested(search: string): string | null {
  const mode = new URLSearchParams(search).get('probe');
  return mode === '0' ? null : mode;
}

/** How long the page has been hidden since it started, ms, a hidden spell still going on included. */
export function hiddenMs(now = performance.now()): number {
  const v = early.visibility;
  return v.hiddenMs + (v.hiddenSince === null ? 0 : now - v.hiddenSince);
}

/** Each observer's flush: the entries the browser has queued and not yet handed over, taken now. */
const watching: (() => void)[] = [];

/** Take every entry the browser has queued for the observers and not yet handed over: the probe reads a window's entries whole. */
export function flushEarly(): void {
  for (const flush of watching) flush();
}

/**
 * The long animation frames that began in [`from`, `to`), ms on the page's clock (`loafsDuring`), once the entries the
 * browser has queued and not yet handed over are taken (`flushEarly`): a window read just after it ends is read whole.
 * Null where the browser reports none.
 */
export function loafWindow(from: number, to: number): { over: number; worstMs: number | null } | null {
  flushEarly();
  return early.supported.includes('long-animation-frame') ? loafsDuring(early.loafs, from, to) : null;
}

/** Start recording, if the URL asks for a probe. Call before the app renders. */
export function startEarlyObservers(search: string): void {
  if (probeRequested(search) === null) return;
  early.on = true;
  early.supported = [...(PerformanceObserver.supportedEntryTypes ?? [])];
  const v = early.visibility;
  if (document.visibilityState === 'hidden') v.hiddenSince = performance.now();
  document.addEventListener('visibilitychange', () => {
    const now = performance.now();
    v.changes++;
    if (document.visibilityState === 'hidden') v.hiddenSince ??= now;
    else if (v.hiddenSince !== null) {
      v.hiddenMs += now - v.hiddenSince;
      v.hiddenSince = null;
    }
  });
  const watch = (type: string, cb: (list: PerformanceObserverEntryList) => void) => {
    if (!early.supported.includes(type)) return;
    const observer = new PerformanceObserver(cb);
    observer.observe({ type, buffered: true });
    watching.push(() => {
      const entries = observer.takeRecords();
      if (entries.length > 0) cb({ getEntries: () => entries } as PerformanceObserverEntryList);
    });
  };
  watch('largest-contentful-paint', (list) => {
    for (const e of list.getEntries() as (PerformanceEntry & { element?: Element | null })[]) {
      const el = e.element;
      early.lcp = { ms: e.startTime, element: el ? `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''}` : 'none' };
    }
  });
  watch('layout-shift', (list) => {
    for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
      early.shifts.push({ startTime: e.startTime, value: e.value, hadRecentInput: e.hadRecentInput });
    }
  });
  watch('longtask', (list) => {
    for (const e of list.getEntries()) early.longTasks.push({ start: e.startTime, end: e.startTime + e.duration });
  });
  watch('long-animation-frame', (list) => {
    for (const e of list.getEntries()) early.loafs.push({ startTime: e.startTime, duration: e.duration });
  });
}

/** The first engine frame arrived: note when the screen shows it. */
export function noteFirstFrame(): void {
  if (!early.on || early.firstFramePaintMs !== null) return;
  requestAnimationFrame(() =>
    setTimeout(() => {
      early.firstFramePaintMs ??= performance.now();
    }),
  );
}
