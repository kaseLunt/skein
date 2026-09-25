# M1b Search and Custody Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drones stop patrolling at random. They search the scenario's mission areas with a shared coverage grid, divide the confirmed tracks among themselves with a consensus-based auction, watch each held vehicle from a scored observation point, hand custody over before a ridge breaks line of sight, and explain every choice in a decision record. The web app draws custody links from custodians to the tracks they hold. The Ridge Handoff, Crossing, Convergence and Valley Watch (M1) checks measure the result.

**Architecture:** Search, the auction, the road forecast, observation planning and the custody brain are new modules in `skein-autonomy`. They read only `LocalView`: the public map, the new public mission data (areas, coverage grid, search cells), their own parameters and their own tracks. A new `DroneBrain::Custody` variant owns M1a's `Perception`, gossips coverage and claims as two new payloads, and reports only the tracks it holds. The engine gains:
- a custody rule in the evaluator;
- the Ridge Handoff check, which is evaluator code and reads truth, with a tall-ridge diagnostic that tells terrain limits from algorithm misses;
- two generated test worlds and the Valley Watch (M1) scenario;
- a custody-link frame layer that the web app draws.

**Tech Stack:** Rust 1.93.0 (edition 2024), wasm-bindgen 0.2.128 via wasm-pack, React 19, three 0.185 (its bundled `three/examples/jsm/lines` for wide lines), @react-three/fiber 9, zustand 5, Vite 8, Vitest 4, Playwright 1.61. No new dependencies.

**Spec:** [`docs/specs/2026-09-24-skein-design.md`](../specs/2026-09-24-skein-design.md). Read these sections:
- §2 (principles and content boundary), §4.2 (information boundary), §5.1 (tick order), §5.3 (motion and the planned fleet), §5.5 (scenarios: mission areas and priorities);
- §6.3 (fusion), §6.4 (search), §6.5 (custody allocation), §6.6 (anticipatory handoff), §6.7 (decision records), §6.8 (evaluator), §6.10 (upgrade triggers);
- §7.2 (custody links), §8.1 (tests: property tests and the behaviour scenarios), §8.2 (budgets), §12 (CBBA re-targeted to sensing custody), §13 (M1 exit criteria).

Two earlier documents are inputs:
- The M1a plan (`docs/plans/2026-09-24-m1a-sense-and-track.md`) is the style reference and describes the code this plan builds on.
- The M1a release note (`docs/releases/m1a.md`) lists the carried-forward items this plan resolves.

**Scope.** M1 is split into three plans:
- **M1a** (merged): sensing, tracking, fusion and the operator picture.
- **M1b** (this plan):
  - realistic multirotor flight with the operating floor enforced;
  - the identity rules for report fusion;
  - scenario mission areas with priorities;
  - search (§6.4), the custody auction (§6.5) and anticipatory make-before-break handoff (§6.6);
  - decision records exposed through the existing `query('drone', id)` path (§6.7);
  - the custody rule and time to first detection in the evaluator (§6.8);
  - the Ridge Handoff, Crossing and Valley Watch (M1) scenarios, and Convergence as property tests;
  - the Ridge Handoff criterion amended in the spec to the definition the owner chose;
  - custody links in the web app (§7.2);
  - the M1b release note and study note.
- **M1c**: symbols, lenses, selection and the "Why?" panel that renders these decision records, timeline events, the HUD custody summary, operator inputs (priority watch areas, high priority), readability checks, look-ahead snapshots, README, Vercel and the M1 release.

M1b stays single-type: every drone is the multirotor row of §5.3's planned fleet.

## Global Constraints

- Repository root: `C:\Users\kasel\source\repos\skein` (Windows; run shell commands in Git Bash unless noted). Line endings LF (`.gitattributes`).
- Rust toolchain `1.93.0`, edition `2024`, `resolver = "3"`, target `wasm32-unknown-unknown` for the WASM crate.
- Tick rate 10 Hz; `DT = 0.1` s. Snapshots every 100 ticks. Tick order is spec §5.1: inputs, world, sensing, channel, decisions, intents, ground station, evaluator.
- Determinism (in `skein-model`, `skein-autonomy` and `skein-engine`):
  - `f64` arithmetic uses only `+ − × ÷ sqrt`, and `sin/cos/atan2/log/exp` come from `libm`.
  - Never use `f64::sin` and the like, `mul_add`, `powi`, `%` on floats, `HashMap`/`HashSet`, the wall clock, threads, I/O or globals.
  - Clippy (`clippy.toml`) enforces what it can express. Float `%`, threads, I/O, globals and the randomness rule are enforced by review.
  - Threads are allowed only in `skein-cli`. Its seed sweeps (`skein handoff`, `skein check-custody`) run whole simulations in parallel and collect the results in seed order.
- Randomness: world draws only via `skein_model::rng::draw`, and agent draws only via `LocalView::rng()`. M1b adds no stream. The custody brain draws nothing: every tie breaks by drone id, slot order or cell order.
- Information boundary: `skein-autonomy` must never depend on `skein-engine` (checked by `tools/check_boundary.py`).
  - Search, the auction, the forecast, observation planning and the custody brain read only `LocalView`: the public map (terrain, roads), `MissionPublic` (ground station, mission areas, coverage grid, search cells), their own parameters, detections and tracks, and received messages.
  - Truth-reading code (sensing, the evaluator and the Ridge Handoff check) lives only in `skein-engine` and feeds nothing back.
- Content boundary: no weapons, targeting-for-engagement, effectors or damage models. Vehicles have unknown affiliation.
  - Drones *observe* vehicles and hold *custody* of tracks. Code, docs and UI never call a vehicle a target and never use "engage" or "strike".
  - A search flies to a *goal* cell. The only `target` left is M0's `DecisionRecord::target`, the point a drone is flying to.
- Drone flight (owner direction, Task 1): a small ISR multirotor.
  - Cruise 15 m/s, maximum 20 m/s, horizontal acceleration 5 m/s², no separate turn-rate limit.
  - Climb 6 m/s, descent 4 m/s.
  - Operating band 120–400 m above ground (AGL). The 120 m floor applies to every command.
  - Search at 250 m AGL; observation altitudes 150, 250 and 350 m AGL; terrain guard 60 m AGL.
- Rust crate versions: `libm = "0.2.16"`, `serde = "1.0.229"`, `serde_json = "1.0.151"`, `postcard = "1.1.3"`, `blake3 = "1.8.7"`, `wasm-bindgen = "0.2.128"`, `js-sys = "0.3.105"`, `proptest = "1.11.0"`, `criterion = "0.8.2"`. M1b adds no dependency.
- Web versions: `react`/`react-dom` `^19.2.7`, `three` `^0.185.1`, `@react-three/fiber` `^9.6.1`, `@react-three/drei` `^10.7.7`, `zustand` `^5.0.14`, `vite` `^8.1.1`, `typescript` `~6.0.2`, `vitest` `^4.1.9`, `@playwright/test` `^1.61.1`, `eslint` `^10.6.0`, plus the M0-approved dev tooling. No web dependency is added.
- Local dev server port 5190 (`vite` and `vite preview`).
- Run `cargo fmt --all` before every lint step. The code blocks in this plan match rustfmt's output at the prototype's final commit, but an edit made from a "replace … with …" block can still need reformatting.
- Native and WASM digests must match over every committed scenario at full length (`tools/parity/cases.txt`, six cases after Task 11). Never loosen the check. Any task that changes `SimState` or its behaviour reruns `bash tools/parity/parity.sh`.
- `SNAPSHOT_FORMAT` becomes 3 in Task 2. That one value covers every M1b layout change: track identity state, decision records, the custody brain and custody transfers. Snapshots exist only inside a running session, so the format changes once per released layout.
- Frame strides are defined once in `crates/skein-engine/src/frame.rs` and mirrored in `web/src/transport/frame.ts`. The worker refuses to start when they disagree. M1b adds `LINK_STRIDE = 4`.
- Generated files are never edited by hand. After a task changes a generator or the simulation's behaviour, regenerate:
  - `scenarios/test-ridges.json`, `straight-road.json`, `ridge-handoff.json`, `crossing.json` and their `scenarios/tiles/…` with `cargo run --release -p skein-cli -- gen-test-tile --out scenarios`;
  - `docs/metrics/*.json` with `bash tools/metrics/summaries.sh`.
- Every custody figure uses `skein_engine::evaluator::CUSTODY_RULE` (OWNER DECISION 1). The Valley Watch threshold comes from the baseline measured under that rule (OWNER DECISION 2).
- Commits: conventional commits, staged by file name, no `Co-Authored-By` trailers.
- Coordinates: engine ENU meters; three.js maps `(e, n, u) → (x = e, y = u, z = −n)`; headings are clockwise from north.
- Numbers in the release note, README and study note come from commands in this plan, either committed metrics or a test's printed output. Copy them exactly; never round up or estimate.

## Review Focus

1. **A custodian's track is renamed while it holds the slot.** This happens when a private identity yields to a reported one, or when two tracks merge. The custodian must keep its slot under the new identity. It must not drop the slot, re-bid, or leave a stale claim on the old identity that another drone then wins. Test: Task 8 `a_custodians_slot_follows_its_track_to_a_new_identity`.
2. **Two drones claim the same slot in the same round** (their allocation rounds share a phase). One claim wins everywhere. The loser releases the slot and hands over only if its own sensor is actually watching the vehicle, so claims never ping-pong. Tests: Task 7's convergence property test, and Task 8 `an_outbid_drone_that_never_saw_the_vehicle_lets_go_at_once` and `an_outbid_custodian_keeps_watching_until_the_new_one_reports`.
3. **Seeking or restoring mid-custody** must reproduce the direct run exactly. This covers claims, handovers in progress, coverage grids and identity logs. Tests: Task 9 `a_custody_world_resumes_identically_from_a_snapshot` and `custody_decisions_do_not_depend_on_iteration_order`; `run-wasm.mjs`'s snapshot-resume check over all six scenarios (Tasks 9–11); the existing Playwright seek tests (Task 13).
4. **A vehicle outside every mission area** must still be held, at `custody.outside_priority`. Priority weights the choice; it does not decide whether a vehicle is watched at all. Test: Task 8 `a_vehicle_outside_every_mission_area_is_held_at_the_outside_priority`.
5. **Scenario files with bad mission data** must fail with a message naming the field, never panic or stall. Bad data includes: a polygon with fewer than three vertices, a non-finite vertex, a priority that is not positive, a vehicle start edge that does not exist, a lease shorter than two allocation rounds, a grid cell under 10 m, and an unknown key. Tests: Task 3 `mission_areas_and_start_edges_load_and_validate`, `areas_validate_with_the_field_name`, `search_and_custody_validation_names_the_field`, `the_new_sections_are_optional_and_strict`, and Task 1 `drone_validation_names_the_field`.

## OWNER DECISIONS

The owner decided all four at the plan review on 2026-09-25. The code implements each one as a single marked constant or flag.

**1. The custody definition** (`CUSTODY_RULE` in `crates/skein-engine/src/evaluator.rs`, Task 4). **Decided: `MaxAge` 5 s.**

Spec §6.8 counts a vehicle as held while it is inside an operator track's 3σ gate. That gate grows with the track's covariance, so a coasting track "holds" a vehicle hundreds of metres away. The evaluator computes the custody fraction under five candidate rules side by side (`Evaluation::custody_by_rule`). Measured values:

| Rule | Meaning | Valley Watch (M1), seed 1 | Valley Watch (M1), seeds 1–20: mean (sd) | Test ridges, seed 1 | Valley Watch (M0 patrol), seed 1 | Threshold it implies |
|---|---|---|---|---|---|---|
| `ThreeSigma` | §6.8 literally: inside the 3σ gate | 0.8732 | 0.8303 (0.0412) | 0.9661 | 0.7944 | 0.81 |
| **`MaxAge { max_age_s: 5.0 }`** (decided) | and a contributing measurement at most 5 s old | 0.8725 | 0.8275 (0.0425) | 0.9392 | 0.7832 | 0.80 |
| `MaxAge { max_age_s: 10.0 }` | at most 10 s old | 0.8731 | 0.8292 (0.0418) | 0.9484 | 0.7864 | 0.81 |
| `MaxSigma { max_sigma_m: 25.0 }` | largest position σ at most 25 m | 0.8717 | 0.8259 (0.0430) | 0.9368 | 0.7814 | 0.80 |
| `MaxSigma { max_sigma_m: 50.0 }` | largest position σ at most 50 m | 0.8726 | 0.8276 (0.0425) | 0.9438 | 0.7845 | 0.80 |

The rationale recorded at the review:
- Professional practice judges custody by freshness plus accuracy against truth, never by the track's own covariance. The 5 s cap does both in practice: the worst held-track error falls from 418.6 m to 41.2 m on test ridges and from 563.1 m to 75.2 m on Valley Watch (M0) (committed metrics before and after Task 4).
- It matches the spec's own fresh line: §7.2's staleness ramp calls a track fresh under 5 s, so a vehicle counted as held is one the operator sees drawn as fresh.
- On Valley Watch (M1), custody keeps held tracks fresh anyway, so the rules differ by at most 0.0015 there. The choice matters where a vehicle goes unobserved.

**2. The Valley Watch custody threshold** (`--min` in `.github/workflows/ci.yml`, Task 11, and in `CLAUDE.md`, Task 14). **Decided: 0.80.**

Spec §13 sets the threshold from the first recorded baseline. That baseline, seeds 1–20 under `MaxAge` 5 s, is:

| Mean | Standard deviation | Minimum | Maximum |
|---|---|---|---|
| 0.8275 | 0.0425 | 0.7703 | 0.9197 |

The threshold is the mean minus two standard errors of a 20-seed mean (0.8275 − 2 × 0.0425 / √20 = 0.8085), rounded down to two decimals.
- The check is deterministic: the same code always gives the same mean. The threshold is therefore a regression guard. It fails a change that lowers the fleet's mean custody by more than seed-to-seed spread explains.
- The check takes 16.0 s on 20 cores.

**3. Drone flight values** (Task 1). **Decided: keep the values; cite only Blue UAS-cleared aircraft.**
- cruise 15 m/s and maximum 20 m/s;
- 5 m/s² horizontal acceleration, a conservative figure for the class (about 27° of tilt);
- no separate turn-rate limit;
- climb 6 m/s and descent 4 m/s.

The sources are public figures for two Blue UAS-cleared aircraft of the class, which matters for a defense audience: Skydio X10D (20 m/s maximum, 6 m/s climb, 4 m/s descent) and Parrot ANAFI USA (14.7 m/s maximum). The values are scenario-overridable in the `drone` section, and Task 1 rewrites spec §5.3's table and its sources note.

**4. What counts as success at the ridge** (Ridge Handoff, Task 10). **Decided: continuous custodian view, gated at 150 m; the handoff count and a tall-ridge diagnostic are reported, not gated.**

The definition: when the held vehicle crosses the ridge, a window runs from 300 m before the crest to 400 m past it. The crossing succeeds when, on every tick of that window, some custodian's sensor can observe the vehicle. A custodian is a drone holding or handing over the slot. "Observe" means the vehicle is inside the field of regard and in terrain line of sight (`skein_model::sensor::observable`). Task 10 amends spec §8.1 and §13 to this wording, with the same threshold of 95 % of 100 seeds.

On the committed 150 m ridge, seeds 1–100 give 100 successes. Custody changed hands inside the window in 49 of them, and all 49 handoffs kept the vehicle in sight; in the other 51, one custodian kept the vehicle in sight through the whole window.

**The tall-ridge diagnostic.** `skein handoff --ridge-height M` runs the same world with a taller ridge. It classifies every lost tick of a failed crossing (a tick on which no custodian observed the vehicle):
- *infeasible*: no observation point the planner may choose could have seen the vehicle. Those are the ring points around its true position at every bearing and observation altitude, plus every drone's own position.
- *missed*: some such point could have seen it, but no custodian was at one.

Measured in the prototype over seeds 1–100:

| Ridge | Successes | Handoffs (in time) | Failed: all infeasible / any missed | Lost ticks: infeasible / missed |
|---|---|---|---|---|
| 150 m (the gate) | 100 | 49 (49) | 0 / 0 | 0 / 0 |
| 250 m | 99 | 34 (33) | 0 / 1 | 0 / 106 |
| **350 m** | **97** | **27 (27)** | **0 / 3** | **0 / 140** |
| 450 m | 71 (one seed never had a held crossing) | 27 (16) | 0 / 28 | 0 / 5,626 |

No lost tick at any height was infeasible. The terrain never hid the vehicle from every allowed point: each loss is the algorithm's.

The three 350 m failures (seeds 5, 22 and 59) share one pattern. A lone custodian was following the vehicle toward the crest while flying to a lower observation point. It dropped out of view: in seed 5 below the 10° depression line behind the climbing vehicle, in seeds 22 and 59 behind the crest. Custody never changed hands in any of the three.

**Fixes tried and not folded in.** Two contained variants of the custodian's flight command in `custody.rs` address the pattern, the first only partly. Both regressed Valley Watch:

| Variant | 350 m | 150 m | Valley Watch, seeds 1–10: custody / identity changes / swaps | Valley Watch, seeds 1–20: mean custody | Crossing, seeds 1–10: custody / swaps |
|---|---|---|---|---|---|
| Plan as written | 97 | 100 | 0.8459 / 123.2 / 99.2 | 0.8275 | 0.9822 / 31.8 |
| Keep the current height until within 100 m of the point | 98 | 100 | 0.8437 / 135.8 / 109.8 | 0.8276 | unchanged |
| Transit at the top observation altitude until within 100 m | 100 (250 m: 100; 450 m: 73) | 100 | 0.8433 / 135.0 / 108.3 | 0.8272 | 0.9807 / 35.2 |

Either variant raises Valley Watch identity changes and swaps by about 10 %. The plan therefore records this as a named limit, and does not tune for one world at another's cost.

**The proposed fix** (M1c or M5): make the transit part of the observation plan. That means scoring a candidate by what the drone would see on the way there, at the heights it can actually fly with its climb and descent limits. The fix is accepted only when it improves the 350 m diagnostic without raising Valley Watch identity changes.

## How this plan was checked, and where it departs from the design brief

The prototype and replay:
- Every code block below was compiled and run in a scratch copy of the repository before this plan was written.
- The tasks were then replayed one by one from `main` at `656dbc9`. At each task, the new tests failed with the quoted message and passed after the implementation step.
- At the end, everything passed: all Rust tests, `cargo clippy -D warnings`, `cargo fmt --check`, `tools/check_boundary.py`, `bash tools/metrics/summaries.sh --check`, `bash tools/parity/parity.sh` over six scenarios at full length (identical native and WASM digests, including the snapshot-resume check), `eslint`, `tsc`, `vitest` (48 tests) and the Playwright smoke suite (9 tests).
- Nothing in the repository changed while writing this plan.
- Numbers come from that prototype on the owner's machine (Intel Core Ultra 7 265KF, 20 cores). The engine is deterministic, so following the code exactly reproduces them. A different number means different behaviour, and the executor finds out why before recording it.

Nine points depart from, or sharpen, the design brief:

1. **Realistic multirotor flight (owner direction).**
   - *The old model.* M0 limited the heading rate to 60°/s at any speed and accelerated only along the heading. A custodian that overshot its observation point had to fly a full turn to come back, so custodians circled their points. Ridge Handoff's best result with that model was 283 of 300 seeds.
   - *The new model.* A multirotor tilts to accelerate in any direction. The drone is now an acceleration-limited point mass: 5 m/s², turning radius v²/a = 45 m at cruise, and a reversal is a straight deceleration. With it, Ridge Handoff held in 300 of 300 seeds.
   - *The operating floor.* The 120 m floor (carried item 4) now clamps every commanded height, and the observation altitudes are validated to lie inside the operating band.
2. **Identity rules for report fusion (carried item 1).** Three rules, each measured below:
   - A report fuses into the local track that has its identity only inside a position gate of 18.4207 (chi-square, 2 degrees of freedom, 99.99 %). Outside the gate, the identity names a different object here.
   - A track this node has never reported ("private") takes a reporter's identity.
   - Between reported ("public") identities, the lower one wins (§6.3).

   A report whose identity collides with a different local track fuses by gated association instead of by name, or starts a track under a fresh local identity. Every rename and every fusion is logged, and the custody brain uses both logs.
3. **Reporting authority (carried items 1 and 5).** Spec §6.3 has custodians broadcast reports. A drone reports:
   - the track it holds, or the track it is handing over;
   - a confirmed track that nobody holds, once the track is at least one report period (0.5 s) old. The delay lets a custodian's report arrive first and give the track the custodian's identity.

   Other drones stay silent about a held track. See the carried-forward table for the effect on tick cost, message load and identity changes.
4. **Search scores saturate.** §6.4 scores `staleness × area priority ÷ travel cost`. Raw staleness is unbounded, and a cell never observed has no staleness at all.
   - *The score.* The plan uses an urgency term `s / (s + 300 s)`, which is 1 for a cell never observed. A search score is then the area priority times factors between 0 and 1, exactly like a custody bid, and one decision record can rank both kinds of option.
   - *The cost of coverage updates.* Each drone tests its 600 m footprint for line of sight once a second, in two interleaved halves, so each cell is tested every 2 s at half the cost.
   - *Reselection.* A searching drone keeps its goal cell until someone observes that cell or another cell scores 1.5× higher. This is the spec's "on arrival or when a significantly better cell appears".
5. **Predicted visibility is range-weighted and planned with a margin.**
   - *Range weighting.* §6.6 defines visibility as the fraction of forecast points in line of sight. The plan weights each seen point by `pd(r) / pd_max`. Otherwise a point at 1,400 m (detection probability 0.12) ties with one at 300 m (0.91), and custodians settle at the edge of range.
   - *The planning margin.* Planning raises the sensor's 10° minimum depression by 3°. Without the margin, custodians sat exactly on the depression limit and lost the vehicle to a few metres of error. Ridge Handoff succeeded in 287, 299, 299 and 300 of 300 seeds at margins of 0°, 1°, 2° and 3°.
   - *Choosing a point.* The candidates are the drone's own position, plus points on rings 350 m and 700 m from the forecast position at mid-horizon (8 bearings × 3 altitudes each). Candidates are tried in order of falling travel factor, and the search stops once travel alone cannot beat the best score so far.
6. **Handoff mechanics.**
   - *When a handover ends.* §6.6 keeps the previous custodian on the slot "until the new custodian reports a confirmed contributing detection". The plan detects this as the successor's report fusing into the handed-over track (the `Perception::fused()` log). A successor reports only a track it holds, and M1a reports only tracks refreshed by the reporter's own sensor, so such a fusion is a contributing detection. A handover times out after 30 s.
   - *When there is no handover.* An outbid drone hands over only if its own sensor updated the track within the last second. Otherwise it releases the slot at once. Without this rule, two drones whose allocation rounds shared a phase handed a slot back and forth through handovers that watched nothing.
7. **Two slots only in priority-2 areas.** A track gets two slots when the highest-priority mission area containing it has priority at least `custody.high_priority` (2). Outside every area its priority is `custody.outside_priority` (0.5). M1c's operator inputs add operator-set high priority on top.
8. **The Ridge Handoff criterion is judged by continuous view (OWNER DECISION 4).** Spec §8.1 and §13 asked for a "new custodian in position before line of sight is lost". Task 10 measures the outcome that sentence protects: the vehicle never leaves every custodian's view while it crosses. It reports the handoff count beside it, and Task 10 amends the spec's wording to match.
9. **The patrol baseline stays.** A new `fleet.policy` field defaults to `"patrol"`, so Valley Watch (M0), test ridges and straight road keep M0's patrol, and Valley Watch (M0) remains the patrol baseline on the same world. Spec §6.10 has every upgrade retain its predecessor for comparison. Custodians transit at maximum speed; searchers fly at cruise.

Tried and removed, each for a measured reason:
- *Heading-rate kinematics:* at best 283 of 300 Ridge Handoff seeds.
- *A 350 m ridge as the gate:* about 40 % success in an early prototype, before the planning margin and the multirotor flight model. With the final code it succeeds in 97 of 100 seeds and is reported as the tall-ridge diagnostic (OWNER DECISION 4).
- *Time-aware visibility*, *a near-term "bridge" hold before handover*, and *hysteresis on the observation point:* no measurable gain.
- *Custody travel scales of 1,000 m and 2,000 m:* worse error tails than 500 m.
- *Hysteresis above 10 %:* no change in slot churn.
- *Holding height, or climbing to the top observation altitude, while flying to an observation point:* fixes the tall-ridge misses but raises Valley Watch identity changes by about 10 % (OWNER DECISION 4).
- *Run-length-encoded coverage in snapshots:* coverage rows average 2.8 cells per run, so it saves little.
- *The identity gate alone, and the yield rule alone:* both measured worse than the two together.

## Measurements this plan relies on

Measured on the prototype, Valley Watch (M1) seed 1 unless noted:

| Quantity | Value | Consequence for the design |
|---|---|---|
| Native tick, Valley Watch (M1), 12,000 ticks | 779.5 µs (798.4 µs in an earlier run). Valley Watch (M0) patrol: 324.8 µs; M1a: 400.4 µs | Search, allocation and observation planning cost about 0.45 ms per tick for 50 drones |
| WASM tick, Valley Watch (M1), Node (`tools/perf/wasm-tick.mjs`, Task 14) | 0.851 ms mean; worst 100-tick window 1.100 ms. Valley Watch (M0): 0.399 ms | The 3 ms budget (§8.2) holds with 2.7× margin in the worst window |
| WASM tick, headless Chromium | 1.61 ms mean | Also inside 3 ms; headless Chromium renders in software |
| Native tick at 200 / 500 drones, Valley Watch (M1) | 5,069.6 µs / 24,112.6 µs | Reported, not gated (scale probe) |
| Custodian-only vs every-seer reporting | 795 µs vs 1,068 µs per tick; 217,226 vs 367,898 messages | Only custodians report held tracks (carried item 5) |
| Auction, 5,000 static cases | settles after 2.16 rounds on average, 5 at worst | The 5 s lease (5 rounds) covers settling |
| Ridge Handoff, 100 seeds, release CLI | 100 of 100; 0.39 s wall on 20 cores | A CI step, not a test |
| Tall-ridge diagnostic, 350 m, 100 seeds | 97 of 100; 3 failed crossings, all missed (0 infeasible, 140 missed ticks); 0.33 s | Reported, not gated; the losses are the algorithm's, not the terrain's (OWNER DECISION 4) |
| Valley Watch (M1), seeds 1–20 | mean 0.8275, sd 0.0425; 16.0 s wall on 20 cores | Threshold 0.80, a CI step |
| Snapshot size at tick 12,000 | 1,108,862 bytes. Valley Watch (M0): 109,218 bytes | 50 coverage grids of 10,609 cells dominate. M1c's look-ahead snapshots must thin them (120 per session ≈ 133 MB) |
| Digest stream vs plain run, Valley Watch (M1) | 35.7 s vs 9.9 s | Digesting a 1.1 MB state every tick dominates. Parity for six cases takes about 2 minutes |
| Seeks, headless perf probe | ahead of simulated time: 5,325 ms (to tick 4,440) and 10,507 ms (4,440 → 10,920); backward: 96 ms | Seeking ahead still misses 500 ms, the M1a open decision, now about 1.6 s per 1,000 ticks |
| Custody links, 188,989 custodian-ticks | 94.84 % matched by identity, 5.16 % by the nearest operator track within 100 m, 5 unmatched | Links resolve against the station's picture (Task 12) |

## Carried-forward items

| # | Item (M1a release note, reviews) | Resolution | Evidence |
|---|---|---|---|
| 1 | Cross-node identity collisions; report fusion matched identities without a gate | Identity matches gated at 18.4207 on position; private identities yield to reported ones; between public identities the lower wins; a colliding report fuses by gated association or starts a fresh local identity; only custodians report held tracks (Tasks 2, 8) | 10 Valley Watch (M1) seeds under the 3σ rule. **M1a rules:** identity changes 145.7, swaps 111.4, error samples > 100 m 109. **With the gate and the yield:** 123.2, 99.2 and 56. With the yield, other gates: 13.8: 136.0 / 104.5 / 71; 25: 124.4 / 99.2 / 60; 50: 133.9 / 107.5 / 81; 100: 130.9 / 107.2 / 77. Gate 25 without the yield: 144.3 / 102.5 / 82. The yield without a gate: 139.0 / 115.0 / 110. **Blend probe:** under M1a rules one identity jumps 499 m onto another vehicle; Task 2's `one_identity_naming_two_vehicles_never_blends_them` pins the fix |
| 2 | Custody definition before the threshold | Five rules measured side by side; `CUSTODY_RULE = MaxAge 5 s` (OWNER DECISION 1); baseline and threshold recorded (OWNER DECISION 2) (Tasks 4, 11) | Error maxima 418.6 → 41.2 m (test ridges) and 563.1 → 75.2 m (Valley Watch M0); Valley Watch (M1) baseline 0.8275 over 20 seeds |
| 3 | `merge_into` refreshed track bookkeeping even when Covariance Intersection failed | Fails closed like report fusion: when Covariance Intersection fails, the duplicate contributes nothing and the survivor keeps its estimate, measurement ticks, status and confirmation history. Nothing changes when Covariance Intersection succeeds (Task 2) | `a_failed_merge_leaves_the_survivor_untouched` |
| 4 | Operating floor (120 m AGL) not enforced | `DroneParams::min_operating_agl` with validation. `operating_agl` clamps every command in `kinematics::step` and every observation candidate (Tasks 1, 6) | `commanded_heights_below_the_operating_floor_are_raised_to_it`, `observation_altitudes_respect_the_operating_floor` |
| 5 | Fusion cost scales as reporters × receivers | Reporting authority through `Perception::reports(view, wanted, out)`: custodians report held tracks; anyone reports an unclaimed confirmed track once it is 0.5 s old (Task 8) | Valley Watch (M1) seed 1, custodian-only vs every seer: tick 795 vs 1,068 µs; messages 217,226 vs 367,898; bytes per drone-second 532 vs 948; identity changes 111 vs 154; swaps 90 vs 134 |
| 6 | `SNAPSHOT_FORMAT` must follow `SimState`'s layout | 3 from Task 2, covering every M1b layout change | Task 9's restore test; parity's snapshot-resume check over six scenarios |

The M1a honest limits that M1b does not address stay in the M1b release note (Task 14):
- identity swaps between close vehicles (JPDA/MHT);
- maneuvering NEES (IMM);
- the close-newborn absorption;
- the dead-end reversal;
- seeking ahead of simulated time.

## Foundations for M1c and later

Each row is a decision made in M1b that a later plan depends on, and where it is built and guarded.

| Later plan | What it relies on | Where it is built and guarded |
|---|---|---|
| M1c "Why?" panel | `DecisionRecord`: the activity, the slot, a reason that carries data (`Won { slot, from }`, `Outbid { by, los_loss_s }`, `HandedOver`, `HandoverTimedOut`, `LeaseExpired`, `TrackLost`, `ReachedCell`, `BetterCell`), the top three alternatives with their score breakdowns, the known claims and the NIS. It is serialized through `droneInfoJson`, with TypeScript types in `web/src/transport/types.ts` | Tasks 3, 8 (`the_decision_record_explains_a_custodian`), 9 (`the_drone_query_carries_the_decision_record`), 13 (smoke test) |
| M1c symbols and selection | The custody-link frame layer (drone, operator-track identity, custody or handover), the activity codes in the drone frame, and `Links.tsx` drawn with wide lines | Tasks 12, 13 |
| M1c operator inputs (priority watch area, high priority) | `MissionArea`, `area_priority` and `MissionPublic::new` (which derives `search_cells` from the areas). A track's slot count follows `custody.high_priority`. An input that adds an area rebuilds `MissionPublic` | Tasks 3, 8 |
| M1c timeline events and HUD | `Metrics::custody_transfers`; `DecisionRecord::last_change_tick`; `Evaluation::{custody_fraction, custody_by_rule, time_to_first_detection}` | Tasks 4, 9 |
| M1c seek budget | Snapshots are 1.1 MB, dominated by coverage grids, and seeking ahead of simulated time costs about 1.6 s per 1,000 ticks. Look-ahead snapshots must also thin or delta-encode them | Task 14 records both |
| M2 contested comms | Coverage (max-merge) and claim tables (latest claim per holder) are join-semilattices, so delays, duplicates and reordering are harmless; leases retire claims whose holder goes silent. Per-node message and byte counts already exist | Tasks 5, 7 (`gossip_merges_by_maximum_in_any_order`, `a_holders_newer_claim_replaces_its_older_one_in_any_order`) |
| M4 heterogeneous fleet | "Where to watch from" is separate from "how to fly there". `observe::Planner::best_point` is a pure function of one type's sensor, its altitude band and the forecast; `kinematics::step` flies any `MotionCommand { goal, agl, speed }`. A fixed-wing class keeps the planner (restricted to its own altitudes and sensor) and swaps the flight model for an orbit around the chosen point. Per-class `DroneParams`/`SensorParams` already reach the brain through `LocalView`, and a platform term joins `bid` beside travel | Tasks 1, 6, 8 |
| M5 baselines | `auction::{choose, to_beat}` beside M1a's central `assign` on the same bids; `CUSTODY_RULES` side by side; seed sweeps (`skein handoff`, `skein check-custody`); the tall-ridge diagnostic's infeasible/missed split, which separates terrain limits from algorithm misses for any policy | Tasks 4, 7, 10, 11 |
| M1c or M5: transit-aware positioning | The named limit of OWNER DECISION 4 and its two measured variants. `Planner::{stay, ring_points}` give a fix a single candidate set to extend | Tasks 6, 10 |

## File structure

| File | Responsibility | Task |
|---|---|---|
| `crates/skein-model/src/params.rs` | `DroneParams` (multirotor values, operating floor, observation altitudes, `operating_agl`); `TrackingParams::identity_gate`; `SearchParams`; `CustodyParams` | 1, 2, 3 |
| `crates/skein-engine/src/kinematics.rs` | Acceleration-limited multirotor flight; commands clamped to the operating band | 1 |
| `crates/skein-autonomy/src/track/tracker.rs` | Public/private identities, gated identity matches, fresh local identities, the rename and fusion logs, fail-closed `merge_into` | 2 |
| `crates/skein-model/src/mission.rs` | `MissionArea` (contains, validate), `area_priority`, `CellGrid`, `SearchCell`, `search_cells` | 3 |
| `crates/skein-model/src/msg.rs` | `SlotId`, `Claim`, `Payload::Coverage`, `Payload::Allocation` | 3 |
| `crates/skein-model/src/view.rs` | `MissionPublic::new` with areas and grid; `LocalView` gains search and custody parameters and `on_phase`; `Activity`, `Reason`, `Alternative`, `DecisionRecord` for custody | 3 |
| `crates/skein-engine/src/scenario.rs`, `vehicles.rs`, `testworld.rs` | Scenario `areas`, `search`, `custody`, `vehicles.start_edges`, `fleet.policy`; the Crossing world; the Ridge Handoff world at any ridge height | 3, 9, 10 |
| `crates/skein-engine/src/evaluator.rs` | `CustodyRule`, `CUSTODY_RULE`, custody by rule, time to first detection from mission-area entry | 4 |
| `crates/skein-autonomy/src/search.rs` | `Coverage` (observe, max-merge), `best_cells` | 5 |
| `crates/skein-model/src/roads.rs` | `RoadGraph::nearest` and `leaving` for the forecast | 6 |
| `crates/skein-autonomy/src/forecast.rs` | Road-following forecast, straight-most at junctions | 6 |
| `crates/skein-autonomy/src/observe.rs` | Range-weighted visibility, line-of-sight loss time, the observation-point planner and its candidate set (`stay`, `ring_points`) | 6 |
| `crates/skein-autonomy/src/auction.rs` | `ClaimTable`, winners, `to_beat`, `choose`; the convergence property test | 7 |
| `crates/skein-autonomy/src/custody.rs` | `CustodyBrain`: search, rounds, bids, handover, reporting authority, decision records | 8 |
| `crates/skein-engine/src/sim.rs` | `DroneBrain::Custody`, `Metrics::custody_transfers`, the drone query | 2, 3, 9 |
| `crates/skein-engine/src/handoff.rs` | The Ridge Handoff check and the tall-ridge diagnostic (evaluator code) | 10 |
| `crates/skein-cli/src/{lib,main}.rs` | `test_worlds`, `skein handoff` (with `--ridge-height`), `skein check-custody`, parallel seed sweeps | 9, 10, 11 |
| `docs/specs/2026-09-24-skein-design.md` | §5.3 flight values and sources; §8.1 and §13 Ridge Handoff criterion | 1, 10 |
| `scenarios/valley-watch.json` and `scenarios/inputs/*-parity.json` | Valley Watch (M1) with five mission areas; parity inputs | 9, 10, 11 |
| `crates/skein-engine/src/frame.rs`, `crates/skein-wasm/src/lib.rs` | The custody-link frame layer and its stride | 12 |
| `web/src/transport/{frame.ts,types.ts}`, `web/src/worker/sim.worker.ts` | Link stride and offsets, links in every frame, decision-record types | 12, 13 |
| `web/src/scene/{linkSegments.ts,Links.tsx}`, `palette.ts`, `Drones.tsx`, `Scene.tsx`, `web/src/App.tsx` | Custody links drawn from interpolated positions; Valley Watch (M1) is the default scenario | 13 |
| `.github/workflows/ci.yml`, `tools/{parity,metrics}/cases.txt` | The Ridge Handoff and Valley Watch checks in CI; the new parity and metrics cases | 9, 10, 11 |
| `tools/perf/wasm-tick.mjs`, `web/e2e/perf.spec.ts`, `CLAUDE.md` | WASM tick and snapshot size in Node; the browser perf probe on Valley Watch (M1); the new commands | 14 |
| `docs/releases/m1b.md`, `docs/study/m1b-search-and-custody.md`, `docs/roadmap.md` | Release note, study note, status | 14 |

The tasks build on one another in order: each task's **Interfaces** block names what it takes from earlier tasks.

---


### Task 1: Realistic multirotor flight and the operating floor

**Files:**
- Modify: `crates/skein-model/src/params.rs`
- Modify: `crates/skein-engine/src/kinematics.rs`
- Modify: `scenarios/straight-road.json` (generated)
- Modify: `scenarios/test-ridges.json` (generated)
- Modify: `docs/metrics/straight-road.json` (generated)
- Modify: `docs/metrics/test-ridges.json` (generated)
- Modify: `docs/metrics/valley-watch-m0.json` (generated)
- Modify: `docs/specs/2026-09-24-skein-design.md`

**Interfaces:**
- Consumes: M0's `kinematics::step(k: &mut Kinematics, cmd: Option<&MotionCommand>, p: &DroneParams, terrain: &Terrain, dt: f64) -> bool` and `DroneParams`.
- Produces:
  - `DroneParams` with the fields `cruise_speed` (15), `max_speed` (20), `max_accel` (5), `max_climb` (6), `max_descent` (4), `min_agl` (60), `min_operating_agl` (120), `search_agl` (250), `max_agl` (400) and `observation_agl` (`[150, 250, 350]`). The field `max_turn_rate` is gone. Scenario files that set it now fail with an unknown-field error.
  - `DroneParams::operating_agl(&self, agl: f64) -> f64`, which clamps a commanded height to `[min_operating_agl, max_agl]`.
  - Validation requires `min_agl < min_operating_agl ≤ search_agl ≤ max_agl`, and every observation altitude inside that band.

The owner asked for realistic flight and, at the plan review, kept these values with sources limited to Blue UAS-cleared aircraft: Skydio X10D and Parrot ANAFI USA (OWNER DECISION 3). A small ISR multirotor tilts to accelerate in any direction, so it has no separate turn-rate limit.
- A turn at speed is bounded by the acceleration limit: radius v²/a, 45 m at cruise.
- A reversal is a straight deceleration, not a loop.
- M0's model limited heading rate and made custodians circle their observation points. With it, the Ridge Handoff (Task 10) reached at best 283 of 300 seeds.

The 120 m operating floor from spec §5.3 was never enforced (carried item 4). From now on every commanded height passes through `operating_agl`, and 60 m remains only the terrain guard.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-model/src/params.rs`, after:
```rust
mod tests {
    use super::*;
```
insert:
```rust
    #[test]
    fn drone_defaults_describe_a_small_isr_multirotor() {
        let d = DroneParams::default();
        assert!(d.validate().is_ok());
        assert_eq!(
            (d.cruise_speed, d.max_speed, d.max_accel),
            (15.0, 20.0, 5.0)
        );
        assert_eq!((d.max_climb, d.max_descent), (6.0, 4.0));
        // A turn at cruise is bounded by the acceleration limit: radius v²/a = 45 m.
        assert_eq!(d.cruise_speed * d.cruise_speed / d.max_accel, 45.0);
        assert_eq!(
            (d.min_agl, d.min_operating_agl, d.max_agl),
            (60.0, 120.0, 400.0)
        );
        assert_eq!(d.observation_agl, [150.0, 250.0, 350.0]);
    }

    #[test]
    fn commanded_heights_stay_inside_the_operating_band() {
        let d = DroneParams::default();
        assert_eq!(d.operating_agl(60.0), 120.0);
        assert_eq!(d.operating_agl(250.0), 250.0);
        assert_eq!(d.operating_agl(900.0), 400.0);
    }

    #[test]
    fn drone_validation_names_the_field() {
        let bad = |edit: fn(&mut DroneParams)| {
            let mut d = DroneParams::default();
            edit(&mut d);
            d.validate().unwrap_err()
        };
        assert!(bad(|d| d.min_operating_agl = 50.0).contains("min_operating_agl"));
        assert!(bad(|d| d.min_operating_agl = 300.0).contains("min_operating_agl"));
        assert!(bad(|d| d.observation_agl[0] = 100.0).contains("drone.observation_agl"));
        assert!(bad(|d| d.observation_agl[2] = 450.0).contains("drone.observation_agl"));
        assert!(bad(|d| d.max_accel = 0.0).contains("drone.max_accel"));
    }
```

In `crates/skein-engine/src/kinematics.rs`, replace:
```rust
    }

    #[test]
    fn respects_acceleration_turn_and_climb_limits() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics {
            pos: Vec3::new(1000.0, 200.0, 250.0),
            vel: Vec3::new(0.0, 18.0, 0.0),
        };
        // Reverse direction and climb: every limit is exercised.
        let c = MotionCommand {
            goal: Vec2::new(1000.0, 100.0),
            agl: 400.0,
            speed: 18.0,
        };
        for _ in 0..300 {
            let before = k;
            step(&mut k, Some(&c), &p, &t, DT);
            let dv = (k.vel.horiz() - before.vel.horiz()).norm();
            assert!(dv <= p.max_accel * DT + 1e-9, "dv {dv}");
            if before.vel.horiz().norm() >= TURN_MIN_SPEED && k.vel.horiz().norm() >= TURN_MIN_SPEED
            {
                let turn = wrap_angle(k.vel.horiz().heading() - before.vel.horiz().heading()).abs();
                assert!(turn <= p.max_turn_rate * DT + 1e-9, "turn {turn}");
            }
            assert!((-p.max_descent - 1e-9..=p.max_climb + 1e-9).contains(&k.vel.u));
            assert!(k.vel.horiz().norm() <= p.max_speed + 1e-9);
        }
    }

    #[test]
    fn arrives_and_stops_near_the_goal() {
        let p = DroneParams::default();
```
with:
```rust
    }

    #[test]
    fn respects_acceleration_speed_and_climb_limits() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics {
            pos: Vec3::new(1000.0, 200.0, 250.0),
            vel: Vec3::new(0.0, 15.0, 0.0),
        };
        // Reverse direction and climb: every limit is exercised.
        let c = MotionCommand {
            goal: Vec2::new(1000.0, 100.0),
            agl: 400.0,
            speed: 20.0,
        };
        for _ in 0..300 {
            let before = k;
            step(&mut k, Some(&c), &p, &t, DT);
            let dv = (k.vel.horiz() - before.vel.horiz()).norm();
            assert!(dv <= p.max_accel * DT + 1e-9, "dv {dv}");
            assert!((-p.max_descent - 1e-9..=p.max_climb + 1e-9).contains(&k.vel.u));
            assert!(k.vel.horiz().norm() <= p.max_speed + 1e-9);
        }
    }

    #[test]
    fn a_multirotor_reverses_in_a_straight_line() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics {
            pos: Vec3::new(1000.0, 1000.0, 250.0),
            vel: Vec3::new(0.0, p.cruise_speed, 0.0),
        };
        let behind = MotionCommand {
            goal: Vec2::new(1000.0, 500.0),
            agl: 250.0,
            speed: p.cruise_speed,
        };
        let mut furthest: f64 = 0.0;
        let mut ticks = 0;
        while k.vel.n >= 0.0 {
            step(&mut k, Some(&behind), &p, &t, DT);
            furthest = furthest.max((k.pos.e - 1000.0).abs());
            ticks += 1;
        }
        // It stops within v² / 2a = 22.5 m and 3 s, never swinging sideways.
        assert!(k.pos.n - 1000.0 <= 23.0, "overshoot {}", k.pos.n - 1000.0);
        assert!(ticks <= 31, "{ticks} ticks to stop");
        assert!(furthest < 1e-9, "swung {furthest} m sideways");
    }

    #[test]
    fn arrives_and_stops_near_the_goal() {
        let p = DroneParams::default();
```

In `crates/skein-engine/src/kinematics.rs`, after:
```rust
        );
    }
```
insert:
```rust
    #[test]
    fn commanded_heights_below_the_operating_floor_are_raised_to_it() {
        let p = DroneParams::default();
        let t = flat();
        let mut k = Kinematics {
            pos: Vec3::new(500.0, 500.0, 250.0),
            vel: Vec3::ZERO,
        };
        let low = MotionCommand {
            goal: Vec2::new(500.0, 500.0),
            agl: 80.0,
            speed: 0.0,
        };
        for _ in 0..600 {
            step(&mut k, Some(&low), &p, &t, DT);
        }
        assert!((k.pos.u - p.min_operating_agl).abs() < 1.0, "{}", k.pos.u);
    }
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-model params && cargo test -p skein-engine kinematics`
Expected: FAIL to compile. The errors are: no method named `operating_agl` found for struct `DroneParams`; no field `min_operating_agl` on type `DroneParams`; no field `observation_agl` on type `DroneParams`.

- [ ] **Step 3: Replace the flight model and the drone parameters, and update spec §5.3**

In `crates/skein-model/src/params.rs`, replace:
```rust
//! Per-type parameters: drone flight (spec §5.3), sensor (§6.1) and tracking (§6.2–6.3).
//! Scenario files may override any field.

use core::f64::consts::{FRAC_PI_3, PI};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DroneParams {
```
with:
```rust
//! Per-type parameters: drone flight (spec §5.3), sensor (§6.1) and tracking (§6.2–6.3).
//! Scenario files may override any field.

use core::f64::consts::PI;
use serde::{Deserialize, Serialize};

/// A small ISR multirotor (spec §5.3). Defaults follow public figures for two Blue UAS-cleared
/// aircraft of the class, Skydio X10D and Parrot ANAFI USA. It accelerates in any direction up to
/// its tilt limit, so its turn rate at speed follows from `max_accel` (19°/s at cruise); it has no
/// fixed turn rate.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DroneParams {
```

In `crates/skein-model/src/params.rs`, replace:
```rust
    pub cruise_speed: f64,
    /// m/s
    pub max_speed: f64,
    /// m/s², horizontal
    pub max_accel: f64,
    /// rad/s
    pub max_turn_rate: f64,
    /// m/s
    pub max_climb: f64,
    /// m/s
    pub max_descent: f64,
    /// m above ground: the terrain-following guard
    pub min_agl: f64,
    /// m above ground while searching
    pub search_agl: f64,
    /// m above ground
    pub max_agl: f64,
}

impl Default for DroneParams {
    fn default() -> Self {
        Self {
            cruise_speed: 18.0,
            max_speed: 25.0,
            max_accel: 4.0,
            max_turn_rate: FRAC_PI_3,
            max_climb: 5.0,
            max_descent: 5.0,
            min_agl: 60.0,
            search_agl: 250.0,
            max_agl: 400.0,
        }
    }
}
```
with:
```rust
    pub cruise_speed: f64,
    /// m/s
    pub max_speed: f64,
    /// m/s², horizontal: a conservative figure for the class (about 27° of tilt)
    pub max_accel: f64,
    /// m/s
    pub max_climb: f64,
    /// m/s
    pub max_descent: f64,
    /// m above ground: the terrain-following guard
    pub min_agl: f64,
    /// m above ground: the lowest altitude a drone is ever commanded to (the operating floor)
    pub min_operating_agl: f64,
    /// m above ground while searching
    pub search_agl: f64,
    /// m above ground: the operating ceiling
    pub max_agl: f64,
    /// m above ground: the altitudes a custodian chooses among for an observation point
    pub observation_agl: [f64; 3],
}

impl Default for DroneParams {
    fn default() -> Self {
        Self {
            cruise_speed: 15.0,
            max_speed: 20.0,
            max_accel: 5.0,
            max_climb: 6.0,
            max_descent: 4.0,
            min_agl: 60.0,
            min_operating_agl: 120.0,
            search_agl: 250.0,
            max_agl: 400.0,
            observation_agl: [150.0, 250.0, 350.0],
        }
    }
}
```

In `crates/skein-model/src/params.rs`, replace:
```rust
            ("cruise_speed", self.cruise_speed),
            ("max_speed", self.max_speed),
            ("max_accel", self.max_accel),
            ("max_turn_rate", self.max_turn_rate),
            ("max_climb", self.max_climb),
            ("max_descent", self.max_descent),
            ("min_agl", self.min_agl),
            ("search_agl", self.search_agl),
            ("max_agl", self.max_agl),
        ];
```
with:
```rust
            ("cruise_speed", self.cruise_speed),
            ("max_speed", self.max_speed),
            ("max_accel", self.max_accel),
            ("max_climb", self.max_climb),
            ("max_descent", self.max_descent),
            ("min_agl", self.min_agl),
            ("min_operating_agl", self.min_operating_agl),
            ("search_agl", self.search_agl),
            ("max_agl", self.max_agl),
        ];
```

In `crates/skein-model/src/params.rs`, replace:
```rust
        if self.cruise_speed > self.max_speed {
            return Err("drone.cruise_speed must not exceed drone.max_speed".into());
        }
        if !(self.min_agl < self.search_agl && self.search_agl <= self.max_agl) {
            return Err("drone altitudes must satisfy min_agl < search_agl <= max_agl".into());
        }
        Ok(())
    }
}

/// An abstract gimbaled electro-optical sensor (spec §6.1).
```
with:
```rust
        if self.cruise_speed > self.max_speed {
            return Err("drone.cruise_speed must not exceed drone.max_speed".into());
        }
        if !(self.min_agl < self.min_operating_agl
            && self.min_operating_agl <= self.search_agl
            && self.search_agl <= self.max_agl)
        {
            return Err(
                "drone altitudes must satisfy min_agl < min_operating_agl <= search_agl <= max_agl"
                    .into(),
            );
        }
        for agl in self.observation_agl {
            if !(self.min_operating_agl <= agl && agl <= self.max_agl) {
                return Err(format!(
                    "drone.observation_agl must lie within [min_operating_agl, max_agl] = [{}, {}], \
                     found {agl}",
                    self.min_operating_agl, self.max_agl
                ));
            }
        }
        Ok(())
    }

    /// A commanded height above ground, held inside the operating band.
    pub fn operating_agl(&self, agl: f64) -> f64 {
        agl.clamp(self.min_operating_agl, self.max_agl)
    }
}

/// An abstract gimbaled electro-optical sensor (spec §6.1).
```

In `crates/skein-engine/src/kinematics.rs`, replace:
```rust
//! Drone point-mass kinematics: speed, acceleration, turn-rate and climb limits, terrain
//! following, and a clearance guard that should never fire in normal flight.

use serde::{Deserialize, Serialize};
use skein_model::geom::{Vec2, Vec3, wrap_angle};
use skein_model::params::DroneParams;
use skein_model::terrain::Terrain;
use skein_model::view::MotionCommand;
```
with:
```rust
//! Drone point-mass kinematics for a multirotor: speed, horizontal acceleration and climb limits,
//! terrain following, and a clearance guard that should never fire in normal flight. A multirotor
//! accelerates in any direction up to its tilt limit, so there is no separate turn-rate limit: a
//! turn at speed is bounded by `max_accel` (radius `v² / max_accel`), and reversing is a straight
//! deceleration, not a loop.

use serde::{Deserialize, Serialize};
use skein_model::geom::{Vec2, Vec3};
use skein_model::params::DroneParams;
use skein_model::terrain::Terrain;
use skein_model::view::MotionCommand;
```

In `crates/skein-engine/src/kinematics.rs`, replace:
```rust
pub const GUARD_FRACTION: f64 = 0.5;
/// Slowest horizontal speed, as a fraction of the commanded speed, when climbing hard.
pub const MIN_SPEED_FRACTION: f64 = 0.2;
/// Below this horizontal speed the drone may turn freely (a multirotor can pivot in place).
pub const TURN_MIN_SPEED: f64 = 2.0;
/// Within this distance of the goal the drone brakes to a stop.
pub const STOP_RADIUS_M: f64 = 0.5;
```
with:
```rust
pub const GUARD_FRACTION: f64 = 0.5;
/// Slowest horizontal speed, as a fraction of the commanded speed, when climbing hard.
pub const MIN_SPEED_FRACTION: f64 = 0.2;
/// Within this distance of the goal the drone brakes to a stop.
pub const STOP_RADIUS_M: f64 = 0.5;
```

In `crates/skein-engine/src/kinematics.rs`, replace:
```rust
        desired = desired * (p.max_climb / needed_climb).max(MIN_SPEED_FRACTION);
    }

    let desired = limit_turn(vel_h, desired, p.max_turn_rate * dt);
    let dv = desired - vel_h;
    let dv_mag = dv.norm();
    let max_dv = p.max_accel * dt;
```
with:
```rust
        desired = desired * (p.max_climb / needed_climb).max(MIN_SPEED_FRACTION);
    }

    let dv = desired - vel_h;
    let dv_mag = dv.norm();
    let max_dv = p.max_accel * dt;
```

In `crates/skein-engine/src/kinematics.rs`, replace:
```rust
        desired
    };

    let agl = cmd
        .map_or(p.search_agl, |c| c.agl)
        .clamp(p.min_agl, p.max_agl);
    let target_u = (terrain.height_at(here) + agl).max(ground_ahead + p.min_agl);
    let vz = ((target_u - k.pos.u) / VERTICAL_TIME_CONSTANT_S).clamp(-p.max_descent, p.max_climb);
```
with:
```rust
        desired
    };

    // Commanded heights stay inside the operating band (spec §5.3); `min_agl` is only the guard.
    let agl = p.operating_agl(cmd.map_or(p.search_agl, |c| c.agl));
    let target_u = (terrain.height_at(here) + agl).max(ground_ahead + p.min_agl);
    let vz = ((target_u - k.pos.u) / VERTICAL_TIME_CONSTANT_S).clamp(-p.max_descent, p.max_climb);
```

In `crates/skein-engine/src/kinematics.rs`, replace:
```rust
    to_goal * (speed / dist)
}

/// Rotate `desired` so its heading differs from `current` by at most `max_angle`.
fn limit_turn(current: Vec2, desired: Vec2, max_angle: f64) -> Vec2 {
    let speed = desired.norm();
    if current.norm() < TURN_MIN_SPEED || speed < 1e-9 {
        return desired;
    }
    let from = current.heading();
    let delta = wrap_angle(desired.heading() - from);
    if delta.abs() <= max_angle {
        return desired;
    }
    Vec2::from_heading(from + max_angle.copysign(delta)) * speed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::{Vec2, Vec3, wrap_angle};
    use skein_model::params::DroneParams;
    use skein_model::terrain::Terrain;
    use skein_model::view::MotionCommand;
```
with:
```rust
    to_goal * (speed / dist)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::{Vec2, Vec3};
    use skein_model::params::DroneParams;
    use skein_model::terrain::Terrain;
    use skein_model::view::MotionCommand;
```

In `crates/skein-engine/src/kinematics.rs`, replace:
```rust
        MotionCommand {
            goal: Vec2::new(e, n),
            agl: 250.0,
            speed: 18.0,
        }
    }
```
with:
```rust
        MotionCommand {
            goal: Vec2::new(e, n),
            agl: 250.0,
            speed: 15.0,
        }
    }
```

In `crates/skein-engine/src/kinematics.rs`, replace:
```rust
        let p = DroneParams::default();
        let mut k = Kinematics {
            pos: Vec3::new(200.0, 1000.0, 100.0),
            vel: Vec3::new(18.0, 0.0, 0.0),
        };
        let c = MotionCommand {
            goal: Vec2::new(1900.0, 1000.0),
            agl: 100.0,
            speed: 18.0,
        };
        let mut slowest: f64 = 18.0;
        for _ in 0..2000 {
            assert!(!step(&mut k, Some(&c), &p, &t, DT));
            slowest = slowest.min(k.vel.horiz().norm());
```
with:
```rust
        let p = DroneParams::default();
        let mut k = Kinematics {
            pos: Vec3::new(200.0, 1000.0, 100.0),
            vel: Vec3::new(15.0, 0.0, 0.0),
        };
        let c = MotionCommand {
            goal: Vec2::new(1900.0, 1000.0),
            agl: 120.0,
            speed: 15.0,
        };
        let mut slowest: f64 = 15.0;
        for _ in 0..2000 {
            assert!(!step(&mut k, Some(&c), &p, &t, DT));
            slowest = slowest.min(k.vel.horiz().norm());
```

In `docs/specs/2026-09-24-skein-design.md`, replace:
```markdown
| Parameter | Default |
|---|---|
| Cruise / max speed | 18 / 25 m/s |
| Max acceleration | 4 m/s² |
| Max turn rate | 60 °/s |
| Max climb / descent | 5 / 5 m/s |
| Operating altitude | 120–400 m above ground level (AGL) |
| Search altitude | 250 m AGL |
| Observation-point altitudes | 150, 250 or 350 m AGL (chosen by scoring, §6.5) |
| Minimum clearance | 60 m AGL (terrain-following guard) |

M1 drones have unlimited endurance; energy and return arrive in M4.

**Planned fleet: unarmed platform classes.** Real units field a mix of unarmed reconnaissance
and relay aircraft across DoD UAS Groups 1–3, and Skein's fleet grows into that mix: many cheap
```
with:
```markdown
| Parameter | Default |
|---|---|
| Cruise / max speed | 15 / 20 m/s |
| Max horizontal acceleration | 5 m/s², a conservative figure for the class (about 27° of tilt) |
| Turning | No separate turn-rate limit: a multirotor accelerates in any direction, so a turn at speed is bounded by the acceleration (radius v²/a, 45 m at cruise) and reversing is a straight deceleration |
| Max climb / descent | 6 / 4 m/s |
| Operating altitude | 120–400 m above ground level (AGL) |
| Search altitude | 250 m AGL |
| Observation-point altitudes | 150, 250 or 350 m AGL (chosen by scoring, §6.5) |
| Minimum clearance | 60 m AGL (terrain-following guard) |

These are representative public figures for the multirotor class below, set at the owner's
direction in M1b from two Blue UAS-cleared aircraft: Skydio X10D (20 m/s maximum, 6 m/s climb,
4 m/s descent) and Parrot ANAFI USA (14.7 m/s maximum). M1 drones have unlimited endurance; energy
and return arrive in M4.

**Planned fleet: unarmed platform classes.** Real units field a mix of unarmed reconnaissance
and relay aircraft across DoD UAS Groups 1–3, and Skein's fleet grows into that mix: many cheap
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-model params && cargo test -p skein-engine kinematics`
Expected: PASS. The new tests are `drone_defaults_describe_a_small_isr_multirotor`, `commanded_heights_stay_inside_the_operating_band`, `drone_validation_names_the_field`, `a_multirotor_reverses_in_a_straight_line`, `commanded_heights_below_the_operating_floor_are_raised_to_it` and the renamed `respects_acceleration_speed_and_climb_limits`.

- [ ] **Step 5: Regenerate the test worlds and metrics, lint, check parity**

The generated test worlds write the full `drone` section, so they change. Drones now fly differently, so every committed summary changes too.

```bash
cargo run --release -p skein-cli -- gen-test-tile --out scenarios
bash tools/metrics/summaries.sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
```

Expected: every command passes, with three `parity ok` lines. `git diff --stat docs/metrics` shows all three summaries changed. The custody fractions are still under M1a's literal 3σ rule, because Task 4 introduces the rule. The fractions start `0.7944` (valley-watch-m0), `0.9661` (test-ridges) and `0.9895` (straight-road).

- [ ] **Step 6: Commit**

```bash
git add crates/skein-model/src/params.rs crates/skein-engine/src/kinematics.rs \
  scenarios/straight-road.json scenarios/test-ridges.json docs/metrics/straight-road.json \
  docs/metrics/test-ridges.json docs/metrics/valley-watch-m0.json \
  docs/specs/2026-09-24-skein-design.md
git commit -m "feat(engine): fly drones as small multirotors and enforce the operating floor"
```

---


### Task 2: Identity rules for report fusion

**Files:**
- Modify: `crates/skein-model/src/params.rs`
- Modify: `crates/skein-autonomy/src/track/tracker.rs`
- Modify: `crates/skein-autonomy/tests/fusion.rs`
- Modify: `crates/skein-engine/src/sim.rs`
- Modify: `scenarios/straight-road.json` (generated)
- Modify: `scenarios/test-ridges.json` (generated)
- Modify: `docs/metrics/straight-road.json` (generated)
- Modify: `docs/metrics/test-ridges.json` (generated)
- Modify: `docs/metrics/valley-watch-m0.json` (generated)

**Interfaces:**
- Consumes: M1a's `Perception` (`step_drone`, `step_station`, `reports`, `tracks`, `track`), `Track`, `covariance_intersection`, `assign`, `TrackingParams`.
- Produces:
  - `Track` gains `public: bool` and `born: u64`. `public` is true when other nodes may know the identity: this node reported it, or adopted it from a report. `born` is the tick this node started the track.
  - `Perception::renames(&self) -> &[(TrackId, TrackId)]`: this step's identity changes, `(old, new)`, in order.
  - `Perception::fused(&self) -> &[(NodeId, TrackId)]`: this step's report fusions, `(source, identity fused into)`. Task 8's handover and slot-following logic read both logs.
  - `TrackingParams::identity_gate: f64`, default 18.4207 (chi-square, 2 degrees of freedom, 99.99 %).
  - `SNAPSHOT_FORMAT = 3`.

This resolves carried items 1, 3 and 6.

M1a fused a report into the local track with the same identity, with no gate. One identity can name different vehicles at different nodes, so M1a could blend two vehicles into one estimate. The new rules, per report source:
1. **The identity match is gated.** A report fuses into the local track holding its identity only when their positions agree within `identity_gate`.
2. **Everything else associates by position.** The remaining reports go through gated global nearest neighbour on position (`gate`, 13.8155), exactly as unmatched reports did before.
3. **A leftover report starts a confirmed track under the reporter's identity.** If a local track already holds that identity, the new track gets a fresh local one instead. On the ground station, whose node id is 0, fresh identities have origin 0.
4. **On fusion, private identities yield.** A private track (never reported, never adopted) takes the report's identity. Between public identities the lower wins (spec §6.3). A rename that would collide with another local track is skipped.
5. **Merges follow the same rule.** A duplicate merge keeps the public identity when exactly one side is public, and the lower otherwise.

Every rename and every fusion is logged for the step. `merge_into` now fails closed: when Covariance Intersection fails, the survivor is left exactly as it was.

M1a's `a_reporter_is_followed_by_identity_through_a_maneuver` pinned the ungated behaviour: a report 130 m from the prediction fused by name. It becomes `a_reporter_is_followed_by_identity_through_a_turn`, a real 0.5 s turn inside the gate.

Measured over 10 Valley Watch (M1) seeds with the prototype's custody brain, under the 3σ custody rule:

| Rules | Identity changes | Swaps | Error samples > 100 m |
|---|---|---|---|
| M1a rules | 145.7 | 111.4 | 109 |
| Gate 18.42 and the yield rule | 123.2 | 99.2 | 56 |

A gate of 25 without the yield rule, the yield rule without a gate, and gates of 13.8, 25, 50 and 100 with it all measured worse (see the preamble).

- [ ] **Step 1: Write the failing tests**

In `crates/skein-model/src/params.rs`, after:
```rust
        assert!(bad(|t| t.confirm_hits = 0).contains("tracking.confirm_hits"));
        assert!(bad(|t| t.confirm_hits = 4).contains("tracking.confirm_hits"));
        assert!(bad(|t| t.confirm_window = 9).contains("tracking.confirm_window"));
```
insert:
```rust
        assert!(bad(|t| t.identity_gate = 0.0).contains("tracking.identity_gate"));
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
mod tests {
    use super::*;

    // Controller ruling R17 (final review): when Covariance Intersection fails, the report
    // contributes nothing, so the track must not look refreshed, renamed or confirmed by it.
    #[test]
    fn a_failed_intersection_leaves_the_track_untouched() {
        let est = Estimate {
            x: [1000.0, 1000.0, 10.0, 0.0],
            p: linalg::diag([16.0, 16.0, 9.0, 9.0]),
        };
        let mut track = Track {
            status: TrackStatus::Tentative,
            ..Track::confirmed(TrackId { origin: 7, seq: 3 }, est, 10)
        };
        let before = track.clone();
        // A lower identity, a later measurement and a covariance CI cannot use.
        let r = Received {
            source: 2,
            id: TrackId { origin: 1, seq: 0 },
            est: Estimate {
                x: est.x,
                p: [[f64::NAN; 4]; 4],
            },
            meas_tick: 20,
        };
        assert!(covariance_intersection(&track.est, &r.est).is_none());
        fuse_into(&mut track, &r);
        assert_eq!(track, before);
    }
}
```
with:
```rust
mod tests {
    use super::*;

    fn est(e: f64) -> Estimate {
        Estimate {
            x: [e, 1000.0, 10.0, 0.0],
            p: linalg::diag([16.0, 16.0, 9.0, 9.0]),
        }
    }

    // Controller ruling R17 (final review): when Covariance Intersection fails, the report
    // contributes nothing, so the track must not look refreshed, renamed or confirmed by it.
    #[test]
    fn a_failed_intersection_leaves_the_track_untouched() {
        let mut p = Perception::default();
        p.tracks.push(Track {
            status: TrackStatus::Tentative,
            ..Track::confirmed(TrackId { origin: 7, seq: 3 }, est(1000.0), 10)
        });
        let before = p.tracks[0].clone();
        // A lower identity, a later measurement and a covariance CI cannot use.
        let r = Received {
            source: 2,
            id: TrackId { origin: 1, seq: 0 },
            est: Estimate {
                x: before.est.x,
                p: [[f64::NAN; 4]; 4],
            },
            meas_tick: 20,
        };
        assert!(covariance_intersection(&before.est, &r.est).is_none());
        p.fuse(0, &r);
        assert_eq!(p.tracks[0], before);
        assert!(p.renames().is_empty() && p.fused().is_empty());
    }

    // Carried forward from M1a: merging a duplicate fails closed like report fusion does.
    #[test]
    fn a_failed_merge_leaves_the_survivor_untouched() {
        let mut keep = Track {
            status: TrackStatus::Tentative,
            own_tick: Some(10),
            hits: 0b1,
            opportunities: 1,
            ..Track::confirmed(TrackId { origin: 1, seq: 0 }, est(1000.0), 10)
        };
        let before = keep.clone();
        let gone = Track {
            est: Estimate {
                x: est(1000.0).x,
                p: [[f64::NAN; 4]; 4],
            },
            own_tick: Some(20),
            hits: 0b110,
            opportunities: 3,
            ..Track::confirmed(TrackId { origin: 1, seq: 1 }, est(1000.0), 20)
        };
        merge_into(&mut keep, &gone);
        assert_eq!(keep, before);
        // With a usable duplicate the merge refreshes the survivor as before.
        let good = Track {
            own_tick: Some(20),
            ..Track::confirmed(TrackId { origin: 1, seq: 1 }, est(1001.0), 20)
        };
        merge_into(&mut keep, &good);
        assert_eq!(
            (keep.meas_tick, keep.own_tick, keep.status),
            (20, Some(20), TrackStatus::Confirmed)
        );
    }
}
```

In `crates/skein-autonomy/tests/fusion.rs`, replace:
```rust
}

#[test]
fn a_reporter_is_followed_by_identity_through_a_maneuver() {
    let w = world();
    let mut s = Perception::default();
    s.step_station(&station_view(&w, 11, &[report(4, 10, id(4, 0), P, EAST)]));
    // Two seconds later the vehicle has turned back: 130 m from the prediction, far outside the
    // gate. The same identity still fuses instead of starting a second track.
    let back = [report(4, 30, id(4, 0), Vec2::new(900.0, 1000.0), -EAST)];
    s.step_station(&station_view(&w, 31, &back));
    assert_eq!(s.tracks().len(), 1);
    let t = &s.tracks()[0];
    assert_eq!((t.id, t.meas_tick), (id(4, 0), 30));
    assert!((t.est.pos() - Vec2::new(899.0, 1000.0)).norm() < 20.0);
}

#[test]
```
with:
```rust
}

#[test]
fn a_reporter_is_followed_by_identity_through_a_turn() {
    let w = world();
    let mut s = Perception::default();
    s.step_station(&station_view(&w, 11, &[report(4, 10, id(4, 0), P, EAST)]));
    // Half a second later (a custodian's report period) the vehicle has turned north: 5 m from
    // where constant velocity puts it, inside the identity gate, so the same identity fuses.
    let turned = [report(
        4,
        15,
        id(4, 0),
        P + Vec2::new(0.0, 5.0),
        Vec2::new(0.0, 10.0),
    )];
    s.step_station(&station_view(&w, 16, &turned));
    assert_eq!(s.tracks().len(), 1);
    let t = &s.tracks()[0];
    assert_eq!((t.id, t.meas_tick), (id(4, 0), 15));
}

// Carried forward from M1a: one identity can name different vehicles at different nodes. A
// report whose identity the station holds, but hundreds of metres from that track, must not blend
// the two vehicles: it starts a track of its own under a fresh station identity, and the original
// track is left exactly as it was.
#[test]
fn one_identity_naming_two_vehicles_never_blends_them() {
    let w = world();
    let mut s = Perception::default();
    s.step_station(&station_view(&w, 11, &[report(3, 10, id(3, 0), P, EAST)]));
    let mut alone = s.clone();
    let far = P + Vec2::new(500.0, 0.0);
    s.step_station(&station_view(
        &w,
        12,
        &[report(5, 11, id(3, 0), far, -EAST)],
    ));
    alone.step_station(&station_view(&w, 12, &[]));
    assert_eq!(s.tracks().len(), 2);
    assert_eq!(s.track(id(3, 0)), alone.track(id(3, 0)));
    let other = s.tracks().iter().find(|t| t.id != id(3, 0)).unwrap();
    assert_eq!(other.id.origin, 0, "a fresh ground-station identity");
    assert!((other.est.pos() - (far - EAST * 0.1)).norm() < 1e-6);
}

#[test]
```

In `crates/skein-autonomy/tests/fusion.rs`, after:
```rust
    assert_eq!(station.picture().len(), 1);
    assert_eq!(station.picture()[0].id, id(4, 0));
}
```
insert:
```rust

/// Drone 5 tracking a vehicle moving east from (1600, 1500) at 10 m/s for ticks `1..=last`.
fn tracked_by_drone_5(last: u64) -> (common::World, Perception) {
    let w = world();
    let here = Vec2::new(1500.0, 1500.0);
    let mut p = Perception::new(Role::Drone);
    for k in 1..=last {
        let at = Vec2::new(1600.0 + k as f64, 1500.0);
        p.step_drone(&drone_view(&w, k, 5, here, &[], &[det(k, at)]));
    }
    (w, p)
}

#[test]
fn a_private_identity_yields_to_a_reported_one_and_the_rename_is_logged() {
    let (w, mut p) = tracked_by_drone_5(2);
    assert_eq!((p.tracks()[0].id, p.tracks()[0].public), (id(5, 0), false));
    // A higher identity from drone 9: the private (5, 0) yields rather than competing.
    let at = Vec2::new(1603.0, 1500.0);
    let inbox = [report(9, 2, id(9, 2), Vec2::new(1602.0, 1500.0), EAST)];
    p.step_drone(&drone_view(
        &w,
        3,
        5,
        Vec2::new(1500.0, 1500.0),
        &inbox,
        &[det(3, at)],
    ));
    let t = &p.tracks()[0];
    assert_eq!((p.tracks().len(), t.id, t.public), (1, id(9, 2), true));
    assert_eq!(p.renames(), &[(id(5, 0), id(9, 2))]);
    assert_eq!(p.fused(), &[(9, id(9, 2))]);
}

#[test]
fn between_public_identities_the_lower_wins() {
    let (w, mut p) = tracked_by_drone_5(5);
    // Reporting makes (5, 0) public.
    let v = drone_view(&w, 5, 5, Vec2::new(1500.0, 1500.0), &[], &[]);
    let mut out = Vec::new();
    p.reports(&v, |_| true, &mut out);
    assert!(p.tracks()[0].public && !out.is_empty());
    let here = Vec2::new(1500.0, 1500.0);
    let higher = [report(9, 5, id(9, 2), Vec2::new(1605.0, 1500.0), EAST)];
    p.step_drone(&drone_view(&w, 6, 5, here, &higher, &[]));
    assert_eq!(p.tracks()[0].id, id(5, 0));
    let lower = [report(2, 6, id(2, 8), Vec2::new(1606.0, 1500.0), EAST)];
    p.step_drone(&drone_view(&w, 7, 5, here, &lower, &[]));
    assert_eq!(p.tracks()[0].id, id(2, 8));
    assert_eq!(p.renames(), &[(id(5, 0), id(2, 8))]);
}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-autonomy --test fusion && cargo test -p skein-autonomy --lib tracker`
Expected: FAIL to compile. The errors are: no field `identity_gate` on type `TrackingParams`; no field `public` on type `Track`; no method named `renames` (and `fused`) found for struct `Perception`.

- [ ] **Step 3: Implement the identity rules**

In `crates/skein-model/src/params.rs`, after:
```rust
    pub station_drop_s: f64,
    /// Seconds between one drone's track reports (2 Hz).
    pub report_period_s: f64,
```
insert:
```rust
    /// Chi-square gate on the 2-dof position distance inside which a report fuses into the local
    /// track of the same identity (99.99 %); outside it the identity names another object.
    pub identity_gate: f64,
```

In `crates/skein-model/src/params.rs`, after:
```rust
            drone_drop_s: 15.0,
            station_drop_s: 30.0,
            report_period_s: 0.5,
```
insert:
```rust
            identity_gate: 18.4207,
```

In `crates/skein-model/src/params.rs`, after:
```rust
            ("drone_drop_s", self.drone_drop_s),
            ("station_drop_s", self.station_drop_s),
            ("report_period_s", self.report_period_s),
```
insert:
```rust
            ("identity_gate", self.identity_gate),
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
//! Per-node perception (spec §6.2–6.3). A drone predicts its tracks, fuses the track reports it
//! received, associates its own detections, confirms and drops tracks, merges duplicates and
//! reports the tracks it observes. The ground station runs the same code on reports alone; its
//! tracks are the operator picture. Everything iterates in track-identity or source order, so the
//! result never depends on the order in which nodes are processed.

use crate::track::assign::assign;
use crate::track::fusion::covariance_intersection;
use crate::track::kf::{self, Estimate};
use serde::{Deserialize, Serialize};
use skein_model::linalg;
use skein_model::msg::{Dest, Message, NodeId, Payload, TrackId, TrackReport};
use skein_model::params::TrackingParams;
use skein_model::sensor::{Detection, observable};
use skein_model::view::{LocalView, Outgoing, StationView};
```
with:
```rust
//! Per-node perception (spec §6.2–6.3). A drone predicts its tracks, fuses the track reports it
//! received, associates its own detections, confirms and drops tracks, merges duplicates and
//! reports the tracks it is asked to. The ground station runs the same code on reports alone; its
//! tracks are the operator picture. Everything iterates in track-identity or source order, so the
//! result never depends on the order in which nodes are processed.
//!
//! Identity (spec §6.3, sharpened in M1b). A track's identity is *private* until this node
//! reports it; a track adopted from a report is *public*. When a report fuses into a track, a
//! private identity yields to the report's; between two public identities the lower wins. A
//! report matches the local track of the same identity only inside `identity_gate`; outside it
//! the identity names a different object at the reporter, so the report is associated by position
//! alone and never renames a track to an identity another local track already holds; a report
//! that starts a track under such a colliding identity gets a fresh identity from this node.

use crate::track::assign::assign;
use crate::track::fusion::covariance_intersection;
use crate::track::kf::{self, Estimate};
use serde::{Deserialize, Serialize};
use skein_model::linalg;
use skein_model::msg::{Dest, GROUND_STATION, Message, NodeId, Payload, TrackId, TrackReport};
use skein_model::params::TrackingParams;
use skein_model::sensor::{Detection, observable};
use skein_model::view::{LocalView, Outgoing, StationView};
```

In `crates/skein-autonomy/src/track/tracker.rs`, after:
```rust
    pub own_tick: Option<u64>,
    /// Normalized innovation squared of the latest own update (spec §6.2).
    pub nis: f64,
```
insert:
```rust
    /// Whether other nodes may know this identity: adopted from a report, or reported by this node.
    pub public: bool,
    /// The tick this node started the track.
    pub born: u64,
```

In `crates/skein-autonomy/src/track/tracker.rs`, after:
```rust
            meas_tick,
            own_tick: None,
            nis: 0.0,
```
insert:
```rust
            public: true,
            born: meas_tick,
```

In `crates/skein-autonomy/src/track/tracker.rs`, after:
```rust
    tick: u64,
    /// The tick of this drone's previous report round (0 before the first).
    last_report_tick: u64,
```
insert:
```rust
    /// Identity changes during the latest step, in order: `(old, new)`.
    renames: Vec<(TrackId, TrackId)>,
    /// Reports fused during the latest step: the source and the identity of the track it fused
    /// into, as of the end of the step.
    fused: Vec<(NodeId, TrackId)>,
```

In `crates/skein-autonomy/src/track/tracker.rs`, after:
```rust
            next_seq: 0,
            tick: 0,
            last_report_tick: 0,
```
insert:
```rust
            renames: Vec::new(),
            fused: Vec::new(),
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
            .map(|i| &self.tracks[i])
    }

    /// One tick for a drone: predict, fuse received reports, associate own detections, confirm
    /// or delete tentative tracks, start new ones, drop stale tracks and merge duplicates.
    pub fn step_drone(&mut self, view: &LocalView<'_>) {
        let p = view.tracking;
        self.advance(view.tick, view.dt, p);
        self.ingest_reports(view.inbox, view.tick, view.dt, p);
        let (updated, used) = self.ingest_detections(view.observations, view.tick, p);
        self.lifecycle(view, &updated);
        self.births(view.observations, &used, view.id, view.tick, p);
```
with:
```rust
            .map(|i| &self.tracks[i])
    }

    /// Identity changes during the latest step, in order: `(old, new)`. Following them from an
    /// identity held before the step leads to its identity after the step.
    pub fn renames(&self) -> &[(TrackId, TrackId)] {
        &self.renames
    }

    /// Reports fused during the latest step: `(source, identity of the track it fused into)`.
    pub fn fused(&self) -> &[(NodeId, TrackId)] {
        &self.fused
    }

    /// One tick for a drone: predict, fuse received reports, associate own detections, confirm
    /// or delete tentative tracks, start new ones, drop stale tracks and merge duplicates.
    pub fn step_drone(&mut self, view: &LocalView<'_>) {
        let p = view.tracking;
        self.renames.clear();
        self.fused.clear();
        self.advance(view.tick, view.dt, p);
        self.ingest_reports(view.inbox, view.tick, view.dt, view.id, p);
        let (updated, used) = self.ingest_detections(view.observations, view.tick, p);
        self.lifecycle(view, &updated);
        self.births(view.observations, &used, view.id, view.tick, p);
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
    /// merge duplicates.
    pub fn step_station(&mut self, view: &StationView<'_>) {
        let p = view.tracking;
        self.advance(view.tick, view.dt, p);
        self.ingest_reports(view.inbox, view.tick, view.dt, p);
        self.drop_stale(view.tick, TrackingParams::ticks(p.station_drop_s, view.dt));
        self.merge_duplicates(p);
    }

    /// On this drone's 2 Hz phase, report every confirmed track that `wanted` accepts and that one
    /// of this drone's own detections updated since its previous report round (spec §6.3).
    pub fn reports(
        &mut self,
        view: &LocalView<'_>,
```
with:
```rust
    /// merge duplicates.
    pub fn step_station(&mut self, view: &StationView<'_>) {
        let p = view.tracking;
        self.renames.clear();
        self.fused.clear();
        self.advance(view.tick, view.dt, p);
        self.ingest_reports(view.inbox, view.tick, view.dt, GROUND_STATION, p);
        self.drop_stale(view.tick, TrackingParams::ticks(p.station_drop_s, view.dt));
        self.merge_duplicates(p);
    }

    /// On this drone's 2 Hz phase, report every confirmed track that `wanted` accepts and that one
    /// of this drone's own detections updated since its previous report round (spec §6.3). A
    /// reported identity becomes public.
    pub fn reports(
        &mut self,
        view: &LocalView<'_>,
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
        if !(view.tick + u64::from(view.id)).is_multiple_of(period) {
            return;
        }
        for t in &self.tracks {
            let fresh = t.own_tick.is_some_and(|k| k > self.last_report_tick);
            if t.is_confirmed() && fresh && wanted(t) {
                out.push(Outgoing {
                    to: Dest::Broadcast,
                    payload: Payload::TrackReport(TrackReport {
```
with:
```rust
        if !(view.tick + u64::from(view.id)).is_multiple_of(period) {
            return;
        }
        for t in &mut self.tracks {
            let fresh = t.own_tick.is_some_and(|k| k > self.last_report_tick);
            if t.is_confirmed() && fresh && wanted(t) {
                t.public = true;
                out.push(Outgoing {
                    to: Dest::Broadcast,
                    payload: Payload::TrackReport(TrackReport {
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
    /// Fuse every received track report, one source at a time in ascending source order. A
    /// report that is not `usable` is dropped here, so it can neither start nor touch a track.
    fn ingest_reports(&mut self, inbox: &[Message], tick: u64, dt: f64, p: &TrackingParams) {
        let mut reports: Vec<Received> = inbox
            .iter()
            .filter_map(|msg| match &msg.payload {
```
with:
```rust
    /// Fuse every received track report, one source at a time in ascending source order. A
    /// report that is not `usable` is dropped here, so it can neither start nor touch a track.
    fn ingest_reports(
        &mut self,
        inbox: &[Message],
        tick: u64,
        dt: f64,
        node: NodeId,
        p: &TrackingParams,
    ) {
        let mut reports: Vec<Received> = inbox
            .iter()
            .filter_map(|msg| match &msg.payload {
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
        while start < reports.len() {
            let source = reports[start].source;
            let len = reports[start..].partition_point(|r| r.source == source);
            self.ingest_source(&reports[start..start + len], p);
            start += len;
        }
    }

    /// Reports from one source: identity matches first, then gated global nearest neighbour on
    /// position; each report left over starts a confirmed track under the reporter's identity.
    fn ingest_source(&mut self, reports: &[Received], p: &TrackingParams) {
        let mut taken = vec![false; self.tracks.len()];
        let mut pending = Vec::new();
        for (i, r) in reports.iter().enumerate() {
            match self.tracks.binary_search_by(|t| t.id.cmp(&r.id)) {
                Ok(k) if !taken[k] => {
                    taken[k] = true;
                    fuse_into(&mut self.tracks[k], r);
                }
                _ => pending.push(i),
            }
```
with:
```rust
        while start < reports.len() {
            let source = reports[start].source;
            let len = reports[start..].partition_point(|r| r.source == source);
            self.ingest_source(&reports[start..start + len], node, p);
            start += len;
        }
    }

    /// Reports from one source: identity matches inside `identity_gate` first, then gated global
    /// nearest neighbour on position; each report left over starts a confirmed track under the
    /// reporter's identity, or under a fresh identity when a local track already holds that one.
    fn ingest_source(&mut self, reports: &[Received], node: NodeId, p: &TrackingParams) {
        let mut taken = vec![false; self.tracks.len()];
        let mut pending = Vec::new();
        for (i, r) in reports.iter().enumerate() {
            match self.tracks.binary_search_by(|t| t.id.cmp(&r.id)) {
                Ok(k)
                    if !taken[k]
                        && position_distance2(&self.tracks[k].est, &r.est)
                            .is_none_or(|d2| d2 <= p.identity_gate) =>
                {
                    taken[k] = true;
                    self.fuse(k, r);
                }
                _ => pending.push(i),
            }
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
            position_distance2(&tracks[free[b]].est, &reports[pending[a]].est)
                .filter(|&d2| d2 <= p.gate)
        });
        for (a, pick) in pairs.iter().enumerate() {
            let r = &reports[pending[a]];
            match pick {
                Some(b) => fuse_into(&mut self.tracks[free[*b]], r),
                None => self.tracks.push(Track::confirmed(r.id, r.est, r.meas_tick)),
            }
        }
        self.tracks.sort_by(|a, b| a.id.cmp(&b.id));
    }

    /// Associate this tick's detections with tracks (gated global nearest neighbour) and update
    /// the matched tracks. Returns which tracks were updated and which detections were used.
    fn ingest_detections(
```
with:
```rust
            position_distance2(&tracks[free[b]].est, &reports[pending[a]].est)
                .filter(|&d2| d2 <= p.gate)
        });
        let mut born = Vec::new();
        for (a, pick) in pairs.iter().enumerate() {
            let r = &reports[pending[a]];
            match pick {
                Some(b) => self.fuse(free[*b], r),
                None => born.push(pending[a]),
            }
        }
        for i in born {
            let r = &reports[i];
            let id = if self.holds(r.id) {
                self.fresh_id(node)
            } else {
                r.id
            };
            self.tracks.push(Track::confirmed(id, r.est, r.meas_tick));
            self.fused.push((r.source, id));
        }
        self.tracks.sort_by(|a, b| a.id.cmp(&b.id));
    }

    /// Whether some local track holds identity `id`.
    fn holds(&self, id: TrackId) -> bool {
        self.tracks.iter().any(|t| t.id == id)
    }

    fn fresh_id(&mut self, node: NodeId) -> TrackId {
        let id = TrackId {
            origin: node,
            seq: self.next_seq,
        };
        self.next_seq += 1;
        id
    }

    /// Fuse a report into track `k`. When Covariance Intersection fails the report contributes
    /// nothing, so the track keeps its estimate, measurement tick, identity and status. Otherwise
    /// the track takes the report's identity when its own is private, or the lower of the two
    /// when both are public, unless another local track already holds the report's identity.
    fn fuse(&mut self, k: usize, r: &Received) {
        let Some(f) = covariance_intersection(&self.tracks[k].est, &r.est) else {
            return;
        };
        let old = self.tracks[k].id;
        let new = if self.tracks[k].public {
            old.min(r.id)
        } else {
            r.id
        };
        let new = if new != old && self.holds(new) {
            old
        } else {
            new
        };
        let t = &mut self.tracks[k];
        t.est = f.est;
        t.meas_tick = t.meas_tick.max(r.meas_tick);
        t.status = TrackStatus::Confirmed;
        if new != old {
            t.id = new;
            t.public = true;
            self.rename(old, new);
        }
        self.fused.push((r.source, new));
    }

    /// Record that identity `old` is now `new`, following it in this step's fusion log.
    fn rename(&mut self, old: TrackId, new: TrackId) {
        self.renames.push((old, new));
        for f in &mut self.fused {
            if f.1 == old {
                f.1 = new;
            }
        }
    }

    /// Associate this tick's detections with tracks (gated global nearest neighbour) and update
    /// the matched tracks. Returns which tracks were updated and which detections were used.
    fn ingest_detections(
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
        self.tracks.retain(|_| flags.next().unwrap_or(true));
    }

    /// Start a tentative track for every detection no track took: its first sensing opportunity
    /// and its first hit.
    fn births(
        &mut self,
        dets: &[Detection],
```
with:
```rust
        self.tracks.retain(|_| flags.next().unwrap_or(true));
    }

    /// Start a tentative track with a private identity for every detection no track took: its
    /// first sensing opportunity and its first hit.
    fn births(
        &mut self,
        dets: &[Detection],
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
        p: &TrackingParams,
    ) {
        for (det, _) in dets.iter().zip(used).filter(|(_, u)| !**u) {
            let id = TrackId {
                origin: node,
                seq: self.next_seq,
            };
            self.next_seq += 1;
            self.tracks.push(Track {
                id,
                status: TrackStatus::Tentative,
```
with:
```rust
        p: &TrackingParams,
    ) {
        for (det, _) in dets.iter().zip(used).filter(|(_, u)| !**u) {
            let id = self.fresh_id(node);
            self.tracks.push(Track {
                id,
                status: TrackStatus::Tentative,
```

In `crates/skein-autonomy/src/track/tracker.rs`, after:
```rust
                meas_tick: tick,
                own_tick: Some(tick),
                nis: 0.0,
```
insert:
```rust
                public: false,
                born: tick,
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
    }

    /// Merge pairs of tracks whose full states agree within `merge_gate` (4-dof chi-square). The
    /// lower identity survives (spec §6.3).
    fn merge_duplicates(&mut self, p: &TrackingParams) {
        'scan: loop {
            for i in 0..self.tracks.len() {
                for j in (i + 1)..self.tracks.len() {
                    if same_object(&self.tracks[i].est, &self.tracks[j].est, p.merge_gate) {
                        let gone = self.tracks.remove(j);
                        merge_into(&mut self.tracks[i], &gone);
                        continue 'scan;
                    }
                }
```
with:
```rust
    }

    /// Merge pairs of tracks whose full states agree within `merge_gate` (4-dof chi-square). The
    /// survivor takes the public identity when exactly one of the two is public, and the lower
    /// identity otherwise (spec §6.3).
    fn merge_duplicates(&mut self, p: &TrackingParams) {
        'scan: loop {
            for i in 0..self.tracks.len() {
                for j in (i + 1)..self.tracks.len() {
                    if same_object(&self.tracks[i].est, &self.tracks[j].est, p.merge_gate) {
                        let gone = self.tracks.remove(j);
                        let keep_old = self.tracks[i].id;
                        let survivor = if gone.public && !self.tracks[i].public {
                            gone.id
                        } else {
                            keep_old
                        };
                        merge_into(&mut self.tracks[i], &gone);
                        if survivor != keep_old {
                            self.tracks[i].id = survivor;
                            self.tracks[i].public = true;
                            self.rename(keep_old, survivor);
                            self.tracks.sort_by(|a, b| a.id.cmp(&b.id));
                        } else {
                            self.rename(gone.id, keep_old);
                        }
                        continue 'scan;
                    }
                }
```

In `crates/skein-autonomy/src/track/tracker.rs`, replace:
```rust
        && linalg::cholesky(&r.cov).is_some()
}

/// Fuse a report into a track. When Covariance Intersection fails the report contributes
/// nothing, so the track keeps its estimate, measurement tick, identity and status.
fn fuse_into(track: &mut Track, r: &Received) {
    let Some(f) = covariance_intersection(&track.est, &r.est) else {
        return;
    };
    track.est = f.est;
    track.meas_tick = track.meas_tick.max(r.meas_tick);
    track.id = track.id.min(r.id);
    track.status = TrackStatus::Confirmed;
}

fn merge_into(keep: &mut Track, gone: &Track) {
    if let Some(f) = covariance_intersection(&keep.est, &gone.est) {
        keep.est = f.est;
    }
    keep.meas_tick = keep.meas_tick.max(gone.meas_tick);
    keep.own_tick = keep.own_tick.max(gone.own_tick);
    if gone.is_confirmed() {
```
with:
```rust
        && linalg::cholesky(&r.cov).is_some()
}

/// Fold a duplicate into the track that survives. When Covariance Intersection fails the
/// duplicate contributes nothing: the survivor keeps its estimate, measurement ticks, status and
/// confirmation history.
fn merge_into(keep: &mut Track, gone: &Track) {
    let Some(f) = covariance_intersection(&keep.est, &gone.est) else {
        return;
    };
    keep.est = f.est;
    keep.meas_tick = keep.meas_tick.max(gone.meas_tick);
    keep.own_tick = keep.own_tick.max(gone.own_tick);
    if gone.is_confirmed() {
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
    }
}

/// Must change whenever `SimState`'s serialized layout changes (2: M1a's tracking state).
const SNAPSHOT_FORMAT: u32 = 2;

#[derive(Serialize)]
struct SnapshotRef<'a> {
```
with:
```rust
    }
}

/// Must change whenever `SimState`'s serialized layout changes (2: M1a's tracking state; 3: M1b's
/// custody brain, track identity state and decision records).
const SNAPSHOT_FORMAT: u32 = 3;

#[derive(Serialize)]
struct SnapshotRef<'a> {
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy && cargo test -p skein-model params`
Expected: PASS. The new tests are `one_identity_naming_two_vehicles_never_blends_them`, `a_private_identity_yields_to_a_reported_one_and_the_rename_is_logged`, `between_public_identities_the_lower_wins`, `a_reporter_is_followed_by_identity_through_a_turn` and `a_failed_merge_leaves_the_survivor_untouched`. M1a's fusion, crossing and tracking tests still pass.

- [ ] **Step 5: Regenerate, lint, check parity**

```bash
cargo run --release -p skein-cli -- gen-test-tile --out scenarios
bash tools/metrics/summaries.sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
```

Expected: every command passes, with three `parity ok` lines.
- The test worlds gain `"identity_gate": 18.4207` in their `tracking` section.
- In `docs/metrics/valley-watch-m0.json`, identity changes go from 163 to 166 and swaps from 109 to 110. That is one patrol seed, in which every seer still reports, so the reporting rule of Task 8 does most of the work. The other two summaries change only their digests.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-model/src/params.rs crates/skein-autonomy/src/track/tracker.rs \
  crates/skein-autonomy/tests/fusion.rs crates/skein-engine/src/sim.rs \
  scenarios/straight-road.json scenarios/test-ridges.json docs/metrics/straight-road.json \
  docs/metrics/test-ridges.json docs/metrics/valley-watch-m0.json
git commit -m "fix(autonomy): gate identity matches in report fusion and fail merges closed"
```

---


### Task 3: Mission areas, search and custody parameters, gossip messages and the decision-record vocabulary

**Files:**
- Modify: `crates/skein-model/src/lib.rs`
- Create: `crates/skein-model/src/mission.rs`
- Modify: `crates/skein-model/src/msg.rs`
- Modify: `crates/skein-model/src/params.rs`
- Modify: `crates/skein-model/src/view.rs`
- Modify: `crates/skein-autonomy/tests/brains.rs`
- Modify: `crates/skein-autonomy/tests/common/mod.rs`
- Modify: `crates/skein-engine/src/frame.rs`
- Modify: `crates/skein-engine/src/scenario.rs`
- Modify: `crates/skein-engine/src/sim.rs`
- Modify: `crates/skein-engine/src/testworld.rs`
- Modify: `crates/skein-engine/src/vehicles.rs`
- Modify: `scenarios/straight-road.json` (generated)
- Modify: `scenarios/test-ridges.json` (generated)
- Modify: `docs/metrics/straight-road.json` (generated)
- Modify: `docs/metrics/test-ridges.json` (generated)
- Modify: `docs/metrics/valley-watch-m0.json` (generated)

**Interfaces:**
- Consumes: `Vec2`, `TrackId`, `NodeId`, `PatrolArea`, `Terrain::{width_m, depth_m}`, the scenario loader and `vehicles::spawn`.
- Produces:
  - `skein_model::mission`:
    - `MissionArea { name: String, priority: f64, polygon: Vec<Vec2> }` with `contains(&self, p: Vec2) -> bool` (even-odd rule) and `validate(&self, label: &str) -> Result<(), String>`;
    - `area_priority(areas: &[MissionArea], p: Vec2) -> Option<f64>`, the highest containing priority;
    - `CellGrid { cell_m: f64, cols: u32, rows: u32 }` with `covering(width_m, depth_m, cell_m) -> Self`, `len()`, `is_empty()`, `cell_at(p) -> Option<u32>`, `center(cell) -> Vec2` and `cells_within(p, radius, out: &mut Vec<u32>)`;
    - `SearchCell { cell: u32, priority: f64 }`;
    - `search_cells(grid, areas) -> Vec<SearchCell>`: the cells whose centers lie in an area, or every cell at priority 1 when there are no areas.
  - `skein_model::msg`:
    - `SlotId { track: TrackId, index: u8 }`, ordered by track, then index;
    - `Claim { holder: NodeId, slot: Option<SlotId>, bid: f64, tick: u64 }`;
    - `Payload::Coverage { tick: u64, cells: Vec<u32> }`;
    - `Payload::Allocation { claims: Vec<Claim>, search: Option<Vec2> }`.
  - `skein_model::params`:
    - `SearchParams { cell_m: 100, gossip_period_s: 1, footprint_m: 600, footprint_stride: 2, travel_scale_m: 1000, teammate_radius_m: 600, teammate_factor: 0.25, reselect_ratio: 1.5, staleness_half_s: 300 }`;
    - `CustodyParams { round_period_s: 1, lease_s: 5, hysteresis: 0.10, continuity: 0.05, outside_priority: 0.5, high_priority: 2, horizon_s: 20, sample_s: 2, ring_radii_m: [350, 700], ring_bearings: 8, travel_scale_m: 500, bid_radius_m: 3000, handover_timeout_s: 30, planning_margin_deg: 3 }`;
    - both have `validate()`, and `CustodyParams::sample_times()` yields `0, 2, …, 20` s.
  - `skein_model::view`:
    - `MissionPublic::new(ground_station, initial_patrol, areas, grid)`, with public `areas`, `grid` and `search_cells`;
    - `LocalView` gains `search: &SearchParams`, `custody: &CustodyParams` and `on_phase(&self, period: u64) -> bool` (true when `(tick + id)` is a multiple of `period`);
    - `Activity` gains `Search`, `Custody` and `Handover`;
    - `Reason` gains `ReachedCell`, `BetterCell`, `Won { slot, from: Option<NodeId> }`, `Outbid { by, los_loss_s: Option<f64> }`, `HandedOver { to }`, `HandoverTimedOut { to }`, `LeaseExpired { slot }` and `TrackLost`;
    - `Alternative::{Hold { slot, priority, visibility, travel, continuity, score }, Search { cell, priority, staleness_s, travel_cost, penalty, score }}` with `score()`;
    - `DecisionRecord` gains `slot`, `alternatives` (best first, at most three), `claims` and `nis`.
  - `skein_engine::scenario`:
    - `Scenario` gains optional `areas`, `search` and `custody` sections;
    - `VehicleSpec` gains `start_edges: Vec<u32>` (empty: any edge);
    - `vehicles::spawn(roads, start_edges: &[u32], seed, id)`.
  - `skein-autonomy`'s test helpers (`tests/common/mod.rs`) give `World` default search and custody parameters.

This task adds the vocabulary that the rest of the plan uses. Two behaviours change here: scenario validation, and where vehicles may start.

Spec §5.5 puts mission areas and priorities in the scenario file, and §6.4's coverage grid is public mission data, so every drone numbers the cells the same way. Areas are optional: a scenario without them is searched everywhere at priority 1, which keeps the M0 scenarios meaningful.

Every new field is validated with its name in the message (Review Focus 5). `lease_s` must cover at least two allocation rounds, so a claim cannot expire between two refreshes. `horizon_s / sample_s` must give 1–64 forecast samples.

The frame's drone activity code gains 2 (search), 3 (custody) and 4 (handover).

- [ ] **Step 1: Write the failing tests**

In `crates/skein-model/src/lib.rs`, after:
```rust
pub mod geom;
pub mod linalg;
```
insert:
```rust
pub mod mission;
```

Create `crates/skein-model/src/mission.rs`:
```rust
//! Mission areas and the search grid.

use crate::geom::Vec2;

#[cfg(test)]
mod tests {
    use super::*;

    fn square(name: &str, priority: f64, lo: f64, hi: f64) -> MissionArea {
        MissionArea {
            name: name.into(),
            priority,
            polygon: vec![
                Vec2::new(lo, lo),
                Vec2::new(hi, lo),
                Vec2::new(hi, hi),
                Vec2::new(lo, hi),
            ],
        }
    }

    #[test]
    fn polygons_contain_their_inside_only() {
        // An L shape: the notch at the north-east is outside.
        let l = MissionArea {
            name: "L".into(),
            priority: 1.0,
            polygon: vec![
                Vec2::new(0.0, 0.0),
                Vec2::new(200.0, 0.0),
                Vec2::new(200.0, 100.0),
                Vec2::new(100.0, 100.0),
                Vec2::new(100.0, 200.0),
                Vec2::new(0.0, 200.0),
            ],
        };
        assert!(l.contains(Vec2::new(50.0, 50.0)));
        assert!(l.contains(Vec2::new(150.0, 50.0)));
        assert!(l.contains(Vec2::new(50.0, 150.0)));
        assert!(!l.contains(Vec2::new(150.0, 150.0)));
        assert!(!l.contains(Vec2::new(-1.0, 50.0)));
        assert!(!l.contains(Vec2::new(50.0, 201.0)));
    }

    #[test]
    fn the_highest_containing_priority_wins() {
        let areas = [
            square("wide", 1.0, 0.0, 1000.0),
            square("hot", 3.0, 400.0, 600.0),
        ];
        assert_eq!(area_priority(&areas, Vec2::new(100.0, 100.0)), Some(1.0));
        assert_eq!(area_priority(&areas, Vec2::new(500.0, 500.0)), Some(3.0));
        assert_eq!(area_priority(&areas, Vec2::new(1500.0, 500.0)), None);
    }

    #[test]
    fn areas_validate_with_the_field_name() {
        let mut a = square("a", 1.0, 0.0, 10.0);
        assert!(a.validate("areas[0]").is_ok());
        a.priority = 0.0;
        assert!(
            a.validate("areas[0]")
                .unwrap_err()
                .contains("areas[0].priority")
        );
        let mut b = square("b", 1.0, 0.0, 10.0);
        b.polygon.truncate(2);
        assert!(
            b.validate("areas[1]")
                .unwrap_err()
                .contains("areas[1].polygon")
        );
    }

    #[test]
    fn the_grid_maps_points_to_cells_and_back() {
        let g = CellGrid::covering(1030.0, 500.0, 100.0);
        assert_eq!((g.cols, g.rows, g.len()), (11, 5, 55));
        assert_eq!(g.cell_at(Vec2::new(0.0, 0.0)), Some(0));
        assert_eq!(g.cell_at(Vec2::new(1029.0, 499.0)), Some(54));
        assert_eq!(g.cell_at(Vec2::new(250.0, 150.0)), Some(13));
        assert_eq!(g.center(13), Vec2::new(250.0, 150.0));
        assert_eq!(g.cell_at(Vec2::new(-0.1, 10.0)), None);
        assert_eq!(g.cell_at(Vec2::new(10.0, 500.0)), None);
    }

    #[test]
    fn cells_within_a_radius_are_those_whose_centers_are_inside() {
        let g = CellGrid::covering(1000.0, 1000.0, 100.0);
        let mut out = Vec::new();
        g.cells_within(Vec2::new(500.0, 500.0), 100.0, &mut out);
        // Centers at (450|550, 450|550) are 70.7 m away; the next ring is 158 m away.
        assert_eq!(out, vec![44, 45, 54, 55]);
        let brute: Vec<u32> = (0..100)
            .filter(|&c| (g.center(c) - Vec2::new(130.0, 870.0)).norm() <= 260.0)
            .collect();
        g.cells_within(Vec2::new(130.0, 870.0), 260.0, &mut out);
        assert_eq!(out, brute);
        g.cells_within(Vec2::new(-900.0, 500.0), 100.0, &mut out);
        assert!(out.is_empty());
    }

    #[test]
    fn search_cells_follow_the_areas_or_cover_everything() {
        let g = CellGrid::covering(1000.0, 1000.0, 100.0);
        assert_eq!(search_cells(&g, &[]).len(), 100);
        let cells = search_cells(&g, &[square("a", 2.0, 0.0, 300.0)]);
        assert_eq!(cells.len(), 9);
        assert!(cells.iter().all(|c| c.priority == 2.0));
        assert_eq!(cells[0].cell, 0);
    }
}
```

In `crates/skein-model/src/msg.rs`, after:
```rust
        let json = serde_json::to_string(&msg).unwrap();
        assert_eq!(serde_json::from_str::<Message>(&json).unwrap(), msg);
    }
```
insert:
```rust

    #[test]
    fn slots_order_by_track_then_index() {
        let slot = |origin, seq, index| SlotId {
            track: TrackId { origin, seq },
            index,
        };
        assert!(slot(1, 0, 1) < slot(1, 1, 0));
        assert!(slot(1, 1, 0) < slot(1, 1, 1));
        assert!(slot(1, 9, 1) < slot(2, 0, 0));
    }

    #[test]
    fn gossip_messages_survive_a_round_trip() {
        let claim = Claim {
            holder: 4,
            slot: Some(SlotId {
                track: TrackId { origin: 2, seq: 7 },
                index: 0,
            }),
            bid: 0.625,
            tick: 90,
        };
        for payload in [
            Payload::Coverage {
                tick: 90,
                cells: vec![3, 4, 5, 107],
            },
            Payload::Allocation {
                claims: vec![claim],
                search: Some(Vec2::new(150.0, 250.0)),
            },
        ] {
            let msg = Message {
                from: 4,
                to: Dest::Broadcast,
                sent_tick: 90,
                payload,
            };
            let json = serde_json::to_string(&msg).unwrap();
            assert_eq!(serde_json::from_str::<Message>(&json).unwrap(), msg);
        }
    }
```

In `crates/skein-model/src/params.rs`, after:
```rust
        assert!(bad(|d| d.max_accel = 0.0).contains("drone.max_accel"));
    }
```
insert:
```rust
    #[test]
    fn search_and_custody_defaults_follow_the_spec() {
        let s = SearchParams::default();
        assert!(s.validate().is_ok());
        assert_eq!((s.cell_m, s.gossip_period_s), (100.0, 1.0));
        let c = CustodyParams::default();
        assert!(c.validate().is_ok());
        assert_eq!(
            (c.round_period_s, c.lease_s, c.hysteresis),
            (1.0, 5.0, 0.10)
        );
        assert_eq!((c.horizon_s, c.sample_s), (20.0, 2.0));
        let times: Vec<f64> = c.sample_times().collect();
        assert_eq!(times.len(), 11);
        assert_eq!((times[0], times[10]), (0.0, 20.0));
    }

    #[test]
    fn search_and_custody_validation_names_the_field() {
        let s = |edit: fn(&mut SearchParams)| {
            let mut p = SearchParams::default();
            edit(&mut p);
            p.validate().unwrap_err()
        };
        assert!(s(|p| p.cell_m = 5.0).contains("search.cell_m"));
        assert!(s(|p| p.footprint_stride = 0).contains("search.footprint_stride"));
        assert!(s(|p| p.teammate_factor = 1.5).contains("search.teammate_factor"));
        assert!(s(|p| p.reselect_ratio = 0.5).contains("search.reselect_ratio"));
        let c = |edit: fn(&mut CustodyParams)| {
            let mut p = CustodyParams::default();
            edit(&mut p);
            p.validate().unwrap_err()
        };
        assert!(c(|p| p.lease_s = 1.0).contains("custody.lease_s"));
        assert!(c(|p| p.hysteresis = -0.1).contains("custody.hysteresis"));
        assert!(c(|p| p.sample_s = 0.1).contains("custody.horizon_s / custody.sample_s"));
        assert!(c(|p| p.ring_bearings = 0).contains("custody.ring_bearings"));
        assert!(c(|p| p.planning_margin_deg = 45.0).contains("custody.planning_margin_deg"));
        assert!(c(|p| p.ring_radii_m[1] = f64::NAN).contains("custody.ring_radii_m[1]"));
    }
```

In `crates/skein-engine/src/scenario.rs`, after:
```rust
        assert!(Scenario::from_json(&typo).is_err());
    }
```
insert:
```rust
    #[test]
    fn mission_areas_and_start_edges_load_and_validate() {
        let b = with(|s| {
            s.vehicles.start_edges = vec![0, 2];
            s.areas = vec![MissionArea {
                name: "north".into(),
                priority: 2.0,
                polygon: vec![
                    Vec2::new(0.0, 1500.0),
                    Vec2::new(2540.0, 1500.0),
                    Vec2::new(2540.0, 2540.0),
                ],
            }];
        })
        .unwrap();
        assert_eq!(b.scenario.areas[0].priority, 2.0);
        assert_eq!(b.scenario.vehicles.start_edges, vec![0, 2]);
        let err = with(|s| s.vehicles.start_edges = vec![99]).unwrap_err();
        assert!(
            err.to_string()
                .contains("vehicles.start_edges names edge 99"),
            "{err}"
        );
        let err = with(|s| {
            s.areas = vec![MissionArea {
                name: "line".into(),
                priority: 1.0,
                polygon: vec![Vec2::new(0.0, 0.0), Vec2::new(1.0, 1.0)],
            }]
        })
        .unwrap_err();
        assert!(err.to_string().contains("areas[0].polygon"), "{err}");
        let err = with(|s| s.custody.lease_s = 0.5).unwrap_err();
        assert!(err.to_string().contains("custody.lease_s"), "{err}");
        let err = with(|s| s.search.cell_m = 1.0).unwrap_err();
        assert!(err.to_string().contains("search.cell_m"), "{err}");
    }

    #[test]
    fn the_new_sections_are_optional_and_strict() {
        let f = test_ridges_files();
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        let obj = v.as_object_mut().unwrap();
        for key in ["areas", "search", "custody"] {
            obj.remove(key);
        }
        let s = Scenario::from_json(&v.to_string()).unwrap();
        assert!(s.areas.is_empty() && s.vehicles.start_edges.is_empty());
        assert_eq!(s.search, SearchParams::default());
        assert_eq!(s.custody, CustodyParams::default());
        let typo = f.scenario_json.replacen("\"lease_s\"", "\"lease\"", 1);
        assert!(Scenario::from_json(&typo).is_err());
    }
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-model && cargo test -p skein-engine scenario`
Expected: FAIL to compile. The errors are: cannot find type `CellGrid` in this scope; cannot find function `area_priority` in this scope; cannot find type `SearchParams` in this scope.

- [ ] **Step 3: Implement the vocabulary and wire it through the scenario and the view**

In `crates/skein-model/src/mission.rs`, replace:
```rust
//! Mission areas and the search grid.

use crate::geom::Vec2;

#[cfg(test)]
mod tests {
```
with:
```rust
//! Mission areas and the search grid (spec §5.5, §6.4). Both are public mission data: every drone
//! and the ground station hold the same copy from the start.

use crate::geom::Vec2;
use serde::{Deserialize, Serialize};

/// A polygonal area the operator wants watched, with its priority (spec §5.5).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MissionArea {
    pub name: String,
    /// Relative importance; 1 is ordinary.
    pub priority: f64,
    /// Vertices in order (either winding); the last connects back to the first.
    pub polygon: Vec<Vec2>,
}

impl MissionArea {
    /// Whether `p` lies inside the polygon (even–odd rule; a point exactly on an edge may fall
    /// either way).
    pub fn contains(&self, p: Vec2) -> bool {
        let v = &self.polygon;
        let mut inside = false;
        let mut j = v.len().wrapping_sub(1);
        for i in 0..v.len() {
            let (a, b) = (v[i], v[j]);
            if (a.n > p.n) != (b.n > p.n) {
                let e = a.e + (p.n - a.n) * (b.e - a.e) / (b.n - a.n);
                if p.e < e {
                    inside = !inside;
                }
            }
            j = i;
        }
        inside
    }

    pub fn validate(&self, label: &str) -> Result<(), String> {
        if !(self.priority.is_finite() && self.priority > 0.0) {
            return Err(format!(
                "{label}.priority must be positive, found {}",
                self.priority
            ));
        }
        if self.polygon.len() < 3 {
            return Err(format!(
                "{label}.polygon needs at least 3 vertices, found {}",
                self.polygon.len()
            ));
        }
        if self
            .polygon
            .iter()
            .any(|p| !(p.e.is_finite() && p.n.is_finite()))
        {
            return Err(format!("{label}.polygon has a non-finite vertex"));
        }
        Ok(())
    }
}

/// The highest priority among the areas containing `p`, or `None` outside all of them.
pub fn area_priority(areas: &[MissionArea], p: Vec2) -> Option<f64> {
    areas
        .iter()
        .filter(|a| a.contains(p))
        .map(|a| a.priority)
        .reduce(f64::max)
}

/// A square grid over the terrain tile, numbered row by row from the south-west corner.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct CellGrid {
    pub cell_m: f64,
    pub cols: u32,
    pub rows: u32,
}

impl CellGrid {
    /// The grid of `cell_m` cells covering a `width_m × depth_m` tile.
    pub fn covering(width_m: f64, depth_m: f64, cell_m: f64) -> Self {
        let count = |len: f64| ((len / cell_m).ceil() as u32).max(1);
        Self {
            cell_m,
            cols: count(width_m),
            rows: count(depth_m),
        }
    }

    pub fn len(&self) -> usize {
        self.cols as usize * self.rows as usize
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// The cell containing `p`, or `None` outside the grid.
    pub fn cell_at(&self, p: Vec2) -> Option<u32> {
        if !(p.e >= 0.0 && p.n >= 0.0) {
            return None;
        }
        let c = (p.e / self.cell_m) as u32;
        let r = (p.n / self.cell_m) as u32;
        (c < self.cols && r < self.rows).then_some(r * self.cols + c)
    }

    pub fn center(&self, cell: u32) -> Vec2 {
        let (c, r) = (cell % self.cols, cell / self.cols);
        Vec2::new(
            (f64::from(c) + 0.5) * self.cell_m,
            (f64::from(r) + 0.5) * self.cell_m,
        )
    }

    /// Every cell whose center lies within `radius` of `p`, in cell order.
    pub fn cells_within(&self, p: Vec2, radius: f64, out: &mut Vec<u32>) {
        out.clear();
        let lo = |x: f64| (((x - radius) / self.cell_m - 0.5).ceil().max(0.0)) as u32;
        let hi = |x: f64, n: u32| {
            let v = ((x + radius) / self.cell_m - 0.5).floor();
            if v < 0.0 {
                None
            } else {
                Some((v as u32).min(n - 1))
            }
        };
        let (Some(c1), Some(r1)) = (hi(p.e, self.cols), hi(p.n, self.rows)) else {
            return;
        };
        let (c0, r0) = (lo(p.e), lo(p.n));
        for r in r0..=r1 {
            for c in c0..=c1 {
                let cell = r * self.cols + c;
                if (self.center(cell) - p).norm() <= radius {
                    out.push(cell);
                }
            }
        }
    }
}

/// A cell a searching drone may choose, with the priority of the areas containing its center.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct SearchCell {
    pub cell: u32,
    pub priority: f64,
}

/// The cells worth searching: every cell whose center lies in a mission area, with that area's
/// priority. Without mission areas the whole grid is searched at priority 1.
pub fn search_cells(grid: &CellGrid, areas: &[MissionArea]) -> Vec<SearchCell> {
    (0..grid.len() as u32)
        .filter_map(|cell| {
            let priority = if areas.is_empty() {
                Some(1.0)
            } else {
                area_priority(areas, grid.center(cell))
            };
            priority.map(|priority| SearchCell { cell, priority })
        })
        .collect()
}

#[cfg(test)]
mod tests {
```

In `crates/skein-model/src/msg.rs`, replace:
```rust
    pub source: NodeId,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Payload {
    /// A drone's own-state report at 1 Hz. The operator's picture of its fleet comes only from these.
    Heartbeat { pos: Vec3, vel: Vec3 },
    /// Operator intent relayed by the ground station. Higher `seq` supersedes lower.
    PatrolArea { area: PatrolArea, seq: u64 },
    /// A confirmed track, broadcast at 2 Hz by drones that are observing it.
    TrackReport(TrackReport),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
```
with:
```rust
    pub source: NodeId,
}

/// One custody slot (spec §6.5): slot `index` of track `track`. Every confirmed track has slot 0;
/// a high-priority track also has slot 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct SlotId {
    pub track: TrackId,
    pub index: u8,
}

/// A drone's latest claim in the custody auction: the slot it bids for or holds and its bid,
/// stamped with the tick it made the claim. `slot: None` withdraws every earlier claim.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Claim {
    pub holder: NodeId,
    pub slot: Option<SlotId>,
    pub bid: f64,
    pub tick: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Payload {
    /// A drone's own-state report at 1 Hz. The operator's picture of its fleet comes only from these.
    Heartbeat { pos: Vec3, vel: Vec3 },
    /// Operator intent relayed by the ground station. Higher `seq` supersedes lower.
    PatrolArea { area: PatrolArea, seq: u64 },
    /// A confirmed track, broadcast at 2 Hz by its custodians and by drones observing a track
    /// nobody has claimed.
    TrackReport(TrackReport),
    /// Coverage gossip at 1 Hz (spec §6.4): the grid cells the sender observed at `tick`.
    Coverage { tick: u64, cells: Vec<u32> },
    /// Allocation gossip at 1 Hz (spec §6.5): the sender's own claim and the winning claims it
    /// knows, and the search goal it is flying to, if any.
    Allocation {
        claims: Vec<Claim>,
        search: Option<Vec2>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
```

In `crates/skein-model/src/params.rs`, replace:
```rust
//! Per-type parameters: drone flight (spec §5.3), sensor (§6.1) and tracking (§6.2–6.3).
//! Scenario files may override any field.

use core::f64::consts::PI;
use serde::{Deserialize, Serialize};
```
with:
```rust
//! Per-type parameters: drone flight (spec §5.3), sensor (§6.1), tracking (§6.2–6.3), search
//! (§6.4) and custody (§6.5–6.6). Scenario files may override any field.

use core::f64::consts::PI;
use serde::{Deserialize, Serialize};
```

In `crates/skein-model/src/params.rs`, before:
```rust
#[cfg(test)]
mod tests {
    use super::*;
```
insert:
```rust
/// Search (spec §6.4): the coverage grid, its gossip and the choice of cell to search.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SearchParams {
    /// Coverage grid cell size, m.
    pub cell_m: f64,
    /// Seconds between one drone's coverage updates, each gossiped at once (1 Hz).
    pub gossip_period_s: f64,
    /// Horizontal radius around the drone inside which a cell can count as observed, m.
    pub footprint_m: f64,
    /// Each coverage update tests one of this many interleaved subsets of the footprint, so every
    /// footprint cell is tested once per `footprint_stride` updates.
    pub footprint_stride: u32,
    /// The travel cost of a cell at distance `d` is `1 + d / travel_scale_m`.
    pub travel_scale_m: f64,
    /// Cells within this distance of a teammate's announced search goal are penalized, m.
    pub teammate_radius_m: f64,
    /// The score of a penalized cell is multiplied by this factor.
    pub teammate_factor: f64,
    /// A searching drone changes goal early only for a cell scoring this many times higher.
    pub reselect_ratio: f64,
    /// Staleness enters a cell's score as `s / (s + staleness_half_s)`, so search scores share
    /// the custody bids' 0–1 scale in decision records.
    pub staleness_half_s: f64,
}

impl Default for SearchParams {
    fn default() -> Self {
        Self {
            cell_m: 100.0,
            gossip_period_s: 1.0,
            footprint_m: 600.0,
            footprint_stride: 2,
            travel_scale_m: 1000.0,
            teammate_radius_m: 600.0,
            teammate_factor: 0.25,
            reselect_ratio: 1.5,
            staleness_half_s: 300.0,
        }
    }
}

impl SearchParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value) in [
            ("cell_m", self.cell_m),
            ("gossip_period_s", self.gossip_period_s),
            ("footprint_m", self.footprint_m),
            ("travel_scale_m", self.travel_scale_m),
            ("teammate_radius_m", self.teammate_radius_m),
            ("staleness_half_s", self.staleness_half_s),
        ] {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("search.{name} must be positive, found {value}"));
            }
        }
        if self.cell_m < 10.0 {
            return Err(format!(
                "search.cell_m must be at least 10, found {}",
                self.cell_m
            ));
        }
        if !(1..=16).contains(&self.footprint_stride) {
            return Err(format!(
                "search.footprint_stride must be in 1..=16, found {}",
                self.footprint_stride
            ));
        }
        if !(self.teammate_factor >= 0.0 && self.teammate_factor <= 1.0) {
            return Err(format!(
                "search.teammate_factor must be in [0, 1], found {}",
                self.teammate_factor
            ));
        }
        if !(self.reselect_ratio.is_finite() && self.reselect_ratio >= 1.0) {
            return Err(format!(
                "search.reselect_ratio must be at least 1, found {}",
                self.reselect_ratio
            ));
        }
        Ok(())
    }
}

/// Custody allocation (spec §6.5) and anticipatory handoff (§6.6).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct CustodyParams {
    /// Seconds between one drone's allocation rounds (1 Hz).
    pub round_period_s: f64,
    /// A claim its holder has not refreshed for this long expires, s.
    pub lease_s: f64,
    /// A bid displaces the current holder only when it exceeds the holder's bid by this fraction.
    pub hysteresis: f64,
    /// A holder's bid for the slot it holds is raised by this fraction.
    pub continuity: f64,
    /// Priority of a track outside every mission area.
    pub outside_priority: f64,
    /// A track inside a mission area of at least this priority is high priority: two slots.
    pub high_priority: f64,
    /// Predicted visibility looks this far ahead along the forecast path, s.
    pub horizon_s: f64,
    /// ... sampling it this often, s.
    pub sample_s: f64,
    /// Observation-point candidates lie on rings this far from the predicted position, m.
    pub ring_radii_m: [f64; 2],
    /// Candidates per ring and altitude.
    pub ring_bearings: u32,
    /// The travel factor of a point at distance `d` is `1 / (1 + d / travel_scale_m)`.
    pub travel_scale_m: f64,
    /// A drone bids only on tracks within this distance, m.
    pub bid_radius_m: f64,
    /// A custodian that was outbid keeps watching until its successor reports, at most this long, s.
    pub handover_timeout_s: f64,
    /// Observation planning treats the sensor's minimum depression angle as this much larger,
    /// degrees, so a chosen point keeps a margin inside the field of regard.
    pub planning_margin_deg: f64,
}

impl Default for CustodyParams {
    fn default() -> Self {
        Self {
            round_period_s: 1.0,
            lease_s: 5.0,
            hysteresis: 0.10,
            continuity: 0.05,
            outside_priority: 0.5,
            high_priority: 2.0,
            horizon_s: 20.0,
            sample_s: 2.0,
            ring_radii_m: [350.0, 700.0],
            ring_bearings: 8,
            travel_scale_m: 500.0,
            bid_radius_m: 3000.0,
            handover_timeout_s: 30.0,
            planning_margin_deg: 3.0,
        }
    }
}

impl CustodyParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value) in [
            ("round_period_s", self.round_period_s),
            ("lease_s", self.lease_s),
            ("outside_priority", self.outside_priority),
            ("high_priority", self.high_priority),
            ("horizon_s", self.horizon_s),
            ("sample_s", self.sample_s),
            ("ring_radii_m[0]", self.ring_radii_m[0]),
            ("ring_radii_m[1]", self.ring_radii_m[1]),
            ("travel_scale_m", self.travel_scale_m),
            ("bid_radius_m", self.bid_radius_m),
            ("handover_timeout_s", self.handover_timeout_s),
        ] {
            if !(value.is_finite() && value > 0.0) {
                return Err(format!("custody.{name} must be positive, found {value}"));
            }
        }
        for (name, value) in [
            ("hysteresis", self.hysteresis),
            ("continuity", self.continuity),
        ] {
            if !(value.is_finite() && (0.0..=1.0).contains(&value)) {
                return Err(format!("custody.{name} must be in [0, 1], found {value}"));
            }
        }
        if !(self.planning_margin_deg >= 0.0 && self.planning_margin_deg < 30.0) {
            return Err(format!(
                "custody.planning_margin_deg must be in [0, 30), found {}",
                self.planning_margin_deg
            ));
        }
        if self.lease_s < 2.0 * self.round_period_s {
            return Err(format!(
                "custody.lease_s ({}) must be at least two allocation rounds ({} s)",
                self.lease_s,
                2.0 * self.round_period_s
            ));
        }
        let samples = self.horizon_s / self.sample_s;
        if !(1.0..=64.0).contains(&samples) {
            return Err(format!(
                "custody.horizon_s / custody.sample_s must give 1 to 64 samples, found {samples}"
            ));
        }
        if !(1..=32).contains(&self.ring_bearings) {
            return Err(format!(
                "custody.ring_bearings must be in 1..=32, found {}",
                self.ring_bearings
            ));
        }
        Ok(())
    }

    /// Forecast sample times in seconds: `0, sample_s, …` up to `horizon_s`.
    pub fn sample_times(&self) -> impl Iterator<Item = f64> + '_ {
        let n = (self.horizon_s / self.sample_s).floor() as u32;
        (0..=n).map(|k| f64::from(k) * self.sample_s)
    }
}
```

In `crates/skein-model/src/view.rs`, replace:
```rust
//! The information boundary. Decision code receives only these views and writes only intents.

use crate::geom::{Vec2, Vec3};
use crate::msg::{Dest, Message, NodeId, OperatorInput, PatrolArea, Payload};
use crate::params::{DroneParams, SensorParams, TrackingParams};
use crate::rng::{AgentKey, AgentRng};
use crate::roads::RoadGraph;
use crate::sensor::Detection;
```
with:
```rust
//! The information boundary. Decision code receives only these views and writes only intents.

use crate::geom::{Vec2, Vec3};
use crate::mission::{CellGrid, MissionArea, SearchCell, search_cells};
use crate::msg::{Claim, Dest, Message, NodeId, OperatorInput, PatrolArea, Payload, SlotId};
use crate::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use crate::rng::{AgentKey, AgentRng};
use crate::roads::RoadGraph;
use crate::sensor::Detection;
```

In `crates/skein-model/src/view.rs`, replace:
```rust
    pub roads: &'a RoadGraph,
}

/// Public mission data.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MissionPublic {
    pub ground_station: Vec2,
    pub initial_patrol: PatrolArea,
}

/// A drone's own navigation solution. M0 fills it from truth; M4 adds drift and GPS denial.
```
with:
```rust
    pub roads: &'a RoadGraph,
}

/// Public mission data: the ground station, the mission areas with their priorities (spec §5.5)
/// and the search grid over the tile (§6.4).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MissionPublic {
    pub ground_station: Vec2,
    pub initial_patrol: PatrolArea,
    pub areas: Vec<MissionArea>,
    pub grid: CellGrid,
    /// The grid cells inside mission areas, with their priority, in cell order.
    pub search_cells: Vec<SearchCell>,
}

impl MissionPublic {
    pub fn new(
        ground_station: Vec2,
        initial_patrol: PatrolArea,
        areas: Vec<MissionArea>,
        grid: CellGrid,
    ) -> Self {
        let search_cells = search_cells(&grid, &areas);
        Self {
            ground_station,
            initial_patrol,
            areas,
            grid,
            search_cells,
        }
    }
}

/// A drone's own navigation solution. M0 fills it from truth; M4 adds drift and GPS denial.
```

In `crates/skein-model/src/view.rs`, after:
```rust
    pub params: &'a DroneParams,
    pub sensor: &'a SensorParams,
    pub tracking: &'a TrackingParams,
```
insert:
```rust
    pub search: &'a SearchParams,
    pub custody: &'a CustodyParams,
```

In `crates/skein-model/src/view.rs`, after:
```rust
    pub fn rng(&self) -> AgentRng {
        AgentRng::new(self.rng_key, self.tick)
    }
```
insert:
```rust

    /// Whether this tick is this drone's turn in a cycle of `period` ticks, staggered by id so
    /// the fleet's periodic work spreads evenly over the ticks.
    pub fn on_phase(&self, period: u64) -> bool {
        (self.tick + u64::from(self.id)).is_multiple_of(period.max(1))
    }
```

In `crates/skein-model/src/view.rs`, replace:
```rust
    #[default]
    Idle,
    Patrol,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Reason {
    #[default]
    None,
    Started,
    ReachedWaypoint,
    NewPatrolArea,
}

/// Why a drone is doing what it is doing. Powers the "why?" panel.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DecisionRecord {
    pub activity: Activity,
    pub target: Option<Vec2>,
    pub reason: Reason,
    pub last_change_tick: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
```
with:
```rust
    #[default]
    Idle,
    Patrol,
    /// Flying to a stale grid cell (spec §6.4).
    Search,
    /// Holding a custody slot (spec §6.5).
    Custody,
    /// Outbid, still watching until the new custodian reports (make-before-break, spec §6.6).
    Handover,
}

/// The most recent reason the activity changed (spec §6.7).
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub enum Reason {
    #[default]
    None,
    Started,
    ReachedWaypoint,
    NewPatrolArea,
    /// Search: arrived at the goal cell.
    ReachedCell,
    /// Search: another cell scored `reselect_ratio` times higher than the goal.
    BetterCell,
    /// Custody: this drone's claim won `slot`, displacing `from` when another drone held it.
    Won {
        slot: SlotId,
        from: Option<NodeId>,
    },
    /// Custody: a higher claim by `by` displaced this drone's. `los_loss_s` is when line of sight
    /// from here to the forecast path was predicted lost, if within the horizon.
    Outbid {
        by: NodeId,
        los_loss_s: Option<f64>,
    },
    /// Handover complete: the new custodian reported a contributing detection.
    HandedOver {
        to: NodeId,
    },
    /// The new custodian did not report within the handover timeout.
    HandoverTimedOut {
        to: NodeId,
    },
    /// The winning claim on the slot was not refreshed within the lease.
    LeaseExpired {
        slot: SlotId,
    },
    /// The held track is no longer among this drone's tracks.
    TrackLost,
}

/// One option a drone weighed at its latest allocation round, with its score breakdown.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum Alternative {
    /// Hold a custody slot: `score = priority × visibility × travel × (1 + continuity)`.
    Hold {
        slot: SlotId,
        priority: f64,
        /// Range-weighted fraction of the forecast path the best observation point would see.
        visibility: f64,
        travel: f64,
        continuity: f64,
        score: f64,
    },
    /// Search a cell: `score = urgency × priority ÷ travel_cost × penalty`, where urgency is
    /// `s / (s + search.staleness_half_s)` for staleness `s`, and 1 for a cell never observed.
    Search {
        cell: u32,
        priority: f64,
        /// Seconds since the cell was last observed; `None` if it never was.
        staleness_s: Option<f64>,
        travel_cost: f64,
        /// 1, or the teammate factor when a teammate's search goal is near.
        penalty: f64,
        score: f64,
    },
}

impl Alternative {
    pub fn score(&self) -> f64 {
        match self {
            Self::Hold { score, .. } | Self::Search { score, .. } => *score,
        }
    }
}

/// Why a drone is doing what it is doing (spec §6.7). Powers the "why?" panel.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DecisionRecord {
    pub activity: Activity,
    /// Where the drone is flying: a patrol waypoint, a search cell's center or an observation
    /// point.
    pub target: Option<Vec2>,
    /// The custody slot held, or being handed over.
    pub slot: Option<SlotId>,
    pub reason: Reason,
    pub last_change_tick: u64,
    /// The best options at the latest allocation round, best first, at most three.
    pub alternatives: Vec<Alternative>,
    /// The winning claims this drone knows, in slot order.
    pub claims: Vec<Claim>,
    /// Normalized innovation squared of the held track's latest own update.
    pub nis: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
```

In `crates/skein-autonomy/tests/brains.rs`, replace:
```rust
use skein_autonomy::{DroneAutonomy, HEARTBEAT_PERIOD_TICKS, PatrolBrain, StationBrain};
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::{Dest, GROUND_STATION, Message, OperatorInput, PatrolArea, Payload};
use skein_model::params::{DroneParams, SensorParams, TrackingParams};
use skein_model::rng::AgentKey;
use skein_model::roads::RoadGraph;
use skein_model::terrain::Terrain;
```
with:
```rust
use skein_autonomy::{DroneAutonomy, HEARTBEAT_PERIOD_TICKS, PatrolBrain, StationBrain};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::CellGrid;
use skein_model::msg::{Dest, GROUND_STATION, Message, OperatorInput, PatrolArea, Payload};
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::rng::AgentKey;
use skein_model::roads::RoadGraph;
use skein_model::terrain::Terrain;
```

In `crates/skein-autonomy/tests/brains.rs`, after:
```rust
    params: DroneParams,
    sensor: SensorParams,
    tracking: TrackingParams,
```
insert:
```rust
    search: SearchParams,
    custody: CustodyParams,
```

In `crates/skein-autonomy/tests/brains.rs`, replace:
```rust
    World {
        terrain: Terrain::from_heights("flat", 101, 101, 10.0, vec![500.0; 101 * 101]).unwrap(),
        roads: RoadGraph::empty(),
        mission: MissionPublic {
            ground_station: Vec2::new(500.0, 500.0),
            initial_patrol: area,
        },
        params: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
    }
}
```
with:
```rust
    World {
        terrain: Terrain::from_heights("flat", 101, 101, 10.0, vec![500.0; 101 * 101]).unwrap(),
        roads: RoadGraph::empty(),
        mission: MissionPublic::new(
            Vec2::new(500.0, 500.0),
            area,
            Vec::new(),
            CellGrid::covering(1000.0, 1000.0, 100.0),
        ),
        params: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
    }
}
```

In `crates/skein-autonomy/tests/brains.rs`, after:
```rust
        params: &w.params,
        sensor: &w.sensor,
        tracking: &w.tracking,
```
insert:
```rust
        search: &w.search,
        custody: &w.custody,
```

In `crates/skein-autonomy/tests/brains.rs`, replace:
```rust
    let seqs: Vec<u64> = out
        .outbox
        .iter()
        .map(|o| match o.payload {
            Payload::PatrolArea { seq, .. } => seq,
            Payload::Heartbeat { .. } => panic!("station sends no heartbeats"),
            Payload::TrackReport(_) => panic!("station sends no track reports"),
        })
        .collect();
    assert_eq!(seqs, vec![1, 2]);
```
with:
```rust
    let seqs: Vec<u64> = out
        .outbox
        .iter()
        .map(|o| match &o.payload {
            Payload::PatrolArea { seq, .. } => *seq,
            other => panic!("the station sends only patrol areas, found {other:?}"),
        })
        .collect();
    assert_eq!(seqs, vec![1, 2]);
```

In `crates/skein-autonomy/tests/common/mod.rs`, replace:
```rust
#![allow(dead_code, reason = "each test file uses a different subset")]

use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::{Dest, Message, PatrolArea, Payload, TrackId, TrackReport};
use skein_model::params::{DroneParams, SensorParams, TrackingParams};
use skein_model::rng::AgentKey;
use skein_model::roads::RoadGraph;
use skein_model::sensor::Detection;
```
with:
```rust
#![allow(dead_code, reason = "each test file uses a different subset")]

use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::CellGrid;
use skein_model::msg::{Dest, Message, PatrolArea, Payload, TrackId, TrackReport};
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::rng::AgentKey;
use skein_model::roads::RoadGraph;
use skein_model::sensor::Detection;
```

In `crates/skein-autonomy/tests/common/mod.rs`, after:
```rust
    pub params: DroneParams,
    pub sensor: SensorParams,
    pub tracking: TrackingParams,
```
insert:
```rust
    pub search: SearchParams,
    pub custody: CustodyParams,
```

In `crates/skein-autonomy/tests/common/mod.rs`, replace:
```rust
    World {
        terrain: Terrain::from_heights("flat", 301, 301, 10.0, vec![GROUND_M; 301 * 301]).unwrap(),
        roads: RoadGraph::empty(),
        mission: MissionPublic {
            ground_station: Vec2::new(1500.0, 1500.0),
            initial_patrol: area,
        },
        params: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
    }
}
```
with:
```rust
    World {
        terrain: Terrain::from_heights("flat", 301, 301, 10.0, vec![GROUND_M; 301 * 301]).unwrap(),
        roads: RoadGraph::empty(),
        mission: MissionPublic::new(
            Vec2::new(1500.0, 1500.0),
            area,
            Vec::new(),
            CellGrid::covering(3000.0, 3000.0, 100.0),
        ),
        params: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
    }
}
```

In `crates/skein-autonomy/tests/common/mod.rs`, after:
```rust
        params: &w.params,
        sensor: &w.sensor,
        tracking: &w.tracking,
```
insert:
```rust
        search: &w.search,
        custody: &w.custody,
```

In `crates/skein-engine/src/frame.rs`, replace:
```rust
use crate::vehicles;
use skein_model::view::Activity;

/// `e, n, u, heading, speed, activity`
pub const DRONE_STRIDE: usize = 6;
/// `e, n, u, heading`
pub const VEHICLE_STRIDE: usize = 4;
```
with:
```rust
use crate::vehicles;
use skein_model::view::Activity;

/// `e, n, u, heading, speed, activity` (0 idle, 1 patrol, 2 search, 3 custody, 4 handover)
pub const DRONE_STRIDE: usize = 6;
/// `e, n, u, heading`
pub const VEHICLE_STRIDE: usize = 4;
```

In `crates/skein-engine/src/frame.rs`, after:
```rust
    match a {
        Activity::Idle => 0.0,
        Activity::Patrol => 1.0,
```
insert:
```rust
        Activity::Search => 2.0,
        Activity::Custody => 3.0,
        Activity::Handover => 4.0,
```

In `crates/skein-engine/src/scenario.rs`, replace:
```rust
use crate::TICK_HZ;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
use skein_model::params::{DroneParams, SensorParams, TrackingParams};
use skein_model::roads::{RoadError, RoadGraph};
use skein_model::terrain::{Terrain, TerrainError};
```
with:
```rust
use crate::TICK_HZ;
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::MissionArea;
use skein_model::msg::PatrolArea;
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::roads::{RoadError, RoadGraph};
use skein_model::terrain::{Terrain, TerrainError};
```

In `crates/skein-engine/src/scenario.rs`, replace:
```rust
    pub fleet: FleetSpec,
    pub vehicles: VehicleSpec,
    pub patrol: PatrolArea,
    #[serde(default)]
    pub drone: DroneParams,
    #[serde(default)]
    pub sensor: SensorParams,
    #[serde(default)]
    pub tracking: TrackingParams,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
```
with:
```rust
    pub fleet: FleetSpec,
    pub vehicles: VehicleSpec,
    pub patrol: PatrolArea,
    /// Mission areas and their priorities (spec §5.5); none means the whole tile at priority 1.
    #[serde(default)]
    pub areas: Vec<MissionArea>,
    #[serde(default)]
    pub drone: DroneParams,
    #[serde(default)]
    pub sensor: SensorParams,
    #[serde(default)]
    pub tracking: TrackingParams,
    #[serde(default)]
    pub search: SearchParams,
    #[serde(default)]
    pub custody: CustodyParams,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
```

In `crates/skein-engine/src/scenario.rs`, after:
```rust
#[serde(deny_unknown_fields)]
pub struct VehicleSpec {
    pub count: u32,
```
insert:
```rust
    /// Road edges vehicles start on (spec §5.5 "start roads"); empty means any edge.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub start_edges: Vec<u32>,
```

In `crates/skein-engine/src/scenario.rs`, replace:
```rust
                s.vehicles.count
            ));
        }
        s.drone.validate().map_err(ScenarioError::Invalid)?;
        s.sensor.validate().map_err(ScenarioError::Invalid)?;
        s.tracking.validate().map_err(ScenarioError::Invalid)
    }

    pub fn duration_ticks(&self) -> u64 {
```
with:
```rust
                s.vehicles.count
            ));
        }
        let edges = self.roads.edges().len();
        if let Some(e) = s
            .vehicles
            .start_edges
            .iter()
            .find(|&&e| e as usize >= edges)
        {
            return invalid(format!(
                "vehicles.start_edges names edge {e}, but the road graph has {edges} edges"
            ));
        }
        for (i, area) in s.areas.iter().enumerate() {
            area.validate(&format!("areas[{i}]"))
                .map_err(ScenarioError::Invalid)?;
        }
        s.drone.validate().map_err(ScenarioError::Invalid)?;
        s.sensor.validate().map_err(ScenarioError::Invalid)?;
        s.tracking.validate().map_err(ScenarioError::Invalid)?;
        s.search.validate().map_err(ScenarioError::Invalid)?;
        s.custody.validate().map_err(ScenarioError::Invalid)
    }

    pub fn duration_ticks(&self) -> u64 {
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
use serde::{Deserialize, Serialize};
use skein_autonomy::{DroneAutonomy, FleetEntry, PatrolBrain, StationBrain, Track};
use skein_model::geom::{Vec2, Vec3};
```
insert:
```rust
use skein_model::mission::CellGrid;
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
impl Sim {
    pub fn new(bundle: Arc<ScenarioBundle>, seed: u64) -> Self {
        let sc = &bundle.scenario;
```
insert:
```rust
        let grid = CellGrid::covering(
            bundle.terrain.width_m(),
            bundle.terrain.depth_m(),
            sc.search.cell_m,
        );
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
            })
            .collect();
        let vehicles = (0..sc.vehicles.count)
            .map(|i| vehicles::spawn(&bundle.roads, seed, i))
            .collect();
        let mission = MissionPublic {
            ground_station: sc.ground_station,
            initial_patrol: sc.patrol,
        };
        let n = drones.len();
        let vehicle_count = sc.vehicles.count as usize;
        Self {
```
with:
```rust
            })
            .collect();
        let vehicles = (0..sc.vehicles.count)
            .map(|i| vehicles::spawn(&bundle.roads, &sc.vehicles.start_edges, seed, i))
            .collect();
        let mission = MissionPublic::new(sc.ground_station, sc.patrol, sc.areas.clone(), grid);
        let n = drones.len();
        let vehicle_count = sc.vehicles.count as usize;
        Self {
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
        let params = &bundle.scenario.drone;
        let sensor = &bundle.scenario.sensor;
        let tracking = &bundle.scenario.tracking;
```
insert:
```rust
        let search = &bundle.scenario.search;
        let custody = &bundle.scenario.custody;
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
                params,
                sensor,
                tracking,
```
insert:
```rust
                search,
                custody,
```

In `crates/skein-engine/src/testworld.rs`, replace:
```rust
use core::f64::consts::TAU;
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
use skein_model::params::{DroneParams, SensorParams, TrackingParams};
use skein_model::roads::{RoadClass, RoadGraph};
use skein_model::terrain::{TERRAIN_FORMAT, TerrainHeader, encode_heights};
```
with:
```rust
use core::f64::consts::TAU;
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::roads::{RoadClass, RoadGraph};
use skein_model::terrain::{TERRAIN_FORMAT, TerrainHeader, encode_heights};
```

In `crates/skein-engine/src/testworld.rs`, replace:
```rust
            launch_center: center,
            launch_radius: 200.0,
        },
        vehicles: VehicleSpec { count: 4 },
        patrol: PatrolArea {
            center,
            radius: 1000.0,
        },
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
```
with:
```rust
            launch_center: center,
            launch_radius: 200.0,
        },
        vehicles: VehicleSpec {
            count: 4,
            start_edges: Vec::new(),
        },
        patrol: PatrolArea {
            center,
            radius: 1000.0,
        },
        areas: Vec::new(),
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
```

In `crates/skein-engine/src/testworld.rs`, replace:
```rust
            launch_center: center,
            launch_radius: 100.0,
        },
        vehicles: VehicleSpec { count: 1 },
        // Waypoints keep 200 m from the tile edge, so the drones stay within 300 m of the road.
        patrol: PatrolArea {
            center,
            radius: 1800.0,
        },
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
```
with:
```rust
            launch_center: center,
            launch_radius: 100.0,
        },
        vehicles: VehicleSpec {
            count: 1,
            start_edges: Vec::new(),
        },
        // Waypoints keep 200 m from the tile edge, so the drones stay within 300 m of the road.
        patrol: PatrolArea {
            center,
            radius: 1800.0,
        },
        areas: Vec::new(),
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
```

In `crates/skein-engine/src/vehicles.rs`, replace:
```rust
        .clamp(MIN_SPEED, MAX_SPEED)
}

/// Place vehicle `id` on the road graph. Scenario validation guarantees a non-empty graph.
pub fn spawn(roads: &RoadGraph, seed: u64, id: u32) -> VehicleState {
    let all: Vec<u32> = (0..roads.edges().len() as u32).collect();
    let long: Vec<u32> = all
        .iter()
        .copied()
        .filter(|&e| roads.edge(e).length() >= MIN_SPAWN_EDGE_M)
        .collect();
    let pool = if long.is_empty() { all } else { long };
    let key = u64::from(id);
    let pick = |i: u64| draw(seed, Stream::VehicleSpawn, key, 0, i);
    let edge = pool[(pick(0) % pool.len() as u64) as usize];
```
with:
```rust
        .clamp(MIN_SPEED, MAX_SPEED)
}

/// Place vehicle `id` on the road graph: on one of `start_edges`, or on any edge at least
/// `MIN_SPAWN_EDGE_M` long when that list is empty. Scenario validation guarantees a non-empty
/// graph and valid start edges.
pub fn spawn(roads: &RoadGraph, start_edges: &[u32], seed: u64, id: u32) -> VehicleState {
    let pool: Vec<u32> = if start_edges.is_empty() {
        let all: Vec<u32> = (0..roads.edges().len() as u32).collect();
        let long: Vec<u32> = all
            .iter()
            .copied()
            .filter(|&e| roads.edge(e).length() >= MIN_SPAWN_EDGE_M)
            .collect();
        if long.is_empty() { all } else { long }
    } else {
        start_edges.to_vec()
    };
    let key = u64::from(id);
    let pick = |i: u64| draw(seed, Stream::VehicleSpawn, key, 0, i);
    let edge = pool[(pick(0) % pool.len() as u64) as usize];
```

In `crates/skein-engine/src/vehicles.rs`, replace:
```rust
    fn spawn_is_deterministic_and_on_the_graph() {
        let b = test_ridges_bundle();
        for id in 0..20 {
            let v = spawn(&b.roads, 7, id);
            assert_eq!(v, spawn(&b.roads, 7, id));
            assert!((v.edge as usize) < b.roads.edges().len());
            assert!((0.0..=b.roads.edge(v.edge).length()).contains(&v.s));
        }
        assert_ne!(spawn(&b.roads, 7, 0), spawn(&b.roads, 8, 0));
    }

    #[test]
    fn long_runs_stay_on_the_graph_with_bounded_speed() {
        let b = test_ridges_bundle();
        for id in 0..4 {
            let mut v = spawn(&b.roads, 3, id);
            for _ in 0..20_000 {
                let before = v.speed;
                step(&mut v, &b.roads, 3, id, DT);
```
with:
```rust
    fn spawn_is_deterministic_and_on_the_graph() {
        let b = test_ridges_bundle();
        for id in 0..20 {
            let v = spawn(&b.roads, &[], 7, id);
            assert_eq!(v, spawn(&b.roads, &[], 7, id));
            assert!((v.edge as usize) < b.roads.edges().len());
            assert!((0.0..=b.roads.edge(v.edge).length()).contains(&v.s));
        }
        assert_ne!(spawn(&b.roads, &[], 7, 0), spawn(&b.roads, &[], 8, 0));
    }

    #[test]
    fn long_runs_stay_on_the_graph_with_bounded_speed() {
        let b = test_ridges_bundle();
        for id in 0..4 {
            let mut v = spawn(&b.roads, &[], 3, id);
            for _ in 0..20_000 {
                let before = v.speed;
                step(&mut v, &b.roads, 3, id, DT);
```

In `crates/skein-engine/src/vehicles.rs`, replace:
```rust
    #[test]
    fn velocity_has_the_speed_and_heading_of_the_pose() {
        let b = test_ridges_bundle();
        let mut v = spawn(&b.roads, 3, 1);
        for _ in 0..3000 {
            step(&mut v, &b.roads, 3, 1, DT);
            let vel = velocity(&v, &b.roads);
```
with:
```rust
    #[test]
    fn velocity_has_the_speed_and_heading_of_the_pose() {
        let b = test_ridges_bundle();
        let mut v = spawn(&b.roads, &[], 3, 1);
        for _ in 0..3000 {
            step(&mut v, &b.roads, 3, 1, DT);
            let vel = velocity(&v, &b.roads);
```

In `crates/skein-engine/src/vehicles.rs`, replace:
```rust
        let b = test_ridges_bundle();
        let mut dwell_ticks = 0;
        for id in 0..8 {
            let mut v = spawn(&b.roads, 11, id);
            for _ in 0..20_000 {
                step(&mut v, &b.roads, 11, id, DT);
                if v.dwell_s > 0.0 {
```
with:
```rust
        let b = test_ridges_bundle();
        let mut dwell_ticks = 0;
        for id in 0..8 {
            let mut v = spawn(&b.roads, &[], 11, id);
            for _ in 0..20_000 {
                step(&mut v, &b.roads, 11, id, DT);
                if v.dwell_s > 0.0 {
```

In `crates/skein-engine/src/vehicles.rs`, replace:
```rust
            )],
        )
        .unwrap();
        let mut v = spawn(&roads, 1, 0);
        let mut saw_forward = false;
        let mut saw_backward = false;
        for _ in 0..5_000 {
```
with:
```rust
            )],
        )
        .unwrap();
        let mut v = spawn(&roads, &[], 1, 0);
        let mut saw_forward = false;
        let mut saw_backward = false;
        for _ in 0..5_000 {
```

In `crates/skein-engine/src/vehicles.rs`, replace:
```rust
        // The same vehicle, once held for 5 s at the start, takes the same route choices: route
        // randomness is keyed to legs, so a delay shifts timing but not the path.
        let b = test_ridges_bundle();
        let mut a = spawn(&b.roads, 5, 2);
        let mut c = a;
        c.dwell_s = 5.0;
        let mut edges_a = vec![a.edge];
```
with:
```rust
        // The same vehicle, once held for 5 s at the start, takes the same route choices: route
        // randomness is keyed to legs, so a delay shifts timing but not the path.
        let b = test_ridges_bundle();
        let mut a = spawn(&b.roads, &[], 5, 2);
        let mut c = a;
        c.dwell_s = 5.0;
        let mut edges_a = vec![a.edge];
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-model && cargo test -p skein-engine && cargo test -p skein-autonomy`
Expected: PASS. New tests in `mission.rs`:
- `polygons_contain_their_inside_only`
- `the_highest_containing_priority_wins`
- `areas_validate_with_the_field_name`
- `the_grid_maps_points_to_cells_and_back`
- `cells_within_a_radius_are_those_whose_centers_are_inside`
- `search_cells_follow_the_areas_or_cover_everything`

Elsewhere:
- `slots_order_by_track_then_index` and `gossip_messages_survive_a_round_trip`
- `search_and_custody_defaults_follow_the_spec` and `search_and_custody_validation_names_the_field`
- `mission_areas_and_start_edges_load_and_validate` and `the_new_sections_are_optional_and_strict`

- [ ] **Step 5: Regenerate, lint, check parity**

```bash
cargo run --release -p skein-cli -- gen-test-tile --out scenarios
bash tools/metrics/summaries.sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
```

Expected: every command passes, with three `parity ok` lines. The test worlds gain `areas: []` and the `search` and `custody` sections. The summaries change only their `final_digest`: each drone's decision record, which is part of the simulation state, gains fields. Every metric stays the same.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-model/src/lib.rs crates/skein-model/src/mission.rs \
  crates/skein-model/src/msg.rs crates/skein-model/src/params.rs crates/skein-model/src/view.rs \
  crates/skein-autonomy/tests/brains.rs crates/skein-autonomy/tests/common/mod.rs \
  crates/skein-engine/src/frame.rs crates/skein-engine/src/scenario.rs \
  crates/skein-engine/src/sim.rs crates/skein-engine/src/testworld.rs \
  crates/skein-engine/src/vehicles.rs scenarios/straight-road.json scenarios/test-ridges.json \
  docs/metrics/straight-road.json docs/metrics/test-ridges.json \
  docs/metrics/valley-watch-m0.json
git commit -m "feat(model): add mission areas, search and custody parameters and the custody vocabulary"
```

---


### Task 4: The custody rule, custody by rule, and time to first detection from mission-area entry

**Files:**
- Modify: `crates/skein-engine/src/evaluator.rs`
- Modify: `crates/skein-engine/src/sim.rs`
- Modify: `docs/metrics/straight-road.json` (generated)
- Modify: `docs/metrics/test-ridges.json` (generated)
- Modify: `docs/metrics/valley-watch-m0.json` (generated)

**Interfaces:**
- Consumes: M1a's `Evaluator::{new, update, summary}`, `Track::{meas_tick, est}`, `Estimate::pos_cov`, and `area_priority` (Task 3).
- Produces:
  - `evaluator::CustodyRule`, one of:
    - `ThreeSigma`;
    - `MaxAge { max_age_s: f64 }`;
    - `MaxSigma { max_sigma_m: f64 }`.

    It has `admits(&self, t: &Track, now: u64, dt: f64) -> bool`.
  - `CUSTODY_RULE: CustodyRule = MaxAge { max_age_s: 5.0 }`. This is OWNER DECISION 1, marked in the code.
  - `CUSTODY_RULES: [CustodyRule; 5]`.
  - `Evaluator::with_rule(vehicles, rule)`. `Evaluator::new(vehicles)` uses `CUSTODY_RULE`.
  - `VehicleTruth` gains `in_area: bool`.
  - `VehicleSummary` gains `first_in_area_s` and `time_to_first_detection_s`.
  - `Evaluation` gains:
    - `custody_rule`;
    - `custody_by_rule: Vec<RuleCustody { rule, custody_fraction }>`;
    - `time_to_first_detection: DetectionSummary { entered, detected, mean_s, max_s }`.

Carried item 2. Spec §6.8's custody counts a vehicle as held when some operator track contains its true position inside the track's 3σ gate. A coasting track's gate keeps growing, so an old track "holds" a vehicle hundreds of metres away. On test ridges, held-track error reached 418.6 m after Task 1.

The evaluator now does three things:
- **Custody under one rule.** It applies `CUSTODY_RULE` on top of the gate, and every other custody-derived figure follows the same rule: breaks, identity changes, swaps, NEES sampling and position error.
- **Custody under every candidate rule.** It also counts, for each of `CUSTODY_RULES`, the ticks each vehicle would be held under that rule. That gives each rule's custody fraction, the numbers behind OWNER DECISION 1.
- **Time to first detection.** Spec §6.8 counts it "from scenario start or first entry into a mission area". It is measured from the first tick the vehicle is inside a mission area, and a scenario without areas counts from the start. A vehicle already detected before it entered counts as 0 s.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-engine/src/evaluator.rs`, after:
```rust
        VehicleTruth {
            pos: Vec2::new(e, 0.0),
            vel: Vec2::new(ve, 0.0),
```
insert:
```rust
            in_area: true,
```

In `crates/skein-engine/src/evaluator.rs`, after:
```rust
        assert_eq!(s.vehicles[0].first_held_s, Some(0.1));
    }
```
insert:
```rust
    #[test]
    fn custody_rules_differ_only_in_which_tracks_may_hold() {
        // One vehicle; a track 10 m off with σ = 5 m, last measured 8 s ago.
        let v = [truth(100.0, 0.0)];
        let old = [track(id(1, 0), Vec2::new(110.0, 0.0), Vec2::ZERO, 20)];
        let held = |rule| {
            let mut ev = Evaluator::with_rule(1, rule);
            ev.update(100, DT, &v, &old, &[false]);
            ev.summary(DT).custody_fraction
        };
        assert_eq!(held(CustodyRule::ThreeSigma), 1.0);
        assert_eq!(held(CustodyRule::MaxAge { max_age_s: 10.0 }), 1.0);
        assert_eq!(held(CustodyRule::MaxAge { max_age_s: 5.0 }), 0.0);
        assert_eq!(held(CustodyRule::MaxSigma { max_sigma_m: 5.0 }), 1.0);
        assert_eq!(held(CustodyRule::MaxSigma { max_sigma_m: 4.9 }), 0.0);
        // Every candidate rule is reported beside the selected one.
        let mut ev = Evaluator::with_rule(1, CustodyRule::ThreeSigma);
        ev.update(100, DT, &v, &old, &[false]);
        let s = ev.summary(DT);
        assert_eq!(s.custody_rule, CustodyRule::ThreeSigma);
        let by: Vec<(CustodyRule, f64)> = s
            .custody_by_rule
            .iter()
            .map(|r| (r.rule, r.custody_fraction))
            .collect();
        assert_eq!(by.len(), CUSTODY_RULES.len());
        assert!(by.contains(&(CustodyRule::MaxAge { max_age_s: 5.0 }, 0.0)));
        assert!(by.contains(&(CustodyRule::ThreeSigma, 1.0)));
    }

    #[test]
    fn time_to_first_detection_counts_from_first_entry_into_a_mission_area() {
        let mut ev = Evaluator::new(3);
        let at = |in_area| VehicleTruth {
            in_area,
            ..truth(0.0, 0.0)
        };
        // Vehicle 0 enters an area at tick 10 and is detected at 25; vehicle 1 is detected at 5,
        // before it enters at 30 (time 0); vehicle 2 never enters and is never detected.
        for tick in 1..=40u64 {
            let v = [at(tick >= 10), at(tick >= 30), at(false)];
            ev.update(tick, DT, &v, &[], &[tick == 25, tick == 5, false]);
        }
        let s = ev.summary(DT);
        assert_eq!(s.vehicles[0].first_in_area_s, Some(1.0));
        assert_eq!(s.vehicles[0].time_to_first_detection_s, Some(1.5));
        assert_eq!(s.vehicles[1].time_to_first_detection_s, Some(0.0));
        assert_eq!(s.vehicles[2].first_in_area_s, None);
        let d = &s.time_to_first_detection;
        assert_eq!((d.entered, d.detected), (2, 2));
        assert_eq!((d.mean_s, d.max_s), (Some(0.75), Some(1.5)));
    }
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine evaluator`
Expected: FAIL to compile. The errors are: failed to resolve: use of undeclared type `CustodyRule`; no field `first_in_area_s` on type `VehicleSummary`.

- [ ] **Step 3: Implement the rule, custody by rule and time to first detection**

In `crates/skein-engine/src/evaluator.rs`, replace:
```rust
//! The evaluator (spec §6.8): measures the operator picture against truth after every tick. It
//! lives in the engine, which alone sees truth, and nothing in the simulation reads it back.
//!
//! Custody follows spec §6.8 literally: a track holds a vehicle when the vehicle's true position
//! is inside the track's own 3σ gate. The gate grows with the track's covariance, so an old track
//! with a wide covariance can hold a vehicle hundreds of metres away. Whether to cap track age
//! for custody is an owner / M1b decision to make before the M1 custody threshold is fixed.
//!
//! NEES is sampled only while the vehicle is held, that is with its true position inside the 3σ
//! gate of its associated operator track. That truncates the overconfident tail, so the reported
```
with:
```rust
//! The evaluator (spec §6.8): measures the operator picture against truth after every tick. It
//! lives in the engine, which alone sees truth, and nothing in the simulation reads it back.
//!
//! Custody: a track holds a vehicle when the vehicle's true position is inside the track's own 3σ
//! gate (spec §6.8) and the track passes `CUSTODY_RULE` (an owner decision, see its comment). The
//! other candidate rules' custody fractions are reported beside the selected one.
//!
//! NEES is sampled only while the vehicle is held, that is with its true position inside the 3σ
//! gate of its associated operator track. That truncates the overconfident tail, so the reported
```

In `crates/skein-engine/src/evaluator.rs`, replace:
```rust
use std::collections::BTreeMap;

/// A vehicle is held when a track contains its true position within Mahalanobis distance 3
/// ("inside its 3σ gate") and the vehicle–track assignment pairs them. The distance is scaled by
/// the track's own covariance, with no cap on track age (see the module comment).
pub const CUSTODY_GATE: f64 = 9.0;
/// NEES is sampled this far apart (5 s), long enough for the samples to be treated as
/// independent when the chi-square bounds are computed, and only while the vehicle is held (see
/// the module comment).
```
with:
```rust
use std::collections::BTreeMap;

/// A vehicle is held when a track contains its true position within Mahalanobis distance 3
/// ("inside its 3σ gate"), the track passes the custody rule, and the vehicle–track assignment
/// pairs them.
pub const CUSTODY_GATE: f64 = 9.0;

/// Which operator tracks can hold a vehicle, beyond the 3σ gate.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum CustodyRule {
    /// Spec §6.8 literally: the 3σ gate alone. An old track's gate grows with its covariance, so
    /// it can hold a vehicle hundreds of metres away.
    ThreeSigma,
    /// The 3σ gate, and a contributing measurement at most `max_age_s` old.
    MaxAge { max_age_s: f64 },
    /// The 3σ gate, and a position standard deviation (largest axis) of at most `max_sigma_m`.
    MaxSigma { max_sigma_m: f64 },
}

impl CustodyRule {
    /// Whether `t` may hold a vehicle at `now` under this rule (the 3σ gate is tested separately).
    pub fn admits(&self, t: &Track, now: u64, dt: f64) -> bool {
        match *self {
            Self::ThreeSigma => true,
            Self::MaxAge { max_age_s } => now.saturating_sub(t.meas_tick) as f64 * dt <= max_age_s,
            Self::MaxSigma { max_sigma_m } => {
                let [[a, b], [_, c]] = t.est.pos_cov();
                let half = 0.5 * (a - c);
                let largest = 0.5 * (a + c) + (half * half + b * b).sqrt();
                largest <= max_sigma_m * max_sigma_m
            }
        }
    }
}

/// Owner decision (M1b plan review, 2026-09-25): the custody rule behind every custody figure,
/// breaks, identity changes, NEES sampling and position error. The M1 Valley Watch threshold is
/// set from the baseline measured under this rule.
pub const CUSTODY_RULE: CustodyRule = CustodyRule::MaxAge { max_age_s: 5.0 };

/// Every candidate rule; `Evaluation::custody_by_rule` reports each one's custody fraction.
pub const CUSTODY_RULES: [CustodyRule; 5] = [
    CustodyRule::ThreeSigma,
    CustodyRule::MaxAge { max_age_s: 5.0 },
    CustodyRule::MaxAge { max_age_s: 10.0 },
    CustodyRule::MaxSigma { max_sigma_m: 25.0 },
    CustodyRule::MaxSigma { max_sigma_m: 50.0 },
];
/// NEES is sampled this far apart (5 s), long enough for the samples to be treated as
/// independent when the chi-square bounds are computed, and only while the vehicle is held (see
/// the module comment).
```

In `crates/skein-engine/src/evaluator.rs`, replace:
```rust
pub const AGE_EDGES_S: [f64; 6] = [1.0, 2.0, 5.0, 10.0, 20.0, 30.0];
pub const ERROR_EDGES_M: [f64; 6] = [5.0, 10.0, 20.0, 50.0, 100.0, 200.0];

/// One vehicle's true ground position and velocity.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VehicleTruth {
    pub pos: Vec2,
    pub vel: Vec2,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct VehicleRecord {
    pub first_detection_tick: Option<u64>,
    pub first_held_tick: Option<u64>,
    pub held_ticks: u64,
```
with:
```rust
pub const AGE_EDGES_S: [f64; 6] = [1.0, 2.0, 5.0, 10.0, 20.0, 30.0];
pub const ERROR_EDGES_M: [f64; 6] = [5.0, 10.0, 20.0, 50.0, 100.0, 200.0];

/// One vehicle's true ground position and velocity, and whether it is inside a mission area.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VehicleTruth {
    pub pos: Vec2,
    pub vel: Vec2,
    pub in_area: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct VehicleRecord {
    /// First tick inside a mission area (spec §6.8: time to first detection counts from it).
    pub first_in_area_tick: Option<u64>,
    pub first_detection_tick: Option<u64>,
    pub first_held_tick: Option<u64>,
    pub held_ticks: u64,
```

In `crates/skein-engine/src/evaluator.rs`, replace:
```rust
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Evaluator {
    ticks: u64,
    vehicles: Vec<VehicleRecord>,
    /// The vehicle each identity in the operator picture last held.
    last_vehicle: BTreeMap<TrackId, u32>,
    nees_steady: NeesAccumulator,
```
with:
```rust
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Evaluator {
    ticks: u64,
    rule: CustodyRule,
    vehicles: Vec<VehicleRecord>,
    /// Held ticks per vehicle under each of `CUSTODY_RULES`.
    held_by_rule: Vec<Vec<u64>>,
    /// The vehicle each identity in the operator picture last held.
    last_vehicle: BTreeMap<TrackId, u32>,
    nees_steady: NeesAccumulator,
```

In `crates/skein-engine/src/evaluator.rs`, replace:
```rust
    age: Histogram,
}

impl Evaluator {
    pub fn new(vehicles: usize) -> Self {
        Self {
            vehicles: vec![VehicleRecord::default(); vehicles],
            ..Self::default()
        }
    }

    pub fn vehicles(&self) -> &[VehicleRecord] {
        &self.vehicles
    }
```
with:
```rust
    age: Histogram,
}

impl Default for CustodyRule {
    fn default() -> Self {
        CUSTODY_RULE
    }
}

impl Evaluator {
    pub fn new(vehicles: usize) -> Self {
        Self::with_rule(vehicles, CUSTODY_RULE)
    }

    pub fn with_rule(vehicles: usize, rule: CustodyRule) -> Self {
        Self {
            rule,
            vehicles: vec![VehicleRecord::default(); vehicles],
            held_by_rule: vec![vec![0; vehicles]; CUSTODY_RULES.len()],
            ..Self::default()
        }
    }

    /// The vehicle–track pairs under `rule`: for each vehicle, the index of its holding track.
    fn pairs(
        rule: CustodyRule,
        tick: u64,
        dt: f64,
        truth: &[VehicleTruth],
        picture: &[Track],
    ) -> Vec<Option<usize>> {
        assign(truth.len(), picture.len(), |v, t| {
            let track = &picture[t];
            if !rule.admits(track, tick, dt) {
                return None;
            }
            let d = [
                truth[v].pos.e - track.est.x[0],
                truth[v].pos.n - track.est.x[1],
            ];
            linalg::mahalanobis2(&d, &track.est.pos_cov()).filter(|&d2| d2 <= CUSTODY_GATE)
        })
    }

    pub fn vehicles(&self) -> &[VehicleRecord] {
        &self.vehicles
    }
```

In `crates/skein-engine/src/evaluator.rs`, replace:
```rust
        detected: &[bool],
    ) {
        self.ticks += 1;
        let pairs = assign(truth.len(), picture.len(), |v, t| {
            let d = [
                truth[v].pos.e - picture[t].est.x[0],
                truth[v].pos.n - picture[t].est.x[1],
            ];
            linalg::mahalanobis2(&d, &picture[t].est.pos_cov()).filter(|&d2| d2 <= CUSTODY_GATE)
        });
        for (v, rec) in self.vehicles.iter_mut().enumerate() {
            let now = truth[v];
            let crowded = truth
                .iter()
                .enumerate()
```
with:
```rust
        detected: &[bool],
    ) {
        self.ticks += 1;
        for (k, rule) in CUSTODY_RULES.iter().enumerate() {
            for (v, pick) in Self::pairs(*rule, tick, dt, truth, picture)
                .iter()
                .enumerate()
            {
                if pick.is_some() {
                    self.held_by_rule[k][v] += 1;
                }
            }
        }
        let pairs = Self::pairs(self.rule, tick, dt, truth, picture);
        for (v, rec) in self.vehicles.iter_mut().enumerate() {
            let now = truth[v];
            if now.in_area && rec.first_in_area_tick.is_none() {
                rec.first_in_area_tick = Some(tick);
            }
            let crowded = truth
                .iter()
                .enumerate()
```

In `crates/skein-engine/src/evaluator.rs`, after:
```rust
            .map(|(v, r)| VehicleSummary {
                vehicle: v as u32,
                custody_fraction: r.held_ticks as f64 / ticks,
```
insert:
```rust
                first_in_area_s: r.first_in_area_tick.map(|k| k as f64 * dt),
                time_to_first_detection_s: r
                    .first_in_area_tick
                    .zip(r.first_detection_tick)
                    .map(|(entry, seen)| seen.saturating_sub(entry) as f64 * dt),
```

In `crates/skein-engine/src/evaluator.rs`, replace:
```rust
            })
            .collect();
        let n = vehicles.len().max(1) as f64;
        Evaluation {
            ticks: self.ticks,
            custody_fraction: vehicles.iter().map(|v| v.custody_fraction).sum::<f64>() / n,
            breaks: vehicles.iter().map(|v| v.breaks).sum(),
            id_changes: vehicles.iter().map(|v| v.id_changes).sum(),
            swaps: vehicles.iter().map(|v| v.swaps).sum(),
```
with:
```rust
            })
            .collect();
        let n = vehicles.len().max(1) as f64;
        let entered: Vec<&VehicleSummary> = vehicles
            .iter()
            .filter(|v| v.first_in_area_s.is_some())
            .collect();
        let found: Vec<f64> = entered
            .iter()
            .filter_map(|v| v.time_to_first_detection_s)
            .collect();
        Evaluation {
            ticks: self.ticks,
            custody_rule: self.rule,
            custody_fraction: vehicles.iter().map(|v| v.custody_fraction).sum::<f64>() / n,
            custody_by_rule: CUSTODY_RULES
                .iter()
                .zip(&self.held_by_rule)
                .map(|(rule, held)| RuleCustody {
                    rule: *rule,
                    custody_fraction: held.iter().map(|&h| h as f64 / ticks).sum::<f64>() / n,
                })
                .collect(),
            time_to_first_detection: DetectionSummary {
                entered: entered.len() as u64,
                detected: found.len() as u64,
                mean_s: (!found.is_empty()).then(|| found.iter().sum::<f64>() / found.len() as f64),
                max_s: found.iter().copied().reduce(f64::max),
            },
            breaks: vehicles.iter().map(|v| v.breaks).sum(),
            id_changes: vehicles.iter().map(|v| v.id_changes).sum(),
            swaps: vehicles.iter().map(|v| v.swaps).sum(),
```

In `crates/skein-engine/src/evaluator.rs`, after:
```rust
pub struct VehicleSummary {
    pub vehicle: u32,
    pub custody_fraction: f64,
```
insert:
```rust
    /// When the vehicle first entered a mission area, and how long it then took to detect it.
    pub first_in_area_s: Option<f64>,
    pub time_to_first_detection_s: Option<f64>,
```

In `crates/skein-engine/src/evaluator.rs`, replace:
```rust
    }
}

/// What `skein run` reports about tracking quality.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Evaluation {
    pub ticks: u64,
    /// Mean over vehicles of the fraction of ticks each vehicle was held.
    pub custody_fraction: f64,
    pub breaks: u64,
    pub id_changes: u64,
    pub swaps: u64,
```
with:
```rust
    }
}

/// One custody rule's custody fraction.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RuleCustody {
    pub rule: CustodyRule,
    pub custody_fraction: f64,
}

/// Time to first detection from first entry into a mission area (spec §6.8), over the vehicles
/// that entered one.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DetectionSummary {
    pub entered: u64,
    pub detected: u64,
    pub mean_s: Option<f64>,
    pub max_s: Option<f64>,
}

/// What `skein run` reports about tracking quality.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Evaluation {
    pub ticks: u64,
    /// The custody rule behind `custody_fraction` and every per-vehicle figure.
    pub custody_rule: CustodyRule,
    /// Mean over vehicles of the fraction of ticks each vehicle was held.
    pub custody_fraction: f64,
    /// The custody fraction under every candidate rule.
    pub custody_by_rule: Vec<RuleCustody>,
    pub time_to_first_detection: DetectionSummary,
    pub breaks: u64,
    pub id_changes: u64,
    pub swaps: u64,
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
use serde::{Deserialize, Serialize};
use skein_autonomy::{DroneAutonomy, FleetEntry, PatrolBrain, StationBrain, Track};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::CellGrid;
use skein_model::msg::{GROUND_STATION, Message, NodeId, OperatorInput, ScheduledInput};
use skein_model::rng::{self, AgentKey, Stream};
use skein_model::sensor::Detection;
```
with:
```rust
use serde::{Deserialize, Serialize};
use skein_autonomy::{DroneAutonomy, FleetEntry, PatrolBrain, StationBrain, Track};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::{CellGrid, area_priority};
use skein_model::msg::{GROUND_STATION, Message, NodeId, OperatorInput, ScheduledInput};
use skein_model::rng::{self, AgentKey, Stream};
use skein_model::sensor::Detection;
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
                .map(|(v, &pos)| VehicleTruth {
                    pos,
                    vel: vehicles::velocity(v, roads),
```
insert:
```rust
                    in_area: self.mission.areas.is_empty()
                        || area_priority(&self.mission.areas, pos).is_some(),
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-engine`
Expected: PASS, including `custody_rules_differ_only_in_which_tracks_may_hold` and `time_to_first_detection_counts_from_first_entry_into_a_mission_area`.

- [ ] **Step 5: Regenerate the metrics, lint, check parity**

```bash
bash tools/metrics/summaries.sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
```

Expected: every command passes, with three `parity ok` lines. The summaries now carry `custody_rule`, `custody_by_rule` and `time_to_first_detection`. Under `MaxAge` 5 s, seed 1:

| Scenario | Custody | Maximum held-track error |
|---|---|---|
| valley-watch-m0 | 0.7832 (from 0.7944) | 75.2 m (from 563.1 m) |
| test-ridges | 0.9392 (from 0.9661) | 41.2 m (from 418.6 m) |
| straight-road | 0.9745 (from 0.9895) | 65.8 m (from 98.5 m) |

On valley-watch-m0, 11 of 12 vehicles are detected, with a mean time to first detection of 117.06 s.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-engine/src/evaluator.rs crates/skein-engine/src/sim.rs \
  docs/metrics/straight-road.json docs/metrics/test-ridges.json \
  docs/metrics/valley-watch-m0.json
git commit -m "feat(engine): choose the custody rule and time first detections from mission-area entry"
```

---


### Task 5: Search — the coverage grid, max-merge gossip and cell selection

**Files:**
- Modify: `crates/skein-autonomy/src/lib.rs`
- Create: `crates/skein-autonomy/src/search.rs`
- Create: `crates/skein-autonomy/tests/search.rs`

**Interfaces:**
- Consumes: `CellGrid::{len, cell_at, center, cells_within}`, `MissionPublic::search_cells`, `SearchParams`, `Alternative::Search`, `LocalView`, and `skein_model::sensor::observable(sensor, terrain, at, ground) -> Option<f64>` (the slant range when observable).
- Produces:
  - `skein_autonomy::search::Coverage`, with:
    - `new(grid: &CellGrid) -> Self`;
    - `seen(&self, cell: u32) -> u64`: the tick last observed, 0 for never;
    - `merge(&mut self, tick: u64, cells: &[u32])`;
    - `observe(&mut self, view: &LocalView<'_>, update: u64, out: &mut Vec<u32>)`.
  - `search::best_cells(view, coverage, teammates: &[Vec2], goal: Option<u32>) -> (Vec<Alternative>, Option<Alternative>)`: the three best search cells, best first, and the current goal's own score.
  - `search::cell_of(alt: &Alternative) -> Option<u32>`.

Spec §6.4. Each drone keeps the last tick every grid cell was observed. It stores them as `u32`: ticks fit (20 minutes is 12,000 ticks), and snapshots stay smaller.

**Observing.** Once a second, on its own phase, a drone tests the cells whose centers lie within 600 m. It marks the observable ones as seen now, and gossips exactly those cells. Each update tests one of two checkerboard halves (`(col + row + update) % 2`), so a cell under a hovering drone is tested every 2 s at half the line-of-sight cost.

**Merging.** A merge takes the maximum per cell. Maximum is idempotent, commutative and associative, so duplicated, delayed or reordered gossip is harmless: coverage is a join-semilattice, the same kind of structure as M1a's "lower identity wins" rule.

**Scoring.** A search cell scores `urgency × priority ÷ (1 + d / 1000 m) × penalty`:
- urgency is `s / (s + 300 s)` for staleness `s`, and 1 for a cell never observed;
- the penalty is 0.25 within 600 m of a teammate's announced search goal, and 1 otherwise.

The scan over search cells keeps only the best three, using an insertion bounded at three. Ties keep the lower cell.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-autonomy/tests/search.rs`:
```rust
//! Search (spec §6.4): coverage grid, gossip merge and search-cell choice.

mod common;

use common::{GROUND_M, World, drone_view, world};
use skein_autonomy::search::{Coverage, best_cells, cell_of};
use skein_model::geom::Vec2;
use skein_model::mission::{CellGrid, MissionArea};
use skein_model::terrain::Terrain;
use skein_model::view::{Alternative, MissionPublic};

const HERE: Vec2 = Vec2::new(1550.0, 1550.0);

fn cell(w: &World, p: Vec2) -> u32 {
    w.mission.grid.cell_at(p).unwrap()
}

#[test]
fn gossip_merges_by_maximum_in_any_order() {
    let grid = CellGrid::covering(1000.0, 1000.0, 100.0);
    let mut a = Coverage::new(&grid);
    a.merge(50, &[1, 2]);
    a.merge(30, &[2, 3]);
    let mut b = Coverage::new(&grid);
    b.merge(30, &[2, 3]);
    b.merge(50, &[1, 2]);
    b.merge(50, &[1, 2]);
    assert_eq!(a, b);
    assert_eq!(
        (a.seen(1), a.seen(2), a.seen(3), a.seen(4)),
        (50, 50, 30, 0)
    );
    // Cells outside the grid are ignored.
    a.merge(60, &[10_000]);
    assert_eq!(a.seen(10_000), 0);
}

#[test]
fn a_drone_covers_its_footprint_in_two_interleaved_halves() {
    let w = world();
    let mut c = Coverage::new(&w.mission.grid);
    let (mut first, mut second) = (Vec::new(), Vec::new());
    c.observe(&drone_view(&w, 10, 1, HERE, &[], &[]), 0, &mut first);
    c.observe(&drone_view(&w, 20, 1, HERE, &[], &[]), 1, &mut second);
    let mut all = Vec::new();
    w.mission
        .grid
        .cells_within(HERE, w.search.footprint_m, &mut all);
    // On flat ground every footprint cell is observed, half on each update.
    assert_eq!(first.len() + second.len(), all.len());
    assert!(
        first.len().abs_diff(second.len()) * 10 <= all.len(),
        "{} vs {}",
        first.len(),
        second.len()
    );
    assert!(first.iter().all(|&k| c.seen(k) == 10));
    assert!(second.iter().all(|&k| c.seen(k) == 20));
    assert_eq!(c.seen(cell(&w, Vec2::new(2500.0, 2500.0))), 0);
}

#[test]
fn terrain_hides_cells_behind_a_wall() {
    let mut w = world();
    // A wall 600 m high along e = 1800–1830 m.
    let mut h = vec![GROUND_M; 301 * 301];
    for r in 0..301 {
        for c in 180..=183 {
            h[r * 301 + c] = GROUND_M + 600.0;
        }
    }
    w.terrain = Terrain::from_heights("wall", 301, 301, 10.0, h).unwrap();
    let mut c = Coverage::new(&w.mission.grid);
    let mut seen = Vec::new();
    for update in 0..2 {
        c.observe(
            &drone_view(&w, 10 + update, 1, HERE, &[], &[]),
            update,
            &mut seen,
        );
    }
    assert!(c.seen(cell(&w, Vec2::new(1450.0, 1550.0))) > 0);
    assert_eq!(c.seen(cell(&w, Vec2::new(1950.0, 1550.0))), 0);
}

fn search_cell(alt: &Alternative) -> u32 {
    cell_of(alt).unwrap()
}

#[test]
fn unseen_cells_come_first_then_stale_ones_then_near_ones() {
    let w = world();
    let grid = w.mission.grid;
    let far = cell(&w, Vec2::new(250.0, 250.0));
    let near = cell(&w, Vec2::new(1750.0, 1550.0));
    // At tick 3000 every cell was seen 10 s ago, except a far cell never seen and a near cell
    // last seen 90 s ago.
    let mut c = Coverage::new(&grid);
    let rest: Vec<u32> = (0..grid.len() as u32)
        .filter(|&k| k != far && k != near)
        .collect();
    c.merge(2900, &rest);
    c.merge(2000, &[near]);
    let v = drone_view(&w, 3000, 1, HERE, &[], &[]);
    let (best, _) = best_cells(&v, &c, &[], None);
    assert_eq!(search_cell(&best[0]), far, "never observed: urgency 1");
    assert_eq!(search_cell(&best[1]), near, "then the stalest");
    match best[0] {
        Alternative::Search {
            staleness_s,
            penalty,
            ..
        } => assert_eq!((staleness_s, penalty), (None, 1.0)),
        Alternative::Hold { .. } => unreachable!(),
    }
    // With equal staleness everywhere, the nearest cell wins.
    let mut fresh = Coverage::new(&grid);
    fresh.merge(2900, &(0..grid.len() as u32).collect::<Vec<_>>());
    let (best, _) = best_cells(&v, &fresh, &[], None);
    assert_eq!(search_cell(&best[0]), cell(&w, HERE));
}

#[test]
fn teammates_goals_and_area_priorities_steer_the_choice() {
    let mut w = world();
    let grid = w.mission.grid;
    let c = Coverage::new(&grid);
    let v = drone_view(&w, 100, 1, HERE, &[], &[]);
    let (alone, _) = best_cells(&v, &c, &[], None);
    let first = search_cell(&alone[0]);
    // A teammate announces that cell: the choice moves out of its penalty radius.
    let (shared, current) = best_cells(&v, &c, &[grid.center(first)], Some(first));
    let second = search_cell(&shared[0]);
    assert!((grid.center(second) - grid.center(first)).norm() > w.search.teammate_radius_m);
    match current.unwrap() {
        Alternative::Search { penalty, .. } => assert_eq!(penalty, w.search.teammate_factor),
        Alternative::Hold { .. } => unreachable!(),
    }
    // A priority-3 area 1 km away outweighs the plain cells next to the drone.
    let hot = MissionArea {
        name: "hot".into(),
        priority: 3.0,
        polygon: vec![
            Vec2::new(2500.0, 2500.0),
            Vec2::new(2700.0, 2500.0),
            Vec2::new(2700.0, 2700.0),
            Vec2::new(2500.0, 2700.0),
        ],
    };
    let plain = MissionArea {
        name: "plain".into(),
        priority: 1.0,
        polygon: vec![
            Vec2::new(0.0, 0.0),
            Vec2::new(3000.0, 0.0),
            Vec2::new(3000.0, 3000.0),
            Vec2::new(0.0, 3000.0),
        ],
    };
    w.mission = MissionPublic::new(
        w.mission.ground_station,
        w.mission.initial_patrol,
        vec![plain, hot],
        grid,
    );
    let v = drone_view(&w, 100, 1, HERE, &[], &[]);
    let (best, _) = best_cells(&v, &c, &[], None);
    let chosen = grid.center(search_cell(&best[0]));
    assert!(chosen.e > 2500.0 && chosen.n > 2500.0, "{chosen:?}");
}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-autonomy --test search`
Expected: FAIL to compile with "unresolved import `skein_autonomy::search`".

- [ ] **Step 3: Implement the coverage grid and cell scoring**

In `crates/skein-autonomy/src/lib.rs`, after:
```rust
//! decision uses arrives through a `LocalView` or a `StationView`.

pub mod patrol;
```
insert:
```rust
pub mod search;
```

Create `crates/skein-autonomy/src/search.rs`:
```rust
//! Search (spec §6.4). Each drone keeps a coverage grid of the last tick every cell was observed,
//! by itself or by a teammate whose gossip it received. Merging takes the maximum, so it is
//! idempotent and order-independent. A searching drone flies to the cell with the best
//! `staleness × area priority ÷ travel cost`, penalized near teammates' announced search goals.
//! Staleness saturates, `s / (s + staleness_half_s)`, so a search score lies on the same 0–1
//! scale as a custody bid and the decision record can rank them together.

use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::CellGrid;
use skein_model::sensor::observable;
use skein_model::view::{Alternative, LocalView};

/// The last tick each grid cell was observed; 0 means never (tick 0 is never simulated).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Coverage {
    seen: Vec<u32>,
}

fn tick32(tick: u64) -> u32 {
    u32::try_from(tick).unwrap_or(u32::MAX)
}

impl Coverage {
    pub fn new(grid: &CellGrid) -> Self {
        Self {
            seen: vec![0; grid.len()],
        }
    }

    /// The tick `cell` was last observed, 0 if never.
    pub fn seen(&self, cell: u32) -> u64 {
        self.seen.get(cell as usize).map_or(0, |&t| u64::from(t))
    }

    /// Merge a teammate's gossip: the cells it observed at `tick`.
    pub fn merge(&mut self, tick: u64, cells: &[u32]) {
        let t = tick32(tick);
        for &c in cells {
            if let Some(s) = self.seen.get_mut(c as usize)
                && *s < t
            {
                *s = t;
            }
        }
    }

    /// This drone's own coverage update: test one interleaved subset of the footprint cells
    /// (`update` picks which) for observability from the drone's position, mark those observed
    /// now and write them into `out` for gossip.
    pub fn observe(&mut self, view: &LocalView<'_>, update: u64, out: &mut Vec<u32>) {
        let grid = &view.mission.grid;
        let p = view.search;
        let here = view.nav.pos;
        let stride = u64::from(p.footprint_stride);
        let mut near = Vec::new();
        grid.cells_within(here.horiz(), p.footprint_m, &mut near);
        out.clear();
        let t = tick32(view.tick);
        for cell in near {
            let (c, r) = (cell % grid.cols, cell / grid.cols);
            if !(u64::from(c) + u64::from(r) + update).is_multiple_of(stride) {
                continue;
            }
            let center = grid.center(cell);
            if observable(view.sensor, view.map.terrain, here, center).is_some() {
                self.seen[cell as usize] = t;
                out.push(cell);
            }
        }
    }
}

/// Up to three best search cells from `here` at `tick`, best first, as decision-record
/// alternatives. `teammates` are teammates' announced search goals. The current `goal`, if
/// any, is also scored and returned separately so the caller can compare against it.
pub fn best_cells(
    view: &LocalView<'_>,
    coverage: &Coverage,
    teammates: &[Vec2],
    goal: Option<u32>,
) -> (Vec<Alternative>, Option<Alternative>) {
    let grid = &view.mission.grid;
    let p = view.search;
    let here = view.nav.pos.horiz();
    let mut near = vec![false; grid.len()];
    let mut cells = Vec::new();
    for &t in teammates {
        grid.cells_within(t, p.teammate_radius_m, &mut cells);
        for &c in &cells {
            near[c as usize] = true;
        }
    }
    let mut best: Vec<Alternative> = Vec::with_capacity(4);
    let mut current = None;
    for sc in &view.mission.search_cells {
        let seen = coverage.seen(sc.cell);
        // A cell nobody has observed is as stale as a cell can be.
        let staleness_s = (seen > 0).then(|| view.tick.saturating_sub(seen) as f64 * view.dt);
        let travel_cost = 1.0 + (grid.center(sc.cell) - here).norm() / p.travel_scale_m;
        let penalty = if near[sc.cell as usize] {
            p.teammate_factor
        } else {
            1.0
        };
        let urgency = staleness_s.map_or(1.0, |s| s / (s + p.staleness_half_s));
        let score = urgency * sc.priority / travel_cost * penalty;
        let alt = Alternative::Search {
            cell: sc.cell,
            priority: sc.priority,
            staleness_s,
            travel_cost,
            penalty,
            score,
        };
        if Some(sc.cell) == goal {
            current = Some(alt);
        }
        // Keep the three best; ties keep the earlier (lower) cell.
        let at = best.partition_point(|b| b.score() >= score);
        if at < 3 {
            best.insert(at, alt);
            best.truncate(3);
        }
    }
    (best, current)
}

/// The cell index of a search alternative.
pub fn cell_of(alt: &Alternative) -> Option<u32> {
    match alt {
        Alternative::Search { cell, .. } => Some(*cell),
        Alternative::Hold { .. } => None,
    }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy --test search`
Expected: PASS (5 tests):
- `gossip_merges_by_maximum_in_any_order`
- `a_drone_covers_its_footprint_in_two_interleaved_halves`
- `terrain_hides_cells_behind_a_wall`
- `unseen_cells_come_first_then_stale_ones_then_near_ones`
- `teammates_goals_and_area_priorities_steer_the_choice`

- [ ] **Step 5: Lint and commit**

Nothing in the tick loop calls search yet, so the simulation and its digests are unchanged.

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
git add crates/skein-autonomy/src/lib.rs crates/skein-autonomy/src/search.rs \
  crates/skein-autonomy/tests/search.rs
git commit -m "feat(autonomy): search the mission areas with a shared coverage grid"
```

---


### Task 6: The road forecast, predicted visibility and observation points

**Files:**
- Modify: `crates/skein-model/src/roads.rs`
- Create: `crates/skein-autonomy/src/forecast.rs`
- Modify: `crates/skein-autonomy/src/lib.rs`
- Create: `crates/skein-autonomy/src/observe.rs`

**Interfaces:**
- Consumes: `RoadGraph::{edge, edges, incident}`, `RoadEdge::{length, point_at}`, `observable`, `SensorParams::{pd, pd_max, min_depression_deg}`, `DroneParams::{operating_agl, observation_agl}` (Task 1), `CustodyParams` (Task 3), `Terrain::{height_at, clamp}`, `LocalView`.
- Produces:
  - `RoadEdge::nearest(&self, p) -> (f64, f64)`: the arc length `s` of the nearest point, and its distance from `p`.
  - `roads::RoadPoint { edge: u32, s: f64, dist: f64 }`.
  - `RoadGraph::nearest(&self, p) -> Option<RoadPoint>`, with ties going to the lower edge.
  - `RoadGraph::leaving(&self, edge, node) -> Vec2`: the unit direction in which `edge` leaves `node`.
  - `forecast::{SNAP_M = 100, STOPPED_MPS = 0.5}` and `forecast::forecast(roads, pos, vel, times: impl Iterator<Item = f64>, out: &mut Vec<Vec2>)`.
  - `observe::ObsPoint { at: Vec2, agl: f64 }` with `sensor(&self, terrain) -> Vec3`.
  - `observe::visibility(sensor, terrain, at: Vec3, path: &[Vec2], floor: f64) -> Option<f64>`.
  - `observe::los_loss_s(sensor, terrain, at, path, sample_s) -> Option<f64>`.
  - `observe::travel(c: &CustodyParams, dist) -> f64`: `1 / (1 + dist / 500 m)`.
  - `observe::Planner { drone, sensor, custody, terrain }`, with:
    - `Planner::new(drone, sensor, custody, terrain)`, which stores the sensor with the planning margin added;
    - `Planner::of(view)`;
    - `Planner::stay(&self, here: Vec3) -> ObsPoint`, the "stay where you are" candidate;
    - `Planner::ring_points(&self, center: Vec2) -> Vec<ObsPoint>`, the ring candidates around a point;
    - `Planner::best_point(&self, here: Vec3, path: &[Vec2], floor: f64) -> Option<(ObsPoint, f64, f64)>`, returning the point, its visibility and its travel factor.

    `stay` and `ring_points` are the planner's whole candidate set. `best_point` scores them, and Task 10's tall-ridge diagnostic asks whether any of them could have seen a lost vehicle.

Spec §6.5 positioning and §6.6. Everything here uses only the public map and the drone's own track estimate. It is also kept apart from flight: the planner decides *where to watch from* and knows nothing about *how the drone flies there*. That separation is what M4's fixed-wing classes need.

**The forecast.** It snaps a track to the nearest road when it is within 100 m of one; otherwise the track moves at constant velocity. It then walks the road graph at the track's estimated speed:
- at each junction it takes the branch whose leaving direction best continues the arriving one ("straight-most");
- it stops at dead ends, and after 64 junctions;
- a track slower than 0.5 m/s stays where it is.

The Kalman filter itself stays unconstrained; the forecast is used only for planning.

**Visibility.** The range-weighted fraction of the forecast path, `Σ pd(rₖ) / pd_max ÷ n`, over the samples `k` that are observable from the candidate point. The samples are 11 points, 2 s apart, over 20 s. The loop stops as soon as the remaining samples cannot lift the result above `floor`. That is what makes planning cheap: most candidates are rejected after a few rays.

**The planner.** Its candidates are:
- the drone's own position, at its current height clamped to the operating band;
- points on rings 350 m and 700 m around the forecast position at mid-horizon, at 8 bearings and at each of the three observation altitudes, clamped by `operating_agl` and to the tile.

Each candidate scores `visibility × travel`. Candidates are tried in order of falling travel factor, and the search stops when travel alone cannot beat the best score so far. Planning raises the sensor's minimum depression by `planning_margin_deg` (3°), so a chosen point keeps a margin inside the field of regard. Without it, custodians sat exactly on the 10° limit and lost the vehicle to a few metres of error.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-model/src/roads.rs`, after:
```rust
        assert!(RoadGraph::empty().is_empty());
    }
```
insert:
```rust
    #[test]
    fn nearest_projects_onto_the_closest_edge() {
        let g = l_shape();
        let p = g.nearest(Vec2::new(60.0, 7.0)).unwrap();
        assert_eq!(p.edge, 0);
        assert!((p.s - 60.0).abs() < 1e-9 && (p.dist - 7.0).abs() < 1e-9);
        let q = g.nearest(Vec2::new(130.0, 40.0)).unwrap();
        assert_eq!(q.edge, 1);
        assert!((q.s - 40.0).abs() < 1e-9 && (q.dist - 30.0).abs() < 1e-9);
        // Beyond the end of an edge the end point is nearest.
        let r = g.nearest(Vec2::new(-30.0, -40.0)).unwrap();
        assert_eq!((r.edge, r.s), (0, 0.0));
        assert!((r.dist - 50.0).abs() < 1e-9);
        assert!(RoadGraph::empty().nearest(Vec2::ZERO).is_none());
    }

    #[test]
    fn leaving_points_away_from_the_node() {
        let g = l_shape();
        assert!(close(g.leaving(0, 0), Vec2::new(1.0, 0.0)));
        assert!(close(g.leaving(0, 1), Vec2::new(-1.0, 0.0)));
        assert!(close(g.leaving(1, 1), Vec2::new(0.0, 1.0)));
        assert!(close(g.leaving(1, 2), Vec2::new(0.0, -1.0)));
    }
```

Create `crates/skein-autonomy/src/forecast.rs`:
```rust
//! The road-following forecast.

use skein_model::geom::Vec2;
use skein_model::roads::RoadGraph;

#[cfg(test)]
mod tests {
    use super::*;
    use skein_model::roads::RoadClass;

    /// A T junction at (1000, 0): the road runs east from (0, 0) and continues to (2000, 0) and
    /// also turns north at the junction toward (1000, 800).
    fn tee() -> RoadGraph {
        let (w, j, e, n) = (
            Vec2::new(0.0, 0.0),
            Vec2::new(1000.0, 0.0),
            Vec2::new(2000.0, 0.0),
            Vec2::new(1000.0, 800.0),
        );
        RoadGraph::from_parts(
            vec![w, j, e, n],
            vec![
                (0, 1, RoadClass::Local, vec![w, j]),
                (1, 3, RoadClass::Local, vec![j, n]),
                (2, 1, RoadClass::Local, vec![e, j]),
            ],
        )
        .unwrap()
    }

    fn times() -> impl Iterator<Item = f64> {
        (0..=10).map(|k| f64::from(k) * 2.0)
    }

    fn close(a: Vec2, b: Vec2) -> bool {
        (a - b).norm() < 1e-6
    }

    #[test]
    fn a_track_on_the_road_follows_it_straight_through_the_junction() {
        let mut out = Vec::new();
        // 30 m north of the road, heading east at 15 m/s: snapped onto the road.
        forecast(
            &tee(),
            Vec2::new(800.0, 30.0),
            Vec2::new(15.0, 0.0),
            times(),
            &mut out,
        );
        assert_eq!(out.len(), 11);
        assert!(close(out[0], Vec2::new(800.0, 0.0)));
        assert!(close(out[10], Vec2::new(1100.0, 0.0)), "{:?}", out[10]);
    }

    #[test]
    fn a_track_heading_west_follows_the_road_backwards() {
        let mut out = Vec::new();
        forecast(
            &tee(),
            Vec2::new(1500.0, 0.0),
            Vec2::new(-10.0, 0.0),
            times(),
            &mut out,
        );
        assert!(close(out[10], Vec2::new(1300.0, 0.0)));
    }

    #[test]
    fn the_straightest_branch_wins_at_a_junction() {
        let mut out = Vec::new();
        // Coming down from the north: straight-most at the junction is neither branch exactly;
        // both turn 90°, so the tie goes to the lower edge (0, west).
        forecast(
            &tee(),
            Vec2::new(1000.0, 100.0),
            Vec2::new(0.0, -10.0),
            times(),
            &mut out,
        );
        assert!(close(out[10], Vec2::new(900.0, 0.0)), "{:?}", out[10]);
    }

    #[test]
    fn dead_ends_stop_the_forecast_and_slow_tracks_stay_put() {
        let mut out = Vec::new();
        forecast(
            &tee(),
            Vec2::new(1900.0, 0.0),
            Vec2::new(20.0, 0.0),
            times(),
            &mut out,
        );
        assert!(close(out[10], Vec2::new(2000.0, 0.0)));
        forecast(
            &tee(),
            Vec2::new(500.0, 0.0),
            Vec2::new(0.1, 0.2),
            times(),
            &mut out,
        );
        assert!(out.iter().all(|p| close(*p, Vec2::new(500.0, 0.0))));
    }

    #[test]
    fn far_from_every_road_the_forecast_is_constant_velocity() {
        let mut out = Vec::new();
        forecast(
            &tee(),
            Vec2::new(500.0, 400.0),
            Vec2::new(5.0, 0.0),
            times(),
            &mut out,
        );
        assert!(close(out[10], Vec2::new(600.0, 400.0)));
    }
}
```

In `crates/skein-autonomy/src/lib.rs`, after:
```rust
//! This crate depends only on `skein-model`, so it cannot name world truth. Everything a
//! decision uses arrives through a `LocalView` or a `StationView`.
```
insert:
```rust
pub mod forecast;
pub mod observe;
```

Create `crates/skein-autonomy/src/observe.rs`:
```rust
//! Observation points and predicted visibility.

#[cfg(test)]
mod tests {
    use super::*;

    /// Flat ground at 500 m with a wall 300 m high along e = 1500 m, north to south.
    fn walled() -> Terrain {
        let (n, cell) = (301u32, 10.0);
        let mut h = vec![500.0; (n * n) as usize];
        for r in 0..n {
            for c in 148..=152 {
                h[(r * n + c) as usize] = 800.0;
            }
        }
        Terrain::from_heights("wall", n, n, cell, h).unwrap()
    }

    fn line(from: Vec2, step: Vec2, n: usize) -> Vec<Vec2> {
        (0..n).map(|k| from + step * k as f64).collect()
    }

    fn planner<'a>(d: &'a DroneParams, c: &'a CustodyParams, t: &'a Terrain) -> Planner<'a> {
        Planner::new(d, &SensorParams::default(), c, t)
    }

    #[test]
    fn visibility_weights_range_and_stops_early() {
        let t = walled();
        let s = SensorParams::default();
        let above = Vec2::new(1000.0, 1500.0).with_up(750.0);
        // Straight below: range 248 m, Pd ratio 1 − (248/1500)² ≈ 0.973.
        let v = visibility(&s, &t, above, &[Vec2::new(1000.0, 1500.0)], 0.0).unwrap();
        assert!(
            (v - (1.0 - (248.0f64 / 1500.0) * (248.0 / 1500.0))).abs() < 1e-9,
            "{v}"
        );
        // Half the path lies behind the wall.
        let path = line(Vec2::new(1300.0, 1500.0), Vec2::new(100.0, 0.0), 6);
        let v = visibility(&s, &t, above, &path, 0.0).unwrap();
        assert!(v > 0.3 && v < 0.5, "{v}");
        assert_eq!(visibility(&s, &t, above, &path, 0.5), None);
    }

    #[test]
    fn line_of_sight_loss_is_timed_along_the_path() {
        let t = walled();
        let s = SensorParams::default();
        let west = Vec2::new(1200.0, 1500.0).with_up(750.0);
        let path = line(Vec2::new(1300.0, 1500.0), Vec2::new(50.0, 0.0), 11);
        // Points at e = 1300, 1350, 1400, 1450 are visible; 1500 is in the wall.
        assert_eq!(los_loss_s(&s, &t, west, &path, 2.0), Some(8.0));
        let open = line(Vec2::new(1000.0, 1500.0), Vec2::new(0.0, 20.0), 11);
        assert_eq!(los_loss_s(&s, &t, west, &open, 2.0), None);
    }

    #[test]
    fn the_best_point_for_a_path_beyond_the_wall_is_not_behind_it() {
        let t = walled();
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        // A vehicle east of the wall heading east; the drone is west of the wall.
        let path = line(Vec2::new(1700.0, 1500.0), Vec2::new(30.0, 0.0), 11);
        let here = Vec2::new(1400.0, 1500.0).with_up(750.0);
        let (point, v, tr) = planner(&d, &c, &t).best_point(here, &path, 0.0).unwrap();
        // On or beyond the wall, never behind it where the drone is.
        assert!(point.at.e >= 1480.0, "{point:?}");
        assert!(v > 0.5 && tr < 1.0);
        assert!(d.observation_agl.contains(&point.agl));
    }

    #[test]
    fn a_drone_already_watching_well_stays() {
        let t = walled();
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        let path = line(Vec2::new(900.0, 1400.0), Vec2::new(0.0, 20.0), 11);
        let here = Vec2::new(900.0, 1500.0);
        let (point, v, tr) = planner(&d, &c, &t)
            .best_point(here.with_up(700.0), &path, 0.0)
            .unwrap();
        assert_eq!((point.at, point.agl, tr), (here, 200.0, 1.0));
        assert!(v > 0.9);
    }

    #[test]
    fn planning_keeps_a_margin_inside_the_field_of_regard() {
        let t = walled();
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        let p = planner(&d, &c, &t);
        // 250 m above the observed point: the sensor reaches 10° below horizontal out to 1,418 m;
        // the plan (10° + 3° margin) only to 1,083 m. At 1,200 m the sensor sees what the plan
        // refuses to count on; at 900 m both agree.
        let sensor = Vec2::new(100.0, 1500.0).with_up(752.0);
        let far = [Vec2::new(1300.0, 1500.0)];
        assert!(observable(&SensorParams::default(), &t, sensor, far[0]).is_some());
        assert_eq!(visibility(&p.sensor, &t, sensor, &far, 0.0), None);
        let near = [Vec2::new(1000.0, 1500.0)];
        assert!(visibility(&p.sensor, &t, sensor, &near, 0.0).is_some());
    }

    #[test]
    fn observation_altitudes_respect_the_operating_floor() {
        let d = DroneParams {
            min_operating_agl: 200.0,
            observation_agl: [150.0, 250.0, 350.0],
            ..DroneParams::default()
        };
        // Validation rejects such a set; the clamp still keeps any candidate above the floor.
        assert!(d.validate().is_err());
        assert_eq!(d.operating_agl(150.0), 200.0);
        assert_eq!(d.operating_agl(1000.0), 400.0);
    }
}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-model roads && cargo test -p skein-autonomy --lib`
Expected: FAIL to compile. The errors are: no method named `nearest` (and `leaving`) found for `RoadGraph`; cannot find function `forecast` in this scope; cannot find function `visibility` in this scope.

- [ ] **Step 3: Implement the forecast and the planner**

In `crates/skein-model/src/roads.rs`, after:
```rust
        let d = p1 - p0;
        (p0 + d * ((s - self.cum[i - 1]) / seg), d * (1.0 / seg))
    }
```
insert:
```rust

    /// The point of the polyline nearest `p`: its distance from end `a` and its distance from `p`.
    pub fn nearest(&self, p: Vec2) -> (f64, f64) {
        let mut best = (0.0, f64::INFINITY);
        for (i, w) in self.points.windows(2).enumerate() {
            let d = w[1] - w[0];
            let len2 = d.dot(d);
            let t = ((p - w[0]).dot(d) / len2).clamp(0.0, 1.0);
            let dist = (w[0] + d * t - p).norm();
            if dist < best.1 {
                best = (self.cum[i] + t * (self.cum[i + 1] - self.cum[i]), dist);
            }
        }
        best
    }
}

/// A point on the road network: an edge and a distance from its `a` end.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RoadPoint {
    pub edge: u32,
    pub s: f64,
    /// Distance from the query point, m.
    pub dist: f64,
```

In `crates/skein-model/src/roads.rs`, after:
```rust
    pub fn total_length(&self) -> f64 {
        self.edges.iter().map(RoadEdge::length).sum()
    }
```
insert:
```rust

    /// The road point nearest `p`, ties to the lower edge; `None` for an empty graph.
    pub fn nearest(&self, p: Vec2) -> Option<RoadPoint> {
        let mut best: Option<RoadPoint> = None;
        for (i, e) in self.edges.iter().enumerate() {
            let (s, dist) = e.nearest(p);
            if best.is_none_or(|b| dist < b.dist) {
                best = Some(RoadPoint {
                    edge: i as u32,
                    s,
                    dist,
                });
            }
        }
        best
    }

    /// The unit direction in which edge `edge` leaves `node`, one of its ends.
    pub fn leaving(&self, edge: u32, node: u32) -> Vec2 {
        let e = self.edge(edge);
        if e.a == node {
            e.point_at(0.0).1
        } else {
            -e.point_at(e.length()).1
        }
    }
```

In `crates/skein-autonomy/src/forecast.rs`, replace:
```rust
//! The road-following forecast.

use skein_model::geom::Vec2;
use skein_model::roads::RoadGraph;

#[cfg(test)]
mod tests {
    use super::*;
```
with:
```rust
//! The road-following forecast behind predicted visibility (spec §6.6): snap a track to its
//! nearest road and propagate it along the public road graph at its estimated speed, continuing
//! straight-most through junctions. The Kalman filter itself stays unconstrained; this forecast
//! is used only for planning.

use skein_model::geom::Vec2;
use skein_model::roads::RoadGraph;

/// A track farther than this from every road is forecast at constant velocity, m.
pub const SNAP_M: f64 = 100.0;
/// A track slower than this is forecast to stay where it is, m/s.
pub const STOPPED_MPS: f64 = 0.5;
/// Junctions crossed at most per forecast; the walk stops there.
const MAX_HOPS: u32 = 64;

/// The forecast positions of a track at `pos` moving at `vel`, at each of `times` (seconds ahead,
/// ascending), written into `out`.
pub fn forecast(
    roads: &RoadGraph,
    pos: Vec2,
    vel: Vec2,
    times: impl Iterator<Item = f64>,
    out: &mut Vec<Vec2>,
) {
    out.clear();
    let speed = vel.norm();
    if speed < STOPPED_MPS {
        out.extend(times.map(|_| pos));
        return;
    }
    let Some(snap) = roads.nearest(pos).filter(|p| p.dist <= SNAP_M) else {
        out.extend(times.map(|t| pos + vel * t));
        return;
    };
    let mut edge = snap.edge;
    let mut s = snap.s;
    let mut forward = vel.dot(roads.edge(edge).point_at(s).1) >= 0.0;
    let mut travelled = 0.0;
    let mut stopped = false;
    let mut hops = 0;
    for t in times {
        let mut remaining = speed * t - travelled;
        while !stopped && remaining > 0.0 {
            let e = roads.edge(edge);
            let to_end = if forward { e.length() - s } else { s };
            if remaining <= to_end {
                s += if forward { remaining } else { -remaining };
                travelled += remaining;
                break;
            }
            remaining -= to_end;
            travelled += to_end;
            s = if forward { e.length() } else { 0.0 };
            let node = if forward { e.b } else { e.a };
            let arriving = if forward {
                e.point_at(e.length()).1
            } else {
                -e.point_at(0.0).1
            };
            let next = roads
                .incident(node)
                .iter()
                .copied()
                .filter(|&f| f != edge)
                .map(|f| (f, arriving.dot(roads.leaving(f, node))))
                .fold(None, |best: Option<(u32, f64)>, c| match best {
                    Some(b) if b.1 >= c.1 => Some(b),
                    _ => Some(c),
                });
            hops += 1;
            match next {
                Some((f, _)) if hops <= MAX_HOPS => {
                    edge = f;
                    forward = roads.edge(f).a == node;
                    s = if forward { 0.0 } else { roads.edge(f).length() };
                }
                // A dead end, or too many junctions: the forecast stops here.
                _ => stopped = true,
            }
        }
        out.push(roads.edge(edge).point_at(s).0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
```

Replace the contents of `crates/skein-autonomy/src/observe.rs` with:
```rust
//! Observation points and predicted visibility (spec §6.5 positioning, §6.6). Everything here uses
//! only the public map and the drone's own track estimate: the same sensor geometry the engine
//! senses with (`skein_model::sensor::observable`), applied to forecast positions. Planning
//! raises the sensor's minimum depression angle by `custody.planning_margin_deg`, so a point
//! chosen at the edge of the field of regard does not lose the vehicle to a few metres of error.

use core::f64::consts::TAU;
use serde::{Deserialize, Serialize};
use skein_model::geom::{Vec2, Vec3};
use skein_model::params::{CustodyParams, DroneParams, SensorParams};
use skein_model::sensor::observable;
use skein_model::terrain::Terrain;
use skein_model::view::LocalView;

/// A place to watch from: a ground point and a height above it.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct ObsPoint {
    pub at: Vec2,
    pub agl: f64,
}

impl ObsPoint {
    pub fn sensor(&self, terrain: &Terrain) -> Vec3 {
        self.at.with_up(terrain.height_at(self.at) + self.agl)
    }
}

/// Predicted visibility (spec §6.6): the range-weighted fraction of `path` a sensor at `at` would
/// observe, `Σ pd(rₖ) / pd_max` over the observable points divided by the number of points. Stops
/// early and returns `None` as soon as the result can no longer exceed `floor`.
pub fn visibility(
    sensor: &SensorParams,
    terrain: &Terrain,
    at: Vec3,
    path: &[Vec2],
    floor: f64,
) -> Option<f64> {
    let n = path.len() as f64;
    let mut sum = 0.0;
    for (k, &p) in path.iter().enumerate() {
        // Even if every remaining point were seen at zero range, could we still beat `floor`?
        if (sum + (path.len() - k) as f64) / n <= floor {
            return None;
        }
        if let Some(r) = observable(sensor, terrain, at, p) {
            sum += sensor.pd(r) / sensor.pd_max;
        }
    }
    let v = sum / n;
    (v > floor).then_some(v)
}

/// Seconds until the first point of `path` (sampled every `sample_s`) that a sensor at `at` could
/// not observe, or `None` if it observes all of them.
pub fn los_loss_s(
    sensor: &SensorParams,
    terrain: &Terrain,
    at: Vec3,
    path: &[Vec2],
    sample_s: f64,
) -> Option<f64> {
    path.iter()
        .position(|&p| observable(sensor, terrain, at, p).is_none())
        .map(|k| k as f64 * sample_s)
}

/// The travel factor of a point `dist` away: `1 / (1 + dist / travel_scale_m)`.
pub fn travel(c: &CustodyParams, dist: f64) -> f64 {
    1.0 / (1.0 + dist / c.travel_scale_m)
}

/// The public map and own parameters that observation planning uses.
#[derive(Clone, Debug)]
pub struct Planner<'a> {
    pub drone: &'a DroneParams,
    /// The sensor as planning assumes it: the depression limit raised by the planning margin.
    pub sensor: SensorParams,
    pub custody: &'a CustodyParams,
    pub terrain: &'a Terrain,
}

impl<'a> Planner<'a> {
    pub fn new(
        drone: &'a DroneParams,
        sensor: &SensorParams,
        custody: &'a CustodyParams,
        terrain: &'a Terrain,
    ) -> Self {
        let mut sensor = sensor.clone();
        sensor.min_depression_deg += custody.planning_margin_deg;
        Self {
            drone,
            sensor,
            custody,
            terrain,
        }
    }

    pub fn of(view: &'a LocalView<'_>) -> Self {
        Self::new(view.params, view.sensor, view.custody, view.map.terrain)
    }

    /// The "stay" candidate: where a drone at `here` already is, at its height held inside the
    /// operating band.
    pub fn stay(&self, here: Vec3) -> ObsPoint {
        let agl = here.u - self.terrain.height_at(here.horiz());
        ObsPoint {
            at: here.horiz(),
            agl: self.drone.operating_agl(agl),
        }
    }

    /// The ring candidates around `center`: every ring radius and bearing (held inside the tile)
    /// at every observation altitude (held inside the operating band), radius by radius.
    pub fn ring_points(&self, center: Vec2) -> Vec<ObsPoint> {
        let c = self.custody;
        let mut out = Vec::with_capacity(
            c.ring_radii_m.len() * c.ring_bearings as usize * self.drone.observation_agl.len(),
        );
        for &radius in &c.ring_radii_m {
            for b in 0..c.ring_bearings {
                let heading = TAU * f64::from(b) / f64::from(c.ring_bearings);
                let at = self
                    .terrain
                    .clamp(center + Vec2::from_heading(heading) * radius);
                for agl in self.drone.observation_agl {
                    out.push(ObsPoint {
                        at,
                        agl: self.drone.operating_agl(agl),
                    });
                }
            }
        }
        out
    }

    /// The best observation point for watching `path`, for a drone at `here`, with its breakdown
    /// `(point, visibility, travel)`. Candidates: staying where the drone is, and the ring points
    /// around the forecast position at mid-horizon. A candidate scores `visibility × travel`;
    /// candidates are tried in order of falling travel factor, so the search stops once travel
    /// alone cannot beat the best. `None` when nothing scores above `floor`.
    pub fn best_point(
        &self,
        here: Vec3,
        path: &[Vec2],
        floor: f64,
    ) -> Option<(ObsPoint, f64, f64)> {
        let rings = self.ring_points(path[path.len() / 2]);
        let mut candidates: Vec<(f64, ObsPoint)> = Vec::with_capacity(1 + rings.len());
        candidates.push((1.0, self.stay(here)));
        for point in rings {
            candidates.push((
                travel(self.custody, (point.at - here.horiz()).norm()),
                point,
            ));
        }
        // Stable sort: equal travel keeps generation order.
        candidates.sort_by(|a, b| b.0.total_cmp(&a.0));
        let mut best: Option<(ObsPoint, f64, f64)> = None;
        let mut best_score = floor;
        for (t, point) in candidates {
            if t <= best_score {
                break;
            }
            let at = point.sensor(self.terrain);
            if let Some(v) = visibility(&self.sensor, self.terrain, at, path, best_score / t) {
                best_score = v * t;
                best = Some((point, v, t));
            }
        }
        best
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Flat ground at 500 m with a wall 300 m high along e = 1500 m, north to south.
    fn walled() -> Terrain {
        let (n, cell) = (301u32, 10.0);
        let mut h = vec![500.0; (n * n) as usize];
        for r in 0..n {
            for c in 148..=152 {
                h[(r * n + c) as usize] = 800.0;
            }
        }
        Terrain::from_heights("wall", n, n, cell, h).unwrap()
    }

    fn line(from: Vec2, step: Vec2, n: usize) -> Vec<Vec2> {
        (0..n).map(|k| from + step * k as f64).collect()
    }

    fn planner<'a>(d: &'a DroneParams, c: &'a CustodyParams, t: &'a Terrain) -> Planner<'a> {
        Planner::new(d, &SensorParams::default(), c, t)
    }

    #[test]
    fn visibility_weights_range_and_stops_early() {
        let t = walled();
        let s = SensorParams::default();
        let above = Vec2::new(1000.0, 1500.0).with_up(750.0);
        // Straight below: range 248 m, Pd ratio 1 − (248/1500)² ≈ 0.973.
        let v = visibility(&s, &t, above, &[Vec2::new(1000.0, 1500.0)], 0.0).unwrap();
        assert!(
            (v - (1.0 - (248.0f64 / 1500.0) * (248.0 / 1500.0))).abs() < 1e-9,
            "{v}"
        );
        // Half the path lies behind the wall.
        let path = line(Vec2::new(1300.0, 1500.0), Vec2::new(100.0, 0.0), 6);
        let v = visibility(&s, &t, above, &path, 0.0).unwrap();
        assert!(v > 0.3 && v < 0.5, "{v}");
        assert_eq!(visibility(&s, &t, above, &path, 0.5), None);
    }

    #[test]
    fn line_of_sight_loss_is_timed_along_the_path() {
        let t = walled();
        let s = SensorParams::default();
        let west = Vec2::new(1200.0, 1500.0).with_up(750.0);
        let path = line(Vec2::new(1300.0, 1500.0), Vec2::new(50.0, 0.0), 11);
        // Points at e = 1300, 1350, 1400, 1450 are visible; 1500 is in the wall.
        assert_eq!(los_loss_s(&s, &t, west, &path, 2.0), Some(8.0));
        let open = line(Vec2::new(1000.0, 1500.0), Vec2::new(0.0, 20.0), 11);
        assert_eq!(los_loss_s(&s, &t, west, &open, 2.0), None);
    }

    #[test]
    fn the_best_point_for_a_path_beyond_the_wall_is_not_behind_it() {
        let t = walled();
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        // A vehicle east of the wall heading east; the drone is west of the wall.
        let path = line(Vec2::new(1700.0, 1500.0), Vec2::new(30.0, 0.0), 11);
        let here = Vec2::new(1400.0, 1500.0).with_up(750.0);
        let (point, v, tr) = planner(&d, &c, &t).best_point(here, &path, 0.0).unwrap();
        // On or beyond the wall, never behind it where the drone is.
        assert!(point.at.e >= 1480.0, "{point:?}");
        assert!(v > 0.5 && tr < 1.0);
        assert!(d.observation_agl.contains(&point.agl));
    }

    #[test]
    fn a_drone_already_watching_well_stays() {
        let t = walled();
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        let path = line(Vec2::new(900.0, 1400.0), Vec2::new(0.0, 20.0), 11);
        let here = Vec2::new(900.0, 1500.0);
        let (point, v, tr) = planner(&d, &c, &t)
            .best_point(here.with_up(700.0), &path, 0.0)
            .unwrap();
        assert_eq!((point.at, point.agl, tr), (here, 200.0, 1.0));
        assert!(v > 0.9);
    }

    #[test]
    fn planning_keeps_a_margin_inside_the_field_of_regard() {
        let t = walled();
        let (d, c) = (DroneParams::default(), CustodyParams::default());
        let p = planner(&d, &c, &t);
        // 250 m above the observed point: the sensor reaches 10° below horizontal out to 1,418 m;
        // the plan (10° + 3° margin) only to 1,083 m. At 1,200 m the sensor sees what the plan
        // refuses to count on; at 900 m both agree.
        let sensor = Vec2::new(100.0, 1500.0).with_up(752.0);
        let far = [Vec2::new(1300.0, 1500.0)];
        assert!(observable(&SensorParams::default(), &t, sensor, far[0]).is_some());
        assert_eq!(visibility(&p.sensor, &t, sensor, &far, 0.0), None);
        let near = [Vec2::new(1000.0, 1500.0)];
        assert!(visibility(&p.sensor, &t, sensor, &near, 0.0).is_some());
    }

    #[test]
    fn observation_altitudes_respect_the_operating_floor() {
        let d = DroneParams {
            min_operating_agl: 200.0,
            observation_agl: [150.0, 250.0, 350.0],
            ..DroneParams::default()
        };
        // Validation rejects such a set; the clamp still keeps any candidate above the floor.
        assert!(d.validate().is_err());
        assert_eq!(d.operating_agl(150.0), 200.0);
        assert_eq!(d.operating_agl(1000.0), 400.0);
    }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-model roads && cargo test -p skein-autonomy --lib -- forecast observe`
Expected: PASS. In `roads.rs`: `nearest_projects_onto_the_closest_edge` and `leaving_points_away_from_the_node`. In `forecast.rs`:
- `a_track_on_the_road_follows_it_straight_through_the_junction`
- `a_track_heading_west_follows_the_road_backwards`
- `the_straightest_branch_wins_at_a_junction`
- `dead_ends_stop_the_forecast_and_slow_tracks_stay_put`
- `far_from_every_road_the_forecast_is_constant_velocity`

In `observe.rs`:
- `visibility_weights_range_and_stops_early`
- `line_of_sight_loss_is_timed_along_the_path`
- `the_best_point_for_a_path_beyond_the_wall_is_not_behind_it`
- `a_drone_already_watching_well_stays`
- `observation_altitudes_respect_the_operating_floor`
- `planning_keeps_a_margin_inside_the_field_of_regard`

- [ ] **Step 5: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
git add crates/skein-model/src/roads.rs crates/skein-autonomy/src/forecast.rs \
  crates/skein-autonomy/src/lib.rs crates/skein-autonomy/src/observe.rs
git commit -m "feat(autonomy): forecast tracks along roads and plan observation points"
```

---


### Task 7: The custody auction — claim tables, winners, leases, hysteresis and the convergence property

**Files:**
- Create: `crates/skein-autonomy/src/auction.rs`
- Modify: `crates/skein-autonomy/src/lib.rs`

**Interfaces:**
- Consumes: `Claim`, `SlotId`, `NodeId` (Task 3); `skein_model::rng::{draw, unit, Stream}` (tests only); `proptest` (already a dev-dependency of `skein-autonomy`).
- Produces:
  - `auction::ClaimTable` (serializable, `Default`). It has:
    - `merge(&mut self, c: Claim)`, which keeps a holder's newer claim;
    - `get(&self, holder) -> Option<Claim>`;
    - `ClaimTable::expired(c: &Claim, now: u64, lease: u64) -> bool`;
    - `winners(&self, now, lease) -> BTreeMap<SlotId, Claim>`, the highest unexpired bid per slot, with ties to the lower id;
    - `expired_slots(&self, now, lease) -> Vec<SlotId>`.
  - `auction::to_beat(winners, slot, me, hysteresis) -> Option<f64>`: 0 for an unclaimed slot, the winning bid × (1 + hysteresis) for a slot someone else holds, and `None` when `me` is the winner.
  - `auction::choose(bids: &[(SlotId, f64)], winners, me, hysteresis) -> Option<(SlotId, f64)>`: the highest bid that beats `to_beat`, with ties to the lower slot.

Spec §6.5 and §12: a consensus-based bundle auction (CBBA) with bundle length 1, applied to sensing custody.

**The claim table.** Every drone keeps the latest claim it has heard from each drone, its own included. A claim names one slot (or none) and a bid, stamped with the tick it was made. A holder's newer claim replaces its older one. So the merge is last-writer-wins per holder: idempotent, commutative and associative. Any two drones that have heard the same claims derive the same winners, however the claims arrived.

**Winning and leasing.** For each slot the winner is the highest unexpired bid, with ties to the lower drone id (spec §6.5). A claim expires when its holder has not refreshed it for more than the lease (5 s, which is 5 allocation rounds). That keeps the protocol live when a holder falls silent: a partition in M2, a loss in M4.

**Hysteresis.** A challenger must beat the holder's bid × 1.10. Once the assignment has settled, nothing moves, even when bids tie.

The tests include spec §8.1's Convergence property. On random static cases of 1–11 drones and 1–9 slots, synchronous rounds of "merge, release a lost slot, claim the best winnable slot" must:
- settle within `drones × slots + 2` rounds, and never reassign after settling;
- leave no slot held twice;
- leave every drone agreeing on who holds what;
- be maximal: an idle drone could not have won any slot.

The bound holds because every change raises some slot's winning bid by at least the margin, and bids lie in [0.01, 1]. A second test runs 5,000 cases drawn from counter-based randomness and prints how fast they settle, for the release note.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-autonomy/src/auction.rs`:
```rust
//! The custody auction.

use skein_model::msg::{Claim, NodeId, SlotId};
use std::collections::BTreeMap;

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;
    use skein_model::msg::TrackId;

    fn slot(seq: u32) -> SlotId {
        SlotId {
            track: TrackId { origin: 1, seq },
            index: 0,
        }
    }

    fn claim(holder: NodeId, s: Option<u32>, bid: f64, tick: u64) -> Claim {
        Claim {
            holder,
            slot: s.map(slot),
            bid,
            tick,
        }
    }

    #[test]
    fn a_holders_newer_claim_replaces_its_older_one_in_any_order() {
        let old = claim(3, Some(0), 0.9, 10);
        let new = claim(3, Some(0), 0.4, 20);
        let mut a = ClaimTable::default();
        a.merge(old);
        a.merge(new);
        let mut b = ClaimTable::default();
        b.merge(new);
        b.merge(old);
        b.merge(new);
        assert_eq!(a, b);
        assert_eq!(a.get(3), Some(new));
    }

    #[test]
    fn the_highest_bid_wins_and_ties_go_to_the_lower_id() {
        let mut t = ClaimTable::default();
        for c in [
            claim(5, Some(0), 0.5, 1),
            claim(2, Some(0), 0.5, 1),
            claim(7, Some(1), 0.3, 1),
            claim(9, Some(1), 0.8, 1),
            claim(4, None, 0.0, 1),
        ] {
            t.merge(c);
        }
        let w = t.winners(1, 50);
        assert_eq!(w.len(), 2);
        assert_eq!(w[&slot(0)].holder, 2);
        assert_eq!(w[&slot(1)].holder, 9);
    }

    #[test]
    fn claims_expire_after_the_lease() {
        let mut t = ClaimTable::default();
        t.merge(claim(2, Some(0), 0.9, 100));
        assert_eq!(t.winners(150, 50).len(), 1);
        assert!(t.winners(151, 50).is_empty());
        assert_eq!(t.expired_slots(151, 50), vec![slot(0)]);
    }

    #[test]
    fn a_challenger_needs_the_hysteresis_margin() {
        let mut t = ClaimTable::default();
        t.merge(claim(2, Some(0), 0.5, 1));
        let w = t.winners(1, 50);
        assert_eq!(choose(&[(slot(0), 0.54)], &w, 3, 0.1), None);
        assert_eq!(
            choose(&[(slot(0), 0.56)], &w, 3, 0.1),
            Some((slot(0), 0.56))
        );
        // An unclaimed slot is won by any positive bid, and the best eligible slot is chosen.
        assert_eq!(
            choose(&[(slot(0), 0.54), (slot(1), 0.2)], &w, 3, 0.1),
            Some((slot(1), 0.2))
        );
        // The winner itself has nothing to beat.
        assert_eq!(to_beat(&w, slot(0), 2, 0.1), None);
    }

    /// One synchronous round for `n` drones with static bids: each merges the claims announced
    /// in the previous round, then a drone that lost its slot releases it and a drone without a
    /// slot claims the best slot it can win. Returns the claims announced this round.
    fn round(
        tables: &mut [ClaimTable],
        held: &mut [Option<SlotId>],
        bids: &[Vec<f64>],
        inbox: &[Claim],
        now: u64,
        h: f64,
    ) -> Vec<Claim> {
        let lease = 1000;
        let mut out = Vec::new();
        for d in 0..tables.len() {
            let me = d as NodeId + 1;
            for c in inbox {
                tables[d].merge(*c);
            }
            let w = tables[d].winners(now, lease);
            if let Some(s) = held[d]
                && w.get(&s).is_some_and(|c| c.holder != me)
            {
                held[d] = None;
            }
            if held[d].is_none() {
                let mine: Vec<(SlotId, f64)> = bids[d]
                    .iter()
                    .enumerate()
                    .map(|(k, &b)| (slot(k as u32), b))
                    .collect();
                held[d] = choose(&mine, &w, me, h).map(|(s, _)| s);
            }
            let c = Claim {
                holder: me,
                slot: held[d],
                bid: held[d].map_or(0.0, |s| bids[d][s.track.seq as usize]),
                tick: now,
            };
            tables[d].merge(c);
            out.push(c);
        }
        out
    }

    /// The number of rounds after which a static case's assignment never changed again, over
    /// `rounds` synchronous rounds.
    fn settled_after(bids: &[Vec<f64>], h: f64, rounds: usize) -> usize {
        let mut tables = vec![ClaimTable::default(); bids.len()];
        let mut held = vec![None; bids.len()];
        let mut inbox = Vec::new();
        let mut last = held.clone();
        let mut settled = 0;
        for r in 0..rounds {
            inbox = round(&mut tables, &mut held, bids, &inbox, r as u64 + 1, h);
            if held != last {
                last = held.clone();
                settled = r + 1;
            }
        }
        settled
    }

    /// How fast the auction settles in practice, on 5,000 static cases of 1–12 drones and 1–10
    /// slots drawn from counter-based randomness. Printed for the release and study notes:
    /// `cargo test -p skein-autonomy --lib settles -- --nocapture`.
    #[test]
    fn the_auction_settles_within_a_few_rounds() {
        use skein_model::rng::{Stream, draw, unit};
        let cases = 5000u64;
        let (mut sum, mut worst) = (0, 0);
        for case in 0..cases {
            let drones = 1 + (draw(case, Stream::Autonomy, 0, 0, 0) % 12) as usize;
            let slots = 1 + (draw(case, Stream::Autonomy, 0, 0, 1) % 10) as usize;
            let bids: Vec<Vec<f64>> = (0..drones)
                .map(|d| {
                    (0..slots)
                        .map(|s| {
                            0.01 + 0.99 * unit(draw(case, Stream::Autonomy, 1, d as u64, s as u64))
                        })
                        .collect()
                })
                .collect();
            let bound = drones * slots + 2;
            let r = settled_after(&bids, 0.1, bound + 20);
            assert!(
                r <= bound,
                "case {case}: settled after {r} rounds, bound {bound}"
            );
            sum += r;
            worst = worst.max(r);
        }
        println!(
            "auction: {cases} static cases of 1–12 drones × 1–10 slots settled after {:.2} rounds \
             on average, {worst} at worst",
            sum as f64 / cases as f64
        );
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(256))]

        /// Spec §8.1 Convergence: on random static cases the auction reaches a conflict-free
        /// assignment within a bounded number of rounds, and nothing is reassigned afterwards.
        #[test]
        fn the_auction_converges_to_a_stable_conflict_free_assignment(
            drones in 1usize..12,
            slots in 1usize..10,
            seed in proptest::collection::vec(0.01f64..1.0, 12 * 10),
        ) {
            let h = 0.1;
            let bids: Vec<Vec<f64>> =
                (0..drones).map(|d| (0..slots).map(|s| seed[d * 10 + s]).collect()).collect();
            let mut tables = vec![ClaimTable::default(); drones];
            let mut held = vec![None; drones];
            let mut inbox = Vec::new();
            // Every change raises some slot's winning bid by at least the margin, and bids are
            // at most 1 and at least 0.01, so each slot changes hands a bounded number of times.
            let bound = drones * slots + 2;
            let mut settled_at = None;
            let mut last = held.clone();
            for r in 0..bound + 20 {
                inbox = round(&mut tables, &mut held, &bids, &inbox, r as u64 + 1, h);
                if held == last {
                    settled_at.get_or_insert(r);
                } else {
                    prop_assert!(settled_at.is_none(), "reassigned after settling: round {}", r);
                    last = held.clone();
                }
            }
            prop_assert!(settled_at.is_some_and(|r| r <= bound), "settled at {:?}", settled_at);
            // Conflict-free: no slot held twice; every drone's view agrees on who holds what.
            let mut taken: Vec<SlotId> = held.iter().flatten().copied().collect();
            let n = taken.len();
            taken.sort();
            taken.dedup();
            prop_assert_eq!(taken.len(), n);
            let w = tables[0].winners(bound as u64 + 21, 1000);
            for (d, s) in held.iter().enumerate() {
                if let Some(s) = s {
                    prop_assert_eq!(w[s].holder, d as NodeId + 1);
                }
            }
            let holders = |w: &BTreeMap<SlotId, Claim>| -> Vec<(SlotId, NodeId, f64)> {
                w.iter().map(|(s, c)| (*s, c.holder, c.bid)).collect()
            };
            for t in &tables {
                prop_assert_eq!(holders(&t.winners(bound as u64 + 21, 1000)), holders(&w));
            }
            // Maximal: a drone without a slot could not have won any slot.
            for (d, s) in held.iter().enumerate() {
                if s.is_none() {
                    for (k, &b) in bids[d].iter().enumerate() {
                        let beat = to_beat(&w, slot(k as u32), d as NodeId + 1, h).unwrap();
                        prop_assert!(b <= beat, "drone {} idle but bids {} > {} on slot {}", d, b, beat, k);
                    }
                }
            }
        }
    }
}
```

In `crates/skein-autonomy/src/lib.rs`, after:
```rust
//! This crate depends only on `skein-model`, so it cannot name world truth. Everything a
//! decision uses arrives through a `LocalView` or a `StationView`.
```
insert:
```rust
pub mod auction;
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-autonomy --lib auction`
Expected: FAIL to compile. The errors are: failed to resolve: use of undeclared type `ClaimTable`; cannot find function `choose` in this scope; cannot find function `to_beat` in this scope.

- [ ] **Step 3: Implement the claim table, winners and the bid rules**

In `crates/skein-autonomy/src/auction.rs`, replace:
```rust
//! The custody auction.

use skein_model::msg::{Claim, NodeId, SlotId};
use std::collections::BTreeMap;

#[cfg(test)]
mod tests {
    use super::*;
```
with:
```rust
//! The custody auction (spec §6.5): a consensus-based bundle auction with bundle length 1.
//!
//! Every drone keeps the latest claim it has heard from each drone, its own included. A claim
//! names one slot (or none) and a bid, stamped with the tick it was made; a holder's newer claim
//! replaces its older one, so merging is idempotent, commutative and associative, and every drone
//! that has heard the same claims derives the same winners: for each slot the highest unexpired
//! bid, ties to the lower drone id. Drones gossip their own claim and the winning claims they
//! know. A drone without a slot claims the slot where its bid is best among those it can win:
//! unclaimed slots, and slots whose winning bid its own exceeds by the hysteresis margin.

use serde::{Deserialize, Serialize};
use skein_model::msg::{Claim, NodeId, SlotId};
use std::collections::BTreeMap;

/// The latest claim of every drone heard from, indexed by drone id.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ClaimTable {
    latest: Vec<Option<Claim>>,
}

impl ClaimTable {
    /// Merge one claim: it replaces its holder's claim only when it is newer.
    pub fn merge(&mut self, c: Claim) {
        let i = c.holder as usize;
        if self.latest.len() <= i {
            self.latest.resize(i + 1, None);
        }
        if self.latest[i].is_none_or(|old| c.tick > old.tick) {
            self.latest[i] = Some(c);
        }
    }

    pub fn get(&self, holder: NodeId) -> Option<Claim> {
        self.latest.get(holder as usize).copied().flatten()
    }

    /// Whether `c` has expired at `now`: made more than `lease` ticks ago.
    pub fn expired(c: &Claim, now: u64, lease: u64) -> bool {
        now.saturating_sub(c.tick) > lease
    }

    /// The winning claim of every slot with an unexpired claim, in slot order.
    pub fn winners(&self, now: u64, lease: u64) -> BTreeMap<SlotId, Claim> {
        let mut out: BTreeMap<SlotId, Claim> = BTreeMap::new();
        for c in self.latest.iter().flatten() {
            let Some(slot) = c.slot else { continue };
            if Self::expired(c, now, lease) {
                continue;
            }
            // Holders are visited in ascending id, so on equal bids the lower id stays.
            match out.get(&slot) {
                Some(w) if w.bid >= c.bid => {}
                _ => {
                    out.insert(slot, *c);
                }
            }
        }
        out
    }

    /// Slots whose latest claim expired at `now` (for the "lease expired" reason).
    pub fn expired_slots(&self, now: u64, lease: u64) -> Vec<SlotId> {
        let mut out: Vec<SlotId> = self
            .latest
            .iter()
            .flatten()
            .filter(|c| Self::expired(c, now, lease))
            .filter_map(|c| c.slot)
            .collect();
        out.sort();
        out.dedup();
        out
    }
}

/// The bid this drone must beat to take `slot` from its winner: zero for an unclaimed slot (any
/// positive bid wins it), the winner's bid raised by the hysteresis margin otherwise. `None` when
/// this drone is the winner.
pub fn to_beat(
    winners: &BTreeMap<SlotId, Claim>,
    slot: SlotId,
    me: NodeId,
    hysteresis: f64,
) -> Option<f64> {
    match winners.get(&slot) {
        None => Some(0.0),
        Some(w) if w.holder == me => None,
        Some(w) => Some(w.bid * (1.0 + hysteresis)),
    }
}

/// The slot a drone without one should claim: the highest bid that beats `to_beat`, ties to the
/// lower slot. `bids` holds this drone's bid for each slot it considered.
pub fn choose(
    bids: &[(SlotId, f64)],
    winners: &BTreeMap<SlotId, Claim>,
    me: NodeId,
    hysteresis: f64,
) -> Option<(SlotId, f64)> {
    let mut best: Option<(SlotId, f64)> = None;
    for &(slot, bid) in bids {
        let Some(threshold) = to_beat(winners, slot, me, hysteresis) else {
            continue;
        };
        if bid > threshold
            && bid > 0.0
            && best.is_none_or(|b| bid > b.1 || (bid == b.1 && slot < b.0))
        {
            best = Some((slot, bid));
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy --lib auction -- --nocapture`
Expected: PASS (6 tests):
- `a_holders_newer_claim_replaces_its_older_one_in_any_order`
- `the_highest_bid_wins_and_ties_go_to_the_lower_id`
- `claims_expire_after_the_lease`
- `a_challenger_needs_the_hysteresis_margin`
- `the_auction_settles_within_a_few_rounds`
- `the_auction_converges_to_a_stable_conflict_free_assignment` (256 proptest cases)

The printed line reads exactly:
```text
auction: 5000 static cases of 1–12 drones × 1–10 slots settled after 2.16 rounds on average, 5 at worst
```

- [ ] **Step 5: Lint and commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
git add crates/skein-autonomy/src/auction.rs crates/skein-autonomy/src/lib.rs
git commit -m "feat(autonomy): add the custody auction with leases and hysteresis"
```

---


### Task 8: The custody brain — search, bids, make-before-break handoff, reporting authority and decision records

**Files:**
- Create: `crates/skein-autonomy/src/custody.rs`
- Modify: `crates/skein-autonomy/src/lib.rs`
- Create: `crates/skein-autonomy/tests/custody.rs`

**Interfaces:**
- Consumes:
  - from Task 2: `Perception::{step_drone, reports, track, tracks, renames, fused}` and `Track::{id, est, own_tick, born, nis, is_confirmed}`;
  - from Task 5: `Coverage`, `best_cells` and `cell_of`;
  - from Task 6: `forecast`, `Planner::{of, best_point}`, `los_loss_s` and `ObsPoint`;
  - from Task 7: `ClaimTable`, `choose` and `to_beat`;
  - from Task 3: `area_priority`, `LocalView::on_phase`, `CellGrid::center` and the Task 3 view types;
  - from M0: `patrol::HEARTBEAT_PERIOD_TICKS`.
- Produces:
  - `skein_autonomy::Duty`, one of:
    - `Search { cell: Option<u32>, since: u64 }`;
    - `Custody { slot: SlotId, point: ObsPoint }`;
    - `Handover { slot: SlotId, point: ObsPoint, to: NodeId, until: u64 }`.
  - `skein_autonomy::CustodyBrain` (serializable), with:
    - `new(grid: &CellGrid)`;
    - `perception()`, `coverage()`, `claims()`;
    - `duty() -> Duty` and `slot() -> Option<SlotId>` (held, or being handed over).

    It implements `impl DroneAutonomy for CustodyBrain`.

Spec §6.4–6.7 in one brain that owns M1a's `Perception`.

Every tick, `decide`:
1. Steps perception: it predicts, fuses reports, associates detections and manages track lifecycle.
2. Follows this step's renames for the held slot (Review Focus 1).
3. Merges coverage and allocation gossip.
4. Checks its duty:
   - A held track that disappeared means `TrackLost`, and the drone searches again.
   - A handover ends when the successor's report fuses into the handed-over track (`HandedOver`), or after 30 s (`HandoverTimedOut`).

On its 1 Hz phase, it also:

5. Tests half of its footprint for coverage and gossips the result.
6. Runs one **allocation round**:
   - **A custodian re-bids for its own slot** with the continuity bonus (+5 %). When another drone's claim now wins the slot and the custodian's fresh bid does not beat it by the hysteresis margin, the custodian is outbid. It then hands over if its own sensor updated the track within the last second. Otherwise it lets go at once (Review Focus 2).
   - **A drone without a slot bids.** It considers the slots of confirmed tracks within 3 km, nearest first, taking per track the slot that is cheapest to win. Each bid is `priority × visibility × travel × (1 + continuity)`, found by the planner with a floor at the bid to beat. That floor lets the planner reject most candidates early. The drone claims the best winnable slot (`choose`).
   - **A drone that still has nothing searches.** It keeps its goal cell until someone observes that cell or another cell scores 1.5× higher.
   - **It gossips.** It broadcasts its claim, the winners it knows and its search goal.

Every tick it then:

7. Flies: a searcher goes to its goal cell at 250 m and cruise speed; a custodian or handing-over drone goes to its observation point at maximum speed.
8. Sends its 1 Hz heartbeat.
9. **Reports on the 2 Hz phase** (carried item 5), under the reporting authority:
   - the track it holds or is handing over;
   - any confirmed track nobody holds, once the track is 0.5 s old, so a custodian's report can reach it first and give it the custodian's identity.
10. Writes the decision record: activity, goal, slot, reason, the top three alternatives (hold and search options ranked on one scale), the winning claims it knows, and the held track's NIS.

A track's priority is the highest mission-area priority at its estimated position, or `outside_priority` (0.5) outside every area (Review Focus 4). A track in an area of priority at least 2 has two slots.

The brain draws no random numbers. Every choice breaks ties by track, slot, cell or drone order, so a restored snapshot continues identically.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-autonomy/tests/custody.rs`:
```rust
//! The custody brain (spec §6.4–6.7) driven through `decide` with hand-built views: search, claim,
//! watch, hand over make-before-break, leases, reporting authority and the decision record.

mod common;

use common::{DT, World, det, drone_view, id, report, world};
use skein_autonomy::{CustodyBrain, DroneAutonomy, Duty};
use skein_model::geom::Vec2;
use skein_model::msg::{Claim, Dest, Message, Payload, SlotId, TrackId};
use skein_model::sensor::Detection;
use skein_model::view::{Activity, Alternative, Intents, Reason};

const HERE: Vec2 = Vec2::new(1500.0, 1500.0);

/// A vehicle 200 m east of the drone, driving east at 10 m/s.
fn vehicle(tick: u64) -> Vec2 {
    Vec2::new(1700.0 + 10.0 * tick as f64 * DT, 1500.0)
}

fn slot(track: TrackId) -> SlotId {
    SlotId { track, index: 0 }
}

/// Drone `from`'s allocation gossip holding one claim.
fn claim_msg(from: u32, sent_tick: u64, s: SlotId, bid: f64) -> Message {
    Message {
        from,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Allocation {
            claims: vec![Claim {
                holder: from,
                slot: Some(s),
                bid,
                tick: sent_tick,
            }],
            search: None,
        },
    }
}

struct Run {
    w: World,
    brain: CustodyBrain,
    out: Intents,
}

impl Run {
    fn new() -> Self {
        let w = world();
        let brain = CustodyBrain::new(&w.mission.grid);
        Self {
            w,
            brain,
            out: Intents::default(),
        }
    }

    /// One tick for drone 1 at `HERE`.
    fn tick(&mut self, tick: u64, inbox: &[Message], seen: &[Detection]) {
        self.out.clear();
        let v = drone_view(&self.w, tick, 1, HERE, inbox, seen);
        self.brain.decide(&v, &mut self.out);
    }

    /// Ticks `from..=to` seeing the vehicle every tick.
    fn watch(&mut self, from: u64, to: u64) {
        for k in from..=to {
            self.tick(k, &[], &[det(k, vehicle(k))]);
        }
    }

    fn reports(&self) -> Vec<TrackId> {
        self.out
            .outbox
            .iter()
            .filter_map(|o| match &o.payload {
                Payload::TrackReport(r) => Some(r.id),
                _ => None,
            })
            .collect()
    }
}

#[test]
fn a_searching_drone_claims_the_vehicle_it_finds_and_watches_it() {
    let mut r = Run::new();
    r.tick(1, &[], &[]);
    assert_eq!(r.out.record.activity, Activity::Search);
    // Drone 1's allocation round falls on ticks 9, 19, …; it gossips its search goal.
    r.tick(9, &[], &[]);
    let goal = r.out.record.target.expect("a search goal");
    assert!(r.out.outbox.iter().any(|o| matches!(
        o.payload,
        Payload::Allocation { search: Some(p), .. } if p == goal
    )));
    // It sees a vehicle from tick 10; the track confirms on the second detection and the next
    // round claims it.
    r.watch(10, 19);
    let Duty::Custody { slot: held, point } = r.brain.duty() else {
        panic!("custody expected, found {:?}", r.brain.duty());
    };
    assert_eq!(held, slot(id(1, 0)));
    assert_eq!(r.out.record.activity, Activity::Custody);
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: held,
            from: None
        }
    );
    let m = r.out.motion.unwrap();
    assert_eq!((m.goal, m.agl), (point.at, point.agl));
    assert_eq!(m.speed, r.w.params.max_speed);
    // As custodian it reports the track on its 2 Hz phase.
    r.watch(20, 24);
    assert_eq!(r.reports(), vec![id(1, 0)]);
}

#[test]
fn the_decision_record_explains_a_custodian() {
    let mut r = Run::new();
    r.watch(1, 19);
    let rec = &r.out.record;
    assert_eq!(rec.slot, Some(slot(id(1, 0))));
    assert!(rec.nis.is_some());
    assert!((1..=3).contains(&rec.alternatives.len()));
    assert!(
        rec.alternatives
            .windows(2)
            .all(|w| w[0].score() >= w[1].score())
    );
    let Alternative::Hold {
        priority,
        visibility,
        travel,
        continuity,
        score,
        ..
    } = rec.alternatives[0]
    else {
        panic!("{:?}", rec.alternatives[0]);
    };
    assert!((score - priority * visibility * travel * (1.0 + continuity)).abs() < 1e-12);
    assert!(visibility > 0.0 && travel > 0.0);
    assert!(
        rec.claims
            .iter()
            .any(|c| c.holder == 1 && c.slot == Some(slot(id(1, 0))))
    );
}

#[test]
fn an_outbid_custodian_keeps_watching_until_the_new_one_reports() {
    let mut r = Run::new();
    r.watch(1, 25);
    // Drone 2 claims the slot with a far higher bid.
    r.tick(
        26,
        &[claim_msg(2, 25, slot(id(1, 0)), 10.0)],
        &[det(26, vehicle(26))],
    );
    r.watch(27, 29);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    assert_eq!(r.out.record.activity, Activity::Handover);
    assert!(matches!(r.out.record.reason, Reason::Outbid { by: 2, .. }));
    // Still reporting while handing over (make-before-break).
    r.watch(30, 34);
    assert_eq!(r.reports(), vec![id(1, 0)]);
    // Drone 2's first contributing report completes the handover.
    let theirs = report(2, 34, id(1, 0), vehicle(34), Vec2::new(10.0, 0.0));
    r.tick(35, &[theirs], &[det(35, vehicle(35))]);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::HandedOver { to: 2 });
}

#[test]
fn an_outbid_drone_that_never_saw_the_vehicle_lets_go_at_once() {
    let mut r = Run::new();
    // Drone 1 knows the vehicle only from drone 3's reports.
    let far = Vec2::new(1900.0, 1500.0);
    for k in 1..=9 {
        let inbox = [report(3, k - 1, id(3, 0), far, Vec2::ZERO)];
        r.tick(k, &inbox, &[]);
    }
    assert!(matches!(r.brain.duty(), Duty::Custody { .. }));
    let inbox = [
        report(3, 18, id(3, 0), far, Vec2::ZERO),
        claim_msg(2, 18, slot(id(3, 0)), 10.0),
    ];
    r.tick(19, &inbox, &[]);
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert!(matches!(r.out.record.reason, Reason::Outbid { by: 2, .. }));
}

#[test]
fn a_slot_whose_lease_expired_is_free_to_claim() {
    let mut r = Run::new();
    let far = Vec2::new(1900.0, 1500.0);
    // Drone 2 claimed the track at tick 5 and then fell silent.
    let first = [
        report(3, 4, id(3, 0), far, Vec2::ZERO),
        claim_msg(2, 5, slot(id(3, 0)), 10.0),
    ];
    r.tick(6, &first, &[]);
    for k in (9..=59).step_by(10) {
        r.tick(k, &[report(3, k - 1, id(3, 0), far, Vec2::ZERO)], &[]);
        if k < 59 {
            assert!(matches!(r.brain.duty(), Duty::Search { .. }), "tick {k}");
        }
    }
    // Tick 59 is more than 50 ticks (the 5 s lease) after drone 2's claim.
    assert_eq!(
        r.out.record.reason,
        Reason::LeaseExpired {
            slot: slot(id(3, 0))
        }
    );
}

#[test]
fn only_the_custodian_reports_a_held_track() {
    let mut r = Run::new();
    // Drone 2 holds the vehicle as (2, 0) and reports it; drone 1 sees it too.
    for k in 1..=40 {
        let theirs = report(2, k - 1, id(2, 0), vehicle(k - 1), Vec2::new(10.0, 0.0));
        let claim = claim_msg(2, k - 1, slot(id(2, 0)), 10.0);
        r.tick(k, &[theirs, claim], &[det(k, vehicle(k))]);
        assert!(r.reports().is_empty(), "drone 1 reported at tick {k}");
    }
    assert_eq!(r.brain.perception().tracks()[0].id, id(2, 0));
}

#[test]
fn a_busy_custodian_announces_a_vehicle_nobody_holds_once_its_track_settles() {
    let mut r = Run::new();
    r.watch(1, 19);
    assert!(matches!(r.brain.duty(), Duty::Custody { .. }));
    // From tick 20 a second vehicle stands 200 m north. Drone 1 keeps its slot, so the new track
    // stays unclaimed; drone 1 reports it from its first report phase at least 0.5 s after birth.
    let other = Vec2::new(1500.0, 1700.0);
    let mut first = None;
    for k in 20..=34 {
        let mut seen = [det(k, vehicle(k)), det(k, other)];
        skein_model::sensor::sort_detections(&mut seen);
        r.tick(k, &[], &seen);
        if first.is_none() && r.reports().contains(&id(1, 1)) {
            first = Some(k);
        }
    }
    // Born at tick 20; report phases 24 (too young), 29.
    assert_eq!(first, Some(29));
    assert_eq!(r.brain.slot(), Some(slot(id(1, 0))));
}

#[test]
fn a_custodians_slot_follows_its_track_to_a_new_identity() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    let mut step = |brain: &mut CustodyBrain, k: u64, inbox: &[Message]| {
        out.clear();
        let seen = [det(k, vehicle(k))];
        brain.decide(&drone_view(&w, k, 5, HERE, inbox, &seen), &mut out);
        out.outbox.clone()
    };
    // Drone 5 claims the vehicle as (5, 0) on its round at tick 5 and reports it (public).
    for k in 1..=15 {
        step(&mut brain, k, &[]);
    }
    assert_eq!(brain.slot(), Some(slot(id(5, 0))));
    // Drone 3 reports the same vehicle under the lower public identity (3, 4): the track takes
    // it, and the held slot follows at once.
    let theirs = report(3, 15, id(3, 4), vehicle(15), Vec2::new(10.0, 0.0));
    step(&mut brain, 16, &[theirs]);
    assert_eq!(brain.slot(), Some(slot(id(3, 4))));
    assert!(matches!(brain.duty(), Duty::Custody { .. }));
    // The next round claims the renamed slot.
    let mut claims = Vec::new();
    for k in 17..=25 {
        for o in step(&mut brain, k, &[]) {
            if let Payload::Allocation { claims: c, .. } = o.payload {
                claims.extend(c);
            }
        }
    }
    assert!(
        claims
            .iter()
            .any(|c| c.holder == 5 && c.slot == Some(slot(id(3, 4))))
    );
}

#[test]
fn a_vehicle_outside_every_mission_area_is_held_at_the_outside_priority() {
    let mut r = Run::new();
    let far_away = skein_model::mission::MissionArea {
        name: "south-west".into(),
        priority: 1.0,
        polygon: vec![
            Vec2::new(0.0, 0.0),
            Vec2::new(500.0, 0.0),
            Vec2::new(500.0, 500.0),
            Vec2::new(0.0, 500.0),
        ],
    };
    r.w.mission = skein_model::view::MissionPublic::new(
        r.w.mission.ground_station,
        r.w.mission.initial_patrol,
        vec![far_away],
        r.w.mission.grid,
    );
    r.watch(1, 19);
    assert!(matches!(r.brain.duty(), Duty::Custody { .. }));
    let Alternative::Hold { priority, .. } = r.out.record.alternatives[0] else {
        panic!("{:?}", r.out.record.alternatives[0]);
    };
    assert_eq!(priority, r.w.custody.outside_priority);
}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-autonomy --test custody`
Expected: FAIL to compile. The errors are: unresolved imports `skein_autonomy::CustodyBrain`, `skein_autonomy::Duty`.

- [ ] **Step 3: Implement the custody brain**

Create `crates/skein-autonomy/src/custody.rs`:
```rust
//! The custody brain (spec §6.4–6.7): search the mission areas, bid for custody slots, hold a
//! slot from the best observation point, hand it over make-before-break, and explain every choice
//! in a decision record. It owns the same `Perception` as every other node.
//!
//! Reporting authority: a drone reports the track it holds or is handing over, and a confirmed
//! track nobody holds once the track is a report period old (so a custodian's report can reach it
//! first and give it the custodian's identity). Everyone else stays quiet.

use crate::DroneAutonomy;
use crate::auction::{ClaimTable, choose, to_beat};
use crate::forecast::forecast;
use crate::observe::{ObsPoint, Planner, los_loss_s};
use crate::patrol::HEARTBEAT_PERIOD_TICKS;
use crate::search::{Coverage, best_cells, cell_of};
use crate::track::{Perception, Role, Track};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::{CellGrid, area_priority};
use skein_model::msg::{Claim, Dest, NodeId, Payload, SlotId, TrackId};
use skein_model::params::TrackingParams;
use skein_model::view::{
    Activity, Alternative, DecisionRecord, Intents, LocalView, MotionCommand, Outgoing, Reason,
};
use std::collections::BTreeMap;

/// What the drone is doing.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum Duty {
    /// Flying to a stale cell chosen at tick `since`, or hovering when there is none.
    Search { cell: Option<u32>, since: u64 },
    /// Holding `slot`, watching from `point`.
    Custody { slot: SlotId, point: ObsPoint },
    /// Outbid by `to`: still watching `slot` until `to` reports it, at most until tick `until`.
    Handover {
        slot: SlotId,
        point: ObsPoint,
        to: NodeId,
        until: u64,
    },
}

const SEARCHING: Duty = Duty::Search {
    cell: None,
    since: 0,
};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CustodyBrain {
    perception: Perception,
    coverage: Coverage,
    claims: ClaimTable,
    /// Teammates' announced search goals.
    teammates: BTreeMap<NodeId, Vec2>,
    duty: Duty,
    record: DecisionRecord,
    /// Coverage updates made so far: selects which footprint subset the next one tests.
    updates: u64,
}

impl CustodyBrain {
    pub fn new(grid: &CellGrid) -> Self {
        Self {
            perception: Perception::new(Role::Drone),
            coverage: Coverage::new(grid),
            claims: ClaimTable::default(),
            teammates: BTreeMap::new(),
            duty: SEARCHING,
            record: DecisionRecord::default(),
            updates: 0,
        }
    }

    pub fn perception(&self) -> &Perception {
        &self.perception
    }

    pub fn coverage(&self) -> &Coverage {
        &self.coverage
    }

    pub fn claims(&self) -> &ClaimTable {
        &self.claims
    }

    pub fn duty(&self) -> Duty {
        self.duty
    }

    /// The slot this drone holds or is handing over.
    pub fn slot(&self) -> Option<SlotId> {
        match self.duty {
            Duty::Search { .. } => None,
            Duty::Custody { slot, .. } | Duty::Handover { slot, .. } => Some(slot),
        }
    }

    fn change(&mut self, tick: u64, reason: Reason) {
        self.record.reason = reason;
        self.record.last_change_tick = tick;
    }

    /// Follow this step's identity changes for the held slot.
    fn follow_renames(&mut self) {
        let renames = self.perception.renames();
        if let Duty::Custody { slot, .. } | Duty::Handover { slot, .. } = &mut self.duty {
            for &(old, new) in renames {
                if slot.track == old {
                    slot.track = new;
                }
            }
        }
    }

    /// Merge teammates' coverage and allocation gossip.
    fn ingest(&mut self, view: &LocalView<'_>) {
        for msg in view.inbox {
            match &msg.payload {
                Payload::Coverage { tick, cells } => self.coverage.merge(*tick, cells),
                Payload::Allocation { claims, search } => {
                    for c in claims {
                        self.claims.merge(*c);
                    }
                    match search {
                        Some(p) => {
                            self.teammates.insert(msg.from, *p);
                        }
                        None => {
                            self.teammates.remove(&msg.from);
                        }
                    }
                }
                _ => {}
            }
        }
    }

    /// Per tick: the held track may have been dropped, and a handover may have completed or
    /// timed out.
    fn check_duty(&mut self, view: &LocalView<'_>) {
        match self.duty {
            Duty::Search { .. } => {}
            Duty::Custody { slot, .. } | Duty::Handover { slot, .. }
                if self.perception.track(slot.track).is_none() =>
            {
                self.duty = SEARCHING;
                self.change(view.tick, Reason::TrackLost);
            }
            Duty::Custody { .. } => {}
            Duty::Handover {
                slot, to, until, ..
            } => {
                if self
                    .perception
                    .fused()
                    .iter()
                    .any(|&(source, id)| source == to && id == slot.track)
                {
                    self.duty = SEARCHING;
                    self.change(view.tick, Reason::HandedOver { to });
                } else if view.tick >= until {
                    self.duty = SEARCHING;
                    self.change(view.tick, Reason::HandoverTimedOut { to });
                }
            }
        }
    }

    /// The priority of a track at `pos`, and how many slots it has.
    fn priority(view: &LocalView<'_>, pos: Vec2) -> (f64, u8) {
        let p = area_priority(&view.mission.areas, pos).unwrap_or(view.custody.outside_priority);
        (
            p,
            if p >= view.custody.high_priority {
                2
            } else {
                1
            },
        )
    }

    /// The forecast path of track `t` (spec §6.6).
    fn path(view: &LocalView<'_>, t: &Track) -> Vec<Vec2> {
        let mut path = Vec::new();
        forecast(
            view.map.roads,
            t.est.pos(),
            t.est.vel(),
            view.custody.sample_times(),
            &mut path,
        );
        path
    }

    /// This drone's bid for watching track `t` in `slot`, when it exceeds `floor`: the best
    /// observation point and the score breakdown (spec §6.5).
    fn bid(
        view: &LocalView<'_>,
        t: &Track,
        slot: SlotId,
        floor: f64,
        holder: bool,
    ) -> Option<(ObsPoint, Alternative)> {
        let (priority, _) = Self::priority(view, t.est.pos());
        let continuity = if holder { view.custody.continuity } else { 0.0 };
        let scale = priority * (1.0 + continuity);
        let path = Self::path(view, t);
        let (point, visibility, travel) =
            Planner::of(view).best_point(view.nav.pos, &path, floor / scale)?;
        Some((
            point,
            Alternative::Hold {
                slot,
                priority,
                visibility,
                travel,
                continuity,
                score: scale * visibility * travel,
            },
        ))
    }

    /// Whether this drone's own sensor updated `t` within the last second: only then does
    /// handing its slot over keep anything worth keeping (make-before-break).
    fn watching(view: &LocalView<'_>, t: &Track) -> bool {
        t.own_tick
            .is_some_and(|k| view.tick.saturating_sub(k) <= TrackingParams::ticks(1.0, view.dt))
    }

    /// One allocation round (spec §6.5): settle the held slot, then bid for one or search.
    fn round(&mut self, view: &LocalView<'_>, out: &mut Intents) {
        let c = view.custody;
        let lease = TrackingParams::ticks(c.lease_s, view.dt);
        let winners = self.claims.winners(view.tick, lease);
        let me = view.id;
        let mut alternatives: Vec<Alternative> = Vec::new();
        let mut my_claim = Claim {
            holder: me,
            slot: None,
            bid: 0.0,
            tick: view.tick,
        };
        match self.duty {
            Duty::Search { .. } => {}
            Duty::Custody { slot, point } => {
                let t = self
                    .perception
                    .track(slot.track)
                    .expect("check_duty keeps the held track")
                    .clone();
                let (point, bid) = match Self::bid(view, &t, slot, 0.0, true) {
                    Some((p, alt)) => {
                        alternatives.push(alt);
                        (p, alt.score())
                    }
                    None => (point, 0.0),
                };
                match winners.get(&slot) {
                    // Another drone's claim won the slot. This drone is now the challenger: it
                    // keeps the slot only with a bid beyond the hysteresis margin. Otherwise, if
                    // it is watching the vehicle, it keeps watching until the new custodian
                    // reports (make-before-break); if not, it lets go at once.
                    Some(w) if w.holder != me && bid <= w.bid * (1.0 + c.hysteresis) => {
                        let path = Self::path(view, &t);
                        let los = los_loss_s(
                            view.sensor,
                            view.map.terrain,
                            view.nav.pos,
                            &path,
                            c.sample_s,
                        );
                        self.duty = if Self::watching(view, &t) {
                            Duty::Handover {
                                slot,
                                point,
                                to: w.holder,
                                until: view.tick
                                    + TrackingParams::ticks(c.handover_timeout_s, view.dt),
                            }
                        } else {
                            SEARCHING
                        };
                        self.change(
                            view.tick,
                            Reason::Outbid {
                                by: w.holder,
                                los_loss_s: los,
                            },
                        );
                    }
                    _ => {
                        self.duty = Duty::Custody { slot, point };
                        my_claim.slot = Some(slot);
                        my_claim.bid = bid;
                    }
                }
            }
            Duty::Handover {
                slot,
                point,
                to,
                until,
            } => {
                let t = self
                    .perception
                    .track(slot.track)
                    .expect("check_duty keeps the handed-over track")
                    .clone();
                let (point, bid) = match Self::bid(view, &t, slot, 0.0, false) {
                    Some((p, alt)) => {
                        alternatives.push(alt);
                        (p, alt.score())
                    }
                    None => (point, 0.0),
                };
                match winners.get(&slot) {
                    // The new custodian withdrew before reporting: take the slot back.
                    None => {
                        self.duty = Duty::Custody { slot, point };
                        self.change(view.tick, Reason::Won { slot, from: None });
                        my_claim.slot = Some(slot);
                        my_claim.bid = bid;
                    }
                    Some(w) => {
                        self.duty = Duty::Handover {
                            slot,
                            point,
                            to: w.holder,
                            until,
                        };
                        if w.holder != to {
                            self.change(
                                view.tick,
                                Reason::Outbid {
                                    by: w.holder,
                                    los_loss_s: None,
                                },
                            );
                        }
                    }
                }
            }
        }
        if matches!(self.duty, Duty::Search { .. })
            && let Some((slot, bid)) = self.bid_for_slot(view, &winners, &mut alternatives)
        {
            my_claim.slot = Some(slot);
            my_claim.bid = bid;
        }
        if let Duty::Search { cell, since } = self.duty {
            let (cells, current) = self.best_search(view, cell);
            alternatives.extend(cells.iter().copied());
            self.reselect(view, &cells, cell.zip(current), since);
        }
        self.claims.merge(my_claim);
        alternatives.sort_by(|a, b| b.score().total_cmp(&a.score()));
        alternatives.truncate(3);
        self.record.alternatives = alternatives;
        let winners = self.claims.winners(view.tick, lease);
        self.record.claims = winners.values().copied().collect();
        let mut claims = self.record.claims.clone();
        if !claims.iter().any(|w| w.holder == me) {
            claims.push(my_claim);
        }
        let search = match self.duty {
            Duty::Search {
                cell: Some(cell), ..
            } => Some(view.mission.grid.center(cell)),
            _ => None,
        };
        out.outbox.push(Outgoing {
            to: Dest::Broadcast,
            payload: Payload::Allocation { claims, search },
        });
    }

    /// Without a slot: bid on the slots of confirmed tracks within reach, nearest first, and claim
    /// the best one this drone can win (spec §6.5). Returns the claim made, if any.
    fn bid_for_slot(
        &mut self,
        view: &LocalView<'_>,
        winners: &BTreeMap<SlotId, Claim>,
        alternatives: &mut Vec<Alternative>,
    ) -> Option<(SlotId, f64)> {
        let c = view.custody;
        let me = view.id;
        let here = view.nav.pos.horiz();
        let mut tracks: Vec<(f64, &Track)> = self
            .perception
            .tracks()
            .iter()
            .filter(|t| t.is_confirmed())
            .map(|t| ((t.est.pos() - here).norm(), t))
            .filter(|(d, _)| *d <= c.bid_radius_m)
            .collect();
        tracks.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.id.cmp(&b.1.id)));
        let mut bids = Vec::new();
        let mut points: Vec<(SlotId, ObsPoint)> = Vec::new();
        let mut best = 0.0f64;
        for (_, t) in tracks {
            let (_, slots) = Self::priority(view, t.est.pos());
            // The slot of this track that is cheapest to win.
            let Some((slot, threshold)) = (0..slots)
                .map(|index| SlotId { track: t.id, index })
                .filter_map(|s| to_beat(winners, s, me, c.hysteresis).map(|b| (s, b)))
                .min_by(|a, b| a.1.total_cmp(&b.1))
            else {
                continue;
            };
            if let Some((point, alt)) = Self::bid(view, t, slot, threshold.max(best), false) {
                best = best.max(alt.score());
                bids.push((slot, alt.score()));
                points.push((slot, point));
                alternatives.push(alt);
            }
        }
        let (slot, bid) = choose(&bids, winners, me, c.hysteresis)?;
        let point = points
            .iter()
            .find(|(s, _)| *s == slot)
            .map(|(_, p)| *p)
            .expect("every bid has a point");
        let lease = TrackingParams::ticks(c.lease_s, view.dt);
        let reason = if self.claims.expired_slots(view.tick, lease).contains(&slot) {
            Reason::LeaseExpired { slot }
        } else {
            Reason::Won {
                slot,
                from: winners.get(&slot).map(|w| w.holder),
            }
        };
        self.duty = Duty::Custody { slot, point };
        self.change(view.tick, reason);
        Some((slot, bid))
    }

    fn best_search(
        &self,
        view: &LocalView<'_>,
        goal: Option<u32>,
    ) -> (Vec<Alternative>, Option<Alternative>) {
        let mates: Vec<Vec2> = self
            .teammates
            .iter()
            .filter(|(id, _)| **id != view.id)
            .map(|(_, p)| *p)
            .collect();
        best_cells(view, &self.coverage, &mates, goal)
    }

    /// Keep the search goal until someone has observed it since it was chosen, or a cell scores
    /// `reselect_ratio` times higher; choose one when there is none.
    fn reselect(
        &mut self,
        view: &LocalView<'_>,
        cells: &[Alternative],
        current: Option<(u32, Alternative)>,
        since: u64,
    ) {
        let Some(best) = cells.first() else {
            self.duty = SEARCHING;
            return;
        };
        let next = Duty::Search {
            cell: cell_of(best),
            since: view.tick,
        };
        match current {
            Some((cell, _)) if self.coverage.seen(cell) > since => {
                self.duty = next;
                self.change(view.tick, Reason::ReachedCell);
            }
            Some((_, cur)) if best.score() > cur.score() * view.search.reselect_ratio => {
                self.duty = next;
                self.change(view.tick, Reason::BetterCell);
            }
            Some(_) => {}
            None => {
                self.duty = next;
                if self.record.activity == Activity::Idle {
                    self.change(view.tick, Reason::Started);
                }
            }
        }
    }

    /// Whether this drone should report `t`: it holds or is handing over its slot, or nobody
    /// holds any of its slots and the track is at least one report period old.
    fn wants_report(
        &self,
        view: &LocalView<'_>,
        t: &Track,
        winners: &BTreeMap<SlotId, Claim>,
    ) -> bool {
        if self.slot().is_some_and(|s| s.track == t.id) {
            return true;
        }
        let claimed = winners.keys().any(|s| s.track == t.id);
        let settled =
            view.tick.saturating_sub(t.born) >= view.tracking.report_period_ticks(view.dt);
        !claimed && settled
    }

    fn motion(&mut self, view: &LocalView<'_>) -> MotionCommand {
        let here = view.nav.pos.horiz();
        let p = view.params;
        match self.duty {
            Duty::Search { cell, .. } => {
                let grid = &view.mission.grid;
                self.record.activity = Activity::Search;
                self.record.target = cell.map(|c| grid.center(c));
                MotionCommand {
                    goal: cell.map_or(here, |c| grid.center(c)),
                    agl: p.search_agl,
                    speed: p.cruise_speed,
                }
            }
            Duty::Custody { point, .. } | Duty::Handover { point, .. } => {
                self.record.activity = if matches!(self.duty, Duty::Custody { .. }) {
                    Activity::Custody
                } else {
                    Activity::Handover
                };
                self.record.target = Some(point.at);
                MotionCommand {
                    goal: point.at,
                    agl: point.agl,
                    speed: p.max_speed,
                }
            }
        }
    }
}

impl DroneAutonomy for CustodyBrain {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents) {
        self.perception.step_drone(view);
        self.follow_renames();
        self.ingest(view);
        self.check_duty(view);

        if view.on_phase(TrackingParams::ticks(view.search.gossip_period_s, view.dt)) {
            let mut cells = Vec::new();
            self.coverage.observe(view, self.updates, &mut cells);
            self.updates += 1;
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::Coverage {
                    tick: view.tick,
                    cells,
                },
            });
        }
        if view.on_phase(TrackingParams::ticks(view.custody.round_period_s, view.dt)) {
            self.round(view, out);
        }
        out.motion = Some(self.motion(view));

        if view.on_phase(HEARTBEAT_PERIOD_TICKS) {
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::Heartbeat {
                    pos: view.nav.pos,
                    vel: view.nav.vel,
                },
            });
        }
        let lease = TrackingParams::ticks(view.custody.lease_s, view.dt);
        let winners = self.claims.winners(view.tick, lease);
        let wanted: Vec<TrackId> = self
            .perception
            .tracks()
            .iter()
            .filter(|t| self.wants_report(view, t, &winners))
            .map(|t| t.id)
            .collect();
        self.perception
            .reports(view, |t| wanted.contains(&t.id), &mut out.outbox);

        self.record.slot = self.slot();
        self.record.nis = self
            .slot()
            .and_then(|s| self.perception.track(s.track))
            .filter(|t| t.own_tick.is_some())
            .map(|t| t.nis);
        out.record = self.record.clone();
    }
}
```

In `crates/skein-autonomy/src/lib.rs`, after:
```rust
//! decision uses arrives through a `LocalView` or a `StationView`.

pub mod auction;
```
insert:
```rust
pub mod custody;
```

In `crates/skein-autonomy/src/lib.rs`, after:
```rust
pub mod station;
pub mod track;
```
insert:
```rust
pub use custody::{CustodyBrain, Duty};
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy --test custody`
Expected: PASS (9 tests):
- `a_searching_drone_claims_the_vehicle_it_finds_and_watches_it`
- `the_decision_record_explains_a_custodian`
- `an_outbid_custodian_keeps_watching_until_the_new_one_reports`
- `an_outbid_drone_that_never_saw_the_vehicle_lets_go_at_once`
- `a_slot_whose_lease_expired_is_free_to_claim`
- `only_the_custodian_reports_a_held_track`
- `a_busy_custodian_announces_a_vehicle_nobody_holds_once_its_track_settles`
- `a_custodians_slot_follows_its_track_to_a_new_identity`
- `a_vehicle_outside_every_mission_area_is_held_at_the_outside_priority`

- [ ] **Step 5: Lint, check the boundary, commit**

The engine does not construct custody brains yet, so the simulation and its digests are unchanged.

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
git add crates/skein-autonomy/src/custody.rs crates/skein-autonomy/src/lib.rs \
  crates/skein-autonomy/tests/custody.rs
git commit -m "feat(autonomy): add the custody brain"
```

Expected: `information boundary ok`. The custody brain imports only `skein_model` and its own crate.

---


### Task 9: Custody in the tick loop, the drone query, custody transfers and the Crossing world

**Files:**
- Modify: `crates/skein-engine/src/scenario.rs`
- Modify: `crates/skein-engine/src/sim.rs`
- Modify: `crates/skein-engine/src/testworld.rs`
- Create: `crates/skein-engine/tests/crossing.rs`
- Modify: `crates/skein-cli/src/lib.rs`
- Modify: `crates/skein-cli/tests/cli.rs`
- Create: `scenarios/crossing.json` (generated)
- Create: `scenarios/inputs/crossing-parity.json`
- Modify: `scenarios/straight-road.json` (generated)
- Modify: `scenarios/test-ridges.json` (generated)
- Create: `scenarios/tiles/crossing/height.u16` (generated)
- Create: `scenarios/tiles/crossing/roads.json` (generated)
- Create: `scenarios/tiles/crossing/tile.json` (generated)
- Modify: `tools/metrics/cases.txt`
- Modify: `tools/parity/cases.txt`
- Create: `docs/metrics/crossing.json` (generated)
- Modify: `docs/metrics/straight-road.json` (generated)
- Modify: `docs/metrics/test-ridges.json` (generated)
- Modify: `docs/metrics/valley-watch-m0.json` (generated)

**Interfaces:**
- Consumes: `CustodyBrain`, `Duty` (Task 8); `Reason::Won` (Task 3); M0's `DroneBrain`, `Sim::{drone_info, decide_reversed, snapshot, load_snapshot}`; the test-world generator pattern of `testworld.rs`.
- Produces:
  - `scenario::Policy { Patrol, Custody }`, serialized `"patrol"` / `"custody"`.
  - `FleetSpec::policy`, which defaults to `Patrol`.
  - `DroneBrain::Custody(CustodyBrain)`, with `DroneBrain::perception(&self) -> &Perception` and `DroneBrain::custody(&self) -> Option<&CustodyBrain>`.
  - `Metrics::custody_transfers: u64`: a drone won a slot another drone held.
  - `testworld::{CROSSING_NAME, crossing_files(), crossing_bundle()}`.
  - `skein_cli::test_worlds() -> [(&'static str, TestWorldFiles); 3]`, which `write_test_world` and the CLI test iterate.
  - `scenarios/crossing.json`, a new parity case and a new metrics case.

**Choosing a brain.** The fleet's policy picks the brain every drone runs. The M0 scenarios keep `"patrol"` by default, so Valley Watch (M0) stays the patrol baseline. Spec §6.10 keeps every predecessor for comparison.

**What the engine records.** A drone's decision record already travels through `Sim::drone_info` and the WASM `droneInfoJson`, so M1c's "Why?" panel needs no new engine path. The engine counts a custody transfer when a record's latest change, made this tick, is `Won { from: Some(_) }`.

**The Crossing world** (spec §8.1) is generated like the other test worlds: a flat 3 km square, two roads crossing at its center, four vehicles and six custody drones. Identity swaps where vehicles meet are counted and printed, not gated: global nearest neighbour swaps identities there, and spec §6.10 names JPDA or multiple-hypothesis tracking as the upgrade.

**Review Focus 3.** A restored snapshot must continue exactly as the direct run did, through claims, handovers, coverage and identity logs. So must a run whose drones decide in reverse order.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-engine/src/scenario.rs`, before:
```rust
    #[test]
    fn rejects_sizes_beyond_the_sanity_bounds() {
        assert!(with(|s| s.duration_s = 1_000_000.0).is_ok());
```
insert:
```rust
    #[test]
    fn the_fleet_policy_defaults_to_patrol_and_reads_custody() {
        let f = test_ridges_files();
        let mut v: serde_json::Value = serde_json::from_str(&f.scenario_json).unwrap();
        v["fleet"].as_object_mut().unwrap().remove("policy");
        assert_eq!(
            Scenario::from_json(&v.to_string()).unwrap().fleet.policy,
            Policy::Patrol
        );
        v["fleet"]["policy"] = serde_json::json!("custody");
        assert_eq!(
            Scenario::from_json(&v.to_string()).unwrap().fleet.policy,
            Policy::Custody
        );
        v["fleet"]["policy"] = serde_json::json!("auction");
        assert!(Scenario::from_json(&v.to_string()).is_err());
    }
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
    fn patrol_area(s: &Sim, id: NodeId) -> PatrolArea {
        match &s.drone(id).unwrap().brain {
            DroneBrain::Patrol(b) => b.area(),
```
insert:
```rust
            DroneBrain::Custody(_) => panic!("test-ridges patrols"),
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
            let mut pictures: Vec<&[Track]> = s
                .drones()
                .iter()
                .map(|d| match &d.brain {
                    DroneBrain::Patrol(b) => b.perception().tracks(),
                })
                .collect();
            pictures.push(s.operator_picture());
            for tracks in pictures {
```
with:
```rust
            let mut pictures: Vec<&[Track]> = s
                .drones()
                .iter()
                .map(|d| d.brain.perception().tracks())
                .collect();
            pictures.push(s.operator_picture());
            for tracks in pictures {
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
        assert_eq!(digests(&mut seeking, 1000), digests(&mut direct, 1000));
    }
```
insert:
```rust
    fn custody_sim(seed: u64) -> Sim {
        Sim::new(Arc::new(crate::testworld::crossing_bundle()), seed)
    }

    #[test]
    fn custody_decisions_do_not_depend_on_iteration_order() {
        let mut forward = custody_sim(3);
        let mut reversed = custody_sim(3);
        reversed.decide_reversed = true;
        for _ in 0..1200 {
            forward.step();
            reversed.step();
        }
        assert!(forward.drones().iter().any(|d| d.record.slot.is_some()));
        assert_eq!(forward.state, reversed.state);
    }

    #[test]
    fn a_custody_world_resumes_identically_from_a_snapshot() {
        let mut a = custody_sim(6);
        for _ in 0..900 {
            a.step();
        }
        let snap = a.snapshot();
        let rest_a = digests(&mut a, 600);
        let mut b = custody_sim(6);
        b.load_snapshot(&snap).unwrap();
        assert_eq!(digests(&mut b, 600), rest_a);
    }

    #[test]
    fn the_drone_query_carries_the_decision_record() {
        let mut s = custody_sim(1);
        for _ in 0..600 {
            s.step();
        }
        let custodian = s
            .drones()
            .iter()
            .find(|d| d.record.slot.is_some())
            .expect("someone holds a slot after a minute")
            .id;
        let json = serde_json::to_value(s.drone_info(custodian).unwrap()).unwrap();
        let record = &json["record"];
        assert!(matches!(
            record["activity"].as_str(),
            Some("Custody" | "Handover")
        ));
        assert!(record["slot"]["track"]["origin"].is_u64());
        let alternatives = record["alternatives"].as_array().unwrap();
        assert!((1..=3).contains(&alternatives.len()));
        let hold = &alternatives[0]["Hold"];
        for key in ["priority", "visibility", "travel", "continuity", "score"] {
            assert!(hold[key].is_f64(), "{key} in {hold}");
        }
        assert!(!record["claims"].as_array().unwrap().is_empty());
        assert!(record["nis"].is_f64());
        assert!(record["last_change_tick"].as_u64().unwrap() > 0);
        // A searcher explains its cell choice with the search breakdown.
        let searcher = s
            .drones()
            .iter()
            .find(|d| d.record.activity == skein_model::view::Activity::Search)
            .expect("someone searches")
            .id;
        let json = serde_json::to_value(s.drone_info(searcher).unwrap()).unwrap();
        let first = &json["record"]["alternatives"][0];
        assert!(
            first["Search"]["penalty"].is_f64() || first["Hold"].is_object(),
            "{first}"
        );
    }

    #[test]
    fn custody_transfers_are_counted_when_a_slot_changes_hands() {
        let mut s = custody_sim(1);
        let mut seen = 0;
        for _ in 0..3000 {
            s.step();
            seen += s
                .drones()
                .iter()
                .filter(|d| {
                    d.record.last_change_tick == s.tick()
                        && matches!(d.record.reason, Reason::Won { from: Some(_), .. })
                })
                .count() as u64;
        }
        assert_eq!(s.metrics().custody_transfers, seen);
        assert!(seen > 0, "custody changes hands in the crossing world");
    }
```

Create `crates/skein-engine/tests/crossing.rs`:
```rust
//! Crossing (spec §8.1): four vehicles meet at a junction under custody. Identity swaps where they
//! meet are counted and reported, not gated (global nearest neighbour swaps identities where
//! tracks meet; spec §6.10 names JPDA or multiple-hypothesis tracking as the upgrade). Printed for
//! the release note: `cargo test -p skein-engine --test crossing -- --nocapture`.

use skein_engine::sim::Sim;
use skein_engine::testworld::crossing_bundle;
use std::sync::Arc;

#[test]
fn identity_swaps_at_the_crossing_are_counted_and_reported() {
    let b = Arc::new(crossing_bundle());
    let (mut swaps, mut crowded, mut changes, mut custody) = (0, 0, 0, 0.0);
    let mut transfers = 0;
    let seeds = 10;
    for seed in 1..=seeds {
        let mut sim = Sim::new(Arc::clone(&b), seed);
        for _ in 0..sim.duration_ticks() {
            sim.step();
        }
        let e = sim.evaluation();
        swaps += e.swaps;
        crowded += e.crowded_swaps;
        changes += e.id_changes;
        custody += e.custody_fraction / seeds as f64;
        transfers += sim.metrics().custody_transfers;
        // The vehicles do meet: each seed has crowded ticks.
        assert!(
            e.vehicles.iter().any(|v| v.crowded_fraction > 0.0),
            "seed {seed}"
        );
    }
    println!(
        "crossing, {seeds} seeds × 4 vehicles × 600 s: custody {custody:.4}, identity changes \
         {changes}, swaps {swaps} ({crowded} with another vehicle within 100 m), custody \
         transfers {transfers}"
    );
    assert!(custody > 0.9, "custody {custody}");
}
```

In `crates/skein-cli/tests/cli.rs`, replace:
```rust
use skein_cli::{bench_los, digest_stream, load_bundle, read_inputs, run, write_test_world};
use skein_engine::testworld::{
    TestWorldFiles, straight_road_bundle, straight_road_files, test_ridges_bundle,
    test_ridges_files,
};
use std::path::{Path, PathBuf};
use std::sync::Arc;
```
with:
```rust
use skein_cli::{
    bench_los, digest_stream, load_bundle, read_inputs, run, test_worlds, write_test_world,
};
use skein_engine::testworld::{crossing_bundle, straight_road_bundle, test_ridges_bundle};
use std::path::{Path, PathBuf};
use std::sync::Arc;
```

In `crates/skein-cli/tests/cli.rs`, replace:
```rust
#[test]
fn committed_test_worlds_match_the_generator() {
    let worlds: [(&str, TestWorldFiles); 2] = [
        ("test-ridges", test_ridges_files()),
        ("straight-road", straight_road_files()),
    ];
    let dir = repo().join("scenarios");
    let read = |p: &str| std::fs::read_to_string(dir.join(p)).unwrap();
    for (name, f) in worlds {
        assert_eq!(
            read(&format!("{name}.json")),
            format!("{}\n", f.scenario_json)
```
with:
```rust
#[test]
fn committed_test_worlds_match_the_generator() {
    let dir = repo().join("scenarios");
    let read = |p: &str| std::fs::read_to_string(dir.join(p)).unwrap();
    for (name, f) in test_worlds() {
        assert_eq!(
            read(&format!("{name}.json")),
            format!("{}\n", f.scenario_json)
```

In `crates/skein-cli/tests/cli.rs`, after:
```rust
        load_bundle(&scenarios.join("straight-road.json")).unwrap(),
        straight_road_bundle()
    );
```
insert:
```rust
    assert_eq!(
        load_bundle(&scenarios.join("crossing.json")).unwrap(),
        crossing_bundle()
    );
```

In `crates/skein-cli/tests/cli.rs`, replace:
```rust
    let tmp = std::env::temp_dir().join("skein-cli-world");
    let _ = std::fs::remove_dir_all(&tmp);
    let written = write_test_world(&tmp).unwrap();
    assert_eq!(written.len(), 8);
    assert!(load_bundle(&tmp.join("test-ridges.json")).is_ok());
    assert!(load_bundle(&tmp.join("straight-road.json")).is_ok());
}
```
with:
```rust
    let tmp = std::env::temp_dir().join("skein-cli-world");
    let _ = std::fs::remove_dir_all(&tmp);
    let written = write_test_world(&tmp).unwrap();
    assert_eq!(written.len(), 12);
    for name in ["test-ridges", "straight-road", "crossing"] {
        assert!(
            load_bundle(&tmp.join(format!("{name}.json"))).is_ok(),
            "{name}"
        );
    }
}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine && cargo test -p skein-cli`
Expected: FAIL to compile. The errors are: no field `policy` on type `FleetSpec`; failed to resolve: use of undeclared type `Policy`; no field `custody_transfers` on type `Metrics`; unresolved imports `skein_engine::testworld::crossing_bundle`, `skein_cli::test_worlds`.

- [ ] **Step 3: Run custody brains in the tick loop and add the Crossing world**

In `crates/skein-engine/src/scenario.rs`, replace:
```rust
    pub custody: CustodyParams,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FleetSpec {
    pub count: u32,
    pub launch_center: Vec2,
    pub launch_radius: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
```
with:
```rust
    pub custody: CustodyParams,
}

/// The decision policy every drone of the fleet runs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Policy {
    /// M0: random waypoints inside the patrol area, reporting every track observed.
    #[default]
    Patrol,
    /// M1: search the mission areas and hold custody of tracks (spec §6.4–6.6).
    Custody,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FleetSpec {
    pub count: u32,
    pub launch_center: Vec2,
    pub launch_radius: f64,
    #[serde(default)]
    pub policy: Policy,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
use crate::channel::{ChannelModel, IdealChannel};
use crate::evaluator::{Evaluation, Evaluator, VehicleTruth};
use crate::kinematics::{self, Kinematics};
use crate::scenario::ScenarioBundle;
use crate::sensing::{self, SensingInput};
use crate::vehicles::{self, VehicleState};
use crate::{DT, TICK_HZ};
use core::f64::consts::TAU;
use serde::{Deserialize, Serialize};
use skein_autonomy::{DroneAutonomy, FleetEntry, PatrolBrain, StationBrain, Track};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::{CellGrid, area_priority};
use skein_model::msg::{GROUND_STATION, Message, NodeId, OperatorInput, ScheduledInput};
use skein_model::rng::{self, AgentKey, Stream};
use skein_model::sensor::Detection;
use skein_model::view::{
    DecisionRecord, Intents, LocalView, MissionPublic, MotionCommand, NavState, PublicMap,
    StationIntents, StationView,
};
use std::collections::BTreeMap;
use std::sync::Arc;

/// The decision policy running on a drone. New policies (M1 custody, M5 baselines) are new variants.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum DroneBrain {
    Patrol(PatrolBrain),
}

impl DroneBrain {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents) {
        match self {
            Self::Patrol(b) => b.decide(view, out),
        }
    }
}
```
with:
```rust
use crate::channel::{ChannelModel, IdealChannel};
use crate::evaluator::{Evaluation, Evaluator, VehicleTruth};
use crate::kinematics::{self, Kinematics};
use crate::scenario::{Policy, ScenarioBundle};
use crate::sensing::{self, SensingInput};
use crate::vehicles::{self, VehicleState};
use crate::{DT, TICK_HZ};
use core::f64::consts::TAU;
use serde::{Deserialize, Serialize};
use skein_autonomy::{CustodyBrain, DroneAutonomy, FleetEntry, PatrolBrain, StationBrain, Track};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::{CellGrid, area_priority};
use skein_model::msg::{GROUND_STATION, Message, NodeId, OperatorInput, ScheduledInput};
use skein_model::rng::{self, AgentKey, Stream};
use skein_model::sensor::Detection;
use skein_model::view::{
    DecisionRecord, Intents, LocalView, MissionPublic, MotionCommand, NavState, PublicMap, Reason,
    StationIntents, StationView,
};
use std::collections::BTreeMap;
use std::sync::Arc;

/// The decision policy running on a drone. New policies (M5 baselines) are new variants.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum DroneBrain {
    Patrol(PatrolBrain),
    Custody(CustodyBrain),
}

impl DroneBrain {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents) {
        match self {
            Self::Patrol(b) => b.decide(view, out),
            Self::Custody(b) => b.decide(view, out),
        }
    }

    /// The drone's tracks and fusion state.
    pub fn perception(&self) -> &skein_autonomy::Perception {
        match self {
            Self::Patrol(b) => b.perception(),
            Self::Custody(b) => b.perception(),
        }
    }

    pub fn custody(&self) -> Option<&CustodyBrain> {
        match self {
            Self::Patrol(_) => None,
            Self::Custody(b) => Some(b),
        }
    }
}
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
    /// Messages and bytes sent by each node; index = node id (0 is the ground station).
    pub sent_by_node: Vec<u64>,
    pub bytes_by_node: Vec<u64>,
```
insert:
```rust
    /// Custody slots that changed hands: a drone won a slot another drone held (spec §6.6).
    pub custody_transfers: u64,
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
                        pos,
                        vel: Vec3::ZERO,
                    },
                    brain: DroneBrain::Patrol(PatrolBrain::new(sc.patrol)),
                    command: None,
                    record: DecisionRecord::default(),
                    rng_key: AgentKey::derive(seed, id),
```
with:
```rust
                        pos,
                        vel: Vec3::ZERO,
                    },
                    brain: match sc.fleet.policy {
                        Policy::Patrol => DroneBrain::Patrol(PatrolBrain::new(sc.patrol)),
                        Policy::Custody => DroneBrain::Custody(CustodyBrain::new(&grid)),
                    },
                    command: None,
                    record: DecisionRecord::default(),
                    rng_key: AgentKey::derive(seed, id),
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
        // 6. Apply every drone's intents together.
        for (d, out) in st.drones.iter_mut().zip(self.intents.iter_mut()) {
            d.command = out.motion;
```
insert:
```rust
            if out.record.last_change_tick == t
                && matches!(out.record.reason, Reason::Won { from: Some(_), .. })
            {
                st.metrics.custody_transfers += 1;
            }
```

In `crates/skein-engine/src/testworld.rs`, replace:
```rust
//! - `straight-road`: a flat 4 × 1 km strip with one straight 3.6 km road along its middle, one
//!   vehicle and three drones patrolling the strip: the setting for the NEES consistency check
//!   (spec §13) and fusion behaviour tests. The vehicle turns back at each dead end.

use crate::scenario::{FleetSpec, SCENARIO_FORMAT, Scenario, ScenarioBundle, VehicleSpec};
use core::f64::consts::TAU;
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
```
with:
```rust
//! - `straight-road`: a flat 4 × 1 km strip with one straight 3.6 km road along its middle, one
//!   vehicle and three drones patrolling the strip: the setting for the NEES consistency check
//!   (spec §13) and fusion behaviour tests. The vehicle turns back at each dead end.
//! - `crossing`: a flat 3 km square with two roads crossing at its center, four vehicles and six
//!   custody drones: identity swaps where vehicles meet (spec §8.1).

use crate::scenario::{FleetSpec, Policy, SCENARIO_FORMAT, Scenario, ScenarioBundle, VehicleSpec};
use core::f64::consts::TAU;
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
```

In `crates/skein-engine/src/testworld.rs`, after:
```rust
            count: 8,
            launch_center: center,
            launch_radius: 200.0,
```
insert:
```rust
            policy: Policy::Patrol,
```

In `crates/skein-engine/src/testworld.rs`, after:
```rust
            count: 3,
            launch_center: center,
            launch_radius: 100.0,
```
insert:
```rust
            policy: Policy::Patrol,
```

In `crates/skein-engine/src/testworld.rs`, after:
```rust
pub fn straight_road_bundle() -> ScenarioBundle {
    bundle(&straight_road_files())
}
```
insert:
```rust

pub const CROSSING_NAME: &str = "crossing";
const CROSSING_SIDE: u32 = 151;
const CROSSING_CELL: f64 = 20.0;
const CROSSING_GROUND_M: f64 = 400.0;

/// `crossing` (spec §8.1): a flat 3 km square with two straight roads crossing at its center, four
/// vehicles choosing a branch at random at the junction and turning back at the ends, and six
/// drones holding custody. Identity swaps where vehicles meet are counted and reported.
pub fn crossing_files() -> TestWorldFiles {
    let header = TerrainHeader {
        format: TERRAIN_FORMAT.to_owned(),
        name: CROSSING_NAME.to_owned(),
        cols: CROSSING_SIDE,
        rows: CROSSING_SIDE,
        cell_m: CROSSING_CELL,
        height_scale_m: SCALE,
        height_offset_m: CROSSING_GROUND_M,
        heights: "height.u16".to_owned(),
        provenance: Some(serde_json::json!({ "generator": "skein_engine::testworld" })),
    };
    let heights_m = vec![CROSSING_GROUND_M; (CROSSING_SIDE * CROSSING_SIDE) as usize];
    let c = Vec2::new(1500.0, 1500.0);
    let ends = [
        Vec2::new(200.0, 1500.0),
        Vec2::new(2800.0, 1500.0),
        Vec2::new(1500.0, 200.0),
        Vec2::new(1500.0, 2800.0),
    ];
    let mut nodes = vec![c];
    nodes.extend(ends);
    let roads = RoadGraph::from_parts(
        nodes,
        (0..4)
            .map(|k| (0, k + 1, RoadClass::Local, line(c, ends[k as usize])))
            .collect(),
    )
    .expect("the crossing roads are valid");
    let scenario = Scenario {
        format: SCENARIO_FORMAT.to_owned(),
        name: "Crossing".to_owned(),
        terrain: "tiles/crossing/tile.json".to_owned(),
        roads: "tiles/crossing/roads.json".to_owned(),
        duration_s: 600.0,
        ground_station: c,
        fleet: FleetSpec {
            count: 6,
            launch_center: c,
            launch_radius: 200.0,
            policy: Policy::Custody,
        },
        vehicles: VehicleSpec {
            count: 4,
            start_edges: Vec::new(),
        },
        patrol: PatrolArea {
            center: c,
            radius: 1200.0,
        },
        areas: Vec::new(),
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
        terrain_header_json: serde_json::to_string_pretty(&header).expect("header serializes"),
        heights: encode_heights(&heights_m, CROSSING_GROUND_M, SCALE),
        roads_json: roads.to_json(),
    }
}

pub fn crossing_bundle() -> ScenarioBundle {
    bundle(&crossing_files())
}
```

In `crates/skein-cli/src/lib.rs`, replace:
```rust
use skein_engine::evaluator::Evaluation;
use skein_engine::scenario::{Scenario, ScenarioBundle, ScenarioError};
use skein_engine::sim::{Metrics, Sim};
use skein_engine::testworld::{TestWorldFiles, straight_road_files, test_ridges_files};
use skein_model::geom::Vec2;
use skein_model::msg::ScheduledInput;
use skein_model::rng::{Stream, draw, unit};
```
with:
```rust
use skein_engine::evaluator::Evaluation;
use skein_engine::scenario::{Scenario, ScenarioBundle, ScenarioError};
use skein_engine::sim::{Metrics, Sim};
use skein_engine::testworld::{
    TestWorldFiles, crossing_files, straight_road_files, test_ridges_files,
};
use skein_model::geom::Vec2;
use skein_model::msg::ScheduledInput;
use skein_model::rng::{Stream, draw, unit};
```

In `crates/skein-cli/src/lib.rs`, replace:
```rust
    }
}

/// Write the synthetic test worlds into `scenarios_dir` (normally the repository's `scenarios/`).
pub fn write_test_world(scenarios_dir: &Path) -> Result<Vec<PathBuf>, CliError> {
    let mut written = write_world(scenarios_dir, "test-ridges", &test_ridges_files())?;
    written.extend(write_world(
        scenarios_dir,
        "straight-road",
        &straight_road_files(),
    )?);
    Ok(written)
}
```
with:
```rust
    }
}

/// Every generated world: its name and files.
pub fn test_worlds() -> [(&'static str, TestWorldFiles); 3] {
    [
        ("test-ridges", test_ridges_files()),
        ("straight-road", straight_road_files()),
        ("crossing", crossing_files()),
    ]
}

/// Write the synthetic test worlds into `scenarios_dir` (normally the repository's `scenarios/`).
pub fn write_test_world(scenarios_dir: &Path) -> Result<Vec<PathBuf>, CliError> {
    let mut written = Vec::new();
    for (name, files) in test_worlds() {
        written.extend(write_world(scenarios_dir, name, &files)?);
    }
    Ok(written)
}
```

Create `scenarios/inputs/crossing-parity.json`:
```json
[
  { "tick": 700, "input": { "SetPatrolArea": { "center": { "e": 1500.0, "n": 1500.0 }, "radius": 1000.0 } } }
]
```

In `tools/metrics/cases.txt`, after:
```text
test-ridges scenarios/test-ridges.json 1
straight-road scenarios/straight-road.json 1
valley-watch-m0 scenarios/valley-watch-m0.json 1
```
insert:
```text
crossing scenarios/crossing.json 1
```

In `tools/parity/cases.txt`, after:
```text
test-ridges scenarios/test-ridges.json 7 6000 scenarios/inputs/test-ridges-parity.json
straight-road scenarios/straight-road.json 3 6000 scenarios/inputs/straight-road-parity.json
valley-watch-m0 scenarios/valley-watch-m0.json 1 12000 scenarios/inputs/valley-watch-m0-parity.json
```
insert:
```text
crossing scenarios/crossing.json 3 6000 scenarios/inputs/crossing-parity.json
```

- [ ] **Step 4: Generate the Crossing world and run the tests**

```bash
cargo run --release -p skein-cli -- gen-test-tile --out scenarios
cargo test -p skein-engine && cargo test -p skein-cli
cargo test --release -p skein-engine --test crossing -- --nocapture
```

Expected: `gen-test-tile` also writes `scenarios/crossing.json` and `scenarios/tiles/crossing/`. The tests pass, including:
- `the_fleet_policy_defaults_to_patrol_and_reads_custody`
- `custody_decisions_do_not_depend_on_iteration_order`
- `a_custody_world_resumes_identically_from_a_snapshot`
- `the_drone_query_carries_the_decision_record`
- `custody_transfers_are_counted_when_a_slot_changes_hands`
- `identity_swaps_at_the_crossing_are_counted_and_reported`

The Crossing test prints exactly:
```text
crossing, 10 seeds × 4 vehicles × 600 s: custody 0.9822, identity changes 373, swaps 318 (318 with another vehicle within 100 m), custody transfers 132
```

- [ ] **Step 5: Regenerate the metrics, lint, check parity**

```bash
bash tools/metrics/summaries.sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
```

Expected: every command passes, with four `parity ok` lines, the fourth being Crossing.
- `docs/metrics/crossing.json` is new. Seed 1: custody 0.9787916666666666, identity changes 50, swaps 39 (39 crowded), and `metrics.custody_transfers` 15.
- The other summaries change only `final_digest` and gain `custody_transfers: 0`, because patrol brains never transfer custody.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-engine/src/scenario.rs crates/skein-engine/src/sim.rs \
  crates/skein-engine/src/testworld.rs crates/skein-engine/tests/crossing.rs \
  crates/skein-cli/src/lib.rs crates/skein-cli/tests/cli.rs scenarios/crossing.json \
  scenarios/inputs/crossing-parity.json scenarios/straight-road.json scenarios/test-ridges.json \
  scenarios/tiles/crossing/height.u16 scenarios/tiles/crossing/roads.json \
  scenarios/tiles/crossing/tile.json tools/metrics/cases.txt tools/parity/cases.txt \
  docs/metrics/crossing.json docs/metrics/straight-road.json docs/metrics/test-ridges.json \
  docs/metrics/valley-watch-m0.json
git commit -m "feat(engine): run custody brains in the tick loop and add the crossing world"
```

---


### Task 10: The Ridge Handoff world, its 100-seed check and the tall-ridge diagnostic

**Files:**
- Create: `crates/skein-engine/src/handoff.rs`
- Modify: `crates/skein-engine/src/lib.rs`
- Modify: `crates/skein-engine/src/testworld.rs`
- Modify: `crates/skein-cli/src/lib.rs`
- Modify: `crates/skein-cli/src/main.rs`
- Modify: `crates/skein-cli/tests/cli.rs`
- Create: `scenarios/inputs/ridge-handoff-parity.json`
- Create: `scenarios/ridge-handoff.json` (generated)
- Create: `scenarios/tiles/ridge-handoff/height.u16` (generated)
- Create: `scenarios/tiles/ridge-handoff/roads.json` (generated)
- Create: `scenarios/tiles/ridge-handoff/tile.json` (generated)
- Modify: `tools/metrics/cases.txt`
- Modify: `tools/parity/cases.txt`
- Modify: `.github/workflows/ci.yml`
- Create: `docs/metrics/ridge-handoff.json` (generated)
- Modify: `docs/specs/2026-09-24-skein-design.md`

**Interfaces:**
- Consumes: `Sim::{new, step, tick, drones, drone, vehicles, duration_ticks}`, `DroneBrain::custody`, `CustodyBrain::slot` (Tasks 8, 9), `observe::Planner::{new, stay, ring_points}` and `ObsPoint::sensor` (Task 6), `vehicles::pose`, `observable`, and `test_worlds()` (Task 9).
- Produces:
  - `testworld::{RIDGE_HANDOFF_NAME, RIDGE_CREST_E = 2000, RIDGE_HEIGHT_M = 150, RIDGE_ROAD_N = 1000}`.
  - `testworld::{ridge_handoff_files(), ridge_handoff_bundle()}` build the committed 150 m world.
  - `testworld::{ridge_handoff_files_with(ridge_m), ridge_handoff_bundle_with(ridge_m)}` build the same world with any ridge height.
  - `handoff::{APPROACH_M = 300, EXIT_M = 400}`.
  - `handoff::Crossing { seed, window: Option<(u64, u64)>, infeasible_ticks, missed_ticks, custodians }` with `lost_ticks()`, `success()` and `handoff()`.
  - `handoff::feasible(planner, sensor, terrain, ground: Vec2, stays: impl IntoIterator<Item = Vec3>) -> bool`.
  - `handoff::ridge_crossing(bundle, seed) -> Crossing`.
  - `handoff::HandoffSummary { seeds, crossings, successes, handoffs, handoffs_in_time, no_crossing, failed_infeasible, failed_missed, infeasible_ticks, missed_ticks, success_fraction, failures }` with `of(crossings)`.
  - `skein_cli::handoff(bundle, first, seeds) -> HandoffSummary`, which runs seeds in parallel threads and returns them in seed order.
  - `skein_cli::ridge_world(height_m) -> Result<ScenarioBundle, CliError>`, which accepts heights in (0, 1000] m.
  - `skein handoff (--scenario FILE | --ridge-height M) [--seeds N] [--first N] [--min F]`, which exits non-zero below `--min` (default 0.95).
  - `test_worlds()` now has 4 entries.
  - Spec §8.1 and §13 carry the continuous-view criterion.

**The criterion** (OWNER DECISION 4). The held vehicle must stay in some custodian's view from 300 m before the crest to 400 m past it, in at least 95 % of 100 seeds. The 150 m world is the CI gate. How many seeds hand custody over, and a tall-ridge diagnostic, are printed beside it and not gated. This task also amends spec §8.1 and §13 to that wording. They read "new custodian in position before line of sight is lost", which is the mechanism this criterion checks the outcome of.

**The world.** The `ridge-handoff` world is generated like the other test worlds:
- a 4 × 2 km tile of flat 500 m ground, split north–south by a ridge;
- the ridge has a cosine profile, rises 150 m and is 1.8 km wide at its foot, with its crest at e = 2,000 m;
- one road runs west to east over the crest at n = 1,000 m, and one vehicle starts on its western half (`start_edges`);
- five custody drones launch on the crest and search both valleys;
- the scenario runs 400 s.

Two mission areas, "West valley" and "East valley", cover the two slopes. A custodian in one valley loses sight of the vehicle soon after it passes the crest. Either the custodian follows it over, or a drone beyond the ridge takes over. The generator takes the ridge height as a parameter. Only the 150 m world is written to `scenarios/`; the diagnostic builds taller ones in memory.

**The metric** is evaluator code: it reads truth and feeds nothing back.
- The window opens when the vehicle, while some drone holds it, crosses the line 300 m before the crest heading toward it. It closes 400 m past the crest.
- A custodian is any drone holding or handing over the slot.
- The crossing succeeds when, on every tick of the window, some custodian's sensor can observe the vehicle (`observable`: field of regard and terrain line of sight).
- The summary counts the seeds in which custody changed hands inside the window (`handoffs`), and how many of those stayed in sight (`handoffs_in_time`).

**The diagnostic** tells terrain limits from algorithm misses. Every lost tick (no custodian observes the vehicle) is classified:
- *infeasible* when no observation point the planner may choose could observe the vehicle. That set is the ring points around the vehicle's true position (both radii, all 8 bearings, the three observation altitudes held in the 120–400 m band), plus every drone's own position as a "stay" candidate.
- *missed* otherwise.

It judges with the real sensor, not the planning margin. The candidates come from the planner itself (`Planner::ring_points`, `Planner::stay`), so the diagnostic and the planner cannot drift apart. "Missed" means the terrain did not forbid a view. It does not mean a drone could have reached that point in time.

The summary reports two things:
- failed crossings whose lost ticks were all infeasible (`failed_infeasible`), against those with any missed tick (`failed_missed`);
- total infeasible and missed ticks.

Each entry in `failures` carries its own counts.

Measured in the prototype:
- *The 150 m gate:* seeds 1–300 all succeeded.
- *Planning margin:* margins of 0°, 1° and 2° gave 287, 299 and 299 of 300.
- *Flight model:* M0's heading-rate flight gave at best 283 of 300.
- *Taller ridges:* see OWNER DECISION 4. At 350 m, 97 of 100 seeds succeed. All 3 failures are misses (140 missed ticks, 0 infeasible), each a lone custodian that dropped out of view while flying to a lower point near the crest.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-engine/src/handoff.rs`:
```rust
//! The Ridge Handoff check.

use crate::sim::Sim;
use skein_autonomy::observe::Planner;
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::NodeId;
use skein_model::params::SensorParams;
use skein_model::terrain::Terrain;
use std::sync::Arc;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::ridge_handoff_bundle;
    use skein_model::params::{CustodyParams, DroneParams};

    #[test]
    fn custody_crosses_the_ridge_in_sight() {
        let b = Arc::new(ridge_handoff_bundle());
        let s = HandoffSummary::of((1..=10).map(|seed| ridge_crossing(&b, seed)));
        assert_eq!(s.successes, 10, "{:?}", s.failures);
        assert!(s.handoffs >= 3, "only {} handoffs", s.handoffs);
        assert_eq!(s.handoffs_in_time, s.handoffs);
        assert_eq!((s.infeasible_ticks, s.missed_ticks), (0, 0));
    }

    #[test]
    fn the_summary_counts_failures_and_missing_crossings() {
        let c = |seed, window, infeasible_ticks, missed_ticks, custodians: &[NodeId]| Crossing {
            seed,
            window,
            infeasible_ticks,
            missed_ticks,
            custodians: custodians.to_vec(),
        };
        let s = HandoffSummary::of([
            c(1, Some((10, 20)), 0, 0, &[1, 2]),
            c(2, Some((10, 20)), 3, 0, &[1, 2]),
            c(3, None, 0, 0, &[]),
            c(4, Some((10, 20)), 0, 0, &[4]),
            c(5, Some((10, 20)), 2, 5, &[4]),
        ]);
        assert_eq!(
            (
                s.seeds,
                s.crossings,
                s.successes,
                s.handoffs,
                s.handoffs_in_time
            ),
            (5, 4, 2, 2, 1)
        );
        assert_eq!((s.no_crossing, s.success_fraction), (1, 0.4));
        assert_eq!((s.failed_infeasible, s.failed_missed), (1, 1));
        assert_eq!((s.infeasible_ticks, s.missed_ticks), (5, 5));
        assert_eq!(
            s.failures.iter().map(|f| f.seed).collect::<Vec<_>>(),
            vec![2, 3, 5]
        );
    }

    /// Flat ground at 500 m with a pit 600 m deep and 200 m across at (1500, 1500).
    fn pit() -> Terrain {
        let (n, cell) = (301u32, 10.0);
        let mut h = vec![1100.0; (n * n) as usize];
        for r in 140..=160 {
            for c in 140..=160 {
                h[(r * n + c) as usize] = 500.0;
            }
        }
        Terrain::from_heights("pit", n, n, cell, h).unwrap()
    }

    #[test]
    fn a_vehicle_the_terrain_hides_from_every_allowed_point_is_infeasible() {
        let t = pit();
        let (d, s, c) = (
            DroneParams::default(),
            SensorParams::default(),
            CustodyParams::default(),
        );
        let planner = Planner::new(&d, &s, &c, &t);
        let bottom = Vec2::new(1500.0, 1500.0);
        // No ring point sees into the pit from 350 or 700 m away.
        assert!(!feasible(&planner, &s, &t, bottom, []));
        // A drone hovering over the pit could.
        assert!(feasible(
            &planner,
            &s,
            &t,
            bottom,
            [Vec3::new(1500.0, 1500.0, 800.0)]
        ));
        // On the plateau the rings see it.
        assert!(feasible(&planner, &s, &t, Vec2::new(500.0, 500.0), []));
    }
}
```

In `crates/skein-engine/src/lib.rs`, after:
```rust
pub mod channel;
pub mod evaluator;
pub mod frame;
```
insert:
```rust
pub mod handoff;
```

In `crates/skein-cli/tests/cli.rs`, replace:
```rust
use skein_cli::{
    bench_los, digest_stream, load_bundle, read_inputs, run, test_worlds, write_test_world,
};
use skein_engine::testworld::{crossing_bundle, straight_road_bundle, test_ridges_bundle};
use std::path::{Path, PathBuf};
use std::sync::Arc;
```
with:
```rust
use skein_cli::{
    bench_los, digest_stream, handoff, load_bundle, read_inputs, ridge_world, run, test_worlds,
    write_test_world,
};
use skein_engine::testworld::{
    crossing_bundle, ridge_handoff_bundle, straight_road_bundle, test_ridges_bundle,
};
use std::path::{Path, PathBuf};
use std::sync::Arc;
```

In `crates/skein-cli/tests/cli.rs`, after:
```rust
        load_bundle(&scenarios.join("crossing.json")).unwrap(),
        crossing_bundle()
    );
```
insert:
```rust
    assert_eq!(
        load_bundle(&scenarios.join("ridge-handoff.json")).unwrap(),
        ridge_handoff_bundle()
    );
```

In `crates/skein-cli/tests/cli.rs`, replace:
```rust
    let tmp = std::env::temp_dir().join("skein-cli-world");
    let _ = std::fs::remove_dir_all(&tmp);
    let written = write_test_world(&tmp).unwrap();
    assert_eq!(written.len(), 12);
    for name in ["test-ridges", "straight-road", "crossing"] {
        assert!(
            load_bundle(&tmp.join(format!("{name}.json"))).is_ok(),
            "{name}"
        );
    }
}
```
with:
```rust
    let tmp = std::env::temp_dir().join("skein-cli-world");
    let _ = std::fs::remove_dir_all(&tmp);
    let written = write_test_world(&tmp).unwrap();
    assert_eq!(written.len(), 16);
    for name in ["test-ridges", "straight-road", "ridge-handoff", "crossing"] {
        assert!(
            load_bundle(&tmp.join(format!("{name}.json"))).is_ok(),
            "{name}"
        );
    }
}

#[test]
fn the_ridge_handoff_check_reports_every_seed() {
    let s = handoff(&Arc::new(ridge_handoff_bundle()), 1, 4);
    assert_eq!(
        (s.seeds, s.crossings, s.successes, s.no_crossing),
        (4, 4, 4, 0)
    );
    assert_eq!(s.success_fraction, 1.0);
    assert!(s.failures.is_empty());
}

#[test]
fn the_tall_ridge_diagnostic_classifies_every_lost_tick() {
    assert_eq!(ridge_world(150.0).unwrap(), ridge_handoff_bundle());
    assert!(ridge_world(0.0).is_err() && ridge_world(f64::NAN).is_err());
    // Seeds 5 and 6 on a 350 m ridge include a crossing in which the vehicle is lost.
    let s = handoff(&Arc::new(ridge_world(350.0).unwrap()), 5, 2);
    assert_eq!((s.seeds, s.crossings), (2, 2));
    assert!(s.successes < s.crossings, "{s:?}");
    assert_eq!(
        s.failed_infeasible + s.failed_missed,
        s.crossings - s.successes
    );
    let lost: u64 = s.failures.iter().map(|c| c.lost_ticks()).sum();
    assert!(lost > 0);
    assert_eq!(s.infeasible_ticks + s.missed_ticks, lost);
}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine handoff && cargo test -p skein-cli --test cli ridge`
Expected: FAIL to compile. The errors are:
- in `skein-engine`:
  - failed to resolve: use of undeclared type `HandoffSummary`;
  - cannot find function `ridge_crossing` in this scope;
  - cannot find function `feasible` in this scope;
  - cannot find struct, variant or union type `Crossing` in this scope;
  - unresolved import `crate::testworld::ridge_handoff_bundle`;
- in the CLI tests:
  - unresolved imports `skein_cli::handoff`, `skein_cli::ridge_world`;
  - unresolved import `skein_engine::testworld::ridge_handoff_bundle`.

- [ ] **Step 3: Implement the world, the check, the diagnostic and the command; amend the spec**

Replace the contents of `crates/skein-engine/src/handoff.rs` with:
```rust
//! The Ridge Handoff check (spec §8.1, §13): when a held vehicle crosses the ridge, does it stay in
//! some custodian's view? Evaluator code: it reads truth (the vehicle's position, every drone's
//! position and brain) and feeds nothing back.
//!
//! The crossing window opens when the vehicle, held by some drone, passes `APPROACH_M` before the
//! crest heading toward it, and closes when it is `EXIT_M` past the crest. A custodian is a drone
//! holding or handing over a slot (the world has one vehicle). The crossing succeeds when at every
//! tick of the window some custodian's sensor can observe the vehicle (field of regard and terrain
//! line of sight, `skein_model::sensor::observable`): whenever the custodian of the moment loses
//! line of sight, the next one is already in position.
//!
//! Every tick the vehicle is lost is classified, so terrain limits can be told from algorithm
//! misses. It is *infeasible* when no observation point the planner may choose could observe the
//! vehicle: the ring points around its true position at every bearing and observation altitude,
//! and every drone's own position. It is *missed* when some such point could have, but no
//! custodian was at one. Missed does not mean reachable in time: only that terrain did not forbid
//! it.

use crate::scenario::ScenarioBundle;
use crate::sim::Sim;
use crate::testworld::RIDGE_CREST_E;
use crate::vehicles;
use serde::Serialize;
use skein_autonomy::observe::Planner;
use skein_model::geom::{Vec2, Vec3};
use skein_model::msg::NodeId;
use skein_model::params::SensorParams;
use skein_model::sensor::observable;
use skein_model::terrain::Terrain;
use std::sync::Arc;

/// The window opens this far before the crest, m.
pub const APPROACH_M: f64 = 300.0;
/// ... and closes this far past it, m.
pub const EXIT_M: f64 = 400.0;

/// One seed's crossing.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Crossing {
    pub seed: u64,
    /// Tick the window opened and closed; `None` if no held crossing happened in the scenario.
    pub window: Option<(u64, u64)>,
    /// Ticks in the window on which no custodian observed the vehicle and no allowed observation
    /// point could have: the terrain hid it.
    pub infeasible_ticks: u64,
    /// Ticks in the window on which no custodian observed the vehicle although some allowed
    /// observation point could have.
    pub missed_ticks: u64,
    /// Drones that held the vehicle during the window, in the order they first held it.
    pub custodians: Vec<NodeId>,
}

impl Crossing {
    /// Ticks in the window on which no custodian observed the vehicle.
    pub fn lost_ticks(&self) -> u64 {
        self.infeasible_ticks + self.missed_ticks
    }

    pub fn success(&self) -> bool {
        self.window.is_some() && self.lost_ticks() == 0
    }

    /// Whether custody passed from one drone to another during the window.
    pub fn handoff(&self) -> bool {
        self.custodians.len() > 1
    }
}

/// Drones holding or handing over a slot.
fn custodians(sim: &Sim) -> Vec<NodeId> {
    sim.drones()
        .iter()
        .filter(|d| d.brain.custody().is_some_and(|b| b.slot().is_some()))
        .map(|d| d.id)
        .collect()
}

/// Whether some observation point the planner may choose could observe a vehicle at `ground`:
/// a ring point around it, or one of `stays` (drones' own positions). Uses the real sensor, not
/// the planning margin.
pub fn feasible(
    planner: &Planner<'_>,
    sensor: &SensorParams,
    terrain: &Terrain,
    ground: Vec2,
    stays: impl IntoIterator<Item = Vec3>,
) -> bool {
    let sees = |p: skein_autonomy::observe::ObsPoint| {
        observable(sensor, terrain, p.sensor(terrain), ground).is_some()
    };
    planner.ring_points(ground).into_iter().any(sees)
        || stays.into_iter().any(|here| sees(planner.stay(here)))
}

/// Run `seed` until the first held crossing of the ridge has finished, or the scenario ends.
pub fn ridge_crossing(bundle: &Arc<ScenarioBundle>, seed: u64) -> Crossing {
    let mut sim = Sim::new(Arc::clone(bundle), seed);
    let b = Arc::clone(bundle);
    let sc = &b.scenario;
    let planner = Planner::new(&sc.drone, &sc.sensor, &sc.custody, &b.terrain);
    let mut out = Crossing {
        seed,
        window: None,
        infeasible_ticks: 0,
        missed_ticks: 0,
        custodians: Vec::new(),
    };
    let mut open: Option<(u64, f64)> = None;
    let mut before = f64::NAN;
    for _ in 0..sim.duration_ticks() {
        sim.step();
        let v = &sim.vehicles()[0];
        let e = vehicles::pose(v, &b.roads, &b.terrain).0.e;
        let x = e - RIDGE_CREST_E;
        match open {
            None => {
                // Crossing the approach line toward the crest, from either side.
                let entered = (before < -APPROACH_M && x >= -APPROACH_M)
                    || (before > APPROACH_M && x <= APPROACH_M);
                let held = custodians(&sim);
                if entered && !held.is_empty() {
                    open = Some((sim.tick(), -x.signum()));
                    out.custodians = held;
                }
            }
            Some((start, heading)) => {
                let ground = vehicles::pose(v, &b.roads, &b.terrain).0.horiz();
                let held = custodians(&sim);
                for id in &held {
                    if !out.custodians.contains(id) {
                        out.custodians.push(*id);
                    }
                }
                let seen = held.iter().any(|&id| {
                    let d = sim.drone(id).expect("custodians are drones");
                    observable(&sc.sensor, &b.terrain, d.kin.pos, ground).is_some()
                });
                if !seen {
                    let stays = sim.drones().iter().map(|d| d.kin.pos);
                    if feasible(&planner, &sc.sensor, &b.terrain, ground, stays) {
                        out.missed_ticks += 1;
                    } else {
                        out.infeasible_ticks += 1;
                    }
                }
                if x * heading >= EXIT_M {
                    out.window = Some((start, sim.tick()));
                    return out;
                }
            }
        }
        before = x;
    }
    out
}

/// The Ridge Handoff result over many seeds.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HandoffSummary {
    pub seeds: u64,
    /// Seeds with a held crossing.
    pub crossings: u64,
    pub successes: u64,
    /// Seeds in which custody passed from one drone to another during the crossing, and how many
    /// of those kept the vehicle in sight throughout.
    pub handoffs: u64,
    pub handoffs_in_time: u64,
    /// Seeds with no held crossing before the scenario ended (counted as failures).
    pub no_crossing: u64,
    /// Failed crossings whose lost ticks were all infeasible, and those with at least one missed
    /// tick.
    pub failed_infeasible: u64,
    pub failed_missed: u64,
    /// Lost ticks over all crossings, by class.
    pub infeasible_ticks: u64,
    pub missed_ticks: u64,
    pub success_fraction: f64,
    pub failures: Vec<Crossing>,
}

impl HandoffSummary {
    pub fn of(crossings: impl IntoIterator<Item = Crossing>) -> Self {
        let mut s = Self {
            seeds: 0,
            crossings: 0,
            successes: 0,
            handoffs: 0,
            handoffs_in_time: 0,
            no_crossing: 0,
            failed_infeasible: 0,
            failed_missed: 0,
            infeasible_ticks: 0,
            missed_ticks: 0,
            success_fraction: 0.0,
            failures: Vec::new(),
        };
        for c in crossings {
            s.seeds += 1;
            s.handoffs += u64::from(c.handoff());
            s.handoffs_in_time += u64::from(c.handoff() && c.success());
            s.infeasible_ticks += c.infeasible_ticks;
            s.missed_ticks += c.missed_ticks;
            if c.window.is_none() {
                s.no_crossing += 1;
            } else {
                s.crossings += 1;
                if c.missed_ticks > 0 {
                    s.failed_missed += 1;
                } else if c.infeasible_ticks > 0 {
                    s.failed_infeasible += 1;
                }
            }
            if c.success() {
                s.successes += 1;
            } else {
                s.failures.push(c);
            }
        }
        s.success_fraction = s.successes as f64 / s.seeds.max(1) as f64;
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::ridge_handoff_bundle;
    use skein_model::params::{CustodyParams, DroneParams};

    #[test]
    fn custody_crosses_the_ridge_in_sight() {
        let b = Arc::new(ridge_handoff_bundle());
        let s = HandoffSummary::of((1..=10).map(|seed| ridge_crossing(&b, seed)));
        assert_eq!(s.successes, 10, "{:?}", s.failures);
        assert!(s.handoffs >= 3, "only {} handoffs", s.handoffs);
        assert_eq!(s.handoffs_in_time, s.handoffs);
        assert_eq!((s.infeasible_ticks, s.missed_ticks), (0, 0));
    }

    #[test]
    fn the_summary_counts_failures_and_missing_crossings() {
        let c = |seed, window, infeasible_ticks, missed_ticks, custodians: &[NodeId]| Crossing {
            seed,
            window,
            infeasible_ticks,
            missed_ticks,
            custodians: custodians.to_vec(),
        };
        let s = HandoffSummary::of([
            c(1, Some((10, 20)), 0, 0, &[1, 2]),
            c(2, Some((10, 20)), 3, 0, &[1, 2]),
            c(3, None, 0, 0, &[]),
            c(4, Some((10, 20)), 0, 0, &[4]),
            c(5, Some((10, 20)), 2, 5, &[4]),
        ]);
        assert_eq!(
            (
                s.seeds,
                s.crossings,
                s.successes,
                s.handoffs,
                s.handoffs_in_time
            ),
            (5, 4, 2, 2, 1)
        );
        assert_eq!((s.no_crossing, s.success_fraction), (1, 0.4));
        assert_eq!((s.failed_infeasible, s.failed_missed), (1, 1));
        assert_eq!((s.infeasible_ticks, s.missed_ticks), (5, 5));
        assert_eq!(
            s.failures.iter().map(|f| f.seed).collect::<Vec<_>>(),
            vec![2, 3, 5]
        );
    }

    /// Flat ground at 500 m with a pit 600 m deep and 200 m across at (1500, 1500).
    fn pit() -> Terrain {
        let (n, cell) = (301u32, 10.0);
        let mut h = vec![1100.0; (n * n) as usize];
        for r in 140..=160 {
            for c in 140..=160 {
                h[(r * n + c) as usize] = 500.0;
            }
        }
        Terrain::from_heights("pit", n, n, cell, h).unwrap()
    }

    #[test]
    fn a_vehicle_the_terrain_hides_from_every_allowed_point_is_infeasible() {
        let t = pit();
        let (d, s, c) = (
            DroneParams::default(),
            SensorParams::default(),
            CustodyParams::default(),
        );
        let planner = Planner::new(&d, &s, &c, &t);
        let bottom = Vec2::new(1500.0, 1500.0);
        // No ring point sees into the pit from 350 or 700 m away.
        assert!(!feasible(&planner, &s, &t, bottom, []));
        // A drone hovering over the pit could.
        assert!(feasible(
            &planner,
            &s,
            &t,
            bottom,
            [Vec3::new(1500.0, 1500.0, 800.0)]
        ));
        // On the plateau the rings see it.
        assert!(feasible(&planner, &s, &t, Vec2::new(500.0, 500.0), []));
    }
}
```

In `crates/skein-engine/src/testworld.rs`, replace:
```rust
//! - `straight-road`: a flat 4 × 1 km strip with one straight 3.6 km road along its middle, one
//!   vehicle and three drones patrolling the strip: the setting for the NEES consistency check
//!   (spec §13) and fusion behaviour tests. The vehicle turns back at each dead end.
//! - `crossing`: a flat 3 km square with two roads crossing at its center, four vehicles and six
//!   custody drones: identity swaps where vehicles meet (spec §8.1).

use crate::scenario::{FleetSpec, Policy, SCENARIO_FORMAT, Scenario, ScenarioBundle, VehicleSpec};
use core::f64::consts::TAU;
use skein_model::geom::Vec2;
use skein_model::msg::PatrolArea;
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::roads::{RoadClass, RoadGraph};
```
with:
```rust
//! - `straight-road`: a flat 4 × 1 km strip with one straight 3.6 km road along its middle, one
//!   vehicle and three drones patrolling the strip: the setting for the NEES consistency check
//!   (spec §13) and fusion behaviour tests. The vehicle turns back at each dead end.
//! - `ridge-handoff`: a 4 × 2 km tile split by a ridge 150 m high that one road crosses, one
//!   vehicle and five custody drones: custody must stay in sight across the ridge (spec §8.1).
//! - `crossing`: a flat 3 km square with two roads crossing at its center, four vehicles and six
//!   custody drones: identity swaps where vehicles meet (spec §8.1).

use crate::scenario::{FleetSpec, Policy, SCENARIO_FORMAT, Scenario, ScenarioBundle, VehicleSpec};
use core::f64::consts::TAU;
use skein_model::geom::Vec2;
use skein_model::mission::MissionArea;
use skein_model::msg::PatrolArea;
use skein_model::params::{CustodyParams, DroneParams, SearchParams, SensorParams, TrackingParams};
use skein_model::roads::{RoadClass, RoadGraph};
```

In `crates/skein-engine/src/testworld.rs`, after:
```rust
    bundle(&straight_road_files())
}
```
insert:
```rust
pub const RIDGE_HANDOFF_NAME: &str = "ridge-handoff";
const RIDGE_COLS: u32 = 201;
const RIDGE_ROWS: u32 = 101;
const RIDGE_CELL: f64 = 20.0;
const RIDGE_FLOOR_M: f64 = 500.0;
/// East coordinate of the ridge's crest line, m.
pub const RIDGE_CREST_E: f64 = 2000.0;
/// Height of the committed world's ridge above the valley floor, m.
pub const RIDGE_HEIGHT_M: f64 = 150.0;
const RIDGE_HALF_WIDTH_M: f64 = 900.0;
/// North coordinate of the road that crosses the ridge, m.
pub const RIDGE_ROAD_N: f64 = 1000.0;

/// A north–south ridge rising `ridge_m` above a flat floor, 1.8 km wide at its foot.
fn ridge_height(e: f64, ridge_m: f64) -> f64 {
    let x = (e - RIDGE_CREST_E) / RIDGE_HALF_WIDTH_M;
    if x.abs() >= 1.0 {
        RIDGE_FLOOR_M
    } else {
        RIDGE_FLOOR_M + ridge_m * (0.5 + 0.5 * libm::cos(core::f64::consts::PI * x))
    }
}

fn square(name: &str, e0: f64, e1: f64, n0: f64, n1: f64) -> MissionArea {
    MissionArea {
        name: name.to_owned(),
        priority: 1.0,
        polygon: vec![
            Vec2::new(e0, n0),
            Vec2::new(e1, n0),
            Vec2::new(e1, n1),
            Vec2::new(e0, n1),
        ],
    }
}

/// `ridge-handoff` (spec §8.1): a 4 × 2 km tile split by a ridge 150 m high. One road runs west to
/// east over the crest; the vehicle starts on its western half. Five drones launch on the crest
/// and search both valleys. A custodian in one valley loses sight of the vehicle soon after it
/// passes the crest, unless it climbs over with it; either the custodian follows or a drone beyond
/// the ridge takes over, and the vehicle must stay in sight throughout.
pub fn ridge_handoff_files() -> TestWorldFiles {
    ridge_handoff_files_with(RIDGE_HEIGHT_M)
}

/// The Ridge Handoff world with a ridge `ridge_m` high. Only the committed 150 m world is a gate;
/// taller ridges are the diagnostic of `skein handoff --ridge-height`.
pub fn ridge_handoff_files_with(ridge_m: f64) -> TestWorldFiles {
    let header = TerrainHeader {
        format: TERRAIN_FORMAT.to_owned(),
        name: RIDGE_HANDOFF_NAME.to_owned(),
        cols: RIDGE_COLS,
        rows: RIDGE_ROWS,
        cell_m: RIDGE_CELL,
        height_scale_m: SCALE,
        height_offset_m: RIDGE_FLOOR_M,
        heights: "height.u16".to_owned(),
        provenance: Some(serde_json::json!({ "generator": "skein_engine::testworld" })),
    };
    let mut heights_m = Vec::with_capacity((RIDGE_COLS * RIDGE_ROWS) as usize);
    for _ in 0..RIDGE_ROWS {
        for c in 0..RIDGE_COLS {
            heights_m.push(ridge_height(f64::from(c) * RIDGE_CELL, ridge_m));
        }
    }
    let (west, crest, east) = (
        Vec2::new(300.0, RIDGE_ROAD_N),
        Vec2::new(RIDGE_CREST_E, RIDGE_ROAD_N),
        Vec2::new(3700.0, RIDGE_ROAD_N),
    );
    let roads = RoadGraph::from_parts(
        vec![west, crest, east],
        vec![
            (0, 1, RoadClass::Secondary, line(west, crest)),
            (1, 2, RoadClass::Secondary, line(crest, east)),
        ],
    )
    .expect("the ridge road is valid");
    let launch = Vec2::new(RIDGE_CREST_E, RIDGE_ROAD_N);
    let scenario = Scenario {
        format: SCENARIO_FORMAT.to_owned(),
        name: "Ridge Handoff".to_owned(),
        terrain: "tiles/ridge-handoff/tile.json".to_owned(),
        roads: "tiles/ridge-handoff/roads.json".to_owned(),
        duration_s: 400.0,
        ground_station: Vec2::new(RIDGE_CREST_E, 1900.0),
        fleet: FleetSpec {
            count: 5,
            launch_center: launch,
            launch_radius: 300.0,
            policy: Policy::Custody,
        },
        vehicles: VehicleSpec {
            count: 1,
            start_edges: vec![0],
        },
        patrol: PatrolArea {
            center: launch,
            radius: 1000.0,
        },
        areas: vec![
            square("West valley", 0.0, RIDGE_CREST_E, 0.0, 2000.0),
            square("East valley", RIDGE_CREST_E, 4000.0, 0.0, 2000.0),
        ],
        drone: DroneParams::default(),
        sensor: SensorParams::default(),
        tracking: TrackingParams::default(),
        search: SearchParams::default(),
        custody: CustodyParams::default(),
    };
    TestWorldFiles {
        scenario_json: serde_json::to_string_pretty(&scenario).expect("scenario serializes"),
        terrain_header_json: serde_json::to_string_pretty(&header).expect("header serializes"),
        heights: encode_heights(&heights_m, RIDGE_FLOOR_M, SCALE),
        roads_json: roads.to_json(),
    }
}

pub fn ridge_handoff_bundle() -> ScenarioBundle {
    bundle(&ridge_handoff_files())
}

pub fn ridge_handoff_bundle_with(ridge_m: f64) -> ScenarioBundle {
    bundle(&ridge_handoff_files_with(ridge_m))
}
```

In `crates/skein-cli/src/lib.rs`, replace:
```rust
use serde::Serialize;
use skein_engine::DT;
use skein_engine::evaluator::Evaluation;
use skein_engine::scenario::{Scenario, ScenarioBundle, ScenarioError};
use skein_engine::sim::{Metrics, Sim};
use skein_engine::testworld::{
    TestWorldFiles, crossing_files, straight_road_files, test_ridges_files,
};
use skein_model::geom::Vec2;
use skein_model::msg::ScheduledInput;
```
with:
```rust
use serde::Serialize;
use skein_engine::DT;
use skein_engine::evaluator::Evaluation;
use skein_engine::handoff::{HandoffSummary, ridge_crossing};
use skein_engine::scenario::{Scenario, ScenarioBundle, ScenarioError};
use skein_engine::sim::{Metrics, Sim};
use skein_engine::testworld::{
    TestWorldFiles, crossing_files, ridge_handoff_bundle_with, ridge_handoff_files,
    straight_road_files, test_ridges_files,
};
use skein_model::geom::Vec2;
use skein_model::msg::ScheduledInput;
```

In `crates/skein-cli/src/lib.rs`, before:
```rust
#[allow(
    clippy::disallowed_methods,
    reason = "benchmark timing is measurement, not simulation"
```
insert:
```rust
/// Run `f` for each seed on every core, returning the results in seed order. Each run is an
/// independent deterministic simulation, so the result does not depend on the thread count.
fn per_seed<T: Send>(seeds: &[u64], f: impl Fn(u64) -> T + Sync) -> Vec<T> {
    let workers = std::thread::available_parallelism()
        .map_or(1, |n| n.get())
        .clamp(1, seeds.len().max(1));
    let chunk = seeds.len().div_ceil(workers).max(1);
    let f = &f;
    std::thread::scope(|scope| {
        let handles: Vec<_> = seeds
            .chunks(chunk)
            .map(|part| scope.spawn(move || part.iter().map(|&s| f(s)).collect::<Vec<T>>()))
            .collect();
        handles
            .into_iter()
            .flat_map(|h| h.join().expect("a seed run panicked"))
            .collect()
    })
}

/// The Ridge Handoff check (spec §8.1, §13) over seeds `first .. first + seeds`.
pub fn handoff(bundle: &Arc<ScenarioBundle>, first: u64, seeds: u64) -> HandoffSummary {
    let list: Vec<u64> = (first..first + seeds).collect();
    HandoffSummary::of(per_seed(&list, |seed| ridge_crossing(bundle, seed)))
}

/// The Ridge Handoff world generated with a ridge `height_m` high, for the tall-ridge diagnostic
/// (`skein handoff --ridge-height`). The committed world is 150 m.
pub fn ridge_world(height_m: f64) -> Result<ScenarioBundle, CliError> {
    if !(height_m.is_finite() && height_m > 0.0 && height_m <= 1000.0) {
        return Err(CliError(format!(
            "--ridge-height must be in (0, 1000] m, found {height_m}"
        )));
    }
    Ok(ridge_handoff_bundle_with(height_m))
}
```

In `crates/skein-cli/src/lib.rs`, replace:
```rust
}

/// Every generated world: its name and files.
pub fn test_worlds() -> [(&'static str, TestWorldFiles); 3] {
    [
        ("test-ridges", test_ridges_files()),
        ("straight-road", straight_road_files()),
        ("crossing", crossing_files()),
    ]
}
```
with:
```rust
}

/// Every generated world: its name and files.
pub fn test_worlds() -> [(&'static str, TestWorldFiles); 4] {
    [
        ("test-ridges", test_ridges_files()),
        ("straight-road", straight_road_files()),
        ("ridge-handoff", ridge_handoff_files()),
        ("crossing", crossing_files()),
    ]
}
```

In `crates/skein-cli/src/main.rs`, replace:
```rust
use skein_cli::{
    CliError, bench_los, bench_steps, digest_stream, load_bundle, read_inputs, run,
    write_test_world,
};
use std::collections::BTreeMap;
use std::path::Path;
```
with:
```rust
use skein_cli::{
    CliError, bench_los, bench_steps, digest_stream, handoff, load_bundle, read_inputs,
    ridge_world, run, write_test_world,
};
use std::collections::BTreeMap;
use std::path::Path;
```

In `crates/skein-cli/src/main.rs`, after:
```rust
  digest        --scenario FILE --seed N --ticks N [--inputs FILE] --out FILE
  bench         --scenario FILE [--seed N] [--ticks N] [--drones N]
  bench-los     --scenario FILE [--seed N] [--drones N] [--range M] [--rounds N]
```
insert:
```rust
  handoff       (--scenario FILE | --ridge-height M) [--seeds N] [--first N] [--min F]
```

In `crates/skein-cli/src/main.rs`, before:
```rust
        "gen-test-tile" => {
            flags.accept(command, &["out"])?;
            for path in write_test_world(Path::new(flags.required("out")?))? {
```
insert:
```rust
        "handoff" => {
            flags.accept(
                command,
                &["scenario", "ridge-height", "seeds", "first", "min"],
            )?;
            // The committed scenario is the gate; a generated taller ridge is the diagnostic.
            let bundle = Arc::new(match (flags.get("scenario"), flags.get("ridge-height")) {
                (Some(path), None) => load_bundle(Path::new(path))?,
                (None, Some(_)) => ridge_world(flags.number("ridge-height", 0.0f64)?)?,
                _ => {
                    return Err(CliError(format!(
                        "handoff needs exactly one of --scenario and --ridge-height\n\n{USAGE}"
                    )));
                }
            });
            let min = flags.number("min", 0.95f64)?;
            let s = handoff(
                &bundle,
                flags.number("first", 1u64)?,
                flags.number("seeds", 100u64)?,
            );
            emit(to_json(&s), None)?;
            if s.success_fraction < min {
                return Err(CliError(format!(
                    "ridge handoff succeeded in {} of {} seeds ({}), below {min}",
                    s.successes, s.seeds, s.success_fraction
                )));
            }
            Ok(())
        }
```

Create `scenarios/inputs/ridge-handoff-parity.json`:
```json
[
  { "tick": 500, "input": { "SetPatrolArea": { "center": { "e": 2000.0, "n": 1000.0 }, "radius": 900.0 } } }
]
```

In `tools/metrics/cases.txt`, after:
```text
test-ridges scenarios/test-ridges.json 1
straight-road scenarios/straight-road.json 1
valley-watch-m0 scenarios/valley-watch-m0.json 1
```
insert:
```text
ridge-handoff scenarios/ridge-handoff.json 1
```

In `tools/parity/cases.txt`, after:
```text
test-ridges scenarios/test-ridges.json 7 6000 scenarios/inputs/test-ridges-parity.json
straight-road scenarios/straight-road.json 3 6000 scenarios/inputs/straight-road-parity.json
valley-watch-m0 scenarios/valley-watch-m0.json 1 12000 scenarios/inputs/valley-watch-m0-parity.json
```
insert:
```text
ridge-handoff scenarios/ridge-handoff.json 7 4000 scenarios/inputs/ridge-handoff-parity.json
```

In `.github/workflows/ci.yml`, after:
```yaml
        run: bash tools/parity/parity.sh
      - name: Committed metrics summaries are current
        run: bash tools/metrics/summaries.sh --check
```
insert:
```yaml
      - name: Ridge Handoff, 100 seeds (spec §13)
        run: ./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100
```

In `docs/specs/2026-09-24-skein-design.md`, replace:
```markdown
|---|---|
| Algorithm unit | Kalman against analytic solutions; assignment against brute force on small matrices; line of sight against dense sampling; Covariance Intersection consistency |
| Property (proptest) | Auction converges to a conflict-free assignment within bounded rounds on random static cases; no reassignment after convergence under hysteresis |
| Behavior scenario | Ridge Handoff: new custodian in position before line of sight is lost in ≥95% of 100 seeds. Crossing: ID swaps counted and reported. Valley Watch: custody fraction ≥ the threshold set from the first baseline |
| Determinism | Same seed twice → identical digest stream; native vs WASM digest streams identical (CI gate) |
| Metrics summary | Per-scenario summary JSON committed; PRs show behavioral diffs |
| Web unit (vitest) | Frame decoding, transport, label placement, lens state |
```
with:
```markdown
|---|---|
| Algorithm unit | Kalman against analytic solutions; assignment against brute force on small matrices; line of sight against dense sampling; Covariance Intersection consistency |
| Property (proptest) | Auction converges to a conflict-free assignment within bounded rounds on random static cases; no reassignment after convergence under hysteresis |
| Behavior scenario | Ridge Handoff: the held vehicle stays in some custodian's view from 300 m before the crest to 400 m past it in ≥95% of 100 seeds (how many seeds hand custody over, and a tall-ridge diagnostic, are reported, not gated). Crossing: ID swaps counted and reported. Valley Watch: custody fraction ≥ the threshold set from the first baseline |
| Determinism | Same seed twice → identical digest stream; native vs WASM digest streams identical (CI gate) |
| Metrics summary | Per-scenario summary JSON committed; PRs show behavioral diffs |
| Web unit (vitest) | Frame decoding, transport, label placement, lens state |
```

In `docs/specs/2026-09-24-skein-design.md`, replace:
```markdown
20 min), Ridge Handoff, Crossing and Convergence.

Exit criteria:
- Ridge Handoff: new custodian in position before line of sight is lost in ≥95% of 100 seeds.
- Convergence: conflict-free, non-oscillating assignments (property tests pass).
- Valley Watch: custody fraction meets the threshold set from its first recorded baseline.
- NEES on straight road segments does not exceed the chi-square upper bound (no overconfidence).
```
with:
```markdown
20 min), Ridge Handoff, Crossing and Convergence.

Exit criteria:
- Ridge Handoff: the held vehicle stays in the view of some custodian (a drone holding or handing
  over its slot) from 300 m before the crest to 400 m past it in ≥95% of 100 seeds. The number of
  seeds in which custody changes hands, and a tall-ridge diagnostic that classifies every lost tick
  as infeasible (no allowed observation point sees the vehicle) or missed, are reported, not
  gated.
- Convergence: conflict-free, non-oscillating assignments (property tests pass).
- Valley Watch: custody fraction meets the threshold set from its first recorded baseline.
- NEES on straight road segments does not exceed the chi-square upper bound (no overconfidence).
```

- [ ] **Step 4: Generate the world and run the tests**

```bash
cargo run --release -p skein-cli -- gen-test-tile --out scenarios
cargo test -p skein-engine handoff && cargo test -p skein-cli
```

Expected:
- `gen-test-tile` writes `scenarios/ridge-handoff.json` and `scenarios/tiles/ridge-handoff/` (16 files in all).
- These tests pass:
  - `custody_crosses_the_ridge_in_sight` (seeds 1–10, no lost tick)
  - `the_summary_counts_failures_and_missing_crossings`
  - `a_vehicle_the_terrain_hides_from_every_allowed_point_is_infeasible`
  - `the_ridge_handoff_check_reports_every_seed`
  - `the_tall_ridge_diagnostic_classifies_every_lost_tick` (seeds 5–6 on a 350 m ridge include a lost crossing)
  - the updated `committed_test_worlds_match_the_generator`, `loads_the_committed_scenarios_like_the_generator` and `writes_the_test_world_files`

- [ ] **Step 5: Run the 100-seed check and the tall-ridge diagnostic**

```bash
cargo build --release -p skein-cli
time ./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100
time ./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0
```

Expected: both exit 0. The gate prints exactly:
```json
{
  "seeds": 100,
  "crossings": 100,
  "successes": 100,
  "handoffs": 49,
  "handoffs_in_time": 49,
  "no_crossing": 0,
  "failed_infeasible": 0,
  "failed_missed": 0,
  "infeasible_ticks": 0,
  "missed_ticks": 0,
  "success_fraction": 1.0,
  "failures": []
}
```
The diagnostic prints exactly:
```json
{
  "seeds": 100,
  "crossings": 100,
  "successes": 97,
  "handoffs": 27,
  "handoffs_in_time": 27,
  "no_crossing": 0,
  "failed_infeasible": 0,
  "failed_missed": 3,
  "infeasible_ticks": 0,
  "missed_ticks": 140,
  "success_fraction": 0.97,
  "failures": [
    {
      "seed": 5,
      "window": [
        2034,
        2515
      ],
      "infeasible_ticks": 0,
      "missed_ticks": 36,
      "custodians": [
        3
      ]
    },
    {
      "seed": 22,
      "window": [
        1190,
        1664
      ],
      "infeasible_ticks": 0,
      "missed_ticks": 67,
      "custodians": [
        2
      ]
    },
    {
      "seed": 59,
      "window": [
        1197,
        1746
      ],
      "infeasible_ticks": 0,
      "missed_ticks": 37,
      "custodians": [
        2
      ]
    }
  ]
}
```
The prototype took 0.39 s and 0.33 s wall on 20 cores; each seed stops once its crossing ends. The diagnostic is not a gate, which is why it passes `--min 0`: its job is the classification. Here all three failures are missed, not infeasible, so the losses are the algorithm's (OWNER DECISION 4 records the named limit and the fixes measured for it).

- [ ] **Step 6: Regenerate the metrics, lint, check parity**

```bash
bash tools/metrics/summaries.sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
```

Expected: every command passes, with five `parity ok` lines. `docs/metrics/ridge-handoff.json` is new; seed 1 has custody 0.98625 and `custody_transfers` 7.

- [ ] **Step 7: Commit**

```bash
git add crates/skein-engine/src/handoff.rs crates/skein-engine/src/lib.rs \
  crates/skein-engine/src/testworld.rs crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs \
  crates/skein-cli/tests/cli.rs scenarios/inputs/ridge-handoff-parity.json \
  scenarios/ridge-handoff.json scenarios/tiles/ridge-handoff/height.u16 \
  scenarios/tiles/ridge-handoff/roads.json scenarios/tiles/ridge-handoff/tile.json \
  tools/metrics/cases.txt tools/parity/cases.txt .github/workflows/ci.yml \
  docs/metrics/ridge-handoff.json docs/specs/2026-09-24-skein-design.md
git commit -m "feat(engine): add the Ridge Handoff world, its 100-seed check and the tall-ridge diagnostic"
```

---


### Task 11: Valley Watch (M1) and its custody threshold check

**Files:**
- Modify: `crates/skein-cli/src/lib.rs`
- Modify: `crates/skein-cli/src/main.rs`
- Modify: `crates/skein-cli/tests/cli.rs`
- Create: `scenarios/inputs/valley-watch-parity.json`
- Create: `scenarios/valley-watch.json`
- Modify: `tools/metrics/cases.txt`
- Modify: `tools/parity/cases.txt`
- Modify: `.github/workflows/ci.yml`
- Create: `docs/metrics/valley-watch.json` (generated)

**Interfaces:**
- Consumes: `Policy::Custody` and mission areas in scenario files (Tasks 3, 9); `CUSTODY_RULE` (Task 4); `per_seed` (Task 10); `Sim::evaluation`.
- Produces:
  - `skein_cli::SeedCustody { seed, custody_fraction }`.
  - `skein_cli::CustodyCheck { scenario, rule, seeds, mean, threshold, passed }`.
  - `skein_cli::check_custody(bundle, seeds, threshold) -> CustodyCheck`, over seeds `1..=seeds` at full length.
  - `skein check-custody --scenario FILE --seeds N --min F`, which exits non-zero when the mean is below `--min`.
  - `scenarios/valley-watch.json`, M1's demo scenario (spec §13).

Valley Watch (M1) is the M0 world under custody: 50 drones and 12 vehicles on the `valley-of-fire` tile for 20 minutes. It declares five mission areas that follow the tile's roads:
- "Highway corridor", "North road", "Northwest spur" and "Northeast basin", at priority 1;
- "Junction watch", at priority 2, where a track gets two slots.

`valley-watch-m0.json` stays as the patrol baseline on the same world.

The parity inputs send patrol-area changes, which custody brains ignore. They keep the operator-input path inside the parity check until M1c adds custody inputs.

Spec §13 sets the custody threshold "from its first recorded baseline". This task records that baseline and turns it into a CI check (OWNER DECISION 2).

- [ ] **Step 1: Write the failing test**

In `crates/skein-cli/tests/cli.rs`, replace:
```rust
use skein_cli::{
    bench_los, digest_stream, handoff, load_bundle, read_inputs, ridge_world, run, test_worlds,
    write_test_world,
};
use skein_engine::testworld::{
    crossing_bundle, ridge_handoff_bundle, straight_road_bundle, test_ridges_bundle,
```
with:
```rust
use skein_cli::{
    bench_los, check_custody, digest_stream, handoff, load_bundle, read_inputs, ridge_world, run,
    test_worlds, write_test_world,
};
use skein_engine::testworld::{
    crossing_bundle, ridge_handoff_bundle, straight_road_bundle, test_ridges_bundle,
```

In `crates/skein-cli/tests/cli.rs`, after:
```rust
    assert!(lost > 0);
    assert_eq!(s.infeasible_ticks + s.missed_ticks, lost);
}
```
insert:
```rust

#[test]
fn the_custody_check_averages_seeds_in_order_against_the_threshold() {
    let mut bundle = crossing_bundle();
    bundle.scenario.duration_s = 60.0;
    let bundle = Arc::new(bundle);
    let c = check_custody(&bundle, 3, 0.5);
    assert_eq!(
        c.seeds.iter().map(|s| s.seed).collect::<Vec<_>>(),
        vec![1, 2, 3]
    );
    let mean = c.seeds.iter().map(|s| s.custody_fraction).sum::<f64>() / 3.0;
    assert_eq!(c.mean, mean);
    assert!(c.passed);
    assert!(!check_custody(&bundle, 3, 1.01).passed);
}
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cargo test -p skein-cli --test cli custody_check`
Expected: FAIL to compile with "unresolved import `skein_cli::check_custody`".

- [ ] **Step 3: Add the scenario, the check and the command**

In `crates/skein-cli/src/lib.rs`, replace:
```rust
use serde::Serialize;
use skein_engine::DT;
use skein_engine::evaluator::Evaluation;
use skein_engine::handoff::{HandoffSummary, ridge_crossing};
use skein_engine::scenario::{Scenario, ScenarioBundle, ScenarioError};
use skein_engine::sim::{Metrics, Sim};
```
with:
```rust
use serde::Serialize;
use skein_engine::DT;
use skein_engine::evaluator::{CUSTODY_RULE, CustodyRule, Evaluation};
use skein_engine::handoff::{HandoffSummary, ridge_crossing};
use skein_engine::scenario::{Scenario, ScenarioBundle, ScenarioError};
use skein_engine::sim::{Metrics, Sim};
```

In `crates/skein-cli/src/lib.rs`, after:
```rust
    Ok(ridge_handoff_bundle_with(height_m))
}
```
insert:
```rust
#[derive(Debug, PartialEq, Serialize)]
pub struct SeedCustody {
    pub seed: u64,
    pub custody_fraction: f64,
}

/// The mean custody fraction over seeds `1..=seeds`, run to each scenario's full duration, under
/// the evaluator's custody rule (spec §13: the Valley Watch threshold).
#[derive(Debug, PartialEq, Serialize)]
pub struct CustodyCheck {
    pub scenario: String,
    pub rule: CustodyRule,
    pub seeds: Vec<SeedCustody>,
    pub mean: f64,
    pub threshold: f64,
    pub passed: bool,
}

pub fn check_custody(bundle: &Arc<ScenarioBundle>, seeds: u64, threshold: f64) -> CustodyCheck {
    let list: Vec<u64> = (1..=seeds).collect();
    let ticks = bundle.duration_ticks();
    let seeds: Vec<SeedCustody> = per_seed(&list, |seed| {
        let mut sim = Sim::new(Arc::clone(bundle), seed);
        for _ in 0..ticks {
            sim.step();
        }
        SeedCustody {
            seed,
            custody_fraction: sim.evaluation().custody_fraction,
        }
    });
    let mean = seeds.iter().map(|s| s.custody_fraction).sum::<f64>() / seeds.len().max(1) as f64;
    CustodyCheck {
        scenario: bundle.scenario.name.clone(),
        rule: CUSTODY_RULE,
        seeds,
        mean,
        threshold,
        passed: mean >= threshold,
    }
}
```

In `crates/skein-cli/src/main.rs`, replace:
```rust
use skein_cli::{
    CliError, bench_los, bench_steps, digest_stream, handoff, load_bundle, read_inputs,
    ridge_world, run, write_test_world,
};
use std::collections::BTreeMap;
use std::path::Path;
```
with:
```rust
use skein_cli::{
    CliError, bench_los, bench_steps, check_custody, digest_stream, handoff, load_bundle,
    read_inputs, ridge_world, run, write_test_world,
};
use std::collections::BTreeMap;
use std::path::Path;
```

In `crates/skein-cli/src/main.rs`, after:
```rust
  bench         --scenario FILE [--seed N] [--ticks N] [--drones N]
  bench-los     --scenario FILE [--seed N] [--drones N] [--range M] [--rounds N]
  handoff       (--scenario FILE | --ridge-height M) [--seeds N] [--first N] [--min F]
```
insert:
```rust
  check-custody --scenario FILE --seeds N --min F
```

In `crates/skein-cli/src/main.rs`, before:
```rust
        "gen-test-tile" => {
            flags.accept(command, &["out"])?;
            for path in write_test_world(Path::new(flags.required("out")?))? {
```
insert:
```rust
        "check-custody" => {
            flags.accept(command, &["scenario", "seeds", "min"])?;
            let bundle = Arc::new(load_bundle(Path::new(flags.required("scenario")?))?);
            let min: f64 = flags
                .required("min")?
                .parse()
                .map_err(|_| CliError("--min: not a number".into()))?;
            let seeds: u64 = flags
                .required("seeds")?
                .parse()
                .map_err(|_| CliError("--seeds: not a number".into()))?;
            let c = check_custody(&bundle, seeds, min);
            emit(to_json(&c), None)?;
            if !c.passed {
                return Err(CliError(format!(
                    "mean custody fraction {} over {seeds} seeds is below the threshold {min}",
                    c.mean
                )));
            }
            Ok(())
        }
```

Create `scenarios/inputs/valley-watch-parity.json`:
```json
[
  { "tick": 300, "input": { "SetPatrolArea": { "center": { "e": 3000.0, "n": 7000.0 }, "radius": 2000.0 } } },
  { "tick": 900, "input": { "SetPatrolArea": { "center": { "e": 5115.0, "n": 5115.0 }, "radius": 4500.0 } } }
]
```

Create `scenarios/valley-watch.json`:
```json
{
  "format": "skein-scenario-v1",
  "name": "Valley Watch — Valley of Fire, NV",
  "terrain": "tiles/valley-of-fire/tile.json",
  "roads": "tiles/valley-of-fire/roads.json",
  "duration_s": 1200.0,
  "ground_station": { "e": 5115.0, "n": 5115.0 },
  "fleet": { "count": 50, "launch_center": { "e": 5115.0, "n": 5115.0 }, "launch_radius": 300.0, "policy": "custody" },
  "vehicles": { "count": 12 },
  "patrol": { "center": { "e": 5115.0, "n": 5115.0 }, "radius": 4500.0 },
  "areas": [
    {
      "name": "Highway corridor",
      "priority": 1.0,
      "polygon": [
        { "e": 0.0, "n": 1900.0 }, { "e": 6200.0, "n": 1900.0 }, { "e": 10230.0, "n": 3700.0 },
        { "e": 10230.0, "n": 5600.0 }, { "e": 6200.0, "n": 5500.0 }, { "e": 3700.0, "n": 5600.0 },
        { "e": 1300.0, "n": 4600.0 }, { "e": 0.0, "n": 3200.0 }
      ]
    },
    {
      "name": "North road",
      "priority": 1.0,
      "polygon": [
        { "e": 3900.0, "n": 5500.0 }, { "e": 6100.0, "n": 5500.0 }, { "e": 6100.0, "n": 8300.0 },
        { "e": 5100.0, "n": 10230.0 }, { "e": 3900.0, "n": 10230.0 }
      ]
    },
    {
      "name": "Northwest spur",
      "priority": 1.0,
      "polygon": [
        { "e": 2700.0, "n": 5500.0 }, { "e": 3700.0, "n": 5500.0 }, { "e": 3700.0, "n": 7800.0 },
        { "e": 2700.0, "n": 7800.0 }
      ]
    },
    {
      "name": "Northeast basin",
      "priority": 1.0,
      "polygon": [
        { "e": 8200.0, "n": 8400.0 }, { "e": 10230.0, "n": 8400.0 }, { "e": 10230.0, "n": 10230.0 },
        { "e": 8200.0, "n": 10230.0 }
      ]
    },
    {
      "name": "Junction watch",
      "priority": 2.0,
      "polygon": [
        { "e": 2700.0, "n": 4400.0 }, { "e": 3800.0, "n": 4400.0 }, { "e": 3800.0, "n": 5500.0 },
        { "e": 2700.0, "n": 5500.0 }
      ]
    }
  ]
}
```

In `tools/metrics/cases.txt`, after:
```text
valley-watch-m0 scenarios/valley-watch-m0.json 1
ridge-handoff scenarios/ridge-handoff.json 1
crossing scenarios/crossing.json 1
```
insert:
```text
valley-watch scenarios/valley-watch.json 1
```

In `tools/parity/cases.txt`, after:
```text
valley-watch-m0 scenarios/valley-watch-m0.json 1 12000 scenarios/inputs/valley-watch-m0-parity.json
ridge-handoff scenarios/ridge-handoff.json 7 4000 scenarios/inputs/ridge-handoff-parity.json
crossing scenarios/crossing.json 3 6000 scenarios/inputs/crossing-parity.json
```
insert:
```text
valley-watch scenarios/valley-watch.json 1 12000 scenarios/inputs/valley-watch-parity.json
```

In `.github/workflows/ci.yml`, after:
```yaml
        run: bash tools/metrics/summaries.sh --check
      - name: Ridge Handoff, 100 seeds (spec §13)
        run: ./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100
```
insert:
```yaml
      # Owner decision (M1b plan review, 2026-09-25): the threshold, set from the first baseline.
      - name: Valley Watch custody over 20 seeds (spec §13)
        run: ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-cli`
Expected: PASS, including `the_custody_check_averages_seeds_in_order_against_the_threshold`.

- [ ] **Step 5: Record the baseline and derive the threshold**

```bash
cargo build --release -p skein-cli
time ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > target/custody-baseline.json
python -c "import json, statistics as s; c = json.load(open('target/custody-baseline.json', encoding='utf-8')); v = [x['custody_fraction'] for x in c['seeds']]; m, sd = s.mean(v), s.stdev(v); print(f'mean {m:.4f} sd {sd:.4f} min {min(v):.4f} max {max(v):.4f} threshold {m - 2 * sd / len(v) ** 0.5:.4f}')"
```

Expected: exit 0; `"mean": 0.8275003472222222` and `"passed": true` in the JSON; and the line
```text
mean 0.8275 sd 0.0425 min 0.7703 max 0.9197 threshold 0.8085
```
The threshold, mean minus two standard errors, rounded down to two decimals, is the `0.80` in `ci.yml`; Task 14 adds the same command to `CLAUDE.md`. The prototype took 16.0 s wall on 20 cores. If the owner chooses a different custody rule, change `CUSTODY_RULE`, rerun this step and use the new value in both places.

- [ ] **Step 6: Regenerate the metrics, lint, check parity**

```bash
bash tools/metrics/summaries.sh
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
```

Expected: every command passes, with six `parity ok` lines (all six scenarios, including the snapshot-resume check). `docs/metrics/valley-watch.json` is new, with these seed 1 values:

| Figure | Value |
|---|---|
| Custody | 0.8725 |
| Breaks | 279 |
| Identity changes | 111 |
| Swaps | 90 (all 90 crowded) |
| Detected | 12 of 12, mean time to first detection 136.75833333333333 s |
| Mean position error | 4.82228230178414 m |
| Load per drone-second | 3.6204333333333336 messages, 531.9984833333334 bytes |
| `custody_transfers` | 251 |

Valley Watch (M0) under patrol, for comparison: custody 0.7832152777777778, identity changes 165, 11 of 12 detected.

- [ ] **Step 7: Commit**

```bash
git add crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs crates/skein-cli/tests/cli.rs \
  scenarios/inputs/valley-watch-parity.json scenarios/valley-watch.json tools/metrics/cases.txt \
  tools/parity/cases.txt .github/workflows/ci.yml docs/metrics/valley-watch.json
git commit -m "feat(scenarios): add Valley Watch (M1) and its custody threshold check"
```

---


### Task 12: Custody links in the frame

**Files:**
- Modify: `crates/skein-engine/src/frame.rs`
- Modify: `crates/skein-wasm/src/lib.rs`
- Modify: `web/src/transport/frame.ts`
- Modify: `web/src/worker/sim.worker.ts`
- Modify: `web/e2e/smoke.spec.ts`
- Modify: `web/src/transport/frame.test.ts`

**Interfaces:**
- Consumes: `DroneBrain::custody`, `CustodyBrain::{duty, perception}`, `Duty` (Tasks 8, 9), `Sim::operator_picture` (M1a); M1a's frame contract (`TRACK_STRIDE`, the worker's stride check `strideMismatches`).
- Produces:
  - `frame::LINK_STRIDE = 4`: `drone, origin, seq, kind`, where `kind` is 0 for custody and 1 while handing over.
  - `frame::LINK_MATCH_M = 100`.
  - `Sim::write_custody_links(&self, out: &mut Vec<f32>)`.
  - WASM `custodyLinks() -> Float32Array`, with `"link": 4` added to the exported strides.
  - `web/src/transport/frame.ts`: `LINK_STRIDE`, `LINK = { drone: 0, origin: 1, seq: 2, kind: 3 }` and `Frame.links`, filled by the worker every frame.

Spec §7.2: "Custody links connect custodians to tracks; during make-before-break both links show."

**What a link joins.** A link joins a drone to the ground station's operator track for the vehicle it holds. The two need not share an identity at every instant, because identities converge over time. So each custodian's own held track is matched:
- to the operator track with the same identity;
- failing that, to the operator track nearest its own estimate within 100 m;
- failing both, to no link that frame.

Over Valley Watch (M1) seed 1, 94.84 % of 188,989 custodian-ticks matched by identity, 5.16 % by nearest, and 5 went unmatched.

Frames are presentation only and never feed back into the state.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-engine/src/frame.rs`, after:
```rust
        assert_eq!(d.len(), 8 * DRONE_STRIDE);
    }
```
insert:
```rust
    #[test]
    fn custody_links_join_custodians_to_operator_tracks() {
        use crate::testworld::crossing_bundle;
        let mut s = Sim::new(Arc::new(crossing_bundle()), 1);
        let mut seen_links = 0;
        let mut handovers = 0;
        let mut links = Vec::new();
        for _ in 0..3000 {
            s.step();
            s.write_custody_links(&mut links);
            assert_eq!(links.len() % LINK_STRIDE, 0);
            let picture = s.operator_picture();
            for l in links.chunks(LINK_STRIDE) {
                let drone = s.drone(l[0] as u32).expect("links name drones");
                assert!(drone.brain.custody().unwrap().slot().is_some());
                let id = TrackId {
                    origin: l[1] as u32,
                    seq: l[2] as u32,
                };
                assert!(
                    picture.iter().any(|t| t.id == id),
                    "{id:?} is an operator track"
                );
                handovers += usize::from(l[3] == 1.0);
                seen_links += 1;
            }
            // Drone order, like the drone layer.
            assert!(links.chunks(LINK_STRIDE).map(|l| l[0]).is_sorted());
        }
        assert!(seen_links > 1000, "{seen_links} links");
        assert!(handovers > 0, "make-before-break shows both links");
    }
```

In `crates/skein-wasm/src/lib.rs`, replace:
```rust
        let v: serde_json::Value = serde_json::from_str(&WasmSim::frame_strides()).unwrap();
        assert_eq!(
            v,
            serde_json::json!({ "drone": 6, "vehicle": 4, "fleet": 5, "track": 11 })
        );
    }
}
```
with:
```rust
        let v: serde_json::Value = serde_json::from_str(&WasmSim::frame_strides()).unwrap();
        assert_eq!(
            v,
            serde_json::json!({ "drone": 6, "vehicle": 4, "fleet": 5, "track": 11, "link": 4 })
        );
    }
}
```

In `web/e2e/smoke.spec.ts`, replace:
```ts
  // TRACK_STRIDE (11): origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s.
  expect(seen.floats).toBeGreaterThan(0);
  expect(seen.floats % 11).toBe(0);
  expect(seen.strides).toEqual({ drone: 6, vehicle: 4, fleet: 5, track: 11 });
  await expect(page.getByTestId('tracks')).not.toHaveText('0 tracks');
  expect(errors).toEqual([]);
});
```
with:
```ts
  // TRACK_STRIDE (11): origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s.
  expect(seen.floats).toBeGreaterThan(0);
  expect(seen.floats % 11).toBe(0);
  expect(seen.strides).toEqual({ drone: 6, vehicle: 4, fleet: 5, track: 11, link: 4 });
  await expect(page.getByTestId('tracks')).not.toHaveText('0 tracks');
  expect(errors).toEqual([]);
});
```

In `web/src/transport/frame.test.ts`, replace:
```ts
describe('strideMismatches', () => {
  test('is empty when the engine agrees and names each disagreement', () => {
    expect(strideMismatches({ drone: 6, vehicle: 4, fleet: 5, track: 11 })).toEqual([]);
    expect(strideMismatches({ drone: 6, vehicle: 4, fleet: 5, track: 12, extra: 2 })).toEqual([
      'extra: engine 2, web none',
      'track: engine 12, web 11',
    ]);
  });
```
with:
```ts
describe('strideMismatches', () => {
  test('is empty when the engine agrees and names each disagreement', () => {
    expect(strideMismatches({ drone: 6, vehicle: 4, fleet: 5, track: 11, link: 4 })).toEqual([]);
    expect(strideMismatches({ drone: 6, vehicle: 4, fleet: 5, track: 12, extra: 2 })).toEqual([
      'extra: engine 2, web none',
      'link: engine none, web 4',
      'track: engine 12, web 11',
    ]);
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine frame` and `cd web && npm test`
Expected:
- The Rust run fails to compile: cannot find value `LINK_STRIDE` in this scope; no method named `write_custody_links` found for struct `Sim`.
- vitest fails in `frame.test.ts` with `AssertionError: expected [ 'link: engine 4, web none' ] to deeply equal []`.

- [ ] **Step 3: Add the link layer to the engine, the WASM facade and the transport**

In `crates/skein-engine/src/frame.rs`, after:
```rust
use crate::DT;
use crate::sim::Sim;
use crate::vehicles;
```
insert:
```rust
use skein_autonomy::Duty;
use skein_model::msg::TrackId;
```

In `crates/skein-engine/src/frame.rs`, after:
```rust
/// station's tracks in identity order, with the position covariance (m²) and the age since the
/// last contributing measurement (s). `u` is the terrain height under the track.
pub const TRACK_STRIDE: usize = 11;
```
insert:
```rust
/// `drone, origin, seq, kind` — custody links (spec §7.2): each drone holding a slot, and the
/// operator track it holds, in drone order. `kind` is 0 for custody and 1 while handing over
/// (make-before-break), so both links show during a handoff.
pub const LINK_STRIDE: usize = 4;
/// A custodian's own track matches the operator track with its identity, or failing that the
/// operator track nearest its estimate within this distance, m.
pub const LINK_MATCH_M: f64 = 100.0;
```

In `crates/skein-engine/src/frame.rs`, before:
```rust
    pub fn write_fleet_picture(&self, out: &mut Vec<f32>) {
        out.clear();
        let now = self.tick();
```
insert:
```rust
    /// The operator track a custodian holds: the one with the same identity, or the nearest to the
    /// custodian's own estimate within `LINK_MATCH_M`. Presentation only.
    fn operator_track_for(&self, own: TrackId, pos: skein_model::geom::Vec2) -> Option<TrackId> {
        let picture = self.operator_picture();
        if picture.binary_search_by(|t| t.id.cmp(&own)).is_ok() {
            return Some(own);
        }
        picture
            .iter()
            .map(|t| (t.id, (t.est.pos() - pos).norm()))
            .filter(|(_, d)| *d <= LINK_MATCH_M)
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(id, _)| id)
    }

    pub fn write_custody_links(&self, out: &mut Vec<f32>) {
        out.clear();
        for d in self.drones() {
            let Some(b) = d.brain.custody() else { continue };
            let (slot, kind) = match b.duty() {
                Duty::Custody { slot, .. } => (slot, 0.0),
                Duty::Handover { slot, .. } => (slot, 1.0),
                Duty::Search { .. } => continue,
            };
            let Some(own) = b.perception().track(slot.track) else {
                continue;
            };
            if let Some(id) = self.operator_track_for(own.id, own.est.pos()) {
                out.extend_from_slice(&[d.id as f32, id.origin as f32, id.seq as f32, kind]);
            }
        }
    }
```

In `crates/skein-wasm/src/lib.rs`, replace:
```rust
//! Browser facade over the Skein engine. Thin by design: all behavior lives in `skein-engine`.

use skein_engine::frame::{DRONE_STRIDE, FLEET_STRIDE, TRACK_STRIDE, VEHICLE_STRIDE};
use skein_engine::scenario::ScenarioBundle;
use skein_engine::sim::Sim;
use skein_model::msg::{OperatorInput, ScheduledInput};
```
with:
```rust
//! Browser facade over the Skein engine. Thin by design: all behavior lives in `skein-engine`.

use skein_engine::frame::{DRONE_STRIDE, FLEET_STRIDE, LINK_STRIDE, TRACK_STRIDE, VEHICLE_STRIDE};
use skein_engine::scenario::ScenarioBundle;
use skein_engine::sim::Sim;
use skein_model::msg::{OperatorInput, ScheduledInput};
```

In `crates/skein-wasm/src/lib.rs`, replace:
```rust
    #[wasm_bindgen(js_name = frameStrides)]
    pub fn frame_strides() -> String {
        format!(
            r#"{{"drone":{DRONE_STRIDE},"vehicle":{VEHICLE_STRIDE},"fleet":{FLEET_STRIDE},"track":{TRACK_STRIDE}}}"#
        )
    }
```
with:
```rust
    #[wasm_bindgen(js_name = frameStrides)]
    pub fn frame_strides() -> String {
        format!(
            r#"{{"drone":{DRONE_STRIDE},"vehicle":{VEHICLE_STRIDE},"fleet":{FLEET_STRIDE},"track":{TRACK_STRIDE},"link":{LINK_STRIDE}}}"#
        )
    }
```

In `crates/skein-wasm/src/lib.rs`, before:
```rust
    #[wasm_bindgen(js_name = fleetPicture)]
    pub fn fleet_picture(&mut self) -> js_sys::Float32Array {
        self.sim.write_fleet_picture(&mut self.scratch);
```
insert:
```rust
    #[wasm_bindgen(js_name = custodyLinks)]
    pub fn custody_links(&mut self) -> js_sys::Float32Array {
        self.sim.write_custody_links(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }
```

In `web/src/transport/frame.ts`, replace:
```ts
export const VEHICLE_STRIDE = 4; // e, n, u, heading
export const FLEET_STRIDE = 5; // id, e, n, u, age_s
export const TRACK_STRIDE = 11; // origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s
export const HEADING_OFFSET = 3;

/** Field offsets within one operator track. */
export const TRACK = { origin: 0, seq: 1, e: 2, n: 3, u: 4, ve: 5, vn: 6, cee: 7, cen: 8, cnn: 9, age: 10 } as const;

export const STRIDES: Readonly<Record<string, number>> = {
  drone: DRONE_STRIDE,
  vehicle: VEHICLE_STRIDE,
  fleet: FLEET_STRIDE,
  track: TRACK_STRIDE,
};

/** Layers whose stride differs between the engine (`WasmSim.frameStrides()`) and this file. */
```
with:
```ts
export const VEHICLE_STRIDE = 4; // e, n, u, heading
export const FLEET_STRIDE = 5; // id, e, n, u, age_s
export const TRACK_STRIDE = 11; // origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s
export const LINK_STRIDE = 4; // drone, origin, seq, kind (0 custody, 1 handover)
export const HEADING_OFFSET = 3;

/** Field offsets within one operator track. */
export const TRACK = { origin: 0, seq: 1, e: 2, n: 3, u: 4, ve: 5, vn: 6, cee: 7, cen: 8, cnn: 9, age: 10 } as const;

/** Field offsets within one custody link. */
export const LINK = { drone: 0, origin: 1, seq: 2, kind: 3 } as const;

export const STRIDES: Readonly<Record<string, number>> = {
  drone: DRONE_STRIDE,
  vehicle: VEHICLE_STRIDE,
  fleet: FLEET_STRIDE,
  track: TRACK_STRIDE,
  link: LINK_STRIDE,
};

/** Layers whose stride differs between the engine (`WasmSim.frameStrides()`) and this file. */
```

In `web/src/transport/frame.ts`, after:
```ts
  fleet: Float32Array;
  /** The operator picture, in track-identity order. */
  tracks: Float32Array;
```
insert:
```ts
  /** Custody links from custodian drones to the operator tracks they hold, in drone order. */
  links: Float32Array;
```

In `web/src/worker/sim.worker.ts`, replace:
```ts
    vehicles: s.vehicles(),
    fleet: s.fleetPicture(),
    tracks: s.operatorTracks(),
    stats: { stepMs, ticksStepped },
  };
  // wasm-bindgen copies each array into a fresh ArrayBuffer, so transferring is safe.
  const buffers = [frame.drones.buffer, frame.vehicles.buffer, frame.fleet.buffer, frame.tracks.buffer] as ArrayBuffer[];
  post({ type: 'frame', frame }, buffers);
}
```
with:
```ts
    vehicles: s.vehicles(),
    fleet: s.fleetPicture(),
    tracks: s.operatorTracks(),
    links: s.custodyLinks(),
    stats: { stepMs, ticksStepped },
  };
  // wasm-bindgen copies each array into a fresh ArrayBuffer, so transferring is safe.
  const buffers = [
    frame.drones.buffer,
    frame.vehicles.buffer,
    frame.fleet.buffer,
    frame.tracks.buffer,
    frame.links.buffer,
  ] as ArrayBuffer[];
  post({ type: 'frame', frame }, buffers);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
cargo test -p skein-engine frame && cargo test -p skein-wasm
cd web && npm run wasm && npm test && npm run typecheck && npm run lint && npm run build && npm run smoke && cd ..
```

Expected: PASS, including `custody_links_join_custodians_to_operator_tracks`, the WASM strides test, the updated `strideMismatches` test and the 8 existing smoke tests (the stride check now expects `link: 4`).

- [ ] **Step 5: Lint, check parity, commit**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
bash tools/parity/parity.sh
git add crates/skein-engine/src/frame.rs crates/skein-wasm/src/lib.rs web/src/transport/frame.ts \
  web/src/worker/sim.worker.ts web/e2e/smoke.spec.ts web/src/transport/frame.test.ts
git commit -m "feat(engine): add custody links to the frame"
```

Expected: six `parity ok` lines. Frames are not part of the digest.

---


### Task 13: Custody links in the scene, and Valley Watch (M1) as the default scenario

**Files:**
- Modify: `web/src/App.tsx`
- Modify: `web/src/scene/Drones.tsx`
- Create: `web/src/scene/Links.tsx`
- Modify: `web/src/scene/Scene.tsx`
- Create: `web/src/scene/linkSegments.ts`
- Modify: `web/src/scene/palette.ts`
- Modify: `web/src/transport/types.ts`
- Modify: `web/e2e/smoke.spec.ts`
- Create: `web/src/scene/linkSegments.test.ts`

**Interfaces:**
- Consumes: `Frame.links`, `LINK`, `LINK_STRIDE` (Task 12); `DRONE_STRIDE`, `TRACK`, `TRACK_STRIDE`, `alphaAt`, `interpolateInto` and `interpolateTracksInto` (M0, M1a); `useStore`; `COLORS`.
- Produces:
  - `web/src/scene/linkSegments.ts`:
    - `LinkCounts { custody, handover }`;
    - `findTrack(tracks, count, origin, seq) -> number`, a binary search over the ascending picture;
    - `linkSegmentsInto(custody, handover, counts, links, drones, droneCount, tracks, trackCount, lift) -> LinkCounts`.
  - `Links` (React), with `MAX_LINKS = 128`.
  - `COLORS.friendly` (`#4da3ff`, the existing drone colour), now shared by drones and links.
  - `DEFAULT_SCENARIO = '/valley-watch.json'`.
  - TypeScript types for the decision record in `web/src/transport/types.ts`, the shape `query('drone', id)` returns:
    - `TrackId`, `SlotId`, `Claim`;
    - `Activity`, `Reason`, `Alternative`;
    - `DecisionRecord`.

**The first visible increment of custody.** Each link is a line from a custodian drone to the operator track it holds, in the friendly colour. While a custodian hands over (make-before-break), its link stays but dimmer, beside the new custodian's (spec §7.2).
- **Positions.** Both ends come from the same interpolated drone and track positions the scene already draws, so links move smoothly between 10 Hz frames.
- **Lines.** Links use three's bundled `LineSegments2` at 2 px, because WebGL ignores line widths above 1 px. That meets §9's 1.5 px minimum for lines that must survive video.
- **Allocation.** The helper writes into preallocated buffers, so the frame loop never allocates.

The app now opens Valley Watch (M1). M1c's symbols, lenses and "Why?" panel build on this. The smoke test checks that links appear, and that a linked drone's decision record comes back through the query path.

- [ ] **Step 1: Write the failing tests**

In `web/e2e/smoke.spec.ts`, replace:
```ts
type PatrolInput = { SetPatrolArea: { center: { e: number; n: number }; radius: number } };

interface TestStore {
  getState(): {
    curr: { tick: number; drones: Float32Array; vehicles: Float32Array; tracks: Float32Array } | null;
    session: {
      durationTicks: number;
      drones: number;
```
with:
```ts
type PatrolInput = { SetPatrolArea: { center: { e: number; n: number }; radius: number } };

interface TestDroneInfo {
  record: { activity: string; slot: unknown; alternatives: unknown[]; claims: unknown[]; reason: unknown };
}

interface TestStore {
  getState(): {
    curr: {
      tick: number;
      drones: Float32Array;
      vehicles: Float32Array;
      tracks: Float32Array;
      links: Float32Array;
    } | null;
    session: {
      durationTicks: number;
      drones: number;
```

In `web/e2e/smoke.spec.ts`, replace:
```ts
      scenario: { name: string };
      frameStrides: Record<string, number>;
    } | null;
    transport: { send(input: PatrolInput): void; query(kind: 'digest', id: number): Promise<string> } | null;
    playing: boolean;
    seek(tick: number): Promise<void>;
    setRate(ticksPerSecond: number): void;
```
with:
```ts
      scenario: { name: string };
      frameStrides: Record<string, number>;
    } | null;
    transport: {
      send(input: PatrolInput): void;
      query(kind: 'digest', id: number): Promise<string>;
      query(kind: 'drone', id: number): Promise<TestDroneInfo | null>;
    } | null;
    playing: boolean;
    seek(tick: number): Promise<void>;
    setRate(ticksPerSecond: number): void;
```

In `web/e2e/smoke.spec.ts`, before:
```ts
test('seeking lands exactly on the requested tick and past the end clamps', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
```
insert:
```ts
test('Valley Watch draws custody links and explains a custodian', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  // A headless run (skein run, seed 1) has its first custodian within the first two seconds.
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.links.length ?? 0) > 0, undefined, {
    timeout: 30_000,
  });
  const result = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    const links = Array.from(s.curr!.links);
    // LINK_STRIDE (4): drone, origin, seq, kind.
    const info = await s.transport!.query('drone', links[0]);
    return { floats: links.length, info };
  });
  expect(result.floats % 4).toBe(0);
  expect(['Custody', 'Handover']).toContain(result.info!.record.activity);
  expect(result.info!.record.slot).not.toBeNull();
  expect(result.info!.record.alternatives.length).toBeGreaterThan(0);
  expect(result.info!.record.alternatives.length).toBeLessThanOrEqual(3);
  expect(errors).toEqual([]);
});
```

Create `web/src/scene/linkSegments.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { type LinkCounts, findTrack, linkSegmentsInto } from './linkSegments';

/** Drone `id` at (e, n, u); other fields fixed. Drones are listed in id order. */
function drone(e: number, n: number, u: number): number[] {
  return [e, n, u, 0, 0, 3];
}

/** An operator track with identity (origin, seq) at (e, n) on ground height u. */
function track(origin: number, seq: number, e: number, n: number, u: number): number[] {
  return [origin, seq, e, n, u, 0, 0, 25, 0, 25, 0];
}

describe('findTrack', () => {
  test('finds identities by binary search over the ascending picture', () => {
    const t = new Float32Array([...track(1, 0, 0, 0, 0), ...track(1, 4, 0, 0, 0), ...track(3, 2, 0, 0, 0)]);
    expect(findTrack(t, 3, 1, 4)).toBe(1);
    expect(findTrack(t, 3, 3, 2)).toBe(2);
    expect(findTrack(t, 3, 2, 0)).toBe(-1);
    expect(findTrack(t, 0, 1, 0)).toBe(-1);
  });
});

describe('linkSegmentsInto', () => {
  const drones = new Float32Array([...drone(100, 200, 900), ...drone(300, 400, 950)]);
  const tracks = new Float32Array([...track(1, 0, 1000, 2000, 500), ...track(2, 7, 1500, 2500, 520)]);

  test('joins each custodian to its operator track and separates handovers', () => {
    // Drone 1 holds (2, 7); drone 2 hands (2, 7) over; drone 2 also names a track not in the frame.
    const links = new Float32Array([1, 2, 7, 0, 2, 2, 7, 1, 2, 9, 9, 0]);
    const custody = new Float32Array(4 * 6);
    const handover = new Float32Array(4 * 6);
    const counts: LinkCounts = { custody: -1, handover: -1 };
    linkSegmentsInto(custody, handover, counts, links, drones, 2, tracks, 2, 6);
    expect(counts).toEqual({ custody: 1, handover: 1 });
    // three.js: x = e, y = u, z = −n; the track end is lifted 6 m.
    expect(Array.from(custody.slice(0, 6))).toEqual([100, 900, -200, 1500, 526, -2500]);
    expect(Array.from(handover.slice(0, 6))).toEqual([300, 950, -400, 1500, 526, -2500]);
  });

  test('skips links that do not fit and drones the frame lacks', () => {
    const links = new Float32Array([1, 1, 0, 0, 1, 2, 7, 0, 5, 1, 0, 0]);
    const custody = new Float32Array(6);
    const handover = new Float32Array(6);
    const counts: LinkCounts = { custody: 0, handover: 0 };
    linkSegmentsInto(custody, handover, counts, links, drones, 2, tracks, 2, 0);
    // The first link fits; the second exceeds the buffer; drone 5 is not in the frame.
    expect(counts).toEqual({ custody: 1, handover: 0 });
    expect(Array.from(custody)).toEqual([100, 900, -200, 1000, 500, -2000]);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd web && npm test`
Expected: FAIL in `linkSegments.test.ts` with "Cannot find module './linkSegments'".

- [ ] **Step 3: Draw the links and open Valley Watch (M1)**

In `web/src/App.tsx`, replace:
```tsx
import { Hud } from './ui/Hud';
import { Timeline } from './ui/Timeline';

export const DEFAULT_SCENARIO = '/valley-watch-m0.json';

function startParams(): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(window.location.search);
```
with:
```tsx
import { Hud } from './ui/Hud';
import { Timeline } from './ui/Timeline';

export const DEFAULT_SCENARIO = '/valley-watch.json';

function startParams(): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(window.location.search);
```

In `web/src/scene/Drones.tsx`, after:
```tsx
import { DRONE_STRIDE, HEADING_OFFSET, alphaAt, interpolateInto } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { headingToYaw } from './coords';
```
insert:
```tsx
import { COLORS } from './palette';
```

In `web/src/scene/Drones.tsx`, replace:
```tsx
  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, count]} frustumCulled={false}>
      <meshBasicMaterial color="#4da3ff" />
    </instancedMesh>
  );
}
```
with:
```tsx
  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, count]} frustumCulled={false}>
      <meshBasicMaterial color={COLORS.friendly} />
    </instancedMesh>
  );
}
```

Create `web/src/scene/Links.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { useStore } from '../state/store';
import { DRONE_STRIDE, HEADING_OFFSET, TRACK_STRIDE, alphaAt, interpolateInto, interpolateTracksInto } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { type LinkCounts, linkSegmentsInto } from './linkSegments';
import { COLORS } from './palette';

/** Most links drawn per kind: one per drone. */
export const MAX_LINKS = 128;
/** Screen-space width, px: at least 1.5 px so links survive video (spec §9 rule 9). */
const LINK_WIDTH_PX = 2;
/** Links end this far above the terrain under the track, like the track overlays, m. */
const LIFT_M = 6;

interface Segments {
  line: LineSegments2;
  positions: Float32Array;
  geometry: LineSegmentsGeometry;
  material: LineMaterial;
}

function segments(opacity: number): Segments {
  const positions = new Float32Array(MAX_LINKS * 6);
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(positions);
  const material = new LineMaterial({
    color: COLORS.friendly,
    linewidth: LINK_WIDTH_PX,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
  });
  const line = new LineSegments2(geometry, material);
  line.frustumCulled = false;
  line.renderOrder = 9;
  return { line, positions, geometry, material };
}

function show(s: Segments, count: number, width: number, height: number): void {
  s.geometry.instanceCount = count;
  const start = s.geometry.getAttribute('instanceStart') as unknown as { data: { needsUpdate: boolean } };
  start.data.needsUpdate = true;
  s.material.resolution.set(width, height);
}

/**
 * Custody links (spec §7.2): a line from each custodian drone to the operator track it holds.
 * While a custodian hands its slot over (make-before-break), its link stays, dimmer, beside the
 * new custodian's.
 */
export function Links({ session }: { session: SessionInfo }) {
  const scratch = useMemo(
    () => ({
      custody: segments(0.85),
      handover: segments(0.4),
      drones: new Float32Array(session.drones * DRONE_STRIDE),
      tracks: new Float32Array(256 * TRACK_STRIDE),
      counts: { custody: 0, handover: 0 } as LinkCounts,
    }),
    [session.drones],
  );
  useEffect(
    () => () => {
      for (const s of [scratch.custody, scratch.handover]) {
        s.geometry.dispose();
        s.material.dispose();
      }
    },
    [scratch],
  );

  useFrame((state) => {
    const { prev, curr, prevAt, currAt } = useStore.getState();
    if (!prev || !curr) return;
    const alpha = alphaAt(performance.now(), prevAt, currAt);
    interpolateInto(scratch.drones, prev.drones, curr.drones, DRONE_STRIDE, HEADING_OFFSET, alpha);
    const trackCount = interpolateTracksInto(scratch.tracks, prev.tracks, curr.tracks, alpha);
    const droneCount = Math.min(session.drones, Math.floor(curr.drones.length / DRONE_STRIDE));
    const c = linkSegmentsInto(
      scratch.custody.positions,
      scratch.handover.positions,
      scratch.counts,
      curr.links,
      scratch.drones,
      droneCount,
      scratch.tracks,
      trackCount,
      LIFT_M,
    );
    const { width, height } = state.size;
    show(scratch.custody, c.custody, width, height);
    show(scratch.handover, c.handover, width, height);
  });

  return (
    <>
      <primitive object={scratch.custody.line} />
      <primitive object={scratch.handover.line} />
    </>
  );
}
```

In `web/src/scene/Scene.tsx`, after:
```tsx
import { tileCenter } from './coords';
import { Drones } from './Drones';
import { GroundStation } from './GroundStation';
```
insert:
```tsx
import { Links } from './Links';
```

In `web/src/scene/Scene.tsx`, after:
```tsx
      <GroundStation session={session} />
      <Vehicles session={session} />
      <Tracks />
```
insert:
```tsx
      <Links session={session} />
```

Create `web/src/scene/linkSegments.ts`:
```ts
import { DRONE_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';

/** How many segments `linkSegmentsInto` wrote into each buffer. */
export interface LinkCounts {
  custody: number;
  handover: number;
}

/** The index of the operator track with identity (origin, seq), or -1. Tracks ascend by identity. */
export function findTrack(tracks: Float32Array, count: number, origin: number, seq: number): number {
  let lo = 0;
  let hi = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const o = tracks[mid * TRACK_STRIDE + TRACK.origin];
    const s = tracks[mid * TRACK_STRIDE + TRACK.seq];
    if (o === origin && s === seq) return mid;
    if (o < origin || (o === origin && s < seq)) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

/**
 * Custody links (spec §7.2) as line segments in three.js coordinates, from each custodian drone
 * to the operator track it holds, lifted `lift` metres at the track end. Links whose drone or track
 * is not in this frame are skipped. Custody links go to `custody`, links of drones handing over
 * (make-before-break) to `handover`; each segment is six floats. Writes into preallocated buffers
 * so the frame loop never allocates.
 */
export function linkSegmentsInto(
  custody: Float32Array,
  handover: Float32Array,
  counts: LinkCounts,
  links: Float32Array,
  drones: Float32Array,
  droneCount: number,
  tracks: Float32Array,
  trackCount: number,
  lift: number,
): LinkCounts {
  counts.custody = 0;
  counts.handover = 0;
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    const d = links[i + LINK.drone] - 1;
    const t = findTrack(tracks, trackCount, links[i + LINK.origin], links[i + LINK.seq]);
    if (d < 0 || d >= droneCount || t < 0) continue;
    const isHandover = links[i + LINK.kind] === 1;
    const out = isHandover ? handover : custody;
    const k = isHandover ? counts.handover : counts.custody;
    if ((k + 1) * 6 > out.length) continue;
    const od = d * DRONE_STRIDE;
    const ot = t * TRACK_STRIDE;
    const o = k * 6;
    out[o] = drones[od];
    out[o + 1] = drones[od + 2];
    out[o + 2] = -drones[od + 1];
    out[o + 3] = tracks[ot + TRACK.e];
    out[o + 4] = tracks[ot + TRACK.u] + lift;
    out[o + 5] = -tracks[ot + TRACK.n];
    if (isHandover) counts.handover++;
    else counts.custody++;
  }
  return counts;
}
```

In `web/src/scene/palette.ts`, after:
```ts
/** Colours carry meaning and are defined once (spec §9 rule 1). */
export const COLORS = {
```
insert:
```ts
  /** Own drones and their custody links: friendly. */
  friendly: '#4da3ff',
```

In `web/src/transport/types.ts`, replace:
```ts
  frameStrides: Record<string, number>;
}

export interface DroneInfo {
  id: number;
  pos: { e: number; n: number; u: number };
  vel: { e: number; n: number; u: number };
  record: { activity: 'Idle' | 'Patrol'; target: Vec2 | null; reason: string; last_change_tick: number };
  command: { goal: Vec2; agl: number; speed: number } | null;
}
```
with:
```ts
  frameStrides: Record<string, number>;
}

export interface TrackId {
  origin: number;
  seq: number;
}

/** Mirrors `skein_model::msg::SlotId`. */
export interface SlotId {
  track: TrackId;
  index: number;
}

/** Mirrors `skein_model::msg::Claim`. */
export interface Claim {
  holder: number;
  slot: SlotId | null;
  bid: number;
  tick: number;
}

export type Activity = 'Idle' | 'Patrol' | 'Search' | 'Custody' | 'Handover';

/** Mirrors `skein_model::view::Reason` (serde externally tagged JSON). */
export type Reason =
  | 'None'
  | 'Started'
  | 'ReachedWaypoint'
  | 'NewPatrolArea'
  | 'ReachedCell'
  | 'BetterCell'
  | 'TrackLost'
  | { Won: { slot: SlotId; from: number | null } }
  | { Outbid: { by: number; los_loss_s: number | null } }
  | { HandedOver: { to: number } }
  | { HandoverTimedOut: { to: number } }
  | { LeaseExpired: { slot: SlotId } };

/** Mirrors `skein_model::view::Alternative`. */
export type Alternative =
  | { Hold: { slot: SlotId; priority: number; visibility: number; travel: number; continuity: number; score: number } }
  | {
      Search: {
        cell: number;
        priority: number;
        staleness_s: number | null;
        travel_cost: number;
        penalty: number;
        score: number;
      };
    };

/** Mirrors `skein_model::view::DecisionRecord` (spec §6.7). */
export interface DecisionRecord {
  activity: Activity;
  target: Vec2 | null;
  slot: SlotId | null;
  reason: Reason;
  last_change_tick: number;
  alternatives: Alternative[];
  claims: Claim[];
  nis: number | null;
}

export interface DroneInfo {
  id: number;
  pos: { e: number; n: number; u: number };
  vel: { e: number; n: number; u: number };
  record: DecisionRecord;
  command: { goal: Vec2; agl: number; speed: number } | null;
}
```

- [ ] **Step 4: Run the web checks**

```bash
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke && cd ..
```

Expected:
- vitest: 48 tests pass, including `finds identities by binary search over the ascending picture`, `joins each custodian to its operator track and separates handovers` and `skips links that do not fit and drones the frame lacks`.
- Playwright: 9 smoke tests pass, including `Valley Watch draws custody links and explains a custodian`.
- No console errors.

- [ ] **Step 5: Look at it**

Run `cd web && npm run dev` and open http://localhost:5190. Within a few simulated seconds, blue lines join drones to yellow track ellipses. At 5:00, the prototype showed 14 custody links. At a ridge or a crossing, a dimmer second line appears briefly while custody passes between drones.

- [ ] **Step 6: Commit**

```bash
git add web/src/App.tsx web/src/scene/Drones.tsx web/src/scene/Links.tsx web/src/scene/Scene.tsx \
  web/src/scene/linkSegments.ts web/src/scene/palette.ts web/src/transport/types.ts \
  web/e2e/smoke.spec.ts web/src/scene/linkSegments.test.ts
git commit -m "feat(web): draw custody links and open Valley Watch (M1) by default"
```

---


### Task 14: Measure, record the M1b release note and study note, and update the roadmap

**Files:**
- Modify: `web/e2e/perf.spec.ts`
- Create: `tools/perf/wasm-tick.mjs`
- Modify: `CLAUDE.md`
- Create: `docs/releases/m1b.md`
- Create: `docs/study/m1b-search-and-custody.md`
- Modify: `docs/roadmap.md`

**Interfaces:**
- Consumes: the CLI (`run`, `bench`, `handoff`, `check-custody`), the Crossing, straight-road, auction and M1a crossing tests, `docs/metrics/*.json`, the Node WASM package that `tools/parity/parity.sh` builds, and the web perf probe.
- Produces:
  - `tools/perf/wasm-tick.mjs SCENARIO [SEED]`, which prints one JSON line: `meanTickMs`, `worstWindowMs` (the slowest 100-tick window) and `snapshotBytes` at the end of the run.
  - The M1b release note, the M1b study note and the roadmap status.

- [ ] **Step 1: Point the perf probe at Valley Watch (M1), add the WASM tick probe, list the new checks**

In `web/e2e/perf.spec.ts`, replace:
```ts
  };
}

test('@perf M1a on Valley Watch', async ({ page }) => {
  const t0 = Date.now();
  await page.goto('/?scenario=/valley-watch-m0.json&seed=1');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: PerfStore }).__skeinStore.getState().curr !== null);
  const timeToFirstFrameMs = Date.now() - t0;
```
with:
```ts
  };
}

test('@perf M1b on Valley Watch', async ({ page }) => {
  const t0 = Date.now();
  await page.goto('/?scenario=/valley-watch.json&seed=1');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: PerfStore }).__skeinStore.getState().curr !== null);
  const timeToFirstFrameMs = Date.now() - t0;
```

In `web/e2e/perf.spec.ts`, replace:
```ts
  const out = { timeToFirstFrameMs, ...result, measuredAt: new Date().toISOString() };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/perf-m1a.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
  expect(result.frames).toBeGreaterThan(0);
});
```
with:
```ts
  const out = { timeToFirstFrameMs, ...result, measuredAt: new Date().toISOString() };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/perf-m1b.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
  expect(result.frames).toBeGreaterThan(0);
});
```

Create `tools/perf/wasm-tick.mjs`:
```js
#!/usr/bin/env node
// WASM engine-tick cost and snapshot size for one scenario, run in Node without rendering (spec
// §8.2 "Engine tick, WASM"). Build the Node package first (bash tools/parity/parity.sh does).
// Usage: node tools/perf/wasm-tick.mjs SCENARIO [SEED]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { WasmSim } = require('../../crates/skein-wasm/pkg-node/skein_wasm.js');

const path = process.argv[2];
if (!path) throw new Error('usage: node tools/perf/wasm-tick.mjs SCENARIO [SEED]');
const seed = BigInt(process.argv[3] ?? '1');
const scenarioJson = readFileSync(path, 'utf8');
const scenario = JSON.parse(scenarioJson);
const headerPath = join(dirname(path), scenario.terrain);
const headerJson = readFileSync(headerPath, 'utf8');
const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
const roadsJson = readFileSync(join(dirname(path), scenario.roads), 'utf8');

const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, seed);
const ticks = Math.round(scenario.duration_s * 10);
let worstWindowMs = 0;
const start = performance.now();
for (let done = 0; done < ticks; done += 100) {
  const n = Math.min(100, ticks - done);
  const t = performance.now();
  sim.stepN(n);
  worstWindowMs = Math.max(worstWindowMs, (performance.now() - t) / n);
}
const meanTickMs = (performance.now() - start) / ticks;
const snapshotBytes = sim.snapshot().length;
console.log(JSON.stringify({ scenario: sim.scenarioName(), ticks, meanTickMs, worstWindowMs, snapshotBytes }));
```

In `CLAUDE.md`, after:
```markdown
- `python tools/check_boundary.py` — information boundary between crates
- `bash tools/parity/parity.sh` — native vs WASM digest parity
- `bash tools/metrics/summaries.sh` — regenerate the committed per-scenario metrics (CI runs `--check`)
```
insert:
```markdown
- `./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100` — Ridge Handoff
- `./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0` — tall-ridge diagnostic (not gated)
- `./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80`
- `node tools/perf/wasm-tick.mjs scenarios/valley-watch.json` — WASM tick and snapshot size (after parity)
```

Run: `cd web && npm run typecheck && npm run lint && cd ..`
Expected: no errors.

- [ ] **Step 2: Measure**

Run each and keep the outputs:
```bash
cargo build --release -p skein-cli
./target/release/skein bench --scenario scenarios/valley-watch.json --ticks 12000
./target/release/skein bench --scenario scenarios/valley-watch-m0.json --ticks 12000
./target/release/skein bench --scenario scenarios/valley-watch.json --ticks 1000 --drones 200
./target/release/skein bench --scenario scenarios/valley-watch.json --ticks 500 --drones 500
time ./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100
time ./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0
time ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
cargo test --release -p skein-engine --test crossing -- --nocapture
cargo test -p skein-engine --test straight_road -- --nocapture
cargo test -p skein-autonomy --lib settles -- --nocapture
cargo test -p skein-autonomy --test crossing -- --nocapture
bash tools/parity/parity.sh
node tools/perf/wasm-tick.mjs scenarios/valley-watch.json
node tools/perf/wasm-tick.mjs scenarios/valley-watch-m0.json
cat docs/metrics/*.json
cd web && npm run wasm && npm run build && gzip -c dist/assets/*.wasm | wc -c && cd ..
ls -l scenarios/tiles/valley-of-fire/height.u16
cd web && PERF=1 npx playwright test --grep @perf --headed && cat test-results/perf-m1b.json && cd ..
git rev-parse --short HEAD
```

The browser measurement must run headed on the owner's machine: headless Chromium renders in software and understates the frame rate. For orientation, the prototype measured the following. Timings vary by a few per cent between runs; the rest is exact.

| Command | Prototype result |
|---|---|
| Native tick, Valley Watch (M1), 12,000 ticks | 779.5 µs (798.4 µs in another run) |
| Native tick, Valley Watch (M0) | 324.8 µs |
| Native tick at 200 / 500 drones | 5,069.6 µs / 24,112.6 µs |
| `skein handoff` | 100 successes, 49 handoffs, 49 in time; 0.39 s |
| `skein handoff --ridge-height 350` | 97 successes; 27 handoffs, 27 in time; 3 failed crossings, all with missed ticks (0 infeasible, 140 missed); 0.33 s |
| `skein check-custody` | mean 0.8275003472222222; 16.0 s |
| `wasm-tick.mjs`, Valley Watch (M1) | `meanTickMs` 0.851, `worstWindowMs` 1.100, `snapshotBytes` 1108862 |
| `wasm-tick.mjs`, Valley Watch (M0) | `meanTickMs` 0.399, `snapshotBytes` 109218 |
| Gzipped WASM | 196.04 kB (Vite's report) |
| Headless perf probe | `meanStepMs` 1.61; `timeToFirstFrameMs` 189 |
| Headless seeks | 1,603 → 4,440: 5,325 ms; 4,440 → 10,920: 10,507 ms; → 55: 96 ms; 55 → 12,000: 1,849 ms |

The printed test lines are quoted in Tasks 7, 9 and 11, and in the M1a release note (straight road; M1a crossing).

- [ ] **Step 3: Write the release note from the measurements**

Create `docs/releases/m1b.md` from this template.
- Every `…` and `<…>` slot is filled from the Step 2 outputs or the committed summaries, copied exactly. Values are truncated to the precision shown, never rounded up.
- Mark every missed budget as missed, both in the table and in Honest limits.

````markdown
# M1b Search and Custody — release note

Internal increment of M1 Custody. Engine source: <git rev-parse --short HEAD>. Measured on <machine> on <date>.

## What works
- Drones fly like small ISR multirotors: 15 m/s cruise, 20 m/s maximum, 5 m/s² in any direction, no
  turn-rate limit, 6 / 4 m/s climb / descent, and every command inside the 120–400 m operating band.
- Scenario files declare mission areas with priorities. Drones search them with a shared coverage
  grid (100 m cells, gossiped at 1 Hz, merged by maximum), flying to the stalest high-priority cell
  that no teammate is heading for.
- Every confirmed track yields custody slots (two in priority-2 areas). Drones allocate them with a
  consensus-based auction (CBBA, bundle length 1): bids combine priority, predicted visibility,
  travel and continuity; claims are gossiped, expire after 5 s unless refreshed, and a challenger
  must beat the holder by 10 %.
- Predicted visibility forecasts each track along the road graph over 20 s and checks terrain line of
  sight from candidate observation points at 150, 250 and 350 m. A drone beyond a ridge outbids the
  custodian before line of sight is lost, and the old custodian keeps watching until the new one
  reports (make-before-break).
- Only custodians report the tracks they hold; identity matches in report fusion are gated, private
  identities yield to reported ones, and merges fail closed.
- Every drone writes a decision record (activity, slot, reason, top three alternatives with score
  breakdowns, known claims, NIS), available through `query('drone', id)`.
- The web app opens Valley Watch (M1) and draws custody links from custodians to the operator tracks
  they hold; both links show during a handoff.
- Native and WASM runs produce identical per-tick digests for all six scenarios at full length.

## What changed since M1a (carried-forward items)
| Item | Resolution | Evidence |
|---|---|---|
| Identity collisions; ungated identity-first fusion | Gated identity matches (18.4207), public/private identities, custodian reporting | `one_identity_naming_two_vehicles_never_blends_them`; the M1b plan's 10-seed measurement |
| Custody definition | `CUSTODY_RULE` = a contributing measurement at most 5 s old, decided at the plan review (2026-09-25); every candidate rule reported | `custody_by_rule` in `docs/metrics/` |
| `merge_into` refreshed tracks when fusion failed | Fails closed | `a_failed_merge_leaves_the_survivor_untouched` |
| Operating floor not enforced | `min_operating_agl` 120 m on every command and observation point | `commanded_heights_below_the_operating_floor_are_raised_to_it` |
| Fusion cost scaled as reporters × receivers | Custodian reporting authority | Messages per drone-second in the table below |
| `SNAPSHOT_FORMAT` | 3 | `a_custody_world_resumes_identically_from_a_snapshot`; parity snapshot-resume |

## Custody (seed 1, `docs/metrics/`)
| Scenario | Policy | Custody | Breaks | Identity changes | Swaps (crowded) | Detected | Mean time to first detection | Mean / max error | Mean age | Messages / bytes per drone-second | Custody transfers |
|---|---|---|---|---|---|---|---|---|---|---|---|
| valley-watch | custody | … | … | … | … (…) | … of 12 | … s | … / … m | … s | … / … | … |
| valley-watch-m0 | patrol | … | … | … | … (…) | … of 12 | … s | … / … m | … s | … / … | … |
| ridge-handoff | custody | … | … | … | … (…) | … of 1 | … s | … / … m | … s | … / … | … |
| crossing | custody | … | … | … | … (…) | … of 4 | … s | … / … m | … s | … / … | … |
| test-ridges | patrol | … | … | … | … (…) | … of 4 | … s | … / … m | … s | … / … | … |
| straight-road | patrol | … | … | … | … (…) | … of 1 | … s | … / … m | … s | … / … | … |

Values are truncated, never rounded up; the uncut figures are in the summaries.

### Custody under each candidate rule (OWNER DECISION 1)
| Scenario | 3σ gate | Max age 5 s | Max age 10 s | Max σ 25 m | Max σ 50 m |
|---|---|---|---|---|---|
| valley-watch | … | … | … | … | … |
| valley-watch-m0 | … | … | … | … | … |
| test-ridges | … | … | … | … | … |
| straight-road | … | … | … | … | … |

## Behaviour checks (spec §8.1, §13)
- **Ridge Handoff**, 150 m ridge, seeds 1–100 (`skein handoff`, <wall time>): paste the JSON. The held
  vehicle stayed in some custodian's view from 300 m before the crest to 400 m past it in … of 100
  seeds (threshold 95); custody changed hands in … of them, … in time.
- **Tall-ridge diagnostic**, 350 m ridge, seeds 1–100 (`skein handoff --ridge-height 350 --seeds 100
  --min 0`, <wall time>; reported, not gated): paste the JSON. … of 100 in view; … failed crossings,
  … with every lost tick infeasible and … with a missed tick; lost ticks: … infeasible, … missed.
- **Valley Watch custody**, seeds 1–20 (`skein check-custody`, <wall time>): mean …, threshold 0.80
  (OWNER DECISION 2); paste the derivation line from Task 11 Step 5.
- **Convergence**: the property test passes (256 cases); paste the `auction:` line.
- **Crossing** (`cargo test --release -p skein-engine --test crossing -- --nocapture`): paste the
  printed line. Swaps are counted and reported, not gated.

## Estimator consistency
Straight road, 10 seeds (`cargo test -p skein-engine --test straight_road -- --nocapture`): paste the
printed lines. Not overconfident on steady road; maneuvering NEES above 4 is the IMM upgrade case
(spec §6.10).

## Budgets (spec §8.2)
| Budget | Target | Measured | Source |
|---|---|---|---|
| Engine tick, Valley Watch (M1), WASM | ≤ 3 ms | … ms (Node), … ms (headless Chromium) | `tools/perf/wasm-tick.mjs`; perf-m1b.json `meanStepMs` |
| Engine tick, Valley Watch (M1), native | — | … µs | skein bench --ticks 12000 |
| Render frame p95 | ≤ 16.7 ms | … ms | perf-m1b.json |
| Time to first frame | ≤ 3 s | … ms | perf-m1b.json |
| WASM size, gzipped | ≤ 1.5 MB | … bytes | gzip \| wc -c |
| Terrain tile | ≤ 5 MB | … bytes | ls -l |
| Seek within simulated time | ≤ 500 ms | … ms | perf-m1b.json `seeks` (backward) |
| Seek ahead of simulated time | ≤ 500 ms | … ms (… ticks): missed | perf-m1b.json `seeks` (forward) |

Snapshot size at the end of Valley Watch (M1): … bytes (`tools/perf/wasm-tick.mjs`); Valley Watch (M0):
… bytes.

## Scale probe (reported, not gated)
| Drones | Native mean tick, Valley Watch (M1) | Source |
|---|---|---|
| 50 | … µs | skein bench --ticks 12000 |
| 200 | … µs | skein bench --ticks 1000 --drones 200 |
| 500 | … µs | skein bench --ticks 500 --drones 500 |

## Honest limits
- Identity swaps concentrate where vehicles meet (Crossing: … of … swaps with another vehicle within
  100 m; Valley Watch: … of …). JPDA or multiple-hypothesis tracking is the upgrade (spec §6.10).
- Ridge Handoff: on the 150 m ridge custody changed hands in … of 100 seeds (… in time); in the others
  one custodian kept the vehicle in sight throughout. On a 350 m ridge the vehicle stayed in view in …
  of 100 seeds. The … failed crossings lost … ticks, … infeasible and … missed: terrain never hid the
  vehicle from every allowed observation point, so the losses are the algorithm's. In each, a lone
  custodian dropped out of view while flying to a lower point near the crest. Two contained fixes
  (hold height in transit; transit at the top observation altitude) recovered the tall ridge but
  raised Valley Watch identity changes by about 10 %, so neither shipped. Proposed fix: score
  observation points by what the drone sees on the way there (M1b plan, OWNER DECISION 4).
- Search scores staleness, not probability, and the forecast takes the straightest branch at every
  junction.
- Bundle length 1: a drone holds at most one slot.
- Snapshots are … bytes, dominated by coverage grids; seeking ahead of simulated time costs about …
  ms per 1,000 ticks and misses the 500 ms budget. Fix in M1c: look-ahead snapshots, thinned.
- Still open from M1a: maneuvering NEES (straight road …: the IMM case); a vehicle first seen within
  about 16 m of a tracked one is absorbed into its track; an instant reversal at a dead end
  occasionally breaks a track.

## Carried forward
- M1c: the "Why?" panel renders the decision records; operator inputs (priority watch areas, high
  priority) rebuild `MissionPublic`; look-ahead and thinned snapshots; custody summary in the HUD.
- M2: coverage and claim gossip under loss and partitions (leases retire silent holders); preserve
  `sent_tick` through relays.
- M4: per-class planners and flight models (orbit for fixed-wing); the sensor position in reported
  covariances becomes the navigation estimate.
- M1c or M5: transit-aware positioning for tall ridges, judged by the 350 m diagnostic together with
  Valley Watch identity changes.
- M5: the central assignment baseline on the same bids; the custody rules side by side over many
  seeds.
````

- [ ] **Step 4: Update the roadmap**

In `docs/roadmap.md`, replace the status block
```markdown
Status: **M1 Custody — in progress: M1a Sense and track complete; M1b Search and custody next** ·
[System design](specs/2026-09-24-skein-design.md) · [M0 plan](plans/2026-09-24-m0-foundations.md) ·
[M0 release note](releases/m0.md) · [M1a plan](plans/2026-09-24-m1a-sense-and-track.md) ·
[M1a release note](releases/m1a.md) · [M1a study note](study/m1a-sense-and-track.md)
```
with
```markdown
Status: **M1 Custody — in progress: M1a Sense and track and M1b Search and custody complete; M1c
Operator view and release next** ·
[System design](specs/2026-09-24-skein-design.md) · [M0 plan](plans/2026-09-24-m0-foundations.md) ·
[M0 release note](releases/m0.md) · [M1a plan](plans/2026-09-24-m1a-sense-and-track.md) ·
[M1a release note](releases/m1a.md) · [M1a study note](study/m1a-sense-and-track.md) ·
[M1b plan](plans/2026-09-24-m1b-search-and-custody.md) · [M1b release note](releases/m1b.md) ·
[M1b study note](study/m1b-search-and-custody.md)
```
In the M1 row, replace `In progress (M1a: sensing, tracking, fusion, operator picture)` with `In progress (M1a: sensing, tracking, fusion, operator picture; M1b: search, custody auction, anticipatory handoff, custody links)`.

Under "Open owner decisions", replace
```markdown
- Seek ahead of simulated time misses the 500 ms budget since M1a (see the M1a release note): fix in M1c
  with look-ahead snapshots, or earlier.
```
with
```markdown
- Seek ahead of simulated time misses the 500 ms budget since M1a, and M1b's snapshots are about
  1.1 MB (see the M1b release note): fix in M1c with look-ahead snapshots that are also thinned.
- ~~M1b owner decisions~~ — decided at the M1b plan review (2026-09-25):
  - Custody counts a vehicle only while an operator track holds it with a contributing measurement at
    most 5 s old: freshness plus accuracy against truth, never the track's own covariance.
  - The Valley Watch custody threshold is 0.80 (mean of seeds 1–20 minus two standard errors).
  - Drone flight values stay as planned, sourced from Blue UAS-cleared aircraft only (Skydio X10D,
    Parrot ANAFI USA).
  - Ridge Handoff is judged by continuous custodian view on the 150 m ridge; the handoff count and a
    350 m tall-ridge diagnostic are reported, not gated.
- Transit-aware positioning for tall ridges (the M1b named limit): M1c or M5.
```

- [ ] **Step 5: Write the study note**

Create `docs/study/m1b-search-and-custody.md` from this draft. It follows `docs/study/m1a-sense-and-track.md`, and the owner's `CLAUDE.md` requires one per milestone.
- Fill `<git rev-parse --short HEAD>` with Step 2's `git rev-parse --short HEAD` output, which is Task 13's commit. This task changes no Rust source, so the linked lines are the same at the final commit.
- Every number in the note comes from the committed metrics, a printed test or check output (Tasks 7, 9, 10, 11 and this task's Step 2), or the release note.

````markdown
# M1b Search and Custody — study note

A study note explains one milestone's mechanisms well enough to defend them in a technical
interview: the idea, the key equations, the tuning, the measured results, and where each piece
breaks. This one describes the M1b branch at `<git rev-parse --short HEAD>`; code links point at
that commit's line numbers. Every number comes from the committed metrics
([`docs/metrics/`](../metrics/)), a test's or check's printed output, or the
[M1b release note](../releases/m1b.md).

**How to use it.** Read a section, open its code links, run its test, then answer the questions in
§12 aloud before expanding the answers. If you can't explain a number in §10, reread the section
that produced it. The [M1a study note](m1a-sense-and-track.md) covers the sensing, tracking and
fusion this milestone builds on.

1. [The 60-second answer](#1-the-60-second-answer)
2. [One tick, end to end](#2-one-tick-end-to-end)
3. [Search: a coverage map that merges by maximum](#3-search-a-coverage-map-that-merges-by-maximum)
4. [Allocation: an auction with leases and hysteresis](#4-allocation-an-auction-with-leases-and-hysteresis)
5. [Anticipatory handoff](#5-anticipatory-handoff)
6. [Who reports, and identity collisions](#6-who-reports-and-identity-collisions)
7. [What counts as custody](#7-what-counts-as-custody)
8. [Flight that behaves like a multirotor](#8-flight-that-behaves-like-a-multirotor)
9. [Measuring it](#9-measuring-it)
10. [Numbers to know](#10-numbers-to-know)
11. [Where it breaks and what comes next](#11-where-it-breaks-and-what-comes-next)
12. [Questions to be able to answer](#12-questions-to-be-able-to-answer)
13. [Try it](#13-try-it)
14. [Further reading](#14-further-reading)

---

## 1. The 60-second answer

"Walk me through what you built in M1b":

> In M1a the drones could see and track vehicles, but they flew random patrols. M1b gives them a
> job: find the vehicles in the mission areas and keep every one in sight, with no central
> controller. Each drone keeps a map of when every 100 m cell was last observed and gossips it;
> merging takes the maximum, so the order and duplication of messages don't matter. Searchers fly
> to the stalest high-priority cell that no teammate is heading for. Every confirmed track becomes
> a custody slot, and the drones run a decentralized auction for the slots, CBBA with a bundle of
> one: a drone bids how well it could watch the vehicle over the next 20 seconds, claims expire
> unless refreshed, and a challenger has to beat the holder by 10 %. The bid looks ahead: it
> forecasts the vehicle along the road graph and checks terrain line of sight from candidate
> observation points, so a drone beyond a ridge outbids the current custodian before the ridge cuts
> its view, and the old custodian keeps watching until the new one reports. Only custodians report
> the tracks they hold, which cuts the message load, and identity matches in fusion are now gated,
> which fixed an identity-collision bug from M1a.
> Every drone explains its choice in a decision record. On Valley Watch, custody rose from 0.7832
> under patrol to 0.8725, and at the ridge the vehicle stayed in sight in 100 of 100 seeds.

---

## 2. One tick, end to end

The tick order is M1a's ([`Sim::step`](../../crates/skein-engine/src/sim.rs#L314)); what changed is
step 5, where every drone now runs the custody brain
([`decide`](../../crates/skein-autonomy/src/custody.rs#L535)):

```
5. every drone decides
   a. perception          predict -> fuse reports -> associate detections -> lifecycle -> merge
   b. follow renames      the held slot follows its track to a new identity
   c. gossip in           merge coverage (max) and claims (latest per holder)
   d. duty check          held track lost? handover finished or timed out?
   e. on its 1 Hz phase   test half the sensor footprint for coverage, gossip it
                          allocation round: re-bid or hand over; bid for a slot; or search
                          gossip own claim, known winners and search goal
   f. motion              searcher: goal cell at 250 m, cruise; custodian: observation point, max speed
   (every second)         heartbeat to the ground station, as in M0
   g. on its 2 Hz phase   report the held track, and unclaimed tracks at least 0.5 s old
   h. decision record     activity, slot, reason, top three alternatives, claims, NIS
```

Phases are staggered by drone id ([`LocalView::on_phase`](../../crates/skein-model/src/view.rs#L85)),
so the fleet's periodic work spreads evenly over the ten ticks of a second. The engine counts a
custody transfer whenever a drone wins a slot another drone held
([`custody_transfers`](../../crates/skein-engine/src/sim.rs#L79)).

---

## 3. Search: a coverage map that merges by maximum

**Key idea:** share *when* each place was last seen, and merge by taking the later time. That merge
can't go wrong, whatever the network does.

**The map.** The mission's grid is public: 100 m cells over the whole tile, and the search cells are
those whose centers lie in a mission area, each with its area's priority
([`search_cells`](../../crates/skein-model/src/mission.rs#L152)). Each drone keeps, for every cell,
the last tick it or a teammate observed it (`u32`, 0 for never).

**Observing.** Once a second a drone tests the cells whose centers lie within 600 m for
observability (field of regard plus terrain line of sight, the same `observable` the engine senses
with), marks the visible ones and gossips exactly those
([`Coverage::observe`](../../crates/skein-autonomy/src/search.rs#L51)). It tests one checkerboard
half per update, `(col + row + update) mod 2`, so a cell under a hovering drone is tested every two
seconds at half the line-of-sight cost.

**Merging** ([`Coverage::merge`](../../crates/skein-autonomy/src/search.rs#L37)):

$$
\text{seen}[c] \leftarrow \max(\text{seen}[c],\ t)
$$

Maximum is commutative, associative and idempotent: the coverage maps form a *join-semilattice*.
So any two drones that have received the same set of updates hold the same map, whatever order the
updates arrived in and however many times each arrived. This is a state-based CRDT (conflict-free
replicated data type), and the same property M1a's identity rule has: "the lower identity wins" is
a merge by *minimum*.

**Choosing a cell** ([`best_cells`](../../crates/skein-autonomy/src/search.rs#L77)). With staleness
`s` seconds, priority `p` and distance `d`:

$$
\text{score} = u(s)\cdot\frac{p}{1 + d/1000\,\text{m}}\cdot \pi,\qquad
u(s) = \frac{s}{s + 300\,\text{s}}\ \ (u = 1 \text{ if never seen}),\qquad
\pi = \begin{cases}0.25 & \text{within 600 m of a teammate's goal}\\ 1 & \text{otherwise}\end{cases}
$$

The spec's "staleness × priority ÷ travel cost" is unbounded in `s` and undefined for a cell never
seen; the saturating [`urgency`](../../crates/skein-autonomy/src/search.rs#L106) fixes both and puts
a search option on the same scale as a custody bid (priority times factors between 0 and 1), so one
decision record ranks them together. A drone keeps its goal until someone observes that cell or
another scores 1.5× higher ([`reselect`](../../crates/skein-autonomy/src/custody.rs#L452)): without
that ratio, two cells with nearly equal scores make a drone dither between them.

**Tuning and why.**

| Parameter | Value | Why |
|---|---|---|
| Cell | 100 m | Well under the 600 m footprint; 10,609 cells on the Valley of Fire tile |
| Footprint | 600 m, 2 interleaved halves | Tests what the sensor can see from search altitude at half the ray cost |
| Gossip | 1 Hz | Coverage changes slowly; merging makes delay harmless |
| Half-staleness | 300 s | A cell unseen for 5 minutes is half as urgent as one never seen |
| Travel scale | 1,000 m | A cell 1 km away scores half of one here |
| Teammate penalty | × 0.25 within 600 m | Spreads searchers without forbidding overlap |
| Reselect ratio | 1.5 | Hysteresis against dithering |

**Where it breaks.** Staleness is not probability: a vehicle that just vanished near a junction is
searched for like any stale cell. Spec §6.10's upgrade is a road-aware probability map, triggered
when reacquisition after a lost track is slow.

---

## 4. Allocation: an auction with leases and hysteresis

**Key idea:** every drone applies the same deterministic winner rule to the claims it has heard. If
two drones have heard the same claims, they agree on every winner, with no coordinator.

**Slots.** Each confirmed track has one custody slot, two when its position lies in a mission area of
priority at least 2 ([`priority`](../../crates/skein-autonomy/src/custody.rs#L169)); outside every
area its priority is 0.5, half an ordinary area's: it is still held, but its bids are halved.

**The bid** ([`bid`](../../crates/skein-autonomy/src/custody.rs#L196)):

$$
b = p \cdot V \cdot T \cdot (1 + c),\qquad T = \frac{1}{1 + d/500\,\text{m}},\qquad
c = 0.05 \text{ for the current holder, else } 0
$$

where `V` is the predicted visibility of §5 from the best observation point and `d` the distance to
it. A product, not a sum: a drone that cannot see the vehicle at all bids zero however close it is.

**Claims and winners.** A claim is `(holder, slot, bid, tick)`
([`Claim`](../../crates/skein-model/src/msg.rs#L57)). Each drone keeps the latest claim from every
drone ([`ClaimTable::merge`](../../crates/skein-autonomy/src/auction.rs#L23)), last-writer-wins per
holder, another semilattice. The winner of a slot is the highest unexpired bid, ties to the lower
drone id ([`winners`](../../crates/skein-autonomy/src/auction.rs#L43)). A claim expires when
`now − tick > lease` (5 s).

**Bidding.** A drone without a slot considers the slots of confirmed tracks within 3 km, nearest
first ([`bid_for_slot`](../../crates/skein-autonomy/src/custody.rs#L378)), and claims the best one it
can win ([`choose`](../../crates/skein-autonomy/src/auction.rs#L94)):

$$
\text{to\_beat}(s) = \begin{cases} 0 & s \text{ unclaimed}\\ b_{\text{winner}}(1 + h) & \text{otherwise}\end{cases},\qquad h = 0.10
$$

([`to_beat`](../../crates/skein-autonomy/src/auction.rs#L79)). The bid to beat is passed to the
observation planner as a floor, so most candidate points are rejected after a few rays.

**Why it settles.** On static bids, every change of hands raises that slot's winning bid by at least
10 %. Bids lie in [0.01, 1], so a slot can change hands at most ⌊ln 100 / ln 1.1⌋ = 48 times, and the
auction stops. In practice it is much faster: the property test
([`the_auction_converges_to_a_stable_conflict_free_assignment`](../../crates/skein-autonomy/src/auction.rs#L302))
checks settling within `drones × slots + 2` rounds, no reassignment afterwards, no slot held twice,
agreement between drones and maximality (an idle drone could not have won anything), and
[`the_auction_settles_within_a_few_rounds`](../../crates/skein-autonomy/src/auction.rs#L264) prints:

```text
auction: 5000 static cases of 1–12 drones × 1–10 slots settled after 2.16 rounds on average, 5 at worst
```

**Why leases.** Without expiry, a drone that falls silent (a partition in M2, a loss in M4) would
hold its slot forever. Five seconds is five allocation rounds, more than the worst settling above.

**Why hysteresis.** Bids move every round as drones and vehicles move. Without a margin, two drones
with nearly equal bids would trade the slot back and forth, and every trade costs a transit and a
handover. On the Crossing world, seed 1, setting the margin to 0 raises custody transfers from 15
to 18 (§13).

**Simultaneous claims.** Two drones whose rounds share a phase can claim the same free slot in the
same round. Next round both see both claims and agree on the winner. The loser hands over only if
its own sensor updated the track in the last second
([`watching`](../../crates/skein-autonomy/src/custody.rs#L224)); otherwise it lets go at once
([`an_outbid_drone_that_never_saw_the_vehicle_lets_go_at_once`](../../crates/skein-autonomy/tests/custody.rs#L178)).

**Why not a central optimal assignment?** M1a's Hungarian solver would give the optimal assignment
of the same bids, but it needs one node that hears everything and a round trip to it. The auction
degrades gracefully when messages are late or lost. M5 compares both on the same bids.

---

## 5. Anticipatory handoff

**Key idea:** score where the vehicle *will* be, not where it is, so the next custodian is in
position before the current one's view is cut.

**The forecast** ([`forecast`](../../crates/skein-autonomy/src/forecast.rs#L18)). Snap the track to
the nearest road if it is within 100 m; otherwise move it at constant velocity. Walk the road graph
at the estimated speed; at a junction take the branch that best continues the direction of travel,

$$
\text{next} = \arg\max_{e \ne \text{arriving}} \ \hat{u}_{\text{arriving}} \cdot \hat{u}_{\text{leaving}}(e),
$$

stop at dead ends, and keep a track slower than 0.5 m/s where it is. Samples every 2 s over 20 s
(11 points). The Kalman filter itself stays unconstrained; the road only shapes the forecast.

**Predicted visibility** ([`visibility`](../../crates/skein-autonomy/src/observe.rs#L31)). From a
candidate sensor position `x`:

$$
V(x) = \frac{1}{n}\sum_{k=1}^{n} \mathbf{1}[\text{observable}(x, p_k)]\ \frac{P_d(r_k)}{P_{d,\max}},\qquad
P_d(r) = 0.95\left(1 - (r/R)^2\right)
$$

Weighting by detection probability matters: an unweighted fraction ties a point seen at 1,400 m
(P_d ≈ 0.12) with one seen at 300 m (P_d ≈ 0.91), and custodians would settle at the edge of range.

**Observation points** ([`Planner::best_point`](../../crates/skein-autonomy/src/observe.rs#L142)).
Candidates: stay where you are, or a point on a ring of 350 m or 700 m around the forecast position at
mid-horizon, at 8 bearings and 150, 250 or 350 m above ground. Score `V × T`. Candidates are tried in
order of falling `T`; once `T` alone cannot beat the best score, the search stops (branch and bound).
Planning uses a sensor whose minimum depression is 3° larger than the real one
([`Planner::new`](../../crates/skein-autonomy/src/observe.rs#L83)): a point chosen exactly at the
edge of the field of regard loses the vehicle to a few metres of error.

The planner decides *where to watch from* and knows nothing about *how the drone flies there*. M4's
fixed-wing aircraft keep the planner and replace the flight model with an orbit around the point.

**Make-before-break.** When a drone beyond the ridge outbids the custodian, the custodian becomes
`Handover` ([`Duty`](../../crates/skein-autonomy/src/custody.rs#L28)) and keeps watching. The
handover ends when the successor's report fuses into the handed-over track (the perception's
`fused()` log), or after 30 s ([`check_duty`](../../crates/skein-autonomy/src/custody.rs#L139)).
The successor only reports tracks its own sensor refreshed, so a fused report is exactly spec §6.6's
"confirmed contributing detection". Both custody links show meanwhile. The `Outbid` reason carries
[`los_loss_s`](../../crates/skein-autonomy/src/observe.rs#L55), the time until the forecast leaves
the old custodian's line of sight, so the record reads like "outbid by D07, line of sight predicted
lost in 14 s". Test:
[`an_outbid_custodian_keeps_watching_until_the_new_one_reports`](../../crates/skein-autonomy/tests/custody.rs#L154).

**Terrain limit or algorithm miss?** When a crossing fails, there are two possible causes. Either
the terrain made the vehicle invisible from everywhere the drones may fly, or the drones were in the
wrong place. The tall-ridge diagnostic ([`feasible`](../../crates/skein-engine/src/handoff.rs#L81))
separates them. For every lost tick it asks whether *any* observation point the planner may choose
could have seen the vehicle: a ring point around its true position at every bearing and altitude, or
a drone's own position. It uses the real sensor rather than the planning margin, and reads truth,
which is why it lives in the engine beside the evaluator. A tick nobody could have covered is
*infeasible*: the fix is terrain-aware mission planning or a different platform, not better
allocation. A tick some point could have covered is *missed*: the allocation or the positioning
failed. "Missed" does not promise the point was reachable in time; it says the terrain did not
forbid it.

On a 350 m ridge the vehicle stayed in view in 97 of 100 seeds. The three losses were all missed,
with 0 infeasible ticks. Each time, a lone custodian following the vehicle toward the crest dropped
out of view while flying to a lower observation point. The drone is commanded to the point's height
as soon as it picks the point, so it sinks while still short of it: behind the crest, or below the
10° depression line of a vehicle climbing ahead of it. Holding height in transit,
or climbing to 350 m for the transit, recovers the tall ridge, but both raise Valley Watch identity
changes by about 10 %. So neither shipped, and the limit is recorded instead: score a point by what
the drone sees on the way there.

---

## 6. Who reports, and identity collisions

**Reporting authority** ([`wants_report`](../../crates/skein-autonomy/src/custody.rs#L488)). In M1a
every drone that saw a vehicle reported it, so fusion cost grew as reporters × receivers. Now a drone
reports the track it holds or is handing over, plus any confirmed track nobody holds once the track
is 0.5 s old: long enough for a custodian's report to arrive first and give the track the
custodian's identity. Valley Watch runs at 3.62 messages and 531.99 bytes per drone-second, heartbeats,
coverage and claim gossip included.

**The collision bug.** Identities are `(origin drone, sequence)`. Two nodes can end up using one
identity for different vehicles, for example after merges resolved differently at each. M1a fused a
report into the local track with the same identity, with no distance check, so it could average two
vehicles hundreds of metres apart.

**The fix** ([`ingest_source`](../../crates/skein-autonomy/src/track/tracker.rs#L268),
[`fuse`](../../crates/skein-autonomy/src/track/tracker.rs#L329)):

1. An identity match fuses only inside a position gate,
   [`identity_gate`](../../crates/skein-model/src/params.rs#L204) = 18.4207, the 99.99 % point of a
   chi-square with 2 degrees of freedom: `−2 ln(0.0001)`.
2. Everything else associates by position (gated global nearest neighbour), as unmatched reports did
   before.
3. A leftover report starts a track under the reporter's identity, or under a fresh local identity
   when a local track already holds that one.
4. A *private* identity (never reported or adopted) yields to a report's identity; between *public*
   identities the lower wins (spec §6.3). Merges follow the same rule
   ([`merge_duplicates`](../../crates/skein-autonomy/src/track/tracker.rs#L473)).
5. Every rename is logged, and a custodian's slot follows its track to the new identity
   ([`follow_renames`](../../crates/skein-autonomy/src/custody.rs#L103)).

Test: [`one_identity_naming_two_vehicles_never_blends_them`](../../crates/skein-autonomy/tests/fusion.rs#L69).
A merge whose Covariance Intersection fails now changes nothing
([`merge_into`](../../crates/skein-autonomy/src/track/tracker.rs#L532)).

---

## 7. What counts as custody

Spec §6.8 counts a vehicle as held while it lies inside an operator track's 3σ gate. That gate grows
with the track's covariance, so a track coasting on no data "holds" a vehicle hundreds of metres
away: before the rule changed, the committed summaries showed held-track errors up to 418.6 m on
test ridges and 563.1 m on Valley Watch (M0); under the rule below the maxima are 41.2 m and 75.2 m.

The evaluator adds a rule on top of the gate ([`CustodyRule`](../../crates/skein-engine/src/evaluator.rs#L29)):
the owner chose [`CUSTODY_RULE`](../../crates/skein-engine/src/evaluator.rs#L58) = a contributing
measurement at most 5 s old, the spec's own "fresh" line for the staleness ramp (§7.2). The summaries
also report every candidate rule side by side (Valley Watch, seed 1):

| Rule | Custody |
|---|---|
| 3σ gate alone | 0.8732 |
| **Measurement at most 5 s old** | **0.8725** |
| At most 10 s old | 0.8731 |
| Largest position σ at most 25 m | 0.8717 |
| At most 50 m | 0.8726 |

On Valley Watch the rules barely differ, because custodians keep held tracks fresh; the rule matters
where a vehicle goes unobserved. The M1 threshold is set from the first recorded baseline: mean
0.8275 over seeds 1–20 (`skein check-custody`), minus two standard errors, rounded down: 0.80.

---

## 8. Flight that behaves like a multirotor

M0's drones turned at a fixed heading rate, like aircraft. A multirotor tilts to accelerate in any
direction, so the flight model is now an acceleration-limited point mass
([`DroneParams`](../../crates/skein-model/src/params.rs#L13),
[`kinematics::step`](../../crates/skein-engine/src/kinematics.rs#L31)): cruise 15 m/s, maximum
20 m/s, 5 m/s² horizontally (a conservative figure for the class, about 27° of tilt), climb 6 m/s,
descent 4 m/s: public figures for two Blue UAS-cleared aircraft, Skydio X10D and Parrot ANAFI USA. A turn at cruise has radius v²/a = 45 m, and reversing is a straight stop
within v²/2a = 22.5 m. The old model made custodians circle their observation points instead of
stopping on them, and ridge handoffs failed more often with it. Every command
is clamped to the operating band, 120–400 m above ground.

---

## 9. Measuring it

**Ridge Handoff** ([`ridge_crossing`](../../crates/skein-engine/src/handoff.rs#L96), world:
[`ridge_handoff_files`](../../crates/skein-engine/src/testworld.rs#L247)). A 150 m ridge splits a
4 × 2 km tile; one road crosses it; five custody drones. The window runs from 300 m before the crest
to 400 m past it, while the vehicle is held. Success: at every tick of the window some custodian
(holding or handing over) can observe the vehicle. That is the spec's criterion, amended in M1b from
"new custodian in position before line of sight is lost" to the outcome that sentence protects. It
is evaluator code: it reads truth and feeds nothing back.

```json
{"seeds": 100, "crossings": 100, "successes": 100, "handoffs": 49, "handoffs_in_time": 49, "no_crossing": 0, "failed_infeasible": 0, "failed_missed": 0, "infeasible_ticks": 0, "missed_ticks": 0, "success_fraction": 1.0, "failures": [] }
```

In 51 seeds no handoff was needed: one custodian kept the vehicle in sight through the whole window.
Everything the check says about handoffs rests on the 49. The tall-ridge diagnostic runs the same
world with a 350 m ridge (`skein handoff --ridge-height 350`) and is reported, not gated:

```json
{"seeds": 100, "crossings": 100, "successes": 97, "handoffs": 27, "handoffs_in_time": 27, "no_crossing": 0, "failed_infeasible": 0, "failed_missed": 3, "infeasible_ticks": 0, "missed_ticks": 140, "success_fraction": 0.97, "failures": [
    {"seed": 5, "window": [2034, 2515], "infeasible_ticks": 0, "missed_ticks": 36, "custodians": [3]},
    {"seed": 22, "window": [1190, 1664], "infeasible_ticks": 0, "missed_ticks": 67, "custodians": [2]},
    {"seed": 59, "window": [1197, 1746], "infeasible_ticks": 0, "missed_ticks": 37, "custodians": [2]}
] }
```

**Crossing** ([`crossing_files`](../../crates/skein-engine/src/testworld.rs#L340),
[test](../../crates/skein-engine/tests/crossing.rs#L11)). Two roads cross; four vehicles; identity
swaps are counted and reported, not gated:

```text
crossing, 10 seeds × 4 vehicles × 600 s: custody 0.9822, identity changes 373, swaps 318 (318 with another vehicle within 100 m), custody transfers 132
```

**Valley Watch** (seed 1, [`docs/metrics/`](../metrics/)):

| | M1 custody | M0 patrol |
|---|---|---|
| Custody | 0.8725 | 0.7832 |
| Breaks | 279 | 313 |
| Identity changes / swaps | 111 / 90 | 165 / 109 |
| Vehicles detected | 12 of 12 | 11 of 12 |
| Mean time to first detection | 136.75 s | 117.06 s |
| Mean / maximum position error | 4.82 m / 39.51 m | 4.75 m / 75.15 m |
| Messages / bytes per drone-second | 3.62 / 531.99 | 2.98 / 390.09 |
| Custody transfers | 251 | 0 |

Patrol finds the vehicles it happens to cross sooner on average, but never finds one of them;
search finds all twelve. Custody sends more messages than patrol, because coverage and claim gossip
add two messages per drone per second, while track reports fall.

---

## 10. Numbers to know

| What | Value |
|---|---|
| Drone | 15 m/s cruise, 20 m/s max, 5 m/s², turn radius 45 m at cruise, 120–400 m above ground |
| Coverage | 100 m cells; 600 m footprint in two halves; 1 Hz gossip; merge by maximum |
| Search score | u(s) · p ÷ (1 + d / 1 km) · (0.25 near a teammate's goal); u = s / (s + 300 s) |
| Slots | 1 per track, 2 in areas of priority ≥ 2; priority 0.5 outside every area |
| Bid | p · V · T · (1 + 0.05 for the holder); T = 1 / (1 + d / 500 m) |
| Visibility | 11 forecast samples over 20 s, weighted by P_d; planning margin 3° |
| Auction | 1 Hz rounds, 5 s lease, 10 % hysteresis; settles after 2.16 rounds on average, 5 at worst |
| Handover | ends when the successor's report fuses; 30 s timeout; only if the old custodian's sensor updated within 1 s |
| Identity gate | 18.4207 (chi-square, 2 degrees of freedom, 99.99 %) |
| Custody rule | 3σ gate and a measurement at most 5 s old |
| Valley Watch, seed 1 | custody 0.8725 (patrol 0.7832); 111 identity changes; 251 custody transfers |
| Valley Watch, seeds 1–20 | mean custody 0.8275; CI threshold 0.80 |
| Ridge Handoff, seeds 1–100 | 100 successes; 49 handoffs, all in time |
| Tall ridge (350 m), seeds 1–100 | 97 successes; 3 failures, all missed (0 infeasible, 140 missed ticks) |
| Crossing, 10 seeds | custody 0.9822; 318 swaps, all with another vehicle within 100 m |
| Engine tick, WASM | see the release note's budget table (budget 3 ms) |

---

## 11. Where it breaks and what comes next

| Limit | Evidence | Fix | When |
|---|---|---|---|
| Identity swaps where vehicles meet | Crossing: 318 of 318 swaps with another vehicle within 100 m; Valley Watch: 90 of 90 | JPDA or multiple-hypothesis tracking | spec §6.10 trigger |
| Search is staleness, not probability | a lost vehicle is searched for like any stale cell | road-aware probability map | spec §6.10 trigger |
| The forecast takes the straightest branch | vehicles choose routes the forecast cannot know | multi-hypothesis forecast | when handoffs at junctions fail |
| One slot per drone (bundle length 1) | a drone cannot cover two vehicles driving together | longer bundles (full CBBA) | if M5 shows the need |
| The Ridge Handoff metric rests on 49 handoffs | 51 of 100 seeds needed none | a world that forces a relay | M5 |
| A lone custodian sinks out of view flying to a lower point at a tall ridge | 350 m: 97 of 100; all 3 losses missed, none infeasible; two height fixes regress Valley Watch identity changes by about 10 % | transit-aware positioning: score a point by what the drone sees on the way there | M1c or M5 |
| Snapshots are about 1.1 MB, and seeking ahead is slow | release note | thin snapshots, delta-encode coverage, look-ahead simulation | M1c |
| The channel is ideal | leases and semilattices are untested under loss | partitions, loss and relays | M2 |
| One platform type | — | per-class planners and flight models | M4 |
| Overconfident while maneuvering | straight-road maneuvering NEES 8.740 | IMM | spec §6.10 trigger |

---

## 12. Questions to be able to answer

Answer aloud first, then expand.

<details><summary><b>1. Walk me through how a vehicle goes from unseen to held.</b></summary>

A searcher flies to a stale cell. When the vehicle enters its field of regard with line of sight, it
detects it, starts a tentative track and confirms it 2-of-3. The confirmed track creates a slot. At
its next allocation round (1 Hz) the drone forecasts the vehicle along the road, plans the best
observation point, bids `p · V · T` and claims the slot if nobody holds it. It gossips the claim,
flies to the point at maximum speed and becomes the reporting authority for that track. Teammates
merge the claim and stop considering the slot unless they can beat the bid by 10 %.
</details>

<details><summary><b>2. Why merge coverage by maximum? What property makes gossip order irrelevant?</b></summary>

Maximum is commutative, associative and idempotent, so the set of coverage maps is a
join-semilattice: applying the same updates in any order, any number of times, gives the same map.
That's a state-based CRDT. Duplicated, delayed or reordered messages can't create disagreement, only
lag. M1a's "lower identity wins" is the same idea with minimum.
</details>

<details><summary><b>3. Why does the search score saturate staleness?</b></summary>

Raw staleness grows without bound, so after a long mission old cells would swamp priority and
distance entirely, and a cell never seen has no staleness at all. `s / (s + 300 s)` goes from 0 to
1: a never-seen cell counts as 1, a cell unseen for five minutes as 0.5. It also puts search options
on the same scale as custody bids, so a decision record can rank "search cell 4,211" against "hold
track (3, 0)".
</details>

<details><summary><b>4. How do fifty drones agree on who holds a slot without a coordinator?</b></summary>

Each drone keeps the latest claim from every drone and applies one deterministic rule: highest
unexpired bid wins, ties to the lower id. The claim table merges last-writer-wins per holder, which is
again a semilattice, so two drones that have heard the same claims derive the same winners.
Disagreement only lasts while gossip is in flight, and the property test checks that all drones end
up agreeing.
</details>

<details><summary><b>5. Why does the auction stop? Prove it terminates on static bids.</b></summary>

A drone takes a held slot only with a bid above the holder's by 10 %, so every change of hands raises
that slot's winning bid by at least that factor. Bids lie in [0.01, 1], so each slot changes hands at
most ⌊ln 100 / ln 1.1⌋ = 48 times, and there are finitely many slots. The property test checks a much
tighter bound, `drones × slots + 2` rounds; 5,000 random cases settled in 2.16 rounds on average and 5
at worst. With moving bids there is no such proof; hysteresis and leases keep it stable in practice.
</details>

<details><summary><b>6. Two drones claim the same free slot in the same round. What happens?</b></summary>

Both claims go out. Next round every drone that has heard both picks the same winner (higher bid, or
lower id on a tie). The loser is "outbid". If its own sensor updated the track within the last
second it hands over, watching until the winner reports; otherwise it lets go at once. Before that
rule existed, same-phase claims produced handovers that watched nothing and slots ping-ponged.
</details>

<details><summary><b>7. Why leases? What goes wrong without them?</b></summary>

A claim is only as good as its holder's liveness. Without expiry, a drone that crashes or is cut off
holds its slot forever and nobody else will take it. With a 5 s lease the holder refreshes the claim
every round; if the refreshes stop, the claim expires, the slot frees and the record says "lease
expired". It's the same pattern as leader leases in distributed systems.
</details>

<details><summary><b>8. What's in a bid, and why multiply the terms?</b></summary>

`priority × visibility × travel × (1 + continuity)`. Multiplication makes each factor a veto: zero
visibility means a zero bid however close the drone is, and a far drone's travel factor discounts
even perfect visibility. The small continuity bonus (5 %) favours the current holder on top of the
10 % hysteresis.
</details>

<details><summary><b>9. How do you predict line of sight 20 s ahead without knowing where the vehicle will turn?</b></summary>

You don't know; you guess the most likely path. The forecast snaps the track to its road and walks
the public road graph at the estimated speed, taking the straightest branch at junctions. Then each
of 11 forecast points is tested with the same geometry the engine senses with: range, depression
angle and a terrain ray. Wrong guesses at junctions are the known weakness; the fix is a
multi-hypothesis forecast.
</details>

<details><summary><b>10. Why weight visibility by detection probability?</b></summary>

An unweighted fraction treats a point seen at 1,400 m, where P_d ≈ 0.12, the same as one seen at
300 m, where P_d ≈ 0.91. Custodians would then park at the edge of range, detect rarely, and let the
track coast. Weighting by P_d / P_d,max rewards close, clear views.
</details>

<details><summary><b>11. What is the planning margin, and why 3°?</b></summary>

Planning pretends the sensor's minimum depression angle is 13° instead of 10°. Without it, the
planner chose points exactly on the edge of the field of regard, and a few metres of forecast error
put the vehicle outside it. With the margin set to 0, the Ridge Handoff check drops from 100 to 96
successes in 100 seeds, and the diagnostic calls all four losses missed, not infeasible (§13). The plan's measurements picked 3° as the smallest margin with no
failures.
</details>

<details><summary><b>12. Explain make-before-break. How does the old custodian know the new one has the vehicle?</b></summary>

The old custodian keeps its slot, now as a handover, and keeps watching and reporting. The new
custodian flies to its point and, once its own sensor updates the track, reports it. When that report
fuses into the old custodian's copy of the track (its perception logs every fusion by source), the
old custodian stops: the successor provably has a contributing detection. After 30 s without it, the
old custodian gives up and the record says so.
</details>

<details><summary><b>13. Where did the identity-collision bug come from, and how did you fix it?</b></summary>

Identities are `(origin, sequence)` and converge by "lower wins" when tracks merge, but merges happen
per node, so one identity can name different vehicles at different nodes. M1a fused by identity
without a gate and could average two vehicles 500 m apart. Now an identity match needs the positions
to agree within a 99.99 % gate; otherwise the report associates by position, or starts a track under a
fresh local identity. Private identities yield to public ones, and custodians are the only reporters
of held tracks, so fewer identities circulate at all.
</details>

<details><summary><b>14. Why do only custodians report?</b></summary>

Fusion cost is reporters × receivers: with every seer reporting, a crowded area floods the mesh and
every receiver fuses several copies of the same information. Spec §6.3 makes custodians the
broadcasters. A confirmed track nobody holds is still reported, after 0.5 s, so newly found vehicles
reach the ground station. The M1b plan records the measured difference in tick cost, messages and
identity changes.
</details>

<details><summary><b>15. What's your custody definition, and why not the spec's literal 3σ gate?</b></summary>

Held means: the vehicle is inside the track's 3σ gate, the assignment pairs them, and the track had a
contributing measurement in the last 5 s. The 3σ gate alone grows with a coasting track's covariance
and "held" vehicles hundreds of metres away (418.6 m on test ridges before the change). Five seconds
is the spec's own freshness line for drawing tracks, so held means "the operator sees a fresh track
on it".
</details>

<details><summary><b>16. How did you set the Valley Watch threshold? Is it meaningful when runs are deterministic?</b></summary>

Mean over seeds 1–20 (0.8275) minus two standard errors of that mean, rounded down: 0.80. Each seed
is deterministic, but the seeds sample different vehicle routes and spawns; the threshold guards
against a change that lowers custody by more than seed-to-seed spread explains. It is a regression
guard, not a confidence statement about the real world.
</details>

<details><summary><b>17. How did you make "in position before line of sight is lost" measurable, and what's weak about it?</b></summary>

A window from 300 m before the crest to 400 m past it; success when at every tick some drone holding
or handing over the slot can observe the vehicle. It measures the outcome the operator cares about
(the vehicle never goes unwatched) rather than the mechanism, and the spec was amended to say so.
Weakness: in 51 of 100 seeds one custodian kept the vehicle in sight throughout, so only 49 seeds
actually tested a handoff; all 49 were in time. The handoff count is printed beside the result so
nobody mistakes one for the other.
</details>

<details><summary><b>18. A crossing fails. How do you tell a terrain limit from an algorithm miss?</b></summary>

Classify every lost tick against the planner's whole candidate set: the ring points around the
vehicle's true position at every bearing and altitude, plus every drone's own position. If none of
them could have seen the vehicle (same sensor model, real depression limit, terrain ray), the tick is
infeasible, and no allocation could have saved it. If one could, it is missed. On a 350 m ridge all
140 lost ticks were missed, so the three failures are the algorithm's. The trace showed why: a lone
custodian sank to a lower observation height while still short of its point. The caveat is that
"missed" ignores reachability. A stricter version would also ask whether some drone could have
reached a seeing point in time.
</details>

<details><summary><b>19. How do you know the brain never uses truth?</b></summary>

The brain lives in `skein-autonomy`, which depends only on `skein-model`; a CI script checks the
dependency graph. Everything it knows arrives through `LocalView`: its own detections, messages, the
public map and mission data, its own parameters. The Ridge Handoff check and the evaluator read truth,
but they live in the engine and feed nothing back.
</details>

<details><summary><b>20. Why did you change the drone physics?</b></summary>

The owner asked for realistic figures, and they mattered: the M0 model limited heading rate like a
fixed-wing aircraft, so custodians overshot their observation points and circled back. A multirotor
tilts to accelerate in any direction: it stops in 22.5 m from cruise and turns within 45 m. With the
new model, custodians hold their points, and on the 150 m ridge no crossing failed in the prototype's
300 seeds. The figures come from Blue UAS-cleared aircraft of the class (Skydio X10D, Parrot ANAFI
USA), with a conservative 5 m/s² acceleration.
</details>

<details><summary><b>21. How would a central assignment compare?</b></summary>

The Hungarian algorithm on the same bids gives the optimal assignment, which upper-bounds the
auction's total score. But it needs every bid at one node and the answer sent back, and it is a
single point of failure. The auction converges to a conflict-free assignment in a couple of rounds
and degrades gracefully. Spec §6.10 keeps the central solver as M5's baseline; comparing both under
message loss is the interesting experiment.
</details>

<details><summary><b>22. Why does Valley Watch custody stop at 0.87?</b></summary>

Custody counts every tick of every vehicle, including before it is found: mean time to first
detection is 136.75 s of a 1,200 s run. After that, breaks come from identity swaps where
vehicles meet (all 90 swaps were crowded) and from moments when the custodian is in transit. Faster
search, better association and relays are the levers.
</details>

<details><summary><b>23. What's the weakest part of M1b?</b></summary>

Association where vehicles meet: every identity swap in both Crossing and Valley Watch happened with
another vehicle within 100 m. Custody can't fix a tracker that confuses two vehicles; JPDA or MHT
can. Second: positioning ignores the flight to the point, which the tall-ridge diagnostic exposes.
Third: the forecast's single guess at junctions.
</details>

---

## 13. Try it

```bash
# The auction: unit tests, the convergence property test and the settling printout
cargo test -p skein-autonomy --lib auction -- --nocapture

# Search and the custody brain, driven through decide() with hand-built views
cargo test -p skein-autonomy --test search
cargo test -p skein-autonomy --test custody

# Crossing swaps, and the two behaviour checks CI runs
cargo test --release -p skein-engine --test crossing -- --nocapture
cargo build --release -p skein-cli
./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80

# The tall-ridge diagnostic: terrain limits versus misses (reported, not gated)
./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0
./target/release/skein handoff --ridge-height 450 --seeds 100 --min 0

# Watch it: custody links from drones to tracks
cd web && npm run wasm && npm run dev   # http://localhost:5190
```

**Remove the planning margin.** Scenario files override every parameter, so try it without touching
code:

```bash
sed 's/"planning_margin_deg": 3.0/"planning_margin_deg": 0.0/' scenarios/ridge-handoff.json > scenarios/ridge-no-margin.json
./target/release/skein handoff --scenario scenarios/ridge-no-margin.json --seeds 100 --min 0
rm scenarios/ridge-no-margin.json
```

Successes fall from 100 to 96, and 4 of 54 handoffs lose the vehicle. The diagnostic's split says
whose fault that is: `"failed_infeasible": 0, "failed_missed": 4`, with 252 missed ticks and none
infeasible. The terrain allowed a view every time; the drones sat on the edge of the field of
regard. Look at a failure's window and ask where the custodian was when line of sight broke.

**Remove the hysteresis.**

```bash
sed 's/"hysteresis": 0.1,/"hysteresis": 0.0,/' scenarios/crossing.json > scenarios/crossing-no-hysteresis.json
./target/release/skein run --scenario scenarios/crossing-no-hysteresis.json --seed 1 | grep custody_transfers
rm scenarios/crossing-no-hysteresis.json
```

Custody transfers rise from 15 to 18 on the same seed: slots change hands for bids that are barely
better.

---

## 14. Further reading

- H.-L. Choi, L. Brunet, J. P. How, "Consensus-Based Decentralized Auctions for Robust Task
  Allocation," *IEEE Transactions on Robotics* 25(4), 2009. CBBA, the protocol §4 simplifies to a
  bundle of one.
- D. P. Bertsekas, "The auction algorithm: A distributed relaxation method for the assignment
  problem," *Annals of Operations Research* 14, 1988. Why auctions with a minimum raise terminate.
- B. P. Gerkey, M. J. Matarić, "A formal analysis and taxonomy of task allocation in multi-robot
  systems," *International Journal of Robotics Research* 23(9), 2004.
- M. Shapiro, N. Preguiça, C. Baquero, M. Zawirski, "Conflict-free Replicated Data Types,"
  SSS 2011. Semilattices and state-based replication: the coverage map and the claim table.
- J. Cortés, S. Martínez, T. Karataş, F. Bullo, "Coverage control for mobile sensing networks,"
  *IEEE Transactions on Robotics and Automation* 20(2), 2004.
- B. O. Koopman, *Search and Screening: General Principles with Historical Applications*, Pergamon,
  1980; L. D. Stone, *Theory of Optimal Search*, Academic Press, 1975. The probability-map search
  that replaces staleness.
- A. J. Viterbi, A. M. Viterbi, K. S. Gilhousen, E. Zehavi, "Soft handoff extends CDMA cell coverage
  and increases reverse link capacity," *IEEE Journal on Selected Areas in Communications* 12(8),
  1994. Make-before-break handoff in cellular networks.
````

Then check that every code link still points at the symbol it names (a link's text, after its last `::` and without `()`, must appear on the linked line):
```bash
python - <<'EOF'
import pathlib, re, sys
note = pathlib.Path('docs/study/m1b-search-and-custody.md')
links = re.findall(r'\[`([^`]+)`\]\(\.\./\.\./([^)#]+)#L(\d+)\)', note.read_text(encoding='utf-8'))
bad = 0
for text, path, line in links:
    name = text.split('::')[-1].removesuffix('()')
    src = pathlib.Path(path).read_text(encoding='utf-8').split('\n')
    if name not in src[int(line) - 1]:
        bad += 1
        print(f'{path}#L{line}: expected {name!r}, found {src[int(line) - 1].strip()!r}')
print(f'{len(links)} anchors, {bad} stale')
sys.exit(1 if bad else 0)
EOF
```
Expected: `46 anchors, 0 stale`. If a line moved, for example because rustfmt laid out a block differently, correct its `#L` number from `grep -n`.

- [ ] **Step 6: Final checks and commit**

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
bash tools/metrics/summaries.sh --check
./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100 > /dev/null
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > /dev/null
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke && cd ..
git add web/e2e/perf.spec.ts tools/perf/wasm-tick.mjs CLAUDE.md
git add docs/releases/m1b.md docs/study/m1b-search-and-custody.md docs/roadmap.md
git commit -m "docs(release): record M1b measurements, the study note and the roadmap"
```

Expected:
- Every command passes.
- Six `parity ok` lines.
- The metrics check exits 0, and both behaviour checks exit 0.
- 48 vitest tests and 9 Playwright smoke tests pass.

---


## Self-review

I checked the plan against the spec and the design brief after writing it.

**Spec coverage.** Each part of the spec and brief maps to a task:

| Spec or brief item | Task |
|---|---|
| §5.3 motion and the operating floor | 1; the spec table is updated there |
| §5.5 mission areas, priorities and start roads | 3 |
| §6.3 fusion by gated Mahalanobis distance, lower identity wins, custodians broadcast | 2, 8 |
| §6.4 coverage grid, 1 Hz max-merge gossip, cell selection with teammate penalty, reselection | 5, 8 |
| §6.5 slots and priority, scoring, CBBA with bundle length 1, leases, hysteresis, positioning at three altitudes | 6, 7, 8 |
| §6.6 road forecast, predicted visibility, make-before-break | 6, 8, 10 |
| §6.7 decision records through the drone query | 3, 8, 9, 13 |
| §6.8 custody rule and time to first detection from mission-area entry | 4 |
| §7.2 custody links, both during a handoff | 12, 13 |
| §8.1 Ridge Handoff, with the criterion amended in §8.1 and §13 and the tall-ridge diagnostic | 10 |
| §8.1 Crossing | 9 |
| §8.1 Valley Watch threshold | 11 |
| §8.1 Convergence property | 7 |
| §8.2 budgets | 14 |
| §12 CBBA re-targeted to custody | 7 |
| §13 M1 exit criteria that M1b owns | 7, 10, 11, 14 |
| The information boundary | `check_boundary.py` in Tasks 5–14 |
| Determinism: parity over all six scenarios at full length, with snapshot-resume | 9–14 |
| The content boundary (custody and observe vocabulary) | Global Constraints; the search's "target cell" is a *goal* cell throughout |
| The brief's carried items 1–6 | Preamble table; Tasks 1, 2, 4, 8 and 11 |
| The brief: Foundations for M1c | Preamble table, including the M4 heterogeneous-fleet row |
| The brief: OWNER DECISIONS | Preamble, recorded as decided at the 2026-09-25 review, each one a single marked constant or flag |
| The review: Blue UAS-only flight sources; the tall-ridge diagnostic with infeasible/missed classification, its 100-seed numbers and the fix attempt | Tasks 1, 10, 14; OWNER DECISIONS 3 and 4 |
| The brief: study note | Task 14, Step 5 |

**Placeholders.** The only `…` and `<…>` slots are these:
- in the release-note template, each naming the command whose output fills it;
- in the roadmap, the owner's answers;
- in the study note, the commit hash, filled from Step 2.

No step says "TBD", "handle edge cases" or "similar to Task N". Every code step shows the code, generated from the prototype's replayed commits.

**Type consistency.** The names used across tasks were compiled together in the prototype and replayed task by task:
- Tasks 1–3: `DroneParams::{operating_agl, min_operating_agl, observation_agl}`, `TrackingParams::identity_gate`, `Perception::{renames, fused}`, `Track::{public, born}`, `MissionArea`, `area_priority`, `CellGrid`, `SearchCell`, `search_cells`, `SlotId`, `Claim`, `Payload::{Coverage, Allocation}`, `SearchParams`, `CustodyParams::sample_times`, `MissionPublic::new`, `LocalView::on_phase`, `Activity`, `Reason`, `Alternative`, `DecisionRecord`.
- Task 4: `CustodyRule`, `CUSTODY_RULE`, `CUSTODY_RULES`.
- Tasks 5–8: `Coverage`, `best_cells`, `cell_of`, `forecast`, `visibility`, `los_loss_s`, `Planner::{new, of, stay, ring_points, best_point}`, `ObsPoint`, `ClaimTable`, `choose`, `to_beat`, `CustodyBrain`, `Duty`.
- Tasks 9–14:
  - Rust: `Policy`, `DroneBrain::{perception, custody}`, `Metrics::custody_transfers`, `test_worlds`, `ridge_handoff_bundle_with`, `ridge_crossing`, `feasible`, `Crossing::lost_ticks`, `HandoffSummary`, `handoff`, `ridge_world`, `check_custody`, `LINK_STRIDE`, `write_custody_links`;
  - web: `custodyLinks`, `LINK`, `linkSegmentsInto`, `findTrack`, `Links`.

**Review Focus.** Each of the five lines names the tests that pin it. Two were not covered by the first draft and were added to the task that owns the code: renames under a held slot, and the outside-area priority (both Task 8).
