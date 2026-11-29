// Tests of tools/metrics/identity-tuning-lib.mjs, the parts of identity-tuning.mjs that run no engine: the grid, the
// scenario copy a point runs on, the figure, the rule of choice, the rehearsal's rows and the check of a tuning
// file; and the guards on what is committed: the tuning file is sound, holds no seed of the gate's, and no committed
// scenario selects a constant.
//   node --test 'tools/metrics/*.test.mjs'
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SEEDS, writtenOn } from './identity-lib.mjs';
import {
  CONTESTED_BEFORE, CONTESTED_PROBE, GRID, KEYS, PARAMS, PROPOSED, RADIO_PROBE, TUNING, cellOf, choose, contestedHalf, contestedPairs, contestedProbe,
  contestedProblems, countRows, defaultsOf, differences, figure, idealBeside, keptBefore, pointNamed, pointOf, points, problems, radioProbe, radioProblems, rehearsal,
  samePoint, scenarioFor, wrong,
} from './identity-tuning-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

// ---- Synthetic readings ----

/// One seed's count with the figures the gate's first five rows read.
const identityRow = (seed, f) => ({
  seed,
  final_digest: `digest ${seed}`,
  identity: {
    duplicate_custody: { over_30s: f.over30, vehicle_ticks: f.vehicleTicks },
    duplicate_custody_bridged: { over_30s: f.bridged },
    on_duty_beyond_slots: { mean: f.onDuty },
    unattended_vehicles: { from_first_attended: { mean: f.left } },
  },
});
const custodyRow = (seed, f) => ({ seed, custody_fraction: f.custody, churn: { transfers: f.transfers, flips: f.flips } });

/// A "before" seed with the fault in it, and an "after" seed with it repaired, the k-th of a cell.
const FAULT = (k) => ({ over30: 4 + (k % 3), bridged: 3 + (k % 2), vehicleTicks: 8000 + 100 * k, onDuty: 0.8 + k / 100, left: 0.08, custody: 0.83, transfers: 60, flips: 2 });
const FIXED = (k) => ({ over30: k % 2, bridged: 0, vehicleTicks: 700 + 10 * k, onDuty: 0.1 + k / 1000, left: 0.06, custody: 0.84, transfers: 62, flips: 1 });

/// A count of claims resolved with the given by-rule classes; the by-name reading moves no test here but one.
const resolved = (rule, name = {}) => {
  const counts = (c) => ({ right_same_name: 0, right_other_name: 0, wrong_same_name: 0, wrong_other_name: 0, missed: 0, unresolved: 0, claimant_on_no_vehicle: 0, track_on_no_vehicle: 0, ...c });
  const by_rule = counts(rule);
  const read = Object.values(by_rule).reduce((a, b) => a + b, 0);
  return { read, by_rule, by_name: counts({ right_same_name: read - 3, missed: 3, ...name }), set_against_none_missed: 0, set_against_none_unresolved: 0, claims_not_kept: 0 };
};

/// The "before" as the rehearsal reads it: only its two tuning cells are filled.
const before = {
  cells: TUNING.reduce((cells, spec) => {
    cells[spec.index] = {
      by_seed: Array.from({ length: SEEDS }, (_, k) => identityRow(spec.first + k, FAULT(k))),
      ...(spec.custody ? { custody: { seeds: Array.from({ length: SEEDS }, (_, k) => custodyRow(spec.first + k, FAULT(k))) } } : {}),
    };
    return cells;
  }, []),
};

/// skein check-identity's and check-custody's output on a tuning cell, every seed from `figures`.
const outputs = (spec, figures, resolutions) => ({
  identity: { drones: spec.drones, resolutions, seeds: Array.from({ length: SEEDS }, (_, k) => identityRow(spec.first + k, figures(k))) },
  custody: spec.custody ? { seeds: Array.from({ length: SEEDS }, (_, k) => custodyRow(spec.first + k, figures(k))) } : null,
});

/// A whole tuning: each point's two cells repaired, with `wrongOf(point)` claims resolved wrongly of 1,000 in each cell.
function tuning(wrongOf = () => 10) {
  const all = points().map((point) => {
    const cells = TUNING.map((spec) => {
      const w = wrongOf(point, spec);
      const { identity, custody } = outputs(spec, FIXED, resolved({ right_same_name: 900 - w, right_other_name: 100, wrong_other_name: w, unresolved: 7 }));
      return cellOf(spec, before.cells[spec.index], identity, custody);
    });
    return pointOf(point, cells);
  });
  return { code_commit: 'a'.repeat(40), points: all, choice: choose(all) };
}

// ---- The grid and the copy ----

test('the grid is the note\'s twenty-seven points, the proposed one among them once', () => {
  const all = points();
  assert.equal(all.length, 27);
  assert.deepEqual(GRID, { claim_sigma_m: [10, 20, 30], claim_mismatch: [0, 4, 9], claim_gate: [9.21, 13.82, 18.42] });
  assert.deepEqual(all[0], { claim_sigma_m: 10, claim_mismatch: 0, claim_gate: 9.21 });
  assert.deepEqual(all[1], { claim_sigma_m: 10, claim_mismatch: 0, claim_gate: 13.82 });
  assert.deepEqual(all[26], { claim_sigma_m: 30, claim_mismatch: 9, claim_gate: 18.42 });
  assert.equal(new Set(all.map((p) => JSON.stringify(p))).size, 27);
  assert.equal(all.filter((p) => samePoint(p, PROPOSED)).length, 1);
  assert.deepEqual(PROPOSED, { claim_sigma_m: 20, claim_mismatch: 4, claim_gate: 18.42 });
});

