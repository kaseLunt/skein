#!/usr/bin/env node
// The grid the identity rule's constants are tuned on (design note docs/specs/2026-11-24-identity-under-scarcity.md,
// its addendum's "Seeds, and the order of work").
//
// A claim is resolved to one of the reader's own tracks by three constants (M2 spec section 5.2; custody.claim_sigma_m,
// claim_mismatch and claim_gate). docs/perf/identity/tuning.json holds, for each of the grid's twenty-seven points, a
// reading of the two cells the note names for tuning, where anything may be read: Valley Watch on the ideal channel,
// decentralized, at fifty drones on seeds 21 to 40 and at twelve on seeds 201 to 220. Per point and cell:
// - the claims the drones' rounds resolved, set against the truth (skein check-identity's `resolutions`), summed over
//   the cell's seeds, by the rule and by name;
// - the figure the note chooses by, the share of the claims resolved rightly, wrongly or missed that is wrong or
//   missed, and the claims resolved wrongly;
// - the gate's rows against that cell's "before" in docs/perf/identity/before.json, as a rehearsal that chooses
//   nothing: all eight on the fifty-drone cell, rows 1 to 5 on the twelve-drone one, which has no custody block.
// and, over the points, the choice by the note's rule. Every point is run on a copy of the scenario that differs in
// the three constants alone, written to a temporary directory: nothing committed selects a constant, and the choice
// is not applied here. No seed of the gate's is run: seeds 1 to 20 and 101 to 120 are read once, after the code is
// fixed.
//
// The proposed point is the M2 spec's, and the code's default point is whatever crates/skein-model/src/params.rs
// declares: the two need not be one. Every run checks the copy at the code's defaults, where it must run as the
// scenario itself, digest for digest.
//   node tools/metrics/identity-tuning.mjs                  run the grid and rewrite docs/perf/identity/tuning.json
//                                                            (the code committed; about half an hour)
// Each mode that writes a file refuses, before anything is built, once the code is no longer that of the commit the
// file names: the grid, --radio and --contested. A file is a reading of its commit, and is held to itself with no run.
//   node tools/metrics/identity-tuning.mjs --verify [FILE]  no run: the file's figures are its counts', its
//                                                            rehearsal rows their seeds' against the "before", and
//                                                            its choice the rule's
//   node tools/metrics/identity-tuning.mjs --points SIGMA,MISMATCH,GATE...
//                                                            run those points of the grid again on the code as it
//                                                            stands (committed) and set each beside the committed
//                                                            file's: every count, figure and rehearsal row. Writes
//                                                            nothing; exits 1 and names each difference if any. It
//                                                            prints, with no rule, the fifty-drone cell's transfers
//                                                            and those of them from a claim under another name
//
// docs/perf/identity/radio-probe.json is a probe beside the tuning, with no rule and no part in the choice. Both
// tuning cells are on the ideal channel, where a claim is read within a second of being made. The probe reads
// Valley Watch on the radio channel, decentralized, fifty drones, on seeds 21 to 40, the scenario as committed and
// so at the code's default constants: the claims resolved by the rule and by name, the figure, and the count's
// figures that the gate's rows 1 to 5 read, with the ideal cell's at the same constants beside them from tuning.json.
//   node tools/metrics/identity-tuning.mjs --radio          run the probe and rewrite the file (the code committed)
//   node tools/metrics/identity-tuning.mjs --verify-radio [FILE]
//                                                            no run: its figures are its counts', its rows' means
//                                                            their seeds', and the ideal cell beside it tuning.json's
//
// docs/perf/identity/contested-probe.json is a second probe, with no rule and no part in the choice either: Valley
// Watch with its jammers on, decentralized, fifty drones, on seeds 21 to 40, the count read before claims carried
// position and after, paired seed by seed on the figures the gate's rows 1 to 5 read. Its "before" half is a reading
// of d6ce1ee, the last commit before the rule was built: this code cannot make it again, and the file keeps it as it
// was read. Its "after" half is the scenario as committed, at the code's default constants.
//   node tools/metrics/identity-tuning.mjs --contested [--before RAW.json]
//                                                            run the "after" half on the code as it stands (committed)
//                                                            and rewrite the file. The "before" half is kept from the
//                                                            committed file; with --before it is taken from skein
//                                                            check-identity's output on the same cell, saved from a
//                                                            checkout of d6ce1ee, which is how the file was first
//                                                            made. Once the file holds a "before", --before is
//                                                            refused for any other: nothing can make that half
//                                                            again, so nothing replaces it
//   node tools/metrics/identity-tuning.mjs --verify-contested [FILE]
//                                                            no run: each half's rows' means are their seeds', the
//                                                            after's figures its counts', the paired rows the two
//                                                            halves', and the before the reading of d6ce1ee
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { IDEAL, SEEDS, cellCommand, fail, transfersFromAnotherName, writtenOn } from './identity-lib.mjs';
import {
  CONTESTED_BEFORE, CONTESTED_PROBE, GRID, KEYS, PARAMS, PROPOSED, RADIO_PROBE, TUNING, cellOf, choose, contestedHalf, contestedProbe,
  contestedProblems, defaultsOf, differences, keptBefore, pointNamed, pointOf, points, problems, radioProbe, radioProblems, samePoint, scenarioFor,
} from './identity-tuning-lib.mjs';

