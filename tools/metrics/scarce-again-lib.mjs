// The pure parts of tools/metrics/scarce-again.mjs (design note docs/specs/2026-11-23-scarce-fleet.md, its second
// addendum, which is the rule and was committed before this tool existed): the seeds, the cells and their scenarios,
// the runs of each step, what is taken of a run and nothing else of it, each rule of the addendum as one function that
// returns the addendum's words, the three files made whole from their runs, the check of each file against its own
// per-seed values, and the record of an interrupted run. The arms, the contrasts, a paired difference and a window's
// mean are the earlier studies', imported and never copied. Tested by tools/metrics/scarce-again.test.mjs (node --test).
import { paired, windowCustody } from './arms-lib.mjs';
import { CARGO_ELSEWHERE, clock, cutShort, isDigest, isShare, seedsOf } from './lead-replication-lib.mjs';
import { SCENARIO, STATION, VEHICLES, checkedCell, dutyCount } from './scarce-fleet-lib.mjs';
import { ARMS, ARM_NAMES, CONTRASTS, CONTROLLER_ARMS, DETECTABLE_SE, DT, FAMILIES, differences, undecided } from './why-decentralized-lib.mjs';

export { CARGO_ELSEWHERE, clock, cutShort, isDigest, isShare, seedsOf };

export const fail = (why) => {
  throw new Error(`scarce-again: ${why}`);
};

