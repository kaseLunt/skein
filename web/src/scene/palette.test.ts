import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { COLORS, FRESH_S, STALE_S, staleness, trackColorInto } from './palette';

describe('staleness ramp', () => {
  test('is flat while fresh, linear to 30 s and then full', () => {
    expect(staleness(0)).toBe(0);
    expect(staleness(FRESH_S)).toBe(0);
    expect(staleness((FRESH_S + STALE_S) / 2)).toBeCloseTo(0.5, 12);
    expect(staleness(STALE_S)).toBe(1);
    expect(staleness(1000)).toBe(1);
  });

  test('fresh tracks are the unknown yellow; stale ones turn amber and dim', () => {
    const c = new THREE.Color();
    expect(trackColorInto(c, 4.9).equals(new THREE.Color(COLORS.trackFresh))).toBe(true);
    const old = trackColorInto(new THREE.Color(), STALE_S);
    const amber = new THREE.Color(COLORS.trackStale);
    // Halfway between amber and the background, channel by channel.
    const bg = new THREE.Color(COLORS.background);
    expect(old.r).toBeCloseTo((amber.r + bg.r) / 2, 6);
    expect(old.g).toBeCloseTo((amber.g + bg.g) / 2, 6);
    // Brightness falls monotonically along the ramp.
    const lum = (age: number) => {
      const x = trackColorInto(new THREE.Color(), age);
      return x.r + x.g + x.b;
    };
    expect(lum(10)).toBeLessThan(lum(5));
    expect(lum(29)).toBeLessThan(lum(10));
  });
});
