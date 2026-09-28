import { expect, test } from 'vitest';
import { DEFAULT_SNAPSHOT_BUDGET, MIN_SNAPSHOT_BUDGET, workerOptions } from './workerOptions';

test('the look-ahead is on unless `lookahead=0` turns it off', () => {
  expect(workerOptions('')).toEqual({ lookAhead: true, snapshotBudgetBytes: null });
  expect(workerOptions('?scenario=/test-ridges.json&seed=1&lookahead=0')).toEqual({ lookAhead: false, snapshotBudgetBytes: null });
  expect(workerOptions('?lookahead=1').lookAhead).toBe(true);
});

test('`snapshotBudget` sets the budget in MiB, clamped from 8 MiB to the laptop default; a value that is no number is ignored', () => {
  const MiB = 2 ** 20;
  expect([MIN_SNAPSHOT_BUDGET, DEFAULT_SNAPSHOT_BUDGET]).toEqual([8 * MiB, 64 * MiB]);
  expect(workerOptions('?snapshotBudget=16').snapshotBudgetBytes).toBe(16 * MiB);
  expect(workerOptions('?seed=1&snapshotBudget=12.5').snapshotBudgetBytes).toBe(12.5 * MiB);
  expect(workerOptions('?snapshotBudget=2').snapshotBudgetBytes).toBe(MIN_SNAPSHOT_BUDGET);
  expect(workerOptions('?snapshotBudget=-3').snapshotBudgetBytes).toBe(MIN_SNAPSHOT_BUDGET);
  expect(workerOptions('?snapshotBudget=1000').snapshotBudgetBytes).toBe(DEFAULT_SNAPSHOT_BUDGET);
  expect(workerOptions('?snapshotBudget=lots').snapshotBudgetBytes).toBeNull();
  expect(workerOptions('?snapshotBudget=').snapshotBudgetBytes).toBeNull();
});
