import { type Camera, type RootState, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { Vector3 } from 'three';
import type * as THREE from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { type ViewMode, useStore } from '../state/store';
import { FLEET, FLEET_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { stageBounds } from '../ui/layout';
import {
  MAP_HEIGHT_M,
  type Pose,
  SWITCH_DISTANCE_M,
  TILT_3D,
  TOP_DOWN,
  copyPoseInto,
  distanceForMpp,
  easeInOutCubic,
  easeOutQuart,
  fitPose,
  frameStage,
  lerpPoseInto,
  matchScale,
  moveShare,
  mppAtDistance,
  newPose,
  perspFromMap,
  placeCamera,
  placeMap,
  slideToGround,
  stageCameras,
  standardLens,
} from './cameraMath';
import { MIN_MPP, MIN_TILE_PX, type Tile, mapControls, orbitControls, settleControls } from './controls';
import { type Square, clampToRing, contextRange, ringMaxMpp, ringSquare } from './contextRing';
import { heightAt, tileCenter } from './coords';
import { requestFrame } from './demand';
import { FLY_MS, type FlyGoal, type Jacobian, flightScale, groundOffset, insetCentre, insetRect, stageTarget } from './flight';
import { findFleet, frameCache } from './frameCache';
import { findTrack } from './linkSegments';

/** Map → 3D is an arrival; 3D → map a soft return (design direction §8). */
const TO_3D_MS = 500;
const TO_MAP_MS = 350;

/** What the camera shows, published every frame for the DOM overlays. Never React state. */
export const view = {
  /** The camera drawing: the map, or perspective (3D and every transition). */
  mode: 'map' as ViewMode,
  /** A switch between the modes runs, drawn frame by frame: the canvas, which renders on demand, keeps drawing (`keepRendering`). */
  moving: false,
  /** Metres per CSS pixel at the focus: exact on the map, at the orbit target in perspective. */
  mpp: 10,
  /** The view's azimuth (see `Pose.azimuth`): north on screen stands this many radians clockwise from up. */
  azimuth: 0,
  /** The camera drawing; null until the rig has framed the stage, and the other fields mean nothing until then. */
  camera: null as THREE.Camera | null,
  width: 1,
  height: 1,
  /**
   * On the map, the ground under the canvas's four corners (`footprintInto`: e, n from the bottom left, anticlockwise) at
   * the lowest level the ground reaches, then at its highest: kept inside the context ring (R5), tilted or turned.
   */
  footprint: new Float64Array(16),
};

/** The camera move asked for (`asked`, begun on the next frame), and the one running. Never React state. */
export const flight = {
  asked: null as FlyGoal | null,
  goal: null as FlyGoal | null,
  start: 0,
  ms: 0,
  /** Where the camera looked, and its scale, when the move began. */
  fromE: 0,
  fromN: 0,
  fromMpp: 1,
  toMpp: 1,
  /** A zoom's or a fit's ground point, fixed at its start. */
  pointE: 0,
  pointN: 0,
  /** When the latest move ended (`performance.now()`), for the tests. */
  doneAt: 0,
};

/** Fly the camera (design §5, F35; F16): the move begins on the next frame (asked for, paused or not), and a hand on the map stops it. */
export function flyTo(goal: FlyGoal): void {
  flight.asked = goal;
  requestFrame();
}

/** Whether a move is asked for or running: the render-on-demand rule keeps frames coming meanwhile. */
export function flying(): boolean {
  return flight.asked !== null || flight.goal !== null;
}

/** Whether the operator asked for reduced motion: every camera move then cuts (design §4.12), and a pulse holds still. */
export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * A switch between the modes: the perspective camera moving from one pose to another about the
 * same focus, its field of view following the distance so the focus keeps `mpp` metres per pixel.
 */
interface Move {
  running: boolean;
  mpp: number;
  start: number;
  ms: number;
  ease: (t: number) => number;
  end: ViewMode;
  from: Pose;
  to: Pose;
}

/** Start `move` (its `from` and `to` written) toward `end`, taking `share` of that switch's time. */
function begin(move: Move, end: ViewMode, share: number): void {
  move.running = true;
  move.start = performance.now();
  move.end = end;
  move.ease = end === '3d' ? easeOutQuart : easeInOutCubic;
  move.ms = reducedMotion() ? 0 : (end === '3d' ? TO_3D_MS : TO_MAP_MS) * share;
}

/** The rig's cameras, controls and moves, made once per mount: the frame loop reads everything from here. */
function newRig() {
  const { ortho, persp } = stageCameras();
  // Both frustums follow the stage in the frame loop, through `frameStage`; r3f keeps its hands off.
  for (const camera of [ortho, persp] as Camera[]) camera.manual = true;
  return {
    ortho,
    persp,
    map: null as MapControls | null,
    orbit: null as OrbitControls | null,
    /** The tile the controls were built for. */
    tile: null as Tile | null,
    /** The mode on screen once no transition runs; null until the first frame frames the tile. */
    shown: null as ViewMode | null,
    /** The stage size the frustums were last fitted to. */
    width: 0,
    height: 0,
    transition: {
      running: false,
      mpp: 1,
      start: 0,
      ms: 0,
      ease: easeOutQuart,
      end: 'map',
      from: newPose(),
      to: newPose(),
    } as Move,
    /** The pose on screen during a transition, and the first framing. */
    pose: newPose(),
    /** Where the map stands when a switch to 3D starts. */
    scratch: newPose(),
    /** The context ring's square: the map never shows past it (R5). */
    ring: null as Square | null,
    /** The farthest zoom-out, m per px, for the stage size the frustums were last fitted to. */
    maxMpp: Infinity,
    clamp: { scale: 1, de: 0, dn: 0 },
    /** The lowest and highest ground the map shows, m: the tile's, and the ring's once it has loaded. */
    low: 0,
    high: 0,
  };
}

type Rig = ReturnType<typeof newRig>;

/** The pose `controls` hold, `distance` from their target, into `out`. */
function poseOf(out: Pose, controls: OrbitControls, distance: number): Pose {
  out.target[0] = controls.target.x;
  out.target[1] = controls.target.y;
  out.target[2] = controls.target.z;
  out.distance = distance;
  out.polar = controls.getPolarAngle();
  out.azimuth = controls.getAzimuthalAngle();
  return out;
}

/**
 * The two camera modes of spec §7.2 on one renderer. The tactical map (default) is an orthographic
 * camera looking straight down, north up: left-drag pans, the wheel zooms about the cursor,
 * right-drag tilts it up to 30° or turns it. 3D perspective (P) tilts the same view to 35° of
 * elevation, with the same hands; M returns. Each switch starts from the picture the other camera
 * shows, so it reads as one move: it pivots on the ground under the focus, and the perspective
 * camera starts and ends far out with its field of view narrowed to the map's scale (nearly
 * orthographic), closing in to 3D's distance as it tilts (a dolly zoom). A switch asked for
 * during another turns it back at once.
 *
 * The frame loop reads the mode from the store, the stage size from the frame state and the rest
 * from the rig, never a value captured at render, and writes into poses and cameras allocated once.
 */
export function CameraRig({ session }: { session: SessionInfo }) {
  const gl = useThree((s) => s.gl);
  const set = useThree((s) => s.set);
  const invalidate = useThree((s) => s.invalidate);
  const rig = useMemo(newRig, []);
  const tile = useMemo((): Tile => {
    const { header, heights } = session.terrain;
    const size = Math.max(header.cols - 1, header.rows - 1) * header.cell_m;
    let lo = Infinity;
    let hi = -Infinity;
    for (const h of heights) {
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    const ground = {
      height: (e: number, n: number) => heightAt(header, heights, e, n),
      min: header.height_offset_m + lo * header.height_scale_m,
      max: header.height_offset_m + hi * header.height_scale_m,
    };
    return { center: tileCenter(header, heights), size, maxMpp: size / MIN_TILE_PX, ground };
  }, [session]);
  const ring = useMemo(() => ringSquare(session.terrain.header), [session]);
  const ctx = useStore((s) => s.context);
  useEffect(() => {
    const r = ctx ? contextRange(ctx) : null;
    rig.low = Math.min(tile.ground.min, r?.min ?? Infinity);
    rig.high = Math.max(tile.ground.max, r?.max ?? -Infinity);
    // The ring's ground widens what the map must keep inside it: clamped again in a frame of its own (on demand).
    invalidate();
  }, [ctx, rig, tile, invalidate]);

  // Draw through the map camera from the first frame on.
  useLayoutEffect(() => set({ camera: rig.ortho }), [rig, set]);

  useEffect(() => {
    const { ortho, persp } = rig;
    const map = mapControls(ortho, gl.domElement, tile);
    const orbit = orbitControls(persp, gl.domElement, tile);
    orbit.enabled = false;
    // After each 3D move, pivot on the ground under the focus, the camera kept where it stands, so
    // the picture holds (review I2): a ground pan leaves the focus at a fixed level.
    const pivot = newPose();
    const onOrbitEnd = () => {
      if (!orbit.enabled || slideToGround(poseOf(pivot, orbit, orbit.getDistance()), tile.ground) === 0) return;
      orbit.target.set(pivot.target[0], pivot.target[1], pivot.target[2]);
      orbit.update();
    };
    orbit.addEventListener('end', onOrbitEnd);
    // The canvas renders on demand (Task 8b): every move of either camera by its controls, a pan, a turn, the wheel, draws.
    const moved = () => invalidate();
    map.addEventListener('change', moved);
    orbit.addEventListener('change', moved);
    // A hand on the map stops a fly (F35): a press, a touch or the wheel, before the fly's first frame too.
    const stop = () => {
      flight.asked = null;
      flight.goal = null;
    };
    map.addEventListener('start', stop);
    orbit.addEventListener('start', stop);
    rig.map = map;
    rig.orbit = orbit;
    rig.tile = tile;
    rig.ring = ring;
    // New controls start from the whole tile, with the stage (and the orbit's limits) fitted afresh.
    rig.shown = null;
    rig.width = 0;
    rig.height = 0;
    rig.transition.running = false;
    invalidate();
    return () => {
      orbit.removeEventListener('end', onOrbitEnd);
      map.removeEventListener('change', moved);
      orbit.removeEventListener('change', moved);
      map.removeEventListener('start', stop);
      orbit.removeEventListener('start', stop);
      map.dispose();
      orbit.dispose();
      rig.map = null;
      rig.orbit = null;
      rig.tile = null;
      rig.ring = null;
    };
  }, [gl, rig, tile, ring, invalidate]);

  useFrame((state) => {
    const { ortho, persp, map, orbit, tile, transition: tr, pose } = rig;
    const { width, height } = state.size;
    if (!map || !orbit || !tile || width === 0 || height === 0) return;
    if (width !== rig.width || height !== rig.height) {
      frameStage(ortho, persp, width, height);
      rig.width = width;
      rig.height = height;
      // The perspective limits match the map's in m per px at the focus, so a return never jumps.
      orbit.minDistance = distanceForMpp(MIN_MPP, height);
      // The farthest zoom-out: the canvas's longer side spans the context ring (R5).
      rig.maxMpp = rig.ring ? ringMaxMpp(rig.ring, width, height) : tile.maxMpp;
      map.minZoom = 1 / rig.maxMpp;
      orbit.maxDistance = distanceForMpp(rig.maxMpp, height);
    }
    if (rig.shown === null) {
      // First frame: the whole tile, north up, fitted to the visible stage clear of the lens bar's row (design §3.1), and
      // never past the farthest zoom-out, so the ring covers the canvas (at 1366 × 630 that binds: pre-flight M7).
      const fit = fitPose({ e: tile.center[0], n: -tile.center[2] }, tile.size, width, height, stageBounds, rig.maxMpp);
      pose.target[0] = fit.e;
      pose.target[1] = tile.ground.height(fit.e, fit.n);
      pose.target[2] = -fit.n;
      pose.distance = MAP_HEIGHT_M;
      pose.polar = TOP_DOWN;
      pose.azimuth = 0;
      map.target.set(pose.target[0], pose.target[1], pose.target[2]);
      placeMap(ortho, pose, fit.mpp);
      map.update();
      map.enabled = true;
      orbit.enabled = false;
      showCamera(state, ortho);
      rig.shown = 'map';
    }
    const mode = useStore.getState().viewMode;
    if (tr.running && mode !== tr.end) {
      // Turn back at once from where the camera stands (review M1): both moves draw through the
      // perspective camera about the same focus, so only the tilt's direction changes.
      copyPoseInto(tr.from, pose);
      copyPoseInto(tr.to, pose);
      tr.to.polar = mode === '3d' ? TILT_3D : TOP_DOWN;
      tr.to.distance = mode === '3d' ? distanceForMpp(tr.mpp, height) : SWITCH_DISTANCE_M;
      begin(tr, mode, moveShare(tr.from, tr.to, distanceForMpp(tr.mpp, height)));
    } else if (!tr.running && mode !== rig.shown) {
      if (mode === '3d') {
        // The perspective camera takes over the map's picture: its focus slid along the map's view
        // ray onto the ground, far out with the field of view narrowed to the map's scale. It then
        // closes in to 3D's distance as it tilts, the field of view widening to hold that scale.
        tr.mpp = 1 / ortho.zoom;
        perspFromMap(tr.from, poseOf(rig.scratch, map, MAP_HEIGHT_M), tile.ground);
        copyPoseInto(tr.to, tr.from);
        tr.to.polar = TILT_3D;
        tr.to.distance = distanceForMpp(tr.mpp, height);
        map.enabled = false;
        matchScale(persp, tr.mpp, height, tr.from.distance);
        placeCamera(persp, tr.from);
        showCamera(state, persp);
      } else {
        // From where the 3D camera stands, pivoting on the ground under its focus, back to straight
        // down and far out with the field of view narrowing, where the map takes over.
        slideToGround(poseOf(tr.from, orbit, orbit.getDistance()), tile.ground);
        tr.mpp = mppAtDistance(tr.from.distance, height);
        copyPoseInto(tr.to, tr.from);
        tr.to.polar = TOP_DOWN;
        tr.to.distance = SWITCH_DISTANCE_M;
        orbit.enabled = false;
      }
      begin(tr, mode, 1);
    }
    if (tr.running) {
      const t = tr.ms === 0 ? 1 : Math.min(1, (performance.now() - tr.start) / tr.ms);
      lerpPoseInto(pose, tr.from, tr.to, tr.ease(t));
      matchScale(persp, tr.mpp, height, pose.distance);
      placeCamera(persp, pose);
      if (t === 1) {
        tr.running = false;
        rig.shown = tr.end;
        // At 3D's distance this is the field of view the move ended on; on the map it waits for the next switch.
        standardLens(persp);
        if (tr.end === '3d') {
          orbit.target.set(tr.to.target[0], tr.to.target[1], tr.to.target[2]);
          orbit.update();
          orbit.enabled = true;
        } else {
          // Cut to the map camera where the perspective one arrived: same target, heading and scale.
          map.target.set(tr.to.target[0], tr.to.target[1], tr.to.target[2]);
          placeMap(ortho, tr.to, tr.mpp);
          map.update();
          map.enabled = true;
          showCamera(state, ortho);
        }
      }
    }
    // A fly (F35) moves the camera before the controls settle on it and the ring clamp below, so it never shows past the
    // ring; `settleControls`' update dispatches `change` as it moves, which asks for a frame too.
    if (!tr.running && rig.shown !== null) fly(rig, rig.shown === 'map' ? ortho : persp, width, height);
    if (!tr.running) settleControls(rig.shown === 'map' ? map : orbit);
    if (!tr.running && rig.shown === 'map' && rig.ring) {
      // The canvas never shows past the context ring (R5): zoom in, then move back, as far as it must, for the ground under
      // its corners at the lowest and the highest level it reaches (a tilted map sees them apart), fitted in this frame.
      // A move draws once more (on demand), where the controls settle on it (Task 8 review M2).
      if (clampToRing(ortho, map.target, rig.ring, rig.low, rig.high, view.footprint, rig.clamp)) state.invalidate();
    }
    const onMap = rig.shown === 'map' && !tr.running;
    const camera = onMap ? ortho : persp;
    // Current this frame, for anything that projects through `view.camera` before the render.
    camera.updateMatrixWorld();
    view.mode = onMap ? 'map' : '3d';
    if (tr.running) {
      view.mpp = tr.mpp;
      view.azimuth = pose.azimuth;
    } else if (onMap) {
      view.mpp = 1 / ortho.zoom;
      view.azimuth = map.getAzimuthalAngle();
    } else {
      view.mpp = mppAtDistance(orbit.getDistance(), height);
      view.azimuth = orbit.getAzimuthalAngle();
    }
    view.camera = camera;
    view.width = width;
    view.height = height;
    // The render pacer's `keepRendering` reads it: a switch or a fly draws frame after frame, paused or not, until it ends.
    view.moving = tr.running || flying();
  }, -1);

  return null;
}

/** Make `camera` r3f's default, which draws and takes the pointer, if it is not already. */
function showCamera(state: RootState, camera: THREE.OrthographicCamera | THREE.PerspectiveCamera): void {
  if (state.camera !== camera) state.set({ camera });
}

const P0 = new Vector3();
const P1 = new Vector3();
const P2 = new Vector3();

/** Screen px per metre east and north at ground (e, n, u) through `camera` (matrices current). */
function jacobianAt(camera: THREE.Camera, e: number, n: number, u: number, width: number, height: number): Jacobian {
  P0.set(e, u, -n).project(camera);
  P1.set(e + 1, u, -n).project(camera);
  P2.set(e, u, -n - 1).project(camera);
  const [sx, sy] = [width / 2, -height / 2];
  return [(P1.x - P0.x) * sx, (P1.y - P0.y) * sy, (P2.x - P0.x) * sx, (P2.y - P0.y) * sy];
}

/**
 * How far, px, a point `u` m high stands on screen from the same ground point at the focus's level `level`, through
 * `camera`, times `scale`: its height's parallax, nothing looking straight down on the map, which the fly corrects for on
 * a tilted map and in 3D (pre-flight L8).
 */
function parallax(camera: THREE.Camera, e: number, n: number, u: number, level: number, width: number, height: number, scale: number): { x: number; y: number } {
  P0.set(e, u, -n).project(camera);
  P1.set(e, level, -n).project(camera);
  return { x: ((P0.x - P1.x) * width * scale) / 2, y: ((P1.y - P0.y) * height * scale) / 2 };
}

/** Where the goal stands now, and its height (NaN for a ground point); null once the selection has left the display frame. */
function goalPoint(goal: FlyGoal): { e: number; n: number; u: number } | null {
  if (goal.kind === 'point') return { e: goal.e, n: goal.n, u: NaN };
  if (goal.kind === 'box') return { e: (goal.e0 + goal.e1) / 2, n: (goal.n0 + goal.n1) / 2, u: NaN };
  if (goal.kind !== 'selection') return { e: flight.pointE, n: flight.pointN, u: NaN };
  const s = useStore.getState().selection;
  const c = frameCache;
  if (s?.kind === 'drone') {
    const i = findFleet(c.fleet, c.fleetCount, s.id);
    const o = i * FLEET_STRIDE;
    return i < 0 ? null : { e: c.fleet[o + FLEET.e], n: c.fleet[o + FLEET.n], u: c.fleet[o + FLEET.u] };
  }
  const t = s ? findTrack(c.tracks, c.trackCount, s.origin, s.seq) : -1;
  const o = t * TRACK_STRIDE;
  return t < 0 ? null : { e: c.tracks[o + TRACK.e], n: c.tracks[o + TRACK.n], u: c.tracks[o + TRACK.u] };
}

/** One frame of a fly (F35): begin one asked for, then ease toward the goal, re-read so a moving entity ends centred. */
function fly(rig: Rig, camera: THREE.OrthographicCamera | THREE.PerspectiveCamera, width: number, height: number): void {
  // No move asked for or running: the frame costs nothing more (the frame loop allocates nothing).
  if (!flight.asked && !flight.goal) return;
  // Projected through the camera as it stands now: a switch that ended this frame placed it after its last update.
  camera.updateMatrixWorld();
  const onMap = camera === rig.ortho;
  const controls = onMap ? rig.map! : rig.orbit!;
  const mpp = onMap ? 1 / rig.ortho.zoom : mppAtDistance(rig.orbit!.getDistance(), height);
  const [te, tn, u] = [controls.target.x, -controls.target.z, controls.target.y];
  const { dx, dy } = insetCentre(width, height, stageBounds);
  if (flight.asked) {
    const goal = flight.asked;
    const inset = insetRect(stageBounds);
    const tile = rig.tile!;
    const fit = fitPose({ e: tile.center[0], n: -tile.center[2] }, tile.size, width, height, stageBounds, rig.maxMpp);
    const drone = useStore.getState().selection?.kind === 'drone';
    const here = groundOffset(jacobianAt(camera, te, tn, u, width, height), dx, dy);
    Object.assign(flight, {
      asked: null,
      goal,
      start: performance.now(),
      ms: reducedMotion() ? 0 : FLY_MS,
      fromE: te,
      fromN: tn,
      fromMpp: mpp,
      toMpp: flightScale(goal, { mpp, drone, insetW: inset.right - inset.left, insetH: inset.bottom - inset.top, fitMpp: fit.mpp, minMpp: MIN_MPP, maxMpp: rig.maxMpp }),
      // A zoom holds the ground at the inset centre; a fit centres the tile.
      pointE: goal.kind === 'fit' ? tile.center[0] : te + here.de,
      pointN: goal.kind === 'fit' ? -tile.center[2] : tn + here.dn,
    });
  }
  if (!flight.goal) return;
  const p = goalPoint(flight.goal);
  const t = flight.ms === 0 ? 1 : Math.min(1, (performance.now() - flight.start) / flight.ms);
  if (p) {
    const k = easeOutQuart(t);
    // Screen px per metre at the end's scale: the camera's at the focus, scaled.
    const scale = mpp / flight.toMpp;
    const a = jacobianAt(camera, te, tn, u, width, height).map((v) => v * scale) as Jacobian;
    const h = Number.isNaN(p.u) ? { x: 0, y: 0 } : parallax(camera, p.e, p.n, p.u, u, width, height, scale);
    const to = stageTarget(p, a, dx - h.x, dy - h.y);
    const next = flight.fromMpp * (flight.toMpp / flight.fromMpp) ** k;
    const de = flight.fromE + (to.e - flight.fromE) * k - te;
    const dn = flight.fromN + (to.n - flight.fromN) * k - tn;
    controls.target.x += de;
    controls.target.z -= dn;
    camera.position.x += de;
    camera.position.z -= dn;
    if (onMap) {
      rig.ortho.zoom = 1 / next;
      rig.ortho.updateProjectionMatrix();
    } else {
      P0.subVectors(camera.position, controls.target).multiplyScalar(next / mpp);
      camera.position.copy(controls.target).add(P0);
    }
    camera.updateMatrixWorld();
  }
  if (t === 1 || !p) {
    flight.goal = null;
    flight.doneAt = performance.now();
  }
}
