import { type CSSProperties, type FocusEvent, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { type SkeinState, useStore } from '../state/store';
import { type AlertEntry, type AlertLevel, type AlertView, alertsNow } from './alerts';
import { commsExtra } from './commsAlerts';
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

/** The queue now, as the panel, the bell and the rail read it (`alertsNow`, with M2a's comms rows: one memoized reading per change). */
const queueNow = (s: SkeinState): AlertView => alertsNow(s, commsExtra(s));

/** The counted Attention entries of `view` (holding, unacknowledged), each by its annunciation (`ackKey`): what a note tells apart. */
export function attentionKeys(view: AlertView): Set<string> {
  return new Set(view.active.filter((e) => e.counted && e.level === 'attention').map((e) => e.ackKey));
}

/**
 * What a screen reader hears of the counted Attention entries in `view` not among `heard` (Task 7 review m-9; WCAG 4.1.3):
 * each by its name and message, in the queue's order (`Needs attention: T006, unheld for 0:10`); null for none. A reopened
 * entry is annunciated anew, so it is heard again. A loss is the red toast's to say (Task 8), and Info is a log.
 */
export function attentionNote(view: AlertView, heard: ReadonlySet<string>): string | null {
  const fresh = view.active.filter((e) => e.counted && e.level === 'attention' && !heard.has(e.ackKey));
  return fresh.length === 0 ? null : `${LEVEL_WORD.attention}: ${fresh.map((e) => `${e.name}, ${e.message}`).join('; ')}`;
}

/** The badge: the counted entries, the worst level among them, and the landings counted when it was read. */
interface Badge {
  count: number;
  worst: AlertLevel | null;
  seeks: number;
}

/**
 * The one badge reading the bell, the rail and the Alerts panel's head share (Task 7 review m-12; final review m-2), sampled
 * at `FIGURE_HZ` while any shows, and read again at once on an acknowledgment or a seek that lands, so the badge never lags
 * the clock after a paused jump (#13).
 * Each reading also says a new Attention entry to assistive technology (`attentionNote`), only when the run played into it:
 * never across a landing, which raises nothing (Review Focus 1).
 */
const badge = {
  value: { count: 0, worst: null, seeks: -1 } as Badge,
  listeners: new Set<() => void>(),
  stop: null as (() => void) | null,
  heard: null as { keys: Set<string>; seeks: number } | null,
};

function sampleBadge(): void {
  const s = useStore.getState();
  const v = queueNow(s);
  const was = badge.heard;
  badge.heard = { keys: attentionKeys(v), seeks: s.seeks };
  if (was !== null && was.seeks === s.seeks) {
    const note = attentionNote(v, was.keys);
    if (note !== null) s.showAttentionNote(note);
  }
  const next: Badge = { count: v.count, worst: v.worst, seeks: s.seeks };
  if (shallowEqual(next, badge.value)) return;
  badge.value = next;
  for (const l of badge.listeners) l();
}

function subscribeBadge(listener: () => void): () => void {
  badge.listeners.add(listener);
  if (badge.listeners.size === 1) {
    sampleBadge();
    const timer = setInterval(sampleBadge, 1000 / FIGURE_HZ);
    const off = useStore.subscribe((s, p) => {
      if (s.acks !== p.acks || s.seeks !== p.seeks) sampleBadge();
    });
    badge.stop = () => {
      clearInterval(timer);
      off();
      badge.heard = null;
    };
  }
  return () => {
    badge.listeners.delete(listener);
    if (badge.listeners.size > 0) return;
    badge.stop?.();
    badge.stop = null;
  };
}

/**
 * The bell's and the rail's badge (design §4.3, §4.9; ruling 6): the counted entries and the worst level among them, the
 * worst unacknowledged; one reading for both and the Alerts panel's head count, so none disagree, at any instant. It
 * carries no name, so no lens changes it. `seeks` is the landings counted when it was read, in the same read: the bell
 * tells a count that rose as the run played from one a seek brought (`Hud`'s `Bell`).
 */
export function useAlertBadge(): Badge {
  return useSyncExternalStore(subscribeBadge, () => badge.value);
}

/** A seek to an entry's time (design §4.9: "its time seeks there"): paused, as a jump to an event is (F34). */
function seekTo(tick: number): void {
  const s = useStore.getState();
  s.pause();
  void s.seek(tick);
}

/** The queue now and the landings counted then, read together: the rows a landing brings in are told from those play brings. */
interface Reading {
  view: AlertView;
  seeks: number;
}

const readPanel = (): Reading => {
  const s = useStore.getState();
  return { view: queueNow(s), seeks: s.seeks };
};

/**
 * The Alerts panel (design §4.9; notes §4.1; ruling 6): Active, newest first (holding entries, and those cleared or ended in
 * the last minute), then Earlier. The queue is the operator's in every lens, read at the landed tick and sampled at
 * `FIGURE_HZ` (F37); under View as its rows name tracks by identity (the Lenses constraint). An entry's time seeks there; Go
 * to selects or frames what it names; Acknowledge dims it and lowers the count, never deletes it. A row's icon carries its
 * level by shape and token; its words stay in the text ink. A row the run played into pulses once, for its whole `PULSE_MS`
 * (C8); one a seek brought in does not, as the bell does not (Review Focus 1; C7). The focus never falls to the page (design
 * §10.1): a row that moves between Active and Earlier is mounted again there, and the control that had the focus takes it
 * back; a row gone hands it to the panel's heading.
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
  const sample = useSampled(readPanel, FIGURE_HZ, sameJson, `${acks}:${lens}:${seeks}`);
  const view = sample.view;
  // The head's count is the bell's and the rail's one reading (`useAlertBadge`), not this panel's own sample: two timers
  // at `FIGURE_HZ` out of phase would let it and the bell differ for up to a sample while playing (final review m-2).
  const bellReading = useAlertBadge();
  const body = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  // The rows at the last reading, and the landings counted then: a row new since, with no landing between, pulses once
  // (rule 8; C8). Its class stays its whole `PULSE_MS`, whatever the panel draws meanwhile (Task 7 review m-6: the next
  // reading, a second's message, used to cut it at about 510 ms).
  const seen = useRef<{ keys: Set<string>; seeks: number } | null>(null);
  const [pulsing, setPulsing] = useState<ReadonlySet<string>>(() => new Set());
  // Each pulsing row's timer, by its key.
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  /** Rows `keys` pulse once, for the whole `PULSE_MS`: a row the run played into, or one a jump brought into view. */
  const pulse = (keys: string[]) => setPulsing((p) => new Set([...p, ...keys]));
  // A row's `PULSE_MS` runs from the commit that puts its class on the page, not from the update that asks for it: a frame
  // drawn between the two (the canvas, in software on CI) came off the pulse the operator sees (513 ms of 600 on M1.5c's PR).
  useLayoutEffect(() => {
    for (const k of pulsing) {
      if (timers.current.has(k)) continue;
      const t = setTimeout(() => {
        timers.current.delete(k);
        setPulsing((p) => new Set([...p].filter((x) => x !== k)));
      }, PULSE_MS);
      timers.current.set(k, t);
    }
  }, [pulsing]);
  useEffect(() => {
    const was = seen.current;
    seen.current = { keys: new Set([...sample.view.active, ...sample.view.earlier].map((e) => e.key)), seeks: sample.seeks };
    if (was === null || was.seeks !== sample.seeks) return;
    const fresh = sample.view.active.filter((e) => !was.keys.has(e.key)).map((e) => e.key);
    if (fresh.length > 0) pulse(fresh);
  }, [sample]);
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const t of pending.values()) clearTimeout(t);
      pending.clear();
    };
  }, []);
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
  // A lost mark clicked or the red toast's Go to (C7): its row in view and its time focused. A drop jumped to (C16): its row
  // in view and marked with the row's pulse, the focus left on the mark or button pressed (F34; the controller's ruling on
  // Task 10 review I-2). Then the request cleared.
  useEffect(() => {
    if (focusKey === null) return;
    const row = body.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    if (useStore.getState().alertFocusTakes) row.querySelector<HTMLElement>('.alert-time')?.focus();
    else pulse([focusKey]);
    useStore.getState().focusAlert(null);
  }, [focusKey, view]);
  const empty = view.active.length + view.earlier.length === 0;
  return (
    <section className="list-slot alerts-panel" data-testid="alerts-panel" aria-label="Alerts" style={{ '--pulse': `${PULSE_MS}ms` } as CSSProperties}>
      <div className="list-head">
        <h2 ref={head} tabIndex={-1}>
          Alerts
        </h2>
        {/*
          What the bell and the rail count, their one reading, named in sight apart from the Active section's rows (Task 7
          review m-11; Q13): `4 unacknowledged`, and with none, `0 unacknowledged`. The word stays beside the figure: a bare
          figure would read as a count of the same kind as the section's `ACTIVE 8` below it.
        */}
        <span data-testid="alerts-head-count">
          <span data-testid="alerts-count">{bellReading.count}</span> unacknowledged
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
                  <AlertRow key={e.key} e={e} hz={hz} epochMs={epochMs} onset={pulsing.has(e.key)} />
                ))}
              </ul>
            </div>
          ),
        )}
      </div>
    </section>
  );
}

