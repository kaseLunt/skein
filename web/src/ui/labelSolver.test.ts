import { describe, expect, test } from 'vitest';
import { LINE_PX } from '../scene/lineWidths';
import { MAX_MARKS } from '../scene/marks';
import {
  COVER_PRIORITY,
  EVERY_SLOT,
  FAR_GAP_PX,
  FAR_SLOT,
  LABEL_GAP_PX,
  type LabelBuffers,
  MAX_CHROME,
  MAX_LABELS,
  MAX_OBSTACLES,
  NEAR_GAP_PX,
  SLOTS,
  SlotMemory,
  alignStroke,
  labelBuffers,
  leaderInto,
  placeOf,
  placesTried,
  solveLabels,
} from './labelSolver';
import { PRIORITY } from './labels';

/** Add a label anchored at (x, y) beside a symbol of half-size 9, `w × h` px, at `priority`. */
function label(b: LabelBuffers, x: number, y: number, priority: number, w = 40, h = 18): number {
  const i = b.count++;
  b.ax[i] = x;
  b.ay[i] = y;
  b.ref.set([x - 9, y - 9, x + 9, y + 9], i * 4);
  b.w[i] = w;
  b.h[i] = h;
  b.priority[i] = priority;
  b.own[i] = -1;
  b.prev[i] = -1;
  return i;
}

function obstacle(b: LabelBuffers, x: number, y: number, half = 9): number {
  const k = b.obstacles++;
  b.ob.set([x - half, y - half, x + half, y + half], k * 4);
  return k;
}

/** Pairs of placed labels that overlap. */
function overlaps(b: LabelBuffers): number {
  let n = 0;
  for (let i = 0; i < b.count; i++) {
    for (let j = i + 1; j < b.count; j++) {
      if (b.slot[i] < 0 || b.slot[j] < 0) continue;
      const hit = b.x[i] < b.x[j] + b.w[j] && b.x[i] + b.w[i] > b.x[j] && b.y[i] < b.y[j] + b.h[j] && b.y[i] + b.h[i] > b.y[j];
      if (hit) n++;
    }
  }
  return n;
}

/**
 * The space between two boxes (x0, y0, x1, y1), px: how far apart they are along the axis they are
 * farthest apart on; zero when they touch, negative when they overlap.
 */
function gapBetween(a: number[], c: number[]): number {
  return Math.max(c[0] - a[2], a[0] - c[2], c[1] - a[3], a[1] - c[3]);
}

const boxOf = (b: LabelBuffers, i: number) => [b.x[i], b.y[i], b.x[i] + b.w[i], b.y[i] + b.h[i]];

/** The least space between any two placed labels, px (Infinity with fewer than two). */
function minGap(b: LabelBuffers): number {
  let gap = Infinity;
  for (let i = 0; i < b.count; i++) {
    for (let j = i + 1; j < b.count; j++) if (b.slot[i] >= 0 && b.slot[j] >= 0) gap = Math.min(gap, gapBetween(boxOf(b, i), boxOf(b, j)));
  }
  return gap;
}

/**
 * Placed labels that overlap a symbol other than their own, counting only labels under `covers`
 * priority when it is given (the cover fallback lets the rest cover symbols).
 */
function overSymbols(b: LabelBuffers, covers = Infinity): number {
  let n = 0;
  for (let i = 0; i < b.count; i++) {
    if (b.slot[i] < 0 || b.priority[i] >= covers) continue;
    for (let k = 0; k < b.obstacles; k++) {
      if (k === b.own[i]) continue;
      const o = k * 4;
      if (b.x[i] < b.ob[o + 2] && b.x[i] + b.w[i] > b.ob[o] && b.y[i] < b.ob[o + 3] && b.y[i] + b.h[i] > b.ob[o + 1]) n++;
    }
  }
  return n;
}

const shown = (b: LabelBuffers) => Array.from(b.slot.subarray(0, b.count)).filter((s) => s >= 0).length;

/**
 * Leader lines drawn under another placed label, or over a symbol other than their label's own
 * unless the label is of `covers` priority or more (the cover fallback lets those cross symbols):
 * each leader taken as the box its stroke covers.
 */
function leadersOver(b: LabelBuffers, covers = Infinity): number {
  const seg = new Float64Array(4);
  const hw = LINE_PX.labelLeader / 2;
  let n = 0;
  for (let i = 0; i < b.count; i++) {
    if (b.slot[i] < FAR_SLOT) continue;
    leaderInto(b, i, seg);
    const x0 = Math.min(seg[0], seg[2]) - (seg[0] === seg[2] ? hw : 0);
    const x1 = Math.max(seg[0], seg[2]) + (seg[0] === seg[2] ? hw : 0);
    const y0 = Math.min(seg[1], seg[3]) - (seg[1] === seg[3] ? hw : 0);
    const y1 = Math.max(seg[1], seg[3]) + (seg[1] === seg[3] ? hw : 0);
    for (let k = 0; b.priority[i] < covers && k < b.obstacles; k++) {
      const o = k * 4;
      if (k !== b.own[i] && x0 < b.ob[o + 2] && x1 > b.ob[o] && y0 < b.ob[o + 3] && y1 > b.ob[o + 1]) n++;
    }
    for (let j = 0; j < b.count; j++) {
      if (j === i || b.slot[j] < 0) continue;
      if (x0 < b.x[j] + b.w[j] && x1 > b.x[j] && y0 < b.y[j] + b.h[j] && y1 > b.y[j]) n++;
    }
  }
  return n;
}

