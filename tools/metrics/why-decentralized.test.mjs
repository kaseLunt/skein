// Tests for the sweep's pure parts (tools/metrics/why-decentralized-lib.mjs), on Node's built-in runner:
//   node --test tools/metrics/why-decentralized.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ARMS, ARM_NAMES, BAND_SE, BASELINE, CONTRASTS, CONTROLLER_ARMS, DESCRIBED, DETECTABLE_SE, FAMILIES, MEASURES, QUESTIONS, SEEDS,
  armRuns, axis, baselineReading, chart, chartFiles, checkedStep, claimRestsOn, compactJson, contrastReading, derivedMismatches,
  differences, limiter, lossReading, measure, openingReading, readings, returnChart, runArgs, runFigures, stepFigures,
  stepMoves, stepScenario, stepWindow, sweepFigures, undecided, watchedAtOpening, watchedChart,
} from './why-decentralized-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const [CUT, JAM, MANY] = FAMILIES;
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-12, `${x} against ${y}`);

test('the arms, the contrasts and the families are the note\'s and its addenda\'s', () => {
  assert.deepEqual(ARM_NAMES, ['decentralized', 'central', 'each_for_itself', 'controller_alone']);
  assert.deepEqual(ARM_NAMES.map((arm) => ARMS[arm].flags.join(' ')), [
    '',
    '--allocation central',
    '--allocation central --fallback solo',
    '--allocation central --fallback none',
  ]);
  assert.deepEqual(ARM_NAMES.map((arm) => ARMS[arm].run), [undefined, 'allocation central', 'allocation central, fallback solo', 'allocation central, fallback none']);
  // A question a contrast, in the addendum's order; and after them the one that is description alone.
  assert.deepEqual(CONTRASTS, {
    decentralized_minus_central: ['decentralized', 'central'],
    each_for_itself_minus_controller_alone: ['each_for_itself', 'controller_alone'],
    central_minus_each_for_itself: ['central', 'each_for_itself'],
    central_minus_controller_alone: ['central', 'controller_alone'],
  });
  assert.deepEqual(QUESTIONS.map((q) => q.contrast), Object.keys(CONTRASTS).slice(0, 3));
  assert.deepEqual(DESCRIBED, ['central_minus_controller_alone']);
  assert.deepEqual([DETECTABLE_SE, BAND_SE], [2.8, 2]);
  assert.deepEqual(CONTROLLER_ARMS, ['central', 'each_for_itself', 'controller_alone']);
  // In a sentence an arm's name has no comma of its own: "central minus each for itself".
  assert.deepEqual(ARM_NAMES.map((arm) => ARMS[arm].name), ['decentralized', 'central', 'each for itself', 'controller alone']);
  assert.deepEqual(FAMILIES.map((f) => [f.family, f.unit, f.run_s, f.from_s, f.steps]), [
    ['Cut Off', 's', 720, 300, [0, 60, 120, 240, 360]],
    ['Valley Watch (contested)', 's', 1200, 300, [0, 150, 300, 600, 900]],
    ['How many lose the station', 'drones', 720, 300, [0, 15, 30, 45, 50]],
  ]);
  assert.equal(SEEDS, 60);
  for (const f of [CUT, JAM]) {
    const committed = read(f.scenario);
    // The step the committed scenario is written for is the committed scenario, value for value.
    assert.deepEqual(stepScenario(f, committed, f.written), committed);
    assert.deepEqual(stepMoves(f, f.written), []);
  }
});

test('a step of a duration family changes the window and nothing else', () => {
  const cut = read(CUT.scenario);
  assert.deepEqual(differences(cut, stepScenario(CUT, cut, 240)), ['link_cuts[0].to_s']);
  assert.deepEqual(stepMoves(CUT, 240), ['link_cuts[0].to_s']);
  assert.equal(stepScenario(CUT, cut, 240).link_cuts[0].to_s, 540);
  assert.deepEqual(stepScenario(CUT, cut, 360).link_cuts[0], { ...cut.link_cuts[0], from_s: 300, to_s: 660 });
  // No disruption: a cut cannot be empty, so there is none.
  assert.deepEqual(differences(cut, stepScenario(CUT, cut, 0)), ['link_cuts']);
  assert.deepEqual(stepScenario(CUT, cut, 0).link_cuts, []);
  assert.deepEqual([stepMoves(CUT, 0), stepWindow(CUT, 0), stepWindow(CUT, 240)], [['link_cuts'], null, [300, 540]]);
  const jam = read(JAM.scenario);
  // The source's window: its end, or with no disruption an empty list of windows.
  for (const [d, on, moved] of [[0, [], 'jammers[0].on'], [150, [[300, 450]], 'jammers[0].on[0][1]'], [900, [[300, 1200]], 'jammers[0].on[0][1]']]) {
    const step = stepScenario(JAM, jam, d);
    assert.deepEqual(differences(jam, step), [moved]);
    assert.deepEqual(stepMoves(JAM, d), [moved]);
    assert.deepEqual(step.jammers[0].on, on);
    assert.deepEqual(step.jammers[0].site, jam.jammers[0].site);
  }
  // The paths are relative to the file: written elsewhere, they are re-based, and still nothing else moves.
  const moved = stepScenario(JAM, jam, 300, '../../scenarios/');
  assert.deepEqual(differences(jam, moved), ['jammers[0].on[0][1]', 'roads', 'terrain']);
  assert.equal(moved.terrain, `../../scenarios/${jam.terrain}`);
  assert.deepEqual(jam, read(JAM.scenario));
});

test('a step of the cut-size family is Cut Off with a 240 s cut of the k highest drones, or of the station alone', () => {
  const cut = read(MANY.scenario);
  assert.equal(MANY.scenario, CUT.scenario);
  // Every cut is from 300 s for 240 s.
  for (const k of [15, 30, 45, 50]) assert.deepEqual(stepWindow(MANY, k), [300, 540]);
  assert.equal(stepWindow(MANY, 0), null);
  // 15 drones: the scenario's own list, and the very scenario Cut Off's family runs at 240 s.
  assert.deepEqual(stepScenario(MANY, cut, 15), stepScenario(CUT, cut, 240));
  assert.deepEqual(stepMoves(MANY, 15), ['link_cuts[0].to_s']);
  // 30 and 45: the highest ids, so each list holds the one before it.
  const nodes = (k) => stepScenario(MANY, cut, k).link_cuts[0].nodes;
  assert.deepEqual(nodes(15), cut.link_cuts[0].nodes);
  assert.deepEqual([nodes(30).length, nodes(30)[0], nodes(30)[29]], [30, 21, 50]);
  assert.deepEqual([nodes(45).length, nodes(45)[0], nodes(45)[44]], [45, 6, 50]);
  assert.ok(nodes(15).every((n) => nodes(30).includes(n)) && nodes(30).every((n) => nodes(45).includes(n)));
  // The whole fleet: the station alone on its side. A cut takes down the links with exactly one end among its nodes,
  // so naming the station is every drone lost to it and none to another; naming all 50 drones would be the same cut.
  assert.deepEqual(stepScenario(MANY, cut, 50).link_cuts, [{ nodes: [0], from_s: 300, to_s: 540 }]);
  for (const k of [30, 45, 50]) {
    assert.deepEqual(differences(cut, stepScenario(MANY, cut, k)), ['link_cuts[0].nodes', 'link_cuts[0].to_s']);
    assert.deepEqual(stepMoves(MANY, k), ['link_cuts[0].nodes', 'link_cuts[0].to_s']);
  }
  // No drone cut is no cut: the scenario Cut Off's family runs with no disruption.
  assert.deepEqual(stepScenario(MANY, cut, 0), stepScenario(CUT, cut, 0));
  assert.deepEqual(stepMoves(MANY, 0), ['link_cuts']);
  assert.deepEqual(cut, read(CUT.scenario));
});

