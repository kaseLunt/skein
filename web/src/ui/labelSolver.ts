import { LINE_PX } from '../scene/lineWidths';
import { MAX_MARKS } from '../scene/marks';

/**
 * Collision-aware label placement (spec §9 rule 4). Labels go by priority, highest first
 * (selected > high priority > alerts > the rest), so low priority hides first. Each takes the
 * first of eight candidate places (`SLOTS`: the one it held last frame first, then the others in
 * order) that stays inside the visible stage (the screen less the panels docked over it), clears
 * every obstacle (the marks and the stage chrome the layer passes in) but its own, and keeps
 * `LABEL_GAP_PX` from every placed label and leader and from the chrome. An alert or more that
 * finds none tries the same places again allowed over symbols, never the chrome (`COVER_PRIORITY`):
 * it covers a symbol rather than hide; any other label that finds none hides. A label placed out in
 * a far slot gets a leader line, and
 * takes that slot only if the leader's way is clear too; the leader is then stored like a label,
 * so no label placed after it lands on or against it. No two placed labels come within the gap of
 * each other, no leader runs under or against a label or another leader, and no placed label or
 * leader but a covering alert's overlaps an obstacle other than its own, however crowded the
 * screen: every box is indexed wherever it lies. Eight places are not every place (an alert tries
 * sixteen at most, over its two passes), so a label can hide while room remains elsewhere; the layer
 * reports hidden alerts.
 *
 * A label may also offer other anchors (`altCount`; OD42 1: an area's points along its own outline), each a point with the
 * slots it allows (`altMask`). Its own anchor's eight slots are tried first, as ever, those its layer allows (`ownMask`:
 * every one, but where an area's label would stand in a neighbour, Task 12b review I1, or where a grid figure takes the one
 * slot that centres it on its line, Q18); then each other anchor's near slots, in order, then their far slots, each far
 * slot with its leader to that point, under the same rules. The place it held last frame, anchor and slot (`prev`,
 * `anchor * SLOTS + slot`), is tried before all while its anchor's mask still allows it.
 *
 * A label may also name hard obstacles (`hardCount`; Task 16, the design review's STOP 2: a group label's own members' cell
 * boxes): boxes it and its leader keep clear of in both passes, the cover pass's too, wherever they lie.
 *
 * Pure and allocation-free: every buffer is preallocated in `LabelBuffers`.
 */

/** Most labels placed per frame. */
export const MAX_LABELS = 320;
/** Most stage-chrome boxes (`[data-chrome]`) the labels keep clear of. */
export const MAX_CHROME = 16;
/**
 * Most obstacles per frame: every mark the stage can draw (`MAX_MARKS`: the ghosts, the ground
 * station, the tracks and the drones) and then the chrome, which is stored after the symbols, so a
 * full stage never pushes the chrome out.
 */
export const MAX_OBSTACLES = MAX_MARKS + MAX_CHROME;
/** Gap between the box a label keeps clear of and the label, px: near slots, and far slots that take a leader. */
export const NEAR_GAP_PX = 6;
export const FAR_GAP_PX = 24;
/** Slots, in the order tried: right, left, above, below, then the same four farther out. */
export const SLOTS = 8;
/** The first far slot: from here on a label takes a leader line back to what it names. */
export const FAR_SLOT = 4;
/** A slot mask that allows every slot. */
export const EVERY_SLOT = (1 << SLOTS) - 1;
/**
 * A label of at least this priority (an alert, `PRIORITY.alert`) that finds no free slot tries
 * them again over symbols: still clear of every label, leader and the stage chrome, its leader
 * too, but not of other symbols.
 */
export const COVER_PRIORITY = 6;
/**
 * The least space between a label and another label, a leader or the stage chrome, px. Two pills
 * edge to edge read as one block (the 78 % opaque pills merge; the readability audit found seven
 * such pairs). Two whole pixels of ground is the thinnest band that is no hairline (spec §9
 * rule 9: nothing under 1.5 px, and labels sit on whole pixels), as wide as a leader's stroke, so
 * a leader never reads as a label's border. With the pill's 1 px and 4 px padding and the 16 px
 * line round the 12 px type, the text of two stacked labels then stands about 11 px apart, against
 * about 7 px between the lines of one label. Symbols are not padded: a slot already stands off its
 * own, and a pill beside a foreign symbol's halo does not merge with it.
 */
