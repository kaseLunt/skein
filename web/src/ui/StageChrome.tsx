import { addAfterEffect } from '@react-three/fiber';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { probeRequested } from '../probe/observe';
import { flyTo, view } from '../scene/CameraRig';
import { scaleBar } from '../scene/cameraMath';
import { MIN_MPP } from '../scene/controls';
import { ZOOM_STEP } from '../scene/flight';
import { newHealthyEnds } from '../scene/radioLinks';
import { type Lens, SETTLE_AT, imageryLoading, useStore } from '../state/store';
import { AlertToast } from './AlertToast';
import { LensSwitch, commsWordsOf, commsWordsShown, coverageLegend, lensTag } from './LensSwitch';
import { useExerciseShown } from './ExercisePanel';
import { OffscreenChevron } from './OffscreenChevron';
import { Toast } from './Overlays';
import { useSettleStatus } from './clock';
import { zoomAvailable } from './furniture';
import { HoverChevron, hoverChevron } from './HoverChevron';
import { ZoomInIcon, ZoomOutIcon } from './icons';
import { notInPictureText } from './labels';
import { FIGURE_HZ } from './rates';
import { useSampled } from './useSampled';

/** The §8.2 probe, loaded only when the URL asks for it (`?probe=1`): its pill is stage furniture. */
const ProbePanel = lazy(() => import('../probe/ProbePanel'));

/** How far the N stands from the compass's centre, px: it walks round the ring and stays upright. */
const NORTH_RADIUS_PX = 6;

function formatMeters(m: number): string {
  return m >= 1000 ? `${m / 1000} km` : `${m} m`;
}

/** Mark a zoom button spent (`aria-disabled`, so it keeps the focus: R1), or available again. */
function spend(button: HTMLButtonElement, spent: boolean): void {
  if (spent) button.setAttribute('aria-disabled', 'true');
  else button.removeAttribute('aria-disabled');
}

/** A zoom button's press (F16): a step of `ZOOM_STEP`, flown; on a spent button, nothing (M1.5b carry). */
function zoom(factor: number): void {
  const can = zoomAvailable(view.mpp, MIN_MPP, view.maxMpp);
  if (factor > 1 ? can.in : can.out) flyTo({ kind: 'zoom', factor });
}

/**
 * A long seek's status (`settleStatus`, spec §8.2): `Simulating to T+20:00 · at T+03:20`, the target and
 * the tick drawn as the scene moves toward it. Read in the same sample as the mission clock the HUD
 * and the timeline show (`clock`), so the three never disagree: at the clocks' rate (spec §9 rule 7),
 * and at once when a seek starts, is taken over or lands, so it goes with the landing. Neutral text:
 * a seek is no alert (spec §9 rule 1).
 *
 * Assistive technology hears the target alone, politely, as it hears a jump notice, from a live
 * region always on the page and empty but while a seek settles: a region that mounts with its words
 * may never be read (N-1). The tick drawn changes four times a second, so it stays out of the region,
 * where it would chatter; the pill that shows both is hidden from assistive technology.
 */
function SettleStatus() {
  const text = useSettleStatus();
  const target = text === null ? '' : text.slice(0, text.indexOf(SETTLE_AT));
  return (
    <>
      <span className="visually-hidden" role="status" data-testid="settle-announce">
        {target}
      </span>
      {text !== null && (
        <div className="settle-status" data-testid="settle-status" aria-hidden="true" data-chrome>
          {text}
        </div>
      )}
    </>
  );
}

/**
 * The lens bar's mark of the white cell's panel (spec M2 §8), in the lens tag's type, while the exercise panel is on screen.
 * It ends the bar, after the Comms words and the untracked count, so mounting or unmounting it moves none of them.
 */
const EXERCISE_TAG = 'EXERCISE';

/** No rows: the cut count before the first frame. */
const NO_LINKS = new Float32Array(0);

/**
 * The lens bar's Comms words (U7; `commsWordsOf`), mounted while the Comms layer is on: in Truth, `COMMS` and how many links
 * the map does not draw unselected in the landed engine frame (`curr`, every row, whatever the selection, the map drawing them
 * at the selected drone): the weak links drawn only at the selection (D25 as the owner ruled) and the links a script cuts; in
 * Picture, that links come from station reports; under View as, that the layer is not drawn. The operator's words in every lens, numbers in Truth only. The
 * words are a chrome-only sampler at `FIGURE_HZ` (`useSampled`), read again at once for a new lens, which re-renders them and
 * never the canvas. Its box is at least as wide as the longest it can read, each count at the most links a mesh of the
 * session's drones and the station holds (every pair), so no count resizes the lens bar and the furniture watcher never fires
 * from it.
 */
