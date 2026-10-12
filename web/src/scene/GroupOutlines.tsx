import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { view } from './CameraRig';
import { focus } from './focus';
import { MAX_DRONES, frameCache } from './frameCache';
import { OUTLINE_PAD_PX, type OutlineCounts, newOutlineScratch, outlinesInto } from './groupOutlineGeometry';
import { LINE_PX } from './lineWidths';
import { COLORS, DIM } from './palette';
import { type WideLineStyle, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/** Most outline segments drawn per set: every group's hull and rounded corners. */
const MAX_OUTLINE_SEGMENTS = 4096;

/**
 * An out-of-contact group's outline (U4): solid, in the neutral link ink, at the footprint's draw order (7): over the error
 * lines (4) and the trails (5), under the stalks (8), the custody links (9), the tracks (10–12) and the symbols (20).
 */
export const OUTLINE_STYLE: WideLineStyle = { color: COLORS.link, widthPx: LINE_PX.groupOutline, opacity: 0.9, renderOrder: 7, depthTest: false };

/**
 * The out-of-contact groups' outlines (M2 §9, U4): each display group of silent drones the display frame holds
 * (`collectGroups`, gathered by `displayFrame` before any layer draws) ringed by the rounded convex hull of its members'
 * positions, `OUTLINE_PAD_PX` out on screen, at their mean height; a one-drone group is a ring. With a selection, a group
 * none of whose drones relates to it is drawn at `DIM` with the rest (spec §9 rule 6; `outlinesInto`). Under View as no
 * row is silent, so none is drawn. Its `4 OUT` labels are the symbol layer's anchors (`writeSymbols`) and the label
 * layer's. Reads the display frame in place; requests no frame, sets no timer and writes no store value. Allocates nothing
 * per frame.
 */
export function GroupOutlines() {
  const res = useMemo(
    () => ({
      full: wideLines(MAX_OUTLINE_SEGMENTS, OUTLINE_STYLE),
      dim: wideLines(MAX_OUTLINE_SEGMENTS, { ...OUTLINE_STYLE, opacity: OUTLINE_STYLE.opacity * DIM }),
      counts: { full: 0, dim: 0 } as OutlineCounts,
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
    const n = outlinesInto(res.full.positions, res.dim.positions, res.counts, frameCache, focus, OUTLINE_PAD_PX * view.mpp, res.scratch);
    // The outlines follow the drones and the scale, so the segments drawn are uploaded every frame.
    uploadWideLines(res.full, n.full);
    uploadWideLines(res.dim, n.dim);
    showWideLines(res.full, n.full, state.size.width, state.size.height);
    showWideLines(res.dim, n.dim, state.size.width, state.size.height);
  });

  return (
    <>
      <primitive object={res.full.line} />
      <primitive object={res.dim.line} />
    </>
  );
}
