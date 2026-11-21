#!/usr/bin/env node
// M2c's paired arms (M2 spec §13: same scenario and seeds, common random numbers, differing only in
// the switched section), committed as docs/perf/m2c/arms.json. Nothing here is timed, so the file
// is the same on every machine:
// - Stranded, seeds 1–20, with the climb and with no help: custody, paired (skein check-custody);
// - Stranded, seeds 1–100, with the operator's order: the time to reconnect in both arms and the
//   order's landing, from the two committed baselines (skein check-reconnect), which this script
//   reads and does not run;
// - Stranded at the fleet's default altitudes, the same 100 seeds and order, with the climb and with
//   no help: how often the team is cut off again, from those arms' committed readings
//   (--altitudes default; reported, not gated);
// - Cut Off, 34 seeds: the order's delivery after the heal, from docs/perf/m2c/check-intent.json.
// Stranded has no jammer, so it has no `--jammers off` arm (docs/perf/m2c/stranded-design.md).
// The reading is printed from the figures, and the script stops rather than print one whose
// premise the figures do not bear out.
//   node tools/metrics/arms-m2c.mjs           rewrite docs/perf/m2c/arms.json
//   node tools/metrics/arms-m2c.mjs --check   fail if the committed file is out of date
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { f3, f4, fail, landing, paired } from './arms-lib.mjs';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const OUT = 'docs/perf/m2c/arms.json';
const check = process.argv[2] === '--check';
execFileSync('cargo', ['build', '--release', '-p', 'skein-cli'], { stdio: 'inherit' });
const SKEIN = join('target', 'release', 'skein');
const skein = async (...args) =>
  JSON.parse((await promisify(execFile)(SKEIN, args, { maxBuffer: 1 << 28 })).stdout);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

const STRANDED = 'scenarios/stranded.json';
const SEEDS = 20;
const RC = 'docs/perf/m2c/check-reconnect.json';
const RC_NONE = 'docs/perf/m2c/check-reconnect-none.json';
const RC_DEFAULT = 'docs/perf/m2c/check-reconnect-default-altitudes.json';
const RC_DEFAULT_NONE = 'docs/perf/m2c/check-reconnect-default-altitudes-none.json';
const INTENT = 'docs/perf/m2c/check-intent.json';

// Each runs its seeds on every core, so one at a time.
const custody = async (...arm) => skein('check-custody', '--scenario', STRANDED, '--seeds', String(SEEDS), '--min', '0', ...arm);
const climb = await custody();
const none = await custody('--helpers', 'none');
for (const [c, arm] of [[climb, undefined], [none, 'helpers none']]) {
  if (c.arm !== arm || c.seeds.length !== SEEDS) fail(`check-custody returned arm ${c.arm} over ${c.seeds.length} seeds`);
}
const whole = (c) => c.seeds.map((s) => ({ seed: s.seed, value: s.custody_fraction }));
const delta = paired(whole(climb), whole(none));

