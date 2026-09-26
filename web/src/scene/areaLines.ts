import type { Vec2 } from '../transport/types';

/**
 * A closed polygon as line segments draped on the terrain, in three.js coordinates
 * (x = e, y = u, z = −n): each edge is split into equal pieces at most `stepM` long so the line
 * follows the ground, each point lifted `liftM` above `height(e, n)`. Every vertex is a piece
 * endpoint, and each piece starts where the last one ended. Returns six floats per segment.
 */
export function drapedLoop(polygon: Vec2[], stepM: number, liftM: number, height: (e: number, n: number) => number): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const pieces = Math.max(1, Math.ceil(Math.hypot(b.e - a.e, b.n - a.n) / stepM));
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

/** The vertex mean of a polygon: where its label goes. */
export function centroid(polygon: Vec2[]): Vec2 {
  let e = 0;
  let n = 0;
  for (const p of polygon) {
    e += p.e;
    n += p.n;
  }
  return { e: e / polygon.length, n: n / polygon.length };
}
