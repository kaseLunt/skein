import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { type LinkCounts, linkSegmentsInto } from './linkSegments';
import { COLORS } from './palette';
import { LIFT_M } from './Tracks';
import { type WideLineStyle, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/** Most links drawn per kind: one per drone. */
export const MAX_LINKS = 128;

/** Custody links in the friendly colour over every map layer; a handing-over custodian's is dimmer. */
export const LINK_STYLES: { custody: WideLineStyle; handover: WideLineStyle } = {
  custody: { color: COLORS.friendly, widthPx: LINE_PX.link, opacity: 0.85, renderOrder: 9, depthTest: false },
  handover: { color: COLORS.friendly, widthPx: LINE_PX.link, opacity: 0.4, renderOrder: 9, depthTest: false },
};

/**
 * Custody links (spec §7.2): a line from each custodian drone, where the ground station's fleet
 * picture puts it (so the link meets the drone's symbol), to the operator track it holds. While a
 * custodian hands its slot over (make-before-break), its link stays, dimmer, beside the new
 * custodian's. Reads the display frame (`frameCache`).
 */
export function Links() {
  const scratch = useMemo(
    () => ({
      custody: wideLines(MAX_LINKS, LINK_STYLES.custody),
      handover: wideLines(MAX_LINKS, LINK_STYLES.handover),
      counts: { custody: 0, handover: 0 } as LinkCounts,
    }),
    [],
  );
  useEffect(
    () => () => {
      disposeWideLines(scratch.custody);
      disposeWideLines(scratch.handover);
    },
    [scratch],
  );

  useFrame((state) => {
    const c = frameCache;
    const n = linkSegmentsInto(
      scratch.custody.positions,
      scratch.handover.positions,
      scratch.counts,
      c.links,
      c.fleet,
      c.fleetCount,
      c.tracks,
      c.trackCount,
      LIFT_M,
    );
    // The links move every frame, so the segments drawn are uploaded every frame.
    uploadWideLines(scratch.custody, n.custody);
    uploadWideLines(scratch.handover, n.handover);
    const { width, height } = state.size;
    showWideLines(scratch.custody, n.custody, width, height);
    showWideLines(scratch.handover, n.handover, width, height);
  });

  return (
    <>
      <primitive object={scratch.custody.line} />
      <primitive object={scratch.handover.line} />
    </>
  );
}
