import { type Rgb, parseHex } from './contrast';

/*
 * Human-factors measures for the MIL-STD-1472H conformance table (M1.5c's carry; reported, never gated): a character's
 * visual angle, and the standard's two color differences. Public formulas; the inputs are the committed tokens and Plex's
 * own metrics. Only the tests import this file.
 */

/**
 * Plex Sans's and Plex Mono's OS/2 cap height and typo descender, per 1000 em, the same in both faces (`fontCoverage.test.ts`
 * pins both to the committed files).
 */
export const CAP_HEIGHT = 698;
export const DESCENDER = 220;

/** 1472H §3.2.28 measures a character from the top of the capitals to the bottom of the descenders: px at `fontPx`. */
export function charHeightPx(fontPx: number): number {
  return (fontPx * (CAP_HEIGHT + DESCENDER)) / 1000;
}

/**
 * A capital's height at `fontPx`, px: what the map's labels subtend, Plex Mono capitals and digits with no descender (M1.5d
 * Task 5 review m-1), beside §3.2.28's measure.
 */
export function capHeightPx(fontPx: number): number {
  return (fontPx * CAP_HEIGHT) / 1000;
}

/** The angle `px` subtends at `distanceMm` on a display of `pitchMm` per px, minutes of arc. */
export function visualAngleArcmin(px: number, pitchMm: number, distanceMm: number): number {
  return (2 * Math.atan((px * pitchMm) / (2 * distanceMm)) * 180 * 60) / Math.PI;
}

/**
 * A display the table reads at 70 cm (1472H §5.2.2.11.2's individual-display distance): its diagonal, its resolution
 * (device pixels across and down; not named `widthPx`, which `readability.test.ts` reads as a line width) and its scale.
 */
export interface Display {
  name: string;
  diagonalIn: number;
  resolution: readonly [number, number];
  scale: number;
}
export const REFERENCE_DISPLAYS: readonly Display[] = [
  { name: '24-inch 1080p', diagonalIn: 24, resolution: [1920, 1080], scale: 1 },
  { name: '27-inch 1440p', diagonalIn: 27, resolution: [2560, 1440], scale: 1 },
  { name: '14-inch 1080p at 125 %', diagonalIn: 14, resolution: [1920, 1080], scale: 1.25 },
];
/** One CSS pixel's size on `d`, mm. */
export function pitchMm(d: Display): number {
  return ((d.diagonalIn * 25.4) / Math.hypot(...d.resolution)) * d.scale;
}

/**
 * An ink: a hex string, or a color already composited (`over`), such as the halo as drawn over its ground, unrounded (M1.5d
 * Task 5 review m-5).
 */
export type Ink = string | Rgb;

/** An sRGB channel (0–1) in linear light. */
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** sRGB to CIE XYZ (D65), Y relative to white. */
function xyz(ink: Ink): [number, number, number] {
  const { r, g, b } = typeof ink === 'string' ? parseHex(ink) : ink;
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  return [0.4124 * R + 0.3576 * G + 0.1805 * B, 0.2126 * R + 0.7152 * G + 0.0722 * B, 0.0193 * R + 0.1192 * G + 0.9505 * B];
}
function uv(ink: Ink): [number, number, number] {
  const [X, Y, Z] = xyz(ink);
  const d = X + 15 * Y + 3 * Z;
  return [Y, (4 * X) / d, (9 * Y) / d];
}

/** 1472H §5.17.25.16.1's ΔE(Yu′v′) between two inks: √((155 ΔY / Ymax)² + (367 Δu′)² + (167 Δv′)²), Ymax 1. */
export function yuvDifference(a: Ink, b: Ink): number {
  const [[Ya, ua, va], [Yb, ub, vb]] = [uv(a), uv(b)];
  return Math.hypot(155 * (Ya - Yb), 367 * (ua - ub), 167 * (va - vb));
}

/** CIE 1976 ΔE L*u*v* between two inks, D65 (1472H §5.17.25.16.2). */
export function luvDifference(a: Ink, b: Ink): number {
  const [Xn, Yn, Zn] = [0.95047, 1, 1.08883];
  const dn = Xn + 15 * Yn + 3 * Zn;
  const [un, vn] = [(4 * Xn) / dn, (9 * Yn) / dn];
  const luv = (ink: Ink) => {
    const [Y, u, v] = uv(ink);
    const t = Y / Yn;
    const L = 116 * (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29) - 16;
    return [L, 13 * L * (u - un), 13 * L * (v - vn)];
  };
  const [p, q] = [luv(a), luv(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