describe('solveLabels', () => {
  test('puts a lone label to the right of its symbol', () => {
    const b = labelBuffers();
    const i = label(b, 100, 100, 4);
    solveLabels(b, 800, 600);
    expect(b.slot[i]).toBe(0);
    expect(b.x[i]).toBe(100 + 9 + NEAR_GAP_PX);
    expect(b.y[i]).toBe(100 - 9);
  });

  test('when space runs out labels hide rather than overlap, and the selected label, placed first, keeps a place', () => {
    const b = labelBuffers();
    // Twenty symbols stacked 4 px apart: nowhere near enough room for twenty labels.
    for (let k = 0; k < 20; k++) {
      label(b, 400, 300 + 4 * k, k === 13 ? 10 : 2);
      obstacle(b, 400, 300 + 4 * k);
    }
    for (let k = 0; k < 20; k++) b.own[k] = k;
    solveLabels(b, 800, 600);
    expect(overlaps(b)).toBe(0);
    expect(overSymbols(b)).toBe(0);
    expect(leadersOver(b)).toBe(0);
    expect(shown(b)).toBeGreaterThan(0);
    expect(shown(b)).toBeLessThan(20);
    // The selected label (priority 10) goes first, so it finds a place here.
    expect(b.slot[13]).toBeGreaterThanOrEqual(0);
  });

  test('keeps a label in its previous slot while that slot stays free', () => {
    const b = labelBuffers();
    const i = label(b, 100, 100, 4);
    b.prev[i] = 3; // below
    solveLabels(b, 800, 600);
    expect(b.slot[i]).toBe(3);
  });

  test('avoids other symbols and the viewport edge but may touch its own symbol', () => {
    const b = labelBuffers();
    // Another symbol blocks the right slot; the left one is free.
    const i = label(b, 100, 100, 4);
    b.own[i] = obstacle(b, 100, 100);
    obstacle(b, 140, 100, 12);
    // At the right edge of the viewport the right slot would leave the screen.
    const j = label(b, 790, 300, 4);
    solveLabels(b, 800, 600);
    expect(b.slot[i]).toBe(1);
    expect(b.slot[j]).toBe(1);
  });

  test('clears the whole box it is given around its anchor, on each side as far as the box reaches', () => {
    const b = labelBuffers();
    // A symbol reaching 12 px right, 20 px up (an attention mark) and 11 px down of its anchor.
    const i = label(b, 200, 200, 4);
    b.ref.set([200 - 12, 200 - 20, 200 + 12, 200 + 11], i * 4);
    const j = label(b, 500, 300, 4);
    b.ref.set([500 - 12, 300 - 20, 500 + 12, 300 + 11], j * 4);
    b.prev[j] = 2; // above
    solveLabels(b, 800, 600);
    expect([b.slot[i], b.x[i], b.y[i]]).toEqual([0, 200 + 12 + NEAR_GAP_PX, 200 - 9]);
    expect([b.slot[j], b.x[j], b.y[j]]).toEqual([2, 500 - 20, 300 - 20 - NEAR_GAP_PX - 18]);
  });

  test('draws every label on whole pixels', () => {
    const b = labelBuffers();
    const i = label(b, 100.3, 100.6, 4, 41, 18);
    solveLabels(b, 800, 600);
    expect(Number.isInteger(b.x[i]) && Number.isInteger(b.y[i])).toBe(true);
  });

  test('sixty-four labels with their symbols in one bucket: no label overlaps another label, nor one under alert priority a foreign symbol', () => {
    const b = labelBuffers();
    // An 8 × 8 grid of symbols 5 px apart, all inside the 64 px bucket at (64, 64): a crowd far
    // beyond what one bucket of a fixed size would hold. Priorities 2 to 6: the alerts cover.
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const i = label(b, 70 + 5 * c, 70 + 5 * r, 2 + ((r * 8 + c) % 5));
        b.own[i] = obstacle(b, 70 + 5 * c, 70 + 5 * r, 12);
      }
    }
    expect(b.count).toBeGreaterThanOrEqual(60);
    solveLabels(b, 800, 600);
    expect(shown(b)).toBeGreaterThan(0);
    expect(overlaps(b)).toBe(0);
    expect(minGap(b)).toBeGreaterThanOrEqual(LABEL_GAP_PX);
    expect(overSymbols(b)).toBeGreaterThan(0);
    expect(overSymbols(b, COVER_PRIORITY)).toBe(0);
    expect(leadersOver(b, COVER_PRIORITY)).toBe(0);
  });

  test('beyond 64 buckets across (a stage wider than 4,096 px) boxes are still found', () => {
    const b = labelBuffers();
    const i = label(b, 4500, 100, 4);
    b.own[i] = obstacle(b, 4500, 100);
    obstacle(b, 4540, 100, 12);
    solveLabels(b, 5000, 600);
    expect(b.slot[i]).toBe(1);
    expect(overSymbols(b)).toBe(0);
  });

  test('when the bucket lists run out, the overlap test reads every box', () => {
    const b = labelBuffers();
    // Every obstacle a 1,100 × 1 px strip from x 0: each is listed in 18 buckets or more, so the
    // lists run out about halfway down. Labels just right of the strips last sat on their left,
    // where the strips now reach: each must find its old slot covered and move right.
    for (let k = 0; k < MAX_OBSTACLES; k++) b.ob.set([0, k, 1100, k + 1], k * 4);
    b.obstacles = MAX_OBSTACLES;
    for (let k = 0; k < 40; k++) b.prev[label(b, 1130, 20 + 24 * k, 4)] = 1;
    solveLabels(b, 1200, MAX_OBSTACLES);
    expect(Array.from(b.slot.subarray(0, 40))).toEqual(new Array(40).fill(0));
    expect(overlaps(b)).toBe(0);
    expect(overSymbols(b)).toBe(0);
  });

  test('takes the labels in falling priority, stable on ties, whatever their order in the buffers', () => {
    const b = labelBuffers();
    // Three labels on one anchor: the one placed first takes the right slot.
    const low = label(b, 100, 100, 2);
    const high = label(b, 100, 100, 8);
    const tie = label(b, 100, 100, 8);
    solveLabels(b, 800, 600);
    expect(b.slot[high]).toBe(0);
    expect(b.slot[tie]).not.toBe(0);
    expect(b.slot[low]).not.toBe(0);
    expect(overlaps(b)).toBe(0);
  });

  test('two labels that would touch edge to edge keep LABEL_GAP_PX between them', () => {
    const b = labelBuffers();
    // A's label sits right of its symbol, x 115–155, y 91–109.
    const a = label(b, 100, 100, 4);
    // C, placed after A, would sit right of its own symbol at x 115–155, y 109–127: its top
    // edge on A's bottom edge, overlapping nowhere, the two pills one dark block.
    const c = label(b, 100, 118, 2);
    solveLabels(b, 800, 600);
    expect(b.slot[a]).toBe(0);
    expect(b.slot[c]).toBe(1);
    expect(minGap(b)).toBeGreaterThanOrEqual(LABEL_GAP_PX);
  });

  test('a label keeps LABEL_GAP_PX from the stage chrome, and may come up to a symbol', () => {
    const scene = (chrome: number) => {
      const b = labelBuffers();
      // The label's first slot is x 115–155, y 91–109; a box's top edge lies along its bottom.
      const a = label(b, 100, 100, 4);
      b.ob.set([110, 109, 160, 130], b.obstacles++ * 4);
      b.chrome = chrome;
      solveLabels(b, 800, 600);
      return b.slot[a];
    };
    expect(scene(1)).toBe(1);
    expect(scene(0)).toBe(0);
  });

  test('holds at most MAX_LABELS labels and MAX_OBSTACLES symbols', () => {
    const b = labelBuffers();
    expect([b.ax.length, b.ob.length]).toEqual([MAX_LABELS, MAX_OBSTACLES * 4]);
  });

  test('has room for every mark the stage can draw and every chrome box, so the chrome is never dropped', () => {
    expect(MAX_OBSTACLES).toBeGreaterThanOrEqual(MAX_MARKS + MAX_CHROME);
    // An obstacle's index fits a label's `own`.
    expect(MAX_OBSTACLES).toBeLessThanOrEqual(2 ** 15);
  });
});

