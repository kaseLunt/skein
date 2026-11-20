# M2b verification and performance

This record covers the reconciliation of checkpoint `ba4ac32` onto main `e5c9df1`, begun on
2026-10-15. The approved interference module is unchanged.
[The release note](../../releases/m2b-jamming.md) describes the integration and its limits;
[the site probe](jammer-probe.md) retains the fixed-grid scenario diagnostic.

## Correctness baseline and review-fix validation

The baseline table below describes the committed `27efb11` integration. Its final
[hosted run](https://github.com/kaseLunt/skein/actions/runs/38939525395) passed all twelve jobs,
and [PR #13](https://github.com/kaseLunt/skein/pull/13) is ready for review. The following paragraph
records fresh engine/docs review-fix validation; the separate web review lane delivers the web fixes,
with the tests its [release note](../../releases/m2b-jamming.md#reconciliation-acceptance) cites and
the [Readability](#readability) run below. The owner
assigned fresh headed performance acceptance to the named post-merge
follow-up **M2B-PERF**. It is not a merge blocker and no headed budget is waived.

The engine review fix `c912b41` has now passed 610 Rust tests (four intentional ignores), fmt,
all-target clippy, the boundary check, all ten native/WASM parity cases and all five 20-seed gates.
Alert logs, transport fixtures, eleven JSON summaries and paired arms regenerate unchanged;
their required `--check` commands pass, every summary is byte-identical to `27efb11`, and every
recorded compatibility hash against `e5c9df1` remains valid. Both D24 reports differ only by the
new explicit `require_activation` field. The web WASM build, lint, typecheck and production build
pass. All 1,376 ordinary web tests have passing coverage across the full run and the focused
report-consistency rerun. The eleven opt-in alarm tests pass after recounting all 200 runs.
Hosted results for these follow-up commits are listed in the
[current PR checks](https://github.com/kaseLunt/skein/pull/13/checks).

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
| Hosted CI, including both interference gate runners | [Final baseline run on `27efb11`](https://github.com/kaseLunt/skein/actions/runs/38939525395): all 12 jobs passed, including all 85 browser cases and dependent accessibility/probe checks |
| Fresh formal boundary review | [Passed](boundary-review.md); its replay-branch finding was fixed and independently verified with actual WASM |

The [summary comparison](summary-compatibility.json) checks main `e5c9df1` directly. The six ideal
scenarios keep all behavior figures and message bytes, with layout digests changing for format 9.
Radio heartbeat byte fields change for the expanded reports. Far Valleys alone has three extra
counter allowances: ten formerly unreachable original transmissions become eight received and
two lost to packet error. A permanent regression accounts for every attempt. The evidence records
per-file exceptions and verified SHA256 hashes; no general outcome exception is permitted.
[Quiet](check-interference-quiet.json), [contested](check-interference.json), [custody](custody.json)
and [contact](../m2a/check-contact.json) retain the per-seed evidence.
D24 gates explainability, detection timing and expiry. Overlap with the true footprint is
measured and reported, not a pass/fail threshold.

The regenerated [alarm report](../m1-5/c-alerts.json) for `c912b41` counts the shared queue, including degraded-custodian
Attention entries and measured-region Info entries (Info is logged, not annunciated). Quiet
Valley Watch and its radio arm average 0.375 and 0.55 annunciations per ten minutes, respectively.
Contested Valley Watch averages 3.5, with a busiest ten-minute window of 26 and two of twenty
seeds over the flood line. Cut Off averages 2.458 and Far Valleys 3.563; both remain reported
contested worlds under the existing rulings. These operator-load limits are retained in the report.
The reconnect fix reduces Cut Off from 65 to 59 annunciations and Far Valleys from 228 to 114.
Their busiest windows are 5 and 8; neither has a flood seed. Far Valleys previously had eight
flood seeds and a busiest window of 14. Contested Valley Watch's 140 annunciations and the
quiet-world figures are unchanged. All 200 runs have zero event/frame disagreements.

The [seed-15 audit](comms-episodes-seed15.json) separately records every degraded-custodian edge
with the station's radio report, contact and matched custody immediately before and after it.
It reports 25 openings (6 jam-classification changes, 19 custody changes), 25 closures (3 deafness
clears, 22 custody changes), and no contact loss. D36 opens eleven times. The custody changes at
openings make the degraded drone sole custodian; at closures another heard custodian appears.
No closure is caused by clearing jam classification. This remaining operator-load limitation is
disclosed, without retuning the source or silently changing custody/alert policy. Reproduce it
with `node tools/metrics/comms-episodes.mjs scenarios/valley-watch-contested.json 15 --out docs/perf/m2b/comms-episodes-seed15.json`;
append `--check` to compare without rewriting.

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
The final baseline evidence amendment added an opt-in uncapped contested probe. Its
[run on `27efb11`](https://github.com/kaseLunt/skein/actions/runs/38939525395) also passed all
twelve jobs. Review-fix checks are tracked on [PR #13](https://github.com/kaseLunt/skein/pull/13).

## Readability

The web review lane's readability run, on the integrated lane at commit d716543 (after the measured
region's label began keeping its cell), by
`READABILITY=1 npx playwright test e2e/readability.spec.ts --workers=1` on the production build
(port 5294, the quality-of-service watcher running): 11 tests passed in 27.2 min, the reference scenes
12.2 min of it, every gate unchanged. Every figure below reads as it did in the lane's earlier run at
2ddce4c (27.0 min).
The reference scenes are 10 sets (the five Valley Watch ticks; Cut Off in Picture and in Truth
with Comms; Far Valleys before its mast; and Valley Watch Contested at T+07:00, tick 4,200, in Picture
and in Truth with Comms) at five viewports and three camera setups, 150 scenes. The figures are the
run's `summary` in `web/captures/readability/results.json` (git-ignored; the run regenerates it).

| Figure | Reading | Gate |
|---|---|---|
| Scenes | 150 | 150 |
| Label overlaps | 0 | 0 |
| Labels outside the visible stage | 0 | 0 |
| Labels under chrome | 0 | 0 |
| Close pairs (closer than 2 px) | 0; least gap 2 px | 0; least gap at least 2 px |
| Hidden high-priority labels | 0 | 0 |
| Smallest label type | 12 px | at least 12 px |
| Fewest friendly-colored pixels about a drone | 48 | at least 40 |

The new Valley Watch Contested scenes (30 of the 150) read 0 overlaps, 0 close pairs, 0 hidden
high-priority labels, a 2 px least gap, 12 px type and at least 58 friendly pixels. The slot-maps test
finds ten sprites, the degraded drone's among them, each with pixels inside its slot and none outside.
The pinned one-unheld scene (T1.13 at tick 760) reads 13 labels, 0 overlaps and 0 hidden. The jump,
hidden-alert sweep (120 ticks in Truth, none hidden), figure-rate, banner and font, card-density, Imagery
and MIL-STD-1472H tests also passed in this run.

## Snapshot-packing validation — M2B-PERF follow-up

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
guards rejected every attempt. A replacement accepted timing capture remains pending under
M2B-PERF; the owner chose to carry this measurement as a named post-merge follow-up.

## Timing method

Builds, unit tests and correctness probes finish before timings. The shared desktop must pass a
process/CPU interference guard; rejected runs do not establish a performance budget. Guard samples
are saved alongside each measurement. The [headed runner](../../../tools/perf/m2b-headed-guard.ps1)
and [process filter](../../../tools/perf/m2b-process-guard.ps1) live in `tools/perf/`; their
[independent source review](guard-review.md) is retained here. Run the headed runner from the repository root
after building the application; it runs the full and uncapped probes sequentially. The other
measurements use the following commands:

```text
node tools/perf/wasm-tick.mjs scenarios/valley-watch-contested.json
pwsh -File tools/perf/m2b-headed-guard.ps1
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
pass for those recorded builds, while the current simulated-scrub landing budget remains open
under M2B-PERF. These are historical measurements, not timings of the subsequent review fixes.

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
| [Attribution](#archived-rejected-captures) | 8.20 / 38.08% | 7 | 297.2 ms |
| [Background apps](#archived-rejected-captures) | 10.15 / 25.90% | 22 | 293.1 ms |
| [Isolated bursts](#archived-rejected-captures) | 4.30 / 40.49% | 3 | 257.5 ms |
| [Background download](#archived-rejected-captures) | 7.68 / 21.09% | 10 | 292.9 ms |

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

The latest rejected full probe, uncapped probe and guard, including their former canonical-name
copies, are privately archived with the other rejected captures. The
[archive index](#archived-rejected-captures) preserves their exact hashes and rejection reasons.
There is no current canonical headed capture. The accepted pre-packing capture remains committed
and is the only headed capture in the accepted list in [timing-status.json](timing-status.json).
PR #13 is ready for review; engine/docs review-fix validation is recorded above, and the web review
lane's fixes are validated by the [Readability](#readability) section and the release note's cited tests. Clean
headed acceptance belongs to M2B-PERF after merge. The accepted historical source-on Node and native
scale records remain.

## Prior checkpoint timing history

The earlier checkpoint had no accepted performance capture. Its final 25-minute retry window on
2026-10-02 ended without an accepted Node run: other checkouts continued building and testing,
with the last sampled CPU load around 90–100%. The headed and scale stages were not reached.
[The retry log](timing-attempts.txt) records that limit. The private capture identified in the
[archive index](#archived-rejected-captures) preserves the rejected reconciliation attempt:
1.941 ms overall and 1.949 ms with a source on,
rejected because mean CPU was 17.287%, above the 15% guard. Two older TypeScript language
servers each consumed a full core. This result does not establish performance acceptance.

A subsequent Node capture while the machine settled and the first 200-drone scale capture were
also rejected for CPU bursts, despite whole-run means below 15%. The first headed capture and
its false guard predate the child-exit accounting correction above and the accepted repeat.
The [archive index](#archived-rejected-captures) identifies these rejected files and their hashes.
None of these discarded figures is used to establish a budget.

Discarded measurements are retained in the private archive; their guard is false. A measurement
with a false guard is not an accepted result, even when its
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

The other added checks prove that placement and watch-area drawing cannot both own a map click.
Escape and the explicit exercise-panel close control cancel placement. A card that takes the panel's
slot below 1500 px cancels it too: the web review lane's fix, pinned by its own case (`web/e2e/jamming.spec.ts`,
"below 1500 px a card taking the slot from the exercise panel disarms Place: the tool returns to select
and a map click places nothing"), timed quiet rather than in this loaded calibration. An actual WASM
live-input branch discards an obsolete queued lift
only after prospective validation succeeds. Refused branches leave the digest and mixed replay log
unchanged.

## Archived rejected captures

The owner approved private archival on 2026-10-16. All 23 original files were copied
and SHA-256 verified before removal from the tracked evidence directory. They remain in the
owner's private evidence archive; these hashes identify the exact bytes. Every listed capture
was rejected and remains unsuitable for performance acceptance. The three canonical-name files
are copies of the final rejected attempt, not accepted measurements.

| File | Bytes | SHA-256 | Rejection reason |
|---|---:|---|---|
| `discarded-wasm-1.json` | 5402 | `a8af66ca5e2a07be26f9a320158c558af04306b736dbf1744214de3515c1aa94` | Guard rejected: pre-window CPU 20.091%; mean CPU 17.619% >= 15%; consecutive CPU samples >= 15%. |
| `discarded-wasm-2.json` | 8581 | `371ada1d6d2860b7dfb2b625aa0dc760aa0cf3cd5cbf39c359a38d404205f65f` | Guard rejected: pre-window CPU 80.301%; mean CPU 47.126% >= 15%; consecutive CPU samples >= 15%; competing processes detected. |
| `headed-contested-discarded-2026-10-16-attribution.json` | 24008 | `c472f5150afeed45497ad6de41299051e443f45c095a438ce56756b91bdb8ca9` | Rejected separate-inventory/process attribution and CPU interval accounting. |
| `headed-contested-discarded-2026-10-16-background.json` | 23932 | `03872bee3810a502b37d0ff5bb281b706f902bc55028ed51a2fa271f0cd5c801` | Guard rejected: other CPU peak 25.905% > 15%. |
| `headed-contested-discarded-2026-10-16-bursts.json` | 23876 | `7f9dc2e2d7bfc0f45f907965f3322485e936f535c7161bbe9691df44c5da66c0` | Guard rejected: other CPU peak 40.493% > 15%. |
| `headed-contested-discarded-2026-10-16-download.json` | 23802 | `37071249d7aa3893a8564f34a2abadcfb5eef2712b962c49c1cf4e083a87d410` | Guard rejected: other CPU peak 21.088% > 15%. |
| `headed-contested-discarded-exit-accounting.json` | 23775 | `1b3b264724071433a2c5ad30c64686f30f1d8f5b1e5246874b10479f3b834993` | Rejected child-exit CPU accounting; never accepted retroactively. |
| `headed-contested-uncapped-discarded-2026-10-16-background.json` | 17543 | `8704d3eb962436b990b7699c9820f127a6425809108bf4061d4ff85202f99e34` | Guard rejected: other CPU peak 25.905% > 15%. |
| `headed-contested-uncapped-discarded-2026-10-16-bursts.json` | 17544 | `4e1244cb4893e1fc1c7435dce29325cd14ae95b4211b51f6c9cc9a80327c60eb` | Guard rejected: other CPU peak 40.493% > 15%. |
| `headed-contested-uncapped-discarded-2026-10-16-download.json` | 17514 | `8a996688af7da9931c1a2dd288a2c563044b37b2cc15e26865549b51ed3ea278` | Guard rejected: other CPU peak 21.088% > 15%. |
| `headed-guard-discarded-2026-10-16-attribution.json` | 29428 | `2ddfc3be9a0623dbf59444bdc7df330faa615e61fa53d178986a13cc2166dd97` | Rejected separate-inventory/process attribution and CPU interval accounting. |
| `headed-guard-discarded-2026-10-16-background.json` | 275948 | `8cba656c58bb90b25371becb596a7ccabbf6dc0730c9f339550aafa7fe65f763` | Guard rejected: other CPU peak 25.905% > 15%. |
| `headed-guard-discarded-2026-10-16-bursts.json` | 286835 | `465677e17312244002d688525f0bb11682184557e2b59c363d4d5a4ee4cff16d` | Guard rejected: other CPU peak 40.493% > 15%. |
| `headed-guard-discarded-2026-10-16-download.json` | 286880 | `52f6ef7b001c353406b25f58faeaeae88ee720da78c3786414981630a9d0e9f8` | Guard rejected: other CPU peak 21.088% > 15%. |
| `headed-guard-discarded-exit-accounting.json` | 26098 | `601cd7073a5db7cba17410e5ce8bf16896f055bc67532f088b6302f68982fbe0` | Rejected child-exit CPU accounting; never accepted retroactively. |
| `scale-200-discarded-bursts.json` | 12329 | `d6f97adfe4f2e07d0f84cb87ffcc207824212e2098852cb46b1cbb41c10e03ca` | Guard rejected: consecutive CPU samples >= 15%. |
| `wasm-tick-discarded-2026-10-15-reconciliation.json` | 5422 | `f752cde5d04c810c4ae41b1940e9477248d2c98b0644c6d23b8023197293e500` | Guard rejected: pre-window CPU 15.340%; mean CPU 17.287% >= 15%; consecutive CPU samples >= 15%. |
| `wasm-tick-discarded-2026-10-15-settling.json` | 5576 | `fdc7d4d3015527932f44a67f8c074a5365b140643ded992ec589b11c2df8686e` | Guard rejected: consecutive CPU samples >= 15%. |
| `wasm-tick-discarded-busy.json` | 6795 | `66cfaf59ca55dfad503695aff5d7e438ad79f9aaa0e8378851854bd50b5a18d7` | Guard rejected: pre-window CPU 27.544%; mean CPU 69.623% >= 15%; consecutive CPU samples >= 15%. |
| `wasm-tick-discarded-other-run.json` | 6623 | `c031504ec2d0b371c8f5699f9c19649ea6c281a823eb77fb2c62a6325ce40721` | Guard rejected: pre-window CPU 68.697%; mean CPU 29.487% >= 15%; consecutive CPU samples >= 15%; competing processes detected. |
| `headed-contested.json` | 23802 | `37071249d7aa3893a8564f34a2abadcfb5eef2712b962c49c1cf4e083a87d410` | Guard rejected: other CPU peak 21.088% > 15%. |
| `headed-contested-uncapped.json` | 17514 | `8a996688af7da9931c1a2dd288a2c563044b37b2cc15e26865549b51ed3ea278` | Guard rejected: other CPU peak 21.088% > 15%. |
| `headed-guard.json` | 286880 | `52f6ef7b001c353406b25f58faeaeae88ee720da78c3786414981630a9d0e9f8` | Guard rejected: other CPU peak 21.088% > 15%. |
