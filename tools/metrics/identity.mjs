#!/usr/bin/env node
// The identity count read on the code as it stood before claims carry position (design note
// docs/specs/2026-11-24-identity-under-scarcity.md, "1. The count"), committed as
// docs/perf/identity/before.json: the "before" that the note's gate pairs an "after" against, seed
// by seed. Valley Watch on the ideal channel, the decentralized team and the central arm
// (--allocation central), at its fifty drones on seeds 1 to 20 and at sixteen and twelve drones
// (--drones) on seeds 101 to 120. Each cell is skein check-identity's output as it prints it.
// Beside the fifty-drone decentralized cell, and no other, stands skein check-custody's reading of
// the same scenario and seeds: custody, transfers and churn, to pair after the change. No custody
// figure of the central arm or of a smaller fleet is computed here.
// Nothing is timed, so the file is the same on every machine. It is a reading of one commit's
// behaviour: once the auction changes, the runs cannot be made again from the new code, and
// --check is this commit's check alone.
//   node tools/metrics/identity.mjs           rewrite docs/perf/identity/before.json
//   node tools/metrics/identity.mjs --check   fail if the committed file is out of date
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const OUT = 'docs/perf/identity/before.json';
const check = process.argv[2] === '--check';
if (process.argv.length > 3 || (process.argv[2] !== undefined && !check)) throw new Error('usage: node tools/metrics/identity.mjs [--check]');
execFileSync('cargo', ['build', '--release', '-p', 'skein-cli'], { stdio: 'inherit' });
const SKEIN = join('target', 'release', 'skein');
const skein = async (...args) => JSON.parse((await promisify(execFile)(SKEIN, args, { maxBuffer: 1 << 28 })).stdout);
const fail = (why) => {
  throw new Error(`identity: ${why}`);
};

const SCENARIO = 'scenarios/valley-watch.json';
const SEEDS = 20;
// The fleet as written on the gate's seeds; the scarce fleets on seeds of their own, so that a later study's seeds
// at those sizes stay unread.
const FLEETS = [
  { drones: 50, first: 1, flags: [] },
  { drones: 16, first: 101, flags: ['--drones', '16'] },
  { drones: 12, first: 101, flags: ['--drones', '12'] },
];
const ARMS = [
  { arm: 'decentralized', flags: [] },
  { arm: 'central', flags: ['--allocation', 'central'] },
];

// Each command runs its seeds on every core, so one at a time.
const cells = [];
for (const fleet of FLEETS) {
  for (const { arm, flags } of ARMS) {
    const args = ['--scenario', SCENARIO, '--seeds', String(SEEDS), '--first', String(fleet.first), ...flags, ...fleet.flags];
    const c = await skein('check-identity', ...args);
    const named = [flags.length ? 'allocation central' : null, fleet.flags.length ? `drones ${fleet.drones}` : null].filter(Boolean).join(', ');
    if ((c.arm ?? '') !== named) fail(`check-identity ran the arm "${c.arm}", not "${named}"`);
    if (c.drones !== fleet.drones || c.seeds.length !== SEEDS || c.seeds[0].seed !== fleet.first || c.seeds[SEEDS - 1].seed !== fleet.first + SEEDS - 1) {
      fail(`check-identity ran ${c.drones} drones on seeds ${c.seeds[0]?.seed} to ${c.seeds.at(-1)?.seed}`);
    }
    cells.push({
      arm,
      drones: c.drones,
      seeds: [fleet.first, fleet.first + SEEDS - 1],
      skein_check_identity: args.join(' '),
      arm_flags: c.arm ?? null,
      vehicles: c.vehicles,
      ticks: c.ticks,
      mean: c.mean,
      by_seed: c.seeds,
    });
  }
}
// Custody, transfers and churn for the one cell they are read at: the fleet as written, deciding for itself.
const custodyArgs = ['--scenario', SCENARIO, '--seeds', String(SEEDS), '--min', '0'];
const custody = await skein('check-custody', ...custodyArgs);
if (custody.arm !== undefined || custody.seeds.length !== SEEDS || custody.seeds[0].seed !== 1) fail('check-custody did not run the scenario as written on seeds 1 to 20');

