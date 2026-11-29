#!/usr/bin/env node
// A scarce fleet and a longer loss of the station (design note docs/specs/2026-11-23-scarce-fleet.md): v0.3's four arms,
// as merged, on one family built from the committed Cut Off with three things changed and nothing else. The fleet is
// 50, 24, 16 or 12 drones to the same twelve vehicles; the station is lost to every drone for 0, 240 or 600 s, the
// team's own links untouched; and the run is longer, so that the cut opens on a watch that has settled. Twelve cells,
// every arm, seeds 1 to 60. Committed under docs/perf/scarce-fleet/. Nothing here is timed, so the files are the same
// on every machine.
// - The pilot sets the timeline and looks at no contrast: the decentralized arm alone, no cut, seeds 101 to 110,
//   3,600 s, at each fleet. It writes pilot.json and pilot.svg, and every other mode reads the opening and the run's
//   length from pilot.json. They are typed nowhere.
// - The count of behaviour comes before any run of the study: at the smallest fleet with the longest cut, on the
//   pilot's seeds, what each arm's drones are doing every 10 s, from their duties in `skein export-run`. It reads no
//   figure of custody or of what is watched. It writes behaviour.json, and the study does not run without it.
// - The study: each cell's scenario is written under target/scarce-fleet/ and checked against the committed one. While
//   it runs it prints which cell it has run, and no figure until every run is made. It writes readings.json.
//   node tools/metrics/scarce-fleet.mjs --pilot      run the pilot; write pilot.json and pilot.svg (minutes)
//   node tools/metrics/scarce-fleet.mjs --behaviour  count the behaviour; write behaviour.json (a minute or two)
//   node tools/metrics/scarce-fleet.mjs              the study: rewrite the readings (hours)
//   node tools/metrics/scarce-fleet.mjs --check      fail if the readings are out of date (as long)
//   node tools/metrics/scarce-fleet.mjs --sample     run the smallest fleet's undisturbed cell and its longest cut on
//                                                    seeds 1 and 2 in every arm and compare each run with the
//                                                    committed readings; then all that --derived does
//   node tools/metrics/scarce-fleet.mjs --derived    with no run, make every figure again that derives from the
//                                                    per-seed values of each committed file, and the charts' bytes
//   node tools/metrics/scarce-fleet.mjs --chart      draw the charts again from the committed files
// --pilot and --behaviour run only while the code is that of the commit the committed file was read on (`READ_ON`):
// to write the file, or with --check to run again and compare in place of writing. Once the auction has changed, the
// committed pilot and count of behaviour are readings of that commit and cannot be made again. A run would write
// another behaviour's figures over them, or with --check print them, and the pilot's seeds are to be read on changed
// arms only as the design note's next addendum says. So both modes refuse before anything is built or run, with
// --check and without it, and --derived and the tests are the checks that still hold. A new pilot begins by naming
// its commit in `READ_ON`.
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  CODE, DIR, EVERY_TICKS, FLEETS, PILOT, QUESTIONS, READ_ON, SCENARIO, behaviourCell, behaviourFigures, behaviourMismatches,
  cellName, cellScenario, cells, chartFiles, checkedCell, derivedMismatches, exportCounts, fail, notThisCodes, pilotCells,
  pilotFigures, pilotMismatches, pilotRun, sampleCells, sampleMismatches, studyFigures, studyTimeline,
} from './scarce-fleet-lib.mjs';
import { ARMS, ARM_NAMES, SEEDS, armRuns, compactJson, limiter, runArgs } from './why-decentralized-lib.mjs';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const TARGET = 'target/scarce-fleet';
/// From a scenario written under `TARGET` to the committed scenarios, whose terrain and roads it points at.
const REBASE = '../../scenarios/';
const SAMPLE_SEEDS = 2;
const [mode, option] = process.argv.slice(2);
if (![undefined, '--check', '--sample', '--derived', '--chart', '--pilot', '--behaviour'].includes(mode)) fail(`unknown argument ${mode}`);
if (option !== undefined && !(option === '--check' && ['--pilot', '--behaviour'].includes(mode))) fail(`unknown argument ${option}`);
const check = mode === '--check' || option === '--check';
const [PILOT_FILE, BEHAVIOUR_FILE, READINGS] = ['pilot.json', 'behaviour.json', 'readings.json'].map((file) => `${DIR}/${file}`);
const read = (path, how = '') => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fail(`no ${path}: run node tools/metrics/scarce-fleet.mjs${how} first`));
const charts = (files) => chartFiles(files).map(([file, text]) => [`${DIR}/${file}`, text]);

/// Write the files, or with --check compare each with the committed one and fail if any is out of date.
function put(files, how) {
  let stale = false;
  for (const [path, text] of files) {
    if (!check) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
      console.log(`wrote ${path}`);
    } else if (existsSync(path) && readFileSync(path, 'utf8') === text) {
      console.log(`${path} is current`);
    } else {
      console.error(`${path} is out of date: run node tools/metrics/scarce-fleet.mjs${how} and commit it`);
      stale = true;
    }
  }
  if (stale) process.exit(1);
}

