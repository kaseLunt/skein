import { ACTIVITY_CODE, FLEET, FLEET_STRIDE, type Frame, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import { answersFor } from '../state/queryRule';
import type { DroneViewResult, SessionInfo, TrackId } from '../transport/types';
import { heightAt } from './coords';

/** Most tracks and claims of one drone's view kept for drawing. */
const MAX_VIEW_TRACKS = 256;
const MAX_VIEW_LINKS = 256;

/**
 * A viewed drone's track `slots` field: unknown. A drone reports no slot count, the count the
 * ground station computes from its own intent and estimate is the station's knowledge, not the
 * drone's, and the web app does not restate the drones' slot rule. The station writes 1 or 2, never 0.
 */
export const VIEW_SLOTS_UNKNOWN = 0;

const NO_LINKS = new Float32Array(0);

/**
 * The "View as Dnn" lens (spec §7.3): one drone's own knowledge, taken from the drone query alone
 * (`query('view', id)`), never from truth or the ground station, in the display frame's layouts so
 * the frame cache can hold it in place of the operator picture. `loadView` takes a query (2 Hz);
 * `advanceView` moves it to each display frame. Buffers are allocated once.
 */
export interface ViewLayers {
  /** The query loaded, or null for none: a new query is loaded once. */
  source: DroneViewResult | null;
  id: number;
  /** The query's tick: everything is predicted forward from it, never back. */
  tick: number;
  /** The drone's navigation solution and velocity at the query's tick, ENU m and m/s (spec §6.9). */
  pos: Float64Array;
  vel: Float64Array;
  /** Its own activity at the query's tick, as the drone layer codes it (`ACTIVITY_CODE`). */
  activity: number;
  /** Its confirmed tracks in identity order, in the operator-track layout. */
  tracks: Float32Array;
  trackCount: number;
  /** Each track's east, north and age at the query's tick. */
  base: Float64Array;
  /** The drone itself, one entry in the fleet layout, placed by `advanceView`. */
  fleet: Float32Array;
  fleetCount: number;
  /** Every winning claim it knows, as custody links (drone, origin, seq, 0). */
  links: Float32Array;
  linkCount: number;
  /** The first `linkCount` links, as a view the frame cache can hold. */
  linkView: Float32Array;
}

export function viewLayers(): ViewLayers {
  return {
    source: null,
    id: 0,
    tick: 0,
    pos: new Float64Array(3),
    vel: new Float64Array(3),
    activity: 0,
    tracks: new Float32Array(MAX_VIEW_TRACKS * TRACK_STRIDE),
    trackCount: 0,
    base: new Float64Array(MAX_VIEW_TRACKS * 3),
    fleet: new Float32Array(FLEET_STRIDE),
    fleetCount: 0,
    links: new Float32Array(MAX_VIEW_LINKS * LINK_STRIDE),
    linkCount: 0,
    linkView: NO_LINKS,
  };
}

const byIdentity = (a: { id: TrackId }, b: { id: TrackId }) => a.id.origin - b.id.origin || a.id.seq - b.id.seq;

/**
 * Take a drone's view: its confirmed tracks in identity order (the tracks it acts on, as the
 * operator picture holds the ones drones report), each HIGH as its own copy of the intent says, and
 * every winning claim it knows as a link. Only its own claims draw a line: it hears teammates'
 * claims, not where they are, and the links layer skips a link whose drone is not drawn. The rest
 * still mark their tracks as held. Runs when a query lands, not every frame.
 */
export function loadView(out: ViewLayers, result: DroneViewResult): void {
  const v = result.view;
  const tracks = v.tracks.filter((t) => t.confirmed).sort(byIdentity);
  const high = v.intent.high;
  out.source = result;
  out.id = v.id;
  out.tick = v.tick;
  out.pos[0] = v.pos.e;
  out.pos[1] = v.pos.n;
  out.pos[2] = v.pos.u;
  out.vel[0] = v.vel.e;
  out.vel[1] = v.vel.n;
  out.vel[2] = v.vel.u;
  out.activity = ACTIVITY_CODE[v.activity];
  out.trackCount = Math.min(tracks.length, MAX_VIEW_TRACKS);
  for (let i = 0; i < out.trackCount; i++) {
    const t = tracks[i];
    const o = i * TRACK_STRIDE;
    const isHigh = high.some((h) => h.origin === t.id.origin && h.seq === t.id.seq);
    out.tracks[o + TRACK.origin] = t.id.origin;
    out.tracks[o + TRACK.seq] = t.id.seq;
    out.tracks[o + TRACK.e] = t.e;
    out.tracks[o + TRACK.n] = t.n;
    out.tracks[o + TRACK.u] = 0;
    out.tracks[o + TRACK.ve] = t.ve;
    out.tracks[o + TRACK.vn] = t.vn;
    out.tracks[o + TRACK.cee] = t.cee;
    out.tracks[o + TRACK.cen] = t.cen;
    out.tracks[o + TRACK.cnn] = t.cnn;
    out.tracks[o + TRACK.age] = t.age_s;
    out.tracks[o + TRACK.high] = isHigh ? 1 : 0;
    out.tracks[o + TRACK.slots] = VIEW_SLOTS_UNKNOWN;
    // A drone's own track has no station number: written, not left to the zeroed buffer.
    out.tracks[o + TRACK.number] = 0;
    out.base[i * 3] = t.e;
    out.base[i * 3 + 1] = t.n;
    out.base[i * 3 + 2] = t.age_s;
  }
  out.linkCount = 0;
  for (const c of v.claims) {
    if (!c.slot || out.linkCount >= MAX_VIEW_LINKS) continue;
    const o = out.linkCount++ * LINK_STRIDE;
    out.links[o] = c.holder;
    out.links[o + 1] = c.slot.track.origin;
    out.links[o + 2] = c.slot.track.seq;
    out.links[o + 3] = 0;
  }
  out.linkView = out.links.subarray(0, out.linkCount * LINK_STRIDE);
}

/**
 * The viewed drone's query if it may be drawn with frame `curr` (`answersFor`, the one rule the
 * selected drone's query follows too): not one from a later tick (a query asked before a seek back),
 * and nothing before a first query or frame. Every View-as layer and the mission areas follow it.
 */
export function usableView(result: DroneViewResult | null, curr: Frame | null): DroneViewResult | null {
  return result !== null && answersFor(result.view.tick, curr) ? result : null;
}

/** Forget the view: nothing is drawn until a query lands. */
export function clearView(out: ViewLayers): void {
  out.source = null;
  out.trackCount = 0;
  out.fleetCount = 0;
  out.linkCount = 0;
  out.linkView = NO_LINKS;
}

/**
 * A View-as track's age, s, `aheadTicks` whole ticks past the query that measured it `ageS` s before (never back): whole
 * ticks, as the engine counts an age (ticks × `dt`) and the station's frame carries one, so the map (`advanceView`) and the
 * drone's card (`trackCard`) take its stale step on the same tick, an age carried in f32 included (Task 2 review I-1, m-5).
 */
export function viewAgeAt(ageS: number, aheadTicks: number, dt: number): number {
  return (Math.round(ageS / dt) + Math.max(0, aheadTicks)) * dt;
}

/**
 * Move the view to display tick `tick` (fractional; `dt` s per tick): each track predicted by its
 * own velocity estimate, on the terrain under it, and aged to whole tick `ageTick` (the newer frame's: the age is a step,
 * as in the station's frame, `viewAgeAt`); the drone itself at its navigation
 * solution advanced by its own velocity. Never predicted back: before the query's tick (the display
 * interpolating up to the frame the query was answered at) the view holds as the query left it.
 * Allocates nothing.
 */
export function advanceView(out: ViewLayers, tick: number, ageTick: number, dt: number, terrain: SessionInfo['terrain']): void {
  const { header, heights } = terrain;
  const ahead = Math.max(0, (tick - out.tick) * dt);
  for (let i = 0; i < out.trackCount; i++) {
    const o = i * TRACK_STRIDE;
    const e = out.base[i * 3] + out.tracks[o + TRACK.ve] * ahead;
    const n = out.base[i * 3 + 1] + out.tracks[o + TRACK.vn] * ahead;
    out.tracks[o + TRACK.e] = e;
    out.tracks[o + TRACK.n] = n;
    out.tracks[o + TRACK.u] = heightAt(header, heights, e, n);
    out.tracks[o + TRACK.age] = viewAgeAt(out.base[i * 3 + 2], ageTick - out.tick, dt);
  }
  out.fleetCount = out.source ? 1 : 0;
  out.fleet[FLEET.id] = out.id;
  out.fleet[FLEET.e] = out.pos[0] + out.vel[0] * ahead;
  out.fleet[FLEET.n] = out.pos[1] + out.vel[1] * ahead;
  out.fleet[FLEET.u] = out.pos[2] + out.vel[2] * ahead;
  out.fleet[FLEET.age] = 0;
}
