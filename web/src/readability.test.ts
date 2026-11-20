import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONTOUR_ON_LIT, FLOOR, LIT, TRACK_AGES as AGES, lensTagGrounds, linearMix, mapGrounds, trackInkAt } from './mapGrounds';
import { areaStyle, showAreas } from './scene/Areas';
import { FOOTPRINT_OUTLINE_ALPHA, FOOTPRINT_RING_ALPHA, FOOTPRINT_STYLES } from './scene/Footprint';
import { GRID_STYLE } from './scene/grid';
import { IMAGERY_GLSL, type ImageryTone, imageryTone } from './scene/imagery';
import { ROAD_STYLE, showRoads } from './scene/Roads';
import { LINE_PX } from './scene/lineWidths';
import { COLORS, CONTEXT_LUMINANCE, DIM, DIM_LABEL_TEXT, FLEET_SEARCH_ALPHA, FOOTPRINT_FILL_ALPHA, HALO_ALPHA, TRACK_FILL_ALPHA, dimInto, premixed } from './scene/palette';
import { SYMBOLS, type SymbolSpec, cellOf } from './scene/symbolGeometry';
import { COVERAGE_WASH, contextMaterial, terrainMaterial } from './scene/terrainMaterial';
import { trailAlpha } from './scene/trailMath';
import { staticWideLines } from './scene/wideLines';
import type { TerrainHeader } from './transport/types';
import { type Rgb, contrast, luminance, over, parseHex, toHex } from './ui/contrast';
import { alignStroke } from './ui/labelSolver';
import { readoutText, utmFrameOf } from './ui/mgrs';

/*
 * The automated readability checks of spec §9 that need no browser: colour discipline, contrast
 * of every text, symbol and map colour, line widths, one type family and the smallest type size.
 */

const SRC = fileURLToPath(new URL('.', import.meta.url));

/** The one file besides app.css `:root` that writes colours, and the one that writes line widths. */
const PALETTE = 'scene/palette.ts';
const LINE_WIDTHS = 'scene/lineWidths.ts';
const STYLESHEET = 'ui/app.css';

