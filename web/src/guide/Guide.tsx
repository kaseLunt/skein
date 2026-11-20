import { type CSSProperties, type ReactNode, createContext, useContext, useEffect, useRef, useState } from 'react';
import { flyTo, view } from '../scene/CameraRig';
import { flightScale, insetRect } from '../scene/flight';
import { droneCell, trackCell } from '../scene/symbolGeometry';
import { sameSelection } from '../state/selection';
import { type Selection, runEnded, timelineTick, useStore } from '../state/store';
import { focusQuietly } from '../ui/focusFrom';
import { exerciseArea } from '../ui/gridRef';
import { CloseIcon, DotIcon, PlayIcon } from '../ui/icons';
import { stageBounds, useViewport } from '../ui/layout';
import { SymbolGlyph, trackInk } from '../ui/SymbolGlyph';
import { About } from './About';
import { rememberDismissed } from './dismissal';
import { SOURCE_URL } from './links';
import { CARD_GAP_PX, areaEdges, cardSide, frameGoal, freeRect } from './place';
import { lastStep, useGuide } from './state';
import { STEPS, type Step, TOUR_MINUTES, captionIndex, holdTick, rateOf, viewChanges } from './steps';
import { scenarioUrl, stepUrl } from './url';

/*
 * The guide's card (docs/specs/2026-11-20-guide-and-tour.md): the welcome on a bare first visit, a tour step's captions,
 * or the closing card. Chrome over the stage's bottom left, in the margin the map's fit leaves beside the exercise area
 * (the bottom right where that margin is the one with room: `place.ts`): no part of the frame's layout, so it moves
 * nothing, and no stage furniture, so labels pass under it as under a dialog.
 * A region with a name, its controls in the page's tab order after the tool rail; Esc collapses it (`keys.ts`), and the
 * rail's Guide button and `G` bring it back. Every focus it moves itself it moves quietly (`focusQuietly`), so Space
 * plays and pauses wherever the guide put the focus, and presses a control only where the keyboard went to it.
 */

/**
 * What happens once a page load, whatever mounts again (StrictMode, a card collapsed and shown): the step's start, its
 * framing, and `shown`, the caption whose view the page last took, so the card shown again changes nothing the visitor
 * set since (`viewChanges`).
 */
const once = { started: false, framed: false, shown: null as number | null, reframe: null as (() => void) | null };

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

/**
 * The view follows the captions while the card shows (`viewChanges`): the step's whole view at its first showing on the
 * page, then what each new caption changes, and nothing the visitor changed meanwhile. A caption marked `hold` pauses
 * the run as playback reaches it and stands it on the caption's own tick (`holdTick`): the pause reaches the worker a
 * frame or more after the tick drawn, and the moment held can be half a second long.
 */
function useCaptionView(step: Step, index: number): void {
  useEffect(() => {
    const from = once.shown;
    once.shown = index;
    const s = useStore.getState();
    const to = viewChanges(step, from, index);
    if (to.lens !== undefined && s.lens !== to.lens) s.setLens(to.lens);
    if (to.comms !== undefined && s.layers.comms !== to.comms) s.toggleLayer('comms');
    if (to.select !== undefined && to.select !== null && !sameSelection(to.select, s.selection)) select(to.select);
    // Playback that reached it, never a seek the visitor made past it.
    const hold = holdTick(step, from, index, s.playing && s.seekTo === null, s.session?.tickHz ?? 10);
    if (hold !== null) {
      s.pause();
      void s.seek(hold);
    }
  }, [step, index]);
}

/**
 * Select what a caption names. The inspector's heading takes the focus for a selection at the laptop's size; this one
 * is the guide's, not the operator's, so a focus in the guide's card goes back to it. A framed step is framed again:
 * the card the selection opens changes the stage the frame was fitted to.
 */
function select(selection: Selection): void {
  const at = document.activeElement?.closest('[data-guide-card]') ? document.activeElement : null;
  useStore.getState().select(selection);
  setTimeout(() => {
    if (at instanceof HTMLElement && at.isConnected) focusQuietly(at);
    once.reframe?.();
  });
}

/** Go to step `n`: a page load, as the app starts one session per load. */
function goToStep(n: number): void {
  rememberDismissed();
  window.location.assign(stepUrl(n, window.location));
}

/** Where the card stands: its side of the stage and, at the right, how far in from the canvas's right edge, px. */
interface Place {
  side: 'left' | 'right';
  inset: number;
}

const AT_LEFT: Place = { side: 'left', inset: 0 };
/** How many animation frames the card waits for the camera to frame the stage before it takes the left unmeasured. */
const FRAMED_FRAMES = 300;

/** The stage and its instruments (the zoom pair, the compass and the scale, bottom right), as the page lays them out now. */
function stageAndInstruments(): { stage: DOMRect; instruments: DOMRect } | null {
  const stage = document.querySelector<HTMLElement>('[data-testid="stage"]');
  const instruments = stage?.querySelector<HTMLElement>('.instruments');
  return stage && instruments ? { stage: stage.getBoundingClientRect(), instruments: instruments.getBoundingClientRect() } : null;
}

