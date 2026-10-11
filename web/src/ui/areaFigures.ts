import type { FrameCache } from '../scene/frameCache';
import type { SkeinState } from '../state/store';
import type { Frame } from '../transport/frame';
import { figureClock } from './figureClock';
import type { ShownArea } from './intent';
import { dronesInside } from './reasonText';

/*
 * The drones inside each area drawn: one figure for the map's area label and the Areas list's row, read by one owner on one
 * clock (OD43; Task 12d fix I1). The label layer's frame step reads them (`stepAreaFigures`) on every canvas frame, whether or
 * not a label stands, the list open or closed, on the map or in 3D; the label shows what was published, and so does the
 * list, its `n inside` and its status, re-read at once on a new version. Published from a canvas frame, the list commits in
 * the microtask after it, before that frame is painted: the label and its row change on the same painted frame.
 */

/** The figures as read: what the label layer and the Areas list show. */
export interface AreaFigures {
  /** The areas drawn when they were read, as the stage published them (`areaLabels.shown`, `stageAreas`' order). */
  shown: readonly ShownArea[];
  /**
   * The drones inside each of `shown`, in its order, from the display frame's fleet (`dronesInside`); null for none yet, which
   * the label and the row show as no figure, never a 0 (Task 12e): each, at a switch to a frame that cannot give them
   * (`figuresReady`), and a new area's while it cannot (Task 12e+12f review I1).
   */
  counts: readonly (number | null)[];
  /** Whether every one of `counts` holds a figure (none is none yet): if not, the answer that gives them is read as a landing. */
  ready: boolean;
  /** The lens and viewed drone the display frame was drawn for when they were read (`lens:viewDrone`), as the list keys rows. */
  lens: string;
  /** The frame of the latest landing they were read at (`landingShown`), so each landing reads them once. */
  landing: Frame | null;
  /**
   * When they were last read (`performance.now()`, ms), whatever made the reading due (a new list of areas reads none), or a
   * figure tick found a frame that could not give them: a landing, or an answer after none yet, reads them at once only a quiet
   * `FIGURE_MS` after it (Task 12f; Task 12e+12f review I1).
   */
  readAt: number;
  /** Counts each reading that changed what they show: a reader follows the version, never the frame. */
  version: number;
  /**
   * Each area's figure as of the last reading in this lens, by `areaKey`, apart from what is published, with a new area's
   * figure made since (`keptCounts`): an area that leaves the list between readings and comes back shows the figure last read,
   * not one read off the clock (the final review's I-1). Replaced at each reading, so a switch clears it; no reader shows it.
   */
  kept: Map<string, number | null>;
}

export function newAreaFigures(): AreaFigures {
  return { shown: [], counts: [], ready: true, lens: '', landing: null, readAt: -Infinity, version: 0, kept: new Map() };
}

/** The figures the label layer published last: replaced field by field, never a new object (`areaLabels`' pattern). */
export const areaFigures: AreaFigures = newAreaFigures();

/**
 * Whether display frame `c` shows what the store shows now: filled for its lens and the drone it views (M3), from its latest
 * frame. Once it does after a seek or a jump lands, the lists read their rows again at once, so they show the tick the map
 * shows rather than the last read's for up to a second (the final review's m-2). Pure.
 */
export function frameShows(c: Pick<FrameCache, 'lens' | 'viewDrone' | 'tick'>, s: Pick<SkeinState, 'lens' | 'viewDrone' | 'curr'>): boolean {
  return c.lens === s.lens && c.viewDrone === s.viewDrone && s.curr !== null && c.tick === s.curr.tick;
}

/**
 * The frame a start or a seek landed on, once display frame `c` shows it (`frameShows`): the store's latest frame when it
 * stepped no tick and is no preview (the frame `receiveFrame` counts as a landing), else null. Pure.
 */
