// The pure parts of tools/metrics/why-decentralized.mjs (design note docs/specs/2026-11-22-why-decentralized.md): each
// step's scenario from the committed one, a point's figures from its runs, where the paired difference changes sign,
// the reading and the chart. Tested by tools/metrics/why-decentralized.test.mjs (node --test).
import { paired, windowCustody } from './arms-lib.mjs';

export const fail = (why) => {
  throw new Error(`why-decentralized: ${why}`);
};

/// The sweep's two families (the note's table). `steps` are the seconds of the run disrupted, from `from_s`;
/// `committed` is the step the committed scenario is.
export const FAMILIES = [
  {
    key: 'cut_off',
    family: 'Cut Off',
    scenario: 'scenarios/cut-off.json',
    summary: 'docs/metrics/cut-off.json',
    what: '15 of 50 drones cut from the team and the station',
    window: 'link_cuts',
    run_s: 720,
    from_s: 300,
    steps: [0, 60, 120, 240, 360],
    committed: 120,
  },
  {
    key: 'valley_watch_contested',
    family: 'Valley Watch (contested)',
    scenario: 'scenarios/valley-watch-contested.json',
    summary: 'docs/metrics/valley-watch-contested.json',
    what: 'the source of interference on',
    window: 'jammers',
    run_s: 1200,
    from_s: 300,
    steps: [0, 150, 300, 600, 900],
    committed: 600,
  },
];

/// Seeds a point runs first, and the seeds it runs in all when its paired difference over the first is within two
/// standard errors of zero (the note: "more seeds where the paired difference is within two standard errors of zero").
/// One extension, fixed before any run.
export const SEEDS = 20;
export const SEEDS_EXTENDED = 60;
export const DT = 0.1;

const clone = (x) => JSON.parse(JSON.stringify(x));

/// The committed scenario's own window, [from_s, to_s], which a family must find as the note has it.
export function committedWindow(f, scenario) {
  if (f.window === 'link_cuts') {
    const cuts = scenario.link_cuts ?? [];
    if (cuts.length !== 1) fail(`${f.scenario}: ${cuts.length} link cuts, not one`);
    return [cuts[0].from_s, cuts[0].to_s];
  }
  const jammers = scenario.jammers ?? [];
  if (jammers.length !== 1 || jammers[0].on.length !== 1) fail(`${f.scenario}: not one source with one window`);
  return jammers[0].on[0];
}

/// The scenario of family `f` disrupted for `d` seconds: the committed `scenario` with its window's end moved, and
/// nothing else. No disruption: a cut cannot be empty, so the list of cuts is; a source's list of windows can.
/// `rebase` is prefixed to the terrain and roads paths, which are relative to the scenario's file.
export function stepScenario(f, scenario, d, rebase = '') {
  const [from, to] = committedWindow(f, scenario);
  if (from !== f.from_s || to !== f.from_s + f.committed || scenario.duration_s !== f.run_s) {
    fail(`${f.scenario} is not the note's: its window is ${from} to ${to} s of ${scenario.duration_s}`);
  }
  if (!f.steps.includes(d) || f.from_s + d > f.run_s) fail(`${f.family}: no step of ${d} s`);
  const s = clone(scenario);
  if (f.window === 'link_cuts') {
    if (d === 0) s.link_cuts = [];
    else s.link_cuts[0].to_s = f.from_s + d;
  } else {
    s.jammers[0].on = d === 0 ? [] : [[f.from_s, f.from_s + d]];
  }
  s.terrain = rebase + s.terrain;
  s.roads = rebase + s.roads;
  return s;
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

/// One run's figures (`skein run`'s summary): custody by the evaluator, and what was sent.
export function runFigures(r) {
  const seconds = r.ticks * DT;
  return {
    seed: r.seed,
    custody: r.evaluation.custody_fraction,
    bytes_per_drone_second: r.metrics.bytes_sent / (r.drones * seconds),
    station_bytes_per_second: r.metrics.bytes_by_node[0] / seconds,
    final_digest: r.final_digest,
    custody_by_10s: r.evaluation.custody_by_10s,
  };
}

/// Custody inside the window `[from, to]` s, of whole 10 s bins: each arm's mean over seeds, and the paired difference.
/// The whole run dilutes a disruption that touches part of it; this is the share of vehicle-ticks held while it lasts.
export function windowFigures(decentralized, central, [from, to]) {
  const inside = (runs) => runs.map((r) => ({ seed: r.seed, value: windowCustody(r.custody_by_10s, [from, to], 10).mean }));
  const [d, c] = [inside(decentralized), inside(central)];
  const delta = paired(d, c);
  return {
    window_s: [from, to],
    custody: { decentralized: mean(d.map((x) => x.value)), central: mean(c.map((x) => x.value)) },
    decentralized_minus_central: delta,
    within_two_standard_errors: undecided(delta),
  };
}

/// Whether a paired difference is within two standard errors of zero.
export const undecided = (delta) => Math.abs(delta.mean) <= 2 * delta.standard_error;

/// A point's figures from its runs in each arm, in the same seed order: over the whole run, and inside `window`, the
/// seconds the disruption lasts, if it has any.
export function pointFigures(decentralized, central, window = null) {
  const seeds = decentralized.map((r) => r.seed);
  if (central.length !== seeds.length || central.some((r, i) => r.seed !== seeds[i]) || seeds.some((s, i) => s !== i + 1)) {
    fail('the two arms are not the same seeds, from 1');
  }
  const custody = (runs) => runs.map((r) => ({ seed: r.seed, value: r.custody }));
  const delta = paired(custody(decentralized), custody(central));
  const each = (key) => ({ decentralized: mean(decentralized.map((r) => r[key])), central: mean(central.map((r) => r[key])) });
  return {
    seeds: [1, seeds.length],
    custody: each('custody'),
    decentralized_minus_central: delta,
    within_two_standard_errors: undecided(delta),
    bytes_per_drone_second: each('bytes_per_drone_second'),
    station_bytes_per_second: each('station_bytes_per_second'),
    in_window: window ? windowFigures(decentralized, central, window) : null,
    custody_by_seed: {
      decentralized: decentralized.map((r) => r.custody),
      central: central.map((r) => r.custody),
    },
  };
}

/// Where a family's paired difference changes sign between two steps next to each other, in a run of `runS` seconds:
/// the steps, the differences at them, and where a straight line between the two means is zero. A difference of
/// exactly zero is no sign.
export function signChanges(points, runS) {
  const out = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const [a, b] = [points[i], points[i + 1]];
    const [x, y] = [a.decentralized_minus_central.mean, b.decentralized_minus_central.mean];
    if (!(x * y < 0)) continue;
    const at = a.disrupted_s + ((b.disrupted_s - a.disrupted_s) * x) / (x - y);
    out.push({
      between_s: [a.disrupted_s, b.disrupted_s],
      differences: [x, y],
      decided_at_both_ends: !a.within_two_standard_errors && !b.within_two_standard_errors,
      line_crosses_at_s: at,
      line_crosses_at_share_of_run: at / runS,
    });
  }
  return out;
}

