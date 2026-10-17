# Headed performance guard source review

An independent review agent inspected the Windows guard source on 2026-10-16:
[headed runner](../../../tools/perf/m2b-headed-guard.ps1) and
[process filter](../../../tools/perf/m2b-process-guard.ps1). Both were subsequently moved unchanged
to `tools/perf/`; [timing status](timing-status.json) retains their reviewed SHA-256 hashes.
This was a read-only source review. No tests, builds, benchmarks or browser runs were performed
by the reviewer. The review does not establish acceptance of the subsequent capture.

## Corrections reviewed

The rejected attribution run identified its own Playwright worker as competing work because
descendant discovery and the process filter used different inventories. They now share one
inventory. Total CPU and own-process CPU also now use the same performance-counter interval;
the guard no longer subtracts lifetime CPU deltas measured across a different interval.

The review requested three further changes, all present in the reviewed source:

- Invalid or missing total counters reject the measurement. Only valid, finite process counters
  can subtract own CPU.
- Discovered process IDs without retained handles are removed before exclusions, so an unpinned
  ID does not remain exempt across later samples.
- The emitted `accepted` flag requires both a passing guard and a successful probe exit.

## Final invariants

- Each pre-window total-CPU sample must be below 15%, with no competing process identified by
  the shared filter. During and after the probe, other-process CPU must never exceed 15%.
- A total counter must have PDH status 0 or 1 and a finite value from 0 to 100. Process CPU and
  process-ID counters are validated before use; invalid rows cannot reduce other-process CPU.
- Own CPU is normalized by the logical processor count. If its sum exceeds total CPU, nothing
  is deducted: the whole sample counts as other CPU.
- Only the guard and its discovered descendants with retained process handles are excluded.
  Unobserved short-lived children count conservatively as other CPU. The competing-process
  filter receives the same inventory used for descendant discovery.
- Any identified competing job, an over-limit sample, or a nonzero probe exit prevents acceptance.

The review found no further blocking accounting issue in that source. Thresholds were not
relaxed. The original rejected capture and guard, identified in the
[private-archive index](measurements.md#archived-rejected-captures), remain rejected; these corrections
do not retroactively accept them. Measured results and their acceptance belong in
[the timing record](measurements.md) and [status](timing-status.json). Fresh headed acceptance is
the named post-merge follow-up M2B-PERF, not a result of this source review.
