import type { LongTask, Shift } from './measure';

/**
 * What the page records from its first moments for the §8.2 probe, when the URL asks for one
 * (`?probe`): largest contentful paint, layout shifts and long tasks, gathered from the start, when
 * the first frame of the simulation reached the screen, and whether the page was hidden. A browser
 * without an entry type (Safari has no long tasks or LCP) leaves it out of `supported`, and the probe
 * reports that figure as null, never as a perfect score.
 */
export const early = {
  on: false,
  lcp: null as { ms: number; element: string } | null,
  shifts: [] as Shift[],
  longTasks: [] as LongTask[],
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
    new PerformanceObserver(cb).observe({ type, buffered: true });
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
