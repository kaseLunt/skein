import { type CSSProperties, type RefObject, useEffect, useRef, useState } from 'react';
import { FLEET_SEARCH_ALPHA, premixed } from '../scene/palette';
import { useStore } from '../state/store';
import { useClockTick, useTimeState } from './clock';
import { dtg, dtgTitle } from './dtg';
import { formatClock } from './format';
import {
  type FigureSample,
  type FleetCounts,
  HEAD_AT,
  type MessageHistory,
  type TimeState,
  custodyBreakdown,
  custodyFigure,
  evaluatorHeld,
  exerciseName,
  fell,
  fleetCounts,
  fleetSummary,
  heldTracks,
  messageRate,
  messageRateText,
  messageRateTitle,
  newMessageHistory,
  nextUnheld,
  recordMessages,
  timeStateWords,
  unheldTracks,
} from './hudMath';
import { useAlertBadge } from './AlertsPanel';
import { BellIcon, ChevronRightIcon, DotIcon, KeysIcon, PauseIcon, PlayIcon } from './icons';
import { useCompact } from './layout';
import { FIGURE_HZ, PULSE_MS } from './rates';
import { openPanel } from './ToolRail';
import { shallowEqual, useSampled } from './useSampled';

/** The fleet bar segments' total width, px; the gaps between them come on top. */
const BAR_PX = 120;
/** The fleet bar's searching drones: friendly, lighter, and 3:1 against the panel (`readability.test.ts`). */
const SEARCH_INK = premixed('friendly', FLEET_SEARCH_ALPHA, 'panel');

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
 * per new tick played; a start or seek (`jumps` counts them) starts it afresh, and a seek's preview is
 * never recorded (`recordMessages`), so the rate invents no number across a jump (C7).
 */
