import type * as THREE from 'three';
import { MOUSE, Quaternion, TOUCH, Vector3 } from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { type Ground, MAP_HEIGHT_M, MAP_MAX_TILT } from './cameraMath';

/**
 * The pointer controls of the two camera modes (spec §7.2), configured here so the unit tests drive
 * the same controls CameraRig builds.
 */

/** The closest either camera comes, m per px at the focus. */
export const MIN_MPP = 0.5;
/** The farthest: the whole tile never shrinks below this many px across, so the wheel cannot lose it. */
export const MIN_TILE_PX = 150;
/** How far the focus may leave the tile's centre, in tile widths: just past the corners. */
export const TARGET_REACH = 0.75;

/** The terrain tile as the cameras need it. */
export interface Tile {
  /** The tile's centre on the ground, three.js coordinates. */
  center: [number, number, number];
  /** Its side, m. */
  size: number;
  /** The farthest zoom, m per px. */
  maxMpp: number;
  ground: Ground;
}

/** Both modes: the focus stays within `TARGET_REACH` of the tile's centre, and one mouse and touch mapping. */
function common(controls: OrbitControls, tile: Tile): void {
  controls.cursor.set(tile.center[0], tile.center[1], tile.center[2]);
  controls.maxTargetRadius = TARGET_REACH * tile.size;
  // Left-drag (one finger) pans, right-drag turns and tilts, the wheel (a pinch) zooms (review M5).
  controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
  controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE };
  controls.enableDamping = false;
}

/**
 * The tactical map's controls: left-drag pans over the ground, the wheel zooms about the cursor,
 * right-drag turns the map or tilts it up to 30°. CameraRig updates them every frame on the map,
 * which re-applies the limits below after a wheel event moved the camera.
 */
export function mapControls(ortho: THREE.OrthographicCamera, dom: HTMLElement | undefined, tile: Tile): MapControls {
  const map = new MapControls(ortho, dom);
  map.minPolarAngle = 0;
  map.maxPolarAngle = MAP_MAX_TILT;
  map.zoomToCursor = true;
  map.minZoom = 1 / tile.maxMpp;
  map.maxZoom = 1 / MIN_MPP;
  // Zooming about the cursor on a tilted map walks the camera along its axis, which an
  // orthographic view does not show, until the ground leaves the far plane (review I1). Pinned,
  // every update puts it back.
  map.minDistance = MAP_HEIGHT_M;
  map.maxDistance = MAP_HEIGHT_M;
  common(map, tile);
  return map;
}

/**
 * CameraRig's frame step for the active controls, whenever no switch runs: re-apply their limits
 * after whatever event last moved the camera, before the frame draws. Zooming about the cursor
 * moves the camera after the controls clamped it, which leaves the map camera off its fixed
 * distance and the focus past its reach (reviews I1, M2) until this runs.
 */
export function settleControls(controls: OrbitControls): void {
  controls.update();
}

/** 3D perspective's controls: the map's hands, orbiting the focus and panning over the ground. */
export function orbitControls(persp: THREE.PerspectiveCamera, dom: HTMLElement | undefined, tile: Tile): OrbitControls {
  const orbit = new OrbitControls(persp, dom);
  orbit.maxPolarAngle = Math.PI * 0.48;
  // Pan over the ground, as the map does; CameraRig puts the focus back on the ground after each move.
  orbit.screenSpacePanning = false;
  common(orbit, tile);
  return orbit;
}

/**
 * The controls' `change`, passed on (`ask`, the canvas's `invalidate`) only when the picture moved: the camera's position,
 * turn or zoom, or the controls' target, which sets the scale the view reads at the focus (`view.mpp`: the scale bar and
 * the label tier), differs from when it was last passed on (review C-1, R2-1).
 * - A clamp at a distance limit puts the camera back on the very same doubles, target untouched, and fires `change` on
 *   every update, which would draw every frame paused: it asks nothing.
 * - A 3D release slides the target along the view ray, the camera kept where it stands (`slideToGround`): it asks a frame.
 * An exact compare, not an epsilon: equal doubles draw the same frame, so nothing that shows is dropped, and the controls
 * fire `change` for no move under their own 1 mm or for a clamp, so an epsilon could only drop a slow, real move.
 */
export function whenMoved(controls: OrbitControls, ask: () => void): () => void {
  const camera = controls.object as THREE.Camera & { zoom?: number };
  const [position, turn, target] = [new Vector3(NaN, NaN, NaN), new Quaternion(NaN, NaN, NaN, NaN), new Vector3(NaN, NaN, NaN)];
  let zoom = NaN;
  return () => {
    if (position.equals(camera.position) && turn.equals(camera.quaternion) && target.equals(controls.target) && zoom === camera.zoom) return;
    position.copy(camera.position);
    turn.copy(camera.quaternion);
    target.copy(controls.target);
    zoom = camera.zoom ?? NaN;
    ask();
  };
}
