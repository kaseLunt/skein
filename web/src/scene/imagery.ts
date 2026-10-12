import * as THREE from 'three';
import type { TerrainHeader } from '../transport/types';
import { isAppPage } from '../worker/load';

/*
 * The Imagery basemap (design §4.4 F14; OD12; notes §6): USDA NAIP 2022 as luminance only, four 2048 px gray JPEGs at
 * 2.5 m over the exercise area, beside the tile (`imagery.json`, which tile.json never names; E2). The store fetches it on
 * the first switch (`setBasemap`, E5); the terrain's own shader draws it through `imageryTone` into Relief's range
 * [terrainBase, terrainLit] (E1), so no ground is brighter than lit Relief and every symbol-contrast check holds. Display
 * only: the worker and the engine never read it.
 */

export const IMAGERY_FORMAT = 'skein-imagery-v1';
/** The four tiles, in the header's order and the shader's sampler order: south-west, south-east, north-west, north-east. */
export const QUADS = ['sw', 'se', 'nw', 'ne'] as const;

/** The stretch the build tool measured (the mosaic's 0.5th and 99.5th luma percentiles, 0–255) and the gamma after it. */
export interface ImageryTone {
  lo: number;
  hi: number;
  gamma: number;
}

/** `imagery.json` (`tools/terrain/build_tile.py --imagery`). */
export interface ImageryHeader {
  format: string;
  px: number;
  m_per_px: number;
  /** The drape's south-west corner in the tile's ENU frame, m: the tile's pixel corner, half a cell before sample (0, 0). */
  origin_e: number;
  origin_n: number;
  size_m: number;
  tone: ImageryTone;
  quality: number;
  tiles: { quad: (typeof QUADS)[number]; file: string; qx: number; qy: number; bytes: number; sha256: string }[];
  provenance: { imagery: string; epsg: number; scenes: string[]; acquired: string[]; source: { url: string; params: object[]; fetched: string } };
}

/** A loaded drape: its header and the four tiles as R8 textures, in `QUADS` order. */
export interface Imagery {
  tileUrl: string;
  header: ImageryHeader;
  textures: THREE.Texture[];
}

/** Where luma `v` (0–255) stands between the tone's `lo` and `hi`, raised to its gamma: 0–1. The shader's `imageryTone`. */
export function imageryTone(v: number, t: ImageryTone): number {
  return Math.min(1, Math.max(0, (v - t.lo) / (t.hi - t.lo))) ** t.gamma;
}

/**
 * The quadrant (`QUADS` index) holding ENU (e, n), and the point's texture coordinates in it: u eastward, v southward from the
 * tile's north edge, as the JPEG's rows run (decoded as stored, row 0 the north: the shader's `imageryAt`); null off the drape.
 */
export function imageryUv(e: number, n: number, h: Pick<ImageryHeader, 'origin_e' | 'origin_n' | 'size_m'>): { quad: number; u: number; v: number } | null {
  const half = h.size_m / 2;
  const [x, y] = [(e - h.origin_e) / half, (n - h.origin_n) / half];
  if (!(x >= 0 && x <= 2 && y >= 0 && y <= 2)) return null;
  const [qx, qy] = [Math.min(1, Math.floor(x)), Math.min(1, Math.floor(y))];
  return { quad: qy * 2 + qx, u: x - qx, v: 1 - (y - qy) };
}

/** Why `h` is not the drape `tile` expects; null when it is. */
export function imageryProblem(h: ImageryHeader, tile: Pick<TerrainHeader, 'cols' | 'cell_m'>): string | null {
  const side = tile.cols * tile.cell_m;
  if (h.format !== IMAGERY_FORMAT) return `unknown format ${h.format}`;
  if (h.size_m !== side || h.px * h.m_per_px * 2 !== side) return `spans ${h.size_m} m in tiles of ${h.px} px at ${h.m_per_px} m, not the tile's ${side} m`;
  if (h.origin_e !== -tile.cell_m / 2 || h.origin_n !== -tile.cell_m / 2) return `starts at (${h.origin_e}, ${h.origin_n}) m, not the tile's pixel corner`;
  if (h.tiles.map((t) => t.quad).join() !== QUADS.join()) return `tiles ${h.tiles.map((t) => t.quad).join(', ')}, not ${QUADS.join(', ')}`;
  if (!(h.tone.lo < h.tone.hi && h.tone.gamma > 0)) return `a tone of ${JSON.stringify(h.tone)}`;
  return null;
}

