// Tests for the sweep's pure parts (tools/metrics/why-decentralized-lib.mjs), on Node's built-in runner:
//   node --test tools/metrics/why-decentralized.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  FAMILIES, axis, baselineReading, chart, differences, familyReading, pointFigures, runFigures, signChanges,
  stepScenario, undecided, windowFigures,
} from './why-decentralized-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const [CUT, JAM] = FAMILIES;

test('the families are the note\'s table, and the committed scenarios are the steps it names', () => {
  assert.deepEqual(FAMILIES.map((f) => [f.family, f.run_s, f.from_s, f.steps, f.committed]), [
    ['Cut Off', 720, 300, [0, 60, 120, 240, 360], 120],
    ['Valley Watch (contested)', 1200, 300, [0, 150, 300, 600, 900], 600],
  ]);
  for (const f of FAMILIES) {
    const committed = read(f.scenario);
    // The committed step is the committed scenario, value for value.
    assert.deepEqual(stepScenario(f, committed, f.committed), committed);
  }
});

test('a step changes the window and nothing else', () => {
  const cut = read(CUT.scenario);
  assert.deepEqual(differences(cut, stepScenario(CUT, cut, 240)), ['link_cuts[0].to_s']);
  assert.equal(stepScenario(CUT, cut, 240).link_cuts[0].to_s, 540);
  assert.deepEqual(stepScenario(CUT, cut, 360).link_cuts[0], { ...cut.link_cuts[0], from_s: 300, to_s: 660 });
  // No disruption: a cut cannot be empty, so there is none.
  assert.deepEqual(differences(cut, stepScenario(CUT, cut, 0)), ['link_cuts']);
  assert.deepEqual(stepScenario(CUT, cut, 0).link_cuts, []);
  const jam = read(JAM.scenario);
  // The source's window: its end, or with no disruption an empty list of windows.
  for (const [d, on, moved] of [[0, [], 'jammers[0].on'], [150, [[300, 450]], 'jammers[0].on[0][1]'], [900, [[300, 1200]], 'jammers[0].on[0][1]']]) {
    const step = stepScenario(JAM, jam, d);
    assert.deepEqual(differences(jam, step), [moved]);
    assert.deepEqual(step.jammers[0].on, on);
    assert.deepEqual(step.jammers[0].site, jam.jammers[0].site);
  }
  // The paths are relative to the file: written elsewhere, they are re-based, and still nothing else moves.
  const moved = stepScenario(JAM, jam, 300, '../../scenarios/');
  assert.deepEqual(differences(jam, moved), ['jammers[0].on[0][1]', 'roads', 'terrain']);
  assert.equal(moved.terrain, `../../scenarios/${jam.terrain}`);
  // The committed scenario is not changed by making a step from it.
  assert.deepEqual(jam, read(JAM.scenario));
});

test('a step is refused off the table, and on a scenario that is not the note\'s', () => {
  const cut = read(CUT.scenario);
  assert.throws(() => stepScenario(CUT, cut, 90), /no step of 90 s/);
  const other = { ...cut, link_cuts: [{ ...cut.link_cuts[0], to_s: 400 }] };
  assert.throws(() => stepScenario(CUT, other, 60), /its window is 300 to 400 s/);
  assert.throws(() => stepScenario(CUT, { ...cut, link_cuts: [] }, 60), /0 link cuts, not one/);
  assert.throws(() => stepScenario(JAM, { ...cut, jammers: [] }, 150), /not one source with one window/);
});

test('differences names leaves, and a whole value where shapes differ', () => {
  assert.deepEqual(differences({ a: 1, b: [1, 2] }, { a: 1, b: [1, 2] }), []);
  assert.deepEqual(differences({ a: 1, b: [1, { c: 2 }] }, { a: 2, b: [1, { c: 3 }] }), ['a', 'b[1].c']);
  assert.deepEqual(differences({ a: [1] }, { a: [1, 2] }), ['a']);
  assert.deepEqual(differences({ a: 1 }, { a: 1, b: 2 }), ['']);
});

const run = (seed, custody, bytes, station, series = [custody]) => ({
  seed,
  ticks: 100,
  drones: 5,
  final_digest: `d${seed}`,
  evaluation: { custody_fraction: custody, custody_by_10s: series },
  metrics: { bytes_sent: bytes, bytes_by_node: [station, 1, 1, 1, 1, 1] },
});

