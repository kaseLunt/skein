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

/** A rectangle on the canvas, px from its top left (`StageRect`). */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The part of the stage a framed step's ground stands in: the camera's fit rectangle (`inset`, the visible stage less the
 * fit's own margins) less the column the card stands in, at the left of the visible stage (`visible`) or `card.inset`
 * px in from the canvas's right edge (`canvasW` wide), with the card's gap beside it. The whole fit rectangle where the
 * card would leave it no room at all.
 */
export function freeRect(visible: Rect, inset: Rect, card: { side: 'left' | 'right'; inset: number }, canvasW: number): Rect {
  const left = card.side === 'left' ? Math.max(inset.left, visible.left + CARD_ROOM_PX) : inset.left;
  const right = card.side === 'right' ? Math.min(inset.right, canvasW - card.inset - CARD_PX - CARD_GAP_PX) : inset.right;
  return right - left >= 1 ? { left, top: inset.top, right, bottom: inset.bottom } : inset;
}

/**
 * The box to ask the camera's box fit for so that the ground `want` stands whole, as large as it fits and centred, in
 * `free`, a part of the fit's rectangle `inset`. The fit centres the box it is given on `inset` and scales it by its own
 * rule, `unit` m per px for a box as many metres each way as `inset` is px (`flightScale`). So the box asked for is the
 * ground that fills `inset` once `want` fills `free`: the same shape as `inset`, centred on the ground that stands at
 * `inset`'s centre. East grows to the right and north up the screen, as on the map.
 */
export function frameGoal(want: { e0: number; n0: number; e1: number; n1: number }, inset: Rect, free: Rect, unit: number): { e0: number; n0: number; e1: number; n1: number } {
  const mpp = Math.max((want.e1 - want.e0) / (free.right - free.left), (want.n1 - want.n0) / (free.bottom - free.top));
  const e = (want.e0 + want.e1) / 2 - ((free.left + free.right) / 2 - (inset.left + inset.right) / 2) * mpp;
  const n = (want.n0 + want.n1) / 2 + ((free.top + free.bottom) / 2 - (inset.top + inset.bottom) / 2) * mpp;
  const [w, h] = [((inset.right - inset.left) * mpp) / unit, ((inset.bottom - inset.top) * mpp) / unit];
  return { e0: e - w / 2, n0: n - h / 2, e1: e + w / 2, n1: n + h / 2 };
}
