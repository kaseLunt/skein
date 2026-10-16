import { useFrame, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { useRadio } from '../state/radio';
import { useStore } from '../state/store';
import { reducedMotion, view } from './CameraRig';
import { releaseFrames, render } from './demand';
import { frameCache } from './frameCache';
import { drawnChange, keepRendering } from './pace';

/** After the display frame (−2) and the camera rig (−1), which say what moves this frame; before the layers (0). */
const PACER_PRIORITY = -0.5;

/**
 * The canvas renders on demand (`frameloop="demand"`, Task 8b, controller ruling CD1), and this asks it for its frames:
 * - at once for a change to what the store has it draw (`drawnChange`);
 * - from the camera's controls, a clamp that moved the camera and the layers' own rebuilds (`CameraRig`, `Footprint`,
 *   `Areas`, `Terrain`), and from outside the canvas: the label layer's owed frame, its fonts and furniture, and a new
 *   visible stage (`requestFrame`);
 * - when the page shows again, whatever the browser kept of the canvas while it was hidden, and when the canvas's WebGL
 *   context is restored after a loss;
 * - and frame after frame while anything moves (`keepRendering`): playing, a seek settling, a switch between the modes or a
 *   fly, the newest frame's interpolation, a jump's pulse (none under reduced motion, where the pulse draws nothing).
 * A resize is r3f's own. It counts the frames drawn (`render.frames`, `window.__skeinRender`).
 */
export function RenderPacer() {
  const invalidate = useThree((s) => s.invalidate);
  const canvas = useThree((s) => s.gl.domElement);
  useEffect(() => {
    const request = () => invalidate();
    render.request = request;
    const off = useStore.subscribe((next, prev) => {
      if (drawnChange(next, prev)) invalidate();
    });
    const offRadio = useRadio.subscribe((next, prev) => {
      if (next.truth !== prev.truth && useStore.getState().lens === 'truth' && useStore.getState().layers.sources) invalidate();
    });
    const onVisibility = () => {
      if (document.visibilityState === 'visible') invalidate();
    };
    document.addEventListener('visibilitychange', onVisibility);
    // three uploads the scene again after a restore, the drape's kept bitmaps too, but only in a frame drawn: paused and
    // still, nothing else would ask one, and the canvas stayed blank until the next input (the final review's m-4).
    canvas.addEventListener('webglcontextrestored', request);
    invalidate();
    return () => {
      off();
      offRadio();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextrestored', request);
      releaseFrames(request);
    };
  }, [invalidate, canvas]);
  useFrame(() => {
    render.frames++;
    // Asked inside a frame, r3f draws one more after it.
    if (keepRendering(useStore.getState(), view.moving, frameCache.at, !reducedMotion())) invalidate();
  }, PACER_PRIORITY);
  return null;
}
