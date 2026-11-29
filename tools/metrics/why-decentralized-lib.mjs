// The pure parts of tools/metrics/why-decentralized.mjs (design note docs/specs/2026-11-22-why-decentralized.md and its
// four addenda): each step's scenario from the committed one, a step's figures from its runs in each arm and by each
// measure, the contrasts, each arm's loss against its family's undisturbed step, the readings, the charts, and the
// check of the committed readings against themselves. Tested by tools/metrics/why-decentralized.test.mjs (node --test).
import { paired, windowCustody } from './arms-lib.mjs';

export const fail = (why) => {
  throw new Error(`why-decentralized: ${why}`);
};

/// The arms (the second addendum's table, as the third corrects them), each with its `skein run` flags and the name
/// `skein run` gives it. The three with a controller share the station's round, the message and the 10 s life of an
/// order, run the auction until their first order, and differ only in what a drone does once an order has lapsed.
/// `label` is the arm in a chart's legend, `name` the arm in a sentence.
export const ARMS = {
  decentralized: { flags: [], run: undefined, label: 'decentralized', name: 'decentralized' },
  central: { flags: ['--allocation', 'central'], run: 'allocation central', label: 'central', name: 'central' },
  each_for_itself: { flags: ['--allocation', 'central', '--fallback', 'solo'], run: 'allocation central, fallback solo', label: 'central, each for itself', name: 'each for itself' },
  controller_alone: { flags: ['--allocation', 'central', '--fallback', 'none'], run: 'allocation central, fallback none', label: 'controller alone', name: 'controller alone' },
};
export const ARM_NAMES = Object.keys(ARMS);
/// The arms the station gives orders in. With every order arriving they are one run (the third addendum).
export const CONTROLLER_ARMS = ARM_NAMES.filter((arm) => arm !== 'decentralized');

/// The contrasts: `[a, b]` is a minus b, paired by seed. The first three are the questions', one each (the second
/// addendum). The fourth is description and no claim rests on it (the third addendum): it is reported with the
/// smallest difference each of its cells could have shown.
export const CONTRASTS = {
  decentralized_minus_central: ['decentralized', 'central'],
  each_for_itself_minus_controller_alone: ['each_for_itself', 'controller_alone'],
  central_minus_each_for_itself: ['central', 'each_for_itself'],
  central_minus_controller_alone: ['central', 'controller_alone'],
};
/// The contrasts reported as description alone.
export const DESCRIBED = ['central_minus_controller_alone'];
/// The smallest difference a cell could have shown, in its standard errors: 2.8 of them is the difference a cell shows
/// beyond two standard errors four times in five (1.96 for the two-sided test at 5 %, and 0.84 for a power of 80 %).
export const DETECTABLE_SE = 2.8;
export const QUESTIONS = [
  {
    question: 'Does the decentralized team hold more than the central arm as disruption grows?',
    contrast: 'decentralized_minus_central',
    rests_on: 'custody over the run, at every step: the first result\'s question, of the first result\'s central arm',
  },
  {
    question: 'What does a drone\'s own initiative buy when no order reaches it?',
    contrast: 'each_for_itself_minus_controller_alone',
    rests_on: 'custody over the run at the four steps of the third family with drones cut',
  },
  {
    question: 'What does coordinating among themselves buy beyond that?',
    contrast: 'central_minus_each_for_itself',
    rests_on: 'custody over the run at the four steps of the third family with drones cut',
  },
];

/// The families. The first two are the note's: the committed scenario with its window lasting `step` seconds from
/// `from_s`; `written` is how long the committed scenario's own window lasts, and that step is the committed scene.
/// The third is the second addendum's: Cut Off's world with one cut of `cut_s` seconds from `from_s` that puts `step`
/// of the 50 drones on the far side from the station, the highest ids first.
export const FAMILIES = [
  {
    key: 'cut_off',
    family: 'Cut Off',
    scenario: 'scenarios/cut-off.json',
    summary: 'docs/metrics/cut-off.json',
    what: '15 of 50 drones cut from the team and the station for d seconds of 720, from 300 s',
    kind: 'cut_duration',
    unit: 's',
    run_s: 720,
    from_s: 300,
    steps: [0, 60, 120, 240, 360],
    written: 120,
  },
  {
    key: 'valley_watch_contested',
    family: 'Valley Watch (contested)',
    scenario: 'scenarios/valley-watch-contested.json',
    summary: 'docs/metrics/valley-watch-contested.json',
    what: 'the source of interference on for d seconds of 1200, from 300 s',
    kind: 'source_duration',
    unit: 's',
    run_s: 1200,
    from_s: 300,
    steps: [0, 150, 300, 600, 900],
    written: 600,
  },
  {
    key: 'how_many_lose_the_station',
    family: 'How many lose the station',
    scenario: 'scenarios/cut-off.json',
    summary: null,
    what:
      'Cut Off\'s world with one cut of 240 s from 300 s that puts k of the 50 drones on the far side from the station, ' +
      'the highest ids first; the drones on one side keep their links to each other. At k = 50 the station is alone ' +
      'on its side. The station stands on a 90 m mast and relays for the team: with it cut off, the routes through it ' +
      'go too, though no link between two drones is cut',
    kind: 'cut_size',
    unit: 'drones',
    run_s: 720,
    from_s: 300,
    cut_s: 240,
    fleet: 50,
    steps: [0, 15, 30, 45, 50],
    written: 120,
  },
];

/// The ideal baseline's scenario: Valley Watch as written, on the ideal channel.
export const BASELINE = 'scenarios/valley-watch.json';

/// Every run is on seeds 1 to 60, the ideal baseline included (the second addendum: no "20, then 60 where it is close").
export const SEEDS = 60;
export const DT = 0.1;

const clone = (x) => JSON.parse(JSON.stringify(x));

/// The committed scenario's own window, [from_s, to_s], which a family must find as the note has it.
export function committedWindow(f, scenario) {
  if (f.kind !== 'source_duration') {
    const cuts = scenario.link_cuts ?? [];
    if (cuts.length !== 1) fail(`${f.scenario}: ${cuts.length} link cuts, not one`);
    return [cuts[0].from_s, cuts[0].to_s];
  }
  const jammers = scenario.jammers ?? [];
  if (jammers.length !== 1 || jammers[0].on.length !== 1) fail(`${f.scenario}: not one source with one window`);
  return jammers[0].on[0];
}

