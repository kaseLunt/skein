#!/usr/bin/env node
// Why decentralized (design note docs/specs/2026-11-22-why-decentralized.md): custody under the decentralized team and
// under a central controller with fallback, as the share of the run in which the network is disrupted grows. Committed
// as docs/perf/why-decentralized/sweep.json and its chart, sweep.svg. Nothing here is timed, so the files are the same
// on every machine.
// - The baseline check first: Valley Watch on the ideal channel, seeds 1–20, both arms, paired. If the central arm
//   loses there by more than two standard errors the script stops: a baseline that loses with a perfect network is
//   suspect, and nothing else is measured on it.
// - The sweep: two families, five steps each (the note's table). Each step's scenario is written under
//   target/why-decentralized/ from the committed one, only its window changed, and run in both arms on the same seeds
//   (skein run, and skein run --allocation central). Seeds 1–20; a step whose paired difference is then within two
//   standard errors of zero is run on seeds 21–60 as well, once.
// - Custody is the evaluator's, against the truth, in both arms.
//   node tools/metrics/why-decentralized.mjs           rewrite the readings and the chart
//   node tools/metrics/why-decentralized.mjs --check   fail if a committed file is out of date
//   node tools/metrics/why-decentralized.mjs --chart   draw the chart again from the committed readings, running nothing
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  FAMILIES, SEEDS, SEEDS_EXTENDED, baselineReading, chart, differences, fail, familyReading, pointFigures, runFigures,
  signChanges, stepScenario,
} from './why-decentralized-lib.mjs';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const OUT = 'docs/perf/why-decentralized/sweep.json';
const SVG = 'docs/perf/why-decentralized/sweep.svg';
const STEPS = 'target/why-decentralized';
const BASELINE = 'scenarios/valley-watch.json';
const check = process.argv[2] === '--check';
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
if (process.argv[2] === '--chart') {
  writeFileSync(SVG, chart(read(OUT)));
  console.log(`wrote ${SVG}`);
  process.exit(0);
}
execFileSync('cargo', ['build', '--release', '-p', 'skein-cli'], { stdio: 'inherit' });
const SKEIN = join('target', 'release', 'skein');