const reading = {
  about:
    'The identity count before claims carry position (docs/specs/2026-11-24-identity-under-scarcity.md, step 1), from ' +
    'tools/metrics/identity.mjs at the commit that holds this file: the "before" its gate pairs an "after" against, ' +
    `seed by seed. Every run is ${SCENARIO}, ideal channel, to its end. cells holds one reading per arm and fleet: ` +
    'arm is decentralized (the drones allocate custody among themselves, the scenario as written) or central (the ' +
    'station assigns it, --allocation central); drones is the fleet, the scenario\'s fifty or its first sixteen or ' +
    'twelve (--drones); seeds is the first and last seed, 1 to 20 at fifty drones and 101 to 120 at sixteen and ' +
    'twelve; skein_check_identity is the command\'s arguments and arm_flags the arm as it names it. The rest of a ' +
    'cell is that command\'s output: vehicles, ticks, mean, and under by_seed each seed with the final digest that ' +
    'names its run and its count under identity. ' +
    'The count is the evaluator\'s, against the truth, on the state at the end of each tick. An estimate stands for ' +
    'the true vehicle nearest it over the ground (ties to the lower vehicle id) when that vehicle is at most 50 m ' +
    'away, and for none otherwise. A drone is on duty on a vehicle when its duty is custody or hand-over of a slot ' +
    'of a track, it holds a track under that slot\'s identity, and its own estimate of that track stands for the ' +
    'vehicle; it is a custodian of the vehicle on the slot\'s index when the duty is custody, and a drone handing ' +
    'over is on duty and no custodian. identity.ticks is the ticks counted, the denominator of each per-tick mean. ' +
    'duplicate_custody (M2 spec section 13): a vehicle is duplicated on a tick when two or more of its custodians ' +
    'share a slot index; an episode is a maximal run of consecutive duplicated ticks of one vehicle, and one open at ' +
    'the run\'s end ends there; episodes and vehicle_ticks count them all, over_30s and over_30s_vehicle_ticks those ' +
    'of more than 300 ticks, and longest_s is the longest. over_30s is the gate\'s figure for a seed. ' +
    'surplus_custodians: a vehicle has two slots where its true position lies in an area of priority 2 or more and ' +
    'one elsewhere; custodian_ticks sums, over ticks and vehicles, a vehicle\'s custodians less its slots where that ' +
    'is positive, and mean is that per tick: the drones on a vehicle whose slots are already filled. ' +
    'custodian_ticks_under_two_names and mean_under_two_names are the part on a vehicle whose custodians\' slots name ' +
    'two or more identities. unattended_vehicles: a vehicle is unattended on a tick when no drone is on duty on it; ' +
    'mean is the unattended vehicles per tick, never_attended the vehicles unattended on every tick, and episodes ' +
    'the runs of consecutive unattended ticks of one vehicle, counted as duplicate custody\'s are. names, one sample a ' +
    'tick over every drone\'s confirmed tracks that stand for a vehicle, each identity and vehicle pair once: ' +
    'names_on_two_vehicles counts the identities that stand for two or more vehicles (at two drones, since a drone ' +
    'holds one track under one identity) and vehicles_under_two_names the vehicles that stand under two or more ' +
    'identities; each has its mean per sample, its total over the samples and samples_with_any, the samples on which ' +
    'it was not zero. mean holds, over a cell\'s seeds, the mean of the per-seed figure each entry is named after ' +
    '(duplicate_over_30s is the mean of duplicate_custody.over_30s, surplus_custodians of surplus_custodians.mean, ' +
    'unattended_vehicles of unattended_vehicles.mean, and so on), but for duplicate_longest_s and ' +
    'unattended_longest_s, which are the longest episode in any seed. ' +
    'custody_at_fifty_drones_decentralized is skein check-custody on the same scenario and seeds 1 to 20, for that ' +
    'one cell: per seed the custody fraction (the share of vehicle-ticks held in the operator\'s picture under the M1 ' +
    'rule) and churn (custody transfers, those per held vehicle-minute, and the rapid, sub-second and same-tick ' +
    'ones, flips and chains, as docs/metrics reports them), with mean the mean custody fraction. No custody figure ' +
    'of the central arm or of a fleet of sixteen or twelve is in this file, and none was computed to make it.',
  scenario: SCENARIO,
  cells,
  custody_at_fifty_drones_decentralized: { skein_check_custody: custodyArgs.join(' '), rule: custody.rule, mean: custody.mean, seeds: custody.seeds },
};

const text = `${JSON.stringify(reading, null, 2)}\n`;
if (check) {
  if (readFileSync(OUT, 'utf8') !== text) {
    console.error(`${OUT} is out of date: run node tools/metrics/identity.mjs and commit it`);
    process.exit(1);
  }
  console.log(`${OUT} is current`);
} else {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT}`);
}
