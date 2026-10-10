import { type ReconcilerRoot, _roots, createRoot } from '@react-three/fiber';
import { act, createElement as h } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { RenderPacer } from './RenderPacer';

/*
 * The render pacer, mounted where the suite can mount it (as `useSampled.test.ts` mounts its panel): in an r3f root standing
 * for the canvas, drawn by a stand-in renderer whose canvas is an event target, the root's `invalidate` replaced by a count of
 * the frames asked. The suite has no DOM: the page's `document` is an event target too, the page shown.
 */

/** Draws nothing; r3f reads `render` to tell a renderer from its parameters. Its canvas: `domElement`. */
const renderer = (domElement: EventTarget) => ({ render() {}, setSize() {}, setPixelRatio() {}, domElement });

let root: ReconcilerRoot<HTMLCanvasElement>;
let canvas: EventTarget;
/** Each frame the pacer asked of the canvas. */
const asked = vi.fn();

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(async () => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  asked.mockClear();
  canvas = new EventTarget();
  const key = {} as HTMLCanvasElement;
  await act(async () => {
    root = createRoot(key);
    await root.configure({ gl: renderer(canvas) as never, frameloop: 'never', size: { width: 1, height: 1, top: 0, left: 0 } });
    _roots.get(key)!.store.setState({ invalidate: asked });
    root.render(h(RenderPacer));
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

// The final review (m-4): after a WebGL context loss and restore three uploads the scene again, the drape's kept bitmaps
// too, but only when a frame is drawn; paused and still nothing asked one, so the canvas stayed blank until the next input.
test("asks the canvas for a frame when its WebGL context is restored, as when the page shows again; never once unmounted (the final review's m-4)", async () => {
  // Mounted: the one frame it asks at once.
  expect(asked).toHaveBeenCalledTimes(1);
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  expect(asked).toHaveBeenCalledTimes(2);
  // The page shown again asks one, as before.
  document.dispatchEvent(new Event('visibilitychange'));
  expect(asked).toHaveBeenCalledTimes(3);
  // Unmounted, the canvas gone: a restore asks nothing.
  await act(async () => root.unmount());
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  expect(asked).toHaveBeenCalledTimes(3);
});
