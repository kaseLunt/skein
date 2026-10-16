import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import type { SessionInfo, TerrainHeader } from '../transport/types';
import { frameLayout } from '../ui/layout';
import { buildTerrainGeometry } from './Terrain';
import { LIFT_M, boundarySegments } from './boundaryLines';
import { MAP_HEIGHT_M, MAP_MAX_TILT, TOP_DOWN, fitPose, frameStage, newPose, placeMap, stageCameras } from './cameraMath';
import {
  type ContextLoadState,
  type ContextTerrain,
  MAX_RING_VERTICES,
  SKIRT_M,
  boundaryGround,
  clampToRing,
  contextLoad,
  contextNormals,
  contextProblem,
  footprintInto,
  groundHeight,
  loadContext,
  loadContextTracked,
  ringClamp,
  ringGeometry,
  ringLattice,
  ringMaxMpp,
  ringSlack,
  ringSquare,
} from './contextRing';
import { heightAt } from './coords';

const TILE: TerrainHeader = { format: 'skein-terrain-v1', name: 'Valley of Fire, NV', cols: 1024, rows: 1024, cell_m: 10, height_scale_m: 0.1, height_offset_m: 500, heights: 'height.u16' };
/** The tile rises 0.1 m a column eastward; the ring stands at 800 m, so the seam shows whose heights it took. */
const TILE_HEIGHTS = Uint16Array.from({ length: 1024 * 1024 }, (_, i) => i % 1024);
const RING = ringSquare(TILE);
/** The ring's grid vertices: every crossing of its 386 lines each way, but the 128 × 128 strictly inside the tile. */
const GRID = 386 * 386 - 128 * 128;

/** The map camera on a `width × height` canvas at `mpp` m per px over (e, n) at `u`, tilted `polar` and turned `azimuth`. */
function mapCamera(e: number, n: number, u: number, polar: number, azimuth: number, mpp: number, width: number, height: number): THREE.OrthographicCamera {
  const { ortho, persp } = stageCameras();
  frameStage(ortho, persp, width, height);
  const pose = newPose();
  Object.assign(pose, { target: [e, u, -n], distance: MAP_HEIGHT_M, polar, azimuth });
  placeMap(ortho, pose, mpp);
  ortho.updateMatrixWorld();
  return ortho;
}

/** How far the farthest point of `fp` (e, n pairs) lies past the ring, m; 0 inside. */
function pastRing(fp: ArrayLike<number>): number {
  let most = 0;
  for (let k = 0; k + 1 < fp.length; k += 2) {
    most = Math.max(most, RING.e0 - fp[k], fp[k] - RING.e1, RING.n0 - fp[k + 1], fp[k + 1] - RING.n1);
  }
  return most;
}

function context(cols = 768, fill = 3000): ContextTerrain {
  return {
    header: { format: 'skein-context-v1', cols, rows: cols, cell_m: 40, height_scale_m: 0.1, height_offset_m: 500, heights: 'context.u16', origin_e: RING.e0, origin_n: RING.n0 },
    heights: new Uint16Array(cols * cols).fill(fill),
  };
}

