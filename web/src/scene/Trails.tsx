import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { type SkeinState, useStore } from '../state/store';
import { TRACK, TRACK_STRIDE, TRAIL_PERIOD_TICKS, TRAIL_SAMPLES, TRAIL_STRIDE, type TrailLayer } from '../transport/frame';
import type { SessionInfo, SimEvent } from '../transport/types';
import { view } from './CameraRig';
import { heightAt } from './coords';
import { type Focus, focus, focusAlpha, trackRelated } from './focus';
import { type FrameCache, MAX_TRACKS, frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { MASK_INK, dimInto, trackColorInto } from './palette';
import { sceneStats } from './sceneStats';
import { isStale } from './trackState';
import { LIFT_M } from './Tracks';
import { deadReckonedCount, mergeBreaks, trailSegmentsInto } from './trailMath';
import {
  type WideLineStyle,
  type WideLines,
  disposeWideLines,
  scaleDashes,
  segmentDistancesInto,
  showWideLines,
  uploadWideLines,
  wideLines,
} from './wideLines';

/**
 * Trails take each vertex's colour as written (`MASK_INK`), at opacity 1 like the ellipse outline: a trail is joined from
 * short pieces whose round caps overlap at every joint, so its fade is mixed into the colour (`dimInto`) rather than
 * blended. Under the footprint (6, 7), the stalks (8), the links (9) and the ellipses (10, 11), and over the areas (3) and
 * the Truth lens's error lines (4) (L15).
 */
export const TRAIL_STYLE: WideLineStyle = { color: MASK_INK, widthPx: LINE_PX.trail, opacity: 1, renderOrder: 5, depthTest: false, vertexColors: true };

/**
 * The dead-reckoning tail (2525D amplifier AI; ruling 4): a stale track's trail since its last measurement, dotted, in its
 * stale ink at full opacity, never faded for age (Q4), and dimmed by a selection as the rest. Drawn with the trails, at
 * their weight: dots as long as the line is wide (1.5 px; a dash drops its round caps), 3 px apart, so it reads as dotted,
 * never as a dashed (planned) line.
 */
export const DR_STYLE: WideLineStyle = {
  color: MASK_INK,
  widthPx: LINE_PX.deadReckoned,
  opacity: 1,
  renderOrder: 5,
  depthTest: false,
  vertexColors: true,
  dash: { on: 1.5, gap: 3 },
  dynamicDash: true,
};

/**
 * Pairs of a track's colour and its focus whose mixes a frame keeps at once: a fresh and a stale ink (OD22), each dimmed and
 * not, so every frame's inks fit and none is mixed twice (`Mixes.evictions`).
 */
const MIXED_INKS = 4;
/** The ages a frame draws a trail's ends at: each sample's, and the track's own. */
const AGES = TRAIL_SAMPLES + 1;

/**
 * The colours mixed in one frame (one `trailsInto` call), by ink and age. Every row's samples are of the same ticks, so every
 * track of one colour and focus takes the same colour at each sample: each is mixed once a frame rather than once a vertex.
 * Up to `MIXED_INKS` pairs of ink and focus are kept, the oldest given up for a new one.
 */
export interface Mixes {
  /** The `trailsInto` call this frame's mixes belong to. */
  call: number;
  /** Each slot's ink (linear r, g, b) and its focus multiplier, and the call it was taken for. */
  key: Float64Array;
  keyCall: Uint32Array;
  /** Each slot's colour at each age, and the call it was mixed in. */
  rgb: Float32Array;
  mixed: Uint32Array;
  next: number;
  /**
   * Slots taken from an ink mixed earlier in the same call: none while the frame's inks and focus levels fit `MIXED_INKS`;
   * `Trails.test.ts` pins 0 at 256 tracks (Task 8 review n-2: under the old age ramp the cache thrashed).
   */
  evictions: number;
}

/** The layer's scratch: its lines' own buffers (six floats a segment), each segment end's opacity and tick, and its mixes. */
export interface TrailBuffers {
  positions: Float32Array;
  colors: Float32Array;
  alpha: Float32Array;
  /** Each segment end's tick (`trailSegmentsInto`'s `spans`): its age, for its color, and whether it coasted (the dotted tail). */
  spans: Float64Array;
  ink: THREE.Color;
  mix: THREE.Color;
  mixes: Mixes;
}

/** Scratch over `lines`' buffers, vertex-coloured (`TRAIL_STYLE`): two opacities and ticks a segment, allocated once. */
export function trailBuffers(lines: WideLines): TrailBuffers {
  if (!lines.colors) throw new Error('trails are drawn vertex-coloured');
  const mixes = {
    call: 0,
    key: new Float64Array(MIXED_INKS * 4),
    keyCall: new Uint32Array(MIXED_INKS),
    rgb: new Float32Array(MIXED_INKS * AGES * 3),
    mixed: new Uint32Array(MIXED_INKS * AGES),
    next: 0,
    evictions: 0,
  };
  const ends = lines.capacity * 2;
  return {
    positions: lines.positions,
    colors: lines.colors,
    alpha: new Float32Array(ends),
    spans: new Float64Array(ends),
    ink: new THREE.Color(),
    mix: new THREE.Color(),
    mixes,
  };
}

/**
 * The slot holding this frame's mixes of `ink` at focus `related`: found, or taken from the oldest (an eviction when that
 * slot was taken in this call). Exported for `Trails.test.ts`, which overflows it on purpose: real inks never do.
 */
export function mixSlot(m: Mixes, ink: THREE.Color, related: number): number {
  for (let i = 0; i < MIXED_INKS; i++) {
    const k = i * 4;
    if (m.keyCall[i] === m.call && m.key[k] === ink.r && m.key[k + 1] === ink.g && m.key[k + 2] === ink.b && m.key[k + 3] === related) return i;
  }
  const i = m.next;
  if (m.keyCall[i] === m.call) m.evictions++;
  m.next = (i + 1) % MIXED_INKS;
  m.key[i * 4] = ink.r;
  m.key[i * 4 + 1] = ink.g;
  m.key[i * 4 + 2] = ink.b;
  m.key[i * 4 + 3] = related;
  m.keyCall[i] = m.call;
  // Its colours were mixed for another ink: none counts as mixed this call.
  m.mixed.fill(0, i * AGES, (i + 1) * AGES);
  return i;
}

/**
 * The dotted layer's scratch: its lines' own buffers (six floats a segment), and how many segments the last build moved
 * there. Made over lines as large as the solid layer's (`trailLayers`): a build moves at most the segments it wrote.
 */
export interface DeadReckonedBuffers {
  positions: Float32Array;
  colors: Float32Array;
  count: number;
}

export function deadReckonedBuffers(lines: WideLines): DeadReckonedBuffers {
  if (!lines.colors) throw new Error('the dead-reckoned tail is drawn vertex-colored');
  return { positions: lines.positions, colors: lines.colors, count: 0 };
}

/** A trail layer's rows by station number (rows are matched by number, never by row: notes §2.3). */
export interface TrailRows {
  layer: TrailLayer | null;
  row: Map<number, number>;
}

export function newTrailRows(): TrailRows {
  return { layer: null, row: new Map() };
}

/** Index `layer`'s rows by number, only when it is another layer than the one indexed: the store keeps each until a new one. */
export function indexTrails(r: TrailRows, layer: TrailLayer | null): void {
  if (r.layer === layer) return;
  r.layer = layer;
  r.row.clear();
  for (let i = 0; layer && i < layer.rows; i++) r.row.set(layer.data[i * TRAIL_STRIDE], i);
}

/**
 * The display frame's trails (TR3, F18; design §4.6) into `out`: for each track with a station number and a row, its
 * last 60 s from its current position back (`trailSegmentsInto`), broken at the ticks other numbers merged into it
 * (`mergeBreaks` over the log `events`). Each vertex takes the track's own colour (`trackColorInto`, the one the
 * symbol, the ellipse and the leader take, so a change to the age rule reaches the trail with them), at its age's
 * opacity times the focus's (`focusAlpha`: dimmed with everything the selection does not relate to), mixed over the
 * ground (`dimInto`).
 *
 * Station history, so only in the lenses that draw the station's picture: none under View as (design §4.6). The lens the
 * display frame was filled for decides (`c.lens`, stamped with it by `driveFrame`), so the frame a switch lands in draws
 * none, and no track a View-as frame holds can match a row. The fade follows the display frame's tick, never a clock: a
 * paused scene draws the same trails, and asks for no frame.
 *
 * With `dr`, a stale track's dead-reckoned segments move to the dotted layer (2525D amplifier AI; ruling 4): those since its
 * last measurement (`deadReckonedCount`), the tick its age counts back to from the display tick (frame and age are the newer
 * engine frame's, whole ticks), in the stale ink at the focus's opacity alone, never the age's (Q4). Stale by the one rule
 * (`isStale`), held or not; a fresh track's coasting stays solid. View as draws neither layer. Returns the solid segments
 * written; allocates nothing.
 */
export function trailsInto(
  out: TrailBuffers,
  c: FrameCache,
  f: Focus,
  rows: TrailRows,
  events: SimEvent[],
  hz: number,
  ground: (e: number, n: number) => number,
  dr: DeadReckonedBuffers | null = null,
): number {
  if (dr) dr.count = 0;
  const layer = rows.layer;
  if (!layer || c.lens === 'view') return 0;
  const merges = mergeBreaks(events);
  const { positions, colors, alpha, spans, ink, mix, mixes } = out;
  // A new frame: what was mixed for the last is of other ages.
  mixes.call = (mixes.call % 0xfffffffe) + 1;
  let k = 0;
  for (let i = 0; i < c.trackCount; i++) {
    const o = i * TRACK_STRIDE;
    const number = c.tracks[o + TRACK.number];
    const row = number > 0 ? rows.row.get(number) : undefined;
    if (row === undefined) continue;
    const from = k;
    k += trailSegmentsInto(positions, alpha, k, layer, row, c.tick, c.tracks[o + TRACK.e], c.tracks[o + TRACK.n], merges.get(number), hz, ground, spans);
    const age = c.tracks[o + TRACK.age];
    trackColorInto(ink, age);
    const related = focusAlpha(f, trackRelated(f, c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq]));
    const slot = mixSlot(mixes, ink, related) * AGES;
    for (let v = from * 2; v < k * 2; v++) {
      // The end's age: the track's own, or its sample's (its index, a whole number from 0 to 59). Its opacity follows.
      const t = spans[v];
      const at = slot + (t === c.tick ? TRAIL_SAMPLES : (layer.tick - t) / TRAIL_PERIOD_TICKS);
      if (mixes.mixed[at] !== mixes.call) {
        dimInto(mix.copy(ink), alpha[v] * related);
        mixes.rgb[at * 3] = mix.r;
        mixes.rgb[at * 3 + 1] = mix.g;
        mixes.rgb[at * 3 + 2] = mix.b;
        mixes.mixed[at] = mixes.call;
      }
      colors[v * 3] = mixes.rgb[at * 3];
      colors[v * 3 + 1] = mixes.rgb[at * 3 + 1];
      colors[v * 3 + 2] = mixes.rgb[at * 3 + 2];
    }
    // The dead-reckoning tail (2525D AI; ruling 4): a stale track's segments since its last measurement move to the dotted
    // layer; the rest close up behind them, so each segment draws once, solid or dotted. The dots take the stale ink at full
    // opacity, with no fade for age (Q4): the newest part of a stale trail, and the only cue for where the track was last
    // measured. At full value the stale ink reads 3.16:1 on lit terrain (design §4.1), past the 3:1 a line needs. A
    // selection's dim still reaches it (rule 6).
    if (dr !== null && isStale(age)) {
      const d = deadReckonedCount(spans, from, k - from, c.tick - Math.round(age * hz));
      dimInto(mix.copy(ink), related);
      for (let j = 0; j < d * 6; j++) dr.positions[dr.count * 6 + j] = positions[from * 6 + j];
      for (let v = dr.count * 2; v < (dr.count + d) * 2; v++) {
        dr.colors[v * 3] = mix.r;
        dr.colors[v * 3 + 1] = mix.g;
        dr.colors[v * 3 + 2] = mix.b;
      }
      dr.count += d;
      positions.copyWithin(from * 6, (from + d) * 6, k * 6);
      colors.copyWithin(from * 6, (from + d) * 6, k * 6);
      k -= d;
    }
  }
  return k;
}

