import { describe, expect, test } from 'vitest';
import { FLEET_STRIDE, type Frame } from '../transport/frame';
import { type AreaFigures, figuresDue, figuresReady, frameShows, insideCounts, landingShown, newAreaFigures, publishAreaFigures, stepAreaFigures, stepAreaFiguresFrom, subscribeAreaFigures } from './areaFigures';
import { figureClock } from './figureClock';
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
    // Whatever else is due stays due within the second: the tick, a new list of areas, a lens. A frame of the same lens that
    // cannot give them is not (Task 12e+12f review I1, below).
    expect(figuresDue(f, true, areas, 'truth:null', null, 3 * FIGURE_MS + 300)).toBe(true);
    expect(figuresDue(f, false, [...areas], 'truth:null', null, 3 * FIGURE_MS + 300)).toBe(true);
    expect(figuresDue(f, false, areas, 'picture:null', null, 3 * FIGURE_MS + 300)).toBe(true);
    expect(figuresDue(f, false, areas, 'truth:null', null, 3 * FIGURE_MS + 300, false)).toBe(false);
    // A tick that finds the same figures tells no reader, but it is a reading all the same: a landing 300 ms after it waits.
    expect(step(f, true, areas, 'truth:null', two, null, 5 * FIGURE_MS)).toBe(false);
    expect(f.readAt).toBe(5 * FIGURE_MS);
    expect(figuresDue(f, false, areas, 'truth:null', frame(1500, 0), 5 * FIGURE_MS + 300)).toBe(false);
  });

  // PR #10's CI fix: the quiet period is the label layer's figure clock (`figureClock`, a hook for the browser tests alone), so
  // the rule holds whatever its period. Unset it is FIGURE_MS, which every other test here runs on.
  test("the quiet period is the figure clock's: unset, FIGURE_MS; lengthened, a landing reads at once only that long after the last reading; held (Infinity), no landing reads, while the tick, a lens and a new list of areas still do", () => {
    expect(figureClock.ms).toBe(FIGURE_MS);
    const before = figureClock.ms;
    const lens = 'picture:null';
    try {
      const period = 3 * FIGURE_MS;
      figureClock.ms = period;
      const f = newAreaFigures();
      expect(step(f, true, areas, lens, two, null, 0)).toBe(true);
      // A landing 1.45 s on (PR #10's CI landed a drag's seeks that far apart): it waits for the period, and is read at it.
      const first = frame(1800, 0);
      expect(figuresDue(f, false, areas, lens, first, 1450)).toBe(false);
      expect(figuresDue(f, false, areas, lens, first, period - 1)).toBe(false);
      expect(step(f, false, areas, lens, three, first, period)).toBe(true);
      expect([f.counts, f.readAt]).toEqual([[0, 3, 0], period]);
      // Held: no landing reads, however long after; the tick, a lens switch and a new list of areas read at once.
      figureClock.ms = Infinity;
      const second = frame(1700, 0);
      expect(figuresDue(f, false, areas, lens, second, period + 1e9)).toBe(false);
      expect(figuresDue(f, true, areas, lens, second, period + 1)).toBe(true);
      expect(figuresDue(f, false, areas, 'truth:null', second, period + 1)).toBe(true);
      expect(figuresDue(f, false, [...areas], lens, second, period + 1)).toBe(true);
    } finally {
      figureClock.ms = before;
    }
    // Put back: a landing a quiet FIGURE_MS after a reading reads at once again.
    const g = newAreaFigures();
    step(g, true, areas, lens, two, null, 0);
    expect(figuresDue(g, false, areas, lens, frame(1800, 0), FIGURE_MS)).toBe(true);
  });

  // The third cold visitor (Task 12e): under View as D39, paused, Highway corridor's figure went 0 → 1, label and row together.
  // The first frame drawn for View as holds no answer yet (the frame's fleet is the viewed drone alone, from its query), so it
  // read 0, and the answer that landed a few hundred ms later waited for the figures' tick.
  test("under View as the figures read none yet, never a 0, until the display frame holds the viewed drone's answer; the answer is read at the figure tick, or at once a quiet second after the switch (Task 12e; Task 12e+12f review I1)", () => {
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
    // The frame that holds the answer, 300 ms on: it waits for the figure tick, none yet standing until then.
    expect(stepAreaFigures(f, false, areas, 'view:7', null, 300, viewed.fleet, viewed.count, true)).toBe(false);
    expect([f.counts, f.version]).toEqual([[null, null, null], 2]);
    expect(stepAreaFigures(f, true, areas, 'view:7', null, 700, viewed.fleet, viewed.count, true)).toBe(true);
    expect([f.counts, f.ready, f.version, f.readAt]).toEqual([[0, 0, 1], true, 3, 700]);
    // With no tick, a frame a quiet second after the switch reads it all the same.
    const g = newAreaFigures();
    stepAreaFigures(g, false, areas, 'view:7', null, 0, empty.fleet, empty.count, false);
    expect(figuresDue(g, false, areas, 'view:7', null, FIGURE_MS - 1)).toBe(false);
    expect(stepAreaFigures(g, false, areas, 'view:7', null, FIGURE_MS, viewed.fleet, viewed.count, true)).toBe(true);
    expect(g.counts).toEqual([0, 0, 1]);
  });

  // The review of Tasks 12e and 12f (I1): under View as each seek frame drops the viewed drone's answer, so a drag's landings
  // changed every figure twice, none yet at the landing and the figure again when the answer landed, about 230 ms apart:
  // 70 changes over a 4 s drag, 14 per area, the Areas rows blinking with them.
  test("under View as none yet only at a switch: a frame of the same lens that cannot give the figures is not due and reads nothing, the figures last read standing, never zeros; the answer is read as a landing, at once a quiet second after the last reading, else at the figure tick (main §9 rule 7; Task 12e+12f review I1)", () => {
    const f = newAreaFigures();
    const empty = fleetOf([]);
    const inC = fleetOf([[700, 700]]);
    const inA = fleetOf([[500, 500]]);
    // View as D7, its figures read at the figure tick at 0 ms: D7 inside C.
    expect(stepAreaFigures(f, true, areas, 'view:7', null, 0, inC.fleet, inC.count, true)).toBe(true);
    expect([f.counts, f.version]).toEqual([[0, 0, 1], 1]);
    // A landing: the store drops the answer with the old tick, so the frame that shows it holds no fleet. Not due: nothing is
    // read, not as none yet nor as zeros, and the reading's time stands.
    const landed = frame(1800, 0);
    expect(figuresDue(f, false, areas, 'view:7', landed, 2 * FIGURE_MS, false)).toBe(false);
    expect(figuresDue(f, true, areas, 'view:7', landed, 2 * FIGURE_MS, false)).toBe(false);
    expect(stepAreaFigures(f, false, areas, 'view:7', landed, 2 * FIGURE_MS, empty.fleet, empty.count, false)).toBe(false);
    expect([f.counts, f.ready, f.version, f.readAt, f.landing]).toEqual([[0, 0, 1], true, 1, 0, null]);
    // Its answer, a quiet second after the last reading: read at once, as a landing is; the landing taken as read.
    expect(stepAreaFigures(f, false, areas, 'view:7', landed, 2 * FIGURE_MS + 200, inA.fleet, inA.count, true)).toBe(true);
    expect([f.counts, f.readAt, f.landing]).toEqual([[1, 0, 0], 2 * FIGURE_MS + 200, landed]);
    // A drag's next landing 400 ms on: its frame without the answer reads nothing; its answer, within the quiet second, waits
    // on every frame until the figure tick, which reads it.
    const next = frame(1700, 0);
    const t = 2 * FIGURE_MS + 600;
    expect(stepAreaFigures(f, false, areas, 'view:7', next, t, empty.fleet, empty.count, false)).toBe(false);
    expect(stepAreaFigures(f, false, areas, 'view:7', next, t + 200, inC.fleet, inC.count, true)).toBe(false);
    expect(stepAreaFigures(f, false, areas, 'view:7', next, 3 * FIGURE_MS + 199, inC.fleet, inC.count, true)).toBe(false);
    expect([f.counts, f.version]).toEqual([[1, 0, 0], 2]);
    expect(stepAreaFigures(f, true, areas, 'view:7', next, 3 * FIGURE_MS + 250, inC.fleet, inC.count, true)).toBe(true);
    expect([f.counts, f.version, f.readAt]).toEqual([[0, 0, 1], 3, 3 * FIGURE_MS + 250]);
    // A third landing, its frame without the answer a figure tick: it reads nothing, never zeros, yet the tick is the clock's,
    // so the answer, a quiet second after the last reading but not after that tick, waits for the next tick; with no tick, a
    // frame a quiet second after it reads it.
    const third = frame(1600, 0);
    expect(stepAreaFigures(f, true, areas, 'view:7', third, 4 * FIGURE_MS + 300, empty.fleet, empty.count, false)).toBe(false);
    expect([f.counts, f.ready, f.version, f.readAt, f.landing]).toEqual([[0, 0, 1], true, 3, 4 * FIGURE_MS + 300, next]);
    expect(stepAreaFigures(f, false, areas, 'view:7', third, 4 * FIGURE_MS + 500, inA.fleet, inA.count, true)).toBe(false);
    expect(figuresDue(f, false, areas, 'view:7', third, 5 * FIGURE_MS + 299, true)).toBe(false);
    expect(figuresDue(f, false, areas, 'view:7', third, 5 * FIGURE_MS + 300, true)).toBe(true);
    expect(stepAreaFigures(f, false, areas, 'view:7', third, 5 * FIGURE_MS + 300, inA.fleet, inA.count, true)).toBe(true);
    expect(f.counts).toEqual([1, 0, 0]);
    // A switch is the one place none yet is read: another viewed drone, at once, between ticks; then the Picture, at once.
    expect(stepAreaFigures(f, false, areas, 'view:8', third, 5 * FIGURE_MS + 400, empty.fleet, empty.count, false)).toBe(true);
    expect([f.lens, f.counts, f.ready]).toEqual(['view:8', [null, null, null], false]);
    expect(stepAreaFigures(f, false, areas, 'picture:null', null, 5 * FIGURE_MS + 500, two.fleet, two.count, true)).toBe(true);
    expect([f.lens, f.counts, f.ready]).toEqual(['picture:null', [2, 0, 1], true]);
  });

  // The review of Tasks 12e and 12f (m4, MU13): the label layer passed the readiness beside the fleet, and a call that took any
  // frame of the lens as ready survived every test, reading a landing's empty View-as frame as zeros.
  test("the owner's frame step reads the fleet and whether it can give the figures from the one display frame: under View as a landing's frame without the answer reads nothing, never zeros, at the figure tick too; in the Picture an empty fleet counts none inside (Task 12e+12f review m4)", () => {
    const f = newAreaFigures();
    const frameOf = (lens: 'picture' | 'view', fl: { fleet: Float32Array; count: number }) => ({ lens, fleet: fl.fleet, fleetCount: fl.count });
    expect(stepAreaFiguresFrom(f, true, areas, 'view:7', null, 0, frameOf('view', fleetOf([[700, 700]])))).toBe(true);
    expect(f.counts).toEqual([0, 0, 1]);
    // A landing: the store drops the answer with the old tick, so the frame's fleet is empty. At the figure tick: nothing read.
    expect(stepAreaFiguresFrom(f, true, areas, 'view:7', frame(1800, 0), 2 * FIGURE_MS, frameOf('view', fleetOf([])))).toBe(false);
    expect([f.counts, f.version]).toEqual([[0, 0, 1], 1]);
    // Its answer, at the next figure tick: read.
    expect(stepAreaFiguresFrom(f, true, areas, 'view:7', frame(1800, 0), 3 * FIGURE_MS, frameOf('view', fleetOf([[500, 500]])))).toBe(true);
    expect(f.counts).toEqual([1, 0, 0]);
    // The operator picture's empty fleet is the station's: no drone inside any area, read as such.
    expect(stepAreaFiguresFrom(f, true, areas, 'picture:null', null, 4 * FIGURE_MS, frameOf('picture', fleetOf([])))).toBe(true);
    expect(f.counts).toEqual([0, 0, 0]);
  });

  // Under View as the areas are the scenario's and the watch areas in the viewed drone's own copy of the intent (`stageAreas`):
  // with its answer dropped at a landing, its watch areas leave the list, and come back with the answer.
  test("under View as a new list of areas between readings keeps each area's figure as last read and gives a new area its own at once, none yet where the frame cannot give it; it is no reading, so the rest wait for the clock; in the operator's lenses a new list reads every figure at once (Task 12d fix I1; Task 12e+12f review I1)", () => {
    const f = newAreaFigures();
    const watch = square('W', 900, 900, 'applied');
    const withWatch = [...areas, watch];
    const inW = fleetOf([[900, 900]]);
    const empty = fleetOf([]);
    const inA = fleetOf([[500, 500]]);
    expect(stepAreaFigures(f, true, withWatch, 'view:7', null, 0, inW.fleet, inW.count, true)).toBe(true);
    expect(f.counts).toEqual([0, 0, 0, 1]);
    // A landing drops the answer and the drone's watch area with it: the list re-keyed at once, each area's figure kept.
    const landed = frame(1800, 0);
    expect(stepAreaFigures(f, false, areas, 'view:7', landed, 300, empty.fleet, empty.count, false)).toBe(true);
    expect([f.shown, f.counts, f.ready, f.readAt, f.landing]).toEqual([areas, [0, 0, 0], true, 0, null]);
    // The answer brings it back, a new copy of it: its figure as last read, as the others', until the clock reads them (the
    // final review's I-1).
    const back = [...areas, square('W', 900, 900, 'applied')];
    expect(stepAreaFigures(f, false, back, 'view:7', landed, 500, inA.fleet, inA.count, true)).toBe(true);
    expect([f.shown, f.counts, f.readAt]).toEqual([back, [0, 0, 0, 1], 0]);
    expect(stepAreaFigures(f, true, back, 'view:7', landed, 1000, inA.fleet, inA.count, true)).toBe(true);
    expect([f.counts, f.readAt, f.landing]).toEqual([[1, 0, 0, 0], 1000, landed]);
    // A new area while the frame cannot give it: none yet for it alone; the answer reads it as a landing would.
    const more = [...back, square('X', 300, 300, 'applied')];
    expect(stepAreaFigures(f, false, more, 'view:7', frame(1700, 0), 1200, empty.fleet, empty.count, false)).toBe(true);
    expect([f.counts, f.ready]).toEqual([[1, 0, 0, 0, null], false]);
    expect(figuresDue(f, false, more, 'view:7', null, 1999, true)).toBe(false);
    expect(stepAreaFigures(f, false, more, 'view:7', null, 2000, inA.fleet, inA.count, true)).toBe(true);
    expect([f.counts, f.ready]).toEqual([[1, 0, 0, 0, 0], true]);
    // In the operator's lenses a new list is the station's (an area applied or sent, or a seek across one): every figure read
    // at once, a reading that takes the landing shown as read (Task 12d fix I1), between ticks as at them.
    const g = newAreaFigures();
    stepAreaFigures(g, true, areas, 'picture:null', null, 0, inW.fleet, inW.count);
    const sent = [...areas, square('S', 500, 500, 'pending')];
    const seekLanded = frame(3100, 0);
    expect(stepAreaFigures(g, false, sent, 'picture:null', seekLanded, 300, inA.fleet, inA.count)).toBe(true);
    expect([g.counts, g.readAt, g.landing]).toEqual([[1, 0, 0, 1], 300, seekLanded]);
  });

  // The final review (I-1): kept from the last publication, a watch area the viewed drone holds was new again each time its
  // answer brought it back, since the landing's frame had published the list without it, so it was read from the answer at
  // once: 1 → 2 → 3 over two landings 455 ms apart, between figure ticks (in the browser, 12 changes 716–954 ms apart).
  test("under View as a watch area that leaves with the answer at a landing and comes back with it shows the figure last read until the clock reads it; a new area's figure, made at once, is kept the same way; a switch clears them, none yet, and an area new to the lens reads its own at once (main §9 rule 7; the final review's I-1)", () => {
    const f = newAreaFigures();
    const S = square('S', 500, 500);
    // The viewed drone's copy of the intent holds watch area W: a new object with each answer.
    const W = () => square('W', 900, 900, 'applied');
    const X = () => square('X', 300, 300, 'applied');
    /** `w` drones inside W and `x` inside X. */
    const inside = (w: number, x = 0) =>
      fleetOf([...Array.from({ length: w }, (_, k) => [900 + k, 900] as [number, number]), ...Array.from({ length: x }, (_, k) => [300 + k, 300] as [number, number])]);
    const empty = fleetOf([]);
    const at = (now: number, tick: boolean, shown: ShownArea[], fl: { fleet: Float32Array; count: number }, landing: Frame | null, lens = 'view:7') =>
      stepAreaFigures(f, tick, shown, lens, landing, now, fl.fleet, fl.count, fl.count > 0);
    // A figure tick at 0 ms reads W at 1.
    expect(at(0, true, [S, W()], inside(1), null)).toBe(true);
    expect(f.counts).toEqual([0, 1]);
    // A drag: each landing's frame drops the answer, W with it; the answer lands 60 ms on, W back, within the quiet second,
    // two drones inside it and then three.
    const watch: (number | null)[] = [];
    for (const [t, w] of [
      [455, 2],
      [910, 3],
    ]) {
      const landed = frame(1800 - t, 0);
      at(t, false, [S], empty, landed);
      expect(f.counts).toEqual([0]);
      at(t + 60, false, [S, W()], inside(w), landed);
      watch.push(f.counts[1]);
    }
    // W shows the figure last read, 1, at each return, never the answer's 2 and 3 off the clock; the reading's time stands.
    expect([watch, f.readAt]).toEqual([[1, 1], 0]);
    // The figure tick reads it.
    expect(at(FIGURE_MS, true, [S, W()], inside(3), frame(890, 0))).toBe(true);
    expect([f.counts, f.readAt]).toEqual([[0, 3], FIGURE_MS]);
    // A new area between readings, with the answer: its own figure at once, 1. A landing takes it and W away, and the answer
    // brings both back within the quiet second: each shows the figure it had, W as last read and X as made, never the
    // answer's 2 and 4; the figure tick reads them.
    at(FIGURE_MS + 100, false, [S, W(), X()], inside(3, 1), null);
    expect(f.counts).toEqual([0, 3, 1]);
    const next = frame(1000, 0);
    at(FIGURE_MS + 300, false, [S], empty, next);
    at(FIGURE_MS + 360, false, [S, W(), X()], inside(4, 2), next);
    expect([f.counts, f.readAt]).toEqual([[0, 3, 1], FIGURE_MS]);
    at(2 * FIGURE_MS, true, [S, W(), X()], inside(4, 2), next);
    expect(f.counts).toEqual([0, 4, 2]);
    // A switch to another drone clears them: none yet at once, its answer not in; it brings W, new to this lens, which reads
    // the new drone's own figure at once, never the last one's 4; the rest stay none yet until the clock reads them.
    at(2 * FIGURE_MS + 100, false, [S], empty, next, 'view:8');
    expect([f.lens, f.counts, f.ready]).toEqual(['view:8', [null], false]);
    at(2 * FIGURE_MS + 400, false, [S, W()], inside(1), next, 'view:8');
    expect([f.counts, f.ready]).toEqual([[null, 1], false]);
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