type Reply = { ok: boolean; headers: { get(name: string): string | null }; json(): Promise<unknown>; blob(): Promise<Blob> };
type Decode = (b: Blob) => Promise<TexImageSource>;
/** A loaded drape, or why there is none: `none` for a terrain without imagery, `failed` for one that did not load. */
export type ImageryLoad = { imagery: Imagery } | { problem: 'none' | 'failed'; why: string };

/**
 * A JPEG decoded off the main thread as the file stores it, row 0 the north. No orientation option is asked of the decoder,
 * so north-up rests on no engine's support for one (the shader runs v from each tile's north edge, `imageryAt`); the texture's
 * `flipY` does not apply to an `ImageBitmap` either.
 */
const decodeGray: Decode = (b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });

/** How long one of the drape's files may take to arrive, ms: a stalled request fails the load, so a later switch tries again. */
export const IMAGERY_FETCH_MS = 30_000;

/** `fetch`, given up after `ms` (Review Focus 1): a host that stalls never leaves the drape loading for good. */
export const timedFetch =
  (ms: number) =>
  (u: string): Promise<Reply> =>
    fetch(u, { signal: AbortSignal.timeout(ms) });

/** Free decoded tiles at once rather than leaving about 16 MB each to the collector: an `ImageBitmap` closes, the rest has nothing to free. */
export function closeImages(images: readonly unknown[]): void {
  for (const image of images) (image as { close?: () => void } | null)?.close?.();
}

/**
 * One gray tile as the terrain samples it: one byte a texel (R8), mipmapped, filtered, never color-managed. The texture keeps
 * its decoded bitmap, so a WebGL context restore can upload it again: about 16 MB a tile as RGBA, 64 MB in all, beside the
 * 22 MB of R8 on the GPU (the release note's limits).
 */