/** The inputs `trailsInto` reads of each track: e, n, its age (its ink), its number (its row) and its focus multiplier. */
const TRACK_INPUTS = 5;

/**
 * What the trails were last built from: every input `trailsInto` reads, and the segments it wrote. A frame that changes
 * none of them (a paused pan, zoom or fly, a label's owed frame) rebuilds and uploads nothing, and the GPU keeps the
 * segments it has (Task 8 review m-4). The camera reaches the trails through the lines' resolution alone, set every frame.
 */
export interface TrailInputs {
  layer: TrailLayer | null;
  events: SimEvent[] | null;
  terrain: object | null;
  hz: number;
  lens: FrameCache['lens'] | null;
  tick: number;
  trackCount: number;
  /** `TRACK_INPUTS` per track, in the display frame's order. */
  tracks: Float64Array;
  /** The segments built from them: solid, and dotted (the dead-reckoning tail, from the same inputs). */
  drawn: number;
  drDrawn: number;
}

export function newTrailInputs(): TrailInputs {
  return { layer: null, events: null, terrain: null, hz: 0, lens: null, tick: NaN, trackCount: -1, tracks: new Float64Array(MAX_TRACKS * TRACK_INPUTS), drawn: 0, drDrawn: 0 };
}

/** Whether `v` differs from `a[i]`, written there either way. */
function differs(a: Float64Array, i: number, v: number): boolean {
  if (a[i] === v) return false;
  a[i] = v;
  return true;
}