export const NOTE = 'docs/specs/2026-11-23-scarce-fleet.md';
export const ADDENDUM = `${NOTE}, "Second addendum: the family, fixed before the pilot is made again"`;
/// Where the three files are committed, and their names. A trial writes files of the same names under `TRIAL_DIR`.
export const DIR = 'docs/perf/scarce-fleet';
export const FILES = { before: 'before-the-run.json', reading: 'reading.json', spread: 'spread-values.json' };
/// Where everything else is written: the binary's copy, the cells' scenarios, the records of runs, a trial.
export const TARGET = 'target/scarce-again';
export const TRIAL_DIR = `${TARGET}/trial`;
/// The committed study the binary is held to before any run, and the family of it the guard runs.
export const STUDY = 'docs/perf/why-decentralized/sweep.json';
/// What must be as committed before anything is built, and again when the runs are made: the code, the scenarios, the
/// tools and their libs, the committed study the binary is held to, this study's own files, and cargo's configuration.
export const CODE_PATHS = ['crates', 'scenarios', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', 'tools/metrics', 'docs/perf/why-decentralized', DIR, '.cargo'];
/// The files that say what is taken of a run: the tool, its lib and the libs they read. A record of finished runs
/// names them by one SHA-256, and a record made by another form of them is refused.
export const TOOL_FILES = ['scarce-again.mjs', 'scarce-again-lib.mjs', 'scarce-fleet-lib.mjs', 'lead-replication-lib.mjs', 'why-decentralized-lib.mjs', 'arms-lib.mjs'].map((file) => `tools/metrics/${file}`);
/// The one thing that stops any mode from building or running, for the tool's own tests to set.
export const NO_RUN = 'SCARCE_AGAIN_NO_RUN';

const frozen = (x) => {
  if (x !== null && typeof x === 'object') Object.values(x).forEach(frozen);
  return Object.freeze(x);
};

/// The fleets (the addendum, "What is run"): the scarce range, and one dense reference, to the same twelve vehicles.
export const SCARCE = frozen([16, 14, 12]);
export const DENSE = 50;
export const FLEETS = frozen([...SCARCE, DENSE]);
/// The cut lasts this long, and a run this long again after it: a run is 1,200 s beyond the opening.
export const CUT_S = 600;
export const AFTER_S = 600;
/// The opening, and the one the pilot may move it to. The pilot runs long enough for either.
export const OPENINGS = frozen([1200, 1500]);
export const PILOT_RUN_S = 2700;
/// Two averages of the watch may differ by this much and the opening stands; by more and it does not.
export const OPENING_WITHIN = 0.02;
export const TICKS_PER_S = 1 / DT;

/// The seeds, first and last. Constants: no argument changes them.
/// - `before`: the pilot, the count and the spread.
/// - `scarce`: the scarce fleets; `scarce_extended`: the same if the spread's rule extends them, before any is run.
/// - `dense`: the dense reference, and at the undisturbed cells the two arms that are expected to be the central
///   arm's run. They are the scarce fleets' first seeds.
export const PLAN = frozen({ kind: 'the study', before: [4001, 4020], scarce: [5001, 5240], scarce_extended: [5001, 5480], dense: [5001, 5060] });
/// A trial's seeds, 1 to 4 in place of every range, in the same shape.
export const TRIAL = frozen({ kind: 'a trial', before: [1, 4], scarce: [1, 3], scarce_extended: [1, 4], dense: [1, 2] });
/// The numbers of seeds the spread's rule chooses between, for the scarce fleets.
export const SEED_COUNTS = frozen([240, 480]);
/// The guard (the addendum, "What may not be done"): every arm on these seeds of the committed study, with the station
/// lost to none of the fifty drones and to all of them.
export const GUARD = frozen({ family: 'how_many_lose_the_station', steps: [0, 50], seeds: [12, 33, 41, 55] });

const overlap = ([a, b], [c, d]) => a <= d && c <= b;
/// A plan is one of the two above, and sound: the dense seeds are the scarce fleets' first, the extension begins where
/// the scarce seeds do, the study's seeds are none a trial may run, and a trial's are 1 to 4.
export function checkPlan(plan) {
  if (plan !== PLAN && plan !== TRIAL) fail('the seeds are the study\'s or a trial\'s, and no others');
  const ranges = [plan.before, plan.scarce, plan.scarce_extended, plan.dense];
  for (const r of ranges) if (!(r.length === 2 && r.every(Number.isInteger) && r[0] >= 1 && r[1] > r[0])) fail(`${JSON.stringify(r)} is no range of seeds`);
  if (plan.dense[0] !== plan.scarce[0] || plan.dense[1] > plan.scarce[1]) fail('the dense reference\'s seeds are not the scarce fleets\' first');
  if (plan.scarce_extended[0] !== plan.scarce[0] || plan.scarce_extended[1] <= plan.scarce[1]) fail('the extension does not go on from the scarce fleets\' seeds');
  if (plan === PLAN && (overlap(plan.before, plan.scarce_extended) || ranges.some((r) => overlap(r, TRIAL.scarce_extended)))) fail('the study\'s seeds are not apart');
  if (plan === TRIAL && ranges.some((r) => r[1] > 4)) fail('a trial runs seeds 1 to 4 alone');
  return plan;
}

/// The scarce fleets' seeds for the number the spread's rule fixed, 240 or 480. In a trial the number names which of
/// the trial's two ranges stands for it.
export function scarceSeeds(plan, n) {
  checkPlan(plan);
  if (!SEED_COUNTS.includes(n)) fail(`${n} seeds: the scarce fleets run on ${SEED_COUNTS.join(' or ')}`);
  return n === SEED_COUNTS[0] ? plan.scarce : plan.scarce_extended;
}

export const MODES = ['reading', 'trial', 'guard', 'before', 'spread-again', 'verify', 'help'];
/// The tool's arguments. The run takes none, and nothing that would change a seed is taken by any mode.
export function parseArgs(argv) {
  const modes = 'the tool takes --trial, --guard, --before, --spread-again, --verify [FOLDER] or --help, and the run takes no argument';
  if (argv.length === 0) return { mode: 'reading', folder: null };
  const [flag, ...rest] = argv;
  if (['--trial', '--guard', '--before', '--spread-again', '--help'].includes(flag)) {
    if (rest.length > 0) fail(`unknown argument ${rest[0]}: ${flag} takes none. The seeds are constants of the tool`);
    return { mode: flag.slice(2), folder: null };
  }
  if (flag === '--verify') {
    if (rest.length > 1 || rest[0]?.startsWith('-')) fail(`unknown argument ${rest[rest.length - 1]}: --verify takes one folder, or none`);
    return { mode: 'verify', folder: rest[0] ?? null };
  }
  return fail(`unknown argument ${flag}: ${modes}`);
}

/// The one committed file a mode writes, if it writes one.
export const WRITES = frozen({ before: `${DIR}/${FILES.before}`, reading: `${DIR}/${FILES.reading}`, 'spread-again': `${DIR}/${FILES.spread}` });
/// Where a mode may write: under `TARGET`, and the one committed file that is the mode's besides. A trial, the guard
/// and --verify write to no committed file.
export const mayWrite = (mode, path) => (path.startsWith(`${TARGET}/`) && !path.split('/').includes('..')) || WRITES[mode] === path;

/// The window of a run whose cut opens at `openingS`, and the run's length.
export const windowOf = (openingS) => [openingS, openingS + CUT_S];
export const runLength = (openingS) => openingS + CUT_S + AFTER_S;
const checkOpening = (openingS) => (OPENINGS.includes(openingS) ? openingS : fail(`an opening of ${openingS} s: the addendum has ${OPENINGS.join(' or ')}`));

/// The eight cells at an opening: each fleet with no cut, which is its undisturbed cell, and each fleet with the cut.
export function cells(openingS) {
  checkOpening(openingS);
  return FLEETS.flatMap((fleet) => [false, true].map((cut) => ({ fleet, cut, run_s: runLength(openingS), window: cut ? windowOf(openingS) : null })));
}
/// The pilot's cells: each fleet with no cut, for the pilot's length.
export const pilotCells = () => FLEETS.map((fleet) => ({ fleet, cut: false, run_s: PILOT_RUN_S, window: null }));
/// A cell's name in a file's name and in a key.
export const cellKey = (cell) => `${cell.fleet}-${cell.window ? `cut-${cell.window[0]}-${cell.window[1]}` : 'no-cut'}-${cell.run_s}`;
export const cellName = (cell) => `${cell.fleet} drones, ${cell.window ? `the station lost from ${cell.window[0]} to ${cell.window[1]} s` : 'no cut'}, ${cell.run_s} s`;

/// The scenario of a cell: the committed Cut Off with three things changed and nothing else, the fleet's count, the
/// run's length and the cut, which is of the station's node alone. Built here, since the first family's builder knows
/// its own four fleets; held by the first family's check (`checkedCell`), which names the fields that may move.
/// `rebase` is prefixed to the terrain and roads paths, which are relative to the scenario's file.
export function cellScenario(scenario, cell, rebase = '') {
  const cuts = scenario.link_cuts;
  if (scenario.fleet?.count !== DENSE || scenario.vehicles?.count !== VEHICLES || scenario.channel !== 'radio' || !Array.isArray(cuts) || cuts.length !== 1) {
    fail(`${SCENARIO} is not the note's: ${DENSE} drones to ${VEHICLES} vehicles on the radio, with one cut`);
  }
  const { fleet, run_s: runS, window } = cell;
  if (!FLEETS.includes(fleet)) fail(`no fleet of ${fleet} drones`);
  if (!(Number.isInteger(runS) && runS > 0)) fail(`a run of ${runS} s`);
  if (window !== null && !(window.length === 2 && window.every(Number.isInteger) && window[0] > 0 && window[1] === window[0] + CUT_S && window[1] <= runS)) {
    fail(`a cut over ${window} s of a run of ${runS} s`);
  }
  const s = JSON.parse(JSON.stringify(scenario));
  s.fleet.count = fleet;
  s.duration_s = runS;
  s.link_cuts = window ? [{ nodes: [STATION], from_s: window[0], to_s: window[1] }] : [];
  s.terrain = rebase + s.terrain;
  s.roads = rebase + s.roads;
  return checkedCell(scenario, s, cell, rebase);
}

/// The family of the committed study the guard runs, and its two steps' keys.
export const guardFamily = () => FAMILIES.find((f) => f.key === GUARD.family) ?? fail(`the committed study has no family ${GUARD.family}`);
export const guardKey = (step) => `${GUARD.family}-${step}`;
/// The guard's runs: every arm, at both steps, on the four seeds.
export function guardRuns() {
  return GUARD.steps.flatMap((step) => ARM_NAMES.flatMap((arm) => GUARD.seeds.map((seed) => ({ kind: 'guard', step, arm, seed }))));
}
/// The custody and watch the committed study holds for one of the guard's runs.
export function held(study, run) {
  const points = study?.families?.find((f) => f.key === GUARD.family)?.points ?? fail(`${STUDY} has no family ${GUARD.family}`);
  const by = (points.find((p) => p.step === run.step) ?? fail(`${STUDY} has no step of ${run.step}`)).by_seed;
  const value = { custody: by?.custody?.[run.arm]?.[run.seed - 1], watched: by?.watched?.[run.arm]?.[run.seed - 1] };
  if (!isShare(value.custody) || !isShare(value.watched)) fail(`${STUDY} has no value for ${run.arm}, seed ${run.seed}, at ${run.step}`);
  return value;
}
/// The guard's runs, each with the `custody` and `watched` it gave, set against the committed study: each value that
/// differs, named, and how many runs were held.
export function heldMismatches(study, made) {
  const differ = [];
  for (const run of made) {
    const committed = held(study, run);
    for (const value of ['custody', 'watched']) {
      if (run[value] !== committed[value]) differ.push(`the station lost to ${run.step} of the fifty drones, ${run.arm}, seed ${run.seed}: ${value} ${run[value]}, and ${STUDY} has ${committed[value]}`);
    }
  }
  return { differ, checked: made.length };
}

/// The seeds an arm runs on at a cell of the reading (the addendum, "Which arms run where"): at the cut cells every
/// arm on every seed; at the undisturbed cells the decentralized and central arms on every seed, and the other two on
/// the dense reference's seeds only. The dense reference runs on its own seeds.
export function armSeeds(plan, n, fleet, cut, arm) {
  const all = fleet === DENSE ? plan.dense : scarceSeeds(plan, n);
  return cut || arm === 'decentralized' || arm === 'central' ? all : plan.dense;
}
/// The ends of the two partial runs of a scarce fleet's cut cell: the opening, and the window's end.
export const PARTIAL = ['the_opening', 'the_windows_end'];
export const partialTicks = (openingS, to) => (to === 'the_opening' ? openingS : openingS + CUT_S) * TICKS_PER_S;

/// One run, named: its kind, its cell, its arm and its seed, and for a partial run where it ends.
export const runKey = (r) => `${r.kind} ${r.fleet} ${r.cut ? 'cut' : 'no-cut'}${r.opening_s ? ` at ${r.opening_s}` : ''} ${r.arm} ${r.seed}${r.to ? ` to ${r.to}` : ''}`;

/// Every run of the reading at an opening: 5,160 runs and 5,760 partial ones on 240 seeds, 9,480 and 11,520 on 480.
export function readingRuns(plan, n, openingS) {
  checkOpening(openingS);
  const out = [];
  for (const fleet of FLEETS) {
    for (const cut of [false, true]) {
      for (const arm of ARM_NAMES) for (const seed of seedsOf(armSeeds(plan, n, fleet, cut, arm))) out.push({ kind: 'full', fleet, cut, opening_s: openingS, arm, seed });
    }
  }
  for (const fleet of SCARCE) {
    for (const arm of ARM_NAMES) {
      for (const seed of seedsOf(scarceSeeds(plan, n))) for (const to of PARTIAL) out.push({ kind: 'partial', fleet, cut: true, opening_s: openingS, arm, seed, to });
    }
  }
  return out;
}
/// The pilot's runs: the decentralized and central arms, no cut, at each fleet.
export function pilotRuns(plan) {
  checkPlan(plan);
  return FLEETS.flatMap((fleet) => ['decentralized', 'central'].flatMap((arm) => seedsOf(plan.before).map((seed) => ({ kind: 'pilot', fleet, cut: false, arm, seed }))));
}
/// The count's runs: at each scarce fleet's two cells, every arm; the run, its export, and at the cut cell the same
/// partial runs as the reading makes.
export function countRuns(plan, openingS) {
  checkPlan(plan);
  checkOpening(openingS);
  const out = [];
  for (const fleet of SCARCE) {
    for (const cut of [false, true]) {
      for (const arm of ARM_NAMES) {
        for (const seed of seedsOf(plan.before)) {
          out.push({ kind: 'count', fleet, cut, opening_s: openingS, arm, seed }, { kind: 'count-export', fleet, cut, opening_s: openingS, arm, seed });
          if (cut) for (const to of PARTIAL) out.push({ kind: 'count-partial', fleet, cut, opening_s: openingS, arm, seed, to });
        }
      }
    }
  }
  return out;
}
/// The spread's runs: every arm at each fleet's two cells, the fifty-drone fleet among them. `kind` is 'spread' before
/// the run, when nothing of them is kept, and 'spread-again' after the reading, when their values are committed.
export function spreadRuns(plan, openingS, kind = 'spread') {
  checkPlan(plan);
  checkOpening(openingS);
  return FLEETS.flatMap((fleet) => [false, true].flatMap((cut) => ARM_NAMES.flatMap((arm) => seedsOf(plan.before).map((seed) => ({ kind, fleet, cut, opening_s: openingS, arm, seed })))));
}
/// The cell a run is of: the pilot's at its own length, and any other's at its opening.
export const cellOf = (run) => (run.kind === 'pilot' ? pilotCells().find((c) => c.fleet === run.fleet) : cells(run.opening_s).find((c) => c.fleet === run.fleet && c.cut === run.cut)) ?? fail(`no cell of ${runKey(run)}`);

/// What a run is asked of `skein`: `run` with what the team watched, to its scenario's end or as far as `ticks`; or
/// `export-run`, a record every 10 s.
export const EVERY_TICKS = 100;
export const SAMPLE_S = EVERY_TICKS / TICKS_PER_S;
export function skeinArgs(path, run, out = null) {
  if (run.kind === 'count-export') return ['export-run', '--scenario', path, '--seed', String(run.seed), '--every', String(EVERY_TICKS), '--out', out ?? fail('an export without its file'), ...ARMS[run.arm].flags];
  return ['run', '--scenario', path, '--seed', String(run.seed), '--team-watch', 'true', ...(run.to ? ['--ticks', String(partialTicks(run.opening_s, run.to))] : []), ...ARMS[run.arm].flags];
}

/// A count: a whole number, none below zero.
export const isCount = (x) => Number.isInteger(x) && x >= 0;
const isSeries = (length, sound) => (x) => Array.isArray(x) && x.length === length && x.every(sound);
const mean = (xs) => xs.reduce((x, y) => x + y, 0) / xs.length;
/// A series' mean over the bins of (from, to] s, bin b covering (10b, 10b + 10] s (`windowCustody`, the study's).
export const spanMean = (series, span) => windowCustody(series, span, SAMPLE_S).mean;

/// The summary `skein run` printed, once it is shown to be the run asked for: its arm, its seed, its fleet and its
/// ticks, with a series of every 10 s of them and the truth's count over every tick. `ticks` is where the run ends.
function summaryOf(summary, run, ticks) {
  if (summary?.arm !== ARMS[run.arm].run || summary.seed !== run.seed) fail(`the run ${runKey(run)} is named ${summary?.arm}, seed ${summary?.seed}`);
  const bins = ticks / EVERY_TICKS;
  const e = summary.evaluation;
  const w = summary.team_watch;
  if (summary.drones !== run.fleet || summary.vehicles !== VEHICLES || summary.ticks !== ticks || e?.ticks !== ticks || e?.identity?.ticks !== ticks) fail(`the run ${runKey(run)} is not ${run.fleet} drones to ${VEHICLES} vehicles for ${ticks} ticks`);
  if (!w) fail(`the run ${runKey(run)} is without --team-watch true`);
  for (const [name, series] of [['custody_by_10s', e.custody_by_10s], ['watched_by_10s', w.watched_by_10s], ['without_order_by_10s', w.without_order_by_10s]]) {
    if (!isSeries(bins, isShare)(series)) fail(`the run ${runKey(run)} gave no ${name} of ${bins} shares`);
  }
  if (!Array.isArray(e.vehicles) || e.vehicles.length !== VEHICLES) fail(`the run ${runKey(run)} gave no ${VEHICLES} vehicles`);
  return { e, w };
}
/// The vehicles no drone had detected by `atS`, counted from each vehicle's first detection: none, or later than it.
/// A time is read in ticks, since it is a tick's number times the tick's length.
export function undetectedAt(vehicles, atS) {
  return vehicles.filter((v) => {
    const first = v.first_detection_s;
    if (first !== null && !(Number.isFinite(first) && first > 0)) fail('a first detection that is no time');
    return first === null || Math.round(first * TICKS_PER_S) > atS * TICKS_PER_S;
  }).length;
}
/// The truth's two totals of a run, each a running total over its ticks (the evaluator's identity count): the
/// vehicle-ticks with no drone on duty, a vehicle never attended included; and the drone-ticks on duty beyond a
/// vehicle's slots, a drone handing over included.
export const truthTotals = (e) => ({ unattended_vehicle_ticks: e.identity.unattended_vehicles?.episodes?.vehicle_ticks, beyond_slots_drone_ticks: e.identity.on_duty_beyond_slots?.drone_ticks });

/// What the reading keeps of a run, and nothing else of it: the digest that names it; custody in the operator's
/// picture and what the team watches, over the run and over each part of it by 10 s; the share of drone-time with no
/// live order; the vehicles undetected at the opening; the bytes; and the truth's totals over the run.
export const FULL = [
  ['digest', isDigest], ['custody', isShare], ['watched', isShare],
  ['custody_before_the_opening', isShare], ['custody_from_the_opening', isShare], ['custody_inside_the_window', isShare], ['custody_after_the_window', isShare],
  ['watched_before_the_opening', isShare], ['watched_inside_the_window', isShare],
  ['without_order', isShare], ['undetected_at_the_opening', isCount],
  ['bytes_per_drone_second', Number.isFinite], ['station_bytes_per_second', Number.isFinite],
  ['unattended_vehicle_ticks', isCount], ['beyond_slots_drone_ticks', isCount], ['duplicate_custody_over_30s', isCount], ['names_on_two_vehicles', isCount],
];
export function fullRun(summary, run, openingS) {
  const runS = runLength(openingS);
  const { e, w } = summaryOf(summary, run, runS * TICKS_PER_S);
  const window = windowOf(openingS);
  return {
    digest: summary.final_digest,
    custody: e.custody_fraction,
    watched: w.watched_fraction,
    custody_before_the_opening: spanMean(e.custody_by_10s, [0, openingS]),
    custody_from_the_opening: spanMean(e.custody_by_10s, [openingS, runS]),
    custody_inside_the_window: spanMean(e.custody_by_10s, window),
    custody_after_the_window: spanMean(e.custody_by_10s, [window[1], runS]),
    watched_before_the_opening: spanMean(w.watched_by_10s, [0, openingS]),
    watched_inside_the_window: spanMean(w.watched_by_10s, window),
    without_order: w.without_order_fraction,
    undetected_at_the_opening: undetectedAt(e.vehicles, openingS),
    bytes_per_drone_second: summary.metrics.bytes_sent / (summary.drones * runS),
    station_bytes_per_second: summary.metrics.bytes_by_node[0] / runS,
    ...truthTotals(e),
    duplicate_custody_over_30s: e.identity.duplicate_custody?.over_30s,
    names_on_two_vehicles: e.identity.names?.names_on_two_vehicles?.total,
  };
}
/// What the reading keeps of a partial run: its digest, its custody and its watch as far as it went, the share of
/// drone-time with no live order, and the truth's totals there.
export const PARTIAL_RUN = [['digest', isDigest], ['custody', isShare], ['watched', isShare], ['without_order', isShare], ['unattended_vehicle_ticks', isCount], ['beyond_slots_drone_ticks', isCount]];
export function partialRun(summary, run, openingS) {
  const { e, w } = summaryOf(summary, run, partialTicks(openingS, run.to));
  return { digest: summary.final_digest, custody: e.custody_fraction, watched: w.watched_fraction, without_order: w.without_order_fraction, ...truthTotals(e) };
}

/// What the pilot keeps of a run of the decentralized arm: its digest, what the team watched per 10 s, and the
/// vehicles no drone had detected when the cut would open, at either opening.
export const PILOT_RUN = [
  ['digest', isDigest], ['watched_by_10s', isSeries(PILOT_RUN_S / SAMPLE_S, isShare)],
  ['undetected_at_1200_s', isCount], ['undetected_at_1500_s', isCount],
];
/// What the pilot takes of a run. Of the central arm, the four averages the opening's check is made of, which are
/// held in memory until the check's differences are worked and are written nowhere, the record included.
export function pilotRun(summary, run) {
  const { e, w } = summaryOf(summary, run, PILOT_RUN_S * TICKS_PER_S);
  if (run.arm === 'central') return { spans: Object.fromEntries(OPENINGS.map((o) => [o, checkSpans(o).map((span) => spanMean(w.watched_by_10s, span))])) };
  if (run.arm !== 'decentralized') fail(`the pilot is the decentralized and central arms, and this run is ${run.arm}`);
  return { digest: summary.final_digest, watched_by_10s: w.watched_by_10s, undetected_at_1200_s: undetectedAt(e.vehicles, OPENINGS[0]), undetected_at_1500_s: undetectedAt(e.vehicles, OPENINGS[1]) };
}

/// The 10 s of the window in which the count asks that no drone hold a live order: from the one that begins 10 s
/// after the opening to the window's last. Bin b covers (10b, 10b + 10] s.
export const liveOrderBins = (openingS) => [openingS / SAMPLE_S + 1, (openingS + CUT_S) / SAMPLE_S];
/// What the count keeps of a run, and nothing else of it: its digest and the truth's total of drones on a vehicle
/// already fully held. No custody, no watch, and no count of the vehicles with no drone.
export const COUNT_RUN = [['digest', isDigest], ['beyond_slots_drone_ticks', isCount]];
export function countRun(summary, run, openingS) {
  const { e } = summaryOf(summary, run, runLength(openingS) * TICKS_PER_S);
  return { digest: summary.final_digest, beyond_slots_drone_ticks: truthTotals(e).beyond_slots_drone_ticks };
}
/// What the count keeps of a partial run: as far as the opening, the share of drone-time with no live order before it;
/// as far as the window's end, in how many of the window's 10 s (`liveOrderBins`) some drone held a live order.
export const COUNT_PARTIAL = {
  the_opening: [['digest', isDigest], ['beyond_slots_drone_ticks', isCount], ['without_order', isShare]],
  the_windows_end: [['digest', isDigest], ['beyond_slots_drone_ticks', isCount], ['ten_s_with_a_live_order', isCount]],
};
export function countPartial(summary, run, openingS) {
  const { e, w } = summaryOf(summary, run, partialTicks(openingS, run.to));
  const taken = { digest: summary.final_digest, beyond_slots_drone_ticks: truthTotals(e).beyond_slots_drone_ticks };
  if (run.to === 'the_opening') return { ...taken, without_order: w.without_order_fraction };
  const [from, to] = liveOrderBins(openingS);
  return { ...taken, ten_s_with_a_live_order: w.without_order_by_10s.slice(from, to).filter((share) => share !== 1).length };
}

/// The evaluator's rules, read from an export's own records, for where a doubled drone came from. No engine code
/// changes, so they are written again here, and each is the evaluator's:
/// - an estimate stands for the true vehicle nearest it over the ground, the lower id on a tie, when that vehicle is
///   at most 50 m away, and for none otherwise;
/// - a vehicle has two slots where its true position is in an area of priority 2 or more, and one otherwise;
/// - a drone is on duty on a vehicle when its duty is custody or hand-over and its own estimate of the track it holds
///   stands for that vehicle.
export const ON_VEHICLE_M = 50;
export const HIGH_PRIORITY = 2;
export function standsFor(vehicles, e, n) {
  let nearest = null;
  for (const v of vehicles) {
    const r2 = (v.e - e) * (v.e - e) + (v.n - n) * (v.n - n);
    if (nearest === null || r2 < nearest.r2) nearest = { r2, id: v.id };
  }
  return nearest !== null && Math.sqrt(nearest.r2) <= ON_VEHICLE_M ? nearest.id : null;
}
/// Whether a polygon of [e, n] points holds a point, as the mission's areas hold one (a ray to the east).
export function holds(polygon, e, n) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [a, b] = [polygon[i], polygon[j]];
    if ((a[1] > n) !== (b[1] > n) && e < a[0] + ((n - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) inside = !inside;
  }
  return inside;
}
export const trueSlots = (areas, e, n) => (areas.some((a) => a.priority >= HIGH_PRIORITY && holds(a.polygon, e, n)) ? 2 : 1);

/// How a drone on a vehicle already fully held came there (the addendum): by capture if at the sample before it held
/// the same slot on another vehicle; from a search if it had no duty; and where the addendum names neither, another
/// way. Of the drones on one vehicle, those beyond its slots are the ones that came later by the 10 s samples. Where
/// drones within the slots and beyond them came in one sample, the samples do not say which is beyond: if they all
/// came the same way, that is how the one beyond came, whichever it is; if not, it is not told apart.
export const CAME = ['by_capture', 'from_a_search', 'another_way', 'not_told_apart'];
export function cameHow(before, now) {
  if (before === undefined) return 'another_way';
  if (before.duty === null) return 'from_a_search';
  const same = before.duty.track.join(':') === now.duty.track.join(':') && before.duty.slot === now.duty.slot;
  return same && before.vehicle !== null && before.vehicle !== now.vehicle ? 'by_capture' : 'another_way';
}

/// One run's count from its export (`skein export-run --every 100`), given as its parsed lines: the header, the tick
/// records and the end record. Of a record, its tick, its vehicles' true positions and its drones' ids and duties
/// are read, and nothing of the operator's picture. The export must be the run asked for.
/// - `on_a_slot`, `handing_over`, `searching`: the drones by their own duties, at each 10 s.
/// - `came`: over the run's samples and over the window's, the drone-samples on a vehicle already fully held, by how
///   each such drone came there (`CAME`).
/// - `listed`: each drone that goes from a search to a slot inside the window, as [drone, second], kept of the
///   controller alone.
export function exportCount(lines, run, openingS) {
  const [header, ...rest] = lines;
  const end = rest.pop();
  const runS = runLength(openingS);
  const samples = runS / SAMPLE_S;
  if (header?.type !== 'header' || end?.type !== 'end') fail(`the export of ${runKey(run)} is without its header or its end record`);
  if ((header.arm ?? undefined) !== ARMS[run.arm].run || header.seed !== run.seed) fail(`the export is of "${header.arm}", seed ${header.seed}, not of ${runKey(run)}`);
  if (header.drones?.length !== run.fleet || header.vehicles?.length !== VEHICLES || header.ticks !== runS * TICKS_PER_S || header.every !== EVERY_TICKS || rest.length !== samples || end.records !== samples) {
    fail(`the export of ${runKey(run)} is not ${run.fleet} drones for ${runS} s, a record every ${SAMPLE_S} s`);
  }
  if (!Array.isArray(header.areas) || !header.areas.every((a) => Number.isFinite(a.priority) && Array.isArray(a.polygon))) fail(`the export of ${runKey(run)} is without its areas`);
  const [from, to] = windowOf(openingS);
  const duties = { on_a_slot: [], handing_over: [], searching: [] };
  const came = { over_the_run: Object.fromEntries(CAME.map((k) => [k, 0])), inside_the_window: Object.fromEntries(CAME.map((k) => [k, 0])) };
  const lists = run.cut && run.arm === 'controller_alone';
  const listed = [];
  /// Each drone at the sample before: its duty, the vehicle its estimate stood for, and since which sample it has been
  /// on duty on that vehicle, with how it came.
  let last = new Map();
  rest.forEach((record, i) => {
    const second = (i + 1) * SAMPLE_S;
    if (record.type !== 'tick' || record.tick !== (i + 1) * EVERY_TICKS || record.drones?.length !== run.fleet || record.vehicles?.length !== VEHICLES) fail(`the export of ${runKey(run)}: record ${i + 1} is not tick ${(i + 1) * EVERY_TICKS}`);
    const inside = second > from && second <= to;
    const c = dutyCount(record.drones, header.params.sensor.max_range_m);
    for (const k of Object.keys(duties)) duties[k].push(c[k]);
    const now = new Map();
    const on = new Map();
    for (const d of record.drones) {
      const before = last.get(d.id);
      const duty = d.duty === null ? null : { kind: d.duty.kind, track: d.duty.track, slot: d.duty.slot };
      const vehicle = d.duty === null || d.duty.e === null || d.duty.n === null ? null : standsFor(record.vehicles, d.duty.e, d.duty.n);
      const state = { duty, vehicle };
      if (vehicle !== null) {
        const stays = i > 0 && before !== undefined && before.vehicle === vehicle;
        state.since = stays ? before.since : i;
        state.how = stays ? before.how : cameHow(i === 0 ? undefined : before, state);
        on.set(vehicle, [...(on.get(vehicle) ?? []), state]);
      }
      if (lists && inside && i > 0 && before?.duty === null && duty?.kind === 'custody') listed.push([d.id, second]);
      now.set(d.id, state);
    }
    for (const [vehicle, drones] of on) {
      const v = record.vehicles.find((x) => x.id === vehicle);
      const slots = trueSlots(header.areas, v.e, v.n);
      if (drones.length <= slots) continue;
      const order = [...drones].sort((a, b) => a.since - b.since);
      // The drones that came in the sample the last one within the slots came in: if they came in more than one way,
      // those of them beyond the slots are not told apart.
      const together = order.filter((d) => d.since === order[slots - 1].since);
      const oneWay = together.every((d) => d.how === together[0].how);
      for (const d of order.slice(slots)) {
        const how = d.since > order[slots - 1].since || oneWay ? d.how : 'not_told_apart';
        came.over_the_run[how] += 1;
        if (inside) came.inside_the_window[how] += 1;
      }
    }
    last = now;
  });
  return { digest: end.final_digest, ...duties, came, listed };
}
const isCame = (x) => x !== null && typeof x === 'object' && JSON.stringify(Object.keys(x)) === JSON.stringify(CAME) && Object.values(x).every(isCount);
/// What the count keeps of an export of a run of `fleet` drones at an opening.
export const countExportShape = (fleet, openingS) => {
  const samples = runLength(openingS) / SAMPLE_S;
  const duty = isSeries(samples, (x) => isCount(x) && x <= fleet);
  const second = (x) => Number.isInteger(x) && x > openingS && x <= openingS + CUT_S;
  return [
    ['digest', isDigest], ['on_a_slot', duty], ['handing_over', duty], ['searching', duty],
    ['came', (x) => x !== null && typeof x === 'object' && JSON.stringify(Object.keys(x)) === '["over_the_run","inside_the_window"]' && isCame(x.over_the_run) && isCame(x.inside_the_window)],
    ['listed', (x) => Array.isArray(x) && x.every((d) => Array.isArray(d) && d.length === 2 && Number.isInteger(d[0]) && d[0] >= 1 && d[0] <= fleet && second(d[1]))],
  ];
};

/// What the spread takes of a run: custody in the operator's picture over the run, which question 1's claim reads at
/// an undisturbed cell, and what the team watches inside the window, which the other three read at a cut cell. Before
/// the run these are held in memory and written nowhere. After the reading they are committed, each with its digest.
export const SPREAD_RUN = [['digest', isDigest], ['custody', isShare], ['watched_inside_the_window', isShare]];
export function spreadRun(summary, run, openingS) {
  const { e, w } = summaryOf(summary, run, runLength(openingS) * TICKS_PER_S);
  return { digest: summary.final_digest, custody: e.custody_fraction, watched_inside_the_window: spanMean(w.watched_by_10s, windowOf(openingS)) };
}

/// What a kind of run is taken as, field by field, each with what it must be. `null` for a kind of which nothing is
/// kept: the pilot's central arm and the spread before the run.
export function shapeOf(run) {
  if (run.kind === 'full') return FULL;
  if (run.kind === 'partial') return PARTIAL_RUN;
  if (run.kind === 'pilot') return run.arm === 'decentralized' ? PILOT_RUN : null;
  if (run.kind === 'count') return COUNT_RUN;
  if (run.kind === 'count-partial') return COUNT_PARTIAL[run.to] ?? fail(`no partial run to ${run.to}`);
  if (run.kind === 'count-export') return countExportShape(run.fleet, run.opening_s);
  if (run.kind === 'spread-again') return SPREAD_RUN;
  if (run.kind === 'spread') return null;
  return fail(`no kind of run ${run.kind}`);
}
/// What the two kinds that are kept nowhere must be while they are held in memory.
export const CENTRAL_PILOT = [['spans', (x) => x !== null && typeof x === 'object' && OPENINGS.every((o) => Array.isArray(x[o]) && x[o].length === 2 && x[o].every(isShare))]];
export const soundOf = (run) => shapeOf(run) ?? (run.kind === 'spread' ? SPREAD_RUN : CENTRAL_PILOT);
/// Whether a kind of run is written to the record of finished runs. What the addendum lets nothing be written of is
/// made again after an interruption: the pilot's central arm, of which only the check's differences are written, and
/// the spread before the run, of which only standard deviations and counts of zeros are.
export const recorded = (run) => shapeOf(run) !== null;
/// What is taken of a run of any kind: of `skein run`'s summary, parsed, or of an export's lines, parsed.
export function taken(run, raw) {
  if (run.kind === 'full') return fullRun(raw, run, run.opening_s);
  if (run.kind === 'partial') return partialRun(raw, run, run.opening_s);
  if (run.kind === 'pilot') return pilotRun(raw, run);
  if (run.kind === 'count') return countRun(raw, run, run.opening_s);
  if (run.kind === 'count-partial') return countPartial(raw, run, run.opening_s);
  if (run.kind === 'count-export') return exportCount(raw, run, run.opening_s);
  if (run.kind === 'spread' || run.kind === 'spread-again') return spreadRun(raw, run, run.opening_s);
  return fail(`no kind of run ${run.kind}`);
}
/// Which of a run's values cannot be taken, by name and never by value: none, for a run that can be. A value with a
/// field the kind does not have cannot be taken either.
export function unsound(value, shape) {
  const names = shape.map(([name]) => name);
  const out = shape.filter(([name, sound]) => !sound(value?.[name])).map(([name]) => name);
  if (value !== null && typeof value === 'object') out.push(...Object.keys(value).filter((name) => !names.includes(name)).map((name) => `${name} (no field of the kind)`));
  return out;
}

/// The sample standard deviation of values, n − 1 below the line, by the arithmetic of the studies' paired difference:
/// over the root of n it is that difference's standard error, to the last digit.
export function standardDeviation(values) {
  if (!Array.isArray(values) || values.length < 2 || !values.every(Number.isFinite)) fail('no standard deviation of fewer than two values, or of a value that is none');
  const m = values.reduce((x, y) => x + y, 0) / values.length;
  return Math.sqrt(values.reduce((x, y) => x + (y - m) * (y - m), 0) / (values.length - 1));
}
export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}
/// A figure of per-seed values, each already a difference: its mean, its standard error (the sample standard
/// deviation over the root of n, by the studies' `paired`), the count of seeds, the seeds lower, equal and higher, and
/// the median. It carries no verdict: only a claim is said to be shown.
export function figure(values) {
  if (!Array.isArray(values) || values.length < 2 || !values.every(Number.isFinite)) fail('no figure of fewer than two seeds, or of a value that is none');
  const d = paired(values.map((value, seed) => ({ seed, value })), values.map((_, seed) => ({ seed, value: 0 })));
  return { mean: d.mean, standard_error: d.standard_error, n: values.length, seeds_lower: d.seeds_lower, seeds_equal: d.seeds_equal, seeds_higher: d.seeds_higher, median: median(values) };
}
/// A figure where there are seeds enough for one, and `null` where there are fewer than two.
export const figureOrNone = (values) => (values.length < 2 ? null : figure(values));
/// On which side of zero a figure is beyond two of its standard errors, or 'no'. A mean at exactly two is not beyond.
export const SIDES = ['below zero', 'no', 'above zero'];
export function beyondTwo(f) {
  if (!(Number.isFinite(f?.mean) && Number.isFinite(f.standard_error) && f.standard_error >= 0)) fail(`no figure: ${f?.mean} ± ${f?.standard_error}`);
  return undecided(f) ? 'no' : f.mean > 0 ? 'above zero' : 'below zero';
}
/// Whether a claim is shown: beyond two of its standard errors, above zero or below. The word is the four claims'.
export const SHOWN = { 'above zero': 'shown above zero', 'below zero': 'shown below zero', no: 'not shown' };
export const shown = (f) => SHOWN[beyondTwo(f)];
/// The smallest difference a figure's seeds could have shown: 2.8 of its standard errors.
export const couldShow = (f) => DETECTABLE_SE * f.standard_error;
/// What n seeds could show of a claim whose per-seed values have this standard deviation: 2.8 of the standard errors
/// n such values have, by the arithmetic of `couldShow`, so that the two agree to the last digit on the same seeds.
export const couldShowAt = (deviation, n) => DETECTABLE_SE * (deviation / Math.sqrt(n));