describe('the context ring (design §4.4 TR6, F13)', () => {
  test("spans three tiles round the tile's centre, between its outermost samples, and refuses a ring that does not fit", () => {
    expect(RING).toEqual({ e0: -10225, n0: -10225, e1: 20455, n1: 20455 });
    const good = context().header;
    const bytes = 768 * 768 * 2;
    expect(contextProblem(good, bytes, TILE)).toBeNull();
    expect(contextProblem({ ...good, origin_e: -10245 }, bytes, TILE)).toMatch(/^spans /);
    expect(contextProblem({ ...good, cell_m: 30 }, bytes, TILE)).toMatch(/^cells of 30 m/);
    expect(contextProblem(good, 1000, TILE)).toMatch(/^1000 bytes of heights/);
    expect(contextProblem({ ...good, format: 'x' }, bytes, TILE)).toMatch(/^unknown format/);
  });

  test("the ground's height: the tile's on it, the ring's beyond, nothing past the ring", () => {
    const ctx = context();
    expect(groundHeight(TILE, TILE_HEIGHTS, ctx, 5115, 5115)).toBe(heightAt(TILE, TILE_HEIGHTS, 5115, 5115));
    expect(groundHeight(TILE, TILE_HEIGHTS, ctx, -5000, 5115)).toBeCloseTo(800, 9);
    expect([groundHeight(TILE, TILE_HEIGHTS, ctx, -20000, 5115), groundHeight(TILE, TILE_HEIGHTS, null, -5000, 5115)]).toEqual([NaN, NaN]);
  });

  test('is one mesh under 150,000 vertices, the exercise area cut out, its seam on the tile’s own heights', () => {
    const g = ringGeometry(TILE, TILE_HEIGHTS, context());
    const pos = g.getAttribute('position');
    // The grid but its 128 × 128 crossings strictly inside the tile, which no cell of the ring uses; a skirt under each of the
    // ring's 516 seam vertices; and one under each of the tile mesh's 2,048 edge posts, top and foot.
    expect(pos.count).toBe(GRID + 516 + 2 * 2048);
    expect(pos.count).toBeLessThanOrEqual(MAX_RING_VERTICES);
    const index = g.getIndex()!;
    let inside = 0;
    // Every triangle, the skirts' too: those stand on the tile's edge, not inside it.
    for (let t = 0; t < index.count; t += 3) {
      const [e, n] = [0, 1, 2].reduce(([se, sn], k) => [se + pos.getX(index.getX(t + k)) / 3, sn - pos.getZ(index.getX(t + k)) / 3], [0, 0]);
      if (e > 0 && e < 10230 && n > 0 && n < 10230) inside++;
    }
    expect(inside).toBe(0);
    let seam = 0;
    for (let v = 0; v < GRID; v++) {
      const [e, n] = [pos.getX(v), -pos.getZ(v)];
      if ((e === 0 || e === 10230) && n >= 0 && n <= 10230) {
        seam++;
        expect(pos.getY(v)).toBeCloseTo(heightAt(TILE, TILE_HEIGHTS, e, n), 3);
      }
    }
    expect(seam).toBe(2 * 130);
  });

  test("backs its seam from both sides in 3D: a skirt under the ring's own edge and one under the tile mesh's, so neither edge opens a crack above the other", () => {
    const ctx = context();
    for (let i = 0; i < ctx.heights.length; i++) ctx.heights[i] = 3000 + ((i * 37) % 500);
    const pos = ringGeometry(TILE, TILE_HEIGHTS, ctx).getAttribute('position');
    // The heights the ring holds at each point of the ground: a skirt's top and its foot `SKIRT_M` below.
    const at = new Map<string, number[]>();
    for (let v = 0; v < pos.count; v++) {
      const key = `${pos.getX(v)},${pos.getZ(v)}`;
      at.set(key, [...(at.get(key) ?? []), pos.getY(v)]);
    }
    const near = (ys: number[], y: number) => ys.some((u) => Math.abs(u - y) < 1e-3);
    const hangs = (x: number, y: number, z: number) => near(at.get(`${x},${z}`) ?? [], y) && near(at.get(`${x},${z}`) ?? [], y - SKIRT_M);
    // Every post of the tile mesh's edge, where the tile draws it (`buildTerrainGeometry`), has a skirt hanging from it.
    const tile = buildTerrainGeometry({ terrain: { header: TILE, heights: TILE_HEIGHTS } } as unknown as SessionInfo).getAttribute('position');
    let posts = 0;
    for (let v = 0; v < tile.count; v++) {
      const [x, y, z] = [tile.getX(v), tile.getY(v), tile.getZ(v)];
      if (x !== 0 && x !== 10230 && z !== 0 && z !== -10230) continue;
      posts++;
      expect(hangs(x, y, z), `tile post ${x}, ${-z}`).toBe(true);
    }
    expect(posts).toBe(2048);
    // And every vertex of the ring's own seam.
    let seam = 0;
    for (let v = 0; v < GRID; v++) {
      const [x, y, z] = [pos.getX(v), pos.getY(v), pos.getZ(v)];
      if (!((x === 0 || x === 10230) && z <= 0 && z >= -10230) && !((z === 0 || z === -10230) && x >= 0 && x <= 10230)) continue;
      seam++;
      expect(hangs(x, y, z), `ring seam ${x}, ${-z}`).toBe(true);
    }
    expect(seam).toBe(516);
  });

  test("on Valley of Fire the ring's edge and the tile's drawn edge part by far less than a skirt: each skirt closes the gap its edge leaves", () => {
    const dir = new URL('../../../scenarios/tiles/valley-of-fire/', import.meta.url);
    const read = (name: string) => {
      const b = readFileSync(new URL(name, dir));
      return new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    };
    const header = JSON.parse(readFileSync(new URL('tile.json', dir), 'utf8')) as TerrainHeader;
    const ctx: ContextTerrain = { header: JSON.parse(readFileSync(new URL('context.json', dir), 'utf8')) as ContextTerrain['header'], heights: read('context.u16') };
    const heights = read(header.heights);
    const pos = ringGeometry(header, heights, ctx).getAttribute('position');
    const tile = buildTerrainGeometry({ terrain: { header, heights } } as unknown as SessionInfo).getAttribute('position');
    /** Height along an edge, m, straight between the breaks `m` holds (position along the edge → height). */
    const along = (m: Map<number, number>, x: number) => {
      const xs = [...m.keys()].sort((a, b) => a - b);
      const k = Math.min(xs.length - 2, Math.max(0, xs.findIndex((w, i) => w <= x && xs[i + 1] >= x)));
      return m.get(xs[k])! + ((m.get(xs[k + 1])! - m.get(xs[k])!) * (x - xs[k])) / (xs[k + 1] - xs[k]);
    };
    let most = 0;
    // Each edge: the ring's runs straight between its seam vertices, the tile's between its mesh's posts; both straight
    // between their own breaks, so they part most at one of them.
    for (const [onEdge, alongOf] of [
      [(_x: number, z: number) => z === 0, (x: number) => x],
      [(_x: number, z: number) => z === -10230, (x: number) => x],
      [(x: number) => x === 0, (_x: number, z: number) => -z],
      [(x: number) => x === 10230, (_x: number, z: number) => -z],
    ] as [(x: number, z: number) => boolean, (x: number, z: number) => number][]) {
      const [ring, drawn] = [new Map<number, number>(), new Map<number, number>()];
      for (let v = 0; v < GRID; v++) {
        const [x, z] = [pos.getX(v), pos.getZ(v)];
        if (onEdge(x, z) && x >= 0 && x <= 10230 && z <= 0 && z >= -10230) ring.set(alongOf(x, z), pos.getY(v));
      }
      for (let v = 0; v < tile.count; v++) if (onEdge(tile.getX(v), tile.getZ(v))) drawn.set(alongOf(tile.getX(v), tile.getZ(v)), tile.getY(v));
      expect([ring.size, drawn.size]).toEqual([130, 513]);
      for (const x of new Set([...ring.keys(), ...drawn.keys()])) most = Math.max(most, Math.abs(along(ring, x) - along(drawn, x)));
    }
    console.log(`the ring's edge and the tile's drawn edge part by up to ${most.toFixed(1)} m`);
    expect(most).toBeGreaterThan(0.5);
    expect(most).toBeLessThan(SKIRT_M / 2);
  });

  test("in 3D the ring's lip never hides the boundary: at every post the loop rides LIFT_M over the higher of the tile's ground and the ring's own edge (CD7)", () => {
    const dir = new URL('../../../scenarios/tiles/valley-of-fire/', import.meta.url);
    const read = (name: string) => {
      const b = readFileSync(new URL(name, dir));
      return new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    };
    const header = JSON.parse(readFileSync(new URL('tile.json', dir), 'utf8')) as TerrainHeader;
    const ctx: ContextTerrain = { header: JSON.parse(readFileSync(new URL('context.json', dir), 'utf8')) as ContextTerrain['header'], heights: read('context.u16') };
    const heights = read(header.heights);
    // The ring's own edge, as it draws it: straight between its seam vertices (`ringGeometry`'s positions).
    const pos = ringGeometry(header, heights, ctx).getAttribute('position');
    const edges = new Map<string, Map<number, number>>();
    for (let v = 0; v < GRID; v++) {
      const [x, y, n] = [pos.getX(v), pos.getY(v), -pos.getZ(v)];
      for (const [name, on, along] of [['s', n === 0, x], ['n', n === 10230, x], ['w', x === 0, n], ['e', x === 10230, n]] as const) {
        if (!on || along < 0 || along > 10230) continue;
        edges.set(name, (edges.get(name) ?? new Map()).set(along, y));
      }
    }
    const edgeAt = (name: string, v: number) => {
      const m = edges.get(name)!;
      const xs = [...m.keys()].sort((a, b) => a - b);
      const k = Math.min(xs.length - 2, xs.findIndex((w, i) => w <= v && xs[i + 1] >= v));
      return m.get(xs[k])! + ((m.get(xs[k + 1])! - m.get(xs[k])!) * (v - xs[k])) / (xs[k + 1] - xs[k]);
    };
    const { ground, lattice } = boundaryGround(header, heights, ctx);
    const loop = boundarySegments(header, ground, lattice).subarray(0, 4 * 1023 * 6);
    let posts = 0;
    const lifts: number[] = [];
    const short: string[] = [];
    for (let s = 0; s < loop.length; s += 3) {
      const [x, y, n] = [loop[s], loop[s + 1], -loop[s + 2]];
      const name = n === 0 ? 's' : n === 10230 ? 'n' : x === 0 ? 'w' : 'e';
      const [tile, ring] = [heightAt(header, heights, x, n), edgeAt(name, name === 's' || name === 'n' ? x : n)];
      posts++;
      // Exactly LIFT_M over the higher: lifted no further than the ring's lip asks.
      if (Math.abs(y - (Math.max(tile, ring) + LIFT_M)) > 0.01) short.push(`${x}, ${n}: ${(y - Math.max(tile, ring)).toFixed(2)} m over`);
      if (ring > tile + 0.01) lifts.push(ring - tile);
    }
    expect(short).toEqual([]);
    expect(posts).toBe(4 * 1023 * 2);
    lifts.sort((a, b) => a - b);
    const q = (f: number) => lifts[Math.floor(f * (lifts.length - 1))].toFixed(1);
    console.log(`the loop rides the ring's lip at ${lifts.length} of ${posts} post ends, by ${q(0.5)} m (median), ${q(0.95)} m (p95), ${q(1)} m at most`);
    expect(lifts.length).toBeGreaterThan(0);
    // Without a ring, the tile's own ground, as Task 7 draped it.
    const bare = boundaryGround(header, heights, null);
    expect([bare.lattice, bare.ground(0, 620)]).toEqual([undefined, heightAt(header, heights, 0, 620)]);
  });

  test("lays its mesh on one lattice, and the boundary's ticks on the same lattice lie on the mesh: broken at its vertices, at their heights (Task 7 review M4, pre-flight L13)", () => {
    const ctx = context();
    // Relief no straight piece follows, so a tick off the ring's vertices would show.
    for (let i = 0; i < ctx.heights.length; i++) ctx.heights[i] = 3000 + ((i * 37) % 500);
    const lattice = ringLattice(TILE, ctx);
    expect([lattice.e.length, lattice.n.length]).toEqual([386, 386]);
    const pos = ringGeometry(TILE, TILE_HEIGHTS, ctx).getAttribute('position');
    // The grid's vertices: every crossing of the lattice's lines but those strictly inside the tile, its one source.
    const vertex = new Map<string, number>();
    for (let v = 0; v < GRID; v++) vertex.set(`${pos.getX(v)},${pos.getZ(v)}`, pos.getY(v));
    let offLattice = 0;
    for (const e of lattice.e) for (const n of lattice.n) if (!(e > 0 && e < 10230 && n > 0 && n < 10230) && !vertex.has(`${e},${-n}`)) offLattice++;
    expect([vertex.size, offLattice]).toEqual([GRID, 0]);
    // As `Boundary` draws it.
    const { ground } = boundaryGround(TILE, TILE_HEIGHTS, ctx);
    const ticks = boundarySegments(TILE, ground, lattice).subarray(4 * 1023 * 6);
    let [onVertex, between] = [0, 0];
    for (let s = 0; s < ticks.length; s += 3) {
      const [x, y, z] = [ticks[s], ticks[s + 1], ticks[s + 2]];
      const at = vertex.get(`${x},${z}`);
      if (at !== undefined) {
        onVertex++;
        expect(y - LIFT_M, `tick point ${x}, ${-z}`).toBeCloseTo(at, 3);
        continue;
      }
      // A tick's outer end: on the mesh's edge between the two vertices round it, along the line it runs on.
      const alongE = x !== 0 && x !== 10230;
      const lines = alongE ? lattice.e : lattice.n;
      const v = alongE ? x : -z;
      const i = lines.findIndex((w, k) => w <= v && lines[k + 1] > v);
      const [a, b] = alongE ? [`${Math.fround(lines[i])},${z}`, `${Math.fround(lines[i + 1])},${z}`] : [`${x},${Math.fround(-lines[i])}`, `${x},${Math.fround(-lines[i + 1])}`];
      const [ya, yb] = [vertex.get(a)!, vertex.get(b)!];
      expect(y - LIFT_M, `outer end ${x}, ${-z}`).toBeCloseTo(ya + ((yb - ya) * (v - lines[i])) / (lines[i + 1] - lines[i]), 2);
      between++;
    }
    // Eight ticks of six pieces: twelve ends each, all on the ring's vertices but the outer one.
    expect([onVertex, between]).toEqual([8 * 11, 8]);
  });

  test("lights from each sample's normal: flat is straight up, a slope rising east leans west", () => {
    expect([...contextNormals(context(4)).subarray(0, 4)]).toEqual([128, 255, 128, 255]);
    const slope = context(4);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) slope.heights[r * 4 + c] = c * 10; // 1 m up per 40 m east
    expect(contextNormals(slope)[4]).toBeLessThan(128);
  });

  test('keeps the canvas inside the ring: its longer side spans the ring at the farthest zoom-out', () => {
    expect(ringMaxMpp(RING, 1552, 744)).toBeCloseTo(30680 / 1552, 9);
    const out = { scale: 0, de: 0, dn: 0 };
    // A footprint 40 km wide about the tile's centre: zoom in by 40,000 / 30,680, and nothing to move.
    ringClamp(Float64Array.of(-14885, -9000, 25115, -9000, 25115, 19230, -14885, 19230), RING, out);
    expect([out.scale, out.de, out.dn].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([Math.round((40000 / 30680) * 1e6) / 1e6, 0, 0]);
    ringClamp(Float64Array.of(0, 0, 10000, 0, 10000, 5000, 0, 5000), RING, out);
    expect(out).toEqual({ scale: 1, de: 0, dn: 0 });
    // 1 km past the east edge: back by 1 km.
    ringClamp(Float64Array.of(11455, 0, 21455, 0, 21455, 5000, 11455, 5000), RING, out);
    expect(out).toEqual({ scale: 1, de: -1000, dn: 0 });
  });

  test('keeps every footprint it is given inside: on a tilted map, the canvas at the ground’s lowest and highest levels', () => {
    const out = { scale: 0, de: 0, dn: 0 };
    // Inside at one level, 500 m past the north edge at the other: back by 500 m.
    ringClamp(Float64Array.of(0, 0, 10000, 0, 10000, 5000, 0, 5000, 0, 15455, 10000, 15455, 10000, 20955, 0, 20955), RING, out);
    expect(out).toEqual({ scale: 1, de: 0, dn: -500 });
  });

  test("how far the map can zoom out before the clamp stops it: north up, the ring's side over the canvas's longer side; turned or tilted, less; once the clamp has fitted it, nothing (Task 8 review I-1)", () => {
    const [w, h] = [1552, 744];
    const most = ringMaxMpp(RING, w, h);
    const fp = new Float64Array(16);
    /** The farthest zoom-out of `ortho`'s pose, m per px: its scale times the slack its footprint at 300 and 1,500 m leaves. */
    const farthest = (ortho: THREE.OrthographicCamera) => {
      ortho.updateMatrixWorld();
      footprintInto(ortho, 300, fp, 0);
      footprintInto(ortho, 1500, fp, 8);
      return (1 / ortho.zoom) * ringSlack(fp, RING);
    };
    // North up and untilted, at any scale: the north-up limit, `ringMaxMpp`, so nothing moves there.
    for (const mpp of [2, 10, most]) expect(Math.abs(farthest(mapCamera(5115, 5115, 800, TOP_DOWN, 0, mpp, w, h)) / most - 1), `${mpp} m per px`).toBeLessThan(1e-9);
    // Turned 0.6 rad, the corners' box grows: less. Tilted 30° as well, the two levels part: less again.
    const turned = farthest(mapCamera(5115, 5115, 800, TOP_DOWN, 0.6, 10, w, h));
    const tilted = farthest(mapCamera(5115, 5115, 800, MAP_MAX_TILT, 0.6, 10, w, h));
    expect([turned < most * 0.95, tilted < turned], JSON.stringify({ most, turned, tilted })).toEqual([true, true]);
    // At its farthest, turned and tilted, the clamp zooms in until the canvas fits: there no slack is left, so Zoom out is
    // spent where the clamp stops it, and the pose's farthest is its own scale.
    const ortho = mapCamera(5115, 5115, 800, MAP_MAX_TILT, 0.6, most, w, h);
    clampToRing(ortho, new THREE.Vector3(5115, 800, -5115), RING, 300, 1500, fp, { scale: 0, de: 0, dn: 0 });
    expect(Math.abs(ringSlack(fp, RING) - 1)).toBeLessThan(1e-8);
    expect(Math.abs(farthest(ortho) / tilted - 1)).toBeLessThan(1e-6);
  });

  test('one clamp fits a tilted, turned map at both levels: each level zooms about its own centre (Task 8 review M2)', () => {
    // At the farthest zoom-out, turned 0.6 rad and tilted 30°, well east of the centre, over ground from 300 to 1,500 m:
    // on a tilted map the two levels' centres stand 693 m apart, so zooming in moves their corners about different points.
    const ortho = mapCamera(11115, 7115, 800, MAP_MAX_TILT, 0.6, ringMaxMpp(RING, 1552, 744), 1552, 744);
    const fp = new Float64Array(16);
    const levels = () => {
      ortho.updateMatrixWorld();
      footprintInto(ortho, 300, fp.subarray(0, 8));
      footprintInto(ortho, 1500, fp.subarray(8, 16));
    };
    levels();
    expect(pastRing(fp), 'it starts well past the ring').toBeGreaterThan(1000);
    // As the camera rig applies it: zoom in by the scale, then move camera and target alike.
    const c = ringClamp(fp, RING, { scale: 0, de: 0, dn: 0 });
    expect(c.scale).toBeGreaterThan(1.1);
    ortho.zoom *= c.scale;
    ortho.updateProjectionMatrix();
    ortho.position.x += c.de;
    ortho.position.z -= c.dn;
    levels();
    expect(pastRing(fp), 'm past the ring after one clamp').toBeLessThan(1e-6);
  });

  test("the camera rig's clamp moves camera and target alike until the canvas fits, in the one frame, and says so; a second moves nothing", () => {
    const ortho = mapCamera(11115, 7115, 800, MAP_MAX_TILT, 0.6, ringMaxMpp(RING, 1552, 744), 1552, 744);
    const target = new THREE.Vector3(11115, 800, -7115);
    const offset = ortho.position.clone().sub(target);
    const [fp, out] = [new Float64Array(16), { scale: 0, de: 0, dn: 0 }];
    expect(clampToRing(ortho, target, RING, 300, 1500, fp, out)).toBe(true);
    // What it leaves in `fp` is the footprint the camera now shows, at both levels, inside the ring.
    const after = new Float64Array(16);
    footprintInto(ortho, 300, after, 0);
    footprintInto(ortho, 1500, after, 8);
    expect(Array.from(fp)).toEqual(Array.from(after));
    expect(pastRing(fp)).toBeLessThan(1e-6);
    expect(ortho.position.clone().sub(target).distanceTo(offset)).toBeLessThan(1e-9);
    // Converged: nothing is left for a later frame, which rendering on demand might never draw.
    const zoom = ortho.zoom;
    expect(clampToRing(ortho, target, RING, 300, 1500, fp, out)).toBe(false);
    expect(ortho.zoom).toBe(zoom);
    // Well inside, north up: nothing moves.
    const inside = mapCamera(5115, 5115, 800, TOP_DOWN, 0, 10, 1552, 744);
    const x = inside.position.x;
    expect(clampToRing(inside, new THREE.Vector3(5115, 800, -5115), RING, 300, 1500, fp, out)).toBe(false);
    expect(inside.position.x).toBe(x);
  });

  test("the canvas's footprint on the map is the ground its four corners show", () => {
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, 1000, 600);
    const pose = newPose();
    Object.assign(pose, { target: [5115, 0, -5115], distance: MAP_HEIGHT_M, polar: TOP_DOWN, azimuth: 0 });
    placeMap(ortho, pose, 10);
    const fp = footprintInto(ortho, 0, new Float64Array(8));
    [115, 2115, 10115, 2115, 10115, 8115, 115, 8115].forEach((v, k) => expect(fp[k], `value ${k}`).toBeCloseTo(v, 0));
  });

  test('zooms out past the fit by 1.26× at 1600 × 900, and at 1366 × 630 clamps the fit itself so the ring covers the canvas (R5; pre-flight M7)', () => {
    const ratios = ([[1600, 900], [1366, 768], [1366, 630], [1280, 720], [1920, 1080]] as const).map(([w, h]) => {
      const l = frameLayout(w, h, { list: false, card: false });
      const most = ringMaxMpp(RING, l.canvasW, l.canvasH);
      const fit = fitPose({ e: 5115, n: 5115 }, 10230, l.canvasW, l.canvasH, l.visible, most);
      // The fit's canvas lies inside the ring.
      const [halfE, halfN] = [(l.canvasW / 2) * fit.mpp, (l.canvasH / 2) * fit.mpp];
      expect(fit.e - halfE >= RING.e0 - 1e-6 && fit.e + halfE <= RING.e1 + 1e-6 && fit.n - halfN >= RING.n0 && fit.n + halfN <= RING.n1, `${w} × ${h}`).toBe(true);
      return Math.round((most / fit.mpp) * 100) / 100;
    });
    // The fourth timeline lane makes the full band 82 px; the folded 630 px frame is unchanged.
    expect(ratios).toEqual([1.26, 1.19, 1, 1.15, 1.34]);
  });
});

