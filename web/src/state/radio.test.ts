import { beforeEach, expect, test, vi } from 'vitest';
import { mapClick } from '../scene/Scene';
import { drawClicks } from '../ui/DrawTool';
import { exerciseClicks } from '../ui/ExercisePanel';
import { shortcutFor } from '../ui/keys';
import { togglePanel } from '../ui/ToolRail';
import type { InterferenceTruth } from '../transport/types';
import { setTruth, useRadio } from './radio';
import { useStore } from './store';

beforeEach(() => {
  useStore.setState({ tool: 'select', drawing: false, keysOpen: false, selection: null, listQuery: '', listPanel: 'exercise', session: null, curr: null });
  useRadio.setState({ placing: null, truth: null });
});

test('identical Truth answers retain identity and publish nothing, while changed geometry publishes once', () => {
  const truth: InterferenceTruth = { tick: 20, grid: {cell_m: 500, cols: 1, rows: 1}, jammers: [] };
  const changed = vi.fn();
  const off = useRadio.subscribe(changed);
  setTruth(truth);
  setTruth(structuredClone(truth));
  expect(useRadio.getState().truth).toBe(truth);
  expect(changed).toHaveBeenCalledTimes(1);
  setTruth({...truth, jammers: [{id: 1, site: {e: 0, n: 0}, pos: {e: 0, n: 0, u: 2}, active: true, power_w: 1, footprint: [0]}]});
  expect(changed).toHaveBeenCalledTimes(2);
  off();
});

test('watch-area drawing and source placement share one click owner; Escape cancels before selection', () => {
  const draw = vi.fn(), place = vi.fn();
  drawClicks.add = draw;
  exerciseClicks.add = place;
  useRadio.setState({placing: 1});
  useStore.getState().setTool('place');
  mapClick(20, 30);
  expect(place).toHaveBeenCalledTimes(1);
  expect(draw).not.toHaveBeenCalled();
  useStore.getState().setDrawing(true);
  expect(useStore.getState().tool).toBe('draw');
  mapClick(20, 30);
  expect(draw).toHaveBeenCalledTimes(1);
  expect(place).toHaveBeenCalledTimes(1);
  useStore.getState().setTool('place');
  expect(useStore.getState().drawing).toBe(false);
  shortcutFor('Escape', false)!.run();
  expect(useStore.getState().tool).toBe('select');
  drawClicks.add = null;
  exerciseClicks.add = null;
});

test('leaving the exercise panel cancels placement through the common panel action', () => {
  useStore.getState().setTool('place');
  togglePanel('layers');
  expect(useStore.getState().tool).toBe('select');
  expect(useStore.getState().listPanel).toBe('layers');
});
