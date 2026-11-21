#!/usr/bin/env node
// The paired arms' figures (M2 spec §13: same scenario and seeds, common random numbers, differing
// only in the switched sections), committed as docs/perf/m2a/arms.json. Nothing here is timed, so
// the file is the same on every machine:
// - Valley Watch (radio), seed 1, with the mast up and off: custody, mesh contact, picture age and
//   the channel's figures, and the mast's measured direct reach (docs/perf/m2a/bench-links.json);
// - Cut Off, seeds 1–20, on the ideal channel, on the radio without its cut, and as written:
//   custody inside the cut's window, paired, which is moment 3's headline, then over the whole run,
//   with churn;
// - Cut Off, seed 1, each arm's mesh contact and picture age, and custody around the cut and heal.
// Each "reading" is printed from the figures (tools/metrics/arms-lib.mjs), and the script stops
// rather than print one whose premise the figures do not bear out.
//   node tools/metrics/arms.mjs           rewrite docs/perf/m2a/arms.json
//   node tools/metrics/arms.mjs --check   fail if the committed file is out of date
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  aroundTheCut,
  churnTotal,
  cutHeadline,
  fail,
  paired,
  pct,
  runFigures,
  startUp,
  windowArm,
  windowCustody,
} from './arms-lib.mjs';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const OUT = 'docs/perf/m2a/arms.json';
const check = process.argv[2] === '--check';
execFileSync('cargo', ['build', '--release', '-p', 'skein-cli'], { stdio: 'inherit' });
const SKEIN = join('target', 'release', 'skein');
const skein = async (...args) =>
  JSON.parse((await promisify(execFile)(SKEIN, args, { maxBuffer: 1 << 28 })).stdout);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

/// Run `tasks` (functions returning promises) `n` at a time, keeping their order.
async function pool(tasks, n) {
  const out = new Array(tasks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < tasks.length) {
        const i = next++;
        out[i] = await tasks[i]();
      }
    }),
  );
  return out;
}

const VWR = 'scenarios/valley-watch-radio.json';
const CUT = 'scenarios/cut-off.json';
const SEEDS = 20;
const BIN_S = 10;

const scenario = read(CUT);
if (scenario.link_cuts.length !== 1) fail(`${CUT} has ${scenario.link_cuts.length} cuts, not 1`);
const cut = scenario.link_cuts[0];
const window_s = [cut.from_s, cut.to_s];
// The scenario's contact rule, as its gate states it.
const contactS = read('docs/perf/m2a/check-contact.json').contact_s;
const [up, off, cutRun, cutIdeal, cutUncut, cutMastOff] = await Promise.all([
  skein('run', '--scenario', VWR, '--seed', '1'),
  skein('run', '--scenario', VWR, '--seed', '1', '--mast', 'off'),
  skein('run', '--scenario', CUT, '--seed', '1'),
  skein('run', '--scenario', CUT, '--seed', '1', '--channel', 'ideal'),
  skein('run', '--scenario', CUT, '--seed', '1', '--cuts', 'off'),
  skein('run', '--scenario', CUT, '--seed', '1', '--mast', 'off'),
]);
// Each runs its seeds on every core, so one at a time.
const custody = async (...arm) => skein('check-custody', '--scenario', CUT, '--seeds', String(SEEDS), '--min', '0', ...arm);
const withCut = await custody();
const ideal = await custody('--channel', 'ideal');
const noCut = await custody('--cuts', 'off');
const ARMS = [
  [withCut, undefined, []],
  [ideal, 'ideal', ['--channel', 'ideal']],
  [noCut, 'cuts off', ['--cuts', 'off']],
];
for (const [c, arm] of ARMS) {
  if (c.arm !== arm || c.seeds.length !== SEEDS) fail(`check-custody returned arm ${c.arm} over ${c.seeds.length} seeds`);
}
// Each seed's run of each arm, for its custody per 10 s; its custody fraction must be the one
// check-custody gave for that seed, so both figures are of the same paired runs.
const seeds = Array.from({ length: SEEDS }, (_, i) => i + 1);
const runs = await pool(
  ARMS.flatMap(([, , flags]) => seeds.map((s) => () => skein('run', '--scenario', CUT, '--seed', String(s), ...flags))),
  availableParallelism(),
);
const inWindow = ARMS.map(([c], k) =>
  seeds.map((seed, i) => {
    const r = runs[k * SEEDS + i];
    if (r.seed !== seed || r.evaluation.custody_fraction !== c.seeds[i].custody_fraction) fail(`seed ${seed}: run and check-custody differ`);
    return { seed, ...windowCustody(r.evaluation.custody_by_10s, window_s, BIN_S) };
  }),
);
const [winWith, winIdeal, winNoCut] = inWindow.map(windowArm);
const values = (perSeed) => perSeed.map((x) => ({ seed: x.seed, value: x.mean }));
const [vWith, vIdeal, vNoCut] = inWindow.map(values);
const inWindowDeltas = {
  with_cut_minus_ideal: paired(vWith, vIdeal),
  with_cut_minus_no_cut: paired(vWith, vNoCut),
  no_cut_minus_ideal: paired(vNoCut, vIdeal),
};
const whole = (c) => c.seeds.map((s) => ({ seed: s.seed, value: s.custody_fraction }));
const wholeRunDeltas = {
  with_cut_minus_ideal: paired(whole(withCut), whole(ideal)),
  with_cut_minus_no_cut: paired(whole(withCut), whole(noCut)),
  no_cut_minus_ideal: paired(whole(noCut), whole(ideal)),
};
const headline = cutHeadline({
  window_s,
  seeds: [1, SEEDS],
  ideal: winIdeal,
  noCut: winNoCut,
  withCut: winWith,
  inWindow: inWindowDeltas,
  wholeRun: wholeRunDeltas,
  duration_s: scenario.duration_s,
});

