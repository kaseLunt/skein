// The pure parts of tools/metrics/arms.mjs: how the paired arms' figures are summarised and read.
// Tested by tools/metrics/arms.test.mjs (node --test).

export const fail = (why) => {
  throw new Error(`arms: ${why}`);
};

/// A share as a percentage to one decimal place.
export const pct = (x) => (x > 0 && x < 0.0005 ? '< 0.1' : (100 * x).toFixed(1));
export const f3 = (x) => x.toFixed(3);
export const f4 = (x) => x.toFixed(4);
const signed = (x) => (x < 0 ? `−${f4(-x)}` : `+${f4(x)}`);
const span = (b, bin) => `(${b * bin}, ${(b + 1) * bin}] s`;

/// A picture age's 95th percentile as the evidence prints it. `p95_s` is null with samples present
/// when more than 5 % of them are at or past the 60 s cap (`AgeSummary`): the percentile is then at
/// least 60 s, and the share past the cap says how much of the picture is that old.
export function p95Text(age, unit) {
  if (age.samples === 0) return 'no samples';
  const past = age.past_cap > 0 ? ` (${pct(age.past_cap / age.samples)} % of ${unit} at 60 s or more)` : '';
  return age.p95_s === null ? `≥ 60 s${past}` : `${age.p95_s} s${past}`;
}

/// One run's figures (`skein run`'s summary).
export function runFigures(r) {
  const e = r.evaluation;
  return {
    arm: r.arm ?? 'as written',
    final_digest: r.final_digest,
    custody: e.custody_fraction,
    mesh_contact: e.mesh_contact,
    picture_age: e.picture_age,
    picture_age_p95: {
      track: p95Text(e.picture_age.track, 'track-seconds'),
      heartbeat: p95Text(e.picture_age.heartbeat, 'drone-seconds'),
    },
    channel: r.channel ?? null,
  };
}

/// Why an ideal run's mesh contact reads under 1, from its own figures. A drone the station has
/// never heard counts as unheard; once heard, it stays heard while its newest heartbeat is at most
/// `contactS` old. If no heartbeat age ever reaches `contactS` (its maximum counts the time before
/// the first arrival too), every unheard drone-tick falls before that drone's first heartbeat lands,
/// and the unheard time per drone is the mean wait for it. `dt` is the tick, s.
export function startUp(r, contactS, dt) {
  if (r.channel) fail(`${r.scenario}: the start-up reading is the ideal channel's`);
  const maxAge = r.evaluation.picture_age.heartbeat.max_s;
  if (!(maxAge < contactS)) fail(`${r.scenario}: a heartbeat aged ${maxAge} s, so the station lost a drone after hearing it`);
  const unheard = (1 - r.evaluation.mesh_contact) * r.ticks * dt;
  return (
    `mesh contact reads ${r.evaluation.mesh_contact.toFixed(5)} on the ideal channel, not 1: each drone is unheard ` +
    `only until its first heartbeat lands, ${unheard.toFixed(2)} s on average; once heard it stays heard, since no ` +
    `heartbeat is ever older than ${maxAge} s against the ${contactS} s contact rule`
  );
}

/// The integer churn counts summed over seeds (`ChurnSummary`; the per-minute rate is per seed).
export function churnTotal(c) {
  const keys = ['transfers', 'rapid', 'sub_second', 'same_tick', 'flips', 'chains'];
  return Object.fromEntries(keys.map((k) => [k, c.seeds.reduce((sum, s) => sum + s.churn[k], 0)]));
}

/// Per-seed differences a − b, over lists of `{ seed, value }` in the same seed order: their mean,
/// its standard error, and the seeds where a is lower, equal and higher.
export function paired(a, b) {
  if (a.length !== b.length || a.length < 2 || a.some((s, i) => s.seed !== b[i].seed)) fail('unpaired seeds');
  const d = a.map((s, i) => s.value - b[i].value);
  const n = d.length;
  const mean = d.reduce((x, y) => x + y, 0) / n;
  const sd = Math.sqrt(d.reduce((x, y) => x + (y - mean) * (y - mean), 0) / (n - 1));
  return {
    mean,
    standard_error: sd / Math.sqrt(n),
    seeds_lower: d.filter((x) => x < 0).length,
    seeds_equal: d.filter((x) => x === 0).length,
    seeds_higher: d.filter((x) => x > 0).length,
  };
}

/// A custody series' mean over the bins wholly inside `(from, to]` s, bin b covering
/// (b·bin, (b + 1)·bin] s: each bin a full `bin` s, so this is the window's share of vehicle-ticks
/// held. With its lowest bin.
export function windowCustody(series, [from, to], bin) {
  const [a, b] = [from / bin, to / bin];
  if (!Number.isInteger(a) || !Number.isInteger(b) || b <= a || b > series.length) fail(`(${from}, ${to}] s is not whole bins of the run`);
  const bins = series.slice(a, b);
  const k = bins.indexOf(Math.min(...bins));
  return {
    mean: bins.reduce((x, y) => x + y, 0) / bins.length,
    lowest: { bin_s: [(a + k) * bin, (a + k + 1) * bin], custody: bins[k] },
  };
}

