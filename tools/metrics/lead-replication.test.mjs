// Tests for the fifth addendum's tool (tools/metrics/lead-replication.mjs and its lib), on Node's built-in runner:
//   node --test tools/metrics/lead-replication.test.mjs
// No test builds or runs anything. Where a test calls the tool itself it sets `LEAD_REPLICATION_NO_RUN`, and the run
// that counts is called only in a copy of the tool outside any checkout, where there is nothing to build or run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ADDENDUM, BASELINES_CLAIM, BASELINE_KEY, CARGO_ELSEWHERE, CLAIM_SETTINGS, CODES, CODE_PATHS, ENDED_WITH_ITS_CONSOLE, FIGURES,
  GUARD, ITS_OWN_CLAIM, OLD_COMMIT, OLD_PATHS, OUT, OUTCOMES, PLAN, REPLICATION_ARMS, STATION_LOST_TO_30, STOPPED_FROM_OUTSIDE,
  STUDY, TARGET, TRIAL, TRIAL_OUT, cacheHeader, cacheLine, checkPlan, classify, clock, couldShow, cutShort, estimate, failedLine,
  figure, fourFigures, guardRuns, held, heldMismatches, isDigest, isShare, mayWrite, parseArgs, planRuns,
  readCache, readingLines, replicationFigures, replicationMismatches, runKey, seedsOf, settings, shown, shownAhead,
  spoiledLine, studyFiles, timingKey, unsound, withoutReuse,
} from './lead-replication-lib.mjs';
import { ARMS, BASELINE, DETECTABLE_SE, FAMILIES, SEEDS, compactJson, stepScenario } from './why-decentralized-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOOL = join(root, 'tools/metrics/lead-replication.mjs');
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-12, `${x} against ${y}`);
const ALL = settings(read);
const COMMITTED = { old: read(STUDY.old), new: read(STUDY.new) };
/// The fifth addendum's own text, its lines joined.
const note = readFileSync(join(root, 'docs/specs/2026-11-22-why-decentralized.md'), 'utf8');
const addendum = note.slice(note.indexOf('## Fifth addendum:')).replace(/\s+/g, ' ');

