import { addAfterEffect, addEffect } from '@react-three/fiber';
import { flight, flyTo, flying, view } from '../scene/CameraRig';
import { RING_BUILD, contextLoad } from '../scene/contextRing';
import { render } from '../scene/demand';
import { FLY_MS } from '../scene/flight';
import { MARK, marks } from '../scene/marks';
import { sceneStats } from '../scene/sceneStats';
import { startFlags } from '../startParams';
import { type SkeinState, timelineTick, useStore } from '../state/store';
import { type Frame, LINK, alphaAt } from '../transport/frame';
import { clampTick } from '../transport/ticks';
import type { WorkerMemory } from '../transport/types';
import { labelCost } from '../ui/LabelLayer';
import { stageBounds } from '../ui/layout';
import { FIGURE_MS } from '../ui/rates';
import { nextEvent } from '../ui/timelineMath';
import { panelRun } from '../ui/useSampled';
import { environment } from './environment';
import {
  type CoverEnd,
  DROPPED_RATIO,
  LONG_FRAME_MS,
  NETWORK_REST_MS,
  PACE_MIN_INTERVALS,
  PACE_MIN_SPAN_MS,
  type ReachSample,
  STALLED_MS,
  THROTTLE_RATIO,
  type Summary,
  VIEW_TICK,
  coverWait,
  droppedFrames,
  fromCache,
  interactiveIfObserved,
  latencies,
  layoutShiftIfObserved,
  lookAheadPace,
  networkRested,
  pageFetches,
  playbackTick,
  probeOptions,
  ringLoad,
  ringPending,
  summarize,
  throttling,
  transferred,
} from './measure';
import { early, hiddenMs, loafWindow } from './observe';

/*
 * The §8.2 probe (spec §8.2), run in the page so it runs the same on any machine: open the app with
 * `?probe=1` and it measures itself, then shows the result as JSON to copy. The desktop runs it
 * through Playwright (`web/e2e/perf.spec.ts`); the laptop and the phone run it from a LAN preview
 * (the plan's owner checklist). It drives the app as a visitor would, with events dispatched in the
 * page: Valley Watch, seed 1, the default map, and for 16× playback the Tracks list open with a held
 * track's card (design §7's frame row), in Relief and then in Imagery. `?probe=light` measures
 * loading (the cold load's bytes among it), playback in both basemaps, the look-ahead's cover from load
 * and the worker's snapshots only: the phone's run (reported, never gated), and the desktop's in a
 * browser whose frames are not held to the display's refresh. Its one seek stays within the
 * look-ahead's reach, so its cover from load is the look-ahead's own. `?coverWait=<s>` bounds each wait
 * for the look-ahead (5–180 s; 180 by default). On a terrain without imagery the Imagery figures are
 * null, with the store's own words for why (`imageryAbsent`). `?at=<s>` (U14) moves the 16× playback to
 * that second (`playbackTick`), so a scenario's own scene is measured: Cut Off at the cut (M2a Task 14).
 */

export const PROBE_VERSION = 'm2a-2';
/** The commit the app was built from (`vite.config.ts`), in every result (P21). */
export const BUILD_COMMIT = __BUILD_COMMIT__;
/** Playback and the 1× run each last this long, ms. */
const PLAY_MS = 10_000;
/** The page's frame interval at rest is measured over this long, ms. */
const IDLE_MS = 2000;
/** How long an interaction may take to show before the probe gives up on it, ms. */
const GIVE_UP_MS = 10_000;
/** Time to interactive's quiet window, ms: 5 s without a long task. */
const QUIET_MS = 5000;
/**
 * How long after the first frame the probe watches for time to interactive, ms: with no 5 s free of
 * long tasks by then, it reports none (null), far past the 3 s budget.
 */
const LOAD_WAIT_MS = 20_000;
/** The light probe waits at most this long for the look-ahead to pass the full view's tick before seeking there, ms. */
const REACH_WAIT_MS = 30_000;
/** How often the probe reads the worker's reach, ms. */
const REACH_EVERY_MS = 250;
/**
 * Room for every label update of a 10 s run, timed while the probe plays at 16×: up to 6,500 a
 * second (a run not held to the display made about 2,900 a second on the desktop).
 */
const LABEL_TIMES = 65_536;
/** Where the load window's seek, and the first seek once the run is covered, go: this share of the run. */
const FAR = 0.91;
/** Scrub targets, 50 to 99 ticks past a snapshot interval, as in M1c's probe. */
const SCRUB_TARGETS = [1050, 2199, 1777, 2950, 1399];
/**
 * The canvas rests once it has drawn nothing for this long, ms, 1,100: past the labels' text tick (`FIGURE_MS`) and the
 * frames they owe (a furniture read, then a figure refresh, both within it), as the browser tests' `framesSettled` waits.
 */
const STILL_MS = FIGURE_MS + 100;
/** A drone flown to stands at least this far from the view's center before the fly, px: the move is seen. */
const OFF_CENTER_PX = 100;
/** How long the probe waits for the network to rest after the load watch, at most, ms. */
const COLD_LOAD_WAIT_MS = 30_000;
/** How long the first switch to Imagery may take to draw its drape before the probe gives up on it, ms: four tiles fetched and decoded. */
const IMAGERY_WAIT_MS = 60_000;
/** How long the probe waits for the Tracks list to show a held track at the playback's tick, ms. */
const ROW_WAIT_MS = 5000;