/**
 * Whether `trailsInto` must run again: whether any input it reads differs from those `m` holds, which take the new ones.
 * The layer and the log by identity (the store replaces each, never edits it), the session's terrain and tick rate, the
 * lens the display frame was filled for, its tick (the fade's ages), and each track's position, age, number and focus
 * multiplier (the selection's related set: `focusAlpha`). A value that is NaN always differs, so it never hides a change.
 * Allocates nothing.
 */
export function trailsDue(m: TrailInputs, c: FrameCache, f: Focus, layer: TrailLayer | null, events: SimEvent[], hz: number, terrain: object): boolean {
  let due = m.layer !== layer || m.events !== events || m.terrain !== terrain || m.hz !== hz || m.lens !== c.lens || m.tick !== c.tick || m.trackCount !== c.trackCount;
  m.layer = layer;
  m.events = events;
  m.terrain = terrain;
  m.hz = hz;
  m.lens = c.lens;
  m.tick = c.tick;
  m.trackCount = c.trackCount;
  for (let i = 0; i < Math.min(c.trackCount, MAX_TRACKS); i++) {
    const o = i * TRACK_STRIDE;
    const q = i * TRACK_INPUTS;
    const related = focusAlpha(f, trackRelated(f, c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq]));
    // Each written whatever came before it: `m` ends holding every new input.
    due = differs(m.tracks, q, c.tracks[o + TRACK.e]) || due;
    due = differs(m.tracks, q + 1, c.tracks[o + TRACK.n]) || due;
    due = differs(m.tracks, q + 2, c.tracks[o + TRACK.age]) || due;
    due = differs(m.tracks, q + 3, c.tracks[o + TRACK.number]) || due;
    due = differs(m.tracks, q + 4, related) || due;
  }
  return due;
}

