import { expect, test } from 'vitest';
import { TRACK_STRIDE } from '../transport/frame';
import { heldInto, holdersOf } from './holders';

/** Operator tracks (origin, seq), ascending by identity, as the frame holds them. */
const tracks = (...ids: [number, number][]) => {
  const t = new Float32Array(ids.length * TRACK_STRIDE);
  ids.forEach(([origin, seq], i) => t.set([origin, seq], i * TRACK_STRIDE));
  return t;
};

test('one rule: a track is held while any custody link reaches it, a drone handing over included (Task 4 review I-1)', () => {
  // (1, 0): drone 3 holds it and drone 6 hands it over. (2, 7): drone 40 hands it over, and nobody holds it yet.
  // (4, 1): no link. A link to a track not in the picture holds nothing.
  const t = tracks([1, 0], [2, 7], [4, 1]);
  const links = new Float32Array([3, 1, 0, 0, 6, 1, 0, 1, 40, 2, 7, 1, 8, 9, 9, 0]);
  expect(Array.from(heldInto(new Uint8Array(4).fill(7), t, 3, links))).toEqual([1, 1, 0, 7]);
  expect(holdersOf(links, 1, 0)).toEqual({ custody: [3], handover: [6] });
  expect(holdersOf(links, 2, 7)).toEqual({ custody: [], handover: [40] });
  expect(holdersOf(links, 4, 1)).toEqual({ custody: [], handover: [] });
});