test('a step is refused off the table, and on a scenario that is not the note\'s', () => {
  const cut = read(CUT.scenario);
  assert.throws(() => stepScenario(CUT, cut, 90), /no step of 90 s/);
  assert.throws(() => stepScenario(MANY, cut, 20), /no step of 20 drones/);
  const other = { ...cut, link_cuts: [{ ...cut.link_cuts[0], to_s: 400 }] };
  assert.throws(() => stepScenario(CUT, other, 60), /its window is 300 to 400 s/);
  assert.throws(() => stepScenario(CUT, { ...cut, link_cuts: [] }, 60), /0 link cuts, not one/);
  assert.throws(() => stepScenario(JAM, { ...cut, jammers: [] }, 150), /not one source with one window/);
  assert.throws(() => stepScenario(MANY, { ...cut, fleet: { ...cut.fleet, count: 40 } }, 30), /40 drones, not 50/);
});

test('a step written for a file elsewhere is checked against the committed scenario: only its window moves', () => {
  assert.equal(BASELINE, 'scenarios/valley-watch.json');
  const cut = read(CUT.scenario);
  // As `stepScenario` makes it, with the two paths re-based.
  for (const [f, step] of [[CUT, 0], [CUT, 240], [MANY, 30], [MANY, 50]]) assert.deepEqual(checkedStep(f, cut, step, '../../scenarios/'), stepScenario(f, cut, step, '../../scenarios/'));
  const jam = read(JAM.scenario);
  assert.deepEqual(checkedStep(JAM, jam, 600, ''), jam);
  assert.equal(checkedStep(JAM, jam, 150, '../x/').terrain, `../x/${jam.terrain}`);
  // A step that moves anything else is refused. Were the committed cut of three other drones, the step of 15 would
  // move the list of drones with the window's end, where the study has it move the end alone.
  const other = { ...cut, link_cuts: [{ ...cut.link_cuts[0], nodes: [1, 2, 3] }] };
  assert.throws(() => checkedStep(MANY, other, 15, ''), /How many lose the station at 15: the step moves link_cuts\[0\]\.nodes,link_cuts\[0\]\.to_s/);
  assert.throws(() => checkedStep(CUT, cut, 90, ''), /no step of 90 s/);
  assert.deepEqual(cut, read(CUT.scenario));
});

test('differences names leaves, and a whole value where shapes differ', () => {
  assert.deepEqual(differences({ a: 1, b: [1, 2] }, { a: 1, b: [1, 2] }), []);
  assert.deepEqual(differences({ a: 1, b: [1, { c: 2 }] }, { a: 2, b: [1, { c: 3 }] }), ['a', 'b[1].c']);
  assert.deepEqual(differences({ a: [1] }, { a: [1, 2] }), ['a']);
  assert.deepEqual(differences({ a: 1 }, { a: 1, b: 2 }), ['']);
});

/// A run of 120 s by 5 drones: custody, the team's watch and the share with no live order, each over the run and per
/// 10 s.
const flat = (x, n = 12) => Array.from({ length: n }, () => x);
const run = (seed, { custody = 0.5, series = flat(custody), watched = custody, watchedSeries = flat(watched), without = 0, withoutSeries = flat(without), bytes = 6000, station = 0 } = {}) => ({
  seed,
  ticks: 1200,
  drones: 5,
  final_digest: `d${seed}`,
  evaluation: { custody_fraction: custody, custody_by_10s: series },
  team_watch: { watched_fraction: watched, watched_by_10s: watchedSeries, without_order_fraction: without, without_order_by_10s: withoutSeries },
  metrics: { bytes_sent: bytes, bytes_by_node: [station, 1, 1, 1, 1, 1] },
});

test('a run\'s figures are custody, the team\'s watch, the share with no order, and bytes over the fleet and the run', () => {
  // 1,200 ticks are 120 s; 5 drones.
  const r = runFigures(run(3, { custody: 0.75, watched: 0.9, without: 0.25, bytes: 6000, station: 2400 }));
  assert.deepEqual(
    [r.seed, r.custody, r.watched, r.without_order, r.bytes_per_drone_second, r.station_bytes_per_second, r.final_digest],
    [3, 0.75, 0.9, 0.25, 10, 20, 'd3'],
  );
  assert.deepEqual([r.custody_by_10s, r.watched_by_10s, r.without_order_by_10s], [flat(0.75), flat(0.9), flat(0.25)]);
  // A run not asked for the team's watch is refused: every measure needs it.
  const bare = run(3);
  delete bare.team_watch;
  assert.throws(() => runFigures(bare), /without --team-watch true/);
});

test('the gate lets a set number of tasks run at once, in order, and gives each its result or its error', async () => {
  const limit = limiter(2);
  let [now, most] = [0, 0];
  const started = [];
  const task = (value, ms) => () => new Promise((done, bad) => {
    started.push(value);
    now += 1;
    most = Math.max(most, now);
    setTimeout(() => {
      now -= 1;
      if (value === 2) bad(new Error('no'));
      else done(value);
    }, ms);
  });
  const results = await Promise.allSettled([limit(task(1, 30)), limit(task(2, 5)), limit(task(3, 5)), limit(task(4, 1)), limit(task(5, 1))]);
  // A task that fails gives its place up like any other, and its error is its own.
  assert.deepEqual(results.map((r) => (r.status === 'fulfilled' ? r.value : r.reason.message)), [1, 'no', 3, 4, 5]);
  assert.deepEqual([most, now, started], [2, 0, [1, 2, 3, 4, 5]]);
  // One at a time is one after another.
  const one = limiter(1);
  most = 0;
  assert.deepEqual(await Promise.all([one(task(6, 5)), one(task(7, 1))]), [6, 7]);
  assert.equal(most, 1);
});

test('a run\'s arguments name its scenario, seed and arm, and every arm of a scenario is run once on each seed', async () => {
  assert.deepEqual(runArgs('x.json', 'decentralized', 1), ['run', '--scenario', 'x.json', '--seed', '1', '--team-watch', 'true']);
  assert.deepEqual(runArgs('x.json', 'each_for_itself', 7), ['run', '--scenario', 'x.json', '--seed', '7', '--team-watch', 'true', '--allocation', 'central', '--fallback', 'solo']);
  const calls = [];
  const fake = async (path, arm, seed) => {
    calls.push([path, arm, seed]);
    return { ...run(seed, { custody: 0.5 + 0.125 * ARM_NAMES.indexOf(arm) }), arm: ARMS[arm].run };
  };
  const made = new Map();
  const runs = await armRuns(fake, made, 'a.json', 'text a', 3);
  // Each arm's runs in seed order, as `runFigures` reads them.
  assert.deepEqual(Object.keys(runs), ARM_NAMES);
  assert.deepEqual(runs.central.map((r) => [r.seed, r.custody, r.final_digest]), [[1, 0.625, 'd1'], [2, 0.625, 'd2'], [3, 0.625, 'd3']]);
  assert.deepEqual(runs.controller_alone[2], runFigures(run(3, { custody: 0.875 })));
  assert.equal(calls.length, 12);
  assert.deepEqual(calls.filter(([, arm]) => arm === 'each_for_itself'), [['a.json', 'each_for_itself', 1], ['a.json', 'each_for_itself', 2], ['a.json', 'each_for_itself', 3]]);
  // The same text at another path is the same runs, and none is made again; a seed more, or another text, is new runs.
  assert.deepEqual(await armRuns(fake, made, 'b.json', 'text a', 3), runs);
  assert.equal(calls.length, 12);
  await armRuns(fake, made, 'b.json', 'text a', 4);
  assert.deepEqual(calls.slice(12), ARM_NAMES.map((name) => ['b.json', name, 4]));
  await armRuns(fake, made, 'c.json', 'text c', 2);
  assert.equal(calls.length, 24);
  // A summary of another arm or seed than was asked for is refused.
  await assert.rejects(armRuns(async (path, name, seed) => ({ ...run(seed), arm: 'allocation central' }), new Map(), 'a.json', 't', 2), /a\.json: the decentralized run of seed 1 is named allocation central, seed 1/);
  await assert.rejects(armRuns(async (path, name, seed) => ({ ...run(seed + 1), arm: ARMS[name].run }), new Map(), 'a.json', 't', 2), /the decentralized run of seed 1 is named undefined, seed 2/);
});