function grayTexture(image: TexImageSource): THREE.Texture {
  const t = new THREE.Texture(image as THREE.Texture['image']);
  t.format = THREE.RedFormat;
  t.colorSpace = THREE.NoColorSpace;
  t.flipY = false;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/**
 * The drape beside `tileUrl`: its header and four tiles, each fetched once, each given up after `IMAGERY_FETCH_MS` by default;
 * never throws (Review Focus 1). A load that fails closes the tiles it had decoded.
 */
export async function loadImagery(tileUrl: string, tile: Pick<TerrainHeader, 'cols' | 'cell_m'>, fetchFn: (u: string) => Promise<Reply> = timedFetch(IMAGERY_FETCH_MS), decode: Decode = decodeGray): Promise<ImageryLoad> {
  const images: TexImageSource[] = [];
  // The file asked for now, so a timeout names it.
  let asking = 'imagery.json';
  const failed = (why: string): ImageryLoad => (closeImages(images), { problem: 'failed', why });
  try {
    const at = new URL(asking, tileUrl).href;
    const r = await fetchFn(at);
    if (!r.ok || isAppPage(r.headers)) return { problem: 'none', why: 'this terrain has no imagery' };
    const header = (await r.json()) as ImageryHeader;
    const refused = imageryProblem(header, tile);
    if (refused) return failed(refused);
    for (const t of header.tiles) {
      asking = t.file;
      const f = await fetchFn(new URL(t.file, at).href);
      if (!f.ok || isAppPage(f.headers)) return failed(`${t.file} not loaded`);
      images.push(await decode(await f.blob()));
    }
    return { imagery: { tileUrl, header, textures: images.map(grayTexture) } };
  } catch (e) {
    // `AbortSignal.timeout`'s reason, a `DOMException` (an `Error` in browsers, not everywhere).
    if ((e as { name?: unknown } | null)?.name === 'TimeoutError') return failed(`${asking} timed out`);
    return failed(e instanceof Error ? e.message : String(e));
  }
}

/**
 * The loader the store calls; tests put a stand-in here, and a smoke test shortens `fetchMs` (`window.__skeinImagery`) to
 * time a stalled file out without waiting the full bound.
 */
export const imageryLoader = {
  fetchMs: IMAGERY_FETCH_MS,
  load: (tileUrl: string, tile: Pick<TerrainHeader, 'cols' | 'cell_m'>): Promise<ImageryLoad> => loadImagery(tileUrl, tile, timedFetch(imageryLoader.fetchMs)),
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The acquisition days as the Layers caption prints them: `12 June 2022`, or a range within one year. */
export function acquiredText(days: readonly string[]): string {
  const d = days.map((s) => s.split('-').map(Number));
  const word = ([y, m, day]: number[], year: boolean) => `${day} ${MONTHS[m - 1]}${year ? ` ${y}` : ''}`;
  return d.length === 1 ? word(d[0], true) : `${word(d[0], false)} to ${word(d[d.length - 1], true)}`;
}

/** The Basemap row's caption (design §4.11): what Imagery is, before it is fetched. */
export const IMAGERY_CAPTION = 'Imagery: USDA NAIP, gray at 2.5 m; loads the first time it is shown';

/** The Basemap row's caption now: its date once loaded (the load clause gone), else what the load is doing (E4). */
export function imageryCaption(imagery: Imagery | null, state: 'idle' | 'loading' | 'failed'): string {
  if (imagery) return `Imagery: USDA NAIP, ${acquiredText(imagery.header.provenance.acquired)}, gray at 2.5 m`;
  if (state === 'loading') return `${IMAGERY_CAPTION} · loading…`;
  return state === 'failed' ? `${IMAGERY_CAPTION} · could not be loaded` : IMAGERY_CAPTION;
}

/**
 * The drape in the terrain's shader (E1): the four tiles sampled each at its own coordinates (`imageryAt`, `imageryUv`'s
 * rule), so the mipmap chosen is the ground's own on both sides of a seam, and the quadrant's weight picks one; then the
 * tone. Each tile's v runs south from its north edge, as its rows were decoded.
 */
export const IMAGERY_GLSL = /* glsl */ `
  uniform sampler2D uImagery[4];
  uniform float uImageryOn;
  uniform vec3 uTone;
  uniform vec2 uImageryOrigin;
  uniform float uImageryHalf;
  float imageryTone(float v) {
    return pow(clamp((v * 255.0 - uTone.x) / (uTone.y - uTone.x), 0.0, 1.0), uTone.z);
  }
  vec2 imageryAt(vec2 q, vec2 corner) {
    vec2 t = clamp(q - corner, 0.0, 1.0);
    return vec2(t.x, 1.0 - t.y);
  }
  float imageryShade(vec2 g) {
    vec2 q = (g - uImageryOrigin) / uImageryHalf;
    vec2 c = clamp(floor(q), 0.0, 1.0);
    float l = texture2D(uImagery[0], imageryAt(q, vec2(0.0, 0.0))).r * (1.0 - c.x) * (1.0 - c.y)
      + texture2D(uImagery[1], imageryAt(q, vec2(1.0, 0.0))).r * c.x * (1.0 - c.y)
      + texture2D(uImagery[2], imageryAt(q, vec2(0.0, 1.0))).r * (1.0 - c.x) * c.y
      + texture2D(uImagery[3], imageryAt(q, vec2(1.0, 1.0))).r * c.x * c.y;
    return imageryTone(l);
  }
`;
