/*
 * Which side of the stage the guide's card stands on. Its place is the bottom left, in the margin the map's fit leaves
 * beside the exercise area. On a short, wide window the map stands at the middle of the whole canvas, under the list
 * slot, so that margin is narrow and the card would cover the west of the map (at 1366 × 630, the crossing step 2 is
 * about); the margin at the right is then wide, and the card stands there, left of the instruments. Measured from the
 * map as it stands, so it holds for any tile and window. Pure.
 */

/** The card's width, px (`.guide-card` in app.css). */
export const CARD_PX = 264;
/** The gap the card keeps from the stage's edge, the furniture and the exercise area, px. */
export const CARD_GAP_PX = 16;
/** What a margin beside the exercise area must hold for the card to stand clear of the map, px. */
export const CARD_ROOM_PX = CARD_PX + 2 * CARD_GAP_PX;

/**
 * Where the exercise area's west and east edges stand on a north-up map, px from the canvas's left: `footprint` is the
 * ground under the canvas's corners (`view.footprint`: e then n, from the bottom left anticlockwise), `width` the
 * canvas's. Null for a canvas that shows no ground yet.
 */
export function areaEdges(area: { e0: number; e1: number }, footprint: ArrayLike<number>, width: number): { west: number; east: number } | null {
  const [left, right] = [footprint[0], footprint[2]];
  if (!(right > left) || !(width > 0)) return null;
  const x = (e: number) => ((e - left) / (right - left)) * width;
  return { west: x(area.e0), east: x(area.e1) };
}

/**
 * The side the card stands on: the left, its own, unless the margin there cannot hold it clear of the exercise area and
 * the right's can. `free` is what the card may use, px from the canvas's left: from the visible stage's left edge to the
 * instruments' left edge. With neither margin wide enough it stays at the left, over the map's edge; and with no map
 * measured (`edges` null: 3D, a turned map, no frame yet) too.
 */
export function cardSide(edges: { west: number; east: number } | null, free: { left: number; right: number }, room = CARD_ROOM_PX): 'left' | 'right' {
  if (edges === null) return 'left';
  return edges.west - free.left < room && free.right - edges.east >= room ? 'right' : 'left';
}
