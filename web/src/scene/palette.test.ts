import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { over, parseHex } from '../ui/contrast';
import { COLORS, FRESH_S, STALE_S, premixed, staleness, trackColorInto } from './palette';

describe('staleness ramp', () => {
  test('is flat while fresh, linear to 30 s and then full', () => {
    expect(staleness(0)).toBe(0);
    expect(staleness(FRESH_S)).toBe(0);
    expect(staleness((FRESH_S + STALE_S) / 2)).toBeCloseTo(0.5, 12);
    expect(staleness(STALE_S)).toBe(1);
    expect(staleness(1000)).toBe(1);
  });

  test('fresh tracks are the unknown yellow and stale ones turn amber, never fading out', () => {
    const c = new THREE.Color();
    expect(trackColorInto(c, 4.9).equals(new THREE.Color(COLORS.trackFresh))).toBe(true);
    expect(trackColorInto(c, STALE_S).equals(new THREE.Color(COLORS.trackStale))).toBe(true);
    // Brightness falls monotonically along the ramp, from yellow to amber.
    const lum = (age: number) => {
      const x = trackColorInto(new THREE.Color(), age);
      return x.r + x.g + x.b;
    };
    expect(lum(10)).toBeLessThan(lum(5));
    expect(lum(29)).toBeLessThan(lum(10));
  });
});

describe('premixed', () => {
  test('is a token at an opacity over the dark terrain, as one opaque colour', () => {
    expect(premixed('intent', 1)).toBe(COLORS.intent);
    expect(premixed('intent', 0)).toBe(COLORS.terrainBase);
    expect(premixed('road', 0, 'background')).toBe(COLORS.background);
    for (const alpha of [0.35, 0.55]) {
      const got = parseHex(premixed('intent', alpha));
      const want = over(parseHex(COLORS.intent), alpha, parseHex(COLORS.terrainBase));
      // Rounded to the nearest 8-bit channel.
      for (const k of ['r', 'g', 'b'] as const) expect(Math.abs(got[k] - want[k])).toBeLessThanOrEqual(0.5 / 255);
    }
  });
});
