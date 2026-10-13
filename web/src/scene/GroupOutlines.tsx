import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { type SkeinState, type ViewMode, useStore } from '../state/store';
import { view } from './CameraRig';
import { type Focus, focus } from './focus';
import { type FrameCache, MAX_DRONES, frameCache } from './frameCache';
import { MEMBER_SEGMENTS, type OutlineCounts, type OutlineScratch, type OutlineView, newOutlineScratch, outlinesInto } from './groupOutlineGeometry';
import { LINE_PX } from './lineWidths';
import { COLORS, DIM } from './palette';
import { sceneStats } from './sceneStats';
import { type WideLineStyle, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/**
 * Most outline segments drawn per set: a lone member's 26 (`MEMBER_SEGMENTS`) for every drone the frame can hold, 13,312,
 * so every drone standing alone fits (positions only, 24 B a segment: some 320 KB a set; each frame uploads only what it
 * drew). A frame past it is cut at the buffer's end, and the segments refused are counted (`sceneStats.outlineCut`).
 */
export const MAX_OUTLINE_SEGMENTS = MEMBER_SEGMENTS * MAX_DRONES;

/**
 * An out-of-contact group's outline (U4): solid, in the neutral link ink, at the footprint's draw order (7): over the error
 * lines (4) and the trails (5), under the stalks (8), the custody links (9), the tracks (10–12) and the symbols (20).
 */
export const OUTLINE_STYLE: WideLineStyle = { color: COLORS.link, widthPx: LINE_PX.groupOutline, opacity: 0.9, renderOrder: 7, depthTest: false };

/**
 * One frame's outline segments: `outlinesInto`'s, but none computed or written
 * - in perspective (`v.mode`: 3D and every switch between the modes), where the discs, laid flat at the group's mean height
 *   at the focus's scale, would cross members' frames and leave their badges outside (the controller's ruling on M2a Task 13
 *   review I-2, against design batch Q4's "no outline crosses a member's frame or badge"); screen-space outlines are the
 *   roadmap's;
 * - or where the frame was filled for Truth (`c.lens`) while the Comms layer is on (`layers.comms`), where the outlines give
 *   way to the true links (the design-lead's ruling (c), M2a Task 11: a hull edge leaving the stage read as a link, and the
 *   two neutral inks, `--link` and `--truth`, are too close in luminance to share a lens; design §6, F41).
 * Either way the groups, their `n OUT · LAST m:ss` labels, the badges and the lists stay as they are. Allocates nothing.
 */
export function shownOutlinesInto(
  full: Float32Array,
  dim: Float32Array,
  counts: OutlineCounts,
  c: FrameCache,
  f: Focus,
  v: OutlineView & { mode: ViewMode },
  s: OutlineScratch,
  layers: SkeinState['layers'],
): OutlineCounts {
  if (v.mode !== 'map' || (c.lens === 'truth' && layers.comms)) {
    counts.full = 0;
    counts.dim = 0;
    counts.cut = 0;
    return counts;
  }
  return outlinesInto(full, dim, counts, c, f, v, s);
}

/**
 * The out-of-contact groups' outlines (M2 §9, U4; X1): each display group of silent drones the display frame holds
 * (`collectGroups`, gathered by `displayFrame` before any layer draws) outlined by the union of discs of radius
 * `OUTLINE_PAD_PX` on screen about its members' positions and their no-contact badges, at their mean height, at the
 * view's scale and turn (`view`): one blob round a compact group, beads round a scattered one, never the ground between
 * them. With a selection, a group none of whose drones relates to it is drawn at `DIM` with the rest (spec §9 rule 6;
 * `outlinesInto`).
 * Under View as no row is silent, so none is drawn; in perspective (3D and the switches, the camera rig's `view.mode`), and
 * in Truth with the Comms layer on (read from the store in the frame loop), none either (`shownOutlinesInto`). Its `4 OUT` labels are the symbol layer's anchors (`writeSymbols`) and the label
 * layer's. What both sets drew is `sceneStats.outlineSegments`, and what their buffers refused `sceneStats.outlineCut`.
 * Reads the display frame in place; requests no frame, sets no timer and writes no store value. Allocates nothing per frame.
 */
export function GroupOutlines() {
  const res = useMemo(
    () => ({
      full: wideLines(MAX_OUTLINE_SEGMENTS, OUTLINE_STYLE),
      dim: wideLines(MAX_OUTLINE_SEGMENTS, { ...OUTLINE_STYLE, opacity: OUTLINE_STYLE.opacity * DIM }),
      counts: { full: 0, dim: 0, cut: 0 } as OutlineCounts,
      scratch: newOutlineScratch(MAX_DRONES),
    }),
    [],
  );
  useEffect(
    () => () => {
      disposeWideLines(res.full);
      disposeWideLines(res.dim);
    },
    [res],
  );

  useFrame((state) => {
    const layers = useStore.getState().layers;
    const n = shownOutlinesInto(res.full.positions, res.dim.positions, res.counts, frameCache, focus, view, res.scratch, layers);
    // The outlines follow the drones and the scale, so the segments drawn are uploaded every frame (none while gated).
    uploadWideLines(res.full, n.full);
    uploadWideLines(res.dim, n.dim);
    showWideLines(res.full, n.full, state.size.width, state.size.height);
    showWideLines(res.dim, n.dim, state.size.width, state.size.height);
    sceneStats.outlineSegments = res.full.geometry.instanceCount + res.dim.geometry.instanceCount;
    sceneStats.outlineCut = n.cut;
  });

  return (
    <>
      <primitive object={res.full.line} />
      <primitive object={res.dim.line} />
    </>
  );
}
