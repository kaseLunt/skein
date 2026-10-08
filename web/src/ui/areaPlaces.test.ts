import { describe, expect, test } from 'vitest';
import { STRICT_PX, boxInside, evenOdd, standsIn, strictlyInside } from './areaPlaces';

/** Outlines as the label layer keeps them, (x, y px, 1) per corner, one after another in one buffer. */
function outlines(...polys: [number, number][][]): { xy: Float64Array; from: number[] } {
  const from: number[] = [];
  const flat: number[] = [];
  for (const poly of polys) {
    from.push(flat.length / 3);
    for (const [x, y] of poly) flat.push(x, y, 1);
  }
  return { xy: new Float64Array(flat), from };
}

describe("where an area's label may stand (Task 12b review I1)", () => {
  // Two squares sharing a side at x 100, and a U, its notch from x 140 to 160 open at the top down to y 60.
  const left: [number, number][] = [
    [0, 0],
    [100, 0],
    [100, 100],
    [0, 100],
  ];
  const right: [number, number][] = [
    [100, 0],
    [200, 0],
    [200, 100],
    [100, 100],
  ];
  const u: [number, number][] = [
    [100, 0],
    [140, 0],
    [140, 60],
    [160, 60],
    [160, 0],
    [200, 0],
    [200, 100],
    [100, 100],
  ];
  const { xy, from } = outlines(left, right, u);

  test('a point on a side, a shared one among them, is strictly inside neither area; one more than STRICT_PX in is', () => {
    expect([strictlyInside(xy, from[0], 4, 100, 50), strictlyInside(xy, from[1], 4, 100, 50)]).toEqual([false, false]);
    expect([strictlyInside(xy, from[0], 4, 100 - STRICT_PX, 50), strictlyInside(xy, from[0], 4, 100 - STRICT_PX - 0.01, 50)]).toEqual([false, true]);
    expect(strictlyInside(xy, from[1], 4, NaN, 50)).toBe(false);
    expect([evenOdd(xy, from[0], 4, 50, 50), evenOdd(xy, from[0], 4, 150, 50)]).toEqual([true, false]);
  });

  test('a box lies wholly inside only with no side within STRICT_PX of it: a box across a notch, all four corners inside, is not', () => {
    expect(boxInside(xy, from[1], 4, 120, 20, 180, 40)).toBe(true);
    // Touching the shared side, or straddling it.
    expect(boxInside(xy, from[1], 4, 100, 20, 180, 40)).toBe(false);
    expect(boxInside(xy, from[1], 4, 80, 20, 180, 40)).toBe(false);
    // In the U every corner of the box (110, 40)–(190, 90) is inside, and its centre, but the notch runs up into it.
    const probes = [
      [110, 40],
      [190, 40],
      [110, 90],
      [190, 90],
      [150, 65],
    ];
    expect(probes.map(([x, y]) => strictlyInside(xy, from[2], 8, x, y))).toEqual([true, true, true, true, true]);
    expect(boxInside(xy, from[2], 8, 110, 40, 190, 90)).toBe(false);
    // Clear of the notch's floor (y 60) by more than STRICT_PX, inside; within it, not.
    expect(boxInside(xy, from[2], 8, 110, 61.5, 190, 90)).toBe(true);
    expect(boxInside(xy, from[2], 8, 110, 60.5, 190, 90)).toBe(false);
  });

  test("a box stands in a neighbour when its centre or a corner lies strictly inside it and its own point does not", () => {
    // The left square's label by the shared side's middle, out to the right: in the right square.
    expect(standsIn(xy, from[1], 4, 106, 41, 186, 59, 100, 50)).toBe(true);
    // Only its bottom-right corner in: still in.
    expect(standsIn(xy, from[1], 4, 30, -20, 120, 10, 60, 0)).toBe(true);
    // Its point inside the right square too (an area within another): not a neighbour's.
    expect(standsIn(xy, from[1], 4, 106, 41, 186, 59, 104, 50)).toBe(false);
    // Clear of it, or only touching its side.
    expect(standsIn(xy, from[1], 4, 10, 41, 94, 59, 100, 50)).toBe(false);
    expect(standsIn(xy, from[1], 4, 10, 41, 100, 59, 100, 50)).toBe(false);
  });
});
