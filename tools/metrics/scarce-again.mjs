#!/usr/bin/env node
// A scarce fleet and a loss of the station, defined again (design note docs/specs/2026-11-23-scarce-fleet.md, its
// second addendum, which is the rule and was committed before this tool existed). The four arms as they stand; fleets
// of 16, 14 and 12 drones and a dense reference of 50, to the same twelve vehicles; each fleet with no cut and with
// the station lost to every drone for 600 s. Each cell is the committed Cut Off with the fleet's count, the run's
// length and the cut changed, and nothing else. The seeds are constants (tools/metrics/scarce-again-lib.mjs, `PLAN`)
// and no argument changes them.
//
// WHOEVER BUILDS OR CHANGES THIS TOOL RUNS IT ONLY AS A TRIAL. The lead makes the three calls that count, each once:
//   node tools/metrics/scarce-again.mjs --before        the pilot, the count and the spread on the pilot's seeds, in
//                                                       that order, each on the opening the pilot leaves. A step that
//                                                       stops the family is written as it came, and no later step is
//                                                       made. Writes docs/perf/scarce-fleet/before-the-run.json, and
//                                                       refuses when it exists
//   node tools/metrics/scarce-again.mjs                 the run: hours. Asks that before-the-run.json is committed,
//                                                       is what its own values give, says the family may run and names
//                                                       the binary now built; takes the opening and the number of
//                                                       seeds from it. Writes docs/perf/scarce-fleet/reading.json,
//                                                       refuses when it exists, and prints the reading only then
//   node tools/metrics/scarce-again.mjs --spread-again  after reading.json is committed: the spread made again by the
//                                                       same binary and set against the file's before the run, with
//                                                       the values that were not kept. Writes spread-values.json
// And anyone:
//   node tools/metrics/scarce-again.mjs --trial         the whole of the above on seeds 1 to 4, written under
//                                                       target/scarce-again/trial/ and never under docs/. It prints
//                                                       no figure: counts of runs, times, which rule fired, and what
//                                                       a run costs and the whole would
//   node tools/metrics/scarce-again.mjs --guard         the build and the guard alone
//   node tools/metrics/scarce-again.mjs --verify [DIR]  no build and no run: each of the three files in DIR (the
//                                                       committed ones by default) made again from the values it holds
// - Every mode that runs refuses first, before anything is built: a file it would write that exists; a setting of
//   cargo's that sends the build elsewhere; uncommitted code, scenarios, tools or readings. SCARCE_AGAIN_NO_RUN stops
//   it there, for the tool's own tests.
// - The binary is built with the commit's own lock, copied under its SHA-256, and the copy is what runs. Every file
//   names it, and the run and the spread made again refuse a binary other than the one that made before-the-run.json.
// - The guard: the binary must give sweep.json's custody and watch in every arm on seeds 12, 33, 41 and 55, with the
//   station lost to none of the fifty drones and to all of them. On any difference it stops, and nothing is written.
// - What is seen of the pilot's seeds before the run is what the addendum allows. Of the central arm in the pilot,
//   the opening check's differences; of the count, duties and the truth's count of drones on a vehicle already fully
//   held, and no custody, no watch and no count of vehicles with no drone; of the spread, standard deviations and
//   counts of zeros. The pilot's central runs and the spread's runs are held in memory and written nowhere, the record
//   included: after an interruption they are made again.
// - While it runs it prints counts and time alone, to stderr. Nothing of a seed is printed until its file is written.
// - Each finished run that may be kept is appended to a record under target/scarce-again/, and a run already there
//   is not made again: an interrupted call goes on where it stopped. A record made by another binary, on other
//   scenarios or at another opening is refused, and so is one made by another form of this tool, whose files the
//   record names by their SHA-256: what is kept of a run is the tool's own working, the count of an export above all.
//   A run that fails of itself is marked in the record, which is refused from then on. A run ended from outside, by a signal or with its console, is an interruption and no failure.
// - When a step's runs are made, and before anything is derived, written or printed, what they read is held again to
//   what they began on: the binary's copy and each scenario by hash, the refusal of uncommitted files, and the commit.
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CARGO_ELSEWHERE, CODE_PATHS, DIR, FILES, FLEETS, GUARD, HELP, NO_RUN, OPENINGS, PLAN, SEED_COUNTS, STUDY, TARGET, TOOL_FILES, TRIAL, TRIAL_DIR,
  WRITES,
  beforeFigureLines, beforeFigures, beforeMismatches, beforeRuleLines, cellKey, cellOf, cellScenario, cells, centralDifferences, clock,
  countFigures, countOf, countRuns, cutShort, decisionOf, estimate, fail, failedLine, guardFamily, guardKey, guardRuns, heldMismatches,
  mayWrite, parseArgs, pilotCells, pilotFigures, pilotRuns, readRecord, readingFigures, readingLines, readingMismatches, readingRuleLines,
  readingRuns, recordHeader, recordLine, recorded, runKey, shapeOf, skeinArgs, soundOf, spoiledLine, spreadAgainFigures,
  spreadAgainMismatches, spreadDeviations, spreadRuns, spreadValues, taken, timingKey, unsound, withoutReuse,
} from './scarce-again-lib.mjs';
import { SCENARIO } from './scarce-fleet-lib.mjs';
import { ARMS, checkedStep, compactJson, limiter, runArgs } from './why-decentralized-lib.mjs';

