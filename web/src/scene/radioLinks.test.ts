import { readFileSync } from 'node:fs';
import type { InterleavedBufferAttribute } from 'three';
import { describe, expect, test } from 'vitest';
import { commsLayers, disposeCommsLayers, drawComms, selectedDroneOf } from './Comms';
import { newFrameCache } from './frameCache';
import { DEFAULT_KIND_STYLE, LINK_STYLES, commsSegmentsInto, cutCount, isWeak, linkKind, linkStyle, linkStyleIn, newCommsOut } from './radioLinks';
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
    c.radioLinks = new Float32Array([0, 1, 30, 25, 16 | 3, 0, 1, 30, 25, 16]);
    expect({ ...commsSegmentsInto(newCommsOut(), c, { x: 0, y: 0, z: 0 }, null, 10) }).toEqual({ solid: 0, weak: 0, broken: 0 });
    expect({ ...commsSegmentsInto(newCommsOut(), c, { x: 0, y: 0, z: 0 }, 1, 10) }).toEqual({ solid: 1, weak: 0, broken: 0 });
  });

  test('weak links whole in the dashed set, one-way solid with a chevron, healthy and cut ones only at the selected drone', () => {
    const c = newFrameCache();
    // Drones 1–3 at true positions; the station at (0, 0).
    c.drones.set([1000, 0, 300, 0, 0, 2, 0, 1000, 300, 0, 0, 2, 1000, 1000, 300, 0, 0, 2]);
    c.droneCount = 3;
    c.radioLinks = new Float32Array([
      0, 1, 30, 25, 3, // healthy, two-way: not drawn unless selected
      0, 2, 16, 15, 7, // weak, two-way: one whole segment in the dashed set
      1, 2, 20, 9, 1, // one-way 1 → 2: solid, with a chevron's two arms
      2, 3, 25, 25, 11, // cut: only at the selected drone, broken in two
      // A long-range cut row: the engine sets bit 4 whatever the cut (`frame.rs`), so it arrives as 15. Still only at the
      // selected drone: a weak cut row is no attention signal (U7: the lens bar counts the rest).
      1, 3, 16, 15, 15,
    ]);
    const station = { x: 0, y: 0, z: 0 };
    const out = newCommsOut();
    const none = { ...commsSegmentsInto(out, c, station, null, 10) };
    expect(none).toEqual({ solid: 3, weak: 1, broken: 0 });
    // The weak link lands in the dashed set whole: the station to drone 2's true position (three.js: x = e, y = u, z = −n).
    expect([...out.weak.subarray(0, 6)]).toEqual([0, 0, 0, 0, 300, -1000]);
    // Drone 3 selected: both its cut links, each in two halves.
    expect({ ...commsSegmentsInto(newCommsOut(), c, station, 3, 10) }).toEqual({ solid: 3, weak: 1, broken: 4 });
    // Drone 1 selected: its healthy link to the station is drawn too, and its weak cut link to drone 3, broken.
    expect({ ...commsSegmentsInto(newCommsOut(), c, station, 1, 10) }).toEqual({ solid: 4, weak: 1, broken: 2 });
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
      const shown = () => [res.solid.geometry.instanceCount, res.weak.geometry.instanceCount, res.broken.geometry.instanceCount, sceneStats.commsSegments];
      // What each set sends the GPU: its positions' buffer, its version (one more per upload) and the range it sends.
      const sent = (w: WideLines) => (w.geometry.getAttribute('instanceStart') as InterleavedBufferAttribute).data;
      const versions = () => [res.solid, res.weak, res.broken].map((w) => sent(w).version);
      const before = versions();
      drawComms(res, c, station, null, 10, 800, 600);
      expect(shown()).toEqual([3, 1, 0, 4]);
      // The solid and dotted sets sent, the segments drawn and no more; the broken set, with none, sends nothing.
      expect(versions()).toEqual([before[0] + 1, before[1] + 1, before[2]]);
      expect([sent(res.solid).updateRanges, sent(res.weak).updateRanges]).toEqual([[{ start: 0, count: 18 }], [{ start: 0, count: 6 }]]);
      // Written straight into the dotted set's own buffer, which the GPU is sent: the station to drone 2.
      expect([...res.weak.positions.subarray(0, 6)]).toEqual([0, 0, 0, 0, 300, -1000]);
      // Its dots measured along the link, m, and kept their size in px at 10 m per px.
      expect([res.weak.distances![0], res.weak.distances![1]]).toEqual([Math.fround(Math.hypot(300, 1000)), 0]);
      expect(res.weak.material.dashScale).toBe(1 / 10);
      // Drone 3 selected: both its cut links' halves, the broken set sent.
      drawComms(res, c, station, 3, 10, 800, 600);
      expect(shown()).toEqual([3, 1, 4, 8]);
      expect(versions()).toEqual([before[0] + 2, before[1] + 2, before[2] + 1]);
      expect(sent(res.broken).updateRanges).toEqual([{ start: 0, count: 24 }]);
      // No rows (another lens, or the layer off): every set shows none.
      c.radioLinks = new Float32Array(0);
      drawComms(res, c, station, 3, 10, 800, 600);
      expect(shown()).toEqual([0, 0, 0, 0]);
    } finally {
      disposeCommsLayers(res);
    }
  });

  test('the three sets are freed together, every geometry and material, and the layer frees them when it unmounts', () => {
    const res = commsLayers();
    const freed: string[] = [];
    for (const [name, w] of [['solid', res.solid], ['weak', res.weak], ['broken', res.broken]] as const) {
      w.geometry.addEventListener('dispose', () => freed.push(`${name} geometry`));
      w.material.addEventListener('dispose', () => freed.push(`${name} material`));
    }
    disposeCommsLayers(res);
    expect(freed).toEqual(['solid geometry', 'solid material', 'weak geometry', 'weak material', 'broken geometry', 'broken material']);
    // The unmount cleanup, as `Trails` and `GroupOutlines` free theirs (M1.5c Task 12's review: a remount leaked a layer's buffers).
    const layer = readFileSync(new URL('./Comms.tsx', import.meta.url), 'utf8');
    expect(layer).toMatch(/useEffect\(\s*\(\)\s*=>\s*\(\)\s*=>\s*disposeCommsLayers\(res\),\s*\[res\]\s*\);/);
  });

  test('a healthy or cut link shows at a selected drone, never at a selected track', () => {
    expect([selectedDroneOf({ kind: 'drone', id: 7 }), selectedDroneOf({ kind: 'track', origin: 7, seq: 1 }), selectedDroneOf(null)]).toEqual([7, null, null]);
  });
});
