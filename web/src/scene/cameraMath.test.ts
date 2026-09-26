import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import {
  type Pose,
  TOP_DOWN,
  distanceForMpp,
  easeInOutCubic,
  easeOutQuart,
  fitZoom,
  frameStage,
  lerpPoseInto,
  mppAtDistance,
  newPose,
  placeCamera,
  placeMap,
  positionInto,
  scaleBar,
  stageCameras,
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

describe('the tactical map', () => {
  test('frames the whole tile with a 24 px margin', () => {
    // A 10,230 m tile in a 1,280 × 700 px stage: the height limits, (700 − 48) / 10,230 px per m.
    expect(fitZoom(10230, 1280, 700)).toBeCloseTo(652 / 10230, 12);
    expect(fitZoom(10230, 600, 900)).toBeCloseTo(552 / 10230, 12);
  });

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
    // Map → 3D: the perspective camera starts at the distance that keeps the map's 13 m per px.
    placeMap(ortho, pose, 13);
    placeCamera(persp, { ...pose, distance: distanceForMpp(13, height) });
    agree();
    // 3D → map: back straight down at 9 km, the map takes the scale the perspective camera shows.
    placeCamera(persp, { ...pose, distance: 9000 });
    placeMap(ortho, pose, mppAtDistance(9000, height));
    agree();
    // The farthest point stands over 150 px from the target on the stage, as the comment above needs.
    const [a, b] = [pixel(ortho, ground[0], width, height), pixel(ortho, ground[4], width, height)];
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(150);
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