const args = parseArgs(process.argv.slice(2));
if (args.mode === 'help') {
  console.log(HELP);
  process.exit(0);
}
// A folder to verify is named from where the tool was called; everything else from the repository's root.
const asked = args.folder === null ? null : resolve(args.folder);
process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const trial = args.mode === 'trial';
const plan = trial ? TRIAL : PLAN;

if (args.mode === 'verify') {
  // The committed files are the study's, and no trial's; a folder that is named may hold either. (Windows names a
  // file without regard to case.)
  const named = (p) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
  const folder = asked ?? DIR;
  const real = named(folder) === named(DIR);
  const at = (name) => join(folder, FILES[name]);
  const there = Object.keys(FILES).filter((name) => existsSync(at(name)));
  if (there.length === 0) fail(`no ${FILES.before} in ${folder} yet: nothing of the study has been made`);
  const study = read(STUDY);
  const bytes = existsSync(at('before')) ? readFileSync(at('before')) : null;
  const before = bytes && JSON.parse(bytes.toString('utf8'));
  const beside = { before, beforeSha256: bytes && sha256(bytes), study, real };
  const checks = { before: (file) => beforeMismatches(file, { study, real }), reading: (file) => readingMismatches(file, beside), spread: (file) => spreadAgainMismatches(file, beside) };
  let wrong = 0;
  for (const name of there) {
    const differ = checks[name](read(at(name)));
    for (const where of differ) console.error(`${at(name)}, ${where}`);
    wrong += differ.length;
  }
  if (wrong > 0) process.exit(1);
  for (const name of there) console.log(`${at(name)} (${read(at(name)).about.kind}'s): every figure and every rule that fired are what the values it holds give, and the guard's values are the committed study's`);
  for (const name of Object.keys(FILES).filter((x) => !there.includes(x))) console.log(`${at(name)}: not yet written, so not checked`);
  process.exit(0);
}

