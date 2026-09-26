import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { LINE_PX } from './scene/lineWidths';
import { COLORS, CONTOUR_ALPHA, HALO_ALPHA, STALE_S, trackColorInto } from './scene/palette';
import { contrast, over, parseHex } from './ui/contrast';

/*
 * The automated readability checks of spec §9 that need no browser: colour discipline, contrast
 * of every text and symbol colour, line widths, one type family and the smallest type size.
 */

const SRC = fileURLToPath(new URL('.', import.meta.url));
const read = (path: string) => readFileSync(join(SRC, path), 'utf8');
/** `path` as a failure message names it: relative to src/, with forward slashes. */
const shown = (path: string) => relative(SRC, join(SRC, path)).replaceAll('\\', '/');

function sources(dir: string): string[] {
  return readdirSync(join(SRC, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(SRC, path)).isDirectory()) return name === 'wasm' || name === 'fixtures' ? [] : sources(path);
    return /\.(ts|tsx|css)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

/** The custom properties declared in `app.css`'s `:root`, and the rest of the file. */
function cssTokens(): { tokens: Record<string, string>; rest: string } {
  const css = read('ui/app.css');
  const m = /:root\s*{([^}]*)}/.exec(css);
  if (!m) throw new Error('app.css has no :root block');
  const tokens: Record<string, string> = {};
  for (const [, name, value] of m[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) tokens[name] = value.trim();
  return { tokens, rest: css.replace(m[0], '') };
}

const hex = (name: keyof typeof COLORS) => parseHex(COLORS[name]);

/**
 * The smallest CSS line width, px, and it must be whole: browsers snap border widths down to
 * whole device pixels, so a 1.5 px border draws as 1 px at DPR 1.
 */
const MIN_CSS_LINE_PX = 2;

/** Border and outline properties that take a length but draw no line. */
const NOT_A_LINE = /radius|spacing|offset/i;
/** A non-zero CSS length, or a width keyword. */
const CSS_LENGTH = /(?<![\w.-])(?:\d*\.\d*[1-9]|[1-9]\d*(?:\.\d+)?)(?:px|em|rem|pt|pc|ch|ex|vh|vw|vmin|vmax|mm|cm|in)\b|(?<![\w-])(?:thin|medium|thick)(?![\w-])/i;
/** Line widths written as literals: LineMaterial's and canvas `lineWidth`, SVG strokes, wide-line styles. */
const LITERAL_WIDTHS = [
  /\blinewidth\s*[:=]\s*[\d.]/gi,
  /\bstrokeWidth\s*(?:=\s*\{?|:)\s*['"]?[\d.]/g,
  /\bstroke-width\b['"]?\s*[:=,]\s*['"]?[\d.]/gi,
  /\bwidthPx\s*:\s*[\d.]/g,
];
/** A border or outline declaration in CSS or a JSX style object, with its value. */
const BORDER_DECL = /(?<![\w-])((?:border|outline)[\w-]*)\s*:\s*('[^'\n]*'|"[^"\n]*"|`[^`]*`|[^;}\n]*)/gi;
/** A `--line-*` width token defined (or given a fallback) where it may not be. */
const LINE_TOKEN_DEF = /--line-[\w-]+['"]?\s*[:,][^;)\n]*/g;

/**
 * Every place `text` writes a line width that does not come from `LINE_PX` or an app.css `:root`
 * `--line-*` token. `lengthTokens` are the `:root` properties whose value is a length.
 */
function strayWidths(text: string, lengthTokens: Record<string, string>): string[] {
  const found: string[] = [];
  for (const re of LITERAL_WIDTHS) for (const m of text.matchAll(re)) found.push(m[0]);
  for (const m of text.matchAll(BORDER_DECL)) {
    const [decl, prop, raw] = m;
    if (NOT_A_LINE.test(prop)) continue;
    const quoted = /^['"`]/.test(raw);
    const value = quoted ? raw.slice(1, -1) : raw;
    // A bare number in a JSX style object is pixels.
    const bare = !quoted && /^(?:\d*\.\d*[1-9]|[1-9]\d*(?:\.\d+)?)(?![\w.%])/.test(value.trim());
    const viaOtherToken = [...value.matchAll(/var\(\s*--([\w-]+)/g)].some(
      ([, name]) => name in lengthTokens && !name.startsWith('line-'),
    );
    if (bare || CSS_LENGTH.test(value) || viaOtherToken) found.push(decl.trim());
  }
  for (const m of text.matchAll(LINE_TOKEN_DEF)) found.push(m[0].trim());
  return found;
}

/** The `:root` `--line-*` tokens that are not a whole pixel count of at least `MIN_CSS_LINE_PX`. */
function thinLineTokens(tokens: Record<string, string>): string[] {
  return Object.entries(tokens)
    .filter(([name]) => name.startsWith('line-'))
    .filter(([, value]) => {
      const m = /^(\d+)px$/.exec(value);
      return !m || Number(m[1]) < MIN_CSS_LINE_PX;
    })
    .map(([name, value]) => `--${name}: ${value}`);
}

describe('colour discipline (spec §9 rule 1)', () => {
  test('colours are written only in palette.ts and app.css :root', () => {
    const offenders: string[] = [];
    for (const path of sources('.')) {
      if (path.endsWith('palette.ts')) continue;
      let text = read(path);
      if (path.endsWith('app.css')) text = cssTokens().rest;
      const found = text.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(/g);
      if (found) offenders.push(`${shown(path)}: ${found.join(', ')}`);
    }
    expect(offenders).toEqual([]);
  });

  test('the CSS tokens agree with the palette', () => {
    const { tokens } = cssTokens();
    const pairs: [string, keyof typeof COLORS][] = [
      ['bg', 'background'],
      ['friendly', 'friendly'],
      ['attention', 'attention'],
      ['alert', 'alert'],
      ['selection', 'selection'],
      ['intent', 'intent'],
      ['truth', 'truth'],
    ];
    for (const [css, palette] of pairs) expect(tokens[css], css).toBe(COLORS[palette]);
  });

  test('the scene draws the tokens as written: its canvas is flat, without tone mapping', () => {
    // r3f tone-maps with ACES Filmic unless the canvas is `flat`, which would draw every token but
    // the terrain's in another colour than the one the contrast checks below are computed from.
    expect(read('scene/Scene.tsx')).toMatch(/<Canvas\b(?:=>|[^>])*\bflat\b/);
  });
});

describe('contrast (spec §9 rule 7, WCAG 2.x AA)', () => {
  const { tokens } = cssTokens();
  const panel = parseHex(tokens.panel);
  const bg = hex('background');
  const pill = (() => {
    const m = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(tokens.pill);
    if (!m) throw new Error(`--pill is not rgba(): ${tokens.pill}`);
    return { c: { r: +m[1] / 255, g: +m[2] / 255, b: +m[3] / 255 }, a: +m[4] };
  })();

  test('panel and HUD text reaches 4.5:1 on the panel and the background', () => {
    for (const name of ['text', 'muted', 'friendly', 'attention', 'intent']) {
      expect(contrast(parseHex(tokens[name]), panel), name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(parseHex(tokens[name]), bg), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('label text reaches 4.5:1 on its pill over any ground the map draws', () => {
    const lit = hex('terrainLit');
    const grounds = [hex('terrainBase'), lit, over(hex('contour'), CONTOUR_ALPHA, lit), hex('road')];
    const inks = [parseHex(tokens.text), hex('attention'), hex('intent'), hex('trackFresh'), hex('truth'), hex('selection')];
    for (const ground of grounds) {
      const behind = over(pill.c, pill.a, ground);
      for (const ink of inks) expect(contrast(ink, behind)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('every symbol colour reaches 3:1 against its halo and the lit terrain (WCAG 1.4.11)', () => {
    const halo = over(bg, HALO_ALPHA, hex('terrainLit'));
    const ramp = [0, 10, 20, STALE_S].map((age) => {
      const c = trackColorInto(new THREE.Color(), age).convertLinearToSRGB();
      return { r: c.r, g: c.g, b: c.b };
    });
    const inks = [hex('friendly'), hex('truth'), hex('intent'), hex('alert'), hex('selection'), ...ramp];
    for (const ink of inks) {
      expect(contrast(ink, halo)).toBeGreaterThanOrEqual(3);
      expect(contrast(ink, hex('terrainLit'))).toBeGreaterThanOrEqual(3);
    }
  });

  test('the map stays below every symbol in luminance', () => {
    expect(contrast(hex('terrainLit'), bg)).toBeLessThan(contrast(hex('road'), bg));
    expect(contrast(hex('road'), bg)).toBeLessThan(contrast(hex('truth'), bg));
  });
});

describe('lines and type (spec §9 rules 7 and 9)', () => {
  test('the width check catches every way of writing a width', () => {
    const tokens = { 'line-rule': '2px', gap: '4px' };
    const stray = [
      'material.linewidth = 1.5;',
      'new LineMaterial({ linewidth: 2 })',
      'ctx.lineWidth = 1;',
      '<path strokeWidth={1.5} />',
      '{ strokeWidth: 2 }',
      "line.setAttribute('stroke-width', '1.5');",
      '.leader { stroke-width: 1.5px; }',
      'wideLines(8, { widthPx: 2, opacity: 1 })',
      '.hud { border-bottom: 1px solid var(--line); }',
      '.chip { border: 1.5px solid var(--friendly); }',
      '.frame { outline: 2px solid; }',
      '.ring { border-width: thin; }',
      '.box { border: var(--gap) solid var(--line); }',
      "<div style={{ borderTop: '1px solid' }} />",
      '<div style={{ borderWidth: 2 }} />',
      '.panel { --line-rule: 3px; }',
      '.x { border: var(--line-rule, 1px) solid; }',
    ];
    for (const text of stray) expect(strayWidths(text, tokens), text).not.toEqual([]);
    const clean = [
      'new LineMaterial({ linewidth: style.widthPx })',
      'ctx.lineWidth = s.width;',
      "line.setAttribute('stroke-width', String(LINE_PX.labelLeader));",
      'wideLines(8, { widthPx: LINE_PX.link, opacity: 1 })',
      '* { box-sizing: border-box; }',
      '.pill { border-radius: 4px; }',
      '.focus { outline-offset: 2px; }',
      '.timeline button { border: none; }',
      '.a { border: 0; }',
      '.b { border: var(--line-rule) solid var(--line); }',
      '.c { outline: var(--line-rule) solid var(--selection); }',
      '.d { border: var(--line-rule) solid var(--medium-grey); }',
    ];
    for (const text of clean) expect(strayWidths(text, tokens), text).toEqual([]);
    expect(thinLineTokens({ 'line-rule': '1.5px', 'line-frame': '1px', 'line-ok': '2px', 'line-em': '0.2em', line: '#243140' })).toEqual([
      '--line-rule: 1.5px',
      '--line-frame: 1px',
      '--line-em: 0.2em',
    ]);
  });

  test('every line is at least 1.5 px, and no width is written outside lineWidths.ts or a --line-* token', () => {
    for (const [name, px] of Object.entries(LINE_PX)) expect(px, name).toBeGreaterThanOrEqual(1.5);
    const { tokens, rest } = cssTokens();
    const lengthTokens = Object.fromEntries(Object.entries(tokens).filter(([, v]) => /^[\d.]+(px|em|rem)$/.test(v)));
    const offenders = thinLineTokens(tokens).map((t) => `ui/app.css :root: ${t}`);
    for (const path of sources('.')) {
      if (path.endsWith('lineWidths.ts')) continue;
      const text = path.endsWith('app.css') ? rest : read(path);
      for (const match of strayWidths(text, lengthTokens)) offenders.push(`${shown(path)}: ${match}`);
    }
    expect(
      offenders,
      `line widths come from LINE_PX (scene/lineWidths.ts) or a whole-pixel --line-* token of at least ${MIN_CSS_LINE_PX}px in app.css :root`,
    ).toEqual([]);
  });

  test('one type family, tabular figures, nothing under 12 px', () => {
    const css = read('ui/app.css');
    expect(css.match(/font-family:/g)).toHaveLength(1);
    expect(css).toMatch(/font-family: Inter,/);
    expect(css).toMatch(/font-variant-numeric: tabular-nums/);
    const sizes = [...css.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });
});