export function landingShown(c: Pick<FrameCache, 'lens' | 'viewDrone' | 'tick'>, s: Pick<SkeinState, 'lens' | 'viewDrone' | 'curr'>): Frame | null {
  const f = s.curr;
  return f !== null && f.stats.ticksStepped === 0 && !f.stats.preview && frameShows(c, s) ? f : null;
}

/**
 * Whether display frame `c` can give the area figures (Task 12e), and the lists their rows (`frameGivesRows`, Task 12f):
 * outside View as always, the station's fleet picture, empty or not; under View as once it holds the viewed drone's answer,
 * since its fleet is that drone alone, from its query (`advanceView`), and empty until the answer lands, after a switch or a
 * landing alike: an empty fleet there means none yet, not no drone inside. Pure.
 */
export function figuresReady(c: Pick<FrameCache, 'lens' | 'fleetCount'>): boolean {
  return c.lens !== 'view' || c.fleetCount > 0;
}

/** The drones inside each of `shown`, in its order: fleet entries `fleet`, `count` of them (`dronesInside`). Pure. */
export function insideCounts(shown: readonly ShownArea[], fleet: Float32Array, count: number): number[] {
  return shown.map((a) => dronesInside(a.area.polygon, fleet, count));
}

/**
 * Whether the clock reads figures `f` again at `now` (ms), within one lens and from a frame that can give them: at the figure
 * tick (`tick`, the label layer's `FIGURE_MS` refresh: once a second at most, D4, main §9 rule 7), and at once for the first
 * frame that shows a landing, or an answer after none yet, only when they were last read `FIGURE_MS` or more before (`readAt`);
 * else the figure tick reads it, which the layer owes itself (`labelFrameDue`): a slider drag lands its seeks, and its figures
 * still change at most once a second (Task 12f), under View as too, where the answer lands after the landing (Task 12e+12f
 * review I1). The quiet period is the figure clock's (`figureClock.ms`, `FIGURE_MS` unless a browser test changes it), so the
 * rule holds whatever its period, and once they are read a held clock (`Infinity`) reads no landing. Pure but for that hook.
 */
function readDue(f: AreaFigures, tick: boolean, landing: Frame | null, now: number): boolean {
  return tick || (((landing !== null && landing !== f.landing) || !f.ready) && now - f.readAt >= figureClock.ms);
}

/** What makes an area the same one in another list: its name, priority and outline (`Areas`' signature, less its state). */
const areaKey = ({ area }: ShownArea): string => `${area.name}|${area.priority}|${area.polygon.map((p) => `${p.e},${p.n}`).join(' ')}`;

/**
 * The figures for a new list of areas `shown` between readings: each area's as last read, or made, in `f`'s lens (`kept`), in
 * the list published or not, so one that left with the answer and came back keeps its figure (the final review's I-1); a new
 * area's from fleet entries `fleet` (`count` of them), or none yet with no fleet that can give it (null). Pure.
 */
function keptCounts(f: AreaFigures, shown: readonly ShownArea[], fleet: Float32Array | null, count: number): (number | null)[] {
  return shown.map((a) => {
    const kept = f.kept.get(areaKey(a));
    return kept !== undefined ? kept : fleet === null ? null : dronesInside(a.area.polygon, fleet, count);
  });
}

/**
 * Whether figures `f` are due at `now` (ms): the first frame drawn for another lens or viewed drone (a switch: read at once,
 * none yet if the frame cannot give them, `ready`, `figuresReady`); a new list of areas (under View as each area's figure
 * kept, a new one's made); and what the clock reads (`readDue`). Within one lens a frame that cannot give them (a landing's View-as frame, the
 * viewed drone's answer dropped with the old tick) is due for nothing else: the figures last read stand, never none yet nor
 * zeros, and the answer, once it lands, is read as a landing is (Task 12e+12f review I1). Pure.
 */
export function figuresDue(f: AreaFigures, tick: boolean, shown: readonly ShownArea[], lens: string, landing: Frame | null, now: number, ready = true): boolean {
  return lens !== f.lens || shown !== f.shown || (ready && readDue(f, tick, landing, now));
}

