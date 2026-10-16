import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { AlertIcon, AttentionIcon, InfoIcon, MeshIcon } from './icons';

/** The elements an icon draws, each tag with its attributes. */
function shapes(markup: string): { tag: string; attrs: Record<string, string> }[] {
  return [...markup.matchAll(/<(rect|path|circle|line|polygon|polyline|ellipse)\b([^>]*)\/?>/g)].map(([, tag, body]) => ({
    tag,
    attrs: Object.fromEntries([...body.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v])),
  }));
}

const draw = (icon: typeof AlertIcon, hollow?: boolean) => renderToStaticMarkup(createElement(icon, hollow === undefined ? {} : { hollow }));

test('each level has its own shape as well as its token (ruling 6): Alert a square, Attention a triangle apex up, Info a ring; filled until acknowledged, then hollow', () => {
  // Alert: one 10 px square on the 16 px grid, filled; hollow once acknowledged.
  const square = shapes(draw(AlertIcon));
  expect(square.map((s) => [s.tag, s.attrs.width, s.attrs.height, s.attrs.fill])).toEqual([['rect', '10', '10', 'currentColor']]);
  expect(shapes(draw(AlertIcon, true)).map((s) => [s.tag, s.attrs.fill, s.attrs.stroke])).toEqual([['rect', 'none', 'currentColor']]);
  // Attention: three points, one apex above a level base (the map's own mark; never the diamond, which has four).
  const triangle = shapes(draw(AttentionIcon));
  expect(triangle.map((s) => [s.tag, s.attrs.fill])).toEqual([['path', 'currentColor']]);
  const points = [...triangle[0].attrs.d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)|H(-?[\d.]+)/g)];
  const xy: [number, number][] = [];
  for (const m of points) xy.push(m[3] !== undefined ? [Number(m[3]), xy[xy.length - 1][1]] : [Number(m[1]), Number(m[2])]);
  expect(xy.length).toBe(3);
  const top = Math.min(...xy.map(([, y]) => y));
  const base = xy.filter(([, y]) => y !== top);
  expect([xy.filter(([, y]) => y === top).length, base.length, base[0][1] === base[1][1]]).toEqual([1, 2, true]);
  expect(triangle[0].attrs.d.endsWith('z')).toBe(true);
  expect(shapes(draw(AttentionIcon, true)).map((s) => [s.tag, s.attrs.fill])).toEqual([['path', 'none']]);
  // Info: a ring, never filled, acknowledged or not (a log, never counted).
  for (const hollow of [false, true]) expect(shapes(draw(InfoIcon, hollow)).map((s) => [s.tag, s.attrs.fill])).toEqual([['circle', 'none']]);
  // The ink is the element's own color, which the stylesheet sets per level from its token: shape and token together.
  for (const [icon, level] of [[AlertIcon, 'alert'], [AttentionIcon, 'attention'], [InfoIcon, 'info']] as const) {
    const markup = draw(icon);
    expect(markup, level).toContain(`class="icon severity ${level}"`);
    expect(markup, level).toContain('aria-hidden="true"');
  }
  const css = readFileSync(new URL('./app.css', import.meta.url), 'utf8');
  const ink = (level: string) => new RegExp(`\\.severity\\.${level}\\s*\\{\\s*color:\\s*var\\((--[\\w-]+)\\)`).exec(css)?.[1];
  expect([ink('alert'), ink('attention'), ink('info')]).toEqual(['--alert', '--attention', '--muted']);
});

test('the Mesh icon is the radio glyph: a filled node with two open arcs each side, r 4 and r 7, ±45° about the horizontal, in round-capped 1.5 px strokes, no closed contour, hidden from assistive technology (design batch Q8)', () => {
  const markup = renderToStaticMarkup(createElement(MeshIcon));
  // The stroked set's frame: 1.5 px, round caps, hidden.
  expect(markup).toContain('stroke-width="1.5"');
  expect(markup).toContain('stroke-linecap="round"');
  expect(markup).toContain('aria-hidden="true"');
  const drawn = shapes(markup);
  // The node: one filled disc at the grid's centre.
  const node = drawn.filter((s) => s.tag === 'circle');
  expect(node.map((s) => [s.attrs.cx, s.attrs.cy, s.attrs.r, s.attrs.fill])).toEqual([['8', '8', '1.75', 'currentColor']]);
  // The arcs: four paths, each one open arc (a move and an arc, no close), two each side, and nothing else drawn.
  const arcs = drawn.filter((s) => s.tag === 'path');
  expect([drawn.length, arcs.length]).toEqual([5, 4]);
  const read = arcs.map((s) => {
    const m = /^M(-?[\d.]+) (-?[\d.]+)A([\d.]+) ([\d.]+) 0 0 ([01]) (-?[\d.]+) (-?[\d.]+)$/.exec(s.attrs.d);
    expect(m, s.attrs.d).not.toBeNull();
    const [x0, y0, rx, ry, sweep, x1, y1] = m!.slice(1).map(Number);
    return { x0, y0, rx, ry, sweep, x1, y1, fill: s.attrs.fill };
  });
  expect(read.map((a) => [Math.sign(a.x0 - 8), a.rx])).toEqual([
    [-1, 4],
    [-1, 7],
    [1, 4],
    [1, 7],
  ]);
  for (const a of read) {
    // Round arcs about the node, each from 45° above the horizontal to 45° below it, on its own side.
    const side = Math.sign(a.x0 - 8);
    expect([a.ry, a.x1, a.fill]).toEqual([a.rx, a.x0, undefined]);
    const ends: [number, number, number][] = [
      [a.x0, a.y0, -1],
      [a.x1, a.y1, 1],
    ];
    for (const [x, y, up] of ends) {
      expect(Math.abs(x - (8 + side * a.rx * Math.SQRT1_2)), `r ${a.rx}: x`).toBeLessThan(0.01);
      expect(Math.abs(y - (8 + up * a.rx * Math.SQRT1_2)), `r ${a.rx}: y`).toBeLessThan(0.01);
    }
    // Each runs from its upper end to its lower end bulging away from the node (Task 12b review m-3): the screen's y points
    // down, so the left arcs turn counterclockwise (sweep 0) through 8 − r, and the right ones clockwise (sweep 1) through
    // 8 + r. A flipped flag would curve the arc into the node.
    expect(a.sweep, `r ${a.rx} on side ${side}`).toBe(side > 0 ? 1 : 0);
  }
  // No closed contour, so it can read as no severity shape and no diamond.
  expect(markup).not.toMatch(/z"|Z"|<rect|<polygon/);
});
