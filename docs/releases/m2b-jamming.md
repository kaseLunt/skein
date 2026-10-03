# M2b jamming

M2b connects the approved interference module to the radio channel, drone observations and the
operator display. Work is isolated on `m2b`; the owner authorized proceeding ahead of the remaining
M2a UI tasks. [Plan](../plans/2026-10-02-m2b-jamming.md) ·
[Study note](../study/m2b-jamming.md) · [Design](../specs/2026-09-28-m2-contested-design.md).

This is an implementation checkpoint, not a closed release. Reconciliation waits for the owner's
confirmation that the M1.5c and M2a UI base is ready. The remaining work is listed below.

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
- Snapshot format changes once, 7 to 8. Source paths and observations restore as state; derived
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

Committed summaries pass `summaries.sh --check`. [The comparison](../perf/m2b/summary-compatibility.json)
against `ab611fd` allows only `final_digest` for the six existing ideal summaries: every prior behavior figure and message
byte count is unchanged. Across all nine existing summaries, the only additional allowed changes
are sent bytes and their per-node/rate breakdowns, because radio heartbeats now carry measurements.
The paired [M2a arms](../perf/m2a/arms.json) are regenerated from the same final engine.

The [250/400 m probe](../perf/m2b/jammer-probe.md) records the scenario site and a high-ground
comparison at 1/10 W. It supports retaining the current 10 W scenario: 30.25% of sampled cells are
raised at 250 m and 36.75% at 400 m. These are fixed-grid diagnostics, with sampling limits stated;
the moving-fleet evidence above determines the actual exercise outcome.

Final Rust verification passes: 496 tests, two existing intentional ignores, formatting, clippy
with warnings denied, and the boundary check. The web build, lint and TypeScript checks pass;
724 unit tests and the full 66-test browser suite pass, including accessibility. An additional
contested replay regression stays within 64 MiB, exercises snapshot thinning, and restores the
source-active digest and Truth exactly. It proves a two-way network partition even while the
station can hear one-way heartbeats. All nine native/WASM parity cases pass, including mixed
exercise inputs and a source-active snapshot restore. A 1,200-tick
regression preserves vehicle truth bit-for-bit across ideal, radio and jammed arms while proving
that their communication outcomes differ. Drone cue tests distinguish all 16 implemented
activity/contact-state combinations using rendered geometry and label content.

The [verification and timing record](../perf/m2b/measurements.md) gives the commands, measurement
windows and process guards. Performance capture is pending a valid quiet window on the shared
desktop; discarded busy-machine timings do not establish the 3 ms budget.

**Expiry clarification.** Region age starts at `window_start_tick`, the oldest actual measurement
behind the three-sample level. Its report time remains separate provenance. This keeps the strict
60-second quiet deadline: a post-shutdown report cannot restart the age of its pre-shutdown
evidence. At 1 Hz the normal retention after the newest sample is about 58 seconds. The regression
test includes two elevated samples followed by a quiet outlier, and adds no source knowledge to
the station.

**Information boundary review.** The independent integration review checked source admission,
staggered cache restore, deterministic measurement keys, report expiry, footprint membership and
step ordering. The crate dependency gate passes. Engine poison tests check that changing source
truth leaves Picture and drone-view queries unchanged; presentation queries leave simulation
digests untouched. The browser poison test checks labels and source presence in Truth. It does
not directly assert zero source-marker and source-footprint geometry in both other lenses. A
formal boundary review or cross-model pass has not yet run.

## Remaining at reconciliation

After the owner confirms the base is ready, merge `main` into `m2b` in one merge commit. Use
M1.5c's frame APIs as the base and extend M2a's generic radio UI. The later branch re-bumps
`SNAPSHOT_FORMAT` in that merge commit and regenerates summaries and `arms.json` together.

1. Require poison tests that assert zero source markers and source-footprint geometry in both
   Picture and View as, with a positive control in Truth and lens-transition coverage.
2. Add the measured region's Layers/legend row through `layerGroups`, using the hatch swatch.
   The map hatching and label already exist; this legend row does not.
3. Run hosted CI on the committed reconciled branch when its PR opens, including the separate
   quiet and contested 20-seed gate runners. They are wired and passed locally; hosted CI is pending.
4. Run a fresh formal boundary review against the reconciled code, including the view and
   exercise-input seams. Existing independent reviews do not stand in for this review.
5. Coordinate a quiet machine window with the owner for the source-on WASM 3 ms gate, headed
   16× playback, and 200/500-drone scale reports. All remain pending.

The existing implementation and evidence are preserved in a checkpoint commit before this work.
The generic OD36 observation-only delivery log belongs to **M2c Heal**, by the owner's assignment.
M2b's aggregate per-class delivery counters remain in serialized channel state; they are not that
separate log.

## Limits

The measured region is evidence of degraded communications, not emitter localization. A drone
that loses its uplink may have a fresh own measurement that the station cannot receive. The Truth
footprint uses a fixed 250 m reference altitude. M2b does not add intent repair, climbing, relay
planning, capacity, counter-jamming or an effector.

Existing ideal behavior and message bytes remain unchanged. Radio heartbeat bytes grow to carry
measurements and neighbor records. All state digests deliberately move with format 8; committed
summaries and paired-arm evidence are regenerated together.