/// The four claims (the addendum, "The questions, the measure each rests on, and the rule for an answer"), each with
/// its contrast, the measure it rests on, the kind of cell, and the size named for it before the run.
export const CLAIMS = frozen([
  {
    key: 'question_1',
    question: 'Where the fleet is scarce, does the decentralized team hold more than the central arm?',
    contrast: 'decentralized_minus_central',
    rests_on: 'custody in the operator\'s picture, against the truth, over the run, at each scarce fleet\'s undisturbed cell',
    cut: false,
    field: 'custody',
    size: 0.005,
  },
  {
    key: 'question_2',
    question: 'What does a drone\'s own initiative buy when no order reaches it?',
    contrast: 'each_for_itself_minus_controller_alone',
    rests_on: 'what the team itself watches inside the window, at each scarce fleet\'s cut cell',
    cut: true,
    field: 'watched_inside_the_window',
    size: 0.01,
  },
  {
    key: 'question_3',
    question: 'What does coordinating among themselves buy beyond that?',
    contrast: 'central_minus_each_for_itself',
    rests_on: 'what the team itself watches inside the window, at each scarce fleet\'s cut cell',
    cut: true,
    field: 'watched_inside_the_window',
    size: 0.01,
  },
  {
    key: 'question_4',
    question: 'With the station lost, does the auction hold more than drones that keep the task they were given?',
    contrast: 'central_minus_controller_alone',
    rests_on: 'what the team itself watches inside the window, at each scarce fleet\'s cut cell',
    cut: true,
    field: 'watched_inside_the_window',
    size: 0.01 / 2,
  },
]);
export const CLAIM_KEYS = CLAIMS.map((c) => c.key);
/// One point of the watch: the size question 4's difference from fifty drones is read against.
export const ONE_POINT = 0.01;

/// One claim a question: for each seed the contrast is taken at each of the three scarce fleets and the three are
/// averaged. `byFleet[fleet]` is the contrast's per-seed values at that fleet, all on the same seeds.
export function pooled(byFleet) {
  const [a, b, c] = SCARCE.map((fleet) => byFleet[fleet] ?? fail(`no contrast at ${fleet} drones`));
  if (a.length !== b.length || a.length !== c.length) fail('the three fleets are not on the same seeds');
  return a.map((x, i) => (x + b[i] + c[i]) / SCARCE.length);
}
const minus = (a, b) => (a.length === b.length ? a.map((x, i) => x - b[i]) : fail('unpaired seeds'));

/// The rule between fleets: no sentence says a contrast is larger at one fleet than at another, or there at one and
/// not at another, unless the per-seed difference between those two fleets' contrasts is beyond two of its standard
/// errors. Twelve drones less sixteen is given for every claim, and the other two pairs beside it.
export const FLEET_PAIRS = frozen([['twelve_less_sixteen', 12, 16], ['twelve_less_fourteen', 12, 14], ['fourteen_less_sixteen', 14, 16]]);
export const maySayTheFleetsDiffer = (side) => side !== 'no';
export function betweenFleets(byFleet) {
  return Object.fromEntries(FLEET_PAIRS.map(([name, a, b]) => {
    const f = figure(minus(byFleet[a], byFleet[b]));
    return [name, { ...f, a_sentence_may_say_the_two_fleets_differ: maySayTheFleetsDiffer(beyondTwo(f)) }];
  }));
}

/// The addendum's four outcomes, each question for itself, and the two ways a question has not one answer.
export const OUTCOMES = ['shown above zero', 'shown below zero', 'not shown', 'not one answer'];
export const NOT_ONE_ANSWER = { range: 'not one answer across the scarce range', measures: 'not one answer by its two measures' };
/// Not one answer across the scarce range: two fleets' own contrasts beyond two standard errors on opposite sides.
/// `sides` is each scarce fleet's own contrast's side (`beyondTwo`).
export const acrossTheScarceRange = (sides) => sides.includes('above zero') && sides.includes('below zero');
/// Not one answer by its two measures: only when the watch's contrast and the truth's count's are each beyond two of
/// their standard errors, on opposite sides. Where one is beyond two and the other is not, the outcome is the watch's.
export const byItsTwoMeasures = (watch, truth) => (watch === 'above zero' && truth === 'below zero') || (watch === 'below zero' && truth === 'above zero');
/// A question's outcome: shown above zero, shown below zero, not shown, or not one answer, with why it is not one.
/// `claim` is the pooled claim's side, `fleets` each scarce fleet's own, and `truth` the side of the truth's count's
/// contrast, `null` for the question that rests on custody and has no second measure.
export function outcomeOf(claim, fleets, truth = null) {
  if (!SIDES.includes(claim) || fleets.length !== SCARCE.length || !fleets.every((s) => SIDES.includes(s)) || (truth !== null && !SIDES.includes(truth))) fail('no sides to read an outcome from');
  const why = [...(acrossTheScarceRange(fleets) ? [NOT_ONE_ANSWER.range] : []), ...(truth !== null && byItsTwoMeasures(claim, truth) ? [NOT_ONE_ANSWER.measures] : [])];
  return { outcome: why.length > 0 ? 'not one answer' : SHOWN[claim], not_one_answer: why };
}

/// Whether scarcity is the reason is read by a rule: no sentence says a contrast is there, or is larger, where the
/// fleet is scarce and not at fifty drones unless each seed's pooled scarce value less the same seed's value at fifty
/// drones is beyond two of its standard errors. `side` is that difference's.
export const maySayLargerWhereScarce = (side) => side === 'above zero';

/// The search inside the window: the rest (the seeds in which some vehicle had not been detected by the opening at
/// some scarce fleet) carry a claim when its contrast over them is beyond two of its standard errors and over the
/// other seeds is not. `rest` and `detected` are the two contrasts' sides, `null` where a part has fewer than two
/// seeds and so no contrast. Where the rest's is beyond two and the others have none, the addendum does not say.
export const REST = {
  yes: 'the rest carry the claim: it is the search that each for itself gives up, and it is not called custody coordinated',
  no: 'the rest do not carry the claim',
  unsaid: 'cannot be said: the contrast over the rest is beyond two of its standard errors, and fewer than two seeds are left for the other',
};
export function theRestCarryTheClaim(rest, detected) {
  if (rest === null || rest === 'no') return REST.no;
  if (detected === null) return REST.unsaid;
  return detected === 'no' ? REST.yes : REST.no;
}

