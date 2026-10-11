import { addAfterEffect } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { view } from '../scene/CameraRig';
import { groundHeight } from '../scene/contextRing';
import { groundAt, pickGround } from '../scene/groundPick';
import { newStamp, pointer, restamp } from '../scene/pointer';
import { useStore } from '../state/store';
import type { SessionInfo, Vec2 } from '../transport/types';
import { readoutText, utmFrameOf } from './mgrs';

/** The readout off the map: over a panel, the rail or the timeline, or past the context ring (past the tile's edge without one). */
const OFF_MAP = '—';

const TITLES = {
  mgrs: 'Grid reference (MGRS, to 10 m) and elevation above mean sea level (MSL) under the pointer · click for latitude and longitude',
  latlon: 'Latitude and longitude, degrees, and elevation above mean sea level (MSL) under the pointer · click for the grid reference',
  local: 'Meters east and north of the map’s south-west corner, and elevation above mean sea level (MSL), under the pointer · no earth grid is available for this map',
};

/**
 * The button's accessible name: the control and its state, then what a click does (Task 6 review M1). Its text is the
 * reading under the pointer, and a dash whenever the pointer is off the map, as it is while someone tabs or points to
 * the button itself.
 */
const READOUT_LABELS = {
  mgrs: 'Coordinates as a grid reference (MGRS): switch to latitude and longitude',
  latlon: 'Coordinates as latitude and longitude: switch to the grid reference (MGRS)',
};

/** The mounted readout's step (`cursorFrame`); null while none is mounted. */
const readout = { step: null as (() => void) | null };

/**
 * Step the cursor readout: after each frame the canvas draws (registered with r3f's after-frame effect while the readout is
 * mounted: a camera move draws one), and from the stage's pointer events (`Scene.tsx`), after a move writes `pointer` and
 * when the pointer leaves the stage, since a pointer over a still map draws no frame. Nothing else steps it: a still page
 * runs no loop for it (render on demand; M1.5a's carry, M1.5d Task 10).
 */
export function cursorFrame(): void {
  readout.step?.();
}

/**
 * The cursor readout (design §4.3, F12; TR2): the ground under the pointer as MGRS to 10 m, or as latitude and longitude
 * after a click, with its elevation above mean sea level, the datum named as the card names it,
 * `11S QA 2231 3450 · 612 m MSL`: over the context ring too, from the ring's heights, and past the context ring a dash. Each
 * step (`cursorFrame`: a canvas frame, a pointer move or leave) checks whether the pointer or the view has moved (`restamp`,
 * a few comparisons, nothing allocated), and only then finds the ground under the pointer and writes the DOM, when the
 * words change (pre-flight L7). So it changes only as the operator moves the pointer or the camera: no figure that jitters
 * (spec §9 rule 7).
 *
 * A tile with no UTM frame the view reads (`utmFrameOf`: a synthetic test world, pre-flight H4, or a southern zone's) reads
 * in its own metres east and north of its south-west corner, `E 1270 m N 645 m · 612 m MSL`, and is no button, having no
 * other form to switch to. Its title claims nothing of the tile beyond that (Task 6 review M3).
 */
export function CursorReadout({ session }: { session: SessionInfo }) {
  const format = useStore((s) => s.coordFormat);
  const ctx = useStore((s) => s.context);
  const toggle = useStore((s) => s.toggleCoordFormat);
  const out = useRef<HTMLSpanElement>(null);
  const frame = useMemo(() => utmFrameOf(session.terrain.header), [session]);
  // The pick follows the ring's heights over the ring, so a 3D pick lands where the ring is drawn; past it, the tile's
  // edge carried on, so the ray still meets a level (`pickGround`).
  const ground = useMemo(() => pickGround(session.terrain.header, session.terrain.heights, ctx), [session, ctx]);
  useEffect(() => {
    const { header, heights } = session.terrain;
    // The point under the pointer, written in place by each pick: a pointer move allocates nothing.
    const found: Vec2 = { e: 0, n: 0 };
    const stamp = newStamp();
    let shown = '';
    const show = (text: string) => {
      if (text !== shown && out.current) out.current.textContent = shown = text;
    };
    const step = () => {
      const camera = view.camera;
      if (!camera) {
        show(OFF_MAP);
        return;
      }
      if (!restamp(stamp, pointer, camera, view.width, view.height)) return;
      const g = pointer.on ? groundAt(camera, pointer.x, pointer.y, view.width, view.height, ground, found) : null;
      show(g ? readoutText(g.e, g.n, groundHeight(header, heights, ctx, g.e, g.n), frame, format) : OFF_MAP);
    };
    readout.step = step;
    // Once now, from a fresh stamp: a new format, or the ring's heights, show without the pointer or the camera moving.
    step();
    const off = addAfterEffect(cursorFrame);
    return () => {
      off();
      if (readout.step === step) readout.step = null;
    };
    // The ring arriving restarts it, so its heights show without the pointer moving.
  }, [session, frame, format, ctx, ground]);
  if (!frame) {
    return (
      <span className="cursor-readout mono" data-testid="cursor-readout" data-grid="local" title={TITLES.local}>
        <span ref={out} />
      </span>
    );
  }
  return (
    <button type="button" className="cursor-readout mono" data-testid="cursor-readout" data-grid="utm" title={TITLES[format]} aria-label={READOUT_LABELS[format]} onClick={toggle}>
      <span ref={out} />
    </button>
  );
}
