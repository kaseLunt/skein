import { expect, test } from 'vitest';
import { TRAIL_STRIDE } from '../transport/frame';
import type { SimEvent } from '../transport/types';
import { deadReckonedCount, mergeBreaks, sampleTick, trailAlpha, trailSegmentsInto } from './trailMath';

test('a trail runs from the track to its newest sample, then back, fading with age; it stops at a gap and never crosses a merge (TR3, F18)', () => {
  const data = new Float32Array(TRAIL_STRIDE).fill(NaN);
  data.set([7, 10, 50, 20, 50, 30, 50]); // number 7, samples at ticks 100, 90 and 80, then none
  const layer = { tick: 100, rows: 1, data };
  const [pos, alpha] = [new Float32Array(60), new Float32Array(20)];
  expect(trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, undefined, 10, () => 0)).toBe(3);
  expect(Array.from(pos.subarray(0, 6))).toEqual([5, 0, -50, 10, 0, -50]);
  expect([alpha[0], alpha[1], alpha[5]]).toEqual([1, Math.fround(trailAlpha(0.4)), Math.fround(trailAlpha(2.4))]);
  // A merge into number 7 at tick 85: no segment joins the samples at 90 and 80.
  expect(trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, [85], 10, () => 0)).toBe(2);
  // Two merges within the 60 s: each breaks it, the earlier as well as the later (M9).
  expect(trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, [85, 95], 10, () => 0)).toBe(1);
  expect([trailAlpha(0), trailAlpha(60), trailAlpha(90)]).toEqual([1, 0.15000000000000002, 0.15000000000000002]);
  // A gap: no sample at 80 but one at 70 (the ledger keeps none today, but a NaN pair must end the row, never be bridged).
  const gapped = new Float32Array(TRAIL_STRIDE).fill(NaN);
  gapped.set([7, 10, 50, 20, 50, NaN, NaN, 40, 50]); // samples at ticks 100 and 90, none at 80, one at 70
  const spans = new Float64Array(20);
  expect(trailSegmentsInto(pos, alpha, 0, { tick: 100, rows: 1, data: gapped }, 0, 104, 5, 50, undefined, 10, () => 0, spans)).toBe(2);
  expect(Array.from(spans.subarray(0, 4))).toEqual([104, 100, 100, 90]);
});

test('a merge on a whole second breaks the segment that reaches the sample before it: that tick took its sample after the merge (Task 8 review m-1)', () => {
  // The station applies a step's renames, then takes that tick's sample (`ledger.rs`): with a merge at 90, the sample at
  // 90 is the merged track's, the one at 80 the old number's.
  const data = new Float32Array(TRAIL_STRIDE).fill(NaN);
  data.set([7, 10, 50, 20, 50, 30, 50]); // samples at ticks 100, 90 and 80
  const layer = { tick: 100, rows: 1, data };
  const [pos, alpha, spans] = [new Float32Array(60), new Float32Array(20), new Float64Array(20)];
  // At 90: the track → 100 and 100 → 90 kept, 90 → 80 left out.
  expect(trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, [90], 10, () => 0, spans)).toBe(2);
  expect(Array.from(spans.subarray(0, 4))).toEqual([104, 100, 100, 90]);
  // At the display tick, 104: only the track's own segment, from after the merge to the sample before it, is left out.
  expect(trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, [104], 10, () => 0, spans)).toBe(2);
  expect(Array.from(spans.subarray(0, 4))).toEqual([100, 90, 90, 80]);
  // At the newest sample's own tick, shown at that tick: the track and that sample are both after it, so the track → 100
  // stays, 100 → 90 goes, and 90 → 80 stays.
  expect(trailSegmentsInto(pos, alpha, 0, layer, 0, 100, 10, 50, [100], 10, () => 0, spans)).toBe(2);
  expect(Array.from(spans.subarray(0, 4))).toEqual([100, 100, 90, 80]);
});

test("each segment's end ticks are written on request, newer end first: what a later layer needs to tell a dead-reckoned tail (M1.5c B2)", () => {
  const data = new Float32Array(TRAIL_STRIDE).fill(NaN);
  data.set([7, 10, 50, 20, 50, 30, 50]);
  const layer = { tick: 100, rows: 1, data };
  const [pos, alpha, spans] = [new Float32Array(60), new Float32Array(20), new Float64Array(20)];
  expect(trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, undefined, 10, () => 0, spans)).toBe(3);
  expect(Array.from(spans.subarray(0, 6))).toEqual([104, 100, 100, 90, 90, 80]);
  // From segment 1 on, after a merge at 85: the track's two segments, the 90–80 one left out.
  expect(trailSegmentsInto(pos, alpha, 1, layer, 0, 104, 5, 50, [85], 10, () => 0, spans)).toBe(2);
  expect(Array.from(spans.subarray(2, 6))).toEqual([104, 100, 100, 90]);
  expect(sampleTick(layer, 59)).toBe(100 - 590);
});

test("a stale track's dead-reckoned segments are those whose older end is at or after its last measurement (2525D AI; ruling 4)", () => {
  const data = new Float32Array(TRAIL_STRIDE).fill(NaN);
  data.set([7, 10, 50, 20, 50, 30, 50, 40, 50]); // number 7, samples at ticks 100, 90, 80 and 70
  const layer = { tick: 100, rows: 1, data };
  const [pos, alpha, spans] = [new Float32Array(60), new Float32Array(20), new Float64Array(20)];
  const n = trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, undefined, 10, () => 0, spans);
  // Each segment's older end (`spans[k * 2 + 1]`, SYNC B2): its sample's tick. The newer ends are 104, 100, 90, 80.
  expect(Array.from({ length: n }, (_, k) => spans[k * 2 + 1])).toEqual([100, 90, 80, 70]);
  // Last measured at tick 85: the segments ending at 100 and 90 are dead-reckoned; the one through 85 stays solid.
  expect([deadReckonedCount(spans, 0, n, 85), deadReckonedCount(spans, 0, n, 200), deadReckonedCount(spans, 0, n, 70)]).toEqual([2, 0, 4]);
  // Measured on a sample's own tick (80): the segment ending there coasted all along, the one before it not at all; a tick
  // later (81), that segment holds 1 tick of measurement and stays solid. Read from `at`, a track's first segment.
  expect([deadReckonedCount(spans, 0, n, 80), deadReckonedCount(spans, 0, n, 81), deadReckonedCount(spans, 1, n - 1, 80)]).toEqual([3, 2, 2]);
});

test("a number's merges come from the log's renames that retired another number into it, grown as the log grows", () => {
  const merged = (tick: number, number: number, retired: number | null): SimEvent => ({
    tick,
    kind: { TrackRenamed: { old: { origin: 1, seq: 1 }, new: { origin: 1, seq: 2 }, number, retired } },
  });
  const log = [merged(50, 7, 9), merged(80, 7, null)];
  expect(mergeBreaks(log).get(7)).toEqual([50]);
  expect(mergeBreaks([...log, merged(120, 7, 11)]).get(7)).toEqual([50, 120]);
  // A replaced log (a branch, a session) is read afresh.
  expect(mergeBreaks([merged(60, 7, 9)]).get(7)).toEqual([60]);
});
