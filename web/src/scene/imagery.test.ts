import { expect, test, vi } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import { IMAGERY_CAPTION, IMAGERY_GLSL, type ImageryHeader, type ImageryTone, acquiredText, imageryCaption, imageryProblem, imageryTone, imageryUv, loadImagery } from './imagery';

const TILE = { cols: 1024, rows: 1024, cell_m: 10 } as TerrainHeader;
const tone = { lo: 105.64, hi: 186.11, gamma: 1.5 };
const header = (): ImageryHeader => ({
  format: 'skein-imagery-v1', px: 2048, m_per_px: 2.5, origin_e: -5, origin_n: -5, size_m: 10240, tone, quality: 73,
  tiles: (['sw', 'se', 'nw', 'ne'] as const).map((quad, i) => ({ quad, file: `imagery-${quad}.jpg`, qx: i % 2, qy: Math.floor(i / 2), bytes: 1, sha256: '' })),
  provenance: { imagery: '', epsg: 32611, scenes: [], acquired: ['2022-06-12'], source: { url: '', params: [], fetched: '' } },
});

test("the tone stretches lo..hi onto 0..1 by its gamma and clamps outside, so no ground passes lit Relief (E1)", () => {
  expect([imageryTone(105.64, tone), imageryTone(186.11, tone), imageryTone(0, tone), imageryTone(255, tone)]).toEqual([0, 1, 0, 1]);
  expect(imageryTone((105.64 + 186.11) / 2, tone)).toBeCloseTo(0.5 ** 1.5, 12);
});

test("the shader's tone is the TypeScript one, byte for byte: the same stretch, clamp and gamma (E1)", () => {
  // The GLSL function's expression read as JavaScript, the sampled byte arriving as v / 255 (an R8 texel), the tone uniform
  // as `Terrain` sets it: (lo, hi, gamma).
  const expr = /float imageryTone\(float v\) \{\s*return ([^;]+);/.exec(IMAGERY_GLSL)?.[1];
  expect(expr).toBeTypeOf('string');
  const js = expr!.replace(/uTone\.x/g, 't.lo').replace(/uTone\.y/g, 't.hi').replace(/uTone\.z/g, 't.gamma');
  const shader = new Function('v', 't', 'pow', 'clamp', `return ${js};`) as (v: number, t: ImageryTone, pow: (a: number, b: number) => number, clamp: (x: number, a: number, b: number) => number) => number;
  const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
  for (let v = 0; v <= 255; v++) expect(shader(v / 255, tone, Math.pow, clamp), `luma ${v}`).toBeCloseTo(imageryTone(v, tone), 12);
});

test('a ground point finds its quadrant and its place in it, v northward: sw holds the origin, ne the far corner', () => {
  const h = header();
  expect(imageryUv(-5, -5, h)).toEqual({ quad: 0, u: 0, v: 0 });
  expect(imageryUv(5115, 5115, h)).toEqual({ quad: 3, u: 0, v: 0 });
  expect(imageryUv(3835, 6395, h)).toEqual({ quad: 2, u: 0.75, v: 0.25 });
  expect(imageryUv(10235, 10235, h)).toEqual({ quad: 3, u: 1, v: 1 });
  expect(imageryUv(10236, 0, h)).toBeNull();
});

test('a header that does not fit the tile is refused with why (Review Focus 1)', () => {
  expect(imageryProblem(header(), TILE)).toBeNull();
  expect(imageryProblem({ ...header(), format: 'other' }, TILE)).toMatch(/unknown format/);
  expect(imageryProblem({ ...header(), px: 1024 }, TILE)).toMatch(/not the tile's 10240 m/);
  expect(imageryProblem({ ...header(), origin_e: 0 }, TILE)).toMatch(/pixel corner/);
  expect(imageryProblem({ ...header(), tiles: header().tiles.slice().reverse() }, TILE)).toMatch(/not sw, se, nw, ne/);
  expect(imageryProblem({ ...header(), tone: { lo: 190, hi: 100, gamma: 1.5 } }, TILE)).toMatch(/tone/);
});

const reply = (body: unknown, ok = true, html = false) => ({
  ok,
  headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? (html ? 'text/html' : 'application/json') : null) },
  json: async () => body,
  blob: async () => new Blob([JSON.stringify(body)]),
});

test('the loader reads the header beside the tile and its four tiles once each, in order; the app page or a failed tile is a problem, never a throw', async () => {
  const urls: string[] = [];
  const fetchOk = vi.fn(async (u: string) => (urls.push(u), reply(u.endsWith('imagery.json') ? header() : 'jpeg')));
  const decode = vi.fn(async () => ({ width: 2048, height: 2048 }) as unknown as ImageBitmap);
  const r = await loadImagery('http://h/tiles/valley-of-fire/tile.json', TILE, fetchOk, decode);
  expect('imagery' in r && r.imagery.textures.length).toBe(4);
  expect(urls).toEqual(['imagery.json', 'imagery-sw.jpg', 'imagery-se.jpg', 'imagery-nw.jpg', 'imagery-ne.jpg'].map((f) => `http://h/tiles/valley-of-fire/${f}`));
  // No imagery beside this tile: the server answers with the app's page.
  expect(await loadImagery('http://h/t/tile.json', TILE, async () => reply('<html>', true, true), decode)).toEqual({ problem: 'none', why: 'this terrain has no imagery' });
  const failing = async (u: string) => (u.endsWith('ne.jpg') ? reply(null, false) : reply(u.endsWith('imagery.json') ? header() : 'jpeg'));
  expect(await loadImagery('http://h/t/tile.json', TILE, failing, decode)).toEqual({ problem: 'failed', why: 'imagery-ne.jpg not loaded' });
  const corrupt = vi.fn(async () => Promise.reject(new Error('The source image could not be decoded.')));
  expect(await loadImagery('http://h/t/tile.json', TILE, fetchOk, corrupt)).toEqual({ problem: 'failed', why: 'The source image could not be decoded.' });
});

test("the caption's date reads as the Layers panel prints it", () => {
  expect([acquiredText(['2022-06-12']), acquiredText(['2022-06-12', '2022-07-02'])]).toEqual(['12 June 2022', '12 June to 2 July 2022']);
});

test('the Basemap row says what Imagery is before it loads, its date once loaded, and what its load is doing (E4)', () => {
  const loaded = { tileUrl: '', header: header(), textures: [] };
  expect([imageryCaption(null, 'idle'), imageryCaption(null, 'loading'), imageryCaption(null, 'failed'), imageryCaption(loaded, 'idle')]).toEqual([
    IMAGERY_CAPTION,
    `${IMAGERY_CAPTION} · loading…`,
    `${IMAGERY_CAPTION} · could not be loaded`,
    'Imagery: USDA NAIP, 12 June 2022, gray at 2.5 m',
  ]);
});
