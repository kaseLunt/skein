import { useStore } from '../state/store';
import { FLEET_STRIDE, TRACK_STRIDE } from '../transport/frame';
import { formatClock } from './format';

export function Hud() {
  const session = useStore((s) => s.session);
  const tick = useStore((s) => s.curr?.tick ?? 0);
  const reporting = useStore((s) => (s.curr ? s.curr.fleet.length / FLEET_STRIDE : 0));
  const tracks = useStore((s) => (s.curr ? s.curr.tracks.length / TRACK_STRIDE : 0));
  if (!session) return null;
  return (
    <header className="hud">
      <strong className="brand">SKEIN</strong>
      <span>{session.scenario.name}</span>
      <span className="clock" data-testid="clock">
        {formatClock(tick, session.tickHz)}
      </span>
      <span>{session.drones} drones</span>
      <span>{session.vehicles} vehicles</span>
      <span>{reporting} reporting</span>
      <span data-testid="tracks">{tracks} tracks</span>
    </header>
  );
}
