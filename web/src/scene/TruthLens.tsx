import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useStore } from '../state/store';
import { TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
import { type Focus, focus, focusAlpha, trackRelated } from './focus';
import { type FrameCache, MAX_VEHICLES, frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { findTrack } from './linkSegments';
import { COLORS, DIM } from './palette';
import { sceneStats } from './sceneStats';
import { LIFT_M } from './Tracks';
import { type WideLineStyle, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/**
 * Error lines in the neutral truth colour, beneath every overlay of the picture (the footprint's
 * cells are at 6): the evaluator's view drawn as the poorer layer. Each line is one segment, so
 * translucent is safe.
 */
export const ERROR_LINE_STYLE: WideLineStyle = { color: COLORS.truth, widthPx: LINE_PX.errorLine, opacity: 0.8, renderOrder: 4, depthTest: false };

/** How many segments `errorLinesInto` wrote into each buffer. */
export interface ErrorLineCounts {
  full: number;
  dim: number;
}

/**
 * The Truth lens's error lines as segments in three.js coordinates, six floats each: from each
 * vehicle display frame `c` holds to the operator track the evaluator's custody rule pairs it with
 * (the vehicle layer's holder, the pairing the custody figure counts), both lifted `LIFT_M`. A
 * vehicle no track holds, or held by a track not in the frame, has none. With a selection (`f`),
 * lines of vehicles whose holder it does not relate to go to `dim`, the rest to `full`. Allocates nothing.
 */
export function errorLinesInto(full: Float32Array, dim: Float32Array, counts: ErrorLineCounts, c: FrameCache, f: Focus): ErrorLineCounts {
  counts.full = 0;
  counts.dim = 0;
  for (let v = 0; v < c.vehicleCount; v++) {
    const o = v * VEHICLE_STRIDE;
    const origin = c.vehicles[o + VEHICLE.holderOrigin];
    if (origin < 0) continue;
    const seq = c.vehicles[o + VEHICLE.holderSeq];
    const t = findTrack(c.tracks, c.trackCount, origin, seq);
    if (t < 0) continue;
    const strong = focusAlpha(f, trackRelated(f, origin, seq)) === 1;
    const out = strong ? full : dim;
    const k = strong ? counts.full : counts.dim;
    if ((k + 1) * 6 > out.length) continue;
    const s = k * 6;
    const ot = t * TRACK_STRIDE;
    out[s] = c.vehicles[o + VEHICLE.e];
    out[s + 1] = c.vehicles[o + VEHICLE.u] + LIFT_M;
    out[s + 2] = -c.vehicles[o + VEHICLE.n];
    out[s + 3] = c.tracks[ot + TRACK.e];
    out[s + 4] = c.tracks[ot + TRACK.u] + LIFT_M;
    out[s + 5] = -c.tracks[ot + TRACK.n];
    if (strong) counts.full++;
    else counts.dim++;
  }
  return counts;
}

/**
 * The Truth lens's error lines (spec §7.3), written by `errorLinesInto`; the ghosts themselves are
 * drawn by `Symbols`. It draws the vehicles the display frame holds, which `displayFrame` keeps to
 * the Truth lens, so it draws nothing in any other lens; and only while the Layers panel's toggle is on
 * (`layers.errorLines`, C13), read in the frame loop: off, nothing is computed, sent or drawn.
 */
export function TruthLens() {
  const res = useMemo(
    () => ({
      full: wideLines(MAX_VEHICLES, ERROR_LINE_STYLE),
      dim: wideLines(MAX_VEHICLES, { ...ERROR_LINE_STYLE, opacity: ERROR_LINE_STYLE.opacity * DIM }),
      counts: { full: 0, dim: 0 } as ErrorLineCounts,
    }),
    [],
  );
  useEffect(
    () => () => {
      disposeWideLines(res.full);
      disposeWideLines(res.dim);
    },
    [res],
  );

  useFrame((state) => {
    const n = res.counts;
    if (useStore.getState().layers.errorLines) {
      errorLinesInto(res.full.positions, res.dim.positions, n, frameCache, focus);
      // The vehicles and tracks move every frame, so the segments drawn are uploaded every frame.
      uploadWideLines(res.full, n.full);
      uploadWideLines(res.dim, n.dim);
    } else {
      n.full = 0;
      n.dim = 0;
    }
    showWideLines(res.full, n.full, state.size.width, state.size.height);
    showWideLines(res.dim, n.dim, state.size.width, state.size.height);
    sceneStats.errorLineSegments = res.full.geometry.instanceCount + res.dim.geometry.instanceCount;
  });

  return (
    <>
      <primitive object={res.full.line} />
      <primitive object={res.dim.line} />
    </>
  );
}
