import { useMemo } from 'react';
import { cellCenter } from '../scene/searchGrid';
import { useStore } from '../state/store';
import type { Activity, Alternative, Claim, MissionArea, SessionInfo, SimEvent } from '../transport/types';
import { formatClock } from './format';
import { agoText, alternativeText, areaAt, choiceOf, reasonText, scoreOf, slotName } from './reasonText';
import { Sparkline } from './Sparkline';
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

/** The mission areas at `tick`: the scenario's, and the watch areas the operator drew by then (spec §7.5). */
function areasAt(session: SessionInfo, events: SimEvent[], tick: number): MissionArea[] {
  const areas = [...(session.scenario.areas ?? [])];
  for (const e of events) {
    if (e.tick > tick) break;
    if ('OperatorInput' in e.kind && 'AddWatchArea' in e.kind.OperatorInput) areas.push(e.kind.OperatorInput.AddWatchArea);
  }
  return areas;
}

/** Who else holds an option's slot, by the claims the drone knows: why a better score may not be taken. */
function heldBy(alt: Alternative, claims: Claim[], me: number): number | null {
  if (!('Hold' in alt)) return null;
  const s = alt.Hold.slot;
  const c = claims.find(
    (k) => k.slot && k.slot.track.origin === s.track.origin && k.slot.track.seq === s.track.seq && k.slot.index === s.index,
  );
  return c && c.holder !== me ? c.holder : null;
}

/**
 * A drone's decision record (spec §6.7, §7.4): its activity, current slot, height above ground and
 * speed; "Why?": the reason for its last change and how long ago, then the options it weighed at
 * its latest allocation round, best first, each with its factors (D12), the one it carries out
 * marked (the row at `chosen`, not the top one); the claims it knows; and its filter's NIS since
 * the selection. The activity is the drone's own record, drone state rather than station
 * knowledge (plan departure 5). Figures change at the query's 2 Hz.
 */
export function DronePanel({ id }: { id: number }) {
  const info = useStore((s) => (s.droneInfo?.id === id ? s.droneInfo : null));
  const nis = useStore((s) => s.nisSamples);
  const session = useStore((s) => s.session)!;
  const showFootprint = useStore((s) => s.showFootprint);
  const toggleFootprint = useStore((s) => s.toggleFootprint);
  // The View-as stage draws the drone query alone, so no footprint there to show.
  const viewing = useStore((s) => s.lens === 'view');
  // The tick and the event log at 2 Hz: a frame carrying events does not re-render the panel.
  const tick = useSampled(() => useStore.getState().curr?.tick ?? 0, 2);
  const events = useSampled(() => useStore.getState().events, 2);
  const areas = useMemo(() => areasAt(session, events, tick), [session, events, tick]);
  if (!info) {
    return (
      <header className="panel-head">
        <h2>D{id}</h2>
        <span className="muted">asking…</span>
      </header>
    );
  }
  const r = info.record;
  const choice = choiceOf(r);
  const where = (cell: number) => areaAt(areas, cellCenter(cell, session.search)) ?? `cell ${cell}`;
  const best = Math.max(1e-9, ...r.alternatives.map(scoreOf));
  return (
    <>
      <header className="panel-head">
        <h2>D{id}</h2>
        <span className={`chip ${r.activity.toLowerCase()}`} data-testid="activity">
          {CHIP[r.activity]}
        </span>
      </header>
      <p className="facts">
        {r.slot && <span>{slotName(r.slot)}</span>}
        <span>{Math.round(info.agl)} m AGL</span>
        <span>{Math.round(Math.hypot(info.vel.e, info.vel.n))} m/s</span>
      </p>
      <section>
        <h3>Why?</h3>
        <p data-testid="reason">
          {reasonText(r.reason, r.activity)}{' '}
          <span className="muted">
            · {agoText((tick - r.last_change_tick) / session.tickHz)} ({formatClock(r.last_change_tick, session.tickHz)})
          </span>
        </p>
        <p className="muted small">Options weighed at its latest allocation round (once a second), best first</p>
        <ol className="alternatives" data-testid="alternatives">
          {r.alternatives.map((alt, i) => {
            const score = scoreOf(alt);
            const text = alternativeText(alt, where);
            const chosen = i === choice.index;
            const holder = heldBy(alt, r.claims, id);
            const cls = chosen ? (choice.current ? 'chosen' : 'chosen stale') : '';
            return (
              <li key={i} className={cls}>
                <span className="what">
                  <span className="mark" aria-hidden="true">
                    {chosen ? (choice.current ? '▸' : '▹') : ''}
                  </span>
                  {text.what}
                  {holder !== null && <span className="muted"> · D{holder} holds it</span>}
                </span>
                <span className="score">{score.toFixed(2)}</span>
                <span className="bar" style={{ width: `${Math.max(2, Math.round((BAR_PX * score) / best))}px` }} />
                <span className="factors">{text.factors}</span>
              </li>
            );
          })}
        </ol>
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
                {c.slot ? slotName(c.slot) : 'no slot'} → D{c.holder} · bid {c.bid.toFixed(2)}
              </li>
            ))}
          </ul>
        </details>
      </section>
      <section>
        <h3>Filter</h3>
        <p className="nis">
          NIS {r.nis === null ? '—' : r.nis.toFixed(1)} <Sparkline values={nis} label="NIS since selected" />{' '}
          <span className="muted small">since selected</span>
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
