import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { DASH_PX } from '../scene/symbolAtlas';
import { EXTENTS, SYMBOLS, cellOf, trackCell } from '../scene/symbolGeometry';
import { SymbolGlyph, glyphGeometry } from './SymbolGlyph';

test("a list's glyph is the map's symbol: the atlas's own shapes, widths and dashes, framed by the symbol's ink (M7; OD22)", () => {
  SYMBOLS.forEach((spec, cell) => {
    const g = glyphGeometry(cell);
    const e = cell * 4;
    expect(g.viewBox.split(' ').map(Number), spec.name).toEqual([20 + EXTENTS[e], 20 + EXTENTS[e + 1], EXTENTS[e + 2] - EXTENTS[e], EXTENTS[e + 3] - EXTENTS[e + 1]]);
    expect(g.paths.filter((p) => !p.attention).map((p) => [p.fill, p.width, p.dash]), spec.name).toEqual(spec.shapes.map((s) => [s.fill, s.width, s.dashed ? DASH_PX : null]));
    expect(g.paths.filter((p) => p.attention).length, spec.name).toBe(spec.attention.length);
    // Every point of every shape, in the atlas's box coordinates.
    expect(g.paths.map((p) => p.d), spec.name).toEqual([...spec.shapes, ...spec.attention].map((s) => s.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') + (s.closed ? 'Z' : '')));
  });
});

test('its ink is a token: a class for friendly and truth, a ramp colour passed in for a track, the attention mark by class; no colour is written', () => {
  const markup = (cell: number, ink: string) => renderToStaticMarkup(createElement(SymbolGlyph, { cell, ink }));
  const drone = markup(cellOf('drone-custody'), 'friendly');
  expect(drone).toMatch(/^<svg class="glyph friendly"/);
  expect(drone).not.toMatch(/style=/);
  expect(markup(cellOf('ghost'), 'truth')).toMatch(/^<svg class="glyph truth"/);
  // An unheld, stale track: dashed at the atlas's dashes, its triangle in the attention class.
  const track = markup(trackCell(false, true, false), '#e8c547');
  expect(track).toMatch(/^<svg class="glyph" style="color:#e8c547"/);
  expect(track).toContain(`stroke-dasharray="${DASH_PX.join(' ')}"`);
  expect(track).toContain('class="attention-mark"');
  // Fills and strokes take the ink through currentColor; strokes keep the atlas's widths at any size.
  for (const m of [drone, track]) {
    expect([...m.matchAll(/(?:fill|stroke)="([^"]+)"/g)].map((x) => x[1]).filter((v) => v !== 'currentColor' && v !== 'none')).toEqual([]);
    expect(m).toContain('vector-effect="non-scaling-stroke"');
  }
});
