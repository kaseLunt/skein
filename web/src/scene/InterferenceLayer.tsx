import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useRadio } from '../state/radio';
import { type Lens, type SkeinState, useStore } from '../state/store';
import type { InterferenceTruth, RadioPicture, SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { type HatchDiagonal, interferenceSegments } from './radio';
import { sceneStats } from './sceneStats';
import { type WideLineStyle, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

export const MEASURED_STYLE: WideLineStyle = { color: COLORS.link, widthPx: LINE_PX.radioLink, opacity: 1, renderOrder: 6, depthTest: false };
export const SOURCE_FOOTPRINT_STYLE: WideLineStyle = { ...MEASURED_STYLE, color: COLORS.truth };
/**
 * Each one's hatch, opposite ways (`interferenceSegments`): the measured region south-west to north-east, Truth's footprint
 * north-west to south-east, so where the two overlap they read as a cross-hatch and neither hides the other.
 */
export const MEASURED_DIAGONAL: HatchDiagonal = 'sw-ne';
export const SOURCE_FOOTPRINT_DIAGONAL: HatchDiagonal = 'nw-se';

/** Whether the measured region is drawn while its layer is on in Picture or Truth (`measuredRegionState`), and if not, why. */
export type MeasuredRegionState = 'drawn' | 'comms';

/**
 * The measured region's gate past its own checkbox, which the layer and its label draw by (`drawsMeasuredRegion`) and the
 * Layers legend's row words (`layerGroups`): not in Truth (`lens`, the lens the frame was filled for) while the Comms layer
 * is on (`comms`), where it gives way to the true links as the out-of-contact outlines do (`outlineState`; the design-lead's
 * ruling (c), M2a Task 11: `--link` and `--truth` are too close in luminance to share a lens, 1.91:1): `'comms'`. Picture
 * keeps it: there its hatch already tells the region from the station-known links.
 */
export function measuredRegionState(lens: Lens, comms: boolean): MeasuredRegionState {
  return lens === 'truth' && comms ? 'comms' : 'drawn';
}

/** Whether the measured region and its label are drawn: its layer on, in Picture or Truth, and not under Truth's Comms. */
export function drawsMeasuredRegion(lens: Lens, layers: Pick<SkeinState['layers'], 'interference' | 'comms'>): boolean {
  return layers.interference && lens !== 'view' && measuredRegionState(lens, layers.comms) === 'drawn';
}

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
    // Rebuilt only for another picture: the store keeps one picture object until the worker decodes the next (`carryRadio`).
    const measured = drawsMeasuredRegion(frameCache.lens, s.layers) ? frame?.radio ?? null : null;
    if (measured !== res.radio) {
      const lines = measured ? interferenceSegments(measured.raised, measured.grid, ground, MEASURED_DIAGONAL) : new Float32Array();
      const count = Math.min(lines.length / 6, res.measured.capacity);
      res.measured.positions.set(lines.subarray(0, count * 6));
      res.measured.geometry.instanceCount = count;
      uploadWideLines(res.measured, count);
      res.radio = measured;
      sceneStats.measuredRegionBuilds++;
    }
    const answer = useRadio.getState().truth;
    const truth = s.layers.sources && frameCache.lens === 'truth' && frame && !frame.stats.preview && answer && answer.tick <= frame.tick ? answer : null;
    if (truth !== res.truth) {
      let count = 0;
      for (const source of truth?.jammers ?? []) {
        if (!source.active) continue;
        const lines = interferenceSegments(source.footprint, truth!.grid, ground, SOURCE_FOOTPRINT_DIAGONAL);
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
