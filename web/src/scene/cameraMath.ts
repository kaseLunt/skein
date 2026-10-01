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
/**
 * A switch between the modes starts (map → 3D) and ends (3D → map) with the perspective camera
 * this far from the focus, m, its field of view narrowed to the map's scale there: a telephoto so
 * nearly orthographic that 300 m of relief shifts by 0.3 %, so the map's picture carries over.
 * Between that and the 3D view the field of view widens as the camera closes in, the scale at
 * the focus held (a dolly zoom).
 */
export const SWITCH_DISTANCE_M = 100_000;
/** The perspective camera's near plane in 3D, m. */
export const PERSP_NEAR_M = 10;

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

/** The terrain under the cameras: its height at (e, n), m, and the lowest and highest it reaches. */
export interface Ground {
  height(e: number, n: number): number;
  min: number;
  max: number;
}

/** What the fit keeps clear of the visible stage's edges, px (design §3.1: the furniture is an obstacle): the lens bar's row, the margin elsewhere. */
export const FIT_INSET = { top: 56, right: MAP_MARGIN_PX, bottom: MAP_MARGIN_PX, left: MAP_MARGIN_PX } as const;

/**
 * The map's first framing: the `tileM` square centred on `center` (ENU m) fitted into the visible stage less `FIT_INSET`,
 * on a `canvasW × canvasH` canvas, north up, at most `maxMpp` m per px. Returns the camera's target (the ground point drawn
 * at the canvas's centre) that puts the tile's centre at the middle of the fitted rect: the camera draws the whole canvas
 * and only its target moves, so opening a panel later never moves the map.
 */
export function fitPose(center: { e: number; n: number }, tileM: number, canvasW: number, canvasH: number, visible: { left: number; top: number; right: number; bottom: number }, maxMpp = Infinity): { e: number; n: number; mpp: number } {
  const [x0, x1] = [visible.left + FIT_INSET.left, visible.right - FIT_INSET.right];
  const [y0, y1] = [visible.top + FIT_INSET.top, visible.bottom - FIT_INSET.bottom];
  const mpp = Math.min(maxMpp, tileM / Math.max(1e-6, Math.min(x1 - x0, y1 - y0)));
  return { e: center.e - ((x0 + x1) / 2 - canvasW / 2) * mpp, n: center.n + ((y0 + y1) / 2 - canvasH / 2) * mpp, mpp };
}

/** The perspective distance at which the ground at the target spans the same metres per pixel. */
export function distanceForMpp(mpp: number, heightPx: number, fovDeg = FOV_DEG): number {
  return (mpp * heightPx) / (2 * Math.tan((fovDeg * Math.PI) / 360));
}

/** Metres per pixel at the target for a perspective camera `distance` away. */
export function mppAtDistance(distance: number, heightPx: number, fovDeg = FOV_DEG): number {
  return (2 * distance * Math.tan((fovDeg * Math.PI) / 360)) / heightPx;
}