/// The seconds of the run a step disrupts, [from, to], or `null` for a step with no disruption.
export function stepWindow(f, step) {
  if (step === 0) return null;
  return [f.from_s, f.from_s + (f.kind === 'cut_size' ? f.cut_s : step)];
}

/// The scenario of family `f` at `step`: the committed `scenario` with its window changed, and nothing else.
/// - A duration family moves the window's end. No disruption: a cut cannot be empty, so the list of cuts is; a
///   source's list of windows can.
/// - The cut-size family keeps the window at `cut_s` and changes the cut's nodes: the `step` highest drone ids, or at
///   the whole fleet the station alone (node 0). A cut takes down every link with exactly one end among its nodes, so
///   the drones on one side keep their links to each other, and `[0]` is the station lost to every drone.
/// `rebase` is prefixed to the terrain and roads paths, which are relative to the scenario's file.
export function stepScenario(f, scenario, step, rebase = '') {
  const [from, to] = committedWindow(f, scenario);
  if (from !== f.from_s || to !== f.from_s + f.written || scenario.duration_s !== f.run_s) {
    fail(`${f.scenario} is not the note's: its window is ${from} to ${to} s of ${scenario.duration_s}`);
  }
  if (!f.steps.includes(step)) fail(`${f.family}: no step of ${step} ${f.unit}`);
  const s = clone(scenario);
  const window = stepWindow(f, step);
  if (f.kind === 'source_duration') {
    s.jammers[0].on = window ? [window] : [];
  } else if (!window) {
    s.link_cuts = [];
  } else {
    s.link_cuts[0].to_s = window[1];
    if (f.kind === 'cut_size') {
      if (scenario.fleet.count !== f.fleet) fail(`${f.scenario}: ${scenario.fleet.count} drones, not ${f.fleet}`);
      s.link_cuts[0].nodes = step === f.fleet ? [0] : Array.from({ length: step }, (_, i) => f.fleet - step + 1 + i);
    }
  }
  s.terrain = rebase + s.terrain;
  s.roads = rebase + s.roads;
  return s;
}

/// The paths at which a step's scenario may differ from the committed one, and must (`differences`).
export function stepMoves(f, step) {
  if (f.kind === 'source_duration') return step === f.written ? [] : [step === 0 ? 'jammers[0].on' : 'jammers[0].on[0][1]'];
  if (step === 0) return ['link_cuts'];
  if (f.kind === 'cut_duration') return step === f.written ? [] : ['link_cuts[0].to_s'];
  // The committed cut names 15 drones: a step of 15 keeps them, and any other is another list.
  return [...(step === 15 ? [] : ['link_cuts[0].nodes']), 'link_cuts[0].to_s'];
}

/// The paths at which two JSON values differ, a leaf or a whole array or object where their shapes differ.
export function differences(a, b, at = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  const both = (p) => p(a) && p(b);
  if (both(Array.isArray) && a.length === b.length) return a.flatMap((x, i) => differences(x, b[i], `${at}[${i}]`));
  const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  if (both(object)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    if (keys.every((k) => k in a && k in b)) return keys.flatMap((k) => differences(a[k], b[k], at ? `${at}.${k}` : k));
  }
  return [at];
}

/// The scenario of family `f` at `step` for a file whose folder `rebase` leads from to the committed scenarios', checked
/// against the committed one: only its window differs (and the two paths, which point at the same files).
export function checkedStep(f, committed, step, rebase) {
  const scenario = stepScenario(f, committed, step, rebase);
  const moved = differences(committed, scenario).filter((p) => p !== 'terrain' && p !== 'roads');
  if (JSON.stringify(moved) !== JSON.stringify(stepMoves(f, step))) fail(`${f.family} at ${step}: the step moves ${moved}`);
  return scenario;
}

export const mean = (xs) => xs.reduce((x, y) => x + y, 0) / xs.length;

/// A gate that lets at most `workers` of the tasks given to it run at once; the rest wait their turn, in order.
export function limiter(workers) {
  let running = 0;
  const waiting = [];
  return async (task) => {
    if (running >= workers) await new Promise((go) => waiting.push(go));
    running += 1;
    try {
      return await task();
    } finally {
      running -= 1;
      waiting.shift()?.();
    }
  };
}

/// `skein`'s arguments for one run of the scenario at `path` in `arm` on `seed`, with what the team watched.
export const runArgs = (path, arm, seed) => ['run', '--scenario', path, '--seed', String(seed), '--team-watch', 'true', ...ARMS[arm].flags];

/// Every arm of one scenario on seeds 1 to `seeds`, each arm's runs in seed order, as `runFigures` reads them.
/// `run(path, arm, seed)` resolves to `skein run`'s summary of the scenario at `path`, whose text is `text`. A
/// scenario's text, an arm and a seed fix a run, so a run already in `made`, a map keyed by the three, is not made again.
/// A summary that names another arm or seed than was asked for is refused.
export async function armRuns(run, made, path, text, seeds) {
  const one = (arm, seed) => {
    const key = JSON.stringify([text, arm, seed]);
    if (!made.has(key)) {
      made.set(key, run(path, arm, seed).then((r) => {
        if (r.arm !== ARMS[arm].run || r.seed !== seed) fail(`${path}: the ${arm} run of seed ${seed} is named ${r.arm}, seed ${r.seed}`);
        return runFigures(r);
      }));
    }
    return made.get(key);
  };
  const runs = await Promise.all(ARM_NAMES.map((arm) => Promise.all(Array.from({ length: seeds }, (_, i) => one(arm, i + 1)))));
  return Object.fromEntries(ARM_NAMES.map((arm, i) => [arm, runs[i]]));
}

/// One run's figures (`skein run --team-watch true`): custody by the evaluator in the operator's picture, what the
/// team watched from its drones' own tracks, the share of drone-ticks with no live order, and what was sent.
export function runFigures(r) {
  const seconds = r.ticks * DT;
  if (!r.team_watch) fail('a run without --team-watch true');
  return {
    seed: r.seed,
    final_digest: r.final_digest,
    custody: r.evaluation.custody_fraction,
    custody_by_10s: r.evaluation.custody_by_10s,
    watched: r.team_watch.watched_fraction,
    watched_by_10s: r.team_watch.watched_by_10s,
    without_order: r.team_watch.without_order_fraction,
    without_order_by_10s: r.team_watch.without_order_by_10s,
    bytes_per_drone_second: r.metrics.bytes_sent / (r.drones * seconds),
    station_bytes_per_second: r.metrics.bytes_by_node[0] / seconds,
  };
}

