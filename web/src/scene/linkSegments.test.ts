import { describe, expect, test } from 'vitest';
import { type LinkCounts, findTrack, linkSegmentsInto } from './linkSegments';

/** Fleet entry: drone `id` at (e, n, u), heartbeat age 0. Entries are listed in id order. */
function beat(id: number, e: number, n: number, u: number): number[] {
  return [id, e, n, u, 0];
}

/** An operator track with identity (origin, seq) at (e, n) on ground height u. */
function track(origin: number, seq: number, e: number, n: number, u: number): number[] {
  return [origin, seq, e, n, u, 0, 0, 25, 0, 25, 0, 0, 1, 0];
}

describe('findTrack', () => {
  test('finds identities by binary search over the ascending picture', () => {
    const t = new Float32Array([...track(1, 0, 0, 0, 0), ...track(1, 4, 0, 0, 0), ...track(3, 2, 0, 0, 0)]);
    expect(findTrack(t, 3, 1, 4)).toBe(1);
    expect(findTrack(t, 3, 3, 2)).toBe(2);
    expect(findTrack(t, 3, 2, 0)).toBe(-1);
    expect(findTrack(t, 0, 1, 0)).toBe(-1);
  });
});

describe('linkSegmentsInto', () => {
  // Drone 3 has not yet been heard from, so the fleet picture lists drones 1 and 2 only.
  const fleet = new Float32Array([...beat(1, 100, 200, 900), ...beat(2, 300, 400, 950)]);
  const tracks = new Float32Array([...track(1, 0, 1000, 2000, 500), ...track(2, 7, 1500, 2500, 520)]);

  test('joins each custodian, where the station sees it, to its operator track and separates handovers', () => {
    // Drone 1 holds (2, 7); drone 2 hands (2, 7) over; drone 2 also names a track not in the frame.
    const links = new Float32Array([1, 2, 7, 0, 2, 2, 7, 1, 2, 9, 9, 0]);
    const custody = new Float32Array(4 * 6);
    const handover = new Float32Array(4 * 6);
    const counts: LinkCounts = { custody: -1, handover: -1 };
    linkSegmentsInto(custody, handover, counts, links, fleet, 2, tracks, 2, 6);
    expect(counts).toEqual({ custody: 1, handover: 1 });
    // three.js: x = e, y = u, z = −n; the track end is lifted 6 m.
    expect(Array.from(custody.slice(0, 6))).toEqual([100, 900, -200, 1500, 526, -2500]);
    expect(Array.from(handover.slice(0, 6))).toEqual([300, 950, -400, 1500, 526, -2500]);
  });

  test('skips links that do not fit and drones the fleet picture lacks', () => {
    const links = new Float32Array([1, 1, 0, 0, 1, 2, 7, 0, 3, 1, 0, 0]);
    const custody = new Float32Array(6);
    const handover = new Float32Array(6);
    const counts: LinkCounts = { custody: 0, handover: 0 };
    linkSegmentsInto(custody, handover, counts, links, fleet, 2, tracks, 2, 0);
    // The first link fits; the second exceeds the buffer; drone 3 is not in the fleet picture.
    expect(counts).toEqual({ custody: 1, handover: 0 });
    expect(Array.from(custody)).toEqual([100, 900, -200, 1000, 500, -2000]);
  });
  test('writes only the links a filter keeps, reading the links in place (focus and context)', () => {
    const links = new Float32Array([1, 2, 7, 0, 2, 2, 7, 1, 1, 1, 0, 0]);
    const custody = new Float32Array(4 * 6);
    const handover = new Float32Array(4 * 6);
    const counts: LinkCounts = { custody: 0, handover: 0 };
    const ofDrone2 = (drone: number) => drone === 2;
    linkSegmentsInto(custody, handover, counts, links, fleet, 2, tracks, 2, 6, ofDrone2);
    expect(counts).toEqual({ custody: 0, handover: 1 });
    expect(Array.from(handover.slice(0, 6))).toEqual([300, 950, -400, 1500, 526, -2500]);
    linkSegmentsInto(custody, handover, counts, links, fleet, 2, tracks, 2, 6, (drone, origin, seq) => !ofDrone2(drone) && origin === 1 && seq === 0);
    expect(counts).toEqual({ custody: 1, handover: 0 });
    expect(Array.from(custody.slice(0, 6))).toEqual([100, 900, -200, 1000, 506, -2000]);
  });
});