/** The vertical field of view, degrees, at which a camera `distance` from the focus shows it at `mpp`. */
export function fovForMpp(mpp: number, heightPx: number, distance: number): number {
  return (360 / Math.PI) * Math.atan((mpp * heightPx) / (2 * distance));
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

/**
 * The share of a whole switch's time that a move from `from` to `to` takes: the larger of the tilt
 * and the distance still to cover, each against a whole switch, which tilts from straight down to
 * `TILT_3D` and moves between `SWITCH_DISTANCE_M` and `nearM`, 3D's distance for the move's scale.
 * The distance counts on a log scale, as it moves. A reversal with the tilt nearly done but the
 * distance not so takes the time the distance needs, rather than snapping it in a frame (review N1).
 */
export function moveShare(from: Pose, to: Pose, nearM: number): number {
  const tilt = Math.abs(to.polar - from.polar) / (TILT_3D - TOP_DOWN);
  const span = Math.log(SWITCH_DISTANCE_M / nearM);
  const reach = span > 0 ? Math.abs(Math.log(to.distance / from.distance)) / span : 0;
  return Math.min(1, Math.max(tilt, reach));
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
    persp: new THREE.PerspectiveCamera(FOV_DEG, 1, PERSP_NEAR_M, 200_000),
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

/**
 * Narrow or widen `persp`'s field of view so the ground at the focus, `distance` away, shows at
 * `mpp` metres per pixel: every frame of a switch. The near plane follows the distance, so the
 * depth buffer keeps its precision 100 km out.
 */
export function matchScale(persp: THREE.PerspectiveCamera, mpp: number, heightPx: number, distance: number): void {
  persp.fov = fovForMpp(mpp, heightPx, distance);
  persp.near = Math.max(PERSP_NEAR_M, distance / 100);
  persp.updateProjectionMatrix();
}

/** Back to 3D's own lens: the 45° field of view and the near plane the orbit works with. */
export function standardLens(persp: THREE.PerspectiveCamera): void {
  persp.fov = FOV_DEG;
  persp.near = PERSP_NEAR_M;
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

/** The search for the ground along a view ray samples at most this far apart across the ground, m. */
const GROUND_STEP_M = 5;
/** A target this close to the ground's height is on it, m. */
const ON_GROUND_M = 0.01;
/** Floating-point rounding in a ray's height 100 km out stays far inside this, m. */
const ROUNDING_M = 1e-6;
const eye: [number, number, number] = [0, 0, 0];

/**
 * Slide `pose`'s target along its view ray, from the camera through the target, to where the ray
 * first meets `ground`, with the camera kept where it stands, so the picture does not move. Writes
 * the new target and distance into `pose` and returns how far the target moved, m (positive away
 * from the camera). Leaves `pose` as it is and returns 0 when the target is already on the ground
 * (even where the camera cannot see it, so a round trip between the modes comes back to the same
 * focus), when the camera is below the ground, or when the ray never meets it.
 *
 * The pans of both controls hold the focus at a fixed level; the terrain under it is often
 * hundreds of metres above or below (review I2). Scale matching at the focus only means something
 * on the ground.
 */
export function slideToGround(pose: Pose, ground: Ground): number {
  if (Math.abs(pose.target[1] - ground.height(pose.target[0], -pose.target[2])) <= ON_GROUND_M) return 0;
  positionInto(eye, pose);
  const sin = Math.sin(pose.polar);
  const cos = Math.cos(pose.polar);
  if (cos <= 1e-9) return 0;
  // The unit direction from the camera through the target, and the ray's height above the ground.
  const dx = -sin * Math.sin(pose.azimuth);
  const dy = -cos;
  const dz = -sin * Math.cos(pose.azimuth);
  const above = (t: number) => eye[1] + dy * t - ground.height(eye[0] + dx * t, -(eye[2] + dz * t));
  // Between these distances the ray passes from the ground's highest level to its lowest, so by
  // `t1` it is on or under the ground, whatever rounding says about its last hair (review N2).
  const t0 = Math.max(0, (eye[1] - ground.max) / cos);
  const t1 = Math.max(t0, (eye[1] - ground.min) / cos);
  const start = above(t0);
  // Under the ground at `t0` by more than rounding: the camera is underground. Within rounding,
  // over ground flat at its highest level, `t0` is the hit.
  if (start < -ROUNDING_M) return 0;
  let a = t0;
  let b = t0;
  if (start > 0) {
    b = t1;
    const steps = Math.min(100_000, Math.max(1, Math.ceil(((t1 - t0) * sin) / GROUND_STEP_M)));
    for (let i = 1; i < steps; i++) {
      const t = t0 + ((t1 - t0) * i) / steps;
      if (above(t) <= 0) {
        b = t;
        break;
      }
      a = t;
    }
    // `a` is above the ground and `b` on or below it: halve the gap to a tenth of a millimetre.
    for (let k = 0; k < 64 && b - a > 1e-4; k++) {
      const m = (a + b) / 2;
      if (above(m) > 0) a = m;
      else b = m;
    }
  }
  const moved = b - pose.distance;
  pose.target[0] = eye[0] + dx * b;
  pose.target[1] = eye[1] + dy * b;
  pose.target[2] = eye[2] + dz * b;
  pose.distance = b;
  return moved;
}

/**
 * The perspective pose that takes over from the map standing at `map` (its target, tilt and
 * heading, with the camera above all the ground), into `out`: the focus slid along the map's view
 * ray onto the ground, which leaves the map's picture as it is, `SWITCH_DISTANCE_M` away. With
 * `matchScale` at the map's metres per pixel it draws the map's picture.
 */
export function perspFromMap(out: Pose, map: Pose, ground: Ground): Pose {
  copyPoseInto(out, map);
  slideToGround(out, ground);
  out.distance = SWITCH_DISTANCE_M;
  return out;
}
