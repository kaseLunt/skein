import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import {
  FIT_INSET,
  type Ground,
  MAP_HEIGHT_M,
  type Pose,
  SWITCH_DISTANCE_M,
  TILT_3D,
  TOP_DOWN,
  distanceForMpp,
  easeInOutCubic,
  easeOutQuart,
  fitPose,
  fovForMpp,
  frameStage,
  lerpPoseInto,
  matchScale,
  moveShare,
  mppAtDistance,
  newPose,
  perspFromMap,
  placeCamera,
  placeMap,
  positionInto,
  scaleBar,
  slideToGround,
  stageCameras,
  standardLens,
} from './cameraMath';

/** Where `p` (three.js coordinates) lands through `camera` on a `width × height` stage, CSS px from its top left. */
function pixel(camera: THREE.Camera, p: THREE.Vector3, width: number, height: number): [number, number] {
  const ndc = p.clone().project(camera);
  return [((ndc.x + 1) / 2) * width, ((1 - ndc.y) / 2) * height];
}

/** Ground points in the target's level, `[east, north]` metres from it, in three.js coordinates. */
function around(target: Pose['target'], offsets: [number, number][]): THREE.Vector3[] {
  return offsets.map(([e, n]) => new THREE.Vector3(target[0] + e, target[1], target[2] - n));
}

/** Level ground at `u` metres. */
const flat = (u: number): Ground => ({ height: () => u, min: u, max: u });

/**
 * Valley of Fire's shape where it matters (review I2): the tile centre's level, 673 m, where
 * MapControls' pan keeps the focus, and a plateau 277 m higher, flat within 300 m of
 * (e 6000, n 4000), its sides falling at 45° to the level by 577 m.
 */
const LEVEL = 673;
const TOP = LEVEL + 277;
const hills: Ground = {
  height: (e, n) => {
    const r = Math.hypot(e - 6000, n - 4000);
    return r <= 300 ? TOP : Math.max(LEVEL, TOP - (r - 300));
  },
  min: LEVEL,
  max: TOP,
};