test('each measure reads a run over its own seconds, and a step has only the measures its window allows', () => {
  const r = runFigures(run(1, { custody: 0.5, series: [1, 1, 0.25, 0.125, ...flat(0.5, 8)], watched: 0.75, watchedSeries: [1, 1, 0.5, 0.25, ...flat(0.625, 8)] }));
  const read = readings([20, 40], 120);
  assert.deepEqual(Object.keys(read), MEASURES.map(([key]) => key));
  // Over the run a run's own share; inside (20, 40] s bins 2 and 3; after it, (40, 120] s, bins 4 to 11.
  assert.deepEqual(Object.values(read).map((x) => x.span), [null, [20, 40], [40, 120], null, [20, 40], [40, 120]]);
  assert.deepEqual(Object.values(read).map((x) => x.value(r)), [0.5, 0.1875, 0.5, 0.75, 0.375, 0.625]);
  // With no window, only the measures over the run; with one that ends with the run, nothing after it.
  assert.deepEqual(Object.entries(readings(null, 120)).filter(([, x]) => x).map(([key]) => key), ['over_the_run', 'watched_over_the_run']);
  assert.deepEqual(Object.entries(readings([20, 120], 120)).filter(([, x]) => !x).map(([key]) => key), ['after_the_window', 'watched_after_the_window']);
});

/// Four arms of two seeds, each arm's runs from (custody, series) pairs.
const arm = (...runs) => runs.map((r, i) => runFigures(run(i + 1, r)));
const four = () => ({
  decentralized: arm({ custody: 0.8 }, { custody: 0.6 }),
  central: arm({ custody: 0.7 }, { custody: 0.7 }),
  each_for_itself: arm({ custody: 0.6 }, { custody: 0.7 }),
  // The controller alone: custody falls inside the window (20, 40] s and comes back slowly after it; the team's watch
  // falls less; half its drone-time inside the window has no live order.
  controller_alone: arm(
    {
      custody: 0.5,
      series: [1, 1, 0.2, 0.2, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1],
      watched: 0.6,
      watchedSeries: [1, 1, 0.5, 0.3, ...flat(1, 8)],
      without: 0.1,
      withoutSeries: [0, 0, 0.5, 0.5, ...flat(0, 8)],
    },
    { custody: 0.7 },
  ),
});

test('a measure is each arm\'s mean and the contrasts, paired by seed', () => {
  const m = measure(four(), (r) => r.custody);
  assert.deepEqual(Object.keys(m.share), ARM_NAMES);
  [0.7, 0.7, 0.65, 0.6].forEach((x, i) => near(m.share[ARM_NAMES[i]], x));
  assert.deepEqual(Object.keys(m.contrasts), Object.keys(CONTRASTS));
  // Decentralized minus central: +0.1 and −0.1.
  const first = m.contrasts.decentralized_minus_central;
  near(first.mean, 0);
  near(first.standard_error, 0.1);
  assert.equal(first.within_two_standard_errors, true);
  // Each for itself minus the controller alone: +0.1 and 0.
  const second = m.contrasts.each_for_itself_minus_controller_alone;
  near(second.mean, 0.05);
  near(second.standard_error, 0.05);
  assert.deepEqual([second.seeds_lower, second.seeds_equal, second.seeds_higher], [0, 1, 1]);
  // Central minus each for itself: +0.1 and 0.
  near(m.contrasts.central_minus_each_for_itself.mean, 0.05);
  // Central minus the controller alone, +0.2 and 0: description, with the smallest difference the cell could have
  // shown, 2.8 of its standard errors. No question's contrast carries one.
  const fourth = m.contrasts.central_minus_controller_alone;
  near(fourth.mean, 0.1);
  near(fourth.standard_error, 0.1);
  near(fourth.smallest_difference_it_could_show, 0.28);
  for (const q of QUESTIONS) assert.ok(!('smallest_difference_it_could_show' in m.contrasts[q.contrast]), q.contrast);
  assert.equal(m.against_undisturbed, null);
});

test('against the undisturbed step, a measure gives each arm\'s loss and how each contrast moved, paired by seed', () => {
  // The same seeds with no disruption: every arm 0.9 on seed 1 and 0.8 on seed 2.
  const calm = Object.fromEntries(ARM_NAMES.map((name) => [name, arm({ custody: 0.9 }, { custody: 0.8 })]));
  const m = measure(four(), (r) => r.custody, calm);
  const { loss, contrasts } = m.against_undisturbed;
  // Decentralized: 0.8 − 0.9 and 0.6 − 0.8. The controller alone: 0.5 − 0.9 and 0.7 − 0.8.
  near(loss.decentralized.mean, -0.15);
  near(loss.decentralized.standard_error, 0.05);
  near(loss.controller_alone.mean, -0.25);
  near(loss.central.mean, -0.15);
  // The arms were level with no disruption, so each contrast moved by what it is here.
  for (const name of Object.keys(CONTRASTS)) {
    near(contrasts[name].mean, m.contrasts[name].mean);
    near(contrasts[name].standard_error, m.contrasts[name].standard_error);
  }
  // Where the arms already differed, the move is the difference of the differences: the central arm 0.1 higher than
  // every other with no disruption, on both seeds.
  const apart = { ...calm, central: arm({ custody: 1.0 }, { custody: 0.9 }) };
  const moved = measure(four(), (r) => r.custody, apart).against_undisturbed.contrasts;
  near(moved.decentralized_minus_central.mean, 0 - -0.1);
  near(moved.central_minus_each_for_itself.mean, 0.05 - 0.1);
  near(moved.each_for_itself_minus_controller_alone.mean, 0.05);
  // The reading of the undisturbed runs may be its own: here, twice their custody.
  near(measure(four(), (r) => r.custody, calm, (r) => 2 * r.custody).against_undisturbed.loss.decentralized.mean, 0.7 - 1.7);
});