/** What each figure means, in the result itself, so a result read alone reads right (P10). */
const DEFINITIONS = {
  firstFramePaintMs: 'navigation start to the first paint after the first engine frame arrived, ms',
  timeToInteractiveMs:
    'after Lighthouse: from the first frame on, the end of the last long task before 5 s without one, ms from navigation start; null with no such 5 s within 20 s, or where the browser reports no long tasks (environment.entryTypes)',
  cumulativeLayoutShift: "Core Web Vitals' largest session window of layout shifts; null where the browser reports no layout shifts",
  contextRing:
    'the context ring (design §4.4) arriving after the first frame, set beside time to interactive: arrivedMs, when its build began, ms from navigation start; buildMs, its mesh, normals and material built on the main thread (the performance measure skein-ring-build); taskMs, the long task that held the build, with what else ran in it (the boundary on the ring, the zoom limits), null when that task stayed under 50 ms; laterTasksMs, the long tasks that began within 1 s after it (the first frame that draws the ring compiles its shader and uploads its buffers); interactiveAfter, whether time to interactive fell at or after its arrival, so that a long task from the ring on set it. Read after the load watch and the cold load’s rest (transferredBytes), which waits for the ring’s load to settle: null when no ring had arrived by then (a terrain without one); the task figures empty where the browser reports no long tasks (longTasksObserved)',
  stateToScreen:
    'from when the worker had a tick’s state (FrameStats.at) to the first paint after its frame arrived (firstPaint: the first paint that draws toward it; what appears, a symbol or a link, shows there, but motion has moved only one display frame’s share of the tick), and to the first paint that shows it whole (wholePaint: once alphaAt(now, prevAt, currAt) reaches 1 at the start of an animation frame, or the next frame arrives), ms; a negative sample fails the probe. The canvas renders on demand and stops once the view reads the newest frame whole, a few microseconds after the probe reads it: at a pause, a last frame whole in that gap is never drawn again, so its sample is dropped, not counted late (at most one a pause, negligible)',
  transferredBytes: `the default cold load (design §7: at most 5 MB; E15): every resource the page and the worker fetched (the worker's own resource timing, through the resources query: the WASM, the scenario, the tile and the roads load there) until the network rested, before the probe acted: the context ring's load settled (ring: the loader's own state, so a ring still downloading holds the wait; landed, until it is built; none, a terrain without one), then ${NETWORK_REST_MS / 1000} s in which neither side started a resource. Bytes are transfer sizes, the total and by kind (document: the page itself, its navigation entry; script: JS and CSS; wasm; tile: heights, header, roads and the ring; font; scenario; other: in a headed browser, its own request for /favicon.ico, a 404 of about 300 B, the page naming no icon, which headless Chromium never makes), a kind only where present; imagery apart (none at load: the drape is fetched on the first switch). The probe runs from a cold cache (perf.spec.ts opens a fresh page): fromCache counts the resources that came from the cache instead (a transfer of 0 for a body with bytes), and any at all makes this a warm visit, not the cold load (probe-table.mjs says so). leftOut names what was left out: the probe's own chunk, which a visit without ?probe never fetches. resources counts each side's entries; lastStartMs, when the last of them began, ms from navigation start; rested false when the network had not rested within ${COLD_LOAD_WAIT_MS / 1000} s`,
  card: "what 16× playback ran with (design §7's frame row), from tick 3000 or the URL's ?at= second (U14; playback.fromTick): the Tracks list open and its first held track selected by a click on its row (that row's data-sel; the first track row where none was held), its card open, trails on by default; null where the list showed no track",
  target: "the tick 16× playback was asked to start from (playback.target): 3000, or the URL's ?at= second (U14); playback.fromTick is the tick it started from, the light probe holding it within the look-ahead's reach",
  restAfterStartSeek: "with ?at= only: how long the probe waited, before it measured the page at rest, for the seek the app sends at load to land and the canvas to rest, paused (waitedMs), and the tick it rested on; null without ?at=, where the probe measures the rest at once as before",
  frames: 'the intervals between animation frames during 16× playback, ms: under vsync they cannot fall below the display refresh',
  longAnimationFrames: `the long animation frames (the browser's Long Animation Frames API) that began during 16× playback: over, how many lasted over ${LONG_FRAME_MS} ms (design §7: none), and worstMs, the longest; null where the browser reports none (environment.entryTypes)`,
  panelUpdateMs:
    "each rate-limited panel update during 16× playback (useSampled: the lists, the cards, the strip's figures, the timeline's), ms: the read that found its new value, then React's render that shows it through its commit, the wait between them (React's scheduled render behind a canvas frame or the worker's frames) left out, and the browser's style and layout after the commit too (they show in the frame intervals and the long animation frames); panelUpdates counts them all (design §7: p95 at most 2 ms)",
  drapedFrames: 'the canvas frames of the run drawn with the Imagery drape: none in playback, every one in playbackImagery (else the probe fails)',
  playbackImagery: "the same 16× playback from the same tick with the same card open, in Imagery once its drape has landed (basemap; drapedFrames); null where the drape never landed, imageryAbsent saying why",
  imageryAbsent: "why the Imagery figures (playbackImagery, interaction.basemapFirst, interaction.basemapSwitch) are null: the store's own notice when the drape did not land (a terrain without imagery, a failed load), or the probe's wait given up; null when it landed",
  basemapFirst: `the first switch to Imagery, which fetches and decodes the drape (design §4.4): from setBasemap('imagery') to the paint after the first canvas frame that draws it, ms, reported apart from the switches; null with imageryAbsent where it never landed (the probe waits ${IMAGERY_WAIT_MS / 1000} s at most)`,
  basemapSwitch: 'full probe, five times once the drape is in, paused, the card open, each from rest: from setBasemap to the paint after the next canvas frame that draws the basemap asked for, ms; Relief and Imagery in turn, ending on Relief',
  droppedFrames: `the share of 16× playback's frame intervals above ${DROPPED_RATIO} × the interval at rest (throttle.idleFrameMs: the page's animation frames paused and still, where the canvas, rendering on demand, draws nothing, so the display's refresh under vsync): the frame verdict of a run held to the display refresh, and meaningless in one that is not (heldToDisplay: false, set by the runner)`,
  frameWorkMs:
    "the main thread's work in each animation frame during 16× playback, ms: from the start of the canvas's animation-frame callback to the end of its frame (every useFrame callback and the render call)",
  labelUpdateMs: `the label layer's update in each frame of 16× playback, ms: up to ${LABEL_TIMES} updates timed (n), and labelUpdates counts them all`,
  seeks:
    'from the seek to the paint after its first frame (previewMs: its preview, or its landing where a snapshot is the target) and to the paint after its landing frame (ms); simulated: the target lay within the ticks simulated when it was sent (the look-ahead’s reach), the only seeks spec §8.2 judges',
  loadSeek: `one seek to ${FAR} × the run once the load watch (5 s after the first frame on a page without long tasks, later on one with some) and the cold load's rest (transferredBytes, about ${NETWORK_REST_MS / 1000} s more) end, playing, before the look-ahead has covered the run: about ${NETWORK_REST_MS / 1000} s later after the first frame than in M1.5c's results, which had no cold load to wait for (sentAfterFirstFrameMs says when)`,
  runSimulated:
    'full probe: from the first frame (runSimulatedFromLoad) and from the last command’s input, which discards what the look-ahead simulated (runSimulatedAfterInput), until the run was simulated to its end, THE PROBE’S SEEKS INCLUDED: the load seek and the seek after the input step playback’s engine far ahead while the look-ahead waits, so these are not the look-ahead’s cover (see pace)',
  coverFromLoad:
    'light probe, MEASURED: from the first frame until the look-ahead had simulated the run to its end, with no seek past its reach (the probe waits for the reach, 30 s at most, and seeks within it); playback’s own ticks count',
  ended: `why each wait for the run's end ended: covered; input (not before the probe's first input); wait (past the wait, 3 min or ?coverWait); or stalled (the reach did not move for ${STALLED_MS / 1000} s: the look-ahead off, or failed)`,
  pace: `the look-ahead's own ticks per second, from the worker's reach read every ${REACH_EVERY_MS} ms, over only the intervals with no seek on its way, no input pending, and the look-ahead ahead of the horizon and short of the run's end at both ends: fromLoad from the first frame until the load seek is sent (full) or the run is covered (light); afterInput from the landing of the seek after the input until the run is covered. coverEstimateMs is ESTIMATED, not measured: the ticks left at the window's first reading (the end less fromTick, the reach then) at that pace. Null, with the reason, under ${PACE_MIN_INTERVALS} such intervals or ${PACE_MIN_SPAN_MS} ms of them`,
  throttle: `throttled only when the page was hidden while it was measured, or its frame interval at rest afterwards exceeded ${THROTTLE_RATIO} × its interval at rest before: a slow run is a result, not a throttle`,
  interaction: "full probe: select, lens, scrub and command, then M1.5b's (listHover, cardOpen, jump, fly), begin from the view 16× playback and the basemap switches leave: the Tracks list open, a held track's card, the camera where its row's click flew it (playback.card), Relief. M1.5c's began at the fit with a custodian drone selected, so these figures are not comparable with M1.5c's; the basemap's two (basemapFirst, basemapSwitch) are new",
  listHover: 'full probe, five times, paused, the Tracks list open: from a pointer moving onto a list row to the paint after the canvas frame that draws its ring on the map, ms',
  cardOpen: "full probe, five times, nothing selected before: from a click on a list row to the paint after its card shows (the panel's data-selected), ms",
  jump: "full probe, five times from the full view's tick, the run simulated to its end: from `]` to the paint after the jump's notice shows (visible) and to the paint after the frame of the event's tick (landed), ms; jumps: each one's ticks, simulated when the target lay within the look-ahead's reach",
  fly: `full probe, five times, each from the fit with a drone's card open: from F, which centers the selection, to the paint after the first canvas frame that moved the camera (visible) and to the paint after the fly's last frame (ended; the move lasts ${FLY_MS} ms, design §4.12), ms`,
};