// 1. A file that counts is written once, and no flag writes it again.
const OUT = WRITES[args.mode] ?? null;
if (OUT !== null && existsSync(OUT)) fail(`${OUT} exists: it is made once, and nothing makes it again. --verify checks the file; --trial runs the tool on seeds 1 to 4`);
// Cargo is not to be sent elsewhere: the build names its target directory, and a setting that would move it is
// refused and not overridden.
for (const name of CARGO_ELSEWHERE) {
  if (process.env[name] !== undefined) fail(`${name} is set: the binary is built where the tool looks for it. Unset it`);
}
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
/// Asked before anything is built and asked again when a step's runs are made: the code as it stands is a commit's,
/// and so are the scenarios, the tools, the committed study the binary is held to and this study's own files.
/// `refuse` is how a difference is refused: at the start, as any refusal; at the end, with the record marked.
function asCommitted(refuse) {
  const uncommitted = git('status', '--porcelain', '--', ...CODE_PATHS);
  if (uncommitted !== '') refuse(`uncommitted changes under ${CODE_PATHS.join(', ')}: the code as it stands is a commit's\n${uncommitted}`);
}
asCommitted(fail);
/// A file that is said to be committed is one git holds: a file git is told to ignore shows no uncommitted change.
function tracked(path) {
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', '--', path], { stdio: 'ignore' });
  } catch {
    fail(`${path} is not committed: git does not hold it`);
  }
}
/// The file before the run, as the run and the spread made again take it: committed (the refusal above has seen that
/// it is no uncommitted file), what its own values give, and the study's.
function committedBefore() {
  if (!existsSync(WRITES.before)) fail(`no ${WRITES.before}: the pilot, the count and the spread come before the run (--before), and are committed`);
  tracked(WRITES.before);
  const bytes = readFileSync(WRITES.before);
  const file = JSON.parse(bytes.toString('utf8'));
  const wrong = beforeMismatches(file, { study: read(STUDY), real: true });
  if (wrong.length > 0) fail(`${WRITES.before} is not what its own values give, at ${wrong.join('; ')}`);
  return { file, sha256: sha256(bytes) };
}
// 2. The run takes the opening and the number of seeds from the file before it, and asks that the family may run.
let BEFORE = null;
if (args.mode === 'reading') {
  BEFORE = committedBefore();
  decisionOf(BEFORE.file, PLAN);
}
// The spread is made again after the reading is committed, and is set against the file before the run.
if (args.mode === 'spread-again') {
  BEFORE = committedBefore();
  if (!BEFORE.file.spread) fail(`${WRITES.before} holds no spread to set this one against`);
  if (!existsSync(WRITES.reading)) fail(`no ${WRITES.reading}: the spread is made again after the reading is committed`);
  tracked(WRITES.reading);
  const wrong = readingMismatches(read(WRITES.reading), { before: BEFORE.file, beforeSha256: BEFORE.sha256, study: read(STUDY), real: true });
  if (wrong.length > 0) fail(`${WRITES.reading} is not what its own values give, at ${wrong.join('; ')}`);
}

// Past this line a build and a run begin. The tool's own tests ask for its refusals alone and set
// `SCARCE_AGAIN_NO_RUN`: with it nothing is built or run, whatever a refusal above let through.
if (process.env[NO_RUN]) fail(`a run would begin here, and ${NO_RUN} is set`);

/// Every path this tool writes passes here: a mode writes where `mayWrite` lets it, and nowhere else.
function allowed(path) {
  if (!mayWrite(args.mode, path)) fail(`the mode ${args.mode} does not write ${path}`);
  mkdirSync(dirname(path), { recursive: true });
  return path;
}
const EXE = process.platform === 'win32' ? '.exe' : '';
const started = performance.now();
const elapsed = () => (performance.now() - started) / 1000;
const say = (line) => console.error(`scarce-again: ${line}`);

// 3. The binary: built with the commit's own lock into a target directory that is named, copied under its SHA-256,
// and the copy is what runs, so that a build made while the runs go on changes nothing.
const commit = git('rev-parse', '--verify', 'HEAD').trim();
const BUILD = ['build', '--release', '--locked', '-p', 'skein-cli', '--target-dir', 'target'];
execFileSync('cargo', BUILD, { stdio: 'inherit' });
function kept(built) {
  const hash = sha256(readFileSync(built));
  const path = `${TARGET}/bin/${hash}/skein${EXE}`;
  if (!existsSync(path) || sha256(readFileSync(path)) !== hash) copyFileSync(built, allowed(path));
  return { path, exe: resolve(path), sha256: hash };
}
const BIN = kept(`target/release/skein${EXE}`);
say(`the binary of ${commit} is ${BIN.path}`);
// The tool's own files, as committed: a record of finished runs names them, since they say what is taken of a run.
const TOOL = sha256(TOOL_FILES.map((path) => readFileSync(path, 'utf8')).join('\n'));
// The run, and the spread made again, are by the binary that made the pilot, the count and the spread.
if (BEFORE !== null && BEFORE.file.about.binary_sha256 !== BIN.sha256) {
  fail(`the binary now built is ${BIN.sha256}, and ${WRITES.before} was made by ${BEFORE.file.about.binary_sha256}: the reading refuses a binary other than the one that made the pilot, the count and the spread`);
}

