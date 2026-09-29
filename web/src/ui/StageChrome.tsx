import { useEffect, useRef } from 'react';
import { view } from '../scene/CameraRig';
import { scaleBar } from '../scene/cameraMath';
import { SETTLE_AT, runEnded, useStore } from '../state/store';
import { LensSwitch, coverageLegend, lensTag } from './LensSwitch';
import { useSettleStatus } from './clock';

/** How far the N stands from the compass's centre, px: it walks round the ring and stays upright. */
const NORTH_RADIUS_PX = 6;

function formatMeters(m: number): string {
  return m >= 1000 ? `${m / 1000} km` : `${m} m`;
}

/**
 * A long seek's status (`settleStatus`, spec §8.2): `Simulating to 20:00 · at 03:20`, the target and
 * the tick drawn as the scene moves toward it. Read in the same sample as the mission clock the HUD
 * and the timeline show (`clock`), so the three never disagree: at the clocks' rate (spec §9 rule 7),
 * and at once when a seek starts, is taken over or lands, so it goes with the landing. Neutral text:
 * a seek is no alert (spec §9 rule 1).
 */
function SettleStatus() {
  const text = useSettleStatus();
  if (text === null) return null;
  // Assistive technology hears the target, politely, as it hears a jump notice (`role="status"`).
  // The tick drawn changes at the clocks' rate, four times a second, so it stays outside the live
  // region, where it would chatter; it is read with the rest when the operator reaches the line.
  const at = text.indexOf(SETTLE_AT);
  return (
    <div className="settle-status" data-testid="settle-status" data-chrome>
      <span role="status">{text.slice(0, at)}</span>
      {text.slice(at)}
    </div>
  );
}

/**
 * The stage's instruments (spec §7.2, §7.3, §9 rule 3): the lens tag, always on, with an inset
 * frame in its colour for the two lenses that are not the operator picture, under View as a legend
 * of its coverage shading beneath the tag (`coverageLegend`), and the lens switch; a
 * compass that turns with the view, a scale bar (exact on the map, at the focus in perspective),
 * the `Watch area` button that starts drawing one (spec §7.5), the Map · 3D switch, and a long
 * seek's status at the bottom centre, clear of the rest. The compass and the scale bar follow the
 * camera by writing to the DOM directly, only when a value changed, never through React. Each piece
 * is marked `data-chrome`: the label layer keeps its labels out from under it (the frame, round the
 * stage's edge, is not).
 */
export function StageChrome() {
  const mode = useStore((s) => s.viewMode);
  const setViewMode = useStore((s) => s.setViewMode);
  const lens = useStore((s) => s.lens);
  const viewDrone = useStore((s) => s.viewDrone);
  const drawing = useStore((s) => s.drawing);
  const setDrawing = useStore((s) => s.setDrawing);
  // At the run's last tick nothing drawn could be applied (`runEnded`): the button is off, and says why.
  const ended = useStore(runEnded);
  const north = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const barLabel = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    const shown = { azimuth: NaN, mpp: NaN, mode: '' };
    const tick = () => {
      frame = requestAnimationFrame(tick);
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
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <>
      {lens !== 'picture' && <div className={`lens-frame ${lens}`} aria-hidden="true" />}
      <div className={`lens-tag ${lens}`} data-testid="lens-tag" data-lens={lens} data-chrome>
        {lensTag(lens, viewDrone)}
      </div>
      {lens === 'view' && (
        <div className="coverage-legend" data-testid="coverage-legend" data-chrome>
          {coverageLegend(viewDrone)}
        </div>
      )}
      <LensSwitch />
      <div className="compass" role="img" aria-label="North" data-chrome>
        <div ref={north} className="north">
          N
        </div>
      </div>
      <div className="scalebar" data-chrome>
        <div ref={bar} className="bar" data-testid="scale-bar" />
        <span ref={barLabel} data-testid="scale-label" />
      </div>
      <button
        type="button"
        className="draw-button"
        aria-pressed={drawing}
        disabled={ended && !drawing}
        onClick={() => setDrawing(!drawing)}
        title={ended && !drawing ? 'The run has ended: nothing more can be applied' : 'Draw a priority watch area (W)'}
        data-chrome
      >
        Watch area
      </button>
      <div className="segmented mode-switch" role="group" aria-label="View" data-chrome>
        <button type="button" aria-pressed={mode === 'map'} onClick={() => setViewMode('map')} title="Tactical map (M)">
          Map
        </button>
        <button type="button" aria-pressed={mode === '3d'} onClick={() => setViewMode('3d')} title="3D perspective (P)">
          3D
        </button>
      </div>
      <SettleStatus />
    </>
  );
}
