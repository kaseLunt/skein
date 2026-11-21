#!/usr/bin/env node
// The WASM engine tick as the best of several runs of tools/perf/wasm-tick.mjs, with the machine's
// load recorded beside it. A single-threaded Node run on a many-core machine is slowed by other
// load and never sped up, so the lowest mean of repeated runs is the estimate; the median and the
// load say how far the machine was from quiet. The browser probes' interference guard
// (tools/perf/m2b-process-guard.ps1) is not applied: it was written for GPU-bound browser runs.
// Per scenario, a batch: wait until the machine's total CPU, the mean of five one-second samples,
// is under --cpu-under percent (at most --wait-min minutes of waiting over all the batches, then
// run anyway and say so), then run
// wasm-tick.mjs --runs times, sampling the total CPU each second of each run (the run's own core
// included). Build the Node package first (bash tools/parity/parity.sh does).
// Exits 1 if a scenario's best mean tick is over --gate-ms.
// Usage: node tools/perf/wasm-tick-best.mjs [--runs 5] [--cpu-under 30] [--wait-min 45]
//          [--gate-ms 3.0] --out FILE SCENARIO...
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const runs = Number(opt('runs', '5'));
const cpuUnder = Number(opt('cpu-under', '30'));
const waitMin = Number(opt('wait-min', '45'));
const gateMs = Number(opt('gate-ms', '3.0'));
const out = opt('out', null);
if (!out || args.length === 0 || !(runs >= 1)) {
  throw new Error('usage: node tools/perf/wasm-tick-best.mjs [--runs 5] [--cpu-under 30] [--wait-min 45] [--gate-ms 3.0] --out FILE SCENARIO...');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round = (x, places) => Number(x.toFixed(places));
/// The machine's processor times, summed over its logical processors: [busy, total] in ms.
const times = () =>
  cpus().reduce(
    ([busy, total], c) => {
      const all = c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle;
      return [busy + all - c.times.idle, total + all];
    },
    [0, 0],
  );
/// Total CPU over the next `ms`, percent of every logical processor.
const cpuOver = async (ms) => {
  const [b0, t0] = times();
  await sleep(ms);
  const [b1, t1] = times();
  return t1 > t0 ? (100 * (b1 - b0)) / (t1 - t0) : 0;
};
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
/// Five one-second samples of total CPU.
const fiveSamples = async () => {
  const samples = [];
  for (let i = 0; i < 5; i++) samples.push(round(await cpuOver(1000), 1));
  return samples;
};

/// One run of wasm-tick.mjs: its JSON, and the total CPU each second while it ran.
const oneRun = (scenario) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, 'tools', 'perf', 'wasm-tick.mjs'), scenario], { cwd: root });
    let stdout = '';
    let stderr = '';
    const during = [];
    let last = times();
    const timer = setInterval(() => {
      const now = times();
      if (now[1] > last[1]) during.push((100 * (now[0] - last[0])) / (now[1] - last[1]));
      last = now;
    }, 1000);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => {
      clearInterval(timer);
      if (code !== 0) reject(new Error(`wasm-tick.mjs ${scenario} exited ${code}: ${stderr}`));
      else resolve({ measurement: JSON.parse(stdout), during });
    });
  });

const entries = [];
// The waiting left, over all the batches.
let waitLeftMs = waitMin * 60_000;
for (const scenario of args) {
  // The batch waits for a machine under the limit, or until the waiting is used up.
  let before = await fiveSamples();
  const waitStart = Date.now();
  while (mean(before) >= cpuUnder && waitLeftMs > 0) {
    console.error(`${scenario}: total CPU ${round(mean(before), 1)} %, waiting for under ${cpuUnder} % (${Math.round(waitLeftMs / 60_000)} min left)`);
    const t = Date.now();
    await sleep(25_000);
    before = await fiveSamples();
    waitLeftMs -= Date.now() - t;
  }
  const waitedS = Math.round((Date.now() - waitStart) / 1000);
  const batch = [];
  for (let i = 0; i < runs; i++) {
    const { measurement, during } = await oneRun(scenario);
    batch.push({ measurement, cpu: during });
    console.error(`${scenario} run ${i + 1}: mean tick ${measurement.meanTickMs.toFixed(3)} ms, total CPU ${round(mean(during), 1)} %`);
  }
  const means = batch.map((r) => r.measurement.meanTickMs);
  const sorted = [...means].sort((a, b) => a - b);
  const best = batch[means.indexOf(sorted[0])];
  entries.push({
    scenario_path: scenario,
    // The gate's figure: the best run's mean tick.
    meanTickMs: sorted[0],
    medianMeanTickMs: sorted[Math.floor(sorted.length / 2)],
    worstMeanTickMs: sorted[sorted.length - 1],
    gate: { limit_ms: gateMs, passed: sorted[0] <= gateMs },
    ambient: {
      cpu_under_percent: cpuUnder,
      before_batch_percent: before,
      before_batch_mean_percent: round(mean(before), 1),
      under_the_limit: mean(before) < cpuUnder,
      waited_s: waitedS,
    },
    runs: batch.map((r) => ({
      meanTickMs: r.measurement.meanTickMs,
      sourceOnMeanTickMs: r.measurement.sourceOnMeanTickMs,
      worstWindowMs: r.measurement.worstWindowMs,
      snapshotMs: r.measurement.snapshotMs,
      loadSnapshotMs: r.measurement.loadSnapshotMs,
      cpu_during_mean_percent: round(mean(r.cpu), 1),
      cpu_during_max_percent: round(Math.max(...r.cpu), 1),
    })),
    // The best run's whole output (tools/perf/wasm-tick.mjs).
    measurement: best.measurement,
  });
}

const wasm = readFileSync(join(root, 'crates', 'skein-wasm', 'pkg-node', 'skein_wasm_bg.wasm'));
const report = {
  about:
    `The WASM engine tick in Node (tools/perf/wasm-tick.mjs), each scenario the best of ${runs} runs ` +
    '(tools/perf/wasm-tick-best.mjs): meanTickMs is the lowest run\'s mean over the whole run, medianMeanTickMs the ' +
    'median run\'s. Total CPU is the share of every logical processor busy, from os.cpus(): five one-second samples ' +
    'before each batch, and one a second during each run, the run\'s own core included.',
  node_version: process.version,
  wasm_sha256: createHash('sha256').update(wasm).digest('hex'),
  cpu: { name: cpus()[0].model.trim(), logical_processors: cpus().length },
  entries,
};
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.error(`wrote ${out}`);
const over = entries.filter((e) => !e.gate.passed);
if (over.length) {
  console.error(`over ${gateMs} ms: ${over.map((e) => `${e.scenario_path} ${e.meanTickMs.toFixed(3)}`).join(', ')}`);
  process.exit(1);
}