/// Whether a paired difference is within two standard errors of zero.
export const undecided = (delta) => Math.abs(delta.mean) <= 2 * delta.standard_error;

/// A paired difference over seeds, a minus b, with whether it is within two standard errors of zero.
const against = (a, b) => {
  const delta = paired(a, b);
  return { ...delta, within_two_standard_errors: undecided(delta) };
};

/// The per-seed values of one reading: `{ seed, value }` for each run.
const values = (runs, value) => runs.map((r) => ({ seed: r.seed, value: value(r) }));

/// The four arms by one reading, `value` of a run: each arm's mean over seeds, and the contrasts, paired by seed. A
/// contrast that is description alone (`DESCRIBED`) carries the smallest difference its cell could have shown.
/// With `undisturbed`, the same arms' runs of the same seeds at the family's step with no disruption, and
/// `valueUndisturbed`, the same reading of those runs over the same seconds: each arm's loss against it (this step
/// minus the undisturbed one), and how each contrast moves (the contrast here minus the contrast there).
export function measure(runs, value, undisturbed = null, valueUndisturbed = value) {
  const here = Object.fromEntries(ARM_NAMES.map((arm) => [arm, values(runs[arm], value)]));
  const contrast = (name, a, b) => {
    const d = against(here[a], here[b]);
    return DESCRIBED.includes(name) ? { ...d, smallest_difference_it_could_show: DETECTABLE_SE * d.standard_error } : d;
  };
  const out = {
    share: Object.fromEntries(ARM_NAMES.map((arm) => [arm, mean(here[arm].map((x) => x.value))])),
    contrasts: Object.fromEntries(Object.entries(CONTRASTS).map(([name, [a, b]]) => [name, contrast(name, a, b)])),
    against_undisturbed: null,
  };
  if (undisturbed) {
    const there = Object.fromEntries(ARM_NAMES.map((arm) => [arm, values(undisturbed[arm], valueUndisturbed)]));
    const minus = (x, y) => x.map((s, i) => ({ seed: s.seed, value: s.value - y[i].value }));
    out.against_undisturbed = {
      loss: Object.fromEntries(ARM_NAMES.map((arm) => [arm, against(here[arm], there[arm])])),
      contrasts: Object.fromEntries(
        Object.entries(CONTRASTS).map(([name, [a, b]]) => [name, against(minus(here[a], here[b]), minus(there[a], there[b]))]),
      ),
    };
  }
  return out;
}

/// The measures, in the order they are reported, with what each is called and the run's series it reads. The first is
/// the primary one: every claim rests on it. The rest are description.
export const MEASURES = [
  ['over_the_run', 'custody over the run', 'custody', 'run'],
  ['inside_the_window', 'custody inside the window', 'custody', 'inside'],
  ['after_the_window', 'custody from the window\'s end to the end of the run', 'custody', 'after'],
  ['watched_over_the_run', 'watched by the team over the run', 'watched', 'run'],
  ['watched_inside_the_window', 'watched by the team inside the window', 'watched', 'inside'],
  ['watched_after_the_window', 'watched by the team from the window\'s end to the end of the run', 'watched', 'after'],
];

/// How each of `MEASURES` reads one run of a step: its span in seconds, `null` for the whole run, and the run's value
/// over it. `window` is the disruption's [from, to], `null` for a step with none. A measure the step does not have is
/// `null`: one that needs a window where there is none, and "after the window" where the window ends with the run.
export function readings(window, runS) {
  const after = window && window[1] < runS ? [window[1], runS] : null;
  const spans = { run: null, inside: window, after };
  return Object.fromEntries(MEASURES.map(([key, , series, which]) => {
    const span = spans[which];
    if (which !== 'run' && !span) return [key, null];
    return [key, { span, value: span ? (r) => windowCustody(r[`${series}_by_10s`], span, 10).mean : (r) => r[series] }];
  }));
}

/// A step's figures from its runs in each arm, all on the same seeds from 1.
/// - `measures`: the four arms by each of `MEASURES`. `window` is the disruption's [from, to] in seconds, `null` for a
///   step with none; the measures that need one are then `null`, as is "after the window" where the window ends with
///   the run. With `undisturbed`, the family's runs at its step with no disruption, each measure carries each arm's
///   loss against that step over the same seconds, and how each contrast moves.
/// - `without_live_order`: the share of drone-ticks with no live order, over the run and inside the window.
/// - `watched_before_the_window`: the share of vehicles the team watches in the 10 s before the window opens, each
///   arm's mean over seeds: what is left to find when the disruption begins.
/// - `seeds_where_the_controller_arms_are_one_run`: the seeds in which the three arms with a controller end on the
///   same state digest. With every order arriving that is every seed (the third addendum).
/// - `by_10s`: each arm's mean over seeds, per 10 s, of custody and of what the team watched.
/// - `by_seed`: custody over the run and what the team watched over the run, seed by seed, so that a sample of runs
///   can be checked against the file, and the figures over the run made again from it (`derivedMismatches`).
export function stepFigures(runs, window, runS, undisturbed = null) {
  const n = runs.decentralized.length;
  for (const arm of ARM_NAMES) {
    if (runs[arm].length !== n || n < 2 || runs[arm].some((r, i) => r.seed !== i + 1)) fail('the arms are not the same seeds, from 1');
    if (undisturbed && (undisturbed[arm].length !== n || undisturbed[arm].some((r, i) => r.seed !== i + 1))) fail('the undisturbed step is not the same seeds');
  }
  if (window && !(Number.isInteger(window[0] / 10) && window[0] >= 10)) fail(`a window that opens at ${window[0]} s has no whole 10 s before it`);
  const measures = {};
  for (const [key, read] of Object.entries(readings(window, runS))) {
    if (!read) {
      measures[key] = null;
      continue;
    }
    const m = measure(runs, read.value, undisturbed, read.value);
    measures[key] = read.span ? { window_s: read.span, ...m } : m;
  }
  const each = (value) => Object.fromEntries(ARM_NAMES.map((arm) => [arm, mean(runs[arm].map(value))]));
  const series = (key) => Object.fromEntries(
    ARM_NAMES.map((arm) => [arm, runs[arm][0][key].map((_, b) => mean(runs[arm].map((r) => r[key][b])))]),
  );
  return {
    seeds: [1, n],
    measures,
    without_live_order: {
      over_the_run: each((r) => r.without_order),
      inside_the_window: window && each((r) => windowCustody(r.without_order_by_10s, window, 10).mean),
    },
    watched_before_the_window: window && each((r) => r.watched_by_10s[window[0] / 10 - 1]),
    seeds_where_the_controller_arms_are_one_run: runs.central.filter((r, i) => CONTROLLER_ARMS.every((arm) => runs[arm][i].final_digest === r.final_digest)).length,
    bytes_per_drone_second: each((r) => r.bytes_per_drone_second),
    station_bytes_per_second: each((r) => r.station_bytes_per_second),
    by_10s: { custody: series('custody_by_10s'), watched: series('watched_by_10s') },
    by_seed: {
      custody: Object.fromEntries(ARM_NAMES.map((arm) => [arm, runs[arm].map((r) => r.custody)])),
      watched: Object.fromEntries(ARM_NAMES.map((arm) => [arm, runs[arm].map((r) => r.watched)])),
    },
  };
}