// The mast's value is its direct reach, measured by bench-links (M2 spec §3.3).
const coverage = read('docs/perf/m2a/bench-links.json').coverage;
const reach = (agl, antenna) => coverage.find((c) => c.drone_agl_m === agl && c.antenna_m === antenna).share;
const [mastUp, mastOff] = [runFigures(up), runFigures(off)];
const [cutWith, cutWithout] = [runFigures(cutRun), runFigures(cutMastOff)];
for (const [a, b, name] of [[mastUp, mastOff, 'Valley Watch (radio)'], [cutWith, cutWithout, 'Cut Off']]) {
  if (a.mesh_contact !== b.mesh_contact) fail(`${name}: the mast moves mesh contact`);
}
// Every reception reached its receiver's component: no drone was ever out of the station's.
if (up.channel.unreachable !== 0 || off.channel.unreachable !== 0) fail('Valley Watch (radio) splits the mesh');
const hops = Math.max(up.channel.max_hops, off.channel.max_hops);
const s3 = (x) => x.toFixed(3);
const thousands = (n) => n.toLocaleString('en-US');
// What the mast does to custody, from the two arms' runs: nothing when the fractions tie, else the measured
// difference in vehicle-ticks held, of the total. No mechanism is claimed.
const custodyMove = (ra, rb, a, b) => {
  const total = ra.vehicles * ra.ticks;
  const [held, heldOff] = [Math.round(a.custody * total), Math.round(b.custody * total)];
  return a.custody === b.custody
    ? 'moves neither custody nor mesh contact'
    : `moves mesh contact not at all and custody by ${thousands(Math.abs(held - heldOff))} of ${thousands(total)} ` +
        `vehicle-ticks (${thousands(held)} up, ${thousands(heldOff)} off)`;
};

