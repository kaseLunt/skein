import { describe, expect, test } from 'vitest';
import type { ContextLoadState } from '../scene/contextRing';
import {
  NETWORK_REST_MS,
  PROBE_CHUNK,
  type ReachSample,
  VIEW_TICK,
  coverWait,
  cumulativeLayoutShift,
  droppedFrames,
  fromCache,
  interactiveIfObserved,
  latencies,
  layoutShiftIfObserved,
  lookAheadPace,
  networkRested,
  pageFetches,
  percentile,
  playbackTick,
  probeOptions,
  ringLoad,
  ringPending,
  summarize,
  throttling,
  timeToInteractive,
  transferred,
} from './measure';

describe('the probe arithmetic', () => {
  test('percentiles by nearest rank: the p95 of twenty samples is the nineteenth', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => 20 - i);
    expect(percentile(twenty, 0.95)).toBe(19);
    expect(percentile(twenty, 0.5)).toBe(10);
    expect(percentile([7], 0.95)).toBe(7);
    expect(percentile([], 0.5)).toBeNull();
    expect(summarize([3, 1, 2])).toEqual({ n: 3, p50: 2, p95: 3, max: 3, mean: 2 });
  });

  test("layout shift is the largest session window's sum, without shifts that follow input", () => {
    const shifts = [
      { startTime: 100, value: 0.05, hadRecentInput: false },
      { startTime: 900, value: 0.04, hadRecentInput: false },
      // A gap of a second or more starts a new window.
      { startTime: 1900, value: 0.02, hadRecentInput: false },
      { startTime: 2000, value: 0.5, hadRecentInput: true },
    ];
    expect(cumulativeLayoutShift(shifts)).toBeCloseTo(0.09, 10);
    // A window lasts at most 5 s, however close its shifts.
    const steady = Array.from({ length: 12 }, (_, i) => ({ startTime: i * 800, value: 0.01, hadRecentInput: false }));
    expect(cumulativeLayoutShift(steady)).toBeCloseTo(0.07, 10);
    expect(cumulativeLayoutShift([])).toBe(0);
  });

  test('time to interactive: the end of the last long task before 5 s without one, once seen', () => {
    expect(timeToInteractive(400, [], 6000)).toBe(400);
    expect(timeToInteractive(400, [{ start: 300, end: 700 }, { start: 1500, end: 1600 }], 7000)).toBe(1600);
    // A long task after the quiet window does not count.
    expect(timeToInteractive(400, [{ start: 6000, end: 6100 }], 9000)).toBe(400);
    // Not watched for 5 s past the last long task yet.
    expect(timeToInteractive(400, [{ start: 1500, end: 1600 }], 6000)).toBeNull();
  });

  test('a browser that reports no long tasks gives no time to interactive: null, never the first frame', () => {
    // Safari and Firefox have no `longtask` entries: an empty list there proves nothing.
    expect(interactiveIfObserved(['layout-shift', 'largest-contentful-paint'], 400, [], 6000)).toBeNull();
    expect(interactiveIfObserved(['longtask'], 400, [], 6000)).toBe(400);
    expect(interactiveIfObserved(['longtask'], 400, [{ start: 1500, end: 1600 }], 6000)).toBeNull();
  });

  test("the context ring's arrival: its build, the long task that held it, the long tasks just after, and whether time to interactive fell there", () => {
    const build = { start: 900.4, duration: 38.2 };
    const tasks = [
      { start: 200, end: 300 },
      // Holds the build (the long-task API reports whole milliseconds), then the frame that first draws the ring.
      { start: 900, end: 961 },
      { start: 975, end: 1040 },
      // More than a second after it: not the ring's.
      { start: 2100, end: 2200 },
    ];
    expect(ringLoad(build, ['longtask'], tasks, 1040)).toEqual({
      arrivedMs: 900.4,
      buildMs: 38.2,
      longTasksObserved: true,
      taskMs: 61,
      laterTasksMs: [65],
      interactiveAfter: true,
    });
    // A build in a task under 50 ms is no long task; time to interactive before it was not moved by it.
    expect(ringLoad(build, ['longtask'], [{ start: 200, end: 300 }], 300)).toMatchObject({ taskMs: null, laterTasksMs: [], interactiveAfter: false });
    // A browser that reports no long tasks: the task figures prove nothing, and there is no time to interactive.
    expect(ringLoad(build, [], tasks, null)).toMatchObject({ longTasksObserved: false, taskMs: null, laterTasksMs: [], interactiveAfter: null });
    // Not arrived.
    expect(ringLoad(null, ['longtask'], tasks, 1040)).toBeNull();
  });

  test('a browser that reports no layout shifts gives no layout shift: null, never a perfect 0', () => {
    expect(layoutShiftIfObserved(['longtask'], [])).toBeNull();
    expect(layoutShiftIfObserved(['layout-shift'], [])).toBe(0);
    expect(layoutShiftIfObserved(['layout-shift'], [{ startTime: 100, value: 0.05, hadRecentInput: false }])).toBe(0.05);
  });

  test('a run is throttled only when the page was hidden, or its frames at rest slowed after it', () => {
    expect(throttling(2.8, 2.79, 0, 0).throttled).toBe(false);
    // A slow run is a result, not a throttle: playback's frames do not enter the check.
    expect(throttling(16.7, 16.7, 0, 0).reasons).toEqual([]);
    expect(throttling(2.8, 16.7, 0, 0).reasons).toEqual(['at rest afterwards 16.7 ms > 1.5 × 2.8 ms before']);
    expect(throttling(16.7, 16.7, 1, 0).reasons).toEqual(['visibility changed 1 times, hidden 0 ms']);
    expect(throttling(16.7, 16.6, 0, 250).reasons).toEqual(['visibility changed 0 times, hidden 250 ms']);
    expect(throttling(16.7, null, 0, 0).throttled).toBe(false);
  });

  test('dropped frames: the share of frame intervals above 1.5 × the interval at rest', () => {
    expect(droppedFrames([16.7, 16.6, 33.4, 16.8], 16.7)).toBe(0.25);
    // 1.5 × 16.7 is 25.05: an interval of 25 ms is not dropped, one of 25.06 ms is.
    expect(droppedFrames([25, 25.06], 16.7)).toBe(0.5);
    expect(droppedFrames([], 16.7)).toBeNull();
  });

  test('engine state to screen: the samples summed up with their least, and a negative one fails the probe', () => {
    expect(latencies([12, 3, 7])).toEqual({ n: 3, p50: 7, p95: 12, max: 12, mean: 22 / 3, min: 3 });
    expect(latencies([])).toEqual({ n: 0, p50: null, p95: null, max: null, mean: null, min: null });
    // Shown before the worker had the state: the page's and the worker's clocks disagree, and no figure stands.
    expect(() => latencies([12, -0.4, 7])).toThrow('-0.4 ms');
  });
});