const [rc, rn, rd, rdn, ci] = [read(RC), read(RC_NONE), read(RC_DEFAULT), read(RC_DEFAULT_NONE), read(INTENT)];
const n = rc.seeds.length;
if (rc.arm !== null || rn.arm !== 'helpers none' || rn.seeds.length !== n) fail('the two baselines are not the climb and no-help arms of the same seeds');
// Paired: the same seeds, the same order, made at the same tick, and the same cut before any drone climbs.
const same = (key) => rc.seeds.every((s, i) => s.seed === rn.seeds[i].seed && s[key] === rn.seeds[i][key]);
if (!same('order_s') || !same('episode_start_s')) fail('the two baselines differ before the climb');
if (rd.arm !== 'default altitudes' || rd.seeds.length !== n || !rd.seeds.every((s, i) => s.seed === rc.seeds[i].seed && s.order_s === rc.seeds[i].order_s)) {
  fail('the default-altitude reading is not that arm of the same seeds and order');
}
if (rd.no_episode !== 0 || rd.censored !== 0 || !(rd.later_cut_seeds > 0)) fail('the default-altitude arm is not cut off, healed and cut off again');
// Its no-help arm: the same seeds and order, and the same first cut.
if (rdn.arm !== 'helpers none, default altitudes' || rdn.seeds.length !== n || !rdn.seeds.every((s, i) => s.seed === rd.seeds[i].seed && s.episode_start_s === rd.seeds[i].episode_start_s)) {
  fail('the default-altitude no-help reading is not that arm of the same seeds, order and first cut');
}
const heard = (c) => c.seeds.filter((s) => s.reconnect_s !== null).length;
// Seeds of the climb arm heard again with no climbed drone carrying the heal, and seeds cut off again in whose run no
// climber came down: off 150 m a low drone's passing link heals a cut, and ends, with no help.
const unaided = rd.seeds.filter((s) => s.credited.length === 0).length;
const noDescent = rd.seeds.filter((s) => s.later_cuts > 0 && s.exercised.descents === 0).length;
if (!(rdn.custody_mean < rd.custody_mean) || rdn.exercised.climbs !== 0) fail('the default-altitude no-help arm climbs, or keeps as much custody as the climb');
const laterCuts = (c) => c.seeds.reduce((sum, s) => sum + s.later_cuts, 0);
const orderS = rc.seeds[0].order_s;
if (orderS === null || !rc.seeds.every((s) => s.order_s === orderS)) fail('the order is not made at one tick in every seed');
const arm = (c) => ({
  median_s: c.median_s,
  p90_s: c.p90_s,
  censored: c.censored,
  later_cut_seeds: c.later_cut_seeds,
  custody: c.custody_mean,
});
const landed = (c) => landing(c.seeds.map((s) => s.order_landed_s));
const afterHeal = landing(rc.seeds.map((s) => s.order_after_heal_s));
if (afterHeal.seeds !== rc.orders_in_episode || afterHeal.median_s !== rc.order_after_heal_median_s) {
  fail('the landing after the heal is not the baseline\'s own summary');
}
const [landClimb, landNone] = [landed(rc), landed(rn)];
// The premises of the reading below.
if (!rc.passed || rc.censored !== 0 || rc.later_cut_seeds !== 0) fail('the climb arm does not heal every seed for good');
if (rn.censored !== n) fail('a seed is heard again with no help');
if (landClimb.seeds !== n) fail('the order does not land in every seed with the climb');
// With no help the order lands in some seeds only: where every drone still heard the station as it went out.
if (!(landNone.seeds > 0 && landNone.seeds < n)) fail(`with no help the order lands in ${landNone.seeds} of ${n} seeds`);
if (!(delta.seeds_higher === SEEDS)) fail('custody is not higher with the climb in every seed');
if (ci.p90_s > ci.bound_s || !ci.passed) fail('Cut Off\'s intent gate does not pass');

