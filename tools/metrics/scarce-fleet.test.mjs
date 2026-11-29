// Tests for the scarce-fleet study's pure parts (tools/metrics/scarce-fleet-lib.mjs), on Node's built-in runner:
//   node --test tools/metrics/scarce-fleet.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { paired } from './arms-lib.mjs';
import {
  CELL_FIELDS, CODE, COUNTS, CUTS_S, DIR, EVERY_S, EVERY_TICKS, FLEETS, PILOT, QUESTIONS, READ_ON, SCENARIO, STATION, VEHICLES,
  behaviourCell, behaviourFigures, behaviourMismatches, behaviourReading, behaviourSpans, cellFigures, cellMoves, cellName,
  cellScenario, cells, chartFiles, checkedCell, claimRestsOn, derivedMismatches, dutyCount, exportCounts, fieldsMoved, notThisCodes,
  pilotCells, pilotChart, pilotFigures, pilotMismatches, pilotReading, pilotRun, questionReading, sampleCells,
  sampleMismatches, settle, studyFigures, studyTimeline, timeline,
} from './scarce-fleet-lib.mjs';
import { ARMS, ARM_NAMES, CONTRASTS, DETECTABLE_SE, MEASURES, SEEDS, compactJson, differences, runFigures } from './why-decentralized-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-12, `${x} against ${y}`);
const flat = (x, n) => Array.from({ length: n }, () => x);
const count = (text, re) => (text.match(re) ?? []).length;
/// A timeline no pilot set: the cut opens at 900 s of a run of 2,100.
const T = { opening_s: 900, run_s: 2100 };

test('the family, the questions and the pilot\'s rule are the note\'s, and the arms are v0.3\'s', () => {
  assert.deepEqual([SCENARIO, FLEETS, CUTS_S, VEHICLES, STATION, SEEDS], ['scenarios/cut-off.json', [50, 24, 16, 12], [0, 240, 600], 12, 0, 60]);
  // Twelve cells, a fleet at a time, its undisturbed cell first; every cut opens at the timeline's opening.
  assert.deepEqual(cells(T).map((c) => [c.fleet, c.cut_s, c.window, c.run_s]), FLEETS.flatMap((fleet) => [
    [fleet, 0, null, 2100], [fleet, 240, [900, 1140], 2100], [fleet, 600, [900, 1500], 2100],
  ]));
  // A question a contrast, v0.3's three in v0.3's order, each with the measure and the cells its claim rests on.
  assert.deepEqual(QUESTIONS.map((q) => q.contrast), Object.keys(CONTRASTS).slice(0, 3));
  assert.deepEqual(QUESTIONS.map((q) => [q.measure, q.fleets, q.cuts_s]), [
    ['over_the_run', [50, 24, 16, 12], [0, 240, 600]],
    ['watched_inside_the_window', [24, 16, 12], [240, 600]],
    ['watched_inside_the_window', [24, 16, 12], [240, 600]],
  ]);
  for (const q of QUESTIONS) assert.ok(MEASURES.some(([key]) => key === q.measure), q.measure);
  assert.deepEqual(PILOT, { seeds: [101, 110], run_s: 3600, bin_s: 10, within: 0.02, last_s: 600, multiple_s: 300, latest_opening_s: 2400, beyond_the_opening_s: 1200 });
  // A run goes on for the longest window and 600 s after it; the latest opening leaves the pilot that long to run.
  assert.equal(PILOT.beyond_the_opening_s, Math.max(...CUTS_S) + 600);
  assert.equal(PILOT.latest_opening_s + PILOT.beyond_the_opening_s, PILOT.run_s);
  // The pilot's seeds are not the study's.
  assert.ok(PILOT.seeds[0] > SEEDS);
  assert.deepEqual(pilotCells(), FLEETS.map((fleet) => ({ fleet, run_s: 3600, window: null })));
  assert.deepEqual(ARM_NAMES, ['decentralized', 'central', 'each_for_itself', 'controller_alone']);
  // The sampled check and the count of behaviour: the smallest fleet, with no cut and with the longest.
  assert.deepEqual(sampleCells(T).map((c) => [c.fleet, c.cut_s]), [[12, 0], [12, 600]]);
  assert.deepEqual(behaviourCell(T), { fleet: 12, cut_s: 600, run_s: 2100, window: [900, 1500] });
});

test('a cell\'s scenario is the committed Cut Off with the fleet\'s count, the run\'s length and the cut changed, and nothing else', () => {
  const cut = read(SCENARIO);
  assert.deepEqual(CELL_FIELDS, ['duration_s', 'fleet.count', 'link_cuts']);
  for (const cell of [...cells(T), ...pilotCells()]) {
    const s = cellScenario(cut, cell);
    // The three fields hold the cell's values: one cut of the station alone, or no cut at all.
    assert.equal(s.fleet.count, cell.fleet);
    assert.equal(s.duration_s, cell.run_s);
    assert.deepEqual(s.link_cuts, cell.window ? [{ nodes: [0], from_s: cell.window[0], to_s: cell.window[1] }] : []);
    // Put back, they give the committed scenario, value for value: nothing else moved.
    assert.deepEqual({ ...s, fleet: { ...s.fleet, count: 50 }, duration_s: 720, link_cuts: cut.link_cuts }, cut);
    // The check names the fields: the fleet's count wherever it is not the committed 50.
    const moves = cell.fleet === 50 ? ['duration_s', 'link_cuts'] : ['duration_s', 'fleet.count', 'link_cuts'];
    assert.deepEqual(fieldsMoved(cut, s), moves, cellName(cell));
    assert.deepEqual(cellMoves(cut, cell), moves);
    assert.equal(checkedCell(cut, s, cell), s);
  }
  // Under the fields, the paths: a cut's nodes and its two ends, or with no cut the whole list.
  assert.deepEqual(differences(cut, cellScenario(cut, { fleet: 12, run_s: 2100, window: [900, 1500] })), ['duration_s', 'fleet.count', 'link_cuts[0].from_s', 'link_cuts[0].nodes', 'link_cuts[0].to_s']);
  assert.deepEqual(differences(cut, cellScenario(cut, { fleet: 50, run_s: 2100, window: null })), ['duration_s', 'link_cuts']);
  // A run of the committed length moves no length; the cut is always another than the committed one, of 15 drones.
  assert.deepEqual(cellMoves(cut, { fleet: 50, run_s: 720, window: [300, 540] }), ['link_cuts']);
  assert.deepEqual(fieldsMoved(cut, cellScenario(cut, { fleet: 50, run_s: 720, window: [300, 540] })), ['link_cuts']);
  // The paths are relative to the file: written elsewhere they are re-based, and the check takes the prefix off again.
  const cell = { fleet: 16, cut_s: 240, run_s: 2100, window: [900, 1140] };
  const moved = cellScenario(cut, cell, '../../scenarios/');
  assert.deepEqual([moved.terrain, moved.roads], [`../../scenarios/${cut.terrain}`, `../../scenarios/${cut.roads}`]);
  assert.equal(checkedCell(cut, moved, cell, '../../scenarios/'), moved);
  assert.throws(() => checkedCell(cut, moved, cell), /16 drones, a cut of 240 s: its scenario moves duration_s, fleet\.count, link_cuts, roads, terrain, where the cell moves duration_s, fleet\.count, link_cuts/);
  assert.deepEqual(cut, read(SCENARIO));
});

test('a cell is refused off the family\'s table, with a cut that is no window of the run, and on a scenario that is not the note\'s', () => {
  const cut = read(SCENARIO);
  const cell = (change) => ({ fleet: 12, run_s: 2100, window: [900, 1500], ...change });
  assert.throws(() => cellScenario(cut, cell({ fleet: 20 })), /no fleet of 20 drones/);
  assert.throws(() => cellScenario(cut, cell({ fleet: 8 })), /no fleet of 8 drones/);
  assert.throws(() => cellScenario(cut, cell({ run_s: 0 })), /a run of 0 s/);
  assert.throws(() => cellScenario(cut, cell({ run_s: 2100.5 })), /a run of 2100\.5 s/);
  for (const window of [[900, 900], [1500, 900], [0, 600], [900, 2110], [900.5, 1500], [900], [900, 1500, 1800]]) {
    assert.throws(() => cellScenario(cut, cell({ window })), /a cut over .* s of a run of 2100 s/, `${window}`);
  }
  // A cut may end with the run.
  assert.deepEqual(cellScenario(cut, cell({ window: [900, 2100] })).link_cuts[0], { nodes: [0], from_s: 900, to_s: 2100 });
  for (const other of [
    { ...cut, fleet: { ...cut.fleet, count: 40 } },
    { ...cut, fleet: [cut.fleet] },
    { ...cut, vehicles: { count: 10 } },
    { ...cut, channel: undefined },
    { ...cut, link_cuts: [] },
    { ...cut, link_cuts: [...cut.link_cuts, ...cut.link_cuts] },
    { ...cut, link_cuts: undefined },
  ]) {
    assert.throws(() => cellScenario(other, cell({})), /is not the note's: 50 drones to 12 vehicles on the radio, with one cut/);
  }
});

test('the check refuses a scenario that moves anything but the cell\'s three fields, or moves one of them to another value', () => {
  const cut = read(SCENARIO);
  const cell = { fleet: 12, cut_s: 600, run_s: 2100, window: [900, 1500] };
  const made = (change) => {
    const s = cellScenario(cut, cell);
    change(s);
    return s;
  };
  const at = /scarce-fleet: 12 drones, a cut of 600 s: its scenario moves /;
  // Another field, named by its own path beside the three.
  for (const [change, path] of [
    [(s) => { s.vehicles.count = 6; }, 'vehicles.count'],
    [(s) => { s.mast.height_m = 30; }, 'mast.height_m'],
    [(s) => { s.fleet.launch_radius = 3000; }, 'fleet.launch_radius'],
    [(s) => { s.fleet.policy = 'patrol'; }, 'fleet.policy'],
    [(s) => { s.areas[4].priority = 1; }, 'areas[4].priority'],
    [(s) => { s.ground_station.e += 1; }, 'ground_station.e'],
    [(s) => { s.channel = 'ideal'; }, 'channel'],
    [(s) => { s.terrain = 'tiles/other/tile.json'; }, 'terrain'],
    [(s) => { s.name = 'Scarce'; }, 'name'],
  ]) {
    const moved = fieldsMoved(cut, made(change));
    assert.deepEqual(moved, ['duration_s', 'fleet.count', 'link_cuts', path].sort(), path);
    assert.throws(() => checkedCell(cut, made(change), cell), at, path);
  }
  // A field added, or one taken away: the shapes differ, and the whole of what holds it is named.
  assert.deepEqual(fieldsMoved(cut, made((s) => { s.custody = { allocation: 'central' }; })), ['']);
  assert.throws(() => checkedCell(cut, made((s) => { s.custody = { allocation: 'central' }; }), cell), at);
  assert.throws(() => checkedCell(cut, made((s) => { delete s.mast; }), cell), at);
  assert.deepEqual(fieldsMoved(cut, made((s) => { s.fleet.groups = 2; })), ['duration_s', 'fleet', 'link_cuts']);
  // A field that should have moved and has not.
  assert.throws(() => checkedCell(cut, made((s) => { s.duration_s = 720; }), cell), /its scenario moves fleet\.count, link_cuts, where the cell moves duration_s, fleet\.count, link_cuts/);
  assert.throws(() => checkedCell(cut, made((s) => { s.fleet.count = 50; }), cell), /its scenario moves duration_s, link_cuts, where/);
  assert.throws(() => checkedCell(cut, cut, cell), /its scenario moves nothing, where/);
  // The right fields, at another value than the cell's.
  const not = /its scenario does not hold the cell's fleet, length and cut/;
  assert.throws(() => checkedCell(cut, made((s) => { s.fleet.count = 16; }), cell), not);
  assert.throws(() => checkedCell(cut, made((s) => { s.duration_s = 2400; }), cell), not);
  assert.throws(() => checkedCell(cut, made((s) => { s.link_cuts[0].to_s = 1140; }), cell), not);
  assert.throws(() => checkedCell(cut, made((s) => { s.link_cuts[0].from_s = 300; }), cell), not);
  assert.throws(() => checkedCell(cut, made((s) => { s.link_cuts[0].nodes = [0, 1]; }), cell), not);
  assert.throws(() => checkedCell(cut, made((s) => { s.link_cuts[0].nodes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]; }), cell), not);
  assert.throws(() => checkedCell(cut, made((s) => { s.link_cuts.push({ nodes: [1], from_s: 0, to_s: 10 }); }), cell), not);
  assert.throws(() => checkedCell(cut, made((s) => { s.link_cuts = []; }), cell), not);
  assert.throws(() => checkedCell(cut, cellScenario(cut, { ...cell, window: null }), cell), not);
});

