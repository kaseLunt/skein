#!/usr/bin/env node
// bench-links in Node's WASM (M2 spec §3.5): each link-budget method's cost over the fleet and the
// station, as ms per round, µs per pair, and ms per tick at a 1 s and a 2 s refresh. Build the Node
// package first (the wasm-pack line of tools/parity/parity.sh).
// Usage: node tools/perf/bench-links.mjs SCENARIO [SEED] [AT_TICK]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { WasmSim } = require('../../crates/skein-wasm/pkg-node/skein_wasm.js');

const path = process.argv[2];
if (!path) throw new Error('usage: node tools/perf/bench-links.mjs SCENARIO [SEED] [AT_TICK]');
const seed = BigInt(process.argv[3] ?? '1');
const scenarioJson = readFileSync(path, 'utf8');
const scenario = JSON.parse(scenarioJson);
const headerPath = join(dirname(path), scenario.terrain);
const headerJson = readFileSync(headerPath, 'utf8');
const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
const roadsJson = readFileSync(join(dirname(path), scenario.roads), 'utf8');

const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, seed);
sim.stepN(Number(process.argv[4] ?? '3000'));
const nodes = sim.droneCount() + 1;
const pairs = (nodes * (nodes - 1)) / 2;
const half = JSON.parse(headerJson).cell_m / 2;
const ROUNDS = 20;
const methods = [['lineOfSight', 0, half, 2], ['knifeEdgeMarch', 1, half, 2], ['knifeEdgeProfile10', 2, 10, 2], ['knifeEdgeProfile20', 2, 20, 2], ['knifeEdgeProfile20Cull0', 2, 20, 0]];
const out = {};
for (const [name, method, step, cull] of methods) {
  sim.benchLinkRound(method, step, cull);
  const t = performance.now();
  let sum = 0;
  for (let i = 0; i < ROUNDS; i++) sum += sim.benchLinkRound(method, step, cull);
  const roundMs = (performance.now() - t) / ROUNDS;
  out[name] = { roundMs, pairUs: (roundMs * 1000) / pairs, perTickMsAt1s: roundMs / 10, perTickMsAt2s: roundMs / 20, sum };
}
console.log(JSON.stringify({ scenario: sim.scenarioName(), nodes, pairs, rounds: ROUNDS, methods: out }, null, 2));