export const LABEL_GAP_PX = 2;
/** The leader's stroke, px: a whole number, so aligned (`alignStroke`) it covers whole pixels. */
const LEADER_PX = LINE_PX.labelLeader;
/**
 * Most other anchors stored per frame, over every label (`altX`); one label offers at most `MAX_LABEL_ALTS`. The out-of-contact
 * group labels, offered first, take at most half (the label layer's `GROUP_ALTS`, Task 16), so the areas and the grid keep at
 * least the 1024 they had: whatever the group labels leave, the whole 2048 with none on the stage.
 */
export const MAX_ALTS = 2048;
export const MAX_LABEL_ALTS = 255;
/** Most hard obstacles stored per frame, over every label (`hard`): a box for every mark the stage can draw. */
export const MAX_HARD = MAX_MARKS;
/** Side of the screen buckets that speed up overlap tests, px, and most buckets along each side. */
const BUCKET_PX = 64;
const MAX_SIDE = 64;
/** Most boxes stored per frame: every obstacle, and every placed label with its leader. */
const MAX_BOXES = MAX_OBSTACLES + 2 * MAX_LABELS;
/**
 * Bucket list entries: every stored box is listed in each bucket it touches, however many share a
 * bucket. This is room for every box to touch eight buckets (a label up to 128 × 64 px touches at
 * most 3 × 2); past it the overlap test reads every box, so nothing goes unchecked.
 */
const MAX_ENTRIES = MAX_BOXES * 8;

export interface LabelBuffers {
  /** Labels. */
  count: number;
  /** Anchor, px: the label centres on it beside its box, and its leader points to it. */
  ax: Float32Array;
  ay: Float32Array;
  /**
   * The box each label keeps clear of, around its anchor (x0, y0, x1, y1): its symbol as drawn,
   * halo included; a badge's cluster; or the anchor itself. Slots stand off its edges.
   */
  ref: Float32Array;
  w: Float32Array;
  h: Float32Array;
  priority: Float32Array;
  /** The obstacle that is each label's own symbol, which it may touch (−1 for none). */
  own: Int16Array;
  /**
   * The place each label held last frame, `anchor * SLOTS + slot` (−1 for none; its own anchor's slot alone where it offers
   * no other): tried first, so labels do not flip.
   */
  prev: Int16Array;
  /**
   * The slots each label's own anchor allows, bit `s` for slot `s`: every one (0xff), but where an area's label would stand
   * in a neighbour (Task 12b review I1) or where a grid figure takes the one slot that centres it on its line (Q18).
   */
  ownMask: Uint8Array;
  /**
   * Each label's other anchors: how many (0 for none), from which entry of `altX`, `altY` and `altMask`: a point, px, where
   * a NaN never places, and the slots it allows, bit `s` for slot `s`. Its own anchor is anchor 0; these are 1 on.
   */
  altCount: Uint8Array;
  altStart: Uint16Array;
  alts: number;
  altX: Float32Array;
  altY: Float32Array;
  altMask: Uint8Array;
  /**
   * Each label's hard obstacles: how many (0 for none), from which entry of `hard`, each a box (x0, y0, x1, y1) that the label
   * and its leader keep clear of in both passes, the cover pass's too (`COVER_PRIORITY`), wherever it lies: a group label's
   * own members' cell boxes (Task 16), so `n OUT` never covers what it names.
   */
  hardCount: Uint16Array;
  hardStart: Uint16Array;
  hards: number;
  hard: Float32Array;
  /** Obstacles: symbols' boxes (x0, y0, x1, y1), which labels avoid. */
  obstacles: number;
  ob: Float32Array;
  /**
   * How many of the obstacles, the last ones, are the stage chrome rather than symbols: it sits
   * over the labels, so no label covers it, not even an alert (`COVER_PRIORITY`).
   */
  chrome: number;
  /**
   * Results: each label's top-left corner, on whole pixels, slot (−1 when hidden), and the anchor it stands by (0 its own),
   * where its leader runs (`leaderInto`); its own anchor and box stay as given.
   */
  x: Float32Array;
  y: Float32Array;
  slot: Int8Array;
  anchor: Uint8Array;
  /**
   * Scratch: the placing order, the stored boxes (the obstacles first, then each placed label and
   * its leader, if it has one) and their buckets.
   */
  order: Uint16Array;
  boxes: Float32Array;
  boxCount: number;
  cols: number;
  rows: number;
  /** Each bucket's first list entry (−1 for none), each entry's next (−1 ends a list) and box. */
  head: Int32Array;
  next: Int32Array;
  item: Uint16Array;
  entries: number;
  /** The list entries ran out this frame: overlap tests read every stored box. */
  overflow: boolean;
}

