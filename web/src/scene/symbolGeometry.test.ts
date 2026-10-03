import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { LINE_PX } from './lineWidths';
import { ATLAS_COLS, ATLAS_SCALE, buildSymbolAtlas } from './symbolAtlas';
import {
  ARCH_BASE_PX,
  BADGE_NE,
  BADGE_NW,
  BADGE_PX,
  BOX_PX,
  EXTENTS,
  FOOT_MIN_STALK_PX,
  HALO_PX,
  HELD_FILL,
  SIDC,
  SYMBOLS,
  STROKE_PX,
  type SymbolSpec,
  cellOf,
  droneCell,
  frameSize,
  trackCell,
} from './symbolGeometry';

/** How far below its center (the sprite's anchor) a symbol's halo reaches, CSS px. */
function reachBelow(spec: SymbolSpec): number {
  let reach = 0;
  for (const s of [...spec.shapes, ...spec.attention]) {
    for (const [, y] of s.points) reach = Math.max(reach, y + s.width / 2 + (spec.halo ? HALO_PX : 0) - BOX_PX / 2);
  }
  return reach;
}

/** How far from its center a symbol's halo reaches in any direction, CSS px. */
function reach(spec: SymbolSpec): number {
  let r = 0;
  for (const s of [...spec.shapes, ...spec.attention]) {
    for (const [x, y] of s.points) r = Math.max(r, Math.hypot(x - BOX_PX / 2, y - BOX_PX / 2) + s.width / 2 + (spec.halo ? HALO_PX : 0));
  }
  return r;
}

