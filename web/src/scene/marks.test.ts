import { describe, expect, test } from 'vitest';
import { MARK, type Marks, marks, pick } from './marks';

function scene(list: [kind: number, x: number, y: number, visible?: boolean][]): Marks {
  marks.count = list.length;
  list.forEach(([kind, x, y, visible = true], i) => {
    marks.kind[i] = kind;
    marks.x[i] = x;
    marks.y[i] = y;
    marks.visible[i] = visible ? 1 : 0;
  });
  return marks;
}

describe('pick', () => {
  test('finds the nearest symbol within the radius', () => {
    const m = scene([
      [MARK.track, 100, 100],
      [MARK.drone, 110, 100],
      [MARK.station, 300, 300],
    ]);
    expect(pick(m, 108, 101, 14)).toBe(1);
    expect(pick(m, 101, 99, 14)).toBe(0);
    expect(pick(m, 200, 200, 14)).toBe(-1);
  });

  test('skips hidden symbols and truth ghosts, and prefers the one drawn on top', () => {
    const m = scene([
      [MARK.drone, 50, 50, false],
      [MARK.ghost, 52, 50],
      [MARK.track, 60, 60],
      [MARK.drone, 60, 60],
    ]);
    expect(pick(m, 50, 50, 5)).toBe(-1);
    expect(pick(m, 60, 60, 5)).toBe(3);
  });

  test('never picks the ground station, which cannot be selected, so it cannot hide a drone beside it', () => {
    const m = scene([
      [MARK.drone, 110, 100],
      [MARK.station, 100, 100],
    ]);
    // The station is nearer, but the drone within the radius wins.
    expect(pick(m, 101, 100, 14)).toBe(0);
    expect(pick(m, 90, 100, 14)).toBe(-1);
  });
});
