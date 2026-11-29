// Tests of tools/metrics/identity-lib.mjs and of identity.mjs's modes that run no engine: the gate over synthetic
// readings, a case that holds and a case that fails for each of its eight rows; and the guard on the committed
// "before", which outlives the code it was read on.
//   node --test 'tools/metrics/*.test.mjs'
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CELLS, GATE, NOT_COUNTABLE, SEEDS, besideRow7, cellCommand, gate, mean, meansOf, problems, standardError, transfersFromAnotherName, writtenOn } from './identity-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BEFORE = join(ROOT, 'docs/perf/identity/before.json');
/// The committed "before", byte for byte. It cannot be made again once the auction decides differently, so a change
/// to it is a change to what the gate is held to: it shows here, in review, and nowhere else.
const BEFORE_SHA256 = 'ac7afd00872dae77e166d92dad9ec694714b50a05f25641ca68e457a8dce6cff';

// ---- Synthetic readings ----

/// One seed's row of a cell, from the figures the gate reads; the rest are filled in so that the row has the count's
/// shape, each from a figure of its own so that a mean read from another's field shows.
const row = (seed, f) => ({
  seed,
  final_digest: `digest ${seed}`,
  identity: {
    ticks: 12000,
    duplicate_custody: { episodes: 100 + seed, vehicle_ticks: f.vehicleTicks, over_30s: f.over30, over_30s_vehicle_ticks: 300 * f.over30 + seed, longest_s: 100 + seed },
    duplicate_custody_bridged: { gaps_under_ticks: 10, episodes: 60 + seed, over_30s: f.bridged, longest_s: 110 + seed },
    surplus_custodians: { mean: f.onDuty / 2, custodian_ticks: Math.round(6000 * f.onDuty), mean_under_two_names: f.onDuty / 4, custodian_ticks_under_two_names: Math.round(3000 * f.onDuty) },
    on_duty_beyond_slots: { mean: f.onDuty, drone_ticks: Math.round(12000 * f.onDuty) },
    unattended_vehicles: {
      mean: 1.9 + f.left,
      never_attended: seed % 2,
      from_first_attended: { mean: f.left, vehicle_ticks: Math.round(12000 * f.left), over_30s: seed % 3 },
      episodes: { episodes: 90 + seed, vehicle_ticks: Math.round(12000 * (1.9 + f.left)), over_30s: 9, over_30s_vehicle_ticks: 20000 + seed, longest_s: 400 + seed },
    },
    names: {
      samples: 12000,
      names_on_two_vehicles: { mean: 1 + seed / 100, total: 12000 + 120 * seed, samples_with_any: 3000 },
      vehicles_under_two_names: { mean: 1.5 + seed / 100, total: 18000 + 120 * seed, samples_with_any: 2900 },
    },
  },
});

/// `f.renamed`, where a reading has it, is the seed's transfers from a claim under another name: a "before" was read
/// on code that could not count them, and its rows have none.
const custodyRow = (seed, f) => ({
  seed,
  custody_fraction: f.custody,
  churn: {
    transfers: f.transfers,
    ...(f.renamed === undefined ? {} : { transfers_from_another_name: f.renamed }),
    per_held_vehicle_minute: f.transfers / 200,
    rapid: 30,
    sub_second: 10,
    same_tick: 5,
    flips: f.flips,
    chains: 0,
  },
});

/// A reading of the count's seven cells, the gate's cell from `figures(k)` for its k-th seed, 0 to 19.
function reading(which, figures) {
  const cells = CELLS.map((spec, c) => {
    const { args, armFlags } = cellCommand(spec);
    const of = (k) => (c === 0 ? figures(k) : BASE(k));
    const rows = Array.from({ length: SEEDS }, (_, k) => row(spec.first + k, of(k)));
    const cell = {
      role: spec.role,
      scenario: spec.scenario,
      arm: spec.arm,
      drones: spec.drones,
      seeds: [spec.first, spec.first + SEEDS - 1],
      skein_check_identity: args.join(' '),
      arm_flags: armFlags,
      vehicles: 12,
      ticks: 12000,
      mean: meansOf(rows),
      by_seed: rows,
    };
    if (spec.custody) {
      const seeds = rows.map((r, k) => custodyRow(r.seed, of(k)));
      cell.custody = { skein_check_custody: 'made up', rule: { MaxAge: { max_age_s: 5.0 } }, mean: mean(seeds.map((s) => s.custody_fraction)), seeds };
    }
    return cell;
  });
  return { about: 'made up', reading: which, code_commit: (which === 'before' ? 'b' : 'a').repeat(40), cells };
}