// The scenarios: each cell's is written from the committed Cut Off with its three things changed, and each of the
// guard's from the committed study's own step. A file already as it should be is left alone: a run of another call of
// this tool may be reading it.
const REBASE = '../../../scenarios/';
const committedScenario = read(SCENARIO);
const scenarioHash = {};
function written(path, scenario) {
  const text = `${JSON.stringify(scenario, null, 2)}\n`;
  if (!existsSync(path) || readFileSync(path, 'utf8') !== text) writeFileSync(allowed(path), text);
  scenarioHash[path] = sha256(text);
  return path;
}
const cellPath = (cell) => `${TARGET}/cells/${cellKey(cell)}.json`;
for (const cell of [...pilotCells(), ...OPENINGS.flatMap(cells)]) written(cellPath(cell), cellScenario(committedScenario, cell, REBASE));
const guardPath = (step) => `${TARGET}/guard/${guardKey(step)}.json`;
const family = guardFamily();
for (const step of GUARD.steps) written(guardPath(step), checkedStep(family, read(family.scenario), step, REBASE));
const scenarioOf = (run) => (run.kind === 'guard' ? guardPath(run.step) : cellPath(cellOf(run)));

// One `skein` a worker, and four cores left to the machine: each run is one thread.
const workers = Math.max(1, Math.min(16, availableParallelism() - 4));
const limit = limiter(workers);
const running = new Set();
process.on('exit', () => {
  for (const child of running) child.kill();
});
const seconds = new Map();
let exported = 0;
/// One run, as it is taken (`taken`): what the kind keeps of it and nothing else, and the seconds it took once it had
/// a worker. A summary that is another arm's, seed's, fleet's or length's than was asked for is refused, and so is a
/// value that cannot be taken: a run that failed, said by the value's name and never by the value.
const skein = (run) => limit(() => new Promise((done, failed) => {
  const from = performance.now();
  exported += 1;
  const out = run.kind === 'count-export' ? `${TARGET}/exports/${trial ? 'trial-' : ''}${exported}.jsonl` : null;
  if (out !== null) allowed(out);
  const child = execFile(BIN.exe, run.kind === 'guard' ? runArgs(scenarioOf(run), run.arm, run.seed) : skeinArgs(scenarioOf(run), run, out), { maxBuffer: 1 << 28 }, (error, stdout) => {
    running.delete(child);
    try {
      if (error) throw error;
      let raw;
      try {
        // Of an export's tick records only the tick, the true vehicles and the drones are kept: the operator's
        // picture is not read.
        raw = out === null
          ? JSON.parse(stdout)
          : readFileSync(out, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line)).map((r) => (r.type === 'tick' ? { type: r.type, tick: r.tick, vehicles: r.vehicles, drones: r.drones } : r));
      } catch {
        // Said without the parser's own words, which quote what was printed.
        fail(`the run ${runKey(run)} printed nothing that can be read`);
      }
      if (out !== null) rmSync(allowed(out));
      let value;
      if (run.kind === 'guard') {
        if (raw.arm !== ARMS[run.arm].run || raw.seed !== run.seed) fail(`the guard's run of ${run.arm}, seed ${run.seed} is named ${raw.arm}, seed ${raw.seed}`);
        value = { custody: raw.evaluation?.custody_fraction, watched: raw.team_watch?.watched_fraction, digest: raw.final_digest };
      } else {
        value = taken(run, raw);
        const wrong = unsound(value, soundOf(run));
        if (wrong.length > 0) fail(`the run ${runKey(run)} gave no ${wrong.join(', ')} that can be taken`);
      }
      done({ value, seconds: (performance.now() - from) / 1000 });
    } catch (caught) {
      failed(caught);
    }
  });
  running.add(child);
}));

// 4. The guard: the binary held to the committed study, before any run.
const study = read(STUDY);
const guardFrom = performance.now();
const guard = await Promise.all(guardRuns().map(async (run) => ({ ...run, ...(await skein(run)).value })));
const guardSeconds = (performance.now() - guardFrom) / 1000;
const unheld = heldMismatches(study, guard);
if (unheld.differ.length > 0 || unheld.checked !== guard.length) {
  for (const line of unheld.differ) console.error(line);
  console.error(`the guard failed: ${unheld.differ.length} values of ${2 * guard.length} are not the committed study's. Nothing is written. Find the cause before anything else`);
  process.exit(1);
}
console.log(`the guard holds: ${guard.length} runs, ${2 * guard.length} values, each ${STUDY}'s (${clock(guardSeconds)})`);
if (args.mode === 'guard') process.exit(0);

