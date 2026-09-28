import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * How often changing figures refresh, Hz: spec §9 rule 7 allows at most 2 Hz in labels and 4 Hz in
 * the HUD, and every figure but the mission clock (4 Hz) keeps to 2 Hz: the labels' text, the HUD's
 * counts and message rate, the panels' figures, the drone queries behind them and the timeline's
 * simulated band. The one place the rate is written.
 */
export const FIGURE_HZ = 2;
/** The same cadence as an interval, ms. */
export const FIGURE_MS = 1000 / FIGURE_HZ;
/** The mission clock updates four times a second, the HUD's limit (spec §9 rule 7); so does a seek's status. */
export const CLOCK_HZ = 4;

/**
 * A value read at most `hz` times a second, re-rendering only when it changes (compared with
 * `same`): changing figures update at a limited rate so they do not jitter (spec §9 rule 7), and
 * the frame loop never touches React state. A change of `resampleOn` (a state the caller follows
 * live, such as a flag an operator input sets) is read at once, before the browser paints, so the
 * figures that depend on it never show it late.
 */
export function useSampled<T>(read: () => T, hz: number, same: (a: T, b: T) => boolean = Object.is, resampleOn?: unknown): T {
  const latest = useRef(read);
  const compare = useRef(same);
  useLayoutEffect(() => {
    latest.current = read;
    compare.current = same;
  });
  const [value, setValue] = useState(read);
  const sample = useRef(() =>
    setValue((prev) => {
      const next = latest.current();
      return compare.current(prev, next) ? prev : next;
    }),
  );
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
