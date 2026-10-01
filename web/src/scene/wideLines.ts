import type { Camera, InterleavedBuffer, InterleavedBufferAttribute, OrthographicCamera } from 'three';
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
  /** The update range `uploadWideLines` gives each buffer, one object each, reused every upload. */
  ranges: { positions: UpdateRange; colors: UpdateRange };
}

interface UpdateRange {
  start: number;
  count: number;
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
  /**
   * Dashed: `on` px drawn and `gap` px left out, along the whole line (static lines only, whose
   * distances `staticWideLines` measures once), at the scale `scaleDashes` gives each frame. Dashes
   * discard their round caps, and the line keeps its opacity.
   */
  dash?: { on: number; gap: number };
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
    dashed: style.dash !== undefined,
    dashSize: style.dash?.on ?? 1,
    gapSize: style.dash?.gap ?? 1,
  });
  const line = new LineSegments2(geometry, material);
  line.frustumCulled = false;
  line.renderOrder = style.renderOrder;
  geometry.instanceCount = 0;
  return { line, geometry, material, positions, colors, capacity, ranges: { positions: { start: 0, count: 0 }, colors: { start: 0, count: 0 } } };
}

/**
 * Lines that never change: `segments` (six floats each) copied in and uploaded once. A dashed
 * style's distances run on from segment to segment, so a line joined from short pieces is dashed
 * as one.
 */
export function staticWideLines(segments: Float32Array, style: WideLineStyle): WideLines {
  const w = wideLines(segments.length / 6, style);
  w.positions.set(segments);
  uploadWideLines(w);
  w.geometry.instanceCount = w.capacity;
  if (style.dash) w.line.computeLineDistances();
  return w;
}

/**
 * Keep a dashed line's dashes their size in px at `mpp` metres per px (the view's scale): the dash
 * lengths are in px, the line's distances in metres. Every frame; allocates nothing.
 */
export function scaleDashes(w: WideLines, mpp: number): void {
  w.material.dashScale = 1 / mpp;
}

/**
 * Send `positions` (and `colors`) to the GPU at the next render: the first `count` segments, or
 * all of them without a count. Call it after rewriting them, and only then. A dynamic layer passes
 * the segments it wrote, so the upload follows what is drawn rather than the capacity; with none,
 * nothing is sent (a zero-length range would make WebGL2 send the whole array).
 */
export function uploadWideLines(w: WideLines, count?: number): void {
  const floats = count === undefined ? -1 : Math.max(0, Math.min(count, w.capacity)) * 6;
  if (floats === 0) return;
  send((w.geometry.getAttribute('instanceStart') as InterleavedBufferAttribute).data, w.ranges.positions, floats);
  if (w.colors) send((w.geometry.getAttribute('instanceColorStart') as InterleavedBufferAttribute).data, w.ranges.colors, floats);
}

/** Flag `data` for upload: its first `floats` values through `range`, or all of it when `floats` is negative. */
function send(data: InterleavedBuffer, range: UpdateRange, floats: number): void {
  data.clearUpdateRanges();
  if (floats > 0) {
    range.count = floats;
    // The same range object every time: `addUpdateRange` would allocate one per call. The
    // renderer uploads the ranges listed here and clears the list.
    data.updateRanges.push(range);
  }
  data.needsUpdate = true;
}

/** Draw the first `count` segments on a canvas `width × height` px. Every frame; uploads nothing. */
export function showWideLines(w: WideLines, count: number, width: number, height: number): void {
  w.geometry.instanceCount = Math.min(count, w.capacity);
  w.material.resolution.set(width, height);
}

/**
 * A line lying on the ground (the exercise boundary; roads and areas may follow, M1.5d), drawn as `camera` needs it
 * (CD7). In the map, seen straight down, nothing stands between the camera and the line but the ground itself where a
 * draped piece dips under it, so a depth test could only take pixels away: the line draws in paint order over the
 * terrain, its full width at any zoom (spec §9 rule 9). In 3D nearer ground hides it, as it would a line on the ground,
 * and `polygonOffset` pulls it off the mesh it lies on. Keyed on the camera that draws, not on the view's mode, so a
 * switch between them follows the camera. Every frame, and cheap: three reads both flags at every draw
 * (`WebGLState.setMaterial`), and neither is in the program's key, so a flip compiles nothing; allocates nothing.
 */
export function followView(w: WideLines, camera: Camera): void {
  const depth = (camera as OrthographicCamera).isOrthographicCamera !== true;
  w.material.depthTest = depth;
  w.material.polygonOffset = depth;
}

export function disposeWideLines(w: WideLines): void {
  w.geometry.dispose();
  w.material.dispose();
}
