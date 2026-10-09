import { describe, expect, test } from 'vitest';
import { FLEET_STRIDE, type Frame } from '../transport/frame';
import { type AreaFigures, figuresDue, figuresReady, frameShows, insideCounts, landingShown, newAreaFigures, publishAreaFigures, stepAreaFigures, subscribeAreaFigures } from './areaFigures';
import type { ShownArea } from './intent';
import { FIGURE_MS } from './rates';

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
/** One frame of the owner over fleet `fl`, drawn at `now` ms. */
const step = (f: AreaFigures, tick: boolean, shown: readonly ShownArea[], lens: string, fl: { fleet: Float32Array; count: number }, landing: Frame | null = null, now = 0) =>
  stepAreaFigures(f, tick, shown, lens, landing, now, fl.fleet, fl.count);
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

  test('reads at once, between ticks, for a new list of areas, the first frame drawn for another lens or viewed drone, and the first frame that shows a landing a quiet second after the last reading; each landing once', () => {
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
    expect(figuresDue(f, false, applied, 'view:8', null, 0)).toBe(true);
    // A landing shown, the figures last read a quiet second before: at once; the same landing frame again: not again.
    const landed = frame(1800, 0);
    expect(step(f, false, applied, 'view:7', three, landed, FIGURE_MS)).toBe(true);
    expect(f.counts).toEqual([0, 3, 0, 0]);
    expect(figuresDue(f, false, applied, 'view:7', landed, 2 * FIGURE_MS)).toBe(false);
    expect(figuresDue(f, false, applied, 'view:7', frame(1800, 0), 2 * FIGURE_MS)).toBe(true);
    // No landing (playing, or not shown yet): nothing.
    expect(figuresDue(f, false, applied, 'view:7', null, 2 * FIGURE_MS)).toBe(false);
  });

  // Task 12e measured a slider drag landing 119 of its 120 seeks: read at once at each landing, the figures and their rows
  // could change many times a second while the timeline was dragged, against main §9 rule 7 as the label layer applies it.
  test('a landing reads at once only when the figures were last read FIGURE_MS or more before; a landing within it waits for the figure tick, which reads it once (main §9 rule 7; Task 12f)', () => {
    const f = newAreaFigures();
    const lens = 'picture:null';
    // Read at the figure tick at 0 ms.
    expect(step(f, true, areas, lens, two, null, 0)).toBe(true);
    expect([f.counts, f.readAt]).toEqual([[2, 0, 1], 0]);
    // A landing a quiet second on: at once.
    const first = frame(1800, 0);
    expect(figuresDue(f, false, areas, lens, first, FIGURE_MS - 1)).toBe(false);
    expect(step(f, false, areas, lens, three, first, FIGURE_MS)).toBe(true);
    expect([f.counts, f.readAt]).toEqual([[0, 3, 0], FIGURE_MS]);
    // A drag's next landing 400 ms on: it waits, on every frame that shows it until the figure tick.
    const second = frame(1700, 0);
    expect(step(f, false, areas, lens, two, second, FIGURE_MS + 400)).toBe(false);
    expect(step(f, false, areas, lens, two, second, 2 * FIGURE_MS - 1)).toBe(false);
    expect([f.counts, f.version]).toEqual([[0, 3, 0], 2]);
    // The figure tick reads it, and takes the landing as read: its later frames read nothing more.
    expect(step(f, true, areas, lens, two, second, 2 * FIGURE_MS + 100)).toBe(true);
    expect([f.counts, f.readAt]).toEqual([[2, 0, 1], 2 * FIGURE_MS + 100]);
    expect(figuresDue(f, false, areas, lens, second, 5 * FIGURE_MS)).toBe(false);
    // A reading for another reason counts as a reading: a lens switch, then a landing 300 ms after it, waits.
    expect(step(f, false, areas, 'truth:null', two, null, 3 * FIGURE_MS)).toBe(true);
    expect(figuresDue(f, false, areas, 'truth:null', frame(1600, 0), 3 * FIGURE_MS + 300)).toBe(false);
    expect(figuresDue(f, false, areas, 'truth:null', frame(1600, 0), 4 * FIGURE_MS)).toBe(true);
    // Whatever else is due stays due within the second: the tick, a new list of areas, a lens, a change of readiness.
    expect(figuresDue(f, true, areas, 'truth:null', null, 3 * FIGURE_MS + 300)).toBe(true);
    expect(figuresDue(f, false, [...areas], 'truth:null', null, 3 * FIGURE_MS + 300)).toBe(true);
    expect(figuresDue(f, false, areas, 'picture:null', null, 3 * FIGURE_MS + 300)).toBe(true);
    expect(figuresDue(f, false, areas, 'truth:null', null, 3 * FIGURE_MS + 300, false)).toBe(true);
    // A tick that finds the same figures tells no reader, but it is a reading all the same: a landing 300 ms after it waits.
    expect(step(f, true, areas, 'truth:null', two, null, 5 * FIGURE_MS)).toBe(false);
    expect(f.readAt).toBe(5 * FIGURE_MS);
    expect(figuresDue(f, false, areas, 'truth:null', frame(1500, 0), 5 * FIGURE_MS + 300)).toBe(false);
  });

  // The third cold visitor (Task 12e): under View as D39, paused, Highway corridor's figure went 0 → 1, label and row together.
  // The first frame drawn for View as holds no answer yet (the frame's fleet is the viewed drone alone, from its query), so it
  // read 0, and the answer that landed a few hundred ms later waited for the figures' tick.
  test("under View as the figures read none yet, never a 0, until the display frame holds the viewed drone's answer; the frame that holds it reads them at once, between ticks (Task 12e)", () => {
    const f = newAreaFigures();
    step(f, true, areas, 'picture:null', two);
    const empty = fleetOf([]);
    const viewed = fleetOf([[700, 700]]);
    // Outside View as the frame always holds them: the station's fleet picture, empty or not. Under View as, its answer.
    expect([figuresReady({ lens: 'picture', fleetCount: 0 }), figuresReady({ lens: 'truth', fleetCount: 0 })]).toEqual([true, true]);
    expect([figuresReady({ lens: 'view', fleetCount: 0 }), figuresReady({ lens: 'view', fleetCount: 1 })]).toEqual([false, true]);
    // The first frame drawn for View as, its query not answered yet: read at once for the lens, as none yet.
    expect(stepAreaFigures(f, false, areas, 'view:7', null, 0, empty.fleet, empty.count, false)).toBe(true);
    expect([f.lens, f.counts, f.ready]).toEqual(['view:7', [null, null, null], false]);
    expect(stepAreaFigures(f, false, areas, 'view:7', null, 0, empty.fleet, empty.count, false)).toBe(false);
    // The frame that holds the answer, between ticks: at once.
    expect(stepAreaFigures(f, false, areas, 'view:7', null, 0, viewed.fleet, viewed.count, true)).toBe(true);
    expect([f.counts, f.ready, f.version]).toEqual([[0, 0, 1], true, 3]);
    // A landing under View as: the store drops the answer with the old tick, so none yet, then the next answer at once.
    const landed = frame(1800, 0);
    expect(stepAreaFigures(f, false, areas, 'view:7', landed, 0, empty.fleet, empty.count, false)).toBe(true);
    expect(f.counts).toEqual([null, null, null]);
    expect(stepAreaFigures(f, false, areas, 'view:7', landed, 0, viewed.fleet, viewed.count, true)).toBe(true);
    expect(f.counts).toEqual([0, 0, 1]);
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
