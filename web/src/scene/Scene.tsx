import { Canvas } from '@react-three/fiber';
import { type PointerEvent, useState } from 'react';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { DrawTool, drawClicks } from '../ui/DrawTool';
import { LabelDriver, LabelLayer } from '../ui/LabelLayer';
import { StageChrome } from '../ui/StageChrome';
import { Areas } from './Areas';
import { CameraRig } from './CameraRig';
import { ClickTracker } from './clicks';
import { Footprint } from './Footprint';
import { FrameDriver } from './frameCache';
import { Links } from './Links';
import { MARK, marks, pick } from './marks';
import { Roads } from './Roads';
import { Stalks } from './Stalks';
import { Symbols } from './Symbols';
import { Terrain } from './Terrain';
import { TileEdge } from './TileEdge';
import { Tracks } from './Tracks';
import { TruthLens } from './TruthLens';

/** A click selects the symbol within this many px of the pointer. */
const PICK_PX = 14;

/**
 * The stage: the tactical map on real terrain, and its instruments. A click (not a drag) on a
 * drone or track selects it; a click on empty ground clears the selection. Only presses on the
 * map count: a press on the stage chrome (the Map · 3D and lens switches) leaves the selection
 * alone. While a watch area is drawn (`DrawTool`), a click adds a vertex instead. The lens (spec
 * §7.3) decides what `FrameDriver` puts in the display frame the layers draw (the terrain's coverage
 * wash among them); the truth ghosts, the error lines (`TruthLens`) and the footprint (not under
 * View as) are the lens-specific layers.
 */
export function Scene({ session }: { session: SessionInfo }) {
  const [clicks] = useState(() => new ClickTracker());
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    clicks.down(e.clientX - r.left, e.clientY - r.top, e.button === 0 && e.target instanceof HTMLCanvasElement);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (!clicks.up(x, y) || e.button !== 0) return;
    const { select, drawing } = useStore.getState();
    // Drawing a watch area, a click on the map adds a vertex rather than selecting.
    if (drawing) {
      drawClicks.add?.(x, y);
      return;
    }
    const i = pick(marks, x, y, PICK_PX);
    if (i < 0) select(null);
    else if (marks.kind[i] === MARK.drone) select({ kind: 'drone', id: marks.a[i] });
    else if (marks.kind[i] === MARK.track) select({ kind: 'track', origin: marks.a[i], seq: marks.b[i] });
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    clicks.move(x, y);
    if (!(e.target instanceof HTMLCanvasElement)) return;
    const drawing = useStore.getState().drawing;
    if (drawing) {
      drawClicks.x = x;
      drawClicks.y = y;
    }
    e.target.style.cursor = drawing ? 'crosshair' : pick(marks, x, y, PICK_PX) >= 0 ? 'pointer' : '';
  };
  return (
    <div
      className="stage"
      data-testid="stage"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerMove={onPointerMove}
      onPointerCancel={() => clicks.cancel()}
    >
      <Canvas
        className="scene"
        dpr={[1, 2]}
        // Transparent, over the stage's background.
        gl={{ antialias: true, alpha: true }}
        // No tone mapping: every material draws its palette token as written (spec §9 rule 1).
        flat
      >
        <FrameDriver session={session} />
        <CameraRig session={session} />
        <Terrain session={session} />
        <Roads session={session} />
        <Areas session={session} />
        <TileEdge session={session} />
        <Footprint session={session} />
        <TruthLens />
        <Tracks />
        <Links />
        <Stalks />
        <Symbols session={session} />
        <LabelDriver />
      </Canvas>
      <LabelLayer session={session} />
      <StageChrome />
      <DrawTool session={session} />
    </div>
  );
}
