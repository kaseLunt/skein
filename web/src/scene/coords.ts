import type { TerrainHeader, Vec2 } from '../transport/types';

/** Engine ENU meters → three.js: x = east, y = up, z = −north. */
export function enuToThree(e: number, n: number, u: number): [number, number, number] {
  return [e, u, -n];
}

/** three.js yaw (rotation about +Y) for a heading clockwise from north; models face −Z. */
export function headingToYaw(heading: number): number {
  return -heading;
}

/** The height of grid post (c, r), m. */
function post(h: TerrainHeader, heights: Uint16Array, c: number, r: number): number {
  return h.height_offset_m + heights[r * h.cols + c] * h.height_scale_m;
}

/**
 * Bilinear terrain height in meters, clamped to the tile (mirrors `Terrain::height_at`). The
 * display frame calls it for every drone every rendered frame, so it allocates nothing.
 */
export function heightAt(h: TerrainHeader, heights: Uint16Array, e: number, n: number): number {
  const w = (h.cols - 1) * h.cell_m;
  const d = (h.rows - 1) * h.cell_m;
  const fx = Math.min(Math.max(e, 0), w) / h.cell_m;
  const fy = Math.min(Math.max(n, 0), d) / h.cell_m;
  const c0 = Math.min(Math.floor(fx), h.cols - 2);
  const r0 = Math.min(Math.floor(fy), h.rows - 2);
  const tx = fx - c0;
  const ty = fy - r0;
  const sw = post(h, heights, c0, r0);
  const nw = post(h, heights, c0, r0 + 1);
  const south = sw + (post(h, heights, c0 + 1, r0) - sw) * tx;
  const north = nw + (post(h, heights, c0 + 1, r0 + 1) - nw) * tx;
  return south + (north - south) * ty;
}

/** Whether (e, n) lies on the tile. */
export function onTile(h: TerrainHeader, e: number, n: number): boolean {
  return e >= 0 && e <= (h.cols - 1) * h.cell_m && n >= 0 && n <= (h.rows - 1) * h.cell_m;
}

/** Point `p` kept on the tile, each coordinate clamped to its edges (mirrors `Terrain::clamp`). */
export function clampToTile(h: TerrainHeader, p: Vec2): Vec2 {
  const w = (h.cols - 1) * h.cell_m;
  const d = (h.rows - 1) * h.cell_m;
  return { e: Math.min(Math.max(p.e, 0), w), n: Math.min(Math.max(p.n, 0), d) };
}

export function tileCenter(h: TerrainHeader, heights: Uint16Array): [number, number, number] {
  const e = ((h.cols - 1) * h.cell_m) / 2;
  const n = ((h.rows - 1) * h.cell_m) / 2;
  return enuToThree(e, n, heightAt(h, heights, e, n));
}

/** Sample stride that keeps the rendered terrain at or under `maxPerSide` vertices per side. */
export function downsampleFactor(cols: number, rows: number, maxPerSide = 512): number {
  return Math.max(1, Math.ceil(Math.max(cols, rows) / maxPerSide));
}

/**
 * The samples the rendered terrain mesh runs through along an axis of `samples`: every `step`-th, and always the last, so
 * the mesh reaches the tile's edge (pre-flight H5). The tile mesh (`buildTerrainGeometry`) and the context ring's skirt
 * under its edge (`ringGeometry`) both read them.
 */
export function meshPosts(samples: number, step: number): Int32Array {
  const out = new Int32Array(Math.ceil((samples - 1) / step) + 1);
  for (let k = 0; k < out.length; k++) out[k] = Math.min(k * step, samples - 1);
  return out;
}
