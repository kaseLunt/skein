#!/usr/bin/env node
// The identity count read before claims carry position, and the gate that will pair an "after" with it (design note
// docs/specs/2026-11-24-identity-under-scarcity.md and its addendum, "what the gate reads").
//
// docs/perf/identity/before.json holds seven cells of Valley Watch, each skein check-identity's output on twenty
// seeds, run from launch to the scenario's end:
// - the gate's cell: the ideal channel, fifty drones, decentralized, seeds 1 to 20, with skein check-custody's reading
//   of the same runs beside it (custody, transfers and churn);
// - reported beside it, with no rule: the central arm at fifty drones on seeds 1 to 20; the decentralized team at
//   sixteen and at twelve drones on seeds 101 to 120; the decentralized team on the radio channel, seeds 1 to 20;
// - two cells to tune the rule on, decentralized, ideal: fifty drones on seeds 21 to 40, with its custody block, and
//   twelve drones on seeds 201 to 220.
// No custody or watch figure is computed at sixteen or twelve drones, and nothing of the central arm there.
// Nothing is timed, so the file is the same on every machine. It is a reading of one commit's behaviour, which it
// names: once the auction changes, the runs cannot be made again from the new code.
//   node tools/metrics/identity.mjs                  rewrite docs/perf/identity/before.json (the code committed);
//                                                    refused once the code is no longer the commit's the file names
//   node tools/metrics/identity.mjs --check          make it again and fail if the committed file differs; only while
//                                                    the code is the commit's the file names
//   node tools/metrics/identity.mjs --verify [FILE]  no run: the reading's means are its rows', its cells are the ones
//                                                    named above, and its SHA-256, which tools/metrics/identity.test.mjs
//                                                    pins for the committed "before"
//   node tools/metrics/identity.mjs --after FILE     the same reading of the code as it then stands, as an "after";
//                                                    refused when FILE holds a reading of other code
//   node tools/metrics/identity.mjs --gate AFTER.json [--before FILE]
//                                                    the note's eight rows over the two gate cells: per row each seed's
//                                                    pair, the means, the standard error and whether it holds; exits 1
//                                                    unless all eight hold. Beside row 7, with no rule: of each
//                                                    reading's transfers, those from a claim under another name
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { CELLS, SEEDS, besideRow7, cellCommand, fail, gate, problems, writtenOn } from './identity-lib.mjs';

