import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import type { Camera } from 'three';
import { PENDING_DASH_PX } from '../scene/Areas';
import { view } from '../scene/CameraRig';
import { requestFrame } from '../scene/demand';
import { heightAt } from '../scene/coords';
import { groundAt, pickGround, screenOf } from '../scene/groundPick';
import { LINE_PX } from '../scene/lineWidths';
import { useStore } from '../state/store';
import { watchAreaInput } from '../transport/inputs';
import type { SessionInfo, SimEvent, TerrainHeader, Vec2 } from '../transport/types';
import { nameProblem } from './glyphs';
import { type Pending, appliedAreas, drawnVertex, placeable } from './intent';
import { stageBounds } from './layout';
import { AREA_PRIORITIES, DEFAULT_AREA_WEIGHT } from './priority';

/** A click this close to the first vertex closes the outline, px. */
const CLOSE_PX = 10;
/** A vertex's square, px. */
const VERTEX_PX = 6;
/** The place popover stands this far right of the last vertex, px, and this far inside the visible stage's edges. */
const POPOVER_OFFSET_PX = 12;
const POPOVER_MARGIN_PX = 16;
/** Room kept for the popover inside the visible stage, px: about its size. */
const POPOVER_W_PX = 420;
const POPOVER_H_PX = 48;

/**
 * The pointer on the map while drawing: the stage (`Scene`) hands each click, not a drag, to the
 * drawing, and keeps where the pointer is, px from the stage's top left. A drag still pans and the
 * wheel still zooms, so the operator can move the map while drawing.
 */
export const drawClicks: { add: ((x: number, y: number) => void) | null; x: number; y: number } = { add: null, x: NaN, y: NaN };

/**
 * Where a click at stage pixel (x, y) puts a vertex: on the first ground the pixel's ray meets (`groundAt`, through the
 * tile's ground, `pickGround`, its near-horizon limit aside), on the map, tilted or in 3D, steep ground included (Task
 * 8a); kept on the tile (a click beyond its edge lands on the edge) and to the centimetre, so the engine echoes the vertex
 * exactly (`drawnVertex`). Null where the pixel shows no ground, or there is no ray to follow: never a NaN vertex.
 */
export function vertexAt(camera: Camera, x: number, y: number, width: number, height: number, header: TerrainHeader, heights: Uint16Array): Vec2 | null {
  const p = groundAt(camera, x, y, width, height, pickGround(header, heights, null));
  return p && drawnVertex(p, header);
}

/**
 * Draw a priority watch area (spec §7.5). `W`, or Draw on the tool rail (`ToolRail`), switches to the
 * map and starts (refused at the run's last tick); each click adds a vertex on the ground under the
 * pointer, kept on the tile; Enter, or a click on the
 * first vertex, closes the outline; a popover takes the priority, P1 (high) or P2 (normal), the
 * engine's weights 2 and 1 (`priority.ts`), and a name, and `Place` sends it through the ground
 * station, where it pends until applied (§2). Esc cancels.
 */
export function DrawTool({ session }: { session: SessionInfo }) {
  const drawing = useStore((s) => s.drawing);
  // Mounted afresh for each drawing, so every one starts empty.
  return drawing ? <Drawing session={session} /> : null;
}

