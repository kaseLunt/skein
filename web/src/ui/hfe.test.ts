import { expect, test } from 'vitest';
import { COLORS, HALO_ALPHA } from '../scene/palette';
import { over, parseHex } from './contrast';
import { REFERENCE_DISPLAYS, capHeightPx, charHeightPx, luvDifference, pitchMm, visualAngleArcmin, yuvDifference } from './hfe';

test("12 px Plex measured as 1472H §3.2.28 measures a character (capitals' top to descenders' foot) at 70 cm on the three reference displays", () => {
  expect(charHeightPx(12)).toBeCloseTo(11.016, 3);
  expect(REFERENCE_DISPLAYS.map((d) => Number(pitchMm(d).toFixed(4)))).toEqual([0.2767, 0.2335, 0.2018]);
  expect(REFERENCE_DISPLAYS.map((d) => d.name)).toEqual(['24-inch 1080p', '27-inch 1440p', '14-inch 1080p at 125 %']);
  expect(REFERENCE_DISPLAYS.map((d) => Number(visualAngleArcmin(charHeightPx(12), pitchMm(d), 700).toFixed(2)))).toEqual([14.97, 12.63, 10.92]);
});

test('12 px Plex at its cap height, what an all-capital label subtends, at 70 cm on the three reference displays (M1.5d Task 5 review m-1)', () => {
  expect(capHeightPx(12)).toBeCloseTo(8.376, 3);
  expect(REFERENCE_DISPLAYS.map((d) => Number(visualAngleArcmin(capHeightPx(12), pitchMm(d), 700).toFixed(2)))).toEqual([11.38, 9.6, 8.3]);
});

test('the color differences take a composited ink as they take a hex one: the halo as drawn, its ink at HALO_ALPHA over lit terrain (M1.5d Task 5 review m-5)', () => {
  expect(yuvDifference(parseHex('#4da3ff'), parseHex('#38424d'))).toBe(yuvDifference('#4da3ff', '#38424d'));
  expect(luvDifference(parseHex('#a8c4e0'), '#8a939e')).toBe(luvDifference('#a8c4e0', '#8a939e'));
  const halo = over(parseHex(COLORS.background), HALO_ALPHA, parseHex(COLORS.terrainLit));
  // Friendly, and 2525D's light friend: 55.3 and 100.6 against the halo's ink at full strength, 54.9 and 100.0 as drawn.
  expect([yuvDifference('#4da3ff', halo), yuvDifference('#80e0ff', halo)].map((d) => Number(d.toFixed(1)))).toEqual([54.9, 100.0]);
});

test("1472H §5.17.25.16.1's color difference from a symbol to its ground, ΔE(Yu′v′), on the committed inks", () => {
  const d = (a: string, b: string) => Number(yuvDifference(a, b).toFixed(1));
  expect([d('#4da3ff', '#38424d'), d('#4da3ff', '#0b0f14'), d('#e8c547', '#38424d'), d('#f0902a', '#38424d'), d('#ff5d3a', '#38424d'), d('#8a939e', '#38424d'), d('#a78d31', '#38424d'), d('#80e0ff', '#38424d')]).toEqual([48.5, 55.3, 84.1, 66.0, 76.3, 36.6, 41.3, 93.2]);
});

test('CIE 1976 ΔE L*u*v* between inks (1472H §5.17.25.16.2): the coded hues stand 20 or more apart; the neutrals are not codes', () => {
  const d = (a: string, b: string) => Number(luvDifference(a, b).toFixed(1));
  expect([d('#8a939e', '#aab3bd'), d('#8a939e', '#95a4b3'), d('#aab3bd', '#95a4b3')]).toEqual([12.0, 8.0, 8.3]);
  expect(d('#a8c4e0', '#8a939e')).toBe(25.9);
});
