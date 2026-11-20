import { type ReactNode, useEffect, useRef } from 'react';
import { droneCell, trackCell } from '../scene/symbolGeometry';
import { sameSelection } from '../state/selection';
import { type Selection, runEnded, useStore } from '../state/store';
import { CloseIcon, DotIcon, PlayIcon } from '../ui/icons';
import { SymbolGlyph, trackInk } from '../ui/SymbolGlyph';
import { About } from './About';
import { rememberDismissed } from './dismissal';
import { SOURCE_URL } from './links';
import { lastStep, useGuide } from './state';
import { STEPS, type Step, type StepView, captionIndex, rateOf, viewAt } from './steps';
import { scenarioUrl, stepUrl } from './url';

/*
 * The guide's card (docs/specs/2026-11-20-guide-and-tour.md): the welcome on a bare first visit, a tour step's captions,
 * or the closing card. Chrome over the stage's bottom left, in the margin the map's fit leaves beside the exercise area:
 * no part of the frame's layout, so it moves nothing, and no stage furniture, so labels pass under it as under a dialog.
 * A region with a name, its controls in the page's tab order after the tool rail; Esc collapses it (`keys.ts`), and the
 * rail's Guide button and `G` bring it back.
 */

/** The tour starts its step once a page load, whatever mounts again (StrictMode, a card collapsed and shown). */
const once = { started: false, held: new Set<string>() };

/**
 * What the URL cannot carry, applied once the session has landed on the step's second (design: "after the session
 * starts"): the speed, then play. The lens and the Comms layer came with the URL (`startFlags`), where `at` leaves the
 * run paused; the selection goes with the captions (`useCaptionView`).
 */
function useTourStart(n: number | null): void {
  const landed = useStore((s) => s.session !== null && s.seekTo === null && s.landed !== null);
  useEffect(() => {
    if (n === null || !landed || once.started) return;
    once.started = true;
    const s = useStore.getState();
    s.setRate(rateOf(STEPS[n - 1].speed));
    s.play();
  }, [n, landed]);
}

/** Give `el` the focus back after the inspector's heading took it for a selection the guide made, not the operator. */
function keepFocus(el: Element | null): void {
  if (el instanceof HTMLElement) setTimeout(() => el.isConnected && el.focus({ preventScroll: true }));
}

/**
 * The view follows the captions while the card shows: as it opens, the view of the caption shown (`viewAt`), so its
 * words are true of the screen; at each new caption, what that caption changes, and nothing the visitor changed
 * meanwhile. A caption marked `hold` pauses the run once as playback reaches it.
 */
function useCaptionView(n: number, step: Step, index: number): void {
  const shown = useRef<number | null>(null);
  useEffect(() => {
    const from = shown.current === null ? null : viewAt(step, shown.current);
    const forward = shown.current !== null && index > shown.current;
    shown.current = index;
    const to = viewAt(step, index);
    const changed = (k: keyof StepView) => from === null || from[k] !== to[k];
    const s = useStore.getState();
    if (changed('lens') && s.lens !== to.lens) s.setLens(to.lens);
    if (changed('comms') && s.layers.comms !== to.comms) s.toggleLayer('comms');
    if (changed('select') && to.select !== null && !sameSelection(to.select, s.selection)) select(to.select);
    const key = `${n}:${index}`;
    if (forward && step.captions[index].hold && !once.held.has(key) && s.playing) {
      once.held.add(key);
      s.pause();
    }
  }, [n, step, index]);
}

/** Select what a caption names, the focus kept in the card when it was there. */
function select(selection: Selection): void {
  const at = document.activeElement?.closest('[data-guide-card]') ? document.activeElement : null;
  useStore.getState().select(selection);
  keepFocus(at);
}

/** Go to step `n`: a page load, as the app starts one session per load. */
function goToStep(n: number): void {
  rememberDismissed();
  window.location.assign(stepUrl(n, window.location));
}

/**
 * The card's frame: a named region with its eyebrow, About and the collapse control in its head. Shown, it takes the
 * focus on its first action, so Enter goes on from a step's page load and from `G`; Space still plays and pauses unless
 * the keyboard brought the focus there (`pressesSpace`).
 */
function Card({ mode, eyebrow, title, children }: { mode: 'welcome' | 'step' | 'closing'; eyebrow: string; title: string; children: ReactNode }) {
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    card.current?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
  }, [mode]);
  return (
    <section ref={card} className="guide-card" data-guide-card data-testid="guide" data-mode={mode} aria-labelledby="guide-title">
      <div className="guide-head">
        <p className="guide-eyebrow">{eyebrow}</p>
        <button type="button" className="guide-link" data-testid="guide-about" onClick={() => useGuide.getState().setAbout(true)}>
          About
        </button>
        <button type="button" className="icon-button" aria-label="Collapse the guide" title="Collapse the guide (Esc)" data-testid="guide-collapse" onClick={() => useGuide.getState().close()}>
          <CloseIcon />
        </button>
      </div>
      <h2 id="guide-title">{title}</h2>
      {children}
    </section>
  );
}

