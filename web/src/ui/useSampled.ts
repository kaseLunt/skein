import { useEffect, useRef, useState } from 'react';

/**
 * A value read at most `hz` times a second, re-rendering only when it changes (compared with
 * `same`): changing figures update at a limited rate so they do not jitter (spec §9 rule 7), and
 * the frame loop never touches React state.
 */
export function useSampled<T>(read: () => T, hz: number, same: (a: T, b: T) => boolean = Object.is): T {
  const latest = useRef(read);
  const compare = useRef(same);
  useEffect(() => {
    latest.current = read;
    compare.current = same;
  });
  const [value, setValue] = useState(read);
  useEffect(() => {
    const sample = () =>
      setValue((prev) => {
        const next = latest.current();
        return compare.current(prev, next) ? prev : next;
      });
    sample();
    const id = setInterval(sample, 1000 / hz);
    return () => clearInterval(id);
  }, [hz]);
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
