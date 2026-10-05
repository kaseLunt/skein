import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { sceneStats } from './sceneStats';
import { type WideLineStyle, disposeWideLines, showWideLines, staticWideLines } from './wideLines';

/** Roads float this far above the terrain under them, m, clear of the coarser rendered mesh. */
const LIFT_M = 8;

/** Structure: 1.5 px grey at 70 %, depth-tested, drawn first of the line layers. */
export const ROAD_STYLE: WideLineStyle = { color: COLORS.road, widthPx: LINE_PX.road, opacity: 0.7, renderOrder: 2, depthTest: true };

/** The road graph's polylines as line segments in three.js coordinates, lifted `LIFT_M` above the terrain. */
function roadSegments(session: SessionInfo): Float32Array {
  const { header, heights } = session.terrain;
  const count = session.roads.edges.reduce((k, edge) => k + Math.max(0, edge.points.length - 1), 0);
  const segs = new Float32Array(count * 6);
  let o = 0;
  for (const edge of session.roads.edges) {
    for (let i = 0; i + 1 < edge.points.length; i++) {
      for (const [e, n] of [edge.points[i], edge.points[i + 1]]) {
        segs[o++] = e;
        segs[o++] = heightAt(header, heights, e, n) + LIFT_M;
        segs[o++] = -n;
      }
    }
  }
  return segs;
}

/**
 * The public road graph: structure, 1.5 px grey, below every symbol. Built and uploaded once; drawn while the Layers panel's
 * toggle is on (`layers.roads`, C13), read in the frame loop.
 */
export function Roads({ session }: { session: SessionInfo }) {
  const lines = useMemo(() => staticWideLines(roadSegments(session), ROAD_STYLE), [session]);
  useEffect(() => () => disposeWideLines(lines), [lines]);
  useFrame((state) => {
    showWideLines(lines, useStore.getState().layers.roads ? lines.capacity : 0, state.size.width, state.size.height);
    sceneStats.roadSegments = lines.geometry.instanceCount;
  });
  return <primitive object={lines.line} />;
}