const arms = {
  about:
    'Paired arms (M2 spec §13), from tools/metrics/arms.mjs: every figure from skein run and skein check-custody at ' +
    'the commit that holds this file, and none timed. Custody is the share of vehicle-ticks held under the M1 rule; ' +
    'mesh contact the share of drone-ticks the station heard by its contact rule (§7.2); picture age the Age of ' +
    'Information of operator tracks and drone heartbeats (§13), in s.',
  moment_3_headline: headline,
  valley_watch_radio_seed_1: {
    mast_up: mastUp,
    mast_off: mastOff,
  },
  mast: {
    direct_reach: {
      source:
        'docs/perf/m2a/bench-links.json: the share of the tile where a drone closes a two-way link with the station, ' +
        "M2 spec §3.3's table, pinned by station_coverage_on_valley_watch_is_the_specs_table",
      agl_150_m: { antenna_2_m: reach(150, 2), antenna_90_m: reach(150, 90) },
      agl_250_m: { antenna_2_m: reach(250, 2), antenna_90_m: reach(250, 90) },
    },
    reading:
      `Raising the mast from 2 m to 90 m grows the station's direct reach from ${pct(reach(250, 2))} % to ` +
      `${pct(reach(250, 90))} % of the tile at 250 m AGL (${pct(reach(150, 2))} % to ${pct(reach(150, 90))} % at 150 m). ` +
      `On Valley Watch (radio) the mesh relays every drone to the station in at most ${hops} hops with the mast up ` +
      `or off, and the mast ${custodyMove(up, off, mastUp, mastOff)}. On Cut Off a scripted cut downs every link ` +
      `crossing it whatever the antenna, and the mast ${custodyMove(cutRun, cutMastOff, cutWith, cutWithout)}. ` +
      `The mast only reshapes routes: on Valley Watch (radio) ` +
      `the heartbeat age's mean is ${s3(mastUp.picture_age.heartbeat.mean_s)} s up and ` +
      `${s3(mastOff.picture_age.heartbeat.mean_s)} s off, with ${thousands(up.channel.lost_to_error)} and ` +
      `${thousands(off.channel.lost_to_error)} receptions lost to packet error; on Cut Off its p95 is ` +
      `${cutWith.picture_age.heartbeat.p95_s} s up and ${cutWithout.picture_age.heartbeat.p95_s} s off. ` +
      `The dynamic comparison, a group in the ` +
      `station's radio shadow brought back by the mast, awaits Far Valleys (OD18, the M2a UI part); north-star ` +
      `moment 4 needs Far Valleys and M2c's relay climb.`,
  },
  cut_off_20_seeds: {
    seeds: [1, SEEDS],
    in_the_cut_window: {
      window_s,
      about:
        `Each seed's mean custody over the ${(window_s[1] - window_s[0]) / BIN_S} bins of ${BIN_S} s inside ` +
        `(${window_s[0]}, ${window_s[1]}] s, from its run's custody per 10 s; the seeds' mean, and the lowest bin`,
      ideal: winIdeal,
      radio_no_cut: winNoCut,
      radio_with_cut: winWith,
      paired_deltas: inWindowDeltas,
    },
    over_the_whole_run: {
      duration_s: scenario.duration_s,
      about: `over the whole ${scenario.duration_s} s run, of which the cut is ${window_s[1] - window_s[0]} s`,
      ideal: { custody: ideal.mean, churn: churnTotal(ideal) },
      radio_no_cut: { custody: noCut.mean, churn: churnTotal(noCut) },
      radio_with_cut: { custody: withCut.mean, churn: churnTotal(withCut) },
      paired_deltas: wholeRunDeltas,
    },
  },
  cut_off_seed_1: {
    ideal: { ...runFigures(cutIdeal), start_up: startUp(cutIdeal, contactS, scenario.duration_s / cutIdeal.ticks) },
    radio_no_cut: runFigures(cutUncut),
    radio_with_cut: cutWith,
    radio_with_cut_mast_off: cutWithout,
    around_the_cut: aroundTheCut(cutRun.evaluation.custody_by_10s, cut, BIN_S),
  },
};

const text = `${JSON.stringify(arms, null, 2)}\n`;
if (check) {
  if (readFileSync(OUT, 'utf8') !== text) {
    console.error(`${OUT} is out of date: run node tools/metrics/arms.mjs and commit it`);
    process.exit(1);
  }
  console.log(`${OUT} is current`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT}`);
}