const here = process.cwd();
process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const BEFORE = 'docs/perf/identity/before.json';
/// What a reading is a reading of: a change under any of these is another behaviour's.
const CODE = ['crates', 'scenarios', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'];
const usage = 'usage: node tools/metrics/identity.mjs [--check | --verify [FILE] | --after FILE | --gate AFTER.json [--before FILE]]';
const [mode, ...rest] = process.argv.slice(2);
/// A path given on the command line, from where the command was run.
const given = (path) => resolve(here, path);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const about = (reading) =>
  (reading === 'before'
    ? 'The identity count before claims carry position (docs/specs/2026-11-24-identity-under-scarcity.md and its ' +
      'addendum), from tools/metrics/identity.mjs: the "before" that the note\'s gate pairs an "after" with, seed by seed. '
    : 'The identity count after the change the design note docs/specs/2026-11-24-identity-under-scarcity.md describes, ' +
      'from tools/metrics/identity.mjs --after: the "after" that the note\'s gate pairs with docs/perf/identity/before.json, ' +
      'seed by seed. ') +
  'code_commit names the commit of the code it was read on. Every run is Valley Watch from launch to the scenario\'s ' +
  'end, and every count runs from launch, so each figure holds the opening search with the rest. ' +
  'cells holds one reading per cell. role says what a cell is for: gate is the gate\'s own cell; reported is read ' +
  'beside it with no rule; tuning is a cell the rule may be tuned on before the gate\'s seeds are read. scenario is ' +
  'the file (valley-watch.json is the ideal channel, valley-watch-radio.json the radio); arm is decentralized (the ' +
  'drones allocate custody among themselves, the scenario as written) or central (the station assigns it, ' +
  '--allocation central); drones is the fleet, the scenario\'s fifty or its first sixteen or twelve (--drones); seeds ' +
  'is the first and last of the cell\'s twenty seeds; skein_check_identity is that command\'s arguments and arm_flags ' +
  'the arm as it names it. The rest of a cell is the command\'s output: vehicles, ticks, mean, and under by_seed each ' +
  'seed with the final digest that names its run and its count under identity. ' +
  'The count is the evaluator\'s, against the truth, on the state at the end of each tick. An estimate stands for ' +
  'the true vehicle nearest it over the ground (ties to the lower vehicle id) when that vehicle is at most 50 m ' +
  'away, and for none otherwise. That vehicle is found afresh on each tick with no memory of the tick before, so ' +
  'while two vehicles pass each other an estimate can stand for one and then the other, and an episode can be cut ' +
  'in two there; and two vehicles dwelling at one road node stand at one point, where every estimate stands for the ' +
  'lower id. A drone is on duty on a vehicle when its duty is custody or hand-over of a slot of a track, it holds a ' +
  'track under that slot\'s identity, and its own estimate of that track stands for the vehicle; it is a custodian of ' +
  'the vehicle on the slot\'s index when the duty is custody, and a drone handing over is on duty and no custodian. A ' +
  'vehicle has two slots where its true position lies in an area of priority 2 or more and one elsewhere. ' +
  'identity.ticks is the ticks counted, the denominator of each per-tick mean. ' +
  'duplicate_custody (M2 spec section 13): a vehicle is duplicated on a tick when two or more of its custodians ' +
  'share a slot index; an episode is a maximal run of consecutive duplicated ticks of one vehicle, and one open at ' +
  'the run\'s end ends there; episodes and vehicle_ticks count them all, over_30s and over_30s_vehicle_ticks those ' +
  'of more than 300 ticks, and longest_s is the longest. over_30s is the spec\'s gate figure for a seed. ' +
  'duplicate_custody_bridged is the same duplicated ticks as episodes that a gap of fewer than gaps_under_ticks ' +
  'ticks (one allocation round, custody.round_period_s) does not end: an episode runs from its first duplicated ' +
  'tick to its last, the gap\'s ticks lie inside its length and are not duplicated ticks, it is over_30s when first ' +
  'to last is more than 300 ticks, and longest_s is the longest so measured. It is there for the episode that the ' +
  'mapping, a tick of hand-over or a slot let go and taken again cuts in two. ' +
  'surplus_custodians: custodian_ticks sums, over ticks and vehicles, a vehicle\'s custodians less its slots where ' +
  'that is positive, and mean is that per tick: the custodians beyond a vehicle\'s slots, and no drone handing over. ' +
  'custodian_ticks_under_two_names and mean_under_two_names are the part on a vehicle whose custodians\' slots name ' +
  'two or more identities; it is an upper bound on what the names cost, since it takes all the surplus of such a ' +
  'vehicle, a second custodian under one of the names with it. on_duty_beyond_slots: drone_ticks sums, over ticks ' +
  'and vehicles, the drones on duty on a vehicle, custodian or handing over, less its slots where that is positive, ' +
  'and mean is that per tick: the drones on a vehicle whose slots are already filled. ' +
  'unattended_vehicles: a vehicle is unattended on a tick when no drone is on duty on it; mean is the unattended ' +
  'vehicles per tick, never_attended the vehicles unattended on every tick, and episodes the runs of consecutive ' +
  'unattended ticks of one vehicle, counted as duplicate custody\'s are. Most of it is the search for vehicles not yet ' +
  'found. from_first_attended is the part after a vehicle\'s first attended tick: its vehicle_ticks, their mean per ' +
  'tick over the same ticks (so that it and the part before sum to mean), and over_30s, the episodes of it of more ' +
  'than 300 ticks. names, one sample a tick over every drone\'s confirmed tracks that stand for a vehicle, each ' +
  'identity and vehicle pair once: names_on_two_vehicles counts the identities that stand for two or more vehicles ' +
  '(at two drones, since a drone holds one track under one identity) and vehicles_under_two_names the vehicles that ' +
  'stand under two or more identities; each has its mean per sample, its total over the samples and ' +
  'samples_with_any, the samples on which it was not zero. mean holds, over a cell\'s seeds, the mean of the per-seed ' +
  'figure each entry is named after (duplicate_over_30s of duplicate_custody.over_30s, duplicate_bridged_over_30s of ' +
  'duplicate_custody_bridged.over_30s, on_duty_beyond_slots of on_duty_beyond_slots.mean, ' +
  'unattended_from_first_attended of unattended_vehicles.from_first_attended.mean, and so on), but for the three ' +
  'longest_s, which are the longest episode in any seed. ' +
  'custody, in the gate\'s cell and in the fifty-drone tuning cell and in no other, is skein check-custody on the ' +
  'cell\'s scenario and seeds, the same runs: per seed the custody fraction (the share of vehicle-ticks held in the ' +
  'operator\'s picture under the M1 rule) and churn (custody transfers, those per held vehicle-minute, and the rapid, ' +
  'sub-second and same-tick ones, flips and chains, as docs/metrics reports them), with mean the mean custody ' +
  'fraction. No custody or watch figure of a fleet of sixteen or twelve drones is in this file, and none was ' +
  'computed to make it; nor is anything of the central arm at those fleets.' +
  // The count the rule's own step added. The "before" was read on code that resolved no claim, and has none of it.
  (reading === 'after'
    ? ' resolutions, under a cell and under each seed\'s identity, is the claims the drones\' allocation rounds ' +
      'resolved, set against the truth: under a cell the sum over its seeds. read counts each claim of another ' +
      'drone\'s on a slot that a round resolved to one of the reader\'s own tracks, once for each round that read it; ' +
      'the claimant\'s vehicle is the one its claim\'s position stood for on the tick the claim was made. by_rule reads ' +
      'each claim as the round did: right_same_name and right_other_name, on a track of the reader\'s that stands for ' +
      'that vehicle, under the claim\'s own identity or another; wrong_same_name and wrong_other_name, on a track ' +
      'that stands for another vehicle; missed, on no track while the reader holds a confirmed track that stands for ' +
      'that vehicle; unresolved, on none while the reader holds no such track; and, in none of those, ' +
      'claimant_on_no_vehicle and track_on_no_vehicle. by_name reads the same claims as they were read before claims ' +
      'carried position, on the reader\'s confirmed track of the claim\'s own identity. set_against_none_missed and ' +
      'set_against_none_unresolved are the part of by_rule\'s missed and unresolved set against none of the ' +
      'reader\'s slots, and claims_not_kept the claims read whose claimant\'s vehicle was not kept. ' +
      'churn.transfers_from_another_name, under custody, is the part of a seed\'s transfers in which the claim the ' +
      'taker displaced named another track than the taker\'s own for the slot: a take that was a plain win before ' +
      'claims carried position, when the taker read no claim on its slot. The "before" was read on code that could ' +
      'not count it, and the gate reports it beside row 7 with no rule.'
    : '');

/// The reading of the code as it stands, which must be committed: the file names the commit.
async function reading(which) {
  // Past this line a build and a run begin. The tool's own tests ask for its refusals alone and set `IDENTITY_NO_RUN`:
  // with it nothing is built or run, whatever a refusal let through.
  if (process.env.IDENTITY_NO_RUN) fail('a run would begin here, and IDENTITY_NO_RUN is set');
  const dirty = git('status', '--porcelain', '--', ...CODE);
  if (dirty) fail(`the code has changes that are not committed, so no commit names it:\n${dirty}`);
  execFileSync('cargo', ['build', '--release', '-p', 'skein-cli'], { stdio: 'inherit' });
  const SKEIN = join('target', 'release', 'skein');
  const skein = async (...args) => JSON.parse((await promisify(execFile)(SKEIN, args, { maxBuffer: 1 << 28 })).stdout);
  // Each command runs its seeds on every core, so one at a time.
  const cells = [];
  for (const spec of CELLS) {
    const { args, armFlags } = cellCommand(spec);
    const c = await skein('check-identity', ...args);
    if ((c.arm ?? null) !== armFlags || c.drones !== spec.drones) fail(`check-identity ran ${c.drones} drones under the arm "${c.arm}", not ${spec.drones} under "${armFlags}"`);
    const cell = {
      role: spec.role,
      scenario: spec.scenario,
      arm: spec.arm,
      drones: c.drones,
      seeds: [spec.first, spec.first + SEEDS - 1],
      skein_check_identity: args.join(' '),
      arm_flags: armFlags,
      vehicles: c.vehicles,
      ticks: c.ticks,
      mean: c.mean,
      // The claims resolved, summed over the seeds: reported by the code that resolves claims, and absent before it.
      ...(c.resolutions ? { resolutions: c.resolutions } : {}),
      by_seed: c.seeds,
    };
    if (spec.custody) {
      // Custody, transfers and churn of the same runs: the scenario as written on the cell's own seeds.
      const custodyArgs = ['--scenario', spec.scenario, '--seeds', String(SEEDS), '--first', String(spec.first), '--min', '0'];
      const custody = await skein('check-custody', ...custodyArgs);
      if (custody.arm !== undefined) fail('check-custody ran an arm, not the scenario as written');
      cell.custody = { skein_check_custody: custodyArgs.join(' '), rule: custody.rule, mean: custody.mean, seeds: custody.seeds };
    }
    cells.push(cell);
  }
  const made = { about: about(which), reading: which, code_commit: git('rev-parse', 'HEAD'), cells };
  const wrong = problems(made);
  if (wrong.length) fail(`the reading made is not sound:\n${wrong.join('\n')}`);
  return made;
}

const text = (value) => `${JSON.stringify(value, null, 2)}\n`;
const write = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text(value));
  console.log(`wrote ${path}`);
};