const store = () => useStore.getState();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** The next paint after now: the first task after the next animation frame. */
const painted = () => new Promise<number>((resolve) => requestAnimationFrame(() => setTimeout(() => resolve(performance.now()))));
/** From an animation-frame callback, the paint that follows it: the first task after the frame, on the clock the worker shares. */
const paintAfterThisFrame = () => new Promise<number>((resolve) => setTimeout(() => resolve(epochNow())));
const epochNow = () => performance.timeOrigin + performance.now();

async function memory(): Promise<WorkerMemory> {
  return store().transport!.query('memory', 0);
}

async function until(ok: () => boolean, ms = 30_000): Promise<void> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) throw new Error('timed out');
    await sleep(50);
  }
}

/**
 * The median interval between animation frames over `ms`, with the simulation paused: the page's own animation frames,
 * not the canvas's. The canvas renders on demand (Task 8b), so paused and still it draws nothing: under vsync this is the
 * display's refresh even where a frame of the scene would take longer, and with the frame-rate limit off, the browser's
 * idle beat rather than the scene's frame cost. The pause's own few frames (the last span, the labels' owed read) fall
 * outside the median.
 */
async function idleFrameMs(ms = IDLE_MS): Promise<number> {
  store().pause();
  const deltas = await frameIntervals(ms);
  return summarize(deltas).p50 ?? 0;
}

function frameIntervals(ms: number): Promise<number[]> {
  return new Promise((resolve) => {
    const deltas: number[] = [];
    let last = performance.now();
    const end = last + ms;
    const frame = (now: number) => {
      deltas.push(now - last);
      last = now;
      if (now < end) requestAnimationFrame(frame);
      else resolve(deltas);
    };
    requestAnimationFrame(frame);
  });
}

/** Whether a seek is on its way (the store has its target) or an input pending: either moves the reach, not the look-ahead. */
const busyOf = (s: SkeinState) => s.seekTo !== null || s.pending.length > 0;

/**
 * The worker's reach, read every `REACH_EVERY_MS` from the probe's start to its end, with whether a
 * seek or an input was on its way (`ReachSample`), and when each input was sent: the look-ahead's
 * cover and its pace come from these.
 */
function sampleReach() {
  const samples: ReachSample[] = [];
  const inputs: number[] = [];
  let disturbances = 0;
  const off = useStore.subscribe((s, p) => {
    if (busyOf(s) !== busyOf(p)) disturbances++;
    if (s.pending.length > p.pending.length) inputs.push(performance.now());
  });
  let stopped = false;
  void (async () => {
    while (!stopped) {
      const before = disturbances;
      const busy = busyOf(store());
      try {
        const m = await memory();
        // Anything that began or ended while the question was out marks the reading.
        samples.push({ at: performance.now(), reach: m.reach, horizon: m.horizon, disturbances: before, busy: busy || disturbances !== before || busyOf(store()) });
      } catch {
        return;
      }
      await sleep(REACH_EVERY_MS);
    }
  })();
  return {
    samples,
    inputs,
    stop: () => {
      stopped = true;
      off();
    },
  };
}
type Reach = ReturnType<typeof sampleReach>;

/** The samples read from `from` to `to`, ms on the page's clock: a window of the look-ahead's pace. */
const between = (r: Reach, from: number, to: number) => r.samples.filter((s) => s.at >= from && s.at <= to);