test('the cells tuned on are the two the note names, and neither holds a seed of the gate\'s', () => {
  assert.deepEqual(
    TUNING.map((c) => [c.scenario, c.arm, c.drones, c.first, Boolean(c.custody)]),
    [['scenarios/valley-watch.json', 'decentralized', 50, 21, true], ['scenarios/valley-watch.json', 'decentralized', 12, 201, false]],
  );
  for (const c of TUNING) {
    const seeds = Array.from({ length: SEEDS }, (_, k) => c.first + k);
    assert.ok(seeds.every((s) => !(s >= 1 && s <= 20) && !(s >= 101 && s <= 120)), `${c.drones} drones`);
  }
});

test('a point runs on a copy of the scenario that differs in the three constants alone', () => {
  const scenario = { name: 'A world', terrain: 'tiles/a/tile.json', roads: 'tiles/a/roads.json', fleet: { count: 50 }, custody: { lease_s: 7 } };
  const dir = resolve('some', 'scenarios');
  const point = { claim_sigma_m: 10, claim_mismatch: 9, claim_gate: 13.82 };
  const copy = JSON.parse(scenarioFor(JSON.stringify(scenario), dir, point));
  // The constants join what the scenario's custody block already sets, and nothing else of the scenario moves.
  assert.deepEqual(copy.custody, { lease_s: 7, ...point });
  assert.deepEqual({ ...copy, custody: scenario.custody, terrain: scenario.terrain, roads: scenario.roads }, scenario);
  // The copy lies elsewhere, so the tile and the roads are named in full, from the scenario's own directory.
  assert.ok(isAbsolute(copy.terrain) && isAbsolute(copy.roads));
  assert.equal(copy.terrain, resolve(dir, 'tiles/a/tile.json'));
  assert.equal(copy.roads, resolve(dir, 'tiles/a/roads.json'));
  // A scenario with no custody block gets one of the three constants alone; a path already full is kept.
  const bare = JSON.parse(scenarioFor(JSON.stringify({ terrain: copy.terrain, roads: 'r.json' }), dir, point));
  assert.deepEqual(bare.custody, point);
  assert.equal(bare.terrain, copy.terrain);
  // A point short of a constant, and a scenario that names no tile, are refused.
  assert.throws(() => scenarioFor(JSON.stringify(scenario), dir, { claim_sigma_m: 10, claim_mismatch: 9 }), /a point needs claim_gate/);
  assert.throws(() => scenarioFor(JSON.stringify({ roads: 'r.json' }), dir, point), /names no terrain/);
});

// ---- The code's defaults, and a point run again ----

test('the code\'s default point is what params.rs declares, whatever the proposed point is', () => {
  const declares = (sigma, mismatch, gate) => `/// The claimant's error.\npub const CLAIM_SIGMA_M: f64 = ${sigma};\npub const CLAIM_MISMATCH: f64 = ${mismatch};\npub const CLAIM_GATE: f64 = ${gate};\nfn is_claim_sigma(v: &f64) -> bool {\n    *v == CLAIM_SIGMA_M\n}\n`;
  assert.deepEqual(defaultsOf(declares('20.0', '4.0', '18.42')), PROPOSED);
  // Another default than the proposed point is read as it stands: the tool assumes neither.
  assert.deepEqual(defaultsOf(declares('10.0', '0.0', '9.21')), { claim_sigma_m: 10, claim_mismatch: 0, claim_gate: 9.21 });
  // A constant declared twice, not at all, or as no number, is refused.
  assert.throws(() => defaultsOf(declares('20.0', '4.0', '18.42') + 'pub const CLAIM_GATE: f64 = 9.21;\n'), /declares CLAIM_GATE 2 times/);
  assert.throws(() => defaultsOf('pub const CLAIM_SIGMA_M: f64 = 20.0;\npub const CLAIM_GATE: f64 = 18.42;\n'), /declares CLAIM_MISMATCH 0 times/);
  assert.throws(() => defaultsOf(declares('20.0', 'f64::INFINITY', '18.42')), /declares CLAIM_MISMATCH as f64::INFINITY, which is no number/);
  // The code as committed: three numbers, and a point the grid read, so the tuning file speaks for the defaults.
  const defaults = defaultsOf(readFileSync(join(ROOT, PARAMS), 'utf8'));
  assert.deepEqual(Object.keys(defaults), KEYS);
  assert.equal(points().filter((p) => samePoint(p, defaults)).length, 1);
});

test('a point named on the command line is one of the grid\'s, or refused', () => {
  assert.deepEqual(pointNamed('20,4,18.42'), PROPOSED);
  assert.deepEqual(pointNamed('30,0,9.21'), { claim_sigma_m: 30, claim_mismatch: 0, claim_gate: 9.21 });
  for (const text of ['20,4', '20,4,18.42,1', '20,4,18', '15,4,18.42', 'proposed', '']) assert.throws(() => pointNamed(text), /is not a point of the grid/, text);
});

