import * as THREE from 'three';
import type { InterleavedBufferAttribute } from 'three';
import { describe, expect, test } from 'vitest';
import { PENDING_DASH_PX, areaStyle } from './Areas';
import { BOUNDARY_STYLE } from './Boundary';
import { LINK_STYLES } from './Links';
import { ROAD_STYLE } from './Roads';
import { STALK_STYLE } from './Stalks';
import { SYMBOL_RENDER_ORDER } from './Symbols';
import { TRACK_STYLES } from './Tracks';
import { TRAIL_STYLE } from './Trails';
import { RING_RENDER_ORDER } from './contextRing';
import { GRID_STYLE } from './grid';
import { LINE_PX } from './lineWidths';
import { COLORS, MASK_INK } from './palette';
import { contextMaterial, terrainMaterial } from './terrainMaterial';
import { type WideLines, followView, scaleDashes, segmentDistancesInto, showWideLines, staticWideLines, uploadWideLines, wideLines } from './wideLines';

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

  test('uploading a count sends only those segments, as one update range reused every frame', () => {
    const w = wideLines(4, { ...style, color: MASK_INK, vertexColors: true });
    const colors = (w.geometry.getAttribute('instanceColorStart') as InterleavedBufferAttribute).data;
    const [positionVersion, colorVersion] = [instances(w).version, colors.version];
    uploadWideLines(w, 2);
    expect(instances(w).updateRanges).toEqual([{ start: 0, count: 12 }]);
    expect(colors.updateRanges).toEqual([{ start: 0, count: 12 }]);
    expect([instances(w).version, colors.version]).toEqual([positionVersion + 1, colorVersion + 1]);
    // Another upload before the render replaces the range, with the same object (the frame loop
    // allocates nothing), and the count is capped at the capacity.
    const range = instances(w).updateRanges[0];
    uploadWideLines(w, 9);
    expect(instances(w).updateRanges).toEqual([{ start: 0, count: 24 }]);
    expect(instances(w).updateRanges[0]).toBe(range);
    // Nothing to draw, nothing to send: a zero-length range would make WebGL2 send the whole array.
    uploadWideLines(w, 0);
    expect(instances(w).version).toBe(positionVersion + 2);
    // Without a count, the whole buffer.
    uploadWideLines(w);
    expect(instances(w).updateRanges).toEqual([]);
    expect(colors.updateRanges).toEqual([]);
    expect(instances(w).version).toBe(positionVersion + 3);
  });

  test('a vertex-coloured layer keeps its colours in place and uploads them with its positions', () => {
    const w = wideLines(2, { ...style, color: MASK_INK, vertexColors: true });
    const colors = (w.geometry.getAttribute('instanceColorStart') as InterleavedBufferAttribute).data;
    expect(colors.array).toBe(w.colors);
    expect(w.material.vertexColors).toBe(true);
    // The mask ink multiplies the per-vertex colours by one: they draw as written.
    expect(w.material.color.toArray()).toEqual([1, 1, 1]);
    const positionVersion = instances(w).version;
    const colorVersion = colors.version;
    showWideLines(w, 2, 800, 600);
    expect(colors.version).toBe(colorVersion);
    w.colors![0] = 0.5;
    uploadWideLines(w);
    expect([instances(w).version, colors.version]).toEqual([positionVersion + 1, colorVersion + 1]);
    // A single-colour layer has no colour buffer.
    expect(wideLines(1, style).colors).toBeNull();
  });

  test('a pending area is dashed in screen pixels, in the colour, width and order of the area it will be, at opacity 1', () => {
    // Two pieces of an outline, 30 m and 40 m long.
    const segs = new Float32Array([0, 0, 0, 30, 0, 0, 30, 0, 0, 30, 0, -40]);
    for (const priority of [1, 2]) {
      const solid = staticWideLines(segs, areaStyle(priority));
      const dashed = staticWideLines(segs, areaStyle(priority, true));
      expect([solid.material.dashed, dashed.material.dashed]).toEqual([false, true]);
      // Joined from short pieces it stays opaque, so overlapping caps cannot bead; its colour is premixed.
      expect(dashed.material.opacity).toBe(1);
      expect(dashed.material.color.getHex()).toBe(solid.material.color.getHex());
      expect(dashed.material.linewidth).toBe(solid.material.linewidth);
      expect(dashed.line.renderOrder).toBe(solid.line.renderOrder);
      expect([dashed.material.dashSize, dashed.material.gapSize]).toEqual([PENDING_DASH_PX.on, PENDING_DASH_PX.gap]);
      // The distance along the outline runs on from piece to piece, so the dashes do too.
      const d = (dashed.geometry.getAttribute('instanceDistanceStart') as InterleavedBufferAttribute).data;
      expect(Array.from(d.array)).toEqual([0, 30, 30, 70]);
      // Metres to pixels at the scale shown: the dashes keep their length on screen at any zoom.
      scaleDashes(dashed, 12.5);
      expect(dashed.material.dashScale).toBe(1 / 12.5);
    }
  });

  test('a dynamic dashed layer measures its distances in place at each build: run on along joined segments from the older end of each run, afresh where one does not join, sent as its segments are (ruling 4; Task 12 review I-1)', () => {
    const w = wideLines(4, { ...style, color: MASK_INK, vertexColors: true, dash: { on: 1.5, gap: 3 }, dynamicDash: true });
    const start = w.geometry.getAttribute('instanceDistanceStart') as InterleavedBufferAttribute;
    const end = w.geometry.getAttribute('instanceDistanceEnd') as InterleavedBufferAttribute;
    // One buffer, made once, in place: its start and end distances interleaved, two a segment.
    expect([start.data === end.data, start.data.array === w.distances, start.offset, end.offset, start.data.stride]).toEqual([true, true, 0, 1, 2]);
    expect(start.data.usage).toBe(THREE.DynamicDrawUsage);
    // Two joined pieces, 3 m and 4 m (a tail's seconds, newer end first), then one 5 m long that starts elsewhere (another
    // track's tail). Each run is measured from its older end, which stays put on the ground: 0 there, 7 at the newest end.
    w.positions.set([0, 0, 0, 3, 0, 0, 3, 0, 0, 3, 0, -4, 10, 0, 0, 10, 0, -5]);
    const version = start.data.version;
    segmentDistancesInto(w, 3);
    expect(Array.from(w.distances!.subarray(0, 6))).toEqual([7, 4, 4, 0, 5, 0]);
    expect(start.data.updateRanges).toEqual([{ start: 0, count: 6 }]);
    expect(start.data.version).toBe(version + 1);
    // The newest end moves on 1 m (a playing track): only its own piece grows; the older piece's distances, so its dots,
    // stay where they were (spec §9 rule 8: nothing moves but what moves).
    w.positions[0] = -1;
    segmentDistancesInto(w, 3);
    expect(Array.from(w.distances!.subarray(0, 6))).toEqual([8, 4, 4, 0, 5, 0]);
    // Capped at the capacity, through the same range object (a frame loop allocates nothing).
    const range = start.data.updateRanges[0];
    segmentDistancesInto(w, 9);
    expect(start.data.updateRanges).toEqual([{ start: 0, count: 8 }]);
    expect(start.data.updateRanges[0]).toBe(range);
    // None drawn, none sent (a zero-length range would make WebGL2 send the whole array).
    segmentDistancesInto(w, 0);
    expect(start.data.version).toBe(version + 3);
    // A static dashed line measures its own once (`staticWideLines`), and a solid one has none: both keep no buffer here.
    expect([wideLines(1, { ...style, dash: { on: 8, gap: 6 } }).distances, wideLines(1, style).distances, wideLines(1, { ...style, dynamicDash: true }).distances]).toEqual([null, null, null]);
  });

  test('every line layer draws in the transparent pass, where renderOrder alone puts road < area < trail < stalk < link < ellipse < leader < symbol', () => {
    // An opaque material would draw in three's opaque pass, before every transparent object
    // whatever its renderOrder: the 0.7 roads would then blend over the area outlines.
    const [road, p1, p2, trail, stalk, custody, handover, outline, leader] = [
      ROAD_STYLE,
      areaStyle(1),
      areaStyle(2),
      TRAIL_STYLE,
      STALK_STYLE,
      LINK_STYLES.custody,
      LINK_STYLES.handover,
      TRACK_STYLES.outline,
      TRACK_STYLES.leader,
    ].map((s) => wideLines(1, s));
    for (const w of [road, p1, p2, trail, stalk, custody, handover, outline, leader]) expect(w.material.transparent).toBe(true);
    // Outlines joined from short pieces draw at opacity 1: the line replaces what is under it, so
    // overlapping caps still cannot bead. A trail too: its fade is mixed into its colours.
    expect([p1.material.opacity, p2.material.opacity, outline.material.opacity, trail.material.opacity]).toEqual([1, 1, 1, 1]);
    expect(p1.line.renderOrder).toBe(p2.line.renderOrder);
    expect(custody.line.renderOrder).toBe(handover.line.renderOrder);
    // A trail under the footprint (6, 7), the stalks, the links and the ellipses, over the areas (L15).
    const order = [road, p1, trail, stalk, custody, outline, leader].map((w) => w.line.renderOrder);
    order.push(SYMBOL_RENDER_ORDER);
    for (let i = 1; i < order.length; i++) expect(order[i], `layer ${i}`).toBeGreaterThan(order[i - 1]);
    // The exercise boundary draws with the roads: after the opaque terrain, before the areas and all above them.
    const boundary = wideLines(1, BOUNDARY_STYLE);
    expect([boundary.material.transparent, boundary.line.renderOrder]).toEqual([true, road.line.renderOrder]);
    expect(boundary.line.renderOrder).toBeLessThan(p1.line.renderOrder);
    // The context ring draws first in that pass, after the opaque tile's own pass: under the roads, and under the boundary
    // over its seam and ticks (CD7).
    const ring = contextMaterial(new THREE.DataTexture(), { e0: 0, n0: 0, e1: 1, n1: 1 }, { origin_e: 0, origin_n: 0, cols: 1, rows: 1, cell_m: 40 });
    expect([ring.transparent, terrainMaterial().transparent]).toEqual([true, false]);
    expect([RING_RENDER_ORDER < road.line.renderOrder, RING_RENDER_ORDER < BOUNDARY_STYLE.renderOrder]).toEqual([true, true]);
    // The MGRS grid (D3) draws over the ring and under the roads and the boundary, which outrank it in contrast: drawn with
    // them, made later, it would cap the boundary's line at every one of its ends, and cut every road it crosses.
    const grid = wideLines(1, GRID_STYLE);
    expect([grid.material.transparent, RING_RENDER_ORDER < grid.line.renderOrder, grid.line.renderOrder < road.line.renderOrder, grid.line.renderOrder < boundary.line.renderOrder]).toEqual([true, true, true, true]);
  });

  test('a line on the ground follows the camera that draws: in the map in paint order, in 3D depth-tested (CD7)', () => {
    const w = wideLines(1, BOUNDARY_STYLE);
    const version = w.material.version;
    const [map, view3d] = [new THREE.OrthographicCamera(), new THREE.PerspectiveCamera()];
    const flags = () => [w.material.depthTest, w.material.polygonOffset];
    // Seen straight down nothing stands between the camera and the line, so a depth test could only take pixels away.
    followView(w, map);
    expect(flags()).toEqual([false, false]);
    // In 3D nearer ground hides it, as it would a line on the ground, and it is pulled forward off the mesh it lies on.
    followView(w, view3d);
    expect(flags()).toEqual([true, true]);
    followView(w, map);
    expect(flags()).toEqual([false, false]);
    // Render state three reads at every draw (`WebGLState.setMaterial`): no new program, so nothing to compile.
    expect(w.material.version).toBe(version);
  });
});
