import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { MissionArea, SessionInfo } from '../transport/types';
import { drapedLoop } from './areaLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { premixed } from './palette';
import { type WideLineStyle, type WideLines, disposeWideLines, showWideLines, staticWideLines } from './wideLines';

/** Area outlines float this far above the terrain under them, m, as roads do. */
const LIFT_M = 8;
/** Longest piece of a draped outline, m, so it follows the ground between vertices. */
const STEP_M = 25;
/**
 * How much of the intent colour each priority's outline mixes over the lit terrain, the ground an
 * outline mostly crosses. Both reach 3:1 against it and the valley floor (WCAG 1.4.11);
 * `readability.test.ts` checks it.
 */
const INTENT_MIX = { low: 0.65, high: 0.85 };

/**
 * A priority-2 area differs from a priority-1 area by chroma, not hue (design direction §4):
 * thicker, and a stronger mix of the intent colour. Joined from short pieces, the outline is drawn
 * at full opacity in the premixed colour, so overlapping segment caps cannot bead; it draws after
 * the roads and before the custody links.
 */
export function areaStyle(priority: number): WideLineStyle {
  const high = priority >= 2;
  return {
    color: premixed('intent', high ? INTENT_MIX.high : INTENT_MIX.low, 'terrainLit'),
    widthPx: high ? LINE_PX.areaHighOutline : LINE_PX.areaOutline,
    opacity: 1,
    renderOrder: 3,
    depthTest: true,
  };
}

function outline(area: MissionArea, session: SessionInfo): WideLines {
  const { header, heights } = session.terrain;
  const segs = drapedLoop(area.polygon, STEP_M, LIFT_M, (e, n) => heightAt(header, heights, e, n));
  return staticWideLines(segs, areaStyle(area.priority));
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
