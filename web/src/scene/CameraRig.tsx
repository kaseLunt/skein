import { type Camera, type RootState, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import type * as THREE from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { type ViewMode, useStore } from '../state/store';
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

function reducedMotion(): boolean {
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
  const rig = useMemo(() => {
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
  }, []);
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
    view.moving = tr.running;
  }, -1);

  return null;
}

/** Make `camera` r3f's default, which draws and takes the pointer, if it is not already. */
function showCamera(state: RootState, camera: THREE.OrthographicCamera | THREE.PerspectiveCamera): void {
  if (state.camera !== camera) state.set({ camera });
}
