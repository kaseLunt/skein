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
  type Point,
  type Shape,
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
      // The stalk's foot: a 4 px dot, not a frame; the lost mark: a 10 px point, not a frame (ruling 4); a cell with no
      // shapes, the group anchor (M2a), draws nothing to measure.
      if (spec.name === 'foot' || spec.name === 'lost' || spec.shapes.length === 0) continue;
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
        // The ghosts' frames have their own widths, a drone's ghost the vehicle ghost's (M2a); a high-priority track's second
        // frame is its outer one; a drone's badge strokes are lighter than its frame.
        // The station's mast (M2a) is its one path past the installation's shapes, a badge stroke at the NE anchor.
        // A climbed cell (heal console) is its drone cell with the chevron last, a badge stroke; the rest by the cell's own name.
        const name = spec.name.replace(/-climbed$/, '');
        const role =
          name !== spec.name && i === spec.shapes.length - 1 ? 'badge'
          : spec.name === 'ground-station-mast' && i >= SYMBOLS[cellOf('ground-station')].shapes.length ? 'badge'
          : spec.name === 'ghost' || spec.name === 'drone-ghost' || spec.name === 'jammer-ghost' ? 'symbolGhost'
          : spec.name === 'ghost-untracked' ? 'symbolGhostUntracked'
          : spec.name.includes('-high') && i === 1 ? 'symbolHighFrame'
          : name.endsWith('-degraded-plain') && i >= SYMBOLS[droneCell(name.slice(6).split('-')[0] as 'search' | 'custody' | 'handover' | 'idle')].shapes.length ? 'badge'
          : name.startsWith('drone-handover') && i > 0 ? 'badge'
          : 'symbolStroke';
        expect(s.width, `${spec.name} shape ${i}`).toBe(LINE_PX[role]);
      });
      // The no-contact badge is a badge stroke in the mark channel (M2a); the triangle stays `symbolStroke`.
      const cell = spec.name.replace(/-climbed$/, '');
      for (const s of spec.attention) expect(s.width, `${spec.name} attention`).toBe(cell.endsWith('-silent') || cell.endsWith('-degraded-attention') ? LINE_PX.badge : LINE_PX.symbolStroke);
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

  test('each drone state has a silent cell: the same frame, fill and NW badge, the no-contact badge (one broken ring) in the mark channel at the NE anchor, inside the cell', () => {
    for (const state of ['search', 'custody', 'handover', 'idle'] as const) {
      const [heard, silent] = [SYMBOLS[droneCell(state)], SYMBOLS[droneCell(state, true)]];
      expect(silent.shapes).toEqual(heard.shapes);
      // One open arc: a ring with a gap, never a slash, a chord or a second stroke (M1.5c's content-boundary rule).
      expect(silent.attention.length).toBe(1);
      const [ring] = silent.attention;
      expect(ring.closed).toBe(false);
      expect(ring.points.length).toBeGreaterThan(3);
      const r = (BADGE_PX - LINE_PX.badge) / 2;
      expect(ring.points.every((p) => Math.abs(Math.hypot(p[0] - BADGE_NE[0], p[1] - BADGE_NE[1]) - r) < 1e-6)).toBe(true);
      // The gap is about 60 degrees, centered on the upper right (screen y down: -45 degrees), and no point lies inside it.
      const ang = (p: Point) => (Math.atan2(p[1] - BADGE_NE[1], p[0] - BADGE_NE[0]) * 180) / Math.PI;
      expect(ring.points.some((p) => ang(p) > -75 + 1e-6 && ang(p) < -15 - 1e-6)).toBe(false);
      const [a0, a1] = [ang(ring.points[0]), ang(ring.points[ring.points.length - 1])];
      expect(Math.abs(a0 - -15)).toBeLessThan(1e-6);
      expect(Math.abs(a1 - -75)).toBeLessThan(1e-6);
      const xs = silent.attention.flatMap((s) => s.points.map((p) => p[0]));
      const ys = silent.attention.flatMap((s) => s.points.map((p) => p[1]));
      // The ink box, its stroke included, is the badge's (the 7.5 degree steps hit every axis, so its box is the full ring's: BADGE_PX − the stroke across).
      expect(Math.max(...xs) - Math.min(...xs) + LINE_PX.badge).toBeCloseTo(BADGE_PX, 1);
      expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(BADGE_NE[0], 1);
      expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(BADGE_NE[1], 1);
      const e = EXTENTS.subarray(droneCell(state, true) * 4, droneCell(state, true) * 4 + 4);
      expect([...e].every((v) => Math.abs(v) <= BOX_PX / 2)).toBe(true);
    }
  });

  test("the station's mast cell: the installation's shapes and one path more, a stalk up to a 3 px ring in the NE slot, in the frame's ink at the badge stroke; never a bare stroke (U12; S5)", () => {
    const [plain, mast] = [SYMBOLS[cellOf('ground-station')], SYMBOLS[cellOf('ground-station-mast')]];
    expect([mast.sidc, mast.halo, mast.backed, mast.attention]).toEqual([SIDC.station, true, true, []]);
    // The installation's frame and block, unchanged, then exactly one shape more.
    expect(mast.shapes.length).toBe(plain.shapes.length + 1);
    expect(mast.shapes.slice(0, plain.shapes.length)).toEqual(plain.shapes);
    const path = mast.shapes[plain.shapes.length];
    expect([path.closed, path.fill, path.dashed, path.width]).toEqual([false, 0, false, LINE_PX.badge]);
    // One open path of more than two points, not on one line (M1.5c's collinearity rule rejects a bare stalk).
    expect(path.points.length).toBeGreaterThan(2);
    const [a, b] = [path.points[0], path.points[path.points.length - 1]];
    const off = path.points.map(([x, y]) => Math.abs((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]));
    expect(Math.max(...off)).toBeGreaterThan(1);
    // The stalk's foot 5 px below the anchor, straight up to the ring's bottom, then once around the ring (r 1.5 about 3.5 px
    // above the anchor), ending where it began: a stalk `BADGE_PX` tall with a 3 px ring at its top.
    const [x, y] = BADGE_NE;
    expect(path.points.slice(0, 2)).toEqual([
      [x, y + 5],
      [x, y - 2],
    ]);
    const ring = path.points.slice(1);
    expect(ring.length).toBe(25);
    expect(ring.every(([px, py]) => Math.abs(Math.hypot(px - x, py - (y - 3.5)) - 1.5) < 1e-9)).toBe(true);
    expect(ring[ring.length - 1][0]).toBeCloseTo(x, 9);
    expect(ring[ring.length - 1][1]).toBeCloseTo(y - 2, 9);
    const ys = path.points.map((p) => p[1]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(BADGE_PX, 9);
    // Its ink box, the stroke's half-width about each point, inside the NE badge's box with its stroke (`slotBox('ne')`).
    const h = BADGE_PX / 2 + LINE_PX.badge;
    const w = path.width / 2;
    expect(path.points.every(([px, py]) => px - w >= x - h && px + w <= x + h && py - w >= y - h && py + w <= y + h)).toBe(true);
  });

  test("Truth's drone ghost: the drones' friend-air arch, hollow and solid at the vehicle ghost's width, haloed and unbacked, no badge and no SIDC (U1; S5)", () => {
    const [ghost, drone] = [SYMBOLS[cellOf('drone-ghost')], SYMBOLS[droneCell('search')]];
    expect([ghost.attention, ghost.halo, ghost.backed, ghost.sidc]).toEqual([[], true, false, null]);
    expect(ghost.shapes).toHaveLength(1);
    const [arch] = ghost.shapes;
    // The drone's own arch, point for point, open at its base: read by its geometry as friend air (2525D Table I).
    expect(arch.points).toEqual(drone.shapes[0].points);
    expect([arch.closed, arch.fill, arch.dashed, arch.width]).toEqual([false, 0, false, LINE_PX.symbolGhost]);
    expect(familyOf(ghost)).toBe('friend-air');
    // The arch's 7 px each side and 8.5 px up and down, a 0.75 px half-stroke and the halo.
    const e = Array.from(EXTENTS.subarray(cellOf('drone-ghost') * 4, cellOf('drone-ghost') * 4 + 4));
    [-9.75, -11.25, 9.75, 11.25].forEach((v, k) => expect(e[k], `[${k}]`).toBeCloseTo(v, 5));
    // M2a appends after the lost point, so no earlier cell index moves: the drone ghost last (Task 10).
    expect(SYMBOLS.slice(cellOf('lost') + 1, cellOf('jammer-ghost')).map((s) => s.name)).toEqual([
      'drone-search-silent',
      'drone-custody-silent',
      'drone-handover-silent',
      'drone-idle-silent',
      'group-anchor',
      'ground-station-mast',
      'drone-ghost',
    ]);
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
    // A cell with no points covers nothing: the group anchor's box is its anchor (M2a), never infinities.
    expect(extent('group-anchor')).toEqual([0, 0, 0, 0]);
    // Every cell's ink lies inside its extent, and the extent touches it on every side.
    SYMBOLS.forEach((spec, cell) => {
      if (spec.shapes.length === 0 && spec.attention.length === 0) return;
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

/** A shape's bounding box of stroke center lines: x0, x1, y0, y1. */
function boxOf(points: Point[]): [number, number, number, number] {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
}

/** The reflex (concave) corners of a closed outline: where it turns against its own winding. A convex outline has none. */
function reflexCorners(points: Point[]): number[] {
  const n = points.length;
  const area = points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % n][1] - points[(i + 1) % n][0] * y, 0);
  return points.flatMap((b, i) => {
    const [a, c] = [points[(i + n - 1) % n], points[(i + 1) % n]];
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    return turn * Math.sign(area) < -1e-9 ? [i] : [];
  });
}

/** Whether a closed shape is a rectangle on the axes: four distinct corners of its own box, each edge horizontal or vertical. */
function isRectangle(s: Shape): boolean {
  const [x0, x1, y0, y1] = boxOf(s.points);
  const corners = s.points.every(([x, y]) => (x === x0 || x === x1) && (y === y0 || y === y1)) && new Set(s.points.map((p) => p.join())).size === 4;
  return s.closed && s.points.length === 4 && corners && s.points.every((a, i) => a[0] === s.points[(i + 1) % 4][0] || a[1] === s.points[(i + 1) % 4][1]);
}

/**
 * What a symbol's first shapes draw, read from their geometry alone (2525D Table I): never from the spec's name. Each family
 * is recognized by what makes it, so a frame of another shape in the same box reads as `other` (I-2):
 * - friend air: an upright arch. Open, its feet at its box's bottom corners, legs straight up to a semicircle whose every
 *   point lies on one circle (within 0.01 px) spanning the box's width and reaching its top;
 * - unknown ground: a quatrefoil. Closed, its four farthest reaches on the axes, and exactly four concave notches, one on
 *   each diagonal at the least radius, deeper than a stroke. A convex outline (a square, a diamond, a circle) has none;
 * - friend installation: a rectangle on the axes, wider than tall (a square is the neutral frame), and a filled rectangle
 *   centered on its top edge, its ink standing on the edge's center line, no wider than a third of it.
 */
function familyOf(spec: SymbolSpec): 'friend-air' | 'unknown-ground' | 'friend-installation' | 'other' {
  const s = spec.shapes[0];
  const pts = s.points;
  const [x0, x1, y0, y1] = boxOf(pts);
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  if (!s.closed && pts.length >= 10) {
    const arc = pts.slice(1, -1);
    const [cx, cy, r] = [(x0 + x1) / 2, arc[0][1], (x1 - x0) / 2];
    const feet = near(pts[0][0], x0) && pts[0][1] === y1 && near(pts[pts.length - 1][0], x1) && pts[pts.length - 1][1] === y1;
    const legs = near(arc[0][0], x0) && near(arc[arc.length - 1][0], x1) && near(arc[arc.length - 1][1], cy) && y1 - cy > 0;
    const semicircle = arc.every(([x, y]) => near(Math.hypot(x - cx, y - cy), r) && y <= cy + 0.01) && near(y0, cy - r);
    if (feet && legs && semicircle && y1 - y0 > x1 - x0) return 'friend-air';
  }
  if (s.closed && pts.length >= 16) {
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    const radius = pts.map(([x, y]) => Math.hypot(x - cx, y - cy));
    const [rMin, rMax] = [Math.min(...radius), Math.max(...radius)];
    const degrees = (i: number) => ((Math.atan2(pts[i][1] - cy, pts[i][0] - cx) * 180) / Math.PI + 360) % 360;
    const nearest = (deg: number) => pts.reduce((best, _, i) => (Math.abs(degrees(i) - deg) < Math.abs(degrees(best) - deg) ? i : best), 0);
    const lobes = [0, 90, 180, 270].every((deg) => near(radius[nearest(deg)], rMax));
    const notches = reflexCorners(pts);
    const diagonals = notches.map((i) => Math.round(degrees(i))).sort((a, b) => a - b);
    const deep = notches.every((i) => near(radius[i], rMin)) && rMax - rMin > STROKE_PX;
    if (lobes && notches.length === 4 && diagonals.join() === '45,135,225,315' && deep) return 'unknown-ground';
  }
  const b = spec.shapes[1];
  if (isRectangle(s) && x1 - x0 > 1.2 * (y1 - y0) && b !== undefined && isRectangle(b) && b.fill === 1) {
    const [bx0, bx1, , by1] = boxOf(b.points);
    const centered = near((bx0 + bx1) / 2, (x0 + x1) / 2);
    const onTop = near(by1 + b.width / 2, y0);
    if (centered && onTop && bx1 - bx0 + b.width <= (x1 - x0) / 3) return 'friend-installation';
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
  // The evaluator's ghosts (a vehicle's and a drone's, M2a), the lost point, the selection ring, the foot and the group anchor
  // are no entity symbols.
  expect(['ghost', 'ghost-untracked', 'drone-ghost', 'lost', 'selection', 'foot', 'group-anchor'].map((n) => SYMBOLS[cellOf(n)].sidc)).toEqual([null, null, null, null, null, null, null]);
});

test('the frames read as 2525D draws them at their size: the arch open at its base, four lobes with notches 2.8 px deep, a block not a bar (rulings 1, 2)', () => {
  const arch = SYMBOLS[droneCell('search')].shapes[0];
  expect([arch.closed, arch.points[0], arch.points[arch.points.length - 1]]).toEqual([false, [BOX_PX / 2 - 7, BOX_PX / 2 + ARCH_BASE_PX], [BOX_PX / 2 + 7, BOX_PX / 2 + ARCH_BASE_PX]]);
  const q = SYMBOLS[trackCell({ held: true, high: false, mark: false })].shapes[0].points.map(([x, y]) => Math.hypot(x - BOX_PX / 2, y - BOX_PX / 2));
  // The notch is ruled at 2.8 px (lobe centers ±4.6, radius 4.4: 2.78 sampled at 45°), pinned both ways: shallower reads as a
  // circle at 18 px, deeper as four separate rings.
  expect(Math.abs(Math.max(...q) - Math.min(...q) - 2.78)).toBeLessThan(0.05);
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

/** `n` points along each edge of the closed polygon `corners`, from each corner on: a straight-sided outline sampled densely. */
function dense(corners: Point[], n = 24): Point[] {
  return corners.flatMap((a, e) => {
    const b = corners[(e + 1) % corners.length];
    return Array.from({ length: n }, (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
}

test('familyOf reads the geometry, not the name: wrong frames in the right size read as no frame their SIDC names (I-2)', () => {
  // Each a wrong frame a regression could draw, its SIDC unchanged: the SIDC test above fails on any of them.
  const C = BOX_PX / 2;
  const drone = SYMBOLS[droneCell('search')];
  const track = SYMBOLS[trackCell({ held: false, high: false, mark: false })];
  const station = SYMBOLS[cellOf('ground-station')];
  const as = (spec: SymbolSpec, points: Point[], closed: boolean, name: string): SymbolSpec => ({ ...spec, name, shapes: [{ ...spec.shapes[0], points, closed }, ...spec.shapes.slice(1)] });
  const circle = track.shapes[0].points.map(([x, y]): Point => {
    const a = Math.atan2(y - C, x - C);
    return [C + 9 * Math.cos(a), C + 9 * Math.sin(a)];
  });
  const wrong: SymbolSpec[] = [
    // Friend air: the arch closed at its base; an open box with square shoulders; an inverted V. Each 14 × 17, its ends on
    // the base.
    as(drone, drone.shapes[0].points, true, 'closed arch'),
    as(drone, [[C - 7, C + 8.5], [C - 7, C - 8.5], [C + 7, C - 8.5], [C + 7, C + 8.5]], false, 'open box'),
    as(drone, [[C - 7, C + 8.5], [C, C - 8.5], [C + 7, C + 8.5]], false, 'inverted V'),
    // Unknown ground: a circle; a square (2525's neutral frame) and a diamond (the hostile frame), each 18 px and sampled
    // as densely as the quatrefoil.
    as(track, circle, true, 'circle'),
    as(track, dense([[C - 9, C - 9], [C + 9, C - 9], [C + 9, C + 9], [C - 9, C + 9]]), true, 'dense square'),
    as(track, dense([[C, C - 9], [C + 9, C], [C, C + 9], [C - 9, C]]), true, 'dense diamond'),
    // Friend installation: a bar for its block; its frame a square (neutral) with the block.
    { ...station, name: 'bar', shapes: [station.shapes[0], { ...station.shapes[1], points: [[C - 8, C - 7], [C + 8, C - 7], [C + 8, C - 6], [C - 8, C - 6]] }] },
    as(station, [[C - 8, C - 5], [C + 8, C - 5], [C + 8, C + 11], [C - 8, C + 11]], true, 'square frame'),
  ];
  const named = (spec: SymbolSpec) => FAMILY[`${spec.sidc![3]}:${spec.sidc!.slice(4, 6)}`];
  expect([drone, track, station].map((spec) => familyOf(spec) === named(spec))).toEqual([true, true, true]);
  expect(wrong.map((w) => [w.name, familyOf(w)])).toEqual(wrong.map((w) => [w.name, 'other']));
});

test('the lost mark is a hollow square, 10 px on a side, about the anchor: a point, never a diamond, never crossed (ruling 4; the content boundary)', () => {
  const spec = SYMBOLS[cellOf('lost')];
  expect([spec.shapes.length, spec.attention.length, spec.backed, spec.sidc]).toEqual([1, 0, false, null]);
  const [sq] = spec.shapes;
  expect([sq.closed, sq.fill, sq.dashed, sq.points.length]).toEqual([true, 0, false, 4]);
  // Each edge horizontal or vertical and 10 px long, each corner 5 px from the anchor both ways: a square on the axes.
  const edges = sq.points.map((a, i) => [a, sq.points[(i + 1) % 4]]);
  expect(edges.map(([a, b]) => [a[0] === b[0] || a[1] === b[1], Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1])])).toEqual(Array(4).fill([true, 10]));
  expect(sq.points.map(([x, y]) => [Math.abs(x - BOX_PX / 2), Math.abs(y - BOX_PX / 2)])).toEqual(Array(4).fill([5, 5]));
});

/** Whether a closed outline is a diamond, any rhombus on the axes (2525's hostile frame): each point on |dx|/hw + |dy|/hh = 1. */
function isDiamond(points: Point[]): boolean {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [cx, cy, hw, hh] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, (Math.max(...xs) - Math.min(...xs)) / 2, (Math.max(...ys) - Math.min(...ys)) / 2];
  return points.every(([x, y]) => Math.abs(Math.abs(x - cx) / hw + Math.abs(y - cy) / hh - 1) < 0.02);
}

/** Whether segments ab and cd cross at a point inside both: touching at an end, or running along each other, is no crossing. */
function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/**
 * Whether every point of a shape lies within a tenth of its length of one line, the line through its two farthest-apart
 * points: a slash however many points it has, closed, bent or drawn as a sliver, which its stroke draws as one straight
 * bar (Task 3 re-review m-7; Task 4 review m-2). Relative, so it scales with the stroke: slashes spread 0.04 of their length
 * at most, the thinnest real outline 0.30 (a handover half-arrow). Points that all coincide count too.
 */
function onOneLine(points: Point[]): boolean {
  let [a, b] = [points[0], points[0]];
  for (const p of points) for (const q of points) if (Math.hypot(q[0] - p[0], q[1] - p[1]) > Math.hypot(b[0] - a[0], b[1] - a[1])) [a, b] = [p, q];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  // Each point's distance from the line, |cross| / len, against 0.1 × len.
  return points.every(([x, y]) => Math.abs((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) <= 0.1 * len * len);
}

/** Every segment a cell strokes: each shape's and mark's, a closed one's closing segment included. */
function segmentsOf(spec: SymbolSpec): [Point, Point][] {
  return [...spec.shapes, ...spec.attention].flatMap((s) => strokesOf(s));
}

/** The segments one shape strokes, a closed one's closing segment included. */
function strokesOf(s: Shape): [Point, Point][] {
  const n = s.points.length;
  return Array.from({ length: s.closed ? n : n - 1 }, (_, i): [Point, Point] => [s.points[i], s.points[(i + 1) % n]]);
}

/** Whether `p` lies inside the polygon `points` (closed back to its first point), by the even-odd rule. */
function inPolygon(points: Point[], [px, py]: Point): boolean {
  return points.reduce((odd, a, i) => {
    const b = points[(i + 1) % points.length];
    return a[1] > py !== b[1] > py && px < a[0] + ((py - a[1]) * (b[0] - a[0])) / (b[1] - a[1]) ? !odd : odd;
  }, false);
}

/**
 * The chords a cell strokes (Task 4 review m-3): each segment at least 4 px long whose midpoint, stepped both half-strokes
 * to either side, lies inside an outline of the cell (any shape or mark of three points or more, an open one closed along
 * its ends, as its fill is). A slash across a frame or a ring, though it touches the ring only at its ends or belongs to the
 * ring's own path (traced twice, it cancels out of the even-odd inside). An outline's own edge has its inside on one side
 * only, a stroke hugging an edge steps over it, and a mark outside a frame (a mast) is inside none.
 */
function chordsOf(spec: SymbolSpec): string[] {
  const shapes = [...spec.shapes, ...spec.attention];
  return shapes.flatMap((s, si) =>
    strokesOf(s).flatMap(([a, b], i) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 4) return [];
      const m: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const [nx, ny] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
      const across = shapes.some((o) => {
        const gap = o.width / 2 + s.width / 2;
        return o.points.length >= 3 && [1, -1].every((k) => inPolygon(o.points, [m[0] + k * nx * gap, m[1] + k * ny * gap]));
      });
      return across ? [`${spec.name} shape ${si} segment ${i}`] : [];
    }),
  );
}

test('the content boundary over every cell: no diamond, no X or slash, no two strokes that cross (2525D: the hostile frame; destroyed and damaged)', () => {
  const C = BOX_PX / 2;
  // The checks see what they must: a 4-point diamond and a dense one, a square crossed corner to corner, a slash across a
  // quatrefoil; and pass a square on the axes.
  expect([isDiamond([[C, C - 5], [C + 5, C], [C, C + 5], [C - 5, C]]), isDiamond(dense([[C, C - 9], [C + 9, C], [C, C + 9], [C - 9, C]])), isDiamond([[C - 5, C - 5], [C + 5, C - 5], [C + 5, C + 5], [C - 5, C + 5]])]).toEqual([true, true, false]);
  const lost = SYMBOLS[cellOf('lost')];
  const crossed: SymbolSpec = { ...lost, shapes: [...lost.shapes, { ...lost.shapes[0], points: [[C - 5, C - 5], [C + 5, C + 5]] }, { ...lost.shapes[0], points: [[C + 5, C - 5], [C - 5, C + 5]] }] };
  const slashed = segmentsOf(SYMBOLS[trackCell({ held: true, high: false, mark: false })]).concat([[[C - 12, C + 12], [C + 12, C - 12]]]);
  const anyCross = (segs: [Point, Point][]) => segs.some(([a, b], i) => segs.slice(i + 1).some(([c, d]) => crosses(a, b, c, d)));
  expect([anyCross(segmentsOf(crossed)), anyCross(slashed), anyCross(segmentsOf(lost))]).toEqual([true, true, false]);
  // A slash that touches no other stroke crosses nothing, so it is read by its geometry: every point on one line (m-7). The
  // closed three-point slash inside the selection ring crosses no stroke and is still caught, as are a bare segment, a
  // densely sampled one, ones bent 0.4, 0.71 and 0.85 px, a closed sliver 1 px wide and a point (spread 0.04 of the length
  // at most; Task 4 review m-2). The rule is a tenth of the length: a triangle 0.09 as tall as it is long is a line, one
  // 0.11 tall is not. The thinnest real outlines are not: a handover half-arrow (0.30), the station's 2 × 1 block (0.40),
  // the lost square.
  const ring = SYMBOLS[cellOf('selection')];
  const ringSlashed: SymbolSpec = { ...ring, shapes: [...ring.shapes, { ...ring.shapes[0], points: [[C - 8, C + 8], [C, C], [C + 8, C - 8]] }] };
  expect([ringSlashed.shapes[1].closed, anyCross(segmentsOf(ringSlashed)), ringSlashed.shapes.some((s) => onOneLine(s.points))]).toEqual([true, false, true]);
  const slashes: Point[][] = [
    [[C - 8, C + 8], [C + 8, C - 8]],
    dense([[C - 8, C + 8], [C + 8, C - 8]]),
    [[C - 8, C + 8], [C + 0.28, C + 0.28], [C + 8, C - 8]],
    [[C - 8, C + 8], [C + 0.5, C + 0.5], [C + 8, C - 8]],
    [[C - 8, C + 8], [C + 0.6, C + 0.6], [C + 8, C - 8]],
    [[C - 8, C + 8], [C, C], [C + 8, C - 8], [C + 8.7, C - 7.3], [C - 7.3, C + 8.7]],
    [[C, C], [C, C], [C, C]],
    [[C - 10, C], [C, C + 1.8], [C + 10, C]],
  ];
  expect(slashes.map(onOneLine)).toEqual(slashes.map(() => true));
  expect(onOneLine([[C - 10, C], [C, C + 2.2], [C + 10, C]])).toBe(false);
  expect([SYMBOLS[droneCell('handover')].shapes[1], SYMBOLS[cellOf('ground-station')].shapes[1], lost.shapes[0]].map((s) => onOneLine(s.points))).toEqual([false, false, false]);
  // A slash inside a larger shape is neither a line nor a crossing: a ring traced with its own diameter in one closed path
  // touches the ring at two vertices only (m-3). The chord check reads it, as it reads a ring with a slash of its own (a
  // slashed badge at the NE anchor) and a slash across the arch.
  const at = (cx: number, cy: number, r: number, n: number) => Array.from({ length: n }, (_, k): Point => [cx + r * Math.cos((2 * Math.PI * k) / n), cy + r * Math.sin((2 * Math.PI * k) / n)]);
  const disc = at(C, C, 10, 48);
  const oneShape: SymbolSpec = { ...ring, name: 'ring and diameter', shapes: [{ ...ring.shapes[0], points: [...disc.slice(6), ...disc.slice(0, 7), disc[30]] }] };
  expect([anyCross(segmentsOf(oneShape)), onOneLine(oneShape.shapes[0].points), chordsOf(oneShape).length > 0]).toEqual([false, false, true]);
  const badge = at(BADGE_NE[0], BADGE_NE[1], (BADGE_PX - LINE_PX.badge) / 2, 24);
  const d = ((BADGE_PX - LINE_PX.badge) / 2) * Math.SQRT1_2;
  const search = SYMBOLS[droneCell('search')];
  const badged: SymbolSpec = { ...search, name: 'slashed badge', shapes: [...search.shapes, { ...search.shapes[0], points: badge, closed: true, width: LINE_PX.badge }, { ...search.shapes[0], points: [[BADGE_NE[0] - d, BADGE_NE[1] - d], [BADGE_NE[0] + d, BADGE_NE[1] + d]], width: LINE_PX.badge }] };
  const custody = SYMBOLS[droneCell('custody')];
  const archSlashed: SymbolSpec = { ...custody, name: 'arch slashed', shapes: [...custody.shapes, { ...custody.shapes[0], points: [[C - 4, C + 5], [C + 4, C - 5], [C + 4.5, C - 4]] }] };
  expect([badged, archSlashed].map((spec) => chordsOf(spec).length > 0)).toEqual([true, true]);
  for (const spec of SYMBOLS) {
    for (const s of [...spec.shapes, ...spec.attention]) {
      // No slash, nor one stroke of an X: no shape whose points all lie on one line, whether two of them or many (m-7).
      expect(onOneLine(s.points), `${spec.name}: a slash`).toBe(false);
      // Every closed four-point outline stands on the axes, so none is a diamond; and no closed outline of any sampling
      // reads as one.
      if (s.closed && s.points.length === 4) expect(s.points.every((a, i) => a[0] === s.points[(i + 1) % 4][0] || a[1] === s.points[(i + 1) % 4][1]), `${spec.name}: a tilted quadrilateral`).toBe(true);
      if (s.closed) expect(isDiamond(s.points), `${spec.name}: a diamond`).toBe(false);
    }
    // No two strokes of one cell cross, its marks and badges included: no X across a frame.
    expect(anyCross(segmentsOf(spec)), `${spec.name}: strokes that cross`).toBe(false);
    // No stroke runs across the inside of an outline: no slash through a frame, a badge or a ring (m-3).
    expect(chordsOf(spec), `${spec.name}: a chord`).toEqual([]);
  }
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
  // The open ones, each in two passes: the four arches and the handover badge's two half-arrows, each in the frame's pass and
  // the halo's; the silent cells' four arches and two half-arrows, the same; and their four no-contact rings, an attention
  // mark, stroked in the halo's pass and its own (M2a); the station's mast, one open path, in the frame's pass and the
  // halo's (M2a Task 8); and the drone ghost's arch, the same (M2a Task 10).
  // The climbed cells (heal console), every drone cell again with its chevron: sixteen arches, the four handover cells' two
  // half-arrows, the four silent cells' rings, the eight degraded cells' waves, and sixteen chevrons, each in two passes.
  expect(want.filter((c) => !c).length).toBe(2 * (4 + 2 + 4 + 2 + 4 + 1 + 1 + 1 + 8 + 4 + 8) + 2 * (16 + 8 + 4 + 8 + 16));
});
