import { expect, test } from 'vitest';
import { REFERENCE_DISPLAYS, charHeightPx, luvDifference, pitchMm, visualAngleArcmin, yuvDifference } from './hfe';

test("12 px Plex measured as 1472H §3.2.28 measures a character (capitals' top to descenders' foot) at 70 cm on the three reference displays", () => {
  expect(charHeightPx(12)).toBeCloseTo(11.016, 3);
  expect(REFERENCE_DISPLAYS.map((d) => Number(pitchMm(d).toFixed(4)))).toEqual([0.2767, 0.2335, 0.2018]);
  expect(REFERENCE_DISPLAYS.map((d) => d.name)).toEqual(['24-inch 1080p', '27-inch 1440p', '14-inch 1080p at 125 %']);
  expect(REFERENCE_DISPLAYS.map((d) => Number(visualAngleArcmin(charHeightPx(12), pitchMm(d), 700).toFixed(2)))).toEqual([14.97, 12.63, 10.92]);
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
