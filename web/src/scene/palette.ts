import * as THREE from 'three';

/** Colours carry meaning and are defined once (spec §9 rule 1). */
export const COLORS = {
  /** Own drones and their custody links: friendly. */
  friendly: '#4da3ff',
  /** A fresh operator track: a ground vehicle of unknown affiliation. */
  trackFresh: '#e8c547',
  /** The same track at the end of the staleness ramp: needs attention. */
  trackStale: '#f0902a',
  /** The scene background, which stale tracks fade toward. */
  background: '#0b0f14',
  /** True vehicle positions: the evaluator's view, deliberately neutral. */
  truth: '#8a939e',
} as const;

/** The one staleness ramp (spec §7.2): fresh under 5 s, fully amber at 30 s, when the ground station drops the track. */
export const FRESH_S = 5;
export const STALE_S = 30;

/** 0 while fresh, rising linearly to 1 at `STALE_S`. */
export function staleness(ageS: number): number {
  return Math.min(1, Math.max(0, (ageS - FRESH_S) / (STALE_S - FRESH_S)));
}

const fresh = new THREE.Color(COLORS.trackFresh);
const stale = new THREE.Color(COLORS.trackStale);
const background = new THREE.Color(COLORS.background);

/** A track's colour at `ageS` into `out`: yellow turning amber and fading halfway to the background. */
export function trackColorInto(out: THREE.Color, ageS: number): THREE.Color {
  const s = staleness(ageS);
  return out.lerpColors(fresh, stale, s).lerp(background, 0.5 * s);
}