test('the seeds are the addendum\'s, each number pinned, and nothing changes them', () => {
  assert.deepEqual(PLAN, { kind: 'the reading', cell: [3001, 3480], settings: [3001, 3240], seen: { cell: [1001, 1120], station_lost_to_30: [1001, 1060] } });
  assert.deepEqual(GUARD, { baseline_seeds: [12, 41, 55], settings_seed: 33 });
  assert.deepEqual([OLD_COMMIT, OLD_PATHS, CODES, REPLICATION_ARMS], ['4bef17a', ['crates', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'], ['old', 'new'], ['decentralized', 'central']]);
  // As the addendum writes them.
  for (const said of [
    'seeds 3001 to 3480, on the third reading\'s code (`4bef17a`) and on the code as it stands: 1,920 runs',
    'on seeds 3001 to 3240. The baseline\'s runs are the cell\'s first 240 seeds. 6,240 more runs',
    'The cell on both codes at seeds 1001 to 1120, and the station lost to 30 of the 50 drones on the code as it stands at seeds 1001 to 1060: 600 runs',
    'That is 8,760 runs',
    'at the baseline on seeds 12, 41 and 55',
    'at each of the fourteen settings on seed 33',
    'from that commit\'s `crates`, `Cargo.toml`, `Cargo.lock` and `rust-toolchain.toml`',
    'Two arms, decentralized and central',
  ]) assert.ok(addendum.includes(said), said);
  assert.ok(ADDENDUM.includes('Fifth addendum: the cell and the fourteen settings, read again on seeds nothing has read') && note.includes(`## ${ADDENDUM.split('"')[1]}`));
  // Constants: a plan cannot be written to, and a plan of other seeds is no plan.
  for (const x of [PLAN, PLAN.cell, PLAN.settings, PLAN.seen, PLAN.seen.cell, PLAN.seen.station_lost_to_30, TRIAL, TRIAL.cell, GUARD, GUARD.baseline_seeds]) assert.ok(Object.isFrozen(x));
  assert.throws(() => { PLAN.cell[1] = 3481; }, TypeError);
  assert.throws(() => { PLAN.seen.cell = [1, 2]; }, TypeError);
  assert.throws(() => checkPlan({ ...PLAN }), /the reading's or a trial's, and no others/);
  assert.throws(() => planRuns({ ...PLAN, cell: [3001, 3600] }, ALL), /and no others/);
  assert.equal(checkPlan(PLAN), PLAN);
  assert.equal(checkPlan(TRIAL), TRIAL);
  // The two arms are the study's, by its own flags; the two that differ with no live order are not run.
  assert.deepEqual(REPLICATION_ARMS.map((arm) => ARMS[arm].flags.join(' ')), ['', '--allocation central']);
});

test('the runs are the addendum\'s: 1,920 of the cell, 6,240 more of the settings, 600 the review saw, 8,760 in all', () => {
  const runs = planRuns(PLAN, ALL);
  const part = (name) => runs.filter((r) => r.part === name);
  assert.deepEqual([part('cell').length, part('settings').length, part('seen').length, runs.length], [1920, 6240, 600, 8760]);
  assert.equal(new Set(runs.map(runKey)).size, runs.length);
  const seeds = (list) => [Math.min(...list.map((r) => r.seed)), Math.max(...list.map((r) => r.seed))];
  // The cell: the baseline on both codes in both arms, seeds 3001 to 3480.
  assert.deepEqual(seeds(part('cell')), [3001, 3480]);
  assert.ok(part('cell').every((r) => r.setting === BASELINE_KEY));
  for (const code of CODES) for (const arm of REPLICATION_ARMS) assert.equal(part('cell').filter((r) => r.code === code && r.arm === arm).length, 480);
  // The settings: thirteen on the new code alone, seeds 3001 to 3240; the baseline's runs are the cell's first 240.
  assert.deepEqual(seeds(part('settings')), [3001, 3240]);
  assert.ok(part('settings').every((r) => r.code === 'new' && r.setting !== BASELINE_KEY));
  assert.equal(new Set(part('settings').map((r) => r.setting)).size, 13);
  for (const s of ALL.slice(1)) for (const arm of REPLICATION_ARMS) assert.equal(part('settings').filter((r) => r.setting === s.key && r.arm === arm).length, 240);
  // What the review saw: the cell on both codes at 1001 to 1120, the station lost to 30 on the new code at 1001 to 1060.
  const seen = part('seen');
  assert.deepEqual(seeds(seen.filter((r) => r.setting === BASELINE_KEY)), [1001, 1120]);
  assert.deepEqual(seeds(seen.filter((r) => r.setting === STATION_LOST_TO_30)), [1001, 1060]);
  assert.deepEqual([seen.filter((r) => r.setting === BASELINE_KEY).length, seen.filter((r) => r.setting === STATION_LOST_TO_30).length], [480, 120]);
  assert.ok(seen.every((r) => r.setting === BASELINE_KEY || (r.setting === STATION_LOST_TO_30 && r.code === 'new')));
  // The old code runs the baseline alone, and no run is on a seed the study has read.
  assert.ok(runs.filter((r) => r.code === 'old').every((r) => r.setting === BASELINE_KEY));
  assert.ok(runs.every((r) => r.seed > SEEDS));
  // A trial is the same shape on seeds 1 to 60 alone, whose values are committed.
  const trial = planRuns(TRIAL, ALL);
  assert.deepEqual(['cell', 'settings', 'seen'].map((name) => trial.filter((r) => r.part === name).length), [32, 52, 20]);
  assert.deepEqual(seeds(trial), [1, 12]);
  assert.ok(trial.every((r) => r.seed >= 1 && r.seed <= SEEDS));
  assert.deepEqual(seedsOf([3, 6]), [3, 4, 5, 6]);
});

test('the tool takes --trial, --guard or --verify [FILE], and no argument that could change a seed', () => {
  assert.deepEqual(parseArgs([]), { mode: 'reading', file: null });
  assert.deepEqual(parseArgs(['--trial']), { mode: 'trial', file: null });
  assert.deepEqual(parseArgs(['--guard']), { mode: 'guard', file: null });
  assert.deepEqual(parseArgs(['--verify']), { mode: 'verify', file: null });
  assert.deepEqual(parseArgs(['--verify', 'x.json']), { mode: 'verify', file: 'x.json' });
  const refused = [
    ['--seeds', '1'], ['--seeds=3001-3480'], ['--cell', '1', '60'], ['--first', '10'], ['3001'], ['--force'], ['--check'], ['--smoke', '2'],
    ['--trial', '5'], ['--trial', '--seeds', '61'], ['--guard', '12'], ['--guard', '--trial'], ['--verify', 'a.json', 'b.json'], ['--verify', '--trial'], [''],
  ];
  for (const argv of refused) assert.throws(() => parseArgs(argv), /^Error: lead-replication: unknown argument /, argv.join(' '));
  // The tool itself, asked: refused before anything else, with its stop set besides.
  for (const argv of [['--seeds', '1'], ['--trial', '5'], ['--force'], ['3001']]) {
    const ran = spawnSync(process.execPath, [TOOL, ...argv], { encoding: 'utf8', cwd: root, env: { ...process.env, LEAD_REPLICATION_NO_RUN: '1' } });
    assert.notEqual(ran.status, 0, argv.join(' '));
    assert.ok(ran.stderr.includes('lead-replication: unknown argument') && !ran.stderr.includes('LEAD_REPLICATION_NO_RUN'), ran.stderr);
    assert.equal(ran.stdout, '');
  }
});

test('the fourteen settings are the distinct points of the committed study, by the study\'s own families', () => {
  assert.deepEqual(ALL.map((s) => s.key), [
    'ideal_baseline',
    'cut_off-0', 'cut_off-60', 'cut_off-120', 'cut_off-240', 'cut_off-360',
    'valley_watch_contested-0', 'valley_watch_contested-150', 'valley_watch_contested-300', 'valley_watch_contested-600', 'valley_watch_contested-900',
    'how_many_lose_the_station-30', 'how_many_lose_the_station-45', 'how_many_lose_the_station-50',
  ]);
  // The study's file holds the baseline and fifteen steps. Two pairs of steps are one scenario to the letter, and the
  // file has the same runs for both: sixteen points, fourteen distinct, in the order the tool has them.
  for (const file of [STUDY.new, STUDY.old]) {
    const sweep = read(file);
    const points = [
      { family: null, step: null, by: sweep.ideal_baseline.by_seed },
      ...sweep.families.flatMap((f) => f.points.map((p) => ({ family: f.key, step: p.step, by: p.by_seed }))),
    ];
    const distinct = new Map();
    for (const p of points) {
      const runs = JSON.stringify(REPLICATION_ARMS.map((arm) => [p.by.custody[arm], p.by.watched[arm]]));
      distinct.set(runs, [...(distinct.get(runs) ?? []), { family: p.family, step: p.step }]);
    }
    assert.deepEqual([points.length, distinct.size], [16, 14], file);
    assert.deepEqual(ALL.map((s) => s.points), [...distinct.values()], file);
  }
  // Each is the study's scenario at the study's step; the first is the baseline as written.
  assert.deepEqual([ALL[0].scenario, ALL[0].points], [BASELINE, [{ family: null, step: null }]]);
  for (const s of ALL.slice(1)) {
    const texts = s.points.map((p) => {
      const f = FAMILIES.find((x) => x.key === p.family);
      assert.equal(s.scenario, f.scenario);
      return JSON.stringify(stepScenario(f, read(f.scenario), p.step));
    });
    assert.equal(new Set(texts).size, 1, s.key);
  }
  assert.deepEqual(ALL.filter((s) => s.points.length > 1).map((s) => s.name), [
    'Cut Off at 0 s (also How many lose the station at 0 drones)',
    'Cut Off at 240 s (also How many lose the station at 15 drones)',
  ]);
  // The two that carry a claim are among them.
  assert.deepEqual(CLAIM_SETTINGS, ['ideal_baseline', 'how_many_lose_the_station-30']);
  assert.deepEqual(ALL.filter((s) => CLAIM_SETTINGS.includes(s.key)).map((s) => s.name), ['Valley Watch on the ideal channel', 'How many lose the station at 30 drones']);
  // A study of other families is refused.
  assert.throws(() => settings((path) => ({ ...read(path), duration_s: 1 })), /is not the note's/);
});

test('the files the study runs are its three scenarios and the one tile they read', () => {
  assert.deepEqual(studyFiles(read), [
    'scenarios/valley-watch.json',
    'scenarios/tiles/valley-of-fire/tile.json',
    'scenarios/tiles/valley-of-fire/height.u16',
    'scenarios/tiles/valley-of-fire/roads.json',
    'scenarios/cut-off.json',
    'scenarios/valley-watch-contested.json',
  ]);
  for (const path of studyFiles(read)) assert.ok(existsSync(join(root, path)), path);
  // What must be as committed, at the start and again when the runs are made: the code and the scenarios, and with
  // them the tool and its libs, the committed readings each binary is held to, and cargo's own configuration.
  assert.deepEqual(CODE_PATHS, ['crates', 'scenarios', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', 'tools/metrics', 'docs/perf/why-decentralized', '.cargo']);
  // Every file a run reads, the two readings the guard holds to, and the tool itself are under them. The reading's
  // own file is too: it is written after the last such check.
  const under = (path) => CODE_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
  for (const path of [...studyFiles(read), STUDY.old, STUDY.new, OUT, 'tools/metrics/lead-replication.mjs', 'tools/metrics/lead-replication-lib.mjs', 'tools/metrics/why-decentralized-lib.mjs', 'tools/metrics/arms-lib.mjs', '.cargo/config.toml']) {
    assert.ok(under(path), path);
  }
  assert.deepEqual(CARGO_ELSEWHERE, ['CARGO_TARGET_DIR', 'CARGO_BUILD_TARGET_DIR']);
});

test('the guard is the baseline on both codes at seeds 12, 41 and 55, and every setting on the new code at seed 33', () => {
  const guard = guardRuns(ALL);
  assert.equal(guard.length, 40);
  assert.equal(new Set(guard.map(runKey)).size, 40);
  for (const code of CODES) {
    assert.deepEqual(
      guard.filter((g) => g.code === code && g.seed !== 33).map((g) => [g.setting, g.arm, g.seed]),
      [12, 41, 55].map((seed) => [BASELINE_KEY, 'decentralized', seed]).concat([12, 41, 55].map((seed) => [BASELINE_KEY, 'central', seed])),
    );
  }
  const each = guard.filter((g) => g.seed === 33);
  assert.ok(each.every((g) => g.code === 'new'));
  assert.deepEqual(each.map((g) => `${g.setting} ${g.arm}`), ALL.flatMap((s) => REPLICATION_ARMS.map((arm) => `${s.key} ${arm}`)));
  // Every one of its values is one the committed study holds.
  assert.ok(guard.every((g) => held(COMMITTED, ALL, g) !== null));
});

test('a run is held to the committed study where the study has its seed: the third reading for the old code, the fourth for the new', () => {
  // Seed 1 of the baseline under the controller, as the fourth reading has it and as the tool's first run here gave it.
  assert.deepEqual(held(COMMITTED, ALL, { code: 'new', setting: BASELINE_KEY, arm: 'central', seed: 1 }), { custody: 0.8792916666666667, watched: 0.8883333333333333 });
  assert.deepEqual(held(COMMITTED, ALL, { code: 'old', setting: BASELINE_KEY, arm: 'central', seed: 1 }), {
    custody: COMMITTED.old.ideal_baseline.by_seed.custody.central[0],
    watched: COMMITTED.old.ideal_baseline.by_seed.watched.central[0],
  });
  assert.notDeepEqual(held(COMMITTED, ALL, { code: 'old', setting: BASELINE_KEY, arm: 'decentralized', seed: 12 }), held(COMMITTED, ALL, { code: 'new', setting: BASELINE_KEY, arm: 'decentralized', seed: 12 }));
  // A step: the third family's k = 30 is its third point, and seed 60 its last value.
  const k30 = COMMITTED.new.families[2].points[2];
  assert.equal(k30.step, 30);
  assert.deepEqual(held(COMMITTED, ALL, { code: 'new', setting: STATION_LOST_TO_30, arm: 'decentralized', seed: 60 }), { custody: k30.by_seed.custody.decentralized[59], watched: k30.by_seed.watched.decentralized[59] });
  // Beyond the study's seeds it holds nothing.
  assert.equal(held(COMMITTED, ALL, { code: 'new', setting: BASELINE_KEY, arm: 'central', seed: 61 }), null);
  assert.equal(held(COMMITTED, ALL, { code: 'old', setting: BASELINE_KEY, arm: 'central', seed: 3001 }), null);
  assert.throws(() => held(COMMITTED, ALL, { code: 'new', setting: 'other', arm: 'central', seed: 1 }), /no setting other/);
  assert.throws(() => held(COMMITTED, ALL, { code: 'new', setting: BASELINE_KEY, arm: 'each_for_itself', seed: 1 }), /no run/);
  assert.throws(() => held(COMMITTED, ALL, { code: 'new', setting: BASELINE_KEY, arm: 'central', seed: 0 }), /no run/);
  // A setting that is two of the study's points must be the same there twice.
  const split = JSON.parse(JSON.stringify(COMMITTED));
  split.new.families[2].points[0].by_seed.custody.central[4] += 1e-9;
  assert.throws(() => held(split, ALL, { code: 'new', setting: 'cut_off-0', arm: 'central', seed: 5 }), /holds two values for the one run new cut_off-0 central 5/);
  // Runs set against it: each value that differs is named, and the runs it holds are counted.
  const made = [
    { code: 'new', setting: BASELINE_KEY, arm: 'central', seed: 1, custody: 0.8792916666666667, watched: 0.8883333333333333 },
    { code: 'new', setting: BASELINE_KEY, arm: 'central', seed: 3001, custody: 0.5, watched: 0.5 },
  ];
  assert.deepEqual(heldMismatches(COMMITTED, ALL, made), { differ: [], checked: 1 });
  made[0].watched = 0.75;
  made.push({ code: 'old', setting: BASELINE_KEY, arm: 'decentralized', seed: 12, custody: 0.25, watched: COMMITTED.old.ideal_baseline.by_seed.watched.decentralized[11] });
  assert.deepEqual(heldMismatches(COMMITTED, ALL, made), {
    differ: [
      'the new code, ideal_baseline, central, seed 1: watched 0.75, and docs/perf/why-decentralized/sweep.json has 0.8883333333333333',
      `the old code, ideal_baseline, decentralized, seed 12: custody 0.25, and docs/perf/why-decentralized/sweep-third.json has ${COMMITTED.old.ideal_baseline.by_seed.custody.decentralized[11]}`,
    ],
    checked: 2,
  });
});

/// Lists of `{ seed, value }` from seed 1.
const list = (...xs) => xs.map((value, i) => ({ seed: i + 1, value }));

test('a figure is a paired difference: its mean, its standard error, their ratio and n, worked by hand', () => {
  // Two seeds: 0.75 − 0.5 and 0.5 − 0.5. The mean is 0.125, and with two seeds the standard error is half their gap.
  const two = figure(list(0.75, 0.5), list(0.5, 0.5));
  assert.deepEqual(two, { mean: 0.125, standard_error: 0.125, in_standard_errors: 1, n: 2, seeds_lower: 0, seeds_equal: 1, seeds_higher: 1 });
  // Four seeds, differences 0, 0, −0.5, −0.5: the mean −0.25; each is 0.25 from it, so the variance is 4 × 0.0625 / 3
  // and the standard error its root over 2, which is 1 / √48.
  const four = figure(list(0.5, 0.5, 0.25, 0.25), list(0.5, 0.5, 0.75, 0.75));
  near(four.mean, -0.25);
  near(four.standard_error, 1 / Math.sqrt(48));
  near(four.in_standard_errors, -0.25 * Math.sqrt(48));
  assert.deepEqual([four.n, four.seeds_lower, four.seeds_equal, four.seeds_higher], [4, 2, 2, 0]);
  // No spread is no standard error to be in.
  assert.deepEqual(figure(list(0.5, 0.75), list(0.25, 0.5)), { mean: 0.25, standard_error: 0, in_standard_errors: null, n: 2, seeds_lower: 0, seeds_equal: 0, seeds_higher: 2 });
  // Unpaired seeds, and one seed alone, are refused.
  assert.throws(() => figure(list(0.5, 0.5), [{ seed: 1, value: 0.5 }, { seed: 3, value: 0.5 }]), /unpaired seeds/);
  assert.throws(() => figure(list(0.5), list(0.5)), /unpaired seeds/);
  // What a figure could have shown is 2.8 of its standard errors, the study's own measure.
  assert.equal(DETECTABLE_SE, 2.8);
  near(couldShow(two), 0.35);
  near(couldShow(four), 2.8 / Math.sqrt(48));
  assert.equal(couldShow(two), DETECTABLE_SE * two.standard_error);
});

test('the cell\'s four figures are the addendum\'s differences, each paired by seed', () => {
  assert.deepEqual(Object.keys(FIGURES), ['the_rise', 'the_lead_before', 'the_leads_change', 'what_remains']);
  // As the addendum defines them.
  for (const said of [
    '*the rise*: decentralized on the new code less decentralized on the old',
    '*the lead before*: decentralized less central, on the old code',
    '*the lead\'s change*: decentralized less central on the new code, less the same on the old',
    '*what remains*: decentralized less central, on the new code',
  ]) assert.ok(addendum.includes(said), said);
  assert.deepEqual(Object.values(FIGURES), [
    'decentralized on the new code less decentralized on the old',
    'decentralized less central, on the old code',
    'decentralized less central on the new code, less the same on the old',
    'decentralized less central, on the new code',
  ]);
  // Two seeds. Old: the team 0.5 and 0.5, the controller 0.75 and 0.5. New: the team 0.75 and 0.5, the controller
  // 0.75 and 0.75.
  const f = fourFigures({
    old: { decentralized: list(0.5, 0.5), central: list(0.75, 0.5) },
    new: { decentralized: list(0.75, 0.5), central: list(0.75, 0.75) },
  });
  // The rise: +0.25 and 0.
  assert.deepEqual([f.the_rise.mean, f.the_rise.standard_error, f.the_rise.n], [0.125, 0.125, 2]);
  // The lead before: −0.25 and 0.
  assert.deepEqual([f.the_lead_before.mean, f.the_lead_before.standard_error], [-0.125, 0.125]);
  // What remains: 0 and −0.25.
  assert.deepEqual([f.what_remains.mean, f.what_remains.standard_error], [-0.125, 0.125]);
  // The lead's change, seed by seed: 0 − (−0.25) and −0.25 − 0. It is not the difference of the two means' errors:
  // the mean is 0, and the standard error half of 0.5.
  assert.deepEqual([f.the_leads_change.mean, f.the_leads_change.standard_error, f.the_leads_change.in_standard_errors], [0, 0.25, 0]);
  assert.deepEqual([f.the_leads_change.seeds_lower, f.the_leads_change.seeds_higher], [1, 1]);
  // The arms must be on the same seeds.
  assert.throws(() => fourFigures({
    old: { decentralized: list(0.5, 0.5), central: list(0.75, 0.5) },
    new: { decentralized: list(0.75, 0.5), central: [{ seed: 1, value: 0.75 }, { seed: 9, value: 0.75 }] },
  }), /unpaired seeds/);
});

/// A figure of mean `m` at a standard error of 0.25: two standard errors are 0.5, exactly.
const fig = (mean, se = 0.25) => ({ mean, standard_error: se });
const EDGE = 0.5;
/// The least a mean can be past the edge.
const PAST = EDGE + 2 ** -52;
const outcome = (before, change, remains, rise = 0) => classify({ the_rise: fig(rise), the_lead_before: fig(before), the_leads_change: fig(change), what_remains: fig(remains) });

test('shown is beyond two standard errors, the edge not included, and a lead is the controller\'s', () => {
  assert.ok(PAST > EDGE);
  assert.deepEqual([shown(fig(EDGE)), shown(fig(PAST)), shown(fig(-EDGE)), shown(fig(-PAST)), shown(fig(0))], ['not shown', 'above zero', 'not shown', 'below zero', 'not shown']);
  assert.deepEqual([shownAhead(fig(-EDGE)), shownAhead(fig(-PAST)), shownAhead(fig(EDGE)), shownAhead(fig(PAST)), shownAhead(fig(0))], ['neither', 'the controller', 'neither', 'the team', 'neither']);
  // With no spread at all, any difference is beyond it, and none is not.
  assert.deepEqual([shown(fig(-0.001, 0)), shown(fig(0, 0)), shown(fig(0.001, 0))], ['below zero', 'not shown', 'above zero']);
  // What is no figure is refused, and never read as "not shown".
  for (const bad of [fig(NaN), fig(0.1, NaN), fig(0.1, -0.1), fig(Infinity), { mean: 0.1 }, {}]) assert.throws(() => shown(bad), /no figure/);
  assert.ok(addendum.includes('A figure is shown when its mean is beyond two of its standard errors'));
  assert.ok(addendum.includes('A lead is the controller\'s: decentralized less central, shown below zero.'));
  assert.ok(addendum.includes('The controller is shown ahead at a setting if the mean is below minus two standard errors, and the team if it is above two.'));
});

test('the outcome is one of the addendum\'s five: every branch', () => {
  // 1: a lead before, its change shown above zero, and what remains no lead.
  assert.deepEqual(outcome(-1, 1, 0), {
    number: 1,
    words: 'The repair accounts for the lead, to within what this cell can show, on seeds the lead was not found on.',
    a_lead_before_is: 'shown',
    its_change_is: 'shown above zero',
    what_remains_is: 'within two standard errors',
    the_rise_is: 'not shown',
  });
  // Still the first when what remains is shown above zero: the team is then ahead on a perfect network, and it says so.
  assert.deepEqual([outcome(-1, 1, 1).number, outcome(-1, 1, 1).what_remains_is], [1, 'shown above zero: the team ahead on a perfect network']);
  // 2: what remains is still a lead.
  assert.deepEqual([outcome(-1, 1, -1).number, outcome(-1, 1, -1).words, outcome(-1, 1, -1).what_remains_is], [2, 'The repair accounts for part of the lead', 'a lead beyond two standard errors']);
  // 3: the change within two standard errors, whatever remains.
  for (const remains of [-1, 0, 1]) assert.deepEqual([outcome(-1, 0, remains).number, outcome(-1, 0, remains).its_change_is], [3, 'within two standard errors']);
  assert.equal(outcome(-1, 0, 0).words, 'The repair is not shown to have moved the lead.');
  // 4: no lead before, whatever else: within two standard errors, or the team ahead on the old code.
  for (const before of [0, 1]) for (const change of [-1, 0, 1]) for (const remains of [-1, 0, 1]) assert.equal(outcome(before, change, remains).number, 4);
  assert.deepEqual([outcome(0, 1, 0).words, outcome(0, 1, 0).a_lead_before_is], ['The lead of the first three readings is not found on other seeds', 'not shown']);
  // 5: the change shown below zero, whatever remains.
  for (const remains of [-1, 0, 1]) assert.deepEqual([outcome(-1, -1, remains).number, outcome(-1, -1, remains).its_change_is], [5, 'shown below zero']);
  assert.equal(outcome(-1, -1, -1).words, 'the lead is larger on the new code');
  // The rise is reported under every outcome, shown or not, and is in no condition.
  assert.deepEqual([outcome(-1, 1, 0, 1).the_rise_is, outcome(-1, 1, 0, -1).the_rise_is, outcome(-1, 1, 0, 0).the_rise_is], ['shown above zero', 'shown below zero', 'not shown']);
  // A figure missing, or one that is none, is refused.
  assert.throws(() => classify({ the_rise: fig(0), the_lead_before: fig(-1), the_leads_change: fig(1) }), /no figure what_remains/);
  assert.throws(() => outcome(-1, NaN, 0), /no figure/);
});

test('the outcome at each boundary, on both sides', () => {
  // The lead before: at minus two standard errors it is not shown, and past it it is.
  assert.equal(outcome(-EDGE, 1, 0).number, 4);
  assert.equal(outcome(-PAST, 1, 0).number, 1);
  // Its change, above: at two standard errors within, past them shown.
  assert.equal(outcome(-1, EDGE, 0).number, 3);
  assert.equal(outcome(-1, PAST, 0).number, 1);
  // Its change, below.
  assert.equal(outcome(-1, -EDGE, 0).number, 3);
  assert.equal(outcome(-1, -PAST, 0).number, 5);
  // What remains: at minus two standard errors no lead, past them a lead.
  assert.equal(outcome(-1, 1, -EDGE).number, 1);
  assert.equal(outcome(-1, 1, -PAST).number, 2);
  // What remains, above: the first outcome on both sides, and past the edge the team is said to be ahead.
  assert.deepEqual([outcome(-1, 1, EDGE).number, outcome(-1, 1, EDGE).what_remains_is], [1, 'within two standard errors']);
  assert.deepEqual([outcome(-1, 1, PAST).number, outcome(-1, 1, PAST).what_remains_is], [1, 'shown above zero: the team ahead on a perfect network']);
});

test('the five outcomes are exhaustive and exclusive, and their words are the addendum\'s', () => {
  // Every reading of the three figures, each below, within or above: 27, and for each the outcome the addendum gives,
  // written out here apart from the function.
  const states = { below: -1, within: 0, above: 1 };
  const table = {
    below: { above: { below: 2, within: 1, above: 1 }, within: { below: 3, within: 3, above: 3 }, below: { below: 5, within: 5, above: 5 } },
    within: { above: { below: 4, within: 4, above: 4 }, within: { below: 4, within: 4, above: 4 }, below: { below: 4, within: 4, above: 4 } },
    above: { above: { below: 4, within: 4, above: 4 }, within: { below: 4, within: 4, above: 4 }, below: { below: 4, within: 4, above: 4 } },
  };
  const seen = new Set();
  for (const [before, b] of Object.entries(states)) {
    for (const [change, c] of Object.entries(states)) {
      for (const [remains, r] of Object.entries(states)) {
        const numbers = new Set(Object.values(states).map((rise) => outcome(b, c, r, rise).number));
        assert.deepEqual([...numbers], [table[before][change][remains]], `${before} ${change} ${remains}`);
        seen.add(...numbers);
      }
    }
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual(Object.keys(OUTCOMES), ['1', '2', '3', '4', '5']);
  // The addendum's words: the first four in bold there, the fifth in its sentence.
  for (const n of [1, 2, 3, 4]) assert.ok(addendum.includes(`**${OUTCOMES[n]}**`), OUTCOMES[n]);
  assert.ok(addendum.includes(`5. A lead before is shown, and its change is shown below zero: ${OUTCOMES[5]}.`));
  // And its conditions, as it numbers them.
  for (const said of [
    '1. A lead before is shown, its change is shown above zero, and what remains is not a lead beyond two standard errors.',
    '2. A lead before is shown, its change is shown above zero, and what remains is still a lead beyond two standard errors.',
    '3. A lead before is shown, and its change is within two standard errors.',
    '4. No lead before is shown.',
    'If what remains is shown above zero, they say too that the team is ahead on a perfect network',
    'The rise is reported under every outcome, shown or not.',
    'every reading falls in exactly one',
  ]) assert.ok(addendum.includes(said), said);
});

const sha = (text) => createHash('sha256').update(text).digest('hex');
/// A made-up run: its custody and watch a fixed function of its code, setting, arm and seed. The controller leads by
/// more on the old code than on the new, and the levels step down with the settings. The watch has levels of its own,
/// so that no figure of it is the same figure of custody.
const fake = (code, key, arm, seed) => {
  const k = ALL.findIndex((s) => s.key === key);
  const fresh = code === 'new';
  const central = arm === 'central';
  const custody = 0.8 - 0.02 * k + (fresh ? 0.002 : 0) + (central ? (fresh ? 0.0005 : 0.003) : 0) + 0.0007 * ((seed * (central ? 7 : 5) + 3 * k + (fresh ? 2 : 0)) % 11);
  const watched = 0.9 - 0.01 * k + (fresh ? 0.003 : 0) + (central ? (fresh ? 0.0002 : 0.0011) : 0) + 0.0009 * ((seed * 3 + k + (central ? 1 : 0)) % 5);
  return { custody, watched, digest: sha(`${code} ${key} ${arm} ${seed}`) };
};
/// What only the making knows, made up; the guard's values are the committed study's, as a guard that held has them.
const MADE = {
  date: '2026-11-28',
  commits: { old: `4bef17a${'0'.repeat(33)}`, new: 'b'.repeat(40) },
  binaries: { old: 'c'.repeat(64), new: 'd'.repeat(64) },
  guard: guardRuns(ALL).map((g) => ({ ...g, ...held(COMMITTED, ALL, g), digest: sha(`guard ${runKey(g)}`), seconds: 1 })),
  reused: 0,
};
const whole = (plan = PLAN, run = fake, made = MADE) => replicationFigures({ plan, all: ALL, run, study: COMMITTED, made });
const values = (seeds, f) => seedsOf(seeds).map((seed) => ({ seed, value: f(seed) }));

test('the file is made whole from the runs: about, the cell and its outcome, fourteen settings, what was seen, and the description', () => {
  const file = whole();
  assert.deepEqual(Object.keys(file), ['about', 'cell', 'settings', 'seen', 'described']);
  // About: what it is, the addendum, both commits and both binaries, the date, the seeds, the runs, the guard.
  assert.deepEqual(Object.keys(file.about), ['what', 'addendum', 'kind', 'date', 'codes', 'arms', 'seeds', 'runs', 'guard']);
  assert.deepEqual([file.about.addendum, file.about.kind, file.about.date], [ADDENDUM, 'the reading', '2026-11-28']);
  assert.deepEqual(file.about.codes, {
    old: { commit: MADE.commits.old, built_from: OLD_PATHS, binary_sha256: MADE.binaries.old },
    new: { commit: MADE.commits.new, binary_sha256: MADE.binaries.new },
  });
  assert.deepEqual(file.about.arms, { decentralized: '(the scenario as written)', central: '--allocation central' });
  assert.deepEqual(file.about.seeds, { cell: [3001, 3480], settings: [3001, 3240], seen: { cell: [1001, 1120], station_lost_to_30: [1001, 1060] } });
  assert.deepEqual(file.about.runs, { cell: 1920, settings: 6240, seen: 600, total: 8760, reused: 0 });
  assert.equal(file.about.guard.held.length, 40);
  assert.deepEqual(file.about.guard.held[0], {
    code: 'old',
    held_to: STUDY.old,
    setting: BASELINE_KEY,
    arm: 'decentralized',
    seed: 12,
    ...held(COMMITTED, ALL, { code: 'old', setting: BASELINE_KEY, arm: 'decentralized', seed: 12 }),
    digest: sha('guard old ideal_baseline decentralized 12'),
  });
  assert.ok(!file.about.what.startsWith('A TRIAL') && file.about.what.includes('2.8 standard errors') && file.about.what.includes('4bef17a'));

  // The cell: every run by code, arm and seed; the four figures of custody; the same of the watch; the outcome.
  assert.deepEqual([file.cell.scenario, file.cell.seeds], [BASELINE, [3001, 3480]]);
  for (const code of CODES) {
    for (const arm of REPLICATION_ARMS) {
      const by = file.cell.by_seed[code][arm];
      assert.deepEqual([by.custody.length, by.watched.length, by.digest.length], [480, 480, 480]);
      assert.deepEqual([by.custody[0], by.watched[479], by.digest[7]], [fake(code, BASELINE_KEY, arm, 3001).custody, fake(code, BASELINE_KEY, arm, 3480).watched, fake(code, BASELINE_KEY, arm, 3008).digest]);
    }
  }
  const of = (value, seeds) => Object.fromEntries(CODES.map((code) => [code, Object.fromEntries(REPLICATION_ARMS.map((arm) => [arm, values(seeds, (seed) => fake(code, BASELINE_KEY, arm, seed)[value])]))]));
  const custody = fourFigures(of('custody', PLAN.cell));
  assert.deepEqual(Object.keys(file.cell.custody), Object.keys(FIGURES));
  for (const name of Object.keys(FIGURES)) {
    assert.deepEqual(file.cell.custody[name], { ...custody[name], shown: shown(custody[name]), smallest_difference_it_could_show: 2.8 * custody[name].standard_error }, name);
    assert.equal(file.cell.custody[name].n, 480);
  }
  assert.deepEqual(file.cell.outcome, classify(custody));
  // The made-up runs have a lead before, a change that is shown, and a lead that remains: the second outcome.
  assert.equal(file.cell.outcome.number, 2);
  const watched = fourFigures(of('watched', PLAN.cell));
  assert.ok(file.cell.watched_by_the_team.description.includes('no outcome rests on it'));
  for (const name of Object.keys(FIGURES)) {
    assert.deepEqual(file.cell.watched_by_the_team[name], { ...watched[name], shown: shown(watched[name]), smallest_difference_it_could_show: 2.8 * watched[name].standard_error }, name);
    assert.notEqual(watched[name].mean, custody[name].mean, name);
  }

  // The settings: fourteen, each on seeds 3001 to 3240 with its runs, its difference and what it could have shown.
  assert.deepEqual(file.settings.map((s) => [s.key, s.name, s.scenario, s.points]), ALL.map((s) => [s.key, s.name, s.scenario, s.points]));
  for (const s of file.settings) {
    assert.deepEqual(s.seeds, [3001, 3240]);
    const pair = (value) => REPLICATION_ARMS.map((arm) => values(PLAN.settings, (seed) => fake('new', s.key, arm, seed)[value]));
    const d = figure(...pair('custody'));
    assert.deepEqual(s.custody.decentralized_minus_central, { ...d, shown: shown(d), smallest_difference_it_could_show: 2.8 * d.standard_error, shown_ahead: shownAhead(d) }, s.key);
    assert.equal(s.custody.decentralized_minus_central.n, 240);
    assert.deepEqual(s.watched_by_the_team.decentralized_minus_central.mean, figure(...pair('watched')).mean);
    for (const arm of REPLICATION_ARMS) assert.deepEqual([s.by_seed[arm].custody.length, s.by_seed[arm].digest[239]], [240, fake('new', s.key, arm, 3240).digest]);
  }
  // The baseline's entry is the cell's first 240 seeds on the new code.
  for (const arm of REPLICATION_ARMS) {
    for (const value of ['custody', 'watched', 'digest']) assert.deepEqual(file.settings[0].by_seed[arm][value], file.cell.by_seed.new[arm][value].slice(0, 240));
  }
  // On the settings' seeds a claim rests on one entry: the station lost to 30 of the 50 drones. The baseline's entry
  // there is description, and does not say a claim rests on it. Its claim is the cell's, what remains on all 480
  // seeds: the entry says so in words and points to it. The other twelve have no claim.
  assert.deepEqual(file.settings.filter((s) => s.claim_rests_on_this).map((s) => s.key), [STATION_LOST_TO_30]);
  assert.deepEqual(file.settings.filter((s) => s.the_claim !== null).map((s) => s.key), CLAIM_SETTINGS);
  const [first, lost] = [file.settings[0], file.settings.find((s) => s.key === STATION_LOST_TO_30)];
  assert.deepEqual([first.key, first.claim_rests_on_this, first.seeds], [BASELINE_KEY, false, [3001, 3240]]);
  assert.equal(first.the_claim.whose, 'The cell\'s claim, and not this entry\'s: what remains in the cell on all of the cell\'s seeds, read by the settings\' rule (cell.custody.what_remains). This entry, on the settings\' seeds, is description.');
  assert.deepEqual([lost.claim_rests_on_this, lost.the_claim.whose], [true, 'This setting\'s own claim, on the settings\' seeds.']);
  assert.deepEqual([first.the_claim.whose, lost.the_claim.whose], [BASELINES_CLAIM, ITS_OWN_CLAIM]);
  // As the addendum has it, made plain before the run.
  for (const said of [
    '**The baseline among the fourteen.** Its entry on seeds 3001 to 3240, beside the other thirteen, is description. Its claim is the cell\'s, on 480 seeds, and that is the figure the documents quote.',
    'As the baseline\'s reading among the settings it is read by the settings\' rule under every outcome, on the cell\'s 480 seeds',
  ]) assert.ok(addendum.includes(said), said);
  assert.ok(file.about.what.includes('The baseline\'s entry among the settings is the cell\'s first seeds on the new code and is description; its the_claim gives the cell\'s claim, and says whose it is.'));
  assert.deepEqual([first.the_claim.seeds, first.the_claim.read_from], [[3001, 3480], 'cell.custody.what_remains']);
  assert.deepEqual(first.the_claim.decentralized_minus_central, { ...file.cell.custody.what_remains, shown_ahead: shownAhead(file.cell.custody.what_remains) });
  assert.notDeepEqual(first.the_claim.decentralized_minus_central, first.custody.decentralized_minus_central);
  assert.deepEqual([lost.the_claim.seeds, lost.the_claim.decentralized_minus_central], [[3001, 3240], lost.custody.decentralized_minus_central]);
  // Beside each, what the team itself watches there, on the claim's own seeds: 480 at the baseline, 240 at the other.
  assert.deepEqual(Object.keys(first.the_claim), ['whose', 'seeds', 'read_from', 'decentralized_minus_central', 'watched_by_the_team']);
  assert.deepEqual(Object.keys(lost.the_claim), Object.keys(first.the_claim));
  assert.deepEqual(first.the_claim.watched_by_the_team.decentralized_minus_central, { ...file.cell.watched_by_the_team.what_remains, shown_ahead: shownAhead(file.cell.watched_by_the_team.what_remains) });
  assert.deepEqual(lost.the_claim.watched_by_the_team.decentralized_minus_central, lost.watched_by_the_team.decentralized_minus_central);
  assert.deepEqual([first.the_claim.watched_by_the_team.decentralized_minus_central.n, lost.the_claim.watched_by_the_team.decentralized_minus_central.n], [480, 240]);
  assert.ok(addendum.includes('say beside it what the team itself watches reads there'));

  // What the review saw: under a heading that says so, its own figures, and nothing read from them.
  assert.ok(file.seen.heading.includes('before the fifth addendum\'s rule') && file.seen.heading.includes('enter no test') && file.seen.heading.includes('pooled into no figure'));
  assert.deepEqual([file.seen.cell.seeds, file.seen.station_lost_to_30.seeds, file.seen.station_lost_to_30.key], [[1001, 1120], [1001, 1060], STATION_LOST_TO_30]);
  assert.deepEqual(file.seen.cell.custody, fourFigures(of('custody', PLAN.seen.cell)));
  assert.equal(file.seen.cell.custody.the_rise.n, 120);
  assert.equal(file.seen.station_lost_to_30.custody.decentralized_minus_central.n, 60);
  assert.deepEqual(file.seen.station_lost_to_30.by_seed.central.custody[59], fake('new', STATION_LOST_TO_30, 'central', 1060).custody);
  const text = JSON.stringify(file.seen);
  for (const word of ['"outcome"', '"shown"', '"shown_ahead"', '"smallest_difference_it_could_show"', '"the_claim"']) assert.ok(!text.includes(word), word);

  // The description: the study's sixty seeds and these together, 540 in the cell and 300 at each setting, the
  // baseline's like the rest. What remains in the cell over its 540 is the baseline's claim with the study's beside it.
  assert.ok(file.described.heading.startsWith('Description, and no test'));
  assert.deepEqual([file.described.study.seeds, file.described.study.old, file.described.study.new], [[1, 60], STUDY.old, STUDY.new]);
  assert.deepEqual(Object.keys(file.described.cell.custody), Object.keys(FIGURES));
  assert.deepEqual(Object.values(file.described.cell.custody).map((f) => f.n), [540, 540, 540, 540]);
  assert.deepEqual(Object.values(file.described.cell.watched_by_the_team).map((f) => f.n), [540, 540, 540, 540]);
  assert.deepEqual(file.described.settings.map((s) => [s.key, s.custody.decentralized_minus_central.n, s.watched_by_the_team.decentralized_minus_central.n]), ALL.map((s) => [s.key, 300, 300]));
  assert.ok(!JSON.stringify(file.described).includes('"shown'));
  // Worked for one figure: the fourth reading's sixty seeds of k = 30, then these 240.
  const pooled = (arm) => [
    ...seedsOf([1, 60]).map((seed) => ({ seed, value: held(COMMITTED, ALL, { code: 'new', setting: STATION_LOST_TO_30, arm, seed }).custody })),
    ...values(PLAN.settings, (seed) => fake('new', STATION_LOST_TO_30, arm, seed).custody),
  ];
  assert.deepEqual(file.described.settings.find((s) => s.key === STATION_LOST_TO_30).custody.decentralized_minus_central, figure(pooled('decentralized'), pooled('central')));
});

test('the review\'s seeds enter no figure outside their own block', () => {
  // The same runs, but for every run on a seed the review saw, which is another value altogether.
  const other = (code, key, arm, seed) => (seed >= 1001 && seed <= 1120 ? { ...fake(code, key, arm, seed), custody: 0.1, watched: 0.2 } : fake(code, key, arm, seed));
  const [a, b] = [whole(), whole(PLAN, other)];
  assert.deepEqual([a.about, a.cell, a.settings, a.described], [b.about, b.cell, b.settings, b.described]);
  assert.notDeepEqual(a.seen, b.seen);
  assert.ok(addendum.includes('They go in the file under a heading of their own and enter no test below.'));
  assert.ok(addendum.includes('The review\'s seeds are pooled into no figure.'));
});

test('a trial is the same file in miniature, on seeds of the study, and says it is no reading', () => {
  const file = whole(TRIAL);
  assert.ok(file.about.what.startsWith('A TRIAL of the tool on seeds of the study') && file.about.kind === 'a trial');
  assert.deepEqual(file.about.seeds, { cell: [1, 8], settings: [1, 2], seen: { cell: [9, 12], station_lost_to_30: [9, 10] } });
  assert.deepEqual(file.about.runs, { cell: 32, settings: 52, seen: 20, total: 104, reused: 0 });
  assert.deepEqual([file.cell.custody.the_rise.n, file.settings[5].custody.decentralized_minus_central.n, file.seen.cell.custody.the_rise.n], [8, 2, 4]);
  // A seed of the study that the trial runs itself is counted once in the description: sixty in all, not 68.
  assert.deepEqual([file.described.cell.custody.the_rise.n, file.described.settings[3].custody.decentralized_minus_central.n], [60, 60]);
  assert.ok(readingLines(file)[0].startsWith('A TRIAL, and no reading. '));
  assert.ok(!readingLines(whole())[0].includes('TRIAL'));
});

test('the reading is printed from the file: the four figures, the outcome in the addendum\'s words, the settings and the two claims', () => {
  const lines = readingLines(JSON.parse(compactJson(whole())));
  assert.ok(lines[0].startsWith('The cell, Valley Watch on the ideal channel, on both codes, seeds 3001–3480: custody'));
  assert.match(lines[1], /^ {2}the rise \(decentralized on the new code less decentralized on the old\): \+0\.\d{5} ± 0\.\d{5} \(\d+\.\d{2} standard errors\), shown above zero; could have shown 0\.\d{5}$/);
  assert.ok(lines[3].startsWith('  the lead\'s change (decentralized less central on the new code, less the same on the old): '));
  assert.ok(lines.some((line) => line.startsWith('Outcome 2: The repair accounts for part of the lead. (A lead before is shown; its change is shown above zero; what remains is a lead beyond two standard errors; the rise is shown above zero.)')), lines.join('\n'));
  assert.equal(lines.filter((line) => /^ {2}\S.*: [+−]0\.\d{5} ± 0\.\d{5} .*shown ahead; could have shown/.test(line)).length, 14 + 2);
  // The settings are headed by which of them carries a claim on their seeds, and the baseline's entry is not one.
  assert.ok(lines.includes(
    'The fourteen settings on the new code, seeds 3001–3240: decentralized less central, custody over the run. On these seeds one carries a claim, ' +
    'the station lost to 30 of the 50 drones; the rest are description, the baseline\'s entry among them, whose claim is the cell\'s.',
  ));
  // The two claims, each on its own seeds, with what the team watches there on the line after. The baseline's is said
  // to be the cell's.
  const claims = lines.indexOf('The two claims, each with what the team itself watches there beside it, as description:');
  assert.equal(claims, lines.length - 5);
  assert.ok(lines[claims + 1].startsWith('  Valley Watch on the ideal channel, seeds 3001–3480, the cell\'s: what remains, read by the settings\' rule: '), lines[claims + 1]);
  assert.ok(lines[claims + 3].startsWith('  How many lose the station at 30 drones, seeds 3001–3240: '), lines[claims + 3]);
  for (const i of [2, 4]) assert.match(lines[claims + i], /^ {4}watched by the team: [+−]0\.\d{5} ± 0\.\d{5} \(\d+\.\d{2} standard errors\), .*shown ahead; could have shown 0\.\d{5}$/);
  // No setting is given without what it could have shown beside it.
  assert.ok(addendum.includes('No sentence says of a setting that neither arm is ahead without that figure beside it.'));
});

const written = (plan = PLAN) => JSON.parse(compactJson(whole(plan)));
const mismatches = (file, reading = true) => replicationMismatches(file, { all: ALL, study: COMMITTED, reading });
const tampered = (change, reading = true) => {
  const file = written();
  change(file);
  return mismatches(file, reading);
};
const WHY = ': not what its per-seed values and the plan give';

test('a file checks itself: written and read back, nothing differs', () => {
  assert.deepEqual(mismatches(written()), []);
  // A trial's file is sound as a trial's, and is not the reading.
  assert.deepEqual(mismatches(written(TRIAL), false), []);
  assert.deepEqual(mismatches(written(TRIAL)), ['about.kind: a trial, and not the reading']);
  assert.deepEqual(mismatches({}), ['about.kind: neither the reading nor a trial']);
  assert.deepEqual(tampered((f) => { f.about.kind = 'another'; }), ['about.kind: neither the reading nor a trial']);
  // Written as the tool writes it, a number reads back bit for bit.
  const text = compactJson(whole());
  assert.equal(JSON.parse(text).cell.by_seed.new.central.custody[17], fake('new', BASELINE_KEY, 'central', 3018).custody);
  assert.equal(compactJson(JSON.parse(text)), text);
  // An interrupted run's file says how many runs it took from the record, and differs in nothing else: with that
  // count at 0 it is the uninterrupted run's file, byte for byte.
  const resumed = whole(PLAN, fake, { ...MADE, reused: 100 });
  assert.equal(resumed.about.runs.reused, 100);
  assert.deepEqual(mismatches(JSON.parse(compactJson(resumed))), []);
  assert.notEqual(compactJson(resumed), text);
  assert.equal(compactJson(withoutReuse(resumed)), text);
  assert.equal(resumed.about.runs.reused, 100);
});

test('a file with one per-seed value altered is found', () => {
  // In the cell, beyond its first 240 seeds: every figure of the cell made from it, the outcome's cell, the baseline's
  // claim and the description, and nothing of another setting.
  const cell = tampered((f) => { f.cell.by_seed.new.central.custody[300] += 1e-6; });
  assert.ok(cell.includes(`cell.custody.what_remains.mean${WHY}`) && cell.includes(`cell.custody.the_leads_change.standard_error${WHY}`));
  assert.ok(cell.includes(`settings[0].the_claim.decentralized_minus_central.mean${WHY}`) && cell.includes(`described.cell.custody.what_remains.mean${WHY}`));
  assert.ok(cell.every((where) => /^(cell\.custody|settings\[0\]\.the_claim|described\.cell\.custody)\./.test(where)), cell.join('\n'));
  assert.ok(!cell.some((where) => where.startsWith('cell.custody.the_rise') || where.startsWith('cell.custody.the_lead_before')));
  // On the old code: the rise, the lead before and its change.
  const old = tampered((f) => { f.cell.by_seed.old.decentralized.custody[0] -= 1e-6; });
  for (const name of ['the_rise', 'the_lead_before', 'the_leads_change']) assert.ok(old.includes(`cell.custody.${name}.mean${WHY}`), name);
  assert.ok(!old.some((where) => where.includes('what_remains')));
  // The watch is description, and is checked like the rest.
  assert.ok(tampered((f) => { f.cell.by_seed.new.decentralized.watched[479] += 1e-6; }).includes(`cell.watched_by_the_team.the_rise.mean${WHY}`));
  // At a setting.
  const at = tampered((f) => { f.settings[11].by_seed.decentralized.custody[3] += 1e-6; });
  assert.ok(at.includes(`settings[11].custody.decentralized_minus_central.mean${WHY}`) && at.includes(`settings[11].the_claim.decentralized_minus_central.mean${WHY}`));
  assert.ok(at.every((where) => where.startsWith('settings[11].') || where.startsWith('described.settings[11].')));
  // The baseline's entry is the cell's first 240 seeds, value for value and digest for digest.
  assert.deepEqual(tampered((f) => { f.settings[0].by_seed.central.custody[5] += 1e-6; }), [`settings[0].by_seed.central.custody[5]${WHY}`]);
  assert.deepEqual(tampered((f) => { f.settings[0].by_seed.central.digest[5] = sha('another'); }), [`settings[0].by_seed.central.digest[5]${WHY}`]);
  // Among what the review saw.
  const seen = tampered((f) => { f.seen.station_lost_to_30.by_seed.central.custody[59] += 1e-6; });
  assert.ok(seen.length > 0 && seen.every((where) => where.startsWith('seen.station_lost_to_30.custody.')));
  // What is no share, or no digest, is no run.
  assert.deepEqual(tampered((f) => { f.cell.by_seed.new.central.custody[4] = 1.5; }), ['cell.by_seed.new.central.custody: not 480 runs\' custody, a seed each']);
  assert.deepEqual(tampered((f) => { f.settings[2].by_seed.central.digest[4] = 'no digest'; }), ['settings[2].by_seed.central.digest: not 240 runs\' digest, a seed each']);
  assert.deepEqual(tampered((f) => { f.seen.cell.by_seed.old.central.watched[4] = null; }), ['seen.cell.by_seed.old.central.watched: not 120 runs\' watched, a seed each']);
});

test('a file with one derived figure, a "could have shown", the outcome or a claim altered is found', () => {
  assert.deepEqual(tampered((f) => { f.cell.custody.the_rise.standard_error *= 2; }), [`cell.custody.the_rise.standard_error${WHY}`]);
  assert.deepEqual(tampered((f) => { f.cell.custody.the_leads_change.mean += 1e-9; }), [`cell.custody.the_leads_change.mean${WHY}`]);
  assert.deepEqual(tampered((f) => { f.cell.custody.what_remains.in_standard_errors = 0; }), [`cell.custody.what_remains.in_standard_errors${WHY}`]);
  assert.deepEqual(tampered((f) => { f.cell.custody.the_lead_before.n = 481; }), [`cell.custody.the_lead_before.n${WHY}`]);
  assert.deepEqual(tampered((f) => { f.cell.custody.the_lead_before.shown = 'not shown'; }), [`cell.custody.the_lead_before.shown${WHY}`]);
  assert.deepEqual(tampered((f) => { f.cell.watched_by_the_team.what_remains.seeds_lower += 1; }), [`cell.watched_by_the_team.what_remains.seeds_lower${WHY}`]);
  // What a cell or a setting could have shown.
  assert.deepEqual(tampered((f) => { f.cell.custody.the_rise.smallest_difference_it_could_show = 0.0009; }), [`cell.custody.the_rise.smallest_difference_it_could_show${WHY}`]);
  assert.deepEqual(tampered((f) => { f.settings[12].custody.decentralized_minus_central.smallest_difference_it_could_show *= 0.5; }), [`settings[12].custody.decentralized_minus_central.smallest_difference_it_could_show${WHY}`]);
  // The outcome: its number, its words, and each of its conditions.
  assert.deepEqual(tampered((f) => { f.cell.outcome.number = 1; }), [`cell.outcome.number${WHY}`]);
  assert.deepEqual(tampered((f) => { f.cell.outcome.words = OUTCOMES[1]; }), [`cell.outcome.words${WHY}`]);
  assert.deepEqual(tampered((f) => { f.cell.outcome.what_remains_is = 'within two standard errors'; }), [`cell.outcome.what_remains_is${WHY}`]);
  assert.deepEqual(tampered((f) => { delete f.cell.outcome; }), [`cell${WHY}`]);
  // Which arm a setting shows ahead, and which settings carry a claim.
  assert.deepEqual(tampered((f) => { f.settings[4].custody.decentralized_minus_central.shown_ahead = 'the team'; }), [`settings[4].custody.decentralized_minus_central.shown_ahead${WHY}`]);
  assert.deepEqual(tampered((f) => { f.settings[4].claim_rests_on_this = true; }), [`settings[4].claim_rests_on_this${WHY}`]);
  // The baseline's entry among the settings is description: a file that has a claim rest on it is found, and so is
  // one that takes the claim from the station lost to 30, or changes whose claim an entry says it gives.
  assert.deepEqual(tampered((f) => { f.settings[0].claim_rests_on_this = true; }), [`settings[0].claim_rests_on_this${WHY}`]);
  assert.deepEqual(tampered((f) => { f.settings[11].claim_rests_on_this = false; }), [`settings[11].claim_rests_on_this${WHY}`]);
  assert.deepEqual(tampered((f) => { f.settings[0].the_claim.whose = f.settings[11].the_claim.whose; }), [`settings[0].the_claim.whose${WHY}`]);
  assert.deepEqual(tampered((f) => { delete f.settings[0].the_claim.whose; }), [`settings[0].the_claim${WHY}`]);
  assert.deepEqual(tampered((f) => { f.settings[0].the_claim.read_from = 'this setting\'s custody'; }), [`settings[0].the_claim.read_from${WHY}`]);
  assert.deepEqual(tampered((f) => { f.settings[11].the_claim = null; }), [`settings[11].the_claim${WHY}`]);
  assert.deepEqual(tampered((f) => { f.settings[0].the_claim.seeds = [3001, 3240]; }), [`settings[0].the_claim.seeds[1]${WHY}`]);
  // What was seen, and what is described.
  assert.deepEqual(tampered((f) => { f.seen.cell.custody.the_leads_change.mean = 0; }), [`seen.cell.custody.the_leads_change.mean${WHY}`]);
  assert.deepEqual(tampered((f) => { f.seen.heading = 'Further seeds.'; }), [`seen.heading${WHY}`]);
  assert.deepEqual(tampered((f) => { f.described.settings[11].custody.decentralized_minus_central.standard_error = 0.0017; }), [`described.settings[11].custody.decentralized_minus_central.standard_error${WHY}`]);
  assert.deepEqual(tampered((f) => { f.described.cell.custody.the_rise.n = 600; }), [`described.cell.custody.the_rise.n${WHY}`]);
});

test('a file with a seed range or a count of runs altered is found', () => {
  assert.deepEqual(tampered((f) => { f.about.seeds.cell = [3001, 3481]; }), [`about.seeds.cell[1]${WHY}`]);
  assert.deepEqual(tampered((f) => { f.about.seeds.settings[0] = 3000; }), [`about.seeds.settings[0]${WHY}`]);
  assert.deepEqual(tampered((f) => { f.about.seeds.seen.station_lost_to_30 = [1001, 1120]; }), [`about.seeds.seen.station_lost_to_30[1]${WHY}`]);
  assert.deepEqual(tampered((f) => { f.cell.seeds[0] = 1; }), [`cell.seeds[0]${WHY}`]);
  assert.deepEqual(tampered((f) => { f.settings[7].seeds[1] = 3480; }), [`settings[7].seeds[1]${WHY}`]);
  assert.deepEqual(tampered((f) => { f.seen.cell.seeds[1] = 1121; }), [`seen.cell.seeds[1]${WHY}`]);
  assert.deepEqual(tampered((f) => { f.described.study.seeds = [1, 100]; }), [`described.study.seeds[1]${WHY}`]);
  // The counts of runs, as said and as held.
  assert.deepEqual(tampered((f) => { f.about.runs.total = 8761; }), [`about.runs.total${WHY}`]);
  assert.deepEqual(tampered((f) => { f.about.runs.seen = 0; }), [`about.runs.seen${WHY}`]);
  assert.deepEqual(tampered((f) => { f.cell.by_seed.old.central.custody.pop(); }), ['cell.by_seed.old.central.custody: not 480 runs\' custody, a seed each']);
  assert.deepEqual(tampered((f) => { f.settings[9].by_seed.decentralized.watched.push(0.5); }), ['settings[9].by_seed.decentralized.watched: not 240 runs\' watched, a seed each']);
  assert.deepEqual(tampered((f) => { f.seen.station_lost_to_30.by_seed.central.digest.push(sha('one more')); }), ['seen.station_lost_to_30.by_seed.central.digest: not 60 runs\' digest, a seed each']);
  assert.deepEqual(tampered((f) => { f.settings.pop(); }), ['settings: not the 14 settings']);
  assert.deepEqual(tampered((f) => { [f.settings[2], f.settings[3]] = [f.settings[3], f.settings[2]]; }), ['settings[2]: not cut_off-60']);
  // A file that says it is a trial is read by a trial's seeds, and the reading's runs are not a trial's.
  assert.deepEqual(tampered((f) => { f.about.kind = 'a trial'; }, false), ['cell.by_seed.old.decentralized.custody: not 8 runs\' custody, a seed each']);
});

test('a figure the review\'s seeds had entered is found', () => {
  // The rise, made from the cell's seeds and the review's together: 600 seeds where the cell has 480.
  const file = written();
  const both = (code) => [
    ...values(PLAN.cell, (seed) => fake(code, BASELINE_KEY, 'decentralized', seed).custody),
    ...values(PLAN.seen.cell, (seed) => fake(code, BASELINE_KEY, 'decentralized', seed).custody),
  ];
  const pooled = figure(both('new'), both('old'));
  assert.equal(pooled.n, 600);
  Object.assign(file.cell.custody.the_rise, { ...pooled, n: 480 });
  const found = mismatches(file);
  assert.ok(found.includes(`cell.custody.the_rise.standard_error${WHY}`), found.join('\n'));
  assert.ok(found.length > 0 && found.every((where) => where.startsWith('cell.custody.the_rise.')));
});

test('what no file can make again is checked for its form, and the guard\'s values are held to the committed study', () => {
  assert.deepEqual(tampered((f) => { f.about.codes.old.commit = 'a'.repeat(40); }), ['about.codes.old.commit: not 4bef17a']);
  assert.deepEqual(tampered((f) => { f.about.codes.new.commit = 'HEAD'; }), ['about.codes.new.commit: not a commit']);
  assert.deepEqual(tampered((f) => { f.about.codes.new.binary_sha256 = f.about.codes.old.binary_sha256; }), ['about.codes: not two binaries\' SHA-256']);
  assert.deepEqual(tampered((f) => { f.about.codes.old.binary_sha256 = 'c'.repeat(63); }), ['about.codes: not two binaries\' SHA-256']);
  assert.deepEqual(tampered((f) => { f.about.codes.old.built_from = ['crates']; }), [`about.codes.old.built_from${WHY}`]);
  assert.deepEqual(tampered((f) => { f.about.date = 'today'; }), ['about.date: not a date']);
  assert.deepEqual(tampered((f) => { f.about.runs.reused = 8761; }), ['about.runs.reused: not a count of the runs']);
  assert.deepEqual(tampered((f) => { f.about.runs.reused = 8760; }), []);
  assert.deepEqual(tampered((f) => { f.about.what += ' And more.'; }), [`about.what${WHY}`]);
  assert.deepEqual(tampered((f) => { f.about.arms.central = '--allocation central --fallback none'; }), [`about.arms.central${WHY}`]);
  // The guard: all forty runs, each with the value the committed study has.
  assert.deepEqual(tampered((f) => { f.about.guard.held[3].custody += 1e-9; }), ['about.guard.held: not the guard\'s runs with the values the committed study holds']);
  assert.deepEqual(tampered((f) => { f.about.guard.held.pop(); }), ['about.guard.held: not the guard\'s runs with the values the committed study holds']);
  assert.deepEqual(tampered((f) => { f.about.guard.held[12].seed = 34; }), ['about.guard.held: not the guard\'s runs with the values the committed study holds']);
  assert.deepEqual(tampered((f) => { f.about.guard.held[39].digest = 'none'; }), ['about.guard.held: not the guard\'s runs with the values the committed study holds']);
  assert.deepEqual(tampered((f) => { f.about.guard.held[0].held_to = STUDY.new; }), [`about.guard.held[0].held_to${WHY}`, 'about.guard.held: not the guard\'s runs with the values the committed study holds']);
  assert.deepEqual(tampered((f) => { delete f.about.guard; }), ['about.guard.held: not a list']);
});

const header = cacheHeader(TRIAL, { old: 'c'.repeat(64), new: 'd'.repeat(64) }, { ideal_baseline: 'e'.repeat(64) });
const trialRuns = planRuns(TRIAL, ALL);
const known = new Set(trialRuns.map(runKey));
const line = (run) => cacheLine(run, fake(run.code, run.setting, run.arm, run.seed));
const record = (runs, head = header) => `${[JSON.stringify(head), ...runs.map(line)].join('\n')}\n`;

test('the record of an interrupted run gives back the runs it holds, and a last line cut short is dropped', () => {
  const some = trialRuns.slice(0, 5);
  const whole5 = readCache(record(some), header, known);
  assert.deepEqual([whole5.runs.size, whole5.torn, whole5.keep], [5, false, record(some)]);
  assert.deepEqual(whole5.runs.get(runKey(some[2])), fake(some[2].code, some[2].setting, some[2].arm, some[2].seed));
  assert.deepEqual(Object.keys(JSON.parse(line(some[0]))), ['code', 'setting', 'arm', 'seed', 'custody', 'watched', 'digest']);
  // A number reads back from the record bit for bit.
  assert.equal(whole5.runs.get(runKey(some[4])).custody, fake(some[4].code, some[4].setting, some[4].arm, some[4].seed).custody);
  // Cut short in its last line: that run is dropped, and the rest kept as they stand.
  const cut = readCache(record(some).slice(0, -30), header, known);
  assert.deepEqual([cut.runs.size, cut.torn, cut.keep], [4, true, record(some.slice(0, 4))]);
  // The header alone, and nothing at all.
  assert.deepEqual(readCache(record([]), header, known), { runs: new Map(), keep: record([]), torn: false });
  assert.deepEqual(readCache('', header, known), { runs: new Map(), keep: '', torn: false });
  assert.deepEqual(readCache('{"record":"lead-rep', header, known), { runs: new Map(), keep: '', torn: true });
  // A record with nothing in it but an end of line holds no run either: it is begun again, and not refused.
  for (const blank of ['\n', '\n\n', ' \r\n']) assert.deepEqual(readCache(blank, header, known), { runs: new Map(), keep: '', torn: false });
  // The tool begins a record again wherever there is nothing to keep, and drops a last line cut short.
  assert.ok(readFileSync(TOOL, 'utf8').includes("if (record.torn || record.keep === '') writeFileSync(allowed(RECORD), record.keep || header);"));
  // The same run twice with the same values is the same run.
  assert.equal(readCache(record([some[0], some[1], some[0]]), header, known).runs.size, 2);
});

test('a record is refused, and never reused, when other binaries made it, a run failed in it, or it is not the plan\'s', () => {
  const some = trialRuns.slice(0, 3);
  const other = (change) => {
    const head = JSON.parse(JSON.stringify(header));
    change(head);
    return record(some, head);
  };
  assert.throws(() => readCache(other((h) => { h.binaries.new = 'f'.repeat(64); }), header, known), /made by other binaries: it is refused, and not reused/);
  assert.throws(() => readCache(other((h) => { h.binaries.old = 'f'.repeat(64); }), header, known), /made by other binaries/);
  assert.throws(() => readCache(other((h) => { h.scenarios.ideal_baseline = 'f'.repeat(64); }), header, known), /made on other scenarios/);
  assert.throws(() => readCache(other((h) => { h.kind = 'the reading'; }), header, known), /is not a trial's/);
  assert.throws(() => readCache(`not json\n${line(some[0])}\n`, header, known), /does not begin with what made it/);
  // A run that failed: the addendum has the whole reading made again, so the record is refused from then on.
  const failed = `${record(some)}${failedLine(trialRuns[3])}\n${line(trialRuns[4])}\n`;
  assert.throws(() => readCache(failed, header, known), /a run failed while this record was made \(old ideal_baseline decentralized 4\)\. The addendum: "If the guard fails or a run fails, the cause is found and the whole reading is made again on the same seeds\."/);
  assert.ok(addendum.includes('If the guard fails or a run fails, the cause is found and the whole reading is made again on the same seeds.'));
  // A line that is no run of the plan: another seed, a line cut short in the middle, a value that is none.
  assert.throws(() => readCache(`${record(some)}${cacheLine({ ...some[0], seed: 3001 }, fake('old', BASELINE_KEY, 'decentralized', 3001))}\n`, header, known), /line 5: not a run of the plan/);
  assert.throws(() => readCache(`${record(some).slice(0, -30)}\n${line(some[0])}\n`, header, known), /line 4: not a run/);
  assert.throws(() => readCache(`${record(some)}${JSON.stringify({ ...JSON.parse(line(some[0])), custody: '0.5' })}\n`, header, known), /line 5: not a run of the plan/);
  // A line whose custody or watch is no share, or whose digest is none, is no run that can be taken.
  for (const bad of [{ custody: null }, { custody: 1.5 }, { custody: -0.1 }, { watched: null }, { watched: 2 }, { digest: 'abc' }, { digest: 'G'.repeat(64) }, { digest: null }]) {
    assert.throws(() => readCache(`${record(some)}${JSON.stringify({ ...JSON.parse(line(some[0])), ...bad })}\n`, header, known), /line 5: not a run of the plan/, JSON.stringify(bad));
  }
  // What the runs read was found changed once they were made: any of them may have read it, so the record is refused
  // from then on, whatever is put back afterwards.
  const spoiled = `${record(some)}${spoiledLine('the scenario of cut_off-60, target/lead-replication/steps/cut_off-60.json, changed while the runs were made')}\n`;
  assert.deepEqual(JSON.parse(spoiledLine('x')), { spoiled: 'x' });
  assert.throws(() => readCache(spoiled, header, known), /what the runs read changed while this record was made \(the scenario of cut_off-60, .*changed while the runs were made\)\. Any of its runs may have read what changed: it is refused, and not reused\. Move the record away, and every run is made again/);
  assert.throws(() => readCache(`${spoiled}${line(trialRuns[4])}\n`, header, known), /what the runs read changed while this record was made/);
  // One run with two values is no deterministic simulation's.
  const twice = `${record(some)}${cacheLine(some[1], { ...fake(some[1].code, some[1].setting, some[1].arm, some[1].seed), custody: 0.5 })}\n`;
  assert.throws(() => readCache(twice, header, known), /two values for the one run old ideal_baseline decentralized 2/);
});

test('a run ended from outside is an interruption, and a run that fails by itself is a failure', () => {
  // What `execFile` gives for a run ended by one of the five signals that stop a run from outside (the tool's own
  // kill as it stops is SIGTERM), and for one Windows ended with its console (Ctrl-C, Ctrl-Break, the window closed):
  // status 0xC000013A.
  assert.equal(ENDED_WITH_ITS_CONSOLE, 3221225786);
  assert.deepEqual(STOPPED_FROM_OUTSIDE, ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK', 'SIGKILL']);
  for (const signal of STOPPED_FROM_OUTSIDE) assert.equal(cutShort({ signal, code: null, killed: false }), true, signal);
  for (const error of [{ killed: true, signal: 'SIGTERM', code: null }, { code: 3221225786, signal: null, killed: false }]) assert.equal(cutShort(error), true, JSON.stringify(error));
  // A run ended by any other signal ended by a fault of its own: a failure, to be marked, and never gone on from.
  for (const signal of ['SIGSEGV', 'SIGABRT', 'SIGBUS', 'SIGILL', 'SIGFPE', 'SIGPIPE', 'SIGQUIT', 'SIGTRAP', 'SIGSYS', 'SIGXCPU', 'SIGUSR1', 'SIGALRM', '']) {
    assert.equal(cutShort({ signal, code: null, killed: false }), false, signal);
  }
  // A run that exits with an error of its own, one that cannot be started, one that printed too much, one said to be
  // killed with no signal named, and this tool's own refusal of a summary: failures, and the addendum's rule is theirs.
  for (const error of [{ code: 1, signal: null, killed: false }, { code: 101, signal: null, killed: false }, { code: 'ENOENT' }, { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }, { killed: true, signal: null, code: null }, new Error('lead-replication: the run printed no summary that can be read'), null, undefined]) {
    assert.equal(cutShort(error), false, String(error?.code ?? error));
  }
  // As the addendum has it, made plain before the run.
  assert.ok(addendum.includes('A run stopped from outside, by the machine or by whoever makes the reading, is made again and the reading goes on'));
  assert.ok(addendum.includes('A run that fails of itself stops the reading with nothing written.'));
  // In the tool: the keys' interruption, a request to end, the console's closing and Ctrl-Break all end it as an
  // interruption, which marks nothing; and a run is asked whether it was cut short before the record is marked.
  const source = readFileSync(TOOL, 'utf8');
  assert.ok(source.includes("for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => interrupted(signal));"));
  const [asked, marked] = ['if (cutShort(error)) return interrupted(', 'appendFileSync(allowed(RECORD), `${failedLine(run)}\\n`);'].map((mark) => source.indexOf(mark));
  assert.ok(asked > 0 && marked > asked, `${asked} ${marked}`);
  assert.equal(source.match(/failedLine\(/g).length, 1);
  const stop = source.slice(source.indexOf('function interrupted(how) {'), source.indexOf('// The keys\' interruption'));
  assert.ok(stop.includes('process.exit(130)') && !stop.includes('appendFileSync') && !stop.includes('failedLine'));
});

test('the whole run is estimated from what a run took by code, setting and arm', () => {
  const runs = [
    { code: 'old', setting: 'a', arm: 'central', seed: 1 }, { code: 'old', setting: 'a', arm: 'central', seed: 2 },
    { code: 'new', setting: 'a', arm: 'central', seed: 1 }, { code: 'new', setting: 'b', arm: 'decentralized', seed: 1 },
  ];
  assert.equal(timingKey(runs[0]), 'old a central');
  // 30 s a run for the first two, 60 s for the third, 90 s for the fourth: 210 core-seconds, and at 2 at a time 105 s.
  const seconds = new Map([['old a central', [20, 40]], ['new a central', [60]], ['new b decentralized', [80, 90, 100]]]);
  assert.deepEqual(estimate(seconds, runs, 2), { missing: [], core_seconds: 210, hours: 105 / 3600 });
  // A kind of run that was not timed is said, and then there is no estimate.
  seconds.delete('new a central');
  assert.deepEqual(estimate(seconds, runs, 2), { missing: ['new a central'], core_seconds: null, hours: null });
  assert.deepEqual([clock(0), clock(59.6), clock(3725), clock(4 * 3600 + 61)], ['0:00:00', '0:01:00', '1:02:05', '4:01:01']);
});

test('a trial and the guard write under target/lead-replication/ alone, and the run that counts its one file besides', () => {
  assert.deepEqual([OUT, TARGET, TRIAL_OUT], ['docs/perf/why-decentralized/replication.json', 'target/lead-replication', 'target/lead-replication/trial-replication.json']);
  for (const mode of ['trial', 'guard', 'verify']) {
    assert.equal(mayWrite(mode, OUT), false, mode);
    for (const path of ['docs/perf/why-decentralized/sweep.json', 'docs/x.json', 'scenarios/x.json', 'target/x.json', 'target/lead-replication', 'target/lead-replication/../../docs/perf/why-decentralized/replication.json']) {
      assert.equal(mayWrite(mode, path), false, path);
    }
    for (const path of [TRIAL_OUT, 'target/lead-replication/trial-runs.jsonl', 'target/lead-replication/steps/cut_off-0.json', 'target/lead-replication/old-4bef17a/Cargo.toml']) {
      assert.equal(mayWrite(mode, path), true, path);
    }
  }
  assert.equal(mayWrite('reading', OUT), true);
  for (const path of ['docs/perf/why-decentralized/sweep.json', 'docs/perf/why-decentralized/replication.json.bak', 'docs/x.json', 'target/x.json']) assert.equal(mayWrite('reading', path), false, path);
  // In the tool, every write passes `allowed`, which asks `mayWrite`; and it makes no folder anywhere else.
  const source = readFileSync(TOOL, 'utf8');
  assert.ok(source.includes('if (!mayWrite(args.mode, path)) fail('));
  assert.deepEqual(source.match(/\b(writeFileSync|appendFileSync|rmSync)\((?!allowed\()/g), null);
  assert.deepEqual(source.match(/\bcopyFileSync\((?!built, allowed\(path\)\))/g), null);
  assert.equal(source.match(/\bmkdirSync\(/g).length, 1);
  assert.ok(source.match(/\b(writeFileSync|appendFileSync|rmSync|copyFileSync)\(/g).length >= 8);
  // The reading's own file is written where none stands, and the trial's is the trial's.
  assert.ok(source.includes("writeFileSync(allowed(OUT), text, { flag: 'wx' });") && source.includes('writeFileSync(allowed(TRIAL_OUT), text);'));
  assert.equal(source.match(/allowed\(OUT\)/g).length, 1);
  assert.ok(!/['"`]docs\//.test(source.replace(/^\/\/.*$/gm, '')));
});

const NO_RUN = 'lead-replication: a run would begin here, and LEAD_REPLICATION_NO_RUN is set';

test('in the tool the refusals come first, then the tests\' stop, and only then a build or a run', () => {
  const source = readFileSync(TOOL, 'utf8');
  const STOP = "if (process.env.LEAD_REPLICATION_NO_RUN) fail('a run would begin here, and LEAD_REPLICATION_NO_RUN is set');";
  const marks = [
    "if (args.mode === 'reading' && existsSync(OUT)) {",
    'for (const name of CARGO_ELSEWHERE) {',
    "git('status', '--porcelain', '--', ...CODE_PATHS)",
    "git('diff', '--name-only', OLD_COMMIT, 'HEAD', '--', ...studyFiles(read))",
    '\nasCommitted(fail);\n',
    STOP,
    "const BUILD = ['build', '--release', '--locked', '-p', 'skein-cli', '--target-dir', 'target'];",
    "execFileSync('cargo', BUILD, { stdio: 'inherit' });",
    "execFileSync('cargo', BUILD, { stdio: 'inherit', cwd: OLD_DIR });",
    'execFile(BIN[run.code].exe',
    'await Promise.all(guardRuns(all)',
    'planRuns(plan, all)',
    'await Promise.all(runs.filter(',
    '\nstoodStill();\n',
    'const file = replicationFigures({',
    'writeFileSync(allowed(OUT)',
    'for (const line of readingLines(file)) console.log(line);',
  ].map((mark) => [mark, source.indexOf(mark)]);
  for (const [mark, at] of marks) assert.ok(at >= 0 && source.indexOf(mark, at + 1) < 0, `once: ${mark}`);
  assert.deepEqual(marks.map(([, at]) => at), marks.map(([, at]) => at).sort((a, b) => a - b));
  // Before the stop nothing is built, run or written: the only commands are git's, and they read.
  const before = source.slice(0, source.indexOf(STOP));
  assert.ok(!before.includes("'cargo'") && !before.includes('execFile(') && !/\b(writeFileSync|appendFileSync|copyFileSync|rmSync|mkdirSync)\(/.test(before));
  assert.deepEqual(before.match(/execFileSync\('(\w+)'/g), ["execFileSync('git'", "execFileSync('git'"]);
  assert.deepEqual(before.match(/\bgit\('(\w[\w-]*)'/g), ["git('status'", "git('diff'"]);
  // The stop stands once, and the two builds are the only ones: one command for both codes, with the commit's own
  // lock and a named target directory, so that cargo's configuration sends neither elsewhere.
  assert.equal(source.match(/LEAD_REPLICATION_NO_RUN\)/g).length, 1);
  assert.equal(source.match(/execFileSync\('cargo'/g).length, 2);
  assert.equal(source.match(/execFileSync\('cargo', BUILD, /g).length, 2);
  assert.ok(!source.includes('spawn'));
});

test('when the runs are made, what they read is held again to what they began on, before anything is derived, written or printed', () => {
  const source = readFileSync(TOOL, 'utf8');
  // The two refusals of the start are one function, asked twice: at the start as any refusal, and at the end so that
  // a difference marks the record.
  const committed = source.slice(source.indexOf('function asCommitted(refuse) {'), source.indexOf('\nasCommitted(fail);\n'));
  assert.ok(committed.includes("git('status', '--porcelain', '--', ...CODE_PATHS)") && committed.includes("git('diff', '--name-only', OLD_COMMIT, 'HEAD', '--', ...studyFiles(read))"));
  assert.deepEqual([committed.match(/\brefuse\(/g).length, committed.match(/\bfail\(/g)], [3, null]);
  assert.deepEqual(source.match(/\basCommitted\((\w+)\);/g), ['asCommitted(fail);', 'asCommitted(spoiled);']);
  // The check itself: both binaries and each setting's scenario by the hashes taken at the start, the two refusals
  // again, and the commit against the one recorded for the new code.
  const check = source.slice(source.indexOf('function stoodStill() {'), source.indexOf('\nstoodStill();\n'));
  for (const held of [
    'if (!existsSync(BIN[code].path) || sha256(readFileSync(BIN[code].path)) !== BIN[code].sha256) spoiled(',
    'if (!existsSync(path) || sha256(readFileSync(path)) !== scenarioHash[s.key]) spoiled(',
    'for (const s of all) {',
    'asCommitted(spoiled);',
    "const head = git('rev-parse', '--verify', 'HEAD').trim();",
    'if (head !== commits.new) spoiled(',
  ]) assert.ok(check.includes(held), held);
  // Every difference there goes by `spoiled`, which marks the record and then fails: nothing is written, and the
  // record is refused from then on, whatever is put back.
  assert.equal(check.match(/\bfail\(/g), null);
  const mark = source.slice(source.indexOf('function spoiled(why) {'), source.indexOf('/// Every run opened its scenario'));
  assert.ok(mark.indexOf('appendFileSync(allowed(RECORD), `${spoiledLine(') > 0 && mark.indexOf('return fail(') > mark.indexOf('appendFileSync('));
  assert.equal(source.match(/spoiledLine\(/g).length, 1);
  // It is asked once, of the reading and of a trial alike: after the last run, and before the file is made, checked
  // against itself, written or read out.
  assert.equal(source.match(/\bstoodStill\(\);/g).length, 1);
  const [runs, asked, made, wrote, trial, read] = [
    'await Promise.all(runs.filter(', '\nstoodStill();\n', 'const file = replicationFigures({', 'writeFileSync(allowed(OUT)', 'writeFileSync(allowed(TRIAL_OUT)', 'for (const line of readingLines(file)) console.log(line);',
  ].map((at) => source.indexOf(at));
  assert.ok(runs > 0 && runs < asked && asked < made && made < trial && trial < wrote && wrote < read, [runs, asked, made, trial, wrote, read].join(' '));
  assert.ok(!source.slice(asked, made).includes('plan ===') && !source.slice(source.indexOf('function stoodStill() {'), asked).includes('plan ==='));
  // A run's summary is taken only with a custody and a watch that are shares and a digest that is one.
  const [figures, sound, taken] = ['const r = runFigures(summary);', 'if (unsound(value).length > 0) fail(`the run ${runKey(run)} gave no ${unsound(value).join(\', \')} that can be taken`);', 'done({ ...value, seconds:'].map((at) => source.indexOf(at));
  assert.ok(figures > 0 && figures < sound && sound < taken, [figures, sound, taken].join(' '));
});

test('a run\'s custody and watch are shares and its digest is one, or it is no run to take', () => {
  const good = { custody: 0.8792916666666667, watched: 0.8883333333333333, digest: 'a'.repeat(64) };
  assert.deepEqual(unsound(good), []);
  assert.deepEqual(unsound({ ...good, custody: 0, watched: 1 }), []);
  for (const share of [0, 1, 0.5, 1e-9]) assert.equal(isShare(share), true, String(share));
  for (const none of [null, undefined, NaN, Infinity, -Infinity, -1e-9, 1 + 1e-9, 2, '0.5', true, [0.5], {}]) assert.equal(isShare(none), false, String(none));
  assert.equal(isDigest('0123456789abcdef'.repeat(4)), true);
  for (const none of ['', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64), ` ${'a'.repeat(63)}`, null, undefined, 64, ['a'.repeat(64)]]) assert.equal(isDigest(none), false, String(none));
  // Which value cannot be taken is said by its name, and the value itself never.
  assert.deepEqual(unsound({ ...good, custody: null }), ['custody']);
  assert.deepEqual(unsound({ ...good, watched: 1.5 }), ['watched']);
  assert.deepEqual(unsound({ ...good, digest: 'none' }), ['digest']);
  assert.deepEqual(unsound({ custody: NaN, watched: undefined }), ['custody', 'watched', 'digest']);
  assert.deepEqual(unsound(null), ['custody', 'watched', 'digest']);
  // The same rule wherever a run is taken from: a summary, the record, a file.
  const file = written();
  file.cell.by_seed.new.central.watched[7] = Infinity;
  assert.deepEqual(mismatches(JSON.parse(JSON.stringify(file))), ['cell.by_seed.new.central.watched: not 480 runs\' watched, a seed each']);
});

/// The tool's surroundings for a test: its stop set, and none of cargo's settings that it refuses unless a test asks.
const surroundings = (more = {}) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !CARGO_ELSEWHERE.includes(name.toUpperCase()))),
  LEAD_REPLICATION_NO_RUN: '1',
  ...more,
});
/// The tool, asked for its refusals alone: with `LEAD_REPLICATION_NO_RUN` set it builds and runs nothing.
const tool = (args, at = TOOL, cwd = root, more = {}) => spawnSync(process.execPath, [at, ...args], { encoding: 'utf8', cwd, env: surroundings(more) });
/// A copy of the tool outside any checkout: nothing can be built or run in it, stop or no stop.
const copyOfTheTool = (t) => {
  const copy = mkdtempSync(join(tmpdir(), 'lead-replication-'));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  mkdirSync(join(copy, 'tools/metrics'), { recursive: true });
  for (const file of ['lead-replication.mjs', 'lead-replication-lib.mjs', 'why-decentralized-lib.mjs', 'arms-lib.mjs']) copyFileSync(join(root, 'tools/metrics', file), join(copy, 'tools/metrics', file));
  return [copy, join(copy, 'tools/metrics/lead-replication.mjs')];
};

test('the run that counts refuses when its file exists, and no flag makes it again', (t) => {
  // A copy of the tool outside any checkout, with the file there: nothing can be built or run in it, stop or no stop.
  const [copy, at] = copyOfTheTool(t);
  mkdirSync(join(copy, dirname(OUT)), { recursive: true });
  writeFileSync(join(copy, OUT), '{}\n');
  const ran = tool([], at, copy);
  assert.notEqual(ran.status, 0);
  assert.ok(ran.stderr.includes('lead-replication: docs/perf/why-decentralized/replication.json exists: the reading is made once, and nothing makes it again'), ran.stderr);
  assert.ok(!ran.stderr.includes(NO_RUN), ran.stderr);
  assert.equal(ran.stdout, '');
  assert.equal(readFileSync(join(copy, OUT), 'utf8'), '{}\n');
  // No flag overrides it: each is refused as an argument.
  for (const flag of ['--force', '--again', '--overwrite', '--check']) {
    const forced = tool([flag], at, copy);
    assert.ok(forced.status !== 0 && forced.stderr.includes(`lead-replication: unknown argument ${flag}`), forced.stderr);
  }
  // Without the file the refusal is not what stops it. (What does is that the copy is no checkout: nothing is built.)
  rmSync(join(copy, OUT));
  const fresh = tool([], at, copy);
  assert.notEqual(fresh.status, 0);
  assert.ok(!fresh.stderr.includes('exists: the reading is made once'), fresh.stderr);
  assert.ok(!existsSync(join(copy, OUT)) && !existsSync(join(copy, 'target')));
});

test('a setting of cargo\'s that would send a build elsewhere is refused before anything is built, in every mode that builds', (t) => {
  const [copy, at] = copyOfTheTool(t);
  for (const name of CARGO_ELSEWHERE) {
    // The run that counts, in the copy outside any checkout; and the guard and a trial in this one.
    for (const [args, where, cwd] of [[[], at, copy], [['--guard'], TOOL, root], [['--trial'], TOOL, root]]) {
      const ran = tool(args, where, cwd, { [name]: 'elsewhere' });
      assert.notEqual(ran.status, 0, `${name} ${args}`);
      assert.ok(ran.stderr.includes(`lead-replication: ${name} is set: both codes are built where the tool looks for them. Unset it`), ran.stderr);
      assert.ok(!ran.stderr.includes(NO_RUN) && !ran.stderr.includes('Compiling') && !ran.stderr.includes('Finished'), ran.stderr);
      assert.equal(ran.stdout, '');
    }
    // Set to nothing at all it is still set.
    assert.ok(tool(['--guard'], TOOL, root, { [name]: '' }).stderr.includes(`${name} is set`));
  }
  // --verify builds nothing, and is not refused for it.
  const verify = spawnSync(process.execPath, [TOOL, '--verify', join(copy, 'none.json')], { encoding: 'utf8', cwd: root, env: surroundings({ CARGO_TARGET_DIR: 'elsewhere' }) });
  assert.ok(/lead-replication: no .*none\.json/.test(verify.stderr) && !verify.stderr.includes('is set'), verify.stderr);
  assert.ok(!existsSync(join(copy, 'target')) && !existsSync(join(copy, 'elsewhere')) && !existsSync(join(root, 'elsewhere')));
});

test('the refusal of uncommitted changes covers the tool, the committed readings and cargo\'s configuration', (t) => {
  // A copy of the tool in a repository of its own with no commit: nothing in it can be built, and it has no old commit.
  const [copy, at] = copyOfTheTool(t);
  assert.equal(spawnSync('git', ['init', '-q'], { encoding: 'utf8', cwd: copy }).status, 0);
  const ask = () => tool(['--guard'], at, copy);
  const UNCOMMITTED = 'lead-replication: uncommitted changes under crates, scenarios, Cargo.toml, Cargo.lock, rust-toolchain.toml, tools/metrics, docs/perf/why-decentralized, .cargo: the code as it stands is a commit\'s';
  const NEXT = `lead-replication: this checkout does not have the commit ${OLD_COMMIT}`;
  // The tool's own files are uncommitted there: refused, and they are named.
  let ran = ask();
  assert.ok(ran.status !== 0 && ran.stderr.includes(UNCOMMITTED) && ran.stderr.includes('?? tools/') && !ran.stderr.includes(NEXT), ran.stderr);
  // With those set aside (git is told to ignore them) nothing is uncommitted, and the next refusal is what stops it.
  mkdirSync(join(copy, '.git/info'), { recursive: true });
  writeFileSync(join(copy, '.git/info/exclude'), '/tools/\n');
  ran = ask();
  assert.ok(ran.status !== 0 && ran.stderr.includes(NEXT) && !ran.stderr.includes('uncommitted changes'), ran.stderr);
  // A configuration of cargo's that nobody committed: the review's own case.
  mkdirSync(join(copy, '.cargo'));
  writeFileSync(join(copy, '.cargo/config.toml'), '[build]\ntarget-dir = "elsewhere"\n');
  ran = ask();
  assert.ok(ran.status !== 0 && ran.stderr.includes(UNCOMMITTED) && ran.stderr.includes('?? .cargo/') && !ran.stderr.includes(NEXT), ran.stderr);
  rmSync(join(copy, '.cargo'), { recursive: true });
  // A committed reading the guard holds a binary to, changed or put there by hand.
  mkdirSync(join(copy, dirname(STUDY.new)), { recursive: true });
  writeFileSync(join(copy, STUDY.new), '{}\n');
  ran = ask();
  assert.ok(ran.status !== 0 && ran.stderr.includes(UNCOMMITTED) && ran.stderr.includes('?? docs/') && !ran.stderr.includes(NEXT), ran.stderr);
  rmSync(join(copy, 'docs'), { recursive: true });
  // And as before, the code and the scenarios.
  mkdirSync(join(copy, 'crates/skein-cli'), { recursive: true });
  writeFileSync(join(copy, 'crates/skein-cli/build.rs'), 'fn main() {}\n');
  ran = ask();
  assert.ok(ran.status !== 0 && ran.stderr.includes(UNCOMMITTED) && ran.stderr.includes('?? crates/'), ran.stderr);
  rmSync(join(copy, 'crates'), { recursive: true });
  assert.ok(ask().stderr.includes(NEXT));
  // Nothing was built or run in any of it, and not because of the tests' stop: no call got that far.
  assert.ok(!existsSync(join(copy, 'target')));
});

test('the tests\' own stop holds where no refusal does: --guard and --trial under LEAD_REPLICATION_NO_RUN build and run nothing', () => {
  // The refusals before the stop, as this checkout stands: uncommitted code, or a checkout without the old commit.
  const git = (...args) => spawnSync('git', args, { encoding: 'utf8', cwd: root });
  const status = git('status', '--porcelain', '--', ...CODE_PATHS);
  const moved = git('diff', '--name-only', OLD_COMMIT, 'HEAD', '--', ...studyFiles(read));
  const reaches = status.status === 0 && status.stdout === '' && moved.status === 0 && moved.stdout === '';
  for (const mode of ['--guard', '--trial']) {
    const ran = tool([mode]);
    assert.notEqual(ran.status, 0, mode);
    assert.equal(ran.stderr.includes(NO_RUN), reaches, ran.stderr);
    assert.ok(!ran.stdout.includes('guard') && !ran.stderr.includes('Compiling') && !ran.stderr.includes('Finished'), ran.stderr);
  }
});

test('--verify needs no build and no run: it accepts a file as the tool writes one, and fails when the file is altered', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-replication-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const verify = (name, change = () => {}, plan = PLAN) => {
    const file = whole(plan);
    change(file);
    writeFileSync(join(dir, name), compactJson(file));
    // Named from where the tool is called, as a file is.
    return spawnSync(process.execPath, [TOOL, '--verify', name], { encoding: 'utf8', cwd: dir, env: { ...process.env, LEAD_REPLICATION_NO_RUN: '1' } });
  };
  const sound = verify('sound.json');
  assert.equal(sound.status, 0, sound.stderr);
  assert.match(sound.stdout, /sound\.json \(the reading\): every figure, every "could have shown", the outcome and the claims are what its per-seed values give; its seeds and its 8760 runs are the tool's; the review's seeds enter no figure outside their block; and the guard's values are the committed study's\n$/);
  const trial = verify('trial.json', () => {}, TRIAL);
  assert.equal(trial.status, 0, trial.stderr);
  assert.ok(trial.stdout.includes('trial.json (a trial): ') && trial.stdout.includes('its 104 runs'));
  for (const [name, change, where] of [
    ['value.json', (f) => { f.cell.by_seed.new.decentralized.custody[100] += 1e-6; }, 'cell.custody.the_rise.mean: not what its per-seed values and the plan give'],
    ['figure.json', (f) => { f.cell.custody.the_leads_change.standard_error *= 1.5; }, 'cell.custody.the_leads_change.standard_error: not what'],
    ['outcome.json', (f) => { f.cell.outcome = classify({ ...f.cell.custody, what_remains: { mean: 0, standard_error: 1 } }); }, 'cell.outcome.number: not what'],
    ['seeds.json', (f) => { f.about.seeds.cell = [3001, 3600]; }, 'about.seeds.cell[1]: not what'],
  ]) {
    const ran = verify(name, change);
    assert.equal(ran.status, 1, name);
    assert.ok(ran.stderr.includes(`${name}, ${where}`), ran.stderr);
    assert.equal(ran.stdout, '');
  }
  const none = spawnSync(process.execPath, [TOOL, '--verify', 'none.json'], { encoding: 'utf8', cwd: dir });
  assert.ok(none.status !== 0 && /lead-replication: no .*none\.json/.test(none.stderr), none.stderr);
});

// The reading itself, once it has been made and committed: until then there is no file, and --verify says so.
const READING = join(root, OUT);
/// The file's SHA-256, set in the commit that added the file, as the one run wrote it on 2026-11-29 (the addendum: the
/// old code's half cannot be made again without building that commit, so a test holds the file to its SHA-256).
const READING_SHA256 = '30f93fe90f22ddd6d007c7f7df8222159d0f1bc5e390ffef61146837b132c09a';

test('with no reading yet, --verify says so and fails', { skip: existsSync(READING) && 'the reading is committed' }, () => {
  const ran = spawnSync(process.execPath, [TOOL, '--verify'], { encoding: 'utf8', cwd: root });
  assert.notEqual(ran.status, 0);
  assert.ok(ran.stderr.includes('lead-replication: no docs/perf/why-decentralized/replication.json yet: the reading has not been made'), ran.stderr);
  assert.equal(ran.stdout, '');
});

test('the committed reading is what its per-seed values give, and is the file that was read: its bytes pinned', { skip: !existsSync(READING) && 'the reading has not been made' }, () => {
  const bytes = readFileSync(READING);
  assert.deepEqual(replicationMismatches(JSON.parse(bytes.toString('utf8')), { all: ALL, study: COMMITTED, reading: true }), []);
  assert.notEqual(READING_SHA256, null, 'set READING_SHA256 in this test file to the SHA-256 of the committed reading');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), READING_SHA256);
});

// The figures the documents give of the reading that the file does not hold ready-made (the design note's "The fifth
// reading, read", the README and the v0.3.2 notes). Each is computed here from the per-seed values with none of the
// tool's own arithmetic, so that a command gives every figure a document quotes.
test('the reading’s further figures, as the documents give them: the arms’ means, the central arm’s own change, the halves, the seeds left out, the share, what more seeds it would take and the counts of signs', { skip: !existsSync(READING) && 'the reading has not been made' }, () => {
  const file = JSON.parse(readFileSync(READING, 'utf8'));
  const stat = (xs) => {
    const n = xs.length;
    const mean = xs.reduce((a, b) => a + b, 0) / n;
    const se = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) / n);
    return { n, mean, se, ratio: mean / se };
  };
  const less = (a, b) => a.map((x, i) => x - b[i]);
  const pm = (s) => `${s.mean.toFixed(5)} ± ${s.se.toFixed(5)}`;
  const leftOut = (xs) => xs.map((_, i) => Math.abs(stat(xs.filter((__, j) => j !== i)).ratio));
  const { old, new: now } = file.cell.by_seed;
  const [first] = file.cell.seeds;

  // Mean custody of each arm on each code, and the central arm's own change: why the lead fell by less than the team rose.
  assert.deepEqual([old.decentralized, old.central, now.decentralized, now.central].map((arm) => stat(arm.custody).mean.toFixed(5)), ['0.83797', '0.84092', '0.84118', '0.84184']);
  const central = stat(less(now.central.custody, old.central.custody));
  assert.deepEqual([pm(central), central.ratio.toFixed(1)], ['0.00092 ± 0.00032', '2.9']);
  assert.equal(pm(stat(less(now.central.watched, old.central.watched))), '-0.00007 ± 0.00035');

  // What remains: two standard errors either side, any one seed left out, and the two seeds left out where the team is
  // furthest ahead, which would make it the second outcome. No seed is dropped from the reading.
  const remains = less(now.decentralized.custody, now.central.custody);
  const whole = stat(remains);
  assert.deepEqual([(whole.mean - 2 * whole.se).toFixed(5), (whole.mean + 2 * whole.se).toFixed(5)], ['-0.00139', '0.00008']);
  const each = leftOut(remains);
  assert.deepEqual([Math.min(...each).toFixed(2), Math.max(...each).toFixed(2)], ['1.59', '1.94']);
  const furthest = remains.map((x, i) => [x, first + i]).sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, seed]) => seed);
  const without = stat(remains.filter((_, i) => !furthest.includes(first + i)));
  assert.deepEqual([furthest, pm(without), without.ratio.toFixed(2)], [[3212, 3195], '-0.00076 ± 0.00036', '-2.10']);

  // "About 1,200 seeds" for a remainder of the size read at 2.8 standard errors, and "about two times in five" that
  // seeds like these would show it (a normal approximation, the chance of a mean beyond two standard errors).
  const sd = whole.se * Math.sqrt(whole.n);
  assert.equal(Math.round(((DETECTABLE_SE * sd) / Math.abs(whole.mean)) ** 2), 1188);
  const erf = (x) => {
    const t = 1 / (1 + 0.3275911 * Math.abs(x));
    const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return x >= 0 ? y : -y;
  };
  const below = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
  const z = Math.abs(whole.ratio);
  assert.equal((1 - below(2 - z) + below(-2 - z)).toFixed(2), '0.41');

  // The change as a share of the lead before, by the means, and two of its standard errors either side (the delta
  // method on the per-seed pairs). No rule was set for a share.
  const lead = less(old.central.custody, old.decentralized.custody);
  const change = less(remains, less(old.decentralized.custody, old.central.custody));
  const [l, c] = [stat(lead), stat(change)];
  const share = c.mean / l.mean;
  const n = lead.length;
  const variance = (xs, m) => xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1);
  const covariance = lead.reduce((a, x, i) => a + (x - l.mean) * (change[i] - c.mean), 0) / (n - 1);
  const shareSe = Math.sqrt((variance(change, c.mean) + share ** 2 * variance(lead, l.mean) - 2 * share * covariance) / n) / l.mean;
  assert.deepEqual([share.toFixed(2), (share - 2 * shareSe).toFixed(2), (share + 2 * shareSe).toFixed(2)], ['0.78', '0.54', '1.01']);

  // The two halves of the cell, as description: the lead before, its change and what remains.
  const half = (from, to) => {
    const part = (arm, code) => file.cell.by_seed[code][arm].custody.slice(from, to);
    const before = less(part('decentralized', 'old'), part('central', 'old'));
    const after = less(part('decentralized', 'new'), part('central', 'new'));
    return [pm(stat(before)), pm(stat(less(after, before))), pm(stat(after))];
  };
  assert.deepEqual(half(0, 240), ['-0.00249 ± 0.00050', '0.00198 ± 0.00066', '-0.00051 ± 0.00051']);
  assert.deepEqual(half(240, 480), ['-0.00342 ± 0.00063', '0.00263 ± 0.00061', '-0.00080 ± 0.00052']);

  // The station lost to 30 of the 50 drones, the claim: each arm's mean, any one seed left out, and its halves. And
  // the halves of the station lost to 45, which carries no claim.
  const setting = (key) => file.settings.find((s) => s.key === key).by_seed;
  const lost = setting('how_many_lose_the_station-30');
  const gap = less(lost.decentralized.custody, lost.central.custody);
  assert.deepEqual([stat(lost.decentralized.custody).mean.toFixed(5), stat(lost.central.custody).mean.toFixed(5)], ['0.72073', '0.72582']);
  const eachLost = leftOut(gap);
  assert.deepEqual([Math.min(...eachLost).toFixed(2), Math.max(...eachLost).toFixed(2)], ['3.16', '3.58']);
  assert.deepEqual([pm(stat(gap.slice(0, 120))), pm(stat(gap.slice(120)))], ['-0.00293 ± 0.00231', '-0.00725 ± 0.00201']);
  const wider = less(setting('how_many_lose_the_station-45').decentralized.custody, setting('how_many_lose_the_station-45').central.custody);
  assert.deepEqual([pm(stat(wider.slice(0, 120))), pm(stat(wider.slice(120)))], ['-0.00929 ± 0.00450', '-0.00559 ± 0.00450']);

  // The counts of signs over the fourteen settings, which are description: custody below zero in thirteen, what the
  // team itself watches above zero in all fourteen and beyond two standard errors in none. And what the settings
  // could have shown, from the least to the most.
  const custody = file.settings.map((s) => stat(less(s.by_seed.decentralized.custody, s.by_seed.central.custody)));
  const watched = file.settings.map((s) => stat(less(s.by_seed.decentralized.watched, s.by_seed.central.watched)));
  assert.deepEqual([custody.length, custody.filter((s) => s.mean < 0).length, watched.filter((s) => s.mean > 0).length, watched.filter((s) => Math.abs(s.ratio) > 2).length], [14, 13, 14, 0]);
  const could = custody.map((s) => DETECTABLE_SE * s.se);
  assert.deepEqual([Math.min(...could).toFixed(5), Math.max(...could).toFixed(5)], ['0.00094', '0.00890']);
  // The runs, counted from the arrays and not from the file's own counts: 8,160 on seeds no file had named (the cell on
  // both codes, and the thirteen settings beside the baseline, whose runs are the cell's first 240), and 600 on the
  // review's, kept apart.
  const runsIn = (bySeed) => Object.values(bySeed).reduce((a, arm) => a + arm.custody.length, 0);
  const cellRuns = runsIn(old) + runsIn(now);
  const settingRuns = file.settings.filter((s) => s.key !== 'ideal_baseline').reduce((a, s) => a + runsIn(s.by_seed), 0);
  const seen = file.seen.cell.by_seed;
  const seenRuns = runsIn(seen.old) + runsIn(seen.new) + runsIn(file.seen.station_lost_to_30.by_seed);
  assert.deepEqual([cellRuns, settingRuns, cellRuns + settingRuns, seenRuns, cellRuns + settingRuns + seenRuns], [1920, 6240, 8160, 600, 8760]);
  assert.deepEqual([file.about.runs.cell, file.about.runs.settings, file.about.runs.seen, file.about.runs.total], [cellRuns, settingRuns, seenRuns, 8760]);

  // The review's seeds, which enter no figure above: the central arm's own change there, and what the team itself
  // watches with the station lost to 30 over the review's sixty seeds and the study's sixty together, which is the
  // figure the design note's correction of 2026-11-28 gives.
  assert.equal(pm(stat(less(seen.new.central.custody, seen.old.central.custody))), '0.00069 ± 0.00058');
  const study = JSON.parse(readFileSync(join(root, 'docs/perf/why-decentralized/sweep.json'), 'utf8'));
  const studied = study.families.find((f) => f.key === 'how_many_lose_the_station').points.find((p) => p.step === 30).by_seed.watched;
  const reviewed = file.seen.station_lost_to_30.by_seed;
  const together = stat([...less(studied.decentralized, studied.central), ...less(reviewed.decentralized.watched, reviewed.central.watched)]);
  assert.deepEqual([together.n, `${together.mean.toFixed(4)} ± ${together.se.toFixed(4)}`], [120, '0.0002 ± 0.0015']);
});
