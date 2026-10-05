import { expect, test } from 'vitest';
import { TRACK_STRIDE } from '../transport/frame';
import { askedHolder, custodiansInto, heldInto, holdersOf, holdingOf } from './holders';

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

test('the same rule read from the drone: what a drone holds is the track whose holders name it (the Drones list, Task 5)', () => {
  const links = new Float32Array([3, 1, 0, 0, 6, 1, 0, 1, 40, 2, 7, 1, 8, 9, 9, 0]);
  expect([holdingOf(links, 3), holdingOf(links, 6), holdingOf(links, 40), holdingOf(links, 5)]).toEqual([
    { origin: 1, seq: 0, handover: false },
    { origin: 1, seq: 0, handover: true },
    { origin: 2, seq: 7, handover: true },
    null,
  ]);
  // Both readings agree on every link: a drone holds a track exactly when it is among that track's holders, by its kind.
  for (const drone of [3, 6, 8, 40]) {
    const h = holdingOf(links, drone)!;
    const of = holdersOf(links, h.origin, h.seq);
    expect((h.handover ? of.handover : of.custody).includes(drone)).toBe(true);
  }
});

test("the drone a track's card asks about: its first custodian in link order, else the first drone handing it over, else none (final review m-6)", () => {
  // (1, 0): drone 6 hands it over, listed first, and drone 3 holds it. (2, 7): drone 40 alone hands it over. (4, 1): no link.
  const links = new Float32Array([6, 1, 0, 1, 3, 1, 0, 0, 9, 1, 0, 0, 40, 2, 7, 1]);
  expect([askedHolder(links, 1, 0), askedHolder(links, 2, 7), askedHolder(links, 4, 1)]).toEqual([3, 40, null]);
  // The same answers `holdersOf` gives, the one rule read once.
  for (const [origin, seq] of [[1, 0], [2, 7], [4, 1]]) {
    const h = holdersOf(links, origin, seq);
    expect(askedHolder(links, origin, seq)).toBe(h.custody[0] ?? h.handover[0] ?? null);
  }
});

test('custodians per track count custody links alone: a drone handing over holds it but is no custodian (the short rule)', () => {
  const t = tracks([1, 1], [1, 2]);
  const links = new Float32Array([4, 1, 1, 0, 5, 1, 1, 1, 6, 1, 2, 0]);
  expect(Array.from(custodiansInto(new Uint8Array(2), t, 2, links))).toEqual([1, 1]);
  // Two custodians, a handover alone (none), a link to a track not in the picture (counted nowhere), and the buffer past
  // `count` left as it was: the per-frame loop reuses it.
  const more = tracks([1, 0], [2, 7], [4, 1]);
  const many = new Float32Array([3, 1, 0, 0, 6, 1, 0, 0, 40, 2, 7, 1, 8, 9, 9, 0]);
  expect(Array.from(custodiansInto(new Uint8Array(4).fill(7), more, 3, many))).toEqual([2, 0, 0, 7]);
  // The same counts `holdersOf` gives, the one rule read the other way.
  for (const [i, [origin, seq]] of [[1, 0], [2, 7], [4, 1]].entries()) expect(custodiansInto(new Uint8Array(3), more, 3, many)[i]).toBe(holdersOf(many, origin, seq).custody.length);
});
