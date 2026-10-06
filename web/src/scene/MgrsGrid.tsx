import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { utmFrameOf } from '../ui/mgrs';
import { view } from './CameraRig';
import { type GridLayers, disposeGrid, drawsGrid, gridLines, gridStep, gridStepLines, showGrid } from './grid';
import { sceneStats } from './sceneStats';

/**
 * The MGRS grid (design §4.4 F16; E7), while the Layers panel's toggle is on (`layers.grid`, C13), read in the frame loop:
 * the step `gridStep` gives for the view's scale, on the tactical map only, drawn in paint order there (`showGrid`), only
 * the segments on the ground the canvas shows (culled to the view: M1.5d Task 10). Each step's lines are built the first
 * time they are shown and kept for the session; a hidden step draws nothing. A tile with no UTM frame (a synthetic test
 * world) has no grid. Reads the store; writes nothing.
 */
export function MgrsGrid({ session }: { session: SessionInfo }) {
  const frame = useMemo(() => utmFrameOf(session.terrain.header), [session]);
  const group = useRef<THREE.Group>(null);
  const layers = useRef<GridLayers>({ km: null, fine: null });
  // A new session, or unmount, lets the old tile's lines go (`disposeGrid`; Task 4 review m-3).
  useEffect(() => {
    const built = layers.current;
    return () => disposeGrid(built);
  }, [session]);
  useFrame((state) => {
    const on = useStore.getState().layers.grid;
    const step = gridStep(view.mpp);
    const built = layers.current;
    if (frame && group.current && drawsGrid(on, state.camera) && (step === 100 ? built.fine : built.km) === null) {
      const { header, heights } = session.terrain;
      const s = gridStepLines(header, heights, gridLines(header, frame, step));
      if (step === 100) built.fine = s;
      else built.km = s;
      group.current.add(s.lines.line);
    }
    // What the grid handed the GPU this frame (M1.5c Task 13 review I-1): 0 while off, in 3D, or not yet built; and its step.
    sceneStats.gridSegments = showGrid(built, step, on, state.camera, state.size.width, state.size.height);
    sceneStats.gridStep = sceneStats.gridSegments > 0 ? step : 0;
  });
  return <group ref={group} />;
}