test('a step has every arm by every measure: over the run, inside the window, after it to the run\'s end, and watched', () => {
  const s = stepFigures(four(), [20, 40], 120);
  assert.deepEqual(s.seeds, [1, 2]);
  assert.deepEqual(Object.keys(s.measures), MEASURES.map(([key]) => key));
  assert.equal(MEASURES[0][0], 'over_the_run');
  near(s.measures.over_the_run.share.controller_alone, 0.6);
  // Inside (20, 40] s: bins 2 and 3. The controller alone: 0.2 and 0.7 over the two seeds.
  assert.deepEqual(s.measures.inside_the_window.window_s, [20, 40]);
  near(s.measures.inside_the_window.share.controller_alone, 0.45);
  near(s.measures.inside_the_window.contrasts.each_for_itself_minus_controller_alone.mean, ((0.6 - 0.2) + 0) / 2);
  // From the window's end to the end of the run, (40, 120] s: bins 4 to 11.
  assert.deepEqual(s.measures.after_the_window.window_s, [40, 120]);
  near(s.measures.after_the_window.share.controller_alone, ((0.4 + 0.5 + 0.6 + 0.7 + 0.8 + 0.9 + 1 + 1) / 8 + 0.7) / 2);
  // Watched by the team: its own share over the run, and its own series inside the window and after it.
  near(s.measures.watched_over_the_run.share.controller_alone, (0.6 + 0.7) / 2);
  near(s.measures.watched_inside_the_window.share.controller_alone, (0.4 + 0.7) / 2);
  near(s.measures.watched_after_the_window.share.controller_alone, (1 + 0.7) / 2);
  // The share of drone-time with no live order, over the run and inside the window.
  near(s.without_live_order.over_the_run.controller_alone, 0.05);
  near(s.without_live_order.inside_the_window.controller_alone, 0.25);
  near(s.without_live_order.over_the_run.decentralized, 0);
  // What the team watches in the 10 s before the window opens, bin 1: the controller alone 1 and 0.7.
  near(s.watched_before_the_window.controller_alone, 0.85);
  near(s.watched_before_the_window.decentralized, 0.7);
  assert.throws(() => stepFigures(four(), [25, 40], 120), /opens at 25 s has no whole 10 s before it/);
  assert.throws(() => stepFigures(four(), [0, 40], 120), /opens at 0 s has no whole 10 s before it/);
  // The seeds on which the three arms with a controller end on one digest: both here; one, where an arm's differs.
  assert.equal(s.seeds_where_the_controller_arms_are_one_run, 2);
  for (const name of CONTROLLER_ARMS) {
    const apart = four();
    apart[name][1].final_digest = 'another';
    assert.equal(stepFigures(apart, [20, 40], 120).seeds_where_the_controller_arms_are_one_run, 1, name);
  }
  const elsewhere = four();
  elsewhere.decentralized[1].final_digest = 'another';
  assert.equal(stepFigures(elsewhere, [20, 40], 120).seeds_where_the_controller_arms_are_one_run, 2);
  // Each arm's mean per 10 s, and each run's custody and watch over the run.
  assert.equal(s.by_10s.custody.controller_alone.length, 12);
  near(s.by_10s.custody.controller_alone[2], (0.2 + 0.7) / 2);
  near(s.by_10s.watched.controller_alone[3], (0.3 + 0.7) / 2);
  assert.deepEqual(Object.keys(s.by_10s), ['custody', 'watched']);
  assert.deepEqual(s.by_seed.custody.controller_alone, [0.5, 0.7]);
  assert.deepEqual(s.by_seed.watched.decentralized, [0.8, 0.6]);
  near(s.bytes_per_drone_second.central, 10);
  // No measure of this step is set against an undisturbed one unless it is given.
  assert.ok(Object.values(s.measures).every((m) => m.against_undisturbed === null));
});

test('a step with no disruption has no window, and a window that ends with the run has nothing after it', () => {
  const none = stepFigures(four(), null, 120);
  for (const [key, , , which] of MEASURES) assert.equal(none.measures[key] === null, which !== 'run', key);
  assert.equal(none.without_live_order.inside_the_window, null);
  assert.equal(none.watched_before_the_window, null);
  const late = stepFigures(four(), [20, 120], 120);
  assert.deepEqual([late.measures.after_the_window, late.measures.watched_after_the_window], [null, null]);
  assert.deepEqual(late.measures.inside_the_window.window_s, [20, 120]);
  // Unpaired arms are refused, and an undisturbed step of other seeds.
  const short = four();
  short.controller_alone.pop();
  assert.throws(() => stepFigures(short, null, 120), /not the same seeds, from 1/);
  const calm = four();
  calm.central.pop();
  assert.throws(() => stepFigures(four(), [20, 40], 120, calm), /undisturbed step is not the same seeds/);
});

test('set against the undisturbed step, each measure is read over the same seconds of it', () => {
  // With no disruption every arm holds 0.9 over the run on both seeds. It is not calm throughout: on seed 1 it holds
  // 0.5 inside what is the window at the other steps, (20, 40] s, and 1 after it, so a reading of the undisturbed step
  // over the whole run is not its reading over the same seconds.
  const uneven = { custody: 0.9, series: [0.9, 0.9, 0.5, 0.5, ...flat(1, 8)], watched: 0.9, watchedSeries: [0.9, 0.9, 0.6, 0.6, ...flat(1, 8)] };
  const calm = Object.fromEntries(ARM_NAMES.map((name) => [name, arm(uneven, { custody: 0.9 })]));
  const s = stepFigures(four(), [20, 40], 120, calm);
  // Over the run the controller alone lost 0.4 and 0.2.
  near(s.measures.over_the_run.against_undisturbed.loss.controller_alone.mean, -0.3);
  // Inside the window it holds 0.2 and 0.7, against 0.5 and 0.9 there with no disruption.
  near(s.measures.inside_the_window.against_undisturbed.loss.controller_alone.mean, ((0.2 - 0.5) + (0.7 - 0.9)) / 2);
  // After it, 0.7375 and 0.7 against 1 and 0.9.
  near(s.measures.after_the_window.against_undisturbed.loss.controller_alone.mean, ((0.7375 - 1) + (0.7 - 0.9)) / 2);
  // Each for itself holds 0.6 and 0.7 throughout: inside the window it is 0.4 above the controller alone on seed 1
  // and level on seed 2, where with no disruption the two are level on both.
  near(s.measures.inside_the_window.against_undisturbed.contrasts.each_for_itself_minus_controller_alone.mean, 0.2);
  // The team's watch likewise, by its own series: 0.4 and 0.7 inside the window against 0.6 and 0.9.
  near(s.measures.watched_inside_the_window.against_undisturbed.loss.controller_alone.mean, ((0.4 - 0.6) + (0.7 - 0.9)) / 2);
});

test('a claim rests on the first question\'s contrast at every step, and on the other two where drones are cut off', () => {
  for (const f of FAMILIES) {
    for (const step of f.steps) {
      assert.equal(claimRestsOn(f, step, 'decentralized_minus_central'), true);
      for (const c of ['each_for_itself_minus_controller_alone', 'central_minus_each_for_itself']) {
        assert.equal(claimRestsOn(f, step, c), f === MANY && step > 0, `${f.family} ${step} ${c}`);
      }
      // No claim rests on the contrast that is description, at any step.
      assert.equal(claimRestsOn(f, step, 'central_minus_controller_alone'), false, `${f.family} ${step}`);
    }
  }
});

test('the readings are written with each array of numbers on a line, and read back the same', () => {
  const value = { a: [1, 0.1, -2.5e-7], b: { c: [[1, 2], [3]], d: ['x', 'y'], e: [], f: [1, 'x'] }, g: 'a [1, 2] in text' };
  const text = compactJson(value);
  assert.deepEqual(JSON.parse(text), value);
  assert.ok(text.includes('"a": [1, 0.1, -2.5e-7],\n'));
  assert.ok(text.includes('      [1, 2],\n      [3]\n'));
  assert.ok(text.includes('"g": "a [1, 2] in text"') && text.endsWith('}\n'));
  // A number is written as JSON writes it, so it reads back bit for bit.
  const exact = [0.1 + 0.2, 1 / 3, 0.7274305555555555];
  assert.deepEqual(JSON.parse(compactJson({ exact })).exact, exact);
});

test('within two standard errors is undecided, the edge included', () => {
  assert.equal(undecided({ mean: 0.02, standard_error: 0.01 }), true);
  assert.equal(undecided({ mean: -0.02, standard_error: 0.01 }), true);
  assert.equal(undecided({ mean: 0.021, standard_error: 0.01 }), false);
  assert.equal(undecided({ mean: -0.021, standard_error: 0.01 }), false);
});