function CommsCount({ lens }: { lens: Lens }) {
  const maxLinks = useStore((s) => {
    const n = (s.session?.drones ?? 0) + 1;
    return (n * (n - 1)) / 2;
  });
  // The healthy ends' scratch the weak count reads, made once.
  const [healthy] = useState(newHealthyEnds);
  const words = useSampled(() => commsWordsOf(lens, useStore.getState().curr?.radioLinks ?? NO_LINKS, healthy), FIGURE_HZ, Object.is, lens);
  return (
    <span className={`comms-count ${lens}`}>
      {/* The longest the words can read, unseen: the box keeps its width whatever the counts read. */}
      <span className="reserve" aria-hidden="true">{`COMMS · ${maxLinks} weak · ${maxLinks} cut by script`}</span>
      <span className="reserve" aria-hidden="true">
        COMMS · not drawn under View as
      </span>
      <span data-testid="comms-count">{words}</span>
    </span>
  );
}

/** A drape still loading after this long, ms, says so (spec §7: a visible response within 100 ms of an action). */
const IMAGERY_CUE_MS = 100;
/** The words of the drape's loading cue: neutral, as a long seek's status. */
const LOADING_IMAGERY = 'Loading imagery…';

/**
 * The drape's loading cue (Q17): `Loading imagery…` in the long seek's status slot, bottom centre of the visible stage, in
 * its neutral pill, while the Imagery load (`imageryState` `loading`), Imagery chosen (`imageryLoading`), has taken longer
 * than `IMAGERY_CUE_MS`; on a slow link `B` otherwise seems to do nothing, the map staying on Relief until the drape lands.
 * Gone the moment the load ends, drawn or failed (the failure keeps its neutral toast, top centre), and the moment Relief is
 * chosen again, the load running on unseen (the final review's m-5). Whatever panel the list slot shows. Heard politely,
 * from a live region always on the page and empty but while the cue shows, as the seek's target is; the pill is hidden
 * from assistive technology.
 */
function ImageryStatus() {
  const loading = useStore(imageryLoading);
  // Set by the timer alone, and read only while loading: a load that ends sooner never shows it.
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const t = setTimeout(() => setLate(true), IMAGERY_CUE_MS);
    return () => {
      clearTimeout(t);
      setLate(false);
    };
  }, [loading]);
  const shown = loading && late;
  return (
    <>
      <span className="visually-hidden" role="status" data-testid="imagery-announce">
        {shown ? LOADING_IMAGERY : ''}
      </span>
      {shown && (
        <div className="settle-status" data-testid="imagery-status" aria-hidden="true" data-chrome>
          {LOADING_IMAGERY}
        </div>
      )}
    </>
  );
}

/**
 * The stage furniture (design §3.1, F11), in the visible stage, each piece `data-chrome` so labels keep clear of it:
 * - top left, the lens bar, the lens switch merged with the lens tag; while the Comms layer is on, in every lens, after
 *   the tag, its words (`CommsCount`: the weak links drawn only at the selection and the links cut by script in Truth,
 *   Truth-only elsewhere; M2a Task 11), in a box as wide as the longest they can read; then, in Truth, the count of untracked
 *   vehicles no label shows (`2 not in picture`, design §4.5), which the label layer writes into `[data-untracked-count]`,
 *   in a box of the same kind, so neither resizes with its words (no label solve moves the furniture) and the count's box
 *   ends the bar with the Comms words on or off (design batch Q15); under View as, the legend of its coverage shading
 *   (`coverageLegend`), repeated in the Layers panel's View-as group (M1.5c). The two
 *   lenses that are not the operator picture frame the visible stage in their colour;
 * - top right, Map · 3D;
 * - bottom right, the zoom buttons (F16: a step of `ZOOM_STEP` about the inset centre, flown; at its limit a button is
 *   spent, `aria-disabled` so the focus stays, and its press does nothing: `zoomAvailable`), then a compass that turns
 *   with the view and a scale bar (exact on the map, at the focus in perspective), written to the DOM after each frame the
 *   canvas draws (`chromeFrame`), never through React. The compass and the scale bar yield (`data-yield`, CD2, the owner's decision): each
 *   one's ground (the pill, the compass's ring) and the bar's line fade to 40 % while a symbol stands under it (`data-over`,
 *   which the label layer writes), and its words, the N and the distance, keep their ink at 4.5:1 or better (main §9 rule
 *   7; OD42 2); the zoom buttons never fade;
 * - bottom centre, a long seek's status, with the probe's pill above it, and in the same slot and pill the drape's loading
 *   cue (`ImageryStatus`, Q17);
 * - top centre, a neutral notice (`Toast`, F45), under a drawing's banner, and a lost track's red toast above the neutral
 *   notice (`AlertToast`, design §4.9);
 * - on the inset's edge toward a selection out of sight, the off-screen chevron, which flies to it (`OffscreenChevron`,
 *   F16); toward what a list row hovers out of sight, the hover chevron, which does nothing (`HoverChevron`, E9), stepped
 *   here with the compass and the scale bar.
 */