describe('the tactical map', () => {
  test('draws the ground at its zoom in px per m, north up, so the scale bar is exact', () => {
    const [width, height] = [1280, 700];
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, width, height);
    const target: Pose['target'] = [5000, 700, -4000];
    placeMap(ortho, { target, distance: 1, polar: TOP_DOWN, azimuth: 0 }, 13);
    const [centre, east, north] = around(target, [
      [0, 0],
      [200, 0],
      [0, 150],
    ]).map((p) => pixel(ortho, p, width, height));
    expect(centre[0]).toBeCloseTo(640, 6);
    expect(centre[1]).toBeCloseTo(350, 6);
    expect(east[0]).toBeCloseTo(640 + 200 / 13, 5);
    expect(east[1]).toBeCloseTo(350, 5);
    expect(north[0]).toBeCloseTo(640, 5);
    expect(north[1]).toBeCloseTo(350 - 150 / 13, 5);
  });

  test('matches a perspective camera at the target, so the cut between them is invisible', () => {
    // Both cameras as CameraRig builds, frames and stands them at a switch point: straight down over
    // the same target, the view turned 0.4 rad, the same metres per pixel on the same stage.
    const [width, height] = [1280, 700];
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, width, height);
    const pose: Pose = { target: [5000, 700, -4000], distance: 1, polar: TOP_DOWN, azimuth: 0.4 };
    // Near the target, and far enough out (over 150 px) that a 1 % scale mismatch moves a point 1.5 px.
    const ground = around(pose.target, [
      [0, 0],
      [200, 0],
      [0, 150],
      [-1500, 1200],
      [2000, -1800],
    ]);
    const agree = () => {
      for (const p of ground) {
        const [ox, oy] = pixel(ortho, p, width, height);
        const [px, py] = pixel(persp, p, width, height);
        expect(Math.abs(ox - px), `x of ${p.toArray()}`).toBeLessThan(0.5);
        expect(Math.abs(oy - py), `y of ${p.toArray()}`).toBeLessThan(0.5);
      }
    };
    // Map → 3D: the first perspective frame, far out with the field of view narrowed to 13 m per px.
    placeMap(ortho, pose, 13);
    const start = perspFromMap(newPose(), { ...pose, distance: MAP_HEIGHT_M }, flat(pose.target[1]));
    matchScale(persp, 13, height, start.distance);
    placeCamera(persp, start);
    agree();
    // 3D → map: from an orbit 9 km out the return ends straight down and far out, holding the scale
    // at the focus, and the map takes that scale.
    const mpp = mppAtDistance(9000, height);
    matchScale(persp, mpp, height, SWITCH_DISTANCE_M);
    placeCamera(persp, { ...pose, distance: SWITCH_DISTANCE_M });
    placeMap(ortho, pose, mpp);
    agree();
    // The arrival and the orbit use the 45° lens at the distance that keeps the scale.
    expect(fovForMpp(13, height, distanceForMpp(13, height))).toBeCloseTo(45, 9);
    // The farthest point stands over 150 px from the target on the stage, as the comment above needs.
    const [a, b] = [pixel(ortho, ground[0], width, height), pixel(ortho, ground[4], width, height)];
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(150);
  });

  test('takes over from the map on the ground at the focus, so the cut holds over high ground', () => {
    // Zoomed in to 1 m per px over the plateau, with the map's focus left at the centre's level.
    const [width, height] = [1280, 800];
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, width, height);
    const map: Pose = { target: [6000, LEVEL, -4000], distance: MAP_HEIGHT_M, polar: TOP_DOWN, azimuth: 0.4 };
    placeMap(ortho, map, 1);
    const start = perspFromMap(newPose(), map, hills);
    matchScale(persp, 1, height, start.distance);
    placeCamera(persp, start);
    // Points on the plateau near the focus land on the same pixels on the map and on the first
    // perspective frame. Scaled for the centre's level instead, they would sit 1.4 times as far out.
    const plateau = around([6000, TOP, -4000], [
      [0, 0],
      [150, 0],
      [0, -120],
      [-200, 180],
    ]);
    for (const p of plateau) {
      const [ox, oy] = pixel(ortho, p, width, height);
      const [px, py] = pixel(persp, p, width, height);
      expect(Math.abs(ox - px), `x of ${p.toArray()}`).toBeLessThan(0.5);
      expect(Math.abs(oy - py), `y of ${p.toArray()}`).toBeLessThan(0.5);
    }
    // The relief carries over too: valley floor 277 m below the focus and 600 m from it lands
    // within 2 px of where the map drew it (a camera 966 m away would draw it 134 px nearer the centre).
    const valley = new THREE.Vector3(6000 + 600, LEVEL, -4000);
    expect(hills.height(6600, 4000)).toBe(LEVEL);
    const [vx, vy] = pixel(ortho, valley, width, height);
    const [wx, wy] = pixel(persp, valley, width, height);
    expect(Math.hypot(vx - wx, vy - wy), 'the valley point moved, px').toBeLessThan(2);
    // At the closest zoom the 3D arrival stands well above the plateau, not in it.
    const close = perspFromMap(newPose(), map, hills);
    close.polar = TILT_3D;
    close.distance = distanceForMpp(0.5, height);
    standardLens(persp);
    placeCamera(persp, close);
    const under = hills.height(persp.position.x, -persp.position.z);
    expect(persp.position.y, 'the camera above the ground under it').toBeGreaterThan(under + 100);
    expect(persp.position.y, 'the camera above the ground at the focus').toBeGreaterThan(TOP + 100);
  });

  test('on a tilted map, slides the focus along the view ray onto the ground, so the picture holds', () => {
    const [width, height] = [1280, 800];
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, width, height);
    const map: Pose = { target: [6000, LEVEL, -4000], distance: MAP_HEIGHT_M, polar: 0.4, azimuth: 0.4 };
    placeMap(ortho, map, 1);
    const start = perspFromMap(newPose(), map, hills);
    matchScale(persp, 1, height, start.distance);
    placeCamera(persp, start);
    const [e, u, n] = [start.target[0], start.target[1], -start.target[2]];
    expect(u, 'the focus on the ground').toBeCloseTo(hills.height(e, n), 2);
    // Still under the stage's centre on the map: it slid along the map camera's axis.
    const focus = new THREE.Vector3(...start.target);
    const [fx, fy] = pixel(ortho, focus, width, height);
    expect(Math.abs(fx - width / 2)).toBeLessThan(0.5);
    expect(Math.abs(fy - height / 2)).toBeLessThan(0.5);
    // And the scale matches there: a ground point 150 m to the side of the focus, at its depth,
    // lands 150 px out on both.
    const right = new THREE.Vector3(Math.cos(map.azimuth), 0, -Math.sin(map.azimuth));
    const side = focus.clone().addScaledVector(right, 150);
    const [ox, oy] = pixel(ortho, side, width, height);
    const [px, py] = pixel(persp, side, width, height);
    expect(ox - width / 2).toBeCloseTo(150, 3);
    expect(Math.abs(ox - px)).toBeLessThan(0.5);
    expect(Math.abs(oy - py)).toBeLessThan(0.5);
  });

  test('re-pivots a perspective view onto the ground without moving the picture', () => {
    const [width, height] = [1280, 800];
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, width, height);
    // A 3D view whose focus floats 600 m above the plateau, as a pan at a fixed level can leave it.
    const pose: Pose = { target: [6000, LEVEL + 600, -4000], distance: 2000, polar: TILT_3D, azimuth: 1.0 };
    const before = positionInto([0, 0, 0], pose);
    placeCamera(persp, pose);
    const points = around([6000, TOP, -4000], [
      [0, 0],
      [400, -300],
      [-500, 200],
    ]);
    const seen = points.map((p) => pixel(persp, p, width, height));
    const slid = slideToGround(pose, hills);
    expect(slid, 'slid away from the camera, down to the plateau').toBeGreaterThan(0);
    const [e, u, n] = [pose.target[0], pose.target[1], -pose.target[2]];
    expect(u).toBeCloseTo(hills.height(e, n), 2);
    const after = positionInto([0, 0, 0], pose);
    for (let i = 0; i < 3; i++) expect(after[i]).toBeCloseTo(before[i], 6);
    placeCamera(persp, pose);
    points.forEach((p, i) => {
      const [x, y] = pixel(persp, p, width, height);
      expect(x).toBeCloseTo(seen[i][0], 4);
      expect(y).toBeCloseTo(seen[i][1], 4);
    });
  });

  test('leaves a focus already on the ground, even behind a ridge, so a round trip comes back to it', () => {
    // A 300 m wall between n 3900 and 4000 m; the focus just behind it, seen from the south at 35°.
    const ridge: Ground = { height: (_e, n) => (n > 3900 && n < 4000 ? 900 : 600), min: 600, max: 900 };
    const pose: Pose = { target: [6000, 600, -4100], distance: 1000, polar: TILT_3D, azimuth: 0 };
    expect(slideToGround(pose, ridge)).toBe(0);
    expect(pose.target).toEqual([6000, 600, -4100]);
    expect(pose.distance).toBe(1000);
    // Lifted off the ground, the same focus slides to the wall's face, the first ground on the ray.
    pose.target[1] = 700;
    expect(slideToGround(pose, ridge)).toBeLessThan(0);
    expect(-pose.target[2]).toBeCloseTo(3900, 2);
    expect(pose.target[1]).toBeGreaterThan(600);
    expect(pose.target[1]).toBeLessThan(900);
  });

  test('looks north from straight above', () => {
    const [x, y, z] = positionInto([0, 0, 0], { target: [100, 50, -200], distance: 1000, polar: TOP_DOWN, azimuth: 0 });
    expect(x).toBeCloseTo(100, 6);
    expect(y).toBeCloseTo(1050, 4);
    // A hair south of the target (three.js +z is south), so the screen's up is north.
    expect(z).toBeGreaterThan(-200);
    expect(z).toBeLessThan(-199.8);
  });
});

