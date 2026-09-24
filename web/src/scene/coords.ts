import type { TerrainHeader } from '../transport/types';

/** Engine ENU meters → three.js: x = east, y = up, z = −north. */
export function enuToThree(e: number, n: number, u: number): [number, number, number] {
  return [e, u, -n];
}

/** three.js yaw (rotation about +Y) for a heading clockwise from north; models face −Z. */
export function headingToYaw(heading: number): number {
  return -heading;
}

/** Bilinear terrain height in meters, clamped to the tile (mirrors `Terrain::height_at`). */
export function heightAt(h: TerrainHeader, heights: Uint16Array, e: number, n: number): number {
  const w = (h.cols - 1) * h.cell_m;
  const d = (h.rows - 1) * h.cell_m;
  const fx = Math.min(Math.max(e, 0), w) / h.cell_m;
  const fy = Math.min(Math.max(n, 0), d) / h.cell_m;
  const c0 = Math.min(Math.floor(fx), h.cols - 2);
  const r0 = Math.min(Math.floor(fy), h.rows - 2);
  const tx = fx - c0;
  const ty = fy - r0;
  const s = (c: number, r: number) => h.height_offset_m + heights[r * h.cols + c] * h.height_scale_m;
  const south = s(c0, r0) + (s(c0 + 1, r0) - s(c0, r0)) * tx;
  const north = s(c0, r0 + 1) + (s(c0 + 1, r0 + 1) - s(c0, r0 + 1)) * tx;
  return south + (north - south) * ty;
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
