import { type CSSProperties, useEffect } from 'react';
import { NOTICE_MS, RATES, timelineTick, useStore } from '../state/store';
import { useClockTick } from './clock';
import { EventStrip } from './EventStrip';
import { formatClock, formatSpan } from './format';
import { timeState } from './hudMath';
import { NextIcon, PauseIcon, PlayIcon, PrevIcon } from './icons';
import { CLOCK_HZ } from './rates';
import { THUMB_PX, jumpNotice, nextEvent, noNextEvent, prevEvent } from './timelineMath';
import { shallowEqual, useSampled } from './useSampled';

/**
 * Jump to the next (`+1`) or previous (`−1`) marked event, if any, and say what it is (C6): only
 * what has been simulated is known, so past the horizon there is no next event, and the previous one
 * is more than a second back, so pressing again keeps going back. With none, the notice says so. It
 * shows in the timeline's jump line (`JumpNote`), never over the stage.
 */
export function stepEvent(direction: 1 | -1): void {
  const s = useStore.getState();
  const tick = timelineTick(s);
  const hz = s.session?.tickHz ?? 10;
  const to = direction > 0 ? nextEvent(s.events, tick) : prevEvent(s.events, tick, hz);
  if (to === null) {
    s.showJump(direction > 0 ? noNextEvent(s.horizon, s.session?.durationTicks ?? 0) : 'No earlier event');
    return;
  }
  s.showJump(jumpNotice(s.events, to, hz));
  void s.seek(to);
}

/** Change the playback rate one step up or down, between 1× and 16×. */
export function stepRate(direction: 1 | -1): void {
  const s = useStore.getState();
  const i = RATES.indexOf(s.rate as (typeof RATES)[number]);
  s.setRate(RATES[Math.min(RATES.length - 1, Math.max(0, i + direction))]);
}

/**
 * What a jump to an event says (C6), for `NOTICE_MS`: a line of the timeline's own, under the slider
 * beside the event buttons, outside the stage, so it can hide no label (review Minor 2). Its space is
 * kept whether or not it shows, so nothing moves when it does. A live region, so a screen reader
 * hears each notice.
 */
function JumpNote() {
  const note = useStore((s) => s.jumpNote);
  const seq = useStore((s) => s.jumpSeq);
  const clear = useStore((s) => s.showJump);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => clear(null), NOTICE_MS);
    return () => clearTimeout(id);
  }, [note, seq, clear]);
  return (
    <div className="jump-note" role="status" data-testid="jump-notice">
      {note}
    </div>
  );
}

interface Sampled {
  horizon: number;
  hasNext: boolean;
  hasPrev: boolean;
  /**
   * In replay, the head the slider marks (`timeState`), else null: read with the playhead in one sample, as the time
   * chip reads it, so the mark never stands on the thumb while playback runs at the head.
   */
  head: number | null;
}

/**
 * The timeline (spec §7.5): play and pause, previous and next event (`[`, `]`), the event strip
 * over the scrubber (seek), the clock and the playback rates from 1× to 16× (`,`, `.`). The clock
 * and the slider show the HUD's one clock (`useClockTick`), and the event buttons are sampled at the
 * same rate. A drag of the slider seeks, and the clock reads a seek's target at once, so the thumb,
 * this clock and the HUD's follow the pointer together and hold the target until the seek lands. The
 * slider reads out as that time (C15).
 */
export function Timeline() {
  const session = useStore((s) => s.session);
  const playing = useStore((s) => s.playing);
  const rate = useStore((s) => s.rate);
  // A seek's target while it settles, not the snapshot it shows first (`timelineTick`).
  const tick = useClockTick();
  const t = useSampled(
    (): Sampled => {
      const s = useStore.getState();
      const at = timelineTick(s);
      const hz = s.session?.tickHz ?? 10;
      const state = timeState(at, s.horizon, s.session?.durationTicks ?? Infinity);
      return {
        horizon: s.horizon,
        hasNext: nextEvent(s.events, at) !== null,
        hasPrev: prevEvent(s.events, at, hz) !== null,
        head: state.kind === 'replay' ? state.head : null,
      };
    },
    CLOCK_HZ,
    shallowEqual,
  );
  if (!session) return null;
  const { play, pause, setRate, seek } = useStore.getState();
  // The thumb's width, and the played part of the track up to the thumb's centre, for the CSS.
  const f = Math.min(1, tick / session.durationTicks);
  const scrub = { '--thumb': `${THUMB_PX}px` } as CSSProperties;
  const played = { '--played': `calc(var(--thumb) / 2 + (100% - var(--thumb)) * ${f.toFixed(4)})` } as CSSProperties;
  return (
    <footer className="timeline" data-testid="timeline">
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
          value={tick}
          style={played}
          aria-label="Simulation time"
          aria-valuetext={formatClock(tick, session.tickHz)}
          onChange={(e) => void seek(Number(e.target.value))}
        />
        {t.head !== null && (
          <span className="head-mark" data-testid="head-mark" style={{ '--head': Math.min(1, t.head / session.durationTicks).toFixed(4) } as CSSProperties} aria-hidden="true" />
        )}
        <JumpNote />
      </div>
      <span className="clock mono" data-testid="timeline-clock">
        {formatClock(tick, session.tickHz)} / {formatSpan(session.durationTicks, session.tickHz)}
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
