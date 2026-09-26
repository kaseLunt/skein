import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { describe, expect, test } from 'vitest';
import { MAP_HEIGHT_M, MAP_MAX_TILT, TOP_DOWN, frameStage, placeMap, stageCameras } from './cameraMath';
import { MIN_TILE_PX, TARGET_REACH, type Tile, mapControls, orbitControls } from './controls';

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

/** One wheel notch at (x, y) CSS px through three's own handler (`deltaY` < 0 zooms in), then the rig's frame update. */
function wheel(map: MapControls, x: number, y: number, deltaY: number): void {
  (map as unknown as { _handleMouseWheel(e: { clientX: number; clientY: number; deltaY: number }): void })._handleMouseWheel({
    clientX: x,
    clientY: y,
    deltaY,
  });
  map.update();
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
        farthest = Math.max(farthest, Math.abs(distance() - MAP_HEIGHT_M));
      }
      expect(1 / ortho.zoom, 'zoomed right in').toBeCloseTo(0.5, 6);
      for (let i = 0; i < 40; i++) {
        wheel(map, WIDTH / 2, HEIGHT - 20, 300);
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
    for (let i = 0; i < 10; i++) {
      wheel(map, WIDTH - 10, HEIGHT / 2, -300);
      expect(map.target.distanceTo(map.cursor)).toBeLessThanOrEqual(TARGET_REACH * SIZE + 1e-6);
    }
  });
});

describe('the 3D controls', () => {
  test('take the map’s mouse and touch mapping: left-drag pans, right-drag turns', () => {
    const { ortho, persp } = stageCameras();
    const map = mapControls(ortho, undefined, tile);
    const orbit = orbitControls(persp, undefined, tile);
    expect(orbit.mouseButtons).toEqual(map.mouseButtons);
    expect(orbit.touches).toEqual(map.touches);
  });
});
