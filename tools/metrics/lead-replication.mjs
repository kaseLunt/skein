#!/usr/bin/env node
// The lead, read again on seeds nothing has read (design note docs/specs/2026-11-22-why-decentralized.md, its fifth
// addendum, which is the rule and was committed before this tool existed). Two arms, the decentralized team and the
// central controller; two codes, the third reading's (4bef17a) and the code as it stands. The cell, Valley Watch on
// the ideal channel, on both codes on seeds 3001 to 3480; the study's fourteen settings on the new code on seeds 3001
// to 3240; and what the review saw, seeds 1001 to 1120, made again and kept apart. 8,760 runs. The seeds are constants
// (tools/metrics/lead-replication-lib.mjs, `PLAN`) and no argument changes them.
//
// THE RUN THAT COUNTS IS MADE ONCE. It is the tool with no argument, and whoever builds or changes the tool does not
// make it. It refuses when its file exists, and no flag makes it again.
//   node tools/metrics/lead-replication.mjs                 the run that counts: hours. In order: refuse if
//                                                           docs/perf/why-decentralized/replication.json exists; refuse
//                                                           a setting of cargo's that sends a build elsewhere; refuse
//                                                           uncommitted code, scenarios, tool or readings; stop if a
//                                                           file the study runs differs from 4bef17a's; build both
//                                                           codes; the guard; every run; hold what the runs read to
//                                                           what they began on; derive, classify, write the file; and
//                                                           only then print the reading
//   node tools/metrics/lead-replication.mjs --trial         the same in miniature on seeds 1 to 12, written under
//                                                           target/lead-replication/ and never under docs/. It checks
//                                                           every value it makes against the committed study, and
//                                                           prints what a run costs and what the whole run would
//   node tools/metrics/lead-replication.mjs --guard         the two builds and the guard alone
//   node tools/metrics/lead-replication.mjs --verify [FILE] no build and no run: the file (the committed one by
//                                                           default) made again from its own per-seed values
// - The old code is built under target/lead-replication/old-4bef17a/ from that commit's crates, Cargo.toml, Cargo.lock
//   and rust-toolchain.toml, with a target directory of its own. Each binary is copied beside it under its SHA-256,
//   and the copies are what run.
// - The guard: the old binary must give sweep-third.json's custody and watch in both arms at the baseline on seeds
//   12, 41 and 55, the new one sweep.json's, and the new one sweep.json's at each of the fourteen settings on seed 33.
//   On any difference it says which value, stops, and nothing is written.
// - While it runs it prints counts and time alone, to stderr. No custody, watch or difference is printed until the
//   file is written.
// - Every run opens its scenario and the tile from this worktree as it starts, over hours. So when the runs are made,
//   and before anything is derived, written or printed, what they read is held again to what they began on: both
//   binaries and each setting's scenario by hash, the two refusals of uncommitted code and of a changed study file,
//   and the commit. On any difference nothing is written, no figure is printed, and the record is marked and refused.
// - Each finished run is appended to a record under target/lead-replication/, and a run already there is not made
//   again: an interrupted run goes on where it stopped. A record made by other binaries is refused. A run that fails
//   is another matter: it is marked in the record, and the record is refused from then on (the addendum: the cause is
//   found and the whole reading is made again). A run ended from outside, by a signal or with its console, is an
//   interruption and no failure.
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CARGO_ELSEWHERE, CODES, CODE_PATHS, OLD_COMMIT, OLD_PATHS, OUT, PLAN, STUDY, TARGET, TRIAL, TRIAL_OUT, cacheHeader,
  cacheLine, clock, cutShort, estimate, fail, failedLine, guardRuns, heldMismatches, mayWrite, parseArgs, planRuns, readCache,
  readingLines, replicationFigures, replicationMismatches, runKey, settings, spoiledLine, studyFiles, timingKey, unsound,
  withoutReuse,
} from './lead-replication-lib.mjs';
import { ARMS, BASELINE, FAMILIES, checkedStep, compactJson, limiter, runArgs, runFigures } from './why-decentralized-lib.mjs';

