// The pure parts of tools/metrics/why-decentralized.mjs (design note docs/specs/2026-11-22-why-decentralized.md and its
// two addenda): each step's scenario from the committed one, a step's figures from its runs in each arm and by each
// measure, the three contrasts, each arm's loss against its family's undisturbed step, the readings and the charts.
// Tested by tools/metrics/why-decentralized.test.mjs (node --test).
import { paired, windowCustody } from './arms-lib.mjs';

export const fail = (why) => {
  throw new Error(`why-decentralized: ${why}`);
};

/// The arms (the second addendum's table), each with its `skein run` flags and the name `skein run` gives it. The
/// three with a controller share the station's round, the message and the 10 s life of an order, and differ only in
/// what a drone does with no live order.
export const ARMS = {
  decentralized: { flags: [], run: undefined, label: 'decentralized' },
  central: { flags: ['--allocation', 'central'], run: 'allocation central', label: 'central' },
  each_for_itself: { flags: ['--allocation', 'central', '--fallback', 'solo'], run: 'allocation central, fallback solo', label: 'central, each for itself' },
  controller_alone: { flags: ['--allocation', 'central', '--fallback', 'none'], run: 'allocation central, fallback none', label: 'controller alone' },
};
export const ARM_NAMES = Object.keys(ARMS);

