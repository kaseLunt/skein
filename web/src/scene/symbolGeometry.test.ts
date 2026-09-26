import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { LINE_PX } from './lineWidths';
import {
  BOX_PX,
  FOOT_MIN_STALK_PX,
  HALO_PX,
  SYMBOLS,
  STROKE_PX,
  type SymbolSpec,
  cellOf,
  droneCell,
  droneState,
  frameSize,
  trackCell,
} from './symbolGeometry';

/** How far below its centre (the sprite's anchor) a symbol's halo reaches, CSS px. */
function reachBelow(spec: SymbolSpec): number {
  let reach = 0;
  for (const s of [...spec.shapes, ...spec.attention]) {
    for (const [, y] of s.points) reach = Math.max(reach, y + s.width / 2 + (spec.halo ? HALO_PX : 0) - BOX_PX / 2);
  }
  return reach;
}

/** How far from its centre a symbol's halo reaches in any direction, CSS px. */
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
      if (spec.name === 'foot') continue; // the stalk's foot: a 4 px dot, not a frame
      const { width, height } = frameSize(spec);
      expect(Math.max(width, height), spec.name).toBeGreaterThanOrEqual(14);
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
        // The ghost's frame is lighter; a high-priority track's second frame is its outer one.
        const role = spec.name === 'ghost' ? 'symbolGhost' : spec.name.endsWith('-high') && i === 1 ? 'symbolHighFrame' : 'symbolStroke';
        expect(s.width, `${spec.name} shape ${i}`).toBe(LINE_PX[role]);
      });
      for (const s of spec.attention) expect(s.width, `${spec.name} attention`).toBe(LINE_PX.symbolStroke);
    }
    expect([STROKE_PX, HALO_PX]).toEqual([LINE_PX.symbolStroke, LINE_PX.symbolHalo]);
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
    // The arch's base is 7 px below the anchor: stroke and halo take its reach to 10 px; the foot's to 5 px.
    expect(frame).toBeCloseTo(10, 6);
    expect(foot).toBeCloseTo(5, 6);
    // At the shortest stalk that shows a foot, a gap of at least 4 px separates the two halos.
    expect(FOOT_MIN_STALK_PX - frame - foot).toBeGreaterThanOrEqual(4);
  });

  test('frames have the 2525 sizes: friendly air 18 × 14, unknown ground 16, installation 16 × 14', () => {
    const size = (name: string) => frameSize(SYMBOLS[cellOf(name)]);
    expect(size('drone-search')).toEqual({ width: 18, height: 14 });
    const t = size('track-held');
    expect(t.width).toBeCloseTo(16, 1);
    expect(t.height).toBeCloseTo(16, 1);
    expect(size('ground-station')).toEqual({ width: 16, height: 14 });
  });

  test('state is fill and stroke, not shape: custody fills, handover dashes, unheld adds the attention mark', () => {
    const s = (i: number) => SYMBOLS[i];
    expect(s(droneCell('search')).shapes[0].fill).toBe(0);
    expect(s(droneCell('custody')).shapes[0].fill).toBeGreaterThan(0);
    expect(s(droneCell('handover')).shapes[0].dashed).toBe(true);
    expect(s(trackCell(true, false, false)).attention).toHaveLength(0);
    expect(s(trackCell(false, false, false)).attention).toHaveLength(1);
    expect(s(trackCell(true, true, false)).shapes[0].dashed).toBe(true);
    expect(s(trackCell(true, false, true)).shapes).toHaveLength(2);
    // The cell arithmetic names the right symbol.
    expect(s(trackCell(false, true, true)).name).toBe('track-unheld-stale-high');
    expect(s(trackCell(true, false, false)).name).toBe('track-held');
    expect(s(cellOf('ghost')).halo).toBe(false);
  });

  test("a drone's activity code names its state; a patrolling drone works its area, hollow like a searcher", () => {
    // Activity codes (skein_engine::frame): 0 idle, 1 patrol, 2 search, 3 custody, 4 handover.
    expect([0, 1, 2, 3, 4, 7].map(droneState)).toEqual(['idle', 'search', 'search', 'custody', 'handover', 'idle']);
  });
});
