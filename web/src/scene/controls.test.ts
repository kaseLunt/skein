import { MOUSE, TOUCH, Vector3 } from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { describe, expect, test, vi } from 'vitest';
import { MAP_HEIGHT_M, MAP_MAX_TILT, TILT_3D, TOP_DOWN, distanceForMpp, frameStage, placeMap, stageCameras } from './cameraMath';
import { MIN_MPP, MIN_TILE_PX, TARGET_REACH, type Tile, mapControls, orbitControls, settleControls, whenMoved } from './controls';

const [WIDTH, HEIGHT] = [1280, 800];
const SIZE = 10230;
/** Valley Watch's tile, on level ground. */
const tile: Tile = {
  center: [SIZE / 2, 673, -SIZE / 2],
  size: SIZE,
  maxMpp: SIZE / MIN_TILE_PX,
  ground: { height: () => 673, min: 673, max: 673 },
};

/** The map's controls on a `WIDTH × HEIGHT` stage, standing over `target` at `polar` and `mpp`. */
function mapAt(target: [number, number, number], polar: number, mpp: number) {
  const { ortho, persp } = stageCameras();
  frameStage(ortho, persp, WIDTH, HEIGHT);
  const map = mapControls(ortho, undefined, tile);
  // All that three's wheel path reads of the canvas.
  map.domElement = { getBoundingClientRect: () => ({ left: 0, top: 0, width: WIDTH, height: HEIGHT }) } as unknown as HTMLElement;
  placeMap(ortho, { target, distance: MAP_HEIGHT_M, polar, azimuth: 0 }, mpp);
  map.target.set(...target);
  map.update();
  return { map, ortho };
}

/** One wheel notch at (x, y) CSS px through three's own handler (`deltaY` < 0 zooms in): what a wheel event over the canvas runs. */
function wheel(map: MapControls, x: number, y: number, deltaY: number): void {
  (map as unknown as { _handleMouseWheel(e: { clientX: number; clientY: number; deltaY: number }): void })._handleMouseWheel({
    clientX: x,
    clientY: y,
    deltaY,
  });
}

describe('the map controls', () => {
  test('keep the map camera MAP_HEIGHT_M from its focus through zooms about the cursor on a tilted map', () => {
    const { map, ortho } = mapAt(tile.center, MAP_MAX_TILT, 13.6);
    const distance = () => ortho.position.distanceTo(map.target);
    let farthest = 0;
    for (let cycle = 0; cycle < 4; cycle++) {
      // Fully in near the top edge, fully out near the bottom edge (review I1).
      for (let i = 0; i < 40; i++) {
        wheel(map, WIDTH / 2, 20, -300);
        settleControls(map);
        farthest = Math.max(farthest, Math.abs(distance() - MAP_HEIGHT_M));
      }
      expect(1 / ortho.zoom, 'zoomed right in').toBeCloseTo(0.5, 6);
      for (let i = 0; i < 40; i++) {
        wheel(map, WIDTH / 2, HEIGHT - 20, 300);
        settleControls(map);
        farthest = Math.max(farthest, Math.abs(distance() - MAP_HEIGHT_M));
      }
      expect(1 / ortho.zoom, 'zoomed right out').toBeCloseTo(tile.maxMpp, 6);
    }
    expect(map.getPolarAngle(), 'still tilted').toBeCloseTo(MAP_MAX_TILT, 6);
    expect(farthest, 'drift from MAP_HEIGHT_M, m').toBeLessThan(1e-6);
  });

  test('keep the focus within reach of the tile while the wheel zooms toward open space', () => {
    // At the edge of the reach, east of the tile, zooming in on the stage's right edge.
    const edge: [number, number, number] = [tile.center[0] + TARGET_REACH * SIZE, tile.center[1], tile.center[2]];
    const { map } = mapAt(edge, TOP_DOWN, 13.6);
    const reach = TARGET_REACH * SIZE;
    let overshoot = 0;
    for (let i = 0; i < 10; i++) {
      // Three's zoom about the cursor moves the focus after its own clamp, past the reach...
      wheel(map, WIDTH - 10, HEIGHT / 2, -300);
      overshoot = Math.max(overshoot, map.target.distanceTo(map.cursor) - reach);
      // ...and the rig's frame step brings it back before the frame draws.
      settleControls(map);
      expect(map.target.distanceTo(map.cursor)).toBeLessThanOrEqual(reach + 1e-6);
    }
    expect(overshoot, 'the farthest the wheel alone took the focus past the reach, m').toBeGreaterThan(100);
  });
});