const args = parseArgs(process.argv.slice(2));
// A file to verify is named from where the tool was called; everything else from the repository's root.
const asked = args.file === null ? null : resolve(args.file);
process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const committedStudy = () => ({ old: read(STUDY.old), new: read(STUDY.new) });

if (args.mode === 'verify') {
  const path = asked ?? OUT;
  if (!existsSync(path)) fail(asked ? `no ${path}` : `no ${OUT} yet: the reading has not been made`);
  const file = read(path);
  // The committed file is the run that counts, and no trial; a file that is named may be either. (Windows names a
  // file without regard to case.)
  const named = (p) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
  const wrong = replicationMismatches(file, { all: settings(read), study: committedStudy(), reading: named(path) === named(OUT) });
  for (const where of wrong) console.error(`${path}, ${where}`);
  if (wrong.length > 0) process.exit(1);
  console.log(
    `${path} (${file.about.kind}): every figure, every "could have shown", the outcome and the claims are what its per-seed values ` +
    `give; its seeds and its ${file.about.runs.total} runs are the tool's; the review's seeds enter no figure outside their block; ` +
    'and the guard\'s values are the committed study\'s',
  );
  process.exit(0);
}

// 1. One run. The reading is made once, and no flag makes it again.
if (args.mode === 'reading' && existsSync(OUT)) {
  fail(`${OUT} exists: the reading is made once, and nothing makes it again. --verify checks the file; --trial runs the tool on seeds of the study`);
}
// Cargo is not to be sent elsewhere: both builds name their target directory, and a setting that would move it is
// refused and not overridden.
for (const name of CARGO_ELSEWHERE) {
  if (process.env[name] !== undefined) fail(`${name} is set: both codes are built where the tool looks for them. Unset it`);
}
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
/// Steps 2 and 3, asked before anything is built and asked again when the runs are made. `refuse` is how a
/// difference is refused: at the start, as any refusal; at the end, with the record marked.
function asCommitted(refuse) {
  // 2. The code as it stands is a commit's, and so are the tool, the committed readings it holds each binary to, and
  // cargo's configuration.
  const uncommitted = git('status', '--porcelain', '--', ...CODE_PATHS);
  if (uncommitted !== '') refuse(`uncommitted changes under ${CODE_PATHS.join(', ')}: the code as it stands is a commit's\n${uncommitted}`);
  // 3. Both codes run the scenario files as they stand, so none the study runs may differ from the old commit's.
  try {
    execFileSync('git', ['cat-file', '-e', `${OLD_COMMIT}^{commit}`], { stdio: 'ignore' });
  } catch {
    refuse(`this checkout does not have the commit ${OLD_COMMIT}: the old code cannot be built from it`);
  }
  const moved = git('diff', '--name-only', OLD_COMMIT, 'HEAD', '--', ...studyFiles(read));
  if (moved !== '') refuse(`a file the study runs differs between ${OLD_COMMIT} and this commit:\n${moved}`);
}
asCommitted(fail);

// Past this line a build and a run begin. The tool's own tests ask for its refusals alone and set
// `LEAD_REPLICATION_NO_RUN`: with it nothing is built or run, whatever a refusal above let through.
if (process.env.LEAD_REPLICATION_NO_RUN) fail('a run would begin here, and LEAD_REPLICATION_NO_RUN is set');

/// Every path this tool writes passes here: a mode writes where `mayWrite` lets it, and nowhere else.
function allowed(path) {
  if (!mayWrite(args.mode, path)) fail(`the mode ${args.mode} does not write ${path}`);
  mkdirSync(dirname(path), { recursive: true });
  return path;
}
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const EXE = process.platform === 'win32' ? '.exe' : '';
const started = performance.now();
const elapsed = () => (performance.now() - started) / 1000;

