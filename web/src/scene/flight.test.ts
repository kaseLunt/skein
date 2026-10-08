import { readFileSync } from 'node:fs';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { FIT_INSET, FOV_DEG, MAP_HEIGHT_M, PERSP_NEAR_M, SWITCH_DISTANCE_M, TILT_3D, TOP_DOWN, distanceForMpp, moveShare } from './cameraMath';
import { MIN_MPP } from './controls';
import { FLY_MS, LIMIT_MARGIN, MID_TIER_MPP, aimAt, boxOf, flightScale, flyDistance, focusLevel, groundAtPixel, groundOffset, insetCentre, jacobianAt, moveMs, scaleAt, screenOffset, stageTarget } from './flight';

describe('flying the camera (design §5 F35)', () => {
  test('the camera looks where the goal stands at the inset centre, on a north-up map and on a turned one', () => {
    // To 1e-9 m: 0.1 px/m has no exact binary value, so the inverse lands an ulp or two off (−159.99999999999997).
    const near = (v: number) => expect.closeTo(v, 9);
    // North up at 10 m/px: east is +x, north −y. The inset centre is 16 px left of the canvas's and 12 px below it.
    const north: [number, number, number, number] = [0.1, 0, 0, -0.1];
    expect(groundOffset(north, -16, 12)).toEqual({ de: near(-160), dn: near(-120) });
    expect(stageTarget({ e: 1000, n: 2000 }, north, -16, 12)).toEqual({ e: near(1160), n: near(2120) });
    // Turned so north points right and east down.
    const turned: [number, number, number, number] = [0, 0.1, 0.1, 0];
    expect(groundOffset(turned, 10, 0)).toEqual({ de: near(0), dn: near(100) });
  });

  test("the inset centre is the visible stage's, less the fit's inset", () => {
    // The inset is 56 px at the top (the lens bar's row) and 24 px elsewhere (`FIT_INSET`).
    expect([FIT_INSET.top, FIT_INSET.left, FIT_INSET.right, FIT_INSET.bottom]).toEqual([56, 24, 24, 24]);
    expect(insetCentre(1552, 744, { left: 272, top: 0, right: 1232, bottom: 744 })).toEqual({ dx: -24, dy: 16 });
  });

  test('a fly keeps the scale, except for a badged drone (the middle tier), a box, a fit and a zoom step', () => {
    const at = { mpp: 20, drone: false, insetW: 900, insetH: 660, fitMpp: 15.4, minMpp: 0.5, maxMpp: 23 };
    expect(flightScale({ kind: 'selection' }, at)).toBe(20);
    expect(flightScale({ kind: 'selection' }, { ...at, drone: true })).toBe(MID_TIER_MPP);
    expect(flightScale({ kind: 'selection' }, { ...at, mpp: 8, drone: true })).toBe(8);
    expect(flightScale({ kind: 'box', e0: 0, n0: 0, e1: 900, n1: 330 }, at)).toBe(1.25);
    expect(flightScale({ kind: 'fit' }, at)).toBe(15.4);
    expect([flightScale({ kind: 'zoom', factor: 2 }, at), flightScale({ kind: 'zoom', factor: 0.5 }, at)]).toEqual([10, 23]);
  });
});