describe('the cover fallback', () => {
  /**
   * An alert whose every slot is blocked: a high-priority label X, placed first, on its near right
   * slot, and foreign symbols on all the others (L left, U above, Q below right, D below, R under
   * the far right slot). Last frame the alert sat in the far right slot, whose box is clear of X.
   * With X `across` the far right leader's line (y 300), that leader would run under X; otherwise
   * X stands just above it. A held drone's label shares the alert's symbol.
   */
  function crowd(across: boolean) {
    const b = labelBuffers();
    const alert = label(b, 400, 300, PRIORITY.alert);
    b.own[alert] = obstacle(b, 400, 300);
    b.prev[alert] = FAR_SLOT;
    const held = label(b, 400, 300, PRIORITY.held);
    b.own[held] = b.own[alert];
    // X, 18 px square, in the slot above its own symbol Q: x 413–431, `LABEL_GAP_PX` short of
    // the far right slot's box; y 289–307 across the line, else 279–297, the gap above the
    // leader's stroke.
    const qy = across ? 322 : 312;
    const x = label(b, 422, qy, PRIORITY.high, 18, 18);
    b.own[x] = obstacle(b, 422, qy);
    b.prev[x] = 2;
    obstacle(b, 360, 300, 10);
    obstacle(b, 400, 272);
    obstacle(b, 400, 342);
    obstacle(b, 453, 300);
    return { b, alert, held, x };
  }

  test('an alert covers a symbol rather than hide, but never another label', () => {
    for (const across of [true, false]) {
      // Without the fallback the alert finds no slot and hides.
      const off = crowd(across);
      solveLabels(off.b, 800, 600, false);
      expect(off.b.slot[off.x]).toBe(2);
      expect(off.b.slot[off.alert], `across ${across}, fallback off`).toBe(-1);

      const on = crowd(across);
      solveLabels(on.b, 800, 600);
      // With it the alert is placed over a symbol. Its old far right slot is clear of labels, but
      // with X across the leader's line it is refused, and the alert takes the near left slot over
      // L; otherwise it keeps that slot over R, its leader passing clear of X.
      expect(on.b.slot[on.alert], `across ${across}`).toBe(across ? 1 : FAR_SLOT);
      expect(overSymbols(on.b)).toBe(1);
      // It never overlaps another label, nor comes within LABEL_GAP_PX of one, and its leader runs
      // under none.
      expect(overlaps(on.b)).toBe(0);
      expect(minGap(on.b)).toBeGreaterThanOrEqual(LABEL_GAP_PX);
      expect(leadersOver(on.b, COVER_PRIORITY)).toBe(0);
      // Only an alert or more covers: the held drone's label still hides.
      expect(on.b.slot[on.held]).toBe(-1);
    }
    expect(COVER_PRIORITY).toBe(PRIORITY.alert);
  });

  test("an alert covers symbols, never its hard obstacles (Task 16: a group label's own members), in either pass, and its leader crosses none", () => {
    // The crowd's alert with hard obstacles: each a box, there or not as a symbol. Its slot, and its box.
    const withHard = (boxes: number[][]) => {
      const { b, alert } = crowd(false);
      b.hardStart[alert] = 0;
      b.hardCount[alert] = boxes.length;
      boxes.forEach((box, j) => b.hard.set(box, j * 4));
      b.hards = boxes.length;
      solveLabels(b, 800, 600);
      return { slot: b.slot[alert], box: boxOf(b, alert) };
    };
    const symbol = (x: number, y: number, half = 9) => [x - half, y - half, x + half, y + half];
    const meets = (a: number[], c: number[]) => a[0] < c[2] && a[2] > c[0] && a[1] < c[3] && a[3] > c[1];
    // None: over R in the far right slot, as above.
    expect(withHard([]).slot).toBe(FAR_SLOT);
    // R hard: the far right slot refused; the alert covers L, a symbol it may cover, instead.
    const r = withHard([symbol(453, 300)]);
    expect([r.slot, meets(r.box, symbol(453, 300))]).toEqual([1, false]);
    // A hard box on the far right leader's way alone, clear of that slot's box: the slot refused all the same.
    expect(withHard([[415, 298, 425, 302]]).slot).toBe(1);
    // Every symbol about it hard (L, U, D, R and X's own Q): no place, and the alert hides, as it would in the first pass.
    expect(withHard([symbol(360, 300, 10), symbol(400, 272), symbol(400, 342), symbol(453, 300), symbol(422, 312)]).slot).toBe(-1);
  });

  test('an alert covers symbols, never the stage chrome: the last `chrome` obstacles', () => {
    const scene = (chrome: number) => {
      const b = labelBuffers();
      const alert = label(b, 400, 300, PRIORITY.alert);
      b.own[alert] = obstacle(b, 400, 300);
      // One box over every slot the alert has: the chrome, or a symbol.
      obstacle(b, 400, 300, 150);
      b.chrome = chrome;
      solveLabels(b, 800, 600);
      return b.slot[alert];
    };
    expect(scene(0)).toBeGreaterThanOrEqual(0);
    expect(scene(1)).toBe(-1);
  });
});