const here = process.cwd();
process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const BEFORE = 'docs/perf/identity/before.json';
const TUNED = 'docs/perf/identity/tuning.json';
const RADIO_FILE = 'docs/perf/identity/radio-probe.json';
const CONTESTED_FILE = 'docs/perf/identity/contested-probe.json';
/// What a reading is a reading of: a change under any of these is another behaviour's.
const CODE = ['crates', 'scenarios', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'];
const usage =
  'usage: node tools/metrics/identity-tuning.mjs [--verify [FILE] | --points SIGMA,MISMATCH,GATE... | --radio | --verify-radio [FILE] | ' +
  '--contested [--before RAW.json] | --verify-contested [FILE]]';
const [mode, ...rest] = process.argv.slice(2);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
/// A committed reading is of the commit it names (`commitOf` reads it out of the file). Once the code has changed since
/// that commit, a run would write another code's reading over it: refused before anything is built or run.
const refuseOver = (path, commitOf) => {
  if (!existsSync(path)) return;
  const commit = commitOf(read(path));
  try {
    git('diff', '--quiet', commit, '--', ...CODE);
  } catch {
    fail(writtenOn(path, commit));
  }
};
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

const about =
  'The identity rule\'s constants on the cells it is tuned on (docs/specs/2026-11-24-identity-under-scarcity.md, its ' +
  'addendum), from tools/metrics/identity-tuning.mjs. code_commit names the commit of the code it was read on, and ' +
  'before the file the rehearsal pairs with, by its SHA-256. grid lists the values of the three constants by which a ' +
  'claim is resolved to one of the reader\'s own tracks (M2 spec section 5.2): claim_sigma_m, the claimant\'s error ' +
  'in metres; claim_mismatch, the cost of a track of another identity than the claim names, in units of d2; ' +
  'claim_gate, the gate on d2. proposed is the M2 spec\'s point. defaults is the point the code had as its default ' +
  'on that commit, where a scenario that sets none of the three runs: the copy at that point was checked to run as ' +
  'the scenario itself. A file written before the two could differ has no defaults, and its were the proposed point. ' +
  'cells names the ' +
  'two tuning cells: Valley Watch on the ideal channel, decentralized, run from launch to the scenario\'s end, at fifty ' +
  'drones on seeds 21 to 40 and at twelve on seeds 201 to 220, each with its index in the "before". No seed of the ' +
  'gate\'s is in this file. ' +
  'points holds one entry for each of the grid\'s twenty-seven points, each run on a copy of the scenario that ' +
  'differs in the three constants alone. Under a point, cells holds its reading of each tuning cell. resolutions is ' +
  'skein check-identity\'s count of the claims resolved, summed over the cell\'s twenty seeds: read counts each claim ' +
  'of another drone\'s on a slot that a drone\'s allocation round resolved, once for each round that read it. The ' +
  'claimant\'s vehicle is the one its claim\'s position stood for, by the count\'s 50 m rule, on the tick the claim was ' +
  'made. by_rule reads each claim as the round did: right_same_name and right_other_name, read as on a track of the ' +
  'reader\'s that stands for that vehicle, under the claim\'s own identity or under another; wrong_same_name and ' +
  'wrong_other_name, read as on a track that stands for another vehicle; missed, read as on no track while the ' +
  'reader holds a confirmed track that stands for that vehicle; unresolved, read as on none while the reader holds ' +
  'no such track; and, in none of those, claimant_on_no_vehicle and track_on_no_vehicle. by_name reads the same ' +
  'claims, in the same run, as they were read before claims carried position: on the reader\'s confirmed track of ' +
  'the claim\'s own identity, if it holds one. set_against_none_missed and set_against_none_unresolved are the part ' +
  'of by_rule\'s missed and unresolved that the rule set against none of the reader\'s slots, because the reader ' +
  'holds a track of the claim\'s name and the claim fell outside its gate. ' +
  'figure is the note\'s: wrong and missed over right, wrong and missed, by the rule; figure_by_name is the same of ' +
  'by_name; wrong is the claims resolved wrongly by the rule. A point\'s own figure and figure_by_name are the means ' +
  'of its two cells\', and its wrong their sum. ' +
  'rehearsal is the gate\'s rows on the cell, each seed paired with its "before": rows lists for each row its rule, ' +
  'whether it holds, the mean before and after, the mean of before less after, its standard error and the seeds\' ' +
  'figures after, in seed order; holds and fails list the rows by number. The rows are the note\'s table: 1, ' +
  'duplicate-custody episodes over 30 s; 2, the same with gaps under a round bridged; 3, duplicated vehicle-ticks; ' +
  '4, drones on duty beyond a vehicle\'s slots, hand-over included, per tick; 5, vehicles with no drone on duty from ' +
  'first attended, per tick; 6, custody in the operator\'s picture; 7, custody transfers; 8, flips. The twelve-drone ' +
  'cell has rows 1 to 5, since no custody is read at that fleet. A rehearsal chooses nothing. ' +
  'choice is the note\'s rule over the points: the proposed point is kept if its figure is within a twentieth of ' +
  'the lowest, and otherwise the point within a twentieth of the lowest with the fewest resolved wrongly is chosen. ' +
  'lowest is the point of the lowest figure; margin is a twentieth of that figure, within the points whose figure is ' +
  'at most the lowest and the margin more, proposed_kept whether the proposed point is one of them, and chosen the ' +
  'point the rule gives. absolute is the same rule with a twentieth read as 0.05 of the share, given so that either ' +
  'reading of the sentence can be checked. The choice is reported and not applied here: defaults says what the code ' +
  'has.';

/// Each array of numbers on one line, so that a row's twenty seeds are a line and not twenty.
const text = (value) => `${JSON.stringify(value, null, 2).replace(/\[\n\s+(-?[\d.e+-]+(?:,\n\s+-?[\d.e+-]+)*)\n\s+\]/g, (_, list) => `[${list.split(/,\n\s+/).join(', ')}]`)}\n`;

const aboutRadio =
  'A probe of the identity rule on the radio channel (docs/specs/2026-11-24-identity-under-scarcity.md), from ' +
  'tools/metrics/identity-tuning.mjs --radio. It has no rule and no part in the choice of the rule\'s constants, and ' +
  'holds no seed of the gate\'s. The constants were tuned on two cells of the ideal channel ' +
  '(docs/perf/identity/tuning.json), where a claim is read within a second of being made; on the radio channel a ' +
  'claim is read older, and the gate around it, which grows with its age, is wider. code_commit names the commit of ' +
  'the code the probe was read on. constants is the point it ran at, the code\'s defaults on that commit: the ' +
  'scenario is run as committed, and sets none of the three. cell is Valley Watch on the radio channel ' +
  '(valley-watch-radio.json), decentralized, fifty drones, run from launch to the scenario\'s end on seeds 21 to 40, ' +
  'the seeds of the fifty-drone tuning cell, with skein check-identity\'s arguments. resolutions is that command\'s ' +
  'count of the claims resolved, summed over the twenty seeds, with by_rule, by_name, set_against_none_missed, ' +
  'set_against_none_unresolved and claims_not_kept as tuning.json\'s about describes them; figure is wrong and missed ' +
  'over right, wrong and missed, by the rule; figure_by_name the same of by_name; wrong the claims resolved wrongly ' +
  'by the rule. rows holds the figures of the count that the gate\'s rows 1 to 5 read, each with its seeds\' ' +
  'figures in seed order and their mean: 1, duplicate-custody episodes over 30 s; 2, the same with gaps under a round ' +
  'bridged; 3, duplicated vehicle-ticks; 4, drones on duty beyond a vehicle\'s slots, hand-over included, per tick; ' +
  '5, vehicles with no drone on duty from first attended, per tick. No "before" was read on the radio channel on ' +
  'these seeds, so no row is paired and none holds or fails. ideal sets beside them the fifty-drone tuning cell, the ' +
  'ideal channel on the same seeds at the same constants, from tuning.json\'s point: its figures of the claims ' +
  'resolved and the claims it read, and each row\'s mean before and after there, for the size of the fault and of ' +
  'its repair where both were read.';

const aboutContested =
  'A probe of the identity rule with the jammers on (docs/specs/2026-11-24-identity-under-scarcity.md, its second ' +
  'addendum), from tools/metrics/identity-tuning.mjs --contested. It has no rule and no part in the choice of the ' +
  'rule\'s constants, and holds no seed of the gate\'s. The gate is read on the ideal channel, where every claim is ' +
  'heard; here custodians may not hear each other\'s claims. cell is Valley Watch with its jammers on ' +
  '(valley-watch-contested.json), decentralized, fifty drones, run from launch to the scenario\'s end on seeds 21 to ' +
  '40, the seeds of the fifty-drone tuning cell, with skein check-identity\'s arguments. before and after are that ' +
  'command\'s output on two commits, each named by its code_commit. before is a reading of the last commit before ' +
  'claims carried position: the auction has changed since, so it cannot be made again from the code as it stands, ' +
  'and is kept as it was read. after is the scenario as committed on the code its code_commit names, which sets none ' +
  'of the three constants: constants is the point it ran at, the code\'s defaults on that commit. Under each half, ' +
  'final_digest names each seed\'s run, in seed order, and rows holds the figures of the count that the gate\'s rows ' +
  '1 to 5 read, each with its seeds\' figures in seed order and their mean: 1, duplicate-custody episodes over 30 s; ' +
  '2, the same with gaps under a round bridged; 3, duplicated vehicle-ticks; 4, drones on duty beyond a vehicle\'s ' +
  'slots, hand-over included, per tick; 5, vehicles with no drone on duty from first attended, per tick. The after ' +
  'has also the claims resolved, summed over the twenty seeds, with by_rule, by_name, set_against_none_missed, ' +
  'set_against_none_unresolved and claims_not_kept as tuning.json\'s about describes them; figure is wrong and missed ' +
  'over right, wrong and missed, by the rule; figure_by_name the same of by_name; wrong the claims resolved wrongly ' +
  'by the rule. The before was read on code that resolved no claim, and has none of it. paired sets the two halves ' +
  'together row by row, each seed with itself: the mean before and after, the mean of before less after, and its ' +
  'standard error, the sample standard deviation of the seeds\' differences (n - 1 below the line) over the square ' +
  'root of their number. No row holds or fails: the probe is reported beside the gate, and gates nothing.';

const named = (point) => KEYS.map((key) => `${key} ${point[key]}`).join(', ');

/// The build of the code as it stands, which must be committed: the commit it is of, and skein's commands on it.
function built() {
  // Past this line a build and a run begin. The tool's own tests ask for its refusals alone and set
  // `IDENTITY_TUNING_NO_RUN`: with it nothing is built or run, whatever a refusal let through.
  if (process.env.IDENTITY_TUNING_NO_RUN) fail('a run would begin here, and IDENTITY_TUNING_NO_RUN is set');
  const dirty = git('status', '--porcelain', '--', ...CODE);
  if (dirty) fail(`the code has changes that are not committed, so no commit names it:\n${dirty}`);
  // The commit the build is of: named now, since the runs take half an hour and HEAD may move under them.
  const commit = git('rev-parse', 'HEAD');
  execFileSync('cargo', ['build', '--release', '-p', 'skein-cli'], { stdio: 'inherit' });
  const SKEIN = join('target', 'release', 'skein');
  const skein = async (...args) => JSON.parse((await promisify(execFile)(SKEIN, args, { maxBuffer: 1 << 28 })).stdout);
  return { commit, skein };
}

/// The points `list` read on the code as it stands, which must be committed: each point's reading of the two tuning
/// cells, with the fifty-drone cell's transfers and those of them from a claim under another name beside it. The
/// copy is checked where the code's defaults put it.
async function readPoints(list) {
  const { commit, skein } = built();
  const before = read(BEFORE);
  const defaults = defaultsOf(readFileSync(PARAMS, 'utf8'));
  const scenarioText = readFileSync(IDEAL, 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'skein-identity-tuning-'));
  const copyAt = (name, point) => {
    const path = join(dir, `${name}.json`);
    writeFileSync(path, scenarioFor(scenarioText, resolve(dirname(IDEAL)), point));
    return path;
  };
  /// A tuning cell's two commands on `scenario`: the count, and custody where the cell carries it.
  const cell = async (spec, scenario) => {
    const args = cellCommand({ ...spec, scenario }).args;
    const identity = await skein('check-identity', ...args);
    const custody = spec.custody ? await skein('check-custody', '--scenario', scenario, '--seeds', String(SEEDS), '--first', String(spec.first), '--min', '0') : null;
    return { identity, custody };
  };
  /// The copy changes nothing but the constants: with the code's own defaults written into it, its runs of a cell
  /// are the scenario's own, digest for digest. `identity` is the copy's reading of the cell at the defaults.
  const asItself = async (spec, identity) => {
    const own = await skein('check-identity', ...cellCommand(spec).args);
    if (JSON.stringify(own.seeds) !== JSON.stringify(identity.seeds)) fail(`the copy of the scenario with the code's default constants (${named(defaults)}) does not run as the scenario itself`);
  };
  try {
    const all = [];
    const transfers = [];
    let checked = false;
    for (const [k, point] of list.entries()) {
      const copy = copyAt(`point-${k}`, point);
      const cells = [];
      for (const spec of TUNING) {
        const { identity, custody } = await cell(spec, copy);
        if (samePoint(point, defaults)) {
          await asItself(spec, identity);
          checked = true;
        }
        cells.push(cellOf(spec, before.cells[spec.index], identity, custody));
        if (custody) transfers[k] = transfersFromAnotherName(custody);
      }
      all.push(pointOf(point, cells));
      console.error(`${k + 1}/${list.length}  ${named(point)}: figure ${all.at(-1).figure}`);
    }
    if (!checked) {
      // The defaults are none of the points read: a copy of their own, read for the check alone.
      const copy = copyAt('defaults', defaults);
      for (const spec of TUNING) await asItself(spec, (await cell({ ...spec, custody: false }, copy)).identity);
    }
    return { commit, before, defaults, all, transfers };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function run() {
  const { commit, before, defaults, all } = await readPoints(points());
  return {
    about,
    code_commit: commit,
    before: { file: BEFORE, sha256: sha256(BEFORE), code_commit: before.code_commit },
    grid: GRID,
    proposed: PROPOSED,
    defaults,
    cells: TUNING.map((spec) => ({ scenario: spec.scenario, arm: spec.arm, drones: spec.drones, seeds: [spec.first, spec.first + SEEDS - 1], before_cell: spec.index, rows: spec.custody ? 8 : 5 })),
    points: all,
    choice: choose(all),
  };
}

if (mode === undefined && rest.length === 0) {
  refuseOver(TUNED, (tuning) => tuning.code_commit);
  const made = await run();
  const wrong = problems(made, read(BEFORE));
  if (wrong.length) fail(`the tuning made is not sound:\n${wrong.join('\n')}`);
  mkdirSync(dirname(TUNED), { recursive: true });
  writeFileSync(TUNED, text(made));
  console.log(`wrote ${TUNED}`);
  console.log(JSON.stringify(made.choice, null, 2));
} else if (mode === '--verify' && rest.length <= 1) {
  const path = rest[0] ? resolve(here, rest[0]) : TUNED;
  const tuning = read(path);
  const wrong = problems(tuning, read(BEFORE));
  if (tuning.before?.sha256 !== sha256(BEFORE)) wrong.push(`it was paired with another "before" than ${BEFORE}`);
  if (readFileSync(path, 'utf8') !== text(tuning)) wrong.push('it is not written as this tool writes it');
  if (wrong.length) {
    console.error(`${path} is not a sound tuning:\n${wrong.join('\n')}`);
    process.exit(1);
  }
  const c = tuning.choice;
  console.log(`${path}: its figures are its counts', its rehearsal its seeds', its choice the rule's: ${KEYS.map((k) => `${k} ${c.chosen[k]}`).join(', ')}${c.proposed_kept ? ' (the proposed point, kept)' : ''}`);
} else if (mode === '--radio' && rest.length === 0) {
  refuseOver(RADIO_FILE, (probe) => probe.code_commit);
  const tuning = read(TUNED);
  const { commit, skein } = built();
  const defaults = defaultsOf(readFileSync(PARAMS, 'utf8'));
  const identity = await skein('check-identity', ...cellCommand(RADIO_PROBE).args);
  if ((identity.arm ?? null) !== null) fail('check-identity ran an arm, not the scenario as written');
  const made = { about: aboutRadio, code_commit: commit, tuning: { file: TUNED, sha256: sha256(TUNED) }, ...radioProbe(identity, defaults, tuning) };
  const wrong = radioProblems(made, tuning);
  if (wrong.length) fail(`the probe made is not sound:\n${wrong.join('\n')}`);
  mkdirSync(dirname(RADIO_FILE), { recursive: true });
  writeFileSync(RADIO_FILE, text(made));
  console.log(`wrote ${RADIO_FILE}`);
  console.log(`figure ${made.figure} by the rule (${made.ideal.figure} on the ideal cell), ${made.figure_by_name} by name; rows 1 to 5 means ${made.rows.map((r) => r.mean).join(', ')}`);
} else if (mode === '--verify-radio' && rest.length <= 1) {
  const path = rest[0] ? resolve(here, rest[0]) : RADIO_FILE;
  const probe = read(path);
  const wrong = radioProblems(probe, read(TUNED));
  if (probe.tuning?.sha256 !== sha256(TUNED)) wrong.push(`the ideal cell beside it was read from another tuning than ${TUNED}`);
  if (readFileSync(path, 'utf8') !== text(probe)) wrong.push('it is not written as this tool writes it');
  if (wrong.length) {
    console.error(`${path} is not a sound probe:\n${wrong.join('\n')}`);
    process.exit(1);
  }
  console.log(`${path}: its figures are its counts', its rows' means their seeds', the ideal cell beside it the tuning's: figure ${probe.figure} at ${named(probe.constants)}`);
} else if (mode === '--contested' && (rest.length === 0 || (rest.length === 2 && rest[0] === '--before'))) {
  // The "before" half is a reading of a commit this code cannot run as: kept from the committed file, or taken from
  // skein check-identity's own output saved from a checkout of that commit. Which commit a saved output was made on is
  // not in it: the half is recorded as `CONTESTED_BEFORE`'s on the word of whoever passes it, and must be a count that
  // resolved no claim, as that code's was.
  const before = rest.length === 2 ? contestedHalf(read(resolve(here, rest[1])), CONTESTED_BEFORE) : read(CONTESTED_FILE).before;
  if ('resolutions' in before) fail(`the "before" resolves claims, which the code of ${CONTESTED_BEFORE} could not: it is not a reading of that commit`);
  // Once the file is committed its "before" is the reading of that commit, kept as it was read, and no code since can
  // make it. `--before` made the file; it may pass the same reading again and may not put another in its place, which
  // nothing here could tell from a reading of that commit. Refused before anything is built or run.
  const kept = rest.length === 2 && existsSync(CONTESTED_FILE) ? read(CONTESTED_FILE).before : null;
  if (kept !== null && JSON.stringify(before) !== JSON.stringify(kept)) fail(keptBefore(CONTESTED_FILE));
  // The "after" half is a reading too, of the commit it names.
  refuseOver(CONTESTED_FILE, (probe) => probe.after.code_commit);
  const { commit, skein } = built();
  const defaults = defaultsOf(readFileSync(PARAMS, 'utf8'));
  const identity = await skein('check-identity', ...cellCommand(CONTESTED_PROBE).args);
  const made = { about: aboutContested, ...contestedProbe(before, contestedHalf(identity, commit), defaults) };
  const wrong = contestedProblems(made);
  if (wrong.length) fail(`the probe made is not sound:\n${wrong.join('\n')}`);
  mkdirSync(dirname(CONTESTED_FILE), { recursive: true });
  writeFileSync(CONTESTED_FILE, text(made));
  console.log(`wrote ${CONTESTED_FILE}`);
  console.log(`figure ${made.after.figure} by the rule, ${made.after.figure_by_name} by name; rows 1 to 5 before ${made.paired.map((r) => r.before_mean).join(', ')}; after ${made.paired.map((r) => r.after_mean).join(', ')}`);
} else if (mode === '--verify-contested' && rest.length <= 1) {
  const path = rest[0] ? resolve(here, rest[0]) : CONTESTED_FILE;
  const probe = read(path);
  const wrong = contestedProblems(probe);
  if (readFileSync(path, 'utf8') !== text(probe)) wrong.push('it is not written as this tool writes it');
  if (wrong.length) {
    console.error(`${path} is not a sound probe:\n${wrong.join('\n')}`);
    process.exit(1);
  }
  const first = probe.paired[0];
  console.log(
    `${path}: each half's rows' means are their seeds', the after's figures its counts', the paired rows the two halves': ` +
    `episodes over 30 s ${first.before_mean} before (${probe.before.code_commit.slice(0, 7)}) and ${first.after_mean} after (${probe.after.code_commit.slice(0, 7)})`,
  );
} else if (mode === '--points' && rest.length >= 1) {
  const list = rest.map(pointNamed);
  const committed = read(TUNED);
  if (committed.before?.sha256 !== sha256(BEFORE)) fail(`${TUNED} was paired with another "before" than ${BEFORE}`);
  const { commit, defaults, all, transfers } = await readPoints(list);
  console.log(`code ${commit}, its defaults ${named(defaults)}; ${TUNED} was read on ${committed.code_commit}`);
  let differing = 0;
  all.forEach((point, k) => {
    const differs = differences(committed.points.find((p) => samePoint(p, point)), point);
    differing += differs.length;
    const fifty = point.cells.find((c) => c.drones === 50).rehearsal;
    console.log(`${named(point)}: ${differs.length ? `DIFFERS from the committed file in ${differs.length} places` : 'equal to the committed file in every count, figure and rehearsal row'}`);
    for (const d of differs.slice(0, 40)) console.log(`  ${d}`);
    console.log(`  fifty drones: ${fifty.fails.length === 0 ? 'all eight rows hold' : fifty.fails.length === 1 ? `row ${fifty.fails[0]} fails` : `rows ${fifty.fails.join(', ')} fail`}; beside row 7, with no rule: ${transfers[k].from_another_name} of ${transfers[k].transfers} transfers were from a claim under another name`);
  });
  process.exitCode = differing ? 1 : 0;
} else {
  throw new Error(usage);
}