/// The questions, each with its one contrast (the second addendum): `[a, b]` is a minus b, paired by seed.
export const CONTRASTS = {
  decentralized_minus_central: ['decentralized', 'central'],
  each_for_itself_minus_controller_alone: ['each_for_itself', 'controller_alone'],
  central_minus_each_for_itself: ['central', 'each_for_itself'],
};
export const QUESTIONS = [
  {
    question: 'Does the decentralized team hold more than the central arm as disruption grows?',
    contrast: 'decentralized_minus_central',
    rests_on: 'custody over the run, at every step: the first result\'s question, run again after the ring fix',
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

const mean = (xs) => xs.reduce((x, y) => x + y, 0) / xs.length;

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

/// The four arms by one reading, `value` of a run: each arm's mean over seeds, and the three contrasts, paired by seed.
/// With `undisturbed`, the same arms' runs of the same seeds at the family's step with no disruption, and
/// `valueUndisturbed`, the same reading of those runs over the same seconds: each arm's loss against it (this step
/// minus the undisturbed one), and how each contrast moves (the contrast here minus the contrast there).
export function measure(runs, value, undisturbed = null, valueUndisturbed = value) {
  const here = Object.fromEntries(ARM_NAMES.map((arm) => [arm, values(runs[arm], value)]));
  const out = {
    share: Object.fromEntries(ARM_NAMES.map((arm) => [arm, mean(here[arm].map((x) => x.value))])),
    contrasts: Object.fromEntries(Object.entries(CONTRASTS).map(([name, [a, b]]) => [name, against(here[a], here[b])])),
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

/// A step's figures from its runs in each arm, all on the same seeds from 1.
/// - `measures`: the four arms by each of `MEASURES`. `window` is the disruption's [from, to] in seconds, `null` for a
///   step with none; the measures that need one are then `null`, as is "after the window" where the window ends with
///   the run. With `undisturbed`, the family's runs at its step with no disruption, each measure carries each arm's
///   loss against that step over the same seconds, and how each contrast moves.
/// - `without_live_order`: the share of drone-ticks with no live order, over the run and inside the window.
/// - `by_10s`: each arm's mean over seeds, per 10 s, of custody, of what the team watched and of the share with no
///   live order.
/// - `by_seed`: custody over the run and what the team watched over the run, seed by seed, so that a sample of runs
///   can be checked against the file.
export function stepFigures(runs, window, runS, undisturbed = null) {
  const n = runs.decentralized.length;
  for (const arm of ARM_NAMES) {
    if (runs[arm].length !== n || n < 2 || runs[arm].some((r, i) => r.seed !== i + 1)) fail('the arms are not the same seeds, from 1');
    if (undisturbed && (undisturbed[arm].length !== n || undisturbed[arm].some((r, i) => r.seed !== i + 1))) fail('the undisturbed step is not the same seeds');
  }
  const after = window && window[1] < runS ? [window[1], runS] : null;
  const spans = { run: null, inside: window, after };
  const reading = (series, span) => (span ? (r) => windowCustody(r[`${series}_by_10s`], span, 10).mean : (r) => r[series]);
  const measures = {};
  for (const [key, , series, which] of MEASURES) {
    const span = spans[which];
    if (which !== 'run' && !span) {
      measures[key] = null;
      continue;
    }
    const m = measure(runs, reading(series, span), undisturbed, reading(series, span));
    measures[key] = span ? { window_s: span, ...m } : m;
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
    bytes_per_drone_second: each((r) => r.bytes_per_drone_second),
    station_bytes_per_second: each((r) => r.station_bytes_per_second),
    by_10s: { custody: series('custody_by_10s'), watched: series('watched_by_10s'), without_live_order: series('without_order_by_10s') },
    by_seed: {
      custody: Object.fromEntries(ARM_NAMES.map((arm) => [arm, runs[arm].map((r) => r.custody)])),
      watched: Object.fromEntries(ARM_NAMES.map((arm) => [arm, runs[arm].map((r) => r.watched)])),
    },
  };
}

/// Whether a contrast at a step of a family is one a claim rests on (the second addendum): the first question's at
/// every step, and the other two at the steps of the third family with drones cut. Always by the primary measure.
export function claimRestsOn(f, step, contrast) {
  return contrast === 'decentralized_minus_central' || (f.kind === 'cut_size' && step > 0);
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
/// disrupted step, how the difference moved against the undisturbed step; and the count either way.
export function contrastReading(f, contrast) {
  const [a, b] = CONTRASTS[contrast];
  const steps = f.points.map((p) => {
    const m = p.measures.over_the_run;
    const d = m.contrasts[contrast];
    const how = d.within_two_standard_errors ? 'within two standard errors of zero' : `${ARMS[d.mean > 0 ? a : b].label} higher beyond two standard errors`;
    const moved = m.against_undisturbed
      ? `; against the undisturbed step the difference moved by ${signed(m.against_undisturbed.contrasts[contrast].mean)} ± ${f4(m.against_undisturbed.contrasts[contrast].standard_error)}`
      : '';
    return `${stepName(f, p)}: ${f3(m.share[a])} against ${f3(m.share[b])}, ${signed(d.mean)} ± ${f4(d.standard_error)}, ${how}${moved}`;
  });
  const all = f.points.map((p) => p.measures.over_the_run.contrasts[contrast]);
  const up = all.filter((d) => !d.within_two_standard_errors && d.mean > 0).length;
  const down = all.filter((d) => !d.within_two_standard_errors && d.mean < 0).length;
  return (
    `${f.family}, ${ARMS[a].label} minus ${ARMS[b].label}, custody over the run, paired, ± standard error, seeds 1–${f.points[0].seeds[1]}. ` +
    `${steps.join('. ')}. Of ${all.length} steps, ${ARMS[a].label} is higher beyond two standard errors at ${up}, ${ARMS[b].label} at ${down}, ` +
    `and neither at ${all.length - up - down}.`
  );
}

/// One family's losses by the primary measure: at each disrupted step, each arm's custody over the run against the same
/// arm on the same seeds at the undisturbed step.
export function lossReading(f) {
  const steps = f.points
    .filter((p) => p.measures.over_the_run.against_undisturbed)
    .map((p) => {
      const loss = p.measures.over_the_run.against_undisturbed.loss;
      return `${stepName(f, p)}: ${ARM_NAMES.map((arm) => `${ARMS[arm].label} ${signed(loss[arm].mean)} ± ${f4(loss[arm].standard_error)}`).join(', ')}`;
    });
  return `${f.family}, each arm's custody over the run against its own undisturbed step, paired by seed, ± standard error. ${steps.join('. ')}.`;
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
const INK = '#1f2933';
const MUTED = '#616e7c';
const GRID = '#e4e7eb';
const BLUE = '#2a78d6';
const GREY = '#52606d';
const TEAL = '#0f766e';
const AMBER = '#b45309';
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n1 = (x) => x.toFixed(1);

/// How each arm is drawn, in the order of the legend.
const STYLE = {
  decentralized: { color: BLUE, dash: '' },
  central: { color: GREY, dash: ' stroke-dasharray="6 4"' },
  each_for_itself: { color: TEAL, dash: ' stroke-dasharray="8 3 2 3"' },
  controller_alone: { color: AMBER, dash: ' stroke-dasharray="2 3"' },
};
/// Each contrast is drawn in the colour of the arm it is the case for.
const CONTRAST_STYLE = {
  decentralized_minus_central: { color: BLUE, label: 'decentralized minus central' },
  each_for_itself_minus_controller_alone: { color: TEAL, label: 'each for itself minus controller alone' },
  central_minus_each_for_itself: { color: GREY, label: 'central minus each for itself' },
};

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

/// A chart's head: its frame, title, subtitle and the four arms' legend.
function head(W, H, title, subtitle) {
  let out =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" ` +
    `font-family="IBM Plex Sans, Arial, sans-serif" font-size="12" fill="${INK}">\n` +
    `<title>${xml(title)}</title>\n` +
    `<rect width="${W}" height="${H}" fill="#ffffff"/>\n` +
    `<text x="64" y="22" font-size="14" font-weight="600">${xml(title)}</text>\n` +
    `<text x="64" y="40" fill="${MUTED}">${xml(subtitle)}</text>\n`;
  for (const [i, x] of [64, 192, 290, 482].entries()) {
    const arm = ARM_NAMES[i];
    out += `<line x1="${n1(x)}" x2="${n1(x + 28)}" y1="56" y2="56" stroke="${STYLE[arm].color}" stroke-width="2"${STYLE[arm].dash}/>\n`;
    out += `<text x="${n1(x + 34)}" y="60">${ARMS[arm].label}</text>\n`;
  }
  return out;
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
/// value, a marker a step. A series is `{ color, dash, values, marks, band }`, one entry a step: `values` null where
/// the step has none; `marks` false for a ring (a difference within two standard errors of zero), else a full point;
/// `band` the half-width of a band about the line, if it has one. `signed` labels the axis as a difference and
/// darkens its zero line.
function panel({ x0, x1, x }, [y0, y1], points, series, { signed: asDifference = false, min = -Infinity, max = Infinity, label = null } = {}) {
  const drawn = series.flatMap((s) => s.values.flatMap((v, i) => (v === null ? [] : [v - (s.band?.[i] ?? 0), v + (s.band?.[i] ?? 0)])));
  const a = axis(asDifference ? [0, ...drawn] : drawn, { min, max });
  const y = (v) => y1 - ((y1 - y0) * (v - a.lo)) / (a.hi - a.lo);
  let out = '';
  if (label) out += `<text x="${n1(x0)}" y="${y0 - 8}" fill="${MUTED}">${xml(label)}</text>\n`;
  for (const c of a.lines) {
    const zero = asDifference && Math.abs(c) < 1e-12;
    out += `<line x1="${n1(x0)}" x2="${n1(x1)}" y1="${n1(y(c))}" y2="${n1(y(c))}" stroke="${zero ? MUTED : GRID}" stroke-width="1"/>\n`;
    out += `<text x="${n1(x0 - 6)}" y="${n1(y(c) + 4)}" text-anchor="end" font-size="11" fill="${MUTED}">${asDifference ? difference(c, a.decimals) : c.toFixed(a.decimals)}</text>\n`;
  }
  for (const s of series) {
    const at = points.map((p, i) => (s.values[i] === null ? null : [x(p), s.values[i], s.band?.[i] ?? 0, s.marks?.[i] ?? true])).filter((q) => q);
    if (at.length === 0) continue;
    if (s.band) {
      const upper = at.map(([px, v, b]) => `${n1(px)},${n1(y(v + b))}`);
      const lower = at.map(([px, v, b]) => `${n1(px)},${n1(y(v - b))}`).reverse();
      out += `<polygon fill="${s.color}" fill-opacity="0.16" points="${[...upper, ...lower].join(' ')}"/>\n`;
    }
    out += `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${s.dash} points="${at.map(([px, v]) => `${n1(px)},${n1(y(v))}`).join(' ')}"/>\n`;
    for (const [px, v, , full] of at) {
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
function notes(H, lines) {
  return lines.map((line, i) => `<text x="64" y="${H - 8 - 15 * (lines.length - 1 - i)}" fill="${MUTED}">${xml(line)}</text>\n`).join('');
}

/// A chart of the sweep by one measure, a column a family. Above: the measure against the steps, a line an arm. Below
/// it, a row a question: the question's contrast, paired by seed, with a band of two standard errors about it and a
/// line at zero. A point of a contrast is full where it is beyond two standard errors of zero, and a ring where it is
/// not.
function measureChart(sweep, key, title, subtitle, yLabel) {
  const [W, H] = [720, 704];
  const rows = [[92, 222], [262, 342], [382, 462], [502, 582]];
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
          band: f.points.map((p) => (of(p) ? 2 * of(p).standard_error : 0)),
          marks: f.points.map((p) => !(of(p)?.within_two_standard_errors ?? false)),
        }],
        { signed: true, label: style.label },
      );
    }
    out += foot(col, rows[3][1] + 16);
  }
  out += `<text transform="translate(14 ${n1((rows[0][0] + rows[0][1]) / 2)}) rotate(-90)" text-anchor="middle" fill="${MUTED}">${xml(yLabel)}</text>\n`;
  out += `<text transform="translate(14 ${n1((rows[1][0] + rows[3][1]) / 2)}) rotate(-90)" text-anchor="middle" fill="${MUTED}">paired difference</text>\n`;
  out += notes(H, [
    'Each panel has its own axis; no axis of the top row starts at 0. A band is two standard errors of the difference.',
    'A full point is a difference beyond two standard errors of zero; a ring is one within them.',
    'All arms: the same scenarios, seeds, sensors, flight and radio. With drones cut off, every cut lasts 240 s.',
  ]);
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
  );
}

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/// The chart of the return after a cut: custody in the operator's picture per 10 s through the run, a line an arm, at
/// two steps of the cut-size family, the cut's window shaded. A panel a step.
export function returnChart(sweep, steps = [30, 50]) {
  const f = sweep.families.find((x) => x.unit === 'drones') ?? fail('no family of cut sizes');
  const [W, X0, X1] = [720, 64, 700];
  const tops = steps.map((_, i) => 92 + i * 236);
  const H = tops[tops.length - 1] + 160 + 70;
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
    out += `<text x="${n1(x(from) + 5)}" y="${n1(y1 - 8)}" fill="${MUTED}">cut ${clock(from)}–${clock(to)}</text>\n`;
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
  out += `<text x="${n1((X0 + X1) / 2)}" y="${H - 30}" text-anchor="middle" fill="${MUTED}">time since the run began, m:ss</text>\n`;
  out += notes(H, ['All arms: the same scenario, seeds, sensors, flight and radio.']);
  return `${out}</svg>\n`;
}