/** Wait, from now, until the run is covered, `deadline` passes or the reach stalls (`coverWait`). */
async function waitForCover(r: Reach, since: number, deadline: number): Promise<{ at: number | null; ended: CoverEnd }> {
  const end = store().session!.durationTicks;
  for (;;) {
    const state = coverWait(r.samples, end, since, performance.now(), deadline);
    if (state) return state;
    await sleep(100);
  }
}

/** Wait until the reach is at least `tick`, `deadline` passes or the reach stalls; the reach then. */
async function reachAtLeast(r: Reach, tick: number, deadline: number): Promise<number> {
  const since = performance.now();
  while (coverWait(r.samples, tick, since, performance.now(), deadline) === null) await sleep(100);
  return (await memory()).reach;
}

/**
 * Pause at `tick` and select a custodian: the full view the frame and cost figures are taken with
 * (a scenario without custody has none to select).
 */
async function fullView(tick: number): Promise<void> {
  const s = store();
  s.pause();
  await s.seek(tick);
  const links = store().curr!.links;
  if (links.length > 0) store().select({ kind: 'drone', id: links[LINK.drone] });
  await sleep(500);
}

/**
 * Engine state to screen at 1× (spec §8.2): for each tick's frame, from when the worker had the state
 * to the first paint after the frame arrived and to the first paint that shows it whole. The first
 * draws toward the frame: what appears, a symbol or a link, shows there, but motion has moved only
 * the share of a tick one display frame is (about 3 % at 359 Hz, 17 % at 60 Hz, at 1×), often under
 * a pixel: for motion it is when the change starts, not when it can be seen. Whole is the view's own
 * rule (P22): at the start of an animation frame, the one the view draws in, `alphaAt(now, prevAt,
 * currAt)` has reached 1 with the frame still the latest, or a newer frame has arrived and the view
 * starts from it. Read just before the view reads it, `now` is at most a few microseconds earlier
 * than the view's, so a frame the view reaches in that gap counts one animation frame late, never
 * early.
 */
async function stateToScreen() {
  const first: number[] = [];
  const whole: number[] = [];
  const pending: Promise<void>[] = [];
  type Arrived = { at: number; frame: Frame };
  let unpainted: Arrived[] = [];
  let partial: Arrived[] = [];
  const offArrive = useStore.subscribe((s, p) => {
    const f = s.curr;
    if (!f || f === p.curr || f.stats.ticksStepped === 0) return;
    const a = { at: f.stats.at, frame: f };
    unpainted.push(a);
    partial.push(a);
  });
  const offFrame = addEffect(() => {
    const s = store();
    const now = performance.now();
    for (const a of unpainted) pending.push(paintAfterThisFrame().then((t) => void first.push(t - a.at)));
    unpainted = [];
    partial = partial.filter((a) => {
      const shownWhole = s.curr !== a.frame || alphaAt(now, s.prevAt, s.currAt) >= 1;
      if (shownWhole) pending.push(paintAfterThisFrame().then((t) => void whole.push(t - a.at)));
      return !shownWhole;
    });
  });
  const s = store();
  s.setRate(10);
  s.play();
  await sleep(PLAY_MS);
  s.pause();
  offArrive();
  // The last frames reach their whole paint an interpolation span later.
  await sleep(300);
  offFrame();
  await Promise.all(pending);
  // P27: the least sample, and none negative.
  return { firstPaint: latencies(first), wholePaint: latencies(whole) };
}

/**
 * 16× playback with the full view: frame intervals and the dropped-frame share against `restMs`, the
 * main thread's work per animation frame, the long animation frames, the worker's step time, the
 * frames drawn with the Imagery drape, and the costs the desktop hides: the store, the labels and the
 * panels.
 */
async function playback(restMs: number) {
  const s = store();
  const receive = s.receiveFrame;
  const receiveMs: number[] = [];
  useStore.setState({
    receiveFrame: (frame, now) => {
      const t = performance.now();
      receive(frame, now);
      receiveMs.push(performance.now() - t);
    },
  });
  const timesBefore = labelCost.times;
  labelCost.times = new Float32Array(LABEL_TIMES);
  labelCost.updates = 0;
  labelCost.measured = 0;
  labelCost.measureMs = 0;
  // The run's own panel updates (its buffer holds a run's: a few each second from each sampled panel).
  const panels = panelRun();
  const stepMs: number[] = [];
  const off = useStore.subscribe((n, p) => {
    if (n.curr && n.curr !== p.curr && n.curr.stats.ticksStepped > 0) stepMs.push(n.curr.stats.stepMs);
  });
  // The canvas's frame, from the start of its animation-frame callback to the end of its frame, and whether it drew the drape.
  const work: number[] = [];
  let draped = 0;
  let began: number | null = null;
  const offBegin = addEffect(() => void (began = performance.now()));
  const offEnd = addAfterEffect(() => {
    if (began !== null) work.push(performance.now() - began);
    began = null;
    draped += sceneStats.imageryOn;
  });
  const basemap = s.basemap;
  s.setRate(160);
  const from = performance.now();
  s.play();
  const deltas = await frameIntervals(PLAY_MS);
  s.pause();
  const to = performance.now();
  offBegin();
  offEnd();
  off();
  useStore.setState({ receiveFrame: receive });
  const labels = Array.from(labelCost.times.subarray(0, Math.min(labelCost.updates, labelCost.times.length)));
  labelCost.times = timesBefore;
  const panel = panels();
  return {
    basemap,
    frames: { ...summarize(deltas), count: deltas.length },
    droppedFrames: droppedFrames(deltas, restMs),
    frameWorkMs: summarize(work),
    drapedFrames: draped,
    stepMs: summarize(stepMs),
    reachedTick: store().curr!.tick,
    costs: {
      /** Long animation frames that began during the run (design §7: none over 50 ms). */
      longAnimationFrames: loafWindow(from, to),
      /** The store taking in a frame, event-list copy included. */
      receiveFrameMs: summarize(receiveMs),
      events: store().events.length,
      /** The label layer's update each frame, DOM text measurement included. */
      labelUpdateMs: summarize(labels),
      labelUpdates: labelCost.updates,
      labelTextsMeasured: labelCost.measured,
      labelMeasureMs: labelCost.measureMs,
      /** Each rate-limited panel update, its read, render and commit (design §7: p95 at most 2 ms). */
      panelUpdateMs: summarize(panel.times),
      panelUpdates: panel.updates,
    },
  };
}

