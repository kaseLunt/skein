/*
 * Where an area's label may stand, tested against the outlines on screen (OD42 1; Task 12b review I1): a place counts as
 * inside its own area only when the label's whole box lies inside the outline, and a place never stands in a neighbour.
 * An outline is `count` corners of `xy` from corner `from` on, (x, y px, then a third value) each, as the label layer
 * projects them. Pure and allocation-free.
 */

/** A point lies strictly inside an outline on screen only when it is more than this from every side, px. */
export const STRICT_PX = 1;

/** The squared distance from (x, y) to the segment (ax, ay)–(bx, by). */
function toSegment2(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
  const ex = x - ax - t * dx;
  const ey = y - ay - t * dy;
  return ex * ex + ey * ey;
}

/** Whether (x, y) lies inside the outline by the even–odd rule, its sides included or not as they fall. */
export function evenOdd(xy: Float64Array, from: number, count: number, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const a = (from + i) * 3;
    const c = (from + j) * 3;
    const yi = xy[a + 1];
    const yj = xy[c + 1];
    if (yi > y !== yj > y && x < xy[a] + ((y - yi) * (xy[c] - xy[a])) / (yj - yi)) inside = !inside;
  }
  return inside;
}

/**
 * Whether (x, y) lies strictly inside the outline: inside it by the even–odd rule and more than `STRICT_PX` from every side.
 * A point on a side, a shared side among them, is inside neither area. NaN is inside none.
 */
export function strictlyInside(xy: Float64Array, from: number, count: number, x: number, y: number): boolean {
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const a = (from + i) * 3;
    const c = (from + j) * 3;
    if (toSegment2(x, y, xy[a], xy[a + 1], xy[c], xy[c + 1]) <= STRICT_PX * STRICT_PX) return false;
  }
  return evenOdd(xy, from, count, x, y);
}

/** The part of a segment Liang–Barsky's clip keeps, as two parameters along it. */
const kept = new Float64Array(2);

/** One clip step: the segment's run against one side of the box (`p` its rate across it, `q` its room); false if all is cut. */
function clip(p: number, q: number): boolean {
  if (p === 0) return q >= 0;
  const r = q / p;
  if (p < 0) {
    if (r > kept[1]) return false;
    if (r > kept[0]) kept[0] = r;
  } else {
    if (r < kept[0]) return false;
    if (r < kept[1]) kept[1] = r;
  }
  return true;
}

/** Whether the segment (ax, ay)–(bx, by) meets the closed box (x0, y0)–(x1, y1). */
function meetsBox(ax: number, ay: number, bx: number, by: number, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  kept[0] = 0;
  kept[1] = 1;
  return clip(-dx, ax - x0) && clip(dx, x1 - ax) && clip(-dy, ay - y0) && clip(dy, y1 - ay);
}

/**
 * Whether the box (x0, y0)–(x1, y1) lies wholly inside the outline: its centre inside, and no side within `STRICT_PX` of
 * it. With no side meeting the box grown so, the whole box lies on the centre's side of the outline.
 */
export function boxInside(xy: Float64Array, from: number, count: number, x0: number, y0: number, x1: number, y1: number): boolean {
  if (!evenOdd(xy, from, count, (x0 + x1) / 2, (y0 + y1) / 2)) return false;
  const g = STRICT_PX;
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const a = (from + i) * 3;
    const c = (from + j) * 3;
    if (meetsBox(xy[c], xy[c + 1], xy[a], xy[a + 1], x0 - g, y0 - g, x1 + g, y1 + g)) return false;
  }
  return true;
}

/**
 * Whether the box (x0, y0)–(x1, y1) stands in the outline as a neighbour's: its centre or a corner strictly inside it, while
 * the label's own point (px, py), the outline point it stands by or its vertex mean, is not. So a label may stand inside
 * another area that holds its point (an area within another), never in one beside it, nor across a side the two share.
 */
export function standsIn(xy: Float64Array, from: number, count: number, x0: number, y0: number, x1: number, y1: number, px: number, py: number): boolean {
  const into =
    strictlyInside(xy, from, count, (x0 + x1) / 2, (y0 + y1) / 2) ||
    strictlyInside(xy, from, count, x0, y0) ||
    strictlyInside(xy, from, count, x1, y0) ||
    strictlyInside(xy, from, count, x0, y1) ||
    strictlyInside(xy, from, count, x1, y1);
  return into && !strictlyInside(xy, from, count, px, py);
}
