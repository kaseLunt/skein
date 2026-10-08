import { holdersOf } from '../scene/holders';
import { handoverOverlap } from '../scene/trackState';
import { type Frame, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';

/** The selected track as the track card shows it, read from the latest engine frame. */
export interface TrackSnapshot {
  found: boolean;
  /** Its station number, the operator's name for it (F38); 0 when not found. */
  number: number;
  /** Where its estimate stands, ENU m. */
  e: number;
  n: number;
  /** Ground speed, m/s, and heading, degrees clockwise from north. */
  speed: number;
  heading: number;
  /** Seconds since its latest contributing measurement, to a tenth. */
  age: number;
  /** Position covariance, m². */
  cee: number;
  cen: number;
  cnn: number;
  high: boolean;
  /** Its custodians, in link order (`holdersOf`): the drones holding it in custody, handovers apart. `NONE` has none. */
  holders: number[];
  /** The drones handing it over, which still watch (make-before-break) but no longer count against its slots. */
  handing: number[];
  /** How many custodians hold it (`holders.length`), and the slots the engine says it has (1 or 2). */
  holding: number;
  slots: number;
}

const NONE: TrackSnapshot = { found: false, number: 0, e: 0, n: 0, speed: 0, heading: 0, age: 0, cee: 0, cen: 0, cnn: 0, high: false, holders: [], handing: [], holding: 0, slots: 1 };

/**
 * Track (origin, seq) in `frame`, with its custodians from the custody links. The links come from
 * drone state in every lens (plan departure 5): drones that name one vehicle differently can leave a
 * track of two slots with one custodian, so the card counts them against its slots (T4-HP) and the
 * shortfall shows. The slots are the frame's (`TRACK.slots`): the drones' own rule on the ground
 * station's intent and estimate, so a track in a priority-2 area has two whether or not the operator
 * set it HIGH. A drone handing over still watches (make-before-break) but no longer counts. Called
 * by the card once a second (`FIGURE_HZ`) and when what it shows changes, never per frame.
 */
export function trackSnapshot(frame: Frame | null, origin: number, seq: number): TrackSnapshot {
  if (!frame) return NONE;
  const t = frame.tracks;
  for (let o = 0; o + TRACK_STRIDE <= t.length; o += TRACK_STRIDE) {
    if (t[o + TRACK.origin] !== origin || t[o + TRACK.seq] !== seq) continue;
    // The one holder rule's partition (`holdersOf`): the custodians, then the drones handing over.
    const h = holdersOf(frame.links, origin, seq);
    const ve = t[o + TRACK.ve];
    const vn = t[o + TRACK.vn];
    return {
      found: true,
      number: t[o + TRACK.number],
      e: t[o + TRACK.e],
      n: t[o + TRACK.n],
      speed: Math.hypot(ve, vn),
      heading: ((Math.atan2(ve, vn) * 180) / Math.PI + 360) % 360,
      age: Math.floor(t[o + TRACK.age] * 10) / 10,
      cee: t[o + TRACK.cee],
      cen: t[o + TRACK.cen],
      cnn: t[o + TRACK.cnn],
      high: t[o + TRACK.high] === 1,
      holders: h.custody,
      handing: h.handover,
      holding: h.custody.length,
      slots: t[o + TRACK.slots],
    };
  }
  return NONE;
}

/**
 * Track (origin, seq)'s HIGH flag in `frame` (the operator set it to high priority), or null when
 * the frame holds no such track. Read at every store change by the track card: allocates nothing.
 */
export function trackHigh(frame: Frame | null, origin: number, seq: number): boolean | null {
  if (!frame) return null;
  const t = frame.tracks;
  for (let o = 0; o + TRACK_STRIDE <= t.length; o += TRACK_STRIDE) {
    if (t[o + TRACK.origin] === origin && t[o + TRACK.seq] === seq) return t[o + TRACK.high] === 1;
  }
  return null;
}

/**
 * The card's Custodians fact: how many custodians hold the track against its slots, `1 of 2`. A track only a handover
 * reaches is held by the drone handing over, as the list says it (`handing over · D40`), never `0 of 1` (Task 4 review n-2);
 * a track more custodians hold than it has slots is a handover's overlap, `1 of 1 · handing over · D27 D9`, never `2 of 1`.
 */
export function custodyText(t: Pick<TrackSnapshot, 'holders' | 'holding' | 'slots' | 'handing'>): string {
  const named = (drones: number[]) => drones.map((d) => `D${d}`).join(' ');
  if (t.holding === 0 && t.handing.length > 0) return `handing over · ${named(t.handing)}`;
  // More custodians than slots: a handover's overlap, the new custodian holding before the one it relieves lets go
  // (make-before-break, spec §7.2). The slots are met, never more; the frame's links say who holds, not who came first, so
  // every drone in the overlap is named, in link order (M1.5d Task 12a).
  if (handoverOverlap(t.holding, t.slots)) return `${t.slots} of ${t.slots} · handing over · ${named([...t.holders, ...t.handing])}`;
  return `${t.holding} of ${t.slots}`;
}

/** The vehicle the evaluator counts track (origin, seq) as holding in `vehicles` (Truth's layer), `V4`, or null. */
export function vehicleHeldBy(vehicles: Float32Array, origin: number, seq: number): string | null {
  for (let o = 0, v = 1; o + VEHICLE_STRIDE <= vehicles.length; o += VEHICLE_STRIDE, v++) {
    if (vehicles[o + VEHICLE.holderOrigin] === origin && vehicles[o + VEHICLE.holderSeq] === seq) return `V${v}`;
  }
  return null;
}