export function labelBuffers(): LabelBuffers {
  return {
    count: 0,
    ax: new Float32Array(MAX_LABELS),
    ay: new Float32Array(MAX_LABELS),
    ref: new Float32Array(MAX_LABELS * 4),
    w: new Float32Array(MAX_LABELS),
    h: new Float32Array(MAX_LABELS),
    priority: new Float32Array(MAX_LABELS),
    own: new Int16Array(MAX_LABELS).fill(-1),
    prev: new Int16Array(MAX_LABELS).fill(-1),
    ownMask: new Uint8Array(MAX_LABELS).fill(EVERY_SLOT),
    altCount: new Uint8Array(MAX_LABELS),
    altStart: new Uint16Array(MAX_LABELS),
    alts: 0,
    altX: new Float32Array(MAX_ALTS),
    altY: new Float32Array(MAX_ALTS),
    altMask: new Uint8Array(MAX_ALTS),
    hardCount: new Uint16Array(MAX_LABELS),
    hardStart: new Uint16Array(MAX_LABELS),
    hards: 0,
    hard: new Float32Array(MAX_HARD * 4),
    obstacles: 0,
    ob: new Float32Array(MAX_OBSTACLES * 4),
    chrome: 0,
    x: new Float32Array(MAX_LABELS),
    y: new Float32Array(MAX_LABELS),
    slot: new Int8Array(MAX_LABELS).fill(-1),
    anchor: new Uint8Array(MAX_LABELS),
    order: new Uint16Array(MAX_LABELS),
    boxes: new Float32Array(MAX_BOXES * 4),
    boxCount: 0,
    cols: 0,
    rows: 0,
    head: new Int32Array(MAX_SIDE * MAX_SIDE),
    next: new Int32Array(MAX_ENTRIES),
    item: new Uint16Array(MAX_ENTRIES),
    entries: 0,
    overflow: false,
  };
}

/** The bucket index of screen coordinate `v` along a side of `n` buckets, clamped onto the grid. */
function bucket(v: number, n: number): number {
  return Math.min(n - 1, Math.max(0, Math.floor(v / BUCKET_PX)));
}

/**
 * Where to centre a line `widthPx` wide (a whole number) across its length so that it covers whole
 * pixels: on a pixel edge for an even width, on a pixel centre for an odd one. A line centred
 * anywhere else spreads over one more row of pixels, none of them at full ink.
 */
export function alignStroke(v: number, widthPx: number): number {
  const offset = (widthPx / 2) % 1;
  return Math.round(v - offset) + offset;
}

/**
 * The top-left corner of a `w × h` label in slot `s` about anchor (ax, ay), which keeps clear of the box (x0, y0)–(x1, y1),
 * on whole pixels, into `out[0..1]`: the one rule for where a slot stands, which the solver places by and a layer that
 * refuses places (`ownMask`, `altMask`) reads.
 */
export function slotCorner(ax: number, ay: number, x0: number, y0: number, x1: number, y1: number, w: number, h: number, s: number, out: Float64Array): void {
  const gap = s < FAR_SLOT ? NEAR_GAP_PX : FAR_GAP_PX;
  const side = s & 3;
  const x = side === 0 ? x1 + gap : side === 1 ? x0 - gap - w : ax - w / 2;
  const y = side === 2 ? y0 - gap - h : side === 3 ? y1 + gap : ay - h / 2;
  out[0] = Math.round(x);
  out[1] = Math.round(y);
}

