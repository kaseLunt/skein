# M2b jamming

M2b connects the approved interference module to the radio channel, drone observations and the
operator display. Implementation checkpoint `ba4ac32` was reconciled onto main `e5c9df1`, beginning
on 2026-10-15. [Plan](../plans/2026-10-02-m2b-jamming.md) ·
[Study note](../study/m2b-jamming.md) · [Design](../specs/2026-09-28-m2-contested-design.md).

The reconciled baseline `27efb11` passed correctness verification, information-boundary review
and [all twelve hosted CI jobs](https://github.com/kaseLunt/skein/actions/runs/38939525395), including
all 85 browser cases. [PR #13](https://github.com/kaseLunt/skein/pull/13) is ready for review.
The engine/docs review fixes have fresh local correctness evidence below; the separate web review
lane delivers the web fixes, each with the test that pins it ([Reconciliation acceptance](#reconciliation-acceptance)).
[Current hosted checks](https://github.com/kaseLunt/skein/pull/13/checks) track the PR head.
The owner assigned
fresh headed performance acceptance to **M2B-PERF**, a named post-merge follow-up rather than a
merge blocker. The historical source-on WASM and native scale captures remain accepted, while
the rejected headed captures establish no fresh post-packing performance result. This note does
not claim that all UI budgets are met or that the PR has merged.

## Try it

Start the web app and open `/?scenario=/valley-watch-contested.json&seed=1`. Press **X** for exercise
control: choose 1 W or 10 W and click a site, or lift a listed source. Inputs take effect next tick
and appear on the exercise timeline. The replay link includes the mixed operator/exercise log.
The scripted source is active from 300 to 900 seconds.

Press **C** for Comms. Picture uses received neighbor reports and the team's measured region.
Truth shows source ghosts and source-only footprint cells at 250 m AGL; while Comms is on it does not
draw the measured region or its label, whose lines would read as true links, and with Comms off it
draws them again (`web/e2e/jamming.spec.ts`, "the measured region and its label give way to the true
links in Truth while Comms is on, and the legend says so; with Comms off the region and its label are
drawn again (ruling (c))"). The measured region hatches south-west to north-east and the footprint
north-west to south-east, so where they overlap they cross-hatch (`web/src/scene/radio.test.ts`,
"each hatch runs its own way across every cell, the union edge the same either way: south-west to
north-east (the measured region's), north-west to south-east (Truth's footprint's)"). The region's
"Interference (measured)" label stands on its largest connected cluster, by the cell nearest the
cluster's centroid (`web/src/ui/LabelLayer.test.ts`, "stands on the largest cluster's cell nearest its
centroid while it is on the stage, not on the cell the report lists first"), and keeps that cell
while it stays raised, in the cluster, on the stage and has room for the label (same file,
"keeps the cell it stood by, not its place in the order, when a new picture reorders the cluster:
the cell nearest the centroid, or the one it stood by because that had no room, and its slot
there"). View as shows the drone's
own radio report and neighbor table; it has no neighbor coordinates with which to draw map edges.
A silent drone's card and footprint use the station's last report.

## What changed

- The engine refills noise-plus-interference by receiver before step-4 link refresh. Hysteresis,
  best-SINR routing and packet errors all use that receiver level. Empty active sets still return
  the floor exactly.
- Routes require two-way links. Original transmissions can reach a receiver outside that component
  on a one-way link; those receptions never forward. Cuts suppress both directions.
- Scripted sources follow scenario windows. Live sources have stable, never-reused IDs. Admission
  checks the whole future exercise queue, including the four-source limit and lift order.
- Own-level and neighbor observations are deterministic sensor data. Autonomy never receives source
  definitions. Radio heartbeats carry classification and measurements; the station retains their
  measured region with finite expiry.
- D24 provenance, exact classified drone-time and per-class delivery outcomes are reported by
  `check-interference`. Capacity and shedding remain in M2e; this slice does not measure shedding.
- Snapshot format is 9 after reconciliation, combining main's format-8 evaluator layout with
  M2b's independently developed format-8 jamming layout. Source paths and observations restore as state; derived
  receiver levels and presentation footprints remain scratch. Ideal heartbeats keep their original
  encoded variant.

The review fixes qualify the **deaf-only sole-custodian alarm** after contact returns: it waits
one heartbeat period, or a distinct heartbeat sent after the return. The first report can still
carry the drone's old station-heard time. D27's deaf classification stays immediate, as does a
jammed sole-custodian alarm. Confirmation uses received-heartbeat history already in the snapshot;
there is no new state field or format bump. Tests cover transient recovery, sustained deafness,
old/duplicate reports, custom contact horizons and exact snapshot continuation.

The contested D24 runner now explicitly requires a met activation in **every seed**. Disabling
sources or never switching one on fails that runner; the quiet control still permits no sources.
Detection requires a full measurement window from the new activation, so a retained region cannot
instantly satisfy a later activation. The provenance check matches both ends of each three-sample
window. An unexplained raise is a fail-closed provenance/mismatch result, not another physical
cause. A feedback guard clears the D24 history and counters and checks that all other simulation
state and events stay identical. Burn-through now also has a regression through the real
`LinkCache` up/down hysteresis, beyond the analytic SINR check.

## Evidence

The regenerated 20-seed contested run for engine fix `c912b41` in
[`check-interference.json`](../perf/m2b/check-interference.json) passes D24:

| Measure | Result |
|---|---:|
| Activations detected | 20 of 20 |
| Time to first raised cell | 2.1–2.2 s |
| Explained raised reports | 172,296 |
| Noise-explained / unexplained raises | 0 / 0 |
| Quiet-region violations | 0 |
| Classified drone-seconds inside / outside the 250 m footprint cells | 83,268.9 / 102.0 |
| Raised-cell samples inside / outside that footprint, sampled at 1 Hz | 277,104 / 74,774 |

Every seed meets the now-required activation; the measured figures are unchanged from `27efb11`.

D24 gates explainability, detection timing and expiry. Overlap with the true footprint is
measured and reported, not a pass/fail threshold. Actual samples have different altitudes, and a
retained report can outlive the source window. The JSON also records every seed's delivery counts
by class; one broadcast send can produce many receiver outcomes.

The [quiet radio arm](../perf/m2b/check-interference-quiet.json) passes all 20 seeds with zero
raised cells, jammed time or deaf time. The existing [custody gate](../perf/m2b/custody.json) passes
at 0.832961 mean against 0.80; [Cut Off contact](../perf/m2a/check-contact.json) passes all 20 seeds,
with silence after 4.9 seconds and recovery after 0.9 seconds.

The [comparison against main `e5c9df1`](../perf/m2b/summary-compatibility.json) names every
allowed change. The six ideal scenarios retain every behavior figure and message-byte count;
only layout digests move. Radio heartbeat bytes grow for received measurements and neighbor
reports. Far Valleys also has ten original station-to-D4 one-way reception attempts that main
called unreachable: eight arrive and two fail the packet-error check. The permanent regression
`channel::reconciliation_tests::far_valleys_quiet_summary_changes_only_by_ten_original_sender_one_way_attempts`
accounts for all three changed counters; those exceptions apply only to Far Valleys. The
retained custody report has no changed fields. The paired [M2a arms](../perf/m2a/arms.json) are
regenerated from the same integrated engine.

The [250/400 m probe](../perf/m2b/jammer-probe.md) records the scenario site and a high-ground
comparison at 1/10 W. It supports retaining the current 10 W scenario: 30.25% of sampled cells are
raised at 250 m and 36.75% at 400 m. These are fixed-grid diagnostics, with sampling limits stated;
the moving-fleet evidence above determines the actual exercise outcome.

At the baseline, integrated Rust verification passed: 596 tests, four existing intentional ignores, formatting,
clippy with warnings denied, and the boundary check. The web build, lint and TypeScript checks
passed; 1,376 ordinary unit tests across 120 files passed. The full alarm report's eleven opt-in tests also passed.
All ten native/WASM parity cases passed. All 85 browser cases passed in the
[final baseline hosted run on `27efb11`](https://github.com/kaseLunt/skein/actions/runs/38939525395), including
the dependent accessibility/probe checks. The [browser record](../perf/m2b/browser-verification.json)
also preserves the earlier local sweep and focused reruns as combined coverage.
Before snapshot packing, the contested replay regression checked the 64 MiB snapshot budget,
snapshot thinning and exact source-active restoration. Its partition check uses the two-way routing graph even when the
station hears one-way heartbeats. Vehicle-truth parity and the sixteen drone activity/contact
cues remain covered by the existing regressions.

For engine fix `c912b41`, the full Rust suite passes **610 tests**, with the same four intentional
ignores; formatting, all-target clippy and the boundary check pass. All ten parity cases and all
five 20-seed gates pass. Alert logs, transport fixtures, all eleven JSON summaries and paired arms
regenerate unchanged; required `--check` runs and the recorded comparison hashes against `e5c9df1`
remain valid. The web WASM build, lint, TypeScript and production build pass. All 1,376 ordinary
web tests have passing coverage across the full run and the focused report-consistency rerun.
The full alarm report's eleven opt-in tests pass after recounting all 200 runs. Hosted results for
the follow-up commits are listed in the [current PR checks](https://github.com/kaseLunt/skein/pull/13/checks).
These are correctness results, not new performance measurements.

**Snapshot-packing correctness; M2B-PERF follow-up.** The worker now retains independent,
lossless packed checkpoints, preserving the public engine snapshot bytes and format 9,
100-tick cadence, 64 MiB budget and thinning fallback. The [production-codec evidence](../perf/m2b/snapshot-packing.json)
reduces all 121 actual contested seed-1 checkpoints from **108,849,085 to 41,269,953 bytes**.
All 121 round-trip exactly and restore identical WASM digests and serialized snapshots; selected
continuations also match events and source Truth. The [independent review](../perf/m2b/snapshot-review.md)
passed 57 focused tests, 1,000 generated round-trips, 17,281 independently encoded blocks,
all 121 restored digests and 396 continuation steps. Its raw `Buffer.slice()` alias finding was
fixed with owned copies and a regression; no findings remain. Browser cases for full retention
at 64 MiB and exact restoration after thinning at 8 MiB each passed three loaded runs,
with zero retries and the timeout unchanged. These checks also passed in hosted CI.
A replacement headed measurement that passes the process/CPU guard remains pending under
M2B-PERF after merge.

The [verification and timing record](../perf/m2b/measurements.md) gives the commands, measurement
windows and process guards. The accepted historical [Node WASM capture](../perf/m2b/wasm-tick.json) meets the
3 ms gate: **1.997 ms mean with the source on**, 1.986 ms over the full run. Its slowest measured
batch averaged 2.336 ms; that is not a worst individual tick.

The accepted [headed capture before snapshot-packing work](../perf/m2b/headed-before-snapshot-packing.json)
and [guard](../perf/m2b/headed-before-snapshot-packing-guard.json) record 16× playback on the shared
RTX 5070 desktop at 1600 × 900, wholly inside the active-source window. Relief and Imagery each
dropped no frames at 60 Hz and had no animation frame over 50 ms. Their 16.8 ms frame-interval p95
reflects display timing; it is not an uncapped frame-cost measurement. Main-thread work, labels
and panels had p95 costs of 0.80, 0.30 and 0.50 ms. The build stamp `c138034-dirty` identifies
that historical pre-packing app build; later pre-capture changes were tests and documentation only.

Accepted native scale reports average **18.906 ms at 200 drones** and **164.350 ms at 500**,
with the source active ([200](../perf/m2b/scale-200.json), [500](../perf/m2b/scale-500.json)).
These are reported limits, not passes against the 50-drone WASM gate.

That pre-packing headed capture did **not** establish every UI budget. Two already-simulated scrubs landed
in 682.7 and 983.3 ms, exceeding 500 ms, though every preview appeared within 16.5 ms. The four
later explicit simulated seeks passed, worst 344.3 ms. Main's M2a UI ideal-scenario probe had
145.0 ms median / 188.2 ms worst scrub landing; M1.5d had 149.4 / 183.8 ms. This is a newly
measured contested-scenario miss, not a previously accepted limit; the different scenario,
build and probe do not establish an M2b-specific cause. Snapshot packing addresses the checkpoint
retention and replay-gap issue with byte-exact and browser verification, but its performance
acceptance remains open under M2B-PERF. In the historical capture, cold load was 3.91 MB, TTI 570.1 ms, and first-visible state-to-screen p95 17.9 ms, within
their budgets. Shown-whole p95 122.4 ms is the intentionally interpolated result, reported
separately. Far-ahead seeks beyond simulated history took 21.470 s at load and 7.483 s after input.

Fresh full and uncapped frame-cost probe tests passed after packing, but their process/CPU
guards rejected the captures. The latest attempt encountered Teams, a background downloader
and Defender activity. None establishes a fresh accepted packed-seek result. The
[timing record](../perf/m2b/measurements.md) retains these observations and the earlier real misses.
Rejected artifacts are privately archived; the
[archive index](../perf/m2b/measurements.md#archived-rejected-captures) records their hashes and
rejection reasons. Accepted historical captures remain committed.

The corrected guard shares one process inventory for descendant recognition and competing-job
checks, uses the same counter interval for total and own CPU, validates counters, and retains
process handles for identity. Its 15% limits are unchanged; the [source review](../perf/m2b/guard-review.md)
records the corrections. Rejected attribution and busy-machine captures remain rejected.

**Expiry clarification.** Region age starts at `window_start_tick`, the oldest actual measurement
behind the three-sample level. Its report time remains separate provenance. This keeps the strict
60-second quiet deadline: a post-shutdown report cannot restart the age of its pre-shutdown
evidence. At 1 Hz the normal retention after the newest sample is about 58 seconds. The regression
test includes two elevated samples followed by a quiet outlier, and adds no source knowledge to
the station.

The owner reaffirmed this expiry rule on 2026-10-16 after reviewing the original two seeds'
0.8–0.9-second misses. The [roadmap decision](../roadmap.md#m2b-review-decisions-2026-10-16)
records that history. The owner also retained Valley Watch (contested) as a reported contingency:
it demonstrates degradation and a measured region, without promising a group losing station
contact. One-way reports can keep drones heard when the two-way routing graph splits.

**Information boundary review.** The [formal review](../perf/m2b/boundary-review.md) covers the
reconciled model, autonomy, engine and worker boundaries and has no remaining findings. It found
and verified the fix for replay branching: an input is checked against the future that will
survive the branch, without mutating the real state when rejected. Native regressions and an
independent actual-Timeline/rebuilt-WASM reproduction prove earlier lifts, invalid-input
atomicity, abandoned-input removal, source limits and exact replay. New alert tests prove that
source/drone-truth poisoning cannot change station-derived events or their locations.

The regenerated [alarm report](../perf/m1-5/c-alerts.json) for `c912b41` covers ten worlds and twenty seeds each,
including M2b entries from the actual shared queue. Every gated custody world passes the rate
and flood limits, with zero event/frame disagreements in all 200 runs. Contested Valley Watch
is reported separately: 3.5 annunciations per ten minutes on average, a busiest window of 26,
and two of twenty seeds above the flood threshold. The scenario's deliberate degradation does
not waive that operator-load limitation; it is measured rather than treated as a steady-world gate.
The reconnect qualification fix reduces Far Valleys from **228 to 114 annunciations**, with a
busiest window of 8 and zero flood seeds (previously 14 and eight). Cut Off falls from **65 to 59**,
with a busiest window of 5 and zero flood seeds. Their means are 3.563 and 2.458 per ten minutes,
respectively; both remain reported contested worlds under the existing owner rulings. Contested
Valley Watch's 140 annunciations and the quiet-world figures are unchanged.

The [seed-15 episode audit](../perf/m2b/comms-episodes-seed15.json) explains the remaining repeated
alarms from station-known before/after facts. It has 25 openings and no `ContactLost`: six openings
coincide with jam classification, nineteen with becoming the sole custodian. Twenty-two closures
gain another custodian, three clear deafness, and none clears jam classification. D36 accounts for
eleven openings. This is chiefly custody-dependence churn; the reconnect fix does not suppress it.
The complete event-edge report is regenerated by
`node tools/metrics/comms-episodes.mjs scenarios/valley-watch-contested.json 15 --out docs/perf/m2b/comms-episodes-seed15.json`.
It describes the alarm condition, not a physical cause of packet loss.

## Reconciliation acceptance

The integration extends the shared platform: the reserved symbol slots are live, Comms uses
M2a's renderer and flags, the station-known RADIO section on each drone card has a generic neighbor table, and the
region has a hatch row in `layerGroups`. One `select/draw/place` tool owns map clicks; Escape
cancels it. Identical Truth responses preserve store identity, with no periodic canvas redraw.
The new degraded-sole-custodian and first-measured-interference events enter the shared queue
through `ExternalEntry`; exercise actions do not create operator alarms directly.

The source-geometry browser test uses an active source as its positive Truth control, then
injects nonempty source truth into Picture and View as and checks the actual symbol writer and
footprint geometry across lens transitions. It passed three loaded calibration runs and the
full browser sweep. Fresh captures show one source marker and 152 footprint segments in Truth;
Picture shows zero source geometry and 69 measured-region segments.

The first [hosted CI run](https://github.com/kaseLunt/skein/actions/runs/38862333487) on
[PR #13](https://github.com/kaseLunt/skein/pull/13), head `e451c7b`, passed 11 of 12 jobs, including
Rust, parity, both new 20-seed interference runners and the three existing gates. Web shard 2
passed 22 cases and failed the existing label-click/drag test: a final pan displacement error of
11.32 px against a 3 px tolerance. Its dependent accessibility/probe step did not run; the other
four web shards passed. Instrumented geometry proved the camera correctly clamped at the
context-ring boundary: the fitted view had only 68.6803 px of room for an 80 px pan. The test
now establishes enough pan room before the drag, retaining its original 3 px tolerance;
three loaded repetitions passed with zero retries and the timeout unchanged.

The final baseline [hosted run](https://github.com/kaseLunt/skein/actions/runs/38939525395) on
`27efb11` passed all twelve jobs: Rust, parity, all five 20-seed gate runners, all five web shards,
and the dependent accessibility/probe checks. All 85 browser cases passed. Both packed-checkpoint
memory cases also have three successful loaded local runs each.

Still open under **M2B-PERF**: a fresh full and uncapped headed capture, after the web review fixes,
that passes the unchanged process/CPU guard and establishes the post-packing UI budgets. The owner
approved carrying this as a post-merge follow-up. PR #13 is ready for review; the engine/docs fixes
have the fresh correctness evidence above, and the web review lane's fixes have the tests and the
readability run the next paragraph cites. Accepted historical
source-on WASM and 200/500-drone scale captures remain, along with the pre-packing headed result.
The initial format-9 merge commit includes regenerated summaries, paired arms, gate reports,
alert logs, web fixtures and the full alarm-count report. Follow-up fixes land as new commits.
No merge or fresh headed acceptance is claimed here.

The separate web review lane delivers these fixes: custody-dependent amber rows and label priority
(`web/src/ui/labels.test.ts`, "M2b degraded labels keep uppercase amplifiers and reserve amber for custody
dependence", and `web/src/ui/lists.test.ts`, "a degraded drone needs attention only as the sole heard
custodian"); placement disarming when a card takes the Exercise panel's list slot below 1500 px
(`web/e2e/jamming.spec.ts`, "below 1500 px a card taking the slot from the exercise panel disarms Place:
the tool returns to select and a map click places nothing"); the per-frame radio and region cost, bounded
by rebuild counts, not by a timing (`web/e2e/jamming.spec.ts`, "about 3 simulated seconds of play in the
jamming window rebuild the measured region and its label's clusters only for each new radio picture, never
per frame"); the Exercise panel's hatched frame and its EXERCISE lens-bar tag, which ends the bar and
moves none of its words (`web/e2e/jamming.spec.ts`, "at 1600 px with the panel shown in its hatched frame
Place still schedules a source, and the lens bar ends with the EXERCISE tag, moving nothing"); the
panel's mono coordinates and D26's four-source cap (`web/src/ui/ExercisePanel.test.ts`); the panel's text
contrast, an axe scene in `web/e2e/a11y.spec.ts` ("exercise panel with a source placed, and the lens-bar
tag"); exercise marks on the Picture timeline in the operator-input ink (`web/src/ui/timelineMath.test.ts`);
and the measured region's label keeping its cell from one radio picture to the next, until that cell or
its cluster changes or higher-priority labels fill its room (`web/src/ui/LabelLayer.test.ts`,
"keeps the cell it stood by, not its place in the order, when a new picture reorders the cluster:
the cell nearest the centroid, or the one it stood by because that had no room, and its slot
there", "lets the cell go when it is no longer raised, when it
leaves the cluster the label stands on, or when it leaves the visible stage: the label then stands by the
order's first cell" and "forgets the cell where the layer forgets its scene: at a landing, while the
region is not drawn, and while the label has no place"). The expanded readability suite, 150 reference
scenes, passed every gate at `d716543`; its figures are the "Readability" section of
[`docs/perf/m2b/measurements.md`](../perf/m2b/measurements.md#readability). Headed performance is still
unmeasured here: those cost fixes are checked by counts, and the headed run is the post-merge follow-up
M2B-PERF. The owner retained the Exercise panel in the list slot and deferred View-as map Comms to M2c Heal;
the existing own-radio card and neighbor table remain in M2b.

The existing implementation and evidence are preserved in a checkpoint commit before this work.
The generic OD36 observation-only delivery log belongs to **M2c Heal**, by the owner's assignment.
M2b's aggregate per-class delivery counters remain in serialized channel state; they are not that
separate log.

## Limits

This is a deterministic simulation prototype implementing a documented model. Replay, parity and
the gates establish software consistency; predictive physical accuracy against measured radios or
field data has not been established.

The measured region is evidence of degraded communications, not emitter localization. A drone
that loses its uplink may have a fresh own measurement that the station cannot receive. The Truth
footprint uses a fixed 250 m reference altitude. M2b does not add intent repair, climbing, relay
planning, capacity, counter-jamming or an effector.

Existing ideal behavior and message bytes remain unchanged. Radio heartbeat bytes grow to carry
measurements and neighbor records. State-layout digests deliberately move with format 9; committed
summaries and paired-arm evidence are regenerated together.
