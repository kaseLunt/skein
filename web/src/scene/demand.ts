/*
 * The canvas renders on demand (Task 8b, controller ruling CD1): a frame is drawn only when something it shows changed,
 * and frame after frame only while something moves (`keepRendering`). Paused and still, it draws nothing, so the page
 * costs next to no CPU, and a test waits for no frame drawn in software. Inside the canvas a change asks for a frame with
 * r3f's `invalidate`; outside it, with `requestFrame`, which reaches the mounted canvas (`RenderPacer`). Free of imports,
 * so any module can ask.
 */

const NOTHING = (): void => {};

/**
 * The canvas's frames: how many it has drawn (the render pacer counts them), and how to ask it for one (its `invalidate`
 * while it is mounted; nothing before, when there is nothing to draw). The browser tests read the count
 * (`window.__skeinRender`). Never React state.
 */
export const render = { frames: 0, request: NOTHING as () => void };

/** Ask the canvas for a frame: what it shows changed outside the store and the camera controls. */
export function requestFrame(): void {
  render.request();
}

/** Forget the canvas's `invalidate` when it unmounts, unless another canvas took its place. */
export function releaseFrames(request: () => void): void {
  if (render.request === request) render.request = NOTHING;
}
