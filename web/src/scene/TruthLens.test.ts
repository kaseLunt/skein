import { readFileSync } from 'node:fs';
import type { InterleavedBufferAttribute } from 'three';
import { describe, expect, test } from 'vitest';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import { LAYER_DEFAULTS } from '../ui/layers';
import { newFocus, updateFocus } from './focus';
import { type FrameCache, MAX_DRONES, newFrameCache } from './frameCache';
import { FOOTPRINT_OUTLINE_ALPHA, FOOTPRINT_STYLES } from './Footprint';
import { LINE_PX } from './lineWidths';
import { DIM, premixed } from './palette';
import { sceneStats } from './sceneStats';
import { LIFT_M } from './Tracks';
import { ERROR_LINE_STYLE, SELECTED_ERROR_LINE_STYLE, disposeErrorLineLayers, drawErrorLines, droneErrorLinesInto, errorLineLayers, errorLinesInto } from './TruthLens';
import type { WideLines } from './wideLines';

describe('the Truth lens error lines (spec §7.3)', () => {
  test('join each vehicle to the track the evaluator pairs it with, none for a vehicle no track holds', () => {
    const c = newFrameCache();
    c.trackCount = 2;
    for (let i = 0; i < 2; i++) {
      const o = i * TRACK_STRIDE;
      c.tracks[o + TRACK.origin] = 3;
      c.tracks[o + TRACK.seq] = i + 1;
      c.tracks[o + TRACK.e] = 1000 * (i + 1);
      c.tracks[o + TRACK.n] = 500;
      c.tracks[o + TRACK.u] = 40;
    }
    // Vehicle 0 is held by 3.2, vehicle 1 by none, vehicle 2 by a track the picture no longer has.
    c.vehicleCount = 3;
    c.vehicles.set([2010, 480, 42, 0, 3, 2, 50, 50, 10, 0, -1, -1, 70, 70, 10, 0, 9, 9]);
    const full = new Float32Array(3 * 6);
    const dim = new Float32Array(3 * 6);
    const counts = { full: 0, dim: 0 };
    const f = newFocus();
    updateFocus(f, null, c.links);
    errorLinesInto(full, dim, counts, c, f);
    expect(counts).toEqual({ full: 1, dim: 0 });
    expect(Array.from(full.subarray(0, 6))).toEqual([2010, 42 + LIFT_M, -480, 2000, 40 + LIFT_M, -500]);

    // A selected track that does not hold the vehicle: its line is dimmed with the rest.
    updateFocus(f, { kind: 'track', origin: 3, seq: 1 }, c.links);
    errorLinesInto(full, dim, counts, c, f);
    expect(counts).toEqual({ full: 0, dim: 1 });
  });

  test('draw nothing where the display frame holds no vehicles: every lens but Truth', () => {
    const c = newFrameCache();
    const counts = { full: 0, dim: 0 };
    errorLinesInto(new Float32Array(6), new Float32Array(6), counts, c, newFocus());
    expect(counts).toEqual({ full: 0, dim: 0 });
  });
});

/**
 * The display frame of the drone ghosts' case (U1): drones 1–3 true at (10, 0), (500, 500), (900, 0), 400 m up; the
 * station holds 1 heard at (12, 0) and 2 silent at (300, 300), 380 m up (its last heartbeat's height, not its true one);
 * 3 never heard. Truth's, holding the drone layer.
 */
function silentDroneFrame(): FrameCache {
  const c = newFrameCache();
  c.drones.set([10, 0, 400, 0, 0, 3, 500, 500, 400, 0, 0, 3, 900, 0, 400, 0, 0, 2]);
  c.droneCount = 3;
  c.fleet.set([1, 12, 0, 400, 0.2, 2, 300, 300, 380, 42]);
  c.fleetCount = 2;
  c.contact.set([1, 0, 3, -1, -1, 1, 0, 0, 2, 1, 3, -1, -1, 1, 2, 0]);
  c.contactCount = 2;
  return c;
}