/// Beside question 1, three sentences, each by its rule. `fromTheOpening`, `beforeTheOpening` and `watch` are the
/// sides of decentralized less central by custody from the opening to the end, by custody before the opening, and by
/// what the team itself watches over the run; `claim` is the claim's own side.
/// - The documents say the controller allocates better only if its lead holds from the opening on: that is a leave to
///   say it, which the tool gives or withholds, and no sentence the tool says.
/// - A lead before the opening is said to be in the search.
/// - A lead in the picture where the watch's contrast over the run is within two standard errors is said to be in
///   what reaches the station.
export const BESIDE_ONE = {
  search: 'a lead before the opening is in the search',
  station: 'a lead in the picture is in what reaches the station',
};
export function besideQuestionOne({ claim, fromTheOpening, beforeTheOpening, watch }) {
  for (const side of [claim, fromTheOpening, beforeTheOpening, watch]) if (!SIDES.includes(side)) fail('no side to read beside question 1');
  return {
    the_documents_may_say_the_controller_allocates_better: fromTheOpening === 'below zero',
    said: [
      ...(beforeTheOpening === 'below zero' ? [BESIDE_ONE.search] : []),
      ...(claim === 'below zero' && watch === 'no' ? [BESIDE_ONE.station] : []),
    ],
  };
}

/// The window's three contrasts, read together. `q3` and `q4` are those questions' outcomes; `q2BelowByTheWatch` is
/// whether question 2 is below zero beyond two standard errors by the watch, whatever its outcome is called.
/// - No sentence says the auction matters with the station lost unless questions 3 and 4 are both shown above zero.
/// - If question 4 is shown above zero and question 3 is not, the central arm holds more than the controller alone,
///   and this is not shown to be the auction's doing rather than a drone's own initiative.
/// - If question 2 is below zero by the watch, question 3 is reported as what the auction recovers of what acting
///   alone costs.
export const TOGETHER = {
  not_the_auctions: 'the central arm holds more than the controller alone, and this is not shown to be the auction\'s doing rather than a drone\'s own initiative',
  recovers: 'question 3 is reported as what the auction recovers of what acting alone costs',
};
export function readTogether({ q3, q4, q2BelowByTheWatch }) {
  if (!OUTCOMES.includes(q3) || !OUTCOMES.includes(q4) || typeof q2BelowByTheWatch !== 'boolean') fail('no outcomes to read together');
  return {
    a_sentence_may_say_the_auction_matters_with_the_station_lost: q3 === 'shown above zero' && q4 === 'shown above zero',
    said: [...(q4 === 'shown above zero' && q3 !== 'shown above zero' ? [TOGETHER.not_the_auctions] : []), ...(q2BelowByTheWatch ? [TOGETHER.recovers] : [])],
  };
}

/// What counts against the auction: question 4 not shown or shown below zero, or question 3 shown below zero, in each
/// case where the run's own seeds could have shown the size named. An outcome of not one answer, and a not shown where
/// the seeds could not have shown that size, count for and against nothing. `q3` and `q4` are each
/// `{ outcome, could }`, `could` being whether the run's own seeds could have shown the question's size.
/// Of a claim shown below zero by seeds that could not have shown its size the addendum says neither: that is said
/// as it is, and counts neither way here.
export const STANDS = {
  against: 'counts against the auction',
  nothing: 'counts for and against nothing',
  not_against: 'does not count against the auction',
  unsaid: 'the addendum does not say: shown below zero, where the run\'s own seeds could not have shown the size named',
};
export const AGAINST_THE_AUCTION = 'with the station lost to a scarce fleet, the auction is not shown to hold more than drones that keep the task they were given';
export function againstTheAuction({ q3, q4 }) {
  for (const q of [q3, q4]) if (!OUTCOMES.includes(q?.outcome) || typeof q.could !== 'boolean') fail('no outcome to read against the auction');
  const stands = (q, alone) => {
    if (q.outcome === 'not one answer') return STANDS.nothing;
    if (q.outcome === 'shown above zero') return STANDS.not_against;
    if (q.outcome === 'not shown') return !q.could ? STANDS.nothing : alone ? STANDS.against : STANDS.not_against;
    return q.could ? STANDS.against : STANDS.unsaid;
  };
  const [three, four] = [stands(q3, false), stands(q4, true)];
  const against = three === STANDS.against || four === STANDS.against;
  return { question_3: three, question_4: four, counts_against_the_auction: against, said: against ? AGAINST_THE_AUCTION : null };
}

/// What counts against scarcity being the reason: question 4's difference from fifty drones not beyond two standard
/// errors above zero, where sixty seeds could have shown one point. Where they could not, the study cannot tell
/// whether scarcity is the reason at that size. `side` is the difference's, and `could` whether its seeds could have
/// shown one point. What counts against a reason does not say the reason is not one: the words keep to the addendum's,
/// that this counts against it, and that if scarcity is not the reason it takes a task that changes.
export const SCARCITY = {
  against:
    'question 4\'s difference from fifty drones is not beyond two of its standard errors above zero, where its seeds could have shown one point: ' +
    'that counts against scarcity being the reason, and if scarcity is not the reason it takes a task that changes, which is the next slice',
  cannot_tell: 'the study cannot tell whether scarcity is the reason at that size',
};
export function againstScarcity({ side, could }) {
  if (!SIDES.includes(side) || typeof could !== 'boolean') fail('no difference to read against scarcity');
  if (side === 'above zero') return { counts_against_scarcity: false, said: null };
  return could ? { counts_against_scarcity: true, said: SCARCITY.against } : { counts_against_scarcity: false, said: SCARCITY.cannot_tell };
}

/// The spans the opening's check sets against each other: the 300 s before an opening, and the 600 s after it.
export const checkSpans = (openingS) => [[openingS - 300, openingS], [openingS, openingS + CUT_S]];
/// Whether a check holds: at no fleet in either arm do the two averages differ by more than 0.02.
export const checkHolds = (differences) => differences.every((d) => (Number.isFinite(d) && d >= 0 ? !(d > OPENING_WITHIN) : fail('a difference that is none')));
/// The opening rule and its fallback: 1,200 s; if the two averages differ by more than 0.02 in either arm at any
/// fleet, 1,500 s, checked in the same way; and if that fails as well, the family is not run. `first` and `second`
/// are whether each check holds, `second` being `null` where the first holds and the second is never made.
export const OPENING_WORDS = {
  first: 'the opening is 1,200 s',
  second: 'the opening is 1,500 s: at 1,200 s the two averages differ by more than 0.02 in an arm at a fleet',
  none: 'the family is not run and a third addendum says why: both checks of the opening fail',
};
export function openingRule(first, second) {
  if (typeof first !== 'boolean' || (first ? second !== null : typeof second !== 'boolean')) fail('the second check is made when the first fails, and only then');
  if (first) return { opening_s: OPENINGS[0], said: OPENING_WORDS.first };
  return second ? { opening_s: OPENINGS[1], said: OPENING_WORDS.second } : { opening_s: null, said: OPENING_WORDS.none };
}

/// The count's three answers.
export const ANSWERS = {
  one: 'On each seed, the three arms with a controller end their runs as far as the opening on one digest.',
  two: 'Inside the window, in every 10 s from the one that begins 10 s after the opening, no drone of an arm with a controller holds a live order.',
  three: 'At each scarce fleet, as the mean over the seeds, the decentralized and central arms over the run at the undisturbed cell, and the central arm inside the window at the cut cell, each carry no more than 0.2 of a drone a tick on a vehicle already fully held.',
};
/// 1. If the three arms differ at the opening on more than three of the runs, orders are not reaching a scarce fleet.
export const MAY_DIFFER = 3;
export const NOT_REACHING = 'orders are not reaching a scarce fleet';
export const answerOne = (differ) => (isCount(differ) ? { answer: differ > MAY_DIFFER ? 'no' : 'yes', said: differ > MAY_DIFFER ? NOT_REACHING : null } : fail('no count of runs that differ'));
/// 2. `withALiveOrder` is the 10 s, summed over the three arms, the fleets and the seeds, in which a drone held one.
export const answerTwo = (withALiveOrder) => (isCount(withALiveOrder) ? { answer: withALiveOrder === 0 ? 'yes' : 'no' } : fail('no count of 10 s'));
/// 3. Each figure is a mean over seeds of drone-ticks beyond a vehicle's slots, a tick: `drone_ticks` summed over the
/// seeds, of `seeds` runs of `ticks` each. No more than 0.2: worked in whole numbers, so that 0.2 itself is not more.
export const MAY_CARRY = 0.2;
export const carriesTooMany = ({ drone_ticks: total, seeds, ticks }) => (isCount(total) && seeds > 0 && ticks > 0 ? 5 * total > seeds * ticks : fail('no total of drone-ticks'));
export const answerThree = (figures) => ({ answer: figures.some(carriesTooMany) ? 'no' : 'yes' });

/// The size rule: what 240 seeds could show is worked for each of the four claims. If it is more than the claim's size
/// at any of the four, the scarce fleets run on 480 seeds. If 480 seeds could not show its size at a claim either,
/// that claim is said, before the run, to be beyond this study at that size. `deviations` is each claim's standard
/// deviation over the spread's seeds, by its key.
export const BEYOND = 'beyond this study at that size';
export function sizeRule(deviations) {
  const could = CLAIMS.map((c) => {
    const d = deviations[c.key];
    if (!(Number.isFinite(d) && d >= 0)) fail(`no standard deviation of ${c.key}`);
    return { key: c.key, size: c.size, at: SEED_COUNTS.map((n) => couldShowAt(d, n)) };
  });
  const n = could.some((c) => c.at[0] > c.size) ? SEED_COUNTS[1] : SEED_COUNTS[0];
  return { n, beyond_this_study: could.filter((c) => c.at[1] > c.size).map((c) => c.key) };
}

/// A date as a file carries it.
export const isDate = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
const hex = (n, x) => typeof x === 'string' && new RegExp(`^[0-9a-f]{${n}}$`).test(x);
const mapValues = (object, f) => Object.fromEntries(Object.entries(object).map(([k, v]) => [k, f(v, k)]));
const armsOf = (arms, f) => Object.fromEntries(arms.map((arm) => [arm, f(arm)]));
const fleetsOf = (fleets, f) => Object.fromEntries(fleets.map((fleet) => [fleet, f(fleet)]));
const planOf = (kind) => [PLAN, TRIAL].find((p) => p.kind === kind);
/// The guard as a file records it: each run with the values the committed study holds, and the run's own digest.
const guardBlock = (guard) => ({
  rule:
    `Before any run the binary gave ${STUDY}'s custody and watch in every arm on seeds ${GUARD.seeds.join(', ')}, with ` +
    `the station lost to none of the fifty drones and to all of them (${GUARD.family}, steps ${GUARD.steps.join(' and ')}).`,
  held: guard.map((g) => ({ step: g.step, arm: g.arm, seed: g.seed, custody: g.custody, watched: g.watched, digest: g.digest })),
});
/// What every file says of its making. `made` is what only the making knows: the `date`, the `commit`, the binary's
/// SHA-256, the `guard`'s runs with the values they gave, and how many runs were `reused` from a record.
const madeBlock = (plan, made) => ({
  addendum: ADDENDUM,
  kind: plan.kind,
  date: made.date,
  commit: made.commit,
  binary_sha256: made.binary,
  arms: armsOf(ARM_NAMES, (arm) => ARMS[arm].flags.join(' ') || '(the scenario as written)'),
});
/// What no file can make again, checked for its form; and the guard's values, held to the committed study.
function madeMismatches(about, study, runs) {
  const out = [];
  if (!hex(40, about?.commit)) out.push('about.commit: not a commit');
  if (!hex(64, about?.binary_sha256)) out.push('about.binary_sha256: not a binary\'s SHA-256');
  if (!isDate(about?.date)) out.push('about.date: not a date');
  if (!(isCount(about?.runs?.reused) && about.runs.reused <= runs)) out.push('about.runs.reused: not a count of the runs');
  const guard = guardRuns().map((g) => ({ step: g.step, arm: g.arm, seed: g.seed, ...held(study, g) }));
  const got = Array.isArray(about?.guard?.held) ? about.guard.held : [];
  const recorded_ = got.map((g) => ({ step: g?.step, arm: g?.arm, seed: g?.seed, custody: g?.custody, watched: g?.watched }));
  if (JSON.stringify(recorded_) !== JSON.stringify(guard) || !got.every((g) => isDigest(g?.digest))) out.push('about.guard.held: not the guard\'s runs with the values the committed study holds');
  return out;
}
const WHY = 'not what its per-seed values and the plan give';
const say = (where) => `${where || 'the file'}: ${WHY}`;

/// The pilot's part of the file before the run.
/// - `decentralized(fleet, seed)`: that run as the pilot keeps it (`PILOT_RUN`).
/// - `central`: by opening, the central arm's difference at each fleet, the second opening's `null` where the first
///   check holds: of the central arm the check's differences and nothing else.
/// A check's difference is how far apart the two averages are, with no sign: what the rule reads.
function openingCheck(runs, central, openingS) {
  const [before, after] = checkSpans(openingS);
  const dec = fleetsOf(FLEETS, (fleet) => {
    const [a, b] = [before, after].map((span) => mean(runs[fleet].map((r) => spanMean(r.watched_by_10s, span))));
    return { before: a, after: b, difference: Math.abs(b - a) };
  });
  const cen = fleetsOf(FLEETS, (fleet) => {
    const d = central?.[openingS]?.[fleet];
    return { difference: Number.isFinite(d) && d >= 0 ? d : fail(`the pilot is without the central arm's difference at ${fleet} drones, for an opening of ${openingS} s`) };
  });
  const holds = checkHolds([...FLEETS.map((f) => dec[f].difference), ...FLEETS.map((f) => cen[f].difference)]);
  return { opening_s: openingS, before_s: before, after_s: after, may_differ_by: OPENING_WITHIN, decentralized: dec, central: cen, holds };
}
/// The central arm's part of the pilot, from its runs' averages (`pilotRun`'s `spans`), which are then let go: at each
/// fleet, how far apart the two averages of the first opening's check are; and the second opening's only where the
/// first check fails, since of the central arm the checks' differences are written and nothing else.
/// `spans(fleet, seed)` is that run's averages by opening.
export function centralDifferences(plan, decentralized, spans) {
  const seeds = seedsOf(plan.before);
  const at = (openingS) => fleetsOf(FLEETS, (fleet) => {
    const [a, b] = [0, 1].map((k) => mean(seeds.map((seed) => spans(fleet, seed)[openingS][k])));
    return Math.abs(b - a);
  });
  const first = { [OPENINGS[0]]: at(OPENINGS[0]) };
  const runs = fleetsOf(FLEETS, (fleet) => seeds.map((seed) => decentralized(fleet, seed)));
  return openingCheck(runs, first, OPENINGS[0]).holds ? first : { ...first, [OPENINGS[1]]: at(OPENINGS[1]) };
}
export function pilotFigures(plan, { decentralized, central }) {
  const seeds = seedsOf(plan.before);
  const runs = fleetsOf(FLEETS, (fleet) => seeds.map((seed) => decentralized(fleet, seed)));
  const check = (openingS) => openingCheck(runs, central, openingS);
  const first = check(OPENINGS[0]);
  const second = first.holds ? null : check(OPENINGS[1]);
  if (first.holds && central?.[OPENINGS[1]] != null) fail('the second check of the opening is made only when the first fails: of the central arm nothing else is written');
  const rule = openingRule(first.holds, second && second.holds);
  const openingS = rule.opening_s;
  return {
    what:
      `With no cut, at each fleet, for ${PILOT_RUN_S} s, the decentralized and central arms. checks: what the team watches, ` +
      'averaged over the seeds for the 300 s before an opening and for the 600 s after it; difference is how far apart the ' +
      `two averages are, and a check holds when none is more than ${OPENING_WITHIN} in either arm at any fleet. Of the ` +
      'central arm the differences are written and nothing else. state describes each fleet in the decentralized arm from ' +
      'the opening to 1,200 s beyond it, and changes nothing.',
    run_s: PILOT_RUN_S,
    seeds: plan.before,
    checks: second ? [first, second] : [first],
    opening_s: openingS,
    said: rule.said,
    fleets: FLEETS.map((fleet) => {
      const state = () => {
        const watch = runs[fleet].map((r) => spanMean(r.watched_by_10s, [openingS, openingS + CUT_S + AFTER_S]));
        return {
          from_s: openingS,
          to_s: openingS + CUT_S + AFTER_S,
          watch_by_seed: watch,
          mean: mean(watch),
          seeds_at_0_99_or_above: watch.filter((w) => w >= 0.99).length,
          seeds_under_0_75: watch.filter((w) => w < 0.75).length,
          seeds_with_a_vehicle_undetected_at_the_opening: seeds.filter((_, i) => runs[fleet][i][`undetected_at_${openingS}_s`] > 0),
        };
      };
      return {
        fleet,
        state: openingS === null ? null : state(),
        by_seed: Object.fromEntries(PILOT_RUN.map(([name]) => [name, runs[fleet].map((r) => r[name])])),
      };
    }),
  };
}