if (mode === '--chart') {
  put(charts({ pilot: read(PILOT_FILE, ' --pilot') }), ' --chart');
  process.exit(0);
}

/// The committed files against themselves, with no run: every figure that derives from their per-seed values, and the
/// charts' bytes. Returns how many differ, each named on stderr. A file the study has not yet written is said to be
/// missing and is not counted, unless `all` asks for every one.
function derived(all) {
  const pilot = read(PILOT_FILE, ' --pilot');
  const differ = pilotMismatches(pilot).map((where) => `${PILOT_FILE}, ${where || 'its fields'}: not what its per-seed series give`);
  if (differ.length === 0) {
    for (const [path, text] of charts({ pilot })) {
      if (!existsSync(path) || readFileSync(path, 'utf8') !== text) differ.push(`${path}: not the chart of the committed files`);
    }
    for (const [path, mismatches, what] of [
      [BEHAVIOUR_FILE, (b) => behaviourMismatches(b, studyTimeline(pilot)), 'its per-seed counts on the pilot\'s timeline'],
      [READINGS, (s) => derivedMismatches(s, pilot), 'its per-seed values and the pilot'],
    ]) {
      if (existsSync(path)) differ.push(...mismatches(read(path)).map((where) => `${path}, ${where || 'its fields'}: not what ${what} give`));
      else if (all) differ.push(`${path}: not there`);
      else console.log(`${path}: not yet written, so not checked`);
    }
  }
  for (const line of differ) console.error(line);
  return differ.length;
}
if (mode === '--derived') {
  if (derived(false) > 0) process.exit(1);
  console.log(`${DIR}: every figure that derives from a committed file's per-seed values is what they give, and the charts are its charts`);
  process.exit(0);
}

// The committed pilot and count of behaviour are one commit's behaviour (`READ_ON`). With the code changed since, a
// run is another behaviour's: with --check it cannot say whether the file is current, and without it it would write
// that behaviour's figures over the reading. Refused either way, before anything is built or run. A commit this
// checkout does not have is taken as changed code too, as tools/metrics/identity.mjs takes it.
if (mode === '--pilot' || mode === '--behaviour') {
  try {
    execFileSync('git', ['diff', '--quiet', READ_ON, '--', ...CODE], { stdio: 'ignore' });
  } catch {
    fail(notThisCodes(mode === '--pilot' ? PILOT_FILE : BEHAVIOUR_FILE));
  }
}

// Past this line a run begins. The tool's own tests ask for its refusals alone and set `SCARCE_FLEET_NO_RUN`: with it
// nothing is built or run, whatever a refusal above let through.
if (process.env.SCARCE_FLEET_NO_RUN) fail('a run would begin here, and SCARCE_FLEET_NO_RUN is set');
execFileSync('cargo', ['build', '--release', '-p', 'skein-cli'], { stdio: 'inherit' });
const SKEIN = join('target', 'release', 'skein');
// One `skein` a core, less two: each is one thread.
const workers = Math.max(1, availableParallelism() - 2);
const limit = limiter(workers);
/// One `skein` command: what it printed, and how long it took once it had a core. The time is printed and never written.
const timed = (args) => limit(async () => {
  const from = performance.now();
  const { stdout } = await promisify(execFile)(SKEIN, args, { maxBuffer: 1 << 28 });
  return { stdout, seconds: (performance.now() - from) / 1000 };
});
const skein = async (...args) => JSON.parse((await timed(args)).stdout);
const committed = read(SCENARIO);

