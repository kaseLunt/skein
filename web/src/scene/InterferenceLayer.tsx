import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useRadio } from '../state/radio';
import { useStore } from '../state/store';
import type { InterferenceTruth, RadioPicture, SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { interferenceSegments } from './radio';
import { sceneStats } from './sceneStats';
import { type WideLineStyle, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

export const MEASURED_STYLE: WideLineStyle = { color: COLORS.link, widthPx: LINE_PX.radioLink, opacity: 1, renderOrder: 6, depthTest: false };
export const SOURCE_FOOTPRINT_STYLE: WideLineStyle = { ...MEASURED_STYLE, color: COLORS.truth };

/** Receiver reports draw the measured region; only Truth draws an active source's footprint. */
export function InterferenceLayer({ session }: { session: SessionInfo }) {
  const res = useMemo(() => ({
    measured: wideLines(12000, MEASURED_STYLE), footprint: wideLines(24000, SOURCE_FOOTPRINT_STYLE),
    radio: null as RadioPicture | null, truth: null as InterferenceTruth | null,
  }), []);
  const ground = useMemo(() => (e: number, n: number) => heightAt(session.terrain.header, session.terrain.heights, e, n), [session]);
  useEffect(() => () => { disposeWideLines(res.measured); disposeWideLines(res.footprint); }, [res]);
  useFrame(({ size }) => {
    const s = useStore.getState(), frame = s.curr;
    const measured = s.layers.interference && frameCache.lens !== 'view' ? frame?.radio ?? null : null;
    if (measured !== res.radio) {
      const lines = measured ? interferenceSegments(measured.raised, measured.grid, ground) : new Float32Array();
      const count = Math.min(lines.length / 6, res.measured.capacity);
      res.measured.positions.set(lines.subarray(0, count * 6));
      res.measured.geometry.instanceCount = count;
      uploadWideLines(res.measured, count);
      res.radio = measured;
    }
    const answer = useRadio.getState().truth;
    const truth = s.layers.sources && frameCache.lens === 'truth' && frame && !frame.stats.preview && answer && answer.tick <= frame.tick ? answer : null;
    if (truth !== res.truth) {
      let count = 0;
      for (const source of truth?.jammers ?? []) {
        if (!source.active) continue;
        const lines = interferenceSegments(source.footprint, truth!.grid, ground);
        const n = Math.min(lines.length, res.footprint.positions.length - count);
        res.footprint.positions.set(lines.subarray(0, n), count);
        count += n;
      }
      res.footprint.geometry.instanceCount = count / 6;
      uploadWideLines(res.footprint, count / 6);
      res.truth = truth;
      sceneStats.sourceFootprintBuilds++;
    }
    showWideLines(res.measured, res.measured.geometry.instanceCount, size.width, size.height);
    showWideLines(res.footprint, res.footprint.geometry.instanceCount, size.width, size.height);
    sceneStats.measuredRegionSegments = res.measured.geometry.instanceCount;
    sceneStats.sourceFootprintSegments = res.footprint.geometry.instanceCount;
  });
  return <group><primitive object={res.measured.line}/><primitive object={res.footprint.line}/></group>;
}
