import { useFrame } from '@react-three/fiber';
import { type Lens, type SkeinState, useStore } from '../state/store';
import {
  DRONE,
  CONTACT,
  CONTACT_STRIDE,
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
  stationCustodyLinks,
} from '../transport/frame';
import type { DroneViewResult, RadioNode, SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { type Focus, focus, updateFocus } from './focus';
import { type ViewLayers, advanceView, clearView, loadView, usableView, viewLayers } from './viewLens';

/** Most operator tracks drawn: one per vehicle plus short-lived duplicates. */
export const MAX_TRACKS = 256;
/** Most fleet entries and drones drawn. */
export const MAX_DRONES = 512;
/** Most true vehicles drawn (the Truth lens's ghosts). */
export const MAX_VEHICLES = 256;

/** The display frame's buffers, allocated once. */
export function newFrameCache() {
  return {
    /** Rendered frames since the start: a layer can tell whether it already saw this one. */
    version: 0,
    /**
     * The time the display frame was made for (`performance.now()`, ms): its interpolation's (`alphaAt`). The render
     * pacer draws again until the newest engine frame shows whole at it (`keepRendering`).
     */
    at: 0,
    tick: 0,
    /**
     * The lens the display frame was filled for, and the drone it views (null outside View as), written by `FrameDriver`
     * after `displayFrame` (M3). What reads the frame tells by these whose knowledge it holds: the labels drop texts made
     * for another lens (M4), so a station number never names a track under View as.
     */
    lens: 'picture' as Lens,
    viewDrone: null as number | null,
    /**
     * Activity codes in id order: heartbeat state in Picture and Truth. Under View as it holds
     * the viewed drone's row alone, from its query: its navigation solution and its own activity.
     */
    drones: new Float32Array(MAX_DRONES * DRONE_STRIDE),
    droneCount: 0,
    /**
     * The ground station's picture of its fleet: where the operator sees each drone, ascending by
     * id. Under View as, the viewed drone alone, at its navigation solution.
     */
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
    /** The operator picture, in identity order. Under View as, the viewed drone's own tracks. */
    tracks: new Float32Array(MAX_TRACKS * TRACK_STRIDE),
    trackCount: 0,
    /** Truth: the evaluator's vehicles and their holders. `displayFrame` counts none outside the Truth lens. */
    vehicles: new Float32Array(MAX_VEHICLES * VEHICLE_STRIDE),
    vehicleCount: 0,
    /**
     * The newer frame's custody links (drone, origin, seq, kind), not interpolated. Under View as,
     * every winning claim the viewed drone knows.
     */
    links: new Float32Array(0) as Float32Array,
    /**
     * The coverage grid the terrain washes (seconds since each search cell was observed): under
     * View as, the viewed drone's own (`DroneViewResult.coverage`); null otherwise, and no wash.
     */
    coverage: null as Uint16Array | null,
    contact: new Float32Array(0) as Float32Array,
    radioNodes: [] as RadioNode[],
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
  c.vehicleCount = Math.min(MAX_VEHICLES, Math.floor(curr.vehicles.length / VEHICLE_STRIDE));
  c.links = stationCustodyLinks(curr);
  c.contact = curr.contact ?? new Float32Array(0);
  c.radioNodes = curr.radio?.nodes ?? [];
  c.tick = curr.tick;
  c.version++;
}

/**
 * Fill `c` with drone `v`'s own knowledge in place of the operator picture (spec §7.3, "View as
 * Dnn"), at the display time `t` of the way from `prev` to `curr`: its tracks (HIGH as its copy of
 * the intent says), itself, its activity, the claims it knows and its coverage grid, all from the
 * drone query (`result`, loaded when it is a new one). Nothing of the frame is copied but its
 * tick: not the station's picture, not truth, not the drone layer. A query newer than the newest
 * frame is not drawn (knowledge from another tick, as after a seek back: `usableView`), and neither
 * is anything before a first query.
 */
function updateViewFrame(
  c: FrameCache,
  v: ViewLayers,
  result: DroneViewResult | null,
  prev: Frame,
  curr: Frame,
  t: number,
  session: Pick<SessionInfo, 'terrain' | 'tickHz'>,
): void {
  const usable = usableView(result, curr);
  if (usable !== v.source) {
    if (usable) loadView(v, usable);
    else clearView(v);
  }
  const { header, heights } = session.terrain;
  advanceView(v, prev.tick + (curr.tick - prev.tick) * t, 1 / session.tickHz, session.terrain);
  c.trackCount = Math.min(v.trackCount, MAX_TRACKS);
  for (let i = 0; i < c.trackCount * TRACK_STRIDE; i++) c.tracks[i] = v.tracks[i];
  c.fleetCount = v.fleetCount;
  for (let k = 0; k < FLEET_STRIDE; k++) c.fleet[k] = v.fleet[k];
  c.links = v.linkView;
  c.coverage = v.source ? v.source.coverage : null;
  c.vehicleCount = 0;
  c.contact = new Float32Array(0);
  c.radioNodes = [];
  if (usable?.view.radio) c.radioNodes = [{...usable.view.radio, id: usable.view.id, deaf: usable.view.deaf ?? false, heard_station: usable.view.heard_station ?? null}];
  c.droneCount = 0;
  if (v.fleetCount > 0 && v.id >= 1 && v.id <= MAX_DRONES) {
    const e = v.fleet[FLEET.e];
    const n = v.fleet[FLEET.n];
    const u = v.fleet[FLEET.u];
    const ground = heightAt(header, heights, e, n);
    c.fleetGround[0] = ground;
    c.fleetAgl[0] = u - ground;
    // Rows below the viewed drone's stay empty: no layer reads a drone's row but by its id.
    const d = (v.id - 1) * DRONE_STRIDE;
    c.drones.fill(0, 0, d);
    const speed = Math.hypot(v.vel[0], v.vel[1]);
    c.drones[d + DRONE.e] = e;
    c.drones[d + DRONE.n] = n;
    c.drones[d + DRONE.u] = u;
    c.drones[d + DRONE.heading] = speed > 0 ? Math.atan2(v.vel[0], v.vel[1]) : 0;
    c.drones[d + DRONE.speed] = speed;
    c.drones[d + DRONE.activity] = v.activity;
    c.droneCount = v.id;
  }
  c.tick = curr.tick;
  c.version++;
}

/** What the display frame is made from: the store's two latest frames, the selection and the lens. */
export type DisplayState = Pick<SkeinState, 'prev' | 'curr' | 'selection' | 'lens' | 'viewResult'>;

/**
 * Fill display frame `c` for the lens (spec §7.3), then the selection's focus `f` from the links it
 * holds. This is where the lenses are kept to their sources:
 * - Picture: the ground station's tracks, fleet picture and custody links; no vehicle.
 * - Truth: the same, and the evaluator's vehicles with their holders.
 * - View as: drone `v`'s own knowledge from its query alone (`updateViewFrame`), its coverage grid
 *   for the terrain's wash included.
 * The symbols, links, stalks, tracks, labels, picking and the wash draw whatever `c` holds
 * unchanged. The lens-specific layers are the ghosts and error lines, which draw the vehicles `c`
 * holds only in Truth, and the selected drone's footprint and the trails, which View as does not draw
 * (the trails by the lens stamped with the frame: `driveFrame`). The focus
 * is computed after the swap, so under View as it follows the drone's own claims.
 *
 * Every lens also draws the static public layers from the session, not from `c`: the ground
 * station, the scenario's mission areas, the roads, and the terrain with its exercise boundary.
 * Under View as they are not a leak: they are the scenario's public mission and map data
 * (`MissionPublic`, `PublicMap`), which every drone holds in its `LocalView` (spec §4.2). The
 * operator's watch areas are not in `c`: `Areas` takes them by lens from the store (`areaSources`),
 * under View as from the drone's own query by the rule this frame follows (`usableView`). Allocates
 * nothing.
 */
export function displayFrame(
  c: FrameCache,
  f: Focus,
  v: ViewLayers,
  s: DisplayState,
  t: number,
  session: Pick<SessionInfo, 'terrain' | 'tickHz'>,
): void {
  const { prev, curr } = s;
  if (!prev || !curr) return;
  if (s.lens === 'view') {
    updateViewFrame(c, v, s.viewResult, prev, curr, t, session);
  } else {
    updateFrameCache(c, prev, curr, t, session.terrain);
    if (curr.contact) {
      // Every activity drawn in the operator lenses comes from a received heartbeat.
      c.drones.fill(0);
      c.droneCount = 0;
      for (let o = 0; o < curr.contact.length; o += CONTACT_STRIDE) {
        const id = curr.contact[o + CONTACT.id];
        if (id < 1 || id > MAX_DRONES) continue;
        c.drones[(id-1) * DRONE_STRIDE + DRONE.activity] = curr.contact[o + CONTACT.activity];
        c.droneCount = Math.max(c.droneCount, id);
      }
    }
    c.coverage = null;
    if (s.lens !== 'truth') c.vehicleCount = 0;
  }
  updateFocus(f, s.selection, c.links);
}

/** What the frame driver reads of the store each frame: the display state, the frames' arrival times and the viewed drone. */
export type DriveState = DisplayState & Pick<SkeinState, 'prevAt' | 'currAt' | 'viewDrone'>;

/**
 * One frame of the frame driver: `c` filled for the lens at the time `now` (`displayFrame`, its interpolation's `alphaAt`),
 * then stamped, in the same call, with the lens and the drone it was filled for (`c.lens`, `c.viewDrone`). So a layer that
 * reads the stamp never draws a frame filled for one lens as another's: the labels' texts (M3, M4), and the trails, which
 * only the operator's lenses draw (TR3; M1.5b Task 8). Allocates nothing.
 */
export function driveFrame(c: FrameCache, f: Focus, v: ViewLayers, s: DriveState, now: number, session: Pick<SessionInfo, 'terrain' | 'tickHz'>): void {
  c.at = now;
  displayFrame(c, f, v, s, alphaAt(now, s.prevAt, s.currAt), session);
  c.lens = s.lens;
  c.viewDrone = s.viewDrone;
}

/** The View-as lens's layers, allocated once. */
const viewCache: ViewLayers = viewLayers();

/**
 * Fills `frameCache` for the lens, and the selection's `focus` from its links, before any layer
 * draws: it runs first in the frame loop, before the camera rig. Then stamps the lens it filled
 * it for (`frameCache.lens`, `viewDrone`).
 */
export function FrameDriver({ session }: { session: SessionInfo }) {
  useFrame(() => driveFrame(frameCache, focus, viewCache, useStore.getState(), performance.now(), session), -2);
  return null;
}