/// A cell's scenario, checked against the committed one (`checkedCell`) and written under `TARGET`.
function writeCell(cell, name) {
  const scenario = checkedCell(committed, cellScenario(committed, cell, REBASE), cell, REBASE);
  mkdirSync(TARGET, { recursive: true });
  const path = `${TARGET}/${name}.json`;
  writeFileSync(path, `${JSON.stringify(scenario, null, 2)}\n`);
  return path;
}
const seedsOf = ([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => first + i);

if (mode === '--pilot') {
  const seconds = new Map();
  const ran = new Map(await Promise.all(pilotCells().map(async (cell) => {
    const path = writeCell(cell, `pilot-${cell.fleet}`);
    const runs = await Promise.all(seedsOf(PILOT.seeds).map(async (seed) => {
      const { stdout, seconds: took } = await timed(runArgs(path, 'decentralized', seed));
      seconds.set(cell.fleet, [...(seconds.get(cell.fleet) ?? []), took]);
      const r = JSON.parse(stdout);
      if (r.seed !== seed) fail(`${path}: the run of seed ${seed} is seed ${r.seed}`);
      return pilotRun(r);
    }));
    console.log(`ran the pilot at ${cell.fleet} drones`);
    return [cell.fleet, runs];
  })));
  const pilot = pilotFigures((fleet) => ran.get(fleet));
  console.log(pilot.reading);
  // How long the study would take here, from the pilot's own runs: printed, and written nowhere.
  const each = FLEETS.map((fleet) => seconds.get(fleet).reduce((x, y) => x + y, 0) / seconds.get(fleet).length);
  const perFleet = (cells(pilot.timeline).length / FLEETS.length) * ARM_NAMES.length * SEEDS;
  const hours = each.reduce((sum, s) => sum + (s * pilot.timeline.run_s / PILOT.run_s) * perFleet, 0) / 3600;
  console.log(
    `timing, this machine, ${workers} runs at a time: a ${PILOT.run_s} s decentralized run took ` +
    `${FLEETS.map((fleet, i) => `${each[i].toFixed(1)} s at ${fleet} drones`).join(', ')}. The study is ${perFleet * FLEETS.length} runs of ` +
    `${pilot.timeline.run_s} s: ${hours.toFixed(1)} core-hours and ${(hours / workers).toFixed(1)} h here, if a run of every arm costs what the decentralized arm's does`,
  );
  put([[PILOT_FILE, compactJson(pilot)], ...charts({ pilot })], ' --pilot');
  process.exit(0);
}

const pilot = read(PILOT_FILE, ' --pilot');
const t = studyTimeline(pilot);

if (mode === '--behaviour') {
  const cell = behaviourCell(t);
  const path = writeCell(cell, `behaviour-${cell.fleet}-${cell.cut_s}`);
  const ran = new Map(await Promise.all(ARM_NAMES.map(async (arm) => {
    const runs = await Promise.all(seedsOf(PILOT.seeds).map(async (seed) => {
      const out = `${TARGET}/behaviour-${arm}-${seed}.jsonl`;
      await timed(['export-run', '--scenario', path, '--seed', String(seed), '--every', String(EVERY_TICKS), '--out', out, ...ARMS[arm].flags]);
      // Of a tick record only its tick and its drones are kept: the truth and the operator's picture are not read.
      const lines = readFileSync(out, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line)).map((r) => (r.type === 'tick' ? { type: r.type, tick: r.tick, drones: r.drones } : r));
      rmSync(out);
      return exportCounts(lines, { arm, seed, fleet: cell.fleet, run_s: cell.run_s });
    }));
    console.log(`counted ${arm}`);
    return [arm, runs];
  })));
  const behaviour = behaviourFigures(t, (arm) => ran.get(arm));
  for (const arm of ARM_NAMES) console.log(behaviour.readings[arm]);
  put([[BEHAVIOUR_FILE, compactJson(behaviour)]], ' --behaviour');
  process.exit(0);
}

// The study, whole or sampled. The count of behaviour comes before any run of it (the note), on this timeline.
const wrong = behaviourMismatches(read(BEHAVIOUR_FILE, ' --behaviour'), t);
if (wrong.length > 0) fail(`${BEHAVIOUR_FILE} is not the count of behaviour on the pilot's timeline, at ${wrong.join(', ')}: run --behaviour again`);
// The study is not run on these arms (the note's addendum, "the run is not made, and why"): under scarcity they differ
// first in how they cope with track identities, and its runs would be read as a result about allocation. The family is
// defined again in a second addendum before any run, and this refusal goes when that is written.
fail('the scarce-fleet study is not run on these arms: see the addendum of docs/specs/2026-11-23-scarce-fleet.md');
const made = new Map();
/// Every arm of a cell on seeds `1..=seeds`, each arm's runs in seed order.
function arms(cell, seeds) {
  const path = writeCell(cell, `cell-${cell.fleet}-${cell.cut_s}`);
  return armRuns((p, arm, seed) => skein(...runArgs(p, arm, seed)), made, path, readFileSync(path, 'utf8'), seeds);
}

if (mode === '--sample') {
  const study = read(READINGS, '');
  const differ = [];
  let undisturbed = null;
  for (const cell of sampleCells(t)) {
    const runs = await arms(cell, SAMPLE_SEEDS);
    differ.push(...sampleMismatches(study, cell, runs, cell.cut_s === 0 ? null : undisturbed));
    if (cell.cut_s === 0) undisturbed = runs;
  }
  for (const line of differ) console.error(line);
  if (differ.length + derived(true) > 0) {
    console.error(`${READINGS} is out of date: run node tools/metrics/scarce-fleet.mjs and commit it`);
    process.exit(1);
  }
  console.log(
    `${READINGS} agrees with ${sampleCells(t).map(cellName).join(' and ')} on seeds 1 to ${SAMPLE_SEEDS} in every arm; every figure that ` +
    'derives from a committed file\'s per-seed values is what they give, and the charts are its charts',
  );
  process.exit(0);
}

// Every cell's runs, and no figure printed until all of them are made.
const ran = new Map();
for (const cell of cells(t)) {
  ran.set(cellName(cell), await arms(cell, SEEDS));
  console.log(`ran ${cellName(cell)}`);
}
const study = studyFigures(pilot, (cell) => ran.get(cellName(cell)), SEEDS);
for (const q of QUESTIONS) console.log(study.readings[q.contrast]);
put([[READINGS, compactJson(study)], ...charts({ pilot, study })], '');
