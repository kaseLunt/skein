import { type KeyboardEvent, useEffect, useLayoutEffect, useRef } from 'react';
import { NOTICE_MS, useStore } from '../state/store';
import type { LoadStage } from '../transport/types';
import { MARK_INK } from './EventStrip';
import { shortcuts } from './keys';
import { clearOfFurniture } from './layout';
import { type Mark, MARK_NAMES } from './timelineMath';

/** How far below a piece of the furniture a notice that would meet it stands, px: as View as's legend stands below the lens bar. */
const NOTICE_STEP_PX = 12;

/**
 * Stands the notice `pill` clear of the stage furniture (`clearOfFurniture`): where the stylesheet puts it, else below
 * the pieces it would meet. Followed while it shows, since a card, a resize or a lens moves or widens the furniture, and
 * a piece can come or go (the draw popover, View as's legend): each piece's size is watched, and the stage for pieces
 * that come or go. Returns what stops following it.
 */
function keepClear(pill: HTMLElement): () => void {
  const host = pill.parentElement!;
  const stage = pill.closest<HTMLElement>('.stage') ?? host;
  const others = () => [...stage.querySelectorAll<HTMLElement>('[data-chrome]')].filter((el) => el !== pill);
  const place = () => {
    pill.style.top = '';
    const r = pill.getBoundingClientRect();
    const pieces = others()
      .map((el) => el.getBoundingClientRect())
      .filter((b) => b.width > 0 && b.height > 0);
    const top = clearOfFurniture(r, pieces, NOTICE_STEP_PX);
    if (top !== r.top) pill.style.top = `${top - host.getBoundingClientRect().top}px`;
  };
  const sizes = new ResizeObserver(place);
  const watch = () => {
    sizes.disconnect();
    sizes.observe(host);
    for (const el of others()) sizes.observe(el);
  };
  // A piece that comes or goes while it shows (the draw popover, a seek's status): watched from then on, and the notice
  // placed again. Only element changes are looked at, so the label layer's and the scale bar's words cost a glance each.
  const chrome = (nodes: NodeList) =>
    [...nodes].some((n) => n instanceof HTMLElement && (n.hasAttribute('data-chrome') || n.querySelector('[data-chrome]') !== null));
  const pieces = new MutationObserver((records) => {
    if (!records.some((r) => chrome(r.addedNodes) || chrome(r.removedNodes))) return;
    watch();
    place();
  });
  place();
  watch();
  pieces.observe(stage, { childList: true, subtree: true });
  return () => {
    sizes.disconnect();
    pieces.disconnect();
  };
}

/**
 * A neutral notice at the top centre of the visible stage (F45): an input refused, a lens's
 * precondition, the worker's notices. Each notice shown, the same words again included, stays its
 * full time (`NOTICE_MS`). What a jump to an event says shows in the timeline instead (`JumpNote`).
 * Assistive technology hears it from a live region that is always on the page and empty between
 * notices, since a region that mounts with its words may never be read (N-1); the pill on screen is
 * hidden from it, so nothing is read twice. Where the pill would meet another piece of the furniture
 * it stands below it (`keepClear`): at 1366 px with the card open, a long notice would reach the
 * lens bar.
 */
export function Toast() {
  const toast = useStore((s) => s.toast);
  const seq = useStore((s) => s.toastSeq);
  const clear = useStore((s) => s.showToast);
  const pill = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => clear(null), NOTICE_MS);
    return () => clearTimeout(id);
  }, [toast, seq, clear]);
  // Placed before it paints, and again as the furniture moves while it shows.
  useLayoutEffect(() => (pill.current ? keepClear(pill.current) : undefined), [toast, seq]);
  return (
    <>
      {/* Keyed by the notice's count, so the same words shown again arrive as new words, and are read again. */}
      <div className="visually-hidden" role="status" data-testid="toast-announce">
        {toast && <span key={seq}>{toast}</span>}
      </div>
      {toast && (
        <div ref={pill} className="toast" aria-hidden="true" data-testid="toast" data-chrome>
          {toast}
        </div>
      )}
    </>
  );
}

/** A shortcut's key as the list prints it. */
function keyName(key: string): string {
  if (key === ' ') return 'Space';
  if (key === 'escape') return 'Esc';
  return key.toUpperCase();
}

/**
 * The keys list as a modal dialog: focus moves into it when it opens, Tab stays inside it, and
 * focus goes back where it was when it closes (by `?`, Esc or the Close button). Under the keys, a
 * legend of the timeline's marks in their strip colours (C6).
 */
function KeysDialog() {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus();
    return () => {
      if (before?.isConnected) before.focus();
    };
  }, []);
  // The Close button is the one control inside: Tab and Shift+Tab land on it.
  const trapTab = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    close.current?.focus();
  };
  return (
    <div
      ref={dialog}
      className="keys-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      data-testid="keys"
      tabIndex={-1}
      onKeyDown={trapTab}
    >
      <div className="keys-head">
        <h2>Keys</h2>
        <button ref={close} type="button" onClick={() => useStore.getState().setKeysOpen(false)}>
          Close
        </button>
      </div>
      <dl>
        {shortcuts().map((s) => (
          <div key={s.key}>
            <dt>{keyName(s.key)}</dt>
            <dd>{s.label}</dd>
          </div>
        ))}
      </dl>
      <h3>Timeline marks</h3>
      <ul className="marks-legend" data-testid="marks-legend">
        {(Object.keys(MARK_NAMES) as Mark[]).map((m) => (
          <li key={m}>
            <span className="swatch" style={{ background: MARK_INK[m] }} aria-hidden="true" />
            {MARK_NAMES[m]}
          </li>
        ))}
      </ul>
      <p className="muted">? or Esc closes this list</p>
    </div>
  );
}

/** Every keyboard shortcut in `keys.ts`, opened and closed by `?` (Esc closes it too). */
export function KeysOverlay() {
  const open = useStore((s) => s.keysOpen);
  return open ? <KeysDialog /> : null;
}

/** What the loading screen says at each stage of the start. */
const STAGE_TEXT: Record<LoadStage, string> = {
  engine: 'Loading the simulation engine…',
  files: 'Loading the terrain, roads and scenario…',
  simulation: 'Starting the simulation…',
};

const STAGES: LoadStage[] = ['engine', 'files', 'simulation'];

/**
 * The first thing a visitor sees: the stage the start has reached, as the worker reports it, and
 * how many remain. Static, with no animation, and nothing it waits for: the app shows as soon as the
 * session starts.
 */
export function Loading({ stage }: { stage: LoadStage | null }) {
  const step = stage ? STAGES.indexOf(stage) + 1 : 0;
  return (
    <div className="loading-screen" role="status" data-testid="loading">
      <strong className="brand">SKEIN</strong>
      <span>{stage ? STAGE_TEXT[stage] : 'Starting…'}</span>
      <span className="muted">{step > 0 ? `Step ${step} of ${STAGES.length}` : ''}</span>
    </div>
  );
}
