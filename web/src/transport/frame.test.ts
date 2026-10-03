import { describe, expect, test } from 'vitest';
import { ACTIVITIES } from './decode';
import {
  ACTIVITY_CODE,
  DRONE_STRIDE,
  HEADING_OFFSET,
  TRACK_STRIDE,
  alphaAt,
  interpolateInto,
  interpolateTracksInto,
  droneState,
  lerpAngle,
  strideMismatches,
  stationCustodyLinks,
  trailDue,
} from './frame';

describe('station custody links', () => {
  test('uses received contacts, rejects silent or absent holders and ignores live custody', () => {
    const contact = new Float32Array([
      1, 0, 3, 2, 1, 1, 0,
      2, 0, 4, 2, 1, 2, 0,
      3, 1, 3, 2, 2, 1, 0,
      4, 0, 2, -1, -1, 0, 0,
    ]);
    const frame = { contact, links: new Float32Array([777, 2, 1, 0]) };
    const links = stationCustodyLinks(frame);
    expect(Array.from(links)).toEqual([1, 2, 1, 0, 2, 2, 1, 1]);
    expect(stationCustodyLinks({ ...frame, links: new Float32Array(0) })).toBe(links);
    expect(stationCustodyLinks({ ...frame, contact: new Float32Array(0) })).toHaveLength(0);
  });

  test('retains links only for legacy frames without a contact layer', () => {
    const links = new Float32Array([1, 2, 1, 0]);
    expect(stationCustodyLinks({ links })).toBe(links);
  });
});

describe('activity codes', () => {
  test('code each activity as the drone layer does, in the engine declaration order (the fixture pins the values)', () => {
    expect(ACTIVITIES.map((a) => ACTIVITY_CODE[a])).toEqual([0, 1, 2, 3, 4]);
  });

  test('class each code one way: patrol as searching, an unknown code as idle', () => {
    expect(ACTIVITIES.map((a) => droneState(ACTIVITY_CODE[a]))).toEqual(['idle', 'search', 'search', 'custody', 'handover']);
    expect(droneState(7)).toBe('idle');
  });
});

describe('lerpAngle', () => {
  test('takes the short way across ±π', () => {
    expect(Math.abs(lerpAngle(3.0, -3.0, 0.5))).toBeCloseTo(Math.PI, 2);
    expect(lerpAngle(0.2, 0.4, 0.5)).toBeCloseTo(0.3, 10);
  });
});

describe('interpolateInto', () => {
  test('interpolates positions linearly and headings on the short arc', () => {
    const a = new Float32Array([0, 0, 100, 3.0, 10, 1]);
    const b = new Float32Array([10, 20, 120, -3.0, 10, 1]);
    const out = new Float32Array(DRONE_STRIDE);
    interpolateInto(out, a, b, DRONE_STRIDE, HEADING_OFFSET, 0.5);
    expect(Array.from(out.slice(0, 3))).toEqual([5, 10, 110]);
    expect(Math.abs(out[3])).toBeCloseTo(Math.PI, 2);
  });

  test('copies codes and identities from the newer frame instead of blending them', () => {
    const a = new Float32Array([0, 0, 100, 0, 10, 2]);
    const b = new Float32Array([10, 20, 120, 0, 10, 3]);
    const out = new Float32Array(DRONE_STRIDE);
    interpolateInto(out, a, b, DRONE_STRIDE, HEADING_OFFSET, 0.5, 5);
    // Position halfway; the activity code (search → custody) is the newer frame's, never 2.5.
    expect(Array.from(out)).toEqual([5, 10, 110, 0, 10, 3]);
  });

  test('falls back to the newer frame when entity counts differ', () => {
    const out = new Float32Array(DRONE_STRIDE);
    const b = new Float32Array([1, 2, 3, 4, 5, 6]);
    interpolateInto(out, new Float32Array(0), b, DRONE_STRIDE, HEADING_OFFSET, 0.5);
    expect(Array.from(out)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

/** One operator track: identity (origin, seq), east position and age; other fields fixed. */
function track(origin: number, seq: number, e: number, age: number): number[] {
  return [origin, seq, e, 100, 500, 10, 0, 25, 0, 25, age, 0, 1, 0];
}

describe('interpolateTracksInto', () => {
  test('matches tracks by identity, not by index', () => {
    // Track 2:0 appears in b, so the other tracks shift index between the frames.
    const a = new Float32Array([...track(1, 0, 0, 0), ...track(3, 5, 1000, 2)]);
    const b = new Float32Array([...track(1, 0, 10, 0), ...track(2, 0, 500, 0), ...track(3, 5, 1020, 4)]);
    const out = new Float32Array(8 * TRACK_STRIDE);
    const n = interpolateTracksInto(out, a, b, 0.5);
    expect(n).toBe(3);
    const at = (i: number, k: number) => out[i * TRACK_STRIDE + k];
    expect([at(0, 0), at(0, 1), at(0, 2)]).toEqual([1, 0, 5]);
    expect([at(1, 0), at(1, 1), at(1, 2)]).toEqual([2, 0, 500]); // new: copied from b
    expect([at(2, 0), at(2, 1), at(2, 2), at(2, 10)]).toEqual([3, 5, 1010, 3]);
  });

  test('writes no more tracks than the output holds', () => {
    const b = new Float32Array([...track(1, 0, 0, 0), ...track(1, 1, 0, 0)]);
    expect(interpolateTracksInto(new Float32Array(TRACK_STRIDE), new Float32Array(0), b, 0.5)).toBe(1);
  });
});

describe('strideMismatches', () => {
  test('is empty when the engine agrees and names each disagreement', () => {
    expect(strideMismatches({ drone: 6, vehicle: 6, fleet: 5, track: 14, link: 4, trail: 121, contact:7,radioLink:5,mesh:5 })).toEqual([]);
    expect(strideMismatches({ drone: 6, vehicle: 6, fleet: 5, track: 11, extra: 2 })).toEqual([
      'contact: engine none, web 7',
      'extra: engine 2, web none',
      'link: engine none, web 4',
      'mesh: engine none, web 5',
      'radioLink: engine none, web 5',
      'track: engine 11, web 14',
      'trail: engine none, web 121',
    ]);
  });
});

describe('alphaAt', () => {
  test('moves from 0 to 1 over one frame interval and clamps', () => {
    expect(alphaAt(100, 50, 100)).toBe(0);
    expect(alphaAt(125, 50, 100)).toBe(0.5);
    expect(alphaAt(500, 50, 100)).toBe(1);
    expect(alphaAt(100, 100, 100)).toBe(1);
  });
});

describe('the trail layer travels (build notes §2.3)', () => {
  test('on every start, seek and branch frame, and whenever its newest sample is new', () => {
    expect([trailDue(-1, 0, 0), trailDue(90, 90, 0), trailDue(90, 90, 3), trailDue(90, 100, 2)]).toEqual([true, true, false, true]);
  });
});