const now = new Date();
const made = (reused) => ({ date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`, commit, binary: BIN.sha256, guard, reused });

// 5. The runs of a step, with its record. The record of an interrupted call is read first: made by this binary on
// these scenarios, or refused.
const records = [];
let current = null;
/// An interruption: the record is left as it stands, and the same command goes on from it.
function interrupted(how) {
  say(`interrupted (${how})${current ? ` at ${current.done} of ${current.total} runs of ${current.step}` : ''}. Nothing is written. The runs that may be kept are in the record under ${TARGET}/, and the same command goes on from them`);
  return process.exit(130);
}
// The keys' interruption, a request to end, the console's closing, and Windows' Ctrl-Break.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => interrupted(signal));
let failing = false;
/// A run that gave nothing. Cut short from outside (`cutShort`), it is an interruption, whichever of this process and
/// its runs hears of it first: an interruption that reaches this process ends it within the second. Otherwise the run
/// failed: it is marked in the record, which is refused from then on.
async function failedRun(record, run, error) {
  if (failing) return new Promise(() => {});
  failing = true;
  await new Promise((go) => setTimeout(go, 1000));
  if (cutShort(error)) return interrupted(`the run ${runKey(run)} was ended from outside`);
  appendFileSync(allowed(record), `${failedLine(run)}\n`);
  // What the command was and what `skein` said of it on stderr, or this tool's own refusal of what it gave: no figure.
  say(`the run ${runKey(run)} failed: ${String(error.message ?? error).trim().split('\n').slice(0, 3).join(' | ')}`);
  say(`Nothing is written. The addendum: if its cause is in the tool or the machine it is mended and the whole is made again on the same seeds, and if it is in the engine there is no reading under this addendum. ${record} is marked, and is refused until it is moved away`);
  return process.exit(1);
}
/// A step's record, opened: `step` names it, `all` is every run the step may make, and `fixed` what fixes them beyond
/// the seeds. Returns the record's path and the runs it already holds.
function opened(step, all, fixed) {
  const path = `${TARGET}/${trial ? 'trial-' : ''}${step}.jsonl`;
  const header = `${JSON.stringify(recordHeader(plan, step, TOOL, BIN.sha256, scenarioHash, fixed))}\n`;
  let had = new Map();
  if (existsSync(path)) {
    const record = readRecord(readFileSync(path, 'utf8'), JSON.parse(header), new Map(all.filter(recorded).map((run) => [runKey(run), shapeOf(run)])));
    had = record.runs;
    // A last line cut short is dropped from the file, and a record with nothing in it begins again with what makes it.
    if (record.torn || record.keep === '') writeFileSync(allowed(path), record.keep || header);
  } else {
    writeFileSync(allowed(path), header);
  }
  records.push(path);
  return { path, had, reused: 0 };
}
/// Runs made, with those the record holds taken from it: each run's value by its key. While they are made it prints
/// counts and time, and nothing else: runs done of the total, elapsed, and what is left at the rate of the runs made.
async function runsOf(record, step, runs) {
  const results = new Map();
  const todo = [];
  for (const run of runs) {
    if (record.had.has(runKey(run))) results.set(runKey(run), record.had.get(runKey(run)));
    else todo.push(run);
  }
  const reused = runs.length - todo.length;
  record.reused += reused;
  current = { step, done: reused, total: runs.length };
  let said = 0;
  const from = performance.now();
  const progress = (always) => {
    if (!always && performance.now() - said < (trial ? 15000 : 60000)) return;
    said = performance.now();
    const each = (performance.now() - from) / 1000 / (current.done - reused);
    const left = current.done > reused ? `, about ${clock(each * (runs.length - current.done))} left` : '';
    say(`${step}: ${current.done} of ${runs.length} runs (${reused} from the record), ${clock(elapsed())} elapsed${left}`);
  };
  progress(true);
  await Promise.all(todo.map(async (run) => {
    const got = await skein(run).catch((error) => failedRun(record.path, run, error));
    if (recorded(run)) appendFileSync(allowed(record.path), `${recordLine(run, got.value)}\n`);
    results.set(runKey(run), got.value);
    seconds.set(timingKey(run), [...(seconds.get(timingKey(run)) ?? []), got.seconds]);
    current.done += 1;
    progress(current.done === runs.length);
  }));
  current = null;
  return (run) => results.get(runKey(run)) ?? fail(`no run ${runKey(run)}`);
}

/// What the runs read is no longer what they began on: every record opened is marked, and refused from then on, since
/// any of its runs may have read what changed. Nothing is written and no figure is printed.
function spoiled(why) {
  for (const record of records) appendFileSync(allowed(record), `${spoiledLine(why.split('\n')[0])}\n`);
  return fail(`${why}\nThat is not what the runs began on. Nothing is written, and no figure is printed. The record under ${TARGET}/ is marked, and is refused until it is moved away: every run is made again`);
}
/// Every run opened its scenario and the tile from this worktree when it started, over hours. So once a step's runs
/// are made, and before anything is derived, written or printed, what they read is held to what they began on: the
/// binary's copy and each scenario by their hashes, the refusal of uncommitted files again, and the commit itself.
function stoodStill() {
  if (!existsSync(BIN.path) || sha256(readFileSync(BIN.path)) !== BIN.sha256) spoiled(`${BIN.path} changed while the runs were made`);
  for (const [path, hash] of Object.entries(scenarioHash)) {
    if (!existsSync(path) || sha256(readFileSync(path)) !== hash) spoiled(`the scenario ${path} changed while the runs were made`);
  }
  asCommitted(spoiled);
  const head = git('rev-parse', '--verify', 'HEAD').trim();
  if (head !== commit) spoiled(`the commit changed while the runs were made: it was ${commit} and is ${head}`);
}
/// A file, checked against itself before it is written: where a trial's go, or the one place of a file that counts,
/// written only where no file stands. Nothing of it is printed before this returns.
function put(name, file, mismatches) {
  const text = compactJson(file);
  const wrong = mismatches(JSON.parse(text));
  if (wrong.length > 0) fail(`${FILES[name]} is not what its own values give, at ${wrong.join('; ')}: nothing is written`);
  const path = trial ? `${TRIAL_DIR}/${FILES[name]}` : OUT;
  if (trial) writeFileSync(allowed(path), text);
  else writeFileSync(allowed(path), text, { flag: 'wx' });
  // Going on from a record changes one thing in a file, its count of runs reused. With that count at 0 the file is
  // the one a call with no record writes on the same day at the same commit, byte for byte, and its hash says so.
  const reused = file.about.runs.reused;
  console.log(`wrote ${path}, sha256 ${sha256(text)}${reused > 0 ? `; with its count of runs reused (${reused}) at 0, as a call with no interruption writes it, sha256 ${sha256(compactJson(withoutReuse(file)))}` : ''}`);
  return { file: JSON.parse(text), sha256: sha256(text) };
}

// 6. Before the run: the pilot, the count and the spread, in that order, each on the opening the pilot leaves.
if (args.mode === 'before' || trial) {
  const every = [...pilotRuns(plan), ...OPENINGS.flatMap((o) => countRuns(plan, o))];
  const record = opened('before', every, {});
  const pilotOf = await runsOf(record, 'the pilot', pilotRuns(plan));
  stoodStill();
  const decentralized = (fleet, seed) => pilotOf({ kind: 'pilot', fleet, cut: false, arm: 'decentralized', seed });
  const pilot = { decentralized, central: centralDifferences(plan, decentralized, (fleet, seed) => pilotOf({ kind: 'pilot', fleet, cut: false, arm: 'central', seed }).spans) };
  // A step that stops the family is written as it came, and no later step is made. A trial makes every step.
  const opening = pilotFigures(plan, pilot).opening_s ?? (trial ? OPENINGS[0] : null);
  let count = null;
  let spread = null;
  if (opening !== null) {
    count = countOf(opening, await runsOf(record, 'the count', countRuns(plan, opening)));
    stoodStill();
    if (countFigures(plan, opening, count).every_answer_is_yes || trial) {
      // Of the spread's runs nothing is kept: they are made again after an interruption, and their values are let go
      // once the standard deviations are worked.
      const valueOf = await runsOf(record, 'the spread', spreadRuns(plan, opening));
      stoodStill();
      spread = spreadDeviations(spreadValues(plan, (fleet, cut, arm, seed) => valueOf({ kind: 'spread', fleet, cut, opening_s: opening, arm, seed })));
    }
  }
  const before = put('before', beforeFigures({ plan, pilot, count, spread, made: made(record.reused) }), (file) => beforeMismatches(file, { study, real: !trial }));
  for (const line of beforeRuleLines(before.file)) console.log(line);
  if (!trial) for (const line of beforeFigureLines(before.file)) console.log(line);
  BEFORE = before;
}

// 7. The run: every run of the reading at the opening and on the seeds the file before the run gives.
if (args.mode === 'reading' || trial) {
  const { opening_s: opening, n } = decisionOf(BEFORE.file, plan);
  const runs = readingRuns(plan, n, opening);
  const record = opened('reading', runs, { opening_s: opening, seeds: n });
  const valueOf = await runsOf(record, 'the reading', runs);
  stoodStill();
  const reading = put('reading', readingFigures({
    plan,
    before: BEFORE.file,
    beforeSha256: BEFORE.sha256,
    run: (fleet, cut, arm, seed) => valueOf({ kind: 'full', fleet, cut, opening_s: opening, arm, seed }),
    partial: (fleet, arm, seed, to) => valueOf({ kind: 'partial', fleet, cut: true, opening_s: opening, arm, seed, to }),
    made: made(record.reused),
  }), (file) => readingMismatches(file, { before: BEFORE.file, beforeSha256: BEFORE.sha256, study, real: !trial }));
  for (const line of trial ? readingRuleLines(reading.file) : readingLines(reading.file)) console.log(line);
}

// 8. The spread made again, after the reading: its values are kept now, and its standard deviations set against the
// file's before the run.
if (args.mode === 'spread-again' || trial) {
  const opening = BEFORE.file.decision.opening_s;
  const runs = spreadRuns(plan, opening, 'spread-again');
  const record = opened('spread-again', runs, { opening_s: opening });
  const valueOf = await runsOf(record, 'the spread again', runs);
  stoodStill();
  const again = put('spread', spreadAgainFigures({
    plan,
    before: BEFORE.file,
    beforeSha256: BEFORE.sha256,
    value: (fleet, cut, arm, seed) => valueOf({ kind: 'spread-again', fleet, cut, opening_s: opening, arm, seed }),
    made: made(record.reused),
  }), (file) => spreadAgainMismatches(file, { before: BEFORE.file, beforeSha256: BEFORE.sha256, study, real: !trial }));
  const same = again.file.set_against_the_file_before_the_run;
  console.log(same.the_same_to_the_last_digit
    ? 'The spread made again gives the standard deviations and the counts of zeros of the file before the run, to the last digit.'
    : `The spread made again does NOT give the file before the run's, at ${same.differ.join(', ')}: that is reported with the reading, and the reading stands.`);
  // One binary on one machine gives one run: a trial whose spread differs from itself has found something.
  if (trial && !same.the_same_to_the_last_digit) process.exit(1);
}
console.log(`${workers} runs at a time; ${clock(elapsed())} in all`);

if (trial) {
  // What a run costs here, and from it the whole of each call that counts. Printed, and written nowhere.
  const opening = BEFORE.file.decision.opening_s;
  console.log(`timing, this machine, ${workers} runs at a time (the guard's ${guard.length} runs took ${clock(guardSeconds)}); core-seconds a run:`);
  for (const [key, xs] of [...seconds].sort(([a], [b]) => (a < b ? -1 : 1))) console.log(`  ${key}: ${(xs.reduce((x, y) => x + y, 0) / xs.length).toFixed(1)} s (${xs.length} runs)`);
  const whole = (name, runs) => {
    const cost = estimate(seconds, runs, workers);
    console.log(cost.missing.length > 0
      ? `  ${name}, ${runs.length} runs: no estimate, ${cost.missing.length} kinds of run were not timed here (taken from the record)`
      : `  ${name}, ${runs.length} runs: ${(cost.core_seconds / 3600).toFixed(1)} core-hours, about ${cost.hours.toFixed(1)} h here at ${workers} at a time`);
  };
  console.log(`what the calls that count would take, at an opening of ${opening} s, with the build and the guard before each:`);
  whole('--before', [...pilotRuns(PLAN), ...countRuns(PLAN, opening), ...spreadRuns(PLAN, opening)]);
  for (const n of SEED_COUNTS) whole(`the run on ${n} seeds`, readingRuns(PLAN, n, opening));
  whole('--spread-again', spreadRuns(PLAN, opening, 'spread-again'));
  console.log(`the trial's own fleets: ${FLEETS.join(', ')}; its files are under ${TRIAL_DIR}/, and node tools/metrics/scarce-again.mjs --verify ${TRIAL_DIR} checks them`);
}