test('a run\'s figures are custody and bytes over the fleet and the run', () => {
  // 100 ticks are 10 s; 5 drones.
  assert.deepEqual(runFigures(run(3, 0.75, 1000, 200)), {
    seed: 3,
    custody: 0.75,
    bytes_per_drone_second: 20,
    station_bytes_per_second: 20,
    final_digest: 'd3',
    custody_by_10s: [0.75],
  });
});

test('custody inside the window is the mean of its 10 s bins, paired seed by seed', () => {
  // Bins of 10 s: the window (20, 40] s is bins 2 and 3.
  const d = [[1, 1, 0.5, 0.7, 1], [1, 1, 0.9, 0.9, 1]].map((s, i) => runFigures(run(i + 1, 0.9, 0, 0, s)));
  const c = [[1, 1, 0.4, 0.4, 1], [1, 1, 0.9, 0.7, 1]].map((s, i) => runFigures(run(i + 1, 0.9, 0, 0, s)));
  const w = windowFigures(d, c, [20, 40]);
  assert.deepEqual(w.window_s, [20, 40]);
  assert.ok(Math.abs(w.custody.decentralized - 0.75) < 1e-12 && Math.abs(w.custody.central - 0.6) < 1e-12);
  // Seed 1: 0.6 against 0.4; seed 2: 0.9 against 0.8.
  assert.ok(Math.abs(w.decentralized_minus_central.mean - 0.15) < 1e-12);
  assert.ok(Math.abs(w.decentralized_minus_central.standard_error - 0.05) < 1e-12);
  assert.equal(w.within_two_standard_errors, false);
  // A point carries it when its disruption has a window, and not when it has none.
  assert.deepEqual(pointFigures(d, c, [20, 40]).in_window, w);
  assert.equal(pointFigures(d, c).in_window, null);
  assert.throws(() => windowFigures(d, c, [20, 60]), /not whole bins of the run/);
});

test('a point is the paired difference, decentralized minus central, seed by seed', () => {
  const d = [0.8, 0.7, 0.9].map((c, i) => runFigures(run(i + 1, c, 1000, 0)));
  const c = [0.7, 0.7, 0.6].map((x, i) => runFigures(run(i + 1, x, 3000, 2000)));
  const p = pointFigures(d, c);
  assert.deepEqual(p.seeds, [1, 3]);
  assert.ok(Math.abs(p.custody.decentralized - 0.8) < 1e-12 && Math.abs(p.custody.central - 2 / 3) < 1e-12);
  const delta = p.decentralized_minus_central;
  assert.ok(Math.abs(delta.mean - 0.4 / 3) < 1e-12);
  assert.deepEqual([delta.seeds_lower, delta.seeds_equal, delta.seeds_higher], [0, 1, 2]);
  // The differences are 0.1, 0 and 0.3: their standard deviation over the root of 3.
  const sd = Math.sqrt(((0.1 - 0.4 / 3) ** 2 + (0.4 / 3) ** 2 + (0.3 - 0.4 / 3) ** 2) / 2);
  assert.ok(Math.abs(delta.standard_error - sd / Math.sqrt(3)) < 1e-12);
  assert.equal(p.within_two_standard_errors, Math.abs(delta.mean) <= 2 * delta.standard_error);
  assert.deepEqual(p.bytes_per_drone_second, { decentralized: 20, central: 60 });
  assert.deepEqual(p.station_bytes_per_second, { decentralized: 0, central: 200 });
  assert.deepEqual(p.custody_by_seed, { decentralized: [0.8, 0.7, 0.9], central: [0.7, 0.7, 0.6] });
  // Unpaired seeds are refused.
  assert.throws(() => pointFigures(d, c.slice(1)), /not the same seeds/);
  assert.throws(() => pointFigures(d.slice(1), c.slice(1)), /not the same seeds, from 1/);
});

test('within two standard errors is undecided, the edge included', () => {
  assert.equal(undecided({ mean: 0.02, standard_error: 0.01 }), true);
  assert.equal(undecided({ mean: -0.02, standard_error: 0.01 }), true);
  assert.equal(undecided({ mean: 0.021, standard_error: 0.01 }), false);
  assert.equal(undecided({ mean: -0.021, standard_error: 0.01 }), false);
});

/// A family's points from (seconds, decentralized, central, difference, standard error) rows.
const points = (runS, rows) =>
  rows.map(([d, a, b, se]) => ({
    disrupted_s: d,
    share_of_run: d / runS,
    in_window: null,
    seeds: [1, 20],
    custody: { decentralized: a, central: b },
    decentralized_minus_central: { mean: a - b, standard_error: se },
    within_two_standard_errors: undecided({ mean: a - b, standard_error: se }),
  }));

