import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useStore } from '../state/store';
import { DRONE_STRIDE, HEADING_OFFSET, TRACK_STRIDE, alphaAt, interpolateInto, interpolateTracksInto } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { LINE_PX } from './lineWidths';
import { type LinkCounts, linkSegmentsInto } from './linkSegments';
import { COLORS } from './palette';
import { LIFT_M, MAX_TRACKS } from './Tracks';
import { type WideLineStyle, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/** Most links drawn per kind: one per drone. */
export const MAX_LINKS = 128;

/** Custody links in the friendly colour over every map layer; a handing-over custodian's is dimmer. */
export const LINK_STYLES: { custody: WideLineStyle; handover: WideLineStyle } = {
  custody: { color: COLORS.friendly, widthPx: LINE_PX.link, opacity: 0.85, renderOrder: 9, depthTest: false },
  handover: { color: COLORS.friendly, widthPx: LINE_PX.link, opacity: 0.4, renderOrder: 9, depthTest: false },
};

/**
 * Custody links (spec §7.2): a line from each custodian drone to the operator track it holds.
 * While a custodian hands its slot over (make-before-break), its link stays, dimmer, beside the
 * new custodian's.
 */
export function Links({ session }: { session: SessionInfo }) {
  const scratch = useMemo(
    () => ({
      custody: wideLines(MAX_LINKS, LINK_STYLES.custody),
      handover: wideLines(MAX_LINKS, LINK_STYLES.handover),
      drones: new Float32Array(session.drones * DRONE_STRIDE),
      tracks: new Float32Array(MAX_TRACKS * TRACK_STRIDE),
      counts: { custody: 0, handover: 0 } as LinkCounts,
    }),
    [session.drones],
  );
  useEffect(
    () => () => {
      disposeWideLines(scratch.custody);
      disposeWideLines(scratch.handover);
    },
    [scratch],
  );

  useFrame((state) => {
    const { prev, curr, prevAt, currAt } = useStore.getState();
    if (!prev || !curr) return;
    const alpha = alphaAt(performance.now(), prevAt, currAt);
    interpolateInto(scratch.drones, prev.drones, curr.drones, DRONE_STRIDE, HEADING_OFFSET, alpha);
    const trackCount = interpolateTracksInto(scratch.tracks, prev.tracks, curr.tracks, alpha);
    const droneCount = Math.min(session.drones, Math.floor(curr.drones.length / DRONE_STRIDE));
    const c = linkSegmentsInto(
      scratch.custody.positions,
      scratch.handover.positions,
      scratch.counts,
      curr.links,
      scratch.drones,
      droneCount,
      scratch.tracks,
      trackCount,
      LIFT_M,
    );
    // The links move every frame, so their positions are uploaded every frame.
    uploadWideLines(scratch.custody);
    uploadWideLines(scratch.handover);
    const { width, height } = state.size;
    showWideLines(scratch.custody, c.custody, width, height);
    showWideLines(scratch.handover, c.handover, width, height);
  });

  return (
    <>
      <primitive object={scratch.custody.line} />
      <primitive object={scratch.handover.line} />
    </>
  );
}
