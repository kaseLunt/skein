// The pure parts of tools/metrics/lead-replication.mjs (design note docs/specs/2026-11-22-why-decentralized.md, its
// fifth addendum): the seeds, the fourteen settings from the study's own families, the runs and the guard's, the four
// figures of the cell and the outcome they fall in, each setting's difference, the file made whole from the runs, the
// check of a file against its own per-seed values, and the record of an interrupted run. The study's definitions are
// the study's lib's, never a copy. Tested by tools/metrics/lead-replication.test.mjs (node --test).
import { paired } from './arms-lib.mjs';
import { ARMS, BASELINE, DETECTABLE_SE, FAMILIES, SEEDS, differences, stepScenario, undecided } from './why-decentralized-lib.mjs';

export const fail = (why) => {
  throw new Error(`lead-replication: ${why}`);
};

export const NOTE = 'docs/specs/2026-11-22-why-decentralized.md';
export const ADDENDUM = `${NOTE}, "Fifth addendum: the cell and the fourteen settings, read again on seeds nothing has read"`;
/// The third reading's code, the "old" one. The "new" one is the code as it stands.
export const OLD_COMMIT = '4bef17a';
/// What the old code is built from, of that commit.
export const OLD_PATHS = ['crates', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'];
export const CODES = ['old', 'new'];
/// The two arms the lead is between. The two that differ in what a drone does with no order are not run.
export const REPLICATION_ARMS = ['decentralized', 'central'];
export const DIR = 'docs/perf/why-decentralized';
/// What must be as committed before anything is built, and again when the runs are made: the code as it stands is a
/// commit's, and with it the scenarios, the tool and the libs it reads, the committed readings each binary is held
/// to, and cargo's own configuration. (The reading's file is under `DIR`: it is written after the last such check.)
export const CODE_PATHS = ['crates', 'scenarios', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', 'tools/metrics', DIR, '.cargo'];
/// Cargo's settings that would send a build elsewhere than where the tool then looks for the binary. Either one set is
/// refused before anything is built.
export const CARGO_ELSEWHERE = ['CARGO_TARGET_DIR', 'CARGO_BUILD_TARGET_DIR'];
/// The one file the run that counts writes.
export const OUT = `${DIR}/replication.json`;
/// The committed readings each code is held to: the third for the old code, the fourth for the new.
export const STUDY = { old: `${DIR}/sweep-third.json`, new: `${DIR}/sweep.json` };
/// Where everything else is written: the old code, both binaries, the steps' scenarios, the record of runs, a trial.
export const TARGET = 'target/lead-replication';
export const TRIAL_OUT = `${TARGET}/trial-replication.json`;

const frozen = (x) => {
  if (x !== null && typeof x === 'object') Object.values(x).forEach(frozen);
  return Object.freeze(x);
};

/// The seeds of the run that counts, first and last (the addendum, "What is run"). Constants: no argument changes them.
/// - `cell`: Valley Watch on the ideal channel, on both codes.
/// - `settings`: the fourteen settings on the new code; the baseline's runs are the cell's first.
/// - `seen`: what the review saw, made again and kept apart: the cell on both codes, and the station lost to 30 of the
///   50 drones on the new code.
export const PLAN = frozen({
  kind: 'the reading',
  cell: [3001, 3480],
  settings: [3001, 3240],
  seen: { cell: [1001, 1120], station_lost_to_30: [1001, 1060] },
});
/// A trial's seeds: the same shape in miniature, on seeds of the study, whose values are committed.
export const TRIAL = frozen({
  kind: 'a trial',
  cell: [1, 8],
  settings: [1, 2],
  seen: { cell: [9, 12], station_lost_to_30: [9, 10] },
});
/// The guard's seeds (the addendum, "The two codes"): the baseline on both codes at three seeds, and every setting on
/// the new code at one.
export const GUARD = frozen({ baseline_seeds: [12, 41, 55], settings_seed: 33 });

export const seedsOf = ([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
const overlap = ([a, b], [c, d]) => a <= d && c <= b;

/// A plan is one of the two above, and sound: the settings' seeds are the cell's first, the review's are apart from
/// the cell's, the reading is on no seed the study has read, and a trial on no other.
export function checkPlan(plan) {
  if (plan !== PLAN && plan !== TRIAL) fail('the seeds are the reading\'s or a trial\'s, and no others');
  const ranges = [plan.cell, plan.settings, plan.seen.cell, plan.seen.station_lost_to_30];
  for (const r of ranges) {
    if (!(r.length === 2 && r.every(Number.isInteger) && r[0] >= 1 && r[1] > r[0])) fail(`${JSON.stringify(r)} is no range of seeds`);
  }
  if (plan.settings[0] !== plan.cell[0] || plan.settings[1] > plan.cell[1]) fail('the settings\' seeds are not the cell\'s first');
  if ([plan.seen.cell, plan.seen.station_lost_to_30].some((r) => overlap(r, plan.cell))) fail('the review\'s seeds are among the cell\'s');
  if (plan === PLAN && ranges.some((r) => overlap(r, [1, SEEDS]))) fail('the reading is on seeds the study has read');
  if (plan === TRIAL && ranges.some((r) => r[1] > SEEDS)) fail(`a trial runs seeds 1 to ${SEEDS} alone`);
  return plan;
}

/// The tool's arguments. The run that counts takes none, and nothing that would change a seed is taken by any mode.
export function parseArgs(argv) {
  const modes = 'the tool takes --trial, --guard or --verify [FILE], and the run that counts takes no argument';
  if (argv.length === 0) return { mode: 'reading', file: null };
  const [flag, ...rest] = argv;
  if (flag === '--trial' || flag === '--guard') {
    if (rest.length > 0) fail(`unknown argument ${rest[0]}: ${flag} takes none. The seeds are constants of the tool`);
    return { mode: flag.slice(2), file: null };
  }
  if (flag === '--verify') {
    if (rest.length > 1 || rest[0]?.startsWith('-')) fail(`unknown argument ${rest[rest.length - 1]}: --verify takes one file, or none`);
    return { mode: 'verify', file: rest[0] ?? null };
  }
  return fail(`unknown argument ${flag}: ${modes}`);
}

/// Where a mode may write: under `TARGET`, and the run that counts its one file besides. A trial and the guard write
/// to no committed file.
export const mayWrite = (mode, path) => (path.startsWith(`${TARGET}/`) && !path.split('/').includes('..')) || (mode === 'reading' && path === OUT);

export const BASELINE_KEY = 'ideal_baseline';
const pointKey = (p) => (p.family === null ? BASELINE_KEY : `${p.family}-${p.step}`);
const pointName = (p) => {
  if (p.family === null) return 'Valley Watch on the ideal channel';
  const f = FAMILIES.find((x) => x.key === p.family);
  return `${f.family} at ${p.step} ${f.unit}`;
};
/// The setting the review looked at beyond the cell. Of the fourteen entries on the settings' seeds it is the one a
/// claim rests on.
export const STATION_LOST_TO_30 = pointKey({ family: 'how_many_lose_the_station', step: 30 });
/// The two settings a claim is given at (the addendum, "The fourteen settings" and "Made plain before the run"). The
/// station lost to 30 of the 50 drones carries its own, on the settings' seeds. The baseline's is the cell's, what
/// remains on all of the cell's seeds: its entry among the fourteen, on the settings' seeds, is description, and says
/// where its claim is. The other twelve are description.
export const CLAIM_SETTINGS = [BASELINE_KEY, STATION_LOST_TO_30];

/// The fourteen settings: the study's baseline and the distinct points of its three families, as the study's lib
/// defines them. `committed(path)` is a committed scenario, parsed. Two steps whose scenarios are one to the letter (no
/// disruption in the two families built from Cut Off; 15 drones cut for 240 s in both) are one setting, named for the
/// first and listing both as its `points`. A point is `{ family, step }`, the baseline's with both `null`.
export function settings(committed) {
  const out = [];
  const have = new Map();
  const add = (point, scenario, text) => {
    if (have.has(text)) return have.get(text).points.push(point);
    const setting = { key: pointKey(point), name: pointName(point), scenario, points: [point] };
    have.set(text, setting);
    return out.push(setting);
  };
  add({ family: null, step: null }, BASELINE, JSON.stringify(committed(BASELINE)));
  for (const f of FAMILIES) {
    for (const step of f.steps) add({ family: f.key, step }, f.scenario, JSON.stringify(stepScenario(f, committed(f.scenario), step)));
  }
  if (out.length !== 14 || out[0].key !== BASELINE_KEY || !out.some((s) => s.key === STATION_LOST_TO_30)) {
    fail(`${out.length} settings (${out.map((s) => s.key).join(', ')}), and the addendum has the baseline and thirteen more`);
  }
  for (const s of out) if (s.points.length > 1) s.name += ` (also ${s.points.slice(1).map(pointName).join(', ')})`;
  return out;
}

/// The files the study's runs read: each scenario, its terrain's header, the heights the header names, and its roads,
/// as `skein` finds them. `read(path)` is a JSON file, parsed. Both codes run these as they stand, so none may differ
/// between the old commit and this one.
export function studyFiles(read) {
  const folder = (path) => path.slice(0, path.lastIndexOf('/') + 1);
  const out = [];
  for (const path of [BASELINE, ...FAMILIES.map((f) => f.scenario)]) {
    const scenario = read(path);
    const header = folder(path) + scenario.terrain;
    out.push(path, header, folder(header) + read(header).heights, folder(path) + scenario.roads);
  }
  return [...new Set(out)];
}

/// One run: a code, a setting's key, an arm and a seed.
export const runKey = (r) => `${r.code} ${r.setting} ${r.arm} ${r.seed}`;

/// Every run of a plan, each once, with the part of the addendum it is first counted in: the cell on both codes, the
/// settings on the new code (the baseline's are the cell's first seeds, already counted), and what the review saw.
export function planRuns(plan, all) {
  checkPlan(plan);
  const out = [];
  const have = new Set();
  const add = (part, code, setting, seeds) => {
    for (const arm of REPLICATION_ARMS) {
      for (const seed of seedsOf(seeds)) {
        const run = { part, code, setting, arm, seed };
        if (!have.has(runKey(run))) out.push(run);
        have.add(runKey(run));
      }
    }
  };
  for (const code of CODES) add('cell', code, BASELINE_KEY, plan.cell);
  for (const s of all) add('settings', 'new', s.key, plan.settings);
  for (const code of CODES) add('seen', code, BASELINE_KEY, plan.seen.cell);
  add('seen', 'new', STATION_LOST_TO_30, plan.seen.station_lost_to_30);
  return out;
}

/// The guard's runs: the baseline in both arms on both codes at three seeds, and every setting in both arms on the new
/// code at one.
export function guardRuns(all) {
  const out = [];
  for (const code of CODES) {
    for (const arm of REPLICATION_ARMS) for (const seed of GUARD.baseline_seeds) out.push({ code, setting: BASELINE_KEY, arm, seed });
  }
  for (const s of all) for (const arm of REPLICATION_ARMS) out.push({ code: 'new', setting: s.key, arm, seed: GUARD.settings_seed });
  return out;
}

/// What a study file holds by seed for a setting: one `by_seed` for each of the setting's points.
function studyBySeed(sweep, setting) {
  return setting.points.map(({ family, step }) => {
    if (family === null) return sweep.ideal_baseline.by_seed;
    const f = sweep.families.find((x) => x.key === family) ?? fail(`the study has no family ${family}`);
    return (f.points.find((p) => p.step === step) ?? fail(`the study has no step of ${step} in ${family}`)).by_seed;
  });
}

/// The custody and watch the committed study holds for a run, or `null` where it holds none: it has seeds 1 to 60, the
/// old code's in the third reading and the new code's in the fourth. `study` is `{ old, new }`, the two files parsed.
/// A setting that is two of the study's points is there twice, and the two must agree.
export function held(study, all, run) {
  if (!(Number.isInteger(run.seed) && run.seed >= 1) || !REPLICATION_ARMS.includes(run.arm) || !CODES.includes(run.code)) fail(`no run ${runKey(run)}`);
  if (run.seed > SEEDS) return null;
  const setting = all.find((s) => s.key === run.setting) ?? fail(`no setting ${run.setting}`);
  const values = studyBySeed(study[run.code], setting).map((by) => ({ custody: by.custody[run.arm][run.seed - 1], watched: by.watched[run.arm][run.seed - 1] }));
  if (values.some((v) => typeof v.custody !== 'number' || typeof v.watched !== 'number')) fail(`${STUDY[run.code]} has no value for ${runKey(run)}`);
  if (values.some((v) => v.custody !== values[0].custody || v.watched !== values[0].watched)) fail(`${STUDY[run.code]} holds two values for the one run ${runKey(run)}`);
  return values[0];
}

/// Runs set against what the committed study holds: `made` is a list of runs, each with the `custody` and `watched` it
/// gave. Returns each value that differs, named, and how many runs the study holds a value for.
export function heldMismatches(study, all, made) {
  const differ = [];
  let checked = 0;
  for (const run of made) {
    const committed = held(study, all, run);
    if (committed === null) continue;
    checked += 1;
    for (const value of ['custody', 'watched']) {
      if (run[value] !== committed[value]) {
        differ.push(`the ${run.code} code, ${run.setting}, ${run.arm}, seed ${run.seed}: ${value} ${run[value]}, and ${STUDY[run.code]} has ${committed[value]}`);
      }
    }
  }
  return { differ, checked };
}

/// A paired difference over seeds, a minus b, of lists of `{ seed, value }` on the same seeds: its mean, its standard
/// error, the ratio of the two (`null` where the standard error is zero), the count of seeds, and the seeds where a is
/// lower, equal and higher.
export function figure(a, b) {
  const d = paired(a, b);
  return {
    mean: d.mean,
    standard_error: d.standard_error,
    in_standard_errors: d.standard_error > 0 ? d.mean / d.standard_error : null,
    n: a.length,
    seeds_lower: d.seeds_lower,
    seeds_equal: d.seeds_equal,
    seeds_higher: d.seeds_higher,
  };
}

const minus = (a, b) => a.map((x, i) => (x.seed === b[i]?.seed ? { seed: x.seed, value: x.value - b[i].value } : fail('unpaired seeds')));

/// The cell's four figures, and what each is.
export const FIGURES = {
  the_rise: 'decentralized on the new code less decentralized on the old',
  the_lead_before: 'decentralized less central, on the old code',
  the_leads_change: 'decentralized less central on the new code, less the same on the old',
  what_remains: 'decentralized less central, on the new code',
};

/// The four figures from `v[code][arm]`, lists of `{ seed, value }` all on the same seeds.
export function fourFigures(v) {
  const lead = (code) => minus(v[code].decentralized, v[code].central);
  return {
    the_rise: figure(v.new.decentralized, v.old.decentralized),
    the_lead_before: figure(v.old.decentralized, v.old.central),
    the_leads_change: figure(lead('new'), lead('old')),
    what_remains: figure(v.new.decentralized, v.new.central),
  };
}

/// Whether a figure is shown: its mean beyond two of its standard errors, and on which side of zero. The edge is not
/// beyond (`undecided`, the study's).
export const shown = (f) => {
  if (!(Number.isFinite(f.mean) && Number.isFinite(f.standard_error) && f.standard_error >= 0)) fail(`no figure: ${f.mean} ± ${f.standard_error}`);
  return undecided(f) ? 'not shown' : f.mean > 0 ? 'above zero' : 'below zero';
};
/// The smallest difference a figure's seeds could have shown: 2.8 of its standard errors (`DETECTABLE_SE`, the study's).
export const couldShow = (f) => DETECTABLE_SE * f.standard_error;
/// A figure with how it is read: whether it is shown, and what it could have shown.
const read = (f) => ({ ...f, shown: shown(f), smallest_difference_it_could_show: couldShow(f) });
/// Which arm a difference of decentralized less central shows ahead: the controller below minus two standard errors,
/// the team above two, and otherwise neither.
export const shownAhead = (f) => ({ 'below zero': 'the controller', 'above zero': 'the team', 'not shown': 'neither' })[shown(f)];

/// The addendum's five outcomes, each in its own words.
export const OUTCOMES = {
  1: 'The repair accounts for the lead, to within what this cell can show, on seeds the lead was not found on.',
  2: 'The repair accounts for part of the lead',
  3: 'The repair is not shown to have moved the lead.',
  4: 'The lead of the first three readings is not found on other seeds',
  5: 'the lead is larger on the new code',
};

/// The outcome the cell's four figures fall in: exactly one of the addendum's five. A lead is the controller's:
/// decentralized less central, shown below zero.
/// 1. a lead before, its change shown above zero, and what remains not a lead;
/// 2. a lead before, its change shown above zero, and what remains still a lead;
/// 3. a lead before, and its change within two standard errors;
/// 4. no lead before;
/// 5. a lead before, and its change shown below zero.
/// The rise is in no condition, and is reported under every outcome. Under the first, what remains shown above zero is
/// the team ahead on a perfect network.
export function classify(figures) {
  const [rise, before, change, remains] = ['the_rise', 'the_lead_before', 'the_leads_change', 'what_remains'].map((name) => shown(figures[name] ?? fail(`no figure ${name}`)));
  let number = 4;
  if (before === 'below zero') {
    if (change === 'above zero') number = remains === 'below zero' ? 2 : 1;
    else number = change === 'below zero' ? 5 : 3;
  }
  return {
    number,
    words: OUTCOMES[number],
    a_lead_before_is: before === 'below zero' ? 'shown' : 'not shown',
    its_change_is: change === 'not shown' ? 'within two standard errors' : `shown ${change}`,
    what_remains_is: remains === 'below zero' ? 'a lead beyond two standard errors' : remains === 'above zero' ? 'shown above zero: the team ahead on a perfect network' : 'within two standard errors',
    the_rise_is: rise === 'not shown' ? 'not shown' : `shown ${rise}`,
  };
}

/// Whose a claim given at a setting is, in the file's own words: the baseline's is the cell's, and its entry among the
/// settings is description; the station lost to 30 of the 50 drones has its own.
export const BASELINES_CLAIM =
  'The cell\'s claim, and not this entry\'s: what remains in the cell on all of the cell\'s seeds, read by the ' +
  'settings\' rule (cell.custody.what_remains). This entry, on the settings\' seeds, is description.';
export const ITS_OWN_CLAIM = 'This setting\'s own claim, on the settings\' seeds.';

/// One run's values by arm and seed, as the file keeps them, for `code` at the setting `key` on `seeds`.
/// `run(code, key, arm, seed)` is the run's `{ custody, watched, digest }`.
function bySeed(run, code, key, seeds) {
  return Object.fromEntries(REPLICATION_ARMS.map((arm) => {
    const runs = seedsOf(seeds).map((seed) => run(code, key, arm, seed));
    return [arm, { custody: runs.map((r) => r.custody), watched: runs.map((r) => r.watched), digest: runs.map((r) => r.digest) }];
  }));
}
const MEASURES = [['custody', 'custody'], ['watched_by_the_team', 'watched']];
/// A block of `bySeed` as lists of `{ seed, value }` by arm, for one of its two values.
const series = (block, value, seeds) => Object.fromEntries(REPLICATION_ARMS.map((arm) => [arm, seedsOf(seeds).map((seed, i) => ({ seed, value: block[arm][value][i] }))]));
/// The study's own seeds of a setting, less those in `own`, and `own` after them: the study's sixty and a reading's
/// seeds together. (A trial is on seeds of the study, and a seed is counted once.)
function together(study, all, code, key, value, own) {
  const setting = all.find((s) => s.key === key);
  return Object.fromEntries(REPLICATION_ARMS.map((arm) => {
    const mine = new Set(own[arm].map((x) => x.seed));
    const theirs = seedsOf([1, SEEDS]).filter((seed) => !mine.has(seed)).map((seed) => ({ seed, value: held(study, all, { code, setting: setting.key, arm, seed })[value] }));
    return [arm, [...theirs, ...own[arm]]];
  }));
}
const mapValues = (object, f) => Object.fromEntries(Object.entries(object).map(([k, v]) => [k, f(v, k)]));

/// The file, whole, from the runs.
/// - `plan`: `PLAN` or `TRIAL`. `all`: the fourteen settings. `run(code, key, arm, seed)`: a run's
///   `{ custody, watched, digest }`. `study`: the two committed readings, `{ old, new }`.
/// - `made`: what only the making knows: the `date`, both `commits`, both `binaries`' SHA-256, the `guard`'s runs with
///   the values they gave, and how many runs were `reused` from an interrupted run's record.
export function replicationFigures({ plan, all, run, study, made }) {
  checkPlan(plan);
  const runs = planRuns(plan, all);
  const count = (part) => runs.filter((r) => r.part === part).length;
  const trial = plan === TRIAL;

  const cellOf = (seeds) => {
    const by = { old: bySeed(run, 'old', BASELINE_KEY, seeds), new: bySeed(run, 'new', BASELINE_KEY, seeds) };
    return { by, of: (value) => mapValues(by, (block) => series(block, value, seeds)) };
  };
  const settingOf = (key, seeds) => {
    const by = bySeed(run, 'new', key, seeds);
    return { by, of: (value) => series(by, value, seeds) };
  };
  const difference = (v) => figure(v.decentralized, v.central);
  const verdict = (f) => ({ ...read(f), shown_ahead: shownAhead(f) });

  const cell = cellOf(plan.cell);
  const custody = mapValues(fourFigures(cell.of('custody')), read);
  const entries = all.map((s) => ({ s, ...settingOf(s.key, plan.settings) }));
  const claim = (s, own) => {
    if (!CLAIM_SETTINGS.includes(s.key)) return null;
    // The baseline's claim is the cell's, what remains on all of the cell's seeds, and its entry here is description;
    // the other's is its own entry's, on the settings' seeds. Beside each, what the team itself watches there on the
    // claim's seeds.
    const [whose, seeds, from, of] = s.key === BASELINE_KEY
      ? [BASELINES_CLAIM, plan.cell, 'cell.custody.what_remains', (value) => cell.of(value).new]
      : [ITS_OWN_CLAIM, plan.settings, 'this setting\'s custody', own.of];
    return {
      whose,
      seeds,
      read_from: from,
      decentralized_minus_central: verdict(difference(of('custody'))),
      watched_by_the_team: { description: 'what the team itself watches there, on the claim\'s seeds: no claim rests on it', decentralized_minus_central: verdict(difference(of('watched'))) },
    };
  };
  const seenCell = cellOf(plan.seen.cell);
  const seenLost = settingOf(STATION_LOST_TO_30, plan.seen.station_lost_to_30);
  const lost = all.find((s) => s.key === STATION_LOST_TO_30);
  const pooled = (code, key, value, own) => together(study, all, code, key, value, own);

  return {
    about: {
      what:
        `${trial ? 'A TRIAL of the tool on seeds of the study, whose values are committed: no reading, and no figure here is one. ' : ''}` +
        'The lead of the central controller over the decentralized team, read again on seeds nothing has read, from ' +
        `tools/metrics/lead-replication.mjs; the rule is ${ADDENDUM}, written before the tool existed. Two arms, the ` +
        'decentralized team and the central controller whose drones fall back to the auction; two codes, old the third ' +
        `reading's (${OLD_COMMIT}) and new the code as it stands. by_seed holds every run in seed order: custody, the ` +
        'share of vehicle-ticks held in the operator\'s picture against the truth over the run, which is the primary ' +
        'measure; watched, the share the team itself watches from its drones\' own tracks, which is description; and ' +
        'digest, the run\'s final state digest. cell is Valley Watch on the ideal channel on both codes. Its four ' +
        `figures are each the mean over seeds of a per-seed difference: the_rise, ${FIGURES.the_rise}; the_lead_before, ` +
        `${FIGURES.the_lead_before}; the_leads_change, ${FIGURES.the_leads_change}; what_remains, ${FIGURES.what_remains}. ` +
        'A figure has its mean, its standard error, the ratio of the two (in_standard_errors), the count of seeds n, and ' +
        'the seeds where the first term is lower, equal and higher. It is shown when its mean is beyond two of its ' +
        'standard errors, and a lead is the controller\'s: decentralized less central, shown below zero. ' +
        `smallest_difference_it_could_show is ${DETECTABLE_SE} standard errors, from these seeds. cell.outcome is the one ` +
        'of the addendum\'s five the four figures of custody fall in. watched_by_the_team gives the same figures of what ' +
        'the team watches: description, and no outcome or claim rests on it. settings are the study\'s baseline and the ' +
        'thirteen distinct points of its three families, on the new code: at each, decentralized less central, with ' +
        'shown_ahead, the controller where the mean is below minus two standard errors, the team where it is above two, ' +
        'and otherwise neither. Two cells carry a claim. One is among the settings, and claim_rests_on_this marks it: ' +
        'the station lost to 30 of the 50 drones, on the settings\' seeds. The other is the cell\'s: what remains on all ' +
        'of the cell\'s seeds, read by the settings\' rule. The baseline\'s entry among the settings is the cell\'s first ' +
        'seeds on the new code and is description; its the_claim gives the cell\'s claim, and says whose it is. Beside ' +
        'each claim is what the team watches there, on the claim\'s seeds. The other twelve are description, and so is ' +
        'any count of ' +
        'settings. seen is what the review read before the rule existed, made again and kept apart: it enters no test ' +
        'and is pooled into no figure. described gives the figures over the study\'s seeds and this file\'s together: ' +
        'description. guard.held is every value the two binaries were held to before any run, with the digest of the ' +
        'run that gave it. runs counts the runs by ' +
        'part, the baseline\'s among the settings counted once, with the cell; runs.reused is how many of them were taken ' +
        `from the record of an interrupted run under ${TARGET}/ and not made again, which changes no figure: the ` +
        'simulation is deterministic, and a record made by other binaries is refused.',
      addendum: ADDENDUM,
      kind: plan.kind,
      date: made.date,
      codes: {
        old: { commit: made.commits.old, built_from: OLD_PATHS, binary_sha256: made.binaries.old },
        new: { commit: made.commits.new, binary_sha256: made.binaries.new },
      },
      arms: Object.fromEntries(REPLICATION_ARMS.map((arm) => [arm, ARMS[arm].flags.join(' ') || '(the scenario as written)'])),
      seeds: { cell: plan.cell, settings: plan.settings, seen: plan.seen },
      runs: { cell: count('cell'), settings: count('settings'), seen: count('seen'), total: runs.length, reused: made.reused },
      guard: {
        rule:
          `Before any run, the old binary gave ${STUDY.old}'s custody and watch in both arms at the baseline on seeds ` +
          `${GUARD.baseline_seeds.join(', ')}, the new one ${STUDY.new}'s, and the new one ${STUDY.new}'s in both arms at each ` +
          `of the fourteen settings on seed ${GUARD.settings_seed}.`,
        held: made.guard.map((g) => ({ code: g.code, held_to: STUDY[g.code], setting: g.setting, arm: g.arm, seed: g.seed, custody: g.custody, watched: g.watched, digest: g.digest })),
      },
    },
    cell: {
      what: 'Valley Watch on the ideal channel, on both codes',
      scenario: BASELINE,
      seeds: plan.cell,
      by_seed: cell.by,
      custody,
      watched_by_the_team: { description: 'what the team itself watches: no outcome rests on it', ...mapValues(fourFigures(cell.of('watched')), read) },
      outcome: classify(custody),
    },
    settings: entries.map(({ s, by, of }) => ({
      key: s.key,
      name: s.name,
      scenario: s.scenario,
      points: s.points,
      seeds: plan.settings,
      // On the settings' seeds a claim rests on one entry alone. The baseline's entry is description.
      claim_rests_on_this: s.key === STATION_LOST_TO_30,
      the_claim: claim(s, { of }),
      by_seed: by,
      custody: { decentralized_minus_central: verdict(difference(of('custody'))) },
      watched_by_the_team: { description: 'what the team itself watches: no claim rests on it', decentralized_minus_central: verdict(difference(of('watched'))) },
    })),
    seen: {
      heading:
        'What the review saw, made again and kept apart. The reviewer read these seeds before the fifth addendum\'s rule ' +
        'existed. They enter no test, no outcome is read from them, and they are pooled into no figure.',
      cell: {
        what: 'Valley Watch on the ideal channel, on both codes',
        scenario: BASELINE,
        seeds: plan.seen.cell,
        by_seed: seenCell.by,
        ...Object.fromEntries(MEASURES.map(([name, value]) => [name, fourFigures(seenCell.of(value))])),
      },
      station_lost_to_30: {
        key: lost.key,
        name: lost.name,
        scenario: lost.scenario,
        seeds: plan.seen.station_lost_to_30,
        by_seed: seenLost.by,
        ...Object.fromEntries(MEASURES.map(([name, value]) => [name, { decentralized_minus_central: difference(seenLost.of(value)) }])),
      },
    },
    described: {
      heading:
        'Description, and no test: each figure over the study\'s seeds and this file\'s together. The study\'s are the ' +
        'seeds the lead was found on. The review\'s seeds are in none.',
      study: { seeds: [1, SEEDS], old: STUDY.old, new: STUDY.new, counted_once: 'a seed of the study that this file runs itself is counted once' },
      // The cell's are over all of the cell's seeds, and what remains there is the baseline's claim with the study's
      // seeds beside it. Each setting's is over the settings' seeds, the baseline's like the rest.
      cell: Object.fromEntries(MEASURES.map(([name, value]) => [name, fourFigures(mapValues(cell.of(value), (own, code) => pooled(code, BASELINE_KEY, value, own)))])),
      settings: entries.map(({ s, of }) => ({
        key: s.key,
        ...Object.fromEntries(MEASURES.map(([name, value]) => [name, { decentralized_minus_central: difference(pooled('new', s.key, value, of(value))) }])),
      })),
    },
  };
}

/// A share: a finite number from 0 to 1. Custody and the watch are shares.
export const isShare = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1;
/// A run's final state digest: 64 hex characters.
export const isDigest = (x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
/// What a run's three values must be, wherever they are taken: from a run's summary, from the record, from a file.
const SOUND = [['custody', isShare], ['watched', isShare], ['digest', isDigest]];
/// Which of a run's three values cannot be taken, by name and never by value: none, for a run that can be.
export const unsound = (r) => SOUND.filter(([name, sound]) => !sound(r?.[name])).map(([name]) => name);

/// A file as a run with no interruption writes it: its count of runs reused at 0, and nothing else touched. That count
/// is the one thing in a file that going on from a record changes. (Its date, and the commit of the code as it stands,
/// are those of the call that writes it.)
export const withoutReuse = (file) => ({ ...file, about: { ...file.about, runs: { ...file.about.runs, reused: 0 } } });

/// The runs a file holds, by `runKey`, read by the plan's seeds: a list of `{ custody, watched, digest }` by seed is
/// refused unless it is as long as its seeds, of shares and digests.
function fileRuns(file, plan, all) {
  const runs = new Map();
  const take = (where, by, code, key, seeds) => {
    for (const arm of REPLICATION_ARMS) {
      const block = by?.[arm];
      const n = seeds[1] - seeds[0] + 1;
      for (const [value, sound] of SOUND) {
        const list = block?.[value];
        if (!Array.isArray(list) || list.length !== n || !list.every(sound)) fail(`${where}.${arm}.${value}: not ${n} runs' ${value}, a seed each`);
      }
      seedsOf(seeds).forEach((seed, i) => runs.set(runKey({ code, setting: key, arm, seed }), { custody: block.custody[i], watched: block.watched[i], digest: block.digest[i] }));
    }
  };
  // The cell first; the baseline's entry among the settings is then made from the cell's, and compared.
  for (const code of CODES) take(`cell.by_seed.${code}`, file.cell?.by_seed?.[code], code, BASELINE_KEY, plan.cell);
  if (!Array.isArray(file.settings) || file.settings.length !== all.length) fail(`settings: not the ${all.length} settings`);
  all.forEach((s, i) => {
    if (file.settings[i]?.key !== s.key) fail(`settings[${i}]: not ${s.key}`);
    if (s.key !== BASELINE_KEY) take(`settings[${i}].by_seed`, file.settings[i].by_seed, 'new', s.key, plan.settings);
  });
  // What the review saw: other seeds, and no figure outside its block is made from them.
  for (const code of CODES) take(`seen.cell.by_seed.${code}`, file.seen?.cell?.by_seed?.[code], code, BASELINE_KEY, plan.seen.cell);
  take('seen.station_lost_to_30.by_seed', file.seen?.station_lost_to_30?.by_seed, 'new', STATION_LOST_TO_30, plan.seen.station_lost_to_30);
  return runs;
}

/// A file checked against itself, with no run: the whole of it is made again from its own per-seed values, by the
/// seeds of the plan it says it is, and compared. That is every derived figure, every "could have shown", the outcome,
/// the claims, the seed ranges and the counts of runs. The figures of the cell, the settings and the description are
/// made from the cell's and the settings' seeds alone, so a figure the review's seeds had entered would differ. What no
/// file can make again is checked for its form: the commits, the binaries' hashes, the date and the count of runs
/// reused; and the guard's values are held to the committed study. `reading` asks for the run that counts, and refuses
/// a trial. Returns where the file differs, an empty list where it does not.
export function replicationMismatches(file, { all, study, reading = false }) {
  const plan = [PLAN, TRIAL].find((p) => p.kind === file?.about?.kind);
  if (!plan) return ['about.kind: neither the reading nor a trial'];
  if (reading && plan !== PLAN) return ['about.kind: a trial, and not the reading'];
  const about = file.about;
  const out = [];
  let again;
  try {
    const runs = fileRuns(file, plan, all);
    again = replicationFigures({
      plan,
      all,
      run: (code, key, arm, seed) => runs.get(runKey({ code, setting: key, arm, seed })) ?? fail(`no run ${code} ${key} ${arm} ${seed}`),
      study,
      made: {
        date: about.date,
        commits: { old: about.codes?.old?.commit, new: about.codes?.new?.commit },
        binaries: { old: about.codes?.old?.binary_sha256, new: about.codes?.new?.binary_sha256 },
        guard: Array.isArray(about.guard?.held) ? about.guard.held : fail('about.guard.held: not a list'),
        reused: about.runs?.reused,
      },
    });
  } catch (error) {
    return [error.message.replace(/^lead-replication: /, '')];
  }
  out.push(...differences(file, JSON.parse(JSON.stringify(again))).map((where) => `${where || 'the file'}: not what its per-seed values and the plan give`));
  const hex = (n, x) => typeof x === 'string' && new RegExp(`^[0-9a-f]{${n}}$`).test(x);
  const { old, new: now } = about.codes ?? {};
  if (!hex(40, old?.commit) || !old.commit.startsWith(OLD_COMMIT)) out.push(`about.codes.old.commit: not ${OLD_COMMIT}`);
  if (!hex(40, now?.commit)) out.push('about.codes.new.commit: not a commit');
  if (!hex(64, old?.binary_sha256) || !hex(64, now?.binary_sha256) || old.binary_sha256 === now.binary_sha256) out.push('about.codes: not two binaries\' SHA-256');
  if (!(typeof about.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(about.date))) out.push('about.date: not a date');
  if (!(Number.isInteger(about.runs?.reused) && about.runs.reused >= 0 && about.runs.reused <= planRuns(plan, all).length)) out.push('about.runs.reused: not a count of the runs');
  // The guard as recorded: its runs, each with the custody and the watch the committed study holds, and the run's
  // digest, which the study does not keep.
  const guard = guardRuns(all).map((g) => ({ code: g.code, held_to: STUDY[g.code], setting: g.setting, arm: g.arm, seed: g.seed, ...held(study, all, g) }));
  const recorded = about.guard.held.map((g) => ({ code: g?.code, held_to: g?.held_to, setting: g?.setting, arm: g?.arm, seed: g?.seed, custody: g?.custody, watched: g?.watched }));
  if (JSON.stringify(recorded) !== JSON.stringify(guard) || !about.guard.held.every((g) => hex(64, g?.digest))) {
    out.push('about.guard.held: not the guard\'s runs with the values the committed study holds');
  }
  return out;
}

const f5 = (x) => x.toFixed(5);
const signed = (x) => (x < 0 ? `−${f5(-x)}` : `+${f5(x)}`);
// The ratio to two places: one would print 2.0 for a mean just past two standard errors, beside "shown".
const inSes = (f) => (f.in_standard_errors === null ? 'no standard error' : `${Math.abs(f.in_standard_errors).toFixed(2)} standard errors`);
const range = ([first, last]) => `seeds ${first}–${last}`;
const SAID = { the_rise: 'the rise', the_lead_before: 'the lead before', the_leads_change: 'the lead\'s change', what_remains: 'what remains' };

/// The reading, in lines, from the file alone: printed once the file is written, and never before.
export function readingLines(file) {
  const line = (name, f) => `  ${name}: ${signed(f.mean)} ± ${f5(f.standard_error)} (${inSes(f)}), ${f.shown === 'not shown' ? 'not shown' : `shown ${f.shown}`}; could have shown ${f5(f.smallest_difference_it_could_show)}`;
  const ahead = (f) => `${signed(f.mean)} ± ${f5(f.standard_error)} (${inSes(f)}), ${f.shown_ahead === 'neither' ? 'neither arm shown ahead' : `${f.shown_ahead} shown ahead`}; could have shown ${f5(f.smallest_difference_it_could_show)}`;
  const names = Object.keys(FIGURES);
  const o = file.cell.outcome;
  return [
    `${file.about.kind === TRIAL.kind ? 'A TRIAL, and no reading. ' : ''}The cell, ${file.cell.what}, ${range(file.cell.seeds)}: custody in the operator's picture over the run, paired by seed, ± standard error.`,
    ...names.map((name) => line(`${SAID[name]} (${FIGURES[name]})`, file.cell.custody[name])),
    `Outcome ${o.number}: ${o.words}${/[.]$/.test(o.words) ? '' : '.'} (A lead before is ${o.a_lead_before_is}; its change is ${o.its_change_is}; what remains is ${o.what_remains_is}; the rise is ${o.the_rise_is}.)`,
    'What the team itself watches, as description:',
    ...names.map((name) => line(SAID[name], file.cell.watched_by_the_team[name])),
    `The fourteen settings on the new code, ${range(file.settings[0].seeds)}: decentralized less central, custody over the run. On these seeds one carries a claim, ` +
    'the station lost to 30 of the 50 drones; the rest are description, the baseline\'s entry among them, whose claim is the cell\'s.',
    ...file.settings.map((s) => `  ${s.name}: ${ahead(s.custody.decentralized_minus_central)}`),
    'The two claims, each with what the team itself watches there beside it, as description:',
    ...file.settings.filter((s) => s.the_claim !== null).flatMap((s) => [
      `  ${s.name}, ${range(s.the_claim.seeds)}${s.claim_rests_on_this ? '' : ', the cell\'s: what remains, read by the settings\' rule'}: ${ahead(s.the_claim.decentralized_minus_central)}`,
      `    watched by the team: ${ahead(s.the_claim.watched_by_the_team.decentralized_minus_central)}`,
    ]),
  ];
}

/// The first line of the record of runs: what its runs were made by and on. `binaries` is each code's SHA-256, and
/// `scenarios` each setting's scenario's.
export const cacheHeader = (plan, binaries, scenarios) => ({ record: 'lead-replication', kind: plan.kind, binaries, scenarios });
/// A finished run's line in the record.
export const cacheLine = (run, value) => JSON.stringify({ code: run.code, setting: run.setting, arm: run.arm, seed: run.seed, custody: value.custody, watched: value.watched, digest: value.digest });
/// The line a failed run leaves in the record.
export const failedLine = (run) => JSON.stringify({ failed: { code: run.code, setting: run.setting, arm: run.arm, seed: run.seed } });
/// The line left in the record when what its runs read was found changed once they were made: `why` says what.
export const spoiledLine = (why) => JSON.stringify({ spoiled: String(why) });

/// The record of an interrupted run, read: `text` is the file, `header` what this run's record begins with, and
/// `known` the keys of the plan's runs. Returns the runs it holds by key, and the text to keep: a last line cut short
/// by the interruption is dropped (`torn`). Refused, and never reused: a record made by other binaries, or on other
/// scenarios, or of another plan; a record in which a run failed (the addendum: the whole reading is made again); a
/// record whose runs read something that changed while they were made; a line that is no run of the plan, or whose
/// custody, watch or digest cannot be taken; and one run with two values.
export function readCache(text, header, known) {
  // A record with nothing in it holds no run, and is begun again by whoever reads it (`keep` is empty).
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
  if (first.record !== header.record || first.kind !== header.kind) fail(`the record of runs is not ${header.kind}'s`);
  if (JSON.stringify(first.binaries) !== JSON.stringify(header.binaries)) fail('the record of runs was made by other binaries: it is refused, and not reused. Move it away, and every run is made again');
  if (JSON.stringify(first.scenarios) !== JSON.stringify(header.scenarios)) fail('the record of runs was made on other scenarios: it is refused, and not reused');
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
        `a run failed while this record was made (${runKey(r.failed)}). The addendum: "If the guard fails or a run fails, ` +
        'the cause is found and the whole reading is made again on the same seeds." Find the cause, move the record away, and every run is made again',
      );
    }
    if (r.spoiled) {
      fail(
        `what the runs read changed while this record was made (${r.spoiled}). Any of its runs may have read what changed: ` +
        'it is refused, and not reused. Move the record away, and every run is made again',
      );
    }
    const key = runKey(r);
    const value = { custody: r.custody, watched: r.watched, digest: r.digest };
    if (!known.has(key) || unsound(value).length > 0) fail(`the record of runs, line ${i + 2}: not a run of the plan`);
    if (runs.has(key) && JSON.stringify(runs.get(key)) !== JSON.stringify(value)) fail(`the record of runs holds two values for the one run ${key}`);
    runs.set(key, value);
  });
  return { runs, keep: `${lines.join('\n')}\n`, torn };
}

/// The status Windows gives a process ended by Ctrl-C, by Ctrl-Break or by the closing of its console.
export const ENDED_WITH_ITS_CONSOLE = 0xc000013a;
/// The signals that stop a run from outside: the keys' interruption, a request to end, the console's closing, Windows'
/// Ctrl-Break, and a kill. No other signal is one of them: a run that ends by a fault of its own (SIGSEGV, SIGABRT and
/// the like) has failed.
export const STOPPED_FROM_OUTSIDE = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK', 'SIGKILL'];
/// Whether a run that gave no figures was stopped from outside, and did not fail of itself: it ended by one of the
/// signals above, or has the status above. `error` is what `execFile` gives. Such a run is an interruption: nothing
/// is marked, and the same command goes on from the record. A run that ends by any other signal, exits by itself with
/// an error, cannot be started, or prints what is no summary, is a run that failed.
export const cutShort = (error) => Boolean(error) && (STOPPED_FROM_OUTSIDE.includes(error.signal) || error.code === ENDED_WITH_ITS_CONSOLE);

/// What a run's seconds are counted under: its code, setting and arm.
export const timingKey = (r) => `${r.code} ${r.setting} ${r.arm}`;
/// The whole of `runs` at `workers` at a time, from the seconds runs took by `timingKey`: the core-seconds and the
/// hours, or the keys with no run timed (`missing`), and then no estimate.
export function estimate(seconds, runs, workers) {
  const each = new Map([...seconds].map(([key, xs]) => [key, xs.reduce((x, y) => x + y, 0) / xs.length]));
  const missing = [...new Set(runs.map(timingKey))].filter((key) => !each.has(key));
  if (missing.length > 0) return { missing, core_seconds: null, hours: null };
  const core = runs.reduce((sum, r) => sum + each.get(timingKey(r)), 0);
  return { missing, core_seconds: core, hours: core / workers / 3600 };
}

export const clock = (seconds) => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