test('two readings differ where a count, a figure or a row differs, each place named', () => {
  const p = tuning().points[4];
  assert.deepEqual(differences(p, structuredClone(p)), []);
  const moved = structuredClone(p);
  moved.cells[0].resolutions.by_rule.missed += 1;
  moved.cells[1].rehearsal.rows[2].after[7] -= 10;
  moved.wrong = 0;
  assert.deepEqual(differences(p, moved), [
    `wrong: ${p.wrong} against 0`,
    'cells.0.resolutions.by_rule.missed: 0 against 1',
    `cells.1.rehearsal.rows.2.after.7: ${p.cells[1].rehearsal.rows[2].after[7]} against ${p.cells[1].rehearsal.rows[2].after[7] - 10}`,
  ]);
  // A figure one side lacks, a list against a value, and a value against none.
  assert.deepEqual(differences({ a: 1 }, { a: 1, b: 2 }), ['b: undefined against 2']);
  assert.deepEqual(differences({ a: [1, 2] }, { a: 3 }), ['a: [1,2] against 3']);
  assert.deepEqual(differences(1, 2), ['the whole: 1 against 2']);
  assert.deepEqual(differences({ a: null }, { a: null }), []);
});

// ---- The figure and the choice ----

test('the figure is the share of the claims resolved rightly, wrongly or missed that is wrong or missed', () => {
  const counts = resolved({ right_same_name: 60, right_other_name: 20, wrong_same_name: 5, wrong_other_name: 3, missed: 12, unresolved: 1000, claimant_on_no_vehicle: 2000, track_on_no_vehicle: 3000 }).by_rule;
  assert.equal(wrong(counts), 8);
  // 8 wrong and 12 missed of 100: the claims rightly unresolved, and the two classes counted apart, are in neither.
  assert.equal(figure(counts), 20 / 100);
  assert.equal(figure({ ...counts, unresolved: 0, claimant_on_no_vehicle: 0, track_on_no_vehicle: 0 }), 0.2);
  assert.equal(figure({ ...counts, wrong_same_name: 0, wrong_other_name: 0, missed: 0 }), 0);
  assert.throws(() => figure(resolved({ unresolved: 5 }).by_rule), /has no figure/);
});

/// Points with the given figures and wrong counts, the proposed one where `at` says.
const scored = (list) => list.map(([figureOf, wrongOf], k) => ({ ...points()[k], figure: figureOf, wrong: wrongOf }));
const PROPOSED_AT = points().findIndex((p) => samePoint(p, PROPOSED));

test('the proposed point is kept when its figure is within a twentieth of the lowest', () => {
  const list = points().map(() => [0.02, 500]);
  // The lowest is 0.01, with far fewer resolved wrongly; the proposed point is at 0.0105, a twentieth above it.
  list[0] = [0.01, 5];
  list[PROPOSED_AT] = [0.0105, 900];
  const c = choose(scored(list));
  assert.deepEqual(c.lowest, { ...points()[0], figure: 0.01 });
  assert.equal(c.margin, 0.01 / 20);
  assert.equal(c.proposed_kept, true);
  assert.deepEqual(c.chosen, PROPOSED);
  assert.deepEqual(c.within, [points()[0], PROPOSED]);
  assert.deepEqual(c.proposed, { ...PROPOSED, figure: 0.0105, wrong: 900 });
});

test('outside a twentieth of the lowest, the point within it with the fewest resolved wrongly is chosen', () => {
  const list = points().map(() => [0.02, 500]);
  // Three points within a twentieth of the lowest, 0.01: the lowest itself with 50 wrong, and two with 30.
  list[0] = [0.01, 50];
  list[3] = [0.0104, 30];
  list[7] = [0.0102, 30];
  // One with fewer wrong still, just outside the twentieth; the proposed point further out.
  list[9] = [0.010501, 1];
  list[PROPOSED_AT] = [0.0106, 0];
  const c = choose(scored(list));
  assert.equal(c.proposed_kept, false);
  assert.deepEqual(c.within, [points()[0], points()[3], points()[7]]);
  // Fewest wrong, and of the two with as few, the lower figure.
  assert.deepEqual(c.chosen, points()[7]);
  // With equal figures too, the grid's order decides.
  list[7] = [0.0104, 30];
  assert.deepEqual(choose(scored(list)).chosen, points()[3]);
});

test('a twentieth read as 0.05 of the share is given beside, and can choose otherwise', () => {
  const list = points().map(() => [0.2, 500]);
  list[0] = [0.01, 50];
  list[PROPOSED_AT] = [0.04, 900];
  const c = choose(scored(list));
  // A twentieth of the lowest figure is 0.0005: the proposed point, at 0.04, is outside it, and the lowest is chosen.
  assert.equal(c.proposed_kept, false);
  assert.deepEqual(c.chosen, points()[0]);
  // Within 0.05 of the lowest it is inside, and kept.
  assert.equal(c.absolute.margin, 0.05);
  assert.equal(c.absolute.proposed_kept, true);
  assert.deepEqual(c.absolute.chosen, PROPOSED);
  assert.throws(() => choose(scored(list).filter((p) => !samePoint(p, PROPOSED))), /has not the proposed point/);
});

// ---- The rehearsal ----

