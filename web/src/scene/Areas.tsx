import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { Camera } from 'three';
import { useShallow } from 'zustand/shallow';
import { useStore } from '../state/store';
import type { SessionInfo, Vec2 } from '../transport/types';
import { type ShownArea, areaLabel, areaSources, stageAreas } from '../ui/intent';
import { alongOutline, centroid, drapedLoop } from './areaLines';
import { view } from './CameraRig';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS, premixed } from './palette';
import { type WideLineStyle, type WideLines, disposeWideLines, followView, scaleDashes, showWideLines, staticWideLines } from './wideLines';

/** Area outlines float this far above the terrain under them, m, as roads do. */
const LIFT_M = 8;
/** Longest piece of a draped outline, m, so it follows the ground between vertices. */
const STEP_M = 25;
/**
 * How much of the intent colour each priority's outline mixes over the lit terrain, the ground an
 * outline mostly crosses. Both reach 3:1 against it and the valley floor (WCAG 1.4.11);
 * `readability.test.ts` checks it.
 */
const INTENT_MIX = { low: 0.65, high: 0.85 };
/**
 * A pending area's dashes, px on screen at any zoom: the outline the ground station has not applied
 * yet. The draw tool's outline, not yet placed, is dashed the same.
 */
export const PENDING_DASH_PX = { on: 8, gap: 6 } as const;

/**
 * A weight-2 area (displayed P1, `priority.ts`) differs from a weight-1 area (P2) by chroma, not
 * hue (design direction §4): thicker, and a stronger mix of the intent colour. Joined from short
 * pieces, the outline is drawn at full opacity in the premixed colour, so overlapping segment caps
 * cannot bead; it draws after the roads and before the custody links. A pending area is the same
 * line, dashed.
 */
export function areaStyle(priority: number, pending = false): WideLineStyle {
  const high = priority >= 2;
  return {
    color: premixed('intent', high ? INTENT_MIX.high : INTENT_MIX.low, 'terrainLit'),
    widthPx: high ? LINE_PX.areaHighOutline : LINE_PX.areaOutline,
    opacity: 1,
    renderOrder: 3,
    depthTest: true,
    ...(pending ? { dash: PENDING_DASH_PX } : {}),
  };
}

/** A hovered area's outline draws over the areas' own (3) and under the trails (5) and Truth's error lines (4). */
const AREA_HOVER_RENDER_ORDER = 3.5;

/**
 * A hovered area's outline (E9): its row's hover draws it again over itself in the control neutral, the hover ring's ink,
 * at a weight-2 area's width; dashed as a pending one is, so the hover never makes a pending area look applied.
 */
export function areaHoverStyle(pending = false): WideLineStyle {
  return {
    color: COLORS.control,
    widthPx: LINE_PX.areaHighOutline,
    opacity: 1,
    renderOrder: AREA_HOVER_RENDER_ORDER,
    depthTest: true,
    ...(pending ? { dash: PENDING_DASH_PX } : {}),
  };
}

/**
 * The style area `shown` draws in (Task 9 review m-1): its outline (`areaStyle`), or, `hovered`, the hover line drawn over it
 * (`areaHoverStyle`, E9); either dashed while `shown` is pending, so a hover never makes a pending area look applied. Pure.
 */
export function outlineStyle(shown: Pick<ShownArea, 'area' | 'state'>, hovered = false): WideLineStyle {
  const pending = shown.state === 'pending';
  return hovered ? areaHoverStyle(pending) : areaStyle(shown.area.priority, pending);
}

/**
 * A mission area's label: its text; where it stands first (ENU m), on the ground at the polygon's vertex mean; whether the
 * area is pending (its label then outranks the other areas'); and what OD42 1 adds: its weight and outline, by which the
 * label layer ranks the areas (the drones inside, as the Areas list counts them, then P1 above P2), and the points along
 * its outline the label may stand by instead (`alongOutline`).
 */
export interface AreaAnchor {
  text: string;
  e: number;
  n: number;
  u: number;
  pending: boolean;
  /** The area's priority weight: 2 is P1, 1 is P2 (`priority.ts`). */
  weight: number;
  polygon: Vec2[];
  /** The outline's corners on the ground, three.js axes: (x, y, z) each. */
  corners: Float32Array;
  /** The points along the outline, three.js axes, on the ground, each with its edge (from corner `edge` to the next): (x, y, z, edge) each. */
  along: Float32Array;
}

/** Area `polygon`'s label anchors (`AreaAnchor`), the ground under each point from `height(e, n)`. Pure. */
export function areaAnchor(text: string, polygon: Vec2[], weight: number, pending: boolean, height: (e: number, n: number) => number): AreaAnchor {
  const c = centroid(polygon);
  const corners = new Float32Array(polygon.length * 3);
  polygon.forEach((p, i) => corners.set([p.e, height(p.e, p.n), -p.n], i * 3));
  const points = alongOutline(polygon);
  const along = new Float32Array(points.length * 4);
  points.forEach((p, i) => along.set([p.e, height(p.e, p.n), -p.n, p.edge], i * 4));
  return { text, e: c.e, n: c.n, u: height(c.e, c.n), pending, weight, polygon, corners, along };
}