/// One measure of a point from the four arms' shares, every contrast at standard error `se`; with `calm`, the arms'
/// shares at the undisturbed step. `claims` says which contrasts a claim rests on here.
const reading = (shares, se, calm = null, claims = null) => {
  const share = Object.fromEntries(ARM_NAMES.map((name, i) => [name, shares[i]]));
  const delta = (mean) => ({ mean, standard_error: se, within_two_standard_errors: undecided({ mean, standard_error: se }) });
  const at = (s) => Object.fromEntries(Object.entries(CONTRASTS).map(([name, [a, b]]) => [name, s[ARM_NAMES.indexOf(a)] - s[ARM_NAMES.indexOf(b)]]));
  const here = at(shares);
  const cell = (name) => ({
    ...delta(here[name]),
    ...(DESCRIBED.includes(name) ? { smallest_difference_it_could_show: DETECTABLE_SE * se } : {}),
    ...(claims ? { claim_rests_on_this: claims(name) } : {}),
  });
  return {
    share,
    contrasts: Object.fromEntries(Object.keys(CONTRASTS).map((name) => [name, cell(name)])),
    against_undisturbed: calm && {
      loss: Object.fromEntries(ARM_NAMES.map((name, i) => [name, delta(shares[i] - calm[i])])),
      contrasts: Object.fromEntries(Object.keys(CONTRASTS).map((name) => [name, delta(here[name] - at(calm)[name])])),
    },
  };
};

/// A family of the kind of `f` from rows of (step, the four arms' custody over the run), each contrast at standard
/// error 0.01. Every other measure of a step is 0.03 lower than the one before it in `MEASURES`, so that a drawing of
/// one is not a drawing of another; the measures that need a window are absent at step 0. The claim cells are marked
/// by the primary measure, as in the readings; when a window opens the team watches 0.700 to 0.736 of the vehicles.
const family = (f, rows) => {
  const calm = rows[0].slice(1);
  const points = rows.map(([step, ...shares]) => ({
    step,
    window_s: stepWindow(f, step),
    seeds: [1, 60],
    measures: Object.fromEntries(MEASURES.map(([key, , , which], i) => [
      key,
      which !== 'run' && step === 0
        ? null
        : reading(shares.map((x) => x - 0.03 * i), 0.01, step === 0 ? null : calm.map((x) => x - 0.03 * i), i === 0 ? (name) => claimRestsOn(f, step, name) : null),
    ])),
    watched_before_the_window: step === 0 ? null : Object.fromEntries(ARM_NAMES.map((name, i) => [name, 0.7 + 0.012 * i])),
    by_10s: { custody: Object.fromEntries(ARM_NAMES.map((name, i) => [name, flat(shares[i], f.run_s / 10)])) },
  }));
  return { family: f.family, key: f.key, unit: f.unit, run_s: f.run_s, from_s: f.from_s, cut_s: f.cut_s ?? null, fleet: f.fleet ?? null, points };
};
const CUT_ROWS = [[0, 0.8, 0.84, 0.83, 0.82], [60, 0.8, 0.83, 0.82, 0.79], [240, 0.78, 0.795, 0.79, 0.7], [360, 0.77, 0.765, 0.76, 0.6]];
const MANY_ROWS = [[0, 0.8, 0.84, 0.83, 0.82], [15, 0.78, 0.795, 0.79, 0.7], [30, 0.6, 0.63, 0.6, 0.5], [50, 0.5, 0.5, 0.45, 0.3]];

test('a contrast\'s reading gives each step\'s difference, how it moved, and the count either way', () => {
  const f = family(CUT, CUT_ROWS);
  const first = contrastReading(f, 'decentralized_minus_central');
  assert.match(first, /^Cut Off, decentralized minus central, custody over the run, paired, ± standard error, seeds 1–60\. /);
  assert.match(first, /0 s: 0\.800 against 0\.840, −0\.0400 ± 0\.0100, central higher beyond two standard errors\. /);
  assert.match(first, /240 s: 0\.780 against 0\.795, −0\.0150 ± 0\.0100, within two standard errors of zero; against the undisturbed step the difference moved by \+0\.0250 ± 0\.0100\. /);
  assert.match(first, /360 s: 0\.770 against 0\.765, \+0\.0050 ± 0\.0100, within two standard errors of zero; against the undisturbed step the difference moved by \+0\.0450 ± 0\.0100\. /);
  // The count leaves out the undisturbed step, where no order lapses: of 60, 240 and 360 s, central is higher at 60 s.
  assert.match(first, /Of the 3 steps with a disruption, decentralized is higher beyond two standard errors at 0, central at 1, and neither at 2\.$/);
  const second = contrastReading(family(MANY, MANY_ROWS), 'each_for_itself_minus_controller_alone');
  // An arm is named in a sentence without a comma of its own.
  assert.match(second, /^How many lose the station, each for itself minus controller alone, custody over the run, /);
  assert.match(second, /k = 0: 0\.830 against 0\.820, \+0\.0100 ± 0\.0100, within two standard errors of zero\. /);
  assert.match(second, /k = 50: 0\.450 against 0\.300, \+0\.1500 ± 0\.0100, each for itself higher beyond two standard errors; against the undisturbed step the difference moved by \+0\.1400 ± 0\.0100\. /);
  assert.match(second, /Of the 3 steps with a disruption, each for itself is higher beyond two standard errors at 3, controller alone at 0, and neither at 0\.$/);
  for (const name of Object.keys(CONTRASTS)) assert.ok(!contrastReading(family(MANY, MANY_ROWS), name).includes('central, each'), name);
  // The contrast that is description says so, and gives what each cell could have shown: 2.8 standard errors.
  const fourth = contrastReading(family(MANY, MANY_ROWS), 'central_minus_controller_alone');
  assert.match(fourth, /^How many lose the station, central minus controller alone \(description: no claim rests on it\), custody over the run, /);
  assert.match(fourth, /k = 15: 0\.795 against 0\.700, \+0\.0950 ± 0\.0100, central higher beyond two standard errors \(the smallest difference the cell could have shown: 0\.0280\); against the undisturbed step the difference moved by \+0\.0750 ± 0\.0100\. /);
  assert.ok(!first.includes('description') && !first.includes('could have shown'));
});

test('the opening reading says what the team watches when a window opens, and what is left to find', () => {
  const f = family(MANY, MANY_ROWS);
  // The four arms watch 0.700, 0.712, 0.724 and 0.736 in the 10 s before: 71.8 % in the mean.
  near(watchedAtOpening(f.points[1]), 71.8);
  assert.throws(() => watchedAtOpening(f.points[0]), /the step of 0 has no window/);
  const text = openingReading(f);
  assert.match(text, /^How many lose the station: in the 10 s before a window opens, at 300 s, the team watches 71\.8 % of the vehicles /);
  assert.match(text, /\(decentralized 70\.0 %, central 71\.2 %, each for itself 72\.4 %, controller alone 73\.6 %\): 28\.2 % are not yet found, /);
  assert.throws(() => openingReading({ ...f, points: f.points.slice(0, 1) }), /no step with a window/);
});