test('the rehearsal is the gate\'s rows on a tuning cell: eight with custody, five without', () => {
  const [fifty, twelve] = TUNING;
  const a = outputs(fifty, FIXED, resolved({ right_same_name: 10 }));
  const r = rehearsal(before.cells[fifty.index], a.identity, a.custody);
  assert.deepEqual(r.rows.map((row) => row.row), [1, 2, 3, 4, 5, 6, 7, 8]);
  // Repaired: every row holds. Row 1's figures after are the seeds', in order, and its means theirs.
  assert.deepEqual([r.holds, r.fails], [[1, 2, 3, 4, 5, 6, 7, 8], []]);
  assert.deepEqual(r.rows[0].after, Array.from({ length: SEEDS }, (_, k) => k % 2));
  assert.equal(r.rows[0].after_mean, 0.5);
  assert.equal(r.rows[0].before_mean, (4 * 7 + 5 * 7 + 6 * 6) / 20);
  assert.equal(r.rows[0].rule, 'falls');
  assert.ok(!('pairs' in r.rows[0]));
  const b = outputs(twelve, FIXED, resolved({ right_same_name: 10 }));
  assert.deepEqual(rehearsal(before.cells[twelve.index], b.identity, b.custody).rows.map((row) => row.row), [1, 2, 3, 4, 5]);
  // The fault still in place fails the four rows that must fall, and too many transfers fails row 7.
  const same = outputs(fifty, FAULT, resolved({ right_same_name: 10 }));
  assert.deepEqual(rehearsal(before.cells[fifty.index], same.identity, same.custody).fails, [1, 2, 3, 4]);
  const churned = outputs(fifty, (k) => ({ ...FIXED(k), transfers: 67 }), resolved({ right_same_name: 10 }));
  assert.deepEqual(rehearsal(before.cells[fifty.index], churned.identity, churned.custody).fails, [7]);
});

test('a rehearsal refuses a run on other seeds, or custody on one side alone', () => {
  const [fifty, twelve] = TUNING;
  const a = outputs(fifty, FIXED, resolved({ right_same_name: 10 }));
  const shifted = { ...a.identity, seeds: a.identity.seeds.map((s) => ({ ...s, seed: s.seed + 1 })) };
  assert.throws(() => rehearsal(before.cells[fifty.index], shifted, a.custody), /not run on the seeds/);
  assert.throws(() => rehearsal(before.cells[fifty.index], a.identity, null), /custody stands beside/);
  const b = outputs(twelve, FIXED, resolved({ right_same_name: 10 }));
  assert.throws(() => rehearsal(before.cells[twelve.index], b.identity, a.custody), /custody stands beside/);
  assert.throws(() => cellOf(twelve, before.cells[twelve.index], a.identity, null), /is not 12 drones/);
});

// ---- A tuning file ----

test('a point\'s figures are its cells\', and a tuning made of them is sound', () => {
  const t = tuning((point, spec) => (spec.drones === 50 ? 10 : 30));
  const p = t.points[0];
  assert.deepEqual(p.cells.map((c) => [c.drones, c.seeds, c.skein_check_identity]), [[50, [21, 40], '--seeds 20 --first 21'], [12, [201, 220], '--seeds 20 --first 201 --drones 12']]);
  assert.deepEqual(p.cells.map((c) => [c.figure, c.wrong]), [[10 / 1000, 10], [30 / 1000, 30]]);
  // The mean of the two cells' figures, not the pooled share; and the sum of their wrong.
  assert.deepEqual([p.figure, p.wrong], [(0.01 + 0.03) / 2, 40]);
  assert.equal(p.cells[0].figure_by_name, 3 / 1007);
  assert.deepEqual(problems(t, before), []);
});

