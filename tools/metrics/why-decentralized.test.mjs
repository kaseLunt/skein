// Tests for the sweep's pure parts (tools/metrics/why-decentralized-lib.mjs), on Node's built-in runner:
//   node --test tools/metrics/why-decentralized.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ARMS, ARM_NAMES, CONTRASTS, FAMILIES, MEASURES, QUESTIONS, SEEDS, axis, baselineReading, chart, claimRestsOn,
  compactJson, contrastReading, differences, lossReading, measure, returnChart, runFigures, stepFigures, stepMoves,
  stepScenario, stepWindow, undecided, watchedChart,
} from './why-decentralized-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const [CUT, JAM, MANY] = FAMILIES;
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-12, `${x} against ${y}`);

test('the arms, the contrasts and the families are the note\'s and its second addendum\'s', () => {
  assert.deepEqual(ARM_NAMES, ['decentralized', 'central', 'each_for_itself', 'controller_alone']);
  assert.deepEqual(ARM_NAMES.map((arm) => ARMS[arm].flags.join(' ')), [
    '',
    '--allocation central',
    '--allocation central --fallback solo',
    '--allocation central --fallback none',
  ]);
  assert.deepEqual(ARM_NAMES.map((arm) => ARMS[arm].run), [undefined, 'allocation central', 'allocation central, fallback solo', 'allocation central, fallback none']);
  // A question a contrast, in the addendum's order.
  assert.deepEqual(CONTRASTS, {
    decentralized_minus_central: ['decentralized', 'central'],
    each_for_itself_minus_controller_alone: ['each_for_itself', 'controller_alone'],
    central_minus_each_for_itself: ['central', 'each_for_itself'],
  });
  assert.deepEqual(QUESTIONS.map((q) => q.contrast), Object.keys(CONTRASTS));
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

test('a measure is each arm\'s mean and the three contrasts, paired by seed', () => {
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
  // With no disruption every arm holds 0.9 throughout, on both seeds.
  const calm = Object.fromEntries(ARM_NAMES.map((name) => [name, arm({ custody: 0.9 }, { custody: 0.9 })]));
  const s = stepFigures(four(), [20, 40], 120, calm);
  // Over the run the controller alone lost 0.4 and 0.2; inside the window, 0.7 and 0.2.
  near(s.measures.over_the_run.against_undisturbed.loss.controller_alone.mean, -0.3);
  near(s.measures.inside_the_window.against_undisturbed.loss.controller_alone.mean, -0.45);
  near(s.measures.after_the_window.against_undisturbed.loss.controller_alone.mean, ((0.7375 - 0.9) + (0.7 - 0.9)) / 2);
  near(s.measures.inside_the_window.against_undisturbed.contrasts.each_for_itself_minus_controller_alone.mean, 0.2);
});

test('a claim rests on the first question\'s contrast at every step, and on the other two where drones are cut off', () => {
  for (const f of FAMILIES) {
    for (const step of f.steps) {
      assert.equal(claimRestsOn(f, step, 'decentralized_minus_central'), true);
      for (const c of ['each_for_itself_minus_controller_alone', 'central_minus_each_for_itself']) {
        assert.equal(claimRestsOn(f, step, c), f === MANY && step > 0, `${f.family} ${step} ${c}`);
      }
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
/// shares at the undisturbed step.
const reading = (shares, se, calm = null) => {
  const share = Object.fromEntries(ARM_NAMES.map((name, i) => [name, shares[i]]));
  const delta = (mean) => ({ mean, standard_error: se, within_two_standard_errors: undecided({ mean, standard_error: se }) });
  const at = (s) => Object.fromEntries(Object.entries(CONTRASTS).map(([name, [a, b]]) => [name, s[ARM_NAMES.indexOf(a)] - s[ARM_NAMES.indexOf(b)]]));
  const here = at(shares);
  return {
    share,
    contrasts: Object.fromEntries(Object.keys(CONTRASTS).map((name) => [name, delta(here[name])])),
    against_undisturbed: calm && {
      loss: Object.fromEntries(ARM_NAMES.map((name, i) => [name, delta(shares[i] - calm[i])])),
      contrasts: Object.fromEntries(Object.keys(CONTRASTS).map((name) => [name, delta(here[name] - at(calm)[name])])),
    },
  };
};

/// A family of the kind of `f` from rows of (step, the four arms' custody over the run), each contrast at standard
/// error 0.01. Every other measure of a step is 0.03 lower than the one before it in `MEASURES`, so that a drawing of
/// one is not a drawing of another; the measures that need a window are absent at step 0.
const family = (f, rows) => {
  const calm = rows[0].slice(1);
  const points = rows.map(([step, ...shares]) => ({
    step,
    window_s: stepWindow(f, step),
    seeds: [1, 60],
    measures: Object.fromEntries(MEASURES.map(([key, , , which], i) => [
      key,
      which !== 'run' && step === 0 ? null : reading(shares.map((x) => x - 0.03 * i), 0.01, step === 0 ? null : calm.map((x) => x - 0.03 * i)),
    ])),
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
  assert.match(first, /Of 4 steps, decentralized is higher beyond two standard errors at 0, central at 2, and neither at 2\.$/);
  const second = contrastReading(family(MANY, MANY_ROWS), 'each_for_itself_minus_controller_alone');
  assert.match(second, /^How many lose the station, central, each for itself minus controller alone, /);
  assert.match(second, /k = 50: 0\.450 against 0\.300, \+0\.1500 ± 0\.0100, central, each for itself higher beyond two standard errors; against the undisturbed step the difference moved by \+0\.1400 ± 0\.0100\. /);
  assert.match(second, /Of 4 steps, central, each for itself is higher beyond two standard errors at 3, controller alone at 0, and neither at 1\.$/);
});

test('the loss reading gives each arm\'s custody against its own undisturbed step', () => {
  const text = lossReading(family(MANY, MANY_ROWS));
  assert.match(text, /^How many lose the station, each arm's custody over the run against its own undisturbed step, paired by seed, ± standard error\. k = 15: /);
  assert.match(text, /k = 50: decentralized −0\.3000 ± 0\.0100, central −0\.3400 ± 0\.0100, central, each for itself −0\.3800 ± 0\.0100, controller alone −0\.5200 ± 0\.0100\.$/);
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

test('the headline chart draws a column a family: the four arms, and a row a question for its contrast', () => {
  const svg = chart(drawn());
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 704"') && svg.endsWith('</svg>\n'));
  // A column: four arms' lines and three contrasts'; a point a step on each.
  assert.equal(count(svg, /<polyline /g), 3 * 7);
  assert.equal(count(svg, /<polyline [^>]*stroke="#52606d"[^>]*stroke-dasharray="6 4"/g), 3);
  assert.equal(count(svg, /<polyline [^>]*stroke="#0f766e"[^>]*stroke-dasharray="8 3 2 3"/g), 3);
  assert.equal(count(svg, /<polyline [^>]*stroke="#b45309"[^>]*stroke-dasharray="2 3"/g), 3);
  assert.equal(count(svg, /<circle /g), 3 * 7 * 4);
  // A band about each contrast, and none about an arm's line.
  assert.equal(count(svg, /<polygon /g), 9);
  // The legend names the four arms, and each row its contrast.
  for (const name of ['decentralized', 'central', 'central, each for itself', 'controller alone']) assert.ok(svg.includes(`>${name}</text>`), name);
  for (const name of ['decentralized minus central', 'each for itself minus controller alone', 'central minus each for itself']) assert.equal(count(svg, new RegExp(`>${name}<`, 'g')), 3, name);
  // The feet: seconds with their share of the run, or drones cut off.
  assert.ok(svg.includes('Cut &lt;Off&gt;') && svg.includes('>50 %<') && svg.includes('>360 s<') && svg.includes('of the 720 s run disrupted'));
  assert.ok(svg.includes('>15</text>') && svg.includes('of 50 drones cut off, for 240 s') && svg.includes('of the 1200 s run disrupted'));
  // A contrast within two standard errors of zero (0.02 here) is a ring. By the rows: decentralized minus central is
  // −0.04, −0.03, −0.015 and +0.005 in the first two families and −0.04, −0.015, −0.03 and 0 in the third (two rings
  // each); each for itself minus the controller alone is 0.01 and then 0.03 or more (one each); central minus each for
  // itself is 0.01, 0.01, 0.005, 0.005 in the first two (four each) and 0.01, 0.005, 0.03, 0.05 in the third (two).
  assert.equal(count(svg, /<circle [^>]*fill="#ffffff"/g), 3 * 2 + 3 * 1 + 4 + 4 + 2);
  // Each contrast's axis is signed and holds a zero line, drawn darker than the grid.
  assert.ok(svg.includes('>0</text>') && svg.includes('>−0.04</text>') && svg.includes('>+0.15</text>'));
  assert.equal(count(svg, /<line [^>]*stroke="#616e7c" stroke-width="1"\/>/g), 9);
  assert.equal(chart(drawn()), svg);
});

test('the chart of the team\'s watch is the same drawing of its own measure', () => {
  const [custody, watched] = [chart(drawn()), watchedChart(drawn())];
  assert.ok(watched.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 704"'));
  assert.equal(count(watched, /<polyline /g), 21);
  assert.equal(count(watched, /<polygon /g), 9);
  assert.ok(watched.includes('Watched by the team') && watched.includes('share watched') && !watched.includes('share in custody'));
  // It draws the fourth measure, 0.09 under custody over the run in every arm. The first family's custody runs from
  // 0.60 to 0.84, on an axis from 0.60 to 0.85; watched, from 0.51 to 0.75, on one from 0.50 to 0.75.
  assert.ok(custody.includes('>0.85</text>') && !custody.includes('>0.55</text>'));
  assert.ok(watched.includes('>0.55</text>') && !watched.includes('>0.85</text>'));
  assert.equal(watchedChart(drawn()), watched);
});

test('the chart of the return draws custody per 10 s through the run at two cut sizes, the cut shaded', () => {
  const sweep = drawn();
  const svg = returnChart(sweep, [30, 50]);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 558"') && svg.endsWith('</svg>\n'));
  // A panel a step: four arms' lines of 72 points, and the cut's 240 s shaded from 5:00.
  assert.equal(count(svg, /<polyline /g), 8);
  assert.equal(count(svg, /<rect [^>]*fill="#9aa5b1" fill-opacity="0.22"\/>/g), 2);
  assert.equal(count(svg, />cut 5:00–9:00</g), 2);
  assert.ok(svg.includes('>k = 30</text>') && svg.includes('>k = 50 (the station alone on its side)</text>'));
  const first = svg.match(/<polyline [^>]*points="([^"]*)"/)[1].split(' ');
  assert.equal(first.length, 72);
  // The first bin's centre is 5 s into the 720 s run, and the last 715 s.
  assert.equal(first[0].split(',')[0], (64 + (636 * 5) / 720).toFixed(1));
  assert.equal(first[71].split(',')[0], (64 + (636 * 715) / 720).toFixed(1));
  assert.ok(svg.includes('>0:00</text>') && svg.includes('>12:00</text>') && svg.includes('time since the run began, m:ss'));
  // A step the family does not have is refused, and a sweep with no family of cut sizes.
  assert.throws(() => returnChart(sweep, [20]), /no step of 20 drones/);
  assert.throws(() => returnChart({ families: sweep.families.slice(0, 2) }), /no family of cut sizes/);
  assert.equal(returnChart(sweep), svg);
});
