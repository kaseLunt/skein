#!/usr/bin/env node
// The paired arms' figures (M2 spec §13: same scenario and seeds, common random numbers, differing
// only in the switched sections), committed as docs/perf/m2a/arms.json. Nothing here is timed, so
// the file is the same on every machine:
// - Valley Watch (radio), seed 1, with the mast up and off: custody, mesh contact, picture age and
//   the channel's figures, and the mast's measured direct reach (docs/perf/m2a/bench-links.json);
// - Cut Off, seeds 1–20, on the ideal channel, on the radio without its cut, and as written:
//   custody, churn, and the paired deltas;
// - Cut Off, seed 1, each arm's mesh contact and picture age, and custody around the cut and heal.
// Each "reading" is printed from the figures, and the script stops rather than print one whose
// premise the figures do not bear out.
//   node tools/metrics/arms.mjs           rewrite docs/perf/m2a/arms.json
//   node tools/metrics/arms.mjs --check   fail if the committed file is out of date
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const OUT = 'docs/perf/m2a/arms.json';
const check = process.argv[2] === '--check';
execFileSync('cargo', ['build', '--release', '-p', 'skein-cli'], { stdio: 'inherit' });
const SKEIN = join('target', 'release', 'skein');
const skein = async (...args) =>
  JSON.parse((await promisify(execFile)(SKEIN, args, { maxBuffer: 1 << 28 })).stdout);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const fail = (why) => {
  throw new Error(`arms: ${why}`);
};

const VWR = 'scenarios/valley-watch-radio.json';
const CUT = 'scenarios/cut-off.json';
const SEEDS = 20;
// Each drone heartbeats once a second (HEARTBEAT_PERIOD_TICKS).
const HEARTBEAT_S = 1;

/// A share as a percentage to one decimal place.
const pct = (x) => (x > 0 && x < 0.0005 ? '< 0.1' : (100 * x).toFixed(1));

/// A picture age's 95th percentile as the evidence prints it. `p95_s` is null with samples present
/// when more than 5 % of them are at or past the 60 s cap (`AgeSummary`): the percentile is then at
/// least 60 s, and the share past the cap says how much of the picture is that old.
function p95Text(age, unit) {
  if (age.samples === 0) return 'no samples';
  const past = age.past_cap > 0 ? ` (${pct(age.past_cap / age.samples)} % of ${unit} at 60 s or more)` : '';
  return age.p95_s === null ? `≥ 60 s${past}` : `${age.p95_s} s${past}`;
}

/// One run's figures (`skein run`'s summary).
function runFigures(r) {
  const e = r.evaluation;
  return {
    arm: r.arm ?? 'as written',
    final_digest: r.final_digest,
    custody: e.custody_fraction,
    mesh_contact: e.mesh_contact,
    picture_age: e.picture_age,
    picture_age_p95: {
      track: p95Text(e.picture_age.track, 'track-seconds'),
      heartbeat: p95Text(e.picture_age.heartbeat, 'drone-seconds'),
    },
    channel: r.channel ?? null,
  };
}

/// On the ideal channel nothing is lost, so a drone goes unheard only until its first heartbeat
/// lands: mesh contact reads just under 1. The reading states it, from the run's own figures.
function startUp(r) {
  const unheard = (1 - r.evaluation.mesh_contact) * r.ticks * 0.1;
  if (r.channel || unheard > HEARTBEAT_S) fail(`${r.scenario}: not an ideal run's start-up (${unheard} s per drone)`);
  return (
    `mesh contact reads ${r.evaluation.mesh_contact.toFixed(5)} on the ideal channel, not 1: each drone is ` +
    `unheard for its first ${unheard.toFixed(2)} s on average, before its first heartbeat lands`
  );
}

/// The integer churn counts summed over seeds (`ChurnSummary`; the per-minute rate is per seed).
function churnTotal(c) {
  const keys = ['transfers', 'rapid', 'sub_second', 'same_tick', 'flips', 'chains'];
  return Object.fromEntries(keys.map((k) => [k, c.seeds.reduce((sum, s) => sum + s.churn[k], 0)]));
}

/// Per-seed differences a − b of custody: their mean, its standard error, and the seeds where a is
/// lower, equal and higher.
function paired(a, b) {
  if (a.seeds.length !== b.seeds.length || a.seeds.some((s, i) => s.seed !== b.seeds[i].seed)) fail('unpaired seeds');
  const d = a.seeds.map((s, i) => s.custody_fraction - b.seeds[i].custody_fraction);
  const n = d.length;
  const mean = d.reduce((x, y) => x + y, 0) / n;
  const sd = Math.sqrt(d.reduce((x, y) => x + (y - mean) * (y - mean), 0) / (n - 1));
  return {
    mean,
    standard_error: sd / Math.sqrt(n),
    seeds_lower: d.filter((x) => x < 0).length,
    seeds_equal: d.filter((x) => x === 0).length,
    seeds_higher: d.filter((x) => x > 0).length,
  };
}

