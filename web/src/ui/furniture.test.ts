import { describe, expect, test } from 'vitest';
import { chevronAt, overSymbols } from './furniture';

describe('the off-screen chevron (design §4.4 F16)', () => {
  const inside = { left: 0, top: 0, right: 400, bottom: 300 };

  test('none while the selection is in sight; else on the edge toward it, pointing at it', () => {
    expect(chevronAt(inside, 200, 150, [], 28)).toBeNull();
    const right = chevronAt(inside, 900, 150, [], 28)!;
    expect([right.x, right.y, right.angle]).toEqual([386, 150, 0]);
    const up = chevronAt(inside, 200, -500, [], 28)!;
    expect(up.x).toBe(200);
    expect(up.y).toBeCloseTo(14, 9);
    expect(up.angle).toBeCloseTo(-Math.PI / 2, 9);
  });

  test('it steps along its edge, toward the centre, clear of a piece of furniture', () => {
    const low = chevronAt(inside, 900, 290, [{ left: 340, top: 200, right: 400, bottom: 300 }], 28)!;
    expect(low.x).toBeCloseTo(386, 9);
    expect(low.y).toBe(200 - 14 - 4);
  });

  test('past a stacked cluster, however its pieces are listed, and never out of its rectangle (M12)', () => {
    const [zoom, compass] = [{ left: 340, top: 140, right: 400, bottom: 196 }, { left: 340, top: 200, right: 400, bottom: 300 }];
    // Stepping above the compass lands on the zoom pair, which the first pass had already passed.
    expect(chevronAt(inside, 900, 440, [zoom, compass], 28)!.y).toBe(140 - 14 - 4);
    expect(chevronAt(inside, 900, 440, [compass, zoom], 28)!.y).toBe(140 - 14 - 4);
    const tall = chevronAt(inside, 900, 290, [{ left: 340, top: 10, right: 400, bottom: 300 }], 28)!;
    expect(tall.y).toBe(14);
  });
});

test('an instrument yields while a symbol stands under it (CD2)', () => {
  const ob = new Float32Array([10, 10, 30, 30, 500, 500, 520, 520]);
  expect(overSymbols({ left: 25, top: 25, right: 60, bottom: 60 }, ob, 2)).toBe(true);
  expect(overSymbols({ left: 40, top: 40, right: 60, bottom: 60 }, ob, 2)).toBe(false);
  // Only the first `count` boxes are symbols; the rest are the chrome's own.
  expect(overSymbols({ left: 505, top: 505, right: 510, bottom: 510 }, ob, 1)).toBe(false);
});
