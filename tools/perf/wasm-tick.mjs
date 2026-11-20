#!/usr/bin/env node
// WASM engine-tick cost, and the size and cost of a snapshot at the run's end, for one scenario,
// run in Node without rendering (spec §8.2 "Engine tick, WASM"; the worker takes a snapshot every
// 100 ticks and restores one on every seek). Build the Node package first (bash
// tools/parity/parity.sh does). It also logs the most operator tracks at once (`peakTracks`,
// sampled every 100 ticks, outside the timed mean), the trail layer's size at the end
// (`trailBytes`, M1.5 notes §2.2), and the largest CONTACT, RADIO_LINK and MESH layers the worker
// posts with a frame (`frameBytes`, M2a: sampled every 100 ticks, outside the timed mean).
// Usage: node tools/perf/wasm-tick.mjs SCENARIO [SEED]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { WasmSim } = require('../../crates/skein-wasm/pkg-node/skein_wasm.js');

const path = process.argv[2];
if (!path) throw new Error('usage: node tools/perf/wasm-tick.mjs SCENARIO [SEED]');
const seed = BigInt(process.argv[3] ?? '1');
const scenarioJson = readFileSync(path, 'utf8');
const scenario = JSON.parse(scenarioJson);
const headerPath = join(dirname(path), scenario.terrain);
const headerJson = readFileSync(headerPath, 'utf8');
const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
const roadsJson = readFileSync(join(dirname(path), scenario.roads), 'utf8');

const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, seed);
const strides = JSON.parse(WasmSim.frameStrides());
let peakTracks = 0;
// The frame layers M2a adds (M2 spec §9, §12): the largest of each over the run, in bytes (4 a float).
const frameBytes = { contact: 0, radioLinks: 0, mesh: 0 };
let sampleMs = 0;
const ticks = Math.round(scenario.duration_s * 10);
let worstWindowMs = 0;
let sourceOnMs = 0;
let sourceOnTicks = 0;
let sourceOnSnapshot = null;
const measureSnapshot = () => {
  const repeat = 10;
  let snapshot = sim.snapshot();
  let t = performance.now();
  for (let i = 0; i < repeat; i++) snapshot = sim.snapshot();
  const snapshotMs = (performance.now() - t) / repeat;
  t = performance.now();
  for (let i = 0; i < repeat; i++) sim.loadSnapshot(snapshot);
  return { snapshotBytes: snapshot.length, snapshotMs, loadSnapshotMs: (performance.now() - t) / repeat };
};
// End batches before scripted source transitions, so the source-on mean excludes quiet ticks.
// A window is half open in tick space; stepN after `done` begins at done + 1.
const windows = (scenario.jammers ?? []).flatMap((source) => source.on)
  .map(([a, b]) => [Math.round(a * 10), Math.round(b * 10)]);
const boundaries = [...new Set(windows.flatMap(([a, b]) => [a - 1, b - 1]))]
  .filter((tick) => tick > 0 && tick < ticks).sort((a, b) => a - b);
const start = performance.now();
for (let done = 0; done < ticks;) {
  const boundary = boundaries.find((tick) => tick > done) ?? ticks;
  const n = Math.min(100, boundary - done);
  const t = performance.now();
  sim.stepN(n);
  const elapsed = performance.now() - t;
  worstWindowMs = Math.max(worstWindowMs, elapsed / n);
  if (windows.some(([a, b]) => a <= done + 1 && done + 1 < b)) {
    sourceOnMs += elapsed;
    sourceOnTicks += n;
  }
  const s0 = performance.now();
  peakTracks = Math.max(peakTracks, sim.operatorTracks().length / strides.track);
  frameBytes.contact = Math.max(frameBytes.contact, sim.contact().byteLength);
  frameBytes.radioLinks = Math.max(frameBytes.radioLinks, sim.radioLinks().byteLength);
  frameBytes.mesh = Math.max(frameBytes.mesh, sim.mesh().byteLength);
  // Measure the first active window near its midpoint, outside both tick timings. Restoring the
  // same state also exercises the path-cache reconstruction while a source is active.
  if (sourceOnSnapshot === null && windows.some(([a, b]) => done + n >= Math.floor((a + b) / 2) && done + n < b)) {
    sourceOnSnapshot = { tick: done + n, mesh: Array.from(sim.mesh()), ...measureSnapshot() };
  }
  sampleMs += performance.now() - s0;
  done += n;
}
const meanTickMs = (performance.now() - start - sampleMs) / ticks;
// The mean of ten snapshots, and of ten restores, of the final state.
const finalSnapshot = measureSnapshot();
const trailBytes = sim.trails().length * 4;
const sourceOnMeanTickMs = sourceOnTicks ? sourceOnMs / sourceOnTicks : null;
console.log(JSON.stringify({ scenario: sim.scenarioName(), ticks, meanTickMs, sourceOnTicks, sourceOnMeanTickMs, worstWindowMs, ...finalSnapshot, sourceOnSnapshot, peakTracks, trailBytes, frameBytes }));