/// The made-up "before": episodes over 30 s between 1 and 11 a seed, three quarters of them left when gaps are
/// bridged, and figures of the size the committed reading has.
const OVER_30S = [1, 8, 2, 2, 11, 3, 4, 11, 6, 2, 1, 2, 4, 4, 4, 8, 7, 1, 4, 6];
const BASE = (k) => ({
  over30: OVER_30S[k],
  bridged: Math.ceil(0.75 * OVER_30S[k]),
  vehicleTicks: 8000 + 100 * k,
  onDuty: 0.8 + 0.01 * k,
  left: 0.08 + 0.001 * k,
  custody: 0.83 + 0.001 * (k % 5),
  transfers: 60,
  flips: 2,
});
const before = reading('before', BASE);
/// An "after" in which the fault is gone and nothing else moved: every row holds.
const REPAIRED = (k) => ({ ...BASE(k), over30: 0, bridged: 0, vehicleTicks: 400 + 10 * k, onDuty: 0.08 });
/// The gate over the made-up "before" and an "after" that is the repaired one but for `change(k)`.
const after = (change = () => ({})) => gate(before, reading('after', (k) => ({ ...REPAIRED(k), ...change(k, BASE(k)) })));
const holds = (g) => g.rows.map((r) => r.holds);
const ALL = Array(8).fill(true);
const but = (...rows) => ALL.map((_, k) => !rows.includes(k + 1));

