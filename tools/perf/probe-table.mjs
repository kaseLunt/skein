#!/usr/bin/env node
// The spec §8.2 budgets on each reference machine, with the M1.5 design's §7 rows beside their targets, as a
// Markdown table, from the §8.2 probe's results (`?probe=1`, `web/src/probe/probe.ts`), one file per machine,
// named for it:
//   node tools/perf/probe-table.mjs docs/perf/m1/desktop.json docs/perf/m1/laptop.json docs/perf/m1/phone.json
// A missing file prints "not measured"; a figure the browser does not report (long tasks and layout
// shifts in Safari and Firefox, long animation frames outside Chromium) prints "not supported"; an
// Imagery figure on a terrain whose drape never landed prints "none" with why; a figure a result from
// an earlier probe does not have prints "—". Figures are truncated (layout shift to four decimals,
// shares to three, the rest to two), never rounded up. Each result's `definitions` say what its
// figures mean; a cover marked ESTIMATED is a pace's projection, not a measurement.
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';

const files = process.argv.slice(2);
if (files.length === 0) throw new Error('usage: node tools/perf/probe-table.mjs FILE.json...');
const runs = files.map((f) => ({ name: basename(f, '.json'), r: existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null }));

const t = (x, places = 2) => (x === null || x === undefined ? '—' : String(Math.trunc(x * 10 ** places) / 10 ** places));
const ms = (x) => (x === null || x === undefined ? '—' : `${t(x)} ms`);
const pair = (s) => (s ? `${ms(s.p50)} / ${ms(s.max)}` : '—');
const get = (r, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), r);
/** Whether the browser reported this performance entry type: without it, a figure is not supported, never a perfect score. */
const has = (r, type) => (get(r, 'environment.entryTypes') ?? []).includes(type);
const seek = (s) => `${s.from} → ${s.target}: ${ms(s.previewMs)} shown, ${ms(s.ms)} landed${s.simulated ? '' : ' (beyond the simulated ticks)'}`;
/** Why a wait for the run's end ended without it (`ended`). */
const ENDED = {
  input: "not before the probe's first input",
  wait: 'not within the wait',
  stalled: 'the look-ahead stopped moving (off, or failed)',
};
const covered = (c) => (!c ? '—' : c.ms !== null ? ms(c.ms) : `not covered: ${ENDED[c.ended] ?? c.ended}`);
const pace = (p) =>
  !p
    ? '—'
    : p.ticksPerSecond === null
      ? `none: ${p.reason}`
      : `${t(p.ticksPerSecond)} ticks/s over ${p.intervals} intervals (${ms(p.spanMs)}); ESTIMATED cover ${ms(p.coverEstimateMs)} from tick ${p.fromTick}`;
/** An Imagery figure: `cell` of the result, or why the drape never landed (`imageryAbsent`), or — for a result from before M1.5d. */
const imagery = (r, figure, cell) => (figure === undefined ? '—' : figure === null ? `none: ${r.imageryAbsent ?? 'the drape did not land'}` : cell(figure));
/** Long animation frames over 50 ms, and the longest; "not supported" where the browser reports none. */
const loafs = (r, l) => (l === undefined ? '—' : l === null || !has(r, 'long-animation-frame') ? 'not supported' : `${l.over} over 50 ms; worst ${ms(l.worstMs)}`);
/**
 * A 16× playback's frame interval (p95 / worst), with what judges design §7's frame budget (p95 ≤ 16.7 ms) there: in a run
 * not held to the display (`heldToDisplay` false: vsync and the frame-rate limit off), the interval is the frame's own
 * cost, which the budget judges; held to the display it never falls below the refresh (16.8 ms at 60 Hz with nothing
 * dropped), so the dropped-frame share judges it at 60 Hz, and the uncapped run at a faster refresh, never this interval.
 */