describe('leader lines', () => {
  test('run from the displaced label to the edge of what it names, on whole pixels of stroke', () => {
    const b = labelBuffers();
    // A symbol with neighbours on every near slot, the right one standing high enough to leave
    // the far right slot and the way to it clear: the label goes out there.
    const i = label(b, 400, 300, 4);
    b.own[i] = obstacle(b, 400, 300);
    for (const [dx, dy] of [
      [24, -10],
      [-24, 0],
      [0, -18],
      [0, 18],
    ]) {
      obstacle(b, 400 + dx, 300 + dy, 8);
    }
    solveLabels(b, 800, 600);
    expect(b.slot[i]).toBe(FAR_SLOT);
    const out = new Float64Array(4);
    leaderInto(b, i, out);
    // From the label's left edge, level with the anchor, to the symbol's right edge.
    expect(Array.from(out)).toEqual([400 + 9 + FAR_GAP_PX, 300, 400 + 9, 300]);
    expect(leadersOver(b)).toBe(0);
  });

  test('a label placed later keeps off an earlier label’s leader', () => {
    const b = labelBuffers();
    // A keeps last frame's far right slot: its leader runs level with y 300 from x 433 back to its
    // symbol's edge at 409. (No symbol is an obstacle here: only labels and the leader.)
    const a = label(b, 400, 300, 8);
    b.prev[a] = FAR_SLOT;
    // C, a label on a bare anchor at (408, 300), placed after A: its first slot, right of the
    // anchor (x 414–430, y 294–306), lies across that leader and clear of A's label.
    const c = label(b, 408, 300, 2, 16, 12);
    b.ref.set([408, 300, 408, 300], c * 4);
    solveLabels(b, 800, 600);
    expect(b.slot[a]).toBe(FAR_SLOT);
    expect(b.slot[c]).not.toBe(0);
    expect(leadersOver(b)).toBe(0);
  });

  test('a label keeps LABEL_GAP_PX from an earlier label’s leader, not only off it', () => {
    const b = labelBuffers();
    // A keeps its far right slot: its leader's stroke covers x 409–433, y 299–301.
    const a = label(b, 400, 300, 8);
    b.prev[a] = FAR_SLOT;
    // C's first slot (x 414–430, y 302–314) clears that stroke by 1 px, and A's label by 3.
    const c = label(b, 408, 308, 2, 16, 12);
    b.ref.set([408, 308, 408, 308], c * 4);
    solveLabels(b, 800, 600);
    expect(b.slot[a]).toBe(FAR_SLOT);
    expect(b.slot[c]).not.toBe(0);
    const seg = new Float64Array(4);
    leaderInto(b, a, seg);
    const hw = LINE_PX.labelLeader / 2;
    const stroke = [Math.min(seg[0], seg[2]), seg[1] - hw, Math.max(seg[0], seg[2]), seg[1] + hw];
    expect(gapBetween(boxOf(b, c), stroke)).toBeGreaterThanOrEqual(LABEL_GAP_PX);
  });

  test('a far slot whose leader would cross a neighbour is not taken', () => {
    const b = labelBuffers();
    // Neighbours hard against every side: each far slot is clear, but its leader would run over
    // the neighbour that pushed the label out, and the label would sit against that neighbour as
    // if it were its label. It hides instead.
    const i = label(b, 400, 300, 4);
    b.own[i] = obstacle(b, 400, 300);
    for (const [dx, dy] of [
      [24, 0],
      [-24, 0],
      [0, -20],
      [0, 20],
    ]) {
      obstacle(b, 400 + dx, 300 + dy);
    }
    solveLabels(b, 800, 600);
    expect(b.slot[i]).toBe(-1);
  });

  test('are aligned so a stroke of whole pixels covers whole pixels', () => {
    // An even width centres on a pixel edge, an odd one on a pixel centre.
    expect([alignStroke(411.6, 2), alignStroke(411.4, 2)]).toEqual([412, 411]);
    expect([alignStroke(411.6, 1), alignStroke(411.2, 1)]).toEqual([411.5, 411.5]);
    expect(alignStroke(411.9, 3)).toBe(411.5);
    // The leaders' own width, from LINE_PX: both edges of the stroke fall on pixel edges.
    const w = LINE_PX.labelLeader;
    for (const v of [0.2, 17.5, 300.49, 1023.8]) {
      const c = alignStroke(v, w);
      expect(Number.isInteger(c - w / 2) && Number.isInteger(c + w / 2)).toBe(true);
      expect(Math.abs(c - v)).toBeLessThanOrEqual(0.5);
    }
  });
});