test('a sign change is found between neighbouring steps, with where the straight line is zero', () => {
  const p = points(1000, [[0, 0.8, 0.84, 0.01], [100, 0.8, 0.82, 0.01], [300, 0.8, 0.74, 0.01], [500, 0.8, 0.7, 0.01]]);
  const changes = signChanges(p, 1000);
  assert.equal(changes.length, 1);
  const [c] = changes;
  assert.deepEqual(c.between_s, [100, 300]);
  // From −0.02 at 100 s to +0.06 at 300 s: zero a quarter of the way, at 150 s.
  assert.ok(Math.abs(c.line_crosses_at_s - 150) < 1e-9 && Math.abs(c.line_crosses_at_share_of_run - 0.15) < 1e-12);
  // −0.02 with a standard error of 0.01 is on the edge: not beyond two standard errors.
  assert.equal(c.decided_at_both_ends, false);
  const firm = points(1000, [[100, 0.8, 0.83, 0.01], [300, 0.8, 0.74, 0.01]]);
  assert.equal(signChanges(firm, 1000)[0].decided_at_both_ends, true);
  // One sign throughout, or a step of exactly zero: no change.
  assert.deepEqual(signChanges(points(1000, [[0, 0.8, 0.7, 0.01], [100, 0.8, 0.75, 0.01]]), 1000), []);
  assert.deepEqual(signChanges(points(1000, [[0, 0.8, 0.8, 0.01], [100, 0.8, 0.75, 0.01]]), 1000), []);
});

const family = (rows) => {
  const p = points(1000, rows);
  return { family: 'F', what: 'links cut', run_s: 1000, from_s: 300, points: p, sign_changes: signChanges(p, 1000) };
};

test('a family\'s reading says what is established and what is not', () => {
  const crossing = familyReading(family([[0, 0.8, 0.84, 0.01], [300, 0.8, 0.74, 0.01]]));
  assert.match(crossing, /0 s \(0\.0 % of the run, 20 seeds\): 0\.800 against 0\.840, −0\.0400 ± 0\.0100, the central arm higher beyond two standard errors/);
  assert.match(crossing, /300 s \(30\.0 % of the run, 20 seeds\): 0\.800 against 0\.740, \+0\.0600 ± 0\.0100, the decentralized team higher beyond/);
  assert.match(crossing, /changes sign between 0 and 300 s \(a straight line between the two means is zero at 120 s, 12\.0 % of the run; both ends are beyond two standard errors\)/);
  assert.match(crossing, /Steps beyond two standard errors fall on both sides: the lines cross\.$/);
  const unsure = familyReading(family([[0, 0.8, 0.81, 0.01], [300, 0.8, 0.74, 0.01]]));
  assert.match(unsure, /−0\.0100 ± 0\.0100, within two standard errors of zero/);
  assert.match(unsure, /at least one end is within two standard errors of zero, so the change is not established/);
  assert.match(unsure, /Every step beyond two standard errors has the decentralized team higher: no crossing is established\.$/);
  const central = familyReading(family([[0, 0.8, 0.9, 0.01], [300, 0.8, 0.85, 0.01]]));
  assert.match(central, /The mean difference keeps one sign across the steps\. Every step beyond two standard errors has the central arm higher/);
  const none = familyReading(family([[0, 0.8, 0.81, 0.02], [300, 0.8, 0.79, 0.02]]));
  assert.match(none, /No step is beyond two standard errors: the arms are not told apart\.$/);
  // A step with a window says what custody was inside it.
  const f = family([[0, 0.8, 0.81, 0.02], [300, 0.8, 0.79, 0.02]]);
  f.points[1].in_window = {
    custody: { decentralized: 0.7, central: 0.64 },
    decentralized_minus_central: { mean: 0.06, standard_error: 0.01 },
    within_two_standard_errors: false,
  };
  assert.match(
    familyReading(f),
    /within two standard errors of zero; inside the window 0\.700 against 0\.640, \+0\.0600 ± 0\.0100, the decentralized team higher beyond two standard errors\./,
  );
});

