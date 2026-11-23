#!/usr/bin/env node
// Why decentralized (design note docs/specs/2026-11-22-why-decentralized.md and its three addenda): custody under four
// arms as the network is disrupted. The decentralized team; a central controller whose drones fall back to the
// auction; the same with each drone for itself; and the controller alone. Committed as
// docs/perf/why-decentralized/sweep.json and its charts, sweep.svg, watched.svg and return.svg. Nothing here is timed,
// so the files are the same on every machine. (The two earlier readings are kept beside them and this script does not
// touch them: sweep-first.json and sweep-first.svg, of two arms, and sweep-second.json, of the four arms as they were
// first defined.)
// - The ideal baseline: Valley Watch on the ideal channel. If the central arm loses there to the decentralized team by
//   more than two standard errors the script stops with nothing written: a baseline that loses with a perfect network
//   is suspect.
// - While it runs it prints which step it has run, and no figure until every run is made.
// - Three families of five steps. Two vary how long: Cut Off's cut, and Valley Watch (contested)'s source. The third
//   varies how many: Cut Off's world with one 240 s cut that puts k of the 50 drones on the far side from the station.
//   Each step's scenario is written under target/why-decentralized/ from the committed one, only its window changed
//   (in the third family, the cut's nodes with it).
// - Every step in every arm on seeds 1 to 60, the baseline included.
// - One primary measure, custody in the operator's picture against the truth over the run, and beside it: the same
//   inside the window and from its end to the end of the run; what the team watches from its drones' own tracks, and
//   what it watches when a window opens; the share of drone-time with no live order; and the bytes. Three contrasts, a
//   question each, and a fourth that is description; each arm's loss against its own family's undisturbed step, and how
//   each contrast moves against it.
//   node tools/metrics/why-decentralized.mjs            rewrite the readings and the charts (hours)
//   node tools/metrics/why-decentralized.mjs --check    fail if a committed file is out of date (as long)
//   node tools/metrics/why-decentralized.mjs --sample   run two steps on seeds 1 and 2 in every arm and compare each
//                                                        run with the committed readings; then, with no run, make
//                                                        every figure that derives from the readings' per-seed values
//                                                        again, and draw the charts again, and compare (a minute or two)
//   node tools/metrics/why-decentralized.mjs --derived  the part of --sample that needs no run (a second)
//   node tools/metrics/why-decentralized.mjs --chart    draw the charts again from the committed readings
//   node tools/metrics/why-decentralized.mjs --smoke N  the whole study on seeds 1 to N, written under target/
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  ARMS, ARM_NAMES, CONTRASTS, FAMILIES, SEEDS, chartFiles, compactJson, derivedMismatches, differences, fail, runFigures,
  stepMoves, stepScenario, sweepFigures,
} from './why-decentralized-lib.mjs';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const STEPS = 'target/why-decentralized';
const BASELINE = 'scenarios/valley-watch.json';
/// The sampled check's steps: the committed Cut Off, and the station lost to every drone.
const SAMPLE = [['cut_off', 120], ['how_many_lose_the_station', 50]];
const SAMPLE_SEEDS = 2;
const [mode, count] = process.argv.slice(2);
if (mode !== undefined && !['--check', '--chart', '--smoke', '--sample', '--derived'].includes(mode)) fail(`unknown argument ${mode}`);
const smoke = mode === '--smoke' ? Number(count) : null;
if (smoke !== null && !(Number.isInteger(smoke) && smoke >= 2)) fail('--smoke takes a number of seeds, 2 or more');
const check = mode === '--check';
const DIR = smoke === null ? 'docs/perf/why-decentralized' : STEPS;
const name = (file) => `${DIR}/${smoke === null ? '' : 'smoke-'}${file}`;
const OUT = name('sweep.json');
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const charts = (sweep) => chartFiles(sweep).map(([file, text]) => [name(file), text]);
if (mode === '--chart') {
  for (const [path, text] of charts(read(OUT))) {
    writeFileSync(path, text);
    console.log(`wrote ${path}`);
  }
  process.exit(0);
}

