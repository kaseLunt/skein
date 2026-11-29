// Tests for the second addendum's tool (tools/metrics/scarce-again.mjs and its lib), on Node's built-in runner:
//   node --test tools/metrics/scarce-again.test.mjs
// No test builds or runs anything, and none names a run of a seed as made: the runs here are made up. Where a test
// calls the tool itself it sets `SCARCE_AGAIN_NO_RUN`, and a call that counts is made only in a copy of the tool
// outside this checkout, where there is nothing to build or run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ADDENDUM, AFTER_S, AGAINST_THE_AUCTION, ANSWERS, BESIDE_ONE, BEYOND, CAME, CARGO_ELSEWHERE, CENTRAL_PILOT, CLAIMS, CLAIM_KEYS, CODE_PATHS, COUNT_PARTIAL,
  COUNT_RUN, CUT_S, DENSE, DIR, DOUBLED_SAID, EVERY_TICKS, FILES, FLEETS, FLEET_PAIRS, FULL, GUARD, HELP, HIGH_PRIORITY, MAY_CARRY, MAY_DIFFER, NOT_ONE_ANSWER,
  NOT_REACHING, NO_RUN, ONE_POINT, ON_VEHICLE_M, OPENINGS, OPENING_WITHIN, OPENING_WORDS, OUTCOMES, PARTIAL, PARTIAL_RUN, PILOT_RUN, PILOT_RUN_S, PLAN, REST,
  SAME_RUN, SCARCE, SCARCITY, SEED_COUNTS, SHOWN, SIDES, SPREAD_RUN, STANDS, STUDY, TARGET, TOGETHER, TRIAL, TRIAL_DIR, WRITES, acrossTheScarceRange,
  againstScarcity, againstTheAuction, answerOne, answerThree, answerTwo, armSeeds, beforeFigureLines, beforeFigures, beforeMismatches, beforeRuleLines,
  besideQuestionOne, betweenFleets, beyondTwo, byItsTwoMeasures, cameHow, carriesTooMany, cellKey, cellOf, cellScenario, cells, centralDifferences,
  checkHolds, checkPlan, checkSpans, couldShow, couldShowAt, countExportShape, countFigures, countOf, countPartial, countRun, countRuns, countSplit,
  decisionOf, estimate, exportCount, failedLine, figure, figureOrNone, fullRun, guardKey, guardRuns, held, heldMismatches, holds, isCount, liveOrderBins,
  mayWrite, maySayLargerWhereScarce, maySayTheFleetsDiffer, median, openingRule, outcomeOf, parseArgs, partialRun, partialTicks, pilotCells, pilotFigures,
  pilotRun, pilotRuns, pooled, readRecord, readTogether, readingFigures, readingLines, readingMismatches, readingRuleLines, readingRuns, recordHeader,
  recordLine, recorded, runKey, runLength, scarceSeeds, seedsOf, shapeOf, shown, sizeRule, skeinArgs, soundOf, spanMean, spoiledLine, spreadAgainFigures,
  spreadAgainMismatches, spreadDeviations, spreadFigures, spreadOf, spreadRun, spreadRuns, spreadValues, standardDeviation, standsFor, taken,
  theRestCarryTheClaim, timingKey, trueSlots, truthTotals, undetectedAt, unsound, windowOf, withoutReuse,
} from './scarce-again-lib.mjs';
import { SCENARIO, STATION, VEHICLES, fieldsMoved } from './scarce-fleet-lib.mjs';
import { ARMS, ARM_NAMES, CONTRASTS, CONTROLLER_ARMS, DETECTABLE_SE, compactJson } from './why-decentralized-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOOL = join(root, 'tools/metrics/scarce-again.mjs');
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const near = (x, y, how = 1e-12) => assert.ok(Math.abs(x - y) < how, `${x} against ${y}`);
const sha = (text) => createHash('sha256').update(text).digest('hex');
const COMMITTED = read(STUDY);
/// The second addendum's own text, its lines joined.
const note = readFileSync(join(root, 'docs/specs/2026-11-23-scarce-fleet.md'), 'utf8');
const addendum = note.slice(note.indexOf('## Second addendum:')).replace(/\s+/g, ' ');
const said = (...lines) => {
  for (const line of lines) assert.ok(addendum.includes(line), line);
};

test('the seeds, the fleets and the timeline are the addendum\'s, each number pinned, and nothing changes them', () => {
  assert.deepEqual(PLAN, { kind: 'the study', before: [4001, 4020], scarce: [5001, 5240], scarce_extended: [5001, 5480], dense: [5001, 5060] });
  assert.deepEqual(TRIAL, { kind: 'a trial', before: [1, 4], scarce: [1, 3], scarce_extended: [1, 4], dense: [1, 2] });
  assert.deepEqual(GUARD, { family: 'how_many_lose_the_station', steps: [0, 50], seeds: [12, 33, 41, 55] });
  assert.deepEqual([SCARCE, DENSE, FLEETS, VEHICLES], [[16, 14, 12], 50, [16, 14, 12, 50], 12]);
  assert.deepEqual([OPENINGS, CUT_S, AFTER_S, PILOT_RUN_S, OPENING_WITHIN, SEED_COUNTS], [[1200, 1500], 600, 600, 2700, 0.02, [240, 480]]);
  assert.deepEqual([runLength(1200), runLength(1500), windowOf(1200), windowOf(1500)], [2400, 2700, [1200, 1800], [1500, 2100]]);
  said(
    'The scarce fleets on seeds 5001 to 5240. The dense reference on seeds 5001 to 5060. The pilot, the count and the spread on seeds 4001 to 4020.',
    'The ranges are constants of the tool and no flag changes them.',
    'The spread can extend the scarce fleets to seeds 5001 to 5480',
    '16, 14 and 12 drones, the scarce range, and 50 as the dense reference, to the same twelve vehicles',
    'The cut opens at 1,200 s, unless the pilot moves it by the rule below. A run lasts 1,200 s beyond the opening: the cut, and 600 s after it',
    'With no cut, at each of the four fleets, for 2,700 s.',
    'A trial is the whole pipeline on seeds 1 to 4, written under `target/`, and it prints no figure.',
    'on seeds 12, 33, 41 and 55, with the station lost to none of the fifty drones and to all of them',
  );
  assert.ok(ADDENDUM.includes('Second addendum: the family, fixed before the pilot is made again') && note.includes(`## ${ADDENDUM.split('"')[1]}`));
  // Constants: a plan cannot be written to, and a plan of other seeds is no plan.
  for (const x of [PLAN, PLAN.before, PLAN.scarce, PLAN.scarce_extended, PLAN.dense, TRIAL, TRIAL.scarce, GUARD, GUARD.seeds, SCARCE, FLEETS, OPENINGS, SEED_COUNTS, CLAIMS, CLAIMS[0]]) assert.ok(Object.isFrozen(x));
  assert.throws(() => { PLAN.scarce[1] = 5481; }, TypeError);
  assert.throws(() => { PLAN.before = [1, 2]; }, TypeError);
  assert.throws(() => checkPlan({ ...PLAN }), /the study's or a trial's, and no others/);
  assert.throws(() => readingRuns({ ...PLAN, scarce: [5001, 5300] }, 240, 1200), /and no others/);
  assert.throws(() => pilotRuns({ ...TRIAL, before: [4001, 4020] }), /and no others/);
  assert.equal(checkPlan(PLAN), PLAN);
  assert.equal(checkPlan(TRIAL), TRIAL);
  // The number of seeds names one of two ranges, and no other number is one.
  assert.deepEqual([scarceSeeds(PLAN, 240), scarceSeeds(PLAN, 480), scarceSeeds(TRIAL, 240), scarceSeeds(TRIAL, 480)], [[5001, 5240], [5001, 5480], [1, 3], [1, 4]]);
  for (const n of [0, 60, 241, 479, 960, '240', null]) assert.throws(() => scarceSeeds(PLAN, n), /the scarce fleets run on 240 or 480/);
  // A trial's seeds are 1 to 4 and nothing else, and none of them is the study's.
  for (const range of Object.values(TRIAL).filter(Array.isArray)) assert.ok(range[0] >= 1 && range[1] <= 4);
  for (const range of Object.values(PLAN).filter(Array.isArray)) assert.ok(range[0] > 4000);
  // The arms are the study's, by its own flags.
  assert.deepEqual(ARM_NAMES.map((arm) => ARMS[arm].flags.join(' ')), ['', '--allocation central', '--allocation central --fallback solo', '--allocation central --fallback none']);
});

test('the runs are the addendum\'s: 5,160 and 5,760 partial ones on 240 seeds, 9,480 and 11,520 on 480', () => {
  said(
    'That is 4,680 runs at the scarce fleets and 480 at the dense reference: 5,160.',
    'is also made twice more, as far as the opening and as far as the window\'s end, for the truth\'s count inside the window: 5,760 partial runs',
    'On 480 seeds it is 9,480 runs and 11,520 partial ones',
    'At the cut cells, every arm on every seed. At the undisturbed cells, the decentralized and central arms on every seed, and the other two arms on seeds 5001 to 5060 only',
  );
  for (const [n, whole, partial, scarce] of [[240, 5160, 5760, 4680], [480, 9480, 11520, 9000]]) {
    const runs = readingRuns(PLAN, n, 1200);
    const full = runs.filter((r) => r.kind === 'full');
    assert.deepEqual([full.length, runs.length - full.length, full.filter((r) => r.fleet !== 50).length, full.filter((r) => r.fleet === 50).length], [whole, partial, scarce, 480]);
    assert.equal(new Set(runs.map(runKey)).size, runs.length);
    const seeds = (list) => [Math.min(...list.map((r) => r.seed)), Math.max(...list.map((r) => r.seed)), list.length];
    const last = 5000 + n;
    for (const fleet of SCARCE) {
      const of = (cut, arm) => seeds(full.filter((r) => r.fleet === fleet && r.cut === cut && r.arm === arm));
      for (const arm of ARM_NAMES) assert.deepEqual(of(true, arm), [5001, last, n], `${fleet} ${arm}`);
      for (const arm of ['decentralized', 'central']) assert.deepEqual(of(false, arm), [5001, last, n]);
      for (const arm of ['each_for_itself', 'controller_alone']) assert.deepEqual(of(false, arm), [5001, 5060, 60]);
      // Each run of a scarce fleet's cut cell is made twice more.
      for (const arm of ARM_NAMES) for (const to of PARTIAL) assert.deepEqual(seeds(runs.filter((r) => r.kind === 'partial' && r.fleet === fleet && r.arm === arm && r.to === to)), [5001, last, n]);
    }
    for (const cut of [false, true]) for (const arm of ARM_NAMES) assert.deepEqual(seeds(full.filter((r) => r.fleet === 50 && r.cut === cut && r.arm === arm)), [5001, 5060, 60]);
    assert.ok(runs.filter((r) => r.kind === 'partial').every((r) => r.cut && r.fleet !== 50));
    // No run of the reading is on a seed of the pilot's, or on one a trial may run.
    assert.ok(runs.every((r) => r.seed >= 5001 && r.seed <= last && r.opening_s === 1200));
  }
  assert.deepEqual(armSeeds(PLAN, 480, 50, true, 'central'), [5001, 5060]);
  // Before the run, on the pilot's seeds: the pilot's two arms at four fleets; the count's run, export and two partial
  // runs at each scarce fleet's cells; and the spread's every arm at each fleet's two cells.
  assert.equal(pilotRuns(PLAN).length, 4 * 2 * 20);
  assert.ok(pilotRuns(PLAN).every((r) => r.seed >= 4001 && r.seed <= 4020 && !r.cut && ['decentralized', 'central'].includes(r.arm)));
  const count = countRuns(PLAN, 1200);
  assert.deepEqual(['count', 'count-export', 'count-partial'].map((kind) => count.filter((r) => r.kind === kind).length), [480, 480, 480]);
  assert.ok(count.every((r) => r.seed >= 4001 && r.seed <= 4020 && SCARCE.includes(r.fleet)) && count.filter((r) => r.kind === 'count-partial').every((r) => r.cut));
  const spread = spreadRuns(PLAN, 1200);
  assert.equal(spread.length, 4 * 2 * 4 * 20);
  assert.ok(spread.every((r) => r.kind === 'spread' && r.seed >= 4001 && r.seed <= 4020));
  assert.ok(spreadRuns(PLAN, 1500, 'spread-again').every((r) => r.kind === 'spread-again' && r.opening_s === 1500));
  for (const runs of [pilotRuns(PLAN), count, spread]) assert.equal(new Set(runs.map(runKey)).size, runs.length);
  // A trial is the same on seeds 1 to 4.
  const trial = [...pilotRuns(TRIAL), ...countRuns(TRIAL, 1200), ...spreadRuns(TRIAL, 1200), ...readingRuns(TRIAL, 240, 1200), ...readingRuns(TRIAL, 480, 1500), ...spreadRuns(TRIAL, 1200, 'spread-again')];
  assert.ok(trial.every((r) => r.seed >= 1 && r.seed <= 4));
  assert.deepEqual([pilotRuns(TRIAL).length, countRuns(TRIAL, 1200).length, spreadRuns(TRIAL, 1200).length], [32, 288, 128]);
  assert.deepEqual([240, 480].map((n) => ['full', 'partial'].map((kind) => readingRuns(TRIAL, n, 1200).filter((r) => r.kind === kind).length)), [[3 * (12 + 6 + 4) + 16, 72], [3 * (16 + 8 + 4) + 16, 96]]);
  assert.throws(() => readingRuns(PLAN, 240, 1300), /an opening of 1300 s/);
  assert.throws(() => countRuns(PLAN, 900), /an opening of 900 s/);
});

test('the tool takes --trial, --guard, --before, --spread-again, --verify [FOLDER] or --help, and no argument that could change a seed', () => {
  assert.deepEqual(parseArgs([]), { mode: 'reading', folder: null });
  for (const mode of ['trial', 'guard', 'before', 'spread-again', 'help']) assert.deepEqual(parseArgs([`--${mode}`]), { mode, folder: null });
  assert.deepEqual(parseArgs(['--verify']), { mode: 'verify', folder: null });
  assert.deepEqual(parseArgs(['--verify', 'x']), { mode: 'verify', folder: 'x' });
  const refused = [
    ['--seeds', '1'], ['--seeds=5001-5240'], ['--first', '10'], ['5001'], ['--force'], ['--check'], ['--opening', '1500'], ['--fleet', '12'], ['--pilot'], ['--count'], ['--spread'],
    ['--trial', '5'], ['--trial', '--seeds', '61'], ['--guard', '12'], ['--guard', '--trial'], ['--before', '--force'], ['--before', '4001'], ['--spread-again', '--force'],
    ['--verify', 'a', 'b'], ['--verify', '--trial'], ['--help', 'x'], [''],
  ];
  for (const argv of refused) assert.throws(() => parseArgs(argv), /^Error: scarce-again: unknown argument /, argv.join(' '));
  // The tool itself, asked: refused before anything else, with its stop set besides.
  for (const argv of [['--seeds', '1'], ['--trial', '5'], ['--force'], ['5001'], ['--before', '--again']]) {
    const ran = spawnSync(process.execPath, [TOOL, ...argv], { encoding: 'utf8', cwd: root, env: { ...process.env, [NO_RUN]: '1' } });
    assert.notEqual(ran.status, 0, argv.join(' '));
    assert.ok(ran.stderr.includes('scarce-again: unknown argument') && !ran.stderr.includes(NO_RUN), ran.stderr);
    assert.equal(ran.stdout, '');
  }
  // --help names every mode and the stop, and runs nothing.
  const help = spawnSync(process.execPath, [TOOL, '--help'], { encoding: 'utf8', cwd: root });
  assert.equal(help.status, 0);
  assert.equal(help.stdout, `${HELP}\n`);
  for (const word of ['--before', '--spread-again', '--trial', '--guard', '--verify', NO_RUN, WRITES.before, WRITES.reading, WRITES['spread-again']]) assert.ok(HELP.includes(word), word);
});

const CUT_OFF = read(SCENARIO);

