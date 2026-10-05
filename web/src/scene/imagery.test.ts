import { expect, test, vi } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import {
  IMAGERY_CAPTION,
  IMAGERY_FETCH_MS,
  IMAGERY_GLSL,
  type ImageryHeader,
  type ImageryTone,
  acquiredText,
  closeImages,
  imageryCaption,
  imageryLoader,
  imageryProblem,
  imageryTone,
  imageryUv,
  loadImagery,
  timedFetch,
} from './imagery';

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

test("a ground point finds its quadrant and its place in it, v from the tile's north edge as the JPEG's rows run: sw holds the origin, ne the far corner (m-6)", () => {
  const h = header();
  // The origin is the south-west tile's south-west corner: its last row.
  expect(imageryUv(-5, -5, h)).toEqual({ quad: 0, u: 0, v: 1 });
  expect(imageryUv(5115, 5115, h)).toEqual({ quad: 3, u: 0, v: 1 });
  expect(imageryUv(3835, 6395, h)).toEqual({ quad: 2, u: 0.75, v: 0.75 });
  // The far corner: the north-east tile's first row, its last column.
  expect(imageryUv(10235, 10235, h)).toEqual({ quad: 3, u: 1, v: 0 });
  expect(imageryUv(10236, 0, h)).toBeNull();
});

test('a header that does not fit the tile is refused with why (Review Focus 1)', () => {
  expect(imageryProblem(header(), TILE)).toBeNull();
  expect(imageryProblem({ ...header(), format: 'other' }, TILE)).toMatch(/unknown format/);
  expect(imageryProblem({ ...header(), px: 1024 }, TILE)).toMatch(/not the tile's 10240 m/);
  expect(imageryProblem({ ...header(), origin_e: 0 }, TILE)).toMatch(/pixel corner/);
  expect(imageryProblem({ ...header(), tiles: header().tiles.slice().reverse() }, TILE)).toMatch(/not sw, se, nw, ne/);
  expect(imageryProblem({ ...header(), tone: { lo: 190, hi: 100, gamma: 1.5 } }, TILE)).toMatch(/tone/);
  // A gamma of 0 would draw the whole drape at lit Relief (`pow(x, 0)` is 1), a negative one inverted (m-3).
  expect(imageryProblem({ ...header(), tone: { lo: 100, hi: 190, gamma: 0 } }, TILE)).toMatch(/tone/);
  expect(imageryProblem({ ...header(), tone: { lo: 100, hi: 190, gamma: -1.5 } }, TILE)).toMatch(/tone/);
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

test('a file that stalls times out and fails the load, naming it; the default fetch gives each file up after IMAGERY_FETCH_MS (m-4)', async () => {
  const decode = async () => ({}) as ImageBitmap;
  // A request aborted by its signal's timeout rejects with a TimeoutError.
  const timeout = Object.assign(new Error('signal timed out'), { name: 'TimeoutError' });
  const stalls = async (u: string) => (u.endsWith('se.jpg') ? Promise.reject(timeout) : reply(u.endsWith('imagery.json') ? header() : 'jpeg'));
  expect(await loadImagery('http://h/t/tile.json', TILE, stalls, decode)).toEqual({ problem: 'failed', why: 'imagery-se.jpg timed out' });
  // `timedFetch` hands fetch a signal that aborts after its bound: a fetch that waits on its signal alone is given up.
  const real = globalThis.fetch;
  const asked: (AbortSignal | undefined)[] = [];
  globalThis.fetch = ((_u: string, init?: RequestInit) => {
    asked.push(init?.signal ?? undefined);
    return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
  }) as typeof fetch;
  try {
    expect(await loadImagery('http://h/t/tile.json', TILE, timedFetch(20), decode)).toEqual({ problem: 'failed', why: 'imagery.json timed out' });
    expect(asked.map((s) => s instanceof AbortSignal)).toEqual([true]);
  } finally {
    globalThis.fetch = real;
  }
  // The bound the app's loader uses: 30 s a file. The largest tile, 417 kB, takes about 3.3 s at 1 Mbit/s: only a stall
  // reaches it.
  expect([IMAGERY_FETCH_MS, imageryLoader.fetchMs]).toEqual([30_000, 30_000]);
});

test('a load that fails closes the tiles it decoded; one that lands keeps them all, for a context restore (m-5)', async () => {
  const decoded: { close: ReturnType<typeof vi.fn> }[] = [];
  const decode = async () => {
    const b = { close: vi.fn() };
    decoded.push(b);
    return b as unknown as ImageBitmap;
  };
  const failing = async (u: string) => (u.endsWith('ne.jpg') ? reply(null, false) : reply(u.endsWith('imagery.json') ? header() : 'jpeg'));
  expect(await loadImagery('http://h/t/tile.json', TILE, failing, decode)).toEqual({ problem: 'failed', why: 'imagery-ne.jpg not loaded' });
  expect(decoded.map((b) => b.close.mock.calls.length)).toEqual([1, 1, 1]);
  decoded.length = 0;
  const ok = async (u: string) => reply(u.endsWith('imagery.json') ? header() : 'jpeg');
  expect('imagery' in (await loadImagery('http://h/t/tile.json', TILE, ok, decode))).toBe(true);
  expect(decoded.map((b) => b.close.mock.calls.length)).toEqual([0, 0, 0, 0]);
  // `closeImages` closes what can close, and passes over the rest.
  const one = { close: vi.fn() };
  closeImages([one, null, {}]);
  expect(one.close).toHaveBeenCalledTimes(1);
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
