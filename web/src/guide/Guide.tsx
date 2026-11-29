import { type CSSProperties, type ReactNode, createContext, useContext, useEffect, useRef, useState } from 'react';
import { flyTo, view } from '../scene/CameraRig';
import { flightScale, insetRect } from '../scene/flight';
import { droneCell, trackCell } from '../scene/symbolGeometry';
import { sameSelection } from '../state/selection';
import { type Selection, runEnded, timelineTick, useStore } from '../state/store';
import { focusQuietly } from '../ui/focusFrom';
import { formatClock } from '../ui/format';
import { exerciseArea } from '../ui/gridRef';
import { CloseIcon, DotIcon, PlayIcon } from '../ui/icons';
import { stageBounds, useViewport } from '../ui/layout';
import { SymbolGlyph, trackInk } from '../ui/SymbolGlyph';
import { About } from './About';
import { rememberDismissed } from './dismissal';
import { SOURCE_URL } from './links';
import { CARD_GAP_PX, areaEdges, cardSide, frameGoal, freeRect } from './place';
import { lastStep, useGuide } from './state';
import { type Ground, STEPS, type Step, TOUR_MINUTES, captionIndex, frameAt, holdTick, rateOf, speedAt, viewAt, viewChanges } from './steps';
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
 * first framing, and `shown`, the caption whose view the page last took, so the card shown again changes nothing the
 * visitor set since (`viewChanges`). `side` is the card's side of the stage once measured, which a frame is fitted beside.
 */
const once = { started: false, framed: false, shown: null as number | null, side: null as 'left' | 'right' | null };

/**
 * What the URL cannot carry, applied once the session has landed on the step's second (design: "after the session
 * starts"): the speed, then play. The lens and the Comms layer came with the URL (`startFlags`), where `at` leaves the
 * run paused; the selection goes with the captions (`useCaptionView`).
 *
 * Whether the step has begun: its scene simulated to its start, once. Until then the page shows the ticks on the way,
 * the counts of a run that has barely started under the clock of where it is going, and the card says the scene is
 * being prepared instead of a caption those counts would contradict (`StepCard`). A seek the visitor makes later is
 * theirs, and the captions follow it as before.
 */
function useTourStart(n: number | null): boolean {
  const landed = useStore((s) => s.session !== null && s.seekTo === null && s.landed !== null);
  const begun = useStore((s) => once.started || (s.session !== null && s.seekTo === null && s.landed !== null));
  useEffect(() => {
    if (n === null || !landed || once.started) return;
    once.started = true;
    const s = useStore.getState();
    s.setRate(rateOf(STEPS[n - 1].speed));
    s.play();
  }, [n, landed]);
  return n !== null && begun;
}

/**
 * The view follows the captions while the card shows (`viewChanges`): the step's whole view at its first showing on the
 * page, with the list slot's panel where the step names one, once the step has begun, then what each new caption
 * changes, and nothing the visitor changed meanwhile. The
 * map's frame follows them too, where a caption names another ground (`frameAt`), and the speed, where one names
 * another (`speedAt`). A caption marked `hold` pauses the run
 * as playback reaches it and stands it on the caption's own tick (`holdTick`): the pause reaches the worker a frame or
 * more after the tick drawn, and the moment held can be half a second long.
 */
function useCaptionView(step: Step, index: number, begun: boolean): void {
  useEffect(() => {
    if (!begun) return;
    const from = once.shown;
    once.shown = index;
    const s = useStore.getState();
    const to = viewChanges(step, from, index);
    // The step's panel, at its first showing alone: a panel the visitor opens or closes after that is theirs.
    if (from === null && step.panel !== undefined && s.listPanel !== step.panel) s.setListPanel(step.panel);
    if (to.lens !== undefined && s.lens !== to.lens) s.setLens(to.lens);
    if (to.comms !== undefined && s.layers.comms !== to.comms) s.toggleLayer('comms');
    // The frame at this caption: flown to where it differs from the last one's, and again once a selection of the
    // guide's own has opened its card, which changes the stage the frame is fitted to.
    const frame = () => frameNow(step, index);
    if (to.select !== undefined && to.select !== null && !sameSelection(to.select, s.selection)) select(to.select, frame);
    // A caption that names no selection where the one before named one closes that card, if it is still the one the
    // guide opened (a selection the visitor made since stays), and frames the stage it leaves.
    else if (to.select === null && from !== null && viewAt(step, from).select !== null && sameSelection(viewAt(step, from).select!, s.selection)) deselect(frame);
    else if (from !== null && frameAt(step, from) !== frameAt(step, index)) frame();
    // The speed, where this caption plays at another than the last one did (`speedAt`): a rate the visitor chose stays
    // until a caption changes it.
    if (from !== null && speedAt(step, from) !== speedAt(step, index)) s.setRate(rateOf(speedAt(step, index)));
    // Playback that reached it, never a seek the visitor made past it.
    const hold = holdTick(step, from, index, s.playing && s.seekTo === null, s.session?.tickHz ?? 10);
    if (hold !== null) {
      s.pause();
      void s.seek(hold);
    }
  }, [step, index, begun]);
}

