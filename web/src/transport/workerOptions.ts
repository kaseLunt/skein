const MiB = 2 ** 20;

/** The snapshot budget where the device does not say how much memory it has: a laptop's, bytes. */
export const DEFAULT_SNAPSHOT_BUDGET = 64 * MiB;
/** The smallest snapshot budget, bytes: a device's with 1 GiB or less, and the least `?snapshotBudget` sets. */
export const MIN_SNAPSHOT_BUDGET = 8 * MiB;

/** What the page asks of the worker for a session, from its URL (`workerOptions`); sent with each start. */
export interface WorkerOptions {
  /** Whether a second engine simulates past the horizon (`Timeline`); `?lookahead=0` turns it off. */
  lookAhead: boolean;
  /** The snapshot budget, bytes, from `?snapshotBudget=<MiB>`; null for the device's (`snapshotBudget`). */
  snapshotBudgetBytes: number | null;
}

/**
 * What the page's URL (`search`, as `location.search`) asks of the worker. Both are for tests and
 * devices, not the operator:
 * - `?lookahead=0` turns the look-ahead off. The browser suites that do not test it use it, so it
 *   does not take a core from them (CI has two).
 * - `?snapshotBudget=<MiB>` sets the snapshot budget, clamped from `MIN_SNAPSHOT_BUDGET` to
 *   `DEFAULT_SNAPSHOT_BUDGET`, so thinning can be tried on a device whose browser does not report
 *   its memory. A value that is not a number is ignored, and the device's budget applies.
 */
export function workerOptions(search: string): WorkerOptions {
  const q = new URLSearchParams(search);
  const raw = q.get('snapshotBudget')?.trim() ?? '';
  const mib = raw === '' ? Number.NaN : Number(raw);
  return {
    lookAhead: q.get('lookahead') !== '0',
    snapshotBudgetBytes: Number.isNaN(mib) ? null : Math.min(DEFAULT_SNAPSHOT_BUDGET, Math.max(MIN_SNAPSHOT_BUDGET, mib * MiB)),
  };
}
