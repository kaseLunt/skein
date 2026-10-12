import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { over, parseHex, toHex } from '../ui/contrast';
import { trackInk } from '../ui/SymbolGlyph';
import { COLORS, DIM, SILENT_TONE, dimInto, premixed, trackColorInto } from './palette';

describe('track age: two levels at constant hue (OD22)', () => {
  test('the stale ink is the fresh yellow at 48 % of its luminance in linear light: the same chromaticity', () => {
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const enc = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
    const f = parseHex(COLORS.trackFresh);
    const s = (c: number) => enc(lin(c) * 0.48);
    expect(toHex({ r: s(f.r), g: s(f.g), b: s(f.b) })).toBe(COLORS.trackStale);
    expect(COLORS.trackStale).toBe('#a78d31');
    expect(COLORS.trackStale).not.toBe(COLORS.attention);
  });

  test('a track is drawn in one of the two inks, by `isStale`, never between', () => {
    const c = new THREE.Color();
    expect(trackColorInto(c, Math.fround(9.9)).equals(new THREE.Color(COLORS.trackFresh))).toBe(true);
    expect(trackColorInto(c, 10).equals(new THREE.Color(COLORS.trackStale))).toBe(true);
    expect(trackColorInto(c, 25).equals(new THREE.Color(COLORS.trackStale))).toBe(true);
  });

  test("one change reaches every reader of the ink: the rows' and cards' glyphs (`trackInk`) and the trails (`trackColorInto`) take the same two (M1.5b final review's carry)", () => {
    expect([trackInk(Math.fround(9.9)), trackInk(10), trackInk(25)]).toEqual([COLORS.trackFresh, COLORS.trackStale, COLORS.trackStale]);
  });
});

describe('a silent drone: the friendly hue at a lower tone (OD22, U3)', () => {
  test('the silent tone is the friendly hue at ×0.78 in linear light (OD22, U3)', () => {
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const srgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
    // `parseHex` returns channels in [0, 1] as `{ r, g, b }` (`ui/contrast.ts`).
    const { r, g, b } = parseHex(COLORS.friendly);
    const hex = [r, g, b].map((c) => Math.round(srgb(lin(c) * SILENT_TONE) * 255).toString(16).padStart(2, '0'));
    expect(COLORS.friendlySilent).toBe(`#${hex.join('')}`);
    expect(COLORS.friendlySilent).toBe('#4492e5');
  });
});

describe('premixed', () => {
  test('is a token at an opacity over a ground token, as one opaque colour', () => {
    expect(premixed('intent', 1, 'terrainLit')).toBe(COLORS.intent);
    expect(premixed('intent', 0, 'terrainLit')).toBe(COLORS.terrainLit);
    expect(premixed('road', 0, 'background')).toBe(COLORS.background);
    for (const alpha of [0.35, 0.65, 0.85]) {
      const got = parseHex(premixed('intent', alpha, 'terrainLit'));
      const want = over(parseHex(COLORS.intent), alpha, parseHex(COLORS.terrainLit));
      // Rounded to the nearest 8-bit channel.
      for (const k of ['r', 'g', 'b'] as const) expect(Math.abs(got[k] - want[k])).toBeLessThanOrEqual(0.5 / 255);
    }
  });
});

describe('dimInto', () => {
  test('mixes a linear colour toward the lit terrain as `premixed` does: fainter over the map, not darker (M10)', () => {
    const c = dimInto(new THREE.Color(COLORS.friendly), DIM);
    expect(c.getHexString()).toBe(premixed('friendly', DIM, 'terrainLit').slice(1));
    // At full strength it is the colour itself.
    expect(dimInto(new THREE.Color(COLORS.trackFresh), 1).getHexString()).toBe(COLORS.trackFresh.slice(1));
  });
});
