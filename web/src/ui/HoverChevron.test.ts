import { expect, test } from 'vitest';
import { MARK, newMarks } from '../scene/marks';
import { hoverMark } from './HoverChevron';

/** This frame's marks: drone 3, track (2, 5) and the ghost of vehicle 4 (Truth's), in that order. */
function someMarks() {
  const m = newMarks();
  const put = (i: number, kind: number, a: number, b = 0) => {
    m.kind[i] = kind;
    m.a[i] = a;
    m.b[i] = b;
  };
  put(0, MARK.drone, 3);
  put(1, MARK.track, 2, 5);
  put(2, MARK.ghost, 4);
  m.count = 3;
  return m;
}

test("the hover chevron points from the hovered entity's mark: a drone's, a track's or a ghost's; never for no hover, an area, the selection, or an entity with no mark (E9; Task 9 review m-3)", () => {
  const m = someMarks();
  expect([hoverMark({ kind: 'drone', id: 3 }, null, m), hoverMark({ kind: 'track', origin: 2, seq: 5 }, null, m)]).toEqual([0, 1]);
  // A vehicle not in the picture, hovered in Truth: its ghost's mark, so a ghost out of sight gets the chevron too.
  expect(hoverMark({ kind: 'vehicle', v: 4 }, null, m)).toBe(2);
  // No hover, and an area, which is no symbol (its outline brightens instead).
  expect([hoverMark(null, null, m), hoverMark({ kind: 'area', i: 0 }, null, m)]).toEqual([-1, -1]);
  // The selection: the off-screen chevron already points at it. Another selection leaves the hover's chevron alone.
  expect(hoverMark({ kind: 'drone', id: 3 }, { kind: 'drone', id: 3 }, m)).toBe(-1);
  expect(hoverMark({ kind: 'track', origin: 2, seq: 5 }, { kind: 'track', origin: 2, seq: 5 }, m)).toBe(-1);
  expect(hoverMark({ kind: 'drone', id: 3 }, { kind: 'track', origin: 2, seq: 5 }, m)).toBe(0);
  // No mark this frame: a ghost outside Truth (none drawn), a drone or track the frame holds not; and kinds never mix.
  expect([hoverMark({ kind: 'vehicle', v: 5 }, null, m), hoverMark({ kind: 'drone', id: 4 }, null, m), hoverMark({ kind: 'track', origin: 2, seq: 6 }, null, m)]).toEqual([-1, -1, -1]);
  expect([hoverMark({ kind: 'vehicle', v: 3 }, null, m), hoverMark({ kind: 'drone', id: 4 }, { kind: 'drone', id: 3 }, m)]).toEqual([-1, -1]);
});
