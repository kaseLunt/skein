import { describe, expect, test } from 'vitest';
import { MARK, type Marks, marks, newMarks, pick, pickUnder } from './marks';
import { BADGE_NW, BOX_PX, cellOf, droneCell } from './symbolGeometry';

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

test("a handover badge is clickable as part of its drone: the 48 px cell's extent covers it (ruling 1)", () => {
  const m = newMarks();
  m.count = 1;
  [m.kind[0], m.a[0], m.x[0], m.y[0], m.visible[0], m.cell[0]] = [MARK.drone, 31, 100, 100, 1, droneCell('handover')];
  expect(pickUnder(m, 100 + BADGE_NW[0] - BOX_PX / 2, 100 + BADGE_NW[1] - BOX_PX / 2)).toBe(0);
});

test("a lost track's square is clicked where it is drawn (`pickUnder`, C7), but never picked by nearness: it is no selection", () => {
  const m = newMarks();
  m.count = 2;
  [m.kind[0], m.a[0], m.b[0], m.x[0], m.y[0], m.visible[0], m.cell[0]] = [MARK.lost, 41, 500, 100, 100, 1, cellOf('lost')];
  [m.kind[1], m.a[1], m.x[1], m.y[1], m.visible[1], m.cell[1]] = [MARK.drone, 7, 300, 300, 1, droneCell('search')];
  // Inside its 10 px square and its halo, it is under the pointer; a nearness pick skips it as it skips the station.
  expect([pickUnder(m, 100, 100), pickUnder(m, 104, 96), pickUnder(m, 100 + BOX_PX / 2, 100)]).toEqual([0, 0, -1]);
  expect(pick(m, 100, 100, 14)).toBe(-1);
  // Hidden (off screen), it takes no click.
  m.visible[0] = 0;
  expect(pickUnder(m, 100, 100)).toBe(-1);
});