const f3 = (x) => x.toFixed(3);
const f4 = (x) => x.toFixed(4);
const signed = (x) => (x < 0 ? `−${f4(-x)}` : `+${f4(x)}`);
const pct = (x) => `${(100 * x).toFixed(1)} %`;
const who = (delta) => (delta.mean > 0 ? 'the decentralized team higher' : delta.mean < 0 ? 'the central arm higher' : 'no difference');

/// The baseline check's sentence (the note: on the ideal channel the central arm should not lose to the auction).
export function baselineReading(b) {
  const d = b.decentralized_minus_central;
  const verdict = d.mean > 2 * d.standard_error
    ? 'The central arm loses by more than two standard errors'
    : d.mean < -2 * d.standard_error
      ? 'The central arm is higher by more than two standard errors'
      : 'The two are within two standard errors of each other';
  return (
    `Baseline check, ${b.scenario} on the ideal channel, seeds ${b.seeds[0]}–${b.seeds[1]}: custody ` +
    `${f3(b.custody.decentralized)} decentralized and ${f3(b.custody.central)} central, a paired difference ` +
    `(decentralized minus central) of ${signed(d.mean)} with standard error ${f4(d.standard_error)}; the decentralized ` +
    `team is higher in ${d.seeds_higher} seeds and lower in ${d.seeds_lower}. ${verdict}.`
  );
}