function Drawing({ session }: { session: SessionInfo }) {
  const setDrawing = useStore((s) => s.setDrawing);
  const [points, setPoints] = useState<Vec2[]>([]);
  const [closed, setClosed] = useState(false);
  // The engine's weight for the area: P1 (high) until the operator lowers it (`priority.ts`).
  const [weight, setWeight] = useState(DEFAULT_AREA_WEIGHT);
  const [name, setName] = useState('');
  const svg = useRef<SVGSVGElement>(null);
  const popover = useRef<HTMLFormElement>(null);
  const shape = useRef({ points, closed });
  const { header, heights } = session.terrain;

  useEffect(() => {
    shape.current = { points, closed };
  }, [points, closed]);

  // A vertex's position on the stage now, px.
  const onStage = (p: Vec2): [number, number] =>
    view.camera ? screenOf(view.camera, p.e, p.n, heightAt(header, heights, p.e, p.n), view.width, view.height) : [0, 0];

  // Clicks on the map add vertices; one on the first vertex closes the outline.
  useEffect(() => {
    drawClicks.add = (x, y) => {
      if (closed || !view.camera) return;
      if (points.length >= 3 && placeable(points)) {
        const [fx, fy] = onStage(points[0]);
        if (Math.hypot(fx - x, fy - y) <= CLOSE_PX) {
          setClosed(true);
          return;
        }
      }
      const v = vertexAt(view.camera, x, y, view.width, view.height, header, heights);
      if (v) setPoints([...points, v]);
    };
    return () => {
      drawClicks.add = null;
    };
  });

  // Enter closes an outline that can be placed (Esc, a shortcut, cancels).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Enter' || closed || !placeable(points)) return;
      // Not also a press of the button that has focus, nor a submit of the popover this opens.
      e.preventDefault();
      setClosed(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closed, points]);

  // The outline and the popover follow the camera: re-projected every display frame while drawing,
  // written to the DOM directly. A modal tool, it allocates as it does.
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const el = svg.current;
      if (!el || !view.camera) return;
      const { points: pts, closed: shut } = shape.current;
      const xy = pts.map(onStage);
      // Open, the outline runs on to the pointer: where the next click puts a vertex.
      const pointer: [number, number][] = xy.length > 0 && Number.isFinite(drawClicks.x) ? [[drawClicks.x, drawClicks.y]] : [];
      const line = shut ? [...xy, xy[0]] : [...xy, ...pointer];
      el.querySelector('polyline')?.setAttribute('points', line.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
      el.querySelectorAll('rect').forEach((r, i) => {
        const p = xy[i];
        if (!p) return;
        r.setAttribute('x', (p[0] - VERTEX_PX / 2).toFixed(1));
        r.setAttribute('y', (p[1] - VERTEX_PX / 2).toFixed(1));
      });
      const form = popover.current;
      if (form && xy.length > 0) {
        // Kept inside the visible stage at the size it has, whatever its words take. It is furniture the labels keep clear
        // of: a move asks the canvas, which renders on demand, for a frame (Task 8b review M1).
        const [left, top] = popoverAt(xy[xy.length - 1], form.offsetWidth, form.offsetHeight);
        const [l, t] = [`${left.toFixed(1)}px`, `${top.toFixed(1)}px`];
        if (form.style.left !== l || form.style.top !== t) {
          form.style.left = l;
          form.style.top = t;
          requestFrame();
        }
      }
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      drawClicks.x = NaN;
      drawClicks.y = NaN;
    };
    // Started once per drawing: the loop reads the outline from `shape`.
  }, []);

  const place = (e: FormEvent) => {
    e.preventDefault();
    if (nameProblem(name) !== null) return;
    const { sendInput } = useStore.getState();
    const input = watchAreaInput(name.trim() || defaultNameNow(), points, weight);
    setDrawing(false);
    void sendInput(input);
  };
  const cancelOnEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') setDrawing(false);
  };

  const problem = nameProblem(name);
  const last = points[points.length - 1];
  const [left, top] = last ? popoverAt(onStage(last)) : [0, 0];
  return (
    <div className="draw-tool" data-testid="draw-tool">
      {/* Inset inside a lens frame, so both show; the layer itself has no border, so its children
          stand in the stage's own pixels, as the projections are. */}
      <div className="draw-frame" aria-hidden="true" />
      <div className="draw-banner" data-chrome>
        {closed ? 'Name the watch area and place it · Esc to cancel' : 'Drawing a watch area · click to add points · Enter to finish · Esc to cancel'}
      </div>
      <svg ref={svg} className="draw-outline" aria-hidden="true">
        <polyline fill="none" strokeWidth={LINE_PX.drawOutline} strokeDasharray={`${PENDING_DASH_PX.on} ${PENDING_DASH_PX.gap}`} />
        {points.map((_, i) => (
          <rect key={i} width={VERTEX_PX} height={VERTEX_PX} />
        ))}
      </svg>
      {closed && (
        <form ref={popover} className="draw-popover" style={{ left, top }} onSubmit={place} onKeyDown={cancelOnEsc} aria-label="Place the watch area" data-chrome>
          <span className="muted">Priority</span>
          <div className="segmented" role="group" aria-label="Priority">
            {AREA_PRIORITIES.map((p) => (
              <button key={p.label} type="button" aria-pressed={weight === p.weight} onClick={() => setWeight(p.weight)}>
                {p.label} ({p.name})
              </button>
            ))}
          </div>
          <input
            aria-label="Name"
            placeholder={defaultNameNow()}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={problem !== null}
            aria-describedby="name-problem"
            autoFocus
          />
          {/* Always mounted, empty until the name is refused, so a screen reader announces the reason when it arrives. */}
          <span id="name-problem" className="field-problem" role="status" data-testid="name-problem">
            {problem}
          </span>
          <button type="submit" disabled={problem !== null}>
            Place
          </button>
        </form>
      )}
    </div>
  );
}

/**
 * The popover's corner for a last vertex at `at`, px: to its right, kept inside the visible stage, clear of the panels
 * docked over the canvas (`stageBounds`). Its size is measured once it is laid out (the drawing loop), and about its size
 * before.
 */
function popoverAt(at: [number, number], w = POPOVER_W_PX, h = POPOVER_H_PX): [number, number] {
  const v = stageBounds;
  const left = Math.max(v.left + POPOVER_MARGIN_PX, Math.min(at[0] + POPOVER_OFFSET_PX, v.right - w - POPOVER_MARGIN_PX));
  const top = Math.max(v.top + POPOVER_MARGIN_PX, Math.min(at[1] - h / 2, v.bottom - h - POPOVER_MARGIN_PX));
  return [left, top];
}

/**
 * The name an unnamed area takes: `Watch area N`, N one more than the operator's areas on the
 * timeline shown (applied by the tick shown, and pending).
 */
function defaultName(events: SimEvent[], tick: number, pending: Pending[]): string {
  return `Watch area ${appliedAreas(events, tick).length + pending.filter((p) => 'AddWatchArea' in p.input).length + 1}`;
}

function defaultNameNow(): string {
  const { events, curr, pending } = useStore.getState();
  return defaultName(events, curr?.tick ?? 0, pending);
}
