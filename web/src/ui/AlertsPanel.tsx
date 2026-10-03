import { type CSSProperties, type FocusEvent, useEffect, useLayoutEffect, useRef } from 'react';
import { useStore } from '../state/store';
import { type AlertEntry, type AlertLevel, alertsNow } from './alerts';
import { dtg } from './dtg';
import { formatClock } from './format';
import { goTo } from './goTo';
import { AckIcon, AlertIcon, AttentionIcon, CenterOnIcon, InfoIcon } from './icons';
import { moveFocusIn } from './ListPanel';
import { FIGURE_HZ, PULSE_MS } from './rates';
import { shallowEqual, useSampled } from './useSampled';

const SEVERITY: Record<AlertLevel, typeof AlertIcon> = { alert: AlertIcon, attention: AttentionIcon, info: InfoIcon };
const LEVEL_WORD: Record<AlertLevel, string> = { alert: 'Alert', attention: 'Needs attention', info: 'Info' };
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The queue now, as the panel, the bell and the rail read it (`alertsNow`: one memoized reading per change). */
const read = () => alertsNow(useStore.getState());

/**
 * The bell's and the rail's badge (design §4.3, §4.9; ruling 6): the counted entries and the worst level among them, the
 * worst unacknowledged, sampled at `FIGURE_HZ` and read again at once on an acknowledgment or a seek that lands, so the
 * badge never lags the clock after a paused jump (#13). One hook, so the two never disagree. It carries no name, so no
 * lens changes it. `seeks` is the landings counted when it was read, in the same read: the bell tells a count that rose as
 * the run played from one a seek brought (`Hud`'s `Bell`).
 */
export function useAlertBadge(): { count: number; worst: AlertLevel | null; seeks: number } {
  const acks = useStore((s) => s.acks.size);
  const seeks = useStore((s) => s.seeks);
  return useSampled(
    () => {
      const v = read();
      return { count: v.count, worst: v.worst, seeks: useStore.getState().seeks };
    },
    FIGURE_HZ,
    shallowEqual,
    `${acks}:${seeks}`,
  );
}

/** A seek to an entry's time (design §4.9: "its time seeks there"): paused, as a jump to an event is (F34). */
function seekTo(tick: number): void {
  const s = useStore.getState();
  s.pause();
  void s.seek(tick);
}

/**
 * The Alerts panel (design §4.9; notes §4.1; ruling 6): Active, newest first (holding entries, and those cleared or ended in
 * the last minute), then Earlier. The queue is the operator's in every lens, read at the landed tick and sampled at
 * `FIGURE_HZ` (F37); under View as its rows name tracks by identity (the Lenses constraint). An entry's time seeks there; Go
 * to selects or frames what it names; Acknowledge dims it and lowers the count, never deletes it. A row's icon carries its
 * level by shape and token; its words stay in the text ink. A row new since the panel opened pulses once (C8). The focus
 * never falls to the page (design §10.1): a row that moves between Active and Earlier is mounted again there, and the
 * control that had the focus takes it back; a row gone hands it to the panel's heading.
 */