/** The top-left corner of label `i` in slot `s`, on whole pixels, into `out[0..1]`. */
function corner(b: LabelBuffers, i: number, s: number, out: Float64Array): void {
  const o = i * 4;
  slotCorner(b.ax[i], b.ay[i], b.ref[o], b.ref[o + 1], b.ref[o + 2], b.ref[o + 3], b.w[i], b.h[i], s, out);
}

/**
 * Store a box and list it in every bucket it touches. Clamping onto the grid keeps the bucket
 * ranges of two overlapping boxes overlapping, so a box beyond the grid's edge is still found.
 */
function addBox(b: LabelBuffers, x0: number, y0: number, x1: number, y1: number): void {
  const k = b.boxCount++;
  b.boxes[k * 4] = x0;
  b.boxes[k * 4 + 1] = y0;
  b.boxes[k * 4 + 2] = x1;
  b.boxes[k * 4 + 3] = y1;
  if (b.overflow) return;
  const c0 = bucket(x0, b.cols);
  const c1 = bucket(x1, b.cols);
  const r1 = bucket(y1, b.rows);
  for (let r = bucket(y0, b.rows); r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (b.entries >= MAX_ENTRIES) {
        b.overflow = true;
        return;
      }
      const e = b.entries++;
      const cell = r * b.cols + c;
      b.item[e] = k;
      b.next[e] = b.head[cell];
      b.head[cell] = e;
    }
  }
}

/** Whether stored box `k` and the box (x0, y0)–(x1, y1) overlap; touching edges do not. */
function hits(b: LabelBuffers, k: number, x0: number, y0: number, x1: number, y1: number): boolean {
  const o = k * 4;
  return x0 < b.boxes[o + 2] && x1 > b.boxes[o] && y0 < b.boxes[o + 3] && y1 > b.boxes[o + 1];
}

/** The part of the viewport labels may take this solve (x0, y0, x1, y1): the visible stage. */
const inside = new Float64Array(4);

/** Whether the box lies inside the visible stage and clears every stored box from `skip` on but `own`. */
function isFree(b: LabelBuffers, x0: number, y0: number, x1: number, y1: number, own: number, skip: number): boolean {
  // Written so that a NaN coordinate fails too.
  return x0 >= inside[0] && y0 >= inside[1] && x1 <= inside[2] && y1 <= inside[3] && clears(b, x0, y0, x1, y1, own, skip);
}

/**
 * Whether the box clears every stored box except `own`, and except the first `skip`: the boxes are
 * stored symbols first, so a `skip` of the symbol count checks the stage chrome and the placed
 * labels and leaders alone.
 */
function clears(b: LabelBuffers, x0: number, y0: number, x1: number, y1: number, own: number, skip: number): boolean {
  if (b.overflow) {
    for (let k = skip; k < b.boxCount; k++) if (k !== own && hits(b, k, x0, y0, x1, y1)) return false;
    return true;
  }
  const c0 = bucket(x0, b.cols);
  const c1 = bucket(x1, b.cols);
  const r1 = bucket(y1, b.rows);
  for (let r = bucket(y0, b.rows); r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      for (let e = b.head[r * b.cols + c]; e >= 0; e = b.next[e]) {
        const k = b.item[e];
        if (k >= skip && k !== own && hits(b, k, x0, y0, x1, y1)) return false;
      }
    }
  }
  return true;
}

/** Whether the box clears every hard obstacle of label `i` (`hardCount`); touching edges do not overlap. */
function clearsHard(b: LabelBuffers, i: number, x0: number, y0: number, x1: number, y1: number): boolean {
  const end = (b.hardStart[i] + b.hardCount[i]) * 4;
  for (let o = b.hardStart[i] * 4; o < end; o += 4) if (x0 < b.hard[o + 2] && x1 > b.hard[o] && y0 < b.hard[o + 3] && y1 > b.hard[o + 1]) return false;
  return true;
}