/** A reach sample: the look-ahead at `reach`, the timeline's horizon at 0, nothing on its way, unless `o` says otherwise. */
const at = (ms: number, reach: number, o: Partial<ReachSample> = {}): ReachSample => ({ at: ms, reach, horizon: 0, disturbances: 0, busy: false, ...o });
const END = 12_000;

describe("the look-ahead's pace, and its estimated cover", () => {
  test('ticks per second over the intervals where only the look-ahead moved; the cover estimated from the ticks left', () => {
    const samples = [0, 250, 500, 750, 1000, 1250].map((ms, i) => at(ms, 1000 + 100 * i));
    // 11,000 ticks left at 400 ticks a second: 27.5 s.
    expect(lookAheadPace(samples, END)).toEqual({ ticksPerSecond: 400, intervals: 5, spanMs: 1250, ticks: 500, fromTick: 1000, coverEstimateMs: 27_500, reason: null });
  });

  test("a seek on its way is not the look-ahead's pace: the intervals it spans are left out", () => {
    const samples = [
      at(0, 1000),
      at(250, 1100),
      at(500, 1200),
      // A seek sent: it steps playback's engine far ahead while the look-ahead waits.
      at(750, 1250, { disturbances: 1, busy: true }),
      at(1000, 6000, { disturbances: 2 }),
      at(1250, 6100, { disturbances: 2 }),
      at(1500, 6200, { disturbances: 2 }),
      at(1750, 6300, { disturbances: 2 }),
    ];
    const pace = lookAheadPace(samples, END);
    expect([pace.ticksPerSecond, pace.intervals, pace.ticks, pace.spanMs]).toEqual([400, 5, 500, 1250]);
  });

  test('a seek that begins and ends between two readings is left out too, though neither reading saw it on its way', () => {
    const samples = [
      at(0, 1000),
      at(250, 1100),
      at(500, 1200),
      at(750, 1300),
      at(1000, 1400),
      // A seek sent after the reading at 1,000 lands before the one at 1,250: neither is busy, but
      // the disturbances counted went from 0 to 2, and playback's engine moved the reach.
      at(1250, 6000, { disturbances: 2 }),
      at(1500, 6100, { disturbances: 2 }),
    ];
    const pace = lookAheadPace(samples, END);
    expect([pace.ticksPerSecond, pace.intervals, pace.ticks, pace.spanMs]).toEqual([400, 5, 500, 1250]);
    // Two readings alone, disturbances 2 then 4: the interval does not count.
    expect(lookAheadPace([at(0, 1000, { disturbances: 2 }), at(250, 1100, { disturbances: 4 })], END)).toMatchObject({ intervals: 0, ticks: 0, spanMs: 0 });
  });

  test('an input, and the look-ahead catching up behind the horizon after it, are left out too', () => {
    const samples = [
      at(0, 1000),
      at(250, 1100),
      // An input pending: it discards what the look-ahead simulated.
      at(500, 1200, { disturbances: 1, busy: true }),
      // Restarted at the horizon: the reach is the horizon's until the look-ahead passes it.
      at(750, 1300, { horizon: 1300, disturbances: 2 }),
      at(1000, 1350, { horizon: 1300, disturbances: 2 }),
      at(1250, 1450, { horizon: 1300, disturbances: 2 }),
      at(1500, 1550, { horizon: 1300, disturbances: 2 }),
      at(1750, 1650, { horizon: 1300, disturbances: 2 }),
      at(2000, 1750, { horizon: 1300, disturbances: 2 }),
    ];
    const pace = lookAheadPace(samples, END);
    expect([pace.ticksPerSecond, pace.intervals, pace.ticks, pace.spanMs]).toEqual([400, 5, 500, 1250]);
  });

  test("the interval that reaches the run's end is left out: the look-ahead stops there", () => {
    const samples = [0, 250, 500, 750, 1000, 1250].map((ms, i) => at(ms, 11_000 + 100 * i));
    samples.push(at(1500, END));
    expect(lookAheadPace(samples, END)).toMatchObject({ ticksPerSecond: 400, intervals: 5, coverEstimateMs: 2500 });
  });

  test('too few clean intervals, or a look-ahead never ahead of the horizon, give null and say why', () => {
    expect(lookAheadPace([at(0, 1000), at(250, 1100)], END)).toEqual({
      ticksPerSecond: null,
      intervals: 1,
      spanMs: 250,
      ticks: 100,
      fromTick: 1000,
      coverEstimateMs: null,
      reason: '1 clean interval over 250 ms: at least 4 over 1000 ms needed',
    });
    // `?lookahead=0`, or a look-ahead that failed: the reach is the horizon's, moved by playback.
    const off = [0, 250, 500, 750, 1000, 1250].map((ms, i) => at(ms, 40 * i, { horizon: 40 * i }));
    expect(lookAheadPace(off, END)).toMatchObject({ ticksPerSecond: null, coverEstimateMs: null, reason: 'the look-ahead was never ahead of the horizon: off, or failed' });
    expect(lookAheadPace([], END)).toMatchObject({ ticksPerSecond: null, fromTick: null, reason: 'no samples' });
  });
});