export function AlertsPanel() {
  const acks = useStore((s) => s.acks.size);
  const lens = useStore((s) => s.lens);
  const seeks = useStore((s) => s.seeks);
  const focusKey = useStore((s) => s.alertFocus);
  const hz = useStore((s) => s.session?.tickHz ?? 10);
  const epochMs = useStore((s) => s.epochMs);
  // Read again at once on an acknowledgment (the row moves to Earlier as the button is pressed), a lens (its names) and a
  // seek that lands; else at `FIGURE_HZ`.
  const view = useSampled(read, FIGURE_HZ, sameJson, `${acks}:${lens}:${seeks}`);
  const body = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  // The rows seen since the panel opened: a key not among them is new, and pulses once (rule 8; C8).
  const seen = useRef<Set<string> | null>(null);
  const fresh = new Set<string>();
  for (const e of view.active) if (seen.current !== null && !seen.current.has(e.key)) fresh.add(e.key);
  useEffect(() => {
    seen.current = new Set([...view.active, ...view.earlier].map((e) => e.key));
  }, [view]);
  // The control that had the focus in the list: its row's key and its role (`data-role`).
  const focused = useRef<{ key: string; role: string } | null>(null);
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    const row = t.closest<HTMLElement>('[data-key]');
    focused.current = row ? { key: row.dataset.key!, role: t.dataset.role ?? '' } : null;
  };
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    const to = e.relatedTarget;
    // Moved elsewhere on purpose: forgotten; within the list, the control it moved to notes itself.
    if (to !== null) {
      if (!body.current?.contains(to as Node)) focused.current = null;
      return;
    }
    // To nothing: a control removed under the focus (its row mounted again elsewhere, refocused at that commit), or one
    // that blurred in place; forgotten if it still stands a frame on and holds no focus.
    const el = e.target as HTMLElement;
    requestAnimationFrame(() => {
      if (el.isConnected && document.activeElement !== el) focused.current = null;
    });
  };
  // A press outside the list (the map, which takes no focus) ends the memory before the focus moves, so a row that moves
  // in the next sample never pulls the focus back from where the operator put it (as the lists do, review n-1).
  useEffect(() => {
    const press = (e: PointerEvent) => {
      if (focused.current !== null && !(e.target instanceof Node && body.current?.contains(e.target))) focused.current = null;
    };
    document.addEventListener('pointerdown', press, true);
    return () => document.removeEventListener('pointerdown', press, true);
  }, []);
  useLayoutEffect(() => {
    const f = focused.current;
    if (f === null || (document.activeElement !== null && document.activeElement !== document.body)) return;
    const row = body.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(f.key)}"]`);
    (row?.querySelector<HTMLElement>(`[data-role="${f.role}"]`) ?? head.current)?.focus();
  }, [view]);
  // A lost mark clicked or a drop jumped to (C7, C16): its row in view and its time focused, then the request cleared.
  useEffect(() => {
    if (focusKey === null) return;
    const row = body.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    row.querySelector<HTMLElement>('.alert-time')?.focus();
    useStore.getState().focusAlert(null);
  }, [focusKey, view]);
  const empty = view.active.length + view.earlier.length === 0;
  return (
    <section className="list-slot alerts-panel" data-testid="alerts-panel" aria-label="Alerts" style={{ '--pulse': `${PULSE_MS}ms` } as CSSProperties}>
      <div className="list-head">
        <h2 ref={head} tabIndex={-1}>
          Alerts
        </h2>
        <span data-testid="alerts-count" title="Active and unacknowledged">
          {view.count}
        </span>
      </div>
      <div ref={body} className="list-body" onFocus={onFocus} onBlur={onBlur} onKeyDown={(e) => moveFocusIn(e.currentTarget, '.alert-time', e)}>
        {empty && <p className="list-note">Nothing flagged</p>}
        {(['active', 'earlier'] as const).map((part) =>
          view[part].length === 0 ? null : (
            <div key={part} className="list-group" role="group" aria-labelledby={`alerts-${part}`}>
              <h3 id={`alerts-${part}`}>
                {part === 'active' ? 'Active' : 'Earlier'} <span>{view[part].length}</span>
              </h3>
              <ul className="alert-rows">
                {view[part].map((e) => (
                  <AlertRow key={e.key} e={e} hz={hz} epochMs={epochMs} onset={fresh.has(e.key)} />
                ))}
              </ul>
            </div>
          ),
        )}
      </div>
    </section>
  );
}

/**
 * An entry (design §4.9; ruling 6): 44 px, two lines. Line 1: its level's icon (shape and token; hollow once acknowledged),
 * its name, the time it became an entry (a click seeks there; the full DTG on its tooltip, ruling 5), then Go to and
 * Acknowledge. Line 2: its reopen count (`×2`) and when it cleared or ended (`CLEARED T+05:40`) as 12 px chips, then its
 * message, truncating: line 1 has no room for them in the 272 px slot (49 px left by a station number, less by a drone's own
 * name under View as). Its words in the text ink, muted once acknowledged, cleared or ended.
 */
function AlertRow({ e, hz, epochMs, onset }: { e: AlertEntry; hz: number; epochMs: number; onset: boolean }) {
  const Icon = SEVERITY[e.level];
  const quiet = e.state !== 'active';
  const ackable = e.state === 'active';
  const closed = e.at === null ? null : `${e.state === 'ended' ? 'ENDED' : 'CLEARED'} ${formatClock(e.at, hz)}`;
  return (
    <li className={`alert-row ${e.state}${onset ? ' onset' : ''}`} data-testid="alert-row" data-key={e.key} data-level={e.level} data-state={e.state}>
      <div className="line1">
        <span className="severity-slot" title={LEVEL_WORD[e.level]}>
          <Icon hollow={e.state === 'acknowledged'} />
          <span className="visually-hidden">{LEVEL_WORD[e.level]}</span>
        </span>
        <span className="alert-name mono">{e.name}</span>
        {/* T+ on the row; the full DTG on the time's tooltip (ruling 5). */}
        <button type="button" className="alert-time mono quiet" data-role="time" title={`Go to this time · ${dtg(epochMs, e.onset, hz)}`} onClick={() => seekTo(e.onset)}>
          {formatClock(e.onset, hz)}
        </button>
        <span className="spacer" />
        <button type="button" className="icon-button quiet" data-role="go" aria-label={`Go to ${e.name}`} title="Go to" disabled={e.go === null} onClick={() => e.go && goTo(e.go)}>
          <CenterOnIcon />
        </button>
        {/* Acknowledged, it stays in the tab order (aria-disabled, as M1.5b's Prev and Next): the focus never drops. */}
        <button
          type="button"
          className="icon-button quiet"
          data-role="ack"
          aria-label={`Acknowledge ${e.name}`}
          title={ackable ? 'Acknowledge' : 'Acknowledged'}
          aria-disabled={!ackable}
          onClick={() => ackable && useStore.getState().ackAlert(e.ackKey)}
        >
          <AckIcon />
        </button>
      </div>
      <div className={quiet ? 'line2 muted' : 'line2'}>
        {e.count > 1 && <span className="chip neutral">×{e.count}</span>}
        {closed !== null && <span className="chip neutral">{closed}</span>}
        <span className="message" title={e.message}>
          {e.message}
        </span>
      </div>
    </li>
  );
}
