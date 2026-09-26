import { Canvas } from '@react-three/fiber';
import { type PointerEvent, useRef } from 'react';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { StageChrome } from '../ui/StageChrome';
import { Areas } from './Areas';
import { CameraRig } from './CameraRig';
import { FrameDriver } from './frameCache';
import { Links } from './Links';
import { MARK, marks, pick } from './marks';
import { Roads } from './Roads';
import { Stalks } from './Stalks';
import { Symbols } from './Symbols';
import { Terrain } from './Terrain';
import { TileEdge } from './TileEdge';
import { Tracks } from './Tracks';

/** A click selects the symbol within this many px of the pointer. */
const PICK_PX = 14;
/** A press that moves farther than this before it is released is a drag (a pan or a turn), not a click, px. */
const CLICK_SLOP_PX = 4;

/**
 * The stage: the tactical map on real terrain, and its instruments. A click (not a drag) on a
 * drone or track selects it; a click on empty ground clears the selection. Only presses on the
 * map count: a press on the stage chrome (the Map · 3D switch) leaves the selection alone.
 */
export function Scene({ session }: { session: SessionInfo }) {
  const down = useRef({ active: false, x: 0, y: 0 });
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    down.current.active = e.button === 0 && e.target instanceof HTMLCanvasElement;
    down.current.x = e.clientX - r.left;
    down.current.y = e.clientY - r.top;
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const start = down.current;
    const click = start.active && e.button === 0 && Math.hypot(x - start.x, y - start.y) <= CLICK_SLOP_PX;
    start.active = false;
    if (!click) return;
    const i = pick(marks, x, y, PICK_PX);
    const { select } = useStore.getState();
    if (i < 0) select(null);
    else if (marks.kind[i] === MARK.drone) select({ kind: 'drone', id: marks.a[i] });
    else if (marks.kind[i] === MARK.track) select({ kind: 'track', origin: marks.a[i], seq: marks.b[i] });
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!(e.target instanceof HTMLCanvasElement)) return;
    const r = e.currentTarget.getBoundingClientRect();
    e.target.style.cursor = pick(marks, e.clientX - r.left, e.clientY - r.top, PICK_PX) >= 0 ? 'pointer' : '';
  };
  return (
    <div className="stage" data-testid="stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerMove={onPointerMove}>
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
        <Tracks />
        <Links />
        <Stalks />
        <Symbols session={session} />
      </Canvas>
      <StageChrome />
    </div>
  );
}