/** The terrain the trails lie on: the session's, set by the layer before it draws, so `ground` is no closure made per frame. */
let terrain: SessionInfo['terrain'] | null = null;

/** Where a trail point is drawn: as high above the ground under it as the track overlays (`LIFT_M`). */
function ground(e: number, n: number): number {
  return (terrain ? heightAt(terrain.header, terrain.heights, e, n) : 0) + LIFT_M;
}

/** The trails' two layers, solid and dotted, with their scratch and what they were last built from: made once. */
export interface TrailLayers {
  lines: WideLines;
  out: TrailBuffers;
  drLines: WideLines;
  dr: DeadReckonedBuffers;
  rows: TrailRows;
  inputs: TrailInputs;
}

/** Both layers at the most tracks drawn, each with its whole 60 s: the dotted one as large, so a build never overfills it. */
export function trailLayers(): TrailLayers {
  const lines = wideLines(MAX_TRACKS * TRAIL_SAMPLES, TRAIL_STYLE);
  const drLines = wideLines(MAX_TRACKS * TRAIL_SAMPLES, DR_STYLE);
  return { lines, out: trailBuffers(lines), drLines, dr: deadReckonedBuffers(drLines), rows: newTrailRows(), inputs: newTrailInputs() };
}

/** Free both layers' GPU buffers and programs, solid and dotted (about 0.86 MB the dotted one alone): on unmount. */
export function disposeTrailLayers(res: TrailLayers): void {
  disposeWideLines(res.lines);
  disposeWideLines(res.drLines);
}

