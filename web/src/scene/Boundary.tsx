import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { SessionInfo } from '../transport/types';
import { boundarySegments } from './boundaryLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { type WideLineStyle, disposeWideLines, followView, showWideLines, staticWideLines } from './wideLines';

/**
 * Solid, because it is present (design §4.4 F15; TR1: dashed is planned): 2 px in the muted ink, drawn with the roads,
 * after the opaque terrain and before the areas and everything above them. Depth-tested in 3D only (`followView`): in the
 * map it draws in paint order, so it keeps its 2 px wherever a draped piece dips under the ground inside the edge.
 */
export const BOUNDARY_STYLE: WideLineStyle = { color: COLORS.boundary, widthPx: LINE_PX.boundary, opacity: 1, renderOrder: 2, depthTest: true };

/** The exercise boundary and its corner ticks, draped on the ground. Built and uploaded once. */
export function Boundary({ session }: { session: SessionInfo }) {
  const lines = useMemo(() => {
    const { header, heights } = session.terrain;
    return staticWideLines(boundarySegments(header, (e, n) => heightAt(header, heights, e, n)), BOUNDARY_STYLE);
  }, [session]);
  useEffect(() => () => disposeWideLines(lines), [lines]);
  useFrame((state) => {
    followView(lines, state.camera);
    showWideLines(lines, lines.capacity, state.size.width, state.size.height);
  });
  return <primitive object={lines.line} />;
}