/// Whether a contrast at a step of a family is one a claim rests on (the second addendum): the first question's at
/// every step, and the other two questions' at the steps of the third family with drones cut. Always by the primary
/// measure. A contrast that is no question's is description everywhere.
export function claimRestsOn(f, step, contrast) {
  if (!QUESTIONS.some((q) => q.contrast === contrast)) return false;
  return contrast === 'decentralized_minus_central' || (f.kind === 'cut_size' && step > 0);
}

/// The whole of the readings from the runs: the ideal baseline's (`baseline`: its scenario's path, its runs in each
/// arm and its length in seconds) and each family's (`runsAt(f, step)`: the runs of family `f` at `step` in each arm),
/// all on seeds 1 to `seeds`. A family's steps begin with its undisturbed one, against which the others are set; the
/// cells a claim rests on are marked, by the primary measure alone.
export function sweepFigures(baseline, runsAt, seeds) {
  const families = FAMILIES.map((f) => {
    if (f.steps[0] !== 0) fail(`${f.family}: its first step is not the undisturbed one`);
    const points = [];
    let undisturbed = null;
    for (const step of f.steps) {
      const runs = runsAt(f, step);
      if (step === 0) undisturbed = runs;
      const window = stepWindow(f, step);
      const figures = stepFigures(runs, window, f.run_s, step === 0 ? null : undisturbed);
      if (figures.seeds[1] !== seeds) fail(`${f.family} at ${step}: ${figures.seeds[1]} seeds, not ${seeds}`);
      for (const [contrast, d] of Object.entries(figures.measures.over_the_run.contrasts)) d.claim_rests_on_this = claimRestsOn(f, step, contrast);
      points.push({ step, window_s: window, committed_scenario: f.kind !== 'cut_size' && step === f.written, ...figures });
    }
    const family = { family: f.family, key: f.key, scenario: f.scenario, what: f.what, unit: f.unit, run_s: f.run_s, from_s: f.from_s, cut_s: f.cut_s ?? null, fleet: f.fleet ?? null, points };
    return {
      ...family,
      readings: Object.fromEntries(Object.keys(CONTRASTS).map((c) => [c, contrastReading(family, c)])),
      loss_reading: lossReading(family),
      opening_reading: openingReading(family),
    };
  });
  const ideal = { scenario: baseline.scenario, ...stepFigures(baseline.runs, null, baseline.run_s) };
  if (ideal.seeds[1] !== seeds) fail(`the ideal baseline: ${ideal.seeds[1]} seeds, not ${seeds}`);
  return {
    about:
      'Custody under four arms as the network is disrupted, from tools/metrics/why-decentralized.mjs at the commit that ' +
      'holds this file; the design is docs/specs/2026-11-22-why-decentralized.md with its four addenda: the arms are ' +
      'as the third has them, and each reads a claim by position, as the fourth says. Each step is the committed ' +
      'scenario with only its window changed, run in every arm on ' +
      `the same seeds, 1 to ${seeds}; in the third family the window is a cut of 240 s and the step is how many drones it ` +
      'puts on the far side from the station. measures holds every arm by every measure, share being the mean over ' +
      'seeds. The primary measure, over_the_run, is custody in the operator\'s picture against the truth by the M1 rule, ' +
      'the share of vehicle-ticks held over the whole run; inside_the_window and after_the_window are the same over the ' +
      'seconds the disruption lasts and from its end to the end of the run. The watched_ measures are the same rule read ' +
      'from each drone\'s own confirmed tracks, a vehicle counted while any drone\'s holds it, sampled once a second: ' +
      'what the team is doing whether or not the station hears it, never to be set against the picture\'s level, only ' +
      'arm against arm. contrasts are paired by seed, a minus b: their mean, its standard error, the seeds where a is ' +
      'lower, equal and higher, and whether the mean is within two standard errors of zero. The first three contrasts ' +
      'are the note\'s questions\'; claim_rests_on_this marks the cells the note names for a claim, by the primary ' +
      'measure alone, and every other cell is description. The fourth, central_minus_controller_alone, is description ' +
      `in every cell, and carries smallest_difference_it_could_show: ${DETECTABLE_SE} standard errors, the difference a ` +
      'cell shows beyond two standard errors four times in five. against_undisturbed sets a step against the same seeds ' +
      'at its family\'s step with no disruption, over the same seconds: each arm\'s loss (this step minus that one) and ' +
      'how each contrast moved. without_live_order is the share of drone-ticks a drone spent with no live order of the ' +
      'station\'s (every one of them in the decentralized arm). watched_before_the_window is the share of vehicles the ' +
      'team watches in the 10 s before the window opens: what is left to find when the disruption begins. ' +
      'seeds_where_the_controller_arms_are_one_run counts the seeds in which the three arms with a controller end on ' +
      'the same state digest: every seed where every order arrives. bytes_per_drone_second is every message sent by ' +
      'every node, the station included, as encoded, over the fleet\'s size and the run\'s length, a message counted ' +
      'once where it is sent; station_bytes_per_second is the station\'s own. by_10s is each arm\'s mean over seeds per ' +
      '10 s; by_seed is each run\'s custody and watch over the run. In a reading, a count of steps leaves out the ' +
      'undisturbed step, where no order lapses.',
    arms: Object.fromEntries(ARM_NAMES.map((arm) => [arm, { label: ARMS[arm].label, skein_run: ARMS[arm].flags.join(' ') || '(the scenario as written)' }])),
    questions: QUESTIONS,
    ideal_baseline: { ...ideal, reading: baselineReading(ideal) },
    families,
  };
}

