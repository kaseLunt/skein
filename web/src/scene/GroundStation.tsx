import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { COLORS } from './palette';

export function GroundStation({ session }: { session: SessionInfo }) {
  const { e, n } = session.scenario.ground_station;
  const { header, heights } = session.terrain;
  const u = heightAt(header, heights, e, n);
  return (
    <mesh position={[e, u + 20, -n]}>
      <cylinderGeometry args={[18, 18, 40, 16]} />
      <meshBasicMaterial color={COLORS.friendly} />
    </mesh>
  );
}
