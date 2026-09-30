import { type KeyboardEvent, useEffect, useRef } from 'react';
import { NOTICE_MS, useStore } from '../state/store';
import type { LoadStage } from '../transport/types';
import { MARK_INK } from './EventStrip';
import { shortcuts } from './keys';
import { type Mark, MARK_NAMES } from './timelineMath';

/**
 * A one-line notice over the stage: the timeline branched, an input was refused. Each notice shown,
 * the same words again included, stays its full time (`NOTICE_MS`). What a jump to an event says
 * shows in the timeline instead (`JumpNote`).
 */
export function Toast() {
  const toast = useStore((s) => s.toast);
  const seq = useStore((s) => s.toastSeq);
  const clear = useStore((s) => s.showToast);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => clear(null), NOTICE_MS);
    return () => clearTimeout(id);
  }, [toast, seq, clear]);
  return toast ? (
    <div className="toast" role="status" data-testid="toast">
      {toast}
    </div>
  ) : null;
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