/// The pilot's bins: 360 of 10 s.
const BINS = PILOT.run_s / PILOT.bin_s;
/// A series of the pilot's length from (first bin, value) steps: each value holds from its bin to the next step's.
const steps = (...at) => Array.from({ length: BINS }, (_, b) => at.filter(([from]) => from <= b).pop()[1]);

test('a settle time is the start of the first 10 s from which the watch stays within 0.02 of its mean over the last 600 s', () => {
  // Calm from 100 s: a level of 0.875 from bin 10. (The fixtures' values are ones a float holds exactly.)
  assert.deepEqual(settle(steps([0, 0.5], [10, 0.875])), { level: 0.875, settle_s: 100 });
  // Calm from the start.
  assert.deepEqual(settle(flat(0.75, BINS)), { level: 0.75, settle_s: 0 });
  // It settles late: a climb by steps until 2,450 s, still 0.031 under its level in the bin before.
  const late = steps([0, 0.25], [120, 0.5], [200, 0.71875], [245, 0.75]);
  assert.deepEqual(settle(late), { level: 0.75, settle_s: 2450 });
  // A climb that ends inside the last 600 s never settles: the level is the mean of a tail that holds both of its
  // sides, 0.0625 under where the climb ends.
  const tail = steps([0, 0.5], [310, 0.875]);
  near(settle(tail).level, (10 * 0.5 + 50 * 0.875) / 60);
  assert.equal(settle(tail).settle_s, null);
  // A dip of one bin inside the last 600 s moves the level little, and the watch settles after it.
  const lateDip = steps([0, 0.75], [320, 0.5], [321, 0.75]);
  near(settle(lateDip).level, (59 * 0.75 + 0.5) / 60);
  assert.equal(settle(lateDip).settle_s, 3210);
  // It seems to settle and then dips: within from 300 s, 0.0625 under for two bins at 1,500 s, and within again.
  const dips = steps([0, 0.375], [30, 0.75], [150, 0.6875], [152, 0.75]);
  assert.deepEqual(settle(dips), { level: 0.75, settle_s: 1520 });
  // One bin out is enough, above as below.
  assert.equal(settle(steps([0, 0.75], [200, 0.78125], [201, 0.75])).settle_s, 2010);
  assert.equal(settle(steps([0, 0.75], [200, 0.71875], [201, 0.75])).settle_s, 2010);
  // A departure of 0.0156 is within.
  assert.equal(settle(steps([0, 0.75], [200, 0.765625], [201, 0.75], [250, 0.734375], [251, 0.75])).settle_s, 0);
  // It never settles: the last bin is itself not within.
  const drops = steps([0, 0.75], [359, 0.5]);
  near(settle(drops).level, (59 * 0.75 + 0.5) / 60);
  assert.equal(settle(drops).settle_s, null);
  // Nor does a watch that swings 0.031 either side of its level to the end.
  const swings = Array.from({ length: BINS }, (_, b) => 0.75 + (b % 2 === 0 ? 0.03125 : -0.03125));
  assert.deepEqual(settle(swings), { level: 0.75, settle_s: null });
  // A swing that ends 100 s before the end settles there.
  assert.deepEqual(settle(swings.map((w, b) => (b >= 350 ? 0.75 : w))), { level: 0.75, settle_s: 3500 });
});

test('"within" leaves out the edge, and the rule is the pilot\'s unless another is given', () => {
  // In numbers a float holds exactly: a level of 1 over the last 30 s, and a bin 0.25 under it, with 0.25 allowed.
  const rule = { bin_s: 10, within: 0.25, last_s: 30 };
  assert.deepEqual(settle([0, 0.75, 1, 1, 1], rule), { level: 1, settle_s: 20 });
  assert.deepEqual(settle([0, 0.75, 1, 1, 1], { ...rule, within: 0.2501 }), { level: 1, settle_s: 10 });
  assert.deepEqual(settle([0, 1.25, 1, 1, 1], rule), { level: 1, settle_s: 20 });
  // The level is the mean of the last `last_s` and of no more.
  assert.deepEqual(settle([0, 0, 0.5, 1], { bin_s: 10, within: 0.3, last_s: 20 }), { level: 0.75, settle_s: 20 });
  assert.deepEqual(settle([0, 0, 0.5, 1], { bin_s: 5, within: 0.3, last_s: 10 }), { level: 0.75, settle_s: 10 });
  // A series shorter than its own tail has no level.
  assert.throws(() => settle(flat(0.5, 59)), /a series of 59 bins has no last 600 s/);
  assert.throws(() => settle([1, 1], { bin_s: 10, within: 0.1, last_s: 25 }), /has no last 25 s/);
  assert.equal(settle(flat(0.5, 60)).settle_s, 0);
});

test('the cut opens at the next multiple of 300 s after the slowest settle time, and no later than 2,400 s', () => {
  const opening = (...settles) => timeline(settles).opening_s;
  // The next multiple after: a settle time on a multiple opens the cut at the next one, and one at 0 s at 300 s.
  assert.deepEqual([0, 10, 290, 300, 310, 590, 600, 1490, 1500, 1510].map((s) => opening(s)), [300, 300, 300, 600, 600, 600, 900, 1500, 1800, 1800]);
  // The slowest fleet's, whatever the order.
  assert.equal(opening(600, 1210, 30, 900), 1500);
  assert.equal(opening(30, 30, 30, 2000), 2100);
  assert.deepEqual(timeline([600, 1210, 30, 900]), { slowest_settle_s: 1210, opening_s: 1500, opening_is_the_latest_allowed: false, run_s: 2700 });
  // No later than 2,400 s: reached by the rule from 2,100 s, and held to from there on.
  assert.deepEqual([2090, 2100, 2390, 2400, 2410, 3000, 3590].map((s) => opening(s)), [2100, 2400, 2400, 2400, 2400, 2400, 2400]);
  assert.deepEqual([2090, 2100, 2400, 3000].map((s) => timeline([s]).opening_is_the_latest_allowed), [false, true, true, true]);
  // A fleet that never settles is slower than any time.
  assert.deepEqual(timeline([100, null, 200, 300]), { slowest_settle_s: null, opening_s: 2400, opening_is_the_latest_allowed: true, run_s: 3600 });
  // A run lasts 1,200 s beyond the opening.
  assert.deepEqual([0, 600, 2390].map((s) => timeline([s]).run_s), [1500, 2100, 3600]);
  // Another rule, and no fleet at all.
  assert.deepEqual(timeline([100], { multiple_s: 60, latest_opening_s: 150, beyond_the_opening_s: 10 }), { slowest_settle_s: 100, opening_s: 120, opening_is_the_latest_allowed: false, run_s: 130 });
  assert.equal(timeline([120], { multiple_s: 60, latest_opening_s: 150, beyond_the_opening_s: 10 }).opening_s, 150);
  assert.throws(() => timeline([]), /a timeline of no fleet/);
});

test('the pilot reads of a run its seed, its digest and what the team watched, and nothing else', () => {
  const r = {
    seed: 104,
    ticks: 36000,
    final_digest: 'abc',
    evaluation: { custody_fraction: 0.6, custody_by_10s: flat(0.6, BINS) },
    team_watch: { watched_fraction: 0.7, watched_by_10s: flat(0.7, BINS), without_order_fraction: 1, without_order_by_10s: flat(1, BINS) },
  };
  assert.deepEqual(pilotRun(r), { seed: 104, final_digest: 'abc', watched_by_10s: flat(0.7, BINS) });
  // A run of another arm, and one not asked for the team's watch.
  assert.throws(() => pilotRun({ ...r, arm: 'allocation central' }), /the pilot is the decentralized arm, and this run is "allocation central"/);
  assert.throws(() => pilotRun({ ...r, team_watch: undefined }), /without --team-watch true/);
});

