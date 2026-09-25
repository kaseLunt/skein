#!/usr/bin/env node
// WASM engine-tick cost and snapshot size for one scenario, run in Node without rendering (spec
// §8.2 "Engine tick, WASM"). Build the Node package first (bash tools/parity/parity.sh does).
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
const ticks = Math.round(scenario.duration_s * 10);
let worstWindowMs = 0;
const start = performance.now();
for (let done = 0; done < ticks; done += 100) {
  const n = Math.min(100, ticks - done);
  const t = performance.now();
  sim.stepN(n);
  worstWindowMs = Math.max(worstWindowMs, (performance.now() - t) / n);
}
const meanTickMs = (performance.now() - start) / ticks;
const snapshotBytes = sim.snapshot().length;
console.log(JSON.stringify({ scenario: sim.scenarioName(), ticks, meanTickMs, worstWindowMs, snapshotBytes }));