const frameCell = (r, p) =>
  `${ms(p.frames.p95)} / ${ms(p.frames.max)} ${r.heldToDisplay === false ? "(the frame's own cost: design §7's p95 ≤ 16.7 ms judges it)" : '(held to the display, so never below its refresh: design §7 judged by the dropped frames below at 60 Hz, by the uncapped run otherwise)'}`;
/** Bytes as MB (10^6), truncated to two places, with the exact count. */
const mb = (b) => (b === null || b === undefined ? '—' : `${t(b / 1e6)} MB (${b} B)`);

const rows = [
  ['Build commit; probe', (r) => `${r.buildCommit ?? '—'}; ${r.probe} ${r.mode}`],
  ['Browser; system; model', (r) => `${r.environment.browser ? `${r.environment.browser.name} ${r.environment.browser.version}` : '—'}; ${r.environment.os ?? '—'}; ${r.environment.model ?? '—'}`],
  [
    'GPU; CPU cores; device pixel ratio; viewport',
    (r) => `${r.environment.renderer}; ${get(r, 'environment.cpu.cores') ?? '—'}; ${t(r.environment.devicePixelRatio)}; ${r.environment.viewport.width} × ${r.environment.viewport.height}`,
  ],
  ['Frame interval at rest, before; after', (r) => `${ms(get(r, 'throttle.idleFrameMs'))}; ${ms(get(r, 'throttle.idleFrameAfterMs'))}`],
  ['Throttled (hidden, or slower at rest afterwards)', (r) => (r.throttle.throttled ? `yes: ${r.throttle.reasons.join('; ')}` : 'no')],
  ['16× playback from tick; the card open', (r) => `${get(r, 'playback.fromTick') ?? 3000}; ${get(r, 'playback.card') ?? '—'}`],
  ['Engine tick, WASM, 16× playback (mean / p95)', (r) => `${ms(get(r, 'playback.stepMs.mean'))} / ${ms(get(r, 'playback.stepMs.p95'))}`],
  ['Frame interval, 16× playback, Relief (p95 / worst)', (r) => (r.playback ? frameCell(r, r.playback) : '—')],
  ['Frame interval, 16× playback, Imagery (p95 / worst)', (r) => imagery(r, r.playbackImagery, (p) => frameCell(r, p))],
  [
    "Dropped frames, 16× playback, Relief; Imagery (share over 1.5 × at rest; at 60 Hz, none dropped is every frame within design §7's 16.7 ms)",
    (r) =>
      r.heldToDisplay === false
        ? '— (not held to the display)'
        : `${get(r, 'playback.droppedFrames') == null ? '—' : t(r.playback.droppedFrames, 3)}; ${imagery(r, r.playbackImagery, (p) => (p.droppedFrames == null ? '—' : t(p.droppedFrames, 3)))}`,
  ],
  ['Main-thread frame work, 16× playback, Relief (p95 / worst)', (r) => `${ms(get(r, 'playback.frameWorkMs.p95'))} / ${ms(get(r, 'playback.frameWorkMs.max'))}`],
  ['Main-thread frame work, 16× playback, Imagery (p95 / worst)', (r) => imagery(r, r.playbackImagery, (p) => `${ms(p.frameWorkMs.p95)} / ${ms(p.frameWorkMs.max)}`)],
  [
    'Long animation frames, 16× playback, Relief; Imagery (design §7: none over 50 ms)',
    (r) => `${loafs(r, get(r, 'playback.costs.longAnimationFrames'))}; ${imagery(r, r.playbackImagery, (p) => loafs(r, p.costs.longAnimationFrames))}`,
  ],
  ['Select (median / worst of 5)', (r) => pair(get(r, 'interaction.select'))],
  ['Lens switch (median / worst of 5)', (r) => pair(get(r, 'interaction.lens'))],
  ['Scrub, first frame shown (median / worst of 5)', (r) => pair(get(r, 'interaction.scrub.visible'))],
  ['Scrub, landed on the tick (median / worst of 5)', (r) => pair(get(r, 'interaction.scrub.landed'))],
  ['Command (median / worst of 5)', (r) => pair(get(r, 'interaction.command'))],
  ['List row hovered, its ring drawn on the map (median / worst of 5)', (r) => pair(get(r, 'interaction.listHover'))],
  ['List row clicked, its card shown (median / worst of 5)', (r) => pair(get(r, 'interaction.cardOpen'))],
  ['Jump to the next event, notice shown; landed on its tick (median / worst of 5)', (r) => `${pair(get(r, 'interaction.jump.visible'))}; ${pair(get(r, 'interaction.jump.landed'))}`],
  ['Fly to the selection (F), first frame moved; ended (median / worst of 5)', (r) => `${pair(get(r, 'interaction.fly.visible'))}; ${pair(get(r, 'interaction.fly.ended'))}`],
  ['First switch to Imagery: the drape fetched, decoded and drawn (reported apart)', (r) => imagery(r, get(r, 'interaction.basemapFirst'), ms)],
  ['Basemap switch, the next frame drawn (median / worst of 5; spec §8.2: visible ≤ 100 ms)', (r) => imagery(r, get(r, 'interaction.basemapSwitch'), pair)],
  [
    'Engine state to screen, 1×, first paint after the frame arrives (p50 / p95; least)',
    (r) => `${ms(get(r, 'stateToScreen.firstPaint.p50'))} / ${ms(get(r, 'stateToScreen.firstPaint.p95'))}; ${ms(get(r, 'stateToScreen.firstPaint.min'))}`,
  ],
  ['Engine state to screen, 1×, shown whole (p50 / p95)', (r) => `${ms(get(r, 'stateToScreen.wholePaint.p50'))} / ${ms(get(r, 'stateToScreen.wholePaint.p95'))}`],
  [
    'First frame on screen; time to interactive',
    (r) =>
      `${ms(get(r, 'load.firstFramePaintMs'))}; ${
        !has(r, 'longtask') ? 'not supported' : r.load.timeToInteractiveMs === null ? 'no 5 s without a long task within 20 s' : ms(r.load.timeToInteractiveMs)
      }`,
  ],
  [
    'Context ring at load: arrived; built; the long task that held it; long tasks in the second after; time to interactive at or after it',
    (r) => {
      const c = get(r, 'load.contextRing');
      if (c === undefined) return '—';
      if (c === null) return 'not arrived within the load watch';
      const tasks = !c.longTasksObserved
        ? 'not supported'
        : `${c.taskMs === null ? 'under 50 ms (no long task)' : ms(c.taskMs)}; ${c.laterTasksMs.length ? c.laterTasksMs.map(ms).join(', ') : 'none'}`;
      return `${ms(c.arrivedMs)}; ${ms(c.buildMs)}; ${tasks}; ${c.interactiveAfter === null ? '—' : c.interactiveAfter ? 'yes' : 'no'}`;
    },
  ],
  [
    "Default cold load, transferred, the worker's fetches included (total; by kind; design §7: ≤ 5 MB)",
    (r) => {
      const b = get(r, 'load.transferredBytes');
      if (!b) return '—';
      const kinds = Object.entries(b.byKind).map(([k, v]) => `${k} ${v}`).join(', ');
      // A warm cache is no cold load: said first, loudly (Task 10 review m-5).
      const warm = b.fromCache > 0 ? `WARM CACHE, NOT THE COLD LOAD: ${b.fromCache} resources from the cache; ` : '';
      return `${warm}${mb(b.total)}${b.rested ? '' : ' (the network had not rested)'}; ${kinds || 'none'}; imagery ${b.imagery}${b.leftOut?.length ? `; left out ${b.leftOut.join(', ')}` : ''}`;
    },
  ],
  [
    'Largest contentful paint (element)',
    (r) =>
      !has(r, 'largest-contentful-paint')
        ? 'not supported'
        : r.load.largestContentfulPaint
          ? `${ms(r.load.largestContentfulPaint.ms)} (${r.load.largestContentfulPaint.element})`
          : 'none',
  ],
  [
    'Cumulative layout shift, loading; whole visit',
    (r) => (has(r, 'layout-shift') ? `${t(get(r, 'load.cumulativeLayoutShift'), 4)}; ${t(r.cumulativeLayoutShiftWholeRun, 4)}` : 'not supported'),
  ],
  ['Seek ahead in the load window (sent after the first frame)', (r) => (r.loadSeek ? `${seek(r.loadSeek)} (at ${ms(r.loadSeek.sentAfterFirstFrameMs)})` : '—')],
  ["Run simulated to its end from the first frame, the probe's seeks included (full probe)", (r) => covered(get(r, 'lookahead.runSimulatedFromLoad'))],
  ['Look-ahead covers the run from the first frame, measured with no seek past its reach (light probe)', (r) => covered(get(r, 'lookahead.coverFromLoad'))],
  ['Look-ahead pace from the first frame; ESTIMATED cover from there', (r) => pace(get(r, 'lookahead.pace.fromLoad'))],
  ['Seek ahead right after an input', (r) => (r.seeksAfterInput ?? []).map(seek).join('; ') || '—'],
  ["Run simulated to its end from the last input, the probe's seek after it included (full probe)", (r) => covered(get(r, 'lookahead.runSimulatedAfterInput'))],
  ["Look-ahead pace once the input's seek landed; ESTIMATED cover from there", (r) => pace(get(r, 'lookahead.pace.afterInput'))],
  ['Seeks once the look-ahead has reached the end', (r) => (r.seeks ?? []).map(seek).join('; ') || '—'],
  ['Worker snapshots at the end (count; bytes of budget)', (r) => (r.memory ? `${r.memory.snapshots}; ${r.memory.snapshotBytes} of ${r.memory.budgetBytes}` : '—')],
  ['Worker WebAssembly memory, both engines, bytes', (r) => (r.memory ? String(r.memory.wasmBytes) : '—')],
  ['Store taking a frame, 16× (p95 / worst)', (r) => `${ms(get(r, 'playback.costs.receiveFrameMs.p95'))} / ${ms(get(r, 'playback.costs.receiveFrameMs.max'))}`],
  [
    'Label layer each frame, 16× (p95 / worst; updates timed of all)',
    (r) =>
      `${ms(get(r, 'playback.costs.labelUpdateMs.p95'))} / ${ms(get(r, 'playback.costs.labelUpdateMs.max'))}; ${get(r, 'playback.costs.labelUpdateMs.n') ?? '—'} of ${get(r, 'playback.costs.labelUpdates') ?? '—'}`,
  ],
  ['Label texts measured in the DOM, 16× (count; total)', (r) => `${get(r, 'playback.costs.labelTextsMeasured') ?? '—'}; ${ms(get(r, 'playback.costs.labelMeasureMs'))}`],
  [
    'Panel updates, 16× (p95 / worst; updates timed of all; design §7: p95 ≤ 2 ms)',
    (r) =>
      `${ms(get(r, 'playback.costs.panelUpdateMs.p95'))} / ${ms(get(r, 'playback.costs.panelUpdateMs.max'))}; ${get(r, 'playback.costs.panelUpdateMs.n') ?? '—'} of ${get(r, 'playback.costs.panelUpdates') ?? '—'}`,
  ],
];

console.log(`| Measure | ${runs.map((x) => x.name).join(' | ')} |`);
console.log(`|---|${runs.map(() => '---').join('|')}|`);
for (const [label, cell] of rows) {
  const cells = runs.map(({ r }) => {
    if (!r) return 'not measured';
    if (r.error) return label.startsWith('Build commit') ? `${r.buildCommit ?? '—'}; failed: ${r.error}` : '—';
    try {
      return cell(r);
    } catch {
      return '—';
    }
  });
  console.log(`| ${label} | ${cells.join(' | ')} |`);
}