describe('both modes', () => {
  test('use one mouse and touch mapping: left-drag (one finger) pans, right-drag turns and tilts', () => {
    const { ortho, persp } = stageCameras();
    for (const controls of [mapControls(ortho, undefined, tile), orbitControls(persp, undefined, tile)]) {
      expect(controls.mouseButtons).toEqual({ LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE });
      expect(controls.touches).toEqual({ ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE });
    }
  });
});

describe("the controls' change asks a frame only when the picture moved (review C-1 (b), R2-1, m-3)", () => {
  /** The 3D controls over the tile's centre at `mpp`, at the default tilt, turned `azimuth`. */
  function orbitAt(mpp: number, azimuth: number) {
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, WIDTH, HEIGHT);
    const orbit = orbitControls(persp, undefined, tile);
    orbit.minDistance = distanceForMpp(MIN_MPP, HEIGHT);
    orbit.target.set(tile.center[0], 673, tile.center[2]);
    persp.position.setFromSphericalCoords(distanceForMpp(mpp, HEIGHT), TILT_3D, azimuth).add(orbit.target);
    persp.lookAt(orbit.target);
    persp.updateMatrixWorld();
    return { orbit, persp };
  }

  test('the same pose asks nothing; a moved target alone, a moved camera, a turn or a zoom each ask a frame', () => {
    const { ortho } = stageCameras();
    const map = mapControls(ortho, undefined, tile);
    ortho.position.set(100, MAP_HEIGHT_M, -100);
    map.target.set(100, 0, -100);
    const ask = vi.fn();
    const moved = whenMoved(map, ask);
    moved();
    expect(ask).toHaveBeenCalledTimes(1);
    moved();
    expect(ask).toHaveBeenCalledTimes(1);
    // A release in 3D slides the focus along the view ray, the camera kept where it stands (R2-1): the scale at the focus
    // changes, so the scale bar and the label tier need the frame.
    map.target.y += 0.25;
    moved();
    expect(ask).toHaveBeenCalledTimes(2);
    ortho.position.x += 0.001;
    moved();
    expect(ask).toHaveBeenCalledTimes(3);
    ortho.quaternion.set(0, 0.1, 0, 1).normalize();
    moved();
    expect(ask).toHaveBeenCalledTimes(4);
    ortho.zoom = 0.5;
    moved();
    expect(ask).toHaveBeenCalledTimes(5);
    moved();
    expect(ask).toHaveBeenCalledTimes(5);
  });

  test("a camera an ulp inside the orbit's nearest distance: every update clamps it back and fires change, which asks nothing after the first; a slide of the focus asks a frame", () => {
    // Find an orbit angle where the clamp loops, as at 3D's closest zoom once (C-1): the camera put back on the very same
    // doubles, its target untouched, update after update.
    let loop: ReturnType<typeof orbitAt> | null = null;
    for (let i = 0; i < 400 && !loop; i++) {
      const at = orbitAt(MIN_MPP, i * 0.0157);
      const offset = new Vector3().subVectors(at.persp.position, at.orbit.target);
      // Just inside the limit, by the ulps a distance's square root can lose.
      at.persp.position.copy(at.orbit.target).add(offset.setLength(at.orbit.minDistance * (1 - 2e-16)));
      let changes = 0;
      at.orbit.addEventListener('change', () => changes++);
      for (let k = 0; k < 4; k++) at.orbit.update();
      if (changes === 4) loop = at;
    }
    expect(loop, 'an orbit angle where the clamp fires change on every update').not.toBeNull();
    const { orbit, persp } = loop!;
    const ask = vi.fn();
    const moved = whenMoved(orbit, ask);
    orbit.addEventListener('change', moved);
    const [position, target] = [persp.position.clone(), orbit.target.clone()];
    for (let k = 0; k < 6; k++) orbit.update();
    // The loop's first change was seen afresh (the guard starts knowing no pose); every one after it, nothing.
    expect(ask).toHaveBeenCalledTimes(1);
    expect([persp.position.equals(position), orbit.target.equals(target)]).toEqual([true, true]);
    // A release's slide: the focus moved on along the view ray (away from the camera, so no limit clamps), the camera kept,
    // then the controls updated (`onOrbitEnd`). The target moved, and the scale at the focus with it; the camera's turn at
    // most by rounding, so the test above pins the target's own part of the compare.
    orbit.target.add(new Vector3().subVectors(orbit.target, persp.position).multiplyScalar(0.01));
    orbit.update();
    expect(persp.position.equals(position)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
