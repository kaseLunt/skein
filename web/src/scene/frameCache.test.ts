import { describe, expect, test } from 'vitest';
import { CONTACT_STRIDE, DRONE, DRONE_STRIDE, FLEET_STRIDE, type Frame, MESH_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
import type { TerrainHeader } from '../transport/types';
import { findFleet, newFrameCache, updateFrameCache } from './frameCache';

/** A 2 × 2 tile of 100 m cells rising 1 m per metre east: the ground under (e, n) is at e. */
const terrain = {
  header: { format: 't', name: 'ramp', cols: 2, rows: 2, cell_m: 100, height_scale_m: 1, height_offset_m: 0, heights: '' } as TerrainHeader,
  heights: new Uint16Array([0, 100, 0, 100]),
  url: 'http://x/tiles/ramp/tile.json',
};

function frame(tick: number, layers: Partial<Pick<Frame, 'drones' | 'fleet' | 'tracks' | 'vehicles' | 'links' | 'contact' | 'mesh'>>): Frame {
  const empty = new Float32Array(0);
  return {
    tick,
    drones: empty,
    fleet: empty,
    tracks: empty,
    vehicles: empty,
    links: empty,
    contact: empty,
    radioLinks: empty,
    mesh: empty,
    events: [],
    stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: tick },
    ...layers,
  };
}

describe('findFleet', () => {
  test('finds a drone id by binary search over the ascending fleet picture', () => {
    const fleet = new Float32Array([1, 0, 0, 0, 0, 4, 0, 0, 0, 0, 9, 0, 0, 0, 0]);
    expect(findFleet(fleet, 3, 4)).toBe(1);
    expect(findFleet(fleet, 3, 9)).toBe(2);
    expect(findFleet(fleet, 3, 2)).toBe(-1);
    expect(findFleet(fleet, 0, 1)).toBe(-1);
  });
});

describe('updateFrameCache', () => {
  test('interpolates every layer once, copies codes, and records each drone’s height above the ground under it', () => {
    const c = newFrameCache();
    // Drone 1 turns from search (2) to custody (3); the station sees it move from e 20 to e 60.
    const prev = frame(10, {
      drones: new Float32Array([20, 50, 300, 0, 10, 2]),
      fleet: new Float32Array([1, 20, 50, 300, 0]),
      tracks: new Float32Array([1, 0, 0, 0, 0, 0, 0, 25, 0, 25, 0, 0, 1, 5]),
      vehicles: new Float32Array([0, 0, 0, 0, 1, 0]),
    });
    const links = new Float32Array([1, 1, 0, 0]);
    const curr = frame(11, {
      drones: new Float32Array([60, 50, 340, 0, 10, 3]),
      fleet: new Float32Array([1, 60, 50, 340, 0]),
      tracks: new Float32Array([1, 0, 10, 0, 0, 0, 0, 25, 0, 25, 0, 1, 2, 3]),
      vehicles: new Float32Array([10, 0, 0, 0, 1, 2]),
      links,
    });
    updateFrameCache(c, prev, curr, 0.5, terrain);
    expect([c.tick, c.version, c.droneCount, c.fleetCount, c.trackCount, c.vehicleCount]).toEqual([11, 1, 1, 1, 1, 1]);
    expect(Array.from(c.drones.subarray(0, DRONE_STRIDE))).toEqual([40, 50, 320, 0, 10, 3]);
    expect(c.drones[DRONE.activity]).toBe(3);
    expect(Array.from(c.fleet.subarray(0, FLEET_STRIDE))).toEqual([1, 40, 50, 320, 0]);
    // Halfway, e = 40: the ground there is 40 m, so the drone flies 280 m above it.
    expect(c.fleetGround[0]).toBeCloseTo(40, 4);
    expect(c.fleetAgl[0]).toBeCloseTo(280, 4);
    // The high-priority flag, the slot count, the station number (a merge can give an identity the
    // smaller number) and the evaluator's holder are copied, never blended.
    expect(c.tracks[2]).toBe(5);
    expect([c.tracks[TRACK.high], c.tracks[TRACK.slots], c.tracks[TRACK.number]]).toEqual([1, 2, 3]);
    expect(TRACK.number).toBe(TRACK_STRIDE - 1);
    expect(Array.from(c.vehicles.subarray(0, VEHICLE_STRIDE))).toEqual([5, 0, 0, 0, 1, 2]);
    expect(c.vehicles[VEHICLE.holderSeq]).toBe(2);
    expect(c.links).toBe(links);
  });

  test('a new fleet entry snaps to the newer frame', () => {
    const c = newFrameCache();
    const prev = frame(1, { fleet: new Float32Array([1, 20, 0, 300, 0]) });
    const curr = frame(2, { fleet: new Float32Array([1, 40, 0, 300, 0, 2, 80, 0, 200, 0]) });
    updateFrameCache(c, prev, curr, 0.5, terrain);
    expect(c.fleetCount).toBe(2);
    expect(Array.from(c.fleet.subarray(0, 2 * FLEET_STRIDE))).toEqual([1, 40, 0, 300, 0, 2, 80, 0, 200, 0]);
    expect(c.fleetAgl[1]).toBeCloseTo(120, 4);
  });

  test("CONTACT and MESH are the newer frame's codes, never blended; CONTACT holds a row per fleet row, no more (M2 §9)", () => {
    const c = newFrameCache();
    const fleet = new Float32Array([1, 20, 0, 300, 0, 2, 40, 0, 300, 0]);
    // Drone 1 heard searching, then heard in custody of the operator track 7.1; drone 2 heard, then silent in group 2.
    const prev = frame(10, { fleet, contact: new Float32Array([1, 0, 2, -1, -1, 0, 0, 0, 2, 0, 2, -1, -1, 0, 0, 0]), mesh: new Float32Array([2, 3, 0, 0, 2]) });
    const contact = new Float32Array([1, 0, 3, 7, 1, 1, 0, 0, 2, 1, 3, -1, -1, 1, 2, 0]);
    const curr = frame(11, { fleet, contact, mesh: new Float32Array([1, 3, 1, 4.5, 2]) });
    updateFrameCache(c, prev, curr, 0.5, terrain);
    expect(c.contactCount).toBe(2);
    expect(Array.from(c.contact.subarray(0, 2 * CONTACT_STRIDE))).toEqual(Array.from(contact));
    expect(Array.from(c.mesh)).toEqual([1, 3, 1, 4.5, 2]);
    expect(c.mesh.length).toBe(MESH_STRIDE);
    // A frame with fewer fleet rows than CONTACT rows: the display frame holds a CONTACT row per fleet row alone.
    updateFrameCache(c, curr, frame(12, { fleet: fleet.subarray(0, FLEET_STRIDE), contact }), 0.5, terrain);
    expect([c.fleetCount, c.contactCount]).toEqual([1, 1]);
  });
});
