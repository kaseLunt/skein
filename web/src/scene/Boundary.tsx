import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { SessionInfo } from '../transport/types';
import { boundarySegments } from './boundaryLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { type WideLineStyle, disposeWideLines, showWideLines, staticWideLines } from './wideLines';

/** Solid, because it is present (design §4.4 F15; TR1: dashed is planned): 2 px in the muted ink, depth-tested, drawn with the roads. */
const BOUNDARY_STYLE: WideLineStyle = { color: COLORS.boundary, widthPx: LINE_PX.boundary, opacity: 1, renderOrder: 2, depthTest: true };

/** The exercise boundary and its corner ticks, draped on the ground. Built and uploaded once. */
export function Boundary({ session }: { session: SessionInfo }) {
  const lines = useMemo(() => {
    const { header, heights } = session.terrain;
    return staticWideLines(boundarySegments(header, (e, n) => heightAt(header, heights, e, n)), BOUNDARY_STYLE);
  }, [session]);
  useEffect(() => () => disposeWideLines(lines), [lines]);
  useFrame((state) => showWideLines(lines, lines.capacity, state.size.width, state.size.height));
  return <primitive object={lines.line} />;
}
