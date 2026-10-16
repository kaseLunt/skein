# M2b verification and performance

This record covers the reconciliation of `m2b` (`ba4ac32`) onto main (`e5c9df1`) in
`codex/m2b-integration`, begun on 2026-10-15. The approved interference module is unchanged.
[The release note](../../releases/m2b-jamming.md) describes the integration and its limits;
[the site probe](jammer-probe.md) retains the fixed-grid scenario diagnostic.

## Correctness

| Check | Result |
|---|---|
| Rust workspace | 596 passed, four existing intentional ignores |
| Rust formatting, clippy with warnings denied, crate boundary | Passed |
| Web build, lint, TypeScript | Passed |
| Ordinary web unit tests | 1,376 passed across 120 files; the eleven opt-in alarm tests also passed separately |
| Local browser suite coverage | All 85 current distinct cases have passing combined coverage across the sweep and focused reruns; [exact record](browser-verification.json) |
| Contested memory regression before packing | Passed: at most 64 MiB; thinning and exact source-active restore |
| Native/WASM per-tick parity | All ten cases passed, including Far Valleys, mixed exercise inputs and snapshot resume |
| Committed summaries and paired arms | `summaries.sh --check` and `arms.mjs --check` passed |
| Generated alert-log fixtures | Regenerated; `alert-logs.mjs --check` passed |
| Quiet/contested D24 | 20 seeds each passed |
| Existing custody/contact/mast gates | 20 seeds each passed |
| Ridge Handoff | 100 of 100 seeds passed |
| Zero rendered source-marker/footprint geometry in Picture and View as | Passed with poisoned truth, positive Truth control and lens transitions |
| Full queue alarm report, ten worlds × twenty seeds | Regenerated; every gated world passed and all 200 runs had zero event/frame disagreements |
| Hosted CI, including both interference gate runners | [Run on `fdcd895`](https://github.com/kaseLunt/skein/actions/runs/38868927104): all 12 jobs passed, including all 85 browser cases and dependent accessibility/probe checks |
| Fresh formal boundary review | [Passed](boundary-review.md); its replay-branch finding was fixed and independently verified with actual WASM |

The [summary comparison](summary-compatibility.json) checks main `e5c9df1` directly. The six ideal
scenarios keep all behavior figures and message bytes, with layout digests changing for format 9.
Radio heartbeat byte fields change for the expanded reports. Far Valleys alone has three extra
counter allowances: ten formerly unreachable original transmissions become eight received and
two lost to packet error. A permanent regression accounts for every attempt. The evidence records
per-file exceptions and verified SHA256 hashes; no general outcome exception is permitted.
[Quiet](check-interference-quiet.json), [contested](check-interference.json), [custody](custody.json)
and [contact](contact.json) retain the per-seed evidence.
D24 gates explainability, detection timing and expiry. Overlap with the true footprint is
measured and reported, not a pass/fail threshold.

The [alarm report](../m1-5/c-alerts.json) counts the shared queue, including degraded-custodian
Attention entries and measured-region Info entries (Info is logged, not annunciated). Quiet
Valley Watch and its radio arm average 0.375 and 0.55 annunciations per ten minutes, respectively.
Contested Valley Watch averages 3.5, with a busiest ten-minute window of 26 and two of twenty
seeds over the flood line. Cut Off averages 2.708 and Far Valleys 7.125; both remain reported
contested worlds under the existing rulings. These operator-load limits are retained in the report.

The browser sweep first passed 76 cases, failed five old platform expectations and skipped three
dependent cases. After correcting those expectations and the four-lane timeline height, all six
focused cases (the five failures plus resize) and all three dependent accessibility/probe cases
passed on the rebuilt app without retries. This local record is combined coverage. The subsequent hosted run on `fdcd895` passed the
entire suite. The six new M2b tests also retain the separate three-run calibration below.

The first hosted run on [PR #13](https://github.com/kaseLunt/skein/pull/13), head `e451c7b`, passed
Rust, parity and its generated-file checks, all five 20-seed gates, and web shards 1, 3, 4 and 5.
Shard 2 passed 22 browser cases and failed the existing label-click/drag case: the final pan
displacement differed by 11.32 px against a 3 px tolerance. Its dependent accessibility/probe
step did not run. A settling-only attempt failed three loaded runs with the same error.
Instrumented geometry then showed only 68.6803 px of westward pan room: the intended 80 px
drag correctly reached the context-ring boundary, while the vertical 40 px movement was exact.
The fixture now zooms in once and checks the available pan room before dragging, preserving
the original displacement and 3 px tolerance. Three loaded repetitions passed in 16.887,
17.256 and 16.948 seconds with zero retries; the timeout is unchanged. The subsequent
[hosted run on `fdcd895`](https://github.com/kaseLunt/skein/actions/runs/38868927104) passed all
12 jobs, including all 85 browser cases and the dependent accessibility/probe checks.
The final evidence amendment adds an opt-in uncapped contested probe; its current checks are
tracked on [PR #13](https://github.com/kaseLunt/skein/pull/13).

## Snapshot-packing validation — headed acceptance pending

The worker now packs each retained checkpoint independently, with raw fallback when packing
would not save space. The public engine snapshot bytes and format 9, 100-tick cadence, 64 MiB
budget, thinning fallback and mixed-input replay semantics are unchanged. Both seek and
look-ahead restore the original bytes before calling the engine.

The [production-codec check](snapshot-packing.json) used all 121 actual contested Valley Watch,
seed-1 checkpoints from ticks 0–12000. Their **108,849,085 raw bytes become 41,269,953 retained
bytes**, so all fit the existing budget. Every checkpoint round-trips byte for byte and restores
the same WASM digest and reserialized snapshot. Five 10-tick continuations, including the active
source at tick 6500, also match digest, snapshot bytes, events and Truth. Its unguarded codec
timings are diagnostics, not browser performance acceptance.

The [independent review](snapshot-review.md) has no remaining findings. It passed 57 focused
tests, 1,000 generated round-trips, 17,281 independently encoded blocks, all 121 actual restored
digests and 396 continuation steps with matching digests and events. Its one finding was fixed:
`Buffer.slice()` could retain shared pooled storage in the raw fallback; explicit
`new Uint8Array(input)` copies now give both raw paths owned, exact-size buffers, with a regression.

The updated browser memory cases passed three loaded runs each on build `e451c7b-dirty`:
all 121 checkpoints at 64 MiB (50.141, 47.805 and 48.562 s), and fallback thinning at 8 MiB
(67.861, 50.162 and 50.116 s). Both preserve the active-source, routing-partition, byte-budget
and exact digest/Truth restoration assertions. The existing 90.8 s timeout basis is unchanged.
All three playback/seek/branch/look-ahead cases and all five non-memory jamming cases also
passed on this build. The [browser record](browser-verification.json) includes their timings
and bundle hashes. All 85 current browser cases subsequently passed in the hosted run above.
Fresh full and uncapped headed probes also passed their browser assertions, but their process/CPU
guards rejected every attempt. A replacement accepted timing capture remains pending; the owner
ended the retry window and chose to finish the commit and CI with that limitation explicit.

## Timing method

Builds, unit tests and correctness probes finish before timings. The shared desktop must pass a
process/CPU interference guard; rejected runs do not establish a performance budget. Guard samples
are saved alongside each measurement. The [headed runner](m2b-headed-guard.ps1) and
[process filter](m2b-process-guard.ps1) are committed beside their
[independent source review](guard-review.md). Run the headed runner from the repository root
after building the application; it runs the full and uncapped probes sequentially. The other
measurements use the following commands:

```text
node tools/perf/wasm-tick.mjs scenarios/valley-watch-contested.json
pwsh -File docs/perf/m2b/m2b-headed-guard.ps1
target/release/skein.exe bench --scenario scenarios/valley-watch-contested.json --seed 1 --drones 200 --warm-up 4000 --ticks 300
target/release/skein.exe bench --scenario scenarios/valley-watch-contested.json --seed 1 --drones 500 --warm-up 4000 --ticks 300
```

The Node probe times all 12,000 ticks and separately the 6,000 source-active ticks. Batches split
at activation boundaries. Track queries and snapshot/restore measurements are outside tick
timings; the source-active snapshot and the final snapshot are both reported. The gate is 3 ms
for the mean, including the source-active mean. `worstWindowMs` reports the slowest batch's mean,
not the slowest individual tick.

Headed Chromium runs the full in-page probe and a separate uncapped light probe at 1600 × 900.
The uncapped variant disables vsync and the frame-rate limit, following the existing probe
method. At refresh rates above 60 Hz, its frame-cost p95 judges the 16.7 ms budget; the full
probe's dropped-display-interval share does not. Its ten-second 16× playback
starts at tick 3000 and must finish before tick 9000, within the scripted active interval.
Throttled or hidden-window results fail the probe. Scale results are reported, not held to the
50-drone WASM gate; their measured window is ticks 4001–4300 after an untimed warm-up.

Node and native runs require every pre-window CPU sample below 15%, whole-run mean below 15%,
no two consecutive samples at or above 15%, and no competing build/test/benchmark process.
Their own CPU is included. The headed guard follows the M1.5b method: it excludes its own runner
and browser descendants, requires other CPU never above 15%, and rejects competing processes.
The initial child-exit correction retained process handles to prevent lost final CPU totals.
A later rejected capture exposed separate-inventory descendant detection and mismatched CPU
sampling intervals. The committed guard now reads total and per-process CPU in the same counter
interval and uses one inventory for descendant recognition and competing-job checks. Only pinned
process identities and valid finite counters can reduce other CPU; missing identities count
conservatively as other work, invalid totals reject, and an inconsistent subtraction deducts
nothing. Acceptance also requires a successful probe exit. The 15% rules are unchanged, and no
previously rejected capture has been retroactively accepted.

## Accepted captures — 2026-10-16

Four earlier captures passed their process/CPU guards on the shared desktop (Core Ultra 7 265KF,
20 logical processors). Headed Chromium 153 used the RTX 5070 at 1600 × 900, a roughly 60 Hz
display, with no hidden-window time or throttling. Guard acceptance establishes the measurement
conditions; individual budgets are assessed below. The source-on engine and playback results
pass, while the simulated-scrub landing budget remains open.

| Measurement | Result | Evidence |
|---|---|---|
| Node WASM, 50 drones, whole run / 6,000 source-active ticks | Mean 1.986 / **1.997 ms**, both below 3 ms | [WASM capture](wasm-tick.json) |
| Slowest WASM measurement batch | 2.336 ms mean; not a worst individual tick | Same |
| Headed 16× engine step, Relief / Imagery | Mean 2.639 / 2.630 ms; p95 3.033 / 2.950 ms; slowest frame's mean step 4.250 / 3.400 ms; reported separately from the Node mean gate | [Headed capture before snapshot-packing work](headed-before-snapshot-packing.json), [guard](headed-before-snapshot-packing-guard.json) |
| Native scale, 200 drones, source active | 18.906 ms mean | [200-drone capture](scale-200.json) |
| Native scale, 500 drones, source active | 164.350 ms mean | [500-drone capture](scale-500.json) |

The scale results are reported, not gated against the 50-drone WASM target. Their timed windows
are ticks 4001–4300, after 4,000 untimed warm-up ticks. They show that the 50-drone result does
not extend to those fleet sizes. The accepted whole-run CPU means were 8.29% for Node, 9.52%
for 200 drones and 9.75% for 500; headed other-process CPU averaged 4.18%.

The headed artifact's build stamp is `c138034-dirty`: the application build used for that
pre-packing capture, with later pre-capture edits limited to tests and documentation. Its ten-second
playbacks ran from tick 3000 to 4600 in Relief and 4599 in Imagery, wholly within the source's
active interval. A held track's card was open and trails were on.

| Headed measure | Result and interpretation |
|---|---|
| 16× frames, Relief and Imagery | Zero dropped frames and zero animation frames over 50 ms in both |
| Frame interval p95 / worst | Relief 16.8 / 16.9 ms; Imagery 16.8 / 17.0 ms. Held to the 60 Hz display, so the dropped-frame result judges the frame budget, as `probe-table.mjs` specifies; this is not an uncapped measurement |
| Main-thread frame work; labels; panel updates | p95 0.80 / 0.30 / 0.50 ms in both basemaps; labels and panels meet their 1 / 2 ms budgets |
| Cold load | 3,908,116 B, below 5 MB; no cached resources, the network rested, no imagery fetched |
| First frame; TTI; LCP | 283 / 570.1 / 296 ms; TTI and LCP meet their 3 s / 2.5 s budgets |
| Layout shift at load / whole visit | 0.00113 / 0.08245, below 0.1 |
| State to screen at 1×, first paint | Median 10.8 ms, p95 17.9 ms, worst 19.6 ms; within 100 ms |
| State shown whole | Median 101.2 ms, p95 122.4 ms; the deliberately interpolated result, reported separately from first visible change |
| Select / lens / scrub preview / command | Worst of five 17.4 / 16.9 / 16.5 / 15.9 ms, all within the 100 ms visible-response budget |
| Simulated scrub landing | Median 484.3 ms, worst 983.3 ms; **two of five exceed 500 ms** |
| Later explicit seeks within the simulated run | Worst 344.3 ms, previews at most 17.9 ms; all four meet 500 / 100 ms |
| Seek beyond simulated history, at load / after input | Landed in 21.470 / 7.483 s, previews 69.8 / 25.2 ms; bounded by simulation speed and reported, not judged against 500 ms |
| Fly to selection | Configured move 400 ms; painted completion median 411.7 ms, worst 412.4 ms. As M1.5d judged it, this includes the starting-frame delay and is not a new budget failure |

The five scrub landings were 682.7, 484.3, 400.2, 150.1 and 983.3 ms. Their targets
1050, 2199, 1777, 2950 and 1399 were all already simulated before these scrubs and before the
probe sent any new input. This is a real miss of the simulated-seek target, despite prompt
previews and the four later passing seeks. Snapshot packing now has correctness evidence above;
browser validation and the hosted suite pass, but every fresh headed guard was rejected, so the
500 ms budget is not yet claimed as met.

This is a newly measured contested-scenario miss, not an established exemption inherited from
main. Main's committed [M2a UI full probe](../m2a-ui/ui-desktop-vw.json), build `af9efa7`, measured
ideal Valley Watch at 145.0 ms median / 188.2 ms worst for scrub landings. The
[M1.5d full probe](../m1-5/d-desktop.json), build `92b6f99`, measured 149.4 / 183.8 ms;
its [acceptance record](../m1-5/d-measurements.md) says the seek budget was met. Those are different
scenario/build/probe combinations, not paired measurements of this change. The cause and an
M2b-specific regression attribution have not been established.

The full probe's 30.619 s from the first frame to a fully simulated run and 33.334 s after input
include its own far-ahead seeks; they are not independent measurements of look-ahead coverage.
Its post-input pace estimate is 296.68 ticks/s, and its load-window pace is unavailable. These
results cover this desktop and scenario, not laptop/phone performance or every Truth/Comms view.

## Rejected packed-checkpoint captures — 2026-10-16

The full probe was rebuilt at `fdcd895`; production application code did not change during these
attempts. The full display ran at about 360 Hz (2.8 ms idle intervals), so the new uncapped
contested probe provides the separate frame-cost measurement. It checks source-active playback
in both Relief and Imagery. Every completed browser probe passed with no hidden-window or
throttle reason, but **none of these captures establishes performance acceptance**.

| Attempt and rejected guard | Other CPU mean / maximum | Rejected samples | Worst covered scrub, diagnostic only |
|---|---:|---:|---:|
| [Attribution](headed-guard-discarded-2026-10-16-attribution.json) | 8.20 / 38.08% | 7 | 297.2 ms |
| [Background apps](headed-guard-discarded-2026-10-16-background.json) | 10.15 / 25.90% | 22 | 293.1 ms |
| [Isolated bursts](headed-guard-discarded-2026-10-16-bursts.json) | 4.30 / 40.49% | 3 | 257.5 ms |
| [Background download](headed-guard-discarded-2026-10-16-download.json) | 7.68 / 21.09% | 10 | 292.9 ms |

The attribution attempt preceded the guard corrections reviewed above. The later three attempts
used that corrected guard and each completed both full and uncapped probes. Their observed
uncapped Relief/Imagery frame p95 values were 1.7/1.6, 1.4/1.4 and 1.4/1.4 ms respectively;
these remain rejected timing observations, not budget passes. Each full probe retained all 121
checkpoints within 64 MiB. The diagnostic scrub figures are encouraging, but do not replace the
required clean capture.

The samples record Brave, Move Mouse, Teams/WebView, a background downloader, Windows Defender
and other desktop activity across the retries. The owner closed the requested apps incrementally;
the downloader later exited. One burst sample had no usable process identities, so the guard
conservatively counted the entire sample as other CPU. The owner then chose to finish the commit
and hosted CI with performance acceptance pending. No antivirus or unrelated service was disabled.

The latest [full probe](headed-contested.json), [uncapped probe](headed-contested-uncapped.json)
and [guard](headed-guard.json) are retained with `accepted: false` in the guard. Their copies with
`discarded-2026-10-16-download` names preserve the attempt when a future capture replaces those
canonical paths. The other rejected probes use matching `discarded` suffixes. The accepted
pre-packing capture remains separately archived and is the only headed capture in the accepted
list in [timing-status.json](timing-status.json). PR #13 remains draft pending clean headed
acceptance; source-on Node and native scale acceptance are unchanged.

## Prior checkpoint timing history

The earlier checkpoint had no accepted performance capture. Its final 25-minute retry window on
2026-10-02 ended without an accepted Node run: other checkouts continued building and testing,
with the last sampled CPU load around 90–100%. The headed and scale stages were not reached.
[The retry log](timing-attempts.txt) records that limit. The [current status](timing-status.json)
also preserves the rejected reconciliation attempt: 1.941 ms overall and 1.949 ms with a source on,
rejected because mean CPU was 17.287%, above the 15% guard. Two older TypeScript language
servers each consumed a full core. This result does not establish performance acceptance.

A subsequent [Node capture while the machine settled](wasm-tick-discarded-2026-10-15-settling.json)
and the first [200-drone scale capture](scale-200-discarded-bursts.json) were also rejected for
CPU bursts, despite whole-run means below 15%. The first headed capture is retained as
[`headed-contested-discarded-exit-accounting.json`](headed-contested-discarded-exit-accounting.json),
with its [false guard](headed-guard-discarded-exit-accounting.json); the child-exit accounting
correction above preceded the accepted repeat. None of these discarded figures is used to
establish a budget.

Discarded measurements are retained as `discarded-*.json` and `wasm-tick-discarded-*.json`; their
guard is false. A measurement with a false guard is not an accepted result, even when its
observed tick mean is below 3 ms. That earlier checkpoint published no accepted `wasm-tick.json`. The process filter was
also tightened before any acceptance to detect competing Node tests/benchmarks and browsers in
every guard sample, rather than relying only on the initial preflight.

## Reconciliation browser calibration — 2026-10-15

The six M2b browser cases each passed three loaded runs (18/18, no retries, failures or flakes)
on the merge of `e5c9df1` and `ba4ac32`, using the rebuilt format-9 WASM. A second Chromium
runner repeatedly ran the existing “Valley Watch draws custody links and explains a custodian”
smoke case throughout calibration. Its first 60 repeats passed; the continuation supplied load
until calibration ended and was then stopped. These are timeout measurements under deliberate
load, not the quiet-machine performance acceptance above.

[The exact timings and run starts](browser-calibration.json) retain the machine-readable evidence.
Each timeout takes the slowest of the three runs, rounded up to 100 ms, through the existing
`ciTimeout` rule: maximum × 5.5 × 1.6, with a 60-second floor. The shared `onCi` wrapper doubles
that budget on CI, as the M2a UI plan requires. The memory case is tagged `@heavy` for its serial
CI shard.

| Case | Three loaded runs (ms) | Maximum (ms) | `ciTimeout` input (ms) | CI timeout (ms) |
|---|---|---:|---:|---:|
| Place/lift, seek and replay link | 6909, 9869, 9473 | 9869 | 9900 | 174240 |
| Truth positive control; Picture/View as poison; no idle redraw | 20940, 23229, 22512 | 23229 | 23300 | 410080 |
| Silent-card live-record poison | 6560, 6891, 6029 | 6891 | 6900 | 121440 |
| 64 MiB thinning and source-active restore (`@heavy`) | 72091, 90775, 67600 | 90775 | 90800 | 1598080 |
| Exclusive drawing/placement; Escape; closing the panel | 7843, 7796, 5455 | 7843 | 7900 | 139040 |
| Transactional live branch after seek | 5582, 4383, 4644 | 5582 | 5600 | 120000 |

The boundary case uses actual nonempty source markers and footprint geometry as its Truth
positive control. It then poisons the current-tick Truth answer during repeated transitions to
Picture and View as and asserts zero source markers, zero source footprint segments and zero
jammer atlas marks. View as must remain the selected lens and show no visible station track
numbers. The paused Truth positive control also proves identical 2 Hz query responses cause no
new canvas frames. Pooled hidden DOM labels are excluded from visible-label assertions.

The other added checks prove that placement and watch-area drawing cannot both own a map click,
Escape and closing the exercise panel cancel placement, and an actual WASM live-input branch
discards an obsolete queued lift only after prospective validation succeeds. Refused branches
leave the digest and mixed replay log unchanged.