/// JSON with each array of numbers on one line: the readings hold many, and a line a number would bury the rest.
export function compactJson(value) {
  const marked = JSON.stringify(
    value,
    (_, v) => (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number') ? `@@[${v.map((x) => JSON.stringify(x)).join(', ')}]@@` : v),
    2,
  );
  return `${marked.replace(/"@@\[/g, '[').replace(/\]@@"/g, ']')}\n`;
}

const f3 = (x) => x.toFixed(3);
const f4 = (x) => x.toFixed(4);
const signed = (x) => (x < 0 ? `−${f4(-x)}` : `+${f4(x)}`);
const stepName = (f, p) => (f.unit === 's' ? `${p.step} s` : `k = ${p.step}`);

/// One family's reading of one contrast by the primary measure, from its figures alone: at each step the two arms'
/// custody over the run, the paired difference with its standard error and whether it is beyond two of them; at each
/// disrupted step, how the difference moved against the undisturbed step; and the count either way over the disrupted
/// steps. The undisturbed step is given and not counted: no order lapses there. A contrast that is description alone
/// says so, and gives the smallest difference each cell could have shown.
export function contrastReading(f, contrast) {
  const [a, b] = CONTRASTS[contrast];
  const described = DESCRIBED.includes(contrast);
  const steps = f.points.map((p) => {
    const m = p.measures.over_the_run;
    const d = m.contrasts[contrast];
    const how = d.within_two_standard_errors ? 'within two standard errors of zero' : `${ARMS[d.mean > 0 ? a : b].name} higher beyond two standard errors`;
    const shown = described ? ` (the smallest difference the cell could have shown: ${f4(d.smallest_difference_it_could_show)})` : '';
    const moved = m.against_undisturbed
      ? `; against the undisturbed step the difference moved by ${signed(m.against_undisturbed.contrasts[contrast].mean)} ± ${f4(m.against_undisturbed.contrasts[contrast].standard_error)}`
      : '';
    return `${stepName(f, p)}: ${f3(m.share[a])} against ${f3(m.share[b])}, ${signed(d.mean)} ± ${f4(d.standard_error)}, ${how}${shown}${moved}`;
  });
  const disrupted = f.points.filter((p) => p.step !== 0).map((p) => p.measures.over_the_run.contrasts[contrast]);
  const up = disrupted.filter((d) => !d.within_two_standard_errors && d.mean > 0).length;
  const down = disrupted.filter((d) => !d.within_two_standard_errors && d.mean < 0).length;
  return (
    `${f.family}, ${ARMS[a].name} minus ${ARMS[b].name}${described ? ' (description: no claim rests on it)' : ''}, custody over the run, paired, ` +
    `± standard error, seeds 1–${f.points[0].seeds[1]}. ` +
    `${steps.join('. ')}. Of the ${disrupted.length} steps with a disruption, ${ARMS[a].name} is higher beyond two standard errors at ${up}, ` +
    `${ARMS[b].name} at ${down}, and neither at ${disrupted.length - up - down}.`
  );
}

/// One family's losses by the primary measure: at each disrupted step, each arm's custody over the run against the same
/// arm on the same seeds at the undisturbed step.
export function lossReading(f) {
  const steps = f.points
    .filter((p) => p.measures.over_the_run.against_undisturbed)
    .map((p) => {
      const loss = p.measures.over_the_run.against_undisturbed.loss;
      return `${stepName(f, p)}: ${ARM_NAMES.map((arm) => `${ARMS[arm].name} ${signed(loss[arm].mean)} ± ${f4(loss[arm].standard_error)}`).join(', ')}`;
    });
  return `${f.family}, each arm's custody over the run against its own undisturbed step, paired by seed, ± standard error. ${steps.join('. ')}.`;
}

/// The share of vehicles the team watches when a window opens, a percentage: the mean of the four arms' in the 10 s
/// before it. Every step of a family shares its runs until the window opens, so one step speaks for the family.
export function watchedAtOpening(p) {
  if (!p.watched_before_the_window) fail(`the step of ${p.step} has no window`);
  return 100 * mean(ARM_NAMES.map((arm) => p.watched_before_the_window[arm]));
}

/// One family's reading of what was left to find when its windows open.
export function openingReading(f) {
  const p = f.points.find((q) => q.watched_before_the_window) ?? fail(`${f.family}: no step with a window`);
  const pct = watchedAtOpening(p);
  return (
    `${f.family}: in the 10 s before a window opens, at ${f.from_s} s, the team watches ${pct.toFixed(1)} % of the vehicles ` +
    `(${ARM_NAMES.map((arm) => `${ARMS[arm].name} ${(100 * p.watched_before_the_window[arm]).toFixed(1)} %`).join(', ')}): ` +
    `${(100 - pct).toFixed(1)} % are not yet found, and a disruption there interrupts a search as well as a watch.`
  );
}

/// The committed readings checked against themselves, with no run made: every figure that derives from `by_seed` is
/// made again from it and compared. Those are both measures over the run (custody, and what the team watched) at every
/// step and on the ideal baseline: each arm's share, every contrast, each arm's loss against the undisturbed step and
/// how each contrast moved, the marks of the claim cells, and the prose readings. Returns where the file differs, an
/// empty list where it does not. (The measures inside a window and after it need each run's series, which the file
/// does not keep by seed.)
export function derivedMismatches(sweep) {
  const out = [];
  const same = (where, got, made) => {
    if (JSON.stringify(got) !== JSON.stringify(made)) out.push(where);
  };
  const runsOf = (p) => Object.fromEntries(ARM_NAMES.map((arm) => [
    arm,
    p.by_seed.custody[arm].map((custody, i) => ({ seed: i + 1, custody, watched: p.by_seed.watched[arm][i] })),
  ]));
  const check = (where, p, f, undisturbed) => {
    const runs = runsOf(p);
    for (const [key, series] of [['over_the_run', 'custody'], ['watched_over_the_run', 'watched']]) {
      const m = measure(runs, (r) => r[series], undisturbed, (r) => r[series]);
      if (f && key === 'over_the_run') {
        for (const [name, d] of Object.entries(m.contrasts)) d.claim_rests_on_this = claimRestsOn(f, p.step, name);
      }
      same(`${where}: ${key}`, p.measures[key], m);
    }
    same(`${where}: seeds`, p.seeds, [1, runs.decentralized.length]);
    return runs;
  };
  check('the ideal baseline', sweep.ideal_baseline, null, null);
  same('the ideal baseline: reading', sweep.ideal_baseline.reading, baselineReading(sweep.ideal_baseline));
  for (const f of sweep.families) {
    const known = FAMILIES.find((x) => x.key === f.key) ?? fail(`no family ${f.key}`);
    let undisturbed = null;
    for (const p of f.points) {
      const runs = check(`${f.family} at ${p.step}`, p, known, p.step === 0 ? null : (undisturbed ?? fail(`${f.family}: no undisturbed step first`)));
      if (p.step === 0) undisturbed = runs;
    }
    for (const name of Object.keys(CONTRASTS)) same(`${f.family}: the reading of ${name}`, f.readings[name], contrastReading(f, name));
    same(`${f.family}: the loss reading`, f.loss_reading, lossReading(f));
    same(`${f.family}: the opening reading`, f.opening_reading, openingReading(f));
  }
  return out;
}

/// The baseline check's sentence (the note: on the ideal channel the central arm should not lose to the auction).
export function baselineReading(b) {
  const m = b.measures.over_the_run;
  const d = m.contrasts.decentralized_minus_central;
  const verdict = d.mean > 2 * d.standard_error
    ? 'The central arm loses by more than two standard errors'
    : d.mean < -2 * d.standard_error
      ? 'The central arm is higher by more than two standard errors'
      : 'The two are within two standard errors of each other';
  return (
    `Baseline check, ${b.scenario} on the ideal channel, seeds ${b.seeds[0]}–${b.seeds[1]}: custody ` +
    `${f3(m.share.decentralized)} decentralized and ${f3(m.share.central)} central, a paired difference ` +
    `(decentralized minus central) of ${signed(d.mean)} with standard error ${f4(d.standard_error)}; the decentralized ` +
    `team is higher in ${d.seeds_higher} seeds and lower in ${d.seeds_lower}. ${verdict}.`
  );
}

// The charts, in the style of `skein custody-series --svg` (crates/skein-cli/src/lib.rs, `custody_svg`).
export const INK = '#1f2933';
export const MUTED = '#616e7c';
export const GRID = '#e4e7eb';
const BLUE = '#2a78d6';
const GREY = '#52606d';
const TEAL = '#0f766e';
const AMBER = '#b45309';
export const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const n1 = (x) => x.toFixed(1);

/// How each arm is drawn, in the order of the legend.
export const STYLE = {
  decentralized: { color: BLUE, dash: '' },
  central: { color: GREY, dash: ' stroke-dasharray="6 4"' },
  each_for_itself: { color: TEAL, dash: ' stroke-dasharray="8 3 2 3"' },
  controller_alone: { color: AMBER, dash: ' stroke-dasharray="2 3"' },
};
/// Each question's contrast is drawn in the colour of the arm it is the case for; the one that is description alone,
/// in the colour of the arm it is set against.
const CONTRAST_STYLE = {
  decentralized_minus_central: { color: BLUE, label: 'decentralized minus central' },
  each_for_itself_minus_controller_alone: { color: TEAL, label: 'each for itself minus controller alone' },
  central_minus_each_for_itself: { color: GREY, label: 'central minus each for itself' },
  central_minus_controller_alone: { color: AMBER, label: 'central minus controller alone', above: 'description, no claim rests on it:' },
};
/// A band about a contrast's line is this many standard errors either way.
export const BAND_SE = 2;

/// A y axis over `values`: the finest step that covers their range in at most six intervals, the range widened to whole
/// steps and kept inside [`min`, `max`]. With its grid lines, and the decimals its labels need.
export function axis(values, { min = -Infinity, max = Infinity } = {}) {
  const [a, b] = [Math.min(...values), Math.max(...values)];
  const steps = [0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5];
  for (const step of steps) {
    let lo = Math.max(min, Math.floor(a / step + 1e-9) * step);
    let hi = Math.min(max, Math.ceil(b / step - 1e-9) * step);
    if (!(hi > lo)) [lo, hi] = [Math.max(min, lo - step), Math.min(max, hi + step)];
    const n = Math.round((hi - lo) / step);
    if (n <= 6 || step === steps[steps.length - 1]) {
      return { lo, hi, step, decimals: step < 0.01 ? 3 : 2, lines: Array.from({ length: n + 1 }, (_, k) => lo + k * step) };
    }
  }
  return fail('no axis');
}

/// A difference as an axis label: signed, and a plain 0 at zero.
const difference = (x, decimals) => (Math.abs(x) < 1e-12 ? '0' : `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(decimals)}`);

/// A chart's frame: its opening tag, title and subtitle.
export function frame(W, H, title, subtitle) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" ` +
    `font-family="IBM Plex Sans, Arial, sans-serif" font-size="12" fill="${INK}">\n` +
    `<title>${xml(title)}</title>\n` +
    `<rect width="${W}" height="${H}" fill="#ffffff"/>\n` +
    `<text x="64" y="22" font-size="14" font-weight="600">${xml(title)}</text>\n` +
    `<text x="64" y="40" fill="${MUTED}">${xml(subtitle)}</text>\n`
  );
}

