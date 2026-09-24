import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import type { TerrainHeader } from '../transport/types';
import { downsampleFactor, enuToThree, headingToYaw, heightAt } from './coords';

const header: TerrainHeader = {
  format: 'skein-terrain-v1', name: 't', cols: 2, rows: 2, cell_m: 10,
  height_scale_m: 0.1, height_offset_m: 100, heights: 'height.u16',
};

describe('coords', () => {
  test('maps ENU to three.js with north as −z', () => {
    expect(enuToThree(1, 2, 3)).toEqual([1, 3, -2]);
  });

  test('a yaw from headingToYaw points a −Z-facing model along the heading', () => {
    for (const h of [0, 0.7, Math.PI / 2, -2.4]) {
      const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, headingToYaw(h), 0));
      const [x, , z] = enuToThree(Math.sin(h), Math.cos(h), 0);
      expect(forward.x).toBeCloseTo(x, 9);
      expect(forward.z).toBeCloseTo(z, 9);
    }
  });

  test('heightAt interpolates like the engine and clamps', () => {
    const heights = new Uint16Array([0, 100, 200, 300]); // 100, 110, 120, 130 m
    expect(heightAt(header, heights, 5, 5)).toBeCloseTo(115, 9);
    expect(heightAt(header, heights, -50, 0)).toBeCloseTo(100, 9);
    expect(heightAt(header, heights, 99, 99)).toBeCloseTo(130, 9);
  });

  test('downsamples large tiles for rendering', () => {
    expect(downsampleFactor(1024, 1024)).toBe(2);
    expect(downsampleFactor(128, 128)).toBe(1);
  });
});
