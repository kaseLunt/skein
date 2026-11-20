import { afterEach, expect, test, vi } from 'vitest';
import { useStore } from '../state/store';
import { droneState } from '../transport/frame';
import { drawClicks } from '../ui/DrawTool';
import { labelHits } from '../ui/LabelLayer';
import { MARK, marks } from './marks';
import { mapClick } from './Scene';
import { cellOf, droneCell } from './symbolGeometry';

/** A lost mark for loss 41 at its onset 500 at (300, 300), and drone 5 at (600, 400), as `writeSymbols` marks them. */
function twoMarks(): void {
  marks.count = 2;
  [marks.kind[0], marks.a[0], marks.b[0], marks.x[0], marks.y[0], marks.visible[0], marks.cell[0], marks.value[0]] = [MARK.lost, 41, 500, 300, 300, 1, cellOf('lost'), 200];
  [marks.kind[1], marks.a[1], marks.b[1], marks.x[1], marks.y[1], marks.visible[1], marks.cell[1], marks.state[1]] = [MARK.drone, 5, 0, 600, 400, 1, droneCell(droneState(2)), 2];
}

afterEach(() => {
  marks.count = 0;
  drawClicks.add = null;
  useStore.setState(useStore.getInitialState(), true);
});

test("a click on a lost mark opens its entry and selects nothing; while drawing, the map's one input gate takes it as a vertex and opens nothing (C7)", () => {
  twoMarks();
  labelHits.st = null;
  const focusAlert = vi.fn();
  const add = vi.fn();
  drawClicks.add = add;
  useStore.setState({ focusAlert, drawing: true, tool: 'draw', selection: { kind: 'drone', id: 7 } });
  // Drawing a watch area owns the map: the click on the square adds a vertex, the entry is not opened, the selection stays.
  mapClick(300, 300);
  expect([focusAlert.mock.calls, add.mock.calls, useStore.getState().selection]).toEqual([[], [[300, 300]], { kind: 'drone', id: 7 }]);
  // Not drawing: the square opens its entry by its key, and the selection is cleared, never made a track.
  useStore.setState({ drawing: false, tool: 'select' });
  mapClick(300, 300);
  expect([focusAlert.mock.calls, useStore.getState().selection]).toEqual([[['lost:41:500']], null]);
  // Anything else is a selection as before: the drone, and open ground clears it.
  mapClick(600, 400);
  expect([focusAlert.mock.calls.length, useStore.getState().selection]).toEqual([1, { kind: 'drone', id: 5 }]);
  mapClick(100, 100);
  expect([focusAlert.mock.calls.length, useStore.getState().selection, add.mock.calls.length]).toEqual([1, null, 1]);
});