function readFigures(history: MessageHistory, jumps: number): HudFigures {
  const { curr: c, session } = useStore.getState();
  if (!c || !session) return NO_FIGURES;
  recordMessages(history, c, jumps);
  const rate = messageRate(history.samples, session.drones, session.tickHz);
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

/** The fleet bar and its counts; below 1500 px its tooltip carries the message rate too (`rate`, design §3.2). */
function FleetBar({ counts, total, rate }: { counts: FleetCounts; total: number; rate?: string }) {
  const w = (n: number) => `${(BAR_PX * n) / Math.max(1, total)}px`;
  const { text, title } = fleetSummary(counts);
  return (
    <span className="fleet" title={rate ? `${title} · ${rate}` : title}>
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
 * Count starts and seeks (frames with no ticks stepped, a seek's previews included) as they arrive,
 * outside React: a figure that changes across one is not a state change the operator should be
 * alerted to, and the message rate starts afresh after one.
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

/** What the time chip's tooltip says in each state. */
const CHIP_TITLE: Readonly<Record<TimeState['kind'], string>> = {
  head: 'At the head: the latest tick played',
  replay: 'Back to the head, the latest tick played',
  complete: 'The run is complete: its last tick is played',
};

/**
 * The time chip (design §4.3, F9): `AT HEAD` while the playhead is at the head, the latest tick played; `REPLAY · head
 * T+07:40` behind it, a click returning there; `RUN COMPLETE` at the end. Its state is the clock's (`useTimeState`),
 * read in the same sample as the clock beside it, so the two never contradict each other, and the chip never flickers to
 * REPLAY while playback runs at the head. One button in every state, `aria-disabled` but behind the head, as the custody
 * figure is when inert: going back to the head changes its words in place, and the keyboard focus stays on it. The
 * state is in capitals, tracked; the head's time, a clock, is set in Mono as the clock beside it.
 */
function TimeChip() {
  const hz = useStore((s) => s.session?.tickHz ?? 10);
  const state = useTimeState();
  const words = timeStateWords(state, hz);
  const replay = state.kind === 'replay';
  const back = () => {
    if (state.kind === 'replay') void useStore.getState().seek(state.head);
  };
  return (
    <button type="button" className={`time-chip ${state.kind}`} data-testid="time-chip" aria-disabled={!replay} title={CHIP_TITLE[state.kind]} onClick={back}>
      <span>
        <span className="caps">{words.state}</span>
        {words.head !== null && (
          <>
            {HEAD_AT}
            <span className="mono">{words.head}</span>
          </>
        )}
      </span>
      {replay && <ChevronRightIcon />}
    </button>
  );
}

/**
 * The strip's bell (design §4.3; ruling 6): the worst unacknowledged level's token and the count, the rail's badge's reading
 * (`useAlertBadge`); a click opens Alerts and never collapses it (`openPanel`; `N` toggles it). One pulse when the count
 * rises as the run plays (rule 8; C8), never across a seek that lands, which raises nothing (Review Focus 1), as the custody
 * figure never pulses across one (C7): CSS, so no canvas frame; none under reduced motion.
 */
function Bell() {
  // The count and the landings counted are read together (`useAlertBadge`): a rise that came with a landing came by a seek.
  const v = useAlertBadge();
  // The count named for what it counts, apart from the Active section's rows (Task 7 review m-11).
  const label = v.count === 0 ? 'Alerts: nothing flagged' : `Alerts: ${v.count} unacknowledged, the worst ${v.worst === 'alert' ? 'a lost track' : 'needing attention'}`;
  // The pulse's class stays its `PULSE_MS` and then goes, as the custody figure's does, so a later read finds none.
  const [pulse, setPulse] = useState({ count: 0, on: false });
  const pulseEnd = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const last = useRef({ count: v.count, seeks: v.seeks });
  useEffect(() => () => clearTimeout(pulseEnd.current), []);
  useEffect(() => {
    const rose = v.count > last.current.count && v.seeks === last.current.seeks;
    last.current = { count: v.count, seeks: v.seeks };
    if (!rose) return;
    setPulse((p) => ({ count: p.count + 1, on: true }));
    clearTimeout(pulseEnd.current);
    pulseEnd.current = setTimeout(() => setPulse((p) => ({ ...p, on: false })), PULSE_MS);
  }, [v.count, v.seeks]);
  return (
    <button type="button" className={`bell ${v.worst ?? 'none'}`} data-testid="bell" aria-label={label} title={`${label} (N)`} onClick={() => openPanel('alerts')} style={{ '--pulse': `${PULSE_MS}ms` } as CSSProperties}>
      {/* A new key restarts the pulse if one still runs. */}
      <span key={pulse.count} className={pulse.on ? 'onset' : undefined}>
        <BellIcon />
      </span>
      {v.count > 0 && <span className="count mono">{v.count}</span>}
    </button>
  );
}

/**
 * The status strip (design §4.3; main §7.6), left to right (S10): the wordmark and exercise, the mission clock with the Zulu
 * date-time group, its play state, rate and time chip, the custody summary, the fleet, the message rate, the alerts bell
 * and the keys: the first half of the five-second test, how many vehicles are held. The custody figure is set in the
 * largest type (20 px); amber when short; in the Truth lens the evaluator's count, styled as the evaluator's and saying so.
 * When it falls short as the timeline plays, it pulses once in amber. A click selects the next unheld track, cycling.
 */
export function Hud() {
  const session = useStore((s) => s.session);
  const lens = useStore((s) => s.lens);
  const playing = useStore((s) => s.playing);
  const rate = useStore((s) => s.rate);
  // The session's UTC start: the DTG beside the clock is the clock's own tick from it (ruling 5, C11), never a second clock.
  const epochMs = useStore((s) => s.epochMs);
  const epochIgnored = useStore((s) => s.epochIgnored);
  const compact = useCompact();
  // The one clock the timeline shows too (C1): where the timeline stands, a settling seek at its target.
  const tick = useClockTick();
  const history = useRef<MessageHistory>(newMessageHistory());
  // Starts and seeks, counted as they arrive: the message rate starts afresh after each.
  const jumps = useJumps();
  // A start or a seek that lands, the frame it lands on read at once, as the clock reads it (`clock`):
  // after a paused jump the figures and the clock show the same tick together, never the figures of
  // before the jump until the next sample, which a throttled page can hold back for seconds (#13).
  const landings = useStore((s) => s.seeks);
  // The counts and the message rate at `FIGURE_HZ`, as the labels' figures: a count that changes
  // faster (a track handed between drones, a rate to one decimal) cannot be read.
  const f = useSampled(() => readFigures(history.current, jumps.current), FIGURE_HZ, shallowEqual, landings);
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
  const exercise = exerciseName(session.scenario.name, compact);
  const [rateText, rateTitle] = [messageRateText(f.perDrone), messageRateTitle(f.perDrone)];
  const toggleKeys = () => useStore.getState().setKeysOpen(!useStore.getState().keysOpen);
  return (
    <header className="status-strip">
      <strong className="brand">SKEIN</strong>
      <span className="exercise" title={exercise.title}>
        {exercise.text}
      </span>
      <span className="mission-time">
        <span className="clock mono" data-testid="clock">
          {formatClock(tick, session.tickHz)}
        </span>
        <span className="dtg mono" data-testid="dtg" title={dtgTitle(epochMs, tick, session.tickHz, epochIgnored)}>
          {dtg(epochMs, tick, session.tickHz, compact)}
        </span>
        <span className="rate-chip" title={playing ? 'Playing' : 'Paused'}>
          {playing ? <PlayIcon /> : <PauseIcon />}
          {rate / session.tickHz}×
        </span>
        <TimeChip />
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
            <span className="dot">
              <DotIcon />
            </span>
            {figure.text}
          </span>
        </button>
        {breakdown && (
          <span className="custody-breakdown" data-testid="custody-breakdown" title={breakdown.title}>
            {breakdown.text}
          </span>
        )}
      </span>
      {/* M2a's `Mesh 46/50 · 1 group out` and M3's authority take their slots here (design §6). */}
      <FleetBar counts={f} total={session.drones} rate={compact ? `${rateText}: ${rateTitle}` : undefined} />
      {/* Below 1500 px the rate moves into the fleet bar's tooltip (design §3.2); it is still read out. */}
      <span className={compact ? 'message-rate visually-hidden' : 'message-rate'} data-testid="message-rate" title={rateTitle}>
        {rateText}
      </span>
      <Bell />
      <button type="button" className="icon-button" aria-label="Keys" title="Keyboard shortcuts (?)" onClick={toggleKeys}>
        <KeysIcon />
      </button>
    </header>
  );
}
