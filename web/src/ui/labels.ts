import { FRESH_S } from '../scene/palette';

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
  held: 4,
  area: 3,
  station: 3,
  search: 2,
  ghost: 1,
} as const;

/** Figures in labels change at most twice a second (spec §9 rule 7): text is recomputed on this tick. */
export const TEXT_REFRESH_MS = 500;

/** How line 2 is inked: the attention colour, the staleness ramp, or plain text. */
export type Tone = 'attention' | 'ramp' | 'plain';

export interface LabelText {
  line1: string;
  line2: string;
  tone: Tone;
  priority: number;
  /** The ramp tone's age, s: line 2 takes the staleness ramp's colour at this age, as the symbol does. */
  rampS?: number;
}

/** Whole seconds, so a stale figure changes at most once a second. */
function seconds(s: number): string {
  return `${Math.floor(s)} s`;
}

/** An operator track: `T12.3` is origin drone 12, sequence 3, so the name shows its provenance. */
export function trackLabel(origin: number, seq: number, ageS: number, held: boolean, high: boolean): LabelText {
  const line1 = `T${origin}.${seq}`;
  const priority = high ? PRIORITY.high : PRIORITY.alert;
  if (!held) return { line1, line2: high ? 'unheld · HIGH' : 'unheld', tone: 'attention', priority };
  if (ageS > FRESH_S) {
    const stale = `stale ${seconds(ageS)}`;
    return { line1, line2: high ? `${stale} · HIGH` : stale, tone: 'ramp', priority, rampS: ageS };
  }
  if (high) return { line1, line2: 'HIGH', tone: 'plain', priority: PRIORITY.high };
  return { line1, line2: '', tone: 'plain', priority: PRIORITY.held };
}

/**
 * The frame's activity codes (`skein_engine::frame`). They are drone state, not station knowledge
 * (plan departure 5): the station keeps no allocation gossip in M1.
 */
export const ACTIVITY = { idle: 0, patrol: 1, search: 2, custody: 3, handover: 4 } as const;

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
  const holding = activity === ACTIVITY.custody || activity === ACTIVITY.handover;
  if (tier === 'far' || (tier === 'mid' && !holding)) return null;
  const line1 = `D${id}`;
  const altitude = tier === 'near' ? altitudeText(aglM) : '';
  if (activity === ACTIVITY.handover) {
    return { line1, line2: altitude ? `handover · ${altitude}` : 'handover', tone: 'plain', priority: PRIORITY.alert };
  }
  return { line1, line2: altitude, tone: 'plain', priority: holding ? PRIORITY.held : PRIORITY.search };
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
