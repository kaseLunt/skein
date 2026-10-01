import { useMemo } from 'react';
import { ellipseInto } from '../scene/ellipse';
import { LINE_PX } from '../scene/lineWidths';
import { FRESH_S, STALE_S, staleness } from '../scene/palette';
import { usableInfo } from '../state/queryRule';
import { type SkeinState, refusedAtEnd, runEnded, useStore } from '../state/store';
import { trackPriorityInput } from '../transport/inputs';
import { formatClock } from './format';
import { pendingForTrack, priorityButton } from './intent';
import { NIS_95, nisTitle } from './nis';
import { FIGURE_HZ } from './rates';
import { trackHistory } from './trackHistory';
import { numberIndex, trackName } from './trackNames';
import { custodyText, trackHigh, trackSnapshot } from './trackSnapshot';
import { shallowEqual, useSampled } from './useSampled';

/**
 * Set the selected track to high priority, or clear it (spec §7.5: a high-priority track has two
 * custody slots), by the flag the latest frame shows. Sent through the ground station and pending
 * until it applies it; while one is pending for the track, nothing more is sent (the button says
 * Pending…). Without a selected track, or with one the picture does not hold at the time shown,
 * or at the run's last tick, a notice says why nothing was sent, in the operator's words (#10), naming
 * the track by the station number the log gave it (F38).
 */
export function toggleHighPriority(): void {
  const s = useStore.getState();
  const { selection, curr, sendInput } = s;
  if (selection?.kind !== 'track') {
    s.showToast('High priority needs a selected track');
    return;
  }
  if (!curr || waitingFor(s, selection.origin, selection.seq)) return;
  const high = trackHigh(curr, selection.origin, selection.seq);
  if (high === null) {
    const name = trackName(selection, numberIndex(s.events).at(selection, curr.tick));
    s.showToast(`High priority refused: ${name} is not in the operator picture at the time shown`);
    return;
  }
  if (runEnded(s)) {
    s.showToast(refusedAtEnd('High priority'));
    return;
  }
  void sendInput(trackPriorityInput(selection, !high));
}

/** Whether a priority input for track (origin, seq), as the frame shown names it, is pending. */
function waitingFor(s: SkeinState, origin: number, seq: number): boolean {
  return pendingForTrack(s.pending, s.events, origin, seq, s.curr?.tick ?? 0);
}

/** `2 slots`, `1 slot`. */
const slotsText = (n: number) => `${n} slot${n === 1 ? '' : 's'}`;

/** The glyph's box, px, and the room its 2σ ellipse's major axis fills. */
const GLYPH_PX = 80;
const GLYPH_REACH = 36;
/** The age bar at full length (fresh), px. */
const AGE_BAR_PX = 48;
/** Slower than this, m/s, a track has no heading worth showing. */
const MIN_HEADING_SPEED = 0.5;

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

/**
 * An operator track (spec §7.4): who holds it, counted against its slots, its motion, covariance
 * and age, its custodian's NIS and its custody history from the event log. It says "custodians"
 * rather than "contributing drones": the fusion sources are not exported (design direction,
 * Appendix A.6). The custodians come from the custody links, drone state in every lens (plan
 * departure 5). At its foot, the operator's high priority for the track (§7.5): set or cleared
 * with the button or `H`, pending until the ground station applies it. Named by its station number (F38); one the
 * picture no longer holds, by the number the log last gave it, or its own identity. Figures change at 2 Hz.
 */