const at = new Float64Array(2);
const seg = new Float64Array(4);
/** The box the last leader `leaderClear` checked covers (x0, y0, x1, y1). */
const lead = new Float64Array(4);

/**
 * The leader of label `i` with its top-left corner at (x0, y0), into `out` (x1, y1, x2, y2): from
 * the point of the label nearest its anchor to the nearest point of the box it keeps clear of,
 * aligned so its stroke covers whole pixels. For a far slot that is a straight line across the
 * gap, level with the anchor or centred on it.
 */
function leaderFrom(b: LabelBuffers, i: number, x0: number, y0: number, out: Float64Array): void {
  const px = Math.min(Math.max(b.ax[i], x0), x0 + b.w[i]);
  const py = Math.min(Math.max(b.ay[i], y0), y0 + b.h[i]);
  const o = i * 4;
  out[0] = alignStroke(px, LEADER_PX);
  out[1] = alignStroke(py, LEADER_PX);
  out[2] = alignStroke(Math.min(Math.max(px, b.ref[o]), b.ref[o + 2]), LEADER_PX);
  out[3] = alignStroke(Math.min(Math.max(py, b.ref[o + 1]), b.ref[o + 3]), LEADER_PX);
}

/**
 * Whether the leader of label `i` placed at (x0, y0) runs clear of every stored box from `skip` on
 * but its own symbol, and of its hard obstacles, taken as the box its stroke covers: half the width to each side, butt ends
 * along it. A leader over the neighbour that pushed its label out would make the label read as
 * that neighbour's; one under another label would read as that label's.
 */
function leaderClear(b: LabelBuffers, i: number, x0: number, y0: number, skip: number): boolean {
  leaderFrom(b, i, x0, y0, seg);
  const across = LEADER_PX / 2;
  const level = seg[1] === seg[3];
  const upright = seg[0] === seg[2];
  // A slanting line (the far slots draw none) is taken as its whole bounding box, widened both ways.
  const padX = upright || !level ? across : 0;
  const padY = level || !upright ? across : 0;
  lead[0] = Math.min(seg[0], seg[2]) - padX;
  lead[1] = Math.min(seg[1], seg[3]) - padY;
  lead[2] = Math.max(seg[0], seg[2]) + padX;
  lead[3] = Math.max(seg[1], seg[3]) + padY;
  return clears(b, lead[0], lead[1], lead[2], lead[3], b.own[i], skip) && clearsHard(b, i, lead[0], lead[1], lead[2], lead[3]);
}

/**
 * Take slot `s` for label `i` about its anchor as it stands, if the box is free and, for a far slot, the leader's way is
 * clear, of every stored box from `skip` on and of its hard obstacles. Store the label's box, and its leader's.
 */
function take(b: LabelBuffers, i: number, s: number, skip: number): boolean {
  corner(b, i, s, at);
  const x1 = at[0] + b.w[i];
  const y1 = at[1] + b.h[i];
  if (!isFree(b, at[0], at[1], x1, y1, b.own[i], skip) || !clearsHard(b, i, at[0], at[1], x1, y1)) return false;
  const far = s >= FAR_SLOT;
  if (far && !leaderClear(b, i, at[0], at[1], skip)) return false;
  b.x[i] = at[0];
  b.y[i] = at[1];
  b.slot[i] = s;
  // Stored grown by the gap, so every label and leader placed later keeps `LABEL_GAP_PX` from it.
  const g = LABEL_GAP_PX;
  addBox(b, at[0] - g, at[1] - g, x1 + g, y1 + g);
  // The leader is stored too (the box `leaderClear` just checked), so no label placed later
  // lands on it or against it; it belongs to no symbol, so nothing is exempt from it.
  if (far) addBox(b, lead[0] - g, lead[1] - g, lead[2] + g, lead[3] + g);
  return true;
}

/** Label `i`'s own anchor and box while `place` tries its other anchors: (ax, ay, x0, y0, x1, y1). */
const own = new Float64Array(6);

