import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { RATES, timelineTick, useStore } from '../state/store';
import { EventStrip } from './EventStrip';
import { formatClock } from './format';
import { NextIcon, PauseIcon, PlayIcon, PrevIcon } from './icons';
import { THUMB_PX, nextEvent, noNextEvent, prevEvent } from './timelineMath';
import { shallowEqual, useSampled } from './useSampled';

/** The timeline's clock, slider and event buttons follow the displayed tick this often, Hz (the HUD's rate, spec §9 rule 7). */
const TIMELINE_HZ = 4;

/**
 * Jump to the next (`+1`) or previous (`−1`) marked event, if any: only what has been simulated is
 * known, so past the horizon there is no next event, and the previous one is more than a second
 * back, so pressing again keeps going back. With none, a notice says so.
 */
export function stepEvent(direction: 1 | -1): void {
  const s = useStore.getState();
  const tick = timelineTick(s);
  const hz = s.session?.tickHz ?? 10;
  const to = direction > 0 ? nextEvent(s.events, tick) : prevEvent(s.events, tick, hz);
  if (to !== null) void s.seek(to);
  else s.showToast(direction > 0 ? noNextEvent(s.horizon, s.session?.durationTicks ?? 0) : 'No earlier event');
}

/** Change the playback rate one step up or down, between 1× and 16×. */
export function stepRate(direction: 1 | -1): void {
  const s = useStore.getState();
  const i = RATES.indexOf(s.rate as (typeof RATES)[number]);
  s.setRate(RATES[Math.min(RATES.length - 1, Math.max(0, i + direction))]);
}

interface Sampled {
  tick: number;
  horizon: number;
  hasNext: boolean;
  hasPrev: boolean;
}

/**
 * The timeline (spec §7.5): play and pause, previous and next event (`[`, `]`), the event strip
 * over the scrubber (seek), the clock and the playback rates from 1× to 16× (`,`, `.`). The clock,
 * the slider and the event buttons are sampled at 4 Hz; while the slider is dragged it follows the
 * pointer, and keeps the dragged tick until the sample catches up with the seek.
 */
export function Timeline() {
  const session = useStore((s) => s.session);
  const playing = useStore((s) => s.playing);
  const rate = useStore((s) => s.rate);
  const t = useSampled(
    (): Sampled => {
      const s = useStore.getState();
      // A seek's target while it settles, not the snapshot it shows first.
      const tick = timelineTick(s);
      const hz = s.session?.tickHz ?? 10;
      return { tick, horizon: s.horizon, hasNext: nextEvent(s.events, tick) !== null, hasPrev: prevEvent(s.events, tick, hz) !== null };
    },
    TIMELINE_HZ,
    shallowEqual,
  );
  const [drag, setDrag] = useState<number | null>(null);
  const released = useRef(false);
  useEffect(() => {
    if (!released.current) return;
    released.current = false;
    setDrag(null);
  }, [t.tick]);
  if (!session) return null;
  const { play, pause, setRate, seek } = useStore.getState();
  const shown = drag ?? t.tick;
  const release = () => {
    if (drag !== null) released.current = true;
  };
  // The thumb's width, and the played part of the track up to the thumb's centre, for the CSS.
  const f = Math.min(1, shown / session.durationTicks);
  const scrub = { '--thumb': `${THUMB_PX}px` } as CSSProperties;
  const played = { '--played': `calc(var(--thumb) / 2 + (100% - var(--thumb)) * ${f.toFixed(4)})` } as CSSProperties;
  return (
    <footer className="timeline">
      <button type="button" onClick={() => (playing ? pause() : play())} aria-label={playing ? 'Pause' : 'Play'} title="Play or pause (Space)">
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <button type="button" onClick={() => stepEvent(-1)} disabled={!t.hasPrev} aria-label="Previous event" title={t.hasPrev ? 'Previous event ([)' : 'No earlier event'}>
        <PrevIcon />
      </button>
      <button
        type="button"
        onClick={() => stepEvent(1)}
        disabled={!t.hasNext}
        aria-label="Next event"
        title={t.hasNext ? 'Next event (])' : noNextEvent(t.horizon, session.durationTicks)}
      >
        <NextIcon />
      </button>
      <div className="scrub" style={scrub}>
        <EventStrip />
        <input
          type="range"
          min={0}
          max={session.durationTicks}
          value={shown}
          style={played}
          aria-label="Simulation time"
          onChange={(e) => {
            const to = Number(e.target.value);
            released.current = false;
            setDrag(to);
            void seek(to);
          }}
          onPointerUp={release}
          onKeyUp={release}
          onBlur={release}
        />
      </div>
      <span className="clock">
        {formatClock(shown, session.tickHz)} / {formatClock(session.durationTicks, session.tickHz)}
      </span>
      <div className="segmented" role="group" aria-label="Playback speed">
        {RATES.map((r) => (
          <button key={r} type="button" aria-pressed={rate === r} onClick={() => setRate(r)} title="Slower (,) · faster (.)">
            {r / session.tickHz}×
          </button>
        ))}
      </div>
    </footer>
  );
}
