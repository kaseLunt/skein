import type { FrameCache } from '../scene/frameCache';
import type { SkeinState } from '../state/store';
import type { Frame } from '../transport/frame';
import type { ShownArea } from './intent';
import { FIGURE_MS } from './rates';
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
   * The drones inside each of `shown`, in its order, from the display frame's fleet (`dronesInside`); null each while the frame
   * cannot give them (`figuresReady`): none yet, which the label and the row show as no figure, never a 0 (Task 12e).
   */
  counts: readonly (number | null)[];
  /** Whether `counts` were read from a frame that holds them (`figuresReady`). */
  ready: boolean;
  /** The lens and viewed drone the display frame was drawn for when they were read (`lens:viewDrone`), as the list keys rows. */
  lens: string;
  /** The frame of the latest landing they were read at (`landingShown`), so each landing reads them once. */
  landing: Frame | null;
  /**
   * When they were last read (`performance.now()`, ms), whatever made the reading due: a landing reads them at once only a
   * quiet `FIGURE_MS` after it (Task 12f).
   */
  readAt: number;
  /** Counts each reading that changed what they show: a reader follows the version, never the frame. */
  version: number;
}

export function newAreaFigures(): AreaFigures {
  return { shown: [], counts: [], ready: true, lens: '', landing: null, readAt: -Infinity, version: 0 };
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
 * Whether figures `f` are read again at `now` (ms): at the figure tick (`tick`, the label layer's `FIGURE_MS` refresh: once a
 * second at most, D4, main §9 rule 7), and at once for a new list of areas, the first frame drawn for another lens or viewed
 * drone, and the first that can give them (`ready`, `figuresReady`) or no longer can. The first frame that shows a landing
 * reads them at once only when they were last read `FIGURE_MS` or more before (`readAt`); else the figure tick reads it,
 * which the layer owes itself (`labelFrameDue`): a slider drag lands its seeks, and its figures still change at most once a
 * second (Task 12f). Pure.
 */
export function figuresDue(f: AreaFigures, tick: boolean, shown: readonly ShownArea[], lens: string, landing: Frame | null, now: number, ready = true): boolean {
  return tick || shown !== f.shown || lens !== f.lens || ready !== f.ready || (landing !== null && landing !== f.landing && now - f.readAt >= FIGURE_MS);
}

/**
 * One frame of the owner, drawn at `now` (ms): figures `f` read again when due (`figuresDue`) from fleet entries `fleet` of
 * the display frame, for areas `shown` and the lens `lens` it was drawn for; none yet (null each) while the frame cannot give
 * them (`ready`, `figuresReady`). Whether what they show changed, which counts a new version: a reading that finds the same
 * figures for the same areas and lens tells no reader, though it counts as a reading (`readAt`). Allocates only when due.
 */
export function stepAreaFigures(f: AreaFigures, tick: boolean, shown: readonly ShownArea[], lens: string, landing: Frame | null, now: number, fleet: Float32Array, count: number, ready = true): boolean {
  if (!figuresDue(f, tick, shown, lens, landing, now, ready)) return false;
  if (landing !== null) f.landing = landing;
  f.readAt = now;
  const counts = ready ? insideCounts(shown, fleet, count) : shown.map(() => null);
  const changed = shown !== f.shown || lens !== f.lens || ready !== f.ready || counts.length !== f.counts.length || counts.some((n, k) => n !== f.counts[k]);
  if (!changed) return false;
  f.shown = shown;
  f.lens = lens;
  f.ready = ready;
  f.counts = counts;
  f.version++;
  return true;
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