/// The spans of a run the count's duties are summed over, each (from, to] in seconds.
export const countSpans = (openingS) => ({ the_300_s_before_the_opening: [openingS - 300, openingS], inside_the_window: windowOf(openingS), after_the_window: [openingS + CUT_S, runLength(openingS)] });
const DUTIES = ['on_a_slot', 'handing_over', 'searching'];
const overSpan = (series, [from, to]) => series.slice(from / SAMPLE_S, to / SAMPLE_S);

/// What the count holds of one arm at one cell on one seed, from the values of its runs: the run's total, its
/// export's duties, and at a cut cell its two partial runs. An export is of the run: their digests are one.
/// `value(run)` is what was taken of that run.
export const countOf = (openingS, value) => (fleet, cut, arm, seed) => {
  const of = { fleet, cut, opening_s: openingS, arm, seed };
  const [whole, exported] = [value({ kind: 'count', ...of }), value({ kind: 'count-export', ...of })];
  if (whole.digest !== exported.digest) fail(`${runKey({ kind: 'count', ...of })}: its export ends on another digest, and is not the run`);
  return {
    ...exported,
    beyond_slots_drone_ticks: whole.beyond_slots_drone_ticks,
    ...(cut ? Object.fromEntries(PARTIAL.map((to) => [`at_${to}`, value({ kind: 'count-partial', ...of, to })])) : {}),
  };
};
/// The count's part of the file before the run, at an opening. `run(fleet, cut, arm, seed)` is what the count keeps
/// of that run, its export and, at a cut cell, its two partial runs, as one value:
/// `{ digest, beyond_slots_drone_ticks, on_a_slot, handing_over, searching, came, listed?, at_the_opening?,
/// at_the_windows_end? }`. It holds duties and the truth's count of drones on a vehicle already fully held, and no
/// custody, no watch and no count of the vehicles with no drone.
export function countFigures(plan, openingS, run) {
  checkOpening(openingS);
  const seeds = seedsOf(plan.before);
  const runS = runLength(openingS);
  const [ticks, windowTicks, samples] = [runS * TICKS_PER_S, CUT_S * TICKS_PER_S, runS / SAMPLE_S];
  const spans = countSpans(openingS);
  const got = (fleet, cut, arm) => seeds.map((seed) => run(fleet, cut, arm, seed));
  const sum = (xs) => xs.reduce((x, y) => x + y, 0);
  const cell = (fleet, cut) => armsOf(ARM_NAMES, (arm) => {
    const runs = got(fleet, cut, arm);
    const inside = cut ? runs.map((r) => r.at_the_windows_end.beyond_slots_drone_ticks - r.at_the_opening.beyond_slots_drone_ticks) : null;
    if (inside && inside.some((x) => x < 0)) fail(`${fleet} drones, ${arm}: a running total that fell`);
    const cameMean = (span, n) => Object.fromEntries(CAME.map((k) => [k, sum(runs.map((r) => r.came[span][k])) / (seeds.length * n)]));
    return {
      duties: mapValues(spans, (span) => Object.fromEntries(DUTIES.map((k) => [k, mean(runs.flatMap((r) => overSpan(r[k], span)))]))),
      on_a_vehicle_already_fully_held: {
        a_tick_over_the_run: sum(runs.map((r) => r.beyond_slots_drone_ticks)) / (seeds.length * ticks),
        a_tick_inside_the_window: inside && sum(inside) / (seeds.length * windowTicks),
        how_each_came_a_sample_over_the_run: cameMean('over_the_run', samples),
        how_each_came_a_sample_inside_the_window: cameMean('inside_the_window', CUT_S / SAMPLE_S),
      },
      without_live_order_before_the_opening: cut ? mean(runs.map((r) => r.at_the_opening.without_order)) : null,
      by_seed: {
        digest: runs.map((r) => r.digest),
        beyond_slots_drone_ticks: runs.map((r) => r.beyond_slots_drone_ticks),
        ...Object.fromEntries(DUTIES.map((k) => [k, runs.map((r) => r[k])])),
        came_over_the_run: Object.fromEntries(CAME.map((k) => [k, runs.map((r) => r.came.over_the_run[k])])),
        came_inside_the_window: Object.fromEntries(CAME.map((k) => [k, runs.map((r) => r.came.inside_the_window[k])])),
        ...(cut ? {
          at_the_opening: Object.fromEntries(COUNT_PARTIAL.the_opening.map(([name]) => [name, runs.map((r) => r.at_the_opening[name])])),
          at_the_windows_end: Object.fromEntries(COUNT_PARTIAL.the_windows_end.map(([name]) => [name, runs.map((r) => r.at_the_windows_end[name])])),
        } : {}),
        ...(cut && arm === 'controller_alone' ? { from_a_search_to_a_slot_inside_the_window: runs.map((r) => r.listed) } : {}),
      },
    };
  });
  const fleets = SCARCE.map((fleet) => ({ fleet, undisturbed: cell(fleet, false), cut: cell(fleet, true) }));
  // 1. The three arms with a controller as far as the opening, on one digest or not, a fleet and a seed at a time.
  const differing = fleets.flatMap((f) => seeds.filter((_, i) => new Set(CONTROLLER_ARMS.map((arm) => f.cut[arm].by_seed.at_the_opening.digest[i])).size > 1).map((seed) => ({ fleet: f.fleet, seed })));
  // 2. The 10 s of the window, after its first, in which a drone of an arm with a controller held a live order.
  const withALiveOrder = sum(fleets.flatMap((f) => CONTROLLER_ARMS.flatMap((arm) => f.cut[arm].by_seed.at_the_windows_end.ten_s_with_a_live_order)));
  // 3. The three figures a fleet, each a mean over the seeds of drones a tick on a vehicle already fully held.
  const carried = fleets.flatMap((f) => [
    { fleet: f.fleet, arm: 'decentralized', over: 'the run at the undisturbed cell', drone_ticks: sum(f.undisturbed.decentralized.by_seed.beyond_slots_drone_ticks), seeds: seeds.length, ticks },
    { fleet: f.fleet, arm: 'central', over: 'the run at the undisturbed cell', drone_ticks: sum(f.undisturbed.central.by_seed.beyond_slots_drone_ticks), seeds: seeds.length, ticks },
    {
      fleet: f.fleet,
      arm: 'central',
      over: 'the window at the cut cell',
      drone_ticks: sum(f.cut.central.by_seed.at_the_windows_end.beyond_slots_drone_ticks) - sum(f.cut.central.by_seed.at_the_opening.beyond_slots_drone_ticks),
      seeds: seeds.length,
      ticks: windowTicks,
    },
  ]);
  const answers = {
    one: {
      asked: ANSWERS.one,
      runs: SCARCE.length * seeds.length,
      differ: differing.length,
      may_differ: MAY_DIFFER,
      differing,
      ...answerOne(differing.length),
      beside_it_with_no_rule: { without_live_order_before_the_opening: Object.fromEntries(fleets.map((f) => [f.fleet, armsOf(ARM_NAMES, (arm) => f.cut[arm].without_live_order_before_the_opening)])) },
    },
    two: {
      asked: ANSWERS.two,
      ten_s_with_a_live_order: withALiveOrder,
      ...answerTwo(withALiveOrder),
      listed_with_no_rule: {
        what: 'each drone of the controller alone that goes from a search to a slot inside the window, as [drone, second], a list a seed',
        drones: sum(fleets.flatMap((f) => f.cut.controller_alone.by_seed.from_a_search_to_a_slot_inside_the_window.map((l) => l.length))),
      },
    },
    three: {
      asked: ANSWERS.three,
      may_carry: MAY_CARRY,
      carried: carried.map((c) => ({ ...c, a_tick: c.drone_ticks / (c.seeds * c.ticks), more_than_may_be_carried: carriesTooMany(c) })),
      ...answerThree(carried),
    },
  };
  const yes = Object.values(answers).every((a) => a.answer === 'yes');
  return {
    what:
      'What each arm does, at each scarce fleet\'s two cells, counted before any run of the study. duties: every 10 s, by ' +
      'the drones\' own duties as skein export-run writes them, how many are on a slot, handing over and searching, as ' +
      'means over each span\'s samples and the seeds, a sample at second s in a span (from, to] where from < s ≤ to. ' +
      'on_a_vehicle_already_fully_held: against the truth, the drones on duty beyond their vehicle\'s slots, a drone ' +
      'handing over included: a tick, from the evaluator\'s running total over the run, and inside the window from the ' +
      'totals of the two partial runs; and at the 10 s samples, how each such drone came there: by capture if at the ' +
      'sample before it held the same slot on another vehicle, from a search if it had no duty, another way where the ' +
      'addendum names neither, and not told apart where it came in the same sample as a drone within the slots that came ' +
      'another way than it did. The count ' +
      'reads no custody and no watch, and leaves out the truth\'s count of vehicles with no drone on them. Duties and ' +
      'drones on a vehicle already fully held come close to saying how many vehicles go without a drone under each arm.',
    seeds: plan.before,
    opening_s: openingS,
    window_s: windowOf(openingS),
    run_s: runS,
    spans_s: spans,
    fleets,
    answers,
    every_answer_is_yes: yes,
    said: yes ? null : 'the family is not run and a third addendum says why: an answer of the count is no',
  };
}

/// One figure of the spread: of per-seed values, their standard deviation and how many are exactly zero, and nothing
/// else: no mean, no sign and no seed's value.
export const spreadOf = (values) => ({ standard_deviation: standardDeviation(values), exactly_zero: values.filter((x) => x === 0).length });
/// Each claim's per-seed values on the spread's seeds: the pooled claim, each fleet's own contrast, the fifty-drone
/// fleet's among them, and the difference from fifty drones, pooled and at each scarce fleet.
/// `value(fleet, cut, arm, seed)` is what the spread takes of that run (`SPREAD_RUN`).
export function spreadValues(plan, value) {
  const seeds = seedsOf(plan.before);
  return Object.fromEntries(CLAIMS.map((c) => {
    const [a, b] = CONTRASTS[c.contrast];
    const at = (fleet) => seeds.map((seed) => value(fleet, c.cut, a, seed)[c.field] - value(fleet, c.cut, b, seed)[c.field]);
    const fleets = fleetsOf(FLEETS, at);
    const pool = pooled(fleets);
    return [c.key, { pooled: pool, fleets, less_fifty: { pooled: minus(pool, fleets[DENSE]), fleets: fleetsOf(SCARCE, (fleet) => minus(fleets[fleet], fleets[DENSE])) } }];
  }));
}
/// The spread as it is written before the run: each list of per-seed values as its standard deviation and its count
/// of zeros (`spreadOf`).
export const spreadDeviations = (values) => mapValues(values, (c) => ({
  pooled: spreadOf(c.pooled),
  fleets: mapValues(c.fleets, spreadOf),
  less_fifty: { pooled: spreadOf(c.less_fifty.pooled), fleets: mapValues(c.less_fifty.fleets, spreadOf) },
}));
const isSpreadOf = (x, n) => x !== null && typeof x === 'object' && Number.isFinite(x.standard_deviation) && x.standard_deviation >= 0 && isCount(x.exactly_zero) && x.exactly_zero <= n;

/// The spread's part of the file before the run: `deviations` is `spreadDeviations` of the spread's values. For each
/// claim, what 240 and 480 seeds could show of it and what sixty could show of its difference from fifty drones; then
/// the number of seeds, by the size rule.
export function spreadFigures(plan, deviations) {
  const n = plan.before[1] - plan.before[0] + 1;
  const sixty = PLAN.dense[1] - PLAN.dense[0] + 1;
  const claims = Object.fromEntries(CLAIMS.map((c) => {
    const d = deviations?.[c.key];
    const sound = isSpreadOf(d?.pooled, n) && FLEETS.every((f) => isSpreadOf(d.fleets?.[f], n)) && isSpreadOf(d.less_fifty?.pooled, n) && SCARCE.every((f) => isSpreadOf(d.less_fifty.fleets?.[f], n));
    if (!sound) fail(`the spread is without ${c.key}'s standard deviations`);
    const at = SEED_COUNTS.map((seeds) => couldShowAt(d.pooled.standard_deviation, seeds));
    const difference = couldShowAt(d.less_fifty.pooled.standard_deviation, sixty);
    return [c.key, {
      size: c.size,
      pooled: { standard_deviation: d.pooled.standard_deviation, exactly_zero: d.pooled.exactly_zero },
      fleets: fleetsOf(FLEETS, (f) => ({ standard_deviation: d.fleets[f].standard_deviation, exactly_zero: d.fleets[f].exactly_zero })),
      less_fifty: {
        pooled: { standard_deviation: d.less_fifty.pooled.standard_deviation, exactly_zero: d.less_fifty.pooled.exactly_zero },
        fleets: fleetsOf(SCARCE, (f) => ({ standard_deviation: d.less_fifty.fleets[f].standard_deviation, exactly_zero: d.less_fifty.fleets[f].exactly_zero })),
      },
      what_240_seeds_could_show: at[0],
      what_480_seeds_could_show: at[1],
      what_sixty_seeds_could_show_of_the_difference_from_fifty: difference,
    }];
  }));
  const rule = sizeRule(mapValues(claims, (c) => c.pooled.standard_deviation));
  const four = claims.question_4.what_sixty_seeds_could_show_of_the_difference_from_fifty;
  return {
    what:
      'What the run could show. For each claim and for each claim\'s difference from fifty drones, each seed\'s value was ' +
      'computed and only the standard deviation of the values and how many are exactly zero are written, pooled over ' +
      'the scarce fleets and at each fleet: no mean, no sign and no seed\'s value. A standard deviation of twenty values ' +
      'is a rough figure, rougher where most are zero. What n seeds could show is ' +
      `${DETECTABLE_SE} times the standard deviation over the root of n.`,
    seeds: plan.before,
    values: n,
    claims,
    seeds_rule: {
      asked: 'If what 240 seeds could show is more than the claim\'s size at any of the four, the scarce fleets run on 480 seeds.',
      n: rule.n,
      scarce_seeds: scarceSeeds(plan, rule.n),
      beyond_this_study: rule.beyond_this_study,
      said: rule.beyond_this_study.length > 0 ? `${rule.beyond_this_study.join(', ')}: ${BEYOND}` : null,
    },
    scarcity: {
      asked: 'If what sixty seeds could show of question 4\'s difference from fifty drones is more than one point, the documents say the study cannot tell whether scarcity is the reason at that size.',
      one_point: ONE_POINT,
      what_sixty_seeds_could_show: four,
      said: four > ONE_POINT ? SCARCITY.cannot_tell : null,
    },
  };
}