describe('SlotMemory', () => {
  test('recalls the slot each key held last frame, whatever the order', () => {
    const m = new SlotMemory();
    m.remember(3e10, 2);
    m.remember(1e10 + 5, 0);
    m.remember(2e10 + 7, 5);
    m.commit();
    expect([m.recall(1e10 + 5), m.recall(2e10 + 7), m.recall(3e10), m.recall(4e10)]).toEqual([0, 5, 2, -1]);
    // Only the last frame counts.
    m.remember(2e10 + 7, 1);
    m.commit();
    expect([m.recall(1e10 + 5), m.recall(2e10 + 7)]).toEqual([-1, 1]);
  });

  test("holds every place a label can take: Highway corridor offers 48 other anchors, so its places run to 8 × 49 − 1 = 391, past a byte's 127 (Task 12b review M3)", () => {
    const m = new SlotMemory();
    m.remember(9e10, 391);
    m.remember(9e10 + 1, 128);
    m.commit();
    expect([m.recall(9e10), m.recall(9e10 + 1)]).toEqual([391, 128]);
  });
});

test('labels stay inside the visible stage: one with no room there hides, one with room takes it (design §3.1)', () => {
  const b = labelBuffers();
  Object.assign(b, { count: 1, obstacles: 0, chrome: 0 });
  b.ax[0] = 100;
  b.ay[0] = 100;
  b.ref.set([96, 96, 104, 104], 0);
  [b.w[0], b.h[0], b.priority[0], b.own[0], b.prev[0]] = [60, 18, 4, -1, -1];
  solveLabels(b, 800, 600);
  expect(b.slot[0]).toBe(0);
  // A panel over the canvas's left 150 px: every slot of a label anchored at x = 100 lies under it.
  solveLabels(b, 800, 600, true, { left: 150, top: 0, right: 800, bottom: 600 });
  expect(b.slot[0]).toBe(-1);
  // A panel from x = 150 on: the left slot is still free.
  solveLabels(b, 800, 600, true, { left: 0, top: 0, right: 150, bottom: 600 });
  expect([b.slot[0], b.x[0] + b.w[0] <= 150]).toEqual([1, true]);
});