/**
 * Select what a caption names, then do `after`, once the selection's card has taken its place. The inspector's heading
 * takes the focus for a selection at the laptop's size; this one is the guide's, not the operator's, so a focus in the
 * guide's card goes back to it.
 */
function select(selection: Selection, after: () => void): void {
  const at = document.activeElement?.closest('[data-guide-card]') ? document.activeElement : null;
  useStore.getState().select(selection);
  setTimeout(() => {
    if (at instanceof HTMLElement && at.isConnected) focusQuietly(at);
    after();
  });
}

/** Close the card the guide's own selection opened, then do `after`, once the stage has its room back. */
function deselect(after: () => void): void {
  useStore.getState().select(null);
  setTimeout(after);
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
 * Frame `ground` in the part of the stage the card leaves free (`freeRect`), by the camera's own box fit (`flyTo`, as
 * an area's row frames its area): the box asked for is the one whose fit puts the wanted ground there (`frameGoal`).
 * The stage and the instruments are read as they stand now, so a card that has just docked is counted. On the map
 * alone; 3D keeps its own view.
 */
function flyToFrame(ground: Ground, side: Place['side']): void {
  const at = stageAndInstruments();
  if (view.camera === null || view.mode !== 'map' || at === null) return;
  const inset = insetRect(stageBounds);
  const [w, h] = [inset.right - inset.left, inset.bottom - inset.top];
  if (w <= 0 || h <= 0) return;
  // The fit's own scale for a box as many metres each way as its rectangle is px: read from its rule, never restated.
  const unit = flightScale({ kind: 'box', e0: 0, n0: 0, e1: w, n1: h }, { mpp: 1, drone: false, insetW: w, insetH: h, fitMpp: 1, minMpp: 0, maxMpp: Infinity });
  const free = freeRect(stageBounds, inset, { side, inset: side === 'right' ? rightInset(at) : 0 }, view.width);
  flyTo({ kind: 'box', ...frameGoal(ground, inset, free, unit) });
}

/** Frame the map on the ground caption `index` of `step` names (`frameAt`), where it names one and the card's side is known. */
function frameNow(step: Step, index: number): void {
  const ground = frameAt(step, index);
  if (ground && once.side !== null) flyToFrame(ground, once.side);
}

/**
 * A framed step's map: framed once the card's side is measured, from the whole-map fit the page opens on; then as a
 * caption names another ground, and when the guide's own selection opens a card (`useCaptionView`). Never because the
 * visitor moved the map or a panel.
 */
function useStepFrame(n: number | null, side: Place['side'] | null): void {
  useEffect(() => {
    if (n === null || side === null) return;
    once.side = side;
    if (once.framed) return;
    once.framed = true;
    frameNow(STEPS[n - 1], once.shown ?? 0);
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
 * A tour step: its caption at the simulated second shown, and Back, Next and Exit. Until the step has begun (`begun`,
 * its scene simulated to its start) the card says the scene is being prepared, and shows no caption: the status strip
 * reads a run that has barely started, which a caption's figures would contradict. Then one line under the caption says
 * what Space does: it pauses the run, or, paused, plays on; on a hold's own tick the line says why the run stopped,
 * words that show only while it stands there. While the run is paused the card offers Play, which takes the focus as
 * the run pauses with the focus in the card, so Enter plays on and never skips the step; Next takes it back as it plays.
 * A hold on the step's last caption is the step's end (`ended`): what plays on from there is past what its captions
 * teach. There the line says so, Next is the filled button and takes the focus, and Play is offered quietly.
 */
function StepCard({ n, begun }: { n: number; begun: boolean }) {
  const step = STEPS[n - 1];
  const hz = useStore((s) => s.session?.tickHz ?? 10);
  const playing = useStore((s) => s.playing);
  // By the tick the timeline shows: where a seek is going while it settles, so no preview on the way shows another caption.
  const index = useStore((s) => captionIndex(step, timelineTick(s), s.session?.tickHz ?? 10));
  // Paused where it can play: at a caption's hold, or by the visitor. Not while the opening seek settles.
  const paused = useStore((s) => !s.playing && s.seekTo === null && s.landed !== null && !runEnded(s));
  // Stood on a hold's own tick: where the guide stopped the run, and nowhere a visitor paused it.
  const held = useStore((s) => step.captions[index].hold === true && timelineTick(s) === Math.round(step.captions[index].at * (s.session?.tickHz ?? 10)));
  // A hold on the step's last caption: the step is over, and Next is what goes on.
  const ended = held && index === step.captions.length - 1;
  useCaptionView(step, index, begun);
  const play = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const onPlay = useRef(false);
  useEffect(() => {
    if (paused) {
      if (document.activeElement?.closest('[data-guide-card]')) {
        focusQuietly(ended ? next.current : play.current);
        onPlay.current = !ended;
      }
      return;
    }
    // Play left the card with the focus on it, which fell to the page: Next takes it. A focus the visitor moved stays.
    if (onPlay.current && (document.activeElement === null || document.activeElement === document.body)) focusQuietly(next.current);
    onPlay.current = false;
  }, [paused, ended]);
  return (
    <Card mode="step" eyebrow={`Tour · ${n} of ${STEPS.length}`} title={step.title}>
      {/* A live region that stays on the page, so each new caption is read as it comes. */}
      <p className="guide-caption" aria-live="polite" data-testid="guide-caption" data-caption={begun ? index : 'preparing'}>
        {begun ? step.captions[index].text : `Preparing this scene: simulating to ${formatClock(Math.round(step.start * hz), hz)}, where it starts. The counts at the top are not the scene’s until then.`}
      </p>
      {begun && paused && held && (
        <p className="guide-held" data-testid="guide-held">
          {ended ? (lastStep(n) ? 'Paused at the end of the tour.' : 'Paused at the end of this step. Next goes on.') : 'Paused here so this can be read. Play or Space goes on.'}
        </p>
      )}
      {begun && !(paused && held) && (paused || playing) && (
        <p className="guide-held" data-testid="guide-hint">
          {paused ? 'Paused. Play or Space goes on.' : 'Space pauses.'}
        </p>
      )}
      <div className="guide-actions">
        {paused && (
          <button ref={play} type="button" className={ended ? 'btn quiet' : 'btn primary'} data-testid="guide-play" onClick={() => useStore.getState().play()}>
            <PlayIcon />
            Play
          </button>
        )}
        <button type="button" className="btn quiet" data-testid="guide-back" aria-disabled={n === 1 || undefined} onClick={() => n > 1 && goToStep(n - 1)}>
          Back
        </button>
        <button ref={next} type="button" className={paused && !ended ? 'btn quiet' : 'btn primary'} data-first data-testid="guide-next" onClick={() => (lastStep(n) ? useGuide.getState().setClosing(true) : goToStep(n + 1))}>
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
  { scenario: '/stranded.json', name: 'Stranded' },
  { scenario: '/crossing.json', name: 'Crossing' },
  { scenario: '/ridge-handoff.json', name: 'Ridge Handoff' },
];

/** The closing card, after the last step: explore, the other scenes, About and the source. */
function Closing() {
  return (
    <Card mode="closing" eyebrow="Tour · done" title="That was the tour">
      <p>This scene is yours now. Every drone and every tracked vehicle opens a card, from the map or from its row in a list, and ? lists the keys.</p>
      {/* The order a visitor can give in two presses (`TrackPanel`): pending until the run plays, then two custody slots. */}
      <p>To give an order, open a vehicle’s card and press Set high priority: it goes out through the ground station and asks for two drones on that vehicle.</p>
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
  const place = usePlace(step !== null && (STEPS[step - 1].frame !== undefined || STEPS[step - 1].captions.some((c) => c.frame !== undefined)));
  const begun = useTourStart(step);
  useStepFrame(step, place?.side ?? null);
  return (
    <>
      <PlaceContext.Provider value={place}>{open && (step === null ? <Welcome /> : closing ? <Closing /> : <StepCard n={step} begun={begun} />)}</PlaceContext.Provider>
      {/* In the entry chunk with the rest: fetched lazily, About moved React's JSX runtime into a chunk the entry loads at start (`bundleCheck.ts`). */}
      {about && <About />}
    </>
  );
}