const f3 = (x) => x.toFixed(3);
const span = (b, bin) => `(${b * bin}, ${(b + 1) * bin}] s`;

/// Custody around Cut Off's one cut, from the run as written: bin b covers (b·bin, (b + 1)·bin] s.
function aroundTheCut(series, cut, bin) {
  const [from, to] = [cut.from_s / bin, cut.to_s / bin];
  if (!Number.isInteger(from) || !Number.isInteger(to) || to - from < 6) fail('the cut is not whole bins');
  const inCut = series.slice(from, to);
  const low = from + inCut.indexOf(Math.min(...inCut));
  const plateau = Math.max(...series.slice(from + 1, to - 3));
  const last30 = series.slice(to - 3, to);
  const [before, after] = [series[from - 1], series[to]];
  if (!last30.every((x) => x > plateau)) fail('recovery does not start in the last 30 s of the cut');
  if (!(after > 0.98)) fail('custody is not above 0.98 in the first 10 s after the heal');
  return {
    cut_s: [cut.from_s, cut.to_s],
    last_10_s_before_the_cut: before,
    lowest_in_the_cut: { bin_s: [low * bin, (low + 1) * bin], custody: series[low] },
    highest_from_the_second_bin_of_the_cut_to_30_s_before_the_heal: plateau,
    last_30_s_of_the_cut: last30,
    first_10_s_after_the_heal: after,
    reading:
      `Custody falls from ${f3(before)} in the 10 s before the cut to ${f3(series[low])} at ${span(low, bin)}, ` +
      `and holds at or below ${f3(plateau)} until 30 s before the heal. Recovery starts before the heal ` +
      `(${last30.map(f3).join(', ')} over (${(to - 3) * bin}, ${to * bin}] s), and custody is above 0.98 ` +
      `in the first 10 s after it (${f3(after)} at ${span(to, bin)}).`,
  };
}

const scenario = read(CUT);
if (scenario.link_cuts.length !== 1) fail(`${CUT} has ${scenario.link_cuts.length} cuts, not 1`);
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
for (const [c, arm] of [[withCut, undefined], [ideal, 'ideal'], [noCut, 'cuts off']]) {
  if (c.arm !== arm || c.seeds.length !== SEEDS) fail(`check-custody returned arm ${c.arm} over ${c.seeds.length} seeds`);
}

// The mast's value is its direct reach, measured by bench-links (M2 spec §3.3).
const coverage = read('docs/perf/m2a/bench-links.json').coverage;
const reach = (agl, antenna) => coverage.find((c) => c.drone_agl_m === agl && c.antenna_m === antenna).share;
const [mastUp, mastOff] = [runFigures(up), runFigures(off)];
const [cutWith, cutWithout] = [runFigures(cutRun), runFigures(cutMastOff)];
for (const [a, b, name] of [[mastUp, mastOff, 'Valley Watch (radio)'], [cutWith, cutWithout, 'Cut Off']]) {
  if (a.custody !== b.custody || a.mesh_contact !== b.mesh_contact) fail(`${name}: the mast moves custody or mesh contact`);
}
// Every reception reached its receiver's component: no drone was ever out of the station's.
if (up.channel.unreachable !== 0 || off.channel.unreachable !== 0) fail('Valley Watch (radio) splits the mesh');
const hops = Math.max(up.channel.max_hops, off.channel.max_hops);
const s3 = (x) => x.toFixed(3);
const thousands = (n) => n.toLocaleString('en-US');

const arms = {
  about:
    'Paired arms (M2 spec §13), from tools/metrics/arms.mjs: every figure from skein run and skein check-custody at ' +
    'the commit that holds this file, and none timed. Custody is the share of vehicle-ticks held under the M1 rule; ' +
    'mesh contact the share of drone-ticks the station heard by its contact rule (§7.2); picture age the Age of ' +
    'Information of operator tracks and drone heartbeats (§13), in s.',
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
      `In these two scenarios it moves neither custody nor mesh contact: on Valley Watch (radio) the mesh relays ` +
      `every drone to the station in at most ${hops} hops with the mast up or off, and on Cut Off a scripted cut ` +
      `downs every link crossing it whatever the antenna. The mast only reshapes routes: on Valley Watch (radio) ` +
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
    ideal: { custody: ideal.mean, churn: churnTotal(ideal) },
    radio_no_cut: { custody: noCut.mean, churn: churnTotal(noCut) },
    radio_with_cut: { custody: withCut.mean, churn: churnTotal(withCut) },
    paired_deltas: {
      with_cut_minus_no_cut: paired(withCut, noCut),
      no_cut_minus_ideal: paired(noCut, ideal),
      with_cut_minus_ideal: paired(withCut, ideal),
    },
  },
  cut_off_seed_1: {
    ideal: { ...runFigures(cutIdeal), start_up: startUp(cutIdeal) },
    radio_no_cut: runFigures(cutUncut),
    radio_with_cut: cutWith,
    radio_with_cut_mast_off: cutWithout,
    around_the_cut: aroundTheCut(cutRun.evaluation.custody_by_10s, scenario.link_cuts[0], 10),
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
