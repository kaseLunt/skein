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
//   node tools/metrics/identity-tuning.mjs                  run the grid and rewrite docs/perf/identity/tuning.json
//                                                            (the code committed; about half an hour)
//   node tools/metrics/identity-tuning.mjs --verify [FILE]  no run: the file's figures are its counts', its
//                                                            rehearsal rows their seeds' against the "before", and
//                                                            its choice the rule's
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { IDEAL, SEEDS, cellCommand, fail } from './identity-lib.mjs';
import { GRID, KEYS, PROPOSED, TUNING, cellOf, choose, pointOf, points, problems, samePoint, scenarioFor } from './identity-tuning-lib.mjs';

const here = process.cwd();
process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const BEFORE = 'docs/perf/identity/before.json';
const TUNED = 'docs/perf/identity/tuning.json';
/// What a reading is a reading of: a change under any of these is another behaviour's.
const CODE = ['crates', 'scenarios', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'];
const usage = 'usage: node tools/metrics/identity-tuning.mjs [--verify [FILE]]';
const [mode, ...rest] = process.argv.slice(2);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

const about =
  'The identity rule\'s constants on the cells it is tuned on (docs/specs/2026-11-24-identity-under-scarcity.md, its ' +
  'addendum), from tools/metrics/identity-tuning.mjs. code_commit names the commit of the code it was read on, and ' +
  'before the file the rehearsal pairs with, by its SHA-256. grid lists the values of the three constants by which a ' +
  'claim is resolved to one of the reader\'s own tracks (M2 spec section 5.2): claim_sigma_m, the claimant\'s error ' +
  'in metres; claim_mismatch, the cost of a track of another identity than the claim names, in units of d2; ' +
  'claim_gate, the gate on d2. proposed is the M2 spec\'s point, which the code has as its default. cells names the ' +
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
  'reading of the sentence can be checked. The choice is reported and not applied: the code\'s defaults are the ' +
  'proposed point until the note names another.';

/// Each array of numbers on one line, so that a row's twenty seeds are a line and not twenty.
const text = (value) => `${JSON.stringify(value, null, 2).replace(/\[\n\s+(-?[\d.e+-]+(?:,\n\s+-?[\d.e+-]+)*)\n\s+\]/g, (_, list) => `[${list.split(/,\n\s+/).join(', ')}]`)}\n`;

async function run() {
  const dirty = git('status', '--porcelain', '--', ...CODE);
  if (dirty) fail(`the code has changes that are not committed, so no commit names it:\n${dirty}`);
  // The commit the build is of: named now, since the runs take half an hour and HEAD may move under them.
  const commit = git('rev-parse', 'HEAD');
  execFileSync('cargo', ['build', '--release', '-p', 'skein-cli'], { stdio: 'inherit' });
  const SKEIN = join('target', 'release', 'skein');
  const skein = async (...args) => JSON.parse((await promisify(execFile)(SKEIN, args, { maxBuffer: 1 << 28 })).stdout);
  const before = read(BEFORE);
  const scenarioText = readFileSync(IDEAL, 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'skein-identity-tuning-'));
  /// A tuning cell's two commands on `scenario`: the count, and custody where the cell carries it.
  const cell = async (spec, scenario) => {
    const args = cellCommand({ ...spec, scenario }).args;
    const identity = await skein('check-identity', ...args);
    const custody = spec.custody ? await skein('check-custody', '--scenario', scenario, '--seeds', String(SEEDS), '--first', String(spec.first), '--min', '0') : null;
    return { identity, custody };
  };
  try {
    const all = [];
    for (const [k, point] of points().entries()) {
      const copy = join(dir, `point-${k}.json`);
      writeFileSync(copy, scenarioFor(scenarioText, resolve(dirname(IDEAL)), point));
      const cells = [];
      for (const spec of TUNING) {
        const { identity, custody } = await cell(spec, copy);
        if (samePoint(point, PROPOSED)) {
          // The copy changes nothing but the constants: at the proposed point, which the code has as its default, its
          // runs are the scenario's own, digest for digest.
          const own = await skein('check-identity', ...cellCommand(spec).args);
          if (JSON.stringify(own.seeds) !== JSON.stringify(identity.seeds)) fail('the proposed point\'s copy of the scenario does not run as the scenario itself');
        }
        cells.push(cellOf(spec, before.cells[spec.index], identity, custody));
      }
      all.push(pointOf(point, cells));
      console.error(`${k + 1}/27  ${KEYS.map((key) => `${key} ${point[key]}`).join(', ')}: figure ${all.at(-1).figure}`);
    }
    return {
      about,
      code_commit: commit,
      before: { file: BEFORE, sha256: sha256(BEFORE), code_commit: before.code_commit },
      grid: GRID,
      proposed: PROPOSED,
      cells: TUNING.map((spec) => ({ scenario: spec.scenario, arm: spec.arm, drones: spec.drones, seeds: [spec.first, spec.first + SEEDS - 1], before_cell: spec.index, rows: spec.custody ? 8 : 5 })),
      points: all,
      choice: choose(all),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (mode === undefined && rest.length === 0) {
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
} else {
  throw new Error(usage);
}