/// A committed reading is of the commit it names. Once the code has changed since that commit, a run would write
/// another code's reading over it: refused before anything is built or run, as `--check` refuses to make one again.
const refuseOver = (path) => {
  if (!existsSync(given(path))) return;
  let commit = null;
  try {
    commit = read(given(path)).code_commit ?? null;
  } catch {
    // Not a reading this tool wrote.
  }
  if (typeof commit !== 'string') fail(`${path} holds something that names no commit: it is not written over`);
  try {
    git('diff', '--quiet', commit, '--', ...CODE);
  } catch {
    fail(writtenOn(path, commit));
  }
};

if (mode === undefined && rest.length === 0) {
  refuseOver(BEFORE);
  write(BEFORE, await reading('before'));
} else if (mode === '--check' && rest.length === 0) {
  const committed = read(BEFORE);
  // A "before" is one commit's behaviour. With the code changed since, a new reading is another behaviour's.
  try {
    git('diff', '--quiet', committed.code_commit, '--', ...CODE);
  } catch {
    fail(`the code is no longer that of ${committed.code_commit}, which ${BEFORE} was read on: it cannot be made again, and node --test tools/metrics/identity.test.mjs is the check that still holds`);
  }
  const again = { ...(await reading('before')), code_commit: committed.code_commit };
  if (readFileSync(BEFORE, 'utf8') !== text(again)) {
    console.error(`${BEFORE} is out of date: run node tools/metrics/identity.mjs and commit it, with its hash in tools/metrics/identity.test.mjs`);
    process.exit(1);
  }
  console.log(`${BEFORE} is current`);
} else if (mode === '--verify' && rest.length <= 1) {
  const path = rest[0] ? given(rest[0]) : BEFORE;
  const bytes = readFileSync(path);
  const wrong = problems(JSON.parse(bytes.toString('utf8')));
  if (wrong.length) {
    console.error(`${path} is not a sound reading:\n${wrong.join('\n')}`);
    process.exit(1);
  }
  console.log(`${path}: its means are its rows', its cells are the count's seven; sha256 ${createHash('sha256').update(bytes).digest('hex')}`);
} else if (mode === '--after' && rest.length === 1) {
  refuseOver(rest[0]);
  write(given(rest[0]), await reading('after'));
} else if (mode === '--gate' && (rest.length === 1 || (rest.length === 3 && rest[1] === '--before'))) {
  const [before, after] = [read(rest.length === 3 ? given(rest[2]) : BEFORE), read(given(rest[0]))];
  for (const [name, r] of [['before', before], ['after', after]]) {
    const wrong = problems(r);
    if (wrong.length) fail(`the ${name} is not a sound reading:\n${wrong.join('\n')}`);
  }
  const result = gate(before, after);
  console.log(JSON.stringify(result, null, 2));
  for (const r of result.rows) {
    console.error(`row ${r.row} ${r.holds ? 'holds' : 'FAILS'}: ${r.figure}: ${r.before_mean} before, ${r.after_mean} after; mean before less after ${r.mean_before_less_after}, SE ${r.standard_error}`);
    if (r.row === 7) console.error(besideRow7(result));
  }
  console.error(result.passed ? 'the gate passes: all eight rows hold' : `the gate fails: ${result.rows.filter((r) => !r.holds).map((r) => `row ${r.row}`).join(', ')}`);
  process.exitCode = result.passed ? 0 : 1;
} else {
  throw new Error(usage);
}