describe("Truth's drone error lines (U1)", () => {
  test("Truth joins each silent drone's held symbol to its true position; a heard or never-heard drone has no line (U1)", () => {
    const c = newFrameCache();
    // Drones 1–3 true at (10, 0), (500, 500), (900, 0); the station holds 1 heard at (12, 0) and 2 silent at (300, 300); 3 never heard.
    c.drones.set([10, 0, 400, 0, 0, 3, 500, 500, 400, 0, 0, 3, 900, 0, 400, 0, 0, 2]);
    c.droneCount = 3;
    c.fleet.set([1, 12, 0, 400, 0.2, 2, 300, 300, 400, 42]);
    c.fleetCount = 2;
    c.contact.set([1, 0, 3, -1, -1, 1, 0, 0, 2, 1, 3, -1, -1, 1, 2, 0]);
    c.contactCount = 2;
    const full = new Float32Array(60);
    const n = droneErrorLinesInto(full, new Float32Array(60), new Float32Array(6), { full: 0, dim: 0, selected: 0 }, c, newFocus());
    expect(n.full).toBe(1);
    expect([...full.subarray(0, 6)]).toEqual([500, 400, -500, 300, 400, -300]);
  });

  test("split by the selection as the vehicles' are: full while it relates to the drone, else dimmed, and the selected drone's own in the selection's set; none where the frame holds no drone layer (Picture)", () => {
    const c = silentDroneFrame();
    const [full, dim, selected] = [new Float32Array(60), new Float32Array(60), new Float32Array(6)];
    const counts = { full: 0, dim: 0, selected: 0 };
    const f = newFocus();
    // Nothing selected: full, and the selection's set empty.
    expect(droneErrorLinesInto(full, dim, selected, counts, c, f)).toEqual({ full: 1, dim: 0, selected: 0 });
    // Drone 2 selected: its own line in the selection's set and nowhere else (design batch Q16).
    updateFocus(f, { kind: 'drone', id: 2 }, c.links);
    expect(droneErrorLinesInto(full, dim, selected, counts, c, f)).toEqual({ full: 0, dim: 0, selected: 1 });
    expect([...selected.subarray(0, 6)]).toEqual([500, 400, -500, 300, 380, -300]);
    updateFocus(f, { kind: 'drone', id: 1 }, c.links);
    expect(droneErrorLinesInto(full, dim, selected, counts, c, f)).toEqual({ full: 0, dim: 1, selected: 0 });
    expect([...dim.subarray(0, 6)]).toEqual([500, 400, -500, 300, 380, -300]);
    // Picture and View as keep no drone layer (`displayFrame`): the same rows, no line.
    c.droneCount = 0;
    expect(droneErrorLinesInto(full, dim, selected, counts, c, newFocus())).toEqual({ full: 0, dim: 0, selected: 0 });
  });

  test("the true end is the drone's own, by its id, never by its fleet row; the held end at the held row's height (U1)", () => {
    const c = silentDroneFrame();
    // Drone 1's rows dropped: silent drone 2 sits in fleet and CONTACT row 0.
    c.fleet.set([2, 300, 300, 380, 42]);
    c.contact.set([2, 1, 3, -1, -1, 1, 2, 0]);
    c.fleetCount = c.contactCount = 1;
    const full = new Float32Array(60);
    expect(droneErrorLinesInto(full, new Float32Array(60), new Float32Array(6), { full: 0, dim: 0, selected: 0 }, c, newFocus())).toEqual({ full: 1, dim: 0, selected: 0 });
    expect([...full.subarray(0, 6)]).toEqual([500, 400, -500, 300, 380, -300]);
  });

  test("the frame step draws the vehicles' and the drones' error lines, full and dimmed, while the Layers toggle is on, and counts every set drawn; off, none is computed or drawn (C13)", () => {
    const res = errorLineLayers();
    const c = silentDroneFrame();
    // And one vehicle held by track 3.1 (the vehicles' case above): one line of each kind.
    c.trackCount = 1;
    [c.tracks[TRACK.origin], c.tracks[TRACK.seq], c.tracks[TRACK.e]] = [3, 1, 1000];
    c.vehicleCount = 1;
    c.vehicles.set([2010, 480, 42, 0, 3, 1]);
    const f = newFocus();
    const on = { layers: LAYER_DEFAULTS };
    const off = { layers: { ...LAYER_DEFAULTS, errorLines: false } };
    const sets = [res.full, res.dim, res.droneFull, res.droneDim, res.droneSelected];
    const drawn = () => sets.map((w) => w.geometry.instanceCount);
    // What each set sends the GPU (Task 12b review m-4): its positions' buffer, its version (one more per upload) and the
    // floats it sends, six a line; a set with none sends nothing.
    const sent = (w: WideLines) => (w.geometry.getAttribute('instanceStart') as InterleavedBufferAttribute).data;
    const versions = () => sets.map((w) => sent(w).version);
    const at = versions();
    const uploads = () => versions().map((v, k) => v - at[k]);
    drawErrorLines(res, c, f, on, 800, 600);
    expect([...drawn(), sceneStats.errorLineSegments]).toEqual([1, 0, 1, 0, 0, 2]);
    expect([...res.droneFull.positions.subarray(0, 6)]).toEqual([500, 400, -500, 300, 380, -300]);
    expect(uploads()).toEqual([1, 0, 1, 0, 0]);
    expect([sent(res.full).updateRanges, sent(res.droneFull).updateRanges]).toEqual([[{ start: 0, count: 6 }], [{ start: 0, count: 6 }]]);
    // A track selected that holds neither: both lines dimmed, still drawn and counted.
    updateFocus(f, { kind: 'track', origin: 9, seq: 9 }, c.links);
    drawErrorLines(res, c, f, on, 800, 600);
    expect([...drawn(), sceneStats.errorLineSegments]).toEqual([0, 1, 0, 1, 0, 2]);
    expect(uploads()).toEqual([1, 1, 1, 1, 0]);
    // Silent drone 2 selected: its line in the selection's set, drawn, sent and counted; the vehicle's, unrelated, dimmed.
    updateFocus(f, { kind: 'drone', id: 2 }, c.links);
    drawErrorLines(res, c, f, on, 800, 600);
    expect([...drawn(), sceneStats.errorLineSegments]).toEqual([0, 1, 0, 0, 1, 2]);
    expect([...res.droneSelected.positions.subarray(0, 6)]).toEqual([500, 400, -500, 300, 380, -300]);
    expect(uploads()).toEqual([1, 2, 1, 1, 1]);
    expect(sent(res.droneSelected).updateRanges).toEqual([{ start: 0, count: 6 }]);
    // Off: every set draws nothing, and the count says so; nothing is written for a layer no one sees.
    res.droneDim.positions.fill(-1);
    res.droneSelected.positions.fill(-1);
    drawErrorLines(res, c, f, off, 800, 600);
    expect([...drawn(), sceneStats.errorLineSegments]).toEqual([0, 0, 0, 0, 0, 0]);
    expect([res.droneDim.positions[0], res.droneSelected.positions[0]]).toEqual([-1, -1]);
    // On again: drawn again.
    updateFocus(f, { kind: 'track', origin: 9, seq: 9 }, c.links);
    drawErrorLines(res, c, f, on, 800, 600);
    expect([...drawn(), sceneStats.errorLineSegments]).toEqual([0, 1, 0, 1, 0, 2]);
  });

  test('the five sets are disposed together: their geometries and materials free their GPU buffers on unmount', () => {
    const res = errorLineLayers();
    const freed: string[] = [];
    for (const [name, w] of [['full', res.full], ['dim', res.dim], ['drone full', res.droneFull], ['drone dim', res.droneDim], ['drone selected', res.droneSelected]] as const) {
      w.geometry.addEventListener('dispose', () => freed.push(`${name} geometry`));
      w.material.addEventListener('dispose', () => freed.push(`${name} material`));
    }
    disposeErrorLineLayers(res);
    expect(freed).toHaveLength(10);
    expect(freed.slice(-2)).toEqual(['drone selected geometry', 'drone selected material']);
  });

  test("the selected drone's error line is drawn in the footprint outline's ink, opaque, at an error line's width and order: the selection's own geometry (design batch Q16)", () => {
    expect(SELECTED_ERROR_LINE_STYLE).toEqual({ ...ERROR_LINE_STYLE, color: premixed('selection', FOOTPRINT_OUTLINE_ALPHA, 'terrainLit'), opacity: 1 });
    expect([SELECTED_ERROR_LINE_STYLE.color, SELECTED_ERROR_LINE_STYLE.widthPx]).toEqual([FOOTPRINT_STYLES.outline.color, LINE_PX.errorLine]);
    const res = errorLineLayers();
    expect([res.droneSelected.capacity, res.droneSelected.material.opacity, `#${res.droneSelected.material.color.getHexString()}`]).toEqual([1, 1, FOOTPRINT_STYLES.outline.color]);
    disposeErrorLineLayers(res);
  });

  test("the drone sets hold a line for every drone, the dimmed one in the vehicles' dimmed style; every set is mounted, so the count reads only what is drawn", () => {
    const res = errorLineLayers();
    expect([res.droneFull.positions.length, res.droneDim.positions.length, res.droneFull.capacity, res.droneDim.capacity]).toEqual([MAX_DRONES * 6, MAX_DRONES * 6, MAX_DRONES, MAX_DRONES]);
    expect([res.droneFull.material.opacity, res.droneDim.material.opacity]).toEqual([res.full.material.opacity, res.dim.material.opacity]);
    expect([res.full.material.opacity, res.dim.material.opacity]).toEqual([ERROR_LINE_STYLE.opacity, ERROR_LINE_STYLE.opacity * DIM]);
    // `errorLineSegments` sums every set's drawn count, so each set's line is written as a `<primitive>` in the component.
    const source = readFileSync(new URL('./TruthLens.tsx', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const sets = Object.entries(res).flatMap(([key, v]) => ('line' in v ? [key] : []));
    expect(sets.sort()).toEqual(['dim', 'droneDim', 'droneFull', 'droneSelected', 'full']);
    for (const key of sets) expect(source, key).toContain(`<primitive object={res.${key}.line} />`);
    disposeErrorLineLayers(res);
  });
});
