import { describe, expect, test } from 'vitest';
import { LINE_PX } from './lineWidths';
import { BOX_PX, HALO_PX, SYMBOLS, STROKE_PX, cellOf, droneCell, droneState, frameSize, trackCell } from './symbolGeometry';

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

  test('stroke and halo widths come from LINE_PX, the one place a width is written', () => {
    const widths = new Set<number>(Object.values(LINE_PX));
    expect(STROKE_PX).toBe(LINE_PX.symbolStroke);
    expect(HALO_PX).toBe(LINE_PX.symbolHalo);
    for (const spec of SYMBOLS) {
      for (const s of [...spec.shapes, ...spec.attention]) expect(widths.has(s.width), spec.name).toBe(true);
    }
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