/** Every source under src/ except tests, the WASM package and generated fixtures, relative to src/ with `/`. */
function sources(dir = ''): string[] {
  return readdirSync(join(SRC, dir)).flatMap((name) => {
    const path = dir ? `${dir}/${name}` : name;
    if (statSync(join(SRC, path)).isDirectory()) return name === 'wasm' || name === 'fixtures' ? [] : sources(path);
    return /\.(ts|tsx|css)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}
const read = (path: string) => readFileSync(join(SRC, path), 'utf8');
const isScript = (path: string) => /\.tsx?$/.test(path);

/** The custom properties declared in `app.css`'s `:root`, and the rest of the file. */
function cssTokens(): { tokens: Record<string, string>; rest: string } {
  const css = read(STYLESHEET);
  const m = /:root\s*{([^}]*)}/.exec(css);
  if (!m) throw new Error('app.css has no :root block');
  const tokens: Record<string, string> = {};
  for (const [, name, value] of m[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) tokens[name] = value.trim();
  return { tokens, rest: css.replace(m[0], '') };
}

/** A source's text for the discipline checks: app.css without its `:root` block. */
const body = (path: string) => (path === STYLESHEET ? cssTokens().rest : read(path));

const hex = (name: keyof typeof COLORS) => parseHex(COLORS[name]);

/** Hue in degrees (HSL), NaN for a grey. */
function hue({ r, g, b }: Rgb): number {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return NaN;
  const h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

// ---------------------------------------------------------------------------------------------
// Colour literals

const HEX_COLOUR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b0x[0-9a-f]{6}\b/gi;
/** CSS colour functions: lowercase and not a method, so `new THREE.Color(…)` is not one. */
const COLOUR_FUNCTION = /(?<![\w.$])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/g;
/** The CSS named colours (transparent, currentColor and inherit are not colours). */
const NAMED_COLOURS = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown
  burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
  darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid
  darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet
  deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro
  ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki
  lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow
  lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
  lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine
  mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise
  mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab
  orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru
  pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown
  seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan
  teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(/\s+/),
);

/**
 * Every colour `text` writes: hex (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `0xrrggbb`), a CSS
 * colour function, or a named colour (a whole quoted string in a script, a word of a CSS value).
 */
function colourLiterals(text: string, script: boolean): string[] {
  const found = [...text.matchAll(HEX_COLOUR), ...text.matchAll(COLOUR_FUNCTION)].map((m) => m[0]);
  if (script) {
    for (const [, , word] of text.matchAll(/(['"`])\s*([a-z]+)\s*\1/gi)) if (NAMED_COLOURS.has(word.toLowerCase())) found.push(word);
  } else {
    for (const [, value] of text.matchAll(/(?<![\w-])[\w-]+\s*:\s*([^;{}]+)/g)) {
      for (const [word] of value.matchAll(/(?<![\w-])[a-z]+(?![\w-])/gi)) if (NAMED_COLOURS.has(word.toLowerCase())) found.push(word);
    }
  }
  return found;
}

// ---------------------------------------------------------------------------------------------
// Muted text on --line (ruling 7; Task 5 review m-6)

/** `text` cut at each character `sep` matches at its top level: never inside (), [] or a quoted string. */
function splitTop(text: string, sep: RegExp): string[] {
  const parts: string[] = [];
  let [depth, quote, start] = [0, '', 0];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && sep.test(c)) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter((p) => p !== '');
}

/** A selector as its compounds, the subject last; each compound the set of its simple selectors (tag, class, attribute, pseudo). */
type Compounds = Set<string>[];
const SIMPLE = /::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?|\.[\w-]+|#[\w-]+|\[[^\]]*\]|\*|[a-zA-Z][\w-]*/g;
const compounds = (selector: string): Compounds => splitTop(selector, /[\s>+~]/).map((c) => new Set(c.match(SIMPLE) ?? []));
const within = (a: Set<string>, b: Set<string>) => [...a].every((s) => b.has(s));
/** Whether a rule on `rule` reaches an element in the context `context`: its subject within the context's, its ancestors in order. */
function reaches(rule: Compounds, context: Compounds): boolean {
  if (!within(rule[rule.length - 1], context[context.length - 1])) return false;
  let j = context.length - 2;
  for (let i = rule.length - 2; i >= 0; i--) {
    while (j >= 0 && !within(rule[i], context[j])) j--;
    if (j < 0) return false;
    j--;
  }
  return true;
}

/**
 * Each selector context in `css` whose text is muted (`color: var(--muted)`) on a `--line` ground, as the cascade reads
 * them: the most specific rule that reaches the context (its simple selectors counted, the later one on a tie) sets its
 * ink and its ground; no ink, or `inherit`, takes the enclosing context's, and no ground, `none` or `transparent` shows
 * the enclosing context's. Its limit: an element that joins two rules' classes no selector names is not seen, which
 * the a11y suite's live page covers in the states it visits.
 */
function mutedOnLine(css: string): string[] {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, head, block], order) => {
    const decls = new Map<string, string>();
    for (const d of splitTop(block, /;/)) {
      const at = d.indexOf(':');
      if (at > 0) decls.set(d.slice(0, at).trim(), d.slice(at + 1).trim());
    }
    return { selectors: splitTop(head, /,/).map(compounds), decls, order };
  });
  const winner = (context: Compounds, props: string[]): string | null => {
    let best: { weight: number; order: number; value: string } | null = null;
    for (const r of rules) {
      const prop = props.find((p) => r.decls.has(p));
      if (!prop) continue;
      for (const s of r.selectors) {
        if (!reaches(s, context)) continue;
        const weight = s.reduce((n, c) => n + c.size, 0);
        if (!best || weight > best.weight || (weight === best.weight && r.order >= best.order)) best = { weight, order: r.order, value: r.decls.get(prop)! };
      }
    }
    return best?.value ?? null;
  };
  const ink = (context: Compounds): string => {
    const v = winner(context, ['color']);
    if (v !== null && v !== 'inherit') return v;
    return context.length > 1 ? ink(context.slice(0, -1)) : 'var(--text)';
  };
  const ground = (context: Compounds): string => {
    const v = winner(context, ['background', 'background-color']);
    if (v !== null && v !== 'none' && v !== 'transparent') return v;
    return context.length > 1 ? ground(context.slice(0, -1)) : 'var(--bg)';
  };
  const named = (context: Compounds) => context.map((c) => [...c].join('')).join(' ');
  return rules.flatMap((r) => r.selectors).filter((c) => ink(c).includes('var(--muted)') && ground(c).includes('var(--line)')).map(named);
}

// ---------------------------------------------------------------------------------------------
// Line widths

/**
 * The smallest CSS line width, px, and it must be whole: browsers snap border widths down to
 * whole device pixels, so a 1.5 px border draws as 1 px at DPR 1.
 */
const MIN_CSS_LINE_PX = 2;

/** Line widths written as literals: LineMaterial's and canvas `lineWidth` (JSX too), SVG strokes, wide-line styles. */
const LITERAL_WIDTHS = [
  /\blinewidth\s*(?:=\s*\{?|:)\s*['"]?[\d.]/gi,
  /\bstrokeWidth\s*(?:=\s*\{?|:)\s*['"]?[\d.]/g,
  /\bstroke-width\b['"]?\s*[:=,]\s*['"]?[\d.]/gi,
  /\bwidthPx\s*:\s*[\d.]/g,
];
/** A border or outline declaration (CSS, a JSX style object, or a style assignment), with its raw value. */
const BORDER_DECL = /(?<![\w-])((?:border|outline)[\w-]*)\s*(?::|=(?![=>]))\s*('[^'\n]*'|"[^"\n]*"|`[^`]*`|[^;},\n]*)/gi;
/** Border and outline properties that set no width; a pad is an offset, how far an outline stands out (`OUTLINE_PAD_PX`). */
const NOT_A_WIDTH = /radius|spacing|offset|pad|color|style|collapse|image/i;
/** Border values that draw no line or defer to the cascade. */
const NO_WIDTH = /^(?:none|hidden|0|0px|inherit|initial|unset|revert)$/i;
/** A non-zero CSS length, or a width keyword. */
const CSS_LENGTH = /(?<![\w.-])(?:\d*\.\d*[1-9]|[1-9]\d*(?:\.\d+)?)(?:px|em|rem|pt|pc|ch|ex|vh|vw|vmin|vmax|mm|cm|in)\b|(?<![\w-])(?:thin|medium|thick)(?![\w-])/i;
/** A `--line-*` width token defined (or given a fallback) where it may not be. */
const LINE_TOKEN_DEF = /--line-[\w-]+['"]?\s*[:,][^;)\n]*/g;

/**
 * Every place `text` writes a line width that does not come from `LINE_PX` or an app.css `:root`
 * `--line-*` token. A border or outline must be `none`/`0` or take its width from `var(--line-*)`:
 * a length, a width keyword or an implicit (medium) width all fail. In a script only literal values
 * can be read: a number or an interpolated template fails, and other expressions (an object key
 * named `outline` holding lines) are not styles.
 */
function strayWidths(text: string, script: boolean): string[] {
  const found: string[] = [];
  for (const re of LITERAL_WIDTHS) for (const m of text.matchAll(re)) found.push(m[0]);
  for (const m of text.matchAll(BORDER_DECL)) {
    const [decl, prop, raw] = m;
    if (NOT_A_WIDTH.test(prop)) continue;
    const quote = /^['"`]/.test(raw) ? raw[0] : '';
    const value = (quote ? raw.slice(1, -1) : raw).trim();
    if (script && !quote && !/^[\d.]/.test(value)) continue;
    const interpolated = quote === '`' && value.includes('${');
    const fromToken = NO_WIDTH.test(value) || value.includes('var(--line-');
    if (interpolated || CSS_LENGTH.test(value) || !fromToken) found.push(decl.trim());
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

// ---------------------------------------------------------------------------------------------
// Type sizes

/** app.css `:root` font size, px: what em, rem and % resolve against. */
const ROOT_PX = 13;
const MIN_TYPE_PX = 12;

/**
 * A CSS font size in px (em, rem and % at the 13 px root, pt at 4/3): null for a value that
 * defers to the cascade or is at least the browser's medium, NaN for one the check cannot vouch for.
 */
function sizePx(raw: string, tokens: Record<string, string>): number | null {
  const s = raw
    .replace(/!important/i, '')
    .trim()
    .replace(/^['"`]|['"`]$/g, '')
    .trim();
  if (/^(?:inherit|initial|unset|revert|medium|large|larger|x-large|xx-large|xxx-large)$/i.test(s)) return null;
  const v = /^var\(\s*--([\w-]+)\s*\)$/.exec(s);
  if (v) return v[1] in tokens ? sizePx(tokens[v[1]], tokens) : NaN;
  const m = /^(\d*\.?\d+)(px|rem|em|%|pt)?$/i.exec(s);
  if (!m) return NaN;
  const n = Number(m[1]);
  const unit = (m[2] ?? 'px').toLowerCase();
  if (unit === 'rem' || unit === 'em') return n * ROOT_PX;
  if (unit === '%') return (n * ROOT_PX) / 100;
  if (unit === 'pt') return (n * 4) / 3;
  return n;
}

/** The size in a `font` shorthand (`600 12px/16px Inter`), or a whole-value keyword such as inherit. */
function shorthandSize(raw: string): string {
  const v = raw.trim().replace(/^['"`]|['"`]$/g, '').trim();
  if (/^(?:inherit|initial|unset|revert)$/i.test(v)) return v;
  const m = /(?:^|\s)((?:xx?-)?small|smaller|medium|larger|(?:xx?x?-)?large|\d*\.?\d+(?:px|rem|em|%|pt))(?=\/|\s|$)/i.exec(v);
  return m ? m[1] : 'no size';
}

const FONT_DECLS: [RegExp, (value: string) => string][] = [
  [/(?<![\w-])font-size\s*:\s*([^;}\n]+)/gi, (v) => v],
  [/\bfontSize\s*(?::|=(?![=>]))\s*('[^'\n]*'|"[^"\n]*"|`[^`]*`|[^,;}\n]+)/g, (v) => v],
  [/(?<![\w-])font\s*(?::|=(?![=>]))\s*('[^'\n]*'|"[^"\n]*"|`[^`]*`|[^;},\n]+)/g, shorthandSize],
];

/** Every font size `text` sets: CSS `font-size` and `font`, JSX `fontSize`, canvas `ctx.font`. */
function fontSizes(text: string, script: boolean, tokens: Record<string, string>): { decl: string; px: number | null }[] {
  const out: { decl: string; px: number | null }[] = [];
  for (const [re, size] of FONT_DECLS) {
    for (const m of text.matchAll(re)) {
      const value = m[1].trim();
      // In a script only literal values can be read.
      if (script && !/^['"`\d.]/.test(value)) continue;
      out.push({ decl: m[0].trim(), px: sizePx(size(value), tokens) });
    }
  }
  return out;
}

const tooSmall = ({ px }: { px: number | null }) => px !== null && !(px >= MIN_TYPE_PX);

// ---------------------------------------------------------------------------------------------
// Tone mapping

/** `text` without comments, so a commented-out attribute cannot pass a check. */
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');

/**
 * The opening tag of every `<Canvas` or `<SkeinCanvas` element (the scene's own, which hands `flat` to r3f's root: Task
 * 7a), up to the first `>` outside braces.
 */
function canvasTags(text: string): string[] {
  const tags: string[] = [];
  for (const m of text.matchAll(/<(?:Skein)?Canvas\b/g)) {
    let depth = 0;
    let i = m.index;
    for (; i < text.length; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
      else if (text[i] === '>' && depth === 0) break;
    }
    tags.push(text.slice(m.index, i + 1));
  }
  return tags;
}

/** `flat` present and not `flat={false}`. */
const isFlat = (tag: string) => /(?<![\w-])flat(?![\w-])(?!\s*=\s*\{\s*false\s*\})/.test(tag);

// ---------------------------------------------------------------------------------------------

describe('colour discipline (spec §9 rule 1)', () => {
  test('the colour check catches every way of writing a colour', () => {
    const stray: [string, boolean][] = [
      ['const a = "#abc";', true],
      ['const a = "#abcd";', true],
      ['const a = "#a8c4e0";', true],
      ['const a = "#a8c4e0cc";', true],
      ['material.color.setHex(0xa8c4e0);', true],
      ['ctx.fillStyle = `rgb(1, 2, 3)`;', true],
      ['.x { background: rgba(0, 0, 0, 0.5); }', false],
      ['.x { color: hsl(210 40% 80%); }', false],
      ['.x { color: hsla(210, 40%, 80%, 0.5); }', false],
      ['.x { color: hwb(210 60% 10%); }', false],
      ['.x { color: lab(80 -5 -20); }', false],
      ['.x { color: lch(80 20 250); }', false],
      ['.x { color: oklab(0.8 -0.02 -0.05); }', false],
      ['.x { color: oklch(0.8 0.05 250); }', false],
      ['.x { color: color(display-p3 0.7 0.8 0.9); }', false],
      ["ctx.fillStyle = 'white';", true],
      ['new THREE.Color("Black")', true],
      ['<meshBasicMaterial color="red" />', true],
      ['.x { color: red; }', false],
      ['.x { border-color: WhiteSmoke; }', false],
    ];
    for (const [text, script] of stray) expect(colourLiterals(text, script), text).not.toEqual([]);
    const clean: [string, boolean][] = [
      ['new THREE.Color(COLORS.friendly)', true],
      ['trackColorInto(scratch.color, age);', true],
      ["setLabel('Pause');", true],
      ['.x { color: currentColor; background: transparent; }', false],
      ['.x { color: inherit; white-space: nowrap; }', false],
      ['html, body, #root { margin: 0; }', false],
      ["* { font-family: Inter, system-ui, 'Segoe UI', sans-serif; }", false],
      ['button:hover { color: var(--text); }', false],
    ];
    for (const [text, script] of clean) expect(colourLiterals(text, script), text).toEqual([]);
  });

  test('colours are written only in palette.ts and app.css :root', () => {
    const offenders: string[] = [];
    for (const path of sources()) {
      if (path === PALETTE) continue;
      const found = colourLiterals(body(path), isScript(path));
      if (found.length > 0) offenders.push(`${path}: ${found.join(', ')}`);
    }
    expect(offenders, 'colours are tokens in scene/palette.ts and app.css :root').toEqual([]);
  });

  /**
   * The rules whose friendly blue means friendly: the fleet's custody (the HUD's dot and bar), a
   * drone's activity chip and chosen option, View as one of the drones, and an own asset's symbol in a
   * list row or a card's header (the map's own shape, `SymbolGlyph`). Nothing else paints with
   * it, a control least of all: controls take the neutral `--control` (readability audit D2).
   */
  const FRIENDLY_SELECTORS = new Set([
    '.custody-figure .dot',
    '.fleet-bar .custody',
    '.fleet-bar .handover',
    '.chip',
    '.chip.custody',
    '.alternatives li.chosen .bar',
    '.lens-tag.view',
    '.lens-frame.view',
    // Own assets in the lists and the cards: a drone's mark and the ground station's, the map's own symbol (M7).
    '.glyph.friendly',
  ]);

  test('the friendly blue paints only what means friendly: no control takes it (D2)', () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , declarations]) => declarations.includes('var(--friendly)'))
      .flatMap(([, selector]) => selector.split(',').map((s) => s.trim()));
    expect(selectors.length).toBeGreaterThan(0);
    expect(selectors.filter((s) => !FRIENDLY_SELECTORS.has(s)), 'selectors painting with --friendly that do not mean friendly').toEqual([]);
    // Its silent tone (OD22) paints a drone the station does not hear, its glyph in a list row or a card (M2a), and nothing else.
    const silent = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , declarations]) => declarations.includes('var(--friendly-silent)'))
      .flatMap(([, selector]) => selector.split(',').map((s) => s.trim()));
    expect(silent).toEqual(['.glyph.friendly-silent']);
  });

  test('the control accent is one neutral token, legible on the panel and the page, and apart from the unplayed track', () => {
    const { tokens } = cssTokens();
    const control = parseHex(tokens.control);
    // Neutral: the chroma of the interface's greys, far from the friendly blue's.
    const sat = (c: Rgb) => {
      const max = Math.max(c.r, c.g, c.b);
      const min = Math.min(c.r, c.g, c.b);
      const l = (max + min) / 2;
      return max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
    };
    expect(sat(control)).toBeLessThan(0.2);
    expect(sat(parseHex(tokens.friendly))).toBeGreaterThan(0.8);
    // Text on a control (Place, Set high priority): WCAG AA; the played track against the unplayed: 3:1.
    expect(contrast(control, parseHex(tokens.panel))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(control, parseHex(tokens.bg))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(control, parseHex(tokens.line))).toBeGreaterThanOrEqual(3);
  });

  test('the CSS tokens agree with the palette', () => {
    const { tokens } = cssTokens();
    const pairs: [string, keyof typeof COLORS][] = [
      ['bg', 'background'],
      ['panel', 'panel'],
      ['line', 'edge'],
      ['friendly', 'friendly'],
      ['friendly-silent', 'friendlySilent'],
      ['attention', 'attention'],
      ['alert', 'alert'],
      ['selection', 'selection'],
      ['control', 'control'],
      ['intent', 'intent'],
      ['truth', 'truth'],
      ['link', 'link'],
      ['muted', 'boundary'],
    ];
    for (const [css, palette] of pairs) expect(tokens[css], css).toBe(COLORS[palette]);
  });

  test('the flat check finds every canvas and ignores comments and flat={false}', () => {
    const flat = ['<Canvas flat>', '<Canvas dpr={[1, 2]} flat />', '<Canvas flat={true}>', '<Canvas onCreated={() => ready()} flat>', '<SkeinCanvas className="scene" flat>'];
    for (const text of flat) expect(canvasTags(stripComments(text)).map(isFlat), text).toEqual([true]);
    const toneMapped = [
      '<Canvas>',
      '<Canvas flat={false}>',
      '<Canvas flat={ false } dpr={1}>',
      '<Canvas>{/* flat */}',
      '<Canvas\n  // flat\n  dpr={1}\n>',
      '<Canvas className="scene" /* flat */>',
      '<SkeinCanvas\n  // flat\n  dpr={1}\n>',
    ];
    for (const text of toneMapped) expect(canvasTags(stripComments(text)).map(isFlat), text).toEqual([false]);
    expect(canvasTags('<Canvas flat><mesh /></Canvas>\n<Canvas>\n<SkeinCanvas flat>')).toHaveLength(3);
  });

  test('every canvas draws the tokens as written: flat, without tone mapping', () => {
    // r3f tone-maps with ACES Filmic unless the canvas is `flat`, which would draw every token but
    // the terrain's in another colour than the one the contrast checks below are computed from.
    const tags = sources()
      .filter((path) => path.endsWith('.tsx'))
      .flatMap((path) => canvasTags(stripComments(read(path))).map((tag) => ({ path, tag })));
    expect(tags.length).toBeGreaterThan(0);
    expect(tags.filter(({ tag }) => !isFlat(tag)).map(({ path, tag }) => `${path}: ${tag}`)).toEqual([]);
  });
});

describe('contrast (spec §9 rule 7, WCAG 2.x AA)', () => {
  const { tokens } = cssTokens();
  const panel = parseHex(tokens.panel);
  const bg = hex('background');
  // The lit terrain, the valley floor and a contour on the lit terrain, as the grounds' inventory takes them (`mapGrounds.ts`).
  const [lit, floor, contourOnLit] = [LIT, FLOOR, CONTOUR_ON_LIT];
  const pill = (() => {
    const m = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(tokens.pill);
    if (!m) throw new Error(`--pill is not rgba(): ${tokens.pill}`);
    return { c: { r: +m[1] / 255, g: +m[2] / 255, b: +m[3] / 255 }, a: +m[4] };
  })();

  test('panel and HUD text reaches 4.5:1 on the panel and the background', () => {
    // Truth grey: the HUD's custody figure in the Truth lens.
    for (const name of ['text', 'muted', 'friendly', 'attention', 'intent', 'truth']) {
      expect(contrast(parseHex(tokens[name]), panel), name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(parseHex(tokens[name]), bg), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('muted text reaches 1472H’s 6:1 on the panel and the raised ground, a step under the text ink (ruling 7)', () => {
    expect(tokens.muted).toBe('#95a4b3');
    expect(contrast(parseHex(tokens.muted), parseHex(tokens.panel))).toBeGreaterThanOrEqual(6);
    expect(contrast(parseHex(tokens.muted), parseHex(tokens['panel-raised']))).toBeGreaterThanOrEqual(6);
    expect(contrast(parseHex(tokens.text), parseHex(tokens.muted))).toBeGreaterThan(1.5);
    expect(COLORS.boundary).toBe(tokens.muted);
  });

  test('the muted-on-line check reads the cascade: a rule, a state of it, a descendant and an inherited ink are caught; another context, or a state with its own ink or ground, passes (Task 5 review m-6)', () => {
    const caught = [
      '.a { background: var(--line); color: var(--muted); }',
      '.a { color: var(--muted); } .a:hover { background: var(--line); }',
      '.a { color: var(--muted); } .a.b { background: var(--line); }',
      '.a { background-color: var(--line); } .a .b { color: var(--muted); }',
      '.a { color: var(--muted); } .a .c:focus { background: var(--line); }',
      '.a { color: var(--muted); } @media (max-width: 1499px) { .a { background: var(--line); } }',
    ];
    for (const css of caught) expect(mutedOnLine(css), css).not.toEqual([]);
    const passed = [
      '.a { background: var(--line); color: var(--text); }',
      '.a { color: var(--muted); } .a.b { color: var(--text); } .a.b:hover { background: var(--line); }',
      '.x button { color: var(--muted); } .y button { background: var(--line); }',
      '.a { background: var(--line); } .a .b { background: var(--panel); color: var(--muted); }',
      '.a { color: var(--muted); background: var(--panel); } .b:not(.a, .c) { background: var(--line); }',
    ];
    for (const css of passed) expect(mutedOnLine(css), css).toEqual([]);
  });

  test('no muted text sits on --line, where it reads 5.19:1, under 1472H’s 6:1 (ruling 7; Task 5 review m-6)', () => {
    expect(contrast(parseHex(tokens.muted), parseHex(tokens.line))).toBeLessThan(6);
    expect(mutedOnLine(read(STYLESHEET))).toEqual([]);
  });

  test('the fleet bar: each segment reaches 3:1 against the panel, the only colour it borders (WCAG 1.4.11)', () => {
    // Holding (friendly; handing over is friendly hatched on the panel), searching and the rest.
    const search = parseHex(premixed('friendly', FLEET_SEARCH_ALPHA, 'panel'));
    for (const fill of [hex('friendly'), search, parseHex(tokens.muted)]) expect(contrast(fill, panel)).toBeGreaterThanOrEqual(3);
    // Searching reads apart from holding, and keeps the friendly hue.
    expect(contrast(hex('friendly'), search)).toBeGreaterThanOrEqual(1.5);
    expect(Math.abs(hue(search) - hue(hex('friendly')))).toBeLessThan(5);
    // The segments stand apart on the panel: a gap between them, and no track colour of the bar's own.
    const bar = /\.fleet-bar\s*{([^}]*)}/.exec(cssTokens().rest)?.[1] ?? '';
    expect(bar).toMatch(/(?<![\w-])gap:\s*[1-9]/);
    expect(bar).not.toMatch(/background/);
  });

  test("a pressed toggle shows it by a bar in the control accent, 3:1 against its fill and the panel an unpressed one shows (WCAG 1.4.11; Task 6 review m-3)", () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /\.btn\.quiet\[aria-pressed='true'\]\s*{([^}]*)}/.exec(css)?.[1] ?? '';
    const bar = /box-shadow:\s*inset\s+0\s+-(\d+)px\s+0\s+var\(--([\w-]+)\)/.exec(rule);
    const fill = /background:\s*var\(--([\w-]+)\)/.exec(rule);
    if (!bar || !fill) throw new Error(`no pressed bar or fill: ${rule}`);
    expect(Number(bar[1])).toBeGreaterThanOrEqual(2);
    const ink = parseHex(tokens[bar[2]]);
    expect(contrast(ink, parseHex(tokens[fill[1]]))).toBeGreaterThanOrEqual(3);
    expect(contrast(ink, panel)).toBeGreaterThanOrEqual(3);
    // A disabled toggle says nothing of its state: the bar goes with the rest. Footprint under View as is `aria-disabled`,
    // so it keeps the focus (the final review's I-1), and one rule styles both.
    for (const disabled of [/\.btn\.quiet:disabled[^{]*{([^}]*)}/, /\.btn\.quiet\[aria-disabled='true'\]\s*{([^}]*)}/]) expect(disabled.exec(css)?.[1]).toMatch(/box-shadow:\s*none/);
  });

  test('the filled button, the one that sends an operator input (F22), stands 3:1 against the panel and the raised ground, its words 4.5:1 on its fill (WCAG 1.4.11, 1.4.3)', () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [/\.btn\.filled\s*{([^}]*)}/, /\.btn\.filled:hover:not\(:disabled\)\s*{([^}]*)}/].map((r) => r.exec(css)?.[1] ?? '');
    for (const rule of rules) {
      const fill = /background:\s*var\(--([\w-]+)\)/.exec(rule);
      const words = /(?<![\w-])color:\s*var\(--([\w-]+)\)/.exec(rule) ?? /(?<![\w-])color:\s*var\(--([\w-]+)\)/.exec(rules[0]);
      if (!fill || !words) throw new Error(`no fill or words: ${rule}`);
      const ground = parseHex(tokens[fill[1]]);
      for (const around of ['panel', 'panel-raised']) expect(contrast(ground, parseHex(tokens[around])), `${fill[1]} on ${around}`).toBeGreaterThanOrEqual(3);
      expect(contrast(parseHex(tokens[words[1]]), ground), `${words[1]} on ${fill[1]}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test("the Mesh readout's amber, a status caution from 30 s of silence, is the attention ink on the strip's panel at 1472H's 6:1 for text (M2a Task 8; U9)", () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /\.status-strip \.mesh\.attention\s*{([^}]*)}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/(?<![\w-])color:\s*var\(--attention\)/);
    // 7.35:1.
    expect(contrast(parseHex(tokens.attention), parseHex(tokens.panel))).toBeGreaterThanOrEqual(6);
  });

  test('the notices and the falling custody figure reach 4.5:1: text on the notice, the background on the amber pulse', () => {
    // The neutral notice, and chip grounds (F45, F6).
    for (const ink of ['text', 'muted', 'control']) expect(contrast(parseHex(tokens[ink]), parseHex(tokens['panel-raised'])), ink).toBeGreaterThanOrEqual(4.5);
    expect(contrast(bg, parseHex(tokens.attention))).toBeGreaterThanOrEqual(4.5);
  });

  test('the classification banner: white on its green reaches 4.5:1, and the green is used for nothing else (OD10)', () => {
    expect(tokens.banner).toBe('#007a33');
    expect(contrast(parseHex(tokens['banner-ink']), parseHex(tokens.banner))).toBeGreaterThanOrEqual(4.5);
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    // `.banner` uses them, and no other rule does.
    const users = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , d]) => /var\(--banner(-ink)?\)/.test(d)).map(([, s]) => s.trim());
    expect(users).toEqual(['.banner']);
  });

  // A track's inks by age (`trackInkAt`, `AGES`) and every ground a label's pill can stand over (`mapGrounds`): the grounds'
  // inventory, `mapGrounds.ts`, shared with the readability suite's MIL-STD-1472H block (M1.5d Task 5 review I-1).

  test('label text reaches 4.5:1 on its pill over any ground the map draws, lines included', () => {
    const inks: Record<string, Rgb> = {
      text: parseHex(tokens.text),
      attention: hex('attention'),
      intent: hex('intent'),
      truth: hex('truth'),
      selection: hex('selection'),
    };
    const short: string[] = [];
    for (const [g, ground] of Object.entries(mapGrounds())) {
      const behind = over(pill.c, pill.a, ground);
      for (const [i, ink] of Object.entries(inks)) {
        const c = contrast(ink, behind);
        if (c < 4.5) short.push(`${i} over ${g}: ${c.toFixed(2)}`);
      }
    }
    expect(short).toEqual([]);
  });

  test("the attention words on a label's pill reach 1472H's 6:1 over every ground the map draws, a fresh track's ellipse outline the hardest; the pill's opacity alone rose for it, no new token or hue (Q21 item 4; the readability suite's 1472H block gates the same pair)", () => {
    const words = Object.entries(mapGrounds()).map(([g, ground]) => [g, contrast(hex('attention'), over(pill.c, pill.a, ground))] as const);
    const [hardest, least] = words.reduce((m, p) => (p[1] < m[1] ? p : m));
    expect(hardest).toBe('ellipseOutline0');
    expect(least, `over ${hardest}`).toBeGreaterThanOrEqual(6);
    // The pill is the background ink, more opaque: its hue unchanged.
    expect(toHex(pill.c)).toBe(tokens.bg);
  });

  test("a dimmed label's pill occludes the map as a full pill does: its dimmed words reach 4.5:1 over the worst line beneath (D3b)", () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, declarations]) => ({
      selectors: selector.split(',').map((x) => x.trim()),
      declarations,
    }));
    // Focus and context (rule 6): the symbols dim to 40 %; the label's pill does not dim at all, so no
    // map line shows through a dimmed label's words.
    expect(DIM).toBe(0.4);
    expect(tokens['pill-dim'], 'no dimmed pill').toBeUndefined();
    const onDimLabel = rules.filter((r) => r.selectors.includes('.label.dim'));
    expect(onDimLabel.filter((r) => /background|opacity/.test(r.declarations)).map((r) => r.declarations.trim())).toEqual([]);
    // Only its words dim, to the palette's DIM_LABEL_TEXT: the names in the text ink and a plain second
    // line. Alert words (a stale track's age among them) keep their full ink. A truth ghost's label is never dimmed at all
    // (design §4.5: `LabelLayer`'s ghost branch, `LabelLayer.test.ts`), so no rule needs to spare its name.
    expect(Number(tokens['label-dim-words'])).toBe(DIM_LABEL_TEXT);
    expect(DIM_LABEL_TEXT).toBeLessThanOrEqual(0.7);
    const dimming = rules.filter((r) => r.declarations.includes('var(--label-dim-words)')).flatMap((r) => r.selectors);
    expect(dimming).toEqual(['.label.dim .l1', '.label.dim .l2:not(.attention)']);
    // The dimmed words, on the full pill, over every ground and line the map draws.
    const short: string[] = [];
    for (const [g, ground] of Object.entries(mapGrounds())) {
      const behind = over(pill.c, pill.a, ground);
      const c = contrast(over(parseHex(tokens.text), DIM_LABEL_TEXT, behind), behind);
      if (c < 4.5) short.push(`dimmed words over ${g}: ${c.toFixed(2)}`);
    }
    expect(short).toEqual([]);
    // A ghost's words, undimmed in the truth ink on the full pill, reach 4.5:1 over every ground: D3's pinned 4.17:1 for a
    // dimmed ghost's name is closed (design §4.5; build notes §9 item 5). 5.83:1 over the lit terrain; the least, 4.74:1,
    // over a fresh track's ellipse outline, at the pill the attention words set (`--pill`).
    const ghostWords = Object.entries(mapGrounds()).map(([g, ground]) => [g, contrast(hex('truth'), over(pill.c, pill.a, ground))] as const);
    expect(ghostWords.filter(([, c]) => c < 4.5).map(([g, c]) => `ghost words over ${g}: ${c.toFixed(2)}`)).toEqual([]);
    const round = (c: number) => Math.round(c * 100) / 100;
    expect([round(ghostWords.find(([g]) => g === 'lit')![1]), round(Math.min(...ghostWords.map(([, c]) => c)))]).toEqual([5.83, 4.74]);
  });

  test('the lens tag reaches 4.5:1 on its pill over any ground the map draws, in each lens; Truth\'s count beside it takes the truth ink', () => {
    const grounds = Object.values(lensTagGrounds());
    // Picture, Truth and View as.
    const inks = [parseHex(tokens.muted), hex('truth'), hex('friendly')];
    for (const ground of grounds) {
      const behind = over(pill.c, pill.a, ground);
      for (const ink of inks) expect(contrast(ink, behind)).toBeGreaterThanOrEqual(4.5);
    }
    // Truth's `not in picture` count (design §4.5), on the same pill: the evaluator's ink, as the Truth tag's, never a hue
    // kept for attention (spec §9 rule 1). Its contrast is the truth ink's above.
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    const count = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, s]) => s.trim() === '.untracked-count').map(([, , d]) => d);
    expect(count).toHaveLength(1);
    expect([...count[0].matchAll(/(?:^|;)\s*color:\s*([^;]+)/g)].map((m) => m[1].trim())).toEqual(['var(--truth)']);
  });

  test('label leader lines draw whole pixels of the label ink, at least 3:1 against the lit terrain and the valley floor (WCAG 1.4.11)', () => {
    // A whole-pixel width drawn where `alignStroke` puts it covers whole pixels, so every pixel of
    // the stroke is the full ink: the contrast drawn is the nominal contrast.
    const w = LINE_PX.labelLeader;
    expect(Number.isInteger(w)).toBe(true);
    const c = alignStroke(300.3, w);
    expect([c - w / 2, c + w / 2].every(Number.isInteger)).toBe(true);
    const leaders = cssTokens().rest.match(/\.leaders\s*{[^}]*stroke:\s*var\(--([\w-]+)\)/);
    expect(leaders?.[1]).toBe('text');
    expect(contrast(parseHex(tokens.text), lit)).toBeGreaterThanOrEqual(3);
    expect(contrast(parseHex(tokens.text), floor)).toBeGreaterThanOrEqual(3);
  });

  test('every symbol colour reaches 3:1 against its halo and the lit terrain (WCAG 1.4.11)', () => {
    const halo = over(bg, HALO_ALPHA, lit);
    // The silent drone's tone (OD22) among them: 5.58:1 on its halo, 3.16:1 on the lit terrain.
    const inks = [hex('friendly'), hex('friendlySilent'), hex('truth'), hex('intent'), hex('alert'), hex('selection'), ...AGES.map(trackInkAt)];
    for (const ink of inks) {
      expect(contrast(ink, halo)).toBeGreaterThanOrEqual(3);
      expect(contrast(ink, lit)).toBeGreaterThanOrEqual(3);
    }
    // The stale ink, the darker of a track's two (ruling 3): 5.59:1 on its halo and 3.16:1 on the lit terrain as written
    // (`#a78d31`; the unrounded 48 % ink measures 5.61 and 3.18).
    expect(contrast(hex('trackStale'), halo)).toBeGreaterThanOrEqual(3);
    expect(contrast(hex('trackStale'), lit)).toBeGreaterThanOrEqual(3);
  });

  test('no two drone states share a stroke or modifier (M2 §9; main §9 validation)', () => {
    const sig = (s: SymbolSpec) => JSON.stringify([s.shapes.map((x) => [x.fill, x.dashed, x.width, x.points.length]), s.attention.map((x) => [x.fill, x.width, x.points.length])]);
    const drones = SYMBOLS.filter((s) => s.name.startsWith('drone-') && s.name !== 'drone-ghost');
    expect(new Set(drones.map(sig)).size).toBe(drones.length);
    // The silent tone draws a symbol at 3:1 or more on lit terrain, as the friendly ink does (rule 2): 3.16:1.
    expect(contrast(parseHex(COLORS.friendlySilent), parseHex(COLORS.terrainLit))).toBeGreaterThanOrEqual(3);
  });

  test("a stale trail at its 0.15 floor on lit terrain, and a stale trail's newest part against a fresh one's mid-fade: recorded (Task 8 review concern 4)", () => {
    const hex = (c: THREE.Color) => `#${c.getHexString()}`;
    const floor = hex(dimInto(new THREE.Color(COLORS.trackStale), trailAlpha(60)));
    const freshMid = hex(dimInto(new THREE.Color(COLORS.trackFresh), trailAlpha(30)));
    const lit = parseHex(COLORS.terrainLit);
    console.log(`stale trail at its floor on lit terrain ${contrast(parseHex(floor), lit).toFixed(2)}:1; stale newest against fresh mid-fade ${contrast(parseHex(COLORS.trackStale), parseHex(freshMid)).toFixed(2)}:1`);
    // The one gate the rulings set: the stale ink itself at 3:1 on lit terrain (ruling 3).
    expect(contrast(parseHex(COLORS.trackStale), lit)).toBeGreaterThanOrEqual(3);
  });

  test('the footprint takes no hue and costs labels and symbols no contrast: the selection white, solid lines, the outline 3:1 against the terrain and the ring fainter, the ring 3:1 on the terrain too (F19, R15; D11)', () => {
    const chroma = ({ r, g, b }: Rgb) => Math.max(r, g, b) - Math.min(r, g, b);
    const fill = over(hex('selection'), FOOTPRINT_FILL_ALPHA, lit);
    const [outline, ring] = [parseHex(FOOTPRINT_STYLES.outline.color), parseHex(FOOTPRINT_STYLES.ring.color)];
    // The selection's white at 60 % and 40 % over the lit terrain they are drawn on, as `premixed` mixes it (D11), and the
    // fill at 8 %: named tokens.
    expect([FOOTPRINT_STYLES.outline.color, FOOTPRINT_STYLES.ring.color]).toEqual([
      premixed('selection', FOOTPRINT_OUTLINE_ALPHA, 'terrainLit'),
      premixed('selection', FOOTPRINT_RING_ALPHA, 'terrainLit'),
    ]);
    expect([FOOTPRINT_FILL_ALPHA, FOOTPRINT_OUTLINE_ALPHA, FOOTPRINT_RING_ALPHA]).toEqual([0.08, 0.6, 0.4]);
    // No hue of its own (design §4.6): the white has none; mixed over the lit terrain, each line and the fill grey it.
    expect(chroma(hex('selection'))).toBe(0);
    expect(chroma(fill)).toBeLessThan(chroma(lit));
    for (const line of [outline, ring]) expect(chroma(line)).toBeLessThan(chroma(lit));
    // Solid and opaque: a footprint line that is drawn is present (design §4.6).
    for (const style of [FOOTPRINT_STYLES.outline, FOOTPRINT_STYLES.ring]) expect([style.dash, style.opacity, style.widthPx]).toEqual([undefined, 1, LINE_PX.footprint]);
    // The outline reads against the terrain (4.85:1); the ring at 3:1 on the terrain too (3.09:1, WCAG 1.4.11), told apart
    // from the outline by its fainter ink, 1.5:1 or more apart (L15; 1.57:1).
    for (const ground of [lit, floor]) expect(contrast(outline, ground)).toBeGreaterThanOrEqual(3);
    expect(contrast(ring, lit)).toBeGreaterThanOrEqual(3);
    expect(contrast(ring, lit)).toBeLessThan(contrast(outline, lit));
    expect(contrast(outline, ring)).toBeGreaterThanOrEqual(1.5);
    // The figures the comment above and `Footprint.tsx` cite, of the inks as written (`premixed` rounds each to a byte, as
    // drawn): D11's 4.87, 3.07 and 1.58 are the unrounded mix's.
    const round = (c: number) => Math.round(c * 100) / 100;
    expect([contrast(outline, lit), contrast(ring, lit), contrast(outline, ring)].map(round)).toEqual([4.85, 3.09, 1.57]);
    // Over the footprint's own fill, where the cells seen reach past the flat-ground ring (rising ground), the ring reads
    // 2.43:1: recorded, not gated, as the stale trail's floor is (Task 8 review m-1). The outline there reads 3.82:1.
    expect([contrast(ring, fill), contrast(outline, fill)].map(round)).toEqual([2.43, 3.82]);
    // Every symbol keeps 3:1 against its halo over the fill. Labels over the fill, the outline and the ring: `mapGrounds`.
    const halo = over(bg, HALO_ALPHA, fill);
    for (const ink of [hex('friendly'), hex('truth'), hex('intent'), hex('alert'), hex('selection'), ...AGES.map(trackInkAt)]) {
      expect(contrast(ink, halo)).toBeGreaterThanOrEqual(3);
    }
  });

  test('every line that lies on the ground follows the camera: drawn in paint order on the map, so no draped piece dips under a ridge (CD7; M1.5a carry)', () => {
    // Each layer's code, its comments aside: as many calls of `followView` as it builds line objects, at least one. The grid's
    // lines are built in `MgrsGrid.tsx` and drawn by `grid.ts`'s `showGrid`, which follows.
    for (const files of [['scene/Boundary.tsx'], ['scene/Roads.tsx'], ['scene/Areas.tsx'], ['scene/MgrsGrid.tsx', 'scene/grid.ts']]) {
      const src = stripComments(files.map(read).join('\n'));
      const built = (src.match(/staticWideLines\(|wideLines\(/g) ?? []).length;
      expect([files[0], (src.match(/followView\(/g) ?? []).length >= Math.max(1, built)]).toEqual([files[0], true]);
    }
    // And each frame step on every line it draws, a pending area's dashed outline among them: on the map no depth test and no
    // offset, in 3D both.
    const segment = () => new Float32Array([0, 0, 0, 10, 0, 0]);
    const roads = staticWideLines(segment(), ROAD_STYLE);
    const areas = [staticWideLines(segment(), areaStyle(1)), staticWideLines(segment(), areaStyle(2, true))];
    const lines = [roads, ...areas];
    const flags = () => lines.map((w) => [w.material.depthTest, w.material.polygonOffset]);
    const step = (camera: THREE.Camera) => {
      showRoads(roads, true, camera, 800, 600);
      showAreas(areas, camera, 800, 600, 10);
    };
    step(new THREE.OrthographicCamera());
    expect(flags(), 'on the map').toEqual(lines.map(() => [false, false]));
    step(new THREE.PerspectiveCamera());
    expect(flags(), 'in 3D').toEqual(lines.map(() => [true, true]));
    // The pending outline keeps its dashes their size on screen, and the roads their toggle.
    expect([areas[1].material.dashed, areas[1].material.dashScale]).toEqual([true, 1 / 10]);
    expect([showRoads(roads, false, new THREE.OrthographicCamera(), 800, 600), showRoads(roads, true, new THREE.OrthographicCamera(), 800, 600)]).toEqual([0, roads.capacity]);
  });

  /**
   * The ink a pressed state shows itself by, resolved through `:root`, and the pressed fill it is drawn on: its inset bar's
   * colour (`box-shadow: inset …`), else its border's, else its ground's, the first the selector's rules set (the
   * `.btn.quiet` test's parsing, generalized). A bar or a border stands on the pressed fill as well as beside the ground.
   */
  const pressedIndicator = (css: string, selector: string): { ink: Rgb; fill: Rgb | null } => {
    const declarations = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, s]) => s.split(',').map((x) => x.trim()).includes(selector))
      .map(([, , d]) => d)
      .join(';');
    const color = (m: RegExpExecArray | null) => (m && /^#/.test(tokens[m[1]] ?? '') ? parseHex(tokens[m[1]]) : null);
    const fill = color(/background(?:-color)?:\s*var\(--([\w-]+)\)/.exec(declarations));
    const drawn = color(/box-shadow:\s*inset\b[^;]*var\(--([\w-]+)\)/.exec(declarations)) ?? color(/border(?:-color)?:[^;]*var\(--([\w-]+)\)/.exec(declarations));
    if (drawn) return { ink: drawn, fill };
    if (fill) return { ink: fill, fill: null };
    throw new Error(`no pressed indicator on ${selector}: ${declarations}`);
  };

  test('a pressed segment and a pressed rail button show their state by an indicator 3:1 against the ground each stands on (WCAG 1.4.11; M1.5b carry)', () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    // Each pressed state's indicator against the ground of each place it stands, and against the pressed fill it is drawn on:
    // a segment on the stage's pill (`--pill` over the lit terrain: the View switch, and the lens bar, itself a pill), on the
    // lit terrain bare (the hardest map ground), or on a pill over the panel (the timeline's rates, Layers' Basemap, the draw
    // tool's priority); a rail button on the panel.
    for (const [selector, grounds] of [
      [".segmented button[aria-pressed='true']", [over(pill.c, pill.a, lit), lit, over(pill.c, pill.a, panel)]],
      [".rail-button[aria-pressed='true']", [panel]],
    ] as const) {
      const { ink, fill } = pressedIndicator(css, selector);
      [...grounds, ...(fill ? [fill] : [])].forEach((ground, i) => expect([selector, i, contrast(ink, ground) >= 3]).toEqual([selector, i, true]));
    }
  });

  test("the laptop's rate menu has a border 3:1 against the panel (WCAG 1.4.11; M1.5a carry)", () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /\.rate-menu\s*{([^}]*)}/.exec(css)?.[1] ?? '';
    const border = /border:\s*var\(--line-rule\)\s+solid\s+var\(--([\w-]+)\)/.exec(rule);
    if (!border) throw new Error(`no border on the rate menu: ${rule}`);
    expect(contrast(parseHex(tokens[border[1]]), panel)).toBeGreaterThanOrEqual(3);
  });

  test("a zoom button's focus ring is the icon buttons', drawn inside it, where the pair's clip cannot cut it, 3:1 against the pill and the terrain beside it; a spent button fades its icon, never its ring (WCAG 1.4.11, 2.4.7; Task 8 review m-2)", () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    const ring = /\.zoom button:focus-visible\s*{([^}]*)}/.exec(css)?.[1] ?? '';
    const outline = /outline:\s*var\(--line-rule\)\s+solid\s+var\(--([\w-]+)\)/.exec(ring);
    const offset = /outline-offset:\s*-(\d+)px/.exec(ring);
    if (!outline || !offset) throw new Error(`no focus ring inside the zoom buttons: ${ring}`);
    // Inside the button by at least its own width: `.zoom`'s `overflow: hidden` clips whatever stands outside.
    expect(Number(offset[1])).toBeGreaterThanOrEqual(Number.parseFloat(tokens['line-rule']));
    for (const ground of [over(pill.c, pill.a, lit), lit]) expect(contrast(parseHex(tokens[outline[1]]), ground)).toBeGreaterThanOrEqual(3);
    // Spent, the icon fades and the button does not, so neither does the ring drawn with it.
    const spent = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, s]) => s.trim() === ".zoom button[aria-disabled='true']").map(([, , d]) => d);
    expect(spent.length).toBeGreaterThan(0);
    expect(spent.join(';')).not.toMatch(/opacity/);
    expect(css).toMatch(/\.zoom button\[aria-disabled='true'\] svg\s*{[^}]*opacity:\s*0\.5/);
  });

  test("the cursor readout holds the width of its longest words, latitude and longitude with a four-figure elevation and its datum, so a click moves nothing (Task 8 review m-4)", () => {
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /\.timeline > \.cursor-readout\s*{([^}]*)}/.exec(css)?.[1] ?? '';
    const reserve = Number(/min-width:\s*([\d.]+)px/.exec(rule)?.[1]);
    const padding = /padding:\s*[\d.]+px\s+([\d.]+)px/.exec(rule);
    // The ring's south-west corner, the farthest west and south, at the tile's peak height and more (1,133.8 m).
    const valley = JSON.parse(read('../../scenarios/tiles/valley-of-fire/tile.json')) as TerrainHeader;
    const longest = readoutText(-10_225, -10_225, 1133.8, utmFrameOf(valley), 'latlon');
    expect(longest).toMatch(/^\d{2}\.\d{5}° N \d{3}\.\d{5}° W · \d{4} m MSL$/);
    // Plex Mono's advance is 600 of its 1,000 units: 7.2 px a character at the readout's 12 px.
    expect(reserve, longest).toBeGreaterThanOrEqual(longest.length * 0.6 * 12 + 2 * Number(padding?.[1]));
  });

  test("each truth ghost's stroke reaches 3:1 against its halo over the worst ground it sits on, a track ellipse's fill included (WCAG 1.4.11)", () => {
    // Spec §9 rule 2: every symbol carries a dark halo, both ghosts too (hollow or translucent, so not backed): the tracked
    // ghost and the untracked one (design §4.5), each solid, never dashed.
    // Each as the figures below model it: one solid frame, its fill and its width (a change to either re-opens them).
    const ghosts = [SYMBOLS[cellOf('ghost')], SYMBOLS[cellOf('ghost-untracked')]];
    expect(ghosts.map((g) => [g.name, g.halo, g.backed, g.shapes.length, g.shapes[0].dashed, g.shapes[0].fill, g.shapes[0].width])).toEqual([
      ['ghost', true, false, 1, false, 0, LINE_PX.symbolGhost],
      ['ghost-untracked', true, false, 1, false, 0.3, LINE_PX.symbolGhostUntracked],
    ]);
    // As the sprite shader draws a ghost (`spriteMaterial`): its stroke is the truth ink at full strength; outside it, the
    // halo, the background at HALO_ALPHA over whatever lies beneath; inside it, the band the halo's wider stroke covers,
    // where the ghost's own fill (its coverage `fill`) mixes the truth ink into the halo on linear channels (three.js holds
    // colors linear; read off the canvas, a custodian's 0.35 fill over its backing matches this mix, not one on sRGB values:
    // Task 3 fix round), at alpha max(fill, HALO_ALPHA). A ghost sits on the terrain, or inside the ellipse of a track (the
    // one that follows its vehicle, or another's), whose fill is the track's color at TRACK_FILL_ALPHA over the terrain.
    const fills = AGES.map((age) => over(trackInkAt(age), TRACK_FILL_ALPHA, lit));
    const grounds = [lit, floor, contourOnLit, hex('road'), ...fills];
    const truth = hex('truth');
    const sides = (fill: number) =>
      grounds.map((ground) => ({
        outside: contrast(truth, over(bg, HALO_ALPHA, ground)),
        inside: contrast(truth, over(linearMix(bg, truth, fill), Math.max(fill, HALO_ALPHA), ground)),
      }));
    const [tracked, untracked] = ghosts.map((g) => sides(g.shapes[0].fill));
    // The tracked ghost, hollow: 3:1 on both sides of its stroke, whatever the ground.
    for (const s of tracked) expect([s.outside >= 3, s.inside >= 3]).toEqual([true, true]);
    // The untracked ghost: 3:1 against its halo outside, its boundary against its surroundings, where the 3:1 rule applies
    // (the contrast-scope ruling); inside, its 0.3 fill lifts the band to 2.24–2.57:1, a stroke against its own fill:
    // recorded, not gated (design §4.5; the readability sweep reads both sides off the canvas, `ghostSides`). Recorded here,
    // so a change to its fill moves them.
    for (const s of untracked) expect(s.outside, 'ghost-untracked').toBeGreaterThanOrEqual(3);
    const band = untracked.map((s) => s.inside);
    expect([Math.min(...band), Math.max(...band)].map((v) => Math.round(v * 100) / 100)).toEqual([2.24, 2.57]);
  });

  test('mission area outlines keep the intent hue and reach 3:1 against the lit terrain and the valley floor (WCAG 1.4.11)', () => {
    for (const weight of [1, 2]) {
      const c = parseHex(areaStyle(weight).color);
      expect(contrast(c, lit), `weight ${weight} on terrainLit`).toBeGreaterThanOrEqual(3);
      expect(contrast(c, floor), `weight ${weight} on the valley floor`).toBeGreaterThanOrEqual(3);
      expect(Math.abs(hue(c) - hue(hex('intent'))), `weight ${weight} hue`).toBeLessThan(5);
    }
  });

  test('the exercise boundary reads against the lit terrain and the valley floor, solid, 2 px, in the muted ink (WCAG 1.4.11; F15)', () => {
    // In 1472H's muted ink (ruling 7) it stands 4.01:1 on the lit terrain, still a quiet 2 px line; 3:1 is the floor.
    for (const ground of [lit, floor]) expect(contrast(hex('boundary'), ground)).toBeGreaterThanOrEqual(3);
    expect(LINE_PX.boundary).toBe(2);
  });

  test("the context ring reads as ground at half the tile's luminance, and the boundary reads against it (F13, F15)", () => {
    const ring = (name: 'terrainLit' | 'terrainBase'): Rgb => {
      const c = new THREE.Color(COLORS[name]).multiplyScalar(CONTEXT_LUMINANCE).convertLinearToSRGB();
      return { r: c.r, g: c.g, b: c.b };
    };
    expect(CONTEXT_LUMINANCE).toBe(0.5);
    expect(luminance(ring('terrainLit')) / luminance(lit)).toBeCloseTo(0.5, 2);
    expect(luminance(ring('terrainLit'))).toBeGreaterThan(luminance(bg));
    for (const ground of [ring('terrainLit'), ring('terrainBase')]) expect(contrast(hex('boundary'), ground)).toBeGreaterThanOrEqual(3);
  });

  test('the map layers climb in contrast against the lit terrain: contour < grid < road < area of weight 1 <= weight 2; the exercise boundary between the two areas, its place recorded (Task 5 review m-9; D3)', () => {
    const on = (c: Rgb) => contrast(c, lit);
    const contour = on(contourOnLit);
    const road = on(over(hex('road'), ROAD_STYLE.opacity, lit));
    // The MGRS grid between the contours and the roads (1472H §5.17.21.1.15: unobtrusive), and still a line: 1.67:1. Over
    // Imagery, whose ground lies between the shadowed and the lit terrain, it stands out more, never less.
    const grid = on(parseHex(GRID_STYLE.color));
    expect([contour < grid, grid < road, grid >= 1.5]).toEqual([true, true, true]);
    expect(contrast(parseHex(GRID_STYLE.color), hex('terrainBase'))).toBeGreaterThan(grid);
    const normal = on(parseHex(areaStyle(1).color));
    const high = on(parseHex(areaStyle(2).color));
    expect(contour).toBeLessThan(road);
    expect(road).toBeLessThan(normal);
    expect(normal).toBeLessThanOrEqual(high);
    // Recorded, not ruled: in 1472H's muted ink (ruling 7) the boundary reads 4.01:1, above a weight-1 area outline's
    // 3.39:1 and below a weight-2's. Whether it should out-contrast a mission area is M1.5d's question; a change to
    // either figure, or to the order, shows here first.
    const boundary = on(hex('boundary'));
    expect([boundary, normal].map((v) => v.toFixed(2))).toEqual(['4.01', '3.39']);
    expect([normal < boundary, boundary < high]).toEqual([true, true]);
  });

  test('the map stays below every symbol in luminance', () => {
    expect(contrast(lit, bg)).toBeLessThan(contrast(hex('road'), bg));
    expect(contrast(hex('road'), bg)).toBeLessThan(contrast(hex('truth'), bg));
  });

  test('the View-as coverage wash lifts the ground in luminance only: visible, and the roads still read over the freshest cell', () => {
    const wash = terrainMaterial().uniforms.uWash.value as THREE.Color;
    const ink = wash.clone().convertLinearToSRGB();
    const white = { r: ink.r, g: ink.g, b: ink.b };
    // No hue: colour stays for meaning (spec §9 rule 1), and the wash is luminance only, as a track's age is (OD22).
    expect(Number.isNaN(hue(white))).toBe(true);
    // The freshest cell over the lit terrain, mixed as the shader mixes.
    const washed = linearMix(lit, white, COVERAGE_WASH);
    // Visible: at least 1.15:1 against the unwashed lit ground.
    expect(contrast(washed, lit)).toBeGreaterThanOrEqual(1.15);
    // A road drawn at its opacity over the freshest cell keeps at least 1.5:1 against it.
    expect(contrast(over(hex('road'), ROAD_STYLE.opacity, washed), washed)).toBeGreaterThanOrEqual(1.5);
  });

  test('the Imagery ground lies inside lit Relief\'s range, so no symbol loses contrast over it (design §4.4 F14; E1)', () => {
    const { tone } = JSON.parse(readFileSync(join(SRC, '../../scenarios/tiles/valley-of-fire/imagery.json'), 'utf8')) as { tone: ImageryTone };
    // three holds the uniforms in linear light and the shader mixes there: a linear mix's luminance lies between its ends.
    const linear = (hex: string) => {
      const { r, g, b } = parseHex(hex);
      return [r, g, b].map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    };
    const [base, lit] = [linear(COLORS.terrainBase), linear(COLORS.terrainLit)];
    const y = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    for (let v = 0; v <= 255; v++) {
      const t = imageryTone(v, tone);
      const ground = base.map((b, i) => b + (lit[i] - b) * t);
      expect(y(ground)).toBeLessThanOrEqual(y(lit) + 1e-12);
      expect(y(ground)).toBeGreaterThanOrEqual(y(base) - 1e-12);
    }
    // The shader takes the same path: the drape's shade, then Relief's own mix.
    const src = terrainMaterial().fragmentShader;
    expect(src).toContain(IMAGERY_GLSL);
    expect(src).toMatch(/uImageryOn > 0\.5 \? imageryShade\(vGround\) : clamp\(dot\(/);
    expect(src).toContain('mix(uBase, uLit, shade)');
    expect(contextMaterial.toString()).not.toMatch(/imagery/i);
  });
});

describe('lines and type (spec §9 rules 7 and 9)', () => {
  test('the width check catches every way of writing a width', () => {
    const stray: [string, boolean][] = [
      ['material.linewidth = 1.5;', true],
      ['new LineMaterial({ linewidth: 2 })', true],
      ['ctx.lineWidth = 1;', true],
      ['<line lineWidth={2} />', true],
      ['<line linewidth={2} />', true],
      ['<line lineWidth="2" />', true],
      ['<path strokeWidth={1.5} />', true],
      ['{ strokeWidth: 2 }', true],
      ["line.setAttribute('stroke-width', '1.5');", true],
      ['.leader { stroke-width: 1.5px; }', false],
      ['wideLines(8, { widthPx: 2, opacity: 1 })', true],
      ['.hud { border-bottom: 1px solid var(--line); }', false],
      ['.chip { border: 1.5px solid var(--friendly); }', false],
      ['.frame { outline: 2px solid; }', false],
      ['.ring { border-width: thin; }', false],
      ['.plain { border: solid var(--line); }', false],
      ['.box { border: var(--gap) solid var(--line); }', false],
      ['.x { border: var(--line-rule, 1px) solid; }', false],
      ['.panel { --line-rule: 3px; }', false],
      ["<div style={{ borderTop: '1px solid' }} />", true],
      ['<div style={{ borderWidth: 2 }} />', true],
      ['<div style={{ borderTop: `${w}px solid` }} />', true],
      ["el.style.border = '1px solid';", true],
    ];
    for (const [text, script] of stray) expect(strayWidths(text, script), text).not.toEqual([]);
    const clean: [string, boolean][] = [
      ['new LineMaterial({ linewidth: style.widthPx })', true],
      ['ctx.lineWidth = s.width;', true],
      ['<line lineWidth={LINE_PX.link} />', true],
      ["line.setAttribute('stroke-width', String(LINE_PX.labelLeader));", true],
      ['wideLines(8, { widthPx: LINE_PX.link, opacity: 1 })', true],
      ['* { box-sizing: border-box; }', false],
      ['.pill { border-radius: 4px; }', false],
      ['.focus { outline-offset: 2px; }', false],
      ['.chip.handover { border-style: dashed; border-color: var(--friendly); }', false],
      ['.timeline button { border: none; }', false],
      ['.a { border: 0; }', false],
      ['.b { border: var(--line-rule) solid var(--line); }', false],
      ['.c { outline: var(--line-rule) solid var(--selection); }', false],
      ['.d { border: var(--line-rule) solid var(--medium-grey); }', false],
      ["<div style={{ borderTop: 'var(--line-rule) solid var(--line)' }} />", true],
      ['const res = { outline: wideLines(MAX_TRACKS, style), leader: wideLines(8, style) };', true],
      ['const outline = drapedLoop(ring, 25, 8, height);', true],
      ['if (border === 2) return;', true],
      // How far an out-of-contact group's outline stands out from its drones, CSS px (M2a Task 7): an offset, no width.
      ['export const OUTLINE_PAD_PX = 16;', true],
    ];
    for (const [text, script] of clean) expect(strayWidths(text, script), text).toEqual([]);
    expect(thinLineTokens({ 'line-rule': '1.5px', 'line-frame': '1px', 'line-ok': '2px', 'line-em': '0.2em', line: '#243140' })).toEqual([
      '--line-rule: 1.5px',
      '--line-frame: 1px',
      '--line-em: 0.2em',
    ]);
  });

  test('every line is at least 1.5 px, and no width is written outside lineWidths.ts or a --line-* token', () => {
    for (const [name, px] of Object.entries(LINE_PX)) expect(px, name).toBeGreaterThanOrEqual(1.5);
    const offenders = thinLineTokens(cssTokens().tokens).map((t) => `${STYLESHEET} :root: ${t}`);
    for (const path of sources()) {
      if (path === LINE_WIDTHS) continue;
      for (const match of strayWidths(body(path), isScript(path))) offenders.push(`${path}: ${match}`);
    }
    expect(
      offenders,
      `line widths come from LINE_PX (${LINE_WIDTHS}) or a whole-pixel --line-* token of at least ${MIN_CSS_LINE_PX}px in app.css :root`,
    ).toEqual([]);
  });

  test('the type-size check reads every way of setting a size', () => {
    const tokens = { tiny: '11px', body: '13px' };
    const small: [string, boolean][] = [
      ['.a { font-size: 11.5px; }', false],
      ['.a { font-size: 0.8rem; }', false],
      ['.a { font-size: 0.9em; }', false],
      ['.a { font-size: 80%; }', false],
      ['.a { font-size: 8pt; }', false],
      ['.a { font-size: small; }', false],
      ['.a { font-size: var(--tiny); }', false],
      ['.a { font: 600 11px/16px Inter, sans-serif; }', false],
      ['<span style={{ fontSize: 11 }} />', true],
      ["<span style={{ fontSize: '0.75em' }} />", true],
      ["ctx.font = '10px Inter, system-ui';", true],
      ["el.style.fontSize = '11px';", true],
    ];
    for (const [text, script] of small) expect(fontSizes(text, script, tokens).filter(tooSmall), text).toHaveLength(1);
    const fine: [string, boolean][] = [
      ['.a { font-size: 12px; }', false],
      ['.a { font-size: 1rem; }', false],
      ['.a { font-size: var(--body); }', false],
      ['.a { font: 600 13px/16px Inter; }', false],
      ['button, input { font: inherit; color: inherit; }', false],
      ['.a { font-variant-numeric: tabular-nums; font-family: Inter; }', false],
      ['<span style={{ fontSize: 12 }} />', true],
      ['ctx.font = FONT;', true],
    ];
    for (const [text, script] of fine) expect(fontSizes(text, script, tokens).filter(tooSmall), text).toEqual([]);
  });

  test('one type family, IBM Plex: Sans for words, Mono for identifiers, clocks and coordinates; tabular figures; nothing under 12 px', () => {
    const css = read(STYLESHEET);
    const { tokens, rest } = cssTokens();
    expect(tokens['font-sans']).toBe("'IBM Plex Sans', 'Plex Sans Fallback', sans-serif");
    expect(tokens['font-mono']).toBe("'IBM Plex Mono', 'Plex Mono Fallback', monospace");
    expect(css).toMatch(/:root\s*{[^}]*font-family: var\(--font-sans\);/);
    // Outside the @font-face rules a family is only ever one of the two tokens, and no script sets one.
    const families = [...rest.replace(/@font-face\s*{[^}]*}/g, '').matchAll(/font-family:\s*([^;}]+)/g)].map((m) => m[1].trim());
    expect(families.length).toBeGreaterThan(0);
    expect(families.filter((f) => f !== 'var(--font-sans)' && f !== 'var(--font-mono)')).toEqual([]);
    expect(sources().filter(isScript).filter((p) => /fontFamily|font-family/.test(read(p)))).toEqual([]);
    const faces = new Set([...css.matchAll(/@font-face\s*{[^}]*?font-family:\s*'([^']+)'/g)].map((m) => m[1]));
    expect(faces).toEqual(new Set(['IBM Plex Sans', 'IBM Plex Mono', 'Plex Sans Fallback', 'Plex Mono Fallback']));
    expect(css).toMatch(/font-variant-numeric: tabular-nums/);
    expect(css).toMatch(new RegExp(`:root\\s*{[^}]*font-size: ${ROOT_PX}px`));
    const sizes = sources().flatMap((path) => fontSizes(read(path), isScript(path), tokens).map((s) => ({ path, ...s })));
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter(tooSmall).map(({ path, decl, px }) => `${path}: ${decl} (${px} px)`)).toEqual([]);
  });
});

/** The one file that writes every rate (spec §9 rule 7; D4): the text figures', the queries', the lists' and the clock's. */
const CADENCE = 'ui/rates.ts';

/** A source's code with its comments taken out: a name in a comment proves nothing of the code (Task 2 review m3). */
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

/** The top-level arguments of each call of `name(` in `text`, as source strings. */
function callArgs(text: string, name: string): string[][] {
  const calls: string[][] = [];
  for (const m of text.matchAll(new RegExp(`\\b${name}\\(`, 'g'))) {
    const args: string[] = [];
    let depth = 0;
    let start = m.index + m[0].length;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (c === '(' || c === '[' || c === '{') depth++;
      else if ((c === ')' || c === ']' || c === '}') && depth > 0) depth--;
      else if (c === ')' || (c === ',' && depth === 0)) {
        args.push(text.slice(start, i).trim());
        start = i + 1;
        if (c === ')') break;
      }
    }
    calls.push(args);
  }
  return calls;
}

describe('figure cadence (spec §9 rule 7)', () => {
  test('the argument reader splits calls at their top level', () => {
    expect(callArgs('useSampled(() => f(1, 2), FIGURE_HZ, shallowEqual, live);', 'useSampled')).toEqual([['() => f(1, 2)', 'FIGURE_HZ', 'shallowEqual', 'live']]);
    expect(callArgs('useSampled(() => useStore.getState().curr?.tick ?? 0, 2)', 'useSampled')).toEqual([['() => useStore.getState().curr?.tick ?? 0', '2']]);
  });

  test('every rate takes its value from the one cadence file: text figures at 1 Hz, queries and furniture reads at 2 Hz, the clock at 4 Hz; no rate or interval is written as a number elsewhere (spec §9 rule 7; D4)', () => {
    const found: string[] = [];
    for (const path of sources().filter(isScript)) {
      const text = read(path);
      // A sampled figure's rate is a name, never a number.
      for (const args of callArgs(text, 'useSampled')) if (/^[\d.]+$/.test(args[1] ?? '')) found.push(`${path}: useSampled(…, ${args[1]})`);
      if (path === CADENCE) continue;
      // Nor is a 1, 2 or 4 Hz rate, or its 500 or 1000 ms refresh interval, defined anywhere but the one place.
      for (const m of text.matchAll(/\b\w*(?:_HZ\s*=\s*[124]|REFRESH_MS\s*=\s*(?:500|1000))\s*;/g)) found.push(`${path}: ${m[0]}`);
    }
    expect(found).toEqual([]);
    expect(read(CADENCE)).toMatch(/export const FIGURE_HZ = 1;/);
    expect(read(CADENCE)).toMatch(/export const QUERY_HZ = 2;/);
    expect(read(CADENCE)).toMatch(/export const CLOCK_HZ = 4;/);
  });

  test("text figures read at FIGURE_HZ; the queries, the furniture reads and the simulated band at QUERY_HZ, each by its own call's argument (D4; Task 2 review m3, m5)", () => {
    /** Each `useSampled(` call's rate and each `setInterval(` call's period in a file's code, in that order. */
    const rates = (path: string) => {
      const text = code(path);
      return [...callArgs(text, 'useSampled').map((args) => `useSampled ${args[1]}`), ...callArgs(text, 'setInterval').map((args) => `setInterval ${args[1]}`)];
    };
    // The text figures: the strip's counts and message rate, the Alerts panel and the bell's and rail's badge, the Orders
    // reading, the two cards.
    const figures = ['ui/Hud.tsx', 'ui/AlertsPanel.tsx', 'ui/OrdersPanel.tsx', 'ui/DronePanel.tsx', 'ui/TrackPanel.tsx'];
    expect(Object.fromEntries(figures.map((path) => [path, rates(path)]))).toEqual({
      'ui/Hud.tsx': ['useSampled FIGURE_HZ'],
      'ui/AlertsPanel.tsx': ['useSampled FIGURE_HZ', 'setInterval 1000 / FIGURE_HZ'],
      'ui/OrdersPanel.tsx': ['setInterval FIGURE_MS'],
      // The drone card's, then the station card's (a silent drone's, M2a Task 9): the first in the file is the drone card's.
      'ui/DronePanel.tsx': ['useSampled FIGURE_HZ', 'useSampled FIGURE_HZ'],
      'ui/TrackPanel.tsx': ['useSampled FIGURE_HZ'],
    });
    for (const path of figures) expect([path, /\bQUERY_(HZ|MS)\b/.test(code(path))]).toEqual([path, false]);
    // The queries, the furniture reads and the band: geometry and clearance, not words.
    expect(rates('ui/EventStrip.tsx')).toEqual(['useSampled QUERY_HZ']);
    expect(rates('ui/useSelectionQuery.ts')).toEqual(['setInterval 1000 / hz']);
    expect(code('ui/useSelectionQuery.ts')).toMatch(/\n {2}hz = QUERY_HZ,\n/);
    expect(code('ui/OffscreenChevron.tsx')).toMatch(/if \(now - readAt >= QUERY_MS\)/);
    // Every drone query keeps that default: no caller passes a rate (the selection's, View as's behind the coverage wash, and
    // the station card's, M2a Task 9, and the exercise/Truth geometry query, M2b).
    const polled = sources()
      .filter(isScript)
      .flatMap((path) => callArgs(code(path), 'usePolledQuery').map((args) => `${path}: ${args.length} arguments`));
    expect(polled.sort()).toEqual(['ui/ExercisePanel.tsx: 4 arguments', 'ui/LensSwitch.tsx: 4 arguments', 'ui/useSelectionQuery.ts: 4 arguments', 'ui/useSelectionQuery.ts: 4 arguments']);
    for (const path of ['ui/useSelectionQuery.ts', 'ui/OffscreenChevron.tsx', 'ui/EventStrip.tsx', 'ui/LensSwitch.tsx', 'ui/ExercisePanel.tsx'])
      expect([path, /\bFIGURE_(HZ|MS)\b/.test(code(path))]).toEqual([path, false]);
  });

  test("the label layer's driver reads the furniture before it refreshes the figures, and writes the Truth count after, on the figures' frame alone (Task 8b review C1; D7; Task 2 review m1, m6)", () => {
    const text = code('ui/LabelLayer.tsx');
    const start = text.indexOf('driver.update = (');
    const driver = text.slice(start, text.indexOf('\n    };\n', start));
    const furniture = driver.indexOf('readsFurniture(st.refreshedAt, chromeAt, now, ');
    const collect = driver.indexOf('collectLabels(st, marks, ');
    const written = driver.lastIndexOf('writeCount(now);');
    // Read before the refresh, a refresh frame reads the furniture too (`readsFurniture`'s figure term); after it, never.
    expect({ furniture: furniture > 0, beforeCollect: furniture < collect, countAfter: written > collect }).toEqual({ furniture: true, beforeCollect: true, countAfter: true });
    // The count's own frame: the one whose `collectLabels` refreshed the figures (`refreshedAt` is that frame's `now`).
    const calls = callArgs(text, 'countToWrite').filter((args) => !args[0].includes(':'));
    expect(calls).toEqual([['st.shownUntracked', 'st.untrackedHidden', 'st.refreshedAt === now']]);
  });

  test("the cards read the drone query's answer with their figures at FIGURE_HZ, never live, and again at once when their answers change (D4; Task 2 review m4)", () => {
    // Each card's key, exactly: the drone card counts its own drone's answer alone, the track card its custodian's, any drone.
    // The drone card's answer goes through the one rule (`usableInfo`), the track card's through its stricter form (`cardInfo`:
    // while playback stands still, only the answer for the tick shown; Task 12d B4).
    const cards = {
      'ui/DronePanel.tsx': { key: 'const answers = useStore((s) => answersKey(s, id));', resampledOn: 'answers', answer: /usableInfo\(s\.droneInfo, s\.curr\)/ },
      'ui/TrackPanel.tsx': { key: 'const answers = useStore((s) => answersKey(s));', resampledOn: '`${liveHigh}:${answers}`', answer: /cardInfo\(s\.droneInfo, s\.curr, standsStill\(s\)\)/ },
    };
    for (const [path, want] of Object.entries(cards)) {
      const text = code(path);
      // No selector hands a card the answer live: the store's `droneInfo`, and the station's record of a silent drone
      // (`stationInfo`, M2a Task 9), reach it through its sample alone.
      const live = callArgs(text, 'useStore')
        .map((args) => args[0])
        .filter((selector) => /stationInfo|droneInfo|usableInfo|cardInfo/.test(selector));
      const [sampled] = callArgs(text, 'useSampled');
      expect({
        path,
        live,
        sampledAnswer: want.answer.test(sampled?.[0] ?? ''),
        rate: sampled?.[1],
        resampledOn: sampled?.[3],
        answersKey: text.includes(want.key),
        keys: callArgs(text, 'answersKey').length,
        shown: /const info = sampled\.info;/.test(text),
      }).toEqual({ path, live: [], sampledAnswer: true, rate: 'FIGURE_HZ', resampledOn: want.resampledOn, answersKey: true, keys: 1, shown: true });
    }
  });

  test("the station card reads the station's answer with its words at FIGURE_HZ, never live, and again at once when the answer changes (D4; M2a Task 9)", () => {
    const text = code('ui/DronePanel.tsx');
    // The second sample in the file is the silent drone's card: the station's answer about its drone, drawn by the one rule.
    const [, station] = callArgs(text, 'useSampled');
    expect({
      answer: /s\.stationInfo\?\.id === id && answersFor\(s\.stationInfo\.tick, s\.curr\) \? s\.stationInfo : null/.test(station?.[0] ?? ''),
      rate: station?.[1],
      resampledOn: station?.[3],
      key: text.includes('const answers = useStore((s) => stationAnswersKey(s, id));'),
      keys: callArgs(text, 'stationAnswersKey').length,
    }).toEqual({ answer: true, rate: 'FIGURE_HZ', resampledOn: 'answers', key: true, keys: 1 });
    // The heard drone's Radio section takes the station's answer through the drone card's own sample, by the same rule.
    const [heard] = callArgs(text, 'useSampled');
    expect(/station: s\.stationInfo\?\.id === id && answersFor\(s\.stationInfo\.tick, s\.curr\) \? s\.stationInfo : null/.test(heard?.[0] ?? '')).toBe(true);
  });

  test("the browser tests wait out the labels' text read by FIGURE_MS, never by a number of the 2 Hz era (D4)", () => {
    const e2e = (path: string) => readFileSync(join(SRC, '..', 'e2e', path), 'utf8');
    const body = (text: string, head: string) => text.slice(text.indexOf(head), text.indexOf('\n}\n', text.indexOf(head)));
    expect(e2e('readability.spec.ts')).toMatch(/\nconst SETTLE_MS = FIGURE_MS \+ \d+;/);
    expect(body(e2e('capture-m1-5.spec.ts'), 'async function still(')).toMatch(/\}, FIGURE_MS \+ \d+\)/);
    expect(body(e2e('frame.ts'), 'export async function framesSettled(')).toMatch(/Math\.max\(FIGURE_MS \+ \d+,/);
    expect(body(e2e('smoke.spec.ts'), 'async function framesWhileStill(')).toMatch(/waitForTimeout\(FIGURE_MS \+/);
  });
});

describe('render on demand (Task 8b, CD1)', () => {
  test("no stage chrome runs its own animation-frame loop: the compass, the scale bar, the zoom pair, the hover chevron and the cursor readout step with the canvas's frames and the pointer (render on demand; M1.5a carry)", () => {
    for (const file of ['ui/StageChrome.tsx', 'ui/CursorReadout.tsx', 'ui/HoverChevron.tsx']) {
      const src = readFileSync(join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect([file, /requestAnimationFrame\(/.test(src)]).toEqual([file, false]);
    }
  });
});

describe('label keys', () => {
  test("no source, unit test or browser test selects labels by a key prefix: a track's `1` also starts the MGRS grid's keys (`11…`) and M2a's (`10…`), so a kind is read by its key's span (`isKey`, `labelKeys`; Task 4 review m-4)", () => {
    /** Every script and stylesheet under web/`dir`, the WASM package's aside, relative to web/ with `/`. */
    const files = (dir: string): string[] =>
      readdirSync(join(SRC, '..', dir)).flatMap((name) => {
        const path = `${dir}/${name}`;
        if (statSync(join(SRC, '..', path)).isDirectory()) return name === 'wasm' ? [] : files(path);
        return /\.(ts|tsx|css|mjs|js)$/.test(name) ? [path] : [];
      });
    const scanned = [...files('src'), ...files('e2e')];
    expect(scanned).toEqual(expect.arrayContaining(['src/ui/LabelLayer.tsx', 'src/ui/LabelLayer.test.ts', 'e2e/frame.ts', 'e2e/smoke.spec.ts', 'e2e/capture-m1d.spec.ts']));
    // An attribute prefix selector on the key, comments included.
    const prefix = /data-key\s*\^=/;
    expect(scanned.filter((path) => prefix.test(readFileSync(join(SRC, '..', path), 'utf8')))).toEqual([]);
  });
});
