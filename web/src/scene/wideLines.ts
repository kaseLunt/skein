import type { InterleavedBufferAttribute } from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';

/**
 * Screen-space line segments of a fixed pixel width (WebGL ignores widths above 1 px), with a
 * preallocated position buffer of `capacity` segments, six floats each. The GPU buffer is that
 * array itself: a layer writes positions in place and calls `uploadWideLines` to send them, so a
 * frame loop allocates nothing and static layers are uploaded once. With `vertexColors`, `colors`
 * holds each segment's two endpoint colours (linear RGB, six floats) in place of the single
 * `color`, written and uploaded the same way.
 */
export interface WideLines {
  line: LineSegments2;
  geometry: LineSegmentsGeometry;
  material: LineMaterial;
  positions: Float32Array;
  colors: Float32Array | null;
  capacity: number;
}

export interface WideLineStyle {
  /** The line's colour; a vertex-coloured layer passes `MASK_INK`, so its colours draw as written. */
  color: string;
  widthPx: number;
  /** Below 1 the line blends; at 1 it replaces what is under it, so overlapping segment caps cannot bead. */
  opacity: number;
  renderOrder: number;
  /** Hidden behind terrain when true (roads, areas); drawn over everything when false. */
  depthTest: boolean;
  /** Colour each segment's ends from `colors`, multiplied by `color`. */
  vertexColors?: boolean;
}

export function wideLines(capacity: number, style: WideLineStyle): WideLines {
  const positions = new Float32Array(Math.max(1, capacity) * 6);
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(positions);
  const colors = style.vertexColors ? new Float32Array(positions.length) : null;
  if (colors) geometry.setColors(colors);
  const material = new LineMaterial({
    color: style.color,
    linewidth: style.widthPx,
    vertexColors: style.vertexColors ?? false,
    // Every line layer draws in the transparent pass, even at opacity 1, so renderOrder alone
    // orders them: an opaque material would draw before every transparent one.
    transparent: true,
    opacity: style.opacity,
    depthTest: style.depthTest,
    depthWrite: false,
    // Pulled toward the camera in depth, so a line draped on the terrain never sinks into the
    // coarser rendered mesh.
    polygonOffset: style.depthTest,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -16,
  });
  const line = new LineSegments2(geometry, material);
  line.frustumCulled = false;
  line.renderOrder = style.renderOrder;
  geometry.instanceCount = 0;
  return { line, geometry, material, positions, colors, capacity };
}

/** Lines that never change: `segments` (six floats each) copied in and uploaded once. */
export function staticWideLines(segments: Float32Array, style: WideLineStyle): WideLines {
  const w = wideLines(segments.length / 6, style);
  w.positions.set(segments);
  uploadWideLines(w);
  w.geometry.instanceCount = w.capacity;
  return w;
}

/** Send `positions` (and `colors`) to the GPU at the next render. Call it after rewriting them, and only then. */
export function uploadWideLines(w: WideLines): void {
  (w.geometry.getAttribute('instanceStart') as InterleavedBufferAttribute).data.needsUpdate = true;
  if (w.colors) (w.geometry.getAttribute('instanceColorStart') as InterleavedBufferAttribute).data.needsUpdate = true;
}

/** Draw the first `count` segments on a canvas `width × height` px. Every frame; uploads nothing. */
export function showWideLines(w: WideLines, count: number, width: number, height: number): void {
  w.geometry.instanceCount = Math.min(count, w.capacity);
  w.material.resolution.set(width, height);
}

export function disposeWideLines(w: WideLines): void {
  w.geometry.dispose();
  w.material.dispose();
}