test('a tuning whose figures, rows, points or choice are not its own is found without a run', () => {
  const sound = () => structuredClone(tuning((point) => (samePoint(point, PROPOSED) ? 10 : 12)));
  const found = (edit) => {
    const t = sound();
    edit(t);
    return problems(t, before);
  };
  assert.deepEqual(found(() => {}), []);
  assert.match(found((t) => (t.code_commit = 'HEAD'))[0], /code_commit/);
  assert.match(found((t) => t.points.reverse())[0], /not the grid's twenty-seven, in order/);
  assert.match(found((t) => t.points.pop())[0], /not the grid's twenty-seven/);
  assert.match(found((t) => (t.points[4].cells[0].figure = 0.5))[0], /10, 4, 13.82, 50 drones: its figures are not its counts'/);
  assert.match(found((t) => (t.points[4].cells[1].resolutions.by_rule.missed += 1))[0], /12 drones: by_rule does not add up/);
  assert.match(found((t) => (t.points[4].figure = 0))[0], /its figures are not its cells'/);
  assert.match(found((t) => (t.points[4].cells[0].rehearsal.rows[2].after[5] += 1))[0], /rehearsal row 3's after_mean/);
  assert.match(found((t) => (t.points[4].cells[0].rehearsal.rows[6].holds = false))[0], /rehearsal row 7's holds/);
  assert.match(found((t) => t.points[4].cells[0].rehearsal.rows.pop())[0], /has not rows 1 to 8/);
  assert.match(found((t) => t.points[4].cells[1].rehearsal.holds.pop())[0], /the rehearsal's lists/);
  assert.match(found((t) => t.points[4].cells.pop())[0], /has not the two tuning cells/);
  assert.match(found((t) => (t.choice.chosen = t.points[0]))[0], /the choice is not the rule's/);
  // A count that makes another point the lowest moves the choice with it: the file's old choice is found stale.
  assert.match(
    found((t) => {
      for (const c of t.points[0].cells) {
        c.resolutions.by_rule.wrong_other_name -= 6;
        c.resolutions.by_rule.right_same_name += 6;
        Object.assign(c, { figure: figure(c.resolutions.by_rule), wrong: wrong(c.resolutions.by_rule) });
      }
      Object.assign(t.points[0], { figure: t.points[0].cells[0].figure, wrong: 12 });
    })[0],
    /the choice is not the rule's/,
  );
});

// ---- The radio probe ----

/// skein check-identity's output on the probe's cell, every seed from `figures`.
const radioOutput = (figures, resolutions) => ({
  drones: 50,
  vehicles: 12,
  ticks: 12000,
  resolutions,
  seeds: Array.from({ length: SEEDS }, (_, k) => identityRow(RADIO_PROBE.first + k, figures(k))),
});

test('the radio probe is the radio channel at fifty drones on the tuning cell\'s seeds, none of them the gate\'s', () => {
  assert.deepEqual(RADIO_PROBE, { scenario: 'scenarios/valley-watch-radio.json', arm: 'decentralized', drones: 50, first: 21 });
  assert.equal(RADIO_PROBE.first, TUNING[0].first);
  const seeds = Array.from({ length: SEEDS }, (_, k) => RADIO_PROBE.first + k);
  assert.ok(seeds.every((s) => !(s >= 1 && s <= 20) && !(s >= 101 && s <= 120)));
});

test('the probe\'s rows are the count\'s figures for rows 1 to 5, a seed each and their mean, with no verdict', () => {
  const rows = countRows(radioOutput(FIXED, resolved({ right_same_name: 10 })));
  assert.deepEqual(rows.map((r) => r.row), [1, 2, 3, 4, 5]);
  assert.deepEqual(rows[0].by_seed, Array.from({ length: SEEDS }, (_, k) => k % 2));
  assert.equal(rows[0].mean, 0.5);
  assert.deepEqual(rows[2].by_seed, Array.from({ length: SEEDS }, (_, k) => 700 + 10 * k));
  assert.equal(rows[2].mean, 795);
  assert.equal(rows[4].mean, rows[4].by_seed.reduce((a, b) => a + b, 0) / SEEDS);
  assert.ok(Math.abs(rows[4].mean - 0.06) < 1e-12);
  for (const r of rows) assert.deepEqual(Object.keys(r), ['row', 'figure', 'mean', 'by_seed']);
  const broken = radioOutput(FIXED, resolved({ right_same_name: 10 }));
  broken.seeds[3].identity.on_duty_beyond_slots.mean = null;
  assert.throws(() => countRows(broken), /row 4 has a figure that is not a number/);
});

test('a probe is its counts\' figures with the ideal cell\'s beside them, and one that is not is found without a run', () => {
  const t = tuning((point, spec) => (spec.drones === 50 ? 10 : 30));
  const at = points()[4];
  const counts = resolved({ right_same_name: 880, right_other_name: 100, wrong_other_name: 12, missed: 8, unresolved: 7 }, { right_same_name: 880, missed: 120, unresolved: 7 });
  const made = () => ({ code_commit: 'c'.repeat(40), ...radioProbe(radioOutput(FIXED, counts), at, t) });
  const probe = made();
  assert.deepEqual(probe.constants, at);
  assert.deepEqual(probe.cell, { scenario: 'scenarios/valley-watch-radio.json', arm: 'decentralized', drones: 50, seeds: [21, 40], skein_check_identity: '--scenario scenarios/valley-watch-radio.json --seeds 20 --first 21' });
  // 12 wrong and 8 missed of 1,000 by the rule; 120 missed of 1,000 by name.
  assert.deepEqual([probe.figure, probe.figure_by_name, probe.wrong], [20 / 1000, 120 / 1000, 12]);
  // Beside it, the fifty-drone tuning cell at the same point: its figures, and each row's mean before and after.
  const ideal = t.points[4].cells[0];
  assert.deepEqual(idealBeside(t, at), probe.ideal);
  assert.deepEqual([probe.ideal.figure, probe.ideal.wrong, probe.ideal.read], [ideal.figure, 10, ideal.resolutions.read]);
  assert.deepEqual(probe.ideal.rows.map((r) => r.row), [1, 2, 3, 4, 5]);
  assert.deepEqual(probe.ideal.rows[0], { row: 1, before_mean: ideal.rehearsal.rows[0].before_mean, after_mean: 0.5 });
  assert.deepEqual(radioProblems(probe, t), []);
  const found = (edit) => {
    const p = structuredClone(made());
    edit(p);
    return radioProblems(p, t);
  };
  assert.match(found((p) => (p.code_commit = 'HEAD'))[0], /code_commit/);
  assert.match(found((p) => (p.cell.seeds = [1, 20]))[0], /the cell is not the radio probe's/);
  assert.match(found((p) => (p.cell.scenario = 'scenarios/valley-watch.json'))[0], /the cell is not the radio probe's/);
  assert.match(found((p) => delete p.constants.claim_gate)[0], /the constants are not three numbers/);
  assert.match(found((p) => (p.resolutions.by_rule.missed += 1))[0], /by_rule does not add up/);
  assert.match(found((p) => (p.figure = 0))[0], /its figures are not its counts'/);
  assert.match(found((p) => (p.rows[2].by_seed[4] += 1))[0], /row 3's mean is not its seeds'/);
  assert.match(found((p) => p.rows.pop())[0], /has not rows 1 to 5/);
  assert.match(found((p) => (p.ideal.figure = 0))[0], /the ideal cell beside it is not the tuning file's/);
  // At a point the tuning has not, or a run of another cell, there is no probe.
  assert.throws(() => idealBeside({ points: t.points.slice(0, 3) }, at), /has no point at the constants/);
  assert.throws(() => radioProbe({ ...radioOutput(FIXED, counts), drones: 12 }, at, t), /is not 50 drones/);
});

// ---- What is committed ----

test('no committed scenario selects a constant of the rule', () => {
  const dirs = ['scenarios', 'tools/parity/fixtures', 'web/public'];
  let files = 0;
  for (const dir of dirs) {
    if (!existsSync(join(ROOT, dir))) continue;
    for (const name of readdirSync(join(ROOT, dir)).filter((n) => n.endsWith('.json'))) {
      files += 1;
      const text = readFileSync(join(ROOT, dir, name), 'utf8');
      for (const key of KEYS) assert.ok(!text.includes(key), `${dir}/${name} sets ${key}`);
    }
  }
  assert.ok(files >= 15, `${files} scenario files read`);
});

test('the committed tuning is sound, was paired with the committed before, and holds no seed of the gate\'s', { skip: !existsSync(join(ROOT, 'docs/perf/identity/tuning.json')) }, () => {
  const t = read('docs/perf/identity/tuning.json');
  assert.deepEqual(problems(t, read('docs/perf/identity/before.json')), []);
  assert.deepEqual(t.grid, GRID);
  assert.deepEqual(t.proposed, PROPOSED);
  assert.deepEqual(t.cells.map((c) => [c.scenario, c.arm, c.drones, c.seeds, c.before_cell, c.rows]), [['scenarios/valley-watch.json', 'decentralized', 50, [21, 40], 5, 8], ['scenarios/valley-watch.json', 'decentralized', 12, [201, 220], 6, 5]]);
  for (const p of t.points) assert.deepEqual(p.cells.map((c) => c.seeds), [[21, 40], [201, 220]]);
});

test('the committed radio probe is sound, at the code\'s defaults, and holds no seed of the gate\'s', { skip: !existsSync(join(ROOT, 'docs/perf/identity/radio-probe.json')) }, () => {
  const probe = read('docs/perf/identity/radio-probe.json');
  assert.deepEqual(radioProblems(probe, read('docs/perf/identity/tuning.json')), []);
  assert.deepEqual(probe.cell.seeds, [21, 40]);
  assert.deepEqual([probe.cell.scenario, probe.cell.arm, probe.cell.drones], ['scenarios/valley-watch-radio.json', 'decentralized', 50]);
  // The scenario sets no constant, so the probe ran at the code's defaults: if they move, it is another point's.
  assert.deepEqual(probe.constants, defaultsOf(readFileSync(join(ROOT, PARAMS), 'utf8')));
  for (const r of probe.rows) assert.equal(r.by_seed.length, SEEDS);
});

// ---- The jammed probe ----

/// skein check-identity's output on the jammed probe's cell on one commit: every seed from `figures`, each run named
/// by a digest that begins with `tag`. Code that resolves claims counts them; code before it has no such count.
const contestedOutput = (figures, tag, resolutions) => ({
  drones: 50,
  vehicles: 12,
  ticks: 12000,
  ...(resolutions ? { resolutions } : {}),
  seeds: Array.from({ length: SEEDS }, (_, k) => ({ ...identityRow(CONTESTED_PROBE.first + k, figures(k)), final_digest: `${tag}${String(k).padStart(2, '0')}`.padEnd(64, '0') })),
});

test('the jammed probe is Valley Watch with its jammers on, on the tuning cell\'s seeds, and its before is the commit before the rule', () => {
  assert.deepEqual(CONTESTED_PROBE, { scenario: 'scenarios/valley-watch-contested.json', arm: 'decentralized', drones: 50, first: 21 });
  assert.ok(existsSync(join(ROOT, CONTESTED_PROBE.scenario)));
  assert.equal(CONTESTED_PROBE.first, TUNING[0].first);
  const seeds = Array.from({ length: SEEDS }, (_, k) => CONTESTED_PROBE.first + k);
  assert.ok(seeds.every((s) => !(s >= 1 && s <= 20) && !(s >= 101 && s <= 120)));
  assert.match(CONTESTED_BEFORE, /^[0-9a-f]{40}$/);
});

test('a jammed probe pairs its two halves seed by seed with no verdict, and one that is not sound is found without a run', () => {
  const at = points()[4];
  const counts = resolved({ right_same_name: 880, right_other_name: 100, wrong_other_name: 12, missed: 8, unresolved: 7 }, { right_same_name: 880, missed: 120, unresolved: 7 });
  const made = () => {
    const before = contestedHalf(contestedOutput(FAULT, 'b'), CONTESTED_BEFORE);
    const after = contestedHalf(contestedOutput(FIXED, 'a', counts), 'c'.repeat(40));
    return contestedProbe(before, after, at);
  };
  const probe = made();
  assert.deepEqual(probe.constants, at);
  assert.deepEqual(probe.cell, { scenario: 'scenarios/valley-watch-contested.json', arm: 'decentralized', drones: 50, seeds: [21, 40], skein_check_identity: '--scenario scenarios/valley-watch-contested.json --seeds 20 --first 21' });
  // Each half: the commit it was read on, a digest a seed, and rows 1 to 5. The "before" resolved no claim.
  assert.deepEqual(Object.keys(probe.before), ['code_commit', 'vehicles', 'ticks', 'final_digest', 'rows']);
  assert.deepEqual(Object.keys(probe.after), ['code_commit', 'vehicles', 'ticks', 'final_digest', 'resolutions', 'figure', 'figure_by_name', 'wrong', 'rows']);
  assert.equal(probe.before.code_commit, CONTESTED_BEFORE);
  assert.deepEqual(probe.before.rows, countRows(contestedOutput(FAULT, 'b')));
  assert.deepEqual([probe.after.figure, probe.after.figure_by_name, probe.after.wrong], [20 / 1000, 120 / 1000, 12]);
  // Paired, a seed with itself: row 1 is 4, 5 or 6 before and 0 or 1 after.
  const d = Array.from({ length: SEEDS }, (_, k) => 4 + (k % 3) - (k % 2));
  const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const se = Math.sqrt(d.reduce((sum, x) => sum + (x - meanOf(d)) ** 2, 0) / (SEEDS - 1) / SEEDS);
  assert.deepEqual(probe.paired[0], { row: 1, figure: probe.before.rows[0].figure, before_mean: 4.95, after_mean: 0.5, mean_before_less_after: meanOf(d), standard_error: se });
  assert.deepEqual(probe.paired.map((r) => r.row), [1, 2, 3, 4, 5]);
  assert.deepEqual(contestedPairs(probe.before, probe.after), probe.paired);
  // No row holds or fails: the probe gates nothing.
  for (const r of probe.paired) assert.ok(!('holds' in r) && !('rule' in r));
  assert.deepEqual(contestedProblems(probe), []);
  const found = (edit) => {
    const p = structuredClone(made());
    edit(p);
    return contestedProblems(p);
  };
  assert.match(found((p) => (p.cell.seeds = [1, 20]))[0], /the cell is not the jammed probe's/);
  assert.match(found((p) => (p.cell.scenario = 'scenarios/valley-watch-radio.json'))[0], /the cell is not the jammed probe's/);
  assert.match(found((p) => delete p.constants.claim_gate)[0], /the constants are not three numbers/);
  // The "before" is one commit's reading, and no other's: not the after's commit, and no count of claims resolved.
  assert.match(found((p) => (p.before.code_commit = 'c'.repeat(40)))[0], /the before is not a reading of d6ce1ee/);
  assert.match(found((p) => (p.after.code_commit = p.before.code_commit))[0], /the after's code_commit is not a commit hash of its own/);
  assert.match(found((p) => (p.before.resolutions = p.after.resolutions))[0], /the before resolves claims/);
  assert.match(found((p) => delete p.after.resolutions)[0], /the after has no claims resolved/);
  assert.match(found((p) => (p.after.resolutions.by_rule.missed += 1))[0], /by_rule does not add up/);
  assert.match(found((p) => (p.after.figure = 0))[0], /the after's figures are not its counts'/);
  assert.match(found((p) => (p.before.rows[2].by_seed[4] += 1))[0], /the before's row 3's mean is not its seeds'/);
  assert.match(found((p) => p.after.rows.pop())[0], /the after has not rows 1 to 5/);
  assert.match(found((p) => p.before.final_digest.pop())[0], /the before has not a final digest for each of its 20 seeds/);
  assert.match(found((p) => (p.after.final_digest[3] = p.before.final_digest[3]))[0], /they are not two behaviours/);
  assert.match(found((p) => (p.paired[0].standard_error = 0))[0], /the paired rows are not the two halves'/);
  assert.match(found((p) => (p.paired[4].after_mean += 1))[0], /the paired rows are not the two halves'/);
  // A run of another cell or of an arm is no half of it.
  assert.throws(() => contestedHalf({ ...contestedOutput(FAULT, 'b'), drones: 12 }, CONTESTED_BEFORE), /is not 50 drones on 20 seeds from 21/);
  assert.throws(() => contestedHalf({ ...contestedOutput(FAULT, 'b'), seeds: contestedOutput(FAULT, 'b').seeds.slice(1) }, CONTESTED_BEFORE), /is not 50 drones on 20 seeds from 21/);
  assert.throws(() => contestedHalf({ ...contestedOutput(FAULT, 'b'), arm: 'allocation central' }, CONTESTED_BEFORE), /ran an arm/);
});

test('the committed jammed probe is sound, its before the reading of the commit before the rule, and it gives the note\'s table', { skip: !existsSync(join(ROOT, 'docs/perf/identity/contested-probe.json')) }, () => {
  const probe = read('docs/perf/identity/contested-probe.json');
  assert.deepEqual(contestedProblems(probe), []);
  assert.deepEqual([probe.cell.scenario, probe.cell.arm, probe.cell.drones, probe.cell.seeds], ['scenarios/valley-watch-contested.json', 'decentralized', 50, [21, 40]]);
  assert.equal(probe.before.code_commit, CONTESTED_BEFORE);
  // The scenario sets no constant, so the "after" ran at the code's defaults: if they move, it is another point's.
  assert.deepEqual(probe.constants, defaultsOf(readFileSync(join(ROOT, PARAMS), 'utf8')));
  // The design note's table (its second addendum, "The radio channel, and a jammed one"), as it rounds each figure.
  const to = (places) => (x) => Number(x.toFixed(places));
  const [r1, r2, r3, r4, r5] = probe.paired;
  assert.deepEqual([r1.before_mean, r1.after_mean].map(to(2)), [14.15, 7.65]);
  assert.deepEqual([r2.before_mean, r2.after_mean].map(to(2)), [11.8, 7.15]);
  assert.deepEqual([r3.before_mean, r3.after_mean].map(to(0)), [23372, 14104]);
  assert.deepEqual([r4.before_mean, r4.after_mean].map(to(2)), [4.04, 2.69]);
  assert.deepEqual([r5.before_mean, r5.after_mean].map(to(3)), [0.104, 0.052]);
  assert.deepEqual([r1.mean_before_less_after, r1.standard_error].map(to(2)), [6.5, 1.16]);
  // And the claims that are read there: 0.52 % wrong or missed by the rule, 14.5 % by name.
  assert.deepEqual([to(4)(probe.after.figure), to(3)(probe.after.figure_by_name)], [0.0052, 0.145]);
});

// ---- What a run of this tool could put over a reading no code can make again ----
//
// The jammed probe's "before" half is a reading of `CONTESTED_BEFORE`, and that code is gone. `--contested` keeps the
// half from the committed file. `--contested --before RAW.json` took it from a saved output, on the word of whoever
// passed it, and would have put any count that resolves no claim in its place: refused now, once the file holds one.
// The half's bytes as it is written in the file, pinned: to change them is to say in the design note why another
// reading of that commit stands there.
const CONTESTED_BEFORE_SHA256 = '3f3d2a2b4b6c72f784c8c92b40503142cdff6da8710f43005286ccb03227ab26';
const TOOL = join(ROOT, 'tools/metrics/identity-tuning.mjs');
const NO_RUN = 'identity: a run would begin here, and IDENTITY_TUNING_NO_RUN is set';
/// The tool's own stop, read in its source before the tool is ever started: the first line of `built`, the one place
/// that builds, which every run goes through. A tool without it is not started by any test here.
function stopStands() {
  const source = readFileSync(TOOL, 'utf8');
  const [into, stop, build] = ['function built() {', "if (process.env.IDENTITY_TUNING_NO_RUN) fail('a run would begin here, and IDENTITY_TUNING_NO_RUN is set');", "execFileSync('cargo', ['build'"].map((line) => source.indexOf(line));
  assert.ok(into > 0 && into < stop && stop < build, `built at ${into}, the stop at ${stop}, the build at ${build}`);
  assert.equal(source.indexOf("execFileSync('cargo'"), build);
  // Nothing runs `skein` but through `built`: its one use is inside it.
  assert.equal(source.split('promisify(execFile)').length, 2);
  assert.ok(source.indexOf('promisify(execFile)') > build && source.indexOf('promisify(execFile)') < source.indexOf('return { commit, skein };'));
}
/// The tool, asked for its refusals alone: with `IDENTITY_TUNING_NO_RUN` set it builds and runs nothing, whatever a
/// refusal lets through, so no test here can make a run, write a file or print a reading.
const tool = (...args) => {
  stopStands();
  return spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', env: { ...process.env, IDENTITY_TUNING_NO_RUN: '1' } });
};

test('the jammed probe\'s before half is the reading as it was kept: its bytes pinned, and --contested --before refuses to put another in its place, before any run', () => {
  const file = join(ROOT, 'docs/perf/identity/contested-probe.json');
  const bytes = readFileSync(file);
  const probe = JSON.parse(bytes.toString('utf8'));
  assert.equal(createHash('sha256').update(JSON.stringify(probe.before)).digest('hex'), CONTESTED_BEFORE_SHA256);
  // Another count that resolves no claim, as a saved output of the cell: sound as a half, and not the one kept.
  const other = contestedHalf(contestedOutput(FAULT, 'b'), CONTESTED_BEFORE);
  assert.notDeepEqual(other, probe.before);
  const dir = mkdtempSync(join(tmpdir(), 'identity-tuning-test-'));
  try {
    const raw = join(dir, 'raw.json');
    writeFileSync(raw, JSON.stringify(contestedOutput(FAULT, 'b')));
    const ran = tool('--contested', '--before', raw);
    assert.notEqual(ran.status, 0);
    assert.ok(ran.stderr.includes(`identity: ${keptBefore('docs/perf/identity/contested-probe.json')}`), ran.stderr);
    // It is this refusal and not the tests' own stop, nothing was built or written, and the file is as it was.
    assert.ok(!ran.stderr.includes(NO_RUN), ran.stderr);
    assert.equal(ran.stdout, '');
    assert.ok(!/wrote |Compiling|Finished/.test(ran.stderr), ran.stderr);
    assert.deepEqual(readFileSync(file), bytes);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const why = keptBefore('FILE', 'abc');
  assert.ok(why.startsWith('FILE holds a "before" already, the reading of abc kept as it was read'), why);
  assert.ok(why.includes('--verify-contested'), why);
});

// What the writing modes do on this code, said here so that it is known and not found out by running one. Each would
// build, run its cell on the code as it stands and rewrite its file as a reading of that code's commit. Each file is a
// reading of the commit it names, and the code has changed since every one of them, so each mode refuses before
// anything is built: by its own refusal, and not by the tests' stop. `--points` writes no file and refuses nothing:
// under the stop it ends where its run would begin.
test('the grid, --radio and --contested refuse to write over a reading of other code, before any run; --points, which writes nothing, ends where its run would begin', () => {
  const names = ['tuning.json', 'radio-probe.json', 'contested-probe.json'];
  const files = names.map((name) => join(ROOT, 'docs/perf/identity', name));
  const before = files.map((path) => readFileSync(path));
  const held = before.map((bytes) => JSON.parse(bytes.toString('utf8')));
  const commits = [held[0].code_commit, held[1].code_commit, held[2].after.code_commit];
  for (const [i, args] of [[], ['--radio'], ['--contested']].entries()) {
    const ran = tool(...args);
    assert.notEqual(ran.status, 0, args.join(' '));
    assert.ok(ran.stderr.includes(`identity: ${writtenOn(`docs/perf/identity/${names[i]}`, commits[i])}`), ran.stderr);
    assert.ok(!ran.stderr.includes(NO_RUN), ran.stderr);
    assert.equal(ran.stdout, '', args.join(' '));
    assert.ok(!/wrote |Compiling|Finished/.test(ran.stderr), ran.stderr);
  }
  const points = tool('--points', '10,4,18.42');
  assert.notEqual(points.status, 0);
  assert.ok(points.stderr.includes(NO_RUN), points.stderr);
  assert.equal(points.stdout, '');
  assert.ok(!/wrote |Compiling|Finished/.test(points.stderr), points.stderr);
  assert.deepEqual(files.map((path) => readFileSync(path)), before);
  const why = writtenOn('FILE', 'abc');
  assert.ok(why.startsWith('FILE is a reading of abc, and the code has changed since'), why);
});
