# M2c Heal (engine) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal.** The engine half of M2c Heal (M2 spec §14, *Slice order, demo-first*): the mesh heals by itself.
- An operator order reaches every drone once its partition heals: the version rule (D21), intent anti-entropy with the
  re-send backoff (D17), the station's 10 s re-broadcast, and the station's receipt (who holds each version).
- Coverage heals too: each drone sends a slice of its grid once a second (§4.3).
- A cut-off drone climbs to relay (§7.4), and the station releases climbed drones one at a time, each only if its own
  link holds (§7.3's checks for climbers).
- Stranded, a canyon subteam cut off by a jammer that stays on, built from fleet groups.

The evidence is headless:
- `check-intent` gates intent delivery on Cut Off, seeds 1–34 (§13, D18), with the old M2b exit criterion's coverage
  agreement after the heal;
- `check-reconnect` gates time to reconnect on Stranded's climb arm, seeds 1–100, paired against no help (§13, D6, D13);
- the WASM tick, the scale probe and the paired figures.

The UI part (the orders log's receipt, the climbed chevron, the alerts) follows in its own plan,
`docs/plans/2026-10-21-m2c-heal-ui.md`.

**Architecture.**
- **The heartbeat contract** (Task 1). Heartbeats carry `intent_version`, `climbed`, `value` and `guarded` on every
  channel. The station keeps them in `FleetEntry`. `SNAPSHOT_FORMAT` goes from 9 to 10 once, for the branch.
- **Intent** (Tasks 2–3). The station bumps the version only for an operator change or a high-priority track the picture
  dropped; renames ride under the version with a newer `refresh_tick`. Every drone keeps the newest station-authored
  version it hears from any sender. `skein-autonomy::intent::IntentSync` holds it, answers stale heartbeats at the
  drone's heartbeat phase, and backs off on bursts heard (D17). The station re-broadcasts every 10 s once an order exists.
- **Coverage slices** (Task 4): `Payload::CoverageSlice`, 1/60 of the grid a second, merged by the existing maximum.
- **Observation** (Task 5). An observation-only delivery log (OD36) records each receiver's outcome for each message.
  It is off by default, never in the WASM build, and written by `export-run --deliveries true`. `Metrics` gains the
  station's received count for the strip's rate (the UI part).
- **The climb and its release** (Tasks 7–8).
  - `skein-autonomy::climb::Stranded` keeps each drone's record of the teammates it heard in the last 5 s and climbs by
    §7.4's rule when the scenario's `custody.helpers` is `climb`.
  - `skein-autonomy::release::Releases` groups the cut-off drones every 5 s and keeps each climbed helper's served set and
    pre-climb altitude. It releases one helper per 10 s turn, after the component and own-link checks. The release list
    goes out as `Payload::RelayPlan` every 5 s while non-empty.
- **Scenario and gates** (Tasks 6, 9–11). Cut Off gets a committed order log. Stranded is designed from `coverage-map` at
  the climb altitude under its jammer, with a STOP rule. Both gates are CLI runners in the pattern of `check-contact` and
  `check-mast`: they read the simulation's public state each tick and add nothing to `SimState`.
- **The web suite** (Task 12) is kept green on the engine's new radio behavior. Only generated fixtures and pinned test
  scenes change; no web application code changes in this plan, beyond the transport mirror of a type the fixtures carry
  (Task 2).

**Tech stack.** Rust 1.93 (edition 2024), `libm`, `serde`, `serde_json`, `postcard`, `blake3`, wasm-bindgen via wasm-pack,
Node 22 for the WASM scripts. **No new dependency.**

**Spec.**
- [M2 design](../specs/2026-09-28-m2-contested-design.md) ("§n"):
  - §3.6 (cadences, simplifications), §4.1 (classes, heartbeat fields), §4.2, §4.3, §6.3 (deaf);
  - §7.2's terms (heard, reconnected, cut off, groups), §7.3 (release for climbers), §7.4;
  - §10, §11, §12, §13's intent-delivery and time-to-reconnect rows;
  - §14 (*Slice order*: M2c Heal; fleet groups; the old M2b Delivery and M2d Relays sections as the source for scope
    and exit criteria);
  - §16 (D5, D6, D8, D13, D17, D18, D21, D23, D27), §17 items 3–5.
- [Main spec](../specs/2026-09-24-skein-design.md) ("main §n"): §4.2, §5.1, §5.4, §6.4, §6.8, §8.1–§8.4.
- [M2b release note](../releases/m2b-jamming.md): capacity in M2e; OD36's delivery log assigned to M2c.
- [M2a release notes](../releases/m2a-radio-engine.md) and [UI](../releases/m2a-ui.md): "Carried forward: to M2c".
- `docs/roadmap.md`, the carried-items table's M2 row; `CLAUDE.md`.

**North-star check (OD6).**
- Moment 4, "Relay and heal": a cut-off drone climbs, the mesh heals, and the pending order lands. This is the climb half;
  the mast half is M2a's Far Valleys.
- Moment 3 keeps working: cut-off drones carry on with their last intent (§7.4).
- The operator sees it in the UI part: the orders log's `RECEIVED n/m → DONE`, the climbed chevron, and the alerts.

## Owner decisions (2026-10-21)

The owner accepted the recommendation on each of the plans' ten open questions:
- **M2c-Q1.** `custody.helpers` defaults to `none`; Stranded sets `climb` (R12).
- **M2c-Q2.** "Back in contact" means reconnected: heard and hearing the station (the UI plan's U-R3).
- **M2c-Q3.** Intent delivery and time to reconnect are computed in their CLI runners, not in evaluator state (R10).
- **M2c-Q4.** `export-run --deliveries true` adds an optional `deliveries` array to each tick record; without the flag
  the export is byte-identical (R8).
- **M2c-Q5.** The stable silent-group id and §7.2's group ids wait for M2e (R16).
- **M2c-Q6.** CI's `gates` matrix gains two runners, `intent` (Task 6) and `reconnect` (Task 10).
- **M2c-Q7.** If designed suppression brings Cut Off to 2.0 per 10 min or less, with no window over 10, on all 20 seeds,
  Cut Off moves into the gated custody worlds (the UI plan's Task 6).
- **M2c-Q8.** The search coverage and staleness layer and the Alerts panel's group for cleared and ended entries go to
  M2d.
- **M2c-Q9.** A climbed drone keeps a label at the middle tier (the UI plan's U-R6).
- **M2c-Q10.** Two PRs: the engine part first, then the UI part.

## Global Constraints

- **Repository.**
  - Plan anchors (file:line) are at `m2b-web` `fa6eead`. Its content equals `main` after PR #13 (M2b) and PR #14 (the web
    fixes) merge. Re-check every anchor against `main` before Task 1; if one moved, apply the intent at the landed line.
  - Work in the worktree `C:\Users\kasel\source\repos\skein-m2c` on branch `m2c-engine`, started at `fa6eead` before
    those PRs merged (owner, 2026-10-21); `main` is merged in once they land, before this part's PR. LF line endings.
  - The engine part is its own PR, merged before the UI part starts (M2c-Q10), as M2a's engine part was.
- **Scope.** `crates/`, `scenarios/`, `tools/`, `.github/workflows/ci.yml` and `docs/`. Under `web/`:
  - the transport mirror of a type the fixtures carry (Task 2: `web/src/transport/{types,decode}.ts`);
  - generated fixtures (`web/src/transport/fixtures/`, `web/src/ui/fixtures/alert-logs.json`);
  - `web/src/alertCount.test.ts`'s world lists (Task 9);
  - test scenes Task 12 re-pins.
  - No web application code.
- **Determinism** (`skein-model`, `skein-autonomy`, `skein-engine`; CLAUDE.md):
  - only `+ − × ÷ sqrt` on f64, with transcendentals from `libm`;
  - no `mul_add`, `powi`, float `%`, `HashMap` or `HashSet`, wall clock, threads, I/O or globals;
  - integer `%` and `is_multiple_of` for cadences; graph searches in ascending id; ties to the lower id; `total_cmp` for
    every f64 ordering;
  - no new randomness: no stream is added or renumbered.
- **The boundary.** `skein-autonomy` depends only on `skein-model` (`python tools/check_boundary.py`). Decisions never see
  truth. The two additive view changes are both own state, listed for the boundary review (§10):
  - `LocalView.guarded`: the drone's own flight controller's terrain guard acted;
  - `StationView.antenna_m`: the station's own antenna height. M2a's ruling R7 deferred it to its first user, the climber
    own-link check.
- **Values** (verbatim from the spec unless marked R, this plan's ruling):
  - Version (D21): bumps only for an operator-applied change, or when high priority ends because the picture dropped the
    track. Renames and refreshes ride under the version with `refresh_tick`. `Received by` counts versions only.
  - Re-send (§4.2, D5): at the holder's next heartbeat phase (`on_phase(10)`); suppressed by any copy of version ≥ v sent
    within 5 s (50 ticks); at most once per 5 s per version.
  - Backoff (D17): counted on bursts heard (one burst = the copies sent in one tick), per stale advertiser, since its
    reported `heard_station`. Cycle 0 allows two bursts; cycle 1 one burst 30 s (300 ticks) after cycle 0's last; each
    later wait doubles. A fresher `heard_station` resets it. The station never re-sends on a stale heartbeat.
  - Station re-broadcast (§4.2): every 10 s, at ticks ≡ 0 mod 100, once its intent version is ≥ 1 (R2). It neither counts
    as a burst nor backs off.
  - Design bound after a heal (§4.2): 12 s, reported.
  - Slices (§4.3): 60 per grid, `slice_len = ⌈cells / 60⌉` (177 on Valley Watch's 10,609 cells); drone `id` sends slice
    `(second + id) mod 60` once a second.
  - Heard: a heartbeat sent within 5 s (50 ticks; `radio.contact_s`). Reconnected: heard, with a `heard_station` within
    10 s. Cut off: silent, or deaf (D27).
  - Climb (§7.4, D5): after 10 s (100 ticks) without the station; the next-lowest every further 20 s (200 ticks); up to
    half the drones it hears (at least one); to 400 m AGL (`drone.max_agl`); never descends within 30 s (300 ticks), and
    only on a release in a `RelayPlan` heard within 15 s (150 ticks).
  - Release (§7.3, D5): one helper per 10 s turn (ticks ≡ 0 mod 100), lowest `value` first, ties to the lower id; a
    failure is skipped and the next tried in the same turn. Trigger: every served member reconnected for 10 s, or no drone
    cut off. Component check: excludes the helper and every helper already released. Own link: 13 dB both ways at the
    pre-climb altitude, the climber's receiver NI the larger of its pre-climb and current `noise_dbm`.
  - Grouping (§7.2): every 5 s (ticks ≡ 0 mod 50), single linkage by `radio::drones_linked` over last reported positions.
    Membership only in M2c (R16, M2c-Q5).
  - `RelayPlan` (§7.2): broadcast every 5 s while its release list is non-empty.
- **Gates.**
  - Intent delivery (§13, D18): every cut-off drone holds every version before the run ends. The per-seed samples'
    X(⌈0.9·n⌉), X(31) of 34, is at or below the first baseline's X(34) rounded up to the next second.
  - Coverage (old M2b exit criterion): after the heal, both sides agree on every cell observed before it within 60 s, or
    within 120 s where a coverage reception was lost.
  - Time to reconnect (§13, D6, D13): over 100 seeds on the climb arm, X(50) ≤ the baseline's X(60) and X(90) ≤ its X(96),
    each rounded up to the next second. More than 40 censored fails the median gate; more than 4 fails the p90 gate. Every
    seed must have an episode (R20).
  - Standing: the WASM tick ≤ 3 ms (§12) on the heaviest scenario; the ideal Valley Watch gate ≥ 0.80, unchanged; parity
    (never loosened); `cargo test`, clippy, `check_boundary.py`, `summaries.sh --check`, the web suite (Task 12).
- **Snapshots.** Task 1 takes `SNAPSHOT_FORMAT` from 9 to 10 for the branch. Later layout changes (Tasks 3, 5, 7, 8) extend
  its comment. The format-refusal test already names the constant (`sim.rs`, `a_snapshot_of_an_earlier_format_is_refused…`).
- **Digests and figures.**
  - Tasks 1, 4 and 5 change committed figures. Each regenerates `docs/metrics/` and proves with
    `tools/metrics/unchanged.mjs` that only the figures it names moved.
  - Tasks 2, 3, 7 and 8 add state, so every summary's `final_digest` moves. The summary runs take no inputs and no helpers,
    so nothing else does. Each regenerates and proves it with `unchanged.mjs … --may-change final_digest`. If any other
    figure moved, stop and report.
  - Task 9 adds `stranded.json` and changes no other summary.
  - The ideal gate's result is identical after every task: `node tools/metrics/same-custody.mjs
    docs/perf/m2b/custody.json target/custody-after.json`.
- **Content boundary.** The climb and the release use no jammer site. The own-link check reads measured levels and public
  terrain only (§6.6). No effector, no targeting.
- **Reviews.**
  - A fresh `autonomy-reviewer` reviews each task that touches `skein-model`, `skein-autonomy` or the engine's step, on its
    commit range (its last step says what to check).
  - Task 13 asks `autonomy-reviewer` for the M2c boundary review §10 requires: "`autonomy-reviewer` reviews M2a–M2c for
    leaks past `LocalView`".
  - Findings are fixed in the task, or recorded in the release note with their disposition.
- **CI.** Tasks 6 and 10 add gate runners to `.github/workflows/ci.yml`. Each hunk is a step the owner approves at the PR
  (M2c-Q6), as M2a's `check-mast` runner was flagged.
- **Code.**
  - Code blocks are compact; `cargo fmt --all` lays them out.
  - Each task ends green on `cargo test --workspace`, `cargo clippy --workspace --all-targets -- -D warnings` and
    `python tools/check_boundary.py`.
  - Name tests after `--`: `cargo test -p X -- a b`.
- **Commits.** Conventional, staged by file name, no `Co-Authored-By` or other trailer. Nothing generated is edited by
  hand.
- **Coordinates.** ENU metres, headings clockwise from north. Node 0 is the station, 1..=N the drones.
- **Numbers.** Every figure in the notes comes from a command in this plan or a committed file, copied exactly.

## Review Focus

The five failure modes the spec implies but no task's main tests exercise, each then pinned in its owning task:

1. **Two orders inside one partition.** The cut-off drones take the newest version only. At the station both orders
   complete together, because receipt counts heartbeats "at or above" a version. Pinned by Task 3's
   `two_orders_during_a_cut_complete_together_after_the_heal` and Task 2's
   `a_heartbeat_at_a_later_version_confirms_every_earlier_one`.
2. **A seek lands between two bursts, or inside a release turn.** The restored run must answer exactly as the straight
   one. Pinned by Task 3's `a_restore_between_two_bursts_resumes_the_backoff_identically`, Task 8's
   `a_restore_inside_a_release_turn_resumes_identically`, and Task 9's
   `stranded_resumes_identically_with_a_drone_climbed`.
3. **A deaf custodian climbs.** It is §7.4's exception: it hears no teammate, so it ranks lowest at 10 s. It must keep its
   slot and fly the task at 400 m. Pinned by Task 7's `a_deaf_custodian_climbs_at_10_s_and_keeps_its_slot`.
4. **The receipt's M is the fleet.** A drone never heard counts as missing, and the count never falls when a holder goes
   silent: the station keeps its last heartbeat. Pinned by Task 2's
   `the_receipt_counts_the_whole_fleet_and_never_falls_when_a_holder_falls_silent`.
5. **A mixed-policy fleet** (fleet groups, D23). A patrol drone must hold and advertise the intent, or every holder would
   answer its version-0 heartbeats. The ideal channel must send no drone copy at all. Pinned by Task 3's
   `a_patrol_drone_holds_and_advertises_the_newest_intent` and Task 5's `on_the_ideal_channel_no_drone_ever_resends`.

## How this plan resolves the spec's open points

- **R1. Capacity is M2e's (D11, re-based).**
  - The rule tied the capacity budget's placement to M2b's task count. M2b's plan states "Capacity stays in M2e", and its
    release note confirms "Capacity and shedding remain in M2e".
  - So no task count of M2c moves it. This plan has 13 tasks and the UI plan 11.
  - Consequence: §13's "re-run at M2c with shedding, against M2b's baseline" cannot apply. M2b never built intent
    delivery, and shedding does not exist yet. M2c sets the first intent-delivery baseline without shedding (Task 6), and
    M2e re-runs it with shedding against M2c's.
- **R2. What the version counts (D21).** The station bumps the version for an operator change or a dropped high-priority
  track, and stamps `refresh_tick` with each copy it authors under a version. A rename alone sends a copy under the same
  version, so drones follow the rename at once, as in M1. The 10 s re-broadcast starts only once the version is ≥ 1, so a
  run with no order sends no intent: the committed summaries, which take no inputs, are unchanged by it.
- **R3. Heartbeat fields on every channel.** The fields are not radio-only (M2b appended `RadioHeartbeat` because its
  content was), so `Heartbeat` itself grows. Ideal heartbeat bytes move, and ideal behavior does not: Task 1 proves it.
- **R4. D17, formalized.**
  - Let B be the distinct sent ticks of drone copies of v the holder has heard (its own included), after the advertiser's
    reported `heard_station`.
  - Allowed when |B| < 2. When |B| = 2, allowed from B₂ + 300 ticks. When |B| = n ≥ 3, allowed from
    Bₙ + max(300, 2·(Bₙ − Bₙ₋₁)).
  - Loss-free, this is exactly D17's schedule: two bursts, then 30 s, 60 s, 120 s…
  - A holder that missed a burst re-synchronises at the next burst, so "each such miss adds at most one burst", which a
    per-cycle count alone does not give. Task 3's harness pins all three cases.
- **R5. Suppression.** Any copy of version ≥ v heard, station copies included, suppresses a re-send for 5 s. Station copies
  never count as bursts. The holder's own copy counts as heard when sent.
- **R6. Every drone holds the intent.** `PatrolBrain` keeps an `IntentSync` too. It relays the intent and never acts on it.
- **R7. Slices.**
  - `CoverageSlice { index: u8, seen: Vec<u32> }`, sent at the custody brain's gossip phase beside the delta. The second
    is `tick / ticks(1 s)`.
  - Patrol brains keep no coverage and send none. Their summaries do not move in Task 4.
- **R8. The delivery log (OD36).**
  - `channel::Delivery` records each receiver's outcome for each message in step 4: delivered, lost to error, or
    unreachable, with the payload kind, its version for durable payloads, and the hop count.
  - It is outside `SimState`, off unless a runner turns it on, and never in the WASM build.
  - `export-run --deliveries true` writes it, and the export without the flag is byte-identical (M2c-Q4).
- **R9. The station's received count** is `Metrics.station_received`, the length of node 0's inbox summed over ticks:
  state, so a restored run's rate is exact. The strip's rate (F-7) reads it in the UI part.
- **R10. Runners, not evaluator state** (M2c-Q3). `check-intent` and `check-reconnect` compute their figures from
  per-tick public reads, as `check-contact` and `check-mast` do. No evaluator accumulator is added. This departs from §11's
  note that reconnect episodes are serialized with `SimState`, and the release note says so.
- **R11. A cut-off drone, for D18,** is a drone outside the station's true two-way component on the tick the version is
  created (on the ideal channel, none). Connected time counts the ticks it shares a component with any holder (the station
  or a drone holding ≥ v) until it holds v.
- **R12. Helpers are a scenario switch** (M2c-Q1): `custody.helpers: "none" | "climb"`, default `none`.
  - Every existing scenario keeps its behavior, Far Valleys' mast gate among them. Stranded sets `climb`.
  - `--helpers none|climb` is an arm flag (§17 item 5). M2e adds `full`.
- **R13. The climb rule, formalized** (§7.4).
  - Let T be the ticks since the drone last heard the station; m = 1 + ⌊(T − 100) / 200⌋ for T ≥ 100; g = the teammates it
    heard within 5 s, plus itself; the cap is max(1, ⌊g / 2⌋).
  - It climbs when fewer than min(m, cap) of those teammates report `climbed` and it ranks lowest by `value` among the
    ones not climbed, ties to the lower id.
  - `value` is the score of the option its decision record carries out (`custody::value_of`), 0 with none.
- **R14. A climbed drone flies its task's goal at `drone.max_agl`** (400 m). Its activity, duty and reason do not change.
- **R15. `RelayPlan` in M2c** is `{ seq, release }`. M2e appends `tasks` and `bridges` (§7.2), keeping the spec's name.
  - `seq` rises when the list changes. A drone takes the newest plan heard from the station.
  - The station lists a released drone until its heartbeat reports `climbed: false`.
- **R16. Grouping membership only** (M2c-Q5). The 5 s grouping of cut-off drones gives a climbed drone its served set.
  §7.2's inherited ids and the stable display-group id wait for M2e, where plans need them.
- **R17. `StationView.antenna_m`**, the station's own antenna height (mast or not), for the climber's own-link check.
- **R18. Pre-climb.**
  - The station's last heartbeat from the drone before the one with `climbed` set gives its pre-climb altitude AGL and
    `noise_dbm`.
  - The own-link endpoint is the drone's current reported position at that altitude.
  - A drone first heard already climbed is no helper: it is never released, and stays climbed (§7.4: one never reconnected
    stays climbed).
- **R19. Release turns** run at ticks ≡ 0 mod 100, one release per turn at most.
- **R20. Stranded must strand.** A seed of `check-reconnect` with no episode after the jammer comes on fails, as a contested
  `check-interference` seed without an activation fails.
- **R21. Cut Off's order** is committed as `scenarios/inputs/cut-off-order.json` (the parity input's order at tick 3,300),
  apart from the parity file so either can change alone.

## File structure

| File | Responsibility | Task |
|---|---|---|
| `crates/skein-model/src/msg.rs` | `Heartbeat`'s M2c fields; `Payload::CoverageSlice`; `RelayPlan` | 1, 4, 7 |
| `crates/skein-model/src/mission.rs` | `MissionIntent.refresh_tick` | 2 |
| `crates/skein-model/src/params.rs` | `Helpers`, `CustodyParams.helpers` | 7 |
| `crates/skein-model/src/view.rs` | `LocalView.guarded`; `StationView.antenna_m` | 1, 8 |
| `crates/skein-autonomy/src/contact.rs` | `Own`, `heartbeat` | 1 |
| `crates/skein-autonomy/src/intent.rs` (new) | `IntentSync`: hold, accept, re-send, D17 | 3 |
| `crates/skein-autonomy/src/climb.rs` (new) | `Stranded`: teammates heard, the climb, descent on release | 7 |
| `crates/skein-autonomy/src/release.rs` (new) | `Releases`: grouping, helpers, release turns, `RelayPlan` | 8 |
| `crates/skein-autonomy/src/{custody,patrol,search,station,lib}.rs` | Brains wired; slices; version rule, receipt, re-broadcast, release | 1–4, 7, 8 |
| `crates/skein-engine/src/channel.rs` | Slice and plan classes; `PayloadKind`, `Delivery`, the log | 4, 5, 7 |
| `crates/skein-engine/src/sim.rs` | Guard per drone; format; brains' accessors; log; received count; antenna | 1, 3, 5, 7, 8 |
| `crates/skein-engine/src/{query,export}.rs` | Intent from any brain; deliveries in the export | 3, 5 |
| `crates/skein-cli/src/{intent,reconnect}.rs` (new), `lib.rs`, `main.rs`, `coverage.rs`, `tests/cli.rs` | `check-intent`, `check-reconnect`, `--helpers`, `--deliveries`, the jammed coverage map | 5–7, 9, 10 |
| `scenarios/stranded.json`, `scenarios/inputs/{cut-off-order,stranded-order,stranded-parity}.json` | Scenario and logs | 6, 9 |
| `tools/{parity,metrics}/cases.txt` | Stranded's cases | 9 |
| `.github/workflows/ci.yml` | `intent` and `reconnect` gate runners (owner approval) | 6, 10 |
| `docs/perf/m2c/*` | Gate outputs, design note, budgets | 6, 9–11 |
| `web/src/transport/{types,decode}.ts`, fixtures; `web/src/ui/fixtures/alert-logs.json`; `web/src/alertCount.test.ts`; re-pinned e2e scenes | The contract mirror and the suite kept green | 2, 9, 12 |
| `docs/releases/m2c-heal.md`, `docs/roadmap.md`, the M2 spec, `CLAUDE.md` | Close-out | 13 |

---

### Task 1: Heartbeats carry M2c's fields; the station keeps them

**Files:**
- Modify:
  - `crates/skein-model/src/msg.rs:77-87` (`Heartbeat`) and its round-trip test (`:339-362`);
  - `crates/skein-model/src/view.rs:63-86` (`LocalView`);
  - `crates/skein-autonomy/src/contact.rs:33-58`, `custody.rs`, `patrol.rs` and `station.rs:23-34` (`FleetEntry`),
    `:194-217` (its update), `:251-257` (the station's heartbeat);
  - `crates/skein-engine/src/sim.rs`: `DroneSlot` (`:89-98`), step 2 (`:939-961`), step 5's view (`:1030-1053`), and
    `SNAPSHOT_FORMAT` (`:1589-1607`).
- Every `Heartbeat {…}` and `LocalView {…}` literal (the compiler lists them):
  - `contact.rs:41`, `station.rs:251` and `:376`;
  - `tests/brains.rs:60`, `:195`, `:314`, `:384`; `tests/common/mod.rs:67`; `tests/contact.rs:55`; `tests/radio.rs:20`;
  - `skein-engine/src/sim/radio_event_tests.rs:45`, `channel.rs:1128`.
- Every `FleetEntry {…}` literal: `export.rs:850`, `frame.rs:1470`, `sim.rs:4066`.
- Regenerate `docs/metrics/*.json`.

**Interfaces.**
- Produces:
  - `Heartbeat { pos, vel, activity, held, heard_station, intent_version: u32, climbed: bool, value: f64, guarded: bool }`;
  - `skein_autonomy::contact::{Own, heartbeat(view, own: Own, contact, radio) -> Outgoing}`;
  - `skein_autonomy::custody::value_of(&DecisionRecord) -> f64`;
  - `FleetEntry.{intent_version, climbed, value, guarded}`, as reported;
  - `LocalView.guarded: bool`;
  - `DroneSlot.guarded: bool`;
  - `SNAPSHOT_FORMAT = 10`.

- [ ] **Step 1: Record the baseline**

```bash
cargo build --release -p skein-cli
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-before.json
node tools/metrics/same-custody.mjs docs/perf/m2b/custody.json target/custody-before.json
```
The last line must print `ideal gate unchanged: 0.832961…`: `main` is the baseline.

- [ ] **Step 2: Write the failing tests**

In `msg.rs`'s `a_heartbeat_survives_a_round_trip`, the heartbeat gains
`intent_version: 3, climbed: true, value: 0.75, guarded: true`.

In `sim.rs`'s tests:
```rust
    #[test]
    fn heartbeats_report_the_intent_version_their_value_and_no_climb() {
        let mut s = custody_sim(1);
        s.apply(watch_area()).unwrap();
        for _ in 0..300 { s.step(); }
        for (id, e) in s.station_fleet() {
            assert_eq!((e.intent_version, e.climbed), (1, false), "D{id}");
            assert!(e.value.is_finite() && e.value >= 0.0, "D{id}: {}", e.value);
        }
        assert!(s.station_fleet().values().any(|e| e.value > 0.0), "the chosen option's score");
    }

    #[test]
    fn a_guard_is_reported_in_the_drones_next_heartbeat_and_only_there() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 7);
        let (mut guards, mut beats) = (Vec::<(NodeId, u64)>::new(), Vec::<(NodeId, u64, bool)>::new());
        let mut last: BTreeMap<NodeId, u64> = BTreeMap::new();
        for _ in 0..3000 {
            s.step();
            for e in s.drain_unfiltered_guards() {
                if let EventKind::ClearanceGuard { drone } = e.kind { guards.push((drone, e.tick)); }
            }
            for (&id, e) in s.station_fleet() {
                if last.insert(id, e.reported_tick) != Some(e.reported_tick) { beats.push((id, e.reported_tick, e.guarded)); }
            }
        }
        assert!(!guards.is_empty(), "Test Ridges' drones meet the terrain guard");
        // A heartbeat sent at s reports a guard exactly when one acted on its drone after its previous heartbeat, at p:
        // the guard of step 2 at tick t reaches the view of step 5 at t, so p < t <= s.
        let mut prev: BTreeMap<NodeId, u64> = BTreeMap::new();
        for &(id, sent, flag) in &beats {
            let p = prev.insert(id, sent).unwrap_or(0);
            let expected = guards.iter().any(|&(d, t)| d == id && p < t && t <= sent);
            assert_eq!(flag, expected, "D{id}'s heartbeat at {sent}");
        }
    }
```
In `custody.rs`'s tests:
```rust
    #[test]
    fn the_value_is_the_score_of_the_option_carried_out() {
        let mut r = DecisionRecord::default();
        assert_eq!(value_of(&r), 0.0);
        r.alternatives = vec![
            Alternative::Search { cell: 1, priority: 1.0, staleness_s: None, travel_cost: 2.0, penalty: 1.0, score: 0.5 },
            Alternative::Search { cell: 2, priority: 1.0, staleness_s: None, travel_cost: 4.0, penalty: 1.0, score: 0.25 },
        ];
        r.chosen = Some(1);
        assert_eq!(value_of(&r), 0.25);
    }
```
Run `cargo test --workspace`. Expected: compile errors naming the missing fields and `value_of`.

- [ ] **Step 3: Implement**

`msg.rs`, after `heard_station`, in this order (postcard is positional, so new fields go last):
```rust
    /// M2c: the newest operator-intent version this node holds (M2 spec §4.1, §4.2); 0 before any.
    pub intent_version: u32,
    /// M2c: climbed to relay (§7.4).
    pub climbed: bool,
    /// M2c: the current task's score, the option its decision record carries out (§7.4's ranking).
    pub value: f64,
    /// M2c: its flight controller's terrain guard acted since its previous heartbeat (a guard flag, U10's carry).
    pub guarded: bool,
```
`view.rs`, `LocalView` after `nav`:
```rust
    /// Whether this drone's own flight controller's terrain guard acted during this tick's flight (step 2): own state,
    /// as `nav` is, never world truth about anything else.
    pub guarded: bool,
```
`contact.rs`:
```rust
/// What a drone reports about itself in its heartbeat, beside its navigation state and what it heard from the station.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Own { pub activity: Activity, pub held: Option<Held>, pub intent_version: u32, pub climbed: bool, pub value: f64, pub guarded: bool }

pub fn heartbeat(view: &LocalView<'_>, own: Own, contact: StationContact, radio: Option<&RadioReport>) -> Outgoing {
    let hb = Heartbeat {
        pos: view.nav.pos, vel: view.nav.vel, activity: own.activity, held: own.held, heard_station: contact.heard(),
        intent_version: own.intent_version, climbed: own.climbed, value: own.value, guarded: own.guarded,
    };
    Outgoing { to: Dest::Broadcast, payload: match radio { Some(radio) => Payload::RadioHeartbeat { heartbeat: hb, radio: radio.clone() }, None => Payload::Heartbeat(hb) } }
}
```
`custody.rs` gains `value_of` and a latch:
```rust
/// A drone's heartbeat `value` (M2 spec §4.1, §7.4): the score of the option its decision record carries out, 0 with
/// none. A custodian scores its slot with the continuity bonus, so custodians rank above searchers and climb last.
pub fn value_of(record: &DecisionRecord) -> f64 {
    record.chosen.and_then(|i| record.alternatives.get(usize::from(i))).map_or(0.0, Alternative::score)
}
```
`CustodyBrain` and `PatrolBrain` each gain `guard_latch: bool`. `decide` sets `self.guard_latch |= view.guarded` first, then
at the heartbeat phase:
```rust
            out.outbox.push(heartbeat(view, Own {
                activity: self.record.activity, held: self.held(), intent_version: self.intent.version,
                climbed: false, value: value_of(&self.record), guarded: self.guard_latch,
            }, self.contact, self.radio_report()));
            self.guard_latch = false;
```
`PatrolBrain` passes `held: None, intent_version: 0, value: value_of(&self.record)`. Task 3 gives it an intent.

`station.rs`: `FleetEntry` gains the four fields, copied from the heartbeat at `:202-209`. The station's own heartbeat
(`:251`) reports `intent_version: self.intent.version, climbed: false, value: 0.0, guarded: false`.

`sim.rs`:
- `DroneSlot` gains `pub guarded: bool`, false at `Sim::new`.
- Step 2 sets `d.guarded = kinematics::step(…)` on every drone, keeping the metric and the log's filter as they are.
- Step 5's `LocalView` gains `guarded: d.guarded`.
- `SNAPSHOT_FORMAT` becomes `10`. Its comment list gains "`10: M2c's heartbeat fields (intent version, climbed, value,
  guard), the station's copies of them, each drone's guard and its brain's guard latch`".

- [ ] **Step 4: Test, regenerate, and prove what moved**

```bash
cargo test --workspace
bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change final_digest,metrics.bytes_sent,metrics.bytes_by_node,load
cargo build --release -p skein-cli
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-after.json
node tools/metrics/same-custody.mjs docs/perf/m2b/custody.json target/custody-after.json
bash tools/parity/parity.sh
```
- Every scenario, ideal and radio alike, moves only its digest and its bytes, since a heartbeat grows by its new fields.
  No capacity is modeled, so size changes no delivery, and no behavior moves.
- If `unchanged.mjs` names any other figure, **stop and report**.
- `cut-off-custody.{json,svg}` stay byte-equal (`summaries.sh --check` compares them).

- [ ] **Step 5: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-model/src/msg.rs crates/skein-model/src/view.rs crates/skein-autonomy/src/contact.rs crates/skein-autonomy/src/custody.rs \
  crates/skein-autonomy/src/patrol.rs crates/skein-autonomy/src/station.rs crates/skein-autonomy/tests/brains.rs crates/skein-autonomy/tests/common/mod.rs \
  crates/skein-autonomy/tests/contact.rs crates/skein-autonomy/tests/radio.rs crates/skein-engine/src/sim.rs crates/skein-engine/src/sim/radio_event_tests.rs \
  crates/skein-engine/src/channel.rs crates/skein-engine/src/export.rs crates/skein-engine/src/frame.rs docs/metrics/*.json
git commit -m "feat(model): heartbeats carry the intent version held, climbed, the task's value and a guard flag; snapshot format 10"
```

- [ ] **Step 6: Review.** A fresh `autonomy-reviewer`. It checks:
  - `LocalView.guarded` is the drone's own flight controller's state, set from its own `kinematics::step`;
  - the latch clears only after a heartbeat;
  - `value_of` reads the drone's own record;
  - nothing else moved on the ideal channel.

---

### Task 2: The version rule (D21) and the station's receipt

**Files:**
- Modify:
  - `crates/skein-model/src/mission.rs:207-217` (`MissionIntent`) and its tests;
  - `crates/skein-autonomy/src/station.rs:219-245` (the bump) and `:327-343` (`follow_picture`);
  - `crates/skein-engine/src/sim.rs` (`Sim::receipt`, `Sim::station_intent`);
  - `crates/skein-autonomy/tests/intent.rs`;
  - `crates/skein-cli/src/fixtures.rs:357` (the intent literal);
  - `web/src/transport/types.ts` (`MissionIntent`) and `web/src/transport/decode.ts:119-125` (`missionIntent`), the
    transport mirror only;
  - `web/src/transport/fixtures/drone-view.json` (regenerated).

**Interfaces.**
- Produces:
  - `MissionIntent.refresh_tick: u64`;
  - `skein_autonomy::station::Receipt { version: u32, received: u32, fleet: u32, missing: Vec<NodeId> }`;
  - `StationBrain::receipt(&self, version: u32, fleet: u32) -> Receipt`;
  - `Sim::receipt(&self, version: u32) -> Receipt` and `Sim::station_intent(&self) -> &MissionIntent`.

- [ ] **Step 1: Write the failing tests** (`crates/skein-autonomy/tests/intent.rs`)

Restate `the_station_broadcasts_its_intent_whole_whenever_it_changes`:
- its first copy asserts `(sent[0].version, sent[0].refresh_tick, sent[0].areas.len()) == (1, 1, 1)`;
- the high-priority copy asserts `MissionIntent { version: 2, areas: vec![area], high: vec![id(3, 0)], refresh_tick: 3 }`.

Add, with a heartbeat helper:
```rust
fn beat(from: u32, sent_tick: u64, intent_version: u32) -> Message {
    Message { from, seq: 0, to: Dest::Broadcast, sent_tick, payload: Payload::Heartbeat(Heartbeat {
        pos: Vec3::new(1500.0, 1500.0, 750.0), vel: Vec3::ZERO, activity: Activity::Search, held: None,
        heard_station: Some(sent_tick), intent_version, climbed: false, value: 0.0, guarded: false }) }
}

#[test]
fn a_station_rename_rides_under_the_same_version_with_a_newer_refresh_tick() {
    let w = world();
    let mut station = StationBrain::default();
    station_step(&w, &mut station, 1, &[report(5, 0, id(5, 0), HERE, Vec2::ZERO)], &[]);
    let sent = station_step(&w, &mut station, 2, &[], &[high(id(5, 0), true)]);
    assert_eq!((sent[0].version, sent[0].refresh_tick), (1, 2));
    // A lower identity reported for the same vehicle renames the track: a copy under the same version.
    let sent = station_step(&w, &mut station, 3, &[report(3, 2, id(3, 4), HERE, Vec2::ZERO)], &[]);
    assert_eq!(sent, vec![MissionIntent { version: 1, areas: Vec::new(), high: vec![id(3, 4)], refresh_tick: 3 }]);
}

#[test]
fn a_heartbeat_at_a_later_version_confirms_every_earlier_one() {
    let w = world();
    let mut station = StationBrain::default();
    station_step(&w, &mut station, 1, &[beat(1, 0, 2), beat(2, 0, 1), beat(3, 0, 3)], &[]);
    assert_eq!(station.receipt(1, 3), Receipt { version: 1, received: 3, fleet: 3, missing: vec![] });
    assert_eq!(station.receipt(2, 3), Receipt { version: 2, received: 2, fleet: 3, missing: vec![2] });
    assert_eq!(station.receipt(3, 3), Receipt { version: 3, received: 1, fleet: 3, missing: vec![1, 2] });
}

#[test]
fn the_receipt_counts_the_whole_fleet_and_never_falls_when_a_holder_falls_silent() {
    let w = world();
    let mut station = StationBrain::default();
    station_step(&w, &mut station, 1, &[beat(1, 0, 1), beat(2, 0, 1), beat(3, 0, 0)], &[]);
    // Drone 4 was never heard: it is missing, counted in the fleet.
    assert_eq!(station.receipt(1, 4), Receipt { version: 1, received: 2, fleet: 4, missing: vec![3, 4] });
    for tick in 2..=200 { station_step(&w, &mut station, tick, &[], &[]); }
    assert_eq!(station.receipt(1, 4).received, 2, "a silent holder's last heartbeat still counts");
}
```
In `mission.rs`'s tests, `operator_areas_add_to_the_scenarios_search_cells`' intent literal gains `refresh_tick: 1`.

Run: `cargo test -p skein-autonomy -- rename_rides heartbeat_at_a_later receipt_counts`. Expected: compile errors
(`refresh_tick`, `Receipt`).

- [ ] **Step 2: Implement**

`mission.rs`, `MissionIntent` gains, last:
```rust
    /// The tick of the station's latest copy under this version (M2 spec §4.2, D21). A rename moves it and never the
    /// version; a receiver takes a same-version copy whose refresh tick is newer.
    pub refresh_tick: u64,
```
Its doc's "Every change raises `version`" becomes "An operator change, or high priority ending with a dropped track,
raises `version`; a rename refreshes it (D21)".

`station.rs`:
- `follow_picture` returns `bool`: whether it removed a track the picture dropped (`high.len()` before and after
  `retain`).
- In `decide`:
```rust
        let before = self.intent.clone();
        for input in view.operator_inputs { /* as today */ }
        let ordered = self.intent != before;
        let dropped = self.follow_picture();
        let renamed = self.intent.high != before.high;
        if ordered || dropped || renamed {
            // D21: only an operator change, or high priority ending with a dropped track, makes a new version.
            if ordered || dropped { self.intent.version = before.version + 1; }
            self.intent.refresh_tick = view.tick;
            out.outbox.push(Outgoing { to: Dest::Broadcast, payload: Payload::Intent(self.intent.clone()) });
        }
```
- And:
```rust
/// Who holds an intent version, as the station knows it from heartbeats (M2 spec §4.2, §9's pending orders): of the
/// scenario's drones `1..=fleet`, those whose last heartbeat reported a version at or above `version`; `missing`, the
/// rest in ascending id, a drone never heard among them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Receipt { pub version: u32, pub received: u32, pub fleet: u32, pub missing: Vec<NodeId> }

impl StationBrain {
    pub fn receipt(&self, version: u32, fleet: u32) -> Receipt {
        let missing: Vec<NodeId> = (1..=fleet).filter(|id| self.fleet.get(id).is_none_or(|e| e.intent_version < version)).collect();
        Receipt { version, received: fleet - missing.len() as u32, fleet, missing }
    }
}
```
`sim.rs`:
```rust
    /// The station's receipt for `version` over the scenario's fleet (`StationBrain::receipt`): station knowledge.
    pub fn receipt(&self, version: u32) -> Receipt { self.state.station.receipt(version, self.bundle.scenario.fleet.count()) }
    /// The operator's intent as the station last authored it.
    pub fn station_intent(&self) -> &MissionIntent { self.state.station.intent() }
```
`skein-engine/src/lib.rs` re-exports `skein_autonomy::station::Receipt` beside `Contact`.

`fixtures.rs:357`'s intent gains `refresh_tick: 3300`.

`web/src/transport/types.ts`: `MissionIntent` gains `refresh_tick: number`. `decode.ts`'s `missionIntent` gains
`refresh_tick: num(o.refresh_tick, \`${p}.refresh_tick\`)`, so `contract.test.ts`'s "decodes to exactly its JSON" holds.
Every TypeScript `MissionIntent` literal in the web's tests gains `refresh_tick: 0`; `npm run typecheck` lists them. Only
test files change, no application code. Regenerate:
```bash
cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures
```

- [ ] **Step 3: Test, and prove only the digest moved**

```bash
cargo test --workspace
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before && bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change final_digest
cd web && npm run typecheck && npx vitest run src/transport/contract.test.ts; cd ..
```
- `refresh_tick` is in the station's and the custody brains' intents, so the digest moves.
- The runs take no inputs, so the version stays 0, no intent is sent, and nothing else moves.

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-model/src/mission.rs crates/skein-autonomy/src/station.rs crates/skein-autonomy/tests/intent.rs crates/skein-engine/src/sim.rs \
  crates/skein-engine/src/lib.rs crates/skein-cli/src/fixtures.rs web/src/transport/types.ts web/src/transport/decode.ts web/src/transport/fixtures/drone-view.json \
  docs/metrics/*.json
git commit -m "feat(autonomy): the intent version counts operator orders only, renames ride under it with a refresh tick, and the station counts receipt (D21)"
```
Stage also, by name, each web test file whose `MissionIntent` literal gained `refresh_tick`.

- [ ] **Step 5: Review.** A fresh `autonomy-reviewer`. It checks:
  - the bump rule against D21, a rename and an input in one tick included;
  - that `Receipt` reads only fleet entries;
  - that the drop test still bumps.

---

### Task 3: Intent anti-entropy with D17's backoff, and the station's 10 s re-broadcast

**Files:**
- Create:
  - `crates/skein-autonomy/src/intent.rs`;
  - `crates/skein-autonomy/tests/antientropy.rs`;
  - `crates/skein-engine/tests/intent_restore.rs`.
- Modify:
  - `crates/skein-autonomy/src/{lib,custody,patrol,station}.rs`;
  - `crates/skein-engine/src/sim.rs` (`DroneBrain::intent`, tests);
  - `crates/skein-engine/src/query.rs:190-194` (`drone_view` reads `DroneBrain::intent`);
  - `crates/skein-autonomy/tests/intent.rs`.

**Interfaces.**
- Consumes: Task 1's `Heartbeat.intent_version`, `Own`; Task 2's `refresh_tick`, `Sim::receipt`.
- Produces:
  - `skein_autonomy::intent::{IntentSync, SUPPRESS_TICKS, CYCLE_WAIT_TICKS, BURST_MEMORY, REBROADCAST_TICKS}`;
  - `IntentSync::{intent(&self) -> &MissionIntent, hear(&mut self, inbox: &[Message]), resend(&mut self, now: u64) -> Option<MissionIntent>}`;
  - `CustodyBrain::intent` and `PatrolBrain::intent`, both from their sync;
  - `DroneBrain::intent(&self) -> &MissionIntent`.

- [ ] **Step 1: Write the failing tests**

`crates/skein-autonomy/tests/antientropy.rs`:
```rust
//! Intent anti-entropy in one component (M2 spec §4.2, D17, this plan's R4): holders answer a deaf drone's stale
//! heartbeats in two bursts, then one per cycle, 30 s after the cycle's last and doubling; a fresher heard_station starts
//! afresh; a holder that missed a burst adds at most one; the station's copies suppress for 5 s and never count.

use skein_autonomy::intent::IntentSync;
use skein_model::geom::Vec3;
use skein_model::mission::MissionIntent;
use skein_model::msg::{Dest, GROUND_STATION, Heartbeat, Message, NodeId, Payload};
use skein_model::view::Activity;

const HOLDERS: NodeId = 20;
const DEAF: NodeId = 21;

fn v1() -> MissionIntent { MissionIntent { version: 1, ..MissionIntent::default() } }
fn copy(from: NodeId, sent_tick: u64) -> Message { Message { from, seq: 0, to: Dest::Broadcast, sent_tick, payload: Payload::Intent(v1()) } }
fn stale(sent_tick: u64, heard_station: u64) -> Message {
    Message { from: DEAF, seq: 0, to: Dest::Broadcast, sent_tick, payload: Payload::Heartbeat(Heartbeat {
        pos: Vec3::ZERO, vel: Vec3::ZERO, activity: Activity::Search, held: None, heard_station: Some(heard_station),
        intent_version: 0, climbed: false, value: 0.0, guarded: false }) }
}

/// Holders 1..=20 took version 1 from the station's copy sent at tick 0. The deaf drone hears nothing and heartbeats at its
/// phase with `heard_station(t)`. Each send at tick t reaches every other holder at t + 1, unless `dropped(t, holder)`.
/// Returns each burst: its tick and its senders.
fn run(end: u64, heard_station: impl Fn(u64) -> u64, dropped: impl Fn(u64, NodeId) -> bool) -> Vec<(u64, Vec<NodeId>)> {
    let mut holders: Vec<IntentSync> = (0..HOLDERS).map(|_| { let mut s = IntentSync::default(); s.hear(&[copy(GROUND_STATION, 0)]); s }).collect();
    let (mut in_flight, mut bursts) = (Vec::<Message>::new(), Vec::new());
    for t in 1..=end {
        let arriving = std::mem::take(&mut in_flight);
        let mut senders = Vec::new();
        for (k, h) in holders.iter_mut().enumerate() {
            let id = k as NodeId + 1;
            let inbox: Vec<Message> = arriving.iter().filter(|m| m.from != id && !dropped(m.sent_tick, id)).cloned().collect();
            h.hear(&inbox);
            if (t + u64::from(id)).is_multiple_of(10) && h.resend(t).is_some() {
                in_flight.push(copy(id, t));
                senders.push(id);
            }
        }
        if (t + u64::from(DEAF)).is_multiple_of(10) { in_flight.push(stale(t, heard_station(t))); }
        if !senders.is_empty() { bursts.push((t, senders)); }
    }
    bursts
}

#[test]
fn copies_answering_a_deaf_drone_go_out_in_two_ticks_then_one_tick_per_cycle() {
    // The station's copy at 0 suppresses until 50. Holders 10 and 20 share the phase at ticks ≡ 0 mod 10.
    assert_eq!(run(2000, |_| 5, |_, _| false), vec![(50, vec![10, 20]), (100, vec![10, 20]), (400, vec![10, 20]), (1000, vec![10, 20])]);
}

#[test]
fn a_fresher_heard_station_starts_the_cycles_afresh() {
    let ticks: Vec<u64> = run(2000, |t| if t >= 1099 { 1050 } else { 5 }, |_, _| false).iter().map(|b| b.0).collect();
    assert_eq!(ticks, vec![50, 100, 400, 1000, 1100, 1150, 1450]);
}

#[test]
fn a_holder_that_missed_a_burst_adds_at_most_one() {
    let bursts = run(2000, |_| 5, |sent, holder| sent == 100 && holder == 3);
    assert_eq!(bursts.iter().map(|b| b.0).collect::<Vec<_>>(), vec![50, 100, 107, 407, 1007]);
    assert_eq!(bursts[2].1, vec![3], "only the holder that missed it sends the extra burst");
}

#[test]
fn the_stations_copy_suppresses_for_5_s_and_never_counts_as_a_burst() {
    let mut h = IntentSync::default();
    h.hear(&[copy(GROUND_STATION, 0)]);
    h.hear(&[stale(205, 5), copy(GROUND_STATION, 200)]);
    assert!(h.resend(210).is_none(), "the station's copy at 200 suppresses until 250");
    h.hear(&[stale(245, 5)]);
    assert!(h.resend(250).is_some());
    h.hear(&[stale(295, 5)]);
    assert!(h.resend(300).is_some(), "the station's copies are not bursts: this is cycle 0's second");
    h.hear(&[stale(345, 5)]);
    assert!(h.resend(350).is_none() && h.resend(600).is_some());
}
```
In `crates/skein-autonomy/tests/intent.rs`:
- Rename `a_drone_keeps_the_newest_intent_from_the_ground_station_only` to
  `a_drone_keeps_the_newest_station_authored_intent_from_any_sender`. Its `v(version)` builds with `refresh_tick: 0`.
- After the first two steps, the drone takes drone 4's copy of `v(7)` and asserts `brain.intent().version == 7`.
- Then a same-version copy with `refresh_tick: 9` from drone 5 is taken, and an older refresh is not.

Add:
```rust
#[test]
fn a_patrol_drone_holds_and_advertises_the_newest_intent() {
    let w = world();
    let mut brain = PatrolBrain::new(w.mission.initial_patrol);
    let mut out = Intents::default();
    let i = MissionIntent { version: 3, refresh_tick: 8, ..MissionIntent::default() };
    // Drone 1 heartbeats at ticks ≡ 9 mod 10.
    brain.decide(&drone_view(&w, 9, 1, HERE, &[intent_from(GROUND_STATION, 8, i)], &[]), &mut out);
    let hb = out.outbox.iter().find_map(|o| o.payload.heartbeat()).expect("a heartbeat at its phase");
    assert_eq!(hb.intent_version, 3);
}
```
Restate `high_priority_follows_a_renamed_track_and_ends_when_the_picture_drops_it`:
- from tick 3 to the drop, every intent the station sends carries version 1: the re-broadcasts at ticks 100, 200 and
  300, each `refresh_tick` 2;
- the first copy with version 2 is sent on the drop's tick, with `high` empty.

In `sim.rs`'s tests:
```rust
    #[test]
    fn on_the_ideal_channel_every_drone_holds_the_order_the_tick_after_the_station() {
        let mut s = custody_sim(1);
        s.apply(watch_area()).unwrap();
        for _ in 0..1200 {
            s.step();
            // The station applies the order at tick 1 and broadcasts it; every drone holds it from tick 2.
            if s.tick() >= 2 { assert!(s.drones().iter().all(|d| d.brain.intent().version == 1), "tick {}", s.tick()); }
        }
    }
```
Task 5's `on_the_ideal_channel_no_drone_ever_resends` adds the count of drone copies, once the delivery log can see them.

Then:
```rust
    #[test]
    fn two_orders_during_a_cut_complete_together_after_the_heal() {
        let mut s = Sim::new(cut_world(), 3);
        for _ in 0..300 { s.step(); }
        s.apply(watch_area()).unwrap();
        for _ in 0..50 { s.step(); }
        s.apply(OperatorInput::SetPatrolArea(PatrolArea { center: Vec2::new(1500.0, 1500.0), radius: 900.0 })).unwrap();
        s.apply(OperatorInput::AddWatchArea(MissionArea { name: "North".into(), priority: 1.0, polygon: vec![Vec2::new(1000.0, 2000.0), Vec2::new(2000.0, 2000.0), Vec2::new(2000.0, 2500.0)] })).unwrap();
        while s.tick() < 499 {
            s.step();
            for id in [5, 6] { assert_eq!(s.drone(id).unwrap().brain.intent().version, 0, "cut until tick 500"); }
        }
        while s.tick() < 500 + 120 { s.step(); }
        for id in [5, 6] { assert_eq!(s.drone(id).unwrap().brain.intent().version, 2, "the newest, within the 12 s bound"); }
        assert_eq!((s.receipt(1).received, s.receipt(2).received), (6, 6));
    }
```
Run `cargo test --workspace`. Expected: compile errors (`intent` module, `DroneBrain::intent`).

- [ ] **Step 2: Implement `crates/skein-autonomy/src/intent.rs`**

```rust
//! Intent anti-entropy (M2 spec §4.2, D17). Every drone keeps the newest station-authored intent it hears from any sender,
//! and re-sends it at its heartbeat phase when a teammate's heartbeat advertises an older version, unless a copy came
//! within 5 s or it sent one within 5 s. Holders count the bursts they heard (the copies of one version sent in one tick,
//! their own included) per stale advertiser, since its reported `heard_station`, and back off on them, so a deaf drone's
//! stale heartbeats cannot draw a flood (this plan's R4).

use serde::{Deserialize, Serialize};
use skein_model::mission::MissionIntent;
use skein_model::msg::{GROUND_STATION, Message, NodeId, Payload};

/// A copy of the held version heard within this many ticks suppresses a re-send, and a holder sends a version at most
/// this often (5 s).
pub const SUPPRESS_TICKS: u64 = 50;
/// Cycle 1's wait after cycle 0's last burst (30 s); each later cycle doubles the gap between the last two bursts.
pub const CYCLE_WAIT_TICKS: u64 = 300;
/// Bursts kept per version: only the last two and whether there are at least three are read.
pub const BURST_MEMORY: usize = 32;
/// The station re-broadcasts its intent every 10 s, once an order exists (§4.2; R2).
pub const REBROADCAST_TICKS: u64 = 100;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct IntentSync {
    intent: MissionIntent,
    /// The sent ticks of the drone copies of `intent.version` heard, own included, ascending and distinct.
    bursts: Vec<u64>,
    /// The newest sent tick of any copy of version ≥ `intent.version` heard, the station's included.
    last_copy: Option<u64>,
    /// This drone's last copy of `intent.version`.
    last_sent: Option<u64>,
    /// The stale advertisers heard since the last phase, ascending by node, each with its reported `heard_station`.
    pending: Vec<(NodeId, Option<u64>)>,
}

impl IntentSync {
    pub fn intent(&self) -> &MissionIntent { &self.intent }

    fn burst(&mut self, at: u64) {
        if let Err(k) = self.bursts.binary_search(&at) {
            self.bursts.insert(k, at);
            if self.bursts.len() > BURST_MEMORY { self.bursts.remove(0); }
        }
    }

    /// Take this tick's copies first, then its heartbeats, so a copy arriving beside a heartbeat it answers is held before
    /// the heartbeat is judged stale.
    pub fn hear(&mut self, inbox: &[Message]) {
        for m in inbox {
            let Payload::Intent(i) = &m.payload else { continue };
            let newer = i.version > self.intent.version || (i.version == self.intent.version && i.refresh_tick > self.intent.refresh_tick);
            if i.version > self.intent.version {
                (self.bursts, self.last_sent) = (Vec::new(), None);
                self.pending.clear();
            }
            if newer { self.intent = i.clone(); }
            if i.version >= self.intent.version {
                self.last_copy = Some(self.last_copy.map_or(m.sent_tick, |c| c.max(m.sent_tick)));
                if m.from != GROUND_STATION && i.version == self.intent.version { self.burst(m.sent_tick); }
            }
        }
        for m in inbox {
            if m.from == GROUND_STATION { continue; }
            let Some(hb) = m.payload.heartbeat() else { continue };
            if hb.intent_version < self.intent.version {
                match self.pending.binary_search_by_key(&m.from, |p| p.0) {
                    Ok(k) => self.pending[k].1 = hb.heard_station,
                    Err(k) => self.pending.insert(k, (m.from, hb.heard_station)),
                }
            }
        }
    }

    /// D17's allowance for an advertiser that reported `heard_station` (R4).
    fn allows(&self, now: u64, heard_station: Option<u64>) -> bool {
        let after = heard_station.unwrap_or(0);
        let since: Vec<u64> = self.bursts.iter().copied().filter(|&t| t > after).collect();
        match since.len() {
            0 | 1 => true,
            2 => now >= since[1] + CYCLE_WAIT_TICKS,
            n => now >= since[n - 1] + CYCLE_WAIT_TICKS.max(2 * (since[n - 1] - since[n - 2])),
        }
    }

    /// At this drone's heartbeat phase: the intent to re-broadcast, if any stale advertiser is pending and D17 allows it.
    /// The pending set is cleared either way: the advertiser's next heartbeat, a second later, sets it again.
    pub fn resend(&mut self, now: u64) -> Option<MissionIntent> {
        let pending = std::mem::take(&mut self.pending);
        let quiet = |t: Option<u64>| t.is_none_or(|t| now >= t + SUPPRESS_TICKS);
        if self.intent.version == 0 || pending.is_empty() || !quiet(self.last_copy) || !quiet(self.last_sent) { return None; }
        if !pending.iter().any(|&(_, hs)| self.allows(now, hs)) { return None; }
        (self.last_sent, self.last_copy) = (Some(now), Some(now));
        self.burst(now);
        Some(self.intent.clone())
    }
}
```
Wire it in:
- `lib.rs`: `pub mod intent;`.
- `CustodyBrain`: `intent: MissionIntent` becomes `sync: IntentSync`, and `intent()` returns `self.sync.intent()`.
  - `ingest` drops its `Payload::Intent` arm; `decide` calls `self.sync.hear(view.inbox)` after `self.contact.hear`.
  - At the heartbeat phase, before the heartbeat:
```rust
            if let Some(i) = self.sync.resend(view.tick) { out.outbox.push(Outgoing { to: Dest::Broadcast, payload: Payload::Intent(i) }); }
```
  - `priority`, `best_search` and `slot_retired` read `self.sync.intent()`. The heartbeat's `intent_version` reads
    `self.sync.intent().version`.
- `PatrolBrain` gains `sync: IntentSync` with the same hear and resend calls, and `pub fn intent(&self)`. Its heartbeat
  reports the version. It never reads the intent otherwise (R6).
- `StationBrain::decide`: after the change block, a re-broadcast when nothing was sent this tick:
```rust
        } else if self.intent.version >= 1 && view.tick.is_multiple_of(REBROADCAST_TICKS) {
            out.outbox.push(Outgoing { to: Dest::Broadcast, payload: Payload::Intent(self.intent.clone()) });
        }
```
- `sim.rs`: `DroneBrain::intent(&self) -> &MissionIntent`, matching both variants. `query.rs:190-194` takes
  `d.brain.intent().clone()`, and its doc drops "Empty for a drone whose policy keeps none".
- `SNAPSHOT_FORMAT`'s comment gains "`; each brain's intent sync (bursts, last copy and send, pending advertisers)`".

`crates/skein-engine/tests/intent_restore.rs`, Review Focus 2:
```rust
//! A restore between two bursts resumes D17's backoff identically: every field of `IntentSync` is state.
use skein_autonomy::intent::IntentSync;
use skein_model::geom::Vec3;
use skein_model::mission::MissionIntent;
use skein_model::msg::{Dest, GROUND_STATION, Heartbeat, Message, Payload};
use skein_model::view::Activity;

fn copy(from: u32, t: u64) -> Message { Message { from, seq: 0, to: Dest::Broadcast, sent_tick: t, payload: Payload::Intent(MissionIntent { version: 1, ..MissionIntent::default() }) } }
fn stale(t: u64) -> Message { Message { from: 9, seq: 0, to: Dest::Broadcast, sent_tick: t, payload: Payload::Heartbeat(Heartbeat { pos: Vec3::ZERO, vel: Vec3::ZERO, activity: Activity::Search, held: None, heard_station: Some(5), intent_version: 0, climbed: false, value: 0.0, guarded: false }) } }

#[test]
fn a_restore_between_two_bursts_resumes_the_backoff_identically() {
    let step = |h: &mut IntentSync, t: u64| { h.hear(&[stale(t - 1)]); if t.is_multiple_of(10) { h.resend(t).map(|_| t) } else { None } };
    let mut direct = IntentSync::default();
    direct.hear(&[copy(GROUND_STATION, 0)]);
    let mut sent: Vec<u64> = (1..=250).filter_map(|t| step(&mut direct, t)).collect();
    let mut restored: IntentSync = postcard::from_bytes(&postcard::to_allocvec(&direct).unwrap()).unwrap();
    for t in 251..=1500 {
        let (a, b) = (step(&mut direct, t), step(&mut restored, t));
        assert_eq!(a, b, "tick {t}");
        sent.extend(a);
    }
    assert_eq!(sent, vec![50, 100, 400, 1000]);
}
```

- [ ] **Step 3: Test, and prove only the digest moved**

```bash
cargo test --workspace
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before && bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change final_digest
bash tools/parity/parity.sh
```
- The sync is new state in every brain, so the digest moves.
- With no order there is no version to re-send or re-broadcast, so nothing else moves.
- Parity covers the cut-off, contested and crossing parity inputs, which carry orders.

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-autonomy/src/intent.rs crates/skein-autonomy/src/lib.rs crates/skein-autonomy/src/custody.rs crates/skein-autonomy/src/patrol.rs \
  crates/skein-autonomy/src/station.rs crates/skein-autonomy/tests/antientropy.rs crates/skein-autonomy/tests/intent.rs crates/skein-engine/src/sim.rs \
  crates/skein-engine/src/query.rs crates/skein-engine/tests/intent_restore.rs docs/metrics/*.json
git commit -m "feat(autonomy): intent anti-entropy: holders answer stale heartbeats, back off on bursts heard (D17), and the station re-broadcasts every 10 s"
```

- [ ] **Step 5: Review.** A fresh `autonomy-reviewer`. It checks R4 against D17's text, and the three harness cases by
  hand. It also checks that station copies never count, that patrol brains never act on the intent, and that nothing
  re-sends on the ideal channel.

---

### Task 4: Coverage slices

**Files:**
- Modify:
  - `crates/skein-model/src/msg.rs` (`Payload::CoverageSlice`, after `RadioHeartbeat`);
  - `crates/skein-autonomy/src/search.rs` (`SLICES`, `slice_len`, `slice_index`, `Coverage::{slice, merge_slice}`);
  - `crates/skein-autonomy/src/custody.rs:210-236` (ingest) and `:779-790` (the gossip phase);
  - `crates/skein-engine/src/channel.rs:109-119` (the class);
  - `crates/skein-engine/src/sim.rs` (tests);
  - `docs/metrics/*.json`, `docs/metrics/cut-off-custody.{json,svg}` and `docs/perf/m2a/arms.json`, regenerated.

**Interfaces.**
- Produces:
  - `Payload::CoverageSlice { index: u8, seen: Vec<u32> }`;
  - `skein_autonomy::search::{SLICES, slice_len(cells: usize) -> usize, slice_index(tick: u64, id: NodeId, per_second: u64) -> u32}`;
  - `Coverage::slice(&self, index: u32) -> Vec<u32>` and `Coverage::merge_slice(&mut self, index: u32, seen: &[u32])`.

- [ ] **Step 1: Write the failing tests**

In `search.rs`'s tests:
```rust
    #[test]
    fn sixty_slices_cover_valley_watchs_grid_once_each() {
        let cells = 10_609;
        let n = slice_len(cells);
        assert_eq!(n, 177);
        let mut hit = vec![0u8; cells];
        for k in 0..SLICES as usize { for c in (k * n).min(cells)..((k + 1) * n).min(cells) { hit[c] += 1; } }
        assert!(hit.iter().all(|&h| h == 1));
        assert_eq!(cells - 59 * n, 166, "the last slice is shorter");
    }

    #[test]
    fn drones_1_to_50_cover_every_slice_in_11_seconds_and_not_in_10() {
        let covered = |seconds: u64| (0..seconds).flat_map(|s| (1..=50).map(move |id| slice_index(s * 10, id, 10))).collect::<std::collections::BTreeSet<u32>>();
        assert_eq!(covered(11).len(), 60);
        assert_eq!(covered(10).len(), 59);
    }

    #[test]
    fn a_slice_merges_as_the_cellwise_maximum_in_any_order() {
        let g = CellGrid::covering(1200.0, 1000.0, 100.0);
        let (mut a, mut b) = (Coverage::new(&g), Coverage::new(&g));
        a.merge(30, &[0, 1, 2]);
        b.merge(40, &[1]);
        let (sa, sb) = (a.slice(0), b.slice(0));
        let (mut x, mut y) = (Coverage::new(&g), Coverage::new(&g));
        x.merge_slice(0, &sa); x.merge_slice(0, &sb); x.merge_slice(0, &sa);
        y.merge_slice(0, &sb); y.merge_slice(0, &sa);
        assert_eq!(x, y);
        assert_eq!((x.seen(0), x.seen(1), x.seen(2)), (30, 40, 30));
        x.merge_slice(59, &[7; 500]);
        assert_eq!(x.seen(g.len() as u32 - 1), 7, "a slice longer than its run is cut at the grid's end");
    }
```
In `sim.rs`'s tests:
```rust
    #[test]
    fn after_a_cut_heals_both_sides_agree_on_every_cell_observed_before_it_within_60_s() {
        let mut s = Sim::new(cut_world(), 2);
        while s.tick() < 500 { s.step(); }
        let grid = s.mission().grid;
        let seen = |s: &Sim, id: NodeId, c: u32| s.drone(id).unwrap().brain.custody().unwrap().coverage().seen(c);
        let target: Vec<(u32, u64)> = (0..grid.len() as u32).map(|c| (c, (1..=6).map(|id| seen(&s, id, c)).max().unwrap())).filter(|&(_, t)| t > 0).collect();
        while s.tick() < 500 + 600 { s.step(); }
        for &(c, t) in &target { for id in 1..=6 { assert!(seen(&s, id, c) >= t, "D{id}, cell {c}"); } }
    }
```
Run `cargo test --workspace`. Expected: compile errors.

- [ ] **Step 2: Implement**

`msg.rs`, the last variant of `Payload`:
```rust
    /// Coverage anti-entropy at 1 Hz (M2 spec §4.3): slice `index` of the sender's grid, `slice_len` contiguous cells, each
    /// cell's last-observed tick. Appended, so every earlier variant keeps its encoding.
    CoverageSlice { index: u8, seen: Vec<u32> },
```
`search.rs`:
```rust
/// Slices per grid (M2 spec §4.3): one a second from each drone, so 50 drones cover the grid in 11 s.
pub const SLICES: u32 = 60;

/// Cells per slice for a grid of `cells` cells, the last slice shorter: 177 on Valley Watch's 10,609.
pub fn slice_len(cells: usize) -> usize { cells.div_ceil(SLICES as usize).max(1) }

/// The slice drone `id` sends in the second holding `tick`: `(second + id) mod SLICES`, `per_second` ticks a second.
pub fn slice_index(tick: u64, id: NodeId, per_second: u64) -> u32 {
    ((tick / per_second.max(1) + u64::from(id)) % u64::from(SLICES)) as u32
}
```
`Coverage` gains:
```rust
    /// Slice `index`'s last-observed ticks, in cell order.
    pub fn slice(&self, index: u32) -> Vec<u32> {
        let n = slice_len(self.seen.len());
        let start = (index as usize * n).min(self.seen.len());
        self.seen[start..(start + n).min(self.seen.len())].to_vec()
    }

    /// Merge a teammate's slice by the maximum, cell by cell, as `merge` does: idempotent and order-free. Cells past its
    /// run or the grid are ignored.
    pub fn merge_slice(&mut self, index: u32, seen: &[u32]) {
        let n = slice_len(self.seen.len());
        let start = index as usize * n;
        for (k, &t) in seen.iter().take(n).enumerate() {
            if let Some(s) = self.seen.get_mut(start + k) && *s < t { *s = t; }
        }
    }
```
In `custody.rs`:
- `ingest` gains `Payload::CoverageSlice { index, seen } => self.coverage.merge_slice(u32::from(*index), seen)`.
- After the delta at the gossip phase:
```rust
            let index = slice_index(view.tick, view.id, TrackingParams::ticks(1.0, view.dt));
            out.outbox.push(Outgoing { to: Dest::Broadcast, payload: Payload::CoverageSlice { index: index as u8, seen: self.coverage.slice(index) } });
```
In `channel.rs`, `for_payload`'s coverage arm becomes `Payload::Coverage { .. } | Payload::CoverageSlice { .. }`.

- [ ] **Step 3: Test, regenerate, and state what moves**

```bash
cargo test --workspace
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before
bash tools/metrics/summaries.sh
mkdir -p target/ideal-before target/patrol-before
cp target/metrics-before/{valley-watch,crossing,ridge-handoff}.json target/ideal-before/
cp target/metrics-before/{test-ridges,straight-road,valley-watch-m0}.json target/patrol-before/
node tools/metrics/unchanged.mjs target/patrol-before docs/metrics
node tools/metrics/unchanged.mjs target/ideal-before docs/metrics --may-change final_digest,metrics.messages_sent,metrics.messages_delivered,metrics.bytes_sent,metrics.sent_by_node,metrics.bytes_by_node,load
cargo build --release -p skein-cli
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-after.json
node tools/metrics/same-custody.mjs docs/perf/m2b/custody.json target/custody-after.json
node tools/metrics/arms.mjs
bash tools/parity/parity.sh
```
What moves:
- **Patrol worlds**: byte-equal, digest included. Patrol brains keep no grid and send no slice.
- **Ideal custody worlds**: their message counts and bytes. Behavior does not move: on the ideal channel every delta
  reaches every drone, so a slice holds nothing its receiver lacks. `same-custody.mjs` proves it.
- **Radio worlds** (Valley Watch (radio), Cut Off, Far Valleys, Valley Watch (contested)): every figure, because deltas
  lost to error or cut off are now healed. The commit body lists each world's custody fraction, mesh contact and
  coverage-class delivered counts, before and after.
- `cut-off-custody.{json,svg}` and `docs/perf/m2a/arms.json` regenerate. If `arms.mjs` stops on a reading whose premise
  the figures no longer bear out, **stop and report**.

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-model/src/msg.rs crates/skein-autonomy/src/search.rs crates/skein-autonomy/src/custody.rs crates/skein-engine/src/channel.rs \
  crates/skein-engine/src/sim.rs docs/metrics/*.json docs/metrics/cut-off-custody.json docs/metrics/cut-off-custody.svg docs/perf/m2a/arms.json
git commit -m "feat(autonomy): coverage slices, 1/60 of the grid a second, heal partitioned coverage by the existing maximum (M2 §4.3)"
```

- [ ] **Step 5: Review.** A fresh `autonomy-reviewer`. It checks that the merge is the maximum, that the schedule is
  `(second + id) mod 60`, that ideal behavior did not move, and that the class is coverage.

---

### Task 5: The delivery log (OD36) and the station's received count

**Files:**
- Modify:
  - `crates/skein-engine/src/channel.rs` (`PayloadKind`, `Outcome`, `Delivery`; `deliver_observed` takes the log);
  - `crates/skein-engine/src/sim.rs` (`Metrics.station_received`; `set_delivery_log`, `deliveries`; step 4);
  - `crates/skein-engine/src/export.rs` (`RunInfo.deliveries`, `TickRecord.deliveries`);
  - `crates/skein-cli/src/{lib.rs (export_run), main.rs}`, `crates/skein-cli/tests/cli.rs`;
  - `docs/metrics/*.json`, regenerated.

**Interfaces.**
- Produces:
  - `channel::{PayloadKind, Outcome, Delivery}`;
  - `PayloadKind::{of(&Payload) -> PayloadKind, class(self) -> &'static str}`;
  - `Delivery { from, seq, sent_tick, kind: PayloadKind, version: Option<u64>, to: NodeId, outcome: Outcome, hops: u32 }`;
  - `Sim::{set_delivery_log(&mut self, on: bool), deliveries(&self) -> &[Delivery]}`;
  - `Metrics.station_received: u64`;
  - `skein export-run … --deliveries true`.

- [ ] **Step 1: Write the failing tests**

In `channel.rs`'s tests, beside `delivery_classes_conserve_routed_and_direct_reception_outcomes`:
```rust
    #[test]
    fn the_delivery_log_holds_one_outcome_per_receiver_and_conserves_every_class() {
        let (pos, t, r) = (chain(), flat(), spec());
        let mut c = RadioChannel::new(LinkCache::new(&pos, &t, &r, &[]));
        for from in 0..pos.len() as u32 { c.send(msg(from, Dest::Broadcast)); }
        let (mut inboxes, mut sent, mut log) = (vec![Vec::new(); pos.len()], Vec::new(), Vec::new());
        let delivered = c.deliver_observed(&air(&pos, &t, &r, 9), &mut inboxes, &mut sent, Some(&mut log));
        assert_eq!(log.len(), pos.len() * (pos.len() - 1), "one outcome per (message, receiver)");
        assert_eq!(log.iter().filter(|d| d.outcome == Outcome::Delivered).count() as u64, delivered);
        let s = c.stats();
        let n = |o: Outcome| log.iter().filter(|d| d.outcome == o).count() as u64;
        assert_eq!((n(Outcome::LostToError), n(Outcome::Unreachable)), (s.lost_to_error, s.unreachable));
        assert!(log.windows(2).all(|w| (w[0].sent_tick, w[0].from, w[0].seq, w[0].to) < (w[1].sent_tick, w[1].from, w[1].seq, w[1].to)));
    }
```
In `sim.rs`'s tests:
```rust
    #[test]
    fn the_delivery_log_is_off_by_default_moves_no_digest_and_counts_what_the_station_receives() {
        let (mut off, mut on) = (Sim::new(cut_world(), 4), Sim::new(cut_world(), 4));
        on.set_delivery_log(true);
        let mut to_station = 0u64;
        for _ in 0..400 {
            off.step(); on.step();
            assert_eq!(off.digest(), on.digest());
            assert!(off.deliveries().is_empty());
            to_station += on.deliveries().iter().filter(|d| d.to == GROUND_STATION && d.outcome == Outcome::Delivered).count() as u64;
        }
        assert_eq!(on.metrics().station_received, to_station);
    }
```
And Review Focus 5's ideal half:
```rust
    #[test]
    fn on_the_ideal_channel_no_drone_ever_resends() {
        let mut s = custody_sim(1);
        s.set_delivery_log(true);
        s.apply(watch_area()).unwrap();
        let (mut from_drones, mut from_station) = (0, 0);
        for _ in 0..1200 {
            s.step();
            for d in s.deliveries().iter().filter(|d| d.kind == PayloadKind::Intent && d.to == 1) {
                if d.from == GROUND_STATION { from_station += 1 } else { from_drones += 1 }
            }
        }
        // Every drone held the order a tick after the station sent it, so no heartbeat was ever stale.
        assert_eq!(from_drones, 0);
        // The order at tick 1 and the re-broadcasts at 100, 200, …, 1100 (the copy sent at 1200 lands at 1201).
        assert_eq!(from_station, 12);
    }
```

In `crates/skein-cli/tests/cli.rs`, with its `world_copy`, `cut_world_file` and `check_export` (`:202`, `:1719`):
```rust
#[test]
fn an_export_without_deliveries_is_unchanged_and_with_them_lists_each_outcome() {
    let dir = world_copy("skein-cli-export-deliveries");
    let cut = cut_world_file(&dir);
    let bundle = Arc::new(load_bundle(&cut).unwrap());
    let (plain, logged) = (dir.join("plain.jsonl"), dir.join("logged.jsonl"));
    export_run(Arc::clone(&bundle), &cut, 1, 60, 10, &Arm::default(), &plain, false).unwrap();
    export_run(bundle, &cut, 1, 60, 10, &Arm::default(), &logged, true).unwrap();
    // Without the flag the export is the format as the strict reader knows it.
    check_export(&cut, Arm::default(), 1, 60, 10, false, &plain);
    assert!(!std::fs::read_to_string(&plain).unwrap().contains("deliveries"));
    let text = std::fs::read_to_string(&logged).unwrap();
    let ticks: Vec<&str> = text.lines().filter(|l| l.contains(r#""type":"tick""#)).collect();
    assert_eq!(ticks.len(), 6);
    assert!(ticks.iter().all(|l| l.contains(r#""deliveries":[{"#)), "every record carries the outcomes since the one before");
}
```
Run `cargo test --workspace`. Expected: compile errors.

- [ ] **Step 2: Implement**

`channel.rs`:
```rust
/// The kind of a message's payload, for the delivery log (OD36): each maps to one of M2 §4.1's classes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub enum PayloadKind { Heartbeat, RadioHeartbeat, PatrolArea, TrackReport, Coverage, CoverageSlice, Allocation, Intent }

impl PayloadKind {
    pub fn of(p: &Payload) -> Self {
        match p {
            Payload::Heartbeat(_) => Self::Heartbeat, Payload::RadioHeartbeat { .. } => Self::RadioHeartbeat,
            Payload::PatrolArea { .. } => Self::PatrolArea, Payload::TrackReport(_) => Self::TrackReport,
            Payload::Coverage { .. } => Self::Coverage, Payload::CoverageSlice { .. } => Self::CoverageSlice,
            Payload::Allocation { .. } => Self::Allocation, Payload::Intent(_) => Self::Intent,
        }
    }
    /// Its class's name (§4.1), as `DeliveryClasses` names its fields.
    pub fn class(self) -> &'static str {
        match self {
            Self::Intent | Self::PatrolArea => "intent", Self::Allocation => "coordination", Self::TrackReport => "reports",
            Self::Heartbeat | Self::RadioHeartbeat => "heartbeat", Self::Coverage | Self::CoverageSlice => "coverage",
        }
    }
}

/// A receiver's outcome for one message.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum Outcome { Delivered, LostToError, Unreachable }

/// One receiver's outcome for one message in step 4 (the OD36 delivery log): observation only, never state, off unless a
/// runner turns it on. `version` is a durable payload's own: an intent's version, a patrol area's sequence. `hops` is the
/// route's length, 1 for a one-way reception, 0 when not delivered.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Delivery { pub from: NodeId, pub seq: u32, pub sent_tick: u64, pub kind: PayloadKind, pub version: Option<u64>, pub to: NodeId, pub outcome: Outcome, pub hops: u32 }

fn version_of(p: &Payload) -> Option<u64> {
    match p { Payload::Intent(i) => Some(u64::from(i.version)), Payload::PatrolArea { seq, .. } => Some(*seq), _ => None }
}
```
- `DeliveryClasses::for_payload` matches on `PayloadKind::of(payload).class()`.
- `RadioChannel::deliver_observed` gains `mut log: Option<&mut Vec<Delivery>>`. Each outcome it counts also pushes, for
  receiver `v`, `Delivery { from, seq, sent_tick, kind, version, to: v, outcome, hops }`. `hops` is `tree.hop[v]`, or 1
  for a one-way reception, or 0 when not delivered.
- `deliver` passes `None`.
- `IdealChannel::deliver` gains the same parameter and pushes `Delivered` with `hops: 1` for each receiver.
- `ChannelModel::deliver_observed` forwards it.

`sim.rs`:
- `Metrics` gains `pub station_received: u64`, last. Its doc: "messages delivered to the ground station (node 0), for
  the strip's rate of what the station receives (F-7)".
- `Sim` gains `delivery_log: Option<Vec<Delivery>>`, `None` at `Sim::new`, outside `SimState`.
- Step 4:
```rust
        if let Some(log) = self.delivery_log.as_mut() { log.clear(); }
        st.metrics.messages_delivered += st.channel.deliver_observed(&air, &mut self.inboxes, &mut self.transmitted, self.delivery_log.as_mut());
        st.metrics.station_received += self.inboxes[GROUND_STATION as usize].len() as u64;
```
- And:
```rust
    /// Record each receiver's outcome in step 4 (the OD36 delivery log), from the next step on. Observation only: it changes
    /// no state and no digest. The WASM build never turns it on.
    pub fn set_delivery_log(&mut self, on: bool) { self.delivery_log = on.then(Vec::new); }
    /// This tick's outcomes, in delivery order; empty while the log is off.
    pub fn deliveries(&self) -> &[Delivery] { self.delivery_log.as_deref().unwrap_or(&[]) }
```
- `SNAPSHOT_FORMAT`'s comment gains "`; the station's received count`".

`export.rs`:
- `RunInfo` gains `pub deliveries: bool`. When it is set, the exporter buffers `sim.deliveries()` after each step.
- The next record takes the buffer as
  `#[serde(skip_serializing_if = "Option::is_none")] pub deliveries: Option<Vec<DeliveryRecord>>`, with
  `DeliveryRecord { tick, from, seq, sent_tick, kind, version, to, outcome, hops }`.
- `export_run` (`lib.rs:1341`) gains a last parameter, `deliveries: bool`, sets `RunInfo.deliveries`, and turns the log on
  with it. Every caller passes `false`: `cli.rs:2063`, `:2109`, `:2139`, `:2158`, `:2184` and `main.rs`'s `export-run`
  without the flag.
- `main.rs` accepts `--deliveries true`; `USAGE`'s export line gains `[--deliveries true]`.

- [ ] **Step 3: Test, regenerate, prove**

```bash
cargo test --workspace
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before
bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change final_digest
bash tools/parity/parity.sh
```
Only the digest moves, with `metrics.station_received` new in every summary. If anything else changed, **stop and report**.

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-engine/src/channel.rs crates/skein-engine/src/sim.rs crates/skein-engine/src/export.rs crates/skein-cli/src/lib.rs \
  crates/skein-cli/src/main.rs crates/skein-cli/tests/cli.rs docs/metrics/*.json
git commit -m "feat(engine): the OD36 delivery log, observation only, and the station's received count; export-run --deliveries"
```

---

### Task 6: The intent-delivery gate, `check-intent` on Cut Off

**Files:**
- Create:
  - `crates/skein-cli/src/intent.rs`;
  - `scenarios/inputs/cut-off-order.json`;
  - `docs/perf/m2c/check-intent.json`.
- Modify: `crates/skein-cli/src/{lib,main}.rs`, `crates/skein-cli/tests/cli.rs` and `.github/workflows/ci.yml` (owner
  approval).

**Interfaces.**
- Consumes:
  - Task 3's `DroneBrain::intent`, `Sim::station_intent`;
  - Task 4's `Coverage::seen`;
  - Task 5's `set_delivery_log`, `deliveries`, `PayloadKind`.
- Produces:
  - `skein_cli::intent::{check_intent, IntentCheck, SeedIntent, DroneDelivery, DESIGN_BOUND_S, COVERAGE_BOUND_S, COVERAGE_LOST_BOUND_S}`;
  - `skein check-intent --scenario FILE --inputs FILE --seeds N [--max-p90 S]`.

- [ ] **Step 1: Write the failing test** (`crates/skein-cli/tests/cli.rs`)

```rust
#[test]
fn check_intent_delivers_an_order_given_during_a_cut_to_every_cut_drone() {
    let mut b = skein_engine::testworld::radio_crossing_bundle(vec![LinkCut { nodes: vec![5, 6], from_s: 20.0, to_s: 50.0 }]);
    b.scenario.duration_s = 90.0;
    let order = vec![InputEntry::Operator(ScheduledInput { tick: 300, input: watch_area_input() })];
    let c = check_intent(&Arc::new(b), &order, 3, None).unwrap();
    assert!(c.passed, "{c:?}");
    for s in &c.seeds {
        assert!(s.all_delivered && s.coverage_ok, "{s:?}");
        assert_eq!(s.cut_off.iter().map(|d| d.drone).collect::<Vec<_>>(), vec![5, 6]);
        assert!(s.slowest_s.is_some_and(|x| x <= DESIGN_BOUND_S), "{s:?}");
    }
    assert_eq!(c.bound_s, c.seeds.iter().filter_map(|s| s.slowest_s).fold(0.0, f64::max).ceil());
    assert!(check_intent(&Arc::new(skein_engine::testworld::crossing_bundle()), &[], 1, None).is_err(), "it needs an order");
}
```
`watch_area_input()` is the CLI test file's helper if it has one; else this test defines it as the Junction-west square
`intent.rs` uses. Run `cargo test -p skein-cli -- check_intent`. Expected: compile error.

- [ ] **Step 2: Implement `crates/skein-cli/src/intent.rs`**

```rust
//! `skein check-intent` (M2 spec §13's intent delivery, D18; the old M2b exit criterion's coverage agreement). For each
//! order the station turns into a version, the drones outside its true two-way component on that tick are cut off (this
//! plan's R11). Each one's delay is the connected time, the ticks it shares a component with a holder, until it holds the
//! version; its attempts are the intent receptions tried at it meanwhile (the delivery log). One sample per seed: the
//! slowest cut-off drone's delay. After the last scripted cut ends, every custody drone must reach, for every cell observed
//! before, the newest tick any drone held then, within `COVERAGE_BOUND_S`, or `COVERAGE_LOST_BOUND_S` where a coverage
//! reception was lost meanwhile. A runner, not evaluator state (R10): it reads the simulation's public state each tick.

use crate::{CliError, per_seed, scheduled_sim};
use serde::Serialize;
use skein_engine::channel::{Outcome, PayloadKind};
use skein_engine::jamming::InputEntry;
use skein_engine::scenario::tick_of;
use skein_engine::{DT, ScenarioBundle, Sim};
use skein_model::msg::{GROUND_STATION, NodeId};
use std::sync::Arc;

/// The design bound after a heal (§4.2), reported: the share of deliveries within it.
pub const DESIGN_BOUND_S: f64 = 12.0;
pub const COVERAGE_BOUND_S: f64 = 60.0;
pub const COVERAGE_LOST_BOUND_S: f64 = 120.0;

#[derive(Debug, Serialize)]
pub struct DroneDelivery { pub drone: NodeId, pub version: u32, pub delay_s: Option<f64>, pub attempts: u32 }

#[derive(Debug, Serialize)]
pub struct SeedIntent {
    pub seed: u64,
    pub cut_off: Vec<DroneDelivery>,
    pub all_delivered: bool,
    /// The slowest cut-off drone's delay, s; `None` when one never held its version.
    pub slowest_s: Option<f64>,
    pub coverage_agreed_s: Option<f64>,
    pub coverage_lost: bool,
    pub coverage_ok: bool,
}

#[derive(Debug, Serialize)]
pub struct IntentCheck {
    pub scenario: String,
    pub inputs: usize,
    /// The gate's bound on X(⌈0.9·n⌉): given (`--max-p90`), or this run's X(n) rounded up, the first baseline (D18).
    pub bound_s: f64,
    pub baseline: bool,
    pub p90_s: Option<f64>,
    pub max_s: Option<f64>,
    pub within_design_share: f64,
    pub attempts_mean: f64,
    pub seeds: Vec<SeedIntent>,
    pub passed: bool,
}

/// The order statistic X(k) of `xs` (1-based), `None` when any sample is missing.
fn order_stat(xs: &[Option<f64>], k: usize) -> Option<f64> {
    let mut v: Vec<f64> = xs.iter().copied().collect::<Option<Vec<f64>>>()?;
    v.sort_by(f64::total_cmp);
    v.get(k.max(1) - 1).copied()
}

fn seed_run(bundle: &Arc<ScenarioBundle>, inputs: &[InputEntry], seed: u64) -> Result<SeedIntent, CliError> {
    let sc = &bundle.scenario;
    let mut sim = scheduled_sim(Arc::clone(bundle), seed, inputs)?;
    sim.set_delivery_log(true);
    let fleet = sc.fleet.count();
    let comp = |s: &Sim, n: NodeId| s.radio().map_or(0, |c| c.links().component(n as usize));
    let held = |s: &Sim, d: NodeId| s.drone(d).map_or(0, |x| x.brain.intent().version);
    let heal = sc.link_cuts.iter().map(|c| tick_of(c.to_s)).max();
    // Per (version, cut-off drone): connected ticks so far, attempts, delivered delay.
    let mut track: Vec<(u32, NodeId, u64, u32, Option<u64>)> = Vec::new();
    let (mut known, mut target, mut agreed, mut lost) = (0u32, Vec::<(u32, u64)>::new(), None, false);
    for _ in 0..bundle.duration_ticks() {
        sim.step();
        let t = sim.tick();
        let v = sim.station_intent().version;
        for version in known + 1..=v {
            let gs = comp(&sim, GROUND_STATION);
            track.extend((1..=fleet).filter(|&d| comp(&sim, d) != gs).map(|d| (version, d, 0, 0, None)));
        }
        known = v;
        for (version, d, connected, attempts, delivered) in track.iter_mut().filter(|x| x.4.is_none()) {
            *attempts += sim.deliveries().iter().filter(|x| x.to == *d && x.kind == PayloadKind::Intent && x.version.is_some_and(|w| w >= u64::from(*version))).count() as u32;
            if held(&sim, *d) >= *version { *delivered = Some(*connected); continue; }
            let c = comp(&sim, *d);
            let holder = comp(&sim, GROUND_STATION) == c || (1..=fleet).any(|h| h != *d && held(&sim, h) >= *version && comp(&sim, h) == c);
            *connected += u64::from(holder);
        }
        let grid = sim.mission().grid;
        let seen = |s: &Sim, d: NodeId, cell: u32| s.drone(d).and_then(|x| x.brain.custody()).map_or(u64::MAX, |b| b.coverage().seen(cell));
        if Some(t) == heal {
            target = (0..grid.len() as u32).filter_map(|cell| {
                let m = (1..=fleet).filter_map(|d| sim.drone(d).and_then(|x| x.brain.custody()).map(|b| b.coverage().seen(cell))).max().unwrap_or(0);
                (m > 0).then_some((cell, m))
            }).collect();
        }
        if let Some(h) = heal && t > h && agreed.is_none() {
            lost |= sim.deliveries().iter().any(|x| x.outcome == Outcome::LostToError && x.kind.class() == "coverage");
            if t.is_multiple_of(10) && target.iter().all(|&(cell, m)| (1..=fleet).all(|d| seen(&sim, d, cell) >= m)) { agreed = Some(t - h); }
        }
    }
    let cut_off: Vec<DroneDelivery> = track.iter().map(|&(version, drone, _, attempts, delivered)| DroneDelivery { drone, version, delay_s: delivered.map(|k| k as f64 * DT), attempts }).collect();
    let all_delivered = cut_off.iter().all(|d| d.delay_s.is_some());
    let slowest_s = all_delivered.then(|| cut_off.iter().filter_map(|d| d.delay_s).fold(0.0, f64::max));
    let coverage_agreed_s = agreed.map(|k| k as f64 * DT);
    let bound = if lost { COVERAGE_LOST_BOUND_S } else { COVERAGE_BOUND_S };
    let coverage_ok = heal.is_none() || coverage_agreed_s.is_some_and(|s| s <= bound);
    Ok(SeedIntent { seed, cut_off, all_delivered, slowest_s, coverage_agreed_s, coverage_lost: lost, coverage_ok })
}

pub fn check_intent(bundle: &Arc<ScenarioBundle>, inputs: &[InputEntry], seeds: u64, max_p90: Option<f64>) -> Result<IntentCheck, CliError> {
    if !inputs.iter().any(|e| matches!(e, InputEntry::Operator(_))) {
        return Err(CliError(format!("{}: check-intent needs an operator order (--inputs)", bundle.scenario.name)));
    }
    let list: Vec<u64> = (1..=seeds).collect();
    let seeds: Vec<SeedIntent> = per_seed(&list, |s| seed_run(bundle, inputs, s)).into_iter().collect::<Result<_, _>>()?;
    let samples: Vec<Option<f64>> = seeds.iter().map(|s| s.slowest_s).collect();
    let n = samples.len();
    let p90_s = order_stat(&samples, (9 * n).div_ceil(10));
    let max_s = order_stat(&samples, n);
    let bound_s = max_p90.unwrap_or_else(|| max_s.map_or(f64::INFINITY, f64::ceil));
    let deliveries: Vec<&DroneDelivery> = seeds.iter().flat_map(|s| &s.cut_off).collect();
    let share = |f: &dyn Fn(&DroneDelivery) -> bool| deliveries.iter().filter(|d| f(d)).count() as f64 / deliveries.len().max(1) as f64;
    let passed = seeds.iter().all(|s| s.all_delivered && s.coverage_ok) && p90_s.is_some_and(|p| p <= bound_s);
    Ok(IntentCheck {
        scenario: bundle.scenario.name.clone(), inputs: inputs.len(), bound_s, baseline: max_p90.is_none(), p90_s, max_s,
        within_design_share: share(&|d| d.delay_s.is_some_and(|x| x <= DESIGN_BOUND_S)),
        attempts_mean: deliveries.iter().map(|d| f64::from(d.attempts)).sum::<f64>() / deliveries.len().max(1) as f64,
        seeds, passed,
    })
}
```
- `lib.rs`: `pub mod intent;` and `pub use intent::check_intent;`. `scheduled_sim` becomes `pub(crate)`.
- `main.rs`, `USAGE` gains `  check-intent --scenario FILE --inputs FILE --seeds N [--max-p90 S]`:
```rust
        "check-intent" => {
            flags.accept(command, &["scenario", "inputs", "seeds", "max-p90"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let inputs = read_inputs(Some(Path::new(flags.required("inputs")?)), &bundle)?;
            let max = flags.get("max-p90").map(|v| v.parse::<f64>().map_err(|e| CliError(format!("--max-p90: {e}")))).transpose()?;
            let c = check_intent(&bundle, &inputs, flags.number("seeds", 34u64)?, max)?;
            emit(to_json(&c), None)?;
            if !c.passed { return Err(CliError(format!("intent delivery failed: p90 {:?} s against {} s, or an undelivered version or coverage", c.p90_s, c.bound_s))); }
            Ok(())
        }
```
`scenarios/inputs/cut-off-order.json`, the parity input's order:
```json
[
  { "tick": 3300, "input": { "AddWatchArea": { "name": "East corridor", "priority": 2.0, "polygon": [
    { "e": 7000.0, "n": 4000.0 }, { "e": 8500.0, "n": 4000.0 }, { "e": 8500.0, "n": 5000.0 }, { "e": 7000.0, "n": 5000.0 }
  ] } } }
]
```

- [ ] **Step 3: The first baseline, then the gate**

```bash
cargo test --workspace && cargo build --release -p skein-cli
mkdir -p docs/perf/m2c
./target/release/skein check-intent --scenario scenarios/cut-off.json --inputs scenarios/inputs/cut-off-order.json --seeds 34 > docs/perf/m2c/check-intent.json
B=$(node -p 'require("./docs/perf/m2c/check-intent.json").bound_s')
./target/release/skein check-intent --scenario scenarios/cut-off.json --inputs scenarios/inputs/cut-off-order.json --seeds 34 --max-p90 "$B" > target/check-intent.json
```
- **Stop and report**, committing nothing, if any seed has `all_delivered: false` or `coverage_ok: false`, or `bound_s` is
  over 60 s: the order would not have landed within a minute of the heal.
- The second run passes on the same seeds by construction (D6: "the same seeds with unchanged code pass
  deterministically").
- The bound is never regenerated after this commit.

In `.github/workflows/ci.yml`'s `gates` job (**the owner approves this hunk at the PR**, M2c-Q6):
- the matrix becomes `gate: [custody, contact, mast, interference-quiet, interference-contested, intent]`;
- after the contested step, with `B` written as the literal measured above:
```yaml
      - name: Cut Off intent delivery, 34 seeds (M2c, D18)
        if: matrix.gate == 'intent'
        run: ./target/release/skein check-intent --scenario scenarios/cut-off.json --inputs scenarios/inputs/cut-off-order.json --seeds 34 --max-p90 B
```
Its comment records the desktop's wall time for the 34 seeds, measured here, and that the runner's time is mostly the
release build, as `check-mast`'s comment does.

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
bash tools/metrics/summaries.sh --check
git add crates/skein-cli/src/intent.rs crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs crates/skein-cli/tests/cli.rs scenarios/inputs/cut-off-order.json \
  docs/perf/m2c/check-intent.json .github/workflows/ci.yml
git commit -m "feat(cli): check-intent gates intent delivery on Cut Off, seeds 1-34, from its first baseline (D18), with coverage agreement after the heal"
```

- [ ] **Step 5: Review.** A fresh `autonomy-reviewer` on Tasks 3–6. It checks:
  - D18's sample and order statistic;
  - that "cut off" is R11's truth reading, used by the evaluator only;
  - that attempts count only versions ≥ v;
  - that CI runs the gate.

---

### Task 7: The stranded-side climb (§7.4)

**Files:**
- Create: `crates/skein-autonomy/src/climb.rs`.
- Modify: `crates/skein-autonomy/tests/custody.rs` (the deaf custodian's climb).
- Modify:
  - `crates/skein-model/src/params.rs:357-411` (`Helpers`, `CustodyParams.helpers`);
  - `crates/skein-model/src/msg.rs` (`RelayPlan` and `Payload::RelayPlan`: the climbed drone's descent reads it, and Task 8
    sends it);
  - `crates/skein-autonomy/src/{lib,custody}.rs`;
  - `crates/skein-engine/src/channel.rs` (`PayloadKind::RelayPlan`, of class coordination);
  - `crates/skein-engine/src/sim.rs` (`DroneBrain::climb`, tests);
  - `crates/skein-cli/src/lib.rs:123-180` (`Arm.helpers`) and `crates/skein-cli/src/main.rs:40-41` (`ARM_FLAGS`), with
    `crates/skein-cli/tests/cli.rs`.

**Interfaces.**
- Consumes: Task 1's `Heartbeat.{climbed, value}` and `value_of`.
- Produces:
  - `skein_model::params::Helpers { None, Climb }` and `CustodyParams.helpers`;
  - `skein_autonomy::climb::{Stranded, Climb, Teammate, CLIMB_AFTER_TICKS, CLIMB_EVERY_TICKS, CLIMB_MIN_TICKS, HEARD_TICKS, PLAN_LIVE_TICKS}`;
  - `Stranded::{hear(&mut self, inbox, me), step(&mut self, now, me, own_value, heard_station, helpers) -> bool, climb() -> Option<Climb>, teammates() -> &BTreeMap<NodeId, Teammate>}`;
  - `CustodyBrain::{climb, teammates}` and `DroneBrain::climb() -> Option<Climb>`;
  - `Arm.helpers: Option<Helpers>` and the flag `--helpers none|climb`.

- [ ] **Step 1: Write the failing tests**

`climb.rs`'s unit tests:
```rust
    fn beat(from: NodeId, sent_tick: u64, value: f64, climbed: bool) -> Message {
        Message { from, seq: 0, to: Dest::Broadcast, sent_tick, payload: Payload::Heartbeat(Heartbeat {
            pos: Vec3::new(0.0, 0.0, 500.0), vel: Vec3::ZERO, activity: Activity::Search, held: None, heard_station: Some(0),
            intent_version: 0, climbed, value, guarded: false }) }
    }
    fn plan(sent_tick: u64, seq: u32, release: Vec<NodeId>) -> Message {
        Message { from: GROUND_STATION, seq: 0, to: Dest::Broadcast, sent_tick, payload: Payload::RelayPlan(RelayPlan { seq, release }) }
    }
    /// Drone `me` with value `mine`, hearing teammates `(id, value, climbed)` every tick, the station last heard at tick 0.
    fn at(me: NodeId, mine: f64, mates: &[(NodeId, f64, bool)], now: u64) -> Option<Climb> {
        let mut s = Stranded::default();
        let inbox: Vec<Message> = mates.iter().map(|&(id, v, c)| beat(id, now - 1, v, c)).collect();
        s.hear(&inbox, me);
        s.step(now, me, mine, Some(0), Helpers::Climb);
        s.climb()
    }

    #[test]
    fn the_lowest_value_climbs_10_s_after_the_station_was_last_heard_ties_to_the_lower_id() {
        let mates = [(2, 0.4, false), (3, 0.2, false)];
        assert_eq!(at(1, 0.2, &mates, 99), None, "9.9 s");
        assert!(at(1, 0.2, &mates, 100).is_some(), "lowest, tying 3 by the lower id");
        assert_eq!(at(3, 0.2, &[(1, 0.2, false), (2, 0.4, false)], 100), None);
        assert_eq!(at(2, 0.4, &[(1, 0.2, false), (3, 0.2, false)], 100), None);
    }

    #[test]
    fn the_next_lowest_climbs_every_20_s_up_to_half_the_drones_it_hears() {
        // Five drones: the cap is ⌊5/2⌋ = 2 climbers. Drone 1 is climbed.
        let mates = [(1, 0.1, true), (3, 0.5, false), (4, 0.6, false), (5, 0.7, false)];
        assert_eq!(at(2, 0.3, &mates, 299), None, "one allowed before 30 s");
        assert!(at(2, 0.3, &mates, 300).is_some(), "the next-lowest at 30 s");
        let two = [(1, 0.1, true), (2, 0.3, true), (4, 0.6, false), (5, 0.7, false)];
        assert_eq!(at(3, 0.5, &two, 900), None, "never past half");
    }

    #[test]
    fn a_drone_that_hears_no_teammate_climbs_at_10_s_whatever_its_value() {
        assert!(at(4, 50.0, &[], 100).is_some(), "a deaf custodian: §7.4's exception");
    }

    #[test]
    fn a_climbed_drone_descends_only_on_a_live_release_and_never_within_30_s() {
        let mut s = Stranded::default();
        s.step(100, 1, 0.1, Some(0), Helpers::Climb);
        assert!(s.climb().is_some());
        s.hear(&[plan(150, 1, vec![1])], 1);
        assert!(s.step(399, 1, 0.1, Some(390), Helpers::Climb), "29.9 s after climbing");
        assert!(s.step(300 + 150, 1, 0.1, Some(440), Helpers::Climb), "the plan from 150 is 30 s old: not live");
        s.hear(&[plan(455, 2, vec![1])], 1);
        assert!(!s.step(460, 1, 0.1, Some(450), Helpers::Climb), "released, live and 36 s after climbing");
        s.hear(&[plan(470, 3, vec![2])], 1);
        assert!(!s.step(480, 1, 0.1, Some(470), Helpers::Climb));
    }

    #[test]
    fn without_helpers_no_drone_climbs() {
        let mut s = Stranded::default();
        assert!(!s.step(10_000, 1, 0.0, Some(0), Helpers::None));
    }
```

`crates/skein-autonomy/tests/custody.rs`, with its `Run` (`:43-84`) (Review Focus 3):
```rust
#[test]
fn a_deaf_custodian_climbs_at_10_s_and_keeps_its_slot() {
    let mut r = Run::new();
    r.w.custody.helpers = Helpers::Climb;
    // Drone 1 claims the vehicle by tick 19 (as `a_searching_drone_claims…`). It never hears the station or a teammate: deaf.
    r.tick(1, &[], &[]);
    r.tick(9, &[], &[]);
    r.watch(10, 110);
    assert!(r.brain.climb().is_some_and(|c| (c.tick, c.rank, c.heard) == (100, 0, 1)));
    assert!(matches!(r.brain.duty(), Duty::Custody { .. }), "it carries on with its task");
    let m = r.out.motion.unwrap();
    assert_eq!(m.agl, r.w.params.max_agl, "at the top of the band");
}
```

In `sim.rs`'s tests:
```rust
    #[test]
    fn with_helpers_a_cut_pair_climbs_one_drone_and_never_on_the_ideal_channel() {
        let helped = |mut b: ScenarioBundle| { b.scenario.custody.helpers = Helpers::Climb; Arc::new(b) };
        let mut cut = Sim::new(helped(radio_crossing_bundle(vec![cut(vec![5, 6], 20.0, 80.0)])), 2);
        let mut ideal = Sim::new(helped(crate::testworld::crossing_bundle()), 2);
        for _ in 0..700 { cut.step(); ideal.step(); assert!(ideal.drones().iter().all(|d| d.brain.climb().is_none())); }
        let climbed: Vec<NodeId> = cut.drones().iter().filter(|d| d.brain.climb().is_some()).map(|d| d.id).collect();
        assert_eq!(climbed.len(), 1, "two cut drones hear each other: the cap is one");
        assert!(climbed[0] == 5 || climbed[0] == 6);
    }
```
In `cli.rs`, `Arm { helpers: Some(Helpers::None), .. }.name()` reads `helpers none`, and `apply` sets
`custody.helpers`.

Run `cargo test --workspace`. Expected: compile errors.

- [ ] **Step 2: Implement**

`params.rs`:
```rust
/// Which help the stranded side may give itself (M2 spec §7.4, §17 item 5): none, or the climb. M2e adds relay tasks.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Helpers { #[default] None, Climb }

impl Helpers { pub fn is_none(&self) -> bool { *self == Self::None } }
```
`CustodyParams` gains, last:
```rust
    /// Help the stranded side gives itself (§7.4): `none` by default, so a scenario opts in (this plan's R12).
    #[serde(skip_serializing_if = "Helpers::is_none")]
    pub helpers: Helpers,
```
The default is `Helpers::None`. `skip_serializing_if` keeps every generated test world's JSON byte-equal.

`msg.rs`, appended after `CoverageSlice`:
```rust
    /// The station's relay plan (M2 spec §7.2): in M2c its release list only, the climbed drones it has released. M2e
    /// appends relay tasks and bridges.
    RelayPlan(RelayPlan),
```
And:
```rust
/// A station-authored relay plan (§7.2, §7.3). `seq` rises whenever the release list changes.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RelayPlan { pub seq: u32, pub release: Vec<NodeId> }
```
`channel.rs`: `PayloadKind` gains `RelayPlan`, of class `"coordination"`, and `version_of` gives `Some(u64::from(p.seq))`.

`crates/skein-autonomy/src/climb.rs`:
```rust
//! The stranded side (M2 spec §7.4; this plan's R13). A drone that has not heard the station for 10 s ranks itself and the
//! teammates it heard in the last 5 s by their heartbeat `value`. If it ranks lowest among those not climbed (ties to the
//! lower id), it climbs to the top of the band and carries on with its task. Every further 20 s without the station, the
//! next-lowest climbs too, up to half the drones it hears. It descends only when the station releases it, and never within
//! 30 s of climbing. It reads its own inbox only.

use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::msg::{GROUND_STATION, Message, NodeId, Payload};
use skein_model::params::Helpers;
use std::collections::BTreeMap;

pub const CLIMB_AFTER_TICKS: u64 = 100;
pub const CLIMB_EVERY_TICKS: u64 = 200;
pub const CLIMB_MIN_TICKS: u64 = 300;
pub const HEARD_TICKS: u64 = 50;
pub const PLAN_LIVE_TICKS: u64 = 150;

/// A teammate as this drone last heard it: its heartbeat's position, sent tick, value and climbed flag.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Teammate { pub pos: Vec3, pub sent_tick: u64, pub value: f64, pub climbed: bool }

/// When this drone climbed, its rank among those not yet climbed (the climbers before it), and the drones it heard.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Climb { pub tick: u64, pub rank: u8, pub heard: u8 }

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Stranded {
    teammates: BTreeMap<NodeId, Teammate>,
    climb: Option<Climb>,
    /// The newest plan heard from the station: its seq, sent tick, and whether its release list names this drone.
    plan: Option<(u32, u64, bool)>,
}

impl Stranded {
    pub fn climb(&self) -> Option<Climb> { self.climb }
    pub fn teammates(&self) -> &BTreeMap<NodeId, Teammate> { &self.teammates }

    pub fn hear(&mut self, inbox: &[Message], me: NodeId) {
        for m in inbox {
            match &m.payload {
                Payload::RelayPlan(p) if m.from == GROUND_STATION && self.plan.is_none_or(|(s, _, _)| p.seq >= s) => {
                    self.plan = Some((p.seq, m.sent_tick, p.release.contains(&me)));
                }
                _ if m.from != GROUND_STATION && m.from != me => {
                    if let Some(hb) = m.payload.heartbeat() && self.teammates.get(&m.from).is_none_or(|t| m.sent_tick >= t.sent_tick) {
                        self.teammates.insert(m.from, Teammate { pos: hb.pos, sent_tick: m.sent_tick, value: hb.value, climbed: hb.climbed });
                    }
                }
                _ => {}
            }
        }
    }

    /// Climb or descend at `now` (R13); returns whether this drone is climbed after it.
    pub fn step(&mut self, now: u64, me: NodeId, own_value: f64, heard_station: Option<u64>, helpers: Helpers) -> bool {
        self.teammates.retain(|_, t| now.saturating_sub(t.sent_tick) <= HEARD_TICKS);
        if let Some(c) = self.climb {
            let released = self.plan.is_some_and(|(_, sent, named)| named && now.saturating_sub(sent) <= PLAN_LIVE_TICKS);
            if released && now >= c.tick + CLIMB_MIN_TICKS { self.climb = None; }
            return self.climb.is_some();
        }
        let quiet = now.saturating_sub(heard_station.unwrap_or(0));
        if helpers != Helpers::Climb || quiet < CLIMB_AFTER_TICKS { return false; }
        let allowed = 1 + (quiet - CLIMB_AFTER_TICKS) / CLIMB_EVERY_TICKS;
        let group = self.teammates.len() as u64 + 1;
        let climbed = self.teammates.values().filter(|t| t.climbed).count() as u64;
        if climbed >= allowed.min((group / 2).max(1)) { return false; }
        let below = self.teammates.iter().filter(|(_, t)| !t.climbed)
            .filter(|&(&id, t)| t.value.total_cmp(&own_value).then(id.cmp(&me)).is_lt()).count();
        if below == 0 { self.climb = Some(Climb { tick: now, rank: climbed as u8, heard: group as u8 }); }
        self.climb.is_some()
    }
}
```
In `custody.rs`:
- `CustodyBrain` gains `stranded: Stranded`. `decide` calls `self.stranded.hear(view.inbox, view.id)` after the
  contact.
- After the round, `self.stranded.step(view.tick, view.id, value_of(&self.record), self.contact.heard(), view.custody.helpers)`.
- `motion` takes the climb into account:
```rust
        let mut cmd = /* today's command */;
        if self.stranded.climb().is_some() { cmd.agl = view.params.max_agl; }
        cmd
```
  `motion` returns that `cmd` (R14).
- The heartbeat's `climbed` reads `self.stranded.climb().is_some()`.
- It gains `pub fn climb(&self) -> Option<Climb>` and `pub fn teammates(&self) -> &BTreeMap<NodeId, Teammate>`.

`sim.rs`: `DroneBrain::climb(&self) -> Option<Climb>`, `None` for a patrol brain.
`SNAPSHOT_FORMAT`'s comment gains "`; each custody brain's stranded state (teammates heard, climb, the plan heard)`".

`crates/skein-cli/src/lib.rs`:
- `Arm` gains `pub helpers: Option<Helpers>`; `apply` sets `s.custody.helpers = h` when it is `Some`.
- `name` adds `helpers none` or `helpers climb`.

`main.rs`:
- `ARM_FLAGS` (`:41`) becomes `[&str; 5]` with `"helpers"`.
- `arm(flags)` (`:103`) builds the new field:
```rust
        helpers: match flags.get("helpers") {
            None => None,
            Some("none") => Some(Helpers::None),
            Some("climb") => Some(Helpers::Climb),
            Some(v) => return Err(CliError(format!("--helpers takes none or climb, found {v}"))),
        },
```
- `the_arm_flags_pick_an_arm_and_refuse_anything_else` (`:525`) gains both values and a refusal.
- `USAGE`'s ARM line gains `[--helpers none|climb]`.

- [ ] **Step 3: Test, and prove only the digest moved**

```bash
cargo test --workspace
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before && bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change final_digest
bash tools/parity/parity.sh
```
- Each custody brain's teammate record is new state, filled from heartbeats, so the digest moves.
- No committed scenario sets `helpers`, so no drone climbs and nothing else moves.

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-model/src/params.rs crates/skein-model/src/msg.rs crates/skein-autonomy/src/climb.rs crates/skein-autonomy/src/lib.rs \
  crates/skein-autonomy/src/custody.rs crates/skein-autonomy/tests/custody.rs crates/skein-engine/src/channel.rs \
  crates/skein-engine/src/sim.rs crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs crates/skein-cli/tests/cli.rs docs/metrics/*.json
git commit -m "feat(autonomy): the stranded-side climb: the lowest-value cut-off drone climbs at 10 s, the next every 20 s up to half it hears (M2 §7.4)"
```

- [ ] **Step 5: Review.** A fresh `autonomy-reviewer`. It checks:
  - R13 against §7.4: ranks among those not climbed, the cap, ties;
  - that the climb reads only the drone's own inbox and contact;
  - that the climbed drone keeps its duty;
  - that descent needs a live release and 30 s.

---

### Task 8: The station's release of climbed drones (§7.3, for climbers)

**Files:**
- Create: `crates/skein-autonomy/src/release.rs` and `crates/skein-autonomy/tests/release.rs`.
- Modify:
  - `crates/skein-model/src/view.rs:226-243` (`StationView.antenna_m`);
  - `crates/skein-autonomy/src/{lib,station}.rs`;
  - `crates/skein-autonomy/tests/{common/mod.rs, intent.rs}` and `crates/skein-engine/src/sim/radio_event_tests.rs:79-92`
    (`StationView` literals gain `antenna_m: 2.0`);
  - `crates/skein-engine/src/sim.rs` (step 7's view; tests) and `crates/skein-engine/src/lib.rs` (the re-export).

**Interfaces.**
- Consumes:
  - Task 1's `FleetEntry.{climbed, value}`;
  - Task 7's `RelayPlan` and `climb::PLAN_LIVE_TICKS`;
  - M2b's `RadioReport.{noise_dbm, neighbors}` and `StationView.radio_observation`.
- Produces:
  - `skein_autonomy::release::{Releases, Helper, Known, GROUPING_TICKS, RELEASE_TURN_TICKS, RECONNECT_HOLD_TICKS, PLAN_PERIOD_TICKS, DEAF_TICKS}`;
  - `skein_autonomy::release::reconnected(&FleetEntry, now: u64, contact_ticks: u64) -> bool`, re-exported by
    `skein-engine/src/lib.rs` as `skein_engine::reconnected` for the CLI;
  - `Releases::{helpers(), released(), groups()}` and `StationBrain::releases(&self) -> &Releases`;
  - `StationView.antenna_m: f64`.

- [ ] **Step 1: Write the failing tests** (`crates/skein-autonomy/tests/release.rs`)

```rust
//! The station's release of climbed drones (M2 spec §7.3; this plan's R15–R19), on the flat test world, every link inside
//! free-space range. The station-known graph comes from the neighbor lists the heartbeats carry.

mod common;
use common::{World, station_view, world};
use skein_autonomy::StationBrain;
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::{Dest, Heartbeat, Message, NodeId, Payload, RelayPlan};
use skein_model::radio_observation::{RadioNeighbor, RadioObservation, RadioReport};
use skein_model::view::{Activity, StationIntents};

/// A radio heartbeat from `from` at `sent_tick`: fresh contact with the station (`heard_station`), climbed or not, its
/// value, the nodes its radio lists, and its level.
fn beat(from: NodeId, sent_tick: u64, heard_station: u64, climbed: bool, value: f64, lists: &[NodeId], noise_dbm: f64) -> Message {
    let at = Vec3::new(1000.0 + 100.0 * f64::from(from), 1500.0, 500.0 + if climbed { 400.0 } else { 250.0 });
    Message { from, seq: 0, to: Dest::Broadcast, sent_tick, payload: Payload::RadioHeartbeat {
        heartbeat: Heartbeat { pos: at, vel: Vec3::ZERO, activity: Activity::Search, held: None, heard_station: Some(heard_station), intent_version: 0, climbed, value, guarded: false },
        radio: RadioReport { noise_dbm: Some(noise_dbm), measured_tick: Some(sent_tick), window_start_tick: Some(sent_tick), jammed: false,
            neighbors: lists.iter().map(|&n| RadioNeighbor { node: n, received_dbm: -60.0, heard_tick: sent_tick }).collect() } } }
}

/// One station step with the station's own neighbor table `own`; returns the plans it sent.
fn step(w: &World, s: &mut StationBrain, tick: u64, inbox: &[Message], own: &[NodeId]) -> Vec<RelayPlan> {
    let obs = RadioObservation { measurement: None, neighbors: own.iter().map(|&n| RadioNeighbor { node: n, received_dbm: -60.0, heard_tick: tick }).collect() };
    let mut view = station_view(w, tick, inbox);
    view.radio_observation = Some(&obs);
    let mut out = StationIntents::default();
    s.decide(&view, &mut out);
    out.outbox.into_iter().filter_map(|o| match o.payload { Payload::RelayPlan(p) => Some(p), _ => None }).collect()
}

/// Parallel helpers. The station lists 1 and 2; 1 and 2 list the station and 3; 3 lists 1 and 2. All three are heard every
/// 10 ticks but deaf (their reported `heard_station` stuck at 0) from tick 101, so the groupings at 150 and 200 hold
/// {1, 2, 3}. Drones 1 and 2 report `climbed` from 250, so each serves {1, 2, 3}. They hear the station again from 300, and
/// 3 from 400.
fn parallel(w: &World, s: &mut StationBrain, until: u64, noise_1: f64) -> Vec<(u64, RelayPlan)> {
    let mut plans = Vec::new();
    for t in (10..=until).step_by(10) {
        let hs = |from: u64| if t < from { 0 } else { t - 1 };
        let inbox = [
            beat(1, t - 1, hs(300), t >= 250, 0.1, &[0, 3], noise_1),
            beat(2, t - 1, hs(300), t >= 250, 0.2, &[0, 3], -102.0),
            beat(3, t - 1, hs(400), false, 0.5, &[1, 2], -102.0),
        ];
        plans.extend(step(w, s, t, &inbox, &[1, 2]).into_iter().map(|p| (t, p)));
    }
    plans
}

#[test]
fn a_helper_is_released_after_its_members_are_reconnected_for_10_s_and_two_parallel_helpers_never_together() {
    let w = world();
    let mut s = StationBrain::default();
    let plans = parallel(&w, &mut s, 1600, -102.0);
    assert_eq!(s.releases().helpers().keys().copied().collect::<Vec<_>>(), vec![1, 2]);
    assert_eq!(s.releases().helpers()[&1].served, vec![1, 2, 3], "the group at the last grouping before the flag");
    // 1 and 2 are reconnected from 300 and 3 from 400. The turns at 300 and 400 wait for 3's 10 s. The turn at 500 releases
    // the lower value, 1: from its pre-climb altitude, 250 m, it closes 43.5 dB to the station 470 m off. At 600, releasing 2
    // too would cut 3 off, so it is refused.
    assert_eq!(plans.first().map(|(t, p)| (*t, p.clone())), Some((500, RelayPlan { seq: 1, release: vec![1] })));
    assert!(plans.iter().all(|(_, p)| p.release == vec![1]), "never both");
    assert!(plans.windows(2).all(|w| w[1].0 - w[0].0 <= 50), "re-broadcast every 5 s while non-empty");
}

#[test]
fn a_climber_whose_own_link_would_not_clear_13_db_both_ways_is_kept() {
    let w = world();
    let mut s = StationBrain::default();
    // Drone 1 measured −40 dBm before and after climbing: no link into it clears 13 dB, so it stays; 2 is released instead.
    let plans = parallel(&w, &mut s, 600, -40.0);
    assert_eq!(plans.first().map(|(_, p)| p.release.clone()), Some(vec![2]));
}

#[test]
fn a_descended_drone_leaves_the_release_list_and_a_new_seq_goes_out_only_while_it_is_non_empty() {
    let w = world();
    let mut s = StationBrain::default();
    parallel(&w, &mut s, 600, -102.0);
    assert_eq!(s.releases().released(), &[1]);
    let after = step(&w, &mut s, 610, &[beat(1, 609, 609, false, 0.1, &[0, 3], -102.0)], &[1, 2]);
    assert!(after.is_empty() && s.releases().released().is_empty() && !s.releases().helpers().contains_key(&1));
}

#[test]
fn a_restore_inside_a_release_turn_resumes_identically() {
    let w = world();
    let mut direct = StationBrain::default();
    parallel(&w, &mut direct, 450, -102.0);
    let mut restored = direct.clone();
    // Clone is the in-crate stand-in; the engine's snapshot round trip is Task 9's Stranded resume test.
    for t in (460..=800).step_by(10) {
        let inbox = [beat(1, t - 1, t - 1, true, 0.1, &[0, 3], -102.0), beat(2, t - 1, t - 1, true, 0.2, &[0, 3], -102.0), beat(3, t - 1, t - 1, false, 0.5, &[1, 2], -102.0)];
        assert_eq!(step(&w, &mut direct, t, &inbox, &[1, 2]), step(&w, &mut restored, t, &inbox, &[1, 2]), "tick {t}");
    }
}
```
`common::station_view` gains `antenna_m: 2.0`. `tests/intent.rs`'s `StationView` literal gains it too.

Run `cargo test -p skein-autonomy -- release`. Expected: compile errors.

- [ ] **Step 2: Implement `crates/skein-autonomy/src/release.rs`**

```rust
//! The station's release of climbed drones (M2 spec §7.3, the climbers' part; relay tasks are M2e's). Every 5 s the station
//! groups the cut-off drones, silent and deaf alike, by §9's single-linkage predicate over their last reports; a drone whose
//! heartbeat first shows `climbed` becomes a helper serving the group it belonged to then (alone if never grouped), with its
//! pre-climb altitude and level from its heartbeat before. Each 10 s turn releases at most one helper: lowest value first,
//! ties to the lower id, a failure skipped. Only while every member it serves has been reconnected for 10 s, or no drone is
//! cut off; only if every node of the station's two-way component stays in it without the helper and every helper already
//! released; and only if, from its position at its pre-climb altitude, the model predicts a two-way link clearing 13 dB both
//! ways to a component node that is no helper, its receiver NI the larger of its pre-climb and current levels. The release
//! list goes out as a `RelayPlan` every 5 s while non-empty, until each listed drone's heartbeat shows it descended.

use crate::station::{Contact, FleetEntry};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::msg::{Dest, GROUND_STATION, NodeId, Payload, RelayPlan};
use skein_model::radio::{self, RadioParams};
use skein_model::radio_observation::RadioReport;
use skein_model::terrain::Terrain;
use skein_model::view::{Outgoing, StationIntents};
use std::collections::BTreeMap;

pub const GROUPING_TICKS: u64 = 50;
pub const RELEASE_TURN_TICKS: u64 = 100;
pub const RECONNECT_HOLD_TICKS: u64 = 100;
pub const PLAN_PERIOD_TICKS: u64 = 50;
pub const DEAF_TICKS: u64 = 100;

/// A climbed drone the station may release: the members it serves (ascending), and from its last heartbeat before the flag,
/// its altitude above the ground and its level.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Helper { pub served: Vec<NodeId>, pub pre_climb_agl: f64, pub pre_noise_dbm: Option<f64>, pub since: u64 }

/// What a release step reads: the station's own knowledge.
pub struct Known<'a> {
    pub now: u64,
    pub fleet: &'a BTreeMap<NodeId, FleetEntry>,
    pub reports: &'a BTreeMap<NodeId, RadioReport>,
    pub own: Option<&'a RadioReport>,
    pub fleet_count: u32,
    pub contact_ticks: u64,
    pub terrain: &'a Terrain,
    pub radio: &'a RadioParams,
    /// The station's antenna position: its ground position at its own antenna height (`StationView.antenna_m`).
    pub station: Vec3,
}

/// Reconnected (§7.2): heard, with a `heard_station` within 10 s. The one reading the station's grouping, its trigger and
/// the reconnect runner share.
pub fn reconnected(e: &FleetEntry, now: u64, contact_ticks: u64) -> bool {
    e.contact(now, contact_ticks) == Contact::Heard && !e.deaf(now, DEAF_TICKS)
}

impl Known<'_> {
    fn heard(&self, id: NodeId) -> bool { self.fleet.get(&id).is_some_and(|e| e.contact(self.now, self.contact_ticks) == Contact::Heard) }
    pub fn reconnected(&self, id: NodeId) -> bool { self.fleet.get(&id).is_some_and(|e| reconnected(e, self.now, self.contact_ticks)) }
    fn noise(&self, id: NodeId) -> f64 {
        let r = if id == GROUND_STATION { self.own } else { self.reports.get(&id) };
        r.and_then(|r| r.noise_dbm).unwrap_or(self.radio.noise_floor_dbm)
    }
    /// Whether `a`'s current neighbor table lists `b`: the station's own, or a heard drone's last report (never a silent
    /// drone's stale list, §7.3).
    fn lists(&self, a: NodeId, b: NodeId) -> bool {
        let r = if a == GROUND_STATION { self.own } else if self.heard(a) { self.reports.get(&a) } else { None };
        r.is_some_and(|r| r.neighbors.iter().any(|n| n.node == b))
    }
    /// The nodes the station reaches over station-known two-way links without `out`: BFS in ascending id, sorted.
    fn component(&self, out: &[NodeId]) -> Vec<NodeId> {
        let mut seen = vec![false; self.fleet_count as usize + 1];
        let (mut queue, mut head) = (vec![GROUND_STATION], 0);
        seen[0] = true;
        while let Some(&u) = queue.get(head) {
            head += 1;
            for v in 0..=self.fleet_count {
                if !seen[v as usize] && !out.contains(&v) && self.lists(u, v) && self.lists(v, u) { seen[v as usize] = true; queue.push(v); }
            }
        }
        queue.sort_unstable();
        queue
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Releases {
    groups: Vec<Vec<NodeId>>,
    reconnected_since: BTreeMap<NodeId, u64>,
    helpers: BTreeMap<NodeId, Helper>,
    released: Vec<NodeId>,
    last_release: Option<u64>,
    plan_seq: u32,
    last_plan: Option<u64>,
}

impl Releases {
    pub fn helpers(&self) -> &BTreeMap<NodeId, Helper> { &self.helpers }
    pub fn released(&self) -> &[NodeId] { &self.released }
    pub fn groups(&self) -> &[Vec<NodeId>] { &self.groups }

    /// Drone `id`'s heartbeat first shows `climbed`; `pre` is its entry from the heartbeat before (R18).
    pub fn note_climb(&mut self, id: NodeId, pre: &FleetEntry, pre_noise_dbm: Option<f64>, terrain: &Terrain, now: u64) {
        let served = self.groups.iter().find(|g| g.contains(&id)).cloned().unwrap_or_else(|| vec![id]);
        let pre_climb_agl = pre.pos.u - terrain.height_at(pre.pos.horiz());
        self.helpers.insert(id, Helper { served, pre_climb_agl, pre_noise_dbm, since: now });
    }

    /// Drone `id`'s heartbeat shows it descended: no longer a helper, nor listed. Returns whether the list changed.
    pub fn note_descent(&mut self, id: NodeId) -> bool {
        self.helpers.remove(&id);
        let before = self.released.len();
        self.released.retain(|&r| r != id);
        before != self.released.len()
    }

    fn own_link(&self, k: &Known, id: NodeId, h: &Helper, comp: &[NodeId]) -> bool {
        let Some(e) = k.fleet.get(&id) else { return false };
        let at = e.pos.horiz();
        let a = at.with_up(k.terrain.height_at(at) + h.pre_climb_agl);
        let ni = h.pre_noise_dbm.unwrap_or(k.radio.noise_floor_dbm).max(k.noise(id));
        let up = k.radio.sinr_up_db();
        comp.iter().filter(|&&c| c != id && !self.helpers.contains_key(&c)).any(|&c| {
            let b = if c == GROUND_STATION { k.station } else { match k.fleet.get(&c) { Some(f) => f.pos, None => return false } };
            let l = radio::link_loss_db(k.terrain, a, b, k.radio);
            k.radio.received_dbm(id, c, l) - k.noise(c) >= up && k.radio.received_dbm(c, id, l) - ni >= up
        })
    }

    /// One station step. `groups`, on a grouping tick, is this step's grouping of the cut-off drones (each group's members
    /// ascending, groups by their lowest member), which the station computes by its single linkage (`cut_off_groups`).
    pub fn step(&mut self, k: &Known, descended: bool, groups: Option<Vec<Vec<NodeId>>>, out: &mut StationIntents) {
        for id in 1..=k.fleet_count {
            if k.reconnected(id) { self.reconnected_since.entry(id).or_insert(k.now); } else { self.reconnected_since.remove(&id); }
        }
        if let Some(g) = groups { self.groups = g; }
        let mut changed = descended;
        if k.now.is_multiple_of(RELEASE_TURN_TICKS) && !self.helpers.is_empty() {
            let cut_any = (1..=k.fleet_count).any(|d| !k.reconnected(d));
            let held = |m: &NodeId| self.reconnected_since.get(m).is_some_and(|&s| k.now >= s + RECONNECT_HOLD_TICKS);
            let mut order: Vec<(f64, NodeId)> = self.helpers.iter()
                .filter(|(id, h)| !self.released.contains(id) && (!cut_any || h.served.iter().all(held)))
                .map(|(&id, _)| (k.fleet.get(&id).map_or(0.0, |e| e.value), id)).collect();
            order.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            let comp = k.component(&self.released);
            for (_, id) in order {
                let mut without = self.released.clone();
                without.push(id);
                let after = k.component(&without);
                let keeps = comp.iter().filter(|n| !without.contains(n)).all(|n| after.binary_search(n).is_ok());
                if keeps && self.own_link(k, id, &self.helpers[&id], &comp) {
                    self.released.push(id);
                    (self.last_release, changed) = (Some(k.now), true);
                    break;
                }
            }
        }
        if changed { self.plan_seq += 1; }
        if !self.released.is_empty() && (changed || self.last_plan.is_none_or(|t| k.now >= t + PLAN_PERIOD_TICKS)) {
            self.last_plan = Some(k.now);
            out.outbox.push(Outgoing { to: Dest::Broadcast, payload: Payload::RelayPlan(RelayPlan { seq: self.plan_seq, release: self.released.clone() }) });
        }
    }
}
```
`station.rs`:
- `StationBrain` gains `releases: Releases` and `pub fn releases(&self) -> &Releases`.
- In the fleet update (`:194-217`), before inserting:
```rust
                let old = self.fleet.get(&msg.from).copied();
                let old_noise = self.fleet_radio.get(&msg.from).and_then(|r| r.noise_dbm);
                // … insert the entry and the report as today, then:
                match (hb.climbed, old.map(|o| o.climbed)) {
                    (true, Some(false)) => self.releases.note_climb(msg.from, old.as_ref().expect("matched"), old_noise, view.map.terrain, view.tick),
                    (false, Some(true)) => descended |= self.releases.note_descent(msg.from),
                    _ => {}
                }
```
- The single linkage is factored out of `regroup` as
  `fn single_linkage(&mut self, members: &[NodeId], view: &StationView<'_>) -> BTreeMap<NodeId, NodeId>`: each member to its
  group's lowest id, through the memo, BFS in ascending id as today. `regroup` calls it with the silent drones, unchanged in
  effect.
- The memo's `retain` stays on pairs of silent drones. A cut-off pair's prediction is made again at the next 5 s grouping
  when it was dropped; it is a pure function of the reports, so this changes no result (the memo's own doc).
- And:
```rust
    /// This step's grouping of the cut-off drones (§7.2's grouping, membership only, R16): silent and deaf alike, by the
    /// display groups' single linkage over their last reports. Each group's members ascending; groups by their lowest member.
    fn cut_off_groups(&mut self, view: &StationView<'_>) -> Vec<Vec<NodeId>> {
        let contact = TrackingParams::ticks(view.radio.contact_s, view.dt);
        let cut_off: Vec<NodeId> = self.fleet.iter().filter(|(_, e)| !release::reconnected(e, view.tick, contact)).map(|(&id, _)| id).collect();
        let mut groups: BTreeMap<NodeId, Vec<NodeId>> = BTreeMap::new();
        for (id, label) in self.single_linkage(&cut_off, view) { groups.entry(label).or_default().push(id); }
        groups.into_values().collect()
    }
```
- After `self.regroup(view)`:
```rust
        let groups = view.tick.is_multiple_of(GROUPING_TICKS).then(|| self.cut_off_groups(view));
        let gs = view.mission.ground_station;
        let known = Known {
            now: view.tick, fleet: &self.fleet, reports: &self.fleet_radio, own: self.radio.as_ref().map(RadioState::report),
            // The largest id the station has heard: it does not know N, and a drone never heard has no report to group or release.
            fleet_count: self.fleet.keys().next_back().copied().unwrap_or(0),
            contact_ticks: TrackingParams::ticks(view.radio.contact_s, view.dt), terrain: view.map.terrain, radio: view.radio,
            station: gs.with_up(view.map.terrain.height_at(gs) + view.antenna_m),
        };
        self.releases.step(&known, descended, groups, out);
```
  `known` borrows `self.fleet`, `self.fleet_radio` and `self.radio` while `self.releases` is borrowed mutably: disjoint
  fields, which the borrow checker allows inside `decide`. `descended` is the `bool` the fleet loop accumulated.

`view.rs`, `StationView` gains:
```rust
    /// The station's own antenna height above the ground, m, mast or not (M2 spec §10; M2a's R7 deferred it to its first
    /// user, the climbers' own-link check, §7.3).
    pub antenna_m: f64,
```
`sim.rs`:
- Step 7's view sets `antenna_m: sc.antenna_m(t)`.
- `SNAPSHOT_FORMAT`'s comment gains "`; the station's releases: cut-off groups, reconnected-since ticks, helpers with their
  served sets and pre-climb altitudes and levels, the release list, its turn and plan schedule`".

- [ ] **Step 3: Test**

```bash
cargo test --workspace
bash tools/metrics/summaries.sh --check
bash tools/parity/parity.sh
```
- No drone climbs in a committed scenario, so no plan is sent.
- `Releases` is new station state on every world (its reconnected-since ticks fill on the ideal channel too), so every
  summary's `final_digest` moves. Regenerate and prove nothing else did:
```bash
rm -rf target/metrics-before && cp -r docs/metrics target/metrics-before && bash tools/metrics/summaries.sh
node tools/metrics/unchanged.mjs target/metrics-before docs/metrics --may-change final_digest
```

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-model/src/view.rs crates/skein-autonomy/src/release.rs crates/skein-autonomy/src/lib.rs crates/skein-autonomy/src/station.rs \
  crates/skein-autonomy/tests/release.rs crates/skein-autonomy/tests/common/mod.rs crates/skein-autonomy/tests/intent.rs crates/skein-engine/src/sim.rs \
  crates/skein-engine/src/sim/radio_event_tests.rs crates/skein-engine/src/lib.rs docs/metrics/*.json
git commit -m "feat(autonomy): the station releases climbed drones one at a time, each only if the component and its own link hold (M2 §7.3)"
```

- [ ] **Step 5: Review.** A fresh `autonomy-reviewer`. It checks:
  - the trigger, the order and the skip;
  - the two exclusions in the component check;
  - the own-link check's endpoints and NI (R18) against §7.3;
  - that the graph comes from heard drones' lists only;
  - that no jammer site enters (§6.6);
  - that `antenna_m` is the station's own.

---

### Task 9: Stranded: its design, scenario, input logs, parity and summary

**Files:**
- Modify: `crates/skein-cli/src/coverage.rs` (the climb altitude; `--jammers on`), `main.rs`, `tests/cli.rs`.
- Create:
  - `docs/perf/m2c/stranded-design.md` and `docs/perf/m2c/coverage-stranded.json`;
  - `scenarios/stranded.json`;
  - `scenarios/inputs/stranded-order.json` and `scenarios/inputs/stranded-parity.json`;
  - `docs/metrics/stranded.json`.
- Modify: `tools/parity/cases.txt`, `tools/metrics/cases.txt`, `crates/skein-engine/src/sim.rs` (the resume test) and
  `web/src/alertCount.test.ts` (`CONTESTED_WORLDS` and `CONTESTED_REASONS`).

**Interfaces.**
- Consumes:
  - fleet groups (D23, landed in M2a's UI part: `scenario.rs:140-200`);
  - Task 7's `helpers`;
  - M2b's `interference::ni_at` and `JammerSpec::source`.
- Produces:
  - `coverage_map(b, cells, margin_db, jammed: bool)` and `CoverageMap.jammed`;
  - `skein coverage-map … --jammers on`;
  - the Stranded files.

- [ ] **Step 1: The design tool** (`coverage.rs`)

- `altitudes(b)` adds `b.scenario.drone.max_agl` when `b.scenario.custody.helpers == Helpers::Climb`: the climb altitude.
  Far Valleys and every other scenario keep their output.
- `coverage_map` gains `jammed: bool`. When it is set, every margin takes each receiver's NI from all the scenario's
  scripted jammers, their windows ignored:
```rust
/// Noise plus interference at `at` from every scripted jammer, on or not: the design reading of a contested site.
fn jammed_ni(b: &ScenarioBundle, at: Vec3, gain_dbi: f64) -> f64 {
    let sources: Vec<InterferenceSource> = b.scenario.jammers.iter().map(|j| j.source(&b.terrain)).collect();
    ni_at(&b.scenario.radio, &sources, at, gain_dbi, &|s, r| radio::link_loss_db(&b.terrain, s, r, &b.scenario.radio))
}
```
- `station_margin` gains the jammed reading: the minimum of drone → station (`received_dbm(1, 0, L) −
  jammed_ni(station)`) and station → drone (`received_dbm(0, 1, L) − jammed_ni(drone)`), each less `sinr_up_db()`.
- The pair margin takes each end's jammed NI.
- `CoverageMap` gains `pub jammed: bool`. `main.rs` accepts `--jammers on` (any other value refused); the output is
  unchanged without it.
- Test, in `cli.rs`: on Valley Watch (contested), the jammed map's 250 m station share is below the quiet map's. With no
  jammer, the jammed map equals the quiet one.

- [ ] **Step 2: Design Stranded (STOP rule)**

The design must give, with the scripted jammer on and no help: no two-way link from the subteam's area to the main team's
areas or the station at 250 m AGL, read at −2 dB (`−reach_margin_db`, M2a's no-bridge reading, `far-valleys-design.md`).
With the climb, at 400 m AGL, such a link must exist, read at +2 dB.

Candidates, in order; the first that meets both, and step 3's scratch run, is taken:
- **S1.** Fleet group 0: 40 custody drones from the station (5115, 5115), radius 300.
  - Fleet group 1: 6 custody drones from Far Valleys' island (9250, 7250), radius 150.
  - Areas: Valley Watch's five, plus "Far valley" (8400–10000, 8400–10000), P1.
  - No mast. One 10 W jammer at (7600, 6900), on from 120 s to the end; 900 s run; `custody.helpers: "climb"`.
- **S2.** S1's geometry with the jammer at 1 W.
- **S3.** S1 with the jammer at the valley's mouth (8400, 7600), 10 W.

For each, write the candidate to `scenarios/stranded.json` and run:
```bash
./target/release/skein coverage-map --scenario scenarios/stranded.json --jammers on --out target/stranded-map.json
./target/release/skein probe-jammers --scenario scenarios/stranded.json --powers 1,10 --out target/stranded-probe.json
```
Read the `areas` and `pairs` rows for "Far valley" against the main areas at 250 and 400 m.
**Stop and report to the owner** if S3 fails too, as Far Valleys' F1 → F2 → F3 rule did. No geometry outside these three is
tried without the owner.

- [ ] **Step 3: Confirm on the moving fleet** (scratch, before committing anything)

After Task 10's `check-reconnect` exists, run it here on 20 seeds; until then, run its body as a scratch test.
```bash
./target/release/skein check-reconnect --scenario scenarios/stranded.json --seeds 20 --helpers none > target/s-none.json
./target/release/skein check-reconnect --scenario scenarios/stranded.json --seeds 20 > target/s-climb.json
```
The candidate holds when:
- every seed has an episode in both arms;
- at least 18 of 20 no-help seeds are censored;
- every climb seed reconnects within 120 s.

Otherwise take the next candidate (step 2). **Task 10 lands before this step commits**: order the commits Task 9 step 1,
Task 10, then Task 9 steps 2–6.

- [ ] **Step 4: Write the scenario and its logs**

- `scenarios/stranded.json`: the chosen candidate, its fleet as a list of two groups (D23), `"custody": { "helpers":
  "climb" }`, `"channel": "radio"`, and its `jammers` entry.
- `docs/perf/m2c/stranded-design.md` records:
  - each candidate's readings and the run's figures;
  - why the taken one holds;
  - seed 1's episode start tick, E.
- `scenarios/inputs/stranded-order.json`: one `AddWatchArea` named "Canyon watch", priority 2.0, the square 8800–9600 east by
  7000–7600 north. Its tick is seed 1's episode start E plus 30 ticks, rounded up to a whole second: the order pends while
  the subteam is stranded and lands on the climb's heal (the headline).
- `scenarios/inputs/stranded-parity.json`: the same order, plus a `SetTrackPriority` on the track `(41, 0)` at tick 2,000,
  as the other parity inputs carry one. If that identity is not in the picture at 2,000 on seed 1, take the lowest identity
  that is, from `skein run --scenario scenarios/stranded.json --seed 1 --ticks 2000` with the parity inputs' first entry
  only.
- `docs/perf/m2c/coverage-stranded.json`: `coverage-map --jammers on` for the committed scenario.

- [ ] **Step 5: Cases, the resume test, and the world list**

`tools/parity/cases.txt` gains:
`stranded scenarios/stranded.json 1 9000 scenarios/inputs/stranded-parity.json`. Its resume at tick 4,500 falls with drones
climbed: the jammer stays on, so no climber is released.

`tools/metrics/cases.txt` gains `stranded scenarios/stranded.json 1`.

`sim.rs`'s tests (Review Focus 2):
```rust
    #[test]
    fn stranded_resumes_identically_with_a_drone_climbed() {
        let b = committed("stranded");
        let mut direct = Sim::new(Arc::clone(&b), 1);
        while direct.drones().iter().all(|d| d.brain.climb().is_none()) { direct.step(); assert!(direct.tick() < 3000, "a drone climbs"); }
        for _ in 0..70 { direct.step(); }
        let mut resumed = Sim::new(Arc::clone(&b), 1);
        resumed.load_snapshot(&direct.snapshot()).unwrap();
        for _ in 0..300 { direct.step(); resumed.step(); assert_eq!(direct.digest(), resumed.digest(), "tick {}", direct.tick()); }
    }
```
`web/src/alertCount.test.ts`:
- `CONTESTED_WORLDS` gains `'stranded'`.
- `CONTESTED_REASONS` gains `'stranded': "Stranded's canyon subteam is cut off by a jammer that stays on, by design (M2c):
  its silence and degradation are the scenario, not the steady-state operation ISA-18.2's rate lines describe."`
- The test requires every committed world in exactly one list.

- [ ] **Step 6: Test, generate, commit**

```bash
cargo test --workspace
bash tools/metrics/summaries.sh && git diff --exit-code -- docs/metrics ':!docs/metrics/stranded.json'
bash tools/parity/parity.sh
cd web && npx vitest run src/alertCount.test.ts; cd ..
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-cli/src/coverage.rs crates/skein-cli/src/main.rs crates/skein-cli/tests/cli.rs scenarios/stranded.json scenarios/inputs/stranded-order.json \
  scenarios/inputs/stranded-parity.json tools/parity/cases.txt tools/metrics/cases.txt crates/skein-engine/src/sim.rs web/src/alertCount.test.ts \
  docs/metrics/stranded.json docs/perf/m2c/stranded-design.md docs/perf/m2c/coverage-stranded.json
git commit -m "feat(scenarios): Stranded, a canyon subteam a jammer cuts off, designed from the coverage map at the climb altitude under the jammer"
```

---

### Task 10: The reconnect gate, `check-reconnect` on Stranded

**Files:**
- Create: `crates/skein-cli/src/reconnect.rs`, `docs/perf/m2c/check-reconnect.json` and
  `docs/perf/m2c/check-reconnect-none.json`.
- Modify: `crates/skein-cli/src/{lib,main}.rs`, `tests/cli.rs` and `.github/workflows/ci.yml` (owner approval).

**Interfaces.**
- Consumes:
  - Task 7's `DroneBrain::climb`, `Arm.helpers`;
  - Task 8's station fleet (`station_fleet`, `FleetEntry::{contact, deaf}`);
  - `Sim::noise_dbm`, `Sim::radio().links()`.
- Produces:
  - `skein_cli::reconnect::{check_reconnect, ReconnectCheck, SeedReconnect, ClimbLevel, ReconnectBounds}`;
  - `skein check-reconnect --scenario FILE --seeds N [--inputs FILE] [--max-median S --max-p90 S] [ARM]`.

- [ ] **Step 1: Write the failing test** (`cli.rs`)

```rust
#[test]
fn check_reconnect_finds_the_episode_and_censors_a_stranded_group_that_never_returns() {
    // Radio Crossing, drones 5 and 6 cut from 20 s for the rest of the run: an episode that never ends, censored.
    let mut b = skein_engine::testworld::radio_crossing_bundle(vec![LinkCut { nodes: vec![5, 6], from_s: 20.0, to_s: 600.0 }]);
    b.scenario.duration_s = 60.0;
    b.scenario.fleet = Fleet::Groups(vec![
        FleetSpec { count: 4, launch_center: Vec2::new(1500.0, 1500.0), launch_radius: 200.0, policy: Policy::Custody },
        FleetSpec { count: 2, launch_center: Vec2::new(1500.0, 1500.0), launch_radius: 200.0, policy: Policy::Custody },
    ]);
    b.scenario.jammers = vec![JammerSpec { site: Vec2::new(100.0, 100.0), height_m: 2.0, power_w: 0.001, gain_dbi: 3.0, bandwidth_mhz: 80.0, on: vec![[10.0, 60.0]] }];
    let c = check_reconnect(&Arc::new(b), &[], 2, None).unwrap();
    for s in &c.seeds {
        let e = s.episode_start_s.expect("the cut strands group 1 after the jammer's switch-on");
        assert!(e > 20.0 && e <= 25.1 && s.reconnect_s.is_none(), "{s:?}");
    }
    assert_eq!(c.censored, 2);
    assert!(!c.passed, "a p90 with every run censored fails");
}
```
`Fleet::Groups` is the landed variant name for a list of groups (`scenario.rs:140`); use it as landed. Run
`cargo test -p skein-cli -- check_reconnect`. Expected: compile error.

- [ ] **Step 2: Implement `crates/skein-cli/src/reconnect.rs`**

```rust
//! `skein check-reconnect` (M2 spec §13's time to reconnect, D6, D13): Stranded's subteam is fleet group 1. The episode is
//! the first after the first scripted jammer's switch-on in which no member is reconnected (§7.2: heard, with a heard_station
//! within 10 s; a deaf member does not end it), from its first tick to the first tick a member is reconnected again;
//! censored at the run's end. Reported beside it: when all members are reconnected and all heard, the climbed drones credited
//! with the reconnection (helpers that are articulation points between the reconnected member and the station in the true
//! two-way graph), each climbed drone's true level before and after its climb, and each order's landing. A runner (R10).

use crate::{CliError, per_seed, scheduled_sim};
use serde::Serialize;
use skein_engine::jamming::InputEntry;
use skein_engine::scenario::tick_of;
use skein_engine::{DT, ScenarioBundle, Sim};
use skein_model::msg::NodeId;
use std::sync::Arc;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct ReconnectBounds { pub median_s: f64, pub p90_s: f64 }

#[derive(Debug, Serialize)]
pub struct ClimbLevel { pub drone: NodeId, pub climbed_s: f64, pub before_dbm: f64, pub after_dbm: Option<f64> }

#[derive(Debug, Serialize)]
pub struct SeedReconnect {
    pub seed: u64,
    pub episode_start_s: Option<f64>,
    pub reconnect_s: Option<f64>,
    pub all_reconnected_s: Option<f64>,
    pub all_heard_s: Option<f64>,
    pub credited: Vec<NodeId>,
    pub climbs: Vec<ClimbLevel>,
    pub order_landed_s: Option<f64>,
}

#[derive(Debug, Serialize)]
pub struct ReconnectCheck {
    pub scenario: String,
    pub arm: Option<String>,
    pub seeds: Vec<SeedReconnect>,
    pub censored: usize,
    pub median_s: Option<f64>,
    pub p90_s: Option<f64>,
    pub bounds: ReconnectBounds,
    pub baseline: bool,
    pub passed: bool,
}

/// The station's reading of §7.2's "reconnected", the one rule its release trigger reads (`skein_engine::reconnected`).
fn reconnected(s: &Sim, id: NodeId) -> bool {
    s.station_fleet().get(&id).is_some_and(|e| skein_engine::reconnected(e, s.tick(), s.contact_ticks()))
}

/// The climbed drones whose removal disconnects `member` from the station in the true two-way graph.
fn credited(s: &Sim, member: NodeId) -> Vec<NodeId> {
    let Some(c) = s.radio() else { return Vec::new() };
    let l = c.links();
    let reach = |without: Option<NodeId>| {
        let mut seen = vec![false; l.nodes()];
        let (mut q, mut h) = (vec![0usize], 0);
        seen[0] = true;
        while let Some(&u) = q.get(h) { h += 1; for v in 0..l.nodes() { if !seen[v] && Some(v as NodeId) != without && l.linked(u, v) { seen[v] = true; q.push(v); } } }
        seen[member as usize]
    };
    if !reach(None) { return Vec::new(); }
    s.drones().iter().filter(|d| d.brain.climb().is_some() && !reach(Some(d.id))).map(|d| d.id).collect()
}

fn seed_run(b: &Arc<ScenarioBundle>, inputs: &[InputEntry], seed: u64) -> Result<SeedReconnect, CliError> {
    let sc = &b.scenario;
    let first = sc.fleet.groups()[0].count;
    let members: Vec<NodeId> = (first + 1..=sc.fleet.count()).collect();
    let on = sc.jammers.first().and_then(|j| j.on.first()).map_or(0, |w| tick_of(w[0]));
    let mut sim = scheduled_sim(Arc::clone(b), seed, inputs)?;
    let mut out = SeedReconnect { seed, episode_start_s: None, reconnect_s: None, all_reconnected_s: None, all_heard_s: None, credited: Vec::new(), climbs: Vec::new(), order_landed_s: None };
    let (mut start, mut end): (Option<u64>, Option<u64>) = (None, None);
    let mut was_climbed = vec![false; sc.fleet.count() as usize + 1];
    let mut last_ni = vec![sc.radio.noise_floor_dbm; sc.fleet.count() as usize + 1];
    let mut order: Option<(u32, u64)> = None;
    for _ in 0..b.duration_ticks() {
        sim.step();
        let t = sim.tick();
        for d in sim.drones() {
            let up = d.brain.climb().is_some();
            if up && !was_climbed[d.id as usize] { out.climbs.push(ClimbLevel { drone: d.id, climbed_s: t as f64 * DT, before_dbm: last_ni[d.id as usize], after_dbm: None }); }
            if let Some(c) = out.climbs.iter_mut().find(|c| c.drone == d.id && c.after_dbm.is_none())
                && d.kin.pos.u - b.terrain.height_at(d.kin.pos.horiz()) >= sc.drone.max_agl - 5.0 { c.after_dbm = Some(sim.noise_dbm(d.id)); }
            was_climbed[d.id as usize] = up;
            last_ni[d.id as usize] = sim.noise_dbm(d.id);
        }
        if order.is_none() && sim.station_intent().version >= 1 { order = Some((sim.station_intent().version, t)); }
        if t < on { continue; }
        let any = members.iter().any(|&m| reconnected(&sim, m));
        match (start, end) {
            (None, _) if !any => start = Some(t),
            (Some(_), None) if any => {
                end = Some(t);
                out.credited = members.iter().filter(|&&m| reconnected(&sim, m)).flat_map(|&m| credited(&sim, m)).collect();
                out.credited.sort_unstable();
                out.credited.dedup();
            }
            _ => {}
        }
        if let Some(s0) = start {
            if out.all_reconnected_s.is_none() && end.is_some() && members.iter().all(|&m| reconnected(&sim, m)) { out.all_reconnected_s = Some((t - s0) as f64 * DT); }
            if out.all_heard_s.is_none() && end.is_some() && sim.station_contact().filter(|c| members.contains(&c.id)).all(|c| c.heard) { out.all_heard_s = Some((t - s0) as f64 * DT); }
        }
        // The order's landing on the subteam, from the tick the station made its version, whenever that fell.
        if let Some((v, at)) = order && out.order_landed_s.is_none() && members.iter().all(|&m| sim.drone(m).is_some_and(|d| d.brain.intent().version >= v)) {
            out.order_landed_s = Some((t - at) as f64 * DT);
        }
    }
    out.episode_start_s = start.map(|s| s as f64 * DT);
    out.reconnect_s = start.zip(end).map(|(s, e)| (e - s) as f64 * DT);
    Ok(out)
}

fn order_stat(mut xs: Vec<f64>, k: usize) -> Option<f64> { xs.sort_by(f64::total_cmp); xs.get(k - 1).copied() }

pub fn check_reconnect(b: &Arc<ScenarioBundle>, inputs: &[InputEntry], seeds: u64, bounds: Option<ReconnectBounds>) -> Result<ReconnectCheck, CliError> {
    let sc = &b.scenario;
    if sc.fleet.groups().len() < 2 || sc.jammers.is_empty() { return Err(CliError(format!("{}: check-reconnect needs a second fleet group and a scripted jammer", sc.name))); }
    let list: Vec<u64> = (1..=seeds).collect();
    let seeds: Vec<SeedReconnect> = per_seed(&list, |s| seed_run(b, inputs, s)).into_iter().collect::<Result<_, _>>()?;
    let n = seeds.len();
    let times: Vec<f64> = seeds.iter().filter_map(|s| s.reconnect_s).collect();
    let censored = n - times.len();
    // A censored run sorts after every finite time: the k-th smallest exists only while k ≤ the finite count (D6).
    let median_s = order_stat(times.clone(), n.div_ceil(2));
    let p90_s = order_stat(times.clone(), (9 * n).div_ceil(10));
    let baseline = bounds.is_none();
    let bounds = bounds.unwrap_or(ReconnectBounds {
        median_s: order_stat(times.clone(), (6 * n).div_ceil(10)).map_or(f64::INFINITY, f64::ceil),
        p90_s: order_stat(times.clone(), (24 * n).div_ceil(25)).map_or(f64::INFINITY, f64::ceil),
    });
    let stranded = seeds.iter().all(|s| s.episode_start_s.is_some());
    let passed = stranded && censored * 5 <= 2 * n && censored * 25 <= n
        && median_s.is_some_and(|m| m <= bounds.median_s) && p90_s.is_some_and(|p| p <= bounds.p90_s);
    Ok(ReconnectCheck { scenario: sc.name.clone(), arm: None, seeds, censored, median_s, p90_s, bounds, baseline, passed })
}
```
The census rule reads §13 over 100 seeds: more than 40 censored fails the median and more than 4 fails the p90. It scales as
40 % and 4 % for other seed counts: `censored * 5 <= 2 * n` and `censored * 25 <= n`. The baseline's order statistics are
X(60) and X(96) of 100: ⌈0.6·n⌉ and ⌈0.96·n⌉.

`main.rs`, `USAGE` gains `  check-reconnect --scenario FILE --seeds N [--inputs FILE] [--max-median S --max-p90 S] [ARM]`:
```rust
        "check-reconnect" => {
            flags.accept(command, &[&["scenario", "seeds", "inputs", "max-median", "max-p90"][..], &ARM_FLAGS].concat())?;
            let arm = arm(&flags)?;
            let bundle = arm_bundle(&flags, &arm)?;
            let inputs = read_inputs(flags.get("inputs").map(Path::new), &bundle)?;
            let bounds = match (flags.get("max-median"), flags.get("max-p90")) {
                (Some(m), Some(p)) => Some(ReconnectBounds { median_s: m.parse().map_err(|e| CliError(format!("--max-median: {e}")))?, p90_s: p.parse().map_err(|e| CliError(format!("--max-p90: {e}")))? }),
                (None, None) => None,
                _ => return Err(CliError("--max-median and --max-p90 go together".into())),
            };
            let mut c = check_reconnect(&bundle, &inputs, flags.number("seeds", 100u64)?, bounds)?;
            c.arm = arm.name();
            emit(to_json(&c), None)?;
            if !c.passed && bounds.is_some() { return Err(CliError(format!("time to reconnect failed: median {:?}, p90 {:?}, censored {}", c.median_s, c.p90_s, c.censored))); }
            Ok(())
        }
```
`arm(&flags)` and `arm_bundle(&flags, &arm)` are `main.rs`'s landed parse of `ARM_FLAGS` (`:103`, `:129`), which
`check-custody` uses.

- [ ] **Step 3: Baselines, then the gate**

```bash
cargo test --workspace && cargo build --release -p skein-cli
S="--scenario scenarios/stranded.json --seeds 100 --inputs scenarios/inputs/stranded-order.json"
./target/release/skein check-reconnect $S > docs/perf/m2c/check-reconnect.json
./target/release/skein check-reconnect $S --helpers none > docs/perf/m2c/check-reconnect-none.json
M=$(node -p 'require("./docs/perf/m2c/check-reconnect.json").bounds.median_s'); P=$(node -p 'require("./docs/perf/m2c/check-reconnect.json").bounds.p90_s')
./target/release/skein check-reconnect $S --max-median "$M" --max-p90 "$P" > target/check-reconnect.json
```
- **Stop and report**, committing nothing, if the climb baseline has a seed without an episode, more than 4 censored seeds,
  or `p90_s` over 120 s.
- The no-help arm is reported, not gated, censored at the run's end.

In `.github/workflows/ci.yml` (**the owner approves this hunk**, M2c-Q6):
- the matrix gains `reconnect`;
- with `M` and `P` the literals measured above:
```yaml
      - name: Stranded time to reconnect, climb arm, 100 seeds (M2c, D6, D13)
        if: matrix.gate == 'reconnect'
        run: ./target/release/skein check-reconnect --scenario scenarios/stranded.json --seeds 100 --inputs scenarios/inputs/stranded-order.json --max-median M --max-p90 P
```
Its comment records the desktop's wall time for 100 seeds, measured here.

- [ ] **Step 4: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && python tools/check_boundary.py
git add crates/skein-cli/src/reconnect.rs crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs crates/skein-cli/tests/cli.rs .github/workflows/ci.yml \
  docs/perf/m2c/check-reconnect.json docs/perf/m2c/check-reconnect-none.json
git commit -m "feat(cli): check-reconnect gates Stranded's climb arm over 100 seeds from its first baseline, the no-help arm paired (D6, D13)"
```

- [ ] **Step 5: Review.** A fresh `autonomy-reviewer` on Tasks 7–10. It checks:
  - the episode against §13's definition, a deaf member included;
  - the census rules and order statistics;
  - that credit reads truth in the runner only;
  - the design note's STOP rule;
  - that the two arms are paired (same seeds and inputs).

---

### Task 11: Budgets and paired evidence

**Files:**
- Create: `docs/perf/m2c/wasm-tick.json`, `docs/perf/m2c/bench.json` and `docs/perf/m2c/arms.json`.

- [ ] **Step 1: The WASM tick, on a quiet machine**

Run the interference guard first (`docs/perf/m1-5/measurements.md`'s procedure; `tools/perf/m2b-process-guard.ps1`).
A run the guard rejects is discarded, and recorded in `docs/perf/m2c/measurements.md` with its reason.
```bash
bash tools/parity/parity.sh
for s in valley-watch-contested stranded cut-off; do node tools/perf/wasm-tick.mjs scenarios/$s.json > target/wt-$s.json; done
node -e 'const fs=require("fs"); fs.writeFileSync("docs/perf/m2c/wasm-tick.json", JSON.stringify(["valley-watch-contested","stranded","cut-off"].map(k=>JSON.parse(fs.readFileSync(`target/wt-${k}.json`,"utf8"))), null, 2)+"\n")'
```
- **The gate:** every entry's `meanTickMs` ≤ 3.0. Valley Watch (contested) is §12's heaviest; Stranded carries the climb and
  the release. Otherwise **stop and report**.
- The slowest batch is reported, as M2b reported it. The 5 s grouping's single-tick cost is read from it.

- [ ] **Step 2: The scale probe** (reported, never gated; OD32)

```bash
S=./target/release/skein
$S bench --scenario scenarios/valley-watch-radio.json --warm-up 3000 --ticks 300 --drones 200 > target/b200.json
$S bench --scenario scenarios/valley-watch-radio.json --warm-up 3000 --ticks 100 --drones 500 > target/b500.json
node -e 'const fs=require("fs"); fs.writeFileSync("docs/perf/m2c/bench.json", JSON.stringify([200,500].map(n=>JSON.parse(fs.readFileSync(`target/b${n}.json`,"utf8"))), null, 2)+"\n")'
```

- [ ] **Step 3: Paired figures**

```bash
$S check-custody --scenario scenarios/stranded.json --seeds 20 --min 0 > target/st-climb.json
$S check-custody --scenario scenarios/stranded.json --seeds 20 --min 0 --helpers none > target/st-none.json
$S check-custody --scenario scenarios/stranded.json --seeds 20 --min 0 --jammers off > target/st-quiet.json
node -e '
const fs=require("fs"); const r=(f)=>JSON.parse(fs.readFileSync(f,"utf8"));
const rc=r("docs/perf/m2c/check-reconnect.json"), rn=r("docs/perf/m2c/check-reconnect-none.json"), ci=r("docs/perf/m2c/check-intent.json");
fs.writeFileSync("docs/perf/m2c/arms.json", JSON.stringify({
  stranded_20_seeds: { custody: { climb: r("target/st-climb.json").mean, no_help: r("target/st-none.json").mean, jammer_off: r("target/st-quiet.json").mean } },
  stranded_100_seeds: { reconnect: { climb: { median_s: rc.median_s, p90_s: rc.p90_s, censored: rc.censored }, no_help: { median_s: rn.median_s, p90_s: rn.p90_s, censored: rn.censored } },
    order_landed_s: rc.seeds.map(s=>s.order_landed_s) },
  cut_off_34_seeds: { intent: { p90_s: ci.p90_s, max_s: ci.max_s, within_design_share: ci.within_design_share, attempts_mean: ci.attempts_mean } },
}, null, 2)+"\n")'
```

- [ ] **Step 4: Commit**

```bash
git add docs/perf/m2c/wasm-tick.json docs/perf/m2c/bench.json docs/perf/m2c/arms.json docs/perf/m2c/measurements.md
git commit -m "docs(perf): M2c budgets: the WASM tick on Valley Watch (contested), Stranded and Cut Off; the scale probe; paired arms"
```

---

### Task 12: The web suite on the engine's new behavior

**Files:**
- Modify:
  - `web/src/ui/fixtures/alert-logs.json` (generated) and `tools/fixtures/alert-logs.mjs` (only if an excerpt moved);
  - the e2e scenes this task re-pins (each listed in the commit);
  - `docs/perf/m1-5/c-alerts.json` (regenerated).
- No web application code.

Task 4 changed every radio world's behavior from the start. Smoke, capture and readability scenes pinned on Cut Off seed 1
(OD26's five-second scene, T006's loss, T014 as D25·#5) or on the contested world may have moved. This task keeps the suite
green without touching the application, as M2a's engine part re-pointed one smoke test (the controller's ruling of
2026-10-01).

- [ ] **Step 1: Regenerate the alert logs and run the unit tests**

```bash
bash tools/parity/parity.sh
node tools/fixtures/alert-logs.mjs
cd web && npm ci && npm run wasm && npm run lint && npm run typecheck && npm test; cd ..
```
`alert-logs.mjs`' excerpts name their cases: Cut Off seed 1's T006 drop at 3,299, and seed 4's T016 at 4,827. If an excerpt
no longer holds its case, re-pick it in `alert-logs.mjs`. The rule: the first seed in 1..=20, and the first track number, that
shows the case, with the comment saying so; scan with `skein run --seed N` and the events. A web unit test whose expectation
then changes is **stopped and reported**, not edited.

- [ ] **Step 2: The smoke suite, then the opt-in suites**

```bash
cd web && npm run build && npm run smoke -- --workers=1; cd ..
cd web && CAPTURE=1 npx playwright test e2e/capture-m2a.spec.ts --workers=1; cd ..
cd web && READABILITY=1 npx playwright test --grep @readability --workers=1; cd ..
cd web && ALERTS=1 npx vitest run src/alertCount.test.ts; cd ..
```
For each failing scene:
- scan seeds 1–3 (or ticks around the pin) for the tick that shows the scene's premise, as M2a's `unheld-scan` did;
- re-pin it there, with a comment naming the scan;
- record each scan in `docs/perf/m2c/repins.md`: the scene, the old pin, the new pin, and why.

A scene whose premise holds at no tick of seeds 1–3 is **stopped and reported**. `docs/perf/m1-5/c-alerts.json` is
regenerated by the `ALERTS=1` run; every gated custody world's figures must be byte-identical (the custody worlds are ideal),
and the contested worlds' figures are reported.

- [ ] **Step 3: Commit**

```bash
git add web/src/ui/fixtures/alert-logs.json tools/fixtures/alert-logs.mjs docs/perf/m1-5/c-alerts.json docs/perf/m2c/repins.md web/e2e/smoke.spec.ts \
  web/e2e/readability.spec.ts web/e2e/capture-m2a.spec.ts
git commit -m "test(web): the alert logs regenerated and the radio scenes re-pinned to the engine's healed coverage, each with its scan"
```
Stage only the e2e files that changed.

---

### Task 13: Close-out

**Files:**
- Create: `docs/releases/m2c-heal.md` (its engine half; the UI part completes it).
- Modify: `docs/roadmap.md`, `docs/specs/2026-09-28-m2-contested-design.md` and `CLAUDE.md`.

- [ ] **Step 1: Every gate, from clean**

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh && bash tools/metrics/summaries.sh --check && node --test 'tools/metrics/*.test.mjs' && node tools/fixtures/alert-logs.mjs --check
S=./target/release/skein
$S handoff --scenario scenarios/ridge-handoff.json --seeds 100
$S check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-after.json
node tools/metrics/same-custody.mjs docs/perf/m2b/custody.json target/custody-after.json
$S check-contact --scenario scenarios/cut-off.json --seeds 20
$S check-mast --scenario scenarios/far-valleys.json --seeds 20
$S check-interference --scenario scenarios/valley-watch-radio.json --seeds 20
$S check-interference --scenario scenarios/valley-watch-contested.json --seeds 20 --require-activation true
$S check-intent --scenario scenarios/cut-off.json --inputs scenarios/inputs/cut-off-order.json --seeds 34 --max-p90 B
$S check-reconnect --scenario scenarios/stranded.json --seeds 100 --inputs scenarios/inputs/stranded-order.json --max-median M --max-p90 P
cd web && npm ci && npm run wasm && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke; cd ..
```
- `B`, `M` and `P` are the committed bounds.
- Every M2a and M2b gate must still pass on the healed engine: Cut Off's contact, Far Valleys' mast and both D24 runners.
  If one fails, **stop and report**; a gate is never relaxed.
- The preview uses port 5190. If it is busy, report it, and never stop a process you did not start.

- [ ] **Step 2: The boundary review.** A fresh `autonomy-reviewer`, M2c's part of §10's "reviews M2a–M2c for leaks past
  `LocalView`". It checks:
  - `LocalView.guarded` and `StationView.antenna_m` (own state);
  - that `RelayPlan` and the heartbeat fields are node-authored content;
  - that no decision reads a link, a component, a jammer or the delivery log.

  Its report goes to `docs/perf/m2c/boundary-review.md`.

- [ ] **Step 3: `docs/releases/m2c-heal.md`, the engine half** (one page; each claim cites a test or a committed file)

1. **Headline, engine.** "A cut-off drone climbs to relay, and the order lands when the mesh heals." Cite:
   - `check-reconnect.json`'s median and p90 against `check-reconnect-none.json`'s censored count;
   - `arms.json`'s `order_landed_s`;
   - `check-intent.json`'s p90 and max.
2. **What landed**, one bullet per task, each naming its test.
3. **Intent:** D21's rule, R4's formalization of D17 with the three harness cases, the 10 s re-broadcast, and receipt.
4. **Coverage:** slices and the agreement figures (`check-intent.json`'s `coverage_agreed_s`).
5. **The climb and release:** R13 and §7.3's checks; each climbed drone's level before and after
   (`check-reconnect.json`'s `climbs`).
6. **Stranded:** the design note, the STOP rule, and the candidate taken.
7. **Evidence table:** `wasm-tick.json`, `bench.json`, `arms.json`, both gates, and the regenerated summaries named with
   what moved: bytes (Task 1), behavior on radio worlds (Task 4), `station_received` (Task 5), and digests only
   (Tasks 2, 3, 7, 8).
8. **D11:** capacity stays in M2e (R1). M2c set the intent baseline without shedding; M2e re-runs it with shedding.
9. **Honest limits:**
   - §3.6's simplifications;
   - R10's departure from §11 (runners, not evaluator state);
   - planning groups without ids (R16);
   - a drone first heard already climbed is never released (R18);
   - the delivery log's export depends on the external format document (M2c-Q4);
   - helpers off in every scenario but Stranded (R12);
   - the 5 s grouping's single-tick cost when many drones are cut off at once.
10. **Reviews** and dispositions; `repins.md`.
11. **Carried forward:**
    - to the UI part: the frame contract, events and receipt display;
    - to M2e: capacity and the shed re-run, group and task ids, relay tasks, `full` helpers;
    - to M2d: the coverage layer if the owner places it there (M2c-Q8).

The study note is M2d's: §14 gives "the M2 release and study notes" to M2d's engine list, so M2c writes none.

- [ ] **Step 4: The roadmap, the spec and `CLAUDE.md`**

`docs/roadmap.md`:
- the status paragraph adds "M2c Heal's engine part: intent anti-entropy and receipt, coverage slices, the climb and its
  release, Stranded";
- the M2 row and its links gain the plan and the release note;
- the carried items' M2 row marks done the heartbeat guard flag (its engine half) and the generic OD36 delivery log;
- it records M2c-Q1–Q10's answers.

M2 spec:
- §14's M2c Heal entry gains "*Engine part done (date; [release note](../releases/m2c-heal.md))*", with the gates' measured
  figures;
- §16's rows D17, D18 and D21 gain "Built (M2c)";
- §11 gains a sentence on R10.

`CLAUDE.md`'s Commands, after `check-mast`:
```text
- `./target/release/skein check-intent --scenario scenarios/cut-off.json --inputs scenarios/inputs/cut-off-order.json --seeds 34 --max-p90 B` — intent delivery after Cut Off's heal (D18)
- `./target/release/skein check-reconnect --scenario scenarios/stranded.json --seeds 100 --inputs scenarios/inputs/stranded-order.json --max-median M --max-p90 P` — Stranded's time to reconnect on the climb arm (`--helpers none` the paired arm)
- Arm flags gain `--helpers none|climb`; `coverage-map` gains `--jammers on`; `export-run` gains `--deliveries true`
```

- [ ] **Step 5: Commit**

```bash
git add docs/releases/m2c-heal.md docs/roadmap.md docs/specs/2026-09-28-m2-contested-design.md CLAUDE.md docs/perf/m2c/boundary-review.md
git commit -m "docs: M2c Heal engine release note, roadmap, the spec's built rows and the commands"
```

---

## Self-review against the spec

| Requirement | Where |
|---|---|
| §14 M2c engine: the version rule (D21) | Task 2 |
| Intent anti-entropy with D17's backoff; the 10 s re-broadcast; receipt | Tasks 2, 3 (R4, R5) |
| Coverage slices (§4.3); the old M2b coverage exit criterion | Tasks 4, 6 |
| The stranded-side climb (§7.4) | Task 7 |
| §7.3's release checks for climbers: one at a time; the climber's own link | Task 8 |
| Stranded, with fleet groups | Task 9 |
| Evidence: intent delivery on Cut Off 1–34 (D18) | Task 6 |
| Evidence: reconnect on Stranded 1–100, no help against climb (D6, D13) | Task 10 |
| §12's WASM tick at M2c ("healing from M2c") | Task 11 |
| §10's boundary changes listed and reviewed | Global Constraints; Task 13 step 2 |
| §11 state in `SimState`; parity with Stranded; resume with a drone climbed | Tasks 1, 3, 7, 8, 9 |
| Carried: OD36's delivery log | Task 5 |
| Carried: Cut Off's committed order log | Task 6 (R21) |
| Carried: the heartbeat guard flag, engine half | Task 1; the log in the UI part |
| Carried: the strip's station-received count, engine half | Task 5; the strip in the UI part |
| D11: capacity's placement | R1 |
| Release note; roadmap; spec rows; no study note (M2d's) | Task 13 |

**Placeholder scan.** Only measured values are open: the bounds `B`, `M`, `P`, Stranded's episode tick `E` and the chosen
candidate. Each has the command that produces it, the file that holds it and the rule that acts on it.

**Type consistency.** The names hold across tasks:
- `Heartbeat`'s four fields and `Own`;
- `IntentSync`, `Receipt`, `MissionIntent.refresh_tick`;
- `PayloadKind`, `Outcome`, `Delivery`;
- `Helpers`, `Stranded`, `Climb`, `Teammate`;
- `Releases`, `Helper`, `Known`, `RelayPlan`;
- `check_intent` and `check_reconnect`.
