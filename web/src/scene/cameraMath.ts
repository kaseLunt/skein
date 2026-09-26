import * as THREE from 'three';

/**
 * Camera arithmetic for the two view modes (spec §7.2): the tactical map, an orthographic camera
 * looking down (tilted at most 30°), and 3D perspective. Plain functions, no React, so the
 * transition, the map scale and the cut between the two cameras are unit-tested with the code
 * CameraRig runs; the ones a transition calls every frame write into their `out` argument or a
 * scratch allocated once instead of allocating.
 */

/** Perspective field of view, degrees (vertical). */
export const FOV_DEG = 45;
/** The default map framing keeps the whole tile inside the stage with this margin, px. */
export const MAP_MARGIN_PX = 24;
/** The map may tilt this far from straight down, radians (spec §7.2: up to 30°). */
export const MAP_MAX_TILT = Math.PI / 6;
/** 3D perspective looks down at 35° of elevation. */
export const TILT_3D = Math.PI / 2 - (35 * Math.PI) / 180;
/** Straight down, but never exactly: a zero polar angle leaves the camera's heading undefined. */
export const TOP_DOWN = 1e-4;
/** The orthographic camera stands this far from its target, m: far above any terrain. */
export const MAP_HEIGHT_M = 30_000;

/** Where the camera orbits and from where it looks: spherical about `target` in three.js axes. */
export interface Pose {
  target: [number, number, number];
  distance: number;
  /** From straight down (0) toward the horizon, radians. */
  polar: number;
  /**
   * three.js's azimuth about the vertical, radians: 0 looks north, and a positive angle turns the
   * view anticlockwise, so the view's heading (clockwise from north) is −azimuth and north on
   * screen stands `azimuth` clockwise from up.
   */
  azimuth: number;
}

/** The orthographic zoom (px per m) that fits a `tileM` square into the stage with a margin. */
export function fitZoom(tileM: number, widthPx: number, heightPx: number, marginPx = MAP_MARGIN_PX): number {
  return Math.max(1e-6, Math.min(widthPx - 2 * marginPx, heightPx - 2 * marginPx) / tileM);
}

/** The perspective distance at which the ground at the target spans the same metres per pixel. */
export function distanceForMpp(mpp: number, heightPx: number, fovDeg = FOV_DEG): number {
  return (mpp * heightPx) / (2 * Math.tan((fovDeg * Math.PI) / 360));
}

/** Metres per pixel at the target for a perspective camera `distance` away. */
export function mppAtDistance(distance: number, heightPx: number, fovDeg = FOV_DEG): number {
  return (2 * distance * Math.tan((fovDeg * Math.PI) / 360)) / heightPx;
}

/** A pose to write into. */
export function newPose(): Pose {
  return { target: [0, 0, 0], distance: 1, polar: TOP_DOWN, azimuth: 0 };
}

/** Copy `from` into `out`, allocating nothing. */
export function copyPoseInto(out: Pose, from: Pose): Pose {
  out.target[0] = from.target[0];
  out.target[1] = from.target[1];
  out.target[2] = from.target[2];
  out.distance = from.distance;
  out.polar = from.polar;
  out.azimuth = from.azimuth;
  return out;
}

/** The camera position for `pose` into `out`: three.js x = east, y = up, z = south. */
export function positionInto(out: [number, number, number], pose: Pose): [number, number, number] {
  const s = Math.sin(pose.polar);
  out[0] = pose.target[0] + pose.distance * s * Math.sin(pose.azimuth);
  out[1] = pose.target[1] + pose.distance * Math.cos(pose.polar);
  out[2] = pose.target[2] + pose.distance * s * Math.cos(pose.azimuth);
  return out;
}

/**
 * Two poses interpolated at `t` in [0, 1] into `out` (which must be neither `a` nor `b`): the
 * target linearly, the distance geometrically, the heading the short way round.
 */
export function lerpPoseInto(out: Pose, a: Pose, b: Pose, t: number): Pose {
  let turn = (b.azimuth - a.azimuth) % (2 * Math.PI);
  if (turn > Math.PI) turn -= 2 * Math.PI;
  else if (turn < -Math.PI) turn += 2 * Math.PI;
  for (let i = 0; i < 3; i++) out.target[i] = a.target[i] + (b.target[i] - a.target[i]) * t;
  out.distance = a.distance * (b.distance / a.distance) ** t;
  out.polar = a.polar + (b.polar - a.polar) * t;
  out.azimuth = a.azimuth + turn * t;
  return out;
}

/** A confident arrival: fast, then settling. */
export function easeOutQuart(t: number): number {
  return 1 - (1 - t) ** 4;
}

/** A soft departure and arrival. */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** The scale bar: the round length (m) whose bar is 60–160 px long at `mpp`, and that length in px. */
export function scaleBar(mpp: number): { meters: number; px: number } {
  const lengths = [50, 100, 250, 500, 1000, 2000, 5000, 10000];
  const meters = lengths.find((m) => m / mpp >= 60) ?? lengths[lengths.length - 1];
  return { meters, px: meters / mpp };
}

// ---------------------------------------------------------------------------------------------
// The two cameras, as CameraRig builds, frames and stands them.

/** The map camera and the perspective camera, with the depth ranges the rig uses. */
export function stageCameras(): { ortho: THREE.OrthographicCamera; persp: THREE.PerspectiveCamera } {
  return {
    ortho: new THREE.OrthographicCamera(-1, 1, 1, -1, 100, 2 * MAP_HEIGHT_M),
    persp: new THREE.PerspectiveCamera(FOV_DEG, 1, 10, 200_000),
  };
}

/**
 * Fit both frustums to a `width × height` CSS px stage. The orthographic one spans the stage in
 * pixels, so its zoom is pixels per metre and the map's scale is exact.
 */
export function frameStage(ortho: THREE.OrthographicCamera, persp: THREE.PerspectiveCamera, width: number, height: number): void {
  ortho.left = -width / 2;
  ortho.right = width / 2;
  ortho.top = height / 2;
  ortho.bottom = -height / 2;
  ortho.updateProjectionMatrix();
  persp.aspect = width / Math.max(1, height);
  persp.updateProjectionMatrix();
}

const at: [number, number, number] = [0, 0, 0];
const high = newPose();

/**
 * Stand `camera` at `pose`, looking at its target, with its world matrices current so a projection
 * through it this frame is right. Allocates nothing, so a transition can call it every frame.
 */
export function placeCamera(camera: THREE.Camera, pose: Pose): void {
  positionInto(at, pose);
  camera.position.set(at[0], at[1], at[2]);
  camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
  camera.updateMatrixWorld();
}

/**
 * Stand the map camera over `pose`'s target with its tilt and heading, `MAP_HEIGHT_M` away, zoomed
 * to show `mpp` metres per pixel. A perspective camera at `pose` with `distanceForMpp(mpp)` shows
 * the target's ground at the same pixels, which is what makes the cut between them invisible.
 */
export function placeMap(ortho: THREE.OrthographicCamera, pose: Pose, mpp: number): void {
  ortho.zoom = 1 / mpp;
  ortho.updateProjectionMatrix();
  copyPoseInto(high, pose).distance = MAP_HEIGHT_M;
  placeCamera(ortho, high);
}
