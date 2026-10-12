import { describe, expect, test } from 'vitest';
import { type Frame, TRACK, TRACK_STRIDE } from '../transport/frame';
import { custodyText, trackSnapshot } from './trackSnapshot';

/**
 * One operator track (origin, seq) moving at (ve, vn) m/s: `high` when the operator set it to high
 * priority, with the slots the engine gives it (two when high, or inside a priority-2 area). Its
 * station number is `origin × 10 + seq` here.
 */
function track(origin: number, seq: number, ve: number, vn: number, high: boolean, age = 1.25, slots = high ? 2 : 1): number[] {
  const t = new Array<number>(TRACK_STRIDE).fill(0);
  t[TRACK.origin] = origin;
  t[TRACK.seq] = seq;
  t[TRACK.number] = origin * 10 + seq;
  t[TRACK.ve] = ve;
  t[TRACK.vn] = vn;
  t[TRACK.cee] = 16;
  t[TRACK.cnn] = 9;
  t[TRACK.age] = age;
  t[TRACK.high] = high ? 1 : 0;
  t[TRACK.slots] = slots;
  return t;
}

function frame(tracks: number[][], links: number[]): Frame {
  const none = new Float32Array(0);
  return {
    tick: 3100,
    drones: none,
    vehicles: none,
    fleet: none,
    tracks: new Float32Array(tracks.flat()),
    links: new Float32Array(links),
    contact: none,
    radioLinks: none,
    mesh: none,
    events: [],
    stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: 3100 },
  };
}

// Track (2, 1), T021, is high priority: D7 holds it, D4 hands its slot over to D7. (2, 2), T022, has one slot, held by
// D9. (2, 3), T023, has one slot and nobody holds it. Links are (drone, origin, seq, kind).
const f = frame([track(2, 1, 3, 4, true), track(2, 2, 0, -2, false), track(2, 3, 0, 0, false)], [4, 2, 1, 1, 7, 2, 1, 0, 9, 2, 2, 0]);

describe('the track card reads the latest frame', () => {
  test('its station number, motion, covariance, age and priority', () => {
    const t = trackSnapshot(f, 2, 1);
    expect(t).toMatchObject({ found: true, number: 21, e: 0, n: 0, speed: 5, age: 1.2, cee: 16, cen: 0, cnn: 9, high: true });
    expect([trackSnapshot(f, 2, 3).number, trackSnapshot(f, 5, 5).number]).toEqual([23, 0]);
    expect(t.heading).toBeCloseTo((Math.atan2(3, 4) * 180) / Math.PI, 4);
    expect(trackSnapshot(f, 2, 2).heading).toBeCloseTo(180, 9);
    expect(trackSnapshot(f, 5, 5).found).toBe(false);
    expect(trackSnapshot(null, 2, 1).found).toBe(false);
  });

  test('who holds it, from the custody links: handovers apart, and only custodians count against the slots (T4-HP)', () => {
    const high = trackSnapshot(f, 2, 1);
    expect([high.holders, high.handing]).toEqual([[7], [4]]);
    expect([high.holding, high.slots]).toEqual([1, 2]);
    // A high-priority track one custodian short says so rather than failing silently.
    expect(custodyText(high)).toBe('1 of 2');
    const one = trackSnapshot(f, 2, 2);
    expect([one.holders, one.handing, custodyText(one)]).toEqual([[9], [], '1 of 1']);
    const unheld = trackSnapshot(f, 2, 3);
    expect([unheld.holders, unheld.handing, custodyText(unheld)]).toEqual([[], [], '0 of 1']);
    expect([trackSnapshot(f, 5, 5).holders, trackSnapshot(null, 2, 1).handing]).toEqual([[], []]);
  });

  test('a track only a handover reaches is held by the drone handing over, never "0 of 1" (Task 4 review n-2)', () => {
    // T024 (2, 4): D11 hands it over and no custodian holds it yet (seed 3, ticks 3879 and 3883–3884: D11 and T010).
    const t = trackSnapshot(frame([track(2, 4, 0, 5, false)], [11, 2, 4, 1]), 2, 4);
    expect([t.holders, t.handing, t.holding, custodyText(t)]).toEqual([[], [11], 0, 'handing over · D11']);
  });

  test('a track two slots from its area (Junction watch, priority 2) counts against two, though nobody set it HIGH', () => {
    // The engine's slots column, not the operator's flag: one custodian in a priority-2 area is short.
    const junction = frame([track(4, 2, 0, 5, false, 0.5, 2)], [11, 4, 2, 0]);
    const t = trackSnapshot(junction, 4, 2);
    expect([t.high, t.holding, t.slots]).toEqual([false, 1, 2]);
    expect(custodyText(t)).toBe('1 of 2');
    const both = trackSnapshot(frame([track(4, 2, 0, 5, false, 0.5, 2)], [11, 4, 2, 0, 12, 4, 2, 0]), 4, 2);
    expect(custodyText(both)).toBe('2 of 2');
  });

  test('more custodians than slots reads its slots met and how many more hold it, never "2 of 1", and names no cause (M1.5d Task 12a review I1)', () => {
    // T008 (27, 1) in Valley Watch seed 1 at tick 4,000: D11 holds its own track 27:1 and D39 its own 39:60 of the same
    // vehicle, which the station's picture joins into T008. Both are custodians and neither hands over (ticks 3,315–5,703).
    const t008 = trackSnapshot(frame([track(27, 1, 0, 5, false)], [11, 27, 1, 0, 39, 27, 1, 0]), 27, 1);
    expect([t008.holders, t008.handing, t008.holding, t008.slots]).toEqual([[11, 39], [], 2, 1]);
    expect(custodyText(t008)).toBe('1 of 1 · +1 holding');
    // Three custodians of one slot: the slot met and two more, never "3 of 1" or "2 of 1".
    const three = trackSnapshot(frame([track(2, 2, 0, 5, false)], [27, 2, 2, 0, 9, 2, 2, 0, 31, 2, 2, 0]), 2, 2);
    expect(custodyText(three)).toBe('1 of 1 · +2 holding');
    // Eleven custodians of two slots (seed 1, ticks 313–324): both slots met and nine more.
    const eleven = trackSnapshot(frame([track(4, 2, 0, 5, false, 0.5, 2)], Array.from({ length: 11 }, (_, i) => [i + 1, 4, 2, 0]).flat()), 4, 2);
    expect(custodyText(eleven)).toBe('2 of 2 · +9 holding');
    // Three custodians of two slots and a drone handing over: the custodians alone count, so one more, not two.
    const two = trackSnapshot(frame([track(4, 2, 0, 5, false, 0.5, 2)], [11, 4, 2, 0, 12, 4, 2, 0, 13, 4, 2, 0, 14, 4, 2, 1]), 4, 2);
    expect(custodyText(two)).toBe('2 of 2 · +1 holding');
  });
});
