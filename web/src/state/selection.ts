import type { Selection } from './store';

/*
 * A leaf module (pre-flight L13): it imports nothing but the `Selection` type, so the store, the lists and the scene can
 * all use it with no import cycle.
 */

/** A selection's key, as the inspector's `data-selected` and a row's `data-sel` give it: `drone:12`, `track:12.3`. */
export function selectionKey(s: Selection): string {
  return s.kind === 'drone' ? `drone:${s.id}` : `track:${s.origin}.${s.seq}`;
}

/** Whether two selections name the same drone or track. Allocates nothing. */
export function sameSelection(a: Selection, b: Selection | null): boolean {
  if (b === null || a.kind !== b.kind) return false;
  return a.kind === 'drone' ? a.id === (b as typeof a).id : a.origin === (b as typeof a).origin && a.seq === (b as typeof a).seq;
}
