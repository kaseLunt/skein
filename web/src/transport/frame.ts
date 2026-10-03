import type { Activity, RadioPicture, SimEvent } from './types';

/** Floats per entity. Must match `skein_engine::frame`; the worker checks at start. */
export const DRONE_STRIDE = 6; // e, n, u, heading, speed, activity
export const VEHICLE_STRIDE = 6; // e, n, u, heading, holder_origin, holder_seq (truth)
export const FLEET_STRIDE = 5; // id, e, n, u, age_s (dead-reckoned heartbeat)
export const TRACK_STRIDE = 14; // origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s, high, slots, number
export const LINK_STRIDE = 4; // drone, origin, seq, kind (0 custody, 1 handover)
export const HEADING_OFFSET = 3;
export const CONTACT_STRIDE = 7;
export const RADIO_LINK_STRIDE = 5;
export const MESH_STRIDE = 5;
export const CONTACT = { id: 0, contact: 1, activity: 2, heldOrigin: 3, heldSeq: 4, heldKind: 5, group: 6 } as const;

/** Custody edges the station can draw, from heard heartbeats matched to its tracks. */
export function custodyFromContact(contact:Float32Array):Float32Array {
  const links:number[]=[];
  for(let o=0;o<contact.length;o+=CONTACT_STRIDE) if(contact[o+CONTACT.contact]===0&&contact[o+CONTACT.heldOrigin]>=0)
    links.push(contact[o],contact[o+CONTACT.heldOrigin],contact[o+CONTACT.heldSeq],contact[o+CONTACT.heldKind]===2?1:0);
  return new Float32Array(links);
}

// Transferred frame layers are immutable. Reuse the station edges across the map, lists and cards;
// weak keys release them with the frame instead of retaining a run's history.
const stationLinks = new WeakMap<Float32Array, Float32Array>();

/** Custody reported to the station; legacy frames without CONTACT retain their original links. */
export function stationCustodyLinks(frame: Pick<Frame, 'contact' | 'links'>): Float32Array {
  if (!frame.contact) return frame.links;
  let links = stationLinks.get(frame.contact);
  if (!links) {
    links = custodyFromContact(frame.contact);
    stationLinks.set(frame.contact, links);
  }
  return links;
}

/**
 * Field offsets within one operator track. `high` is 1 when the operator set the track to high
 * priority (the HIGH label); `slots` is how many custody slots it has (1 or 2), by the drones' own
 * rule applied to the ground station's intent and estimate: two when high, or inside an area of
 * the high-priority threshold. `number` is the station number (0: none, as under View as).
 */
export const TRACK = {
  origin: 0,
  seq: 1,
  e: 2,
  n: 3,
  u: 4,
  ve: 5,
  vn: 6,
  cee: 7,
  cen: 8,
  cnn: 9,
  age: 10,
  high: 11,
  slots: 12,
  number: 13,
} as const;

/** Field offsets within one true vehicle; `holderOrigin` is −1 when no track holds it. */
export const VEHICLE = { e: 0, n: 1, u: 2, heading: 3, holderOrigin: 4, holderSeq: 5 } as const;

/** Field offsets within one fleet-picture entry. */
export const FLEET = { id: 0, e: 1, n: 2, u: 3, age: 4 } as const;

/** Field offsets within one drone; `activity` is coded by `ACTIVITY_CODE`. */
export const DRONE = { e: 0, n: 1, u: 2, heading: 3, speed: 4, activity: 5 } as const;

/**
 * A decision record's activity as the drone layer codes it (`activity_code` in `skein_engine::frame`):
 * the web app's one code table, pinned to the engine's by the `activity-codes.json` fixture. Activity
 * codes also describe the activities carried in the station's received heartbeats.
 */
export const ACTIVITY_CODE: Readonly<Record<Activity, number>> = { Idle: 0, Patrol: 1, Search: 2, Custody: 3, Handover: 4 };

/** How the view classes a drone by its activity (spec §7.4): the symbols, badges, labels and fleet bar all read it. */
export type DroneState = 'search' | 'custody' | 'handover' | 'idle';

/**
 * The one classification of an activity code. A patrolling drone (M0's brain) works its area as a
 * searcher does and holds nothing, so it counts as searching everywhere; idle is a drone that has not
 * decided yet (or a code this table does not know).
 */
export function droneState(code: number): DroneState {
  switch (code) {
    case ACTIVITY_CODE.Patrol:
    case ACTIVITY_CODE.Search:
      return 'search';
    case ACTIVITY_CODE.Custody:
      return 'custody';
    case ACTIVITY_CODE.Handover:
      return 'handover';
    default:
      return 'idle';
  }
}

/** Field offsets within one custody link. */
export const LINK = { drone: 0, origin: 1, seq: 2, kind: 3 } as const;

/** Trail samples per track: 60 s at 1 Hz (`skein_autonomy::ledger::TRAIL_SAMPLES`). */
export const TRAIL_SAMPLES = 60;
/** A trail sample every whole second (`skein_autonomy::ledger::TRAIL_PERIOD_TICKS`): sample `s` of a row is from `tick − s × 10`. */
export const TRAIL_PERIOD_TICKS = 10;
/** Floats per row of the trail layer: `number, e0, n0, …, e59, n59`, newest first, NaN where there is none. */
export const TRAIL_STRIDE = 1 + 2 * TRAIL_SAMPLES;