/// One family's reading, from its figures alone: each step's difference and whether it is beyond two standard errors,
/// and where the sign changes.
export function familyReading(f) {
  const steps = f.points
    .map((p) => {
      const d = p.decentralized_minus_central;
      const how = (x, delta) => (x.within_two_standard_errors ? 'within two standard errors of zero' : `${who(delta)} beyond two standard errors`);
      const w = p.in_window;
      const inside = w
        ? `; inside the window ${f3(w.custody.decentralized)} against ${f3(w.custody.central)}, ` +
          `${signed(w.decentralized_minus_central.mean)} ± ${f4(w.decentralized_minus_central.standard_error)}, ${how(w, w.decentralized_minus_central)}`
        : '';
      return (
        `${p.disrupted_s} s (${pct(p.share_of_run)} of the run, ${p.seeds[1]} seeds): ${f3(p.custody.decentralized)} ` +
        `against ${f3(p.custody.central)}, ${signed(d.mean)} ± ${f4(d.standard_error)}, ${how(p, d)}${inside}`
      );
    })
    .join('; ');
  const decided = f.points.filter((p) => !p.within_two_standard_errors);
  const signs = new Set(decided.map((p) => Math.sign(p.decentralized_minus_central.mean)));
  const changes = f.sign_changes.length === 0
    ? 'The mean difference keeps one sign across the steps.'
    : `The mean difference changes sign ${f.sign_changes
      .map((c) => `between ${c.between_s[0]} and ${c.between_s[1]} s (a straight line between the two means is zero at ` +
        `${Math.round(c.line_crosses_at_s)} s, ${pct(c.line_crosses_at_share_of_run)} of the run; ` +
        `${c.decided_at_both_ends ? 'both ends are beyond two standard errors' : 'at least one end is within two standard errors of zero, so the change is not established'})`)
      .join(' and ')}.`;
  const established = signs.size === 2
    ? 'Steps beyond two standard errors fall on both sides: the lines cross.'
    : signs.size === 1
      ? `Every step beyond two standard errors has ${signs.has(1) ? 'the decentralized team' : 'the central arm'} higher: no crossing is established.`
      : 'No step is beyond two standard errors: the arms are not told apart.';
  return `${f.family} (${f.what} for d seconds of ${f.run_s}, from ${f.from_s} s), decentralized against central, paired difference ± standard error. ${steps}. ${changes} ${established}`;
}

// The chart, in the style of `skein custody-series --svg` (crates/skein-cli/src/lib.rs, `custody_svg`).
const INK = '#1f2933';
const MUTED = '#616e7c';
const GRID = '#e4e7eb';
const BLUE = '#2a78d6';
const GREY = '#52606d';
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n1 = (x) => x.toFixed(1);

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

