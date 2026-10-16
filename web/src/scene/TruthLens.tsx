import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { type SkeinState, useStore } from '../state/store';
import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
import { rowSilent } from './contact';
import { type Focus, droneRelated, focus, focusAlpha, trackRelated } from './focus';
import { type FrameCache, MAX_DRONES, MAX_VEHICLES, frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { FOOTPRINT_OUTLINE_ALPHA } from './Footprint';
import { findTrack } from './linkSegments';
import { COLORS, DIM, premixed } from './palette';
import { sceneStats } from './sceneStats';
import { LIFT_M } from './Tracks';
import { type WideLineStyle, type WideLines, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/**
 * Error lines in the neutral truth colour, beneath every overlay of the picture (the footprint's
 * cells are at 6): the evaluator's view drawn as the poorer layer. Each line is one segment, so
 * translucent is safe.
 */
export const ERROR_LINE_STYLE: WideLineStyle = { color: COLORS.truth, widthPx: LINE_PX.errorLine, opacity: 0.8, renderOrder: 4, depthTest: false };

/**
 * The selected drone's error line (design batch Q16): an error line's width and order, in the footprint outline's ink,
 * opaque (premixed over the lit terrain, `premixed`), so the selection ring, this line and the drone's ghost read as one
 * drone, and the line as no spoke of the fan of its true links.
 */
export const SELECTED_ERROR_LINE_STYLE: WideLineStyle = { ...ERROR_LINE_STYLE, color: premixed('selection', FOOTPRINT_OUTLINE_ALPHA, 'terrainLit'), opacity: 1 };

/** How many segments `errorLinesInto` wrote into each buffer. */
export interface ErrorLineCounts {
  full: number;
  dim: number;
}

/** How many segments `droneErrorLinesInto` wrote into each buffer: the selected drone's own among them. */
export interface DroneErrorLineCounts extends ErrorLineCounts {
  selected: number;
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
 * Truth's drone error lines (U1): from each silent drone's true position (the drone layer) to where the station holds it
 * (its fleet row), at the drones' heights; split by the selection as the vehicles' are, the selected drone's own into
 * `selected` and no other set (design batch Q16). Allocates nothing.
 */
export function droneErrorLinesInto(full: Float32Array, dim: Float32Array, selected: Float32Array, counts: DroneErrorLineCounts, c: FrameCache, f: Focus): DroneErrorLineCounts {
  counts.full = 0;
  counts.dim = 0;
  counts.selected = 0;
  const chosen = f.selection?.kind === 'drone' ? f.selection.id : -1;
  for (let i = 0; i < c.fleetCount; i++) {
    if (!rowSilent(c, i)) continue;
    const id = c.fleet[i * FLEET_STRIDE + FLEET.id];
    if (id < 1 || id > c.droneCount) continue;
    const own = id === chosen;
    const strong = focusAlpha(f, droneRelated(f, id)) === 1;
    const out = own ? selected : strong ? full : dim;
    const k = own ? counts.selected : strong ? counts.full : counts.dim;
    if ((k + 1) * 6 > out.length) continue;
    const t = (id - 1) * DRONE_STRIDE;
    const o = i * FLEET_STRIDE;
    const at = k * 6;
    out[at] = c.drones[t + DRONE.e];
    out[at + 1] = c.drones[t + DRONE.u];
    out[at + 2] = -c.drones[t + DRONE.n];
    out[at + 3] = c.fleet[o + FLEET.e];
    out[at + 4] = c.fleet[o + FLEET.u];
    out[at + 5] = -c.fleet[o + FLEET.n];
    if (own) counts.selected++;
    else if (strong) counts.full++;
    else counts.dim++;
  }
  return counts;
}

/**
 * The Truth lens's five error-line sets, made once: the vehicles' (`MAX_VEHICLES`) and the drones' (`MAX_DRONES`, U1), each
 * full and dimmed, in `ERROR_LINE_STYLE` and its dim twin; the selected drone's (one line, `SELECTED_ERROR_LINE_STYLE`,
 * design batch Q16); and the counts each frame writes.
 */
export interface ErrorLineLayers {
  full: WideLines;
  dim: WideLines;
  droneFull: WideLines;
  droneDim: WideLines;
  droneSelected: WideLines;
  counts: ErrorLineCounts;
  droneCounts: DroneErrorLineCounts;
}

/** The five sets at their most segments, and their counts at none. */
export function errorLineLayers(): ErrorLineLayers {
  const dimStyle: WideLineStyle = { ...ERROR_LINE_STYLE, opacity: ERROR_LINE_STYLE.opacity * DIM };
  return {
    full: wideLines(MAX_VEHICLES, ERROR_LINE_STYLE),
    dim: wideLines(MAX_VEHICLES, dimStyle),
    droneFull: wideLines(MAX_DRONES, ERROR_LINE_STYLE),
    droneDim: wideLines(MAX_DRONES, dimStyle),
    droneSelected: wideLines(1, SELECTED_ERROR_LINE_STYLE),
    counts: { full: 0, dim: 0 },
    droneCounts: { full: 0, dim: 0, selected: 0 },
  };
}

/** Free the five sets' GPU buffers and programs (`disposeWideLines`): on unmount, all together. */
export function disposeErrorLineLayers(res: ErrorLineLayers): void {
  disposeWideLines(res.full);
  disposeWideLines(res.dim);
  disposeWideLines(res.droneFull);
  disposeWideLines(res.droneDim);
  disposeWideLines(res.droneSelected);
}

/**
 * One frame of Truth's error lines: while the Layers panel's toggle is on (`s.layers.errorLines`, C13: one toggle, one Layers
 * row, for every error line Truth draws), the vehicles' (`errorLinesInto`) and the drones' (`droneErrorLinesInto`, U1, the
 * selected drone's in its own set) written, uploaded and shown on a canvas `width` × `height` px; off, every set shows none
 * and nothing is computed or sent. `sceneStats.errorLineSegments` counts what all five sets drew. Reads the store's state it
 * is given, writes none. Allocates nothing.
 */
export function drawErrorLines(res: ErrorLineLayers, c: FrameCache, f: Focus, s: Pick<SkeinState, 'layers'>, width: number, height: number): void {
  const n = res.counts;
  const d = res.droneCounts;
  if (s.layers.errorLines) {
    errorLinesInto(res.full.positions, res.dim.positions, n, c, f);
    droneErrorLinesInto(res.droneFull.positions, res.droneDim.positions, res.droneSelected.positions, d, c, f);
    // The vehicles, tracks and drones move every frame, so the segments drawn are uploaded every frame.
    uploadWideLines(res.full, n.full);
    uploadWideLines(res.dim, n.dim);
    uploadWideLines(res.droneFull, d.full);
    uploadWideLines(res.droneDim, d.dim);
    uploadWideLines(res.droneSelected, d.selected);
  } else {
    n.full = 0;
    n.dim = 0;
    d.full = 0;
    d.dim = 0;
    d.selected = 0;
  }
  showWideLines(res.full, n.full, width, height);
  showWideLines(res.dim, n.dim, width, height);
  showWideLines(res.droneFull, d.full, width, height);
  showWideLines(res.droneDim, d.dim, width, height);
  showWideLines(res.droneSelected, d.selected, width, height);
  sceneStats.errorLineSegments =
    res.full.geometry.instanceCount +
    res.dim.geometry.instanceCount +
    res.droneFull.geometry.instanceCount +
    res.droneDim.geometry.instanceCount +
    res.droneSelected.geometry.instanceCount;
}

/**
 * The Truth lens's error lines (spec §7.3), written by `errorLinesInto`, and its drone error lines (U1), written by
 * `droneErrorLinesInto`, the selected drone's in the selection's ink (design batch Q16); the ghosts themselves are drawn by
 * `Symbols`. It draws the vehicles and the drone layer the display frame holds, which `displayFrame` keeps to the Truth lens,
 * so it draws nothing in any other lens; and only while the Layers panel's toggle is on (`layers.errorLines`, C13), read in
 * the frame loop (`drawErrorLines`): off, nothing is computed, sent or drawn.
 */
export function TruthLens() {
  const res = useMemo(errorLineLayers, []);
  useEffect(() => () => disposeErrorLineLayers(res), [res]);

  useFrame((state) => drawErrorLines(res, frameCache, focus, useStore.getState(), state.size.width, state.size.height));

  return (
    <>
      <primitive object={res.full.line} />
      <primitive object={res.dim.line} />
      <primitive object={res.droneFull.line} />
      <primitive object={res.droneDim.line} />
      <primitive object={res.droneSelected.line} />
    </>
  );
}
