import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CARD_GAP_PX, CARD_PX, CARD_ROOM_PX, areaEdges, cardSide, frameGoal, freeRect } from './place';

/** A north-up map's footprint showing ground from `left` to `right` m east: e then n at each corner, from the bottom left. */
const footprint = (left: number, right: number) => [left, 0, right, 0, right, 5000, left, 5000];

describe('the side of the stage the guide’s card stands on', () => {
  test('the exercise area’s edges on screen follow the ground the canvas shows', () => {
    // 1,000 px of canvas over 20 km of ground, the 10 km area in its middle: from 250 to 750 px.
    expect(areaEdges({ e0: 0, e1: 10_000 }, footprint(-5000, 15_000), 1000)).toEqual({ west: 250, east: 750 });
    // The area off the canvas's left: negative px, as it stands.
    expect(areaEdges({ e0: 0, e1: 10_000 }, footprint(2000, 12_000), 1000)).toEqual({ west: -200, east: 800 });
    // No ground shown yet: the view's footprint is all zeros until the camera frames the stage.
    expect([areaEdges({ e0: 0, e1: 10_000 }, new Float64Array(16), 1000), areaEdges({ e0: 0, e1: 10_000 }, footprint(0, 10_000), 0)]).toEqual([null, null]);
  });

  test('the left is the card’s own side: it stays there whenever the margin holds it, and when neither margin does', () => {
    // 1600 × 900: the area from 585 to 1239 px of the canvas, the visible stage from 272, the instruments from 1440.
    expect(cardSide({ west: 585, east: 1239 }, { left: 272, right: 1440 })).toBe('left');
    // 1366 × 768: 250 px at the left and less at the right. Neither holds the card: it stays left, over the map's edge.
    expect(cardSide({ west: 522, east: 1044 }, { left: 272, right: 1200 })).toBe('left');
    // No map measured: 3D, a turned map, or no frame yet.
    expect(cardSide(null, { left: 272, right: 1200 })).toBe('left');
  });

  test('on a short, wide window the map stands at the canvas’s middle and the left margin is narrow: the card stands at the right, where it is clear of the map', () => {
    // 1366 × 630: the area from 439 to 879 px, the visible stage from 272 (167 px of margin), the instruments from 1200.
    expect(cardSide({ west: 439, east: 879 }, { left: 272, right: 1200 })).toBe('right');
    // With a drone's card in the list slot there the margin is 119 px: the right still.
    expect(cardSide({ west: 439, east: 879 }, { left: 320, right: 1200 })).toBe('right');
    // The threshold is the card and its two gaps, to the pixel, on each side.
    expect([cardSide({ west: 272 + CARD_ROOM_PX, east: 800 }, { left: 272, right: 1200 }), cardSide({ west: 272 + CARD_ROOM_PX - 1, east: 800 }, { left: 272, right: 1200 })]).toEqual(['left', 'right']);
    expect([cardSide({ west: 400, east: 1200 - CARD_ROOM_PX }, { left: 272, right: 1200 }), cardSide({ west: 400, east: 1200 - CARD_ROOM_PX + 1 }, { left: 272, right: 1200 })]).toEqual(['right', 'left']);
  });

  test('the card’s width here is the stylesheet’s', () => {
    const css = readFileSync(new URL('../ui/app.css', import.meta.url), 'utf8');
    expect(/\.guide-card \{[^}]*\bwidth: (\d+)px;/.exec(css)?.[1]).toBe(String(CARD_PX));
    expect(CARD_ROOM_PX).toBe(CARD_PX + 2 * CARD_GAP_PX);
  });
});

describe('a step’s frame: the ground that stands in the part of the stage the card leaves free', () => {
  const visible = { left: 272, top: 0, right: 1552, bottom: 734 };
  const inset = { left: 296, top: 56, right: 1528, bottom: 710 };
  /** The camera's own rule for a box (`flightScale`): its centre on the inset's, 1.25 times the scale that fills it. */
  const fit = (box: { e0: number; n0: number; e1: number; n1: number }, r: typeof inset) => {
    const mpp = 1.25 * Math.max((box.e1 - box.e0) / (r.right - r.left), (box.n1 - box.n0) / (r.bottom - r.top));
    const [ce, cn, cx, cy] = [(box.e0 + box.e1) / 2, (box.n0 + box.n1) / 2, (r.left + r.right) / 2, (r.top + r.bottom) / 2];
    return { mpp, x: (e: number) => cx + (e - ce) / mpp, y: (n: number) => cy - (n - cn) / mpp };
  };

  test('the free part is the fit’s rectangle less the card’s column: at the left of the visible stage, or in from the canvas’s right edge', () => {
    expect(freeRect(visible, inset, { side: 'left', inset: 0 }, 1552)).toEqual({ left: 272 + CARD_ROOM_PX, top: 56, right: 1528, bottom: 710 });
    // At the right the card stands 134 px in from the canvas's edge, left of the instruments: its left edge less the gap.
    expect(freeRect(visible, inset, { side: 'right', inset: 134 }, 1552)).toEqual({ left: 296, top: 56, right: 1552 - 134 - CARD_PX - CARD_GAP_PX, bottom: 710 });
    // A stage with no room beside the card: the whole fit rectangle, the card over the map as it must be.
    const narrow = { left: 272, top: 0, right: 560, bottom: 400 };
    const tight = { left: 296, top: 56, right: 536, bottom: 376 };
    expect(freeRect(narrow, tight, { side: 'left', inset: 0 }, 560)).toEqual(tight);
  });

  test('fitted by the camera’s box rule, the wanted ground fills the free part: whole, centred, and touching it on its tighter side', () => {
    const want = { e0: 4500, n0: 4500, e1: 10300, n1: 10300 };
    for (const card of [{ side: 'left' as const, inset: 0 }, { side: 'right' as const, inset: 134 }]) {
      const free = freeRect(visible, inset, card, 1552);
      const view = fit(frameGoal(want, inset, free, 1.25), inset);
      const on = { left: view.x(want.e0), right: view.x(want.e1), top: view.y(want.n1), bottom: view.y(want.n0) };
      // Whole inside the free part, to a hundredth of a px.
      expect([on.left >= free.left - 0.01, on.right <= free.right + 0.01, on.top >= free.top - 0.01, on.bottom <= free.bottom + 0.01], card.side).toEqual([true, true, true, true]);
      // Centred in it, and as large as it fits: this square ground touches the free part's top and bottom.
      expect(Math.abs((on.left + on.right) / 2 - (free.left + free.right) / 2)).toBeLessThan(0.01);
      expect([Math.abs(on.top - free.top) < 0.01, Math.abs(on.bottom - free.bottom) < 0.01], card.side).toEqual([true, true]);
      expect(view.mpp).toBeCloseTo(5800 / (free.bottom - free.top), 6);
    }
    // A wide ground touches the sides instead.
    const wide = { e0: 900, n0: 3250, e1: 3300, n1: 4950 };
    const narrowFree = { left: 600, top: 56, right: 1200, bottom: 710 };
    const view = fit(frameGoal(wide, inset, narrowFree, 1.25), inset);
    expect([view.x(wide.e0), view.x(wide.e1)].map((x) => Math.round(x * 100) / 100)).toEqual([600, 1200]);
    expect(view.y(wide.n1)).toBeGreaterThan(56);
    expect(view.y(wide.n0)).toBeLessThan(710);
  });
});