/**
 * One frame of the owner, drawn at `now` (ms), for areas `shown` and the lens `lens` the display frame was drawn for, from its
 * fleet entries `fleet`: figures `f` read again at a switch or when the clock reads them (`figuresDue`), none yet (null each)
 * at a switch to a frame that cannot give them (`ready`, `figuresReady`). A new list of areas: in the operator's lenses the
 * station's (an area applied or sent, or a seek across one), every figure read at once (Task 12d fix I1); under View as the
 * viewed drone's own copy of the intent, whose watch areas leave with its answer at a landing and come back with it, so
 * between readings each area's figure is kept as last read, whether or not the list published since held it, and a new one's
 * made (`keptCounts`, `kept`), which is no reading, the rest waiting for the clock (Task 12e+12f review I1; the final review's
 * I-1). Whether what they show changed, which counts a new version: a reading that finds the same figures for the same areas
 * and lens tells no reader, though it counts as a reading (`readAt`). Allocates only when due.
 */
export function stepAreaFigures(f: AreaFigures, tick: boolean, shown: readonly ShownArea[], lens: string, landing: Frame | null, now: number, fleet: Float32Array, count: number, ready = true): boolean {
  // A figure tick within the lens on a frame that cannot give them reads nothing, yet it is the clock's (`readAt`): the answer
  // that lands after it waits for the next, so every reading falls on a tick and no two come under a second apart.
  if (tick && !ready && lens === f.lens) f.readAt = now;
  if (!figuresDue(f, tick, shown, lens, landing, now, ready)) return false;
  let counts: (number | null)[];
  if (lens !== f.lens || (ready && (readDue(f, tick, landing, now) || !lens.startsWith('view:')))) {
    if (landing !== null) f.landing = landing;
    f.readAt = now;
    counts = ready ? insideCounts(shown, fleet, count) : shown.map(() => null);
    f.kept = new Map(shown.map((a, k) => [areaKey(a), counts[k]]));
  } else {
    counts = keptCounts(f, shown, ready ? fleet : null, count);
    // A new area's figure made now is kept as one read: should it leave and come back before the clock reads, it keeps it.
    for (const [k, a] of shown.entries()) f.kept.set(areaKey(a), counts[k]);
  }
  const changed = shown !== f.shown || lens !== f.lens || counts.length !== f.counts.length || counts.some((n, k) => n !== f.counts[k]);
  if (!changed) return false;
  f.shown = shown;
  f.lens = lens;
  f.ready = counts.every((n) => n !== null);
  f.counts = counts;
  f.version++;
  return true;
}

/**
 * One frame of the owner over display frame `c` (`stepAreaFigures`): its fleet, and whether it can give the figures
 * (`figuresReady`), read together from the one frame, so no caller can pass the one without the other (Task 12e+12f review
 * m4: with every frame of the lens taken as ready whatever it holds, the review's MU13, a figure tick on a landing's empty
 * View-as frame reads zeros).
 */
export function stepAreaFiguresFrom(f: AreaFigures, tick: boolean, shown: readonly ShownArea[], lens: string, landing: Frame | null, now: number, c: Pick<FrameCache, 'lens' | 'fleetCount'> & { fleet: Float32Array }): boolean {
  return stepAreaFigures(f, tick, shown, lens, landing, now, c.fleet, c.fleetCount, figuresReady(c));
}

const listeners = new Set<() => void>();

/** Follow the published figures' versions (`useSyncExternalStore`'s subscribe): the function returned stops it. */
export function subscribeAreaFigures(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The published figures' version (`useSyncExternalStore`'s snapshot). */
export const areaFiguresVersion = (): number => areaFigures.version;

/** Tell every follower the published figures have a new version. */
export function publishAreaFigures(): void {
  for (const listener of listeners) listener();
}