/**
 * Design §7's frame row: at `tick`, paused, the Tracks list open and its first held track selected as a visitor would, by a
 * click on its row (which flies to it), so its card opens; trails are on by default. Returns what was selected (the row's
 * `data-sel`): the first track row where none is held, null where the list shows no track.
 */
async function cardView(tick: number): Promise<string | null> {
  const s = store();
  s.pause();
  await s.seek(tick);
  s.select(null);
  s.setListPanel('tracks');
  const held = () => document.querySelector<HTMLElement>('[data-testid="list-slot"] [aria-labelledby="list-group-held"] button.list-row[data-sel]');
  const end = performance.now() + ROW_WAIT_MS;
  while (held() === null && performance.now() < end) await sleep(100);
  const row = held() ?? entityRows()[0] ?? null;
  if (row === null) return null;
  const key = row.getAttribute('data-sel');
  const panel = document.querySelector('[data-testid="panel"]')!;
  row.click();
  await until(() => panel.getAttribute('data-selected') === key && !flying());
  await sleep(500);
  return key;
}

/**
 * The first switch to Imagery, which fetches and decodes the drape (design §4.4): from `setBasemap('imagery')` to the paint
 * after the first canvas frame that draws it, ms. Where it never lands (a terrain without imagery, a failed load), the
 * store returns the map to Relief and says why in its notice, and that frame ends the wait: null, with those words.
 */
async function imageryFirst(): Promise<{ ms: number | null; reason: string | null }> {
  const t0 = performance.now();
  const drawn = canvasPaint(() => sceneStats.imageryOn === 1 || store().imageryState === 'failed', IMAGERY_WAIT_MS);
  store().setBasemap('imagery');
  let at: number;
  try {
    at = await drawn;
  } catch {
    return { ms: null, reason: `no drape drawn within ${IMAGERY_WAIT_MS / 1000} s` };
  }
  const s = store();
  if (s.imagery === null || sceneStats.imageryOn !== 1) return { ms: null, reason: s.toast ?? 'the drape did not land' };
  return { ms: at - t0, reason: null };
}

/**
 * Five switches between the basemaps once the drape is in, each from rest: from `setBasemap` to the paint after the next
 * canvas frame that draws the basemap asked for, ms. From Imagery: Relief and Imagery in turn, ending on Relief.
 */
function basemapSwitches() {
  return repeat(5, async () => {
    await still();
    const to = store().basemap === 'imagery' ? 'relief' : 'imagery';
    const drawn = canvasPaint(() => sceneStats.imageryOn === (to === 'imagery' ? 1 : 0));
    const t0 = performance.now();
    store().setBasemap(to);
    return (await drawn) - t0;
  });
}

/**
 * The default cold load (design §7; E15): once the context ring's load has settled (`contextLoad`: under way, it holds the
 * wait; landed, until it is built) and neither the page nor the worker has started a resource for `NETWORK_REST_MS`
 * (`networkRested`), everything both have fetched, the page's document included and the probe's own chunk left out
 * (`pageFetches`), summed by `transferred`, with how many came from the cache (`fromCache`: a warm visit, not the cold
 * load). The worker answers for its own fetches (`resources`).
 */
async function coldLoad() {
  const end = performance.now() + COLD_LOAD_WAIT_MS;
  for (;;) {
    const worker = await store().transport!.query('resources', 0);
    const page = pageFetches([...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')] as PerformanceResourceTiming[], performance.timeOrigin);
    const pending = ringPending(contextLoad.state, performance.getEntriesByName(RING_BUILD, 'measure').length > 0);
    const rested = networkRested(page.kept, worker, pending, epochNow());
    if (rested || performance.now() > end) {
      const all = [...page.kept, ...worker];
      let latest = Number.NEGATIVE_INFINITY;
      for (const e of all) latest = Math.max(latest, e.startTime);
      return {
        ...transferred(all),
        fromCache: fromCache(all),
        resources: { page: page.kept.length, worker: worker.length },
        leftOut: page.leftOut,
        ring: contextLoad.state,
        lastStartMs: latest - performance.timeOrigin,
        rested,
      };
    }
    await sleep(250);
  }
}

/**
 * From dispatching an event to the first paint after `read` (of the watched element) changes, ms on
 * the page's clock.
 */
async function responseMs(watch: Element, read: () => string | null, dispatch: () => void): Promise<number> {
  const before = read();
  const changed = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      obs.disconnect();
      reject(new Error(`no change within ${GIVE_UP_MS} ms`));
    }, GIVE_UP_MS);
    const obs = new MutationObserver(() => {
      if (read() === before) return;
      obs.disconnect();
      clearTimeout(timer);
      resolve();
    });
    obs.observe(watch, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  const t0 = performance.now();
  dispatch();
  await changed;
  return (await painted()) - t0;
}

async function repeat(n: number, once: () => Promise<number>): Promise<{ samples: number[] } & Summary> {
  const samples: number[] = [];
  for (let i = 0; i < n; i++) samples.push(await once());
  return { ...summarize(samples), samples };
}

const key = (k: string) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
const highPriority = () => document.querySelector<HTMLButtonElement>('[data-testid="high-priority"]');
/** Whether the high-priority button can send: shown, and not `aria-disabled` while an order pends (it keeps the focus, R1). */
const priorityReady = () => {
  const b = highPriority();
  return b !== null && b.getAttribute('aria-disabled') !== 'true';
};

/** Select, lens switch, scrub and command, five each (spec §8.2: visible within 100 ms, next paint within 200 ms). */
async function interactions() {
  const panel = document.querySelector('[data-testid="panel"]')!;
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="stage"] canvas')!;
  const select = await repeat(5, async () => {
    store().select(null);
    await painted();
    // The most isolated drone the pointer reaches on the canvas.
    const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
    let best: { x: number; y: number; gap: number } | null = null;
    for (let i = 0; i < marks.count; i++) {
      if (marks.kind[i] !== MARK.drone || !marks.visible[i]) continue;
      const x = stage.left + marks.x[i];
      const y = stage.top + marks.y[i];
      if (document.elementFromPoint(x, y) !== canvas) continue;
      let gap = Infinity;
      for (let j = 0; j < marks.count; j++) if (j !== i && marks.visible[j]) gap = Math.min(gap, Math.hypot(marks.x[j] - marks.x[i], marks.y[j] - marks.y[i]));
      if (!best || gap > best.gap) best = { x, y, gap };
    }
    if (!best) throw new Error('no drone on the canvas to select');
    const at = best;
    const press = (type: string) => canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: at.x, clientY: at.y, button: 0, pointerId: 1, isPrimary: true }));
    return responseMs(panel, () => panel.getAttribute('data-selected'), () => {
      press('pointerdown');
      press('pointerup');
    });
  });
  const tag = document.querySelector('[data-testid="lens-tag"]')!;
  const lens = await repeat(5, () => responseMs(tag, () => tag.textContent, () => key(tag.getAttribute('data-lens') === 'picture' ? '2' : '1')));
  key('1');
  const scrubVisible: number[] = [];
  const scrubLanded: number[] = [];
  const slider = document.querySelector<HTMLInputElement>('input[type="range"]')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  for (const target of SCRUB_TARGETS) {
    const shown = new Promise<[number, number]>((resolve) => {
      let visible: Promise<number> | null = null;
      const off = useStore.subscribe((s, p) => {
        if (!s.curr || s.curr === p.curr) return;
        visible ??= painted();
        if (s.curr.tick === target && !s.curr.stats.preview) {
          off();
          void Promise.all([visible, painted()]).then(resolve);
        }
      });
    });
    const t0 = performance.now();
    setter.call(slider, String(target));
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    const [v, l] = await shown;
    scrubVisible.push(v - t0);
    scrubLanded.push(l - t0);
    // Let go of the thumb, as a pointer would. Nothing waits on the release: the slider shows the one
    // clock (`clock.ts`), which read the seek's target at once and holds it until the seek lands.
    slider.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  }
  const command = await repeat(5, async () => {
    const l = store().curr!.links;
    store().select({ kind: 'track', origin: l[LINK.origin], seq: l[LINK.seq] });
    await until(priorityReady);
    const b = highPriority()!;
    const ms = await responseMs(b, () => b.textContent, () => key('h'));
    // The button waits while the input is pending: play until the station has applied it.
    store().play();
    await until(priorityReady);
    store().pause();
    return ms;
  });
  return { select, lens, scrub: { visible: { ...summarize(scrubVisible), samples: scrubVisible }, landed: { ...summarize(scrubLanded), samples: scrubLanded } }, command };
}

