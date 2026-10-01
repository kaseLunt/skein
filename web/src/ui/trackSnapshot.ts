import { type Frame, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';

/** The selected track as the track panel shows it, read from the latest engine frame. */
export interface TrackSnapshot {
  found: boolean;
  /** Its station number, the operator's name for it (F38); 0 when not found. */
  number: number;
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
  /** Who holds it: custodians, then drones handing over (`D7, D4 handing over`); empty for nobody. */
  custodians: string;
  /** Drones holding it in custody (handovers left out), and the slots the engine says it has (1 or 2). */
  holding: number;
  slots: number;
}

const NONE: TrackSnapshot = { found: false, number: 0, speed: 0, heading: 0, age: 0, cee: 0, cen: 0, cnn: 0, high: false, custodians: '', holding: 0, slots: 1 };

/**
 * Track (origin, seq) in `frame`, with its custodians from the custody links. The links come from
 * drone state in every lens (plan departure 5): drones that name one vehicle differently can leave a
 * track of two slots with one custodian, so the panel counts them against its slots (T4-HP) and the
 * shortfall shows. The slots are the frame's (`TRACK.slots`): the drones' own rule on the ground
 * station's intent and estimate, so a track in a priority-2 area has two whether or not the operator
 * set it HIGH. A drone handing over still watches (make-before-break) but no longer counts. Called
 * at 2 Hz by the panel, never per frame.
 */
export function trackSnapshot(frame: Frame | null, origin: number, seq: number): TrackSnapshot {
  if (!frame) return NONE;
  const t = frame.tracks;
  const l = frame.links;
  for (let o = 0; o + TRACK_STRIDE <= t.length; o += TRACK_STRIDE) {
    if (t[o + TRACK.origin] !== origin || t[o + TRACK.seq] !== seq) continue;
    const holders: string[] = [];
    const handing: string[] = [];
    for (let i = 0; i + LINK_STRIDE <= l.length; i += LINK_STRIDE) {
      if (l[i + LINK.origin] !== origin || l[i + LINK.seq] !== seq) continue;
      if (l[i + LINK.kind] === 1) handing.push(`D${l[i + LINK.drone]} handing over`);
      else holders.push(`D${l[i + LINK.drone]}`);
    }
    const ve = t[o + TRACK.ve];
    const vn = t[o + TRACK.vn];
    return {
      found: true,
      number: t[o + TRACK.number],
      speed: Math.hypot(ve, vn),
      heading: ((Math.atan2(ve, vn) * 180) / Math.PI + 360) % 360,
      age: Math.floor(t[o + TRACK.age] * 10) / 10,
      cee: t[o + TRACK.cee],
      cen: t[o + TRACK.cen],
      cnn: t[o + TRACK.cnn],
      high: t[o + TRACK.high] === 1,
      custodians: [...holders, ...handing].join(', '),
      holding: holders.length,
      slots: t[o + TRACK.slots],
    };
  }
  return NONE;
}

/**
 * Track (origin, seq)'s HIGH flag in `frame` (the operator set it to high priority), or null when
 * the frame holds no such track. Read at every store change by the track panel: allocates nothing.
 */
export function trackHigh(frame: Frame | null, origin: number, seq: number): boolean | null {
  if (!frame) return null;
  const t = frame.tracks;
  for (let o = 0; o + TRACK_STRIDE <= t.length; o += TRACK_STRIDE) {
    if (t[o + TRACK.origin] === origin && t[o + TRACK.seq] === seq) return t[o + TRACK.high] === 1;
  }
  return null;
}

/** How many custodians hold the track against its slots: `custodians 1 of 2`. */
export function custodyText(t: TrackSnapshot): string {
  return `custodians ${t.holding} of ${t.slots}`;
}
