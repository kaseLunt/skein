# M2b verification and performance

This record covers the isolated `m2b` integration on top of `ab611fd`. The approved model is
unchanged. [The release note](../../releases/m2b-jamming.md) describes the integration and its
limits; [the site probe](jammer-probe.md) records the fixed-grid scenario diagnostic.

## Correctness

| Check | Result |
|---|---|
| Rust workspace | 496 passed, two existing intentional ignores |
| Rust formatting, clippy with warnings denied, crate boundary | Passed |
| Web build, lint, TypeScript | Passed |
| Web unit tests | 724 passed |
| Full browser suite | 66 passed, including accessibility |
| Additional contested memory regression | Passed: at most 64 MiB; thinning and exact source-active restore |
| Native/WASM per-tick parity | All nine cases passed, including mixed exercise inputs and snapshot resume |
| Committed summaries | `summaries.sh --check` passed |
| Quiet/contested D24 | 20 seeds each passed |
| Existing custody/contact gates | 20 seeds each passed |
| Zero rendered source-marker/footprint geometry in Picture and View as | Required at reconciliation; current poison tests cover queries/labels, not this complete assertion |
| Hosted CI, including both interference gate runners | Wired; pending the reconciled branch's PR |
| Fresh formal boundary review | Pending reconciliation; existing independent integration reviews are separate |

The [summary comparison](summary-compatibility.json) checks the previous committed files directly
against `ab611fd`. Ideal behavior figures and message bytes are unchanged; layout digests change
with format 8. Existing radio summaries additionally change message-byte fields for the expanded
heartbeats. [Quiet](check-interference-quiet.json), [contested](check-interference.json),
[custody](custody.json) and [contact](contact.json) outputs retain the per-seed evidence.
D24 gates explainability, detection timing and expiry. Overlap with the true footprint is
measured and reported, not a pass/fail threshold.

## Timing method

Builds, unit tests and correctness probes finish before timings. The shared desktop must pass a
process/CPU interference guard; rejected runs do not establish a performance budget. Guard samples
are saved alongside each measurement. Scratch PowerShell runners orchestrate these commands:

```text
node tools/perf/wasm-tick.mjs scenarios/valley-watch-contested.json
PERF=1 SKEIN_TEST_PORT=5193 npx playwright test e2e/perf.spec.ts --grep contested --headed --workers=1
target/release/skein.exe bench --scenario scenarios/valley-watch-contested.json --seed 1 --drones 200 --warm-up 4000 --ticks 300
target/release/skein.exe bench --scenario scenarios/valley-watch-contested.json --seed 1 --drones 500 --warm-up 4000 --ticks 300
```

The Node probe times all 12,000 ticks and separately the 6,000 source-active ticks. Batches split
at activation boundaries. Track queries and snapshot/restore measurements are outside tick
timings; the source-active snapshot and the final snapshot are both reported. The gate is 3 ms
for the mean, including the source-active mean. `worstWindowMs` reports the slowest batch's mean,
not the slowest individual tick.

Headed Chromium runs the existing full in-page probe at 1600 × 900. Its ten-second 16× playback
starts at tick 3000 and must finish before tick 9000, within the scripted active interval.
Throttled or hidden-window results fail the probe. Scale results are reported, not held to the
50-drone WASM gate; their measured window is ticks 4001–4300 after an untimed warm-up.

Node and native runs require every pre-window CPU sample below 15%, whole-run mean below 15%,
no two consecutive samples at or above 15%, and no competing build/test/benchmark process.
Their own CPU is included. The headed guard follows the M1.5b method: it excludes its own runner
and browser descendants, requires other CPU never above 15%, and rejects competing processes.

## Timing status

Performance capture is pending a valid quiet window. The final 25-minute retry window on
2026-10-02 ended without an accepted Node run: other checkouts continued building and testing,
with the last sampled CPU load around 90–100%. The headed and scale stages were not reached.
[The retry log](timing-attempts.txt) and [status](timing-status.json) record that limit.

| Required measurement | Status |
|---|---|
| Contested WASM mean and source-active mean, at most 3 ms | Unverified: all captured runs rejected by the interference guard |
| Headed Chromium at 16× with source active | Pending |
| 200- and 500-drone native scale reports | Pending |

Discarded measurements are retained as `discarded-*.json` and `wasm-tick-discarded-*.json`; their
guard is false. A measurement with a false guard is not an accepted result, even when its
observed tick mean is below 3 ms. No accepted `wasm-tick.json` is published. The process filter was
also tightened before any acceptance to detect competing Node tests/benchmarks and browsers in
every guard sample, rather than relying only on the initial preflight.