/// The file before the run, whole. A step that stops the family is written as it came, and no later step is made:
/// the count is `null` where the pilot leaves no opening, and the spread where an answer of the count is no. A trial
/// makes every step whatever stops the family, so that the whole tool is tried, on the first opening where the pilot
/// leaves none; `decision` says what would have stopped the study.
/// - `pilot`: `{ decentralized(fleet, seed), central }` (`pilotFigures`).
/// - `count(fleet, cut, arm, seed)` (`countFigures`), or `null`.
/// - `spread`: `spreadDeviations` of the spread's values, or `null`.
/// - `made`: the date, the commit, the binary's SHA-256, the guard's runs, the runs reused.
export function beforeFigures({ plan, pilot, count, spread, made }) {
  checkPlan(plan);
  const trial = plan === TRIAL;
  const p = pilotFigures(plan, pilot);
  const openingS = p.opening_s ?? (trial ? OPENINGS[0] : null);
  if ((openingS === null) !== (count === null)) fail(openingS === null ? 'the pilot leaves no opening, and no later step is made' : 'the pilot leaves an opening, and the count is not made');
  const c = count === null ? null : countFigures(plan, openingS, count);
  const goesOn = c !== null && (c.every_answer_is_yes || trial);
  if (goesOn !== (spread !== null)) fail(goesOn ? 'the count lets the family run, and the spread is not made' : 'an answer of the count is no, and no later step is made');
  const s = spread === null ? null : spreadFigures(plan, spread);
  const stoppedBy = p.opening_s === null ? 'the pilot' : c.every_answer_is_yes ? null : 'the count';
  const runs = { pilot: pilotRuns(plan).length, count: c === null ? 0 : countRuns(plan, openingS).length, spread: s === null ? 0 : spreadRuns(plan, openingS).length };
  return {
    about: {
      what:
        `${trial ? 'A TRIAL of the tool on seeds 1 to 4: no pilot, no count and no spread of the study, and no figure here is one. A trial makes every step whatever would stop the study. ' : ''}` +
        'The pilot, the count and the spread of the scarce-fleet study, made before its run, in that order, by one ' +
        `binary, each on the opening the pilot leaves, from tools/metrics/scarce-again.mjs; the rule is ${ADDENDUM}, ` +
        'written before the tool existed. A cell is the committed Cut Off with three things changed and nothing else: ' +
        `the fleet's count (${FLEETS.join(', ')}, to the same ${VEHICLES} vehicles), the run's length, and the cut, which is ` +
        `between the station and every drone for ${CUT_S} s from the opening. Little may be written of these seeds ` +
        'before the run, and each part says what it holds. A step that stops the family is written as it came, and no ' +
        'later step is made. decision is what the run takes from this file: whether the family may run, the opening and ' +
        'the scarce fleets\' seeds. runs.reused is how many runs were taken from the record of an interrupted call and ' +
        'not made again, which changes no figure.',
      ...madeBlock(plan, made),
      seeds: plan.before,
      runs: { ...runs, total: runs.pilot + runs.count + runs.spread, reused: made.reused },
      guard: guardBlock(made.guard),
    },
    pilot: p,
    count: c,
    spread: s,
    decision: {
      the_family_may_run: stoppedBy === null,
      stopped_by: stoppedBy,
      a_trial_goes_on_all_the_same: trial,
      opening_s: openingS,
      seeds: s === null ? null : s.seeds_rule.n,
      scarce_seeds: s === null ? null : s.seeds_rule.scarce_seeds,
      dense_seeds: plan.dense,
      beyond_this_study: s === null ? null : s.seeds_rule.beyond_this_study,
    },
  };
}

const lists = (where, by, names, n) => {
  for (const name of names) if (!Array.isArray(by?.[name]) || by[name].length !== n) fail(`${where}.${name}: not ${n} runs' ${name}, a seed each`);
};
const checked = (where, value, shape) => {
  const wrong = unsound(value, shape);
  return wrong.length === 0 ? value : fail(`${where}: no ${wrong.join(', ')} that can be taken`);
};
/// The runs a file before the run holds, read back by its plan's seeds: what `beforeFigures` is made from again.
function beforeRuns(file, plan) {
  const seeds = seedsOf(plan.before);
  const n = seeds.length;
  const at = (seed) => seed - plan.before[0];
  if (!Array.isArray(file.pilot?.fleets) || file.pilot.fleets.length !== FLEETS.length) fail('pilot.fleets: not the four fleets');
  const pilotOf = (fleet) => {
    const i = FLEETS.indexOf(fleet);
    if (file.pilot.fleets[i]?.fleet !== fleet) fail(`pilot.fleets[${i}]: not ${fleet} drones`);
    lists(`pilot.fleets[${i}].by_seed`, file.pilot.fleets[i].by_seed, PILOT_RUN.map(([name]) => name), n);
    return file.pilot.fleets[i].by_seed;
  };
  const checks = Array.isArray(file.pilot.checks) ? file.pilot.checks : fail('pilot.checks: not a list');
  const central = Object.fromEntries(checks.map((check) => [check?.opening_s, fleetsOf(FLEETS, (fleet) => check?.central?.[fleet]?.difference)]));
  const pilot = {
    decentralized: (fleet, seed) => {
      const by = pilotOf(fleet);
      return checked(`pilot, ${fleet} drones, seed ${seed}`, Object.fromEntries(PILOT_RUN.map(([name]) => [name, by[name][at(seed)]])), PILOT_RUN);
    },
    central,
  };
  let count = null;
  if (file.count !== null && file.count !== undefined) {
    const openingS = file.count.opening_s;
    checkOpening(openingS);
    if (!Array.isArray(file.count.fleets) || file.count.fleets.length !== SCARCE.length) fail('count.fleets: not the three scarce fleets');
    count = (fleet, cut, arm, seed) => {
      const i = SCARCE.indexOf(fleet);
      if (file.count.fleets[i]?.fleet !== fleet) fail(`count.fleets[${i}]: not ${fleet} drones`);
      const where = `count.fleets[${i}].${cut ? 'cut' : 'undisturbed'}.${arm}.by_seed`;
      const by = file.count.fleets[i][cut ? 'cut' : 'undisturbed']?.[arm]?.by_seed;
      lists(where, by, ['digest', 'beyond_slots_drone_ticks', ...DUTIES], n);
      for (const span of ['came_over_the_run', 'came_inside_the_window']) lists(`${where}.${span}`, by[span], CAME, n);
      const k = at(seed);
      const came = (span) => Object.fromEntries(CAME.map((name) => [name, by[span][name][k]]));
      const listed = cut && arm === 'controller_alone';
      if (listed) lists(where, by, ['from_a_search_to_a_slot_inside_the_window'], n);
      const value = { ...Object.fromEntries(['digest', ...DUTIES].map((name) => [name, by[name][k]])), came: { over_the_run: came('came_over_the_run'), inside_the_window: came('came_inside_the_window') }, listed: listed ? by.from_a_search_to_a_slot_inside_the_window[k] : [] };
      checked(`${where}, seed ${seed}`, value, countExportShape(fleet, openingS));
      const out = { ...value, ...checked(`${where}, seed ${seed}`, { digest: by.digest[k], beyond_slots_drone_ticks: by.beyond_slots_drone_ticks[k] }, COUNT_RUN) };
      if (cut) {
        for (const to of PARTIAL) {
          const shape = COUNT_PARTIAL[to];
          lists(`${where}.at_${to}`, by[`at_${to}`], shape.map(([name]) => name), n);
          out[`at_${to}`] = checked(`${where}.at_${to}, seed ${seed}`, Object.fromEntries(shape.map(([name]) => [name, by[`at_${to}`][name][k]])), shape);
        }
      }
      return out;
    };
  }
  const spread = file.spread === null || file.spread === undefined ? null : file.spread.claims;
  return { pilot, count, spread };
}

/// A file before the run checked against itself, with no run: the whole of it is made again from the values it holds,
/// by the seeds of the plan it says it is, and compared: every average, every difference and every check; the
/// opening; the count's means and its three answers; what the seeds could show; the number of seeds; and the
/// decision. A field the tool does not write is found, and so is one it writes that is not there. What no file can
/// make again is checked for its form, and the guard's values are held to the committed study. `study` asks for the
/// study's file, and refuses a trial's. Returns where the file differs, an empty list where it does not.
export function beforeMismatches(file, { study, real = false }) {
  const plan = planOf(file?.about?.kind);
  if (!plan) return ['about.kind: neither the study\'s nor a trial\'s'];
  if (real && plan !== PLAN) return ['about.kind: a trial\'s, and not the study\'s'];
  let again;
  try {
    const guard = Array.isArray(file.about.guard?.held) ? file.about.guard.held : fail('about.guard.held: not a list');
    again = beforeFigures({ plan, ...beforeRuns(file, plan), made: { date: file.about.date, commit: file.about.commit, binary: file.about.binary_sha256, guard, reused: file.about.runs?.reused } });
  } catch (error) {
    return [error.message.replace(/^(scarce-again|scarce-fleet|arms|why-decentralized): /, '')];
  }
  return [...differences(file, JSON.parse(JSON.stringify(again))).map(say), ...madeMismatches(file.about, study, again.about.runs.total)];
}

/// What the run takes from the file before it: the opening and the number of seeds. The study's run asks that the
/// family may run; a trial goes on all the same, and says so.
export function decisionOf(before, plan) {
  checkPlan(plan);
  if (before?.about?.kind !== plan.kind) fail(`the file before the run is ${before?.about?.kind}'s, and this is ${plan.kind}'s`);
  const d = before.decision;
  if (plan === PLAN && d?.the_family_may_run !== true) fail(`the file before the run does not say the family may run: it was stopped by ${d?.stopped_by}`);
  if (!OPENINGS.includes(d?.opening_s) || !SEED_COUNTS.includes(d?.seeds)) fail('the file before the run gives no opening and no number of seeds');
  return { opening_s: d.opening_s, n: d.seeds };
}

/// The count's split as the reading gives it beside question 3 or 4: at each scarce fleet's cut cell, in each arm,
/// how each drone on a vehicle already fully held came there, a sample inside the window.
export const DOUBLED_SAID =
  'The identity rule was built on the auction\'s side, and the two arms that read no claim gain nothing from it.';
export const countSplit = (before) => Object.fromEntries((before.count?.fleets ?? fail('the file before the run has no count')).map((f) => [f.fleet, armsOf(ARM_NAMES, (arm) => f.cut[arm].on_a_vehicle_already_fully_held.how_each_came_a_sample_inside_the_window)]));

/// How near a partial run's custody and watch must be to the same seconds of the run it is part of. The two are one
/// simulation, and differ only in how a mean is summed.
export const SAME_RUN = 1e-9;

