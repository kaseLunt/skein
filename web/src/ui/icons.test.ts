import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { AlertIcon, AttentionIcon, InfoIcon } from './icons';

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
