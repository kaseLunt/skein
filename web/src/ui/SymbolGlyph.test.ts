import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { LINE_PX } from '../scene/lineWidths';
import { DASH_PX } from '../scene/symbolAtlas';
import { BOX_PX, EXTENTS, SYMBOLS, cellOf, droneCell, trackCell } from '../scene/symbolGeometry';
import { DronesIcon } from './icons';
import { SymbolGlyph, glyphGeometry } from './SymbolGlyph';

test("a list's glyph is the map's symbol: the atlas's own shapes, widths, dashes and open ends, framed by the symbol's ink (M7; OD22)", () => {
  SYMBOLS.forEach((spec, cell) => {
    const g = glyphGeometry(cell);
    const e = cell * 4;
    const c = BOX_PX / 2;
    expect(g.viewBox.split(' ').map(Number), spec.name).toEqual([c + EXTENTS[e], c + EXTENTS[e + 1], EXTENTS[e + 2] - EXTENTS[e], EXTENTS[e + 3] - EXTENTS[e + 1]]);
    expect(g.paths.filter((p) => !p.attention).map((p) => [p.fill, p.width, p.dash, p.closed]), spec.name).toEqual(spec.shapes.map((s) => [s.fill, s.width, s.dashed ? DASH_PX : null, s.closed]));
    expect(g.paths.filter((p) => p.attention).length, spec.name).toBe(spec.attention.length);
    // Every point of every shape, in the atlas's box coordinates.
    expect(g.paths.map((p) => p.d), spec.name).toEqual([...spec.shapes, ...spec.attention].map((s) => s.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') + (s.closed ? 'Z' : '')));
    // No glyph path carries a dash: dashed means planned in 2525D, and no symbol here is (TR1).
    expect(g.paths.every((p) => p.dash === null), spec.name).toBe(true);
  });
});

test("the drone's arch is open at its base with round ends, and the station's block is filled, as the atlas draws them (ruling 1)", () => {
  const arch = glyphGeometry(droneCell('search')).paths[0];
  expect([arch.closed, arch.d.endsWith('Z'), arch.d.includes('Z')]).toEqual([false, false, false]);
  const markup = renderToStaticMarkup(createElement(SymbolGlyph, { cell: droneCell('handover'), ink: 'friendly' }));
  const paths = [...markup.matchAll(/<path [^>]*>/g)].map((m) => m[0]);
  // The arch and both half-arrows of the badge: open, so each ends round, as the atlas's `lineCap` does.
  expect(paths.map((p) => p.includes('stroke-linecap="round"'))).toEqual([true, true, true]);
  // A closed frame keeps the default butt ends: the quatrefoil and the station's rectangle.
  const closed = renderToStaticMarkup(createElement(SymbolGlyph, { cell: trackCell({ held: true, high: false, mark: false }), ink: '#e8c547' }));
  expect(closed).not.toContain('stroke-linecap');
  const block = glyphGeometry(cellOf('ground-station')).paths[1];
  expect([block.fill, block.closed, block.attention]).toEqual([1, true, false]);
  const station = renderToStaticMarkup(createElement(SymbolGlyph, { cell: cellOf('ground-station'), ink: 'friendly' }));
  expect([...station.matchAll(/<path [^>]*>/g)].map((m) => /fill="currentColor"/.test(m[0]))).toEqual([false, true]);
});

test("the rail's Drones icon is the map's arch: open at its base, never closed into a dome (2525D friend air)", () => {
  const d = /<path d="([^"]+)"/.exec(renderToStaticMarkup(createElement(DronesIcon)))![1];
  // One stroke: a leg up, the arc over, a leg down, from the base line back to it; no close, no second stroke along the base.
  expect(/[zZ]/.test(d)).toBe(false);
  expect(d.match(/[a-zA-Z]/g)).toEqual(['M', 'V', 'a', 'v']);
  expect([d.startsWith('M3.5 13.5'), d.endsWith('v6.5')]).toEqual([true, true]);
});

test('its ink is a token: a class for friendly and truth, a ramp colour passed in for a track, the attention mark by class; no colour is written', () => {
  const markup = (cell: number, ink: string) => renderToStaticMarkup(createElement(SymbolGlyph, { cell, ink }));
  const drone = markup(cellOf('drone-custody'), 'friendly');
  expect(drone).toMatch(/^<svg class="glyph friendly"/);
  expect(drone).not.toMatch(/style=/);
  expect(markup(cellOf('ghost'), 'truth')).toMatch(/^<svg class="glyph truth"/);
  // A lost track's row (M1.5c Task 6): the map's hollow square in the alert token, by class.
  const lost = markup(cellOf('lost'), 'alert');
  expect(lost).toMatch(/^<svg class="glyph alert"/);
  expect(lost).not.toMatch(/style=/);
  // An unheld track: solid (no dash, whatever its age), its triangle in the attention class.
  const track = markup(trackCell({ held: false, high: false, mark: true }), '#e8c547');
  expect(track).toMatch(/^<svg class="glyph" style="color:#e8c547"/);
  expect(track).not.toContain('stroke-dasharray');
  expect(track).toContain('class="attention-mark"');
  // Fills and strokes take the ink through currentColor; strokes keep the atlas's widths at any size.
  for (const m of [drone, track]) {
    expect([...m.matchAll(/(?:fill|stroke)="([^"]+)"/g)].map((x) => x[1]).filter((v) => v !== 'currentColor' && v !== 'none')).toEqual([]);
    expect(m).toContain('vector-effect="non-scaling-stroke"');
  }
});

test("a silent drone's glyph (M2a; for Task 9's rows and cards): its own ink by class, the no-contact ring stroked in the attention class at the badge's width with round ends and no fill; a track's triangle stays filled, unstroked", () => {
  const ring = glyphGeometry(droneCell('custody', true)).paths.filter((p) => p.attention);
  expect(ring.map((p) => [p.fill, p.width, p.closed])).toEqual([[0, LINE_PX.badge, false]]);
  const markup = renderToStaticMarkup(createElement(SymbolGlyph, { cell: droneCell('custody', true), ink: 'friendly-silent' }));
  expect(markup).toMatch(/^<svg class="glyph friendly-silent"/);
  expect(markup).not.toMatch(/style=/);
  const [mark] = [...markup.matchAll(/<path class="attention-mark"[^>]*>/g)].map((m) => m[0]);
  expect(['fill="none"', 'stroke="currentColor"', `stroke-width="${LINE_PX.badge}"`, 'stroke-linecap="round"', 'vector-effect="non-scaling-stroke"'].filter((a) => !mark.includes(a))).toEqual([]);
  const [triangle] = [...renderToStaticMarkup(createElement(SymbolGlyph, { cell: trackCell({ held: false, high: false, mark: true }), ink: '#e8c547' })).matchAll(/<path class="attention-mark"[^>]*>/g)].map((m) => m[0]);
  expect([triangle.includes('fill="currentColor"'), triangle.includes('stroke=')]).toEqual([true, false]);
});