/** The open list's rows that name an entity, in order (design §4.8). */
const entityRows = () => Array.from(document.querySelectorAll<HTMLElement>('[data-testid="list-slot"] button.list-row[data-sel]'));

/**
 * The page's clock at the paint after the first canvas frame from now on at whose end `ok` holds, ms, given up after
 * `giveUpMs`. Rendering on demand, the canvas draws a frame only when something it shows changed (Task 8b), so the frame is
 * the change's own.
 */
function canvasPaint(ok: () => boolean, giveUpMs = GIVE_UP_MS): Promise<number> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error(`no such frame within ${giveUpMs} ms`));
    }, giveUpMs);
    const off = addAfterEffect(() => {
      if (!ok()) return;
      off();
      clearTimeout(timer);
      setTimeout(() => resolve(performance.now()));
    });
  });
}

/** Until the canvas rests: no camera move asked for or running, then no frame drawn for `STILL_MS`. */
async function still(): Promise<void> {
  const end = performance.now() + 30_000;
  for (;;) {
    await until(() => !flying());
    const frames = render.frames;
    await sleep(STILL_MS);
    if (render.frames === frames && !flying()) return;
    if (performance.now() > end) throw new Error('the canvas never rested');
  }
}

/** The camera as drawn: its world and projection matrices, one of which a pan, a turn or a zoom changes. */
const pose = () => {
  const c = view.camera;
  return c ? `${c.matrixWorld.elements.join()};${c.projectionMatrix.elements.join()}` : '';
};

/**
 * A drone the view shows off its center, the `i`th of those by id, the selection's excepted: its mark on the visible stage,
 * 60 px or more inside its edges and `OFF_CENTER_PX` or more from its center.
 */
function offCenterDrone(i: number): number {
  const v = stageBounds;
  const [cx, cy] = [(v.left + v.right) / 2, (v.top + v.bottom) / 2];
  const sel = store().selection;
  const ids: number[] = [];
  for (let j = 0; j < marks.count; j++) {
    if (marks.kind[j] !== MARK.drone || !marks.visible[j]) continue;
    const [x, y] = [marks.x[j], marks.y[j]];
    if (x < v.left + 60 || x > v.right - 60 || y < v.top + 60 || y > v.bottom - 60 || Math.hypot(x - cx, y - cy) < OFF_CENTER_PX) continue;
    if (sel?.kind === 'drone' && sel.id === marks.a[j]) continue;
    ids.push(marks.a[j]);
  }
  if (ids.length === 0) throw new Error('no drone off the center of the view');
  ids.sort((a, b) => a - b);
  return ids[i % ids.length];
}

/**
 * M1.5b's interactions, five each (spec §8.2: visible within 100 ms; design §4.12: a camera move of at most 400 ms), at
 * 1600 × 900, where the Tracks list stands open at the canvas's left:
 * - a list row hovered, to the paint after the canvas frame that draws its ring on the map;
 * - a list row clicked, to the paint after its card shows;
 * - `]`, to the paint after the jump's notice shows (visible) and after its tick's frame (landed);
 * - `F` on a drone the fit shows off center, to the paint after the first frame that moved the camera (visible) and after
 *   the fly's last frame (ended).
 */
