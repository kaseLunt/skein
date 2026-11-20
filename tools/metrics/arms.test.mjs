// Tests for the paired arms' readings (tools/metrics/arms-lib.mjs), on Node's built-in runner:
//   node --test tools/metrics/arms.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aroundTheCut, landing, paired, p95Text, startUp, windowArm, windowCustody } from './arms-lib.mjs';

test('a p95 past the 60 s cap prints as at least 60 s, with the share of samples there', () => {
  // Task 11's never-heard test: 802 of 6,000 heartbeat samples at or past the cap.
  assert.equal(
    p95Text({ samples: 6000, past_cap: 802, p95_s: null }, 'drone-seconds'),
    '≥ 60 s (13.4 % of drone-seconds at 60 s or more)',
  );
  // Within the cap, the percentile, with the share past the cap when there is one.
  assert.equal(
    p95Text({ samples: 360000, past_cap: 9165, p95_s: 1.4 }, 'drone-seconds'),
    '1.4 s (2.5 % of drone-seconds at 60 s or more)',
  );
  assert.equal(p95Text({ samples: 100, past_cap: 0, p95_s: 0.5 }, 'track-seconds'), '0.5 s');
  assert.equal(p95Text({ samples: 0, past_cap: 0, p95_s: null }, 'track-seconds'), 'no samples');
  assert.equal(p95Text({ samples: 100000, past_cap: 1, p95_s: 2 }, 'track-seconds'), '2 s (< 0.1 % of track-seconds at 60 s or more)');
});

/// A cut from 30 to 100 s, so bins 3–9: 0.9 in the bin before it (2), the dip in bin 4, a plateau
/// up to 0.8 through bin 6, recovery over the last three bins (7–9), and 0.99 after it (bin 10).
const series = [0.5, 0.6, 0.9, 0.85, 0.6, 0.75, 0.8, 0.82, 0.85, 0.88, 0.99, 1, 1];
const cut = { from_s: 30, to_s: 100 };

test('custody around the cut reads its dip, its plateau, recovery before the heal and after it', () => {
  const a = aroundTheCut(series, cut, 10);
  assert.deepEqual(
    [a.last_10_s_before_the_cut, a.lowest_in_the_cut, a.highest_from_the_second_bin_of_the_cut_to_30_s_before_the_heal],
    [0.9, { bin_s: [40, 50], custody: 0.6 }, 0.8],
  );
  assert.deepEqual([a.last_30_s_of_the_cut, a.first_10_s_after_the_heal], [[0.82, 0.85, 0.88], 0.99]);
  assert.equal(
    a.reading,
    'Custody falls from 0.900 in the 10 s before the cut to 0.600 at (40, 50] s, and holds at or below 0.800 ' +
      'until 30 s before the heal. Recovery starts before the heal (0.820, 0.850, 0.880 over (70, 100] s), and ' +
      'custody is above 0.98 in the first 10 s after it (0.990 at (100, 110] s).',
  );
});

test('custody around the cut refuses a reading its figures do not bear out', () => {
  const at = (i, x) => series.map((y, k) => (k === i ? x : y));
  assert.throws(() => aroundTheCut(at(7, 0.79), cut, 10), /recovery does not start/);
  assert.throws(() => aroundTheCut(at(10, 0.98), cut, 10), /not above 0.98/);
  assert.throws(() => aroundTheCut(series, { from_s: 35, to_s: 100 }, 10), /not whole bins/);
});

test('custody in a window is the mean of its bins, with the lowest; arms take the worst over seeds', () => {
  const w = windowCustody(series, [30, 100], 10);
  assert.ok(Math.abs(w.mean - (0.85 + 0.6 + 0.75 + 0.8 + 0.82 + 0.85 + 0.88) / 7) < 1e-12);
  assert.deepEqual(w.lowest, { bin_s: [40, 50], custody: 0.6 });
  assert.throws(() => windowCustody(series, [30, 140], 10), /not whole bins of the run/);
  const arm = windowArm([
    { seed: 1, mean: 0.8, lowest: { bin_s: [40, 50], custody: 0.6 } },
    { seed: 2, mean: 0.7, lowest: { bin_s: [60, 70], custody: 0.5 } },
    { seed: 3, mean: 0.9, lowest: { bin_s: [30, 40], custody: 0.5 } },
  ]);
  assert.ok(Math.abs(arm.custody - 0.8) < 1e-12);
  assert.deepEqual(arm.lowest_bin, { worst: { seed: 2, bin_s: [60, 70], custody: 0.5 }, per_seed_lowest_range: [0.5, 0.6] });
});

test('paired differences carry their standard error and the seeds each way, and refuse unpaired seeds', () => {
  const of = (xs) => xs.map((value, i) => ({ seed: i + 1, value }));
  const p = paired(of([0.5, 0.6, 0.7, 0.8]), of([0.6, 0.6, 0.6, 0.6]));
  // Differences −0.1, 0, 0.1, 0.2: mean 0.05, sample sd √(0.05/3), standard error that over 2.
  assert.ok(Math.abs(p.mean - 0.05) < 1e-12 && Math.abs(p.standard_error - Math.sqrt(0.05 / 3) / 2) < 1e-12);
  assert.deepEqual([p.seeds_lower, p.seeds_equal, p.seeds_higher], [1, 1, 2]);
  assert.throws(() => paired(of([1, 2]), [{ seed: 2, value: 1 }, { seed: 1, value: 2 }]), /unpaired/);
});

test('the start-up reading names its cause only when no heartbeat ages past the contact rule', () => {
  const run = (maxAge, channel) => ({
    scenario: 'S',
    ticks: 7200,
    channel,
    evaluation: { mesh_contact: 1 - 0.55 / 720, picture_age: { heartbeat: { max_s: maxAge } } },
  });
  assert.equal(
    startUp(run(1), 5, 0.1),
    'mesh contact reads 0.99924 on the ideal channel, not 1: each drone is unheard only until its first heartbeat ' +
      'lands, 0.55 s on average; once heard it stays heard, since no heartbeat is ever older than 1 s against the ' +
      '5 s contact rule',
  );
  assert.throws(() => startUp(run(5), 5, 0.1), /lost a drone after hearing it/);
  assert.throws(() => startUp(run(1, { lost_to_error: 0 }), 5, 0.1), /the ideal channel's/);
});

test('the landing of an order over seeds: the seeds it landed in, the lower median and the longest', () => {
  // Sorted, the four that landed are 0.1, 2, 3.5 and 7: X(2) is 2.
  assert.deepEqual(landing([3.5, null, 0.1, 2, null, 7]), { seeds: 4, median_s: 2, max_s: 7 });
  assert.deepEqual(landing([null, null]), { seeds: 0, median_s: null, max_s: null });
});
