import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { Selection } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { view } from './CameraRig';
import { focus } from './focus';
import { type FrameCache, frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { type CommsOut, MAX_COMMS_SEGMENTS, WEAK_DASH_PX, commsSegmentsInto } from './radioLinks';
import { sceneStats } from './sceneStats';
import { type Anchor, stationAnchor } from './Symbols';
import { type WideLineStyle, type WideLines, disposeWideLines, scaleDashes, segmentDistancesInto, showWideLines, uploadWideLines, wideLines } from './wideLines';

/**
 * A true radio link (M2 §9, F41): solid in the evaluator's ink, at the trails' draw order (5): over the error lines (4),
 * under the footprint and the out-of-contact outlines (7), the stalks (8), the custody links (9), the tracks and the symbols.
 */
export const COMMS_STYLE: WideLineStyle = { color: COLORS.truth, widthPx: LINE_PX.radioLink, opacity: 0.9, renderOrder: 5, depthTest: false };

/**
 * The Comms layer's three sets, made once: the solid links and chevrons and the cut links' halves in `COMMS_STYLE`, the weak
 * links in its dotted twin (`WEAK_DASH_PX`, M1.5c Task 12's dynamic dash), and the segment writer's view of their position
 * buffers (`out`), so `commsSegmentsInto` writes straight into what the GPU is sent.
 */
export interface CommsLayers {
  solid: WideLines;
  weak: WideLines;
  broken: WideLines;
  out: CommsOut;
}

/** The three sets at their most segments (`MAX_COMMS_SEGMENTS`), and their counts at none. */
export function commsLayers(): CommsLayers {
  const solid = wideLines(MAX_COMMS_SEGMENTS, COMMS_STYLE);
  const weak = wideLines(MAX_COMMS_SEGMENTS, { ...COMMS_STYLE, dash: WEAK_DASH_PX, dynamicDash: true });
  const broken = wideLines(MAX_COMMS_SEGMENTS, COMMS_STYLE);
  return { solid, weak, broken, out: { solid: solid.positions, weak: weak.positions, broken: broken.positions, counts: { solid: 0, weak: 0, broken: 0 } } };
}

/** Free the three sets' GPU buffers and programs (`disposeWideLines`): on unmount, all together. */
export function disposeCommsLayers(res: CommsLayers): void {
  disposeWideLines(res.solid);
  disposeWideLines(res.weak);
  disposeWideLines(res.broken);
}

/** The drone a selection names, or none (a track, or nothing selected): the end a healthy or cut link must touch to show. */
export const selectedDroneOf = (selection: Selection | null): number | null => (selection?.kind === 'drone' ? selection.id : null);

/**
 * One frame of the Comms layer: while display frame `c` holds true links (Truth with the layer on: `displayFrame`), its
 * segments (`commsSegmentsInto`) for the `selected` drone at `mpp` m per px, written, uploaded and shown on a canvas `width` ×
 * `height` px, the weak set's dots measured along each link and kept their size in px; with none, every set shows none and
 * nothing is computed or sent. `sceneStats.commsSegments` counts what the three sets drew. Reads no store, writes none.
 * Allocates nothing.
 */
export function drawComms(res: CommsLayers, c: FrameCache, station: Anchor, selected: number | null, mpp: number, width: number, height: number): void {
  const k = res.out.counts;
  if (c.radioLinks.length > 0) {
    commsSegmentsInto(res.out, c, station, selected, mpp);
    // The drones move every frame, so the segments drawn are uploaded every frame.
    uploadWideLines(res.solid, k.solid);
    uploadWideLines(res.weak, k.weak);
    uploadWideLines(res.broken, k.broken);
    segmentDistancesInto(res.weak, k.weak);
    scaleDashes(res.weak, mpp);
  } else {
    k.solid = 0;
    k.weak = 0;
    k.broken = 0;
  }
  showWideLines(res.solid, k.solid, width, height);
  showWideLines(res.weak, k.weak, width, height);
  showWideLines(res.broken, k.broken, width, height);
  sceneStats.commsSegments = res.solid.geometry.instanceCount + res.weak.geometry.instanceCount + res.broken.geometry.instanceCount;
}

/**
 * The Comms layer (M2 §9, D25 as F41 refined it; `C`): the true radio links in the Truth lens, weak ones dotted, one-way ones
 * with a chevron toward the end that hears, healthy and cut ones only where they touch the selected drone (`drawComms`). It
 * draws the rows the display frame holds, which `displayFrame` keeps to Truth with the Layers panel's toggle on
 * (`layers.comms`), so it draws nothing in any other lens or with the toggle off. Node 0 is the ground station, at its
 * anchor. Requests no frame, sets no timer and writes no store value.
 */
export function Comms({ session }: { session: SessionInfo }) {
  const res = useMemo(commsLayers, []);
  useEffect(() => () => disposeCommsLayers(res), [res]);
  const station = useMemo(() => stationAnchor(session), [session]);

  useFrame((state) => drawComms(res, frameCache, station, selectedDroneOf(focus.selection), view.mpp, state.size.width, state.size.height));

  return (
    <>
      <primitive object={res.solid.line} />
      <primitive object={res.weak.line} />
      <primitive object={res.broken.line} />
    </>
  );
}
