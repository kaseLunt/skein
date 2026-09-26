import type { InterleavedBufferAttribute } from 'three';
import { describe, expect, test } from 'vitest';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { type WideLines, showWideLines, staticWideLines, uploadWideLines, wideLines } from './wideLines';

const style = { color: COLORS.friendly, widthPx: LINE_PX.link, opacity: 0.85, renderOrder: 9, depthTest: false };

const instances = (w: WideLines) => (w.geometry.getAttribute('instanceStart') as InterleavedBufferAttribute).data;

describe('wideLines', () => {
  test('showing lines every frame sets the count and resolution and uploads nothing', () => {
    const w = wideLines(4, style);
    const version = instances(w).version;
    for (let frame = 0; frame < 3; frame++) showWideLines(w, 9, 800, 600);
    expect(instances(w).version).toBe(version);
    // Clamped to the capacity.
    expect(w.geometry.instanceCount).toBe(4);
    expect(w.material.resolution.toArray()).toEqual([800, 600]);
    showWideLines(w, 2, 1600, 900);
    expect(w.geometry.instanceCount).toBe(2);
    expect(instances(w).version).toBe(version);
  });

  test('uploading is an explicit step that sends the positions written in place', () => {
    const w = wideLines(2, style);
    expect(instances(w).array).toBe(w.positions);
    const version = instances(w).version;
    w.positions[0] = 5;
    uploadWideLines(w);
    expect(instances(w).version).toBe(version + 1);
  });

  test('a static layer holds its segments, shows all of them and is not uploaded again', () => {
    const segs = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const w = staticWideLines(segs, { ...style, opacity: 1, depthTest: true });
    expect(w.capacity).toBe(2);
    expect(Array.from(w.positions)).toEqual(Array.from(segs));
    const version = instances(w).version;
    for (let frame = 0; frame < 3; frame++) showWideLines(w, w.capacity, 800, 600);
    expect(instances(w).version).toBe(version);
    expect(w.geometry.instanceCount).toBe(2);
  });

  test('opaque lines are drawn without blending, so overlapping caps cannot brighten a joint', () => {
    expect(wideLines(1, { ...style, opacity: 1 }).material.transparent).toBe(false);
    expect(wideLines(1, style).material.transparent).toBe(true);
  });
});
