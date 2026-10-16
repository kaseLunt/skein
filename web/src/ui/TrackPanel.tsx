import { useLayoutEffect, useMemo, useRef } from 'react';
import { flyTo } from '../scene/CameraRig';
import { ellipseInto } from '../scene/ellipse';
import { LINE_PX } from '../scene/lineWidths';
import { answersKey, cardInfo, standsStill } from '../state/queryRule';
import type { TrackSelection } from '../state/selection';
import { type SkeinState, noticeTrackName, refusedAtEnd, runEnded, shownSelectionOf, useStore } from '../state/store';
import { trackPriorityInput } from '../transport/inputs';
import { CardActions, CardHead, CardSection, Facts } from './Card';
import { formatClock } from './format';
import { CenterOnIcon } from './icons';
import { pendingForTrack, priorityButton, priorityWords } from './intent';
import { FIGURE_HZ } from './rates';
import { RUN_ENDED_TITLE } from './refusal';
import { SymbolGlyph, trackInk } from './SymbolGlyph';
import { trackCard } from './trackCard';
import type { HistoryLine } from './trackHistory';
import { trackHigh } from './trackSnapshot';
import { shallowEqual, useSampled } from './useSampled';

/** What a high priority is, and the key that sets it: an operator input, sent through the ground station. */
const PRIORITY_TITLE = 'Two custody slots while high: an operator input, sent through the ground station (H)';
/** Why View as sends none: the drone's own record is no place to give the ground station an order (design §5). */
const FROM_PICTURE = 'High priority is set from the operator picture: press 1 to return to it';
/** The View-as card's action: back to the operator's own lens, the selection kept, where an order is given (review m-4). */
const TO_PICTURE = 'Return to the operator picture, where high priority is set (1)';

/**
 * Set the selected track to high priority, or clear it (spec §7.5: a high-priority track has two
 * custody slots), by the flag the latest frame shows. Sent through the ground station and pending
 * until it applies it; while one is pending for the track, nothing more is sent (the button says
 * Pending…). Sent for the track the card shows, the one holding the station number the selection was
 * made on (`shownSelectionOf`). Without a selected track, or with one the picture does not hold at the time shown,
 * or at the run's last tick, a notice says why nothing was sent, in the operator's words (#10), naming
 * the track as every notice does (`noticeTrackName`: the station number it was selected under, F38). Under
 * View as nothing is sent, and the notice says where it is set: the card there is the drone's own
 * record, which names no station track (design §5).
 */
export function toggleHighPriority(): void {
  const s = useStore.getState();
  const { selection, curr, sendInput } = s;
  if (selection?.kind !== 'track') {
    s.showToast('High priority needs a selected track');
    return;
  }
  if (s.lens === 'view') {
    s.showToast(FROM_PICTURE);
    return;
  }
  // The track the card shows (`shownSelectionOf`, the one rule): its station number's at the tick shown, never another's.
  const shown = shownSelectionOf(s);
  const id = shown?.kind === 'track' ? { origin: shown.origin, seq: shown.seq } : null;
  if (!curr || (id !== null && waitingFor(s, id.origin, id.seq))) return;
  const high = id === null ? null : trackHigh(curr, id.origin, id.seq);
  if (id === null || high === null) {
    s.showToast(`High priority refused: ${noticeTrackName(s, selection)} is not in the operator picture at the time shown`);
    return;
  }
  if (runEnded(s)) {
    s.showToast(refusedAtEnd('High priority'));
    return;
  }
  void sendInput(trackPriorityInput(id, !high));
}

/** Whether a priority input for track (origin, seq), as the frame shown names it, is pending. */
function waitingFor(s: SkeinState, origin: number, seq: number): boolean {
  return pendingForTrack(s.pending, s.events, origin, seq, s.curr?.tick ?? 0);
}

/** The glyph's box, px, and the room its 2σ ellipse's major axis fills. */
const GLYPH_PX = 80;
const GLYPH_REACH = 36;

/** The 2σ ellipse, north up, scaled so its major axis fills the box. */
function EllipseGlyph({ cee, cen, cnn }: { cee: number; cen: number; cnn: number }) {
  const e = ellipseInto({ major: 0, minor: 0, angle: 0 }, cee, cen, cnn, 2);
  const scale = GLYPH_REACH / Math.max(e.major, 1e-6);
  const half = GLYPH_PX / 2;
  return (
    <svg className="ellipse-glyph" width={GLYPH_PX} height={GLYPH_PX} viewBox={`${-half} ${-half} ${GLYPH_PX} ${GLYPH_PX}`} aria-label="2σ ellipse, north up">
      {/* The angle is counter-clockwise from east; SVG's y runs down, so the rotation is negated. */}
      <ellipse
        rx={e.major * scale}
        ry={Math.max(e.minor * scale, 1)}
        transform={`rotate(${(-e.angle * 180) / Math.PI})`}
        fill="none"
        strokeWidth={LINE_PX.ellipse}
      />
    </svg>
  );
}

