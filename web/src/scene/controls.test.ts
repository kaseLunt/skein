import { MOUSE, TOUCH } from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { describe, expect, test } from 'vitest';
import { MAP_HEIGHT_M, MAP_MAX_TILT, TOP_DOWN, frameStage, placeMap, stageCameras } from './cameraMath';
import { MIN_TILE_PX, TARGET_REACH, type Tile, mapControls, orbitControls, settleControls } from './controls';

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