/// A fleet's ten pilot runs from one series: each seed's is the series moved by an offset, and the ten offsets add to
/// nothing. With values a float holds exactly, the mean over seeds is the series to the bit.
const OFFSETS = [-0.25, -0.125, 0, 0.125, 0.25, -0.25, -0.125, 0, 0.125, 0.25];
const pilotRuns = (series) => OFFSETS.map((offset, i) => ({ seed: 101 + i, final_digest: `digest ${101 + i}`, watched_by_10s: series.map((w) => w + offset) }));
/// Four fleets that are not calm. 50 drones: settled at 100 s. 24: a climb that ends at 2,450 s, after the latest
/// opening. 16: settled at 300 s but for a dip at 1,500 s. 12: never, the last 10 s 0.125 under.
const SERIES = {
  50: steps([0, 0.5], [10, 0.875]),
  24: steps([0, 0.25], [120, 0.5], [245, 0.75]),
  16: steps([0, 0.5], [30, 0.75], [150, 0.6875], [152, 0.75]),
  12: steps([0, 0.625], [359, 0.5]),
};
const uneven = (change = {}) => pilotFigures((fleet) => pilotRuns({ ...SERIES, ...change }[fleet]));
/// A pilot that sets the earliest timeline: every fleet calm from the start.
const calm = () => pilotFigures((fleet) => pilotRuns(flat(0.5 + fleet / 128, BINS)));