export function TrackPanel({ origin, seq }: { origin: number; seq: number }) {
  // Live, as a click reads them: whether a priority input for the track is pending, and its HIGH flag.
  const sent = useStore((s) => waitingFor(s, origin, seq));
  const liveHigh = useStore((s) => trackHigh(s.curr, origin, seq) === true);
  // The figures at 2 Hz, and at once when the HIGH flag changes (the station applied an input), so the
  // HIGH chip and the slot count change with the button (`priorityButton`) before the next paint.
  const t = useSampled(() => trackSnapshot(useStore.getState().curr, origin, seq), FIGURE_HZ, shallowEqual, liveHigh);
  const button = priorityButton({ sent, sampled: t, liveHigh });
  // The tick and the event log at 2 Hz: a frame carrying events does not re-render the panel.
  const tick = useSampled(() => useStore.getState().curr?.tick ?? 0, FIGURE_HZ);
  const events = useSampled(() => useStore.getState().events, FIGURE_HZ);
  // The custodian's query only at the tick it answers for (`usableInfo`): no stale NIS after a seek.
  const info = useStore((s) => usableInfo(s.droneInfo, s.curr));
  const session = useStore((s) => s.session)!;
  const name = trackName({ origin, seq }, t.found ? t.number : numberIndex(events).at({ origin, seq }, tick));
  const history = useMemo(() => trackHistory(events, t.number, 6, tick), [events, t.number, tick]);
  if (!t.found) {
    return (
      <>
        <header className="panel-head">
          <h2 className="mono" tabIndex={-1}>{name}</h2>
        </header>
        <p className="muted">Not in the operator picture at the time shown.</p>
      </>
    );
  }
  const sigma = ellipseInto({ major: 0, minor: 0, angle: 0 }, t.cee, t.cen, t.cnn, 1);
  const short = t.holding < t.slots;
  return (
    <>
      <header className="panel-head">
        <h2 className="mono" tabIndex={-1}>{name}</h2>
        {t.high && <span className="chip high">HIGH</span>}
      </header>
      {t.custodians ? (
        <p className="held" data-testid="held">
          held by {t.custodians}
        </p>
      ) : (
        <p className="attention" data-testid="held">
          unheld
        </p>
      )}
      {/* T4-HP: drones naming one vehicle differently can leave a high-priority track one custodian short; it shows. */}
      <p className={short ? 'attention' : ''} data-testid="custody-count">
        {custodyText(t)}
      </p>
      <p className="facts">
        <span>
          age {t.age.toFixed(1)} s <span className="age-bar" style={{ width: `${Math.round(AGE_BAR_PX * (1 - staleness(t.age)))}px` }} />
        </span>
        <span>{t.age <= FRESH_S ? 'fresh' : t.age >= STALE_S ? 'stale' : 'ageing'}</span>
      </p>
      <p className="facts">
        <span>{t.speed.toFixed(1)} m/s</span>
        <span>heading {t.speed < MIN_HEADING_SPEED ? '—' : `${String(Math.round(t.heading) % 360).padStart(3, '0')}°`}</span>
      </p>
      <section>
        <h3>Covariance</h3>
        <div className="covariance">
          <EllipseGlyph cee={t.cee} cen={t.cen} cnn={t.cnn} />
          <p>
            σ {sigma.major.toFixed(1)} × {sigma.minor.toFixed(1)} m
            <br />
            <span className="muted small">2σ ellipse, north up</span>
          </p>
        </div>
      </section>
      <section>
        <h3>Custodian&apos;s filter</h3>
        {/*
         * D13 (a departure Task 17 records): the custodian's current NIS, not an NIS history. A
         * per-track history would need state the ground station does not keep; the drone panel
         * traces its own NIS since it was selected.
         */}
        <p data-testid="track-nis" title={info && t.custodians ? nisTitle(info.record.nis) : undefined}>
          {info && t.custodians
            ? `NIS ${info.record.nis === null ? '—' : info.record.nis.toFixed(1)} at D${info.id}, now · 95 % bound ${NIS_95.toFixed(2)}`
            : 'No custodian to ask'}
        </p>
      </section>
      <section>
        <h3>Custody history</h3>
        {/* The log records custody wins and handoffs, not releases: a drone listed may have let go since. */}
        <p className="muted small">Custody wins, newest first (releases are not logged)</p>
        <ul className="history" data-testid="history">
          {history.map((h, i) => (
            <li key={i}>
              <span className="muted">{formatClock(h.tick, session.tickHz)}</span> {h.text}
            </li>
          ))}
        </ul>
      </section>
      {/*
       * The operator's priority for this track (spec §7.5), sent through the ground station and
       * pending until it applies it (§2). The slots are the engine's, as the custodian count above.
       */}
      <footer className="panel-foot priority">
        {t.high && <p data-testid="high-line">HIGH PRIORITY · {slotsText(t.slots)}</p>}
        <button type="button" data-testid="high-priority" disabled={button === 'pending'} onClick={toggleHighPriority} title="H">
          {button === 'pending' ? 'Pending…' : button === 'clear' ? 'Clear high priority' : 'Set high priority'}
        </button>
      </footer>
    </>
  );
}