describe("the fly's solve: the inset centre's ray met at the goal's own height (F35; review I-2)", () => {
  const [W, H] = [1552, 744];
  /** The inset centre, px from the canvas's: the card open at 1600 px. */
  const [dx, dy] = [-160, 16];

  /** Stand `camera` `distance` from `target`, `polar` from straight up, turned `azimuth`, looking at it. */
  function look(camera: PerspectiveCamera | OrthographicCamera, target: Vector3, distance: number, polar: number, azimuth: number): void {
    camera.position.setFromSphericalCoords(distance, polar, azimuth).add(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }

  /** Move the camera with its target over the ground to `to`, as a fly does. */
  function shift(camera: PerspectiveCamera | OrthographicCamera, target: Vector3, to: { e: number; n: number }): void {
    const [de, dn] = [to.e - target.x, to.n + target.z];
    target.x += de;
    target.z -= dn;
    camera.position.x += de;
    camera.position.z -= dn;
    camera.updateMatrixWorld();
  }

  test("in 3D at 0.96 m/px, a drone 120 m up stands at the inset centre in one step, where the focus's linearization settles tens of px off", () => {
    const fresh = () => {
      const camera = new PerspectiveCamera(FOV_DEG, W / H, PERSP_NEAR_M, 200_000);
      const target = new Vector3(0, 0, 0);
      look(camera, target, distanceForMpp(0.96, H), TILT_3D, 0.3);
      return { camera, target };
    };
    const goal = { e: 700, n: 500, u: 120 };
    const miss = (camera: PerspectiveCamera) => {
      const s = screenOffset(camera, goal.e, goal.n, goal.u, W, H)!;
      return Math.hypot(s.x - dx, s.y - dy);
    };
    const { camera, target } = fresh();
    expect(miss(camera)).toBeGreaterThan(500);
    shift(camera, target, aimAt(camera, { e: target.x, n: -target.z }, goal, dx, dy, W, H)!);
    expect(miss(camera)).toBeLessThan(1e-6);
    // The solve this replaces: linearized at the focus, the goal taken at the focus's level. Re-solved, it settles there.
    const old = fresh();
    for (let i = 0; i < 3; i++) shift(old.camera, old.target, stageTarget(goal, jacobianAt(old.camera, old.target.x, -old.target.z, old.target.y, W, H), dx, dy));
    expect(miss(old.camera)).toBeGreaterThan(20);
  });

  test("on a tilted, turned map (orthographic, so affine) one step is exact, the goal's height included", () => {
    const camera = new OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 100, 2 * MAP_HEIGHT_M);
    camera.zoom = 1 / 7.7;
    camera.updateProjectionMatrix();
    const target = new Vector3(5000, 300, -5000);
    look(camera, target, MAP_HEIGHT_M, Math.PI / 6, 0.8);
    const goal = { e: 9100, n: 2600, u: 650 };
    shift(camera, target, aimAt(camera, { e: target.x, n: -target.z }, goal, dx, dy, W, H)!);
    const s = screenOffset(camera, goal.e, goal.n, goal.u, W, H)!;
    expect(Math.hypot(s.x - dx, s.y - dy)).toBeLessThan(1e-6);
  });

  test('a goal behind a perspective camera, which has no screen offset, is solved in one step too; one above the camera, looking down, has none', () => {
    const camera = new PerspectiveCamera(FOV_DEG, W / H, PERSP_NEAR_M, 200_000);
    const target = new Vector3(0, 0, 0);
    look(camera, target, 900, TILT_3D, 0);
    // The camera stands about 740 m south of the target (three.js +z) and 516 m up; this goal stands 2 km south, behind it.
    const behind = { e: 0, n: -2000, u: 60 };
    expect(screenOffset(camera, behind.e, behind.n, behind.u, W, H)).toBeNull();
    shift(camera, target, aimAt(camera, { e: 0, n: 0 }, behind, dx, dy, W, H)!);
    const s = screenOffset(camera, behind.e, behind.n, behind.u, W, H)!;
    expect(Math.hypot(s.x - dx, s.y - dy)).toBeLessThan(1e-6);
    // A goal above the camera cannot stand below the horizon at any place of it: the caller solves at the focus.
    expect(aimAt(camera, { e: target.x, n: -target.z }, { e: 0, n: 0, u: 900 }, dx, dy, W, H)).toBeNull();
  });

  test("a zoom's pivot is the ground under the inset centre: the pixel's ray met at the focus's level", () => {
    const camera = new PerspectiveCamera(FOV_DEG, W / H, PERSP_NEAR_M, 200_000);
    const target = new Vector3(100, 40, -200);
    look(camera, target, 1500, TILT_3D, -0.4);
    const round = (v: number) => Math.round(v * 1e6) / 1e6;
    const pivot = groundAtPixel(camera, dx, dy, 40, W, H)!;
    const s = screenOffset(camera, pivot.e, pivot.n, 40, W, H)!;
    expect([round(s.x), round(s.y)]).toEqual([dx, dy]);
    // The canvas's centre is the target itself.
    const centre = groundAtPixel(camera, 0, 0, 40, W, H)!;
    expect([round(centre.e), round(centre.n)]).toEqual([100, 200]);
  });
});

describe("a 3D fly's focus level keeps the goal below the camera (review R-1)", () => {
  const [W, H] = [1552, 744];
  const [dx, dy] = [-160, 16];

  test('at the closest zoom and the default tilt, a drone 314 m over its ground stands higher than the camera over the focus: raised within reach, the focus lets it stand at the inset centre in one step', () => {
    // The camera stands 258 m over the focus there: distanceForMpp(0.5) × cos(55°).
    const over = distanceForMpp(MIN_MPP, H) * Math.cos(TILT_3D);
    expect(over).toBeCloseTo(257.6, 1);
    const goal = { e: 400, n: 650, u: 314 };
    const at = (level: number) => {
      const camera = new PerspectiveCamera(FOV_DEG, W / H, PERSP_NEAR_M, 200_000);
      const target = new Vector3(0, level, 0);
      camera.position.setFromSphericalCoords(distanceForMpp(MIN_MPP, H), TILT_3D, 0.3).add(target);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      return { camera, target };
    };
    // At the ground (0 m), the goal stands above the camera: no pose of it at that level shows the goal at all.
    const low = at(0);
    expect(aimAt(low.camera, { e: 0, n: 0 }, goal, dx, dy, W, H)).toBeNull();
    // Raised to 314 − 0.8 × 258 = 108 m, it stands below the camera, and the solve is exact.
    const level = focusLevel(0, goal.u, over);
    expect(level).toBeCloseTo(314 - 0.8 * over, 9);
    const { camera, target } = at(level);
    const to = aimAt(camera, { e: 0, n: 0 }, goal, dx, dy, W, H)!;
    target.x += to.e;
    target.z -= to.n;
    camera.position.x += to.e;
    camera.position.z -= to.n;
    camera.updateMatrixWorld();
    const s = screenOffset(camera, goal.e, goal.n, goal.u, W, H)!;
    expect(Math.hypot(s.x - dx, s.y - dy)).toBeLessThan(1e-6);
  });

  test('a goal well below the camera, and a ground point, leave the focus on the ground', () => {
    expect(focusLevel(120, 120 + 250, 500)).toBe(120);
    expect(focusLevel(120, 120, 258)).toBe(120);
  });
});

