import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import type { InterleavedBufferAttribute } from 'three';
import { describe, expect, test } from 'vitest';
import { TRACK, TRACK_STRIDE, TRAIL_SAMPLES, TRAIL_STRIDE, type TrailLayer } from '../transport/frame';
import type { SimEvent, TerrainHeader } from '../transport/types';
import { newFocus, updateFocus } from './focus';
import { type FrameCache, MAX_TRACKS, newFrameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { DIM, MASK_INK, dimInto, trackColorInto } from './palette';
import { sceneStats } from './sceneStats';
import { LIFT_M } from './Tracks';
import {
  DR_STYLE,
  TRAIL_STYLE,
  type TrailRows,
  deadReckonedBuffers,
  drawTrails,
  indexTrails,
  mixSlot,
  newTrailInputs,
  newTrailRows,
  trailBuffers,
  trailLayers,
  trailsDue,
  trailsInto,
} from './Trails';
import { trailAlpha } from './trailMath';
import { wideLines } from './wideLines';

const flat = () => 0;

/** The layer's buffers as it allocates them: its wide lines at the most tracks drawn, each with its whole 60 s. */
const buffers = () => trailBuffers(wideLines(MAX_TRACKS * TRAIL_SAMPLES, TRAIL_STYLE));

/** A display frame at tick 104 in Picture: track 3.1 (T007) at (5, 50), 12 s since measured; track 3.2 (T009), fresh. */
function frame(): FrameCache {
  const c = newFrameCache();
  c.lens = 'picture';
  c.tick = 104;
  c.trackCount = 2;
  const rows: [number, number, number, number, number, number][] = [
    [3, 1, 5, 50, 12, 7],
    [3, 2, 900, 900, 0, 9],
  ];
  rows.forEach(([origin, seq, e, n, age, number], i) => {
    const o = i * TRACK_STRIDE;
    c.tracks[o + TRACK.origin] = origin;
    c.tracks[o + TRACK.seq] = seq;
    c.tracks[o + TRACK.e] = e;
    c.tracks[o + TRACK.n] = n;
    c.tracks[o + TRACK.age] = age;
    c.tracks[o + TRACK.number] = number;
  });
  return c;
}

/**
 * The station's trails at tick 100, rows in another order than the tracks (rows are matched by number, never by row):
 * T009 sampled once, T007 three times (ticks 100, 90, 80), and a T011 the picture no longer holds.
 */
function layer(): TrailLayer {
  const data = new Float32Array(3 * TRAIL_STRIDE).fill(NaN);
  data.set([9, 900, 890], 0);
  data.set([7, 10, 50, 20, 50, 30, 50], TRAIL_STRIDE);
  data.set([11, 400, 400, 410, 400], 2 * TRAIL_STRIDE);
  return { tick: 100, rows: 3, data };
}

/** Vertex `v`'s colour as written, and as `want` holds it, each as the Float32 the buffer keeps. */
const vertex = (colors: Float32Array, v: number) => Array.from(colors.subarray(v * 3, v * 3 + 3));
const as32 = (c: THREE.Color) => [c.r, c.g, c.b].map(Math.fround);

/** The ink the layer must take for a track `ageS` old at opacity `alpha`: the shared track colour, dimmed over the ground. */
const ink = (ageS: number, alpha: number) => as32(dimInto(trackColorInto(new THREE.Color(), ageS), alpha));

describe('trails (TR3, F18): the station history of each track in its own ink', () => {
  test("each track's trail is drawn from its row, matched by number, from the track's own position back", () => {
    const out = buffers();
    const rows = newTrailRows();
    indexTrails(rows, layer());
    const f = newFocus();
    updateFocus(f, null, new Float32Array(0));
    // T007: the track, then samples 100, 90, 80 (three segments); T009: the track and its one sample (one).
    expect(trailsInto(out, frame(), f, rows, [], 10, flat)).toBe(4);
    expect(Array.from(out.positions.subarray(0, 6))).toEqual([5, 0, -50, 10, 0, -50]);
    expect(Array.from(out.positions.subarray(3 * 6, 4 * 6))).toEqual([900, 0, -900, 900, 0, -890]);
    // With no layer, nothing.
    expect(trailsInto(out, frame(), f, newTrailRows(), [], 10, flat)).toBe(0);
    // The layer the store keeps is indexed once, not every frame; a new one is read afresh.
    const kept = rows.layer!;
    kept.data[0] = 99;
    indexTrails(rows, kept);
    expect([rows.row.get(9), rows.row.get(99)]).toEqual([0, undefined]);
    indexTrails(rows, { ...kept });
    expect([rows.row.get(9), rows.row.get(99)]).toEqual([undefined, 0]);
  });

  test("the ink is the shared track colour (trackColorInto) at the track's age, faded by opacity alone, and dimmed under focus (OD22)", () => {
    const out = buffers();
    const rows = newTrailRows();
    indexTrails(rows, layer());
    const f = newFocus();
    updateFocus(f, null, new Float32Array(0));
    const c = frame();
    const k = trailsInto(out, c, f, rows, [], 10, flat);
    // Pinned to trackColorInto's output, not to a hex: a change to the age rule (M1.5c's two inks) reaches the trails as is.
    // At the track, opacity 1: exactly the track's colour; T007 is 12 s old, so stale, not the fresh one.
    expect(vertex(out.colors, 0)).toEqual(as32(trackColorInto(new THREE.Color(), 12)));
    expect(vertex(out.colors, 0)).not.toEqual(as32(trackColorInto(new THREE.Color(), 0)));
    for (let v = 0; v < 2 * k; v++) {
      const age = v < 6 ? 12 : 0;
      expect(vertex(out.colors, v), `vertex ${v}`).toEqual(ink(age, out.alpha[v]));
    }
    // The fade is the age at the display tick: T007's oldest sample (tick 80) is 2.4 s old at tick 104.
    expect(out.alpha[5]).toBe(Math.fround(trailAlpha(2.4)));
    // T009 selected: T007 is out of focus and dims with everything else (spec §9 rule 6); T009 keeps its strength.
    updateFocus(f, { kind: 'track', origin: 3, seq: 2 }, new Float32Array(0));
    trailsInto(out, c, f, rows, [], 10, flat);
    for (let v = 0; v < 6; v++) expect(vertex(out.colors, v), `dimmed vertex ${v}`).toEqual(ink(12, out.alpha[v] * DIM));
    for (let v = 6; v < 8; v++) expect(vertex(out.colors, v), `selected vertex ${v}`).toEqual(ink(0, out.alpha[v]));
  });

  test('tracks of one ink share its mixes in a frame, yet every vertex takes exactly its own: inks interleaved, focus split', () => {
    // Six tracks, each sampled at ticks 100, 90 and 80: fresh, 12 s, fresh, 20 s, 25 s and fresh again; T003 selected, so
    // the fresh ink comes both dimmed and not. Under the old ramp that was five pairs of ink and focus, more than the layer
    // keeps; with two inks (OD22) it is three, and none is given up (Task 8 review n-2).
    const ages = [0, 12, 0, 20, 25, 0];
    const c = newFrameCache();
    c.lens = 'picture';
    c.tick = 104;
    c.trackCount = ages.length;
    const data = new Float32Array(ages.length * TRAIL_STRIDE).fill(NaN);
    ages.forEach((age, i) => {
      const o = i * TRACK_STRIDE;
      c.tracks[o + TRACK.origin] = 1;
      c.tracks[o + TRACK.seq] = i + 1;
      c.tracks[o + TRACK.e] = 100 * i;
      c.tracks[o + TRACK.age] = age;
      c.tracks[o + TRACK.number] = i + 1;
      data.set([i + 1, 100 * i + 10, 0, 100 * i + 20, 0, 100 * i + 30, 0], i * TRAIL_STRIDE);
    });
    const rows = newTrailRows();
    indexTrails(rows, { tick: 100, rows: ages.length, data });
    const f = newFocus();
    updateFocus(f, { kind: 'track', origin: 1, seq: 3 }, new Float32Array(0));
    const out = buffers();
    // At tick 104, and at 100, where the track and its newest sample are of one age.
    for (const tick of [104, 100]) {
      c.tick = tick;
      expect(trailsInto(out, c, f, rows, [], 10, flat)).toBe(3 * ages.length);
      for (let v = 0; v < 6 * ages.length; v++) {
        const track = Math.floor(v / 6);
        expect(vertex(out.colors, v), `tick ${tick}, vertex ${v}`).toEqual(ink(ages[track], out.alpha[v] * (track === 2 ? 1 : DIM)));
      }
    }
    expect(out.mixes.evictions).toBe(0);
  });

  test('the eviction counter counts: a fifth pair of ink and focus in one call takes a slot mixed in it; a new call starts clean (Task 2 review m-3)', () => {
    const m = buffers().mixes;
    m.call = 1;
    const inks = [0.1, 0.2, 0.3, 0.4, 0.5].map((r) => new THREE.Color(r, 0, 0));
    // Four pairs fill the cache, and asked again each finds its own slot.
    expect([...inks.slice(0, 4), ...inks.slice(0, 4)].map((c) => mixSlot(m, c, 1))).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    expect(m.evictions).toBe(0);
    // A fifth gives up the oldest, mixed in this call: one eviction; the same ink at another focus is another pair.
    expect([mixSlot(m, inks[4], 1), mixSlot(m, inks[4], DIM)]).toEqual([0, 1]);
    expect(m.evictions).toBe(2);
    // The next call's first pair takes a slot of the last call's: no eviction.
    m.call = 2;
    mixSlot(m, inks[0], 1);
    expect(m.evictions).toBe(2);
  });

  test('two inks at two focus levels fit the mixes: 256 tracks at 256 ages build with no slot evicted inside one call (Task 8 review n-2)', () => {
    const out = buffers();
    const c = newFrameCache();
    c.lens = 'picture';
    c.tick = 104;
    c.trackCount = MAX_TRACKS;
    const data = new Float32Array(MAX_TRACKS * TRAIL_STRIDE).fill(NaN);
    for (let i = 0; i < MAX_TRACKS; i++) {
      const o = i * TRACK_STRIDE;
      // A distinct age each, 0 to 25.5 s: under the old ramp, 256 inks; now fresh below 9.95 s and stale from it.
      [c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq], c.tracks[o + TRACK.age], c.tracks[o + TRACK.number]] = [3, i, i * 0.1, i + 1];
      data.set([i + 1, i, 0, i, 10], i * TRAIL_STRIDE);
    }
    const rows = newTrailRows();
    indexTrails(rows, { tick: 100, rows: MAX_TRACKS, data });
    // A selection: one track at full strength, the rest dimmed, so both focus levels mix.
    const f = newFocus();
    updateFocus(f, { kind: 'track', origin: 3, seq: 0 }, new Float32Array(0));
    const t0 = performance.now();
    for (let k = 0; k < 100; k++) expect(trailsInto(out, c, f, rows, [], 10, flat)).toBe(MAX_TRACKS * 2);
    console.log(`trailsInto at 256 tracks: ${((performance.now() - t0) / 100).toFixed(3)} ms a build`);
    expect(out.mixes.evictions).toBe(0);
  });

  test('a track with no number draws no trail, and a merge in the log breaks the kept number where it happened', () => {
    const out = buffers();
    const rows = newTrailRows();
    indexTrails(rows, layer());
    const f = newFocus();
    updateFocus(f, null, new Float32Array(0));
    const renamed = (tick: number, retired: number | null): SimEvent => ({
      tick,
      kind: { TrackRenamed: { old: { origin: 4, seq: 1 }, new: { origin: 3, seq: 1 }, number: 7, retired } },
    });
    // A rename carries its number and breaks nothing; a merge at 85 that retired T012 into T007 breaks the 90–80 segment.
    // A fixture, not a live run: under keep-station a merge is rare, and a live one may not come (Task 8 brief, carry 6).
    expect(trailsInto(out, frame(), f, rows, [renamed(85, null)], 10, flat)).toBe(4);
    expect(trailsInto(out, frame(), f, rows, [renamed(85, 12)], 10, flat)).toBe(3);
    // T009 written after T007's two segments: the break leaves no gap in the buffer.
    expect(Array.from(out.positions.subarray(2 * 6, 3 * 6))).toEqual([900, 0, -900, 900, 0, -890]);
    // A track without a station number (0) has no station history, even with a row numbered 0.
    const c = frame();
    c.tracks[TRACK.number] = 0;
    const zero = layer();
    zero.data[TRAIL_STRIDE] = 0;
    indexTrails(rows, zero);
    expect(trailsInto(out, c, f, rows, [], 10, flat)).toBe(1);
  });

  test('a frame whose inputs are unchanged rebuilds nothing; each input the trails read, changed alone, rebuilds them (Task 8 review m-4)', () => {
    const m = newTrailInputs();
    const c = frame();
    const f = newFocus();
    updateFocus(f, null, new Float32Array(0));
    let [l, events, hz, terrain] = [layer(), [] as SimEvent[], 10, {}];
    const due = () => trailsDue(m, c, f, l, events, hz, terrain);
    expect(due(), 'the first frame').toBe(true);
    // A paused pan, zoom or fly: nothing the trails read has changed, so nothing is rebuilt or sent.
    expect(due(), 'a frame with nothing changed').toBe(false);
    const renamed: SimEvent = { tick: 99, kind: { TrackRenamed: { old: { origin: 4, seq: 1 }, new: { origin: 3, seq: 1 }, number: 7, retired: 12 } } };
    const changes: [string, () => void][] = [
      ['a new trail layer', () => (l = { ...l })],
      ['a longer log (a merge may break a trail)', () => (events = [...events, renamed])],
      ['another tick rate', () => (hz = 20)],
      ['another terrain (a session)', () => (terrain = {})],
      ['the next tick (the fade)', () => (c.tick += 1)],
      ['another lens', () => (c.lens = 'truth')],
      ['a track moved', () => (c.tracks[TRACK.e] += 1)],
      ['a track older (its ink)', () => (c.tracks[TRACK.age] += 1)],
      ['a track renumbered (its row)', () => (c.tracks[TRACK.number] = 11)],
      ['a selection that dims a track', () => updateFocus(f, { kind: 'track', origin: 3, seq: 2 }, new Float32Array(0))],
      ['a track fewer', () => (c.trackCount = 1)],
    ];
    for (const [what, change] of changes) {
      change();
      expect(due(), what).toBe(true);
      expect(due(), `${what}, then nothing`).toBe(false);
    }
    // The same selection again dims the same tracks: nothing to rebuild.
    updateFocus(f, { kind: 'track', origin: 3, seq: 2 }, new Float32Array(0));
    expect(due(), 'the same selection again').toBe(false);
  });

  test("a stale track's segments since its last measurement move to the dotted layer in its own ink; the rest stay solid, each drawn once; View as draws neither (2525D AI; ruling 4)", () => {
    const out = buffers();
    const dr = deadReckonedBuffers(wideLines(MAX_TRACKS * TRAIL_SAMPLES, DR_STYLE));
    const c = frame();
    // T007 stale at the display tick 104, 10 s since measured: its last measurement at tick 104 − 100 = 4.
    c.tracks[TRACK.age] = 10;
    const data = new Float32Array(2 * TRAIL_STRIDE).fill(NaN);
    // T007 sampled at ticks 100, 90, …, 0 (eleven samples, e = 10 to 20); T009 once.
    data.set([7, ...Array.from({ length: 11 }, (_, s) => [10 + s, 50]).flat()], 0);
    data.set([9, 900, 890], TRAIL_STRIDE);
    const rows = newTrailRows();
    indexTrails(rows, { tick: 100, rows: 2, data });
    const f = newFocus();
    updateFocus(f, null, new Float32Array(0));
    // T007: the track to tick 100, then ten back to 0, eleven segments; the ten whose older end is at tick 4 or later are
    // dotted, and the last (tick 10 to 0) stays solid beside T009's one.
    expect([trailsInto(out, c, f, rows, [], 10, flat, dr), dr.count]).toEqual([2, 10]);
    expect(Array.from(out.positions.subarray(0, 6))).toEqual([19, 0, -50, 20, 0, -50]);
    expect(Array.from(dr.positions.subarray(0, 6))).toEqual([5, 0, -50, 10, 0, -50]);
    // In the stale ink, at the track's end full strength: the same mixes the solid layer takes.
    expect(Array.from(dr.colors.subarray(0, 3))).toEqual(ink(10, 1));
    c.lens = 'view';
    expect([trailsInto(out, c, f, rows, [], 10, flat, dr), dr.count]).toEqual([0, 0]);
  });

  /** T007 sampled at ticks 100, 90, …, 0 (e = 10 to 20) and T009 once, as the test above: eleven segments and one. */
  function longRows(): TrailRows {
    const data = new Float32Array(2 * TRAIL_STRIDE).fill(NaN);
    data.set([7, ...Array.from({ length: 11 }, (_, s) => [10 + s, 50]).flat()], 0);
    data.set([9, 900, 890], TRAIL_STRIDE);
    const rows = newTrailRows();
    indexTrails(rows, { tick: 100, rows: 2, data });
    return rows;
  }

  test("the split falls at the last measurement to the tick, by the one stale rule: a fresh track's coasting stays solid, a held stale track is dotted all the same, and each segment moves as built (2525D AI; ruling 4; P53)", () => {
    const c = frame();
    const rows = longRows();
    const f = newFocus();
    updateFocus(f, null, new Float32Array(0));
    const out = buffers();
    const dr = deadReckonedBuffers(wideLines(MAX_TRACKS * TRAIL_SAMPLES, DR_STYLE));
    // T009 9.9 s since measured (tick 5), so its one segment, from the track back to sample 100, coasted; yet it is fresh.
    c.tracks[TRACK_STRIDE + TRACK.age] = 9.9;
    const split = (age: number) => {
      c.tracks[TRACK.age] = age;
      return [trailsInto(out, c, f, rows, [], 10, flat, dr), dr.count];
    };
    // T007's eleven segments end (older end) at ticks 100, 90, …, 0. Measured at tick 0 (10.4 s at 104): all eleven dotted.
    // At tick 1 (10.3 s) the last, which holds that tick's measurement, stays solid. The frame holds 10.4 as 10.399999…:
    // the age is rounded to its tick, never floored.
    expect([split(10.4), split(10.3)]).toEqual([
      [1, 11],
      [2, 10],
    ]);
    // Fresh at 9.9 s (measured at tick 5): nothing dotted, though ten of its segments coasted. The tail is the stale state's.
    expect(split(9.9)).toEqual([12, 0]);
    // Held or not, as the stale ink is (custody is no part of the rule; P53): T007 held by D4 at 10 s, dotted the same.
    c.links = new Float32Array([4, 3, 1, 0]);
    updateFocus(f, null, c.links);
    expect(split(10)).toEqual([2, 10]);
    // Each segment drawn once, as built: the dotted ones are the first ten the solid layer builds without the split, in
    // their positions and inks, and the solid one left is its eleventh, then T009's.
    const whole = buffers();
    expect(trailsInto(whole, c, f, rows, [], 10, flat)).toBe(12);
    expect(Array.from(dr.positions.subarray(0, 60))).toEqual(Array.from(whole.positions.subarray(0, 60)));
    expect(Array.from(dr.colors.subarray(0, 60))).toEqual(Array.from(whole.colors.subarray(0, 60)));
    expect(Array.from(out.positions.subarray(0, 12))).toEqual(Array.from(whole.positions.subarray(60, 72)));
    expect(Array.from(out.colors.subarray(0, 12))).toEqual(Array.from(whole.colors.subarray(60, 72)));
  });

  test('the dotted layer: 1.5 px dots 3 px apart at the trail weight, opaque in the inks written, drawn with the trails (ruling 4)', () => {
    expect(DR_STYLE).toEqual({
      color: MASK_INK,
      widthPx: LINE_PX.deadReckoned,
      opacity: 1,
      renderOrder: TRAIL_STYLE.renderOrder,
      depthTest: TRAIL_STYLE.depthTest,
      vertexColors: true,
      dash: { on: 1.5, gap: 3 },
      dynamicDash: true,
    });
    expect([LINE_PX.deadReckoned, LINE_PX.trail]).toEqual([1.5, 1.5]);
    const w = wideLines(1, DR_STYLE);
    expect([w.material.dashed, w.material.dashSize, w.material.gapSize, w.material.linewidth, w.material.opacity]).toEqual([true, 1.5, 3, 1.5, 1]);
    expect(w.distances).not.toBeNull();
  });

  test('each frame the dots keep their size at the scale shown; both layers rebuild and send only when due, the dotted distances with them (ruling 4; Task 8 review m-4)', () => {
    const res = trailLayers();
    const c = frame();
    c.tracks[TRACK.age] = 10;
    const trails = longRows().layer!;
    const f = newFocus();
    updateFocus(f, null, new Float32Array(0));
    const header = { format: 't', name: 'flat', cols: 2, rows: 2, cell_m: 10_000, height_scale_m: 1, height_offset_m: 0, heights: '' } as TerrainHeader;
    const session = { tickHz: 10, terrain: { header, heights: new Uint16Array(4), url: '' } };
    const s = { trails, events: [] as SimEvent[] };
    const distances = () => (res.drLines.geometry.getAttribute('instanceDistanceStart') as InterleavedBufferAttribute).data;
    const sent = () => [res.lines, res.drLines].map((w) => (w.geometry.getAttribute('instanceStart') as InterleavedBufferAttribute).data.version).concat(distances().version);
    const [builds, before] = [sceneStats.trailBuilds, sent()];
    drawTrails(res, c, f, s, session, 800, 600, 2);
    expect([sceneStats.trailBuilds - builds, sceneStats.trailSegments, sceneStats.drSegments]).toEqual([1, 2, 10]);
    expect([res.lines.geometry.instanceCount, res.drLines.geometry.instanceCount]).toEqual([2, 10]);
    expect(sent()).toEqual(before.map((v) => v + 1));
    // The dots in px at 2 m a px; the dotted distances, ten 2-value pairs, sent as the segments are.
    expect(res.drLines.material.dashScale).toBe(1 / 2);
    expect(distances().updateRanges).toEqual([{ start: 0, count: 20 }]);
    // Along T007's tail, run on from its symbol (5 m to its newest sample, then 1 m a second), lying at the trail's lift.
    expect(Array.from(res.drLines.distances!.subarray(0, 6))).toEqual([0, 5, 5, 6, 6, 7]);
    expect(res.drLines.positions[1]).toBe(LIFT_M);
    // A paused zoom: nothing rebuilt or sent, yet the dots keep their size at the new scale.
    drawTrails(res, c, f, s, session, 800, 600, 8);
    expect([sceneStats.trailBuilds - builds, sceneStats.drSegments]).toEqual([1, 10]);
    expect(sent()).toEqual(before.map((v) => v + 1));
    expect(res.drLines.material.dashScale).toBe(1 / 8);
    // View as: a rebuild that draws neither layer.
    c.lens = 'view';
    drawTrails(res, c, f, s, session, 800, 600, 8);
    expect([sceneStats.trailBuilds - builds, sceneStats.trailSegments, sceneStats.drSegments]).toEqual([2, 0, 0]);
    expect([res.lines.geometry.instanceCount, res.drLines.geometry.instanceCount]).toEqual([0, 0]);
  });

  test("the trails' frame loop reads the store and writes nothing to it, and keeps no clock: it draws when a frame comes (render on demand)", () => {
    // Comments and string literals aside, as `pace.test.ts` reads the scene.
    const noise = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;
    const source = readFileSync(new URL('./Trails.tsx', import.meta.url), 'utf8').replace(noise, ' ');
    expect(source).toContain('useStore.getState()');
    expect(source.match(/\bsetState\b|getState\(\)\s*\.\s*\w+\s*\(|\b(?:setInterval|setTimeout|requestAnimationFrame|invalidate|requestFrame)\b/g)).toBeNull();
  });

  test('the buffers hold every trail at the most tracks drawn, each with its whole 60 s', () => {
    const out = buffers();
    const c = newFrameCache();
    c.lens = 'picture';
    c.tick = 600;
    c.trackCount = MAX_TRACKS;
    const data = new Float32Array(MAX_TRACKS * TRAIL_STRIDE);
    for (let i = 0; i < MAX_TRACKS; i++) {
      c.tracks[i * TRACK_STRIDE + TRACK.number] = i + 1;
      data[i * TRAIL_STRIDE] = i + 1;
    }
    const rows = newTrailRows();
    indexTrails(rows, { tick: 600, rows: MAX_TRACKS, data });
    const f = newFocus();
    updateFocus(f, null, new Float32Array(0));
    expect(trailsInto(out, c, f, rows, [], 10, flat)).toBe(MAX_TRACKS * 60);
  });
});