describe("a label's other anchors (OD42 1: an area's points along its outline)", () => {
  /** The slots beside a level edge (above and below, near and far) and beside an upright one (right and left). */
  const LEVEL = (1 << 2) | (1 << 3) | (1 << 6) | (1 << 7);
  const UPRIGHT = (1 << 0) | (1 << 1) | (1 << 4) | (1 << 5);
  /** Give label `i` other anchors: points (x, y), each with the slots it allows. */
  function others(b: LabelBuffers, i: number, points: [number, number, number][]): void {
    b.altStart[i] = b.alts;
    b.altCount[i] = points.length;
    for (const [x, y, mask] of points) {
      [b.altX[b.alts], b.altY[b.alts], b.altMask[b.alts]] = [x, y, mask];
      b.alts++;
    }
  }

  test('its own anchor comes first, all eight slots, as for a label with none', () => {
    const b = labelBuffers();
    const i = label(b, 200, 200, 3);
    others(b, i, [[400, 300, 0xff]]);
    solveLabels(b, 800, 600);
    expect([b.slot[i], b.anchor[i], b.ax[i], b.ay[i], placeOf(b, i)]).toEqual([0, 0, 200, 200, 0]);
  });

  test("with no place by its own, the next anchor's near slots its mask allows, anchor by anchor, before any far slot, a far slot's leader running to that point; its own anchor stays as given", () => {
    // Its own anchor off the stage (NaN): it never places there.
    const b = labelBuffers();
    const i = label(b, NaN, NaN, 3);
    others(b, i, [
      [400, 300, LEVEL],
      [600, 300, UPRIGHT],
    ]);
    solveLabels(b, 800, 600);
    // Above the first point, centred on it, `NEAR_GAP_PX` off: the first slot its mask allows.
    expect([b.anchor[i], b.slot[i], b.x[i], b.y[i], placeOf(b, i)]).toEqual([1, 2, 380, 300 - NEAR_GAP_PX - 18, SLOTS + 2]);
    expect([b.ax[i], b.ay[i], b.ref[i * 4]].map(Number.isNaN)).toEqual([true, true, true]);
    // A symbol above it, off to the side of the point: below it, the next slot the mask allows.
    b.prev[i] = -1;
    obstacle(b, 385, 285, 5);
    solveLabels(b, 800, 600);
    expect([b.anchor[i], b.slot[i]]).toEqual([1, 3]);
    // And below: the second point's near slots (right, by its upright mask) come before the first's far slots.
    b.prev[i] = -1;
    obstacle(b, 385, 315, 5);
    solveLabels(b, 800, 600);
    expect([b.anchor[i], b.slot[i], b.x[i]]).toEqual([2, 0, 600 + NEAR_GAP_PX]);
    // The second walled in too: the first point's far slot above, its leader straight down to the point.
    b.prev[i] = -1;
    obstacle(b, 630, 300, 30);
    obstacle(b, 570, 300, 30);
    solveLabels(b, 800, 600);
    expect([b.anchor[i], b.slot[i], b.y[i]]).toEqual([1, 6, 300 - FAR_GAP_PX - 18]);
    const l = new Float64Array(4);
    leaderInto(b, i, l);
    expect([l[0], l[2], l[3]]).toEqual([400, 400, 300]);
  });

  test("with no free slot by its own anchor on the stage, every one under a symbol, it stands by the next anchor that has one, as the measured region's label stands by another cell of its cluster", () => {
    const b = labelBuffers();
    const i = label(b, 200, 200, 3);
    others(b, i, [
      [400, 300, EVERY_SLOT],
      [600, 300, EVERY_SLOT],
    ]);
    // Symbols on all eight of its own anchor's slots, near and far.
    for (const [x, y] of [
      [240, 200],
      [160, 200],
      [200, 160],
      [200, 240],
      [270, 200],
      [130, 200],
      [200, 130],
      [200, 270],
    ]) {
      obstacle(b, x, y, 12);
    }
    solveLabels(b, 800, 600);
    // Right of the first other anchor, a slot's gap off the point; its own anchor and box stay as given.
    expect([b.anchor[i], b.slot[i], b.x[i], b.y[i], placeOf(b, i)]).toEqual([1, 0, 400 + NEAR_GAP_PX, 300 - 9, SLOTS]);
    expect([b.ax[i], b.ay[i], ...b.ref.slice(i * 4, i * 4 + 4)]).toEqual([200, 200, 191, 191, 209, 209]);
    // A symbol over that anchor's every slot too: the next anchor's first, before any far slot.
    b.prev[i] = -1;
    obstacle(b, 400, 300, 60);
    solveLabels(b, 800, 600);
    expect([b.anchor[i], b.slot[i], b.x[i]]).toEqual([2, 0, 600 + NEAR_GAP_PX]);
  });

  test('the place it held last frame, anchor and slot, is tried before its own anchor; an anchor at NaN never places; hidden, it keeps its own anchor', () => {
    const b = labelBuffers();
    const i = label(b, 200, 200, 3);
    others(b, i, [
      [NaN, NaN, 0xff],
      [400, 300, 0xff],
    ]);
    b.prev[i] = 2 * SLOTS + 3;
    solveLabels(b, 800, 600);
    expect([b.anchor[i], b.slot[i], b.prev[i]]).toEqual([2, 3, 2 * SLOTS + 3]);
    // A place past its anchors (another frame's list) is not tried.
    b.prev[i] = 9 * SLOTS;
    solveLabels(b, 800, 600);
    expect([b.anchor[i], b.slot[i]]).toEqual([0, 0]);
    // On a stage too small for it anywhere it hides, its own anchor and box back in place.
    b.prev[i] = -1;
    solveLabels(b, 20, 20);
    expect([b.slot[i], b.anchor[i], b.ax[i], b.ay[i], ...b.ref.slice(i * 4, i * 4 + 4), placeOf(b, i)]).toEqual([-1, 0, 200, 200, 191, 191, 209, 209, -1]);
  });

  test("the place it held last frame is taken only while its anchor's mask still allows it: an edge turned upright no longer offers the far place above its point, whose leader would run along it; nor its own anchor a slot it refuses (Task 12b review M2)", () => {
    const b = labelBuffers();
    const i = label(b, 200, 200, 3);
    others(b, i, [[400, 300, LEVEL]]);
    // Its own anchor walled in: last frame it stood in the far place above the point.
    for (const [x, y] of [
      [240, 200],
      [160, 200],
      [200, 160],
      [200, 240],
      [270, 200],
      [130, 200],
      [200, 130],
      [200, 270],
    ]) {
      obstacle(b, x, y, 12);
    }
    const above = SLOTS + FAR_SLOT + 2;
    b.prev[i] = above;
    solveLabels(b, 800, 600);
    expect(placeOf(b, i)).toBe(above);
    // The map turned past 45°: the point's edge runs upright now, and it allows right and left alone.
    b.altMask[b.altStart[i]] = UPRIGHT;
    b.prev[i] = above;
    solveLabels(b, 800, 600);
    expect([b.anchor[i], b.slot[i]]).toEqual([1, 0]);
    // Its own anchor's slot, remembered, then refused by its layer (`ownMask`): not taken.
    const free = labelBuffers();
    const j = label(free, 200, 200, 3);
    free.prev[j] = 3;
    solveLabels(free, 800, 600);
    expect(placeOf(free, j)).toBe(3);
    free.ownMask[j] = EVERY_SLOT ^ (1 << 3);
    free.prev[j] = 3;
    solveLabels(free, 800, 600);
    expect(placeOf(free, j)).toBe(0);
  });

  test("a place past a byte's reach is kept from frame to frame: by the 48th other anchor, place 391 (Task 12b review M3)", () => {
    const b = labelBuffers();
    const i = label(b, NaN, NaN, 3);
    // 47 points off the stage, then one with only its far place below allowed.
    others(b, i, [...Array.from({ length: 47 }, (): [number, number, number] => [NaN, NaN, LEVEL]), [400, 300, 1 << (FAR_SLOT + 3)]]);
    solveLabels(b, 800, 600);
    expect([placeOf(b, i), b.prev[i]]).toEqual([48 * SLOTS + FAR_SLOT + 3, 391]);
    // Remembered, it is tried first next frame and kept.
    const memory = new SlotMemory();
    memory.remember(5, placeOf(b, i));
    memory.commit();
    b.prev[i] = memory.recall(5);
    solveLabels(b, 800, 600);
    expect([b.anchor[i], b.slot[i], b.prev[i]]).toEqual([48, FAR_SLOT + 3, 391]);
  });
});

