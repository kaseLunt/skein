import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useStore } from '../state/store';
import { focus, linkRelated } from './focus';
import { frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { type LinkCounts, type LinkFilter, linkSegmentsInto } from './linkSegments';
import { COLORS, DIM } from './palette';
import { sceneStats } from './sceneStats';
import { LIFT_M } from './Tracks';
import { type WideLineStyle, type WideLines, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/** Most links drawn per kind: one per drone. */
export const MAX_LINKS = 128;

/** Custody links in the friendly colour over every map layer; a handing-over custodian's is dimmer. */
export const LINK_STYLES: { custody: WideLineStyle; handover: WideLineStyle } = {
  custody: { color: COLORS.friendly, widthPx: LINE_PX.link, opacity: 0.85, renderOrder: 9, depthTest: false },
  handover: { color: COLORS.friendly, widthPx: LINE_PX.link, opacity: 0.4, renderOrder: 9, depthTest: false },
};

/** A style drawn at `DIM` of its opacity: a link the selection does not relate to. Each link is one segment, so translucent is safe. */
const dimmed = (style: WideLineStyle): WideLineStyle => ({ ...style, opacity: style.opacity * DIM });

/** Links the selection relates to (every link with nothing selected), and the rest. Read `focus`, set each frame. */
const RELATED: LinkFilter = (drone, origin, seq) => linkRelated(focus, drone, origin, seq);
const UNRELATED: LinkFilter = (drone, origin, seq) => !linkRelated(focus, drone, origin, seq);

/** One set of custody and handover lines, drawn from the links `keep` accepts. */
interface LinkSet {
  custody: WideLines;
  handover: WideLines;
  counts: LinkCounts;
  keep: LinkFilter;
}

function linkSet(custody: WideLineStyle, handover: WideLineStyle, keep: LinkFilter): LinkSet {
  return { custody: wideLines(MAX_LINKS, custody), handover: wideLines(MAX_LINKS, handover), counts: { custody: 0, handover: 0 }, keep };
}

/**
 * Custody links (spec §7.2): a line from each custodian drone, where the ground station's fleet
 * picture puts it (so the link meets the drone's symbol), to the operator track it holds; under View
 * as, from the viewed drone where its own navigation puts it to its own track, for each claim of
 * its own it knows. While a custodian hands its slot over (make-before-break), its link stays,
 * dimmer, beside the new custodian's. With a selection, links it does not relate to are drawn at
 * `DIM` with the rest (spec §9 rule 6). In the Picture and Truth lenses the links are the station's
 * (`Sim::custody_holders`: the drones it hears, by their last heartbeat); under View as, the claims
 * the viewed drone knows, from its own query. Reads
 * the display frame (`frameCache`) in place: nothing is copied or allocated per frame. Drawn while the Layers panel's
 * toggle is on (`layers.links`, C13), read in the frame loop: off, nothing is computed, sent or drawn.
 */
export function Links() {
  const sets = useMemo(
    () => [linkSet(LINK_STYLES.custody, LINK_STYLES.handover, RELATED), linkSet(dimmed(LINK_STYLES.custody), dimmed(LINK_STYLES.handover), UNRELATED)],
    [],
  );
  useEffect(
    () => () => {
      for (const s of sets) {
        disposeWideLines(s.custody);
        disposeWideLines(s.handover);
      }
    },
    [sets],
  );

  useFrame((state) => {
    const c = frameCache;
    const { width, height } = state.size;
    const on = useStore.getState().layers.links;
    let drawn = 0;
    for (let k = 0; k < sets.length; k++) {
      const s = sets[k];
      if (on) {
        linkSegmentsInto(s.custody.positions, s.handover.positions, s.counts, c.links, c.fleet, c.fleetCount, c.tracks, c.trackCount, LIFT_M, s.keep);
        // The links move every frame, so the segments drawn are uploaded every frame.
        uploadWideLines(s.custody, s.counts.custody);
        uploadWideLines(s.handover, s.counts.handover);
      } else {
        s.counts.custody = 0;
        s.counts.handover = 0;
      }
      showWideLines(s.custody, s.counts.custody, width, height);
      showWideLines(s.handover, s.counts.handover, width, height);
      drawn += s.custody.geometry.instanceCount + s.handover.geometry.instanceCount;
    }
    sceneStats.linkSegments = drawn;
  });

  return (
    <>
      {sets.map((s, k) => (
        <group key={k}>
          <primitive object={s.custody.line} />
          <primitive object={s.handover.line} />
        </group>
      ))}
    </>
  );
}
