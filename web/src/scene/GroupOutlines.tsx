import { addAfterEffect, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Vector3 } from 'three';
import { type Lens, type SkeinState, type ViewMode, useStore } from '../state/store';
import { view } from './CameraRig';
import { TOP_DOWN } from './cameraMath';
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
 * The most a map's tilt from straight down reads while it rests untilted, radians: the rig's `TOP_DOWN` (1e-4, where the first
 * frame and every switch back from 3D place it) and 1e-9 rad over it, for the float noise the controls' polar angle carries
 * (an acos near 1: measured 1.4e-12 rad under `TOP_DOWN` at rest), three orders over that noise and far under the least tilt
 * a drag makes (a 1 px right-drag tilts about 7e-3 rad on a 900 px stage). A drag back down rests on the controls' floor,
 * 1e-6. Float noise, not a tolerance: any tilt hides the outlines (the controller's ruling on Task 13 review I-2).
 */
export const TOP_DOWN_MAX_POLAR = TOP_DOWN + 1e-9;

/** The outline drawn last, in the canvas's CSS px from its top left: how many segments each set drew, and each one's ends. */
export interface DrawnOutline {
  full: number;
  dim: number;
  /** `x0, y0, x1, y1` a segment, the full set's first, then the dim set's. */
  xy: Float32Array;
}

/**
 * For the browser tests alone (`window.__skeinOutlines`, Task 13 review m-2): the outline the layer drew last, both sets,
 * each segment's ends projected through the camera that drew them at the canvas's size, as `__skeinMarks` places the
 * symbols, so a test measures the drawn outline against the marks. Asked for, never per frame: the view never calls it, so
 * it costs no frame and allocates only when a test asks. Null until the layer mounts.
 */
export const outlineProbe = { drawn: null as null | (() => DrawnOutline) };

/** Whether the out-of-contact outlines are drawn (`outlineState`), and if not, why: in 3D or tilted, or under Truth's Comms. */
export type GroupOutlineState = 'drawn' | 'tilted' | 'comms';

/**
 * The outlines' one gate, which the layer draws by (`shownOutlinesInto`) and the Layers legend's row words (`layerGroups`;
 * Task 16, the design review's answer (a)): drawn only on the top-down tactical map, so not
 * - in perspective (`mode`: 3D and every switch between the modes), or on a tilted map (`polar` over `TOP_DOWN_MAX_POLAR`),
 *   where the discs, laid flat at the group's mean height at the focus's scale, cross members' frames and leave their badges
 *   outside: the tilt's squash and each member's height off the mean (at the map's 30°, Cut Off at T+06:00 near, members'
 *   frames crossed by up to 1.7 px, D39's in the west, and badges by up to 5.1 px, D45's in the west; Task 13's probe, in
 *   measurements.md's figures from Tasks 12c to 13). The controller's ruling on M2a Task 13 review I-2, against design batch
 *   Q4's "no outline crosses a member's frame or badge"; screen-space outlines are the roadmap's: `'tilted'`;
 * - or in Truth (`lens`, the lens the frame was filled for) while the Comms layer is on (`comms`), where the outlines give way
 *   to the true links (the design-lead's ruling (c), M2a Task 11: a hull edge leaving the stage read as a link, and the two
 *   neutral inks, `--link` and `--truth`, are too close in luminance to share a lens; design §6, F41): `'comms'`.
 * Tilted and in Truth with Comms on, `'tilted'`: the outlines would stay off with Comms turned off.
 */
export function outlineState(mode: ViewMode, polar: number, lens: Lens, comms: boolean): GroupOutlineState {
  if (mode !== 'map' || polar > TOP_DOWN_MAX_POLAR) return 'tilted';
  return lens === 'truth' && comms ? 'comms' : 'drawn';
}

/**
 * The outline's state as the last frame drew by, for the legend (`useOutlineState`), and its followers: kept only while one
 * follows it (`stop` ends the after-frame effect that keeps it), and then written only when it changes.
 */
const shownState = { value: 'drawn' as GroupOutlineState, listeners: new Set<() => void>(), stop: null as null | (() => void) };

/** After each frame the canvas draws while followed: the state that frame drew by, the followers told only when it changed. */
function stepOutlineState(): void {
  const next = outlineStateNow();
  if (next === shownState.value) return;
  shownState.value = next;
  for (const listener of shownState.listeners) listener();
}

/**
 * Follow the outline's state (`useSyncExternalStore`'s subscribe): `listener` is told after a frame that changes it, never
 * after one that leaves it as it was. The first follower reads it now and starts the after-frame effect; the last one gone
 * stops it. The function returned stops following.
 */
export function subscribeOutlineState(listener: () => void): () => void {
  shownState.listeners.add(listener);
  if (shownState.stop === null) {
    shownState.value = outlineStateNow();
    shownState.stop = addAfterEffect(stepOutlineState);
  }
  return () => {
    shownState.listeners.delete(listener);
    if (shownState.listeners.size > 0 || shownState.stop === null) return;
    shownState.stop();
    shownState.stop = null;
  };
}

/** The outline's state (`useSyncExternalStore`'s snapshot): the followed one, or with no follower the state now. */
const readOutlineState = (): GroupOutlineState => (shownState.stop !== null ? shownState.value : outlineStateNow());

/**
 * The outline's state on screen (`outlineState`) for the legend, read after each frame the canvas draws (r3f's after-frame
 * effect) from what that frame drew by, the camera rig's `view` and the display frame's lens, with the store's Comms layer,
 * as `GroupOutlines` reads them: a tilt, a switch to 3D, a lens or the Comms toggle each draw a frame. React is told, and
 * the legend renders, only after a frame that changes the state; a frame that leaves it as it was tells React nothing, so
 * nothing is queued while the panel stays open through playback (Task 16 review I-1).
 */
export function useOutlineState(): GroupOutlineState {
  return useSyncExternalStore(subscribeOutlineState, readOutlineState);
}

/** `outlineState` as the last frame drew by: the rig's view, the display frame's lens and the store's Comms layer. */
function outlineStateNow(): GroupOutlineState {
  return outlineState(view.mode, view.polar, frameCache.lens, useStore.getState().layers.comms);
}

/**
 * One frame's outline segments: `outlinesInto`'s, drawn only while `outlineState` says so, on the top-down tactical map and
 * not in Truth with the Comms layer on; else none computed or written. Either way the groups, their `n OUT · LAST m:ss`
 * labels, the badges and the lists stay as they are. Allocates nothing.
 */
export function shownOutlinesInto(
  full: Float32Array,
  dim: Float32Array,
  counts: OutlineCounts,
  c: FrameCache,
  f: Focus,
  v: OutlineView & { mode: ViewMode; polar: number },
  s: OutlineScratch,
  layers: SkeinState['layers'],
): OutlineCounts {
  if (outlineState(v.mode, v.polar, c.lens, layers.comms) !== 'drawn') {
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
 * Under View as no row is silent, so none is drawn; in perspective (3D and the switches, the camera rig's `view.mode`), on a
 * tilted map (`view.polar`), and in Truth with the Comms layer on (read from the store in the frame loop), none either
 * (`shownOutlinesInto`). Its `4 OUT` labels are the symbol layer's anchors (`writeSymbols`) and the label layer's. What
 * both sets drew is `sceneStats.outlineSegments`, and what their buffers refused `sceneStats.outlineCut`.
 * Reads the display frame in place; requests no frame, sets no timer and writes no store value. Allocates nothing per frame.
 */
export function GroupOutlines() {
  const res = useMemo(
    () => ({
      full: wideLines(MAX_OUTLINE_SEGMENTS, OUTLINE_STYLE),
      dim: wideLines(MAX_OUTLINE_SEGMENTS, { ...OUTLINE_STYLE, opacity: OUTLINE_STYLE.opacity * DIM }),
      counts: { full: 0, dim: 0, cut: 0 } as OutlineCounts,
      scratch: newOutlineScratch(MAX_DRONES),
      // The canvas's size in the last frame drawn, CSS px: the probe projects at it.
      size: { width: 1, height: 1 },
    }),
    [],
  );
  useEffect(() => {
    const v = new Vector3();
    outlineProbe.drawn = () => {
      const sets = [
        [res.full.positions, res.full.geometry.instanceCount],
        [res.dim.positions, res.dim.geometry.instanceCount],
      ] as const;
      const camera = view.camera;
      const xy = new Float32Array(camera ? (sets[0][1] + sets[1][1]) * 4 : 0);
      let k = 0;
      if (camera) {
        for (const [p, n] of sets) {
          for (let i = 0; i < 2 * n; i++) {
            v.set(p[3 * i], p[3 * i + 1], p[3 * i + 2]).project(camera);
            xy[k++] = ((v.x + 1) / 2) * res.size.width;
            xy[k++] = ((1 - v.y) / 2) * res.size.height;
          }
        }
      }
      return { full: camera ? sets[0][1] : 0, dim: camera ? sets[1][1] : 0, xy };
    };
    return () => {
      outlineProbe.drawn = null;
    };
  }, [res]);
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
    res.size.width = state.size.width;
    res.size.height = state.size.height;
  });

  return (
    <>
      <primitive object={res.full.line} />
      <primitive object={res.dim.line} />
    </>
  );
}
