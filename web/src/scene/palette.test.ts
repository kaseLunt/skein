import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { over, parseHex } from '../ui/contrast';
import { COLORS, DIM, FRESH_S, STALE_S, dimInto, premixed, staleness, trackColorInto } from './palette';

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