describe('the transition', () => {
  const a = { target: [0, 0, 0] as [number, number, number], distance: 1000, polar: 0.1, azimuth: 3.0 };
  const b = { target: [100, 0, -50] as [number, number, number], distance: 4000, polar: 0.96, azimuth: -3.0 };

  test('starts and ends on the two poses, written into the pose given', () => {
    const out = newPose();
    const target = out.target;
    expect(lerpPoseInto(out, a, b, 0)).toBe(out);
    expect(out).toEqual(a);
    expect(out.target).toBe(target);
    const end = lerpPoseInto(newPose(), a, b, 1);
    expect(end.target).toEqual(b.target);
    expect(end.distance).toBeCloseTo(b.distance, 9);
    expect(end.polar).toBeCloseTo(b.polar, 12);
    expect(Math.cos(end.azimuth)).toBeCloseTo(Math.cos(b.azimuth), 12);
  });

  test('moves the distance geometrically and turns the short way round', () => {
    const mid = lerpPoseInto(newPose(), a, b, 0.5);
    expect(mid.distance).toBeCloseTo(2000, 9);
    // From 3.0 to −3.0 rad the short way crosses ±π, not zero.
    expect(Math.abs(mid.azimuth)).toBeGreaterThan(3.1);
  });

  test('turns back in the time left in every dimension, so a reversal never snaps (review N1)', () => {
    // Orbiting below 35° of elevation, M, then P as the return tilts back through 35°: almost no
    // tilt is left, but the distance is still 4.2 km from 3D's 1 km.
    const near = 1000;
    const now: Pose = { target: [0, 0, 0], distance: 4200, polar: TILT_3D + 0.002, azimuth: 0 };
    const back: Pose = { target: [0, 0, 0], distance: near, polar: TILT_3D, azimuth: 0 };
    expect(moveShare(now, back, near)).toBeGreaterThanOrEqual(Math.log(4.2) / Math.log(SWITCH_DISTANCE_M / near));
    // A whole switch takes the whole time; halfway along it, half.
    const map: Pose = { target: [0, 0, 0], distance: SWITCH_DISTANCE_M, polar: TOP_DOWN, azimuth: 0 };
    const arrived: Pose = { target: [0, 0, 0], distance: near, polar: TILT_3D, azimuth: 0 };
    expect(moveShare(map, arrived, near)).toBeCloseTo(1, 12);
    expect(moveShare(lerpPoseInto(newPose(), map, arrived, 0.5), arrived, near)).toBeCloseTo(0.5, 12);
  });

  test('eases from rest to rest', () => {
    for (const ease of [easeOutQuart, easeInOutCubic]) {
      expect(ease(0)).toBe(0);
      expect(ease(1)).toBe(1);
      expect(ease(0.5)).toBeGreaterThan(0.4);
    }
    // An arrival covers most of the way early.
    expect(easeOutQuart(0.25)).toBeGreaterThan(0.6);
  });
});

