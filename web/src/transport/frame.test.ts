import { describe, expect, test } from 'vitest';
import { DRONE_STRIDE, HEADING_OFFSET, alphaAt, interpolateInto, lerpAngle } from './frame';

describe('lerpAngle', () => {
  test('takes the short way across ±π', () => {
    expect(Math.abs(lerpAngle(3.0, -3.0, 0.5))).toBeCloseTo(Math.PI, 2);
    expect(lerpAngle(0.2, 0.4, 0.5)).toBeCloseTo(0.3, 10);
  });
});

describe('interpolateInto', () => {
  test('interpolates positions linearly and headings on the short arc', () => {
    const a = new Float32Array([0, 0, 100, 3.0, 10, 1]);
    const b = new Float32Array([10, 20, 120, -3.0, 10, 1]);
    const out = new Float32Array(DRONE_STRIDE);
    interpolateInto(out, a, b, DRONE_STRIDE, HEADING_OFFSET, 0.5);
    expect(Array.from(out.slice(0, 3))).toEqual([5, 10, 110]);
    expect(Math.abs(out[3])).toBeCloseTo(Math.PI, 2);
  });

  test('falls back to the newer frame when entity counts differ', () => {
    const out = new Float32Array(DRONE_STRIDE);
    const b = new Float32Array([1, 2, 3, 4, 5, 6]);
    interpolateInto(out, new Float32Array(0), b, DRONE_STRIDE, HEADING_OFFSET, 0.5);
    expect(Array.from(out)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('alphaAt', () => {
  test('moves from 0 to 1 over one frame interval and clamps', () => {
    expect(alphaAt(100, 50, 100)).toBe(0);
    expect(alphaAt(125, 50, 100)).toBe(0.5);
    expect(alphaAt(500, 50, 100)).toBe(1);
    expect(alphaAt(100, 100, 100)).toBe(1);
  });
});
