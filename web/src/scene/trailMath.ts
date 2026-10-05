import { TRAIL_PERIOD_TICKS, TRAIL_SAMPLES, TRAIL_STRIDE, type TrailLayer } from '../transport/frame';
import type { SimEvent } from '../transport/types';
import { type Grown, grow } from '../ui/trackNames';

/*
 * A track's trail (TR3, F18; build notes §2.1, §4.1): the station's last 60 s of its estimate, one sample a second, drawn
 * from the track's current position back through its samples. Pure, and allocation-free per frame.
 */

/** The age at which a trail has faded to its floor, s: its whole history. */
const TRAIL_FADE_S = 60;
/** The opacity of the oldest part of a trail. */
const TRAIL_FLOOR = 0.15;

/**
 * A trail's opacity at a point `ageS` old: 1 at the track, falling linearly to 0.15 at 60 s (notes §4.1). Opacity, never
 * hue or dash: the track's ink says what the track is, and a dashed line never means age (OD22). The one dotted part of a
 * trail says how it was made, not how old it is: a stale track's tail since its last measurement, where the estimate
 * coasted (`deadReckonedCount`; 2525D's dead-reckoning trailer, ruling 4).
 */
export function trailAlpha(ageS: number): number {
  return 1 - (1 - TRAIL_FLOOR) * Math.min(1, Math.max(0, ageS / TRAIL_FADE_S));
}

/** The tick of sample `s` (0 the newest) of every row of `layer`: the samples are whole seconds, newest first. */
export function sampleTick(layer: TrailLayer, s: number): number {
  return layer.tick - s * TRAIL_PERIOD_TICKS;
}

/** Whether any of `merges` falls in (t, pt]: a segment there would join a merged number's old samples to its new ones. */
function mergedBetween(merges: readonly number[] | undefined, t: number, pt: number): boolean {
  for (let i = 0; merges && i < merges.length; i++) if (merges[i] > t && merges[i] <= pt) return true;
  return false;
}

/**
 * Write row `row` of `layer` as segments into `pos` from segment `at` (three.js coordinates: x = e, y = `ground(e, n)`,
 * z = −n) and each end's opacity into `alpha` (two per segment, `trailAlpha` of its age at the display tick `tick`):
 * from the track at (e0, n0) to its newest sample, then back from sample to sample, until a NaN or `pos` is full. None
 * crosses any of `merges`, the ticks at which another number merged into this one (notes §2.1). A merge after `tick`
 * lies outside every segment's span, so a seek back needs no filtering.
 *
 * Each segment runs newer end first, so a row's first segment starts at the track's own position and ends at its newest
 * sample (unless a merge since that sample left it out). With `spans`
 * (two per segment), each end's tick is written too: the track's end at `tick`, every other at its sample's. A later
 * layer can then tell a segment's age and whether it lies after the track's last measurement (M1.5c's dotted
 * dead-reckoning tail, its sync point B2) without a change here. Returns the count written; allocates nothing.
 */
export function trailSegmentsInto(
  pos: Float32Array,
  alpha: Float32Array,
  at: number,
  layer: TrailLayer,
  row: number,
  tick: number,
  e0: number,
  n0: number,
  merges: readonly number[] | undefined,
  hz: number,
  ground: (e: number, n: number) => number,
  spans?: Float64Array,
): number {
  const o = row * TRAIL_STRIDE;
  const capacity = Math.floor(pos.length / 6);
  let pe = e0;
  let pn = n0;
  let pt = tick;
  let k = at;
  for (let s = 0; s < TRAIL_SAMPLES && k < capacity; s++) {
    const e = layer.data[o + 1 + 2 * s];
    const n = layer.data[o + 2 + 2 * s];
    if (Number.isNaN(e) || Number.isNaN(n)) break;
    const t = sampleTick(layer, s);
    if (!mergedBetween(merges, t, pt)) {
      const q = k * 6;
      pos[q] = pe;
      pos[q + 1] = ground(pe, pn);
      pos[q + 2] = -pn;
      pos[q + 3] = e;
      pos[q + 4] = ground(e, n);
      pos[q + 5] = -n;
      alpha[k * 2] = trailAlpha((tick - pt) / hz);
      alpha[k * 2 + 1] = trailAlpha((tick - t) / hz);
      if (spans) {
        spans[k * 2] = pt;
        spans[k * 2 + 1] = t;
      }
      k++;
    }
    pe = e;
    pn = n;
    pt = t;
  }
  return k - at;
}

/**
 * How many of the `n` segments from `at` (newest first) are dead-reckoned (2525D amplifier AI; ruling 4): those whose older
 * end (`spans[(at + k) * 2 + 1]`, as `trailSegmentsInto` writes it) is at or after `measuredTick`, the track's last
 * measurement, so the station's estimate coasted along all of them. The segment through the measurement stays solid (at most
 * 1 s of it coasted). Allocates nothing.
 */
export function deadReckonedCount(spans: Float64Array, at: number, n: number, measuredTick: number): number {
  let k = 0;
  while (k < n && spans[(at + k) * 2 + 1] >= measuredTick) k++;
  return k;
}

const log: Grown<Map<number, number[]>> = { events: null, n: 0, value: new Map() };
const fresh = () => new Map<number, number[]>();
function addMerge(m: Map<number, number[]>, { tick, kind }: SimEvent): void {
  if (!('TrackRenamed' in kind) || kind.TrackRenamed.retired === null) return;
  const ticks = m.get(kind.TrackRenamed.number);
  if (ticks) ticks.push(tick);
  else m.set(kind.TrackRenamed.number, [tick]);
}

/**
 * Each number's merge ticks (a rename that retired another number into it), in log order, grown with the log rather than
 * rebuilt (M9): a frame without new events reads it in constant time and allocates nothing.
 */
export function mergeBreaks(events: SimEvent[]): Map<number, number[]> {
  return grow(log, events, fresh, addMerge);
}
