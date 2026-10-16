import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { answersFor, usableInfo } from '../state/queryRule';
import { type Lens, type SkeinState, useStore } from '../state/store';
import type { DroneInfo, SessionInfo, StationDroneInfo, TerrainHeader } from '../transport/types';
import { drapedLoop } from './areaLines';
import { lensContact } from './contact';
import { heightAt } from './coords';
import { drapeLoopsInto, newOutlineInputs, outlineDue, smoothOutline } from './footprintOutline';
import { frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { sameAnswer } from './pace';
import { COLORS, FOOTPRINT_FILL_ALPHA, premixed } from './palette';
import { sceneStats } from './sceneStats';
import { cellCenter, fieldOfRegardM } from './searchGrid';
import { type WideLineStyle, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/** Most footprint cells drawn: a 1,500 m field of regard holds about 710 cells of 100 m. */
const MAX_CELLS = 1024;
/**
 * Most outline segments drawn. Valley Watch's largest outline, over 20,500 footprints (seeds 1–5, every drone, sampled
 * through the run), is 1,656 segments (M1.5b Task 9's report). A loop past it is left out whole and counted
 * (`sceneStats.footprintClipped`, L15).
 */
const MAX_OUTLINE_SEGMENTS = 4096;
const RING_POINTS = 96;
const LIFT_M = 4;
/** The outline in the selection's white at this opacity, premixed: a line joined from short pieces draws opaque (`premixed`). */
export const FOOTPRINT_OUTLINE_ALPHA = 0.6;
/** The field of regard's ring, solid at this opacity: told apart from the outline by its fainter ink (L15; M1.5d's review may retune it). */
export const FOOTPRINT_RING_ALPHA = 0.4;
/**
 * The outline and the ring: solid (no dash: a line that is drawn is present), opaque in their premixed inks, over the cells
 * (6) and the trails (5), under the stalks (8), the links (9) and the ellipses (L15). The outline is added after the ring,
 * so it draws over it where they cross. Each ink is mixed over the lit terrain, the ground the lines are drawn on (D11), not
 * the background: as written, on the lit terrain the outline at 60 % reads 4.85:1 and the ring at 40 % 3.09:1 (WCAG
 * 1.4.11's 3:1), 1.57:1 apart, so the ring stays the fainter of the two (L15; `readability.test.ts`). Over the
 * footprint's own fill, where the cells seen reach past the ring, the ring reads 2.43:1 (recorded, not gated). Mixed over
 * the background the ring read 2.03:1 on the terrain.
 */
export const FOOTPRINT_STYLES: { outline: WideLineStyle; ring: WideLineStyle } = {
  outline: { color: premixed('selection', FOOTPRINT_OUTLINE_ALPHA, 'terrainLit'), widthPx: LINE_PX.footprint, opacity: 1, renderOrder: 7, depthTest: false },
  ring: { color: premixed('selection', FOOTPRINT_RING_ALPHA, 'terrainLit'), widthPx: LINE_PX.footprint, opacity: 1, renderOrder: 7, depthTest: false },
};
const NO_CELLS: readonly number[] = [];

/** What the footprint reads of the store. */
export type FootprintState = Pick<SkeinState, 'lens' | 'selection' | 'showFootprint' | 'droneInfo' | 'stationInfo' | 'curr'>;

/** The record a footprint is drawn from: a heard drone's own query, or a silent drone's station record (D12). */
export type FootprintAnswer = DroneInfo | StationDroneInfo;

/** Whether an answer is the station's record of a silent drone (it carries the station's position for it). */
export const isStationRecord = (a: FootprintAnswer): a is StationDroneInfo => 'picture_pos' in a;

/**
 * Whether a frame filled for `lens` shows the footprint: the operator's lenses do; View as does not, whose stage draws the
 * viewed drone's own knowledge alone, its coverage wash among it (spec §7.3).
 */
export function drawsFootprint(lens: Lens): boolean {
  return lens !== 'view';
}

/**
 * The record the footprint draws (design §4.6 F19; M2 §9, §10, D12), in Picture and Truth, while the footprint is shown and
 * a drone is selected: a heard drone's live query (the named exception, while heard; `usableInfo`), a silent drone's
 * station record with a frame at or after the tick it answers for (`answersFor`), and nothing for a drone the station
 * never heard (OD28: no position). Each only with a frame at or after the tick it answers for (a seek drops it), so the
 * footprint waits for the query asked again rather than trail the drone's old position. Under View as none. Null for none.
 * It returns the store's own record, never a new object, so `useStore(footprintAnswer)` sees one identity per answer.
 */
export function footprintAnswer(s: FootprintState): FootprintAnswer | null {
  const sel = s.selection;
  if (!drawsFootprint(s.lens) || sel?.kind !== 'drone' || !s.showFootprint || !s.curr) return null;
  const contact = lensContact(s.lens, s.curr.contact, sel.id);
  if (contact === 'heard') return s.droneInfo?.id === sel.id ? usableInfo(s.droneInfo, s.curr) : null;
  if (contact === 'silent') return s.stationInfo?.id === sel.id && answersFor(s.stationInfo.tick, s.curr) ? s.stationInfo : null;
  return null;
}

/**
 * Where the field of regard stands and from how high: a heard drone at its own position and height above the ground; a
 * silent one where the station holds it (`picture_pos`), its height over the tile there. Pure.
 */
export function footprintCenter(a: FootprintAnswer, terrain: { header: TerrainHeader; heights: Uint16Array }): { e: number; n: number; agl: number } {
  if (!isStationRecord(a)) return { e: a.pos.e, n: a.pos.n, agl: a.agl };
  const p = a.picture_pos;
  return { e: p.e, n: p.n, agl: p.u - heightAt(terrain.header, terrain.heights, p.e, p.n) };
}

/**
 * Whether the footprint drawn (`drawn`, for session `drawnFor`; undefined before the first) already shows answer `info` in
 * `session`, so nothing is rebuilt and no frame is asked for: an answer again for the same drone and tick (`sameAnswer`), as
 * the paused pollers give, of the same kind. An answer of the other kind for the same drone and tick is no repeat: a drone
 * silenced at the tick its live answer was for (both pollers answering at one engine tick) gives the station's record,
 * which stands elsewhere (`footprintCenter`), and its live footprint must go at once (D12). Pure.
 */
export function footprintCurrent(info: FootprintAnswer | null, drawn: FootprintAnswer | null | undefined, drawnFor: SessionInfo | null, session: SessionInfo): boolean {
  const sameKind = !info || !drawn || isStationRecord(info) === isStationRecord(drawn);
  return sameAnswer(info, drawn) && sameKind && drawnFor === session;
}

/**
 * The selected drone's sensor footprint (spec §7.2; design §4.6 F19), in two honest layers. The grid cells its sensor
 * could observe a vehicle in now, with terrain line of sight (`footprint` from the drone query, 2 Hz), filled in the
 * selection's white at 8 % (`FOOTPRINT_FILL_ALPHA`) and outlined at 60 % (`FOOTPRINT_OUTLINE_ALPHA`): marching squares
 * on the cell mask, then two Chaikin passes (`smoothOutline`), draped on the terrain. And the field of regard, a solid ring
 * at 40 % (`FOOTPRINT_RING_ALPHA`) where the depression and range limits meet flat ground at its height above the ground.
 * Nothing inside the ring is filled unless it is seen, and no part takes a hue: coverage is the selection's, not an
 * affiliation. The grid and the sensor limits are the ones the engine resolved (`session.search`, `session.sensor`).
 * Picture and Truth draw it; View as does not (`footprintAnswer`), and the frame a switch to it lands in hides it at once,
 * by the lens that frame was filled for (`drawsFootprint` of `frameCache.lens`). A silent drone's is the station's record
 * (the `station` query, 2 Hz; D12): its cells as the station computes them from where it holds the drone, its ring there
 * (`footprintCenter`), in the same premixed inks.
 */
export function Footprint({ session }: { session: SessionInfo }) {
  const cells = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const info = useStore(footprintAnswer);
  const res = useMemo(
    () => ({
      quad: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      material: new THREE.MeshBasicMaterial({ color: COLORS.selection, transparent: true, opacity: FOOTPRINT_FILL_ALPHA, depthTest: false, depthWrite: false }),
      ring: wideLines(RING_POINTS, FOOTPRINT_STYLES.ring),
      outline: wideLines(MAX_OUTLINE_SEGMENTS, FOOTPRINT_STYLES.outline),
      obj: new THREE.Object3D(),
      segments: 0,
      outlineSegments: 0,
      /** The cell set the cells and outline were last built for (`outlineDue`). */
      outlined: newOutlineInputs(),
      /** The answer drawn, and for which session (undefined: none yet). */
      drawn: undefined as FootprintAnswer | null | undefined,
      drawnFor: null as SessionInfo | null,
    }),
    [],
  );
  useEffect(
    () => () => {
      res.quad.dispose();
      res.material.dispose();
      disposeWideLines(res.ring);
      disposeWideLines(res.outline);
    },
    [res],
  );

  // Rebuilt when a query lands (2 Hz) or the footprint is hidden, never per frame, and drawn at once: the canvas renders
  // on demand (Task 8b). An answer again for the same drone and tick, as the paused poller's are, shows what is drawn, so
  // nothing is rebuilt and no frame is asked for (`footprintCurrent`). The cells and their outline are built only for another
  // cell set (`outlineDue`): a hovering drone's new answers move nothing but the ring. Everything is uploaded before the frame
  // is asked for, so that frame draws it. An answer of the other kind for the same drone and tick (a drone that falls silent
  // at the tick its live answer was asked for) is no repeat: the station's record stands elsewhere (`footprintCenter`).
  useEffect(() => {
    const mesh = cells.current;
    if (!mesh || footprintCurrent(info, res.drawn, res.drawnFor, session)) return;
    res.drawn = info;
    res.drawnFor = session;
    const { header, heights } = session.terrain;
    const grid = session.search;
    const ground = (e: number, n: number) => heightAt(header, heights, e, n);
    const list = info?.footprint ?? NO_CELLS;
    if (outlineDue(res.outlined, list, grid, session.terrain)) {
      const n = Math.min(list.length, MAX_CELLS);
      for (let i = 0; i < n; i++) {
        const c = cellCenter(list[i], grid);
        res.obj.position.set(c.e, ground(c.e, c.n) + LIFT_M, -c.n);
        // Whole cells, so the set reads as one area.
        res.obj.scale.set(grid.cell_m, 1, grid.cell_m);
        res.obj.updateMatrix();
        mesh.setMatrixAt(i, res.obj.matrix);
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      const drawn = drapeLoopsInto(res.outline.positions, MAX_OUTLINE_SEGMENTS, smoothOutline(list, grid), LIFT_M, ground);
      res.outlineSegments = drawn.segments;
      uploadWideLines(res.outline, drawn.segments);
      sceneStats.footprintLoops = drawn.loops;
      sceneStats.footprintClipped = drawn.clipped;
      sceneStats.footprintBuilds++;
    }
    res.segments = 0;
    // A heard drone's ring about itself; a silent one's where the station holds it (`footprintCenter`, D12).
    const at = info ? footprintCenter(info, session.terrain) : null;
    const radius = at ? fieldOfRegardM(session.sensor, at.agl) : 0;
    if (at && radius > 0) {
      const ring = Array.from({ length: RING_POINTS }, (_, k) => {
        const a = (2 * Math.PI * k) / RING_POINTS;
        return { e: at.e + radius * Math.cos(a), n: at.n + radius * Math.sin(a) };
      });
      const segs = drapedLoop(ring, Infinity, LIFT_M, ground);
      res.segments = Math.min(RING_POINTS, segs.length / 6);
      res.ring.positions.set(segs.subarray(0, res.segments * 6));
      uploadWideLines(res.ring, res.segments);
    }
    invalidate();
  }, [info, res, session, invalidate]);

  useFrame((state) => {
    // The lens this frame was filled for, stamped with it by `driveFrame` before any layer draws: the frame a switch to View
    // as lands in shows no footprint, whenever the rebuild for the store's new lens runs. Allocates nothing.
    const shown = drawsFootprint(frameCache.lens);
    if (cells.current) cells.current.visible = shown;
    res.ring.line.visible = shown;
    res.outline.line.visible = shown;
    showWideLines(res.ring, res.segments, state.size.width, state.size.height);
    showWideLines(res.outline, res.outlineSegments, state.size.width, state.size.height);
  });

  return (
    <>
      <instancedMesh ref={cells} args={[res.quad, res.material, MAX_CELLS]} count={0} frustumCulled={false} renderOrder={6} />
      <primitive object={res.ring.line} />
      <primitive object={res.outline.line} />
    </>
  );
}
