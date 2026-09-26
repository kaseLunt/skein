import { Canvas } from '@react-three/fiber';
import type { SessionInfo } from '../transport/types';
import { StageChrome } from '../ui/StageChrome';
import { Areas } from './Areas';
import { CameraRig } from './CameraRig';
import { Drones } from './Drones';
import { GroundStation } from './GroundStation';
import { Links } from './Links';
import { Roads } from './Roads';
import { Terrain } from './Terrain';
import { TileEdge } from './TileEdge';
import { Tracks } from './Tracks';
import { Vehicles } from './Vehicles';

/** The stage: the tactical map on real terrain, and its instruments. */
export function Scene({ session }: { session: SessionInfo }) {
  return (
    <div className="stage">
      <Canvas
        className="scene"
        dpr={[1, 2]}
        // Transparent, over the stage's background.
        gl={{ antialias: true, alpha: true }}
        // No tone mapping: every material draws its palette token as written (spec §9 rule 1).
        flat
      >
        <CameraRig session={session} />
        <Terrain session={session} />
        <Roads session={session} />
        <Areas session={session} />
        <TileEdge session={session} />
        <GroundStation session={session} />
        <Vehicles session={session} />
        <Tracks />
        <Links session={session} />
        <Drones session={session} />
      </Canvas>
      <StageChrome />
    </div>
  );
}