/** The welcome: what Skein is, the three things on screen, and the two ways on. */
function Welcome() {
  return (
    <Card mode="welcome" eyebrow="Welcome" title="What you are looking at">
      <p>Skein is a simulated team of drones that finds and follows vehicles on its own, seen from the console of the one person supervising it.</p>
      <ul className="guide-legend">
        <li>
          <SymbolGlyph cell={droneCell('search')} ink="friendly" />
          <span>Blue frames are drones.</span>
        </li>
        <li>
          <SymbolGlyph cell={trackCell({ held: true, high: false, mark: false })} ink={trackInk(0)} />
          <span>Yellow frames are tracked vehicles.</span>
        </li>
        <li>
          <span className="guide-dot">
            <DotIcon />
          </span>
          <span>The count at the top is vehicles held: watched by a drone right now.</span>
        </li>
      </ul>
      <div className="guide-actions stacked">
        <button type="button" className="btn primary" data-first data-testid="guide-tour" onClick={() => goToStep(1)}>
          Take the tour (2 min)
        </button>
        <button type="button" className="btn quiet" data-testid="guide-explore" onClick={() => useGuide.getState().close()}>
          Explore on my own
        </button>
      </div>
      <p className="guide-foot">Simulated data. Sensing, tracking and communications only.</p>
    </Card>
  );
}

/** A tour step: its caption at the simulated second shown, and Back, Next and Exit; Play while the run is paused. */
function StepCard({ n }: { n: number }) {
  const step = STEPS[n - 1];
  const index = useStore((s) => captionIndex(step, s.curr?.tick ?? 0, s.session?.tickHz ?? 10));
  // Paused where it can play: at a caption's hold, or by the visitor. Not while the opening seek settles.
  const paused = useStore((s) => !s.playing && s.seekTo === null && s.landed !== null && !runEnded(s));
  useCaptionView(n, step, index);
  return (
    <Card mode="step" eyebrow={`Tour · ${n} of ${STEPS.length}`} title={step.title}>
      {/* A live region that stays on the page, so each new caption is read as it comes. */}
      <p className="guide-caption" aria-live="polite" data-testid="guide-caption" data-caption={index}>
        {step.captions[index].text}
      </p>
      <div className="guide-actions">
        {paused && (
          <button type="button" className="btn primary" data-testid="guide-play" onClick={() => useStore.getState().play()}>
            <PlayIcon />
            Play
          </button>
        )}
        <button type="button" className="btn quiet" data-testid="guide-back" aria-disabled={n === 1 || undefined} onClick={() => n > 1 && goToStep(n - 1)}>
          Back
        </button>
        <button type="button" className={paused ? 'btn quiet' : 'btn primary'} data-first data-testid="guide-next" onClick={() => (lastStep(n) ? useGuide.getState().setClosing(true) : goToStep(n + 1))}>
          {lastStep(n) ? 'Finish' : 'Next'}
        </button>
        <span className="spacer" />
        <button type="button" className="guide-link" data-testid="guide-exit" onClick={() => useGuide.getState().exit()}>
          Exit
        </button>
      </div>
    </Card>
  );
}

/** The other scenes the closing card offers, each from its start. */
const SCENES: readonly { scenario: string; name: string }[] = [
  { scenario: '/valley-watch.json', name: 'Valley Watch' },
  { scenario: '/valley-watch-contested.json', name: 'Valley Watch, with interference' },
  { scenario: '/cut-off.json', name: 'Cut Off' },
  { scenario: '/far-valleys.json', name: 'Far Valleys' },
  { scenario: '/crossing.json', name: 'Crossing' },
  { scenario: '/ridge-handoff.json', name: 'Ridge Handoff' },
];

/** The closing card, after the last step: explore, the other scenes, About and the source. */
function Closing() {
  return (
    <Card mode="closing" eyebrow="Tour · done" title="That was the tour">
      <p>This scene is yours now: every drone, vehicle and list row opens a card, and ? lists the keys.</p>
      <p className="guide-sub">Other scenes, each from its start:</p>
      <ul className="guide-scenes">
        {SCENES.map((s) => (
          <li key={s.scenario}>
            <a href={scenarioUrl(s.scenario, window.location)}>{s.name}</a>
          </li>
        ))}
      </ul>
      <div className="guide-actions">
        <button type="button" className="btn primary" data-first data-testid="guide-explore" onClick={() => useGuide.getState().exit()}>
          Explore
        </button>
        <button type="button" className="btn quiet" data-testid="guide-back" onClick={() => useGuide.getState().setClosing(false)}>
          Back
        </button>
        <span className="spacer" />
        <a className="guide-link" href={SOURCE_URL} target="_blank" rel="noreferrer">
          Source
        </a>
      </div>
    </Card>
  );
}

/** The guide: its card when shown, and About over the page. Mounted with the app, so a tour step starts with its session. */
export function Guide() {
  const step = useGuide((g) => g.step);
  const open = useGuide((g) => g.open);
  const closing = useGuide((g) => g.closing);
  const about = useGuide((g) => g.about);
  useTourStart(step);
  return (
    <>
      {open && (step === null ? <Welcome /> : closing ? <Closing /> : <StepCard n={step} />)}
      {/* In the entry chunk with the rest: fetched lazily, About moved React's JSX runtime into a chunk the entry loads at start (`bundleCheck.ts`). */}
      {about && <About />}
    </>
  );
}
