import { FRESH_S } from '../scene/palette';
import { droneState } from '../transport/frame';
import { trackName } from './trackNames';

/*
 * What each label says and how much it matters (spec §9 rules 4, 5 and 7; design direction §3).
 * Pure: `LabelLayer` turns these into placed DOM labels every frame.
 */

/** Detail follows zoom: metres per pixel at the focus decides the tier. */
export type Tier = 'far' | 'mid' | 'near';

export function tierOf(mpp: number): Tier {
  if (mpp > 16) return 'far';
  if (mpp > 5) return 'mid';
  return 'near';
}

/** Label priorities: higher wins space; low hides first. */
export const PRIORITY = {
  selected: 10,
  high: 8,
  alert: 6,
  /** An area the operator just drew, pending at the ground station: its name is on its label alone. */
  areaPending: 5,
  held: 4,
  area: 3,
  station: 3,
  search: 2,
  ghost: 1,
  /**
   * The exercise boundary's label: the lowest, so it hides first (design §4.4 F15). Below a label the selection dims too:
   * the label layer takes 2 off those (a dimmed ghost's stands at −1), and the boundary's is never dimmed.
   */
  boundary: -2,
} as const;

/**
 * How a label is inked: line 2 in the attention colour, the staleness ramp or plain text, or the
 * whole label in truth grey (a truth ghost's: the evaluator's view).
 */
export type Tone = 'attention' | 'ramp' | 'plain' | 'truth';

export interface LabelText {
  line1: string;
  line2: string;
  tone: Tone;
  priority: number;
  /** The ramp tone's age, s: line 2 takes the staleness ramp's colour at this age, as the symbol does. */
  rampS?: number;
  /** Line 1 is an identifier, set in Plex Mono (design §4.2, F8): a drone, track, ghost or the station. */
  mono?: boolean;
}

/** Whole seconds, so a stale figure changes at most once a second. */
function seconds(s: number): string {
  return `${Math.floor(s)} s`;
}

/**
 * A track: named by its station number, `T039` (F38), or by its own identity, `D12·#3`, when it has none (`number` 0, a
 * drone's own track under View as).
 */
export function trackLabel(number: number, origin: number, seq: number, ageS: number, held: boolean, high: boolean): LabelText {
  const line1 = trackName({ origin, seq }, number);
  const priority = high ? PRIORITY.high : PRIORITY.alert;
  if (!held) return { line1, mono: true, line2: high ? 'unheld · HIGH' : 'unheld', tone: 'attention', priority };
  if (ageS > FRESH_S) {
    const stale = `stale ${seconds(ageS)}`;
    return { line1, mono: true, line2: high ? `${stale} · HIGH` : stale, tone: 'ramp', priority, rampS: ageS };
  }
  if (high) return { line1, mono: true, line2: 'HIGH', tone: 'plain', priority: PRIORITY.high };
  return { line1, mono: true, line2: '', tone: 'plain', priority: PRIORITY.held };
}

/**
 * A truth ghost's label (spec §7.3): the vehicle's number in the truth layer (its index from 1), in
 * truth grey at the lowest priority, so it gives way to every label of the operator picture.
 */
export function ghostLabel(vehicle: number): LabelText {
  return { line1: `V${vehicle + 1}`, mono: true, line2: '', tone: 'truth', priority: PRIORITY.ghost };
}

/** A drone's altitude figure (spec §7.2): its height above the ground under it, to the nearest 10 m. */
export function altitudeText(aglM: number): string {
  return `${Math.max(0, Math.round(aglM / 10) * 10)} m`;
}

/**
 * A drone's label, or `null` when its tier leaves it to a badge: at the far tier every drone is
 * badged; at the middle tier those not holding custody are. At the near tier every drone label
 * carries the altitude figure, the only altitude cue on the top-down map, where stalks collapse.
 * The layer asks for the selected drone's label at the near tier, so it has the figure at every tier.
 */
export function droneLabel(id: number, activity: number, aglM: number, tier: Tier): LabelText | null {
  // The activity code is drone state, not station knowledge (plan departure 5), classed by `droneState`.
  const state = droneState(activity);
  const holding = state === 'custody' || state === 'handover';
  if (tier === 'far' || (tier === 'mid' && !holding)) return null;
  const line1 = `D${id}`;
  const altitude = tier === 'near' ? altitudeText(aglM) : '';
  if (state === 'handover') {
    return { line1, mono: true, line2: altitude ? `handover · ${altitude}` : 'handover', tone: 'plain', priority: PRIORITY.alert };
  }
  return { line1, mono: true, line2: altitude, tone: 'plain', priority: holding ? PRIORITY.held : PRIORITY.search };
}

/**
 * The badge that stands for a cluster of drones: `6 searching`, `4 custody · 2 searching`. Custody
 * counts handovers (still watching, make-before-break); searching counts patrols (M0's brain works
 * its area the same way); idle drones have not decided yet.
 */
export function badgeText(custody: number, searching: number, idle = 0): string {
  const parts: string[] = [];
  if (custody > 0) parts.push(`${custody} custody`);
  if (searching > 0) parts.push(`${searching} searching`);
  if (idle > 0) parts.push(`${idle} idle`);
  return parts.join(' · ');
}

/** Drones cluster into one badge per screen bucket this many px square, from this many drones. */
export const BADGE_BUCKET_PX = 96;
export const BADGE_MIN = 3;