export function StageChrome() {
  const mode = useStore((s) => s.viewMode);
  const setViewMode = useStore((s) => s.setViewMode);
  const lens = useStore((s) => s.lens);
  const viewDrone = useStore((s) => s.viewDrone);
  const comms = useStore((s) => s.layers.comms);
  const exerciseShown = useExerciseShown();
  // Every vehicle the scenario declares: the most the count can name, so the longest it can read.
  const declared = useStore((s) => s.session?.scenario.vehicles.count ?? 0);
  const [probe] = useState(() => probeRequested(window.location.search));
  const north = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const barLabel = useRef<HTMLSpanElement>(null);
  const zoomIn = useRef<HTMLButtonElement>(null);
  const zoomOut = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const shown = { azimuth: NaN, mpp: NaN, mode: '', in: true, out: true, zoomMpp: NaN, maxMpp: NaN };
    // The chrome's step, after each frame the canvas draws (r3f's after-frame effect): a camera move, a resize, a new visible
    // stage or a hover each draw one, and the step reads what that frame left; a still canvas runs nothing (render on
    // demand, Task 8b; M1.5a's carry, M1.5d Task 10). Each part writes the DOM only when what it shows has changed.
    const chromeFrame = () => {
      // Nothing to show until the camera rig has framed the stage.
      if (!view.camera) return;
      if (view.azimuth !== shown.azimuth && north.current) {
        // North stands `azimuth` clockwise from the stage's up; the letter moves there, unturned.
        const x = NORTH_RADIUS_PX * Math.sin(view.azimuth);
        const y = -NORTH_RADIUS_PX * Math.cos(view.azimuth);
        north.current.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
        shown.azimuth = view.azimuth;
      }
      if ((view.mpp !== shown.mpp || view.mode !== shown.mode) && bar.current && barLabel.current) {
        const { meters, px } = scaleBar(view.mpp);
        bar.current.style.width = `${px}px`;
        bar.current.dataset.mpp = view.mpp.toFixed(3);
        barLabel.current.textContent = view.mode === 'map' ? formatMeters(meters) : `${formatMeters(meters)} at focus`;
        shown.mpp = view.mpp;
        shown.mode = view.mode;
      }
      // Each zoom button says when it can go no further: read when the scale or its limit moves, written when that changes
      // (the DOM, never React state).
      if ((view.mpp !== shown.zoomMpp || view.maxMpp !== shown.maxMpp) && zoomIn.current && zoomOut.current) {
        const can = zoomAvailable(view.mpp, MIN_MPP, view.maxMpp);
        if (can.in !== shown.in) spend(zoomIn.current, !can.in);
        if (can.out !== shown.out) spend(zoomOut.current, !can.out);
        Object.assign(shown, { in: can.in, out: can.out, zoomMpp: view.mpp, maxMpp: view.maxMpp });
      }
      // The hover chevron follows the marks the canvas last placed (E9).
      hoverChevron.step?.();
    };
    // Once now, for a frame the canvas drew before this mounted.
    chromeFrame();
    return addAfterEffect(chromeFrame);
  }, []);

  return (
    <div className="visible-stage" data-testid="visible-stage">
      {lens !== 'picture' && <div className={`lens-frame ${lens}`} aria-hidden="true" />}
      <div className="lens-bar" data-testid="lens-bar" data-chrome>
        <LensSwitch />
        <span className={`lens-tag ${lens}`} data-testid="lens-tag" data-lens={lens}>
          {lensTag(lens, viewDrone)}
        </span>
        {commsWordsShown(lens, comms) && <CommsCount lens={lens} />}
        {lens === 'truth' && (
          <span className="untracked-count">
            {/* The longest the count can read, unseen: the box keeps its width, so no label solve resizes the lens bar. */}
            <span className="reserve" aria-hidden="true">
              {notInPictureText(declared)}
            </span>
            <span data-untracked-count data-testid="untracked-count" />
          </span>
        )}
        {exerciseShown && (
          <span className="lens-tag exercise-tag" data-testid="exercise-tag">
            {EXERCISE_TAG}
          </span>
        )}
      </div>
      {lens === 'view' && (
        <div className="coverage-legend" data-testid="coverage-legend" data-chrome>
          {coverageLegend(viewDrone)}
        </div>
      )}
      <div className="segmented mode-switch" role="group" aria-label="View" data-chrome>
        <button type="button" aria-pressed={mode === 'map'} onClick={() => setViewMode('map')} title="Tactical map (M)">
          Map
        </button>
        <button type="button" aria-pressed={mode === '3d'} onClick={() => setViewMode('3d')} title="3D perspective (P)">
          3D
        </button>
      </div>
      <div className="instruments">
        <div className="zoom" role="group" aria-label="Zoom" data-chrome>
          <button ref={zoomIn} type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(ZOOM_STEP)}>
            <ZoomInIcon />
          </button>
          <button ref={zoomOut} type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1 / ZOOM_STEP)}>
            <ZoomOutIcon />
          </button>
        </div>
        <div className="compass" role="img" aria-label="North" data-chrome data-yield>
          <div ref={north} className="north">
            N
          </div>
        </div>
        <div className="scalebar" data-chrome data-yield>
          <div ref={bar} className="bar" data-testid="scale-bar" />
          <span ref={barLabel} data-testid="scale-label" />
        </div>
      </div>
      <div className="stage-bottom">
        {probe !== null && (
          <Suspense fallback={null}>
            <ProbePanel mode={probe} />
          </Suspense>
        )}
        <SettleStatus />
        <ImageryStatus />
      </div>
      <AlertToast />
      <Toast />
      <OffscreenChevron />
      <HoverChevron />
    </div>
  );
}