/** A history list, newest first, each line at its time in mission time; `none` when the log holds no line. */
function History({ lines, hz, none, testId }: { lines: HistoryLine[]; hz: number; none: string; testId?: string }) {
  if (lines.length === 0) return <p className="muted small">{none}</p>;
  return (
    <ul className="history" data-testid={testId}>
      {lines.map((h, i) => (
        <li key={i}>
          <span className="muted">{formatClock(h.tick, hz)}</span> {h.text}
        </li>
      ))}
    </ul>
  );
}

/** What the card's eyebrow says a track is: a vehicle on the ground, its affiliation unknown (content boundary). */
const EYEBROW = 'Track · ground vehicle';

/**
 * An operator track's card (design §4.7, F20; spec §7.4), from summary to detail, ending on its actions (L6): the header
 * (the map's symbol, `T039`, HIGH and the condition its list row reads, how fresh its estimate is); a summary that says who
 * holds it, since when, and how it moves; eight facts, Truth adding the evaluator's vehicle; its covariance, custody history
 * and identity. It says "custodians" rather than "contributing drones": the fusion sources are not exported (Appendix A.6),
 * and the custodians come from the custody links by the one holder rule (`holders.ts`). Its action is the operator's high
 * priority (§7.5), the one filled button (F22), set or cleared with it or `H` and pending until the ground station applies
 * it; then a quiet Center on. Under View as it is the viewed drone's own record of the track, by its own identity, and sends
 * nothing: its action returns to the operator picture (design §5; review m-4). Its words and facts come from `trackCard`;
 * its figures change once a second (`FIGURE_HZ`, D4), its custodian's NIS among them, though that query lands twice a second.
 */
