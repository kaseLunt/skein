import type { Activity, RadioPicture, SimEvent } from './types';

/** Floats per entity. Must match `skein_engine::frame`; the worker checks at start. */
export const DRONE_STRIDE = 6; // e, n, u, heading, speed, activity
export const VEHICLE_STRIDE = 6; // e, n, u, heading, holder_origin, holder_seq (truth)
export const FLEET_STRIDE = 5; // id, e, n, u, age_s (dead-reckoned heartbeat)
export const TRACK_STRIDE = 14; // origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s, high, slots, number
export const LINK_STRIDE = 4; // drone, origin, seq, kind (0 custody, 1 handover)
export const HEADING_OFFSET = 3;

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
 * A decision record's activity as the drone layer and CONTACT code it (`activity_code` in `skein_engine::frame`):
 * the web app's one code table, pinned to the engine's by the `activity-codes.json` fixture. The views read
 * a drone's activity from CONTACT, the station's in Picture and Truth (its last heartbeat's); under View as,
 * the viewed drone's own.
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

/** Floats per row of the M2a layers (`skein_engine::frame`): CONTACT, RADIO_LINK and MESH. */
export const CONTACT_STRIDE = 8; // id, contact, activity, held_origin, held_seq, held_kind, group, climb
export const RADIO_LINK_STRIDE = 5; // a, b, sinr_ab, sinr_ba, flags (truth)
export const MESH_STRIDE = 5; // heard, fleet, groups_out, longest_silent_s, station_antenna_m

/**
 * The station's knowledge of each drone it has heard, one row per fleet row in the same order (M2 §9). `heldOrigin` and
 * `heldSeq` name the operator track its last heartbeat's slot matched, only while heard (−1 otherwise); `heldKind` is
 * the slot as reported, heard or silent; `group` a silent drone's display group, labeled by its lowest member (0 heard);
 * `climb` its climb as the station reads it (`CLIMB_CODE`): what its last heartbeat reported, and whether the station's own
 * radio lists it. Under View as the one row is the viewed drone's own (`updateViewFrame`).
 */
export const CONTACT = { id: 0, contact: 1, activity: 2, heldOrigin: 3, heldSeq: 4, heldKind: 5, group: 6, climb: 7 } as const;
/** `CONTACT.contact` (`station::Contact`), pinned by `frame-codes.json`. */
export const CONTACT_CODE = { heard: 0, silent: 1 } as const;
/** `CONTACT.heldKind`, pinned by `frame-codes.json`: not the custody-link `kind`, which codes the same states 0 and 1. */
export const HELD_KIND = { none: 0, custody: 1, handover: 2 } as const;
/**
 * `CONTACT.climb` (`skein_engine::frame::StationClimb`), pinned by `frame-codes.json`: `climbed`, its last heartbeat said
 * so; `relay`, besides, the station hears it and the station's own radio lists it, so its team is heard through it.
 */
export const CLIMB_CODE = { none: 0, climbed: 1, relay: 2 } as const;
/** `LINK.kind`, pinned by the same fixture. */
export const LINK_KIND = { custody: 0, handover: 1 } as const;
/** One true radio link, `a < b` by node id (0 the station): the Truth lens only (M2 D1). */
export const RADIO_LINK = { a: 0, b: 1, sinrAb: 2, sinrBa: 3, flags: 4 } as const;
/** `RADIO_LINK.flags` bits. A cut row keeps bits 1 and 2, so a drawer reads `cut` first (`linkKind`). Bit 16 is M2b's, reserved for a bridge flag. `scene/radioLinks.ts`'s `LINK_STYLES` is the one place a bit maps to a style (Task 11). */
export const RADIO_FLAG = { abUp: 1, baUp: 2, weak: 4, cut: 8, bridge: 16 } as const;
/** The one MESH row: the `Mesh 46/50 · 1 group out` readout and the station's antenna, m. `fleet` is N, never-heard drones in it. */
export const MESH = { heard: 0, fleet: 1, groupsOut: 2, longestSilent: 3, antenna: 4 } as const;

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

/**
 * Whether the worker decodes the station's radio picture afresh for a frame at `tick`, and sends it with that frame alone:
 * every snap frame (a start's, and a seek's preview, progress and landing), the first since the start (`last`, the tick of
 * the picture last sent, null for none), and the first in each new simulated second at `tickHz`.
 */
export function radioDue(last: number | null, tick: number, ticksStepped: number, tickHz: number): boolean {
  return last === null || ticksStepped === 0 || Math.floor(last / tickHz) !== Math.floor(tick / tickHz);
}

/**
 * The frame as the view keeps it: one sent without a radio picture (`radioDue`) takes the picture of `previous`, the frame
 * before it, as the same object, so what is built from a picture is built again only for a new one. A snap frame never
 * takes one: the worker sends every start and seek frame its own, so no frame shown after a seek, or in a new session, can
 * hold a picture from before it. The frame itself when it has its own, or there is none to take.
 */
export function carryRadio(frame: Frame, previous: Frame | null): Frame {
  if (frame.radio || frame.stats.ticksStepped === 0 || !previous?.radio) return frame;
  return { ...frame, radio: previous.radio };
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
  /**
   * The station's radio picture, on the frames `radioDue` names; absent otherwise, and the store gives the frame the last one
   * sent (`carryRadio`), so each frame it holds shows the picture the worker last decoded at or before it.
   */
  radio?: RadioPicture;
  drones: Float32Array;
  vehicles: Float32Array;
  fleet: Float32Array;
  /** The operator picture, in track-identity order. */
  tracks: Float32Array;
  /** Custody links, the station's (`Sim::custody_holders`): each drone it hears whose last heartbeat's slot matched an operator track, in drone order. */
  links: Float32Array;
  /** The station's knowledge of each fleet row (CONTACT), codes never interpolated. Picture and Truth. */
  contact: Float32Array;
  /** The true radio links (RADIO_LINK): world truth, which only the Truth lens copies into the display frame. */
  radioLinks: Float32Array;
  /** The mesh row (MESH). Picture. */
  mesh: Float32Array;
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
 * and so are its age, the high-priority flag and the slot count. The age is a step, as a flag is: whole ticks, the newer
 * frame's, so its stale step (`isStale`) lands in the map on the frame it lands in the card and the HUD, which read `b`
 * (Task 2 review I-1). Returns the number of tracks written (those of `b`, up to the capacity of `out`).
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
      out[ob + k] = match && k < TRACK.age ? a[oa + k] + (b[ob + k] - a[oa + k]) * t : b[ob + k];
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