test('a cell is the committed Cut Off with the fleet\'s count, the run\'s length and the cut changed, and nothing else', () => {
  said('One family, built from the committed Cut Off with three things changed and nothing else: the fleet\'s count, the run\'s length and the cut.', 'Between the station and every drone, the team\'s own links untouched. None, or 600 s');
  for (const opening of OPENINGS) {
    const all = cells(opening);
    assert.deepEqual(all.map((c) => [c.fleet, c.cut]), [[16, false], [16, true], [14, false], [14, true], [12, false], [12, true], [50, false], [50, true]]);
    for (const cell of all) {
      const made = cellScenario(CUT_OFF, cell, '../x/');
      assert.deepEqual([made.fleet.count, made.duration_s, made.vehicles.count], [cell.fleet, opening + 1200, 12]);
      // A cut is of the station's node alone, from the opening for 600 s; no cut is no cut at all.
      assert.deepEqual(made.link_cuts, cell.cut ? [{ nodes: [STATION], from_s: opening, to_s: opening + 600 }] : []);
      assert.deepEqual([made.terrain, made.roads], [`../x/${CUT_OFF.terrain}`, `../x/${CUT_OFF.roads}`]);
      // Against the committed scenario exactly these fields move, and the two paths, which point at the same files.
      assert.deepEqual(fieldsMoved(CUT_OFF, { ...made, terrain: CUT_OFF.terrain, roads: CUT_OFF.roads }), [...(cell.fleet === 50 ? [] : ['fleet.count']), 'duration_s', 'link_cuts'].sort());
    }
  }
  assert.equal(STATION, 0);
  // The pilot's cells: no cut, 2,700 s, at each fleet.
  assert.deepEqual(pilotCells().map((c) => [c.fleet, c.cut, c.run_s, c.window]), FLEETS.map((fleet) => [fleet, false, 2700, null]));
  assert.equal(cellScenario(CUT_OFF, pilotCells()[1]).duration_s, 2700);
  // Each cell has a file's name of its own. The pilot's cells are the undisturbed cells of the later opening, to the
  // letter: no cut, 2,700 s.
  const names = [...pilotCells(), ...OPENINGS.flatMap(cells)].map(cellKey);
  assert.equal(new Set(names).size, 16);
  assert.deepEqual(pilotCells().map(cellKey), cells(1500).filter((c) => !c.cut).map(cellKey));
  assert.deepEqual(pilotCells().map((c) => cellScenario(CUT_OFF, c)), cells(1500).filter((c) => !c.cut).map((c) => cellScenario(CUT_OFF, c)));
  assert.deepEqual([cellKey(cells(1200)[1]), cellKey(cells(1200)[6]), cellKey(pilotCells()[0])], ['16-cut-1200-1800-2400', '50-no-cut-2400', '16-no-cut-2700']);
  // What is no cell of the family is refused: another fleet, another cut, a run that ends inside it, another scenario.
  assert.throws(() => cellScenario(CUT_OFF, { fleet: 24, run_s: 2400, window: null }), /no fleet of 24 drones/);
  assert.throws(() => cellScenario(CUT_OFF, { fleet: 12, run_s: 2400, window: [1200, 1440] }), /a cut over 1200,1440 s/);
  assert.throws(() => cellScenario(CUT_OFF, { fleet: 12, run_s: 1700, window: [1200, 1800] }), /a cut over/);
  assert.throws(() => cellScenario(CUT_OFF, { fleet: 12, run_s: 0, window: null }), /a run of 0 s/);
  assert.throws(() => cellScenario({ ...CUT_OFF, channel: 'ideal' }, cells(1200)[0]), /is not the note's/);
  assert.throws(() => cellScenario({ ...CUT_OFF, vehicles: { count: 13 } }, cells(1200)[0]), /is not the note's/);
  // A run's cell: the pilot's at its own length, any other's at its opening.
  assert.deepEqual(cellOf({ kind: 'pilot', fleet: 14, cut: false, arm: 'central', seed: 1 }), pilotCells()[1]);
  assert.deepEqual(cellOf({ kind: 'partial', fleet: 12, cut: true, opening_s: 1500, arm: 'central', seed: 1, to: 'the_opening' }), cells(1500)[5]);
  assert.throws(() => cellOf({ kind: 'full', fleet: 24, cut: true, opening_s: 1200, arm: 'central', seed: 1 }), /no cell of/);
});

test('a run is asked of skein by the study\'s own flags, and a partial run ends at ticks 12,000 and 18,000', () => {
  said('ending at ticks 12,000 and 18,000', 'The window is ticks 12,001 to 18,000 at an opening of 1,200 s, as the series by 10 s bins it.');
  assert.deepEqual([partialTicks(1200, 'the_opening'), partialTicks(1200, 'the_windows_end'), partialTicks(1500, 'the_opening'), partialTicks(1500, 'the_windows_end')], [12000, 18000, 15000, 21000]);
  assert.deepEqual(PARTIAL, ['the_opening', 'the_windows_end']);
  const of = { fleet: 12, cut: true, opening_s: 1200, seed: 3 };
  assert.deepEqual(skeinArgs('p.json', { kind: 'full', ...of, arm: 'decentralized' }), ['run', '--scenario', 'p.json', '--seed', '3', '--team-watch', 'true']);
  assert.deepEqual(skeinArgs('p.json', { kind: 'full', ...of, arm: 'controller_alone' }), ['run', '--scenario', 'p.json', '--seed', '3', '--team-watch', 'true', '--allocation', 'central', '--fallback', 'none']);
  assert.deepEqual(skeinArgs('p.json', { kind: 'partial', ...of, arm: 'each_for_itself', to: 'the_opening' }), ['run', '--scenario', 'p.json', '--seed', '3', '--team-watch', 'true', '--ticks', '12000', '--allocation', 'central', '--fallback', 'solo']);
  assert.deepEqual(skeinArgs('p.json', { kind: 'count-partial', ...of, arm: 'central', to: 'the_windows_end' }).slice(7), ['--ticks', '18000', '--allocation', 'central']);
  assert.deepEqual(skeinArgs('p.json', { kind: 'count-partial', ...of, opening_s: 1500, arm: 'central', to: 'the_windows_end' }).slice(7, 9), ['--ticks', '21000']);
  for (const kind of ['pilot', 'count', 'spread', 'spread-again']) assert.deepEqual(skeinArgs('p.json', { kind, ...of, arm: 'central' }), ['run', '--scenario', 'p.json', '--seed', '3', '--team-watch', 'true', '--allocation', 'central']);
  // An export is a record every 10 s, written to a file.
  assert.equal(EVERY_TICKS, 100);
  assert.deepEqual(skeinArgs('p.json', { kind: 'count-export', ...of, arm: 'central' }, 'o.jsonl'), ['export-run', '--scenario', 'p.json', '--seed', '3', '--every', '100', '--out', 'o.jsonl', '--allocation', 'central']);
  assert.throws(() => skeinArgs('p.json', { kind: 'count-export', ...of, arm: 'central' }), /an export without its file/);
  // No argument of a run carries a seed other than its own.
  for (const run of readingRuns(TRIAL, 480, 1200)) assert.equal(skeinArgs('p', run)[4], String(run.seed));
});

test('the guard is every arm on seeds 12, 33, 41 and 55, with the station lost to none of the fifty drones and to all of them', () => {
  const guard = guardRuns();
  assert.equal(guard.length, 32);
  assert.deepEqual(guard.slice(0, 5).map((g) => [g.step, g.arm, g.seed]), [[0, 'decentralized', 12], [0, 'decentralized', 33], [0, 'decentralized', 41], [0, 'decentralized', 55], [0, 'central', 12]]);
  for (const step of [0, 50]) for (const arm of ARM_NAMES) assert.deepEqual(guard.filter((g) => g.step === step && g.arm === arm).map((g) => g.seed), [12, 33, 41, 55]);
  assert.deepEqual([guardKey(0), guardKey(50)], ['how_many_lose_the_station-0', 'how_many_lose_the_station-50']);
  // Each of its values is one the committed study holds: the family's first and last points.
  const family = COMMITTED.families.find((f) => f.key === 'how_many_lose_the_station');
  assert.deepEqual([family.points[0].step, family.points[4].step], [0, 50]);
  assert.deepEqual(held(COMMITTED, { step: 50, arm: 'controller_alone', seed: 33 }), { custody: family.points[4].by_seed.custody.controller_alone[32], watched: family.points[4].by_seed.watched.controller_alone[32] });
  assert.deepEqual(held(COMMITTED, { step: 0, arm: 'controller_alone', seed: 12 }), { custody: 0.6718287037037037, watched: 0.6883101851851852 });
  assert.throws(() => held(COMMITTED, { step: 15.5, arm: 'central', seed: 12 }), /has no step of 15.5/);
  assert.throws(() => held(COMMITTED, { step: 0, arm: 'central', seed: 61 }), /has no value for central, seed 61/);
  assert.throws(() => held({ families: [] }, { step: 0, arm: 'central', seed: 12 }), /has no family how_many_lose_the_station/);
  // Runs set against it: each value that differs is named.
  const made = guard.map((g) => ({ ...g, ...held(COMMITTED, g), digest: sha(runKey(g)) }));
  assert.deepEqual(heldMismatches(COMMITTED, made), { differ: [], checked: 32 });
  made[5].watched = 0.75;
  made[31].custody = 0.25;
  assert.deepEqual(heldMismatches(COMMITTED, made).differ, [
    `the station lost to 0 of the fifty drones, central, seed 33: watched 0.75, and ${STUDY} has ${held(COMMITTED, made[5]).watched}`,
    `the station lost to 50 of the fifty drones, controller_alone, seed 55: custody 0.25, and ${STUDY} has ${held(COMMITTED, made[31]).custody}`,
  ]);
});

/// A made-up summary of `skein run --team-watch true`: `by` gives the three series, a value a bin.
function summary({ arm, seed, fleet, ticks, by = () => 0.5, firsts = Array(12).fill(5), unattended = 700, beyond = 30, without = null }) {
  const bins = ticks / 100;
  const series = (name) => Array.from({ length: bins }, (_, b) => by(name, b));
  const s = {
    scenario: 'made up',
    seed,
    ticks,
    final_digest: sha(`${arm} ${seed} ${fleet} ${ticks}`),
    drones: fleet,
    vehicles: 12,
    metrics: { bytes_sent: 2400 * fleet * (ticks / 10), bytes_by_node: [300 * (ticks / 10), 1] },
    evaluation: {
      ticks,
      custody_fraction: 0.625,
      custody_by_10s: series('custody'),
      identity: {
        ticks,
        duplicate_custody: { over_30s: 2 },
        on_duty_beyond_slots: { mean: beyond / ticks, drone_ticks: beyond },
        unattended_vehicles: { mean: unattended / ticks, never_attended: 1, episodes: { vehicle_ticks: unattended } },
        names: { names_on_two_vehicles: { total: 44 } },
      },
      vehicles: firsts.map((first, vehicle) => ({ vehicle, first_detection_s: first })),
    },
    team_watch: { watched_fraction: 0.875, watched_by_10s: series('watched'), without_order_fraction: without ?? (arm === 'decentralized' ? 1 : 0.25), without_order_by_10s: series('without') },
  };
  // `skein run` names the arm of a paired run, and leaves the name out for the scenario as written.
  return ARMS[arm].run === undefined ? s : { ...s, arm: ARMS[arm].run };
}

test('of a run the reading keeps its digest, custody and watch over the run and by its parts, and the truth\'s two running totals', () => {
  const run = { kind: 'full', fleet: 14, cut: true, opening_s: 1200, arm: 'central', seed: 7 };
  // The series step at the window's edges, so that a bin taken on the wrong side shows: bin b is (10b, 10b + 10] s,
  // and the window, ticks 12,001 to 18,000, is bins 120 to 179.
  const custody = (b) => (b < 119 ? 0.5 : b === 119 ? 0.25 : b === 120 ? 1 : b < 179 ? 0.75 : b === 179 ? 0.5 : b === 180 ? 0 : 0.25);
  const by = (name, b) => (name === 'custody' ? custody(b) : name === 'watched' ? 1 - custody(b) : 1);
  const firsts = [null, 1200, 1200.1000000000001, 5, 0.1, 1199.9, 1200, 600, 2399, null, 30, 40];
  const got = fullRun(summary({ arm: 'central', seed: 7, fleet: 14, ticks: 24000, by, firsts }), run, 1200);
  assert.deepEqual(Object.keys(got), FULL.map(([name]) => name));
  assert.deepEqual([got.digest, got.custody, got.watched, got.without_order], [sha('central 7 14 24000'), 0.625, 0.875, 0.25]);
  near(got.custody_before_the_opening, (119 * 0.5 + 0.25) / 120);
  near(got.custody_inside_the_window, (1 + 58 * 0.75 + 0.5) / 60);
  near(got.custody_after_the_window, (59 * 0.25) / 60);
  near(got.custody_from_the_opening, (1 + 58 * 0.75 + 0.5 + 59 * 0.25) / 120);
  near(got.watched_before_the_opening, 1 - (119 * 0.5 + 0.25) / 120);
  near(got.watched_inside_the_window, 1 - (1 + 58 * 0.75 + 0.5) / 60);
  // A vehicle is detected by the opening when its first detection is at or before it: a tick later is not, and never is not.
  assert.equal(got.undetected_at_the_opening, 4);
  assert.deepEqual([undetectedAt([{ first_detection_s: 1200 }], 1200), undetectedAt([{ first_detection_s: 12001 * 0.1 }], 1200), undetectedAt([{ first_detection_s: null }], 1200), undetectedAt([{ first_detection_s: 1500 }], 1500)], [0, 1, 1, 0]);
  assert.throws(() => undetectedAt([{ first_detection_s: undefined }], 1200), /a first detection that is no time/);
  said('A vehicle is detected by the opening when its first detection, in the central arm\'s run of the cut cell, is at or before it.');
  // The truth's totals are the evaluator's two running totals, by their own names.
  assert.deepEqual([got.unattended_vehicle_ticks, got.beyond_slots_drone_ticks, got.duplicate_custody_over_30s, got.names_on_two_vehicles], [700, 30, 2, 44]);
  assert.deepEqual(truthTotals({ identity: { unattended_vehicles: { episodes: { vehicle_ticks: 9 } }, on_duty_beyond_slots: { drone_ticks: 4 } } }), { unattended_vehicle_ticks: 9, beyond_slots_drone_ticks: 4 });
  said('Vehicles with no drone are the evaluator\'s unattended vehicle-ticks, vehicles never attended included.', 'A drone on a vehicle already fully held is one on duty beyond the vehicle\'s slots, a drone handing over included.');
  assert.deepEqual([got.bytes_per_drone_second, got.station_bytes_per_second], [2400, 300]);
  assert.deepEqual(unsound(got, FULL), []);
  assert.deepEqual(taken(run, summary({ arm: 'central', seed: 7, fleet: 14, ticks: 24000, by, firsts })), got);
  // At an opening of 1,500 s the run is 2,700 s and the window is bins 150 to 209.
  const later = fullRun(summary({ arm: 'central', seed: 7, fleet: 14, ticks: 27000, by: (name, b) => (b >= 150 && b < 210 ? 1 : 0) }), { ...run, opening_s: 1500 }, 1500);
  assert.deepEqual([later.custody_inside_the_window, later.custody_before_the_opening, later.custody_after_the_window, later.custody_from_the_opening], [1, 0, 0, 0.5]);
  // A summary that is not the run asked for is refused: another arm, seed, fleet or length, or one with no watch.
  const other = (change) => () => fullRun({ ...summary({ arm: 'central', seed: 7, fleet: 14, ticks: 24000 }), ...change }, run, 1200);
  assert.throws(other({ arm: 'allocation central, fallback solo' }), /is named allocation central, fallback solo, seed 7/);
  assert.throws(other({ seed: 8 }), /is named allocation central, seed 8/);
  assert.throws(other({ drones: 12 }), /is not 14 drones to 12 vehicles for 24000 ticks/);
  assert.throws(other({ ticks: 12000 }), /is not 14 drones/);
  assert.throws(other({ team_watch: undefined }), /without --team-watch true/);
  assert.throws(() => fullRun(summary({ arm: 'decentralized', seed: 7, fleet: 14, ticks: 24000 }), run, 1200), /is named undefined, seed 7/);
  assert.throws(() => fullRun(summary({ arm: 'central', seed: 7, fleet: 14, ticks: 24000, by: (name, b) => (name === 'watched' && b === 3 ? 1.5 : 0.5) }), run, 1200), /gave no watched_by_10s of 240 shares/);
});

test('a partial run keeps its digest, its custody and watch as far as it went, and the truth\'s totals there', () => {
  const run = { kind: 'partial', fleet: 12, cut: true, opening_s: 1200, arm: 'controller_alone', seed: 2, to: 'the_opening' };
  const got = partialRun(summary({ arm: 'controller_alone', seed: 2, fleet: 12, ticks: 12000, unattended: 51000, beyond: 12, without: 0.0625 }), run, 1200);
  assert.deepEqual(got, { digest: sha('controller_alone 2 12 12000'), custody: 0.625, watched: 0.875, without_order: 0.0625, unattended_vehicle_ticks: 51000, beyond_slots_drone_ticks: 12 });
  assert.deepEqual(Object.keys(got), PARTIAL_RUN.map(([name]) => name));
  // One that ends elsewhere than was asked is refused: 18,000 ticks where 12,000 were, and the other way.
  assert.throws(() => partialRun(summary({ arm: 'controller_alone', seed: 2, fleet: 12, ticks: 18000 }), run, 1200), /for 12000 ticks/);
  assert.throws(() => partialRun(summary({ arm: 'controller_alone', seed: 2, fleet: 12, ticks: 12000 }), { ...run, to: 'the_windows_end' }, 1200), /for 18000 ticks/);
  assert.deepEqual(taken({ ...run, to: 'the_windows_end' }, summary({ arm: 'controller_alone', seed: 2, fleet: 12, ticks: 18000, unattended: 60000, beyond: 20 })).unattended_vehicle_ticks, 60000);
});

test('before the run, each kind of run is taken as what the addendum lets be written of it, and nothing else', () => {
  // The pilot's decentralized arm: its digest, what the team watched per 10 s, and the vehicles undetected at either opening.
  const firsts = [null, 1300, 1200, 1500, 1500.1, 5, 5, 5, 5, 5, 5, 5];
  const dec = pilotRun(summary({ arm: 'decentralized', seed: 1, fleet: 16, ticks: 27000, by: (name, b) => (name === 'watched' ? b / 270 : 0.5), firsts }), { kind: 'pilot', fleet: 16, cut: false, arm: 'decentralized', seed: 1 });
  assert.deepEqual(Object.keys(dec), ['digest', 'watched_by_10s', 'undetected_at_1200_s', 'undetected_at_1500_s']);
  assert.deepEqual([dec.watched_by_10s.length, dec.watched_by_10s[269], dec.undetected_at_1200_s, dec.undetected_at_1500_s], [270, 269 / 270, 4, 2]);
  assert.deepEqual(unsound(dec, PILOT_RUN), []);
  // Its central arm: the four averages the opening's check is made of, and nothing that names the run or a seed.
  const cen = pilotRun(summary({ arm: 'central', seed: 1, fleet: 16, ticks: 27000, by: (name, b) => (name === 'watched' ? (b < 120 ? 0.5 : b < 150 ? 0.75 : 1) : 0.5), firsts }), { kind: 'pilot', fleet: 16, cut: false, arm: 'central', seed: 1 });
  assert.deepEqual(cen, { spans: { 1200: [0.5, 0.875], 1500: [0.75, 1] } });
  assert.deepEqual([checkSpans(1200), checkSpans(1500)], [[[900, 1200], [1200, 1800]], [[1200, 1500], [1500, 2100]]]);
  assert.deepEqual(unsound(cen, CENTRAL_PILOT), []);
  assert.throws(() => pilotRun(summary({ arm: 'each_for_itself', seed: 1, fleet: 16, ticks: 27000 }), { kind: 'pilot', fleet: 16, cut: false, arm: 'each_for_itself', seed: 1 }), /the pilot is the decentralized and central arms/);
  assert.throws(() => pilotRun(summary({ arm: 'central', seed: 1, fleet: 16, ticks: 24000 }), { kind: 'pilot', fleet: 16, cut: false, arm: 'central', seed: 1 }), /for 27000 ticks/);

  // The count's run: its digest and the truth's total of drones on a vehicle already fully held. No custody, no watch,
  // and no count of the vehicles with no drone.
  const count = { kind: 'count', fleet: 12, cut: false, opening_s: 1200, arm: 'central', seed: 3 };
  assert.deepEqual(countRun(summary({ arm: 'central', seed: 3, fleet: 12, ticks: 24000, beyond: 77 }), count, 1200), { digest: sha('central 3 12 24000'), beyond_slots_drone_ticks: 77 });
  assert.deepEqual(COUNT_RUN.map(([name]) => name), ['digest', 'beyond_slots_drone_ticks']);
  // Its partial runs: as far as the opening, the share of drone-time with no live order before it; as far as the
  // window's end, the 10 s from the one that begins 10 s after the opening in which some drone held a live order.
  const partial = { kind: 'count-partial', fleet: 12, cut: true, opening_s: 1200, arm: 'central', seed: 3 };
  assert.deepEqual(countPartial(summary({ arm: 'central', seed: 3, fleet: 12, ticks: 12000, beyond: 5, without: 0.03125 }), { ...partial, to: 'the_opening' }, 1200), { digest: sha('central 3 12 12000'), beyond_slots_drone_ticks: 5, without_order: 0.03125 });
  assert.deepEqual([liveOrderBins(1200), liveOrderBins(1500)], [[121, 180], [151, 210]]);
  const live = (shares) => countPartial(summary({ arm: 'central', seed: 3, fleet: 12, ticks: 18000, beyond: 9, by: (name, b) => (name === 'without' ? shares(b) : 0.5) }), { ...partial, to: 'the_windows_end' }, 1200);
  assert.deepEqual(live((b) => (b <= 120 ? 0.25 : 1)), { digest: sha('central 3 12 18000'), beyond_slots_drone_ticks: 9, ten_s_with_a_live_order: 0 });
  assert.equal(live((b) => (b === 121 ? 0.99 : 1)).ten_s_with_a_live_order, 1);
  assert.equal(live((b) => (b === 179 ? 0 : 1)).ten_s_with_a_live_order, 1);
  assert.equal(live(() => 0.5).ten_s_with_a_live_order, 59);
  assert.deepEqual([COUNT_PARTIAL.the_opening.map(([name]) => name), COUNT_PARTIAL.the_windows_end.map(([name]) => name)], [['digest', 'beyond_slots_drone_ticks', 'without_order'], ['digest', 'beyond_slots_drone_ticks', 'ten_s_with_a_live_order']]);
  said('Inside the window, in every 10 s from the one that begins 10 s after the opening, no drone of an arm with a controller holds a live order.');

  // The spread: custody over the run and what the team watches inside the window, held in memory.
  const spread = spreadRun(summary({ arm: 'central', seed: 3, fleet: 50, ticks: 24000, by: (name, b) => (name === 'watched' && b >= 120 && b < 180 ? 0.25 : 1) }), { kind: 'spread', fleet: 50, cut: true, opening_s: 1200, arm: 'central', seed: 3 }, 1200);
  assert.deepEqual(spread, { digest: sha('central 3 50 24000'), custody: 0.625, watched_inside_the_window: 0.25 });
  assert.deepEqual(SPREAD_RUN.map(([name]) => name), ['digest', 'custody', 'watched_inside_the_window']);

  // Nothing the count keeps is a custody, a watch or a count of the vehicles with no drone, in a run or in the record.
  const kept = [...COUNT_RUN, ...COUNT_PARTIAL.the_opening, ...COUNT_PARTIAL.the_windows_end, ...countExportShape(12, 1200)].map(([name]) => name);
  assert.deepEqual(kept.filter((name) => /custody|watch|unattended|vehicle/.test(name)), []);
  // What is written to the record, and what never is: the pilot's central arm and the spread before the run.
  const of = { fleet: 16, cut: true, opening_s: 1200, seed: 1 };
  assert.deepEqual(['full', 'partial', 'count', 'count-export', 'count-partial', 'spread-again'].map((kind) => recorded({ kind, ...of, arm: 'central', to: 'the_opening' })), [true, true, true, true, true, true]);
  assert.equal(recorded({ kind: 'pilot', fleet: 16, cut: false, arm: 'decentralized', seed: 1 }), true);
  assert.equal(recorded({ kind: 'pilot', fleet: 16, cut: false, arm: 'central', seed: 1 }), false);
  for (const arm of ARM_NAMES) assert.equal(recorded({ kind: 'spread', ...of, arm }), false, arm);
  assert.deepEqual([shapeOf({ kind: 'pilot', fleet: 16, cut: false, arm: 'central', seed: 1 }), shapeOf({ kind: 'spread', ...of, arm: 'central' })], [null, null]);
  assert.deepEqual([soundOf({ kind: 'pilot', fleet: 16, cut: false, arm: 'central', seed: 1 }), soundOf({ kind: 'spread', ...of, arm: 'central' })], [CENTRAL_PILOT, SPREAD_RUN]);
  assert.throws(() => shapeOf({ kind: 'another', ...of, arm: 'central' }), /no kind of run another/);
  // A value with a field its kind does not have cannot be taken: nothing more than the kind's own is kept.
  assert.deepEqual(unsound({ digest: sha('x'), beyond_slots_drone_ticks: 1, custody: 0.5 }, COUNT_RUN), ['custody (no field of the kind)']);
  assert.deepEqual(unsound({ digest: 'none', beyond_slots_drone_ticks: -1 }, COUNT_RUN), ['digest', 'beyond_slots_drone_ticks']);
  assert.deepEqual(unsound(null, COUNT_RUN), ['digest', 'beyond_slots_drone_ticks']);
  for (const x of [0, 1, 24000]) assert.equal(isCount(x), true);
  for (const x of [-1, 0.5, NaN, '1', null, undefined, Infinity]) assert.equal(isCount(x), false, String(x));
});

/// A made-up export of a run of twelve drones for 2,400 s, a record every 10 s. The vehicles stand 1,000 m apart on a
/// line, vehicle v at (1000v, 0); `duty(i, id)` is drone `id`'s duty at sample i (second 10(i + 1)), `null` to search.
function exported({ arm = 'central', seed = 1, duty, samples = 240, areas = null }) {
  const header = {
    type: 'header',
    arm: ARMS[arm].run ?? null,
    seed,
    ticks: samples * 100,
    every: 100,
    drones: Array.from({ length: 12 }, (_, i) => i + 1),
    vehicles: Array.from({ length: 12 }, (_, i) => i),
    // Every vehicle is in an area of priority 1, and vehicle 5 alone in one of priority 2: it has two slots.
    areas: areas ?? [{ name: 'all', priority: 1, polygon: [[-500, -500], [12000, -500], [12000, 500], [-500, 500]] }, { name: 'two', priority: 2, polygon: [[4900, -100], [5100, -100], [5100, 100], [4900, 100]] }],
    params: { sensor: { max_range_m: 800 } },
  };
  const ticks = Array.from({ length: samples }, (_, i) => ({
    type: 'tick',
    tick: (i + 1) * 100,
    vehicles: Array.from({ length: 12 }, (_, v) => ({ id: v, e: 1000 * v, n: 0 })),
    drones: Array.from({ length: 12 }, (_, d) => ({ id: d + 1, e: 0, n: 0, duty: duty(i, d + 1) })),
  }));
  return [header, ...ticks, { type: 'end', records: samples, last_tick: samples * 100, final_digest: sha(`export ${arm} ${seed}`) }];
}
const at = (vehicle, track, slot = 0, kind = 'custody', off = 0) => ({ kind, track, slot, e: 1000 * vehicle + off, n: 0, cov: null, to: null });

test('an estimate stands for the nearest vehicle within 50 m, a vehicle in an area of priority 2 has two slots, and a drone came by capture, from a search or another way', () => {
  assert.deepEqual([ON_VEHICLE_M, HIGH_PRIORITY], [50, 2]);
  const vehicles = [{ id: 0, e: 0, n: 0 }, { id: 1, e: 100, n: 0 }];
  // The nearest, the lower id on a tie; at 50 m it stands, beyond it for none.
  assert.deepEqual([standsFor(vehicles, 50, 0), standsFor(vehicles, 50.0001, 0), standsFor(vehicles, 0, 50), standsFor(vehicles, 0, 50.01), standsFor(vehicles, 130, 40), standsFor(vehicles, 130, 41), standsFor([], 0, 0)], [0, 1, 0, null, 1, null, null]);
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.deepEqual([holds(square, 5, 5), holds(square, 15, 5), holds(square, 5, -1), holds(square, 9.99, 9.99), holds([[0, 0], [10, 0], [5, 10]], 5, 5), holds([[0, 0], [10, 0], [5, 10]], 1, 5)], [true, false, false, true, true, false]);
  const areas = (priority) => [{ priority: 1, polygon: [[-100, -100], [100, -100], [100, 100], [-100, 100]] }, { priority, polygon: square }];
  assert.deepEqual([trueSlots(areas(2), 5, 5), trueSlots(areas(2), 50, 50), trueSlots(areas(1.99), 5, 5), trueSlots(areas(3), 5, 5), trueSlots([], 5, 5), trueSlots(areas(2), 500, 500)], [2, 1, 1, 2, 1, 1]);
  assert.ok(note.replace(/\s+/g, ' ').includes('In the committed mission a vehicle inside the priority-2 area has two slots'));
  // How a drone came: by capture if at the sample before it held the same slot on another vehicle, from a search if it
  // had no duty, and otherwise another way: the same slot on no vehicle, another slot, or no sample before.
  const now = { duty: { kind: 'custody', track: [3, 1], slot: 0 }, vehicle: 4 };
  assert.deepEqual(CAME, ['by_capture', 'from_a_search', 'another_way', 'not_told_apart']);
  assert.equal(cameHow({ duty: null, vehicle: null }, now), 'from_a_search');
  assert.equal(cameHow({ duty: { kind: 'custody', track: [3, 1], slot: 0 }, vehicle: 2 }, now), 'by_capture');
  assert.equal(cameHow({ duty: { kind: 'handover', track: [3, 1], slot: 0 }, vehicle: 2 }, now), 'by_capture');
  assert.equal(cameHow({ duty: { kind: 'custody', track: [3, 1], slot: 0 }, vehicle: null }, now), 'another_way');
  assert.equal(cameHow({ duty: { kind: 'custody', track: [3, 1], slot: 1 }, vehicle: 2 }, now), 'another_way');
  assert.equal(cameHow({ duty: { kind: 'custody', track: [3, 2], slot: 0 }, vehicle: 2 }, now), 'another_way');
  assert.equal(cameHow({ duty: { kind: 'custody', track: [3, 1], slot: 0 }, vehicle: 4 }, now), 'another_way');
  assert.equal(cameHow(undefined, now), 'another_way');
  said('It came by capture if at the sample before it held the same slot on another vehicle, and from a search if it had no duty.', 'Of two drones on a vehicle with one slot, the one beyond its slots is the one that came later by the 10 s samples.');
});

/// The made-up run the next test counts. Sample i is second 10(i + 1); the window, (1200, 1800] s, is samples 120 to 179.
const DUTY = (i, id) => {
  // Drone 1 holds vehicle 0 from the first sample; drone 2 comes to it from a search at sample 100.
  if (id === 1) return at(0, [1, 1]);
  if (id === 2) return i < 100 ? null : at(0, [2, 1], 0, 'custody', 10);
  // Drone 3 holds vehicle 2, and at sample 150 its track is captured by vehicle 3, which drone 4 holds.
  if (id === 3) return at(i < 150 ? 2 : 3, [3, 1]);
  if (id === 4) return at(3, [4, 1]);
  // Drones 5 and 6 come to vehicle 6 in one sample, 200.
  if (id === 5 || id === 6) return i < 200 ? null : at(6, [id, 1]);
  // Vehicle 5 has two slots: drones 7 and 8 fill them, and drone 9 comes from another slot, on vehicle 8, at sample 130.
  if (id === 7 || id === 8) return at(5, [7, 1], id - 7);
  if (id === 9) return i < 130 ? at(8, [9, 9]) : at(5, [9, 1], 1, 'handover');
  // Drone 10 holds a slot of a track it has no estimate of; drone 11 hands one over 60 m from vehicle 9.
  if (id === 10) return { kind: 'custody', track: [10, 1], slot: 0, e: null, n: null, cov: null, to: null };
  if (id === 11) return at(9, [11, 1], 0, 'handover', 60);
  // Drone 12 takes a slot on no vehicle from a search at samples 125 and 170, inside the window, and at 190, after it.
  return (i >= 125 && i < 160) || (i >= 170 && i < 180) || i >= 190 ? at(11, [12, 1], 0, 'custody', 400) : null;
};

test('the count of an export: duties every 10 s, the drones on a vehicle already fully held by how each came, and the listed drones', () => {
  const run = { kind: 'count-export', fleet: 12, cut: true, opening_s: 1200, arm: 'controller_alone', seed: 4 };
  const got = exportCount(exported({ arm: 'controller_alone', seed: 4, duty: DUTY }), run, 1200);
  assert.deepEqual(Object.keys(got), ['digest', 'on_a_slot', 'handing_over', 'searching', 'came', 'listed']);
  assert.equal(got.digest, sha('export controller_alone 4'));
  // Duties: every drone is on a slot, handing over or searching.
  assert.deepEqual([got.on_a_slot.length, got.handing_over.length, got.searching.length], [240, 240, 240]);
  for (let i = 0; i < 240; i += 1) assert.equal(got.on_a_slot[i] + got.handing_over[i] + got.searching[i], 12, String(i));
  // At the first sample: 1, 3, 4, 7, 8, 9 and 10 on a slot, 11 handing over, and 2, 5, 6 and 12 searching.
  assert.deepEqual([got.on_a_slot[0], got.handing_over[0], got.searching[0]], [7, 1, 4]);
  // At the last: 9 hands over too, and 2, 5, 6 and 12 are on slots.
  assert.deepEqual([got.on_a_slot[239], got.handing_over[239], got.searching[239]], [10, 2, 0]);
  // On a vehicle already fully held, a drone-sample at a time. Drone 2 from a search, samples 100 to 239, 60 of them
  // inside the window. Drone 3 by capture, samples 150 to 239, 30 inside. Of drones 5 and 6 one is beyond the slot
  // and the samples cannot tell which, samples 200 to 239. Drone 9 another way, to a vehicle of two slots that two
  // drones already hold, samples 130 to 239, 50 inside. Drones 10 and 11 are on no vehicle, and 12 on none either.
  assert.deepEqual(got.came, {
    over_the_run: { by_capture: 90, from_a_search: 140, another_way: 110, not_told_apart: 40 },
    inside_the_window: { by_capture: 30, from_a_search: 60, another_way: 50, not_told_apart: 0 },
  });
  // The controller alone's drones that go from a search to a slot inside the window, each with its second: drone 12
  // at 1,260 s and 1,710 s. Drone 2 did before the window, and drones 5, 6 and 12 after it.
  assert.deepEqual(got.listed, [[12, 1260], [12, 1710]]);
  assert.deepEqual(unsound(got, countExportShape(12, 1200)), []);
  assert.deepEqual(taken(run, exported({ arm: 'controller_alone', seed: 4, duty: DUTY })), got);
  // They are listed of the controller alone at a cut cell, and of no other arm or cell.
  assert.deepEqual(exportCount(exported({ arm: 'central', seed: 4, duty: DUTY }), { ...run, arm: 'central' }, 1200).listed, []);
  assert.deepEqual(exportCount(exported({ arm: 'controller_alone', seed: 4, duty: DUTY }), { ...run, cut: false }, 1200).listed, []);
  said('The count lists, with no rule, each drone of the controller alone that goes from a search to a slot inside the window.');
  // With one slot a vehicle, vehicle 5 holds one drone beyond it from the first sample, and two from sample 130:
  // drones 7 and 8 came in one sample, and drone 9 later.
  const one = exportCount(exported({ arm: 'central', duty: DUTY, areas: [{ name: 'all', priority: 1, polygon: [[-500, -500], [12000, -500], [12000, 500], [-500, 500]] }] }), { ...run, arm: 'central', seed: 1 }, 1200);
  assert.deepEqual(one.came.over_the_run, { by_capture: 90, from_a_search: 140, another_way: 110, not_told_apart: 40 + 240 });
  // At an opening of 1,500 s the run is 2,700 s and the window is samples 150 to 209: drones 5 and 6 take their
  // slots inside it, at 2,010 s.
  const later = exportCount(exported({ arm: 'controller_alone', seed: 4, duty: DUTY, samples: 270 }), { ...run, opening_s: 1500 }, 1500);
  assert.deepEqual([later.on_a_slot.length, later.came.inside_the_window, later.listed], [270, { by_capture: 60, from_a_search: 60, another_way: 60, not_told_apart: 10 }, [[12, 1710], [12, 1910], [5, 2010], [6, 2010]]]);
  // An export that is not the run asked for is refused.
  const lines = () => exported({ arm: 'controller_alone', seed: 4, duty: DUTY });
  assert.throws(() => exportCount(lines(), { ...run, arm: 'central' }, 1200), /the export is of "allocation central, fallback none", seed 4, not of count-export 12 cut at 1200 central 4/);
  assert.throws(() => exportCount(lines(), { ...run, seed: 5 }, 1200), /not of count-export/);
  assert.throws(() => exportCount(lines(), { ...run, fleet: 14 }, 1200), /is not 14 drones for 2400 s, a record every 10 s/);
  assert.throws(() => exportCount(lines(), { ...run, opening_s: 1500 }, 1500), /is not 12 drones for 2700 s/);
  assert.throws(() => exportCount(lines().slice(0, -1), run, 1200), /without its header or its end record/);
  assert.throws(() => exportCount(lines().slice(1), run, 1200), /without its header or its end record/);
  assert.throws(() => exportCount(lines().map((r) => (r.tick === 300 ? { ...r, tick: 301 } : r)), run, 1200), /record 3 is not tick 300/);
  assert.throws(() => exportCount(lines().map((r) => (r.type === 'header' ? { ...r, areas: undefined } : r)), run, 1200), /without its areas/);
  // The decentralized arm's export names no arm.
  assert.equal(exportCount(exported({ arm: 'decentralized', duty: () => null }), { ...run, arm: 'decentralized', seed: 1 }, 1200).searching[7], 12);
});

/// Per-seed values with a given mean and standard error of 0.25 over four seeds: two standard errors are 0.5, exactly.
const fig = (mean, se = 0.25) => ({ mean, standard_error: se });
const EDGE = 0.5;
const PAST = EDGE + 2 ** -52;

test('a figure is a mean with its standard error, the seeds lower, equal and higher and the median, worked by hand, with no verdict', () => {
  // Four seeds: 0.25, 0, −0.25 and 0.5. The mean is 0.125; the squares of what is left sum to 0.3125, so the standard
  // deviation is the root of 0.3125 / 3 and the standard error half of it.
  const four = figure([0.25, 0, -0.25, 0.5]);
  assert.deepEqual(Object.keys(four), ['mean', 'standard_error', 'n', 'seeds_lower', 'seeds_equal', 'seeds_higher', 'median']);
  near(four.mean, 0.125);
  near(four.standard_error, Math.sqrt(0.3125 / 3) / 2);
  assert.deepEqual([four.n, four.seeds_lower, four.seeds_equal, four.seeds_higher, four.median], [4, 1, 1, 2, 0.125]);
  // Two seeds: the standard error is half their gap.
  const two = figure([0.75, 0.25]);
  assert.deepEqual([two.mean, two.n, two.median], [0.5, 2, 0.5]);
  near(two.standard_error, 0.25);
  // No spread is no standard error; the median of an odd count is the middle value.
  assert.deepEqual(figure([0.25, 0.25, 0.25]), { mean: 0.25, standard_error: 0, n: 3, seeds_lower: 0, seeds_equal: 0, seeds_higher: 3, median: 0.25 });
  assert.deepEqual([median([3, 1, 2]), median([4, 1, 3, 2]), median([-1, -1, 5, 7, 9])], [2, 2.5, 5]);
  // The standard deviation is the sample's, n − 1 below the line, and over the root of n it is the standard error to
  // the last digit: one arithmetic for a claim and for what its seeds could show.
  near(standardDeviation([0.25, 0, -0.25, 0.5]), Math.sqrt(0.3125 / 3));
  for (const xs of [[0.25, 0, -0.25, 0.5], [0.1, 0.7, 0.3], [0.001, -0.002, 0.0005, 0, 0, 0.004, 0.25]]) assert.equal(standardDeviation(xs) / Math.sqrt(xs.length), figure(xs).standard_error);
  assert.deepEqual(spreadOf([0, 0.5, 0, -0.5, 0]), { standard_deviation: Math.sqrt(0.5 / 4), exactly_zero: 3 });
  // One seed alone, and a value that is none, are refused: a figure where there are seeds enough, and none otherwise.
  for (const bad of [[0.5], [], [0.5, NaN], [0.5, null], 'none']) {
    assert.throws(() => figure(bad), /no figure of fewer than two seeds/);
    assert.throws(() => standardDeviation(bad), /no standard deviation of fewer than two values/);
  }
  assert.deepEqual([figureOrNone([0.5]), figureOrNone([]), figureOrNone([0.5, 0.5]).n], [null, null, 2]);
  // What its seeds could have shown is 2.8 of its standard errors, and what n seeds could show 2.8 standard deviations over the root of n.
  assert.equal(DETECTABLE_SE, 2.8);
  assert.equal(couldShow(two), 2.8 * two.standard_error);
  near(couldShowAt(0.02, 240), (2.8 * 0.02) / Math.sqrt(240));
  assert.equal(couldShowAt(standardDeviation([0.1, 0.7, 0.3]), 3), couldShow(figure([0.1, 0.7, 0.3])));
  said('What n seeds could show is 2.8 times the spread\'s standard deviation over the root of n.', 'their sample standard deviation, n − 1 below the line, over the root of n');
});

test('shown is beyond two standard errors, above zero or below, and a mean at exactly two is not shown', () => {
  assert.ok(PAST > EDGE);
  assert.deepEqual([EDGE, PAST, -EDGE, -PAST, 0].map((m) => beyondTwo(fig(m))), ['no', 'above zero', 'no', 'below zero', 'no']);
  assert.deepEqual([EDGE, PAST, -EDGE, -PAST, 0].map((m) => shown(fig(m))), ['not shown', 'shown above zero', 'not shown', 'shown below zero', 'not shown']);
  assert.deepEqual(SIDES, ['below zero', 'no', 'above zero']);
  assert.deepEqual(SHOWN, { 'above zero': 'shown above zero', 'below zero': 'shown below zero', no: 'not shown' });
  // With no spread at all, any difference is beyond it, and none is not.
  assert.deepEqual([shown(fig(-0.001, 0)), shown(fig(0, 0)), shown(fig(0.001, 0))], ['shown below zero', 'not shown', 'shown above zero']);
  // What is no figure is refused, and never read as "not shown".
  for (const bad of [fig(NaN), fig(0.1, NaN), fig(0.1, -0.1), fig(Infinity), { mean: 0.1 }, {}, null]) assert.throws(() => beyondTwo(bad), /no figure/);
  said('It is shown when it is beyond two of its standard errors, above zero or below.');
});

test('one claim a question: the contrast at each scarce fleet averaged within a seed, and the four claims with their sizes', () => {
  // Two seeds. At 16 drones the contrast is 0.3 and 0; at 14, 0.6 and 0.3; at 12, 0 and 0.3: each seed's value is the
  // three averaged, 0.3 and 0.2, and the claim their mean with the standard error of two values.
  const by = { 16: [0.3, 0], 14: [0.6, 0.3], 12: [0, 0.3] };
  const values = pooled(by);
  near(values[0], 0.3);
  near(values[1], 0.2);
  near(figure(values).mean, 0.25);
  near(figure(values).standard_error, 0.05);
  // It is not the mean of the three fleets' own means' errors: each fleet's own contrast is beside it.
  assert.throws(() => pooled({ 16: [0.3, 0], 14: [0.6, 0.3] }), /no contrast at 12 drones/);
  assert.throws(() => pooled({ 16: [0.3, 0], 14: [0.6, 0.3], 12: [0] }), /not on the same seeds/);
  said('For each seed, the contrast is taken at each of the three scarce fleets and the three are averaged. That is the seed\'s value.', 'The claim is the mean of the seeds\' values with its standard error');
  // The four claims: each its contrast, its measure, its kind of cell and its size.
  assert.deepEqual(CLAIMS.map((c) => [c.key, c.contrast, c.cut, c.field, c.size]), [
    ['question_1', 'decentralized_minus_central', false, 'custody', 0.005],
    ['question_2', 'each_for_itself_minus_controller_alone', true, 'watched_inside_the_window', 0.01],
    ['question_3', 'central_minus_each_for_itself', true, 'watched_inside_the_window', 0.01],
    ['question_4', 'central_minus_controller_alone', true, 'watched_inside_the_window', 0.005],
  ]);
  assert.deepEqual(CLAIMS.map((c) => CONTRASTS[c.contrast]), [['decentralized', 'central'], ['each_for_itself', 'controller_alone'], ['central', 'each_for_itself'], ['central', 'controller_alone']]);
  assert.deepEqual(CLAIM_KEYS, ['question_1', 'question_2', 'question_3', 'question_4']);
  assert.equal(ONE_POINT, 0.01);
  for (const c of CLAIMS) said(`**${c.question}**`);
  said(
    'Decentralized less central, by custody in the operator\'s picture, against the truth, over the run, at each scarce fleet\'s undisturbed cell.',
    'Each for itself less the controller alone, by what the team itself watches inside the window, at each scarce fleet\'s cut cell.',
    'Central less each for itself, by the same measure at the same cells.',
    'Central less the controller alone, by the same measure at the same cells.',
    'one point, 0.01 of the watch, for questions 2 and 3',
    'and half a point for questions 1 and 4',
  );
});

/// The three sides a contrast can be on, by a letter: Above, None, Below.
const SIDE = { A: 'above zero', N: 'no', B: 'below zero' };
const LETTERS = Object.keys(SIDE);

test('a question\'s outcome: shown above zero, shown below zero, not shown, or not one answer, over every reading of its fleets and its two measures', () => {
  assert.deepEqual(OUTCOMES, ['shown above zero', 'shown below zero', 'not shown', 'not one answer']);
  assert.deepEqual(NOT_ONE_ANSWER, { range: 'not one answer across the scarce range', measures: 'not one answer by its two measures' });
  said(
    'If two fleets\' own contrasts are beyond two standard errors on opposite sides, the outcome of that question is "not one answer across the scarce range", and it counts for and against nothing.',
    'A claim is not one answer by its two measures only when the watch\'s contrast and this one are each beyond two of their standard errors, on opposite sides.',
    'Where one is beyond two and the other is not, the claim\'s outcome is the watch\'s, and the other is given beside it.',
    '**The outcomes, each question for itself.** Shown above zero, shown below zero, not shown, or not one answer.',
  );
  // Across the scarce range: of the 27 readings of three fleets, the twelve with one fleet above and one below, written
  // out here apart from the function, 16, 14 and 12 drones in that order.
  const OPPOSITE = ['AAB', 'ABA', 'ABB', 'ABN', 'ANB', 'BAA', 'BAB', 'BAN', 'BBA', 'BNA', 'NAB', 'NBA'];
  const triples = LETTERS.flatMap((a) => LETTERS.flatMap((b) => LETTERS.map((c) => a + b + c)));
  assert.equal(triples.length, 27);
  for (const t of triples) assert.equal(acrossTheScarceRange([...t].map((x) => SIDE[x])), OPPOSITE.includes(t), t);
  // By its two measures: the watch's side, then the truth's count's. Opposite only when both are beyond two.
  const MEASURES = { AA: false, AN: false, AB: true, NA: false, NN: false, NB: false, BA: true, BN: false, BB: false };
  for (const [pair, not] of Object.entries(MEASURES)) assert.equal(byItsTwoMeasures(SIDE[pair[0]], SIDE[pair[1]]), not, pair);
  // Every reading: the claim's side, the three fleets', and the second measure's, or none for the question that has none.
  let count = 0;
  const seen = new Set();
  for (const claim of LETTERS) {
    for (const t of triples) {
      for (const truth of [null, ...LETTERS]) {
        const got = outcomeOf(SIDE[claim], [...t].map((x) => SIDE[x]), truth && SIDE[truth]);
        const range = OPPOSITE.includes(t);
        const measures = truth !== null && MEASURES[claim + truth];
        const expected = range || measures ? 'not one answer' : { A: 'shown above zero', N: 'not shown', B: 'shown below zero' }[claim];
        assert.deepEqual(got, { outcome: expected, not_one_answer: [...(range ? ['not one answer across the scarce range'] : []), ...(measures ? ['not one answer by its two measures'] : [])] }, `${claim} ${t} ${truth}`);
        seen.add(got.outcome);
        count += 1;
      }
    }
  }
  assert.equal(count, 324);
  assert.deepEqual([...seen].sort(), [...OUTCOMES].sort());
  // Where one measure is beyond two and the other is not, the outcome is the watch's.
  assert.equal(outcomeOf('above zero', ['no', 'no', 'no'], 'no').outcome, 'shown above zero');
  assert.equal(outcomeOf('no', ['no', 'no', 'no'], 'below zero').outcome, 'not shown');
  // A pooled claim that is not shown, over fleets on opposite sides, is not one answer all the same.
  assert.equal(outcomeOf('no', ['above zero', 'no', 'below zero']).outcome, 'not one answer');
  for (const bad of [['up', ['no', 'no', 'no']], ['no', ['no', 'no']], ['no', ['no', 'no', 'maybe']], ['no', ['no', 'no', 'no'], 'down']]) assert.throws(() => outcomeOf(...bad), /no sides to read an outcome from/);
});

test('between fleets, and against fifty drones, a sentence may say two contrasts differ only when their per-seed difference is beyond two standard errors', () => {
  said(
    'unless the per-seed difference between those two fleets\' contrasts is beyond two of its standard errors; twelve drones less sixteen is given for every claim',
    'No sentence says a contrast is there, or is larger, where the fleet is scarce and not at fifty drones unless that difference is beyond two of its standard errors.',
  );
  assert.deepEqual(FLEET_PAIRS, [['twelve_less_sixteen', 12, 16], ['twelve_less_fourteen', 12, 14], ['fourteen_less_sixteen', 14, 16]]);
  assert.deepEqual(SIDES.map(maySayTheFleetsDiffer), [true, false, true]);
  assert.deepEqual(SIDES.map(maySayLargerWhereScarce), [false, false, true]);
  // Four seeds. Twelve less sixteen is 0.5 on every seed but one, where it is 0.25: beyond two standard errors.
  // Twelve less fourteen is 0.25, −0.25, 0.25 and −0.25: its mean is 0, and no sentence may set them apart.
  const by = { 16: [0, 0, 0, 0], 14: [0.25, 0.75, 0.25, 0.5], 12: [0.5, 0.5, 0.5, 0.25] };
  const between = betweenFleets(by);
  assert.deepEqual(Object.keys(between), ['twelve_less_sixteen', 'twelve_less_fourteen', 'fourteen_less_sixteen']);
  assert.deepEqual([between.twelve_less_sixteen.mean, between.twelve_less_sixteen.n, between.twelve_less_sixteen.a_sentence_may_say_the_two_fleets_differ], [0.4375, 4, true]);
  assert.deepEqual([between.twelve_less_fourteen.mean, between.twelve_less_fourteen.seeds_lower, between.twelve_less_fourteen.seeds_higher, between.twelve_less_fourteen.a_sentence_may_say_the_two_fleets_differ], [0, 2, 2, false]);
  assert.deepEqual(between.fourteen_less_sixteen.mean, 0.4375);
  // It is the per-seed difference, and not the difference of two means' errors: a figure of it, and one rule's answer.
  assert.deepEqual(Object.keys(between.twelve_less_sixteen), [...Object.keys(figure([0, 1])), 'a_sentence_may_say_the_two_fleets_differ']);
});

test('the search inside the window: the rest carry a claim when its contrast over them is beyond two standard errors and over the other seeds is not', () => {
  said('The rest carry a claim when its contrast over them is beyond two of its standard errors and over the other seeds is not.', 'the documents say it is the search that each for itself gives up, and do not call it custody coordinated');
  assert.ok(REST.yes.includes('it is the search that each for itself gives up') && REST.yes.includes('not called custody coordinated'));
  // Every reading: the rest's side, then the other seeds', each none where fewer than two seeds are there.
  const table = {
    'null null': REST.no, 'null A': REST.no, 'null N': REST.no, 'null B': REST.no,
    'N null': REST.no, 'N A': REST.no, 'N N': REST.no, 'N B': REST.no,
    'A null': REST.unsaid, 'A A': REST.no, 'A N': REST.yes, 'A B': REST.no,
    'B null': REST.unsaid, 'B A': REST.no, 'B N': REST.yes, 'B B': REST.no,
  };
  for (const rest of [null, ...LETTERS]) for (const detected of [null, ...LETTERS]) assert.equal(theRestCarryTheClaim(rest && SIDE[rest], detected && SIDE[detected]), table[`${rest} ${detected}`], `${rest} ${detected}`);
  assert.equal(Object.keys(table).length, 16);
});

test('beside question 1: the controller allocates better only if its lead holds from the opening on, over every reading', () => {
  said(
    'The documents say the controller allocates better only if its lead holds from the opening on, which is that contrast beyond two of its standard errors on the controller\'s side.',
    'A lead before the opening is said to be in the search.',
    'A lead in the picture where the watch\'s contrast over the run is within two standard errors is said to be in what reaches the station.',
  );
  assert.deepEqual(BESIDE_ONE, { allocates: 'the controller allocates better', search: 'a lead before the opening is in the search', station: 'a lead in the picture is in what reaches the station' });
  let count = 0;
  for (const claim of LETTERS) {
    for (const from of LETTERS) {
      for (const before of LETTERS) {
        for (const watch of LETTERS) {
          const got = besideQuestionOne({ claim: SIDE[claim], fromTheOpening: SIDE[from], beforeTheOpening: SIDE[before], watch: SIDE[watch] });
          // Decentralized less central: the controller's side is below zero.
          assert.equal(got.the_documents_may_say_the_controller_allocates_better, from === 'B', `${claim}${from}${before}${watch}`);
          assert.deepEqual(got.said, [...(from === 'B' ? [BESIDE_ONE.allocates] : []), ...(before === 'B' ? [BESIDE_ONE.search] : []), ...(claim === 'B' && watch === 'N' ? [BESIDE_ONE.station] : [])], `${claim}${from}${before}${watch}`);
          count += 1;
        }
      }
    }
  }
  assert.equal(count, 81);
  // Three of them, said out: a lead that holds; one that is all in the search; one that is in what reaches the station.
  assert.deepEqual(besideQuestionOne({ claim: 'below zero', fromTheOpening: 'below zero', beforeTheOpening: 'no', watch: 'below zero' }), { the_documents_may_say_the_controller_allocates_better: true, said: ['the controller allocates better'] });
  assert.deepEqual(besideQuestionOne({ claim: 'below zero', fromTheOpening: 'no', beforeTheOpening: 'below zero', watch: 'below zero' }), { the_documents_may_say_the_controller_allocates_better: false, said: ['a lead before the opening is in the search'] });
  assert.deepEqual(besideQuestionOne({ claim: 'below zero', fromTheOpening: 'no', beforeTheOpening: 'no', watch: 'no' }).said, ['a lead in the picture is in what reaches the station']);
  assert.throws(() => besideQuestionOne({ claim: 'no', fromTheOpening: 'no', beforeTheOpening: 'no' }), /no side to read beside question 1/);
});

test('the window\'s three contrasts are read together, over every pair of outcomes', () => {
  said(
    'No sentence says the auction matters with the station lost unless questions 3 and 4 are both shown above zero.',
    'If question 4 is shown above zero and question 3 is not, the documents say the central arm holds more than the controller alone',
    'this is not shown to be the auction\'s doing rather than a drone\'s own initiative',
    'If question 2 is below zero beyond two standard errors by the watch, whatever its outcome is called, question 3 is reported as what the auction recovers of what acting alone costs.',
  );
  // Question 3's outcome, then question 4's: whether a sentence may say the auction matters, and whether the central
  // arm's lead over the controller alone is said not to be shown to be the auction's doing.
  const [A, B, N, X] = OUTCOMES;
  const table = new Map([
    [`${A}|${A}`, [true, false]], [`${A}|${B}`, [false, false]], [`${A}|${N}`, [false, false]], [`${A}|${X}`, [false, false]],
    [`${B}|${A}`, [false, true]], [`${B}|${B}`, [false, false]], [`${B}|${N}`, [false, false]], [`${B}|${X}`, [false, false]],
    [`${N}|${A}`, [false, true]], [`${N}|${B}`, [false, false]], [`${N}|${N}`, [false, false]], [`${N}|${X}`, [false, false]],
    [`${X}|${A}`, [false, true]], [`${X}|${B}`, [false, false]], [`${X}|${N}`, [false, false]], [`${X}|${X}`, [false, false]],
  ]);
  assert.equal(table.size, 16);
  for (const q3 of OUTCOMES) {
    for (const q4 of OUTCOMES) {
      for (const below of [false, true]) {
        const [matters, notTheAuctions] = table.get(`${q3}|${q4}`);
        assert.deepEqual(readTogether({ q3, q4, q2BelowByTheWatch: below }), {
          a_sentence_may_say_the_auction_matters_with_the_station_lost: matters,
          said: [...(notTheAuctions ? [TOGETHER.not_the_auctions] : []), ...(below ? [TOGETHER.recovers] : [])],
        }, `${q3} | ${q4} | ${below}`);
      }
    }
  }
  assert.equal(TOGETHER.recovers, 'question 3 is reported as what the auction recovers of what acting alone costs');
  for (const bad of [{ q3: 'shown', q4: A, q2BelowByTheWatch: false }, { q3: A, q4: A }, { q3: A, q4: null, q2BelowByTheWatch: true }]) assert.throws(() => readTogether(bad), /no outcomes to read together/);
});

test('what counts against the auction, over every outcome of questions 3 and 4 and whether their seeds could have shown the size named', () => {
  said(
    '*What would count against the auction:* question 4 not shown or shown below zero, or question 3 shown below zero, in each case where the run\'s own seeds could have shown the size named.',
    'Then, with the station lost to a scarce fleet, the auction is not shown to hold more than drones that keep the task they were given, and that is said in those words.',
    'An outcome of not one answer, and a not shown where the seeds could not have shown that size, count for and against nothing and are said as that.',
  );
  assert.equal(AGAINST_THE_AUCTION, 'with the station lost to a scarce fleet, the auction is not shown to hold more than drones that keep the task they were given');
  const [A, B, N, X] = OUTCOMES;
  // How each question stands by its outcome, where its seeds could have shown its size and where they could not.
  // Question 4 not shown counts against; question 3 not shown does not. Shown below zero by seeds that could not have
  // shown the size is a reading the addendum does not name, and is said as that.
  const FOUR = new Map([[A, [STANDS.not_against, STANDS.not_against]], [B, [STANDS.against, STANDS.unsaid]], [N, [STANDS.against, STANDS.nothing]], [X, [STANDS.nothing, STANDS.nothing]]]);
  const THREE = new Map([[A, [STANDS.not_against, STANDS.not_against]], [B, [STANDS.against, STANDS.unsaid]], [N, [STANDS.not_against, STANDS.nothing]], [X, [STANDS.nothing, STANDS.nothing]]]);
  let count = 0;
  let against = 0;
  for (const o3 of OUTCOMES) {
    for (const c3 of [true, false]) {
      for (const o4 of OUTCOMES) {
        for (const c4 of [true, false]) {
          const [three, four] = [THREE.get(o3)[c3 ? 0 : 1], FOUR.get(o4)[c4 ? 0 : 1]];
          const counts = three === STANDS.against || four === STANDS.against;
          assert.deepEqual(againstTheAuction({ q3: { outcome: o3, could: c3 }, q4: { outcome: o4, could: c4 } }), { question_3: three, question_4: four, counts_against_the_auction: counts, said: counts ? AGAINST_THE_AUCTION : null }, `${o3} ${c3} | ${o4} ${c4}`);
          count += 1;
          against += counts ? 1 : 0;
        }
      }
    }
  }
  // Question 4 counts against in two of its eight readings, question 3 in one of its eight: 2 × 8 + 6 × 1 = 22 of 64.
  assert.deepEqual([count, against], [64, 22]);
  assert.deepEqual(STANDS, {
    against: 'counts against the auction',
    nothing: 'counts for and against nothing',
    not_against: 'does not count against the auction',
    unsaid: 'the addendum does not say: shown below zero, where the run\'s own seeds could not have shown the size named',
  });
  for (const bad of [{ q3: { outcome: A, could: true } }, { q3: { outcome: 'shown', could: true }, q4: { outcome: A, could: true } }, { q3: { outcome: A }, q4: { outcome: A, could: true } }]) assert.throws(() => againstTheAuction(bad), /no outcome to read against the auction/);
});

test('what counts against scarcity being the reason, over every reading of question 4\'s difference from fifty drones', () => {
  said(
    '*What would count against scarcity being the reason:* question 4\'s difference from fifty drones not shown above zero, where sixty seeds could have shown one point.',
    'If it is more than one point at question 4, the documents say the study cannot tell whether scarcity is the reason at that size.',
    'If scarcity is not the reason, it takes a task that changes, which is the next slice, and that is said.',
  );
  assert.ok(SCARCITY.against.includes('it takes a task that changes, which is the next slice') && SCARCITY.cannot_tell === 'the study cannot tell whether scarcity is the reason at that size');
  const table = {
    'A true': { counts_against_scarcity: false, said: null },
    'A false': { counts_against_scarcity: false, said: null },
    'N true': { counts_against_scarcity: true, said: SCARCITY.against },
    'N false': { counts_against_scarcity: false, said: SCARCITY.cannot_tell },
    'B true': { counts_against_scarcity: true, said: SCARCITY.against },
    'B false': { counts_against_scarcity: false, said: SCARCITY.cannot_tell },
  };
  for (const side of LETTERS) for (const could of [true, false]) assert.deepEqual(againstScarcity({ side: SIDE[side], could }), table[`${side} ${could}`], `${side} ${could}`);
  assert.throws(() => againstScarcity({ side: 'above', could: true }), /no difference to read against scarcity/);
  assert.throws(() => againstScarcity({ side: 'no' }), /no difference to read against scarcity/);
});

test('the opening rule and its fallback: 1,200 s, then 1,500 s, then no family, and a check holds at 0.02 and not past it', () => {
  said(
    'If the two differ by more than 0.02 in either arm at any fleet, the opening is 1,500 s, and 1,200 to 1,500 s is set against 1,500 to 2,100 s in the same way.',
    'If that fails as well, the family is not run and a third addendum says why.',
    'what the team watches is averaged over the pilot\'s seeds for 900 to 1,200 s and for 1,200 to 1,800 s',
  );
  assert.deepEqual(openingRule(true, null), { opening_s: 1200, said: OPENING_WORDS.first });
  assert.deepEqual(openingRule(false, true), { opening_s: 1500, said: OPENING_WORDS.second });
  assert.deepEqual(openingRule(false, false), { opening_s: null, said: OPENING_WORDS.none });
  assert.ok(OPENING_WORDS.none.startsWith('the family is not run and a third addendum says why'));
  // The second check is made when the first fails, and only then: every other pair is no reading.
  for (const bad of [[true, true], [true, false], [false, null], [null, null], [undefined, true], ['yes', null]]) assert.throws(() => openingRule(...bad), /the second check is made when the first fails, and only then/);
  // "By more than 0.02": at 0.02 the opening stands, and past it it does not, at any one of the differences.
  assert.equal(checkHolds([0, 0.02, 0.019, 0.02, 0, 0, 0, 0]), true);
  assert.equal(checkHolds([0, 0, 0, 0, 0, 0, 0, 0.02 + 2 ** -56]), false);
  assert.equal(checkHolds([0.0201, 0, 0, 0, 0, 0, 0, 0]), false);
  for (const bad of [[NaN], [-0.01], [null], ['0.01']]) assert.throws(() => checkHolds(bad), /a difference that is none/);
});

test('the count\'s three answers, each at its edge', () => {
  said(
    'If they differ on more than three of the sixty runs, orders are not reaching a scarce fleet and the family is not run.',
    'each carry no more than 0.2 of a drone a tick on a vehicle already fully held',
    'If any answer is no, the family is not run and a third addendum says why. Nothing else in the count changes anything.',
  );
  assert.deepEqual(Object.keys(ANSWERS), ['one', 'two', 'three']);
  said(ANSWERS.one.replace('On each seed', 'On each seed').replace(/\.$/, ''), ANSWERS.two.replace(/\.$/, ''));
  assert.deepEqual([MAY_DIFFER, NOT_REACHING, MAY_CARRY], [3, 'orders are not reaching a scarce fleet', 0.2]);
  // 1. Three runs may differ, and four may not.
  assert.deepEqual([0, 3, 4, 60].map(answerOne), [{ answer: 'yes', said: null }, { answer: 'yes', said: null }, { answer: 'no', said: NOT_REACHING }, { answer: 'no', said: NOT_REACHING }]);
  // 2. No 10 s with a live order, or the answer is no.
  assert.deepEqual([0, 1, 59].map(answerTwo), [{ answer: 'yes' }, { answer: 'no' }, { answer: 'no' }]);
  // 3. No more than 0.2 of a drone a tick: over twenty seeds of 24,000 ticks, 96,000 drone-ticks are 0.2 exactly and
  // are not more; one more is. Inside the window, of 6,000 ticks, 24,000 are.
  assert.equal(carriesTooMany({ drone_ticks: 96000, seeds: 20, ticks: 24000 }), false);
  assert.equal(carriesTooMany({ drone_ticks: 96001, seeds: 20, ticks: 24000 }), true);
  assert.equal(carriesTooMany({ drone_ticks: 24000, seeds: 20, ticks: 6000 }), false);
  assert.equal(carriesTooMany({ drone_ticks: 24001, seeds: 20, ticks: 6000 }), true);
  assert.equal(carriesTooMany({ drone_ticks: 0, seeds: 4, ticks: 27000 }), false);
  const fine = { drone_ticks: 100, seeds: 20, ticks: 24000 };
  assert.deepEqual([answerThree([fine, fine, fine]), answerThree([fine, { ...fine, drone_ticks: 96001 }, fine]), answerThree([])], [{ answer: 'yes' }, { answer: 'no' }, { answer: 'yes' }]);
  for (const bad of [-1, 1.5, null, '3']) {
    assert.throws(() => answerOne(bad), /no count of runs that differ/);
    assert.throws(() => answerTwo(bad), /no count of 10 s/);
    assert.throws(() => carriesTooMany({ drone_ticks: bad, seeds: 20, ticks: 24000 }), /no total of drone-ticks/);
  }
});

test('the size rule fixes 240 or 480 seeds, or says a claim is beyond the study, over every reading of the four claims', () => {
  said(
    'It is worked for each of the four claims at 240 seeds and written in this note before the run. If it is more than the claim\'s size at any of the four, the scarce fleets run on seeds 5001 to 5480.',
    'If 480 seeds could not show its size at a claim either, that claim is said, before the run, to be beyond this study at that size.',
    'The rule reads the four claims and not their differences from fifty drones.',
  );
  assert.equal(BEYOND, 'beyond this study at that size');
  // A claim's standard deviation at which 240 seeds, and 480, could show its size exactly; a little under it they
  // can, and a little over they cannot.
  const edge = (size, n) => (size * Math.sqrt(n)) / 2.8;
  const LEVEL = { fine: (size) => edge(size, 240) * 0.999, more: (size) => edge(size, 240) * 1.001, far: (size) => edge(size, 480) * 1.001 };
  assert.ok(CLAIMS.every((c) => LEVEL.more(c.size) < edge(c.size, 480) * 0.999));
  const levels = Object.keys(LEVEL);
  let count = 0;
  for (const a of levels) {
    for (const b of levels) {
      for (const c of levels) {
        for (const d of levels) {
          const at = [a, b, c, d];
          const got = sizeRule(Object.fromEntries(CLAIMS.map((claim, i) => [claim.key, LEVEL[at[i]](claim.size)])));
          assert.deepEqual(got, { n: at.every((x) => x === 'fine') ? 240 : 480, beyond_this_study: CLAIM_KEYS.filter((_, i) => at[i] === 'far') }, at.join(' '));
          count += 1;
        }
      }
    }
  }
  assert.equal(count, 81);
  // No spread at all is 240 seeds, and nothing beyond.
  assert.deepEqual(sizeRule(Object.fromEntries(CLAIM_KEYS.map((key) => [key, 0]))), { n: 240, beyond_this_study: [] });
  // Question 1 and question 4 are read against half a point, and questions 2 and 3 against one: a spread that 240
  // seeds can show one point of, and not half a point of, extends the seeds only where it is question 1's or 4's.
  const between = (edge(0.005, 240) + edge(0.01, 240)) / 2;
  const only = (key) => sizeRule(Object.fromEntries(CLAIM_KEYS.map((k) => [k, k === key ? between : 0]))).n;
  assert.deepEqual(CLAIM_KEYS.map(only), [480, 240, 240, 480]);
  assert.throws(() => sizeRule({ question_1: 0.01, question_2: 0.01, question_3: 0.01 }), /no standard deviation of question_4/);
  assert.throws(() => sizeRule({ question_1: 0.01, question_2: -1, question_3: 0.01, question_4: 0.01 }), /no standard deviation of question_2/);
});

/// A number from 0 to 1 that is fixed by what names it: the made-up runs' noise.
const u = (...parts) => parseInt(sha(parts.join(' ')).slice(0, 8), 16) / 2 ** 32;
/// What only the making knows, made up; the guard's values are the committed study's, as a guard that held has them.
const MADE = {
  date: '2026-11-29',
  commit: 'b'.repeat(40),
  binary: 'd'.repeat(64),
  guard: guardRuns().map((g) => ({ ...g, ...held(COMMITTED, g), digest: sha(`guard ${runKey(g)}`), seconds: 1 })),
  reused: 0,
};
/// The levels of four seeds in turn, each a sum of halves, so that an average of them is exact: at 0.99 or above,
/// under 0.75, at 0.75 itself, and at 0.99 or above again.
const LEVELS = [1, 0.5, 0.75, 0.9921875];
/// A made-up pilot. The decentralized arm watches a level that is its seed's, at every fleet, less each of `steps`
/// from its bin on at its fleet. The central arm's differences are given as the tool writes them.
function madeUpPilot(plan, { steps = [], central = { 1200: { 16: 0.004, 14: 0.006, 12: 0.02, 50: 0 } } } = {}) {
  return {
    decentralized: (fleet, seed) => {
      const i = seed - plan.before[0];
      const less = (b) => steps.filter((s) => s.fleet === fleet && b >= s.from_bin).reduce((x, s) => x + s.by, 0);
      return { digest: sha(`pilot ${fleet} ${seed}`), watched_by_10s: Array.from({ length: 270 }, (_, b) => LEVELS[i % 4] - less(b)), undetected_at_1200_s: i % 5 === 0 ? 1 : 0, undetected_at_1500_s: i % 10 === 0 ? 2 : 0 };
    },
    central,
  };
}
/// A made-up count at an opening, the same in every arm and at every fleet but for what the knobs change:
/// `differ(fleet, i)` has the arms with a controller end on two digests at the opening; `live(fleet, arm, i)` is the
/// 10 s of the window with a live order; `carried(fleet, cut, arm)` the drone-ticks beyond the slots over the run, a
/// seed; and `inside(fleet, arm)` the same inside the window.
function madeUpCount(plan, opening, { differ = () => false, live = () => 0, carried = () => 240, inside = () => 60 } = {}) {
  const samples = runLength(opening) / 10;
  const [from, to] = [opening / 10, (opening + 600) / 10];
  return (fleet, cut, arm, seed) => {
    const i = seed - plan.before[0];
    const searching = Array.from({ length: samples }, (_, s) => (s < from ? 2 : s < to ? 1 : 3));
    const handing = Array.from({ length: samples }, (_, s) => (s >= from - 30 && s < from ? 1 : 0));
    return {
      digest: sha(`count ${opening} ${fleet} ${cut} ${arm} ${seed}`),
      on_a_slot: searching.map((s, k) => fleet - s - handing[k]),
      handing_over: handing,
      searching,
      came: { over_the_run: { by_capture: 12, from_a_search: 24, another_way: 0, not_told_apart: 0 }, inside_the_window: { by_capture: 6, from_a_search: 3, another_way: 0, not_told_apart: 0 } },
      listed: cut && arm === 'controller_alone' && i % 2 === 0 ? [[2, opening + 30]] : [],
      beyond_slots_drone_ticks: carried(fleet, cut, arm),
      ...(cut ? {
        at_the_opening: { digest: sha(`at the opening ${fleet} ${seed} ${arm === 'decentralized' || (arm === 'each_for_itself' && differ(fleet, i)) ? arm : 'with a controller'}`), beyond_slots_drone_ticks: 100, without_order: arm === 'decentralized' ? 1 : 0.03125 },
        at_the_windows_end: { digest: sha(`at the window's end ${fleet} ${arm} ${seed}`), beyond_slots_drone_ticks: 100 + inside(fleet, arm), ten_s_with_a_live_order: live(fleet, arm, i) },
      } : {}),
    };
  };
}
/// A made-up spread's runs: every contrast is `scale` on some seeds and nothing on the rest, at every fleet alike.
/// Question 1's is `scale` on the even seeds; question 2's minus `scale` on every fourth; question 3's `scale` on the
/// odd ones; and question 4's the two together.
const madeUpSpread = (plan, scale = 1 / 64) => (fleet, cut, arm, seed) => {
  const i = seed - plan.before[0];
  return {
    digest: sha(`spread ${fleet} ${cut} ${arm} ${seed}`),
    custody: 0.5 + (arm === 'decentralized' && i % 2 === 0 ? scale : 0),
    watched_inside_the_window: 0.5 + (arm === 'central' && i % 2 === 1 ? scale : 0) + (arm === 'controller_alone' && i % 4 === 0 ? scale : 0),
  };
};
/// A file before the run, whole, from made-up runs: `knobs` are the three steps' own.
function madeUpBefore(plan = PLAN, { pilot = {}, count = {}, spread = 1 / 64, made = MADE, steps = 3 } = {}) {
  const p = madeUpPilot(plan, pilot);
  const opening = pilotFigures(plan, p).opening_s ?? (plan === TRIAL ? 1200 : null);
  return beforeFigures({
    plan,
    pilot: p,
    count: steps >= 2 && opening !== null ? madeUpCount(plan, opening, count) : null,
    spread: steps >= 3 && opening !== null ? spreadDeviations(spreadValues(plan, madeUpSpread(plan, spread))) : null,
    made,
  });
}
const written = (file) => JSON.parse(compactJson(file));
const WHY = ': not what its per-seed values and the plan give';
const beforeWrong = (file, real = true) => beforeMismatches(file, { study: COMMITTED, real });
const beforeTampered = (change, knobs = {}) => {
  const file = written(madeUpBefore(PLAN, knobs));
  change(file);
  return beforeWrong(file);
};

test('the pilot checks the opening in both arms and describes each fleet, and of the central arm only the differences are written', () => {
  // As made up: every fleet level in the decentralized arm, and the central arm within 0.02 at every fleet, at 0.02 itself at twelve drones.
  const p = pilotFigures(PLAN, madeUpPilot(PLAN));
  assert.deepEqual(Object.keys(p), ['what', 'run_s', 'seeds', 'checks', 'opening_s', 'said', 'fleets']);
  assert.deepEqual([p.run_s, p.seeds, p.opening_s, p.said, p.checks.length], [2700, [4001, 4020], 1200, 'the opening is 1,200 s', 1]);
  const [first] = p.checks;
  assert.deepEqual([first.opening_s, first.before_s, first.after_s, first.may_differ_by, first.holds], [1200, [900, 1200], [1200, 1800], 0.02, true]);
  // The decentralized arm: the two averages over the seeds and how far apart they are. The levels of five seeds each
  // average 0.810546875.
  for (const fleet of FLEETS) assert.deepEqual(first.decentralized[fleet], { before: 0.810546875, after: 0.810546875, difference: 0 });
  // Of the central arm the check's differences and nothing else: no average, no seed, no digest.
  for (const fleet of FLEETS) assert.deepEqual(Object.keys(first.central[fleet]), ['difference']);
  assert.deepEqual(FLEETS.map((fleet) => first.central[fleet].difference), [0.004, 0.006, 0.02, 0]);
  said('Of the central arm the tool writes the check\'s differences and nothing else.');
  // Each fleet's state, in the decentralized arm, from the opening to 1,200 s beyond it: each seed's watch beside the
  // mean, the seeds at 0.99 or above and under 0.75, and the seeds with a vehicle no drone had detected at the opening.
  const state = p.fleets[2].state;
  assert.deepEqual([p.fleets.map((f) => f.fleet), state.from_s, state.to_s, state.watch_by_seed.slice(0, 4), state.mean], [[16, 14, 12, 50], 1200, 2400, LEVELS, 0.810546875]);
  assert.deepEqual([state.seeds_at_0_99_or_above, state.seeds_under_0_75, state.seeds_with_a_vehicle_undetected_at_the_opening], [10, 5, [4001, 4006, 4011, 4016]]);
  said('how many of the twenty seeds are at 0.99 or above and how many under 0.75', 'and the seeds in which a vehicle has been detected by no drone when the cut would open');
  assert.deepEqual(Object.keys(p.fleets[0].by_seed), ['digest', 'watched_by_10s', 'undetected_at_1200_s', 'undetected_at_1500_s']);
  assert.deepEqual([p.fleets[0].by_seed.digest.length, p.fleets[0].by_seed.watched_by_10s[19].length], [20, 270]);

  // The decentralized arm drops by 1/32 at 1,200 s at twelve drones: the first check fails, the second is made, at
  // 1,200 to 1,500 s against 1,500 to 2,100 s, and the opening is 1,500 s.
  const central = { 1200: { 16: 0.004, 14: 0.006, 12: 0.02, 50: 0 }, 1500: { 16: 0.001, 14: 0.002, 12: 0.003, 50: 0.02 } };
  const moved = pilotFigures(PLAN, madeUpPilot(PLAN, { steps: [{ fleet: 12, from_bin: 120, by: 1 / 32 }], central }));
  assert.deepEqual([moved.checks.map((c) => [c.opening_s, c.before_s, c.after_s, c.holds]), moved.opening_s, moved.said], [[[1200, [900, 1200], [1200, 1800], false], [1500, [1200, 1500], [1500, 2100], true]], 1500, OPENING_WORDS.second]);
  assert.deepEqual([moved.checks[0].decentralized[12].difference, moved.checks[0].decentralized[16].difference, moved.checks[1].decentralized[12].difference], [0.03125, 0, 0]);
  assert.deepEqual(FLEETS.map((fleet) => moved.checks[1].central[fleet]), [{ difference: 0.001 }, { difference: 0.002 }, { difference: 0.003 }, { difference: 0.02 }]);
  // The state is then from 1,500 s, and the undetected vehicles are those at 1,500 s.
  assert.deepEqual([moved.fleets[0].state.from_s, moved.fleets[0].state.to_s, moved.fleets[0].state.seeds_with_a_vehicle_undetected_at_the_opening], [1500, 2700, [4001, 4011]]);
  // The central arm alone fails the first check, by a hair past 0.02 at one fleet.
  assert.equal(pilotFigures(PLAN, madeUpPilot(PLAN, { central: { ...central, 1200: { 16: 0.004, 14: 0.0200001, 12: 0, 50: 0 } } })).opening_s, 1500);
  // A second drop at 1,500 s, or the central arm past 0.02 there: both checks fail, the family is not run, and no
  // fleet's state is given, since no opening is left.
  const none = pilotFigures(PLAN, madeUpPilot(PLAN, { steps: [{ fleet: 12, from_bin: 120, by: 1 / 32 }, { fleet: 50, from_bin: 150, by: 1 / 32 }], central }));
  assert.deepEqual([none.checks.map((c) => c.holds), none.opening_s, none.said, none.fleets.map((f) => f.state)], [[false, false], null, OPENING_WORDS.none, [null, null, null, null]]);
  assert.equal(pilotFigures(PLAN, madeUpPilot(PLAN, { steps: [{ fleet: 16, from_bin: 120, by: 1 / 32 }], central: { ...central, 1500: { ...central[1500], 14: 0.03 } } })).opening_s, null);
  // A drop of 1/64 is within 0.02, and moves nothing.
  assert.equal(pilotFigures(PLAN, madeUpPilot(PLAN, { steps: [{ fleet: 12, from_bin: 120, by: 1 / 64 }] })).opening_s, 1200);
  // The second check's differences are written only when the first fails; and when it fails they must be there.
  assert.throws(() => pilotFigures(PLAN, madeUpPilot(PLAN, { central })), /the second check of the opening is made only when the first fails: of the central arm nothing else is written/);
  assert.throws(() => pilotFigures(PLAN, madeUpPilot(PLAN, { steps: [{ fleet: 12, from_bin: 120, by: 1 / 32 }] })), /without the central arm's difference at 16 drones, for an opening of 1500 s/);
  assert.throws(() => pilotFigures(PLAN, madeUpPilot(PLAN, { central: { 1200: { 16: 0.004, 14: 0.006, 12: 0.02 } } })), /without the central arm's difference at 50 drones, for an opening of 1200 s/);
});

test('the central arm\'s differences are worked from its runs\' averages, which are then let go, and the second only when the first check fails', () => {
  const dec = madeUpPilot(PLAN).decentralized;
  // Each run's four averages: before and after 1,200 s, and before and after 1,500 s. At twelve drones the later
  // average is 0.03 higher on every seed at 1,200 s; elsewhere the two are one.
  const spans = (by12, by50 = 0) => (fleet, seed) => ({ 1200: [0.5, 0.5 + (fleet === 12 ? by12 : 0)], 1500: [0.75, 0.75 - (fleet === 50 ? by50 : 0) + (seed % 2 === 0 ? 0.01 : -0.01) * 0] });
  const held0 = centralDifferences(PLAN, dec, spans(0));
  assert.deepEqual(held0, { 1200: { 16: 0, 14: 0, 12: 0, 50: 0 } });
  const failed = centralDifferences(PLAN, dec, spans(0.03, 0.25));
  assert.deepEqual(Object.keys(failed), ['1200', '1500']);
  near(failed[1200][12], 0.03);
  assert.deepEqual([failed[1200][16], failed[1500][50], failed[1500][12]], [0, 0.25, 0]);
  // A difference has no sign: the later average lower by 0.03 is 0.03.
  near(centralDifferences(PLAN, dec, spans(-0.03))[1200][12], 0.03);
  // The second is made when the decentralized arm fails the first check, too.
  const stepped = madeUpPilot(PLAN, { steps: [{ fleet: 14, from_bin: 120, by: 1 / 32 }] }).decentralized;
  assert.deepEqual(Object.keys(centralDifferences(PLAN, stepped, spans(0))), ['1200', '1500']);
  // What comes of it is what the pilot's figures take.
  assert.equal(pilotFigures(PLAN, { decentralized: dec, central: failed }).opening_s, null);
  assert.equal(pilotFigures(PLAN, { decentralized: dec, central: centralDifferences(PLAN, dec, spans(0.03)) }).opening_s, 1500);
});

test('the count is duties and the truth\'s count of drones on a vehicle already fully held, and its three answers stop the family', () => {
  const c = countFigures(PLAN, 1200, madeUpCount(PLAN, 1200));
  assert.deepEqual(Object.keys(c), ['what', 'seeds', 'opening_s', 'window_s', 'run_s', 'spans_s', 'fleets', 'answers', 'every_answer_is_yes', 'said']);
  assert.deepEqual([c.seeds, c.opening_s, c.window_s, c.run_s, c.fleets.map((f) => f.fleet)], [[4001, 4020], 1200, [1200, 1800], 2400, [16, 14, 12]]);
  assert.deepEqual(c.spans_s, { the_300_s_before_the_opening: [900, 1200], inside_the_window: [1200, 1800], after_the_window: [1800, 2400] });
  const cut = c.fleets[2].cut.central;
  assert.deepEqual(Object.keys(cut), ['duties', 'on_a_vehicle_already_fully_held', 'without_live_order_before_the_opening', 'by_seed']);
  // Duties, as means over a span's samples and the seeds: of twelve drones, two searching and one handing over
  // before the opening, one searching inside the window, three after it.
  assert.deepEqual(cut.duties, {
    the_300_s_before_the_opening: { on_a_slot: 9, handing_over: 1, searching: 2 },
    inside_the_window: { on_a_slot: 11, handing_over: 0, searching: 1 },
    after_the_window: { on_a_slot: 9, handing_over: 0, searching: 3 },
  });
  // On a vehicle already fully held: 240 drone-ticks over 24,000 ticks is 0.01 a tick, and 60 over the window's
  // 6,000 the same; at the samples, 12 by capture and 24 from a search over 240, and 6 and 3 over the window's 60.
  assert.deepEqual(cut.on_a_vehicle_already_fully_held, {
    a_tick_over_the_run: 0.01,
    a_tick_inside_the_window: 0.01,
    how_each_came_a_sample_over_the_run: { by_capture: 0.05, from_a_search: 0.1, another_way: 0, not_told_apart: 0 },
    how_each_came_a_sample_inside_the_window: { by_capture: 0.1, from_a_search: 0.05, another_way: 0, not_told_apart: 0 },
  });
  // The undisturbed cell has no partial runs: nothing inside the window from the truth's totals, and no share before the opening.
  const calm = c.fleets[2].undisturbed.central;
  assert.deepEqual([calm.on_a_vehicle_already_fully_held.a_tick_inside_the_window, calm.without_live_order_before_the_opening, cut.without_live_order_before_the_opening], [null, null, 0.03125]);
  assert.deepEqual(Object.keys(calm.by_seed), ['digest', 'beyond_slots_drone_ticks', 'on_a_slot', 'handing_over', 'searching', 'came_over_the_run', 'came_inside_the_window']);
  assert.deepEqual(Object.keys(cut.by_seed), [...Object.keys(calm.by_seed), 'at_the_opening', 'at_the_windows_end']);
  // The listed drones are the controller alone's, at a cut cell.
  assert.deepEqual(Object.keys(c.fleets[0].cut.controller_alone.by_seed).at(-1), 'from_a_search_to_a_slot_inside_the_window');
  assert.deepEqual(c.fleets[0].cut.controller_alone.by_seed.from_a_search_to_a_slot_inside_the_window.slice(0, 3), [[[2, 1230]], [], [[2, 1230]]]);
  for (const arm of ARM_NAMES) assert.equal('from_a_search_to_a_slot_inside_the_window' in c.fleets[0].undisturbed[arm].by_seed, false);

  // The three answers, each yes as made up.
  const a = c.answers;
  assert.deepEqual([a.one.asked, a.two.asked, a.three.asked], [ANSWERS.one, ANSWERS.two, ANSWERS.three]);
  assert.deepEqual([a.one.runs, a.one.differ, a.one.may_differ, a.one.differing, a.one.answer, a.one.said], [60, 0, 3, [], 'yes', null]);
  assert.deepEqual(a.one.beside_it_with_no_rule.without_live_order_before_the_opening[14], { decentralized: 1, central: 0.03125, each_for_itself: 0.03125, controller_alone: 0.03125 });
  assert.deepEqual([a.two.ten_s_with_a_live_order, a.two.answer, a.two.listed_with_no_rule.drones], [0, 'yes', 30]);
  assert.deepEqual([a.three.may_carry, a.three.answer, a.three.carried.length], [0.2, 'yes', 9]);
  assert.deepEqual(a.three.carried.slice(0, 3), [
    { fleet: 16, arm: 'decentralized', over: 'the run at the undisturbed cell', drone_ticks: 4800, seeds: 20, ticks: 24000, a_tick: 0.01, more_than_may_be_carried: false },
    { fleet: 16, arm: 'central', over: 'the run at the undisturbed cell', drone_ticks: 4800, seeds: 20, ticks: 24000, a_tick: 0.01, more_than_may_be_carried: false },
    { fleet: 16, arm: 'central', over: 'the window at the cut cell', drone_ticks: 1200, seeds: 20, ticks: 6000, a_tick: 0.01, more_than_may_be_carried: false },
  ]);
  assert.deepEqual([c.every_answer_is_yes, c.said], [true, null]);

  // 1. Three runs may differ, and the fourth stops the family: a run is a fleet and a seed, and the three arms with a
  // controller are on one digest at the opening or they are not.
  const three = countFigures(PLAN, 1200, madeUpCount(PLAN, 1200, { differ: (fleet, i) => (fleet === 12 && i < 2) || (fleet === 16 && i === 19) }));
  assert.deepEqual([three.answers.one.differ, three.answers.one.differing, three.answers.one.answer, three.every_answer_is_yes], [3, [{ fleet: 16, seed: 4020 }, { fleet: 12, seed: 4001 }, { fleet: 12, seed: 4002 }], 'yes', true]);
  const four = countFigures(PLAN, 1200, madeUpCount(PLAN, 1200, { differ: (fleet, i) => fleet === 14 && i < 4 }));
  assert.deepEqual([four.answers.one.differ, four.answers.one.answer, four.answers.one.said, four.every_answer_is_yes, four.said], [4, 'no', NOT_REACHING, false, 'the family is not run and a third addendum says why: an answer of the count is no']);
  // 2. One 10 s with a live order, in one arm with a controller on one seed, is a no. The decentralized arm's is not asked.
  const live = countFigures(PLAN, 1200, madeUpCount(PLAN, 1200, { live: (fleet, arm, i) => (fleet === 16 && arm === 'controller_alone' && i === 7 ? 1 : 0) }));
  assert.deepEqual([live.answers.two.ten_s_with_a_live_order, live.answers.two.answer, live.every_answer_is_yes], [1, 'no', false]);
  assert.equal(countFigures(PLAN, 1200, madeUpCount(PLAN, 1200, { live: (fleet, arm) => (arm === 'decentralized' ? 59 : 0) })).answers.two.answer, 'yes');
  // 3. Each of the nine figures at 0.2 exactly is a yes: 4,800 drone-ticks a seed over the run, 1,200 inside the window.
  const edge = { carried: () => 4800, inside: () => 1200 };
  assert.deepEqual(countFigures(PLAN, 1200, madeUpCount(PLAN, 1200, edge)).answers.three.carried.map((x) => [x.a_tick, x.more_than_may_be_carried]), Array(9).fill([0.2, false]));
  // One drone-tick more, in any one of the nine, is a no; and in an arm or a cell that is not asked it changes nothing.
  for (const [fleet, cutCell, arm] of [[16, false, 'decentralized'], [14, false, 'central'], [12, false, 'central']]) {
    const more = countFigures(PLAN, 1200, madeUpCount(PLAN, 1200, { ...edge, carried: (f, cut, a) => (f === fleet && cut === cutCell && a === arm ? 4801 : 4800) }));
    assert.deepEqual([more.answers.three.answer, more.answers.three.carried.filter((x) => x.more_than_may_be_carried).map((x) => [x.fleet, x.arm])], ['no', [[fleet, arm]]]);
  }
  const window = countFigures(PLAN, 1200, madeUpCount(PLAN, 1200, { ...edge, inside: (fleet, arm) => (fleet === 12 && arm === 'central' ? 1201 : 1200) }));
  assert.deepEqual([window.answers.three.answer, window.answers.three.carried.filter((x) => x.more_than_may_be_carried).map((x) => x.over)], ['no', ['the window at the cut cell']]);
  const notAsked = { carried: (fleet, cut, arm) => (cut || ['each_for_itself', 'controller_alone'].includes(arm) ? 20000 : 240), inside: (fleet, arm) => (arm === 'central' ? 60 : 5000) };
  assert.equal(countFigures(PLAN, 1200, madeUpCount(PLAN, 1200, notAsked)).answers.three.answer, 'yes');
  // A running total that fell is no count.
  assert.throws(() => countFigures(PLAN, 1200, madeUpCount(PLAN, 1200, { inside: () => -1 })), /a running total that fell/);
  // At an opening of 1,500 s the run is 2,700 s and the spans move with it.
  const later = countFigures(PLAN, 1500, madeUpCount(PLAN, 1500));
  assert.deepEqual([later.window_s, later.run_s, later.spans_s.the_300_s_before_the_opening, later.answers.three.carried[0].ticks, later.fleets[0].cut.central.duties.inside_the_window.searching], [[1500, 2100], 2700, [1200, 1500], 27000, 1]);
});

test('a run of the count, its export and its partial runs are one value, and an export that ends on another digest is not the run', () => {
  const value = (run) => {
    if (run.kind === 'count') return { digest: sha('one'), beyond_slots_drone_ticks: 7 };
    if (run.kind === 'count-export') return { digest: sha(run.seed === 4002 ? 'another' : 'one'), on_a_slot: [1], handing_over: [0], searching: [2], came: {}, listed: [] };
    return run.to === 'the_opening' ? { digest: sha('o'), beyond_slots_drone_ticks: 1, without_order: 0.5 } : { digest: sha('e'), beyond_slots_drone_ticks: 3, ten_s_with_a_live_order: 0 };
  };
  const of = countOf(1200, value);
  assert.deepEqual(of(12, false, 'central', 4001), { digest: sha('one'), on_a_slot: [1], handing_over: [0], searching: [2], came: {}, listed: [], beyond_slots_drone_ticks: 7 });
  assert.deepEqual(Object.keys(of(12, true, 'central', 4001)).slice(-2), ['at_the_opening', 'at_the_windows_end']);
  assert.deepEqual(of(12, true, 'central', 4001).at_the_windows_end, { digest: sha('e'), beyond_slots_drone_ticks: 3, ten_s_with_a_live_order: 0 });
  assert.throws(() => of(12, true, 'central', 4002), /count 12 cut at 1200 central 4002: its export ends on another digest, and is not the run/);
});

test('the spread writes a standard deviation and a count of zeros, and nothing a claim could be worked from', () => {
  const values = spreadValues(PLAN, madeUpSpread(PLAN));
  assert.deepEqual(Object.keys(values), CLAIM_KEYS);
  assert.deepEqual(Object.keys(values.question_1), ['pooled', 'fleets', 'less_fifty']);
  // Question 1's contrast is 1/64 on the even seeds and nothing on the odd, at every fleet: so is the pooled value;
  // and less fifty drones, nothing on any seed.
  assert.deepEqual([values.question_1.pooled.slice(0, 4), values.question_1.fleets[50].slice(0, 2), values.question_1.less_fifty.pooled.slice(0, 3)], [[1 / 64, 0, 1 / 64, 0], [1 / 64, 0], [0, 0, 0]]);
  assert.deepEqual([Object.keys(values.question_1.fleets), Object.keys(values.question_1.less_fifty.fleets)], [['12', '14', '16', '50'], ['12', '14', '16']]);
  // Question 2's is minus 1/64 on every fourth seed; question 3's 1/64 on the odd; question 4's the two together.
  assert.deepEqual([values.question_2.pooled.slice(0, 5), values.question_3.pooled.slice(0, 4), values.question_4.pooled.slice(0, 5)], [[-1 / 64, 0, 0, 0, -1 / 64], [0, 1 / 64, 0, 1 / 64], [-1 / 64, 1 / 64, 0, 1 / 64, -1 / 64]]);
  // What is written: of twenty values, ten at 1/64 and ten at nothing, the standard deviation is the root of
  // 20 × (1/128)² / 19, and ten are exactly zero. No mean, no sign, no seed's value.
  const d = spreadDeviations(values);
  assert.deepEqual(d.question_1.pooled, { standard_deviation: Math.sqrt((20 * (1 / 128) ** 2) / 19), exactly_zero: 10 });
  assert.deepEqual(d.question_1.less_fifty.pooled, { standard_deviation: 0, exactly_zero: 20 });
  assert.deepEqual([d.question_2.pooled.exactly_zero, d.question_3.fleets[14].exactly_zero, d.question_4.pooled.exactly_zero], [15, 10, 5]);
  // A sign is not written: the spread of a contrast and of its opposite are one.
  assert.deepEqual(spreadOf([0, 0.25, 0, -0.5]), spreadOf([0, -0.25, 0, 0.5]));
  assert.deepEqual(Object.keys(spreadOf([0, 1])), ['standard_deviation', 'exactly_zero']);
  said('writes only the standard deviation of the twenty values and how many are exactly zero, at each fleet: no mean, no sign and no seed\'s value', 'A standard deviation of twenty values is a rough figure, rougher where most are zero, and that is said with it.');

  const s = spreadFigures(PLAN, d);
  assert.deepEqual(Object.keys(s), ['what', 'seeds', 'values', 'claims', 'seeds_rule', 'scarcity']);
  assert.ok(s.what.includes('A standard deviation of twenty values is a rough figure, rougher where most are zero.'));
  assert.deepEqual([s.seeds, s.values], [[4001, 4020], 20]);
  const one = s.claims.question_1;
  assert.deepEqual(Object.keys(one), ['size', 'pooled', 'fleets', 'less_fifty', 'what_240_seeds_could_show', 'what_480_seeds_could_show', 'what_sixty_seeds_could_show_of_the_difference_from_fifty']);
  assert.deepEqual([one.size, one.pooled, one.less_fifty.pooled], [0.005, d.question_1.pooled, d.question_1.less_fifty.pooled]);
  // What the seeds could show: 2.8 standard deviations over the root of 240, of 480, and of sixty for the difference.
  near(one.what_240_seeds_could_show, (2.8 * d.question_1.pooled.standard_deviation) / Math.sqrt(240));
  near(one.what_480_seeds_could_show, (2.8 * d.question_1.pooled.standard_deviation) / Math.sqrt(480));
  near(s.claims.question_4.what_sixty_seeds_could_show_of_the_difference_from_fifty, (2.8 * d.question_4.less_fifty.pooled.standard_deviation) / Math.sqrt(60));
  assert.deepEqual([one.what_sixty_seeds_could_show_of_the_difference_from_fifty, s.scarcity.what_sixty_seeds_could_show, s.scarcity.said, s.scarcity.one_point], [0, 0, null, 0.01]);
  // At this spread 240 seeds can show every claim's size.
  assert.ok(CLAIM_KEYS.every((key) => s.claims[key].what_240_seeds_could_show < s.claims[key].size));
  assert.deepEqual(s.seeds_rule, { asked: s.seeds_rule.asked, n: 240, scarce_seeds: [5001, 5240], beyond_this_study: [], said: null });
  // A wider spread: 240 seeds cannot show half a point of question 4, and 480 can, so the scarce fleets run on 480
  // and no claim is beyond the study. Wider still: 480 cannot show any claim's size either, and each is beyond this
  // study at that size.
  const wider = spreadFigures(PLAN, spreadDeviations(spreadValues(PLAN, madeUpSpread(PLAN, 0.04))));
  assert.deepEqual(CLAIM_KEYS.map((key) => [wider.claims[key].what_240_seeds_could_show > wider.claims[key].size, wider.claims[key].what_480_seeds_could_show > wider.claims[key].size]), [[false, false], [false, false], [false, false], [true, false]]);
  assert.deepEqual([wider.seeds_rule.n, wider.seeds_rule.scarce_seeds, wider.seeds_rule.beyond_this_study, wider.seeds_rule.said], [480, [5001, 5480], [], null]);
  const widest = spreadFigures(PLAN, spreadDeviations(spreadValues(PLAN, madeUpSpread(PLAN, 1 / 4))));
  assert.deepEqual([widest.seeds_rule.n, widest.seeds_rule.beyond_this_study, widest.seeds_rule.said], [480, CLAIM_KEYS, `${CLAIM_KEYS.join(', ')}: ${BEYOND}`]);
  // Where sixty seeds could not show one point of question 4's difference from fifty drones, that is said.
  const far = JSON.parse(JSON.stringify(d));
  far.question_4.less_fifty.pooled.standard_deviation = 0.03;
  assert.deepEqual([spreadFigures(PLAN, far).scarcity.said, spreadFigures(PLAN, far).seeds_rule.n], [SCARCITY.cannot_tell, 240]);
  // A spread with anything else in it, or without a standard deviation, is none.
  for (const change of [(x) => { delete x.question_3; }, (x) => { x.question_2.pooled.standard_deviation = -1; }, (x) => { x.question_2.fleets[14].exactly_zero = 21; }, (x) => { delete x.question_1.less_fifty.fleets[12]; }]) {
    const bad = JSON.parse(JSON.stringify(d));
    change(bad);
    assert.throws(() => spreadFigures(PLAN, bad), /the spread is without question_\d's standard deviations/);
  }
});

/// The fields of a file, each once: a fleet, an arm or a question by its kind, and a list as []. The pilot's checks
/// keep their arms by name, since what may be written of the two differs.
function fields(value, at = '', out = new Set()) {
  const name = (k) => (FLEETS.includes(Number(k)) ? '<fleet>' : ARM_NAMES.includes(k) && !at.startsWith('pilot.checks') ? '<arm>' : CLAIM_KEYS.includes(k) ? '<question>' : k);
  if (Array.isArray(value)) {
    for (const x of value) fields(x, `${at}[]`, out);
    if (value.length === 0) out.add(`${at}[]`);
  } else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) fields(v, at ? `${at}.${name(k)}` : name(k), out);
  } else {
    out.add(at);
  }
  return out;
}
/// Every field the file before the run may hold, and no other: little may be written of the pilot's seeds before the
/// run, and a field added to the tool fails here until it is added to this list by someone who has asked whether the
/// addendum lets it be written.
const BEFORE_FIELDS = [
  'about.addendum', 'about.arms.<arm>', 'about.binary_sha256', 'about.commit', 'about.date',
  'about.guard.held[].arm', 'about.guard.held[].custody', 'about.guard.held[].digest', 'about.guard.held[].seed', 'about.guard.held[].step', 'about.guard.held[].watched', 'about.guard.rule',
  'about.kind', 'about.runs.count', 'about.runs.pilot', 'about.runs.reused', 'about.runs.spread', 'about.runs.total', 'about.seeds[]', 'about.what',
  'count.answers.one.answer', 'count.answers.one.asked', 'count.answers.one.beside_it_with_no_rule.without_live_order_before_the_opening.<fleet>.<arm>',
  'count.answers.one.differ', 'count.answers.one.differing[].fleet', 'count.answers.one.differing[].seed', 'count.answers.one.may_differ', 'count.answers.one.runs', 'count.answers.one.said',
  'count.answers.three.answer', 'count.answers.three.asked', 'count.answers.three.carried[].a_tick', 'count.answers.three.carried[].arm', 'count.answers.three.carried[].drone_ticks',
  'count.answers.three.carried[].fleet', 'count.answers.three.carried[].more_than_may_be_carried', 'count.answers.three.carried[].over', 'count.answers.three.carried[].seeds',
  'count.answers.three.carried[].ticks', 'count.answers.three.may_carry',
  'count.answers.two.answer', 'count.answers.two.asked', 'count.answers.two.listed_with_no_rule.drones', 'count.answers.two.listed_with_no_rule.what', 'count.answers.two.ten_s_with_a_live_order',
  'count.every_answer_is_yes',
  ...['cut', 'undisturbed'].flatMap((cell) => [
    ...(cell === 'cut' ? [
      'at_the_opening.beyond_slots_drone_ticks[]', 'at_the_opening.digest[]', 'at_the_opening.without_order[]',
      'at_the_windows_end.beyond_slots_drone_ticks[]', 'at_the_windows_end.digest[]', 'at_the_windows_end.ten_s_with_a_live_order[]',
      'from_a_search_to_a_slot_inside_the_window[][][]', 'from_a_search_to_a_slot_inside_the_window[][]',
    ] : []),
    'beyond_slots_drone_ticks[]',
    ...['came_inside_the_window', 'came_over_the_run'].flatMap((span) => CAME.map((how) => `${span}.${how}[]`)),
    'digest[]', 'handing_over[][]', 'on_a_slot[][]', 'searching[][]',
  ].map((field) => `count.fleets[].${cell}.<arm>.by_seed.${field}`).concat(
    ['after_the_window', 'inside_the_window', 'the_300_s_before_the_opening'].flatMap((span) => ['handing_over', 'on_a_slot', 'searching'].map((duty) => `count.fleets[].${cell}.<arm>.duties.${span}.${duty}`)),
    ['a_tick_inside_the_window', 'a_tick_over_the_run', ...['how_each_came_a_sample_inside_the_window', 'how_each_came_a_sample_over_the_run'].flatMap((span) => CAME.map((how) => `${span}.${how}`))].map((field) => `count.fleets[].${cell}.<arm>.on_a_vehicle_already_fully_held.${field}`),
    [`count.fleets[].${cell}.<arm>.without_live_order_before_the_opening`],
  )),
  'count.fleets[].fleet', 'count.opening_s', 'count.run_s', 'count.said', 'count.seeds[]',
  'count.spans_s.after_the_window[]', 'count.spans_s.inside_the_window[]', 'count.spans_s.the_300_s_before_the_opening[]', 'count.what', 'count.window_s[]',
  'decision.a_trial_goes_on_all_the_same', 'decision.beyond_this_study[]', 'decision.dense_seeds[]', 'decision.opening_s', 'decision.scarce_seeds[]', 'decision.seeds', 'decision.stopped_by', 'decision.the_family_may_run',
  'pilot.checks[].after_s[]', 'pilot.checks[].before_s[]',
  'pilot.checks[].central.<fleet>.difference',
  'pilot.checks[].decentralized.<fleet>.after', 'pilot.checks[].decentralized.<fleet>.before', 'pilot.checks[].decentralized.<fleet>.difference',
  'pilot.checks[].holds', 'pilot.checks[].may_differ_by', 'pilot.checks[].opening_s',
  'pilot.fleets[].by_seed.digest[]', 'pilot.fleets[].by_seed.undetected_at_1200_s[]', 'pilot.fleets[].by_seed.undetected_at_1500_s[]', 'pilot.fleets[].by_seed.watched_by_10s[][]',
  'pilot.fleets[].fleet', 'pilot.fleets[].state.from_s', 'pilot.fleets[].state.mean', 'pilot.fleets[].state.seeds_at_0_99_or_above', 'pilot.fleets[].state.seeds_under_0_75',
  'pilot.fleets[].state.seeds_with_a_vehicle_undetected_at_the_opening[]', 'pilot.fleets[].state.to_s', 'pilot.fleets[].state.watch_by_seed[]',
  'pilot.opening_s', 'pilot.run_s', 'pilot.said', 'pilot.seeds[]', 'pilot.what',
  'spread.claims.<question>.fleets.<fleet>.exactly_zero', 'spread.claims.<question>.fleets.<fleet>.standard_deviation',
  'spread.claims.<question>.less_fifty.fleets.<fleet>.exactly_zero', 'spread.claims.<question>.less_fifty.fleets.<fleet>.standard_deviation',
  'spread.claims.<question>.less_fifty.pooled.exactly_zero', 'spread.claims.<question>.less_fifty.pooled.standard_deviation',
  'spread.claims.<question>.pooled.exactly_zero', 'spread.claims.<question>.pooled.standard_deviation', 'spread.claims.<question>.size',
  'spread.claims.<question>.what_240_seeds_could_show', 'spread.claims.<question>.what_480_seeds_could_show', 'spread.claims.<question>.what_sixty_seeds_could_show_of_the_difference_from_fifty',
  'spread.scarcity.asked', 'spread.scarcity.one_point', 'spread.scarcity.said', 'spread.scarcity.what_sixty_seeds_could_show',
  'spread.seeds[]', 'spread.seeds_rule.asked', 'spread.seeds_rule.beyond_this_study[]', 'spread.seeds_rule.n', 'spread.seeds_rule.said', 'spread.seeds_rule.scarce_seeds[]', 'spread.values', 'spread.what',
];

test('the file before the run holds the fields the addendum lets be written, and no other: a field added later fails here', () => {
  // Every field of a file that every rule fired in: a run that differs at the opening, a claim beyond the study, a
  // listed drone. A trial's file holds the same fields.
  const full = madeUpBefore(PLAN, { count: { differ: (fleet, i) => fleet === 12 && i === 3 }, spread: 1 / 4 });
  assert.deepEqual([...fields(written(full))].sort(), [...new Set(BEFORE_FIELDS)].sort());
  assert.deepEqual([...fields(written(madeUpBefore(TRIAL, { count: { differ: (fleet, i) => fleet === 12 && i === 3 }, spread: 1 / 4 })))].sort(), [...new Set(BEFORE_FIELDS)].sort());
  const names = (part) => BEFORE_FIELDS.filter((f) => f.startsWith(`${part}.`));
  // Of the central arm in the pilot, the opening check's differences and nothing else.
  assert.deepEqual(BEFORE_FIELDS.filter((f) => /\.central\./.test(f)), ['pilot.checks[].central.<fleet>.difference']);
  // Of the count: duties, the truth's count of drones on a vehicle already fully held and where each came from, the
  // three answers, the listed drones, and the share of drone-time with no live order before the opening. Never a
  // custody, a watch, or the truth's count of vehicles with no drone.
  assert.deepEqual(names('count').filter((f) => /custody|watch|unattended|no_drone|vehicles_with/.test(f)), []);
  // Of the spread: a standard deviation and a count of zeros, and what follows from the standard deviation alone.
  // Never a mean, a sign, a per-seed value, a minimum, a maximum or a median.
  assert.deepEqual(names('spread').filter((f) => /mean|median|sign|min|max|lower|higher|by_seed|value\b|\[\]\[\]/.test(f)), []);
  assert.deepEqual(names('spread').filter((f) => f.endsWith('[]')), ['spread.seeds[]', 'spread.seeds_rule.beyond_this_study[]', 'spread.seeds_rule.scarce_seeds[]']);
  for (const key of CLAIM_KEYS) {
    const c = full.spread.claims[key];
    for (const x of [c.pooled, ...Object.values(c.fleets), c.less_fifty.pooled, ...Object.values(c.less_fifty.fleets)]) assert.deepEqual(Object.keys(x), ['standard_deviation', 'exactly_zero']);
  }
  // No run of the spread, and none of the pilot's central arm, is in the file: no digest of either.
  assert.deepEqual(BEFORE_FIELDS.filter((f) => f.includes('digest')).map((f) => f.split('.')[0]).filter((part) => part !== 'count'), ['about', 'pilot']);
  assert.equal(JSON.stringify(full.spread).includes('digest'), false);
  // The words of the count and of the spread say what each holds.
  assert.ok(full.count.what.includes('reads no custody and no watch, and leaves out the truth\'s count of vehicles with no drone on them'));
  said('The count reads no custody and no watch, and it leaves out the truth\'s count of vehicles with no drone on them.');
});

test('the file before the run is made whole, a step that stops the family is written as it came, and no later step is made', () => {
  const file = madeUpBefore();
  assert.deepEqual(Object.keys(file), ['about', 'pilot', 'count', 'spread', 'decision']);
  assert.deepEqual(Object.keys(file.about), ['what', 'addendum', 'kind', 'date', 'commit', 'binary_sha256', 'arms', 'seeds', 'runs', 'guard']);
  assert.deepEqual([file.about.addendum, file.about.kind, file.about.date, file.about.commit, file.about.binary_sha256, file.about.seeds], [ADDENDUM, 'the study', '2026-11-29', MADE.commit, MADE.binary, [4001, 4020]]);
  assert.deepEqual(file.about.arms, { decentralized: '(the scenario as written)', central: '--allocation central', each_for_itself: '--allocation central --fallback solo', controller_alone: '--allocation central --fallback none' });
  // 160 runs of the pilot, 1,440 of the count (480 runs, their exports, and the cut cells' 480 partial runs), 640 of the spread.
  assert.deepEqual(file.about.runs, { pilot: 160, count: 1440, spread: 640, total: 2240, reused: 0 });
  assert.equal(file.about.guard.held.length, 32);
  assert.deepEqual(file.about.guard.held[0], { step: 0, arm: 'decentralized', seed: 12, ...held(COMMITTED, { step: 0, arm: 'decentralized', seed: 12 }), digest: sha('guard guard undefined no-cut decentralized 12') });
  assert.ok(!file.about.what.startsWith('A TRIAL'));
  assert.deepEqual(file.decision, { the_family_may_run: true, stopped_by: null, a_trial_goes_on_all_the_same: false, opening_s: 1200, seeds: 240, scarce_seeds: [5001, 5240], dense_seeds: [5001, 5060], beyond_this_study: [] });
  // The count and the spread are made on the opening the pilot leaves.
  const moved = madeUpBefore(PLAN, { pilot: { steps: [{ fleet: 12, from_bin: 120, by: 1 / 32 }], central: { 1200: { 16: 0, 14: 0, 12: 0, 50: 0 }, 1500: { 16: 0, 14: 0, 12: 0, 50: 0 } } } });
  assert.deepEqual([moved.pilot.opening_s, moved.count.opening_s, moved.count.run_s, moved.decision.opening_s, moved.decision.the_family_may_run], [1500, 1500, 2700, 1500, true]);
  // The spread's rule gives the seeds.
  const wider = madeUpBefore(PLAN, { spread: 1 / 4 });
  assert.deepEqual([wider.decision.seeds, wider.decision.scarce_seeds, wider.decision.beyond_this_study, wider.decision.the_family_may_run], [480, [5001, 5480], CLAIM_KEYS, true]);
  said('A step that stops the family is written to the file as it came and committed, and no later step is made.');
  // The pilot leaves no opening: the count and the spread are not made, and the family may not run.
  const both = { steps: [{ fleet: 12, from_bin: 120, by: 1 / 32 }, { fleet: 12, from_bin: 150, by: 1 / 32 }], central: { 1200: { 16: 0, 14: 0, 12: 0, 50: 0 }, 1500: { 16: 0, 14: 0, 12: 0, 50: 0 } } };
  const stopped = madeUpBefore(PLAN, { pilot: both });
  assert.deepEqual([stopped.count, stopped.spread, stopped.about.runs], [null, null, { pilot: 160, count: 0, spread: 0, total: 160, reused: 0 }]);
  assert.deepEqual(stopped.decision, { the_family_may_run: false, stopped_by: 'the pilot', a_trial_goes_on_all_the_same: false, opening_s: null, seeds: null, scarce_seeds: null, dense_seeds: [5001, 5060], beyond_this_study: null });
  // An answer of the count is no: the spread is not made.
  const no = madeUpBefore(PLAN, { count: { live: (fleet, arm, i) => (arm === 'central' && i === 0 ? 2 : 0) }, steps: 2 });
  assert.deepEqual([no.count.every_answer_is_yes, no.spread, no.about.runs.total, no.decision.the_family_may_run, no.decision.stopped_by, no.decision.opening_s, no.decision.seeds], [false, null, 1600, false, 'the count', 1200, null]);
  // A later step made all the same, or one left out that should be there, is no file of the study.
  const p = madeUpPilot(PLAN, both);
  const spread = spreadDeviations(spreadValues(PLAN, madeUpSpread(PLAN)));
  assert.throws(() => beforeFigures({ plan: PLAN, pilot: p, count: madeUpCount(PLAN, 1200), spread: null, made: MADE }), /the pilot leaves no opening, and no later step is made/);
  assert.throws(() => beforeFigures({ plan: PLAN, pilot: madeUpPilot(PLAN), count: null, spread: null, made: MADE }), /the pilot leaves an opening, and the count is not made/);
  assert.throws(() => beforeFigures({ plan: PLAN, pilot: madeUpPilot(PLAN), count: madeUpCount(PLAN, 1200, { live: () => 1 }), spread, made: MADE }), /an answer of the count is no, and no later step is made/);
  assert.throws(() => beforeFigures({ plan: PLAN, pilot: madeUpPilot(PLAN), count: madeUpCount(PLAN, 1200), spread: null, made: MADE }), /the count lets the family run, and the spread is not made/);
  // A trial makes every step whatever would stop the study, on the first opening where the pilot leaves none, and
  // says what would have stopped it.
  const trial = madeUpBefore(TRIAL, { pilot: both, count: { live: () => 1 } });
  assert.ok(trial.about.what.startsWith('A TRIAL of the tool on seeds 1 to 4') && trial.about.kind === 'a trial');
  assert.deepEqual([trial.pilot.opening_s, trial.count.opening_s, trial.count.every_answer_is_yes, trial.spread.values, trial.about.runs], [null, 1200, false, 4, { pilot: 32, count: 288, spread: 128, total: 448, reused: 0 }]);
  assert.deepEqual(trial.decision, { the_family_may_run: false, stopped_by: 'the pilot', a_trial_goes_on_all_the_same: true, opening_s: 1200, seeds: trial.spread.seeds_rule.n, scarce_seeds: trial.spread.seeds_rule.scarce_seeds, dense_seeds: [1, 2], beyond_this_study: trial.spread.seeds_rule.beyond_this_study });
  assert.equal(madeUpBefore(TRIAL, { count: { live: () => 1 } }).decision.stopped_by, 'the count');
  assert.throws(() => beforeFigures({ plan: TRIAL, pilot: madeUpPilot(TRIAL), count: madeUpCount(TRIAL, 1200), spread: null, made: MADE }), /the spread is not made/);
});

test('what the run takes from the file before it: the opening and the number of seeds, and only where the family may run', () => {
  assert.deepEqual(decisionOf(written(madeUpBefore()), PLAN), { opening_s: 1200, n: 240 });
  assert.deepEqual(decisionOf(written(madeUpBefore(PLAN, { spread: 1 / 16 })), PLAN), { opening_s: 1200, n: 480 });
  const stoppedByTheCount = written(madeUpBefore(PLAN, { count: { live: () => 1 }, steps: 2 }));
  assert.throws(() => decisionOf(stoppedByTheCount, PLAN), /does not say the family may run: it was stopped by the count/);
  const both = { steps: [{ fleet: 12, from_bin: 120, by: 1 / 32 }, { fleet: 12, from_bin: 150, by: 1 / 32 }], central: { 1200: { 16: 0, 14: 0, 12: 0, 50: 0 }, 1500: { 16: 0, 14: 0, 12: 0, 50: 0 } } };
  assert.throws(() => decisionOf(written(madeUpBefore(PLAN, { pilot: both })), PLAN), /does not say the family may run: it was stopped by the pilot/);
  // A trial's file is no study's, and the study's none a trial's.
  assert.throws(() => decisionOf(written(madeUpBefore(TRIAL)), PLAN), /is a trial's, and this is the study's/);
  assert.throws(() => decisionOf(written(madeUpBefore()), TRIAL), /is the study's, and this is a trial's/);
  // A trial goes on all the same, on what its file gives.
  assert.deepEqual(decisionOf(written(madeUpBefore(TRIAL, { pilot: both, count: { live: () => 1 }, spread: 1 / 4 })), TRIAL), { opening_s: 1200, n: 480 });
  for (const change of [(f) => { f.decision.the_family_may_run = 'yes'; }, (f) => { f.decision.opening_s = 1300; }, (f) => { f.decision.seeds = 300; }, (f) => { delete f.decision; }]) {
    const file = written(madeUpBefore());
    change(file);
    assert.throws(() => decisionOf(file, PLAN), /does not say the family may run|gives no opening and no number of seeds/);
  }
});

test('a file before the run checks itself, and a changed value, a changed verdict, a removed seed and an added field are each found', () => {
  assert.deepEqual(beforeWrong(written(madeUpBefore())), []);
  for (const knobs of [{ spread: 1 / 4 }, { count: { live: () => 1 }, steps: 2 }, { pilot: { steps: [{ fleet: 12, from_bin: 120, by: 1 / 32 }], central: { 1200: { 16: 0, 14: 0, 12: 0, 50: 0 }, 1500: { 16: 0, 14: 0, 12: 0, 50: 0 } } } }]) assert.deepEqual(beforeWrong(written(madeUpBefore(PLAN, knobs))), []);
  // A trial's file is sound as a trial's, and is not the study's.
  assert.deepEqual(beforeWrong(written(madeUpBefore(TRIAL)), false), []);
  assert.deepEqual(beforeWrong(written(madeUpBefore(TRIAL))), ['about.kind: a trial\'s, and not the study\'s']);
  assert.deepEqual(beforeWrong({}), ['about.kind: neither the study\'s nor a trial\'s']);
  // Written as the tool writes it, a number reads back bit for bit.
  const text = compactJson(madeUpBefore());
  assert.equal(compactJson(JSON.parse(text)), text);
  // An interrupted call's file says how many runs it took from the record, and differs in nothing else.
  const resumed = madeUpBefore(PLAN, { made: { ...MADE, reused: 100 } });
  assert.deepEqual(beforeWrong(written(resumed)), []);
  assert.equal(compactJson(withoutReuse(resumed)), text);

  // A changed value. In the pilot: a seed's watch at one 10 s, inside both spans' reach.
  const value = beforeTampered((f) => { f.pilot.fleets[2].by_seed.watched_by_10s[3][100] -= 0.5; });
  assert.ok(value.includes(`pilot.checks[0].decentralized.12.before${WHY}`) && value.includes(`pilot.checks[0].decentralized.12.difference${WHY}`), value.join('\n'));
  assert.ok(value.every((where) => where.startsWith('pilot.')));
  // A drop that would fail the check is found as the check's own verdict, and as every step after it.
  const failing = beforeTampered((f) => { for (const series of f.pilot.fleets[0].by_seed.watched_by_10s) for (let b = 120; b < 270; b += 1) series[b] -= 0.25; });
  assert.equal(failing.length, 1);
  assert.match(failing[0], /without the central arm's difference at 16 drones, for an opening of 1500 s/);
  // The central arm's difference is all the file holds of it: changed, the check and the opening are found.
  assert.deepEqual(beforeTampered((f) => { f.pilot.checks[0].central[14].difference = 0.019; }), []);
  assert.match(beforeTampered((f) => { f.pilot.checks[0].central[14].difference = 0.021; })[0], /without the central arm's difference/);
  assert.deepEqual(beforeTampered((f) => { f.pilot.fleets[1].by_seed.undetected_at_1200_s[7] = 3; }), [`pilot.fleets[1].state.seeds_with_a_vehicle_undetected_at_the_opening${WHY}`]);
  // In the count: a total, a duty, a digest at the opening.
  const total = beforeTampered((f) => { f.count.fleets[0].undisturbed.central.by_seed.beyond_slots_drone_ticks[4] += 1; });
  assert.deepEqual(total, [`count.answers.three.carried[1].a_tick${WHY}`, `count.answers.three.carried[1].drone_ticks${WHY}`, `count.fleets[0].undisturbed.central.on_a_vehicle_already_fully_held.a_tick_over_the_run${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.count.fleets[1].cut.each_for_itself.by_seed.searching[0][150] += 1; f.count.fleets[1].cut.each_for_itself.by_seed.on_a_slot[0][150] -= 1; }), [
    `count.fleets[1].cut.each_for_itself.duties.inside_the_window.on_a_slot${WHY}`, `count.fleets[1].cut.each_for_itself.duties.inside_the_window.searching${WHY}`,
  ]);
  const digest = beforeTampered((f) => { f.count.fleets[2].cut.central.by_seed.at_the_opening.digest[9] = sha('another'); });
  assert.ok(digest.includes(`count.answers.one.differ${WHY}`) && digest.includes(`count.answers.one.differing${WHY}`), digest.join('\n'));
  // In the spread: a standard deviation, and what follows from it.
  assert.deepEqual(beforeTampered((f) => { f.spread.claims.question_3.pooled.standard_deviation *= 1.5; }), [`spread.claims.question_3.what_240_seeds_could_show${WHY}`, `spread.claims.question_3.what_480_seeds_could_show${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.spread.claims.question_3.pooled.exactly_zero = 0; }), []);

  // A changed verdict: a check, the opening, an answer, the number of seeds, the decision.
  assert.deepEqual(beforeTampered((f) => { f.pilot.checks[0].holds = false; }), [`pilot.checks[0].holds${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.pilot.opening_s = 1500; }), [`pilot.opening_s${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.pilot.said = OPENING_WORDS.second; }), [`pilot.said${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.count.answers.two.answer = 'no'; }), [`count.answers.two.answer${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.count.answers.one.answer = 'yes'; f.count.answers.one.said = null; f.count.every_answer_is_yes = true; f.count.said = null; }, { count: { differ: (fleet, i) => fleet === 14 && i < 4 }, steps: 2 }).slice(0, 2), [`count.answers.one.answer${WHY}`, `count.answers.one.said${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.count.answers.three.carried[4].more_than_may_be_carried = true; }), [`count.answers.three.carried[4].more_than_may_be_carried${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.spread.seeds_rule.n = 480; }), [`decision.seeds${WHY}`.replace('decision.seeds', 'spread.seeds_rule.n')]);
  assert.deepEqual(beforeTampered((f) => { f.spread.seeds_rule.beyond_this_study = ['question_4']; }), [`spread.seeds_rule.beyond_this_study${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.decision.the_family_may_run = false; }), [`decision.the_family_may_run${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.decision.seeds = 480; f.decision.scarce_seeds = [5001, 5480]; }), [`decision.scarce_seeds[1]${WHY}`, `decision.seeds${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.decision.opening_s = 1500; }), [`decision.opening_s${WHY}`]);
  // A file that says the family may run where an answer is no, or holds a spread that should not have been made.
  assert.deepEqual(beforeTampered((f) => { f.decision.the_family_may_run = true; f.decision.stopped_by = null; }, { count: { live: () => 1 }, steps: 2 }), [`decision.stopped_by${WHY}`, `decision.the_family_may_run${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.spread = written(madeUpBefore()).spread; }, { count: { live: () => 1 }, steps: 2 }), ['an answer of the count is no, and no later step is made']);

  // A removed seed: every list is as long as its seeds.
  assert.deepEqual(beforeTampered((f) => { f.pilot.fleets[3].by_seed.digest.pop(); }), ['pilot.fleets[3].by_seed.digest: not 20 runs\' digest, a seed each']);
  assert.deepEqual(beforeTampered((f) => { f.pilot.fleets[0].by_seed.watched_by_10s.pop(); }), ['pilot.fleets[0].by_seed.watched_by_10s: not 20 runs\' watched_by_10s, a seed each']);
  assert.deepEqual(beforeTampered((f) => { f.count.fleets[0].cut.central.by_seed.searching.shift(); }), ['count.fleets[0].cut.central.by_seed.searching: not 20 runs\' searching, a seed each']);
  assert.deepEqual(beforeTampered((f) => { f.count.fleets[1].cut.decentralized.by_seed.at_the_windows_end.digest.pop(); }), ['count.fleets[1].cut.decentralized.by_seed.at_the_windows_end.digest: not 20 runs\' digest, a seed each']);
  assert.deepEqual(beforeTampered((f) => { f.count.fleets.pop(); }), ['count.fleets: not the three scarce fleets']);
  assert.deepEqual(beforeTampered((f) => { f.pilot.fleets.reverse(); }), ['pilot.fleets[0]: not 16 drones']);
  assert.deepEqual(beforeTampered((f) => { f.about.seeds = [4001, 4019]; }), [`about.seeds[1]${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.pilot.fleets[0].by_seed.watched_by_10s[2].pop(); })[0], 'pilot, 16 drones, seed 4003: no watched_by_10s that can be taken');
  // What is no share, no count or no digest is no run.
  assert.deepEqual(beforeTampered((f) => { f.count.fleets[0].cut.central.by_seed.at_the_opening.without_order[3] = 1.5; }), ['count.fleets[0].cut.central.by_seed.at_at_the_opening, seed 4004: no without_order that can be taken'.replace('at_at_', 'at_')]);
  assert.deepEqual(beforeTampered((f) => { f.count.fleets[0].undisturbed.central.by_seed.searching[3][7] = 17; }), ['count.fleets[0].undisturbed.central.by_seed, seed 4004: no searching that can be taken']);

  // An added field: anywhere, and wherever the addendum lets nothing more be written.
  assert.deepEqual(beforeTampered((f) => { f.pilot.checks[0].central[12].before = 0.9; }), [`pilot.checks[0].central.12${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.spread.claims.question_1.pooled.mean = 0.001; }), [`spread.claims.question_1.pooled${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.spread.claims.question_1.values = [0.1, 0.2]; }), [`spread.claims.question_1${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.count.fleets[0].cut.central.by_seed.custody = Array(20).fill(0.5); }), [`count.fleets[0].cut.central.by_seed${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.count.fleets[0].cut.central.by_seed.at_the_opening.unattended_vehicle_ticks = Array(20).fill(5); }), [`count.fleets[0].cut.central.by_seed.at_the_opening${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.count.fleets[0].undisturbed.central.by_seed.from_a_search_to_a_slot_inside_the_window = Array(20).fill([]); }), [`count.fleets[0].undisturbed.central.by_seed${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.central_runs = []; }), [`the file${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.pilot.checks.push(f.pilot.checks[0]); }), [`pilot.checks${WHY}`]);
  // The second check's differences, written where the first check holds, are more than may be written of the central arm.
  assert.deepEqual(beforeTampered((f) => { f.pilot.checks.push({ ...f.pilot.checks[0], opening_s: 1500 }); }), ['the second check of the opening is made only when the first fails: of the central arm nothing else is written']);

  // What no file can make again is checked for its form, and the guard's values are held to the committed study.
  assert.deepEqual(beforeTampered((f) => { f.about.commit = 'HEAD'; }), ['about.commit: not a commit']);
  assert.deepEqual(beforeTampered((f) => { f.about.binary_sha256 = 'd'.repeat(63); }), ['about.binary_sha256: not a binary\'s SHA-256']);
  assert.deepEqual(beforeTampered((f) => { f.about.date = 'today'; }), ['about.date: not a date']);
  assert.deepEqual(beforeTampered((f) => { f.about.runs.reused = 2241; }), ['about.runs.reused: not a count of the runs']);
  assert.deepEqual(beforeTampered((f) => { f.about.runs.reused = 2240; }), []);
  assert.deepEqual(beforeTampered((f) => { f.about.runs.spread = 0; }), [`about.runs.spread${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.about.what += ' And more.'; }), [`about.what${WHY}`]);
  assert.deepEqual(beforeTampered((f) => { f.about.arms.central = '--allocation central --fallback none'; }), [`about.arms.central${WHY}`]);
  const GUARDED = 'about.guard.held: not the guard\'s runs with the values the committed study holds';
  assert.deepEqual(beforeTampered((f) => { f.about.guard.held[3].custody += 1e-9; }), [GUARDED]);
  assert.deepEqual(beforeTampered((f) => { f.about.guard.held.pop(); }), [GUARDED]);
  assert.deepEqual(beforeTampered((f) => { f.about.guard.held[12].seed = 34; }), [GUARDED]);
  assert.deepEqual(beforeTampered((f) => { f.about.guard.held[31].digest = 'none'; }), [GUARDED]);
  assert.deepEqual(beforeTampered((f) => { delete f.about.guard; }), ['about.guard.held: not a list']);
});

test('before the run, which rule fired is printed from the file, and no figure of a seed', () => {
  const lines = beforeRuleLines(written(madeUpBefore(PLAN, { count: { differ: (fleet, i) => fleet === 12 && i < 2 }, spread: 1 / 4 })));
  assert.deepEqual(lines, [
    'Before the run, seeds 4001–4020: 2240 runs.',
    'The pilot: the opening is 1,200 s.',
    'The count: 1, yes (2 of 60 runs differ at the opening, and 3 may); 2, yes; 3, yes.',
    `The spread: the scarce fleets run on 480 seeds, seeds 5001–5480; ${CLAIM_KEYS.join(', ')}: beyond this study at that size.`,
    'The family may run: the cut opens at 1200 s.',
  ]);
  // No line holds a share, a mean or a difference: the only numbers are counts, seeds and seconds.
  for (const line of lines) assert.equal(/\d\.\d/.test(line), false, line);
  const stopped = beforeRuleLines(written(madeUpBefore(PLAN, { count: { live: () => 1 }, steps: 2 })));
  assert.deepEqual(stopped.slice(2), ['The count: 1, yes (0 of 60 runs differ at the opening, and 3 may); 2, no; 3, yes.', 'The spread: not made.', 'The family is not run: it was stopped by the count, and a third addendum says why.']);
  const trial = beforeRuleLines(written(madeUpBefore(TRIAL, { count: { live: () => 1 } })));
  assert.ok(trial[0].startsWith('A TRIAL, and nothing of the study. Before the run, seeds 1–4: 448 runs.'));
  assert.equal(trial.at(-1), 'The family is not run: it was stopped by the count, and a third addendum says why. A trial goes on all the same.');
  for (const line of trial) assert.equal(/\d\.\d/.test(line), false, line);
  // What the seeds could show, which the file holds, is the study's call's to print once the file is written.
  const figures = beforeFigureLines(written(madeUpBefore()));
  assert.equal(figures.length, 4);
  assert.match(figures[0], /^ {2}Question 1: its size 0\.005; 240 seeds could show 0\.\d{5}, 480 0\.\d{5}; sixty could show 0\.\d{5} of its difference from fifty drones \(the standard deviation of 20 values, 10 of them zero\)$/);
  assert.deepEqual(beforeFigureLines(written(madeUpBefore(PLAN, { count: { live: () => 1 }, steps: 2 }))), []);
});