export function TrackPanel({ selection }: { selection: TrackSelection }) {
  // Live, as a click reads them, for the track that shows the selection at the tick shown (`shownSelectionOf`, the one
  // rule): whether a priority input for it is pending, and its HIGH flag.
  const sent = useStore((s) => {
    const shown = shownSelectionOf(s);
    return shown?.kind === 'track' && waitingFor(s, shown.origin, shown.seq);
  });
  const liveHigh = useStore((s) => {
    const shown = shownSelectionOf(s);
    return shown?.kind === 'track' && trackHigh(s.curr, shown.origin, shown.seq) === true;
  });
  // Paused, a pending order says it applies on play (Task 12d B2); at the run's end the button is off (B3).
  const playing = useStore((s) => s.playing);
  const ended = useStore(runEnded);
  const lens = useStore((s) => s.lens);
  const viewDrone = useStore((s) => s.viewDrone);
  const coordFormat = useStore((s) => s.coordFormat);
  const setLens = useStore((s) => s.setLens);
  // Which answers the card shows (`answersKey`): a change reads its figures again at once (the custodian's first answer, an
  // answer about another custodian after a handover, the answers a seek drops, a lens switch, and every landing, so an
  // unheld track's card, which holds no answer, shows the tick a seek lands on at once too).
  const answers = useStore((s) => answersKey(s));
  const session = useStore((s) => s.session)!;
  // After the Operator picture action the focus goes to the card's heading (the controller's ruling): the button turns into
  // Set high priority, an order a second press must not send, and the heading, focused once the card shows the operator's
  // record, names it anew under the "Operator picture" caption. In the commit's own task, before another key can arrive.
  const toHeading = useRef(false);
  useLayoutEffect(() => {
    if (!toHeading.current || lens === 'view') return;
    toHeading.current = false;
    document.querySelector<HTMLElement>('[data-testid="panel"]:not([hidden]) h2')?.focus({ preventScroll: true });
  }, [lens]);
  // The frame, the log, the View-as query and the custodian's query once a second: a frame carrying events, or a later
  // answer from the same custodian, does not re-render the card. The custodian's answer only at the tick it answers for
  // (`usableInfo`): no stale NIS after a seek; and paused, only the paused tick's (`cardInfo`), so the NIS asks until it
  // lands and then holds still, never an earlier tick's figure that then changes (Task 12d B4; `answers` reads it at once).
  // Sampled at once when the HIGH flag changes (the station applied an input), so
  // the chip and the slot line change with the button (`priorityButton`) before the next paint; and when its answers change
  // (`answers`), a lens switch among them, so no word of the lens before outlives it.
  const sampled = useSampled(
    () => {
      const s = useStore.getState();
      return { curr: s.curr, events: s.events, viewResult: s.viewResult, info: cardInfo(s.droneInfo, s.curr, standsStill(s)) };
    },
    FIGURE_HZ,
    shallowEqual,
    `${liveHigh}:${answers}`,
  );
  const info = sampled.info;
  const card = useMemo(() => trackCard(selection, { ...sampled, lens, viewDrone, coordFormat, info }, session), [selection, sampled, lens, viewDrone, coordFormat, info, session]);
  const own = card.source === 'own';
  const button = priorityButton({ sent, sampled: { high: own ? liveHigh : card.high }, liveHigh });
  const action = priorityWords(button, playing);
  const glyph = card.glyph && <SymbolGlyph cell={card.glyph.cell} ink={trackInk(card.glyph.age)} size={28} />;
  const chips = card.chips.map((c) => (
    <span key={c.text} className={`chip ${c.tone}`}>
      {c.text}
    </span>
  ));
  const head = <CardHead glyph={glyph} name={card.name} eyebrow={EYEBROW} chips={chips} fresh={card.fresh ?? undefined} />;
  if (!card.found) {
    return (
      <>
        {head}
        {card.summary && (
          <p className="card-summary muted" data-testid="summary">
            {card.summary}
          </p>
        )}
      </>
    );
  }
  const hz = session.tickHz;
  return (
    <>
      {head}
      <p className="card-summary" data-testid="summary" title={card.summaryTitle ?? undefined}>
        {card.summary}
      </p>
      <Facts facts={card.facts} />
      {card.covariance && (
        <CardSection title="Covariance">
          <div className="covariance">
            <EllipseGlyph cee={card.covariance.cee} cen={card.covariance.cen} cnn={card.covariance.cnn} />
            <p>
              σ {card.covariance.major.toFixed(1)} × {card.covariance.minor.toFixed(1)} m
              <br />
              <span className="muted small">2σ ellipse, north up</span>
            </p>
          </div>
        </CardSection>
      )}
      {card.history && (
        <CardSection title="Custody history">
          {/* The log records custody takes (wins, renumber carries and regains) and handoffs, not releases: a drone listed
              may have let go since (M2a Task 15, U10). */}
          <p className="muted small">Custody takes, newest first (releases are not logged)</p>
          <History lines={card.history} hz={hz} none="none logged" testId="history" />
        </CardSection>
      )}
      {card.identity && (
        <CardSection title="Identity">
          <History lines={card.identity} hz={hz} none="no change since confirmed" />
        </CardSection>
      )}
      {/* The slots are the engine's, as the Custodians fact counts them. */}
      {card.highLine && (
        <p className="high-line" data-testid="high-line">
          {card.highLine}
        </p>
      )}
      {/*
       * The operator's priority for this track (spec §7.5), the card's one operator input (F22): sent through the ground
       * station and pending until it applies it (§2). Under View as, a quiet return to the operator picture in its place, the
       * selection kept: the drone's own record sends no order (design §5; review m-4). Then the camera's move, quiet: it
       * orders nothing.
       */}
      <CardActions>
        {own ? (
          <button
            type="button"
            className="btn quiet"
            data-testid="operator-picture"
            title={TO_PICTURE}
            onClick={() => {
              toHeading.current = true;
              setLens('picture');
            }}
          >
            Operator picture
          </button>
        ) : (
          // While its order pends it is unavailable, never removed from the focus order: `aria-disabled`, not `disabled`, so
          // the focus stays on it (R1; E12), and a press returns at once, sending nothing. At the run's end it is off as Watch
          // area is, in the same words (Task 12d B3): a press then goes to the refusal, which says why and sends nothing.
          <button
            type="button"
            className="btn filled"
            data-testid="high-priority"
            aria-disabled={button === 'pending' || ended || undefined}
            onClick={() => {
              if (button !== 'pending') toggleHighPriority();
            }}
            title={ended ? RUN_ENDED_TITLE : PRIORITY_TITLE}
          >
            {action}
          </button>
        )}
        <button type="button" className="btn quiet" data-testid="center-on" aria-label={`Center on ${card.name}`} title={`Center the view on ${card.name} (F)`} onClick={() => flyTo({ kind: 'selection' })}>
          <CenterOnIcon /> Center on
        </button>
      </CardActions>
    </>
  );
}