// 4. The two codes. The new one is this checkout's; the old one is the old commit's files, each written as the commit
// has it, with nothing else beside them.
const OLD_DIR = `${TARGET}/old-${OLD_COMMIT}`;
function writeOldCode() {
  const entries = git('ls-tree', '-r', '-z', OLD_COMMIT, '--', ...OLD_PATHS).split('\0').filter((line) => line !== '').map((line) => {
    const [, type, blob, path] = line.match(/^\d+ (\w+) ([0-9a-f]+)\t(.*)$/s) ?? fail(`${OLD_COMMIT}: an entry that is none, ${line}`);
    if (type !== 'blob') fail(`${OLD_COMMIT}: ${path} is no file`);
    return { blob, path };
  });
  if (entries.length === 0) fail(`${OLD_COMMIT}: nothing under ${OLD_PATHS.join(', ')}`);
  for (const { blob, path } of entries) {
    const bytes = execFileSync('git', ['cat-file', 'blob', blob], { maxBuffer: 1 << 28 });
    const to = `${OLD_DIR}/${path}`;
    // A file already as the commit has it is left alone, so that a second build has nothing to do.
    if (!existsSync(to) || !readFileSync(to).equals(bytes)) writeFileSync(allowed(to), bytes);
  }
  // Nothing of another code stands beside them. The folder's own target directory is the build's, and is not looked in.
  const of = new Set(entries.map((e) => e.path));
  const strays = (folder) => readdirSync(`${OLD_DIR}/${folder}`, { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}${entry.name}`;
    if (entry.isDirectory()) return path === 'target' ? [] : strays(`${path}/`);
    return of.has(path) ? [] : [path];
  });
  for (const path of strays('')) rmSync(allowed(`${OLD_DIR}/${path}`));
  return entries.length;
}
/// A built binary, copied under its SHA-256: the copy is what runs, so that a build made while the runs go on changes
/// nothing. `exe` is the copy's whole path, as the system runs it.
function kept(built) {
  const hash = sha256(readFileSync(built));
  const path = `${TARGET}/bin/${hash}/skein${EXE}`;
  if (!existsSync(path) || sha256(readFileSync(path)) !== hash) copyFileSync(built, allowed(path));
  return { path, exe: resolve(path), sha256: hash };
}
const commits = { old: git('rev-parse', '--verify', `${OLD_COMMIT}^{commit}`).trim(), new: git('rev-parse', '--verify', 'HEAD').trim() };
// One command for both codes, each from its own folder: the commit's own lock, and a target directory that is named,
// so that no configuration of cargo's sends the build anywhere but where the binary is then looked for.
const BUILD = ['build', '--release', '--locked', '-p', 'skein-cli', '--target-dir', 'target'];
execFileSync('cargo', BUILD, { stdio: 'inherit' });
console.error(`lead-replication: the old code, ${writeOldCode()} files of ${OLD_COMMIT}, is under ${OLD_DIR}`);
execFileSync('cargo', BUILD, { stdio: 'inherit', cwd: OLD_DIR });
const BIN = { old: kept(`${OLD_DIR}/target/release/skein${EXE}`), new: kept(`target/release/skein${EXE}`) };
if (BIN.old.sha256 === BIN.new.sha256) fail('the two codes built one binary');
console.log(`the old code, ${commits.old}: ${BIN.old.path}`);
console.log(`the new code, ${commits.new}: ${BIN.new.path}`);

// The settings' scenarios: the baseline's is the committed file, and a step's is written from the committed one with
// only its window changed, as the study's tool writes it.
const all = settings(read);
const study = committedStudy();
const REBASE = '../../../scenarios/';
const scenarioOf = new Map();
const scenarioHash = {};
for (const s of all) {
  const { family, step } = s.points[0];
  if (family === null) {
    scenarioOf.set(s.key, BASELINE);
    scenarioHash[s.key] = sha256(readFileSync(BASELINE));
  } else {
    const f = FAMILIES.find((x) => x.key === family);
    const text = `${JSON.stringify(checkedStep(f, read(f.scenario), step, REBASE), null, 2)}\n`;
    const path = `${TARGET}/steps/${s.key}.json`;
    // A file already as it should be is left alone: a run of another call of this tool may be reading it.
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) writeFileSync(allowed(path), text);
    scenarioOf.set(s.key, path);
    scenarioHash[s.key] = sha256(text);
  }
}

// One `skein run` a worker, and four cores left to the machine: each run is one thread.
const workers = Math.max(1, availableParallelism() - 4);
const limit = limiter(workers);
const running = new Set();
process.on('exit', () => {
  for (const child of running) child.kill();
});
/// One run: its custody, its watch and its digest, and the seconds it took once it had a worker. A summary that names
/// another arm or seed than was asked for is refused, and so is one whose custody or watch is no share, or whose digest
/// is none: a run that failed, said by the value's name and never by the value.
const skein = (run) => limit(() => new Promise((done, failed) => {
  const from = performance.now();
  const child = execFile(BIN[run.code].exe, runArgs(scenarioOf.get(run.setting), run.arm, run.seed), { maxBuffer: 1 << 28 }, (error, stdout) => {
    running.delete(child);
    try {
      if (error) throw error;
      let summary;
      try {
        summary = JSON.parse(stdout);
      } catch {
        // Said without the parser's own words, which quote what was printed.
        fail(`the run ${runKey(run)} printed no summary that can be read`);
      }
      if (summary.arm !== ARMS[run.arm].run || summary.seed !== run.seed) fail(`the run ${runKey(run)} is named ${summary.arm}, seed ${summary.seed}`);
      const r = runFigures(summary);
      const value = { custody: r.custody, watched: r.watched, digest: r.final_digest };
      if (unsound(value).length > 0) fail(`the run ${runKey(run)} gave no ${unsound(value).join(', ')} that can be taken`);
      done({ ...value, seconds: (performance.now() - from) / 1000 });
    } catch (caught) {
      failed(caught);
    }
  });
  running.add(child);
}));

// 5. The guard: each binary held to what is committed, before any run that counts.
const guardFrom = performance.now();
const guard = await Promise.all(guardRuns(all).map(async (run) => ({ ...run, ...(await skein(run)) })));
const guardSeconds = (performance.now() - guardFrom) / 1000;
const unheld = heldMismatches(study, all, guard);
if (unheld.differ.length > 0 || unheld.checked !== guard.length) {
  for (const line of unheld.differ) console.error(line);
  console.error(`the guard failed: ${unheld.differ.length} values of ${2 * guard.length} are not the committed study's. Nothing is written. Find the cause before anything else`);
  process.exit(1);
}
// The guard's values are the committed study's, on its seeds. The run that counts prints no custody at all until its
// file is written, these included: they are in the file's `about`.
if (args.mode !== 'reading') {
  for (const g of guard) console.log(`guard: the ${g.code} code, ${g.setting}, ${g.arm}, seed ${g.seed}: custody ${g.custody}, watched ${g.watched}, as ${STUDY[g.code]} has them`);
}
console.log(`the guard holds: ${guard.length} runs, ${2 * guard.length} values, each the committed study's (${clock(guardSeconds)})`);
if (args.mode === 'guard') process.exit(0);

// 6. Every run of the plan. The record of an interrupted run is read first: made by these binaries on these scenarios,
// or refused.
const plan = args.mode === 'reading' ? PLAN : TRIAL;
const RECORD = `${TARGET}/${plan === TRIAL ? 'trial-' : ''}runs.jsonl`;
const header = `${JSON.stringify(cacheHeader(plan, { old: BIN.old.sha256, new: BIN.new.sha256 }, scenarioHash))}\n`;
const runs = planRuns(plan, all);
let had = new Map();
if (existsSync(RECORD)) {
  const record = readCache(readFileSync(RECORD, 'utf8'), JSON.parse(header), new Set(runs.map(runKey)));
  had = record.runs;
  // A last line cut short is dropped from the file, and a record with nothing in it begins again with what makes it.
  if (record.torn || record.keep === '') writeFileSync(allowed(RECORD), record.keep || header);
} else {
  writeFileSync(allowed(RECORD), header);
}
const results = new Map(had);
const reused = runs.filter((run) => had.has(runKey(run))).length;
const seconds = new Map();
let done = reused;
let said = 0;
const runsFrom = performance.now();
/// Counts and time, and nothing else: runs done of the total, elapsed, and what is left at the rate of the runs made.
/// A line a minute through the hours of the run that counts, and four a minute in a trial.
function progress(always) {
  if (!always && performance.now() - said < (plan === TRIAL ? 15000 : 60000)) return;
  said = performance.now();
  const each = (performance.now() - runsFrom) / 1000 / (done - reused);
  const left = done > reused ? `, about ${clock(each * (runs.length - done))} left` : '';
  console.error(`lead-replication: ${done} of ${runs.length} runs (${reused} from the record), ${clock(elapsed())} elapsed${left}`);
}
progress(true);
/// An interruption: the record is left as it stands, and the same command goes on from it.
function interrupted(how) {
  console.error(`lead-replication: interrupted (${how}) at ${done} of ${runs.length} runs. Nothing is written. Those made are in ${RECORD}, and the same command goes on from them`);
  return process.exit(130);
}
// The keys' interruption, a request to end, the console's closing, and Windows' Ctrl-Break.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => interrupted(signal));
let failing = false;
/// A run that gave no figures. Cut short from outside (`cutShort`), it is an interruption, whichever of this process
/// and its runs hears of it first: an interruption that reaches this process ends it within the second. Otherwise the
/// run failed: it is marked in the record, which is refused from then on.
async function failedRun(run, error) {
  if (failing) return new Promise(() => {});
  failing = true;
  await new Promise((go) => setTimeout(go, 1000));
  if (cutShort(error)) return interrupted(`the run ${runKey(run)} was ended from outside`);
  appendFileSync(allowed(RECORD), `${failedLine(run)}\n`);
  // What the command was and what `skein` said of it on stderr, or this tool's own refusal of its summary: no figure.
  console.error(`lead-replication: the run ${runKey(run)} failed: ${String(error.message ?? error).trim().split('\n').slice(0, 3).join(' | ')}`);
  console.error(`Nothing is written. The addendum: the cause is found and the whole reading is made again on the same seeds. ${RECORD} is marked, and is refused until it is moved away`);
  return process.exit(1);
}
await Promise.all(runs.filter((run) => !had.has(runKey(run))).map(async (run) => {
  const got = await skein(run).catch((error) => failedRun(run, error));
  const value = { custody: got.custody, watched: got.watched, digest: got.digest };
  appendFileSync(allowed(RECORD), `${cacheLine(run, value)}\n`);
  results.set(runKey(run), value);
  seconds.set(timingKey(run), [...(seconds.get(timingKey(run)) ?? []), got.seconds]);
  done += 1;
  progress(done === runs.length);
}));

/// What the runs read is no longer what they began on: the record is marked, and refused from then on, since any of
/// its runs may have read what changed. Nothing is written and no figure is printed.
function spoiled(why) {
  appendFileSync(allowed(RECORD), `${spoiledLine(why.split('\n')[0])}\n`);
  return fail(`${why}\nThat is not what the runs began on. Nothing is written, and no figure is printed. ${RECORD} is marked, and is refused until it is moved away: every run is made again`);
}
/// Every run opened its scenario and the tile from this worktree when it started, over hours. So once the runs are
/// made, and before anything is derived, written or printed, what they read is held to what they began on: the two
/// binaries' copies and each setting's scenario by their hashes, the code as a commit's and the study's files as the
/// old commit's by steps 2 and 3 again, and the commit itself.
function stoodStill() {
  for (const code of CODES) {
    if (!existsSync(BIN[code].path) || sha256(readFileSync(BIN[code].path)) !== BIN[code].sha256) spoiled(`${BIN[code].path} changed while the runs were made`);
  }
  for (const s of all) {
    const path = scenarioOf.get(s.key);
    if (!existsSync(path) || sha256(readFileSync(path)) !== scenarioHash[s.key]) spoiled(`the scenario of ${s.key}, ${path}, changed while the runs were made`);
  }
  asCommitted(spoiled);
  const head = git('rev-parse', '--verify', 'HEAD').trim();
  if (head !== commits.new) spoiled(`the commit changed while the runs were made: it was ${commits.new} and is ${head}`);
}
stoodStill();

// 7. Derive, classify, check the file against itself, write it, and only then print the reading.
const now = new Date();
const file = replicationFigures({
  plan,
  all,
  run: (code, key, arm, seed) => results.get(runKey({ code, setting: key, arm, seed })) ?? fail(`no run ${code} ${key} ${arm} ${seed}`),
  study,
  made: {
    date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
    commits,
    binaries: { old: BIN.old.sha256, new: BIN.new.sha256 },
    guard,
    reused,
  },
});
const text = compactJson(file);
const wrong = replicationMismatches(JSON.parse(text), { all, study, reading: plan === PLAN });
if (wrong.length > 0) fail(`the file is not what its own per-seed values give, at ${wrong.join('; ')}: nothing is written`);
if (plan === TRIAL) {
  // A trial checks itself: every value it made is one the committed study holds, and must be that value.
  const checked = heldMismatches(study, all, runs.map((run) => ({ ...run, ...results.get(runKey(run)) })));
  for (const line of checked.differ) console.error(line);
  if (checked.differ.length > 0 || checked.checked !== runs.length) {
    console.error(`the trial failed: ${checked.differ.length} values differ from the committed study, and ${checked.checked} of ${runs.length} runs were held to it. Nothing is written`);
    process.exit(1);
  }
  writeFileSync(allowed(TRIAL_OUT), text);
  console.log(`the trial holds: each of its ${runs.length} runs gave the custody and the watch the committed study has for it`);
} else {
  // The reading's file is made once: written only where no file stands.
  writeFileSync(allowed(OUT), text, { flag: 'wx' });
}
// Going on from a record changes one thing in the file, its count of runs reused. With that count at 0 the file is
// the one a call with no record writes on the same day at the same commit, byte for byte, and its hash says so.
console.log(
  `wrote ${plan === TRIAL ? TRIAL_OUT : OUT}, sha256 ${sha256(text)}` +
  `${reused > 0 ? `; with its count of runs reused (${reused}) at 0, as a run with no interruption writes it, sha256 ${sha256(compactJson(withoutReuse(file)))}` : ''}`,
);
for (const line of readingLines(file)) console.log(line);
console.log(`${runs.length} runs, ${reused} of them from the record of an interrupted run; ${workers} at a time; ${clock(elapsed())} in all`);

if (plan === TRIAL) {
  // What a run costs here, and from it the whole of the run that counts. Printed, and written nowhere.
  const keys = [...new Set(runs.map(timingKey))];
  console.log(`timing, this machine, ${workers} runs at a time (the guard's ${guard.length} runs took ${clock(guardSeconds)}):`);
  for (const key of keys) {
    const xs = seconds.get(key);
    console.log(xs ? `  ${key}: ${(xs.reduce((x, y) => x + y, 0) / xs.length).toFixed(1)} s a run (${xs.length} runs)` : `  ${key}: no run made, all from the record`);
  }
  const counted = planRuns(PLAN, all);
  const whole = estimate(seconds, counted, workers);
  console.log(
    whole.missing.length > 0
      ? `no estimate of the run that counts: ${whole.missing.length} of its ${keys.length} kinds of run were not timed here (taken from the record)`
      : `the run that counts is ${counted.length} runs: ${(whole.core_seconds / 3600).toFixed(1)} core-hours, about ${whole.hours.toFixed(1)} h here at ${workers} at a time, ` +
        'with the guard and the two builds before them',
  );
}
