import * as THREE from 'three';
import type { Vec2 } from '../transport/types';

/** How many times the ray's crossing is moved to the ground's height where it last met it. */
const PASSES = 6;

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hit = new THREE.Vector3();
const at = new THREE.Vector3();

/**
 * The ground point under stage pixel (x, y), px from the stage's top left, as `camera` shows a
 * `width × height` stage: the view ray met with the terrain (`height(e, n)`, m). The ray crosses a
 * level plane, then the plane at the ground's height where it crossed, a few times over. On the
 * straight-down map the ray is vertical, so the first crossing is already the point: a direct
 * unproject. Tilted, or in 3D, the passes close in on where the ray meets the ground. Null when the
 * ray meets no ground (above the horizon). Called on a click, and by the cursor readout on a frame the pointer or the
 * view has moved (`restamp`), never on a still one.
 */
export function groundAt(camera: THREE.Camera, x: number, y: number, width: number, height: number, ground: (e: number, n: number) => number): Vec2 | null {
  ndc.set((x / width) * 2 - 1, 1 - (y / height) * 2);
  ray.setFromCamera(ndc, camera);
  // Start on the plane through the point the camera looks along from its own height's ground.
  let h = ground(camera.position.x, -camera.position.z);
  for (let pass = 0; pass < PASSES; pass++) {
    plane.constant = -h;
    if (!ray.ray.intersectPlane(plane, hit)) return null;
    h = ground(hit.x, -hit.z);
  }
  return { e: hit.x, n: -hit.z };
}

/** Where ground point (e, n) at height u, m, shows on a `width × height` stage through `camera`, px from its top left. */
export function screenOf(camera: THREE.Camera, e: number, n: number, u: number, width: number, height: number): [number, number] {
  at.set(e, u, -n).project(camera);
  return [((at.x + 1) / 2) * width, ((1 - at.y) / 2) * height];
}