async function browse() {
  const panel = document.querySelector('[data-testid="panel"]')!;
  let n = 0;
  const row = () => {
    const rows = entityRows();
    if (rows.length < 2) throw new Error('fewer than two list rows');
    return rows[n++ % rows.length];
  };
  const listHover = await repeat(5, async () => {
    await still();
    if (store().hover !== null) throw new Error('a ring on the map before the hover');
    const r = row();
    const pointer = (type: string) => r.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'mouse' }));
    const drawn = canvasPaint(() => store().hover !== null);
    const t0 = performance.now();
    pointer('pointerover');
    if (store().hover === null) throw new Error('a hovered row put no ring on the map');
    const ms = (await drawn) - t0;
    pointer('pointerout');
    return ms;
  });
  const cardOpen = await repeat(5, async () => {
    store().select(null);
    await still();
    const r = row();
    return responseMs(panel, () => panel.getAttribute('data-selected'), () => r.click());
  });
  // Jumps from the full view's tick, the run simulated to its end (the step before waits for the look-ahead's cover).
  const note = document.querySelector('[data-testid="jump-notice"]')!;
  store().select(null);
  await store().seek(VIEW_TICK);
  const jumpVisible: number[] = [];
  const jumpLanded: number[] = [];
  const jumps: { from: number; to: number; simulated: boolean }[] = [];
  for (let i = 0; i < 5; i++) {
    await still();
    const s = store();
    const from = timelineTick(s);
    const to = nextEvent(s.events, from);
    if (to === null) throw new Error(`no event after tick ${from} to jump to`);
    const reach = (await memory()).reach;
    const landed = new Promise<number>((resolve) => {
      const off = useStore.subscribe((next) => {
        if (next.curr?.tick !== to || next.curr.stats.preview) return;
        off();
        void painted().then(resolve);
      });
    });
    const t0 = performance.now();
    jumpVisible.push(await responseMs(note, () => note.textContent, () => key(']')));
    jumpLanded.push((await landed) - t0);
    jumps.push({ from, to, simulated: to <= reach });
  }
  // Flies, each from the fit with a drone's card open, so the drone flown to stands in sight and the card's width stays.
  const flyVisible: number[] = [];
  const flyEnded: number[] = [];
  for (let i = 0; i < 5; i++) {
    flyTo({ kind: 'fit' });
    await still();
    store().select({ kind: 'drone', id: offCenterDrone(i) });
    await still();
    const before = pose();
    const t0 = performance.now();
    const moved = canvasPaint(() => pose() !== before);
    const ended = canvasPaint(() => flight.doneAt > t0 && !flying());
    key('f');
    flyVisible.push((await moved) - t0);
    flyEnded.push((await ended) - t0);
  }
  const both = (samples: number[]) => ({ ...summarize(samples), samples });
  return {
    listHover,
    cardOpen,
    jump: { visible: both(jumpVisible), landed: both(jumpLanded), jumps },
    fly: { visible: both(flyVisible), ended: both(flyEnded), flyMs: FLY_MS },
  };
}

/**
 * One seek to `target`, timed from the call to the paint after its first frame (a preview, or the
 * landing) and to the paint after its landing frame; `simulated` when the target lay within the
 * ticks simulated when it was sent (spec §8.2 judges only those).
 */
async function seekOnce(target: number) {
  const reachWhenSent = (await memory()).reach;
  const from = store().curr!.tick;
  let first: Promise<number> | null = null;
  // A seek's frames step no ticks (playback's do); the first of them is its first visible change.
  const off = useStore.subscribe((s, p) => {
    if (s.curr && s.curr !== p.curr && s.curr.stats.ticksStepped === 0) first ??= painted();
  });
  const t0 = performance.now();
  try {
    await store().seek(target);
    const landed = await painted();
    const shown = await (first ?? Promise.resolve(landed));
    const to = clampTick(target, store().session!.durationTicks);
    return { from, target, simulated: to <= reachWhenSent, reachWhenSent, previewMs: shown - t0, ms: landed - t0 };
  } finally {
    off();
  }
}

async function seeks(targets: number[]) {
  const out: Awaited<ReturnType<typeof seekOnce>>[] = [];
  for (const target of targets) out.push(await seekOnce(target));
  return out;
}

export type ProbeResult = Record<string, unknown>;

/** The context ring's arrival, if it has arrived (`RING_BUILD`), with the long tasks round it, beside time to interactive. */
function ringArrival(tti: number | null) {
  const [build] = performance.getEntriesByName(RING_BUILD, 'measure');
  return ringLoad(build ? { start: build.startTime, duration: build.duration } : null, early.supported, early.longTasks, tti);
}

