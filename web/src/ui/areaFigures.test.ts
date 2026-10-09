import { describe, expect, test } from 'vitest';
import { FLEET_STRIDE, type Frame } from '../transport/frame';
import { type AreaFigures, figuresDue, frameShows, insideCounts, landingShown, newAreaFigures, publishAreaFigures, stepAreaFigures, subscribeAreaFigures } from './areaFigures';
import type { ShownArea } from './intent';

/** A square area `2 × half` m on a side about (e, n), in state `state`. */
const square = (name: string, e: number, n: number, state: ShownArea['state'] = 'scenario', half = 10): ShownArea => ({
  area: { name, priority: 1, polygon: [{ e: e - half, n: n - half }, { e: e + half, n: n - half }, { e: e + half, n: n + half }, { e: e - half, n: n + half }] },
  state,
});
/** A display frame's fleet: one entry at each (e, n). */
const fleetOf = (at: [number, number][]) => {
  const fleet = new Float32Array(at.length * FLEET_STRIDE);
  at.forEach(([e, n], k) => fleet.set([k + 1, e, n, 0, 0], k * FLEET_STRIDE));
  return { fleet, count: at.length };
};
/** One frame of the owner over fleet `fl`. */
const step = (f: AreaFigures, tick: boolean, shown: readonly ShownArea[], lens: string, fl: { fleet: Float32Array; count: number }, landing: Frame | null = null) =>
  stepAreaFigures(f, tick, shown, lens, landing, fl.fleet, fl.count);
/** A store frame at `tick`: stepped `ticksStepped` ticks, a preview or not. */
const frame = (tick: number, ticksStepped: number, preview = false) => ({ tick, stats: { ticksStepped, preview } }) as Frame;

describe('one owner for the area figures, the map label and the Areas list both read (OD43; Task 12d fix I1)', () => {
  const areas = [square('A', 500, 500), square('B', 600, 600, 'applied'), square('C', 700, 700, 'pending')];
  const two = fleetOf([
    [500, 500],
    [501, 499],
    [700, 700],
  ]);
  const three = fleetOf([
    [600, 600],
    [601, 601],
    [602, 599],
  ]);

  test("reads every area's drones inside, a pending one too, at the figure tick; between ticks it holds them, so a count that changes waits for the next", () => {
    const f = newAreaFigures();
    expect(step(f, true, areas, 'picture:null', two)).toBe(true);
    expect([f.counts, f.version, f.shown, f.lens]).toEqual([[2, 0, 1], 1, areas, 'picture:null']);
    // Three drones in B now: no tick, no reading, the same figures and version.
    expect(step(f, false, areas, 'picture:null', three)).toBe(false);
    expect([f.counts, f.version]).toEqual([[2, 0, 1], 1]);
    // The tick reads them.
    expect(step(f, true, areas, 'picture:null', three)).toBe(true);
    expect([f.counts, f.version]).toEqual([[0, 3, 0], 2]);
    // A tick that finds the same figures for the same areas and lens tells no reader: no new version.
    expect(step(f, true, areas, 'picture:null', three)).toBe(false);
    expect(f.version).toBe(2);
  });

  test('reads at once, between ticks, for a new list of areas, the first frame drawn for another lens or viewed drone, and the first frame that shows a landing; each landing once', () => {
    const f = newAreaFigures();
    step(f, true, areas, 'picture:null', two);
    // The stage publishes another list (C applied, D drawn): read at once, the new areas' figures.
    const applied = [areas[0], areas[1], square('C', 700, 700, 'applied'), square('D', 300, 300, 'pending')];
    expect(step(f, false, applied, 'picture:null', two)).toBe(true);
    expect([f.shown, f.counts, f.version]).toEqual([applied, [2, 0, 1, 0], 2]);
    // A frame drawn for View as (the frame holds the viewed drone alone): at once.
    const viewed = fleetOf([[700, 700]]);
    expect(step(f, false, applied, 'view:7', viewed)).toBe(true);
    expect([f.lens, f.counts]).toEqual(['view:7', [0, 0, 1, 0]]);
    // Another viewed drone is another lens.
    expect(figuresDue(f, false, applied, 'view:8', null)).toBe(true);
    // A landing shown: at once; the same landing frame again: not again.
    const landed = frame(1800, 0);
    expect(step(f, false, applied, 'view:7', three, landed)).toBe(true);
    expect(f.counts).toEqual([0, 3, 0, 0]);
    expect(figuresDue(f, false, applied, 'view:7', landed)).toBe(false);
    expect(figuresDue(f, false, applied, 'view:7', frame(1800, 0))).toBe(true);
    // No landing (playing, or not shown yet): nothing.
    expect(figuresDue(f, false, applied, 'view:7', null)).toBe(false);
  });

  test("counts each area in the list's order from the display frame's fleet, as the list's rows and the labels show them", () => {
    expect(insideCounts(areas, two.fleet, two.count)).toEqual([2, 0, 1]);
    expect(insideCounts(areas, two.fleet, 2)).toEqual([2, 0, 0]);
    expect(insideCounts([], two.fleet, two.count)).toEqual([]);
  });

  test('a landing is a frame that stepped no tick and is no preview (the frame the store counts in `seeks`), once the display frame shows it', () => {
    const c = { lens: 'picture' as const, viewDrone: null, tick: 1800 };
    const landed = frame(1800, 0);
    expect(landingShown(c, { lens: 'picture', viewDrone: null, curr: landed })).toBe(landed);
    // Playing: ticks stepped. A seek's preview. A landing the display frame does not show yet, or shows for another lens.
    expect(landingShown(c, { lens: 'picture', viewDrone: null, curr: frame(1800, 4) })).toBeNull();
    expect(landingShown(c, { lens: 'picture', viewDrone: null, curr: frame(1800, 0, true) })).toBeNull();
    expect(landingShown({ ...c, tick: 1700 }, { lens: 'picture', viewDrone: null, curr: landed })).toBeNull();
    expect(landingShown(c, { lens: 'view', viewDrone: 3, curr: landed })).toBeNull();
    expect(landingShown(c, { lens: 'picture', viewDrone: null, curr: null })).toBeNull();
    expect(frameShows(c, { lens: 'picture', viewDrone: null, curr: landed })).toBe(true);
  });

  test('tells each follower of a new version until it stops following', () => {
    const heard: number[] = [];
    const stop = subscribeAreaFigures(() => heard.push(1));
    publishAreaFigures();
    stop();
    publishAreaFigures();
    expect(heard).toEqual([1]);
  });
});