/// The reading, whole, from the runs.
/// - `plan`: `PLAN` or `TRIAL`. `before`: the file before the run, parsed; `beforeSha256`: its bytes' SHA-256.
/// - `run(fleet, cut, arm, seed)`: that run as the reading keeps it (`FULL`).
/// - `partial(fleet, arm, seed, to)`: a partial run of a scarce fleet's cut cell (`PARTIAL_RUN`).
/// - `made`: the date, the commit, the binary's SHA-256, the guard's runs, the runs reused.
export function readingFigures({ plan, before, beforeSha256, run, partial, made }) {
  const { opening_s: openingS, n } = decisionOf(before, plan);
  const trial = plan === TRIAL;
  const scarce = scarceSeeds(plan, n);
  const all = seedsOf(scarce);
  const sixty = seedsOf(plan.dense);
  const runS = runLength(openingS);
  const [ticks, windowTicks] = [runS * TICKS_PER_S, CUT_S * TICKS_PER_S];
  const seedsAt = (fleet, cut, arm) => seedsOf(armSeeds(plan, n, fleet, cut, arm));
  const column = (fleet, cut, arm, field, seeds) => seeds.map((seed) => run(fleet, cut, arm, seed)[field]);
  const contrast = (fleet, cut, name, field, seeds) => {
    const [a, b] = CONTRASTS[name];
    return minus(column(fleet, cut, a, field, seeds), column(fleet, cut, b, field, seeds));
  };
  /// The truth's count inside the window, a tick, from the totals of the two partial runs: `field` differenced.
  const insideTheWindow = (fleet, arm, seed, field) => {
    const [from, to] = PARTIAL.map((end) => partial(fleet, arm, seed, end)[field]);
    if (to < from) fail(`${fleet} drones, ${arm}, seed ${seed}: ${field} is a running total, and it fell`);
    return (to - from) / windowTicks;
  };
  // A partial run is the run so far: its custody and its watch are the run's own over the same seconds.
  for (const fleet of SCARCE) {
    for (const arm of ARM_NAMES) {
      for (const seed of all) {
        const r = run(fleet, true, arm, seed);
        const [o, e] = PARTIAL.map((end) => partial(fleet, arm, seed, end));
        const toTheEnd = (b, i) => (b * openingS + i * CUT_S) / (openingS + CUT_S);
        const same = [
          [o.custody, r.custody_before_the_opening], [o.watched, r.watched_before_the_opening],
          [e.custody, toTheEnd(r.custody_before_the_opening, r.custody_inside_the_window)], [e.watched, toTheEnd(r.watched_before_the_opening, r.watched_inside_the_window)],
        ];
        if (same.some(([x, y]) => !(Math.abs(x - y) < SAME_RUN))) fail(`${fleet} drones, ${arm}, seed ${seed}: a partial run is not the run so far`);
      }
    }
  }
  /// A contrast pooled as a claim is, with each scarce fleet's own beside it: `at(fleet)` is its per-seed values there.
  const pooledWith = (at) => {
    const fleets = fleetsOf(SCARCE, at);
    return { ...figure(pooled(fleets)), fleets: mapValues(fleets, figure) };
  };
  const armMeans = (fleet, cut, field, seeds, arms = ARM_NAMES) => armsOf(arms, (arm) => mean(column(fleet, cut, arm, field, seeds)));

  // The seeds in which every vehicle had been detected by the opening at each scarce fleet, in the central arm's run of
  // the cut cell; and the seeds on which the three arms with a controller differ at the opening, at each scarce fleet.
  const detected = all.filter((seed) => SCARCE.every((fleet) => run(fleet, true, 'central', seed).undetected_at_the_opening === 0));
  const differAt = fleetsOf(SCARCE, (fleet) => all.filter((seed) => new Set(CONTROLLER_ARMS.map((arm) => partial(fleet, arm, seed, 'the_opening').digest)).size > 1));
  const differ = all.filter((seed) => SCARCE.some((fleet) => differAt[fleet].includes(seed)));
  const index = (seeds) => seeds.map((seed) => seed - scarce[0]);

  const claims = Object.fromEntries(CLAIMS.map((c) => {
    const [a, b] = CONTRASTS[c.contrast];
    const byFleet = fleetsOf(SCARCE, (fleet) => contrast(fleet, c.cut, c.contrast, c.field, all));
    const values = pooled(byFleet);
    const claim = figure(values);
    const fleets = mapValues(byFleet, figure);
    const fifty = figure(contrast(DENSE, c.cut, c.contrast, c.field, sixty));
    const lessFifty = figure(minus(values.slice(0, sixty.length), contrast(DENSE, c.cut, c.contrast, c.field, sixty)));
    const truth = c.cut ? pooledWith((fleet) => all.map((seed) => insideTheWindow(fleet, b, seed, 'unattended_vehicle_ticks') - insideTheWindow(fleet, a, seed, 'unattended_vehicle_ticks'))) : null;
    const { outcome, not_one_answer: why } = outcomeOf(beyondTwo(claim), SCARCE.map((fleet) => beyondTwo(fleets[fleet])), truth && beyondTwo(truth));
    const core = {
      question: c.question,
      contrast: c.contrast,
      rests_on: c.rests_on,
      seeds: scarce,
      ...claim,
      shown: shown(claim),
      outcome,
      not_one_answer: why,
      size_named_before_the_run: c.size,
      what_its_seeds_could_have_shown: couldShow(claim),
      its_seeds_could_have_shown_the_size_named: couldShow(claim) <= c.size,
      said_before_the_run_to_be_beyond_this_study: (before.decision.beyond_this_study ?? []).includes(c.key),
      fleets: fleetsOf(SCARCE, (fleet) => ({ ...fleets[fleet], arms: armMeans(fleet, c.cut, c.field, all, [a, b]) })),
      between_fleets: betweenFleets(byFleet),
      at_fifty_drones: { seeds: plan.dense, ...fifty, arms: armMeans(DENSE, c.cut, c.field, sixty, [a, b]) },
      less_fifty_drones: {
        seeds: plan.dense,
        ...lessFifty,
        what_its_seeds_could_have_shown: couldShow(lessFifty),
        a_sentence_may_say_it_is_larger_where_the_fleet_is_scarce: maySayLargerWhereScarce(beyondTwo(lessFifty)),
      },
    };
    if (!c.cut) {
      const beside = {
        custody_before_the_opening: pooledWith((fleet) => contrast(fleet, false, c.contrast, 'custody_before_the_opening', all)),
        custody_from_the_opening: pooledWith((fleet) => contrast(fleet, false, c.contrast, 'custody_from_the_opening', all)),
        watched_over_the_run: pooledWith((fleet) => contrast(fleet, false, c.contrast, 'watched', all)),
        without_live_order: fleetsOf(SCARCE, (fleet) => armMeans(fleet, false, 'without_order', all, [a, b])),
      };
      return [c.key, {
        ...core,
        beside_it_as_description: beside,
        read_beside_it: besideQuestionOne({ claim: beyondTwo(claim), fromTheOpening: beyondTwo(beside.custody_from_the_opening), beforeTheOpening: beyondTwo(beside.custody_before_the_opening), watch: beyondTwo(beside.watched_over_the_run) }),
      }];
    }
    const over = (seeds) => figureOrNone(index(seeds).map((i) => values[i]));
    const rest = all.filter((seed) => !detected.includes(seed));
    const [overDetected, overRest] = [over(detected), over(rest)];
    return [c.key, {
      ...core,
      beside_it_as_description: {
        custody_over_the_600_s_after_the_cut: pooledWith((fleet) => contrast(fleet, true, c.contrast, 'custody_after_the_window', all)),
        vehicles_with_a_drone_on_them_inside_the_window: {
          what: 'the truth\'s count, set against the watch: twelve less the vehicles with no drone on them, a vehicle never attended counted as with none, a tick, as a contrast and pooled as the claim is',
          ...truth,
        },
        drones_on_a_vehicle_already_fully_held_inside_the_window: pooledWith((fleet) => all.map((seed) => insideTheWindow(fleet, a, seed, 'beyond_slots_drone_ticks') - insideTheWindow(fleet, b, seed, 'beyond_slots_drone_ticks'))),
      },
      the_search_inside_the_window: {
        seeds_with_every_vehicle_detected_by_the_opening: detected.length,
        the_rest: rest.length,
        over_those_seeds: overDetected,
        over_the_rest: overRest,
        read: theRestCarryTheClaim(overRest && beyondTwo(overRest), overDetected && beyondTwo(overDetected)),
      },
      without_the_seeds_on_which_the_controller_arms_differ_at_the_opening: { seeds_left_out: differ.length, ...(over(all.filter((seed) => !differ.includes(seed))) ?? { none: 'fewer than two seeds are left' }) },
    }];
  }));

  const q = (key) => ({ outcome: claims[key].outcome, could: claims[key].its_seeds_could_have_shown_the_size_named });
  const four = claims.question_4.less_fifty_drones;
  const anyShown = ['question_3', 'question_4'].some((key) => claims[key].outcome === 'shown above zero' || claims[key].outcome === 'shown below zero');
  const cell = (fleet, cut) => armsOf(ARM_NAMES, (arm) => {
    const seeds = seedsAt(fleet, cut, arm);
    return { seeds: armSeeds(plan, n, fleet, cut, arm), by_seed: Object.fromEntries(FULL.map(([field]) => [field, column(fleet, cut, arm, field, seeds)])) };
  });
  const described = (fleet, cut, value) => armsOf(ARM_NAMES, (arm) => mean(seedsAt(fleet, cut, arm).map((seed) => value(run(fleet, cut, arm, seed)))));
  const counts = readingRuns(plan, n, openingS);

  return {
    about: {
      what:
        `${trial ? 'A TRIAL of the tool on seeds 1 to 4: no reading, and no figure here is one. ' : ''}` +
        `A scarce fleet and a loss of the station, under four arms, from tools/metrics/scarce-again.mjs; the rule is ${ADDENDUM}, ` +
        'written before the tool existed. A cell is the committed Cut Off with three things changed and nothing else: the ' +
        `fleet's count (${FLEETS.join(', ')}, to the same ${VEHICLES} vehicles), the run's length, and the cut, between the ` +
        `station and every drone for ${CUT_S} s from the opening. The opening and the number of seeds are the file's ` +
        'before the run, which this file names by its SHA-256. cells holds every run in seed order: digest, the run\'s ' +
        'final state digest; custody, the share of vehicle-ticks held in the operator\'s picture against the truth; ' +
        'watched, the share the team itself watches from its drones\' own tracks; the same over parts of the run by 10 s; ' +
        'and the truth\'s totals, the vehicle-ticks with no drone on duty and the drone-ticks on duty beyond a vehicle\'s ' +
        'slots. A scarce fleet\'s cut cell also holds each run made as far as the opening and as far as the window\'s end, ' +
        'whose totals are differenced for the truth\'s count inside the window. A claim is one a question: for each seed ' +
        'the contrast is taken at each of the three scarce fleets and the three are averaged, and the claim is the mean of ' +
        'the seeds\' values with its standard error, their sample standard deviation over the root of n. It is shown when ' +
        'it is beyond two of its standard errors, above zero or below; a mean at exactly two is not. The word is put on ' +
        `the four claims and on nothing else. what_its_seeds_could_have_shown is ${DETECTABLE_SE} standard errors. Every ` +
        'other figure is given as mean, standard error, n, seeds lower, equal and higher, and median, with no verdict. ' +
        'outcome is shown above zero, shown below zero, not shown, or not one answer: across the scarce range where two ' +
        'fleets\' own contrasts are beyond two standard errors on opposite sides, and by its two measures where the ' +
        'watch\'s contrast and the truth\'s count\'s are. runs.reused is how many runs were taken from the record of an ' +
        'interrupted call and not made again, which changes no figure.',
      ...madeBlock(plan, made),
      before_the_run: { file: FILES.before, sha256: beforeSha256 },
      opening_s: openingS,
      window_s: windowOf(openingS),
      window_ticks: [openingS * TICKS_PER_S + 1, (openingS + CUT_S) * TICKS_PER_S],
      run_s: runS,
      seeds: { scarce, dense: plan.dense, of: n },
      runs: { runs: counts.filter((r) => r.kind === 'full').length, partial_runs: counts.filter((r) => r.kind === 'partial').length, reused: made.reused },
      guard: guardBlock(made.guard),
    },
    claims,
    the_windows_three_contrasts_read_together: readTogether({ q3: claims.question_3.outcome, q4: claims.question_4.outcome, q2BelowByTheWatch: beyondTwo(claims.question_2) === 'below zero' }),
    what_counts_against_the_auction: againstTheAuction({ q3: q('question_3'), q4: q('question_4') }),
    what_counts_against_scarcity_being_the_reason: {
      one_point: ONE_POINT,
      sixty_seeds_could_have_shown_one_point: four.what_its_seeds_could_have_shown <= ONE_POINT,
      ...againstScarcity({ side: beyondTwo(four), could: four.what_its_seeds_could_have_shown <= ONE_POINT }),
    },
    where_a_doubled_drone_came_from: anyShown ? { said: DOUBLED_SAID, from: `the count before the run (${FILES.before}), on its seeds`, split: countSplit(before) } : null,
    orders: {
      at_the_undisturbed_cells: {
        what: 'of the dense reference\'s seeds, those on which the three arms with a controller end on one digest: it changes nothing',
        of: sixty.length,
        on_one_digest: fleetsOf(FLEETS, (fleet) => sixty.filter((seed) => new Set(CONTROLLER_ARMS.map((arm) => run(fleet, false, arm, seed).digest)).size === 1).length),
      },
      at_the_opening_of_the_cut_cells: {
        what: 'the seeds on which the three arms with a controller differ at the opening, by the digests of the runs made as far as it, at each scarce fleet',
        seeds_that_differ: differAt,
      },
    },
    described: {
      heading: 'Description, and no claim.',
      decentralized_less_central_at_the_cut_cells: {
        ...pooledWith((fleet) => contrast(fleet, true, 'decentralized_minus_central', 'custody', all)),
        at_fifty_drones: figure(contrast(DENSE, true, 'decentralized_minus_central', 'custody', sixty)),
      },
      by_cell: FLEETS.flatMap((fleet) => [false, true].map((cut) => ({
        fleet,
        cell: cut ? 'cut' : 'undisturbed',
        without_live_order: described(fleet, cut, (r) => r.without_order),
        bytes_per_drone_second: described(fleet, cut, (r) => r.bytes_per_drone_second),
        station_bytes_per_second: described(fleet, cut, (r) => r.station_bytes_per_second),
        the_identity_count_over_the_run: {
          duplicate_custody_over_30_s: described(fleet, cut, (r) => r.duplicate_custody_over_30s),
          drones_on_duty_beyond_slots_a_tick: described(fleet, cut, (r) => r.beyond_slots_drone_ticks / ticks),
          vehicles_with_no_drone_a_tick: described(fleet, cut, (r) => r.unattended_vehicle_ticks / ticks),
          names_on_two_vehicles_a_tick: described(fleet, cut, (r) => r.names_on_two_vehicles / ticks),
        },
      }))),
    },
    cells: FLEETS.map((fleet) => ({
      fleet,
      undisturbed: cell(fleet, false),
      cut: cell(fleet, true),
      cut_made_as_far_as: fleet === DENSE ? null : Object.fromEntries(PARTIAL.map((to) => [to, {
        ticks: partialTicks(openingS, to),
        ...armsOf(ARM_NAMES, (arm) => ({ by_seed: Object.fromEntries(PARTIAL_RUN.map(([field]) => [field, all.map((seed) => partial(fleet, arm, seed, to)[field])])) })),
      }])),
    })),
  };
}

/// The runs a reading holds, read back by its plan's seeds.
function fileRuns(file, plan, n) {
  if (!Array.isArray(file.cells) || file.cells.length !== FLEETS.length) fail('cells: not the four fleets');
  const fleetOf = (fleet) => {
    const i = FLEETS.indexOf(fleet);
    return file.cells[i]?.fleet === fleet ? [i, file.cells[i]] : fail(`cells[${i}]: not ${fleet} drones`);
  };
  const take = (where, by, shape, range, seed) => {
    const count = range[1] - range[0] + 1;
    lists(where, by, shape.map(([name]) => name), count);
    return checked(`${where}, seed ${seed}`, Object.fromEntries(shape.map(([name]) => [name, by[name][seed - range[0]]])), shape);
  };
  return {
    run: (fleet, cut, arm, seed) => {
      const [i, f] = fleetOf(fleet);
      const range = armSeeds(plan, n, fleet, cut, arm);
      if (seed < range[0] || seed > range[1]) fail(`no run of ${fleet} drones, ${arm}, seed ${seed}`);
      const name = cut ? 'cut' : 'undisturbed';
      return take(`cells[${i}].${name}.${arm}.by_seed`, f[name]?.[arm]?.by_seed, FULL, range, seed);
    },
    partial: (fleet, arm, seed, to) => {
      const [i, f] = fleetOf(fleet);
      return take(`cells[${i}].cut_made_as_far_as.${to}.${arm}.by_seed`, f.cut_made_as_far_as?.[to]?.[arm]?.by_seed, PARTIAL_RUN, scarceSeeds(plan, n), seed);
    },
  };
}

/// A reading checked against itself and against the file before it, with no run: the whole of it is made again from
/// its own per-seed values, by the opening and the seeds the file before the run gives, and compared: every claim,
/// every fleet's contrast, every "could have shown", every outcome and every rule that fired. `before` is the file
/// before the run and `beforeSha256` its bytes' SHA-256, which the reading names; the binary is that file's.
export function readingMismatches(file, { before, beforeSha256, study, real = false }) {
  const plan = planOf(file?.about?.kind);
  if (!plan) return ['about.kind: neither the study\'s nor a trial\'s'];
  if (real && plan !== PLAN) return ['about.kind: a trial\'s, and not the study\'s'];
  if (!before) return [`no ${FILES.before} beside it: a reading is read by the opening and the seeds that file gives`];
  let again;
  let n;
  try {
    ({ n } = decisionOf(before, plan));
    const guard = Array.isArray(file.about.guard?.held) ? file.about.guard.held : fail('about.guard.held: not a list');
    again = readingFigures({ plan, before, beforeSha256, ...fileRuns(file, plan, n), made: { date: file.about.date, commit: file.about.commit, binary: file.about.binary_sha256, guard, reused: file.about.runs?.reused } });
  } catch (error) {
    return [error.message.replace(/^(scarce-again|scarce-fleet|arms|why-decentralized): /, '')];
  }
  const out = [...differences(file, JSON.parse(JSON.stringify(again))).map(say), ...madeMismatches(file.about, study, again.about.runs.runs + again.about.runs.partial_runs)];
  if (file.about.binary_sha256 !== before.about?.binary_sha256) out.push(`about.binary_sha256: not the binary that made ${FILES.before}`);
  return out;
}