describe('the options a result records', () => {
  test("the worker's, and each wait for the look-ahead in ms: ?coverWait=<s>, 5 to 180 s, else 180 s (M-5)", () => {
    expect(probeOptions('')).toEqual({ lookAhead: true, snapshotBudgetBytes: null, coverWaitMs: 180_000 });
    expect(probeOptions('?probe=1&coverWait=30&lookahead=0')).toEqual({ lookAhead: false, snapshotBudgetBytes: null, coverWaitMs: 30_000 });
    expect([probeOptions('?coverWait=1'), probeOptions('?coverWait=999'), probeOptions('?coverWait=soon')].map((o) => o.coverWaitMs)).toEqual([5000, 180_000, 180_000]);
  });

  test("16× playback starts at tick 3000, as every earlier probe's did, unless the URL's ?at= names a second (U14), clamped to the run (M2a Task 14)", () => {
    expect(VIEW_TICK).toBe(3000);
    // Without ?at= (or with one the app's start flags refuse) the tick is the one earlier probes played from, whatever else the URL says.
    const without = ['', '?seed=1&probe=1', '?seed=1&probe=light', '?scenario=/test-ridges.json&seed=1&probe=light&coverWait=30', '?at=-5&probe=light', '?at=soon'];
    expect(without.map((search) => [playbackTick(search, 12_000, 10), playbackTick(search, 6000, 10)])).toEqual(without.map(() => [3000, 3000]));
    // With it: OD26's scene, Cut Off at T+06:00; a second past the run's end clamps to its last tick; a fraction rounds.
    expect(playbackTick('?scenario=/cut-off.json&seed=1&at=360&lens=truth&comms=1&probe=light', 7200, 10)).toBe(3600);
    expect([playbackTick('?at=9999', 7200, 10), playbackTick('?at=0.04', 7200, 10), playbackTick('?at=12.36', 7200, 10)]).toEqual([7200, 0, 124]);
  });
});