/// A legend under a chart's subtitle: each entry `[x, { color, dash }, label]` is a stroke as its line is drawn, from
/// `x`, and the line's name.
export function legend(entries) {
  let out = '';
  for (const [x, style, label] of entries) {
    out += `<line x1="${n1(x)}" x2="${n1(x + 28)}" y1="56" y2="56" stroke="${style.color}" stroke-width="2"${style.dash}/>\n`;
    out += `<text x="${n1(x + 34)}" y="60">${label}</text>\n`;
  }
  return out;
}

/// A chart's head: its frame, title, subtitle and the four arms' legend.
function head(W, H, title, subtitle) {
  return frame(W, H, title, subtitle) + legend([64, 192, 290, 482].map((x, i) => [x, STYLE[ARM_NAMES[i]], ARMS[ARM_NAMES[i]].label]));
}

/// The three columns of a chart, a family each, and where a step falls across one: in proportion to its seconds, or to
/// its drones cut.
function columns(sweep) {
  return sweep.families.map((f, i) => {
    const [x0, x1] = [58 + i * 226, 58 + i * 226 + 176];
    const last = f.points[f.points.length - 1].step;
    return { f, x0, x1, x: (p) => x0 + ((x1 - x0) * p.step) / last };
  });
}

/// One panel of a column: its grid and labels over [y0, y1], and each series as a line through the steps that have a
/// value, a marker a step. A series is `{ color, dash, values, marks, band, boxed }`, one entry a step: `values` null
/// where the step has none; `marks` false for a ring (a difference within two standard errors of zero), else a full
/// point; `band` the half-width of a band about the line, if it has one; `boxed` true for a cell a claim rests on,
/// drawn with a square about its marker. `signed` labels the axis as a difference and darkens its zero line. `label`
/// names the panel, and `above` is a line over the name.
function panel({ x0, x1, x }, [y0, y1], points, series, { signed: asDifference = false, min = -Infinity, max = Infinity, label = null, above = null } = {}) {
  const drawn = series.flatMap((s) => s.values.flatMap((v, i) => (v === null ? [] : [v - (s.band?.[i] ?? 0), v + (s.band?.[i] ?? 0)])));
  const a = axis(asDifference ? [0, ...drawn] : drawn, { min, max });
  const y = (v) => y1 - ((y1 - y0) * (v - a.lo)) / (a.hi - a.lo);
  let out = '';
  if (above) out += `<text x="${n1(x0)}" y="${y0 - 22}" fill="${MUTED}">${xml(above)}</text>\n`;
  if (label) out += `<text x="${n1(x0)}" y="${y0 - 8}" fill="${MUTED}">${xml(label)}</text>\n`;
  for (const c of a.lines) {
    const zero = asDifference && Math.abs(c) < 1e-12;
    out += `<line x1="${n1(x0)}" x2="${n1(x1)}" y1="${n1(y(c))}" y2="${n1(y(c))}" stroke="${zero ? MUTED : GRID}" stroke-width="1"/>\n`;
    out += `<text x="${n1(x0 - 6)}" y="${n1(y(c) + 4)}" text-anchor="end" font-size="11" fill="${MUTED}">${asDifference ? difference(c, a.decimals) : c.toFixed(a.decimals)}</text>\n`;
  }
  for (const s of series) {
    const at = points
      .map((p, i) => (s.values[i] === null ? null : [x(p), s.values[i], s.band?.[i] ?? 0, s.marks?.[i] ?? true, s.boxed?.[i] ?? false]))
      .filter((q) => q);
    if (at.length === 0) continue;
    if (s.band) {
      const upper = at.map(([px, v, b]) => `${n1(px)},${n1(y(v + b))}`);
      const lower = at.map(([px, v, b]) => `${n1(px)},${n1(y(v - b))}`).reverse();
      out += `<polygon fill="${s.color}" fill-opacity="0.16" points="${[...upper, ...lower].join(' ')}"/>\n`;
    }
    out += `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${s.dash} points="${at.map(([px, v]) => `${n1(px)},${n1(y(v))}`).join(' ')}"/>\n`;
    for (const [px, v, , full, boxed] of at) {
      if (boxed) out += `<rect x="${n1(px - 6)}" y="${n1(y(v) - 6)}" width="12" height="12" fill="none" stroke="${INK}" stroke-width="1"/>\n`;
      out += `<circle cx="${n1(px)}" cy="${n1(y(v))}" r="3" fill="${full ? s.color : '#ffffff'}" stroke="${s.color}" stroke-width="1.5"/>\n`;
    }
  }
  return out;
}

