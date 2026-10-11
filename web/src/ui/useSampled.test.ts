import { type ReconcilerRoot, createRoot } from '@react-three/fiber';
import { act, createElement as h } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { panelCost, panelRun, useSampled } from './useSampled';

/*
 * What a rate-limited panel update costs, for the §8.2 probe (`panelCost`, design §7's "panel updates ≤ 2 ms"): from the
 * sample that finds a new value, through the read, React's render and its commit. The suite has no DOM, so the hook runs in
 * an r3f root standing for the page (as `SkeinCanvas.test.ts` mounts the canvas), drawn by a stand-in renderer; `act`
 * flushes React's work, and the sampling interval is a fake timer.
 */

const renderer = () => ({ render() {}, setSize() {}, setPixelRatio() {}, domElement: {} });
/** Hold the main thread `ms`, as a slow render would. */
const busy = (ms: number) => {
  const end = performance.now() + ms;
  while (performance.now() < end);
};
/** How long each render of the panel takes, ms. */
const RENDER_MS = 4;
/** What the panel reads, and how many times it rendered. */
const source = { value: 0, renders: 0 };

function Panel() {
  useSampled(() => source.value, 10);
  source.renders++;
  busy(RENDER_MS);
  return null;
}

let root: ReconcilerRoot<HTMLCanvasElement>;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(async () => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  Object.assign(source, { value: 0, renders: 0 });
  panelCost.updates = 0;
  panelCost.times.fill(0);
  await act(async () => {
    root = createRoot({} as HTMLCanvasElement);
    await root.configure({ gl: renderer() as never, frameloop: 'never', size: { width: 1, height: 1, top: 0, left: 0 } });
    root.render(h(Panel));
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a sample that finds a new value times its read, the panel's render and the commit, into panelCost; one that finds the same value costs nothing and records nothing (design §7; M1.5d Task 10)", async () => {
  // Mounted, and sampled at once on mount: the value it started with, so nothing is recorded.
  expect([source.renders, panelCost.updates]).toEqual([1, 0]);
  // The interval reads the same value: no render, nothing recorded.
  await act(async () => void vi.advanceTimersByTime(100));
  expect([source.renders, panelCost.updates]).toEqual([1, 0]);
  // A new value: one render and one commit, timed from the sample, so the render's cost is in the figure.
  source.value = 1;
  await act(async () => void vi.advanceTimersByTime(100));
  expect([source.renders, panelCost.updates]).toEqual([2, 1]);
  expect(panelCost.times[0]).toBeGreaterThanOrEqual(RENDER_MS);
  // Another, timed into the next slot.
  source.value = 2;
  await act(async () => void vi.advanceTimersByTime(100));
  expect([source.renders, panelCost.updates]).toEqual([3, 2]);
  expect(panelCost.times[1]).toBeGreaterThanOrEqual(RENDER_MS);
});

test("the wait between the sample and React's render, behind other work (a canvas frame, the worker's frames), is not the panel's cost: only its read, its render and the commit are", async () => {
  // React renders a timer's update in a task of its own; here `act` holds it until its callback ends, after other work.
  const OTHER_MS = 30;
  source.value = 1;
  await act(async () => {
    vi.advanceTimersByTime(100);
    busy(OTHER_MS);
  });
  expect([source.renders, panelCost.updates]).toEqual([2, 1]);
  expect([panelCost.times[0] >= RENDER_MS, panelCost.times[0] < OTHER_MS]).toEqual([true, true]);
});

test("a run's panel updates are its own: those before it are not counted, nor timed (Task 10 review m-3)", async () => {
  source.value = 1;
  await act(async () => void vi.advanceTimersByTime(100));
  expect(panelCost.updates).toBe(1);
  // The probe's playback begins: then one update.
  const run = panelRun();
  source.value = 2;
  await act(async () => void vi.advanceTimersByTime(100));
  const got = run();
  expect([got.updates, got.times.length, got.times[0] >= RENDER_MS]).toEqual([1, 1, true]);
});

test('updates past the buffer are counted, not timed: the probe gives it room for a run (the labelCost pattern)', async () => {
  const room = panelCost.times;
  panelCost.times = new Float32Array(1);
  try {
    for (const v of [1, 2, 3]) {
      source.value = v;
      await act(async () => void vi.advanceTimersByTime(100));
    }
    expect([panelCost.updates, panelCost.times.length, panelCost.times[0] >= RENDER_MS]).toEqual([3, 1, true]);
  } finally {
    panelCost.times = room;
  }
});