const arms = {
  about:
    'M2c\'s paired arms (M2 spec §13), from tools/metrics/arms-m2c.mjs, and none timed. Stranded\'s arms are the ' +
    'climb, as the scenario is written, and --helpers none; it has no jammer, so no --jammers off arm. Custody is ' +
    'the share of vehicle-ticks held under the M1 rule, from skein check-custody at the commit that holds this file, ' +
    'without the order. The reconnect figures and the order\'s landing are read from the two committed baselines of ' +
    `skein check-reconnect (${RC} and ${RC_NONE}), which run the operator's order ` +
    `(scenarios/inputs/stranded-order.json); the intent block from ${INTENT}.`,
  stranded_20_seeds: {
    seeds: [1, SEEDS],
    custody: {
      climb: climb.mean,
      no_help: none.mean,
      paired_delta_climb_minus_no_help: delta,
    },
  },
  stranded_100_seeds: {
    seeds: [1, n],
    reconnect: { climb: arm(rc), no_help: arm(rn) },
    order: {
      made_s: orderS,
      about:
        'order_landed_s: from the order\'s making to every drone holding it. order_after_heal_s: where the order was ' +
        'made inside the episode, from the episode\'s end to every drone holding it (0 if they already did); null ' +
        'where it was made before the cut. Both per seed, in seed order, from the climb arm.',
      landed: { climb: landClimb, no_help: landNone },
      made_inside_the_episode: { climb: afterHeal },
      order_landed_s: rc.seeds.map((s) => s.order_landed_s),
      order_after_heal_s: rc.seeds.map((s) => s.order_after_heal_s),
    },
    exercised: { climb: rc.exercised, no_help: rn.exercised },
    at_the_default_altitudes: {
      about:
        `Both arms at the fleet's default search and observation altitudes (--altitudes default), from ${RC_DEFAULT} ` +
        `and ${RC_DEFAULT_NONE}: reported, not gated.`,
      reconnect: {
        climb: { heard_again: heard(rd), ...arm(rd), later_cuts: laterCuts(rd), heals_no_climbed_drone_carries: unaided, later_cut_seeds_with_no_descent: noDescent },
        no_help: { heard_again: heard(rdn), ...arm(rdn), later_cuts: laterCuts(rdn) },
      },
      exercised: { climb: rd.exercised, no_help: rdn.exercised },
    },
  },
  cut_off_34_seeds: {
    seeds: [1, ci.seeds.length],
    intent: {
      bound_s: ci.bound_s,
      p90_s: ci.p90_s,
      max_s: ci.max_s,
      within_design_share: ci.within_design_share,
      attempts_mean: ci.attempts_mean,
    },
  },
  reading:
    `On Stranded the climb is the difference between a picture and none. Over seeds 1–${SEEDS} custody is ` +
    `${f3(climb.mean)} with the climb and ${f3(none.mean)} with no help: higher with the climb in every seed, by ` +
    `${f4(delta.mean)} on average (standard error ${f4(delta.standard_error)}). Over seeds 1–${n} with the ` +
    `operator's order, every seed is cut off and heard again with the climb, ${rc.median_s} s after the cut at the ` +
    `median and ${rc.p90_s} s at the p90, and none is cut off again; with no help none of the ${n} is heard again ` +
    `before its run ends. The order is made ${orderS} s into the run. With the climb it lands on every drone in all ` +
    `${n} seeds, within ${landClimb.max_s} s of its making; in the ${afterHeal.seeds} seeds where it was made inside ` +
    `the cut, ${afterHeal.median_s} s after the heal at the median and ${afterHeal.max_s} s at the most. With no ` +
    `help it lands in ${landNone.seeds} of the ${n} seeds, where it reached every drone as the team went out, and ` +
    `in the other ${n - landNone.seeds} never. That is Stranded as written, at 150 m, where the station releases no ` +
    `climber (${rc.exercised.descents} descents). At the fleet's default altitudes a low drone's link to the station ` +
    `comes and goes, and the same ${n} seeds read otherwise. With the climb all are cut off and heard again (median ` +
    `${rd.median_s} s), ${unaided} of them with no climbed drone carrying the heal; the station releases climbers there, ` +
    `${rd.exercised.descents} descents, and ${rd.later_cut_seeds} seeds are cut off again for 5 s or more, ` +
    `${laterCuts(rd)} times in all (in ${noDescent} of those seeds no climber came down). With no help ${heard(rdn)} are ` +
    `heard again, after ${rdn.median_s} s at the median, and ${rdn.later_cut_seeds} are cut off again; custody is ` +
    `${f3(rdn.custody_mean)} against the climb's ${f3(rd.custody_mean)}. On Cut Off, over ${ci.seeds.length} seeds, ` +
    `the order reaches ` +
    `every cut-off drone ${ci.p90_s} s after the heal at the p90 (${ci.max_s} s at the most) against a bound of ` +
    `${ci.bound_s} s. That figure is the script's: its cut ends on a tick the station re-broadcasts on. Off that ` +
    `phase the order arrives by a teammate's re-send, later than one tick and inside one 10 s re-broadcast period ` +
    `(check_intent_delivers_by_the_drones_re_sends_when_the_heal_is_off_a_re_broadcast).`,
};

const text = `${JSON.stringify(arms, null, 2)}\n`;
if (check) {
  if (readFileSync(OUT, 'utf8') !== text) {
    console.error(`${OUT} is out of date: run node tools/metrics/arms-m2c.mjs and commit it`);
    process.exit(1);
  }
  console.log(`${OUT} is current`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT}`);
}