test('the loss reading gives each arm\'s custody against its own undisturbed step', () => {
  const text = lossReading(family(MANY, MANY_ROWS));
  assert.match(text, /^How many lose the station, each arm's custody over the run against its own undisturbed step, paired by seed, ± standard error\. k = 15: /);
  assert.match(text, /k = 50: decentralized −0\.3000 ± 0\.0100, central −0\.3400 ± 0\.0100, each for itself −0\.3800 ± 0\.0100, controller alone −0\.5200 ± 0\.0100\.$/);
  assert.ok(!text.includes('k = 0'));
});

test('the baseline\'s reading gives its verdict by two standard errors', () => {
  const b = (mean, se) => ({
    scenario: 'scenarios/valley-watch.json',
    seeds: [1, 60],
    measures: {
      over_the_run: {
        share: { decentralized: 0.9 + mean, central: 0.9 },
        contrasts: { decentralized_minus_central: { mean, standard_error: se, seeds_higher: 12, seeds_lower: 48 } },
      },
    },
  });
  assert.match(baselineReading(b(0.03, 0.01)), /seeds 1–60: custody 0\.930 decentralized and 0\.900 central, .*\+0\.0300 with standard error 0\.0100; .*The central arm loses by more than two standard errors\.$/);
  assert.match(baselineReading(b(0.02, 0.01)), /The two are within two standard errors of each other\.$/);
  assert.match(baselineReading(b(-0.03, 0.01)), /The central arm is higher by more than two standard errors\.$/);
});

test('an axis takes the finest step that covers the values in six intervals or fewer', () => {
  const close = (a, b) => assert.ok(a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-9), `${a} against ${b}`);
  // 0.712 to 0.88 is four steps of 0.05; 0.02 would need nine.
  let a = axis([0.712, 0.88], { min: 0, max: 1 });
  close([a.lo, a.hi, a.step], [0.7, 0.9, 0.05]);
  close(a.lines, [0.7, 0.75, 0.8, 0.85, 0.9]);
  assert.equal(a.decimals, 2);
  // Arms half a point apart: steps of 0.002, labelled to three decimals.
  a = axis([0.7274, 0.7322, 0.7236], { min: 0, max: 1 });
  close([a.lo, a.hi, a.step], [0.722, 0.734, 0.002]);
  assert.equal([a.lines.length, a.decimals].join(), '7,3');
  // A value on a line needs no step beyond it; the range never leaves its bounds; one value still has a range.
  a = axis([0.8, 0.9], { min: 0, max: 1 });
  close([a.lo, a.hi, a.step], [0.8, 0.9, 0.02]);
  a = axis([0.97, 1.02, -0.01], { min: 0, max: 1 });
  close([a.lo, a.hi], [0, 1]);
  a = axis([0.8, 0.8], { min: 0, max: 1 });
  close([a.lo, a.hi, a.step], [0.798, 0.802, 0.002]);
  // A difference's axis holds zero, and may go below it.
  a = axis([0, -0.0086, 0.0031]);
  close([a.lo, a.hi, a.step], [-0.01, 0.005, 0.005]);
  close(a.lines, [-0.01, -0.005, 0, 0.005]);
});

const count = (svg, re) => (svg.match(re) ?? []).length;
const drawn = () => ({ families: [{ ...family(CUT, CUT_ROWS), family: 'Cut <Off>' }, family(JAM, CUT_ROWS), family(MANY, MANY_ROWS)] });
/// Every contrast cell of a drawn sweep by one measure.
const cells = (sweep, key) => sweep.families.flatMap((f) => f.points.flatMap((p) => Object.values(p.measures[key].contrasts)));

test('the headline chart draws a column a family: the four arms, and a row a contrast', () => {
  const svg = chart(drawn());
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 846"') && svg.endsWith('</svg>\n'));
  // A column: four arms' lines and four contrasts'; a point a step on each.
  assert.equal(count(svg, /<polyline /g), 3 * 8);
  assert.equal(count(svg, /<polyline [^>]*stroke="#52606d"[^>]*stroke-dasharray="6 4"/g), 3);
  assert.equal(count(svg, /<polyline [^>]*stroke="#0f766e"[^>]*stroke-dasharray="8 3 2 3"/g), 3);
  assert.equal(count(svg, /<polyline [^>]*stroke="#b45309"[^>]*stroke-dasharray="2 3"/g), 3);
  assert.equal(count(svg, /<circle /g), 3 * 8 * 4);
  // A band about each contrast, and none about an arm's line.
  assert.equal(count(svg, /<polygon /g), 12);
  // The legend names the four arms, and each row its contrast: the questions', and last the description.
  for (const name of ['decentralized', 'central', 'central, each for itself', 'controller alone']) assert.ok(svg.includes(`>${name}</text>`), name);
  const rows = ['decentralized minus central', 'each for itself minus controller alone', 'central minus each for itself', 'description, no claim rests on it:', 'central minus controller alone'];
  for (const name of rows) assert.equal(count(svg, new RegExp(`>${name}<`, 'g')), 3, name);
  assert.ok(rows.every((name, i) => i === 0 || svg.indexOf(`>${name}<`) > svg.indexOf(`>${rows[i - 1]}<`)));
  // The description's row says so on a line over its name, 14 above it, in every column.
  const over = [...svg.matchAll(/<text x="[^"]*" y="(\d+)" fill="#616e7c">(description, no claim rests on it:|central minus controller alone)<\/text>/g)].map((m) => Number(m[1]));
  assert.deepEqual(over, [614, 628, 614, 628, 614, 628]);
  // The feet: seconds with their share of the run, or drones cut off.
  assert.ok(svg.includes('Cut &lt;Off&gt;') && svg.includes('>50 %<') && svg.includes('>360 s<') && svg.includes('of the 720 s run disrupted'));
  assert.ok(svg.includes('>15</text>') && svg.includes('of 50 drones cut off, for 240 s') && svg.includes('of the 1200 s run disrupted'));
  // A contrast within two standard errors of zero (0.02 here) is a ring, and there are some of each.
  const all = cells(drawn(), 'over_the_run');
  const rings = all.filter((d) => d.within_two_standard_errors).length;
  assert.ok(rings >= 10 && rings <= all.length - 10, `${rings} rings of ${all.length}`);
  assert.equal(count(svg, /<circle [^>]*fill="#ffffff"/g), rings);
  // A cell a claim rests on is boxed: the first question's at every step, 4 in each family, and in the third family
  // the second's and the third's at its 3 steps with drones cut. The description's row has none.
  const claims = all.filter((d) => d.claim_rests_on_this).length;
  assert.equal(claims, 3 * 4 + 2 * 3);
  assert.equal(count(svg, /<rect [^>]*width="12" height="12" fill="none" stroke="#1f2933"/g), claims);
  assert.ok(svg.includes('A boxed point is a cell a claim rests on. Every other point is description, and so is the whole of the last row.'));
  // Each contrast's axis is signed and holds a zero line, drawn darker than the grid.
  assert.ok(svg.includes('>0</text>') && svg.includes('>−0.04</text>') && svg.includes('>+0.15</text>'));
  assert.equal(count(svg, /<line [^>]*stroke="#616e7c" stroke-width="1"\/>/g), 12);
  assert.equal(chart(drawn()), svg);
});

test('a band about a contrast is two standard errors either way', () => {
  // The first band drawn is the first family's first contrast: decentralized minus central, −0.04, −0.03, −0.015 and
  // +0.005, each at a standard error of 0.01, in the panel from y = 262 to y = 342. Its axis holds zero and every
  // point's band: from −0.06 to +0.025.
  const svg = chart(drawn());
  const means = [-0.04, -0.03, -0.015, 0.005].map((_, i) => CUT_ROWS[i][1] - CUT_ROWS[i][2]);
  const a = axis([0, ...means.flatMap((m) => [m - 0.02, m + 0.02])]);
  const y = (v) => (342 - (80 * (v - a.lo)) / (a.hi - a.lo)).toFixed(1);
  const points = svg.match(/<polygon [^>]*points="([^"]*)"/)[1].split(' ').map((p) => p.split(',')[1]);
  // The upper edge left to right, then the lower edge right to left.
  assert.deepEqual(points, [...means.map((m) => y(m + 0.02)), ...means.map((m) => y(m - 0.02)).reverse()]);
  // One standard error either way would be another drawing: on this axis, 0.01 is over 7 px.
  assert.ok(Math.abs(y(means[0] + 0.02) - y(means[0] + 0.01)) > 7);
  assert.equal(BAND_SE * 0.01, 0.02);
});

