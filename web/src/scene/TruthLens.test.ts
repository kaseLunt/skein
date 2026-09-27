import { describe, expect, test } from 'vitest';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import { newFocus, updateFocus } from './focus';
import { newFrameCache } from './frameCache';
import { LIFT_M } from './Tracks';
import { errorLinesInto } from './TruthLens';

describe('the Truth lens error lines (spec §7.3)', () => {
  test('join each vehicle to the track the evaluator pairs it with, none for a vehicle no track holds', () => {
    const c = newFrameCache();
    c.trackCount = 2;
    for (let i = 0; i < 2; i++) {
      const o = i * TRACK_STRIDE;
      c.tracks[o + TRACK.origin] = 3;
      c.tracks[o + TRACK.seq] = i + 1;
      c.tracks[o + TRACK.e] = 1000 * (i + 1);
      c.tracks[o + TRACK.n] = 500;
      c.tracks[o + TRACK.u] = 40;
    }
    // Vehicle 0 is held by 3.2, vehicle 1 by none, vehicle 2 by a track the picture no longer has.
    c.vehicleCount = 3;
    c.vehicles.set([2010, 480, 42, 0, 3, 2, 50, 50, 10, 0, -1, -1, 70, 70, 10, 0, 9, 9]);
    const full = new Float32Array(3 * 6);
    const dim = new Float32Array(3 * 6);
    const counts = { full: 0, dim: 0 };
    const f = newFocus();
    updateFocus(f, null, c.links);
    errorLinesInto(full, dim, counts, c, f);
    expect(counts).toEqual({ full: 1, dim: 0 });
    expect(Array.from(full.subarray(0, 6))).toEqual([2010, 42 + LIFT_M, -480, 2000, 40 + LIFT_M, -500]);

    // A selected track that does not hold the vehicle: its line is dimmed with the rest.
    updateFocus(f, { kind: 'track', origin: 3, seq: 1 }, c.links);
    errorLinesInto(full, dim, counts, c, f);
    expect(counts).toEqual({ full: 0, dim: 1 });
  });

  test('draw nothing where the display frame holds no vehicles: every lens but Truth', () => {
    const c = newFrameCache();
    const counts = { full: 0, dim: 0 };
    errorLinesInto(new Float32Array(6), new Float32Array(6), counts, c, newFocus());
    expect(counts).toEqual({ full: 0, dim: 0 });
  });
});
