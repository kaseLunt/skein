import { type CSSProperties, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FLEET_SEARCH_ALPHA, premixed } from '../scene/palette';
import { runEnded, useStore } from '../state/store';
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
import { AlertIcon, AttentionIcon, BellIcon, ChevronRightIcon, DotIcon, PauseIcon, PlayIcon } from './icons';
import { useCompact } from './layout';
import { usePulse } from './pulse';
import { FIGURE_HZ, PULSE_MS } from './rates';
import { EXERCISE_FLOOR_PX, type StripForms, stripLayout } from './stripLayout';
import { openPanel } from './ToolRail';
import { shallowEqual, useSampled } from './useSampled';

/** The fleet bar segments' total width, px; the gaps between them come on top. */
const BAR_PX = 120;
/** The fleet bar's searching drones: friendly, lighter, and 3:1 against the panel (`readability.test.ts`). */
const SEARCH_INK = premixed('friendly', FLEET_SEARCH_ALPHA, 'panel');

export interface HudFigures extends FleetCounts {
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
 * never recorded (`recordMessages`), so the rate invents no number across a jump (C7). Exported for its test.
 */
export function readFigures(history: MessageHistory, jumps: number): HudFigures {
  const { curr: c, session } = useStore.getState();
  if (!c || !session) return NO_FIGURES;
  recordMessages(history, c, jumps);
  const rate = messageRate(history.samples, session.drones, session.tickHz);
  return {
    tick: c.tick,
    // The custody links and the fleet bar's counts are the station's: its heard fleet's links (`Sim::custody_holders`) and
    // each heard drone's last-heard activity (CONTACT), the same in every lens.
    held: heldTracks(c.tracks, c.links),
    unheld: unheldTracks(c.tracks, c.links).length,
    evaluator: evaluatorHeld(c.vehicles),
    perDrone: rate === null ? null : Math.round(rate * 10) / 10,
    ...fleetCounts(c.contact),
  };
}

/**
 * The fleet bar and its counts, a part of the strip that never yields; where the message rate folds (always below 1500 px,
 * design §3.2; R2) its tooltip carries the rate too (`rate`).
 */
function FleetBar({ counts, total, rate }: { counts: FleetCounts; total: number; rate?: string }) {
  const w = (n: number) => `${(BAR_PX * n) / Math.max(1, total)}px`;
  const { text, title } = fleetSummary(counts);
  return (
    <span className="fleet" data-strip="fixed" title={rate ? `${title} · ${rate}` : title}>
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
 * figure never pulses across one (C7): CSS, so no canvas frame; none under reduced motion. While it counts, the worst level
 * shows by shape as well as hue (TR5; M1.5d Task 7): the rows' own icon beside the bell, the square or the triangle, in the
 * level's token, 16 px and a 4 px gap, at every width (R2). The bell never yields.
 */
function Bell() {
  // The count and the landings counted are read together (`useAlertBadge`): a rise that came with a landing came by a seek.
  const v = useAlertBadge();
  // The count named for what it counts, apart from the Active section's rows (Task 7 review m-11).
  const label = v.count === 0 ? 'Alerts: nothing flagged' : `Alerts: ${v.count} unacknowledged, the worst ${v.worst === 'alert' ? 'a lost track' : 'needing attention'}`;
  // The pulse's class stays its `PULSE_MS` from the commit that puts it on the page, then goes, as the custody figure's
  // does, so a later read finds none (`usePulse`).
  const [pulse, startPulse] = usePulse();
  const last = useRef({ count: v.count, seeks: v.seeks });
  useEffect(() => {
    const rose = v.count > last.current.count && v.seeks === last.current.seeks;
    last.current = { count: v.count, seeks: v.seeks };
    if (rose) startPulse();
  }, [v.count, v.seeks, startPulse]);
  return (
    <button type="button" className={`bell ${v.worst ?? 'none'}`} data-testid="bell" data-strip="fixed" aria-label={label} title={`${label} (N)`} onClick={() => openPanel('alerts')} style={{ '--pulse': `${PULSE_MS}ms` } as CSSProperties}>
      {/* A new key restarts the pulse if one still runs. */}
      <span key={pulse.count} className={pulse.on ? 'onset' : undefined}>
        <BellIcon />
      </span>
      {v.count > 0 && (
        <span className="level" data-testid="bell-level" data-level={v.worst ?? undefined}>
          {v.worst === 'alert' ? <AlertIcon /> : <AttentionIcon />}
        </span>
      )}
      {v.count > 0 && <span className="count mono">{v.count}</span>}
    </button>
  );
}

/**
 * The strip's crowding rule, measured (R2; `stripLayout` decides). The strip alone is watched: its size, which is the
 * viewport's and no form changes, and its words (the custody figure and breakdown, the chip, the bell's count, the message
 * rate), which change its parts' widths but never its own; read again when the layout crosses 1500 px and when a face
 * loads or all have come. Never a part: the exercise's width moves with the forms, so watching it would measure the strip's
 * own answer again (a resize loop). Each reading takes the parts that never yield (`data-strip="fixed"`), the strip's two paddings and
 * its gaps (one between each pair of the row's items, the spacer and the exercise counted, the exercise's even once it has
 * left the row, so its coming back is measured as it would stand; the message rate's own gap goes with it, while it may
 * show), the exercise's natural width and the message rate's (its twin's, which never folds). The exercise's is its words'
 * extent (a Range over them), never its clipped box: clipping leaves the words whole, so it is read the same once the name
 * has left the row, visually hidden (OD42 3), and unlike `scrollWidth`, snapped to a whole pixel and up to one under, it
 * keeps the fraction the cap needs to leave a name that fits uncut. State is set only when the forms change, so the strip
 * settles in one pass; null until the first reading.
 */
function useStripForms(compact: boolean) {
  const [forms, setForms] = useState<StripForms | null>(null);
  const shown = useRef(forms);
  // The layout the strip's words were drawn for, as the reading needs it between renders.
  const compactDrawn = useRef(compact);
  const element = useRef<HTMLElement | null>(null);
  const twinRef = useRef<HTMLSpanElement>(null);
  const measure = useCallback(() => {
    const strip = element.current;
    const twin = twinRef.current;
    const exercise = strip?.querySelector<HTMLElement>(':scope > .exercise');
    if (!strip || !twin || !exercise) return;
    const style = getComputedStyle(strip);
    const gap = parseFloat(style.columnGap) || 0;
    const parts = strip.querySelectorAll<HTMLElement>(':scope > [data-strip="fixed"]');
    // The row's items are the fixed parts, the exercise and the spacer: one gap fewer than items.
    let fixed = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + gap * (parts.length + 1);
    for (const part of parts) fixed += part.getBoundingClientRect().width;
    const extent = document.createRange();
    extent.selectNodeContents(exercise);
    const natural = extent.getBoundingClientRect().width;
    const messageRate = compactDrawn.current ? 0 : twin.getBoundingClientRect().width + gap;
    const next = stripLayout(strip.clientWidth, { fixed, exercise: natural, messageRate, mesh: null });
    const was = shown.current;
    if (was !== null && shallowEqual(next, was)) return;
    // A finding, never a layout (R2; OD42 3): even with every form taken and the exercise gone, the parts overrun the strip.
    if (import.meta.env.DEV && next.short && !was?.short) {
      console.warn(`The status strip is short: with the exercise gone (its floor ${EXERCISE_FLOOR_PX} px) the parts left still overrun it (R2).`);
    }
    shown.current = next;
    setForms(next);
  }, []);
  useLayoutEffect(() => {
    compactDrawn.current = compact;
    measure();
  }, [compact, measure]);
  const stripRef = useCallback(
    (strip: HTMLElement | null) => {
      element.current = strip;
      if (!strip) return;
      const sizes = new ResizeObserver(measure);
      sizes.observe(strip);
      const words = new MutationObserver(measure);
      words.observe(strip, { subtree: true, childList: true, characterData: true });
      // A face loads: read again in it, as the label layer measures again (`LabelLayer`), and once all have come. A face the
      // first reading's own layout asked for is not yet in `ready`'s set, so its load is heard through `loadingdone`.
      let live = true;
      document.fonts.addEventListener('loadingdone', measure);
      void document.fonts.ready.then(() => {
        if (live) measure();
      });
      measure();
      return () => {
        live = false;
        sizes.disconnect();
        words.disconnect();
        document.fonts.removeEventListener('loadingdone', measure);
        element.current = null;
      };
    },
    [measure],
  );
  return { stripRef, twinRef, forms };
}

/**
 * The status strip (design §4.3; main §7.6), left to right (S10): the wordmark and exercise, the mission clock with the Zulu
 * date-time group, its play state, rate and time chip, the custody summary, the fleet, the message rate and the alerts bell:
 * the first half of the five-second test, how many vehicles are held. The Keys button stands at the tool rail's foot (OD42
 * 3; design §3.1's sketch). The custody figure is set in the largest type (20 px); amber when short; in the Truth lens the
 * evaluator's count, styled as the evaluator's and saying so. When it falls short as the timeline plays, it pulses once in
 * amber. A click selects the next unheld track, cycling. Where the strip does not show the exercise's whole name (below
 * 1500 px, the scenario alone; cut behind its ellipsis; or gone from the row under its floor, R2's last step), SKEIN's
 * tooltip names it in full. A screen reader meets the full name once in every form: in the name's own words, which stay in
 * the strip, visually hidden once gone as the folded message rate is; or, where the compact layout shortens them to the
 * scenario's name, as the strip's own name (the page's banner landmark), the short words then not read again.
 */
export function Hud() {
  const session = useStore((s) => s.session);
  const lens = useStore((s) => s.lens);
  const playing = useStore((s) => s.playing);
  // At the run's last tick nothing plays, though the rate is kept for a seek back: the rate chip shows it, as the play control
  // does (Task 12d B3).
  const ended = useStore(runEnded);
  const rate = useStore((s) => s.rate);
  // The session's UTC start: the DTG beside the clock is the clock's own tick from it (ruling 5, C11), never a second clock.
  const epochMs = useStore((s) => s.epochMs);
  const epochIgnored = useStore((s) => s.epochIgnored);
  const compact = useCompact();
  // R2: what gives way when the strip lacks room, measured on the strip.
  const { stripRef, twinRef, forms: crowding } = useStripForms(compact);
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
  // Its `PULSE_MS` from the commit that applies the class, not from the sample that asks for it (`usePulse`).
  const [pulse, startPulse] = usePulse();
  const truth = lens === 'truth';
  const n = truth ? f.evaluator : f.held;

  // The count the exercise declares: scenario metadata, not something the station senses.
  const declared = session?.scenario.vehicles.count ?? 0;

  // A figure falling short pulses once (spec §9 rule 8), in the attention colour: red is kept for a
  // track dropped. Compared at every sample, so a fall right after a seek still counts. A new key restarts the pulse if one
  // is still running.
  useEffect(() => {
    const sample: FigureSample = { n, lens, jumps: jumps.current };
    const dropped = fell(previous.current, sample, declared);
    previous.current = sample;
    if (dropped) startPulse();
  }, [n, lens, f.tick, jumps, declared, startPulse]);

  if (!session) return null;
  const figure = custodyFigure({ lens, held: f.held, evaluator: f.evaluator, unheld: f.unheld, declared, custody: session.custody });
  // Short in the operator's figure (Picture, View as): why, beside the figure, from the same sample.
  const breakdown = custodyBreakdown({ lens, held: f.held, unheld: f.unheld, declared });
  // Nothing to select in Truth (the figure counts vehicles) or with every track held.
  const inert = truth || f.unheld === 0;
  const exercise = exerciseName(session.scenario.name, compact);
  const [rateText, rateTitle] = [messageRateText(f.perDrone), messageRateTitle(f.perDrone)];
  // Before the strip's first reading, the message rate as the layout has always placed it, and the exercise uncapped.
  const folded = crowding ? crowding.messageRate === 'folded' : compact;
  // The exercise gives way first, to its floor, its whole name on its tooltip; under its floor, last of all, it leaves the
  // row (OD42 3), still read out.
  const exerciseForm = crowding?.exercise ?? 'whole';
  const gone = exerciseForm === 'gone';
  const exerciseCap = crowding && !gone ? { maxWidth: crowding.exercisePx } : undefined;
  // SKEIN names the exercise whenever the strip does not show its whole name.
  const brandTitle = exerciseForm !== 'whole' || exercise.text !== exercise.title ? exercise.title : undefined;
  // A screen reader meets the full name once (Task 12b review M9). Where the strip's words hold it, whole, cut behind the
  // ellipsis or visually hidden once gone, they are its one source; where the compact layout shortens them to the scenario's
  // name, the strip's own name carries it in full and the short words are not read again.
  const shortened = exercise.text !== exercise.title;
  return (
    <header className="status-strip" ref={stripRef} aria-label={shortened ? exercise.title : undefined}>
      <strong className="brand" data-strip="fixed" title={brandTitle}>
        SKEIN
      </strong>
      <span className={gone ? 'exercise visually-hidden' : 'exercise'} data-form={exerciseForm} title={exercise.title} style={exerciseCap} aria-hidden={shortened || undefined}>
        {exercise.text}
      </span>
      <span className="mission-time" data-strip="fixed">
        <span className="clock mono" data-testid="clock">
          {formatClock(tick, session.tickHz)}
        </span>
        <span className="dtg mono" data-testid="dtg" title={dtgTitle(epochMs, tick, session.tickHz, epochIgnored)}>
          {dtg(epochMs, tick, session.tickHz, compact)}
        </span>
        <span className="rate-chip" data-testid="rate-chip" title={ended ? 'The run is complete: nothing plays' : playing ? 'Playing' : 'Paused'}>
          {playing && !ended ? <PlayIcon /> : <PauseIcon />}
          {rate / session.tickHz}×
        </span>
        <TimeChip />
      </span>
      <span className="spacer" />
      <span className="custody-summary" data-strip="fixed">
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
      <FleetBar counts={f} total={session.drones} rate={folded ? `${rateText}: ${rateTitle}` : undefined} />
      {/*
       * Folded (always below 1500 px, design §3.2; then wherever R2 folds it), the rate leaves the row, no gap kept for it,
       * into the fleet bar's tooltip; it is still read out. Its twin, never seen nor read out, keeps its width to measure.
       */}
      <span className={folded ? 'message-rate visually-hidden' : 'message-rate'} data-testid="message-rate" data-form={folded ? 'folded' : 'shown'} title={rateTitle}>
        {rateText}
      </span>
      <span className="message-rate-twin" aria-hidden="true" ref={twinRef}>
        {rateText}
      </span>
      <Bell />
    </header>
  );
}
