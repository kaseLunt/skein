import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { MissionArea, SessionInfo } from '../transport/types';
import { drapedLoop } from './areaLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { premixed } from './palette';
import { type WideLines, disposeWideLines, showWideLines, staticWideLines } from './wideLines';

/** Area outlines float this far above the terrain under them, m, as roads do. */
const LIFT_M = 8;
/** Longest piece of a draped outline, m, so it follows the ground between vertices. */
const STEP_M = 25;

/**
 * A priority-2 area differs from a priority-1 area by chroma, not hue (design direction §4):
 * thicker, and a stronger mix of the intent colour over the terrain. The outline is drawn opaque
 * in that premixed colour, since it is joined from short pieces.
 */
export function areaStyle(priority: number): { widthPx: number; color: string } {
  return priority >= 2
    ? { widthPx: LINE_PX.areaHighOutline, color: premixed('intent', 0.55) }
    : { widthPx: LINE_PX.areaOutline, color: premixed('intent', 0.35) };
}

function outline(area: MissionArea, session: SessionInfo): WideLines {
  const { header, heights } = session.terrain;
  const segs = drapedLoop(area.polygon, STEP_M, LIFT_M, (e, n) => heightAt(header, heights, e, n));
  return staticWideLines(segs, { ...areaStyle(area.priority), opacity: 1, renderOrder: 3, depthTest: true });
}

/** The scenario's mission areas (spec §5.5), draped on the terrain in the intent colour (§7.2). */
export function Areas({ session }: { session: SessionInfo }) {
  const lines = useMemo(() => (session.scenario.areas ?? []).map((a) => outline(a, session)), [session]);
  useEffect(() => () => lines.forEach(disposeWideLines), [lines]);
  useFrame((state) => {
    for (let i = 0; i < lines.length; i++) showWideLines(lines[i], lines[i].capacity, state.size.width, state.size.height);
  });
  return (
    <>
      {lines.map((w, i) => (
        <primitive key={i} object={w.line} />
      ))}
    </>
  );
}