describe('a wait for the look-ahead to cover the run', () => {
  test('ends covered at the first sample at the end taken with nothing on its way, since the wait began', () => {
    const samples = [at(0, END), at(1000, 5000), at(1250, END, { busy: true }), at(1500, END)];
    expect(coverWait(samples, END, 500, 1600, 10_000)).toEqual({ at: 1500, ended: 'covered' });
  });

  test('ends stalled when the reach has not moved for 10 s (the look-ahead is off), and at the deadline otherwise', () => {
    const still = [0, 5000, 10_000, 11_000].map((ms) => at(ms, 3000));
    expect(coverWait(still, END, 0, 9000, 60_000)).toBeNull();
    expect(coverWait(still, END, 0, 11_000, 60_000)).toEqual({ at: null, ended: 'stalled' });
    const moving = [0, 5000, 10_000].map((ms, i) => at(ms, 3000 + i));
    expect(coverWait(moving, END, 0, 10_000, 10_000)).toEqual({ at: null, ended: 'wait' });
    expect(coverWait(moving, END, 0, 9999, 10_000)).toBeNull();
  });
});

describe('the default cold load', () => {
  test("the cold load's bytes: every resource the page and the worker fetched until the network rests, by transfer size and by kind, present kinds only; the imagery none (design §7's ≤ 5 MB; E15)", () => {
    // A resource from the cache transferred nothing, whatever its encoded size: it counts 0.
    const page = [
      { name: 'http://h/assets/index-a.js', transferSize: 300_000, encodedBodySize: 299_700 },
      { name: 'http://h/fonts/plex.woff2', transferSize: 0, encodedBodySize: 24_000 },
      { name: 'http://h/tiles/valley-of-fire/context.u16', transferSize: 1_179_648, encodedBodySize: 1_179_348 },
    ];
    // The worker's own resource timing: the WASM, the scenario, the tile and the roads load there (sim.worker.ts).
    const worker = [
      { name: 'http://h/assets/skein_wasm_bg-x.wasm', transferSize: 216_000 },
      { name: 'http://h/valley-watch.json', transferSize: 4_000 },
      { name: 'http://h/tiles/valley-of-fire/height.u16', transferSize: 2_097_152 },
      { name: 'http://h/tiles/valley-of-fire/roads.json', transferSize: 17_822 },
    ];
    expect(transferred([...page, ...worker])).toEqual({ total: 3_814_622, byKind: { script: 300_000, font: 0, tile: 3_294_622, wasm: 216_000, scenario: 4_000 }, imagery: 0 });
    expect(transferred([{ name: 'http://h/tiles/valley-of-fire/imagery-sw.jpg', transferSize: 360_000 }])).toEqual({ total: 360_000, byKind: {}, imagery: 360_000 });
  });

  test('each kind by its file: a stylesheet is a script, the tile and context headers are the tile, the imagery header is imagery, the page itself the document, a query string or an unknown file changes nothing', () => {
    const files = ['a.css?v=2', 'tile.json', 'context.json', 'imagery.json', 'index.html', 'favicon.ico'].map((f, i) => ({ name: `http://h/x/${f}`, transferSize: 10 ** i }));
    expect(transferred(files)).toEqual({ total: 111_111, byKind: { script: 1, tile: 110, document: 10_000, other: 100_000 }, imagery: 1000 });
    // The page's navigation entry: its address, whatever its query (Task 10 review m-5).
    expect(transferred([{ name: 'http://h/?seed=1&probe=1', transferSize: 1180 }])).toEqual({ total: 1180, byKind: { document: 1180 }, imagery: 0 });
    expect(transferred([])).toEqual({ total: 0, byKind: {}, imagery: 0 });
  });

  test('a resource from the cache is counted apart: a transfer of 0 for a body with bytes; a 404 with no body, or a transfer, is not one (Task 10 review m-5)', () => {
    const e = (transferSize: number, encodedBodySize: number) => ({ transferSize, encodedBodySize });
    expect(fromCache([e(0, 24_000), e(300, 0), e(0, 0), e(1180, 880), e(0, 1)])).toBe(2);
    expect(fromCache([])).toBe(0);
  });

  test("the page's entries move onto the epoch clock the worker's start on, and the probe's own chunk is left out and named (Task 10 review m-3)", () => {
    const at = (name: string, startTime: number) => ({ name, transferSize: 100, encodedBodySize: 80, startTime });
    const { kept, leftOut } = pageFetches([at('http://h/?seed=1&probe=1', 0), at('http://h/assets/index-a.js', 12.5), at('http://h/assets/ProbePanel-CoV7QFnQ.js', 400), at('http://h/assets/ProbePanelish.js', 401)], 1_700_000_000_000);
    expect(kept.map((e) => [e.name.slice(9), e.startTime])).toEqual([
      ['?seed=1&probe=1', 1_700_000_000_000],
      ['assets/index-a.js', 1_700_000_000_012.5],
      ['assets/ProbePanelish.js', 1_700_000_000_401],
    ]);
    expect(leftOut).toEqual(['ProbePanel-CoV7QFnQ.js']);
    expect(PROBE_CHUNK.test('http://h/assets/ProbePanel-x.js?v=1')).toBe(true);
  });

  test("the ring holds the cold load open while its load has not begun or is under way, and once landed until it is built; none or failed lets it go (Task 10 review m-3, m-4)", () => {
    const states: ContextLoadState[] = ['idle', 'loading', 'loaded', 'none', 'failed'];
    expect(states.map((s) => [ringPending(s, false), ringPending(s, true)])).toEqual([
      [true, true],
      [true, true],
      [true, false],
      [false, false],
      [false, false],
    ]);
  });

  test("the network rests once neither side has started a resource for NETWORK_REST_MS, the ring settled: a late start in the worker, or a ring under way, keeps it waiting (Task 10 review m-3)", () => {
    expect(NETWORK_REST_MS).toBe(2000);
    const T = 1_700_000_000_000;
    const page = [{ startTime: T + 100 }, { startTime: T + 650 }];
    const worker = [{ startTime: T + 300 }];
    expect(networkRested(page, worker, false, T + 2650)).toBe(true);
    expect(networkRested(page, worker, false, T + 2649)).toBe(false);
    // The worker's late fetch (its heights) is the latest: it holds the rest until 2 s after it.
    const late = [...worker, { startTime: T + 1500 }];
    expect([networkRested(page, late, false, T + 2650), networkRested(page, late, false, T + 3500)]).toEqual([false, true]);
    // A ring still downloading holds it however quiet the network.
    expect(networkRested(page, worker, true, T + 60_000)).toBe(false);
  });
});