test('the made-up readings are sound, and a repaired after passes every row', () => {
  assert.deepEqual(problems(before), []);
  assert.deepEqual(problems(reading('after', REPAIRED)), []);
  const g = after();
  assert.deepEqual(holds(g), ALL);
  assert.equal(g.passed, true);
  assert.deepEqual(g.cell, { scenario: 'scenarios/valley-watch.json', arm: 'decentralized', drones: 50, seeds: [1, 20] });
  assert.deepEqual([g.before_code_commit, g.after_code_commit], ['b'.repeat(40), 'a'.repeat(40)]);
  // Eight rows in the note's order, each with every seed's pair.
  assert.deepEqual(g.rows.map((r) => r.row), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(g.rows.map((r) => r.rule), ['falls', 'falls', 'falls', 'falls', 'does_not_rise', 'does_not_fall', 'within_a_tenth', 'within_one_a_seed']);
  for (const r of g.rows) assert.deepEqual(r.pairs.map((p) => p.seed), Array.from({ length: 20 }, (_, k) => k + 1));
  // Row 1 reads the spec's figure: its pairs are the made-up list and none after, and its mean is the list's.
  const one = g.rows[0];
  assert.deepEqual(one.pairs.map((p) => [p.before, p.after]), OVER_30S.map((n) => [n, 0]));
  assert.deepEqual([one.before_mean, one.after_mean, one.mean_before_less_after], [4.55, 0, 4.55]);
  // Each row reads its own figure of the cell.
  const fourth = BASE(3);
  assert.deepEqual(
    g.rows.map((r) => [r.pairs[3].before, r.pairs[3].after]),
    [[2, 0], [2, 0], [8300, 430], [fourth.onDuty, 0.08], [fourth.left, fourth.left], [fourth.custody, fourth.custody], [60, 60], [2, 2]],
  );
});

test('the standard error is the sample standard deviation of the differences over the root of their number', () => {
  // 1, 2, 3, 4: mean 2.5, squared deviations 5, sample variance 5/3, over 4 seeds.
  assert.equal(standardError([1, 2, 3, 4]), Math.sqrt(5 / 3 / 4));
  assert.equal(standardError([3, 3, 3, 3]), 0);
  // The made-up list of episodes over 30 s: a standard deviation of 3.1 on a mean of 4.55, as the note says of the
  // committed one, so 0.70 over twenty seeds.
  assert.equal(mean(OVER_30S), 4.55);
  assert.ok(Math.abs(standardError(OVER_30S) * Math.sqrt(20) - 3.1) < 0.05);
  assert.equal(after().rows[0].standard_error, standardError(OVER_30S));
});

test('row 1, the spec\'s episodes over 30 s: holds on a fall beyond two standard errors and fails without one', () => {
  // Unchanged: no fall at all.
  assert.deepEqual(holds(after((k, b) => ({ over30: b.over30 }))), but(1));
  // One fewer on every seed: a fall of exactly 1 with no spread holds.
  assert.deepEqual(holds(after((k, b) => ({ over30: b.over30 - 1 }))), ALL);
  // Down by up to 3 on half the seeds and up by 2 on the others: a mean fall, and one inside two standard errors.
  const noisy = after((k, b) => ({ over30: k % 2 ? b.over30 + 2 : Math.max(b.over30 - 3, 0) }));
  const one = noisy.rows[0];
  assert.equal(one.mean_before_less_after, 0.25);
  assert.ok(one.standard_error > 0.5 && one.mean_before_less_after - 2 * one.standard_error < 0);
  assert.deepEqual(holds(noisy), but(1));
  // A rise fails it.
  assert.deepEqual(holds(after((k, b) => ({ over30: b.over30 + 1 }))), but(1));
});

test('row 2, the bridged episodes over 30 s: holds on a fall and fails without one', () => {
  assert.deepEqual(holds(after((k, b) => ({ bridged: b.bridged }))), but(2));
  assert.deepEqual(holds(after((k, b) => ({ bridged: k % 2 ? b.bridged + 2 : Math.max(b.bridged - 3, 0) }))), but(2));
  assert.deepEqual(holds(after((k, b) => ({ bridged: b.bridged - 1 }))), ALL);
});

test('row 3, the duplicated vehicle-ticks: holds on a fall and fails without one', () => {
  assert.deepEqual(holds(after((k, b) => ({ vehicleTicks: b.vehicleTicks }))), but(3));
  assert.deepEqual(holds(after((k, b) => ({ vehicleTicks: b.vehicleTicks + (k % 2 ? 900 : -1000) }))), but(3));
  assert.deepEqual(holds(after((k, b) => ({ vehicleTicks: b.vehicleTicks - 500 }))), ALL);
});

test('row 4, the drones on duty beyond slots: fails when the loser sits in hand-over, whatever rows 1 to 3 read', () => {
  // The duplicates are gone by every reading of an episode, and as many drones are still on duty beyond the slots.
  assert.deepEqual(holds(after((k, b) => ({ onDuty: b.onDuty }))), but(4));
  assert.deepEqual(holds(after((k, b) => ({ onDuty: b.onDuty + (k % 2 ? 0.2 : -0.21) }))), but(4));
  assert.deepEqual(holds(after((k, b) => ({ onDuty: b.onDuty - 0.1 }))), ALL);
});

test('row 5, the vehicles left after they were found: fails on a rise beyond two standard errors and on nothing less', () => {
  // The same, or fewer: it holds.
  assert.deepEqual(holds(after()), ALL);
  assert.deepEqual(holds(after((k, b) => ({ left: b.left / 2 }))), ALL);
  // A rise inside the noise holds: up 0.060 on half the seeds and down 0.058 on the others, a mean rise of 0.001.
  const noisy = after((k, b) => ({ left: b.left + (k % 2 ? 0.06 : -0.058) }));
  assert.ok(noisy.rows[4].mean_before_less_after < 0 && noisy.rows[4].standard_error > 0.01);
  assert.deepEqual(holds(noisy), ALL);
  // Custodians dropped out on every seed: a rise of 0.05 with next to no spread fails.
  assert.deepEqual(holds(after((k, b) => ({ left: b.left + 0.05 + 0.001 * (k % 3) }))), but(5));
});

test('row 6, custody in the operator\'s picture: fails on a fall beyond two standard errors and on nothing less', () => {
  assert.deepEqual(holds(after((k, b) => ({ custody: b.custody + 0.01 }))), ALL);
  const noisy = after((k, b) => ({ custody: b.custody + (k % 2 ? 0.03 : -0.032) }));
  assert.ok(noisy.rows[5].mean_before_less_after > 0);
  assert.deepEqual(holds(noisy), ALL);
  assert.deepEqual(holds(after((k, b) => ({ custody: b.custody - 0.02 - 0.001 * (k % 3) }))), but(6));
});

test('row 7, custody transfers: holds at ten per cent above the before and fails one transfer beyond', () => {
  // 60 a seed before, 1,200 in all. 66 a seed is 10 % above, to the transfer.
  assert.deepEqual(holds(after(() => ({ transfers: 66 }))), ALL);
  assert.deepEqual(holds(after((k) => ({ transfers: k === 7 ? 67 : 66 }))), but(7));
  // Fewer holds, and so does a spread whose sum is under the bound, however one seed reads.
  assert.deepEqual(holds(after(() => ({ transfers: 12 }))), ALL);
  assert.deepEqual(holds(after((k) => ({ transfers: k === 0 ? 180 : 60 }))), ALL);
  assert.deepEqual(holds(after((k) => ({ transfers: k === 0 ? 181 : 60 }))), but(7));
});

test('row 8, flips: holds at one a seed above the before and fails one flip beyond', () => {
  // 2 a seed before, 40 in all. 3 a seed is one a seed above.
  assert.deepEqual(holds(after(() => ({ flips: 3 }))), ALL);
  assert.deepEqual(holds(after((k) => ({ flips: k === 19 ? 4 : 3 }))), but(8));
  assert.deepEqual(holds(after(() => ({ flips: 0 }))), ALL);
  // Twenty more in all on one seed is still one a seed.
  assert.deepEqual(holds(after((k) => ({ flips: k === 4 ? 22 : 2 }))), ALL);
  assert.deepEqual(holds(after((k) => ({ flips: k === 4 ? 23 : 2 }))), but(8));
});

test('a long episode split in two fails row 1 with the fault fixed, and rows 2 and 3 hold beside it', () => {
  // Half the duplicated time is gone and no bridged episode is left over 30 s, but by the spec's mapping each seed
  // still has its episodes, and every fifth seed one more, cut in two where vehicles passed.
  const split = after((k, b) => ({ over30: b.over30 + (k % 5 === 0 ? 1 : 0), bridged: 0, vehicleTicks: b.vehicleTicks / 2 }));
  assert.deepEqual(holds(split), but(1));
  assert.equal(split.passed, false);
  assert.ok(split.rows[0].mean_before_less_after < 0);
  assert.ok(split.rows[1].holds && split.rows[2].holds);
  // The other way about: the spec's figure falls while the bridged one and the vehicle-ticks do not, a duplicate
  // broken for a tick every 25 s. Row 1 holds, and the gate still fails.
  const flicker = after((k, b) => ({ over30: 0, bridged: b.bridged, vehicleTicks: b.vehicleTicks - 8 }));
  assert.deepEqual(holds(flicker), but(2));
  assert.equal(flicker.passed, false);
});

test('the gate passes only when all eight rows hold', () => {
  for (let row = 1; row <= 8; row++) {
    const change = [
      (k, b) => ({ over30: b.over30 }),
      (k, b) => ({ bridged: b.bridged }),
      (k, b) => ({ vehicleTicks: b.vehicleTicks }),
      (k, b) => ({ onDuty: b.onDuty }),
      (k, b) => ({ left: b.left + 0.05 }),
      (k, b) => ({ custody: b.custody - 0.02 }),
      () => ({ transfers: 70 }),
      () => ({ flips: 4 }),
    ][row - 1];
    const g = after(change);
    assert.deepEqual(holds(g), but(row), `row ${row}`);
    assert.equal(g.passed, false, `row ${row}`);
  }
  // Nothing changed at all: rows 1 to 4 fail, for want of a fall, and rows 5 to 8 hold.
  assert.deepEqual(holds(gate(before, reading('after', BASE))), but(1, 2, 3, 4));
});

test('the gate refuses readings it cannot pair', () => {
  const sound = reading('after', REPAIRED);
  assert.throws(() => gate(before, before), /pairs a before with an after, and was given a before and a before/);
  assert.throws(() => gate(sound, before), /was given a after and a before/);
  const edited = (edit) => {
    const r = structuredClone(sound);
    edit(r.cells[0], r);
    return r;
  };
  // A seed short, seeds in another order, other seeds, another fleet, no custody: each is refused by name.
  assert.throws(() => gate(before, edited((c) => c.by_seed.pop())), /no gate cell to pair: .*has not one row for each of seeds 1 to 20/);
  assert.throws(() => gate(before, edited((c) => c.by_seed.reverse())), /has not one row for each of seeds 1 to 20, in order/);
  assert.throws(() => gate(before, edited((c) => (c.seeds = [21, 40]))), /is not seeds 1 to 20/);
  assert.throws(() => gate(before, edited((c) => (c.drones = 12))), /no gate cell to pair/);
  assert.throws(() => gate(before, edited((c) => delete c.custody)), /has no custody block/);
  assert.throws(() => gate(before, edited((c) => c.custody.seeds.pop())), /custody has not one row for each of its seeds/);
  assert.throws(() => gate(before, edited((c, r) => r.cells.shift())), /no gate cell to pair/);
  // A later count that reports more, a figure a seed with its mean, still pairs: the rows read what they read.
  const more = edited((c) => {
    c.by_seed.forEach((r) => (r.identity.claims_resolved_wrongly = r.seed));
    c.mean.claims_resolved_wrongly = 10.5;
  });
  assert.deepEqual(problems(more), []);
  assert.deepEqual(gate(before, more), gate(before, sound));
  // A mean the count has now that is missing is not a sound reading.
  assert.throws(() => gate(before, edited((c) => delete c.mean.duplicate_bridged_over_30s)), /mean.duplicate_bridged_over_30s is undefined/);
  // Runs of another length are not the same runs.
  assert.throws(() => gate(before, edited((c) => { c.ticks = 6000; c.by_seed.forEach((r) => (r.identity.ticks = 6000)); })), /not runs of one length/);
  // A figure that is not a number is refused, not read as a pass.
  assert.throws(() => gate(before, edited((c) => (c.custody.seeds[2].churn.flips = null))), /row 8 has a figure that is not a number/);
  assert.throws(() => gate(before, edited((c) => (c.custody.seeds[2].churn.transfers = 60.5))), /row 7 counts whole events/);
});

test('a reading whose means are not its rows\', or whose cells are not the count\'s, is found without a run', () => {
  const edited = (edit) => {
    const r = structuredClone(before);
    edit(r);
    return problems(r);
  };
  // One row's figure changed: the mean it feeds no longer recomputes, and no other.
  assert.deepEqual(edited((r) => (r.cells[0].by_seed[4].identity.duplicate_custody.over_30s = 1)), [
    'cell 0 (gate, decentralized, 50 drones): mean.duplicate_over_30s is 4.55, and its rows give 4.05',
  ]);
  // A longest is the largest of its rows.
  assert.match(edited((r) => (r.cells[2].by_seed[0].identity.duplicate_custody_bridged.longest_s = 999)).join(), /cell 2 .*mean.duplicate_bridged_longest_s is 230, and its rows give 999/);
  // A mean changed by hand, with its rows as they were.
  assert.match(edited((r) => (r.cells[5].mean.on_duty_beyond_slots = 0.5)).join(), /cell 5 \(tuning, decentralized, 50 drones\): mean.on_duty_beyond_slots is 0.5/);
  assert.match(edited((r) => (r.cells[0].custody.mean = 0.9)).join(), /custody.mean is not its rows' mean/);
  // Custody beside a cell of twelve drones, or the central arm at sixteen, is not this reading.
  assert.match(edited((r) => (r.cells[3].custody = r.cells[0].custody)).join(), /cell 3 \(reported, decentralized, 12 drones\) has a custody block it should not/);
  assert.match(edited((r) => (r.cells[2].arm = 'central')).join(), /cell 2 \(reported, decentralized, 16 drones\) is reported, scenarios\/valley-watch.json, central, 16 drones/);
  // A cell dropped, the commit missing, a row short.
  assert.match(edited((r) => r.cells.pop()).join(), /6 cells, not 7/);
  assert.match(edited((r) => delete r.code_commit).join(), /code_commit is not a commit hash/);
  assert.match(edited((r) => r.cells[6].by_seed.pop()).join(), /cell 6 .*has not one row for each of seeds 201 to 220/);
  assert.match(edited((r) => (r.cells[4].skein_check_identity += ' --drones 12')).join(), /cell 4 .*names another command/);
});

test('each cell is made by the command it names', () => {
  assert.deepEqual(CELLS.map((c) => cellCommand(c).args.join(' ')), [
    '--scenario scenarios/valley-watch.json --seeds 20 --first 1',
    '--scenario scenarios/valley-watch.json --seeds 20 --first 1 --allocation central',
    '--scenario scenarios/valley-watch.json --seeds 20 --first 101 --drones 16',
    '--scenario scenarios/valley-watch.json --seeds 20 --first 101 --drones 12',
    '--scenario scenarios/valley-watch-radio.json --seeds 20 --first 1',
    '--scenario scenarios/valley-watch.json --seeds 20 --first 21',
    '--scenario scenarios/valley-watch.json --seeds 20 --first 201 --drones 12',
  ]);
  assert.deepEqual(CELLS.map((c) => cellCommand(c).armFlags), [null, 'allocation central', 'drones 16', 'drones 12', null, null, 'drones 12']);
  // No cell of a smaller fleet is the central arm's or carries custody; the gate's rows read the first cell.
  for (const c of CELLS.filter((c) => c.drones < 50)) assert.deepEqual([c.arm, c.custody], ['decentralized', undefined]);
  assert.deepEqual(CELLS.filter((c) => c.custody).map((c) => [c.role, c.drones, c.first]), [['gate', 50, 1], ['tuning', 50, 21]]);
  assert.equal(GATE.length, 8);
});

// ---- The command's modes that run no engine ----

test('beside row 7, with no rule: the transfers from a claim under another name, which a before cannot count', () => {
  // The "before" has the count on no seed: not countable, beside its 1,200 transfers.
  const g = after((k) => ({ transfers: 62, renamed: k % 4 }));
  assert.deepEqual(g.beside_row_7.before, { transfers: 1200, from_another_name: NOT_COUNTABLE });
  // The "after": 62 a seed, of which 0, 1, 2 and 3 by turns were from a claim under another name.
  assert.deepEqual(g.beside_row_7.after, { transfers: 1240, from_another_name: 5 * (0 + 1 + 2 + 3) });
  assert.equal(besideRow7(g), 'beside row 7, with no rule: of the custody transfers, those from a claim under another name: not countable of 1200 before, 30 of 1240 after');
  // It rules on nothing: every transfer from another name, or none, and the rows and the verdict are the same.
  const [none, every] = [after(() => ({ transfers: 62, renamed: 0 })), after(() => ({ transfers: 62, renamed: 62 }))];
  assert.deepEqual([none.passed, every.passed, holds(none), holds(every)], [true, true, ALL, ALL]);
  assert.deepEqual(none.rows, every.rows);
  assert.equal(every.beside_row_7.after.from_another_name, 1240);
  // Row 7 fails on the transfers alone, however many of them the repair explains.
  const over = after(() => ({ transfers: 67, renamed: 30 }));
  assert.deepEqual(holds(over), but(7));
  assert.equal(over.passed, false);
  // A custody block that counts them on some seeds only, or more of them than transfers, is no reading of the count.
  const block = (renamedOf) => ({ seeds: Array.from({ length: 3 }, (_, k) => custodyRow(k + 1, { custody: 0.8, transfers: 10, flips: 0, renamed: renamedOf(k) })) });
  assert.deepEqual(transfersFromAnotherName(block((k) => k)), { transfers: 30, from_another_name: 3 });
  assert.deepEqual(transfersFromAnotherName(block(() => undefined)), { transfers: 30, from_another_name: NOT_COUNTABLE });
  assert.throws(() => transfersFromAnotherName(block((k) => (k === 1 ? undefined : 2))), /on some seeds and not on others/);
  assert.throws(() => transfersFromAnotherName(block((k) => (k === 2 ? 11 : 0))), /more transfers from another name than transfers/);
});

const identity = (...args) => spawnSync(process.execPath, [join(ROOT, 'tools/metrics/identity.mjs'), ...args], { encoding: 'utf8' });

test('identity.mjs --gate prints the eight rows and exits 0 only when the gate passes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skein-identity-gate-'));
  try {
    const file = (name, value) => {
      writeFileSync(join(dir, name), JSON.stringify(value));
      return join(dir, name);
    };
    const b = file('before.json', before);
    const passes = identity('--gate', file('repaired.json', reading('after', REPAIRED)), '--before', b);
    assert.equal(passes.status, 0, passes.stderr);
    const printed = JSON.parse(passes.stdout);
    assert.deepEqual(printed, JSON.parse(JSON.stringify(after())));
    assert.match(passes.stderr, /row 1 holds: .*4.55 before, 0 after/);
    assert.match(passes.stderr, /the gate passes: all eight rows hold/);
    // Beside row 7, on the line after it and with no verdict: the transfers from a claim under another name.
    const counted = identity('--gate', file('counted.json', reading('after', (k) => ({ ...REPAIRED(k), renamed: 3 }))), '--before', b);
    assert.equal(counted.status, 0, counted.stderr);
    assert.match(counted.stderr, /row 7 holds: custody transfers: 60 before, 60 after.*\nbeside row 7, with no rule: .*: not countable of 1200 before, 60 of 1200 after\nrow 8 /);
    assert.deepEqual(JSON.parse(counted.stdout).beside_row_7.after, { transfers: 1200, from_another_name: 60 });
    assert.match(passes.stderr, /not countable of 1200 before, not countable of 1200 after/);
    // Nothing changed: rows 1 to 4 fail, and the command says which and exits 1.
    const fails = identity('--gate', file('unchanged.json', reading('after', BASE)), '--before', b);
    assert.equal(fails.status, 1);
    assert.equal(JSON.parse(fails.stdout).passed, false);
    assert.match(fails.stderr, /the gate fails: row 1, row 2, row 3, row 4/);
    // An "after" that is not a sound reading is refused before any row is read.
    const broken = reading('after', REPAIRED);
    broken.cells[0].mean.duplicate_over_30s = 9;
    const refused = identity('--gate', file('broken.json', broken), '--before', b);
    assert.notEqual(refused.status, 0);
    assert.equal(refused.stdout, '');
    assert.match(refused.stderr, /the after is not a sound reading/);
    // --verify finds the same without the gate, and passes a sound one with its hash.
    assert.equal(identity('--verify', join(dir, 'broken.json')).status, 1);
    const sound = identity('--verify', b);
    assert.equal(sound.status, 0, sound.stderr);
    assert.ok(sound.stdout.includes(`sha256 ${createHash('sha256').update(readFileSync(b)).digest('hex')}`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- The committed "before" ----

test('the committed before is the reading the gate was fixed on: sound, its gate cell seeds 1 to 20, its bytes pinned', () => {
  const bytes = readFileSync(BEFORE);
  const committed = JSON.parse(bytes.toString('utf8'));
  // Its means are its rows', its seven cells are the count's, and custody stands beside the two that carry it.
  assert.deepEqual(problems(committed), []);
  assert.equal(committed.reading, 'before');
  assert.match(committed.code_commit, /^[0-9a-f]{40}$/);
  // The gate's cell: Valley Watch, ideal, fifty drones, decentralized, seeds 1 to 20, twenty rows of 1,200 s.
  const cell = committed.cells[0];
  assert.deepEqual([cell.role, cell.scenario, cell.arm, cell.drones, cell.seeds], ['gate', 'scenarios/valley-watch.json', 'decentralized', 50, [1, 20]]);
  assert.deepEqual(cell.by_seed.map((r) => r.seed), Array.from({ length: 20 }, (_, k) => k + 1));
  assert.deepEqual(cell.custody.seeds.map((s) => s.seed), cell.by_seed.map((r) => r.seed));
  assert.ok(cell.by_seed.every((r) => r.identity.ticks === 12000 && r.identity.duplicate_custody_bridged.gaps_under_ticks === 10));
  // Every figure the gate reads is there for every seed, so the gate over the file and itself as an "after" reads
  // eight rows of twenty pairs with no difference: rows 1 to 4 fail for want of a fall, and rows 5 to 8 hold.
  const same = gate(committed, { ...committed, reading: 'after' });
  assert.deepEqual(same.rows.map((r) => [r.holds, r.pairs.length, r.mean_before_less_after]), [false, false, false, false, true, true, true, true].map((h) => [h, 20, 0]));
  // It was read on code that could not count the transfers from a claim under another name: not countable.
  assert.equal(same.beside_row_7.before.from_another_name, NOT_COUNTABLE);
  // No cell of sixteen or twelve drones has anything but the count.
  for (const c of committed.cells.filter((c) => c.drones < 50)) {
    assert.deepEqual(Object.keys(c), ['role', 'scenario', 'arm', 'drones', 'seeds', 'skein_check_identity', 'arm_flags', 'vehicles', 'ticks', 'mean', 'by_seed']);
    assert.equal(c.arm, 'decentralized');
    for (const r of c.by_seed) assert.deepEqual(Object.keys(r), ['seed', 'final_digest', 'identity']);
  }
  // The bytes, as committed. To change them is to change the "before": say why in the commit that does.
  assert.equal(createHash('sha256').update(bytes).digest('hex'), BEFORE_SHA256);
});

// ---- The committed "after", and the gate's result as it was read ----

const AFTER = join(ROOT, 'docs/perf/identity/after.json');
const GATE_FILE = join(ROOT, 'docs/perf/identity/gate.json');
// The reading the gate was read on, once (the design note's addendum, "the gate, read"). It is read once: a second
// "after" is a second attempt, and says so in the note before it replaces this one.
const AFTER_SHA256 = '84a3375cb3fa797d7d2f06ed2a0d42a38b92a885e2fe71bdafcfde87b1a091fa';

test('the committed after is the reading the gate was read on: sound, the before\'s seven cells seed for seed, its bytes pinned', () => {
  const bytes = readFileSync(AFTER);
  const committed = JSON.parse(bytes.toString('utf8'));
  assert.deepEqual(problems(committed), []);
  assert.equal(committed.reading, 'after');
  assert.match(committed.code_commit, /^[0-9a-f]{40}$/);
  // Paired with the "before": the same cells in the same order, by the same commands, each seed's row for a seed's row.
  const b = JSON.parse(readFileSync(BEFORE, 'utf8'));
  const cellOf = (c) => [c.role, c.scenario, c.arm, c.drones, c.seeds, c.skein_check_identity, c.arm_flags, c.vehicles, c.ticks, c.by_seed.map((r) => r.seed)];
  assert.deepEqual(committed.cells.map(cellOf), b.cells.map(cellOf));
  assert.notEqual(committed.code_commit, b.code_commit);
  // It was read on code that resolves claims, so every cell counts them, and custody stands beside the same two cells.
  assert.ok(committed.cells.every((c) => c.resolutions.read > 0));
  assert.deepEqual(committed.cells.map((c) => 'custody' in c), b.cells.map((c) => 'custody' in c));
  // No cell of sixteen or twelve drones has anything but the count.
  for (const c of committed.cells.filter((c) => c.drones < 50)) {
    assert.deepEqual(Object.keys(c), ['role', 'scenario', 'arm', 'drones', 'seeds', 'skein_check_identity', 'arm_flags', 'vehicles', 'ticks', 'mean', 'resolutions', 'by_seed']);
    for (const r of c.by_seed) assert.deepEqual(Object.keys(r), ['seed', 'final_digest', 'identity']);
  }
  // The bytes, as read. To change them is to read the gate again: say why in the commit that does, and in the note.
  assert.equal(createHash('sha256').update(bytes).digest('hex'), AFTER_SHA256);
});

test('the committed gate result is what --gate prints from the two committed readings, with no run, and it passes', () => {
  const [b, a] = [BEFORE, AFTER].map((path) => JSON.parse(readFileSync(path, 'utf8')));
  const committed = readFileSync(GATE_FILE, 'utf8');
  // The library's gate over the two files, written as the command prints it.
  const result = gate(b, a);
  assert.equal(committed, `${JSON.stringify(result, null, 2)}\n`);
  // The command itself, on the committed "after" against the committed "before": the same bytes, and exit 0.
  const ran = identity('--gate', AFTER);
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(ran.stdout, committed);
  assert.match(ran.stderr, /the gate passes: all eight rows hold/);
  // What the file says: eight rows of twenty pairs, every one holding, on the two readings' own commits.
  const said = JSON.parse(committed);
  assert.deepEqual([said.passed, said.before_code_commit, said.after_code_commit], [true, b.code_commit, a.code_commit]);
  assert.deepEqual(said.rows.map((r) => [r.row, r.holds, r.pairs.length]), Array.from({ length: 8 }, (_, k) => [k + 1, true, 20]));
  assert.deepEqual(said.cell, { scenario: 'scenarios/valley-watch.json', arm: 'decentralized', drones: 50, seeds: [1, 20] });
});

// What the writing modes do on this code, said here so that it is known and not found out by running one. With no flag
// the tool would build, run the seven cells and rewrite the "before"; with --after FILE it would write an "after" to
// FILE. The two committed readings are each of the commit they name, and the code has changed since both: either
// command onto either file refuses before anything is built, by its own refusal and not by the tests' stop. An --after
// onto a file that is not there refuses nothing: under the stop it ends where its run would begin.
const TOOL = join(ROOT, 'tools/metrics/identity.mjs');
const NO_RUN = 'identity: a run would begin here, and IDENTITY_NO_RUN is set';
/// The tool's own stop, read in its source before the tool is started: the first line of `reading`, the one place that
/// builds and the one place that runs `skein`. A tool without it is not started by the test below.
function stopStands() {
  const source = readFileSync(TOOL, 'utf8');
  const [into, stop, build, run] = ['async function reading(which) {', "if (process.env.IDENTITY_NO_RUN) fail('a run would begin here, and IDENTITY_NO_RUN is set');", "execFileSync('cargo', ['build'", 'promisify(execFile)'].map((line) => source.indexOf(line));
  assert.ok(into > 0 && into < stop && stop < build && build < run, `reading at ${into}, the stop at ${stop}, the build at ${build}, the run at ${run}`);
  assert.equal(source.indexOf("execFileSync('cargo'"), build);
  assert.equal(source.split('promisify(execFile)').length, 2);
}
const stopped = (...args) => {
  stopStands();
  return spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', cwd: ROOT, env: { ...process.env, IDENTITY_NO_RUN: '1' } });
};

test('with no flag, and with --after onto either committed reading, the tool refuses to write over a reading of other code before any run; --after onto a new file ends where its run would begin', () => {
  const files = ['docs/perf/identity/before.json', 'docs/perf/identity/after.json'];
  const bytes = files.map((path) => readFileSync(join(ROOT, path)));
  const commits = bytes.map((b) => JSON.parse(b.toString('utf8')).code_commit);
  for (const [args, i] of [[[], 0], [['--after', files[0]], 0], [['--after', files[1]], 1]]) {
    const ran = stopped(...args);
    assert.notEqual(ran.status, 0, args.join(' '));
    assert.ok(ran.stderr.includes(`identity: ${writtenOn(files[i], commits[i])}`), ran.stderr);
    assert.ok(!ran.stderr.includes(NO_RUN), ran.stderr);
    assert.equal(ran.stdout, '', args.join(' '));
    assert.ok(!/wrote |Compiling|Finished/.test(ran.stderr), ran.stderr);
  }
  const dir = mkdtempSync(join(tmpdir(), 'identity-test-'));
  try {
    const fresh = stopped('--after', join(dir, 'after.json'));
    assert.notEqual(fresh.status, 0);
    assert.ok(fresh.stderr.includes(NO_RUN), fresh.stderr);
    assert.equal(fresh.stdout, '');
    // A file that names no commit is nothing this tool wrote, and it is not written over either.
    const other = join(dir, 'notes.json');
    writeFileSync(other, '{"kept":true}');
    const over = stopped('--after', other);
    assert.notEqual(over.status, 0);
    assert.ok(over.stderr.includes('holds something that names no commit: it is not written over'), over.stderr);
    assert.ok(!over.stderr.includes(NO_RUN), over.stderr);
    assert.equal(readFileSync(other, 'utf8'), '{"kept":true}');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(files.map((path) => readFileSync(join(ROOT, path))), bytes);
});
