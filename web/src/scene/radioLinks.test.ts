import { readFileSync } from 'node:fs';
import type { InterleavedBufferAttribute } from 'three';
import { describe, expect, test } from 'vitest';
import { COMMS_STYLE, commsLayers, disposeCommsLayers, drawComms, drawCommsFor, drawsBadges, selectedDroneOf } from './Comms';
import { contrast, over, parseHex } from '../ui/contrast';
import { MAX_DRONES, newFrameCache } from './frameCache';
import { COLORS, DIM } from './palette';
import { DEFAULT_KIND_STYLE, LINK_STYLES, MAX_COMMS_SEGMENTS, commsSegmentsInto, cutCount, isWeak, linkKind, linkStyle, linkStyleIn, newCommsOut, weakUndrawnCount } from './radioLinks';
import { sceneStats } from './sceneStats';
import type { WideLines } from './wideLines';

describe('the true links (M2 §9, D25 and F41; M2a Task 11)', () => {
  test('a cut row is read by its flag 8 first, though it keeps the radio bits 1 and 2', () => {
    expect([linkKind(11), linkKind(9), linkKind(15)]).toEqual(['cut', 'cut', 'cut']);
    expect([linkKind(3), linkKind(7), linkKind(1), linkKind(2), linkKind(0)]).toEqual(['twoWay', 'twoWay', 'oneWayAB', 'oneWayBA', 'down']);
    expect(cutCount(new Float32Array([0, 1, 20, 20, 11, 1, 2, 20, 20, 3, 2, 3, 20, 20, 9]))).toBe(2);
  });

  test('flags map to styles through one table: an unknown or extra bit takes a defined default, and a new flag is one entry', () => {
    // An unknown bit alone (bit 16, M2b's reserved bridge flag) has the default style: not drawn, and not an error.
    expect(linkKind(16)).toBe('down');
    expect(linkStyle(16)).toEqual(DEFAULT_KIND_STYLE);
    expect(linkStyle(0xfff0)).toEqual(DEFAULT_KIND_STYLE);
    // An extra bit beside known ones leaves their style as it was.
    expect([linkKind(16 | 3), linkKind(16 | 1), linkKind(16 | 2), linkKind(16 | 8), linkKind(0x80 | 11)]).toEqual(['twoWay', 'oneWayAB', 'oneWayBA', 'cut', 'cut']);
    expect(isWeak(16)).toBe(false);
    expect(isWeak(16 | 4)).toBe(true);
    // A later slice adds a flag by adding a rule ahead of the others, with no change to the renderer: bit 16 draws as its own style.
    const bridge = { kind: 'twoWay', draw: 'line', chevron: 0, selectedOnly: false, weakShows: false } as const;
    const withBridge = [{ mask: 16, style: bridge }, ...LINK_STYLES];
    expect(linkStyleIn(withBridge, 16 | 3).selectedOnly).toBe(false);
    expect(linkStyleIn(withBridge, 3)).toEqual(linkStyle(3));
    // The table is the only place a flag bit maps to a style: no other non-test source reads RADIO_FLAG, and in radioLinks.ts it appears only between the table's markers.
    // Every source under src/, keyed as Vite keys a glob: relative to this file, so a source beside it is `./radioLinks.ts`.
    const sources = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(sources)).toContain('../transport/frame.ts');
    const readers = Object.keys(sources).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith('/transport/frame.ts') && /RADIO_FLAG/.test(sources[p]));
    expect(readers).toEqual(['./radioLinks.ts']);
    const own = sources['./radioLinks.ts'];
    const table = own.slice(own.indexOf('// LINK_STYLES begin'), own.indexOf('// LINK_STYLES end'));
    expect(table.length).toBeGreaterThan(0);
    expect(own.replace(table, '')).not.toMatch(/RADIO_FLAG/);
  });

  test('a row with an unknown flag bit is drawn as its known bits say, and a bare unknown bit draws nothing', () => {
    const c = newFrameCache();
    c.drones.set([1000, 0, 300, 0, 0, 2]);
    c.droneCount = 1;
    c.radioLinks = new Float32Array([0, 1, 30, 25, 32 | 3, 0, 1, 30, 25, 32]);
    expect({ ...commsSegmentsInto(newCommsOut(), c, { x: 0, y: 0, z: 0 }, null, 10) }).toEqual({ solid: 0, weak: 0, broken: 0, solidDim: 0, weakDim: 0, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 });
    expect({ ...commsSegmentsInto(newCommsOut(), c, { x: 0, y: 0, z: 0 }, 1, 10) }).toEqual({ solid: 1, weak: 0, broken: 0, solidDim: 0, weakDim: 0, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 });
  });

  test('a weak link whole in the dashed set where a drone hangs by it, one-way solid with a chevron, healthy and cut ones only at the selected drone; with a selection, what does not touch it dimmed', () => {
    const c = newFrameCache();
    // Drones 1–3 at true positions; the station at (0, 0).
    c.drones.set([1000, 0, 300, 0, 0, 2, 0, 1000, 300, 0, 0, 2, 1000, 1000, 300, 0, 0, 2]);
    c.droneCount = 3;
    c.radioLinks = new Float32Array([
      0, 1, 30, 25, 3, // healthy, two-way: not drawn unless selected
      0, 2, 16, 15, 7, // weak, two-way: drone 2 has no healthy two-way link, so one whole segment in the dashed set
      1, 2, 20, 9, 1, // one-way 1 → 2: solid, with a chevron's two arms
      2, 3, 25, 25, 11, // cut: only at the selected drone, broken in two
      // A long-range cut row: the engine sets bit 4 whatever the cut (`frame.rs`), so it arrives as 15. Still only at the
      // selected drone: a weak cut row is no attention signal (U7: the lens bar counts the rest).
      1, 3, 16, 15, 15,
    ]);
    const station = { x: 0, y: 0, z: 0 };
    const out = newCommsOut();
    const none = { ...commsSegmentsInto(out, c, station, null, 10) };
    expect(none).toEqual({ solid: 3, weak: 1, broken: 0, solidDim: 0, weakDim: 0, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 });
    // The weak link lands in the dashed set whole: the station to drone 2's true position (three.js: x = e, y = u, z = −n).
    expect([...out.weak.subarray(0, 6)]).toEqual([0, 0, 0, 0, 300, -1000]);
    // Drone 3 selected: both its cut links, each in two halves, full; the weak and one-way links, which do not touch it, dimmed.
    expect({ ...commsSegmentsInto(newCommsOut(), c, station, 3, 10) }).toEqual({ solid: 0, weak: 0, broken: 4, solidDim: 3, weakDim: 1, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 });
    // Drone 1 selected: its healthy link to the station is drawn too, its one-way link full, and its weak cut link to drone 3,
    // broken; the weak link between the station and drone 2 dimmed.
    expect({ ...commsSegmentsInto(newCommsOut(), c, station, 1, 10) }).toEqual({ solid: 4, weak: 0, broken: 2, solidDim: 0, weakDim: 1, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 });
  });

  test('which weak links draw (D25 as the owner ruled): whole, unselected, only where an end has no healthy two-way link, the station an end as any drone; otherwise only at the selection; a cut row never healthy and a weak cut row by the cut rule', () => {
    const c = newFrameCache();
    // Drones 1–5, each 1 km from the next along a ring; the station at (0, 0).
    c.drones.set([1000, 0, 300, 0, 0, 2, 1000, 1000, 300, 0, 0, 2, 0, 1000, 300, 0, 0, 2, -1000, 1000, 300, 0, 0, 2, -1000, 0, 300, 0, 0, 2]);
    c.droneCount = 5;
    c.radioLinks = new Float32Array([
      0, 1, 30, 30, 3, // healthy two-way: the station and drone 1 have a healthy link
      1, 2, 30, 30, 3, // healthy two-way: drone 2 has one
      0, 2, 16, 15, 7, // weak two-way, both ends healthy: only at the selection
      2, 3, 16, 15, 7, // weak two-way, drone 3 has no healthy link (a weak one is none): drawn
      3, 4, 16, 15, 7, // weak two-way, neither end has one: drawn
      4, 5, 16, 15, 15, // weak cut: only at the selection, broken
      0, 5, 30, 30, 11, // cut, its radio bits up: no healthy link for drone 5
      2, 5, 16, 15, 7, // weak two-way, drone 5 hangs by it: drawn
      1, 5, 16, 9, 5, // weak one-way 1 → 5: drawn as any one-way link, dotted, its chevron solid
    ]);
    const station = { x: 0, y: 0, z: 0 };
    const at = (selected: number | null) => ({ ...commsSegmentsInto(newCommsOut(), c, station, selected, 10) });
    // Nothing selected: the weak links 2–3, 3–4 and 2–5 and the weak one-way 1 → 5 dotted, its chevron's two arms solid.
    expect(at(null)).toEqual({ solid: 2, weak: 4, broken: 0, solidDim: 0, weakDim: 0, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 });
    // Drone 2 selected: its healthy link and its three weak ones full, the weak link 0–2 among them; the rest dimmed.
    expect(at(2)).toEqual({ solid: 1, weak: 3, broken: 0, solidDim: 2, weakDim: 2, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 });
    // Drone 5 selected: its two cut links broken, its weak and one-way links full; 2–3 and 3–4 dimmed.
    expect(at(5)).toEqual({ solid: 2, weak: 2, broken: 4, solidDim: 0, weakDim: 2, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 });
    // The lens bar's count of the weak links drawn only at the selection: 0–2 alone. A cut row counts as cut, never weak.
    const healthy = new Uint8Array(MAX_DRONES + 1);
    expect([weakUndrawnCount(c.radioLinks, healthy), cutCount(c.radioLinks)]).toEqual([1, 2]);
    // The station is an end as any drone: with no healthy link of its own, its weak link to healthy drone 1 is drawn, and
    // counted as drawn.
    c.radioLinks = new Float32Array([0, 1, 16, 15, 7, 1, 2, 30, 30, 3]);
    expect([at(null), weakUndrawnCount(c.radioLinks, healthy)]).toEqual([{ solid: 0, weak: 1, broken: 0, solidDim: 0, weakDim: 0, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 }, 0]);
    // And with one, the same weak link only at the selection, and counted.
    c.radioLinks = new Float32Array([0, 1, 16, 15, 7, 1, 2, 30, 30, 3, 0, 2, 30, 30, 3]);
    expect([at(null), weakUndrawnCount(c.radioLinks, healthy)]).toEqual([{ solid: 0, weak: 0, broken: 0, solidDim: 0, weakDim: 0, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 }, 1]);
    // One scratch over frames: what an earlier frame marked healthy answers nothing in the next.
    c.radioLinks = new Float32Array([0, 1, 16, 15, 7, 1, 2, 30, 30, 3]);
    expect(weakUndrawnCount(c.radioLinks, healthy)).toBe(0);
  });

  test('the true links draw at full ink: 3.28:1 on lit terrain, where 0.9 read 2.96:1, under 3:1 (design batch, ruling (c))', () => {
    expect(COMMS_STYLE.opacity).toBe(1);
  });

  test("a dimmed link recedes, measured: its ink at the dim twins' opacity over lit terrain reads 1.66:1, beside the full ink's 3.28:1 (Task 16; the Step 6 design review's answer (b) aims at about 1.5:1 or less: reported, the ink unchanged)", () => {
    const res = commsLayers();
    try {
      const [ink, lit] = [parseHex(COMMS_STYLE.color), parseHex(COLORS.terrainLit)];
      // Each set's ink as it draws: its colour at its own material's opacity over the lit ground, mixed in sRGB as the canvas blends.
      const on = (opacity: number) => Math.round(contrast(over(ink, opacity, lit), lit) * 100) / 100;
      expect([res.solid.material.opacity, res.weak.material.opacity].map(on)).toEqual([3.28, 3.28]);
      expect([res.solidDim.material.opacity, res.weakDim.material.opacity].map(on)).toEqual([1.66, 1.66]);
      // An opacity that would meet the aim: 0.3 reads 1.46:1. Recorded, not shipped (the brief: report, do not change the ink).
      expect([on(COMMS_STYLE.opacity * DIM), on(0.3)]).toEqual([1.66, 1.46]);
    } finally {
      disposeCommsLayers(res);
    }
  });
});

