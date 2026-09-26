import { type Camera, type RootState, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import type * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { type ViewMode, useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import {
  MAP_HEIGHT_M,
  MAP_MAX_TILT,
  type Pose,
  TILT_3D,
  TOP_DOWN,
  copyPoseInto,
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
  stageCameras,
} from './cameraMath';
import { tileCenter } from './coords';

/** Map → 3D is an arrival; 3D → map a soft return (design direction §8). */
const TO_3D_MS = 500;
const TO_MAP_MS = 350;
/** The closest either camera comes, m per px at the focus. */
const MIN_MPP = 0.5;
/** The farthest: the whole tile never shrinks below this many px across, so the wheel cannot lose it. */
const MIN_TILE_PX = 150;
/** How far the focus may leave the tile's centre, in tile widths: just past the corners. */
const TARGET_REACH = 0.75;

/** What the camera shows, published every frame for the DOM overlays. Never React state. */
export const view = {
  /** The camera drawing: the map, or perspective (3D and every transition). */
  mode: 'map' as ViewMode,
  /** Metres per CSS pixel at the focus: exact on the map, at the orbit target in perspective. */
  mpp: 10,
  /** The view's azimuth (see `Pose.azimuth`): north on screen stands this many radians clockwise from up. */
  azimuth: 0,
  /** The camera drawing; null until the rig has framed the stage, and the other fields mean nothing until then. */
  camera: null as THREE.Camera | null,
  width: 1,
  height: 1,
};

/** The terrain tile: its centre (three.js), its side (m) and the farthest zoom, m per px. */
interface Tile {
  center: [number, number, number];
  size: number;
  maxMpp: number;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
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
 * elevation; M returns. Each switch starts where the other camera stands, so it reads as one move.
 *
 * The frame loop reads the mode from the store, the stage size from the frame state and the rest
 * from the rig, never a value captured at render, and writes into poses and cameras allocated once.
 */
export function CameraRig({ session }: { session: SessionInfo }) {
  const gl = useThree((s) => s.gl);
  const set = useThree((s) => s.set);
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
        start: 0,
        ms: 0,
        ease: easeOutQuart as (t: number) => number,
        end: 'map' as ViewMode,
        from: newPose(),
        to: newPose(),
      },
      /** The pose on screen during a transition, and the scratch for the first framing. */
      pose: newPose(),
    };
  }, []);
  const tile = useMemo((): Tile => {
    const { header, heights } = session.terrain;
    const size = Math.max(header.cols - 1, header.rows - 1) * header.cell_m;
    return { center: tileCenter(header, heights), size, maxMpp: size / MIN_TILE_PX };
  }, [session]);

  // Draw through the map camera from the first frame on.
  useLayoutEffect(() => set({ camera: rig.ortho }), [rig, set]);

  useEffect(() => {
    const { ortho, persp } = rig;
    const map = new MapControls(ortho, gl.domElement);
    map.minPolarAngle = 0;
    map.maxPolarAngle = MAP_MAX_TILT;
    map.zoomToCursor = true;
    map.enableDamping = false;
    map.minZoom = 1 / tile.maxMpp;
    map.maxZoom = 1 / MIN_MPP;
    const orbit = new OrbitControls(persp, gl.domElement);
    orbit.maxPolarAngle = Math.PI * 0.48;
    orbit.enableDamping = false;
    // Pan over the ground, as the map does, so the focus stays at ground level for the return.
    orbit.screenSpacePanning = false;
    orbit.enabled = false;
    for (const controls of [map, orbit]) {
      controls.cursor.set(...tile.center);
      controls.maxTargetRadius = TARGET_REACH * tile.size;
    }
    rig.map = map;
    rig.orbit = orbit;
    rig.tile = tile;
    // New controls start from the whole tile, with the stage (and the orbit's limits) fitted afresh.
    rig.shown = null;
    rig.width = 0;
    rig.height = 0;
    rig.transition.running = false;
    return () => {
      map.dispose();
      orbit.dispose();
      rig.map = null;
      rig.orbit = null;
      rig.tile = null;
    };
  }, [gl, rig, tile]);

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
      orbit.maxDistance = distanceForMpp(tile.maxMpp, height);
    }
    if (rig.shown === null) {
      // First frame: the whole tile, north up.
      pose.target[0] = tile.center[0];
      pose.target[1] = tile.center[1];
      pose.target[2] = tile.center[2];
      pose.distance = MAP_HEIGHT_M;
      pose.polar = TOP_DOWN;
      pose.azimuth = 0;
      map.target.set(...tile.center);
      placeMap(ortho, pose, 1 / fitZoom(tile.size, width, height));
      map.update();
      map.enabled = true;
      orbit.enabled = false;
      showCamera(state, ortho);
      rig.shown = 'map';
    }
    const mode = useStore.getState().viewMode;
    if (mode !== rig.shown && !tr.running) {
      tr.running = true;
      tr.start = performance.now();
      tr.end = mode;
      if (mode === '3d') {
        // The perspective camera takes over where the map stands, at the distance that keeps its scale.
        poseOf(tr.from, map, distanceForMpp(1 / ortho.zoom, height));
        copyPoseInto(tr.to, tr.from).polar = TILT_3D;
        tr.ms = TO_3D_MS;
        tr.ease = easeOutQuart;
        map.enabled = false;
        placeCamera(persp, tr.from);
        showCamera(state, persp);
      } else {
        poseOf(tr.from, orbit, orbit.getDistance());
        copyPoseInto(tr.to, tr.from).polar = TOP_DOWN;
        tr.ms = TO_MAP_MS;
        tr.ease = easeInOutCubic;
        orbit.enabled = false;
      }
      if (reducedMotion()) tr.ms = 0;
    }
    if (tr.running) {
      const t = tr.ms === 0 ? 1 : Math.min(1, (performance.now() - tr.start) / tr.ms);
      lerpPoseInto(pose, tr.from, tr.to, tr.ease(t));
      placeCamera(persp, pose);
      if (t === 1) {
        tr.running = false;
        rig.shown = tr.end;
        if (tr.end === '3d') {
          orbit.target.set(tr.to.target[0], tr.to.target[1], tr.to.target[2]);
          orbit.update();
          orbit.enabled = true;
        } else {
          // Cut to the map camera where the perspective one arrived: same target, heading and scale.
          map.target.set(tr.to.target[0], tr.to.target[1], tr.to.target[2]);
          placeMap(ortho, tr.to, mppAtDistance(tr.to.distance, height));
          map.update();
          map.enabled = true;
          showCamera(state, ortho);
        }
      }
    }
    const onMap = rig.shown === 'map' && !tr.running;
    const camera = onMap ? ortho : persp;
    // Current this frame, for anything that projects through `view.camera` before the render.
    camera.updateMatrixWorld();
    view.mode = onMap ? 'map' : '3d';
    if (tr.running) {
      view.mpp = mppAtDistance(pose.distance, height);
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
  }, -1);

  return null;
}

/** Make `camera` r3f's default, which draws and takes the pointer, if it is not already. */
function showCamera(state: RootState, camera: THREE.OrthographicCamera | THREE.PerspectiveCamera): void {
  if (state.camera !== camera) state.set({ camera });
}