test('the chart of the team\'s watch is the same drawing of its own measure, and says how it is read', () => {
  const [custody, watched] = [chart(drawn()), watchedChart(drawn())];
  // One more line of notes than the headline chart.
  assert.ok(watched.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 861"'));
  assert.equal(count(watched, /<polyline /g), 24);
  assert.equal(count(watched, /<polygon /g), 12);
  assert.ok(watched.includes('Watched by the team') && watched.includes('share watched') && !watched.includes('share in custody'));
  // It draws the fourth measure, 0.09 under custody over the run in every arm. The first family's custody runs from
  // 0.60 to 0.84, on an axis from 0.60 to 0.85; watched, from 0.51 to 0.75, on one from 0.50 to 0.75.
  assert.ok(custody.includes('>0.85</text>') && !custody.includes('>0.55</text>'));
  assert.ok(watched.includes('>0.55</text>') && !watched.includes('>0.85</text>'));
  // No claim rests on it: no cell is boxed, and it says its level is never set against the picture's.
  assert.equal(count(watched, /<rect [^>]*width="12" height="12"/g), 0);
  assert.ok(watched.includes('Description: no claim rests on this chart. Its level is never set against the level of the operator\'s picture:'));
  assert.ok(watched.includes('one of fifty track lists passes the gate more easily than one fused picture. It is read arm against arm.'));
  assert.ok(!custody.includes('never set against'));
  assert.equal(watchedChart(drawn()), watched);
});

test('the chart of the return draws custody per 10 s through the run at two cut sizes, the cut shaded', () => {
  const sweep = drawn();
  const svg = returnChart(sweep, [30, 50]);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 588"') && svg.endsWith('</svg>\n'));
  // A panel a step: four arms' lines of 72 points, and the cut's 240 s shaded from 5:00.
  assert.equal(count(svg, /<polyline /g), 8);
  assert.equal(count(svg, /<rect [^>]*fill="#9aa5b1" fill-opacity="0.22"\/>/g), 2);
  assert.equal(count(svg, />cut 5:00–9:00</g), 2);
  // The window's name stands over its band, at its middle, clear of the lines inside it: 7:00 of the 12:00 run.
  const labels = [...svg.matchAll(/<text x="([^"]*)" y="([^"]*)" text-anchor="middle" fill="#616e7c">cut 5:00–9:00<\/text>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(labels, [[(64 + (636 * 420) / 720).toFixed(1), '86.0'], [(64 + (636 * 420) / 720).toFixed(1), '322.0']]);
  assert.ok(svg.includes('>k = 30</text>') && svg.includes('>k = 50 (the station alone on its side)</text>'));
  const first = svg.match(/<polyline [^>]*points="([^"]*)"/)[1].split(' ');
  assert.equal(first.length, 72);
  // The first bin's centre is 5 s into the 720 s run, and the last 715 s.
  assert.equal(first[0].split(',')[0], (64 + (636 * 5) / 720).toFixed(1));
  assert.equal(first[71].split(',')[0], (64 + (636 * 715) / 720).toFixed(1));
  assert.ok(svg.includes('>0:00</text>') && svg.includes('>12:00</text>') && svg.includes('time since the run began, m:ss'));
  // What is left to find when the cut opens, from the readings: the four arms watch 71.8 % in the mean, 72 rounded.
  assert.ok(svg.includes('>In the 10 s before the cut opens the team watches 72 % of the vehicles (the mean of the four arms):<'));
  assert.ok(svg.includes('>about 28 % are not yet found, so the cut interrupts a search as well as a watch.<'));
  const other = drawn();
  for (const p of other.families[2].points) if (p.watched_before_the_window) for (const name of ARM_NAMES) p.watched_before_the_window[name] = 0.9;
  assert.ok(returnChart(other).includes('watches 90 % of the vehicles') && returnChart(other).includes('>about 10 % are not yet found'));
  // A step the family does not have is refused, and a sweep with no family of cut sizes.
  assert.throws(() => returnChart(sweep, [20]), /no step of 20 drones/);
  assert.throws(() => returnChart({ families: sweep.families.slice(0, 2) }), /no family of cut sizes/);
  assert.equal(returnChart(sweep), svg);
});

/// A whole study of three seeds from made-up runs, as the script makes one from real ones: each run's custody and
/// watch a fixed function of its arm, family, step and seed, with a series that dips inside the window.
const study = () => {
  const made = (a, f, step, seed, bins) => {
    const custody = 0.5 + 0.03 * a + 0.002 * f - 0.0004 * step + 0.011 * ((seed * (a + 2) + f) % 5);
    const watched = custody + 0.05 + 0.003 * ((seed + a) % 3);
    const series = (x) => Array.from({ length: bins }, (_, b) => (b >= 30 && b < 54 ? x - 0.1 : x + 0.05));
    return runFigures({
      ...run(seed, { custody, series: series(custody), watched, watchedSeries: series(watched), without: 0.01 * a, withoutSeries: flat(0.01 * a, bins) }),
      final_digest: a === 0 || step === 0 ? `one ${seed}` : `${a} ${f} ${step} ${seed}`,
    });
  };
  const runs = (f, step, runS) => Object.fromEntries(ARM_NAMES.map((name, a) => [name, [1, 2, 3].map((seed) => made(a, f, step, seed, runS / 10))]));
  return sweepFigures({ scenario: 'scenarios/valley-watch.json', runs: runs(9, 0, 1200), run_s: 1200 }, (f, step) => runs(FAMILIES.indexOf(f), step, f.run_s), 3);
};

test('the readings are made whole from the runs: the baseline, three families, their claim cells and their prose', () => {
  const sweep = study();
  assert.deepEqual(Object.keys(sweep), ['about', 'arms', 'questions', 'ideal_baseline', 'families']);
  assert.deepEqual(sweep.families.map((f) => [f.key, f.points.map((p) => p.step)]), FAMILIES.map((f) => [f.key, f.steps]));
  assert.deepEqual(sweep.ideal_baseline.seeds, [1, 3]);
  assert.match(sweep.ideal_baseline.reading, /^Baseline check, scenarios\/valley-watch\.json on the ideal channel, seeds 1–3: /);
  for (const f of sweep.families) {
    const known = FAMILIES.find((x) => x.key === f.key);
    assert.deepEqual(Object.keys(f.readings), Object.keys(CONTRASTS));
    assert.ok(f.loss_reading.startsWith(`${f.family}, each arm's custody`) && f.opening_reading.startsWith(`${f.family}: in the 10 s before`));
    for (const p of f.points) {
      // A step with no disruption is set against nothing; every other, against the family's first.
      assert.equal(p.measures.over_the_run.against_undisturbed === null, p.step === 0);
      assert.equal(p.committed_scenario, known.kind !== 'cut_size' && p.step === known.written);
      for (const [name, d] of Object.entries(p.measures.over_the_run.contrasts)) assert.equal(d.claim_rests_on_this, claimRestsOn(known, p.step, name));
      // The claim's mark is the primary measure's alone.
      assert.ok(Object.values(p.measures.watched_over_the_run.contrasts).every((d) => !('claim_rests_on_this' in d)));
      // With no disruption the made-up arms with a controller end on one digest, and with one they do not.
      assert.equal(p.seeds_where_the_controller_arms_are_one_run, p.step === 0 ? 3 : 0);
    }
  }
  assert.ok(sweep.about.includes('2.8 standard errors') && sweep.about.includes('four addenda'));
  // Fewer seeds than asked for, in the baseline or at a step, is refused.
  assert.throws(() => sweepFigures({ scenario: 'x', runs: four(), run_s: 120 }, () => four(), 3), /2 seeds, not 3/);
});

test('the committed readings check themselves: every figure over the run is made again from the per-seed values', () => {
  // As written to the file and read back, nothing differs.
  const written = () => JSON.parse(compactJson(study()));
  assert.deepEqual(derivedMismatches(written()), []);
  // A published statistic changed, and no per-seed value: found, where it is.
  const tampered = (change) => {
    const sweep = written();
    change(sweep);
    return derivedMismatches(sweep);
  };
  const k50 = (sweep) => sweep.families[2].points[4];
  // (The second review's case: the mean of central minus each for itself at k = 50 set to 0.0999. The prose made
  // from it differs with it.)
  assert.deepEqual(
    tampered((s) => { k50(s).measures.over_the_run.contrasts.central_minus_each_for_itself.mean = 0.0999; }),
    ['How many lose the station at 50: over_the_run', 'How many lose the station: the reading of central_minus_each_for_itself'],
  );
  assert.deepEqual(tampered((s) => { k50(s).measures.over_the_run.share.central += 1e-9; }), ['How many lose the station at 50: over_the_run']);
  assert.deepEqual(tampered((s) => { k50(s).measures.watched_over_the_run.contrasts.decentralized_minus_central.standard_error *= 2; }), ['How many lose the station at 50: watched_over_the_run']);
  assert.deepEqual(tampered((s) => { k50(s).measures.over_the_run.against_undisturbed.loss.central.seeds_lower += 1; }), ['How many lose the station at 50: over_the_run']);
  assert.deepEqual(
    tampered((s) => { k50(s).measures.over_the_run.contrasts.central_minus_controller_alone.smallest_difference_it_could_show = 0; }),
    ['How many lose the station at 50: over_the_run', 'How many lose the station: the reading of central_minus_controller_alone'],
  );
  // A claim's mark moved, on or off.
  assert.deepEqual(tampered((s) => { k50(s).measures.over_the_run.contrasts.central_minus_controller_alone.claim_rests_on_this = true; }), ['How many lose the station at 50: over_the_run']);
  assert.deepEqual(tampered((s) => { s.families[0].points[2].measures.over_the_run.contrasts.decentralized_minus_central.claim_rests_on_this = false; }), ['Cut Off at 120: over_the_run']);
  // A per-seed value changed: the figures made from it differ, and at the undisturbed step those of every step set
  // against it.
  assert.deepEqual(tampered((s) => { k50(s).by_seed.custody.central[1] += 0.001; }), ['How many lose the station at 50: over_the_run']);
  const calm = tampered((s) => { s.families[1].points[0].by_seed.watched.decentralized[0] += 0.001; });
  assert.deepEqual(calm.filter((w) => w.endsWith('watched_over_the_run')).length, 5);
  assert.ok(calm.every((w) => w.startsWith('Valley Watch (contested)')));
  // The baseline, a prose reading, and the count of seeds.
  assert.deepEqual(tampered((s) => { s.ideal_baseline.measures.over_the_run.share.decentralized = 0; }), ['the ideal baseline: over_the_run', 'the ideal baseline: reading']);
  assert.deepEqual(tampered((s) => { s.families[0].readings.decentralized_minus_central += ' '; }), ['Cut Off: the reading of decentralized_minus_central']);
  assert.deepEqual(tampered((s) => { s.families[2].opening_reading = ''; }), ['How many lose the station: the opening reading']);
  assert.deepEqual(tampered((s) => { s.families[2].loss_reading = ''; }), ['How many lose the station: the loss reading']);
  assert.deepEqual(tampered((s) => { s.families[1].points[3].seeds = [1, 60]; }), ['Valley Watch (contested) at 600: seeds']);
  // A family the tool does not know is refused.
  assert.throws(() => tampered((s) => { s.families[0].key = 'other'; }), /no family other/);
});

test('the charts are three files beside the readings, drawn from them alone', () => {
  const sweep = JSON.parse(compactJson(study()));
  const files = chartFiles(sweep);
  assert.deepEqual(files.map(([file]) => file), ['sweep.svg', 'watched.svg', 'return.svg']);
  assert.deepEqual(files.map(([, text]) => text), [chart(sweep), watchedChart(sweep), returnChart(sweep)]);
  // Drawn from the file as read back they are the charts of the readings as made: a chart's bytes check the file.
  assert.deepEqual(chartFiles(study()), files);
  const other = JSON.parse(compactJson(study()));
  other.families[0].points[1].measures.over_the_run.share.central += 0.01;
  assert.notEqual(chartFiles(other)[0][1], files[0][1]);
  assert.equal(chartFiles(other)[2][1], files[2][1]);
});

// The committed readings, once the study has written them: the same checks `--derived` makes, with no run. (Between
// the commit that changes the arms and the commit of their readings the file is not there.)
const COMMITTED = join(root, 'docs/perf/why-decentralized/sweep.json');
test('the committed readings are what their per-seed values give, and the committed charts are their charts', { skip: !existsSync(COMMITTED) && 'no readings are committed yet' }, () => {
  const sweep = read('docs/perf/why-decentralized/sweep.json');
  assert.deepEqual(derivedMismatches(sweep), []);
  for (const [file, text] of chartFiles(sweep)) assert.equal(readFileSync(join(root, 'docs/perf/why-decentralized', file), 'utf8'), text, file);
  // Every step and the baseline on seeds 1 to 60.
  assert.deepEqual([sweep.ideal_baseline.seeds, ...sweep.families.flatMap((f) => f.points.map((p) => p.seeds))], Array.from({ length: 16 }, () => [1, SEEDS]));
});

// The third reading, kept beside the fourth: the arms as they were at `4bef17a`, before a claim was read by position.
// The fourth reading's rule pairs each of its seeds with this file's, and no run can make the file again, since the
// code it is a reading of is gone. Its bytes, as it was read: to change them is to change the "before" of that
// pairing, and nothing does.
const THIRD = 'docs/perf/why-decentralized/sweep-third.json';
const THIRD_SHA256 = '6ed74c8a8bc5f7750fd7762757608f326a4c423d0591a8c65b8a82f6d99afdd7';

test('the third reading is the file the fourth is paired with: sound by its own per-seed values, on the fourth\'s seeds and steps, its bytes pinned', () => {
  const bytes = readFileSync(join(root, THIRD));
  const third = JSON.parse(bytes.toString('utf8'));
  // What it says of itself: the design with three addenda, where the reading beside it has four.
  assert.ok(third.about.includes('with its three addenda, and the arms are as the third has them'), third.about);
  assert.deepEqual(derivedMismatches(third), []);
  // Seed for seed with the fourth: the same baseline, families, steps and seeds, in every arm.
  const fourth = read('docs/perf/why-decentralized/sweep.json');
  const shape = (s) => [s.ideal_baseline.scenario, s.ideal_baseline.seeds, Object.keys(s.ideal_baseline.by_seed.custody), s.families.map((f) => [f.key, f.scenario, f.points.map((p) => [p.step, p.seeds])])];
  assert.deepEqual(shape(third), shape(fourth));
  assert.notDeepEqual(third.ideal_baseline.by_seed.custody.decentralized, fourth.ideal_baseline.by_seed.custody.decentralized);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), THIRD_SHA256);
});