test('the pilot\'s file gives each fleet\'s watch, its settle time and whether it settled, and the timeline they set', () => {
  const p = uneven();
  assert.deepEqual(Object.keys(p), ['about', 'arm', 'scenario', 'rule', 'timeline', 'fleets', 'reading']);
  assert.deepEqual([p.arm, p.scenario, p.rule], ['decentralized', SCENARIO, PILOT]);
  assert.deepEqual(p.fleets.map((f) => [f.fleet, f.settle_s, f.settled_by_the_latest_opening]), [[50, 100, true], [24, 2450, false], [16, 1520, true], [12, null, false]]);
  // A fleet's series is the mean over its seeds, and its level the mean of its last 600 s.
  for (const f of p.fleets) assert.deepEqual(f.watched_by_10s, SERIES[f.fleet]);
  assert.deepEqual(p.fleets.slice(0, 3).map((f) => f.level), [0.875, 0.75, 0.75]);
  near(p.fleets[3].level, (59 * 0.625 + 0.5) / 60);
  // Each seed's own series and its run's digest are kept.
  assert.deepEqual(p.fleets[1].by_seed.final_digest, OFFSETS.map((_, i) => `digest ${101 + i}`));
  assert.deepEqual(p.fleets[1].by_seed.watched_by_10s[0], SERIES[24].map((w) => w - 0.25));
  // One fleet never settles, so the cut opens at the latest the note allows and a run lasts the pilot's length.
  assert.deepEqual(p.timeline, { slowest_settle_s: null, opening_s: 2400, opening_is_the_latest_allowed: true, run_s: 3600 });
  // From that opening to the pilot's end: 24 drones are 0.25 under their level until 2,450 s, 12 drones 0.123 under at the end.
  assert.deepEqual(p.fleets.slice(0, 3).map((f) => f.furthest_from_level_after_the_opening), [0, 0.25, 0]);
  near(p.fleets[3].furthest_from_level_after_the_opening, (59 * 0.625 + 0.5) / 60 - 0.5);
  assert.match(p.reading, /^The pilot, decentralized, no cut, seeds 101–110, 3600 s\. 50 drones: the team's watch settles at 100 s \(level 0\.875; from 2400 s to the pilot's end it goes up to 0\.000 from that level\)\. /);
  assert.match(p.reading, /24 drones: the team's watch settles at 2450 s, later than 2400 s, so the fleet is run unsettled \(level 0\.750; .* up to 0\.250 from that level\)\. /);
  assert.match(p.reading, /12 drones: the team's watch never settles \(level 0\.623; .* up to 0\.123 from that level\)\. A fleet never settles, so the cut opens at 2400 s, the latest the note allows, and a run of the study lasts 3600 s\.$/);
  assert.equal(p.reading, pilotReading(p));
  // With the two slow fleets calm, the slowest is the dip's 1,520 s: the cut opens at 1,800 s of a run of 3,000.
  const q = uneven({ 24: SERIES[50], 12: SERIES[50] });
  assert.deepEqual(q.timeline, { slowest_settle_s: 1520, opening_s: 1800, opening_is_the_latest_allowed: false, run_s: 3000 });
  assert.match(q.reading, /The slowest settle time is 1520 s, so the cut opens at 1800 s and a run of the study lasts 3000 s\.$/);
  assert.deepEqual(calm().timeline, { slowest_settle_s: 0, opening_s: 300, opening_is_the_latest_allowed: false, run_s: 1500 });
  // Settled by 2,400 s takes in 2,400 s itself: a watch that settles as the latest cut opens has settled, and one
  // that settles 10 s on has not. Either way the cut opens at 2,400 s.
  const edge = (bin) => uneven({ 24: steps([0, 0.25], [bin, 0.75]), 12: SERIES[50] });
  assert.deepEqual([240, 241].map((bin) => { const f = edge(bin).fleets[1]; return [f.settle_s, f.settled_by_the_latest_opening]; }), [[2400, true], [2410, false]]);
  assert.deepEqual([240, 241].map((bin) => edge(bin).timeline.opening_s), [2400, 2400]);
  assert.match(edge(240).reading, /24 drones: the team's watch settles at 2400 s \(level/);
  // Other seeds than the pilot's, too few of them, and a run of another length are refused.
  assert.throws(() => pilotFigures((fleet) => pilotRuns(SERIES[fleet]).map((r) => ({ ...r, seed: r.seed - 100 }))), /50 drones: the pilot's runs are not seeds 101 to 110/);
  assert.throws(() => pilotFigures((fleet) => pilotRuns(SERIES[fleet]).slice(0, fleet === 16 ? 9 : 10)), /16 drones: the pilot's runs are not seeds 101 to 110/);
  assert.throws(() => pilotFigures((fleet) => pilotRuns(SERIES[fleet].slice(0, fleet === 24 ? 300 : BINS))), /24 drones: a pilot run is not 3600 s/);
});

test('the pilot\'s file checks itself, and the study takes its timeline from that file alone', () => {
  const written = () => JSON.parse(compactJson(uneven({ 24: SERIES[50], 12: SERIES[50] })));
  assert.deepEqual(pilotMismatches(written()), []);
  assert.deepEqual(studyTimeline(written()), { opening_s: 1800, run_s: 3000 });
  const tampered = (change) => {
    const p = written();
    change(p);
    return p;
  };
  // An opening typed over, a settle time, a level, a flag, a mean series and the rule: each is found where it is.
  for (const [change, where] of [
    [(p) => { p.timeline.opening_s = 600; }, ['timeline.opening_s']],
    [(p) => { p.timeline.run_s = 2400; }, ['timeline.run_s']],
    [(p) => { p.timeline.slowest_settle_s = 100; }, ['timeline.slowest_settle_s']],
    [(p) => { p.fleets[2].settle_s = 300; }, ['fleets[2].settle_s']],
    [(p) => { p.fleets[2].settled_by_the_latest_opening = false; }, ['fleets[2].settled_by_the_latest_opening']],
    [(p) => { p.fleets[0].level = 0.9; }, ['fleets[0].level']],
    [(p) => { p.fleets[1].watched_by_10s[200] += 0.001; }, ['fleets[1].watched_by_10s[200]']],
    [(p) => { p.rule.within = 0.05; }, ['rule.within']],
    [(p) => { p.reading += ' '; }, ['reading']],
  ]) {
    assert.deepEqual(pilotMismatches(tampered(change)), where);
    assert.throws(() => studyTimeline(tampered(change)), /the pilot's file is not what its runs give, at /);
  }
  // A seed's series changed: what is made from it differs.
  const moved = pilotMismatches(tampered((p) => { p.fleets[3].by_seed.watched_by_10s[4][355] -= 1; }));
  assert.ok(moved.includes('fleets[3].watched_by_10s[355]') && moved.includes('fleets[3].settle_s') && moved.includes('timeline.opening_s') && moved.includes('reading'), `${moved}`);
  assert.throws(() => pilotMismatches(tampered((p) => { p.fleets.pop(); })), /the pilot has no fleet of 12 drones/);
});

test('the pilot\'s chart draws each fleet\'s watch with its settle time, the opening and the run\'s end', () => {
  const p = uneven({ 12: SERIES[50] });
  // The slowest is now the climb's 2,450 s: the cut opens at 2,400 s all the same.
  assert.deepEqual([p.timeline.slowest_settle_s, p.timeline.opening_s], [2450, 2400]);
  const svg = pilotChart(p);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 426"') && svg.endsWith('</svg>\n'));
  // A line a fleet, of 360 points, the first bin's centre 5 s into the pilot and the last 3,595 s.
  assert.equal(count(svg, /<polyline /g), 4);
  const lines = [...svg.matchAll(/<polyline [^>]*points="([^"]*)"/g)].map((m) => m[1].split(' '));
  assert.ok(lines.every((points) => points.length === 360));
  assert.equal(lines[0][0].split(',')[0], (64 + (636 * 5) / 3600).toFixed(1));
  assert.equal(lines[0][359].split(',')[0], (64 + (636 * 3595) / 3600).toFixed(1));
  for (const fleet of FLEETS) assert.ok(svg.includes(`>${fleet} drones</text>`), `${fleet}`);
  // A point a settle time: full by 40:00 (50, 16 and 12 drones here), a ring later (24 drones, at 2,450 s).
  const points = [...svg.matchAll(/<circle cx="([^"]*)" cy="[^"]*" r="4" fill="([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const x = (s) => (64 + (636 * s) / 3600).toFixed(1);
  assert.deepEqual(points, [[x(100), '#2a78d6'], [x(2450), '#ffffff'], [x(1520), '#0f766e'], [x(100), '#b45309']]);
  // A fleet that never settles has no point.
  assert.equal(count(pilotChart(uneven()), /<circle /g), 3);
  // The opening and the run's end, each a dashed line with its name.
  assert.equal(count(svg, /<line [^>]*stroke-dasharray="3 3"\/>/g), 2);
  assert.ok(svg.includes('>the cut opens 40:00</text>') && svg.includes('>a run ends 60:00</text>'));
  const early = pilotChart(calm());
  assert.ok(early.includes('>the cut opens 5:00</text>') && early.includes('>a run ends 25:00</text>'));
  assert.ok(svg.includes('>0:00</text>') && svg.includes('>60:00</text>') && svg.includes('time since the run began, m:ss') && svg.includes('share watched'));
  assert.ok(svg.includes('within 0.02 of its') && svg.includes('no later than 40:00.'));
  // An axis that does not start at 0 is said not to: here the fleets run from 0.25 up, and the axis with them.
  assert.ok(svg.includes('>0.25</text>') && !svg.includes('>0.00</text>'));
  assert.ok(svg.includes('>The axis does not start at 0. The level of this watch is never set against the level of the operator\'s picture.</text>'));
  // A fleet that starts with nothing watched brings the axis down to 0, and the note says no such thing.
  const grounded = pilotChart(uneven({ 12: steps([0, 0], [10, 0.875]) }));
  assert.ok(grounded.includes('>0.00</text>') && !grounded.includes('The axis does not start at 0.'));
  assert.ok(grounded.includes('>The level of this watch is never set against the level of the operator\'s picture.</text>'));
  // The chart is of the file: the same bytes from the file as read back, and others where a value differs.
  assert.equal(pilotChart(JSON.parse(compactJson(p))), svg);
  assert.deepEqual(chartFiles({ pilot: p }), [['pilot.svg', svg]]);
  const other = JSON.parse(compactJson(p));
  other.fleets[0].watched_by_10s[100] -= 0.3;
  assert.notEqual(pilotChart(other), svg);
});

/// A drone at (e, n) with a duty: none (searching), or a slot of a track, held or being handed over, with the drone's
/// own estimate of the track at (te, tn), or with none.
const drone = (id, e, n, duty = null) => ({ id, e, n, u: 900, duty });
const slot = (track, index, te, tn, kind = 'custody') => ({ kind, track, slot: index, e: te, n: tn, cov: te === null ? null : [[25, 0], [0, 25]], to: kind === 'handover' ? 9 : null });

test('a tick\'s count is of what each drone is doing by its own duty: on a slot, handing over or searching', () => {
  const none = dutyCount([drone(1, 0, 0), drone(2, 10, 10)], 1500);
  assert.deepEqual(Object.keys(none), COUNTS);
  assert.deepEqual(none, { on_a_slot: 0, handing_over: 0, searching: 2, most_on_one_slot: 0, most_on_one_track: 0, on_a_slot_with_no_track: 0, on_a_slot_out_of_reach: 0 });
  const c = dutyCount([
    drone(1, 0, 0),
    // Two drones on the two slots of one track, and a third on the first of them again.
    drone(2, 0, 0, slot([4, 2], 0, 300, 400)),
    drone(3, 0, 0, slot([4, 2], 1, 300, 400)),
    drone(4, 0, 0, slot([4, 2], 0, 300, 400)),
    // The same slot index of another track is another slot.
    drone(5, 0, 0, slot([7, 1], 0, 100, 0)),
    // A hand-over is neither on a slot nor searching, and is not counted on its slot.
    drone(6, 0, 0, slot([7, 1], 0, 100, 0, 'handover')),
    // A slot whose track the drone does not hold.
    drone(7, 0, 0, slot([9, 9], 0, null, null)),
    // 1,500 m over the ground from its own estimate is in reach, by a 900-1200-1500 triangle; a metre more is not.
    drone(8, 1000, 2000, slot([3, 1], 0, 1900, 3200)),
    drone(9, 1000, 2000, slot([3, 5], 0, 1900, 3201)),
  ], 1500);
  assert.deepEqual(c, { on_a_slot: 7, handing_over: 1, searching: 1, most_on_one_slot: 2, most_on_one_track: 3, on_a_slot_with_no_track: 1, on_a_slot_out_of_reach: 1 });
  // Every drone is one of the three.
  assert.equal(c.on_a_slot + c.handing_over + c.searching, 9);
  // A track's two halves are two names: [4, 2] is not [42] or [2, 4].
  assert.equal(dutyCount([drone(1, 0, 0, slot([4, 2], 0, 0, 0)), drone(2, 0, 0, slot([2, 4], 0, 0, 0)), drone(3, 0, 0, slot([42, 0], 0, 0, 0))], 1500).most_on_one_track, 1);
  assert.equal(dutyCount([drone(1, 0, 0, slot([1, 21], 0, 0, 0)), drone(2, 0, 0, slot([12, 1], 0, 0, 0))], 1500).most_on_one_slot, 1);
  // A duty of a kind the export does not have, and a record with no duty at all, are refused.
  assert.throws(() => dutyCount([drone(3, 0, 0, slot([1, 1], 0, 0, 0, 'relay'))], 1500), /drone 3: a duty of kind relay/);
  assert.throws(() => dutyCount([{ id: 5, e: 0, n: 0 }], 1500), /drone 5: a record with no duty/);
});

/// A run export's parsed lines for `fleet` drones over `samples` records: at sample b, `duties(b)` gives each drone's
/// duty. Its vehicles, its tracks and its links cannot be read: a reader that looks at them throws.
const exported = ({ arm = 'decentralized', seed = 101, fleet = 3, samples = 4, duties = () => [null, null, null], digest = 'end' } = {}) => {
  const closed = (record) => {
    for (const key of ['vehicles', 'detected', 'tracks', 'links', 'fleet_updates', 'renames']) {
      Object.defineProperty(record, key, { get: () => { throw new Error(`the count read ${key}`); }, enumerable: true });
    }
    return record;
  };
  return [
    { type: 'header', arm: ARMS[arm].run ?? null, seed, ticks: samples * 100, every: 100, drones: Array.from({ length: fleet }, (_, i) => i + 1), params: { sensor: { max_range_m: 1500 } } },
    ...Array.from({ length: samples }, (_, b) => closed({ type: 'tick', tick: (b + 1) * 100, drones: duties(b).map((duty, i) => drone(i + 1, 0, 0, duty)) })),
    { type: 'end', records: samples, last_tick: samples * 100, final_digest: digest },
  ];
};

test('a run\'s counts are read from its export\'s duties and from nothing else, and the export must be the run asked for', () => {
  const asked = { arm: 'each_for_itself', seed: 104, fleet: 3, run_s: 40 };
  const lines = () => exported({
    arm: 'each_for_itself',
    seed: 104,
    duties: (b) => [slot([1, 1], 0, 0, 0), b < 2 ? null : slot([1, 1], 0, 0, 0), b === 3 ? slot([2, 2], 0, 0, 0, 'handover') : null],
  });
  const r = exportCounts(lines(), asked);
  assert.deepEqual([r.seed, r.final_digest, r.sensor_range_m], [104, 'end', 1500]);
  assert.deepEqual(Object.keys(r.counts), COUNTS);
  assert.deepEqual([r.counts.on_a_slot, r.counts.searching, r.counts.handing_over, r.counts.most_on_one_slot], [[1, 1, 2, 2], [2, 2, 1, 0], [0, 0, 0, 1], [1, 1, 2, 2]]);
  assert.deepEqual([EVERY_S, EVERY_TICKS], [10, 100]);
  // The decentralized arm's export names no arm.
  assert.equal(exportCounts(exported({ seed: 104 }), { ...asked, arm: 'decentralized' }).counts.searching.length, 4);
  // Another arm, seed, fleet, length or cadence than asked for; a record out of place; an export cut short.
  assert.throws(() => exportCounts(lines(), { ...asked, arm: 'central' }), /the export is of "allocation central, fallback solo", seed 104, not of central, seed 104/);
  assert.throws(() => exportCounts(lines(), { ...asked, arm: 'decentralized' }), /not of decentralized, seed 104/);
  assert.throws(() => exportCounts(lines(), { ...asked, seed: 105 }), /not of each_for_itself, seed 105/);
  const not = /is not 3 drones for 40 s, a record every 10 s/;
  assert.throws(() => exportCounts(exported({ arm: 'each_for_itself', seed: 104, fleet: 4, duties: () => [null, null, null, null] }), asked), not);
  assert.throws(() => exportCounts(exported({ arm: 'each_for_itself', seed: 104, samples: 5 }), asked), not);
  const change = (edit) => {
    const made = lines();
    edit(made);
    return made;
  };
  assert.throws(() => exportCounts(change((x) => { x[0].every = 10; }), asked), not);
  assert.throws(() => exportCounts(change((x) => { x.splice(2, 1); }), asked), not);
  assert.throws(() => exportCounts(change((x) => { x[5].records = 3; }), asked), not);
  assert.throws(() => exportCounts(change((x) => { x[2].tick = 250; }), asked), /record 2 is not tick 200 of 3 drones/);
  assert.throws(() => exportCounts(change((x) => { x[3].drones.pop(); }), asked), /record 3 is not tick 300 of 3 drones/);
  assert.throws(() => exportCounts(change((x) => { x.pop(); }), asked), /without its header or its end record/);
  assert.throws(() => exportCounts(change((x) => { x.shift(); }), asked), /without its header or its end record/);
});

/// The count of behaviour's runs on timeline `T`, 210 samples of 12 drones: before the cut every arm has 8 drones on
/// slots, 1 handing over and 3 searching; from the first sample inside the cut, (900, 1500] s, `inside(arm, seed)` on
/// slots and the rest searching; after it, as before. The most on one slot is 1, and inside the cut `piled(arm)`.
const behaviourRuns = (inside, piled = () => 1) => (arm) => Array.from({ length: 10 }, (_, i) => {
  const during = (b) => b >= 90 && b < 150;
  const series = (out, cut) => Array.from({ length: 210 }, (_, b) => (during(b) ? cut : out));
  const held = inside(arm, 101 + i);
  return {
    seed: 101 + i,
    final_digest: `${arm} ${101 + i}`,
    sensor_range_m: 1500,
    counts: {
      on_a_slot: series(8, held),
      handing_over: series(1, 0),
      searching: series(3, 12 - held),
      most_on_one_slot: series(1, piled(arm)),
      most_on_one_track: series(2, Math.max(2, piled(arm))),
      on_a_slot_with_no_track: series(0, arm === 'controller_alone' ? 2 : 0),
      on_a_slot_out_of_reach: series(1, 1),
    },
  };
});
/// Inside the cut: each for itself puts every drone on a slot, five on one; the controller alone keeps 4 to 6.
const piling = behaviourRuns((arm, seed) => ({ decentralized: 8, central: 8, each_for_itself: 12, controller_alone: 4 + (seed % 3) })[arm], (arm) => (arm === 'each_for_itself' ? 5 : 1));

test('the count of behaviour gives each arm\'s counts by seed, over the seeds every 10 s, and over the spans of the run', () => {
  const b = behaviourFigures(T, piling);
  assert.deepEqual(Object.keys(b), ['about', 'scenario', 'cell', 'seeds', 'sample_every_s', 'sensor_range_m', 'arms', 'readings']);
  assert.deepEqual([b.cell, b.seeds, b.sample_every_s, b.sensor_range_m], [{ fleet: 12, cut_s: 600, window_s: [900, 1500], run_s: 2100 }, [101, 110], 10, 1500]);
  assert.deepEqual(Object.keys(b.arms), ARM_NAMES);
  assert.deepEqual(ARM_NAMES.map((arm) => b.arms[arm].skein_export_run), ['(the scenario as written)', '--allocation central', '--allocation central --fallback solo', '--allocation central --fallback none']);
  // The spans: the 300 s before the cut, the cut, its last 300 s, and from its end to the run's.
  assert.deepEqual(behaviourSpans(behaviourCell(T)), { the_300_s_before_the_cut: [600, 900], the_cut: [900, 1500], the_last_300_s_of_the_cut: [1200, 1500], after_the_cut: [1500, 2100] });
  const solo = b.arms.each_for_itself;
  assert.deepEqual(Object.keys(solo), ['label', 'skein_export_run', 'final_digest', 'spans', 'by_10s', 'by_seed']);
  assert.deepEqual(Object.keys(solo.spans), Object.keys(behaviourSpans(behaviourCell(T))));
  // A sample at second s is in (from, to] where from < s ≤ to. The fixture changes at sample 90, which is second 910,
  // and back at sample 150, second 1,510: so the 300 s before hold none of the cut, and the cut all of it.
  assert.deepEqual(solo.spans.the_300_s_before_the_cut, {
    seconds: [600, 900],
    mean: { on_a_slot: 8, handing_over: 1, searching: 3, most_on_one_slot: 1, most_on_one_track: 2, on_a_slot_with_no_track: 0, on_a_slot_out_of_reach: 1 },
    least: { on_a_slot: 8, handing_over: 1, searching: 3, most_on_one_slot: 1, most_on_one_track: 2, on_a_slot_with_no_track: 0, on_a_slot_out_of_reach: 1 },
    most: { on_a_slot: 8, handing_over: 1, searching: 3, most_on_one_slot: 1, most_on_one_track: 2, on_a_slot_with_no_track: 0, on_a_slot_out_of_reach: 1 },
  });
  assert.deepEqual([solo.spans.the_cut.mean.on_a_slot, solo.spans.the_cut.mean.searching, solo.spans.the_cut.most.most_on_one_slot, solo.spans.the_cut.least.searching], [12, 0, 5, 0]);
  assert.deepEqual([solo.spans.after_the_cut.mean.on_a_slot, solo.spans.after_the_cut.most.most_on_one_slot], [8, 1]);
  // A span that straddles the change: moved 10 s on, the 300 s before hold one sample of the cut in thirty.
  const late = behaviourFigures({ opening_s: 910, run_s: 2100 }, piling).arms.each_for_itself.spans;
  near(late.the_300_s_before_the_cut.mean.on_a_slot, (29 * 8 + 12) / 30);
  assert.deepEqual([late.the_300_s_before_the_cut.least.searching, late.the_300_s_before_the_cut.most.most_on_one_slot], [0, 5]);
  near(late.the_cut.mean.on_a_slot, (59 * 12 + 8) / 60);
  // The mean, the least and the most are over the seeds as well as the samples: the controller alone holds 4, 5 or 6.
  const alone = b.arms.controller_alone.spans.the_last_300_s_of_the_cut;
  near(alone.mean.on_a_slot, mean10((seed) => 4 + (seed % 3)));
  assert.deepEqual([alone.least.on_a_slot, alone.most.on_a_slot, alone.least.searching, alone.most.searching, alone.most.on_a_slot_with_no_track], [4, 6, 6, 8, 2]);
  // Every 10 s, over the seeds: each count's mean, the most on one slot or track and the fewest searching in any seed.
  assert.deepEqual(Object.keys(solo.by_10s), ['mean', 'most_on_one_slot_in_any_seed', 'most_on_one_track_in_any_seed', 'fewest_searching_in_any_seed']);
  assert.deepEqual(Object.keys(solo.by_10s.mean), COUNTS);
  assert.deepEqual([solo.by_10s.mean.on_a_slot.length, solo.by_10s.mean.on_a_slot[89], solo.by_10s.mean.on_a_slot[90], solo.by_10s.mean.on_a_slot[149], solo.by_10s.mean.on_a_slot[150]], [210, 8, 12, 12, 8]);
  assert.deepEqual([solo.by_10s.most_on_one_slot_in_any_seed[89], solo.by_10s.most_on_one_slot_in_any_seed[90], solo.by_10s.most_on_one_track_in_any_seed[90], solo.by_10s.fewest_searching_in_any_seed[90]], [1, 5, 5, 0]);
  assert.deepEqual([b.arms.controller_alone.by_10s.fewest_searching_in_any_seed[100], b.arms.controller_alone.by_10s.mean.searching[10]], [6, 3]);
  // Each seed's counts are kept, a list a seed.
  assert.deepEqual(Object.keys(solo.by_seed), COUNTS);
  assert.deepEqual([solo.by_seed.on_a_slot.length, solo.by_seed.on_a_slot[3].length, b.arms.controller_alone.by_seed.on_a_slot[1][100]], [10, 210, 4 + (102 % 3)]);
  assert.deepEqual(solo.final_digest, Array.from({ length: 10 }, (_, i) => `each_for_itself ${101 + i}`));
  // The readings say it arm by arm.
  assert.deepEqual(Object.keys(b.readings), ARM_NAMES);
  assert.equal(b.readings.each_for_itself, behaviourReading(b, 'each_for_itself'));
  assert.match(b.readings.each_for_itself, /^each for itself, 12 drones, the station lost from 900 to 1500 s of 2100, seeds 101–110\. the 300 s before the cut, \(600, 900\] s: 8\.0 on a slot, 3\.0 searching and 1\.0 handing over in the mean; never fewer than 3 searching; at most 1 on one slot and 2 on one track; /);
  assert.match(b.readings.each_for_itself, /the cut, \(900, 1500\] s: 12\.0 on a slot, 0\.0 searching and 0\.0 handing over in the mean; never fewer than 0 searching; at most 5 on one slot and 5 on one track; at most 0 on a slot with no track of it and 1 on a slot out of reach \(1\.0 in the mean\)\. /);
  assert.match(b.readings.controller_alone, /the last 300 s of the cut, \(1200, 1500\] s: 5\.1 on a slot, 6\.9 searching .* at most 2 on a slot with no track of it /);
});
const mean10 = (value) => Array.from({ length: 10 }, (_, i) => value(101 + i)).reduce((x, y) => x + y, 0) / 10;

/// Every key of a value, at any depth.
const keys = (value) => (value !== null && typeof value === 'object' ? [...(Array.isArray(value) ? [] : Object.keys(value)), ...Object.values(value).flatMap(keys)] : []);

test('the count of behaviour holds no figure of custody or of what is watched, checks itself, and refuses other runs', () => {
  const b = behaviourFigures(T, piling);
  // No field is named for custody, for a watch, for a vehicle or for the picture; only its account of itself says the words.
  const named = keys(b).filter((k) => /custody|watch|vehicle|picture|truth|held/i.test(k));
  assert.deepEqual(named, []);
  assert.ok(b.about.includes('Nothing here is a figure of custody or of what is watched'));
  const written = () => JSON.parse(compactJson(b));
  assert.deepEqual(behaviourMismatches(written(), T), []);
  const tampered = (change) => {
    const made = written();
    change(made);
    return behaviourMismatches(made, T);
  };
  assert.deepEqual(tampered((x) => { x.arms.central.spans.the_cut.mean.searching = 0; }), ['arms.central.spans.the_cut.mean.searching']);
  assert.deepEqual(tampered((x) => { x.arms.each_for_itself.spans.the_cut.most.most_on_one_slot = 1; }), ['arms.each_for_itself.spans.the_cut.most.most_on_one_slot']);
  assert.deepEqual(tampered((x) => { x.arms.decentralized.by_10s.mean.on_a_slot[7] += 1; }), ['arms.decentralized.by_10s.mean.on_a_slot[7]']);
  assert.deepEqual(tampered((x) => { x.readings.central += ' '; }), ['readings.central']);
  assert.deepEqual(tampered((x) => { x.cell.fleet = 16; }), ['cell.fleet']);
  // A seed's count changed: what is made from it differs.
  const moved = tampered((x) => { x.arms.each_for_itself.by_seed.searching[2][100] = 4; });
  assert.deepEqual(moved, ['arms.each_for_itself.by_10s.mean.searching[100]', 'arms.each_for_itself.spans.the_cut.mean.searching', 'arms.each_for_itself.spans.the_cut.most.searching']);
  const piled = tampered((x) => { x.arms.central.by_seed.most_on_one_slot[0][95] = 9; });
  assert.ok(piled.includes('arms.central.by_10s.most_on_one_slot_in_any_seed[95]') && piled.includes('arms.central.spans.the_cut.most.most_on_one_slot') && piled.includes('readings.central'), `${piled}`);
  // On another timeline than the pilot's it is not the count: its cell and its spans are other seconds.
  const elsewhere = behaviourMismatches(written(), { opening_s: 600, run_s: 2100 });
  assert.ok(elsewhere.includes('cell.window_s[0]') && elsewhere.includes('arms.decentralized.spans.the_cut.seconds[0]'), `${elsewhere}`);
  assert.throws(() => behaviourMismatches(written(), { opening_s: 600, run_s: 1800 }), /decentralized: a run is not 1800 s/);
  // Other seeds than the pilot's, a run of another length, and an arm seen through another sensor are refused.
  const runs = (change) => (arm) => piling(arm).map((r, i) => (arm === 'central' && i === 4 ? change(r) : r));
  assert.throws(() => behaviourFigures(T, runs((r) => ({ ...r, seed: 5 }))), /central: the runs are not seeds 101 to 110/);
  assert.throws(() => behaviourFigures(T, (arm) => piling(arm).slice(1)), /decentralized: the runs are not seeds 101 to 110/);
  assert.throws(() => behaviourFigures(T, runs((r) => ({ ...r, counts: { ...r.counts, searching: r.counts.searching.slice(1) } }))), /central: a run is not 2100 s/);
  assert.throws(() => behaviourFigures(T, runs((r) => ({ ...r, sensor_range_m: 900 }))), /central: a run with another sensor/);
});

test('a claim rests on question 1 by custody over the run at every cell, and on questions 2 and 3 by the team\'s watch inside the window at six cells', () => {
  const marks = [];
  for (const cell of cells(T)) {
    for (const [key] of MEASURES) {
      for (const contrast of Object.keys(CONTRASTS)) {
        const expected =
          (contrast === 'decentralized_minus_central' && key === 'over_the_run') ||
          (['each_for_itself_minus_controller_alone', 'central_minus_each_for_itself'].includes(contrast) && key === 'watched_inside_the_window' && cell.fleet !== 50 && cell.cut_s !== 0);
        assert.equal(claimRestsOn(cell, key, contrast), expected, `${cellName(cell)} ${key} ${contrast}`);
        if (expected) marks.push([cell.fleet, cell.cut_s, key, contrast]);
      }
    }
  }
  // Twelve cells for the first question and six for each of the others.
  assert.deepEqual(Object.keys(CONTRASTS).map((c) => marks.filter((m) => m[3] === c).length), [12, 6, 6, 0]);
  // The fleet of 50 is description for questions 2 and 3 by every measure, and so is the contrast that is no question's.
  assert.equal(claimRestsOn({ fleet: 50, cut_s: 600 }, 'watched_inside_the_window', 'central_minus_each_for_itself'), false);
  assert.equal(claimRestsOn({ fleet: 12, cut_s: 600 }, 'watched_inside_the_window', 'central_minus_controller_alone'), false);
  // v0.3's measure for questions 2 and 3, custody in the operator's picture over the run, is description here.
  assert.equal(claimRestsOn({ fleet: 12, cut_s: 600 }, 'over_the_run', 'each_for_itself_minus_controller_alone'), false);
  assert.equal(claimRestsOn({ fleet: 12, cut_s: 600 }, 'watched_over_the_run', 'central_minus_each_for_itself'), false);
  assert.equal(claimRestsOn({ fleet: 12, cut_s: 600 }, 'watched_inside_the_window', 'decentralized_minus_central'), false);
  assert.equal(claimRestsOn({ fleet: 12, cut_s: 600 }, 'inside_the_window', 'decentralized_minus_central'), false);
  // A fleet or a cut the family does not have carries no claim.
  assert.equal(claimRestsOn({ fleet: 8, cut_s: 600 }, 'over_the_run', 'decentralized_minus_central'), false);
  assert.equal(claimRestsOn({ fleet: 12, cut_s: 120 }, 'watched_inside_the_window', 'central_minus_each_for_itself'), false);
});

/// How steeply the made-up watch falls inside a window from arm to arm, by fleet: at 16 drones the later arms rise.
const STEEP = [0.04, 0.04, -0.05, 0.08];
/// One made-up run of the study, as `skein run --team-watch true` gives it and `runFigures` reads it: custody a fixed
/// function of the arm, the fleet, the cut and the seed, and the team's watch one of the arm, the fleet and the seed,
/// each with a series that falls inside the cell's window by an amount of its own.
const studyRun = (a, cell, seed) => {
  const bins = cell.run_s / 10;
  const f = FLEETS.indexOf(cell.fleet);
  const custody = 0.5 + 0.03 * a - 0.02 * f - 0.0001 * cell.cut_s + 0.011 * ((seed * (a + 2) + f) % 5);
  const watched = 0.6 + 0.03 * a - 0.02 * f + 0.011 * (seed % 5) + 0.003 * ((seed + a) % 3);
  const inside = (b) => cell.window !== null && b >= cell.window[0] / 10 && b < cell.window[1] / 10;
  const series = (x, fall) => Array.from({ length: bins }, (_, b) => (inside(b) ? x - fall : x + 0.05));
  return runFigures({
    seed,
    ticks: bins * 100,
    drones: cell.fleet,
    final_digest: a === 0 || cell.cut_s === 0 ? `one ${seed}` : `${a} ${cellName(cell)} ${seed}`,
    evaluation: { custody_fraction: custody, custody_by_10s: series(custody, 0.3) },
    team_watch: {
      watched_fraction: watched,
      watched_by_10s: series(watched, STEEP[f] * a + 0.01 * ((seed + 2 * a) % 4)),
      without_order_fraction: 0.01 * a,
      without_order_by_10s: flat(0.01 * a, bins),
    },
    metrics: { bytes_sent: 1000 * cell.fleet, bytes_by_node: [100, ...flat(1, cell.fleet)] },
  });
};
const studyRuns = (cell, seeds = 3) => Object.fromEntries(ARM_NAMES.map((arm, a) => [arm, Array.from({ length: seeds }, (_, i) => studyRun(a, cell, i + 1))]));
/// A whole study of three seeds on the earliest timeline, the cut opening at 300 s of 1,500.
const study = () => studyFigures(calm(), (cell) => studyRuns(cell), 3);
const EARLY = { opening_s: 300, run_s: 1500 };

test('a cell has every arm by every measure of v0.3\'s file, each contrast with what it could have shown and its claim mark', () => {
  const [none, , long] = cells(EARLY).filter((c) => c.fleet === 12);
  const calmRuns = studyRuns(none);
  const c = cellFigures(long, studyRuns(long), calmRuns);
  assert.deepEqual([c.fleet, c.cut_s, c.window_s, c.seeds], [12, 600, [300, 900], [1, 3]]);
  assert.deepEqual(Object.keys(c.measures), MEASURES.map(([key]) => key));
  for (const [key] of MEASURES) {
    const m = c.measures[key];
    assert.deepEqual(Object.keys(m.share), ARM_NAMES);
    assert.deepEqual(Object.keys(m.contrasts), Object.keys(CONTRASTS));
    for (const [name, d] of Object.entries(m.contrasts)) {
      // Every contrast of every measure: 2.8 of its standard errors, and whether a claim rests on it.
      assert.deepEqual(Object.keys(d), ['mean', 'standard_error', 'seeds_lower', 'seeds_equal', 'seeds_higher', 'within_two_standard_errors', 'smallest_difference_it_could_show', 'claim_rests_on_this']);
      assert.equal(d.smallest_difference_it_could_show, DETECTABLE_SE * d.standard_error);
      assert.equal(d.claim_rests_on_this, claimRestsOn(long, key, name), `${key} ${name}`);
    }
    // Set against the same fleet with no cut over the same seconds.
    assert.deepEqual(Object.keys(m.against_undisturbed), ['loss', 'contrasts']);
  }
  assert.deepEqual([c.measures.inside_the_window.window_s, c.measures.watched_after_the_window.window_s], [[300, 900], [900, 1500]]);
  // The claim cell of questions 2 and 3: what the team watches inside the window, paired by seed from each run's
  // series there. Each for itself falls 0.16 + 0.01 ((seed + 4) mod 4), the controller alone 0.24 + 0.01 ((seed + 6) mod 4).
  const inside = (arm) => c.by_seed.watched_inside_the_window[arm].map((value, i) => ({ seed: i + 1, value }));
  const second = c.measures.watched_inside_the_window.contrasts.each_for_itself_minus_controller_alone;
  const expected = paired(inside('each_for_itself'), inside('controller_alone'));
  assert.deepEqual([second.mean, second.standard_error, second.claim_rests_on_this], [expected.mean, expected.standard_error, true]);
  const fall = (a, seed) => 0.08 * a + 0.01 * ((seed + 2 * a) % 4);
  const watched = (a, seed) => 0.6 + 0.03 * a - 0.02 * 3 + 0.011 * (seed % 5) + 0.003 * ((seed + a) % 3);
  near(c.by_seed.watched_inside_the_window.each_for_itself[1], watched(2, 2) - fall(2, 2));
  near(second.mean, [1, 2, 3].reduce((sum, seed) => sum + (watched(2, seed) - fall(2, seed)) - (watched(3, seed) - fall(3, seed)), 0) / 3);
  // Each run's value by every measure is kept, and the undisturbed runs' over this cell's seconds.
  assert.deepEqual(Object.keys(c.by_seed), MEASURES.map(([key]) => key));
  assert.deepEqual(Object.keys(c.undisturbed_by_seed), MEASURES.filter(([, , , which]) => which !== 'run').map(([key]) => key));
  assert.deepEqual(c.by_seed.over_the_run.central, studyRuns(long).central.map((r) => r.custody));
  // With no cut the undisturbed runs do not fall inside what is the window here: they stand 0.05 over their level.
  near(c.undisturbed_by_seed.watched_inside_the_window.decentralized[0], calmRuns.decentralized[0].watched + 0.05);
  near(c.measures.watched_inside_the_window.against_undisturbed.loss.decentralized.mean, [1, 2, 3].reduce((sum, seed) => sum + (watched(0, seed) - fall(0, seed)) - (watched(0, seed) + 0.05), 0) / 3);
  // The rest is v0.3's.
  assert.deepEqual(Object.keys(c).slice(3), ['seeds', 'measures', 'without_live_order', 'watched_before_the_window', 'seeds_where_the_controller_arms_are_one_run', 'bytes_per_drone_second', 'station_bytes_per_second', 'by_10s', 'by_seed', 'undisturbed_by_seed']);
  assert.equal(c.by_10s.watched.central.length, 150);
  // The undisturbed cell: no window, so the measures of one are absent and it is set against nothing.
  const u = cellFigures(none, calmRuns);
  for (const [key, , , which] of MEASURES) assert.equal(u.measures[key] === null, which !== 'run', key);
  assert.deepEqual([Object.keys(u.by_seed), u.undisturbed_by_seed, u.window_s], [['over_the_run', 'watched_over_the_run'], null, null]);
  assert.equal(u.measures.over_the_run.against_undisturbed, null);
  assert.equal(u.measures.over_the_run.contrasts.decentralized_minus_central.claim_rests_on_this, true);
  assert.equal(u.measures.watched_over_the_run.contrasts.decentralized_minus_central.claim_rests_on_this, false);
  // A cell with a cut is set against the one without, and that one against nothing.
  assert.throws(() => cellFigures(long, studyRuns(long)), /12 drones, a cut of 600 s: a cell with a cut is set against the one without/);
  assert.throws(() => cellFigures(none, calmRuns, calmRuns), /12 drones, no cut: a cell with a cut is set against the one without/);
});

test('the readings are made whole from the runs on the pilot\'s timeline: twelve cells, their claim marks and the questions\' readings', () => {
  const s = study();
  assert.deepEqual(Object.keys(s), ['about', 'arms', 'questions', 'timeline', 'fleets', 'readings']);
  assert.deepEqual(s.timeline, EARLY);
  assert.deepEqual(s.fleets.map((f) => [f.fleet, f.pilot, f.cells.map((c) => [c.cut_s, c.window_s])]), FLEETS.map((fleet) => [
    fleet, { settle_s: 0, settled_by_the_latest_opening: true }, [[0, null], [240, [300, 540]], [600, [300, 900]]],
  ]));
  // 24 marks in the whole file: question 1 at twelve cells, questions 2 and 3 at six each.
  const marked = s.fleets.flatMap((f) => f.cells.flatMap((c) => Object.entries(c.measures).flatMap(([key, m]) => (m ? Object.entries(m.contrasts).filter(([, d]) => d.claim_rests_on_this).map(([name]) => `${c.fleet} ${c.cut_s} ${key} ${name}`) : []))));
  assert.equal(marked.length, 24);
  assert.equal(marked.filter((m) => m.includes(' over_the_run decentralized_minus_central')).length, 12);
  assert.equal(marked.filter((m) => m.startsWith('50 ')).length, 3);
  assert.ok(marked.includes('12 600 watched_inside_the_window central_minus_each_for_itself') && marked.includes('24 240 watched_inside_the_window each_for_itself_minus_controller_alone'));
  // With no cut the made-up arms with a controller end on one digest, and with one they do not.
  for (const f of s.fleets) for (const c of f.cells) assert.equal(c.seeds_where_the_controller_arms_are_one_run, c.cut_s === 0 ? 3 : 0);
  // A reading a question, over the cells its claim rests on, with what each could have shown.
  assert.deepEqual(Object.keys(s.readings), QUESTIONS.map((q) => q.contrast));
  for (const q of QUESTIONS) assert.equal(s.readings[q.contrast], questionReading(s.fleets, q));
  const first = s.readings.decentralized_minus_central;
  assert.match(first, /^Does the decentralized team hold more than the central arm\? decentralized minus central, by custody in the operator's picture, against the truth, over the run, at every cell; paired by seed, ± standard error\. 50 drones, no cut: /);
  assert.match(first, /Of the 12 cells the claim rests on, decentralized is higher beyond two standard errors at \d+, central at \d+, and neither at \d+\.$/);
  const c = s.fleets[3].cells[2];
  const d = c.measures.watched_inside_the_window.contrasts.central_minus_each_for_itself;
  const third = s.readings.central_minus_each_for_itself;
  assert.match(third, /^What does coordinating among themselves buy beyond that\? central minus each for itself, by what the team itself watches inside the window, at fleets of 24, 16 and 12 with cuts of 240 and 600 s; /);
  assert.ok(!third.includes('50 drones') && !third.includes('no cut'));
  const sign = d.mean < 0 ? `−${(-d.mean).toFixed(4)}` : `+${d.mean.toFixed(4)}`;
  const how = d.within_two_standard_errors ? 'within two standard errors of zero' : `${d.mean > 0 ? 'central' : 'each for itself'} higher beyond two standard errors`;
  assert.ok(third.includes(
    `12 drones, a cut of 600 s: ${c.measures.watched_inside_the_window.share.central.toFixed(3)} against ${c.measures.watched_inside_the_window.share.each_for_itself.toFixed(3)}, ` +
    `${sign} ± ${d.standard_error.toFixed(4)}, ${how} (the smallest difference the cell could have shown: ${(2.8 * d.standard_error).toFixed(4)}). Of the 6 cells`,
  ), third);
  // The count, either way: the made-up watch falls more from arm to arm at 12 drones, and rises at 16.
  const ds = s.fleets.slice(1).flatMap((f) => f.cells.slice(1).map((x) => x.measures.watched_inside_the_window.contrasts.central_minus_each_for_itself));
  const beyond = (up) => ds.filter((x) => !x.within_two_standard_errors && x.mean > 0 === up).length;
  assert.deepEqual([ds.length, beyond(true), beyond(false)], [6, 2, 2]);
  assert.ok(third.endsWith('Of the 6 cells the claim rests on, central is higher beyond two standard errors at 2, each for itself at 2, and neither at 2.'), third);
  assert.match(third, /16 drones, a cut of 240 s: [^(]*, each for itself higher beyond two standard errors \(/);
  assert.match(third, /12 drones, a cut of 240 s: [^(]*, central higher beyond two standard errors \(/);
  assert.match(third, /24 drones, a cut of 240 s: [^(]*, within two standard errors of zero \(/);
  assert.ok(s.about.includes('2.8 standard errors') && s.about.includes(`${DIR}/pilot.json`));
  // Fewer seeds than asked for, and a pilot's file typed over, are refused.
  assert.throws(() => studyFigures(calm(), (cell) => studyRuns(cell, 2), 3), /50 drones, no cut: 2 seeds, not 3/);
  const typed = calm();
  typed.timeline.opening_s = 600;
  assert.throws(() => studyFigures(typed, (cell) => studyRuns(cell), 3), /the pilot's file is not what its runs give, at timeline\.opening_s/);
  // A question's reading refuses a cell that carries no mark for it.
  const unmarked = study();
  unmarked.fleets[1].cells[1].measures.watched_inside_the_window.contrasts.central_minus_each_for_itself.claim_rests_on_this = false;
  assert.throws(() => questionReading(unmarked.fleets, QUESTIONS[2]), /24 drones, a cut of 240 s: no claim of central_minus_each_for_itself is marked there/);
});

test('the readings check themselves: every measure of every cell is made again from the per-seed values, on the pilot\'s timeline', () => {
  const pilot = JSON.parse(compactJson(calm()));
  const written = () => JSON.parse(compactJson(study()));
  assert.deepEqual(derivedMismatches(written(), pilot), []);
  const tampered = (change) => {
    const s = written();
    change(s);
    return derivedMismatches(s, pilot);
  };
  const cell = (s) => s.fleets[3].cells[2];
  const at = '12 drones, a cut of 600 s';
  // A published statistic of a claim cell changed, and no per-seed value: found, with the reading made from it.
  assert.deepEqual(
    tampered((s) => { cell(s).measures.watched_inside_the_window.contrasts.central_minus_each_for_itself.mean = 0.0999; }),
    [`${at}: watched_inside_the_window`, 'the reading of central_minus_each_for_itself'],
  );
  assert.deepEqual(tampered((s) => { cell(s).measures.over_the_run.share.central += 1e-9; }), [`${at}: over_the_run`]);
  assert.deepEqual(tampered((s) => { cell(s).measures.over_the_run.share.central += 0.01; }), [`${at}: over_the_run`, 'the reading of decentralized_minus_central']);
  assert.deepEqual(tampered((s) => { cell(s).measures.after_the_window.contrasts.decentralized_minus_central.standard_error *= 2; }), [`${at}: after_the_window`]);
  assert.deepEqual(tampered((s) => { cell(s).measures.watched_inside_the_window.against_undisturbed.loss.central.seeds_lower += 1; }), [`${at}: watched_inside_the_window`]);
  assert.deepEqual(tampered((s) => { cell(s).measures.inside_the_window.window_s = [300, 540]; }), [`${at}: inside_the_window`]);
  // What a cell could have shown, and a claim's mark, on or off.
  assert.deepEqual(
    tampered((s) => { cell(s).measures.watched_inside_the_window.contrasts.each_for_itself_minus_controller_alone.smallest_difference_it_could_show = 0; }),
    [`${at}: watched_inside_the_window`, 'the reading of each_for_itself_minus_controller_alone'],
  );
  assert.deepEqual(tampered((s) => { cell(s).measures.watched_inside_the_window.contrasts.central_minus_controller_alone.claim_rests_on_this = true; }), [`${at}: watched_inside_the_window`]);
  assert.deepEqual(tampered((s) => { s.fleets[0].cells[2].measures.watched_inside_the_window.contrasts.central_minus_each_for_itself.claim_rests_on_this = true; }), ['50 drones, a cut of 600 s: watched_inside_the_window']);
  assert.throws(() => tampered((s) => { s.fleets[1].cells[1].measures.over_the_run.contrasts.decentralized_minus_central.claim_rests_on_this = false; }), /24 drones, a cut of 240 s: no claim of decentralized_minus_central is marked there/);
  // A per-seed value changed: the measure made from it differs. In the undisturbed cell, so does every cell set against it.
  assert.deepEqual(tampered((s) => { cell(s).by_seed.watched_inside_the_window.central[1] += 0.001; }), [`${at}: watched_inside_the_window`]);
  assert.deepEqual(tampered((s) => { cell(s).undisturbed_by_seed.watched_inside_the_window.central[1] += 0.001; }), [`${at}: watched_inside_the_window`]);
  const calmer = tampered((s) => { s.fleets[2].cells[0].by_seed.watched_over_the_run.decentralized[0] += 0.001; });
  assert.deepEqual(calmer, ['16 drones, no cut: watched_over_the_run', '16 drones, a cut of 240 s: watched_over_the_run', '16 drones, a cut of 600 s: watched_over_the_run']);
  // A measure the cell cannot have, the count of seeds, a reading, the timeline and what the pilot says of a fleet.
  assert.deepEqual(tampered((s) => { s.fleets[0].cells[0].measures.inside_the_window = s.fleets[0].cells[1].measures.inside_the_window; }), ['50 drones, no cut: inside_the_window']);
  assert.deepEqual(tampered((s) => { cell(s).seeds = [1, 60]; }), [`${at}: seeds`]);
  assert.deepEqual(tampered((s) => { s.readings.central_minus_each_for_itself += ' '; }), ['the reading of central_minus_each_for_itself']);
  assert.deepEqual(tampered((s) => { s.fleets[1].pilot.settled_by_the_latest_opening = false; }), ['24 drones: the pilot']);
  // The timeline typed over: it is not the pilot's, and the cells' windows are then not the timeline's.
  const moved = tampered((s) => { s.timeline.opening_s = 600; });
  assert.ok(moved.includes('the timeline') && moved.includes('50 drones: the cells'), `${moved}`);
  // Readings on another pilot's timeline than the one committed beside them.
  const other = JSON.parse(compactJson(uneven({ 24: SERIES[50], 12: SERIES[50] })));
  assert.ok(derivedMismatches(written(), other).includes('the timeline'));
  // The fleets out of order, and a fleet without its undisturbed cell.
  assert.ok(tampered((s) => { s.fleets.reverse(); }).includes('the fleets'));
  const short = tampered((s) => { s.fleets[0].cells.shift(); });
  assert.ok(short.includes('50 drones: the cells') && short.includes('the reading of decentralized_minus_central'), `${short}`);
});

test('a sample of runs is checked against the readings, value by value', () => {
  const s = JSON.parse(compactJson(study()));
  const [none, long] = sampleCells(EARLY);
  // The runs the readings were made from, on their first two seeds: nothing differs.
  assert.deepEqual(sampleMismatches(s, none, studyRuns(none, 2)), []);
  assert.deepEqual(sampleMismatches(s, long, studyRuns(long, 2), studyRuns(none, 2)), []);
  // A run that is not the file's: named by its cell, arm, seed and measure, with both values.
  const other = studyRuns(long, 2);
  other.each_for_itself[1].watched_by_10s[40] += 0.06;
  assert.deepEqual(sampleMismatches(s, long, other, studyRuns(none, 2)).map((line) => line.replace(/ \d\.\d+, and the readings have \d\.\d+$/, '')), [
    '12 drones, a cut of 600 s, each_for_itself, seed 2: by_seed watched_inside_the_window',
  ]);
  const custody = studyRuns(none, 2);
  custody.central[0].custody += 0.001;
  assert.match(sampleMismatches(s, none, custody)[0], /^12 drones, no cut, central, seed 1: by_seed over_the_run 0\.\d+, and the readings have 0\.\d+$/);
  // The undisturbed runs read over the cell's seconds are checked too.
  const calmer = studyRuns(none, 2);
  calmer.decentralized[0].custody_by_10s[100] += 0.3;
  assert.deepEqual(sampleMismatches(s, long, studyRuns(long, 2), calmer).map((line) => line.split(':')[1].split(' ').slice(1, 3).join(' ')), ['undisturbed_by_seed after_the_window']);
  // The runs of another cell are not this one's, and a cell the readings do not have is refused.
  assert.ok(sampleMismatches(s, long, studyRuns(cells(EARLY)[11 - 3], 2)).length > 0);
  assert.throws(() => sampleMismatches(s, { fleet: 20, cut_s: 0, window: null, run_s: 1500 }, studyRuns(none, 2)), /the readings have no cell of 20 drones, no cut/);
});

// The committed files, once each is written: the same checks `--derived` makes, with no run.
const committed = (file) => join(root, DIR, file);
test('the committed pilot is what its per-seed series give, and its chart is its chart', { skip: !existsSync(committed('pilot.json')) && 'no pilot is committed yet' }, () => {
  const pilot = read(`${DIR}/pilot.json`);
  assert.deepEqual(pilotMismatches(pilot), []);
  for (const [file, text] of chartFiles({ pilot })) assert.equal(readFileSync(committed(file), 'utf8'), text, file);
  // Its timeline is one the rule can give.
  const t = studyTimeline(pilot);
  assert.ok(t.opening_s % PILOT.multiple_s === 0 && t.opening_s >= PILOT.multiple_s && t.opening_s <= PILOT.latest_opening_s && t.run_s === t.opening_s + PILOT.beyond_the_opening_s);
});
test('the committed count of behaviour is what its per-seed counts give on the pilot\'s timeline, and holds no figure of custody', { skip: !existsSync(committed('behaviour.json')) && 'no count of behaviour is committed yet' }, () => {
  const behaviour = read(`${DIR}/behaviour.json`);
  assert.deepEqual(behaviourMismatches(behaviour, studyTimeline(read(`${DIR}/pilot.json`))), []);
  assert.deepEqual(keys(behaviour).filter((k) => /custody|watch|vehicle|picture|truth|held/i.test(k)), []);
  for (const arm of ARM_NAMES) for (const series of [behaviour.arms[arm].by_seed]) {
    // Every drone is on a slot, handing over or searching, at every sample of every seed.
    series.on_a_slot.forEach((run, i) => run.forEach((n, b) => assert.equal(n + series.handing_over[i][b] + series.searching[i][b], behaviour.cell.fleet)));
  }
});
test('the committed readings are what their per-seed values give on the pilot\'s timeline', { skip: !existsSync(committed('readings.json')) && 'the study has not been run' }, () => {
  const study = read(`${DIR}/readings.json`);
  assert.deepEqual(derivedMismatches(study, read(`${DIR}/pilot.json`)), []);
  assert.deepEqual(study.fleets.flatMap((f) => f.cells.map((c) => c.seeds)), Array.from({ length: 12 }, () => [1, SEEDS]));
});

// The committed pilot and count of behaviour are readings of one commit (`READ_ON`). Since the auction changed
// (v0.3.2) a run cannot make them again, so nothing may say that it has: `--check` refuses, and runs nothing.
test('the commit the pilot and the count of behaviour were read on is named, and the refusal says the file is that commit\'s reading', () => {
  assert.match(READ_ON, /^[0-9a-f]{40}$/);
  assert.deepEqual(CODE, ['crates', 'scenarios', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml']);
  for (const file of [`${DIR}/pilot.json`, `${DIR}/behaviour.json`]) {
    const why = notThisCodes(file);
    assert.ok(why.includes(`the code is no longer that of ${READ_ON}, which ${file} was read on`), why);
    assert.ok(why.includes('a reading of that commit and cannot be made again from this code'), why);
    // It points at the checks that still hold, which need no run, and at where a new pilot is defined.
    assert.ok(why.includes('--derived') && why.includes('tools/metrics/scarce-fleet.test.mjs') && why.includes('docs/specs/2026-11-23-scarce-fleet.md'), why);
  }
  assert.ok(notThisCodes('FILE', 'abc').startsWith('the code is no longer that of abc, which FILE was read on'));
  // Each file says of itself that it is "at the commit that holds this file", and names none: the tool does.
  for (const file of ['pilot.json', 'behaviour.json']) assert.ok(read(`${DIR}/${file}`).about.includes('at the commit that holds this file'), file);
});

const TOOL = join(root, 'tools/metrics/scarce-fleet.mjs');
const NO_RUN = 'scarce-fleet: a run would begin here, and SCARCE_FLEET_NO_RUN is set';
/// The tool's own stop, read in its source before the tool is ever started: it stands after the refusal and before the
/// build, which is the first thing a run does and the only build. A tool without it is not started by any test here.
function stopStands() {
  const source = readFileSync(TOOL, 'utf8');
  const [refusal, stop, build] = ["if (mode === '--pilot' || mode === '--behaviour') {", "if (process.env.SCARCE_FLEET_NO_RUN) fail('a run would begin here, and SCARCE_FLEET_NO_RUN is set');", "execFileSync('cargo', ['build'"].map((line) => source.indexOf(line));
  assert.ok(refusal > 0 && refusal < stop && stop < build, `the refusal at ${refusal}, the stop at ${stop}, the build at ${build}`);
  assert.equal(source.indexOf("execFileSync('cargo'"), build);
  assert.equal(source.indexOf('promisify(execFile)') > build, true);
}
/// The tool, asked for its refusals alone: with `SCARCE_FLEET_NO_RUN` set it builds and runs nothing, whatever a refusal
/// lets through, so no test here can make a run, write a file or print a reading.
const tool = (...args) => {
  stopStands();
  return spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', env: { ...process.env, SCARCE_FLEET_NO_RUN: '1' } });
};
/// Whether this checkout's code is still `READ_ON`'s: false wherever the auction has changed, and where the commit is
/// not to be had (a shallow clone), which the tool takes as changed code too.
const codeIsThatCommits = spawnSync('git', ['diff', '--quiet', READ_ON, '--', ...CODE], { cwd: root }).status === 0;

// Without --check the two modes write the file, and until the review of v0.3.2 only --check refused: a run on changed
// code would have put another behaviour's figures over the reading, and printed the pilot's on the way.
test('--pilot and --behaviour refuse before any run, with --check and without it, each naming its own file and the commit it is a reading of', { skip: codeIsThatCommits && 'the code is the commit\'s the files were read on' }, () => {
  for (const [mode, file] of [['--pilot', 'pilot.json'], ['--behaviour', 'behaviour.json']]) {
    for (const option of [[], ['--check']]) {
      const before = readFileSync(committed(file));
      const ran = tool(mode, ...option);
      const how = [mode, ...option].join(' ');
      assert.notEqual(ran.status, 0, how);
      assert.ok(ran.stderr.includes(`scarce-fleet: ${notThisCodes(`${DIR}/${file}`)}`), ran.stderr);
      // It is this refusal and not the tests' own stop: the mode ended before the line where a run begins.
      assert.ok(!ran.stderr.includes(NO_RUN), ran.stderr);
      // Nothing was built or run, nothing is written or called current or out of date, and the file is as it was.
      assert.equal(ran.stdout, '', how);
      assert.ok(!/wrote |is current|is out of date|Compiling|Finished/.test(ran.stderr), ran.stderr);
      assert.deepEqual(readFileSync(committed(file)), before, file);
    }
  }
});

test('the tests\' own stop holds where no refusal does: the study itself, asked for under SCARCE_FLEET_NO_RUN, builds and runs nothing', () => {
  for (const args of [[], ['--check'], ['--sample']]) {
    const ran = tool(...args);
    assert.notEqual(ran.status, 0, args.join(' '));
    assert.ok(ran.stderr.includes(NO_RUN), ran.stderr);
    assert.equal(ran.stdout, '', args.join(' '));
    assert.ok(!/Compiling|Finished|ran the pilot|wrote /.test(ran.stderr), ran.stderr);
  }
});

// The pilot and the count of behaviour are readings of `READ_ON` that no run can make again, and they are what the
// next addendum of the design note starts from. Their bytes, as committed: to change one is to make a new reading, on
// a commit named in `READ_ON`, and to say so in the note first.
const PILOT_SHA256 = '5dc78c7a04b15c1f026d169261012af283cf62efb2374d2bf97f43334440930c';
const BEHAVIOUR_SHA256 = '43ef5d4bf1bbb7fefa04fa5349467bafe45bd5d2b3da46ef8384486d4bd61a2d';

test('the committed pilot and count of behaviour are the readings as they were made: their bytes pinned', () => {
  for (const [file, sha] of [['pilot.json', PILOT_SHA256], ['behaviour.json', BEHAVIOUR_SHA256]]) {
    assert.equal(createHash('sha256').update(readFileSync(committed(file))).digest('hex'), sha, file);
  }
});