/** How far in from the canvas's right edge a card at the right stands, px: left of the instruments, a gap between. */
const rightInset = (at: { stage: DOMRect; instruments: DOMRect }): number => Math.round(at.stage.right - at.instruments.left + CARD_GAP_PX);

/**
 * The card's side of the stage (`cardSide`), measured from the map as the camera frames it: at the start, when the
 * window's size or the docked panels change, and when the context ring lands, which can move the first framing. Never as
 * the visitor pans or zooms, so the card does not hop about under the pointer. Null until first measured: the card shows
 * with the map, already on its side. It asks a few frames of the browser while the camera is not up yet, then none.
 * `sticky` (a step that frames the map, whose exercise area then says nothing of the margins) keeps the side first
 * measured, from the whole-map fit, and measures only how far in the card stands.
 */
function usePlace(sticky: boolean): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  const { width, height } = useViewport();
  const header = useStore((s) => s.session?.terrain?.header ?? null);
  const context = useStore((s) => s.context);
  const docked = useStore((s) => `${s.listPanel !== null}:${s.selection !== null}`);
  useEffect(() => {
    let [id, tries] = [0, 0];
    const measure = () => {
      const at = stageAndInstruments();
      if (header === null || view.camera === null || at === null) {
        if (++tries < FRAMED_FRAMES) id = requestAnimationFrame(measure);
        else setPlace((was) => was ?? AT_LEFT);
        return;
      }
      // The exercise area's edges are read off a north-up map alone; in 3D or turned, the card keeps the left.
      const edges = view.mode === 'map' && Math.abs(view.azimuth) < 1e-3 ? areaEdges(exerciseArea(header), view.footprint, view.width) : null;
      const measured = cardSide(edges, { left: stageBounds.left, right: at.instruments.left - at.stage.left });
      const inset = rightInset(at);
      setPlace((was) => {
        const side = sticky && was !== null ? was.side : measured;
        const to = side === 'right' ? { side, inset } : AT_LEFT;
        return was !== null && was.side === to.side && was.inset === to.inset ? was : to;
      });
    };
    // Two frames on: the canvas, which draws on demand, has drawn the size or the framing that changed.
    id = requestAnimationFrame(() => {
      id = requestAnimationFrame(measure);
    });
    return () => cancelAnimationFrame(id);
  }, [width, height, header, context, docked, sticky]);
  return place;
}

/**
 * Frame a step's ground (`Step.frame`) in the part of the stage the card leaves free (`freeRect`), by the camera's own
 * box fit (`flyTo`, as an area's row frames its area): the box asked for is the one whose fit puts the wanted ground
 * there (`frameGoal`). The stage and the instruments are read as they stand now, so a card that has just docked is
 * counted. On the map alone; 3D keeps its own view.
 */
function flyToFrame(step: Step, side: Place['side']): void {
  const at = stageAndInstruments();
  if (!step.frame || view.camera === null || view.mode !== 'map' || at === null) return;
  const inset = insetRect(stageBounds);
  const [w, h] = [inset.right - inset.left, inset.bottom - inset.top];
  if (w <= 0 || h <= 0) return;
  // The fit's own scale for a box as many metres each way as its rectangle is px: read from its rule, never restated.
  const unit = flightScale({ kind: 'box', e0: 0, n0: 0, e1: w, n1: h }, { mpp: 1, drone: false, insetW: w, insetH: h, fitMpp: 1, minMpp: 0, maxMpp: Infinity });
  const free = freeRect(stageBounds, inset, { side, inset: side === 'right' ? rightInset(at) : 0 }, view.width);
  flyTo({ kind: 'box', ...frameGoal(step.frame, inset, free, unit) });
}

/**
 * A framed step's map: framed once the card's side is measured, from the whole-map fit the page opens on, and again
 * when the guide's own selection opens a card (`select`), never because the visitor moved the map or a panel.
 */
function useStepFrame(n: number | null, side: Place['side'] | null): void {
  useEffect(() => {
    const step = n === null ? null : STEPS[n - 1];
    if (!step?.frame || side === null) return;
    once.reframe = () => flyToFrame(step, side);
    if (!once.framed) {
      once.framed = true;
      flyToFrame(step, side);
    }
    return () => {
      once.reframe = null;
    };
  }, [n, side]);
}

/** The card's place, measured once for the page by the guide (`usePlace`), whichever card shows. */
const PlaceContext = createContext<Place | null>(null);

/**
 * The card's frame: a named region with its eyebrow, About and the collapse control in its head. Shown, it takes the
 * focus on its first action, so Enter goes on from a step's page load and from `G`, and Space still plays and pauses
 * (`focusQuietly`). Until its place is measured, a frame or two after the map first draws, it is there but unseen, so
 * it never shows on one side and moves to the other.
 */
