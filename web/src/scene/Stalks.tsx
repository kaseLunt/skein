import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { FLEET, FLEET_STRIDE } from '../transport/frame';
import { MAX_DRONES, frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { type WideLineStyle, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/** One segment per drone, so translucent is safe: no joints for round caps to double-blend. */
export const STALK_STYLE: WideLineStyle = { color: COLORS.friendly, widthPx: LINE_PX.stalk, opacity: 0.45, renderOrder: 8, depthTest: false };

/**
 * Height stalks (spec §7.2, §9 rule 2): a line from each drone, where the ground station's fleet
 * picture puts it, down to the ground under it, so altitude reads as a stalk and a number, never
 * as perspective shrinkage. On the top-down map a stalk collapses to its foot, which is correct:
 * there the altitude is the number. Reads the display frame (`frameCache`).
 */
export function Stalks() {
  const lines = useMemo(() => wideLines(MAX_DRONES, STALK_STYLE), []);
  useEffect(() => () => disposeWideLines(lines), [lines]);

  useFrame((state) => {
    const c = frameCache;
    const p = lines.positions;
    for (let i = 0; i < c.fleetCount; i++) {
      const o = i * FLEET_STRIDE;
      const e = c.fleet[o + FLEET.e];
      const n = c.fleet[o + FLEET.n];
      const s = i * 6;
      p[s] = e;
      p[s + 1] = c.fleetGround[i];
      p[s + 2] = -n;
      p[s + 3] = e;
      p[s + 4] = c.fleet[o + FLEET.u];
      p[s + 5] = -n;
    }
    uploadWideLines(lines, c.fleetCount);
    showWideLines(lines, c.fleetCount, state.size.width, state.size.height);
  });

  return <primitive object={lines.line} />;
}
