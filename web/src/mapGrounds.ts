import * as THREE from 'three';
import { areaStyle } from './scene/Areas';
import { FOOTPRINT_STYLES } from './scene/Footprint';
import { GRID_STYLE } from './scene/grid';
import { LINK_STYLES } from './scene/Links';
import { ROAD_STYLE } from './scene/Roads';
import { TRACK_STYLES } from './scene/Tracks';
import { COLORS, CONTOUR_ALPHA, DIM, FOOTPRINT_FILL_ALPHA, STALE_S, TRACK_FILL_ALPHA, trackColorInto } from './scene/palette';
import { terrainMaterial } from './scene/terrainMaterial';
import { FRESH_S } from './scene/trackState';
import { type Rgb, over, parseHex } from './ui/contrast';

/*
 * The grounds the map draws under a label's pill: one inventory for the readability unit tests (`readability.test.ts`) and
 * the readability suite's MIL-STD-1472H block (`e2e/readability.spec.ts`), so the two read the same grounds (M1.5d Task 5
 * review I-1). Only the tests import this file.
 */

const hex = (name: keyof typeof COLORS): Rgb => parseHex(COLORS[name]);

/** `a` mixed toward `b` by `t` on linear channels, as the terrain shader mixes, back in sRGB. */
export function linearMix(a: Rgb, b: Rgb, t: number): Rgb {
  const from = new THREE.Color().setRGB(a.r, a.g, a.b, THREE.SRGBColorSpace);
  const to = new THREE.Color().setRGB(b.r, b.g, b.b, THREE.SRGBColorSpace);
  const c = from.lerp(to, t).convertLinearToSRGB();
  return { r: c.r, g: c.g, b: c.b };
}

/** The terrain shader's shade of level ground, the valley floor: its normal (+Y) · the light. */
export const FLOOR_SHADE = (terrainMaterial().uniforms.uLight.value as THREE.Vector3).y;
/** The lit terrain, the brightest terrain: the hardest terrain for light words on a dark pill. */
export const LIT = hex('terrainLit');
/** The valley floor: level ground at the terrain shader's shade. */
export const FLOOR = linearMix(hex('terrainBase'), LIT, FLOOR_SHADE);
/** A contour as it lands on the lit terrain. */
export const CONTOUR_ON_LIT = linearMix(LIT, hex('contour'), CONTOUR_ALPHA);

/** A track's ink at `age` s, in sRGB, as its symbol, ellipse and trail take it: fresh, or stale from `FRESH_S` (OD22). */
export const trackInkAt = (age: number): Rgb => parseHex(`#${trackColorInto(new THREE.Color(), age).getHexString()}`);
/** A fresh track, one at the step, and one at the age the station drops it: the two inks. */
export const TRACK_AGES = [0, FRESH_S, STALE_S];

/**
 * Every ground a label's pill can stand over (readability re-audit, D3b): the terrain, and each line
 * the map draws, as it lands on the lit terrain (the brightest terrain, the hardest for light words
 * on a dark pill): contours, mission-area outlines, roads, custody links (a dimmed one too), and a
 * track's ellipse fill, outline and velocity leader in each of its two inks. A line under the pill is
 * a harder ground than the lit terrain itself.
 */
export function mapGrounds(): Record<string, Rgb> {
  const link = (opacity: number) => over(hex('friendly'), opacity, LIT);
  const grounds: Record<string, Rgb> = {
    terrainBase: hex('terrainBase'),
    floor: FLOOR,
    lit: LIT,
    contourOnLit: CONTOUR_ON_LIT,
    areaWeight1: parseHex(areaStyle(1).color),
    areaWeight2: parseHex(areaStyle(2).color),
    roadAsDrawn: over(hex('road'), ROAD_STYLE.opacity, LIT),
    roadFull: hex('road'),
    custodyLink: link(LINK_STYLES.custody.opacity),
    custodyLinkDimmed: link(LINK_STYLES.custody.opacity * DIM),
    handoverLink: link(LINK_STYLES.handover.opacity),
    boundary: hex('boundary'),
    // The MGRS grid's line (D3), drawn opaque in its premixed ink.
    grid: parseHex(GRID_STYLE.color),
    // The selected drone's footprint (F19): its cells' fill over the lit terrain, and its outline and ring, each drawn
    // opaque in its premixed ink.
    footprintFill: over(hex('selection'), FOOTPRINT_FILL_ALPHA, LIT),
    footprintOutline: parseHex(FOOTPRINT_STYLES.outline.color),
    footprintRing: parseHex(FOOTPRINT_STYLES.ring.color),
  };
  for (const age of TRACK_AGES) {
    grounds[`ellipseFill${age}`] = over(trackInkAt(age), TRACK_FILL_ALPHA, LIT);
    grounds[`ellipseOutline${age}`] = over(trackInkAt(age), TRACK_STYLES.outline.opacity, LIT);
    grounds[`leader${age}`] = over(trackInkAt(age), TRACK_STYLES.leader.opacity, LIT);
  }
  return grounds;
}

/**
 * The lens tag's grounds, as `readability.test.ts`'s lens-tag test reads them: the terrain, the valley floor, the lit
 * terrain, a contour on it and a road.
 */
export function lensTagGrounds(): Record<string, Rgb> {
  return { terrainBase: hex('terrainBase'), floor: FLOOR, lit: LIT, contourOnLit: CONTOUR_ON_LIT, roadFull: hex('road') };
}