function Card({ mode, eyebrow, title, children }: { mode: 'welcome' | 'step' | 'closing'; eyebrow: string; title: string; children: ReactNode }) {
  const card = useRef<HTMLElement>(null);
  const place = useContext(PlaceContext);
  const placed = place !== null;
  useEffect(() => {
    if (placed) focusQuietly(card.current?.querySelector<HTMLElement>('[data-first]'));
  }, [mode, placed]);
  const style = { '--guide-right': `${place?.inset ?? 0}px`, visibility: placed ? undefined : 'hidden' } as CSSProperties;
  return (
    <section ref={card} className="guide-card" data-guide-card data-testid="guide" data-mode={mode} data-side={place?.side ?? 'left'} style={style} aria-labelledby="guide-title">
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
          <span>The count at the top is vehicles held: those the ground station knows a drone is watching.</span>
        </li>
      </ul>
      <div className="guide-actions stacked">
        <button type="button" className="btn primary" data-first data-testid="guide-tour" onClick={() => goToStep(1)}>
          Take the tour ({TOUR_MINUTES} min)
        </button>
        <button type="button" className="btn quiet" data-testid="guide-explore" onClick={() => useGuide.getState().close()}>
          Explore on my own
        </button>
      </div>
      <p className="guide-foot">Simulated data. Sensing, tracking and communications only.</p>
    </Card>
  );
}

/**
 * A tour step: its caption at the simulated second shown, and Back, Next and Exit. While the run is paused the card
 * offers Play, and on a hold's own tick says why it stopped: words that show only while it stands there. Play takes
 * the focus as the run pauses with the focus in the card, so Enter plays on and never skips the step, and Next takes it
 * back as the run plays.
 */
function StepCard({ n }: { n: number }) {
  const step = STEPS[n - 1];
  // By the tick the timeline shows: where a seek is going while it settles, so no preview on the way shows another caption.
  const index = useStore((s) => captionIndex(step, timelineTick(s), s.session?.tickHz ?? 10));
  // Paused where it can play: at a caption's hold, or by the visitor. Not while the opening seek settles.
  const paused = useStore((s) => !s.playing && s.seekTo === null && s.landed !== null && !runEnded(s));
  // Stood on a hold's own tick: where the guide stopped the run, and nowhere a visitor paused it.
  const held = useStore((s) => step.captions[index].hold === true && timelineTick(s) === Math.round(step.captions[index].at * (s.session?.tickHz ?? 10)));
  useCaptionView(step, index);
  const play = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const onPlay = useRef(false);
  useEffect(() => {
    if (paused) {
      if (document.activeElement?.closest('[data-guide-card]')) {
        focusQuietly(play.current);
        onPlay.current = true;
      }
      return;
    }
    // Play left the card with the focus on it, which fell to the page: Next takes it. A focus the visitor moved stays.
    if (onPlay.current && (document.activeElement === null || document.activeElement === document.body)) focusQuietly(next.current);
    onPlay.current = false;
  }, [paused]);
  return (
    <Card mode="step" eyebrow={`Tour · ${n} of ${STEPS.length}`} title={step.title}>
      {/* A live region that stays on the page, so each new caption is read as it comes. */}
      <p className="guide-caption" aria-live="polite" data-testid="guide-caption" data-caption={index}>
        {step.captions[index].text}
      </p>
      {paused && held && (
        <p className="guide-held" data-testid="guide-held">
          Paused here so this can be read. Play goes on.
        </p>
      )}
      <div className="guide-actions">
        {paused && (
          <button ref={play} type="button" className="btn primary" data-testid="guide-play" onClick={() => useStore.getState().play()}>
            <PlayIcon />
            Play
          </button>
        )}
        <button type="button" className="btn quiet" data-testid="guide-back" aria-disabled={n === 1 || undefined} onClick={() => n > 1 && goToStep(n - 1)}>
          Back
        </button>
        <button ref={next} type="button" className={paused ? 'btn quiet' : 'btn primary'} data-first data-testid="guide-next" onClick={() => (lastStep(n) ? useGuide.getState().setClosing(true) : goToStep(n + 1))}>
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
      <p>This scene is yours now. Every drone and every tracked vehicle opens a card, from the map or from its row in a list, and ? lists the keys.</p>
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
  const place = usePlace(step !== null && STEPS[step - 1].frame !== undefined);
  useTourStart(step);
  useStepFrame(step, place?.side ?? null);
  return (
    <>
      <PlaceContext.Provider value={place}>{open && (step === null ? <Welcome /> : closing ? <Closing /> : <StepCard n={step} />)}</PlaceContext.Provider>
      {/* In the entry chunk with the rest: fetched lazily, About moved React's JSX runtime into a chunk the entry loads at start (`bundleCheck.ts`). */}
      {about && <About />}
    </>
  );
}