/** Why an entry's Acknowledge acts on nothing, or that it can (Task 7 review m-1, m-12). */
function ackTitle(e: AlertEntry): string {
  if (e.state === 'acknowledged') return 'Acknowledged';
  if (e.state === 'cleared' || e.state === 'ended') return `${e.state === 'ended' ? 'Ended' : 'Cleared'}: nothing to acknowledge`;
  return e.level === 'info' ? 'Info: nothing to acknowledge' : 'Acknowledge';
}

/**
 * An entry (design §4.9; ruling 6): 44 px, two lines. Line 1: its level's icon (shape and token; hollow once acknowledged),
 * its name, the time it became an entry (a click seeks there; the full DTG on its tooltip, ruling 5), then Go to and
 * Acknowledge. Line 2: its reopen count (`×2`) and whether it cleared or ended (`CLEARED`, its time on the chip's tooltip and
 * in its words for a screen reader, as ruling 5 puts the DTG on the row's time) as 12 px chips, then its message, the cause
 * and its duration, truncating: line 1 has no room for them in the 272 px slot (48 px left by a station number, less by a
 * drone's own name under View as). Its words in the text ink, muted once acknowledged, cleared or ended; its level spoken
 * with its state (Task 7 review m-1). Acknowledge acts on an active Attention or Alert entry alone; elsewhere it stays in the
 * tab order, `aria-disabled`, and says why.
 */
