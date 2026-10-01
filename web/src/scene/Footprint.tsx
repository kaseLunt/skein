import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { usableInfo } from '../state/queryRule';
import { useStore } from '../state/store';
import type { DroneInfo, SessionInfo } from '../transport/types';
import { drapedLoop } from './areaLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { sameAnswer } from './pace';
import { COLORS, premixed } from './palette';
import { cellCenter, fieldOfRegardM } from './searchGrid';
import { disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/** Most footprint cells drawn: a 1,500 m field of regard holds about 710 cells of 100 m. */
const MAX_CELLS = 1024;
const RING_POINTS = 96;
const LIFT_M = 4;
/** The shaded cells: a faint friendly fill, each a little smaller than its cell so the grid reads. */
const CELL_ALPHA = 0.12;
const CELL_FILL = 0.92;
/** The ring is joined from short pieces, so it draws opaque in the friendly colour premixed at this opacity (see `premixed`). */
const RING_ALPHA = 0.6;

/**
 * The selected drone's sensor footprint (spec §7.2), in two honest layers: the field of regard, a
 * ring where the depression and range limits meet flat ground at its height above the ground, and
 * the grid cells its sensor could observe a vehicle in now, with terrain line of sight (`footprint`
 * from the drone query, 2 Hz). Nothing inside the ring is shaded unless it is seen. The grid and
 * the sensor limits are the ones the engine resolved (`session.search`, `session.sensor`). Not
 * under the View-as lens, whose stage draws the `view` query alone: there the drone's coverage wash
 * shows what it knows was observed.
 */
export function Footprint({ session }: { session: SessionInfo }) {
  const cells = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  // The query only with a frame at or after the tick it answers for (`usableInfo`, `answersFor`),
  // and a seek drops it: the footprint waits for the query asked again rather than trail the
  // drone's old position.
  const info = useStore((s) =>
    s.lens !== 'view' && s.selection?.kind === 'drone' && s.showFootprint && s.droneInfo?.id === s.selection.id ? usableInfo(s.droneInfo, s.curr) : null,
  );
  const res = useMemo(
    () => ({
      quad: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      material: new THREE.MeshBasicMaterial({ color: COLORS.friendly, transparent: true, opacity: CELL_ALPHA, depthTest: false, depthWrite: false }),
      ring: wideLines(RING_POINTS, {
        color: premixed('friendly', RING_ALPHA, 'background'),
        widthPx: LINE_PX.footprint,
        opacity: 1,
        renderOrder: 7,
        depthTest: false,
      }),
      obj: new THREE.Object3D(),
      segments: 0,
      /** The answer drawn, and for which session (undefined: none yet). */
      drawn: undefined as DroneInfo | null | undefined,
      drawnFor: null as SessionInfo | null,
    }),
    [],
  );
  useEffect(
    () => () => {
      res.quad.dispose();
      res.material.dispose();
      disposeWideLines(res.ring);
    },
    [res],
  );

  // Rebuilt when a query lands (2 Hz) or the footprint is hidden, never per frame, and drawn at once: the canvas renders
  // on demand (Task 8b). An answer again for the same drone and tick, as the paused poller's are, shows what is drawn, so
  // nothing is rebuilt and no frame is asked for (`sameAnswer`).
  useEffect(() => {
    const mesh = cells.current;
    if (!mesh || (sameAnswer(info, res.drawn) && res.drawnFor === session)) return;
    res.drawn = info;
    res.drawnFor = session;
    const { header, heights } = session.terrain;
    const grid = session.search;
    const list = info?.footprint ?? [];
    const n = Math.min(list.length, MAX_CELLS);
    for (let i = 0; i < n; i++) {
      const c = cellCenter(list[i], grid);
      res.obj.position.set(c.e, heightAt(header, heights, c.e, c.n) + LIFT_M, -c.n);
      res.obj.scale.set(grid.cell_m * CELL_FILL, 1, grid.cell_m * CELL_FILL);
      res.obj.updateMatrix();
      mesh.setMatrixAt(i, res.obj.matrix);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    res.segments = 0;
    const radius = info ? fieldOfRegardM(session.sensor, info.agl) : 0;
    if (info && radius > 0) {
      const ring = Array.from({ length: RING_POINTS }, (_, k) => {
        const a = (2 * Math.PI * k) / RING_POINTS;
        return { e: info.pos.e + radius * Math.cos(a), n: info.pos.n + radius * Math.sin(a) };
      });
      const segs = drapedLoop(ring, Infinity, LIFT_M, (e, n) => heightAt(header, heights, e, n));
      res.segments = Math.min(RING_POINTS, segs.length / 6);
      res.ring.positions.set(segs.subarray(0, res.segments * 6));
      uploadWideLines(res.ring, res.segments);
    }
    invalidate();
  }, [info, res, session, invalidate]);

  useFrame((state) => showWideLines(res.ring, res.segments, state.size.width, state.size.height));

  return (
    <>
      <instancedMesh ref={cells} args={[res.quad, res.material, MAX_CELLS]} count={0} frustumCulled={false} renderOrder={6} />
      <primitive object={res.ring.line} />
    </>
  );
}
