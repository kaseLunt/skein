import type { Hover, Selection } from './store';

/*
 * A leaf module (pre-flight L13): it imports nothing but the `Selection` and `Hover` types, so the store, the lists and the
 * scene can all use it with no import cycle.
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

/**
 * Whether two hovers ring the same thing (E9): a drone or a track as `sameSelection` compares them, a vehicle not in the
 * picture by its index, an area by its place among the areas drawn; never two of different kinds. Allocates nothing.
 */
export function sameHover(a: Hover, b: Hover | null): boolean {
  if (b === null || a.kind !== b.kind) return false;
  if (a.kind === 'vehicle') return a.v === (b as typeof a).v;
  if (a.kind === 'area') return a.i === (b as typeof a).i;
  return sameSelection(a, b as Selection);
}
