import { describe, expect, test } from 'vitest';
import {
  FAR_GAP_PX,
  type LabelBuffers,
  MAX_LABELS,
  MAX_OBSTACLES,
  NEAR_GAP_PX,
  SlotMemory,
  labelBuffers,
  leaderInto,
  solveLabels,
} from './labelSolver';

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

/** Placed labels that overlap a symbol other than their own. */
function overSymbols(b: LabelBuffers): number {
  let n = 0;
  for (let i = 0; i < b.count; i++) {
    if (b.slot[i] < 0) continue;
    for (let k = 0; k < b.obstacles; k++) {
      if (k === b.own[i]) continue;
      const o = k * 4;
      if (b.x[i] < b.ob[o + 2] && b.x[i] + b.w[i] > b.ob[o] && b.y[i] < b.ob[o + 3] && b.y[i] + b.h[i] > b.ob[o + 1]) n++;
    }
  }
  return n;
}

const shown = (b: LabelBuffers) => Array.from(b.slot.subarray(0, b.count)).filter((s) => s >= 0).length;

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

  test('sixty-four labels with their symbols in one bucket: no label overlaps another label or a foreign symbol', () => {
    const b = labelBuffers();
    // An 8 × 8 grid of symbols 5 px apart, all inside the 64 px bucket at (64, 64): a crowd far
    // beyond what one bucket of a fixed size would hold.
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
    expect(overSymbols(b)).toBe(0);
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
    // Every obstacle a 700 × 1 px strip from x 0: each is listed in 11 buckets or more, more than
    // the lists hold for this many boxes. Labels anchored inside the strips find every near slot
    // covered, and go out to the far right one, past x 700.
    for (let k = 0; k < MAX_OBSTACLES; k++) b.ob.set([0, k, 700, k + 1], k * 4);
    b.obstacles = MAX_OBSTACLES;
    for (let k = 0; k < 40; k++) label(b, 670, 20 + 24 * k, 4);
    solveLabels(b, 1200, MAX_OBSTACLES);
    expect(Array.from(b.slot.subarray(0, 40))).toEqual(new Array(40).fill(4));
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

  test('holds at most MAX_LABELS labels and MAX_OBSTACLES symbols', () => {
    const b = labelBuffers();
    expect([b.ax.length, b.ob.length]).toEqual([MAX_LABELS, MAX_OBSTACLES * 4]);
  });
});

describe('leader lines', () => {
  test('run from the displaced label to the edge of what it names', () => {
    const b = labelBuffers();
    // A symbol with neighbours on every near slot: its label goes out to the far right slot.
    const i = label(b, 400, 300, 4);
    b.own[i] = obstacle(b, 400, 300);
    for (const [dx, dy] of [
      [24, 0],
      [-24, 0],
      [0, -18],
      [0, 18],
    ]) {
      obstacle(b, 400 + dx, 300 + dy, 8);
    }
    solveLabels(b, 800, 600);
    expect(b.slot[i]).toBe(4);
    const out = new Float64Array(4);
    leaderInto(b, i, out);
    // From the label's left edge, level with the anchor, to the symbol's right edge.
    expect(Array.from(out)).toEqual([400 + 9 + FAR_GAP_PX, 300, 400 + 9, 300]);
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
});
