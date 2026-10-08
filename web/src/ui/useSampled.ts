import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * What the rate-limited panel updates cost, for the §8.2 probe (`panelUpdateMs`, design §7's panel row): each update's
 * time, ms, the read that found its new value, then React's render that shows it through its commit (`useSampled`), in
 * order while `times` has room (`updates` counts them all). The wait between the two, while React's scheduled render
 * stands behind other work (a canvas frame, the worker's frames), is not the panel's and is left out. The labels'
 * `labelCost` pattern: the probe resets the counts and gives `times` room for a run; nothing else reads them.
 */
export const panelCost = { times: new Float32Array(4096), updates: 0 };

/**
 * Begin a run of panel updates (the probe's 16× playback): the counts reset now, so the run's figures hold its own updates
 * only, none from before it nor from another run, and the buffer's room is the run's. The reader returned gives the run's
 * timed updates, ms, and how many there were.
 */
export function panelRun(): () => { times: number[]; updates: number } {
  panelCost.updates = 0;
  return () => ({ times: Array.from(panelCost.times.subarray(0, Math.min(panelCost.updates, panelCost.times.length))), updates: panelCost.updates });
}

/**
 * A value read at most `hz` times a second (the rates are in `rates.ts`), re-rendering only when it
 * changes (compared with `same`): changing figures update at a limited rate so they do not jitter
 * (spec §9 rule 7), and the frame loop never touches React state. A change of `resampleOn` (a state
 * the caller follows live, such as a flag an operator input sets) is read at once, before the
 * browser paints, so the figures that depend on it never show it late. Each update is timed into
 * `panelCost`: its read, its render and its commit.
 */
export function useSampled<T>(read: () => T, hz: number, same: (a: T, b: T) => boolean = Object.is, resampleOn?: unknown): T {
  const latest = useRef(read);
  const compare = useRef(same);
  useLayoutEffect(() => {
    latest.current = read;
    compare.current = same;
  });
  const [value, setValue] = useState(read);
  // An update's cost: the read that found the value now rendering (ms), when the render that shows it began (−1: none
  // pending), and the value last committed.
  const cost = useRef({ readMs: 0, renderAt: -1, shown: value });
  const sample = useRef(() =>
    setValue((prev) => {
      const t = performance.now();
      const next = latest.current();
      if (compare.current(prev, next)) return prev;
      cost.current.readMs = performance.now() - t;
      return next;
    }),
  );
  // This render shows a new value: its update's render begins here, at the hook, before the rest of the panel renders.
  const c = cost.current;
  if (!Object.is(value, c.shown) && c.renderAt < 0) c.renderAt = performance.now();
  // After the commit that shows it, before the browser paints: the read, the render and the commit, timed.
  useLayoutEffect(() => {
    const now = cost.current;
    if (now.renderAt >= 0) {
      if (panelCost.updates < panelCost.times.length) panelCost.times[panelCost.updates] = now.readMs + performance.now() - now.renderAt;
      panelCost.updates++;
      now.renderAt = -1;
    }
    now.shown = value;
  }, [value]);
  useEffect(() => {
    sample.current();
    const id = setInterval(sample.current, 1000 / hz);
    return () => clearInterval(id);
  }, [hz]);
  const followed = useRef(resampleOn);
  useLayoutEffect(() => {
    if (Object.is(followed.current, resampleOn)) return;
    followed.current = resampleOn;
    sample.current();
  }, [resampleOn]);
  return value;
}

/** Shallow equality of two plain objects or arrays of primitives. */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
