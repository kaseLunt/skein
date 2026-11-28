#!/usr/bin/env node
// Pre-bakes deterministic binary checkpoints (web/tour/step-1.bin .. step-5.bin) for each guided tour step
// so opening ?tour=1..5 seeks directly to step.start in milliseconds with bit-exact engine parity.
//
// Run from repo root: node tools/tour/build-checkpoints.mjs

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initSync, WasmSim } from '../../web/src/wasm/pkg/skein_wasm.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = join(ROOT, 'web', 'tour');
const HZ = 10;

// Mirrors web/src/guide/steps.ts (verified against docs/perf/tour/scenes.json by web/src/guide/steps.test.ts).
const STRANDED_INPUTS = JSON.parse(readFileSync(join(ROOT, 'scenarios/inputs/stranded-order.json'), 'utf8'));

const TOUR_STEPS = [
  { step: 1, scenario: '/valley-watch.json', seed: 1n, start: 363, inputs: [] },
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

const wasmBytes = readFileSync(join(ROOT, 'web', 'src', 'wasm', 'pkg', 'skein_wasm_bg.wasm'));
initSync({ module: wasmBytes });
const engineVersion = WasmSim.engineVersion();
mkdirSync(OUT_DIR, { recursive: true });

let totalBytes = 0;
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
  writeFileSync(outPath, bin);
  totalBytes += bin.byteLength;
  const elapsedMs = Math.round(performance.now() - t0);
  console.log(
    `step-${s.step}.bin: ${s.scenario} seed=${s.seed} tick=${targetTick} ` +
      `raw=${(rawSnapshot.byteLength / 1024).toFixed(1)}KB -> bin=${(bin.byteLength / 1024).toFixed(1)}KB ` +
      `events=${events.length} digest=${expectedDigest.slice(0, 12)} (${elapsedMs}ms)`,
  );
}
console.log(`Built ${TOUR_STEPS.length} checkpoints (${(totalBytes / 1024).toFixed(1)} KB total) for engine ${engineVersion}.`);
