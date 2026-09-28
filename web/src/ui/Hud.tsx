import { type CSSProperties, type RefObject, useEffect, useRef, useState } from 'react';
import { FLEET_SEARCH_ALPHA, premixed } from '../scene/palette';
import { useStore } from '../state/store';
import { formatClock } from './format';
import {
  type FigureSample,
  type FleetCounts,
  type MessageSample,
  RATE_WINDOW_S,
  custodyBreakdown,
  custodyFigure,
  evaluatorHeld,
  fell,
  fleetCounts,
  fleetSummary,
  heldTracks,
  messageRate,
  nextUnheld,
  unheldTracks,
} from './hudMath';
import { PauseIcon, PlayIcon } from './icons';
import { FIGURE_HZ, shallowEqual, useSampled } from './useSampled';

/** The mission clock updates four times a second, the HUD's limit (spec §9 rule 7); so does a seek's status. */
export const CLOCK_HZ = 4;
/** The fleet bar segments' total width, px; the gaps between them come on top. */
const BAR_PX = 120;
/** The one pulse when the custody figure falls, ms (spec §9 rule 8): the CSS animation takes it as `--pulse`. */
const PULSE_MS = 600;
/** The fleet bar's searching drones: friendly, lighter, and 3:1 against the panel (`readability.test.ts`). */
const SEARCH_INK = premixed('friendly', FLEET_SEARCH_ALPHA, 'panel');
/** Samples kept for the message rate: 200 at 2 Hz is 100 s of wall time, beyond its 10 s window at 1×. */
const MAX_SAMPLES = 200;

interface HudFigures extends FleetCounts {
  tick: number;
  held: number;
  unheld: number;
  evaluator: number;
  /** Messages per drone-second to a tenth, or null before the window has a second in it. */
  perDrone: number | null;
}

const NO_FIGURES: HudFigures = { tick: 0, held: 0, unheld: 0, evaluator: 0, perDrone: null, custody: 0, handover: 0, search: 0, idle: 0 };

/**
 * Read the HUD's figures from the latest engine frame. These are the operator's instruments, so they
 * read `curr` (the engine frame, the same in every lens) rather than the display frame, which under View
 * as holds one drone's knowledge. `history` gathers the drones' cumulative message count, one sample
 * per new tick; a seek back starts it afresh.
 */
function readFigures(history: MessageSample[]): HudFigures {
  const { curr: c, session } = useStore.getState();
  if (!c || !session) return NO_FIGURES;
  const last = history[history.length - 1];
  if (last && c.tick < last.tick) history.length = 0;
  if (history.length === 0 || c.tick > history[history.length - 1].tick) history.push({ tick: c.tick, messages: c.stats.droneMessages });
  if (history.length > MAX_SAMPLES) history.splice(0, history.length - MAX_SAMPLES);
  const rate = messageRate(history, session.drones, session.tickHz);
  return {
    tick: c.tick,
    // The custody links and the drones' activity codes are drone state (plan departure 5).
    held: heldTracks(c.tracks, c.links),
    unheld: unheldTracks(c.tracks, c.links).length,
    evaluator: evaluatorHeld(c.vehicles),
    perDrone: rate === null ? null : Math.round(rate * 10) / 10,
    ...fleetCounts(c.drones),
  };
}

function FleetBar({ counts, total }: { counts: FleetCounts; total: number }) {
  const w = (n: number) => `${(BAR_PX * n) / Math.max(1, total)}px`;
  const { text, title } = fleetSummary(counts);
  return (
    <span className="fleet" title={title}>
      {/* Empty segments are left out, so no two gaps stand together. */}
      <span className="fleet-bar" aria-hidden="true">
        {counts.custody > 0 && <span className="custody" style={{ width: w(counts.custody) }} />}
        {counts.handover > 0 && <span className="handover" style={{ width: w(counts.handover) }} />}
        {counts.search > 0 && <span className="search" style={{ width: w(counts.search), background: SEARCH_INK }} />}
        {counts.idle > 0 && <span className="idle" style={{ width: w(counts.idle) }} />}
      </span>
      <span data-testid="fleet">{text}</span>
    </span>
  );
}

/**
 * Count starts and seeks (frames with no ticks stepped) as they arrive, outside React: a figure that
 * changes across one is not a state change the operator should be alerted to.
 */
function useJumps(): RefObject<number> {
  const jumps = useRef(0);
  useEffect(
    () =>
      useStore.subscribe((s, p) => {
        if (s.curr !== p.curr && s.curr?.stats.ticksStepped === 0) jumps.current++;
      }),
    [],
  );
  return jumps;
}

/**
 * A click on the custody figure: select the next unheld operator track, cycling. In Truth the figure
 * counts vehicles, so nothing is selected. Under View as the figure and its breakdown are the
 * operator's, but the stage draws one drone's knowledge, where the station's track is not drawn:
 * the click also switches to the operator picture, so what it selects is on the stage (as drawing a
 * watch area switches there too).
 */