describe('the Comms layer draws what the display frame holds (M2a Task 11)', () => {
  test("a one-way link's chevron points to the end that hears: its apex at the midpoint, its arms running back toward the end that sends", () => {
    const c = newFrameCache();
    // Drone 1 at (0, 0), drone 2 1 km east, both 300 m up.
    c.drones.set([0, 0, 300, 0, 0, 2, 1000, 0, 300, 0, 0, 2]);
    c.droneCount = 2;
    /** The two arms (solid segments 1 and 2, after the link): each one's start and end x, and its end's side of the link. */
    const arms = (flags: number) => {
      c.radioLinks = new Float32Array([1, 2, 20, 20, flags]);
      const out = newCommsOut();
      commsSegmentsInto(out, c, { x: 0, y: 0, z: 0 }, null, 10);
      return [1, 2].map((s) => [out.solid[s * 6], out.solid[s * 6 + 3], Math.sign(Math.round(out.solid[s * 6 + 5]))]);
    };
    // 1 → 2 (bit 1): drone 2 hears; both arms run back toward drone 1, 70 m (7 px at 10 m per px), one each side.
    expect(arms(1)).toEqual([
      [500, 430, -1],
      [500, 430, 1],
    ]);
    // 2 → 1 (bit 2): drone 1 hears; the arms run back toward drone 2.
    expect(arms(2)).toEqual([
      [500, 570, 1],
      [500, 570, -1],
    ]);
    // North to south: drone 2 1 km north of drone 1 (three.js z = −n). Its arms run back toward drone 1 and stand apart,
    // one each side of the link: each arm's start and end, x and z, m.
    c.drones.set([0, 0, 300, 0, 0, 2, 0, 1000, 300, 0, 0, 2]);
    const armsNS = () => {
      c.radioLinks = new Float32Array([1, 2, 20, 20, 1]);
      const out = newCommsOut();
      commsSegmentsInto(out, c, { x: 0, y: 0, z: 0 }, null, 10);
      return [1, 2].map((s) => [0, 3, 2, 5].map((k) => Math.round(out.solid[s * 6 + k]) + 0));
    };
    expect(armsNS()).toEqual([
      [0, -42, -500, -430],
      [0, 42, -500, -430],
    ]);
  });

  test('with rows, each set shows what was written into its own buffer, the weak dots measured along the link and kept their size; with none, nothing is drawn', () => {
    const res = commsLayers();
    try {
      const c = newFrameCache();
      c.drones.set([1000, 0, 300, 0, 0, 2, 0, 1000, 300, 0, 0, 2, 1000, 1000, 300, 0, 0, 2]);
      c.droneCount = 3;
      // The segments test's rows, the weak cut row (15) among them: drawn only at the selected drone, as any cut row.
      c.radioLinks = new Float32Array([0, 1, 30, 25, 3, 0, 2, 16, 15, 7, 1, 2, 20, 9, 1, 2, 3, 25, 25, 11, 1, 3, 16, 15, 15]);
      const station = { x: 0, y: 0, z: 0 };
      const sets = [res.solid, res.weak, res.broken, res.solidDim, res.weakDim];
      // Each set's count, then the two stats the browser tests read: every set's, and the broken set's (Task 13 review I-1).
      const shown = () => [...sets.map((w) => w.geometry.instanceCount), sceneStats.commsSegments, sceneStats.commsBroken];
      // What each set sends the GPU: its positions' buffer, its version (one more per upload) and the range it sends.
      const sent = (w: WideLines) => (w.geometry.getAttribute('instanceStart') as InterleavedBufferAttribute).data;
      const versions = () => sets.map((w) => sent(w).version);
      const before = versions();
      drawComms(res, c, station, null, 10, 800, 600);
      expect(shown()).toEqual([3, 1, 0, 0, 0, 4, 0]);
      // The solid and dotted sets sent, the segments drawn and no more; the broken set and the dim twins, with none, send nothing.
      expect(versions()).toEqual([before[0] + 1, before[1] + 1, before[2], before[3], before[4]]);
      expect([sent(res.solid).updateRanges, sent(res.weak).updateRanges]).toEqual([[{ start: 0, count: 18 }], [{ start: 0, count: 6 }]]);
      // Written straight into the dotted set's own buffer, which the GPU is sent: the station to drone 2.
      expect([...res.weak.positions.subarray(0, 6)]).toEqual([0, 0, 0, 0, 300, -1000]);
      // Its dots measured along the link, m, and kept their size in px at 10 m per px.
      expect([res.weak.distances![0], res.weak.distances![1]]).toEqual([Math.fround(Math.hypot(300, 1000)), 0]);
      expect(res.weak.material.dashScale).toBe(1 / 10);
      // Drone 3 selected: both its cut links' halves full, the broken set sent; the weak and one-way links, which do not
      // touch it, in the dim twins, sent, the dim dots measured and kept their size as the full ones are.
      drawComms(res, c, station, 3, 10, 800, 600);
      expect(shown()).toEqual([0, 0, 4, 3, 1, 8, 4]);
      expect(versions()).toEqual([before[0] + 1, before[1] + 1, before[2] + 1, before[3] + 1, before[4] + 1]);
      expect([sent(res.broken).updateRanges, sent(res.solidDim).updateRanges, sent(res.weakDim).updateRanges]).toEqual([
        [{ start: 0, count: 24 }],
        [{ start: 0, count: 18 }],
        [{ start: 0, count: 6 }],
      ]);
      expect([res.weakDim.distances![0], res.weakDim.material.dashScale]).toEqual([Math.fround(Math.hypot(300, 1000)), 1 / 10]);
      // A track selected: no link touches it, so every one drawn is dimmed, and no cut link is drawn.
      drawComms(res, c, station, null, 10, 800, 600, true);
      expect(shown()).toEqual([0, 0, 0, 3, 1, 4, 0]);
      // No rows (another lens, or the layer off): every set shows none.
      c.radioLinks = new Float32Array(0);
      drawComms(res, c, station, 3, 10, 800, 600);
      expect(shown()).toEqual([0, 0, 0, 0, 0, 0, 0]);
    } finally {
      disposeCommsLayers(res);
    }
  });

  test('the links the dim twins draw are counted for the browser tests, each link once and its chevron not (`commsDimLinks`; Task 16)', () => {
    const res = commsLayers();
    try {
      const c = newFrameCache();
      c.drones.set([1000, 0, 300, 0, 0, 2, 0, 1000, 300, 0, 0, 2, 1000, 1000, 300, 0, 0, 2]);
      c.droneCount = 3;
      // The segments test's rows: healthy 0–1, weak 0–2 (drone 2 hangs by it), one-way 1 → 2, cut 2–3 and weak cut 1–3.
      c.radioLinks = new Float32Array([0, 1, 30, 25, 3, 0, 2, 16, 15, 7, 1, 2, 20, 9, 1, 2, 3, 25, 25, 11, 1, 3, 16, 15, 15]);
      const station = { x: 0, y: 0, z: 0 };
      const dimmed = () => [res.solidDim.geometry.instanceCount, res.weakDim.geometry.instanceCount, sceneStats.commsDimLinks];
      drawComms(res, c, station, null, 10, 800, 600);
      expect(dimmed()).toEqual([0, 0, 0]);
      // Drone 3 selected: the one-way link (a segment and its chevron's two arms) and the weak link dimmed: two links, four segments.
      drawComms(res, c, station, 3, 10, 800, 600);
      expect(dimmed()).toEqual([3, 1, 2]);
      // Drone 2 selected: both links it hangs by are its own, full; nothing else drawn to dim.
      drawComms(res, c, station, 2, 10, 800, 600);
      expect(dimmed()).toEqual([0, 0, 0]);
      // A track selected: both dimmed again; no rows: none.
      drawComms(res, c, station, null, 10, 800, 600, true);
      expect(dimmed()).toEqual([3, 1, 2]);
      c.radioLinks = new Float32Array(0);
      drawComms(res, c, station, 3, 10, 800, 600);
      expect(dimmed()).toEqual([0, 0, 0]);
    } finally {
      disposeCommsLayers(res);
    }
  });

  test('a set past its buffer is cut at its end, and every segment refused is counted, never dropped silently (`commsCut`, as `outlineCut`; the final review F-8)', () => {
    const c = newFrameCache();
    // Drones 1–3 in a row, 1 km apart; one-way 1 → 2, 2 → 3 and 1 → 3: three solid segments each, the link and its chevron's
    // two arms, so nine; and the weak two-way 0–1, which drone 1, with no healthy two-way link, hangs by.
    c.drones.set([1000, 0, 300, 0, 0, 2, 2000, 0, 300, 0, 0, 2, 3000, 0, 300, 0, 0, 2]);
    c.droneCount = 3;
    c.radioLinks = new Float32Array([1, 2, 20, 9, 1, 2, 3, 20, 9, 1, 1, 3, 20, 9, 1, 0, 1, 16, 15, 7]);
    const station = { x: 0, y: 0, z: 0 };
    // The solid set holds two segments, the dotted set none.
    const out = { ...newCommsOut(), solid: new Float32Array(2 * 6), weak: new Float32Array(0) };
    expect([{ ...commsSegmentsInto(out, c, station, null, 10) }, out.cut]).toEqual([{ solid: 2, weak: 0, broken: 0, solidDim: 0, weakDim: 0, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 }, 8]);
    // What was kept is the first two: the link 1 → 2 and its first arm.
    expect([...out.solid.subarray(0, 3)]).toEqual([1000, 300, -0]);
    // Each frame counts its own: a frame that fits refuses none.
    c.radioLinks = new Float32Array([0, 1, 30, 25, 3]);
    expect([{ ...commsSegmentsInto(out, c, station, 1, 10) }, out.cut]).toEqual([{ solid: 1, weak: 0, broken: 0, solidDim: 0, weakDim: 0, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 }, 0]);
    // The layer's buffers at their size (`MAX_COMMS_SEGMENTS`): 5,500 one-way rows among 200 drones write 16,500 solid segments,
    // of which the set keeps 16,384; the 116 refused are the scene stat the browser tests read, and the next frame's own.
    const res = commsLayers();
    try {
      const n = 200;
      c.drones.set(Array.from({ length: n * 6 }, (_, k) => (k % 6 === 0 ? 10 * Math.floor(k / 6) : k % 6 === 2 ? 300 : 0)));
      c.droneCount = n;
      const rows: number[] = [];
      for (let a = 1; a <= n && rows.length < 5500 * 5; a++) for (let b = a + 1; b <= n && rows.length < 5500 * 5; b++) rows.push(a, b, 20, 9, 1);
      c.radioLinks = new Float32Array(rows);
      drawComms(res, c, station, null, 10, 800, 600);
      expect([res.solid.geometry.instanceCount, sceneStats.commsCut]).toEqual([MAX_COMMS_SEGMENTS, 3 * 5500 - MAX_COMMS_SEGMENTS]);
      expect(sceneStats.commsCut).toBe(116);
      c.radioLinks = new Float32Array(0);
      drawComms(res, c, station, null, 10, 800, 600);
      expect(sceneStats.commsCut).toBe(0);
    } finally {
      disposeCommsLayers(res);
    }
  });

  test("the dim twins draw the solid and dotted sets' style at DIM (spec §9 rule 6), and every set is mounted, so the count reads only what is drawn", () => {
    const res = commsLayers();
    try {
      expect([res.solid.material.opacity, res.weak.material.opacity, res.broken.material.opacity]).toEqual([COMMS_STYLE.opacity, COMMS_STYLE.opacity, COMMS_STYLE.opacity]);
      expect([res.solidDim.material.opacity, res.weakDim.material.opacity]).toEqual([COMMS_STYLE.opacity * DIM, COMMS_STYLE.opacity * DIM]);
      expect([res.solidDim.material.dashed, res.weakDim.material.dashed, res.weakDim.distances !== null]).toEqual([false, true, true]);
      expect([res.weakDim.material.dashSize, res.weakDim.material.gapSize]).toEqual([res.weak.material.dashSize, res.weak.material.gapSize]);
      // `commsSegments` sums every set's drawn count, so each set's line is written as a `<primitive>` in the component.
      const source = readFileSync(new URL('./Comms.tsx', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      const sets = Object.entries(res).flatMap(([key, v]) => (typeof v === 'object' && v !== null && 'line' in v ? [key] : []));
      expect(sets.sort()).toEqual(['bridge', 'bridgeDim', 'bridgeWeak', 'bridgeWeakDim', 'broken', 'solid', 'solidDim', 'weak', 'weakDim']);
      expect(source).toContain('COMMS_SETS.map((key) =>');
      expect(source).toContain('object={res[key].line}');
      for (const key of sets) expect(source, key).toContain(`'${key}'`);
    } finally {
      disposeCommsLayers(res);
    }
  });

  test('the five sets are freed together, every geometry and material, and the layer frees them when it unmounts', () => {
    const res = commsLayers();
    const freed: string[] = [];
    for (const [name, w] of [['solid', res.solid], ['weak', res.weak], ['broken', res.broken], ['solid dim', res.solidDim], ['weak dim', res.weakDim]] as const) {
      w.geometry.addEventListener('dispose', () => freed.push(`${name} geometry`));
      w.material.addEventListener('dispose', () => freed.push(`${name} material`));
    }
    disposeCommsLayers(res);
    expect(freed).toEqual(['solid geometry', 'solid material', 'weak geometry', 'weak material', 'broken geometry', 'broken material', 'solid dim geometry', 'solid dim material', 'weak dim geometry', 'weak dim material']);
    // The unmount cleanup, as `Trails` and `GroupOutlines` free theirs (M1.5c Task 12's review: a remount leaked a layer's buffers).
    const layer = readFileSync(new URL('./Comms.tsx', import.meta.url), 'utf8');
    expect(layer).toMatch(/useEffect\(\s*\(\)\s*=>\s*\(\)\s*=>\s*disposeCommsLayers\(res\),\s*\[res\]\s*\);/);
  });

  test("the far tier's count badges are computed only while the links they group are drawn: a display frame holding links (the layer on, outside View as), at the far tier (M2b review)", () => {
    const c = newFrameCache();
    // The layer off, or under View as: no rows, at any scale.
    c.radioLinks = new Float32Array(0);
    expect([drawsBadges(c, 40), drawsBadges(c, 10), drawsBadges(c, 2)]).toEqual([false, false, false]);
    // Rows to draw: the far tier alone (over 16 m per px).
    c.radioLinks = new Float32Array([0, 1, 30, 25, 3]);
    expect([drawsBadges(c, 40), drawsBadges(c, 16), drawsBadges(c, 10), drawsBadges(c, 2)]).toEqual([true, false, false, false]);
    // The layer's frame step asks it before grouping the drones.
    const layer = readFileSync(new URL('./Comms.tsx', import.meta.url), 'utf8');
    expect(layer).toMatch(/const badges = drawsBadges\(frameCache, view\.mpp\) \? radioBadgeGroups\(/);
  });

  test('a healthy or cut link shows at a selected drone, never at a selected track', () => {
    expect([selectedDroneOf({ kind: 'drone', id: 7 }), selectedDroneOf({ kind: 'track', origin: 7, seq: 1 }), selectedDroneOf(null)]).toEqual([7, null, null]);
  });

  test("the layer's frame step reads the selection whole: a drone's links show and the rest dim; a track, which no link touches, dims every link drawn; nothing selected, none dims (design batch Q13; Task 12b review m-2)", () => {
    const res = commsLayers();
    try {
      const c = newFrameCache();
      c.drones.set([1000, 0, 300, 0, 0, 2, 0, 1000, 300, 0, 0, 2, 1000, 1000, 300, 0, 0, 2]);
      c.droneCount = 3;
      // The segments test's rows: drone 2 hangs by its weak link to the station, and drone 1 → 2 is one-way.
      c.radioLinks = new Float32Array([0, 1, 30, 25, 3, 0, 2, 16, 15, 7, 1, 2, 20, 9, 1, 2, 3, 25, 25, 11, 1, 3, 16, 15, 15]);
      const station = { x: 0, y: 0, z: 0 };
      const shown = () => [res.solid, res.weak, res.broken, res.solidDim, res.weakDim].map((w) => w.geometry.instanceCount);
      drawCommsFor(res, c, station, null, 10, 800, 600);
      expect(shown()).toEqual([3, 1, 0, 0, 0]);
      drawCommsFor(res, c, station, { kind: 'track', origin: 1, seq: 1 }, 10, 800, 600);
      expect(shown()).toEqual([0, 0, 0, 3, 1]);
      drawCommsFor(res, c, station, { kind: 'drone', id: 3 }, 10, 800, 600);
      expect(shown()).toEqual([0, 0, 4, 3, 1]);
    } finally {
      disposeCommsLayers(res);
    }
    // The layer draws each frame through it, with the focus's selection.
    const layer = readFileSync(new URL('./Comms.tsx', import.meta.url), 'utf8');
    expect(layer).toMatch(/drawCommsFor\(res, frameCache, station, focus\.selection, view\.mpp, state\.size\.width, state\.size\.height, badges\);/);
  });
});


test('bridge width is independent of weakness and direction, and a cut still takes precedence', () => {
  const c = newFrameCache();
  c.droneCount = 2;
  c.drones.set([1000, 0, 300, 0, 0, 2, 2000, 0, 300, 0, 0, 2]);
  c.radioLinks = new Float32Array([0, 1, 20, 20, 19, 1, 2, 12, 0, 21]);
  const res = commsLayers();
  try {
    drawComms(res, c, { x: 0, y: 0, z: 0 }, null, 10, 800, 600);
    // A healthy bridge, the weak bridge's solid chevron, and its dotted main segment.
    expect([res.bridge.geometry.instanceCount, res.bridgeWeak.geometry.instanceCount]).toEqual([3, 1]);
    expect([res.bridge.material.linewidth, res.bridgeWeak.material.linewidth]).toEqual([3, 3]);
    expect([res.bridge.material.dashed, res.bridgeWeak.material.dashed]).toEqual([false, true]);
    expect(sceneStats.commsSegments).toBe(4);
    expect(linkStyle(19).selectedOnly).toBe(false);
    expect(linkStyle(27).kind).toBe('cut');
    c.radioLinks = new Float32Array(0);
    drawComms(res, c, { x: 0, y: 0, z: 0 }, null, 10, 800, 600);
    expect([res.bridge.geometry.instanceCount, res.bridgeWeak.geometry.instanceCount, sceneStats.commsSegments]).toEqual([0, 0, 0]);
  } finally { disposeCommsLayers(res); }
});

test('Picture links use last-reported fleet positions, ignoring poisoned world positions; same-badge links are omitted', () => {
  const c = newFrameCache();
  c.radioSource = 'picture'; c.fleetCount = 2;
  c.fleet.set([1, 100, 200, 300, 0, 2, 400, 500, 600, 0]);
  c.drones.fill(NaN); c.droneCount = 0;
  c.radioLinks = [1, 2, 20, 0, 1];
  const res = commsLayers();
  try {
    drawComms(res, c, { x: 0, y: 0, z: 0 }, null, 10, 800, 600);
    expect([...res.solid.positions.subarray(0, 6)]).toEqual([100, 300, -200, 400, 600, -500]);
    expect(res.solid.material.color.getHexString()).toBe(COLORS.link.slice(1));
    expect(sceneStats.commsSegments).toBe(3);
    drawComms(res, c, { x: 0, y: 0, z: 0 }, null, 10, 800, 600, false, new Map([[1, 5], [2, 5]]));
    expect(sceneStats.commsSegments).toBe(0);
  } finally { disposeCommsLayers(res); }
});