test('the baseline\'s reading gives its verdict by two standard errors', () => {
  const b = (mean, se) => ({
    scenario: 'scenarios/valley-watch.json',
    seeds: [1, 20],
    custody: { decentralized: 0.9 + mean, central: 0.9 },
    decentralized_minus_central: { mean, standard_error: se, seeds_higher: 12, seeds_lower: 8 },
  });
  assert.match(baselineReading(b(0.03, 0.01)), /\+0\.0300 with standard error 0\.0100; .*The central arm loses by more than two standard errors\.$/);
  assert.match(baselineReading(b(0.02, 0.01)), /The two are within two standard errors of each other\.$/);
  assert.match(baselineReading(b(-0.03, 0.01)), /The central arm is higher by more than two standard errors\.$/);
});

test('an axis takes the finest step that covers the values in six intervals or fewer', () => {
  const near = (a, b) => assert.ok(a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-9), `${a} against ${b}`);
  // 0.712 to 0.88 is four steps of 0.05; 0.02 would need nine.
  let a = axis([0.712, 0.88], { min: 0, max: 1 });
  near([a.lo, a.hi, a.step], [0.7, 0.9, 0.05]);
  near(a.lines, [0.7, 0.75, 0.8, 0.85, 0.9]);
  assert.equal(a.decimals, 2);
  // Arms half a point apart: steps of 0.002, labelled to three decimals.
  a = axis([0.7274, 0.7322, 0.7236], { min: 0, max: 1 });
  near([a.lo, a.hi, a.step], [0.722, 0.734, 0.002]);
  assert.equal([a.lines.length, a.decimals].join(), '7,3');
  // A value on a line needs no step beyond it; the range never leaves its bounds; one value still has a range.
  a = axis([0.8, 0.9], { min: 0, max: 1 });
  near([a.lo, a.hi, a.step], [0.8, 0.9, 0.02]);
  a = axis([0.97, 1.02, -0.01], { min: 0, max: 1 });
  near([a.lo, a.hi], [0, 1]);
  a = axis([0.8, 0.8], { min: 0, max: 1 });
  near([a.lo, a.hi, a.step], [0.798, 0.802, 0.002]);
  // A difference's axis holds zero, and may go below it.
  a = axis([0, -0.0086, 0.0031]);
  near([a.lo, a.hi, a.step], [-0.01, 0.005, 0.005]);
  near(a.lines, [-0.01, -0.005, 0, 0.005]);
});

test('the chart draws a column a family: the arms above, their difference below, and each sign change', () => {
  const rows = [[0, 0.8, 0.84, 0.01], [100, 0.8, 0.83, 0.01], [300, 0.8, 0.74, 0.01], [500, 0.78, 0.7, 0.01]];
  const sweep = { families: [{ ...family(rows), family: 'Cut <Off>' }, family(rows.map(([d, a, , se]) => [d, a, a - 0.015, se]))] };
  const svg = chart(sweep);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 490"') && svg.endsWith('</svg>\n'));
  const count = (re) => (svg.match(re) ?? []).length;
  // A column: a solid and a dashed line for the arms and one for their difference, and a point a step on each.
  assert.equal(count(/<polyline /g), 6);
  assert.equal(count(/<polyline [^>]*stroke="#2a78d6"[^>]*>/g), 2);
  assert.equal(count(/<polyline [^>]*stroke="#52606d"[^>]*stroke-dasharray="6 4"/g), 2);
  assert.equal(count(/<polyline [^>]*stroke="#1f2933"[^>]*>/g), 2);
  assert.equal(count(/<circle /g), 24);
  // Two bands a column: about the decentralized line, and about the difference.
  assert.equal(count(/<polygon /g), 4);
  // The first family's means cross between 100 and 300 s, beyond two standard errors at both ends; the second's do not.
  assert.equal(count(/the lines cross</g), 1);
  assert.equal(count(/not established/g), 0);
  assert.ok(svg.includes('Cut &lt;Off&gt;') && svg.includes('>50 %<') && svg.includes('>500 s<'));
  // A difference within two standard errors of zero is a ring: the second family's 0.015 against 2 × 0.01, four times.
  assert.equal(count(/<circle [^>]*fill="#ffffff"/g), 4);
  // The difference's axis is signed and holds a zero line, drawn darker than the grid.
  assert.ok(svg.includes('>0</text>') && svg.includes('>−0.05</text>') && svg.includes('>+0.05</text>'));
  assert.equal(count(/<line [^>]*stroke="#616e7c" stroke-width="1"\/>/g), 2);
  assert.equal(chart(sweep), svg);
});
