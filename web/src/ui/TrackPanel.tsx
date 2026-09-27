import { useMemo } from 'react';
import { ellipseInto } from '../scene/ellipse';
import { LINE_PX } from '../scene/lineWidths';
import { FRESH_S, STALE_S, staleness } from '../scene/palette';
import { useStore } from '../state/store';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import { trackPriorityInput } from '../transport/inputs';
import { formatClock } from './format';
import { pendingForTrack } from './intent';
import { trackHistory } from './trackHistory';
import { custodyText, trackSnapshot } from './trackSnapshot';
import { shallowEqual, useSampled } from './useSampled';

/**
 * Set the selected track to high priority, or clear it (spec §7.5: a high-priority track has two
 * custody slots), by the flag the latest frame shows. Sent through the ground station and pending
 * until it applies it; while one is pending for the track, nothing more is sent.
 */
export function toggleHighPriority(): void {
  const { selection, curr, pending, sendInput } = useStore.getState();
  if (selection?.kind !== 'track' || !curr || pendingForTrack(pending, selection.origin, selection.seq)) return;
  const t = curr.tracks;
  for (let o = 0; o + TRACK_STRIDE <= t.length; o += TRACK_STRIDE) {
    if (t[o + TRACK.origin] !== selection.origin || t[o + TRACK.seq] !== selection.seq) continue;
    void sendInput(trackPriorityInput(selection, t[o + TRACK.high] !== 1));
    return;
  }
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
 * with the button or `H`, pending until the ground station applies it. Figures change at 2 Hz.
 */
export function TrackPanel({ origin, seq }: { origin: number; seq: number }) {
  // The track and whether a priority input for it is pending, sampled together: once the station
  // applies the input, the button leaves "Pending…" in the same sample the HIGH flag and its slots
  // change, never showing the old flag in between.
  const t = useSampled(
    () => {
      const s = useStore.getState();
      return { ...trackSnapshot(s.curr, origin, seq), waiting: pendingForTrack(s.pending, origin, seq) };
    },
    2,
    shallowEqual,
  );
  // At once when sent: the press is answered without waiting for the next sample.
  const sent = useStore((s) => pendingForTrack(s.pending, origin, seq));
  const waiting = sent || t.waiting;
  // The tick and the event log at 2 Hz: a frame carrying events does not re-render the panel.
  const tick = useSampled(() => useStore.getState().curr?.tick ?? 0, 2);
  const events = useSampled(() => useStore.getState().events, 2);
  const info = useStore((s) => s.droneInfo);
  const session = useStore((s) => s.session)!;
  const name = `T${origin}.${seq}`;
  const history = useMemo(() => trackHistory(events, { origin, seq }, 6, tick), [events, origin, seq, tick]);
  if (!t.found) {
    return (
      <>
        <header className="panel-head">
          <h2>{name}</h2>
        </header>
        <p className="muted">Not in the operator picture at this tick.</p>
      </>
    );
  }
  const sigma = ellipseInto({ major: 0, minor: 0, angle: 0 }, t.cee, t.cen, t.cnn, 1);
  const short = t.holding < t.slots;
  return (
    <>
      <header className="panel-head">
        <h2>{name}</h2>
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
        <p data-testid="track-nis">
          {info && t.custodians ? `NIS ${info.record.nis === null ? '—' : info.record.nis.toFixed(1)} at D${info.id}, now` : 'No custodian to ask'}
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
        <button type="button" data-testid="high-priority" disabled={waiting} onClick={toggleHighPriority} title="H">
          {waiting ? 'Pending…' : t.high ? 'Clear high priority' : 'Set high priority'}
        </button>
      </footer>
    </>
  );
}