describe("a fly's last scale and 3D distance (review C-1 (a); m-3)", () => {
  const H = 744;

  test('at its end a fly stands exactly on its scale, never an ulp beside it; between, eased', () => {
    expect(scaleAt(0.96, MIN_MPP, 1)).toBe(MIN_MPP);
    expect(scaleAt(15.4, 7.7, 1)).toBe(7.7);
    expect(scaleAt(15.4, 7.7, 0)).toBe(15.4);
    const half = scaleAt(15.4, 7.7, 0.5);
    expect(half).toBeGreaterThan(7.7);
    expect(half).toBeLessThan(15.4);
  });

  test("its 3D distance is its scale's, kept LIMIT_MARGIN inside the orbit's limits, where the controls never clamp it", () => {
    const [near, far] = [distanceForMpp(MIN_MPP, H), distanceForMpp(19.768, H)];
    expect(LIMIT_MARGIN).toBe(1e-9);
    // Within the limits, exactly the scale's distance.
    expect(flyDistance(3.85, H, near, far)).toBe(distanceForMpp(3.85, H));
    // At the nearest limit (a zoom to MIN_MPP) and an ulp past it, the margin inside: never under the controls' limit.
    for (const mpp of [MIN_MPP, MIN_MPP * (1 - 2 ** -52), 0.4]) {
      const d = flyDistance(mpp, H, near, far);
      expect(d).toBe(near * (1 + LIMIT_MARGIN));
      expect(d).toBeGreaterThan(near);
    }
    // At the farthest, likewise inside.
    const d = flyDistance(19.768, H, near, far);
    expect(d).toBe(far * (1 - LIMIT_MARGIN));
    expect(d).toBeLessThan(far);
  });
});

test("a polygon's box is the one goal an area's row, its order card and a jump to its input fly to (D5)", () => {
  expect(boxOf([{ e: 100, n: 100 }, { e: 300, n: 100 }, { e: 300, n: 400 }])).toEqual({ kind: 'box', e0: 100, n0: 100, e1: 300, n1: 400 });
  // Its bounds whatever the order of the vertices, west and south below east and north.
  expect(boxOf([{ e: 900, n: -20 }, { e: -50, n: 700 }, { e: 400, n: 10 }, { e: 120, n: 250 }])).toEqual({ kind: 'box', e0: -50, n0: -20, e1: 900, n1: 700 });
});

/** Main §9 rule 8: "an operator-requested camera move, or one that brings a new selection into sight, of at most 400 ms". */
const RULE_8_MS = 400;

test('every camera move the rig runs lasts at most 400 ms, by value: the fly, and the switch to 3D and back at any share of it (main §9 rule 8)', () => {
  const moves = ['fly', '3d', 'map'] as const;
  const at = (share: number) => moves.map((m) => moveMs(m, share));
  // Each move at its whole length: a move, and within the rule.
  for (const [i, ms] of at(1).entries()) expect(ms, moves[i]).toBeGreaterThan(0);
  for (const share of [0, 0.5, 1, 2]) expect(at(share).filter((ms) => !(ms <= RULE_8_MS)), `share ${share}`).toEqual([]);
  // A switch takes its share of its whole length and never more, from none to past the whole (`moveShare` gives at most 1);
  // the fly, which no switch shares, its whole length.
  expect(at(0)).toEqual([FLY_MS, 0, 0]);
  expect(at(0.5)).toEqual([FLY_MS, at(1)[1] / 2, at(1)[2] / 2]);
  expect(at(2)).toEqual(at(1));
  // The rig sets no length but `moveMs`'s, untouched (read from its source, as `pace.test.ts` reads the store's): every
  // `ms: …` and `move.ms = …` in it, but the `Move` record's type, is 0 where a record starts empty, or `moveMs`'s value
  // cut to 0 under reduced motion. The two moves are the switch's and the fly's: not vacuous.
  const rig = readFileSync(new URL('./CameraRig.tsx', import.meta.url), 'utf8');
  const sets = [...rig.matchAll(/\bms(?::| =) (.+?)[,;]?$/gm)].map((m) => m[1]).filter((s) => s !== 'number');
  const timed = sets.filter((s) => s !== '0');
  expect(timed.length).toBe(2);
  for (const s of timed) expect(s).toMatch(/^reducedMotion\(\) \? 0 : moveMs\([^()]*\)$/);
  // A switch from farther out than the map's switch point takes its whole length, a share of 1.
  const far = { target: [0, 0, 0] as [number, number, number], distance: 10 * SWITCH_DISTANCE_M, polar: TOP_DOWN, azimuth: 0 };
  expect(moveShare(far, { ...far, distance: 1000, polar: TILT_3D }, 1000)).toBe(1);
});