/// One arm's in-window figures over seeds, from its per-seed `windowCustody` results: the mean, and
/// the lowest bin, the worst over seeds (the lowest seed on a tie) and the range of each seed's.
export function windowArm(perSeed) {
  const worst = perSeed.reduce((m, x) => (x.lowest.custody < m.lowest.custody ? x : m));
  const lows = perSeed.map((x) => x.lowest.custody);
  return {
    custody: perSeed.reduce((s, x) => s + x.mean, 0) / perSeed.length,
    lowest_bin: {
      worst: { seed: worst.seed, bin_s: worst.lowest.bin_s, custody: worst.lowest.custody },
      per_seed_lowest_range: [Math.min(...lows), Math.max(...lows)],
    },
  };
}

/// The moment-3 headline: custody inside the cut, paired against the ideal channel, with the whole
/// run's difference after it.
export function cutHeadline({ window_s, seeds, ideal, noCut, withCut, inWindow, wholeRun, duration_s }) {
  const w = withCut.lowest_bin;
  return (
    `Inside the cut, (${window_s[0]}, ${window_s[1]}] s, over seeds ${seeds[0]}–${seeds[1]}: custody averages ` +
    `${f3(withCut.custody)} with the cut against ${f3(ideal.custody)} on the ideal channel, a paired difference of ` +
    `${signed(inWindow.with_cut_minus_ideal.mean)} (standard error ${f4(inWindow.with_cut_minus_ideal.standard_error)}; ` +
    `${inWindow.with_cut_minus_ideal.seeds_lower} of ${seeds[1] - seeds[0] + 1} seeds lower). The radio without the ` +
    `cut averages ${f3(noCut.custody)} there (with the cut minus without: ${signed(inWindow.with_cut_minus_no_cut.mean)}, ` +
    `standard error ${f4(inWindow.with_cut_minus_no_cut.standard_error)}). The worst 10 s bin under the cut is ` +
    `${f3(w.worst.custody)} (seed ${w.worst.seed}, (${w.worst.bin_s[0]}, ${w.worst.bin_s[1]}] s), and each seed's ` +
    `lowest bin lies between ${f3(w.per_seed_lowest_range[0])} and ${f3(w.per_seed_lowest_range[1])}. Over the ` +
    `whole ${duration_s} s run the difference is ${signed(wholeRun.with_cut_minus_ideal.mean)} against the ideal ` +
    `channel (standard error ${f4(wholeRun.with_cut_minus_ideal.standard_error)}) and ` +
    `${signed(wholeRun.with_cut_minus_no_cut.mean)} against the radio without the cut ` +
    `(${f4(wholeRun.with_cut_minus_no_cut.standard_error)}): the cut lasts ${window_s[1] - window_s[0]} s of ` +
    `${duration_s}.`
  );
}

/// Custody around a scenario's one cut, from the run as written: bin b covers (b·bin, (b + 1)·bin] s.
export function aroundTheCut(series, cut, bin) {
  const [from, to] = [cut.from_s / bin, cut.to_s / bin];
  if (!Number.isInteger(from) || !Number.isInteger(to) || to - from < 6) fail('the cut is not whole bins');
  const inCut = series.slice(from, to);
  const low = from + inCut.indexOf(Math.min(...inCut));
  const plateau = Math.max(...series.slice(from + 1, to - 3));
  const last30 = series.slice(to - 3, to);
  const [before, after] = [series[from - 1], series[to]];
  if (!last30.every((x) => x > plateau)) fail('recovery does not start in the last 30 s of the cut');
  if (!(after > 0.98)) fail('custody is not above 0.98 in the first 10 s after the heal');
  return {
    cut_s: [cut.from_s, cut.to_s],
    last_10_s_before_the_cut: before,
    lowest_in_the_cut: { bin_s: [low * bin, (low + 1) * bin], custody: series[low] },
    highest_from_the_second_bin_of_the_cut_to_30_s_before_the_heal: plateau,
    last_30_s_of_the_cut: last30,
    first_10_s_after_the_heal: after,
    reading:
      `Custody falls from ${f3(before)} in the 10 s before the cut to ${f3(series[low])} at ${span(low, bin)}, ` +
      `and holds at or below ${f3(plateau)} until 30 s before the heal. Recovery starts before the heal ` +
      `(${last30.map(f3).join(', ')} over (${(to - 3) * bin}, ${to * bin}] s), and custody is above 0.98 ` +
      `in the first 10 s after it (${f3(after)} at ${span(to, bin)}).`,
  };
}

/// How an order landed over seeds, from each seed's delay in s (`null` where it did not land): the
/// seeds in which it did, and over them the median as the CLI takes it (the order statistic
/// X(⌈n/2⌉)) and the longest.
export function landing(delays) {
  const xs = delays.filter((x) => x !== null).sort((a, b) => a - b);
  return {
    seeds: xs.length,
    median_s: xs.length ? xs[Math.ceil(xs.length / 2) - 1] : null,
    max_s: xs.length ? xs[xs.length - 1] : null,
  };
}