/// The steps along a column's foot, and what they are steps of.
function foot({ f, x0, x1, x }, y) {
  let out = '';
  for (const p of f.points) {
    const [first, second] = f.unit === 's' ? [`${Math.round((100 * p.step) / f.run_s)} %`, `${p.step} s`] : [`${p.step}`, ''];
    out += `<text x="${n1(x(p))}" y="${y}" text-anchor="middle" font-size="10" fill="${MUTED}">${first}</text>\n`;
    if (second) out += `<text x="${n1(x(p))}" y="${y + 13}" text-anchor="middle" font-size="10" fill="${MUTED}">${second}</text>\n`;
  }
  const what = f.unit === 's' ? `of the ${f.run_s} s run disrupted` : `of ${f.fleet} drones cut off, for ${f.cut_s} s`;
  return `${out}<text x="${n1((x0 + x1) / 2)}" y="${y + 30}" text-anchor="middle" fill="${MUTED}">${what}</text>\n`;
}

/// A chart's closing notes, a line each, ending `H - 8` from the top.
export function notes(H, lines) {
  return lines.map((line, i) => `<text x="64" y="${H - 8 - 15 * (lines.length - 1 - i)}" fill="${MUTED}">${xml(line)}</text>\n`).join('');
}

/// A chart of the sweep by one measure, a column a family. Above: the measure against the steps, a line an arm. Below
/// it, a row a contrast, paired by seed, with a band of two standard errors about it and a line at zero: the three
/// questions' and, last, the one that is description alone. A point of a contrast is full where it is beyond two
/// standard errors of zero, and a ring where it is not; it is boxed where a claim rests on it. `said` are the chart's
/// own closing notes, after the two every such chart carries.
function measureChart(sweep, key, title, subtitle, yLabel, said) {
  // The last row stands a line lower: its name has a line over it.
  const rows = [[92, 222], [262, 342], [382, 462], [502, 582], [636, 716]];
  const last = rows[rows.length - 1][1];
  const lines = [
    'Each panel has its own axis; no axis of the top row starts at 0. A band is two standard errors of the difference.',
    'A full point is a difference beyond two standard errors of zero; a ring is one within them.',
    ...said,
    'All arms: the same scenarios, seeds, sensors, flight and radio. With drones cut off, every cut lasts 240 s.',
  ];
  const [W, H] = [720, last + 70 + 15 * lines.length];
  let out = head(W, H, title, subtitle);
  for (const col of columns(sweep)) {
    const { f, x0 } = col;
    out += `<text x="${n1(x0)}" y="80" font-weight="600">${xml(f.family)}</text>\n`;
    // The arms, the solid line last so that it shows where they meet.
    const arms = [...ARM_NAMES].reverse().map((arm) => ({ ...STYLE[arm], values: f.points.map((p) => p.measures[key]?.share[arm] ?? null) }));
    out += panel(col, rows[0], f.points, arms, { min: 0, max: 1 });
    for (const [i, [name, style]] of Object.entries(CONTRAST_STYLE).entries()) {
      const of = (p) => p.measures[key]?.contrasts[name];
      out += panel(
        col,
        rows[i + 1],
        f.points,
        [{
          color: style.color,
          dash: '',
          values: f.points.map((p) => of(p)?.mean ?? null),
          band: f.points.map((p) => (of(p) ? BAND_SE * of(p).standard_error : 0)),
          marks: f.points.map((p) => !(of(p)?.within_two_standard_errors ?? false)),
          boxed: f.points.map((p) => of(p)?.claim_rests_on_this === true),
        }],
        { signed: true, label: style.label, above: style.above ?? null },
      );
    }
    out += foot(col, last + 16);
  }
  out += `<text transform="translate(14 ${n1((rows[0][0] + rows[0][1]) / 2)}) rotate(-90)" text-anchor="middle" fill="${MUTED}">${xml(yLabel)}</text>\n`;
  out += `<text transform="translate(14 ${n1((rows[1][0] + last) / 2)}) rotate(-90)" text-anchor="middle" fill="${MUTED}">paired difference</text>\n`;
  out += notes(H, lines);
  return `${out}</svg>\n`;
}