/** Run the probe, all of it or (`light`) loading, playback and memory; `step` hears each stage as it starts. */
export async function runProbe(mode: string, step: (name: string) => void): Promise<ProbeResult> {
  const full = mode !== 'light';
  // Every frame the worker posts, a seek's owed frames included, carries when it had its state.
  let framesWithoutTime = 0;
  const offTimes = useStore.subscribe((s, p) => {
    if (s.curr && s.curr !== p.curr && !Number.isFinite(s.curr.stats.at)) framesWithoutTime++;
  });
  const reach = sampleReach();
  // What the URL asks of the worker and of the probe's waits: the result records both.
  const options = probeOptions(window.location.search);
  const waitMs = options.coverWaitMs;
  try {
    // The page as a visitor meets it, before the probe does anything: playing from the start, until
    // 5 s have passed with no long task (time to interactive), or `LOAD_WAIT_MS`. Where the browser
    // reports no long tasks, the watch lasts the quiet window and time to interactive is null.
    step('loading');
    await until(() => early.firstFramePaintMs !== null, 60_000);
    const ready = early.firstFramePaintMs!;
    const longTasks = early.supported.includes('longtask');
    let tti = interactiveIfObserved(early.supported, ready, early.longTasks, performance.now());
    const watching = () => performance.now() < ready + LOAD_WAIT_MS && (longTasks ? tti === null : performance.now() < ready + QUIET_MS);
    while (watching()) {
      await sleep(250);
      tti = interactiveIfObserved(early.supported, ready, early.longTasks, performance.now());
    }
    const watchedMs = performance.now() - ready;
    // What the visit fetched, the worker's fetches included, once the network rests, before the probe acts (E15).
    step('the cold load');
    const transferredBytes = await coldLoad();
    const load = {
      firstFramePaintMs: ready,
      timeToInteractiveMs: tti,
      largestContentfulPaint: early.lcp,
      cumulativeLayoutShift: layoutShiftIfObserved(early.supported, early.shifts),
      longTasks: longTasks ? early.longTasks.length : null,
      watchedMs,
      contextRing: ringArrival(tti),
      transferredBytes,
    };
    const out: ProbeResult = {
      probe: PROBE_VERSION,
      mode,
      buildCommit: BUILD_COMMIT,
      measuredAt: new Date().toISOString(),
      options,
      definitions: DEFINITIONS,
      environment: await environment(early.supported),
      load,
    };
    const duration = store().session!.durationTicks;
    // The look-ahead's pace from load is read until the probe's first seek past its reach: the load seek.
    let loadWindowEnd = Number.POSITIVE_INFINITY;
    if (full) {
      // A seek far ahead in the load window, playing as a visitor would, before the look-ahead has
      // covered the run (OD2): bounded by simulation speed, and reported whether simulated or not.
      step('a seek ahead after loading');
      loadWindowEnd = performance.now();
      out.loadSeek = { sentAfterFirstFrameMs: loadWindowEnd - ready, ...(await seekOnce(Math.floor(duration * FAR))) };
    }
    step('the page at rest');
    // The seek a URL's `?at=` sends at load (U14) lands first, and the frames its landing owes are drawn, paused: until
    // then the canvas draws and the rest measured would be the seek's, not the page's (M2a Task 14: Cut Off at T+06:00 read
    // 0.3 ms at rest with the seek on its way, then 1.5 ms with the landing's owed frames in the window, 17.1 ms after).
    // Without `?at=`, as on every earlier run, none of this runs.
    out.restAfterStartSeek = null;
    if (startFlags(window.location.search).at !== null) {
      const waitFrom = performance.now();
      await until(() => !busyOf(store()), 120_000);
      store().pause();
      await still();
      out.restAfterStartSeek = { waitedMs: performance.now() - waitFrom, tick: store().curr?.tick ?? null };
    }
    const idleMs = await idleFrameMs();
    if (full) {
      step('engine state to screen at 1×');
      await fullView(VIEW_TICK);
      out.stateToScreen = await stateToScreen();
    }
    const target = playbackTick(window.location.search, duration, store().session!.tickHz);
    let viewTick = target;
    if (!full) {
      // The light run's one seek stays within the reach, so its cover from load is the look-ahead's own.
      step('the look-ahead passing the full view');
      viewTick = Math.min(target, await reachAtLeast(reach, target, Math.min(performance.now() + REACH_WAIT_MS, ready + waitMs)));
    }
    step('16× playback');
    const card = await cardView(viewTick);
    const relief = await playback(idleMs);
    if (relief.drapedFrames !== 0) throw new Error(`the Relief playback drew ${relief.drapedFrames} frames with the Imagery drape`);
    out.playback = { fromTick: viewTick, target, card, ...relief };
    // Imagery: its first load timed apart, then the same playback from the same tick with the same card, then (full) five
    // switches. On a terrain whose drape never lands, each is null and `imageryAbsent` says why: nothing waits for it.
    step('Imagery');
    const first = await imageryFirst();
    out.imageryAbsent = first.reason;
    out.playbackImagery = null;
    let basemapSwitch: Awaited<ReturnType<typeof basemapSwitches>> | null = null;
    if (first.ms !== null) {
      step('16× playback in Imagery');
      store().pause();
      await store().seek(viewTick);
      await sleep(500);
      const imagery = await playback(idleMs);
      if (imagery.drapedFrames !== imagery.frameWorkMs.n) throw new Error(`the Imagery playback drew ${imagery.frameWorkMs.n - imagery.drapedFrames} of its ${imagery.frameWorkMs.n} frames without the drape`);
      out.playbackImagery = { fromTick: viewTick, card, ...imagery };
      if (full) {
        step('basemap switches');
        basemapSwitch = await basemapSwitches();
      } else {
        // Back to Relief, where the rest of the run is measured.
        store().setBasemap('relief');
      }
    }
    const basemaps = { basemapFirst: first.ms, ...(full ? { basemapSwitch } : {}) };
    out.interaction = basemaps;
    if (full) {
      step('interactions');
      const interaction = { ...(await interactions()), ...basemaps };
      out.interaction = interaction;
      if (reach.inputs.length === 0) throw new Error('the commands sent no input');
      const firstInputAt = reach.inputs[0];
      const lastInputAt = reach.inputs[reach.inputs.length - 1];
      // The commands just changed the future: a seek ahead now finds no look-ahead yet.
      step('a seek ahead right after an input');
      out.seeksAfterInput = await seeks([Math.floor(duration * 0.37)]);
      const landedAt = performance.now();
      step('the look-ahead after an input');
      const after = await waitForCover(reach, landedAt, lastInputAt + waitMs);
      const afterEnded = performance.now();
      step('seeks');
      out.seeks = await seeks([Math.floor(duration * FAR), 55, duration, Math.floor(duration * 0.5)]);
      // The run first simulated to its end before the probe's first input, which discards the look-ahead's.
      const fromLoad = reach.samples.find((x) => x.at >= ready && x.at < firstInputAt && !x.busy && x.reach >= duration);
      out.lookahead = {
        runSimulatedFromLoad: { ms: fromLoad ? fromLoad.at - ready : null, ended: fromLoad ? 'covered' : 'input' },
        runSimulatedAfterInput: { ms: after.at === null ? null : after.at - lastInputAt, ended: after.ended },
        pace: {
          fromLoad: lookAheadPace(between(reach, ready, loadWindowEnd), duration),
          afterInput: lookAheadPace(between(reach, landedAt, after.at ?? afterEnded), duration),
        },
      };
      // M1.5b's interactions, once the run is simulated to its end, so each jump lands on a simulated tick.
      step('lists, cards, jumps and flies');
      out.interaction = { ...interaction, ...(await browse()) };
    } else {
      step('the look-ahead');
      const cover = await waitForCover(reach, ready, ready + waitMs);
      out.lookahead = {
        coverFromLoad: { ms: cover.at === null ? null : cover.at - ready, ended: cover.ended },
        pace: { fromLoad: lookAheadPace(between(reach, ready, cover.at ?? performance.now()), duration) },
      };
    }
    out.memory = await memory();
    out.framesWithoutTime = framesWithoutTime;
    step('the page at rest again');
    const idleAfterMs = await idleFrameMs();
    // Layout shift over the whole visit, the probe's own actions included.
    out.cumulativeLayoutShiftWholeRun = layoutShiftIfObserved(early.supported, early.shifts);
    out.throttle = throttling(idleMs, idleAfterMs, early.visibility.changes, hiddenMs());
    return out;
  } finally {
    offTimes();
    reach.stop();
  }
}
