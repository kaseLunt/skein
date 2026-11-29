#!/usr/bin/env node
// Pre-bakes deterministic binary checkpoints (web/tour/step-1.bin .. step-5.bin) for each guided tour step
// so opening ?tour=1..5 seeks directly to step.start in milliseconds with bit-exact engine parity.
//
// A checkpoint is the engine's state at a step's start, and the page takes it in place of simulating to there
// (web/src/worker/sim.worker.ts). The page checks the file's scenario, seed, inputs and engine version against the step
// it opens, and simulates from the start when one differs. It cannot check the engine's behaviour: the version string
// does not change with it, so a file baked before a change of behaviour would be taken, and the step would open on a
// state today's engine never reaches. `--check` is what holds that: it builds every checkpoint again and fails when a
// committed file differs by a byte. Run it after any change of behaviour, as the scenes' search is (tools/tour/scenes.mjs).
//
// Build the Node package first (`bash tools/parity/parity.sh` does). From the repository's root:
//   node tools/tour/build-checkpoints.mjs           build, and rewrite web/tour/step-*.bin
//   node tools/tour/build-checkpoints.mjs --check   build, and fail if a committed file differs

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = join(ROOT, 'web', 'tour');
const HZ = 10;
// The Node build of the engine, the one the scenes are searched on: the same crate as the page's, so the same state bytes.
const { WasmSim } = createRequire(import.meta.url)(join(ROOT, 'crates/skein-wasm/pkg-node/skein_wasm.js'));

const STRANDED_INPUTS = JSON.parse(readFileSync(join(ROOT, 'scenarios/inputs/stranded-order.json'), 'utf8'));

// Each step's scene as web/src/guide/steps.ts has it: its scenario, seed, start and inputs. A copy, and held to the
// steps: web/src/worker/tourCheckpoint.test.ts reads these five lines and fails when one differs from `STEPS`, as it does
// when a committed file's header differs. So a step that moves is followed here, and the files are built again.
const TOUR_STEPS = [
  { step: 1, scenario: '/valley-watch.json', seed: 7n, start: 434, inputs: [] },
  { step: 2, scenario: '/valley-watch.json', seed: 5n, start: 266, inputs: [] },
  { step: 3, scenario: '/valley-watch-contested.json', seed: 1n, start: 288, inputs: [] },
  { step: 4, scenario: '/cut-off.json', seed: 1n, start: 255, inputs: [] },
  { step: 5, scenario: '/stranded.json', seed: 1n, start: 17, inputs: STRANDED_INPUTS },
];

/** Exact mirror of web/src/worker/snapshotCodec.ts `packSnapshot`. */
function packSnapshot(input) {
  const raw = () => ({ bytes: new Uint8Array(input), packed: false });
  if (input.length < 8) return raw();
  const output = new Uint8Array(input.length + Math.ceil(input.length / 128) + 4);
  new DataView(output.buffer).setUint32(0, input.length, true);
  const table = new Int32Array(65536).fill(-1);
  const hash = (p) => Math.imul(input[p] | (input[p + 1] << 8) | (input[p + 2] << 16) | (input[p + 3] << 24), 0x9e3779b1) >>> 16;
  let position = 0;
  let literalStart = 0;
  let written = 4;
  const literals = (end) => {
    while (literalStart < end) {
      const length = Math.min(128, end - literalStart);
      output[written++] = length - 1;
      output.set(input.subarray(literalStart, literalStart + length), written);
      written += length;
      literalStart += length;
    }
  };
  while (position + 4 <= input.length) {
    const key = hash(position);
    const previous = table[key];
    table[key] = position;
    let length = 0;
    if (previous >= 0 && position - previous <= 65535) {
      const limit = Math.min(131, input.length - position);
      while (length < limit && input[previous + length] === input[position + length]) length++;
    }
    if (length < 4) {
      position++;
      continue;
    }
    literals(position);
    const distance = position - previous;
    output[written++] = 128 + length - 4;
    output[written++] = distance & 255;
    output[written++] = distance >>> 8;
    position += length;
    literalStart = position;
  }
  literals(input.length);
  return written < input.length ? { bytes: output.slice(0, written), packed: true } : raw();
}

/** Exact mirror of web/src/worker/snapshotCodec.ts `unpackSnapshot`. */
function unpackSnapshot(snapshot) {
  const input = snapshot.bytes;
  if (!snapshot.packed) return new Uint8Array(input);
  const size = new DataView(input.buffer, input.byteOffset, input.byteLength).getUint32(0, true);
  const output = new Uint8Array(size);
  let read = 4;
  let written = 0;
  while (read < input.length) {
    const control = input[read++];
    if (control < 128) {
      const length = control + 1;
      output.set(input.subarray(read, read + length), written);
      read += length;
      written += length;
    } else {
      const length = control - 128 + 4;
      const distance = input[read++] | (input[read++] << 8);
      for (let n = 0; n < length; n++) {
        output[written] = output[written - distance];
        written++;
      }
    }
  }
  if (written !== size) throw new Error('unpacked snapshot size mismatch');
  return output;
}

