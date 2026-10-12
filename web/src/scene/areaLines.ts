import type { Vec2 } from '../transport/types';

/**
 * A closed polygon as line segments draped on the terrain, in three.js coordinates
 * (x = e, y = u, z = −n): each edge is split into equal pieces at most `stepM` long so the line
 * follows the ground, each point lifted `liftM` above `height(e, n)`. `stepM = Infinity` keeps
 * every edge whole. Every vertex is a piece endpoint, each piece starts where the last one ended,
 * and a repeated vertex adds no zero-length piece. Returns six floats per segment.
 */
export function drapedLoop(polygon: Vec2[], stepM: number, liftM: number, height: (e: number, n: number) => number): Float32Array {
  // Zero or a negative step would never finish an edge; NaN would silently drop every edge.
  if (!(stepM > 0)) throw new Error(`drapedLoop: stepM must be a positive length or Infinity, got ${stepM}`);
  const out: number[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const length = Math.hypot(b.e - a.e, b.n - a.n);
    if (length === 0) continue;
    const pieces = Math.max(1, Math.ceil(length / stepM));
    let e0 = a.e;
    let n0 = a.n;
    let u0 = height(e0, n0) + liftM;
    for (let k = 1; k <= pieces; k++) {
      // The last piece ends exactly on the next vertex.
      const e1 = k === pieces ? b.e : a.e + ((b.e - a.e) * k) / pieces;
      const n1 = k === pieces ? b.n : a.n + ((b.n - a.n) * k) / pieces;
      const u1 = height(e1, n1) + liftM;
      out.push(e0, u0, -n0, e1, u1, -n1);
      e0 = e1;
      n0 = n1;
      u0 = u1;
    }
  }
  return new Float32Array(out);
}

/** The vertex mean of a polygon: where its label goes first. */
export function centroid(polygon: Vec2[]): Vec2 {
  let e = 0;
  let n = 0;
  for (const p of polygon) {
    e += p.e;
    n += p.n;
  }
  return { e: e / polygon.length, n: n / polygon.length };
}

/** Where along each edge its label may stand, tried in this order: the middle of every side, then its quarters. */
export const ALONG_EDGE = [0.5, 0.25, 0.75] as const;

/**
 * The points along a polygon's outline its label may stand by when its vertex mean has no room (OD42 1), in the order they
 * are tried: every edge's midpoint, edge by edge, then every edge's quarter points (`ALONG_EDGE`), so a label tries the
 * middle of each side before it slides along one; each with its edge, from vertex `edge` to the next. A zero-length edge
 * offers none. Corners offer none: at a rectangle's corner every leader runs along a side or the side's extension, and every
 * near place straddles one.
 */
export function alongOutline(polygon: Vec2[]): { e: number; n: number; edge: number }[] {
  const out: { e: number; n: number; edge: number }[] = [];
  for (const t of ALONG_EDGE) {
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      if (a.e === b.e && a.n === b.n) continue;
      out.push({ e: a.e + (b.e - a.e) * t, n: a.n + (b.n - a.n) * t, edge: i });
    }
  }
  return out;
}
