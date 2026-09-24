import { RATES, useStore } from '../state/store';
import { formatClock } from './format';

export function Timeline() {
  const session = useStore((s) => s.session);
  const tick = useStore((s) => s.curr?.tick ?? 0);
  const playing = useStore((s) => s.playing);
  const rate = useStore((s) => s.rate);
  if (!session) return null;
  const { play, pause, setRate, seek } = useStore.getState();
  return (
    <footer className="timeline">
      <button type="button" onClick={() => (playing ? pause() : play())} aria-label={playing ? 'Pause' : 'Play'}>
        {playing ? 'Pause' : 'Play'}
      </button>
      <input
        type="range"
        min={0}
        max={session.durationTicks}
        value={tick}
        aria-label="Simulation time"
        onChange={(e) => void seek(Number(e.target.value))}
      />
      <span className="clock">
        {formatClock(tick, session.tickHz)} / {formatClock(session.durationTicks, session.tickHz)}
      </span>
      <select aria-label="Playback speed" value={rate} onChange={(e) => setRate(Number(e.target.value))}>
        {RATES.map((r) => (
          <option key={r} value={r}>
            {r / session.tickHz}×
          </option>
        ))}
      </select>
    </footer>
  );
}