/**
 * The labels of the areas drawn now, published for the label layer (`LabelLayer` reads it every
 * frame), the areas they belong to in the same order (`shown`, which the area figures' owner reads
 * for the Areas list: one publication, so a label's words and its row's status change together;
 * Task 12d fix I1), and how many outlines are drawn dashed (pending), for the browser tests. The
 * lists are replaced together, never changed in place, when the areas drawn change.
 */
export const areaLabels: { anchors: AreaAnchor[]; shown: ShownArea[]; dashed: number } = { anchors: [], shown: [], dashed: 0 };

function outline(shown: ShownArea, session: SessionInfo, hovered = false): WideLines {
  const { header, heights } = session.terrain;
  const segs = drapedLoop(shown.area.polygon, STEP_M, LIFT_M, (e, n) => heightAt(header, heights, e, n));
  return staticWideLines(segs, outlineStyle(shown, hovered));
}

function anchor(shown: ShownArea, session: SessionInfo): AreaAnchor {
  const { header, heights } = session.terrain;
  return areaAnchor(areaLabel(shown), shown.area.polygon, shown.area.priority, shown.state === 'pending', (e, n) => heightAt(header, heights, e, n));
}

/**
 * The areas' frame step: every outline drawn, a pending one among them, as `camera` needs it (`followView`, CD7): on the
 * map in paint order, so a draped piece never dips under the ground; in 3D hidden by nearer ground. A pending outline keeps
 * its dashes their size on screen at `mpp`. Every frame; allocates nothing.
 */
export function showAreas(lines: readonly WideLines[], camera: Camera, width: number, height: number, mpp: number): void {
  for (let i = 0; i < lines.length; i++) {
    followView(lines[i], camera);
    showWideLines(lines[i], lines[i].capacity, width, height);
    if (lines[i].material.dashed) scaleDashes(lines[i], mpp);
  }
}

/** What makes the drawn areas differ: each one's state, name, priority and outline. */
function signatureOf(list: ShownArea[]): string {
  return list.map(({ area, state }) => `${state}|${area.name}|${area.priority}|${area.polygon.map((p) => `${p.e},${p.n}`).join(' ')}`).join(';');
}

/**
 * The mission areas (spec §5.5, §7.2) and the operator's watch areas (§7.5), draped on the terrain
 * in the intent colour, as the lens has them (`stageAreas`): in Picture and Truth, those the ground
 * station applied by the tick shown, solid, and the operator's pending ones, dashed; under View as,
 * those in the viewed drone's own copy of the intent, from its query as the other View-as layers
 * take it. Its sources come from the store through `areaSources`, one path. Outlines and labels are
 * rebuilt only when the set of areas drawn changes, never per frame. An area a list row hovers (`hover`, E9; its place
 * among `stageAreas`' areas, as the Areas list keys it) is drawn again over itself (`areaHoverStyle`): one line, rebuilt
 * only when the hovered area or the areas drawn change; the hover is drawn, so its change asks the frame that shows it.
 */
export function Areas({ session }: { session: SessionInfo }) {
  const sources = useStore(useShallow(areaSources));
  const scenario = session.scenario.areas;
  const invalidate = useThree((s) => s.invalidate);
  const list = useMemo(() => stageAreas(scenario ?? [], sources), [scenario, sources]);
  // Rebuilt when what is drawn changes (the signature), not whenever the list is recomputed.
  const signature = signatureOf(list);
  const drawn = useMemo(
    () => ({ lines: list.map((a) => outline(a, session)), anchors: list.map((a) => anchor(a, session)), shown: list }),
    [signature, session],
  );
  useEffect(() => {
    areaLabels.anchors = drawn.anchors;
    areaLabels.shown = drawn.shown;
    areaLabels.dashed = drawn.lines.filter((w) => w.material.dashed).length;
    // The labels read the anchors in a frame: the canvas renders on demand (Task 8b).
    invalidate();
    return () => {
      drawn.lines.forEach(disposeWideLines);
      if (areaLabels.anchors === drawn.anchors) {
        areaLabels.anchors = [];
        areaLabels.shown = [];
        areaLabels.dashed = 0;
      }
    };
  }, [drawn, invalidate]);
  const hovered = useStore((s) => (s.hover?.kind === 'area' ? s.hover.i : -1));
  const hoverLine = useMemo(() => {
    const a = hovered >= 0 && hovered < list.length ? list[hovered] : null;
    return a === null ? null : outline(a, session, true);
    // Rebuilt for another hovered area or another set drawn (the signature), as the outlines are.
  }, [hovered, signature, session]);
  useEffect(
    () => () => {
      if (hoverLine) disposeWideLines(hoverLine);
    },
    [hoverLine],
  );
  const lines = useMemo(() => (hoverLine === null ? drawn.lines : [...drawn.lines, hoverLine]), [drawn, hoverLine]);
  useFrame((state) => showAreas(lines, state.camera, state.size.width, state.size.height, view.mpp));
  return (
    <>
      {drawn.lines.map((w, i) => (
        <primitive key={i} object={w.line} />
      ))}
      {hoverLine && <primitive key="hover" object={hoverLine.line} />}
    </>
  );
}
