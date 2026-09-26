import { useFrame } from '@react-three/fiber';
import { useStore } from '../state/store';
import {
  DRONE,
  DRONE_STRIDE,
  FLEET,
  FLEET_STRIDE,
  type Frame,
  HEADING_OFFSET,
  TRACK_STRIDE,
  VEHICLE,
  VEHICLE_STRIDE,
  alphaAt,
  interpolateInto,
  interpolateTracksInto,
} from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { focus, updateFocus } from './focus';

/** Most operator tracks drawn: one per vehicle plus short-lived duplicates. */
export const MAX_TRACKS = 256;
/** Most fleet entries and drones drawn. */
export const MAX_DRONES = 512;

/** The display frame's buffers, allocated once. */
export function newFrameCache() {
  return {
    /** Rendered frames since the start: a layer can tell whether it already saw this one. */
    version: 0,
    tick: 0,
    /**
     * The drones' own state (activity codes), in id order. Drone state, not station knowledge:
     * every lens takes the symbol state from here (plan departure 5).
     */
    drones: new Float32Array(MAX_DRONES * DRONE_STRIDE),
    droneCount: 0,
    /** The ground station's picture of its fleet: where the operator sees each drone, ascending by id. */
    fleet: new Float32Array(MAX_DRONES * FLEET_STRIDE),
    fleetCount: 0,
    /** The terrain height under each fleet entry, m, indexed like `fleet`: where its stalk meets the ground. */
    fleetGround: new Float32Array(MAX_DRONES),
    /**
     * Each fleet entry's height above the ground under it (its `u` minus `fleetGround`), m, indexed
     * like `fleet`: the altitude figure the labels show (AGL, rounded to 10 m), read from here so
     * no layer recomputes it.
     */
    fleetAgl: new Float32Array(MAX_DRONES),
    /** The operator picture, in identity order. */
    tracks: new Float32Array(MAX_TRACKS * TRACK_STRIDE),
    trackCount: 0,
    /** Truth, for the Truth lens only. */
    vehicles: new Float32Array(MAX_TRACKS * VEHICLE_STRIDE),
    vehicleCount: 0,
    /** The newer frame's custody links (drone, origin, seq, kind), not interpolated. */
    links: new Float32Array(0) as Float32Array,
  };
}

export type FrameCache = ReturnType<typeof newFrameCache>;

/**
 * The display frame: every layer interpolated once per rendered frame between the two latest
 * engine frames, into buffers allocated once. Every scene layer and overlay reads from here, so
 * they agree on where each entity is drawn. Never React state.
 */
export const frameCache: FrameCache = newFrameCache();

/** The index of fleet entry `id` (fleet entries ascend by id), or −1. */
export function findFleet(fleet: Float32Array, count: number, id: number): number {
  let lo = 0;
  let hi = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = fleet[mid * FLEET_STRIDE + FLEET.id];
    if (v === id) return mid;
    if (v < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

/**
 * Fill `c` with the interpolation `prev → curr` at `t`. Codes and identities (activity, the
 * high-priority flag, the evaluator's holder) are the newer frame's, never blended. Allocates nothing.
 */
export function updateFrameCache(c: FrameCache, prev: Frame, curr: Frame, t: number, terrain: SessionInfo['terrain']): void {
  interpolateInto(c.drones, prev.drones, curr.drones, DRONE_STRIDE, HEADING_OFFSET, t, DRONE.activity);
  c.droneCount = Math.min(MAX_DRONES, Math.floor(curr.drones.length / DRONE_STRIDE));
  // Fleet entries have no angle field; −1 disables the angle path.
  interpolateInto(c.fleet, prev.fleet, curr.fleet, FLEET_STRIDE, -1, t);
  c.fleetCount = Math.min(MAX_DRONES, Math.floor(curr.fleet.length / FLEET_STRIDE));
  const { header, heights } = terrain;
  for (let i = 0; i < c.fleetCount; i++) {
    const o = i * FLEET_STRIDE;
    const ground = heightAt(header, heights, c.fleet[o + FLEET.e], c.fleet[o + FLEET.n]);
    c.fleetGround[i] = ground;
    c.fleetAgl[i] = c.fleet[o + FLEET.u] - ground;
  }
  c.trackCount = interpolateTracksInto(c.tracks, prev.tracks, curr.tracks, t);
  interpolateInto(c.vehicles, prev.vehicles, curr.vehicles, VEHICLE_STRIDE, HEADING_OFFSET, t, VEHICLE.holderOrigin);
  c.vehicleCount = Math.min(MAX_TRACKS, Math.floor(curr.vehicles.length / VEHICLE_STRIDE));
  c.links = curr.links;
  c.tick = curr.tick;
  c.version++;
}

/**
 * Fills `frameCache`, and the selection's `focus` from its links, before any layer draws: it runs
 * first in the frame loop, before the camera rig.
 */
export function FrameDriver({ session }: { session: SessionInfo }) {
  useFrame(() => {
    const { prev, curr, prevAt, currAt, selection } = useStore.getState();
    if (!prev || !curr) return;
    updateFrameCache(frameCache, prev, curr, alphaAt(performance.now(), prevAt, currAt), session.terrain);
    updateFocus(focus, selection, frameCache.links);
  }, -2);
  return null;
}
