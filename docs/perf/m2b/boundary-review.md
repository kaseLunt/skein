# M2b reconciliation: autonomy and boundary review

Date: 2026-10-15. Reviewed the staged and working integration of main `e5c9df1` and
M2b `ba4ac32`, before its merge commit. A fresh, reports-only reviewer followed
[autonomy-reviewer](../../../.claude/agents/autonomy-reviewer.md), `CLAUDE.md`, the main
spec's autonomy section and the M2 boundary, jamming, exercise and presentation contracts.
The reviewer made no implementation edits; this record was saved afterward at the integrator's request.

**Result: no remaining blocking or should-fix findings in the reviewed engine, autonomy,
model and worker boundaries.** One P2 replay defect was found, fixed and independently verified.
This is a formal boundary review, not a cross-model review or release acceptance.

## Resolved finding: prospective replay branches

`Timeline.live` initially called `checkExercise` against the old queued future before removing
that future. Reproduction: place source 1 at tick 1, lift it at tick 11, advance to tick 30,
seek to tick 5, then lift source 1 earlier. The valid branch was refused with
`invalid exercise input: jammer 1 does not exist or was already lifted`: validation applied
the new lift and then the obsolete tick-11 lift.

The fix uses `InputLog.wouldBranch` and `checkExerciseAfterBranch` before any timeline mutation.
The engine validates a copy with its pending future removed. Ordinary inputs at the horizon
still validate against the actual pending queue. Rejection preserves state, log, queued inputs
and undrained events.

Permanent implementation and regression references:

- [Timeline preflight](../../../web/src/worker/timeline.ts),
  [branch predicate](../../../web/src/worker/session.ts),
  [engine preflight](../../../crates/skein-engine/src/sim.rs) and
  [WASM wrapper](../../../crates/skein-wasm/src/lib.rs).
- [Worker regression](../../../web/src/worker/exercise.test.ts):
  `a lift after a backward seek validates the prospective branch, ignoring an obsolete queued lift`.
- [Engine regressions](../../../crates/skein-engine/tests/jamming.rs):
  `a_seek_branch_validates_against_applied_sources_without_the_abandoned_future` and
  `refusing_a_prospective_branch_preserves_pending_inputs_state_and_undrained_events`.

The reviewer also ran the actual Timeline implementation against rebuilt `WasmSim`, using
Valley Watch (radio), seed 1. The branch accepted the lift at tick 6, removed the old operator
and exercise inputs, rejected an invalid lift without changing state or log, and reproduced
digest `78a00dcf2be1b0cc0ffd994f593cd1505a61f2278c7fffedd716b8fb1ad61bf9` after seek/replay.
Four placements pending at the horizon still caused a fifth to be refused. This independent
WASM check supplements the permanent regressions above.

## Boundary and state findings

- Sources and exercise inputs remain engine-owned. `StationView.operator_inputs` receives
  operator inputs only. Each `LocalView` receives its own radio observation by node ID.
- [Radio observations](../../../crates/skein-engine/src/jamming.rs) use actual transmitters
  and directed reception opportunities. [Classification and region retention](../../../crates/skein-autonomy/src/radio.rs)
  use own measurements and received heartbeats, without source descriptions.
- [Station radio queries](../../../crates/skein-engine/src/radio_view.rs) contain received
  reports. Source geometry has a separate privileged Truth query. Its presentation cache
  neither consumes randomness nor changes the digest.
- New attention events read station reports and station-matched custody only.
  [Event tests](../../../crates/skein-engine/src/sim/radio_event_tests.rs) cover source/drone-truth
  poisoning, repeated reports, sole versus multiple custodians, silence, measured observation
  locations, expiry and snapshot continuation without reopening an existing episode.
- Main's station-only custody log is retained. Its focused provenance test passed.
- Snapshot format 9 covers the persistent source registry, queues, losses, observations,
  classifier histories and evidence. Receiver levels and display transition caches are
  reconstructed after restoration. No new determinism violation or missing persistent
  decision state was found.
- The current `interference.rs` has an empty diff against `ab611fd`: the approved model is unchanged.

## Independently executed checks

| Command | Result |
|---|---|
| `python tools/check_boundary.py` | `information boundary ok` |
| `cargo test -p skein-autonomy --test radio` | 8 passed |
| `cargo test -p skein-engine --test jamming` | 11 passed before the two added branch regressions |
| `cargo test -p skein-engine --test jamming branch` | 2 passed |
| `cargo test -p skein-engine radio_view::tests` | 4 passed |
| `cargo test -p skein-engine the_log_names_a_take_only_from_the_stations_own_data` | 1 passed |
| `cargo test -p skein-engine --test interference` | 14 passed |
| `cargo test -p skein-engine --lib channel::tests` | 21 passed |
| `cargo test -p skein-engine --lib sim::radio_event_tests` | 5 passed |
| `cd web && npx vitest run src/worker/exercise.test.ts src/worker/timeline.test.ts src/worker/session.test.ts` | 47 passed in 3 files |
| Actual Timeline with rebuilt Node WASM, described above | PASS |
| `git diff ab611fd -- crates/skein-engine/src/interference.rs` | Empty |

These are 66 focused Rust tests and 47 web tests. The reviewer inspected the implementer's
broader test and clippy evidence but did not duplicate the full suite, parity, summaries or
performance runs coordinated by the integrator.

## Limits

Browser tests proving zero source-marker and footprint geometry in Picture and View as,
final hosted CI and clean performance acceptance are separate release gates. This review
does not replace those results. It verifies implementation consistency and the information
boundary; predictive physical accuracy against measured radios or field data is not established.
The region gate checks explainability, detection timing and expiry. Overlap with the true
footprint is measured and reported, not a pass/fail threshold.