/// The committed readings against themselves, with no run: the figures that derive from their per-seed values, and the
/// charts' bytes. Returns how many differ, each named on stderr.
function derived() {
  const committed = read(OUT);
  const differ = derivedMismatches(committed).map((where) => `${OUT}, ${where}: not what its per-seed values give`);
  for (const [path, text] of charts(committed)) {
    let drawn = null;
    try {
      drawn = readFileSync(path, 'utf8');
    } catch {
      // A missing chart differs.
    }
    if (drawn !== text) differ.push(`${path}: not the chart of ${OUT}`);
  }
  for (const line of differ) console.error(line);
  return differ.length;
}
if (mode === '--derived') {
  if (derived() > 0) process.exit(1);
  console.log(`${OUT}: every figure over the run is what its per-seed values give, and the charts are its charts`);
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

// A scenario's text, an arm and a seed fix a run, so a step whose scenario is another's to the letter (no disruption
// in the two families built from Cut Off; 15 drones cut for 240 s in both) is run once.
const made = new Map();
/// Every arm of the scenario at `path` on seeds `1..=seeds`, each arm's runs in seed order.
async function arms(path, seeds) {
  const text = readFileSync(path, 'utf8');
  const one = (arm, seed) => {
    const key = JSON.stringify([text, arm, seed]);
    if (!made.has(key)) {
      made.set(key, skein('run', '--scenario', path, '--seed', String(seed), '--team-watch', 'true', ...ARMS[arm].flags).then((r) => {
        if (r.arm !== ARMS[arm].run || r.seed !== seed) fail(`${path}: the ${arm} run of seed ${seed} is named ${r.arm}, seed ${r.seed}`);
        return runFigures(r);
      }));
    }
    return made.get(key);
  };
  const runs = await Promise.all(ARM_NAMES.map((arm) => Promise.all(Array.from({ length: seeds }, (_, i) => one(arm, i + 1)))));
  return Object.fromEntries(ARM_NAMES.map((arm, i) => [arm, runs[i]]));
}

/// A step's scenario, written under target/ and checked against the committed one: only its window differs (and the
/// two paths, which point at the same files).
function writeStep(f, committed, step) {
  const scenario = stepScenario(f, committed, step, '../../scenarios/');
  const moved = differences(committed, scenario).filter((p) => p !== 'terrain' && p !== 'roads');
  if (JSON.stringify(moved) !== JSON.stringify(stepMoves(f, step))) fail(`${f.family} at ${step}: the step moves ${moved}`);
  mkdirSync(STEPS, { recursive: true });
  const path = `${STEPS}/${f.key}-${step}.json`;
  writeFileSync(path, `${JSON.stringify(scenario, null, 2)}\n`);
  return path;
}

/// The committed step is the committed scenario: seed 1's digest is the committed summary's.
function checkCommitted(f, step, runs) {
  if (f.kind !== 'cut_size' && step === f.written && runs.decentralized[0].final_digest !== read(f.summary).final_digest) {
    fail(`${f.family} at ${step}: seed 1 is not ${f.summary}'s run`);
  }
}

if (mode === '--sample') {
  const committed = read(OUT);
  let differ = 0;
  for (const [key, step] of SAMPLE) {
    const f = FAMILIES.find((x) => x.key === key);
    const runs = await arms(writeStep(f, read(f.scenario), step), SAMPLE_SEEDS);
    checkCommitted(f, step, runs);
    const point = committed.families.find((x) => x.key === key).points.find((p) => p.step === step);
    for (const arm of ARM_NAMES) {
      for (const [reading, value] of [['custody', 'custody'], ['watched', 'watched']]) {
        runs[arm].forEach((r, i) => {
          if (r[value] !== point.by_seed[reading][arm][i]) {
            console.error(`${f.family} at ${step}, ${arm}, seed ${r.seed}: ${reading} ${r[value]}, and ${OUT} has ${point.by_seed[reading][arm][i]}`);
            differ += 1;
          }
        });
      }
    }
  }
  differ += derived();
  if (differ > 0) {
    console.error(`${OUT} is out of date: run node tools/metrics/why-decentralized.mjs and commit it`);
    process.exit(1);
  }
  console.log(
    `${OUT} agrees with ${SAMPLE.length} steps on seeds 1 to ${SAMPLE_SEEDS} in every arm; every figure over the run is what ` +
    'its per-seed values give, and the charts are its charts',
  );
  process.exit(0);
}

const seeds = smoke ?? SEEDS;
// 1. The ideal baseline.
const base = await arms(BASELINE, seeds);
console.log('ran the ideal baseline');
// 2. The sweep: every step's runs, and no figure printed until all of them are made.
const ran = new Map();
for (const f of FAMILIES) {
  const committed = read(f.scenario);
  for (const step of f.steps) {
    const runs = await arms(writeStep(f, committed, step), seeds);
    checkCommitted(f, step, runs);
    ran.set(`${f.key} ${step}`, runs);
    console.log(`ran ${f.family} at ${step} ${f.unit}`);
  }
}
const sweep = sweepFigures({ scenario: BASELINE, runs: base, run_s: read(BASELINE).duration_s }, (f, step) => ran.get(`${f.key} ${step}`), seeds);
console.log(sweep.ideal_baseline.reading);
const first = sweep.ideal_baseline.measures.over_the_run.contrasts.decentralized_minus_central;
if (first.mean > 2 * first.standard_error && smoke === null) {
  fail('the central arm loses on the ideal channel by more than two standard errors: find out why before anything is written');
}
for (const f of sweep.families) {
  for (const p of f.points) {
    const m = p.measures.over_the_run;
    console.log(
      `${f.family} at ${p.step} ${f.unit}: ${ARM_NAMES.map((arm) => `${arm} ${m.share[arm].toFixed(4)}`).join(', ')}; ` +
      `${Object.keys(CONTRASTS).map((c) => `${c} ${m.contrasts[c].mean.toFixed(4)} ± ${m.contrasts[c].standard_error.toFixed(4)}`).join(', ')}`,
    );
  }
}

const files = [[OUT, compactJson(sweep)], ...charts(sweep)];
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
if (stale) process.exit(1);
