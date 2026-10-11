import { type CSSProperties, useEffect } from 'react';
import { NOTICE_MS, RATES, runEnded, timelineTick, useStore } from '../state/store';
import { useClockTick, useTimeState } from './clock';
import { CursorReadout } from './CursorReadout';
import { EventStrip, useLanes } from './EventStrip';
import { formatClock, formatSpan } from './format';
import { NextIcon, PauseIcon, PlayIcon, PrevIcon } from './icons';
import { jumpTo } from './jump';
import { useCompact } from './layout';
import { CLOCK_HZ } from './rates';
import { THUMB_PX, nextEvent, noNextEvent, prevEvent, stripHeightPx } from './timelineMath';
import { shallowEqual, useSampled } from './useSampled';

/**
 * Jump to the next (`+1`) or previous (`−1`) marked event, if any (`jumpTo`: it pauses, says what it is, C6, and selects
 * and names what the event names, F34): only what has been simulated is known, so past the horizon there is no next
 * event, and the previous one is more than a second back, so pressing again keeps going back. With none, the notice says
 * so. It shows on the timeline's notice line (`JumpNote`), never over the stage.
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
  void jumpTo(to);
}

/** Why the play control is off at the run's end (Task 12d B3): nothing is left to play. */
export const RUN_COMPLETE_TITLE = 'The run is complete: seek back to play it again';

/**
 * Play or pause, as the play control and Space do. At the run's last tick nothing is left to play: the control shows the run
 * ended and does nothing, nor does Space (Task 12d B3). The rate is kept there, so a seek back plays on if it was playing
 * (the worker's guard).
 */
export function togglePlay(): void {
  const s = useStore.getState();
  if (runEnded(s)) return;
  if (s.playing) s.pause();
  else s.play();
}

/** Change the playback rate one step up or down, between 1× and 16×. */
export function stepRate(direction: 1 | -1): void {
  const s = useStore.getState();
  const i = RATES.indexOf(s.rate as (typeof RATES)[number]);
  s.setRate(RATES[Math.min(RATES.length - 1, Math.max(0, i + direction))]);
}

/**
 * The notice line (design §4.3): one text at a time, for `NOTICE_MS`. That is what a jump to an event says, why there
 * was none, or that the timeline branched; the strip's hover tip takes the same line (D1). A line of the timeline's own,
 * under the slider beside the event buttons, outside the stage, so it can hide no label (review Minor 2). Its space is
 * kept whether or not it shows, so nothing moves when it does. A live region, always on the page and empty between
 * notices (N-1), each notice in an element of its own, so a screen reader hears each one, the same words again included.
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
      {/* Keyed by the notice's count, so the same words shown again arrive as new words, and are read again. */}
      {note && <span key={seq}>{note}</span>}
    </div>
  );
}

interface Sampled {
  horizon: number;
  hasNext: boolean;
  hasPrev: boolean;
}

/**
 * The timeline band (spec §7.5; design §4.3): play and pause (at the run's end Play, off, and why: `togglePlay`), previous
 * and next event (`[`, `]`), the event strip over
 * the scrubber (seek), the notice line under it, the clock, and the rates from 1× to 16× (`,`, `.`), folded into one
 * menu below 1500 px, and at its right the cursor readout (`CursorReadout`). The clock and the slider show the HUD's one
 * clock (`useClockTick`), and the event buttons are sampled at the same rate. A drag of the slider seeks, and the clock
 * reads a seek's target at once, so the thumb, this clock and the HUD's follow the pointer together and hold the target
 * until the seek lands. The slider reads out as that time (C15). A jump keeps the focus on the button pressed (F34): what
 * it lands on, a loss's entry or an area's order card included, is shown and marked, never focused, so the next Enter
 * presses the same button, and Space plays after a click (reached by the keyboard, the button takes Space as its own
 * press: `pressesSpace`) (the controller's ruling on Task 10 review I-2). An event button with no
 * event to go to is `aria-disabled`, not disabled, so a jump to the last event never drops the focus to the page. Pressed
 * so, it does nothing, leaving the last jump's notice and names (review m2); its title says why.
 */