// One `skein run` a core, less two: each is one thread.
const workers = Math.max(1, availableParallelism() - 2);
let running = 0;
const waiting = [];
async function skein(...args) {
  if (running >= workers) await new Promise((go) => waiting.push(go));
  running += 1;
  try {
    return JSON.parse((await promisify(execFile)(SKEIN, args, { maxBuffer: 1 << 28 })).stdout);
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

const ARMS = { decentralized: [], central: ['--allocation', 'central'] };
/// Both arms of `scenario` on seeds `from..=to`, each arm's runs in seed order.
async function arms(scenario, from, to) {
  const seeds = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const one = async (arm, flags) => {
    const runs = await Promise.all(seeds.map((seed) => skein('run', '--scenario', scenario, '--seed', String(seed), ...flags)));
    for (const r of runs) {
      const want = arm === 'central' ? 'allocation central' : undefined;
      if (r.arm !== want) fail(`${scenario}: the ${arm} run is named ${r.arm}`);
    }
    return runs.map(runFigures);
  };
  const [decentralized, central] = await Promise.all(Object.entries(ARMS).map(([arm, flags]) => one(arm, flags)));
  return { decentralized, central };
}

// 1. The baseline check.
const base = await arms(BASELINE, 1, SEEDS);
const baseline = { scenario: BASELINE, ...pointFigures(base.decentralized, base.central) };
const lost = baseline.decentralized_minus_central.mean > 2 * baseline.decentralized_minus_central.standard_error;
console.log(baselineReading(baseline));
if (lost) {
  fail('the central arm loses on the ideal channel by more than two standard errors: find out why before the sweep');
}

// 2. The sweep.
mkdirSync(STEPS, { recursive: true });
const families = [];
for (const f of FAMILIES) {
  const committed = read(f.scenario);
  const points = [];
  for (const d of f.steps) {
    const step = stepScenario(f, committed, d, '../../scenarios/');
    // Only the window differs from the committed scenario (and the two paths, which point at the same files).
    const moved = differences(committed, step).filter((p) => p !== 'terrain' && p !== 'roads');
    const end = f.window === 'link_cuts' ? 'link_cuts[0].to_s' : 'jammers[0].on[0][1]';
    const window = [d === 0 ? f.window === 'link_cuts' ? 'link_cuts' : 'jammers[0].on' : end];
    if (JSON.stringify(moved) !== JSON.stringify(d === f.committed ? [] : window)) fail(`${f.family} d = ${d}: the step moves ${moved}`);
    const path = `${STEPS}/${f.key}-d${d}.json`;
    writeFileSync(path, `${JSON.stringify(step, null, 2)}\n`);
    let runs = await arms(path, 1, SEEDS);
    if (d === f.committed) {
      // The committed step is the committed scenario: seed 1's digest is the committed summary's.
      const digest = read(f.summary).final_digest;
      if (runs.decentralized[0].final_digest !== digest) fail(`${f.family} d = ${d}: seed 1 is not ${f.summary}'s run`);
    }
    if (pointFigures(runs.decentralized, runs.central).within_two_standard_errors) {
      const more = await arms(path, SEEDS + 1, SEEDS_EXTENDED);
      runs = { decentralized: [...runs.decentralized, ...more.decentralized], central: [...runs.central, ...more.central] };
    }
    const lasts = d === 0 ? null : [f.from_s, f.from_s + d];
    const point = { disrupted_s: d, share_of_run: d / f.run_s, committed_scenario: d === f.committed, ...pointFigures(runs.decentralized, runs.central, lasts) };
    points.push(point);
    const delta = point.decentralized_minus_central;
    console.log(`${f.family} d = ${d}: ${point.custody.decentralized.toFixed(4)} against ${point.custody.central.toFixed(4)}, ${delta.mean.toFixed(4)} ± ${delta.standard_error.toFixed(4)} over ${point.seeds[1]} seeds`);
  }
  const family = { family: f.family, scenario: f.scenario, what: f.what, run_s: f.run_s, from_s: f.from_s, points, sign_changes: signChanges(points, f.run_s) };
  families.push({ ...family, reading: familyReading(family) });
}

const sweep = {
  about:
    'Custody under the decentralized team (each scenario as written) and under a central controller with fallback ' +
    '(--allocation central), from tools/metrics/why-decentralized.mjs at the commit that holds this file; the design ' +
    'is docs/specs/2026-11-22-why-decentralized.md. Each step is the committed scenario with only its window ' +
    'changed, run in both arms on the same seeds. Custody is the share of vehicle-ticks held under the M1 rule, by ' +
    'the evaluator against the truth. decentralized_minus_central is the paired difference per seed: its mean, its ' +
    'standard error, and the seeds where the decentralized team is lower, equal and higher. in_window is the same ' +
    'over the seconds the disruption lasts alone, from each run\'s custody per 10 s. A step within two ' +
    `standard errors of zero over seeds 1–${SEEDS} is run on seeds 1–${SEEDS_EXTENDED}. bytes_per_drone_second is every ` +
    'message sent by every node, the station included, as encoded, over the fleet\'s size and the run\'s length; ' +
    'station_bytes_per_second is the station\'s own. A message is counted once, where it is sent: a relayed copy ' +
    'is not counted, in either arm.',
  baseline: { ...baseline, reading: baselineReading(baseline) },
  families,
};

const files = [[OUT, `${JSON.stringify(sweep, null, 2)}\n`], [SVG, chart(sweep)]];
let stale = false;
for (const [path, text] of files) {
  if (check) {
    let committed = null;
    try {
      committed = readFileSync(path, 'utf8');
    } catch {
      // A missing file is out of date.
    }
    if (committed !== text) {
      console.error(`${path} is out of date: run node tools/metrics/why-decentralized.mjs and commit it`);
      stale = true;
    } else {
      console.log(`${path} is current`);
    }
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    console.log(`wrote ${path}`);
  }
}
for (const f of families) console.log(f.reading);
if (stale) process.exit(1);