export function selectNextUnheld(): void {
  const s = useStore.getState();
  const c = s.curr;
  if (!c || s.lens === 'truth') return;
  const t = nextUnheld(unheldTracks(c.tracks, c.links), s.selection);
  if (!t) return;
  if (s.lens === 'view') s.setLens('picture');
  s.select({ kind: 'track', origin: t.origin, seq: t.seq });
}

/**
 * The HUD (spec §7.6): the exercise, mission clock and playback rate, the custody summary, the
 * fleet by activity and the message rate: the first half of the five-second test, how many vehicles
 * are held. The custody figure is set in the largest type (20 px); amber when short; in the Truth lens
 * the evaluator's count, styled as the evaluator's and saying so. When it falls short as the
 * timeline plays, it pulses once in amber. A click selects the next unheld track, cycling.
 */
export function Hud() {
  const session = useStore((s) => s.session);
  const lens = useStore((s) => s.lens);
  const playing = useStore((s) => s.playing);
  const rate = useStore((s) => s.rate);
  const tick = useSampled(() => useStore.getState().curr?.tick ?? 0, CLOCK_HZ);
  const history = useRef<MessageSample[]>([]);
  // The counts and the message rate at `FIGURE_HZ`, as the labels' figures: a count that changes
  // faster (a track handed between drones, a rate to one decimal) cannot be read.
  const f = useSampled(() => readFigures(history.current), FIGURE_HZ, shallowEqual);
  const jumps = useJumps();
  const previous = useRef<FigureSample | null>(null);
  const [pulse, setPulse] = useState({ count: 0, on: false });
  const pulseEnd = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const truth = lens === 'truth';
  const n = truth ? f.evaluator : f.held;

  // The count the exercise declares: scenario metadata, not something the station senses.
  const declared = session?.scenario.vehicles.count ?? 0;

  useEffect(() => () => clearTimeout(pulseEnd.current), []);
  // A figure falling short pulses once (spec §9 rule 8), in the attention colour: red is kept for a
  // track dropped. Compared at every sample, so a fall right after a seek still counts.
  useEffect(() => {
    const sample: FigureSample = { n, lens, jumps: jumps.current };
    const dropped = fell(previous.current, sample, declared);
    previous.current = sample;
    if (!dropped) return;
    // A new key restarts the pulse if one is still running.
    setPulse((p) => ({ count: p.count + 1, on: true }));
    clearTimeout(pulseEnd.current);
    pulseEnd.current = setTimeout(() => setPulse((p) => ({ ...p, on: false })), PULSE_MS);
  }, [n, lens, f.tick, jumps, declared]);

  if (!session) return null;
  const figure = custodyFigure({ lens, held: f.held, evaluator: f.evaluator, unheld: f.unheld, declared, custody: session.custody });
  // Short in the operator's figure (Picture, View as): why, beside the figure, from the same sample.
  const breakdown = custodyBreakdown({ lens, held: f.held, unheld: f.unheld, declared });
  // Nothing to select in Truth (the figure counts vehicles) or with every track held.
  const inert = truth || f.unheld === 0;
  return (
    <header className="hud">
      <strong className="brand">SKEIN</strong>
      <span className="muted">{session.scenario.name}</span>
      <span className="clock" data-testid="clock">
        {formatClock(tick, session.tickHz)}
      </span>
      <span className="rate-chip" title={playing ? 'Playing' : 'Paused'}>
        {playing ? <PlayIcon /> : <PauseIcon />}
        {rate / session.tickHz}×
      </span>
      <span className="spacer" />
      <span className="custody-summary">
        <button
          type="button"
          className={`custody-figure ${figure.tone}`}
          data-testid="custody"
          title={figure.title}
          aria-disabled={inert}
          onClick={selectNextUnheld}
          style={{ '--pulse': `${PULSE_MS}ms` } as CSSProperties}
        >
          <span key={pulse.count} className={pulse.on ? 'fell' : undefined}>
            <span className="dot">●</span> {figure.text}
          </span>
        </button>
        {breakdown && (
          <span className="custody-breakdown" data-testid="custody-breakdown" title={breakdown.title}>
            {breakdown.text}
          </span>
        )}
      </span>
      <FleetBar counts={f} total={session.drones} />
      <span
        className="message-rate"
        data-testid="message-rate"
        title={`Messages each drone sends per second, over the last ${RATE_WINDOW_S} simulated seconds${
          f.perDrone === null ? ': shown once a simulated second has played' : ''
        }`}
      >
        {f.perDrone === null ? '— msg/s·drone' : `${f.perDrone.toFixed(1)} msg/s·drone`}
      </span>
    </header>
  );
}
