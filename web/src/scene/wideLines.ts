import { type Camera, DynamicDrawUsage, type InterleavedBuffer, InstancedInterleavedBuffer, InterleavedBufferAttribute, type OrthographicCamera } from 'three';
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
  /**
   * A dynamic dashed layer's line distances (`dynamicDash`), two a segment (its start and end, m, each run of joined
   * segments measured from its older end), written in place by `segmentDistancesInto`; null for any other layer (a static
   * dashed line measures its own once).
   */
  distances: Float32Array | null;
  capacity: number;
  /** The update range `uploadWideLines` (or `segmentDistancesInto`) gives each buffer, one object each, reused every upload. */
  ranges: { positions: UpdateRange; colors: UpdateRange; distances: UpdateRange };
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
  /**
   * Hidden behind terrain when true; drawn over everything when false. A line lying on the ground (the boundary, roads,
   * areas, the grid) is made true and then follows the camera every frame (`followView`): depth-tested in 3D only.
   */
  depthTest: boolean;
  /** Colour each segment's ends from `colors`, multiplied by `color`. */
  vertexColors?: boolean;
  /**
   * Dashed: `on` px drawn and `gap` px left out, along the whole line (a static line, whose
   * distances `staticWideLines` measures once, or a `dynamicDash` layer), at the scale `scaleDashes`
   * gives each frame. Dashes discard their round caps, and the line keeps its opacity.
   */
  dash?: { on: number; gap: number };
  /**
   * A dashed layer rewritten every frame (the dead-reckoning tail): its distances are written per
   * segment by `segmentDistancesInto` into a buffer made once, run on along each chain of joined
   * segments from the chain's older end, and afresh where one does not join. Without `dash`, nothing.
   */
  dynamicDash?: boolean;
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
  let distances: Float32Array | null = null;
  if (style.dash && style.dynamicDash) {
    // The attributes `computeLineDistances` would make, over a buffer kept: it allocates a new one on every call.
    distances = new Float32Array(Math.max(1, capacity) * 2);
    const buffer = new InstancedInterleavedBuffer(distances, 2, 1);
    buffer.setUsage(DynamicDrawUsage);
    geometry.setAttribute('instanceDistanceStart', new InterleavedBufferAttribute(buffer, 1, 0));
    geometry.setAttribute('instanceDistanceEnd', new InterleavedBufferAttribute(buffer, 1, 1));
  }
  const line = new LineSegments2(geometry, material);
  line.frustumCulled = false;
  line.renderOrder = style.renderOrder;
  geometry.instanceCount = 0;
  const ranges = { positions: { start: 0, count: 0 }, colors: { start: 0, count: 0 }, distances: { start: 0, count: 0 } };
  return { line, geometry, material, positions, colors, distances, capacity, ranges };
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
 * A dynamic dashed layer's line distances (the dead-reckoning tail), m, for its first `count` segments, written into the
 * buffer `wideLines` made once (`computeLineDistances` would allocate on every call), and flagged to be sent as
 * `uploadWideLines` sends the segments. Segments run newer end first; a run of them, each starting exactly where the one
 * before ends (a track's tail, sample to sample), is measured as one line from its OLDER end, 0 there, so its dots keep
 * their spacing along the whole tail and their places on the ground: while a track coasts, its tail's older end (the first
 * sample since its last measurement) stays put and only the newest segment, at the moving symbol, grows (spec §9 rule 8;
 * Task 12 review I-1: measured from the symbol, every dot slid along the tail as the track moved). A segment that starts
 * elsewhere (another track's tail, or past a merge's break) begins another run. The shader takes the distance's remainder,
 * so it falling along a segment draws the same. Call after rewriting the segments; allocates nothing.
 */
export function segmentDistancesInto(w: WideLines, count: number): void {
  const d = w.distances;
  const n = Math.max(0, Math.min(count, w.capacity));
  if (d === null || n === 0) return;
  const p = w.positions;
  // Each run [from, k) ends where segment k does not start at segment k − 1's older end, or at the last segment.
  let from = 0;
  for (let k = 1; k <= n; k++) {
    const o = k * 6;
    if (k < n && p[o] === p[o - 3] && p[o + 1] === p[o - 2] && p[o + 2] === p[o - 1]) continue;
    let along = 0;
    for (let j = k - 1; j >= from; j--) {
      const q = j * 6;
      const dx = p[q + 3] - p[q];
      const dy = p[q + 4] - p[q + 1];
      const dz = p[q + 5] - p[q + 2];
      d[j * 2 + 1] = along;
      along += Math.sqrt(dx * dx + dy * dy + dz * dz);
      d[j * 2] = along;
    }
    from = k;
  }
  send((w.geometry.getAttribute('instanceDistanceStart') as InterleavedBufferAttribute).data, w.ranges.distances, n * 2);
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
 * A line lying on the ground (the exercise boundary, the roads, the area outlines and the MGRS grid), drawn as `camera`
 * needs it (CD7). In the map, seen straight down, nothing stands between the camera and the line but the ground itself
 * where a draped piece dips under it, so a depth test could only take pixels away: the line draws in paint order over the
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