/**
 * One frame of the trails: both layers rebuilt and uploaded only when what they draw from has changed (`trailsDue`; Task 8
 * review m-4), the dotted one's distances with them; every frame, the lines sized to the canvas (`width` × `height` px)
 * and the dots kept their size in px at the view's scale (`mpp`), as the pending areas' dashes are, uploading nothing.
 * While the Layers panel hides them (`layers.trails`, C13) neither layer draws and nothing is rebuilt: on again, what
 * changed meanwhile is rebuilt once (`trailsDue` still holds the inputs last built), else the segments sent are drawn.
 * Reads the store's state it is given, writes none. Allocates nothing.
 */
export function drawTrails(
  res: TrailLayers,
  c: FrameCache,
  f: Focus,
  s: Pick<SkeinState, 'trails' | 'events' | 'layers'>,
  session: Pick<SessionInfo, 'tickHz' | 'terrain'>,
  width: number,
  height: number,
  mpp: number,
): void {
  const { inputs } = res;
  if (!s.layers.trails) {
    showWideLines(res.lines, 0, width, height);
    showWideLines(res.drLines, 0, width, height);
    sceneStats.trailSegments = 0;
    sceneStats.drSegments = 0;
    return;
  }
  terrain = session.terrain;
  indexTrails(res.rows, s.trails);
  if (trailsDue(inputs, c, f, res.rows.layer, s.events, session.tickHz, session.terrain)) {
    inputs.drawn = trailsInto(res.out, c, f, res.rows, s.events, session.tickHz, ground, res.dr);
    inputs.drDrawn = res.dr.count;
    // A playing track moves every frame, and its trail's first segment with it: the segments drawn are uploaded.
    uploadWideLines(res.lines, inputs.drawn);
    segmentDistancesInto(res.drLines, inputs.drDrawn);
    uploadWideLines(res.drLines, inputs.drDrawn);
    sceneStats.trailBuilds++;
  }
  showWideLines(res.lines, inputs.drawn, width, height);
  scaleDashes(res.drLines, mpp);
  showWideLines(res.drLines, inputs.drDrawn, width, height);
  sceneStats.trailSegments = inputs.drawn;
  sceneStats.drSegments = inputs.drDrawn;
}

/**
 * Each operator track's trail (TR3, F18): its last 60 s from the station's history (the store's `trails`, the newest layer
 * a frame brought), 1.5 px in the track's own ink, fading from 1.0 to 0.15 with age, and dimmed under focus and context
 * (`trailsInto`); a stale track's tail since its last measurement dotted (ruling 4). Picture and Truth draw them; View as
 * does not. The layer changes once a simulated second (a new trail layer), and the canvas draws for it as for any store
 * change it shows (`trails` is drawn: `pace.test.ts`); it keeps no clock of its own. It rebuilds and uploads only when what
 * it draws from has changed (`drawTrails`): while playing, every frame; paused, a pan, a zoom or a fly sends nothing. Both
 * layers are mounted from the start, so the dotted one's material compiles in the first frame, not when a track first goes
 * stale. Allocates nothing per frame.
 */
export function Trails({ session }: { session: SessionInfo }) {
  const res = useMemo(trailLayers, []);
  useEffect(() => () => disposeTrailLayers(res), [res]);

  useFrame((state) => drawTrails(res, frameCache, focus, useStore.getState(), session, state.size.width, state.size.height, view.mpp));

  return (
    <>
      <primitive object={res.lines.line} />
      <primitive object={res.drLines.line} />
    </>
  );
}
