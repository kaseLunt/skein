import { type ReconcilerRoot, advance, createRoot } from '@react-three/fiber';
import { act, createElement as h } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { useStore } from '../state/store';
import { view } from './CameraRig';
import { type GroupOutlineState, subscribeOutlineState, useOutlineState } from './GroupOutlines';

/*
 * The Layers legend's outline state (`useOutlineState`), mounted where the suite can mount it (as `useSampled.test.ts` mounts
 * its panel): in an r3f root standing for the page, drawn by a stand-in renderer, each canvas frame an `advance`, which runs
 * r3f's after-frame effects as the canvas's own frames do; `act` flushes React's work.
 */

/** Draws nothing; r3f reads `render` to tell a renderer from its parameters. */
const renderer = () => ({ render() {}, setSize() {}, setPixelRatio() {}, domElement: {} });
/** What the legend read last, and how many times it rendered. */
const legend = { state: null as GroupOutlineState | null, renders: 0 };

function Legend() {
  legend.state = useOutlineState();
  legend.renders++;
  return null;
}

let root: ReconcilerRoot<HTMLCanvasElement>;
let now = 0;
/** `n` canvas frames, 16 ms apart. */
const frames = (n: number) =>
  act(async () => {
    for (let k = 0; k < n; k++) advance((now += 16));
  });
/** Mount the legend in a new root. */
const mount = () =>
  act(async () => {
    root = createRoot({} as HTMLCanvasElement);
    await root.configure({ gl: renderer() as never, frameloop: 'never', size: { width: 1, height: 1, top: 0, left: 0 } });
    root.render(h(Legend));
  });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(async () => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  Object.assign(legend, { state: null, renders: 0 });
  Object.assign(view, { mode: 'map', polar: 0 });
  await mount();
});
afterEach(async () => {
  await act(async () => root.unmount());
  Object.assign(view, { mode: 'map', polar: 0 });
  vi.unstubAllGlobals();
});

// Task 16 review I-1: the hook set React state after every frame, the same value too, and React queued an update for each
// (87 queued after 86 frames) while the Layers panel stayed open during playback, since nothing else rendered it; after a
// change, the first frame that left the state as it was rendered the legend once more.
test("the legend renders once on a frame that changes the outline's state, and never on a frame that leaves it as it was, before or after a change (Task 16 review I-1)", async () => {
  // Mounted, on the top-down map: one render, drawn.
  expect([legend.renders, legend.state]).toEqual([1, 'drawn']);
  await frames(100);
  expect([legend.renders, legend.state]).toEqual([1, 'drawn']);
  // A switch to 3D: nothing until a frame is drawn, then one render.
  view.mode = '3d';
  expect(legend.renders, 'before a frame is drawn').toBe(1);
  await frames(1);
  expect([legend.renders, legend.state]).toEqual([2, 'tilted']);
  // A hundred frames more in 3D: no render.
  await frames(100);
  expect([legend.renders, legend.state]).toEqual([2, 'tilted']);
  // Back on the map: one render, then none.
  view.mode = 'map';
  await frames(50);
  expect([legend.renders, legend.state]).toEqual([3, 'drawn']);
});

test("the outline's state tells its followers, React's among them, nothing on a frame that leaves it as it was, and once on a frame that changes it (Task 16 review I-1)", async () => {
  // A follower beside React's own, counting each time React is told.
  const told = vi.fn();
  const stop = subscribeOutlineState(told);
  await frames(100);
  expect(told).not.toHaveBeenCalled();
  view.mode = '3d';
  await frames(1);
  expect(told).toHaveBeenCalledTimes(1);
  await frames(100);
  expect(told).toHaveBeenCalledTimes(1);
  view.mode = 'map';
  await frames(50);
  expect(told).toHaveBeenCalledTimes(2);
  // Stopped, it hears nothing more.
  stop();
  view.mode = '3d';
  await frames(1);
  expect(told).toHaveBeenCalledTimes(2);
  expect([legend.renders, legend.state]).toEqual([4, 'tilted']);
});

test('a legend mounted after the state changed while nothing followed it reads the state as it stands, in its first render', async () => {
  await act(async () => root.unmount());
  view.mode = '3d';
  await frames(10);
  await mount();
  expect([legend.renders, legend.state]).toEqual([2, 'tilted']);
});

// Task 16 fix round 1 re-review m-A: with the stop dropped, every frame went on reading the state with no one to tell, and the
// next follower took the kept value, not the state as it stood.
test("the last follower gone stops the after-frame effect: a frame drawn then reads nothing, and the next legend reads a change made since in its first render; while one follower is left, it runs (Task 16 fix round 1 re-review m-A)", async () => {
  const told = vi.fn();
  const stop = subscribeOutlineState(told);
  // The legend gone, the test's follower left: the effect still runs, and tells it of a change.
  await act(async () => root.unmount());
  view.mode = '3d';
  await frames(1);
  expect(told).toHaveBeenCalledTimes(1);
  // The last follower gone: a frame reads nothing (the state is read through the store's Comms layer, `outlineStateNow`).
  stop();
  const reads = vi.spyOn(useStore, 'getState');
  await frames(20);
  expect(reads, 'the state read by a frame with no follower').not.toHaveBeenCalled();
  reads.mockRestore();
  // Back on the map with no frame drawn since: a legend mounted now reads it in its first render.
  view.mode = 'map';
  await mount();
  expect([legend.renders, legend.state]).toEqual([2, 'drawn']);
});