function AlertRow({ e, hz, epochMs, onset }: { e: AlertEntry; hz: number; epochMs: number; onset: boolean }) {
  const Icon = SEVERITY[e.level];
  const quiet = e.state !== 'active';
  const ackable = e.state === 'active' && e.level !== 'info';
  const spoken = e.state === 'active' ? LEVEL_WORD[e.level] : `${LEVEL_WORD[e.level]}, ${e.state}`;
  const closed = e.at === null ? null : { word: e.state === 'ended' ? 'ENDED' : 'CLEARED', at: formatClock(e.at, hz) };
  return (
    <li className={`alert-row ${e.state}${onset ? ' onset' : ''}`} data-testid="alert-row" data-key={e.key} data-level={e.level} data-state={e.state}>
      <div className="line1">
        <span className="severity-slot" title={spoken}>
          <Icon hollow={e.state === 'acknowledged'} />
          <span className="visually-hidden">{spoken}</span>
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
          title={ackTitle(e)}
          aria-disabled={!ackable}
          onClick={() => ackable && useStore.getState().ackAlert(e.ackKey)}
        >
          <AckIcon />
        </button>
      </div>
      <div className={quiet ? 'line2 muted' : 'line2'}>
        {e.count > 1 && <span className="chip neutral">×{e.count}</span>}
        {closed !== null && (
          <span className="chip neutral closed" title={`${closed.word} ${closed.at}`}>
            {closed.word}
            <span className="visually-hidden"> {closed.at}</span>
          </span>
        )}
        {e.lost === null ? (
          <span className="message" title={e.message}>
            {e.message}
          </span>
        ) : (
          // A loss's facts (C7): where and when it was last measured, and its last custodian; its whole message on the
          // tooltip and in its words for a screen reader, as a closed chip's time is (Task 7 review m-5). The time and the
          // custodian never truncate; a long position (latitude and longitude) gives way first.
          <span className="message lost-facts" title={e.message}>
            <span className="visually-hidden">{e.message}</span>
            <span className="place mono" aria-hidden="true">
              {e.lost.place}
            </span>
            <span className="fact" aria-hidden="true">
              · {e.lost.measured}
            </span>
            {e.lost.holder !== null && (
              <span className="fact" aria-hidden="true">
                · {e.lost.holder}
              </span>
            )}
          </span>
        )}
      </div>
    </li>
  );
}
