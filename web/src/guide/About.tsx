import { type KeyboardEvent, useEffect, useRef } from 'react';
import { focusQuietly } from '../ui/focusFrom';
import { AGAINST_CENTRAL, COVERS, CREDITS, INTRO, LIMITS, SIMULATED } from './aboutText';
import { SOURCE_URL } from './links';
import { useGuide } from './state';
import { stepUrl } from './url';

/** The controls Tab moves through inside the dialog. */
const TABBABLE = 'button, a[href]';

/**
 * Where Tab (`back` false) or Shift+Tab goes from stop `at` of `count` stops, `at` −1 for the dialog itself: round the
 * dialog's own controls, never out to the page behind it. From the dialog itself Tab goes to the first and Shift+Tab to
 * the last, as from before and after a row of controls.
 */
export function tabStop(at: number, count: number, back: boolean): number {
  if (at < 0) return back ? count - 1 : 0;
  return (at + (back ? -1 : 1) + count) % count;
}

/**
 * About (docs/specs/2026-11-20-guide-and-tour.md; its words are `aboutText.ts`), a modal dialog as the keys list is: the
 * focus moves into it as it opens, Tab stays inside it, and the focus goes back where it was when it closes, by Esc
 * (`keys.ts`), its Close button or a press outside it. While it is open no other key acts (`shortcutFor`). The focus it
 * moves is the page's own (`focusQuietly`): Esc, then Space, plays and pauses, and never opens it again.
 */
export function About() {
  const dialog = useRef<HTMLDivElement>(null);
  const close = () => useGuide.getState().setAbout(false);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusQuietly(dialog.current);
    return () => {
      if (before?.isConnected) focusQuietly(before);
    };
  }, []);
  const trapTab = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>(TABBABLE)];
    e.preventDefault();
    stops[tabStop(stops.indexOf(document.activeElement as HTMLElement), stops.length, e.shiftKey)]?.focus();
  };
  return (
    <>
      <div className="about-scrim" data-testid="about-scrim" onClick={close} />
      <div ref={dialog} className="about" role="dialog" aria-modal="true" aria-labelledby="about-title" data-testid="about" tabIndex={-1} onKeyDown={trapTab}>
        <div className="about-head">
          <h2 id="about-title">About Skein</h2>
          <button type="button" data-testid="about-close" onClick={close}>
            Close
          </button>
        </div>
        <p>{INTRO}</p>
        <h3>What is simulated</h3>
        <dl>
          {SIMULATED.map(([term, words]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{words}</dd>
            </div>
          ))}
        </dl>
        <h3>Against a central controller</h3>
        {AGAINST_CENTRAL.map((words) => (
          <p key={words}>{words}</p>
        ))}
        <h3>What it is not, and its limits</h3>
        <ul>
          {LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <h3>What it covers</h3>
        <p>{COVERS}</p>
        <h3>Data and credits</h3>
        <ul>
          {CREDITS.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <h3>Links</h3>
        <ul className="about-links">
          <li>
            <a href={SOURCE_URL} target="_blank" rel="noreferrer">
              Source code
            </a>
          </li>
          <li>
            <a href={stepUrl(1, window.location)}>Take the tour</a>
          </li>
        </ul>
        <p className="muted">Esc closes this</p>
      </div>
    </>
  );
}