/// The spread made again after the reading, with its values: every run with its digest and what the spread takes of
/// it, each claim's per-seed values, their standard deviations, and each set against the file's before the run.
/// `value(fleet, cut, arm, seed)` is `SPREAD_RUN` of that run.
export function spreadAgainFigures({ plan, before, beforeSha256, value, made }) {
  checkPlan(plan);
  if (before?.about?.kind !== plan.kind || !before.spread) fail('the file before the run holds no spread of this plan to set this one against');
  const openingS = checkOpening(before.decision?.opening_s);
  const seeds = seedsOf(plan.before);
  const values = spreadValues(plan, value);
  const deviations = spreadDeviations(values);
  const was = mapValues(before.spread.claims, (c) => ({ pooled: c.pooled, fleets: c.fleets, less_fifty: c.less_fifty }));
  const differ = differences(JSON.parse(JSON.stringify(deviations)), JSON.parse(JSON.stringify(was)));
  return {
    about: {
      what:
        `${plan === TRIAL ? 'A TRIAL of the tool on seeds 1 to 4: no spread of the study. ' : ''}` +
        'The spread of the scarce-fleet study, made again by the same binary after the reading was committed, with the ' +
        `values that were not kept before it, from tools/metrics/scarce-again.mjs; the rule is ${ADDENDUM}. runs holds ` +
        'every run in seed order: its digest, custody in the operator\'s picture over the run, and what the team itself ' +
        'watches inside the window. values holds each claim\'s per-seed values: the pooled claim, each fleet\'s own ' +
        'contrast, and the difference from fifty drones. deviations are their standard deviations and counts of zeros, ' +
        'and set_against_the_file_before_the_run says whether each is that file\'s to the last digit. If one is not, ' +
        'that is reported with the reading, and the reading stands.',
      ...madeBlock(plan, made),
      before_the_run: { file: FILES.before, sha256: beforeSha256 },
      opening_s: openingS,
      seeds: plan.before,
      runs: { runs: spreadRuns(plan, openingS).length, reused: made.reused },
      guard: guardBlock(made.guard),
    },
    values,
    deviations,
    set_against_the_file_before_the_run: { the_same_to_the_last_digit: differ.length === 0, differ },
    runs: FLEETS.map((fleet) => ({
      fleet,
      ...Object.fromEntries([false, true].map((cut) => [cut ? 'cut' : 'undisturbed', armsOf(ARM_NAMES, (arm) => ({ by_seed: Object.fromEntries(SPREAD_RUN.map(([field]) => [field, seeds.map((seed) => value(fleet, cut, arm, seed)[field])])) }))])),
    })),
  };
}
/// The spread's values checked against themselves and against the file before the run, with no run.
export function spreadAgainMismatches(file, { before, beforeSha256, study, real = false }) {
  const plan = planOf(file?.about?.kind);
  if (!plan) return ['about.kind: neither the study\'s nor a trial\'s'];
  if (real && plan !== PLAN) return ['about.kind: a trial\'s, and not the study\'s'];
  if (!before) return [`no ${FILES.before} beside it: the spread is set against that file's`];
  let again;
  try {
    const n = plan.before[1] - plan.before[0] + 1;
    const guard = Array.isArray(file.about.guard?.held) ? file.about.guard.held : fail('about.guard.held: not a list');
    if (!Array.isArray(file.runs) || file.runs.length !== FLEETS.length) fail('runs: not the four fleets');
    const value = (fleet, cut, arm, seed) => {
      const i = FLEETS.indexOf(fleet);
      if (file.runs[i]?.fleet !== fleet) fail(`runs[${i}]: not ${fleet} drones`);
      const where = `runs[${i}].${cut ? 'cut' : 'undisturbed'}.${arm}.by_seed`;
      const by = file.runs[i][cut ? 'cut' : 'undisturbed']?.[arm]?.by_seed;
      lists(where, by, SPREAD_RUN.map(([name]) => name), n);
      return checked(`${where}, seed ${seed}`, Object.fromEntries(SPREAD_RUN.map(([name]) => [name, by[name][seed - plan.before[0]]])), SPREAD_RUN);
    };
    again = spreadAgainFigures({ plan, before, beforeSha256, value, made: { date: file.about.date, commit: file.about.commit, binary: file.about.binary_sha256, guard, reused: file.about.runs?.reused } });
  } catch (error) {
    return [error.message.replace(/^(scarce-again|scarce-fleet|arms|why-decentralized): /, '')];
  }
  const out = [...differences(file, JSON.parse(JSON.stringify(again))).map(say), ...madeMismatches(file.about, study, again.about.runs.runs)];
  if (file.about.binary_sha256 !== before.about?.binary_sha256) out.push(`about.binary_sha256: not the binary that made ${FILES.before}`);
  return out;
}

/// A file as a call with no interruption writes it: its count of runs reused at 0, and nothing else touched.
export const withoutReuse = (file) => ({ ...file, about: { ...file.about, runs: { ...file.about.runs, reused: 0 } } });

const f5 = (x) => x.toFixed(5);
const signed = (x) => (x < 0 ? `−${f5(-x)}` : `+${f5(x)}`);
const pm = (f) => `${signed(f.mean)} ± ${f5(f.standard_error)} (n ${f.n}; lower ${f.seeds_lower}, equal ${f.seeds_equal}, higher ${f.seeds_higher}; median ${signed(f.median)})`;
const range = ([first, last]) => `seeds ${first}–${last}`;
const NAMES = { question_1: 'Question 1', question_2: 'Question 2', question_3: 'Question 3', question_4: 'Question 4' };

/// Which rule fired before the run, in lines, from the file alone, with no figure of any seed: the opening, the
/// count's three answers, the number of seeds, and whether the family may run. Printed once the file is written.
export function beforeRuleLines(file) {
  const d = file.decision;
  const out = [`${file.about.kind === TRIAL.kind ? 'A TRIAL, and nothing of the study. ' : ''}Before the run, ${range(file.about.seeds)}: ${file.about.runs.total} runs.`];
  out.push(`The pilot: ${file.pilot.said}.`);
  if (file.count) {
    const a = file.count.answers;
    out.push(`The count: 1, ${a.one.answer} (${a.one.differ} of ${a.one.runs} runs differ at the opening, and ${a.one.may_differ} may); 2, ${a.two.answer}; 3, ${a.three.answer}.`);
  } else {
    out.push('The count: not made.');
  }
  if (file.spread) {
    const s = file.spread.seeds_rule;
    out.push(`The spread: the scarce fleets run on ${s.n} seeds, ${range(s.scarce_seeds)}${s.beyond_this_study.length > 0 ? `; ${s.said}` : '; no claim is beyond this study at its size'}.${file.spread.scarcity.said ? ` Of question 4's difference from fifty drones: ${file.spread.scarcity.said}.` : ''}`);
  } else {
    out.push('The spread: not made.');
  }
  out.push(d.the_family_may_run ? `The family may run: the cut opens at ${d.opening_s} s.` : `The family is not run: it was stopped by ${d.stopped_by}, and a third addendum says why.${d.a_trial_goes_on_all_the_same ? ' A trial goes on all the same.' : ''}`);
  return out;
}
/// What the file before the run holds of the spread, as figures: what the seeds could show at each claim. These are
/// the file's own, and the study's call prints them once the file is written; a trial prints none.
export function beforeFigureLines(file) {
  if (!file.spread) return [];
  return CLAIM_KEYS.map((key) => {
    const c = file.spread.claims[key];
    return `  ${NAMES[key]}: its size ${c.size}; 240 seeds could show ${f5(c.what_240_seeds_could_show)}, 480 ${f5(c.what_480_seeds_could_show)}; sixty could show ${f5(c.what_sixty_seeds_could_show_of_the_difference_from_fifty)} of its difference from fifty drones (the standard deviation of ${file.spread.values} values, ${c.pooled.exactly_zero} of them zero)`;
  });
}
/// Which rule fired in the reading, in lines, with no figure: each question's outcome and what was read from them.
export function readingRuleLines(file) {
  const out = [`${file.about.kind === TRIAL.kind ? 'A TRIAL, and no reading. ' : ''}The reading, the scarce fleets on ${range(file.about.seeds.scarce)} and the dense reference on ${range(file.about.seeds.dense)}, the cut from ${file.about.window_s[0]} to ${file.about.window_s[1]} s: ${file.about.runs.runs} runs and ${file.about.runs.partial_runs} partial ones.`];
  for (const key of CLAIM_KEYS) {
    const c = file.claims[key];
    out.push(`${NAMES[key]}: ${c.outcome}${c.not_one_answer.length > 0 ? ` (${c.not_one_answer.join('; ')})` : ''}; its seeds ${c.its_seeds_could_have_shown_the_size_named ? 'could' : 'could not'} have shown the size named.`);
  }
  const t = file.the_windows_three_contrasts_read_together;
  out.push(`Read together: a sentence ${t.a_sentence_may_say_the_auction_matters_with_the_station_lost ? 'may' : 'may not'} say the auction matters with the station lost${t.said.map((s) => `; ${s}`).join('')}.`);
  const a = file.what_counts_against_the_auction;
  out.push(`Against the auction: question 3 ${a.question_3}; question 4 ${a.question_4}${a.said ? `. So: ${a.said}` : ''}.`);
  const s = file.what_counts_against_scarcity_being_the_reason;
  out.push(`Against scarcity being the reason: ${s.said ?? 'nothing: question 4\'s difference from fifty drones is beyond two of its standard errors above zero'}.`);
  return out;
}
/// The reading, in lines, from the file alone: printed once the file is written, and never before. A claim that is
/// shown is given with its size and its three fleets; one that is not, with what its seeds could have shown; and
/// beside each, its other measure.
export function readingLines(file) {
  const out = [...readingRuleLines(file), 'Each claim, paired by seed, ± standard error:'];
  for (const key of CLAIM_KEYS) {
    const c = file.claims[key];
    out.push(`  ${NAMES[key]}, ${c.contrast.replace(/_/g, ' ')}, by ${c.rests_on}: ${pm(c)}; ${c.outcome}; its seeds could have shown ${f5(c.what_its_seeds_could_have_shown)}, and the size named is ${c.size_named_before_the_run}`);
    for (const fleet of SCARCE) out.push(`    at ${fleet} drones: ${pm(c.fleets[fleet])}`);
    out.push(`    twelve drones less sixteen: ${pm(c.between_fleets.twelve_less_sixteen)}`);
    out.push(`    less the same at fifty drones, ${range(c.less_fifty_drones.seeds)}: ${pm(c.less_fifty_drones)}; its seeds could have shown ${f5(c.less_fifty_drones.what_its_seeds_could_have_shown)}`);
    const beside = c.beside_it_as_description;
    if (beside.vehicles_with_a_drone_on_them_inside_the_window) out.push(`    by the truth's count of vehicles with a drone on them: ${pm(beside.vehicles_with_a_drone_on_them_inside_the_window)}`);
    else out.push(`    from the opening to the end: ${pm(beside.custody_from_the_opening)}; by what the team watches over the run: ${pm(beside.watched_over_the_run)}`);
  }
  return out;
}

/// The first line of a record of runs: what its runs were made by and on. `step` is 'before', 'reading' or
/// 'spread-again'; `tool` the SHA-256 of the tool's own files (`TOOL_FILES`), which say what is taken of a run;
/// `binary` the binary's SHA-256; `scenarios` each cell's scenario's; `fixed` what fixes the runs beyond the seeds,
/// the opening and the number of seeds.
export const recordHeader = (plan, step, tool, binary, scenarios, fixed) => ({ record: 'scarce-again', kind: plan.kind, step, tool, binary, scenarios, fixed });
/// A finished run's line in the record: what names it, and what is kept of it.
export const recordLine = (run, value) => JSON.stringify({ run: runKey(run), value });
export const failedLine = (run) => JSON.stringify({ failed: runKey(run) });
export const spoiledLine = (why) => JSON.stringify({ spoiled: String(why) });

/// The record of an interrupted call, read: `text` is the file, `header` what this call's record begins with, and
/// `shapes` maps the key of each run the record may hold to what its value must be. Returns the runs it holds by key,
/// and the text to keep: a last line cut short by the interruption is dropped (`torn`). Refused, and never reused: a
/// record made by another form of the tool or by another binary, on other scenarios, or of another plan, step,
/// opening or number of seeds; a record in which a run failed; a record whose runs read something that changed while they were made; a line that is no run
/// of the plan or whose values cannot be taken; and one run with two values.
export function readRecord(text, header, shapes) {
  if (text.trim() === '') return { runs: new Map(), keep: '', torn: false };
  const lines = text.split('\n');
  const torn = lines.pop() !== '';
  if (lines.length === 0) return { runs: new Map(), keep: '', torn };
  let first;
  try {
    first = JSON.parse(lines[0]);
  } catch {
    fail('the record of runs does not begin with what made it');
  }
  if (first.record !== header.record || first.kind !== header.kind || first.step !== header.step) fail(`the record of runs is not ${header.kind}'s, of ${header.step}`);
  if (first.tool !== header.tool) fail('the record of runs was made by another form of the tool, which may have taken something else of a run: it is refused, and not reused. Move it away, and every run is made again');
  if (first.binary !== header.binary) fail('the record of runs was made by another binary: it is refused, and not reused. Move it away, and every run is made again');
  if (JSON.stringify(first.scenarios) !== JSON.stringify(header.scenarios)) fail('the record of runs was made on other scenarios: it is refused, and not reused');
  if (JSON.stringify(first.fixed) !== JSON.stringify(header.fixed)) fail('the record of runs was made at another opening or number of seeds: it is refused, and not reused');
  const runs = new Map();
  lines.slice(1).forEach((line, i) => {
    let r;
    try {
      r = JSON.parse(line);
    } catch {
      fail(`the record of runs, line ${i + 2}: not a run`);
    }
    if (r.failed) {
      fail(
        `a run failed while this record was made (${r.failed}). The addendum: "A run that fails of itself stops the reading with nothing written": ` +
        'if its cause is in the tool or the machine it is mended and the whole is made again on the same seeds. Find the cause, move the record away, and every run is made again',
      );
    }
    if (r.spoiled) {
      fail(
        `what the runs read changed while this record was made (${r.spoiled}). Any of its runs may have read what changed: ` +
        'it is refused, and not reused. Move the record away, and every run is made again',
      );
    }
    const shape = shapes.get(r.run);
    if (!shape || unsound(r.value, shape).length > 0) fail(`the record of runs, line ${i + 2}: not a run of the plan`);
    if (runs.has(r.run) && JSON.stringify(runs.get(r.run)) !== JSON.stringify(r.value)) fail(`the record of runs holds two values for the one run ${r.run}`);
    runs.set(r.run, r.value);
  });
  return { runs, keep: `${lines.join('\n')}\n`, torn };
}

/// What a run's seconds are counted under: what `skein` is asked for it. A run of the count or of the spread is the
/// command a run of the reading is, and a partial run of the count the reading's; the pilot's is longer, and an export
/// is another command.
const TIMED_AS = { full: 'run', count: 'run', spread: 'run', 'spread-again': 'run', partial: 'partial run', 'count-partial': 'partial run', pilot: 'pilot run', 'count-export': 'export' };
export const timingKey = (r) => `${TIMED_AS[r.kind] ?? fail(`no kind of run ${r.kind}`)}, ${r.fleet} drones, ${r.cut ? 'the cut' : 'no cut'}, ${r.arm}${r.to ? `, to ${r.to.replace(/_/g, ' ')}` : ''}`;
/// The whole of `runs` at `workers` at a time, from the seconds runs took by `timingKey`: the core-seconds and the
/// hours, or the keys with no run timed (`missing`), and then no estimate.
export function estimate(seconds, runs, workers) {
  const each = new Map([...seconds].map(([key, xs]) => [key, xs.reduce((x, y) => x + y, 0) / xs.length]));
  const missing = [...new Set(runs.map(timingKey))].filter((key) => !each.has(key));
  if (missing.length > 0) return { missing, core_seconds: null, hours: null };
  const core = runs.reduce((sum, r) => sum + each.get(timingKey(r)), 0);
  return { missing, core_seconds: core, hours: core / workers / 3600 };
}

export const HELP = `node tools/metrics/scarce-again.mjs [MODE]: the scarce-fleet study's second addendum (${NOTE}).
  (no argument)    the run: hours. Asks that ${WRITES.before} is committed, says the family may run and
                   names the binary now built; takes the opening and the number of seeds from it; writes
                   ${WRITES.reading} once, and prints the reading only then
  --before         the pilot, the count and the spread on the pilot's seeds, in that order: writes
                   ${WRITES.before} once
  --spread-again   after the reading is committed: the spread made again by the same binary, set against the file
                   before the run, with its values: writes ${WRITES['spread-again']} once
  --trial          the whole of the above on seeds 1 to 4, written under ${TRIAL_DIR}/ and nowhere else. It prints
                   no figure: counts of runs, times, which rule fired, and what the run would cost
  --guard          the build, and the binary held to the committed study
  --verify [DIR]   no build and no run: each of the three files in DIR (${DIR} by default) made again from the
                   values it holds
  --help           this
The seeds are constants of the tool and no argument changes them. ${NO_RUN}=1 stops any mode before it builds or runs.`;