describe('loading the ring (design §4.4 TR6: beside the tile, which never names it)', () => {
  const header = context().header;
  const bytes = new ArrayBuffer(768 * 768 * 2);
  /** A server with `files`, answering anything else with the app's page, as Vite's does. */
  const server = (files: Record<string, unknown>) => async (url: string) => {
    const name = url.slice(url.lastIndexOf('/') + 1);
    const body = files[name];
    return {
      ok: true,
      headers: { get: (k: string) => (k === 'content-type' ? (body === undefined ? 'text/html' : 'application/octet-stream') : null) },
      json: async () => body,
      arrayBuffer: async () => body as ArrayBuffer,
    };
  };
  afterEach(() => vi.restoreAllMocks());

  test('reads context.json beside tile.json, then the heights it names', async () => {
    const c = await loadContext('http://x/tiles/valley/tile.json', TILE, server({ 'context.json': header, 'context.u16': bytes }));
    expect([c?.header, c?.heights.length]).toEqual([header, 768 * 768]);
  });

  test('a tile with none gives null, quietly; a ring that does not fit is refused, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadContext('http://x/tiles/ridges/tile.json', TILE, server({}))).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    expect(await loadContext('http://x/tiles/valley/tile.json', TILE, server({ 'context.json': { ...header, cell_m: 30 }, 'context.u16': bytes }))).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^context terrain refused: cells of 30 m/));
  });

  test("where the load stands, for the probe's cold load: under way from the call until its last fetch lands, then landed, none or failed; a later load owns the record, so a stale one's end never writes it (Task 10 review m-4)", async () => {
    const at = { state: 'idle' as ContextLoadState, seq: 0 };
    // The heights held back until released: the load is under way, though resource timing would list nothing yet.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const slow = server({ 'context.json': header, 'context.u16': bytes });
    const pending = loadContextTracked('http://x/tiles/valley/tile.json', TILE, async (url) => (url.endsWith('.u16') ? (await held, slow(url)) : slow(url)), at);
    expect(at.state).toBe('loading');
    await Promise.resolve();
    expect(at.state).toBe('loading');
    release();
    expect((await pending)?.heights.length).toBe(768 * 768);
    expect(at.state).toBe('loaded');
    // A tile with none, and a fetch that throws.
    expect(await loadContextTracked('http://x/tiles/ridges/tile.json', TILE, server({}), at)).toBeNull();
    expect(at.state).toBe('none');
    await expect(loadContextTracked('http://x/tiles/valley/tile.json', TILE, async () => Promise.reject(new Error('offline')), at)).rejects.toThrow('offline');
    expect(at.state).toBe('failed');
    // A new session's load begun while an old one is under way: the old one's end leaves the new one's record alone.
    let releaseOld = () => {};
    const oldHeld = new Promise<void>((resolve) => (releaseOld = resolve));
    const old = loadContextTracked('http://x/tiles/valley/tile.json', TILE, async (url) => (await oldHeld, slow(url)), at);
    const fresh = loadContextTracked('http://x/tiles/ridges/tile.json', TILE, server({}), at);
    expect(await fresh).toBeNull();
    expect(at.state).toBe('none');
    releaseOld();
    await old;
    expect(at.state).toBe('none');
    // The app's own record starts idle, before any load.
    expect(contextLoad.state).toBe('idle');
  });
});