describe('symbols (spec §9 rule 2)', () => {
  test('every frame is at least 14 px across, stroked at least 1.5 px, and fits its cell with its halo', () => {
    for (const spec of SYMBOLS) {
      // The stalk's foot: a 4 px dot, not a frame; the lost mark: a 10 px point, not a frame (ruling 4).
      if (spec.name === 'foot' || spec.name === 'lost') continue;
      const { width, height } = frameSize(spec);
      expect(Math.max(width, height), spec.name).toBeGreaterThanOrEqual(14);
    }
    for (const spec of SYMBOLS) {
      for (const s of [...spec.shapes, ...spec.attention]) {
        expect(s.width, spec.name).toBeGreaterThanOrEqual(1.5);
        for (const [x, y] of s.points) {
          const pad = s.width / 2 + (spec.halo ? HALO_PX : 0);
          expect(x - pad, spec.name).toBeGreaterThanOrEqual(0);
          expect(y - pad, spec.name).toBeGreaterThanOrEqual(0);
          expect(x + pad, spec.name).toBeLessThanOrEqual(BOX_PX);
          expect(y + pad, spec.name).toBeLessThanOrEqual(BOX_PX);
        }
      }
    }
    expect(STROKE_PX).toBeGreaterThanOrEqual(2);
  });

  test('each shape is stroked at the LINE_PX width of its role, and symbolGeometry.ts writes no width number', () => {
    for (const spec of SYMBOLS) {
      spec.shapes.forEach((s, i) => {
        // The ghosts' frames have their own widths; a high-priority track's second frame is its outer one; a drone's badge
        // strokes are lighter than its frame.
        const role =
          spec.name === 'ghost' ? 'symbolGhost'
          : spec.name === 'ghost-untracked' ? 'symbolGhostUntracked'
          : spec.name.includes('-high') && i === 1 ? 'symbolHighFrame'
          : spec.name === 'drone-handover' && i > 0 ? 'badge'
          : 'symbolStroke';
        expect(s.width, `${spec.name} shape ${i}`).toBe(LINE_PX[role]);
      });
      for (const s of spec.attention) expect(s.width, `${spec.name} attention`).toBe(LINE_PX.symbolStroke);
    }
    expect([STROKE_PX, HALO_PX]).toEqual([LINE_PX.symbolStroke, LINE_PX.symbolHalo]);
    // The badge's and the untracked ghost's widths (design §4.5; S5: M2a reuses the badge's, never redefines it).
    expect([LINE_PX.badge, LINE_PX.symbolGhostUntracked]).toEqual([1.5, 2.5]);
    // A literal equal to a LINE_PX value would pass the checks above, so read the source: every
    // width, and the stroke and halo constants, name a LINE_PX entry.
    const source = readFileSync(new URL('./symbolGeometry.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(source.match(/\bwidth\s*:\s*[\d.]/g)).toBeNull();
    expect(source).toMatch(/\bSTROKE_PX = LINE_PX\.symbolStroke;/);
    expect(source).toMatch(/\bHALO_PX = LINE_PX\.symbolHalo;/);
  });

  test("a drone's foot is drawn only where it stands clear of the drone's frame, halo to halo", () => {
    const frame = Math.max(...(['search', 'custody', 'handover', 'idle'] as const).map((s) => reachBelow(SYMBOLS[droneCell(s)])));
    const foot = reach(SYMBOLS[cellOf('foot')]);
    // The arch's base is 8.5 px below the anchor: stroke and halo take its reach to 11.5 px; the foot's to 5 px.
    expect(frame).toBeCloseTo(11.5, 6);
    expect(foot).toBeCloseTo(5, 6);
    // At the shortest stalk that shows a foot, a gap of at least 4 px separates the two halos.
    expect(FOOT_MIN_STALK_PX).toBe(21.5);
    expect(FOOT_MIN_STALK_PX - frame - foot).toBeGreaterThanOrEqual(4);
  });

  test('frames have the 2525D sizes: friend air 14 × 17, unknown ground 18, installation 16 wide with its block (rulings 1, 2)', () => {
    const size = (name: string) => frameSize(SYMBOLS[cellOf(name)]);
    expect(size('drone-search')).toEqual({ width: 14, height: 17 });
    const t = size('track-held');
    expect([t.width, t.height].map((v) => Math.round(v * 10) / 10)).toEqual([18, 18]);
    expect(size('ground-station')).toEqual({ width: 16, height: 12 });
  });

  test('state is fill and modifiers, never the stroke: custody fills, handover adds the NW badge, attention the triangle; nothing is dashed (TR1)', () => {
    const s = (i: number) => SYMBOLS[i];
    expect([s(droneCell('search')).shapes[0].fill, s(droneCell('custody')).shapes[0].fill, s(trackCell({ held: true, high: false, mark: false })).shapes[0].fill]).toEqual([0, HELD_FILL, HELD_FILL]);
    expect(HELD_FILL).toBe(0.35);
    expect(s(droneCell('handover')).shapes.slice(1).every((x) => x.points.every(([px, py]) => Math.abs(px - BADGE_NW[0]) <= BADGE_PX / 2 && Math.abs(py - BADGE_NW[1]) <= BADGE_PX / 2))).toBe(true);
    expect([s(trackCell({ held: true, high: false, mark: true })).attention.length, s(trackCell({ held: true, high: false, mark: false })).attention.length]).toEqual([1, 0]);
    expect(SYMBOLS.every((x) => x.shapes.every((sh) => !sh.dashed))).toBe(true);
    expect(s(trackCell({ held: false, high: true, mark: true })).name).toBe('track-unheld-high-mark');
    expect([s(cellOf('ghost')).backed, s(cellOf('ghost-untracked')).shapes[0].fill, s(cellOf('lost')).backed]).toEqual([false, 0.3, false]);
  });

  test('the badge anchors and the handover badge: 10 px boxes at the NW and NE corners, the handover badge filling the NW one (S5)', () => {
    const C = BOX_PX / 2;
    expect([BOX_PX, BADGE_PX, BADGE_NW, BADGE_NE]).toEqual([48, 10, [C - 15, C - 13], [C + 15, C - 13]]);
    // Handover holds the track (make-before-break): its arch is filled as custody's is (ruling 1).
    expect(SYMBOLS[droneCell('handover')].shapes[0].fill).toBe(HELD_FILL);
    // The badge's ink spans its box both ways: two half-arrows, each from one edge to the other.
    const badge = SYMBOLS[droneCell('handover')].shapes.slice(1);
    const xs = badge.flatMap((b) => b.points.map((p) => p[0]));
    const ys = badge.flatMap((b) => b.points.map((p) => p[1]));
    expect([badge.length, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]).toEqual([2, BADGE_PX, BADGE_PX]);
    expect(badge.every((b) => !b.closed)).toBe(true);
    // Only the handover state carries it: the other drones are their frame alone (the idle one with its dot).
    expect((['search', 'custody', 'idle'] as const).map((st) => SYMBOLS[droneCell(st)].shapes.length)).toEqual([1, 1, 2]);
  });

  test('a track cell is 4 + 4·held + 2·high + mark, and names what it draws (S5)', () => {
    for (const held of [false, true]) {
      for (const high of [false, true]) {
        for (const mark of [false, true]) {
          const cell = trackCell({ held, high, mark });
          expect(cell).toBe(4 + (held ? 4 : 0) + (high ? 2 : 0) + (mark ? 1 : 0));
          const spec = SYMBOLS[cell];
          expect([spec.shapes[0].fill, spec.shapes.length, spec.attention.length], spec.name).toEqual([held ? HELD_FILL : 0, high ? 2 : 1, mark ? 1 : 0]);
        }
      }
    }
  });

  test("each cell's extent is the box its ink covers about the anchor, stroke and halo included", () => {
    const extent = (name: string) => Array.from(EXTENTS.subarray(cellOf(name) * 4, cellOf(name) * 4 + 4));
    const close = (name: string, want: number[]) => extent(name).forEach((v, k) => expect(v, `${name} [${k}]`).toBeCloseTo(want[k], 5));
    // The friend-air arch reaches 7 px each side of its anchor and 8.5 px up and down; a 1 px half-stroke and a 2 px halo add 3.
    close('drone-custody', [-10, -11.5, 10, 11.5]);
    // Handover's NW badge: its box 5 px about (−15, −13), a 0.75 px half-stroke and the halo.
    close('drone-handover', [-22.75, -20.75, 10, 11.5]);
    close('track-held', [-12, -12, 12, 12]);
    // A high-priority track's outer frame: 12 px out, a 0.75 px half-stroke and the halo.
    close('track-held-high', [-14.75, -14.75, 14.75, 14.75]);
    // The attention triangle stands above the frame, its halo reaching 23.2 px up.
    expect(extent('track-held-mark')[1]).toBeCloseTo(-23.2, 5);
    close('ground-station', [-11, -10, 11, 8]);
    close('selection', [-17, -17, 17, 17]);
    close('ghost', [-11.75, -11.75, 11.75, 11.75]);
    close('ghost-untracked', [-12.25, -12.25, 12.25, 12.25]);
    close('lost', [-8, -8, 8, 8]);
    // Every cell's ink lies inside its extent, and the extent touches it on every side.
    SYMBOLS.forEach((spec, cell) => {
      const [x0, y0, x1, y1] = EXTENTS.subarray(cell * 4, cell * 4 + 4);
      const reach = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const s of [...spec.shapes, ...spec.attention]) {
        const pad = s.width / 2 + (spec.halo ? HALO_PX : 0);
        for (const [x, y] of s.points) {
          reach.x0 = Math.min(reach.x0, x - BOX_PX / 2 - pad);
          reach.y0 = Math.min(reach.y0, y - BOX_PX / 2 - pad);
          reach.x1 = Math.max(reach.x1, x - BOX_PX / 2 + pad);
          reach.y1 = Math.max(reach.y1, y - BOX_PX / 2 + pad);
        }
      }
      expect([x0, y0, x1, y1].map((v) => Math.round(v * 1000)), spec.name).toEqual(
        [reach.x0, reach.y0, reach.x1, reach.y1].map((v) => Math.round(v * 1000)),
      );
    });
  });
});

/** What a symbol's first shapes draw, read from their geometry alone (2525D Table I): never from the spec's name. */
function familyOf(spec: SymbolSpec): 'friend-air' | 'unknown-ground' | 'friend-installation' | 'other' {
  const s = spec.shapes[0];
  const xs = s.points.map((p) => p[0]);
  const ys = s.points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // An arch: open, taller than wide, both its ends standing on its base.
  if (!s.closed && y1 - y0 > x1 - x0 && s.points[0][1] === y1 && s.points[s.points.length - 1][1] === y1) return 'friend-air';
  // A quatrefoil: closed and lobed, its radius about the center dipping between the lobes by more than a stroke.
  const r = s.points.map(([x, y]) => Math.hypot(x - (x0 + x1) / 2, y - (y0 + y1) / 2));
  if (s.closed && s.points.length > 8 && Math.max(...r) - Math.min(...r) > STROKE_PX) return 'unknown-ground';
  // An installation: a closed rectangle, and a filled block on its top edge's middle, no wider than a third of it.
  const b = spec.shapes[1];
  if (s.closed && s.points.length === 4 && b?.fill === 1) {
    const bx = b.points.map((p) => p[0]);
    const by = b.points.map((p) => p[1]);
    const centered = Math.abs((Math.min(...bx) + Math.max(...bx)) / 2 - (x0 + x1) / 2) < 0.01;
    const onTop = Math.max(...by) <= y0 + STROKE_PX && Math.min(...by) < y0;
    if (centered && onTop && Math.max(...bx) - Math.min(...bx) + STROKE_PX <= (x1 - x0) / 3) return 'friend-installation';
  }
  return 'other';
}

/** The frame each (standard identity, symbol set) of a SIDC names (2525D Table I). */
const FAMILY: Record<string, ReturnType<typeof familyOf>> = { '3:01': 'friend-air', '1:15': 'unknown-ground', '3:20': 'friend-installation' };

test('every symbol with a SIDC draws the frame its identity and symbol set name: simulation context, present and solid, no field out of scope (2525D Appendix A; rulings 1, 2)', () => {
  const coded = SYMBOLS.filter((s) => s.sidc !== null);
  expect(new Set(coded.map((s) => s.sidc))).toEqual(new Set(Object.values(SIDC)));
  for (const spec of coded) {
    const d = spec.sidc!;
    expect(d, spec.name).toMatch(/^\d{20}$/);
    const [version, context, identity, set, status, hq, amplifier, entity, mods] = [d.slice(0, 2), d[2], d[3], d.slice(4, 6), d[6], d[7], d.slice(8, 10), d.slice(10, 16), d.slice(16)];
    // 2525D, and simulation: the context the banner declares; OD23 draws no "S" on the frame.
    expect([version, context], spec.name).toEqual(['10', '2']);
    // Unknown or friend only: no hostile, suspect, joker or faker frame anywhere (the content boundary).
    expect(['1', '3'], spec.name).toContain(identity);
    expect(familyOf(spec), spec.name).toBe(FAMILY[`${identity}:${set}`]);
    // Present, so solid; dashed is status 1, planned, which no symbol here is.
    expect(status, spec.name).toBe(spec.shapes.some((s) => s.dashed) ? '1' : '0');
    // No headquarters, task force or dummy, no amplifier or sector modifier.
    expect([hq, amplifier, mods], spec.name).toEqual(['0', '00', '0000']);
    // An unknown names no entity: the sensors classify nothing, and no vehicle class is claimed.
    if (identity === '1') expect(entity, spec.name).toBe('000000');
  }
  // The evaluator's ghosts, the lost point, the selection ring and the foot are no entity symbols.
  expect(['ghost', 'ghost-untracked', 'lost', 'selection', 'foot'].map((n) => SYMBOLS[cellOf(n)].sidc)).toEqual([null, null, null, null, null]);
});

test('the frames read as 2525D draws them at their size: the arch open at its base, four lobes with notches deeper than a stroke, a block not a bar (rulings 1, 2)', () => {
  const arch = SYMBOLS[droneCell('search')].shapes[0];
  expect([arch.closed, arch.points[0], arch.points[arch.points.length - 1]]).toEqual([false, [BOX_PX / 2 - 7, BOX_PX / 2 + ARCH_BASE_PX], [BOX_PX / 2 + 7, BOX_PX / 2 + ARCH_BASE_PX]]);
  const q = SYMBOLS[trackCell({ held: true, high: false, mark: false })].shapes[0].points.map(([x, y]) => Math.hypot(x - BOX_PX / 2, y - BOX_PX / 2));
  expect(Math.max(...q) - Math.min(...q)).toBeGreaterThan(2.7);
  expect(familyOf(SYMBOLS[cellOf('ground-station')])).toBe('friend-installation');
});

test("the installation's block is exactly 4 × 3 px of ink, its base on the frame stroke's center line: a block, never the 5 × 3 a third would allow (ruling 1)", () => {
  const [frame, block] = SYMBOLS[cellOf('ground-station')].shapes;
  const box = (pts: [number, number][], pad: number) => [Math.min(...pts.map((p) => p[0])) - pad, Math.min(...pts.map((p) => p[1])) - pad, Math.max(...pts.map((p) => p[0])) + pad, Math.max(...pts.map((p) => p[1])) + pad];
  const [x0, y0, x1, y1] = box(block.points, block.width / 2);
  expect([x1 - x0, y1 - y0, block.fill]).toEqual([4, 3, 1]);
  // Its ink stands on the frame's top edge, the stroke's center line, centered on it, 2 px proud of the frame's outer edge.
  const top = Math.min(...frame.points.map((p) => p[1]));
  expect([y1, (x0 + x1) / 2, top - frame.width / 2 - y0]).toEqual([top, BOX_PX / 2, 2]);
});

test('familyOf reads the geometry, not the name: a closed arch, a round track and a bar on the installation read as no frame their SIDC names', () => {
  // Each a wrong frame a regression could draw, its SIDC unchanged: the SIDC test above fails on any of them.
  const drone = SYMBOLS[droneCell('search')];
  const closedArch: SymbolSpec = { ...drone, shapes: [{ ...drone.shapes[0], closed: true }] };
  const track = SYMBOLS[trackCell({ held: false, high: false, mark: false })];
  const circle = track.shapes[0].points.map(([x, y]): [number, number] => {
    const a = Math.atan2(y - BOX_PX / 2, x - BOX_PX / 2);
    return [BOX_PX / 2 + 9 * Math.cos(a), BOX_PX / 2 + 9 * Math.sin(a)];
  });
  const roundTrack: SymbolSpec = { ...track, shapes: [{ ...track.shapes[0], points: circle }] };
  const station = SYMBOLS[cellOf('ground-station')];
  const C = BOX_PX / 2;
  const bar: SymbolSpec = { ...station, shapes: [station.shapes[0], { ...station.shapes[1], points: [[C - 8, C - 7], [C + 8, C - 7], [C + 8, C - 6], [C - 8, C - 6]] }] };
  const named = (spec: SymbolSpec) => FAMILY[`${spec.sidc![3]}:${spec.sidc!.slice(4, 6)}`];
  expect([drone, track, station].map((spec) => familyOf(spec) === named(spec))).toEqual([true, true, true]);
  for (const wrong of [closedArch, roundTrack, bar]) expect(familyOf(wrong), wrong.name).not.toBe(named(wrong));
});

/** Each stroke the atlas makes: whether its path was closed, and the line cap it was stroked with. */
interface Stroke {
  closed: boolean;
  cap: string;
}

/** A 2D context that records every stroke and paints nothing (vitest runs without a canvas). */
function recordingCanvas(strokes: Stroke[]) {
  let closed = false;
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineJoin: 'miter',
    lineCap: 'butt',
    lineWidth: 1,
    globalAlpha: 1,
    scale: () => {},
    clearRect: () => {},
    setLineDash: () => {},
    beginPath: () => (closed = false),
    moveTo: () => {},
    lineTo: () => {},
    closePath: () => (closed = true),
    fill: () => {},
    stroke: () => strokes.push({ closed, cap: ctx.lineCap }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  return { width: 0, height: 0, getContext: () => ctx };
}

test("the atlas strokes an open shape with round ends and a closed one with butt ends, in the frame's pass and the halo's (ruling 1)", () => {
  const strokes: Stroke[] = [];
  vi.stubGlobal('document', { createElement: () => recordingCanvas(strokes) });
  try {
    const atlas = buildSymbolAtlas();
    // Every cell at ATLAS_SCALE pixels per CSS pixel, ATLAS_COLS to a row.
    expect([ATLAS_SCALE, atlas.image.width, atlas.image.height]).toEqual([2, BOX_PX * ATLAS_SCALE * ATLAS_COLS, BOX_PX * ATLAS_SCALE * Math.ceil(SYMBOLS.length / ATLAS_COLS)]);
  } finally {
    vi.unstubAllGlobals();
  }
  // The frame's pass, the halo's (with the attention marks) and the marks' own: every shape's path as the spec says it.
  const want = SYMBOLS.flatMap((s) => [...s.shapes, ...(s.halo ? [...s.shapes, ...s.attention] : []), ...s.attention].map((sh) => sh.closed));
  expect(strokes.map((x) => x.closed)).toEqual(want);
  expect(strokes.map((x) => x.cap)).toEqual(want.map((c) => (c ? 'butt' : 'round')));
  // The open ones: the four arches and the badge's two half-arrows, each in two passes.
  expect(want.filter((c) => !c).length).toBe(2 * (4 + 2));
});
