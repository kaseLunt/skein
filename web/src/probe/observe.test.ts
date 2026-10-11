import { afterEach, expect, test, vi } from 'vitest';
import { LONG_FRAME_MS, loafsDuring } from './measure';
import { early, loafWindow, probeRequested, startEarlyObservers } from './observe';

test('the URL asks for the probe with ?probe=1 or ?probe=light; ?probe=0 is off, as ?lookahead=0 is', () => {
  expect(probeRequested('?probe=1')).toBe('1');
  expect(probeRequested('?seed=1&probe=light')).toBe('light');
  expect(probeRequested('?probe=0')).toBeNull();
  expect(probeRequested('?seed=1')).toBeNull();
});

test('long animation frames are counted inside the playback window only, over 50 ms, with the worst kept (design §7)', () => {
  const entries = [{ startTime: 90, duration: 80 }, { startTime: 110, duration: 49 }, { startTime: 120, duration: 50 }, { startTime: 130, duration: 61 }, { startTime: 400, duration: 120 }];
  expect(loafsDuring(entries, 100, 300, 50)).toEqual({ over: 1, worstMs: 61 });
  expect(loafsDuring([], 0, 1, 50)).toEqual({ over: 0, worstMs: null });
  // The budget's threshold, by default: "none over 50 ms".
  expect(LONG_FRAME_MS).toBe(50);
  expect(loafsDuring(entries, 100, 300)).toEqual({ over: 1, worstMs: 61 });
});

afterEach(() => vi.unstubAllGlobals());

test("a window's long animation frames are read whole: those the browser has queued and not yet handed to the observer are taken first (Task 10 review m-3)", () => {
  /** The browser's observers: what each has queued, handed over only on `takeRecords` here, never by its callback. */
  const observers: { type: string; queued: { startTime: number; duration: number }[] }[] = [];
  class Observer {
    static supportedEntryTypes = ['long-animation-frame'];
    entry = { type: '', queued: [] as { startTime: number; duration: number }[] };
    observe(o: { type: string }) {
      this.entry.type = o.type;
      observers.push(this.entry);
    }
    takeRecords() {
      return this.entry.queued.splice(0);
    }
  }
  vi.stubGlobal('PerformanceObserver', Observer);
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {} });
  startEarlyObservers('?probe=light');
  expect(early.supported).toEqual(['long-animation-frame']);
  const loaf = observers.find((o) => o.type === 'long-animation-frame')!;
  // A frame of 80 ms at the window's end, still queued when the window closes.
  loaf.queued.push({ startTime: 950, duration: 80 });
  expect(loafWindow(0, 1000)).toEqual({ over: 1, worstMs: 80 });
  expect(early.loafs).toEqual([{ startTime: 950, duration: 80 }]);
  // Taken once: a second read finds it already in hand, and nothing more queued.
  expect(loafWindow(0, 1000)).toEqual({ over: 1, worstMs: 80 });
  // A browser that reports none: null, never a perfect 0.
  early.supported = [];
  expect(loafWindow(0, 1000)).toBeNull();
});
