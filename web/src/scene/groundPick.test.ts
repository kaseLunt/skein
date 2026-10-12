import { existsSync, readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import { type Ground, MAP_MAX_TILT, TILT_3D, TOP_DOWN, distanceForMpp, frameStage, placeCamera, placeMap, stageCameras } from './cameraMath';
import { type ContextTerrain, contextRange, groundHeight } from './contextRing';
import { heightAt } from './coords';
import { MAX_GROUND_SLOPE, PICK_STEPS, groundAt, pickGround, screenOf } from './groundPick';

const [WIDTH, HEIGHT] = [1280, 700];

/** A hillside: the ground rises 0.3 m per metre east from 600 m, the way the ground under a click is rarely level (held within 20 km). */
const slope = (e: number) => 600 + 0.3 * Math.min(20_000, Math.max(-20_000, e - 4000));
const SLOPE: Ground = { height: (e) => slope(e), min: 600 - 6000, max: 600 + 6000 };

describe('the ground under the pointer (drawing a watch area)', () => {
  test('on the straight-down map it is a direct unproject: the height of the ground moves it by centimetres', () => {
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeMap(ortho, { target: [5000, 700, -4000], distance: 1, polar: TOP_DOWN, azimuth: 0.4 }, 10);
    const p = groundAt(ortho, 640 + 30, 350 - 20, WIDTH, HEIGHT, SLOPE)!;
    // 30 px right and 20 px up of the centre at 10 m per px: 360.6 m from the focus.
    expect(Math.hypot(p.e - 5000, p.n - 4000)).toBeCloseTo(Math.hypot(300, 200), 1);
    // The pixel's unprojection at any depth: the ground's height does not move it (the map looks
    // down 1e-4 rad off vertical, so hundreds of metres of height move it by centimetres, far under
    // the 10 m a pixel covers).
    const direct = new THREE.Vector3((670 / WIDTH) * 2 - 1, 1 - (330 / HEIGHT) * 2, 0).unproject(ortho);
    expect(Math.abs(p.e - direct.x)).toBeLessThan(0.2);
    expect(Math.abs(p.n + direct.z)).toBeLessThan(0.2);
    const level = groundAt(ortho, 670, 330, WIDTH, HEIGHT, { height: () => 100, min: 100, max: 100 })!;
    expect(Math.abs(level.e - p.e)).toBeLessThan(0.2);
    expect(Math.abs(level.n - p.n)).toBeLessThan(0.2);
    // And back: the point stands under the pixel clicked.
    const [x, y] = screenOf(ortho, p.e, p.n, slope(p.e), WIDTH, HEIGHT);
    expect(x).toBeCloseTo(670, 3);
    expect(y).toBeCloseTo(330, 3);
  });

  test('tilted, or in perspective, the view ray meets the ground itself: the point drawn is under the pixel clicked', () => {
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    const cameras: [string, THREE.Camera][] = [];
    placeMap(ortho, { target: [5000, 700, -4000], distance: 1, polar: MAP_MAX_TILT, azimuth: 0 }, 10);
    cameras.push(['map tilted 30°', ortho]);
    placeCamera(persp, { target: [5000, 700, -4000], distance: 9000, polar: TILT_3D, azimuth: 0.4 });
    cameras.push(['3D', persp]);
    for (const [name, camera] of cameras) {
      for (const [x, y] of [
        [640, 350],
        [300, 500],
        [900, 200],
      ]) {
        const p = groundAt(camera, x, y, WIDTH, HEIGHT, SLOPE);
        expect(p, name).not.toBeNull();
        const [sx, sy] = screenOf(camera, p!.e, p!.n, slope(p!.e), WIDTH, HEIGHT);
        expect(Math.abs(sx - x), `${name} x at ${x}, ${y}`).toBeLessThan(0.5);
        expect(Math.abs(sy - y), `${name} y at ${x}, ${y}`).toBeLessThan(0.5);
      }
    }
  });

  test('a ray above the horizon meets no ground', () => {
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeCamera(persp, { target: [5000, 700, -4000], distance: 9000, polar: Math.PI * 0.48, azimuth: 0 });
    expect(groundAt(persp, 640, 0, WIDTH, HEIGHT, { height: () => 700, min: 700, max: 700 })).toBeNull();
  });
});

/** The pick as the callers make it, through a ground with its lowest and highest levels. */
const pick = (camera: THREE.Camera, x: number, y: number, ground: Ground) => groundAt(camera, x, y, WIDTH, HEIGHT, ground);

/** 700 m at n = 4,000, rising `rise` m per metre north, away from a camera looking north, held within 3 km of that level. */
function hillside(rise: number): Ground {
  const [min, max] = [700 - rise * 3000, 700 + rise * 3000];
  return { height: (_e, n) => Math.min(max, Math.max(min, 700 + rise * (n - 4000))), min, max };
}

/** The 3D camera of the review's 70 m (Task 6): tilted to 3D's 35° of elevation, looking north at (5000, 4000). */
function camera3d(distance = 1800, u = 700): THREE.PerspectiveCamera {
  const { ortho, persp } = stageCameras();
  frameStage(ortho, persp, WIDTH, HEIGHT);
  placeCamera(persp, { target: [5000, u, -4000], distance, polar: TILT_3D, azimuth: 0 });
  persp.updateMatrixWorld();
  return persp;
}

/**
 * The first ground along the pixel's ray, walked from the camera in 1 cm steps: the truth a pick is held to. Null for a
 * ray that rises over the ground's highest level, or meets nothing within 50 km.
 */
function firstGround(camera: THREE.Camera, x: number, y: number, ground: Ground): { e: number; n: number } | null {
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((x / WIDTH) * 2 - 1, 1 - (y / HEIGHT) * 2), camera);
  const { origin: o, direction: d } = ray.ray;
  for (let t = 0; t < 50_000; t += 0.01) {
    const u = o.y + d.y * t;
    if (u <= ground.height(o.x + d.x * t, -(o.z + d.z * t))) return { e: o.x + d.x * t, n: -(o.z + d.z * t) };
    if (d.y >= 0 && u > ground.max) return null;
  }
  return null;
}

