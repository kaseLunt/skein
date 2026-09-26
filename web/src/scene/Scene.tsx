import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import type { SessionInfo } from '../transport/types';
import { Areas } from './Areas';
import { tileCenter } from './coords';
import { Drones } from './Drones';
import { GroundStation } from './GroundStation';
import { Links } from './Links';
import { Roads } from './Roads';
import { Terrain } from './Terrain';
import { Tracks } from './Tracks';
import { Vehicles } from './Vehicles';
import { COLORS } from './palette';

export function Scene({ session }: { session: SessionInfo }) {
  const { header, heights } = session.terrain;
  const center = tileCenter(header, heights);
  const size = Math.max(header.cols - 1, header.rows - 1) * header.cell_m;
  return (
    <Canvas
      className="scene"
      camera={{ position: [center[0] - size * 0.3, center[1] + size * 0.6, center[2] + size * 0.75], fov: 45, near: 5, far: size * 10 }}
      dpr={[1, 2]}
      // No tone mapping: every material draws its palette token as written (spec §9 rule 1).
      flat
    >
      <color attach="background" args={[COLORS.background]} />
      <Terrain session={session} />
      <Roads session={session} />
      <Areas session={session} />
      <GroundStation session={session} />
      <Vehicles session={session} />
      <Tracks />
      <Links session={session} />
      <Drones session={session} />
      <OrbitControls target={center} maxPolarAngle={Math.PI * 0.48} makeDefault />
    </Canvas>
  );
}
