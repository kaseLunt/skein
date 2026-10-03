import { useEffect, useLayoutEffect, useRef } from 'react';
import { type AlertToastEntry, type SkeinState, useStore } from '../state/store';
import { type EpisodeDetail, TOAST_GROUP_S, TOAST_MS, alertLog, lostCrossed } from './alerts';
import { goTo } from './goTo';
import { AckIcon, AlertIcon, CenterOnIcon } from './icons';
import { keepClear } from './Overlays';
import { lensName } from './trackNames';

/**
 * Raise the red toast when playback crosses a lost track (notes §3.2): only on a frame that stepped ticks forward, so never
 * for a seek, a seek's preview, a branch or a restore, whose frames step none (Review Focus 1). Losses within
 * `TOAST_GROUP_S` of the toast's first share it, counted anew so the live region says them; a later one raises its own. A
 * store subscription, not a frame loop: it never draws. In every lens: an alarm is never hidden by the view. Returns what
 * stops it.
 */
export function watchAlertToasts(): () => void {
  return useStore.subscribe((s: SkeinState, p: SkeinState) => {
    const f = s.curr;
    if (!f || f === p.curr || !p.curr || f.stats.preview || f.stats.ticksStepped === 0 || !s.session) return;
    const crossed = lostCrossed(alertLog(s.events, s.session.tickHz), p.curr.tick, f.tick);
    if (crossed.length === 0) return;
    const entries = crossed.map((ep): AlertToastEntry => {
      const d = ep.detail as Extract<EpisodeDetail, { kind: 'lost' }>;
      return { ackKey: ep.firstAck, key: ep.key, number: ep.number, track: ep.track!, e: d.last.e, n: d.last.n };
    });
    const shown = s.alertToast;
    const group = Math.round(TOAST_GROUP_S * s.session.tickHz);
    if (shown && crossed[0].onset - shown.onset <= group) s.showAlertToast({ entries: [...shown.entries, ...entries], onset: shown.onset });
    else s.showAlertToast({ entries, onset: crossed[0].onset });
  });
}

/** The red toast's words: its losses, each as the lens names it (`lensName`, the queue's and the timeline's one namer). */
export function alertToastText(entries: readonly AlertToastEntry[], own: boolean): string {
  const name = lensName(own);
  return `${entries.length > 1 ? 'Tracks' : 'Track'} lost: ${entries.map((x) => name(x.track, x.number)).join(', ')}`;
}

/**
 * The red toast (design §4.9; notes §4.1): above the neutral notice, 8 s, closing on Go to or Acknowledge. It names tracks
 * by station number, and under View as by identity, its announcement included (the Lenses constraint). A loss is the alert
 * level, so assistive technology hears it assertively, from a `role="alert"` region always on the page and empty between
 * toasts (a region that mounts with its words may never be read, N-1), each toast raised, a grown one included, said anew
 * (`seq`); the polite region keeps the neutral notices and the Attention notes. A toast that closes, by whatever path, with
 * the focus in it hands the focus back where it came from, else to the bell: never to the page (design §10.1).
 */
export function AlertToast() {
  const toast = useStore((s) => s.alertToast);
  const own = useStore((s) => s.lens === 'view');
  const pill = useRef<HTMLDivElement>(null);
  // Where the focus came from when it entered the toast.
  const before = useRef<HTMLElement | null>(null);
  const seq = toast?.seq ?? null;
  // Closed after `TOAST_MS`, from each toast raised: an acknowledgment that leaves some entries keeps its time.
  useEffect(() => {
    if (seq === null) return;
    const t = setTimeout(() => useStore.getState().showAlertToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [seq]);
  // Whatever closes it (its time, Go to, Acknowledge, the panel's Acknowledge, a new session), the store says so before the
  // pill leaves the page: a focus in it goes back first.
  useEffect(
    () =>
      useStore.subscribe((s, p) => {
        if (p.alertToast === null || s.alertToast !== null || !pill.current?.contains(document.activeElement)) return;
        const to = before.current?.isConnected ? before.current : document.querySelector<HTMLElement>('[data-testid="bell"]');
        to?.focus();
      }),
    [],
  );
  // Clear of the stage furniture while it shows, as the neutral notice is; the neutral notice steps below it.
  useLayoutEffect(() => (pill.current ? keepClear(pill.current, '.toast') : undefined), [toast]);
  const text = toast ? alertToastText(toast.entries, own) : '';
  return (
    <>
      {/* The live region mounts empty and stays, so each toast is announced; its words follow the lens. */}
      <div className="visually-hidden" role="alert" data-testid="alert-toast-announce">
        {toast && <span key={toast.seq}>{text}</span>}
      </div>
      {toast && (
        <div
          ref={pill}
          className="alert-toast"
          data-testid="alert-toast"
          data-seq={toast.seq}
          data-chrome
          onFocus={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) before.current = e.relatedTarget as HTMLElement | null;
          }}
        >
          <AlertIcon />
          {/* Whole on its tooltip where many losses run past the visible stage's width. */}
          <span className="alert-toast-text" title={text}>
            {text}
          </span>
          <button
            type="button"
            className="icon-button quiet"
            aria-label="Go to"
            title="Go to"
            onClick={() => {
              const first = toast.entries[0];
              // Under View as, Go to returns to the operator picture first (`goTo`); the panel then focuses the entry's row.
              goTo({ kind: 'point', e: first.e, n: first.n });
              useStore.getState().focusAlert(first.key);
              useStore.getState().showAlertToast(null);
            }}
          >
            <CenterOnIcon />
          </button>
          <button
            type="button"
            className="icon-button quiet"
            aria-label="Acknowledge"
            title="Acknowledge"
            onClick={() => {
              const s = useStore.getState();
              for (const x of toast.entries) s.ackAlert(x.ackKey);
            }}
          >
            <AckIcon />
          </button>
        </div>
      )}
    </>
  );
}