describe('placesTried: every place a label could have stood in, and what refused each (a reading for tests, never the solver’s own path)', () => {
  /** A label of `priority` at (x, y) with a 9 px box, 40 × 18, allowed the slots in `mask`. */
  const masked = (b: LabelBuffers, x: number, y: number, priority: number, mask: number) => {
    const i = label(b, x, y, priority);
    b.ownMask[i] = mask;
    return i;
  };

  test('a label hemmed in on every side names what holds each place: a label that outranks it, a symbol, the chrome, a place its layer refused, the stage’s edge, and a far place whose leader is blocked', () => {
    const b = labelBuffers();
    // The label asked about, then one that outranks it and may stand only to its own left, where the first would stand to its right.
    const low = masked(b, 200, 150, 2, EVERY_SLOT & ~(1 << 3));
    const high = masked(b, 260, 150, 4, 1 << 1);
    // A symbol where it would stand to its left, near or far; the chrome above it, clear of the far place there but across its leader.
    const symbol = obstacle(b, 165, 150);
    const chrome = b.obstacles++;
    b.ob.set([150, 122, 250, 135], chrome * 4);
    b.chrome = 1;
    solveLabels(b, 400, 300, true, { left: 0, top: 0, right: 400, bottom: 190 });
    expect([b.slot[high], b.slot[low]]).toEqual([1, -1]);
    const tried = placesTried(b, low, 400, 300, { left: 0, top: 0, right: 400, bottom: 190 });
    expect(tried.map((p) => [p.place, p.why, p.by, p.leader])).toEqual([
      [0, 'label', high, false],
      [1, 'symbol', symbol, false],
      [2, 'chrome', chrome, false],
      [3, 'not allowed', -1, false],
      [4, 'label', high, false],
      [5, 'symbol', symbol, false],
      // Far above: its own box stands clear, 99 to 117 px down, and its leader runs down through the chrome.
      [6, 'chrome', chrome, true],
      [7, 'off the stage', -1, false],
    ]);
    expect(tried[6].box).toEqual([180, 99, 220, 117]);
    // The one that outranks it was refused nothing where it stands: the place it took is free in its own reading.
    expect(placesTried(b, high, 400, 300, { left: 0, top: 0, right: 400, bottom: 190 }).filter((p) => p.why === null).map((p) => p.place)).toContain(1);
    // The reading changes nothing: the same solve again gives the same places.
    const before = [Array.from(b.slot.subarray(0, 2)), Array.from(b.ax.subarray(0, 2)), Array.from(b.ref.subarray(0, 8))];
    placesTried(b, low, 400, 300);
    expect([Array.from(b.slot.subarray(0, 2)), Array.from(b.ax.subarray(0, 2)), Array.from(b.ref.subarray(0, 8))]).toEqual(before);
  });

  test('a label is refused only by what was placed before it: one of lower rank standing where it would have gone is no reason', () => {
    const b = labelBuffers();
    const first = masked(b, 100, 100, 4, 1 << 0);
    const second = masked(b, 160, 100, 2, EVERY_SLOT);
    solveLabels(b, 400, 300);
    // The higher stands right of its symbol, at 115 to 155 px; the lower, 60 px on, right of its own.
    expect([b.slot[first], b.slot[second]]).toEqual([0, 0]);
    // Asked of the higher one, the lower's label, placed after it, refuses nothing.
    expect(placesTried(b, first, 400, 300).filter((p) => p.why === 'label')).toEqual([]);
    // Asked of the lower one, its left, where the higher label stands, is refused by that label.
    expect(placesTried(b, second, 400, 300).find((p) => p.place === 1)).toMatchObject({ why: 'label', by: first });
  });

  test('over scenes made at random, with other anchors, masks, symbols, chrome and a stage smaller than the screen: the first place the reading leaves free is the place the solver took, and a hidden label has none', () => {
    let seed = 20261128;
    const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const bounds = { left: 20, top: 10, right: 620, bottom: 380 };
    let [placed, hidden, far, other] = [0, 0, 0, 0];
    for (let scene = 0; scene < 60; scene++) {
      const b = labelBuffers();
      for (let k = 0; k < 30; k++) obstacle(b, 20 + random() * 600, 10 + random() * 370);
      for (let c = 0; c < 2; c++) {
        const [x, y] = [random() * 500, random() * 300];
        b.ob.set([x, y, x + 80, y + 24], b.obstacles++ * 4);
      }
      b.chrome = 2;
      for (let n = 0; n < 45; n++) {
        // Under the cover fallback's rank: the reading replays the first pass alone.
        const i = label(b, 20 + random() * 600, 10 + random() * 370, Math.floor(random() * 11) / 2, 30 + Math.floor(random() * 60), 18);
        if (n < 30) b.own[i] = n;
        if (random() < 0.3) b.ownMask[i] = Math.floor(random() * 256);
        if (random() < 0.3) {
          const alts = 1 + Math.floor(random() * 4);
          b.altStart[i] = b.alts;
          b.altCount[i] = alts;
          for (let a = 0; a < alts; a++) {
            b.altX[b.alts] = random() < 0.1 ? NaN : 20 + random() * 600;
            b.altY[b.alts] = 10 + random() * 370;
            b.altMask[b.alts++] = Math.floor(random() * 256);
          }
        }
      }
      solveLabels(b, 640, 400, false, bounds);
      for (let i = 0; i < b.count; i++) {
        const free = placesTried(b, i, 640, 400, bounds).filter((p) => p.why === null);
        expect(free.length === 0 ? -1 : free[0].place, `scene ${scene}, label ${i}`).toBe(placeOf(b, i));
        if (b.slot[i] < 0) hidden++;
        else placed++;
        if (b.slot[i] >= FAR_SLOT) far++;
        if (b.anchor[i] > 0) other++;
      }
    }
    // The scenes reach every case: labels placed and hidden, far places with leaders, and places by another anchor.
    expect([placed > 500, hidden > 100, far > 50, other > 10], `${placed} placed, ${hidden} hidden, ${far} far, ${other} by another anchor`).toEqual([true, true, true, true]);
  });
});
