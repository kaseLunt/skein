import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { enuToThree } from './coords';
import { type Ellipse, ellipseInto } from './ellipse';

const blank = (): Ellipse => ({ major: 0, minor: 0, angle: 0 });

describe('ellipseInto', () => {
  test('axis-aligned covariances give 2σ semi-axes along east or north', () => {
    expect(ellipseInto(blank(), 16, 0, 4)).toEqual({ major: 8, minor: 4, angle: 0 });
    const north = ellipseInto(blank(), 4, 0, 16);
    expect([north.major, north.minor]).toEqual([8, 4]);
    expect(north.angle).toBeCloseTo(Math.PI / 2, 12);
  });

  test('a covariance stretched along the north-east diagonal', () => {
    // R(45°) diag(9, 1) Rᵀ = [[5, 4], [4, 5]].
    const e = ellipseInto(blank(), 5, 4, 5);
    expect(e.major).toBeCloseTo(6, 12);
    expect(e.minor).toBeCloseTo(2, 12);
    expect(e.angle).toBeCloseTo(Math.PI / 4, 12);
  });

  test('the major axis is an eigenvector with the larger eigenvalue', () => {
    const [cee, cen, cnn] = [30, -12, 7];
    const e = ellipseInto(blank(), cee, cen, cnn, 1);
    const [ve, vn] = [Math.cos(e.angle), Math.sin(e.angle)];
    const lambda = e.major * e.major;
    expect(cee * ve + cen * vn).toBeCloseTo(lambda * ve, 9);
    expect(cen * ve + cnn * vn).toBeCloseTo(lambda * vn, 9);
  });

  test('rotation.y = angle points a model’s +X along the major axis in the scene', () => {
    const e = ellipseInto(blank(), 5, 4, 5);
    const axis = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, e.angle, 0));
    const [x, , z] = enuToThree(Math.cos(e.angle), Math.sin(e.angle), 0);
    expect(axis.x).toBeCloseTo(x, 12);
    expect(axis.z).toBeCloseTo(z, 12);
  });

  test('rounding that makes the covariance slightly indefinite does not produce NaN', () => {
    const e = ellipseInto(blank(), 1e-9, 1e-9, 1e-9);
    expect(Number.isNaN(e.minor)).toBe(false);
  });

  test('non-finite covariances yield a finite zero ellipse', () => {
    for (const [cee, cen, cnn] of [
      [NaN, 0, 4],
      [Infinity, 0, 4],
      [4, NaN, 4],
    ] as const) {
      const e = ellipseInto(blank(), cee, cen, cnn);
      expect(e).toEqual({ major: 0, minor: 0, angle: 0 });
    }
  });
});
