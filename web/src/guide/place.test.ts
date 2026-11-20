import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CARD_GAP_PX, CARD_PX, CARD_ROOM_PX, areaEdges, cardSide } from './place';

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
