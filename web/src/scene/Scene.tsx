import { exerciseClicks } from '../ui/ExercisePanel';
import { InterferenceLayer } from './InterferenceLayer';
import { type PointerEvent, memo, useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { cursorFrame } from '../ui/CursorReadout';
import { DrawTool, drawClicks } from '../ui/DrawTool';
import { LabelDriver, LabelLayer, alertTarget, clickTarget, labelHits } from '../ui/LabelLayer';
import { StageChrome } from '../ui/StageChrome';
import { Areas } from './Areas';
import { Boundary } from './Boundary';
import { CameraRig } from './CameraRig';
import { ClickTracker } from './clicks';
import { Comms } from './Comms';
import { ContextTerrain } from './ContextTerrain';
import { loadContextTracked } from './contextRing';
import { Footprint } from './Footprint';
import { FrameDriver } from './frameCache';
import { GroupOutlines } from './GroupOutlines';
import { Links } from './Links';
import { PICK_PX, marks } from './marks';
import { MgrsGrid } from './MgrsGrid';
import { pointer } from './pointer';
import { RenderPacer } from './RenderPacer';
import { Roads } from './Roads';
import { SkeinCanvas } from './SkeinCanvas';
import { Stalks } from './Stalks';
import { Symbols } from './Symbols';
import { Terrain } from './Terrain';
import { Tracks } from './Tracks';
import { Trails } from './Trails';
import { TruthLens } from './TruthLens';

/**
 * What a click (not a drag) at (x, y), stage px, does on the map. The map's one input-ownership gate comes first: whatever
 * tool owns the map (today the draw tool, `drawing`) takes the click, as a vertex, and nothing below sees it, so a
 * generalized gate stays a one-place change. Then a lost track's square, or its label, opens its entry in the Alerts panel
 * and selects nothing (C7, `alertTarget`); else the click selects what `clickTarget` names, or clears the selection.
 */
export function mapClick(x: number, y: number): void {
  const { select, tool } = useStore.getState();
  // Drawing a watch area, a click on the map adds a vertex rather than selecting.
  if (tool === 'place') {
    exerciseClicks.add?.(x, y);
    return;
  }
  if (tool === 'draw') {
    drawClicks.add?.(x, y);
    return;
  }
  // A lost mark or its label opens its entry in the Alerts panel and selects nothing (C7).
  const alert = alertTarget(labelHits.st, marks, x, y);
  if (alert) {
    select(null);
    useStore.getState().focusAlert(alert);
    return;
  }
  select(clickTarget(labelHits.st, marks, x, y, PICK_PX));
}

/**
 * The stage: the tactical map on real terrain, and its instruments. A click (not a drag) on a
 * drone or track, or on its label (a badge's: the nearest drone it stands for), selects it, the
 * symbol drawn under the pointer first (`clickTarget`); a click on empty ground clears the
 * selection. Labels take no pointer events, so a press on one pans the map. Only presses on the
 * map count: a press on the stage chrome (the Map · 3D and lens switches) leaves the selection
 * alone. The canvas runs under the panels docked over it (design §3.1, F2), which stand outside
 * the stage: a press on one never reaches it and the wheel over one leaves the map, while a drag
 * begun on the map pans on under them (the controls capture the pointer). The stage furniture
 * stands in the visible stage (`--vs-left`, `--vs-right`: the canvas the panels leave, set on `.app`
 * by `frameVars`). While a watch area is drawn (`DrawTool`), a click adds a vertex instead; a click on a lost track's
 * square or its label opens its alert entry (`mapClick`, C7). The lens
 * (spec §7.3) decides what `FrameDriver` puts in the display frame the layers draw (the terrain's
 * coverage wash among them); the truth ghosts, the error lines (`TruthLens`), the true links (`Comms`, Truth's alone), the
 * footprint and the trails (neither under View as) are the lens-specific layers.
 *
 * Its one input is the session: a card that opens or closes, or a resize, re-renders the frame round
 * it but not the scene, whose render reconciles the whole canvas tree. The layout reaches it through
 * the stylesheet and `stageBounds` only. `data-renders` counts its renders, for the smoke test.
 */
export const Scene = memo(function Scene({ session }: { session: SessionInfo }) {
  const [clicks] = useState(() => new ClickTracker());
  // The context ring, fetched once the first frame is drawn (design §4.4 TR6: after the first frame), beside the tile the
  // worker read (its header's URL as the worker resolved it: Task 8 review M3). The store is watched only until then
  // (pre-flight L8). Where the load stands is recorded for the §8.2 probe's cold load (`contextLoad`).
  useEffect(() => {
    let live = true;
    let off = () => {};
    const load = () => {
      off();
      requestAnimationFrame(() =>
        setTimeout(() =>
          loadContextTracked(session.terrain.url, session.terrain.header)
            .then((c) => live && useStore.getState().setContext(c))
            .catch((e: unknown) => console.warn(`context terrain not loaded: ${e instanceof Error ? e.message : String(e)}`)),
        ),
      );
    };
    if (useStore.getState().curr) load();
    else
      off = useStore.subscribe((s) => {
        if (s.curr) load();
      });
    return () => {
      live = false;
      off();
    };
  }, [session]);
  const stage = useRef<HTMLElement>(null);
  const renders = useRef(0);
  // After every render: counted outside the render itself.
  useEffect(() => {
    if (stage.current) stage.current.dataset.renders = String(++renders.current);
  });
  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    clicks.down(e.clientX - r.left, e.clientY - r.top, e.button === 0 && e.target instanceof HTMLCanvasElement);
  };
  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (!clicks.up(x, y) || e.button !== 0) return;
    mapClick(x, y);
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    clicks.move(x, y);
    // For the cursor readout: over the map only where the canvas itself has the pointer. A move over a still map draws no
    // frame, so the readout is stepped here (`cursorFrame`), as it is after each frame the canvas draws.
    pointer.x = x;
    pointer.y = y;
    pointer.on = e.target instanceof HTMLCanvasElement;
    cursorFrame();
    if (!(e.target instanceof HTMLCanvasElement)) return;
    const tool = useStore.getState().tool;
    const drawing = tool === 'draw';
    if (drawing) {
      drawClicks.x = x;
      drawClicks.y = y;
    }
    e.target.style.cursor = tool !== 'select' ? 'crosshair' : clickTarget(labelHits.st, marks, x, y, PICK_PX) || alertTarget(labelHits.st, marks, x, y) ? 'pointer' : '';
  };
  return (
    <main
      ref={stage}
      className="stage"
      data-testid="stage"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerMove={onPointerMove}
      onPointerLeave={() => {
        // Off the stage: the readout reads a dash at once.
        pointer.on = false;
        cursorFrame();
      }}
      onPointerCancel={() => clicks.cancel()}
    >
      {/* The scene's own canvas, which registers only the three.js classes the scene uses (Task 7a): never r3f's Canvas. */}
      <SkeinCanvas
        className="scene"
        // On demand (Task 8b, CD1): a frame when what it shows changes, frame after frame only while something moves
        // (`RenderPacer`). Paused and still, it draws nothing.
        frameloop="demand"
        dpr={[1, 2]}
        // Transparent, over the stage's background.
        gl={{ antialias: true, alpha: true }}
        // No tone mapping: every material draws its palette token as written (spec §9 rule 1).
        flat
      >
        <FrameDriver session={session} />
        <CameraRig session={session} />
        <RenderPacer />
        <ContextTerrain session={session} />
        <Terrain session={session} />
        {/* The MGRS grid, off by default: over the terrain and the context ring, under the roads and the boundary (D3). */}
        <MgrsGrid session={session} />
        <Roads session={session} />
        <Areas session={session} />
        <Boundary session={session} />
        <Footprint session={session} />
        <TruthLens />
        {/* The Comms layer (C): the true radio links, in Truth with its toggle on alone (M2a Task 11). */}
        <InterferenceLayer session={session} />
        <Trails session={session} />
        <Tracks />
        <Links />
        {/* The out-of-contact groups' outlines (M2 §9, U4): from the display frame's groups, none under View as. */}
        <GroupOutlines />
        <Stalks />
        <Symbols session={session} />
        {/* After Symbols: Comms' frame callback reads the marks Symbols writes in the same frame (the badge groups), and R3F runs callbacks in mount order. */}
        <Comms session={session} />
        <LabelDriver />
      </SkeinCanvas>
      <LabelLayer session={session} />
      <StageChrome />
      <DrawTool session={session} />
    </main>
  );
});