/** Keep label `i`'s own anchor and box in `own`, for `anchorAt(b, i, 0)` to put back. */
function saveOwn(b: LabelBuffers, i: number): void {
  const o = i * 4;
  own[0] = b.ax[i];
  own[1] = b.ay[i];
  own[2] = b.ref[o];
  own[3] = b.ref[o + 1];
  own[4] = b.ref[o + 2];
  own[5] = b.ref[o + 3];
}

/** Stand label `i` by anchor `a`: 0 its own (as saved in `own`), else its other anchor `a`, whose box is the point itself. */
function anchorAt(b: LabelBuffers, i: number, a: number): void {
  const o = i * 4;
  if (a === 0) {
    b.ax[i] = own[0];
    b.ay[i] = own[1];
    b.ref[o] = own[2];
    b.ref[o + 1] = own[3];
    b.ref[o + 2] = own[4];
    b.ref[o + 3] = own[5];
    return;
  }
  const k = b.altStart[i] + a - 1;
  b.ax[i] = b.ref[o] = b.ref[o + 2] = b.altX[k];
  b.ay[i] = b.ref[o + 1] = b.ref[o + 3] = b.altY[k];
}

/**
 * The `t`th place label `i` tries, as `anchor * SLOTS + slot`, of `SLOTS * (1 + alts)`: its own anchor's eight slots, then
 * each other anchor's near slots in turn, then each one's far slots.
 */
function placeAt(t: number, alts: number): number {
  if (t < SLOTS) return t;
  const near = alts * FAR_SLOT;
  const u = t - SLOTS;
  return u < near ? (1 + (u >> 2)) * SLOTS + (u & 3) : (1 + ((u - near) >> 2)) * SLOTS + FAR_SLOT + ((u - near) & 3);
}

/**
 * Try label `i`'s previous place, then every place in order (`placeAt`): the first its anchor's mask allows (`ownMask` for
 * its own, `altMask` for another), the previous place too, and `take` finds free; the anchor it stands by goes in
 * `b.anchor`. Its own anchor and box stay as they were given, placed or not.
 */
function place(b: LabelBuffers, i: number, skip: number): boolean {
  const alts = b.altCount[i];
  const places = SLOTS * (1 + alts);
  if (alts > 0) saveOwn(b, i);
  const first = b.prev[i] < places ? b.prev[i] : -1;
  let placed = false;
  for (let t = first >= 0 ? -1 : 0; t < places && !placed; t++) {
    const p = t < 0 ? first : placeAt(t, alts);
    if (t >= 0 && p === first) continue;
    const a = (p / SLOTS) | 0;
    const s = p - a * SLOTS;
    if (((a > 0 ? b.altMask[b.altStart[i] + a - 1] : b.ownMask[i]) & (1 << s)) === 0) continue;
    if (alts > 0) anchorAt(b, i, a);
    if (take(b, i, s, skip)) {
      b.anchor[i] = a;
      placed = true;
    }
  }
  if (alts > 0) anchorAt(b, i, 0);
  return placed;
}

/**
 * Place `b.count` labels inside a `width × height` viewport, within `bounds`, the visible stage
 * (design §3.1), when given. Labels go by falling priority (ties by index); each tries its previous
 * slot, then every slot in order, and takes the first that stays there, keeps `LABEL_GAP_PX` from
 * every placed label and leader and the stage chrome, and clears every symbol except its own, and its hard obstacles
 * (`hardCount`). One of `COVER_PRIORITY` or more that finds none tries them all again with the same gaps but over
 * symbols, never over its hard obstacles (with `cover`: the app always; tests turn it off to measure what it saves). A
 * label left without a place hides.
 */