export function Timeline() {
  const session = useStore((s) => s.session);
  const playing = useStore((s) => s.playing);
  // At the run's last tick the play control shows the run ended: Play, off (`aria-disabled`, so a focus on it stays: R1),
  // and why (Task 12d B3).
  const ended = useStore(runEnded);
  const rate = useStore((s) => s.rate);
  const compact = useCompact();
  // The event strip's lanes (F32, C10): its height, `--lanes-h`, places the slider, the head's mark and the notice line.
  const lanes = useLanes();
  // A seek's target while it settles, not the snapshot it shows first (`timelineTick`).
  const tick = useClockTick();
  // In replay, the head the slider marks: the clock's time state, from the sample the thumb and the clocks read, so the
  // mark and the strip's time chip move with them and never stand on the thumb while playback runs at the head.
  const time = useTimeState();
  const t = useSampled(
    (): Sampled => {
      const s = useStore.getState();
      const at = timelineTick(s);
      const hz = s.session?.tickHz ?? 10;
      return { horizon: s.horizon, hasNext: nextEvent(s.events, at) !== null, hasPrev: prevEvent(s.events, at, hz) !== null };
    },
    CLOCK_HZ,
    shallowEqual,
  );
  if (!session) return null;
  const { setRate, seek } = useStore.getState();
  const shownPlaying = playing && !ended;
  // The thumb's width and the strip's height, and the played part of the track up to the thumb's centre, for the CSS.
  const f = Math.min(1, tick / session.durationTicks);
  const scrub = { '--thumb': `${THUMB_PX}px`, '--lanes-h': `${stripHeightPx(lanes)}px` } as CSSProperties;
  const played = { '--played': `calc(var(--thumb) / 2 + (100% - var(--thumb)) * ${f.toFixed(4)})` } as CSSProperties;
  return (
    <footer className="timeline" data-testid="timeline">
      <button type="button" onClick={togglePlay} aria-label={shownPlaying ? 'Pause' : 'Play'} aria-disabled={ended || undefined} title={ended ? RUN_COMPLETE_TITLE : 'Play or pause (Space)'}>
        {shownPlaying ? <PauseIcon /> : <PlayIcon />}
      </button>
      <button type="button" onClick={() => t.hasPrev && stepEvent(-1)} aria-disabled={!t.hasPrev} aria-label="Previous event" title={t.hasPrev ? 'Previous event ([)' : 'No earlier event'}>
        <PrevIcon />
      </button>
      <button
        type="button"
        onClick={() => t.hasNext && stepEvent(1)}
        aria-disabled={!t.hasNext}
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
        {time.kind === 'replay' && (
          <span className="head-mark" data-testid="head-mark" style={{ '--head': Math.min(1, time.head / session.durationTicks).toFixed(4) } as CSSProperties} aria-hidden="true" />
        )}
        <JumpNote />
      </div>
      <span className="clock mono" data-testid="timeline-clock">
        {formatClock(tick, session.tickHz)} / {formatSpan(session.durationTicks, session.tickHz)}
      </span>
      {compact ? (
        <select
          className="rate-menu"
          aria-label="Playback speed"
          title="Slower (,) · faster (.)"
          data-operator-keys
          value={rate}
          onChange={(e) => setRate(Number(e.target.value))}
        >
          {RATES.map((r) => (
            <option key={r} value={r}>
              {r / session.tickHz}×
            </option>
          ))}
        </select>
      ) : (
        <div className="segmented" role="group" aria-label="Playback speed">
          {RATES.map((r) => (
            <button key={r} type="button" aria-pressed={rate === r} onClick={() => setRate(r)} title="Slower (,) · faster (.)">
              {r / session.tickHz}×
            </button>
          ))}
        </div>
      )}
      <CursorReadout session={session} />
    </footer>
  );
}