/// The chart of a sweep, a column a family. Above: custody against the share of the run disrupted, a line an arm, with a
/// band of two standard errors of the paired difference about the decentralized line. Below, since the arms lie close:
/// the paired difference itself, decentralized minus central, with the same band about it and a line at zero; the two
/// are told apart where the band clears zero. Each sign change of the mean difference is marked.
export function chart(sweep) {
  const [W, H] = [720, 490];
  const top = [92, 232];
  const low = [270, 380];
  const panels = sweep.families.map((f, i) => ({ f, x0: 64 + i * 340, x1: 64 + i * 340 + 286 }));
  const band = (p) => 2 * p.decentralized_minus_central.standard_error;
  const title = 'Custody against disruption · decentralized team and central controller';
  let out =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" ` +
    `font-family="IBM Plex Sans, Arial, sans-serif" font-size="12" fill="${INK}">\n` +
    `<title>${xml(title)}</title>\n` +
    `<rect width="${W}" height="${H}" fill="#ffffff"/>\n` +
    `<text x="64" y="22" font-size="14" font-weight="600">${xml(title)}</text>\n` +
    `<text x="64" y="40" fill="${MUTED}">Share of vehicle-ticks in custody, by the evaluator against the truth; the mean over paired seeds at each step</text>\n`;
  out +=
    `<line x1="64.0" x2="92.0" y1="56" y2="56" stroke="${BLUE}" stroke-width="2"/>\n` +
    `<text x="98.0" y="60">decentralized (as built)</text>\n` +
    `<line x1="254.0" x2="282.0" y1="56" y2="56" stroke="${GREY}" stroke-width="2" stroke-dasharray="6 4"/>\n` +
    `<text x="288.0" y="60">central controller with fallback</text>\n` +
    `<rect x="484.0" y="50" width="28.0" height="12" fill="${BLUE}" fill-opacity="0.16"/>\n` +
    `<text x="518.0" y="60">± 2 standard errors of the difference</text>\n`;
  for (const { f, x0, x1 } of panels) {
    const last = f.points[f.points.length - 1].share_of_run;
    const x = (share) => x0 + ((x1 - x0) * share) / last;
    const custody = axis(
      f.points.flatMap((p) => [p.custody.central, p.custody.decentralized - band(p), p.custody.decentralized + band(p)]),
      { min: 0, max: 1 },
    );
    const delta = axis(f.points.flatMap((p) => [0, p.decentralized_minus_central.mean - band(p), p.decentralized_minus_central.mean + band(p)]));
    const scale = ([y0, y1], a) => (v) => y1 - ((y1 - y0) * (v - a.lo)) / (a.hi - a.lo);
    const [yc, yd] = [scale(top, custody), scale(low, delta)];
    out += `<text x="${n1(x0)}" y="80" font-weight="600">${xml(f.family)}</text>\n`;
    for (const c of custody.lines) {
      out += `<line x1="${n1(x0)}" x2="${n1(x1)}" y1="${n1(yc(c))}" y2="${n1(yc(c))}" stroke="${GRID}" stroke-width="1"/>\n`;
      out += `<text x="${n1(x0 - 8)}" y="${n1(yc(c) + 4)}" text-anchor="end" fill="${MUTED}">${c.toFixed(custody.decimals)}</text>\n`;
    }
    for (const c of delta.lines) {
      const zero = Math.abs(c) < 1e-12;
      out += `<line x1="${n1(x0)}" x2="${n1(x1)}" y1="${n1(yd(c))}" y2="${n1(yd(c))}" stroke="${zero ? MUTED : GRID}" stroke-width="1"/>\n`;
      out += `<text x="${n1(x0 - 8)}" y="${n1(yd(c) + 4)}" text-anchor="end" fill="${MUTED}">${difference(c, delta.decimals)}</text>\n`;
    }
    out += `<text x="${n1(x0)}" y="${low[0] - 10}" fill="${MUTED}">decentralized minus central</text>\n`;
    for (const p of f.points) {
      out += `<text x="${n1(x(p.share_of_run))}" y="${low[1] + 18}" text-anchor="middle" fill="${MUTED}">${Math.round(100 * p.share_of_run)} %</text>\n`;
      out += `<text x="${n1(x(p.share_of_run))}" y="${low[1] + 33}" text-anchor="middle" fill="${MUTED}">${p.disrupted_s} s</text>\n`;
    }
    out += `<text x="${n1((x0 + x1) / 2)}" y="${low[1] + 54}" text-anchor="middle" fill="${MUTED}">share of the ${f.run_s} s run disrupted, and seconds</text>\n`;
    for (const c of f.sign_changes) {
      const cx = x(c.line_crosses_at_share_of_run);
      out += `<line x1="${n1(cx)}" x2="${n1(cx)}" y1="${top[0]}" y2="${low[1]}" stroke="${MUTED}" stroke-width="1" stroke-dasharray="2 3"/>\n`;
      const anchor = cx > (x0 + x1) / 2 ? 'end' : 'start';
      const label = c.decided_at_both_ends ? 'the lines cross' : 'the means cross (not established)';
      out += `<text x="${n1(cx + (anchor === 'end' ? -5 : 5))}" y="${top[0] + 12}" text-anchor="${anchor}" fill="${MUTED}">${label}</text>\n`;
    }
    // Above: the band about the decentralized line, then the arms, the dashed one first so both show where they meet.
    const along = (ys) => f.points.map((p, i) => `${n1(x(p.share_of_run))},${n1(ys[i])}`);
    const upper = along(f.points.map((p) => yc(p.custody.decentralized + band(p))));
    const lower = along(f.points.map((p) => yc(p.custody.decentralized - band(p)))).reverse();
    out += `<polygon fill="${BLUE}" fill-opacity="0.16" points="${[...upper, ...lower].join(' ')}"/>\n`;
    for (const [arm, color, dash] of [['central', GREY, ' stroke-dasharray="6 4"'], ['decentralized', BLUE, '']]) {
      out += `<polyline fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${dash} points="${along(f.points.map((p) => yc(p.custody[arm]))).join(' ')}"/>\n`;
      for (const p of f.points) out += `<circle cx="${n1(x(p.share_of_run))}" cy="${n1(yc(p.custody[arm]))}" r="3" fill="${color}"/>\n`;
    }
    // Below: the difference and its band.
    const means = f.points.map((p) => p.decentralized_minus_central.mean);
    const above = along(f.points.map((p, i) => yd(means[i] + band(p))));
    const below = along(f.points.map((p, i) => yd(means[i] - band(p)))).reverse();
    out += `<polygon fill="${BLUE}" fill-opacity="0.16" points="${[...above, ...below].join(' ')}"/>\n`;
    out += `<polyline fill="none" stroke="${INK}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${along(means.map(yd)).join(' ')}"/>\n`;
    for (const [i, p] of f.points.entries()) {
      // A step told apart from zero is a full point; one within two standard errors, a ring.
      const fill = p.within_two_standard_errors ? '#ffffff' : INK;
      out += `<circle cx="${n1(x(p.share_of_run))}" cy="${n1(yd(means[i]))}" r="3" fill="${fill}" stroke="${INK}" stroke-width="1.5"/>\n`;
    }
  }
  out += `<text transform="translate(18 ${n1((top[0] + top[1]) / 2)}) rotate(-90)" text-anchor="middle" fill="${MUTED}">share in custody</text>\n`;
  out += `<text transform="translate(18 ${n1((low[0] + low[1]) / 2)}) rotate(-90)" text-anchor="middle" fill="${MUTED}">difference</text>\n`;
  const notes = [
    'Each panel has its own custody axis, and none starts at 0.',
    'Below, a full point is a difference beyond two standard errors of zero; a ring is one within them.',
    'Both arms: the same scenarios, seeds, sensors, flight and radio.',
  ];
  for (const [i, note] of notes.entries()) out += `<text x="64" y="${H - 38 + 15 * i}" fill="${MUTED}">${note}</text>\n`;
  return `${out}</svg>\n`;
}
