# M2a Radio (engine) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal.** This plan builds the first slice of M2 Contested, engine only (OD14):
- the radio channel, which decides from the public terrain which nodes can hear each other;
- a mesh that splits when links fail;
- a station that knows which drones it has lost.

It starts by fixing how custody behaves, so every M2 figure is measured once, on the behavior that
ships (OD17a):
- custodians keep station with their vehicle instead of hovering while it drives away;
- custody churn gets real metrics.

`bench-links` then measures what the link budget costs before anything is built on it. The evidence
is headless:
- the committed CLI summaries;
- a behavior gate on Cut Off, a scripted link cut: the cut group falls silent at the station within
  5 s and is heard again within 5 s of the heal;
- custody over time through the cut, ideal channel against radio, as an SVG.

The UI comes later, into the M1.5 frame, in the M2a UI part (spec §14, *Slice order, demo-first*).

**Architecture.**
- **Custody first** (Tasks 1, 2).
  - Task 1 counts churn in the evaluator, keyed by operator track: flips, chains, sub-second and
    same-tick wins, rapid transfers, and transfers per held vehicle-minute. Task 1b makes each
    track's history follow the operator picture's renames.
  - Task 2 gives the observation planner a keep-station candidate: the drone's offset from the
    forecast's start point (the track snapped to its road), carried to the forecast's mid-horizon
    point, flown at `max_speed` as measured, with no speed matching (CD-M2a-1). The churn
    investigation, committed in Task 1, measured this on a scratch copy: transfers −70 %, the tall
    ridge from 953 to 999 of 1,000, and custody fraction within ±0.005. Ridge Handoff's counted
    handoffs fall from 504 to 2 (both duplicate custody, Task 2's fix round), re-framed as "hand off
    when you must", and its ≥ 95 % in-view gate still holds.
- **The model** (Tasks 3, 4). `skein-model::radio` holds §3.2's link budget as pure functions:
  - free space over the slant distance, plus one knife-edge (ITU-R P.526) at the largest ν;
  - ν on a nearest-sample profile with earth bulge.

  `bench-links` times the model, and §3.5's rule locks its step and refresh before anything is built
  on it.
- **The transport** (Tasks 5, 6).
  - Every message carries `(from, seq)`, and inboxes sort by `(sent_tick, from, seq)`.
  - Heartbeats carry `activity`, `held` and `heard_station`, and the station heartbeats at 1 Hz.
  - On the ideal channel this moves digests and bytes and no behavior, and the summaries prove it
    figure by figure.
- **The channel** (Tasks 7–9).
  - The scenario gains `channel`, `radio`, `mast` and `link_cuts`.
  - A link cache in `SimState` refreshes a twentieth of the pairs each tick (a 2 s refresh, Task 4's
    lever 1), keeps 13 / 11 dB
    hysteresis, applies cuts and labels components by BFS in ascending id.
  - `RadioChannel` delivers each message to its sender's component, down a best-SINR tree, with one
    packet-error draw per (message, receiver) on `Stream::Channel`; a loss is shared downstream.
- **The station** (Task 10). It marks a drone silent after 5 s without a heartbeat, and groups silent
  drones by the links the model predicts between their last reports.
- **Measurement and contract** (Tasks 11, 12).
  - The evaluator adds mesh contact, Age of Information and custody per 10 s.
  - The frame and WASM gain the contact, radio-link and mesh layers and the station's drone card.
    No `web/` file changes.
- **Evidence** (Tasks 13–15):
  - Valley Watch (radio) and Cut Off with paired arms;
  - the `check-contact` gate in CI;
  - the custody-over-time figure;
  - the WASM tick.

**Tech stack.** Rust 1.93 (edition 2024), `libm`, `serde`, `postcard`, `blake3`, wasm-bindgen 0.2.128
via wasm-pack, and Node 22 for the WASM scripts. **No new dependency.** The SVG is written by hand.

**Spec.**
- [M2 design](../specs/2026-09-28-m2-contested-design.md) ("§n"):
  - §1, §3 (all), §4.1, §7.2's terms, §9's M2a rows, §10, §11, §12;
  - §13's M2a rows, §14 (*Slice order, demo-first* and M2a);
  - §16 (D1, D2, D4, D5, D7, D10, D12, D16, D23), §17.
- [Main spec](../specs/2026-09-24-skein-design.md) ("main §n"): §4.2, §4.3, §5.1, §5.4, §6.5, §6.6,
  §8.1–§8.4.
- [M1.5 design](../specs/2026-09-29-m1-5-c2-frame-design.md) §6: the slots the UI part fills.
- `CLAUDE.md`, and the owner's decisions OD5, OD7, OD14, OD16–OD19 and OD17a.

**North-star check (OD6).**
- Moment 3, "Jammed and cut off, still working": links fail, the mesh splits, and the station knows
  which drones are silent.
- Moment 2, "Handoff before the ridge", is re-framed by OD17a as "hand off when you must". A
  custodian follows its vehicle over the ridge when it can, and hands off only when it cannot.
- The jammer is M2b's, and the heal is M2c's.
- In the browser, the only visible change is that silent drones stop moving after 5 s (Task 12),
  and custodians now move with their vehicles (Task 2).

## Global Constraints

- **Repository.**
  - The root is `C:\Users\kasel\source\repos\skein-m2a`, a worktree on branch `m2a-engine` from
    `main` at `68b7d7a`.
  - Use Git Bash, with LF line endings.
  - The M1.5 UI work runs in `C:\Users\kasel\source\repos\skein` (branch `m1-5-frame`). Never touch
    it.
- **Scope.** `crates/`, `scenarios/`, `tools/`, `.github/workflows/ci.yml`, `docs/` and `CLAUDE.md`.
  - **No file under `web/` changes.**
  - The new frame layers stay out of `frameStrides()` until the UI part, since the web worker refuses
    strides it does not know.
- **Determinism** (`skein-model`, `skein-autonomy`, `skein-engine`):
  - only `+ − × ÷ sqrt` on f64, with `log10` and `pow` from `libm`;
  - no `mul_add`, `powi`, float `%`, `HashMap`/`HashSet`, clock, threads, I/O or globals;
  - the stagger uses integer `is_multiple_of`, and graph searches visit nodes in ascending id;
  - the only new randomness is `Stream::Channel = 8`, keyed `(from, sent_tick, (seq << 32) |
    receiver)`, with 9 reserved for M2b; never renumber a stream;
  - `skein-autonomy` depends only on `skein-model`, and truth positions, links, components and cuts
    never enter a view.
- **The radio defaults** (§3.2–§3.3, D5, D7), overridable in a scenario's `radio`:
  - 2,400 MHz (λ = 0.1249 m), N = −102 dBm;
  - SINR_up = 3 + 10 = 13 dB, and down below 11 dB;
  - drone 27 dBm at 2 dBi; station 33 dBm at 6 dBi on a 2 m antenna;
  - L_max 120 / 124 / 130 dB (drone–drone, drone→station, station→drone), for free-space ranges of
    9.95 / 15.77 / 31.46 km;
  - packet error `p = 0.10 · max(0, 1 − (s − 13)/6)`, and weak below 19 dB;
  - k = 4/3, a = 6,371 km, a 10 m nearest-sample profile with endpoints excluded;
  - `refresh_s` 2 (a stagger of 20; Task 4 took lever 1, from the spec's 1 s), a cull at the stronger
    direction's L_max + 2 dB, `contact_s` 5, and a 90 m mast.
- **Reference values** (§3.2 tests):
  - FSPL(1 km, 2,400 MHz) = 100.04 dB;
  - J(0) = 6.03 dB;
  - a 30 m ridge at the midpoint of 5 km gives ν = 3.39 and J = 23.5 dB;
  - the bulge is 1.47 m at the midpoint of 10 km.
- **Budgets.**
  - §3.5: the knife-edge refresh costs ≤ 0.4 ms per tick in Node's WASM. The levers, in order, are a
    2 s refresh, a 20 m step and a 0 dB cull margin; after them, the owner is asked.
  - §12: the WASM tick on Valley Watch (radio) is ≤ 3 ms.
- **Digests and figures.**
  - Tasks 1, 2, 5, 6, 10 and 11 change the state's layout or its behavior, and each regenerates
    `docs/metrics/` and runs `tools/metrics/unchanged.mjs`. Every figure the task does not name must
    stay byte-equal, and new keys are allowed.
  - Tasks 3, 4, 7–9, 12 and 14 pass `summaries.sh --check` with nothing regenerated. Tasks 13 and 15
    add files and leave the committed ones byte-equal.
- **The ideal custody gate.**
  - Task 2 moves Valley Watch's 20-seed custody by design. Its output, committed unchanged as
    `docs/perf/m2a/custody-keep.json`, is the baseline from then on. Each later check regenerates
    the new side into `target/custody-after.json`.
  - Task 1 (before and after it) and Tasks 5, 6, 10 and 11, and the close-out (after them), compare
    `.mean` and every `.seeds[].custody_fraction` with `node tools/metrics/same-custody.mjs`.
  - The threshold stays 0.80.
- **Snapshots.**
  - Task 1 takes `SNAPSHOT_FORMAT` from 5 to 6 for the whole branch, and later layout changes extend
    its comment.
  - Task 1 also turns the format-refusal test's literal into the constant.
- **The merge with `m1-5-frame` (M1.5b also takes the format to 6, and `TRACK_STRIDE` to 14).**
  - The later-merged branch merges `main` in **one merge commit**, not a rebase.
  - That commit bumps `SNAPSHOT_FORMAT` to 7, and keeps M2a's constant-form refusal test in place of
    M1.5b's `"(expected 6)"`.
  - It regenerates `docs/metrics/` and runs `unchanged.mjs OLD NEW --may-change final_digest`.
    **OLD is the side carrying M2a's figures:**
    - if M2a merges second, OLD is its pre-merge `docs/metrics`;
    - if M1.5b merges second, OLD is `main`'s, and M1.5b's own "`git diff | grep -v final_digest`"
      check also diffs against `main`.
  - It re-runs parity and the web suite, since M2a changes the fleet layer's hold and adds the
    station's heartbeat.
  - The known conflicts:
    - `crates/skein-wasm/src/lib.rs`, where both branches insert after `fleet_picture`;
    - `crates/skein-autonomy/src/lib.rs` (`pub mod ledger` against `pub mod contact`);
    - `crates/skein-engine/src/{query,sim,frame}.rs` and `crates/skein-autonomy/src/station.rs`;
    - M1.5b's refusal test, `CLAUDE.md`, `docs/roadmap.md` and `docs/metrics/*.json`.
- **Parity** (never loosened). It runs after Tasks 2, 6, 11, 13 and 15, and in the close-out. From
  Task 13 it includes Valley Watch (radio) and Cut Off at full length, and Cut Off's resume at tick
  3,600 falls inside its cut.
- **Reviews.**
  - A fresh `autonomy-reviewer` reviews each engine or autonomy task on its commit range, as its last
    step says. Task 2's review is a **gate**: nothing after it starts until its findings are
    resolved.
  - After Task 9 the controller runs the cross-model review of the channel with `codex-reviewer`
    (§11, main §11; the owner's consent, OD16).
  - Findings are fixed in the task, or recorded in the release note with their disposition.
- **Code.**
  - Code blocks are compact, and `cargo fmt --all` lays them out.
  - Each task ends green on `cargo test --workspace`,
    `cargo clippy --workspace --all-targets -- -D warnings` and `python tools/check_boundary.py`.
    Where `clippy::needless_range_loop` fires on an index loop, restructure it, keeping index form
    only where borrowing needs it.
  - Name tests after `--`: `cargo test -p X -- a b`.
  - Edits name what they change. If a review has moved an anchor, apply the stated intent.
- **Commits.** Conventional, staged by file name, with no trailers. Nothing generated is edited by
  hand.
- **Coordinates.** ENU metres, headings clockwise from north. Node 0 is the station, and 1..=N the
  drones.
- **Numbers.** Every figure in the notes comes from a command in this plan or a committed file,
  copied exactly.
- **The laptop and phone rows:** the owner's decision (OD5), not measured.

## Review Focus

The seven failures most likely to hurt, and the tests that pin each:

1. **Keep-station regresses a gate, or silently retires the handoff mechanism.** Pinned by:
   - Task 2's gates: Ridge Handoff ≥ 95 % at 100 seeds, `check-custody` ≥ 0.80, and the tall ridge at
     1,000 seeds, before and after;
   - `a_custodian_keeps_station_with_a_vehicle_driving_away`;
   - the unchanged make-before-break tests in `crates/skein-autonomy/tests/custody.rs`;
   - the patrol scenarios' summaries, byte-equal.
2. **Native and WASM diverge, or a restore does not resume.** Pinned by:
   - Task 9's `a_radio_world_resumes_identically_from_a_snapshot_taken_during_a_cut`;
   - Task 10's `a_restored_station_regroups_its_silent_drones_as_the_direct_run_does`;
   - Task 13's parity, resuming inside Cut Off's cut.
3. **Delivery is wrong.** Pinned by Task 9's:
   - `delivery_is_exactly_the_senders_component_on_loss_free_links` (a proptest);
   - `a_loss_near_the_sender_is_shared_downstream` and its `_statistically` twin;
   - `each_node_takes_the_best_sinr_parent_in_the_layer_before_it`.
4. **The physics is wrong.** Pinned by Task 3's:
   - `the_reference_values_of_spec_3_2`;
   - `a_ridge_30_m_above_the_ray_at_the_midpoint_of_5_km_costs_23_5_db`;
   - `the_loss_is_exactly_reciprocal`;
   - `the_link_budget_table`.
5. **The ideal channel's behavior changes silently.** Pinned by `unchanged.mjs` after every
   layout-changing task, and by `same-custody.mjs` against Task 2's baseline after Tasks 5, 6, 10 and
   11 and in the close-out.
6. **Truth leaks into decisions.** Pinned by:
   - `check_boundary.py`;
   - Task 10's `silent_drones_group_by_their_last_reports`;
   - Task 9's `vehicle_truth_is_identical_on_the_ideal_and_radio_channels`, the common random
     numbers.
7. **The cache lags (by ≤ 2 s at Task 4's 2 s refresh) or flaps, or the tick budget is blown.** Pinned by:
   - Task 8's `due_picks_each_pair_once_per_stagger`,
     `each_pair_caches_its_own_loss_and_takes_the_new_one_at_its_due_tick`,
     `a_moved_node_keeps_its_links_until_its_pair_is_due`,
     `a_link_comes_up_at_13_db_and_goes_down_below_11` and
     `at_a_cull_margin_below_the_hysteresis_a_culled_pair_is_down`;
   - Task 4's lock rule, and Task 15's WASM tick ≤ 3 ms.

## How this plan resolves the spec's open points

- **R1. Custody first (OD17a).**
  - Keep-station and the churn metrics come before any figure M2 sets. `bench-links` is still the
    first radio task, before anything is built on the model.
  - The churn investigation is the evidence, committed as
    `docs/perf/m2a/custody-churn-investigation.md`.
  - Hysteresis, continuity and cooldown changes are rejected: each cut churn but weakened the
    tall-ridge early handoff (its §5).
- **R2. The churn metrics are keyed by operator track**, the track a custody event names (as the
  timeline does), never by the winner's own slot identity, which diverges across nodes.
  - `rapid` (within 60 s) is kept, beside flips, chains, sub-second and same-tick wins. `rapid` flags
    56 % of transfers at M1, too broad to read alone.
  - A same-tick double win still counts twice in `transfers`, as `custody_transfers` does, and is
    reported apart.
- **R3. Far Valleys, fleet groups and the D2 headline** go to the M2a UI part's engine front (OD18),
  and the jammer probe to M2b. This plan builds the mast and measures D2's coverage.
- **R4. The third lever** is `cull_margin_db` = 0. A culled pair is then **forced down**: with a margin
  below the hysteresis, free space alone could hold an up link in its band. Only long links in that
  band are lost.
- **R5. `heard_station`** is the newest `sent_tick` from node 0: the station's own clock.
- **R6. The station's heartbeat** goes out at ticks ≡ 0 mod 10, carrying its ground position, zero
  velocity, `Idle`, and no held slot or `heard_station`.
- **R7. `StationView` gains `radio` now**, and the antenna height later, with its first user, M2e's
  planner (CLAUDE.md admits no unused change). This departs from §10's M2a row, and the release note
  records it as a ruling.
- **R8. The display grouping is station state**, recomputed each step. Its prediction memo stays out
  of the snapshot (§11), and two memos always compare equal.
- **R9. Windows are whole ticks:** cuts are active over `[round(from_s·10), round(to_s·10))`, and the
  mast is up from `round(up_at_s·10)`.
- **R10. Cut Off in M2a is the break.**
  - 720 s, radio, and the mast up from 0 s.
  - Drones **36–50 are cut by id**: the only choice stable across seeds until fleet groups (D23),
    though they are spatially arbitrary.
  - The order at tick 3,300 pends until M2c.
  - Parity's resume at tick 3,600 falls inside the cut.
- **R11. Channel statistics live in `RadioChannel`, not `Metrics`**, so Tasks 7–9 leave the ideal
  digests alone.
- **R12. Unicast follows the delivery tree**, implemented and tested though nothing sends one yet.
- **R13. The contract carries what the UI's M2a slots need** (M1.5 design §4.5, §6):
  - the station's antenna height (the mast-up badge), as a fifth MESH column;
  - a silent drone's footprint at its reported position (D12), in `StationDroneInfo`.

  RADIO_LINK's bridge flag is carried to M2b and M2e.
- **R14. The radio channel takes at most 1,000 drones.**

## File structure

| File | Responsibility | Task |
|---|---|---|
| `crates/skein-engine/src/evaluator.rs` | Churn per operator track; mesh contact, Age of Information, custody per 10 s | 1, 11 |
| `crates/skein-autonomy/src/observe.rs`, `crates/skein-engine/src/handoff.rs` | Keep-station; the ridge test's re-framing | 2 |
| `crates/skein-model/src/radio.rs` (new), `lib.rs`, `terrain.rs` | `RadioParams`, the link budget, `nearest_height` | 3 |
| `crates/skein-engine/src/links.rs` (new) | `bench_round`; the link cache | 4, 8 |
| `crates/skein-cli/src/{lib,main}.rs`, `tests/cli.rs` | Churn in `check-custody`; `bench-links`, arms, `check-contact`, `custody-series` | 1, 4, 13–15 |
| `crates/skein-wasm/src/lib.rs` | `benchLinkRound`; `contact`, `radioLinks`, `mesh`, `stationDroneJson` | 4, 12 |
| `crates/skein-model/src/{msg,rng,view}.rs` | `Message.seq`; `Heartbeat`, `Held`; `Stream::Channel`; `StationView.radio` | 5, 6, 9, 10 |
| `crates/skein-engine/src/channel.rs` | Sorted delivery; `RadioChannel` | 5, 9 |
| `crates/skein-engine/src/sim.rs` | Churn feed; format; stamping; step 4; contact feed | 1, 5, 6, 9, 11 |
| `crates/skein-autonomy/src/{contact,station,patrol,lib}.rs` | Heartbeats; the station's heartbeat, contact and groups | 6, 10 |
| `crates/skein-engine/src/{scenario,testworld}.rs` | The radio sections; the radio test world | 7, 9 |
| `crates/skein-engine/src/{frame,query}.rs` | The contact, radio-link and mesh layers; `StationDroneInfo` | 12 |
| `scenarios/valley-watch-radio.json`, `cut-off.json`, `inputs/cut-off-parity.json` | The scenarios | 13 |
| `tools/metrics/{unchanged,same-custody}.mjs` (new), `summaries.sh`, `cases.txt`; `tools/parity/cases.txt`; `tools/perf/bench-links.mjs` (new) | Checks, cases and the figure | 1, 4, 13, 15 |
| `.github/workflows/ci.yml` | `check-contact` | 14 |
| `docs/perf/m2a/*`, `docs/specs/2026-09-24-skein-design.md` (§6.5, §6.6) | Measurements; keep-station in the main spec | 1, 2, 4, 14, 15 |
| `docs/releases/m2a-radio-engine.md`, `docs/study/m2a-radio.md`, `docs/study/m1-custody.md`, `docs/roadmap.md`, `CLAUDE.md` | Close-out | 16 |

---

### Task 1: Custody churn, counted per operator track

**Files:**
- Create: `tools/metrics/unchanged.mjs` and `tools/metrics/same-custody.mjs`;
  `docs/perf/m2a/custody-churn-investigation.md` and `docs/perf/m2a/churn-m1.json`.
- Modify: `crates/skein-engine/src/{evaluator,sim}.rs`, `crates/skein-cli/src/lib.rs`,
  `crates/skein-cli/tests/cli.rs`, and `docs/metrics/*.json` (regenerated).

**Interfaces.**
- Produces:
  - `evaluator::{Churn, ChurnSummary, FLIP_TICKS, RAPID_TICKS, SUB_SECOND_TICKS}`,
    `Evaluator::transfer` and `Evaluation.churn`;
  - `SeedCustody.churn`;
  - `SNAPSHOT_FORMAT = 6`;
  - `unchanged.mjs OLD NEW [--may-change a,b]` and `same-custody.mjs A B`.

- [ ] **Step 1: Commit the evidence, and record the baseline**

Copy the churn investigation the controller supplies
(`…\scratchpad\churn\custody-churn-report.md`) verbatim to
`docs/perf/m2a/custody-churn-investigation.md`. Then:
```bash
cargo build --release -p skein-cli
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-m1.json
```

- [ ] **Step 2: Write the failing tests**

In `evaluator.rs`'s tests:
```rust
    #[test]
    fn churn_counts_flips_chains_and_fast_transfers_per_track() {
        let (t1, t2) = (TrackId { origin: 1, seq: 0 }, TrackId { origin: 2, seq: 0 });
        let mut c = Churn::default();
        for (tick, track, from, to) in [(100, t1, 3, 4), (200, t1, 4, 3), (250, t1, 3, 4), (255, t1, 4, 5), (255, t1, 4, 6), (1000, t2, 7, 8), (1700, t1, 6, 4)] {
            c.transfer(tick, track, from, to);
        }
        let s = c.summary(6000, DT);
        assert_eq!((s.transfers, s.rapid, s.sub_second, s.same_tick, s.flips, s.chains), (7, 4, 1, 1, 2, 1));
        assert_eq!(s.per_held_vehicle_minute, Some(0.7));
    }
```
In `sim.rs`'s tests:
```rust
    #[test]
    fn churn_is_counted_from_the_timelines_custody_events() {
        let mut s = custody_sim(1);
        let mut events = 0;
        for _ in 0..3000 {
            s.step();
            events += s.drain_events().iter().filter(|e| matches!(e.kind, EventKind::Custody { from: Some(_), .. })).count() as u64;
        }
        let c = s.evaluation().churn;
        assert_eq!(c.transfers, events);
        assert_eq!(c.transfers, s.metrics().custody_transfers);
        assert!(c.rapid <= c.transfers && c.chains <= c.flips && c.flips <= c.transfers);
    }
```
At the end of `a_snapshot_of_an_earlier_format_is_refused_by_its_format`, stop naming the current
format:
```rust
        assert!(err.contains(&format!("snapshot format 4 is not supported (expected {SNAPSHOT_FORMAT})")), "{err}");
```
In `crates/skein-cli/tests/cli.rs`:
```rust
#[test]
fn check_custody_reports_churn_per_seed() {
    let mut b = crossing_bundle();
    b.scenario.duration_s = 120.0;
    let c = check_custody(&Arc::new(b), 2, 0.0);
    assert!(c.seeds.iter().all(|s| s.churn.rapid <= s.churn.transfers && s.churn.flips <= s.churn.transfers));
    assert!(serde_json::to_value(&c).unwrap()["seeds"][0]["churn"]["chains"].is_u64());
}
```
Run: `cargo test -p skein-engine -- churn_ a_snapshot_of_an_earlier`. Expected: compile errors.

- [ ] **Step 3: Implement**

In `evaluator.rs` (import `skein_model::msg::NodeId`):
```rust
/// Churn windows (the churn investigation, `docs/perf/m2a/custody-churn-investigation.md`). A flip
/// reverses its track's previous transfer within 30 s; a rapid transfer follows it within 60 s; a
/// sub-second one within 1 s.
pub const FLIP_TICKS: u64 = 300;
pub const RAPID_TICKS: u64 = 600;
pub const SUB_SECOND_TICKS: u64 = 10;

/// Custody transfers, counted per operator track: the track a win's custody link names, as the
/// timeline's custody events name it. Never by the winner's own slot identity, which diverges across
/// nodes.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Churn {
    /// Per track: its last transfer's tick, from and to, and how many alternating transfers end there.
    last: BTreeMap<TrackId, (u64, NodeId, NodeId, u32)>,
    transfers: u64, rapid: u64, sub_second: u64, same_tick: u64, flips: u64, chains: u64,
}

impl Churn {
    /// Account one transfer of `track` from `from` to `to` at `tick`.
    pub fn transfer(&mut self, tick: u64, track: TrackId, from: NodeId, to: NodeId) {
        self.transfers += 1;
        let mut run = 1;
        if let Some(&(at, a, b, prev)) = self.last.get(&track) {
            let gap = tick - at;
            self.same_tick += u64::from(gap == 0);
            self.sub_second += u64::from(gap > 0 && gap < SUB_SECOND_TICKS);
            self.rapid += u64::from(gap < RAPID_TICKS);
            if gap <= FLIP_TICKS && a == to && b == from {
                (self.flips, run) = (self.flips + 1, prev + 1);
                self.chains += u64::from(run == 3);
            }
        }
        self.last.insert(track, (tick, from, to, run));
    }

    /// The counts, with transfers per held vehicle-minute over `held_ticks` vehicle-ticks.
    pub fn summary(&self, held_ticks: u64, dt: f64) -> ChurnSummary {
        let minutes = held_ticks as f64 * dt / 60.0;
        ChurnSummary {
            transfers: self.transfers, per_held_vehicle_minute: (minutes > 0.0).then(|| self.transfers as f64 / minutes),
            rapid: self.rapid, sub_second: self.sub_second, same_tick: self.same_tick, flips: self.flips, chains: self.chains,
        }
    }
}

/// Custody churn as `skein run` reports it. It counts:
/// - flips, a → b → a within 30 s;
/// - chains of three or more alternating transfers;
/// - transfers within 1 s (a cascade), and in the same tick (a double win, counted twice in
///   `transfers`);
/// - `rapid`, within 60 s.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ChurnSummary { pub transfers: u64, pub per_held_vehicle_minute: Option<f64>, pub rapid: u64, pub sub_second: u64, pub same_tick: u64, pub flips: u64, pub chains: u64 }
```
`Evaluator` gains `churn: Churn` and:
```rust
    /// Account a custody transfer the timeline shows (`EventKind::Custody` with a displaced holder).
    pub fn transfer(&mut self, tick: u64, track: TrackId, from: NodeId, to: NodeId) { self.churn.transfer(tick, track, from, to); }
```
`Evaluation` gains `pub churn: ChurnSummary` before `vehicles`, which `summary` fills with
`self.churn.summary(self.vehicles.iter().map(|v| v.held_ticks).sum(), dt)`.

In `sim.rs`, `display_events` feeds the evaluator before it logs. Its doc gains "Custody transfers also
feed the evaluator's churn count, which nothing reads back". After `out` is built:
```rust
        for e in &out {
            if let EventKind::Custody { drone, track, from: Some(from) } = e.kind {
                self.state.evaluator.transfer(t, track, from, drone);
            }
        }
        self.events.extend(out);
```
`SNAPSHOT_FORMAT` becomes `6`. Its comment list ends "`…; 6: M2a's churn count, keep-station,
message sequence numbers, heartbeats, the link cache, station contact and evaluator series`".

In `skein-cli`, `SeedCustody` gains `pub churn: ChurnSummary`, taken from `sim.evaluation().churn`.

Create `tools/metrics/unchanged.mjs`:
```js
#!/usr/bin/env node
// Checks regenerated metrics summaries against the committed ones. Every value in an OLD summary must
// be equal in the NEW one, unless its dotted path starts with a --may-change prefix; new keys are
// allowed. Only the files in OLD_DIR are compared. It proves a change moved only the figures it names.
// Usage: node tools/metrics/unchanged.mjs OLD_DIR NEW_DIR [--may-change a,b.c,…]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const [oldDir, newDir, flag, list = ''] = process.argv.slice(2);
if (!oldDir || !newDir || (flag !== undefined && flag !== '--may-change')) throw new Error('usage: unchanged.mjs OLD_DIR NEW_DIR [--may-change a,b.c,…]');
const prefixes = list.split(',').filter(Boolean);
const mayChange = (p) => prefixes.some((q) => p === q || p.startsWith(`${q}.`) || p.startsWith(`${q}[`));
const diffs = [];
function walk(a, b, path, file) {
  if (mayChange(path)) return;
  if (a !== null && typeof a === 'object') {
    if (b === null || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return diffs.push(`${file}: ${path}: shape changed`);
    if (Array.isArray(a) && a.length !== b.length) return diffs.push(`${file}: ${path}: length ${a.length} → ${b.length}`);
    for (const k of Object.keys(a)) walk(a[k], b[k], Array.isArray(a) ? `${path}[${k}]` : path ? `${path}.${k}` : k, file);
  } else if (a !== b) diffs.push(`${file}: ${path}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
}
const files = readdirSync(oldDir).filter((f) => f.endsWith('.json'));
for (const f of files) walk(JSON.parse(readFileSync(join(oldDir, f), 'utf8')), JSON.parse(readFileSync(join(newDir, f), 'utf8')), '', f);
if (diffs.length) {
  console.error(`${diffs.length} figure(s) changed that the change does not name:\n${diffs.slice(0, 40).join('\n')}`);
  process.exit(1);
}
console.log(`unchanged: ${files.length} summaries, every figure but ${prefixes.join(', ') || 'none'}`);
```
Create `tools/metrics/same-custody.mjs`:
```js
#!/usr/bin/env node
// Compares two `skein check-custody` outputs on what the ideal gate measures: the mean and every seed's
// custody fraction, bit for bit. Other fields (churn, transfers) may differ.
// Usage: node tools/metrics/same-custody.mjs A.json B.json
import { readFileSync } from 'node:fs';
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
const key = (c) => JSON.stringify([c.mean, c.seeds.map((s) => [s.seed, s.custody_fraction])]);
if (key(a) !== key(b)) { console.error(`the ideal gate moved: ${a.mean} → ${b.mean}`); process.exit(1); }
console.log(`ideal gate unchanged: ${b.mean}`);
```

- [ ] **Step 4: Test, regenerate, and prove only the digest moved**

```bash
cargo test --workspace
bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change final_digest
cargo build --release -p skein-cli
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > docs/perf/m2a/churn-m1.json
node tools/metrics/same-custody.mjs target/custody-m1.json docs/perf/m2a/churn-m1.json
```
`docs/perf/m2a/churn-m1.json` is the M1 behavior's churn over 20 seeds. Task 2 compares against it.
Task 1b re-measured it at 62d1693 with churn following the picture's renames (4125161), as
`docs/perf/m2a/churn-m1.md` records; transfers are unchanged at 3,921, flips are 268 and chains 44.

- [ ] **Step 5: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-engine/src/evaluator.rs crates/skein-engine/src/sim.rs crates/skein-cli/src/lib.rs crates/skein-cli/tests/cli.rs \
  tools/metrics/unchanged.mjs tools/metrics/same-custody.mjs docs/perf/m2a/custody-churn-investigation.md docs/perf/m2a/churn-m1.json docs/metrics/*.json
git commit -m "feat(engine): custody churn per operator track: flips, chains, sub-second and same-tick wins (the churn investigation)"
```

- [ ] **Step 6: Review.** A fresh `autonomy-reviewer`. It checks:
  - that the key is the operator track the event names;
  - that nothing reads the count back;
  - that the windows match the investigation's definitions.

---

### Task 2: Custodians keep station with their vehicle (OD17a)

**Files** (as built. CD-M2a-1 dropped `ObsPoint.pace` and speed matching, so `custody.rs` and the
snapshot format are unchanged):
- Modify:
  - `crates/skein-autonomy/src/observe.rs`;
  - `crates/skein-engine/src/handoff.rs`, and every test that Step 4 re-points (`sim.rs`,
    `crates/skein-cli/tests/cli.rs`);
  - `docs/specs/2026-09-24-skein-design.md` (§6.5, §6.6);
  - `docs/metrics/*.json`, regenerated.
- Create: `docs/perf/m2a/keep-station.json` and `docs/perf/m2a/custody-keep.json`.

**Interfaces.**
- Consumes: Task 1's churn metrics and tools.
- Produces: the keep-station candidate in `Planner::best_point`, and the ideal gate's baseline,
  `docs/perf/m2a/custody-keep.json`.

- [ ] **Step 1: Record what the gates read before**

```bash
cargo build --release -p skein-cli && rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before
S=./target/release/skein
$S handoff --scenario scenarios/ridge-handoff.json --seeds 100 > target/ridge100-before.json
$S handoff --scenario scenarios/ridge-handoff.json --seeds 1000 --min 0 > target/ridge1000-before.json
$S handoff --ridge-height 350 --seeds 100 --min 0 > target/tall100-before.json
$S handoff --ridge-height 350 --seeds 1000 --min 0 > target/tall1000-before.json
```
The churn and custody before are `docs/perf/m2a/churn-m1.json`, from Task 1.

- [ ] **Step 2: Write the failing test** (`observe.rs` tests)

```rust
    #[test]
    fn a_custodian_keeps_station_with_a_vehicle_driving_away() {
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        let t = Terrain::from_heights("flat", 301, 301, 10.0, vec![500.0; 301 * 301]).unwrap();
        // The vehicle drives north at 10 m/s from 800 m north of the drone, sampled every 2 s for 20 s.
        // The drone flies 280 m above the ground, none of the observation altitudes.
        let path = line(Vec2::new(1500.0, 1300.0), Vec2::new(0.0, 20.0), 11);
        let (point, _, travel) = planner(&d, &c, &t).best_point(Vec3::new(1500.0, 500.0, 780.0), &path, 0.0).unwrap();
        assert_eq!((point.at, point.agl, travel), (Vec2::new(1500.0, 600.0), 280.0, 1.0));
    }
```
From the keep point, the path is 700–900 m away; from the stay point it is 800–1,000 m. `pd` falls
with range, so keeping station scores strictly higher, at the same travel, 1.0. The nearest ring
point, 700 m south of the mid-horizon position, lies 200 m off at travel 0.71 and scores less.

Run: `cargo test -p skein-autonomy -- a_custodian_keeps_station`. Expected: it fails, finding the
stay point `(1500, 500)` where the keep point `(1500, 600)` is asserted.

- [ ] **Step 3: Implement** (the investigation's measured candidate, §5, exactly: CD-M2a-1)

In `best_point`, replace the candidate list's start with:
```rust
        let mid = path[path.len() / 2];
        let rings = self.ring_points(mid);
        let mut candidates: Vec<(f64, ObsPoint)> = Vec::with_capacity(2 + rings.len());
        let stay = self.stay(here);
        candidates.push((1.0, stay));
        // Keep station (OD17a): the drone's offset from the forecast's start point (the track
        // snapped to its road), carried to the forecast's mid-horizon point, at the stay point's
        // height and no travel cost.
        let keep = ObsPoint {
            at: self.terrain.clamp(here.horiz() + (mid - path[0])),
            agl: stay.agl,
        };
        candidates.push((1.0, keep));
```
Every bidder gets the candidate, as in the measured scratch. A challenger's keep bid means it would
follow the vehicle from where it is. `custody.rs` is unchanged: the custody and handover command
flies at `max_speed`, as measured. On a stationary path the keep point is the stay point, and the
stay point wins the tie. Speed matching may come later as a separately measured refinement.

- [ ] **Step 4: Run the suite, and re-point what the re-framing retires**

Run `cargo test --workspace`. Then:
- **The make-before-break mechanism tests** (`crates/skein-autonomy/tests/custody.rs`, the `Duty::Handover`
  and `HandoverTimedOut` cases) must pass unchanged. If one fails, **stop and report**.
- **`handoff.rs::custody_crosses_the_ridge_in_sight`** keeps `successes == 10`, zero infeasible and
  missed ticks, and `handoffs_in_time == handoffs`. Its `handoffs >= 3` becomes a printed report,
  with the comment: "OD17a re-frames handoff as 'hand off when you must': a custodian that can
  follow its vehicle over the ridge does. Main §8.1 never gated the count."
- **Tests that need a handoff or a transfer to happen**:
  - `frame.rs::custody_links_join_custodians_to_operator_tracks` (`handovers > 0`, Crossing seed 3);
  - `sim.rs::display_events_follow_the_operator_picture_and_custody` and
    `display_events_regenerate_identically_after_a_restore`;
  - `custody_transfers_are_counted_when_a_slot_changes_hands` (Crossing seed 1).

  If one now fails, move it to the first Crossing seed in 1..=20 that still shows the property, and
  say so in a comment. If none does, run it on `committed("valley-watch")` for as many ticks as it
  needs. Never drop the assertion.
- **§6.6's handover, end to end.** No Ridge Handoff seed in 1–1,000 passes custody on after this
  task; the two its summary counts are duplicate custody. So
  `sim.rs::a_custodian_about_to_lose_sight_hands_over_before_it_does` (Crossing seed 6) exercises
  it: an outbid custodian whose own forecast predicts losing sight hands over, make-before-break
  (fix round 1).
- **`observe.rs` planner tests.** If one fails only because the keep point now wins on a moving path,
  assert the keep point, saying why. On a stationary path, keep and stay coincide.

- [ ] **Step 5: The gates, measured after**

```bash
cargo build --release -p skein-cli
$S handoff --scenario scenarios/ridge-handoff.json --seeds 100 > target/ridge100-after.json      # the CI gate: ≥ 0.95
$S handoff --scenario scenarios/ridge-handoff.json --seeds 1000 --min 0 > target/ridge1000-after.json
$S handoff --ridge-height 350 --seeds 100 --min 0 > target/tall100-after.json
$S handoff --ridge-height 350 --seeds 1000 --min 0 > target/tall1000-after.json
$S check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-before.json
node -e '
const fs=require("fs"); const r=(f)=>JSON.parse(fs.readFileSync(f,"utf8"));
const churn=(c)=>({ mean: c.mean, ...["transfers","rapid","sub_second","same_tick","flips","chains"].reduce((o,k)=>({ ...o, [k]: c.seeds.reduce((s,x)=>s+x.churn[k],0) }),{}) });
const ridge=(k)=>({ ridge_100: r(`target/ridge100-${k}.json`), ridge_1000: r(`target/ridge1000-${k}.json`), tall_100: r(`target/tall100-${k}.json`), tall_1000: r(`target/tall1000-${k}.json`) });
fs.writeFileSync("docs/perf/m2a/keep-station.json", JSON.stringify({
  before: { valley_watch_20_seeds: churn(r("docs/perf/m2a/churn-m1.json")), ...ridge("before") },
  after: { valley_watch_20_seeds: churn(r("target/custody-before.json")), ...ridge("after") } }, null, 2)+"\n")'
```
**Stop and report**, committing nothing, if any of these holds:
- Ridge Handoff at 100 seeds falls below 0.95 (the command fails);
- `check-custody` falls below 0.80;
- the tall ridge at 1,000 seeds has fewer successes after than before;
- transfers fall by less than 50 %.

The scratch measured −70 % without speed matching, and this task builds the same candidate
(CD-M2a-1), so its numbers match the scratch's.

Commit `target/custody-before.json` unchanged as `docs/perf/m2a/custody-keep.json`: the ideal gate's
baseline for the rest of the plan. `node tools/metrics/same-custody.mjs
docs/perf/m2a/custody-keep.json target/custody-before.json` reads it.

- [ ] **Step 6: Regenerate, and state what moves**

```bash
bash tools/metrics/summaries.sh
mkdir -p target/patrol-before && cp target/metrics-before/{test-ridges,straight-road,valley-watch-m0}.json target/patrol-before/
node tools/metrics/unchanged.mjs target/patrol-before docs/metrics
mkdir -p target/custody-worlds && cp target/metrics-before/{valley-watch,crossing,ridge-handoff}.json target/custody-worlds/
node tools/metrics/unchanged.mjs target/custody-worlds docs/metrics --may-change final_digest,metrics,load,evaluation
bash tools/parity/parity.sh
```
- **The patrol scenarios** (Test Ridges, Straight Road, Valley Watch M0) stay **byte-equal, digest
  included**. Their brains never plan observation points, and their state holds no `ObsPoint`.
- **The custody scenarios** (Valley Watch, Crossing, Ridge Handoff) move their digest, custody and
  churn, message counts and bytes (custodians report from new places), and every evaluation
  figure. The cause is one: custodians now move with their vehicles.
- The commit body lists each custody world's custody fraction and transfers, before and after.

- [ ] **Step 7: The main spec, and commit**

In `docs/specs/2026-09-24-skein-design.md`:
- §6.5's **Positioning** bullet gains "The candidates also include keeping station: the drone's
  offset from the predicted path's start point (the track snapped to its road, §6.6), carried to
  the path's mid-horizon point, at no travel cost, so a custodian moves with its vehicle (OD17a)."
- §6.6 gains the sentence "A custodian that can follow its vehicle over the ridge, holding its
  offset from the predicted path's start point (§6.5), keeps it: handoff happens when it must
  (OD17a; Ridge Handoff still gates custody in view)."

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-autonomy/src/observe.rs crates/skein-engine/src/handoff.rs crates/skein-engine/src/sim.rs crates/skein-cli/tests/cli.rs \
  docs/specs/2026-09-24-skein-design.md docs/perf/m2a/keep-station.json docs/metrics/*.json
git commit -m "feat(autonomy): custodians keep station with their vehicle (OD17a)"
```
Fix round 1 adds `docs/perf/m2a/custody-keep.json` and the end-to-end handover test.

- [ ] **Step 8: The gate review.** A fresh `autonomy-reviewer`, given
  `docs/perf/m2a/keep-station.json` and the investigation. It checks:
  - the candidate against the investigation, and its `max_speed` command (CD-M2a-1);
  - that no re-pointed test lost its assertion;
  - that the mechanism tests are untouched;
  - the gates.

  **Nothing after this task starts until its findings are resolved.**

---

### Task 3: The candidate link budgets (`skein-model::radio`)

**Files:** Create `crates/skein-model/src/radio.rs`. Modify `crates/skein-model/src/lib.rs` and
`terrain.rs`.

**Interfaces.** Produces:
- `radio::{RadioParams, Profile, fspl_db, knife_edge_db, earth_bulge_m, fresnel_nu, path_loss_db,
  link_loss_db, drones_linked, K_FACTOR, EARTH_RADIUS_M, NU_MIN}`;
- `RadioParams::{validate, is_default, lambda_m, sinr_up_db, sinr_down_db, weak_below_db, eirp_dbm,
  gain_dbi, sinr_db, l_max_db, drone_budget_db, packet_error}`;
- `Terrain::nearest_height`.

- [ ] **Step 1: Write the failing tests**

In `lib.rs`, add `pub mod radio;` now, so the tests below compile and fail rather than being
skipped. Append to `terrain.rs`'s tests:
```rust
    #[test]
    fn nearest_height_takes_the_closest_sample_and_clamps() {
        let t = Terrain::from_heights("3x3", 3, 3, 10.0, vec![0.0, 1.0, 2.0, 10.0, 11.0, 12.0, 20.0, 21.0, 22.0]).unwrap();
        assert_eq!(t.nearest_height(Vec2::new(14.0, 6.0)), 11.0);
        assert_eq!(t.nearest_height(Vec2::new(15.0, 25.0)), 22.0, "a half rounds up, as f64::round does here");
        assert_eq!(t.nearest_height(Vec2::new(-5.0, -5.0)), 0.0);
    }
```
Create `radio.rs` holding only its tests:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    const MHZ: f64 = 2400.0;

    fn flat(side_m: f64) -> Terrain { Terrain::from_heights("flat", 2, 2, side_m, vec![0.0; 4]).unwrap() }

    #[test]
    fn the_defaults_are_the_specs_and_bench_links_lock() {
        let r = RadioParams::default();
        assert_eq!((r.freq_mhz, r.noise_floor_dbm, r.snr_min_db, r.fade_margin_db, r.hysteresis_db), (2400.0, -102.0, 3.0, 10.0, 2.0));
        assert_eq!((r.drone_tx_dbm, r.drone_gain_dbi, r.station_tx_dbm, r.station_gain_dbi), (27.0, 2.0, 33.0, 6.0));
        assert_eq!((r.station_antenna_m, r.p_edge, r.ramp_db, r.contact_s), (2.0, 0.10, 6.0, 5.0));
        // bench-links' levers (§3.5), as Task 4 locked them.
        assert_eq!((r.profile_step_m, r.refresh_s, r.cull_margin_db), (10.0, 1.0, 2.0));
    }

    #[test]
    fn the_reference_values_of_spec_3_2() {
        assert!((fspl_db(1000.0, MHZ) - 100.04).abs() < 0.005);
        assert!((knife_edge_db(0.0) - 6.03).abs() < 0.005);
        let nu = fresnel_nu(30.0, 2500.0, 2500.0, RadioParams::default().lambda_m());
        assert!((nu - 3.39).abs() < 0.01, "ν = {nu}");
        assert!((knife_edge_db(nu) - 23.5).abs() < 0.05, "J = {}", knife_edge_db(nu));
        assert!((earth_bulge_m(5000.0, 5000.0) - 1.47).abs() < 0.005);
    }

    #[test]
    fn the_knife_edge_starts_at_minus_0_78_and_grows_with_nu() {
        assert_eq!(knife_edge_db(-0.79), 0.0);
        assert!(knife_edge_db(-0.77) > 0.0 && knife_edge_db(-0.77) < 0.1);
        let j: Vec<f64> = (-7..=40).map(|i| knife_edge_db(f64::from(i) / 10.0)).collect();
        assert!(j.windows(2).all(|w| w[0] <= w[1]));
    }

    #[test]
    fn the_link_budget_table() {
        let r = RadioParams::default();
        assert_eq!((r.sinr_up_db(), r.sinr_down_db(), r.weak_below_db()), (13.0, 11.0, 19.0));
        assert_eq!((r.l_max_db(1, 2), r.l_max_db(1, 0), r.l_max_db(0, 1), r.drone_budget_db()), (120.0, 124.0, 130.0, 120.0));
        let range_km = |l: f64| libm::pow(10.0, (l - fspl_db(1000.0, MHZ)) / 20.0);
        for (l, km) in [(120.0, 9.95), (124.0, 15.77), (130.0, 31.46)] {
            assert!((range_km(l) - km).abs() < 0.01, "{l} dB: {} km", range_km(l));
        }
    }

    #[test]
    fn packet_error_ramps_from_p_edge_at_13_db_to_zero_at_19() {
        let r = RadioParams::default();
        assert!((r.packet_error(13.0) - 0.10).abs() < 1e-12 && (r.packet_error(16.0) - 0.05).abs() < 1e-12);
        assert_eq!((r.packet_error(19.0), r.packet_error(40.0)), (0.0, 0.0));
        assert!((r.packet_error(11.0) - 0.10 * (1.0 + 2.0 / 6.0)).abs() < 1e-12);
    }

    #[test]
    fn over_flat_ground_with_clearance_the_loss_is_free_space() {
        let (t, r) = (flat(20_000.0), RadioParams::default());
        let (a, b) = (Vec3::new(1000.0, 1000.0, 300.0), Vec3::new(9000.0, 7000.0, 250.0));
        assert_eq!(link_loss_db(&t, a, b, &r), fspl_db((b - a).norm(), MHZ));
    }

    #[test]
    fn a_ridge_30_m_above_the_ray_at_the_midpoint_of_5_km_costs_23_5_db() {
        // A 10 m grid, flat but for the midpoint column, which with the bulge stands 30 m above a level ray at 100 m.
        let cols = 501;
        let mut h = vec![0.0; cols * 3];
        for row in 0..3 { h[row * cols + 250] = 130.0 - earth_bulge_m(2500.0, 2500.0); }
        let t = Terrain::from_heights("ridge", cols as u32, 3, 10.0, h).unwrap();
        let r = RadioParams::default();
        let (a, b) = (Vec3::new(0.0, 10.0, 100.0), Vec3::new(5000.0, 10.0, 100.0));
        let j = link_loss_db(&t, a, b, &r) - fspl_db(5000.0, MHZ);
        assert!((j - 23.5).abs() < 0.05, "J = {j}");
        assert!(link_loss_db(&t, a, b, &r) > r.drone_budget_db(), "it breaks a drone link");
    }

    #[test]
    fn the_loss_is_exactly_reciprocal() {
        let side = 200usize;
        let h = (0..side * side).map(|k| { let (c, r) = ((k % side) as f64, (k / side) as f64); 500.0 + 120.0 * libm::sin(c / 9.0) * libm::cos(r / 13.0) }).collect();
        let t = Terrain::from_heights("hills", side as u32, side as u32, 20.0, h).unwrap();
        let r = RadioParams::default();
        let p = |s: u32| Vec3::new(f64::from((s * 7919) % 3980), f64::from((s * 104_729) % 3980), 450.0 + f64::from(s % 300));
        for k in 0..200u32 {
            let (a, b) = (p(2 * k), p(2 * k + 1));
            assert_eq!(link_loss_db(&t, a, b, &r).to_bits(), link_loss_db(&t, b, a, &r).to_bits(), "{a:?} {b:?}");
        }
    }

    #[test]
    fn params_are_validated_by_name() {
        let bad = |edit: fn(&mut RadioParams)| { let mut r = RadioParams::default(); edit(&mut r); r.validate().unwrap_err() };
        assert!(bad(|r| r.p_edge = 1.5).contains("radio.p_edge"));
        assert!(bad(|r| r.ramp_db = 0.0).contains("radio.ramp_db"));
        assert!(bad(|r| r.profile_step_m = 0.0).contains("radio.profile_step_m"));
        assert!(bad(|r| r.freq_mhz = f64::NAN).contains("radio.freq_mhz"));
        assert!(bad(|r| r.hysteresis_db = -1.0).contains("radio.hysteresis_db"));
        assert!(RadioParams::default().validate().is_ok() && RadioParams::default().is_default());
    }
}
```
Run: `cargo test -p skein-model -- radio nearest_height`. Expected: compile errors.

*Superseded by Task 3's review (m3; `741ea4f`, 2026-09-30). `validate` requires `profile_step_m` to be
at least 1 m (`MIN_PROFILE_STEP_M`), since a step near 0 hangs the profile. The committed
`params_are_validated_by_name` refuses 0.999 and 1e-9 and accepts 1.0; the `0.0` case above is the
plan's original bound, "positive".*

- [ ] **Step 2: Implement**

In `terrain.rs`, after `height_at`:
```rust
    /// The height of the grid sample nearest `p`, clamped to the tile: the radio profile's terrain
    /// (M2 spec §3.2). On the clamped, non-negative domain, `(x + 0.5) as u32` is `x.round()` with no
    /// software call, which matters in the hottest loop the model has.
    pub fn nearest_height(&self, p: Vec2) -> f64 {
        let c = ((p.e / self.cell).clamp(0.0, f64::from(self.cols - 1)) + 0.5) as u32;
        let r = ((p.n / self.cell).clamp(0.0, f64::from(self.rows - 1)) + 0.5) as u32;
        self.sample(c, r)
    }
```
Above the tests in `radio.rs`:
```rust
//! The radio link budget (M2 spec §3.2): free space over the slant distance (ITU-R P.525), plus one
//! dominant knife-edge (ITU-R P.526) with earth bulge, on the public terrain.
//! - These are pure functions of positions and parameters.
//! - The engine's `RadioChannel` passes true positions.
//! - The station's grouping of silent drones passes their last reported ones (§3.6).
//!
//! Units: dBm, dB and metres.

use crate::geom::Vec3;
use crate::msg::{GROUND_STATION, NodeId};
use crate::terrain::Terrain;
use core::cmp::Ordering;
use serde::{Deserialize, Serialize};

/// The effective earth-radius factor, and the earth's radius, m.
pub const K_FACTOR: f64 = 4.0 / 3.0;
pub const EARTH_RADIUS_M: f64 = 6_371_000.0;
/// ν at and below which a knife-edge adds no loss (ITU-R P.526).
pub const NU_MIN: f64 = -0.78;
/// The speed of light, m/µs, so λ = C / f_MHz in metres.
const C_M_PER_US: f64 = 299.792_458;

/// Every node's radio (§3.3): representative figures, not a vendor's. A scenario's `radio` section
/// overrides any field.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct RadioParams {
    /// MHz: 2.4 GHz ISM (Silvus, Doodle Labs, Persistent Systems).
    pub freq_mhz: f64,
    /// N, dBm: kTB at 5 MHz plus a 5 dB noise figure.
    pub noise_floor_dbm: f64,
    /// The lowest rate's SNR (sensitivity −99 dBm) and the fade margin, dB: a link comes up at their sum.
    pub snr_min_db: f64,
    pub fade_margin_db: f64,
    /// An up link goes down below SINR_up minus this, dB (RFC 3626 §14; D7).
    pub hysteresis_db: f64,
    /// Transmit power and gain: a drone's (0.5 W), then the station's (2 W).
    pub drone_tx_dbm: f64,
    pub drone_gain_dbi: f64,
    pub station_tx_dbm: f64,
    pub station_gain_dbi: f64,
    /// The station's antenna height above the ground without the mast, m.
    pub station_antenna_m: f64,
    /// An up hop's packet error at SINR_up, and the ramp over which it falls to zero, dB (D5).
    pub p_edge: f64,
    pub ramp_db: f64,
    /// `bench-links`' levers (§3.5): the profile step, m; the refresh period, s; the range cull's
    /// margin over L_max, dB (2, the down threshold's loss).
    pub profile_step_m: f64,
    pub refresh_s: f64,
    pub cull_margin_db: f64,
    /// A drone is heard while the station has a heartbeat from it within this time, s (§7.2, D5).
    pub contact_s: f64,
}

impl Default for RadioParams {
    fn default() -> Self {
        Self {
            freq_mhz: 2400.0, noise_floor_dbm: -102.0, snr_min_db: 3.0, fade_margin_db: 10.0, hysteresis_db: 2.0,
            drone_tx_dbm: 27.0, drone_gain_dbi: 2.0, station_tx_dbm: 33.0, station_gain_dbi: 6.0, station_antenna_m: 2.0,
            p_edge: 0.10, ramp_db: 6.0, profile_step_m: 10.0, refresh_s: 1.0, cull_margin_db: 2.0, contact_s: 5.0,
        }
    }
}

impl RadioParams {
    pub fn validate(&self) -> Result<(), String> {
        let positive = [("freq_mhz", self.freq_mhz), ("ramp_db", self.ramp_db), ("profile_step_m", self.profile_step_m),
            ("refresh_s", self.refresh_s), ("station_antenna_m", self.station_antenna_m), ("contact_s", self.contact_s)];
        if let Some((name, v)) = positive.iter().find(|(_, v)| !(v.is_finite() && *v > 0.0)) {
            return Err(format!("radio.{name} must be positive, found {v}"));
        }
        let at_least_0 = [("hysteresis_db", self.hysteresis_db), ("cull_margin_db", self.cull_margin_db)];
        if let Some((name, v)) = at_least_0.iter().find(|(_, v)| !(v.is_finite() && *v >= 0.0)) {
            return Err(format!("radio.{name} must be at least 0, found {v}"));
        }
        let finite = [("noise_floor_dbm", self.noise_floor_dbm), ("snr_min_db", self.snr_min_db), ("fade_margin_db", self.fade_margin_db),
            ("drone_tx_dbm", self.drone_tx_dbm), ("drone_gain_dbi", self.drone_gain_dbi), ("station_tx_dbm", self.station_tx_dbm), ("station_gain_dbi", self.station_gain_dbi)];
        if let Some((name, v)) = finite.iter().find(|(_, v)| !v.is_finite()) {
            return Err(format!("radio.{name} must be finite, found {v}"));
        }
        if !(0.0..=1.0).contains(&self.p_edge) {
            return Err(format!("radio.p_edge must be in [0, 1], found {}", self.p_edge));
        }
        Ok(())
    }

    /// For `skip_serializing_if`: a scenario without a `radio` section writes none.
    pub fn is_default(&self) -> bool { *self == Self::default() }
    pub fn lambda_m(&self) -> f64 { C_M_PER_US / self.freq_mhz }
    pub fn sinr_up_db(&self) -> f64 { self.snr_min_db + self.fade_margin_db }
    pub fn sinr_down_db(&self) -> f64 { self.sinr_up_db() - self.hysteresis_db }
    /// Below this SINR a link has packet error, and draws as weak (D25).
    pub fn weak_below_db(&self) -> f64 { self.sinr_up_db() + self.ramp_db }
    pub fn eirp_dbm(&self, node: NodeId) -> f64 {
        if node == GROUND_STATION { self.station_tx_dbm + self.station_gain_dbi } else { self.drone_tx_dbm + self.drone_gain_dbi }
    }
    pub fn gain_dbi(&self, node: NodeId) -> f64 { if node == GROUND_STATION { self.station_gain_dbi } else { self.drone_gain_dbi } }
    /// The SINR of the directed link from → to over `l_db`. In M2a the noise-plus-interference is the
    /// noise floor; M2b adds the jammers.
    pub fn sinr_db(&self, from: NodeId, to: NodeId, l_db: f64) -> f64 { self.eirp_dbm(from) - l_db + self.gain_dbi(to) - self.noise_floor_dbm }
    /// The largest loss at which from → to comes up (§3.2's table).
    pub fn l_max_db(&self, from: NodeId, to: NodeId) -> f64 { self.eirp_dbm(from) + self.gain_dbi(to) - self.noise_floor_dbm - self.sinr_up_db() }
    /// L_max between two drones, either way.
    pub fn drone_budget_db(&self) -> f64 { self.drone_tx_dbm + self.drone_gain_dbi + self.drone_gain_dbi - self.noise_floor_dbm - self.sinr_up_db() }
    /// The chance that an up hop at SINR `s` loses a packet (§3.2, D5).
    pub fn packet_error(&self, s: f64) -> f64 { (self.p_edge * (1.0 - (s - self.sinr_up_db()) / self.ramp_db).max(0.0)).min(1.0) }
}

/// Free space over `d_m` (ITU-R P.525), dB. Distances under 1 m count as 1 m.
pub fn fspl_db(d_m: f64, freq_mhz: f64) -> f64 { 20.0 * libm::log10(d_m.max(1.0) / 1000.0) + 20.0 * libm::log10(freq_mhz) + 32.44 }

/// Single knife-edge loss J(ν) (ITU-R P.526), dB; zero at and below ν = −0.78.
pub fn knife_edge_db(nu: f64) -> f64 {
    if nu <= NU_MIN { return 0.0; }
    let x = nu - 0.1;
    6.9 + 20.0 * libm::log10((x * x + 1.0).sqrt() + x)
}

/// How far the earth's curvature raises the ground at `d1` and `d2` from the ends, m.
pub fn earth_bulge_m(d1: f64, d2: f64) -> f64 { d1 * d2 / (2.0 * K_FACTOR * EARTH_RADIUS_M) }

/// The Fresnel–Kirchhoff parameter of an edge `h` m above the ray, at horizontal `d1` and `d2`.
pub fn fresnel_nu(h: f64, d1: f64, d2: f64, lambda_m: f64) -> f64 { h * (2.0 * (d1 + d2) / (lambda_m * d1 * d2)).sqrt() }

/// How a profile samples the terrain: the model's nearest sample, or bilinear heights (M0's march,
/// which `bench-links` times against it).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Profile { Nearest { step_m: f64 }, Bilinear { step_m: f64 } }

/// The path loss between antennas at `a` and `b` (§3.2). It is free space over the slant distance,
/// plus J at the largest ν on the horizontal profile, endpoints excluded. The endpoints are ordered
/// first, so the loss is exactly reciprocal.
pub fn path_loss_db(terrain: &Terrain, a: Vec3, b: Vec3, freq_mhz: f64, profile: Profile) -> f64 {
    let order = a.e.total_cmp(&b.e).then(a.n.total_cmp(&b.n)).then(a.u.total_cmp(&b.u));
    let (a, b) = if order == Ordering::Greater { (b, a) } else { (a, b) };
    let fspl = fspl_db((b - a).norm(), freq_mhz);
    let (start, dh) = (a.horiz(), b.horiz() - a.horiz());
    let d = dh.norm();
    let (Profile::Nearest { step_m } | Profile::Bilinear { step_m }) = profile;
    let steps = (d / step_m).ceil();
    if steps < 2.0 { return fspl; }
    // Signed ν² = h|h| · 2(d1 + d2) / (λ d1 d2). J grows with ν, so keep the largest.
    let scale = 2.0 * d * freq_mhz / C_M_PER_US;
    let mut best = f64::NEG_INFINITY;
    for i in 1..steps as u32 {
        let f = f64::from(i) / steps;
        let p = start + dh * f;
        let ground = match profile { Profile::Nearest { .. } => terrain.nearest_height(p), Profile::Bilinear { .. } => terrain.height_at(p) };
        let (d1, d2) = (d * f, d - d * f);
        let h = ground + earth_bulge_m(d1, d2) - (a.u + (b.u - a.u) * f);
        best = best.max(h * h.abs() * scale / (d1 * d2));
    }
    fspl + knife_edge_db(if best >= 0.0 { best.sqrt() } else { -(-best).sqrt() })
}

/// The model's loss: the knife-edge on the nearest-sample profile every `radio.profile_step_m`.
pub fn link_loss_db(terrain: &Terrain, a: Vec3, b: Vec3, radio: &RadioParams) -> f64 {
    path_loss_db(terrain, a, b, radio.freq_mhz, Profile::Nearest { step_m: radio.profile_step_m })
}

/// Whether the model predicts a two-way drone link between `a` and `b` at the noise floor: the
/// planning use (§3.6), by which the station groups silent drones (§9).
pub fn drones_linked(terrain: &Terrain, a: Vec3, b: Vec3, radio: &RadioParams) -> bool {
    link_loss_db(terrain, a, b, radio) <= radio.drone_budget_db()
}
```

*Superseded in two places (2026-09-30). `validate` checks `profile_step_m` on its own, at least 1 m,
not in the `positive` list above (Task 3's review, m3; `741ea4f`). `refresh_s` defaults to 2, not 1
(Task 4b took `bench-links`' lever 1; `cc79907`). The committed `radio.rs` is the reference.*

- [ ] **Step 3: Run, lint and commit**

```bash
cargo test -p skein-model
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
bash tools/metrics/summaries.sh --check
git add crates/skein-model/src/radio.rs crates/skein-model/src/lib.rs crates/skein-model/src/terrain.rs
git commit -m "feat(model): the radio link budget: free space plus one knife-edge with earth bulge on the public terrain (M2 §3.2)"
```

---

### Task 4: `bench-links`, and locking the model

**Files:**
- Create: `crates/skein-engine/src/links.rs` (`pub mod links;` in `lib.rs`), `tools/perf/bench-links.mjs`,
  and `docs/perf/m2a/bench-links.json` and `bench-links-wasm.json`.
- Modify: `crates/skein-cli/src/{lib,main}.rs`, `tests/cli.rs`, `crates/skein-wasm/src/lib.rs`, and
  `radio.rs` only if Step 5 takes a lever.

**Interfaces.**
- Consumes: Task 3.
- Produces:
  - `links::{LossMethod, BLOCKED_DB, bench_round, bench_nodes, culled_pairs, pair_count}`, and the
    crate-private `culled` and `pair_loss`;
  - `skein_cli::{bench_links, LinksBench}`;
  - `WasmSim.benchLinkRound(method, stepM, cullMarginDb)`.

- [ ] **Step 1: Write the failing tests** (`crates/skein-cli/tests/cli.rs`; import `bench_links`)

```rust
#[test]
fn bench_links_times_every_method_and_measures_station_coverage() {
    let r = bench_links(&Arc::new(test_ridges_bundle()), 1, 10, 1);
    assert_eq!((r.nodes, r.pairs), (9, 36));
    let methods: Vec<(&str, f64)> = r.costs.iter().map(|c| (c.method, c.step_m)).collect();
    assert_eq!(methods, vec![("line-of-sight", 10.0), ("knife-edge-march", 10.0), ("knife-edge-profile", 10.0), ("knife-edge-profile", 20.0)]);
    assert_eq!(r.coverage.len(), 10);
    for agl in [150.0, 250.0] {
        let share = |antenna: f64| r.coverage.iter().find(|c| c.drone_agl_m == agl && c.antenna_m == antenna).unwrap().share;
        assert!(share(90.0) >= share(2.0), "a mast never loses coverage at {agl} m AGL");
    }
    // The 2.54 km tile lies well inside range: a 90 m mast reaches all of it at 250 m AGL.
    assert!(r.coverage.iter().any(|c| c.drone_agl_m == 250.0 && c.antenna_m == 90.0 && c.share >= 0.99));
    assert!(r.agreement.iter().all(|a| a.pairs > 0));
}
```
In `links.rs`'s tests (Task 8 adds the rest of the module):
```rust
    #[test]
    fn at_a_cull_margin_below_the_hysteresis_a_culled_pair_is_down() {
        // Two drones at 121 dB of free space: inside the default cull (122), culled at margin 0.
        let t = Terrain::from_heights("flat", 2, 2, 60_000.0, vec![0.0; 4]).unwrap();
        let d = 1000.0 * libm::pow(10.0, (121.0 - radio::fspl_db(1000.0, 2400.0)) / 20.0);
        let pos = [Vec3::new(59_000.0, 59_000.0, 300.0), Vec3::new(1000.0, 1000.0, 300.0), Vec3::new(1000.0 + d, 1000.0, 300.0)];
        let r = RadioParams { cull_margin_db: 0.0, ..RadioParams::default() };
        assert_eq!(pair_loss(&t, &pos, 1, 2, &r), BLOCKED_DB, "forced down: free space would hold an up link in the band");
        assert_eq!(pair_loss(&t, &pos, 1, 2, &RadioParams::default()), radio::fspl_db(d, 2400.0), "not culled at the default");
    }
```
Run: `cargo test -p skein-cli --test cli -- bench_links`. Expected: a compile error.

- [ ] **Step 2: The shared round** (`crates/skein-engine/src/links.rs`)

```rust
//! The link cache (M2 spec §3.4; Task 8) and `bench-links`' timing rounds (§3.5). Node 0 is the
//! station's antenna, and nodes 1..=N are the drones.

use crate::sim::Sim;
use skein_model::geom::Vec3;
use skein_model::msg::NodeId;
use skein_model::radio::{self, Profile, RadioParams};
use skein_model::terrain::Terrain;

/// Pairs among `n` nodes.
pub fn pair_count(n: usize) -> usize { n * n.saturating_sub(1) / 2 }

/// The loss a pair forced down holds, dB: more than every L_max.
pub const BLOCKED_DB: f64 = 1000.0;

/// Whether the range cull skips pair (i, j) with free-space loss `fspl` at `margin_db` (§3.4). It
/// skips when free space alone exceeds the stronger direction's L_max by the margin.
pub(crate) fn culled(fspl: f64, i: usize, j: usize, radio: &RadioParams, margin_db: f64) -> bool {
    let (a, b) = (i as NodeId, j as NodeId);
    fspl > radio.l_max_db(a, b).max(radio.l_max_db(b, a)) + margin_db
}

/// The loss the cache stores for pair (i, j) of `pos`. A culled pair is down whatever the terrain.
/// - When the margin is at least the hysteresis (the default, 2), free space is already below the
///   down threshold, so free space is cached.
/// - At a smaller margin (lever 3), free space could hold an up link inside its band, so the pair is
///   forced down.
///
/// Otherwise the model's loss is cached.
pub(crate) fn pair_loss(terrain: &Terrain, pos: &[Vec3], i: usize, j: usize, radio: &RadioParams) -> f64 {
    let (a, b) = (pos[i], pos[j]);
    let fspl = radio::fspl_db((b - a).norm(), radio.freq_mhz);
    match culled(fspl, i, j, radio, radio.cull_margin_db) {
        true if radio.cull_margin_db >= radio.hysteresis_db => fspl,
        true => BLOCKED_DB,
        false => radio::link_loss_db(terrain, a, b, radio),
    }
}

/// What `bench-links` times (§3.5): binary line of sight on M0's half-cell march; the knife-edge on
/// that march; and the model, the knife-edge on the nearest-sample profile with the cull.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LossMethod { LineOfSight, KnifeEdgeMarch, KnifeEdgeProfile }

impl LossMethod {
    /// 0, 1 or 2, as `WasmSim.benchLinkRound` takes it.
    pub fn from_code(code: u8) -> Option<Self> { [Self::LineOfSight, Self::KnifeEdgeMarch, Self::KnifeEdgeProfile].get(usize::from(code)).copied() }
}

/// One round of `method` over every pair of `pos`, returning the losses' sum so the work cannot be
/// optimised away.
pub fn bench_round(terrain: &Terrain, pos: &[Vec3], radio: &RadioParams, method: LossMethod, step_m: f64, cull_margin_db: f64) -> f64 {
    let r = RadioParams { profile_step_m: step_m, cull_margin_db, ..radio.clone() };
    let march = Profile::Bilinear { step_m: terrain.cell_m() * 0.5 };
    let mut sum = 0.0;
    for i in 0..pos.len() {
        for j in i + 1..pos.len() {
            let (a, b) = (pos[i], pos[j]);
            sum += match method {
                LossMethod::LineOfSight if terrain.line_of_sight(a, b) => radio::fspl_db((b - a).norm(), r.freq_mhz),
                LossMethod::LineOfSight => BLOCKED_DB,
                LossMethod::KnifeEdgeMarch => radio::path_loss_db(terrain, a, b, r.freq_mhz, march),
                LossMethod::KnifeEdgeProfile => pair_loss(terrain, pos, i, j, &r),
            };
        }
    }
    sum
}

/// How many pairs of `pos` the range cull skips at `margin_db`.
pub fn culled_pairs(pos: &[Vec3], radio: &RadioParams, margin_db: f64) -> usize {
    let mut n = 0;
    for i in 0..pos.len() {
        for j in i + 1..pos.len() { n += usize::from(culled(radio::fspl_db((pos[j] - pos[i]).norm(), radio.freq_mhz), i, j, radio, margin_db)); }
    }
    n
}

/// The nodes `bench-links` times: the station's antenna at the default 2 m, then every drone.
pub fn bench_nodes(sim: &Sim) -> Vec<Vec3> {
    let gs = sim.mission().ground_station;
    let station = gs.with_up(sim.bundle().terrain.height_at(gs) + RadioParams::default().station_antenna_m);
    std::iter::once(station).chain(sim.drones().iter().map(|d| d.kin.pos)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    // (the test from Step 1)
}
```

- [ ] **Step 3: The native command** (`crates/skein-cli/src/lib.rs`, after `bench_los`)

```rust
/// One link-budget method's cost over a whole round of pairs (M2 spec §3.5), at a tenth of the round
/// per tick (a 1 s refresh) and a twentieth (the 2 s lever).
#[derive(Debug, Serialize)]
pub struct MethodCost { pub method: &'static str, pub step_m: f64, pub round_ms: f64, pub pair_us: f64, pub per_tick_ms_at_1s: f64, pub per_tick_ms_at_2s: f64 }

/// Line of sight against the knife-edge among random pairs within 8 km at one altitude. `disagreement`
/// is the share of pairs whose drone link (120 dB) one model has up and the other down.
#[derive(Debug, Serialize)]
pub struct Agreement { pub agl_m: f64, pub pairs: u64, pub line_of_sight: f64, pub disagreement: f64 }

/// The share of the tile (on a 100 m grid) where a drone at `drone_agl_m` closes a two-way link with a
/// station antenna `antenna_m` high: drone to station, the weaker way, at most 124 dB.
#[derive(Debug, Serialize)]
pub struct StationCoverage { pub drone_agl_m: f64, pub antenna_m: f64, pub share: f64 }

/// `skein bench-links` (M2 spec §3.5).
#[derive(Debug, Serialize)]
pub struct LinksBench {
    pub scenario: String, pub at_tick: u64, pub nodes: usize, pub pairs: usize, pub culled_pairs_2db: usize, pub culled_pairs_0db: usize,
    pub costs: Vec<MethodCost>, pub agreement: Vec<Agreement>, pub coverage: Vec<StationCoverage>,
}

pub fn bench_links(bundle: &Arc<ScenarioBundle>, seed: u64, at_tick: u64, rounds: u32) -> LinksBench {
    let mut sim = Sim::new(Arc::clone(bundle), seed);
    for _ in 0..at_tick { sim.step(); }
    let (t, r, rounds) = (&bundle.terrain, RadioParams::default(), rounds.max(1));
    let nodes = bench_nodes(&sim);
    let pairs = pair_count(nodes.len());
    let cost = |method, name, step_m| {
        let start = now();
        let sum: f64 = (0..rounds).map(|_| bench_round(t, &nodes, &r, method, step_m, r.cull_margin_db)).sum();
        std::hint::black_box(sum);
        let round_ms = start.elapsed().as_secs_f64() * 1000.0 / f64::from(rounds);
        MethodCost { method: name, step_m, round_ms, pair_us: round_ms * 1000.0 / pairs.max(1) as f64, per_tick_ms_at_1s: round_ms / 10.0, per_tick_ms_at_2s: round_ms / 20.0 }
    };
    let half = t.cell_m() * 0.5;
    let costs = vec![
        cost(LossMethod::LineOfSight, "line-of-sight", half), cost(LossMethod::KnifeEdgeMarch, "knife-edge-march", half),
        cost(LossMethod::KnifeEdgeProfile, "knife-edge-profile", 10.0), cost(LossMethod::KnifeEdgeProfile, "knife-edge-profile", 20.0),
    ];
    let points: Vec<Vec2> = (0..200u64).map(|i| Vec2::new(
        unit(draw(seed, Stream::DroneLaunch, i, 2, 0)) * t.width_m(), unit(draw(seed, Stream::DroneLaunch, i, 2, 1)) * t.depth_m())).collect();
    let agreement = [60.0, 150.0, 250.0].into_iter().map(|agl_m| {
        let p: Vec<Vec3> = points.iter().map(|&q| q.with_up(t.height_at(q) + agl_m)).collect();
        let (mut n, mut clear, mut differ) = (0u64, 0u64, 0u64);
        for i in 0..p.len() {
            for j in i + 1..p.len() {
                let (a, b) = (p[i], p[j]);
                if (b.horiz() - a.horiz()).norm() > 8000.0 { continue; }
                let los = t.line_of_sight(a, b);
                let los_up = los && radio::fspl_db((b - a).norm(), r.freq_mhz) <= r.drone_budget_db();
                (n, clear, differ) = (n + 1, clear + u64::from(los), differ + u64::from(los_up != radio::drones_linked(t, a, b, &r)));
            }
        }
        let share = |k: u64| k as f64 / n.max(1) as f64;
        Agreement { agl_m, pairs: n, line_of_sight: share(clear), disagreement: share(differ) }
    }).collect();
    let gs = bundle.scenario.ground_station;
    let grid: Vec<Vec2> = (0..=(t.depth_m() / 100.0) as u32)
        .flat_map(|row| (0..=(t.width_m() / 100.0) as u32).map(move |col| Vec2::new(f64::from(col) * 100.0, f64::from(row) * 100.0))).collect();
    let mut coverage = Vec::new();
    for drone_agl_m in [150.0, 250.0] {
        for antenna_m in [2.0, 30.0, 60.0, 90.0, 100.0] {
            let station = gs.with_up(t.height_at(gs) + antenna_m);
            let closed = grid.iter().filter(|&&q| radio::link_loss_db(t, q.with_up(t.height_at(q) + drone_agl_m), station, &r) <= r.l_max_db(1, GROUND_STATION)).count();
            coverage.push(StationCoverage { drone_agl_m, antenna_m, share: closed as f64 / grid.len() as f64 });
        }
    }
    LinksBench {
        scenario: bundle.scenario.name.clone(), at_tick, nodes: nodes.len(), pairs,
        culled_pairs_2db: culled_pairs(&nodes, &r, 2.0), culled_pairs_0db: culled_pairs(&nodes, &r, 0.0), costs, agreement, coverage,
    }
}
```
Imports:
- `skein_engine::links::{LossMethod, bench_nodes, bench_round, culled_pairs, pair_count}`;
- `skein_model::radio::{self, RadioParams}`, `skein_model::geom::Vec3` and
  `skein_model::msg::GROUND_STATION`.

`Vec2`, `draw`, `unit` and `Stream` are already imported.

In `main.rs`, `USAGE` gains `  bench-links   --scenario FILE [--seed N] [--at-tick N] [--rounds N]`. Import
`bench_links`, and add after `"bench-los"`:
```rust
        "bench-links" => {
            flags.accept(command, &["scenario", "seed", "at-tick", "rounds"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            emit(to_json(&bench_links(&bundle, flags.number("seed", 1u64)?, flags.number("at-tick", 3000u64)?, flags.number("rounds", 5u32)?)), None)
        }
```

- [ ] **Step 4: The WASM side**

In `crates/skein-wasm/src/lib.rs` (import `skein_engine::links::{LossMethod, bench_nodes, bench_round}` and
`skein_model::radio::RadioParams`), after `drone_messages_sent`:
```rust
    /// One round of a link-budget method over the station and every drone as they are now, for
    /// `tools/perf/bench-links.mjs` (M2 spec §3.5). `method` is:
    /// - 0, line of sight;
    /// - 1, the knife-edge on the half-cell march;
    /// - 2, the knife-edge on the nearest-sample profile every `step_m`, culled at `cull_margin_db`.
    ///
    /// Returns the losses' sum; the script times the call.
    #[wasm_bindgen(js_name = benchLinkRound)]
    pub fn bench_link_round(&self, method: u8, step_m: f64, cull_margin_db: f64) -> Result<f64, JsError> {
        let m = LossMethod::from_code(method).ok_or_else(|| JsError::new("method must be 0, 1 or 2"))?;
        Ok(bench_round(&self.sim.bundle().terrain, &bench_nodes(&self.sim), &RadioParams::default(), m, step_m, cull_margin_db))
    }
```
Create `tools/perf/bench-links.mjs` from `wasm-tick.mjs`'s own opening, down to and including
`const sim = new WasmSim(…)`: the imports, `require` and the scenario loading. Give it its own header:
```js
#!/usr/bin/env node
// bench-links in Node's WASM (M2 spec §3.5): each link-budget method's cost over the fleet and the
// station, as ms per round, µs per pair, and ms per tick at a 1 s and a 2 s refresh. Build the Node
// package first (the wasm-pack line of tools/parity/parity.sh).
// Usage: node tools/perf/bench-links.mjs SCENARIO [SEED] [AT_TICK]
```
Then:
```js
sim.stepN(Number(process.argv[4] ?? '3000'));
const nodes = sim.droneCount() + 1;
const pairs = (nodes * (nodes - 1)) / 2;
const half = JSON.parse(headerJson).cell_m / 2;
const ROUNDS = 20;
const methods = [['lineOfSight', 0, half, 2], ['knifeEdgeMarch', 1, half, 2], ['knifeEdgeProfile10', 2, 10, 2], ['knifeEdgeProfile20', 2, 20, 2], ['knifeEdgeProfile20Cull0', 2, 20, 0]];
const out = {};
for (const [name, method, step, cull] of methods) {
  sim.benchLinkRound(method, step, cull);
  const t = performance.now();
  let sum = 0;
  for (let i = 0; i < ROUNDS; i++) sum += sim.benchLinkRound(method, step, cull);
  const roundMs = (performance.now() - t) / ROUNDS;
  out[name] = { roundMs, pairUs: (roundMs * 1000) / pairs, perTickMsAt1s: roundMs / 10, perTickMsAt2s: roundMs / 20, sum };
}
console.log(JSON.stringify({ scenario: sim.scenarioName(), nodes, pairs, rounds: ROUNDS, methods: out }, null, 2));
```

- [ ] **Step 5: Measure, and lock the model by §3.5's rule**

```bash
cargo test --workspace -- bench_links at_a_cull_margin
cargo build --release -p skein-cli && mkdir -p docs/perf/m2a
./target/release/skein bench-links --scenario scenarios/valley-watch.json --at-tick 3000 --rounds 5 > docs/perf/m2a/bench-links.json
wasm-pack build crates/skein-wasm --release --target nodejs --out-dir pkg-node --out-name skein_wasm
node tools/perf/bench-links.mjs scenarios/valley-watch.json 1 3000 > docs/perf/m2a/bench-links-wasm.json
```
On the WASM file, stop at the first rule that holds:
1. `knifeEdgeProfile10.perTickMsAt1s ≤ 0.4`: locked on the 10 m profile at 1 s, with the defaults
   kept.
2. `knifeEdgeProfile10.perTickMsAt2s ≤ 0.4`: lever 1. Set `refresh_s: 2.0` in `Default` and in
   `the_defaults_are_…`.
   - No Task 8 test changes: `due_picks_each_pair_once_per_stagger` takes its stagger as an
     argument, and the cache's tests set `refresh_s`, `profile_step_m` and `cull_margin_db`
     explicitly (Task 8, fix round 1).
   - Review Focus 7, and the release and study notes, then state the lag as ≤ 2 s.
3. `knifeEdgeProfile20.perTickMsAt2s ≤ 0.4`: lever 2. Also set `profile_step_m: 20.0`.
4. `knifeEdgeProfile20Cull0.perTickMsAt2s ≤ 0.4`: lever 3. Also set `cull_margin_db: 0.0`, so culled
   pairs are forced down (R4).
5. Otherwise, **stop and report** both files: the owner decides (§3.5, D16).

Also compare the native `coverage` and `agreement` with the scratch figures, and report any share
more than 5 points off before committing:
- coverage 54.9 → 90.9 % at 250 m and 50.8 → 82.5 % at 150 m;
- line of sight 98.6 / 85.3 / 44.7 %;
- disagreement 0.1 / 0.6 / 1.3 %.

*Superseded by the controller's rulings B and C in Task 4 (2026-09-30). Coverage is measured on the
centres of the 100 m cells, and the M2 spec now carries the model's own figures in place of these
scratch ones: coverage in §3.3, line of sight in §3.2, disagreement in §3.5.*

- [ ] **Step 6: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
bash tools/metrics/summaries.sh --check
git add crates/skein-engine/src/links.rs crates/skein-engine/src/lib.rs crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs \
  crates/skein-cli/tests/cli.rs crates/skein-wasm/src/lib.rs tools/perf/bench-links.mjs docs/perf/m2a/bench-links.json docs/perf/m2a/bench-links-wasm.json
git commit -m "feat(cli): bench-links times the link budget native and in WASM, and measures station coverage (M2 §3.5)"
```
If a lever was taken, stage `radio.rs` too and name the lever in the body.

- [ ] **Step 7: Review.** A fresh `autonomy-reviewer` on Tasks 3–4: the physics against §3.2 and
  P.526, determinism, lever 3's forced-down cull, and that the bench times the engine's own model.

---

### Task 5: Messages carry `(from, seq)`; inboxes sort by `(sent_tick, from, seq)`

**Files:**
- Modify:
  - `crates/skein-model/src/msg.rs` (the struct, and its two test literals at `msg.rs:279` and `:321`);
  - `crates/skein-engine/src/{channel,sim}.rs`;
  - `crates/skein-autonomy/tests/{intent,brains,custody}.rs` and `tests/common/mod.rs` (the other
    `Message` literals);
  - `docs/metrics/*.json`, regenerated.

**Interfaces.** Produces `Message.seq: u32`, and `SimState.next_seq: Vec<u32>`, one per node.

- [ ] **Step 1: Baseline and failing tests**

```bash
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before
```
In `channel.rs`'s tests, give `msg()` the field `seq: 0`, and add:
```rust
    #[test]
    fn inboxes_are_in_sent_tick_sender_and_sequence_order() {
        let mut c = IdealChannel::default();
        for (from, seq) in [(2, 0), (0, 1), (1, 0), (0, 0)] { c.send(Message { seq, ..msg(from, Dest::Broadcast) }); }
        let mut inboxes = vec![Vec::new(); 4];
        c.deliver(5, &mut inboxes);
        assert_eq!(inboxes[3].iter().map(|m| (m.from, m.seq)).collect::<Vec<_>>(), vec![(0, 0), (0, 1), (1, 0), (2, 0)]);
    }
```
In `sim.rs`'s tests:
```rust
    #[test]
    fn every_message_takes_its_senders_next_sequence_number() {
        let mut s = sim(1);
        s.apply(area(600.0, 600.0)).unwrap();
        for _ in 0..50 { s.step(); }
        let counters: Vec<u64> = s.state.next_seq.iter().map(|&n| u64::from(n)).collect();
        assert_eq!(counters, s.metrics().sent_by_node);
        assert!(counters[0] >= 1, "the station's own counter moved");
    }
```
Run: `cargo test -p skein-engine -- inboxes_are_in every_message_takes`. Expected: compile errors.

- [ ] **Step 2: Implement**

`Message` gains a field after `from`:
```rust
    /// The sender's own message counter (M2 spec §4.1). With `from`, it names this message uniquely: a
    /// transport header every receiver sees, as a radio's frame counter is.
    pub seq: u32,
```
Every `Message` literal gains `seq`. Several messages from one sender in a tick are numbered 0, 1, 2
… in send order. `IdealChannel::deliver` begins with:
```rust
        // Inboxes are ordered by (sent_tick, from, seq), whatever the path (M2 spec §3.4, step 7).
        self.in_flight.sort_by_key(|m| (m.sent_tick, m.from, m.seq));
```
In `sim.rs`:
- `SimState` gains `pub(crate) next_seq: Vec<u32>`, each node's next sequence number, set to
  `vec![0; n + 1]` in `new`.
- A helper stamps messages:
  ```rust
  /// The next sequence number of node `from`: its own counter, never reused.
  fn stamp(next_seq: &mut [u32], from: NodeId) -> u32 { let s = &mut next_seq[from as usize]; *s += 1; *s - 1 }
  ```
- Step 6's drone `Message` gains `seq: stamp(&mut st.next_seq, d.id)`, and step 7's
  `seq: stamp(&mut st.next_seq, GROUND_STATION)`.
- In `load_snapshot`, after the count check:
  ```rust
        if body.state.next_seq.len() != sc.fleet.count as usize + 1 {
            return Err(SimError::Snapshot(format!("corrupt state: {} sequence counters for {} nodes", body.state.next_seq.len(), sc.fleet.count + 1)));
        }
  ```

- [ ] **Step 3: Test, regenerate, and prove only bytes moved**

```bash
cargo test --workspace
bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change \
  final_digest,metrics.bytes_sent,metrics.bytes_by_node,load.station.bytes_per_s,load.drone_mean.bytes_per_s,load.drone_max,load.busiest_drone
cargo build --release -p skein-cli
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-after.json
node tools/metrics/same-custody.mjs docs/perf/m2a/custody-keep.json target/custody-after.json
```
The inbox sort only moves node 0's messages to the front of the drones' inboxes. Every inbox consumer
is order-free across node 0 and the drones:
- coverage takes a max-merge;
- claims come from drones only, and teammates are keyed by `from`;
- intent and patrol areas come from node 0 only;
- track reports are sorted at `tracker.rs:254`.

If `evaluation` or a message count moved, **stop**.

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-model/src/msg.rs crates/skein-engine/src/channel.rs crates/skein-engine/src/sim.rs crates/skein-autonomy/tests/intent.rs \
  crates/skein-autonomy/tests/brains.rs crates/skein-autonomy/tests/custody.rs crates/skein-autonomy/tests/common/mod.rs docs/metrics/*.json
git commit -m "feat(engine): every message carries (from, seq) and inboxes sort by (sent_tick, from, seq) on both channels (M2 §4.1)"
```

- [ ] **Step 5: Review.** A fresh `autonomy-reviewer`: the sort key's totality, the counters in the
  snapshot, and that no decision code reads `seq`.

---

### Task 6: Heartbeats carry activity, the held slot and `heard_station`; the station heartbeats at 1 Hz

**Files:**
- Create: `crates/skein-autonomy/src/contact.rs`.
- Modify:
  - `crates/skein-model/src/msg.rs`, and `crates/skein-autonomy/src/{lib,custody,patrol,station}.rs`
    with `tests/brains.rs`;
  - `crates/skein-engine/src/channel.rs` (its test helper) and `sim.rs` (its tests);
  - `crates/skein-cli/tests/cli.rs`;
  - `docs/metrics/*.json`, regenerated.

**Interfaces.**
- Consumes: Task 5.
- Produces:
  - `msg::{Heartbeat, Held}` and `Payload::Heartbeat(Heartbeat)`;
  - `contact::{StationContact, heartbeat}`;
  - `FleetEntry { pos, vel, reported_tick, activity, held, heard_station }`.

- [ ] **Step 1: Baseline and failing tests**

```bash
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before
```
In `crates/skein-autonomy/tests/brains.rs` (import `Heartbeat` and `Activity`):
- `heartbeat_once_per_period` matches `Payload::Heartbeat(_)`.
- The station test's `beat` builds `Payload::Heartbeat(Heartbeat { pos: Vec3::new(e, 0.0, 0.0),
  vel: Vec3::ZERO, activity: Activity::Patrol, held: None, heard_station: Some(sent_tick - 1) })`, and
  the test also asserts `entry.heard_station == Some(19)`.
- Add:
```rust
#[test]
fn a_drones_heartbeat_reports_the_newest_message_it_heard_from_the_station() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let from = |from, sent_tick| Message { from, seq: 0, to: Dest::Broadcast, sent_tick, payload: Payload::PatrolArea { area: w.mission.initial_patrol, seq: 1 } };
    let mut out = Intents::default();
    // Drone 7 heartbeats at ticks ≡ 3 mod HEARTBEAT_PERIOD_TICKS.
    brain.decide(&view(&w, 33, 7, Vec2::new(500.0, 500.0), &[from(GROUND_STATION, 30), from(4, 32)]), &mut out);
    let beats: Vec<Heartbeat> = out.outbox.iter().filter_map(|o| match &o.payload { Payload::Heartbeat(h) => Some(*h), _ => None }).collect();
    assert_eq!(beats.len(), 1);
    assert_eq!((beats[0].heard_station, beats[0].activity, beats[0].held), (Some(30), Activity::Patrol, None));
}

#[test]
fn the_station_heartbeats_once_a_second_on_its_own_phase() {
    let w = world();
    let map = PublicMap { terrain: &w.terrain, roads: &w.roads };
    let mut station = StationBrain::default();
    let mut beats = |tick| {
        let mut out = StationIntents::default();
        let view = StationView { tick, dt: 0.1, inbox: &[], operator_inputs: &[], map, mission: &w.mission, tracking: &w.tracking };
        station.decide(&view, &mut out);
        out.outbox.iter().filter(|o| matches!(o.payload, Payload::Heartbeat(Heartbeat { held: None, heard_station: None, .. }))).count()
    };
    assert_eq!(beats(40), 1);
    assert_eq!(beats(41), 0);
}
```
Task 10 adds `radio` to this view.

In `sim.rs`'s tests:
- **H2.** `the_engine_refuses_an_input_it_cannot_apply` (`sim.rs:1515–1517`) steps 10 ticks and asserts
  `sent_by_node[0] == 0`. The station's tick-10 heartbeat breaks it. Keep its assertion that the
  intent stayed default, and assert that the station sent no `Intent`. Change the count to
  `assert_eq!(s.metrics().sent_by_node[0], 1, "only the station's heartbeat at tick 10")`.
  - The other count tests stay green, checked: `sim.rs:1608/1635` (tick 158→159) and `:1756` (a
    difference).
- `every_message_is_counted_with_its_encoded_size` asserts
  `assert_eq!(m.sent_by_node[0], 30, "the station heartbeats once a second (M2 D4)")`.
- Add (import `Activity`, `SlotId` and `skein_autonomy::HEARTBEAT_PERIOD_TICKS`):
```rust
    #[test]
    fn heartbeats_carry_activity_the_held_slot_and_what_was_heard_from_the_station() {
        let mut s = custody_sim(3);
        let mut checked = 0;
        for _ in 0..1200 {
            s.step();
            let t = s.tick();
            // The drones whose heartbeat went out this tick; the station has it after the next step.
            let sent: Vec<(NodeId, Activity, Option<SlotId>)> = s.drones().iter()
                .filter(|d| (t + u64::from(d.id)).is_multiple_of(HEARTBEAT_PERIOD_TICKS)).map(|d| (d.id, d.record.activity, d.record.slot)).collect();
            s.step();
            for (id, activity, slot) in sent {
                let e = s.station_fleet()[&id];
                assert_eq!((e.reported_tick, e.activity, e.held.map(|h| h.slot)), (t, activity, slot));
                // After the station's first heartbeat, a drone has always heard it within 11 ticks.
                assert!(t <= HEARTBEAT_PERIOD_TICKS + 1 || e.heard_station.is_some_and(|h| t - h <= HEARTBEAT_PERIOD_TICKS + 1), "{id}: {:?}", e.heard_station);
                checked += 1;
            }
        }
        assert!(checked > 500);
    }
```
In `crates/skein-cli/tests/cli.rs`,
`assert!((load.station.messages_per_s - 1.0).abs() < 1e-9, "one heartbeat a second: {load:?}")`
replaces the station's zero. Run: `cargo test --workspace -- heartbeat`. Expected: compile errors.

- [ ] **Step 2: Implement**

In `msg.rs` (import `crate::view::Activity`):
```rust
/// The custody slot a drone holds or hands over, as its heartbeat reports it (M2 spec §4.1). `pos` is
/// the drone's own estimate of the track's position at the heartbeat's tick; `handover` is true while it
/// hands the slot over.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Held { pub slot: SlotId, pub pos: Vec2, pub handover: bool }

/// A node's own-state report at 1 Hz (M2 spec §4.1). The station's picture of its fleet comes only from
/// these. `heard_station` is the `sent_tick` of the newest message this node has received from the
/// ground station.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Heartbeat { pub pos: Vec3, pub vel: Vec3, pub activity: Activity, pub held: Option<Held>, pub heard_station: Option<u64> }
```
`Payload::Heartbeat { pos: Vec3, vel: Vec3 }` becomes `Heartbeat(Heartbeat)`. Create `contact.rs`, with
`pub mod contact;` in `lib.rs`:
```rust
//! What a drone has heard from the ground station, and the heartbeat that reports it (M2 spec §4.1).
//! Every drone policy heartbeats through `heartbeat`, so the station reads the same fields from each.

use serde::{Deserialize, Serialize};
use skein_model::msg::{Dest, GROUND_STATION, Heartbeat, Held, Message, Payload};
use skein_model::view::{Activity, LocalView, Outgoing};

/// The newest `sent_tick` among the messages this node has received from node 0.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StationContact { heard: Option<u64> }

impl StationContact {
    /// Note every message from the ground station in `inbox`.
    pub fn hear(&mut self, inbox: &[Message]) {
        for m in inbox.iter().filter(|m| m.from == GROUND_STATION) { self.heard = Some(self.heard.map_or(m.sent_tick, |h| h.max(m.sent_tick))); }
    }
    pub fn heard(&self) -> Option<u64> { self.heard }
}

/// This drone's heartbeat: its navigation state, what it is doing, and what it last heard from the station.
pub fn heartbeat(view: &LocalView<'_>, activity: Activity, held: Option<Held>, contact: StationContact) -> Outgoing {
    let hb = Heartbeat { pos: view.nav.pos, vel: view.nav.vel, activity, held, heard_station: contact.heard() };
    Outgoing { to: Dest::Broadcast, payload: Payload::Heartbeat(hb) }
}
```
`CustodyBrain` gains `contact: StationContact` and calls `self.contact.hear(view.inbox);` before
`self.ingest(view);`. It heartbeats with
`out.outbox.push(heartbeat(view, self.record.activity, self.held(), self.contact));`, where:
```rust
    /// The slot this drone holds or hands over, with its own estimate of the track's position.
    fn held(&self) -> Option<Held> {
        let (slot, handover) = match self.duty { Duty::Custody { slot, .. } => (slot, false), Duty::Handover { slot, .. } => (slot, true), Duty::Search { .. } => return None };
        Some(Held { slot, pos: self.perception.track(slot.track)?.est.pos(), handover })
    }
```
`PatrolBrain` gains `contact`, calls `hear` first in `decide`, and heartbeats with
`heartbeat(view, self.record.activity, None, self.contact)`.

In `station.rs`, `FleetEntry` gains `pub activity: Activity`, `pub held: Option<Held>` and
`pub heard_station: Option<u64>`. The heartbeat arm becomes:
```rust
            if let Payload::Heartbeat(hb) = &msg.payload
                && msg.from != GROUND_STATION
                && self.fleet.get(&msg.from).is_none_or(|e| msg.sent_tick >= e.reported_tick)
            {
                let entry = FleetEntry { pos: hb.pos, vel: hb.vel, reported_tick: msg.sent_tick, activity: hb.activity, held: hb.held, heard_station: hb.heard_station };
                self.fleet.insert(msg.from, entry);
            }
```
After the intent broadcast:
```rust
        // The station heartbeats at 1 Hz on node 0's phase, so a connected drone's `heard_station` is at
        // most about 1 s old (M2 spec §4.1, D4).
        if view.tick.is_multiple_of(HEARTBEAT_PERIOD_TICKS) {
            let gs = view.mission.ground_station;
            let hb = Heartbeat { pos: gs.with_up(view.map.terrain.height_at(gs)), vel: Vec3::ZERO, activity: Activity::Idle, held: None, heard_station: None };
            out.outbox.push(Outgoing { to: Dest::Broadcast, payload: Payload::Heartbeat(hb) });
        }
```
`channel.rs`'s test helper builds the new `Heartbeat`. Extend `SNAPSHOT_FORMAT`'s comment.

- [ ] **Step 3: Test, regenerate, prove only messages moved, and run parity**

```bash
cargo test --workspace
bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change \
  final_digest,metrics.messages_sent,metrics.messages_delivered,metrics.bytes_sent,metrics.sent_by_node,metrics.bytes_by_node,load
cargo build --release -p skein-cli
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-after.json
node tools/metrics/same-custody.mjs docs/perf/m2a/custody-keep.json target/custody-after.json
bash tools/parity/parity.sh
```
Drones ignore the station's heartbeat (`custody.rs:183–206`, `patrol.rs:59–71`), so no behavior
moves.

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-model/src/msg.rs crates/skein-autonomy/src/contact.rs crates/skein-autonomy/src/lib.rs crates/skein-autonomy/src/custody.rs \
  crates/skein-autonomy/src/patrol.rs crates/skein-autonomy/src/station.rs crates/skein-autonomy/tests/brains.rs crates/skein-engine/src/channel.rs \
  crates/skein-engine/src/sim.rs crates/skein-cli/tests/cli.rs docs/metrics/*.json
git commit -m "feat(autonomy): heartbeats carry activity, the held slot and heard_station; the station heartbeats at 1 Hz (M2 §4.1, D4)"
```

- [ ] **Step 5: Review.** A fresh `autonomy-reviewer`. It checks that `held` comes from the drone's own
  duty and track, and that `heard_station` counts node 0's messages only.

---

### Task 7: The scenario's radio sections: `channel`, `radio`, `mast` and `link_cuts`

**Files:** Modify `crates/skein-engine/src/scenario.rs`, and `testworld.rs`: its four `Scenario`
literals gain `channel: ChannelKind::Ideal, radio: RadioParams::default(), mast: None,
link_cuts: Vec::new()`.

**Interfaces.** Produces:
- `scenario::{ChannelKind, MastSpec, LinkCut, tick_of, MAX_RADIO_DRONES}`;
- `Scenario::{channel, radio, mast, link_cuts, antenna_m, active_cuts}`;
- `LinkCut::active`.

- [ ] **Step 1: Write the failing tests** (`scenario.rs`'s tests)

```rust
    fn radio(edit: impl FnOnce(&mut Scenario)) -> Result<ScenarioBundle, ScenarioError> { with(|s| { s.channel = ChannelKind::Radio; edit(s); }) }
    fn cut(nodes: Vec<u32>, from_s: f64, to_s: f64) -> LinkCut { LinkCut { nodes, from_s, to_s } }

    #[test]
    fn the_radio_sections_parse_strictly_and_stay_out_of_ideal_files() {
        let f = test_ridges_files();
        assert!(!f.scenario_json.contains("channel") && !f.scenario_json.contains("radio"));
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        v["channel"] = "radio".into();
        v["radio"] = serde_json::json!({ "p_edge": 0.2 });
        v["mast"] = serde_json::json!({ "height_m": 90.0, "up_at_s": 60.0 });
        v["link_cuts"] = serde_json::json!([{ "nodes": [7, 8], "from_s": 20.0, "to_s": 50.0 }]);
        let s = Scenario::from_json(&v.to_string()).unwrap();
        assert_eq!((s.channel, s.radio.p_edge, s.mast.unwrap().height_m), (ChannelKind::Radio, 0.2, 90.0));
        v["radio"] = serde_json::json!({ "p_egde": 0.2 });
        assert!(Scenario::from_json(&v.to_string()).is_err());
        (v["radio"], v["channel"]) = (serde_json::json!({}), "radioo".into());
        assert!(Scenario::from_json(&v.to_string()).is_err());
    }

    #[test]
    fn radio_sections_are_validated_by_name() {
        let msg = |r: Result<ScenarioBundle, ScenarioError>| r.unwrap_err().to_string();
        assert!(msg(with(|s| s.mast = Some(MastSpec { height_m: 90.0, up_at_s: 0.0 }))).contains("\"channel\": \"radio\""));
        assert!(msg(radio(|s| s.link_cuts = vec![cut(vec![9], 1.0, 2.0)])).contains("link_cuts[0].nodes names node 9"));
        assert!(msg(radio(|s| s.link_cuts = vec![cut(vec![1], 2.0, 2.0)])).contains("link_cuts[0] needs 0 ≤ from_s < to_s"));
        assert!(msg(radio(|s| s.radio.ramp_db = 0.0)).contains("radio.ramp_db"));
        assert!(msg(radio(|s| s.mast = Some(MastSpec { height_m: 900.0, up_at_s: 0.0 }))).contains("mast needs"));
        assert!(radio(|s| s.link_cuts = vec![cut(vec![0, 8], 0.0, 1.0)]).is_ok());
    }

    #[test]
    fn the_mast_and_cuts_act_on_whole_ticks() {
        let b = radio(|s| { s.mast = Some(MastSpec { height_m: 90.0, up_at_s: 60.0 }); s.link_cuts = vec![cut(vec![7, 8], 20.0, 50.0)]; }).unwrap();
        let s = &b.scenario;
        assert_eq!((s.antenna_m(599), s.antenna_m(600)), (2.0, 90.0));
        assert!(s.active_cuts(199, 9).is_empty() && s.active_cuts(500, 9).is_empty());
        let side = &s.active_cuts(200, 9)[0];
        assert!(side[7] && side[8] && side.iter().filter(|&&x| x).count() == 2);
        assert_eq!(s.active_cuts(499, 9).len(), 1);
    }
```

- [ ] **Step 2: Implement** (import `skein_model::radio::RadioParams` and `skein_model::msg::NodeId`)

```rust
/// The largest fleet the radio channel takes (499,500 pairs), a sanity bound like `MAX_DRONES`.
pub const MAX_RADIO_DRONES: u32 = 1_000;

/// Which channel carries messages (M2 spec §3.1). The ideal channel delivers everything at the next
/// tick; the radio channel delivers within the sender's two-way component.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChannelKind { #[default] Ideal, Radio }

impl ChannelKind {
    pub fn is_ideal(&self) -> bool { *self == Self::Ideal }
}

/// The tethered mast (M2 spec §3.3): the station's antenna height from `up_at_s` on. The climb is
/// not modeled.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MastSpec { pub height_m: f64, pub up_at_s: f64 }

/// A scripted link cut (M2 spec §3.4, step 3). Over `[from_s, to_s)`, every link with exactly one
/// endpoint in `nodes` is down.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LinkCut { pub nodes: Vec<NodeId>, pub from_s: f64, pub to_s: f64 }

/// Seconds as the tick they fall on.
pub fn tick_of(s: f64) -> u64 { (s * f64::from(TICK_HZ)).round() as u64 }

impl LinkCut {
    pub fn active(&self, tick: u64) -> bool { tick_of(self.from_s) <= tick && tick < tick_of(self.to_s) }
}
```
`Scenario` gains, after `custody`:
```rust
    #[serde(default, skip_serializing_if = "ChannelKind::is_ideal")]
    pub channel: ChannelKind,
    #[serde(default, skip_serializing_if = "RadioParams::is_default")]
    pub radio: RadioParams,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mast: Option<MastSpec>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub link_cuts: Vec<LinkCut>,
```
These are skipped when default, so `gen-test-tile`'s files, and their committed-match test, are
unchanged.
```rust
impl Scenario {
    /// The station's antenna height above the ground at `tick`, m: the mast's once it is up.
    pub fn antenna_m(&self, tick: u64) -> f64 { match self.mast { Some(m) if tick >= tick_of(m.up_at_s) => m.height_m, _ => self.radio.station_antenna_m } }

    /// For each link cut active at `tick`, which of `nodes` nodes lie on its cut side.
    pub fn active_cuts(&self, tick: u64, nodes: usize) -> Vec<Vec<bool>> {
        self.link_cuts.iter().filter(|c| c.active(tick)).map(|c| {
            let mut side = vec![false; nodes];
            for &n in &c.nodes { if let Some(s) = side.get_mut(n as usize) { *s = true; } }
            side
        }).collect()
    }
}
```
In `validate`, replace the closing `s.custody.validate().map_err(ScenarioError::Invalid)` with:
```rust
        s.custody.validate().map_err(ScenarioError::Invalid)?;
        s.radio.validate().map_err(ScenarioError::Invalid)?;
        if s.channel.is_ideal() && (s.mast.is_some() || !s.link_cuts.is_empty()) { return invalid("mast and link_cuts need \"channel\": \"radio\"".into()); }
        if !s.channel.is_ideal() && s.fleet.count > MAX_RADIO_DRONES {
            return invalid(format!("the radio channel takes at most {MAX_RADIO_DRONES} drones, found {}", s.fleet.count));
        }
        if let Some(m) = s.mast && !(m.height_m.is_finite() && m.height_m > 0.0 && m.height_m <= 500.0 && m.up_at_s.is_finite() && m.up_at_s >= 0.0) {
            return invalid(format!("mast needs height_m in (0, 500] and up_at_s ≥ 0, found {} and {}", m.height_m, m.up_at_s));
        }
        for (i, c) in s.link_cuts.iter().enumerate() {
            if c.nodes.is_empty() { return invalid(format!("link_cuts[{i}].nodes must not be empty")); }
            if let Some(n) = c.nodes.iter().find(|&&n| n > s.fleet.count) {
                return invalid(format!("link_cuts[{i}].nodes names node {n}, but the fleet has {} drones", s.fleet.count));
            }
            if !(c.from_s.is_finite() && c.to_s.is_finite() && 0.0 <= c.from_s && c.from_s < c.to_s) {
                return invalid(format!("link_cuts[{i}] needs 0 ≤ from_s < to_s, found {} and {}", c.from_s, c.to_s));
            }
        }
        Ok(())
```

- [ ] **Step 3: Run, lint and commit**

```bash
cargo test --workspace
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
bash tools/metrics/summaries.sh --check
git add crates/skein-engine/src/scenario.rs crates/skein-engine/src/testworld.rs
git commit -m "feat(engine): scenarios declare the channel, radio parameters, the mast and scripted link cuts (M2 §3.3, §3.4)"
```
This task is reviewed with Tasks 8–9.

---

### Task 8: The link cache: stagger, cull, hysteresis, cuts and components

**Files:** Modify `crates/skein-engine/src/links.rs`.

**Interfaces.**
- Consumes: Task 4's `pair_loss` and `pair_count`, and Task 7's `Scenario::{antenna_m, active_cuts}`.
- Produces:
  - `links::{LinkCache, pair_index, due, next_up, fill_positions}`;
  - `LinkCache::{new, refresh, nodes, loss_db, up, linked, sinr_db, component, component_size}`.

- [ ] **Step 1: Write the failing tests** (in `links.rs`'s tests module)

```rust
    use proptest::prelude::*;

    /// A flat 60 km square, over which the loss is free space.
    fn flat() -> Terrain { Terrain::from_heights("flat", 2, 2, 60_000.0, vec![0.0; 4]).unwrap() }
    fn at(e: f64, n: f64) -> Vec3 { Vec3::new(e, n, 300.0) }
    /// The distance at which free space is `l_db`.
    fn dist_for(l_db: f64) -> f64 { 1000.0 * libm::pow(10.0, (l_db - radio::fspl_db(1000.0, 2400.0)) / 20.0) }

    #[test]
    fn pair_index_numbers_every_pair_once() {
        let n = 7;
        let mut seen = vec![false; pair_count(n)];
        for i in 0..n { for j in i + 1..n { assert!(!std::mem::replace(&mut seen[pair_index(n, i, j)], true)); } }
        assert!(seen.iter().all(|&s| s));
    }

    #[test]
    fn every_pair_is_refreshed_once_a_second() {
        for k in 0..1275 { assert_eq!((0..10u64).filter(|&t| due(k, t, 10)).count(), 1, "pair {k}"); }
    }

    #[test]
    fn a_link_comes_up_at_13_db_and_goes_down_below_11() {
        let r = RadioParams::default();
        assert!(!next_up(false, 12.9, &r) && next_up(false, 13.0, &r));
        assert!(next_up(true, 11.0, &r) && !next_up(true, 10.9, &r));
    }

    #[test]
    fn a_moved_node_keeps_its_links_until_its_pair_is_due() {
        let (t, r) = (flat(), RadioParams::default());
        let mut pos = vec![at(59_000.0, 59_000.0), at(1000.0, 1000.0), at(3000.0, 1000.0)];
        let mut c = LinkCache::new(&pos, &t, &r, &[]);
        assert!(c.linked(1, 2));
        pos[2] = at(30_000.0, 1000.0);
        let due_tick = (1..=10u64).find(|&tick| due(pair_index(3, 1, 2), tick, 10)).unwrap();
        for tick in 1..=10 {
            c.refresh(tick, 10, &pos, &t, &r, &[]);
            assert_eq!(c.linked(1, 2), tick < due_tick, "tick {tick}, due at {due_tick}");
        }
    }

    #[test]
    fn the_station_pair_is_one_way_between_its_two_budgets() {
        // At 127 dB the station reaches the drone (130), but the drone does not reach the station (124).
        let (t, r) = (flat(), RadioParams::default());
        let c = LinkCache::new(&[at(1000.0, 1000.0), at(1000.0 + dist_for(127.0), 1000.0)], &t, &r, &[]);
        assert!(c.up(0, 1) && !c.up(1, 0) && !c.linked(0, 1));
        assert_eq!((c.component(0), c.component(1)), (0, 1));
    }

    #[test]
    fn a_pair_beyond_the_cull_caches_free_space() {
        let (t, r) = (flat(), RadioParams::default());
        let pos = [at(1000.0, 1000.0), at(1000.0 + dist_for(133.0), 1000.0)];
        let c = LinkCache::new(&pos, &t, &r, &[]);
        assert_eq!(c.loss_db(0, 1), radio::fspl_db((pos[1] - pos[0]).norm(), r.freq_mhz));
        assert!(!c.up(0, 1) && !c.up(1, 0));
    }

    #[test]
    fn a_cut_downs_exactly_the_links_it_crosses_and_components_take_the_lowest_id() {
        let (t, r) = (flat(), RadioParams::default());
        let pos: Vec<Vec3> = (1..=4).map(|k| at(1000.0 * f64::from(k), 1000.0)).collect();
        let c = LinkCache::new(&pos, &t, &r, &[vec![false, false, true, true]]);
        assert!(c.linked(0, 1) && c.linked(2, 3) && !c.linked(1, 2) && !c.linked(0, 3));
        assert!(c.up(1, 2) && c.up(2, 1), "the cut leaves the radio's own state alone");
        assert_eq!((0..4).map(|i| c.component(i)).collect::<Vec<_>>(), vec![0, 0, 2, 2]);
        assert_eq!(c.component_size(3), 2);
    }

    proptest! {
        #[test]
        fn components_are_the_reachability_classes_labeled_by_their_lowest_id(xs in prop::collection::vec((0.0..40_000.0f64, 0.0..40_000.0f64), 2..12)) {
            let pos: Vec<Vec3> = xs.iter().map(|&(e, n)| at(e, n)).collect();
            let c = LinkCache::new(&pos, &flat(), &RadioParams::default(), &[]);
            let n = pos.len();
            // Union-find over the linked pairs, merging towards the lower id.
            let mut root: Vec<usize> = (0..n).collect();
            fn find(root: &[usize], mut i: usize) -> usize { while root[i] != i { i = root[i]; } i }
            for i in 0..n { for j in i + 1..n { if c.linked(i, j) { let (a, b) = (find(&root, i), find(&root, j)); root[a.max(b)] = a.min(b); } } }
            for i in 0..n { prop_assert_eq!(c.component(i) as usize, find(&root, i)); prop_assert!(!c.linked(i, i)); }
        }
    }
```
Run: `cargo test -p skein-engine -- links::`. Expected: compile errors.

- [ ] **Step 2: Implement**

Widen the module comment to the cache, and add `use crate::scenario::Scenario;` and
`use serde::{Deserialize, Serialize};`:
```rust
/// Pair (i, j), i < j < n, in row-major order of the upper triangle.
pub fn pair_index(n: usize, i: usize, j: usize) -> usize { debug_assert!(i < j && j < n); i * (2 * n - i - 1) / 2 + (j - i - 1) }

/// Whether pair `k` is refreshed at `tick`: a `stagger`-th of the pairs each tick (§3.4).
pub fn due(k: usize, tick: u64, stagger: u64) -> bool { (k as u64 + tick).is_multiple_of(stagger.max(1)) }

/// A directed link's next state: up at SINR_up, down below SINR_up − hysteresis (D7).
pub fn next_up(was_up: bool, sinr_db: f64, radio: &RadioParams) -> bool { sinr_db >= if was_up { radio.sinr_down_db() } else { radio.sinr_up_db() } }

/// The antenna positions at `tick` by node id: the station's (the mast's height once it is up), then
/// each drone's.
pub fn fill_positions(out: &mut Vec<Vec3>, sc: &Scenario, terrain: &Terrain, tick: u64, drones: impl Iterator<Item = Vec3>) {
    out.clear();
    let gs = sc.ground_station;
    out.push(gs.with_up(terrain.height_at(gs) + sc.antenna_m(tick)));
    out.extend(drones);
}

const LOW_TO_HIGH: u8 = 1;
const HIGH_TO_LOW: u8 = 2;
const UNLABELED: NodeId = NodeId::MAX;

/// For each pair: its reciprocal loss, its directed up states, and whether it is linked. For each
/// node: its component (§3.4). It lives in `SimState`, so snapshots, seek, digests and parity cover
/// it.
/// - `up` holds `LOW_TO_HIGH` while the link from the lower id is up, and `HIGH_TO_LOW` for the
///   reverse.
/// - `linked` means both directions are up and no cut lies between.
/// - `component` is the lowest id in each node's component.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LinkCache { nodes: usize, loss_db: Vec<f64>, up: Vec<u8>, linked: Vec<bool>, component: Vec<NodeId> }

impl LinkCache {
    /// Every pair computed from `pos`, as at `Sim::new`, with `cuts` in force.
    pub fn new(pos: &[Vec3], terrain: &Terrain, radio: &RadioParams, cuts: &[Vec<bool>]) -> Self {
        let (n, pairs) = (pos.len(), pair_count(pos.len()));
        let mut c = Self { nodes: n, loss_db: Vec::with_capacity(pairs), up: vec![0; pairs], linked: vec![false; pairs], component: vec![UNLABELED; n] };
        for i in 0..n { for j in i + 1..n { c.loss_db.push(pair_loss(terrain, pos, i, j, radio)); } }
        c.relink(radio, cuts);
        c
    }

    /// Step 4, parts 1–4 (§3.4). Refresh the pairs due at `tick` from the positions after step 2,
    /// update every directed link, apply `cuts`, and label the components.
    pub fn refresh(&mut self, tick: u64, stagger: u64, pos: &[Vec3], terrain: &Terrain, radio: &RadioParams, cuts: &[Vec<bool>]) {
        let n = self.nodes;
        debug_assert_eq!(pos.len(), n);
        let mut k = 0;
        for i in 0..n {
            for j in i + 1..n {
                if due(k, tick, stagger) { self.loss_db[k] = pair_loss(terrain, pos, i, j, radio); }
                k += 1;
            }
        }
        self.relink(radio, cuts);
    }

    fn relink(&mut self, radio: &RadioParams, cuts: &[Vec<bool>]) {
        let n = self.nodes;
        let mut k = 0;
        for i in 0..n {
            for j in i + 1..n {
                let (a, b, l) = (i as NodeId, j as NodeId, self.loss_db[k]);
                let mut up = 0;
                if next_up(self.up[k] & LOW_TO_HIGH != 0, radio.sinr_db(a, b, l), radio) { up |= LOW_TO_HIGH; }
                if next_up(self.up[k] & HIGH_TO_LOW != 0, radio.sinr_db(b, a, l), radio) { up |= HIGH_TO_LOW; }
                self.up[k] = up;
                self.linked[k] = up == LOW_TO_HIGH | HIGH_TO_LOW && !cuts.iter().any(|side| side[i] != side[j]);
                k += 1;
            }
        }
        self.label();
    }

    /// BFS over linked pairs in ascending id. Each component is labeled by its lowest id, so the
    /// station's is 0 (§3.4, step 4).
    fn label(&mut self) {
        let n = self.nodes;
        self.component.fill(UNLABELED);
        let mut queue = Vec::with_capacity(n);
        for s in 0..n {
            if self.component[s] != UNLABELED { continue; }
            self.component[s] = s as NodeId;
            queue.clear();
            queue.push(s);
            let mut head = 0;
            while head < queue.len() {
                let u = queue[head];
                head += 1;
                for v in 0..n { if self.component[v] == UNLABELED && self.linked(u, v) { self.component[v] = s as NodeId; queue.push(v); } }
            }
        }
    }

    fn pair(&self, i: usize, j: usize) -> usize { if i < j { pair_index(self.nodes, i, j) } else { pair_index(self.nodes, j, i) } }
    pub fn nodes(&self) -> usize { self.nodes }
    pub fn loss_db(&self, i: usize, j: usize) -> f64 { self.loss_db[self.pair(i, j)] }
    /// Whether the directed link from → to is up.
    pub fn up(&self, from: usize, to: usize) -> bool { from != to && self.up[self.pair(from, to)] & if from < to { LOW_TO_HIGH } else { HIGH_TO_LOW } != 0 }
    /// Whether i and j are linked: both directions up, and no cut between them.
    pub fn linked(&self, i: usize, j: usize) -> bool { i != j && self.linked[self.pair(i, j)] }
    pub fn sinr_db(&self, from: usize, to: usize, radio: &RadioParams) -> f64 { radio.sinr_db(from as NodeId, to as NodeId, self.loss_db(from, to)) }
    /// The lowest id in `node`'s component.
    pub fn component(&self, node: usize) -> NodeId { self.component[node] }
    pub fn component_size(&self, node: usize) -> usize { self.component.iter().filter(|&&c| c == self.component[node]).count() }
}
```

- [ ] **Step 3: Run, lint and commit**

```bash
cargo test -p skein-engine -- links::
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
bash tools/metrics/summaries.sh --check
git add crates/skein-engine/src/links.rs
git commit -m "feat(engine): the link cache: a tenth of the pairs a tick, 13/11 dB hysteresis, scripted cuts and components (M2 §3.4)"
```

---

### Task 9: `RadioChannel`: delivery to the component, best-SINR trees, packet error

**Files:** Modify:
- `crates/skein-model/src/rng.rs`;
- `crates/skein-engine/src/{channel,sim,testworld}.rs`;
- `crates/skein-engine/src/links.rs`, whose `bench_nodes` moves onto `fill_positions`.

**Interfaces.**
- Consumes: Tasks 5, 7 and 8.
- Produces:
  - `channel::{Air, ChannelStats, RadioChannel}`, `ChannelModel::{Radio, radio}` and
    `RadioChannel::{links, stats}`;
  - `Sim::radio()`;
  - `testworld::radio_crossing_bundle(cuts)`.

- [ ] **Step 1: Write the failing tests**

In `testworld.rs`:
```rust
/// Crossing on the radio channel with `cuts` (M2 spec §3.4). Its flat 3 km square leaves every pair in
/// free space and well inside range, so only a cut breaks a link.
pub fn radio_crossing_bundle(cuts: Vec<crate::scenario::LinkCut>) -> ScenarioBundle {
    let mut b = crossing_bundle();
    (b.scenario.channel, b.scenario.link_cuts) = (crate::scenario::ChannelKind::Radio, cuts);
    b.validate().expect("the radio crossing world is valid");
    b
}
```
In `channel.rs`'s tests (import `crate::links::LinkCache`, `skein_model::{geom::Vec3, radio::{self,
RadioParams}, rng, terrain::Terrain}` and `proptest::prelude::*`):
```rust
    fn flat() -> Terrain { Terrain::from_heights("flat", 2, 2, 60_000.0, vec![0.0; 4]).unwrap() }
    fn clean() -> RadioParams { RadioParams { p_edge: 0.0, ..RadioParams::default() } }
    /// The station far off (node 0), then S (1), A (2) and R (3) in a line 8 km apart: S reaches R only through A.
    fn chain() -> Vec<Vec3> { [(59_000.0, 59_000.0), (10_000.0, 10_000.0), (18_000.0, 10_000.0), (26_000.0, 10_000.0)].map(|(e, n)| Vec3::new(e, n, 300.0)).to_vec() }
    fn air<'a>(pos: &'a [Vec3], t: &'a Terrain, r: &'a RadioParams, seed: u64) -> Air<'a> { Air { seed, tick: 5, pos, terrain: t, radio: r, stagger: 10, cuts: &[] } }
    /// Deliver one broadcast from `from` over `pos`, and say who received it.
    fn broadcast(pos: &[Vec3], r: &RadioParams, from: u32, seq: u32, seed: u64) -> Vec<bool> {
        let t = flat();
        let mut c = RadioChannel::new(LinkCache::new(pos, &t, r, &[]));
        c.send(Message { seq, ..msg(from, Dest::Broadcast) });
        let mut inboxes = vec![Vec::new(); pos.len()];
        c.deliver(&air(pos, &t, r, seed), &mut inboxes);
        inboxes.iter().map(|i| !i.is_empty()).collect()
    }

    #[test]
    fn the_channel_stream_is_8_and_the_hop_draw_is_keyed_by_message_and_receiver() {
        assert_eq!(Stream::Channel as u64, 8);
        let m = Message { seq: 7, ..msg(3, Dest::Broadcast) };
        assert_eq!(hop_draw(11, &m, 9), rng::unit(rng::draw(11, Stream::Channel, 3, 4, (7 << 32) | 9)));
    }

    #[test]
    fn each_node_takes_the_best_sinr_parent_in_the_layer_before_it() {
        // S (1) reaches A (2) and B (3), which both reach R (4); S cannot reach R.
        let (t, r) = (flat(), clean());
        let parent_of_r = |b: f64| {
            let pos = [(59_000.0, 59_000.0), (10_000.0, 10_000.0), (16_000.0, 12_000.0), (b, 8_000.0), (22_000.0, 10_000.0)].map(|(e, n)| Vec3::new(e, n, 300.0));
            let mut tree = Tree::default();
            tree.build(&LinkCache::new(&pos, &t, &r, &[]), 1, &r);
            assert_eq!(tree.hop[4], 2);
            tree.parent[4]
        };
        assert_eq!(parent_of_r(16_000.0), 2, "a tie goes to the lower id");
        assert_eq!(parent_of_r(16_500.0), 3, "B is nearer R, so its hop is stronger");
    }

    #[test]
    fn a_loss_near_the_sender_is_shared_downstream() {
        let (t, r) = (flat(), clean());
        let mut tree = Tree::default();
        tree.build(&LinkCache::new(&chain(), &t, &r, &[]), 1, &r);
        assert_eq!((tree.hop[2], tree.hop[3], tree.parent[3]), (1, 2, 2));
        let got = tree.outcomes(|_, v| v != 2);
        assert_eq!((got[2], got[3]), (false, false), "R's own hop survived, but A's did not");
    }

    #[test]
    fn a_loss_near_the_sender_is_shared_downstream_statistically() {
        // S → A at 14 dB loses about 8 % of packets. A → R (3 km) is clean, and S cannot reach R (11.9 km).
        // Whatever R receives, A did.
        let r = RadioParams::default();
        let d_sa = 1000.0 * libm::pow(10.0, (119.0 - radio::fspl_db(1000.0, 2400.0)) / 20.0);
        let pos = [(59_000.0, 59_000.0), (10_000.0, 10_000.0), (10_000.0 + d_sa, 10_000.0), (13_000.0 + d_sa, 10_000.0)].map(|(e, n)| Vec3::new(e, n, 300.0));
        let (mut a_lost, mut r_without_a) = (0, 0);
        for seq in 0..4000 {
            let got = broadcast(&pos, &r, 1, seq, 3);
            a_lost += usize::from(!got[2]);
            r_without_a += usize::from(got[3] && !got[2]);
        }
        let p = r.packet_error(14.0);
        assert!((a_lost as f64 - 4000.0 * p).abs() < 4.0 * (4000.0 * p * (1.0 - p)).sqrt(), "{a_lost} lost at p = {p}");
        assert_eq!(r_without_a, 0);
    }

    #[test]
    fn on_a_clean_mesh_the_radio_channel_fills_inboxes_as_the_ideal_one_does() {
        let (t, r) = (flat(), clean());
        let pos: Vec<Vec3> = (0..5).map(|i| Vec3::new(1000.0 + 700.0 * f64::from(i), 1000.0, 300.0)).collect();
        let (mut ideal, mut radio) = (IdealChannel::default(), RadioChannel::new(LinkCache::new(&pos, &t, &r, &[])));
        for (from, seq) in [(4, 0), (2, 0), (2, 1), (0, 0), (3, 0)] { let m = Message { seq, ..msg(from, Dest::Broadcast) }; ideal.send(m.clone()); radio.send(m); }
        let (mut a, mut b) = (vec![Vec::new(); 5], vec![Vec::new(); 5]);
        ideal.deliver(5, &mut a);
        radio.deliver(&air(&pos, &t, &r, 1), &mut b);
        assert_eq!(a, b);
    }

    #[test]
    fn a_unicast_follows_its_tree_and_a_node_outside_the_component_is_unreachable() {
        let (t, r, pos) = (flat(), clean(), chain());
        let mut c = RadioChannel::new(LinkCache::new(&pos, &t, &r, &[]));
        c.send(msg(1, Dest::Node(3)));
        c.send(Message { seq: 1, ..msg(1, Dest::Node(0)) });
        let mut inboxes = vec![Vec::new(); 4];
        c.deliver(&air(&pos, &t, &r, 1), &mut inboxes);
        assert_eq!(inboxes.iter().map(Vec::len).collect::<Vec<_>>(), vec![0, 0, 0, 1]);
        assert_eq!((c.stats().unreachable, c.stats().max_hops), (1, 2));
    }

    proptest! {
        #[test]
        fn delivery_is_exactly_the_senders_component_on_loss_free_links(xs in prop::collection::vec((0.0..40_000.0f64, 0.0..40_000.0f64), 2..10), from in 0usize..10) {
            let pos: Vec<Vec3> = xs.iter().map(|&(e, n)| Vec3::new(e, n, 300.0)).collect();
            let from = from % pos.len();
            let links = LinkCache::new(&pos, &flat(), &clean(), &[]);
            for (v, got) in broadcast(&pos, &clean(), from as u32, 0, 1).into_iter().enumerate() {
                prop_assert_eq!(got, v != from && links.component(v) == links.component(from), "node {}", v);
            }
        }
    }
```
In `sim.rs`'s tests (import `crate::scenario::LinkCut` and `crate::testworld::radio_crossing_bundle`):
```rust
    fn cut(nodes: Vec<NodeId>, from_s: f64, to_s: f64) -> LinkCut { LinkCut { nodes, from_s, to_s } }
    fn cut_world() -> Arc<ScenarioBundle> { Arc::new(radio_crossing_bundle(vec![cut(vec![5, 6], 20.0, 50.0)])) }

    #[test]
    fn vehicle_truth_is_identical_on_the_ideal_and_radio_channels() {
        let (mut ideal, mut radio) = (Sim::new(Arc::new(crate::testworld::crossing_bundle()), 2), Sim::new(cut_world(), 2));
        for _ in 0..800 { ideal.step(); radio.step(); assert_eq!(ideal.vehicles(), radio.vehicles(), "tick {}", ideal.tick()); }
    }

    #[test]
    fn a_radio_world_resumes_identically_from_a_snapshot_taken_during_a_cut() {
        let mut direct = Sim::new(cut_world(), 4);
        for _ in 0..300 { direct.step(); }
        let mut resumed = Sim::new(cut_world(), 4);
        resumed.load_snapshot(&direct.snapshot()).unwrap();
        for _ in 0..400 { direct.step(); resumed.step(); assert_eq!(direct.digest(), resumed.digest(), "tick {}", direct.tick()); }
        let err = custody_sim(4).load_snapshot(&direct.snapshot()).unwrap_err().to_string();
        assert!(err.contains("another channel"), "a radio snapshot is refused by the ideal arm: {err}");
    }

    #[test]
    fn a_cut_drone_is_unreachable_and_heard_again_after() {
        let mut s = Sim::new(cut_world(), 1);
        for _ in 0..450 { s.step(); }
        assert!(s.station_fleet()[&5].reported_tick < 200, "no heartbeat crosses the cut");
        assert!(s.radio().unwrap().stats().unreachable > 0);
        assert_eq!(s.radio().unwrap().links().component(5), 5);
        for _ in 0..60 { s.step(); }
        assert!(s.station_fleet()[&5].reported_tick >= 500);
        assert_eq!(s.radio().unwrap().links().component(5), 0);
    }
```
Run: `cargo test -p skein-engine -- channel:: vehicle_truth a_radio_world a_cut_drone`. Expected:
compile errors.

- [ ] **Step 2: Implement**

In `rng.rs`, `Stream` gains, after `SensorNoise = 7`:
```rust
    /// Per-packet error: one draw per (message, receiver), keyed (from, sent_tick, seq << 32 | receiver)
    /// (M2 spec §3.4, step 6). 9 is reserved for M2b's radio measurements.
    Channel = 8,
```
In `channel.rs` (module comment: "…M2 adds `RadioChannel` beside it (§3–§4)"). Import
`crate::links::LinkCache` and `skein_model::{geom::Vec3, msg::NodeId, radio::RadioParams,
rng::{self, Stream}, terrain::Terrain}`:
```rust
/// What the radio channel reads from the world at step 4 (M2 spec §3.4). Only the engine builds it,
/// and none of it reaches a view.
/// - `pos`: the antenna positions by node id (`links::fill_positions`), empty on the ideal channel.
/// - `stagger`: the share of pairs refreshed each tick.
/// - `cuts`: which nodes lie on each active cut's side.
pub struct Air<'a> { pub seed: u64, pub tick: u64, pub pos: &'a [Vec3], pub terrain: &'a Terrain, pub radio: &'a RadioParams, pub stagger: u64, pub cuts: &'a [Vec<bool>] }

/// What the radio channel did with the messages it carried (M2 spec §13):
/// - `lost_to_error`: receptions lost inside the sender's component;
/// - `unreachable`: receivers outside it;
/// - `max_hops`: the longest route delivered (over 10 is reported, not modeled, §3.1).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ChannelStats { pub lost_to_error: u64, pub unreachable: u64, pub max_hops: u32 }

/// The M2 channel (§3.4). The radios route, so a message reaches its sender's two-way component within
/// the tick, down a delivery tree, each hop surviving packet error.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RadioChannel { in_flight: Vec<Message>, links: LinkCache, stats: ChannelStats }

const UNREACHED: u32 = u32::MAX;

/// The uniform draw that decides the hop into `receiver` for `msg` (§3.4, step 6).
pub(crate) fn hop_draw(seed: u64, msg: &Message, receiver: NodeId) -> f64 {
    rng::unit(rng::draw(seed, Stream::Channel, u64::from(msg.from), msg.sent_tick, (u64::from(msg.seq) << 32) | u64::from(receiver)))
}

/// One sender's delivery tree over the linked pairs (§3.4, step 5): each node's hop count and parent,
/// and the reached nodes in (hop, id) order. Scratch, rebuilt per sender and tick; never state.
#[derive(Default)]
struct Tree { root: Option<usize>, hop: Vec<u32>, parent: Vec<usize>, order: Vec<usize> }

impl Tree {
    /// BFS from `root` in ascending id. A node's parent is the neighbor in the previous layer with the
    /// highest SINR into it. Ties go to the lower id, since the layer is scanned in ascending order and
    /// only a strictly better SINR replaces.
    fn build(&mut self, links: &LinkCache, root: usize, radio: &RadioParams) {
        let n = links.nodes();
        self.root = Some(root);
        self.hop.clear();
        self.hop.resize(n, UNREACHED);
        self.parent.clear();
        self.parent.resize(n, root);
        self.order.clear();
        self.hop[root] = 0;
        let size = links.component_size(root);
        let (mut layer, mut next, mut k) = (vec![root], Vec::new(), 0);
        // Once every member is reached and its parent chosen, the rest of the search finds nothing.
        while !layer.is_empty() && self.order.len() + 1 < size {
            next.clear();
            for &u in &layer {
                for v in 0..n {
                    if !links.linked(u, v) { continue; }
                    if self.hop[v] == UNREACHED {
                        (self.hop[v], self.parent[v]) = (k + 1, u);
                        next.push(v);
                    } else if self.hop[v] == k + 1 && links.sinr_db(u, v, radio) > links.sinr_db(self.parent[v], v, radio) {
                        self.parent[v] = u;
                    }
                }
            }
            next.sort_unstable();
            self.order.extend_from_slice(&next);
            std::mem::swap(&mut layer, &mut next);
            k += 1;
        }
    }

    /// Who receives, given whether each hop survives (`hop_ok(parent, node)`). A node receives when
    /// its own hop and every hop above it survive (§3.4, step 6).
    fn outcomes(&self, mut hop_ok: impl FnMut(usize, usize) -> bool) -> Vec<bool> {
        let mut got = vec![false; self.hop.len()];
        if let Some(root) = self.root { got[root] = true; }
        for &v in &self.order { got[v] = got[self.parent[v]] && hop_ok(self.parent[v], v); }
        got
    }
}

impl RadioChannel {
    pub fn new(links: LinkCache) -> Self { Self { in_flight: Vec::new(), links, stats: ChannelStats::default() } }
    pub fn send(&mut self, msg: Message) { self.in_flight.push(msg); }
    pub fn links(&self) -> &LinkCache { &self.links }
    pub fn stats(&self) -> &ChannelStats { &self.stats }

    /// Step 4 (§3.4). Refresh the links, then deliver every message in flight, in (sent_tick, from,
    /// seq) order, to its sender's component, where a node receives if its hop, and every hop above it,
    /// survives packet error.
    pub fn deliver(&mut self, air: &Air<'_>, inboxes: &mut [Vec<Message>]) -> u64 {
        let Self { in_flight, links, stats } = self;
        links.refresh(air.tick, air.stagger, air.pos, air.terrain, air.radio, air.cuts);
        in_flight.sort_by_key(|m| (m.sent_tick, m.from, m.seq));
        let n = links.nodes();
        let (mut tree, mut path, mut delivered) = (Tree::default(), Vec::new(), 0);
        for msg in in_flight.drain(..) {
            let from = msg.from as usize;
            if tree.root != Some(from) { tree.build(links, from, air.radio); }
            let hop_ok = |p: usize, v: usize| {
                let pe = air.radio.packet_error(links.sinr_db(p, v, air.radio));
                pe <= 0.0 || hop_draw(air.seed, &msg, v as NodeId) >= pe
            };
            match msg.to {
                Dest::Broadcast => {
                    let got = tree.outcomes(hop_ok);
                    for (v, inbox) in inboxes.iter_mut().enumerate().take(n) {
                        if v == from { continue; }
                        if tree.hop[v] == UNREACHED { stats.unreachable += 1; }
                        else if got[v] { inbox.push(msg.clone()); delivered += 1; stats.max_hops = stats.max_hops.max(tree.hop[v]); }
                        else { stats.lost_to_error += 1; }
                    }
                }
                Dest::Node(d) => {
                    let d = d as usize;
                    if d >= n { continue; }
                    if tree.hop[d] == UNREACHED { stats.unreachable += 1; continue; }
                    path.clear();
                    let mut v = d;
                    while v != from { path.push(v); v = tree.parent[v]; }
                    if path.iter().rev().all(|&v| hop_ok(tree.parent[v], v)) {
                        stats.max_hops = stats.max_hops.max(tree.hop[d]);
                        inboxes[d].push(msg.clone());
                        delivered += 1;
                    } else {
                        stats.lost_to_error += 1;
                    }
                }
            }
        }
        delivered
    }
}
```
`ChannelModel` gains the variant. `Ideal` stays first, so an ideal state serializes exactly as before:
```rust
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum ChannelModel { Ideal(IdealChannel), Radio(RadioChannel) }

impl ChannelModel {
    pub fn send(&mut self, msg: Message) { match self { Self::Ideal(c) => c.send(msg), Self::Radio(c) => c.send(msg) } }
    pub fn deliver(&mut self, air: &Air<'_>, inboxes: &mut [Vec<Message>]) -> u64 {
        match self { Self::Ideal(c) => c.deliver(air.tick, inboxes), Self::Radio(c) => c.deliver(air, inboxes) }
    }
    pub fn radio(&self) -> Option<&RadioChannel> { match self { Self::Radio(c) => Some(c), Self::Ideal(_) => None } }
}
```
In `sim.rs`, import `crate::channel::{Air, RadioChannel}`, `crate::links::{self, LinkCache}`,
`crate::scenario::ChannelKind` and `skein_model::params::TrackingParams`:
1. `Sim` gains the scratch field `positions: Vec<Vec3>`.
2. `Sim::new`:
   ```rust
        let channel = match sc.channel {
            ChannelKind::Ideal => ChannelModel::Ideal(IdealChannel::default()),
            ChannelKind::Radio => {
                let mut pos = Vec::new();
                links::fill_positions(&mut pos, sc, &bundle.terrain, 0, drones.iter().map(|d| d.kin.pos));
                let cuts = sc.active_cuts(0, pos.len());
                ChannelModel::Radio(RadioChannel::new(LinkCache::new(&pos, &bundle.terrain, &sc.radio, &cuts)))
            }
        };
   ```
3. Step 4:
   ```rust
        // 4. The channel delivers what was sent during the previous tick (M2 spec §3.4), from the
        // antennas' positions after step 2.
        let sc = &bundle.scenario;
        self.positions.clear();
        if !sc.channel.is_ideal() { links::fill_positions(&mut self.positions, sc, terrain, t, st.drones.iter().map(|d| d.kin.pos)); }
        let cuts = sc.active_cuts(t, st.drones.len() + 1);
        let air = Air { seed, tick: t, pos: &self.positions, terrain, radio: &sc.radio, stagger: TrackingParams::ticks(sc.radio.refresh_s, DT), cuts: &cuts };
        st.metrics.messages_delivered += st.channel.deliver(&air, &mut self.inboxes);
   ```
4. `pub fn radio(&self) -> Option<&RadioChannel> { self.state.channel.radio() }`.
5. `load_snapshot`, after the counters check, refuses a snapshot from another channel arm, which
   shares the scenario's name, and a cache that does not fit:
   ```rust
        match body.state.channel.radio() {
            Some(_) if sc.channel.is_ideal() => return Err(SimError::Snapshot("snapshot is for another channel: radio, not ideal".into())),
            None if !sc.channel.is_ideal() => return Err(SimError::Snapshot("snapshot is for another channel: ideal, not radio".into())),
            Some(c) if c.links().nodes() != sc.fleet.count as usize + 1 => return Err(SimError::Snapshot("corrupt state: the link cache does not fit the fleet".into())),
            _ => {}
        }
   ```
   Extend `SNAPSHOT_FORMAT`'s comment.

In `links.rs`, `bench_nodes` now uses the scenario's own antenna:
```rust
pub fn bench_nodes(sim: &Sim) -> Vec<Vec3> {
    let (b, mut pos) = (sim.bundle(), Vec::new());
    fill_positions(&mut pos, &b.scenario, &b.terrain, sim.tick(), sim.drones().iter().map(|d| d.kin.pos));
    pos
}
```

- [ ] **Step 3: Run, lint and commit**

```bash
cargo test --workspace
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
bash tools/metrics/summaries.sh --check
git add crates/skein-model/src/rng.rs crates/skein-engine/src/channel.rs crates/skein-engine/src/sim.rs crates/skein-engine/src/testworld.rs crates/skein-engine/src/links.rs
git commit -m "feat(engine): RadioChannel delivers within the sender's component down best-SINR trees, with per-packet error on Stream::Channel (M2 §3.4)"
```

- [ ] **Step 4: Reviews.**
  - A fresh `autonomy-reviewer` on Tasks 7–9. It looks for:
    - state outside the snapshot, and the tree scratch becoming state;
    - ordering by anything but ids;
    - the draw key, and whether it shifts another stream;
    - the hysteresis and cut logic;
    - the arm-mismatch refusal;
    - the accounting;
    - any view gaining links.
  - The controller runs the **cross-model review** (Codex, OD16) on the same commits, and records its
    findings.

---

### Task 10: The station's contact knowledge: heard, silent, and the display groups

**Files:**
- Create: `crates/skein-autonomy/tests/contact.rs`.
- Modify:
  - `crates/skein-model/src/view.rs`, `crates/skein-autonomy/src/station.rs` and
    `crates/skein-autonomy/tests/{common/mod,brains,intent}.rs`;
  - `crates/skein-engine/src/sim.rs`;
  - `docs/metrics/*.json`, regenerated.

**Interfaces.**
- Consumes: Task 3's `drones_linked` and Task 6's `FleetEntry`.
- Produces:
  - `StationView.radio`;
  - `station::Contact::{Heard, Silent}` and `FleetEntry::contact(now, contact_ticks)`;
  - `StationBrain::silent_groups()`.

- [ ] **Step 1: Baseline and failing tests**

```bash
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before
```
Create `crates/skein-autonomy/tests/contact.rs`:
```rust
//! The station's knowledge of its fleet's contact (M2 spec §7.2, §9). A drone is heard within 5 s of
//! its last heartbeat, and silent after. Silent drones are grouped by the links the model predicts
//! between their last reports.

use skein_autonomy::station::{Contact, StationBrain};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::CellGrid;
use skein_model::msg::{Dest, Heartbeat, Message, PatrolArea, Payload};
use skein_model::params::TrackingParams;
use skein_model::radio::RadioParams;
use skein_model::roads::RoadGraph;
use skein_model::terrain::Terrain;
use skein_model::view::{Activity, MissionPublic, PublicMap, StationIntents, StationView};
use std::collections::BTreeMap;

struct World { terrain: Terrain, roads: RoadGraph, mission: MissionPublic, tracking: TrackingParams, radio: RadioParams }

/// Flat and 30 km square: a pair more than 10 km apart has no link.
fn world() -> World {
    let c = Vec2::new(15_000.0, 15_000.0);
    World {
        terrain: Terrain::from_heights("flat", 2, 2, 30_000.0, vec![0.0; 4]).unwrap(),
        roads: RoadGraph::empty(),
        mission: MissionPublic::new(c, PatrolArea { center: c, radius: 1000.0 }, Vec::new(), CellGrid::covering(30_000.0, 30_000.0, 1000.0)),
        tracking: TrackingParams::default(),
        radio: RadioParams::default(),
    }
}

fn contact_ticks(w: &World) -> u64 { TrackingParams::ticks(w.radio.contact_s, 0.1) }

fn beat(from: u32, sent_tick: u64, e: f64, n: f64) -> Message {
    let hb = Heartbeat { pos: Vec3::new(e, n, 250.0), vel: Vec3::ZERO, activity: Activity::Search, held: None, heard_station: None };
    Message { from, seq: 0, to: Dest::Broadcast, sent_tick, payload: Payload::Heartbeat(hb) }
}

fn step(w: &World, s: &mut StationBrain, tick: u64, inbox: &[Message]) {
    let map = PublicMap { terrain: &w.terrain, roads: &w.roads };
    let view = StationView { tick, dt: 0.1, inbox, operator_inputs: &[], map, mission: &w.mission, tracking: &w.tracking, radio: &w.radio };
    s.decide(&view, &mut StationIntents::default());
}

#[test]
fn a_drone_is_heard_for_5_s_after_its_heartbeat_then_silent() {
    let (w, mut s) = (world(), StationBrain::default());
    step(&w, &mut s, 11, &[beat(1, 10, 1000.0, 1000.0)]);
    let k = contact_ticks(&w);
    assert_eq!((s.fleet()[&1].contact(10 + k, k), s.fleet()[&1].contact(11 + k, k)), (Contact::Heard, Contact::Silent));
}

#[test]
fn silent_drones_group_by_the_links_between_their_last_reports() {
    let (w, mut s) = (world(), StationBrain::default());
    step(&w, &mut s, 11, &[beat(1, 10, 1000.0, 1000.0), beat(2, 10, 3000.0, 1000.0), beat(3, 10, 25_000.0, 25_000.0)]);
    for tick in 12..=70 {
        let inbox = if tick % 10 == 0 { vec![beat(4, tick - 1, 15_000.0, 15_000.0)] } else { Vec::new() };
        step(&w, &mut s, tick, &inbox);
    }
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 1), (3, 3)]));
    step(&w, &mut s, 81, &[beat(2, 80, 3000.0, 1000.0)]);
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (3, 3)]), "drone 2 is heard again");
}

#[test]
fn silent_drones_group_by_their_last_reports() {
    // Two drones 19 km apart when last heard stand in separate groups. The station knows nothing
    // else of where they are.
    let (w, mut s) = (world(), StationBrain::default());
    step(&w, &mut s, 11, &[beat(1, 10, 1000.0, 1000.0), beat(2, 10, 20_000.0, 1000.0)]);
    step(&w, &mut s, 70, &[]);
    assert_eq!(s.silent_groups(), &BTreeMap::from([(1, 1), (2, 2)]));
}
```
In `tests/common/mod.rs`, `World` gains `pub radio: RadioParams` (the default), and `station_view`
passes `radio: &w.radio`. Each `StationView` literal in `brains.rs` and `intent.rs` gains
`radio: &radio`, with `let radio = RadioParams::default();` before it.

In `sim.rs`'s tests (import `skein_autonomy::station::Contact`):
```rust
    #[test]
    fn a_cut_pair_falls_silent_at_the_station_as_one_group_and_is_heard_again_after() {
        let mut s = Sim::new(cut_world(), 1);
        for _ in 0..250 { s.step(); }
        let contact = |s: &Sim, id: NodeId| s.station_fleet()[&id].contact(s.tick(), s.contact_ticks());
        assert_eq!((contact(&s, 5), contact(&s, 6)), (Contact::Silent, Contact::Silent));
        assert!((1..=4).all(|id| contact(&s, id) == Contact::Heard));
        assert_eq!(s.state.station.silent_groups(), &BTreeMap::from([(5, 5), (6, 5)]));
        for _ in 0..260 { s.step(); }
        assert!(s.state.station.silent_groups().is_empty(), "heard again by tick 510");
    }

    #[test]
    fn a_restored_station_regroups_its_silent_drones_as_the_direct_run_does() {
        let mut direct = Sim::new(cut_world(), 1);
        for _ in 0..260 { direct.step(); }
        let mut resumed = Sim::new(cut_world(), 1);
        resumed.load_snapshot(&direct.snapshot()).unwrap();
        for _ in 0..40 {
            direct.step();
            resumed.step();
            assert_eq!(direct.state.station.silent_groups(), resumed.state.station.silent_groups());
            assert_eq!(direct.digest(), resumed.digest());
        }
    }
```
Add, beside `metrics`:
```rust
    /// The station's contact rule in ticks (M2 spec §7.2).
    pub fn contact_ticks(&self) -> u64 { TrackingParams::ticks(self.bundle.scenario.radio.contact_s, DT) }
```
Run: `cargo test --workspace -- contact silent a_cut_pair a_restored_station`. Expected: compile
errors.

- [ ] **Step 2: Implement**

`StationView` gains after `tracking`:
```rust
    /// The radio's parameters (M2 spec §10): the station's own type parameters, with which it
    /// predicts links between silent drones' last reports.
    pub radio: &'a RadioParams,
```
Step 7's view in `sim.rs` gains `radio: &bundle.scenario.radio`. In `station.rs` (import
`skein_model::params::TrackingParams`, `skein_model::radio` and `NodeId`):
```rust
/// Whether the station hears a drone (M2 spec §7.2): a heartbeat within `radio.contact_s`, else silent.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Contact { Heard, Silent }

impl FleetEntry {
    pub fn contact(&self, now: u64, contact_ticks: u64) -> Contact {
        if now.saturating_sub(self.reported_tick) > contact_ticks { Contact::Silent } else { Contact::Heard }
    }
}

/// The station's link predictions for pairs of silent drones: (lower id, higher id) → (the two reports'
/// ticks, linked). They are a pure function of the last reports. They stay out of the snapshot and the
/// digest, and a restored station rebuilds them on demand (M2 spec §11). Two memos always compare
/// equal.
#[derive(Clone, Debug, Default)]
struct LinkMemo(BTreeMap<(NodeId, NodeId), (u64, u64, bool)>);

impl PartialEq for LinkMemo {
    fn eq(&self, _: &Self) -> bool { true }
}
```
`StationBrain` gains:
- `groups: BTreeMap<NodeId, NodeId>`: each silent drone's display group (§9), labeled by its lowest
  member id, recomputed every step;
- `#[serde(skip)] memo: LinkMemo`.

`decide` calls `self.regroup(view);` after the heartbeat loop:
```rust
    /// The display groups of silent drones: each silent drone, and its group's label.
    pub fn silent_groups(&self) -> &BTreeMap<NodeId, NodeId> { &self.groups }

    /// Single linkage over silent drones (§9). Two share a group when the model predicts a two-way link
    /// at the noise floor between their last reported positions. BFS in ascending id, and each group is
    /// labeled by its lowest id.
    fn regroup(&mut self, view: &StationView<'_>) {
        let contact = TrackingParams::ticks(view.radio.contact_s, view.dt);
        let silent: Vec<NodeId> = self.fleet.iter().filter(|(_, e)| e.contact(view.tick, contact) == Contact::Silent).map(|(&id, _)| id).collect();
        let mut label: Vec<Option<NodeId>> = vec![None; silent.len()];
        let mut queue = Vec::new();
        for s in 0..silent.len() {
            if label[s].is_some() { continue; }
            label[s] = Some(silent[s]);
            queue.clear();
            queue.push(s);
            let mut head = 0;
            while head < queue.len() {
                let u = queue[head];
                head += 1;
                for v in 0..silent.len() { if label[v].is_none() && self.predicted_link(silent[u], silent[v], view) { label[v] = Some(silent[s]); queue.push(v); } }
            }
        }
        self.groups = silent.into_iter().zip(label.into_iter().flatten()).collect();
    }

    fn predicted_link(&mut self, a: NodeId, b: NodeId, view: &StationView<'_>) -> bool {
        let (lo, hi) = (a.min(b), a.max(b));
        let (el, eh) = (self.fleet[&lo], self.fleet[&hi]);
        let ticks = (el.reported_tick, eh.reported_tick);
        if let Some(&(tl, th, linked)) = self.memo.0.get(&(lo, hi)) && (tl, th) == ticks { return linked; }
        let linked = radio::drones_linked(view.map.terrain, el.pos, eh.pos, view.radio);
        self.memo.0.insert((lo, hi), (ticks.0, ticks.1, linked));
        linked
    }
```
Extend `SNAPSHOT_FORMAT`'s comment.

- [ ] **Step 3: Test, regenerate, prove, lint and commit**

```bash
cargo test --workspace
bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change final_digest
cargo build --release -p skein-cli
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-after.json
node tools/metrics/same-custody.mjs docs/perf/m2a/custody-keep.json target/custody-after.json
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-model/src/view.rs crates/skein-autonomy/src/station.rs crates/skein-autonomy/tests/contact.rs crates/skein-autonomy/tests/common/mod.rs \
  crates/skein-autonomy/tests/brains.rs crates/skein-autonomy/tests/intent.rs crates/skein-engine/src/sim.rs docs/metrics/*.json
git commit -m "feat(autonomy): the station marks drones silent after 5 s and groups them by predicted links between their last reports (M2 §7.2, §9)"
```

- [ ] **Step 4: Review.** A fresh `autonomy-reviewer`. It checks that the grouping reads only reports,
  that the memo cannot change a result, and that the order is deterministic.

---

### Task 11: The evaluator: mesh contact, picture age and custody per 10 s

**Files:** Modify `crates/skein-engine/src/{evaluator,sim}.rs` and `docs/metrics/*.json`
(regenerated).

**Interfaces.**
- Consumes: Task 10.
- Produces:
  - `Evaluator::contact(heartbeat_ages, heard)`;
  - `evaluator::{AOI_CAP_TICKS, SERIES_BIN_TICKS, AgeCounts, AgeSummary, PictureAge}`;
  - `Evaluation::{mesh_contact, picture_age, custody_by_10s}`.

- [ ] **Step 1: Baseline and failing tests**

```bash
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before
```
In `evaluator.rs`'s tests:
```rust
    #[test]
    fn age_counts_give_the_mean_the_95th_percentile_and_the_max() {
        let mut a = AgeCounts::default();
        for t in 1..=100 { a.add(t); }
        let s = a.summary(DT);
        assert_eq!(s.samples, 100);
        assert!((s.mean_s.unwrap() - 5.05).abs() < 1e-12);
        assert_eq!((s.p95_s, s.max_s), (Some(9.5), Some(10.0)));
        a.add(5000);
        assert_eq!(a.summary(DT).max_s, Some(500.0));
        let mut late = AgeCounts::default();
        late.add(AOI_CAP_TICKS);
        assert_eq!(late.summary(DT).p95_s, None, "at or past the cap it is no percentile");
        assert_eq!(AgeCounts::default().summary(DT).mean_s, None);
    }
```
In `sim.rs`'s tests:
```rust
    #[test]
    fn custody_over_time_averages_to_the_custody_fraction() {
        let mut s = custody_sim(1);
        for _ in 0..1250 { s.step(); }
        let e = s.evaluation();
        assert_eq!(e.custody_by_10s.len(), 13);
        let weighted: f64 = e.custody_by_10s.iter().enumerate().map(|(b, c)| c * (1250 - 100 * b as u64).min(100) as f64).sum::<f64>() / 1250.0;
        assert!((weighted - e.custody_fraction).abs() < 1e-12, "{weighted} vs {}", e.custody_fraction);
    }

    #[test]
    fn mesh_contact_and_heartbeat_age_follow_the_stations_contact() {
        let (mut ideal, mut cut) = (custody_sim(1), Sim::new(cut_world(), 1));
        for _ in 0..600 { ideal.step(); cut.step(); }
        let (a, b) = (ideal.evaluation(), cut.evaluation());
        assert!(a.mesh_contact.unwrap() > 0.98 && a.picture_age.heartbeat.p95_s.unwrap() <= 1.0);
        let m = b.mesh_contact.unwrap();
        assert!((0.80..0.90).contains(&m), "{m}");
        assert!(b.picture_age.heartbeat.max_s.unwrap() >= 30.0);
    }
```
The cut world's 3,600 drone-ticks lose:
- 39 before the first heartbeats land (drone i's at tick 11 − i);
- 520 while drones 5 and 6 are silent, from ticks 246 and 245 until the station hears them at 506
  and 505.

That leaves 0.845.

- [ ] **Step 2: Implement**

In `evaluator.rs`:
```rust
/// Ages at or above this many ticks share the last bin (60 s).
pub const AOI_CAP_TICKS: u64 = 600;
/// Custody over time is binned by this many ticks (10 s; M2 spec §13).
pub const SERIES_BIN_TICKS: u64 = 100;

/// Ages by tick. `counts[a]` holds the samples `a` ticks old, and the last bin every age of at least
/// `AOI_CAP_TICKS`; `sum` and `max` stay exact.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AgeCounts { counts: Vec<u64>, samples: u64, sum: u64, max: u64 }

impl AgeCounts {
    pub fn add(&mut self, ticks: u64) {
        if self.counts.is_empty() { self.counts = vec![0; AOI_CAP_TICKS as usize + 1]; }
        self.counts[ticks.min(AOI_CAP_TICKS) as usize] += 1;
        (self.samples, self.sum, self.max) = (self.samples + 1, self.sum + ticks, self.max.max(ticks));
    }

    pub fn summary(&self, dt: f64) -> AgeSummary {
        let n = self.samples;
        let (need, mut seen) = ((n * 95).div_ceil(100), 0);
        let p95 = self.counts.iter().position(|&c| { seen += c; seen >= need });
        AgeSummary {
            samples: n,
            mean_s: (n > 0).then(|| self.sum as f64 / n as f64 * dt),
            p95_s: p95.filter(|&a| n > 0 && (a as u64) < AOI_CAP_TICKS).map(|a| a as f64 * dt),
            max_s: (n > 0).then(|| self.max as f64 * dt),
        }
    }
}

/// Age of Information (Kaul, Yates & Gruteser 2012) over one kind of report, s. `p95_s` is `None` at or
/// past the cap, or with no samples.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct AgeSummary { pub samples: u64, pub mean_s: Option<f64>, pub p95_s: Option<f64>, pub max_s: Option<f64> }

/// How old the station's picture is, sampled every tick (M2 spec §13): its tracks' last measurements,
/// and its drones' last heartbeats.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct PictureAge { pub track: AgeSummary, pub heartbeat: AgeSummary }
```
`Evaluator` gains:
- `heard_ticks: u64` and `drone_ticks: u64`, for mesh contact;
- `track_aoi: AgeCounts` and `heartbeat_aoi: AgeCounts`;
- `held_by_bin: Vec<u64>`, the vehicle-ticks held per `SERIES_BIN_TICKS` from tick 1.

In `update`, after `let pairs = …`:
```rust
        let bin = (tick.saturating_sub(1) / SERIES_BIN_TICKS) as usize;
        if self.held_by_bin.len() <= bin { self.held_by_bin.resize(bin + 1, 0); }
        self.held_by_bin[bin] += pairs.iter().filter(|p| p.is_some()).count() as u64;
```
The loop over `picture` that feeds `self.age` also calls
`self.track_aoi.add(tick.saturating_sub(t.meas_tick));`. Then:
```rust
    /// Account one tick of the station's contact (M2 spec §13). `heartbeat_ages[i]` is how many ticks
    /// ago the station last heard drone i + 1 (the tick itself if it never has); `heard` is how many it
    /// hears by its rule.
    pub fn contact(&mut self, heartbeat_ages: &[u64], heard: u64) {
        heartbeat_ages.iter().for_each(|&a| self.heartbeat_aoi.add(a));
        self.drone_ticks += heartbeat_ages.len() as u64;
        self.heard_ticks += heard;
    }

    /// The share of vehicles held in each 10 s bin.
    fn custody_series(&self) -> Vec<f64> {
        let v = self.vehicles.len() as f64;
        self.held_by_bin.iter().enumerate().map(|(b, &held)| {
            let ticks = self.ticks.saturating_sub(b as u64 * SERIES_BIN_TICKS).min(SERIES_BIN_TICKS);
            if ticks == 0 || v == 0.0 { 0.0 } else { held as f64 / (v * ticks as f64) }
        }).collect()
    }
```
`Evaluation` gains, before `vehicles`:
- `pub mesh_contact: Option<f64>`: drone-seconds heard over drone-seconds, `None` before a tick;
- `pub picture_age: PictureAge`;
- `pub custody_by_10s: Vec<f64>`.

`summary` fills them:
```rust
            mesh_contact: (self.drone_ticks > 0).then(|| self.heard_ticks as f64 / self.drone_ticks as f64),
            picture_age: PictureAge { track: self.track_aoi.summary(dt), heartbeat: self.heartbeat_aoi.summary(dt) },
            custody_by_10s: self.custody_series(),
```
In `sim.rs`, `Sim` gains the scratch field `heartbeat_ages: Vec<u64>`. Step 8, after
`st.evaluator.update(…)`:
```rust
        let contact = TrackingParams::ticks(bundle.scenario.radio.contact_s, DT);
        self.heartbeat_ages.clear();
        let mut heard = 0;
        for d in &st.drones {
            match st.station.fleet().get(&d.id) {
                Some(e) => { heard += u64::from(e.contact(t, contact) == Contact::Heard); self.heartbeat_ages.push(t - e.reported_tick); }
                None => self.heartbeat_ages.push(t),
            }
        }
        st.evaluator.contact(&self.heartbeat_ages, heard);
```

- [ ] **Step 3: Test, regenerate, prove, parity, lint and commit**

```bash
cargo test --workspace
bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change final_digest
cargo build --release -p skein-cli
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-after.json
node tools/metrics/same-custody.mjs docs/perf/m2a/custody-keep.json target/custody-after.json
bash tools/parity/parity.sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-engine/src/evaluator.rs crates/skein-engine/src/sim.rs docs/metrics/*.json
git commit -m "feat(engine): the evaluator reports mesh contact, picture age and custody per 10 s (M2 §13)"
```

- [ ] **Step 4: Review.** A fresh `autonomy-reviewer`. It checks that the evaluator feeds nothing
  back, the percentile arithmetic, and that the bins survive a restore.

---

### Task 12: The frame and WASM contract for the UI part

**Files:** Modify `crates/skein-engine/src/{frame,query}.rs` and `crates/skein-wasm/src/lib.rs`.

**Interfaces.**
- Consumes: Tasks 9–11.
- Produces:
  - `frame::{CONTACT_STRIDE, RADIO_LINK_STRIDE, MESH_STRIDE}`;
  - `Sim::{write_contact, write_radio_links, write_mesh, station_drone_info}`;
  - `query::StationDroneInfo`;
  - `WasmSim::{contact, radioLinks, mesh, stationDroneJson}`.

**The contract** (M1.5 design §4.5 and §6's M2a rows). Each layer is a flat `Float32Array` of rows.
They stay out of `frameStrides()` here, and the UI part adds `"contact": 7, "radioLink": 5, "mesh": 5`
to it and to the web's `STRIDES` in one commit.
- **FLEET** keeps stride 5. A row is now dead-reckoned for at most `contact_s`, then held (§9).
- **CONTACT** (7; Picture): `id, contact, activity, held_origin, held_seq, held_kind, group`, one row
  per FLEET row, in the same order. These are codes, never interpolated:
  - `contact`: 0 heard, 1 silent;
  - `activity`: `activity_code`;
  - `held_*`: the operator track the held slot matches within `LINK_MATCH_M`, or −1;
  - `held_kind`: 0 none, 1 custody, 2 handover;
  - `group`: the silent drone's display group, 0 when heard.

  After M1.5b, tracks are named by station number (a TRACK column). The UI maps `(origin, seq)`
  through the TRACK rows.
- **RADIO_LINK** (5; Truth only, D1): `a, b, sinr_ab, sinr_ba, flags` for every pair with a directed
  link up, with a < b. The flag bits are:
  - 1, a → b up;
  - 2, b → a up;
  - 4, weak (below 19 dB);
  - 8, cut by a script.

  It is empty on the ideal channel. The bridge flag (§9) is carried to M2b and M2e.
- **MESH** (5; Picture): one row, `heard, fleet, groups_out, longest_silent_s, station_antenna_m`.
  - It feeds the `Mesh 46/50 · 1 group out` readout.
  - The antenna height drives the station's mast-up badge (M1.5 design §4.5).
  - The UI's ramp turns it amber at ≥ 30 s.
- **`stationDroneJson(id)`** returns a silent drone's card (D12): `id, tick, reported_tick, contact
  ("Heard" | "Silent"), group, pos, vel, activity, held, held_track, heard_station, footprint`.
  - `held` is `{slot: {track: {origin, seq}, index}, pos: {e, n}, handover}` when set.
  - `footprint` holds the grid cells the sensor could observe from the **reported** position, drawn
    at the station's position for it.
  - The UI part adds its fixture and decoder.

- [ ] **Step 1: Write the failing tests** (`frame.rs`; import `crate::scenario::LinkCut`,
  `crate::testworld::radio_crossing_bundle` and `crate::query`)

```rust
    fn cut_world() -> Sim { Sim::new(Arc::new(radio_crossing_bundle(vec![LinkCut { nodes: vec![5, 6], from_s: 20.0, to_s: 50.0 }])), 1) }

    #[test]
    fn the_contact_layer_is_station_knowledge_and_a_silent_drone_stops_moving() {
        let mut s = cut_world();
        for _ in 0..300 { s.step(); }
        let (mut c, mut f) = (Vec::new(), Vec::new());
        s.write_contact(&mut c);
        s.write_fleet_picture(&mut f);
        assert_eq!(c.len(), 6 * CONTACT_STRIDE);
        let row = |id: usize| c[(id - 1) * CONTACT_STRIDE..id * CONTACT_STRIDE].to_vec();
        assert_eq!((row(5)[1], row(5)[6], row(6)[6], row(1)[1], row(1)[6]), (1.0, 5.0, 5.0, 0.0, 0.0));
        let at_300 = f[4 * FLEET_STRIDE + 1];
        for _ in 0..100 { s.step(); }
        s.write_fleet_picture(&mut f);
        assert_eq!(f[4 * FLEET_STRIDE + 1], at_300, "held after 5 s of dead reckoning");
    }

    #[test]
    fn the_mesh_row_reads_heard_over_fleet_groups_out_and_the_antenna() {
        let mut s = cut_world();
        for _ in 0..300 { s.step(); }
        let mut m = Vec::new();
        s.write_mesh(&mut m);
        assert_eq!((m.len(), &m[..3], m[4]), (MESH_STRIDE, &[4.0, 6.0, 1.0][..], 2.0));
        assert!(m[3] >= 10.0, "silent for {} s", m[3]);
    }

    #[test]
    fn radio_links_list_every_up_pair_and_flag_the_cut_ones() {
        let (mut s, mut l) = (cut_world(), Vec::new());
        s.step();
        s.write_radio_links(&mut l);
        assert_eq!(l.len(), 21 * RADIO_LINK_STRIDE, "seven nodes, every pair up");
        assert!(l.chunks(RADIO_LINK_STRIDE).all(|r| r[4] == 3.0 && r[0] < r[1]));
        for _ in 0..250 { s.step(); }
        s.write_radio_links(&mut l);
        assert_eq!(l.chunks(RADIO_LINK_STRIDE).filter(|r| r[4] == 11.0).count(), 10, "each cut drone's links to the other five nodes");
        let mut ideal = Sim::new(Arc::new(test_ridges_bundle()), 1);
        ideal.step();
        ideal.write_radio_links(&mut l);
        assert!(l.is_empty());
    }

    #[test]
    fn the_station_drone_query_holds_the_last_heartbeat_not_the_drone() {
        let mut s = cut_world();
        // Drone 5 heartbeats at ticks ≡ 5 mod 10: its last before the cut is tick 195.
        for _ in 0..195 { s.step(); }
        let reported = s.drone(5).unwrap().kin.pos;
        for _ in 0..105 { s.step(); }
        let info = s.station_drone_info(5).unwrap();
        assert_eq!((info.contact, info.group, info.reported_tick, info.pos), (Contact::Silent, Some(5), 195, reported));
        let b = s.bundle();
        assert_eq!(info.footprint, query::footprint(&b.scenario.sensor, &b.terrain, &s.mission().grid, reported));
        assert!(!info.footprint.is_empty());
        assert_eq!(serde_json::to_value(&info).unwrap()["contact"], "Silent");
        assert!(s.station_drone_info(99).is_none());
    }
```
Run: `cargo test -p skein-engine -- frame::`. Expected: compile errors.

- [ ] **Step 2: Implement**

In `frame.rs` (import `skein_autonomy::station::Contact`, `skein_model::msg::NodeId` and
`std::collections::BTreeSet`), add the three constants, each documented as the contract above says:
`CONTACT_STRIDE = 7`, `RADIO_LINK_STRIDE = 5` and `MESH_STRIDE = 5`. Then:
```rust
    pub fn write_contact(&self, out: &mut Vec<f32>) {
        out.clear();
        let (now, contact, groups) = (self.tick(), self.contact_ticks(), self.state.station.silent_groups());
        for (id, e) in self.station_fleet() {
            let (origin, seq, kind) = e.held.map_or((-1.0, -1.0, 0.0), |h| {
                let (o, s) = self.operator_track_for(h.slot.track, h.pos).map_or((-1.0, -1.0), |t| (t.origin as f32, t.seq as f32));
                (o, s, if h.handover { 2.0 } else { 1.0 })
            });
            let silent = f32::from(u8::from(e.contact(now, contact) == Contact::Silent));
            out.extend_from_slice(&[*id as f32, silent, f32::from(activity_code(e.activity)), origin, seq, kind, groups.get(id).map_or(0.0, |g| *g as f32)]);
        }
    }

    pub fn write_radio_links(&self, out: &mut Vec<f32>) {
        out.clear();
        let Some(links) = self.radio().map(|c| c.links()) else { return };
        let r = &self.bundle().scenario.radio;
        for a in 0..links.nodes() {
            for b in a + 1..links.nodes() {
                let (ab, ba) = (links.up(a, b), links.up(b, a));
                if !ab && !ba { continue; }
                let (sab, sba) = (links.sinr_db(a, b, r), links.sinr_db(b, a, r));
                let weakest = match (ab, ba) { (true, true) => sab.min(sba), (true, false) => sab, _ => sba };
                let flags = u8::from(ab) | u8::from(ba) << 1 | u8::from(weakest < r.weak_below_db()) << 2 | u8::from(ab && ba && !links.linked(a, b)) << 3;
                out.extend_from_slice(&[a as f32, b as f32, sab as f32, sba as f32, f32::from(flags)]);
            }
        }
    }

    /// The `Mesh` row, from station knowledge only: it walks the fleet's ids from the scenario, not the
    /// drones' truth.
    pub fn write_mesh(&self, out: &mut Vec<f32>) {
        out.clear();
        let (now, contact, fleet, sc) = (self.tick(), self.contact_ticks(), self.station_fleet(), &self.bundle().scenario);
        let heard = fleet.values().filter(|e| e.contact(now, contact) == Contact::Heard).count();
        let groups: BTreeSet<NodeId> = self.state.station.silent_groups().values().copied().collect();
        let longest = (1..=sc.fleet.count).map(|id| fleet.get(&id).map_or(now, |e| now - e.reported_tick)).filter(|&a| a > contact).max().unwrap_or(0);
        out.extend_from_slice(&[heard as f32, sc.fleet.count as f32, groups.len() as f32, (longest as f64 * DT) as f32, sc.antenna_m(now) as f32]);
    }
```
In `write_fleet_picture`, dead-reckon for at most the contact time. Before the loop, take
`let hold_s = self.bundle().scenario.radio.contact_s;`, and use `let dr_s = age_s.min(hold_s);` in
the three position terms. The row still reports `age_s`.

In `query.rs`:
```rust
/// What the station last heard from one drone: the card of a drone out of contact (M2 spec §9, D12).
/// These are its last heartbeat's fields, never its live record.
/// - `held_track`: the operator track `held` matches, as the contact layer matches it.
/// - `footprint`: the cells its sensor could observe from the reported position.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct StationDroneInfo {
    pub id: NodeId, pub tick: u64, pub reported_tick: u64, pub contact: Contact, pub group: Option<NodeId>, pub pos: Vec3, pub vel: Vec3,
    pub activity: Activity, pub held: Option<Held>, pub held_track: Option<TrackId>, pub heard_station: Option<u64>, pub footprint: Vec<u32>,
}

impl Sim {
    pub fn station_drone_info(&self, id: NodeId) -> Option<StationDroneInfo> {
        let e = *self.station_fleet().get(&id)?;
        let b = self.bundle();
        Some(StationDroneInfo {
            id, tick: self.tick(), reported_tick: e.reported_tick, contact: e.contact(self.tick(), self.contact_ticks()),
            group: self.state.station.silent_groups().get(&id).copied(), pos: e.pos, vel: e.vel, activity: e.activity, held: e.held,
            held_track: e.held.and_then(|h| self.operator_track_for(h.slot.track, h.pos)), heard_station: e.heard_station,
            footprint: footprint(&b.scenario.sensor, &b.terrain, &self.mission().grid, e.pos),
        })
    }
}
```
In `crates/skein-wasm/src/lib.rs`, after `fleet_picture`, add four methods in its pattern:
- `contact()` → `write_contact`;
- `radioLinks()` → `write_radio_links`, documented as the Truth lens only;
- `mesh()` → `write_mesh`;
- `stationDroneJson(id)`, which mirrors `droneInfoJson` over `station_drone_info`.

Each doc comment names its stride or type. `frameStrides()` and its test stay as they are.

- [ ] **Step 3: Run, lint and commit**

```bash
cargo test --workspace
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
bash tools/metrics/summaries.sh --check
wasm-pack build crates/skein-wasm --release --target nodejs --out-dir pkg-node --out-name skein_wasm
git add crates/skein-engine/src/frame.rs crates/skein-engine/src/query.rs crates/skein-wasm/src/lib.rs
git commit -m "feat(engine): the contact, radio-link and mesh frame layers and the station's drone card, for the M2a UI (M2 §9)"
```

- [ ] **Step 4: Review.** A fresh `autonomy-reviewer`. It checks that the Picture layers read only
  station state (and the scenario), that `RADIO_LINK` is labeled Truth, and that nothing feeds back.

---

### Task 13: Valley Watch (radio), Cut Off, and paired arms

**Files:**
- Create: `scenarios/valley-watch-radio.json`, `scenarios/cut-off.json` and
  `scenarios/inputs/cut-off-parity.json`.
- Modify: `crates/skein-cli/src/{lib,main}.rs`, `tests/cli.rs`, `tools/parity/cases.txt` and
  `tools/metrics/cases.txt`.
- `docs/metrics/` gains `valley-watch-radio.json` and `cut-off.json`.

**Interfaces.**
- Consumes: Tasks 7–12.
- Produces:
  - `skein_cli::Arm { ideal, channel_radio, mast_off, cuts_off }`, with `Arm::{apply, name}`;
  - `RunSummary.{arm, channel}`;
  - the flags `--channel ideal|radio`, `--mast off` and `--cuts off` on `run`, `digest` and
    `check-custody`.

- [ ] **Step 1: The scenarios**

```bash
node -e '
const fs = require("fs");
const base = JSON.parse(fs.readFileSync("scenarios/valley-watch.json", "utf8"));
const write = (file, edit) => { const s = structuredClone(base); edit(s); fs.writeFileSync(file, JSON.stringify(s, null, 2) + "\n"); };
write("scenarios/valley-watch-radio.json", (s) => { s.name = "Valley Watch (radio) — Valley of Fire, NV"; s.channel = "radio"; s.mast = { height_m: 90, up_at_s: 0 }; });
write("scenarios/cut-off.json", (s) => {
  s.name = "Cut Off — Valley of Fire, NV"; s.duration_s = 720; s.channel = "radio"; s.mast = { height_m: 90, up_at_s: 0 };
  s.link_cuts = [{ nodes: Array.from({ length: 15 }, (_, i) => 36 + i), from_s: 300, to_s: 420 }];
});'
```
The cut group is drones 36–50 **by id**, the only choice stable across seeds until fleet groups
(R10). Create `scenarios/inputs/cut-off-parity.json`, the scripted order during the cut:
```json
[
  { "tick": 3300, "input": { "AddWatchArea": { "name": "East corridor", "priority": 2.0, "polygon": [
    { "e": 7000.0, "n": 4000.0 }, { "e": 8500.0, "n": 4000.0 }, { "e": 8500.0, "n": 5000.0 }, { "e": 7000.0, "n": 5000.0 }
  ] } } }
]
```
Append the new cases:
- `tools/parity/cases.txt`:
  - `valley-watch-radio scenarios/valley-watch-radio.json 1 12000 scenarios/inputs/valley-watch-parity.json`
  - `cut-off scenarios/cut-off.json 1 7200 scenarios/inputs/cut-off-parity.json`
- `tools/metrics/cases.txt`:
  - `valley-watch-radio scenarios/valley-watch-radio.json 1`
  - `cut-off scenarios/cut-off.json 1`

- [ ] **Step 2: Write the failing tests** (`crates/skein-cli/tests/cli.rs`)

Import `skein_cli::Arm`, `skein_engine::scenario::{ChannelKind, LinkCut}` and
`skein_engine::testworld::radio_crossing_bundle`, then add:
```rust
fn cut_world() -> skein_engine::ScenarioBundle { radio_crossing_bundle(vec![LinkCut { nodes: vec![5, 6], from_s: 20.0, to_s: 50.0 }]) }

#[test]
fn the_radio_scenarios_are_valley_watch_with_their_radio_sections() {
    let dir = repo().join("scenarios");
    let base = load_bundle(&dir.join("valley-watch.json")).unwrap().scenario;
    for (file, duration_s, cuts) in [("valley-watch-radio.json", 1200.0, 0), ("cut-off.json", 720.0, 1)] {
        let s = load_bundle(&dir.join(file)).unwrap().scenario;
        assert_eq!((s.channel, s.mast.unwrap().height_m, s.duration_s, s.link_cuts.len()), (ChannelKind::Radio, 90.0, duration_s, cuts));
        assert_eq!((&s.areas, &s.fleet, &s.vehicles, s.ground_station), (&base.areas, &base.fleet, &base.vehicles, base.ground_station));
    }
}

#[test]
fn an_arm_switches_only_its_sections_and_stays_valid() {
    let ideal = Arm { ideal: true, ..Arm::default() }.apply(&cut_world()).unwrap().scenario;
    assert_eq!((ideal.channel, ideal.mast, ideal.link_cuts.len()), (ChannelKind::Ideal, None, 0));
    let uncut = Arm { cuts_off: true, ..Arm::default() }.apply(&cut_world()).unwrap().scenario;
    assert_eq!((uncut.channel, uncut.link_cuts.len()), (ChannelKind::Radio, 0));
    assert_eq!(Arm { channel_radio: true, ..Arm::default() }.apply(&test_ridges_bundle()).unwrap().scenario.channel, ChannelKind::Radio);
    assert_eq!((Arm::default().name(), Arm { ideal: true, ..Arm::default() }.name().as_deref()), (None, Some("ideal")));
}

#[test]
fn a_radio_run_reports_its_channel() {
    let s = run(Arc::new(cut_world()), 1, 600, &[]).unwrap();
    let ch = s.channel.as_ref().unwrap();
    assert!(ch.unreachable > 0 && ch.max_hops >= 1);
    assert!(serde_json::to_value(&s).unwrap()["evaluation"]["mesh_contact"].is_f64());
    assert!(serde_json::to_value(run(Arc::new(test_ridges_bundle()), 1, 10, &[]).unwrap()).unwrap().get("channel").is_none());
}
```

- [ ] **Step 3: Implement** (`crates/skein-cli/src/lib.rs`)

```rust
/// A paired arm of a scenario (M2 spec §13): the same scenario and seeds, differing only in the
/// sections it switches.
/// - `ideal` drops the radio, the mast and the cuts.
/// - `channel_radio` switches the radio on, keeping the scenario's own sections.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Arm { pub ideal: bool, pub channel_radio: bool, pub mast_off: bool, pub cuts_off: bool }

impl Arm {
    pub fn apply(&self, bundle: &ScenarioBundle) -> Result<ScenarioBundle, CliError> {
        let mut b = bundle.clone();
        let s = &mut b.scenario;
        if self.ideal { (s.channel, s.mast) = (ChannelKind::Ideal, None); s.link_cuts.clear(); }
        if self.channel_radio { s.channel = ChannelKind::Radio; }
        if self.mast_off { s.mast = None; }
        if self.cuts_off { s.link_cuts.clear(); }
        b.validate().map_err(|e| CliError(e.to_string()))?;
        Ok(b)
    }

    /// How a summary names the arm; `None` for the scenario as written.
    pub fn name(&self) -> Option<String> {
        let on = [(self.ideal, "ideal"), (self.channel_radio, "radio"), (self.mast_off, "mast off"), (self.cuts_off, "cuts off")];
        let parts: Vec<&str> = on.into_iter().filter_map(|(on, name)| on.then_some(name)).collect();
        (!parts.is_empty()).then(|| parts.join(", "))
    }
}
```
`RunSummary` gains two fields, each skipped when `None`:
- `pub arm: Option<String>`;
- `pub channel: Option<ChannelStats>`, the radio's delivery figures (§13).

`run` sets `arm: None` and `channel: sim.radio().map(|c| c.stats().clone())`. In `main.rs`:
```rust
fn arm(flags: &Flags) -> Result<Arm, CliError> {
    let off = |key: &str| match flags.get(key) { None => Ok(false), Some("off") => Ok(true), Some(v) => Err(CliError(format!("--{key} takes off, found {v}"))) };
    let (ideal, channel_radio) = match flags.get("channel") {
        None => (false, false),
        Some("ideal") => (true, false),
        Some("radio") => (false, true),
        Some(v) => return Err(CliError(format!("--channel takes ideal or radio, found {v}"))),
    };
    Ok(Arm { ideal, channel_radio, mast_off: off("mast")?, cuts_off: off("cuts")? })
}
```
`run`, `digest` and `check-custody` accept `channel`, `mast` and `cuts`, and build
`Arc::new(arm.apply(&load_bundle(…)?)?)`. `run` also sets `summary.arm = arm.name()`. `USAGE` notes
`[--channel ideal|radio] [--mast off] [--cuts off]` on the three.

- [ ] **Step 4: Test, regenerate, prove nothing else moved, and run parity**

```bash
cargo test --workspace
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before
bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics
bash tools/parity/parity.sh
```
Expected:
- `unchanged: 6 summaries, every figure but none`, with the two new summaries written;
- parity passes all eight cases, and Cut Off resumes at tick 3,600, inside its cut.

- [ ] **Step 5: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add scenarios/valley-watch-radio.json scenarios/cut-off.json scenarios/inputs/cut-off-parity.json crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs \
  crates/skein-cli/tests/cli.rs tools/parity/cases.txt tools/metrics/cases.txt docs/metrics/valley-watch-radio.json docs/metrics/cut-off.json
git commit -m "feat(scenarios): Valley Watch (radio) and Cut Off, with paired channel, mast and cut arms (M2 §14)"
```

---

### Task 14: The contact gate: `check-contact`

**Files:**
- Modify: `crates/skein-cli/src/{lib,main}.rs`, `tests/cli.rs`, `crates/skein-engine/src/lib.rs` and
  `.github/workflows/ci.yml`.
- Create: `docs/perf/m2a/check-contact.json`.

**Interfaces.**
- Consumes: Tasks 10 and 13.
- Produces: `skein_cli::{check_contact, ContactCheck, SeedContact, CONTACT_BOUND_S}`, and
  `skein check-contact --scenario FILE --seeds N`.

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn check_contact_passes_when_a_cut_pair_falls_silent_and_is_heard_again() {
    let mut b = cut_world();
    b.scenario.duration_s = 60.0;
    let c = check_contact(&Arc::new(b), 2).unwrap();
    assert!(c.passed, "{c:?}");
    for s in &c.seeds { assert!(s.stayed_silent && s.silent_after_s <= 5.1 && s.heard_again_s.is_some_and(|h| h <= 1.2), "{s:?}"); }
    assert!(check_contact(&Arc::new(crossing_bundle()), 1).is_err(), "it needs a cut");
}
```

- [ ] **Step 2: Implement**

`skein-cli` has no `skein-autonomy` dependency, so `skein-engine/src/lib.rs` re-exports
`pub use skein_autonomy::{HEARTBEAT_PERIOD_TICKS, station::Contact};`.

In `crates/skein-cli/src/lib.rs`, import:
- `skein_engine::{Contact, HEARTBEAT_PERIOD_TICKS}` and `skein_engine::scenario::tick_of`;
- `skein_model::params::TrackingParams` and `skein_model::msg::NodeId`.

`GROUND_STATION` is already imported (Task 4). Then:
```rust
/// Cut drones must be heard again within this long after their cut ends: the M2a engine's gate.
pub const CONTACT_BOUND_S: f64 = 5.0;

/// One seed of `check-contact`. Over the cut drones, the longest:
/// - `silent_after_s`: from its cut's start until the station marks it silent;
/// - `heard_again_s`: from its cut's end until the station hears it again, or `None` if one never is.
///
/// `other_silent_s` counts the drone-seconds silent outside any active cut, after the first second of
/// heartbeats.
#[derive(Debug, PartialEq, Serialize)]
pub struct SeedContact { pub seed: u64, pub silent_after_s: f64, pub stayed_silent: bool, pub heard_again_s: Option<f64>, pub other_silent_s: f64, pub max_hops: u32, pub lost_to_error: u64 }

/// `skein check-contact`. Every scripted cut must silence its drones at the station within
/// `contact_s` and keep them silent until it ends, and the station must hear them again within
/// `CONTACT_BOUND_S`.
#[derive(Debug, PartialEq, Serialize)]
pub struct ContactCheck { pub scenario: String, pub contact_s: f64, pub bound_s: f64, pub seeds: Vec<SeedContact>, pub passed: bool }

pub fn check_contact(bundle: &Arc<ScenarioBundle>, seeds: u64) -> Result<ContactCheck, CliError> {
    let sc = &bundle.scenario;
    if sc.link_cuts.is_empty() { return Err(CliError(format!("{}: check-contact needs a scenario with link cuts", sc.name))); }
    let contact = TrackingParams::ticks(sc.radio.contact_s, DT);
    let last = sc.link_cuts.iter().map(|c| tick_of(c.to_s)).max().unwrap_or(0) + tick_of(CONTACT_BOUND_S) + 1;
    let ticks = last.min(bundle.duration_ticks());
    // Every (cut, drone) pair, with each cut's window in ticks.
    let members: Vec<(u64, u64, NodeId)> = sc.link_cuts.iter()
        .flat_map(|c| c.nodes.iter().filter(|&&n| n != GROUND_STATION).map(move |&n| (tick_of(c.from_s), tick_of(c.to_s), n))).collect();
    let list: Vec<u64> = (1..=seeds).collect();
    let results = per_seed(&list, |seed| {
        let mut sim = Sim::new(Arc::clone(bundle), seed);
        let (mut first_silent, mut first_heard) = (vec![None; members.len()], vec![None; members.len()]);
        let (mut stayed, mut other_silent) = (true, 0u64);
        for _ in 0..ticks {
            sim.step();
            let t = sim.tick();
            let silent = |id: NodeId| sim.station_fleet().get(&id).is_none_or(|e| e.contact(t, contact) == Contact::Silent);
            for (m, &(from, to, id)) in members.iter().enumerate() {
                if t >= from && t < to && silent(id) && first_silent[m].is_none() { first_silent[m] = Some(t - from); }
                if t >= from + contact && t < to && !silent(id) { stayed = false; }
                if t >= to && !silent(id) && first_heard[m].is_none() { first_heard[m] = Some(t - to); }
            }
            if t > contact + HEARTBEAT_PERIOD_TICKS {
                let cut_now = |id: NodeId| sc.link_cuts.iter().any(|c| c.active(t) && c.nodes.contains(&id));
                other_silent += (1..=sc.fleet.count).filter(|&id| !cut_now(id) && silent(id)).count() as u64;
            }
        }
        let secs = |ticks: u64| ticks as f64 * DT;
        let stats = sim.radio().map(|c| c.stats().clone()).unwrap_or_default();
        SeedContact {
            seed,
            silent_after_s: secs(first_silent.iter().map(|s| s.unwrap_or(u64::MAX / 2)).max().unwrap_or(0)),
            stayed_silent: stayed && first_silent.iter().all(Option::is_some),
            heard_again_s: first_heard.iter().copied().collect::<Option<Vec<u64>>>().map(|v| secs(v.into_iter().max().unwrap_or(0))),
            other_silent_s: secs(other_silent), max_hops: stats.max_hops, lost_to_error: stats.lost_to_error,
        }
    });
    let passed = results.iter().all(|s| s.stayed_silent && s.silent_after_s <= sc.radio.contact_s + 0.1 && s.heard_again_s.is_some_and(|h| h <= CONTACT_BOUND_S));
    Ok(ContactCheck { scenario: sc.name.clone(), contact_s: sc.radio.contact_s, bound_s: CONTACT_BOUND_S, seeds: results, passed })
}
```
In `main.rs`, `USAGE` gains `  check-contact --scenario FILE --seeds N`:
```rust
        "check-contact" => {
            flags.accept(command, &["scenario", "seeds"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let c = check_contact(&bundle, flags.number("seeds", 20u64)?)?;
            emit(to_json(&c), None)?;
            if !c.passed { return Err(CliError(format!("a cut drone did not fall silent within {} s, stay silent, or come back within {} s", c.contact_s, c.bound_s))); }
            Ok(())
        }
```
In `.github/workflows/ci.yml`'s `parity` job, after the Valley Watch custody step:
```yaml
      - name: Cut Off, 20 seeds (M2a engine gate)
        run: ./target/release/skein check-contact --scenario scenarios/cut-off.json --seeds 20
```

- [ ] **Step 3: Run the gate, lint and commit**

```bash
cargo test --workspace && cargo build --release -p skein-cli
./target/release/skein check-contact --scenario scenarios/cut-off.json --seeds 20 > docs/perf/m2a/check-contact.json
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
bash tools/metrics/summaries.sh --check
git add crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs crates/skein-cli/tests/cli.rs crates/skein-engine/src/lib.rs .github/workflows/ci.yml docs/perf/m2a/check-contact.json
git commit -m "feat(cli): check-contact gates Cut Off: silent within 5 s of the cut, heard again within 5 s of the heal"
```
If a seed fails, **stop and report its row**. The gate is never relaxed to pass.

- [ ] **Step 4: Review.** A fresh `autonomy-reviewer` on Tasks 13–14. It checks that the arms are
  paired, that the gate uses the station's own rule, and that CI runs the gate.

---

### Task 15: Evidence: custody over time, and the budgets

**Files:**
- Modify: `crates/skein-cli/src/{lib,main}.rs`, `tests/cli.rs` and `tools/metrics/summaries.sh`.
- Create: `docs/metrics/cut-off-custody.{json,svg}` and `docs/perf/m2a/{wasm-tick,bench,arms}.json`.

**Interfaces.**
- Consumes: Tasks 11 and 13.
- Produces: `skein_cli::{custody_series, custody_svg, CustodySeries, SeriesArm}`, and
  `skein custody-series --scenario FILE --seed N --out FILE [--svg FILE]`.

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn the_custody_chart_draws_each_arm_and_shades_each_cut() {
    let mut b = cut_world();
    b.scenario.duration_s = 60.0;
    let s = custody_series(&Arc::new(b), 1).unwrap();
    assert_eq!(s.arms.iter().map(|a| a.arm.as_str()).collect::<Vec<_>>(), vec!["ideal channel", "radio, as scripted"]);
    assert_eq!(s.windows_s, vec![[20.0, 50.0]]);
    let svg = custody_svg(&s);
    assert!(svg.starts_with("<svg") && svg.trim_end().ends_with("</svg>"));
    assert_eq!(svg.matches("link cut").count(), 1);
    let lines: Vec<&str> = svg.lines().filter(|l| l.starts_with("<polyline")).collect();
    assert_eq!(lines.len(), 2);
    for (line, arm) in lines.iter().zip(&s.arms) {
        let points = line.split("points=\"").nth(1).unwrap().split('"').next().unwrap();
        assert_eq!(points.split(' ').count(), arm.custody_by_10s.len(), "one point per 10 s bin");
    }
}
```

- [ ] **Step 2: Implement** (`crates/skein-cli/src/lib.rs`; import `skein_engine::evaluator::SERIES_BIN_TICKS`)

```rust
/// One arm's custody over time.
#[derive(Debug, Serialize)]
pub struct SeriesArm { pub arm: String, pub custody_fraction: f64, pub custody_by_10s: Vec<f64> }

/// Custody over time for a scenario and its ideal arm, on one seed: M2 spec §13's evidence figure, in
/// M2a with a link cut. `windows_s` holds the scripted windows.
#[derive(Debug, Serialize)]
pub struct CustodySeries { pub scenario: String, pub seed: u64, pub bin_s: f64, pub windows_s: Vec<[f64; 2]>, pub arms: Vec<SeriesArm> }

pub fn custody_series(bundle: &Arc<ScenarioBundle>, seed: u64) -> Result<CustodySeries, CliError> {
    let arms = [("ideal channel", Arm { ideal: true, ..Arm::default() }), ("radio, as scripted", Arm::default())];
    let bundles = arms.iter().map(|(_, a)| a.apply(bundle).map(Arc::new)).collect::<Result<Vec<_>, _>>()?;
    let runs = per_seed(&[0, 1], |k| {
        let b = &bundles[k as usize];
        let mut sim = Sim::new(Arc::clone(b), seed);
        for _ in 0..b.duration_ticks() { sim.step(); }
        sim.evaluation()
    });
    Ok(CustodySeries {
        scenario: bundle.scenario.name.clone(), seed, bin_s: SERIES_BIN_TICKS as f64 * DT,
        windows_s: bundle.scenario.link_cuts.iter().map(|c| [c.from_s, c.to_s]).collect(),
        arms: arms.iter().zip(runs).map(|((name, _), e)| SeriesArm { arm: (*name).to_owned(), custody_fraction: e.custody_fraction, custody_by_10s: e.custody_by_10s }).collect(),
    })
}

fn xml(text: &str) -> String { text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;") }

/// Custody over time as an SVG line chart, drawn without a plotting library (M2 spec §2): each arm's
/// share of vehicles held per 10 s, with each scripted window shaded.
pub fn custody_svg(s: &CustodySeries) -> String {
    const W: f64 = 720.0;
    const H: f64 = 300.0;
    const X0: f64 = 56.0;
    const X1: f64 = 700.0;
    const Y0: f64 = 36.0;
    const Y1: f64 = 250.0;
    let span = s.arms.iter().map(|a| a.custody_by_10s.len()).max().unwrap_or(1).max(1) as f64 * s.bin_s;
    let x = |t: f64| X0 + (X1 - X0) * t / span;
    let y = |c: f64| Y1 - (Y1 - Y0) * c;
    let mut out = format!(concat!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {W} {H}\" width=\"{W}\" height=\"{H}\" ",
        "font-family=\"IBM Plex Sans, Arial, sans-serif\" font-size=\"12\" fill=\"#1f2933\">\n",
        "<rect width=\"{W}\" height=\"{H}\" fill=\"#ffffff\"/>\n",
        "<text x=\"{X0}\" y=\"20\" font-weight=\"600\">Custody over time · {name} · seed {seed}</text>\n"),
        W = W, H = H, X0 = X0, name = xml(&s.scenario), seed = s.seed);
    for [a, b] in &s.windows_s {
        out += &format!("<rect x=\"{:.1}\" y=\"{Y0}\" width=\"{:.1}\" height=\"{:.1}\" fill=\"#8593a1\" fill-opacity=\"0.25\"/>\n", x(*a), x(*b) - x(*a), Y1 - Y0);
        out += &format!("<text x=\"{:.1}\" y=\"{:.1}\" fill=\"#4a5561\">link cut</text>\n", x(*a) + 4.0, Y0 + 14.0);
    }
    for c in [0.0, 0.5, 1.0] {
        out += &format!("<line x1=\"{X0}\" x2=\"{X1}\" y1=\"{:.1}\" y2=\"{:.1}\" stroke=\"#d5dae0\" stroke-width=\"1.5\"/>\n", y(c), y(c));
        out += &format!("<text x=\"{:.1}\" y=\"{:.1}\" text-anchor=\"end\">{c}</text>\n", X0 - 6.0, y(c) + 4.0);
    }
    for secs in (0..=span as u64).step_by(120) {
        out += &format!("<text x=\"{:.1}\" y=\"{:.1}\" text-anchor=\"middle\">{}:{:02}</text>\n", x(secs as f64), Y1 + 18.0, secs / 60, secs % 60);
    }
    let styles = [("#8593a1", " stroke-dasharray=\"6 4\""), ("#1f4e8c", "")];
    for (k, (arm, (color, dash))) in s.arms.iter().zip(styles).enumerate() {
        let points: Vec<String> = arm.custody_by_10s.iter().enumerate().map(|(i, c)| format!("{:.1},{:.1}", x((i as f64 + 0.5) * s.bin_s), y(*c))).collect();
        out += &format!("<polyline fill=\"none\" stroke=\"{color}\" stroke-width=\"2\"{dash} points=\"{}\"/>\n", points.join(" "));
        let ly = H - 30.0 + 16.0 * k as f64;
        out += &format!("<line x1=\"{:.1}\" x2=\"{:.1}\" y1=\"{ly:.1}\" y2=\"{ly:.1}\" stroke=\"{color}\" stroke-width=\"2\"{dash}/>\n", X1 - 230.0, X1 - 200.0);
        out += &format!("<text x=\"{:.1}\" y=\"{:.1}\">{} · mean {:.3}</text>\n", X1 - 194.0, ly + 4.0, xml(&arm.arm), arm.custody_fraction);
    }
    out + "</svg>\n"
}
```
In `main.rs`, `USAGE` gains `  custody-series --scenario FILE --seed N --out FILE [--svg FILE]`:
```rust
        "custody-series" => {
            flags.accept(command, &["scenario", "seed", "out", "svg"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let series = custody_series(&bundle, flags.number("seed", 1u64)?)?;
            emit(to_json(&series), Some(flags.required("out")?))?;
            match flags.get("svg") { Some(path) => std::fs::write(path, custody_svg(&series)).map_err(|e| CliError(format!("{path}: {e}"))), None => Ok(()) }
        }
```
In `tools/metrics/summaries.sh`, before `if [ "$cases" -eq 0 ]`:
```bash
# The custody-over-time figure (M2 spec §13): Cut Off, ideal channel against radio with its cut.
./target/release/skein custody-series --scenario scenarios/cut-off.json --seed 1 --out "$out/cut-off-custody.json" --svg "$out/cut-off-custody.svg"
if [ "$out" != docs/metrics ]; then
  for f in cut-off-custody.json cut-off-custody.svg; do
    if ! cmp -s "$out/$f" "docs/metrics/$f"; then echo "docs/metrics/$f is out of date: run bash tools/metrics/summaries.sh and commit it" >&2; stale=1; fi
  done
fi
```

- [ ] **Step 3: Generate the evidence**

```bash
cargo test --workspace
bash tools/metrics/summaries.sh && bash tools/metrics/summaries.sh --check
git diff --exit-code -- docs/metrics ':!docs/metrics/cut-off-custody.*'
bash tools/parity/parity.sh
S=./target/release/skein
for s in valley-watch-radio cut-off valley-watch; do node tools/perf/wasm-tick.mjs scenarios/$s.json > target/wt-$s.json; done
node -e 'const fs=require("fs"); fs.writeFileSync("docs/perf/m2a/wasm-tick.json", JSON.stringify(["valley-watch-radio","cut-off","valley-watch"].map(k=>JSON.parse(fs.readFileSync(`target/wt-${k}.json`,"utf8"))), null, 2)+"\n")'
$S bench --scenario scenarios/valley-watch-radio.json --ticks 2000 > target/b1.json
$S bench --scenario scenarios/valley-watch-radio.json --ticks 300 --drones 200 > target/b2.json
$S bench --scenario scenarios/valley-watch-radio.json --ticks 100 --drones 500 > target/b3.json
node -e 'const fs=require("fs"); fs.writeFileSync("docs/perf/m2a/bench.json", JSON.stringify([1,2,3].map(k=>JSON.parse(fs.readFileSync(`target/b${k}.json`,"utf8"))), null, 2)+"\n")'
$S run --scenario scenarios/valley-watch-radio.json --seed 1 --mast off > target/vwr-mast-off.json
$S check-custody --scenario scenarios/cut-off.json --seeds 20 --min 0 > target/cut-radio.json
$S check-custody --scenario scenarios/cut-off.json --seeds 20 --min 0 --channel ideal > target/cut-ideal.json
$S check-custody --scenario scenarios/cut-off.json --seeds 20 --min 0 --cuts off > target/cut-uncut.json
node -e '
const fs=require("fs"); const r=(f)=>JSON.parse(fs.readFileSync(f,"utf8"));
const up=r("docs/metrics/valley-watch-radio.json").evaluation, off=r("target/vwr-mast-off.json").evaluation;
const churn=(c)=>["transfers","flips","chains"].reduce((o,k)=>({ ...o, [k]: c.seeds.reduce((s,x)=>s+x.churn[k],0) }),{});
fs.writeFileSync("docs/perf/m2a/arms.json", JSON.stringify({
  valley_watch_radio: { mesh_contact: { mast_up: up.mesh_contact, mast_off: off.mesh_contact }, picture_age: { mast_up: up.picture_age, mast_off: off.picture_age } },
  cut_off_20_seeds: Object.fromEntries([["ideal","target/cut-ideal.json"],["radio_no_cut","target/cut-uncut.json"],["radio_with_cut","target/cut-radio.json"]]
    .map(([k,f])=>[k, { custody: r(f).mean, churn: churn(r(f)) }])),
}, null, 2)+"\n")'
```
- **The gate.** Valley Watch (radio)'s `meanTickMs` in `docs/perf/m2a/wasm-tick.json` must be ≤ 3.0;
  otherwise **stop and report**.
- The 200- and 500-drone rows are the scale probe: reported, not gated.
- Headed Chromium at 16×, and the slowest tick (D10), need `web/`. They are the UI part's
  measurement.
- Open `docs/metrics/cut-off-custody.svg` in a browser before committing: the lines, the shaded cut,
  the axes and the legend must be legible and must not overlap. Move the legend if it covers a line,
  keeping the test's counts.

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs crates/skein-cli/tests/cli.rs tools/metrics/summaries.sh docs/metrics/cut-off-custody.json \
  docs/metrics/cut-off-custody.svg docs/perf/m2a/wasm-tick.json docs/perf/m2a/bench.json docs/perf/m2a/arms.json
git commit -m "feat(cli): custody over time with a link cut, ideal against radio, as committed JSON and SVG; M2a budgets measured"
```

---

### Task 16: Close-out: gates, release note, study notes, roadmap

**Files:** Create `docs/releases/m2a-radio-engine.md` and `docs/study/m2a-radio.md`. Modify
`docs/study/m1-custody.md`, `docs/roadmap.md` and `CLAUDE.md`.

- [ ] **Step 1: Every gate, from clean**

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh && bash tools/metrics/summaries.sh --check
S=./target/release/skein
$S handoff --scenario scenarios/ridge-handoff.json --seeds 100
$S check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-after.json
node tools/metrics/same-custody.mjs docs/perf/m2a/custody-keep.json target/custody-after.json
$S check-contact --scenario scenarios/cut-off.json --seeds 20
cd web && npm ci && npm run wasm && npm test && npm run build && npm run smoke; cd ..
```
The web suite runs unchanged and must pass. The engine it loads has changed: custodians keep
station, and silent drones hold still. The preview uses port 5190. If it is busy, report it; never
stop a process you did not start.

- [ ] **Step 2: The release note, `docs/releases/m2a-radio-engine.md`** (one page)

1. **Headline.** "Links follow the terrain: a scripted cut splits the mesh, the station marks the cut
   group silent within X s and hears it again within Y s of the heal." X and Y are the worst over 20
   seeds (`check-contact.json`). Add one sentence on what the UI part will show.
2. **Custody first (OD17a).**
   - The churn metrics' definitions, keyed by operator track.
   - `keep-station.json`'s before and after: transfers, flips, chains and custody on Valley Watch;
     Ridge Handoff's pass rate and handoffs (100 and 1,000 seeds); the tall ridge (100 and 1,000).
   - The re-framing, "hand off when you must": a custodian that can follow its vehicle over the
     ridge does, and the in-view gate still holds.
   - Why the hysteresis, continuity and cooldown levers were rejected (the investigation's §5).
3. **What landed:** one bullet per task group.
4. **The model and its lock:** `bench-links`, native and WASM, and the rule that held.
5. **Metrics:** a table, every figure from a committed file:
   - coverage, 2 m against 90 m (D2, measured), line of sight, and disagreement;
   - Valley Watch (radio): mesh contact and picture age with the mast up and off, the most hops, and
     the receptions lost;
   - Cut Off: `check-contact`'s worst rows, and `arms.json`'s custody and churn for ideal, uncut and
     cut;
   - the figure, `../metrics/cut-off-custody.svg`;
   - the WASM tick and snapshot bytes, and the scale probe.
6. **The ideal channel.** Figures stayed byte-equal across every layout change (`unchanged.mjs`).
   The ideal gate's result was identical after each of Tasks 5, 6, 10 and 11 (`same-custody.mjs`, on
   Task 2's baseline).
7. **Reviews:**
   - each `autonomy-reviewer` run, including Task 2's gate;
   - the Codex cross-model review (OD16);
   - dispositions;
   - R7's ruling on `StationView`'s antenna height.
8. **Honest limits:**
   - §3.6's simplifications that apply;
   - Cut Off's order pends until M2c;
   - the cut group is by id;
   - Far Valleys and D2's headline are the UI part's;
   - CI grows by about 3 minutes in the parity job and 1 minute in the rust job;
   - the laptop and phone rows: the owner's decision (OD5), not measured.
9. **Carried forward:**
   - to the UI part: the strides and fixtures, Far Valleys, fleet groups, and headed Chromium (D10);
   - to M2b: the jammer probe, `Stream::RadioMeasure`, and the RADIO_LINK bridge flag;
   - the merge coordination with M1.5b.

- [ ] **Step 3: The study notes**

`docs/study/m2a-radio.md`, modeled on `docs/study/m1a-sense-and-track.md`:
1. **The idea:**
   - the radios route;
   - physics decides links, the channel delivers to the component, and autonomy never forwards;
   - the ideal channel stays.
2. **Custody first:**
   - why custodians hovered, and how their bids decayed through the 1.155 band;
   - keep-station, flown at `max_speed` (speed matching left for a measured refinement);
   - the churn metrics;
   - "hand off when you must";
   - why stickier bids were rejected.
3. **Key equations:**
   - the link budget; FSPL at 1 km;
   - ν and J(ν), with the 30 m ridge worked to 23.5 dB;
   - the bulge;
   - SINR, the 13 / 11 dB hysteresis, and the packet-error ramp;
   - L_max = 27 + 2 + 2 + 102 − 13 = 120 dB.
4. **Tuning:** the defaults and their anchors, and the lock.
5. **One tick of the channel:**
   - the stagger and the lag bound;
   - the cull, and lever 3's forced-down case;
   - directed states, cuts, components and trees;
   - the shared loss;
   - sorted inboxes.
6. **Determinism:**
   - the cache as state, and the memo not;
   - one draw per (message, receiver) keeps arms paired;
   - parity resumes inside the cut.
7. **Measured results.**
8. **Limits**, and the stronger models (§3.6).
9. **Interview questions, each answered in 3–6 sentences:**
   - Derive the drone-to-drone budget and its range.
   - Why the knife-edge?
   - Why no shadowing draw per refresh?
   - Why deliver to the component?
   - What does hysteresis prevent?
   - How do you keep a staggered cache deterministic across native, WASM and a snapshot?
   - Why key the draw by (message, receiver)?
   - What breaks at 500 drones?
   - How does the station know a drone is silent, and why group by predicted links?
   - Was the custody churn a bug, and why keep-station rather than a bigger margin?
10. **Try it:** the commands, and `?scenario=/cut-off.json`.

In `docs/study/m1-custody.md`, Q11 and Q14 each gain a one-line pointer: "Measured and answered in
M2a: `docs/perf/m2a/custody-churn-investigation.md` and `docs/study/m2a-radio.md` §2." Their answers
said hysteresis "keeps it stable in practice" and that the cost was unknown.

- [ ] **Step 4: The roadmap and `CLAUDE.md`**

In `docs/roadmap.md`:
- The status line adds "M2a's engine part landed on `m2a-engine` (2026-09-30): keep-station custody,
  the radio channel, partitions and the station's contact knowledge. Its UI part follows M1.5c."
- The M2 row reads "M2a engine landed; the UI parts follow M1.5 (OD14)".
- Moment 2's row notes the re-framing, "hand off when you must" (OD17a).
- The links gain the plan, the release note and the study note.
- "Then: M2 Contested" becomes §14's *Slice order, demo-first*: one line per slice, with the
  engine–UI split.
- The owner decisions record OD14, OD16, OD17a, OD18 and OD19.
- The carried item "Custody churn" is closed, with its finding.
- The laptop and phone rows read "the owner's decision (OD5): not measured".

In `CLAUDE.md`'s Commands, after `check-custody`:
```text
- `./target/release/skein check-contact --scenario scenarios/cut-off.json --seeds 20` — Cut Off's silence and recovery
- `./target/release/skein bench-links --scenario scenarios/valley-watch.json` and `node tools/perf/bench-links.mjs scenarios/valley-watch.json` — link-budget cost (after parity)
```

- [ ] **Step 5: Commit**

```bash
git add docs/releases/m2a-radio-engine.md docs/study/m2a-radio.md docs/study/m1-custody.md docs/roadmap.md CLAUDE.md
git commit -m "docs: M2a engine release note, study notes and roadmap"
```

---

## Self-review against the spec

| Requirement | Where |
|---|---|
| OD17a: keep-station before any baseline, gated by `autonomy-reviewer`; summaries regenerated with what moves stated; Ridge Handoff ≥ 95 %; the tall ridge re-measured; the re-framing explained | Task 2; the notes in Task 16 |
| Churn metrics per operator track: flips, chains, sub-second and same-tick wins, `rapid`, per held vehicle-minute (the pre-flight's M5) | Task 1 |
| §3.2: FSPL on the slant distance, ν on the horizontal, the bulge, J(ν), the nearest-sample profile; the reference values | Task 3 |
| §3.3: parameters and the mast | Tasks 3, 7, 8 |
| §3.4: the cache, stagger, cull, hysteresis, cuts, components, trees, draws, sorted inboxes | Tasks 5, 8, 9 |
| §3.5: `bench-links`, the rule and its levers (lever 3 forced down) | Task 4 (the jammer probe goes to M2b) |
| §4.1: `(from, seq)`; the heartbeat fields; the station's 1 Hz heartbeat (D4) | Tasks 5, 6 |
| §7.2 and §9: heard and silent; the dead-reckoning hold; the display groups; the `Mesh` readout; the frozen card with its footprint (D12); the mast state | Tasks 10, 12 (data); the UI part draws them |
| §9: activity and links from heartbeats; the Comms layer in Truth (D1) | Tasks 6, 12; the UI part |
| §10: `seq`, the heartbeat fields, `StationView.radio`; no truth in a view | Tasks 5, 6, 10 (R7) |
| §11: arithmetic, streams, order, state, the memo outside the snapshot, the format | Tasks 1, 5, 8–10 |
| §11: parity with a resume inside the cut; the cross-model review (OD16) | Tasks 9, 13, 16 |
| §12: WASM tick ≤ 3 ms; the scale probe | Task 15 |
| §13: picture age, mesh contact with the mast up and off, coverage, custody over time as an SVG | Tasks 4, 11, 15 |
| §14 M2a exit: the lock; the unit tests; the notes | Tasks 3–4, 8–9, 16 |
| §14 M2a exit: Far Valleys; the poison and readability tests | The UI part (OD18) |
| The pre-flight's H1–H2, M1–M8 and the cheap lows | Global Constraints and Tasks 3, 4, 6, 9, 12, 13, 15, 16 |

**Placeholder scan.** Only measured values are open. Each has the command that produces it, the
committed file that holds it, and, where a rule acts on it, the rule: keep-station's gates, the lock,
the tick gate and the contact gate.

**Type consistency.** The names hold across tasks:
- `Churn` and `ChurnSummary`;
- `RadioParams`, `LinkCache`, `RadioChannel`, `Air` and `ChannelStats`;
- `Contact`, `silent_groups` and `StationDroneInfo`;
- the three strides, `Arm` and `CustodySeries`.

`NodeId` is `u32`, and the cache indexes nodes as `usize`.