export function solveLabels(b: LabelBuffers, width: number, height: number, cover = true, bounds?: Readonly<{ left: number; top: number; right: number; bottom: number }>): void {
  inside[0] = Math.max(0, bounds?.left ?? 0);
  inside[1] = Math.max(0, bounds?.top ?? 0);
  inside[2] = Math.min(width, bounds?.right ?? width);
  inside[3] = Math.min(height, bounds?.bottom ?? height);
  b.cols = Math.max(1, Math.min(MAX_SIDE, Math.ceil(width / BUCKET_PX)));
  b.rows = Math.max(1, Math.min(MAX_SIDE, Math.ceil(height / BUCKET_PX)));
  b.head.fill(-1, 0, b.cols * b.rows);
  b.entries = 0;
  b.overflow = false;
  b.boxCount = 0;
  const obstacles = Math.min(b.obstacles, MAX_OBSTACLES);
  const symbols = obstacles - Math.min(b.chrome, obstacles);
  // The chrome is stored grown by the gap labels keep from it; symbols as drawn.
  for (let k = 0; k < obstacles; k++) {
    const g = k >= symbols ? LABEL_GAP_PX : 0;
    addBox(b, b.ob[k * 4] - g, b.ob[k * 4 + 1] - g, b.ob[k * 4 + 2] + g, b.ob[k * 4 + 3] + g);
  }

  // Insertion sort by falling priority, stable: a few hundred labels at most.
  const count = Math.min(b.count, MAX_LABELS);
  for (let i = 0; i < count; i++) {
    let j = i;
    while (j > 0 && b.priority[b.order[j - 1]] < b.priority[i]) {
      b.order[j] = b.order[j - 1];
      j--;
    }
    b.order[j] = i;
  }

  for (let n = 0; n < count; n++) {
    const i = b.order[n];
    b.slot[i] = -1;
    b.anchor[i] = 0;
    // The stored boxes are the symbols, the chrome, then the labels and leaders placed so far:
    // skipping the symbols, the second pass checks the chrome, the labels and the leaders alone.
    if (!place(b, i, 0) && cover && b.priority[i] >= COVER_PRIORITY) place(b, i, symbols);
    b.prev[i] = placeOf(b, i);
  }
}

/** Where placed label `i` stands, `anchor * SLOTS + slot`, as `prev` and the slot memory keep it; −1 when hidden. */
export function placeOf(b: LabelBuffers, i: number): number {
  return b.slot[i] < 0 ? -1 : b.anchor[i] * SLOTS + b.slot[i];
}

/**
 * The leader line of placed label `i`, into `out` (x1, y1, x2, y2), exactly as the solver checked it (`leaderFrom`): to the
 * anchor it stands by (`b.anchor`), its own or another.
 */
export function leaderInto(b: LabelBuffers, i: number, out: Float64Array): void {
  const a = b.anchor[i];
  if (a === 0) {
    leaderFrom(b, i, b.x[i], b.y[i], out);
    return;
  }
  saveOwn(b, i);
  anchorAt(b, i, a);
  leaderFrom(b, i, b.x[i], b.y[i], out);
  anchorAt(b, i, 0);
}

/**
 * Each label's place last frame (`placeOf`: its anchor and slot), by key, so a label keeps its place while others come and
 * go and the labels' order in the buffers shifts. Two key-sorted arrays, swapped each frame; allocates nothing after
 * construction.
 */
export class SlotMemory {
  private keys = new Float64Array(MAX_LABELS);
  private slots = new Int16Array(MAX_LABELS);
  private count = 0;
  private nextKeys = new Float64Array(MAX_LABELS);
  private nextSlots = new Int16Array(MAX_LABELS);
  private nextCount = 0;

  /** The place `key` held last frame, or −1. */
  recall(key: number): number {
    let lo = 0;
    let hi = this.count - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const k = this.keys[mid];
      if (k === key) return this.slots[mid];
      if (k < key) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  /** Record the place `key` holds this frame (keys arrive nearly sorted, so insertion is cheap). */
  remember(key: number, slot: number): void {
    if (this.nextCount >= MAX_LABELS) return;
    let j = this.nextCount++;
    while (j > 0 && this.nextKeys[j - 1] > key) {
      this.nextKeys[j] = this.nextKeys[j - 1];
      this.nextSlots[j] = this.nextSlots[j - 1];
      j--;
    }
    this.nextKeys[j] = key;
    this.nextSlots[j] = slot;
  }

  /** This frame's slots become last frame's. */
  commit(): void {
    const keys = this.keys;
    const slots = this.slots;
    this.keys = this.nextKeys;
    this.slots = this.nextSlots;
    this.count = this.nextCount;
    this.nextKeys = keys;
    this.nextSlots = slots;
    this.nextCount = 0;
  }
}