/// The headline chart: custody in the operator's picture over the run, the measure every claim rests on.
export function chart(sweep) {
  return measureChart(
    sweep,
    'over_the_run',
    'Custody against disruption · four arms',
    'Share of vehicle-ticks in custody in the operator\'s picture, against the truth, over the run; the mean over paired seeds',
    'share in custody',
    ['A boxed point is a cell a claim rests on. Every other point is description, and so is the whole of the last row.'],
  );
}

/// The chart of what the team watches, heard by the station or not: description, beside the measure claims rest on.
export function watchedChart(sweep) {
  return measureChart(
    sweep,
    'watched_over_the_run',
    'Watched by the team against disruption · four arms',
    'Share of vehicles some drone\'s own track holds, heard by the station or not, over the run; the mean over paired seeds',
    'share watched',
    [
      'Description: no claim rests on this chart. Its level is never set against the level of the operator\'s picture:',
      'one of fifty track lists passes the gate more easily than one fused picture. It is read arm against arm.',
    ],
  );
}

export const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/// The chart of the return after a cut: custody in the operator's picture per 10 s through the run, a line an arm, at
/// two steps of the cut-size family, the cut's window shaded. A panel a step. Its closing note says what share of the
/// vehicles the team watches when the cut opens, from the readings: the cut interrupts a search as well as a watch.
export function returnChart(sweep, steps = [30, 50]) {
  const f = sweep.families.find((x) => x.unit === 'drones') ?? fail('no family of cut sizes');
  const [W, X0, X1] = [720, 64, 700];
  const tops = steps.map((_, i) => 92 + i * 236);
  const H = tops[tops.length - 1] + 160 + 100;
  let found = null;
  let out = head(W, H, 'Custody through the run · the station lost to k of 50 drones for 240 s',
    'Share of vehicles in custody in the operator\'s picture per 10 s, plotted at each bin\'s centre; the mean over seeds');
  for (const [i, k] of steps.entries()) {
    const p = f.points.find((q) => q.step === k) ?? fail(`no step of ${k} drones`);
    const [y0, y1] = [tops[i], tops[i] + 160];
    const x = (t) => X0 + ((X1 - X0) * t) / f.run_s;
    const y = (c) => y1 - (y1 - y0) * c;
    const [from, to] = p.window_s;
    out += `<text x="${X0}" y="${y0 - 10}" font-weight="600">k = ${k}${k === f.fleet ? ' (the station alone on its side)' : ''}</text>\n`;
    out += `<rect x="${n1(x(from))}" y="${y0}" width="${n1(x(to) - x(from))}" height="${n1(y1 - y0)}" fill="#9aa5b1" fill-opacity="0.22"/>\n`;
    // The window's name stands over its band, clear of the lines: inside it they run anywhere from the top to zero.
    out += `<text x="${n1((x(from) + x(to)) / 2)}" y="${n1(y0 - 6)}" text-anchor="middle" fill="${MUTED}">cut ${clock(from)}–${clock(to)}</text>\n`;
    found ??= Math.round(watchedAtOpening(p));
    for (const c of [0, 0.25, 0.5, 0.75, 1]) {
      out += `<line x1="${X0}" x2="${X1}" y1="${n1(y(c))}" y2="${n1(y(c))}" stroke="${GRID}" stroke-width="1"/>\n`;
      out += `<text x="${X0 - 8}" y="${n1(y(c) + 4)}" text-anchor="end" fill="${MUTED}">${c}</text>\n`;
    }
    for (let t = 0; t <= f.run_s; t += 120) {
      out += `<text x="${n1(x(t))}" y="${n1(y1 + 18)}" text-anchor="middle" fill="${MUTED}">${clock(t)}</text>\n`;
    }
    for (const arm of [...ARM_NAMES].reverse()) {
      const points = p.by_10s.custody[arm].map((c, b) => `${n1(x((b + 0.5) * 10))},${n1(y(c))}`);
      out += `<polyline fill="none" stroke="${STYLE[arm].color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${STYLE[arm].dash} points="${points.join(' ')}"/>\n`;
    }
    out += `<text transform="translate(18 ${n1((y0 + y1) / 2)}) rotate(-90)" text-anchor="middle" fill="${MUTED}">share in custody</text>\n`;
  }
  out += `<text x="${n1((X0 + X1) / 2)}" y="${H - 60}" text-anchor="middle" fill="${MUTED}">time since the run began, m:ss</text>\n`;
  out += notes(H, [
    `In the 10 s before the cut opens the team watches ${found} % of the vehicles (the mean of the four arms):`,
    `about ${100 - found} % are not yet found, so the cut interrupts a search as well as a watch.`,
    'All arms: the same scenario, seeds, sensors, flight and radio.',
  ]);
  return `${out}</svg>\n`;
}

/// The charts, each with the name of its file beside the readings.
export function chartFiles(sweep) {
  return [['sweep.svg', chart(sweep)], ['watched.svg', watchedChart(sweep)], ['return.svg', returnChart(sweep)]];
}