/** A deterministic stream of numbers in [0, 1), for sweeps of poses. */
function stream(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** `count` poses whose focus floats up to 800 m above `level`, from anywhere at any tilt, after `first`. */
function floating(level: number, count: number, first: Pose[]): Pose[] {
  const next = stream(7);
  const poses = [...first];
  for (let i = 0; i < count; i++) {
    poses.push({
      target: [next() * 10_000, level + 1 + next() * 800, -next() * 10_000],
      distance: 200 + next() * 30_000,
      polar: 0.02 + next() * 1.3,
      azimuth: next() * 2 * Math.PI,
    });
  }
  return poses;
}

describe('finding the ground along a view ray (review N2)', () => {
  // The one block at the other level lies far beyond any ray here: it only sets `min` or `max`.
  const far = (e: number) => e > 500_000;

  test('lands a floating focus on a flat floor at the ground’s lowest level, from any pose', () => {
    // As 55 % of Ridge Handoff's cells are; the reviewer's missed pose comes first.
    const FLOOR = 480;
    const floor: Ground = { height: (e) => (far(e) ? 880 : FLOOR), min: FLOOR, max: 880 };
    const seed: Pose = { target: [1712.78, 586.24, -391.7], distance: 16_786, polar: 0.9599, azimuth: 4.98 };
    const misses = floating(FLOOR, 4000, [seed]).filter((pose) => {
      slideToGround(pose, floor);
      return Math.abs(pose.target[1] - FLOOR) > 1e-3;
    });
    expect(misses.length, 'poses left floating').toBe(0);
  });

  test('lands a floating focus on a flat top at the ground’s highest level, from any pose', () => {
    const TOP_LEVEL = 880;
    const top: Ground = { height: (e) => (far(e) ? 480 : TOP_LEVEL), min: 480, max: TOP_LEVEL };
    const misses = floating(TOP_LEVEL, 4000, []).filter((pose) => {
      slideToGround(pose, top);
      return Math.abs(pose.target[1] - TOP_LEVEL) > 1e-3;
    });
    expect(misses.length, 'poses left floating').toBe(0);
  });
});

describe('the scale bar', () => {
  test('picks a round length between 60 and 160 px', () => {
    expect(scaleBar(13)).toEqual({ meters: 1000, px: 1000 / 13 });
    expect(scaleBar(4)).toEqual({ meters: 250, px: 62.5 });
    for (const mpp of [0.5, 2, 7, 13, 30, 60]) {
      const { px } = scaleBar(mpp);
      expect(px).toBeGreaterThanOrEqual(60);
      expect(px).toBeLessThanOrEqual(160);
    }
  });
});

test("the fit keeps to the visible stage, clear of the lens bar's row, and centres the tile there (design §3.1)", () => {
  const full = fitPose({ e: 5115, n: 5115 }, 10230, 1552, 744, { left: 0, top: 0, right: 1552, bottom: 744 });
  expect(full.mpp).toBeCloseTo(10230 / (744 - FIT_INSET.top - FIT_INSET.bottom), 9);
  // The rect it keeps is centred 16 px below the canvas's centre: the tile's centre shows there.
  expect([full.e, full.n]).toEqual([5115, 5115 + 16 * full.mpp]);
  // The card in the list slot at 1366 × 768: the tile centres 160 px right of the canvas's centre.
  const card = fitPose({ e: 5115, n: 5115 }, 10230, 1318, 612, { left: 320, top: 0, right: 1318, bottom: 612 });
  expect(card.e).toBeCloseTo(5115 - 160 * card.mpp, 9);
  expect(fitPose({ e: 0, n: 0 }, 10230, 1552, 744, { left: 0, top: 0, right: 1552, bottom: 744 }, 5).mpp).toBe(5);
});
