import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { SessionInfo } from '../transport/types';
import { drapedLoop } from './areaLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { type WideLineStyle, disposeWideLines, showWideLines, staticWideLines } from './wideLines';

/** The edge floats this far above the terrain under it, m, as roads and area outlines do. */
const LIFT_M = 8;
/** Longest piece of the draped edge, m, so it follows the ground between the corners. */
const STEP_M = 100;

/** Quiet structure: 1.5 px in the edge token, depth-tested, drawn with the roads. */
const TILE_EDGE_STYLE: WideLineStyle = { color: COLORS.edge, widthPx: LINE_PX.tileEdge, opacity: 1, renderOrder: 2, depthTest: true };

/** The tile's boundary as line segments draped on the terrain, in three.js coordinates. */
function edgeSegments(session: SessionInfo): Float32Array {
  const { header, heights } = session.terrain;
  const w = (header.cols - 1) * header.cell_m;
  const d = (header.rows - 1) * header.cell_m;
  const corners = [
    { e: 0, n: 0 },
    { e: w, n: 0 },
    { e: w, n: d },
    { e: 0, n: d },
  ];
  return drapedLoop(corners, STEP_M, LIFT_M, (e, n) => heightAt(header, heights, e, n));
}

/** The edge of the terrain tile: where the simulated world ends. Built and uploaded once. */
export function TileEdge({ session }: { session: SessionInfo }) {
  const lines = useMemo(() => staticWideLines(edgeSegments(session), TILE_EDGE_STYLE), [session]);
  useEffect(() => () => disposeWideLines(lines), [lines]);
  useFrame((state) => showWideLines(lines, lines.capacity, state.size.width, state.size.height));
  return <primitive object={lines.line} />;
}