/** Exact mirror of web/src/worker/tourCheckpoint.ts `encodeCheckpoint`. */
function encodeCheckpoint(meta, snapshot) {
  const header = {
    version: 1,
    engineVersion: meta.engineVersion,
    scenario: meta.scenario,
    seed: meta.seed,
    tick: meta.tick,
    packed: snapshot.packed,
    events: meta.events,
    ...(meta.inputs && meta.inputs.length > 0 ? { inputs: meta.inputs } : {}),
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(8 + headerBytes.byteLength + snapshot.bytes.byteLength);
  out.set([0x53, 0x4b, 0x43, 0x50], 0); // 'SKCP'
  new DataView(out.buffer).setUint32(4, headerBytes.byteLength, true);
  out.set(headerBytes, 8);
  out.set(snapshot.bytes, 8 + headerBytes.byteLength);
  return out;
}

function openSim(scenarioRel, seed, inputs) {
  const scenarioPath = join(ROOT, 'scenarios', scenarioRel.replace(/^\//, ''));
  const scenarioJson = readFileSync(scenarioPath, 'utf8');
  const scenario = JSON.parse(scenarioJson);
  const headerPath = join(dirname(scenarioPath), scenario.terrain);
  const headerJson = readFileSync(headerPath, 'utf8');
  const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
  const roadsJson = readFileSync(join(dirname(scenarioPath), scenario.roads), 'utf8');
  const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, seed);
  for (const entry of inputs) {
    if ('input' in entry) sim.scheduleInput(BigInt(entry.tick), JSON.stringify(entry.input));
    else if ('exercise' in entry) sim.scheduleExercise(BigInt(entry.tick), JSON.stringify(entry.exercise));
  }
  return sim;
}

const engineVersion = WasmSim.engineVersion();
const check = process.argv.includes('--check');
if (!check) mkdirSync(OUT_DIR, { recursive: true });

let totalBytes = 0;
/** With `--check`: the steps whose committed file is missing or differs from the one just built. */
const stale = [];
for (const s of TOUR_STEPS) {
  const t0 = performance.now();
  const targetTick = Math.round(s.start * HZ);
  const sim = openSim(s.scenario, s.seed, s.inputs);
  const events = [];
  for (let t = 0; t < targetTick; t++) {
    sim.step();
    if ((t + 1) % 500 === 0 || t + 1 === targetTick) {
      const drained = JSON.parse(sim.drainEventsJson());
      for (const e of drained) events.push(e);
    }
  }
  for (const entry of s.inputs) {
    if ('exercise' in entry && entry.tick > 0 && entry.tick <= targetTick) {
      events.push({ tick: entry.tick, kind: { ExerciseInput: entry.exercise } });
    }
  }
  events.sort((a, b) => a.tick - b.tick);

  const rawSnapshot = sim.snapshot();
  const expectedDigest = sim.digestHex();
  const packed = packSnapshot(rawSnapshot);

  // Verify bit-exact parity when restoring the unpacked snapshot into a fresh engine.
  const verify = openSim(s.scenario, s.seed, s.inputs);
  verify.loadSnapshot(unpackSnapshot(packed));
  const restoredDigest = verify.digestHex();
  if (restoredDigest !== expectedDigest || Number(verify.tick()) !== targetTick) {
    throw new Error(`Step ${s.step} parity failed: expected ${expectedDigest} @ ${targetTick}, got ${restoredDigest} @ ${verify.tick()}`);
  }
  sim.free();
  verify.free();

  const bin = encodeCheckpoint(
    {
      engineVersion,
      scenario: s.scenario,
      seed: String(s.seed),
      tick: targetTick,
      events,
      inputs: s.inputs,
    },
    packed,
  );
  const outPath = join(OUT_DIR, `step-${s.step}.bin`);
  if (check) {
    let committed = null;
    try {
      committed = readFileSync(outPath);
    } catch {
      // Missing: out of date.
    }
    if (committed === null || Buffer.compare(committed, bin) !== 0) stale.push(`step-${s.step}.bin`);
  } else {
    writeFileSync(outPath, bin);
  }
  totalBytes += bin.byteLength;
  const elapsedMs = Math.round(performance.now() - t0);
  console.log(
    `step-${s.step}.bin: ${s.scenario} seed=${s.seed} tick=${targetTick} ` +
      `raw=${(rawSnapshot.byteLength / 1024).toFixed(1)}KB -> bin=${(bin.byteLength / 1024).toFixed(1)}KB ` +
      `events=${events.length} digest=${expectedDigest.slice(0, 12)} (${elapsedMs}ms)`,
  );
}
if (check && stale.length > 0) {
  console.error(`${OUT_DIR}: ${stale.join(', ')} ${stale.length === 1 ? 'is' : 'are'} not what this code builds: a step or the engine's behaviour has changed since. Run node tools/tour/build-checkpoints.mjs and commit the files`);
  process.exit(1);
}
console.log(`${check ? 'Checked' : 'Built'} ${TOUR_STEPS.length} checkpoints (${(totalBytes / 1024).toFixed(1)} KB total) for engine ${engineVersion}${check ? ': the committed files are what this code builds' : ''}.`);
