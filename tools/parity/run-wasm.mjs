#!/usr/bin/env node
// Runs a scenario in the WASM build and writes its per-tick digest stream. Also checks that
// resuming from a mid-run snapshot reproduces the digest of every later tick. The final digest
// alone is not enough: a restore that swaps drones' coverage grids diverges at once, but merging
// gossip takes the maximum, so the grids converge again by the end.
// Usage: node tools/parity/run-wasm.mjs --scenario FILE --seed N --ticks N [--inputs FILE] --out FILE
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { WasmSim } = require('../../crates/skein-wasm/pkg-node/skein_wasm.js');

function parse(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`bad argument ${argv[i]}`);
    out[argv[i].slice(2)] = argv[i + 1];
  }
  for (const k of ['scenario', 'seed', 'ticks', 'out']) if (!out[k]) throw new Error(`missing --${k}`);
  return out;
}

const a = parse(process.argv.slice(2));
const scenarioJson = readFileSync(a.scenario, 'utf8');
const scenario = JSON.parse(scenarioJson);
const base = dirname(a.scenario);
const headerPath = join(base, scenario.terrain);
const headerJson = readFileSync(headerPath, 'utf8');
const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
const roadsJson = readFileSync(join(base, scenario.roads), 'utf8');
const seed = BigInt(a.seed);
const ticks = Number(a.ticks);
const inputs = a.inputs ? JSON.parse(readFileSync(a.inputs, 'utf8')) : [];

const create = () => {
  const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, seed);
  for (const s of inputs) {
    if (Object.hasOwn(s, 'input') === Object.hasOwn(s, 'exercise')) {
      throw new Error('an input-log entry needs exactly one of input or exercise');
    }
    if (Object.hasOwn(s, 'exercise')) sim.scheduleExercise(BigInt(s.tick), JSON.stringify(s.exercise));
    else sim.scheduleInput(BigInt(s.tick), JSON.stringify(s.input));
  }
  return sim;
};

const sim = create();
const mid = Math.floor(ticks / 2);
const digests = [];
let snapshot = null;
for (let i = 1; i <= ticks; i++) {
  sim.step();
  digests.push(sim.digestHex());
  if (i === mid) snapshot = sim.snapshot();
}
if (snapshot) {
  const resumed = new WasmSim(scenarioJson, headerJson, heights, roadsJson, seed);
  resumed.loadSnapshot(snapshot);
  for (let i = mid + 1; i <= ticks; i++) {
    resumed.step();
    const d = resumed.digestHex();
    if (d !== digests[i - 1]) {
      console.error(`restore mismatch at tick ${i} (resumed at ${mid}): ${d} vs ${digests[i - 1]}`);
      process.exit(1);
    }
  }
}
writeFileSync(a.out, JSON.stringify({ scenario: sim.scenarioName(), seed: a.seed, ticks, digests }));
