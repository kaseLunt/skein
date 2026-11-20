import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { Selection } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { tierOf } from '../ui/labels';
import { marks } from './marks';
import { radioBadgeGroups } from './radio';
import { useStore } from '../state/store';
import { view } from './CameraRig';
import { focus } from './focus';
import { type FrameCache, frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { COLORS, DIM } from './palette';
import { type CommsOut, MAX_COMMS_SEGMENTS, WEAK_DASH_PX, commsSegmentsInto, newHealthyEnds } from './radioLinks';
import { sceneStats } from './sceneStats';
import { type Anchor, stationAnchor } from './Symbols';
import { type WideLineStyle, type WideLines, disposeWideLines, scaleDashes, segmentDistancesInto, showWideLines, uploadWideLines, wideLines } from './wideLines';

/**
 * A true radio link (M2 §9, F41): solid in the evaluator's ink, opaque (the design batch's ruling (c): at 0.9 a link read
 * 2.96:1 on lit terrain, under design §4.1's 3:1; at 1, 3.28:1), at the trails' draw order (5): over the error lines (4),
 * under the footprint and the out-of-contact outlines (7), the stalks (8), the custody links (9), the tracks and the symbols.
 */
export const COMMS_STYLE: WideLineStyle = { color: COLORS.truth, widthPx: LINE_PX.radioLink, opacity: 1, renderOrder: 5, depthTest: false };

/**
 * The Comms layer's sets, made once: the solid links and chevrons and the cut links' halves in `COMMS_STYLE`, the weak
 * links in its dotted twin (`WEAK_DASH_PX`, M1.5c Task 12's dynamic dash), the solid and weak links a selection does not
 * touch in their dim twins (at `DIM`, design batch Q13, as `TruthLens` splits its full and dim sets), and the segment
 * writer's view of their position buffers (`out`), so `commsSegmentsInto` writes straight into what the GPU is sent.
 */
const COMMS_SETS = ['solid', 'weak', 'broken', 'solidDim', 'weakDim', 'bridge', 'bridgeWeak', 'bridgeDim', 'bridgeWeakDim'] as const;

export interface CommsLayers {
  solid: WideLines;
  weak: WideLines;
  broken: WideLines;
  solidDim: WideLines;
  weakDim: WideLines;
  bridge: WideLines;
  bridgeWeak: WideLines;
  bridgeDim: WideLines;
  bridgeWeakDim: WideLines;
  out: CommsOut;
}

/** The sets at their most segments (`MAX_COMMS_SEGMENTS`), and their counts at none. */
export function commsLayers(): CommsLayers {
  const dim: WideLineStyle = { ...COMMS_STYLE, opacity: COMMS_STYLE.opacity * DIM };
  const dotted = { dash: WEAK_DASH_PX, dynamicDash: true };
  const solid = wideLines(MAX_COMMS_SEGMENTS, COMMS_STYLE);
  const weak = wideLines(MAX_COMMS_SEGMENTS, { ...COMMS_STYLE, ...dotted });
  const broken = wideLines(MAX_COMMS_SEGMENTS, COMMS_STYLE);
  const solidDim = wideLines(MAX_COMMS_SEGMENTS, dim);
  const weakDim = wideLines(MAX_COMMS_SEGMENTS, { ...dim, ...dotted });
  const bridge = wideLines(MAX_COMMS_SEGMENTS, { ...COMMS_STYLE, widthPx: LINE_PX.radioBridge });
  const bridgeWeak = wideLines(MAX_COMMS_SEGMENTS, { ...COMMS_STYLE, ...dotted, widthPx: LINE_PX.radioBridge });
  const bridgeDim = wideLines(MAX_COMMS_SEGMENTS, { ...dim, widthPx: LINE_PX.radioBridge });
  const bridgeWeakDim = wideLines(MAX_COMMS_SEGMENTS, { ...dim, ...dotted, widthPx: LINE_PX.radioBridge });
  const out: CommsOut = {
    solid: solid.positions,
    weak: weak.positions,
    broken: broken.positions,
    solidDim: solidDim.positions,
    weakDim: weakDim.positions,
    bridge: bridge.positions, bridgeWeak: bridgeWeak.positions, bridgeDim: bridgeDim.positions, bridgeWeakDim: bridgeWeakDim.positions,
    counts: { solid: 0, weak: 0, broken: 0, solidDim: 0, weakDim: 0, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 },
    dimLinks: 0,
    cut: 0,
    healthy: newHealthyEnds(),
  };
  return { solid, weak, broken, solidDim, weakDim, bridge, bridgeWeak, bridgeDim, bridgeWeakDim, out };
}

/** Free all sets' GPU buffers and programs (`disposeWideLines`): on unmount, all together. */
export function disposeCommsLayers(res: CommsLayers): void {
  disposeWideLines(res.solid);
  disposeWideLines(res.weak);
  disposeWideLines(res.broken);
  disposeWideLines(res.solidDim);
  disposeWideLines(res.weakDim);
  disposeWideLines(res.bridge);
  disposeWideLines(res.bridgeWeak);
  disposeWideLines(res.bridgeDim);
  disposeWideLines(res.bridgeWeakDim);
}

/** The drone a selection names, or none (a track, or nothing selected): the end a healthy or cut link must touch to show. */
export const selectedDroneOf = (selection: Selection | null): number | null => (selection?.kind === 'drone' ? selection.id : null);

/**
 * Whether the frame step computes the far tier's count badges (`radioBadgeGroups`), which only the links read: while
 * display frame `c` holds links to draw (the Comms layer on, outside View as) and at the far tier at `mpp` m per px. The
 * layer's frame loop runs every frame, its toggle off included, so otherwise it would group the drones for nothing.
 */
export function drawsBadges(c: Pick<FrameCache, 'radioLinks'>, mpp: number): boolean {
  return c.radioLinks.length > 0 && tierOf(mpp) === 'far';
}

/**
 * One frame of the Comms layer for `selection` (`drawComms`): the drone it names, if any, is the end the links must touch to
 * show, and any selection, a track's included, which no link touches, dims the links that do not touch it (design batch Q13;
 * Task 12b review m-2). The layer's frame step.
 */
export function drawCommsFor(res: CommsLayers, c: FrameCache, station: Anchor, selection: Selection | null, mpp: number, width: number, height: number, badges: ReadonlyMap<number, number> | null = null): void {
  drawComms(res, c, station, selectedDroneOf(selection), mpp, width, height, selection !== null, badges);
}

/**
 * One frame of the Comms layer: while display frame `c` holds true links (Truth with the layer on: `displayFrame`), its
 * segments (`commsSegmentsInto`) for the `selected` drone at `mpp` m per px, with anything selected (`focused`) dimming what
 * does not touch that drone, written, uploaded and shown on a canvas `width` × `height` px, each dotted set's dots measured
 * along each link and kept their size in px; with none, every set shows none and nothing is computed or sent.
 * `sceneStats.commsSegments` counts what every set drew, `sceneStats.commsBroken` the broken set's alone (the cut
 * links' halves, drawn only at the selection: Task 13 review I-1), `sceneStats.commsDimLinks` the links the dim twins
 * drew, each once (Task 16), and `sceneStats.commsCut` the segments the sets' buffers refused (the final review's F-8).
 * Reads no store, writes none. Allocates nothing.
 */
export function drawComms(res: CommsLayers, c: FrameCache, station: Anchor, selected: number | null, mpp: number, width: number, height: number, focused = selected !== null, badges: ReadonlyMap<number, number> | null = null): void {
  const k = res.out.counts;
  if (c.radioLinks.length > 0) commsSegmentsInto(res.out, c, station, selected, mpp, focused, badges);
  else {
    for (const key of COMMS_SETS) k[key] = 0;
    res.out.dimLinks = 0; res.out.cut = 0;
  }
  let total = 0;
  for (const key of COMMS_SETS) {
    const layer = res[key];
    layer.material.color.set(c.radioSource === 'truth' ? COLORS.truth : COLORS.link);
    if (k[key] > 0) {
      uploadWideLines(layer, k[key]);
      if (key === 'weak' || key === 'weakDim' || key === 'bridgeWeak' || key === 'bridgeWeakDim') { segmentDistancesInto(layer, k[key]); scaleDashes(layer, mpp); }
    }
    showWideLines(layer, k[key], width, height);
    total += layer.geometry.instanceCount;
  }
  sceneStats.commsSegments = total;
  sceneStats.commsBroken = res.broken.geometry.instanceCount;
  sceneStats.commsDimLinks = res.out.dimLinks;
  sceneStats.commsCut = res.out.cut;
}

/**
 * The Comms layer (M2 §9, D25 as F41 refined it and the owner ruled; `C`): the true radio links in the Truth lens, one-way
 * ones with a chevron toward the end that hears, weak ones dotted and drawn whole where a drone hangs by one, healthy and cut
 * ones only where they touch the selected drone, and with a selection what does not touch it dimmed (`drawComms`). It
 * draws the display frame's source alone: true links in Truth, station-known links in Picture. The source chooses
 * both ink and endpoints, and `layers.comms` gates both. Bridges use their 3 px sets, independently of weakness. Node 0 is the ground station, at its
 * anchor. Requests no frame, sets no timer and writes no store value.
 */
export function Comms({ session }: { session: SessionInfo }) {
  const res = useMemo(commsLayers, []);
  useEffect(() => () => disposeCommsLayers(res), [res]);
  const station = useMemo(() => stationAnchor(session), [session]);

  useFrame((state) => {
    const badges = drawsBadges(frameCache, view.mpp) ? radioBadgeGroups(marks, state.size.width, state.size.height, selectedDroneOf(focus.selection), useStore.getState().named?.drones ?? []) : null;
    drawCommsFor(res, frameCache, station, focus.selection, view.mpp, state.size.width, state.size.height, badges);
  });

  return <group>{COMMS_SETS.map((key) => <primitive key={key} object={res[key].line}/>)}</group>;
}
