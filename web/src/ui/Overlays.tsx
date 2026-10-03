import { type KeyboardEvent, useEffect, useLayoutEffect, useRef } from 'react';
import { requestFrame } from '../scene/demand';
import { NOTICE_MS, useStore } from '../state/store';
import type { LoadStage } from '../transport/types';
import { MARK_INK } from './EventStrip';
import { shortcuts } from './keys';
import { clearOfFurniture, watchChrome } from './layout';
import { LANES, LANE_NAMES, LANE_PX, type Mark, MARK_NAMES, laneBox, stripHeightPx } from './timelineMath';

/** How far below a piece of the furniture a notice that would meet it stands, px: as View as's legend stands below the lens bar. */
const NOTICE_STEP_PX = 12;
/** A full lane's line in the keys list's legend, px tall: the strip's 8 px mark, drawn larger beside its words. */
const SWATCH_PX = 12;

/**
 * Stands the notice `pill` clear of the stage furniture (`clearOfFurniture`): where the stylesheet puts it, else below
 * the pieces it would meet. Followed while it shows, since a card, a resize or a lens moves or widens the furniture, and
 * a piece can come or go (the draw popover, View as's legend, a seek's status): each piece's size is watched, and the
 * stage for pieces that come or go (`watchChrome`). A step asks the canvas, which renders on demand, for a frame, so the
 * labels keep clear of where the notice now stands (Task 8b review M1). The furniture matching `ignore` (a selector; none
 * by default) is never stepped below: the red toast passes the neutral notice's, so it holds the top and the neutral
 * notice, whose own `keepClear` sees the red one as furniture, steps below it, and the two never step round each other.
 * Returns what stops following it.
 */
export function keepClear(pill: HTMLElement, ignore = ''): () => void {
  const host = pill.parentElement!;
  const stage = pill.closest<HTMLElement>('.stage') ?? host;
  const place = () => {
    const was = pill.style.top;
    pill.style.top = '';
    const r = pill.getBoundingClientRect();
    const pieces = [...stage.querySelectorAll<HTMLElement>('[data-chrome]')]
      .filter((el) => el !== pill && !(ignore !== '' && el.matches(ignore)))
      .map((el) => el.getBoundingClientRect())
      .filter((b) => b.width > 0 && b.height > 0);
    const top = clearOfFurniture(r, pieces, NOTICE_STEP_PX);
    const at = top !== r.top ? `${top - host.getBoundingClientRect().top}px` : '';
    pill.style.top = at;
    if (at !== was) requestFrame();
  };
  place();
  return watchChrome(stage, place, { except: pill, also: [host] });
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
  // A new Attention entry, said to assistive technology alone in the same polite region (Task 7 review m-9): no pill shows.
  const note = useStore((s) => s.attentionNote);
  const noteSeq = useStore((s) => s.attentionNoteSeq);
  const pill = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => clear(null), NOTICE_MS);
    return () => clearTimeout(id);
  }, [toast, seq, clear]);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => useStore.getState().showAttentionNote(null), NOTICE_MS);
    return () => clearTimeout(id);
  }, [note, noteSeq]);
  // Placed before it paints, and again as the furniture moves while it shows.
  useLayoutEffect(() => (pill.current ? keepClear(pill.current) : undefined), [toast, seq]);
  return (
    <>
      {/* Keyed by each one's count, so the same words shown again arrive as new words, and are read again. */}
      <div className="visually-hidden" role="status" data-testid="toast-announce">
        {toast && <span key={seq}>{toast}</span>}
        {note && <span key={`note-${noteSeq}`}>{note}</span>}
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
 * focus goes back where it was when it closes (by `?`, Esc or the Close button). Under the keys, the
 * timeline's lanes named top to bottom (notes §4.1), then a legend of its marks in their strip colours (C6), a lost
 * track's drop as the strip's square.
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
      <h3>Timeline lanes, top to bottom</h3>
      <ol className="lanes-legend" data-testid="lanes-legend">
        {LANES.map((l) => (
          <li key={l}>{LANE_NAMES[l]}</li>
        ))}
      </ol>
      <h3>Timeline marks</h3>
      <ul className="marks-legend" data-testid="marks-legend">
        {(Object.keys(MARK_NAMES) as Mark[]).map((m) => {
          // The strip's own forms: a mark with a width of its own (the lost track's square) at the strip's size; a line as a
          // swatch `SWATCH_PX` tall for a full lane, a likely duplicate's half tick half as tall (Task 10 review m-2).
          const box = laneBox(m, LANES.length, stripHeightPx(LANES.length));
          const size = box.width === null ? { height: (SWATCH_PX * box.height) / LANE_PX } : { width: box.width, height: box.height };
          return (
            <li key={m}>
              <span className="swatch" style={{ background: MARK_INK[m], ...size }} aria-hidden="true" />
              {MARK_NAMES[m]}
            </li>
          );
        })}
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
