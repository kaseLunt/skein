# M2b jamming

M2b connects the approved interference module to the radio channel, drone observations and the
operator display. The implementation checkpoint is preserved on `m2b`; reconciliation onto main
`e5c9df1` began on 2026-10-15 in `codex/m2b-integration`. [Plan](../plans/2026-10-02-m2b-jamming.md) ·
[Study note](../study/m2b-jamming.md) · [Design](../specs/2026-09-28-m2-contested-design.md).

Reconciliation, correctness verification and the information-boundary review are complete.
Hosted CI on `fdcd895` passed all twelve jobs and all 85 browser cases. Source-on WASM and native
scale measurements are accepted. Release acceptance remains open: the fresh headed probes passed
their tests, but their process/CPU guards rejected the captures. [PR #13](https://github.com/kaseLunt/skein/pull/13)
remains draft pending an accepted headed measurement after checkpoint packing. At the owner's
request, this checkpoint finishes the commit and CI work and leaves performance acceptance pending.

## Try it

Start the web app and open `/?scenario=/valley-watch-contested.json&seed=1`. Press **X** for exercise
control: choose 1 W or 10 W and click a site, or lift a listed source. Inputs take effect next tick
and appear on the exercise timeline. The replay link includes the mixed operator/exercise log.
The scripted source is active from 300 to 900 seconds.

Press **C** for Comms. Picture uses received neighbor reports and the team's measured region.
Truth adds source ghosts and source-only footprint cells at 250 m AGL. View as shows the drone's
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

## Evidence

The final 20-seed contested run in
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

D24 gates explainability, detection timing and expiry. Overlap with the true footprint is
measured and reported, not a pass/fail threshold. Actual samples have different altitudes, and a
retained report can outlive the source window. The JSON also records every seed's delivery counts
by class; one broadcast send can produce many receiver outcomes.

The [quiet radio arm](../perf/m2b/check-interference-quiet.json) passes all 20 seeds with zero
raised cells, jammed time or deaf time. The existing [custody gate](../perf/m2b/custody.json) passes
at 0.832961 mean against 0.80; [Cut Off contact](../perf/m2b/contact.json) passes all 20 seeds,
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

Integrated Rust verification passes: 596 tests, four existing intentional ignores, formatting,
clippy with warnings denied, and the boundary check. The web build, lint and TypeScript checks
pass; 1,376 ordinary unit tests across 120 files pass. The full alarm report's eleven opt-in tests also pass.
All ten native/WASM parity cases pass. All 85 browser cases pass in the
[green hosted run on `fdcd895`](https://github.com/kaseLunt/skein/actions/runs/38868927104), including
the dependent accessibility/probe checks. The [browser record](../perf/m2b/browser-verification.json)
also preserves the earlier local sweep and focused reruns as combined coverage.
Before snapshot packing, the contested replay regression checked the 64 MiB snapshot budget,
snapshot thinning and exact source-active restoration. Its partition check uses the two-way routing graph even when the
station hears one-way heartbeats. Vehicle-truth parity and the sixteen drone activity/contact
cues remain covered by the existing regressions.

**Snapshot-packing correctness; headed acceptance pending.** The worker now retains independent,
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
A replacement headed measurement that passes the process/CPU guard remains pending.

The [verification and timing record](../perf/m2b/measurements.md) gives the commands, measurement
windows and process guards. The accepted [Node WASM capture](../perf/m2b/wasm-tick.json) meets the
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
acceptance remains open. In the historical capture, cold load was 3.91 MB, TTI 570.1 ms, and first-visible state-to-screen p95 17.9 ms, within
their budgets. Shown-whole p95 122.4 ms is the intentionally interpolated result, reported
separately. Far-ahead seeks beyond simulated history took 21.470 s at load and 7.483 s after input.

Fresh full and uncapped frame-cost probe tests passed after packing, but their process/CPU
guards rejected the captures. The latest attempt encountered Teams, a background downloader
and Defender activity. None establishes a fresh accepted packed-seek result. The
[timing record](../perf/m2b/measurements.md) retains these observations and the earlier real misses.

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

**Information boundary review.** The [formal review](../perf/m2b/boundary-review.md) covers the
reconciled model, autonomy, engine and worker boundaries and has no remaining findings. It found
and verified the fix for replay branching: an input is checked against the future that will
survive the branch, without mutating the real state when rejected. Native regressions and an
independent actual-Timeline/rebuilt-WASM reproduction prove earlier lifts, invalid-input
atomicity, abandoned-input removal, source limits and exact replay. New alert tests prove that
source/drone-truth poisoning cannot change station-derived events or their locations.

The full [alarm report](../perf/m1-5/c-alerts.json) covers ten worlds and twenty seeds each,
including M2b entries from the actual shared queue. Every gated custody world passes the rate
and flood limits, with zero event/frame disagreements in all 200 runs. Contested Valley Watch
is reported separately: 3.5 annunciations per ten minutes on average, a busiest window of 26,
and two of twenty seeds above the flood threshold. The scenario's deliberate degradation does
not waive that operator-load limitation; it is measured rather than treated as a steady-world gate.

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

The subsequent [hosted run](https://github.com/kaseLunt/skein/actions/runs/38868927104) on
`fdcd895` passed all twelve jobs: Rust, parity, all five 20-seed gate runners, all five web shards,
and the dependent accessibility/probe checks. All 85 browser cases passed. Both packed-checkpoint
memory cases also have three successful loaded local runs each.

Still open: a fresh headed capture that passes the process/CPU guard and establishes the
post-packing UI budgets. PR #13 remains draft. Accepted source-on WASM and 200/500-drone scale
captures are unchanged, and the pre-packing headed result remains historical evidence.
The single format-9 merge commit includes regenerated summaries, paired arms, gate reports,
alert logs, web fixtures and the full alarm-count report. This checkpoint does not close release
acceptance or claim that all UI budgets are met.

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
