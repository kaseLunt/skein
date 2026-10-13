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
const start = performance.now();
for (let done = 0; done < ticks; done += 100) {
  const n = Math.min(100, ticks - done);
  const t = performance.now();
  sim.stepN(n);
  worstWindowMs = Math.max(worstWindowMs, (performance.now() - t) / n);
  const s0 = performance.now();
  peakTracks = Math.max(peakTracks, sim.operatorTracks().length / strides.track);
  frameBytes.contact = Math.max(frameBytes.contact, sim.contact().byteLength);
  frameBytes.radioLinks = Math.max(frameBytes.radioLinks, sim.radioLinks().byteLength);
  frameBytes.mesh = Math.max(frameBytes.mesh, sim.mesh().byteLength);
  sampleMs += performance.now() - s0;
}
const meanTickMs = (performance.now() - start - sampleMs) / ticks;
// The mean of ten snapshots, and of ten restores, of the final state.
const REPEAT = 10;
let snapshot = sim.snapshot();
let t = performance.now();
for (let i = 0; i < REPEAT; i++) snapshot = sim.snapshot();
const snapshotMs = (performance.now() - t) / REPEAT;
t = performance.now();
for (let i = 0; i < REPEAT; i++) sim.loadSnapshot(snapshot);
const loadSnapshotMs = (performance.now() - t) / REPEAT;
const snapshotBytes = snapshot.length;
const trailBytes = sim.trails().length * 4;
console.log(JSON.stringify({ scenario: sim.scenarioName(), ticks, meanTickMs, worstWindowMs, snapshotBytes, snapshotMs, loadSnapshotMs, peakTracks, trailBytes, frameBytes }));