/** How far a pick stands from where its pixel is, px, at the ground's height there. */
function offScreen(camera: THREE.Camera, x: number, y: number, ground: Ground, p: { e: number; n: number }): number {
  const [sx, sy] = screenOf(camera, p.e, p.n, ground.height(p.e, p.n), WIDTH, HEIGHT);
  return Math.hypot(sx - x, sy - y);
}

describe('the ground under the pointer, on any ground (Task 8a; Task 6 review: Go to in 3D read 70 m off)', () => {
  test('in 3D, ground rising away from the camera faster than the view descends: the pick is the ground drawn under the pixel', () => {
    // The six passes this replaced, each crossing the ray with the level of the ground where it last crossed, drifted
    // apart once the ground rose more than about 0.71 m per metre along a 35° view: 584 m off at 0.6, none from 0.8.
    const camera = camera3d();
    for (const rise of [0.3, 0.6, 1.4, 2]) {
      const ground = hillside(rise);
      for (const [x, y] of [
        [640, 350],
        [300, 500],
        [900, 200],
      ]) {
        const p = pick(camera, x, y, ground);
        expect(p, `rise ${rise} at ${x}, ${y}`).not.toBeNull();
        expect(offScreen(camera, x, y, ground, p!), `rise ${rise} at ${x}, ${y}`).toBeLessThan(0.5);
      }
      // At the canvas centre, the focus the camera looks at.
      const c = pick(camera, WIDTH / 2, HEIGHT / 2, ground)!;
      expect(Math.hypot(c.e - 5000, c.n - 4000), `rise ${rise}`).toBeLessThan(0.01);
    }
  });

  test('a ridge between the camera and the ground behind it: the pick is the ridge, the first ground the ray meets', () => {
    // 700 m flat, with a ridge 400 m high across the view 500 m short of the focus, its faces rising 6.7 m per metre.
    const ridge: Ground = { height: (_e, n) => 700 + Math.max(0, 400 - (400 / 60) * Math.abs(n - 3500)), min: 700, max: 1100 };
    const camera = camera3d();
    const p = pick(camera, WIDTH / 2, HEIGHT / 2, ridge)!;
    const truth = firstGround(camera, WIDTH / 2, HEIGHT / 2, ridge)!;
    expect(Math.hypot(p.e - truth.e, p.n - truth.n), JSON.stringify({ p, truth })).toBeLessThan(0.05);
    // On its near face, not the hidden focus behind it.
    expect([truth.n > 3440 && truth.n < 3500, Math.abs(p.n - 4000) > 400]).toEqual([true, true]);
  });

  test('flat ground, in 3D and straight down: the pick is where the ray crosses its level, to the millimetre', () => {
    const flat: Ground = { height: () => 700, min: 700, max: 700 };
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeMap(ortho, { target: [5000, 700, -4000], distance: 1, polar: TOP_DOWN, azimuth: 0.4 }, 10);
    ortho.updateMatrixWorld();
    const level = new THREE.Plane(new THREE.Vector3(0, 1, 0), -700);
    for (const [name, camera] of [
      ['straight down', ortho],
      ['3D', camera3d()],
    ] as const) {
      for (const [x, y] of [
        [640, 350],
        [300, 500],
        [900, 200],
      ]) {
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2((x / WIDTH) * 2 - 1, 1 - (y / HEIGHT) * 2), camera);
        const want = ray.ray.intersectPlane(level, new THREE.Vector3())!;
        const p = pick(camera, x, y, flat)!;
        expect(Math.hypot(p.e - want.x, p.n + want.z), `${name} at ${x}, ${y}`).toBeLessThan(1e-3);
      }
    }
  });

  test('a ray that descends always meets the ground, a grazing one too; only one that never comes down to its highest level misses it', () => {
    const flat: Ground = { height: () => 700, min: 700, max: 700 };
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    // The orbit's lowest elevation, 3.6°: a pixel near the canvas's top grazes the ground kilometres out.
    placeCamera(persp, { target: [5000, 700, -4000], distance: 9000, polar: Math.PI * 0.48, azimuth: 0 });
    persp.updateMatrixWorld();
    // Every row whose ray descends meets it, under its pixel; every row whose ray rises, from a camera above the ground's
    // highest level, misses it. Both kinds are on the canvas.
    const met: boolean[] = [];
    for (let y = 0; y < HEIGHT; y += 10) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(0, 1 - (y / HEIGHT) * 2), persp);
      const p = pick(persp, 640, y, flat);
      expect([y, p !== null]).toEqual([y, ray.ray.direction.y < 0]);
      if (p) expect(offScreen(persp, 640, y, flat, p), `at y ${y}`).toBeLessThan(0.5);
      met.push(p !== null);
    }
    expect([met.includes(true), met.includes(false)]).toEqual([true, true]);
  });

  test('bounded: one pick reads the ground at most 4,161 times (its first read, PICK_STEPS steps and 64 halvings), however the ray meets it', () => {
    expect(1 + PICK_STEPS + 64).toBe(4161);
    const counting = (ground: Ground) => {
      const count = { reads: 0 };
      return { count, ground: { ...ground, height: (e: number, n: number) => (count.reads++, ground.height(e, n)) } };
    };
    const cases: [string, THREE.Camera, Ground][] = [
      ['steep', camera3d(), hillside(2)],
      ['flat', camera3d(), { height: () => 700, min: 700, max: 700 }],
    ];
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeCamera(persp, { target: [5000, 700, -4000], distance: 9000, polar: Math.PI * 0.48, azimuth: 0 });
    persp.updateMatrixWorld();
    cases.push(['grazing', persp, hillside(0.05)]);
    for (const [name, camera, ground] of cases) {
      for (const y of [5, 120, 350, 690]) {
        const { count, ground: g } = counting(ground);
        pick(camera, 640, y, g);
        expect(count.reads, `${name} at y ${y}`).toBeLessThanOrEqual(1 + PICK_STEPS + 64);
      }
    }
  });

  test("a fin 20 m across a grazing view at the orbit's lowest elevation: each row's pick is the first ground its ray meets, the fin where it stands in front (Task 8a review I-1)", () => {
    // Flat at 700 m, a fin 40 m high and 20 m across the view 500 m short of the focus, and a plateau at 1,600 m 20 km off
    // that sets the ground's highest level, as Valley of Fire's ring does: each ray's stretch is long, so its shortest step
    // is too. At 256 steps the march passed through the fin on 3 of these 51 rows and picked the ground behind it.
    const fin = (n: number) => Math.max(0, 40 - 4 * Math.abs(n - 3500));
    const ground: Ground = { height: (e, n) => (Math.hypot(e - 25_000, n - 25_000) < 1000 ? 1600 : 700 + fin(n)), min: 700, max: 1600 };
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeCamera(persp, { target: [5000, 700, -4000], distance: 2000, polar: Math.PI * 0.48, azimuth: 0 });
    persp.updateMatrixWorld();
    const wrong: string[] = [];
    let onFin = 0;
    for (let y = 300; y <= 400; y += 2) {
      const truth = firstGround(persp, WIDTH / 2, y, ground)!;
      const p = pick(persp, WIDTH / 2, y, ground);
      if (!p || Math.hypot(p.e - truth.e, p.n - truth.n) > 0.5) wrong.push(`y ${y}: pick n ${p?.n.toFixed(1)}, first ground n ${truth.n.toFixed(1)}`);
      if (Math.abs(truth.n - 3500) < 10) onFin++;
    }
    expect(wrong).toEqual([]);
    expect(onFin, 'rows whose first ground is the fin').toBeGreaterThan(0);
  });

  test("a camera under the ground's highest level: the sky is null, a hill above its horizon is picked however far off, and ground behind it never (Task 8a review m-1)", () => {
    // 700 m flat ahead, a plateau at 1,600 m from 4 km to 5 km north of the camera, and a wall at 1,600 m from 500 m
    // behind it. At the orbit's lowest elevation, 1 km from its focus, the camera stands about 63 m over the flat, far
    // under the ground's highest level: every row whose ray rises takes the level-or-rising path.
    const ground: Ground = { height: (_e, n) => ((n > 7000 && n < 8000) || n < 2500 ? 1600 : 700), min: 700, max: 1600 };
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeCamera(persp, { target: [5000, 700, -4000], distance: 1000, polar: Math.PI * 0.48, azimuth: 0 });
    persp.updateMatrixWorld();
    const cameraN = -persp.position.z;
    expect(persp.position.y).toBeLessThan(ground.max);
    const kinds = { sky: 0, plateau: 0, ahead: 0 };
    for (let y = 0; y < HEIGHT; y += 10) {
      const truth = firstGround(persp, WIDTH / 2, y, ground);
      const p = pick(persp, WIDTH / 2, y, ground);
      // As the ray has it: null where it meets nothing ahead, else that ground, never anything behind the camera.
      expect([y, p === null], JSON.stringify({ p, truth })).toEqual([y, truth === null]);
      if (!p || !truth) {
        kinds.sky++;
        continue;
      }
      expect([y, Math.hypot(p.e - truth.e, p.n - truth.n) < 0.5, p.n > cameraN]).toEqual([y, true, true]);
      if (p.n > 6999 && p.n < 7001) kinds.plateau++;
      else kinds.ahead++;
    }
    // Each kind is on the canvas: the sky, the plateau's face over 3 km off seen above the horizon, and the flat ahead.
    expect([kinds.sky > 0, kinds.plateau > 0, kinds.ahead > 0], JSON.stringify(kinds)).toEqual([true, true, true]);
  });

  test('no ray, no ground: a camera with NaN in it, or a stage with no size, gives null, never a NaN point (Task 8a review m-2)', () => {
    const camera = camera3d();
    const broken = camera.clone();
    broken.position.set(Number.NaN, Number.NaN, Number.NaN);
    broken.updateMatrixWorld();
    for (const ground of [
      { height: () => 700, min: 700, max: 700 },
      // Under the ground's highest level, where a level or rising ray is followed.
      { height: () => 700, min: 700, max: 5000 },
    ]) {
      expect(groundAt(broken, 640, 350, WIDTH, HEIGHT, ground)).toBeNull();
      expect(groundAt(camera, 0, 0, 0, 0, ground)).toBeNull();
    }
  });

  test("on Valley of Fire at 11S QA 2231 3450, in 3D at 1.93 m per px: the readout's pick is the ground Go to flew to (Task 6 review's 70 m)", () => {
    const { header, heights, ctx } = committed('valley-of-fire');
    // The cursor readout's ground, the ring's included (`pickGround`). The square's centre, (5120, 5120) on the tile, at
    // the focus, as the fly leaves it: there the ground rises about 1.4 m per metre away from the camera, and the old pick
    // fell 66 m short (74 m in the browser's flight, read `2230 3443`).
    const ground = pickGround(header, heights, ctx);
    const u = ground.height(5120, 5120);
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    placeCamera(persp, { target: [5120, u, -5120], distance: distanceForMpp(1.926, HEIGHT), polar: TILT_3D, azimuth: 0 });
    persp.updateMatrixWorld();
    const p = pick(persp, WIDTH / 2, HEIGHT / 2, ground)!;
    expect(Math.hypot(p.e - 5120, p.n - 5120), JSON.stringify(p)).toBeLessThan(0.5);
    expect(offScreen(persp, WIDTH / 2, HEIGHT / 2, ground, p)).toBeLessThan(0.5);
  });
});

