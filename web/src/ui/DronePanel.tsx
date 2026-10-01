import { useMemo } from 'react';
import { cellCenter } from '../scene/searchGrid';
import { usableInfo } from '../state/queryRule';
import { useStore } from '../state/store';
import type { Activity } from '../transport/types';
import { formatClock } from './format';
import { appliedAreas } from './intent';
import { NIS_95, nisBoundText, nisTitle } from './nis';
import { ChosenEarlierIcon, ChosenIcon } from './icons';
import { FIGURE_HZ } from './rates';
import { type Choice, type WhyRow, agoText, areaAt, choiceOf, reasonText, scoreOf, slotName, speedText, whyRows } from './reasonText';
import { Sparkline } from './Sparkline';
import { droneCardNames } from './trackNames';
import { useSampled } from './useSampled';

const CHIP: Record<Activity, string> = {
  Idle: 'IDLE',
  Patrol: 'PATROL',
  Search: 'SEARCH',
  Custody: 'CUSTODY',
  Handover: 'HANDOVER',
};

/** The widest score bar, px: the best option's. */
const BAR_PX = 120;

/** One option of the WHY list: what it is, its score and bar, its factors; the chosen one marked. */
function OptionRow({ row, choice, best }: { row: WhyRow; choice: Choice; best: number }) {
  const cls = row.chosen ? (choice.current ? 'chosen' : 'chosen stale') : '';
  return (
    <li className={cls}>
      <span className="what">
        <span className="mark" aria-hidden="true">
          {row.chosen ? choice.current ? <ChosenIcon /> : <ChosenEarlierIcon /> : null}
        </span>
        {/* The mark in words, for assistive technology: the icon is hidden from it. */}
        {row.chosen && <span className="visually-hidden">{choice.current ? 'Chosen: ' : 'Chosen that round: '}</span>}
        {row.what}
        {row.heldBy !== null && <span className="muted"> · held by D{row.heldBy}</span>}
      </span>
      <span className="score">{row.score.toFixed(2)}</span>
      <span className="bar" style={{ width: `${Math.max(2, Math.round((BAR_PX * row.score) / best))}px` }} />
      <span className="factors">{row.factors}</span>
    </li>
  );
}

/**
 * A drone's decision record (spec §6.7, §7.4): its activity, current slot, height above ground and
 * speed; "Why?": the reason for its last change and how long ago, then the options it weighed at
 * its latest allocation round, each with its factors (D12): the one it carries out first and marked,
 * then the rest best first, and apart those another drone holds (`whyRows`, cold visitor #3); the
 * claims it knows; and its filter's NIS since
 * the selection. The activity is the drone's own record, drone state rather than station
 * knowledge (plan departure 5). Its tracks are named by the station number each links to (F38),
 * and under View as by the drone's own identities alone (M16). Figures change at the query's 2 Hz.
 */
export function DronePanel({ id }: { id: number }) {
  // The query only at the tick it answers for (`usableInfo`); after a seek, "asking…" until it lands.
  const info = useStore((s) => (s.droneInfo?.id === id ? usableInfo(s.droneInfo, s.curr) : null));
  const nis = useStore((s) => s.nisSamples);
  const session = useStore((s) => s.session)!;
  const showFootprint = useStore((s) => s.showFootprint);
  const toggleFootprint = useStore((s) => s.toggleFootprint);
  // The View-as stage draws the drone query alone, so no footprint there to show, and no station number to name a track.
  const viewing = useStore((s) => s.lens === 'view');
  // The tick and the event log at 2 Hz: a frame carrying events does not re-render the panel.
  const tick = useSampled(() => useStore.getState().curr?.tick ?? 0, FIGURE_HZ);
  const events = useSampled(() => useStore.getState().events, FIGURE_HZ);
  // The mission areas at the tick: the scenario's, and the watch areas the operator drew by then (spec §7.5).
  const areas = useMemo(() => [...(session.scenario.areas ?? []), ...appliedAreas(events, tick)], [session, events, tick]);
  if (!info) {
    return (
      <header className="panel-head">
        <h2 className="mono" tabIndex={-1}>D{id}</h2>
        <span className="muted">asking…</span>
      </header>
    );
  }
  const r = info.record;
  const name = droneCardNames(viewing, info);
  const choice = choiceOf(r, name);
  const where = (cell: number) => areaAt(areas, cellCenter(cell, session.search)) ?? `cell ${cell}`;
  const best = Math.max(1e-9, ...r.alternatives.map(scoreOf));
  const speed = speedText(info);
  const place = { where, center: (cell: number) => cellCenter(cell, session.search), from: { e: info.pos.e, n: info.pos.n } };
  const { options, held } = whyRows(r, id, choice, place, name);
  return (
    <>
      <header className="panel-head">
        <h2 className="mono" tabIndex={-1}>D{id}</h2>
        <span className={`chip ${r.activity.toLowerCase()}`} data-testid="activity">
          {CHIP[r.activity]}
        </span>
      </header>
      <p className="facts">
        {r.slot && <span>{slotName(r.slot, name)}</span>}
        <span>{Math.round(info.agl)} m AGL</span>
        <span data-testid="speed" title={speed.title ?? undefined}>
          {speed.text}
        </span>
      </p>
      <section>
        <h3>Why?</h3>
        <p data-testid="reason">
          {reasonText(r.reason, r.activity, name)}{' '}
          <span className="muted">
            · {agoText((tick - r.last_change_tick) / session.tickHz)} ({formatClock(r.last_change_tick, session.tickHz)})
          </span>
        </p>
        <p className="muted small">Options weighed at its latest allocation round (once a second): its choice, then the rest best first</p>
        <div data-testid="alternatives">
          <ol className="alternatives">
            {options.map((row) => (
              <OptionRow key={row.index} row={row} choice={choice} best={best} />
            ))}
          </ol>
          {held.length > 0 && (
            <>
              <p className="muted small held-caption" data-testid="held-options">
                Held by another drone: taken only by outbidding it
              </p>
              <ol className="alternatives held">
                {held.map((row) => (
                  <OptionRow key={row.index} row={row} choice={choice} best={best} />
                ))}
              </ol>
            </>
          )}
        </div>
        {choice.note && (
          <p className="note" data-testid="choice-note">
            {choice.note}
          </p>
        )}
      </section>
      <section>
        <h3>Knows</h3>
        <details>
          <summary>
            {r.claims.length} {r.claims.length === 1 ? 'claim' : 'claims'}
          </summary>
          <ul className="claims">
            {r.claims.map((c, i) => (
              <li key={i}>
                {c.slot ? slotName(c.slot, name) : 'no slot'} → D{c.holder} · bid {c.bid.toFixed(2)}
              </li>
            ))}
          </ul>
        </details>
      </section>
      <section>
        <h3>Filter</h3>
        <p className="nis" data-testid="nis" title={nisTitle(r.nis)}>
          NIS {r.nis === null ? '—' : r.nis.toFixed(1)} <Sparkline values={nis} label="NIS since selected" band={NIS_95} />{' '}
          <span className="muted small">since selected</span>
        </p>
        <p className="muted small" data-testid="nis-bound">
          {nisBoundText()}
        </p>
      </section>
      <footer className="panel-foot">
        <label title={viewing ? 'Not drawn under View as: the stage shows the drone’s own coverage' : undefined}>
          <input type="checkbox" checked={showFootprint} onChange={toggleFootprint} disabled={viewing} data-testid="show-footprint" /> Show
          footprint
        </label>
      </footer>
    </>
  );
}