/** The trail layer (build notes §2.3), one row per track as the track layer stood when written: match rows by number. */
export interface TrailLayer {
  tick: number;
  rows: number;
  data: Float32Array;
}

/** Whether a frame carries the trail layer: every snap frame (previews included), and whenever its tick is new. */
export function trailDue(last: number, tick: number, ticksStepped: number): boolean {
  return ticksStepped === 0 || tick !== last;
}

export const STRIDES: Readonly<Record<string, number>> = {
  drone: DRONE_STRIDE,
  vehicle: VEHICLE_STRIDE,
  fleet: FLEET_STRIDE,
  track: TRACK_STRIDE,
  link: LINK_STRIDE,
  trail: TRAIL_STRIDE,
  contact: CONTACT_STRIDE,
  radioLink: RADIO_LINK_STRIDE,
  mesh: MESH_STRIDE,
};

/** Layers whose stride differs between the engine (`WasmSim.frameStrides()`) and this file. */
export function strideMismatches(engine: Record<string, number>): string[] {
  const names = new Set([...Object.keys(engine), ...Object.keys(STRIDES)]);
  return [...names]
    .sort()
    .filter((k) => engine[k] !== STRIDES[k])
    .map((k) => `${k}: engine ${engine[k] ?? 'none'}, web ${STRIDES[k] ?? 'none'}`);
}

export interface FrameStats {
  /** Mean WASM time per stepped tick in this frame, ms. */
  stepMs: number;
  /** Ticks stepped since the previous frame; 0 marks a discontinuity (start or seek). */
  ticksStepped: number;
  /** Messages the drones have sent since the start, for the message rate. */
  droneMessages: number;
  /**
   * A frame of a seek on its way: the snapshot it starts from, shown at once, or the tick it has
   * reached as it settles. A seek frame (`ticksStepped` 0) at the exact tick follows.
   */
  preview: boolean;
  /**
   * When the worker had this frame's state, ms on the clock the page and the worker share
   * (`performance.timeOrigin + performance.now()`): where the §8.2 probe starts engine state to screen.
   */
  at: number;
  /**
   * The latest tick simulated on the worker's timeline when it read this frame (`EventLog.horizon`),
   * which the view's horizon follows. It can lie past the frame's tick: a seek back keeps it, and
   * a seek that restored a look-ahead snapshot moves it there, even when a later seek takes that
   * one over and lands behind it. A branch moves it back, after the worker's reset.
   */
  horizon: number;
}

export interface Frame {
  tick: number;
  drones: Float32Array;
  vehicles: Float32Array;
  fleet: Float32Array;
  /** The operator picture, in track-identity order. */
  tracks: Float32Array;
  /** Custody links from custodian drones to the operator tracks they hold, in drone order. */
  links: Float32Array;
  contact?: Float32Array;
  radioLinks?: Float32Array;
  mesh?: Float32Array;
  radio?: RadioPicture;
  /** The trail layer, on the frames `trailDue` names; absent otherwise, and the view keeps its copy. */
  trail?: TrailLayer;
  /** Timeline events logged since the previous frame (spec §7.5). */
  events: SimEvent[];
  stats: FrameStats;
}

/** Interpolate angles (radians) along the shorter arc. */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/**
 * Write the interpolation a→b into `out`. The field at `angleOffset` interpolates along the
 * shorter arc; fields from `copyFrom` on (codes and identities) are copied from `b`. When entity
 * counts differ, copy `b`. Allocates nothing: the display frame calls it every rendered frame.
 */
export function interpolateInto(
  out: Float32Array,
  a: Float32Array,
  b: Float32Array,
  stride: number,
  angleOffset: number,
  t: number,
  copyFrom = stride,
): void {
  const n = Math.min(out.length, b.length);
  if (a.length !== b.length) {
    for (let i = 0; i < n; i++) out[i] = b[i];
    return;
  }
  for (let i = 0; i < n; i++) {
    const k = i % stride;
    if (k >= copyFrom) out[i] = b[i];
    else out[i] = k === angleOffset ? lerpAngle(a[i], b[i], t) : a[i] + (b[i] - a[i]) * t;
  }
}

/**
 * Interpolate the operator picture a→b into `out`, matching tracks by identity: both frames list
 * tracks in ascending (origin, seq) order, so one pass pairs them. A track only in `b` is copied,
 * and so are the high-priority flag and the slot count. Returns the number of tracks written (those of `b`, up to the
 * capacity of `out`).
 */
export function interpolateTracksInto(out: Float32Array, a: Float32Array, b: Float32Array, t: number): number {
  const s = TRACK_STRIDE;
  const n = Math.min(Math.floor(b.length / s), Math.floor(out.length / s));
  const na = Math.floor(a.length / s);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const ob = i * s;
    const origin = b[ob];
    const seq = b[ob + 1];
    while (j < na && (a[j * s] < origin || (a[j * s] === origin && a[j * s + 1] < seq))) j++;
    const oa = j * s;
    const match = j < na && a[oa] === origin && a[oa + 1] === seq;
    out[ob] = origin;
    out[ob + 1] = seq;
    for (let k = 2; k < s; k++) {
      out[ob + k] = match && k < TRACK.high ? a[oa + k] + (b[ob + k] - a[oa + k]) * t : b[ob + k];
    }
  }
  return n;
}

/** Interpolation factor at `now`: 0 when the newest frame arrives, 1 one frame interval later. */
export function alphaAt(now: number, prevAt: number, currAt: number): number {
  const span = currAt - prevAt;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (now - currAt) / span));
}