/** A committed tile's files: its header and heights, and its context ring where it has one. */
function committed(name: string): { header: TerrainHeader; heights: Uint16Array; ctx: ContextTerrain | null } {
  const dir = new URL(`../../../scenarios/tiles/${name}/`, import.meta.url);
  const read = (file: string) => {
    const b = readFileSync(new URL(file, dir));
    return new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  };
  const header = JSON.parse(readFileSync(new URL('tile.json', dir), 'utf8')) as TerrainHeader;
  const ring = new URL('context.json', dir);
  const ctxHeader = existsSync(ring) ? (JSON.parse(readFileSync(ring, 'utf8')) as ContextTerrain['header']) : null;
  return { header, heights: read(header.heights), ctx: ctxHeader && { header: ctxHeader, heights: read(ctxHeader.heights) } };
}

describe('the ground a pick reads (pickGround; Task 8a)', () => {
  test("the draw tool's, with no ring: the tile's heights, on it and its edge carried on past it, between its posts' lowest and highest", () => {
    const { header, heights } = committed('valley-of-fire');
    const ground = pickGround(header, heights, null);
    const side = (header.cols - 1) * header.cell_m;
    for (const [e, n] of [[5120, 5120], [0, 0], [side, side], [-3000, 4000], [side + 3000, -2000], [123.4, 9876.5]]) {
      expect(ground.height(e, n), `${e}, ${n}`).toBe(heightAt(header, heights, e, n));
    }
    let [lo, hi] = [Infinity, -Infinity];
    for (const q of heights) [lo, hi] = [Math.min(lo, q), Math.max(hi, q)];
    expect([ground.min, ground.max]).toEqual([header.height_offset_m + lo * header.height_scale_m, header.height_offset_m + hi * header.height_scale_m]);
  });

  test("the cursor readout's, with the ring: the ring's heights over it, the tile's on it, the tile's edge past both, and every one between its lowest and highest", () => {
    const { header, heights, ctx } = committed('valley-of-fire');
    const ground = pickGround(header, heights, ctx!);
    const side = (header.cols - 1) * header.cell_m;
    for (const [e, n] of [[5120, 5120], [-8000, 3000], [side + 9000, side + 9000], [-10_225, -10_225]]) {
      expect(ground.height(e, n), `${e}, ${n}`).toBe(groundHeight(header, heights, ctx!, e, n));
    }
    // Past the ring (its 30.7 km square), the tile's edge carried on, as the readout's pick always took it.
    expect(ground.height(-40_000, 5000)).toBe(heightAt(header, heights, -40_000, 5000));
    const ring = contextRange(ctx!);
    const tile = pickGround(header, heights, null);
    expect([ground.min, ground.max]).toEqual([Math.min(ring.min, tile.min), Math.max(ring.max, tile.max)]);
    for (let e = -10_000; e < side + 10_000; e += 1234) {
      for (let n = -10_000; n < side + 10_000; n += 1234) {
        const h = ground.height(e, n);
        expect([h >= ground.min, h <= ground.max], `${e}, ${n}: ${h}`).toEqual([true, true]);
      }
    }
  });

  test('every committed tile and ring rises no faster than the march assumes: its steepest bilinear cell under MAX_GROUND_SLOPE', () => {
    /** The steepest a cell's bilinear surface rises, m per metre: at most its steepest edge each way, combined. */
    const steepest = (cols: number, rows: number, cell: number, scale: number, q: Uint16Array) => {
      let worst = 0;
      for (let r = 0; r + 1 < rows; r++) {
        for (let c = 0; c + 1 < cols; c++) {
          const [sw, se, nw, ne] = [q[r * cols + c], q[r * cols + c + 1], q[(r + 1) * cols + c], q[(r + 1) * cols + c + 1]];
          worst = Math.max(worst, Math.hypot(Math.max(Math.abs(se - sw), Math.abs(ne - nw)), Math.max(Math.abs(nw - sw), Math.abs(ne - se))));
        }
      }
      return (worst * Math.abs(scale)) / cell;
    };
    const found: Record<string, number> = {};
    for (const name of readdirSync(new URL('../../../scenarios/tiles/', import.meta.url))) {
      const { header: h, heights, ctx } = committed(name);
      found[name] = steepest(h.cols, h.rows, h.cell_m, h.height_scale_m, heights);
      if (ctx) found[`${name} ring`] = steepest(ctx.header.cols, ctx.header.rows, ctx.header.cell_m, ctx.header.height_scale_m, ctx.heights);
    }
    console.log(JSON.stringify(Object.fromEntries(Object.entries(found).map(([k, v]) => [k, Math.round(v * 100) / 100]))));
    expect(Object.keys(found)).toContain('valley-of-fire ring');
    expect(Object.entries(found).filter(([, s]) => s >= MAX_GROUND_SLOPE)).toEqual([]);
  });

  test("the cursor readout picks through the ring's ground, the ring it has, and reuses its point (Task 8a review m-4)", () => {
    // Built with the ring in place of none, 8,430 of 9,457 3D rays that land on the ring would move by over 10 m.
    const src = readFileSync(new URL('../ui/CursorReadout.tsx', import.meta.url), 'utf8');
    expect(src).toMatch(/const ground = useMemo\(\(\) => pickGround\(session\.terrain\.header, session\.terrain\.heights, ctx\), \[session, ctx\]\);/);
    expect(src).toMatch(/groundAt\(camera, pointer\.x, pointer\.y, view\.width, view\.height, ground, found\)/);
  });
});
