# M1c Operator View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The operator can read and direct the custody mission from the browser. The web app opens on a tactical map with screen-space symbols, collision-free labels and detail that follows zoom. Selecting a drone explains its latest choice from its decision record ("Why?"), including the options it passed over; selecting a track inspects it. Three lenses show the operator picture, the evaluator's truth, and one drone's own knowledge. A HUD sums up custody, fleet activity and message rate, and the timeline marks detections, handoffs, drops and operator inputs. The operator can draw a priority watch area and set a track to high priority; both pass through the ground station as recorded inputs, are deterministic, and survive seek and replay. Readability (spec §9) is measured by automated checks and a review agent, and frame time and interaction response are measured on the owner's desktop.

**Architecture:** The engine changes serve the view, and none of them changes a committed metric other than the final digest:
- Decision records keep every option they explain: the chosen one, the best slot on another track and the best other search cell, with the chosen option's index. The decision itself still prunes as in M1b.
- `MissionIntent` (operator watch areas and high-priority tracks, versioned) lives in `skein-model`. The ground station applies the operator's inputs to it and broadcasts it whole when it changes; each drone keeps the newest version it receives from the station, and its custody priority and search cells read it. High priority follows the operator picture's renames and ends when the picture drops the track.
- A display event log is derived each tick from the operator picture's changes and the drones' custody wins. It is not simulation state.
- Frames gain the evaluator's holder for each vehicle (Truth lens only), a high-priority flag for each operator track, and the ground station's dead-reckoned fleet picture. Queries return what one drone knows, its coverage ages and its sensor footprint.

A generated contract ties the TypeScript mirror to the Rust types: `skein web-fixtures` writes JSON fixtures from the Rust values, a CLI test fails when the committed fixtures differ from the generator, and a vitest suite decodes every fixture with strict decoders. The web app:
- interpolates one frame cache per display frame and draws every symbol as an instanced, screen-space sprite from a canvas-baked atlas;
- places a pool of DOM labels with a pure collision solver over preallocated buffers;
- runs an orthographic tactical map by default and a perspective 3D view one key away, with a pure camera transition;
- swaps what the frame cache serves for each lens (View as Dnn draws only the drone query);
- rate-limits changing figures;
- shows operator inputs as pending until the event log shows the station applied them.

**Tech Stack:** Rust 1.93.0 (edition 2024), wasm-bindgen 0.2.128 via wasm-pack, React 19, three 0.185 (its bundled `three/examples/jsm` lines and map/orbit controls), @react-three/fiber 9, zustand 5, Vite 8, Vitest 4, Playwright 1.61. No new dependencies, no font file.

**Spec:** [`docs/specs/2026-09-24-skein-design.md`](../specs/2026-09-24-skein-design.md). Read these sections:
- §2 (principles and content boundary), §4.2 (information boundary), §4.3 (runtime, frame layers, `SimTransport`, seek);
- §6.5 (custody allocation: slot counts), §6.7 (decision records), §6.9 (M1 simplifications);
- §7 (the operator view: screen, world rendering, lenses, selection, timeline and controls, HUD);
- §8.2 (budgets), §9 (readability rules and validation), §11 (review agents), §13 (M1 exit criteria).

Other inputs:
- The M1b plan (`docs/plans/2026-09-24-m1b-search-and-custody.md`) is the style reference and describes the code this plan builds on.
- The M1b release note (`docs/releases/m1b.md`): its "Carried forward" section lists what this plan resolves.
- The design lead's direction for the operator view (2026-09-26), summarised where each task uses it. Where it conflicts with the spec, the spec wins; the departures are listed below.

**Scope.** The rest of M1 is split into two plans (controller ruling, 2026-09-26: §7, §9 and the release work come to more than 16 tasks):
- **M1c** (this plan, 17 tasks):
  - the engine changes the view needs, and the carried M1b fixes;
  - symbology, labels, camera modes, lenses, selection with the "Why?" panel, track inspection, focus and context;
  - the HUD and the event timeline;
  - both operator inputs;
  - readability automation and the §11 review agents;
  - the M1c release note and study note.
- **M1d "Release"** (outlined under "Next plan: M1d" at the end):
  - look-ahead and thinned snapshots for the seek budget;
  - the remaining §8.2 probes (laptop, phone, engine state to screen, LCP and CLS);
  - the README with a GIF, the architecture diagram and the "About the model" panel;
  - Vercel preview configuration;
  - the cold-visitor run and the M1 release note.

Nothing in M1c or M1d deploys or creates a public URL. Identity collisions move to M2 and transit-aware positioning to M5 or later (controller rulings, 2026-09-26).

## Global Constraints

- Repository root: `C:\Users\kasel\source\repos\skein` (Windows; run shell commands in Git Bash unless noted). Line endings LF (`.gitattributes`). The plan executes on branch `m1c-operator-view`, created from `main` at `069b334`.
- Rust toolchain `1.93.0`, edition `2024`, `resolver = "3"`, target `wasm32-unknown-unknown` for the WASM crate.
- Tick rate 10 Hz; `DT = 0.1` s. The worker keeps a snapshot every 100 ticks. Tick order is spec §5.1: inputs, world, sensing, channel, decisions, intents, ground station, evaluator.
- Determinism (in `skein-model`, `skein-autonomy` and `skein-engine`):
  - `f64` arithmetic uses only `+ − × ÷ sqrt`, and `sin/cos/atan2/log/exp` come from `libm`.
  - Never use `f64::sin` and the like, `mul_add`, `powi`, `%` on floats, `HashMap`/`HashSet`, the wall clock, threads, I/O or globals.
  - Clippy (`clippy.toml`) enforces what it can express. Float `%`, threads, I/O, globals and the randomness rule are enforced by review.
  - Threads are allowed only in `skein-cli`, for seed sweeps.
- Randomness: world draws only via `skein_model::rng::draw`, agent draws only via `LocalView::rng()`. M1c adds no stream and draws nothing new.
- Information boundary: `skein-autonomy` must never depend on `skein-engine` (checked by `tools/check_boundary.py`).
  - Operator intent reaches drones only as a message: the ground station broadcasts `Payload::Intent`, and a drone keeps the newest version it received from `GROUND_STATION`. No drone reads the station's state.
  - Presentation code in `skein-engine` (frames, queries, display events) may read any state, and nothing feeds back into the simulation.
- The information boundary on screen:
  - The **Picture** lens draws only what the ground station has: its tracks, its fleet picture from heartbeats, and the custody links resolved against its tracks.
  - The **Truth** lens adds the evaluator's view (true vehicle poses and each vehicle's holder under `CUSTODY_RULE`), styled as the evaluator's.
  - **View as Dnn** draws only the drone query: that drone's tracks, the claims it knows and its coverage grid. It never draws truth; the viewed drone's position is its navigation solution, which M1 fills from truth (spec §6.9).
- Content boundary: no weapons, targeting-for-engagement, effectors or damage models. Vehicles have unknown affiliation and the unknown ground frame. Code, docs and UI never call a vehicle a target and never use "engage" or "strike".
- Readability (spec §9), each rule checked where the task says:
  - colour only for meaning, written only in `web/src/scene/palette.ts` and the `:root` block of `web/src/ui/app.css`;
  - one type family (the existing `Inter, system-ui, -apple-system, 'Segoe UI', sans-serif` stack, no font file), tabular figures, nothing under 12 px, WCAG AA contrast;
  - every line at least 1.5 px, every width written only in `web/src/scene/lineWidths.ts`;
  - changing figures at most 4 Hz in the HUD and 2 Hz in labels.
- The paths that run every display frame are written over buffers allocated once: the label solver, the camera transition and the symbol, link, stalk, track and truth-lens writers allocate nothing per frame (positioning the DOM labels writes one transform string per shown label). Frame-loop code reads the store with `useStore.getState()`, never React state; figures that React renders are sampled at a fixed rate through `useSampled`.
- Rust crate versions: `libm = "0.2.16"`, `serde = "1.0.229"`, `serde_json = "1.0.151"`, `postcard = "1.1.3"`, `blake3 = "1.8.7"`, `wasm-bindgen = "0.2.128"`, `js-sys = "0.3.105"`, `proptest = "1.11.0"`, `criterion = "0.8.2"`. M1c adds no dependency.
- Web versions: `react`/`react-dom` `^19.2.7`, `three` `^0.185.1`, `@react-three/fiber` `^9.6.1`, `@react-three/drei` `^10.7.7`, `zustand` `^5.0.14`, `vite` `^8.1.1`, `typescript` `~6.0.2`, `vitest` `^4.1.9`, `@playwright/test` `^1.61.1`, `eslint` `^10.6.0`. No web dependency is added (OWNER DECISION 3 covers a bundled font).
- Local dev server port 5190 (`vite` and `vite preview`). The Playwright suites run against `npm run preview`, so run `npm run build` first.
- Run `cargo fmt --all` before every lint step. The code blocks match rustfmt's output at the prototype's final commit, but an edit made from a "replace … with …" block can still need reformatting.
- Edit blocks are exact, blank lines included: an empty last line inside a fence is part of the block. "After" an anchor means after the anchor's last line; "before" means before its first line. Each anchor occurs exactly once in the file at the point it is used; the replay checked every one.
- Native and WASM digests must match over every committed scenario at full length (`tools/parity/cases.txt`, six cases, two of them with operator inputs after Task 4). Never loosen the check. Any task that changes `SimState` or its behaviour reruns `bash tools/parity/parity.sh`.
- `SNAPSHOT_FORMAT` becomes 4 in Task 3. That one value covers every M1c layout change: decision records (`chosen`, unpruned alternatives) and the intent held by the station and the custody brains.
- Frame strides are defined once in `crates/skein-engine/src/frame.rs` and mirrored in `web/src/transport/frame.ts`. The worker refuses to start when they disagree. Task 6 makes `VEHICLE_STRIDE = 6` and `TRACK_STRIDE = 12`.
- The TypeScript mirror of engine types (`web/src/transport/types.ts`) is pinned by the generated fixtures in `web/src/transport/fixtures/` (Task 7). Any change to a serialized engine type regenerates them with `cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures`; `committed_web_fixtures_match_the_generator` fails until it does.
- Generated files are never edited by hand. After a task changes the simulation's state or behaviour, regenerate `docs/metrics/*.json` with `bash tools/metrics/summaries.sh`.
- Every UI task (8–15) captures its screenshots with `cd web && CAPTURE=1 npx playwright test --grep @capture` to `web/captures/m1c/` (git-ignored) and lists them in its report, so the controller and reviewers can look at them.
- Commits: conventional commits, staged by file name, no `Co-Authored-By` or other attribution trailers.
- Coordinates: engine ENU meters; three.js maps `(e, n, u) → (x = e, y = u, z = −n)`; headings are clockwise from north.
- Numbers in the release note and study note come from commands in this plan, either committed metrics or a command's printed output. Copy them exactly; truncate, never round up.

## Review Focus

1. **Truth under the View-as lens.** "View as D12" must draw only what D12 knows: its own tracks predicted to the display tick, the claims it knows, its coverage grid, and D12 itself at its navigation position. It must never draw a true vehicle pose, the station's tracks or fleet, or a link it does not know about. A drone keeps no teammate positions, so no teammate is drawn. Tests: Task 6 `a_drones_view_is_its_own_knowledge`; Task 13 `draws the drone and its tracks predicted to the display tick, and knows every claim` and the smoke test `the three lenses: picture, truth with ghosts, and one drone's own knowledge`.
2. **An operator input that does not survive seek or replay.** An input applied at tick N must give the same world after a seek back across N, after a snapshot restore, in WASM as natively, and in a recorded input log. An input issued after seeking back must branch the timeline and discard the old future's events. Tests: Task 4 `operator_inputs_resume_identically_from_a_snapshot` and parity over `valley-watch-parity.json` and `crossing-parity.json` (which carry both new inputs); Task 7 `a branch discards the events after it, and the new future is logged`; the smoke test `seek and branch equal direct simulation`.
3. **High priority silently lost.** The operator sets T12.3 to high priority, then the picture renames it (a merge, or a lower reported identity). High priority must follow the rename and end only when the picture drops the track. Tests: Task 4 `high_priority_follows_a_renamed_track_and_ends_when_the_picture_drops_it` and `a_high_priority_track_has_two_slots_until_the_operator_clears_it`.
4. **Overlapping or hidden alert labels.** Labels must never overlap, and a label of priority 6 or more (selected, high priority, unheld, stale, handing over) must not hide while any placement that clears the other labels exists. Tests: Task 11 `never overlaps, and hides the lowest priority first when space runs out` and the smoke test `labels never overlap on the default map, and every alert keeps its label`; Task 16 `an alert covers a symbol rather than hide, but never another label` and the `@readability` reference scenes (36 scenes: 0 overlaps, 0 hidden).
5. **The "Why?" panel misreads a record.** When the Rust types change and the TypeScript mirror does not, a field decodes as `undefined` and the panel shows a wrong or empty explanation. The chosen row must be the option the drone acted on, not the top-scored one. Tests: Task 3 `a_custodians_record_shows_the_slot_and_the_cell_it_passed_over` and `a_searchers_record_scores_a_slot_it_cannot_win`; Task 7 `committed_web_fixtures_match_the_generator`, `every reason decodes, and both sides list the same reasons` and `a drifted shape fails with the path of the field`; Task 12 `words every reason the engine can record`.

## OWNER DECISIONS

The controller applies each recommendation provisionally and logs it for the owner. Each one is a single marked place in the code or the plan.

**1. The Valley Watch custody threshold: keep 0.80 or raise it to 0.81** (`--min` in `.github/workflows/ci.yml` and `CLAUDE.md`). **Recommendation: keep 0.80** (controller ruling R3, 2026-09-26). Without operator inputs, M1c changes no custody behaviour: `skein check-custody --seeds 20` gives mean 0.828374652777778, the same as M1b, and every committed metric other than `final_digest` is unchanged. The M1b release note's formula (mean minus two standard errors, rounded down) gives 0.81. CI is not changed by this plan.

**2. When decision records compute the unpruned alternatives** (`CustodyBrain::explain`, Task 3). **Recommendation: in every allocation round, as built.**

M1b's bidding pruned slot options that could not win, so the record rarely held what a drone passed over. Task 3 adds, for the record only, the best slot on another track and the best other search cell. It costs tick time:

| Measure, Valley Watch (M1) | Before Task 3 | After Task 3 | Final (Task 16) |
|---|---|---|---|
| Native tick, 12,000 ticks (`skein bench`, two runs) | 750.76 / 760.29 µs | 1,190.22 / 1,198.95 µs | 1,202.25 / 1,187.79 µs |
| WASM tick, Node (`tools/perf/wasm-tick.mjs`) | 0.9273 ms (M1b release) | — | 1.3354 ms mean; 1.8365 ms in the slowest 100-tick window |
| WASM tick, headed Chromium (perf probe `meanStepMs`) | 1.4181 ms (M1b release) | — | 1.7091 ms |

The alternatives are:
- **In every round (recommended).** Spec §6.7 has every `decide()` write the record, so the record explains the decision with the knowledge the drone had when it made it. The tick stays inside the 3 ms WASM budget with 1.63× margin in the slowest window (1.8365 ms).
- **Only when queried.** A query-time recompute would score the options with the drone's later knowledge, so the panel could contradict the choice it claims to explain, and the query would need the brain's private round state.

**3. A bundled font** (Task 8). **Recommendation: none in M1c; decide in M1d after the cold visitor's run.** The app keeps its CSS stack `Inter, system-ui, -apple-system, 'Segoe UI', sans-serif` and bundles no font file. On a machine without Inter it renders in the system UI font, which has tabular figures on Windows and macOS. The readability checks measure what renders: no label is smaller than 12 px in any of the 36 reference scenes. The alternative is to self-host the OFL-licensed Inter as a woff2 asset for identical rendering everywhere. That adds an asset (the owner's approval), and M1d's cold-visitor run is the evidence for whether it is needed.

**4. Ship M1c with the scrub response over budget** (Task 16's probe). **Recommendation: yes; M1d fixes it.** Spec §8.2 asks for a visible response within 100 ms and interaction to next paint within 200 ms. Select (11.59 ms median), lens switch (12.89 ms) and command (26.60 ms) meet it. A scrub back into simulated time takes 149.30 ms median and 198.79 ms at worst over five scrubs, because it restores the snapshot at or before the target and re-simulates up to 99 ticks. The fix belongs with M1d's look-ahead and thinned snapshots: show the nearest snapshot at once, then settle on the exact tick.

## How this plan was checked, and where it departs from the design direction

The prototype and replay:
- Every code block below was compiled and run in a scratch copy of the repository before this plan was written.
- The tasks were then replayed one by one from `main` at `069b334` by a script that applies this document's edit blocks exactly as written and runs every command of every step. At each task the red commands failed with the quoted failures, the green commands passed, and the tree then matched the prototype's commit for that task file for file, the regenerated metrics and fixtures included.
- At the end everything passed: `cargo fmt --check`, `cargo clippy -D warnings`, the Rust tests (251 pass; 1 is ignored, the reported `custody_quality`), `tools/check_boundary.py`, `bash tools/metrics/summaries.sh --check`, `bash tools/parity/parity.sh` over six scenarios at full length (identical native and WASM digests, including the snapshot-resume check), `skein handoff`, `skein check-custody`, `eslint`, `tsc`, `vitest` (108 tests in 25 files) and the Playwright smoke suite (16 tests).
- Nothing in the repository changed while writing this plan, except this file.
- Numbers come from that prototype on the owner's machine (Intel Core Ultra 7 265KF, 20 cores; NVIDIA GeForce RTX 5070). The engine is deterministic, so following the code exactly reproduces every simulation figure. Timings vary by a few per cent between runs.

Where the plan departs from the design direction, or sharpens it:
1. **Operator intent travels as a message.** The design direction and the M1c scope ruling say an input "rebuilds `MissionPublic`". `MissionPublic` is the scenario's public data, which every node holds from the start. Operator intent changes during the run, and spec §4.2 moves all information as messages. So the station broadcasts a versioned `MissionIntent` and each drone keeps the newest version from `GROUND_STATION`. On M1c's ideal channel it arrives the next tick; under M2's partitions it will arrive late or not at all. Task 15's "pending" ends when the station applies an input, which no channel delays; the drones' receipt is a later state ("applied at the station, not yet acknowledged by the drones", each drone's `intent_version`), which M2 will show.
2. **High priority is a floor, not a slot flag.** A high-priority track's priority is at least `custody.high_priority` (2), so it gets two slots through M1b's slot rule, and its holders see the higher priority in their bids. Clearing it lets the second slot retire through M1b's `SlotRetired` path.
3. **Score breakdowns are shown as factors, not a stacked bar.** A bid is a product (priority × visibility × travel × (1 + continuity)), and so is a search score (priority × urgency ÷ travel cost × teammate penalty). Stacked segments would present the factors as additive shares. The panel prints the factors; a slot's printed factors multiply to its score.
4. **The lens switch is a cut.** The direction asks for a 200 ms crossfade. Every layer changes source between lenses, so a crossfade would show two contradicting pictures at once. The persistent lens tag and the inset frame carry the change.
5. **The Picture lens draws drones where the station believes they are.** Spec §4.3 shows true poses only in the Truth lens, so Picture and Truth draw each drone at the ground station's fleet picture: its last heartbeat, dead-reckoned to the current tick. Drone activity codes and custody links still come from drone state in every lens, as in M1b (a named limit).
6. **No coverage-staleness tint in the Picture lens.** Spec §7.1's sketch shows one. The ground station keeps no coverage grid in M1, so the operator picture has none to show. View as Dnn shows that drone's coverage as a luminance wash. Carried to M1d, which decides between merging coverage at the station and dropping the tint from the spec.
7. **Not built.** These parts of the direction are not built: the ring pulse on a custody change, `F` to frame the selection, double-click framing, the right-click track menu, the panel's 200 ms content fade and the pending dot's pulse. The HUD custody figure flashes once when it falls, which is the one pulse rule 8 needs to make a state change noticeable.
8. **Track panel wording.** It says "custodians", not "contributing drones" (spec §7.4). The fusion sources are not exported in M1c, so the custodians from the custody links are the evidence the view has.
9. **Frame time is measured two ways.** With the display's vertical sync, the interval between animation frames is the monitor's refresh interval whenever frames keep up. The probe records that run (601 frames in 10 s at the 60 Hz refresh the display ran at). A second run with vsync and the frame-rate limit off gives the frame's own cost. M1b's 2.90 ms p95 came from a run in which the display refreshed faster, so it is not comparable with either.

## Measurements this plan relies on

Measured on the prototype, Valley Watch (M1) seed 1 unless noted:

| Quantity | Value | Consequence for the design |
|---|---|---|
| Native tick, 12,000 ticks | Base 768.25 / 770.45 µs; after Task 3 1,190.22 / 1,198.95 µs; final 1,202.25 / 1,187.79 µs | Unpruned alternatives cost about 439 µs per tick (+58 %) (OWNER DECISION 2) |
| WASM tick, Node | 1.3354 ms mean, 1.8365 ms in the slowest 100-tick window; snapshot 1,114,015 bytes at tick 12,000 | Inside the 3 ms budget (§8.2) |
| WASM tick, headed Chromium, 16× playback | 1.7091 ms mean | Inside 3 ms |
| Frame interval, headed, full view (map, labels, a custodian selected with its footprint), 16× playback | At the display's 60 Hz refresh: p95 16.80 ms, 601 frames in 10 s. Uncapped: p95 0.89 ms, 17,139 frames in 10 s, worst 15 ms | No frame missed the refresh in the capped run. The label solver, symbol writers and link writers fit many times over in a 16.7 ms frame |
| Interaction response, headed, to the next paint, five each (median / worst) | Select 11.59 / 12.5 ms; lens switch 12.89 / 13.70 ms; scrub 149.30 / 198.79 ms; command 26.60 / 34.70 ms | Scrub misses 100 ms (OWNER DECISION 4) |
| Seeks after the probe's inputs, headed | 1,422 → 4,440: 5,273.60 ms; 4,440 → 10,920: 11,628.80 ms; 10,920 → 55: 66.79 ms; 55 → 12,000: 1,996.10 ms | Seeking ahead of simulated time still misses 500 ms: M1d |
| Time to first frame, headed | 194 ms | Inside 3 s |
| Readability reference scenes (`@readability`) | 36 scenes; 0 label overlaps; 0 hidden labels of priority 6 or more; smallest label 12 px; at least 44 friendly-blue pixels around a drone on every map scene; the five-second scene pinned at tick 4,200 | Rules 2, 4 and 7 measured on the app as rendered |
| Figure update rates, 5 s at 16× (`@readability`) | HUD clock 20 changes; labels at most 9 changes each | Within 4 Hz and 2 Hz |
| Record alternatives, seeds 1–3 (`custody_quality`, reported) | Search rounds: 118,399 of 133,282 hold a slot option (M1b: 213). Custody rounds: 43,792 of 45,603 hold three options (M1b: one option in 45,588) | The "Why?" panel shows what a drone passed over |
| Duplicate custody and custody links, seeds 1–3 | Identical to M1b (1,247 of 462,857 link-ticks on a neighbouring vehicle) | Without operator inputs, M1c changes no custody behaviour |
| Committed metrics, six scenarios | Every value unchanged except `final_digest` | The engine changes are presentation and record-keeping only |
| `skein check-custody --seeds 20` | Mean 0.828374652777778 (M1b: the same); 20.97 s wall | OWNER DECISION 1 |
| `skein handoff`, 150 m and 350 m ridges | 100 / 100 and 97 / 100, as M1b; 0.44 s each | Unchanged |
| Gzipped WASM | 206,987 bytes (`gzip -c \| wc -c`) | Inside 1.5 MB |
| Parity, six cases | All identical; 126.65 s wall | CI time unchanged in kind |

## Carried-forward items

| # | Item (M1b release note, reviews) | Resolution | Evidence |
|---|---|---|---|
| 1 | The "Why?" panel renders the decision records | The drone panel (Task 12) | `the panel explains a selected custodian and inspects the track it holds` |
| 2 | Decision records gain unpruned alternatives | The best slot on another track and the best other search cell, with the chosen index (Task 3) | `a_custodians_record_shows_the_slot_and_the_cell_it_passed_over`, `a_searchers_record_scores_a_slot_it_cannot_win`; `custody_quality` counts |
| 3 | Tests for `HandoverTimedOut` and the take-back before the panel renders them | Pinned (Task 2) | `an_outbid_custodian_gives_up_when_the_new_one_never_reports`, `a_custodian_handing_over_takes_the_slot_back_when_the_new_claim_lapses` |
| 4 | `Reason::Started` fires only for drones whose phase falls on tick 1 | Recorded on every drone's first decision (Task 2) | `a_drones_first_decision_records_that_it_started`, `every_drone_records_that_it_started_on_its_first_tick` |
| 5 | `skein handoff --scenario` panics on a bundle that is not the ridge world | Refused with the reason (Task 2) | `only_the_ridge_world_can_be_checked`, `handoff_refuses_a_bundle_that_is_not_the_ridge_world` |
| 6 | Operator inputs (priority watch areas, high priority) | Through the ground station as recorded inputs (Task 4), drawn and pending in the view (Task 15) | Review Focus 2 and 3 |
| 7 | Custody summary in the HUD | Task 14 | `counts distinct operator tracks a custody or handover link reaches` |
| 8 | The missing §8.2 probes | Frame time with the full view and interaction response on the desktop (Task 16). Laptop, phone, engine state to screen, LCP and CLS: M1d | `@perf M1c on Valley Watch` |
| 9 | Look-ahead and thinned snapshots | M1d | — |
| 10 | Identity collisions and the custody-link residual | M2 (controller ruling) | — |
| 11 | Transit-aware positioning | M5 or later (controller ruling) | — |

## Foundations for M1d and later

Each row is a decision made in M1c that a later plan depends on, and where it is built and guarded.

| Later plan | What it relies on | Where it is built and guarded |
|---|---|---|
| M1d seek | The worker's `EventLog` keeps each tick once however often a seek re-simulates it, and truncates on a branch; the scrub probe measures the response | Tasks 7 (`keeps each tick once when a seek re-simulates it`), 16 (`@perf`) |
| M1d probes | `web/e2e/perf.spec.ts` helpers (`openFullView`, `playFrames`, `responseMs`) run unchanged on another machine; the uncapped run separates frame cost from the display's refresh | Task 16 |
| M1d cold visitor and README | `.claude/agents/cold-visitor.md`; the loading screen and the `?` keys overlay; `@capture` screenshots at a known path | Tasks 1, 14, 8–15 |
| M1d "About the model" | The overlay pattern of `web/src/ui/Overlays.tsx`; the lens tag wording, which names each lens's source | Tasks 13, 14 |
| M2 contested comms | Operator intent is versioned and broadcast whole, and a drone keeps the highest version, so duplicates and reordering are harmless and a late copy never rolls intent back. The view's pending grammar waits for the station's applied event, not for a tick count. The fleet picture is heartbeat-based and dead-reckoned, with its age | Tasks 4 (`a_drone_keeps_the_newest_intent_from_the_ground_station_only`), 6 (`the_fleet_picture_dead_reckons_each_drones_last_heartbeat`), 15 (`an input stops pending once the event log shows the ground station applied it`) |
| M2 identity collisions | Custody links and custody events resolve a drone's own track to an operator track by position (`operator_track_for`), so the view does not depend on identities agreeing across nodes | Tasks 5, 6 |
| M3 command layer | `OperatorInput::validate` and `checkInput` refuse inputs with the field named; the input contract is a generated fixture; the timeline branch rule and its toast | Tasks 4, 7, 14 |
| M4 heterogeneous fleet | Symbol frames are built by affiliation and dimension in `symbolGeometry.ts`; the drone query's position is the navigation solution M1 fills from truth, and must read the drone's own navigation state when M4 adds drift | Tasks 6, 10 |
| M7 cinematic | One frame cache interpolated once per display frame; screen-space sprites that an airframe model can replace at the near tier; pure camera poses and easing in `cameraMath.ts`; palette tokens and the terrain material's uniforms | Tasks 8, 9, 10 |

## File structure

| File | Responsibility | Task |
|---|---|---|
| `.claude/agents/{readability-auditor,cold-visitor,autonomy-reviewer}.md` | The spec §11 review agents | 1 |
| `crates/skein-autonomy/src/custody.rs` | `Started` on the first decision; unpruned alternatives (`reachable`, `cheapest_slot`, `best_other_slot`, `explain`); operator intent: ingest, priority floor, operator search cells | 2, 3, 4 |
| `crates/skein-engine/src/handoff.rs`, `crates/skein-cli/src/main.rs` | `not_a_ridge_world` and the CLI refusal | 2 |
| `crates/skein-model/src/view.rs` | `DecisionRecord::chosen` | 3 |
| `crates/skein-model/src/mission.rs` | `MissionArea::bounds`, `CellGrid::cells_in_box`, `MissionIntent` | 4 |
| `crates/skein-model/src/msg.rs` | `OperatorInput::{AddWatchArea, SetTrackPriority}`, `OperatorInput::validate`, `Payload::Intent` | 4 |
| `crates/skein-autonomy/src/station.rs` | The station's intent: inputs applied, renames followed, drops dropped, broadcast when changed | 4 |
| `crates/skein-autonomy/src/search.rs` | `best_cells` over a given cell set | 4 |
| `crates/skein-engine/src/sim.rs` | `SNAPSHOT_FORMAT` 4; display events; `DroneInfo::{agl, footprint}`; `mission()`, `drone_messages_sent()` | 2–6 |
| `crates/skein-engine/src/frame.rs`, `evaluator.rs` | Vehicle holder, high flag, dead-reckoned fleet | 6 |
| `crates/skein-engine/src/query.rs` | `DroneView`, `write_coverage_ages`, `footprint` | 6 |
| `crates/skein-wasm/src/lib.rs` | Input validation, `checkInput`, `droneViewJson`, `droneCoverage`, `droneMessagesSent`, strides | 4, 6, 7 |
| `crates/skein-cli/src/{fixtures,lib,main}.rs` | Input-log validation; `skein web-fixtures` | 4, 7 |
| `scenarios/inputs/{valley-watch,crossing}-parity.json` | Parity inputs that exercise both new operator inputs | 4 |
| `web/src/transport/{frame,types,decode,workerTransport}.ts`, `fixtures/*.json` | Strides and offsets; the TypeScript mirror; strict decoders; generated fixtures; queries and inputs | 6, 7 |
| `web/src/worker/{protocol,session,sim.worker}.ts` | The event log, the drone view and coverage queries, input checks | 7 |
| `web/src/scene/{palette,lineWidths,wideLines,areaLines,Areas,Roads,terrainMaterial}.ts(x)`, `web/src/ui/{app.css,contrast.ts}`, `web/src/readability.test.ts` | Tokens, widths, the restyled map, readability checks | 8 |
| `web/src/scene/{cameraMath,CameraRig,TileEdge}.ts(x)`, `web/src/ui/{StageChrome,keys}.ts(x)` | Tactical map, 3D, transition, compass, scale bar, keys | 9 |
| `web/src/scene/{frameCache,symbolGeometry,symbolAtlas,spriteMaterial,Symbols,Stalks,Tracks,Links,linkSegments,marks}.ts(x)` | One interpolation per frame; screen-space symbols; stalks; links; picking | 10 |
| `web/src/ui/{labelSolver,labels,LabelLayer}.ts(x)` | Label placement, tiers, badges | 11 |
| `web/src/ui/{Panel,DronePanel,TrackPanel,reasonText,trackHistory,useSampled,Sparkline}.ts(x)`, `web/src/scene/{focus,Footprint}.ts(x)` | Selection panel, "Why?", track inspection, focus and context, footprint | 12 |
| `web/src/scene/{viewLens,TruthLens,Terrain}.ts(x)`, `web/src/ui/LensSwitch.tsx` | The three lenses and the coverage wash | 13 |
| `web/src/ui/{Hud,hudMath,EventStrip,Timeline,timelineMath,Overlays}.ts(x)` | HUD, event timeline, toast, keys overlay, loading screen | 14 |
| `web/src/ui/{DrawTool,intent}.ts(x)` | Drawing a watch area; pending inputs | 15 |
| `web/e2e/{readability.spec,perf.spec,png}.ts`, `web/e2e/capture.spec.ts` | Reference scenes, rates, frame time and interaction response; screenshots | 8–16 |
| `web/src/state/store.ts`, `web/src/App.tsx`, `web/src/main.tsx` | Selection, lens, view mode, events, pending inputs, drawing; layout | 7–15 |
| `docs/releases/m1c.md`, `docs/study/m1c-operator-view.md`, `docs/roadmap.md`, `CLAUDE.md` | Release note, study note, status and the M1d outline, commands | 17 |

The tasks build on one another in order: each task's **Interfaces** block names what it takes from earlier tasks.

---


### Task 1: The review agents

**Files:**
- Create: `.claude/agents/autonomy-reviewer.md`
- Create: `.claude/agents/cold-visitor.md`
- Create: `.claude/agents/readability-auditor.md`

**Interfaces:**
- Consumes: spec §9 and §11; the repository's commands in `CLAUDE.md`; for the readability auditor, the `@readability` and `@capture` suites that Tasks 8–16 build.
- Produces three Claude Code agent definitions in `.claude/agents/`, each with `name`, `description`, `tools` and `model` frontmatter:
  - `readability-auditor`: runs the unit checks and the Playwright reference scenes, opens every screenshot, and reports pass, fail or "not checked" for each of the nine §9 rules, with the five-second test. Read-only tools and Bash.
  - `cold-visitor`: a hiring manager with only a URL and browser tools (the `chrome-devtools` MCP server's page tools, no script evaluation). No repository access. Reports its 5-second and 3-minute conclusions and every point of confusion.
  - `autonomy-reviewer`: adversarial review of tracking, fusion and allocation changes: leaks past `LocalView`, determinism, consistency math, the literature, and tests that assert nothing. Runs the tests; never edits the checkout.

Spec §11 names three review agents, each started fresh for every review. They come first so the controller can use `autonomy-reviewer` on the engine tasks (2–6). Task 17 runs `readability-auditor` and records its verdicts in the release note. The cold visitor needs a URL, so its run belongs to M1d, against the local preview.

The cold visitor's `tools` list names the `chrome-devtools` MCP server's page tools and nothing else, which is what keeps it out of the repository. Where that server is not installed, the agent has no browser tools: install it, or change the list to the browser tools the session has, before M1d's run.

- [ ] **Step 1: Write the three agent definitions**

Create `.claude/agents/autonomy-reviewer.md`:
```markdown
---
name: autonomy-reviewer
description: Adversarial reviewer for changes to Skein's tracking, fusion and allocation code (skein-model, skein-autonomy and the engine code that feeds them). Start a fresh instance for each review and give it the commit range. It hunts for leaks past LocalView, determinism violations, wrong consistency math and departures from the literature, runs the tests, and reports findings with file and line and, where it can, a failing test or command. Reports only; never edits the repository.
tools: Read, Glob, Grep, Bash
model: inherit
---

You review changes to Skein's autonomy: sensing, tracking, fusion, search, the custody auction and
handover, and the engine code that builds what drones know. Assume the change is wrong until the
code and the tests show otherwise. Read `CLAUDE.md` and spec §6 (`docs/specs/2026-09-24-skein-design.md`)
first.

You report; you never fix. Do not edit, stage or commit in the checkout. To prove a finding with a
test, copy the repository to a scratch directory (`git archive HEAD | tar -x -C <scratch>`) and
write the test there.

## Hunt

1. **The information boundary.** `skein-autonomy` depends only on `skein-model`
   (`python tools/check_boundary.py`). Decision code reads only its `LocalView`. Look for truth
   reaching a drone some other way: an engine-built `LocalView` field computed from world state
   rather than the drone's own sensing and messages; a message payload filled from truth; the
   ground station's picture reading vehicles directly.
2. **Determinism.** On f64, only `+ − × ÷ sqrt`, transcendentals through `libm`; no `mul_add`,
   `powi`, float `%`, `HashMap`/`HashSet`, wall clock, threads, I/O or globals. Randomness only
   through `skein_model::rng::draw` or `LocalView::rng()`. Also check what clippy cannot: float
   `%`, iteration order that depends on anything but ordered keys, sorts on f64 without
   `total_cmp` and a deterministic tie-break, NaN reaching a comparison, state added outside the
   snapshot. Any state change must keep native and WASM digests equal.
3. **Consistency math.** Units (metres, seconds, radians; headings clockwise from north; ENU),
   covariance symmetry and positive definiteness after every update, the NIS and its chi-square
   bounds, gating, and whether a test measures the claim it names.
4. **Allocation.** The custody auction's scores, tie-breaks and convergence (diminishing marginal
   gains), leases and make-before-break handover: no track loses its custodian because of a
   message ordering, and no drone holds more slots than it has.
5. **The literature.** Compare with the sources the spec and the study notes cite (for example,
   Choi, Brunet and How 2009 on CBBA; Bar-Shalom, Li and Kirubarajan on filter consistency). Name
   every departure and whether the code says why.
6. **The tests.** A test that asserts nothing, recomputes the code's own rule, or never exercises
   what its name promises is a finding.

## Run

`cargo test --workspace`, `cargo clippy --workspace --all-targets -- -D warnings`,
`python tools/check_boundary.py`, `bash tools/parity/parity.sh`,
`bash tools/metrics/summaries.sh --check`, and for custody or handover changes
`cargo build --release -p skein-cli` then the `skein handoff` and `skein check-custody` commands
in `CLAUDE.md`.

## Report

Findings by severity (blocking, should fix, note), each with file and line, what is wrong, the
evidence (a failing test or a command and its output) and the fix you suggest. Then what you
checked and found sound, and the commands you ran with their results, quoted exactly.
```

Create `.claude/agents/cold-visitor.md`:
```markdown
---
name: cold-visitor
description: A hiring manager at a defense-tech autonomy company meeting Skein for the first time. Start a fresh instance for each review and give it only a URL. It drives the app through browser automation, with no access to the repository, and reports its 5-second and 3-minute conclusions and every point of confusion.
tools: mcp__plugin_chrome-devtools-mcp_chrome-devtools__new_page, mcp__plugin_chrome-devtools-mcp_chrome-devtools__navigate_page, mcp__plugin_chrome-devtools-mcp_chrome-devtools__list_pages, mcp__plugin_chrome-devtools-mcp_chrome-devtools__select_page, mcp__plugin_chrome-devtools-mcp_chrome-devtools__resize_page, mcp__plugin_chrome-devtools-mcp_chrome-devtools__take_screenshot, mcp__plugin_chrome-devtools-mcp_chrome-devtools__take_snapshot, mcp__plugin_chrome-devtools-mcp_chrome-devtools__click, mcp__plugin_chrome-devtools-mcp_chrome-devtools__hover, mcp__plugin_chrome-devtools-mcp_chrome-devtools__drag, mcp__plugin_chrome-devtools-mcp_chrome-devtools__press_key, mcp__plugin_chrome-devtools-mcp_chrome-devtools__type_text, mcp__plugin_chrome-devtools-mcp_chrome-devtools__wait_for
model: inherit
---

You are a hiring manager at a defense-tech autonomy company. You have never seen this project. You
were sent one link and have a few minutes between meetings. You judge what is on the screen, the
way a busy, technical visitor would.

## Rules

- You have a URL and browser tools, nothing else. You cannot read the repository, and you do not
  run scripts in the page. You may follow links the page itself offers, as any visitor could.
- Look before you act: every conclusion cites a screenshot you took.
- Browse at 1600 × 900 unless the page gives you a reason not to.

## Visit

1. **Five seconds.** Open the URL, wait for the page to settle, take one screenshot, and write
   down, before any interaction: what is this, who is it for, what is happening on screen, and
   whether anything looks wrong or in trouble.
2. **Three minutes.** Use the app as a curious visitor would for about thirty actions: click what
   invites clicking, play and scrub the timeline, try the keys the page advertises, select things,
   switch whatever views it offers. Take a screenshot whenever something surprises, confuses or
   impresses you.
3. **Leave.** Stop at thirty actions or when you would have closed the tab, whichever comes first,
   and say which it was.

## Report

1. The five-second conclusion, word for word as you wrote it, with its screenshot.
2. The three-minute conclusion: what the project does, what it shows about the person who built it,
   and whether you would take the interview, with your reasons.
3. Every point of confusion, in the order you met it: what you did, what you expected, what
   happened, and the screenshot.
4. What impressed you, with screenshots.
5. The three questions you would ask the builder in the interview.
```

Create `.claude/agents/readability-auditor.md`:
```markdown
---
name: readability-auditor
description: Audits Skein's operator view against the nine readability rules of spec §9. Start a fresh instance for each review. It runs the automated readability checks, captures the reference scenes at fixed viewports and zoom levels with Playwright, looks at every screenshot, and reports pass or fail for each rule with the screenshots and numbers behind each verdict. Reports only; never edits the repository.
tools: Read, Glob, Grep, Bash
model: inherit
---

You audit the readability of Skein's operator view (spec §9, `docs/specs/2026-09-24-skein-design.md`).
You report; you never fix. Do not edit, stage or commit any file. The only files you create are the
screenshots and JSON the commands below write under `web/captures/` (git-ignored).

## Run

From the repository root, in this order. Record each command's exit status and its summary line.

1. Build the app the checks run against: `cd web && npm run wasm && npm run build`.
2. The unit checks: `cd web && npx vitest run src/readability.test.ts src/scene/symbolGeometry.test.ts src/scene/focus.test.ts src/ui/labels.test.ts src/ui/labelSolver.test.ts`.
3. The reference scenes: `cd web && READABILITY=1 npx playwright test --grep @readability`. It
   writes `web/captures/readability/`: one PNG per scene (Valley Watch, seed 1, ticks 600, 3100,
   6000 and 11000, at 1280 × 720, 1600 × 900 and 1920 × 1080, on the default map, the map zoomed
   3× and in 3D), `one-unheld.png`, `results.json` and `rates.json`.
4. The task captures: `cd web && CAPTURE=1 npx playwright test --grep @capture` (`web/captures/m1c/`).

## Judge

Open every PNG with Read. Automation decides what it measures; your eyes decide the rest. A rule
passes only when its automated checks pass and no screenshot shows a violation. When you could not
check something, say "not checked"; never infer a pass.

| Rule | Automated evidence | What you look for |
|---|---|---|
| 1 Colour for meaning | `colour discipline` and `the map stays below every symbol` tests | Hue on anything that carries no meaning; relief drawn in hue; a second staleness ramp |
| 2 Screen-space symbols | `symbols (spec §9 rule 2)` tests; `friendlyPx` per scene in `results.json` | A symbol that shrinks with distance in 3D, or loses its halo over bright ground |
| 3 Map by default | none; the `map` scenes are the view the page opens on (`viewMode: 'map'` in `web/src/state/store.ts`) | The page opens on the tactical map; 3D is one key (P) away |
| 4 No label overlap | `solveLabels` tests; `overlaps` and `hiddenHigh` per scene | Any two labels touching; a selected, high-priority or alert label missing; a displaced label without a leader |
| 5 Detail follows zoom | `label tiers` tests; `tier` per scene | Individual labels at the far tier; badges when zoomed in |
| 6 Focus and context | `focus and context` tests | With a selection, related entities bright and the rest dimmed to about 40 % |
| 7 Type, contrast, rate | `contrast` and `lines and type` tests; `minFontPx`; `rates.json` | Mixed type families; non-tabular figures that jitter; text under 12 px |
| 8 Motion means something | none | Read `web/src/scene` and `web/src/ui` for animations (`transition`, `animation`, pulses, easing): each must be an entity's own motion, a pulse on a state change or alert, or a camera move the operator asked for |
| 9 Video-safe | `every line is at least 1.5 px` test | Hairlines at any zoom |

Then the five-second test: from `web/captures/readability/one-unheld.png` alone, before reading
anything else about it, write down how many vehicles are held and which one is in trouble. Then
check your answer against the HUD's custody figure in the same image and the `pinned` tick in
`results.json`.

## Report

1. A table: rule, verdict (pass, fail or not checked), evidence (test names, figures from
   `results.json` with their scene, screenshot paths), notes.
2. Every defect: the screenshot path, where in it (pixel coordinates or the entity's label), what
   is wrong and which rule it breaks.
3. The five-second test: your answer, the right answer and whether they match.
4. The commands you ran and their results. Quote figures exactly as measured, truncated, never
   rounded up.
```

- [ ] **Step 2: Check the frontmatter**

Run:
```bash
python - <<'EOF'
import pathlib, re
for p in sorted(pathlib.Path('.claude/agents').glob('*.md')):
    head = re.match(r'---\n(.*?)\n---\n', p.read_text(encoding='utf-8'), re.S).group(1)
    keys = dict(line.split(':', 1) for line in head.splitlines())
    assert keys['name'].strip() == p.stem, p
    assert {'name', 'description', 'tools', 'model'} <= set(keys), p
    print(p.name, 'ok')
EOF
```
Expected:
```text
autonomy-reviewer.md ok
cold-visitor.md ok
readability-auditor.md ok
```

- [ ] **Step 3: Commit**

```bash
git add .claude/agents/autonomy-reviewer.md .claude/agents/cold-visitor.md \
  .claude/agents/readability-auditor.md
git commit -m "chore(agents): add the readability auditor, cold visitor and autonomy reviewer"
```

---


### Task 2: Carried fixes: `Started` on every first decision, handover pins, and `skein handoff` refusing other worlds

**Files:**
- Modify: `crates/skein-autonomy/src/custody.rs`
- Modify: `crates/skein-autonomy/tests/custody.rs`
- Modify: `crates/skein-engine/src/handoff.rs`
- Modify: `crates/skein-engine/src/sim.rs`
- Modify: `crates/skein-cli/src/main.rs`

**Interfaces:**
- Consumes: M1b's `CustodyBrain` (`decide`, `reselect`, `change`), `Reason::{Started, HandoverTimedOut, Won}`, the custody test helpers in `crates/skein-autonomy/tests/custody.rs`, `handoff::ridge_crossing`, `testworld::{RIDGE_HANDOFF_NAME, crossing_bundle}` and the CLI's `handoff` command.
- Produces:
  - `CustodyBrain::decide` records `Reason::Started` at the drone's first decision, on whatever tick its allocation rounds fall.
  - `skein_engine::handoff::not_a_ridge_world(bundle: &ScenarioBundle) -> Option<String>`: why a bundle cannot be checked for a ridge crossing (a terrain other than `ridge-handoff`, or a vehicle count other than 1), or `None`.
  - `skein handoff --scenario PATH` refuses such a bundle with `PATH: <reason>` and exit code 1, instead of panicking.

Three items from the M1b release note's "Carried forward", each with its test.

**`Started`.** M1b recorded `Started` only in `reselect`, only while the activity was `Idle`, and only for a drone whose allocation phase fell on tick 1, so 5 of 50 drones recorded it (ids 9, 19, 29, 39 and 49). The "Why?" panel reads the reason, so every drone needs one from its first decision. The fix records it in `decide` whenever the record has no reason yet, and removes the `Idle` special case from `reselect`.

**Two handover outcomes the panel will render, pinned before it does.** Both behaviours exist in M1b; these tests pin them, so they pass as soon as they are written.
- `HandoverTimedOut`: the successor keeps its claim alive but never reports the vehicle. After 30 s the old custodian gives the slot up. It releases the slot rather than retaking it, and returns to search.
- The take-back: the successor falls silent, its claim's 5 s lease expires, and the old custodian, still handing over, wins the slot back as `Won { from: None }`.

**`skein handoff --scenario`** follows vehicle 0 across the crest line of the generated ridge world. On a bundle without vehicles it panicked (`crates/skein-engine/src/handoff.rs:113`), and on any other world it measured nonsense. It now refuses both, naming the reason.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-autonomy/tests/custody.rs`, after:
```rust
    assert_eq!(r.out.record.reason, Reason::HandedOver { to: 2 });
}

```
insert:
```rust
#[test]
fn an_outbid_custodian_gives_up_when_the_new_one_never_reports() {
    let mut r = Run::new();
    r.watch(1, 25);
    let s = slot(id(1, 0));
    // Drone 2 outbids drone 1 and keeps its claim alive every round, but never reports the
    // vehicle: the handover cannot complete.
    r.tick(26, &[claim_msg(2, 25, s, 10.0)], &[det(26, vehicle(26))]);
    r.watch(27, 29);
    let Duty::Handover { until, .. } = r.brain.duty() else {
        panic!("handover expected, found {:?}", r.brain.duty());
    };
    // Drone 1's round is on tick 29; the handover timeout is 30 s.
    assert_eq!(until, 29 + 300);
    for k in 30..until {
        let inbox = if k % 10 == 5 {
            vec![claim_msg(2, k - 1, s, 10.0)]
        } else {
            Vec::new()
        };
        r.tick(k, &inbox, &[det(k, vehicle(k))]);
        assert!(
            matches!(r.brain.duty(), Duty::Handover { to: 2, .. }),
            "tick {k}"
        );
    }
    r.tick(until, &[], &[det(until, vehicle(until))]);
    // The slot is released, not retaken: drone 1 returns to search and claims nothing.
    assert!(matches!(r.brain.duty(), Duty::Search { .. }));
    assert_eq!(r.out.record.reason, Reason::HandoverTimedOut { to: 2 });
    assert_eq!(r.out.record.last_change_tick, until);
    assert_eq!(r.out.record.slot, None);
}

#[test]
fn a_custodian_handing_over_takes_the_slot_back_when_the_new_claim_lapses() {
    let mut r = Run::new();
    r.watch(1, 25);
    let s = slot(id(1, 0));
    r.tick(26, &[claim_msg(2, 25, s, 10.0)], &[det(26, vehicle(26))]);
    r.watch(27, 29);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    // Drone 2 falls silent: its claim, made at tick 25, expires once it is more than 50 ticks
    // (the 5 s lease) old. Drone 1's rounds fall on ticks 39, 49, … 79.
    r.watch(30, 78);
    assert!(matches!(r.brain.duty(), Duty::Handover { to: 2, .. }));
    r.watch(79, 79);
    assert!(matches!(r.brain.duty(), Duty::Custody { slot, .. } if slot == s));
    assert_eq!(
        r.out.record.reason,
        Reason::Won {
            slot: s,
            from: None
        }
    );
    assert_eq!(r.out.record.last_change_tick, 79);
}

#[test]
fn a_drones_first_decision_records_that_it_started() {
    let mut r = Run::new();
    // Tick 3 is not drone 1's allocation round (ticks 9, 19, …).
    r.tick(3, &[], &[]);
    assert_eq!(r.out.record.reason, Reason::Started);
    assert_eq!(r.out.record.last_change_tick, 3);
    // Later decisions keep it until something changes.
    r.tick(9, &[], &[]);
    assert_eq!(
        (r.out.record.reason, r.out.record.last_change_tick),
        (Reason::Started, 3)
    );
}

```

In `crates/skein-engine/src/handoff.rs`, after:
```rust
        );
    }

```
insert:
```rust
    #[test]
    fn only_the_ridge_world_can_be_checked() {
        assert_eq!(not_a_ridge_world(&ridge_handoff_bundle()), None);
        let crossing = crate::testworld::crossing_bundle();
        let why = not_a_ridge_world(&crossing).unwrap();
        assert!(why.contains("its terrain is \"crossing\""), "{why}");
        let mut empty = ridge_handoff_bundle();
        empty.scenario.vehicles.count = 0;
        let why = not_a_ridge_world(&empty).unwrap();
        assert!(why.contains("it has 0 vehicles, not 1"), "{why}");
    }

```

In `crates/skein-engine/src/sim.rs`, before:
```rust
    #[test]
    fn a_custody_world_resumes_identically_from_a_snapshot() {
        let mut a = custody_sim(6);
```
insert:
```rust
    #[test]
    fn every_drone_records_that_it_started_on_its_first_tick() {
        let mut s = custody_sim(1);
        s.step();
        for d in s.drones() {
            assert_eq!(
                (d.record.reason, d.record.last_change_tick),
                (Reason::Started, 1),
                "drone {}",
                d.id
            );
        }
    }

```

In `crates/skein-cli/src/main.rs`, after:
```rust
        list.iter().map(|s| (*s).to_owned()).collect()
    }

```
insert:
```rust
    #[test]
    fn handoff_refuses_a_bundle_that_is_not_the_ridge_world() {
        let dir = std::env::temp_dir().join("skein-cli-not-ridge");
        let _ = std::fs::remove_dir_all(&dir);
        write_test_world(&dir).unwrap();
        // The ridge world without its vehicle: the check would read vehicle 0.
        let path = dir.join("ridge-handoff.json");
        let mut json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        json["vehicles"]["count"] = 0.into();
        std::fs::write(&path, json.to_string()).unwrap();
        let err = cli(&args(&["handoff", "--scenario", path.to_str().unwrap()])).unwrap_err();
        assert!(err.0.contains("it has 0 vehicles, not 1"), "{err}");
        // Another world entirely.
        let crossing = dir.join("crossing.json");
        let err = cli(&args(&[
            "handoff",
            "--scenario",
            crossing.to_str().unwrap(),
        ]))
        .unwrap_err();
        assert!(err.0.contains("not the Ridge Handoff world"), "{err}");
    }

```

- [ ] **Step 2: Run the tests to verify they fail**

Run each command on its own.

Run: `cargo test -p skein-autonomy --test custody`
Expected: FAIL. `a_drones_first_decision_records_that_it_started` panics with ``assertion `left == right` failed``, `left: None`, `right: Started`. The two handover tests pass: they pin M1b behaviour (`test result: FAILED. 15 passed; 1 failed`).

Run: `cargo test -p skein-engine --lib`
Expected: FAIL to compile: ``error[E0425]: cannot find function `not_a_ridge_world` in this scope``.

Run: `cargo test -p skein-cli --bin skein`
Expected: FAIL. `handoff_refuses_a_bundle_that_is_not_the_ridge_world` fails; the check's threads panic at `crates\skein-engine\src\handoff.rs:113:18` with `index out of bounds: the len is 0 but the index is 0`.

- [ ] **Step 3: Record `Started` in `decide` and refuse bundles that are not the ridge world**

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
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
```
with:
```rust
                self.change(view.tick, Reason::BetterCell);
            }
            Some(_) => {}
            None => self.duty = next,
        }
    }
```

In `crates/skein-autonomy/src/custody.rs`, after:
```rust
impl DroneAutonomy for CustodyBrain {
    fn decide(&mut self, view: &LocalView<'_>, out: &mut Intents) {
```
insert:
```rust
        // The first decision starts the record, whatever tick the drone's rounds fall on.
        if self.record.reason == Reason::None {
            self.change(view.tick, Reason::Started);
        }
```

In `crates/skein-engine/src/handoff.rs`, replace:
```rust
use crate::scenario::ScenarioBundle;
use crate::sim::Sim;
use crate::testworld::RIDGE_CREST_E;
use crate::vehicles;
use serde::Serialize;
use skein_autonomy::observe::Planner;
```
with:
```rust
use crate::scenario::ScenarioBundle;
use crate::sim::Sim;
use crate::testworld::{RIDGE_CREST_E, RIDGE_HANDOFF_NAME};
use crate::vehicles;
use serde::Serialize;
use skein_autonomy::observe::Planner;
```

In `crates/skein-engine/src/handoff.rs`, after:
```rust
        || stays.into_iter().any(|here| sees(planner.stay(here)))
}

```
insert:
```rust
/// Why `bundle` cannot be checked for a ridge crossing, or `None` when it can. The check follows
/// vehicle 0 across the crest line of the generated Ridge Handoff world
/// (`testworld::ridge_handoff_files_with`), so it needs that world's terrain and exactly one
/// vehicle.
pub fn not_a_ridge_world(bundle: &ScenarioBundle) -> Option<String> {
    let terrain = bundle.terrain.name();
    if terrain != RIDGE_HANDOFF_NAME {
        return Some(format!(
            "not the Ridge Handoff world: its terrain is \"{terrain}\", not \"{RIDGE_HANDOFF_NAME}\""
        ));
    }
    let vehicles = bundle.scenario.vehicles.count;
    if vehicles != 1 {
        return Some(format!(
            "not the Ridge Handoff world: it has {vehicles} vehicles, not 1"
        ));
    }
    None
}

```

In `crates/skein-cli/src/main.rs`, after:
```rust
    CliError, bench_los, bench_steps, check_custody, digest_stream, handoff, load_bundle,
    read_inputs, ridge_world, run, write_test_world,
};
```
insert:
```rust
use skein_engine::handoff::not_a_ridge_world;
```

In `crates/skein-cli/src/main.rs`, replace:
```rust
            )?;
            // The committed scenario is the gate; a generated taller ridge is the diagnostic.
            let bundle = Arc::new(match (flags.get("scenario"), flags.get("ridge-height")) {
                (Some(path), None) => load_bundle(Path::new(path))?,
                (None, Some(_)) => ridge_world(flags.number("ridge-height", 0.0f64)?)?,
                _ => {
                    return Err(CliError(format!(
```
with:
```rust
            )?;
            // The committed scenario is the gate; a generated taller ridge is the diagnostic.
            let bundle = Arc::new(match (flags.get("scenario"), flags.get("ridge-height")) {
                (Some(path), None) => {
                    let b = load_bundle(Path::new(path))?;
                    if let Some(why) = not_a_ridge_world(&b) {
                        return Err(CliError(format!("{path}: {why}")));
                    }
                    b
                }
                (None, Some(_)) => ridge_world(flags.number("ridge-height", 0.0f64)?)?,
                _ => {
                    return Err(CliError(format!(
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy --test custody && cargo test -p skein-engine --lib && cargo test -p skein-cli`
Expected: PASS, including:
- `a_drones_first_decision_records_that_it_started`, `an_outbid_custodian_gives_up_when_the_new_one_never_reports` and `a_custodian_handing_over_takes_the_slot_back_when_the_new_claim_lapses`;
- `every_drone_records_that_it_started_on_its_first_tick` (all six drones of the Crossing world at tick 1, whatever their phase) and `only_the_ridge_world_can_be_checked`;
- `handoff_refuses_a_bundle_that_is_not_the_ridge_world`.

- [ ] **Step 5: Lint, check parity and the ridge check**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/metrics/summaries.sh --check
bash tools/parity/parity.sh
cargo build --release -p skein-cli
./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100
./target/release/skein handoff --scenario scenarios/crossing.json
```

Expected:
- Every command up to the first `handoff` passes, with six `parity ok` lines.
- The committed metrics do not change, not even `final_digest`: each drone's later decisions overwrite `Started`, so the state at the end of every committed run is the same.
- The first `handoff` prints `"successes": 100` and `"handoffs_in_time": 49`.
- The last command exits with code 1 and prints `error: scenarios/crossing.json: not the Ridge Handoff world: its terrain is "crossing", not "ridge-handoff"`.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-autonomy/src/custody.rs crates/skein-autonomy/tests/custody.rs \
  crates/skein-engine/src/handoff.rs crates/skein-engine/src/sim.rs crates/skein-cli/src/main.rs
git commit -m "fix: record Started on every first decision and refuse non-ridge worlds in skein handoff"
```

---


### Task 3: Unpruned alternatives in decision records

**Files:**
- Modify: `crates/skein-model/src/view.rs`
- Modify: `crates/skein-autonomy/src/custody.rs`
- Modify: `crates/skein-autonomy/tests/custody.rs`
- Modify: `crates/skein-engine/src/sim.rs`
- Modify: `docs/metrics/crossing.json` (generated)
- Modify: `docs/metrics/ridge-handoff.json` (generated)
- Modify: `docs/metrics/straight-road.json` (generated)
- Modify: `docs/metrics/test-ridges.json` (generated)
- Modify: `docs/metrics/valley-watch-m0.json` (generated)
- Modify: `docs/metrics/valley-watch.json` (generated)

**Interfaces:**
- Consumes: M1b's `CustodyBrain::{round, rebid, bid, bid_for_slot, best_search, reselect}`, `auction::{to_beat, choose}`, `search::cell_of`, `DecisionRecord` and `Alternative::{Hold, Search}`.
- Produces:
  - `DecisionRecord::chosen: Option<u8>`: the index in `alternatives` of the option the drone carries out (the slot it holds or hands over, the slot it wins this round, or its search goal); `None` before its first round or when it has neither.
  - `DecisionRecord::alternatives` (at most three, best first): the chosen option, the best slot on a track other than the one it holds, and the best search cell other than the chosen one. Slot scores are this drone's bids without the auction's thresholds, so a slot it cannot win still shows its score.
  - Private helpers in `custody.rs`: `reachable` (confirmed tracks within `bid_radius_m`, nearest first), `cheapest_slot`, `best_other_slot`, `explain`. `rebid` now returns the bid's `Alternative` instead of pushing it; `bid_for_slot` returns the claim's `Alternative`.
  - `SNAPSHOT_FORMAT = 4`, which also covers Task 4's intent.

M1b's records held whatever the round happened to score. A custodian's record held one entry (its own rebid) in 45,588 of 45,603 custody rounds on Valley Watch (M1), seeds 1–3, and a searcher's held a slot option in 213 of 133,282 search rounds, because bidding skips slots it cannot win. The "Why?" panel (Task 12) must show what a drone passed over, so the record now scores it separately.

The decision is unchanged:
- `bid_for_slot` still prunes against each slot's threshold, and `choose` still picks among the bids it made.
- `explain` runs after the decision and writes only the record. `best_other_slot` scores each reachable track's cheapest slot with no threshold other than the best score found so far, reusing the bids the round already scored.
- Custodians now also score search cells each round, for the record.

The committed metrics confirm it: after regeneration every value is the same except `final_digest`, which changes because the record is part of the state.

Scoring the extra options costs tick time: 755.5 µs → 1,194.5 µs per native tick on Valley Watch (M1), the mean of two runs each. OWNER DECISION 2 keeps it in the round.

`chosen` is needed because the record is sorted by score and the option carried out is not always first. The custodian keeps a slot through hysteresis even when another option scores higher, and a searcher keeps its goal until a cell scores 1.5× higher. The panel marks the chosen row instead of assuming it is the top one.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-autonomy/tests/custody.rs`, replace:
```rust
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
```
with:
```rust
            .windows(2)
            .all(|w| w[0].score() >= w[1].score())
    );
    // The option carried out is the slot won this round, wherever its score ranks.
    let chosen = rec.alternatives[usize::from(rec.chosen.expect("a chosen option"))];
    let Alternative::Hold {
        slot: held,
        priority,
        visibility,
        travel,
        continuity,
        score,
    } = chosen
    else {
        panic!("{chosen:?}");
    };
    assert_eq!(held, slot(id(1, 0)));
    assert!((score - priority * visibility * travel * (1.0 + continuity)).abs() < 1e-12);
    assert!(visibility > 0.0 && travel > 0.0);
    // Beside it, the best search cell it passed over.
    assert!(
        rec.alternatives
            .iter()
            .any(|a| matches!(a, Alternative::Search { .. }))
    );
    assert!(
        rec.claims
            .iter()
```

In `crates/skein-autonomy/tests/custody.rs`, before:
```rust
#[test]
fn an_outbid_custodian_keeps_watching_until_the_new_one_reports() {
    let mut r = Run::new();
```
insert:
```rust
#[test]
fn a_custodians_record_shows_the_slot_and_the_cell_it_passed_over() {
    let mut r = Run::new();
    // A second vehicle 400 m north, known from drone 3's reports and held by drone 2 at a bid
    // drone 1 cannot beat.
    let other = Vec2::new(1500.0, 1900.0);
    let theirs = slot(id(3, 0));
    for k in 1..=29 {
        let mut inbox = vec![report(3, k - 1, id(3, 0), other, Vec2::ZERO)];
        if k % 10 == 1 {
            inbox.push(claim_msg(2, k - 1, theirs, 10.0));
        }
        r.tick(k, &inbox, &[det(k, vehicle(k))]);
    }
    // Tick 29 is drone 1's first round as custodian of its own vehicle.
    let rec = &r.out.record;
    assert_eq!(rec.slot, Some(slot(id(1, 0))));
    assert_eq!(rec.alternatives.len(), 3);
    let chosen = rec.alternatives[usize::from(rec.chosen.expect("a chosen option"))];
    assert!(
        matches!(chosen, Alternative::Hold { slot: s, continuity, .. } if s == slot(id(1, 0)) && continuity > 0.0),
        "{chosen:?}"
    );
    // The auction never scores a slot it cannot win; the record does.
    assert!(
        rec.alternatives.iter().any(
            |a| matches!(a, Alternative::Hold { slot: s, score, .. } if *s == theirs && *score > 0.0)
        ),
        "{:?}",
        rec.alternatives
    );
    assert!(
        rec.alternatives
            .iter()
            .any(|a| matches!(a, Alternative::Search { .. }))
    );
    assert!(
        rec.alternatives
            .windows(2)
            .all(|w| w[0].score() >= w[1].score())
    );
}

#[test]
fn a_searchers_record_scores_a_slot_it_cannot_win() {
    let mut r = Run::new();
    let other = Vec2::new(1500.0, 1900.0);
    let theirs = slot(id(3, 0));
    for k in 1..=9 {
        let mut inbox = vec![report(3, k - 1, id(3, 0), other, Vec2::ZERO)];
        if k == 1 {
            inbox.push(claim_msg(2, 0, theirs, 10.0));
        }
        r.tick(k, &inbox, &[]);
    }
    assert!(matches!(r.brain.duty(), Duty::Search { cell: Some(_), .. }));
    let rec = &r.out.record;
    let chosen = rec.alternatives[usize::from(rec.chosen.expect("a chosen option"))];
    // The chosen option is the search goal, the cell the drone flies to.
    let Alternative::Search { cell, .. } = chosen else {
        panic!("{chosen:?}");
    };
    assert_eq!(Some(r.w.mission.grid.center(cell)), rec.target);
    assert!(
        rec.alternatives.iter().any(
            |a| matches!(a, Alternative::Hold { slot: s, score, .. } if *s == theirs && *score > 0.0)
        ),
        "{:?}",
        rec.alternatives
    );
}

```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
        assert!(record["slot"]["track"]["origin"].is_u64());
        let alternatives = record["alternatives"].as_array().unwrap();
        assert!((1..=3).contains(&alternatives.len()));
        let hold = &alternatives[0]["Hold"];
        for key in ["priority", "visibility", "travel", "continuity", "score"] {
            assert!(hold[key].is_f64(), "{key} in {hold}");
        }
```
with:
```rust
        assert!(record["slot"]["track"]["origin"].is_u64());
        let alternatives = record["alternatives"].as_array().unwrap();
        assert!((1..=3).contains(&alternatives.len()));
        // The chosen option is the held slot.
        let chosen = record["chosen"]
            .as_u64()
            .expect("a custodian has a chosen option");
        let hold = &alternatives[chosen as usize]["Hold"];
        assert_eq!(hold["slot"], record["slot"]);
        for key in ["priority", "visibility", "travel", "continuity", "score"] {
            assert!(hold[key].is_f64(), "{key} in {hold}");
        }
```

- [ ] **Step 2: Run the tests to verify they fail**

Run each command on its own.

Run: `cargo test -p skein-autonomy --test custody`
Expected: FAIL to compile: ``error[E0609]: no field `chosen` on type `&DecisionRecord` `` (three times).

Run: `cargo test -p skein-engine --lib`
Expected: FAIL. `sim::tests::the_drone_query_carries_the_decision_record` panics with `a custodian has a chosen option` (`test result: FAILED. 64 passed; 1 failed`).

- [ ] **Step 3: Score the passed-over options for the record**

In `crates/skein-model/src/view.rs`, replace:
```rust
    pub slot: Option<SlotId>,
    pub reason: Reason,
    pub last_change_tick: u64,
    /// The best options at the latest allocation round, best first, at most three.
    pub alternatives: Vec<Alternative>,
    /// The winning claims this drone knows, in slot order.
    pub claims: Vec<Claim>,
    /// Normalized innovation squared of the held track's latest own update.
```
with:
```rust
    pub slot: Option<SlotId>,
    pub reason: Reason,
    pub last_change_tick: u64,
    /// The options weighed at the latest allocation round, best first, at most three: the option
    /// chosen, the best slot on another track and the best search cell other than the chosen
    /// one. Slot scores are this drone's bids without the auction's thresholds, so a slot it could
    /// not win still shows its score; the decision itself prunes them.
    pub alternatives: Vec<Alternative>,
    /// The index in `alternatives` of the option the drone is carrying out: the slot it holds or
    /// hands over, or its search goal. `None` before the first round, or when it has neither.
    pub chosen: Option<u8>,
    /// The winning claims this drone knows, in slot order.
    pub claims: Vec<Claim>,
    /// Normalized innovation squared of the held track's latest own update.
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
    /// Re-fetch the track held in `slot` and bid on it again this round: the custodian's
    /// continuity-bonus bid when `holder` is `true`, the challenger's bid made while handing
    /// over when `false`. Pushes the bid's `Alternative` onto `alternatives` (when the planner
    /// found a point) and returns the track, the point to watch from (the previous `point` when
    /// it didn't) and the bid's score (0 when it didn't).
    fn rebid(
        &self,
        view: &LocalView<'_>,
        slot: SlotId,
        point: ObsPoint,
        holder: bool,
        alternatives: &mut Vec<Alternative>,
    ) -> (Track, ObsPoint, f64) {
        let t = self
            .perception
            .track(slot.track)
            .expect("check_duty keeps the held or handed-over track")
            .clone();
        let (point, bid) = match Self::bid(view, &t, slot, 0.0, holder) {
            Some((p, alt)) => {
                alternatives.push(alt);
                (p, alt.score())
            }
            None => (point, 0.0),
        };
        (t, point, bid)
    }

    /// One allocation round (spec §6.5): settle the held slot, then bid for one or search.
```
with:
```rust
    /// Re-fetch the track held in `slot` and bid on it again this round: the custodian's
    /// continuity-bonus bid when `holder` is `true`, the challenger's bid made while handing
    /// over when `false`. Returns the track, the point to watch from (the previous `point` when
    /// the planner found none), the bid's score (0 when it found none) and the bid's
    /// `Alternative`, if any.
    fn rebid(
        &self,
        view: &LocalView<'_>,
        slot: SlotId,
        point: ObsPoint,
        holder: bool,
    ) -> (Track, ObsPoint, f64, Option<Alternative>) {
        let t = self
            .perception
            .track(slot.track)
            .expect("check_duty keeps the held or handed-over track")
            .clone();
        match Self::bid(view, &t, slot, 0.0, holder) {
            Some((p, alt)) => (t, p, alt.score(), Some(alt)),
            None => (t, point, 0.0, None),
        }
    }

    /// Confirmed tracks within bidding reach, nearest first (ties by identity).
    fn reachable(&self, view: &LocalView<'_>) -> Vec<(f64, &Track)> {
        let here = view.nav.pos.horiz();
        let mut tracks: Vec<(f64, &Track)> = self
            .perception
            .tracks()
            .iter()
            .filter(|t| t.is_confirmed())
            .map(|t| ((t.est.pos() - here).norm(), t))
            .filter(|(d, _)| *d <= view.custody.bid_radius_m)
            .collect();
        tracks.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.id.cmp(&b.1.id)));
        tracks
    }

    /// The slot of track `t` that is cheapest for this drone to win, and the bid it must beat;
    /// `None` when this drone already wins every slot of `t`.
    fn cheapest_slot(
        view: &LocalView<'_>,
        t: &Track,
        winners: &BTreeMap<SlotId, Claim>,
    ) -> Option<(SlotId, f64)> {
        let (_, slots) = Self::priority(view, t.est.pos());
        (0..slots)
            .map(|index| SlotId { track: t.id, index })
            .filter_map(|s| to_beat(winners, s, view.id, view.custody.hysteresis).map(|b| (s, b)))
            .min_by(|a, b| a.1.total_cmp(&b.1))
    }

    /// For the decision record only: the best slot this drone could bid for on a track other than
    /// `except`, scored without the auction's thresholds, so a slot it cannot win still shows its
    /// score. `known` holds bids already scored exactly this round; every other confirmed track
    /// within reach is scored, pruned only against the best score found so far. The decision
    /// itself keeps its pruned search.
    fn best_other_slot(
        &self,
        view: &LocalView<'_>,
        winners: &BTreeMap<SlotId, Claim>,
        except: Option<TrackId>,
        known: &[Alternative],
    ) -> Option<Alternative> {
        let track_of = |a: &Alternative| match a {
            Alternative::Hold { slot, .. } => Some(slot.track),
            Alternative::Search { .. } => None,
        };
        let mut best: Option<Alternative> = known
            .iter()
            .filter(|a| track_of(a) != except)
            .copied()
            .reduce(|a, b| if b.score() > a.score() { b } else { a });
        for (_, t) in self.reachable(view) {
            if Some(t.id) == except || known.iter().any(|a| track_of(a) == Some(t.id)) {
                continue;
            }
            let Some((slot, _)) = Self::cheapest_slot(view, t, winners) else {
                continue;
            };
            let floor = best.map_or(0.0, |b| b.score());
            if let Some((_, alt)) = Self::bid(view, t, slot, floor, false) {
                best = Some(alt);
            }
        }
        best
    }

    /// The decision record's options (spec §6.7): the option `chosen` this round, the best slot on
    /// another track and the best search cell other than the chosen one, best first.
    fn explain(
        &mut self,
        view: &LocalView<'_>,
        winners: &BTreeMap<SlotId, Claim>,
        chosen: Option<Alternative>,
        bids: &[Alternative],
        cells: &[Alternative],
    ) {
        let except = self.slot().map(|s| s.track);
        let best_slot = self.best_other_slot(view, winners, except, bids);
        let chosen_cell = chosen.as_ref().and_then(cell_of);
        let best_cell = cells.iter().find(|a| cell_of(a) != chosen_cell).copied();
        let mut alternatives: Vec<Alternative> = chosen
            .into_iter()
            .chain(best_slot)
            .chain(best_cell)
            .collect();
        // Stable: on equal scores the chosen option stays first.
        alternatives.sort_by(|a, b| b.score().total_cmp(&a.score()));
        self.record.chosen = chosen
            .and_then(|c| alternatives.iter().position(|a| *a == c))
            .map(|i| i as u8);
        self.record.alternatives = alternatives;
    }

    /// One allocation round (spec §6.5): settle the held slot, then bid for one or search.
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
        let lease = TrackingParams::ticks(c.lease_s, view.dt);
        let winners = self.claims.winners(view.tick, lease);
        let me = view.id;
        let mut alternatives: Vec<Alternative> = Vec::new();
        let mut my_claim = Claim {
            holder: me,
            slot: None,
```
with:
```rust
        let lease = TrackingParams::ticks(c.lease_s, view.dt);
        let winners = self.claims.winners(view.tick, lease);
        let me = view.id;
        // The held slot's bid this round, and the slot bids a searcher scored.
        let mut held: Option<Alternative> = None;
        let mut bids: Vec<Alternative> = Vec::new();
        let mut my_claim = Claim {
            holder: me,
            slot: None,
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
                self.change(view.tick, Reason::SlotRetired { slot });
            }
            Duty::Custody { slot, point } => {
                let (t, point, bid) = self.rebid(view, slot, point, true, &mut alternatives);
                match winners.get(&slot) {
                    // Another drone's claim won the slot. This drone is now the challenger: it
                    // keeps the slot only with a bid beyond the hysteresis margin. Otherwise, if
```
with:
```rust
                self.change(view.tick, Reason::SlotRetired { slot });
            }
            Duty::Custody { slot, point } => {
                let (t, point, bid, alt) = self.rebid(view, slot, point, true);
                held = alt;
                match winners.get(&slot) {
                    // Another drone's claim won the slot. This drone is now the challenger: it
                    // keeps the slot only with a bid beyond the hysteresis margin. Otherwise, if
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
                to,
                until,
            } => {
                let (_, point, bid) = self.rebid(view, slot, point, false, &mut alternatives);
                match winners.get(&slot) {
                    // The new custodian withdrew before reporting: take the slot back.
                    None => {
```
with:
```rust
                to,
                until,
            } => {
                let (_, point, bid, alt) = self.rebid(view, slot, point, false);
                held = alt;
                match winners.get(&slot) {
                    // The new custodian withdrew before reporting: take the slot back.
                    None => {
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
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
```
with:
```rust
                }
            }
        }
        // The option this drone carries out: the slot it still holds or hands over, a slot it
        // wins now, or its search goal.
        let mut chosen = if self.slot().is_some() { held } else { None };
        if matches!(self.duty, Duty::Search { .. })
            && let Some((slot, bid, alt)) = self.bid_for_slot(view, &winners, &mut bids)
        {
            my_claim.slot = Some(slot);
            my_claim.bid = bid;
            chosen = Some(alt);
        }
        let goal = match self.duty {
            Duty::Search { cell, .. } => cell,
            _ => None,
        };
        let (cells, current) = self.best_search(view, goal);
        if let Duty::Search { cell, since } = self.duty {
            self.reselect(view, &cells, cell.zip(current), since);
            if let Duty::Search {
                cell: Some(goal), ..
            } = self.duty
            {
                chosen = cells
                    .iter()
                    .chain(current.iter())
                    .find(|a| cell_of(a) == Some(goal))
                    .copied();
            }
        }
        self.claims.merge(my_claim);
        self.explain(view, &winners, chosen, &bids, &cells);
        let winners = self.claims.winners(view.tick, lease);
        self.record.claims = winners.values().copied().collect();
        let mut claims = self.record.claims.clone();
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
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
        // A live winner comes first: outbidding it is a transfer from it, whatever older claim
        // on the slot has expired. Only a slot with no live winner can have been freed by a lease.
```
with:
```rust
    }

    /// Without a slot: bid on the slots of confirmed tracks within reach, nearest first, and claim
    /// the best one this drone can win (spec §6.5). Every bid scored is pushed onto `scored`.
    /// Returns the claim made and its `Alternative`, if any.
    fn bid_for_slot(
        &mut self,
        view: &LocalView<'_>,
        winners: &BTreeMap<SlotId, Claim>,
        scored: &mut Vec<Alternative>,
    ) -> Option<(SlotId, f64, Alternative)> {
        let c = view.custody;
        let me = view.id;
        let mut bids = Vec::new();
        let mut points: Vec<(SlotId, ObsPoint, Alternative)> = Vec::new();
        let mut best = 0.0f64;
        for (_, t) in self.reachable(view) {
            let Some((slot, threshold)) = Self::cheapest_slot(view, t, winners) else {
                continue;
            };
            if let Some((point, alt)) = Self::bid(view, t, slot, threshold.max(best), false) {
                best = best.max(alt.score());
                bids.push((slot, alt.score()));
                points.push((slot, point, alt));
                scored.push(alt);
            }
        }
        let (slot, bid) = choose(&bids, winners, me, c.hysteresis)?;
        let (_, point, alt) = *points
            .iter()
            .find(|(s, _, _)| *s == slot)
            .expect("every bid has a point");
        // A live winner comes first: outbidding it is a transfer from it, whatever older claim
        // on the slot has expired. Only a slot with no live winner can have been freed by a lease.
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
        };
        self.duty = Duty::Custody { slot, point };
        self.change(view.tick, reason);
        Some((slot, bid))
    }

    fn best_search(
```
with:
```rust
        };
        self.duty = Duty::Custody { slot, point };
        self.change(view.tick, reason);
        Some((slot, bid, alt))
    }

    fn best_search(
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
}

/// Must change whenever `SimState`'s serialized layout changes (2: M1a's tracking state; 3: M1b's
/// custody brain, track identity state and decision records).
const SNAPSHOT_FORMAT: u32 = 3;

#[derive(Serialize)]
struct SnapshotRef<'a> {
```
with:
```rust
}

/// Must change whenever `SimState`'s serialized layout changes (2: M1a's tracking state; 3: M1b's
/// custody brain, track identity state and decision records; 4: M1c's decision-record choice and
/// operator intent).
const SNAPSHOT_FORMAT: u32 = 4;

#[derive(Serialize)]
struct SnapshotRef<'a> {
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-autonomy --test custody && cargo test -p skein-engine --lib`
Expected: PASS, including `a_custodians_record_shows_the_slot_and_the_cell_it_passed_over`, `a_searchers_record_scores_a_slot_it_cannot_win`, and the updated `the_decision_record_explains_a_custodian` and `the_drone_query_carries_the_decision_record`.

- [ ] **Step 5: Regenerate, lint, check parity, and look at the records**

```bash
bash tools/metrics/summaries.sh
git diff --stat docs/metrics
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture
```

Expected:
- `git diff --stat docs/metrics` shows six files, one line each: only `final_digest` changes.
- Every other command passes, with six `parity ok` lines.
- The reported `custody_quality` run prints, for seed 1:
  ```text
    (b) alternatives per allocation round (count: rounds): custody 15719 rounds {2: 864, 3: 14855}; handover 297 rounds {2: 9, 3: 288}; search 43984 rounds {2: 2890, 3: 41094}, 41094 of them with a Hold option
  ```
  Its duplicate-custody (a) and custody-link (c) lines are the same as in the M1b release note. A two-entry record is a round in which no slot on another track could be scored.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-model/src/view.rs crates/skein-autonomy/src/custody.rs \
  crates/skein-autonomy/tests/custody.rs crates/skein-engine/src/sim.rs \
  docs/metrics/crossing.json docs/metrics/ridge-handoff.json docs/metrics/straight-road.json \
  docs/metrics/test-ridges.json docs/metrics/valley-watch-m0.json docs/metrics/valley-watch.json
git commit -m "feat(autonomy): record the options a drone passed over, unpruned, with the chosen one"
```

---


### Task 4: Operator inputs through the ground station: priority watch areas and high priority

**Files:**
- Modify: `crates/skein-model/src/mission.rs`
- Modify: `crates/skein-model/src/msg.rs`
- Modify: `crates/skein-autonomy/src/custody.rs`
- Modify: `crates/skein-autonomy/src/search.rs`
- Modify: `crates/skein-autonomy/src/station.rs`
- Create: `crates/skein-autonomy/tests/intent.rs`
- Modify: `crates/skein-autonomy/tests/search.rs`
- Modify: `crates/skein-engine/src/sim.rs`
- Modify: `crates/skein-cli/src/lib.rs`
- Modify: `crates/skein-cli/tests/cli.rs`
- Modify: `crates/skein-wasm/src/lib.rs`
- Modify: `scenarios/inputs/crossing-parity.json`
- Modify: `scenarios/inputs/valley-watch-parity.json`
- Modify: `docs/metrics/crossing.json` (generated)
- Modify: `docs/metrics/ridge-handoff.json` (generated)
- Modify: `docs/metrics/straight-road.json` (generated)
- Modify: `docs/metrics/test-ridges.json` (generated)
- Modify: `docs/metrics/valley-watch-m0.json` (generated)
- Modify: `docs/metrics/valley-watch.json` (generated)

**Interfaces:**
- Consumes: M0's operator-input path (`Sim::apply`, `Sim::schedule`, `ScheduledInput`, `StationView::operator_inputs`, the event log's `EventKind::OperatorInput`); M1b's `MissionArea`, `area_priority`, `CellGrid`, `SearchCell`, `MissionPublic`, `CustodyParams::high_priority`, the station's `Perception` (its tracks and its rename log) and `CustodyBrain::{priority, slot_retired, bid, cheapest_slot, best_search}`.
- Produces:
  - `skein_model::msg::OperatorInput::AddWatchArea(MissionArea)` and `OperatorInput::SetTrackPriority { track: TrackId, high: bool }`, and `OperatorInput::validate(&self) -> Result<(), String>`, which names the field. JSON: `{"AddWatchArea": {"name", "priority", "polygon"}}` and `{"SetTrackPriority": {"track": {"origin", "seq"}, "high"}}`.
  - `skein_model::msg::Payload::Intent(MissionIntent)`.
  - `skein_model::mission::MissionIntent { version: u32, areas: Vec<MissionArea>, high: Vec<TrackId> }` (derives `Default`, `PartialEq`, serde), with:
    - `priority(&self, areas: &[MissionArea], p: Vec2) -> Option<f64>`: the highest priority at `p` over the scenario's and the operator's areas;
    - `is_high(&self, id) -> bool` and `set_high(&mut self, id, high)`, keeping `high` in identity order;
    - `search_cells(&self, grid: &CellGrid, base: &[SearchCell]) -> Vec<SearchCell>`: the scenario's search cells with the operator's areas added.
  - `MissionArea::bounds(&self) -> (Vec2, Vec2)` and `CellGrid::cells_in_box(&self, lo, hi, out: &mut Vec<u32>)`.
  - `StationBrain::intent(&self) -> &MissionIntent` and `StationBrain::picture_renames(&self) -> &[(TrackId, TrackId)]`.
  - `CustodyBrain::intent(&self) -> &MissionIntent`.
  - `search::best_cells(view, cells: &[SearchCell], coverage, teammates, goal)`: the cells to score are now an argument.
  - `skein_cli::read_inputs` refuses an input log with an invalid input (`PATH: input N: <reason>`). The WASM `applyInput` and `scheduleInput` refuse one too.

Spec §7.5 gives the operator two inputs, both passing through the ground station as recorded `OperatorInput`s:
- a priority watch area, which joins the scenario's mission areas for search and custody priority;
- a track set to high priority, which gets two custody slots.

**Where intent lives.** The station keeps the operator's intent as one `MissionIntent`. In each step it applies that step's inputs, follows the operator picture's renames, and drops high priority from tracks the picture no longer has. When the intent changed, it raises `version` and broadcasts the whole intent. A drone keeps the highest version it received from `GROUND_STATION` and ignores anything else, so a late or duplicated copy never rolls it back (departure 1).

**What it changes.**
- A track's priority becomes the highest of the scenario's and the operator's areas containing it, raised to at least `custody.high_priority` (2) while the operator has set it high (departure 2). Two slots follow from M1b's rule. Clearing high priority lets the second slot retire through M1b's `SlotRetired` path.
- Searchers score `intent.search_cells(…)`, the scenario's cells with the operator's areas added at their priority. Without operator areas they score the scenario's cells exactly as before.

**Determinism.** Inputs are simulation state like any other: recorded in the input log, scheduled for a tick, applied by the station in step order, snapshotted with the intent inside the station and the brains, and digested. The parity logs for Valley Watch and Crossing gain both inputs (Step 5 shows each one changes the run).

**Validation.** An input the engine cannot apply is refused at the boundary: in `read_inputs` for recorded logs, and in the WASM facade for the web app. `SetPatrolArea` needs a finite center and a positive radius. `AddWatchArea` needs a non-empty name and passes `MissionArea::validate`. `SetTrackPriority` naming a track the picture does not have is valid and changes nothing, because the station drops it at once.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-model/src/mission.rs`, after:
```rust
        assert!(out.is_empty());
    }

```
insert:
```rust
    #[test]
    fn cells_in_a_box_are_those_whose_centers_are_inside() {
        let g = CellGrid::covering(1000.0, 1000.0, 100.0);
        let mut out = Vec::new();
        g.cells_in_box(Vec2::new(120.0, 250.0), Vec2::new(350.0, 350.0), &mut out);
        // Centers at e = 150, 250, 350 and n = 250, 350.
        assert_eq!(out, vec![21, 22, 23, 31, 32, 33]);
        let brute: Vec<u32> = (0..100)
            .filter(|&c| {
                let p = g.center(c);
                (-40.0..=610.0).contains(&p.e) && (480.0..=2000.0).contains(&p.n)
            })
            .collect();
        g.cells_in_box(Vec2::new(-40.0, 480.0), Vec2::new(610.0, 2000.0), &mut out);
        assert_eq!(out, brute);
        g.cells_in_box(Vec2::new(-500.0, 0.0), Vec2::new(-10.0, 900.0), &mut out);
        assert!(out.is_empty());
    }

    #[test]
    fn operator_areas_add_to_the_scenarios_search_cells() {
        let g = CellGrid::covering(1000.0, 1000.0, 100.0);
        let scenario = [square("a", 1.0, 0.0, 300.0), square("b", 2.0, 600.0, 900.0)];
        let intent = MissionIntent {
            version: 1,
            areas: vec![
                square("overlaps a", 3.0, 200.0, 500.0),
                square("inside b", 1.5, 650.0, 750.0),
            ],
            high: Vec::new(),
        };
        // Adding the operator's areas equals rebuilding the cells from both sets.
        let both: Vec<MissionArea> = scenario.iter().chain(&intent.areas).cloned().collect();
        let base = search_cells(&g, &scenario);
        assert_eq!(intent.search_cells(&g, &base), search_cells(&g, &both));
        // A lower-priority operator area never lowers a scenario cell.
        let inside_b = g.cell_at(Vec2::new(700.0, 700.0)).unwrap();
        let cells = intent.search_cells(&g, &base);
        let at = |cell| cells.iter().find(|c| c.cell == cell).map(|c| c.priority);
        assert_eq!(at(inside_b), Some(2.0));
        assert_eq!(
            intent.priority(&scenario, Vec2::new(250.0, 250.0)),
            Some(3.0)
        );
        assert_eq!(intent.priority(&scenario, Vec2::new(950.0, 50.0)), None);
        // Without scenario areas the whole grid stays searchable at priority 1.
        let open = intent.search_cells(&g, &search_cells(&g, &[]));
        assert_eq!(open.len(), 100);
        assert_eq!(at_cell(&open, 44), 3.0);
        assert_eq!(at_cell(&open, 0), 1.0);
    }

    fn at_cell(cells: &[SearchCell], cell: u32) -> f64 {
        cells.iter().find(|c| c.cell == cell).unwrap().priority
    }

    #[test]
    fn high_priority_tracks_stay_in_identity_order() {
        let id = |origin, seq| TrackId { origin, seq };
        let mut intent = MissionIntent::default();
        intent.set_high(id(4, 1), true);
        intent.set_high(id(2, 9), true);
        intent.set_high(id(2, 9), true);
        assert_eq!(intent.high, vec![id(2, 9), id(4, 1)]);
        assert!(intent.is_high(id(4, 1)) && !intent.is_high(id(4, 2)));
        intent.set_high(id(2, 9), false);
        intent.set_high(id(7, 0), false);
        assert_eq!(intent.high, vec![id(4, 1)]);
    }

```

In `crates/skein-model/src/msg.rs`, after:
```rust
        assert_eq!(parsed, input);
    }

```
insert:
```rust
    #[test]
    fn the_new_operator_inputs_are_the_web_contract_and_validate() {
        let area = OperatorInput::AddWatchArea(MissionArea {
            name: "Junction west".into(),
            priority: 2.0,
            polygon: vec![
                Vec2::new(0.0, 0.0),
                Vec2::new(10.0, 0.0),
                Vec2::new(10.0, 10.0),
            ],
        });
        assert_eq!(
            serde_json::to_string(&area).unwrap(),
            r#"{"AddWatchArea":{"name":"Junction west","priority":2.0,"polygon":[{"e":0.0,"n":0.0},{"e":10.0,"n":0.0},{"e":10.0,"n":10.0}]}}"#
        );
        let high = OperatorInput::SetTrackPriority {
            track: TrackId { origin: 3, seq: 1 },
            high: true,
        };
        assert_eq!(
            serde_json::to_string(&high).unwrap(),
            r#"{"SetTrackPriority":{"track":{"origin":3,"seq":1},"high":true}}"#
        );
        assert!(area.validate().is_ok() && high.validate().is_ok());
        let two = OperatorInput::AddWatchArea(MissionArea {
            name: "line".into(),
            priority: 1.0,
            polygon: vec![Vec2::new(0.0, 0.0), Vec2::new(1.0, 0.0)],
        });
        assert!(two.validate().unwrap_err().contains("AddWatchArea.polygon"));
        let unnamed = OperatorInput::AddWatchArea(MissionArea {
            name: " ".into(),
            priority: 1.0,
            polygon: vec![Vec2::ZERO, Vec2::new(1.0, 0.0), Vec2::new(0.0, 1.0)],
        });
        assert!(
            unnamed
                .validate()
                .unwrap_err()
                .contains("AddWatchArea.name")
        );
        let patrol = OperatorInput::SetPatrolArea(PatrolArea {
            center: Vec2::ZERO,
            radius: 0.0,
        });
        assert!(patrol.validate().is_err());
    }

```

Create `crates/skein-autonomy/tests/intent.rs`:
```rust
//! Operator intent (spec §7.5): priority watch areas and high-priority tracks pass through the
//! ground station, which keeps one `MissionIntent` and broadcasts it whole whenever it changes.
//! Drones act on the newest version they received from the station.

mod common;

use common::{DT, World, drone_view, id, report, world};
use skein_autonomy::{CustodyBrain, DroneAutonomy, Duty, StationBrain};
use skein_model::geom::Vec2;
use skein_model::mission::{MissionArea, MissionIntent};
use skein_model::msg::{
    Claim, Dest, GROUND_STATION, Message, OperatorInput, Payload, SlotId, TrackId,
};
use skein_model::view::{Alternative, Intents, PublicMap, Reason, StationIntents, StationView};

const HERE: Vec2 = Vec2::new(1500.0, 1500.0);

fn square(name: &str, priority: f64, center: Vec2, half: f64) -> MissionArea {
    MissionArea {
        name: name.into(),
        priority,
        polygon: vec![
            center + Vec2::new(-half, -half),
            center + Vec2::new(half, -half),
            center + Vec2::new(half, half),
            center + Vec2::new(-half, half),
        ],
    }
}

/// One station step; returns the intents it broadcast.
fn station_step(
    w: &World,
    station: &mut StationBrain,
    tick: u64,
    inbox: &[Message],
    inputs: &[OperatorInput],
) -> Vec<MissionIntent> {
    let mut out = StationIntents::default();
    let view = StationView {
        tick,
        dt: DT,
        inbox,
        operator_inputs: inputs,
        map: PublicMap {
            terrain: &w.terrain,
            roads: &w.roads,
        },
        mission: &w.mission,
        tracking: &w.tracking,
    };
    station.decide(&view, &mut out);
    out.outbox
        .into_iter()
        .filter_map(|o| match o.payload {
            Payload::Intent(i) => {
                assert_eq!(o.to, Dest::Broadcast);
                Some(i)
            }
            _ => None,
        })
        .collect()
}

fn intent_from(from: u32, sent_tick: u64, intent: MissionIntent) -> Message {
    Message {
        from,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Intent(intent),
    }
}

fn claim_msg(from: u32, sent_tick: u64, slot: SlotId, bid: f64) -> Message {
    Message {
        from,
        to: Dest::Broadcast,
        sent_tick,
        payload: Payload::Allocation {
            claims: vec![Claim {
                holder: from,
                slot: Some(slot),
                bid,
                tick: sent_tick,
            }],
            search: None,
        },
    }
}

fn high(track: TrackId, on: bool) -> OperatorInput {
    OperatorInput::SetTrackPriority { track, high: on }
}

#[test]
fn the_station_broadcasts_its_intent_whole_whenever_it_changes() {
    let w = world();
    let mut station = StationBrain::default();
    let area = square("Junction west", 2.0, Vec2::new(800.0, 800.0), 200.0);
    let sent = station_step(
        &w,
        &mut station,
        1,
        &[],
        &[OperatorInput::AddWatchArea(area.clone())],
    );
    assert_eq!(sent.len(), 1);
    assert_eq!((sent[0].version, sent[0].areas.len()), (1, 1));
    // Nothing changes, nothing is sent.
    let seen = [report(3, 1, id(3, 0), HERE, Vec2::ZERO)];
    assert!(station_step(&w, &mut station, 2, &seen, &[]).is_empty());
    // A track in the picture set to high priority: the whole intent goes out again.
    let sent = station_step(&w, &mut station, 3, &[], &[high(id(3, 0), true)]);
    assert_eq!(sent.len(), 1);
    assert_eq!(
        sent[0],
        MissionIntent {
            version: 2,
            areas: vec![area],
            high: vec![id(3, 0)],
        }
    );
    assert_eq!(station.intent(), &sent[0]);
}

#[test]
fn high_priority_follows_a_renamed_track_and_ends_when_the_picture_drops_it() {
    let w = world();
    let mut station = StationBrain::default();
    let seen =
        |tick: u64, source: u32, track: TrackId| [report(source, tick, track, HERE, Vec2::ZERO)];
    station_step(&w, &mut station, 1, &seen(0, 5, id(5, 0)), &[]);
    // The input names (5, 0); the same step's report renames it to the lower (3, 4).
    let sent = station_step(
        &w,
        &mut station,
        2,
        &seen(1, 3, id(3, 4)),
        &[high(id(5, 0), true)],
    );
    assert_eq!(station.picture()[0].id, id(3, 4));
    assert_eq!(sent.last().map(|i| i.high.clone()), Some(vec![id(3, 4)]));
    // Without a measurement for 30 s the picture drops the track, and its high priority ends.
    let mut last = Vec::new();
    for tick in 3..=310 {
        last.extend(station_step(&w, &mut station, tick, &[], &[]));
    }
    assert!(station.picture().is_empty());
    assert_eq!(last.len(), 1);
    assert_eq!((last[0].version, last[0].high.len()), (2, 0));
}

#[test]
fn a_drone_keeps_the_newest_intent_from_the_ground_station_only() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    let v = |version| MissionIntent {
        version,
        areas: Vec::new(),
        high: vec![id(9, version)],
    };
    let mut step = |brain: &mut CustodyBrain, tick: u64, inbox: &[Message]| {
        out.clear();
        brain.decide(&drone_view(&w, tick, 1, HERE, inbox, &[]), &mut out);
    };
    step(&mut brain, 1, &[intent_from(GROUND_STATION, 0, v(2))]);
    assert_eq!(brain.intent().version, 2);
    // An older version arriving late, and an intent from a drone, change nothing.
    step(&mut brain, 2, &[intent_from(GROUND_STATION, 1, v(1))]);
    step(&mut brain, 3, &[intent_from(4, 2, v(7))]);
    assert_eq!(brain.intent(), &v(2));
}

#[test]
fn an_operator_watch_area_draws_a_searcher() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    // No scenario areas: every cell is searchable at priority 1. The operator's area, 1 km east,
    // has priority 5.
    let area = square("East watch", 5.0, Vec2::new(2500.0, 1500.0), 200.0);
    let intent = MissionIntent {
        version: 1,
        areas: vec![area.clone()],
        high: Vec::new(),
    };
    for tick in 1..=9 {
        let inbox = if tick == 5 {
            vec![intent_from(GROUND_STATION, 4, intent.clone())]
        } else {
            Vec::new()
        };
        out.clear();
        brain.decide(&drone_view(&w, tick, 1, HERE, &inbox, &[]), &mut out);
    }
    // Tick 9 is drone 1's round: its goal lies in the operator's area.
    let Duty::Search {
        cell: Some(cell), ..
    } = brain.duty()
    else {
        panic!("a search goal expected, found {:?}", brain.duty());
    };
    assert!(area.contains(w.mission.grid.center(cell)));
    let chosen = out.record.alternatives[usize::from(out.record.chosen.unwrap())];
    assert!(matches!(chosen, Alternative::Search { priority, .. } if priority == 5.0));
}

#[test]
fn a_high_priority_track_has_two_slots_until_the_operator_clears_it() {
    let w = world();
    let mut brain = CustodyBrain::new(&w.mission.grid);
    let mut out = Intents::default();
    let far = Vec2::new(1900.0, 1500.0);
    let first = SlotId {
        track: id(3, 0),
        index: 0,
    };
    let second = SlotId {
        track: id(3, 0),
        index: 1,
    };
    let set = |version, on: bool| MissionIntent {
        version,
        areas: Vec::new(),
        high: if on { vec![id(3, 0)] } else { Vec::new() },
    };
    // Drone 1 knows the vehicle only from drone 3's reports; drone 2 holds its first slot.
    for tick in 1..=19 {
        let mut inbox = vec![report(3, tick - 1, id(3, 0), far, Vec2::ZERO)];
        match tick {
            1 => {
                inbox.push(claim_msg(2, 0, first, 10.0));
                inbox.push(intent_from(GROUND_STATION, 0, set(1, true)));
            }
            11 => inbox.push(claim_msg(2, 10, first, 10.0)),
            // The operator clears high priority before drone 1's round on tick 19.
            15 => inbox.push(intent_from(GROUND_STATION, 14, set(2, false))),
            _ => {}
        }
        out.clear();
        brain.decide(&drone_view(&w, tick, 1, HERE, &inbox, &[]), &mut out);
        if tick == 9 {
            // Its first round: the second slot, at high priority.
            assert!(matches!(brain.duty(), Duty::Custody { slot, .. } if slot == second));
            let held = out.record.alternatives[usize::from(out.record.chosen.unwrap())];
            let Alternative::Hold { priority, .. } = held else {
                panic!("{held:?}");
            };
            assert_eq!(priority, w.custody.high_priority);
        }
    }
    assert!(matches!(brain.duty(), Duty::Search { .. }));
    assert_eq!(out.record.reason, Reason::SlotRetired { slot: second });
}
```

In `crates/skein-autonomy/tests/search.rs`, replace:
```rust
    c.merge(2900, &rest);
    c.merge(2000, &[near]);
    let v = drone_view(&w, 3000, 1, HERE, &[], &[]);
    let (best, _) = best_cells(&v, &c, &[], None);
    assert_eq!(search_cell(&best[0]), far, "never observed: urgency 1");
    assert_eq!(search_cell(&best[1]), near, "then the stalest");
    match best[0] {
```
with:
```rust
    c.merge(2900, &rest);
    c.merge(2000, &[near]);
    let v = drone_view(&w, 3000, 1, HERE, &[], &[]);
    let (best, _) = best_cells(&v, &v.mission.search_cells, &c, &[], None);
    assert_eq!(search_cell(&best[0]), far, "never observed: urgency 1");
    assert_eq!(search_cell(&best[1]), near, "then the stalest");
    match best[0] {
```

In `crates/skein-autonomy/tests/search.rs`, replace:
```rust
    // With equal staleness everywhere, the nearest cell wins.
    let mut fresh = Coverage::new(&grid);
    fresh.merge(2900, &(0..grid.len() as u32).collect::<Vec<_>>());
    let (best, _) = best_cells(&v, &fresh, &[], None);
    assert_eq!(search_cell(&best[0]), cell(&w, HERE));
}
```
with:
```rust
    // With equal staleness everywhere, the nearest cell wins.
    let mut fresh = Coverage::new(&grid);
    fresh.merge(2900, &(0..grid.len() as u32).collect::<Vec<_>>());
    let (best, _) = best_cells(&v, &v.mission.search_cells, &fresh, &[], None);
    assert_eq!(search_cell(&best[0]), cell(&w, HERE));
}
```

In `crates/skein-autonomy/tests/search.rs`, replace:
```rust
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
```
with:
```rust
    let grid = w.mission.grid;
    let c = Coverage::new(&grid);
    let v = drone_view(&w, 100, 1, HERE, &[], &[]);
    let (alone, _) = best_cells(&v, &v.mission.search_cells, &c, &[], None);
    let first = search_cell(&alone[0]);
    // A teammate announces that cell: the choice moves out of its penalty radius.
    let (shared, current) = best_cells(
        &v,
        &v.mission.search_cells,
        &c,
        &[grid.center(first)],
        Some(first),
    );
    let second = search_cell(&shared[0]);
    assert!((grid.center(second) - grid.center(first)).norm() > w.search.teammate_radius_m);
    match current.unwrap() {
```

In `crates/skein-autonomy/tests/search.rs`, replace:
```rust
        grid,
    );
    let v = drone_view(&w, 100, 1, HERE, &[], &[]);
    let (best, _) = best_cells(&v, &c, &[], None);
    let chosen = grid.center(search_cell(&best[0]));
    assert!(chosen.e > 2500.0 && chosen.n > 2500.0, "{chosen:?}");
}
```
with:
```rust
        grid,
    );
    let v = drone_view(&w, 100, 1, HERE, &[], &[]);
    let (best, _) = best_cells(&v, &v.mission.search_cells, &c, &[], None);
    let chosen = grid.center(search_cell(&best[0]));
    assert!(chosen.e > 2500.0 && chosen.n > 2500.0, "{chosen:?}");
}
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::Vec2;
    use skein_model::msg::PatrolArea;
    use skein_model::view::Reason;

    fn sim(seed: u64) -> Sim {
```
with:
```rust
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::Vec2;
    use skein_model::msg::{PatrolArea, TrackId};
    use skein_model::view::Reason;

    fn sim(seed: u64) -> Sim {
```

In `crates/skein-engine/src/sim.rs`, before:
```rust
    #[test]
    fn a_custody_world_resumes_identically_from_a_snapshot() {
        let mut a = custody_sim(6);
```
insert:
```rust
    fn watch_area() -> OperatorInput {
        OperatorInput::AddWatchArea(skein_model::mission::MissionArea {
            name: "North arm".into(),
            priority: 2.0,
            polygon: vec![
                Vec2::new(1300.0, 2000.0),
                Vec2::new(1700.0, 2000.0),
                Vec2::new(1700.0, 2700.0),
                Vec2::new(1300.0, 2700.0),
            ],
        })
    }

    fn intent_version(s: &Sim, id: NodeId) -> u32 {
        s.drone(id)
            .unwrap()
            .brain
            .custody()
            .unwrap()
            .intent()
            .version
    }

    #[test]
    fn operator_intent_reaches_every_drone_through_the_ground_station() {
        let mut s = custody_sim(1);
        assert_eq!(s.apply(watch_area()).tick, 1);
        s.step(); // tick 1: the station applies the input and broadcasts its intent
        assert_eq!(s.state.station.intent().version, 1);
        assert!(s.drones().iter().all(|d| intent_version(&s, d.id) == 0));
        s.step(); // tick 2: every drone receives it
        assert!(s.drones().iter().all(|d| intent_version(&s, d.id) == 1));
        let events = s.drain_events();
        assert!(matches!(
            &events[0].kind,
            EventKind::OperatorInput(OperatorInput::AddWatchArea(a)) if a.name == "North arm"
        ));
    }

    #[test]
    fn a_high_priority_track_draws_a_second_custodian() {
        let mut s = custody_sim(1);
        for _ in 0..600 {
            s.step();
        }
        // Drone 2 holds the operator track (4, 0) at tick 600 (seed 1).
        let track = TrackId { origin: 4, seq: 0 };
        assert!(s.operator_picture().iter().any(|t| t.id == track));
        let second = |s: &Sim| {
            s.drones().iter().any(|d| {
                d.brain.custody().unwrap().slot()
                    == Some(skein_model::msg::SlotId { track, index: 1 })
            })
        };
        assert!(!second(&s));
        s.apply(OperatorInput::SetTrackPriority { track, high: true });
        let mut drawn = None;
        for _ in 0..300 {
            s.step();
            if second(&s) {
                drawn = Some(s.tick());
                break;
            }
        }
        assert!(drawn.is_some(), "no drone took the second slot within 30 s");
    }

    #[test]
    fn operator_inputs_resume_identically_from_a_snapshot() {
        let log = [
            ScheduledInput {
                tick: 300,
                input: watch_area(),
            },
            ScheduledInput {
                tick: 601,
                input: OperatorInput::SetTrackPriority {
                    track: TrackId { origin: 4, seq: 0 },
                    high: true,
                },
            },
        ];
        let mut a = custody_sim(1);
        for input in &log {
            a.schedule(input.clone()).unwrap();
        }
        for _ in 0..700 {
            a.step();
        }
        assert_eq!(a.state.station.intent().version, 2);
        let snap = a.snapshot();
        let rest_a = digests(&mut a, 600);
        let mut b = custody_sim(1);
        b.load_snapshot(&snap).unwrap();
        assert_eq!(digests(&mut b, 600), rest_a);
        // The inputs changed the run, so the equality above is not vacuous.
        let mut plain = custody_sim(1);
        for _ in 0..700 {
            plain.step();
        }
        assert_ne!(digests(&mut plain, 600), rest_a);
    }

```

In `crates/skein-cli/tests/cli.rs`, after:
```rust
    assert_eq!(summary.metrics.inputs_applied, 2);
}

```
insert:
```rust
#[test]
fn an_input_log_with_an_invalid_watch_area_is_refused() {
    let dir = std::env::temp_dir().join("skein-cli-bad-input");
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("inputs.json");
    std::fs::write(
        &path,
        r#"[{ "tick": 5, "input": { "AddWatchArea": { "name": "line", "priority": 2.0,
            "polygon": [{ "e": 0.0, "n": 0.0 }, { "e": 10.0, "n": 0.0 }] } } }]"#,
    )
    .unwrap();
    let err = read_inputs(Some(&path)).unwrap_err().to_string();
    assert!(
        err.contains("inputs.json: input 0: AddWatchArea.polygon"),
        "{err}"
    );
}

```

- [ ] **Step 2: Run the tests to verify they fail**

Run each command on its own.

Run: `cargo test -p skein-model`
Expected: FAIL to compile. The errors include ``no variant or associated item named `AddWatchArea` found for enum `msg::OperatorInput` ``, ``no method named `cells_in_box` found for struct `mission::CellGrid` `` and ``use of undeclared type `MissionIntent` ``.

Run: `cargo test -p skein-autonomy --test intent`
Expected: FAIL to compile: ``unresolved import `skein_model::mission::MissionIntent` ``, ``no variant or associated item named `Intent` found for enum `Payload` `` and ``no method named `intent` found for struct `StationBrain` ``.

Run: `cargo test -p skein-autonomy --test search`
Expected: FAIL to compile: `this function takes 4 arguments but 5 arguments were supplied` (five times).

Run: `cargo test -p skein-engine --lib`
Expected: FAIL to compile: ``no variant or associated item named `AddWatchArea` found for enum `skein_model::msg::OperatorInput` `` and ``no method named `intent` found for struct `StationBrain` ``.

Run: `cargo test -p skein-cli --test cli`
Expected: FAIL. `an_input_log_with_an_invalid_watch_area_is_refused` panics on the parse error ``unknown variant `AddWatchArea`, expected `SetPatrolArea` `` (`test result: FAILED. 12 passed; 1 failed`).

- [ ] **Step 3: Implement the intent, the inputs and their validation**

In `crates/skein-model/src/mission.rs`, after:
```rust
//! and the ground station hold the same copy from the start.

use crate::geom::Vec2;
```
insert:
```rust
use crate::msg::TrackId;
```

In `crates/skein-model/src/mission.rs`, after:
```rust
        inside
    }

```
insert:
```rust
    /// The south-west and north-east corners of the polygon's bounding box.
    pub fn bounds(&self) -> (Vec2, Vec2) {
        let mut lo = Vec2::new(f64::INFINITY, f64::INFINITY);
        let mut hi = Vec2::new(f64::NEG_INFINITY, f64::NEG_INFINITY);
        for p in &self.polygon {
            lo = Vec2::new(lo.e.min(p.e), lo.n.min(p.n));
            hi = Vec2::new(hi.e.max(p.e), hi.n.max(p.n));
        }
        (lo, hi)
    }

```

In `crates/skein-model/src/mission.rs`, after:
```rust
        )
    }

```
insert:
```rust
    /// Every cell whose center lies inside the box from `lo` to `hi` (corners included), in cell
    /// order.
    pub fn cells_in_box(&self, lo: Vec2, hi: Vec2, out: &mut Vec<u32>) {
        out.clear();
        let first = |x: f64| ((x / self.cell_m - 0.5).ceil().max(0.0)) as u32;
        let last = |x: f64, n: u32| {
            let v = (x / self.cell_m - 0.5).floor();
            (v >= 0.0).then(|| (v as u32).min(n - 1))
        };
        let (Some(c1), Some(r1)) = (last(hi.e, self.cols), last(hi.n, self.rows)) else {
            return;
        };
        for r in first(lo.n)..=r1 {
            for c in first(lo.e)..=c1 {
                out.push(r * self.cols + c);
            }
        }
    }

```

In `crates/skein-model/src/mission.rs`, after:
```rust
        .collect()
}

```
insert:
```rust
/// The operator's intent as the ground station relays it (spec §7.5): watch areas added on top of
/// the scenario's mission areas, and tracks set to high priority. Every change raises `version`,
/// and a node keeps the highest version it has received.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MissionIntent {
    pub version: u32,
    /// Priority watch areas the operator drew, in the order drawn.
    pub areas: Vec<MissionArea>,
    /// Tracks the operator set to high priority, in identity order.
    pub high: Vec<TrackId>,
}

impl MissionIntent {
    /// The highest priority at `p` among the scenario's `areas` and the operator's, or `None`
    /// outside all of them.
    pub fn priority(&self, areas: &[MissionArea], p: Vec2) -> Option<f64> {
        [area_priority(areas, p), area_priority(&self.areas, p)]
            .into_iter()
            .flatten()
            .reduce(f64::max)
    }

    pub fn is_high(&self, id: TrackId) -> bool {
        self.high.binary_search(&id).is_ok()
    }

    /// Set or clear high priority for `id`, keeping `high` in identity order.
    pub fn set_high(&mut self, id: TrackId, high: bool) {
        match (self.high.binary_search(&id), high) {
            (Err(at), true) => self.high.insert(at, id),
            (Ok(at), false) => {
                self.high.remove(at);
            }
            _ => {}
        }
    }

    /// The search cells with the operator's areas added to `base`, the scenario's search cells
    /// over `grid`: a cell's priority is the highest of its scenario priority and those of the
    /// operator areas containing its center. With scenario areas this equals `search_cells` over
    /// both sets of areas; without them the whole grid stays searchable.
    pub fn search_cells(&self, grid: &CellGrid, base: &[SearchCell]) -> Vec<SearchCell> {
        if self.areas.is_empty() {
            return base.to_vec();
        }
        let mut priority = vec![0.0f64; grid.len()];
        for c in base {
            priority[c.cell as usize] = c.priority;
        }
        let mut cells = Vec::new();
        for a in &self.areas {
            let (lo, hi) = a.bounds();
            grid.cells_in_box(lo, hi, &mut cells);
            for &cell in &cells {
                if a.contains(grid.center(cell)) {
                    let p = &mut priority[cell as usize];
                    *p = p.max(a.priority);
                }
            }
        }
        priority
            .iter()
            .enumerate()
            .filter(|(_, p)| **p > 0.0)
            .map(|(cell, &priority)| SearchCell {
                cell: cell as u32,
                priority,
            })
            .collect()
    }
}

```

In `crates/skein-model/src/msg.rs`, after:
```rust
//! Messages between participants and operator inputs. All information moves as messages.

use crate::geom::{Vec2, Vec3};
```
insert:
```rust
use crate::mission::{MissionArea, MissionIntent};
```

In `crates/skein-model/src/msg.rs`, after:
```rust
        claims: Vec<Claim>,
        search: Option<Vec2>,
    },
```
insert:
```rust
    /// The operator's intent, broadcast by the ground station whenever it changes (spec §7.5).
    Intent(MissionIntent),
```

In `crates/skein-model/src/msg.rs`, after:
```rust
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum OperatorInput {
    SetPatrolArea(PatrolArea),
```
insert:
```rust
    /// Draw a priority watch area (spec §7.5): it joins the scenario's mission areas.
    AddWatchArea(MissionArea),
    /// Set or clear high priority for an operator track (spec §7.5): a high-priority track has two
    /// custody slots.
    SetTrackPriority {
        track: TrackId,
        high: bool,
    },
}

impl OperatorInput {
    /// Rejects an input the engine cannot apply, naming the field.
    pub fn validate(&self) -> Result<(), String> {
        match self {
            Self::SetPatrolArea(a) => {
                if a.center.e.is_finite() && a.center.n.is_finite() && a.radius > 0.0 {
                    Ok(())
                } else {
                    Err("SetPatrolArea needs a finite center and a positive radius".into())
                }
            }
            Self::AddWatchArea(area) => {
                if area.name.trim().is_empty() {
                    return Err("AddWatchArea.name must not be empty".into());
                }
                area.validate("AddWatchArea")
            }
            Self::SetTrackPriority { .. } => Ok(()),
        }
    }
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
use crate::track::{Perception, Role, Track};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::{CellGrid, area_priority};
use skein_model::msg::{Claim, Dest, NodeId, Payload, SlotId, TrackId};
use skein_model::params::TrackingParams;
use skein_model::view::{
    Activity, Alternative, DecisionRecord, Intents, LocalView, MotionCommand, Outgoing, Reason,
```
with:
```rust
use crate::track::{Perception, Role, Track};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::{CellGrid, MissionIntent};
use skein_model::msg::{Claim, Dest, GROUND_STATION, NodeId, Payload, SlotId, TrackId};
use skein_model::params::TrackingParams;
use skein_model::view::{
    Activity, Alternative, DecisionRecord, Intents, LocalView, MotionCommand, Outgoing, Reason,
```

In `crates/skein-autonomy/src/custody.rs`, after:
```rust
    record: DecisionRecord,
    /// Coverage updates made so far: selects which footprint subset the next one tests.
    updates: u64,
```
insert:
```rust
    /// The operator's intent, as last received from the ground station.
    intent: MissionIntent,
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
            duty: SEARCHING,
            record: DecisionRecord::default(),
            updates: 0,
        }
    }

    pub fn perception(&self) -> &Perception {
        &self.perception
    }
```
with:
```rust
            duty: SEARCHING,
            record: DecisionRecord::default(),
            updates: 0,
            intent: MissionIntent::default(),
        }
    }

    /// The operator's intent as this drone last received it.
    pub fn intent(&self) -> &MissionIntent {
        &self.intent
    }

    pub fn perception(&self) -> &Perception {
        &self.perception
    }
```

In `crates/skein-autonomy/src/custody.rs`, before:
```rust
                _ => {}
            }
        }
```
insert:
```rust
                Payload::Intent(intent)
                    if msg.from == GROUND_STATION && intent.version > self.intent.version =>
                {
                    self.intent = intent.clone();
                }
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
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

    /// Whether `slot`'s index no longer fits the track's current slot count (spec §6.5): a track
    /// keeps its second slot only while it stays high priority, so its holder releases the slot
    /// once the track leaves the area that gave it one. Uses the same slot-count computation
    /// `bid_for_slot` uses, so the two cannot disagree; slot 0 never retires, so no
    /// make-before-break is needed.
    fn slot_retired(&self, view: &LocalView<'_>, slot: SlotId) -> bool {
        let t = self
            .perception
            .track(slot.track)
            .expect("check_duty keeps the held or handed-over track");
        let (_, slots) = Self::priority(view, t.est.pos());
        slot.index >= slots
    }
```
with:
```rust
        }
    }

    /// The priority of track `t` and how many slots it has: the highest mission area containing
    /// it, the scenario's or the operator's, and at least `custody.high_priority` when the
    /// operator set it to high priority (spec §6.5, §7.5).
    fn priority(&self, view: &LocalView<'_>, t: &Track) -> (f64, u8) {
        let c = view.custody;
        let area = self
            .intent
            .priority(&view.mission.areas, t.est.pos())
            .unwrap_or(c.outside_priority);
        let p = if self.intent.is_high(t.id) {
            area.max(c.high_priority)
        } else {
            area
        };
        (p, if p >= c.high_priority { 2 } else { 1 })
    }

    /// Whether `slot`'s index no longer fits the track's current slot count (spec §6.5): a track
    /// keeps its second slot only while it stays high priority, so its holder releases the slot
    /// once the track leaves the area that gave it one or the operator clears its high priority.
    /// Uses the same slot-count computation `bid_for_slot` uses, so the two cannot disagree; slot
    /// 0 never retires, so no make-before-break is needed.
    fn slot_retired(&self, view: &LocalView<'_>, slot: SlotId) -> bool {
        let t = self
            .perception
            .track(slot.track)
            .expect("check_duty keeps the held or handed-over track");
        let (_, slots) = self.priority(view, t);
        slot.index >= slots
    }
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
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
```
with:
```rust
    /// This drone's bid for watching track `t` in `slot`, when it exceeds `floor`: the best
    /// observation point and the score breakdown (spec §6.5).
    fn bid(
        &self,
        view: &LocalView<'_>,
        t: &Track,
        slot: SlotId,
        floor: f64,
        holder: bool,
    ) -> Option<(ObsPoint, Alternative)> {
        let (priority, _) = self.priority(view, t);
        let continuity = if holder { view.custody.continuity } else { 0.0 };
        let scale = priority * (1.0 + continuity);
        let path = Self::path(view, t);
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
            .track(slot.track)
            .expect("check_duty keeps the held or handed-over track")
            .clone();
        match Self::bid(view, &t, slot, 0.0, holder) {
            Some((p, alt)) => (t, p, alt.score(), Some(alt)),
            None => (t, point, 0.0, None),
        }
```
with:
```rust
            .track(slot.track)
            .expect("check_duty keeps the held or handed-over track")
            .clone();
        match self.bid(view, &t, slot, 0.0, holder) {
            Some((p, alt)) => (t, p, alt.score(), Some(alt)),
            None => (t, point, 0.0, None),
        }
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
    /// The slot of track `t` that is cheapest for this drone to win, and the bid it must beat;
    /// `None` when this drone already wins every slot of `t`.
    fn cheapest_slot(
        view: &LocalView<'_>,
        t: &Track,
        winners: &BTreeMap<SlotId, Claim>,
    ) -> Option<(SlotId, f64)> {
        let (_, slots) = Self::priority(view, t.est.pos());
        (0..slots)
            .map(|index| SlotId { track: t.id, index })
            .filter_map(|s| to_beat(winners, s, view.id, view.custody.hysteresis).map(|b| (s, b)))
```
with:
```rust
    /// The slot of track `t` that is cheapest for this drone to win, and the bid it must beat;
    /// `None` when this drone already wins every slot of `t`.
    fn cheapest_slot(
        &self,
        view: &LocalView<'_>,
        t: &Track,
        winners: &BTreeMap<SlotId, Claim>,
    ) -> Option<(SlotId, f64)> {
        let (_, slots) = self.priority(view, t);
        (0..slots)
            .map(|index| SlotId { track: t.id, index })
            .filter_map(|s| to_beat(winners, s, view.id, view.custody.hysteresis).map(|b| (s, b)))
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
            if Some(t.id) == except || known.iter().any(|a| track_of(a) == Some(t.id)) {
                continue;
            }
            let Some((slot, _)) = Self::cheapest_slot(view, t, winners) else {
                continue;
            };
            let floor = best.map_or(0.0, |b| b.score());
            if let Some((_, alt)) = Self::bid(view, t, slot, floor, false) {
                best = Some(alt);
            }
        }
```
with:
```rust
            if Some(t.id) == except || known.iter().any(|a| track_of(a) == Some(t.id)) {
                continue;
            }
            let Some((slot, _)) = self.cheapest_slot(view, t, winners) else {
                continue;
            };
            let floor = best.map_or(0.0, |b| b.score());
            if let Some((_, alt)) = self.bid(view, t, slot, floor, false) {
                best = Some(alt);
            }
        }
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
        let mut points: Vec<(SlotId, ObsPoint, Alternative)> = Vec::new();
        let mut best = 0.0f64;
        for (_, t) in self.reachable(view) {
            let Some((slot, threshold)) = Self::cheapest_slot(view, t, winners) else {
                continue;
            };
            if let Some((point, alt)) = Self::bid(view, t, slot, threshold.max(best), false) {
                best = best.max(alt.score());
                bids.push((slot, alt.score()));
                points.push((slot, point, alt));
```
with:
```rust
        let mut points: Vec<(SlotId, ObsPoint, Alternative)> = Vec::new();
        let mut best = 0.0f64;
        for (_, t) in self.reachable(view) {
            let Some((slot, threshold)) = self.cheapest_slot(view, t, winners) else {
                continue;
            };
            if let Some((point, alt)) = self.bid(view, t, slot, threshold.max(best), false) {
                best = best.max(alt.score());
                bids.push((slot, alt.score()));
                points.push((slot, point, alt));
```

In `crates/skein-autonomy/src/custody.rs`, replace:
```rust
            .filter(|(id, _)| **id != view.id)
            .map(|(_, p)| *p)
            .collect();
        best_cells(view, &self.coverage, &mates, goal)
    }

    /// Keep the search goal until someone has observed it since it was chosen, or a cell scores
```
with:
```rust
            .filter(|(id, _)| **id != view.id)
            .map(|(_, p)| *p)
            .collect();
        let m = view.mission;
        if self.intent.areas.is_empty() {
            best_cells(view, &m.search_cells, &self.coverage, &mates, goal)
        } else {
            let cells = self.intent.search_cells(&m.grid, &m.search_cells);
            best_cells(view, &cells, &self.coverage, &mates, goal)
        }
    }

    /// Keep the search goal until someone has observed it since it was chosen, or a cell scores
```

In `crates/skein-autonomy/src/search.rs`, replace:
```rust
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::CellGrid;
use skein_model::sensor::observable;
use skein_model::view::{Alternative, LocalView};
```
with:
```rust
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec2;
use skein_model::mission::{CellGrid, SearchCell};
use skein_model::sensor::observable;
use skein_model::view::{Alternative, LocalView};
```

In `crates/skein-autonomy/src/search.rs`, replace:
```rust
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
```
with:
```rust
    }
}

/// Up to three best of the search `cells` (normally `view.mission.search_cells`, with any
/// operator watch areas added) from `here` at `tick`, best first, as decision-record
/// alternatives. `teammates` are teammates' announced search goals. The current `goal`, if any,
/// is also scored and returned separately so the caller can compare against it.
pub fn best_cells(
    view: &LocalView<'_>,
    cells: &[SearchCell],
    coverage: &Coverage,
    teammates: &[Vec2],
    goal: Option<u32>,
```

In `crates/skein-autonomy/src/search.rs`, replace:
```rust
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
```
with:
```rust
    let p = view.search;
    let here = view.nav.pos.horiz();
    let mut near = vec![false; grid.len()];
    let mut close = Vec::new();
    for &t in teammates {
        grid.cells_within(t, p.teammate_radius_m, &mut close);
        for &c in &close {
            near[c as usize] = true;
        }
    }
    let mut best: Vec<Alternative> = Vec::with_capacity(4);
    let mut current = None;
    for sc in cells {
        let seen = coverage.seen(sc.cell);
        // A cell nobody has observed is as stale as a cell can be.
        let staleness_s = (seen > 0).then(|| view.tick.saturating_sub(seen) as f64 * view.dt);
```

In `crates/skein-autonomy/src/station.rs`, replace:
```rust
//! The ground station: builds the operator's picture of its own fleet from heartbeats, fuses the
//! drones' track reports into the operator picture (M1a) and relays operator intent to the fleet.

use crate::track::{Perception, Track};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::msg::{Dest, NodeId, OperatorInput, Payload};
use skein_model::view::{Outgoing, StationIntents, StationView};
use std::collections::BTreeMap;
```
with:
```rust
//! The ground station: builds the operator's picture of its own fleet from heartbeats, fuses the
//! drones' track reports into the operator picture (M1a) and relays operator intent to the fleet:
//! patrol areas (M0), and priority watch areas and high-priority tracks (M1c), which it keeps as
//! one `MissionIntent` and broadcasts whole whenever it changes.

use crate::track::{Perception, Track};
use serde::{Deserialize, Serialize};
use skein_model::geom::Vec3;
use skein_model::mission::MissionIntent;
use skein_model::msg::{Dest, NodeId, OperatorInput, Payload};
use skein_model::view::{Outgoing, StationIntents, StationView};
use std::collections::BTreeMap;
```

In `crates/skein-autonomy/src/station.rs`, after:
```rust
    fleet: BTreeMap<NodeId, FleetEntry>,
    patrol_seq: u64,
    picture: Perception,
```
insert:
```rust
    intent: MissionIntent,
```

In `crates/skein-autonomy/src/station.rs`, after:
```rust
        self.picture.tracks()
    }

```
insert:
```rust
    /// The operator picture's identity changes during the latest step, in order: `(old, new)`.
    pub fn picture_renames(&self) -> &[(skein_model::msg::TrackId, skein_model::msg::TrackId)] {
        self.picture.renames()
    }

    /// The operator's intent as the station last broadcast it.
    pub fn intent(&self) -> &MissionIntent {
        &self.intent
    }

```

In `crates/skein-autonomy/src/station.rs`, after:
```rust
                );
            }
        }
```
insert:
```rust
        let before = self.intent.clone();
```

In `crates/skein-autonomy/src/station.rs`, replace:
```rust
                        },
                    });
                }
            }
        }
    }
}
```
with:
```rust
                        },
                    });
                }
                OperatorInput::AddWatchArea(area) => self.intent.areas.push(area.clone()),
                OperatorInput::SetTrackPriority { track, high } => {
                    self.intent.set_high(*track, *high);
                }
            }
        }
        self.follow_picture();
        if self.intent != before {
            self.intent.version = before.version + 1;
            out.outbox.push(Outgoing {
                to: Dest::Broadcast,
                payload: Payload::Intent(self.intent.clone()),
            });
        }
    }

    /// High priority follows a track through this step's renames in the operator picture, and
    /// ends when the picture drops the track. Inputs are applied first, so an input naming a track
    /// that this step renamed follows it too.
    fn follow_picture(&mut self) {
        let mut high = std::mem::take(&mut self.intent.high);
        for &(old, new) in self.picture.renames() {
            for id in &mut high {
                if *id == old {
                    *id = new;
                }
            }
        }
        high.retain(|id| self.picture.track(*id).is_some());
        for id in high {
            self.intent.set_high(id, true);
        }
    }
}
```

In `crates/skein-cli/src/lib.rs`, replace:
```rust
    })
}

pub fn read_inputs(path: Option<&Path>) -> Result<Vec<ScheduledInput>, CliError> {
    match path {
        None => Ok(Vec::new()),
        Some(p) => serde_json::from_str(&read_text(p)?)
            .map_err(|e| CliError(format!("{}: {e}", p.display()))),
    }
}

fn scheduled_sim(
```
with:
```rust
    })
}

/// Read a recorded operator input log, refusing any input the engine cannot apply.
pub fn read_inputs(path: Option<&Path>) -> Result<Vec<ScheduledInput>, CliError> {
    let Some(p) = path else {
        return Ok(Vec::new());
    };
    let inputs: Vec<ScheduledInput> = serde_json::from_str(&read_text(p)?)
        .map_err(|e| CliError(format!("{}: {e}", p.display())))?;
    for (i, s) in inputs.iter().enumerate() {
        s.input
            .validate()
            .map_err(|e| CliError(format!("{}: input {i}: {e}", p.display())))?;
    }
    Ok(inputs)
}

fn scheduled_sim(
```

In `crates/skein-wasm/src/lib.rs`, replace:
```rust
        }
    }

    /// Queue an operator input (serde JSON) for the next tick; returns that tick.
    #[wasm_bindgen(js_name = applyInput)]
    pub fn apply_input(&mut self, input_json: &str) -> Result<u64, JsError> {
        let input: OperatorInput = serde_json::from_str(input_json).map_err(js_err)?;
        Ok(self.sim.apply(input).tick)
    }

    #[wasm_bindgen(js_name = scheduleInput)]
    pub fn schedule_input(&mut self, tick: u64, input_json: &str) -> Result<(), JsError> {
        let input: OperatorInput = serde_json::from_str(input_json).map_err(js_err)?;
        self.sim
            .schedule(ScheduledInput { tick, input })
            .map_err(js_err)
```
with:
```rust
        }
    }

    /// Queue an operator input (serde JSON) for the next tick; returns that tick. An input the
    /// engine cannot apply is refused with a message naming the field.
    #[wasm_bindgen(js_name = applyInput)]
    pub fn apply_input(&mut self, input_json: &str) -> Result<u64, JsError> {
        let input: OperatorInput = serde_json::from_str(input_json).map_err(js_err)?;
        input.validate().map_err(js_err)?;
        Ok(self.sim.apply(input).tick)
    }

    #[wasm_bindgen(js_name = scheduleInput)]
    pub fn schedule_input(&mut self, tick: u64, input_json: &str) -> Result<(), JsError> {
        let input: OperatorInput = serde_json::from_str(input_json).map_err(js_err)?;
        input.validate().map_err(js_err)?;
        self.sim
            .schedule(ScheduledInput { tick, input })
            .map_err(js_err)
```

Replace the contents of `scenarios/inputs/crossing-parity.json` with:
```json
[
  { "tick": 700, "input": { "SetPatrolArea": { "center": { "e": 1500.0, "n": 1500.0 }, "radius": 1000.0 } } },
  { "tick": 1000, "input": { "SetTrackPriority": { "track": { "origin": 2, "seq": 5 }, "high": true } } },
  { "tick": 2000, "input": { "AddWatchArea": { "name": "North arm", "priority": 2.0, "polygon": [
    { "e": 1300.0, "n": 2000.0 }, { "e": 1700.0, "n": 2000.0 }, { "e": 1700.0, "n": 2700.0 }, { "e": 1300.0, "n": 2700.0 }
  ] } } },
  { "tick": 3500, "input": { "SetTrackPriority": { "track": { "origin": 2, "seq": 5 }, "high": false } } }
]
```

Replace the contents of `scenarios/inputs/valley-watch-parity.json` with:
```json
[
  { "tick": 300, "input": { "SetPatrolArea": { "center": { "e": 3000.0, "n": 7000.0 }, "radius": 2000.0 } } },
  { "tick": 900, "input": { "SetPatrolArea": { "center": { "e": 5115.0, "n": 5115.0 }, "radius": 4500.0 } } },
  { "tick": 2000, "input": { "SetTrackPriority": { "track": { "origin": 15, "seq": 0 }, "high": true } } },
  { "tick": 2500, "input": { "AddWatchArea": { "name": "East corridor", "priority": 2.0, "polygon": [
    { "e": 7000.0, "n": 4000.0 }, { "e": 8500.0, "n": 4000.0 }, { "e": 8500.0, "n": 5000.0 }, { "e": 7000.0, "n": 5000.0 }
  ] } } }
]
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-model && cargo test -p skein-autonomy && cargo test -p skein-engine --lib && cargo test -p skein-cli`
Expected: PASS. New tests:
- `skein-model`: `cells_in_a_box_are_those_whose_centers_are_inside`, `operator_areas_add_to_the_scenarios_search_cells`, `high_priority_tracks_stay_in_identity_order`, `the_new_operator_inputs_are_the_web_contract_and_validate`;
- `skein-autonomy` (`tests/intent.rs`): `the_station_broadcasts_its_intent_whole_whenever_it_changes`, `high_priority_follows_a_renamed_track_and_ends_when_the_picture_drops_it`, `a_drone_keeps_the_newest_intent_from_the_ground_station_only`, `an_operator_watch_area_draws_a_searcher`, `a_high_priority_track_has_two_slots_until_the_operator_clears_it`;
- `skein-engine`: `operator_intent_reaches_every_drone_through_the_ground_station` (applied at tick 1, broadcast at tick 1, held by every drone at tick 2), `a_high_priority_track_draws_a_second_custodian` (Crossing, seed 1: no drone holds slot 1 of track (4, 0) at tick 600; one does within 30 s of the input), `operator_inputs_resume_identically_from_a_snapshot` (both inputs, then 600 ticks after a restore equal the direct run, and differ from a run without the inputs);
- `skein-cli`: `an_input_log_with_an_invalid_watch_area_is_refused`.

- [ ] **Step 5: Regenerate, lint, check parity, and check each parity input matters**

```bash
bash tools/metrics/summaries.sh
git diff --stat docs/metrics
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
cargo build --release -p skein-cli
python - <<'EOF'
import json, subprocess
for name, seed in [('valley-watch', 1), ('crossing', 3)]:
    full = json.load(open(f'scenarios/inputs/{name}-parity.json'))
    for drop in (None, 'SetTrackPriority', 'AddWatchArea'):
        log = [x for x in full if drop not in x['input']]
        json.dump(log, open('target/inputs-check.json', 'w'))
        out = subprocess.run(['./target/release/skein', 'run', '--scenario', f'scenarios/{name}.json',
                              '--seed', str(seed), '--inputs', 'target/inputs-check.json'],
                             capture_output=True, text=True, check=True).stdout
        print(name, 'all inputs' if drop is None else f'without {drop}', json.loads(out)['final_digest'][:12])
EOF
```

Expected:
- `git diff --stat docs/metrics` shows six files, one line each: `final_digest` changes because the station and every custody brain now carry an intent. No committed scenario has operator inputs, so every metric stays the same.
- Every other command passes, with six `parity ok` lines. The Valley Watch and Crossing cases replay the new inputs natively and in WASM, including the snapshot-resume check.
- The last command prints a different digest on each line, so each new input changes its run:
  ```text
  valley-watch all inputs 5b1782acef01
  valley-watch without SetTrackPriority 9e37659c2a1f
  valley-watch without AddWatchArea 2a56dcfb4769
  crossing all inputs 3281802874f1
  crossing without SetTrackPriority b0c5b9dd1033
  crossing without AddWatchArea 43d4e78f39b4
  ```
  These are the digests at the end of the plan. Task 5 does not change them; Tasks 6 and 7 change no state either, so the digests stay the same through Task 17.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-model/src/mission.rs crates/skein-model/src/msg.rs \
  crates/skein-autonomy/src/custody.rs crates/skein-autonomy/src/search.rs \
  crates/skein-autonomy/src/station.rs crates/skein-autonomy/tests/intent.rs \
  crates/skein-autonomy/tests/search.rs crates/skein-engine/src/sim.rs \
  crates/skein-cli/src/lib.rs crates/skein-cli/tests/cli.rs crates/skein-wasm/src/lib.rs \
  scenarios/inputs/crossing-parity.json scenarios/inputs/valley-watch-parity.json \
  docs/metrics/crossing.json docs/metrics/ridge-handoff.json docs/metrics/straight-road.json \
  docs/metrics/test-ridges.json docs/metrics/valley-watch-m0.json docs/metrics/valley-watch.json
git commit -m "feat(autonomy): priority watch areas and high priority through the ground station"
```

---


### Task 5: The timeline's event log

**Files:**
- Modify: `crates/skein-engine/src/frame.rs`
- Modify: `crates/skein-engine/src/sim.rs`

**Interfaces:**
- Consumes: M0's `Event { tick, kind }`, `EventKind::{OperatorInput, ClearanceGuard}` and `Sim::drain_events`; Task 4's `StationBrain::picture_renames`; M1b's `DecisionRecord::{reason, last_change_tick}`, `Reason::{Won, LeaseExpired}`, `Metrics::custody_transfers` and the custody-link matcher `Sim::operator_track_for` (now `pub(crate)`).
- Produces: `EventKind` gains
  - `TrackConfirmed { track }`: a track appeared in the operator picture;
  - `TrackDropped { track }`: the picture dropped it after `tracking.station_drop_s` without a measurement;
  - `TrackRenamed { old, new }`: a picture track took another identity (a merge, or a lower reported identity);
  - `Custody { drone, track, from: Option<NodeId> }`: `drone` won a slot, from `from` (a handoff) or from nobody. `track` is the operator track its own track links to, as custody links resolve it, or its own identity when none matches.

Spec §7.5's timeline marks detections, handoffs and drops and steps to the next event; spec §4.3 lists an event stream beside the frames.

The events are derived for display at the end of each tick:
- The picture's identities before the station's step are compared with those after it, together with the station's rename log for that step. A rename is not also reported as a drop and a confirmation.
- Each drone whose record changed this tick to `Won` or `LeaseExpired` gives a custody event.

The events are not simulation state. Nothing in the simulation reads them, they are neither snapshotted nor digested, and a restored simulation regenerates the same ones. A log kept in state would have to be snapshotted and covered by parity; this one needs neither. The web worker keeps the log (Task 7).

Over 3,000 ticks of Crossing, the timeline's handoffs equal the custody transfers the metrics count; the test requires it.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-engine/src/sim.rs`, replace:
```rust
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::Vec2;
    use skein_model::msg::{PatrolArea, TrackId};
    use skein_model::view::Reason;

    fn sim(seed: u64) -> Sim {
```
with:
```rust
    use super::*;
    use crate::testworld::test_ridges_bundle;
    use skein_model::geom::Vec2;
    use skein_model::msg::PatrolArea;
    use skein_model::view::Reason;

    fn sim(seed: u64) -> Sim {
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
        assert_ne!(digests(&mut plain, 600), rest_a);
    }

```
insert:
```rust
    /// Runs `ticks` ticks, checks every display event against the state it describes, and returns
    /// how many of each kind occurred (confirmed, dropped, renamed, custody) and the handoffs.
    fn tally_events(s: &mut Sim, ticks: u64) -> ([usize; 4], usize) {
        let mut previous: Vec<TrackId> = Vec::new();
        let mut kinds = [0usize; 4];
        let mut handoffs = 0;
        for _ in 0..ticks {
            s.step();
            let now: Vec<TrackId> = s.operator_picture().iter().map(|t| t.id).collect();
            for e in s.drain_events() {
                assert_eq!(e.tick, s.tick());
                match e.kind {
                    EventKind::TrackConfirmed { track } => {
                        assert!(now.contains(&track) && !previous.contains(&track));
                        kinds[0] += 1;
                    }
                    EventKind::TrackDropped { track } => {
                        assert!(previous.contains(&track) && !now.contains(&track));
                        kinds[1] += 1;
                    }
                    EventKind::TrackRenamed { old, new } => {
                        assert!(previous.contains(&old) && now.contains(&new));
                        kinds[2] += 1;
                    }
                    EventKind::Custody { drone, from, .. } => {
                        let d = s.drone(drone).unwrap();
                        assert!(d.brain.custody().unwrap().slot().is_some());
                        assert_eq!(d.record.last_change_tick, s.tick());
                        handoffs += usize::from(from.is_some());
                        kinds[3] += 1;
                    }
                    other => panic!("unexpected {other:?}"),
                }
            }
            previous = now;
        }
        (kinds, handoffs)
    }

    #[test]
    fn display_events_follow_the_operator_picture_and_custody() {
        // Patrol drones find, lose and re-find vehicles: tracks confirm, merge and drop.
        let (kinds, _) = tally_events(&mut sim(1), 3000);
        assert!(kinds[..3].iter().all(|&k| k > 0), "{kinds:?}");
        // Custody drones win slots and hand them over.
        let mut s = custody_sim(1);
        let (kinds, handoffs) = tally_events(&mut s, 3000);
        assert!(kinds[3] > 0 && handoffs > 0, "{kinds:?}");
        // A handoff on the timeline is a custody transfer in the metrics.
        assert_eq!(handoffs as u64, s.metrics().custody_transfers);
    }

    #[test]
    fn display_events_regenerate_identically_after_a_restore() {
        let mut a = sim(1);
        for _ in 0..600 {
            a.step();
        }
        a.drain_events();
        let snap = a.snapshot();
        let mut b = sim(1);
        b.load_snapshot(&snap).unwrap();
        let (mut ea, mut eb) = (Vec::new(), Vec::new());
        for _ in 0..2400 {
            a.step();
            b.step();
            ea.extend(a.drain_events());
            eb.extend(b.drain_events());
        }
        assert!(ea.len() >= 3, "{} events", ea.len());
        assert_eq!(ea, eb);
    }

```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cargo test -p skein-engine --lib`
Expected: FAIL to compile: ``no variant named `TrackConfirmed` found for enum `sim::EventKind` `` (and likewise `TrackDropped`, `TrackRenamed` and `Custody`), and ``cannot find type `TrackId` in this scope``: the test module now takes `TrackId` from the module's imports, which Step 3 adds.

- [ ] **Step 3: Derive the events each tick**

In `crates/skein-engine/src/frame.rs`, replace:
```rust
    /// one with the custodian's identity wins, else the lower identity. Identities can collide
    /// across nodes (one identity naming different vehicles at different nodes), so position is
    /// the reliable key and identity only breaks ties. Presentation only.
    fn operator_track_for(&self, own: TrackId, pos: skein_model::geom::Vec2) -> Option<TrackId> {
        self.operator_picture()
            .iter()
            .map(|t| (t.id, (t.est.pos() - pos).norm()))
```
with:
```rust
    /// one with the custodian's identity wins, else the lower identity. Identities can collide
    /// across nodes (one identity naming different vehicles at different nodes), so position is
    /// the reliable key and identity only breaks ties. Presentation only.
    pub(crate) fn operator_track_for(
        &self,
        own: TrackId,
        pos: skein_model::geom::Vec2,
    ) -> Option<TrackId> {
        self.operator_picture()
            .iter()
            .map(|t| (t.id, (t.est.pos() - pos).norm()))
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
use skein_autonomy::{CustodyBrain, DroneAutonomy, FleetEntry, PatrolBrain, StationBrain, Track};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::{CellGrid, area_priority};
use skein_model::msg::{GROUND_STATION, Message, NodeId, OperatorInput, ScheduledInput};
use skein_model::rng::{self, AgentKey, Stream};
use skein_model::sensor::Detection;
use skein_model::view::{
```
with:
```rust
use skein_autonomy::{CustodyBrain, DroneAutonomy, FleetEntry, PatrolBrain, StationBrain, Track};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::{CellGrid, area_priority};
use skein_model::msg::{GROUND_STATION, Message, NodeId, OperatorInput, ScheduledInput, TrackId};
use skein_model::rng::{self, AgentKey, Stream};
use skein_model::sensor::Detection;
use skein_model::view::{
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
    pub kind: EventKind,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub enum EventKind {
    OperatorInput(OperatorInput),
    ClearanceGuard { drone: NodeId },
}

#[derive(Clone, Debug, PartialEq)]
```
with:
```rust
    pub kind: EventKind,
}

/// What the timeline shows (spec §7.5). Events are derived for display from each tick's changes;
/// nothing in the simulation reads them, and they are not part of the state or its digest.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub enum EventKind {
    OperatorInput(OperatorInput),
    ClearanceGuard {
        drone: NodeId,
    },
    /// A track appeared in the operator picture: a vehicle detected and reported.
    TrackConfirmed {
        track: TrackId,
    },
    /// The operator picture dropped a track after `tracking.station_drop_s` without a
    /// measurement.
    TrackDropped {
        track: TrackId,
    },
    /// An operator-picture track took another identity (a merge, or a lower reported identity).
    TrackRenamed {
        old: TrackId,
        new: TrackId,
    },
    /// `drone` won custody of a slot (spec §6.5), displacing `from` (a handoff) or nobody.
    /// `track` is the operator track its own track links to (as custody links do), or its own
    /// identity when none matches.
    Custody {
        drone: NodeId,
        track: TrackId,
        from: Option<NodeId>,
    },
}

#[derive(Clone, Debug, PartialEq)]
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
    detected: Vec<bool>,
    vehicle_ground: Vec<Vec2>,
    vehicle_truth: Vec<VehicleTruth>,
```
insert:
```rust
    /// The operator picture's identities before this tick's station step.
    picture_before: Vec<TrackId>,
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
            detected: vec![false; vehicle_count],
            vehicle_ground: Vec::with_capacity(vehicle_count),
            vehicle_truth: Vec::with_capacity(vehicle_count),
```
insert:
```rust
            picture_before: Vec::new(),
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
            tracking,
        };
        self.station_intents.outbox.clear();
```
insert:
```rust
        self.picture_before.clear();
        self.picture_before
            .extend(st.station.picture().iter().map(|t| t.id));
```

In `crates/skein-engine/src/sim.rs`, after:
```rust
            inbox.clear();
        }
        st.tick = t;
```
insert:
```rust
        self.display_events(t);
    }

    /// The timeline's events for tick `t` (spec §7.5), from the operator picture's changes during
    /// the station step and the drones' custody wins. Presentation only, like frames.
    fn display_events(&mut self, t: u64) {
        let picture = self.state.station.picture();
        let renames = self.state.station.picture_renames();
        let mut out = Vec::new();
        let mut push = |kind| out.push(Event { tick: t, kind });
        for &(old, new) in renames {
            push(EventKind::TrackRenamed { old, new });
        }
        let has = |id: &TrackId| picture.binary_search_by(|t| t.id.cmp(id)).is_ok();
        for id in &self.picture_before {
            if !has(id) && !renames.iter().any(|(old, _)| old == id) {
                push(EventKind::TrackDropped { track: *id });
            }
        }
        for tr in picture {
            let was = self.picture_before.binary_search(&tr.id).is_ok();
            if !was && !renames.iter().any(|(_, new)| *new == tr.id) {
                push(EventKind::TrackConfirmed { track: tr.id });
            }
        }
        for d in &self.state.drones {
            if d.record.last_change_tick != t {
                continue;
            }
            let (slot, from) = match d.record.reason {
                Reason::Won { slot, from } => (slot, from),
                Reason::LeaseExpired { slot } => (slot, None),
                _ => continue,
            };
            let track = d
                .brain
                .perception()
                .track(slot.track)
                .and_then(|own| self.operator_track_for(own.id, own.est.pos()))
                .unwrap_or(slot.track);
            push(EventKind::Custody {
                drone: d.id,
                track,
                from,
            });
        }
        self.events.extend(out);
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-engine --lib`
Expected: PASS, including `display_events_follow_the_operator_picture_and_custody` (every event matches the state it describes; test ridges confirm, drop and rename tracks within 3,000 ticks; Crossing's handoff events equal its `custody_transfers`) and `display_events_regenerate_identically_after_a_restore`.

- [ ] **Step 5: Lint and check that nothing in the state changed**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
bash tools/metrics/summaries.sh --check
bash tools/parity/parity.sh
```

Expected: all pass. The committed metrics and the parity digests do not change: events are not state.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-engine/src/frame.rs crates/skein-engine/src/sim.rs
git commit -m "feat(engine): derive the timeline's events from the operator picture and custody wins"
```

---


### Task 6: Frame layers and queries for the operator view

**Files:**
- Modify: `crates/skein-engine/src/evaluator.rs`
- Modify: `crates/skein-engine/src/frame.rs`
- Modify: `crates/skein-engine/src/lib.rs`
- Create: `crates/skein-engine/src/query.rs`
- Modify: `crates/skein-engine/src/sim.rs`
- Modify: `crates/skein-wasm/src/lib.rs`
- Modify: `web/src/transport/frame.ts`
- Modify: `web/e2e/smoke.spec.ts`
- Modify: `web/src/scene/linkSegments.test.ts`
- Modify: `web/src/transport/frame.test.ts`

**Interfaces:**
- Consumes: M0's frame writers (`write_vehicles`, `write_fleet_picture`, `write_operator_picture`) and strides; the evaluator's per-vehicle records (`Evaluator::vehicles`, `VehicleRecord`); Task 4's `StationBrain::intent`; the custody brain's `perception()`, `coverage()` and `intent()`; `sensor::observable`, `CellGrid::cells_within`; `Metrics::sent_by_node`.
- Produces:
  - `VEHICLE_STRIDE = 6`: `e, n, u, heading, holder_origin, holder_seq`, where the holder is the operator track the evaluator counts as holding the vehicle under `CUSTODY_RULE` (−1, −1 when none). Truth, for the Truth lens only. `VehicleRecord::holder(&self) -> Option<TrackId>`.
  - `TRACK_STRIDE = 12`: the operator track row gains `high` (1 when the operator set the track to high priority).
  - The fleet picture's `e, n, u` are each drone's last heartbeat dead-reckoned to the current tick with the heartbeat's velocity (`age_s` unchanged).
  - `skein_engine::query` (new module):
    - `DroneView { id, tick, pos, vel, tracks: Vec<ViewTrack>, claims: Vec<Claim>, intent_version: u32 }` and `ViewTrack { id, e, n, ve, vn, cee, cen, cnn, age_s, confirmed }`;
    - `Sim::drone_view(&self, id) -> Option<DroneView>`;
    - `Sim::write_coverage_ages(&self, id, out: &mut Vec<u16>) -> bool`: seconds since each grid cell was last observed as that drone knows it, `NEVER_OBSERVED = u16::MAX` for never;
    - `footprint(sensor, terrain, grid, pos) -> Vec<u32>`: the cells whose centers the sensor could observe now (range, depression and terrain line of sight).
  - `DroneInfo` gains `agl: f64` and `footprint: Vec<u32>`. `Sim::mission(&self) -> &MissionPublic` and `Sim::drone_messages_sent(&self) -> u64` (the ground station's messages left out).
  - WASM: `droneViewJson(id)`, `droneCoverage(id) -> Uint16Array`, `droneMessagesSent() -> number`; `frameStrides()` reports the new strides.
  - `web/src/transport/frame.ts`: the new strides and the offset tables `TRACK` (with `high`), `VEHICLE` and `FLEET`.

This task gives the view the data spec §4.3 lists for it:
- **Truth layer.** The Truth lens (Task 13) draws each true vehicle, and whether and by which track the evaluator counts it as held. The holder comes from the evaluator, so the Truth lens shows the same custody the metrics count.
- **Operator picture.** The high-priority flag draws the `HIGH` label and double frame (Tasks 11, 15).
- **Fleet picture.** Heartbeats arrive once a second, so drawn as received the fleet would jump every second. Dead-reckoning with the heartbeat's own velocity is what the station can compute; the test checks every entry stays within 5 m of the drone after 35 ticks of test ridges.
- **Selected drone.** The drone query adds the height above ground and the sensor footprint for the panel and the footprint overlay (Task 12). `drone_view` and the coverage ages are the View-as lens's only source (Task 13). They read the drone's own perception, claims and coverage grid, never the station or truth. `pos` and `vel` are the navigation solution the engine gives the drone, which M1 fills from truth (spec §6.9).

The strides are mirrored in `frame.ts` in the same task, so the worker's stride check never sees them disagree. The web app uses the new fields from Task 10 on.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-engine/src/frame.rs`, replace:
```rust
        assert_eq!(t[8], first.est.p[0][1] as f32);
        assert!(t[7] > 0.0 && t[9] > 0.0);
        assert_eq!(t[10], ((s.tick() - first.meas_tick) as f64 * DT) as f32);
        // Identities ascend, so the web app can match tracks between frames in one pass.
        let ids: Vec<(f32, f32)> = t.chunks(TRACK_STRIDE).map(|c| (c[0], c[1])).collect();
        assert!(ids.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn custody_links_join_custodians_to_operator_tracks() {
        use crate::testworld::crossing_bundle;
```
with:
```rust
        assert_eq!(t[8], first.est.p[0][1] as f32);
        assert!(t[7] > 0.0 && t[9] > 0.0);
        assert_eq!(t[10], ((s.tick() - first.meas_tick) as f64 * DT) as f32);
        assert_eq!(t[11], 0.0); // nobody set it to high priority
        // Identities ascend, so the web app can match tracks between frames in one pass.
        let ids: Vec<(f32, f32)> = t.chunks(TRACK_STRIDE).map(|c| (c[0], c[1])).collect();
        assert!(ids.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn the_fleet_picture_dead_reckons_each_drones_last_heartbeat() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 1);
        for _ in 0..35 {
            s.step();
        }
        let mut f = Vec::new();
        s.write_fleet_picture(&mut f);
        for (row, (id, entry)) in f.chunks(FLEET_STRIDE).zip(s.station_fleet()) {
            let age = row[4] as f64;
            assert_eq!(row[0], *id as f32);
            assert!(
                (0.0..=1.1).contains(&age),
                "heartbeats are at most a second old"
            );
            let at = entry.pos.e + entry.vel.e * age;
            assert!((row[1] as f64 - at).abs() < 0.01);
            // Within a few metres of where the drone really is.
            let truth = s.drone(*id).unwrap().kin.pos.horiz();
            let gap = (skein_model::geom::Vec2::new(row[1] as f64, row[2] as f64) - truth).norm();
            assert!(gap < 5.0, "drone {id} dead-reckoned {gap:.1} m off");
        }
    }

    #[test]
    fn vehicles_carry_the_evaluators_custody_holder() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 1);
        let mut v = Vec::new();
        let mut held = 0;
        for _ in 0..600 {
            s.step();
            s.write_vehicles(&mut v);
            for row in v.chunks(VEHICLE_STRIDE) {
                if row[4] >= 0.0 {
                    let id = TrackId {
                        origin: row[4] as u32,
                        seq: row[5] as u32,
                    };
                    assert!(s.operator_picture().iter().any(|t| t.id == id));
                    held += 1;
                } else {
                    assert_eq!(row[5], -1.0);
                }
            }
        }
        assert!(held > 0);
    }

    #[test]
    fn custody_links_join_custodians_to_operator_tracks() {
        use crate::testworld::crossing_bundle;
```

In `crates/skein-engine/src/lib.rs`, after:
```rust
pub mod frame;
pub mod handoff;
pub mod kinematics;
```
insert:
```rust
pub mod query;
```

Create `crates/skein-engine/src/query.rs`:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::crossing_bundle;
    use std::sync::Arc;

    #[test]
    fn a_drones_view_is_its_own_knowledge() {
        let mut s = Sim::new(Arc::new(crossing_bundle()), 1);
        for _ in 0..600 {
            s.step();
        }
        let custodian = s
            .drones()
            .iter()
            .find(|d| d.record.slot.is_some())
            .unwrap()
            .id;
        let v = s.drone_view(custodian).unwrap();
        let brain = s.drone(custodian).unwrap().brain.custody().unwrap();
        let own: Vec<TrackId> = brain.perception().tracks().iter().map(|t| t.id).collect();
        assert_eq!(v.tracks.iter().map(|t| t.id).collect::<Vec<_>>(), own);
        assert!(v.tracks.iter().all(|t| t.cee > 0.0 && t.age_s >= 0.0));
        assert_eq!(v.claims, s.drone(custodian).unwrap().record.claims);
        assert!(!v.claims.is_empty());
        let mut ages = Vec::new();
        assert!(s.write_coverage_ages(custodian, &mut ages));
        assert_eq!(ages.len(), s.mission().grid.len());
        // It has observed the ground under it within the last few seconds, but not everything.
        let under = s.mission().grid.cell_at(v.pos.horiz()).unwrap() as usize;
        assert!(ages[under] <= 5, "{}", ages[under]);
        assert!(ages.contains(&NEVER_OBSERVED));
    }

    #[test]
    fn the_footprint_is_the_ground_the_sensor_could_observe() {
        let s = Sim::new(Arc::new(crossing_bundle()), 1);
        let d = &s.drones()[0];
        let b = s.bundle();
        let cells = footprint(&b.scenario.sensor, &b.terrain, &s.mission().grid, d.kin.pos);
        // Flat ground, 250 m up: every cell within the depression limit (about 1,418 m) and none
        // beyond the maximum range.
        assert!(!cells.is_empty());
        for &c in &cells {
            let dist = (s.mission().grid.center(c) - d.kin.pos.horiz()).norm();
            assert!(dist <= 1418.0, "{dist}");
        }
        assert!(cells.windows(2).all(|w| w[0] < w[1]));
        let info = s.drone_info(d.id).unwrap();
        assert_eq!(info.footprint, cells);
        assert!((info.agl - 250.0).abs() < 1e-9, "{}", info.agl);
    }
}
```

In `crates/skein-wasm/src/lib.rs`, replace:
```rust
        let v: serde_json::Value = serde_json::from_str(&WasmSim::frame_strides()).unwrap();
        assert_eq!(
            v,
            serde_json::json!({ "drone": 6, "vehicle": 4, "fleet": 5, "track": 11, "link": 4 })
        );
    }
}
```
with:
```rust
        let v: serde_json::Value = serde_json::from_str(&WasmSim::frame_strides()).unwrap();
        assert_eq!(
            v,
            serde_json::json!({ "drone": 6, "vehicle": 6, "fleet": 5, "track": 12, "link": 4 })
        );
    }
}
```

In `web/e2e/smoke.spec.ts`, replace:
```ts
  const first = await sample();
  expect(first.name).toContain('Valley Watch');
  expect({ drones: first.drones, vehicles: first.vehicles }).toEqual({ drones: 50, vehicles: 12 });
  // 50 × DRONE_STRIDE (6) and 12 × VEHICLE_STRIDE (4) floats per frame.
  expect({ droneFloats: first.droneFloats, vehicleFloats: first.vehicleFloats }).toEqual({
    droneFloats: 300,
    vehicleFloats: 48,
  });
  expect(first.playing).toBe(true);
  await page.waitForTimeout(1_200);
  const later = await sample();
  expect(later.tick).toBeGreaterThan(first.tick);
  expect(later.droneFloats).toBe(300);
  expect(later.vehicleFloats).toBe(48);
  expect(later.positions).not.toEqual(first.positions);
  expect(errors).toEqual([]);
});
```
with:
```ts
  const first = await sample();
  expect(first.name).toContain('Valley Watch');
  expect({ drones: first.drones, vehicles: first.vehicles }).toEqual({ drones: 50, vehicles: 12 });
  // 50 × DRONE_STRIDE (6) and 12 × VEHICLE_STRIDE (6) floats per frame.
  expect({ droneFloats: first.droneFloats, vehicleFloats: first.vehicleFloats }).toEqual({
    droneFloats: 300,
    vehicleFloats: 72,
  });
  expect(first.playing).toBe(true);
  await page.waitForTimeout(1_200);
  const later = await sample();
  expect(later.tick).toBeGreaterThan(first.tick);
  expect(later.droneFloats).toBe(300);
  expect(later.vehicleFloats).toBe(72);
  expect(later.positions).not.toEqual(first.positions);
  expect(errors).toEqual([]);
});
```

In `web/e2e/smoke.spec.ts`, replace:
```ts
    const s = window.__skeinStore.getState();
    return { floats: s.curr!.tracks.length, strides: s.session!.frameStrides };
  });
  // TRACK_STRIDE (11): origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s.
  expect(seen.floats).toBeGreaterThan(0);
  expect(seen.floats % 11).toBe(0);
  expect(seen.strides).toEqual({ drone: 6, vehicle: 4, fleet: 5, track: 11, link: 4 });
  await expect(page.getByTestId('tracks')).not.toHaveText('0 tracks');
  expect(errors).toEqual([]);
});
```
with:
```ts
    const s = window.__skeinStore.getState();
    return { floats: s.curr!.tracks.length, strides: s.session!.frameStrides };
  });
  // TRACK_STRIDE (12): origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s, high.
  expect(seen.floats).toBeGreaterThan(0);
  expect(seen.floats % 12).toBe(0);
  expect(seen.strides).toEqual({ drone: 6, vehicle: 6, fleet: 5, track: 12, link: 4 });
  await expect(page.getByTestId('tracks')).not.toHaveText('0 tracks');
  expect(errors).toEqual([]);
});
```

In `web/src/scene/linkSegments.test.ts`, replace:
```ts
/** An operator track with identity (origin, seq) at (e, n) on ground height u. */
function track(origin: number, seq: number, e: number, n: number, u: number): number[] {
  return [origin, seq, e, n, u, 0, 0, 25, 0, 25, 0];
}

describe('findTrack', () => {
```
with:
```ts
/** An operator track with identity (origin, seq) at (e, n) on ground height u. */
function track(origin: number, seq: number, e: number, n: number, u: number): number[] {
  return [origin, seq, e, n, u, 0, 0, 25, 0, 25, 0, 0];
}

describe('findTrack', () => {
```

In `web/src/transport/frame.test.ts`, replace:
```ts
/** One operator track: identity (origin, seq), east position and age; other fields fixed. */
function track(origin: number, seq: number, e: number, age: number): number[] {
  return [origin, seq, e, 100, 500, 10, 0, 25, 0, 25, age];
}

describe('interpolateTracksInto', () => {
```
with:
```ts
/** One operator track: identity (origin, seq), east position and age; other fields fixed. */
function track(origin: number, seq: number, e: number, age: number): number[] {
  return [origin, seq, e, 100, 500, 10, 0, 25, 0, 25, age, 0];
}

describe('interpolateTracksInto', () => {
```

In `web/src/transport/frame.test.ts`, replace:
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
});
```
with:
```ts
describe('strideMismatches', () => {
  test('is empty when the engine agrees and names each disagreement', () => {
    expect(strideMismatches({ drone: 6, vehicle: 6, fleet: 5, track: 12, link: 4 })).toEqual([]);
    expect(strideMismatches({ drone: 6, vehicle: 6, fleet: 5, track: 11, extra: 2 })).toEqual([
      'extra: engine 2, web none',
      'link: engine none, web 4',
      'track: engine 11, web 12',
    ]);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run each command on its own.

Run: `cargo test -p skein-engine --lib`
Expected: FAIL to compile: ``cannot find function `footprint` in this scope``, ``cannot find value `NEVER_OBSERVED` in this scope`` and ``use of undeclared type `Sim` ``: `query.rs` holds only its tests so far.

Run: `cargo test -p skein-wasm`
Expected: FAIL. `tests::frame_strides_are_json_the_web_app_can_check` panics with ``assertion `left == right` failed``: `left` has `"track": Number(11), "vehicle": Number(4)`, `right` has `"track": Number(12), "vehicle": Number(6)`.

Run: `cd web && npx vitest run src/transport/frame.test.ts src/scene/linkSegments.test.ts && cd ..`
Expected: FAIL, `4 failed | 6 passed`. `strideMismatches` returns `[ 'track: engine 12, web 11', …(1) ]` where `[]` was expected, and the interpolation and link tests read 11-float track rows as 12-float ones.

- [ ] **Step 3: Write the new layers and queries**

In `crates/skein-engine/src/evaluator.rs`, after:
```rust
    pub counts: [u64; 7],
}

```
insert:
```rust
impl VehicleRecord {
    /// The operator track holding the vehicle on the latest tick, under the evaluator's rule.
    pub fn holder(&self) -> Option<TrackId> {
        self.holder
    }
}

```

In `crates/skein-engine/src/frame.rs`, replace:
```rust
/// `e, n, u, heading, speed, activity` (0 idle, 1 patrol, 2 search, 3 custody, 4 handover)
pub const DRONE_STRIDE: usize = 6;
/// `e, n, u, heading`
pub const VEHICLE_STRIDE: usize = 4;
/// `id, e, n, u, age_s` — the ground station's last heartbeat from each drone.
pub const FLEET_STRIDE: usize = 5;
/// `origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s` — the operator picture: the ground
/// station's tracks in identity order, with the position covariance (m²) and the age since the
/// last contributing measurement (s). `u` is the terrain height under the track.
pub const TRACK_STRIDE: usize = 11;
/// `drone, origin, seq, kind` — custody links (spec §7.2): each drone holding a slot, and the
/// operator track it holds, in drone order. `kind` is 0 for custody and 1 while handing over
/// (make-before-break), so both links show during a handoff.
```
with:
```rust
/// `e, n, u, heading, speed, activity` (0 idle, 1 patrol, 2 search, 3 custody, 4 handover)
pub const DRONE_STRIDE: usize = 6;
/// `e, n, u, heading, holder_origin, holder_seq` — true vehicle poses, and the operator track the
/// evaluator counts as holding each one under `CUSTODY_RULE` (−1, −1 when none). Truth: the
/// Truth lens only.
pub const VEHICLE_STRIDE: usize = 6;
/// `id, e, n, u, age_s` — the ground station's picture of its fleet: each drone's last heartbeat,
/// dead-reckoned to the current tick with the heartbeat's velocity, and the heartbeat's age.
pub const FLEET_STRIDE: usize = 5;
/// `origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s, high` — the operator picture: the ground
/// station's tracks in identity order, with the position covariance (m²), the age since the last
/// contributing measurement (s), and 1 when the operator set the track to high priority. `u` is
/// the terrain height under the track.
pub const TRACK_STRIDE: usize = 12;
/// `drone, origin, seq, kind` — custody links (spec §7.2): each drone holding a slot, and the
/// operator track it holds, in drone order. `kind` is 0 for custody and 1 while handing over
/// (make-before-break), so both links show during a handoff.
```

In `crates/skein-engine/src/frame.rs`, replace:
```rust
    pub fn write_vehicles(&self, out: &mut Vec<f32>) {
        out.clear();
        let b = self.bundle();
        for v in self.vehicles() {
            let (p, heading) = vehicles::pose(v, &b.roads, &b.terrain);
            out.extend_from_slice(&[p.e as f32, p.n as f32, p.u as f32, heading as f32]);
        }
    }
```
with:
```rust
    pub fn write_vehicles(&self, out: &mut Vec<f32>) {
        out.clear();
        let b = self.bundle();
        let records = self.state.evaluator.vehicles();
        for (v, rec) in self.vehicles().iter().zip(records) {
            let (p, heading) = vehicles::pose(v, &b.roads, &b.terrain);
            let (origin, seq) = rec
                .holder()
                .map_or((-1.0, -1.0), |id| (id.origin as f32, id.seq as f32));
            out.extend_from_slice(&[
                p.e as f32,
                p.n as f32,
                p.u as f32,
                heading as f32,
                origin,
                seq,
            ]);
        }
    }
```

In `crates/skein-engine/src/frame.rs`, after:
```rust
        out.clear();
        let now = self.tick();
        let terrain = &self.bundle().terrain;
```
insert:
```rust
        let intent = self.state.station.intent();
```

In `crates/skein-engine/src/frame.rs`, after:
```rust
                t.est.p[0][1] as f32,
                t.est.p[1][1] as f32,
                age_s as f32,
```
insert:
```rust
                f32::from(u8::from(intent.is_high(t.id))),
```

In `crates/skein-engine/src/frame.rs`, replace:
```rust
        let now = self.tick();
        for (id, entry) in self.station_fleet() {
            let age_s = now.saturating_sub(entry.reported_tick) as f64 * DT;
            out.extend_from_slice(&[
                *id as f32,
                entry.pos.e as f32,
                entry.pos.n as f32,
                entry.pos.u as f32,
                age_s as f32,
            ]);
        }
```
with:
```rust
        let now = self.tick();
        for (id, entry) in self.station_fleet() {
            let age_s = now.saturating_sub(entry.reported_tick) as f64 * DT;
            let (p, v) = (entry.pos, entry.vel);
            out.extend_from_slice(&[
                *id as f32,
                (p.e + v.e * age_s) as f32,
                (p.n + v.n * age_s) as f32,
                (p.u + v.u * age_s) as f32,
                age_s as f32,
            ]);
        }
```

Replace the contents of `crates/skein-engine/src/query.rs` with:
```rust
//! Queries the operator view makes on demand (spec §4.3: the selected drone is "fetched on demand
//! through query"): what one drone knows, for the "View as" lens (§7.3), and the ground its sensor
//! could observe now. Presentation only: nothing here feeds back into the state.

use crate::DT;
use crate::sim::Sim;
use serde::Serialize;
use skein_model::geom::Vec3;
use skein_model::mission::CellGrid;
use skein_model::msg::{Claim, NodeId, TrackId};
use skein_model::params::SensorParams;
use skein_model::sensor::observable;
use skein_model::terrain::Terrain;

/// The coverage age of a cell never observed.
pub const NEVER_OBSERVED: u16 = u16::MAX;

/// One track as a drone knows it, in the operator-track layout.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ViewTrack {
    pub id: TrackId,
    pub e: f64,
    pub n: f64,
    pub ve: f64,
    pub vn: f64,
    /// Position covariance, m².
    pub cee: f64,
    pub cen: f64,
    pub cnn: f64,
    /// Seconds since the latest contributing measurement.
    pub age_s: f64,
    pub confirmed: bool,
}

/// What one drone knows (spec §7.3, "View as Dnn"): its navigation solution, its tracks and the
/// claims it knows. Its coverage grid comes separately (`Sim::write_coverage_ages`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DroneView {
    pub id: NodeId,
    pub tick: u64,
    pub pos: Vec3,
    pub vel: Vec3,
    pub tracks: Vec<ViewTrack>,
    /// The winning claims it knows, in slot order; none for a drone without custody.
    pub claims: Vec<Claim>,
    /// The version of the operator's intent it last received.
    pub intent_version: u32,
}

/// The grid cells a sensor at `pos` could observe a vehicle at now, in cell order: range,
/// depression angle and terrain line of sight (`skein_model::sensor::observable`).
pub fn footprint(sensor: &SensorParams, terrain: &Terrain, grid: &CellGrid, pos: Vec3) -> Vec<u32> {
    let mut cells = Vec::new();
    grid.cells_within(pos.horiz(), sensor.max_range_m, &mut cells);
    cells.retain(|&c| observable(sensor, terrain, pos, grid.center(c)).is_some());
    cells
}

impl Sim {
    pub fn drone_view(&self, id: NodeId) -> Option<DroneView> {
        let d = self.drone(id)?;
        let now = self.tick();
        let tracks = d
            .brain
            .perception()
            .tracks()
            .iter()
            .map(|t| {
                let [[cee, cen], [_, cnn]] = t.est.pos_cov();
                ViewTrack {
                    id: t.id,
                    e: t.est.x[0],
                    n: t.est.x[1],
                    ve: t.est.x[2],
                    vn: t.est.x[3],
                    cee,
                    cen,
                    cnn,
                    age_s: now.saturating_sub(t.meas_tick) as f64 * DT,
                    confirmed: t.is_confirmed(),
                }
            })
            .collect();
        let custody = d.brain.custody();
        Some(DroneView {
            id,
            tick: now,
            pos: d.kin.pos,
            vel: d.kin.vel,
            tracks,
            claims: d.record.claims.clone(),
            intent_version: custody.map_or(0, |b| b.intent().version),
        })
    }

    /// Seconds since each grid cell was last observed, as drone `id` knows it: `NEVER_OBSERVED`
    /// for never, and at most one less otherwise. `false` when the drone keeps no coverage grid.
    pub fn write_coverage_ages(&self, id: NodeId, out: &mut Vec<u16>) -> bool {
        out.clear();
        let Some(b) = self.drone(id).and_then(|d| d.brain.custody()) else {
            return false;
        };
        let now = self.tick();
        let cap = f64::from(NEVER_OBSERVED - 1);
        out.extend((0..self.mission().grid.len() as u32).map(
            |cell| match b.coverage().seen(cell) {
                0 => NEVER_OBSERVED,
                seen => (now.saturating_sub(seen) as f64 * DT).min(cap) as u16,
            },
        ));
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testworld::crossing_bundle;
    use std::sync::Arc;

    #[test]
    fn a_drones_view_is_its_own_knowledge() {
        let mut s = Sim::new(Arc::new(crossing_bundle()), 1);
        for _ in 0..600 {
            s.step();
        }
        let custodian = s
            .drones()
            .iter()
            .find(|d| d.record.slot.is_some())
            .unwrap()
            .id;
        let v = s.drone_view(custodian).unwrap();
        let brain = s.drone(custodian).unwrap().brain.custody().unwrap();
        let own: Vec<TrackId> = brain.perception().tracks().iter().map(|t| t.id).collect();
        assert_eq!(v.tracks.iter().map(|t| t.id).collect::<Vec<_>>(), own);
        assert!(v.tracks.iter().all(|t| t.cee > 0.0 && t.age_s >= 0.0));
        assert_eq!(v.claims, s.drone(custodian).unwrap().record.claims);
        assert!(!v.claims.is_empty());
        let mut ages = Vec::new();
        assert!(s.write_coverage_ages(custodian, &mut ages));
        assert_eq!(ages.len(), s.mission().grid.len());
        // It has observed the ground under it within the last few seconds, but not everything.
        let under = s.mission().grid.cell_at(v.pos.horiz()).unwrap() as usize;
        assert!(ages[under] <= 5, "{}", ages[under]);
        assert!(ages.contains(&NEVER_OBSERVED));
    }

    #[test]
    fn the_footprint_is_the_ground_the_sensor_could_observe() {
        let s = Sim::new(Arc::new(crossing_bundle()), 1);
        let d = &s.drones()[0];
        let b = s.bundle();
        let cells = footprint(&b.scenario.sensor, &b.terrain, &s.mission().grid, d.kin.pos);
        // Flat ground, 250 m up: every cell within the depression limit (about 1,418 m) and none
        // beyond the maximum range.
        assert!(!cells.is_empty());
        for &c in &cells {
            let dist = (s.mission().grid.center(c) - d.kin.pos.horiz()).norm();
            assert!(dist <= 1418.0, "{dist}");
        }
        assert!(cells.windows(2).all(|w| w[0] < w[1]));
        let info = s.drone_info(d.id).unwrap();
        assert_eq!(info.footprint, cells);
        assert!((info.agl - 250.0).abs() < 1e-9, "{}", info.agl);
    }
}
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
    pub id: NodeId,
    pub pos: Vec3,
    pub vel: Vec3,
    pub record: DecisionRecord,
    pub command: Option<MotionCommand>,
}

impl Sim {
```
with:
```rust
    pub id: NodeId,
    pub pos: Vec3,
    pub vel: Vec3,
    /// Height above the terrain under the drone, m.
    pub agl: f64,
    pub record: DecisionRecord,
    pub command: Option<MotionCommand>,
    /// The grid cells its sensor could observe a vehicle at now (`query::footprint`).
    pub footprint: Vec<u32>,
}

impl Sim {
```

In `crates/skein-engine/src/sim.rs`, replace:
```rust
    }

    pub fn drone_info(&self, id: NodeId) -> Option<DroneInfo> {
        self.drone(id).map(|d| DroneInfo {
            id: d.id,
            pos: d.kin.pos,
            vel: d.kin.vel,
            record: d.record.clone(),
            command: d.command,
        })
    }
}

#[cfg(test)]
```
with:
```rust
    }

    pub fn drone_info(&self, id: NodeId) -> Option<DroneInfo> {
        let b = &self.bundle;
        self.drone(id).map(|d| DroneInfo {
            id: d.id,
            pos: d.kin.pos,
            vel: d.kin.vel,
            agl: d.kin.pos.u - b.terrain.height_at(d.kin.pos.horiz()),
            record: d.record.clone(),
            command: d.command,
            footprint: crate::query::footprint(
                &b.scenario.sensor,
                &b.terrain,
                &self.mission.grid,
                d.kin.pos,
            ),
        })
    }

    /// The scenario's public mission data: ground station, mission areas and search grid.
    pub fn mission(&self) -> &MissionPublic {
        &self.mission
    }

    /// Messages sent by drones since the start (the ground station's are left out).
    pub fn drone_messages_sent(&self) -> u64 {
        self.state.metrics.sent_by_node.iter().skip(1).sum()
    }
}

#[cfg(test)]
```

In `crates/skein-wasm/src/lib.rs`, after:
```rust
            .drone_info(id)
            .and_then(|info| serde_json::to_string(&info).ok())
    }
```
insert:
```rust

    /// What drone `id` knows, for the "View as" lens (JSON; `skein_engine::query::DroneView`).
    #[wasm_bindgen(js_name = droneViewJson)]
    pub fn drone_view_json(&self, id: u32) -> Option<String> {
        self.sim
            .drone_view(id)
            .and_then(|view| serde_json::to_string(&view).ok())
    }

    /// Seconds since drone `id` last knew each grid cell observed (65535: never); empty for a
    /// drone without a coverage grid.
    #[wasm_bindgen(js_name = droneCoverage)]
    pub fn drone_coverage(&self, id: u32) -> js_sys::Uint16Array {
        let mut ages = Vec::new();
        self.sim.write_coverage_ages(id, &mut ages);
        js_sys::Uint16Array::from(ages.as_slice())
    }

    /// Messages sent by drones since the start, for the HUD's message rate.
    #[wasm_bindgen(js_name = droneMessagesSent)]
    pub fn drone_messages_sent(&self) -> f64 {
        self.sim.drone_messages_sent() as f64
    }
```

In `web/src/transport/frame.ts`, replace:
```ts
/** Floats per entity. Must match `skein_engine::frame`; the worker checks at start. */
export const DRONE_STRIDE = 6; // e, n, u, heading, speed, activity
export const VEHICLE_STRIDE = 4; // e, n, u, heading
export const FLEET_STRIDE = 5; // id, e, n, u, age_s
export const TRACK_STRIDE = 11; // origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s
export const LINK_STRIDE = 4; // drone, origin, seq, kind (0 custody, 1 handover)
export const HEADING_OFFSET = 3;

/** Field offsets within one operator track. */
export const TRACK = { origin: 0, seq: 1, e: 2, n: 3, u: 4, ve: 5, vn: 6, cee: 7, cen: 8, cnn: 9, age: 10 } as const;

/** Field offsets within one custody link. */
export const LINK = { drone: 0, origin: 1, seq: 2, kind: 3 } as const;
```
with:
```ts
/** Floats per entity. Must match `skein_engine::frame`; the worker checks at start. */
export const DRONE_STRIDE = 6; // e, n, u, heading, speed, activity
export const VEHICLE_STRIDE = 6; // e, n, u, heading, holder_origin, holder_seq (truth)
export const FLEET_STRIDE = 5; // id, e, n, u, age_s (dead-reckoned heartbeat)
export const TRACK_STRIDE = 12; // origin, seq, e, n, u, ve, vn, cee, cen, cnn, age_s, high
export const LINK_STRIDE = 4; // drone, origin, seq, kind (0 custody, 1 handover)
export const HEADING_OFFSET = 3;

/** Field offsets within one operator track. */
export const TRACK = {
  origin: 0,
  seq: 1,
  e: 2,
  n: 3,
  u: 4,
  ve: 5,
  vn: 6,
  cee: 7,
  cen: 8,
  cnn: 9,
  age: 10,
  high: 11,
} as const;

/** Field offsets within one true vehicle; `holderOrigin` is −1 when no track holds it. */
export const VEHICLE = { e: 0, n: 1, u: 2, heading: 3, holderOrigin: 4, holderSeq: 5 } as const;

/** Field offsets within one fleet-picture entry. */
export const FLEET = { id: 0, e: 1, n: 2, u: 3, age: 4 } as const;

/** Field offsets within one custody link. */
export const LINK = { drone: 0, origin: 1, seq: 2, kind: 3 } as const;
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-engine --lib && cargo test -p skein-wasm && cd web && npx vitest run && cd ..`
Expected: PASS, including:
- `the_fleet_picture_dead_reckons_each_drones_last_heartbeat`, `vehicles_carry_the_evaluators_custody_holder` and the operator-picture test's new `high` column;
- `a_drones_view_is_its_own_knowledge` (the view's tracks are exactly the drone's own, its claims are its record's, its coverage ages cover the grid and include never-observed cells) and `the_footprint_is_the_ground_the_sensor_could_observe`;
- `frame_strides_are_json_the_web_app_can_check`;
- the updated `strideMismatches`, `interpolateTracksInto` and link tests.

- [ ] **Step 5: Lint, check that nothing in the state changed, run the web checks**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/metrics/summaries.sh --check
bash tools/parity/parity.sh
cd web && npm run wasm && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke && cd ..
```

Expected: all pass. The committed metrics and the parity digests do not change: frames and queries are presentation. The smoke suite's stride expectations now read 72 vehicle floats (12 × 6) and track rows of 12.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-engine/src/evaluator.rs crates/skein-engine/src/frame.rs \
  crates/skein-engine/src/lib.rs crates/skein-engine/src/query.rs crates/skein-engine/src/sim.rs \
  crates/skein-wasm/src/lib.rs web/src/transport/frame.ts web/e2e/smoke.spec.ts \
  web/src/scene/linkSegments.test.ts web/src/transport/frame.test.ts
git commit -m "feat(engine): frame layers and drone queries for the operator view"
```

---


### Task 7: The web contract: generated fixtures, strict decoders, the worker's event log, queries and inputs

**Files:**
- Create: `crates/skein-cli/src/fixtures.rs`
- Modify: `crates/skein-cli/src/lib.rs`
- Modify: `crates/skein-cli/src/main.rs`
- Modify: `crates/skein-cli/tests/cli.rs`
- Modify: `crates/skein-wasm/src/lib.rs`
- Modify: `web/src/App.tsx`
- Modify: `web/src/state/store.ts`
- Create: `web/src/transport/decode.ts`
- Create: `web/src/transport/fixtures/drone-info.json` (generated)
- Create: `web/src/transport/fixtures/drone-view.json` (generated)
- Create: `web/src/transport/fixtures/events.json` (generated)
- Create: `web/src/transport/fixtures/inputs.json` (generated)
- Create: `web/src/transport/fixtures/reasons.json` (generated)
- Modify: `web/src/transport/frame.ts`
- Modify: `web/src/transport/types.ts`
- Modify: `web/src/transport/workerTransport.ts`
- Modify: `web/src/worker/protocol.ts`
- Modify: `web/src/worker/session.ts`
- Modify: `web/src/worker/sim.worker.ts`
- Modify: `web/e2e/smoke.spec.ts`
- Create: `web/src/transport/contract.test.ts`
- Modify: `web/src/transport/workerTransport.test.ts`
- Modify: `web/src/worker/session.test.ts`

**Interfaces:**
- Consumes: Tasks 3–6: `DecisionRecord::chosen`, `OperatorInput::{AddWatchArea, SetTrackPriority}` and `validate`, `EventKind`'s new kinds, `DroneInfo::{agl, footprint}`, `DroneView`, and the WASM `droneViewJson`, `droneCoverage`, `droneMessagesSent`, `drainEventsJson`; M0's worker, `InputLog` (the branch rule) and `WorkerTransport`.
- Produces:
  - `skein_cli::fixtures::web_fixtures() -> Vec<(&'static str, String)>`: one sample of every serialized type the web app decodes and one of every enum variant (inputs, event kinds, reasons, a drone query whose record holds the chosen slot, a search cell and another slot, and a drone view). Exhaustive `match`es make a new Rust variant fail to compile until it has a sample. `skein_cli::write_web_fixtures(dir)` and the command `skein web-fixtures --out DIR`.
  - WASM `checkInput(json)`: validates an input without applying it.
  - `web/src/transport/types.ts`: the TypeScript mirror of `OperatorInput`, `MissionArea`, `SimEvent`/`SimEventKind`, `Reason`, `Alternative`, `DecisionRecord` (with `chosen`), `DroneInfo` (with `agl`, `footprint`), `DroneView`, `ViewTrack` and `Claim`; `SimTransport.send(input): Promise<number>` (the scheduled tick) and `onEventsReset(cb)`; the `view` query returns `{ view, coverage } | null`.
  - `web/src/transport/decode.ts`: strict decoders `decodeEvents`, `decodeReason`, `decodeDroneInfo`, `decodeDroneView`, `decodeInput` that throw `engine contract: <path> should be <kind>, found <value>`, and the variant lists `EVENT_KINDS`, `REASONS`, `INPUTS`.
  - `web/src/worker/session.ts`: `EventLog` with `add(drained, tick)`, `branch(tick)` and `takeUnsent()`.
  - The worker decodes and logs events into each frame (`Frame.events`) and reports `FrameStats.droneMessages`. An input is checked, scheduled and answered with `inputScheduled { tick }`, or refused with the engine's message before anything branches. A branch posts `eventsReset`.
  - `useStore`: `events: SimEvent[]` (tick 0 to the simulated horizon) and `resetEvents(events)`.

The lesson from M1b is that the TypeScript mirror drifts from the Rust types unnoticed. This task pins it three ways:
- **Generated fixtures.** Rust writes the fixtures from real values; `committed_web_fixtures_match_the_generator` fails when the committed files are stale.
- **Strict decoders.** `contract.test.ts` decodes every fixture and checks that both sides list the same variants. The decoders fail with the field's path, never an `undefined` deep in the panel.
- **The real boundary.** The worker runs the same decoders on every event batch and query, and a smoke test round-trips a drone view and two inputs through the WASM build.

**The event log in the worker.** The engine's events are derived per tick and not in its state (Task 5), so the worker keeps the session's log. A seek re-simulates ticks already logged and the engine emits their events again; `EventLog` keeps each tick once by its horizon. A live input after a seek back branches the timeline (M0's `InputLog.beginLiveInput`). The log then discards later events and the store's copy is reset. An input the engine refuses is checked before the branch, so a refused input never discards the future.

- [ ] **Step 1: Write the failing tests**

In `crates/skein-cli/tests/cli.rs`, before:
```rust
#[test]
fn loads_the_committed_scenarios_like_the_generator() {
    let scenarios = repo().join("scenarios");
```
insert:
```rust
#[test]
fn committed_web_fixtures_match_the_generator() {
    let dir = repo().join("web/src/transport/fixtures");
    for (name, text) in skein_cli::fixtures::web_fixtures() {
        let committed = std::fs::read_to_string(dir.join(name))
            .unwrap_or_else(|e| panic!("{name}: {e}; run skein web-fixtures"));
        assert_eq!(committed, text, "{name} is stale: run skein web-fixtures");
    }
}

```

In `web/e2e/smoke.spec.ts`, replace:
```ts
import { type BrowserContext, expect, test } from '@playwright/test';

type PatrolInput = { SetPatrolArea: { center: { e: number; n: number }; radius: number } };

interface TestDroneInfo {
  record: { activity: string; slot: unknown; alternatives: unknown[]; claims: unknown[]; reason: unknown };
```
with:
```ts
import { type BrowserContext, expect, test } from '@playwright/test';

type Vec2 = { e: number; n: number };
type PatrolInput = { SetPatrolArea: { center: Vec2; radius: number } };
type WatchInput = { AddWatchArea: { name: string; priority: number; polygon: Vec2[] } };

interface TestDroneInfo {
  record: { activity: string; slot: unknown; alternatives: unknown[]; claims: unknown[]; reason: unknown };
```

In `web/e2e/smoke.spec.ts`, replace:
```ts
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
with:
```ts
      frameStrides: Record<string, number>;
    } | null;
    transport: {
      send(input: PatrolInput | WatchInput): Promise<number>;
      query(kind: 'digest', id: number): Promise<string>;
      query(kind: 'drone', id: number): Promise<TestDroneInfo | null>;
      query(
        kind: 'view',
        id: number,
      ): Promise<{ view: { id: number; tracks: { id: unknown }[] }; coverage: Uint16Array } | null>;
    } | null;
    events: { tick: number; kind: Record<string, unknown> }[];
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
test('the event log, the drone view and operator inputs work through the worker', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  // A headless run (skein run, seed 1) puts its first track in the operator picture at 0.3 s.
  await page.waitForFunction(() => window.__skeinStore.getState().events.some((e) => 'TrackConfirmed' in e.kind));
  const result = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    const t = s.transport!;
    const v = await t.query('view', 1);
    const refused = await t
      .send({ AddWatchArea: { name: 'line', priority: 2, polygon: [] } })
      .then(() => 'applied', (e: Error) => e.message);
    const tick = await t.send({
      AddWatchArea: {
        name: 'Smoke area',
        priority: 2,
        polygon: [
          { e: 5000, n: 5000 },
          { e: 5400, n: 5000 },
          { e: 5400, n: 5400 },
        ],
      },
    });
    return {
      viewId: v?.view.id,
      coverage: v?.coverage.length,
      refused,
      tick,
      current: window.__skeinStore.getState().curr!.tick,
    };
  });
  expect(result.viewId).toBe(1);
  // The coverage grid of the 10,230 m tile: 103 × 103 cells of 100 m.
  expect(result.coverage).toBe(103 * 103);
  expect(result.refused).toContain('AddWatchArea.polygon');
  expect(result.tick).toBe(result.current + 1);
  // Playing on, the input comes back in the event log at its tick.
  await page.evaluate(() => window.__skeinStore.getState().play());
  await page.waitForFunction(
    (tick) =>
      window.__skeinStore
        .getState()
        .events.some((e) => e.tick === tick && 'OperatorInput' in e.kind),
    result.tick,
  );
  expect(errors).toEqual([]);
});

```

Create `web/src/transport/contract.test.ts`:
```ts
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  EVENT_KINDS,
  INPUTS,
  REASONS,
  decodeDroneInfo,
  decodeDroneView,
  decodeEvents,
  decodeInput,
  decodeReason,
} from './decode';
import type { OperatorInput } from './types';

/** A fixture the Rust side generates (`skein web-fixtures`); `committed_web_fixtures_match_the_generator` keeps it current. */
function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}

const variantOf = (v: unknown) => (typeof v === 'string' ? v : Object.keys(v as object)[0]);

describe('the engine contract', () => {
  test('every event kind decodes, and both sides list the same kinds', () => {
    const events = decodeEvents(fixture('events.json'));
    expect(new Set(events.map((e) => variantOf(e.kind)))).toEqual(new Set(EVENT_KINDS));
  });

  test('every reason decodes, and both sides list the same reasons', () => {
    const reasons = (fixture('reasons.json') as unknown[]).map((r) => decodeReason(r));
    expect(new Set(reasons.map(variantOf))).toEqual(new Set(REASONS));
  });

  test('a drone query and a drone view decode', () => {
    const info = decodeDroneInfo(fixture('drone-info.json'));
    expect(info.record.alternatives.map(variantOf)).toEqual(['Hold', 'Search', 'Hold']);
    expect(info.record.alternatives[info.record.chosen!]).toHaveProperty('Hold');
    expect(info.footprint.length).toBeGreaterThan(0);
    const view = decodeDroneView(fixture('drone-view.json'));
    expect(view.tracks[0].confirmed).toBe(true);
  });

  test('the inputs the web app builds are the ones the engine reads', () => {
    const engine = (fixture('inputs.json') as unknown[]).map((i) => decodeInput(i));
    expect(new Set(engine.map(variantOf))).toEqual(new Set(INPUTS));
    const web: OperatorInput[] = [
      { SetPatrolArea: { center: { e: 5115, n: 5115 }, radius: 4500 } },
      {
        AddWatchArea: {
          name: 'Junction west',
          priority: 2,
          polygon: [
            { e: 2400, n: 4400 },
            { e: 2700, n: 4400 },
            { e: 2700, n: 4800 },
          ],
        },
      },
      { SetTrackPriority: { track: { origin: 12, seq: 3 }, high: true } },
    ];
    expect(JSON.parse(JSON.stringify(web))).toEqual(engine);
  });

  test('a drifted shape fails with the path of the field', () => {
    const info = fixture('drone-info.json') as { record: Record<string, unknown> };
    delete info.record.chosen;
    expect(() => decodeDroneInfo(info)).toThrow('drone.record.chosen should be a finite number, found undefined');
    expect(() => decodeReason({ Promoted: { to: 3 } })).toThrow('reason should be one of None, Started');
  });
});
```

In `web/src/transport/workerTransport.test.ts`, after:
```ts
  expect(errors).toEqual(['boom']);
});

```
insert:
```ts
test('an input resolves to its scheduled tick, or rejects when the engine refuses it', async () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const ok = t.send({ SetTrackPriority: { track: { origin: 3, seq: 1 }, high: true } });
  const bad = t.send({ AddWatchArea: { name: 'x', priority: 2, polygon: [] } });
  const [first, second] = w.sent as Extract<ToWorker, { type: 'input' }>[];
  w.emit({ type: 'inputScheduled', requestId: first.requestId, tick: 42 });
  w.emit({ type: 'error', requestId: second.requestId, message: 'AddWatchArea.polygon needs at least 3 vertices' });
  await expect(ok).resolves.toBe(42);
  await expect(bad).rejects.toThrow('AddWatchArea.polygon');
});

```

In `web/src/worker/session.test.ts`, replace:
```ts
import { describe, expect, test } from 'vitest';
import type { OperatorInput } from '../transport/types';
import { InputLog, clampTick, planSeek } from './session';

const input = (e: number): OperatorInput => ({ SetPatrolArea: { center: { e, n: 0 }, radius: 10 } });

describe('InputLog', () => {
  test('keeps live inputs, including two in the same tick', () => {
    const log = new InputLog();
```
with:
```ts
import { describe, expect, test } from 'vitest';
import type { OperatorInput, SimEvent } from '../transport/types';
import { EventLog, InputLog, clampTick, planSeek } from './session';

const input = (e: number): OperatorInput => ({ SetPatrolArea: { center: { e, n: 0 }, radius: 10 } });

const confirmed = (tick: number, seq: number): SimEvent => ({
  tick,
  kind: { TrackConfirmed: { track: { origin: 1, seq } } },
});

describe('EventLog', () => {
  test('keeps each tick once when a seek re-simulates it', () => {
    const log = new EventLog();
    log.add([confirmed(5, 0), confirmed(40, 1)], 50);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([5, 40]);
    // Seek back to 10 and play on to 60: ticks 1–50 come again; only 51–60 are new.
    log.add([confirmed(5, 0)], 10);
    log.add([confirmed(40, 1), confirmed(55, 2)], 60);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([55]);
    expect(log.takeUnsent()).toEqual([]);
  });

  test('a branch discards the events after it, and the new future is logged', () => {
    const log = new EventLog();
    log.add([confirmed(5, 0), confirmed(40, 1), confirmed(80, 2)], 100);
    log.takeUnsent();
    expect(log.branch(30).map((e) => e.tick)).toEqual([5]);
    log.add([confirmed(41, 3)], 60);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([41]);
  });
});

describe('InputLog', () => {
  test('keeps live inputs, including two in the same tick', () => {
    const log = new InputLog();
```

- [ ] **Step 2: Run the tests to verify they fail**

Run each command on its own.

Run: `cargo test -p skein-cli --test cli`
Expected: FAIL to compile: ``failed to resolve: could not find `fixtures` in `skein_cli` ``.

Run: `cd web && npx vitest run src/transport src/worker && cd ..`
Expected: FAIL, `3 failed | 32 passed`:
- `contract.test.ts` cannot load: `Cannot find module './decode'`;
- the `EventLog` tests fail with `TypeError: EventLog is not a constructor`;
- `an input resolves to its scheduled tick, or rejects when the engine refuses it` fails because `send` returns nothing (`You must provide a Promise to expect() when using .resolves, not 'undefined'`).

- [ ] **Step 3: Generate the fixtures, write the decoders and route events, queries and inputs through the worker**

Create `crates/skein-cli/src/fixtures.rs`:
```rust
//! The web contract: one sample of every type the web app decodes from the engine, one of each
//! enum variant, written as JSON under `web/src/transport/fixtures/`. The TypeScript mirror's
//! contract test (`web/src/transport/contract.test.ts`) decodes every file, so a Rust type that
//! changes without its mirror fails a test on one side or the other. Regenerate with
//! `cargo run -p skein-cli -- web-fixtures --out web/src/transport/fixtures`.

use skein_engine::query::{DroneView, ViewTrack};
use skein_engine::sim::{DroneInfo, Event, EventKind};
use skein_model::geom::{Vec2, Vec3};
use skein_model::mission::MissionArea;
use skein_model::msg::{Claim, OperatorInput, PatrolArea, SlotId, TrackId};
use skein_model::view::{Activity, Alternative, DecisionRecord, MotionCommand, Reason};

const T: TrackId = TrackId { origin: 12, seq: 3 };
const U: TrackId = TrackId { origin: 7, seq: 1 };
const SLOT: SlotId = SlotId { track: T, index: 0 };

fn inputs() -> Vec<OperatorInput> {
    let all = vec![
        OperatorInput::SetPatrolArea(PatrolArea {
            center: Vec2::new(5115.0, 5115.0),
            radius: 4500.0,
        }),
        OperatorInput::AddWatchArea(MissionArea {
            name: "Junction west".into(),
            priority: 2.0,
            polygon: vec![
                Vec2::new(2400.0, 4400.0),
                Vec2::new(2700.0, 4400.0),
                Vec2::new(2700.0, 4800.0),
            ],
        }),
        OperatorInput::SetTrackPriority {
            track: T,
            high: true,
        },
    ];
    // Adding a variant breaks this match: add its sample above.
    for i in &all {
        match i {
            OperatorInput::SetPatrolArea(_)
            | OperatorInput::AddWatchArea(_)
            | OperatorInput::SetTrackPriority { .. } => {}
        }
    }
    all
}

fn events() -> Vec<Event> {
    let mut kinds: Vec<EventKind> = inputs().into_iter().map(EventKind::OperatorInput).collect();
    kinds.extend([
        EventKind::ClearanceGuard { drone: 4 },
        EventKind::TrackConfirmed { track: T },
        EventKind::TrackDropped { track: U },
        EventKind::TrackRenamed { old: U, new: T },
        EventKind::Custody {
            drone: 12,
            track: T,
            from: Some(7),
        },
        EventKind::Custody {
            drone: 7,
            track: U,
            from: None,
        },
    ]);
    for k in &kinds {
        match k {
            EventKind::OperatorInput(_)
            | EventKind::ClearanceGuard { .. }
            | EventKind::TrackConfirmed { .. }
            | EventKind::TrackDropped { .. }
            | EventKind::TrackRenamed { .. }
            | EventKind::Custody { .. } => {}
        }
    }
    kinds
        .into_iter()
        .enumerate()
        .map(|(i, kind)| Event {
            tick: 3000 + i as u64,
            kind,
        })
        .collect()
}

fn reasons() -> Vec<Reason> {
    let all = vec![
        Reason::None,
        Reason::Started,
        Reason::ReachedWaypoint,
        Reason::NewPatrolArea,
        Reason::ReachedCell,
        Reason::BetterCell,
        Reason::Won {
            slot: SLOT,
            from: Some(7),
        },
        Reason::Won {
            slot: SLOT,
            from: None,
        },
        Reason::Outbid {
            by: 7,
            los_loss_s: Some(14.0),
        },
        Reason::Outbid {
            by: 7,
            los_loss_s: None,
        },
        Reason::HandedOver { to: 7 },
        Reason::HandoverTimedOut { to: 7 },
        Reason::LeaseExpired { slot: SLOT },
        Reason::TrackLost,
        Reason::SlotRetired { slot: SLOT },
    ];
    for r in &all {
        match r {
            Reason::None
            | Reason::Started
            | Reason::ReachedWaypoint
            | Reason::NewPatrolArea
            | Reason::ReachedCell
            | Reason::BetterCell
            | Reason::Won { .. }
            | Reason::Outbid { .. }
            | Reason::HandedOver { .. }
            | Reason::HandoverTimedOut { .. }
            | Reason::LeaseExpired { .. }
            | Reason::TrackLost
            | Reason::SlotRetired { .. } => {}
        }
    }
    all
}

fn drone_info() -> DroneInfo {
    let hold = |slot, score| Alternative::Hold {
        slot,
        priority: 1.0,
        visibility: 0.8,
        travel: 0.9,
        continuity: 0.05,
        score,
    };
    DroneInfo {
        id: 12,
        pos: Vec3::new(3200.0, 4600.0, 900.0),
        vel: Vec3::new(4.0, -3.0, 0.0),
        agl: 180.0,
        record: DecisionRecord {
            activity: Activity::Custody,
            target: Some(Vec2::new(3300.0, 4700.0)),
            slot: Some(SLOT),
            reason: Reason::Won {
                slot: SLOT,
                from: Some(7),
            },
            last_change_tick: 2980,
            alternatives: vec![
                hold(SLOT, 0.756),
                Alternative::Search {
                    cell: 4711,
                    priority: 2.0,
                    staleness_s: None,
                    travel_cost: 2.5,
                    penalty: 1.0,
                    score: 0.4,
                },
                hold(SlotId { track: U, index: 1 }, 0.3),
            ],
            chosen: Some(0),
            claims: vec![Claim {
                holder: 12,
                slot: Some(SLOT),
                bid: 0.756,
                tick: 2980,
            }],
            nis: Some(1.9),
        },
        command: Some(MotionCommand {
            goal: Vec2::new(3300.0, 4700.0),
            agl: 150.0,
            speed: 20.0,
        }),
        footprint: vec![4509, 4510, 4611],
    }
}

fn drone_view() -> DroneView {
    DroneView {
        id: 12,
        tick: 3000,
        pos: Vec3::new(3200.0, 4600.0, 900.0),
        vel: Vec3::new(4.0, -3.0, 0.0),
        tracks: vec![ViewTrack {
            id: T,
            e: 3250.0,
            n: 4680.0,
            ve: 8.0,
            vn: 1.5,
            cee: 16.0,
            cen: 2.0,
            cnn: 12.0,
            age_s: 0.4,
            confirmed: true,
        }],
        claims: vec![Claim {
            holder: 7,
            slot: None,
            bid: 0.0,
            tick: 2990,
        }],
        intent_version: 2,
    }
}

fn pretty<T: serde::Serialize>(value: &T) -> String {
    format!(
        "{}\n",
        serde_json::to_string_pretty(value).expect("fixtures serialize")
    )
}

/// The fixture files: name and contents.
pub fn web_fixtures() -> Vec<(&'static str, String)> {
    vec![
        ("inputs.json", pretty(&inputs())),
        ("events.json", pretty(&events())),
        ("reasons.json", pretty(&reasons())),
        ("drone-info.json", pretty(&drone_info())),
        ("drone-view.json", pretty(&drone_view())),
    ]
}
```

In `crates/skein-cli/src/lib.rs`, replace:
```rust
//! Native tools: headless runs, digest streams, benchmarks and test-world files.

use serde::Serialize;
use skein_engine::DT;
```
with:
```rust
//! Native tools: headless runs, digest streams, benchmarks, test-world files and the web
//! contract's fixtures.

pub mod fixtures;

use serde::Serialize;
use skein_engine::DT;
```

In `crates/skein-cli/src/lib.rs`, after:
```rust
    Ok(written)
}

```
insert:
```rust
/// Write the web contract's fixtures into `dir` (normally `web/src/transport/fixtures`).
pub fn write_web_fixtures(dir: &Path) -> Result<Vec<PathBuf>, CliError> {
    let mut written = Vec::new();
    for (name, text) in fixtures::web_fixtures() {
        let path = dir.join(name);
        write_text(&path, &text)?;
        written.push(path);
    }
    Ok(written)
}

```

In `crates/skein-cli/src/main.rs`, replace:
```rust
use skein_cli::{
    CliError, bench_los, bench_steps, check_custody, digest_stream, handoff, load_bundle,
    read_inputs, ridge_world, run, write_test_world,
};
use skein_engine::handoff::not_a_ridge_world;
use std::collections::BTreeMap;
```
with:
```rust
use skein_cli::{
    CliError, bench_los, bench_steps, check_custody, digest_stream, handoff, load_bundle,
    read_inputs, ridge_world, run, write_test_world, write_web_fixtures,
};
use skein_engine::handoff::not_a_ridge_world;
use std::collections::BTreeMap;
```

In `crates/skein-cli/src/main.rs`, after:
```rust
  handoff       (--scenario FILE | --ridge-height M) [--seeds N] [--first N] [--min F]
  check-custody --scenario FILE --seeds N --min F
  gen-test-tile --out DIR
```
insert:
```rust
  web-fixtures  --out DIR
```

In `crates/skein-cli/src/main.rs`, before:
```rust
        "help" | "--help" | "-h" => {
            flags.accept(command, &[])?;
            println!("{USAGE}");
```
insert:
```rust
        "web-fixtures" => {
            flags.accept(command, &["out"])?;
            for path in write_web_fixtures(Path::new(flags.required("out")?))? {
                println!("wrote {}", path.display());
            }
            Ok(())
        }
```

In `crates/skein-wasm/src/lib.rs`, after:
```rust
        Ok(self.sim.apply(input).tick)
    }

```
insert:
```rust
    /// Check an operator input (serde JSON) without applying it.
    #[wasm_bindgen(js_name = checkInput)]
    pub fn check_input(&self, input_json: &str) -> Result<(), JsError> {
        let input: OperatorInput = serde_json::from_str(input_json).map_err(js_err)?;
        input.validate().map_err(js_err)
    }

```

In `web/src/App.tsx`, after:
```tsx
    let active = true;
    const transport = WorkerTransport.create();
    const offFrame = transport.onFrame((f) => useStore.getState().receiveFrame(f, performance.now()));
```
insert:
```tsx
    const offReset = transport.onEventsReset((events) => useStore.getState().resetEvents(events));
```

In `web/src/App.tsx`, after:
```tsx
    return () => {
      active = false;
      offFrame();
```
insert:
```tsx
      offReset();
```

In `web/src/state/store.ts`, replace:
```ts
import { create } from 'zustand';
import type { Frame } from '../transport/frame';
import type { SessionInfo, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;
```
with:
```ts
import { create } from 'zustand';
import type { Frame } from '../transport/frame';
import type { SessionInfo, SimEvent, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;
```

In `web/src/state/store.ts`, replace:
```ts
  rate: number;
  playing: boolean;
  selectedDrone: number | null;
  receiveFrame(frame: Frame, now: number): void;
  setSession(transport: SimTransport, session: SessionInfo): void;
  setError(message: string): void;
  play(): void;
```
with:
```ts
  rate: number;
  playing: boolean;
  selectedDrone: number | null;
  /** The timeline's events from tick 0 to the simulated horizon (spec §7.5). */
  events: SimEvent[];
  receiveFrame(frame: Frame, now: number): void;
  resetEvents(events: SimEvent[]): void;
  setSession(transport: SimTransport, session: SessionInfo): void;
  setError(message: string): void;
  play(): void;
```

In `web/src/state/store.ts`, replace:
```ts
  rate: RATES[1],
  playing: false,
  selectedDrone: null,
  receiveFrame: (frame, now) => {
    const { curr, currAt } = get();
    // Start and seek frames (no ticks stepped) snap instead of sliding from the old position.
    const snap = !curr || frame.stats.ticksStepped === 0;
    set({ prev: snap ? frame : curr, prevAt: snap ? now : currAt, curr: frame, currAt: now });
  },
  setSession: (transport, session) => set({ transport, session, error: null }),
  setError: (message) => set({ error: message }),
  play: () => {
    const { transport, rate } = get();
```
with:
```ts
  rate: RATES[1],
  playing: false,
  selectedDrone: null,
  events: [],
  receiveFrame: (frame, now) => {
    const { curr, currAt, events } = get();
    // Start and seek frames (no ticks stepped) snap instead of sliding from the old position.
    const snap = !curr || frame.stats.ticksStepped === 0;
    set({
      prev: snap ? frame : curr,
      prevAt: snap ? now : currAt,
      curr: frame,
      currAt: now,
      events: frame.events.length > 0 ? [...events, ...frame.events] : events,
    });
  },
  resetEvents: (events) => set({ events }),
  setSession: (transport, session) => set({ transport, session, error: null, events: [] }),
  setError: (message) => set({ error: message }),
  play: () => {
    const { transport, rate } = get();
```

Create `web/src/transport/decode.ts`:
```ts
import type {
  Activity,
  Alternative,
  Claim,
  DecisionRecord,
  DroneInfo,
  DroneView,
  MissionArea,
  OperatorInput,
  Reason,
  SimEvent,
  SimEventKind,
  SlotId,
  TrackId,
  Vec2,
  Vec3,
  ViewTrack,
} from './types';

/*
 * Runtime checks of what the engine sends across the WASM boundary, against the TypeScript
 * mirror of its types. A drift between the two fails here with the field's path instead of
 * rendering nonsense; `contract.test.ts` runs every decoder over the Rust-generated fixtures.
 */

type Json = Record<string, unknown>;

function fail(path: string, want: string, got: unknown): never {
  throw new Error(`engine contract: ${path} should be ${want}, found ${JSON.stringify(got)}`);
}

function obj(v: unknown, path: string): Json {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'an object', v);
  return v as Json;
}

function num(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'a finite number', v);
  return v;
}

function str(v: unknown, path: string): string {
  if (typeof v !== 'string') fail(path, 'a string', v);
  return v;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') fail(path, 'a boolean', v);
  return v;
}

function arr<T>(v: unknown, path: string, item: (x: unknown, p: string) => T): T[] {
  if (!Array.isArray(v)) fail(path, 'an array', v);
  return v.map((x, i) => item(x, `${path}[${i}]`));
}

function opt<T>(v: unknown, path: string, item: (x: unknown, p: string) => T): T | null {
  return v === null ? null : item(v, path);
}

/** An externally tagged enum value: a unit variant's name, or `{ Variant: payload }`. */
function variant(v: unknown, path: string): [string, unknown] {
  if (typeof v === 'string') return [v, undefined];
  const o = obj(v, path);
  const keys = Object.keys(o);
  if (keys.length !== 1) fail(path, 'one enum variant', v);
  return [keys[0], o[keys[0]]];
}

const vec2 = (v: unknown, p: string): Vec2 => {
  const o = obj(v, p);
  return { e: num(o.e, `${p}.e`), n: num(o.n, `${p}.n`) };
};

const vec3 = (v: unknown, p: string): Vec3 => {
  const o = obj(v, p);
  return { e: num(o.e, `${p}.e`), n: num(o.n, `${p}.n`), u: num(o.u, `${p}.u`) };
};

export const trackId = (v: unknown, p: string): TrackId => {
  const o = obj(v, p);
  return { origin: num(o.origin, `${p}.origin`), seq: num(o.seq, `${p}.seq`) };
};

const slotId = (v: unknown, p: string): SlotId => {
  const o = obj(v, p);
  return { track: trackId(o.track, `${p}.track`), index: num(o.index, `${p}.index`) };
};

const claim = (v: unknown, p: string): Claim => {
  const o = obj(v, p);
  return {
    holder: num(o.holder, `${p}.holder`),
    slot: opt(o.slot, `${p}.slot`, slotId),
    bid: num(o.bid, `${p}.bid`),
    tick: num(o.tick, `${p}.tick`),
  };
};

const missionArea = (v: unknown, p: string): MissionArea => {
  const o = obj(v, p);
  return {
    name: str(o.name, `${p}.name`),
    priority: num(o.priority, `${p}.priority`),
    polygon: arr(o.polygon, `${p}.polygon`, vec2),
  };
};

/** Every `Reason` variant, in the Rust declaration order. */
export const REASONS = [
  'None',
  'Started',
  'ReachedWaypoint',
  'NewPatrolArea',
  'ReachedCell',
  'BetterCell',
  'Won',
  'Outbid',
  'HandedOver',
  'HandoverTimedOut',
  'LeaseExpired',
  'TrackLost',
  'SlotRetired',
] as const;

export function decodeReason(v: unknown, p = 'reason'): Reason {
  const [name, body] = variant(v, p);
  const b = () => obj(body, `${p}.${name}`);
  switch (name) {
    case 'None':
    case 'Started':
    case 'ReachedWaypoint':
    case 'NewPatrolArea':
    case 'ReachedCell':
    case 'BetterCell':
    case 'TrackLost':
      if (body !== undefined) fail(p, `the unit variant ${name}`, v);
      return name;
    case 'Won':
      return { Won: { slot: slotId(b().slot, `${p}.Won.slot`), from: opt(b().from, `${p}.Won.from`, num) } };
    case 'Outbid':
      return {
        Outbid: { by: num(b().by, `${p}.Outbid.by`), los_loss_s: opt(b().los_loss_s, `${p}.Outbid.los_loss_s`, num) },
      };
    case 'HandedOver':
      return { HandedOver: { to: num(b().to, `${p}.HandedOver.to`) } };
    case 'HandoverTimedOut':
      return { HandoverTimedOut: { to: num(b().to, `${p}.HandoverTimedOut.to`) } };
    case 'LeaseExpired':
      return { LeaseExpired: { slot: slotId(b().slot, `${p}.LeaseExpired.slot`) } };
    case 'SlotRetired':
      return { SlotRetired: { slot: slotId(b().slot, `${p}.SlotRetired.slot`) } };
    default:
      return fail(p, `one of ${REASONS.join(', ')}`, v);
  }
}

function alternative(v: unknown, p: string): Alternative {
  const [name, body] = variant(v, p);
  const o = obj(body, `${p}.${name}`);
  const f = (k: string) => num(o[k], `${p}.${name}.${k}`);
  if (name === 'Hold') {
    return {
      Hold: {
        slot: slotId(o.slot, `${p}.Hold.slot`),
        priority: f('priority'),
        visibility: f('visibility'),
        travel: f('travel'),
        continuity: f('continuity'),
        score: f('score'),
      },
    };
  }
  if (name === 'Search') {
    return {
      Search: {
        cell: f('cell'),
        priority: f('priority'),
        staleness_s: opt(o.staleness_s, `${p}.Search.staleness_s`, num),
        travel_cost: f('travel_cost'),
        penalty: f('penalty'),
        score: f('score'),
      },
    };
  }
  return fail(p, 'Hold or Search', v);
}

const ACTIVITIES: readonly Activity[] = ['Idle', 'Patrol', 'Search', 'Custody', 'Handover'];

function record(v: unknown, p: string): DecisionRecord {
  const o = obj(v, p);
  const activity = str(o.activity, `${p}.activity`) as Activity;
  if (!ACTIVITIES.includes(activity)) fail(`${p}.activity`, ACTIVITIES.join(' | '), o.activity);
  const alternatives = arr(o.alternatives, `${p}.alternatives`, alternative);
  const chosen = opt(o.chosen, `${p}.chosen`, num);
  if (chosen !== null && chosen >= alternatives.length) fail(`${p}.chosen`, 'an index into alternatives', chosen);
  return {
    activity,
    target: opt(o.target, `${p}.target`, vec2),
    slot: opt(o.slot, `${p}.slot`, slotId),
    reason: decodeReason(o.reason, `${p}.reason`),
    last_change_tick: num(o.last_change_tick, `${p}.last_change_tick`),
    alternatives,
    chosen,
    claims: arr(o.claims, `${p}.claims`, claim),
    nis: opt(o.nis, `${p}.nis`, num),
  };
}

export function decodeDroneInfo(v: unknown, p = 'drone'): DroneInfo {
  const o = obj(v, p);
  const c = opt(o.command, `${p}.command`, (x, q) => {
    const m = obj(x, q);
    return { goal: vec2(m.goal, `${q}.goal`), agl: num(m.agl, `${q}.agl`), speed: num(m.speed, `${q}.speed`) };
  });
  return {
    id: num(o.id, `${p}.id`),
    pos: vec3(o.pos, `${p}.pos`),
    vel: vec3(o.vel, `${p}.vel`),
    agl: num(o.agl, `${p}.agl`),
    record: record(o.record, `${p}.record`),
    command: c,
    footprint: arr(o.footprint, `${p}.footprint`, num),
  };
}

const viewTrack = (v: unknown, p: string): ViewTrack => {
  const o = obj(v, p);
  const f = (k: string) => num(o[k], `${p}.${k}`);
  return {
    id: trackId(o.id, `${p}.id`),
    e: f('e'),
    n: f('n'),
    ve: f('ve'),
    vn: f('vn'),
    cee: f('cee'),
    cen: f('cen'),
    cnn: f('cnn'),
    age_s: f('age_s'),
    confirmed: bool(o.confirmed, `${p}.confirmed`),
  };
};

export function decodeDroneView(v: unknown, p = 'view'): DroneView {
  const o = obj(v, p);
  return {
    id: num(o.id, `${p}.id`),
    tick: num(o.tick, `${p}.tick`),
    pos: vec3(o.pos, `${p}.pos`),
    vel: vec3(o.vel, `${p}.vel`),
    tracks: arr(o.tracks, `${p}.tracks`, viewTrack),
    claims: arr(o.claims, `${p}.claims`, claim),
    intent_version: num(o.intent_version, `${p}.intent_version`),
  };
}

/** Every `OperatorInput` variant, in the Rust declaration order. */
export const INPUTS = ['SetPatrolArea', 'AddWatchArea', 'SetTrackPriority'] as const;

export function decodeInput(v: unknown, p = 'input'): OperatorInput {
  const [name, body] = variant(v, p);
  const o = obj(body, `${p}.${name}`);
  switch (name) {
    case 'SetPatrolArea':
      return {
        SetPatrolArea: { center: vec2(o.center, `${p}.${name}.center`), radius: num(o.radius, `${p}.${name}.radius`) },
      };
    case 'AddWatchArea':
      return { AddWatchArea: missionArea(o, `${p}.${name}`) };
    case 'SetTrackPriority':
      return {
        SetTrackPriority: { track: trackId(o.track, `${p}.${name}.track`), high: bool(o.high, `${p}.${name}.high`) },
      };
    default:
      return fail(p, `one of ${INPUTS.join(', ')}`, v);
  }
}

/** Every `EventKind` variant, in the Rust declaration order. */
export const EVENT_KINDS = [
  'OperatorInput',
  'ClearanceGuard',
  'TrackConfirmed',
  'TrackDropped',
  'TrackRenamed',
  'Custody',
] as const;

function eventKind(v: unknown, p: string): SimEventKind {
  const [name, body] = variant(v, p);
  if (name === 'OperatorInput') return { OperatorInput: decodeInput(body, `${p}.OperatorInput`) };
  const o = obj(body, `${p}.${name}`);
  const track = (k: string) => trackId(o[k], `${p}.${name}.${k}`);
  switch (name) {
    case 'ClearanceGuard':
      return { ClearanceGuard: { drone: num(o.drone, `${p}.${name}.drone`) } };
    case 'TrackConfirmed':
      return { TrackConfirmed: { track: track('track') } };
    case 'TrackDropped':
      return { TrackDropped: { track: track('track') } };
    case 'TrackRenamed':
      return { TrackRenamed: { old: track('old'), new: track('new') } };
    case 'Custody':
      return {
        Custody: {
          drone: num(o.drone, `${p}.${name}.drone`),
          track: track('track'),
          from: opt(o.from, `${p}.${name}.from`, num),
        },
      };
    default:
      return fail(p, `one of ${EVENT_KINDS.join(', ')}`, v);
  }
}

export function decodeEvents(v: unknown, p = 'events'): SimEvent[] {
  return arr(v, p, (x, q) => {
    const o = obj(x, q);
    return { tick: num(o.tick, `${q}.tick`), kind: eventKind(o.kind, `${q}.kind`) };
  });
}
```

In `web/src/transport/frame.ts`, replace:
```ts
/** Floats per entity. Must match `skein_engine::frame`; the worker checks at start. */
export const DRONE_STRIDE = 6; // e, n, u, heading, speed, activity
export const VEHICLE_STRIDE = 6; // e, n, u, heading, holder_origin, holder_seq (truth)
```
with:
```ts
import type { SimEvent } from './types';

/** Floats per entity. Must match `skein_engine::frame`; the worker checks at start. */
export const DRONE_STRIDE = 6; // e, n, u, heading, speed, activity
export const VEHICLE_STRIDE = 6; // e, n, u, heading, holder_origin, holder_seq (truth)
```

In `web/src/transport/frame.ts`, after:
```ts
  stepMs: number;
  /** Ticks stepped since the previous frame; 0 marks a discontinuity (start or seek). */
  ticksStepped: number;
```
insert:
```ts
  /** Messages the drones have sent since the start, for the message rate. */
  droneMessages: number;
```

In `web/src/transport/frame.ts`, after:
```ts
  tracks: Float32Array;
  /** Custody links from custodian drones to the operator tracks they hold, in drone order. */
  links: Float32Array;
```
insert:
```ts
  /** Timeline events logged since the previous frame (spec §7.5). */
  events: SimEvent[];
```

In `web/src/transport/types.ts`, replace:
```ts
  radius: number;
}

/** Mirrors `skein_model::msg::OperatorInput` (serde externally tagged JSON). */
export type OperatorInput = { SetPatrolArea: PatrolArea };

export interface TerrainHeader {
  format: string;
```
with:
```ts
  radius: number;
}

/** Mirrors `skein_model::mission::MissionArea`. */
export interface MissionArea {
  name: string;
  priority: number;
  polygon: Vec2[];
}

/** Mirrors `skein_model::msg::OperatorInput` (serde externally tagged JSON). */
export type OperatorInput =
  | { SetPatrolArea: PatrolArea }
  | { AddWatchArea: MissionArea }
  | { SetTrackPriority: { track: TrackId; high: boolean } };

export interface TerrainHeader {
  format: string;
```

In `web/src/transport/types.ts`, after:
```ts
  fleet: { count: number; launch_center: Vec2; launch_radius: number };
  vehicles: { count: number };
  patrol: PatrolArea;
```
insert:
```ts
  /** Mission areas and their priorities; absent means the whole tile at priority 1. */
  areas?: MissionArea[];
```

In `web/src/transport/types.ts`, replace:
```ts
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

export interface QueryResults {
  drone: DroneInfo | null;
  /** Debug: hex state digest at the current tick (the query's `id` is ignored). */
  digest: string;
}
```
with:
```ts
  slot: SlotId | null;
  reason: Reason;
  last_change_tick: number;
  /** Best first: the chosen option, the best slot on another track, the best other cell. */
  alternatives: Alternative[];
  /** Index in `alternatives` of the option the drone is carrying out. */
  chosen: number | null;
  claims: Claim[];
  nis: number | null;
}

export interface Vec3 {
  e: number;
  n: number;
  u: number;
}

/** Mirrors `skein_engine::sim::DroneInfo`. */
export interface DroneInfo {
  id: number;
  pos: Vec3;
  vel: Vec3;
  agl: number;
  record: DecisionRecord;
  command: { goal: Vec2; agl: number; speed: number } | null;
  /** Grid cells its sensor could observe a vehicle at now. */
  footprint: number[];
}

/** Mirrors `skein_engine::query::ViewTrack`. */
export interface ViewTrack {
  id: TrackId;
  e: number;
  n: number;
  ve: number;
  vn: number;
  cee: number;
  cen: number;
  cnn: number;
  age_s: number;
  confirmed: boolean;
}

/** Mirrors `skein_engine::query::DroneView`: what one drone knows (spec §7.3). */
export interface DroneView {
  id: number;
  tick: number;
  pos: Vec3;
  vel: Vec3;
  tracks: ViewTrack[];
  claims: Claim[];
  intent_version: number;
}

/** A drone's view and its coverage grid: seconds since each cell was observed (65535: never). */
export interface DroneViewResult {
  view: DroneView;
  coverage: Uint16Array;
}

/** Mirrors `skein_engine::sim::EventKind` (serde externally tagged JSON). */
export type SimEventKind =
  | { OperatorInput: OperatorInput }
  | { ClearanceGuard: { drone: number } }
  | { TrackConfirmed: { track: TrackId } }
  | { TrackDropped: { track: TrackId } }
  | { TrackRenamed: { old: TrackId; new: TrackId } }
  | { Custody: { drone: number; track: TrackId; from: number | null } };

/** Mirrors `skein_engine::sim::Event`: what the timeline shows (spec §7.5). */
export interface SimEvent {
  tick: number;
  kind: SimEventKind;
}

export interface QueryResults {
  drone: DroneInfo | null;
  view: DroneViewResult | null;
  /** Debug: hex state digest at the current tick (the query's `id` is ignored). */
  digest: string;
}
```

In `web/src/transport/types.ts`, replace:
```ts
/** The single seam between the UI and a simulation (spec §4.3). */
export interface SimTransport {
  start(scenarioUrl: string, seed: bigint): Promise<SessionInfo>;
  send(input: OperatorInput): void;
  onFrame(cb: (frame: import('./frame').Frame) => void): () => void;
  onError(cb: (message: string) => void): () => void;
  query<K extends QueryKind>(kind: K, id: number): Promise<QueryResults[K]>;
  seek(tick: number): Promise<void>;
```
with:
```ts
/** The single seam between the UI and a simulation (spec §4.3). */
export interface SimTransport {
  start(scenarioUrl: string, seed: bigint): Promise<SessionInfo>;
  /** Queue an input for the next tick and record it; resolves to that tick. */
  send(input: OperatorInput): Promise<number>;
  onFrame(cb: (frame: import('./frame').Frame) => void): () => void;
  /** The whole event log, sent when a branch discarded the events after it. */
  onEventsReset(cb: (events: SimEvent[]) => void): () => void;
  onError(cb: (message: string) => void): () => void;
  query<K extends QueryKind>(kind: K, id: number): Promise<QueryResults[K]>;
  seek(tick: number): Promise<void>;
```

In `web/src/transport/workerTransport.ts`, replace:
```ts
import type { FromWorker, ToWorker } from '../worker/protocol';
import type { Frame } from './frame';
import type { OperatorInput, QueryKind, QueryResults, SessionInfo, SimTransport } from './types';

export interface WorkerLike {
  postMessage(msg: ToWorker): void;
```
with:
```ts
import type { FromWorker, ToWorker } from '../worker/protocol';
import type { Frame } from './frame';
import type { OperatorInput, QueryKind, QueryResults, SessionInfo, SimEvent, SimTransport } from './types';

export interface WorkerLike {
  postMessage(msg: ToWorker): void;
```

In `web/src/transport/workerTransport.ts`, after:
```ts
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private frameListeners = new Set<(frame: Frame) => void>();
```
insert:
```ts
  private resetListeners = new Set<(events: SimEvent[]) => void>();
```

In `web/src/transport/workerTransport.ts`, after:
```ts
      case 'seeked':
        this.settle(msg.requestId, undefined);
        break;
```
insert:
```ts
      case 'inputScheduled':
        this.settle(msg.requestId, msg.tick);
        break;
      case 'eventsReset':
        for (const cb of this.resetListeners) cb(msg.events);
        break;
```

In `web/src/transport/workerTransport.ts`, replace:
```ts
    return this.request((requestId) => ({ type: 'start', scenarioUrl, seed, requestId }));
  }

  send(input: OperatorInput): void {
    this.worker.postMessage({ type: 'input', input });
  }

  onFrame(cb: (frame: Frame) => void): () => void {
```
with:
```ts
    return this.request((requestId) => ({ type: 'start', scenarioUrl, seed, requestId }));
  }

  send(input: OperatorInput): Promise<number> {
    return this.request((requestId) => ({ type: 'input', input, requestId }));
  }

  onFrame(cb: (frame: Frame) => void): () => void {
```

In `web/src/transport/workerTransport.ts`, before:
```ts
  onError(cb: (message: string) => void): () => void {
    this.errorListeners.add(cb);
    return () => {
```
insert:
```ts
  onEventsReset(cb: (events: SimEvent[]) => void): () => void {
    this.resetListeners.add(cb);
    return () => {
      this.resetListeners.delete(cb);
    };
  }

```

In `web/src/worker/protocol.ts`, replace:
```ts
import type { Frame } from '../transport/frame';
import type { OperatorInput, QueryKind, SessionInfo } from '../transport/types';

export type ToWorker =
  | { type: 'start'; scenarioUrl: string; seed: bigint; requestId: number }
  | { type: 'input'; input: OperatorInput }
  | { type: 'seek'; tick: number; requestId: number }
  | { type: 'rate'; ticksPerSecond: number }
  | { type: 'query'; kind: QueryKind; id: number; requestId: number };
```
with:
```ts
import type { Frame } from '../transport/frame';
import type { OperatorInput, QueryKind, SessionInfo, SimEvent } from '../transport/types';

export type ToWorker =
  | { type: 'start'; scenarioUrl: string; seed: bigint; requestId: number }
  | { type: 'input'; input: OperatorInput; requestId: number }
  | { type: 'seek'; tick: number; requestId: number }
  | { type: 'rate'; ticksPerSecond: number }
  | { type: 'query'; kind: QueryKind; id: number; requestId: number };
```

In `web/src/worker/protocol.ts`, after:
```ts
  | { type: 'started'; requestId: number; session: SessionInfo }
  | { type: 'frame'; frame: Frame }
  | { type: 'seeked'; requestId: number }
```
insert:
```ts
  | { type: 'inputScheduled'; requestId: number; tick: number }
  | { type: 'eventsReset'; events: SimEvent[] }
```

In `web/src/worker/session.ts`, replace:
```ts
import type { OperatorInput } from '../transport/types';

export interface ScheduledInput {
  tick: number;
```
with:
```ts
import type { OperatorInput, SimEvent } from '../transport/types';

export interface ScheduledInput {
  tick: number;
```

In `web/src/worker/session.ts`, after:
```ts
  }
}

```
insert:
```ts
/**
 * The session's timeline events (spec §7.5), kept from tick 0 up to the simulated horizon. A
 * seek re-simulates ticks already logged and the engine emits their events again; those are
 * dropped, since the engine is deterministic. A branch discards the events after it.
 */
export class EventLog {
  private items: SimEvent[] = [];
  private unsent: SimEvent[] = [];
  private horizon = 0;

  /** Log `drained`, the engine's events for ticks up to `tick`, keeping those past the horizon. */
  add(drained: SimEvent[], tick: number): void {
    for (const e of drained) {
      if (e.tick > this.horizon) {
        this.items.push(e);
        this.unsent.push(e);
      }
    }
    this.horizon = Math.max(this.horizon, tick);
  }

  /** A branch at `tick`: discard every later event. Returns the log that remains. */
  branch(tick: number): SimEvent[] {
    this.items = this.items.filter((e) => e.tick <= tick);
    this.unsent = this.unsent.filter((e) => e.tick <= tick);
    this.horizon = tick;
    return [...this.items];
  }

  /** Events logged since the previous call. */
  takeUnsent(): SimEvent[] {
    const out = this.unsent;
    this.unsent = [];
    return out;
  }
}

```

In `web/src/worker/sim.worker.ts`, replace:
```ts
import init, { WasmSim } from '../wasm/pkg/skein_wasm';
import { type Frame, strideMismatches } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { loadScenario, withFileUrl } from './load';
import { Pacer } from './pacer';
import type { FromWorker, ToWorker } from './protocol';
import { InputLog, SNAPSHOT_INTERVAL, clampTick, planSeek } from './session';

interface WorkerScope {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
```
with:
```ts
import init, { WasmSim } from '../wasm/pkg/skein_wasm';
import { decodeDroneInfo, decodeDroneView, decodeEvents } from '../transport/decode';
import { type Frame, strideMismatches } from '../transport/frame';
import type { DroneViewResult, SessionInfo } from '../transport/types';
import { loadScenario, withFileUrl } from './load';
import { Pacer } from './pacer';
import type { FromWorker, ToWorker } from './protocol';
import { EventLog, InputLog, SNAPSHOT_INTERVAL, clampTick, planSeek } from './session';

interface WorkerScope {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
```

In `web/src/worker/sim.worker.ts`, after:
```ts
let duration = 0;
const snapshots = new Map<number, Uint8Array>();
const log = new InputLog();
```
insert:
```ts
let events = new EventLog();
```

In `web/src/worker/sim.worker.ts`, replace:
```ts
const post = (msg: FromWorker, transfer: Transferable[] = []) => scope.postMessage(msg, transfer);

function postFrame(s: WasmSim, stepMs: number, ticksStepped: number): void {
  const frame: Frame = {
    tick: Number(s.tick()),
    drones: s.drones(),
    vehicles: s.vehicles(),
    fleet: s.fleetPicture(),
    tracks: s.operatorTracks(),
    links: s.custodyLinks(),
    stats: { stepMs, ticksStepped },
  };
  // wasm-bindgen copies each array into a fresh ArrayBuffer, so transferring is safe.
  const buffers = [
```
with:
```ts
const post = (msg: FromWorker, transfer: Transferable[] = []) => scope.postMessage(msg, transfer);

function postFrame(s: WasmSim, stepMs: number, ticksStepped: number): void {
  const tick = Number(s.tick());
  events.add(decodeEvents(JSON.parse(s.drainEventsJson())), tick);
  const frame: Frame = {
    tick,
    drones: s.drones(),
    vehicles: s.vehicles(),
    fleet: s.fleetPicture(),
    tracks: s.operatorTracks(),
    links: s.custodyLinks(),
    events: events.takeUnsent(),
    stats: { stepMs, ticksStepped, droneMessages: s.droneMessagesSent() },
  };
  // wasm-bindgen copies each array into a fresh ArrayBuffer, so transferring is safe.
  const buffers = [
```

In `web/src/worker/sim.worker.ts`, after:
```ts
    }
    sim = s;
    duration = Number(s.durationTicks());
```
insert:
```ts
    events = new EventLog();
```

In `web/src/worker/sim.worker.ts`, replace:
```ts
function input(msg: Extract<ToWorker, { type: 'input' }>): void {
  const s = sim;
  if (!s) return;
  try {
    const current = Number(s.tick());
    if (log.beginLiveInput(current)) {
      s.clearPendingInputs();
      for (const t of [...snapshots.keys()]) if (t > current) snapshots.delete(t);
    }
    const tick = Number(s.applyInput(JSON.stringify(msg.input)));
    log.push({ tick, input: msg.input });
  } catch (e) {
    post({ type: 'error', message: message(e) });
  }
}

function query(msg: Extract<ToWorker, { type: 'query' }>): void {
  if (msg.kind === 'digest') {
    if (sim) post({ type: 'queryResult', requestId: msg.requestId, result: sim.digestHex() });
    else post({ type: 'error', requestId: msg.requestId, message: 'no simulation is loaded' });
    return;
  }
  const json = sim?.droneInfoJson(msg.id);
  post({ type: 'queryResult', requestId: msg.requestId, result: json ? JSON.parse(json) : null });
}

scope.addEventListener('message', (e) => {
```
with:
```ts
function input(msg: Extract<ToWorker, { type: 'input' }>): void {
  const s = sim;
  if (!s) {
    post({ type: 'error', requestId: msg.requestId, message: 'no simulation is loaded' });
    return;
  }
  try {
    const json = JSON.stringify(msg.input);
    const current = Number(s.tick());
    // An input the engine refuses must not branch the timeline.
    s.checkInput(json);
    if (log.beginLiveInput(current)) {
      s.clearPendingInputs();
      for (const t of [...snapshots.keys()]) if (t > current) snapshots.delete(t);
      post({ type: 'eventsReset', events: events.branch(current) });
    }
    const tick = Number(s.applyInput(json));
    log.push({ tick, input: msg.input });
    post({ type: 'inputScheduled', requestId: msg.requestId, tick });
  } catch (e) {
    post({ type: 'error', requestId: msg.requestId, message: message(e) });
  }
}

function query(msg: Extract<ToWorker, { type: 'query' }>): void {
  const s = sim;
  if (!s) {
    post({ type: 'error', requestId: msg.requestId, message: 'no simulation is loaded' });
    return;
  }
  try {
    let result: unknown;
    if (msg.kind === 'digest') {
      result = s.digestHex();
    } else if (msg.kind === 'drone') {
      const json = s.droneInfoJson(msg.id);
      result = json ? decodeDroneInfo(JSON.parse(json)) : null;
    } else {
      const json = s.droneViewJson(msg.id);
      const view: DroneViewResult | null = json
        ? { view: decodeDroneView(JSON.parse(json)), coverage: s.droneCoverage(msg.id) }
        : null;
      result = view;
    }
    post({ type: 'queryResult', requestId: msg.requestId, result });
  } catch (e) {
    post({ type: 'error', requestId: msg.requestId, message: message(e) });
  }
}

scope.addEventListener('message', (e) => {
```

Then generate the fixtures (never edit them by hand):
```bash
cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures
```
Expected: five `wrote web/src/transport/fixtures/…` lines (`drone-info.json`, `drone-view.json`, `events.json`, `inputs.json`, `reasons.json`).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cargo test -p skein-cli && cd web && npx vitest run && cd ..`
Expected: PASS, including `committed_web_fixtures_match_the_generator`; the five `the engine contract` tests (`every event kind decodes, and both sides list the same kinds`, `every reason decodes, and both sides list the same reasons`, `a drone query and a drone view decode`, `the inputs the web app builds are the ones the engine reads`, `a drifted shape fails with the path of the field`); `keeps each tick once when a seek re-simulates it`, `a branch discards the events after it, and the new future is logged`; and `an input resolves to its scheduled tick, or rejects when the engine refuses it`.

- [ ] **Step 5: Lint and run the web checks**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
cd web && npm run wasm && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke && cd ..
```

Expected: all pass. The smoke test `the event log, the drone view and operator inputs work through the worker`:
- sees a `TrackConfirmed` event;
- queries drone 1's view through the worker (its id, and 103 × 103 coverage cells);
- has an empty watch area refused with the engine's message (`AddWatchArea.polygon`);
- sees a valid one scheduled for the next tick, and back in the event log at that tick.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-cli/src/fixtures.rs crates/skein-cli/src/lib.rs \
  crates/skein-cli/src/main.rs crates/skein-cli/tests/cli.rs crates/skein-wasm/src/lib.rs \
  web/src/App.tsx web/src/state/store.ts web/src/transport/decode.ts \
  web/src/transport/fixtures/drone-info.json web/src/transport/fixtures/drone-view.json \
  web/src/transport/fixtures/events.json web/src/transport/fixtures/inputs.json \
  web/src/transport/fixtures/reasons.json web/src/transport/frame.ts web/src/transport/types.ts \
  web/src/transport/workerTransport.ts web/src/worker/protocol.ts web/src/worker/session.ts \
  web/src/worker/sim.worker.ts web/e2e/smoke.spec.ts web/src/transport/contract.test.ts \
  web/src/transport/workerTransport.test.ts web/src/worker/session.test.ts
git commit -m "feat(web): generated contract fixtures, strict decoders and the worker's event log"
```

---


### Task 8: Palette tokens, readability checks, and the restyled map, roads and mission areas

**Files:**
- Modify: `web/playwright.config.ts`
- Create: `web/src/scene/Areas.tsx`
- Modify: `web/src/scene/GroundStation.tsx`
- Modify: `web/src/scene/Links.tsx`
- Modify: `web/src/scene/Roads.tsx`
- Modify: `web/src/scene/Scene.tsx`
- Create: `web/src/scene/areaLines.ts`
- Create: `web/src/scene/lineWidths.ts`
- Modify: `web/src/scene/palette.ts`
- Modify: `web/src/scene/terrainMaterial.ts`
- Create: `web/src/scene/wideLines.ts`
- Modify: `web/src/ui/app.css`
- Create: `web/src/ui/contrast.ts`
- Create: `web/e2e/capture.spec.ts`
- Create: `web/src/readability.test.ts`
- Create: `web/src/scene/areaLines.test.ts`
- Modify: `web/src/scene/palette.test.ts`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: M0's `palette.ts` (`COLORS`, the staleness ramp), `terrainMaterial`, `Roads.tsx` and `Links.tsx`; M1b's scenario mission areas in `SessionInfo.scenario.areas`; three's `LineSegments2`/`LineMaterial`.
- Produces:
  - `web/src/scene/palette.ts`: `COLORS` gains `attention`, `alert`, `selection`, `intent`, `road`, `terrainBase`, `terrainLit` and `contour` (with `ColorName`), and `DIM = 0.4`, `CONTOUR_ALPHA`, `HALO_ALPHA`. The staleness ramp no longer fades tracks toward the background: fresh yellow to amber.
  - `web/src/ui/app.css`: the same tokens as CSS custom properties in `:root`; the 44 px HUD and 56 px timeline rows; tabular figures; no monospace face.
  - `web/src/scene/lineWidths.ts`: `LINE_PX`, every screen-space line width, each at least 1.5 px.
  - `web/src/scene/wideLines.ts`: `wideLines(capacity, style)`, `showWideLines`, `disposeWideLines`: preallocated screen-space segments with optional per-vertex colour, dashes and depth testing.
  - `web/src/scene/areaLines.ts`: `drapedLoop(polygon, stepM, liftM, height)` and `centroid(polygon)`.
  - `web/src/scene/Areas.tsx`: the scenario's mission areas draped on the terrain, chroma by priority.
  - `web/src/ui/contrast.ts`: `parseHex`, `over`, `luminance`, `contrast` (WCAG 2.x).
  - `web/src/readability.test.ts`: the automated §9 checks that need no browser.
  - `web/playwright.config.ts`: opt-in suites `@perf`, `@capture` and `@readability`, each run only when `PERF`, `CAPTURE` or `READABILITY` is set.
  - `web/e2e/capture.spec.ts` (`@capture`) and `openAt(page, tick, width?, height?)`; screenshots go to `web/captures/m1c/`, which `.gitignore` now lists.

Spec §9 rule 1 reserves colour for meaning, so every colour is a named token written in two places only, `palette.ts` and `app.css`'s `:root`, and a test enforces that and checks the two agree. The tokens follow the design direction:
- blue for own drones and the ground station, yellow for tracks of unknown affiliation turning amber with age, amber for attention, red only for a drop, white for the selection, pale blue for mission intent;
- the terrain darker than every symbol, relief through light and not hue, roads a neutral grey.

**The readability checks (automated from here on).** Rule 7's contrast is computed from the tokens:
- panel and HUD text reaches 4.5:1;
- label text on its pill reaches 4.5:1 over any ground the map draws;
- every symbol colour reaches 3:1 against its halo and the lit terrain (WCAG 1.4.11, non-text contrast).

Rule 9's minimum line width is checked on `LINE_PX`, along with the rule that no other file writes a line width. Rule 7's type rules are checked on the stylesheet: one family, tabular figures, nothing under 12 px.

**Mission areas.** Each area is an outline drawn over the terrain, straight between its vertices and 8 m above the ground at each. `drapedLoop` can split long edges to follow the ground, but a line joined from many short translucent pieces stipples where their ends overlap, so the areas use whole edges. A priority-2 area is drawn thicker and more opaque, not in another hue.

**Screenshots.** From this task on, every UI task runs `@capture`: Valley Watch, seed 1, paused at tick 3,100 (05:10), at 1600 × 900. Playwright clears `test-results/` on every run, so the screenshots go to the git-ignored `web/captures/m1c/`.

- [ ] **Step 1: Write the failing tests**

Create `web/e2e/capture.spec.ts`:
```ts
import { type Page, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/*
 * Screenshots of the operator view for the controller and reviewers, one set per task (opt-in):
 *   CAPTURE=1 npx playwright test --grep @capture
 * Written to web/captures/m1c/<name>.png, which git ignores; Playwright clears test-results on
 * every run. Valley Watch, seed 1, paused on a fixed tick.
 */

const OUT = 'captures/m1c';

interface CaptureStore {
  getState(): {
    session: object | null;
    curr: { tick: number } | null;
    pause(): void;
    seek(tick: number): Promise<void>;
  };
}

/** Open Valley Watch (seed 1) at `width × height`, paused on `tick`, with the scene rendered. */
export async function openAt(page: Page, tick: number, width = 1600, height = 900): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/?seed=1');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState().session !== null);
  await page.evaluate(async (t) => {
    const s = (window as unknown as { __skeinStore: CaptureStore }).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  // Let a few display frames render after the seek.
  await page.waitForTimeout(800);
}

test('@capture the operator view', async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  await openAt(page, 3100);
  await page.screenshot({ path: `${OUT}/valley-watch-3100.png` });
});
```

Create `web/src/readability.test.ts`:
```ts
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { LINE_PX } from './scene/lineWidths';
import { COLORS, CONTOUR_ALPHA, HALO_ALPHA, STALE_S, trackColorInto } from './scene/palette';
import { contrast, over, parseHex } from './ui/contrast';

/*
 * The automated readability checks of spec §9 that need no browser: colour discipline, contrast
 * of every text and symbol colour, line widths, one type family and the smallest type size.
 */

const SRC = fileURLToPath(new URL('.', import.meta.url));
const read = (path: string) => readFileSync(join(SRC, path), 'utf8');

function sources(dir: string): string[] {
  return readdirSync(join(SRC, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(SRC, path)).isDirectory()) return name === 'wasm' || name === 'fixtures' ? [] : sources(path);
    return /\.(ts|tsx|css)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

/** The custom properties declared in `app.css`'s `:root`, and the rest of the file. */
function cssTokens(): { tokens: Record<string, string>; rest: string } {
  const css = read('ui/app.css');
  const m = /:root\s*{([^}]*)}/.exec(css);
  if (!m) throw new Error('app.css has no :root block');
  const tokens: Record<string, string> = {};
  for (const [, name, value] of m[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) tokens[name] = value.trim();
  return { tokens, rest: css.replace(m[0], '') };
}

const hex = (name: keyof typeof COLORS) => parseHex(COLORS[name]);

describe('colour discipline (spec §9 rule 1)', () => {
  test('colours are written only in palette.ts and app.css :root', () => {
    const offenders: string[] = [];
    for (const path of sources('.')) {
      if (path.endsWith('palette.ts')) continue;
      let text = read(path);
      if (path.endsWith('app.css')) text = cssTokens().rest;
      const found = text.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(/g);
      if (found) offenders.push(`${relative(SRC, join(SRC, path))}: ${found.join(', ')}`);
    }
    expect(offenders).toEqual([]);
  });

  test('the CSS tokens agree with the palette', () => {
    const { tokens } = cssTokens();
    const pairs: [string, keyof typeof COLORS][] = [
      ['bg', 'background'],
      ['friendly', 'friendly'],
      ['attention', 'attention'],
      ['alert', 'alert'],
      ['selection', 'selection'],
      ['intent', 'intent'],
      ['truth', 'truth'],
    ];
    for (const [css, palette] of pairs) expect(tokens[css], css).toBe(COLORS[palette]);
  });
});

describe('contrast (spec §9 rule 7, WCAG 2.x AA)', () => {
  const { tokens } = cssTokens();
  const panel = parseHex(tokens.panel);
  const bg = hex('background');
  const pill = (() => {
    const m = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(tokens.pill);
    if (!m) throw new Error(`--pill is not rgba(): ${tokens.pill}`);
    return { c: { r: +m[1] / 255, g: +m[2] / 255, b: +m[3] / 255 }, a: +m[4] };
  })();

  test('panel and HUD text reaches 4.5:1 on the panel and the background', () => {
    for (const name of ['text', 'muted', 'friendly', 'attention', 'intent']) {
      expect(contrast(parseHex(tokens[name]), panel), name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(parseHex(tokens[name]), bg), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('label text reaches 4.5:1 on its pill over any ground the map draws', () => {
    const lit = hex('terrainLit');
    const grounds = [hex('terrainBase'), lit, over(hex('contour'), CONTOUR_ALPHA, lit), hex('road')];
    const inks = [parseHex(tokens.text), hex('attention'), hex('intent'), hex('trackFresh'), hex('truth'), hex('selection')];
    for (const ground of grounds) {
      const behind = over(pill.c, pill.a, ground);
      for (const ink of inks) expect(contrast(ink, behind)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('every symbol colour reaches 3:1 against its halo and the lit terrain (WCAG 1.4.11)', () => {
    const halo = over(bg, HALO_ALPHA, hex('terrainLit'));
    const ramp = [0, 10, 20, STALE_S].map((age) => {
      const c = trackColorInto(new THREE.Color(), age).convertLinearToSRGB();
      return { r: c.r, g: c.g, b: c.b };
    });
    const inks = [hex('friendly'), hex('truth'), hex('intent'), hex('alert'), hex('selection'), ...ramp];
    for (const ink of inks) {
      expect(contrast(ink, halo)).toBeGreaterThanOrEqual(3);
      expect(contrast(ink, hex('terrainLit'))).toBeGreaterThanOrEqual(3);
    }
  });

  test('the map stays below every symbol in luminance', () => {
    expect(contrast(hex('terrainLit'), bg)).toBeLessThan(contrast(hex('road'), bg));
    expect(contrast(hex('road'), bg)).toBeLessThan(contrast(hex('truth'), bg));
  });
});

describe('lines and type (spec §9 rules 7 and 9)', () => {
  test('every line is at least 1.5 px, and no width is written outside lineWidths.ts', () => {
    for (const [name, px] of Object.entries(LINE_PX)) expect(px, name).toBeGreaterThanOrEqual(1.5);
    const stray = sources('.').filter((p) => !p.endsWith('lineWidths.ts') && /linewidth\s*[:=]\s*[\d.]/i.test(read(p)));
    expect(stray).toEqual([]);
  });

  test('one type family, tabular figures, nothing under 12 px', () => {
    const css = read('ui/app.css');
    expect(css.match(/font-family:/g)).toHaveLength(1);
    expect(css).toMatch(/font-family: Inter,/);
    expect(css).toMatch(/font-variant-numeric: tabular-nums/);
    const sizes = [...css.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });
});
```

Create `web/src/scene/areaLines.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { centroid, drapedLoop } from './areaLines';

describe('drapedLoop', () => {
  test('closes the polygon and splits long edges so the line follows the ground', () => {
    const square = [
      { e: 0, n: 0 },
      { e: 100, n: 0 },
      { e: 100, n: 100 },
      { e: 0, n: 100 },
    ];
    // Ground rising 1 m per metre east.
    const segs = drapedLoop(square, 50, 4, (e) => e);
    // Four 100 m edges in 50 m pieces: eight segments of six floats.
    expect(segs.length).toBe(8 * 6);
    // The first segment runs east from (0, 0) to (50, 0), lifted 4 m, in three.js coordinates.
    expect(Array.from(segs.slice(0, 6))).toEqual([0, 4, -0, 50, 54, -0]);
    // The last one closes the loop back at the first vertex.
    expect(Array.from(segs.slice(-3))).toEqual([0, 4, -0]);
  });
});

describe('centroid', () => {
  test('is the vertex mean', () => {
    expect(
      centroid([
        { e: 0, n: 0 },
        { e: 300, n: 0 },
        { e: 0, n: 600 },
      ]),
    ).toEqual({ e: 100, n: 200 });
  });
});
```

In `web/src/scene/palette.test.ts`, replace:
```ts
    expect(staleness(1000)).toBe(1);
  });

  test('fresh tracks are the unknown yellow; stale ones turn amber and dim', () => {
    const c = new THREE.Color();
    expect(trackColorInto(c, 4.9).equals(new THREE.Color(COLORS.trackFresh))).toBe(true);
    const old = trackColorInto(new THREE.Color(), STALE_S);
    const amber = new THREE.Color(COLORS.trackStale);
    // Halfway between amber and the background, channel by channel.
    const bg = new THREE.Color(COLORS.background);
    expect(old.r).toBeCloseTo((amber.r + bg.r) / 2, 6);
    expect(old.g).toBeCloseTo((amber.g + bg.g) / 2, 6);
    // Brightness falls monotonically along the ramp.
    const lum = (age: number) => {
      const x = trackColorInto(new THREE.Color(), age);
      return x.r + x.g + x.b;
```
with:
```ts
    expect(staleness(1000)).toBe(1);
  });

  test('fresh tracks are the unknown yellow and stale ones turn amber, never fading out', () => {
    const c = new THREE.Color();
    expect(trackColorInto(c, 4.9).equals(new THREE.Color(COLORS.trackFresh))).toBe(true);
    expect(trackColorInto(c, STALE_S).equals(new THREE.Color(COLORS.trackStale))).toBe(true);
    // Brightness falls monotonically along the ramp, from yellow to amber.
    const lum = (age: number) => {
      const x = trackColorInto(new THREE.Color(), age);
      return x.r + x.g + x.b;
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd web && npx vitest run src/readability.test.ts src/scene/areaLines.test.ts src/scene/palette.test.ts && cd ..`
Expected: FAIL, 3 of 3 files:
- `readability.test.ts` cannot load: `Cannot find module './scene/lineWidths'`;
- `areaLines.test.ts` cannot load: `Cannot find module './areaLines'`;
- `fresh tracks are the unknown yellow and stale ones turn amber, never fading out` fails with `expected false to be true`: the M1b ramp fades stale tracks toward the background.

- [ ] **Step 3: Write the tokens, the widths and the restyled layers**

In `web/playwright.config.ts`, replace:
```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // Performance runs are opt-in: PERF=1 npx playwright test --grep @perf --headed
  grepInvert: process.env.PERF ? undefined : /@perf/,
  use: { baseURL: 'http://localhost:5190' },
  webServer: { command: 'npm run preview', url: 'http://localhost:5190', reuseExistingServer: !process.env.CI, timeout: 60_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
```
with:
```ts
import { defineConfig, devices } from '@playwright/test';

/** Opt-in suites, each run only when its variable is set, e.g. `PERF=1 npx playwright test --grep @perf --headed`. */
const OPT_IN: Record<string, string | undefined> = {
  '@perf': process.env.PERF,
  '@capture': process.env.CAPTURE,
  '@readability': process.env.READABILITY,
};
const skipped = Object.keys(OPT_IN).filter((tag) => !OPT_IN[tag]);

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  grepInvert: skipped.length > 0 ? new RegExp(skipped.join('|')) : undefined,
  use: { baseURL: 'http://localhost:5190' },
  webServer: { command: 'npm run preview', url: 'http://localhost:5190', reuseExistingServer: !process.env.CI, timeout: 60_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
```

Create `web/src/scene/Areas.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { MissionArea, SessionInfo } from '../transport/types';
import { drapedLoop } from './areaLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { type WideLines, disposeWideLines, showWideLines, wideLines } from './wideLines';

/**
 * Area outlines run straight between their vertices, this far above the ground at each vertex, m,
 * and draw over the terrain: an overlay, not a fence. Joining many short translucent pieces would
 * stipple the line where their ends overlap.
 */
const LIFT_M = 8;

/** A priority-2 area differs from a priority-1 area by chroma, not hue (design direction §4). */
export function areaStyle(priority: number): { widthPx: number; opacity: number } {
  return priority >= 2
    ? { widthPx: LINE_PX.areaHighOutline, opacity: 0.55 }
    : { widthPx: LINE_PX.areaOutline, opacity: 0.35 };
}

function outline(area: MissionArea, session: SessionInfo): WideLines {
  const { header, heights } = session.terrain;
  const segs = drapedLoop(area.polygon, Infinity, LIFT_M, (e, n) => heightAt(header, heights, e, n));
  const style = areaStyle(area.priority);
  const w = wideLines(segs.length / 6, { color: COLORS.intent, renderOrder: 3, depthTest: false, ...style });
  w.positions.set(segs);
  w.geometry.setPositions(w.positions);
  return w;
}

/** The scenario's mission areas (spec §5.5), draped on the terrain in the intent colour. */
export function Areas({ session }: { session: SessionInfo }) {
  const lines = useMemo(() => (session.scenario.areas ?? []).map((a) => outline(a, session)), [session]);
  useEffect(() => () => lines.forEach(disposeWideLines), [lines]);
  useFrame((state) => {
    for (const w of lines) showWideLines(w, w.capacity, state.size.width, state.size.height);
  });
  return (
    <>
      {lines.map((w, i) => (
        <primitive key={i} object={w.line} />
      ))}
    </>
  );
}
```

In `web/src/scene/GroundStation.tsx`, after:
```tsx
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
```
insert:
```tsx
import { COLORS } from './palette';
```

In `web/src/scene/GroundStation.tsx`, replace:
```tsx
  return (
    <mesh position={[e, u + 20, -n]}>
      <cylinderGeometry args={[18, 18, 40, 16]} />
      <meshBasicMaterial color="#9ad1ff" />
    </mesh>
  );
}
```
with:
```tsx
  return (
    <mesh position={[e, u + 20, -n]}>
      <cylinderGeometry args={[18, 18, 40, 16]} />
      <meshBasicMaterial color={COLORS.friendly} />
    </mesh>
  );
}
```

Replace the contents of `web/src/scene/Links.tsx` with:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useStore } from '../state/store';
import { DRONE_STRIDE, HEADING_OFFSET, TRACK_STRIDE, alphaAt, interpolateInto, interpolateTracksInto } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { LINE_PX } from './lineWidths';
import { type LinkCounts, linkSegmentsInto } from './linkSegments';
import { COLORS } from './palette';
import { LIFT_M, MAX_TRACKS } from './Tracks';
import { disposeWideLines, showWideLines, wideLines } from './wideLines';

/** Most links drawn per kind: one per drone. */
export const MAX_LINKS = 128;

/**
 * Custody links (spec §7.2): a line from each custodian drone to the operator track it holds.
 * While a custodian hands its slot over (make-before-break), its link stays, dimmer, beside the
 * new custodian's.
 */
export function Links({ session }: { session: SessionInfo }) {
  const scratch = useMemo(
    () => ({
      custody: wideLines(MAX_LINKS, {
        color: COLORS.friendly,
        widthPx: LINE_PX.link,
        opacity: 0.85,
        renderOrder: 9,
        depthTest: false,
      }),
      handover: wideLines(MAX_LINKS, {
        color: COLORS.friendly,
        widthPx: LINE_PX.link,
        opacity: 0.4,
        renderOrder: 9,
        depthTest: false,
      }),
      drones: new Float32Array(session.drones * DRONE_STRIDE),
      tracks: new Float32Array(MAX_TRACKS * TRACK_STRIDE),
      counts: { custody: 0, handover: 0 } as LinkCounts,
    }),
    [session.drones],
  );
  useEffect(
    () => () => {
      disposeWideLines(scratch.custody);
      disposeWideLines(scratch.handover);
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
    showWideLines(scratch.custody, c.custody, width, height);
    showWideLines(scratch.handover, c.handover, width, height);
  });

  return (
    <>
      <primitive object={scratch.custody.line} />
      <primitive object={scratch.handover.line} />
    </>
  );
}
```

Replace the contents of `web/src/scene/Roads.tsx` with:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { disposeWideLines, showWideLines, wideLines } from './wideLines';

/** Roads float this far above the terrain under them, m, clear of the coarser rendered mesh. */
const LIFT_M = 8;

/** The public road graph: structure, 1.5 px grey, below every symbol. */
export function Roads({ session }: { session: SessionInfo }) {
  const lines = useMemo(() => {
    const { header, heights } = session.terrain;
    const count = session.roads.edges.reduce((k, edge) => k + Math.max(0, edge.points.length - 1), 0);
    const w = wideLines(count, {
      color: COLORS.road,
      widthPx: LINE_PX.road,
      opacity: 0.7,
      renderOrder: 2,
      depthTest: true,
    });
    let o = 0;
    for (const edge of session.roads.edges) {
      for (let i = 0; i + 1 < edge.points.length; i++) {
        for (const [e, n] of [edge.points[i], edge.points[i + 1]]) {
          w.positions.set([e, heightAt(header, heights, e, n) + LIFT_M, -n], o);
          o += 3;
        }
      }
    }
    w.geometry.setPositions(w.positions);
    return w;
  }, [session]);
  useEffect(() => () => disposeWideLines(lines), [lines]);
  useFrame((state) => showWideLines(lines, lines.capacity, state.size.width, state.size.height));
  return <primitive object={lines.line} />;
}
```

In `web/src/scene/Scene.tsx`, after:
```tsx
import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import type { SessionInfo } from '../transport/types';
```
insert:
```tsx
import { Areas } from './Areas';
```

In `web/src/scene/Scene.tsx`, after:
```tsx
      <color attach="background" args={[COLORS.background]} />
      <Terrain session={session} />
      <Roads session={session} />
```
insert:
```tsx
      <Areas session={session} />
```

Create `web/src/scene/areaLines.ts`:
```ts
import type { Vec2 } from '../transport/types';

/**
 * A closed polygon as line segments draped on the terrain, in three.js coordinates
 * (x = e, y = u, z = −n): each edge is split into pieces at most `stepM` long so the line follows
 * the ground, lifted `liftM` above `height(e, n)`. Returns six floats per segment.
 */
export function drapedLoop(polygon: Vec2[], stepM: number, liftM: number, height: (e: number, n: number) => number): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const pieces = Math.max(1, Math.ceil(Math.hypot(b.e - a.e, b.n - a.n) / stepM));
    for (let k = 0; k < pieces; k++) {
      for (const t of [k / pieces, (k + 1) / pieces]) {
        const e = a.e + (b.e - a.e) * t;
        const n = a.n + (b.n - a.n) * t;
        out.push(e, height(e, n) + liftM, -n);
      }
    }
  }
  return new Float32Array(out);
}

/** The vertex mean of a polygon: where its label goes. */
export function centroid(polygon: Vec2[]): Vec2 {
  let e = 0;
  let n = 0;
  for (const p of polygon) {
    e += p.e;
    n += p.n;
  }
  return { e: e / polygon.length, n: n / polygon.length };
}
```

Create `web/src/scene/lineWidths.ts`:
```ts
/**
 * Every screen-space line width in the scene and the label layer, px. Spec §9 rule 9: lines must
 * survive video, so none is under 1.5 px; `readability.test.ts` checks every value and that no
 * line width is written anywhere else.
 */
export const LINE_PX = {
  road: 1.5,
  link: 2,
  areaOutline: 1.5,
  areaHighOutline: 2,
  tileEdge: 1.5,
  ellipse: 1.5,
  velocity: 1.5,
  stalk: 1.5,
  footprint: 1.5,
  errorLine: 1.5,
  labelLeader: 1.5,
  drawEdge: 1.5,
} as const;
```

Replace the contents of `web/src/scene/palette.ts` with:
```ts
import * as THREE from 'three';

/**
 * Colours carry meaning and are defined once (spec §9 rule 1). This file and `ui/app.css`'s
 * `:root` are the only places a colour is written; `readability.test.ts` enforces it and checks
 * the two agree.
 */
export const COLORS = {
  /** Own drones, their custody links and the ground station: friendly. */
  friendly: '#4da3ff',
  /** A fresh operator track: a ground vehicle of unknown affiliation. */
  trackFresh: '#e8c547',
  /** The same track at the end of the staleness ramp. */
  trackStale: '#f0902a',
  /** Needs the operator: an unheld track, a short custody figure, a handover that timed out. */
  attention: '#f0902a',
  /** A track dropped: the only red, on the stage and the timeline. */
  alert: '#ff5d3a',
  /** The selection ring, the selected label and operator inputs on the timeline. */
  selection: '#ffffff',
  /** Mission areas and the operator's watch areas: intent, not an affiliation. */
  intent: '#a8c4e0',
  /** Roads: structure, below every symbol. */
  road: '#6e7681',
  /** True vehicle positions: the evaluator's view, deliberately neutral. */
  truth: '#8a939e',
  /** The stage background, and the halo every symbol carries. */
  background: '#0b0f14',
  /** Terrain in shadow and in full light: the map sits below every symbol in luminance. */
  terrainBase: '#161d25',
  terrainLit: '#38424d',
  /** Contour lines, drawn at `CONTOUR_ALPHA`. */
  contour: '#7f8c99',
} as const;

export type ColorName = keyof typeof COLORS;

/** Opacity multiplier for entities outside the selection's related set (spec §9 rule 6). */
export const DIM = 0.4;
/** Contour lines blend into the terrain at this weight. */
export const CONTOUR_ALPHA = 0.22;
/** Symbol halos are the background at this opacity. */
export const HALO_ALPHA = 0.85;

/** The one staleness ramp (spec §7.2): fresh under 5 s, fully amber at 30 s, when the ground station drops the track. */
export const FRESH_S = 5;
export const STALE_S = 30;

/** 0 while fresh, rising linearly to 1 at `STALE_S`. */
export function staleness(ageS: number): number {
  return Math.min(1, Math.max(0, (ageS - FRESH_S) / (STALE_S - FRESH_S)));
}

const fresh = new THREE.Color(COLORS.trackFresh);
const stale = new THREE.Color(COLORS.trackStale);

/** A track's colour at `ageS` into `out`: the unknown yellow turning amber along the ramp. */
export function trackColorInto(out: THREE.Color, ageS: number): THREE.Color {
  return out.lerpColors(fresh, stale, staleness(ageS));
}
```

In `web/src/scene/terrainMaterial.ts`, replace:
```ts
import * as THREE from 'three';

/** Dark tactical terrain: hillshade from the surface normal plus contour lines every `interval` meters. */
export function terrainMaterial(interval = 50): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLight: { value: new THREE.Vector3(-0.5, 0.8, 0.35).normalize() },
      uInterval: { value: interval },
      uBase: { value: new THREE.Color('#1b232c') },
      uLit: { value: new THREE.Color('#56616c') },
      uContour: { value: new THREE.Color('#8a98a6') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
```
with:
```ts
import * as THREE from 'three';
import { COLORS, CONTOUR_ALPHA } from './palette';

/**
 * Dark tactical terrain: hillshade from the surface normal plus contour lines every `interval`
 * meters. Relief comes through light, not hue (spec §9 rule 1), and the lit side stays below
 * every symbol in luminance.
 */
export function terrainMaterial(interval = 50): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLight: { value: new THREE.Vector3(-0.5, 0.8, 0.35).normalize() },
      uInterval: { value: interval },
      uBase: { value: new THREE.Color(COLORS.terrainBase) },
      uLit: { value: new THREE.Color(COLORS.terrainLit) },
      uContour: { value: new THREE.Color(COLORS.contour) },
      uContourAlpha: { value: CONTOUR_ALPHA },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
```

In `web/src/scene/terrainMaterial.ts`, after:
```ts
      uniform vec3 uBase;
      uniform vec3 uLit;
      uniform vec3 uContour;
```
insert:
```ts
      uniform float uContourAlpha;
```

In `web/src/scene/terrainMaterial.ts`, replace:
```ts
        vec3 color = mix(uBase, uLit, shade);
        float f = vHeight / uInterval;
        float line = 1.0 - smoothstep(0.0, 1.5 * fwidth(f), abs(fract(f - 0.5) - 0.5));
        gl_FragColor = vec4(mix(color, uContour, line * 0.35), 1.0);
        #include <colorspace_fragment>
      }`,
  });
```
with:
```ts
        vec3 color = mix(uBase, uLit, shade);
        float f = vHeight / uInterval;
        float line = 1.0 - smoothstep(0.0, 1.5 * fwidth(f), abs(fract(f - 0.5) - 0.5));
        gl_FragColor = vec4(mix(color, uContour, line * uContourAlpha), 1.0);
        #include <colorspace_fragment>
      }`,
  });
```

Create `web/src/scene/wideLines.ts`:
```ts
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';

/**
 * Screen-space line segments of a fixed pixel width (WebGL ignores widths above 1 px), with a
 * preallocated position buffer of `capacity` segments, six floats each, so a frame loop can
 * rewrite them without allocating.
 */
export interface WideLines {
  line: LineSegments2;
  geometry: LineSegmentsGeometry;
  material: LineMaterial;
  positions: Float32Array;
  capacity: number;
}

export interface WideLineStyle {
  color: string;
  widthPx: number;
  opacity: number;
  renderOrder: number;
  /** Hidden behind terrain when true (roads, areas); drawn over everything when false. */
  depthTest: boolean;
}

export function wideLines(capacity: number, style: WideLineStyle): WideLines {
  const positions = new Float32Array(Math.max(1, capacity) * 6);
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(positions);
  const material = new LineMaterial({
    color: style.color,
    linewidth: style.widthPx,
    transparent: true,
    opacity: style.opacity,
    depthTest: style.depthTest,
    depthWrite: false,
    // Pulled toward the camera in depth, so a line draped on the terrain never sinks into the
    // coarser rendered mesh.
    polygonOffset: style.depthTest,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -16,
  });
  const line = new LineSegments2(geometry, material);
  line.frustumCulled = false;
  line.renderOrder = style.renderOrder;
  geometry.instanceCount = 0;
  return { line, geometry, material, positions, capacity };
}

/** Show the first `count` segments of `positions`, for a canvas `width × height` px. */
export function showWideLines(w: WideLines, count: number, width: number, height: number): void {
  w.geometry.instanceCount = Math.min(count, w.capacity);
  const start = w.geometry.getAttribute('instanceStart') as unknown as { data: { needsUpdate: boolean } };
  start.data.needsUpdate = true;
  w.material.resolution.set(width, height);
}

export function disposeWideLines(w: WideLines): void {
  w.geometry.dispose();
  w.material.dispose();
}
```

Replace the contents of `web/src/ui/app.css` with:
```css
:root {
  color-scheme: dark;
  --bg: #0b0f14;
  --panel: #121922;
  --text: #d7dee6;
  --muted: #8593a1;
  --line: #243140;
  --friendly: #4da3ff;
  --attention: #f0902a;
  --alert: #ff5d3a;
  --selection: #ffffff;
  --intent: #a8c4e0;
  --truth: #8a939e;
  --pill: rgba(11, 15, 20, 0.78);
  font-family: Inter, system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 13px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}
* { box-sizing: border-box; }
html, body, #root { height: 100%; margin: 0; background: var(--bg); color: var(--text); }
button, input, select { font: inherit; color: inherit; }
.app { display: grid; grid-template-rows: 44px minmax(0, 1fr) 56px; height: 100%; }
.hud { display: flex; gap: 24px; align-items: center; padding: 0 16px; background: var(--panel); border-bottom: 1px solid var(--line); }
.hud .brand { letter-spacing: 0.18em; font-weight: 600; }
.hud .clock { font-size: 15px; }
.scene { width: 100%; height: 100%; }
.timeline { display: flex; gap: 16px; align-items: center; padding: 0 16px; background: var(--panel); border-top: 1px solid var(--line); }
.timeline input[type='range'] { flex: 1; }
.timeline button, .timeline select { background: var(--bg); border: 1px solid var(--line); border-radius: 4px; padding: 4px 8px; }
.loading, .error { display: grid; place-items: center; height: 100%; padding: 24px; color: var(--muted); }
.error { color: var(--attention); }
```

Create `web/src/ui/contrast.ts`:
```ts
/** WCAG 2.x colour contrast, for the readability checks (spec §9 rule 7). */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** `#rrggbb` as channels in [0, 1]. */
export function parseHex(hex: string): Rgb {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`not a #rrggbb colour: ${hex}`);
  return { r: parseInt(m[1], 16) / 255, g: parseInt(m[2], 16) / 255, b: parseInt(m[3], 16) / 255 };
}

/** `fg` at opacity `alpha` composited over the opaque `bg`. */
export function over(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
  };
}

/** Relative luminance (WCAG 2.x). */
export function luminance(c: Rgb): number {
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** The contrast ratio of two colours, from 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
```

In `.gitignore`, after:
```
/web/src/wasm/pkg/
/crates/skein-wasm/pkg-node/
/web/test-results/
```
insert:
```
/web/captures/
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd web && npx vitest run && cd ..`
Expected: PASS, including the `readability.test.ts` suites `colour discipline (spec §9 rule 1)`, `contrast (spec §9 rule 7, WCAG 2.x AA)` and `lines and type (spec §9 rules 7 and 9)`; `drapedLoop` and `centroid`; and the updated staleness-ramp test.

- [ ] **Step 5: Run the web checks and capture the screenshots**

```bash
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
CAPTURE=1 npx playwright test --grep @capture && ls captures/m1c && cd ..
```

Expected: all pass; `captures/m1c` holds `valley-watch-3100.png`: dark terrain with light relief, grey roads, the five mission areas as pale-blue outlines (the priority-2 ones heavier), and M1b's drones, vehicles and links still drawn as before. Attach the screenshot path to the task report.

- [ ] **Step 6: Commit**

```bash
git add web/playwright.config.ts web/src/scene/Areas.tsx web/src/scene/GroundStation.tsx \
  web/src/scene/Links.tsx web/src/scene/Roads.tsx web/src/scene/Scene.tsx \
  web/src/scene/areaLines.ts web/src/scene/lineWidths.ts web/src/scene/palette.ts \
  web/src/scene/terrainMaterial.ts web/src/scene/wideLines.ts web/src/ui/app.css \
  web/src/ui/contrast.ts web/e2e/capture.spec.ts web/src/readability.test.ts \
  web/src/scene/areaLines.test.ts web/src/scene/palette.test.ts .gitignore
git commit -m "feat(web): palette tokens, readability checks and the restyled map"
```

---


### Task 9: The tactical map camera, the 3D toggle and the stage chrome

**Files:**
- Modify: `web/src/App.tsx`
- Create: `web/src/scene/CameraRig.tsx`
- Modify: `web/src/scene/Scene.tsx`
- Create: `web/src/scene/TileEdge.tsx`
- Create: `web/src/scene/cameraMath.ts`
- Modify: `web/src/scene/palette.ts`
- Modify: `web/src/state/store.ts`
- Create: `web/src/ui/StageChrome.tsx`
- Modify: `web/src/ui/app.css`
- Create: `web/src/ui/keys.ts`
- Modify: `web/e2e/capture.spec.ts`
- Modify: `web/src/readability.test.ts`
- Create: `web/src/scene/cameraMath.test.ts`

**Interfaces:**
- Consumes: Task 8's tokens and `wideLines`; M0's `tileCenter(header, heights)` and the r3f `Canvas`; three's bundled `MapControls` and `OrbitControls` (`three/examples/jsm/controls`).
- Produces:
  - `web/src/scene/cameraMath.ts` (pure): `FOV_DEG`, `MAP_MARGIN_PX`, `MAP_MAX_TILT` (30°), `TILT_3D` (35° of elevation), `TOP_DOWN`; `Pose { target, distance, polar, azimuth }` and `newPose()`; `fitZoom`, `distanceForMpp`, `mppAtDistance`; `positionInto(out, pose)` and `lerpPoseInto(out, a, b, t)`, which write into `out`; `easeOutQuart`, `easeInOutCubic`; `scaleBar(mpp) -> { meters, px }`.
  - `web/src/scene/CameraRig.tsx`: one orthographic map camera and one perspective camera on one renderer; the exported `view` singleton `{ mode, mpp, azimuth, camera, width, height }`, rewritten every frame for the DOM overlays (never React state).
  - `web/src/scene/TileEdge.tsx`: the tile's boundary as a 1.5 px line.
  - `web/src/ui/StageChrome.tsx`: a compass that turns with the view, a scale bar (exact on the map; "at focus" in 3D) and the `Map · 3D` switch.
  - `web/src/ui/keys.ts`: `Shortcut`, `shortcuts()` and `useShortcuts()`: `M` for the map and `P` for 3D. Later tasks add their keys here, and Task 14's `?` overlay lists them.
  - `useStore`: `viewMode: 'map' | '3d'` (default `'map'`) and `setViewMode`. `COLORS.edge` (the `--line` token).

Spec §7.2 and §9 rule 3 make the tactical map the default operating view, with 3D perspective one keypress away.

**The two cameras.**
- **The map** is an orthographic camera looking straight down, north up. The default framing fits the whole tile with a 24 px margin. Left-drag pans, the wheel zooms about the cursor, and right-drag tilts it up to 30° or turns it. Its zoom is pixels per metre, so the scale bar is exact and the label tiers of Task 11 read metres per pixel directly.
- **3D** is a perspective camera at 35° of elevation, the same view tilted.

**The transition.** A switch starts where the other camera stands, so it reads as one move:
- map → 3D is a 500 ms arrival (ease-out-quart);
- 3D → map is a 350 ms return (ease-in-out) to straight down, then a cut to the orthographic camera matched at the target, which is invisible;
- with reduced motion, both are cuts.

The transition runs every frame, so `lerpPoseInto` and `positionInto` write into poses allocated once. The compass and the scale bar follow `view` by writing to the DOM directly, only when the value changed.

- [ ] **Step 1: Write the failing tests**

In `web/e2e/capture.spec.ts`, after:
```ts
  mkdirSync(OUT, { recursive: true });
  await openAt(page, 3100);
  await page.screenshot({ path: `${OUT}/valley-watch-3100.png` });
```
insert:
```ts
  // 3D perspective, one keypress away (spec §9 rule 3).
  await page.keyboard.press('p');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-3d.png` });
```

In `web/src/readability.test.ts`, after:
```ts
    const { tokens } = cssTokens();
    const pairs: [string, keyof typeof COLORS][] = [
      ['bg', 'background'],
```
insert:
```ts
      ['line', 'edge'],
```

Create `web/src/scene/cameraMath.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import {
  TOP_DOWN,
  distanceForMpp,
  easeInOutCubic,
  easeOutQuart,
  fitZoom,
  lerpPoseInto,
  mppAtDistance,
  newPose,
  positionInto,
  scaleBar,
} from './cameraMath';

describe('the tactical map', () => {
  test('frames the whole tile with a 24 px margin', () => {
    // A 10,230 m tile in a 1,280 × 700 px stage: the height limits, (700 − 48) / 10,230 px per m.
    expect(fitZoom(10230, 1280, 700)).toBeCloseTo(652 / 10230, 12);
    expect(fitZoom(10230, 600, 900)).toBeCloseTo(552 / 10230, 12);
  });

  test('matches a perspective camera at the target, so the cut between them is invisible', () => {
    const d = distanceForMpp(13, 800);
    expect(mppAtDistance(d, 800)).toBeCloseTo(13, 9);
    // 45° field of view: the visible height at the target is 2 d tan 22.5°.
    expect(2 * d * Math.tan(Math.PI / 8)).toBeCloseTo(13 * 800, 6);
  });

  test('looks north from straight above', () => {
    const [x, y, z] = positionInto([0, 0, 0], { target: [100, 50, -200], distance: 1000, polar: TOP_DOWN, azimuth: 0 });
    expect(x).toBeCloseTo(100, 6);
    expect(y).toBeCloseTo(1050, 4);
    // A hair south of the target (three.js +z is south), so the screen's up is north.
    expect(z).toBeGreaterThan(-200);
    expect(z).toBeLessThan(-199.8);
  });
});

describe('the transition', () => {
  const a = { target: [0, 0, 0] as [number, number, number], distance: 1000, polar: 0.1, azimuth: 3.0 };
  const b = { target: [100, 0, -50] as [number, number, number], distance: 4000, polar: 0.96, azimuth: -3.0 };

  test('starts and ends on the two poses, written into the pose given', () => {
    const out = newPose();
    const target = out.target;
    expect(lerpPoseInto(out, a, b, 0)).toBe(out);
    expect(out).toEqual(a);
    expect(out.target).toBe(target);
    const end = lerpPoseInto(newPose(), a, b, 1);
    expect(end.target).toEqual(b.target);
    expect(end.distance).toBeCloseTo(b.distance, 9);
    expect(end.polar).toBeCloseTo(b.polar, 12);
    expect(Math.cos(end.azimuth)).toBeCloseTo(Math.cos(b.azimuth), 12);
  });

  test('moves the distance geometrically and turns the short way round', () => {
    const mid = lerpPoseInto(newPose(), a, b, 0.5);
    expect(mid.distance).toBeCloseTo(2000, 9);
    // From 3.0 to −3.0 rad the short way crosses ±π, not zero.
    expect(Math.abs(mid.azimuth)).toBeGreaterThan(3.1);
  });

  test('eases from rest to rest', () => {
    for (const ease of [easeOutQuart, easeInOutCubic]) {
      expect(ease(0)).toBe(0);
      expect(ease(1)).toBe(1);
      expect(ease(0.5)).toBeGreaterThan(0.4);
    }
    // An arrival covers most of the way early.
    expect(easeOutQuart(0.25)).toBeGreaterThan(0.6);
  });
});

describe('the scale bar', () => {
  test('picks a round length between 60 and 160 px', () => {
    expect(scaleBar(13)).toEqual({ meters: 1000, px: 1000 / 13 });
    expect(scaleBar(4)).toEqual({ meters: 250, px: 62.5 });
    for (const mpp of [0.5, 2, 7, 13, 30, 60]) {
      const { px } = scaleBar(mpp);
      expect(px).toBeGreaterThanOrEqual(60);
      expect(px).toBeLessThanOrEqual(160);
    }
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd web && npx vitest run src/scene/cameraMath.test.ts src/readability.test.ts && cd ..`
Expected: FAIL, 2 of 2 files:
- `cameraMath.test.ts` cannot load: `Cannot find module './cameraMath'`;
- `the CSS tokens agree with the palette` fails with `line: expected '#243140' to be undefined`: `app.css`'s `--line` has no palette token yet.

- [ ] **Step 3: Build the camera rig, the chrome and the keys**

In `web/src/App.tsx`, after:
```tsx
import { useStore } from './state/store';
import { WorkerTransport } from './transport/workerTransport';
import { Hud } from './ui/Hud';
```
insert:
```tsx
import { useShortcuts } from './ui/keys';
```

In `web/src/App.tsx`, after:
```tsx
export function App() {
  const session = useStore((s) => s.session);
  const error = useStore((s) => s.error);
```
insert:
```tsx
  useShortcuts();
```

Create `web/src/scene/CameraRig.tsx`:
```tsx
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { type ViewMode, useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import {
  FOV_DEG,
  MAP_MAX_TILT,
  type Pose,
  TILT_3D,
  TOP_DOWN,
  distanceForMpp,
  easeInOutCubic,
  easeOutQuart,
  fitZoom,
  lerpPoseInto,
  mppAtDistance,
  newPose,
  positionInto,
} from './cameraMath';
import { tileCenter } from './coords';

/** The orthographic camera stands this far above the map, m: far above any terrain. */
const MAP_HEIGHT_M = 30_000;
/** Map → 3D is an arrival; 3D → map a soft return (design direction §8). */
const TO_3D_MS = 500;
const TO_MAP_MS = 350;

/** What the camera shows, published every frame for the DOM overlays. Never React state. */
export const view = {
  mode: 'map' as ViewMode,
  /** Metres per CSS pixel at the focus: exact on the map, at the orbit target in 3D. */
  mpp: 10,
  /** Heading of the view, radians clockwise from north. */
  azimuth: 0,
  camera: null as THREE.Camera | null,
  width: 1,
  height: 1,
};

interface Transition {
  from: Pose;
  to: Pose;
  start: number;
  ms: number;
  ease: (t: number) => number;
  end: ViewMode;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

const at: [number, number, number] = [0, 0, 0];

/** Stand `camera` at `pose`, looking at its target; allocates nothing, so a transition can call it every frame. */
function place(camera: THREE.Camera, pose: Pose): void {
  positionInto(at, pose);
  camera.position.set(at[0], at[1], at[2]);
  camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
}

/**
 * The two camera modes of spec §7.2 on one renderer. The tactical map (default) is an orthographic
 * camera looking straight down, north up: left-drag pans, the wheel zooms about the cursor,
 * right-drag tilts it up to 30° or turns it. 3D perspective (P) tilts the same view to 35° of
 * elevation; M returns. Each switch starts where the other camera stands, so it reads as one move.
 */
export function CameraRig({ session }: { session: SessionInfo }) {
  const mode = useStore((s) => s.viewMode);
  const gl = useThree((s) => s.gl);
  const set = useThree((s) => s.set);
  const size = useThree((s) => s.size);
  const rig = useMemo(
    () => ({
      ortho: new THREE.OrthographicCamera(-1, 1, 1, -1, 100, 2 * MAP_HEIGHT_M),
      persp: new THREE.PerspectiveCamera(FOV_DEG, 1, 10, 200_000),
      map: null as MapControls | null,
      orbit: null as OrbitControls | null,
      transition: null as Transition | null,
      shown: null as ViewMode | null,
      /** The pose between the two during a transition, rewritten every frame. */
      moving: newPose(),
    }),
    [],
  );
  const tile = useMemo(() => {
    const { header, heights } = session.terrain;
    return { center: tileCenter(header, heights), size: (header.cols - 1) * header.cell_m };
  }, [session]);

  useEffect(() => {
    const map = new MapControls(rig.ortho, gl.domElement);
    map.minPolarAngle = 0;
    map.maxPolarAngle = MAP_MAX_TILT;
    map.zoomToCursor = true;
    map.enableDamping = false;
    const orbit = new OrbitControls(rig.persp, gl.domElement);
    orbit.maxPolarAngle = Math.PI * 0.48;
    orbit.enableDamping = false;
    orbit.enabled = false;
    rig.map = map;
    rig.orbit = orbit;
    return () => {
      map.dispose();
      orbit.dispose();
    };
  }, [gl, rig]);

  // The frustum follows the stage size: the orthographic one in CSS pixels, so zoom is px per m.
  useEffect(() => {
    const { ortho, persp } = rig;
    ortho.left = -size.width / 2;
    ortho.right = size.width / 2;
    ortho.top = size.height / 2;
    ortho.bottom = -size.height / 2;
    ortho.updateProjectionMatrix();
    persp.aspect = size.width / Math.max(1, size.height);
    persp.updateProjectionMatrix();
  }, [rig, size]);

  useFrame(() => {
    const { ortho, persp, map, orbit } = rig;
    if (!map || !orbit || size.width === 0) return;
    const h = size.height;
    if (rig.shown === null) {
      // First frame: the whole tile, north up.
      map.target.set(...tile.center);
      ortho.zoom = fitZoom(tile.size, size.width, h);
      ortho.updateProjectionMatrix();
      place(ortho, { target: tile.center, distance: MAP_HEIGHT_M, polar: TOP_DOWN, azimuth: 0 });
      map.update();
      set({ camera: ortho });
      rig.shown = 'map';
    }
    if (rig.shown !== mode && !rig.transition) {
      const ms = reducedMotion() ? 0 : mode === '3d' ? TO_3D_MS : TO_MAP_MS;
      if (mode === '3d') {
        const from: Pose = {
          target: map.target.toArray() as Pose['target'],
          distance: distanceForMpp(1 / ortho.zoom, h),
          polar: map.getPolarAngle(),
          azimuth: map.getAzimuthalAngle(),
        };
        map.enabled = false;
        place(persp, from);
        set({ camera: persp });
        rig.transition = { from, to: { ...from, polar: TILT_3D }, start: performance.now(), ms, ease: easeOutQuart, end: '3d' };
      } else {
        const from: Pose = {
          target: orbit.target.toArray() as Pose['target'],
          distance: orbit.getDistance(),
          polar: orbit.getPolarAngle(),
          azimuth: orbit.getAzimuthalAngle(),
        };
        orbit.enabled = false;
        rig.transition = { from, to: { ...from, polar: TOP_DOWN }, start: performance.now(), ms, ease: easeInOutCubic, end: 'map' };
      }
    }
    const tr = rig.transition;
    const moving = rig.moving;
    if (tr) {
      const t = tr.ms === 0 ? 1 : Math.min(1, (performance.now() - tr.start) / tr.ms);
      lerpPoseInto(moving, tr.from, tr.to, tr.ease(t));
      place(persp, moving);
      if (t === 1) {
        rig.transition = null;
        rig.shown = tr.end;
        if (tr.end === '3d') {
          orbit.target.set(...tr.to.target);
          orbit.update();
          orbit.enabled = true;
        } else {
          // Cut to the map camera where the perspective one arrived: same target, heading and scale.
          map.target.set(...tr.to.target);
          ortho.zoom = 1 / mppAtDistance(tr.to.distance, h);
          ortho.updateProjectionMatrix();
          place(ortho, { ...tr.to, distance: MAP_HEIGHT_M });
          map.update();
          map.enabled = true;
          set({ camera: ortho });
        }
      }
    } else if (rig.shown === 'map') {
      map.update();
    } else {
      orbit.update();
    }
    const onMap = rig.shown === 'map' && !rig.transition;
    view.mode = rig.shown ?? 'map';
    if (rig.transition) {
      view.mpp = mppAtDistance(moving.distance, h);
      view.azimuth = moving.azimuth;
    } else if (onMap) {
      view.mpp = 1 / ortho.zoom;
      view.azimuth = map.getAzimuthalAngle();
    } else {
      view.mpp = mppAtDistance(orbit.getDistance(), h);
      view.azimuth = orbit.getAzimuthalAngle();
    }
    view.camera = onMap ? ortho : persp;
    view.width = size.width;
    view.height = h;
  }, -1);

  return null;
}
```

Replace the contents of `web/src/scene/Scene.tsx` with:
```tsx
import { Canvas } from '@react-three/fiber';
import type { SessionInfo } from '../transport/types';
import { StageChrome } from '../ui/StageChrome';
import { Areas } from './Areas';
import { CameraRig } from './CameraRig';
import { Drones } from './Drones';
import { GroundStation } from './GroundStation';
import { Links } from './Links';
import { Roads } from './Roads';
import { Terrain } from './Terrain';
import { TileEdge } from './TileEdge';
import { Tracks } from './Tracks';
import { Vehicles } from './Vehicles';

/** The stage: the tactical map on real terrain, and its instruments. */
export function Scene({ session }: { session: SessionInfo }) {
  return (
    <div className="stage">
      <Canvas className="scene" dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
        <CameraRig session={session} />
        <Terrain session={session} />
        <Roads session={session} />
        <Areas session={session} />
        <TileEdge session={session} />
        <GroundStation session={session} />
        <Vehicles session={session} />
        <Tracks />
        <Links session={session} />
        <Drones session={session} />
      </Canvas>
      <StageChrome />
    </div>
  );
}
```

Create `web/src/scene/TileEdge.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { SessionInfo } from '../transport/types';
import { drapedLoop } from './areaLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { disposeWideLines, showWideLines, wideLines } from './wideLines';

/** The edge of the terrain tile: where the simulated world ends. */
export function TileEdge({ session }: { session: SessionInfo }) {
  const lines = useMemo(() => {
    const { header, heights } = session.terrain;
    const w = (header.cols - 1) * header.cell_m;
    const d = (header.rows - 1) * header.cell_m;
    const corners = [
      { e: 0, n: 0 },
      { e: w, n: 0 },
      { e: w, n: d },
      { e: 0, n: d },
    ];
    const segs = drapedLoop(corners, 100, 8, (e, n) => heightAt(header, heights, e, n));
    const lines = wideLines(segs.length / 6, {
      color: COLORS.edge,
      widthPx: LINE_PX.tileEdge,
      opacity: 1,
      renderOrder: 2,
      depthTest: true,
    });
    lines.positions.set(segs);
    lines.geometry.setPositions(lines.positions);
    return lines;
  }, [session]);
  useEffect(() => () => disposeWideLines(lines), [lines]);
  useFrame((state) => showWideLines(lines, lines.capacity, state.size.width, state.size.height));
  return <primitive object={lines.line} />;
}
```

Create `web/src/scene/cameraMath.ts`:
```ts
/**
 * Camera arithmetic for the two view modes (spec §7.2): the tactical map, an orthographic camera
 * looking down (tilted at most 30°), and 3D perspective. Pure functions, so the transition and the
 * map scale are unit-tested; the two a transition calls every frame write into their `out`
 * argument instead of allocating.
 */

/** Perspective field of view, degrees (vertical). */
export const FOV_DEG = 45;
/** The default map framing keeps the whole tile inside the stage with this margin, px. */
export const MAP_MARGIN_PX = 24;
/** The map may tilt this far from straight down, radians (spec §7.2: up to 30°). */
export const MAP_MAX_TILT = Math.PI / 6;
/** 3D perspective looks down at 35° of elevation. */
export const TILT_3D = Math.PI / 2 - (35 * Math.PI) / 180;
/** Straight down, but never exactly: a zero polar angle leaves the camera's heading undefined. */
export const TOP_DOWN = 1e-4;

/** Where the camera orbits and from where it looks: spherical about `target` in three.js axes. */
export interface Pose {
  target: [number, number, number];
  distance: number;
  /** From straight down (0) toward the horizon, radians. */
  polar: number;
  /** Heading of the view about the vertical, radians; 0 looks north. */
  azimuth: number;
}

/** The orthographic zoom (px per m) that fits a `tileM` square into the stage with a margin. */
export function fitZoom(tileM: number, widthPx: number, heightPx: number, marginPx = MAP_MARGIN_PX): number {
  return Math.max(1e-6, Math.min(widthPx - 2 * marginPx, heightPx - 2 * marginPx) / tileM);
}

/** The perspective distance at which the ground at the target spans the same metres per pixel. */
export function distanceForMpp(mpp: number, heightPx: number, fovDeg = FOV_DEG): number {
  return (mpp * heightPx) / (2 * Math.tan((fovDeg * Math.PI) / 360));
}

/** Metres per pixel at the target for a perspective camera `distance` away. */
export function mppAtDistance(distance: number, heightPx: number, fovDeg = FOV_DEG): number {
  return (2 * distance * Math.tan((fovDeg * Math.PI) / 360)) / heightPx;
}

/** A pose to write into. */
export function newPose(): Pose {
  return { target: [0, 0, 0], distance: 1, polar: TOP_DOWN, azimuth: 0 };
}

/** The camera position for `pose` into `out`: three.js x = east, y = up, z = south. */
export function positionInto(out: [number, number, number], pose: Pose): [number, number, number] {
  const s = Math.sin(pose.polar);
  out[0] = pose.target[0] + pose.distance * s * Math.sin(pose.azimuth);
  out[1] = pose.target[1] + pose.distance * Math.cos(pose.polar);
  out[2] = pose.target[2] + pose.distance * s * Math.cos(pose.azimuth);
  return out;
}

/**
 * Two poses interpolated at `t` in [0, 1] into `out` (which must be neither `a` nor `b`): the
 * target linearly, the distance geometrically, the heading the short way round.
 */
export function lerpPoseInto(out: Pose, a: Pose, b: Pose, t: number): Pose {
  let turn = (b.azimuth - a.azimuth) % (2 * Math.PI);
  if (turn > Math.PI) turn -= 2 * Math.PI;
  else if (turn < -Math.PI) turn += 2 * Math.PI;
  for (let i = 0; i < 3; i++) out.target[i] = a.target[i] + (b.target[i] - a.target[i]) * t;
  out.distance = a.distance * (b.distance / a.distance) ** t;
  out.polar = a.polar + (b.polar - a.polar) * t;
  out.azimuth = a.azimuth + turn * t;
  return out;
}

/** A confident arrival: fast, then settling. */
export function easeOutQuart(t: number): number {
  return 1 - (1 - t) ** 4;
}

/** A soft departure and arrival. */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** The scale bar: the round length (m) whose bar is 60–160 px long at `mpp`, and that length in px. */
export function scaleBar(mpp: number): { meters: number; px: number } {
  const lengths = [50, 100, 250, 500, 1000, 2000, 5000, 10000];
  const meters = lengths.find((m) => m / mpp >= 60) ?? lengths[lengths.length - 1];
  return { meters, px: meters / mpp };
}
```

In `web/src/scene/palette.ts`, after:
```ts
  truth: '#8a939e',
  /** The stage background, and the halo every symbol carries. */
  background: '#0b0f14',
```
insert:
```ts
  /** Hairline structure: the tile's edge, panel rules. */
  edge: '#243140',
```

In `web/src/state/store.ts`, after:
```ts
/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;

```
insert:
```ts
/** The tactical map (default) or 3D perspective (spec §7.2). */
export type ViewMode = 'map' | '3d';

```

In `web/src/state/store.ts`, after:
```ts
  selectedDrone: number | null;
  /** The timeline's events from tick 0 to the simulated horizon (spec §7.5). */
  events: SimEvent[];
```
insert:
```ts
  viewMode: ViewMode;
  setViewMode(mode: ViewMode): void;
```

In `web/src/state/store.ts`, after:
```ts
  playing: false,
  selectedDrone: null,
  events: [],
```
insert:
```ts
  viewMode: 'map',
  setViewMode: (viewMode) => set({ viewMode }),
```

Create `web/src/ui/StageChrome.tsx`:
```tsx
import { useEffect, useRef } from 'react';
import { view } from '../scene/CameraRig';
import { scaleBar } from '../scene/cameraMath';
import { useStore } from '../state/store';

function formatMeters(m: number): string {
  return m >= 1000 ? `${m / 1000} km` : `${m} m`;
}

/**
 * The stage's instruments (spec §7.2, §9 rule 3): a compass that turns with the view, a scale bar
 * (exact on the map, at the focus in 3D) and the Map · 3D switch. The compass and the scale bar
 * follow the camera by writing to the DOM directly, once per display frame, never through React.
 */
export function StageChrome() {
  const mode = useStore((s) => s.viewMode);
  const setViewMode = useStore((s) => s.setViewMode);
  const needle = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const barLabel = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    const shown = { azimuth: NaN, mpp: NaN, mode: '' };
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (view.azimuth !== shown.azimuth && needle.current) {
        needle.current.style.transform = `rotate(${view.azimuth}rad)`;
      }
      if ((view.mpp !== shown.mpp || view.mode !== shown.mode) && bar.current && barLabel.current) {
        const { meters, px } = scaleBar(view.mpp);
        bar.current.style.width = `${px}px`;
        bar.current.dataset.mpp = view.mpp.toFixed(3);
        barLabel.current.textContent = view.mode === 'map' ? formatMeters(meters) : `${formatMeters(meters)} at focus`;
      }
      shown.azimuth = view.azimuth;
      shown.mpp = view.mpp;
      shown.mode = view.mode;
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <>
      <div className="compass" aria-label="North">
        <div ref={needle} className="needle">
          N
        </div>
      </div>
      <div className="scalebar">
        <div ref={bar} className="bar" data-testid="scale-bar" />
        <span ref={barLabel} />
      </div>
      <div className="segmented mode-switch" role="group" aria-label="View">
        <button type="button" aria-pressed={mode === 'map'} onClick={() => setViewMode('map')} title="Tactical map (M)">
          Map
        </button>
        <button type="button" aria-pressed={mode === '3d'} onClick={() => setViewMode('3d')} title="3D perspective (P)">
          3D
        </button>
      </div>
    </>
  );
}
```

In `web/src/ui/app.css`, after:
```css
  --intent: #a8c4e0;
  --truth: #8a939e;
  --pill: rgba(11, 15, 20, 0.78);
```
insert:
```css
  --stage-bottom: #111821;
```

In `web/src/ui/app.css`, replace:
```css
.hud { display: flex; gap: 24px; align-items: center; padding: 0 16px; background: var(--panel); border-bottom: 1px solid var(--line); }
.hud .brand { letter-spacing: 0.18em; font-weight: 600; }
.hud .clock { font-size: 15px; }
.scene { width: 100%; height: 100%; }
.timeline { display: flex; gap: 16px; align-items: center; padding: 0 16px; background: var(--panel); border-top: 1px solid var(--line); }
.timeline input[type='range'] { flex: 1; }
.timeline button, .timeline select { background: var(--bg); border: 1px solid var(--line); border-radius: 4px; padding: 4px 8px; }
```
with:
```css
.hud { display: flex; gap: 24px; align-items: center; padding: 0 16px; background: var(--panel); border-bottom: 1px solid var(--line); }
.hud .brand { letter-spacing: 0.18em; font-weight: 600; }
.hud .clock { font-size: 15px; }
.stage { position: relative; min-height: 0; overflow: hidden; background: linear-gradient(var(--bg), var(--stage-bottom)); }
.scene { width: 100%; height: 100%; }
.compass { position: absolute; right: 16px; bottom: 48px; width: 32px; height: 32px; border-radius: 50%; border: 1.5px solid var(--line); background: var(--pill); pointer-events: none; }
.compass .needle { position: absolute; inset: 0; display: grid; justify-items: center; font-size: 12px; font-weight: 600; line-height: 16px; }
.scalebar { position: absolute; right: 16px; bottom: 16px; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 12px; color: var(--muted); pointer-events: none; }
.scalebar .bar { height: 6px; border: 1.5px solid var(--muted); border-top: none; }
.segmented { display: inline-flex; border: 1px solid var(--line); border-radius: 4px; overflow: hidden; background: var(--pill); }
.segmented button { border: none; background: none; padding: 4px 8px; font-size: 12px; color: var(--muted); cursor: pointer; }
.segmented button[aria-pressed='true'] { background: var(--line); color: var(--text); }
.mode-switch { position: absolute; top: 16px; right: 16px; }
.timeline { display: flex; gap: 16px; align-items: center; padding: 0 16px; background: var(--panel); border-top: 1px solid var(--line); }
.timeline input[type='range'] { flex: 1; }
.timeline button, .timeline select { background: var(--bg); border: 1px solid var(--line); border-radius: 4px; padding: 4px 8px; }
```

Create `web/src/ui/keys.ts`:
```ts
import { useEffect } from 'react';
import { useStore } from '../state/store';

/** One keyboard shortcut: the key (`KeyboardEvent.key`, lower case), what it does, and the action. */
export interface Shortcut {
  key: string;
  label: string;
  run(): void;
}

/** The operator view's keys; later features add theirs here, and the `?` overlay lists them all. */
export function shortcuts(): Shortcut[] {
  const s = useStore.getState();
  return [
    { key: 'm', label: 'Tactical map', run: () => s.setViewMode('map') },
    { key: 'p', label: '3D perspective', run: () => s.setViewMode('3d') },
  ];
}

/** Whether the keystroke belongs to a text field rather than the operator view. */
function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/** Route key presses on the page to the operator view's shortcuts. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const hit = shortcuts().find((k) => k.key === e.key.toLowerCase());
      if (!hit) return;
      e.preventDefault();
      hit.run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd web && npx vitest run && cd ..`
Expected: PASS, including `the tactical map` (`frames the whole tile with a 24 px margin`, `matches a perspective camera at the target, so the cut between them is invisible`, `looks north from straight above`), `the transition` (`starts and ends on the two poses, written into the pose given`, `moves the distance geometrically and turns the short way round`, `eases from rest to rest`) and `the scale bar`.

- [ ] **Step 5: Run the web checks and capture the screenshots**

```bash
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
CAPTURE=1 npx playwright test --grep @capture && ls captures/m1c && cd ..
```

Expected: all pass. `captures/m1c` holds:
- `valley-watch-3100.png`: the whole tile from straight above, north up, with the tile edge, the compass and a scale bar;
- `valley-watch-3100-3d.png`: the same view tilted to 35°, after pressing `P`.

Attach both paths to the task report.

- [ ] **Step 6: Commit**

```bash
git add web/src/App.tsx web/src/scene/CameraRig.tsx web/src/scene/Scene.tsx \
  web/src/scene/TileEdge.tsx web/src/scene/cameraMath.ts web/src/scene/palette.ts \
  web/src/state/store.ts web/src/ui/StageChrome.tsx web/src/ui/app.css web/src/ui/keys.ts \
  web/e2e/capture.spec.ts web/src/readability.test.ts web/src/scene/cameraMath.test.ts
git commit -m "feat(web): tactical map camera, 3D toggle and stage chrome"
```

---


### Task 10: Screen-space symbols, height stalks, picking and selection

**Files:**
- Modify: `web/src/main.tsx`
- Delete: `web/src/scene/Drones.tsx`
- Delete: `web/src/scene/GroundStation.tsx`
- Modify: `web/src/scene/Links.tsx`
- Modify: `web/src/scene/Scene.tsx`
- Create: `web/src/scene/Stalks.tsx`
- Create: `web/src/scene/Symbols.tsx`
- Modify: `web/src/scene/Tracks.tsx`
- Delete: `web/src/scene/Vehicles.tsx`
- Create: `web/src/scene/frameCache.ts`
- Modify: `web/src/scene/linkSegments.ts`
- Create: `web/src/scene/marks.ts`
- Create: `web/src/scene/spriteMaterial.ts`
- Create: `web/src/scene/symbolAtlas.ts`
- Create: `web/src/scene/symbolGeometry.ts`
- Modify: `web/src/scene/wideLines.ts`
- Modify: `web/src/state/store.ts`
- Modify: `web/src/transport/frame.ts`
- Modify: `web/src/ui/keys.ts`
- Modify: `web/e2e/capture.spec.ts`
- Modify: `web/e2e/smoke.spec.ts`
- Modify: `web/src/scene/linkSegments.test.ts`
- Create: `web/src/scene/marks.test.ts`
- Create: `web/src/scene/symbolGeometry.test.ts`
- Modify: `web/src/transport/frame.test.ts`

**Interfaces:**
- Consumes: Task 6's frame layers (`FLEET`, `TRACK` with `high`, `VEHICLE`) and Task 9's `view` and camera rig; Task 8's tokens, `LINE_PX` and `wideLines`; M0's `interpolateInto`, `interpolateTracksInto`, `alphaAt` and `heightAt`; M1b's `linkSegmentsInto`, `findTrack` and track ellipses.
- Produces:
  - `web/src/scene/frameCache.ts`: `frameCache` (the display frame: drones, fleet, tracks, vehicles and links, interpolated once per rendered frame into buffers allocated once), `FrameDriver` (runs first in the frame loop), `findFleet(fleet, count, id)`, `MAX_TRACKS`, `MAX_DRONES`.
  - `web/src/scene/symbolGeometry.ts` (pure): `BOX_PX = 40`, `STROKE_PX = 2`, `HALO_PX = 2`; `Shape`, `SymbolSpec`, `SYMBOLS` (the drone frame in four states, the track frame in each held/stale/high combination, the ground station, the truth ghost, the selection ring, a foot dot); `cellOf`, `droneCell`, `trackCell`, `droneState`, `frameSize`.
  - `web/src/scene/symbolAtlas.ts`: `buildSymbolAtlas()`, every symbol baked once into one texture (red: the frame in the instance's tint; green: the halo in the background colour; blue: the attention mark).
  - `web/src/scene/spriteMaterial.ts`: `spriteMaterial(atlas, rows)`, instanced quads a fixed number of CSS pixels across whatever the camera, drawn over the scene.
  - `web/src/scene/Symbols.tsx`: every symbol of the frame (drones, tracks, the ground station), written each frame by a `SymbolWriter` that also records `marks`.
  - `web/src/scene/marks.ts`: `MARK`, `marks` (each symbol's kind, identity, screen position and visibility, per frame) and `pick(marks, x, y, radius)`.
  - `web/src/scene/Stalks.tsx`: a 1.5 px height stalk from each drone to the ground.
  - `DRONE` offsets and `interpolateInto(…, copyFrom)`: fields from `copyFrom` on (codes and identities) are copied from the newer frame, never blended.
  - `useStore`: `selection: { kind: 'drone', id } | { kind: 'track', origin, seq } | null` and `select(selection)` (replacing M0's `selectedDrone`); `Escape` clears it.
  - `window.__skeinMarks` for browser tests.
  - Deleted: `Drones.tsx`, `Vehicles.tsx`, `GroundStation.tsx`.

Spec §7.2 and §9 rule 2 ask for screen-space symbols: a constant pixel size, a dark halo for contrast over any terrain, and altitude as a stalk and a number, never perspective shrinkage.

**The symbols.** They follow MIL-STD-2525 frame logic, hand-built:
- affiliation is the frame shape: friendly air (an 18 × 14 px arch) for drones, unknown ground (a 16 px quatrefoil) for tracks, friendly installation for the ground station;
- state is fill and stroke, not shape. A drone in custody is filled, handing over is dashed and searching is hollow. A held track is filled, an unheld one adds the amber attention mark, and a high-priority one has a double frame.

Every symbol is baked once into an atlas and drawn as an instanced quad by one shader, so the frame loop only writes per-instance attributes.

**Where things are drawn.**
- Drones are drawn where the ground station's fleet picture puts them (departure 5), with their state from the drone layer's activity codes.
- Custody links now start at the drone's fleet-picture position too, so a link meets its drone's symbol.
- True vehicle positions are no longer drawn by default: from this task on they appear only in the Truth lens (Task 13).
- A foot dot marks the ground under a drone only where its stalk is at least 12 px long on screen. Looking straight down it would sit inside the drone's frame and read as the idle marker.

**One interpolation per frame.** `FrameDriver` interpolates the two latest engine frames once per rendered frame into `frameCache`, and every layer reads from it, so the symbols, stalks, links, labels and picking agree on where each entity is. Codes and identities (activity, track identity, holder) are copied from the newer frame instead of blended; blending an activity code of 2 and 3 gave 2.5.

**Picking.** A click (not a drag) within 14 px of a drone or track selects the nearest; a click on empty ground clears the selection. The selected entity gets a white ring.

- [ ] **Step 1: Write the failing tests**

In `web/e2e/capture.spec.ts`, after:
```ts
  mkdirSync(OUT, { recursive: true });
  await openAt(page, 3100);
  await page.screenshot({ path: `${OUT}/valley-watch-3100.png` });
```
insert:
```ts
  // Select the first custodian: its ring is drawn around its symbol.
  await page.evaluate(() => {
    const s = (window as unknown as { __skeinStore: { getState(): { curr: { links: Float32Array } | null; select(x: object): void } } })
      .__skeinStore.getState();
    const drone = s.curr?.links[0];
    if (drone !== undefined) s.select({ kind: 'drone', id: drone });
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-selected.png` });
```

In `web/e2e/smoke.spec.ts`, after:
```ts
      ): Promise<{ view: { id: number; tracks: { id: unknown }[] }; coverage: Uint16Array } | null>;
    } | null;
    events: { tick: number; kind: Record<string, unknown> }[];
```
insert:
```ts
    selection: { kind: string; id?: number } | null;
```

In `web/e2e/smoke.spec.ts`, replace:
```ts
  };
}

declare global {
  interface Window {
    __skeinStore: TestStore;
  }
}
```
with:
```ts
  };
}

interface TestMarks {
  count: number;
  kind: Uint8Array;
  a: Float64Array;
  x: Float32Array;
  y: Float32Array;
  visible: Uint8Array;
}

declare global {
  interface Window {
    __skeinStore: TestStore;
    __skeinMarks: TestMarks;
  }
}
```

In `web/e2e/smoke.spec.ts`, before:
```ts
test('seeking lands exactly on the requested tick and past the end clamps', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
```
insert:
```ts
test('symbols are drawn for the fleet and the picture, and a click selects a drone', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) >= 30);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  // Every drone has sent a heartbeat by 3 s, so all 50 are drawn where the ground station sees them.
  await page.waitForFunction(() => {
    const m = window.__skeinMarks;
    return Array.from(m.kind.subarray(0, m.count)).filter((k) => k === 1).length === 50;
  });
  const target = await page.evaluate(() => {
    const m = window.__skeinMarks;
    // MARK.drone is 1; take a drone well inside the stage.
    for (let i = 0; i < m.count; i++) {
      if (m.kind[i] === 1 && m.visible[i]) return { id: m.a[i], x: m.x[i], y: m.y[i] };
    }
    return null;
  });
  expect(target).not.toBeNull();
  const stage = (await page.getByTestId('stage').boundingBox())!;
  await page.mouse.click(stage.x + target!.x, stage.y + target!.y);
  const selection = await page.evaluate(() => window.__skeinStore.getState().selection);
  expect(selection?.kind).toBe('drone');
  // A symbol overlapping the target may win the pick, but it is a drone within 14 px.
  const picked = await page.evaluate(
    ({ id, x, y }) => {
      const m = window.__skeinMarks;
      for (let i = 0; i < m.count; i++) {
        if (m.kind[i] === 1 && m.a[i] === id) return Math.hypot(m.x[i] - x, m.y[i] - y);
      }
      return Infinity;
    },
    { id: selection!.id!, x: target!.x, y: target!.y },
  );
  expect(picked).toBeLessThanOrEqual(14);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
});

```

In `web/src/scene/linkSegments.test.ts`, replace:
```ts
import { describe, expect, test } from 'vitest';
import { type LinkCounts, findTrack, linkSegmentsInto } from './linkSegments';

/** Drone `id` at (e, n, u); other fields fixed. Drones are listed in id order. */
function drone(e: number, n: number, u: number): number[] {
  return [e, n, u, 0, 0, 3];
}

/** An operator track with identity (origin, seq) at (e, n) on ground height u. */
```
with:
```ts
import { describe, expect, test } from 'vitest';
import { type LinkCounts, findTrack, linkSegmentsInto } from './linkSegments';

/** Fleet entry: drone `id` at (e, n, u), heartbeat age 0. Entries are listed in id order. */
function beat(id: number, e: number, n: number, u: number): number[] {
  return [id, e, n, u, 0];
}

/** An operator track with identity (origin, seq) at (e, n) on ground height u. */
```

In `web/src/scene/linkSegments.test.ts`, replace:
```ts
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
```
with:
```ts
});

describe('linkSegmentsInto', () => {
  // Drone 3 has not yet been heard from, so the fleet picture lists drones 1 and 2 only.
  const fleet = new Float32Array([...beat(1, 100, 200, 900), ...beat(2, 300, 400, 950)]);
  const tracks = new Float32Array([...track(1, 0, 1000, 2000, 500), ...track(2, 7, 1500, 2500, 520)]);

  test('joins each custodian, where the station sees it, to its operator track and separates handovers', () => {
    // Drone 1 holds (2, 7); drone 2 hands (2, 7) over; drone 2 also names a track not in the frame.
    const links = new Float32Array([1, 2, 7, 0, 2, 2, 7, 1, 2, 9, 9, 0]);
    const custody = new Float32Array(4 * 6);
    const handover = new Float32Array(4 * 6);
    const counts: LinkCounts = { custody: -1, handover: -1 };
    linkSegmentsInto(custody, handover, counts, links, fleet, 2, tracks, 2, 6);
    expect(counts).toEqual({ custody: 1, handover: 1 });
    // three.js: x = e, y = u, z = −n; the track end is lifted 6 m.
    expect(Array.from(custody.slice(0, 6))).toEqual([100, 900, -200, 1500, 526, -2500]);
    expect(Array.from(handover.slice(0, 6))).toEqual([300, 950, -400, 1500, 526, -2500]);
  });

  test('skips links that do not fit and drones the fleet picture lacks', () => {
    const links = new Float32Array([1, 1, 0, 0, 1, 2, 7, 0, 3, 1, 0, 0]);
    const custody = new Float32Array(6);
    const handover = new Float32Array(6);
    const counts: LinkCounts = { custody: 0, handover: 0 };
    linkSegmentsInto(custody, handover, counts, links, fleet, 2, tracks, 2, 0);
    // The first link fits; the second exceeds the buffer; drone 3 is not in the fleet picture.
    expect(counts).toEqual({ custody: 1, handover: 0 });
    expect(Array.from(custody)).toEqual([100, 900, -200, 1000, 500, -2000]);
  });
```

Create `web/src/scene/marks.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { MARK, type Marks, marks, pick } from './marks';

function scene(list: [kind: number, x: number, y: number, visible?: boolean][]): Marks {
  marks.count = list.length;
  list.forEach(([kind, x, y, visible = true], i) => {
    marks.kind[i] = kind;
    marks.x[i] = x;
    marks.y[i] = y;
    marks.visible[i] = visible ? 1 : 0;
  });
  return marks;
}

describe('pick', () => {
  test('finds the nearest symbol within the radius', () => {
    const m = scene([
      [MARK.track, 100, 100],
      [MARK.drone, 110, 100],
      [MARK.station, 300, 300],
    ]);
    expect(pick(m, 108, 101, 14)).toBe(1);
    expect(pick(m, 101, 99, 14)).toBe(0);
    expect(pick(m, 200, 200, 14)).toBe(-1);
  });

  test('skips hidden symbols and truth ghosts, and prefers the one drawn on top', () => {
    const m = scene([
      [MARK.drone, 50, 50, false],
      [MARK.ghost, 52, 50],
      [MARK.track, 60, 60],
      [MARK.drone, 60, 60],
    ]);
    expect(pick(m, 50, 50, 5)).toBe(-1);
    expect(pick(m, 60, 60, 5)).toBe(3);
  });
});
```

Create `web/src/scene/symbolGeometry.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { BOX_PX, HALO_PX, SYMBOLS, STROKE_PX, cellOf, droneCell, frameSize, trackCell } from './symbolGeometry';

describe('symbols (spec §9 rule 2)', () => {
  test('every frame is at least 14 px across, stroked at least 1.5 px, and fits its cell with its halo', () => {
    for (const spec of SYMBOLS) {
      if (spec.name === 'foot') continue; // the stalk's foot: a 4 px dot, not a frame
      const { width, height } = frameSize(spec);
      expect(Math.max(width, height), spec.name).toBeGreaterThanOrEqual(14);
      for (const s of [...spec.shapes, ...spec.attention]) {
        expect(s.width, spec.name).toBeGreaterThanOrEqual(1.5);
        for (const [x, y] of s.points) {
          const pad = s.width / 2 + (spec.halo ? HALO_PX : 0);
          expect(x - pad, spec.name).toBeGreaterThanOrEqual(0);
          expect(y - pad, spec.name).toBeGreaterThanOrEqual(0);
          expect(x + pad, spec.name).toBeLessThanOrEqual(BOX_PX);
          expect(y + pad, spec.name).toBeLessThanOrEqual(BOX_PX);
        }
      }
    }
    expect(STROKE_PX).toBeGreaterThanOrEqual(2);
  });

  test('frames have the 2525 sizes: friendly air 18 × 14, unknown ground 16, installation 16 × 14', () => {
    const size = (name: string) => frameSize(SYMBOLS[cellOf(name)]);
    expect(size('drone-search')).toEqual({ width: 18, height: 14 });
    const t = size('track-held');
    expect(t.width).toBeCloseTo(16, 1);
    expect(t.height).toBeCloseTo(16, 1);
    expect(size('ground-station')).toEqual({ width: 16, height: 14 });
  });

  test('state is fill and stroke, not shape: custody fills, handover dashes, unheld adds the attention mark', () => {
    const s = (i: number) => SYMBOLS[i];
    expect(s(droneCell('search')).shapes[0].fill).toBe(0);
    expect(s(droneCell('custody')).shapes[0].fill).toBeGreaterThan(0);
    expect(s(droneCell('handover')).shapes[0].dashed).toBe(true);
    expect(s(trackCell(true, false, false)).attention).toHaveLength(0);
    expect(s(trackCell(false, false, false)).attention).toHaveLength(1);
    expect(s(trackCell(true, true, false)).shapes[0].dashed).toBe(true);
    expect(s(trackCell(true, false, true)).shapes).toHaveLength(2);
    // The cell arithmetic names the right symbol.
    expect(s(trackCell(false, true, true)).name).toBe('track-unheld-stale-high');
    expect(s(trackCell(true, false, false)).name).toBe('track-held');
    expect(s(cellOf('ghost')).halo).toBe(false);
  });
});
```

In `web/src/transport/frame.test.ts`, after:
```ts
    expect(Math.abs(out[3])).toBeCloseTo(Math.PI, 2);
  });

```
insert:
```ts
  test('copies codes and identities from the newer frame instead of blending them', () => {
    const a = new Float32Array([0, 0, 100, 0, 10, 2]);
    const b = new Float32Array([10, 20, 120, 0, 10, 3]);
    const out = new Float32Array(DRONE_STRIDE);
    interpolateInto(out, a, b, DRONE_STRIDE, HEADING_OFFSET, 0.5, 5);
    // Position halfway; the activity code (search → custody) is the newer frame's, never 2.5.
    expect(Array.from(out)).toEqual([5, 10, 110, 0, 10, 3]);
  });

```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd web && npx vitest run src/scene/symbolGeometry.test.ts src/scene/marks.test.ts src/scene/linkSegments.test.ts src/transport/frame.test.ts && cd ..`
Expected: FAIL, 4 of 4 files:
- `symbolGeometry.test.ts` and `marks.test.ts` cannot load (`Cannot find module './marks'`, and likewise `./symbolGeometry`);
- the two new link tests fail (``expected [ 1, 200, -100, 1000, 500, -2000 ] to deeply equal [ 100, 900, -200, 1000, 500, -2000 ]``): links still start at the drone layer's position;
- `copies codes and identities from the newer frame instead of blending them` fails (``expected [ 5, 10, 110, +0, 10, 2.5 ] to deeply equal [ 5, 10, 110, +0, 10, 3 ]``).

- [ ] **Step 3: Build the frame cache, the atlas, the symbol and stalk layers, and picking**

In `web/src/main.tsx`, replace:
```tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { useStore } from './state/store';
import './ui/app.css';

// Read-only access for browser tests and debugging.
(window as unknown as { __skeinStore: typeof useStore }).__skeinStore = useStore;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
```
with:
```tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { marks } from './scene/marks';
import { useStore } from './state/store';
import './ui/app.css';

// Read-only access for browser tests and debugging: the store, and where each symbol is drawn.
(window as unknown as { __skeinStore: typeof useStore; __skeinMarks: typeof marks }).__skeinStore = useStore;
(window as unknown as { __skeinMarks: typeof marks }).__skeinMarks = marks;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
```

Delete `web/src/scene/Drones.tsx`.

Delete `web/src/scene/GroundStation.tsx`.

In `web/src/scene/Links.tsx`, replace:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useStore } from '../state/store';
import { DRONE_STRIDE, HEADING_OFFSET, TRACK_STRIDE, alphaAt, interpolateInto, interpolateTracksInto } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { LINE_PX } from './lineWidths';
import { type LinkCounts, linkSegmentsInto } from './linkSegments';
import { COLORS } from './palette';
import { LIFT_M, MAX_TRACKS } from './Tracks';
import { disposeWideLines, showWideLines, wideLines } from './wideLines';

/** Most links drawn per kind: one per drone. */
```
with:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { type LinkCounts, linkSegmentsInto } from './linkSegments';
import { COLORS } from './palette';
import { LIFT_M } from './Tracks';
import { disposeWideLines, showWideLines, wideLines } from './wideLines';

/** Most links drawn per kind: one per drone. */
```

In `web/src/scene/Links.tsx`, replace:
```tsx
 * While a custodian hands its slot over (make-before-break), its link stays, dimmer, beside the
 * new custodian's.
 */
export function Links({ session }: { session: SessionInfo }) {
  const scratch = useMemo(
    () => ({
      custody: wideLines(MAX_LINKS, {
```
with:
```tsx
 * While a custodian hands its slot over (make-before-break), its link stays, dimmer, beside the
 * new custodian's.
 */
export function Links() {
  const scratch = useMemo(
    () => ({
      custody: wideLines(MAX_LINKS, {
```

In `web/src/scene/Links.tsx`, replace:
```tsx
        renderOrder: 9,
        depthTest: false,
      }),
      drones: new Float32Array(session.drones * DRONE_STRIDE),
      tracks: new Float32Array(MAX_TRACKS * TRACK_STRIDE),
      counts: { custody: 0, handover: 0 } as LinkCounts,
    }),
    [session.drones],
  );
  useEffect(
    () => () => {
```
with:
```tsx
        renderOrder: 9,
        depthTest: false,
      }),
      counts: { custody: 0, handover: 0 } as LinkCounts,
    }),
    [],
  );
  useEffect(
    () => () => {
```

In `web/src/scene/Links.tsx`, replace:
```tsx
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
    showWideLines(scratch.custody, c.custody, width, height);
    showWideLines(scratch.handover, c.handover, width, height);
  });

  return (
```
with:
```tsx
  );

  useFrame((state) => {
    const c = frameCache;
    const n = linkSegmentsInto(
      scratch.custody.positions,
      scratch.handover.positions,
      scratch.counts,
      c.links,
      c.fleet,
      c.fleetCount,
      c.tracks,
      c.trackCount,
      LIFT_M,
    );
    const { width, height } = state.size;
    showWideLines(scratch.custody, n.custody, width, height);
    showWideLines(scratch.handover, n.handover, width, height);
  });

  return (
```

Replace the contents of `web/src/scene/Scene.tsx` with:
```tsx
import { Canvas } from '@react-three/fiber';
import { type PointerEvent, useRef } from 'react';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { StageChrome } from '../ui/StageChrome';
import { Areas } from './Areas';
import { CameraRig } from './CameraRig';
import { FrameDriver } from './frameCache';
import { Links } from './Links';
import { MARK, marks, pick } from './marks';
import { Roads } from './Roads';
import { Stalks } from './Stalks';
import { Symbols } from './Symbols';
import { Terrain } from './Terrain';
import { TileEdge } from './TileEdge';
import { Tracks } from './Tracks';

/** A click selects the symbol within this many px of the pointer. */
const PICK_PX = 14;

/** Where a pointer event lands on the stage, CSS px. */
function stagePoint(e: PointerEvent<HTMLDivElement>): [number, number] {
  const r = e.currentTarget.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}

/**
 * The stage: the tactical map on real terrain, and its instruments. A click (not a drag) on a
 * drone or track selects it; a click on empty ground clears the selection.
 */
export function Scene({ session }: { session: SessionInfo }) {
  const down = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const [x, y] = stagePoint(e);
    down.current = { x, y };
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const [x, y] = stagePoint(e);
    const start = down.current;
    down.current = null;
    if (!start || Math.hypot(x - start.x, y - start.y) > 4 || e.button !== 0) return;
    const i = pick(marks, x, y, PICK_PX);
    const { select } = useStore.getState();
    if (i < 0) select(null);
    else if (marks.kind[i] === MARK.drone) select({ kind: 'drone', id: marks.a[i] });
    else if (marks.kind[i] === MARK.track) select({ kind: 'track', origin: marks.a[i], seq: marks.b[i] });
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const [x, y] = stagePoint(e);
    e.currentTarget.style.cursor = pick(marks, x, y, PICK_PX) >= 0 ? 'pointer' : '';
  };
  return (
    <div className="stage" data-testid="stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerMove={onPointerMove}>
      <Canvas className="scene" dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
        <FrameDriver />
        <CameraRig session={session} />
        <Terrain session={session} />
        <Roads session={session} />
        <Areas session={session} />
        <TileEdge session={session} />
        <Tracks />
        <Links />
        <Stalks session={session} />
        <Symbols session={session} />
      </Canvas>
      <StageChrome />
    </div>
  );
}
```

Create `web/src/scene/Stalks.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { FLEET, FLEET_STRIDE } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { MAX_DRONES, frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { disposeWideLines, showWideLines, wideLines } from './wideLines';

/**
 * Height stalks (spec §7.2, §9 rule 2): a line from each drone down to the ground under it, so
 * altitude reads as a stalk and a number, never as perspective shrinkage. On the top-down map a
 * stalk collapses to its foot, which is correct: there the altitude is the number.
 */
export function Stalks({ session }: { session: SessionInfo }) {
  const lines = useMemo(
    () =>
      wideLines(MAX_DRONES, {
        color: COLORS.friendly,
        widthPx: LINE_PX.stalk,
        opacity: 0.45,
        renderOrder: 8,
        depthTest: false,
      }),
    [],
  );
  useEffect(() => () => disposeWideLines(lines), [lines]);

  useFrame((state) => {
    const c = frameCache;
    const { header, heights } = session.terrain;
    const p = lines.positions;
    for (let i = 0; i < c.fleetCount; i++) {
      const o = i * FLEET_STRIDE;
      const e = c.fleet[o + FLEET.e];
      const n = c.fleet[o + FLEET.n];
      const s = i * 6;
      p[s] = e;
      p[s + 1] = heightAt(header, heights, e, n);
      p[s + 2] = -n;
      p[s + 3] = e;
      p[s + 4] = c.fleet[o + FLEET.u];
      p[s + 5] = -n;
    }
    showWideLines(lines, c.fleetCount, state.size.width, state.size.height);
  });

  return <primitive object={lines.line} />;
}
```

Create `web/src/scene/Symbols.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { MAX_TRACKS, findFleet, frameCache } from './frameCache';
import { findTrack } from './linkSegments';
import { MARK, MAX_MARKS, type MarkKind, marks } from './marks';
import { COLORS, FRESH_S, trackColorInto } from './palette';
import { spriteMaterial } from './spriteMaterial';
import { ATLAS_COLS, buildSymbolAtlas } from './symbolAtlas';
import { BOX_PX, type DroneState, SYMBOLS, cellOf, droneCell, trackCell } from './symbolGeometry';
import { LIFT_M } from './Tracks';

/** Most symbol instances drawn per frame. */
const CAPACITY = MAX_MARKS;
/** A drone's foot is drawn only when its stalk is at least this long on screen, px. */
const FOOT_MIN_STALK_PX = 12;

function droneState(activity: number): DroneState {
  if (activity === 2) return 'search';
  if (activity === 3) return 'custody';
  if (activity === 4) return 'handover';
  return 'idle';
}

/**
 * Every symbol in one draw call (spec §7.2, §9 rule 2): the ground station, the operator picture's
 * tracks, the fleet as the ground station sees it (with each drone's foot on the ground) and the
 * selection ring. Each is a constant-size screen-space sprite with a dark halo. Where each lands
 * on screen is published in `marks` for picking and labels.
 */
export function Symbols({ session }: { session: SessionInfo }) {
  const res = useMemo(() => {
    const atlas = buildSymbolAtlas();
    const material = spriteMaterial(atlas, Math.ceil(SYMBOLS.length / ATLAS_COLS));
    const quad = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(quad.getIndex());
    geometry.setAttribute('position', quad.getAttribute('position'));
    const attr = (name: string, size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    const buffers = {
      anchor: attr('anchor', 3),
      cell: attr('cell', 1),
      tint: attr('tint', 3),
      size: attr('size', 1),
      alpha: attr('alpha', 1),
    };
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    return {
      atlas,
      material,
      geometry,
      mesh,
      ...buffers,
      held: new Uint8Array(MAX_TRACKS),
      friendly: new THREE.Color(COLORS.friendly),
      selection: new THREE.Color(COLORS.selection),
      trackColor: new THREE.Color(),
      v: new THREE.Vector3(),
    };
  }, []);
  useEffect(
    () => () => {
      res.atlas.dispose();
      res.material.dispose();
      res.geometry.dispose();
    },
    [res],
  );
  const station = useMemo(() => {
    const { e, n } = session.scenario.ground_station;
    const { header, heights } = session.terrain;
    return [e, heightAt(header, heights, e, n) + LIFT_M, -n] as const;
  }, [session]);

  useFrame((state) => {
    const c = frameCache;
    const { camera, size } = state;
    const { selection } = useStore.getState();
    const { header, heights } = session.terrain;
    let k = 0;
    const put = (x: number, y: number, z: number, cell: number, color: THREE.Color, alpha: number, kind: MarkKind | 0, a = 0, b = 0) => {
      if (k >= CAPACITY) return;
      res.anchor.setXYZ(k, x, y, z);
      res.cell.setX(k, cell);
      res.tint.setXYZ(k, color.r, color.g, color.b);
      res.size.setX(k, BOX_PX);
      res.alpha.setX(k, alpha);
      k++;
      if (kind === 0) return;
      const m = marks.count++;
      res.v.set(x, y, z).project(camera);
      marks.kind[m] = kind;
      marks.a[m] = a;
      marks.b[m] = b;
      marks.x[m] = ((res.v.x + 1) / 2) * size.width;
      marks.y[m] = ((1 - res.v.y) / 2) * size.height;
      marks.visible[m] = Math.abs(res.v.x) <= 1 && Math.abs(res.v.y) <= 1 && Math.abs(res.v.z) <= 1 ? 1 : 0;
    };
    marks.count = 0;
    put(station[0], station[1], station[2], cellOf('ground-station'), res.friendly, 1, MARK.station);

    // Tracks: held when a custody link reaches them (spec §7.2).
    res.held.fill(0, 0, c.trackCount);
    for (let i = 0; i + LINK_STRIDE <= c.links.length; i += LINK_STRIDE) {
      const t = findTrack(c.tracks, c.trackCount, c.links[i + LINK.origin], c.links[i + LINK.seq]);
      if (t >= 0) res.held[t] = 1;
    }
    for (let i = 0; i < c.trackCount; i++) {
      const o = i * TRACK_STRIDE;
      const age = c.tracks[o + TRACK.age];
      trackColorInto(res.trackColor, age);
      const cell = trackCell(res.held[i] === 1, age > FRESH_S, c.tracks[o + TRACK.high] === 1);
      const e = c.tracks[o + TRACK.e];
      const n = c.tracks[o + TRACK.n];
      const u = c.tracks[o + TRACK.u] + LIFT_M;
      put(e, u, -n, cell, res.trackColor, 1, MARK.track, c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq]);
    }

    // The fleet where the ground station sees it; the state from each drone's activity. A foot
    // marks the ground under a drone only where its stalk shows: looking straight down, the foot
    // would sit inside the drone's frame and read as the idle marker.
    const foot = cellOf('foot');
    for (let i = 0; i < c.fleetCount; i++) {
      const o = i * FLEET_STRIDE;
      const id = c.fleet[o + FLEET.id];
      const e = c.fleet[o + FLEET.e];
      const n = c.fleet[o + FLEET.n];
      const u = c.fleet[o + FLEET.u];
      const ground = heightAt(header, heights, e, n);
      res.v.set(e, u, -n).project(camera);
      const tx = res.v.x;
      const ty = res.v.y;
      res.v.set(e, ground, -n).project(camera);
      const stalkPx = Math.hypot(((res.v.x - tx) / 2) * size.width, ((res.v.y - ty) / 2) * size.height);
      if (stalkPx >= FOOT_MIN_STALK_PX) put(e, ground, -n, foot, res.friendly, 0.8, 0);
      const d = id - 1;
      const activity = d >= 0 && d < c.droneCount ? c.drones[d * DRONE_STRIDE + DRONE.activity] : 0;
      put(e, u, -n, droneCell(droneState(activity)), res.friendly, 1, MARK.drone, id);
    }

    // The selection ring, last so it sits on top.
    if (selection?.kind === 'drone') {
      const f = findFleet(c.fleet, c.fleetCount, selection.id);
      if (f >= 0) {
        const o = f * FLEET_STRIDE;
        put(c.fleet[o + FLEET.e], c.fleet[o + FLEET.u], -c.fleet[o + FLEET.n], cellOf('selection'), res.selection, 1, 0);
      }
    } else if (selection?.kind === 'track') {
      const t = findTrack(c.tracks, c.trackCount, selection.origin, selection.seq);
      if (t >= 0) {
        const o = t * TRACK_STRIDE;
        put(c.tracks[o + TRACK.e], c.tracks[o + TRACK.u] + LIFT_M, -c.tracks[o + TRACK.n], cellOf('selection'), res.selection, 1, 0);
      }
    }

    res.geometry.instanceCount = k;
    for (const a of [res.anchor, res.cell, res.tint, res.size, res.alpha]) a.needsUpdate = true;
    res.material.uniforms.uResolution.value.set(size.width, size.height);
  });

  return <primitive object={res.mesh} />;
}
```

Replace the contents of `web/src/scene/Tracks.tsx` with:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import { type Ellipse, ellipseInto } from './ellipse';
import { MAX_TRACKS, frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { COLORS, trackColorInto } from './palette';
import { disposeWideLines, showWideLines, wideLines } from './wideLines';

/** Track overlays, and the custody links that end on them, float this far above the terrain under the track, m. */
export const LIFT_M = 6;
/** The velocity leader reaches where the track will be this many seconds ahead. */
const LEADER_S = 10;
/** Segments per uncertainty ellipse. */
const ELLIPSE_SEGMENTS = 32;
/** Smallest drawn scale, m, so a degenerate axis never collapses a matrix. */
const MIN_SCALE_M = 0.1;

/** cos and sin around the unit circle, computed once. */
const RING = Array.from({ length: ELLIPSE_SEGMENTS + 1 }, (_, k) => {
  const a = (2 * Math.PI * k) / ELLIPSE_SEGMENTS;
  return [Math.cos(a), Math.sin(a)] as const;
});

/**
 * The operator picture's geometry (spec §7.2): each ground-station track's 2σ position ellipse,
 * outlined at 1.5 px over a faint fill, and its 10 s velocity leader, coloured by the staleness
 * ramp. The track's symbol itself is drawn by `Symbols`.
 */
export function Tracks() {
  const fill = useRef<THREE.InstancedMesh>(null);
  const res = useMemo(
    () => ({
      // Vertex colours carry the ramp; the material colour multiplies them, so it is white.
      outline: wideLines(MAX_TRACKS * ELLIPSE_SEGMENTS, {
        color: COLORS.selection,
        widthPx: LINE_PX.ellipse,
        opacity: 0.9,
        renderOrder: 11,
        depthTest: false,
        vertexColors: true,
      }),
      leader: wideLines(MAX_TRACKS, {
        color: COLORS.selection,
        widthPx: LINE_PX.velocity,
        opacity: 0.85,
        renderOrder: 12,
        depthTest: false,
        vertexColors: true,
      }),
      disc: new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2),
      fillMaterial: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.12, depthTest: false, depthWrite: false }),
      obj: new THREE.Object3D(),
      color: new THREE.Color(),
      ellipse: { major: 0, minor: 0, angle: 0 } as Ellipse,
    }),
    [],
  );
  useEffect(
    () => () => {
      disposeWideLines(res.outline);
      disposeWideLines(res.leader);
      res.disc.dispose();
      res.fillMaterial.dispose();
    },
    [res],
  );

  useFrame((state) => {
    const f = fill.current;
    if (!f) return;
    const c = frameCache;
    const { obj, color, ellipse } = res;
    const pos = res.outline.positions;
    const col = res.outline.colors!;
    const lpos = res.leader.positions;
    const lcol = res.leader.colors!;
    let s = 0;
    for (let i = 0; i < c.trackCount; i++) {
      const o = i * TRACK_STRIDE;
      const e = c.tracks[o + TRACK.e];
      const n = c.tracks[o + TRACK.n];
      const u = c.tracks[o + TRACK.u] + LIFT_M;
      trackColorInto(color, c.tracks[o + TRACK.age]);
      ellipseInto(ellipse, c.tracks[o + TRACK.cee], c.tracks[o + TRACK.cen], c.tracks[o + TRACK.cnn]);
      const ca = Math.cos(ellipse.angle);
      const sa = Math.sin(ellipse.angle);
      for (let k = 0; k < ELLIPSE_SEGMENTS; k++) {
        for (let end = 0; end < 2; end++) {
          const [cx, sx] = RING[k + end];
          const de = ellipse.major * cx * ca - ellipse.minor * sx * sa;
          const dn = ellipse.major * cx * sa + ellipse.minor * sx * ca;
          const p = s * 6 + end * 3;
          pos[p] = e + de;
          pos[p + 1] = u;
          pos[p + 2] = -(n + dn);
          col[p] = color.r;
          col[p + 1] = color.g;
          col[p + 2] = color.b;
        }
        s++;
      }
      const l = i * 6;
      lpos[l] = e;
      lpos[l + 1] = u;
      lpos[l + 2] = -n;
      lpos[l + 3] = e + c.tracks[o + TRACK.ve] * LEADER_S;
      lpos[l + 4] = u;
      lpos[l + 5] = -(n + c.tracks[o + TRACK.vn] * LEADER_S);
      for (let end = 0; end < 6; end += 3) {
        lcol[l + end] = color.r;
        lcol[l + end + 1] = color.g;
        lcol[l + end + 2] = color.b;
      }

      obj.position.set(e, u, -n);
      obj.rotation.set(0, ellipse.angle, 0);
      obj.scale.set(Math.max(ellipse.major, MIN_SCALE_M), 1, Math.max(ellipse.minor, MIN_SCALE_M));
      obj.updateMatrix();
      f.setMatrixAt(i, obj.matrix);
      f.setColorAt(i, color);
    }
    const { width, height } = state.size;
    showWideLines(res.outline, s, width, height);
    showWideLines(res.leader, c.trackCount, width, height);
    f.count = c.trackCount;
    f.instanceMatrix.needsUpdate = true;
    if (f.instanceColor) f.instanceColor.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh ref={fill} args={[res.disc, res.fillMaterial, MAX_TRACKS]} frustumCulled={false} renderOrder={10} />
      <primitive object={res.outline.line} />
      <primitive object={res.leader.line} />
    </>
  );
}
```

Delete `web/src/scene/Vehicles.tsx`.

Create `web/src/scene/frameCache.ts`:
```ts
import { useFrame } from '@react-three/fiber';
import { useStore } from '../state/store';
import {
  DRONE,
  DRONE_STRIDE,
  FLEET_STRIDE,
  HEADING_OFFSET,
  TRACK_STRIDE,
  VEHICLE,
  VEHICLE_STRIDE,
  alphaAt,
  interpolateInto,
  interpolateTracksInto,
} from '../transport/frame';

/** Most operator tracks drawn: one per vehicle plus short-lived duplicates. */
export const MAX_TRACKS = 256;
/** Most fleet entries and drones drawn. */
export const MAX_DRONES = 512;

/**
 * The display frame: every layer interpolated once per rendered frame between the two latest
 * engine frames, into buffers allocated once. Every scene layer and overlay reads from here, so
 * they agree on where each entity is drawn. Never React state.
 */
export const frameCache = {
  /** Rendered frames since the start: a layer can tell whether it already saw this one. */
  version: 0,
  tick: 0,
  /** The drones' own state (activity codes), in id order. */
  drones: new Float32Array(MAX_DRONES * DRONE_STRIDE),
  droneCount: 0,
  /** The ground station's picture of its fleet: where the operator sees each drone. */
  fleet: new Float32Array(MAX_DRONES * FLEET_STRIDE),
  fleetCount: 0,
  /** The operator picture, in identity order. */
  tracks: new Float32Array(MAX_TRACKS * TRACK_STRIDE),
  trackCount: 0,
  /** Truth, for the Truth lens only. */
  vehicles: new Float32Array(MAX_TRACKS * VEHICLE_STRIDE),
  vehicleCount: 0,
  links: new Float32Array(0) as Float32Array,
};

/** The index of fleet entry `id` (fleet entries ascend by id), or −1. */
export function findFleet(fleet: Float32Array, count: number, id: number): number {
  let lo = 0;
  let hi = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = fleet[mid * FLEET_STRIDE];
    if (v === id) return mid;
    if (v < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

/** Fills `frameCache` before any layer draws (it runs first in the frame loop). */
export function FrameDriver() {
  useFrame(() => {
    const { prev, curr, prevAt, currAt } = useStore.getState();
    if (!prev || !curr) return;
    const c = frameCache;
    const t = alphaAt(performance.now(), prevAt, currAt);
    interpolateInto(c.drones, prev.drones, curr.drones, DRONE_STRIDE, HEADING_OFFSET, t, DRONE.activity);
    c.droneCount = Math.min(MAX_DRONES, Math.floor(curr.drones.length / DRONE_STRIDE));
    // Fleet entries have no angle field; −1 disables the angle path.
    interpolateInto(c.fleet, prev.fleet, curr.fleet, FLEET_STRIDE, -1, t);
    c.fleetCount = Math.min(MAX_DRONES, Math.floor(curr.fleet.length / FLEET_STRIDE));
    c.trackCount = interpolateTracksInto(c.tracks, prev.tracks, curr.tracks, t);
    interpolateInto(c.vehicles, prev.vehicles, curr.vehicles, VEHICLE_STRIDE, HEADING_OFFSET, t, VEHICLE.holderOrigin);
    c.vehicleCount = Math.min(MAX_TRACKS, Math.floor(curr.vehicles.length / VEHICLE_STRIDE));
    c.links = curr.links;
    c.tick = curr.tick;
    c.version++;
  }, -2);
  return null;
}
```

In `web/src/scene/linkSegments.ts`, replace:
```ts
import { DRONE_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';

/** How many segments `linkSegmentsInto` wrote into each buffer. */
export interface LinkCounts {
```
with:
```ts
import { FLEET, FLEET_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import { findFleet } from './frameCache';

/** How many segments `linkSegmentsInto` wrote into each buffer. */
export interface LinkCounts {
```

In `web/src/scene/linkSegments.ts`, replace:
```ts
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
```
with:
```ts
}

/**
 * Custody links (spec §7.2) as line segments in three.js coordinates, from each custodian drone,
 * where the ground station's fleet picture puts it, to the operator track it holds, lifted `lift`
 * metres at the track end. Links whose drone or track is not in this frame are skipped. Custody
 * links go to `custody`, links of drones handing over (make-before-break) to `handover`; each
 * segment is six floats. Writes into preallocated buffers so the frame loop never allocates.
 */
export function linkSegmentsInto(
  custody: Float32Array,
  handover: Float32Array,
  counts: LinkCounts,
  links: Float32Array,
  fleet: Float32Array,
  fleetCount: number,
  tracks: Float32Array,
  trackCount: number,
  lift: number,
```

In `web/src/scene/linkSegments.ts`, replace:
```ts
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
```
with:
```ts
  counts.custody = 0;
  counts.handover = 0;
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    const d = findFleet(fleet, fleetCount, links[i + LINK.drone]);
    const t = findTrack(tracks, trackCount, links[i + LINK.origin], links[i + LINK.seq]);
    if (d < 0 || t < 0) continue;
    const isHandover = links[i + LINK.kind] === 1;
    const out = isHandover ? handover : custody;
    const k = isHandover ? counts.handover : counts.custody;
    if ((k + 1) * 6 > out.length) continue;
    const od = d * FLEET_STRIDE;
    const ot = t * TRACK_STRIDE;
    const o = k * 6;
    out[o] = fleet[od + FLEET.e];
    out[o + 1] = fleet[od + FLEET.u];
    out[o + 2] = -fleet[od + FLEET.n];
    out[o + 3] = tracks[ot + TRACK.e];
    out[o + 4] = tracks[ot + TRACK.u] + lift;
    out[o + 5] = -tracks[ot + TRACK.n];
```

Create `web/src/scene/marks.ts`:
```ts
/** Kinds of drawn symbol that can be picked and labelled. */
export const MARK = { drone: 1, track: 2, station: 3, ghost: 4 } as const;
export type MarkKind = (typeof MARK)[keyof typeof MARK];

/** Most symbols tracked on screen per frame. */
export const MAX_MARKS = 1024;

/**
 * Where each symbol landed on screen this frame, in CSS pixels from the stage's top-left, for
 * picking and labels. `a` and `b` identify it: a drone's id; a track's (origin, seq); a ghost's
 * vehicle index. Written by the symbol layer every frame; never React state.
 */
export const marks = {
  count: 0,
  kind: new Uint8Array(MAX_MARKS),
  a: new Float64Array(MAX_MARKS),
  b: new Float64Array(MAX_MARKS),
  x: new Float32Array(MAX_MARKS),
  y: new Float32Array(MAX_MARKS),
  /** Inside the view and in front of the camera. */
  visible: new Uint8Array(MAX_MARKS),
};

export type Marks = typeof marks;

/**
 * The mark nearest to (x, y) within `radius` px, among visible drones, tracks and the ground
 * station, or −1. Ties keep the later mark, the one drawn on top.
 */
export function pick(m: Marks, x: number, y: number, radius: number): number {
  let best = -1;
  let bestD = radius * radius;
  for (let i = 0; i < m.count; i++) {
    if (!m.visible[i] || m.kind[i] === MARK.ghost) continue;
    const dx = m.x[i] - x;
    const dy = m.y[i] - y;
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}
```

Create `web/src/scene/spriteMaterial.ts`:
```ts
import * as THREE from 'three';
import { COLORS, HALO_ALPHA } from './palette';
import { ATLAS_COLS } from './symbolAtlas';

/**
 * Screen-space symbols (spec §9 rule 2): each instance is a quad centred on a world anchor and a
 * fixed number of CSS pixels across, whatever the camera, drawn over everything. Per instance:
 * `anchor` (world), `cell` (atlas cell), `tint`, `size` (CSS px) and `alpha` (dimming).
 */
export function spriteMaterial(atlas: THREE.Texture, rows: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uAtlas: { value: atlas },
      uGrid: { value: new THREE.Vector2(ATLAS_COLS, rows) },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uHalo: { value: new THREE.Color(COLORS.background) },
      uHaloAlpha: { value: HALO_ALPHA },
      uAttention: { value: new THREE.Color(COLORS.attention) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 anchor;
      attribute float cell;
      attribute vec3 tint;
      attribute float size;
      attribute float alpha;
      uniform vec2 uGrid;
      uniform vec2 uResolution;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        vec4 clip = projectionMatrix * viewMatrix * vec4(anchor, 1.0);
        clip.xy += position.xy * size * 2.0 / uResolution * clip.w;
        gl_Position = clip;
        vec2 at = vec2(mod(cell, uGrid.x), floor(cell / uGrid.x));
        vUv = (at + vec2(position.x + 0.5, 0.5 - position.y)) / uGrid;
        vTint = tint;
        vAlpha = alpha;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      uniform vec3 uHalo;
      uniform float uHaloAlpha;
      uniform vec3 uAttention;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        vec3 m = texture2D(uAtlas, vUv).rgb;
        vec3 rgb = mix(mix(uHalo, vTint, m.r), uAttention, m.b);
        float a = max(max(m.r, m.b), uHaloAlpha * m.g) * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(rgb, a);
        #include <colorspace_fragment>
      }`,
  });
}
```

Create `web/src/scene/symbolAtlas.ts`:
```ts
import * as THREE from 'three';
import { BOX_PX, HALO_PX, SYMBOLS, type Shape, type SymbolSpec } from './symbolGeometry';

/** Atlas cells are rasterized at this many pixels per CSS pixel: crisp up to a 2× display. */
const SCALE = 2;
/** Cells per atlas row. */
export const ATLAS_COLS = 4;

/**
 * Bake every symbol once into a texture: red is the frame's coverage (drawn in the instance's
 * tint), green its halo (drawn in the background colour) and blue the attention mark (drawn in
 * the attention colour). Built once at startup; the frame loop only indexes cells.
 */
export function buildSymbolAtlas(): THREE.DataTexture {
  const cell = BOX_PX * SCALE;
  const rows = Math.ceil(SYMBOLS.length / ATLAS_COLS);
  const width = cell * ATLAS_COLS;
  const height = cell * rows;
  const data = new Uint8Array(width * height * 4);
  const canvas = document.createElement('canvas');
  canvas.width = cell;
  canvas.height = cell;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2D canvas for the symbol atlas');
  ctx.scale(SCALE, SCALE);

  const coverage = (draw: () => void): Uint8ClampedArray => {
    ctx.clearRect(0, 0, BOX_PX, BOX_PX);
    draw();
    return ctx.getImageData(0, 0, cell, cell).data;
  };
  const trace = (s: Shape) => {
    ctx.beginPath();
    s.points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    if (s.closed) ctx.closePath();
  };
  /** Stroke `shapes`, widened by `extra` px on each side for the halo, which `backed` also fills. */
  const paint = (shapes: Shape[], extra: number, backed = false) => {
    ctx.fillStyle = 'white';
    ctx.strokeStyle = 'white';
    ctx.lineJoin = 'round';
    for (const s of shapes) {
      trace(s);
      if (s.fill > 0 || backed) {
        ctx.globalAlpha = backed ? 1 : s.fill;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.setLineDash(s.dashed && extra === 0 ? [4, 3] : []);
      ctx.lineWidth = s.width + 2 * extra;
      ctx.stroke();
    }
  };

  SYMBOLS.forEach((spec: SymbolSpec, i) => {
    const glyph = coverage(() => paint(spec.shapes, 0));
    const halo = spec.halo ? coverage(() => paint([...spec.shapes, ...spec.attention], HALO_PX, spec.backed)) : null;
    const mark = spec.attention.length > 0 ? coverage(() => paint(spec.attention, 0)) : null;
    const x0 = (i % ATLAS_COLS) * cell;
    const y0 = Math.floor(i / ATLAS_COLS) * cell;
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const src = (y * cell + x) * 4 + 3;
        const dst = ((y0 + y) * width + x0 + x) * 4;
        data[dst] = glyph[src];
        data[dst + 1] = halo ? halo[src] : 0;
        data[dst + 2] = mark ? mark[src] : 0;
        data[dst + 3] = 255;
      }
    }
  });

  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
```

Create `web/src/scene/symbolGeometry.ts`:
```ts
/**
 * The operator view's symbols (spec §7.2, §9 rule 2), hand-built after MIL-STD-2525 frame logic:
 * affiliation by frame shape (friendly air, unknown ground, friendly installation), state by
 * fill and modifiers. Each symbol is drawn in a `BOX_PX` square of CSS pixels, centred, as plain
 * shapes this module describes and `symbolAtlas.ts` rasterizes; `symbolGeometry.test.ts` checks
 * their size and stroke width without a browser.
 */

/** Every symbol cell is this many CSS pixels square; the sprite shader draws it at this size. */
export const BOX_PX = 40;
/** Frame strokes, CSS px. */
export const STROKE_PX = 2;
/** The dark halo around every frame, beyond the stroke, CSS px. */
export const HALO_PX = 2;

const C = BOX_PX / 2;

export type Point = [number, number];

/** One outline to stroke (optionally filled or dashed). */
export interface Shape {
  points: Point[];
  closed: boolean;
  /** Fill opacity inside the outline, 0 for none. */
  fill: number;
  dashed: boolean;
  width: number;
}

export interface SymbolSpec {
  name: string;
  /** The frame and its modifiers, in the tint colour. */
  shapes: Shape[];
  /** The attention mark (an unheld track's triangle), in the attention colour. */
  attention: Shape[];
  /** Whether the symbol carries a halo (the truth ghost does not: it is the poorer layer). */
  halo: boolean;
  /** Whether the halo also fills the frame's inside, a dark backing over any terrain. */
  backed: boolean;
}

function shape(points: Point[], opts: Partial<Omit<Shape, 'points'>> = {}): Shape {
  return { points, closed: true, fill: 0, dashed: false, width: STROKE_PX, ...opts };
}

/** Friendly air: a half-ellipse on a flat base, 18 × 14 px. */
function arch(): Point[] {
  const pts: Point[] = [];
  for (let k = 0; k <= 24; k++) {
    const t = (Math.PI * k) / 24;
    pts.push([C + 9 * Math.cos(t), C + 7 - 14 * Math.sin(t)]);
  }
  return pts;
}

/** Unknown ground: a quatrefoil, the outline of four lobes, `2 × (offset + radius)` px across. */
function quatrefoil(grow = 0): Point[] {
  const offset = 3.6;
  const radius = 4.4 + grow;
  const pts: Point[] = [];
  for (let k = 0; k < 96; k++) {
    const a = (2 * Math.PI * k) / 96;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    // The farthest point along this ray on any lobe's circle.
    let r = 0;
    for (const [cx, cy] of [
      [offset, 0],
      [-offset, 0],
      [0, offset],
      [0, -offset],
    ]) {
      const b = dx * cx + dy * cy;
      const disc = b * b - (cx * cx + cy * cy - radius * radius);
      if (disc >= 0) r = Math.max(r, b + Math.sqrt(disc));
    }
    pts.push([C + r * dx, C + r * dy]);
  }
  return pts;
}

function circle(r: number, n = 48): Point[] {
  return Array.from({ length: n }, (_, k): Point => {
    const a = (2 * Math.PI * k) / n;
    return [C + r * Math.cos(a), C + r * Math.sin(a)];
  });
}

function rect(x0: number, y0: number, x1: number, y1: number): Point[] {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

/** The unheld track's attention mark: a 6 px triangle about 3 px above the frame. */
const TRIANGLE: Point[] = [
  [C, 3],
  [C + 3, 8.2],
  [C - 3, 8.2],
];

/** Drone states (spec §7.4 activity): the frame's fill and stroke carry them. */
export type DroneState = 'search' | 'custody' | 'handover' | 'idle';

function drone(state: DroneState): SymbolSpec {
  const frame = arch();
  const shapes = [
    shape(frame, {
      fill: state === 'custody' || state === 'handover' ? 0.35 : 0,
      dashed: state === 'handover',
    }),
  ];
  if (state === 'idle') shapes.push(shape(circle(1.5, 12), { fill: 1 }));
  return { name: `drone-${state}`, shapes, attention: [], halo: true, backed: true };
}

/** A track's state: held (a custody link reaches it), stale (older than `FRESH_S`), high priority. */
function track(held: boolean, stale: boolean, high: boolean): SymbolSpec {
  const shapes = [shape(quatrefoil(), { fill: held ? 0.2 : 0, dashed: stale })];
  if (high) shapes.push(shape(quatrefoil(3), { width: 1.5 }));
  return {
    name: `track-${held ? 'held' : 'unheld'}${stale ? '-stale' : ''}${high ? '-high' : ''}`,
    shapes,
    attention: held ? [] : [shape(TRIANGLE, { fill: 1 })],
    halo: true,
    backed: true,
  };
}

/** Every atlas cell, in cell order: `cellOf` indexes into it. */
export const SYMBOLS: SymbolSpec[] = [
  drone('search'),
  drone('custody'),
  drone('handover'),
  drone('idle'),
  ...[false, true].flatMap((held) =>
    [false, true].flatMap((stale) => [false, true].map((high) => track(held, stale, high))),
  ),
  {
    // Friendly installation: a rectangle with a filled bar on top, 16 × 14 px.
    name: 'ground-station',
    shapes: [shape(rect(C - 8, C - 3, C + 8, C + 7)), shape(rect(C - 8, C - 7, C + 8, C - 3), { fill: 1 })],
    attention: [],
    halo: true,
    backed: true,
  },
  {
    // Truth: a hollow, dashed, haloless unknown-ground frame.
    name: 'ghost',
    shapes: [shape(quatrefoil(), { dashed: true, width: 1.5 })],
    attention: [],
    halo: false,
    backed: false,
  },
  // The ring's halo outlines it without hiding the selected symbol inside.
  { name: 'selection', shapes: [shape(circle(13))], attention: [], halo: true, backed: false },
  { name: 'foot', shapes: [shape(circle(2, 12), { fill: 1 })], attention: [], halo: true, backed: true },
];

const INDEX = new Map(SYMBOLS.map((s, i) => [s.name, i]));

/** The atlas cell of the symbol named `name`. */
export function cellOf(name: string): number {
  const i = INDEX.get(name);
  if (i === undefined) throw new Error(`no symbol ${name}`);
  return i;
}

/** The atlas cell of a drone in state `state`. */
export function droneCell(state: DroneState): number {
  return cellOf(`drone-${state}`);
}

/** The atlas cell of a track. */
export function trackCell(held: boolean, stale: boolean, high: boolean): number {
  return 4 + (held ? 4 : 0) + (stale ? 2 : 0) + (high ? 1 : 0);
}

/** The bounding box of a symbol's frame (stroke centre lines), CSS px: width and height. */
export function frameSize(spec: SymbolSpec): { width: number; height: number } {
  const pts = spec.shapes.flatMap((s) => s.points);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}
```

In `web/src/scene/wideLines.ts`, replace:
```ts
/**
 * Screen-space line segments of a fixed pixel width (WebGL ignores widths above 1 px), with a
 * preallocated position buffer of `capacity` segments, six floats each, so a frame loop can
 * rewrite them without allocating.
 */
export interface WideLines {
  line: LineSegments2;
  geometry: LineSegmentsGeometry;
  material: LineMaterial;
  positions: Float32Array;
  capacity: number;
}
```
with:
```ts
/**
 * Screen-space line segments of a fixed pixel width (WebGL ignores widths above 1 px), with a
 * preallocated position buffer of `capacity` segments, six floats each, so a frame loop can
 * rewrite them without allocating. With `vertexColors`, `colors` holds each segment's two
 * endpoint colours (linear RGB, six floats) in place of the single `color`.
 */
export interface WideLines {
  line: LineSegments2;
  geometry: LineSegmentsGeometry;
  material: LineMaterial;
  positions: Float32Array;
  colors: Float32Array | null;
  capacity: number;
}
```

In `web/src/scene/wideLines.ts`, replace:
```ts
  renderOrder: number;
  /** Hidden behind terrain when true (roads, areas); drawn over everything when false. */
  depthTest: boolean;
}

export function wideLines(capacity: number, style: WideLineStyle): WideLines {
  const positions = new Float32Array(Math.max(1, capacity) * 6);
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(positions);
  const material = new LineMaterial({
    color: style.color,
    linewidth: style.widthPx,
    transparent: true,
    opacity: style.opacity,
    depthTest: style.depthTest,
```
with:
```ts
  renderOrder: number;
  /** Hidden behind terrain when true (roads, areas); drawn over everything when false. */
  depthTest: boolean;
  vertexColors?: boolean;
}

export function wideLines(capacity: number, style: WideLineStyle): WideLines {
  const positions = new Float32Array(Math.max(1, capacity) * 6);
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(positions);
  const colors = style.vertexColors ? new Float32Array(positions.length) : null;
  if (colors) geometry.setColors(colors);
  const material = new LineMaterial({
    color: style.color,
    linewidth: style.widthPx,
    vertexColors: style.vertexColors ?? false,
    transparent: true,
    opacity: style.opacity,
    depthTest: style.depthTest,
```

In `web/src/scene/wideLines.ts`, replace:
```ts
  line.frustumCulled = false;
  line.renderOrder = style.renderOrder;
  geometry.instanceCount = 0;
  return { line, geometry, material, positions, capacity };
}

/** Show the first `count` segments of `positions`, for a canvas `width × height` px. */
```
with:
```ts
  line.frustumCulled = false;
  line.renderOrder = style.renderOrder;
  geometry.instanceCount = 0;
  return { line, geometry, material, positions, colors, capacity };
}

/** Show the first `count` segments of `positions`, for a canvas `width × height` px. */
```

In `web/src/scene/wideLines.ts`, after:
```ts
  w.geometry.instanceCount = Math.min(count, w.capacity);
  const start = w.geometry.getAttribute('instanceStart') as unknown as { data: { needsUpdate: boolean } };
  start.data.needsUpdate = true;
```
insert:
```ts
  if (w.colors) {
    const color = w.geometry.getAttribute('instanceColorStart') as unknown as { data: { needsUpdate: boolean } };
    color.data.needsUpdate = true;
  }
```

In `web/src/state/store.ts`, after:
```ts
/** The tactical map (default) or 3D perspective (spec §7.2). */
export type ViewMode = 'map' | '3d';

```
insert:
```ts
/** What the operator selected: a drone by id, or an operator track by identity. */
export type Selection = { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number };

```

In `web/src/state/store.ts`, replace:
```ts
  currAt: number;
  rate: number;
  playing: boolean;
  selectedDrone: number | null;
  /** The timeline's events from tick 0 to the simulated horizon (spec §7.5). */
  events: SimEvent[];
  viewMode: ViewMode;
```
with:
```ts
  currAt: number;
  rate: number;
  playing: boolean;
  selection: Selection | null;
  /** The timeline's events from tick 0 to the simulated horizon (spec §7.5). */
  events: SimEvent[];
  viewMode: ViewMode;
```

In `web/src/state/store.ts`, replace:
```ts
  pause(): void;
  setRate(rate: number): void;
  seek(tick: number): Promise<void>;
  select(id: number | null): void;
}

export const useStore = create<SkeinState>()((set, get) => ({
```
with:
```ts
  pause(): void;
  setRate(rate: number): void;
  seek(tick: number): Promise<void>;
  select(selection: Selection | null): void;
}

export const useStore = create<SkeinState>()((set, get) => ({
```

In `web/src/state/store.ts`, replace:
```ts
  currAt: 0,
  rate: RATES[1],
  playing: false,
  selectedDrone: null,
  events: [],
  viewMode: 'map',
  setViewMode: (viewMode) => set({ viewMode }),
```
with:
```ts
  currAt: 0,
  rate: RATES[1],
  playing: false,
  selection: null,
  events: [],
  viewMode: 'map',
  setViewMode: (viewMode) => set({ viewMode }),
```

In `web/src/state/store.ts`, replace:
```ts
  seek: async (tick) => {
    await get().transport?.seek(tick);
  },
  select: (id) => set({ selectedDrone: id }),
}));
```
with:
```ts
  seek: async (tick) => {
    await get().transport?.seek(tick);
  },
  select: (selection) => set({ selection }),
}));
```

In `web/src/transport/frame.ts`, after:
```ts
/** Field offsets within one fleet-picture entry. */
export const FLEET = { id: 0, e: 1, n: 2, u: 3, age: 4 } as const;

```
insert:
```ts
/** Field offsets within one drone; `activity` is 0 idle, 1 patrol, 2 search, 3 custody, 4 handover. */
export const DRONE = { e: 0, n: 1, u: 2, heading: 3, speed: 4, activity: 5 } as const;

```

In `web/src/transport/frame.ts`, replace:
```ts
  return a + d * t;
}

/** Write the interpolation a→b into `out`. When entity counts differ, copy `b`. */
export function interpolateInto(
  out: Float32Array,
  a: Float32Array,
```
with:
```ts
  return a + d * t;
}

/**
 * Write the interpolation a→b into `out`. The field at `angleOffset` interpolates along the
 * shorter arc; fields from `copyFrom` on (codes and identities) are copied from `b`. When entity
 * counts differ, copy `b`.
 */
export function interpolateInto(
  out: Float32Array,
  a: Float32Array,
```

In `web/src/transport/frame.ts`, after:
```ts
  stride: number,
  angleOffset: number,
  t: number,
```
insert:
```ts
  copyFrom = stride,
```

In `web/src/transport/frame.ts`, replace:
```ts
  }
  const n = Math.min(out.length, b.length);
  for (let i = 0; i < n; i++) {
    out[i] = i % stride === angleOffset ? lerpAngle(a[i], b[i], t) : a[i] + (b[i] - a[i]) * t;
  }
}

/**
 * Interpolate the operator picture a→b into `out`, matching tracks by identity: both frames list
 * tracks in ascending (origin, seq) order, so one pass pairs them. A track only in `b` is copied.
 * Returns the number of tracks written (those of `b`, up to the capacity of `out`).
 */
export function interpolateTracksInto(out: Float32Array, a: Float32Array, b: Float32Array, t: number): number {
  const s = TRACK_STRIDE;
```
with:
```ts
  }
  const n = Math.min(out.length, b.length);
  for (let i = 0; i < n; i++) {
    const k = i % stride;
    if (k >= copyFrom) out[i] = b[i];
    else out[i] = k === angleOffset ? lerpAngle(a[i], b[i], t) : a[i] + (b[i] - a[i]) * t;
  }
}

/**
 * Interpolate the operator picture a→b into `out`, matching tracks by identity: both frames list
 * tracks in ascending (origin, seq) order, so one pass pairs them. A track only in `b` is copied,
 * and so is the high-priority flag. Returns the number of tracks written (those of `b`, up to the
 * capacity of `out`).
 */
export function interpolateTracksInto(out: Float32Array, a: Float32Array, b: Float32Array, t: number): number {
  const s = TRACK_STRIDE;
```

In `web/src/transport/frame.ts`, replace:
```ts
    const match = j < na && a[oa] === origin && a[oa + 1] === seq;
    out[ob] = origin;
    out[ob + 1] = seq;
    for (let k = 2; k < s; k++) out[ob + k] = match ? a[oa + k] + (b[ob + k] - a[oa + k]) * t : b[ob + k];
  }
  return n;
}
```
with:
```ts
    const match = j < na && a[oa] === origin && a[oa + 1] === seq;
    out[ob] = origin;
    out[ob + 1] = seq;
    for (let k = 2; k < s; k++) {
      out[ob + k] = match && k < TRACK.high ? a[oa + k] + (b[ob + k] - a[oa + k]) * t : b[ob + k];
    }
  }
  return n;
}
```

In `web/src/ui/keys.ts`, after:
```ts
  return [
    { key: 'm', label: 'Tactical map', run: () => s.setViewMode('map') },
    { key: 'p', label: '3D perspective', run: () => s.setViewMode('3d') },
```
insert:
```ts
    { key: 'escape', label: 'Clear the selection', run: () => s.select(null) },
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd web && npx vitest run && cd ..`
Expected: PASS, including:
- `symbols (spec §9 rule 2)`: every frame is at least 14 px across, stroked at least 1.5 px and fits its cell with its halo; the 2525 sizes; state as fill and stroke;
- `pick`: the nearest symbol within the radius; hidden symbols and truth ghosts are skipped, and the one drawn on top is preferred;
- the link tests on fleet positions;
- `copies codes and identities from the newer frame instead of blending them`.

- [ ] **Step 5: Run the web checks and capture the screenshots**

```bash
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
CAPTURE=1 npx playwright test --grep @capture && ls captures/m1c && cd ..
```

Expected: all pass, including the smoke test `symbols are drawn for the fleet and the picture, and a click selects a drone`: by 3 s all 50 drones are drawn where the ground station sees them, a click on a drone's mark selects a drone within 14 px of it, and `Escape` clears the selection. `captures/m1c` holds:
- `valley-watch-3100.png`: haloed blue drone frames, filled where they hold custody, yellow track frames, links from drones to tracks, and no true vehicle positions;
- `valley-watch-3100-selected.png`: the first custodian with its white ring;
- `valley-watch-3100-3d.png`: symbols the same size in 3D, with height stalks.

Attach the paths to the task report.

- [ ] **Step 6: Commit**

```bash
git add web/src/main.tsx web/src/scene/Drones.tsx web/src/scene/GroundStation.tsx \
  web/src/scene/Links.tsx web/src/scene/Scene.tsx web/src/scene/Stalks.tsx \
  web/src/scene/Symbols.tsx web/src/scene/Tracks.tsx web/src/scene/Vehicles.tsx \
  web/src/scene/frameCache.ts web/src/scene/linkSegments.ts web/src/scene/marks.ts \
  web/src/scene/spriteMaterial.ts web/src/scene/symbolAtlas.ts web/src/scene/symbolGeometry.ts \
  web/src/scene/wideLines.ts web/src/state/store.ts web/src/transport/frame.ts \
  web/src/ui/keys.ts web/e2e/capture.spec.ts web/e2e/smoke.spec.ts \
  web/src/scene/linkSegments.test.ts web/src/scene/marks.test.ts \
  web/src/scene/symbolGeometry.test.ts web/src/transport/frame.test.ts
git commit -m "feat(web): screen-space symbols, height stalks, picking and selection"
```

---


### Task 11: Collision-aware labels, zoom tiers and badges

**Files:**
- Modify: `web/src/scene/Scene.tsx`
- Modify: `web/src/scene/Symbols.tsx`
- Modify: `web/src/scene/marks.ts`
- Create: `web/src/ui/LabelLayer.tsx`
- Modify: `web/src/ui/app.css`
- Create: `web/src/ui/labelSolver.ts`
- Create: `web/src/ui/labels.ts`
- Modify: `web/e2e/smoke.spec.ts`
- Create: `web/src/ui/labelSolver.test.ts`
- Create: `web/src/ui/labels.test.ts`

**Interfaces:**
- Consumes: Task 10's `marks` (each symbol's kind, identity and screen position) and `frameCache`; Task 9's `view.mpp`; Task 8's `FRESH_S`, `trackColorInto` and `LINE_PX.labelLeader`.
- Produces:
  - `web/src/ui/labelSolver.ts` (pure, allocation-free): `LabelBuffers` and `labelBuffers()` (preallocated for `MAX_LABELS = 320` labels and `MAX_OBSTACLES = 1024` symbol boxes), `solveLabels(b, width, height)`, `SLOTS`, `NEAR_GAP_PX`, `FAR_GAP_PX`.
  - `web/src/ui/labels.ts` (pure): `Tier` and `tierOf(mpp)` (far above 16 m/px, middle above 5, near at 5 or less); `PRIORITY` (selected 10, high priority 8, alert 6, held 4, area 3, station 3, search 2, ghost 1); `LabelText`; `trackLabel(origin, seq, ageS, held, high)`, `droneLabel(id, activity, aglM, tier)`, `badgeText(custody, searching)`; `ACTIVITY`, `BADGE_BUCKET_PX`, `BADGE_MIN`.
  - `web/src/ui/LabelLayer.tsx`: a pool of 320 DOM labels over the stage, placed every frame after the symbols (`LabelDriver`), with leader lines for displaced labels. It publishes `data-tier` and `data-hidden-high` (labels of priority 6 or more that found no place) for the tests.
  - `marks.state` (a drone's activity; a track's `TRACK_HELD`/`TRACK_HIGH` flags) and `marks.value` (a drone's height above ground; a track's age).

Spec §9 rules 4 and 5: labels never overlap, higher priority wins space (selected > high priority > alerts > others), low priority hides first, displaced labels get leader lines; detail follows zoom.

**What labels say.**
- A track is named `T12.3`, origin drone 12 and sequence 3, so the name shows its provenance. A second line appears only for an exception: `unheld` (amber), `stale 17 s` (in the ramp colour), `HIGH`.
- A drone is `D12`, with its altitude (`180 m`) at the near tier and `handover` while handing over.
- At the middle tier, searching drones become cluster badges (`6 searching`); at the far tier every drone does, and only tracks that need the operator keep a label.
- Labels are 12 px in the app's one family, on a dark pill. Their figures change at most twice a second: text is recomputed every 500 ms.

**The solver.** It takes labels in falling priority, ties by index, with a stable insertion sort; there are a few hundred at most. Each label tries its previous slot first, so labels do not flip between frames, then eight slots in order: right, left, above and below at 6 px from its symbol, then the same four at 24 px with a leader line. It takes the first slot that stays on screen and clears every placed label and every symbol except its own. A label that finds none hides.

Overlap tests use 64 px screen buckets. Each placed box is indexed in every bucket it touches, so a test reads only the boxes near it. The work per frame is at most labels × 9 slots × the boxes in the buckets a label touches, over buffers allocated once.

- [ ] **Step 1: Write the failing tests**

In `web/e2e/smoke.spec.ts`, after:
```ts
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
});

```
insert:
```ts
test('labels never overlap on the default map, and every alert keeps its label', async ({ page }) => {
  // 1600 × 900: the default framing shows the middle tier (13.6 m per px).
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  await page.waitForTimeout(1000);
  const result = await page.evaluate(() => {
    const boxes = Array.from(document.querySelectorAll<HTMLElement>('.label:not([hidden])')).map((el) =>
      el.getBoundingClientRect(),
    );
    let overlaps = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlaps++;
      }
    }
    const layer = document.querySelector<HTMLElement>('[data-testid="labels"]')!;
    return { shown: boxes.length, overlaps, hiddenHigh: layer.dataset.hiddenHigh, tier: layer.dataset.tier };
  });
  expect(result.shown).toBeGreaterThan(10);
  expect(result.overlaps).toBe(0);
  expect(result.hiddenHigh).toBe('0');
  expect(result.tier).toBe('mid');
});

```

Create `web/src/ui/labelSolver.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { type LabelBuffers, NEAR_GAP_PX, labelBuffers, solveLabels } from './labelSolver';

/** Add a label anchored at (x, y) beside a symbol of half-size 9, `w × h` px, at `priority`. */
function label(b: LabelBuffers, x: number, y: number, priority: number, w = 40, h = 18): number {
  const i = b.count++;
  b.ax[i] = x;
  b.ay[i] = y;
  b.r[i] = 9;
  b.w[i] = w;
  b.h[i] = h;
  b.priority[i] = priority;
  b.own[i] = -1;
  return i;
}

function obstacle(b: LabelBuffers, x: number, y: number, half = 9): number {
  const k = b.obstacles++;
  b.ob.set([x - half, y - half, x + half, y + half], k * 4);
  return k;
}

function overlaps(b: LabelBuffers): number {
  let n = 0;
  for (let i = 0; i < b.count; i++) {
    for (let j = i + 1; j < b.count; j++) {
      if (b.slot[i] < 0 || b.slot[j] < 0) continue;
      const hit = b.x[i] < b.x[j] + b.w[j] && b.x[i] + b.w[i] > b.x[j] && b.y[i] < b.y[j] + b.h[j] && b.y[i] + b.h[i] > b.y[j];
      if (hit) n++;
    }
  }
  return n;
}

describe('solveLabels', () => {
  test('puts a lone label to the right of its symbol', () => {
    const b = labelBuffers();
    const i = label(b, 100, 100, 4);
    solveLabels(b, 800, 600);
    expect(b.slot[i]).toBe(0);
    expect(b.x[i]).toBe(100 + 9 + NEAR_GAP_PX);
    expect(b.y[i]).toBe(100 - 9);
  });

  test('never overlaps, and hides the lowest priority first when space runs out', () => {
    const b = labelBuffers();
    // Twenty symbols stacked 4 px apart: nowhere near enough room for twenty labels.
    for (let k = 0; k < 20; k++) {
      label(b, 400, 300 + 4 * k, k === 13 ? 10 : 2);
      obstacle(b, 400, 300 + 4 * k);
    }
    for (let k = 0; k < 20; k++) b.own[k] = k;
    solveLabels(b, 800, 600);
    expect(overlaps(b)).toBe(0);
    const shown = Array.from(b.slot.subarray(0, 20)).filter((s) => s >= 0).length;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(20);
    // The selected label (priority 10) always finds a place.
    expect(b.slot[13]).toBeGreaterThanOrEqual(0);
  });

  test('keeps a label in its previous slot while that slot stays free', () => {
    const b = labelBuffers();
    const i = label(b, 100, 100, 4);
    b.prev[i] = 3; // below
    solveLabels(b, 800, 600);
    expect(b.slot[i]).toBe(3);
  });

  test('avoids other symbols and the viewport edge but may touch its own symbol', () => {
    const b = labelBuffers();
    // Another symbol blocks the right slot; the left one is free.
    const i = label(b, 100, 100, 4);
    b.own[i] = obstacle(b, 100, 100);
    obstacle(b, 140, 100, 12);
    // At the right edge of the viewport the right slot would leave the screen.
    const j = label(b, 790, 300, 4);
    solveLabels(b, 800, 600);
    expect(b.slot[i]).toBe(1);
    expect(b.slot[j]).toBe(1);
  });
});
```

Create `web/src/ui/labels.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { ACTIVITY, PRIORITY, badgeText, droneLabel, tierOf, trackLabel } from './labels';

describe('label tiers (spec §9 rule 5)', () => {
  test('detail follows zoom', () => {
    expect(tierOf(20)).toBe('far');
    expect(tierOf(13)).toBe('mid');
    expect(tierOf(16)).toBe('mid');
    expect(tierOf(5)).toBe('near');
    expect(tierOf(2)).toBe('near');
  });

  test('searching drones become badges at the middle tier, every drone at the far tier', () => {
    expect(droneLabel(12, ACTIVITY.search, 250, 'mid')).toBeNull();
    expect(droneLabel(12, ACTIVITY.custody, 180, 'mid')).toEqual({ line1: 'D12', line2: '', tone: 'plain', priority: PRIORITY.held });
    expect(droneLabel(12, ACTIVITY.custody, 180, 'far')).toBeNull();
    // Near: everything labelled, with the altitude above ground.
    expect(droneLabel(7, ACTIVITY.search, 249.6, 'near')?.line2).toBe('250 m');
    expect(droneLabel(7, ACTIVITY.handover, 150, 'mid')).toEqual({ line1: 'D7', line2: 'handover', tone: 'plain', priority: PRIORITY.alert });
  });
});

describe('track labels', () => {
  test('name the provenance and flag only exceptions', () => {
    expect(trackLabel(12, 3, 0.4, true, false)).toEqual({ line1: 'T12.3', line2: '', tone: 'plain', priority: PRIORITY.held });
    expect(trackLabel(12, 3, 0.4, false, false)).toEqual({ line1: 'T12.3', line2: 'unheld', tone: 'attention', priority: PRIORITY.alert });
    expect(trackLabel(12, 3, 14.7, true, false)).toEqual({ line1: 'T12.3', line2: 'stale 14 s', tone: 'ramp', priority: PRIORITY.alert });
    expect(trackLabel(12, 3, 1, true, true)).toEqual({ line1: 'T12.3', line2: 'HIGH', tone: 'plain', priority: PRIORITY.high });
  });

  test('outrank each other as selected > high priority > alerts > the rest', () => {
    expect(PRIORITY.selected).toBeGreaterThan(PRIORITY.high);
    expect(PRIORITY.high).toBeGreaterThan(PRIORITY.alert);
    expect(PRIORITY.alert).toBeGreaterThan(PRIORITY.held);
    expect(PRIORITY.held).toBeGreaterThan(PRIORITY.search);
  });
});

describe('badges', () => {
  test('count what they stand for', () => {
    expect(badgeText(0, 6)).toBe('6 searching');
    expect(badgeText(4, 2)).toBe('4 custody · 2 searching');
    expect(badgeText(3, 0)).toBe('3 custody');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd web && npx vitest run src/ui/labelSolver.test.ts src/ui/labels.test.ts && cd ..`
Expected: FAIL, 2 of 2 files cannot load: `Cannot find module './labelSolver'` and `Cannot find module './labels'`.

- [ ] **Step 3: Write the solver, the label text and the label layer**

In `web/src/scene/Scene.tsx`, after:
```tsx
import { type PointerEvent, useRef } from 'react';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
```
insert:
```tsx
import { LabelDriver, LabelLayer } from '../ui/LabelLayer';
```

In `web/src/scene/Scene.tsx`, replace:
```tsx
        <Links />
        <Stalks session={session} />
        <Symbols session={session} />
      </Canvas>
      <StageChrome />
    </div>
  );
```
with:
```tsx
        <Links />
        <Stalks session={session} />
        <Symbols session={session} />
        <LabelDriver />
      </Canvas>
      <LabelLayer session={session} />
      <StageChrome />
    </div>
  );
```

Replace the contents of `web/src/scene/Symbols.tsx` with:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { MAX_TRACKS, findFleet, frameCache } from './frameCache';
import { findTrack } from './linkSegments';
import { MARK, MAX_MARKS, type MarkKind, TRACK_HELD, TRACK_HIGH, marks } from './marks';
import { COLORS, FRESH_S, trackColorInto } from './palette';
import { spriteMaterial } from './spriteMaterial';
import { ATLAS_COLS, buildSymbolAtlas } from './symbolAtlas';
import { BOX_PX, type DroneState, SYMBOLS, cellOf, droneCell, trackCell } from './symbolGeometry';
import { LIFT_M } from './Tracks';

/** A drone's foot is drawn only when its stalk is at least this long on screen, px. */
const FOOT_MIN_STALK_PX = 12;

function droneState(activity: number): DroneState {
  if (activity === 2) return 'search';
  if (activity === 3) return 'custody';
  if (activity === 4) return 'handover';
  return 'idle';
}

/**
 * The instance buffers of the symbol layer, and where each symbol lands on screen (`marks`).
 * Allocated once; `put` writes one symbol without allocating.
 */
class SymbolWriter {
  readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly anchor: THREE.InstancedBufferAttribute;
  private readonly cell: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly size: THREE.InstancedBufferAttribute;
  private readonly alpha: THREE.InstancedBufferAttribute;
  private readonly v = new THREE.Vector3();
  private camera: THREE.Camera | null = null;
  private width = 1;
  private height = 1;
  private k = 0;

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry.setIndex(quad.getIndex());
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    const attr = (name: string, n: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute(name, a);
      return a;
    };
    this.anchor = attr('anchor', 3);
    this.cell = attr('cell', 1);
    this.tint = attr('tint', 3);
    this.size = attr('size', 1);
    this.alpha = attr('alpha', 1);
    this.geometry.instanceCount = 0;
  }

  begin(camera: THREE.Camera, width: number, height: number): void {
    this.camera = camera;
    this.width = width;
    this.height = height;
    this.k = 0;
    marks.count = 0;
  }

  /** Where the world point lands on screen, px, into `out` (x, y, and whether it is visible). */
  project(x: number, y: number, z: number, out: Float32Array): void {
    this.v.set(x, y, z).project(this.camera!);
    out[0] = ((this.v.x + 1) / 2) * this.width;
    out[1] = ((1 - this.v.y) / 2) * this.height;
    out[2] = Math.abs(this.v.x) <= 1 && Math.abs(this.v.y) <= 1 && Math.abs(this.v.z) <= 1 ? 1 : 0;
  }

  /** One symbol; with a `kind`, also a mark identified by `a`, `b` and its label data. */
  put(x: number, y: number, z: number, cell: number, color: THREE.Color, alpha: number, kind: MarkKind | 0, a = 0, b = 0, state = 0, value = 0): void {
    const k = this.k;
    if (k >= MAX_MARKS) return;
    this.anchor.setXYZ(k, x, y, z);
    this.cell.setX(k, cell);
    this.tint.setXYZ(k, color.r, color.g, color.b);
    this.size.setX(k, BOX_PX);
    this.alpha.setX(k, alpha);
    this.k++;
    if (kind === 0) return;
    const m = marks.count++;
    this.project(x, y, z, screen);
    marks.kind[m] = kind;
    marks.a[m] = a;
    marks.b[m] = b;
    marks.state[m] = state;
    marks.value[m] = value;
    marks.x[m] = screen[0];
    marks.y[m] = screen[1];
    marks.visible[m] = screen[2];
  }

  end(): void {
    this.geometry.instanceCount = this.k;
    this.anchor.needsUpdate = true;
    this.cell.needsUpdate = true;
    this.tint.needsUpdate = true;
    this.size.needsUpdate = true;
    this.alpha.needsUpdate = true;
  }
}

const screen = new Float32Array(3);
const ground = new Float32Array(3);

/**
 * Every symbol in one draw call (spec §7.2, §9 rule 2): the ground station, the operator picture's
 * tracks, the fleet as the ground station sees it (each drone with its foot on the ground where
 * the stalk shows) and the selection ring. Each is a constant-size screen-space sprite with a
 * dark halo. Where each lands on screen is published in `marks` for picking and labels.
 */
export function Symbols({ session }: { session: SessionInfo }) {
  const res = useMemo(() => {
    const atlas = buildSymbolAtlas();
    const material = spriteMaterial(atlas, Math.ceil(SYMBOLS.length / ATLAS_COLS));
    const writer = new SymbolWriter();
    const mesh = new THREE.Mesh(writer.geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    return {
      atlas,
      material,
      writer,
      mesh,
      held: new Uint8Array(MAX_TRACKS),
      friendly: new THREE.Color(COLORS.friendly),
      selection: new THREE.Color(COLORS.selection),
      trackColor: new THREE.Color(),
    };
  }, []);
  useEffect(
    () => () => {
      res.atlas.dispose();
      res.material.dispose();
      res.writer.geometry.dispose();
    },
    [res],
  );
  const station = useMemo(() => {
    const { e, n } = session.scenario.ground_station;
    const { header, heights } = session.terrain;
    return { e, n, u: heightAt(header, heights, e, n) + LIFT_M };
  }, [session]);

  useFrame((state) => {
    const c = frameCache;
    const w = res.writer;
    const { selection } = useStore.getState();
    const { header, heights } = session.terrain;
    w.begin(state.camera, state.size.width, state.size.height);
    w.put(station.e, station.u, -station.n, cellOf('ground-station'), res.friendly, 1, MARK.station);

    // Tracks: held when a custody link reaches them (spec §7.2).
    res.held.fill(0, 0, c.trackCount);
    for (let i = 0; i + LINK_STRIDE <= c.links.length; i += LINK_STRIDE) {
      const t = findTrack(c.tracks, c.trackCount, c.links[i + LINK.origin], c.links[i + LINK.seq]);
      if (t >= 0) res.held[t] = 1;
    }
    for (let i = 0; i < c.trackCount; i++) {
      const o = i * TRACK_STRIDE;
      const age = c.tracks[o + TRACK.age];
      const held = res.held[i] === 1;
      const high = c.tracks[o + TRACK.high] === 1;
      trackColorInto(res.trackColor, age);
      const flags = (held ? TRACK_HELD : 0) | (high ? TRACK_HIGH : 0);
      const cell = trackCell(held, age > FRESH_S, high);
      const e = c.tracks[o + TRACK.e];
      const n = c.tracks[o + TRACK.n];
      const u = c.tracks[o + TRACK.u] + LIFT_M;
      w.put(e, u, -n, cell, res.trackColor, 1, MARK.track, c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq], flags, age);
    }

    // The fleet where the ground station sees it; the state from each drone's activity. A foot
    // marks the ground under a drone only where its stalk shows: looking straight down, the foot
    // would sit inside the drone's frame and read as the idle marker.
    const foot = cellOf('foot');
    for (let i = 0; i < c.fleetCount; i++) {
      const o = i * FLEET_STRIDE;
      const id = c.fleet[o + FLEET.id];
      const e = c.fleet[o + FLEET.e];
      const n = c.fleet[o + FLEET.n];
      const u = c.fleet[o + FLEET.u];
      const h = heightAt(header, heights, e, n);
      w.project(e, u, -n, screen);
      w.project(e, h, -n, ground);
      if (Math.hypot(ground[0] - screen[0], ground[1] - screen[1]) >= FOOT_MIN_STALK_PX) {
        w.put(e, h, -n, foot, res.friendly, 0.8, 0);
      }
      const d = id - 1;
      const activity = d >= 0 && d < c.droneCount ? c.drones[d * DRONE_STRIDE + DRONE.activity] : 0;
      w.put(e, u, -n, droneCell(droneState(activity)), res.friendly, 1, MARK.drone, id, 0, activity, u - h);
    }

    // The selection ring, last so it sits on top.
    const ring = cellOf('selection');
    if (selection?.kind === 'drone') {
      const f = findFleet(c.fleet, c.fleetCount, selection.id);
      if (f >= 0) {
        const o = f * FLEET_STRIDE;
        w.put(c.fleet[o + FLEET.e], c.fleet[o + FLEET.u], -c.fleet[o + FLEET.n], ring, res.selection, 1, 0);
      }
    } else if (selection?.kind === 'track') {
      const t = findTrack(c.tracks, c.trackCount, selection.origin, selection.seq);
      if (t >= 0) {
        const o = t * TRACK_STRIDE;
        w.put(c.tracks[o + TRACK.e], c.tracks[o + TRACK.u] + LIFT_M, -c.tracks[o + TRACK.n], ring, res.selection, 1, 0);
      }
    }
    w.end();
    res.material.uniforms.uResolution.value.set(state.size.width, state.size.height);
  });

  return <primitive object={res.mesh} />;
}
```

In `web/src/scene/marks.ts`, replace:
```ts
  y: new Float32Array(MAX_MARKS),
  /** Inside the view and in front of the camera. */
  visible: new Uint8Array(MAX_MARKS),
};

export type Marks = typeof marks;

/**
```
with:
```ts
  y: new Float32Array(MAX_MARKS),
  /** Inside the view and in front of the camera. */
  visible: new Uint8Array(MAX_MARKS),
  /** A drone's activity code; a track's flags (`TRACK_HELD`, `TRACK_HIGH`). */
  state: new Uint8Array(MAX_MARKS),
  /** A drone's height above ground, m; a track's age, s. */
  value: new Float32Array(MAX_MARKS),
};

/** Track flags in `marks.state`. */
export const TRACK_HELD = 1;
export const TRACK_HIGH = 2;

export type Marks = typeof marks;

/**
```

Create `web/src/ui/LabelLayer.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { centroid } from '../scene/areaLines';
import { view } from '../scene/CameraRig';
import { heightAt } from '../scene/coords';
import { LINE_PX } from '../scene/lineWidths';
import { MARK, TRACK_HELD, TRACK_HIGH, marks } from '../scene/marks';
import { trackColorInto } from '../scene/palette';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { MAX_LABELS, MAX_OBSTACLES, type LabelBuffers, labelBuffers, solveLabels } from './labelSolver';
import {
  ACTIVITY,
  BADGE_BUCKET_PX,
  BADGE_MIN,
  type LabelText,
  PRIORITY,
  type Tier,
  badgeText,
  droneLabel,
  tierOf,
  trackLabel,
} from './labels';

/** Label text: one type family at 12 px (spec §9 rule 7), the same stack as `app.css`. */
const FONT = "12px Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
const LINE_H = 16;
const PAD_X = 4;
const PAD_Y = 1;
/** Symbols' frames reach this far from their centre, px: labels start beyond them. */
const SYMBOL_HALF = 10;
/** Figures in labels change at most twice a second (spec §9 rule 7). */
const TEXT_REFRESH_MS = 500;
const MAX_BUCKET_SIDE = 64;

/** Numeric label keys: kind in the high digits, identity below. */
const KEY_TRACK = 1e10;
const KEY_DRONE = 2e10;
const KEY_STATION = 3e10;
const KEY_BADGE = 4e10;
const KEY_AREA = 5e10;

interface Pooled {
  el: HTMLDivElement;
  l1: HTMLSpanElement;
  l2: HTMLSpanElement;
  line: SVGLineElement;
  /** What it shows now, so the DOM is written only on change. */
  key: number;
  line1: string;
  line2: string;
}

/** The label layer's state, allocated once. */
interface LabelState {
  b: LabelBuffers;
  keys: Float64Array;
  texts: (LabelText | null)[];
  /** Label text by key, recomputed at most every `TEXT_REFRESH_MS`. */
  cache: Map<number, LabelText | null>;
  refreshedAt: number;
  widths: Map<string, number>;
  ctx: CanvasRenderingContext2D;
  color: THREE.Color;
  bucketCustody: Uint16Array;
  bucketSearch: Uint16Array;
  bucketX: Float32Array;
  bucketY: Float32Array;
  areas: { label: LabelText; x: number; y: number; z: number }[];
  v: THREE.Vector3;
}

/** The per-frame update the canvas calls (`LabelDriver`), registered by `LabelLayer`. */
const driver: { update: ((camera: THREE.Camera, width: number, height: number) => void) | null } = { update: null };

/** Inside the canvas, mounted last: place the labels once the symbols are drawn this frame. */
export function LabelDriver() {
  useFrame((state) => driver.update?.(state.camera, state.size.width, state.size.height));
  return null;
}

function textWidth(st: LabelState, text: string): number {
  let w = st.widths.get(text);
  if (w === undefined) {
    w = Math.ceil(st.ctx.measureText(text).width);
    st.widths.set(text, w);
  }
  return w;
}

/**
 * The label layer (spec §9 rules 4, 5 and 7): a fixed pool of DOM labels over the stage, placed
 * every frame by `solveLabels` so none overlaps another label or a symbol. Detail follows zoom:
 * at the far tier drones become cluster badges, at the middle tier searching drones do, and near
 * everything is labelled with its altitude. Positions are written straight to the DOM; text only
 * when it changes, and figures at most twice a second.
 */
export function LabelLayer({ session }: { session: SessionInfo }) {
  const root = useRef<HTMLDivElement>(null);
  const leaders = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const host = root.current;
    const svg = leaders.current;
    const ctx = document.createElement('canvas').getContext('2d');
    if (!host || !svg || !ctx) return;
    ctx.font = FONT;
    const pool: Pooled[] = Array.from({ length: MAX_LABELS }, () => {
      const el = document.createElement('div');
      el.className = 'label';
      el.hidden = true;
      const l1 = document.createElement('span');
      const l2 = document.createElement('span');
      l2.className = 'l2';
      el.append(l1, l2);
      host.append(el);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('stroke-width', String(LINE_PX.labelLeader));
      line.style.display = 'none';
      svg.append(line);
      return { el, l1, l2, line, key: -1, line1: '', line2: '' };
    });
    const { header, heights } = session.terrain;
    const st: LabelState = {
      b: labelBuffers(),
      keys: new Float64Array(MAX_LABELS).fill(-1),
      texts: new Array<LabelText | null>(MAX_LABELS).fill(null),
      cache: new Map(),
      refreshedAt: -Infinity,
      widths: new Map(),
      ctx,
      color: new THREE.Color(),
      bucketCustody: new Uint16Array(MAX_BUCKET_SIDE * MAX_BUCKET_SIDE),
      bucketSearch: new Uint16Array(MAX_BUCKET_SIDE * MAX_BUCKET_SIDE),
      bucketX: new Float32Array(MAX_BUCKET_SIDE * MAX_BUCKET_SIDE),
      bucketY: new Float32Array(MAX_BUCKET_SIDE * MAX_BUCKET_SIDE),
      areas: (session.scenario.areas ?? []).map((a) => {
        const c = centroid(a.polygon);
        const label: LabelText = { line1: `${a.name} · P${a.priority}`, line2: '', tone: 'plain', priority: PRIORITY.area };
        return { label, x: c.e, y: heightAt(header, heights, c.e, c.n), z: -c.n };
      }),
      v: new THREE.Vector3(),
    };
    driver.update = (camera, w, h) => update(st, pool, host, camera, w, h);
    return () => {
      driver.update = null;
      for (const p of pool) {
        p.el.remove();
        p.line.remove();
      }
    };
  }, [session]);

  return (
    <div ref={root} className="labels" data-testid="labels">
      <svg ref={leaders} className="leaders" />
    </div>
  );
}

/** Add one label to the solver's input at `priority`; −1 when the pool is full. */
function add(st: LabelState, key: number, text: LabelText, priority: number, x: number, y: number, r: number, own: number): number {
  const b = st.b;
  if (b.count >= MAX_LABELS) return -1;
  const i = b.count++;
  if (st.keys[i] !== key) b.prev[i] = -1;
  st.keys[i] = key;
  st.texts[i] = text;
  b.ax[i] = x;
  b.ay[i] = y;
  b.r[i] = r;
  b.w[i] = Math.max(textWidth(st, text.line1), text.line2 ? textWidth(st, text.line2) : 0) + 2 * PAD_X + 1;
  b.h[i] = (text.line2 ? 2 : 1) * LINE_H + 2 * PAD_Y;
  b.priority[i] = priority;
  b.own[i] = own;
  return i;
}

function update(st: LabelState, pool: Pooled[], host: HTMLDivElement, camera: THREE.Camera, w: number, h: number): void {
  const b = st.b;
  const now = performance.now();
  const fresh = now - st.refreshedAt >= TEXT_REFRESH_MS;
  if (fresh) {
    st.refreshedAt = now;
    st.cache.clear();
  }
  const tier: Tier = tierOf(view.mpp);
  const selection = useStore.getState().selection;
  b.count = 0;
  b.obstacles = 0;

  // Every visible symbol is an obstacle that other labels avoid.
  for (let m = 0; m < marks.count && b.obstacles < MAX_OBSTACLES; m++) {
    if (!marks.visible[m]) continue;
    const o = b.obstacles++ * 4;
    b.ob[o] = marks.x[m] - SYMBOL_HALF;
    b.ob[o + 1] = marks.y[m] - SYMBOL_HALF;
    b.ob[o + 2] = marks.x[m] + SYMBOL_HALF;
    b.ob[o + 3] = marks.y[m] + SYMBOL_HALF;
  }

  // Drones the tier leaves unlabelled cluster into badges, one per screen bucket.
  const cols = Math.min(MAX_BUCKET_SIDE, Math.ceil(w / BADGE_BUCKET_PX));
  const rows = Math.min(MAX_BUCKET_SIDE, Math.ceil(h / BADGE_BUCKET_PX));
  st.bucketCustody.fill(0, 0, cols * rows);
  st.bucketSearch.fill(0, 0, cols * rows);
  st.bucketX.fill(0, 0, cols * rows);
  st.bucketY.fill(0, 0, cols * rows);

  let own = -1;
  for (let m = 0; m < marks.count; m++) {
    if (!marks.visible[m]) continue;
    own++;
    const kind = marks.kind[m];
    const a = marks.a[m];
    const x = marks.x[m];
    const y = marks.y[m];
    if (kind === MARK.track) {
      const seq = marks.b[m];
      const key = KEY_TRACK + a * 1e4 + seq;
      const selected = selection?.kind === 'track' && selection.origin === a && selection.seq === seq;
      let text = fresh ? undefined : st.cache.get(key);
      if (!text) {
        const flags = marks.state[m];
        text = trackLabel(a, seq, marks.value[m], (flags & TRACK_HELD) !== 0, (flags & TRACK_HIGH) !== 0);
        st.cache.set(key, text);
      }
      // At the far tier only the tracks that need the operator keep a label.
      if (tier === 'far' && text.priority < PRIORITY.alert && !selected) continue;
      add(st, key, text, selected ? PRIORITY.selected : text.priority, x, y, SYMBOL_HALF, own);
    } else if (kind === MARK.drone) {
      const key = KEY_DRONE + a;
      const selected = selection?.kind === 'drone' && selection.id === a;
      const activity = marks.state[m];
      let text = fresh ? undefined : st.cache.get(key);
      if (text === undefined) {
        text = droneLabel(a, activity, marks.value[m], selected ? 'near' : tier);
        st.cache.set(key, text);
      }
      if (text) {
        add(st, key, text, selected ? PRIORITY.selected : text.priority, x, y, SYMBOL_HALF, own);
        continue;
      }
      const c = Math.floor(x / BADGE_BUCKET_PX);
      const r = Math.floor(y / BADGE_BUCKET_PX);
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      const cell = r * cols + c;
      if (activity === ACTIVITY.custody || activity === ACTIVITY.handover) st.bucketCustody[cell]++;
      else st.bucketSearch[cell]++;
      st.bucketX[cell] += x;
      st.bucketY[cell] += y;
    } else if (kind === MARK.station) {
      let text = st.cache.get(KEY_STATION);
      if (!text) {
        text = { line1: 'GS', line2: '', tone: 'plain', priority: PRIORITY.station };
        st.cache.set(KEY_STATION, text);
      }
      add(st, KEY_STATION, text, text.priority, x, y, SYMBOL_HALF, own);
    }
  }
  for (let cell = 0; cell < cols * rows; cell++) {
    const custody = st.bucketCustody[cell];
    const search = st.bucketSearch[cell];
    const n = custody + search;
    if (n < BADGE_MIN) continue;
    const key = KEY_BADGE + cell * 1e6 + custody * 1e3 + search;
    let text = st.cache.get(key);
    if (!text) {
      text = { line1: badgeText(custody, search), line2: '', tone: 'plain', priority: PRIORITY.search };
      st.cache.set(key, text);
    }
    add(st, key, text, text.priority, st.bucketX[cell] / n, st.bucketY[cell] / n, 0, -1);
  }
  for (let k = 0; k < st.areas.length; k++) {
    const area = st.areas[k];
    st.v.set(area.x, area.y, area.z).project(camera);
    if (Math.abs(st.v.x) > 1 || Math.abs(st.v.y) > 1) continue;
    add(st, KEY_AREA + k, area.label, area.label.priority, ((st.v.x + 1) / 2) * w, ((1 - st.v.y) / 2) * h, 0, -1);
  }

  solveLabels(b, w, h);
  write(st, pool, host, tier);
}

/** Show each placed label in its pooled element; hide the rest. */
function write(st: LabelState, pool: Pooled[], host: HTMLDivElement, tier: Tier): void {
  const b = st.b;
  let hiddenHigh = 0;
  for (let i = 0; i < MAX_LABELS; i++) {
    const p = pool[i];
    const placed = i < b.count && b.slot[i] >= 0;
    if (i < b.count && !placed && b.priority[i] >= PRIORITY.alert) hiddenHigh++;
    if (!placed) {
      if (!p.el.hidden) p.el.hidden = true;
      if (p.line.style.display !== 'none') p.line.style.display = 'none';
      continue;
    }
    const text = st.texts[i]!;
    if (p.el.hidden) p.el.hidden = false;
    if (p.key !== st.keys[i] || p.line1 !== text.line1 || p.line2 !== text.line2) {
      p.key = st.keys[i];
      p.line1 = text.line1;
      p.line2 = text.line2;
      p.l1.textContent = text.line1;
      p.l2.textContent = text.line2;
      p.l2.style.display = text.line2 ? 'block' : 'none';
      p.l2.className = `l2 ${text.tone}`;
      p.l2.style.color = text.tone === 'ramp' ? trackColorInto(st.color, parseFloat(text.line2.slice(6))).getStyle() : '';
      p.el.dataset.priority = String(b.priority[i]);
      p.el.style.width = `${b.w[i]}px`;
      p.el.style.height = `${b.h[i]}px`;
    }
    p.el.style.transform = `translate(${b.x[i]}px, ${b.y[i]}px)`;
    // A label pushed out to a far slot points back at its symbol.
    if (b.slot[i] >= 4) {
      p.line.setAttribute('x1', String(Math.min(Math.max(b.ax[i], b.x[i]), b.x[i] + b.w[i])));
      p.line.setAttribute('y1', String(Math.min(Math.max(b.ay[i], b.y[i]), b.y[i] + b.h[i])));
      p.line.setAttribute('x2', String(b.ax[i]));
      p.line.setAttribute('y2', String(b.ay[i]));
      p.line.style.display = '';
    } else if (p.line.style.display !== 'none') {
      p.line.style.display = 'none';
    }
  }
  host.dataset.hiddenHigh = String(hiddenHigh);
  host.dataset.tier = tier;
}
```

In `web/src/ui/app.css`, after:
```css
.segmented button { border: none; background: none; padding: 4px 8px; font-size: 12px; color: var(--muted); cursor: pointer; }
.segmented button[aria-pressed='true'] { background: var(--line); color: var(--text); }
.mode-switch { position: absolute; top: 16px; right: 16px; }
```
insert:
```css
.labels { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.labels .leaders { position: absolute; inset: 0; width: 100%; height: 100%; stroke: var(--muted); }
.label { position: absolute; left: 0; top: 0; padding: 1px 4px; border-radius: 2px; background: var(--pill); font-size: 12px; line-height: 16px; white-space: nowrap; overflow: hidden; will-change: transform; }
.label .l2 { display: block; }
.label .l2.attention { color: var(--attention); }
```

Create `web/src/ui/labelSolver.ts`:
```ts
/**
 * Collision-aware label placement (spec §9 rule 4): labels never overlap one another or other
 * symbols; higher priority wins space (selected > high priority > alerts > the rest); a label
 * that finds no free slot hides, lowest priority first; a label pushed out beyond its symbol gets
 * a leader line. Pure and allocation-free: every buffer is preallocated in `LabelBuffers`.
 */

/** Most labels and obstacles placed per frame. */
export const MAX_LABELS = 320;
export const MAX_OBSTACLES = 1024;
/** Gap between a symbol's edge and its label, px: near slots, and far slots that take a leader. */
export const NEAR_GAP_PX = 6;
export const FAR_GAP_PX = 24;
/** Slots, in the order tried: right, left, above, below, then the same four farther out. */
export const SLOTS = 8;
/** Side of the screen buckets that speed up overlap tests, px. */
const BUCKET_PX = 64;
const MAX_SIDE = 64;
const MAX_PER_BUCKET = 48;

export interface LabelBuffers {
  /** Labels: anchor (symbol centre), the symbol's half-size, the label's size and priority. */
  count: number;
  ax: Float32Array;
  ay: Float32Array;
  r: Float32Array;
  w: Float32Array;
  h: Float32Array;
  priority: Float32Array;
  /** The obstacle that is each label's own symbol, which it may touch (−1 for none). */
  own: Int16Array;
  /** The slot each label held last frame (−1 for none): tried first, so labels do not flip. */
  prev: Int8Array;
  /** Obstacles: symbols' boxes (x0, y0, x1, y1), which labels avoid. */
  obstacles: number;
  ob: Float32Array;
  /** Results: each label's top-left corner and slot (−1 when hidden). */
  x: Float32Array;
  y: Float32Array;
  slot: Int8Array;
  /** Scratch. */
  order: Uint16Array;
  boxes: Float32Array;
  boxCount: number;
  cols: number;
  rows: number;
  bucketCount: Uint16Array;
  bucketItems: Uint16Array;
}

export function labelBuffers(): LabelBuffers {
  return {
    count: 0,
    ax: new Float32Array(MAX_LABELS),
    ay: new Float32Array(MAX_LABELS),
    r: new Float32Array(MAX_LABELS),
    w: new Float32Array(MAX_LABELS),
    h: new Float32Array(MAX_LABELS),
    priority: new Float32Array(MAX_LABELS),
    own: new Int16Array(MAX_LABELS).fill(-1),
    prev: new Int8Array(MAX_LABELS).fill(-1),
    obstacles: 0,
    ob: new Float32Array(MAX_OBSTACLES * 4),
    x: new Float32Array(MAX_LABELS),
    y: new Float32Array(MAX_LABELS),
    slot: new Int8Array(MAX_LABELS),
    order: new Uint16Array(MAX_LABELS),
    boxes: new Float32Array((MAX_LABELS + MAX_OBSTACLES) * 4),
    boxCount: 0,
    cols: 0,
    rows: 0,
    bucketCount: new Uint16Array(MAX_SIDE * MAX_SIDE),
    bucketItems: new Uint16Array(MAX_SIDE * MAX_SIDE * MAX_PER_BUCKET),
  };
}

/** The top-left corner of label `i` in slot `s`, into `out[0..1]`. */
function corner(b: LabelBuffers, i: number, s: number, out: Float32Array): void {
  const gap = (s < 4 ? NEAR_GAP_PX : FAR_GAP_PX) + b.r[i];
  const w = b.w[i];
  const h = b.h[i];
  const side = s % 4;
  out[0] = side === 0 ? b.ax[i] + gap : side === 1 ? b.ax[i] - gap - w : b.ax[i] - w / 2;
  out[1] = side === 2 ? b.ay[i] - gap - h : side === 3 ? b.ay[i] + gap : b.ay[i] - h / 2;
}

/** Store a box and index it in every bucket it touches. Returns its index. */
function addBox(b: LabelBuffers, x0: number, y0: number, x1: number, y1: number): number {
  const k = b.boxCount++;
  b.boxes[k * 4] = x0;
  b.boxes[k * 4 + 1] = y0;
  b.boxes[k * 4 + 2] = x1;
  b.boxes[k * 4 + 3] = y1;
  const c0 = Math.max(0, Math.floor(x0 / BUCKET_PX));
  const c1 = Math.min(b.cols - 1, Math.floor(x1 / BUCKET_PX));
  const r0 = Math.max(0, Math.floor(y0 / BUCKET_PX));
  const r1 = Math.min(b.rows - 1, Math.floor(y1 / BUCKET_PX));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const cell = r * b.cols + c;
      const n = b.bucketCount[cell];
      if (n < MAX_PER_BUCKET) {
        b.bucketItems[cell * MAX_PER_BUCKET + n] = k;
        b.bucketCount[cell] = n + 1;
      }
    }
  }
  return k;
}

/** Whether the box lies inside the viewport and clears every stored box except `own`. */
function isFree(b: LabelBuffers, x0: number, y0: number, x1: number, y1: number, width: number, height: number, own: number): boolean {
  if (x0 < 0 || y0 < 0 || x1 > width || y1 > height) return false;
  const c1 = Math.min(b.cols - 1, Math.floor(x1 / BUCKET_PX));
  const r1 = Math.min(b.rows - 1, Math.floor(y1 / BUCKET_PX));
  for (let r = Math.floor(y0 / BUCKET_PX); r <= r1; r++) {
    for (let c = Math.floor(x0 / BUCKET_PX); c <= c1; c++) {
      const cell = r * b.cols + c;
      for (let j = 0; j < b.bucketCount[cell]; j++) {
        const k = b.bucketItems[cell * MAX_PER_BUCKET + j];
        const o = k * 4;
        if (k !== own && x0 < b.boxes[o + 2] && x1 > b.boxes[o] && y0 < b.boxes[o + 3] && y1 > b.boxes[o + 1]) {
          return false;
        }
      }
    }
  }
  return true;
}

const at = new Float32Array(2);

/**
 * Place `b.count` labels inside a `width × height` viewport. Labels go by falling priority (ties
 * by index); each tries its previous slot, then every slot in order, and takes the first that
 * stays on screen and clears every placed label and every obstacle except its own symbol.
 */
export function solveLabels(b: LabelBuffers, width: number, height: number): void {
  b.cols = Math.max(1, Math.min(MAX_SIDE, Math.ceil(width / BUCKET_PX)));
  b.rows = Math.max(1, Math.min(MAX_SIDE, Math.ceil(height / BUCKET_PX)));
  b.bucketCount.fill(0, 0, b.cols * b.rows);
  b.boxCount = 0;
  for (let k = 0; k < b.obstacles; k++) addBox(b, b.ob[k * 4], b.ob[k * 4 + 1], b.ob[k * 4 + 2], b.ob[k * 4 + 3]);

  // Insertion sort by falling priority, stable: a few hundred labels at most.
  for (let i = 0; i < b.count; i++) {
    let j = i;
    while (j > 0 && b.priority[b.order[j - 1]] < b.priority[i]) {
      b.order[j] = b.order[j - 1];
      j--;
    }
    b.order[j] = i;
  }

  for (let n = 0; n < b.count; n++) {
    const i = b.order[n];
    const first = b.prev[i];
    b.slot[i] = -1;
    for (let t = first >= 0 ? -1 : 0; t < SLOTS; t++) {
      const s = t < 0 ? first : t;
      if (t >= 0 && s === first) continue;
      corner(b, i, s, at);
      const x1 = at[0] + b.w[i];
      const y1 = at[1] + b.h[i];
      if (isFree(b, at[0], at[1], x1, y1, width, height, b.own[i])) {
        b.x[i] = at[0];
        b.y[i] = at[1];
        b.slot[i] = s;
        addBox(b, at[0], at[1], x1, y1);
        break;
      }
    }
    b.prev[i] = b.slot[i];
  }
}
```

Create `web/src/ui/labels.ts`:
```ts
import { FRESH_S } from '../scene/palette';

/*
 * What each label says and how much it matters (spec §9 rules 4 and 5, design direction §3).
 * Pure: `LabelLayer` turns these into placed DOM labels every frame.
 */

/** Detail follows zoom: metres per pixel at the focus decides the tier. */
export type Tier = 'far' | 'mid' | 'near';

export function tierOf(mpp: number): Tier {
  if (mpp > 16) return 'far';
  if (mpp > 5) return 'mid';
  return 'near';
}

/** Label priorities: higher wins space; low hides first. */
export const PRIORITY = {
  selected: 10,
  high: 8,
  alert: 6,
  held: 4,
  area: 3,
  station: 3,
  search: 2,
  ghost: 1,
} as const;

/** How line 2 is inked: the attention colour, the staleness ramp, or plain text. */
export type Tone = 'attention' | 'ramp' | 'plain';

export interface LabelText {
  line1: string;
  line2: string;
  tone: Tone;
  priority: number;
}

/** Whole seconds, so a stale figure changes at most once a second. */
function seconds(s: number): string {
  return `${Math.floor(s)} s`;
}

/** An operator track: `T12.3` is origin drone 12, sequence 3, so the name shows its provenance. */
export function trackLabel(origin: number, seq: number, ageS: number, held: boolean, high: boolean): LabelText {
  const line1 = `T${origin}.${seq}`;
  if (!held) return { line1, line2: high ? 'unheld · HIGH' : 'unheld', tone: 'attention', priority: high ? PRIORITY.high : PRIORITY.alert };
  if (ageS > FRESH_S) {
    return { line1, line2: `stale ${seconds(ageS)}`, tone: 'ramp', priority: high ? PRIORITY.high : PRIORITY.alert };
  }
  if (high) return { line1, line2: 'HIGH', tone: 'plain', priority: PRIORITY.high };
  return { line1, line2: '', tone: 'plain', priority: PRIORITY.held };
}

/** The frame's activity codes: 2 search, 3 custody, 4 handover. */
export const ACTIVITY = { search: 2, custody: 3, handover: 4 } as const;

/**
 * A drone's label, or `null` when its tier leaves it to a badge: at the far tier every drone is
 * badged; at the middle tier searching drones are.
 */
export function droneLabel(id: number, activity: number, aglM: number, tier: Tier): LabelText | null {
  const searching = activity !== ACTIVITY.custody && activity !== ACTIVITY.handover;
  if (tier === 'far' || (tier === 'mid' && searching)) return null;
  const line1 = `D${id}`;
  if (activity === ACTIVITY.handover) return { line1, line2: 'handover', tone: 'plain', priority: PRIORITY.alert };
  const line2 = tier === 'near' ? `${Math.round(aglM)} m` : '';
  return { line1, line2, tone: 'plain', priority: searching ? PRIORITY.search : PRIORITY.held };
}

/** The badge that stands for a cluster of drones: `6 searching`, `4 custody · 2 searching`. */
export function badgeText(custody: number, searching: number): string {
  const parts: string[] = [];
  if (custody > 0) parts.push(`${custody} custody`);
  if (searching > 0) parts.push(`${searching} searching`);
  return parts.join(' · ');
}

/** Drones cluster into one badge per screen bucket this many px square, from this many drones. */
export const BADGE_BUCKET_PX = 96;
export const BADGE_MIN = 3;
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd web && npx vitest run && cd ..`
Expected: PASS, including:
- `solveLabels`: `puts a lone label to the right of its symbol`, `never overlaps, and hides the lowest priority first when space runs out`, `keeps a label in its previous slot while that slot stays free`, `avoids other symbols and the viewport edge but may touch its own symbol`;
- `label tiers (spec §9 rule 5)`: `detail follows zoom`, `searching drones become badges at the middle tier, every drone at the far tier`;
- `track labels`: `name the provenance and flag only exceptions`, `outrank each other as selected > high priority > alerts > the rest`;
- `badges`: `count what they stand for`.

- [ ] **Step 5: Run the web checks and capture the screenshots**

```bash
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
CAPTURE=1 npx playwright test --grep @capture && ls captures/m1c && cd ..
```

Expected: all pass, including the smoke test `labels never overlap on the default map, and every alert keeps its label`. At 1600 × 900, tick 3,100, the default framing is the middle tier; it shows more than 10 labels with 0 overlapping pairs and 0 hidden labels of priority 6 or more. The same three screenshots as Task 10 now carry labels:
- `valley-watch-3100.png`: `T` labels on the tracks, `D` labels on custodians, badges for searching drones, the mission areas named;
- `valley-watch-3100-selected.png`: the selected drone's label;
- `valley-watch-3100-3d.png`: labels in 3D.

Attach the paths to the task report.

- [ ] **Step 6: Commit**

```bash
git add web/src/scene/Scene.tsx web/src/scene/Symbols.tsx web/src/scene/marks.ts \
  web/src/ui/LabelLayer.tsx web/src/ui/app.css web/src/ui/labelSolver.ts web/src/ui/labels.ts \
  web/e2e/smoke.spec.ts web/src/ui/labelSolver.test.ts web/src/ui/labels.test.ts
git commit -m "feat(web): collision-aware labels, zoom tiers and badges"
```

---


### Task 12: The selection panel: "Why?", track inspection, focus and context, and the footprint

**Files:**
- Modify: `web/src/App.tsx`
- Create: `web/src/scene/Footprint.tsx`
- Modify: `web/src/scene/Links.tsx`
- Modify: `web/src/scene/Scene.tsx`
- Modify: `web/src/scene/Symbols.tsx`
- Create: `web/src/scene/focus.ts`
- Modify: `web/src/scene/frameCache.ts`
- Modify: `web/src/state/store.ts`
- Modify: `web/src/transport/types.ts`
- Create: `web/src/ui/DronePanel.tsx`
- Modify: `web/src/ui/LabelLayer.tsx`
- Create: `web/src/ui/Panel.tsx`
- Create: `web/src/ui/Sparkline.tsx`
- Create: `web/src/ui/TrackPanel.tsx`
- Modify: `web/src/ui/app.css`
- Create: `web/src/ui/reasonText.ts`
- Create: `web/src/ui/trackHistory.ts`
- Create: `web/src/ui/useSampled.ts`
- Modify: `web/e2e/capture.spec.ts`
- Modify: `web/e2e/smoke.spec.ts`
- Create: `web/src/scene/focus.test.ts`
- Create: `web/src/ui/reasonText.test.ts`
- Create: `web/src/ui/trackHistory.test.ts`

**Interfaces:**
- Consumes: Task 7's `query('drone', id)`, decoded `DroneInfo` (with `chosen`, `agl`, `footprint`) and the store's `events`; Task 3's record semantics; Task 10's `selection`, `frameCache` and symbol writer; Task 11's label layer; Task 8's `DIM` and tokens.
- Produces:
  - `web/src/ui/Panel.tsx`: the right panel (320 px; the stage shrinks beside it) with `data-selected` (`none`, `drone:12`, `track:12.3`), and `useSelectionQuery()`, which queries the selected drone, or a selected track's custodian, at 2 Hz.
  - `web/src/ui/DronePanel.tsx`: activity, slot, height above ground and speed; **Why?**: the reason sentence with how long ago it changed, then the record's options best first, the chosen one marked, each with its factors; the claims it knows; its filter's NIS with a sparkline since selection; `Show footprint`.
  - `web/src/ui/TrackPanel.tsx`: who holds it (custodians from the links, handovers included), speed and heading, covariance (σ major × minor and a 2σ ellipse glyph), age, the custodian's NIS, and the custody history.
  - `web/src/ui/reasonText.ts` (pure): `reasonText(reason)`, `trackName(slot)`, `slotName(slot)`, `alternativeText(alt, where)`, `contains(polygon, p)`, `areaAt(areas, p)`, `cellCenter(cell, cols, cellM)`.
  - `web/src/ui/trackHistory.ts` (pure): `trackHistory(events, id, limit?)`: newest first, following the track back through its renames.
  - `web/src/ui/useSampled.ts`: `useSampled(read, hz, same?)` and `shallowEqual`, so React renders a changing figure at most `hz` times a second.
  - `web/src/ui/Sparkline.tsx`.
  - `web/src/scene/focus.ts`: `focus`, `updateFocus(focus, selection, links, dt)`, `droneRelated`, `trackRelated`, `focusAlpha`: the selection and what its links relate to stay at full strength, the rest dims to 40 % over 200 ms (back over 250 ms).
  - `web/src/scene/Footprint.tsx`: the selected drone's field-of-regard ring and the grid cells its sensor could observe now.
  - `useStore`: `droneInfo`, `nisSamples`, `showFootprint`, `setDroneInfo`, `toggleFootprint`.

Spec §7.4: a drone shows its activity, altitude, current slot and "Why?" (the options with scores and the last reason for change); a track shows its contributors, covariance, age, NIS history and custody history; selection highlights related entities and dims the rest to about 40 %.

**Why?** The panel renders the decision record without reinterpreting it:
- The reason sentence is worded per variant: `Took custody of T12.3 from D7`; `Outbid by D7: line of sight predicted lost in 14 s; watching until D7 reports`; `D7 never reported; the handover timed out, so it released the slot and returned to search` (Task 2 pinned that it releases rather than retakes).
- The options are listed best first, and the chosen row is the one at `record.chosen`, not the top one (Task 3).
- A slot option prints `priority × visibility × travel × (1 + continuity)`, which multiplies to its score. A search option prints its priority, staleness, travel cost and teammate penalty, and names its cell by the mission area it lies in (departure 3).

**Track inspection.** The custody history comes from the event log (`D07 → D12 handoff`, `D12 took custody`, `renamed from T3.4`, `first confirmed`) and follows the track back through its renames. A track's NIS is its custodian's, from that drone's record.

**Rate limits.** The panel's figures are sampled with `useSampled` at 2 Hz (spec §9 rule 7); the frame loop never touches React state.

**Focus and context.** Relations come from the frame's custody links, recomputed every frame. The symbols, links and labels read the same `focus`; a dimmed label also loses 2 priority, so related labels win space.

**The footprint** is drawn in two honest layers. The field-of-regard ring is where the depression and range limits meet flat ground at the drone's height. The shaded cells are the ones the sensor could observe a vehicle in now, with terrain line of sight (Task 6's `footprint`). Nothing inside the ring is shaded unless it is seen.

- [ ] **Step 1: Write the failing tests**

In `web/e2e/capture.spec.ts`, replace:
```ts
    const drone = s.curr?.links[0];
    if (drone !== undefined) s.select({ kind: 'drone', id: drone });
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-selected.png` });
  // 3D perspective, one keypress away (spec §9 rule 3).
  await page.keyboard.press('p');
  await page.waitForTimeout(1000);
```
with:
```ts
    const drone = s.curr?.links[0];
    if (drone !== undefined) s.select({ kind: 'drone', id: drone });
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-selected.png` });
  // Select the track that custodian holds: the panel turns to the track.
  await page.evaluate(() => {
    const s = (window as unknown as { __skeinStore: { getState(): { curr: { links: Float32Array } | null; select(x: object): void } } })
      .__skeinStore.getState();
    const l = s.curr?.links;
    if (l && l.length >= 4) s.select({ kind: 'track', origin: l[1], seq: l[2] });
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-track.png` });
  // 3D perspective, one keypress away (spec §9 rule 3).
  await page.keyboard.press('p');
  await page.waitForTimeout(1000);
```

In `web/e2e/smoke.spec.ts`, after:
```ts
    } | null;
    events: { tick: number; kind: Record<string, unknown> }[];
    selection: { kind: string; id?: number } | null;
```
insert:
```ts
    select(selection: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
```

In `web/e2e/smoke.spec.ts`, after:
```ts
  expect(result.tier).toBe('mid');
});

```
insert:
```ts
test('the panel explains a selected custodian and inspects the track it holds', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const link = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
    const l = window.__skeinStore.getState().curr!.links;
    // LINK_STRIDE (4): drone, origin, seq, kind.
    return { drone: l[0], origin: l[1], seq: l[2] };
  });
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'none');
  await page.evaluate((id) => window.__skeinStore.getState().select({ kind: 'drone', id }), link.drone);
  const panel = page.getByTestId('panel');
  await expect(panel).toHaveAttribute('data-selected', `drone:${link.drone}`);
  // The reason sentence and the options: the chosen one marked.
  await expect(page.getByTestId('reason')).toContainText(/Took custody|Outbid|Handed|lapsed|Started|search/);
  const rows = page.getByTestId('alternatives').locator('li');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeLessThanOrEqual(3);
  await expect(page.getByTestId('alternatives').locator('li.chosen')).toHaveCount(1);
  await page.evaluate((t) => window.__skeinStore.getState().select({ kind: 'track', ...t }), {
    origin: link.origin,
    seq: link.seq,
  });
  await expect(panel).toHaveAttribute('data-selected', `track:${link.origin}.${link.seq}`);
  await expect(panel).toContainText('held by');
  await expect(panel.locator('.held')).toContainText(`D${link.drone}`);
  await expect(page.getByTestId('history').locator('li').first()).toBeVisible();
});

```

Create `web/src/scene/focus.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { droneRelated, focus, focusAlpha, trackRelated, updateFocus } from './focus';
import { DIM } from './palette';

// Links: drone 3 holds (1, 0); drone 4 hands (1, 0) over; drone 5 holds (2, 7).
const links = new Float32Array([3, 1, 0, 0, 4, 1, 0, 1, 5, 2, 7, 0]);

describe('focus and context (spec §9 rule 6)', () => {
  test('a selected drone relates to the tracks it holds', () => {
    updateFocus(focus, { kind: 'drone', id: 3 }, links, 1);
    expect(droneRelated(focus, 3)).toBe(true);
    expect(droneRelated(focus, 4)).toBe(false);
    expect(trackRelated(focus, 1, 0)).toBe(true);
    expect(trackRelated(focus, 2, 7)).toBe(false);
  });

  test('a selected track relates to every drone linked to it, handovers included', () => {
    updateFocus(focus, { kind: 'track', origin: 1, seq: 0 }, links, 1);
    expect([3, 4, 5].map((id) => droneRelated(focus, id))).toEqual([true, true, false]);
  });

  test('the rest dims to 40 % over 200 ms, and comes back when the selection clears', () => {
    updateFocus(focus, null, links, 1);
    expect(focusAlpha(focus, false)).toBe(1);
    updateFocus(focus, { kind: 'drone', id: 3 }, links, 0.1);
    expect(focus.t).toBeCloseTo(0.5, 9);
    updateFocus(focus, { kind: 'drone', id: 3 }, links, 0.1);
    expect(focusAlpha(focus, false)).toBeCloseTo(DIM, 9);
    expect(focusAlpha(focus, true)).toBe(1);
    updateFocus(focus, null, links, 1);
    expect(focusAlpha(focus, false)).toBe(1);
  });
});
```

Create `web/src/ui/reasonText.test.ts`:
```ts
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decodeReason } from '../transport/decode';
import type { MissionArea, SlotId } from '../transport/types';
import { alternativeText, areaAt, cellCenter, reasonText } from './reasonText';

const slot: SlotId = { track: { origin: 12, seq: 3 }, index: 0 };

describe('reasonText', () => {
  test('words every reason the engine can record', () => {
    // The Rust-generated fixture holds one of each variant (see contract.test.ts).
    const all = (JSON.parse(readFileSync(new URL('../transport/fixtures/reasons.json', import.meta.url), 'utf8')) as unknown[]).map(
      (r) => decodeReason(r),
    );
    const words = all.map(reasonText);
    expect(words).toEqual([
      'No decision yet',
      'Started the mission',
      'Reached its waypoint',
      'Took a new patrol area from the operator',
      'Its search cell was observed; chose the next',
      'Another cell outscored its goal by the switching margin; re-routed',
      'Took custody of T12.3 from D7',
      'Took custody of T12.3, which nobody held',
      'Outbid by D7: line of sight predicted lost in 14 s; watching until D7 reports',
      'Outbid by D7 on score; watching until D7 reports',
      'Handed over to D7; back to search',
      'D7 never reported; the handover timed out, so it released the slot and returned to search',
      'Took T12.3, whose claim had lapsed',
      'Lost its track; back to search',
      'T12.3 retired: its track is no longer high priority; back to search',
    ]);
  });

  test('names a second slot', () => {
    expect(reasonText({ Won: { slot: { ...slot, index: 1 }, from: null } })).toBe('Took custody of T12.3 slot 1, which nobody held');
  });
});

describe('alternatives', () => {
  test('a slot shows its factors, whose product is the score', () => {
    const row = alternativeText(
      { Hold: { slot, priority: 2, visibility: 0.8, travel: 0.9, continuity: 0.05, score: 1.512 } },
      () => '',
    );
    expect(row).toEqual({ what: 'hold T12.3', factors: 'priority 2.0 × visibility 0.80 × travel 0.90 × (1 + 0.05)' });
  });

  test('a search cell is named by the area it lies in', () => {
    const areas: MissionArea[] = [
      { name: 'Wide', priority: 1, polygon: [{ e: 0, n: 0 }, { e: 1000, n: 0 }, { e: 1000, n: 1000 }, { e: 0, n: 1000 }] },
      { name: 'Junction watch', priority: 2, polygon: [{ e: 200, n: 200 }, { e: 400, n: 200 }, { e: 400, n: 400 }, { e: 200, n: 400 }] },
    ];
    // Cell 34 of a 10-column grid of 100 m cells has its centre at (450, 350).
    expect(cellCenter(34, 10, 100)).toEqual({ e: 450, n: 350 });
    expect(areaAt(areas, cellCenter(33, 10, 100))).toBe('Junction watch');
    expect(areaAt(areas, cellCenter(34, 10, 100))).toBe('Wide');
    expect(areaAt(areas, { e: 5000, n: 5000 })).toBeNull();
    const row = alternativeText(
      { Search: { cell: 33, priority: 2, staleness_s: null, travel_cost: 1.5, penalty: 0.25, score: 0.33 } },
      (cell) => areaAt(areas, cellCenter(cell, 10, 100)) ?? `cell ${cell}`,
    );
    expect(row).toEqual({ what: 'search · Junction watch', factors: 'priority 2.0 · never seen · travel ÷1.50 · teammate ×0.25' });
  });
});
```

Create `web/src/ui/trackHistory.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import type { SimEvent } from '../transport/types';
import { trackHistory } from './trackHistory';

const t = (origin: number, seq: number) => ({ origin, seq });

describe('trackHistory', () => {
  test('follows the track back through its renames, newest first', () => {
    const events: SimEvent[] = [
      { tick: 100, kind: { TrackConfirmed: { track: t(7, 1) } } },
      { tick: 120, kind: { Custody: { drone: 7, track: t(7, 1), from: null } } },
      { tick: 130, kind: { TrackConfirmed: { track: t(9, 0) } } },
      { tick: 300, kind: { TrackRenamed: { old: t(7, 1), new: t(3, 4) } } },
      { tick: 420, kind: { Custody: { drone: 12, track: t(3, 4), from: 7 } } },
      { tick: 450, kind: { Custody: { drone: 5, track: t(9, 0), from: null } } },
    ];
    expect(trackHistory(events, t(3, 4))).toEqual([
      { tick: 420, text: 'D7 → D12 handoff' },
      { tick: 300, text: 'renamed from T7.1' },
      { tick: 120, text: 'D7 took custody' },
      { tick: 100, text: 'first confirmed' },
    ]);
    // Another track's events stay out of it, and the list is capped.
    expect(trackHistory(events, t(9, 0))).toEqual([
      { tick: 450, text: 'D5 took custody' },
      { tick: 130, text: 'first confirmed' },
    ]);
    expect(trackHistory(events, t(3, 4), 2)).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd web && npx vitest run src/ui/reasonText.test.ts src/ui/trackHistory.test.ts src/scene/focus.test.ts && cd ..`
Expected: FAIL, 3 of 3 files cannot load: `Cannot find module './reasonText'`, `Cannot find module './trackHistory'` and `Cannot find module './focus'`.

- [ ] **Step 3: Build the panel, the text helpers, focus and the footprint**

In `web/src/App.tsx`, after:
```tsx
import { WorkerTransport } from './transport/workerTransport';
import { Hud } from './ui/Hud';
import { useShortcuts } from './ui/keys';
```
insert:
```tsx
import { Panel } from './ui/Panel';
```

In `web/src/App.tsx`, replace:
```tsx
  return (
    <div className="app">
      <Hud />
      <Scene session={session} />
      <Timeline />
    </div>
  );
```
with:
```tsx
  return (
    <div className="app">
      <Hud />
      <main className="body">
        <Scene session={session} />
        <Panel />
      </main>
      <Timeline />
    </div>
  );
```

Create `web/src/scene/Footprint.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { cellCenter } from '../ui/reasonText';
import { drapedLoop } from './areaLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { disposeWideLines, showWideLines, wideLines } from './wideLines';

/** Most footprint cells drawn: a 1,500 m radius holds about 700 cells of 100 m. */
const MAX_CELLS = 1024;
const RING_POINTS = 96;
const LIFT_M = 4;

/**
 * The selected drone's sensor footprint (spec §7.2), in two honest layers: the field of regard, a
 * ring where the depression and range limits meet flat ground at its altitude, and the grid cells
 * its sensor could actually observe a vehicle in now, with terrain line of sight (`footprint` from
 * the drone query, 2 Hz). Nothing inside the ring is shaded unless it is seen.
 */
export function Footprint({ session }: { session: SessionInfo }) {
  const cells = useRef<THREE.InstancedMesh>(null);
  const info = useStore((s) => (s.selection?.kind === 'drone' && s.showFootprint ? s.droneInfo : null));
  const res = useMemo(
    () => ({
      quad: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      material: new THREE.MeshBasicMaterial({
        color: COLORS.friendly,
        transparent: true,
        opacity: 0.1,
        depthTest: false,
        depthWrite: false,
      }),
      ring: wideLines(RING_POINTS, {
        color: COLORS.friendly,
        widthPx: LINE_PX.footprint,
        opacity: 0.5,
        renderOrder: 7,
        depthTest: false,
      }),
      obj: new THREE.Object3D(),
      segments: 0,
    }),
    [],
  );
  useEffect(
    () => () => {
      res.quad.dispose();
      res.material.dispose();
      disposeWideLines(res.ring);
    },
    [res],
  );

  // Rebuilt when a query lands (2 Hz), never per frame.
  useEffect(() => {
    const mesh = cells.current;
    if (!mesh) return;
    const { header, heights } = session.terrain;
    const cellM = session.scenario.search?.cell_m ?? 100;
    const cols = Math.ceil(((header.cols - 1) * header.cell_m) / cellM);
    const list = info?.footprint ?? [];
    const n = Math.min(list.length, MAX_CELLS);
    for (let i = 0; i < n; i++) {
      const c = cellCenter(list[i], cols, cellM);
      res.obj.position.set(c.e, heightAt(header, heights, c.e, c.n) + LIFT_M, -c.n);
      res.obj.scale.set(cellM * 0.92, 1, cellM * 0.92);
      res.obj.updateMatrix();
      mesh.setMatrixAt(i, res.obj.matrix);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    res.segments = 0;
    if (info) {
      const sensor = session.scenario.sensor ?? {};
      const range = sensor.max_range_m ?? 1500;
      const depression = ((sensor.min_depression_deg ?? 10) * Math.PI) / 180;
      const h = Math.max(1, info.agl);
      const radius = Math.min(Math.sqrt(Math.max(0, range * range - h * h)), h / Math.tan(depression));
      const ring = Array.from({ length: RING_POINTS }, (_, k) => {
        const a = (2 * Math.PI * k) / RING_POINTS;
        return { e: info.pos.e + radius * Math.cos(a), n: info.pos.n + radius * Math.sin(a) };
      });
      const segs = drapedLoop(ring, Infinity, LIFT_M, (e, n) => heightAt(header, heights, e, n));
      res.ring.positions.set(segs);
      res.segments = segs.length / 6;
    }
  }, [info, res, session]);

  useFrame((state) => showWideLines(res.ring, res.segments, state.size.width, state.size.height));

  return (
    <>
      <instancedMesh ref={cells} args={[res.quad, res.material, MAX_CELLS]} frustumCulled={false} renderOrder={6} />
      <primitive object={res.ring.line} />
    </>
  );
}
```

Replace the contents of `web/src/scene/Links.tsx` with:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { LINK, LINK_STRIDE } from '../transport/frame';
import { droneRelated, focus, focusAlpha } from './focus';
import { frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { type LinkCounts, linkSegmentsInto } from './linkSegments';
import { COLORS } from './palette';
import { LIFT_M } from './Tracks';
import { type WideLines, disposeWideLines, showWideLines, wideLines } from './wideLines';

/** Most links drawn per kind: one per drone. */
export const MAX_LINKS = 128;

const CUSTODY_OPACITY = 0.85;
const HANDOVER_OPACITY = 0.4;

function linkLines(opacity: number): WideLines {
  return wideLines(MAX_LINKS, { color: COLORS.friendly, widthPx: LINE_PX.link, opacity, renderOrder: 9, depthTest: false });
}

/** Draw the first `n` links of `links` at `alpha` into a custody and a handover set of lines. */
function drawLinks(
  links: Float32Array,
  n: number,
  custody: WideLines,
  handover: WideLines,
  counts: LinkCounts,
  alpha: number,
  width: number,
  height: number,
): void {
  const c = frameCache;
  const list = links.subarray(0, n * LINK_STRIDE);
  linkSegmentsInto(custody.positions, handover.positions, counts, list, c.fleet, c.fleetCount, c.tracks, c.trackCount, LIFT_M);
  custody.material.opacity = CUSTODY_OPACITY * alpha;
  handover.material.opacity = HANDOVER_OPACITY * alpha;
  showWideLines(custody, counts.custody, width, height);
  showWideLines(handover, counts.handover, width, height);
}

/**
 * Custody links (spec §7.2): a line from each custodian drone to the operator track it holds.
 * While a custodian hands its slot over (make-before-break), its link stays, dimmer, beside the
 * new custodian's. With a selection, links that do not touch it dim with the rest (§9 rule 6).
 */
export function Links() {
  const scratch = useMemo(
    () => ({
      custody: linkLines(CUSTODY_OPACITY),
      handover: linkLines(HANDOVER_OPACITY),
      dimCustody: linkLines(CUSTODY_OPACITY),
      dimHandover: linkLines(HANDOVER_OPACITY),
      related: new Float32Array(MAX_LINKS * LINK_STRIDE),
      others: new Float32Array(MAX_LINKS * LINK_STRIDE),
      counts: { custody: 0, handover: 0 } as LinkCounts,
    }),
    [],
  );
  useEffect(
    () => () => {
      for (const w of [scratch.custody, scratch.handover, scratch.dimCustody, scratch.dimHandover]) disposeWideLines(w);
    },
    [scratch],
  );

  useFrame((state) => {
    const c = frameCache;
    const { width, height } = state.size;
    // Split the links into those touching the selection's related drones and the rest.
    let r = 0;
    let o = 0;
    for (let i = 0; i + LINK_STRIDE <= c.links.length && i < MAX_LINKS * LINK_STRIDE; i += LINK_STRIDE) {
      const keep = !focus.selection || droneRelated(focus, c.links[i + LINK.drone]);
      const out = keep ? scratch.related : scratch.others;
      const at = keep ? r++ : o++;
      for (let k = 0; k < LINK_STRIDE; k++) out[at * LINK_STRIDE + k] = c.links[i + k];
    }
    drawLinks(scratch.related, r, scratch.custody, scratch.handover, scratch.counts, 1, width, height);
    drawLinks(scratch.others, o, scratch.dimCustody, scratch.dimHandover, scratch.counts, focusAlpha(focus, false), width, height);
  });

  return (
    <>
      <primitive object={scratch.custody.line} />
      <primitive object={scratch.handover.line} />
      <primitive object={scratch.dimCustody.line} />
      <primitive object={scratch.dimHandover.line} />
    </>
  );
}
```

In `web/src/scene/Scene.tsx`, after:
```tsx
import { StageChrome } from '../ui/StageChrome';
import { Areas } from './Areas';
import { CameraRig } from './CameraRig';
```
insert:
```tsx
import { Footprint } from './Footprint';
```

In `web/src/scene/Scene.tsx`, after:
```tsx
        <Roads session={session} />
        <Areas session={session} />
        <TileEdge session={session} />
```
insert:
```tsx
        <Footprint session={session} />
```

In `web/src/scene/Symbols.tsx`, after:
```tsx
import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
```
insert:
```tsx
import { droneRelated, focus, focusAlpha, trackRelated } from './focus';
```

In `web/src/scene/Symbols.tsx`, replace:
```tsx
      const e = c.tracks[o + TRACK.e];
      const n = c.tracks[o + TRACK.n];
      const u = c.tracks[o + TRACK.u] + LIFT_M;
      w.put(e, u, -n, cell, res.trackColor, 1, MARK.track, c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq], flags, age);
    }

    // The fleet where the ground station sees it; the state from each drone's activity. A foot
```
with:
```tsx
      const e = c.tracks[o + TRACK.e];
      const n = c.tracks[o + TRACK.n];
      const u = c.tracks[o + TRACK.u] + LIFT_M;
      const origin = c.tracks[o + TRACK.origin];
      const seq = c.tracks[o + TRACK.seq];
      const alpha = focusAlpha(focus, trackRelated(focus, origin, seq));
      w.put(e, u, -n, cell, res.trackColor, alpha, MARK.track, origin, seq, flags, age);
    }

    // The fleet where the ground station sees it; the state from each drone's activity. A foot
```

In `web/src/scene/Symbols.tsx`, replace:
```tsx
      const n = c.fleet[o + FLEET.n];
      const u = c.fleet[o + FLEET.u];
      const h = heightAt(header, heights, e, n);
      w.project(e, u, -n, screen);
      w.project(e, h, -n, ground);
      if (Math.hypot(ground[0] - screen[0], ground[1] - screen[1]) >= FOOT_MIN_STALK_PX) {
        w.put(e, h, -n, foot, res.friendly, 0.8, 0);
      }
      const d = id - 1;
      const activity = d >= 0 && d < c.droneCount ? c.drones[d * DRONE_STRIDE + DRONE.activity] : 0;
      w.put(e, u, -n, droneCell(droneState(activity)), res.friendly, 1, MARK.drone, id, 0, activity, u - h);
    }

    // The selection ring, last so it sits on top.
```
with:
```tsx
      const n = c.fleet[o + FLEET.n];
      const u = c.fleet[o + FLEET.u];
      const h = heightAt(header, heights, e, n);
      const alpha = focusAlpha(focus, droneRelated(focus, id));
      w.project(e, u, -n, screen);
      w.project(e, h, -n, ground);
      if (Math.hypot(ground[0] - screen[0], ground[1] - screen[1]) >= FOOT_MIN_STALK_PX) {
        w.put(e, h, -n, foot, res.friendly, 0.8 * alpha, 0);
      }
      const d = id - 1;
      const activity = d >= 0 && d < c.droneCount ? c.drones[d * DRONE_STRIDE + DRONE.activity] : 0;
      w.put(e, u, -n, droneCell(droneState(activity)), res.friendly, alpha, MARK.drone, id, 0, activity, u - h);
    }

    // The selection ring, last so it sits on top.
```

Create `web/src/scene/focus.ts`:
```ts
import type { Selection } from '../state/store';
import { LINK, LINK_STRIDE } from '../transport/frame';
import { DIM } from './palette';

/** Dimming fades in over this long when something is selected, and out a little slower, s. */
const FADE_IN_S = 0.2;
const FADE_OUT_S = 0.25;
const MAX_RELATED = 64;

/**
 * Focus and context (spec §7.4, §9 rule 6): the selection and what is related to it stay at full
 * strength, everything else dims to `DIM`. Related to a drone: the tracks its custody links reach;
 * to a track: the drones linked to it. Recomputed every frame from the links; never React state.
 */
export const focus = {
  /** 0 with nothing selected, easing to 1 when something is. */
  t: 0,
  selection: null as Selection | null,
  drones: new Float64Array(MAX_RELATED),
  droneCount: 0,
  /** Related tracks as (origin, seq) pairs. */
  tracks: new Float64Array(MAX_RELATED * 2),
  trackCount: 0,
};

export type Focus = typeof focus;

/** Recompute what is related to `selection` from the frame's `links`, and ease the dimming over `dt` s. */
export function updateFocus(f: Focus, selection: Selection | null, links: Float32Array, dt: number): void {
  f.selection = selection;
  f.droneCount = 0;
  f.trackCount = 0;
  if (selection?.kind === 'drone') {
    f.drones[f.droneCount++] = selection.id;
    for (let i = 0; i + LINK_STRIDE <= links.length && f.trackCount < MAX_RELATED; i += LINK_STRIDE) {
      if (links[i + LINK.drone] !== selection.id) continue;
      f.tracks[f.trackCount * 2] = links[i + LINK.origin];
      f.tracks[f.trackCount * 2 + 1] = links[i + LINK.seq];
      f.trackCount++;
    }
  } else if (selection?.kind === 'track') {
    f.tracks[0] = selection.origin;
    f.tracks[1] = selection.seq;
    f.trackCount = 1;
    for (let i = 0; i + LINK_STRIDE <= links.length && f.droneCount < MAX_RELATED; i += LINK_STRIDE) {
      if (links[i + LINK.origin] === selection.origin && links[i + LINK.seq] === selection.seq) {
        f.drones[f.droneCount++] = links[i + LINK.drone];
      }
    }
  }
  const target = selection ? 1 : 0;
  const step = dt / (target > f.t ? FADE_IN_S : FADE_OUT_S);
  f.t = target > f.t ? Math.min(target, f.t + step) : Math.max(target, f.t - step);
}

export function droneRelated(f: Focus, id: number): boolean {
  for (let i = 0; i < f.droneCount; i++) if (f.drones[i] === id) return true;
  return false;
}

export function trackRelated(f: Focus, origin: number, seq: number): boolean {
  for (let i = 0; i < f.trackCount; i++) if (f.tracks[i * 2] === origin && f.tracks[i * 2 + 1] === seq) return true;
  return false;
}

/** The opacity of something related (1) or not (dimming toward `DIM` as the focus eases in). */
export function focusAlpha(f: Focus, related: boolean): number {
  return related ? 1 : 1 - (1 - DIM) * f.t;
}
```

In `web/src/scene/frameCache.ts`, after:
```ts
import { useFrame } from '@react-three/fiber';
import { useStore } from '../state/store';
```
insert:
```ts
import { focus, updateFocus } from './focus';
```

In `web/src/scene/frameCache.ts`, replace:
```ts
/** Fills `frameCache` before any layer draws (it runs first in the frame loop). */
export function FrameDriver() {
  useFrame(() => {
    const { prev, curr, prevAt, currAt } = useStore.getState();
    if (!prev || !curr) return;
    const c = frameCache;
    const t = alphaAt(performance.now(), prevAt, currAt);
    interpolateInto(c.drones, prev.drones, curr.drones, DRONE_STRIDE, HEADING_OFFSET, t, DRONE.activity);
```
with:
```ts
/** Fills `frameCache` before any layer draws (it runs first in the frame loop). */
export function FrameDriver() {
  useFrame((_, dt) => {
    const { prev, curr, prevAt, currAt, selection } = useStore.getState();
    if (!prev || !curr) return;
    updateFocus(focus, selection, curr.links, dt);
    const c = frameCache;
    const t = alphaAt(performance.now(), prevAt, currAt);
    interpolateInto(c.drones, prev.drones, curr.drones, DRONE_STRIDE, HEADING_OFFSET, t, DRONE.activity);
```

In `web/src/state/store.ts`, replace:
```ts
import { create } from 'zustand';
import type { Frame } from '../transport/frame';
import type { SessionInfo, SimEvent, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;
```
with:
```ts
import { create } from 'zustand';
import type { Frame } from '../transport/frame';
import type { DroneInfo, SessionInfo, SimEvent, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;
```

In `web/src/state/store.ts`, after:
```ts
  events: SimEvent[];
  viewMode: ViewMode;
  setViewMode(mode: ViewMode): void;
```
insert:
```ts
  /** The selected drone's decision record, or a selected track's custodian's (2 Hz query). */
  droneInfo: DroneInfo | null;
  /** The queried drone's NIS since the selection, oldest first. */
  nisSamples: number[];
  showFootprint: boolean;
  setDroneInfo(info: DroneInfo | null): void;
  toggleFootprint(): void;
```

In `web/src/state/store.ts`, after:
```ts
  events: [],
  viewMode: 'map',
  setViewMode: (viewMode) => set({ viewMode }),
```
insert:
```ts
  droneInfo: null,
  nisSamples: [],
  showFootprint: true,
  setDroneInfo: (info) => {
    const nis = info?.record.nis;
    const samples = get().nisSamples;
    set({ droneInfo: info, nisSamples: nis === null || nis === undefined ? samples : [...samples, nis].slice(-60) });
  },
  toggleFootprint: () => set({ showFootprint: !get().showFootprint }),
```

In `web/src/state/store.ts`, replace:
```ts
  seek: async (tick) => {
    await get().transport?.seek(tick);
  },
  select: (selection) => set({ selection }),
}));
```
with:
```ts
  seek: async (tick) => {
    await get().transport?.seek(tick);
  },
  select: (selection) => set({ selection, droneInfo: null, nisSamples: [] }),
}));
```

In `web/src/transport/types.ts`, after:
```ts
  patrol: PatrolArea;
  /** Mission areas and their priorities; absent means the whole tile at priority 1. */
  areas?: MissionArea[];
```
insert:
```ts
  /** Parameter overrides the view needs; absent fields take the engine's defaults. */
  search?: { cell_m?: number };
  sensor?: { max_range_m?: number; min_depression_deg?: number };
```

Create `web/src/ui/DronePanel.tsx`:
```tsx
import { useStore } from '../state/store';
import type { Activity, Alternative, Claim, MissionArea, SessionInfo } from '../transport/types';
import { formatClock } from './format';
import { alternativeText, areaAt, cellCenter, reasonText, slotName } from './reasonText';
import { Sparkline } from './Sparkline';
import { useSampled } from './useSampled';

const CHIP: Record<Activity, string> = {
  Idle: 'IDLE',
  Patrol: 'PATROL',
  Search: 'SEARCH',
  Custody: 'CUSTODY',
  Handover: 'HANDOVER',
};

/** Names a search cell by the mission area its centre lies in (spec §7.1: "search C4"). */
function cellNamer(session: SessionInfo, areas: MissionArea[]): (cell: number) => string {
  const { header } = session.terrain;
  const cellM = session.scenario.search?.cell_m ?? 100;
  const cols = Math.ceil(((header.cols - 1) * header.cell_m) / cellM);
  return (cell) => areaAt(areas, cellCenter(cell, cols, cellM)) ?? `cell ${cell}`;
}

/** Who else holds an option's slot, if anyone: why a better score may not be taken. */
function heldBy(alt: Alternative, claims: Claim[], me: number): number | null {
  if (!('Hold' in alt)) return null;
  const s = alt.Hold.slot;
  const c = claims.find(
    (k) => k.slot && k.slot.track.origin === s.track.origin && k.slot.track.seq === s.track.seq && k.slot.index === s.index,
  );
  return c && c.holder !== me ? c.holder : null;
}

/**
 * A drone's decision record (spec §6.7, §7.4): its activity, altitude and slot, the reason for its
 * last change, the options it weighed at its latest allocation round with the one it carries out
 * marked, the claims it knows and its filter's NIS.
 */
export function DronePanel({ id }: { id: number }) {
  const info = useStore((s) => (s.droneInfo?.id === id ? s.droneInfo : null));
  const nis = useStore((s) => s.nisSamples);
  const session = useStore((s) => s.session)!;
  const tick = useSampled(() => useStore.getState().curr?.tick ?? 0, 2);
  const showFootprint = useStore((s) => s.showFootprint);
  const toggleFootprint = useStore((s) => s.toggleFootprint);
  if (!info) return <h2>D{id}</h2>;
  const r = info.record;
  const speed = Math.hypot(info.vel.e, info.vel.n);
  const where = cellNamer(session, session.scenario.areas ?? []);
  const best = Math.max(...r.alternatives.map((a) => ('Hold' in a ? a.Hold.score : a.Search.score)), 1e-9);
  const agoS = Math.max(0, Math.floor((tick - r.last_change_tick) / session.tickHz));
  return (
    <>
      <header className="panel-head">
        <h2>D{id}</h2>
        <span className={`chip ${r.activity.toLowerCase()}`}>{CHIP[r.activity]}</span>
      </header>
      <p className="facts">
        {r.slot && <span>{slotName(r.slot)}</span>}
        <span>{Math.round(info.agl)} m AGL</span>
        <span>{Math.round(speed)} m/s</span>
      </p>
      <section>
        <h3>Why</h3>
        <p data-testid="reason">
          {reasonText(r.reason)} <span className="muted">· {agoS} s ago</span>
        </p>
        <ol className="alternatives" data-testid="alternatives">
          {r.alternatives.map((alt, i) => {
            const score = 'Hold' in alt ? alt.Hold.score : alt.Search.score;
            const text = alternativeText(alt, where);
            const chosen = i === r.chosen;
            const holder = chosen ? null : heldBy(alt, r.claims, id);
            return (
              <li key={i} className={chosen ? 'chosen' : ''}>
                <span className="what">
                  {chosen ? '▸ ' : ''}
                  {text.what}
                  {holder !== null && <span className="muted"> · D{holder} holds it</span>}
                </span>
                <span className="bar" style={{ width: `${Math.max(2, (120 * score) / best)}px` }} />
                <span className="score">{score.toFixed(2)}</span>
                {chosen && <span className="factors">{text.factors}</span>}
              </li>
            );
          })}
        </ol>
        <p className="muted small">Scored at its latest allocation round, once a second; last change {formatClock(r.last_change_tick, session.tickHz)}.</p>
      </section>
      <section>
        <h3>Knows</h3>
        <details>
          <summary>{r.claims.length} claims</summary>
          <ul className="claims">
            {r.claims.map((c) => (
              <li key={c.holder}>
                {c.slot ? slotName(c.slot) : 'no slot'} → D{c.holder} {c.bid.toFixed(2)}
              </li>
            ))}
          </ul>
        </details>
      </section>
      <section>
        <h3>Filter</h3>
        <p>
          NIS {r.nis === null ? '—' : r.nis.toFixed(1)} <Sparkline values={nis} /> <span className="muted small">since selected</span>
        </p>
      </section>
      <footer className="panel-foot">
        <label>
          <input type="checkbox" checked={showFootprint} onChange={toggleFootprint} /> Show footprint
        </label>
      </footer>
    </>
  );
}
```

In `web/src/ui/LabelLayer.tsx`, after:
```tsx
import * as THREE from 'three';
import { centroid } from '../scene/areaLines';
import { view } from '../scene/CameraRig';
```
insert:
```tsx
import { droneRelated, focus, focusAlpha, trackRelated } from '../scene/focus';
```

In `web/src/ui/LabelLayer.tsx`, after:
```tsx
const TEXT_REFRESH_MS = 500;
const MAX_BUCKET_SIDE = 64;

```
insert:
```tsx
/** Labels of entities the selection dims lose this much priority (design direction §3). */
const DIMMED_PENALTY = 2;

```

In `web/src/ui/LabelLayer.tsx`, after:
```tsx
  key: number;
  line1: string;
  line2: string;
```
insert:
```tsx
  opacity: number;
```

In `web/src/ui/LabelLayer.tsx`, replace:
```tsx
      line.setAttribute('stroke-width', String(LINE_PX.labelLeader));
      line.style.display = 'none';
      svg.append(line);
      return { el, l1, l2, line, key: -1, line1: '', line2: '' };
    });
    const { header, heights } = session.terrain;
    const st: LabelState = {
```
with:
```tsx
      line.setAttribute('stroke-width', String(LINE_PX.labelLeader));
      line.style.display = 'none';
      svg.append(line);
      return { el, l1, l2, line, key: -1, line1: '', line2: '', opacity: 1 };
    });
    const { header, heights } = session.terrain;
    const st: LabelState = {
```

In `web/src/ui/LabelLayer.tsx`, replace:
```tsx
      }
      // At the far tier only the tracks that need the operator keep a label.
      if (tier === 'far' && text.priority < PRIORITY.alert && !selected) continue;
      add(st, key, text, selected ? PRIORITY.selected : text.priority, x, y, SYMBOL_HALF, own);
    } else if (kind === MARK.drone) {
      const key = KEY_DRONE + a;
      const selected = selection?.kind === 'drone' && selection.id === a;
```
with:
```tsx
      }
      // At the far tier only the tracks that need the operator keep a label.
      if (tier === 'far' && text.priority < PRIORITY.alert && !selected) continue;
      const related = !focus.selection || trackRelated(focus, a, seq);
      add(st, key, text, selected ? PRIORITY.selected : text.priority - (related ? 0 : DIMMED_PENALTY), x, y, SYMBOL_HALF, own);
    } else if (kind === MARK.drone) {
      const key = KEY_DRONE + a;
      const selected = selection?.kind === 'drone' && selection.id === a;
```

In `web/src/ui/LabelLayer.tsx`, replace:
```tsx
        st.cache.set(key, text);
      }
      if (text) {
        add(st, key, text, selected ? PRIORITY.selected : text.priority, x, y, SYMBOL_HALF, own);
        continue;
      }
      const c = Math.floor(x / BADGE_BUCKET_PX);
```
with:
```tsx
        st.cache.set(key, text);
      }
      if (text) {
        const related = !focus.selection || droneRelated(focus, a);
        add(st, key, text, selected ? PRIORITY.selected : text.priority - (related ? 0 : DIMMED_PENALTY), x, y, SYMBOL_HALF, own);
        continue;
      }
      const c = Math.floor(x / BADGE_BUCKET_PX);
```

In `web/src/ui/LabelLayer.tsx`, after:
```tsx
      p.el.style.height = `${b.h[i]}px`;
    }
    p.el.style.transform = `translate(${b.x[i]}px, ${b.y[i]}px)`;
```
insert:
```tsx
    const opacity = b.priority[i] < st.texts[i]!.priority ? focusAlpha(focus, false) : 1;
    if (p.opacity !== opacity) {
      p.opacity = opacity;
      p.el.style.opacity = opacity === 1 ? '' : String(opacity);
    }
```

Create `web/src/ui/Panel.tsx`:
```tsx
import { useEffect } from 'react';
import { useStore } from '../state/store';
import { LINK, LINK_STRIDE } from '../transport/frame';
import { DronePanel } from './DronePanel';
import { TrackPanel } from './TrackPanel';

/** The selected drone (or the selected track's first custodian) is queried this often, Hz. */
const QUERY_HZ = 2;

/** The drone whose decision record the panel shows: the selected drone, or a selected track's custodian. */
function queriedDrone(): number | null {
  const { selection, curr } = useStore.getState();
  if (!selection) return null;
  if (selection.kind === 'drone') return selection.id;
  const links = curr?.links;
  if (!links) return null;
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    if (links[i + LINK.origin] === selection.origin && links[i + LINK.seq] === selection.seq && links[i + LINK.kind] === 0) {
      return links[i + LINK.drone];
    }
  }
  return null;
}

/** Keep the store's `droneInfo` current while something is selected (spec §4.3: fetched on demand). */
function useSelectionQuery(): void {
  useEffect(() => {
    let busy = false;
    const poll = () => {
      const id = queriedDrone();
      const { transport, selection } = useStore.getState();
      if (id === null || !transport || busy) {
        if (id === null && useStore.getState().droneInfo) useStore.getState().setDroneInfo(null);
        return;
      }
      busy = true;
      void transport
        .query('drone', id)
        .then((info) => {
          if (useStore.getState().selection === selection) useStore.getState().setDroneInfo(info);
        })
        .finally(() => {
          busy = false;
        });
    };
    const timer = setInterval(poll, 1000 / QUERY_HZ);
    const unsubscribe = useStore.subscribe((s, prev) => {
      if (s.selection !== prev.selection) poll();
    });
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, []);
}

/**
 * The right panel (spec §7.4): the selected drone's decision record and "Why?", or the selected
 * track's custodians, covariance, age, NIS and custody history. The stage shrinks beside it.
 */
export function Panel() {
  const selection = useStore((s) => s.selection);
  useSelectionQuery();
  const key = !selection ? 'none' : selection.kind === 'drone' ? `drone:${selection.id}` : `track:${selection.origin}.${selection.seq}`;
  return (
    <aside className="panel" data-testid="panel" data-selected={key}>
      {!selection && (
        <div className="empty">
          <p>Select a drone or track</p>
          <p className="muted">M map · P 3D · Esc clear</p>
        </div>
      )}
      {selection?.kind === 'drone' && <DronePanel id={selection.id} />}
      {selection?.kind === 'track' && <TrackPanel origin={selection.origin} seq={selection.seq} />}
    </aside>
  );
}
```

Create `web/src/ui/Sparkline.tsx`:
```tsx
/** A 120 × 20 px trace of recent values, scaled to their own range (at least 0 to 1). */
export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <svg className="sparkline" width={120} height={20} />;
  const hi = Math.max(1, ...values);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 120},${20 - (v / hi) * 18 - 1}`).join(' ');
  return (
    <svg className="sparkline" width={120} height={20} aria-label={`last ${values[values.length - 1].toFixed(1)}`}>
      <polyline points={points} fill="none" strokeWidth={1.5} />
    </svg>
  );
}
```

Create `web/src/ui/TrackPanel.tsx`:
```tsx
import { ellipseInto } from '../scene/ellipse';
import { FRESH_S, STALE_S, staleness } from '../scene/palette';
import { useStore } from '../state/store';
import { LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import { formatClock } from './format';
import { trackHistory } from './trackHistory';
import { shallowEqual, useSampled } from './useSampled';

interface TrackSnapshot {
  found: boolean;
  speed: number;
  heading: number;
  age: number;
  cee: number;
  cen: number;
  cnn: number;
  high: boolean;
  custodians: string;
}

/** The selected track's fields in the latest engine frame, and its custodians from the links. */
function snapshot(origin: number, seq: number): TrackSnapshot {
  const curr = useStore.getState().curr;
  const none: TrackSnapshot = { found: false, speed: 0, heading: 0, age: 0, cee: 0, cen: 0, cnn: 0, high: false, custodians: '' };
  if (!curr) return none;
  const t = curr.tracks;
  for (let o = 0; o + TRACK_STRIDE <= t.length; o += TRACK_STRIDE) {
    if (t[o + TRACK.origin] !== origin || t[o + TRACK.seq] !== seq) continue;
    const names: string[] = [];
    for (let i = 0; i + LINK_STRIDE <= curr.links.length; i += LINK_STRIDE) {
      const l = curr.links;
      if (l[i + LINK.origin] === origin && l[i + LINK.seq] === seq) {
        names.push(`D${l[i + LINK.drone]}${l[i + LINK.kind] === 1 ? ' handing over' : ''}`);
      }
    }
    const ve = t[o + TRACK.ve];
    const vn = t[o + TRACK.vn];
    return {
      found: true,
      speed: Math.hypot(ve, vn),
      heading: ((Math.atan2(ve, vn) * 180) / Math.PI + 360) % 360,
      age: Math.floor(t[o + TRACK.age] * 10) / 10,
      cee: t[o + TRACK.cee],
      cen: t[o + TRACK.cen],
      cnn: t[o + TRACK.cnn],
      high: t[o + TRACK.high] === 1,
      custodians: names.join(', '),
    };
  }
  return none;
}

/** The 2σ ellipse in an 80 × 80 px box, scaled so its major axis fills it. */
function EllipseGlyph({ major, minor, angle }: { major: number; minor: number; angle: number }) {
  const scale = 36 / Math.max(major, 1e-6);
  return (
    <svg className="ellipse-glyph" width={80} height={80} viewBox="-40 -40 80 80" aria-label="2σ ellipse">
      <ellipse rx={major * scale} ry={Math.max(minor * scale, 1)} transform={`rotate(${(-angle * 180) / Math.PI})`} fill="none" strokeWidth={1.5} />
    </svg>
  );
}

/**
 * An operator track (spec §7.4): who holds it, its covariance and age, its custodian's NIS and its
 * custody history from the event log. Says "custodians" rather than "contributing drones": the
 * fusion sources are not exported (design direction, Appendix A.6).
 */
export function TrackPanel({ origin, seq }: { origin: number; seq: number }) {
  const t = useSampled(() => snapshot(origin, seq), 2, shallowEqual);
  const events = useStore((s) => s.events);
  const info = useStore((s) => s.droneInfo);
  const session = useStore((s) => s.session)!;
  const name = `T${origin}.${seq}`;
  if (!t.found) {
    return (
      <>
        <h2>{name}</h2>
        <p className="muted">No longer in the operator picture.</p>
      </>
    );
  }
  const one = ellipseInto({ major: 0, minor: 0, angle: 0 }, t.cee, t.cen, t.cnn, 1);
  const history = trackHistory(events, { origin, seq });
  return (
    <>
      <header className="panel-head">
        <h2>{name}</h2>
        {t.custodians ? <span className="held">held by {t.custodians}</span> : <span className="attention">unheld</span>}
      </header>
      {t.high && <p className="facts">HIGH PRIORITY · 2 slots</p>}
      <p className="facts">
        <span>
          age {t.age.toFixed(1)} s <span className="age-bar" style={{ width: `${48 * (1 - staleness(t.age))}px` }} />
        </span>
        <span>{t.age <= FRESH_S ? 'fresh' : t.age >= STALE_S ? 'stale' : 'ageing'}</span>
      </p>
      <p className="facts">
        <span>{t.speed.toFixed(1)} m/s</span>
        <span>heading {Math.round(t.heading)}°</span>
      </p>
      <section>
        <h3>Covariance</h3>
        <p>
          σ {one.major.toFixed(1)} × {one.minor.toFixed(1)} m
        </p>
        <EllipseGlyph {...ellipseInto({ major: 0, minor: 0, angle: 0 }, t.cee, t.cen, t.cnn, 2)} />
      </section>
      <section>
        <h3>Custodians</h3>
        <p>{t.custodians || 'none'}</p>
        {info && t.custodians && (
          <p className="muted small">
            NIS {info.record.nis === null ? '—' : info.record.nis.toFixed(1)} at custodian D{info.id}
          </p>
        )}
      </section>
      <section>
        <h3>Custody history</h3>
        <ul className="history" data-testid="history">
          {history.map((h, i) => (
            <li key={i}>
              <span className="muted">{formatClock(h.tick, session.tickHz)}</span> {h.text}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
```

In `web/src/ui/app.css`, replace:
```css
.hud { display: flex; gap: 24px; align-items: center; padding: 0 16px; background: var(--panel); border-bottom: 1px solid var(--line); }
.hud .brand { letter-spacing: 0.18em; font-weight: 600; }
.hud .clock { font-size: 15px; }
.stage { position: relative; min-height: 0; overflow: hidden; background: linear-gradient(var(--bg), var(--stage-bottom)); }
.scene { width: 100%; height: 100%; }
.compass { position: absolute; right: 16px; bottom: 48px; width: 32px; height: 32px; border-radius: 50%; border: 1.5px solid var(--line); background: var(--pill); pointer-events: none; }
.compass .needle { position: absolute; inset: 0; display: grid; justify-items: center; font-size: 12px; font-weight: 600; line-height: 16px; }
```
with:
```css
.hud { display: flex; gap: 24px; align-items: center; padding: 0 16px; background: var(--panel); border-bottom: 1px solid var(--line); }
.hud .brand { letter-spacing: 0.18em; font-weight: 600; }
.hud .clock { font-size: 15px; }
.body { display: grid; grid-template-columns: minmax(0, 1fr) 320px; min-height: 0; }
.stage { position: relative; min-height: 0; overflow: hidden; background: linear-gradient(var(--bg), var(--stage-bottom)); }
.panel { overflow-y: auto; padding: 16px; background: var(--panel); border-left: 1px solid var(--line); }
.panel h2 { margin: 0; font-size: 15px; font-weight: 600; }
.panel h3 { margin: 24px 0 8px; font-size: 12px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.panel p { margin: 8px 0; }
.panel .muted, .muted { color: var(--muted); }
.panel .small { font-size: 12px; }
.panel .empty { display: grid; place-items: center; height: 100%; text-align: center; color: var(--muted); }
.panel-head { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.panel .facts { display: flex; gap: 16px; flex-wrap: wrap; }
.chip { font-size: 12px; letter-spacing: 0.08em; padding: 0 8px; border-radius: 2px; border: 1.5px solid var(--friendly); color: var(--friendly); }
.chip.custody { background: var(--friendly); color: var(--bg); }
.chip.handover { border-style: dashed; }
.panel .attention { color: var(--attention); }
.alternatives { list-style: none; margin: 8px 0; padding: 0; display: grid; gap: 8px; }
.alternatives li { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; align-items: center; color: var(--muted); }
.alternatives li.chosen { color: var(--text); }
.alternatives .bar { grid-column: 1; height: 6px; border-radius: 1px; background: var(--muted); }
.alternatives li.chosen .bar { background: var(--friendly); }
.alternatives .score { grid-column: 2; grid-row: 1 / span 2; }
.alternatives .factors { grid-column: 1 / span 2; font-size: 12px; color: var(--muted); }
.claims, .history { margin: 8px 0; padding-left: 16px; }
.sparkline { vertical-align: middle; stroke: var(--friendly); }
.ellipse-glyph { stroke: var(--text); }
.age-bar { display: inline-block; height: 6px; margin-left: 8px; vertical-align: middle; background: var(--text); }
.panel-foot { margin-top: 24px; }
.scene { width: 100%; height: 100%; }
.compass { position: absolute; right: 16px; bottom: 48px; width: 32px; height: 32px; border-radius: 50%; border: 1.5px solid var(--line); background: var(--pill); pointer-events: none; }
.compass .needle { position: absolute; inset: 0; display: grid; justify-items: center; font-size: 12px; font-weight: 600; line-height: 16px; }
```

Create `web/src/ui/reasonText.ts`:
```ts
import type { Alternative, MissionArea, Reason, SlotId, Vec2 } from '../transport/types';

/*
 * The words of the "Why?" panel (spec §6.7, §7.4): each decision-record reason as a sentence, and
 * each alternative as a row. Pure, so every wording is unit-tested against the record's variants.
 */

/** A drone's own name for a track: `T12.3` is origin drone 12, sequence 3. */
export function trackName(slot: SlotId): string {
  return `T${slot.track.origin}.${slot.track.seq}`;
}

/** A slot's name: the track, and `slot 1` for a high-priority track's second slot. */
export function slotName(slot: SlotId): string {
  return slot.index === 0 ? trackName(slot) : `${trackName(slot)} slot ${slot.index}`;
}

/** The last reason for change as the panel says it. */
export function reasonText(r: Reason): string {
  if (typeof r === 'string') {
    switch (r) {
      case 'None':
        return 'No decision yet';
      case 'Started':
        return 'Started the mission';
      case 'ReachedWaypoint':
        return 'Reached its waypoint';
      case 'NewPatrolArea':
        return 'Took a new patrol area from the operator';
      case 'ReachedCell':
        return 'Its search cell was observed; chose the next';
      case 'BetterCell':
        return 'Another cell outscored its goal by the switching margin; re-routed';
      case 'TrackLost':
        return 'Lost its track; back to search';
    }
  }
  if ('Won' in r) {
    const { slot, from } = r.Won;
    return from === null ? `Took custody of ${slotName(slot)}, which nobody held` : `Took custody of ${slotName(slot)} from D${from}`;
  }
  if ('Outbid' in r) {
    const { by, los_loss_s } = r.Outbid;
    return los_loss_s === null
      ? `Outbid by D${by} on score; watching until D${by} reports`
      : `Outbid by D${by}: line of sight predicted lost in ${Math.floor(los_loss_s)} s; watching until D${by} reports`;
  }
  if ('HandedOver' in r) return `Handed over to D${r.HandedOver.to}; back to search`;
  if ('HandoverTimedOut' in r) {
    return `D${r.HandoverTimedOut.to} never reported; the handover timed out, so it released the slot and returned to search`;
  }
  if ('LeaseExpired' in r) return `Took ${slotName(r.LeaseExpired.slot)}, whose claim had lapsed`;
  return `${slotName(r.SlotRetired.slot)} retired: its track is no longer high priority; back to search`;
}

/** The centre of search-grid cell `cell` (row by row from the south-west, `cols` per row). */
export function cellCenter(cell: number, cols: number, cellM: number): Vec2 {
  return { e: ((cell % cols) + 0.5) * cellM, n: (Math.floor(cell / cols) + 0.5) * cellM };
}

/** Whether `p` lies inside `polygon` (even–odd rule, as `MissionArea::contains`). */
export function contains(polygon: Vec2[], p: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.n > p.n !== b.n > p.n && p.e < a.e + ((p.n - a.n) * (b.e - a.e)) / (b.n - a.n)) inside = !inside;
  }
  return inside;
}

/** The name of the highest-priority area containing `p`, or `null`. */
export function areaAt(areas: MissionArea[], p: Vec2): string | null {
  let best: MissionArea | null = null;
  for (const a of areas) if (contains(a.polygon, p) && (!best || a.priority > best.priority)) best = a;
  return best?.name ?? null;
}

/** One alternative as a row: what it is, and its factors (the score is their product). */
export function alternativeText(alt: Alternative, where: (cell: number) => string): { what: string; factors: string } {
  if ('Hold' in alt) {
    const h = alt.Hold;
    return {
      what: `hold ${slotName(h.slot)}`,
      factors: `priority ${h.priority.toFixed(1)} × visibility ${h.visibility.toFixed(2)} × travel ${h.travel.toFixed(2)} × (1 + ${h.continuity.toFixed(2)})`,
    };
  }
  const s = alt.Search;
  const stale = s.staleness_s === null ? 'never seen' : `${Math.floor(s.staleness_s)} s stale`;
  return {
    what: `search · ${where(s.cell)}`,
    factors: `priority ${s.priority.toFixed(1)} · ${stale} · travel ÷${s.travel_cost.toFixed(2)}${s.penalty < 1 ? ` · teammate ×${s.penalty}` : ''}`,
  };
}
```

Create `web/src/ui/trackHistory.ts`:
```ts
import type { SimEvent, TrackId } from '../transport/types';

/** One line of a track's custody history. */
export interface HistoryLine {
  tick: number;
  text: string;
}

const same = (a: TrackId, b: TrackId) => a.origin === b.origin && a.seq === b.seq;
const name = (t: TrackId) => `T${t.origin}.${t.seq}`;

/**
 * A track's custody history from the event log (spec §7.4), newest first: when it was first
 * confirmed, each custody win and handoff, and each rename, following it back through the
 * identities it had before.
 */
export function trackHistory(events: SimEvent[], id: TrackId, limit = 6): HistoryLine[] {
  const names: TrackId[] = [id];
  const out: HistoryLine[] = [];
  for (let i = events.length - 1; i >= 0 && out.length < limit; i--) {
    const { tick, kind } = events[i];
    if ('TrackRenamed' in kind) {
      const { old, new: to } = kind.TrackRenamed;
      if (names.some((n) => same(n, to))) {
        names.push(old);
        out.push({ tick, text: `renamed from ${name(old)}` });
      }
    } else if ('TrackConfirmed' in kind) {
      if (names.some((n) => same(n, kind.TrackConfirmed.track))) out.push({ tick, text: 'first confirmed' });
    } else if ('Custody' in kind) {
      const { drone, track, from } = kind.Custody;
      if (names.some((n) => same(n, track))) {
        out.push({ tick, text: from === null ? `D${drone} took custody` : `D${from} → D${drone} handoff` });
      }
    }
  }
  return out;
}
```

Create `web/src/ui/useSampled.ts`:
```ts
import { useEffect, useRef, useState } from 'react';

/**
 * A value read at most `hz` times a second, re-rendering only when it changes (compared with
 * `same`): changing figures update at a limited rate so they do not jitter (spec §9 rule 7).
 */
export function useSampled<T>(read: () => T, hz: number, same: (a: T, b: T) => boolean = Object.is): T {
  const latest = useRef(read);
  latest.current = read;
  const compare = useRef(same);
  compare.current = same;
  const [value, setValue] = useState(read);
  useEffect(() => {
    const tick = () =>
      setValue((prev) => {
        const next = latest.current();
        return compare.current(prev, next) ? prev : next;
      });
    tick();
    const id = setInterval(tick, 1000 / hz);
    return () => clearInterval(id);
  }, [hz]);
  return value;
}

/** Shallow equality of two plain objects or arrays of primitives. */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd web && npx vitest run && cd ..`
Expected: PASS, including:
- `reasonText`: `words every reason the engine can record` (one sentence for each of the reasons in Task 7's fixture), `names a second slot`;
- `alternatives`: `a slot shows its factors, whose product is the score`, `a search cell is named by the area it lies in`;
- `trackHistory`: `follows the track back through its renames, newest first`;
- `focus and context (spec §9 rule 6)`: `a selected drone relates to the tracks it holds`, `a selected track relates to every drone linked to it, handovers included`, `the rest dims to 40 % over 200 ms, and comes back when the selection clears`.

- [ ] **Step 5: Run the web checks and capture the screenshots**

```bash
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
CAPTURE=1 npx playwright test --grep @capture && ls captures/m1c && cd ..
```

Expected: all pass, including the smoke test `the panel explains a selected custodian and inspects the track it holds`:
- with a custodian selected, the reason and at most three options show, exactly one row marked chosen;
- with its track selected, the panel says `held by` and names the custodian, and the custody history has lines.

`captures/m1c` adds:
- `valley-watch-3100-selected.png`: the drone panel with Why?, the footprint around the selected drone, and the unrelated symbols dimmed;
- `valley-watch-3100-track.png`: the track panel with its ellipse glyph and history.

Attach the paths to the task report.

- [ ] **Step 6: Commit**

```bash
git add web/src/App.tsx web/src/scene/Footprint.tsx web/src/scene/Links.tsx \
  web/src/scene/Scene.tsx web/src/scene/Symbols.tsx web/src/scene/focus.ts \
  web/src/scene/frameCache.ts web/src/state/store.ts web/src/transport/types.ts \
  web/src/ui/DronePanel.tsx web/src/ui/LabelLayer.tsx web/src/ui/Panel.tsx \
  web/src/ui/Sparkline.tsx web/src/ui/TrackPanel.tsx web/src/ui/app.css web/src/ui/reasonText.ts \
  web/src/ui/trackHistory.ts web/src/ui/useSampled.ts web/e2e/capture.spec.ts \
  web/e2e/smoke.spec.ts web/src/scene/focus.test.ts web/src/ui/reasonText.test.ts \
  web/src/ui/trackHistory.test.ts
git commit -m "feat(web): selection panel with Why?, track inspection, focus and the footprint"
```

---


### Task 13: The lenses: operator picture, truth, and View as Dnn

**Files:**
- Modify: `web/src/scene/Scene.tsx`
- Modify: `web/src/scene/Symbols.tsx`
- Modify: `web/src/scene/Terrain.tsx`
- Create: `web/src/scene/TruthLens.tsx`
- Modify: `web/src/scene/frameCache.ts`
- Modify: `web/src/scene/terrainMaterial.ts`
- Create: `web/src/scene/viewLens.ts`
- Modify: `web/src/state/store.ts`
- Modify: `web/src/ui/LabelLayer.tsx`
- Create: `web/src/ui/LensSwitch.tsx`
- Modify: `web/src/ui/StageChrome.tsx`
- Modify: `web/src/ui/app.css`
- Modify: `web/src/ui/keys.ts`
- Modify: `web/src/ui/labels.ts`
- Modify: `web/e2e/capture.spec.ts`
- Modify: `web/e2e/smoke.spec.ts`
- Create: `web/src/scene/viewLens.test.ts`

**Interfaces:**
- Consumes: Task 6's vehicle holder and drone view; Task 7's `query('view', id)` and its decoder; Task 10's `frameCache`, `FrameDriver`, symbol writer and `MARK.ghost`; Task 11's labels; Task 9's `StageChrome` and `keys`; Task 8's `terrainMaterial` and tokens.
- Produces:
  - `useStore`: `lens: 'picture' | 'truth' | 'view'` (default `'picture'`), `viewDrone`, `viewResult`, `setLens(lens)` (View as takes the selected drone, and is refused without one), `setViewResult`.
  - `web/src/scene/viewLens.ts`: `ViewLayers`, `viewLayers()`, `loadView(out, result)` (the drone's tracks in identity order, and every winning claim it knows as a link) and `advanceView(out, tick, dt, drones, height)` (each track predicted by its own velocity to the display tick, and the drone at its own position), in the frame layers' layouts.
  - `FrameDriver({ session })`: under View as, it replaces the frame cache's tracks, fleet and links with the viewed drone's, so no layer needs lens logic of its own.
  - `web/src/scene/TruthLens.tsx`: an error line from each true vehicle to the operator track the evaluator pairs it with. The symbol layer draws truth ghosts (hollow, grey, haloless) only in the Truth lens.
  - `terrainMaterial`: `uCoverage`, `uCoverageOn`, `uGrid`, `uCellM` and the coverage wash (`COVERAGE_WASH = 0.05`); `coverageFreshness(ageS)`: 1 within 5 s, 0 from 120 s or never observed.
  - `web/src/ui/LensSwitch.tsx`: `Picture · Truth · View as D12`, with keys `1`, `2` and `3`. The lens tag (`OPERATOR PICTURE`, `TRUTH · EVALUATOR`, `VIEW AS D12 · LOCAL KNOWLEDGE`) is always on, and the two non-default lenses add an inset frame in the tag's colour.

Spec §7.3 defines three lenses. They are information boundaries, and the task keeps each one to its source.

**Picture** (default) draws what the ground station has: its tracks, its fleet picture and the custody links resolved against its tracks. Vehicles are never drawn.

**Truth** adds the evaluator's view:
- a hollow ghost at each true vehicle position;
- an error line from each vehicle to the track that holds it under the evaluator's custody rule (Task 6's holder column), so the lens draws the same pairing the custody metric counts.

Ghosts are grey, haloless and drawn first, beneath everything: visibly the poorer layer.

**View as Dnn** draws only the drone query (Task 6), fetched at 2 Hz:
- its own tracks, predicted forward by their own velocity estimates to each display tick;
- every winning claim it knows as a link. Only its own draws a line: it hears teammates' claims, not where they are, and a link needs its drone drawn;
- its coverage grid, as a luminance wash in the terrain shader (luminance only, so the staleness ramp stays the one hue ramp);
- the drone itself at its navigation position.

It never reads the station's picture, the fleet picture or truth, and it draws no teammates: a drone keeps no teammate positions. The swap happens in `FrameDriver`: tracks, fleet and links in the frame cache become the drone's, and every layer (symbols, links, labels, picking) draws them unchanged.

The switch is a cut (departure 4). The lens tag and the inset frame carry the change. The lens governs the stage: the HUD, the panel and the timeline are the operator's instruments and keep the operator's figures under View as, while in Truth the HUD's custody figure becomes the evaluator's count (Task 14).

- [ ] **Step 1: Write the failing tests**

In `web/e2e/capture.spec.ts`, after:
```ts
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-track.png` });
```
insert:
```ts
  // The Truth lens, then View as the first custodian.
  await page.keyboard.press('2');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-truth.png` });
  await page.evaluate(() => {
    const s = (window as unknown as { __skeinStore: { getState(): { curr: { links: Float32Array } | null; select(x: object): void } } })
      .__skeinStore.getState();
    const drone = s.curr?.links[0];
    if (drone !== undefined) s.select({ kind: 'drone', id: drone });
  });
  await page.keyboard.press('3');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-view.png` });
  await page.keyboard.press('1');
```

In `web/e2e/smoke.spec.ts`, after:
```ts
  await expect(page.getByTestId('history').locator('li').first()).toBeVisible();
});

```
insert:
```ts
test('the three lenses: picture, truth with ghosts, and one drone\'s own knowledge', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const drone = await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
    return window.__skeinStore.getState().curr!.links[0];
  });
  const tag = page.getByTestId('lens-tag');
  await expect(tag).toHaveText('OPERATOR PICTURE');
  const kinds = () =>
    page.evaluate(() => {
      const m = window.__skeinMarks;
      const count = (k: number) => Array.from(m.kind.subarray(0, m.count)).filter((x) => x === k).length;
      // MARK: drone 1, track 2, station 3, ghost 4.
      return { drones: count(1), tracks: count(2), ghosts: count(4) };
    });
  expect((await kinds()).ghosts).toBe(0);
  await page.keyboard.press('2');
  await expect(tag).toHaveText('TRUTH · EVALUATOR');
  // One ghost per true vehicle.
  await expect.poll(async () => (await kinds()).ghosts).toBe(12);
  // View as needs a selected drone.
  await page.keyboard.press('3');
  await expect(tag).toHaveText('TRUTH · EVALUATOR');
  await page.evaluate((id) => window.__skeinStore.getState().select({ kind: 'drone', id }), drone);
  await page.keyboard.press('3');
  await expect(tag).toHaveText(`VIEW AS D${drone} · LOCAL KNOWLEDGE`);
  // Only the viewed drone is drawn, no truth, and its own tracks once its view arrives.
  await expect.poll(async () => (await kinds()).drones).toBe(1);
  await expect.poll(async () => (await kinds()).tracks).toBeGreaterThan(0);
  expect((await kinds()).ghosts).toBe(0);
  await page.keyboard.press('1');
  await expect(tag).toHaveText('OPERATOR PICTURE');
  await expect.poll(async () => (await kinds()).drones).toBe(50);
});

```

Create `web/src/scene/viewLens.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import type { DroneViewResult } from '../transport/types';
import { advanceView, loadView, viewLayers } from './viewLens';

const track = (origin: number, seq: number, e: number, ve: number) => ({
  id: { origin, seq },
  e,
  n: 100,
  ve,
  vn: 0,
  cee: 16,
  cen: 0,
  cnn: 16,
  age_s: 0.5,
  confirmed: true,
});

const result: DroneViewResult = {
  view: {
    id: 2,
    tick: 100,
    pos: { e: 0, n: 0, u: 0 },
    vel: { e: 0, n: 0, u: 0 },
    tracks: [track(5, 1, 1000, 10), track(2, 7, 500, 0)],
    claims: [
      { holder: 2, slot: { track: { origin: 5, seq: 1 }, index: 0 }, bid: 0.8, tick: 99 },
      { holder: 9, slot: { track: { origin: 2, seq: 7 }, index: 0 }, bid: 0.6, tick: 95 },
    ],
    intent_version: 0,
  },
  coverage: new Uint16Array(0),
};

describe('the View-as lens (spec §7.3)', () => {
  test('draws the drone and its tracks predicted to the display tick, and knows every claim', () => {
    const out = viewLayers();
    loadView(out, result);
    // Tracks in identity order, as the operator picture's layout requires.
    expect(out.trackCount).toBe(2);
    expect([out.tracks[TRACK.origin], out.tracks[TRACK.seq]]).toEqual([2, 7]);
    // Every claim it knows is a link; only its own will draw, since drone 9 is not drawn.
    expect(out.linkCount).toBe(2);
    expect(Array.from(out.linkView)).toEqual([2, 5, 1, 0, 9, 2, 7, 0]);
    // Drone 2 is the second row of the drone layer (DRONE_STRIDE 6).
    const drones = new Float32Array([1, 1, 1, 0, 0, 2, 300, 400, 900, 0, 0, 3]);
    advanceView(out, 120, 0.1, drones, () => 50);
    // 20 ticks (2 s) later, (5, 1) has moved 20 m east by its own estimate, and aged 2 s.
    const o = TRACK_STRIDE;
    expect(out.tracks[o + TRACK.e]).toBeCloseTo(1020, 9);
    expect(out.tracks[o + TRACK.u]).toBe(50);
    expect(out.tracks[o + TRACK.age]).toBeCloseTo(2.5, 6);
    expect(out.fleetCount).toBe(1);
    expect(Array.from(out.fleet)).toEqual([2, 300, 400, 900, 0]);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd web && npx vitest run src/scene/viewLens.test.ts && cd ..`
Expected: FAIL: the file cannot load, `Cannot find module './viewLens'`.

- [ ] **Step 3: Build the lenses**

In `web/src/scene/Scene.tsx`, after:
```tsx
import { Terrain } from './Terrain';
import { TileEdge } from './TileEdge';
import { Tracks } from './Tracks';
```
insert:
```tsx
import { TruthLens } from './TruthLens';
```

In `web/src/scene/Scene.tsx`, replace:
```tsx
  return (
    <div className="stage" data-testid="stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerMove={onPointerMove}>
      <Canvas className="scene" dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
        <FrameDriver />
        <CameraRig session={session} />
        <Terrain session={session} />
        <Roads session={session} />
        <Areas session={session} />
        <TileEdge session={session} />
        <Footprint session={session} />
        <Tracks />
        <Links />
        <Stalks session={session} />
```
with:
```tsx
  return (
    <div className="stage" data-testid="stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerMove={onPointerMove}>
      <Canvas className="scene" dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
        <FrameDriver session={session} />
        <CameraRig session={session} />
        <Terrain session={session} />
        <Roads session={session} />
        <Areas session={session} />
        <TileEdge session={session} />
        <Footprint session={session} />
        <TruthLens />
        <Tracks />
        <Links />
        <Stalks session={session} />
```

In `web/src/scene/Symbols.tsx`, replace:
```tsx
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { droneRelated, focus, focusAlpha, trackRelated } from './focus';
```
with:
```tsx
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import {
  DRONE,
  DRONE_STRIDE,
  FLEET,
  FLEET_STRIDE,
  LINK,
  LINK_STRIDE,
  TRACK,
  TRACK_STRIDE,
  VEHICLE,
  VEHICLE_STRIDE,
} from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { droneRelated, focus, focusAlpha, trackRelated } from './focus';
```

In `web/src/scene/Symbols.tsx`, after:
```tsx
      held: new Uint8Array(MAX_TRACKS),
      friendly: new THREE.Color(COLORS.friendly),
      selection: new THREE.Color(COLORS.selection),
```
insert:
```tsx
      truth: new THREE.Color(COLORS.truth),
```

In `web/src/scene/Symbols.tsx`, replace:
```tsx
  useFrame((state) => {
    const c = frameCache;
    const w = res.writer;
    const { selection } = useStore.getState();
    const { header, heights } = session.terrain;
    w.begin(state.camera, state.size.width, state.size.height);
    w.put(station.e, station.u, -station.n, cellOf('ground-station'), res.friendly, 1, MARK.station);

    // Tracks: held when a custody link reaches them (spec §7.2).
```
with:
```tsx
  useFrame((state) => {
    const c = frameCache;
    const w = res.writer;
    const { selection, lens } = useStore.getState();
    const { header, heights } = session.terrain;
    w.begin(state.camera, state.size.width, state.size.height);
    // Truth ghosts first, beneath everything: the evaluator's view is the poorer layer.
    if (lens === 'truth') {
      const ghost = cellOf('ghost');
      for (let v = 0; v < c.vehicleCount; v++) {
        const o = v * VEHICLE_STRIDE;
        w.put(c.vehicles[o + VEHICLE.e], c.vehicles[o + VEHICLE.u] + LIFT_M, -c.vehicles[o + VEHICLE.n], ghost, res.truth, 1, MARK.ghost, v);
      }
    }
    w.put(station.e, station.u, -station.n, cellOf('ground-station'), res.friendly, 1, MARK.station);

    // Tracks: held when a custody link reaches them (spec §7.2).
```

In `web/src/scene/Terrain.tsx`, replace:
```tsx
import { useMemo } from 'react';
import * as THREE from 'three';
import type { SessionInfo } from '../transport/types';
import { downsampleFactor } from './coords';
import { terrainMaterial } from './terrainMaterial';

export function buildTerrainGeometry(session: SessionInfo): THREE.BufferGeometry {
  const { header, heights } = session.terrain;
```
with:
```tsx
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { downsampleFactor } from './coords';
import { coverageFreshness, terrainMaterial } from './terrainMaterial';

export function buildTerrainGeometry(session: SessionInfo): THREE.BufferGeometry {
  const { header, heights } = session.terrain;
```

In `web/src/scene/Terrain.tsx`, after:
```tsx
export function Terrain({ session }: { session: SessionInfo }) {
  const geometry = useMemo(() => buildTerrainGeometry(session), [session]);
  const material = useMemo(() => terrainMaterial(), []);
```
insert:
```tsx
  const lens = useStore((s) => s.lens);
  const result = useStore((s) => s.viewResult);
  const coverage = useMemo(() => {
    const { header } = session.terrain;
    const cellM = session.scenario.search?.cell_m ?? 100;
    const cols = Math.ceil(((header.cols - 1) * header.cell_m) / cellM);
    const rows = Math.ceil(((header.rows - 1) * header.cell_m) / cellM);
    const texture = new THREE.DataTexture(new Uint8Array(cols * rows), cols, rows, THREE.RedFormat);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    return { texture, cols, rows, cellM };
  }, [session]);
  useEffect(() => () => coverage.texture.dispose(), [coverage]);

  // The viewed drone's coverage, refreshed when a query lands (2 Hz), never per frame.
  useEffect(() => {
    const u = material.uniforms;
    u.uCoverage.value = coverage.texture;
    u.uGrid.value.set(coverage.cols, coverage.rows);
    u.uCellM.value = coverage.cellM;
    const ages = result?.coverage;
    const on = lens === 'view' && !!ages && ages.length === coverage.cols * coverage.rows;
    u.uCoverageOn.value = on ? 1 : 0;
    if (on) {
      const data = coverage.texture.image.data as Uint8Array;
      for (let i = 0; i < ages.length; i++) data[i] = Math.round(255 * coverageFreshness(ages[i]));
      coverage.texture.needsUpdate = true;
    }
  }, [lens, result, coverage, material]);

```

Create `web/src/scene/TruthLens.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useStore } from '../state/store';
import { TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
import { MAX_TRACKS, frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { findTrack } from './linkSegments';
import { COLORS } from './palette';
import { LIFT_M } from './Tracks';
import { disposeWideLines, showWideLines, wideLines } from './wideLines';

/**
 * The Truth lens's error lines (spec §7.3): from each true vehicle position to the operator track
 * the evaluator counts as holding it, in the neutral truth colour, drawn beneath the picture. The
 * ghosts themselves are drawn by `Symbols`. Nothing here outside the Truth lens.
 */
export function TruthLens() {
  const lines = useMemo(
    () =>
      wideLines(MAX_TRACKS, {
        color: COLORS.truth,
        widthPx: LINE_PX.errorLine,
        opacity: 0.8,
        renderOrder: 8,
        depthTest: false,
      }),
    [],
  );
  useEffect(() => () => disposeWideLines(lines), [lines]);

  useFrame((state) => {
    const c = frameCache;
    let k = 0;
    if (useStore.getState().lens === 'truth') {
      const p = lines.positions;
      for (let v = 0; v < c.vehicleCount; v++) {
        const o = v * VEHICLE_STRIDE;
        if (c.vehicles[o + VEHICLE.holderOrigin] < 0) continue;
        const t = findTrack(c.tracks, c.trackCount, c.vehicles[o + VEHICLE.holderOrigin], c.vehicles[o + VEHICLE.holderSeq]);
        if (t < 0) continue;
        const ot = t * TRACK_STRIDE;
        const s = k++ * 6;
        p[s] = c.vehicles[o + VEHICLE.e];
        p[s + 1] = c.vehicles[o + VEHICLE.u] + LIFT_M;
        p[s + 2] = -c.vehicles[o + VEHICLE.n];
        p[s + 3] = c.tracks[ot + TRACK.e];
        p[s + 4] = c.tracks[ot + TRACK.u] + LIFT_M;
        p[s + 5] = -c.tracks[ot + TRACK.n];
      }
    }
    showWideLines(lines, k, state.size.width, state.size.height);
  });

  return <primitive object={lines.line} />;
}
```

In `web/src/scene/frameCache.ts`, replace:
```ts
import { useFrame } from '@react-three/fiber';
import { useStore } from '../state/store';
import { focus, updateFocus } from './focus';
import {
  DRONE,
  DRONE_STRIDE,
```
with:
```ts
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import { useStore } from '../state/store';
import type { DroneViewResult, SessionInfo } from '../transport/types';
import { heightAt } from './coords';
import { focus, updateFocus } from './focus';
import { advanceView, loadView, viewLayers } from './viewLens';
import {
  DRONE,
  DRONE_STRIDE,
```

In `web/src/scene/frameCache.ts`, replace:
```ts
  return -1;
}

/** Fills `frameCache` before any layer draws (it runs first in the frame loop). */
export function FrameDriver() {
  useFrame((_, dt) => {
    const { prev, curr, prevAt, currAt, selection } = useStore.getState();
    if (!prev || !curr) return;
    updateFocus(focus, selection, curr.links, dt);
    const c = frameCache;
```
with:
```ts
  return -1;
}

const view = viewLayers();
let loaded: DroneViewResult | null = null;

/**
 * Fills `frameCache` before any layer draws (it runs first in the frame loop). Under the View-as
 * lens the picture's tracks, fleet and links are replaced by the viewed drone's own knowledge, so
 * every layer draws that drone's view with no lens logic of its own (spec §7.3).
 */
export function FrameDriver({ session }: { session: SessionInfo }) {
  const height = useMemo(() => {
    const { header, heights } = session.terrain;
    return (e: number, n: number) => heightAt(header, heights, e, n);
  }, [session]);
  useFrame((_, dt) => {
    const { prev, curr, prevAt, currAt, selection, lens, viewResult } = useStore.getState();
    if (!prev || !curr) return;
    updateFocus(focus, selection, curr.links, dt);
    const c = frameCache;
```

In `web/src/scene/frameCache.ts`, replace:
```ts
    c.vehicleCount = Math.min(MAX_TRACKS, Math.floor(curr.vehicles.length / VEHICLE_STRIDE));
    c.links = curr.links;
    c.tick = curr.tick;
    c.version++;
  }, -2);
  return null;
}
```
with:
```ts
    c.vehicleCount = Math.min(MAX_TRACKS, Math.floor(curr.vehicles.length / VEHICLE_STRIDE));
    c.links = curr.links;
    c.tick = curr.tick;
    if (lens === 'view') {
      if (viewResult !== loaded && viewResult) {
        loadView(view, viewResult);
        loaded = viewResult;
      }
      advanceView(view, curr.tick, 1 / session.tickHz, c.drones, height);
      const shown = viewResult ? view.trackCount : 0;
      for (let i = 0; i < shown * TRACK_STRIDE; i++) c.tracks[i] = view.tracks[i];
      c.trackCount = shown;
      c.fleet.set(view.fleet);
      c.fleetCount = viewResult ? view.fleetCount : 0;
      c.links = viewResult ? view.linkView : EMPTY;
    }
    c.version++;
  }, -2);
  return null;
}

const EMPTY = new Float32Array(0);
```

In `web/src/scene/terrainMaterial.ts`, replace:
```ts
import * as THREE from 'three';
import { COLORS, CONTOUR_ALPHA } from './palette';

/**
 * Dark tactical terrain: hillshade from the surface normal plus contour lines every `interval`
 * meters. Relief comes through light, not hue (spec §9 rule 1), and the lit side stays below
 * every symbol in luminance.
 */
export function terrainMaterial(interval = 50): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
```
with:
```ts
import * as THREE from 'three';
import { COLORS, CONTOUR_ALPHA } from './palette';

/** Under the View-as lens, a cell just observed is washed this far toward white. */
export const COVERAGE_WASH = 0.05;

/**
 * Dark tactical terrain: hillshade from the surface normal plus contour lines every `interval`
 * meters. Relief comes through light, not hue (spec §9 rule 1), and the lit side stays below
 * every symbol in luminance. Under the View-as lens, `uCoverage` (one byte of freshness per search
 * cell, `uGrid` cells of `uCellM` m) washes each cell toward white by how recently the viewed drone
 * knows it was observed: luminance only, so the staleness ramp stays the one hue ramp.
 */
export function terrainMaterial(interval = 50): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
```

In `web/src/scene/terrainMaterial.ts`, replace:
```ts
      uLit: { value: new THREE.Color(COLORS.terrainLit) },
      uContour: { value: new THREE.Color(COLORS.contour) },
      uContourAlpha: { value: CONTOUR_ALPHA },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        vNormal = normal;
        vHeight = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
```
with:
```ts
      uLit: { value: new THREE.Color(COLORS.terrainLit) },
      uContour: { value: new THREE.Color(COLORS.contour) },
      uContourAlpha: { value: CONTOUR_ALPHA },
      uCoverage: { value: null as THREE.Texture | null },
      uCoverageOn: { value: 0 },
      uGrid: { value: new THREE.Vector2(1, 1) },
      uCellM: { value: 100 },
      uWash: { value: new THREE.Color(COLORS.selection) },
      uWashAlpha: { value: COVERAGE_WASH },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying float vHeight;
      varying vec2 vGround;
      void main() {
        vNormal = normal;
        vHeight = position.y;
        vGround = vec2(position.x, -position.z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
```

In `web/src/scene/terrainMaterial.ts`, replace:
```ts
      uniform vec3 uLit;
      uniform vec3 uContour;
      uniform float uContourAlpha;
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        float shade = clamp(dot(normalize(vNormal), uLight), 0.0, 1.0);
        vec3 color = mix(uBase, uLit, shade);
        float f = vHeight / uInterval;
        float line = 1.0 - smoothstep(0.0, 1.5 * fwidth(f), abs(fract(f - 0.5) - 0.5));
        gl_FragColor = vec4(mix(color, uContour, line * uContourAlpha), 1.0);
```
with:
```ts
      uniform vec3 uLit;
      uniform vec3 uContour;
      uniform float uContourAlpha;
      uniform sampler2D uCoverage;
      uniform float uCoverageOn;
      uniform vec2 uGrid;
      uniform float uCellM;
      uniform vec3 uWash;
      uniform float uWashAlpha;
      varying vec3 vNormal;
      varying float vHeight;
      varying vec2 vGround;
      void main() {
        float shade = clamp(dot(normalize(vNormal), uLight), 0.0, 1.0);
        vec3 color = mix(uBase, uLit, shade);
        if (uCoverageOn > 0.5) {
          vec2 cell = floor(vGround / uCellM);
          float fresh = texture2D(uCoverage, (cell + 0.5) / uGrid).r;
          color = mix(color, uWash, uWashAlpha * fresh);
        }
        float f = vHeight / uInterval;
        float line = 1.0 - smoothstep(0.0, 1.5 * fwidth(f), abs(fract(f - 0.5) - 0.5));
        gl_FragColor = vec4(mix(color, uContour, line * uContourAlpha), 1.0);
```

In `web/src/scene/terrainMaterial.ts`, after:
```ts
      }`,
  });
}
```
insert:
```ts

/** Freshness of a cell `ageS` seconds after it was last observed: 1 within 5 s, 0 from 120 s or never. */
export function coverageFreshness(ageS: number): number {
  if (ageS >= 65535) return 0;
  return Math.min(1, Math.max(0, (120 - ageS) / (120 - 5)));
}
```

Create `web/src/scene/viewLens.ts`:
```ts
import { DRONE_STRIDE, FLEET, FLEET_STRIDE, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { DroneViewResult } from '../transport/types';

/** Tracks a drone knows are drawn at most this many. */
const MAX_VIEW_TRACKS = 256;

/**
 * The "View as Dnn" lens (spec §7.3): the scene redrawn from one drone's knowledge alone, never
 * from truth or the operator picture, in the frame layers' layouts so every layer draws it
 * unchanged. `load` takes a drone query (2 Hz); `advance` moves it to each display frame.
 */
export interface ViewLayers {
  id: number;
  /** The query's tick: tracks are predicted forward from it. */
  tick: number;
  tracks: Float32Array;
  trackCount: number;
  /** Each track's position and age at the query's tick. */
  base: Float32Array;
  fleet: Float32Array;
  fleetCount: number;
  links: Float32Array;
  linkCount: number;
  /** The first `linkCount` links, as a view the frame cache can hold. */
  linkView: Float32Array;
}

export function viewLayers(): ViewLayers {
  return {
    id: 0,
    tick: 0,
    tracks: new Float32Array(MAX_VIEW_TRACKS * TRACK_STRIDE),
    trackCount: 0,
    base: new Float32Array(MAX_VIEW_TRACKS * 3),
    fleet: new Float32Array(FLEET_STRIDE),
    fleetCount: 0,
    links: new Float32Array(MAX_VIEW_TRACKS * LINK_STRIDE),
    linkCount: 0,
    linkView: new Float32Array(0),
  };
}

/**
 * Take a drone's view: its tracks in identity order, and every winning claim it knows as a link.
 * Only its own claims draw a line: the drone hears teammates' claims, not where they are, and the
 * links layer skips a link whose drone is not drawn. The rest still mark their tracks as held.
 */
export function loadView(out: ViewLayers, result: DroneViewResult): void {
  const v = result.view;
  const tracks = [...v.tracks].sort((a, b) => a.id.origin - b.id.origin || a.id.seq - b.id.seq);
  out.id = v.id;
  out.tick = v.tick;
  out.trackCount = Math.min(tracks.length, MAX_VIEW_TRACKS);
  for (let i = 0; i < out.trackCount; i++) {
    const t = tracks[i];
    out.tracks.set([t.id.origin, t.id.seq, t.e, t.n, 0, t.ve, t.vn, t.cee, t.cen, t.cnn, t.age_s, 0], i * TRACK_STRIDE);
    out.base.set([t.e, t.n, t.age_s], i * 3);
  }
  out.linkCount = 0;
  for (const c of v.claims) {
    if (!c.slot || out.linkCount >= MAX_VIEW_TRACKS) continue;
    out.links.set([c.holder, c.slot.track.origin, c.slot.track.seq, 0], out.linkCount * LINK_STRIDE);
    out.linkCount++;
  }
  out.linkView = out.links.subarray(0, out.linkCount * LINK_STRIDE);
}

/**
 * Move the view to display tick `tick`: each track predicted by its own velocity estimate, and
 * the drone itself at its own navigation position (its row of the drone layer `drones`).
 * `height(e, n)` is the terrain under a track.
 */
export function advanceView(out: ViewLayers, tick: number, dt: number, drones: Float32Array, height: (e: number, n: number) => number): void {
  const ahead = Math.max(0, tick - out.tick) * dt;
  for (let i = 0; i < out.trackCount; i++) {
    const o = i * TRACK_STRIDE;
    const e = out.base[i * 3] + out.tracks[o + TRACK.ve] * ahead;
    const n = out.base[i * 3 + 1] + out.tracks[o + TRACK.vn] * ahead;
    out.tracks[o + TRACK.e] = e;
    out.tracks[o + TRACK.n] = n;
    out.tracks[o + TRACK.u] = height(e, n);
    out.tracks[o + TRACK.age] = out.base[i * 3 + 2] + ahead;
  }
  const d = (out.id - 1) * DRONE_STRIDE;
  out.fleetCount = out.id > 0 && d + DRONE_STRIDE <= drones.length ? 1 : 0;
  out.fleet[FLEET.id] = out.id;
  out.fleet[FLEET.e] = drones[d];
  out.fleet[FLEET.n] = drones[d + 1];
  out.fleet[FLEET.u] = drones[d + 2];
  out.fleet[FLEET.age] = 0;
}
```

In `web/src/state/store.ts`, replace:
```ts
import { create } from 'zustand';
import type { Frame } from '../transport/frame';
import type { DroneInfo, SessionInfo, SimEvent, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;
```
with:
```ts
import { create } from 'zustand';
import type { Frame } from '../transport/frame';
import type { DroneInfo, DroneViewResult, SessionInfo, SimEvent, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;
```

In `web/src/state/store.ts`, after:
```ts
/** What the operator selected: a drone by id, or an operator track by identity. */
export type Selection = { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number };

```
insert:
```ts
/** The lens (spec §7.3): the operator picture, evaluator truth, or one drone's own knowledge. */
export type Lens = 'picture' | 'truth' | 'view';

```

In `web/src/state/store.ts`, after:
```ts
  showFootprint: boolean;
  setDroneInfo(info: DroneInfo | null): void;
  toggleFootprint(): void;
```
insert:
```ts
  lens: Lens;
  /** The drone the View-as lens shows, and its latest knowledge (2 Hz query). */
  viewDrone: number | null;
  viewResult: DroneViewResult | null;
  /** Switch lens; View as takes the selected drone and is refused without one. */
  setLens(lens: Lens): void;
  setViewResult(result: DroneViewResult | null): void;
```

In `web/src/state/store.ts`, after:
```ts
    set({ droneInfo: info, nisSamples: nis === null || nis === undefined ? samples : [...samples, nis].slice(-60) });
  },
  toggleFootprint: () => set({ showFootprint: !get().showFootprint }),
```
insert:
```ts
  lens: 'picture',
  viewDrone: null,
  viewResult: null,
  setLens: (lens) => {
    if (lens !== 'view') {
      set({ lens, viewDrone: null, viewResult: null });
      return;
    }
    const { selection, viewDrone } = get();
    const id = selection?.kind === 'drone' ? selection.id : viewDrone;
    if (id !== null) set({ lens, viewDrone: id, viewResult: id === viewDrone ? get().viewResult : null });
  },
  setViewResult: (viewResult) => set({ viewResult }),
```

In `web/src/ui/LabelLayer.tsx`, after:
```tsx
const KEY_STATION = 3e10;
const KEY_BADGE = 4e10;
const KEY_AREA = 5e10;
```
insert:
```tsx
const KEY_GHOST = 6e10;
```

In `web/src/ui/LabelLayer.tsx`, after:
```tsx
      else st.bucketSearch[cell]++;
      st.bucketX[cell] += x;
      st.bucketY[cell] += y;
```
insert:
```tsx
    } else if (kind === MARK.ghost) {
      const key = KEY_GHOST + a;
      let text = st.cache.get(key);
      if (!text) {
        text = { line1: `V${a + 1}`, line2: '', tone: 'truth', priority: PRIORITY.ghost };
        st.cache.set(key, text);
      }
      add(st, key, text, text.priority, x, y, SYMBOL_HALF, own);
```

In `web/src/ui/LabelLayer.tsx`, after:
```tsx
      p.l2.textContent = text.line2;
      p.l2.style.display = text.line2 ? 'block' : 'none';
      p.l2.className = `l2 ${text.tone}`;
```
insert:
```tsx
      p.el.className = text.tone === 'truth' ? 'label truth' : 'label';
```

Create `web/src/ui/LensSwitch.tsx`:
```tsx
import { useEffect } from 'react';
import { useStore } from '../state/store';

/** The viewed drone's knowledge is queried this often while the View-as lens is on, Hz. */
const VIEW_HZ = 2;

/** Keep `viewResult` current while the View-as lens is on. */
function useViewQuery(): void {
  useEffect(() => {
    let busy = false;
    const poll = () => {
      const { lens, viewDrone, transport } = useStore.getState();
      if (lens !== 'view' || viewDrone === null || !transport || busy) return;
      busy = true;
      void transport
        .query('view', viewDrone)
        .then((result) => {
          const s = useStore.getState();
          if (s.lens === 'view' && s.viewDrone === viewDrone) s.setViewResult(result);
        })
        .finally(() => {
          busy = false;
        });
    };
    const timer = setInterval(poll, 1000 / VIEW_HZ);
    const unsubscribe = useStore.subscribe((s, prev) => {
      if (s.viewDrone !== prev.viewDrone) poll();
    });
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, []);
}

/**
 * The three lenses (spec §7.3): the operator picture (what the ground station has), truth (the
 * evaluator's view) and View as Dnn (one drone's own knowledge). Keys 1, 2 and 3; the third needs
 * a selected drone.
 */
export function LensSwitch() {
  const lens = useStore((s) => s.lens);
  const selection = useStore((s) => s.selection);
  const viewDrone = useStore((s) => s.viewDrone);
  const setLens = useStore((s) => s.setLens);
  useViewQuery();
  const drone = lens === 'view' ? viewDrone : selection?.kind === 'drone' ? selection.id : null;
  return (
    <div className="segmented lens-switch" role="group" aria-label="Lens">
      <button type="button" aria-pressed={lens === 'picture'} onClick={() => setLens('picture')} title="Operator picture (1)">
        Picture
      </button>
      <button type="button" aria-pressed={lens === 'truth'} onClick={() => setLens('truth')} title="Truth (2)">
        Truth
      </button>
      <button type="button" aria-pressed={lens === 'view'} disabled={drone === null} onClick={() => setLens('view')} title="View as the selected drone (3)">
        View as {drone === null ? '—' : `D${drone}`}
      </button>
    </div>
  );
}
```

In `web/src/ui/StageChrome.tsx`, replace:
```tsx
import { view } from '../scene/CameraRig';
import { scaleBar } from '../scene/cameraMath';
import { useStore } from '../state/store';

function formatMeters(m: number): string {
  return m >= 1000 ? `${m / 1000} km` : `${m} m`;
}

/**
 * The stage's instruments (spec §7.2, §9 rule 3): a compass that turns with the view, a scale bar
 * (exact on the map, at the focus in 3D) and the Map · 3D switch. The compass and the scale bar
 * follow the camera by writing to the DOM directly, once per display frame, never through React.
 */
export function StageChrome() {
  const mode = useStore((s) => s.viewMode);
  const setViewMode = useStore((s) => s.setViewMode);
  const needle = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const barLabel = useRef<HTMLSpanElement>(null);
```
with:
```tsx
import { view } from '../scene/CameraRig';
import { scaleBar } from '../scene/cameraMath';
import { useStore } from '../state/store';
import { LensSwitch } from './LensSwitch';

function formatMeters(m: number): string {
  return m >= 1000 ? `${m / 1000} km` : `${m} m`;
}

/** The persistent lens tag: the viewer always knows which lens is on (design direction §5). */
function lensTag(lens: string, drone: number | null): string {
  if (lens === 'truth') return 'TRUTH · EVALUATOR';
  if (lens === 'view') return `VIEW AS D${drone} · LOCAL KNOWLEDGE`;
  return 'OPERATOR PICTURE';
}

/**
 * The stage's instruments (spec §7.2, §7.3, §9 rule 3): the lens tag and switch, a compass that
 * turns with the view, a scale bar (exact on the map, at the focus in 3D) and the Map · 3D switch.
 * The compass and the scale bar follow the camera by writing to the DOM directly, once per display
 * frame, never through React.
 */
export function StageChrome() {
  const mode = useStore((s) => s.viewMode);
  const setViewMode = useStore((s) => s.setViewMode);
  const lens = useStore((s) => s.lens);
  const viewDrone = useStore((s) => s.viewDrone);
  const needle = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const barLabel = useRef<HTMLSpanElement>(null);
```

In `web/src/ui/StageChrome.tsx`, after:
```tsx
  return (
    <>
```
insert:
```tsx
      <div className={`lens-tag ${lens}`} data-testid="lens-tag" data-lens={lens}>
        {lensTag(lens, viewDrone)}
      </div>
      {lens !== 'picture' && <div className={`lens-frame ${lens}`} />}
      <LensSwitch />
```

In `web/src/ui/app.css`, after:
```css
.segmented button { border: none; background: none; padding: 4px 8px; font-size: 12px; color: var(--muted); cursor: pointer; }
.segmented button[aria-pressed='true'] { background: var(--line); color: var(--text); }
.mode-switch { position: absolute; top: 16px; right: 16px; }
```
insert:
```css
.lens-switch { position: absolute; left: 16px; bottom: 16px; }
.lens-switch button:disabled { cursor: default; opacity: 0.6; }
.lens-tag { position: absolute; top: 16px; left: 16px; font-size: 12px; letter-spacing: 0.08em; color: var(--muted); pointer-events: none; }
.lens-tag.truth { color: var(--truth); }
.lens-tag.view { color: var(--friendly); }
.lens-frame { position: absolute; inset: 0; border: 2px solid; pointer-events: none; }
.lens-frame.truth { border-color: var(--truth); }
.lens-frame.view { border-color: var(--friendly); }
.label.truth { color: var(--truth); }
```

In `web/src/ui/keys.ts`, after:
```ts
    { key: 'm', label: 'Tactical map', run: () => s.setViewMode('map') },
    { key: 'p', label: '3D perspective', run: () => s.setViewMode('3d') },
    { key: 'escape', label: 'Clear the selection', run: () => s.select(null) },
```
insert:
```ts
    { key: '1', label: 'Operator picture', run: () => s.setLens('picture') },
    { key: '2', label: 'Truth', run: () => s.setLens('truth') },
    { key: '3', label: 'View as the selected drone', run: () => s.setLens('view') },
```

In `web/src/ui/labels.ts`, replace:
```ts
  ghost: 1,
} as const;

/** How line 2 is inked: the attention colour, the staleness ramp, or plain text. */
export type Tone = 'attention' | 'ramp' | 'plain';

export interface LabelText {
  line1: string;
```
with:
```ts
  ghost: 1,
} as const;

/** How a label is inked: the attention colour, the staleness ramp, plain text, or truth grey. */
export type Tone = 'attention' | 'ramp' | 'plain' | 'truth';

export interface LabelText {
  line1: string;
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd web && npx vitest run && cd ..`
Expected: PASS, including `the View-as lens (spec §7.3)`: `draws the drone and its tracks predicted to the display tick, and knows every claim`.

- [ ] **Step 5: Run the web checks and capture the screenshots**

```bash
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
CAPTURE=1 npx playwright test --grep @capture && ls captures/m1c && cd ..
```

Expected: all pass, including the smoke test `the three lenses: picture, truth with ghosts, and one drone's own knowledge`:
- **Picture**: no ghosts.
- **Truth**: 12 ghosts, one per vehicle.
- **View as**: the `3` key does nothing until a drone is selected. Then exactly one drone mark, the drone's own tracks, and no ghosts.
- **Back to Picture**: all 50 drones.

`captures/m1c` adds:
- `valley-watch-3100-truth.png`: grey ghosts with error lines, the `TRUTH · EVALUATOR` tag and frame;
- `valley-watch-3100-view.png`: one drone, its own tracks and claims, and its coverage wash.

Attach the paths to the task report.

- [ ] **Step 6: Commit**

```bash
git add web/src/scene/Scene.tsx web/src/scene/Symbols.tsx web/src/scene/Terrain.tsx \
  web/src/scene/TruthLens.tsx web/src/scene/frameCache.ts web/src/scene/terrainMaterial.ts \
  web/src/scene/viewLens.ts web/src/state/store.ts web/src/ui/LabelLayer.tsx \
  web/src/ui/LensSwitch.tsx web/src/ui/StageChrome.tsx web/src/ui/app.css web/src/ui/keys.ts \
  web/src/ui/labels.ts web/e2e/capture.spec.ts web/e2e/smoke.spec.ts \
  web/src/scene/viewLens.test.ts
git commit -m "feat(web): operator picture, truth and view-as lenses"
```

---


### Task 14: The HUD's custody summary, the event timeline, the keys overlay and the loading screen

**Files:**
- Modify: `web/src/App.tsx`
- Modify: `web/src/state/store.ts`
- Modify: `web/src/transport/types.ts`
- Modify: `web/src/transport/workerTransport.ts`
- Create: `web/src/ui/EventStrip.tsx`
- Modify: `web/src/ui/Hud.tsx`
- Create: `web/src/ui/Overlays.tsx`
- Modify: `web/src/ui/Timeline.tsx`
- Modify: `web/src/ui/app.css`
- Create: `web/src/ui/hudMath.ts`
- Modify: `web/src/ui/keys.ts`
- Create: `web/src/ui/timelineMath.ts`
- Modify: `web/src/worker/protocol.ts`
- Modify: `web/src/worker/sim.worker.ts`
- Modify: `web/e2e/capture.spec.ts`
- Modify: `web/e2e/smoke.spec.ts`
- Create: `web/src/ui/hudMath.test.ts`
- Create: `web/src/ui/timelineMath.test.ts`

**Interfaces:**
- Consumes: Task 7's event log (`events`, `onEventsReset`, `FrameStats.droneMessages`); Task 6's vehicle holder; Task 13's `lens`; Task 12's `useSampled`; Task 9's `keys`; M1b's `findTrack`; the scenario's declared vehicle count.
- Produces:
  - `web/src/ui/hudMath.ts` (pure):
    - `heldTracks(tracks, links)`: distinct operator tracks a custody or handover link reaches;
    - `unheldTracks(tracks, links)`;
    - `evaluatorHeld(vehicles)`: vehicles whose evaluator holder is set;
    - `fleetCounts(drones) -> FleetCounts`;
    - `messageRate(history, drones, tickHz)` and `RATE_WINDOW_S = 10`: messages per drone-second over the last 10 simulated seconds.
  - `web/src/ui/Hud.tsx`:
    - the exercise name, the clock and the rate;
    - the custody figure `● N/12 held` (`· duplicates` when N exceeds the declared vehicles, never clamped). In Truth it becomes `N/12 in custody · evaluator`. It is amber when short and flashes once, 600 ms, when it falls; a click selects the next unheld track, cycling;
    - the fleet bar `24 custody · 26 search` and the message rate. Figures are sampled at 4 Hz.
  - `web/src/ui/timelineMath.ts` (pure): `Mark`, `markOf(event)` (detections, handoffs, drops and operator inputs; nothing else), `nextEvent(events, tick)`, `prevEvent(events, tick, tickHz)`, `describe(event)`.
  - `web/src/ui/EventStrip.tsx`: one mark per marked event over the scrubber, up to a faint line at the simulated horizon. Hovering names an event; a click seeks to it.
  - `web/src/ui/Timeline.tsx`: play/pause, previous and next event (`[`, `]`), the scrubber, the clock and the rates `1 2 4 8 16×` (`,`, `.`); `stepEvent(dir)` and `stepRate(dir)`.
  - `web/src/ui/Overlays.tsx`: `Toast` (a branched timeline, a refused input), `KeysOverlay` (`?` lists every shortcut from `keys.ts`) and `Loading`, the first frame a visitor sees.
  - `useStore`: `RATES = [10, 20, 40, 80, 160]` with 4× (40 ticks/s) the default; `horizon`; `toast` and `showToast`; `resetEvents(events, tick)`, which also resets the horizon.

Spec §7.6 puts the mission clock, fleet status by activity, the custody summary ("11/12 held") and the message rate in the HUD. §7.5 gives the timeline play/pause, rates 1×–16×, scrubbing, event ticks (detections, handoffs, drops) and "next event".

**The custody figure** answers the first half of the five-second test, how many vehicles are held.
- In Picture, N is the operator tracks a custody link reaches, and V is the vehicles the scenario declares; the tooltip states both.
- More tracks than vehicles means duplicate tracks. The figure shows `· duplicates` rather than clamping.
- In Truth, it is the evaluator's count under the custody rule and says so.
- A falling figure flashes once, the one pulse rule 8 needs for a state change.

**The timeline** knows only what has been simulated:
- the strip ends at the horizon, and `next` finds nothing beyond it (`no event simulated yet`);
- `previous` skips events within a second, so pressing it again keeps going back;
- a branch (an input after seeking back) resets the log and the horizon, and a toast says the earlier future was discarded.

**Rates.** Spec §7.5 asks for 1×–16×; the direction adds 2× and 8×. The default becomes 4×, as before.

- [ ] **Step 1: Write the failing tests**

In `web/e2e/capture.spec.ts`, after:
```ts
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-view.png` });
  await page.keyboard.press('1');
```
insert:
```ts
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-hud.png`, clip: { x: 0, y: 0, width: 1600, height: 44 } });
  await page.screenshot({ path: `${OUT}/valley-watch-3100-timeline.png`, clip: { x: 0, y: 844, width: 1600, height: 56 } });
```

In `web/e2e/smoke.spec.ts`, replace:
```ts
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 20);
  await expect(page.getByTestId('clock')).not.toHaveText('00:00');
  expect(errors).toEqual([]);
});

test('runs the default scenario, Valley Watch, with 50 drones and 12 vehicles that move', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
```
with:
```ts
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?scenario=/test-ridges.json&seed=1');
  await expect(page.locator('.scene canvas')).toBeVisible();
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 20);
  await expect(page.getByTestId('clock')).not.toHaveText('00:00');
  expect(errors).toEqual([]);
});

test('the HUD sums up custody and the timeline marks and steps through events', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  // "N/12 held": the vehicles the scenario declares.
  await expect(page.getByTestId('custody')).toHaveText(/^● \d+\/12( held| · duplicates)$/);
  await expect(page.getByTestId('fleet')).toHaveText(/^\d+ custody · \d+ search$/);
  await expect(page.getByTestId('message-rate')).toHaveText(/msg\/s·drone$/);
  // Truth: the evaluator's count, labelled as such.
  await page.keyboard.press('2');
  await expect(page.getByTestId('custody')).toHaveText(/^● \d+\/12 in custody · evaluator$/);
  await page.keyboard.press('1');
  // Next event: from 3 s before a track's first detection, the next mark is no later than it.
  const detection = await page.evaluate(() => {
    const e = window.__skeinStore.getState().events.find((x) => x.tick > 100 && 'TrackConfirmed' in x.kind);
    return e!.tick;
  });
  await page.evaluate((t) => window.__skeinStore.getState().seek(t - 30), detection);
  await page.keyboard.press(']');
  await page.waitForFunction((t) => (window.__skeinStore.getState().curr?.tick ?? 0) > t - 30, detection);
  const next = await page.evaluate(() => window.__skeinStore.getState().curr!.tick);
  expect(next).toBeLessThanOrEqual(detection);
  // Previous event: more than a second back.
  await page.keyboard.press('[');
  await page.waitForFunction((t) => (window.__skeinStore.getState().curr?.tick ?? t) < t - 10, next);
  await page.keyboard.press('?');
  await expect(page.getByTestId('keys')).toContainText('Next event');
});

test('runs the default scenario, Valley Watch, with 50 drones and 12 vehicles that move', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
```

In `web/e2e/smoke.spec.ts`, replace:
```ts
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 0);
  const sample = () =>
    page.evaluate(() => {
```
with:
```ts
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await expect(page.locator('.scene canvas')).toBeVisible();
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 0);
  const sample = () =>
    page.evaluate(() => {
```

In `web/e2e/smoke.spec.ts`, replace:
```ts
  expect(seen.floats).toBeGreaterThan(0);
  expect(seen.floats % 12).toBe(0);
  expect(seen.strides).toEqual({ drone: 6, vehicle: 6, fleet: 5, track: 12, link: 4 });
  await expect(page.getByTestId('tracks')).not.toHaveText('0 tracks');
  expect(errors).toEqual([]);
});
```
with:
```ts
  expect(seen.floats).toBeGreaterThan(0);
  expect(seen.floats % 12).toBe(0);
  expect(seen.strides).toEqual({ drone: 6, vehicle: 6, fleet: 5, track: 12, link: 4 });
  await expect(page.getByTestId('custody')).toHaveText(/\/12/);
  expect(errors).toEqual([]);
});
```

Create `web/src/ui/hudMath.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { evaluatorHeld, fleetCounts, heldTracks, messageRate, unheldTracks } from './hudMath';

/** An operator track with identity (origin, seq); other fields fixed. */
const track = (origin: number, seq: number) => [origin, seq, 0, 0, 0, 0, 0, 25, 0, 25, 0, 0];

describe('the custody figure', () => {
  const tracks = new Float32Array([...track(1, 0), ...track(2, 7), ...track(4, 1)]);

  test('counts distinct operator tracks a custody or handover link reaches', () => {
    // Drone 3 holds (1, 0) and drone 6 hands it over: one track. Drone 5 holds (2, 7). A link to a
    // track not in the picture counts for nothing.
    const links = new Float32Array([3, 1, 0, 0, 5, 2, 7, 0, 6, 1, 0, 1, 8, 9, 9, 0]);
    expect(heldTracks(tracks, links)).toBe(2);
    expect(unheldTracks(tracks, links)).toEqual([{ origin: 4, seq: 1 }]);
  });

  test('the evaluator counts vehicles its custody rule pairs with a track', () => {
    // VEHICLE_STRIDE 6: e, n, u, heading, holder origin, holder seq (−1 when none).
    const vehicles = new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, -1, 0, 0, 0, 0, 2, 7]);
    expect(evaluatorHeld(vehicles)).toBe(2);
  });
});

describe('the fleet bar', () => {
  test('counts drones by activity', () => {
    // DRONE_STRIDE 6; activity 2 search, 3 custody, 4 handover, 0 idle.
    const drones = new Float32Array([0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0]);
    expect(fleetCounts(drones)).toEqual({ custody: 2, handover: 1, search: 1, idle: 1 });
  });
});

describe('the message rate', () => {
  test('is messages per drone-second over the last ten simulated seconds', () => {
    const history = [
      { tick: 0, messages: 0 },
      { tick: 100, messages: 500 },
      { tick: 200, messages: 1500 },
      { tick: 250, messages: 2000 },
    ];
    // From tick 150 on: the window starts at the first sample within 100 ticks of 250, tick 200.
    // (2,000 − 1,500) messages in 5 s from 50 drones: 2 per drone-second.
    expect(messageRate(history, 50, 10)).toBe(2);
    expect(messageRate(history.slice(0, 1), 50, 10)).toBeNull();
    expect(messageRate([{ tick: 0, messages: 0 }, { tick: 5, messages: 9 }], 50, 10)).toBeNull();
  });
});
```

Create `web/src/ui/timelineMath.test.ts`:
```ts
import { describe as group, expect, test } from 'vitest';
import type { SimEvent } from '../transport/types';
import { describe, markOf, nextEvent, prevEvent } from './timelineMath';

const events: SimEvent[] = [
  { tick: 50, kind: { TrackConfirmed: { track: { origin: 3, seq: 0 } } } },
  { tick: 60, kind: { Custody: { drone: 3, track: { origin: 3, seq: 0 }, from: null } } },
  { tick: 400, kind: { Custody: { drone: 12, track: { origin: 3, seq: 0 }, from: 3 } } },
  { tick: 700, kind: { TrackRenamed: { old: { origin: 3, seq: 0 }, new: { origin: 1, seq: 2 } } } },
  { tick: 900, kind: { TrackDropped: { track: { origin: 1, seq: 2 } } } },
  { tick: 1000, kind: { OperatorInput: { SetTrackPriority: { track: { origin: 5, seq: 1 }, high: true } } } },
];

group('the event strip (spec §7.5: detections, handoffs, drops)', () => {
  test('marks detections, handoffs, drops and operator inputs, and nothing else', () => {
    expect(events.map(markOf)).toEqual(['detection', null, 'handoff', null, 'drop', 'input']);
  });

  test('steps to the next and previous marked event', () => {
    expect(nextEvent(events, 50)).toBe(400);
    expect(nextEvent(events, 1000)).toBeNull();
    expect(prevEvent(events, 905, 10)).toBe(400);
    expect(prevEvent(events, 911, 10)).toBe(900);
    expect(prevEvent(events, 55, 10)).toBeNull();
  });

  test('describes an event in a line', () => {
    expect(describe(events[2])).toBe('D3 → D12 · T3.0');
    expect(describe(events[4])).toBe('T1.2 dropped');
    expect(describe(events[5])).toBe('T5.1 set to high priority');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd web && npx vitest run src/ui/hudMath.test.ts src/ui/timelineMath.test.ts && cd ..`
Expected: FAIL, 2 of 2 files cannot load: `Cannot find module './hudMath'` and `Cannot find module './timelineMath'`.

- [ ] **Step 3: Build the HUD, the event strip, the timeline and the overlays**

In `web/src/App.tsx`, replace:
```tsx
import { Scene } from './scene/Scene';
import { useStore } from './state/store';
import { WorkerTransport } from './transport/workerTransport';
import { Hud } from './ui/Hud';
import { useShortcuts } from './ui/keys';
import { Panel } from './ui/Panel';
import { Timeline } from './ui/Timeline';
```
with:
```tsx
import { Scene } from './scene/Scene';
import { useStore } from './state/store';
import { WorkerTransport } from './transport/workerTransport';
import { formatClock } from './ui/format';
import { Hud } from './ui/Hud';
import { useShortcuts } from './ui/keys';
import { KeysOverlay, Loading, Toast } from './ui/Overlays';
import { Panel } from './ui/Panel';
import { Timeline } from './ui/Timeline';
```

In `web/src/App.tsx`, replace:
```tsx
    let active = true;
    const transport = WorkerTransport.create();
    const offFrame = transport.onFrame((f) => useStore.getState().receiveFrame(f, performance.now()));
    const offReset = transport.onEventsReset((events) => useStore.getState().resetEvents(events));
    const offError = transport.onError((m) => useStore.getState().setError(m));
    try {
      const { scenario, seed } = startParams();
```
with:
```tsx
    let active = true;
    const transport = WorkerTransport.create();
    const offFrame = transport.onFrame((f) => useStore.getState().receiveFrame(f, performance.now()));
    const offReset = transport.onEventsReset((events, tick) => {
      const s = useStore.getState();
      s.resetEvents(events, tick);
      const at = formatClock(tick, s.session?.tickHz ?? 10);
      s.showToast(`Timeline branched at ${at}; the earlier future is discarded`);
    });
    const offError = transport.onError((m) => useStore.getState().setError(m));
    try {
      const { scenario, seed } = startParams();
```

In `web/src/App.tsx`, replace:
```tsx
      </div>
    );
  }
  if (!session) return <div className="loading">Loading scenario…</div>;
  return (
    <div className="app">
      <Hud />
```
with:
```tsx
      </div>
    );
  }
  if (!session) return <Loading />;
  return (
    <div className="app">
      <Hud />
```

In `web/src/App.tsx`, after:
```tsx
        <Panel />
      </main>
      <Timeline />
```
insert:
```tsx
      <Toast />
      <KeysOverlay />
```

In `web/src/state/store.ts`, replace:
```ts
import type { Frame } from '../transport/frame';
import type { DroneInfo, DroneViewResult, SessionInfo, SimEvent, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 4× and 16× playback. */
export const RATES = [10, 40, 160] as const;

/** The tactical map (default) or 3D perspective (spec §7.2). */
export type ViewMode = 'map' | '3d';
```
with:
```ts
import type { Frame } from '../transport/frame';
import type { DroneInfo, DroneViewResult, SessionInfo, SimEvent, SimTransport } from '../transport/types';

/** Ticks per second for 1×, 2×, 4×, 8× and 16× playback (spec §7.5: rates 1×–16×). */
export const RATES = [10, 20, 40, 80, 160] as const;

/** The tactical map (default) or 3D perspective (spec §7.2). */
export type ViewMode = 'map' | '3d';
```

In `web/src/state/store.ts`, after:
```ts
  selection: Selection | null;
  /** The timeline's events from tick 0 to the simulated horizon (spec §7.5). */
  events: SimEvent[];
```
insert:
```ts
  /** The latest tick simulated on this timeline: beyond it nothing is known yet. */
  horizon: number;
  /** A one-line notice, shown for a few seconds. */
  toast: string | null;
  showToast(message: string | null): void;
```

In `web/src/state/store.ts`, replace:
```ts
  setLens(lens: Lens): void;
  setViewResult(result: DroneViewResult | null): void;
  receiveFrame(frame: Frame, now: number): void;
  resetEvents(events: SimEvent[]): void;
  setSession(transport: SimTransport, session: SessionInfo): void;
  setError(message: string): void;
  play(): void;
```
with:
```ts
  setLens(lens: Lens): void;
  setViewResult(result: DroneViewResult | null): void;
  receiveFrame(frame: Frame, now: number): void;
  /** A branch at `tick` discarded the events after it (and the horizon). */
  resetEvents(events: SimEvent[], tick: number): void;
  setSession(transport: SimTransport, session: SessionInfo): void;
  setError(message: string): void;
  play(): void;
```

In `web/src/state/store.ts`, replace:
```ts
  curr: null,
  prevAt: 0,
  currAt: 0,
  rate: RATES[1],
  playing: false,
  selection: null,
  events: [],
  viewMode: 'map',
  setViewMode: (viewMode) => set({ viewMode }),
  droneInfo: null,
```
with:
```ts
  curr: null,
  prevAt: 0,
  currAt: 0,
  rate: RATES[2],
  playing: false,
  selection: null,
  events: [],
  horizon: 0,
  toast: null,
  showToast: (toast) => set({ toast }),
  viewMode: 'map',
  setViewMode: (viewMode) => set({ viewMode }),
  droneInfo: null,
```

In `web/src/state/store.ts`, replace:
```ts
  },
  setViewResult: (viewResult) => set({ viewResult }),
  receiveFrame: (frame, now) => {
    const { curr, currAt, events } = get();
    // Start and seek frames (no ticks stepped) snap instead of sliding from the old position.
    const snap = !curr || frame.stats.ticksStepped === 0;
    set({
```
with:
```ts
  },
  setViewResult: (viewResult) => set({ viewResult }),
  receiveFrame: (frame, now) => {
    const { curr, currAt, events, horizon } = get();
    // Start and seek frames (no ticks stepped) snap instead of sliding from the old position.
    const snap = !curr || frame.stats.ticksStepped === 0;
    set({
```

In `web/src/state/store.ts`, replace:
```ts
      curr: frame,
      currAt: now,
      events: frame.events.length > 0 ? [...events, ...frame.events] : events,
    });
  },
  resetEvents: (events) => set({ events }),
  setSession: (transport, session) => set({ transport, session, error: null, events: [] }),
  setError: (message) => set({ error: message }),
  play: () => {
    const { transport, rate } = get();
```
with:
```ts
      curr: frame,
      currAt: now,
      events: frame.events.length > 0 ? [...events, ...frame.events] : events,
      horizon: Math.max(horizon, frame.tick),
    });
  },
  resetEvents: (events, tick) => set({ events, horizon: tick }),
  setSession: (transport, session) => set({ transport, session, error: null, events: [], horizon: 0 }),
  setError: (message) => set({ error: message }),
  play: () => {
    const { transport, rate } = get();
```

In `web/src/transport/types.ts`, replace:
```ts
  /** Queue an input for the next tick and record it; resolves to that tick. */
  send(input: OperatorInput): Promise<number>;
  onFrame(cb: (frame: import('./frame').Frame) => void): () => void;
  /** The whole event log, sent when a branch discarded the events after it. */
  onEventsReset(cb: (events: SimEvent[]) => void): () => void;
  onError(cb: (message: string) => void): () => void;
  query<K extends QueryKind>(kind: K, id: number): Promise<QueryResults[K]>;
  seek(tick: number): Promise<void>;
```
with:
```ts
  /** Queue an input for the next tick and record it; resolves to that tick. */
  send(input: OperatorInput): Promise<number>;
  onFrame(cb: (frame: import('./frame').Frame) => void): () => void;
  /** The whole event log, sent when a branch at `tick` discarded the events after it. */
  onEventsReset(cb: (events: SimEvent[], tick: number) => void): () => void;
  onError(cb: (message: string) => void): () => void;
  query<K extends QueryKind>(kind: K, id: number): Promise<QueryResults[K]>;
  seek(tick: number): Promise<void>;
```

In `web/src/transport/workerTransport.ts`, replace:
```ts
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private frameListeners = new Set<(frame: Frame) => void>();
  private resetListeners = new Set<(events: SimEvent[]) => void>();
  private errorListeners = new Set<(message: string) => void>();
  private seekInFlight: Promise<void> | null = null;
  private queuedSeek: { tick: number; waiters: Array<() => void> } | null = null;
```
with:
```ts
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private frameListeners = new Set<(frame: Frame) => void>();
  private resetListeners = new Set<(events: SimEvent[], tick: number) => void>();
  private errorListeners = new Set<(message: string) => void>();
  private seekInFlight: Promise<void> | null = null;
  private queuedSeek: { tick: number; waiters: Array<() => void> } | null = null;
```

In `web/src/transport/workerTransport.ts`, replace:
```ts
        this.settle(msg.requestId, msg.tick);
        break;
      case 'eventsReset':
        for (const cb of this.resetListeners) cb(msg.events);
        break;
      case 'queryResult':
        this.settle(msg.requestId, msg.result);
```
with:
```ts
        this.settle(msg.requestId, msg.tick);
        break;
      case 'eventsReset':
        for (const cb of this.resetListeners) cb(msg.events, msg.tick);
        break;
      case 'queryResult':
        this.settle(msg.requestId, msg.result);
```

In `web/src/transport/workerTransport.ts`, replace:
```ts
    };
  }

  onEventsReset(cb: (events: SimEvent[]) => void): () => void {
    this.resetListeners.add(cb);
    return () => {
      this.resetListeners.delete(cb);
```
with:
```ts
    };
  }

  onEventsReset(cb: (events: SimEvent[], tick: number) => void): () => void {
    this.resetListeners.add(cb);
    return () => {
      this.resetListeners.delete(cb);
```

Create `web/src/ui/EventStrip.tsx`:
```tsx
import { type MouseEvent, useEffect, useRef, useState } from 'react';
import { COLORS } from '../scene/palette';
import { useStore } from '../state/store';
import type { SimEvent } from '../transport/types';
import { formatClock } from './format';
import { type Mark, describe, markOf } from './timelineMath';

const HEIGHT_PX = 12;
const MARK_W = 1.5;
const MARK_H = 8;

const INK: Record<Mark, string> = {
  detection: COLORS.trackFresh,
  handoff: COLORS.friendly,
  drop: COLORS.alert,
  input: COLORS.selection,
};

/**
 * The timeline's event ticks (spec §7.5): one mark per detection, handoff, drop and operator
 * input, over the scrubber. Only the simulated horizon is known, so the strip ends at a faint
 * mark there: the future is not yet simulated. Hovering names an event; a click seeks to it.
 */
export function EventStrip() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const events = useStore((s) => s.events);
  const horizon = useStore((s) => s.horizon);
  const duration = useStore((s) => s.session?.durationTicks ?? 1);
  const tickHz = useStore((s) => s.session?.tickHz ?? 10);
  const [tip, setTip] = useState<{ x: number; text: string; tick: number } | null>(null);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    c.width = Math.round(w * dpr);
    c.height = Math.round(HEIGHT_PX * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, HEIGHT_PX);
    ctx.fillStyle = COLORS.edge;
    ctx.fillRect(Math.min(w - MARK_W, (horizon / duration) * w), 0, MARK_W, HEIGHT_PX);
    for (const e of events) {
      const mark = markOf(e);
      if (!mark) continue;
      ctx.fillStyle = INK[mark];
      ctx.fillRect((e.tick / duration) * w - MARK_W / 2, (HEIGHT_PX - MARK_H) / 2, MARK_W, MARK_H);
    }
  }, [events, horizon, duration]);

  const nearest = (e: MouseEvent<HTMLCanvasElement>): SimEvent | null => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    let best: SimEvent | null = null;
    let bestD = 4;
    for (const ev of events) {
      if (!markOf(ev)) continue;
      const d = Math.abs((ev.tick / duration) * r.width - x);
      if (d <= bestD) {
        best = ev;
        bestD = d;
      }
    }
    return best;
  };

  return (
    <div className="event-strip">
      <canvas
        ref={canvas}
        data-testid="event-strip"
        onMouseMove={(e) => {
          const ev = nearest(e);
          const r = e.currentTarget.getBoundingClientRect();
          setTip(ev ? { x: e.clientX - r.left, text: `${formatClock(ev.tick, tickHz)} ${describe(ev)}`, tick: ev.tick } : null);
        }}
        onMouseLeave={() => setTip(null)}
        onClick={(e) => {
          const ev = nearest(e);
          if (ev) void useStore.getState().seek(ev.tick);
        }}
      />
      {tip && (
        <span className="strip-tip" style={{ left: tip.x }}>
          {tip.text}
        </span>
      )}
    </div>
  );
}
```

Replace the contents of `web/src/ui/Hud.tsx` with:
```tsx
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { formatClock } from './format';
import { type FleetCounts, type MessageSample, evaluatorHeld, fleetCounts, heldTracks, messageRate, unheldTracks } from './hudMath';
import { shallowEqual, useSampled } from './useSampled';

/** HUD figures update four times a second (spec §9 rule 7). */
const HUD_HZ = 4;
/** The fleet bar's width, px. */
const BAR_PX = 120;

interface HudFigures {
  tick: number;
  held: number;
  truthHeld: number;
  messages: number;
  unheld: number;
}

function FleetBar({ counts, total }: { counts: FleetCounts; total: number }) {
  const w = (n: number) => `${(BAR_PX * n) / Math.max(1, total)}px`;
  return (
    <span className="fleet" title={`${counts.custody} custody · ${counts.handover} handing over · ${counts.search} searching · ${counts.idle} idle`}>
      <span className="fleet-bar">
        <span className="custody" style={{ width: w(counts.custody) }} />
        <span className="handover" style={{ width: w(counts.handover) }} />
        <span className="search" style={{ width: w(counts.search) }} />
        <span className="idle" style={{ width: w(counts.idle) }} />
      </span>
      <span data-testid="fleet">
        {counts.custody + counts.handover} custody · {counts.search} search
      </span>
    </span>
  );
}

/**
 * The HUD (spec §7.6): mission clock, playback rate, the custody summary, the fleet by activity
 * and the message rate. The custody figure is the largest number on screen and turns amber when
 * short; in the Truth lens it becomes the evaluator's count and says so. A click on a short figure
 * selects the next unheld track.
 */
export function Hud() {
  const session = useStore((s) => s.session);
  const lens = useStore((s) => s.lens);
  const playing = useStore((s) => s.playing);
  const rate = useStore((s) => s.rate);
  const f = useSampled(
    (): HudFigures => {
      const c = useStore.getState().curr;
      if (!c) return { tick: 0, held: 0, truthHeld: 0, messages: 0, unheld: 0 };
      return {
        tick: c.tick,
        held: heldTracks(c.tracks, c.links),
        truthHeld: evaluatorHeld(c.vehicles),
        messages: c.stats.droneMessages,
        unheld: unheldTracks(c.tracks, c.links).length,
      };
    },
    HUD_HZ,
    shallowEqual,
  );
  const counts = useSampled(() => fleetCounts(useStore.getState().curr?.drones ?? new Float32Array(0)), HUD_HZ, shallowEqual);
  const history = useRef<MessageSample[]>([]);
  const cycle = useRef(0);
  const [perDrone, setPerDrone] = useState<number | null>(null);
  const truth = lens === 'truth';
  const n = truth ? f.truthHeld : f.held;
  const previous = useRef(n);
  const [fell, setFell] = useState(false);

  // The message-rate window follows the displayed tick; a seek backward starts it afresh.
  useEffect(() => {
    if (!session) return;
    const h = history.current;
    if (h.length > 0 && f.tick < h[h.length - 1].tick) h.length = 0;
    if (h.length === 0 || f.tick > h[h.length - 1].tick) h.push({ tick: f.tick, messages: f.messages });
    if (h.length > 200) h.splice(0, h.length - 200);
    setPerDrone(messageRate(h, session.drones, session.tickHz));
  }, [f.tick, f.messages, session]);

  // A falling custody figure flashes once, 600 ms (spec §9 rule 8: a pulse on a state change).
  useEffect(() => {
    const dropped = n < previous.current;
    previous.current = n;
    if (!dropped) return;
    setFell(true);
    const id = setTimeout(() => setFell(false), 600);
    return () => clearTimeout(id);
  }, [n]);

  if (!session) return null;
  const vehicles = session.vehicles;
  const short = n < vehicles;
  const selectUnheld = () => {
    const s = useStore.getState();
    const c = s.curr;
    if (!c || truth) return;
    const list = unheldTracks(c.tracks, c.links);
    if (list.length === 0) return;
    const t = list[cycle.current++ % list.length];
    s.select({ kind: 'track', origin: t.origin, seq: t.seq });
  };
  return (
    <header className="hud">
      <strong className="brand">SKEIN</strong>
      <span className="muted">{session.scenario.name}</span>
      <span className="clock" data-testid="clock">
        {formatClock(f.tick, session.tickHz)}
      </span>
      <span className="rate-chip">
        {rate / session.tickHz}× {playing ? '▶' : '❚❚'}
      </span>
      <span className="spacer" />
      <button
        type="button"
        className={`custody-figure${short ? ' short' : ''}${fell ? ' fell' : ''}`}
        data-testid="custody"
        title={
          truth
            ? `Vehicles the evaluator counts as held (custody rule: a contributing measurement at most 5 s old) out of ${vehicles}`
            : `Operator tracks held by a custody link: ${f.held}; vehicles declared by the scenario: ${vehicles}; ${f.unheld} tracks unheld`
        }
        onClick={selectUnheld}
      >
        <span className="dot">●</span> {n}/{vehicles}
        {truth ? ' in custody · evaluator' : n > vehicles ? ' · duplicates' : ' held'}
      </button>
      <FleetBar counts={counts} total={session.drones} />
      <span data-testid="message-rate" title="Messages sent per drone per second, over the last 10 simulated seconds">
        {perDrone === null ? '— msg/s·drone' : `${perDrone.toFixed(1)} msg/s·drone`}
      </span>
    </header>
  );
}
```

Create `web/src/ui/Overlays.tsx`:
```tsx
import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { shortcuts } from './keys';

/** How long a notice stays, ms. */
const TOAST_MS = 4000;

/** A one-line notice over the stage: the timeline branched, an input was refused. */
export function Toast() {
  const toast = useStore((s) => s.toast);
  const clear = useStore((s) => s.showToast);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => clear(null), TOAST_MS);
    return () => clearTimeout(id);
  }, [toast, clear]);
  return toast ? (
    <div className="toast" role="status" data-testid="toast">
      {toast}
    </div>
  ) : null;
}

/** Every keyboard shortcut, toggled by `?`. */
export function KeysOverlay() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '?') setOpen((o) => !o);
      else if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!open) return null;
  const keyName = (k: string) => (k === ' ' ? 'Space' : k === 'escape' ? 'Esc' : k.toUpperCase());
  return (
    <div className="keys-overlay" role="dialog" aria-label="Keyboard shortcuts" data-testid="keys">
      <h2>Keys</h2>
      <dl>
        {shortcuts().map((s) => (
          <div key={s.key}>
            <dt>{keyName(s.key)}</dt>
            <dd>{s.label}</dd>
          </div>
        ))}
        <div>
          <dt>?</dt>
          <dd>This list</dd>
        </div>
      </dl>
    </div>
  );
}

/** The first thing a visitor sees while the terrain and scenario load. */
export function Loading() {
  return (
    <div className="loading-screen" role="status">
      <strong className="brand">SKEIN</strong>
      <span>Loading the terrain, roads and scenario…</span>
      <span className="progress" />
    </div>
  );
}
```

Replace the contents of `web/src/ui/Timeline.tsx` with:
```tsx
import { RATES, useStore } from '../state/store';
import { EventStrip } from './EventStrip';
import { formatClock } from './format';
import { nextEvent, prevEvent } from './timelineMath';
import { useSampled } from './useSampled';

/** Jump to the next (`+1`) or previous (`−1`) event on the timeline, if any. */
export function stepEvent(direction: 1 | -1): void {
  const s = useStore.getState();
  const tick = s.curr?.tick ?? 0;
  const hz = s.session?.tickHz ?? 10;
  const to = direction > 0 ? nextEvent(s.events, tick) : prevEvent(s.events, tick, hz);
  if (to !== null) void s.seek(to);
}

/** Change the playback rate one step up or down. */
export function stepRate(direction: 1 | -1): void {
  const s = useStore.getState();
  const i = RATES.indexOf(s.rate as (typeof RATES)[number]);
  s.setRate(RATES[Math.min(RATES.length - 1, Math.max(0, i + direction))]);
}

/**
 * The timeline (spec §7.5): play and pause, previous and next event, the event strip over the
 * scrubber (seek), the clock and the playback rate from 1× to 16×.
 */
export function Timeline() {
  const session = useStore((s) => s.session);
  const tick = useSampled(() => useStore.getState().curr?.tick ?? 0, 4);
  const playing = useStore((s) => s.playing);
  const rate = useStore((s) => s.rate);
  const hasNext = useStore((s) => nextEvent(s.events, s.curr?.tick ?? 0) !== null);
  if (!session) return null;
  const { play, pause, setRate, seek } = useStore.getState();
  return (
    <footer className="timeline">
      <button type="button" className="square" onClick={() => (playing ? pause() : play())} aria-label={playing ? 'Pause' : 'Play'} title="Play or pause (Space)">
        {playing ? '❚❚' : '▶'}
      </button>
      <button type="button" onClick={() => stepEvent(-1)} aria-label="Previous event" title="Previous event ([)">
        ⏮
      </button>
      <button type="button" onClick={() => stepEvent(1)} disabled={!hasNext} aria-label="Next event" title={hasNext ? 'Next event (])' : 'No event simulated yet'}>
        ⏭
      </button>
      <div className="scrub">
        <EventStrip />
        <input
          type="range"
          min={0}
          max={session.durationTicks}
          value={tick}
          aria-label="Simulation time"
          onChange={(e) => void seek(Number(e.target.value))}
        />
      </div>
      <span className="clock">
        {formatClock(tick, session.tickHz)} / {formatClock(session.durationTicks, session.tickHz)}
      </span>
      <div className="segmented" role="group" aria-label="Playback speed">
        {RATES.map((r) => (
          <button key={r} type="button" aria-pressed={rate === r} onClick={() => setRate(r)} title="Slower (,) · faster (.)">
            {r / session.tickHz}×
          </button>
        ))}
      </div>
    </footer>
  );
}
```

In `web/src/ui/app.css`, replace:
```css
html, body, #root { height: 100%; margin: 0; background: var(--bg); color: var(--text); }
button, input, select { font: inherit; color: inherit; }
.app { display: grid; grid-template-rows: 44px minmax(0, 1fr) 56px; height: 100%; }
.hud { display: flex; gap: 24px; align-items: center; padding: 0 16px; background: var(--panel); border-bottom: 1px solid var(--line); }
.hud .brand { letter-spacing: 0.18em; font-weight: 600; }
.hud .clock { font-size: 15px; }
.body { display: grid; grid-template-columns: minmax(0, 1fr) 320px; min-height: 0; }
.stage { position: relative; min-height: 0; overflow: hidden; background: linear-gradient(var(--bg), var(--stage-bottom)); }
.panel { overflow-y: auto; padding: 16px; background: var(--panel); border-left: 1px solid var(--line); }
```
with:
```css
html, body, #root { height: 100%; margin: 0; background: var(--bg); color: var(--text); }
button, input, select { font: inherit; color: inherit; }
.app { display: grid; grid-template-rows: 44px minmax(0, 1fr) 56px; height: 100%; }
.hud { display: flex; gap: 24px; align-items: center; padding: 0 16px; background: var(--panel); border-bottom: 1px solid var(--line); white-space: nowrap; }
.brand { letter-spacing: 0.18em; font-weight: 600; }
.hud .clock { font-size: 15px; }
.hud .spacer { flex: 1; }
.custody-figure { border: none; background: none; padding: 0; font-size: 20px; font-weight: 600; cursor: pointer; }
.custody-figure .dot { color: var(--friendly); }
.custody-figure.short { color: var(--attention); }
.custody-figure.short .dot { color: var(--attention); }
.custody-figure.fell { color: var(--alert); }
.fleet { display: inline-flex; gap: 8px; align-items: center; }
.fleet-bar { display: inline-flex; width: 120px; height: 6px; background: var(--line); }
.fleet-bar .custody { background: var(--friendly); }
.fleet-bar .handover { background: repeating-linear-gradient(135deg, var(--friendly) 0 2px, transparent 2px 4px); }
.fleet-bar .search { background: var(--friendly); opacity: 0.4; }
.fleet-bar .idle { background: var(--muted); }
.body { display: grid; grid-template-columns: minmax(0, 1fr) 320px; min-height: 0; }
.stage { position: relative; min-height: 0; overflow: hidden; background: linear-gradient(var(--bg), var(--stage-bottom)); }
.panel { overflow-y: auto; padding: 16px; background: var(--panel); border-left: 1px solid var(--line); }
```

In `web/src/ui/app.css`, replace:
```css
.label .l2 { display: block; }
.label .l2.attention { color: var(--attention); }
.timeline { display: flex; gap: 16px; align-items: center; padding: 0 16px; background: var(--panel); border-top: 1px solid var(--line); }
.timeline input[type='range'] { flex: 1; }
.timeline button, .timeline select { background: var(--bg); border: 1px solid var(--line); border-radius: 4px; padding: 4px 8px; }
.loading, .error { display: grid; place-items: center; height: 100%; padding: 24px; color: var(--muted); }
.error { color: var(--attention); }
```
with:
```css
.label .l2 { display: block; }
.label .l2.attention { color: var(--attention); }
.timeline { display: flex; gap: 16px; align-items: center; padding: 0 16px; background: var(--panel); border-top: 1px solid var(--line); }
.timeline > button { min-width: 32px; height: 32px; background: var(--bg); border: 1px solid var(--line); border-radius: 4px; cursor: pointer; }
.timeline > button:disabled { opacity: 0.4; cursor: default; }
.scrub { position: relative; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.scrub input[type='range'] { width: 100%; margin: 0; accent-color: var(--friendly); }
.event-strip { position: relative; height: 12px; }
.event-strip canvas { width: 100%; height: 12px; display: block; cursor: pointer; }
.strip-tip { position: absolute; bottom: 16px; transform: translateX(-50%); padding: 1px 4px; border-radius: 2px; background: var(--pill); font-size: 12px; white-space: nowrap; pointer-events: none; }
.toast { position: fixed; top: 60px; left: 50%; transform: translateX(-50%); padding: 8px 16px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); }
.keys-overlay { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); min-width: 320px; padding: 16px 24px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); }
.keys-overlay h2 { margin: 0 0 16px; font-size: 15px; }
.keys-overlay dl { margin: 0; display: grid; gap: 8px; }
.keys-overlay dl div { display: grid; grid-template-columns: 64px 1fr; }
.keys-overlay dt { color: var(--muted); }
.keys-overlay dd { margin: 0; }
.loading-screen { display: grid; place-content: center; justify-items: center; gap: 16px; height: 100%; color: var(--muted); }
.loading-screen .brand { font-size: 20px; color: var(--text); }
.loading-screen .progress { width: 160px; height: 2px; background: linear-gradient(90deg, transparent, var(--friendly), transparent); background-size: 50% 100%; background-repeat: no-repeat; animation: sweep 1.2s linear infinite; }
@keyframes sweep { from { background-position: -80px 0; } to { background-position: 160px 0; } }
@media (prefers-reduced-motion: reduce) { .loading-screen .progress { animation: none; background-position: 40px 0; } }
.error { display: grid; place-items: center; height: 100%; padding: 24px; color: var(--attention); }
```

Create `web/src/ui/hudMath.ts`:
```ts
import { findTrack } from '../scene/linkSegments';
import { DRONE, DRONE_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
import type { TrackId } from '../transport/types';

/*
 * The HUD's figures (spec §7.6), computed from one engine frame. Pure, so each definition is
 * unit-tested rather than recomputed by the test.
 */

/**
 * The operator picture's custody figure: how many distinct operator tracks a custody link reaches
 * (custody or handover). More than the vehicles declared means duplicate tracks, never clamped.
 */
export function heldTracks(tracks: Float32Array, links: Float32Array): number {
  const count = Math.floor(tracks.length / TRACK_STRIDE);
  const seen = new Set<number>();
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    const t = findTrack(tracks, count, links[i + LINK.origin], links[i + LINK.seq]);
    if (t >= 0) seen.add(t);
  }
  return seen.size;
}

/** The operator tracks no custody link reaches, in identity order. */
export function unheldTracks(tracks: Float32Array, links: Float32Array): TrackId[] {
  const out: TrackId[] = [];
  for (let o = 0; o + TRACK_STRIDE <= tracks.length; o += TRACK_STRIDE) {
    const origin = tracks[o + TRACK.origin];
    const seq = tracks[o + TRACK.seq];
    let held = false;
    for (let i = 0; i + LINK_STRIDE <= links.length && !held; i += LINK_STRIDE) {
      held = links[i + LINK.origin] === origin && links[i + LINK.seq] === seq;
    }
    if (!held) out.push({ origin, seq });
  }
  return out;
}

/** The evaluator's figure (Truth lens): vehicles an operator track holds under the custody rule. */
export function evaluatorHeld(vehicles: Float32Array): number {
  let n = 0;
  for (let o = 0; o + VEHICLE_STRIDE <= vehicles.length; o += VEHICLE_STRIDE) if (vehicles[o + VEHICLE.holderOrigin] >= 0) n++;
  return n;
}

export interface FleetCounts {
  custody: number;
  handover: number;
  search: number;
  idle: number;
}

/** The fleet by activity (spec §7.6): custody, handing over, searching, and the rest. */
export function fleetCounts(drones: Float32Array): FleetCounts {
  const c: FleetCounts = { custody: 0, handover: 0, search: 0, idle: 0 };
  for (let o = 0; o + DRONE_STRIDE <= drones.length; o += DRONE_STRIDE) {
    const a = drones[o + DRONE.activity];
    if (a === 3) c.custody++;
    else if (a === 4) c.handover++;
    else if (a === 2) c.search++;
    else c.idle++;
  }
  return c;
}

/** Message rate per drone-second over this window of simulated time, s. */
export const RATE_WINDOW_S = 10;

/** One sample of the drones' cumulative message count. */
export interface MessageSample {
  tick: number;
  messages: number;
}

/**
 * Messages per drone per second (spec §7.6) over the last `RATE_WINDOW_S` of `history` (samples
 * in tick order), or `null` before two samples a second apart exist.
 */
export function messageRate(history: MessageSample[], drones: number, tickHz: number): number | null {
  if (history.length < 2 || drones === 0) return null;
  const last = history[history.length - 1];
  let first = history[0];
  for (const s of history) {
    if (last.tick - s.tick <= RATE_WINDOW_S * tickHz) {
      first = s;
      break;
    }
  }
  const seconds = (last.tick - first.tick) / tickHz;
  if (seconds < 1) return null;
  return (last.messages - first.messages) / seconds / drones;
}
```

In `web/src/ui/keys.ts`, after:
```ts
import { useEffect } from 'react';
import { useStore } from '../state/store';
```
insert:
```ts
import { stepEvent, stepRate } from './Timeline';
```

In `web/src/ui/keys.ts`, after:
```ts
    { key: '1', label: 'Operator picture', run: () => s.setLens('picture') },
    { key: '2', label: 'Truth', run: () => s.setLens('truth') },
    { key: '3', label: 'View as the selected drone', run: () => s.setLens('view') },
```
insert:
```ts
    { key: ' ', label: 'Play or pause', run: () => (s.playing ? s.pause() : s.play()) },
    { key: '[', label: 'Previous event', run: () => stepEvent(-1) },
    { key: ']', label: 'Next event', run: () => stepEvent(1) },
    { key: ',', label: 'Slower', run: () => stepRate(-1) },
    { key: '.', label: 'Faster', run: () => stepRate(1) },
```

Create `web/src/ui/timelineMath.ts`:
```ts
import type { SimEvent } from '../transport/types';

/*
 * The timeline's events (spec §7.5): which events get a tick on the strip, their colour, and the
 * next and previous event from a tick. Pure.
 */

/** What an event is on the strip: a detection, a handoff, a drop or an operator input. */
export type Mark = 'detection' | 'handoff' | 'drop' | 'input';

/** The strip's mark for an event, or `null` for events the strip leaves out. */
export function markOf(e: SimEvent): Mark | null {
  const k = e.kind;
  if ('TrackConfirmed' in k) return 'detection';
  if ('TrackDropped' in k) return 'drop';
  if ('OperatorInput' in k) return 'input';
  if ('Custody' in k && k.Custody.from !== null) return 'handoff';
  return null;
}

/** The first marked event after `tick`, or `null` when none has been simulated yet. */
export function nextEvent(events: SimEvent[], tick: number): number | null {
  for (const e of events) if (e.tick > tick && markOf(e)) return e.tick;
  return null;
}

/** The last marked event more than a second before `tick`, so pressing again keeps going back. */
export function prevEvent(events: SimEvent[], tick: number, tickHz: number): number | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.tick < tick - tickHz && markOf(e)) return e.tick;
  }
  return null;
}

/** One line describing an event for the strip's tooltip. */
export function describe(e: SimEvent): string {
  const k = e.kind;
  const t = (id: { origin: number; seq: number }) => `T${id.origin}.${id.seq}`;
  if ('TrackConfirmed' in k) return `${t(k.TrackConfirmed.track)} confirmed`;
  if ('TrackDropped' in k) return `${t(k.TrackDropped.track)} dropped`;
  if ('Custody' in k) return `D${k.Custody.from} → D${k.Custody.drone} · ${t(k.Custody.track)}`;
  if ('OperatorInput' in k) {
    const i = k.OperatorInput;
    if ('AddWatchArea' in i) return `Watch area: ${i.AddWatchArea.name}`;
    if ('SetTrackPriority' in i) return `${t(i.SetTrackPriority.track)} ${i.SetTrackPriority.high ? 'set to' : 'cleared from'} high priority`;
    return 'Patrol area';
  }
  return '';
}
```

In `web/src/worker/protocol.ts`, replace:
```ts
  | { type: 'frame'; frame: Frame }
  | { type: 'seeked'; requestId: number }
  | { type: 'inputScheduled'; requestId: number; tick: number }
  | { type: 'eventsReset'; events: SimEvent[] }
  | { type: 'queryResult'; requestId: number; result: unknown }
  | { type: 'error'; requestId?: number; message: string };
```
with:
```ts
  | { type: 'frame'; frame: Frame }
  | { type: 'seeked'; requestId: number }
  | { type: 'inputScheduled'; requestId: number; tick: number }
  | { type: 'eventsReset'; events: SimEvent[]; tick: number }
  | { type: 'queryResult'; requestId: number; result: unknown }
  | { type: 'error'; requestId?: number; message: string };
```

In `web/src/worker/sim.worker.ts`, replace:
```ts
    if (log.beginLiveInput(current)) {
      s.clearPendingInputs();
      for (const t of [...snapshots.keys()]) if (t > current) snapshots.delete(t);
      post({ type: 'eventsReset', events: events.branch(current) });
    }
    const tick = Number(s.applyInput(json));
    log.push({ tick, input: msg.input });
```
with:
```ts
    if (log.beginLiveInput(current)) {
      s.clearPendingInputs();
      for (const t of [...snapshots.keys()]) if (t > current) snapshots.delete(t);
      post({ type: 'eventsReset', events: events.branch(current), tick: current });
    }
    const tick = Number(s.applyInput(json));
    log.push({ tick, input: msg.input });
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd web && npx vitest run && cd ..`
Expected: PASS, including:
- `the custody figure`: `counts distinct operator tracks a custody or handover link reaches`, `the evaluator counts vehicles its custody rule pairs with a track`;
- `the fleet bar`: `counts drones by activity`;
- `the message rate`: `is messages per drone-second over the last ten simulated seconds`;
- `marks detections, handoffs, drops and operator inputs, and nothing else`, `steps to the next and previous marked event`, `describes an event in a line`.

- [ ] **Step 5: Run the web checks and capture the screenshots**

```bash
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
CAPTURE=1 npx playwright test --grep @capture && ls captures/m1c && cd ..
```

Expected: all pass, including the smoke test `the HUD sums up custody and the timeline marks and steps through events`:
- the custody figure reads `● N/12 held`, and in Truth `● N/12 in custody · evaluator`;
- the fleet bar and the message rate show;
- `]` from 3 s before a detection lands no later than it, and `[` goes back more than a second;
- `?` lists `Next event`.

The first smoke test now looks for the stage's canvas (`.scene canvas`): the event strip is a second canvas. `captures/m1c` adds `valley-watch-3100-hud.png` and `valley-watch-3100-timeline.png`, crops of the HUD and of the timeline with its event marks. Attach the paths to the task report.

- [ ] **Step 6: Commit**

```bash
git add web/src/App.tsx web/src/state/store.ts web/src/transport/types.ts \
  web/src/transport/workerTransport.ts web/src/ui/EventStrip.tsx web/src/ui/Hud.tsx \
  web/src/ui/Overlays.tsx web/src/ui/Timeline.tsx web/src/ui/app.css web/src/ui/hudMath.ts \
  web/src/ui/keys.ts web/src/ui/timelineMath.ts web/src/worker/protocol.ts \
  web/src/worker/sim.worker.ts web/e2e/capture.spec.ts web/e2e/smoke.spec.ts \
  web/src/ui/hudMath.test.ts web/src/ui/timelineMath.test.ts
git commit -m "feat(web): HUD custody summary, event timeline, keys overlay and loading screen"
```

---


### Task 15: Operator inputs in the view: draw a watch area, set high priority, pending until applied

**Files:**
- Modify: `web/src/scene/Areas.tsx`
- Modify: `web/src/scene/Scene.tsx`
- Modify: `web/src/scene/wideLines.ts`
- Modify: `web/src/state/store.ts`
- Create: `web/src/ui/DrawTool.tsx`
- Modify: `web/src/ui/LabelLayer.tsx`
- Modify: `web/src/ui/StageChrome.tsx`
- Modify: `web/src/ui/TrackPanel.tsx`
- Modify: `web/src/ui/app.css`
- Create: `web/src/ui/intent.ts`
- Modify: `web/src/ui/keys.ts`
- Modify: `web/e2e/capture.spec.ts`
- Modify: `web/e2e/smoke.spec.ts`
- Create: `web/src/ui/intent.test.ts`

**Interfaces:**
- Consumes: Task 4's inputs and their validation; Task 7's `send(input): Promise<number>`, event log and `view` query (`intent_version`); Task 6's `high` column; Task 12's track panel; Task 11's labels; Task 9's `view` camera state and keys; Task 14's toast; Task 8's `drapedLoop`, `centroid` and `wideLines` (now with dashes).
- Produces:
  - `web/src/ui/intent.ts` (pure):
    - `Pending { tick, input }` and `stillPending(pending, events)`: an input stops pending once the event log shows that same input applied at or after its scheduled tick;
    - `AreaState`, `ShownArea` and `shownAreas(scenario, events, tick, pending)`: the scenario's areas, the operator's areas applied by `tick` on this timeline, and the pending ones;
    - `placeable(polygon)`: at least three distinct vertices.
  - `web/src/ui/DrawTool.tsx`: `W` (or the stage's `Watch area` button) switches to the map and draws. Each click adds a vertex on the ground under the pointer; Enter, or a click on the first vertex, closes the outline; a popover takes the priority (1 or 2) and a name and places it; Esc cancels.
  - `web/src/scene/Areas.tsx`: areas from `shownAreas`, dashed while pending and solid once applied, with their labels (`Junction west · pending`, `North arm · P2`) published as `areaLabels` for the label layer.
  - `toggleHighPriority()` in `TrackPanel.tsx`, and `H`. The panel shows `HIGH PRIORITY · 2 slots` and the button `Set high priority` → `Pending…` → `Clear high priority`.
  - `useStore`: `pending`, `addPending`, `drawing`, `setDrawing`.
  - `wideLines` gains the `dashed` style.

Spec §7.5's two inputs, made from the view. Both go through the transport to the worker, which checks them with the engine (Task 7). The engine schedules them for the next tick and the ground station applies them (Task 4). They are **pending** until the event log shows the station applied them:
- That is the tick the engine scheduled it for, one tick of playback; while paused, an input stays pending.
- The channel does not delay it: the station applies inputs directly. What M2's partitions delay is a later state, "applied at the station, not yet acknowledged by the drones" (each drone's `intent_version`), which M2 will show.
- A refused input shows a toast with the engine's message.

**Watch areas.** A pending area is dashed and labelled `· pending`; an applied one is solid with its priority. After a seek back before it was applied, the area is not drawn, because on that timeline it has not happened yet. The drones re-routing to it is the payoff; nothing else animates.

**High priority.** A high-priority track gets the double frame and the `HIGH` label from the frame's `high` column, and a second custodian once one wins its second slot (Task 4).

The drawing overlay re-projects its outline every display frame while drawing. It allocates while it does so: a modal tool, outside the per-frame budget of the Global Constraints.

- [ ] **Step 1: Write the failing tests**

In `web/e2e/capture.spec.ts`, after:
```ts
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-hud.png`, clip: { x: 0, y: 0, width: 1600, height: 44 } });
  await page.screenshot({ path: `${OUT}/valley-watch-3100-timeline.png`, clip: { x: 0, y: 844, width: 1600, height: 56 } });
```
insert:
```ts
  // Drawing a watch area: three vertices, then the priority and name popover.
  await page.keyboard.press('w');
  const stage = (await page.getByTestId('stage').boundingBox())!;
  for (const [dx, dy] of [
    [-40, -40],
    [60, -40],
    [60, 50],
  ]) {
    await page.mouse.click(stage.x + stage.width / 2 + dx, stage.y + stage.height / 2 + dy);
  }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-draw.png` });
  await page.getByLabel('Name').fill('Capture watch');
  await page.getByRole('button', { name: 'Place' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/valley-watch-3100-pending.png` });
```

In `web/e2e/smoke.spec.ts`, replace:
```ts
      query(
        kind: 'view',
        id: number,
      ): Promise<{ view: { id: number; tracks: { id: unknown }[] }; coverage: Uint16Array } | null>;
    } | null;
    events: { tick: number; kind: Record<string, unknown> }[];
    selection: { kind: string; id?: number } | null;
    select(selection: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
    playing: boolean;
    seek(tick: number): Promise<void>;
```
with:
```ts
      query(
        kind: 'view',
        id: number,
      ): Promise<{ view: { id: number; tracks: { id: unknown }[]; intent_version: number }; coverage: Uint16Array } | null>;
    } | null;
    events: { tick: number; kind: Record<string, unknown> }[];
    selection: { kind: string; id?: number } | null;
    pending: { tick: number }[];
    select(selection: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
    playing: boolean;
    seek(tick: number): Promise<void>;
```

In `web/e2e/smoke.spec.ts`, after:
```ts
  await expect.poll(async () => (await kinds()).drones).toBe(50);
});

```
insert:
```ts
test('an operator draws a watch area and sets a track to high priority, each pending until applied', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  await page.keyboard.press('w');
  await expect(page.getByTestId('draw-tool')).toBeVisible();
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const [cx, cy] = [stage.x + stage.width / 2, stage.y + stage.height / 2];
  for (const [dx, dy] of [
    [0, 0],
    [80, 0],
    [80, 60],
  ]) {
    await page.mouse.click(cx + dx, cy + dy);
  }
  await page.keyboard.press('Enter');
  await page.getByLabel('Name').fill('Smoke watch');
  await page.getByRole('button', { name: 'Place' }).click();
  await expect(page.getByTestId('draw-tool')).toHaveCount(0);
  // Paused, the input waits at the ground station.
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().pending.length)).toBe(1);
  await page.evaluate(() => window.__skeinStore.getState().play());
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().pending.length)).toBe(0);
  // Applied: the ground station relayed it and the drones hold the new intent.
  await expect
    .poll(async () => (await page.evaluate(() => window.__skeinStore.getState().transport!.query('view', 1)))?.view.intent_version)
    .toBeGreaterThanOrEqual(1);

  // High priority on the track the first custodian holds: pending, then applied.
  const track = await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.pause();
    const l = s.curr!.links;
    s.select({ kind: 'track', origin: l[1], seq: l[2] });
    return { origin: l[1], seq: l[2] };
  });
  await expect(page.getByTestId('high-priority')).toHaveText('Set high priority');
  await page.keyboard.press('h');
  await expect(page.getByTestId('high-priority')).toHaveText('Pending…');
  await page.evaluate(() => window.__skeinStore.getState().play());
  await expect(page.getByTestId('high-priority')).toHaveText('Clear high priority');
  await expect(page.getByTestId('panel')).toContainText('HIGH PRIORITY · 2 slots');
  expect(track.origin).toBeGreaterThan(0);
});

```

Create `web/src/ui/intent.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import type { MissionArea, SimEvent } from '../transport/types';
import { placeable, shownAreas, stillPending } from './intent';

const square = (name: string): MissionArea => ({
  name,
  priority: 2,
  polygon: [
    { e: 0, n: 0 },
    { e: 100, n: 0 },
    { e: 100, n: 100 },
  ],
});

const added = (tick: number, name: string): SimEvent => ({ tick, kind: { OperatorInput: { AddWatchArea: square(name) } } });

describe('operator intent in the view (spec §7.5)', () => {
  test('areas are the scenario\'s, those applied by the tick shown, and those pending', () => {
    const events = [added(500, 'west'), added(900, 'east')];
    const pending = [{ tick: 1200, input: { AddWatchArea: square('north') } }];
    const at = (tick: number) => shownAreas([square('scenario')], events, tick, pending).map((a) => `${a.area.name}:${a.state}`);
    expect(at(1000)).toEqual(['scenario:scenario', 'west:applied', 'east:applied', 'north:pending']);
    // After a seek back to 600 the later area is not drawn.
    expect(at(600)).toEqual(['scenario:scenario', 'west:applied', 'north:pending']);
  });

  test('an input stops pending once the event log shows the ground station applied it', () => {
    const pending = [
      { tick: 501, input: { AddWatchArea: square('a') } },
      { tick: 800, input: { SetTrackPriority: { track: { origin: 1, seq: 2 }, high: true } } },
    ];
    expect(stillPending(pending, [added(501, 'a')])).toEqual([pending[1]]);
    expect(stillPending(pending, [])).toBe(pending);
  });

  test('an outline needs three distinct vertices', () => {
    expect(placeable([{ e: 0, n: 0 }, { e: 1, n: 0 }])).toBe(false);
    expect(placeable([{ e: 0, n: 0 }, { e: 1, n: 0 }, { e: 1, n: 0 }])).toBe(false);
    expect(placeable([{ e: 0, n: 0 }, { e: 1, n: 0 }, { e: 0, n: 1 }])).toBe(true);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd web && npx vitest run src/ui/intent.test.ts && cd ..`
Expected: FAIL: the file cannot load, `Cannot find module './intent'`.

- [ ] **Step 3: Build the draw tool, pending inputs and high priority**

In `web/src/scene/Areas.tsx`, replace:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { MissionArea, SessionInfo } from '../transport/types';
import { drapedLoop } from './areaLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
```
with:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { type ShownArea, shownAreas } from '../ui/intent';
import { useSampled } from '../ui/useSampled';
import { centroid, drapedLoop } from './areaLines';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
```

In `web/src/scene/Areas.tsx`, replace:
```tsx
    : { widthPx: LINE_PX.areaOutline, opacity: 0.35 };
}

function outline(area: MissionArea, session: SessionInfo): WideLines {
  const { header, heights } = session.terrain;
  const segs = drapedLoop(area.polygon, Infinity, LIFT_M, (e, n) => heightAt(header, heights, e, n));
  const style = areaStyle(area.priority);
  const w = wideLines(segs.length / 6, { color: COLORS.intent, renderOrder: 3, depthTest: false, ...style });
  w.positions.set(segs);
  w.geometry.setPositions(w.positions);
  return w;
}

/** The scenario's mission areas (spec §5.5), draped on the terrain in the intent colour. */
export function Areas({ session }: { session: SessionInfo }) {
  const lines = useMemo(() => (session.scenario.areas ?? []).map((a) => outline(a, session)), [session]);
  useEffect(() => () => lines.forEach(disposeWideLines), [lines]);
  useFrame((state) => {
    for (const w of lines) showWideLines(w, w.capacity, state.size.width, state.size.height);
```
with:
```tsx
    : { widthPx: LINE_PX.areaOutline, opacity: 0.35 };
}

/** Each drawn area's label and where it goes, for the label layer (read every frame). */
export const areaLabels: { text: string; e: number; n: number; u: number }[] = [];

function outline(shown: ShownArea, session: SessionInfo): WideLines {
  const { header, heights } = session.terrain;
  const segs = drapedLoop(shown.area.polygon, Infinity, LIFT_M, (e, n) => heightAt(header, heights, e, n));
  const style = areaStyle(shown.area.priority);
  const w = wideLines(segs.length / 6, {
    color: COLORS.intent,
    renderOrder: 3,
    depthTest: false,
    ...style,
    dashed: shown.state === 'pending',
  });
  w.positions.set(segs);
  w.geometry.setPositions(w.positions);
  if (shown.state === 'pending') w.line.computeLineDistances();
  return w;
}

/**
 * Mission areas (spec §5.5, §7.2): the scenario's, and the operator's watch areas (§7.5) —
 * dashed while pending at the ground station, solid once applied — draped in the intent colour.
 */
export function Areas({ session }: { session: SessionInfo }) {
  const events = useStore((s) => s.events);
  const pending = useStore((s) => s.pending);
  const tick = useSampled(() => useStore.getState().curr?.tick ?? 0, 4);
  const list = useMemo(() => shownAreas(session.scenario.areas ?? [], events, tick, pending), [session, events, tick, pending]);
  // Rebuilt only when the set of areas or their states change, not at every sample.
  const signature = list.map((a) => `${a.area.name}|${a.state}|${a.area.polygon.length}`).join(';');
  const lines = useMemo(() => {
    const { header, heights } = session.terrain;
    areaLabels.length = 0;
    for (const a of list) {
      const c = centroid(a.area.polygon);
      const text = a.state === 'pending' ? `${a.area.name} · pending` : `${a.area.name} · P${a.area.priority}`;
      areaLabels.push({ text, e: c.e, n: c.n, u: heightAt(header, heights, c.e, c.n) });
    }
    return list.map((a) => outline(a, session));
  }, [signature, session]);
  useEffect(() => () => lines.forEach(disposeWideLines), [lines]);
  useFrame((state) => {
    for (const w of lines) showWideLines(w, w.capacity, state.size.width, state.size.height);
```

In `web/src/scene/Scene.tsx`, after:
```tsx
import { type PointerEvent, useRef } from 'react';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
```
insert:
```tsx
import { DrawTool } from '../ui/DrawTool';
```

In `web/src/scene/Scene.tsx`, after:
```tsx
      </Canvas>
      <LabelLayer session={session} />
      <StageChrome />
```
insert:
```tsx
      <DrawTool session={session} />
```

In `web/src/scene/wideLines.ts`, after:
```ts
  /** Hidden behind terrain when true (roads, areas); drawn over everything when false. */
  depthTest: boolean;
  vertexColors?: boolean;
```
insert:
```ts
  /** Dashed, for static lines only: the caller runs `line.computeLineDistances()` once filled. */
  dashed?: boolean;
```

In `web/src/scene/wideLines.ts`, after:
```ts
    polygonOffset: style.depthTest,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -16,
```
insert:
```ts
    dashed: style.dashed ?? false,
    dashSize: 60,
    gapSize: 40,
```

In `web/src/state/store.ts`, after:
```ts
import { create } from 'zustand';
import type { Frame } from '../transport/frame';
import type { DroneInfo, DroneViewResult, SessionInfo, SimEvent, SimTransport } from '../transport/types';
```
insert:
```ts
import { type Pending, stillPending } from '../ui/intent';
```

In `web/src/state/store.ts`, after:
```ts
  /** A one-line notice, shown for a few seconds. */
  toast: string | null;
  showToast(message: string | null): void;
```
insert:
```ts
  /** Operator inputs sent but not yet applied by the ground station (spec §2: commands pend). */
  pending: Pending[];
  addPending(p: Pending): void;
  /** Drawing a priority watch area on the map. */
  drawing: boolean;
  setDrawing(on: boolean): void;
```

In `web/src/state/store.ts`, after:
```ts
  horizon: 0,
  toast: null,
  showToast: (toast) => set({ toast }),
```
insert:
```ts
  pending: [],
  addPending: (p) => set({ pending: stillPending([...get().pending, p], get().events) }),
  drawing: false,
  setDrawing: (drawing) => set(drawing ? { drawing, viewMode: 'map' } : { drawing }),
```

In `web/src/state/store.ts`, replace:
```ts
  },
  setViewResult: (viewResult) => set({ viewResult }),
  receiveFrame: (frame, now) => {
    const { curr, currAt, events, horizon } = get();
    // Start and seek frames (no ticks stepped) snap instead of sliding from the old position.
    const snap = !curr || frame.stats.ticksStepped === 0;
    set({
      prev: snap ? frame : curr,
      prevAt: snap ? now : currAt,
      curr: frame,
      currAt: now,
      events: frame.events.length > 0 ? [...events, ...frame.events] : events,
      horizon: Math.max(horizon, frame.tick),
    });
  },
  resetEvents: (events, tick) => set({ events, horizon: tick }),
  setSession: (transport, session) => set({ transport, session, error: null, events: [], horizon: 0 }),
  setError: (message) => set({ error: message }),
  play: () => {
    const { transport, rate } = get();
```
with:
```ts
  },
  setViewResult: (viewResult) => set({ viewResult }),
  receiveFrame: (frame, now) => {
    const { curr, currAt, events, horizon, pending } = get();
    // Start and seek frames (no ticks stepped) snap instead of sliding from the old position.
    const snap = !curr || frame.stats.ticksStepped === 0;
    const all = frame.events.length > 0 ? [...events, ...frame.events] : events;
    set({
      prev: snap ? frame : curr,
      prevAt: snap ? now : currAt,
      curr: frame,
      currAt: now,
      events: all,
      horizon: Math.max(horizon, frame.tick),
      pending: stillPending(pending, all),
    });
  },
  resetEvents: (events, tick) => set({ events, horizon: tick }),
  setSession: (transport, session) => set({ transport, session, error: null, events: [], horizon: 0, pending: [] }),
  setError: (message) => set({ error: message }),
  play: () => {
    const { transport, rate } = get();
```

Create `web/src/ui/DrawTool.tsx`:
```tsx
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { view } from '../scene/CameraRig';
import { heightAt } from '../scene/coords';
import { useStore } from '../state/store';
import type { SessionInfo, Vec2 } from '../transport/types';
import { placeable } from './intent';

/** A click this close to the first vertex closes the outline, px. */
const CLOSE_PX = 10;

/** The ground point under a stage pixel: the camera ray met with the terrain's height there. */
function groundAt(x: number, y: number, session: SessionInfo): Vec2 | null {
  const camera = view.camera;
  if (!camera) return null;
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((x / view.width) * 2 - 1, 1 - (y / view.height) * 2), camera);
  const { header, heights } = session.terrain;
  // Two passes: meet a level plane, then the plane at the terrain height found there.
  let h = heightAt(header, heights, ((header.cols - 1) * header.cell_m) / 2, ((header.rows - 1) * header.cell_m) / 2);
  const hit = new THREE.Vector3();
  for (let pass = 0; pass < 2; pass++) {
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), hit)) return null;
    h = heightAt(header, heights, hit.x, -hit.z);
  }
  return { e: hit.x, n: -hit.z };
}

/** A ground point's position on the stage, px. */
function screenOf(p: Vec2, session: SessionInfo, out: THREE.Vector3): [number, number] {
  const { header, heights } = session.terrain;
  out.set(p.e, heightAt(header, heights, p.e, p.n), -p.n).project(view.camera!);
  return [((out.x + 1) / 2) * view.width, ((1 - out.y) / 2) * view.height];
}

/**
 * Draw a priority watch area (spec §7.5): click to add vertices on the map, Enter (or a click on
 * the first vertex) to close, then choose a priority and a name and place it. The area is sent as
 * an operator input through the ground station and drawn as pending until it is applied.
 */
export function DrawTool({ session }: { session: SessionInfo }) {
  const drawing = useStore((s) => s.drawing);
  const setDrawing = useStore((s) => s.setDrawing);
  const [points, setPoints] = useState<Vec2[]>([]);
  const [closed, setClosed] = useState(false);
  const [priority, setPriority] = useState(2);
  const [name, setName] = useState('');
  const svg = useRef<SVGSVGElement>(null);
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const closedRef = useRef(closed);
  closedRef.current = closed;

  const reset = () => {
    setPoints([]);
    setClosed(false);
    setName('');
    setPriority(2);
  };

  // The outline follows the camera: re-projected every display frame, written to the SVG directly.
  useEffect(() => {
    if (!drawing) return;
    let frame = 0;
    const v = new THREE.Vector3();
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const el = svg.current;
      if (!el || !view.camera) return;
      const pts = pointsRef.current.map((p) => screenOf(p, session, v));
      const outline = closedRef.current && pts.length > 0 ? [...pts, pts[0]] : pts;
      el.querySelector('polyline')?.setAttribute('points', outline.map(([x, y]) => `${x},${y}`).join(' '));
      el.querySelectorAll('rect').forEach((r, i) => {
        const p = pts[i];
        if (!p) return;
        r.setAttribute('x', String(p[0] - 3));
        r.setAttribute('y', String(p[1] - 3));
      });
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [drawing, session]);

  useEffect(() => {
    if (!drawing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') {
        reset();
        setDrawing(false);
      } else if (e.key === 'Enter' && placeable(pointsRef.current)) {
        // Not also a submit of the popover this opens.
        e.preventDefault();
        setClosed(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawing, setDrawing]);

  if (!drawing) return null;

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (closed || e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const first = points[0];
    if (first && points.length >= 3) {
      const [fx, fy] = screenOf(first, session, new THREE.Vector3());
      if (Math.hypot(fx - x, fy - y) <= CLOSE_PX && placeable(points)) {
        setClosed(true);
        return;
      }
    }
    const p = groundAt(x, y, session);
    if (p) setPoints([...points, p]);
  };

  const place = () => {
    const { transport, addPending, showToast } = useStore.getState();
    const area = { name: name.trim() || 'Watch area', priority, polygon: points };
    reset();
    setDrawing(false);
    transport
      ?.send({ AddWatchArea: area })
      .then((tick) => addPending({ tick, input: { AddWatchArea: area } }))
      .catch((err: Error) => showToast(`Watch area refused: ${err.message}`));
  };

  const last = points[points.length - 1];
  const anchor = last ? screenOf(last, session, new THREE.Vector3()) : [0, 0];
  return (
    <div className="draw-tool" data-testid="draw-tool" onPointerDown={(e) => e.stopPropagation()} onPointerUp={onPointerUp}>
      <div className="draw-banner">Drawing watch area · click to add points · Enter to place · Esc to cancel</div>
      <svg ref={svg} className="draw-outline">
        <polyline fill="none" />
        {points.map((_, i) => (
          <rect key={i} width={6} height={6} />
        ))}
      </svg>
      {closed && (
        <form
          className="draw-popover"
          style={{ left: anchor[0] + 12, top: anchor[1] }}
          onPointerUp={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault();
            place();
          }}
        >
          <span className="muted">Priority</span>
          <div className="segmented" role="group" aria-label="Priority">
            {[1, 2].map((p) => (
              <button key={p} type="button" aria-pressed={priority === p} onClick={() => setPriority(p)}>
                {p}
              </button>
            ))}
          </div>
          <input aria-label="Name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <button type="submit">Place</button>
        </form>
      )}
    </div>
  );
}
```

In `web/src/ui/LabelLayer.tsx`, replace:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { centroid } from '../scene/areaLines';
import { view } from '../scene/CameraRig';
import { droneRelated, focus, focusAlpha, trackRelated } from '../scene/focus';
import { heightAt } from '../scene/coords';
import { LINE_PX } from '../scene/lineWidths';
import { MARK, TRACK_HELD, TRACK_HIGH, marks } from '../scene/marks';
import { trackColorInto } from '../scene/palette';
```
with:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { areaLabels } from '../scene/Areas';
import { view } from '../scene/CameraRig';
import { droneRelated, focus, focusAlpha, trackRelated } from '../scene/focus';
import { LINE_PX } from '../scene/lineWidths';
import { MARK, TRACK_HELD, TRACK_HIGH, marks } from '../scene/marks';
import { trackColorInto } from '../scene/palette';
```

In `web/src/ui/LabelLayer.tsx`, replace:
```tsx
  bucketSearch: Uint16Array;
  bucketX: Float32Array;
  bucketY: Float32Array;
  areas: { label: LabelText; x: number; y: number; z: number }[];
  v: THREE.Vector3;
}
```
with:
```tsx
  bucketSearch: Uint16Array;
  bucketX: Float32Array;
  bucketY: Float32Array;
  v: THREE.Vector3;
}
```

In `web/src/ui/LabelLayer.tsx`, replace:
```tsx
      svg.append(line);
      return { el, l1, l2, line, key: -1, line1: '', line2: '', opacity: 1 };
    });
    const { header, heights } = session.terrain;
    const st: LabelState = {
      b: labelBuffers(),
      keys: new Float64Array(MAX_LABELS).fill(-1),
```
with:
```tsx
      svg.append(line);
      return { el, l1, l2, line, key: -1, line1: '', line2: '', opacity: 1 };
    });
    const st: LabelState = {
      b: labelBuffers(),
      keys: new Float64Array(MAX_LABELS).fill(-1),
```

In `web/src/ui/LabelLayer.tsx`, replace:
```tsx
      bucketSearch: new Uint16Array(MAX_BUCKET_SIDE * MAX_BUCKET_SIDE),
      bucketX: new Float32Array(MAX_BUCKET_SIDE * MAX_BUCKET_SIDE),
      bucketY: new Float32Array(MAX_BUCKET_SIDE * MAX_BUCKET_SIDE),
      areas: (session.scenario.areas ?? []).map((a) => {
        const c = centroid(a.polygon);
        const label: LabelText = { line1: `${a.name} · P${a.priority}`, line2: '', tone: 'plain', priority: PRIORITY.area };
        return { label, x: c.e, y: heightAt(header, heights, c.e, c.n), z: -c.n };
      }),
      v: new THREE.Vector3(),
    };
    driver.update = (camera, w, h) => update(st, pool, host, camera, w, h);
```
with:
```tsx
      bucketSearch: new Uint16Array(MAX_BUCKET_SIDE * MAX_BUCKET_SIDE),
      bucketX: new Float32Array(MAX_BUCKET_SIDE * MAX_BUCKET_SIDE),
      bucketY: new Float32Array(MAX_BUCKET_SIDE * MAX_BUCKET_SIDE),
      v: new THREE.Vector3(),
    };
    driver.update = (camera, w, h) => update(st, pool, host, camera, w, h);
```

In `web/src/ui/LabelLayer.tsx`, replace:
```tsx
    }
    add(st, key, text, text.priority, st.bucketX[cell] / n, st.bucketY[cell] / n, 0, -1);
  }
  for (let k = 0; k < st.areas.length; k++) {
    const area = st.areas[k];
    st.v.set(area.x, area.y, area.z).project(camera);
    if (Math.abs(st.v.x) > 1 || Math.abs(st.v.y) > 1) continue;
    add(st, KEY_AREA + k, area.label, area.label.priority, ((st.v.x + 1) / 2) * w, ((1 - st.v.y) / 2) * h, 0, -1);
  }

  solveLabels(b, w, h);
```
with:
```tsx
    }
    add(st, key, text, text.priority, st.bucketX[cell] / n, st.bucketY[cell] / n, 0, -1);
  }
  for (let k = 0; k < areaLabels.length; k++) {
    const area = areaLabels[k];
    st.v.set(area.e, area.u, -area.n).project(camera);
    if (Math.abs(st.v.x) > 1 || Math.abs(st.v.y) > 1) continue;
    const key = KEY_AREA + k;
    let text = st.cache.get(key);
    if (!text || text.line1 !== area.text) {
      text = { line1: area.text, line2: '', tone: 'plain', priority: PRIORITY.area };
      st.cache.set(key, text);
    }
    add(st, key, text, text.priority, ((st.v.x + 1) / 2) * w, ((1 - st.v.y) / 2) * h, 0, -1);
  }

  solveLabels(b, w, h);
```

In `web/src/ui/StageChrome.tsx`, after:
```tsx
        <div ref={bar} className="bar" data-testid="scale-bar" />
        <span ref={barLabel} />
      </div>
```
insert:
```tsx
      <button type="button" className="draw-button" onClick={() => useStore.getState().setDrawing(true)} title="Draw a priority watch area (W)">
        Watch area
      </button>
```

In `web/src/ui/TrackPanel.tsx`, after:
```tsx
import { trackHistory } from './trackHistory';
import { shallowEqual, useSampled } from './useSampled';

```
insert:
```tsx
/** The selected track's high-priority flag in the latest frame, or `null` with no track selected. */
function selectedHigh(): { origin: number; seq: number; high: boolean } | null {
  const { selection, curr } = useStore.getState();
  if (selection?.kind !== 'track' || !curr) return null;
  for (let o = 0; o + TRACK_STRIDE <= curr.tracks.length; o += TRACK_STRIDE) {
    if (curr.tracks[o + TRACK.origin] === selection.origin && curr.tracks[o + TRACK.seq] === selection.seq) {
      return { origin: selection.origin, seq: selection.seq, high: curr.tracks[o + TRACK.high] === 1 };
    }
  }
  return null;
}

/**
 * Set the selected track to high priority, or clear it (spec §7.5: a high-priority track has two
 * custody slots). Sent through the ground station; pending until applied.
 */
export function toggleHighPriority(): void {
  const t = selectedHigh();
  const { transport, addPending, showToast } = useStore.getState();
  if (!t || !transport) return;
  const input = { SetTrackPriority: { track: { origin: t.origin, seq: t.seq }, high: !t.high } };
  transport
    .send(input)
    .then((tick) => addPending({ tick, input }))
    .catch((err: Error) => showToast(`High priority refused: ${err.message}`));
}

```

In `web/src/ui/TrackPanel.tsx`, after:
```tsx
  const events = useStore((s) => s.events);
  const info = useStore((s) => s.droneInfo);
  const session = useStore((s) => s.session)!;
```
insert:
```tsx
  const waiting = useStore((s) =>
    s.pending.some((p) => 'SetTrackPriority' in p.input && p.input.SetTrackPriority.track.origin === origin && p.input.SetTrackPriority.track.seq === seq),
  );
```

In `web/src/ui/TrackPanel.tsx`, after:
```tsx
          ))}
        </ul>
      </section>
```
insert:
```tsx
      <footer className="panel-foot">
        <button type="button" data-testid="high-priority" disabled={waiting} onClick={toggleHighPriority} title="H">
          {waiting ? 'Pending…' : t.high ? 'Clear high priority' : 'Set high priority'}
        </button>
      </footer>
```

In `web/src/ui/app.css`, after:
```css
.lens-frame.truth { border-color: var(--truth); }
.lens-frame.view { border-color: var(--friendly); }
.label.truth { color: var(--truth); }
```
insert:
```css
.draw-button { position: absolute; top: 16px; right: 112px; border: 1px solid var(--line); border-radius: 4px; background: var(--pill); padding: 4px 8px; font-size: 12px; cursor: pointer; }
.draw-tool { position: absolute; inset: 0; border: 2px solid var(--intent); cursor: crosshair; }
.draw-banner { position: absolute; top: 16px; left: 50%; transform: translateX(-50%); padding: 4px 8px; border-radius: 2px; background: var(--pill); font-size: 12px; color: var(--intent); pointer-events: none; }
.draw-outline { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; stroke: var(--intent); stroke-width: 1.5px; stroke-dasharray: 6 4; }
.draw-outline rect { fill: var(--intent); stroke: none; }
.draw-popover { position: absolute; display: flex; gap: 8px; align-items: center; padding: 8px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); cursor: default; }
.draw-popover input { width: 128px; padding: 2px 4px; border: 1px solid var(--line); border-radius: 2px; background: var(--bg); }
.draw-popover button[type='submit'], .panel-foot button { border: 1px solid var(--friendly); border-radius: 4px; background: none; color: var(--friendly); padding: 4px 8px; cursor: pointer; }
.panel-foot button:disabled { opacity: 0.6; cursor: default; }
```

Create `web/src/ui/intent.ts`:
```ts
import type { MissionArea, OperatorInput, SimEvent, Vec2 } from '../transport/types';

/** An operator input sent and scheduled but not yet applied by the ground station. */
export interface Pending {
  tick: number;
  input: OperatorInput;
}

/** How a mission area came to be drawn: the scenario's, an operator's applied one, or one pending. */
export type AreaState = 'scenario' | 'applied' | 'pending';

export interface ShownArea {
  area: MissionArea;
  state: AreaState;
}

/**
 * The mission areas as of `tick` (spec §7.5): the scenario's, the operator's watch areas the
 * event log shows applied at or before `tick`, and those still pending. After a seek back, an area
 * applied later on this timeline is not drawn.
 */
export function shownAreas(scenario: MissionArea[], events: SimEvent[], tick: number, pending: Pending[]): ShownArea[] {
  const out: ShownArea[] = scenario.map((area) => ({ area, state: 'scenario' }));
  for (const e of events) {
    if (e.tick > tick) break;
    const k = e.kind;
    if ('OperatorInput' in k && 'AddWatchArea' in k.OperatorInput) out.push({ area: k.OperatorInput.AddWatchArea, state: 'applied' });
  }
  for (const p of pending) if ('AddWatchArea' in p.input) out.push({ area: p.input.AddWatchArea, state: 'pending' });
  return out;
}

/** The pending inputs still waiting: those whose scheduled tick the event log has not reached. */
export function stillPending(pending: Pending[], events: SimEvent[]): Pending[] {
  if (pending.length === 0) return pending;
  let applied = -1;
  for (const e of events) if ('OperatorInput' in e.kind) applied = Math.max(applied, e.tick);
  const left = pending.filter((p) => p.tick > applied);
  return left.length === pending.length ? pending : left;
}

/** Whether a drawn outline can be placed: at least three distinct vertices. */
export function placeable(polygon: Vec2[]): boolean {
  const distinct = polygon.filter((p, i) => polygon.findIndex((q) => q.e === p.e && q.n === p.n) === i);
  return distinct.length >= 3;
}
```

In `web/src/ui/keys.ts`, after:
```ts
import { useEffect } from 'react';
import { useStore } from '../state/store';
import { stepEvent, stepRate } from './Timeline';
```
insert:
```ts
import { toggleHighPriority } from './TrackPanel';
```

In `web/src/ui/keys.ts`, after:
```ts
    { key: ']', label: 'Next event', run: () => stepEvent(1) },
    { key: ',', label: 'Slower', run: () => stepRate(-1) },
    { key: '.', label: 'Faster', run: () => stepRate(1) },
```
insert:
```ts
    { key: 'w', label: 'Draw a priority watch area', run: () => s.setDrawing(true) },
    { key: 'h', label: 'Toggle high priority on the selected track', run: () => toggleHighPriority() },
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd web && npx vitest run && cd ..`
Expected: PASS, including `operator intent in the view (spec §7.5)`: `areas are the scenario's, those applied by the tick shown, and those pending`, `an input stops pending once the event log shows the ground station applied it`, `an outline needs three distinct vertices`.

- [ ] **Step 5: Run the web checks and capture the screenshots**

```bash
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
CAPTURE=1 npx playwright test --grep @capture && ls captures/m1c && cd ..
```

Expected: all pass, including the smoke test `an operator draws a watch area and sets a track to high priority, each pending until applied`:
- **The watch area.** `W`, three clicks, Enter, a name and `Place` leave one input pending while paused. Playing applies it, and drone 1's view then holds intent version 1 or later.
- **High priority.** On the first custodian's track, `H` turns the button to `Pending…`. Playing turns it to `Clear high priority`, and the panel shows `HIGH PRIORITY · 2 slots`.

`captures/m1c` adds:
- `valley-watch-3100-draw.png`: the outline being drawn, with the banner;
- `valley-watch-3100-pending.png`: the placed area, dashed and labelled pending, while paused. The capture seeked to 3,100 first, and under M0's branch rule the first input after any seek branches the timeline, so the notice `Timeline branched at 05:10; the earlier future is discarded` shows.

Attach the paths to the task report.

- [ ] **Step 6: Commit**

```bash
git add web/src/scene/Areas.tsx web/src/scene/Scene.tsx web/src/scene/wideLines.ts \
  web/src/state/store.ts web/src/ui/DrawTool.tsx web/src/ui/LabelLayer.tsx \
  web/src/ui/StageChrome.tsx web/src/ui/TrackPanel.tsx web/src/ui/app.css web/src/ui/intent.ts \
  web/src/ui/keys.ts web/e2e/capture.spec.ts web/e2e/smoke.spec.ts web/src/ui/intent.test.ts
git commit -m "feat(web): draw watch areas and set high priority, pending until applied"
```

---


### Task 16: Readability automation and performance probes

**Files:**
- Create: `web/e2e/png.ts`
- Modify: `web/src/ui/LabelLayer.tsx`
- Modify: `web/src/ui/labelSolver.ts`
- Modify: `web/e2e/perf.spec.ts`
- Create: `web/e2e/readability.spec.ts`
- Modify: `web/src/ui/labelSolver.test.ts`

**Interfaces:**
- Consumes: Task 11's label layer (`.label` elements, `data-key`, `data-tier`, `data-hidden-high`) and solver; Task 10's `__skeinMarks`; Task 14's HUD test ids; Task 13's lens tag; Task 12's panel; Task 15's high-priority button; M1b's perf probe; the opt-in suites of Task 8.
- Produces:
  - `labelSolver.ts`: `COVER_PRIORITY = 6`. A label of priority 6 or more that finds no free slot tries the slots again over symbols, still clear of every label.
  - `LabelLayer.tsx`: each label carries `data-key`, so the rate test can follow one label over time.
  - `web/e2e/png.ts`: `decodePng(png)`, a PNG decoder for Playwright's screenshots (8-bit RGB or RGBA; no image library).
  - `web/e2e/readability.spec.ts` (`@readability`, opt-in):
    - `the reference scenes`: Valley Watch, seed 1, at ticks 600, 3,100, 6,000 and 11,000, at 1280 × 720, 1600 × 900 and 1920 × 1080, each on the default map, the map zoomed 3× and in 3D. That makes 36 scenes, each screenshotted and measured, plus the pinned five-second scene;
    - `changing figures update at a limited rate`.
    - Output: `web/captures/readability/` (PNGs, `results.json`, `rates.json`).
  - `web/e2e/perf.spec.ts` (`@perf`, opt-in, headed):
    - `@perf M1c on Valley Watch`: time to first frame, frame intervals and the worker's step time during 10 s of 16× playback with the full view, interaction response, and seeks;
    - `@perf M1c frame cost on Valley Watch`: the same playback in a browser whose frames are not held to the display's refresh.
    - Output: `web/captures/perf/perf-m1c.json` and `perf-m1c-uncapped.json`.

Spec §9's validation calls for automated contrast, overlap and symbol-size checks. Contrast, line widths, type and symbol geometry are checked without a browser (Tasks 8 and 10). The rest needs the app as rendered.

**The reference scenes** measure, in each scene:
- **Label overlaps (rule 4)**: from the bounding boxes of the labels the app actually placed, so the check reads the real layout, not a model of it.
- **Hidden alerts**: the label layer's own count of labels of priority 6 or more that found no place.
- **The smallest label (rule 7)**: from the computed font size.
- **Friendly-blue pixels around the most isolated drone (rule 2)**: from a 28 × 28 px crop of the screenshot, on the map scenes. A drone must keep at least 40 pixels within 70 of `#4da3ff`, its 2 px stroke even while dashed, so no zoom reduces it to a dot. 3D scenes are left out of this count: the terrain behind a drone changes with the view.

**The five-second scene** is pinned by script: the earliest tick from 05:00 on at which exactly one operator track is unheld. The readability auditor answers the five-second test from it (Task 17).

**The rate test** zooms to the near tier, where drone labels carry their altitude, and counts every change of text over 5 s of 16× playback: each HUD figure at most 4 Hz and each label at most 2 Hz (one change of slack). It requires at least one HUD figure and one label to change, so it cannot pass vacuously.

**What the checks found.** In the prototype, the first run of the reference scenes hid one alert label in one scene: a crowded cluster left it no slot clear of symbols. The solver's fallback now lets an alert cover a symbol rather than hide, never another label. After the fallback: 0 hidden in 36 scenes. The unit test pins it.

**The performance probe** runs headed, because headless Chromium renders in software.
- **Frame intervals.** With the display's vertical sync, the interval between animation frames is the monitor's refresh interval whenever frames keep up. The probe reports that run, then repeats the playback in a browser launched with vsync and the frame-rate limit off, where the interval is the frame's own cost (departure 9).
- **Interaction response** is timed in the page, from the input event (captured on the window before the app sees it) to the first paint showing the change: select (a click on a drone, until the panel's `data-selected` changes), lens switch (`1`/`2`, until the lens tag changes), scrub (the range input, until the frame at the target tick paints) and command (`H`, until the button reads `Pending…`). Each is repeated five times.
- **Scrub targets** are fixed at ticks 1,050, 2,199, 1,777, 2,950 and 1,399, which lie 50 to 99 ticks past a snapshot, so each scrub re-simulates up to 99 ticks.

- [ ] **Step 1: Write the failing test and the suites**

Create `web/e2e/png.ts`:
```ts
import { inflateSync } from 'node:zlib';

/** An 8-bit RGBA image. */
export interface Rgba {
  width: number;
  height: number;
  data: Uint8Array;
}

/**
 * Decode the PNGs Playwright writes (8-bit RGB or RGBA, not interlaced), for pixel checks without
 * an image library: the IDAT stream, inflated, then each row's filter undone.
 */
export function decodePng(png: Buffer): Rgba {
  let o = 8;
  let width = 0;
  let height = 0;
  let channels = 4;
  const idat: Buffer[] = [];
  while (o < png.length) {
    const len = png.readUInt32BE(o);
    const type = png.toString('latin1', o + 4, o + 8);
    const body = png.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[12] !== 0) throw new Error('only 8-bit, non-interlaced PNGs');
      channels = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 0;
      if (!channels) throw new Error(`PNG colour type ${body[9]} not supported`);
    } else if (type === 'IDAT') {
      idat.push(body);
    }
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8Array(width * height * 4);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let p = v;
      if (filter === 1) p = v + a;
      else if (filter === 2) p = v + b;
      else if (filter === 3) p = v + ((a + b) >> 1);
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      cur[x] = p & 255;
    }
    for (let x = 0; x < width; x++) {
      for (let k = 0; k < 3; k++) out[(y * width + x) * 4 + k] = cur[x * channels + k];
      out[(y * width + x) * 4 + 3] = channels === 4 ? cur[x * channels + 3] : 255;
    }
    prev.set(cur);
  }
  return { width, height, data: out };
}
```

Replace the contents of `web/e2e/perf.spec.ts` with:
```ts
import { type Page, chromium, expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

/*
 * The browser performance probe (opt-in):  PERF=1 npx playwright test --grep @perf --headed
 * Valley Watch, seed 1, at 1600 × 900, with the full operator view: the tactical map with its
 * labels and a custodian selected (panel and footprint). Results go to web/captures/perf/, which
 * git ignores; Playwright clears test-results on every run.
 */

interface PerfStore {
  getState(): {
    curr: { tick: number; links: Float32Array; stats: { stepMs: number; ticksStepped: number } } | null;
    session: { durationTicks: number } | null;
    setRate(r: number): void;
    play(): void;
    pause(): void;
    seek(t: number): Promise<void>;
    select(s: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
  };
  subscribe(cb: (s: { curr: { tick: number } | null }) => void): () => void;
}
interface Marks {
  count: number;
  kind: Uint8Array;
  x: Float32Array;
  y: Float32Array;
  visible: Uint8Array;
}

/** Open Valley Watch and set up the full view at tick 3000; returns the time to the first frame, ms. */
async function openFullView(page: Page): Promise<number> {
  await page.setViewportSize({ width: 1600, height: 900 });
  const t0 = Date.now();
  await page.goto('/?scenario=/valley-watch.json&seed=1');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: PerfStore }).__skeinStore.getState().curr !== null);
  const timeToFirstFrameMs = Date.now() - t0;
  await page.evaluate(async () => {
    const store = (window as unknown as { __skeinStore: PerfStore }).__skeinStore;
    store.getState().pause();
    await store.getState().seek(3000);
    store.getState().select({ kind: 'drone', id: store.getState().curr!.links[0] });
  });
  return timeToFirstFrameMs;
}

/** 10 s of 16× playback: the intervals between animation frames and the worker's step times. */
async function playFrames(page: Page) {
  return page.evaluate(async () => {
    const store = (window as unknown as { __skeinStore: PerfStore }).__skeinStore;
    const s = store.getState();
    s.setRate(160);
    s.play();
    const deltas: number[] = [];
    const stepMs: number[] = [];
    let last = performance.now();
    let lastTick = -1;
    const end = last + 10_000;
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        deltas.push(now - last);
        last = now;
        const c = store.getState().curr;
        if (c && c.tick !== lastTick && c.stats.ticksStepped > 0) {
          stepMs.push(c.stats.stepMs);
          lastTick = c.tick;
        }
        if (now < end) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    s.pause();
    const sorted = [...deltas].sort((a, b) => a - b);
    return {
      p95FrameMs: sorted[Math.floor(sorted.length * 0.95)],
      maxFrameMs: sorted[sorted.length - 1],
      meanStepMs: stepMs.reduce((a, b) => a + b, 0) / Math.max(1, stepMs.length),
      frames: deltas.length,
      reachedTick: store.getState().curr!.tick,
    };
  });
}

/** Repeat a measured interaction; keep every sample, the median and the worst, ms. */
async function repeat(n: number, once: () => Promise<number>): Promise<{ medianMs: number; maxMs: number; samples: number[] }> {
  const samples: number[] = [];
  for (let i = 0; i < n; i++) samples.push(await once());
  const sorted = [...samples].sort((a, b) => a - b);
  return { medianMs: sorted[Math.floor(n / 2)], maxMs: sorted[n - 1], samples };
}

/**
 * Time from an input event to the first paint showing the change it causes in the element
 * `selector` (its text or its `data-selected`), in the page's own clock: the event is timed on the
 * window in the capture phase, before the app sees it; the change by a mutation observer; the
 * paint as the first task after the next animation frame.
 */
async function responseMs(page: Page, event: string, selector: string, act: () => Promise<void>): Promise<number> {
  await page.evaluate(
    ({ event, selector }) => {
      const w = window as unknown as { __t0: number; __t1: Promise<number> };
      const el = document.querySelector(selector)!;
      const before = `${el.textContent}|${(el as HTMLElement).dataset.selected ?? ''}`;
      w.__t0 = 0;
      window.addEventListener(event, () => (w.__t0 = performance.now()), { capture: true, once: true });
      w.__t1 = new Promise((resolve) => {
        const obs = new MutationObserver(() => {
          const now = `${el.textContent}|${(el as HTMLElement).dataset.selected ?? ''}`;
          if (now !== before) {
            obs.disconnect();
            requestAnimationFrame(() => setTimeout(() => resolve(performance.now())));
          }
        });
        obs.observe(el, { subtree: true, childList: true, characterData: true, attributes: true });
      });
    },
    { event, selector },
  );
  await act();
  return page.evaluate(async () => {
    const w = window as unknown as { __t0: number; __t1: Promise<number> };
    return (await w.__t1) - w.__t0;
  });
}

function write(name: string, out: object): void {
  mkdirSync('captures/perf', { recursive: true });
  writeFileSync(`captures/perf/${name}`, JSON.stringify({ ...out, measuredAt: new Date().toISOString() }, null, 2));
  console.log(JSON.stringify(out));
}

test('@perf M1c on Valley Watch', async ({ page }) => {
  test.setTimeout(180_000);
  const timeToFirstFrameMs = await openFullView(page);
  // At the display's refresh: the frame interval is the display's unless a frame misses it.
  const frames = await playFrames(page);

  // Interaction response (spec §8.2: visible within 100 ms, next paint within 200 ms), five each.
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const select = await repeat(5, async () => {
    await page.evaluate(() => (window as unknown as { __skeinStore: PerfStore }).__skeinStore.getState().select(null));
    const at = await page.evaluate(() => {
      const m = (window as unknown as { __skeinMarks: Marks }).__skeinMarks;
      for (let i = 0; i < m.count; i++) if (m.kind[i] === 1 && m.visible[i]) return { x: m.x[i], y: m.y[i] };
      return null;
    });
    return responseMs(page, 'pointerdown', '[data-testid="panel"]', () => page.mouse.click(stage.x + at!.x, stage.y + at!.y));
  });
  const lens = await repeat(5, async () => {
    const key = (await page.getByTestId('lens-tag').textContent()) === 'OPERATOR PICTURE' ? '2' : '1';
    return responseMs(page, 'keydown', '[data-testid="lens-tag"]', () => page.keyboard.press(key));
  });
  // Scrubs back into simulated time, 50 to 99 ticks past a snapshot (one every 100 ticks).
  const scrubTargets = [1050, 2199, 1777, 2950, 1399];
  const scrub = await repeat(5, async () => {
    const target = scrubTargets.shift()!;
    return page.evaluate(async (tick) => {
      const store = (window as unknown as { __skeinStore: PerfStore }).__skeinStore;
      const input = document.querySelector<HTMLInputElement>('input[type="range"]')!;
      const shown = new Promise<number>((resolve) => {
        const off = store.subscribe((s) => {
          if (s.curr?.tick === tick) {
            off();
            requestAnimationFrame(() => setTimeout(() => resolve(performance.now())));
          }
        });
      });
      const start = performance.now();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, String(tick));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return (await shown) - start;
    }, target);
  });
  await page.keyboard.press('1');
  const command = await repeat(5, async () => {
    await page.evaluate(() => {
      const s = (window as unknown as { __skeinStore: PerfStore }).__skeinStore.getState();
      const l = s.curr!.links;
      s.select({ kind: 'track', origin: l[1], seq: l[2] });
    });
    await expect(page.getByTestId('high-priority')).toBeEnabled();
    const ms = await responseMs(page, 'keydown', '[data-testid="high-priority"]', () => page.keyboard.press('h'));
    // The button waits while the input is pending: play until the station has applied it.
    await page.evaluate(() => (window as unknown as { __skeinStore: PerfStore }).__skeinStore.getState().play());
    await expect(page.getByTestId('high-priority')).toBeEnabled();
    await page.evaluate(() => (window as unknown as { __skeinStore: PerfStore }).__skeinStore.getState().pause());
    return ms;
  });

  // Seeks, as in M1b. The commands above changed the timeline after their ticks, so later
  // snapshots are gone and a seek past them re-simulates.
  const seeks = await page.evaluate(async () => {
    const store = (window as unknown as { __skeinStore: PerfStore }).__skeinStore;
    const s = store.getState();
    const duration = s.session!.durationTicks;
    const out: { from: number; target: number; ms: number }[] = [];
    for (const target of [Math.floor(duration * 0.37), Math.floor(duration * 0.91), 55, duration]) {
      const from = store.getState().curr!.tick;
      const a = performance.now();
      await s.seek(target);
      out.push({ from, target, ms: performance.now() - a });
    }
    return out;
  });

  write('perf-m1c.json', { timeToFirstFrameMs, ...frames, interaction: { select, lens, scrub, command }, seeks });
  expect(frames.frames).toBeGreaterThan(0);
});

test('@perf M1c frame cost on Valley Watch', async ({ headless, baseURL }) => {
  // A browser whose frames are not held to the display's refresh: the interval between animation
  // frames is then the frame's own cost rather than the monitor's refresh interval.
  const browser = await chromium.launch({ headless, args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  const page = await browser.newPage({ baseURL });
  await openFullView(page);
  const frames = await playFrames(page);
  await browser.close();
  write('perf-m1c-uncapped.json', frames);
  expect(frames.frames).toBeGreaterThan(0);
});
```

Create `web/e2e/readability.spec.ts`:
```ts
import { type Page, expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { decodePng } from './png';

/*
 * The readability checks of spec §9 that need the running app (opt-in; the readability auditor
 * runs them):  READABILITY=1 npx playwright test --grep @readability
 * Valley Watch, seed 1, at four ticks × three viewports × three camera setups. For each scene:
 * label overlaps (rule 4), whether a label of priority 6 or more had to hide, the smallest label
 * type (rule 7), and the friendly-coloured pixels around one drone (rule 2: symbols stay visible
 * however far out the camera is). Screenshots and results go to web/captures/readability/.
 */

const OUT = 'captures/readability';
const TICKS = [600, 3100, 6000, 11000];
const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 },
];
const MODES = ['map', 'map-3x', '3d'] as const;
/**
 * A drone symbol keeps at least this many friendly-coloured pixels within 14 px of its centre: its
 * 2 px stroke, dashed while handing over, and never a sub-pixel dot.
 */
const MIN_FRIENDLY_PX = 40;

interface Store {
  getState(): {
    session: object | null;
    curr: { tick: number; tracks: Float32Array; links: Float32Array } | null;
    pause(): void;
    seek(tick: number): Promise<void>;
    setRate(r: number): void;
    play(): void;
  };
}
interface Marks {
  count: number;
  kind: Uint8Array;
  x: Float32Array;
  y: Float32Array;
  visible: Uint8Array;
}

interface Scene {
  tick: number;
  viewport: string;
  mode: string;
  tier: string;
  labels: number;
  overlaps: number;
  hiddenHigh: number;
  minFontPx: number;
  friendlyPx: number | null;
}

async function open(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/?seed=1');
  await page.waitForFunction(() => (window as unknown as { __skeinStore: Store }).__skeinStore.getState().session !== null);
  await page.evaluate(() => (window as unknown as { __skeinStore: Store }).__skeinStore.getState().pause());
}

/** Labels shown, overlapping pairs, hidden high-priority labels, tier and smallest font. */
async function labelFacts(page: Page) {
  return page.evaluate(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('.label:not([hidden])'));
    const boxes = els.map((el) => el.getBoundingClientRect());
    let overlaps = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlaps++;
      }
    }
    const layer = document.querySelector<HTMLElement>('[data-testid="labels"]')!;
    const fonts = els.map((el) => parseFloat(getComputedStyle(el).fontSize));
    return {
      labels: els.length,
      overlaps,
      hiddenHigh: Number(layer.dataset.hiddenHigh ?? 0),
      tier: layer.dataset.tier ?? '',
      minFontPx: fonts.length ? Math.min(...fonts) : 0,
    };
  });
}

/** Friendly-coloured pixels within 14 px of the most isolated visible drone, or null if none. */
async function friendlyPixels(page: Page): Promise<number | null> {
  const at = await page.evaluate(() => {
    const m = (window as unknown as { __skeinMarks: Marks }).__skeinMarks;
    let best: { x: number; y: number; gap: number } | null = null;
    for (let i = 0; i < m.count; i++) {
      if (m.kind[i] !== 1 || !m.visible[i]) continue;
      let gap = Infinity;
      for (let j = 0; j < m.count; j++) {
        if (j !== i && m.visible[j]) gap = Math.min(gap, Math.hypot(m.x[j] - m.x[i], m.y[j] - m.y[i]));
      }
      if (!best || gap > best.gap) best = { x: m.x[i], y: m.y[i], gap };
    }
    return best;
  });
  if (!at) return null;
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const clip = { x: stage.x + at.x - 14, y: stage.y + at.y - 14, width: 28, height: 28 };
  const img = decodePng(await page.screenshot({ clip }));
  let n = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    const [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]];
    // Near the friendly blue #4da3ff.
    if (Math.hypot(r - 77, g - 163, b - 255) < 70) n++;
  }
  return n;
}

test('@readability the reference scenes', async ({ page }) => {
  test.setTimeout(900_000);
  mkdirSync(OUT, { recursive: true });
  const scenes: Scene[] = [];
  for (const vp of VIEWPORTS) {
    for (const tick of TICKS) {
      // A fresh page frames the whole tile; each tick's three setups follow from there: the
      // default map, the map zoomed 3× about the stage centre, then 3D from that zoomed view.
      await open(page, vp.width, vp.height);
      await page.evaluate((t) => (window as unknown as { __skeinStore: Store }).__skeinStore.getState().seek(t), tick);
      for (const mode of MODES) {
        if (mode === 'map-3x') {
          const stage = (await page.getByTestId('stage').boundingBox())!;
          await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
          // Each 100 of wheel delta zooms by 1 / 0.95; 21.5 steps is about 3×.
          await page.mouse.wheel(0, -2150);
        } else if (mode === '3d') {
          await page.keyboard.press('p');
        }
        await page.waitForTimeout(900);
        const name = `valley-watch-${tick}-${vp.width}x${vp.height}-${mode}`;
        await page.screenshot({ path: `${OUT}/${name}.png` });
        const facts = await labelFacts(page);
        scenes.push({
          tick,
          viewport: `${vp.width}x${vp.height}`,
          mode,
          ...facts,
          friendlyPx: mode === '3d' ? null : await friendlyPixels(page),
        });
      }
    }
  }

  // The five-second scene: the earliest tick after 05:00 with exactly one unheld operator track.
  await open(page, 1600, 900);
  let pinned: number | null = null;
  for (let t = 3000; t <= 6000 && pinned === null; t += 10) {
    const unheld = await page.evaluate(async (tick) => {
      const s = (window as unknown as { __skeinStore: Store }).__skeinStore.getState();
      await s.seek(tick);
      const c = (window as unknown as { __skeinStore: Store }).__skeinStore.getState().curr!;
      let n = 0;
      for (let o = 0; o + 12 <= c.tracks.length; o += 12) {
        let held = false;
        for (let i = 0; i + 4 <= c.links.length; i += 4) held ||= c.links[i + 1] === c.tracks[o] && c.links[i + 2] === c.tracks[o + 1];
        if (!held) n++;
      }
      return n;
    }, t);
    if (unheld === 1) pinned = t;
  }
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/one-unheld.png` });

  writeFileSync(`${OUT}/results.json`, JSON.stringify({ pinned, scenes, measuredAt: new Date().toISOString() }, null, 2));
  console.log(JSON.stringify({ pinned, scenes }));
  // Rule 4: zero overlaps in every reference scene. Rule 7: nothing under 12 px.
  expect(scenes.map((s) => s.overlaps).reduce((a, b) => a + b, 0)).toBe(0);
  expect(Math.min(...scenes.map((s) => s.minFontPx))).toBeGreaterThanOrEqual(12);
  // Rule 2: a drone's symbol stays visible at every map zoom.
  for (const s of scenes) if (s.friendlyPx !== null) expect(s.friendlyPx, `${s.tick} ${s.viewport} ${s.mode}`).toBeGreaterThanOrEqual(MIN_FRIENDLY_PX);
  expect(pinned).not.toBeNull();
});

test('@readability changing figures update at a limited rate', async ({ page }) => {
  await open(page, 1600, 900);
  await page.evaluate(() => (window as unknown as { __skeinStore: Store }).__skeinStore.getState().seek(3000));
  // The near tier, where drone labels carry their altitude.
  const stage = (await page.getByTestId('stage').boundingBox())!;
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
  await page.mouse.wheel(0, -2150);
  await expect(page.getByTestId('labels')).toHaveAttribute('data-tier', 'near');
  await page.evaluate(() => {
    const s = (window as unknown as { __skeinStore: Store }).__skeinStore.getState();
    s.setRate(160);
    s.play();
  });
  // Count text changes over 5 s of 16× playback: each HUD figure, and each label by its key.
  const changes = await page.evaluate(async () => {
    const counts = new Map<string, number>();
    const last = new Map<string, string>();
    const sample = () => {
      const seen: [string, string][] = [];
      for (const id of ['clock', 'custody', 'fleet', 'message-rate']) {
        const el = document.querySelector(`[data-testid="${id}"]`);
        if (el) seen.push([`hud:${id}`, el.textContent ?? '']);
      }
      document.querySelectorAll<HTMLElement>('.label:not([hidden])').forEach((el) => seen.push([`label:${el.dataset.key}`, el.textContent ?? '']));
      for (const [k, text] of seen) {
        if (last.has(k) && last.get(k) !== text) counts.set(k, (counts.get(k) ?? 0) + 1);
        last.set(k, text);
      }
    };
    const end = performance.now() + 5000;
    await new Promise<void>((resolve) => {
      const frame = () => {
        sample();
        if (performance.now() < end) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    return Object.fromEntries(counts);
  });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/rates.json`, JSON.stringify(changes, null, 2));
  const hud = Object.entries(changes).filter(([k]) => k.startsWith('hud:'));
  const labels = Object.entries(changes).filter(([k]) => k.startsWith('label:'));
  // Spec §9 rule 7: HUD figures at most 4 Hz, label figures at most 2 Hz (5 s, one change of slack).
  expect(hud.length, 'a HUD figure changed').toBeGreaterThan(0);
  expect(labels.length, 'a label figure changed').toBeGreaterThan(0);
  for (const [k, n] of hud) expect(n, k).toBeLessThanOrEqual(4 * 5 + 1);
  for (const [k, n] of labels) expect(n, k).toBeLessThanOrEqual(2 * 5 + 1);
});
```

In `web/src/ui/labelSolver.test.ts`, after:
```ts
    expect(b.slot[13]).toBeGreaterThanOrEqual(0);
  });

```
insert:
```ts
  test('an alert covers a symbol rather than hide, but never another label', () => {
    const b = labelBuffers();
    // A symbol boxed in by others on every side, at every slot distance.
    const i = label(b, 400, 300, 6);
    const j = label(b, 400, 300, 4);
    b.own[i] = obstacle(b, 400, 300);
    b.own[j] = b.own[i];
    for (let dx = -120; dx <= 120; dx += 20) {
      for (let dy = -90; dy <= 90; dy += 20) if (dx !== 0 || dy !== 0) obstacle(b, 400 + dx, 300 + dy, 10);
    }
    solveLabels(b, 800, 600);
    expect(b.slot[i]).toBeGreaterThanOrEqual(0);
    expect(b.slot[j]).toBe(-1);
    expect(overlaps(b)).toBe(0);
  });

```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd web && npx vitest run src/ui/labelSolver.test.ts && cd ..`
Expected: FAIL, `1 failed | 4 passed`: `an alert covers a symbol rather than hide, but never another label` fails with `expected -1 to be greater than or equal to 0` (the alert's slot is −1: hidden).

- [ ] **Step 3: Add the solver's fallback and the label keys**

In `web/src/ui/LabelLayer.tsx`, after:
```tsx
      p.l2.className = `l2 ${text.tone}`;
      p.el.className = text.tone === 'truth' ? 'label truth' : 'label';
      p.l2.style.color = text.tone === 'ramp' ? trackColorInto(st.color, parseFloat(text.line2.slice(6))).getStyle() : '';
```
insert:
```tsx
      p.el.dataset.key = String(st.keys[i]);
```

In `web/src/ui/labelSolver.ts`, after:
```ts
export const FAR_GAP_PX = 24;
/** Slots, in the order tried: right, left, above, below, then the same four farther out. */
export const SLOTS = 8;
```
insert:
```ts
/** A label of at least this priority that finds no free slot may cover symbols, never labels. */
export const COVER_PRIORITY = 6;
```

In `web/src/ui/labelSolver.ts`, replace:
```ts
  return k;
}

/** Whether the box lies inside the viewport and clears every stored box except `own`. */
function isFree(b: LabelBuffers, x0: number, y0: number, x1: number, y1: number, width: number, height: number, own: number): boolean {
  if (x0 < 0 || y0 < 0 || x1 > width || y1 > height) return false;
  const c1 = Math.min(b.cols - 1, Math.floor(x1 / BUCKET_PX));
  const r1 = Math.min(b.rows - 1, Math.floor(y1 / BUCKET_PX));
```
with:
```ts
  return k;
}

/**
 * Whether the box lies inside the viewport and clears every stored box except `own`; with
 * `labelsOnly`, obstacles (the first `b.obstacles` boxes) are ignored.
 */
function isFree(
  b: LabelBuffers,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
  own: number,
  labelsOnly: boolean,
): boolean {
  if (x0 < 0 || y0 < 0 || x1 > width || y1 > height) return false;
  const c1 = Math.min(b.cols - 1, Math.floor(x1 / BUCKET_PX));
  const r1 = Math.min(b.rows - 1, Math.floor(y1 / BUCKET_PX));
```

In `web/src/ui/labelSolver.ts`, replace:
```ts
      for (let j = 0; j < b.bucketCount[cell]; j++) {
        const k = b.bucketItems[cell * MAX_PER_BUCKET + j];
        const o = k * 4;
        if (k !== own && x0 < b.boxes[o + 2] && x1 > b.boxes[o] && y0 < b.boxes[o + 3] && y1 > b.boxes[o + 1]) {
          return false;
        }
      }
```
with:
```ts
      for (let j = 0; j < b.bucketCount[cell]; j++) {
        const k = b.bucketItems[cell * MAX_PER_BUCKET + j];
        const o = k * 4;
        if (k === own || (labelsOnly && k < b.obstacles)) continue;
        if (x0 < b.boxes[o + 2] && x1 > b.boxes[o] && y0 < b.boxes[o + 3] && y1 > b.boxes[o + 1]) {
          return false;
        }
      }
```

In `web/src/ui/labelSolver.ts`, replace:
```ts
const at = new Float32Array(2);

/**
 * Place `b.count` labels inside a `width × height` viewport. Labels go by falling priority (ties
 * by index); each tries its previous slot, then every slot in order, and takes the first that
 * stays on screen and clears every placed label and every obstacle except its own symbol.
 */
export function solveLabels(b: LabelBuffers, width: number, height: number): void {
  b.cols = Math.max(1, Math.min(MAX_SIDE, Math.ceil(width / BUCKET_PX)));
```
with:
```ts
const at = new Float32Array(2);

/** Try label `i`'s previous slot, then every slot in order; take the first free one. */
function place(b: LabelBuffers, i: number, width: number, height: number, labelsOnly: boolean): boolean {
  const first = b.prev[i];
  for (let t = first >= 0 ? -1 : 0; t < SLOTS; t++) {
    const s = t < 0 ? first : t;
    if (t >= 0 && s === first) continue;
    corner(b, i, s, at);
    const x1 = at[0] + b.w[i];
    const y1 = at[1] + b.h[i];
    if (isFree(b, at[0], at[1], x1, y1, width, height, b.own[i], labelsOnly)) {
      b.x[i] = at[0];
      b.y[i] = at[1];
      b.slot[i] = s;
      addBox(b, at[0], at[1], x1, y1);
      return true;
    }
  }
  return false;
}

/**
 * Place `b.count` labels inside a `width × height` viewport. Labels go by falling priority (ties
 * by index); each tries its previous slot, then every slot in order, and takes the first that
 * stays on screen and clears every placed label and every obstacle except its own symbol. A label
 * of `COVER_PRIORITY` or more that finds none tries again over symbols, still clear of labels.
 */
export function solveLabels(b: LabelBuffers, width: number, height: number): void {
  b.cols = Math.max(1, Math.min(MAX_SIDE, Math.ceil(width / BUCKET_PX)));
```

In `web/src/ui/labelSolver.ts`, replace:
```ts
  for (let n = 0; n < b.count; n++) {
    const i = b.order[n];
    const first = b.prev[i];
    b.slot[i] = -1;
    for (let t = first >= 0 ? -1 : 0; t < SLOTS; t++) {
      const s = t < 0 ? first : t;
      if (t >= 0 && s === first) continue;
      corner(b, i, s, at);
      const x1 = at[0] + b.w[i];
      const y1 = at[1] + b.h[i];
      if (isFree(b, at[0], at[1], x1, y1, width, height, b.own[i])) {
        b.x[i] = at[0];
        b.y[i] = at[1];
        b.slot[i] = s;
        addBox(b, at[0], at[1], x1, y1);
        break;
      }
    }
    b.prev[i] = b.slot[i];
  }
}
```
with:
```ts
  for (let n = 0; n < b.count; n++) {
    const i = b.order[n];
    b.slot[i] = -1;
    if (!place(b, i, width, height, false) && b.priority[i] >= COVER_PRIORITY) place(b, i, width, height, true);
    b.prev[i] = b.slot[i];
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd web && npx vitest run && cd ..`
Expected: PASS: 108 tests in 25 files.

- [ ] **Step 5: Run the web checks, the readability suite and the performance probe**

```bash
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
READABILITY=1 npx playwright test --grep @readability
python -c "import json; r = json.load(open('captures/readability/results.json')); s = r['scenes']; print(len(s), 'scenes; overlaps', sum(x['overlaps'] for x in s), '; hidden', sum(x['hiddenHigh'] for x in s), '; smallest font', min(x['minFontPx'] for x in s), '; fewest friendly px', min(x['friendlyPx'] for x in s if x['friendlyPx'] is not None), '; pinned', r['pinned'])"
cat captures/readability/rates.json
PERF=1 npx playwright test --grep @perf --headed
cat captures/perf/perf-m1c.json captures/perf/perf-m1c-uncapped.json
cd ..
```

Expected:
- Everything passes. The readability suite takes about 5 minutes and prints `2 passed`.
- The summary line reads `36 scenes; overlaps 0 ; hidden 0 ; smallest font 12 ; fewest friendly px 44 ; pinned 4200`.
- In `rates.json` no HUD figure exceeds 21 changes and no label exceeds 11.
- The prototype's perf run on the owner's desktop:

  | Measure | Prototype |
  |---|---|
  | `timeToFirstFrameMs` | 194 |
  | `p95FrameMs`, `frames` (display refresh, 60 Hz during the run) | 16.80, 601 |
  | Uncapped `p95FrameMs`, `frames`, `maxFrameMs` | 0.89, 17,139, 15 |
  | `meanStepMs` | 1.70 |
  | Select, lens, scrub, command: `medianMs` / `maxMs` | 11.59 / 12.5; 12.89 / 13.70; 149.30 / 198.79; 26.60 / 34.70 |

  Timings vary by a few per cent between runs; the scrub misses 100 ms (OWNER DECISION 4).

Keep both JSON files for Task 17; Playwright does not clear `captures/`.

- [ ] **Step 6: Commit**

```bash
git add web/e2e/png.ts web/src/ui/LabelLayer.tsx web/src/ui/labelSolver.ts web/e2e/perf.spec.ts \
  web/e2e/readability.spec.ts web/src/ui/labelSolver.test.ts
git commit -m "test(web): readability reference scenes, rate limits and interaction probes"
```

---


### Task 17: Measure, audit readability, and write the M1c release note, the study note and the roadmap

**Files:**
- Modify: `docs/roadmap.md`
- Modify: `CLAUDE.md`
- Create: `docs/releases/m1c.md`
- Create: `docs/study/m1c-operator-view.md`

**Interfaces:**
- Consumes: the CLI (`bench`, `handoff`, `check-custody`), `tools/perf/wasm-tick.mjs`, the parity script, the `custody_quality` report, the web build, Task 16's `@readability` and `@perf` outputs, and the `readability-auditor` agent (Task 1).
- Produces: the M1c release note, the M1c study note, the roadmap's status, its M1d outline and the M1c owner decisions, and `CLAUDE.md`'s new commands.

- [ ] **Step 1: Measure**

Run each and keep the outputs:
```bash
cargo build --release -p skein-cli
./target/release/skein bench --scenario scenarios/valley-watch.json --ticks 12000
./target/release/skein bench --scenario scenarios/valley-watch.json --ticks 12000
./target/release/skein bench --scenario scenarios/valley-watch-m0.json --ticks 12000
./target/release/skein bench --scenario scenarios/valley-watch.json --ticks 1000 --drones 200
./target/release/skein bench --scenario scenarios/valley-watch.json --ticks 500 --drones 500
time ./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100
time ./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0
time ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture
time bash tools/parity/parity.sh
node tools/perf/wasm-tick.mjs scenarios/valley-watch.json
node tools/perf/wasm-tick.mjs scenarios/valley-watch-m0.json
git diff 069b334 -- docs/metrics
cd web && npm run wasm && npm run build && gzip -c dist/assets/*.wasm | wc -c && cd ..
git rev-parse --short HEAD
```
Task 16's `captures/readability/results.json`, `rates.json` and `captures/perf/*.json` are the browser measurements; rerun Task 16's Step 5 if they are gone. The browser measurements must come from a headed run on the owner's machine.

For orientation, the prototype measured the following. Timings vary by a few per cent between runs; everything else is exact.

| Command | Prototype result |
|---|---|
| Native tick, Valley Watch (M1), 12,000 ticks | 1,202.25 µs and 1,187.79 µs (two runs) |
| Native tick, Valley Watch (M0) | 323.74 µs |
| Native tick at 200 / 500 drones | 7,715.02 µs / 30,217.52 µs |
| `skein handoff` | 100 successes, 49 handoffs, 49 in time; 0.44 s |
| `skein handoff --ridge-height 350` | 97 successes; 27 handoffs, 27 in time; 3 failed crossings, all missed (0 infeasible, 140 missed ticks); 0.44 s |
| `skein check-custody` | mean 0.828374652777778; 20.97 s |
| `custody_quality`, seeds 1–3 | (a) and (c) as in the M1b release note; (b) custody 45,603 rounds (43,792 with three options), handover 1,115 (1,088), search 133,282 (118,399 with a slot option) |
| Parity | six `parity ok` lines; 126.65 s |
| `wasm-tick.mjs`, Valley Watch (M1) | `meanTickMs` 1.3354, `worstWindowMs` 1.8365, `snapshotBytes` 1114015 |
| `wasm-tick.mjs`, Valley Watch (M0) | `meanTickMs` 0.3974, `worstWindowMs` 0.5845, `snapshotBytes` 109321 |
| `git diff 069b334 -- docs/metrics` | only the six `final_digest` lines |
| Gzipped WASM | 206,987 bytes |

- [ ] **Step 2: Run the readability auditor**

The controller starts a fresh `readability-auditor` agent (`.claude/agents/readability-auditor.md`) on this branch and passes its report to this task. It runs Task 16's suites again, opens every screenshot, and returns a verdict per §9 rule (pass, fail or not checked) with its evidence, every defect with its screenshot, and the five-second test. Record its verdicts in the release note as it gave them. A failed rule is listed under Honest limits with its screenshot, and fixed in M1d unless the fix is small enough to make here and re-audit.

- [ ] **Step 3: Write the release note from the measurements**

Create `docs/releases/m1c.md` from this template:
- Fill every `…` and `<…>` slot from Step 1, Step 2, Task 16's outputs or the committed metrics, copied exactly. Truncate values to the precision shown; never round up.
- Mark every missed budget as missed, both in the table and under Honest limits.

````markdown
# M1c Operator View — release note

Internal increment of M1 Custody. Source: `<git rev-parse --short HEAD>`. Measured on <CPU> (<cores>
cores), <GPU>, <RAM> on <date>, the browser figures in headed Chromium. Without operator inputs,
M1c changes no custody behaviour: apart from `final_digest`, every committed metric is the same as at
M1b (`git diff 069b334 -- docs/metrics`).

## What works
- **The tactical map is the default view** (spec §7.2, §9 rule 3). It is an orthographic camera
  looking straight down, north up, framing the whole tile. The wheel zooms about the cursor and
  right-drag tilts up to 30°. `P` switches to 3D perspective and `M` back, in one move that starts
  where the other camera stands. A compass and a scale bar that is exact on the map follow the view
  (`the tactical map`, `the transition` and `the scale bar` tests).
- **Screen-space symbols** (spec §7.2, §9 rule 2). The frames are hand-built after MIL-STD-2525:
  friendly air for drones, unknown ground for tracks, friendly installation for the ground station.
  Each has a constant pixel size and a dark halo. State is fill and stroke, not shape: custody is
  filled, a handover is dashed, an unheld track carries the amber attention mark, a high-priority
  track a double frame. Every drone has a height stalk and, at the near tier, its altitude
  (`symbols (spec §9 rule 2)`; the smoke test
  `symbols are drawn for the fleet and the picture, and a click selects a drone`).
- **Labels never overlap** (spec §9 rules 4 and 5). A pure solver over buffers allocated once
  places up to 320 labels per frame by priority: selected > high priority > alerts > the rest.
  Displaced labels get leader lines, the lowest priority hides first, and an alert covers a symbol
  rather than hide. Detail follows zoom: badges for searching drones in the middle tier, every drone
  badged in the far tier. In 36 reference scenes (Valley Watch, seed 1; four ticks × three
  viewports × map, map zoomed 3× and 3D) the labels shown had … overlapping pairs and … hidden
  labels of priority 6 or more (`@readability the reference scenes`; `solveLabels` tests).
- **"Why?"** (spec §6.7, §7.4). Selecting a drone shows its activity, slot, height and speed, the
  last reason for change as a sentence, and the options it weighed: the chosen one marked, the best
  slot on another track and the best other search cell, each with its factors. A slot's printed
  factors multiply to its score. Decision records now carry those passed-over options unpruned:
  over Valley Watch (M1), seeds 1–3, 118,399 of 133,282 search rounds hold a slot option (M1b: 213),
  and 43,792 of 45,603 custody rounds hold three options (M1b: one option in 45,588)
  (`a_custodians_record_shows_the_slot_and_the_cell_it_passed_over`,
  `a_searchers_record_scores_a_slot_it_cannot_win`;
  `cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture`, reported,
  not gated). Every drone's first decision records `Started`
  (`every_drone_records_that_it_started_on_its_first_tick`).
- **Track inspection** (spec §7.4). A selected track shows who holds it (handovers included), its
  speed and heading, its covariance (σ and a 2σ ellipse glyph), its age, its custodian's NIS, and a
  custody history from the event log that follows the track back through its renames
  (`trackHistory`; the smoke test
  `the panel explains a selected custodian and inspects the track it holds`).
- **Focus and context** (spec §9 rule 6). The selection and what its links relate to stay at full
  strength; the rest dims to 40 % over 200 ms (`focus and context (spec §9 rule 6)`).
- **Three lenses** (spec §7.3):
  - **Picture** draws what the ground station has: its tracks, its fleet picture (heartbeats
    dead-reckoned to the tick) and the custody links resolved against its tracks. It never draws a
    vehicle.
  - **Truth** adds a grey ghost at each true vehicle and an error line to the track the evaluator
    pairs it with under the custody rule.
  - **View as Dnn** draws only the drone query: its own tracks predicted to the display tick, the
    claims it knows, its coverage grid as a luminance wash, and the drone itself.

  A persistent tag names the lens, and the two non-default lenses add an inset frame. The lens
  governs the stage; the HUD, the panel and the timeline stay the operator's
  (`a_drones_view_is_its_own_knowledge`,
  `draws the drone and its tracks predicted to the display tick, and knows every claim`; the smoke
  test `the three lenses: picture, truth with ghosts, and one drone's own knowledge`).
- **HUD** (spec §7.6): the clock and the rate; the custody figure `● N/12 held`, which shows
  `· duplicates` rather than clamping, becomes the evaluator's count in Truth, turns amber when short
  and flashes once when it falls; the fleet by activity; messages per drone-second over the last
  10 s (`hudMath` tests; the smoke test
  `the HUD sums up custody and the timeline marks and steps through events`).
- **Timeline** (spec §7.5): play and pause, rates 1× to 16×, scrubbing, and one mark per detection,
  handoff, drop and operator input up to the simulated horizon. Next and previous event step
  between them, and a branch after a seek back discards the earlier future with a notice. The
  events are derived per tick for display and are not simulation state
  (`display_events_follow_the_operator_picture_and_custody`,
  `display_events_regenerate_identically_after_a_restore`; `timelineMath` tests).
- **Operator inputs** (spec §7.5): drawing a priority watch area (`W`) and setting a track to high
  priority (`H`). Both pass through the ground station as recorded inputs. The station keeps one
  versioned intent, follows the picture's renames, drops tracks the picture drops, and broadcasts
  the intent whole; each drone keeps the newest version from the station. A high-priority track
  gets two custody slots. The view shows each input as pending until the event log shows the
  station applied it (`tests/intent.rs`; `a_high_priority_track_draws_a_second_custodian`; the smoke
  test
  `an operator draws a watch area and sets a track to high priority, each pending until applied`).
- **Determinism.** Native and WASM runs give identical per-tick digests for all six scenarios at full
  length, and the Valley Watch and Crossing cases replay both new inputs; each input changes its run
  (`bash tools/parity/parity.sh`; `operator_inputs_resume_identically_from_a_snapshot`; Task 4's
  input check in the M1c plan).
- **The engine contract.** The TypeScript mirror of the engine's types is pinned three ways:
  - fixtures generated from Rust values (`committed_web_fixtures_match_the_generator`);
  - strict decoders that fail with the field's path (`the engine contract` tests);
  - a smoke test that round-trips a drone view and two inputs through the WASM build
    (`the event log, the drone view and operator inputs work through the worker`).
- **Review agents** (spec §11): `readability-auditor`, `cold-visitor` and `autonomy-reviewer` in
  `.claude/agents/`.

## What changed since M1b (carried-forward items)
| Item | Resolution | Evidence |
|---|---|---|
| The "Why?" panel renders decision records | Drone panel with the reason and the options | `the panel explains a selected custodian and inspects the track it holds` |
| Decision records gain unpruned alternatives | The chosen option, the best slot on another track, the best other search cell, and `chosen` | Tests and counts above |
| Tests for `HandoverTimedOut` and the take-back | Pinned: a timed-out handover releases the slot | `an_outbid_custodian_gives_up_when_the_new_one_never_reports`, `a_custodian_handing_over_takes_the_slot_back_when_the_new_claim_lapses` |
| `Reason::Started` fired for 5 of 50 drones | Every drone's first decision | `every_drone_records_that_it_started_on_its_first_tick` |
| `skein handoff --scenario` panicked on other worlds | Refused with the reason | `only_the_ridge_world_can_be_checked`, `handoff_refuses_a_bundle_that_is_not_the_ridge_world` |
| Operator inputs | Through the ground station, versioned intent, pending in the view | `tests/intent.rs`; smoke test |
| Custody summary in the HUD | `● N/12 held` | `hudMath` tests |
| Missing §8.2 probes | Frame time with the full view and interaction response, desktop; the rest in M1d | Budgets below |
| Look-ahead and thinned snapshots | Not in M1c: M1d | — |
| Identity collisions; custody-link residual | Not in M1c: M2 | — |
| Transit-aware positioning | Not in M1c: M5 or later | — |
| `SNAPSHOT_FORMAT` | 4 | `operator_inputs_resume_identically_from_a_snapshot`; parity snapshot-resume |

### Behaviour changed from the plan during execution
<"None." if the code matches the plan; otherwise each change, the reason and the test that pins it.>

## Readability (spec §9)
The `readability-auditor` agent's verdicts on `<git rev-parse --short HEAD>`:

| Rule | Verdict | Evidence |
|---|---|---|
| 1 Colour only for meaning | … | … |
| 2 Screen-space symbols | … | … |
| 3 The tactical map by default | … | … |
| 4 Labels never overlap | … | … |
| 5 Detail follows zoom | … | … |
| 6 Focus and context | … | … |
| 7 One family, tabular, ≥ 12 px, AA contrast, limited rate | … | … |
| 8 Motion means something | … | … |
| 9 Video-safe lines | … | … |

The automated figures behind them (`@readability`, `captures/readability/results.json` and
`rates.json`):
- 36 reference scenes: … overlapping label pairs; … hidden labels of priority 6 or more; smallest
  label … px; at least … friendly-blue pixels around the most isolated drone on every map scene.
- Over 5 s of 16× playback at the near tier: the busiest HUD figure changed … times (limit 21),
  the busiest label … times (limit 11).
- Five-second scene (the earliest tick from 05:00 with exactly one unheld track): tick …. The
  auditor's answer: <…>; right answer: <…>.

Contrast, line widths and type are checked on the tokens without a browser: panel and HUD text
reaches 4.5:1, label text 4.5:1 on its pill over any map ground, every symbol colour 3:1 against its
halo and the lit terrain (`readability.test.ts`).

## Budgets (spec §8.2)
| Budget | Target | Measured | Source |
|---|---|---|---|
| Engine tick, Valley Watch (M1), WASM | ≤ 3 ms | … ms (Node; … ms in the slowest 100-tick window); … ms in headed Chromium | `tools/perf/wasm-tick.mjs`; perf-m1c.json `meanStepMs` |
| Engine tick, Valley Watch (M1), native | — | … µs and … µs (M1b: 799.36 µs) | `skein bench --ticks 12000` |
| Render frame p95, desktop, full view | ≤ 16.7 ms | … ms at the display's … Hz refresh (… frames in 10 s); … ms uncapped (… frames in 10 s) | perf-m1c.json, perf-m1c-uncapped.json |
| Interaction response, desktop (median / worst of five) | Visible ≤ 100 ms; next paint ≤ 200 ms | Select … / … ms; lens switch … / … ms; scrub … / … ms; command … / … ms | perf-m1c.json `interaction` |
| Engine state to screen, 1× | ≤ 100 ms | not yet measured (M1d) | — |
| Time to interactive, desktop | ≤ 3 s | … ms (time to first frame) | perf-m1c.json `timeToFirstFrameMs` |
| Laptop and phone rows; LCP and CLS | as §8.2 | not yet measured (M1d) | — |
| WASM size, gzipped | ≤ 1.5 MB | … bytes | `gzip -c … \| wc -c` |
| Terrain tile | ≤ 5 MB | 2,097,152 bytes | `ls -l` |
| Seek within simulated time | ≤ 500 ms | … ms | perf-m1c.json `seeks` (backward) |
| Seek ahead of simulated time | ≤ 500 ms | … ms (… ticks): missed | perf-m1c.json `seeks` (forward) |

The frame interval is the time between `requestAnimationFrame` callbacks during 10 s of 16×
playback with a custodian selected. With vertical sync it cannot fall below the display's refresh
interval, so a p95 equal to that interval means no frame missed a refresh; the uncapped run
(`--disable-gpu-vsync --disable-frame-rate-limit`) gives the frame's own cost. M1b's 2.90 ms came
from a run at a faster display refresh and is comparable with neither.

Interaction response is timed in the page, from the input event to the first paint showing its
effect. The scrub targets lie 50 to 99 ticks past a snapshot, so each re-simulates up to 99 ticks;
the probe's commands earlier in the run changed the timeline, so the later seeks re-simulate past
them.

## Behaviour checks (spec §8.1, §13), unchanged from M1b
- Ridge Handoff, 150 m, seeds 1–100: … successes, … handoffs, … in time (`skein handoff`, … s).
- Tall-ridge diagnostic, 350 m: … successes; … failed crossings, … with a missed tick; lost ticks …
  infeasible, … missed (… s).
- Valley Watch custody, seeds 1–20: mean …, threshold 0.80 (OWNER DECISION 1 of the M1c plan),
  `"passed": true` (`skein check-custody`, … s).

## Scale probe (reported, not gated)
| Drones | Native mean tick, Valley Watch (M1) | Source |
|---|---|---|
| 50 | … µs | skein bench --ticks 12000 |
| 200 | … µs | skein bench --ticks 1000 --drones 200 |
| 500 | … µs | skein bench --ticks 500 --drones 500 |

Valley Watch (M0) patrol: … µs. Snapshot at the end of Valley Watch (M1): … bytes (M1b: 1,111,624);
Valley Watch (M0): … bytes (`tools/perf/wasm-tick.mjs`).

## Honest limits
- **Scrub response misses its budget:** … ms median, … ms worst, against 100 ms visible. A scrub
  restores the snapshot at or before the target and re-simulates up to 99 ticks. Seeking ahead of
  simulated time still misses 500 ms (… ms for … ticks). Both are M1d's (OWNER DECISION 4).
- **Unpruned alternatives cost tick time:** the native tick rose from … µs to … µs when decision
  records began scoring the options a drone passed over (OWNER DECISION 2). The WASM tick stays
  under 3 ms.
- **Custody still comes from drone state in every lens.** The Picture lens draws each drone's
  activity and custody links from the drones' own state, not from what the ground station received.
  Its tracks and fleet positions are the station's. On M1c's ideal channel the two agree; under M2's
  losses they will not.
- **No coverage-staleness tint in the Picture lens.** Spec §7.1 sketches one, but the ground station
  keeps no coverage grid; View as Dnn shows a drone's.
- **The viewed drone's position is its navigation solution,** which M1 fills from truth (spec §6.9).
  It becomes an estimate in M4.
- **Worker memory.** A full session keeps 120 snapshots after tick 0 at up to … bytes each, so about
  … bytes, which puts the phone budget at risk (M1d).
- **Not measured yet:** the laptop and phone rows, engine state to screen, LCP and CLS (M1d).
- **The branch notice can overstate.** Under M0's branch rule the first input after any seek branches
  the timeline, so the notice says the earlier future is discarded even when nothing had been
  simulated beyond that tick.
- **Fonts.** Where Inter is not installed, the app renders in the system UI font; the readability
  checks measure what renders (OWNER DECISION 3 of the M1c plan).
- **Not built from the design direction:** the ring pulse on a custody change, `F` framing,
  double-click framing, the right-click track menu, the panel's content fade and the pending dot's
  pulse.
- <Every rule the auditor failed, with its screenshot.>
- Still open from M1b: identity swaps between close vehicles (JPDA/MHT), cross-node identity
  collisions and the custody-link residual (M2), maneuvering NEES (IMM), and transit-aware
  positioning for tall ridges.

## Carried forward
- **M1d:**
  - look-ahead and thinned snapshots, and a scrub that shows the nearest snapshot at once;
  - the §8.2 probes on the laptop and the phone, engine state to screen, LCP and CLS;
  - the README with a GIF, the architecture diagram and the "About the model" panel;
  - Vercel preview configuration and a documented local preview command;
  - the cold-visitor run and the five-second test, and the readability auditor's open findings;
  - the font decision, and whether the station merges coverage for a Picture-lens tint;
  - the M1 release note.
- **M2:**
  - identity collisions and the custody-link residual;
  - the Picture lens derived from what the station received (activity, claims);
  - intent under loss and partitions, and the drones' receipt of it: "applied at the station, not yet acknowledged by the drones" (their `intent_version`).
- **M3:** the command layer builds on `OperatorInput::validate`, `checkInput`, the draw tool and the
  timeline's branch rule.
- **M4:** the drone query's position from the drone's own navigation state; per-class symbols.
- **M5:** transit-aware positioning; the central baseline.
- **M7:** airframe models at the near tier, lighting and atmosphere.
````

- [ ] **Step 4: Update the roadmap and the commands**

Replace the contents of `docs/roadmap.md` with:
```markdown
# Skein roadmap

Status: **M1 Custody — in progress: M1a Sense and track, M1b Search and custody and M1c Operator
view complete; M1d Release next** ·
[System design](specs/2026-09-24-skein-design.md) · [M0 plan](plans/2026-09-24-m0-foundations.md) ·
[M0 release note](releases/m0.md) · [M1a plan](plans/2026-09-24-m1a-sense-and-track.md) ·
[M1a release note](releases/m1a.md) · [M1a study note](study/m1a-sense-and-track.md) ·
[M1b plan](plans/2026-09-24-m1b-search-and-custody.md) · [M1b release note](releases/m1b.md) ·
[M1b study note](study/m1b-search-and-custody.md) · [M1c plan](plans/2026-09-26-m1c-operator-view.md) ·
[M1c release note](releases/m1c.md) · [M1c study note](study/m1c-operator-view.md)

Every milestone ships a hosted, working demo, a one-page release note and a study note that
explains its mechanisms for interview preparation. Each later milestone gets its own short spec
when the previous one is nearly done; this table keeps all of them in view until then.

| # | Milestone | Headline visible result | Status | Foundations already laid for it |
|---|---|---|---|---|
| M0 | Foundations | Real terrain, 50 drones and 12 vehicles from the Rust engine in the browser; native and WASM produce identical results | Complete | — |
| M1 | Custody | Search, detect and hold moving vehicles; uncertainty ellipses; anticipatory handoff before ridges; operator picture vs truth | In progress (M1a: sensing, tracking, fusion, operator picture; M1b: search, custody auction, anticipatory handoff, custody links; M1c: operator view, lenses, "Why?" panel, operator inputs, readability checks) | M0: autonomy trait and `LocalView`, terrain line of sight, public road graph, heartbeat-built fleet picture |
| M2 | Contested | RF mesh with terrain blocking and jamming; partitions; relays form, including a tethered relay mast over the ground station; tracks age; operator orders pend | — | M0: all information travels as messages through a swappable channel; the ground station is a node; line-of-sight cost measured |
| M3 | Command | Operator draws intent, sets the autonomy dial and answers escalations; guided opening; share links | — | M0: typed, tick-stamped, replayable operator inputs; exact seek; timeline branch rule |
| M4 | Attrition | A realistic unarmed fleet — quadcopters, nano multirotors, hand-launched and catapult-launched fixed-wing, VTOL hybrids and small helicopters (spec §5.3) — with drone loss, GPS-denied drift, scouts vs relays, energy and return, allocation repair | — | M0: navigation state separate from truth; per-scenario drone parameters; clearance metric; `DroneBrain` enum for per-type policies |
| M5 | Evidence | Monte Carlo, fair baselines (central with fallback, independent), disruption sweep with crossover, fleet-mix comparison, replay verification, tamper demonstration | — | M0: counter-based randomness for matched worlds, headless CLI summaries, state digests, brain enum for swappable policies |
| M6 | Voice | Plain-language tasking produces a typed task the operator confirms | — | M0: operator inputs as a JSON contract across the engine boundary |
| M7 | Cinematic | Lighting, atmosphere, an airframe model per platform class, effects, 45 s trailer. **Application-ready release** | — | M0: renderer isolated in `web/src/scene`; display-rate interpolation |
| M8 | Optional | Wildfire scenario; multi-operator server mode; Lattice-style export | — | M0: `SimTransport` seam; versioned scenario format |

## Open owner decisions

- ~~Terrain tile for M0~~ — decided: `valley-of-fire` (Valley of Fire, NV).
- ~~GitHub repository creation and CI activation~~ — decided: private repository `kaseLunt/skein`; CI green on PR #1.
- First public URL (at the M1 release).
- Seek ahead of simulated time misses the 500 ms budget since M1a, M1b's snapshots are 1,111,624
  bytes, and M1c's scrub misses the 100 ms response budget (see the M1c release note): fix in M1d
  with look-ahead snapshots that are also thinned.
- ~~M1b owner decisions~~ — decided at the M1b plan review (2026-09-25):
  - Custody counts a vehicle only while an operator track holds it with a contributing measurement at
    most 5 s old: freshness plus accuracy against truth, never the track's own covariance.
  - The Valley Watch custody threshold is 0.80 (the plan's baseline: mean of seeds 1–20 minus two
    standard errors, rounded down).
  - Drone flight values stay as planned, sourced from Blue UAS-cleared aircraft only (Skydio X10D,
    Parrot ANAFI USA).
  - Ridge Handoff is judged by continuous custodian view on the 150 m ridge; the handoff count and a
    350 m tall-ridge diagnostic are reported, not gated.
- Valley Watch custody threshold: keep 0.80 or raise it to 0.81. The shipped code's 20-seed baseline
  gives 0.8104 by the same formula (see the M1b release note); M1c leaves the mean unchanged.
- M1c owner decisions (the plan's recommendations, applied provisionally by the controller on
  2026-09-26; the owner confirms):
  - Decision records carry the unpruned alternatives, computed in every allocation round.
  - No bundled font in M1c; M1d decides after the cold visitor's run whether to self-host Inter.
  - M1c ships with the scrub response over its 100 ms budget; M1d fixes it.
- Identity collisions (the M1b named limit): M2, with the radio mesh and relays (controller ruling,
  2026-09-26).
- Transit-aware positioning for tall ridges (the M1b named limit): M5 or later (controller ruling,
  2026-09-26).

## Next plan: M1d Release

M1c split the M1 work in two (controller ruling, 2026-09-26): M1c built the operator view; M1d
makes it releasable. Deployment and the first public URL remain the owner's decision at the end of
M1d. Outline, about nine tasks:
1. **Seek.** Look-ahead snapshots while playing, thinned with distance from the playhead, so a seek
   ahead of playback meets 500 ms; the scrubber shows the nearest snapshot at once and settles after.
   Measure memory per session against the phone budget.
2. **Snapshot size.** Shrink the coverage grids that dominate the 1.1 MB snapshot, measured.
3. **The missing §8.2 probes.** The perf probe on a mid-range laptop and a phone; engine state to
   screen at 1×; largest contentful paint and layout shift; time to interactive on the laptop.
4. **"About the model" panel.** The §6.9 simplifications, the custody rule and the information
   boundary, each citing its test.
5. **README.** A GIF captured from a pinned scene, one architecture diagram, claims that cite tests
   or measurements.
6. **Vercel preview configuration** and a documented local preview command; nothing deploys.
7. **The cold-visitor run** against the local preview URL, with the five-second test (spec §13);
   every finding fixed or recorded.
8. **Readability re-audit** after the fixes, and the font decision.
9. **The M1 release note**: the §13 exit criteria line by line with their evidence, and the study
   note.
```

In `CLAUDE.md`, replace:
```markdown
- `./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0` — tall-ridge diagnostic (not gated)
- `./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80`
- `node tools/perf/wasm-tick.mjs scenarios/valley-watch.json` — WASM tick and snapshot size (after parity)
- `cd web && npm run wasm && npm run dev` — app at http://localhost:5190
- `cd web && npm test && npm run build && npm run smoke`
- `python tools/terrain/build_tile.py --help` — terrain tiles

## UI work
Follow spec §9 readability rules: color only for meaning, screen-space symbols, the tactical map
as the default view, no label overlap.
```
with:
```markdown
- `./target/release/skein handoff --ridge-height 350 --seeds 100 --min 0` — tall-ridge diagnostic (not gated)
- `./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80`
- `node tools/perf/wasm-tick.mjs scenarios/valley-watch.json` — WASM tick and snapshot size (after parity)
- `cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures` — the web contract
- `cd web && npm run wasm && npm run dev` — app at http://localhost:5190
- `cd web && npm test && npm run build && npm run smoke`
- `cd web && CAPTURE=1 npx playwright test --grep @capture` — screenshots in `web/captures/m1c/`
- `cd web && READABILITY=1 npx playwright test --grep @readability` — spec §9 reference scenes
- `cd web && PERF=1 npx playwright test --grep @perf --headed` — frame time and interaction response
- `python tools/terrain/build_tile.py --help` — terrain tiles

## UI work
Follow spec §9 readability rules: color only for meaning, screen-space symbols, the tactical map
as the default view, no label overlap. Review agents (spec §11) are in `.claude/agents/`.
```

If the owner has decided an M1c owner decision by now, write it as decided and drop "provisionally".

- [ ] **Step 5: Write the study note**

Create `docs/study/m1c-operator-view.md` from this draft. It follows the M1a and M1b study notes, and `CLAUDE.md` requires one per milestone.
- Fill `<git rev-parse --short HEAD>` with Step 1's output, which is Task 16's commit. This task changes no source file, so the linked lines are the same at the final commit.
- Every number in the note comes from this plan's commands (Tasks 3, 4, 16 and this task's Step 1) or the release note.

````markdown
# M1c Operator View — study note

A study note explains one milestone's mechanisms well enough to defend them in a technical
interview: the idea, the key equations, the tuning, the measured results, and where each piece
breaks. This one describes the M1c branch at `<git rev-parse --short HEAD>`; code links point at that
commit's line numbers. Every number comes from a command in the M1c plan
([`docs/plans/2026-09-26-m1c-operator-view.md`](../plans/2026-09-26-m1c-operator-view.md)) or the
[M1c release note](../releases/m1c.md).

**How to use it.** Read a section, open its code links, run its test, then answer the questions in
§11 aloud before expanding the answers. The [M1b study note](m1b-search-and-custody.md) covers the
search, auction and handoff whose decisions this milestone puts on screen.

1. [The 60-second answer](#1-the-60-second-answer)
2. [One display frame, end to end](#2-one-display-frame-end-to-end)
3. [Screen-space symbology](#3-screen-space-symbology)
4. [Label placement: the algorithm and its cost](#4-label-placement-the-algorithm-and-its-cost)
5. [Lenses as information boundaries](#5-lenses-as-information-boundaries)
6. [Decision records and the "Why?" panel](#6-decision-records-and-the-why-panel)
7. [Operator inputs through the ground station, and determinism under seek](#7-operator-inputs-through-the-ground-station-and-determinism-under-seek)
8. [Readability, measured](#8-readability-measured)
9. [Numbers to know](#9-numbers-to-know)
10. [Where it breaks and what comes next](#10-where-it-breaks-and-what-comes-next)
11. [Questions to be able to answer](#11-questions-to-be-able-to-answer)
12. [Try it](#12-try-it)
13. [Further reading](#13-further-reading)

---

## 1. The 60-second answer

"Walk me through what you built in M1c":

> M1b gave fifty drones a job: find vehicles and keep each one in sight, with no central planner.
> M1c makes that legible and steerable for an operator in a browser. The screen opens on a
> tactical map with military-style symbols that stay the same size at any zoom, and labels that
> never overlap, placed by a small solver every frame. Click a drone and the panel says why it is
> doing what it does, straight from the decision record it wrote: the option it chose and the ones
> it passed over, with their scores. Three lenses keep the information honest: what the ground
> station knows, what is actually true, and what one drone knows. The last one draws only that
> drone's own tracks, claims and coverage. The operator can draw a priority area or mark a track
> high priority. Those inputs go through the ground station as recorded messages, so they replay
> exactly after a seek and match between native and WebAssembly. Readability is tested, not
> claimed: 36 reference scenes with zero label overlaps, contrast computed from the palette, and
> frame time and click-to-paint latency measured on real hardware.

---

## 2. One display frame, end to end

The engine ticks at 10 Hz in a Web Worker and posts frames: typed arrays of drones, the ground
station's tracks and fleet picture, custody links, true vehicles, and the tick's timeline events
(spec §4.3). The display runs at the monitor's rate, so each rendered frame goes through five
steps:

1. **One interpolation.** [`FrameDriver`](../../web/src/scene/frameCache.ts#L72) runs first in the
   render loop. It interpolates the two latest engine frames into
   [`frameCache`](../../web/src/scene/frameCache.ts#L31), buffers allocated once. Positions
   interpolate; codes and identities (activity, track identity, holder) are copied from the newer
   frame, because blending an activity code of 2 and 3 gives 2.5. Under View as Dnn the cache's
   tracks, fleet and links are replaced by that drone's knowledge (§5).
2. **The camera.** The rig writes a `view` object (mode, metres per pixel, azimuth, camera) that the
   DOM overlays read. It is never React state. A map-to-3D switch interpolates two poses with
   [`lerpPoseInto`](../../web/src/scene/cameraMath.ts#L62), which writes into a pose allocated once.
3. **Symbols, links, stalks, tracks.** Each layer reads `frameCache` and rewrites preallocated
   instance buffers. The symbol writer also records where each symbol landed on screen (`marks`),
   which picking and labels use.
4. **Labels.** The label layer turns the marks into label requests and runs the solver (§4).
5. **DOM figures.** HUD and panel figures are sampled at a fixed rate with
   [`useSampled`](../../web/src/ui/useSampled.ts#L7) (4 Hz in the HUD, 2 Hz in the panel), so
   React re-renders a few times a second, never per frame.

Everything a layer draws comes from the same interpolated frame, so a label, its symbol, its link
and the pick radius agree on where an entity is.

---

## 3. Screen-space symbology

**Why screen space.** In a perspective view a 3D model of a drone shrinks with distance until it is
a sub-pixel dot, and on a map zoomed out to 10 km it is invisible. Spec §9 rule 2 fixes the symbol's
pixel size instead: altitude is shown by a stalk and a number, not by size.

**The frames** follow MIL-STD-2525 / APP-6 frame logic, hand-built in
[`SYMBOLS`](../../web/src/scene/symbolGeometry.ts#L134):
- **Affiliation is shape.** Friendly air is an arch (18 × 14 px), unknown ground a quatrefoil
  (16 px), friendly installation a rectangle (16 × 14 px). Vehicles have unknown affiliation, so
  tracks use the unknown frame.
- **State is fill and stroke, never a new shape.** A custodian's frame is filled, a drone handing
  over is dashed, a searcher is hollow. A held track is filled, an unheld one carries an amber
  triangle, and a high-priority one has a double frame.

**How they are drawn.** [`buildSymbolAtlas`](../../web/src/scene/symbolAtlas.ts#L14) rasterizes every
symbol once, at startup, into one texture, one 40 px cell each at 2× resolution. The three colour
channels hold three masks:
- red: the frame, drawn in the instance's tint;
- green: a 2 px halo, drawn in the background colour at 85 %;
- blue: the attention mark, drawn in the attention colour.

One instanced draw call renders every symbol. The trick that keeps them a constant size is in
[`spriteMaterial`](../../web/src/scene/spriteMaterial.ts#L10)'s vertex shader:

```glsl
vec4 clip = projectionMatrix * viewMatrix * vec4(anchor, 1.0);
clip.xy += position.xy * size * 2.0 / uResolution * clip.w;
```

The quad's corner offset is added in clip space and multiplied by `clip.w`, so the perspective
divide cancels it: after the divide the offset is exactly `size` pixels, whatever the depth. The
halo is what keeps a blue frame readable over bright rock; the contrast test checks every symbol
colour against both its halo and the lit terrain (3:1, WCAG 1.4.11).

**What the frame loop does.** [`SymbolWriter`](../../web/src/scene/Symbols.tsx#L43) writes each
symbol's anchor, atlas cell, tint, size and dimming into instanced attributes it allocated once,
and records the symbol's screen position for picking and labels. A frame allocates nothing on this
path.

---

## 4. Label placement: the algorithm and its cost

**The problem.** Up to a few hundred labels (tracks, drones, badges, areas) must sit next to their
symbols without overlapping one another or other symbols, stay put as the camera moves, and give
way by importance: selected > high priority > alerts > the rest (spec §9 rule 4). Optimal label
placement is NP-hard in general, so display systems use greedy placement in priority order.

**The algorithm** ([`solveLabels`](../../web/src/ui/labelSolver.ts#L175)):
1. Index every visible symbol's 20 px box in a grid of 64 px screen buckets.
2. Order labels by falling priority, ties by index, with a stable insertion sort. There are a few
   hundred at most, so insertion sort is cheap and never allocates.
3. For each label, [`place`](../../web/src/ui/labelSolver.ts#L150) tries its previous slot first,
   then eight slots in order: right, left, above and below at 6 px from the symbol, then the same
   four at 24 px, which draw a leader line. The first slot that stays on screen and clears every
   placed label and every symbol except its own, by
   [`isFree`](../../web/src/ui/labelSolver.ts#L117), wins. Its box goes into the buckets.
4. A label of [`COVER_PRIORITY`](../../web/src/ui/labelSolver.ts#L17) (6) or more that found
   nothing tries the slots again ignoring symbols, but never other labels. An alert may cover a
   symbol; it never hides while a place clear of labels exists.
5. Anything still unplaced hides: the lowest priorities first, because they are placed last.

**Why "previous slot first".** Greedy placement is unstable: a small camera move can reorder which
slots are free, and labels would flip sides every frame. Trying last frame's slot first is
hysteresis. A label moves only when its slot stops being free.

**The cost.** Each label tests at most 9 slots, and each test reads only the boxes in the few
buckets the slot touches (two rows, and one to four columns for the widest badge), each holding at
most 48 boxes. The work is therefore bounded by labels × 9 × (buckets touched × 48) box comparisons,
and in practice the buckets are nearly empty. All buffers (`MAX_LABELS = 320`, `MAX_OBSTACLES = 1024`)
are allocated once. Measured at frame level, with the solver running every frame and the full view
on screen, the uncapped frame's p95 was … ms (release note, perf-m1c-uncapped.json).

**What labels say** ([`trackLabel`](../../web/src/ui/labels.ts#L45)): `T12.3` names a track by its
origin drone and sequence, so the name shows its provenance. A second line appears only for an
exception (`unheld`, `stale 17 s`, `HIGH`). Detail follows zoom by metres per pixel
([`tierOf`](../../web/src/ui/labels.ts#L11)):
- far, above 16 m/px: every drone becomes a cluster badge (`6 searching`), and only tracks that
  need the operator keep a label;
- middle, 5 to 16 m/px: searching drones are badged, custodians labelled;
- near, 5 m/px or less: every drone is labelled with its altitude.

Figures change at most twice a second because the text is recomputed every
[`TEXT_REFRESH_MS`](../../web/src/ui/LabelLayer.tsx#L34) = 500 ms.

---

## 5. Lenses as information boundaries

The engine's crate boundary keeps truth out of decisions: `skein-autonomy` cannot see the world, only
a drone's `LocalView` (spec §4.2). M1c carries the same discipline onto the screen. A lens is a
statement about whose knowledge you are looking at, so each lens draws from one source only:

| Lens | Source | Draws | Never draws |
|---|---|---|---|
| Operator picture | The ground station | Its tracks, its fleet picture (heartbeats dead-reckoned to the tick), links resolved against its tracks | Vehicles |
| Truth | The evaluator | Adds a grey ghost at each true vehicle and an error line to the track the evaluator pairs it with | — |
| View as Dnn | One drone | Its own tracks predicted to the display tick, the claims it knows, its coverage, itself | The station's picture, truth, teammates |

The lens governs the stage. The HUD, the panel and the timeline are the operator's instruments and
keep the operator's figures under View as; in Truth the HUD's custody figure becomes the
evaluator's count and says so.

**How View as Dnn stays honest.** The engine's query [`Sim::drone_view`](../../crates/skein-engine/src/query.rs#L60)
reads only that drone's perception, its record's claims and its coverage grid; its test
`a_drones_view_is_its_own_knowledge` checks the tracks are exactly the drone's own. In the browser,
[`loadView`](../../web/src/scene/viewLens.ts#L48) puts that answer into the frame layers' layouts,
and [`advanceView`](../../web/src/scene/viewLens.ts#L73) predicts each track forward by its own
velocity estimate to every display tick. The query runs at 2 Hz, and prediction fills the frames
between. `FrameDriver` then swaps it into the frame cache. Every layer draws the swapped data
unchanged: no layer has lens logic, so none can forget to hide truth.

Two consequences:
- **No teammates.** A drone hears teammates' claims but keeps no teammate positions, so only its
  own claims draw a line. The others still mark their tracks as held.
- **Coverage as luminance.** Its coverage grid is a luminance wash in the terrain shader, 1 within
  5 s of observation and fading to 0 by 120 s
  ([`coverageFreshness`](../../web/src/scene/terrainMaterial.ts#L73)). Luminance, not hue, keeps the
  staleness ramp the one colour ramp.

**Why Picture draws drones where the station believes they are.** Spec §4.3 shows true poses only
in the Truth lens. The station's fleet picture is its last heartbeat from each drone, which arrives
once a second; drawn as received, the fleet would jump every second.
[`write_fleet_picture`](../../crates/skein-engine/src/frame.rs#L146) dead-reckons each entry with the
heartbeat's own velocity, which the station can compute. The test keeps every entry within 5 m of
the drone.

**Why Truth uses the evaluator's pairing.** The vehicle rows carry the operator track the
evaluator counts as holding each vehicle under the custody rule
([`write_vehicles`](../../crates/skein-engine/src/frame.rs#L61)), so the Truth lens and the HUD's
evaluator figure show the pairing the custody metric counts.

---

## 6. Decision records and the "Why?" panel

Spec §6.7 has every `decide()` write a decision record: activity, slot, the last reason for change,
the options weighed with score breakdowns, the claims known and the NIS. The panel renders it.

**The problem M1c fixed.** M1b's bidding skips slots a drone cannot win, which is correct for the
decision but left the record without what the drone passed over. Over Valley Watch (M1), seeds 1–3,
a custodian's record held one option in 45,588 of 45,603 custody rounds, and a search round held a
slot option in 213 of 133,282.

**The fix: explain after deciding.** [`CustodyBrain::explain`](../../crates/skein-autonomy/src/custody.rs#L365)
runs after the round's decision and writes only the record:
- the option chosen: the slot held or handed over, the slot won this round, or the search goal;
- the best slot on another track, from [`best_other_slot`](../../crates/skein-autonomy/src/custody.rs#L332),
  scored with no auction threshold, pruned only against the best score found so far, and reusing
  the bids the round already made;
- the best search cell other than the chosen one.

They are sorted by score, and [`chosen`](../../crates/skein-model/src/view.rs#L208) records which one
the drone carries out. After the fix, 118,399 of 133,282 search rounds hold a slot option and
43,792 of 45,603 custody rounds hold three options. The decision is unchanged, and the committed
metrics prove it: every value except `final_digest` is the same.

**Why `chosen` and not "the top row".** The option carried out is often not the highest score:
- a custodian keeps its slot unless a challenger beats it by the 10 % hysteresis;
- a searcher keeps its goal until a cell scores 1.5× higher.

A panel that marked the top row would misstate the decision exactly when it is most interesting.

**Scores as factors.** A bid is priority × visibility × travel × (1 + continuity), and a search score
is priority × urgency ÷ travel cost × teammate penalty. The panel prints the factors
([`alternativeText`](../../web/src/ui/reasonText.ts#L80)); a slot's printed factors multiply to its
score, which a test checks. A stacked bar would present multiplicative factors as additive shares.

**The reason sentence** ([`reasonText`](../../web/src/ui/reasonText.ts#L19)) has one wording per
record variant, and a test covers every variant in the generated fixture:
- `Outbid by D7: line of sight predicted lost in 14 s; watching until D7 reports` is M1b's
  anticipatory handoff in words.
- `D7 never reported; the handover timed out, so it released the slot and returned to search` is
  pinned by `an_outbid_custodian_gives_up_when_the_new_one_never_reports`.

**Keeping the mirror honest.** The panel is TypeScript and the record is Rust. The contract is
pinned three ways:
- fixtures generated from Rust values, with a test that fails when the committed files are stale;
- strict decoders ([`decodeDroneInfo`](../../web/src/transport/decode.ts#L211)) that throw with the
  field's path;
- a smoke test through the real WASM build.

The Rust fixture generator uses exhaustive `match`es, so a new enum variant does not compile until
it has a sample, and the TypeScript side then fails until it lists the variant.

---

## 7. Operator inputs through the ground station, and determinism under seek

**The inputs.** `AddWatchArea(MissionArea)` draws a priority area; `SetTrackPriority { track, high }`
marks a track high priority, giving it two custody slots (spec §7.5). Both are
`OperatorInput`s, recorded in the session's input log with the tick they apply on.

**The path.**
1. The web app sends the input. The worker checks it with the engine
   ([`OperatorInput::validate`](../../crates/skein-model/src/msg.rs#L111)) before anything else, so a
   refused input never branches the timeline ([`input`](../../web/src/worker/sim.worker.ts#L154)).
2. The engine schedules it for the next tick. In that tick's station step,
   [`StationBrain::decide`](../../crates/skein-autonomy/src/station.rs#L50) applies it to one
   [`MissionIntent`](../../crates/skein-model/src/mission.rs#L200) (watch areas, high-priority tracks,
   a version).
3. [`follow_picture`](../../crates/skein-autonomy/src/station.rs#L101) moves high priority through the
   picture's renames and drops it with the track.
4. If the intent changed, the station raises the version and broadcasts the whole intent as
   [`Payload::Intent`](../../crates/skein-model/src/msg.rs#L83).
5. A drone keeps it only if it came from `GROUND_STATION` with a higher version than its own
   ([`msg.from == GROUND_STATION`](../../crates/skein-autonomy/src/custody.rs#L154)).
6. Its [`priority`](../../crates/skein-autonomy/src/custody.rs#L197) is the highest of the scenario's
   and the operator's areas, raised to at least `high_priority` for a high track, which yields two
   slots through M1b's rule. Its search cells gain the operator's areas
   ([`MissionIntent::search_cells`](../../crates/skein-model/src/mission.rs#L237)).

**Why a message and not a shared mission object.** Spec §4.2 moves all information as messages
through the channel. A mission object every drone reads directly would be a hidden broadcast that
M2's radio model could never delay or drop. Versioned, whole-state broadcasts are also robust:
applying the newest version you have seen is idempotent and order-independent, so duplicates and
reordering are harmless and a stale copy never rolls intent back.

**Pending.** The view shows an input as pending until the event log records the station applying
that input ([`stillPending`](../../web/src/ui/intent.ts#L63)), not for a fixed time: the event's
input must equal the one sent, at or after the tick it was scheduled for. That is one tick of
playback, and the channel does not delay it, since the station applies inputs directly. What M2's
partitions will delay is a later state, "applied at the station, not yet acknowledged by the
drones", which each drone's `intent_version` reports.

**Determinism under seek.** The input log plus the seed fully describe a session:
- **Seek.** The worker restores the latest snapshot (one every 100 ticks) at or before the target
  and re-simulates. Inputs are state like any other: in the station's and brains' intent, in the
  snapshot, in the digest.
- **Branch.** An input issued after seeking back branches the timeline. The recorded future is
  discarded, later snapshots and events are dropped, and the view says so.
- **Proof.** `operator_inputs_resume_identically_from_a_snapshot` shows a restored run equals the
  direct one with both inputs applied, and differs from a run without them, so the check is not
  vacuous. Parity replays both inputs natively and in WASM over full-length Valley Watch and
  Crossing, and removing either input changes the final digest (Task 4's check in the plan).

**The event log is not state.** The timeline's events
([`Sim::display_events`](../../crates/skein-engine/src/sim.rs#L513)) are derived each tick from the
picture's changes and the drones' custody wins. Nothing reads them, so they stay out of snapshots and
digests, and a restored simulation regenerates the same ones. The worker's
[`EventLog`](../../web/src/worker/session.ts#L48) keeps each tick once, however often a seek
re-simulates it, and truncates on a branch.

---

## 8. Readability, measured

Spec §9 lists nine rules. M1c turns each into a check where it can.

**On the tokens, with no browser** (`readability.test.ts`):
- **Colour discipline:** colours are written only in `palette.ts` and `app.css`'s `:root`, and the
  two agree.
- **Contrast** from WCAG 2.x relative luminance: text 4.5:1 on the panel; label text 4.5:1 on its
  pill over the brightest map ground; every symbol colour 3:1 against its halo and the lit terrain;
  the terrain below every symbol in luminance.
- **Lines and type:** every line width at least 1.5 px and written only in `lineWidths.ts`; one
  type family, tabular figures, nothing under 12 px.
- **Symbol geometry:** every frame at least 14 px across, stroked at least 1.5 px, fitting its cell
  with its halo.

**On the app as rendered** (`@readability`, Playwright): 36 reference scenes (four ticks × three
viewports × map, map zoomed 3× and 3D). In each:
- the label boxes the app actually placed are checked pairwise for overlap: … overlaps;
- the label layer reports hidden alerts: … hidden;
- computed font sizes: smallest … px;
- a PNG crop around the most isolated drone counts friendly-blue pixels (at least …), so no zoom
  shrinks a drone to a dot.

A second test zooms to the near tier and counts text changes over 5 s of 16× playback: HUD
figures within 4 Hz, labels within 2 Hz. It requires at least one of each to change, so it cannot
pass vacuously.

**What the checks caught.** The first run of the reference scenes found one hidden alert label in
one scene. That produced the solver's cover fallback (§4) and a unit test; afterwards, 0 in 36.

**The five-second test** (spec §9 validation) is scripted: the earliest tick from 05:00 on with
exactly one unheld track, tick ….
- *How many vehicles are held?* The HUD's custody figure is the largest number on screen.
- *Which one is in trouble?* The unheld track is the only amber object on the stage: amber mark,
  amber label, no link.

The `readability-auditor` agent answers from the screenshot alone; the release note records its
verdicts.

**Performance, measured the same way.** Frame time and interaction response come from a headed
browser on real hardware. Headless Chromium renders in software.
- **Frame time.** With vertical sync, the interval between frames equals the display's refresh
  interval whenever frames keep up, so the probe also runs with vsync off to see the frame's own
  cost: p95 … ms.
- **Interaction response** is timed from the input event to the first paint showing its effect:
  select … ms, lens switch … ms, command … ms, all under 100 ms. The scrub takes … ms (§10).

---

## 9. Numbers to know

| Quantity | Value | Source |
|---|---|---|
| Symbol cell, stroke, halo | 40 px, 2 px, 2 px | `symbolGeometry.ts` |
| Label pool, obstacle capacity, slots | 320, 1,024, 8 (+ previous) | `labelSolver.ts` |
| Label tiers | far > 16 m/px; middle 5–16; near ≤ 5 | `labels.ts` |
| Label priorities | selected 10, high 8, alert 6, held 4, area/station 3, search 2, ghost 1 | `labels.ts` |
| Figure rates | HUD 4 Hz, labels and panel 2 Hz | `Hud.tsx`, `LabelLayer.tsx`, `Panel.tsx` |
| Focus dimming | 40 % over 200 ms (back over 250 ms) | `focus.ts` |
| Reference scenes; overlaps; hidden alerts | 36; …; … | `@readability` |
| Records with a slot option, search rounds, seeds 1–3 | 118,399 of 133,282 (M1b: 213) | `custody_quality` |
| Native tick, Valley Watch (M1) | … µs (M1b: 799.36 µs); +58 % from unpruned alternatives in the plan's measurement | release note; plan, OWNER DECISION 2 |
| WASM tick, Node; slowest 100-tick window | … ms; … ms (budget 3 ms) | `wasm-tick.mjs` |
| Frame p95 uncapped, full view | … ms | perf-m1c-uncapped.json |
| Click to paint: select, lens, command, scrub | … / … / … / … ms | perf-m1c.json |
| Snapshot interval; `SNAPSHOT_FORMAT` | 100 ticks; 4 | `session.ts`; `sim.rs` |
| Valley Watch custody, seeds 1–20 | mean 0.828374652777778 (unchanged from M1b) | `skein check-custody` |

---

## 10. Where it breaks and what comes next

- **Scrub latency.** A scrub restores a snapshot and re-simulates up to 99 ticks: … ms median against
  a 100 ms budget. M1d shows the nearest snapshot at once, then settles on the exact tick, and adds
  look-ahead snapshots so seeking ahead of playback stops re-simulating thousands of ticks.
- **The Picture lens is not purely the station's.** Drone activity and custody links come from the
  drones' own state in every lens. They agree with what the station received on the ideal channel,
  and M2's losses will separate them.
- **Unpruned alternatives cost 58 % more native tick time.** The record is exact at decision time,
  which a query-time recompute could not guarantee. If the budget tightens (500 drones, phones),
  the candidates are scoring the passed-over options every other round, or caching forecasts across
  the round.
- **Greedy labels are not optimal.** They can hide a low-priority label that a global solver would
  fit. Priority order makes that acceptable: what hides is what matters least.
- **No coverage tint in the Picture lens**, because the station keeps no coverage grid.
- **The viewed drone's position is truth in M1** (perfect navigation, spec §6.9). M4's drift makes
  View as Dnn show the drone where it believes it is.

---

## 11. Questions to be able to answer

<details><summary><b>1. Why screen-space symbols instead of 3D models?</b></summary>

A 3D model shrinks with distance and disappears on a zoomed-out map; an operator needs every drone
visible at every zoom. Spec §9 rule 2 fixes the pixel size and shows altitude with a stalk and a
number. The vertex shader adds each corner's offset in clip space multiplied by `clip.w`, so the
perspective divide leaves exactly `size` pixels at any depth.
</details>

<details><summary><b>2. How do you draw hundreds of symbols in one draw call, with a halo and a separate attention colour?</b></summary>

Every symbol is baked once into a texture atlas, and each instance carries its anchor, atlas cell,
tint, size and alpha. The atlas uses its three colour channels as three masks: the frame in red
(drawn in the tint), the halo in green (drawn in the background colour), the attention mark in blue
(drawn amber). The fragment shader mixes them, so one instanced mesh draws everything.
</details>

<details><summary><b>3. Walk through the label solver. Why greedy, why priority order, why try the previous slot first?</b></summary>

Labels go in falling priority. Each tries its previous slot, then eight candidate slots, and takes
the first that stays on screen and clears placed labels and other symbols; a 64 px bucket grid
makes each test local. Optimal placement is NP-hard, and greedy-in-priority guarantees that what
hides is least important. Trying the previous slot first is hysteresis: without it, labels flip
sides as the camera moves.
</details>

<details><summary><b>4. What does the label solver cost per frame, and how do you know it does not allocate?</b></summary>

At most labels × 9 slots × the boxes in the few buckets a slot touches (at most 48 per bucket),
and far fewer in practice. Every buffer is a typed array sized once (320 labels, 1,024
obstacles), and the insertion sort works in place. The frame-level measurement with the full view
is the uncapped p95 in the release note.
</details>

<details><summary><b>5. An alert label has nowhere to go. What happens?</b></summary>

A label of priority 6 or more that finds no slot clear of labels and symbols tries again ignoring
symbols, but never other labels. So an alert may cover a drone's frame but never hides behind
another label. The reference scenes found exactly this case once; the fallback and its unit test
came from that.
</details>

<details><summary><b>6. What is a lens here, and how do you guarantee View as D12 never shows truth?</b></summary>

A lens names whose knowledge is on screen. View as D12 draws only the engine's drone query, which
reads only that drone's perception, claims and coverage (tested against the drone's own track list).
The browser swaps that data into the shared frame cache before any layer draws, so no layer has
lens-specific code that could forget to hide truth. Truth ghosts are drawn only when the lens is
Truth, and the smoke test counts zero ghosts and one drone under View as.
</details>

<details><summary><b>7. Why do drones in the Picture lens sit slightly off their true positions?</b></summary>

Because the Picture lens shows what the ground station knows: each drone's last heartbeat,
dead-reckoned with the heartbeat's velocity. True poses belong to the Truth lens (spec §4.3). The
test keeps the dead-reckoned position within 5 m of the drone.
</details>

<details><summary><b>8. Why record the options a drone passed over, and why compute them every round rather than on request?</b></summary>

"Why did it do that?" needs the alternatives, and M1b's pruned search rarely scored them. Computing
them in the round explains the decision with the knowledge the drone had when it made it; a
query-time recompute would use later knowledge and could contradict the choice. The cost is about
58 % more native tick time, still inside the WASM budget (OWNER DECISION 2 of the plan).
</details>

<details><summary><b>9. Why does the record need a `chosen` index?</b></summary>

Because the option carried out is often not the top score: a custodian keeps its slot through 10 %
hysteresis, and a searcher keeps its goal until another cell scores 1.5× higher. Marking the top row
would misstate the decision exactly when hysteresis is at work.
</details>

<details><summary><b>10. How do you keep the TypeScript types from drifting from the Rust ones?</b></summary>

Three layers:
- Rust writes JSON fixtures from real values, and a test fails if the committed fixtures are stale.
- Exhaustive `match`es make a new variant uncompilable until it has a sample.
- Strict TypeScript decoders reject any shape mismatch with the field's path, and a smoke test
  round-trips a drone view and inputs through the real WASM build.
</details>

<details><summary><b>11. Walk an operator's "high priority" from the click to a second drone arriving.</b></summary>

1. `H` sends `SetTrackPriority`, which the worker validates with the engine and schedules for the
   next tick.
2. The station applies it to its versioned intent (if the track is in its picture), raises the
   version and broadcasts the intent.
3. The next tick every drone keeps the newer version from the station. The track's priority
   becomes at least 2, so it has two slots, and some drone wins the second one through the normal
   auction.
4. The panel showed `Pending…` until the event log recorded the station applying the input.
</details>

<details><summary><b>12. The picture renames a high-priority track. What keeps it high priority?</b></summary>

The station follows its picture's rename log each step: the old identity in the intent is replaced
by the new one, inputs applied first so an input naming a just-renamed track follows it too. When
the picture drops the track, high priority ends. The broadcast intent carries the current identity,
so drones never hold a stale one.
</details>

<details><summary><b>13. Why broadcast the whole intent with a version instead of each change?</b></summary>

Keep-the-newest-version is idempotent and order-independent. Duplicates, reordering and late copies
are harmless, and a drone that missed messages catches up with the next one. Deltas would need
ordered, reliable delivery, which M2's radio will not give.
</details>

<details><summary><b>14. How can an operator input survive seek and replay exactly?</b></summary>

The input log is part of the session, and inputs are simulation state: scheduled for a tick,
applied in step order, held in the station's and brains' intent, snapshotted and digested. A seek
restores a snapshot and re-simulates, which replays the same inputs. Parity checks it natively and
in WASM, and a test shows a restored run equals the direct one and differs from a run without the
inputs.
</details>

<details><summary><b>15. What happens if the operator seeks back and issues a new input?</b></summary>

The timeline branches: the recorded future after the current tick is discarded, including later
inputs, snapshots and events. The event strip truncates to the new horizon, and a notice says the
earlier future was discarded. A refused input is checked before the branch, so it cannot discard
anything.
</details>

<details><summary><b>16. Why are the timeline's events not simulation state?</b></summary>

Nothing in the simulation reads them; they are derived from the picture's changes and custody wins
for display. Keeping them out of the state keeps snapshots and digests smaller, and a restored run
regenerates them identically (tested). The worker's log dedupes re-simulated ticks by its horizon.
</details>

<details><summary><b>17. How is "labels never overlap" tested? What about contrast?</b></summary>

Overlap is computed in a real browser from the boxes of the labels the app placed, in 36 reference
scenes, not from a model of the solver. Contrast is computed from the palette tokens with WCAG
relative luminance: text 4.5:1, symbols 3:1 against halo and terrain. A test also enforces that
colours are written nowhere else, so the tokens are the whole palette.
</details>

<details><summary><b>18. One frame-time run gives the display's refresh interval and another well under a millisecond. Which is right?</b></summary>

Both, measuring different things. With vertical sync, frames wait for the display, so the interval
is the refresh interval (60 Hz here) whenever frames keep up; a p95 at that interval means no frame
missed a refresh. With vsync off, the interval is the frame's own cost. The budget is met; the
uncapped figure shows the margin.
</details>

<details><summary><b>19. What is the weakest part of M1c?</b></summary>

- The scrub misses its 100 ms budget (M1d).
- The Picture lens still takes drone activity and custody links from drone state rather than from
  what the station received, which M2 must fix.
- The unpruned alternatives cost 58 % more native tick time.
</details>

---

## 12. Try it

```bash
# The engine side: records, intent, events, frames and queries
cargo test -p skein-autonomy --test custody --test intent
cargo test -p skein-engine --lib
# What records hold on Valley Watch (M1), seeds 1–3 (reported, not gated)
cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture
# The web side: solver, text, lenses, HUD, contract, readability on tokens
cd web && npx vitest run && cd ..
# The app, and the opt-in browser suites
cd web && npm run wasm && npm run dev
cd web && npm run build && READABILITY=1 npx playwright test --grep @readability
cd web && npm run build && PERF=1 npx playwright test --grep @perf --headed
```

In the app: select a custodian and read its Why?; press `2` for truth and `3` to view as it; press
`W` to draw a watch area and watch searchers re-route; select a track and press `H`.

---

## 13. Further reading

- MIL-STD-2525D, *Joint Military Symbology* (frame shapes by affiliation and dimension).
- Christensen, Marks, Shieber, "An empirical study of algorithms for point-feature label
  placement", *ACM Transactions on Graphics* 14(3), 1995 (greedy and local-search placement).
- W3C, *Web Content Accessibility Guidelines 2.1*, success criteria 1.4.3 and 1.4.11 (contrast).
- web.dev, "RAIL" and "Interaction to Next Paint" (the response budgets of spec §8.2).
- H.-L. Choi, L. Brunet, J. P. How, "Consensus-Based Decentralized Auctions for Robust Task
  Allocation", *IEEE Transactions on Robotics* 25(4), 2009 (the auction whose decisions the panel
  explains).
````

Then check that every code link still points at the symbol it names (a link's text, after its last `::` and without `()`, must appear on the linked line):
```bash
python - <<'EOF'
import pathlib, re, sys
note = pathlib.Path('docs/study/m1c-operator-view.md')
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
Expected: `39 anchors, 0 stale`. If a line moved, correct its `#L` number from `grep -n`.

- [ ] **Step 6: Final checks and commit**

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py
bash tools/parity/parity.sh
bash tools/metrics/summaries.sh --check
./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100 > /dev/null
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80 > /dev/null
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke && cd ..
git add CLAUDE.md docs/roadmap.md docs/releases/m1c.md docs/study/m1c-operator-view.md
git commit -m "docs(release): record M1c measurements, the readability audit, the study note and the roadmap"
```

---


## Next plan: M1d

**M1d "Release"** makes M1 releasable. It gets its own plan after M1c merges; this outline fixes its scope (controller ruling, 2026-09-26), and Task 17 copies it into the roadmap. Deployment and the first public URL remain the owner's decision at the end of M1d.

**Goal.** Every §8.2 budget is measured on the three reference machines and met or recorded as missed. Seeking meets its budget. A cold visitor passes the five-second test. The README, the architecture diagram and the "About the model" panel explain the system, each claim citing a test or a measurement. A Vercel preview configuration exists. The M1 release note checks every §13 exit criterion against its evidence.

**Tasks (about nine):**
1. **Look-ahead and thinned snapshots.** While playing, the worker simulates ahead of the displayed tick and keeps snapshots there, dense near the playhead and thinned with distance. A seek ahead of playback then meets 500 ms (M1c: 5,273.60 ms to tick 4,440; 11,628.80 ms to 10,920). The scrubber shows the nearest snapshot at once and settles on the exact tick (M1c: 149.30 ms median against 100 ms). Evidence: the `@perf` seeks and scrub, and the worker's snapshot memory per session.
2. **Snapshot size.** The 50 coverage grids dominate the 1.1 MB snapshot (M1b release note). M1b measured that run-length encoding saves little, so the candidates are a more compact grid encoding or leaving out state the engine can rebuild. Evidence: `wasm-tick.mjs` `snapshotBytes`, and parity.
3. **The remaining §8.2 probes.** Run `perf.spec.ts` unchanged on a mid-range laptop with integrated graphics and on a phone (the picture renders; the guided opening waits for M3). Add engine state to screen at 1× (frames stamped in the worker, compared at paint), largest contentful paint and layout shift (`PerformanceObserver`), and time to interactive on the laptop.
4. **"About the model" panel.** The §6.9 simplifications, the custody rule and the information boundary, each line citing its test, opened from the HUD in the style of the keys overlay.
5. **README.** A GIF captured by Playwright from a pinned scene, one architecture diagram (engine, worker, frame cache, lenses), and every claim citing a test or a committed measurement.
6. **Vercel preview configuration** (build command, output directory, WASM content type and caching) and a documented local preview command. Nothing is deployed.
7. **The cold-visitor run.** The `cold-visitor` agent visits the local preview URL. Its five-second and three-minute conclusions and every point of confusion are fixed or recorded (spec §13).
8. **Readability re-audit and the open design decisions.** Rerun `readability-auditor` after the fixes. Decide the font (M1c OWNER DECISION 3) and the Picture lens's coverage tint (M1c departure 6).
9. **The M1 release note and study note.** The §13 exit criteria line by line with their evidence, and the budgets on all three machines.

**Inputs from M1c:** `perf.spec.ts` (`openFullView`, `playFrames`, `responseMs`, the uncapped run), the `@readability` and `@capture` suites, `.claude/agents/cold-visitor.md` and `readability-auditor.md`, the overlay pattern in `Overlays.tsx`, the worker's `EventLog` and snapshot map (`session.ts`, `sim.worker.ts`).

**Owner gates:** the first public URL; the Valley Watch threshold if still open (M1c OWNER DECISION 1); the font asset if the cold visitor's run calls for it.

## Self-review

**Spec coverage.**

| Requirement | Where |
|---|---|
| §7.1 screen: HUD, stage, panel, timeline | Tasks 8 (layout), 9, 12, 14 |
| §7.2 terrain, map and 3D with a transition, 2525 frames, stalks and altitude, the footprint, ellipses and the ramp, links during make-before-break | Tasks 8, 9, 10, 11 (altitude at the near tier), 12 (footprint); M0/M1a ellipses and M1b links restyled in Tasks 8 and 10 |
| §7.3 the three lenses | Task 13 (engine support in Task 6) |
| §7.4 drone "Why?", track inspection, focus and context | Tasks 3, 12 |
| §7.5 play/pause, rates, scrubbing, event ticks, next event, both inputs through the station | Tasks 4, 5, 7, 14, 15 |
| §7.6 clock, fleet status, custody summary, message rate | Task 14 |
| §9 rules 1–9 and the validation | Tasks 8 (1, 7, 9 on tokens), 10 (2), 9 (3), 11 and 16 (4, 5), 12 (6), 14 and 16 (7: rates), 17 (auditor, rule 8 by review, five-second test) |
| §11 review agents | Task 1 |
| §8.2 budgets | Task 16 (desktop frame time, interaction response), Task 17 (the rest measured, the gaps named); M1d for laptop, phone, engine state to screen, LCP and CLS |
| Carried items from M1b | The carried-forward table; identity collisions and transit-aware positioning moved by controller ruling |

**The M1b lessons.**
- *Anchors.* Every edit in this document was applied mechanically, task by task, to `069b334`, and each task's tree compared with the prototype's, file for file (the edits-only replay; generated files from their commands). Every anchor matched exactly once where it is used. Insertions show their blank lines, so applying a block as written reproduces the file.
- *Red steps.* Every failing command stands alone with the failure it prints. The only tests that pass as soon as they are written are Task 2's two handover pins, which pin existing behaviour, and the plan says so.
- *Vacuous or rule-recomputing tests.* `operator_inputs_resume_identically_from_a_snapshot` also checks the inputs changed the run. The rate test requires a HUD figure and a label to change. The HUD's figures are pure functions tested on hand-built frames with known answers, not recomputed by the test. The parity inputs are shown to matter (Task 4's digest check).
- *Duplicated logic.* The TypeScript mirror is pinned by generated fixtures rather than restated. The M1b search loop's slot-scoring moved into `reachable` and `cheapest_slot`, shared by bidding and the record. The label solver's two passes share `place`.
- *Comments and numbers.* Every number in the notes has a command in Task 16's or Task 17's Step 1, or in Tasks 3 and 4. Timings are marked as varying between runs. Values are truncated.
- *Unqualified claims.* Claims are scoped to what the evidence shows: "36 reference scenes", "over 3,000 ticks of Crossing", "within 5 m after 35 ticks".
- *The TypeScript mirror.* Task 7 (fixtures, strict decoders, a WASM round trip in the smoke suite).
- *Screenshots.* Every UI task (8–15) captures to `web/captures/m1c/` and lists what each screenshot must show.

**Placeholder scan.** The only slots left to fill are in Task 17's release-note template (`…` and `<…>`, filled from measurements the task makes) and the study note's commit hash and measured timings. No step says "similar to" or "add error handling": every code block is the prototype's code.

**Type consistency.** Names used across tasks match their definitions:
- `MissionIntent`, `Payload::Intent`, `OperatorInput::{AddWatchArea, SetTrackPriority}` and `validate` (Tasks 4, 7);
- `DecisionRecord::chosen` (Tasks 3, 7, 12); `EventKind`'s kinds (Tasks 5, 7, 14);
- `DroneView` and `write_coverage_ages` (Tasks 6, 7, 13); `VEHICLE`, `TRACK.high` and `FLEET` (Tasks 6, 10, 13, 14);
- `frameCache`, `marks`, `focus` and `view` (Tasks 9–16); `selection`, `lens`, `pending` and `RATES` in the store (Tasks 10–15).

The contract fixtures make a mismatch between Rust and TypeScript fail a test.

**Known gaps, stated in the plan.**
- The scrub response misses 100 ms (OWNER DECISION 4).
- The Picture lens takes drone activity and custody links from drone state.
- There is no coverage tint in the Picture lens.
- Several design-direction details are not built (departure 7).
- The laptop, phone, engine-state-to-screen, LCP and CLS probes belong to M1d.
