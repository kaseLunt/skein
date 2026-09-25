import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { useStore } from '../state/store';
import { DRONE_STRIDE, HEADING_OFFSET, TRACK_STRIDE, alphaAt, interpolateInto, interpolateTracksInto } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { type LinkCounts, linkSegmentsInto } from './linkSegments';
import { COLORS } from './palette';

/** Most links drawn per kind: one per drone. */
export const MAX_LINKS = 128;
/** Screen-space width, px: at least 1.5 px so links survive video (spec §9 rule 9). */
const LINK_WIDTH_PX = 2;
/** Links end this far above the terrain under the track, like the track overlays, m. */
const LIFT_M = 6;

interface Segments {
  line: LineSegments2;
  positions: Float32Array;
  geometry: LineSegmentsGeometry;
  material: LineMaterial;
}

function segments(opacity: number): Segments {
  const positions = new Float32Array(MAX_LINKS * 6);
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(positions);
  const material = new LineMaterial({
    color: COLORS.friendly,
    linewidth: LINK_WIDTH_PX,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
  });
  const line = new LineSegments2(geometry, material);
  line.frustumCulled = false;
  line.renderOrder = 9;
  return { line, positions, geometry, material };
}

function show(s: Segments, count: number, width: number, height: number): void {
  s.geometry.instanceCount = count;
  const start = s.geometry.getAttribute('instanceStart') as unknown as { data: { needsUpdate: boolean } };
  start.data.needsUpdate = true;
  s.material.resolution.set(width, height);
}

/**
 * Custody links (spec §7.2): a line from each custodian drone to the operator track it holds.
 * While a custodian hands its slot over (make-before-break), its link stays, dimmer, beside the
 * new custodian's.
 */
export function Links({ session }: { session: SessionInfo }) {
  const scratch = useMemo(
    () => ({
      custody: segments(0.85),
      handover: segments(0.4),
      drones: new Float32Array(session.drones * DRONE_STRIDE),
      tracks: new Float32Array(256 * TRACK_STRIDE),
      counts: { custody: 0, handover: 0 } as LinkCounts,
    }),
    [session.drones],
  );
  useEffect(
    () => () => {
      for (const s of [scratch.custody, scratch.handover]) {
        s.geometry.dispose();
        s.material.dispose();
      }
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
    const { width, height } = state.size;
    show(scratch.custody, c.custody, width, height);
    show(scratch.handover, c.handover, width, height);
  });

  return (
    <>
      <primitive object={scratch.custody.line} />
      <primitive object={scratch.handover.line} />
    </>
  );
}
