# M1.5b Lists and Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal.** "Find any track or drone, fly to it, and read its card" (design §8). M1.5b fills M1.5a's frame
with the operator's entities:
- one engine step, first and reviewed on its own: station track numbers (`T039`), each track's last
  measured position, and its last 60 s at 1 Hz;
- the Tracks, Drones and Areas lists, with search, hover and fly-to;
- the card inspector: summary, facts, sections and an action bar;
- trails, the smoothed footprint, and event jumps that select, label and pulse what they name;
- the camera's instruments M1.5a moved here: zoom buttons, the off-screen chevron, `F`.

**Architecture.**
- **The engine** (Task 1). `skein_autonomy::ledger::PictureLedger` lives in `StationBrain` and is
  written as the last line of `decide`, from the picture and its renames only. It holds the
  numbers, the last measured positions, the trails, and the latest step's merges and drops. It sits
  in `SimState`, so the digest changes once, snapshots step to format 6, and seek and parity cover
  it. The frame gains a number column and a trail layer; track events carry numbers.
- **Names** (Task 2). A number is the operator's only track name. A drone's own identity reads
  `D12·#26` and never takes a `T`.
- **The camera** (Task 3). One module-level `flight` in `CameraRig.tsx` takes every requested move:
  fly to the selection, a point or a box, fit, or zoom. It runs at most 400 ms, eased out, and
  re-reads a moving goal every frame. It centres in the visible stage, less the fit's inset. A pan
  stops it. It asks for its frames through Task 8b's render on demand (`requestFrame`, `view.moving`).
- **Lists** (Tasks 4–5) are pure functions of the display frame (`frameCache`), which the
  FrameDriver already fills by lens. So Picture, Truth and View as drive the lists with no new
  boundary code, and the M1c poison tests extend to them. The rows are sampled at 1 Hz.
- **Cards** (Tasks 6–7) run header, summary, facts, sections and actions. Their summaries are pure
  templates over the decision record, the track layer and the event log.
- **Scene layers** (Tasks 8–10): `Trails.tsx`; the footprint's marching squares and Chaikin; a
  pulse in `Symbols`.

**Tech stack.** Rust 1.93 (edition 2024), wasm-bindgen; React 19, three 0.185, @react-three/fiber 9,
zustand 5, Vite 8, Vitest 4, Playwright 1.61, `@axe-core/playwright` 4.13.0. **No new package.**

**Spec.**
- [Design](../specs/2026-09-29-m1-5-c2-frame-design.md) ("design §n"): §3.2, §4.2, §4.5–§4.8,
  §4.12, §5, §8, Appendix A and B.
- [Build notes](../specs/2026-09-29-m1-5-c2-frame-build-notes.md) ("notes §n"): §2, §4, §4.1, §7,
  §9, §10 and §12.
- [Main spec](../specs/2026-09-24-skein-design.md) ("main §n"), and the
  [M1.5a plan](2026-09-29-m1-5a-canvas-and-chrome.md) with its ledger, whose final state this plan
  builds on (Tasks 1–10 and 8b).

**North-star check (OD6).** Moment 1, "held at a glance". M1.5b puts every entity one search and
one click away, and names each track as the operator would. It resolves cold visitor #2 (station
numbers) and #7 (jumps that label and pulse). It adds no autonomy: the engine change is bookkeeping,
and a test proves it (Task 1).

## Global Constraints

- **Repository.** `C:\Users\kasel\source\repos\skein`, branch `m1-5-frame`, from M1.5a complete at
  `7e1f87f` (PR #6); Git Bash, LF line endings.
- **Determinism** (`CLAUDE.md`). The ledger holds integer counters, copies and one `f64 → f32`
  conversion: `BTreeMap` only, no float `%` (`tick.is_multiple_of(10)`), no clock, no I/O.
  `skein-autonomy` depends only on `skein-model` (`python tools/check_boundary.py`).
- **The one digest change.** Task 1, Part A regenerates `docs/metrics/*.json`, changing only
  `final_digest`. Every later commit passes `bash tools/metrics/summaries.sh --check` with nothing
  regenerated; if a summary changes, stop and report.
- **`SNAPSHOT_FORMAT` becomes 6.** OD14 builds M2a's engine on `m2a-engine` meanwhile: if it merges
  first with its own bump, M1.5b takes the next number and regenerates the summaries at the merge.
  No test names the number: each expectation is built from `SNAPSHOT_FORMAT` (H2). The doc comment's
  list, Task 11's "(6 after M1.5)" and the release note are re-numbered at that merge.
- **The frame contract** (notes §2.3): `TRACK_STRIDE` 13 → 14 (`number` at 13; 0 = none);
  `TRAIL_STRIDE` 121 (`number, e0, n0, …, e59, n59`, newest first, NaN for none); `TRAIL_SAMPLES`
  60; `TRAIL_PERIOD_TICKS` 10.
- **Names** (F38): `T` and at least three digits (`T007`, `T039`, `T1204`) in Plex Mono; a node's own
  identity `D12·#26` (the station's `GS·#5`); the fused identity only as the Origin fact,
  `origin D12 · #26`.
- **Motion** (design §4.12, F33): `FLY_MS = 400`, eased out; `PULSE_MS = 600` (moved into
  `ui/rates.ts`); reduced motion cuts every fly and holds each pulse still.
- **Render on demand** (Task 8b, landed: `scene/pace.ts`, `demand.ts`, `RenderPacer.tsx`). The canvas
  draws for a store change `drawnChange` counts, and keeps drawing while
  `keepRendering(s, view.moving, frameCache.at)` holds.
  - A fly keeps it drawing through `view.moving = tr.running || flying()` (Task 3); a pulse through
    `PaceState.named` (Task 10).
  - A change the store does not make asks with `requestFrame()` (`scene/demand.ts`): a fly asked
    while paused, the chevron moving along its edge.
  - Every new store value is classed in the task that adds it (H3): **drawn** (`DRAWN`, `pace.test.ts`)
    `trails`, `hover`, `named`; **quiet** (`QUIET_KEYS`, `pace.ts`) `listPanel` (its visible-stage
    change asks for a frame through `publishStage`), `listQuery`, `factorsOpen`, `returnTo` and
    `selectSeq`. `pace.test.ts` now holds two tripwires besides: every property `SkeinState`
    declares must be classed (it reads the interface's source, so each new action is declared as a
    method, `closeCard(): void;`, which it skips), and no scene file or `LabelLayer.tsx` may name a
    quiet key (a source scan). The five quiet keys are read only in `ui/` components the scan leaves
    out: the list, the cards, the chevron and `keys.ts`.
  - The furniture: the labels read it on every figures refresh (`readsFurniture`, 8b review C1), and
    `watchChrome` (`layout.ts`) asks a frame when a `[data-chrome]` piece comes, goes or resizes. A
    piece that moves with no store change asks its own, as `Overlays.tsx` and `DrawTool.tsx` do
    (`requestFrame()`): the chevron (Task 3). Pieces stay within `MAX_CHROME` (16): 11 today, 13 with
    the zoom pair and the chevron.
  - Tests read frame-bound state only after frames settle: `framesSettled(page)` (Task 2: the
    capture spec's `still`, with a frame-gap guard), or an `expect.poll` with `{ timeout: 20_000 }`;
    never a one-shot read, never expect's default 5 s (H8). A click on a mark in a scene that can
    move retries under `toPass` (the 8b C1 test's pattern).
- **Lists** (design §4.8; notes §4.1): 272 px; a 40 px header (12 px uppercase title and count), a
  32 px search, sticky 24 px group heads, 28 px rows; `LIST_HZ = 1`; `ATTENTION_S = 10`.
- **Cards** (design §4.7): 320 px, 12 px padding, 16 px between sections; a `--panel-raised` header
  band with the ID in Plex Mono 15/20; two columns of facts (12/16 label over 13/18 value), each
  `data-fact`; a filled button (`--intent`, `--bg` text) only sends an operator input, every other
  is quiet in `--control`.
- **Layout.** M1.5a's table stands, with the list open by default: the visible stage is 1280 · 960
  (list · list and card) at 1600 × 900, and 1046 · 998 at 1366 × 768 and 1366 × 630 (the card takes
  the slot).
- **Readability** (main §9): colours only in `palette.ts` and `:root`; line widths only in
  `lineWidths.ts` (new: `LINE_PX.trail = 1.5`); text only in the Plex lists' characters; a new
  `--friendly` selector joins `FRIENDLY_SELECTORS` only where it means friendly.
  - M1.5a's reference scenes (5 viewports, 75 scenes) gate labels `outside` the visible stage and
    `underChrome` at 0. `labelsOutside(page)` (`e2e/frame.ts`) returns both kinds (`… outside`,
    `… under the furniture`), so every label check in this plan counts both gates.
  - Watch item: the fewest friendly-coloured pixels round a drone fell from 57 (M1d) to 47 in M1.5a,
    against the floor of 40 (`MIN_FRIENDLY_PX`). Task 8 measures it with trails on, and stops below 40.
- **CI** (the M1.5a ledger's H1; H6). The new smoke tests are notes §9's five, each one page load,
  which later tasks extend rather than add to: **cards** (Task 2, then 6, 7, 9), **lists and
  instruments** (Task 3, then 4, 5), **trails after a seek** (8), **jumps** (10), **the laptop** (7).
  - Each calls `test.setTimeout(ciTimeout(LOCAL_MS))`, `ciTimeout` (Task 2) being
    `max(60_000, ceil(local × 5.5 × 1.6))`, with a one-line comment. The plan's figures are
    estimates marked `(est.)`; the task that extends a test re-times it, the slowest of three local
    runs.
  - M1.5a's Task 10 sharded CI: `--project=chromium --fully-parallel --shard=i/2 --workers=1` on two
    runners, then `--project=after --no-deps --workers=1` on the second. Its 57 tests took 5.6 min on
    one worker locally, estimated at 14.8 and 15.5 min per shard on CI. `--fully-parallel` splits
    test by test, so each new test stands alone. Task 12 keeps each shard under about 20 min, and adds
    a third shard if not.
  - Self-clearing UI is read through `holdNotices`; `expect.poll` replaces every sleep; live
    regions mount empty.
- **Code.** Anchors are exact and occur once; if a review has since moved one, apply the stated
  intent. Before each commit: `cd web && npm run lint && npm run typecheck`, or `cargo fmt --all &&
  cargo clippy --workspace --all-targets -- -D warnings`. No file name may differ only in case from a
  sibling (TS1149): `trailMath.ts` beside `Trails.tsx`.
- **Captures:** `cd web && npm run build && CAPTURE=1 npx playwright test e2e/capture-m1-5.spec.ts`,
  into `web/captures/m1-5/`, under design §8's names (`b-track-card`, `b-drone-card-factors`,
  `b-trails-4x`, `b-footprint`, `b-jump`, `b-search`).
- **Parallel work.** Check the load before a timing or a capture (`docs/perf/m1/measurements.md`);
  never stop a process you did not start.
- **Commits.** Conventional, staged by file name, no trailers.

## Review Focus

Each item is pinned by a test in its owning task.
1. **The digest changes once, behaviour not at all:** a ledger a decision reads, or one that differs
   between native and WASM or after a restore. Task 1: `the_ledger_is_bookkeeping_only`, parity with
   resume, the summaries' diff (only `final_digest`), and the format-5 refusal.
2. **Numbering through renames, merges and drops.** Task 1: the ledger's unit tests, the proptest
   `numbers_name_the_picture_one_to_one_and_never_return`, and
   `display_events_carry_the_station_numbers`.
3. **The trail layer's contract:** sent on snap frames and on a new tick, matched by number never by
   row, equal after a seek and after playing, broken at a merge. Task 1: `trailDue`, the store's
   copy; Task 8: `trailSegmentsInto`, `mergeBreaks`, and the smoke test `trails survive seeks`.
4. **The information boundary on screen:** under View as, lists and trails read the drone's query
   alone; under Picture, poisoned truth changes no row. Task 5: the poison tests in
   `viewLens.test.ts`; Task 8: View as draws no trail.
5. **Camera moves under render-on-demand:** a paused scene must finish a fly and a pulse
   (`view.moving`, `PaceState.named`); a hand on the map stops a fly; the selection ends in sight;
   every new store key is classed. Task 3: `stageTarget`, `flightScale` and the lists-and-instruments
   smoke test; Task 10: `pace.test.ts`'s pulse case and the jump test; Tasks 1, 3, 4, 6, 7 and 10:
   the tripwire test in `pace.test.ts`.
6. **Keys and focus:** `/` and `F` bound once; Esc backs out through the keys list, a drawing, the
   search, the selection; ↑/↓ only while a list, the rail or a slot card is focused; focus returns
   to the row. Task 4: `keys.test.ts`; Task 7: the laptop smoke test.
7. **Labels with new furniture:** inside the visible stage and clear of the chevron and the zoom
   buttons (both gates, `outside` and `underChrome`), the chevron's moves asking a frame; a jump's
   forced labels never overlap. Task 3: `labelsOutside`, polled, with the chevron shown; Task 10;
   Task 12's readability suite, whose 75 reference scenes gate both at 0.

## How this plan resolves the spec's open points

- **R1. F39: the records live in `StationBrain`,** as the notes' writer prefers, in a module of
  their own (`ledger.rs`) so the reviewer sees their whole surface. `update` is the only writer,
  called last in `decide`; `clear_ledger` is a `#[doc(hidden)]` test hook.
- **R2. The ledger also keeps the latest step's merges (`retired`) and drops (`dropped`, each with
  its last measured position).** M1.5c's `TrackDropped.last_measured` and duplicate rule then need
  no state change, so the digest changes exactly once in M1.5 (notes §2.2).
- **R3. Track events carry their numbers from M1.5b:** `TrackConfirmed.number`,
  `TrackDropped.number`, `TrackRenamed.number` and `.retired`, and `Custody.number` (an `Option`).
  Every track on screen is named by number now (F38), and trails break at merges. The transition
  events, `last_measured` and `neighbor` stay M1.5c's. Events are outside the digest.
- **R4. The drone query gains `numbers`:** each of the drone's own tracks that links to an operator
  track (`operator_track_for`, the custody links' rule), with its number. WHY then names `T039`, or
  `D12·#26` for a track with none. `ViewConfig` gains `forecast_s` (`custody.horizon_s`), so "of
  the next 20 s" restates no engine default.
- **R5. `Frame.trail?: TrailLayer` (`{ tick, rows, data }`) stands for notes §2.3's `trailTick`
  and `trailRows`.** Absent means `trailRows` −1. Being optional, it leaves the unit tests' eleven
  frame literals alone.
- **R6. Selection stays by identity,** following renames as today (`followRenames`); the number is
  display, read from the frame.
- **R7. The Tracks list's groups follow the landed state** (the alert derivation is M1.5c's).
  - **Needs attention:** unheld with a number at least `ATTENTION_S` old, short of its slots, or
    unmeasured for at least `ATTENTION_S`.
  - **Not yet held:** unheld, with a number younger than `ATTENTION_S` (by the log's first event
    naming it). **Held:** the rest.
  - Rows read `unheld`, `1 of 2 · D37` and `stale 12 s`, stale from `FRESH_S` as the label reads.
    Stale and unheld join Needs attention after `ATTENTION_S`; short joins at once, having no
    duration until M1.5c (L16). M1.5c swaps in its entries, adds the losses, and gives `unheld` its
    duration from `CustodyShort`.
- **R8. Hover draws a ring in `--control`,** the focus-ring token (`COLORS.control`), never the
  selection's white.
- **R9. Fly-to (F35).** The goal is re-read every frame, so a fly ends on a moving entity. A drone
  left to a badge (the far tier) is flown to at `MID_TIER_MPP = 12`, the middle tier. The centre is
  the visible stage less `FIT_INSET`. The controls' `start` event stops a fly. Zoom steps by
  `ZOOM_STEP = 2` about that centre. Area rows fly to fit the area; areas are not selectable.
- **R10. A selection off the visible stage when it is made is flown to, once:** a map click its
  opening card covers (M1.5a's Minor 3), a jump, the HUD's unheld cycle. The chevron counts real
  selections (`selectSeq`, bumped by `select` alone, so a rename never flies), and skips the fly
  while one runs (M10). Afterwards it only points. Closing a card (`closeCard`: its close or back
  control, or Esc) returns focus to its list row, else the rail; a plain deselect moves no focus
  (M1.5a's Minor 4; M11).
- **R11. CD2 (owner decision, 2026-09-30): the compass and the scale bar fade to 40 % over a symbol**
  (`data-yield`, opacity 0.4 = `DIM`); the zoom buttons and the chevron never fade.
- **R12. Lenses in the lists (F37).** Truth adds an evaluator column (`V4` or `—`) and a **Not in
  the picture** group whose rows fly to the ghost. View as lists the drone's own tracks in one group,
  `Known to Dnn`, named `D12·#28`; Drones the viewed drone alone; Areas its own copy of the intent.
- **R13. Event jumps (F34).** A jump selects a detection's track, a handoff's track (or its winning
  drone when the track has no number), or a priority input's track. A drop or an area input selects
  nothing: M1.5c's lost mark and order cards take those. A handoff's two drones pulse once
  (`PULSE_MS`, a friendly ring), and are labelled at `PRIORITY.high` at every tier until the notice
  clears (`NOTICE_MS`): the store's `showJump(null)` clears `named` with it, so `holdNotices` holds
  both (H7).
- **R14. Show factors is per entity type for the session** (`factorsOpen: { drone: boolean }`).
- **R15. The footprint:** marching squares on the cell mask (iso 0.5 on the cell-centre lattice),
  then two Chaikin passes, in `--selection` premixed at 60 %; the cell union filled at 8 %
  `--selection`; the field of regard solid at 40 %, told apart from the outline (L15; M1.5d's review
  may retune it). No part takes a hue.
- **R16. The notes' "summaries unchanged but `final_digest`" test** is two checks: the engine test
  `the_ledger_is_bookkeeping_only` (every state field but the ledger, tick by tick), and Part A's
  `git diff` over the six regenerated summaries. A Rust test against pre-change values would need
  those values committed twice.
- **R17. The amendments** M1.5b owns are Task 11's, which lists the later slices' too. Main §9
  rule 8 reads "an operator-requested camera move, or one that brings a new selection into sight,
  of at most 400 ms", R10's fly included (M15).
- **R18. Card density** (notes §9 item 9) is read over the facts grid's height: over the whole card
  it would count the sections, which no layout of the facts could pass (L21).
- **R19. Words the pre-flight corrected.** The drone summary says what `visibility` is, a
  range-weighted view: "It expects to see it about 72 % of the next 20 s, weighted by range"
  (design §4.7's sample sentence changes for accuracy; M5). A card's IDENTITY section lists merges;
  a plain rename reads "identity changed (see Origin)", so the fused identity stays the Origin
  fact's alone (M6). Under View as the drone card names its tracks by its own identities, never a
  station number (M16).

## File structure

| File | Responsibility | Task |
|---|---|---|
| `crates/skein-autonomy/src/ledger.rs` (new), `station.rs`, `lib.rs` | Numbers, last measured positions, trails | 1 |
| `crates/skein-engine/src/{sim.rs,frame.rs,query.rs}`, `crates/skein-wasm/src/lib.rs`, `crates/skein-cli/src/fixtures.rs` | Snapshot 6, the number column, the trail layer, numbered events, the query's names | 1 |
| `docs/metrics/*.json`, `web/src/transport/fixtures/*`, `tools/perf/wasm-tick.mjs` | Regenerated; peak tracks and trail bytes | 1 |
| `web/src/transport/{frame.ts,types.ts,decode.ts}`, `web/src/worker/sim.worker.ts`, `web/src/state/store.ts`, `state/selection.ts` (new) | The web contract; the store's trails, list, hover, factors, focus return, named | 1, 3, 4, 6, 7, 10 |
| `web/src/scene/{pace.ts,pace.test.ts}` | Each new store key classed; a pulse keeps the canvas drawing | 1, 3, 4, 6, 7, 10 |
| `web/src/ui/trackNames.ts` (new), `labels.ts`, `LabelLayer.tsx`, `reasonText.ts`, `timelineMath.ts`, `trackHistory.ts`, `refusal.ts`, `scene/marks.ts`, `scene/symbolWriter.ts` | Numbers on screen | 2, 10 |
| `web/src/scene/flight.ts` (new), `scene/CameraRig.tsx`, `ui/furniture.ts` (new), `ui/OffscreenChevron.tsx` (new), `ui/StageChrome.tsx`, `ui/keys.ts` | Fly-to, fit, zoom, the chevron, the yielding compass | 3 |
| `web/src/ui/{lists.ts,search.ts,ListPanel.tsx,SymbolGlyph.tsx}` (new), `ToolRail.tsx`, `App.tsx`, `scene/Symbols.tsx` | The list rail, the three panels, hover | 4, 5 |
| `web/src/ui/{cardText.ts,Card.tsx}` (new), `DronePanel.tsx`, `TrackPanel.tsx`, `Panel.tsx`, `trackSnapshot.ts` | The cards and the laptop's turn-taking | 6, 7 |
| `web/src/scene/{trailMath.ts,Trails.tsx}` (new), `lineWidths.ts` | Trails | 8 |
| `web/src/scene/footprintOutline.ts` (new), `Footprint.tsx` | The smoothed footprint | 9 |
| `web/src/ui/Timeline.tsx`, `timelineMath.ts`, `scene/Symbols.tsx`, `ui/LabelLayer.tsx` | Jumps that select, label and pulse | 10 |
| `web/src/ui/{icons.tsx,app.css}`, `web/src/main.tsx` | Icons, styles, test hooks | 2–10 |
| `web/e2e/{frame.ts,smoke.spec.ts,capture-m1-5.spec.ts,readability.spec.ts,a11y.spec.ts}` | Tests and captures | 2–12 |
| `docs/specs/{2026-09-24-skein-design.md,2026-09-28-m2-contested-design.md,2026-09-29-m1-5-c2-frame-design.md}` | The amendments M1.5b owns | 11 |
| `docs/releases/m1-5b.md`, `docs/perf/m1-5/{b-desktop.json,b-measurements.md}`, `docs/roadmap.md` | Close-out | 12 |

---

### Task 1: The engine step: station numbers, last measured positions, trails and the frame contract

The one engine change of M1.5 (notes §2), in two commits: the state (Part A), then the contract
(Part B). It is reviewed as one step by a fresh `autonomy-reviewer`, since it touches the station's
state.

**Files:**
- Create: `crates/skein-autonomy/src/ledger.rs`.
- Modify:
  - Rust: `crates/skein-autonomy/src/{lib.rs,station.rs}`; `crates/skein-engine/src/{sim.rs,frame.rs,query.rs}`;
    `crates/skein-wasm/src/lib.rs`; `crates/skein-cli/src/fixtures.rs`;
  - regenerated: `docs/metrics/*.json` and `web/src/transport/fixtures/*`;
  - `tools/perf/wasm-tick.mjs`;
  - web: `web/src/transport/{frame.ts,types.ts,decode.ts,frame.test.ts,contract.test.ts}`,
    `web/src/worker/{sim.worker.ts,fakeEngine.ts}`, `web/src/state/{store.ts,store.test.ts}`,
    `web/src/scene/{viewLens.ts,viewLens.test.ts,pace.test.ts}`, `web/e2e/smoke.spec.ts`, and every
    unit test that builds a 13-float track or a track event (typecheck lists them).

**Interfaces:**
- Consumes: `StationBrain::decide`, `Perception::{tracks, renames}`, `Sim::{display_events,
  operator_track_for, write_operator_tracks, drone_info, view_config}`.
- Produces:
  - Rust:
    - `skein_autonomy::ledger::{PictureLedger, LastMeasured, Dropped, TRAIL_SAMPLES, TRAIL_PERIOD_TICKS}`;
    - `StationBrain::{ledger, clear_ledger}`;
    - `frame::{TRACK_STRIDE = 14, TRAIL_STRIDE}`, and `Sim::{write_trails, trail_tick}`;
    - `EventKind`'s numbers (R3), `sim::TrackNumber`, `DroneInfo.numbers` and
      `ViewConfig.forecast_s`;
    - `WasmSim::{trails, trailTick}`.
  - TS:
    - `TRACK.number`, `TRAIL_STRIDE`, `TRAIL_SAMPLES`, `TrailLayer`, `Frame.trail?` and
      `trailDue`;
    - `SimEventKind`'s numbers, `DroneInfo.numbers` and `ViewConfig.forecast_s`;
    - the store's `trails: TrailLayer | null`.

#### Part A: the state

- [ ] **Step 1: Measure the baseline, before any edit**

```bash
bash tools/parity/parity.sh && node tools/perf/wasm-tick.mjs scenarios/valley-watch.json
```
Keep `snapshotBytes` and `meanTickMs` for the release note.

- [ ] **Step 2: Write the failing ledger tests**

Add `pub mod ledger;` to `crates/skein-autonomy/src/lib.rs`, after `pub mod forecast;`. Create
`crates/skein-autonomy/src/ledger.rs`, holding only its doc comment (Step 4's) and this test module:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::track::kf::Estimate;
    use proptest::prelude::*;
    use skein_model::linalg;
    use std::collections::BTreeSet;

    fn id(origin: u32, seq: u32) -> TrackId {
        TrackId { origin, seq }
    }

    /// A confirmed track at (e, n), last measured at `meas`.
    fn at(id: TrackId, e: f64, n: f64, meas: u64) -> Track {
        let est = Estimate { x: [e, n, 0.0, 0.0], p: linalg::diag([16.0, 16.0, 9.0, 9.0]) };
        Track::confirmed(id, est, meas)
    }

    #[test]
    fn numbers_start_at_one_follow_renames_and_are_never_reused() {
        let mut l = PictureLedger::default();
        l.update(1, &[at(id(3, 1), 0.0, 0.0, 1), at(id(5, 2), 0.0, 0.0, 1)], &[]);
        assert_eq!((l.number(id(3, 1)), l.number(id(5, 2))), (Some(1), Some(2)), "identity order");
        // A rename carries the number.
        l.update(2, &[at(id(2, 9), 0.0, 0.0, 2), at(id(5, 2), 0.0, 0.0, 1)], &[(id(3, 1), id(2, 9))]);
        assert_eq!((l.number(id(2, 9)), l.number(id(3, 1))), (Some(1), None));
        assert_eq!(l.retired(), &[None]);
        // A drop retires it, and reports it.
        l.update(3, &[at(id(2, 9), 0.0, 0.0, 2)], &[]);
        assert_eq!(l.dropped().iter().map(|d| (d.id, d.number)).collect::<Vec<_>>(), [(id(5, 2), 2)]);
        assert!(l.trail(2).is_empty() && l.last_measured(2).is_none(), "a drop discards the records");
        // The same identity adopted again is a new track, with a new number.
        l.update(4, &[at(id(2, 9), 0.0, 0.0, 2), at(id(5, 2), 0.0, 0.0, 4)], &[]);
        assert_eq!(l.number(id(5, 2)), Some(3));
        assert!(l.dropped().is_empty() && l.retired().is_empty());
    }

    #[test]
    fn a_merge_keeps_the_smaller_number_its_own_trail_and_the_later_measurement() {
        let (a, b) = (id(4, 0), id(9, 1));
        let mut l = PictureLedger::default();
        // a (number 1) is last measured at tick 15; b (number 2) until tick 20.
        for t in 1..=20 {
            l.update(t, &[at(a, t as f64, 0.0, t.min(15)), at(b, 0.0, t as f64, t)], &[]);
        }
        let own = l.trail(1).to_vec();
        assert_eq!(own, [[20.0, 0.0], [10.0, 0.0]]);
        // Tick 21: a merges into b's identity, with no new measurement in that step.
        l.update(21, &[at(b, 1.0, 1.0, 20)], &[(a, b)]);
        assert_eq!((l.number(b), l.retired()), (Some(1), &[Some(2)][..]));
        assert_eq!(l.trail(1), &own[..], "the kept number keeps its own history");
        assert!(l.trail(2).is_empty() && l.last_measured(2).is_none(), "the retired number's records go");
        assert_eq!(l.last_measured(1), Some(LastMeasured { e: 0.0, n: 20.0, tick: 20 }), "the later of the two");
    }

    #[test]
    fn the_trail_keeps_sixty_whole_seconds_newest_first() {
        let mut l = PictureLedger::default();
        for t in 1..=705 {
            l.update(t, &[at(id(1, 1), t as f64, 0.0, t)], &[]);
        }
        let trail = l.trail(1);
        assert_eq!((l.trail_tick(), trail.len()), (700, TRAIL_SAMPLES));
        assert_eq!((trail[0], trail[TRAIL_SAMPLES - 1]), ([700.0, 0.0], [110.0, 0.0]));
    }

    #[test]
    fn the_last_measured_position_moves_only_with_a_measurement() {
        let mut l = PictureLedger::default();
        l.update(5, &[at(id(1, 1), 100.0, 0.0, 5)], &[]);
        // Coasting: the estimate moves on, the measurement tick does not.
        l.update(6, &[at(id(1, 1), 110.0, 0.0, 5)], &[]);
        assert_eq!(l.last_measured(1), Some(LastMeasured { e: 100.0, n: 0.0, tick: 5 }));
        l.update(7, &[at(id(1, 1), 120.0, 0.0, 7)], &[]);
        assert_eq!(l.last_measured(1), Some(LastMeasured { e: 120.0, n: 0.0, tick: 7 }));
        l.update(8, &[], &[]);
        assert_eq!(l.dropped()[0].last, LastMeasured { e: 120.0, n: 0.0, tick: 7 });
    }

    proptest! {
        #[test]
        fn numbers_name_the_picture_one_to_one_and_never_return(
            steps in prop::collection::vec(prop::collection::btree_set(0u32..12, 0..6), 1..40),
        ) {
            let mut l = PictureLedger::default();
            let mut retired = BTreeSet::new();
            for (t, seqs) in steps.iter().enumerate() {
                let picture: Vec<Track> = seqs.iter().map(|&s| at(id(1, s), 0.0, 0.0, t as u64)).collect();
                l.update(t as u64 + 1, &picture, &[]);
                let live: Vec<u32> = picture.iter().map(|p| l.number(p.id).unwrap()).collect();
                prop_assert_eq!(live.iter().collect::<BTreeSet<_>>().len(), live.len());
                prop_assert!(live.iter().all(|n| !retired.contains(n)));
                retired.extend(l.dropped().iter().map(|d| d.number));
            }
        }
    }
}
```
Run: `cargo test -p skein-autonomy ledger`
Expected: FAIL to compile, with no `PictureLedger`.

- [ ] **Step 3: Implement the ledger**

In `ledger.rs`, above the test module:
```rust
//! The ground station's bookkeeping for the operator view (M1.5 build notes §2.1): a number for
//! each operator-picture track, where each was last measured, and its last 60 s at 1 Hz. No
//! decision reads it (`the_ledger_is_bookkeeping_only`). In the station brain, the crate boundary
//! keeps it station knowledge; in `SimState`, the digest and snapshots cover it.

use crate::track::Track;
use serde::{Deserialize, Serialize};
use skein_model::msg::TrackId;
use std::collections::BTreeMap;

/// Trail samples kept per track: 60 s at 1 Hz.
pub const TRAIL_SAMPLES: usize = 60;
/// A trail sample is taken at the end of every tick that is a multiple of this: each whole second.
pub const TRAIL_PERIOD_TICKS: u64 = 10;

/// Where a track stood at the end of the latest step in which its measurement tick advanced: what
/// a drop reports, not the coasted estimate.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct LastMeasured {
    pub e: f64,
    pub n: f64,
    /// That step's tick.
    pub tick: u64,
}

/// A number the latest step retired because its track left the picture.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Dropped {
    pub id: TrackId,
    pub number: u32,
    pub last: LastMeasured,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Record {
    last: LastMeasured,
    /// The track's measurement tick when `last` was taken.
    meas_tick: u64,
    /// Estimated positions (e, n), newest first, the newest at the ledger's `trail_tick`.
    trail: Vec<[f32; 2]>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct PictureLedger {
    /// The last number given; 0 before the first. Numbers are never reused.
    last_number: u32,
    /// Each picture track's number: after `update`, exactly the picture's identities.
    numbers: BTreeMap<TrackId, u32>,
    /// Each live number's records.
    records: BTreeMap<u32, Record>,
    /// The tick of the newest trail sample; 0 before the first.
    trail_tick: u64,
    /// For each of the latest step's renames, in order: the number it retired by merging two
    /// numbered tracks.
    retired: Vec<Option<u32>>,
    /// The latest step's drops, in identity order.
    dropped: Vec<Dropped>,
}

impl PictureLedger {
    /// Follow one station step at `tick`: its identity changes in order (`Perception::renames`),
    /// then the operator picture after it, in identity order.
    pub fn update(&mut self, tick: u64, picture: &[Track], renames: &[(TrackId, TrackId)]) {
        self.retired.clear();
        self.dropped.clear();
        // A rename carries its number. A merge keeps the smaller (older) number, with its own
        // trail, and the more recent of the two last measurements; it retires the other.
        for &(old, new) in renames {
            let mut retired = None;
            if let Some(from) = self.numbers.remove(&old) {
                match self.numbers.get(&new).copied() {
                    None => {
                        self.numbers.insert(new, from);
                    }
                    Some(to) => {
                        let (keep, gone) = (from.min(to), from.max(to));
                        self.numbers.insert(new, keep);
                        let lost = self.records.remove(&gone);
                        if let (Some(g), Some(k)) = (lost, self.records.get_mut(&keep))
                            && g.meas_tick > k.meas_tick
                        {
                            k.last = g.last;
                            k.meas_tick = g.meas_tick;
                        }
                        retired = Some(gone);
                    }
                }
            }
            self.retired.push(retired);
        }
        // A track that left the picture retires its number and its records.
        let (records, dropped) = (&mut self.records, &mut self.dropped);
        self.numbers.retain(|id, number| {
            let kept = picture.binary_search_by(|t| t.id.cmp(id)).is_ok();
            if !kept && let Some(r) = records.remove(number) {
                dropped.push(Dropped { id: *id, number: *number, last: r.last });
            }
            kept
        });
        let sample = tick.is_multiple_of(TRAIL_PERIOD_TICKS);
        let last_number = &mut self.last_number;
        for t in picture {
            // Tracks entering the picture in one step take numbers in identity order.
            let number = *self.numbers.entry(t.id).or_insert_with(|| {
                *last_number += 1;
                *last_number
            });
            let p = t.est.pos();
            let here = LastMeasured { e: p.e, n: p.n, tick };
            let r = self.records.entry(number).or_insert(Record { last: here, meas_tick: t.meas_tick, trail: Vec::new() });
            if t.meas_tick > r.meas_tick {
                r.last = here;
                r.meas_tick = t.meas_tick;
            }
            if sample {
                r.trail.insert(0, [p.e as f32, p.n as f32]);
                r.trail.truncate(TRAIL_SAMPLES);
            }
        }
        if sample {
            self.trail_tick = tick;
        }
    }

    /// Track `id`'s number, while the picture holds it.
    pub fn number(&self, id: TrackId) -> Option<u32> {
        self.numbers.get(&id).copied()
    }

    /// Where number `number`'s track was last measured.
    pub fn last_measured(&self, number: u32) -> Option<LastMeasured> {
        self.records.get(&number).map(|r| r.last)
    }

    /// Number `number`'s trail, newest first, the newest at `trail_tick`; empty for none.
    pub fn trail(&self, number: u32) -> &[[f32; 2]] {
        self.records.get(&number).map_or(&[][..], |r| r.trail.as_slice())
    }

    /// The tick of the newest trail sample; 0 before the first.
    pub fn trail_tick(&self) -> u64 {
        self.trail_tick
    }

    /// For each of the latest step's renames, in order: the number a merge retired, if any.
    pub fn retired(&self) -> &[Option<u32>] {
        &self.retired
    }

    /// The latest step's drops, in identity order, each with its last measured position.
    pub fn dropped(&self) -> &[Dropped] {
        &self.dropped
    }
}
```
Run: `cargo test -p skein-autonomy ledger`
Expected: PASS, five tests.

- [ ] **Step 4: Keep the ledger in the station, and step the snapshot format**

In `crates/skein-autonomy/src/station.rs`, import `PictureLedger`, and after the `intent` field add:
```rust
    /// The operator view's numbers, last measured positions and trails (M1.5 notes §2.1); no
    /// decision reads it.
    ledger: PictureLedger,
```
After `pub fn intent(&self)`, add:
```rust
    /// The operator view's bookkeeping: station numbers, last measured positions and trails.
    pub fn ledger(&self) -> &PictureLedger {
        &self.ledger
    }

    /// Test hook: the engine's `the_ledger_is_bookkeeping_only` clears it after every step.
    #[doc(hidden)]
    pub fn clear_ledger(&mut self) {
        self.ledger = PictureLedger::default();
    }
```
The last statement of `decide`, after the `if self.intent != before { … }` block, is
`self.ledger.update(view.tick, self.picture.tracks(), self.picture.renames());`, commented "Last,
and read by nothing above: the operator view's bookkeeping."

In `crates/skein-engine/src/sim.rs`:
- `SNAPSHOT_FORMAT` becomes `6`. Its doc comment's list ends `…; 5: M1d's coverage grids kept
  apart, as patches; 6: M1.5's station ledger: numbers, last measured positions and trails).`
- In the test `a_snapshot_of_an_earlier_format_is_refused_by_its_format`, no test names the number
  (H2: the M2a branch bumps it too, and the later merge re-bumps to 7):
  - the existing check becomes
    `err.contains(&format!("snapshot format 4 is not supported (expected {SNAPSHOT_FORMAT})"))`;
  - append before the closing brace:
  ```rust
        // The previous format had no station ledger: this build's snapshot relabelled to it is refused.
        let mut older = s.snapshot();
        assert_eq!(u32::from(older[0]), SNAPSHOT_FORMAT, "the format leads the snapshot, a one-byte postcard varint");
        older[0] -= 1;
        let err = custody_sim(6).load_snapshot(&older).unwrap_err().to_string();
        let want = format!("snapshot format {} is not supported (expected {SNAPSHOT_FORMAT})", SNAPSHOT_FORMAT - 1);
        assert!(err.contains(&want), "{err}");
  ```
- After `custody_decisions_do_not_depend_on_iteration_order`, add:
  ```rust
    #[test]
    fn the_ledger_is_bookkeeping_only() {
        // Cleared after every step, the ledger changes nothing else: no decision reads it (M1.5
        // notes §2.1). Crossing's custody drones, the station's picture, intent and channel, the
        // metrics and the evaluator all stay equal, tick by tick.
        let (mut a, mut b) = (custody_sim(2), custody_sim(2));
        for _ in 0..1500 {
            a.step();
            b.step();
            b.state.station.clear_ledger();
            // The positive control: the hook clears (a no-op `clear_ledger` would pass the check below).
            assert!(*b.state.station.ledger() == PictureLedger::default());
            let mut stripped = a.state.clone();
            stripped.station.clear_ledger();
            assert!(stripped == b.state, "tick {}: the runs differ outside the ledger", a.tick());
        }
        assert_eq!(a.state.station.ledger().trail_tick(), 1500, "the ledger was kept");
    }
  ```
  (Import `skein_autonomy::ledger::PictureLedger` in the test module.)

Run: `cargo test --workspace`
Expected: PASS, the two new engine assertions included.

- [ ] **Step 5: Regenerate the summaries; parity, boundary and the measurement**

```bash
bash tools/metrics/summaries.sh
git diff --numstat -- docs/metrics
git diff -U0 --no-color -- docs/metrics | grep -E '^[-+] ' | grep -v '"final_digest"' || true
python tools/check_boundary.py && bash tools/parity/parity.sh
node tools/perf/wasm-tick.mjs scenarios/valley-watch.json
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
```
Expected:
- `numstat` shows six files, each `1	1`;
- the `grep` prints nothing (its `|| true` hides the exit status of an empty match): only
  `final_digest` changed (R16);
- boundary and parity pass;
- `snapshotBytes` grows by about 8 KB against Step 1 (notes §2.2 est.). Keep both figures.

- [ ] **Step 6: Commit Part A**

```bash
git add crates/skein-autonomy/src/ledger.rs crates/skein-autonomy/src/lib.rs crates/skein-autonomy/src/station.rs crates/skein-engine/src/sim.rs docs/metrics/*.json
git commit -m "feat(autonomy): the station's ledger: track numbers, last measured positions and 60 s trails; snapshot format 6, the digest changes once"
```

#### Part B: the contract

- [ ] **Step 7: Write the failing engine tests**

In `crates/skein-engine/src/frame.rs` `mod tests`:
- In `operator_tracks_follow_the_picture_in_identity_order`, after `assert_eq!(t[12], 1.0); …`,
  add:
  ```rust
        assert_eq!(t[13], s.state.station.ledger().number(first.id).unwrap() as f32, "its station number");
  ```
- Add:
  ```rust
    #[test]
    fn each_operator_track_carries_its_station_number_and_its_trail() {
        let mut s = Sim::new(Arc::new(test_ridges_bundle()), 1);
        for _ in 0..905 {
            s.step();
        }
        let (mut t, mut tr) = (Vec::new(), Vec::new());
        s.write_operator_tracks(&mut t);
        s.write_trails(&mut tr);
        let ledger = s.state.station.ledger();
        assert_eq!(s.trail_tick(), 900);
        assert_eq!(tr.len(), s.operator_picture().len() * TRAIL_STRIDE);
        for ((row, trail), track) in t.chunks(TRACK_STRIDE).zip(tr.chunks(TRAIL_STRIDE)).zip(s.operator_picture()) {
            let number = ledger.number(track.id).expect("every picture track has a number");
            assert_eq!((row[13], trail[0]), (number as f32, number as f32));
            let own = ledger.trail(number);
            for k in 0..TRAIL_SAMPLES {
                let (e, n) = (trail[1 + 2 * k], trail[2 + 2 * k]);
                match own.get(k) {
                    Some(p) => assert_eq!([e, n], *p),
                    None => assert!(e.is_nan() && n.is_nan()),
                }
            }
        }
        assert!(t.chunks(TRACK_STRIDE).any(|row| row[13] > 1.0), "numbers were given");
    }
  ```

In `crates/skein-engine/src/sim.rs` `mod tests`, after `display_events_follow_the_operator_picture_and_custody`:
```rust
    #[test]
    fn display_events_carry_the_station_numbers() {
        // Patrol drones confirm, rename and drop tracks; custody drones win and hand over.
        let worlds: [fn(u64) -> Sim; 2] = [sim, custody_sim];
        let (mut renamed, mut numbered) = (0, 0);
        for make in worlds {
            let mut s = make(1);
            for _ in 0..3000 {
                s.step();
                let events = s.drain_events();
                let ledger = s.state.station.ledger();
                for e in events {
                    match e.kind {
                        EventKind::TrackConfirmed { track, number } => assert_eq!(ledger.number(track), Some(number)),
                        EventKind::TrackDropped { track, number } => {
                            assert!(ledger.dropped().iter().any(|d| d.id == track && d.number == number));
                        }
                        EventKind::TrackRenamed { number, retired, .. } => {
                            assert!(ledger.last_measured(number).is_some(), "the survivor's number is live");
                            if let Some(r) = retired {
                                assert!(r > number && ledger.last_measured(r).is_none(), "a merge retires the larger");
                            }
                            renamed += 1;
                        }
                        EventKind::Custody { track, number: Some(n), .. } => {
                            assert_eq!(ledger.number(track), Some(n));
                            numbered += 1;
                        }
                        _ => {}
                    }
                }
            }
        }
        assert!(renamed > 0 && numbered > 0, "renames {renamed}, numbered custody wins {numbered}");
    }
```
Run: `cargo test -p skein-engine`
Expected: FAIL to compile: no `write_trails`, `TRAIL_STRIDE` or event fields.

- [ ] **Step 8: Implement the frame, the events and the queries**

`crates/skein-engine/src/frame.rs`:
- Import `use skein_autonomy::ledger::TRAIL_SAMPLES;`.
- `TRACK_STRIDE` becomes `14`. Its doc comment's field list ends `…, age_s, high, slots, number`,
  and the comment ends `… station's intent and estimate, and its station number (M1.5 notes §2.3;
  exact in f32). `u` is the terrain height under the track.`
- After `LINK_MATCH_M`, add:
  ```rust
  /// `number, e0, n0, …, e59, n59` — each operator track's last 60 s from the ground station's
  /// ledger (M1.5 notes §2.3), in the track layer's order: samples newest first, the newest at
  /// `Sim::trail_tick`, NaN where there is none.
  pub const TRAIL_STRIDE: usize = 1 + 2 * TRAIL_SAMPLES;
  ```
- In `write_operator_tracks`, after `let intent = …;` add
  `let ledger = self.state.station.ledger();`, and after `f32::from(slots),` add
  `ledger.number(t.id).map_or(0.0, |n| n as f32),`.
- After `write_operator_tracks`, add:
  ```rust
    /// The trail layer (`TRAIL_STRIDE`), one row per operator track in the track layer's order.
    pub fn write_trails(&self, out: &mut Vec<f32>) {
        out.clear();
        let ledger = self.state.station.ledger();
        for t in self.operator_picture() {
            let number = ledger.number(t.id).unwrap_or(0);
            out.push(number as f32);
            let trail = ledger.trail(number);
            for k in 0..TRAIL_SAMPLES {
                out.extend_from_slice(&trail.get(k).copied().unwrap_or([f32::NAN; 2]));
            }
        }
    }

    /// The tick of the trail layer's newest sample; 0 before the first.
    pub fn trail_tick(&self) -> u64 {
        self.state.station.ledger().trail_tick()
    }
  ```

`crates/skein-engine/src/sim.rs`, `EventKind`:
```rust
    /// A track appeared in the operator picture: a vehicle detected and reported.
    TrackConfirmed { track: TrackId, /** Its station number (M1.5 notes §2.1). */ number: u32 },
    /// The operator picture dropped a track after `tracking.station_drop_s` without a
    /// measurement; `number` is the station number the drop retired.
    TrackDropped { track: TrackId, number: u32 },
    /// An operator-picture track took another identity (a merge, or a lower reported identity).
    /// `number` is the survivor's at the end of the step; `retired` the number a merge retired.
    TrackRenamed { old: TrackId, new: TrackId, number: u32, retired: Option<u32> },
    /// … (unchanged), and `number`: `track`'s station number, none when the drone's own track
    /// links to no operator track (then `track` is the drone's own identity).
    Custody { drone: NodeId, track: TrackId, from: Option<NodeId>, number: Option<u32> },
```
(`rustfmt` lays the fields out one per line, each with a `///` comment.)

In `display_events`:
- Its first lines become
  `let station = &self.state.station;` and
  `let (picture, renames, ledger) = (station.picture(), station.picture_renames(), station.ledger());`.
- The rename loop becomes:
  ```rust
        for (i, &(old, new)) in renames.iter().enumerate() {
            // The survivor's number at the end of the step, through the step's later renames.
            let last = renames[i + 1..].iter().fold(new, |id, &(o, n)| if o == id { n } else { id });
            let number = ledger.number(last).unwrap_or(0);
            let retired = ledger.retired().get(i).copied().flatten();
            push(EventKind::TrackRenamed { old, new, number, retired });
        }
  ```
- A drop pushes
  `TrackDropped { track: *id, number: ledger.dropped().iter().find(|d| d.id == *id).map_or(0, |d| d.number) }`:
  every track of the picture before the step has a number.
- A confirmation pushes `TrackConfirmed { track: tr.id, number: ledger.number(tr.id).unwrap_or(0) }`.
- A custody win keeps the operator track it matched:
  ```rust
            let matched = d.brain.perception().track(slot.track).and_then(|own| self.operator_track_for(own.id, own.est.pos()));
            let number = matched.and_then(|id| ledger.number(id));
            push(EventKind::Custody { drone: d.id, track: matched.unwrap_or(slot.track), from, number });
  ```
Fix each other `EventKind` construction or pattern that the compiler names; `..` patterns need no
change.

`DroneInfo`, after `footprint`:
```rust
    /// Each of its own tracks that links to an operator track (the custody links' rule,
    /// `operator_track_for`), with that track's station number: how the view names them (F38).
    pub numbers: Vec<TrackNumber>,
```
Beside `DroneInfo`:
```rust
/// A drone's own track and the station number of the operator track it links to.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct TrackNumber {
    pub track: TrackId,
    pub number: u32,
}
```
In `drone_info`, after `footprint: …,`:
```rust
            numbers: (d.brain.perception().tracks().iter())
                .filter_map(|t| {
                    let op = self.operator_track_for(t.id, t.est.pos())?;
                    Some(TrackNumber { track: t.id, number: self.state.station.ledger().number(op)? })
                })
                .collect(),
```

`crates/skein-engine/src/query.rs`: `ViewConfig` gains
```rust
    /// A custody option's line-of-sight forecast horizon, s (`CustodyParams::horizon_s`): WHY's
    /// visibility factor covers it, and the drone card's summary says so.
    pub forecast_s: f64,
```
and `view_config` sets `forecast_s: self.bundle().scenario.custody.horizon_s,`.

Run: `cargo test -p skein-engine`
Expected: PASS.

- [ ] **Step 9: The WASM facade, the fixtures and the tick tool**

`crates/skein-wasm/src/lib.rs`:
- Import `TRAIL_STRIDE`, and end the `frameStrides` JSON with `"link":{LINK_STRIDE},"trail":{TRAIL_STRIDE}}}`.
- After `fleet_picture`, add:
  ```rust
    /// Each operator track's last 60 s, in the track layer's order (M1.5 notes §2.3).
    pub fn trails(&mut self) -> js_sys::Float32Array {
        self.sim.write_trails(&mut self.scratch);
        js_sys::Float32Array::from(self.scratch.as_slice())
    }

    /// The tick of the trail layer's newest sample; 0 before the first.
    #[wasm_bindgen(js_name = trailTick)]
    pub fn trail_tick(&self) -> u32 {
        u32::try_from(self.sim.trail_tick()).unwrap_or(u32::MAX)
    }
  ```
- Its test expects `json!({ "drone": 6, "vehicle": 6, "fleet": 5, "track": 14, "link": 4, "trail": 121 })`.

`crates/skein-cli/src/fixtures.rs`:
- `events()`:
  - `TrackConfirmed { track: T, number: 39 }` and `TrackDropped { track: U, number: 41 }`;
  - `TrackRenamed { old: U, new: T, number: 39, retired: Some(41) }`;
  - the first `Custody` gets `number: Some(39)`, and the second `number: None`.
- `drone_info()` gets `numbers: vec![TrackNumber { track: T, number: 39 }],`, importing
  `skein_engine::sim::TrackNumber`.
- `view_config()` gets `forecast_s: CustodyParams::default().horizon_s,`, importing it.

`tools/perf/wasm-tick.mjs`:
- After `const sim = new WasmSim(…)`, add
  `const strides = JSON.parse(WasmSim.frameStrides()); let peakTracks = 0;`.
- In the loop, after `worstWindowMs = …;`, add
  `const s0 = performance.now(); peakTracks = Math.max(peakTracks, sim.operatorTracks().length / strides.track); sampleMs += performance.now() - s0;`
  (with `let sampleMs = 0;` beside `peakTracks`), and `meanTickMs` subtracts `sampleMs`: the peak,
  sampled every 100 ticks, stays out of the mean.
- Before the `console.log`, add `const trailBytes = sim.trails().length * 4;`, and add
  `peakTracks, trailBytes` to the logged object.

Run: `cargo test --workspace && cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures`
Expected: PASS; `git diff --stat web/src/transport/fixtures` lists `events.json`,
`drone-info.json` and `view-config.json`.

- [ ] **Step 10: Write the failing web contract tests**

`web/src/transport/frame.test.ts`:
- The `strideMismatches` test's matching strides become
  `{ drone: 6, vehicle: 6, fleet: 5, track: 14, link: 4, trail: 121 }`.
- Append:
  ```ts
  describe('the trail layer travels (build notes §2.3)', () => {
    test('on every start, seek and branch frame, and whenever its newest sample is new', () => {
      expect([trailDue(-1, 0, 0), trailDue(90, 90, 0), trailDue(90, 90, 3), trailDue(90, 100, 2)]).toEqual([true, true, false, true]);
    });
  });
  ```

`web/src/transport/contract.test.ts`, append inside its top-level `describe`:
```ts
  test('track events carry their station numbers; the drone query names its tracks by them (F38)', () => {
    const kinds = decodeEvents(fixture('events.json')).map((e) => e.kind);
    expect(kinds.find((k) => 'TrackConfirmed' in k)).toEqual({ TrackConfirmed: { track: { origin: 12, seq: 3 }, number: 39 } });
    expect(kinds.find((k) => 'TrackDropped' in k)).toEqual({ TrackDropped: { track: { origin: 7, seq: 1 }, number: 41 } });
    expect(kinds.find((k) => 'TrackRenamed' in k)).toEqual({
      TrackRenamed: { old: { origin: 7, seq: 1 }, new: { origin: 12, seq: 3 }, number: 39, retired: 41 },
    });
    expect(kinds.flatMap((k) => ('Custody' in k ? [k.Custody.number] : []))).toEqual([39, null]);
    expect(decodeDroneInfo(fixture('drone-info.json')).numbers).toEqual([{ track: { origin: 12, seq: 3 }, number: 39 }]);
    expect(decodeViewConfig(fixture('view-config.json')).forecast_s).toBe(20);
  });
```

`web/src/state/store.test.ts`, append:
```ts
test('the trail layer is kept until a frame brings another; a new session drops it (build notes §2.3)', () => {
  const layer = (tick: number) => ({ tick, rows: 0, data: new Float32Array(0) });
  const s = useStore.getState();
  s.receiveFrame({ ...frame(100), trail: layer(100) }, 0);
  s.receiveFrame(frame(103), 16);
  expect(useStore.getState().trails?.tick).toBe(100);
  s.receiveFrame({ ...frame(110), trail: layer(110) }, 32);
  expect(useStore.getState().trails?.tick).toBe(110);
  s.setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  expect(useStore.getState().trails).toBeNull();
});
```
Run: `cd web && npm test -- frame contract store`
Expected: FAIL: no `trailDue` or `trails`, and the numbers are not decoded.

- [ ] **Step 11: Implement the web contract**

`web/src/transport/frame.ts`:
- `TRACK_STRIDE = 14`, with its comment ending `high, slots, number`. `TRACK` gains `number: 13`.
  Its doc comment adds `` `number` is the station number (0: none, as under View as). ``
- `STRIDES` gains `trail: TRAIL_STRIDE`.
- After `LINK`, add:
  ```ts
  /** Trail samples per track: 60 s at 1 Hz (`skein_autonomy::ledger::TRAIL_SAMPLES`). */
  export const TRAIL_SAMPLES = 60;
  /** Floats per row of the trail layer: `number, e0, n0, …, e59, n59`, newest first, NaN where there is none. */
  export const TRAIL_STRIDE = 1 + 2 * TRAIL_SAMPLES;

  /** The trail layer (build notes §2.3), one row per track as the track layer stood when written: match rows by number. */
  export interface TrailLayer {
    tick: number;
    rows: number;
    data: Float32Array;
  }

  /** Whether a frame carries the trail layer: every snap frame (previews included), and whenever its tick is new. */
  export function trailDue(last: number, tick: number, ticksStepped: number): boolean {
    return ticksStepped === 0 || tick !== last;
  }
  ```
- `Frame` gains, after `links`:
  ```ts
    /** The trail layer, on the frames `trailDue` names; absent otherwise, and the view keeps its copy. */
    trail?: TrailLayer;
  ```

`types.ts` and `decode.ts` mirror the Rust changes, and the contract test pins them:
- `SimEventKind`: `TrackConfirmed` and `TrackDropped` gain `number: number`; `TrackRenamed` gains
  `number: number; retired: number | null`; `Custody` gains `number: number | null`.
- `DroneInfo` gains `numbers: { track: TrackId; number: number }[]`, and `ViewConfig` gains
  `forecast_s: number`.
- `eventKind`, `decodeDroneInfo` and `decodeViewConfig` read them with `num`, `opt(…, num)` and `arr`.

`web/src/worker/sim.worker.ts` keeps `let lastTrailTick = -1;` (reset in the `start` handler),
and in `postFrame`, before `const frame: Frame = {`:
```ts
  const trailTick = s.trailTick();
  const trailData = trailDue(lastTrailTick, trailTick, ticksStepped) ? s.trails() : null;
  if (trailData) lastTrailTick = trailTick;
```
The frame adds `...(trailData ? { trail: { tick: trailTick, rows: trailData.length / TRAIL_STRIDE, data: trailData } } : {})`,
and `trailData.buffer` joins the transferred buffers.

`web/src/state/store.ts`: `trails: TrailLayer | null` (the latest layer sent, kept until another
arrives), `null` at the start and in `setSession`. `receiveFrame`'s `set({…})` adds
`...(frame.trail ? { trails: frame.trail } : {})`.

`web/src/worker/fakeEngine.ts`: its `TrackConfirmed` event takes `number: t`.

Run `npm run typecheck`, and give every unit test it names the new fields:
- a literal 13-float track gains `0` as its 14th value (`frameCache.test.ts` — whose
  `expect(TRACK.slots).toBe(TRACK_STRIDE - 1)` becomes `expect(TRACK.number).toBe(TRACK_STRIDE - 1)`
  — and the `track()` helpers in `frame.test.ts`, `linkSegments.test.ts` and `hudMath.test.ts`);
- `viewLens.test.ts:114`'s two poisoned station tracks take sentinel numbers, `S[0]` for 777.1 and
  `S[1]` for 778.1, so the leak checks cover the number column (M1);
- a track event literal gains `number: 1` (and `retired: null`, or Custody's `number: null`).

`viewLens.ts` writes `out.tracks[o + TRACK.number] = 0` beside the row's other fields: a drone's own
track has no station number, written rather than left to the zeroed buffer (L4).

`scene/pace.test.ts`: `'trails'` joins `DRAWN` (the Trails layer draws it; Task 8b's tripwire test
fails on an unclassed store key, H3).

`web/e2e/smoke.spec.ts`, the frame-strides test (about line 549, H1): the comment names
`TRACK_STRIDE`'s fields through `number`; `expect(seen.floats % 13)` becomes
`expect(seen.floats % TRACK_STRIDE)`; the strides become
`{ drone: 6, vehicle: 6, fleet: 5, track: 14, link: 4, trail: 121 }`.

Run: `cd web && npm run wasm && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 12: Check, measure and commit Part B**

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py && bash tools/parity/parity.sh && bash tools/metrics/summaries.sh --check
node tools/perf/wasm-tick.mjs scenarios/valley-watch.json
cd web && npm run build && npm run smoke
```
Expected:
- everything passes, and nothing under `docs/metrics/` changes;
- `peakTracks` and `trailBytes` are logged (notes §2.2: about 16 tracks and 7.7 KB, est.). Keep them.

```bash
git add crates/skein-engine/src/frame.rs crates/skein-engine/src/sim.rs crates/skein-engine/src/query.rs crates/skein-wasm/src/lib.rs crates/skein-cli/src/fixtures.rs tools/perf/wasm-tick.mjs web/src/transport/fixtures/events.json web/src/transport/fixtures/drone-info.json web/src/transport/fixtures/view-config.json web/src/transport/frame.ts web/src/transport/types.ts web/src/transport/decode.ts web/src/transport/frame.test.ts web/src/transport/contract.test.ts web/src/worker/sim.worker.ts web/src/worker/fakeEngine.ts web/src/state/store.ts web/src/state/store.test.ts web/src/scene/viewLens.ts web/src/scene/viewLens.test.ts web/src/scene/pace.test.ts web/e2e/smoke.spec.ts
git commit -m "feat(engine): the frame carries station numbers and a 60 s trail layer; track events and the drone query name tracks by number"
```
Add each other test file the typecheck step touched, by name.

- [ ] **Step 13: The engine review**

The controller dispatches a fresh `autonomy-reviewer` over Parts A and B. Its focus:
- leaks past `StationView`;
- that no decision reads the ledger;
- determinism (the `f32` conversion, `BTreeMap`, no float `%`);
- the merge rules against notes §2.1;
- that the summaries changed only in `final_digest`.

---

### Task 2: Station numbers on screen

`T039` wherever the view names a track (F38, cold visitor #2): labels, the card, histories, the jump
notice, the strip's tip and refusals. A drone's own identity reads `D12·#26`.

**Files:**
- Create: `web/src/ui/trackNames.ts` and `trackNames.test.ts`.
- Modify:
  - scene: `web/src/scene/{marks.ts,symbolWriter.ts,Symbols.tsx,frameCache.ts}`;
  - ui: `web/src/ui/{labels.ts,LabelLayer.tsx,LabelLayer.test.ts,reasonText.ts,DronePanel.tsx,TrackPanel.tsx,trackSnapshot.ts,trackHistory.ts,timelineMath.ts,EventStrip.tsx,refusal.ts}`;
  - `web/src/fontCoverage.test.ts`, `web/src/state/store.ts`, and `web/e2e/{frame.ts,smoke.spec.ts}`;
  - the unit tests asserting `T12.3`-style names: `grep -rln 'T[0-9][0-9]*\.[0-9]' web/src --include=*.test.ts`.

**Interfaces:**
- Consumes: `TRACK.number`, the events' numbers, and `DroneInfo.numbers` (Task 1).
- Produces:
  - `ui/trackNames.ts`: `numberName(n)`, `ownName(id)`, `originText(id)`, `trackName(id, number)`,
    `namesOf(info)`, `type NumberAt`, `NumberIndex` and `numberIndex(events)` (its
    `{ byId, identities, first, at }`), and `Grown<T>` with `grow(g, events, fresh, add)`, which
    extends a value over the log as it grows (M9).
  - `frameCache.lens` and `frameCache.viewDrone`: the lens the display frame was filled for (M3, M4).
  - `collectLabels(…, inside, drawn = '')`, dropping its text cache when `drawn` changes.
  - `marks.num`, and `SymbolWriter.put(…, value, num)`.
  - `trackLabel(number, origin, seq, ageS, held, high)`.
  - `slotName(slot, name?)`, `reasonText(r, activity, name?)`, `alternativeText(alt, where, name?)`,
    `choiceOf(record, name?)` and `whyRows(…, name?)`, each `name` defaulting to `ownName`.
  - `describe(e, at)`, `trackHistory(events, number, limit?, upTo?)`, `refusalText(message, name?)`.
  - `TrackSnapshot.number`.
  - `e2e/frame.ts`: `ciTimeout(localMs)` and `framesSettled(page)`.
  - The **cards** smoke test, which Tasks 6, 7 and 9 extend.

- [ ] **Step 1: Write the failing tests**

Create `web/src/ui/trackNames.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import type { SimEvent } from '../transport/types';
import { namesOf, numberIndex, numberName, originText, ownName, trackName } from './trackNames';

describe('track names (F38)', () => {
  test("a station number is T and at least three digits; a node's own identity never takes a T", () => {
    expect([numberName(7), numberName(39), numberName(1204)]).toEqual(['T007', 'T039', 'T1204']);
    expect([ownName({ origin: 12, seq: 26 }), ownName({ origin: 0, seq: 5 })]).toEqual(['D12·#26', 'GS·#5']);
    expect(originText({ origin: 12, seq: 26 })).toBe('origin D12 · #26');
    expect([trackName({ origin: 12, seq: 26 }, 39), trackName({ origin: 12, seq: 26 }, 0)]).toEqual(['T039', 'D12·#26']);
    const names = namesOf({ numbers: [{ track: { origin: 12, seq: 26 }, number: 39 }] });
    expect([names({ origin: 12, seq: 26 }), names({ origin: 4, seq: 1 })]).toEqual(['T039', 'D4·#1']);
  });

  test('the log gives each identity its number from the tick it took it, and each number every identity it held', () => {
    const ev = (tick: number, kind: SimEvent['kind']): SimEvent => ({ tick, kind });
    const events = [
      ev(10, { TrackConfirmed: { track: { origin: 7, seq: 1 }, number: 3 } }),
      ev(20, { TrackRenamed: { old: { origin: 7, seq: 1 }, new: { origin: 2, seq: 4 }, number: 3, retired: null } }),
      ev(30, { TrackDropped: { track: { origin: 2, seq: 4 }, number: 3 } }),
      ev(40, { TrackConfirmed: { track: { origin: 7, seq: 1 }, number: 8 } }),
    ];
    const { at, identities, first } = numberIndex(events);
    expect([at({ origin: 7, seq: 1 }, 15), at({ origin: 7, seq: 1 }, 45), at({ origin: 2, seq: 4 }, 25), at({ origin: 9, seq: 9 }, 45)]).toEqual([3, 8, 3, null]);
    expect(identities.get(3)).toEqual([{ origin: 7, seq: 1 }, { origin: 2, seq: 4 }]);
    expect([first.get(3), first.get(8)]).toEqual([10, 40]);
    // Built once per log, and extended, not rebuilt, as the log grows (M9).
    const index = numberIndex(events);
    const more = [...events, ev(50, { TrackConfirmed: { track: { origin: 4, seq: 4 }, number: 9 } })];
    expect(numberIndex(more)).toBe(index);
    expect(index.at({ origin: 4, seq: 4 }, 60)).toBe(9);
  });
});
```
Then update the name assertions:
- `labels.test.ts`: `trackLabel(…)` takes the number first, and `line1` becomes `T039` for number 39,
  or `D12·#3` for 0.
- `reasonText.test.ts`: a slot on track (12, 3) reads `D12·#3` by default.
- `trackHistory.test.ts`: its lines come by number (Step 2).
- `timelineMath.test.ts`: `describe` and `jumpNotice` name `T0nn`.
- `keys.test.ts`: the refusal expects `T009`, the (9, 9) track's number from a `TrackConfirmed`
  event added to its log, or `D9·#9` without one.
- `LabelLayer.test.ts`, `Symbols.test.ts`, `trackSnapshot.test.ts` and `refusal.test.ts`: likewise.
- `fontCoverage.test.ts`'s Mono texts (H4): `trackLabel(12, 3, 0, true, false)` becomes
  `trackLabel(39, 12, 3, 0, true, false)`; `numberName(1204)`, `ownName({ origin: 12, seq: 26 })`
  and `ownName({ origin: 0, seq: 5 })` join `shown`; the expected texts read `'T039'` for `'T12.3'`,
  and end `'T1204', 'D12·#26', 'GS·#5'`. Its per-file `uses` map is unchanged by this task.

`LabelLayer.test.ts` gains:
```ts
test("a lens switch drops the cached texts, so View as never shows a station number's label (M4)", () => {
  const st = newLabelState(measure);
  const m = scene([track(12, 28, 400, 300, true)]);
  m.num[0] = 39;
  collectLabels(st, m, 'mid', newFocus(), 0, 800, 600, undefined, 'picture:null');
  expect(labelsOf(st, 'track')[0].text.line1).toBe('T039');
  m.num[0] = 0;
  collectLabels(st, m, 'mid', newFocus(), 100, 800, 600, undefined, 'view:12');
  expect(labelsOf(st, 'track')[0].text.line1).toBe('D12·#28');
});
```

`refusal.test.ts` gains:
```ts
test('a priority refusal names the track as the operator does (F38)', () => {
  expect(refusalText('SetTrackPriority.track T12.3 is not in the operator picture; it may have been renamed or dropped', 'T039')).toBe(
    'T039 is not in the operator picture; it may have been renamed or dropped',
  );
});
```
Run: `cd web && npm test`
Expected: FAIL: `trackNames` is missing, and the names have changed.

- [ ] **Step 2: Implement the names**

Create `web/src/ui/trackNames.ts`:
```ts
import type { DroneInfo, SimEvent, TrackId } from '../transport/types';

/** A station number as the operator reads it (F38): `T` and at least three digits, `T007`, `T039`, `T1204`. */
export function numberName(n: number): string {
  return `T${String(n).padStart(3, '0')}`;
}

const node = (origin: number) => (origin === 0 ? 'GS' : `D${origin}`);

/** A node's own identity, never a `T` name (design §5; notes §4): `D12·#26`, and the ground station's own `GS·#5`. */
export function ownName(id: TrackId): string {
  return `${node(id.origin)}·#${id.seq}`;
}

/** The fused identity as the track card's Origin fact gives it, and nowhere else (F38): `origin D12 · #26`. */
export function originText(id: TrackId): string {
  return `origin ${node(id.origin)} · #${id.seq}`;
}

/** A track as the operator names it: its station number, or its own identity when it has none (0 or null). */
export function trackName(id: TrackId, number: number | null): string {
  return number ? numberName(number) : ownName(id);
}

/** How a drone's card names its own tracks: by the station number of the operator track each links to (R4). */
export function namesOf(info: Pick<DroneInfo, 'numbers'>): (id: TrackId) => string {
  return (id) => trackName(id, info.numbers.find((x) => x.track.origin === id.origin && x.track.seq === id.seq)?.number ?? null);
}

/** The station number identity `id` held at `tick`, or null. */
export type NumberAt = (id: TrackId, tick: number) => number | null;

/** A value built over the event log: extended as the log grows, rebuilt when it is replaced (a branch, a session). */
export interface Grown<T> {
  events: SimEvent[] | null;
  n: number;
  value: T;
}

/**
 * `g`'s value over `events`, adding only the events appended since the last call (M9): the store appends each frame's
 * events to a new array, and a branch replaces the log, which `eventsToDraw` tells apart the same way.
 */
export function grow<T>(g: Grown<T>, events: SimEvent[], fresh: () => T, add: (value: T, e: SimEvent) => void): T {
  const appended = g.events !== null && events.length >= g.n && (g.n === 0 || events[g.n - 1] === g.events[g.n - 1]);
  if (!appended) [g.value, g.n] = [fresh(), 0];
  for (let i = g.n; i < events.length; i++) add(g.value, events[i]);
  [g.events, g.n] = [events, events.length];
  return g.value;
}

/** What the log tells of the numbers: each identity's (tick, number) pairs, each number's identities and first tick. */
export interface NumberIndex {
  byId: Map<string, [number, number][]>;
  identities: Map<number, TrackId[]>;
  first: Map<number, number>;
  at: NumberAt;
}

function newIndex(): NumberIndex {
  const byId = new Map<string, [number, number][]>();
  const at: NumberAt = (id, tick) => {
    let n: number | null = null;
    for (const [t, num] of byId.get(`${id.origin}.${id.seq}`) ?? []) if (t <= tick) n = num;
    return n;
  };
  return { byId, identities: new Map(), first: new Map(), at };
}

function addEvent(ix: NumberIndex, { tick, kind }: SimEvent): void {
  const named =
    'TrackConfirmed' in kind
      ? { id: kind.TrackConfirmed.track, n: kind.TrackConfirmed.number, old: null }
      : 'TrackRenamed' in kind
        ? { id: kind.TrackRenamed.new, n: kind.TrackRenamed.number, old: kind.TrackRenamed.old }
        : null;
  if (!named || named.n === 0) return;
  const key = `${named.id.origin}.${named.id.seq}`;
  ix.byId.set(key, [...(ix.byId.get(key) ?? []), [tick, named.n]]);
  const ids = ix.identities.get(named.n) ?? [];
  for (const id of named.old ? [named.old, named.id] : [named.id]) if (!ids.some((x) => x.origin === id.origin && x.seq === id.seq)) ids.push(id);
  ix.identities.set(named.n, ids);
  if (!ix.first.has(named.n)) ix.first.set(named.n, tick);
}

const log: Grown<NumberIndex> = { events: null, n: 0, value: newIndex() };

/**
 * The log's numbers (notes §3.1): an identity holds a number from its confirmation or rename on (re-adopted, a new one);
 * a number's identities include those merged into it. Grown with the log (`grow`).
 */
export function numberIndex(events: SimEvent[]): NumberIndex {
  return grow(log, events, newIndex, addEvent);
}
```

Wire it through:
- **Marks.** `newMarks()` gains `num: new Float64Array(MAX_MARKS)` (a track's number; 0 for none);
  `SymbolWriter.put` gains a last `num = 0`, written as `m.num[i] = num`; the track's `w.put(…, flags,
  age)` in `writeSymbols` passes `c.tracks[o + TRACK.number]`.
- **Labels.** `trackLabel(number, origin, seq, ageS, held, high)` takes
  `line1 = trackName({ origin, seq }, number)`; `collectLabels` passes `m.num[k]`.
  `collectLabels(…, inside, drawn = '')`: when `drawn !== st.drawn` (`LabelState` gains
  `drawn: ''`), it clears `st.cache` and keeps `drawn`. The driver passes
  `` `${frameCache.lens}:${frameCache.viewDrone}` ``, so a lens switch never serves a cached station
  number under View as (M4).
- **The lens stamp.** `frameCache` gains `lens: 'picture' as Lens` and `viewDrone: null as number | null`,
  the lens the display frame was filled for, which `FrameDriver` writes after `displayFrame`
  (`frameCache.lens = s.lens; frameCache.viewDrone = s.viewDrone;`). Task 4's lists read it too (M3).
- **WHY.** `reasonText.ts` drops `trackName`; `slotName(slot, name = ownName)` returns
  `` slot.index === 0 ? name(slot.track) : `${name(slot.track)} slot ${slot.index}` ``, and
  `reasonText`, `alternativeText`, `choiceOf` and `whyRows` take a last `name = ownName` for it.
  `DronePanel.tsx` passes `name = lens === 'view' ? ownName : namesOf(info)` to each, and to the
  claims' `slotName`: under View as the drone's own identities, never a station number (M16).
- **The track card.** `TrackSnapshot` gains `number` (`NONE`: 0). `TrackPanel.tsx` names it
  `t.found ? numberName(t.number) : trackName({ origin, seq }, numberIndex(events).at({ origin, seq }, tick))`,
  and its history is `trackHistory(events, t.number, 6, tick)` (memo on `[events, t.number, tick]`).
  `toggleHighPriority`'s refusal names `trackName(selection, numberIndex(s.events).at(selection, curr.tick))`.
- **The history.** `trackHistory.ts` becomes by number:
  ```ts
  /**
   * A track's custody history (spec §7.4), newest first and at most `limit` lines, from the log up to `upTo` (after a
   * seek back the log holds the ticks ahead): its confirmation, and each custody win and handoff that names its number.
   */
  export function trackHistory(events: SimEvent[], number: number, limit = 6, upTo = Infinity): HistoryLine[] {
    const out: HistoryLine[] = [];
    for (let i = events.length - 1; i >= 0 && out.length < limit && number !== 0; i--) {
      const { tick, kind } = events[i];
      if (tick > upTo) continue;
      if ('TrackConfirmed' in kind && kind.TrackConfirmed.number === number) out.push({ tick, text: 'first confirmed' });
      else if ('Custody' in kind && kind.Custody.number === number) {
        const { drone, from } = kind.Custody;
        out.push({ tick, text: from === null ? `D${drone} took custody` : `D${from} → D${drone} handoff` });
      }
    }
    return out;
  }
  ```
- **The timeline.** `describe(e: SimEvent, at: NumberAt)` names a track event's track
  `trackName(track, number)` (`Custody.number` is null for a drone's own track), a priority input's
  `trackName(track, at(track, e.tick))`, and a rename
  `` r.retired === null ? `${numberName(r.number)} took a new identity` : `${numberName(r.retired)} merged into ${numberName(r.number)}` ``:
  the fused identity stays the Origin fact's (M6).
  `jumpNotice` and `EventStrip.tsx`'s tip pass `numberIndex(events).at` for their log.
- **Refusals.** `refusalText(message, name?)` replaces the leading `T\d+\.\d+` left after the field
  prefix with `name`; `store.ts` `sendInput` passes it for a `SetTrackPriority`, as
  `trackName(track, numberIndex(get().events).at(track, get().curr?.tick ?? 0))`.

Append to `web/e2e/frame.ts`:
```ts
/**
 * A new smoke test's timeout (the M1.5a ledger's H1): CI draws frames in software, up to 5.5× slower than this desktop,
 * with a 1.6× margin, and never under 60 s. `localMs` is the slowest of three local runs.
 */
export function ciTimeout(localMs: number): number {
  return Math.max(60_000, Math.ceil(localMs * 5.5 * 1.6));
}

/**
 * Wait until the canvas stops drawing (render on demand, Task 8b): two readings of its frame count, a window apart, agree.
 * The window outlasts the labels' 500 ms read and their owed frame (`FIGURE_MS`, as the capture spec's `still`), and two
 * of this runner's frames, so a frame still being drawn (about a second on CI) is never taken for none: the frame-gap
 * guard. Marks and labels are then those of the scene shown (H8).
 */
export async function framesSettled(page: Page): Promise<void> {
  type Render = { __skeinRender: { frames: number; request(): void } };
  const frame = await page.evaluate(async () => {
    const r = (window as unknown as Render).__skeinRender;
    const [f0, t0] = [r.frames, performance.now()];
    r.request();
    while (r.frames === f0) await new Promise((resolve) => setTimeout(resolve, 2));
    return performance.now() - t0;
  });
  const windowMs = Math.max(FIGURE_MS + 100, 2 * frame);
  await expect
    .poll(
      () =>
        page.evaluate(async (ms) => {
          const r = (window as unknown as Render).__skeinRender;
          const before = r.frames;
          await new Promise((resolve) => setTimeout(resolve, ms));
          return r.frames === before;
        }, windowMs),
      { timeout: 60_000 },
    )
    .toBe(true);
}
```
(`frame.ts` imports `expect` beside `type Page`, and `FIGURE_MS` from `../src/ui/rates`.)
Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke tests**

In `web/e2e/smoke.spec.ts`:
- `/^T\d+\.\d+/` in the reference-scenes test becomes `/^T\d{3,}/`.
- The refusal test's toast (about line 1188) expects `High priority refused: D999·#999 is not in the
  operator picture; it may have been renamed or dropped`: a station identity with no number reads
  as its own (H5).
- Import `ciTimeout` and `framesSettled`. Add `atFiveTen`, which Tasks 3–10 share, and seed the
  **cards** test (Tasks 6, 7 and 9 extend it, each re-timing it):
```ts
/** Valley Watch, seed 1, at `width × height` (1600 × 900 by default), paused at T+05:10, drawn. */
async function atFiveTen(page: Page, width = 1600, height = 900): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/?lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  await framesSettled(page);
}

test('the cards: a track is named by its station number in its label, its card and the jump notice (F38, cold visitor #2)', async ({ page }) => {
  // (est.) 12 s here: the load, one seek, then a card and a jump in a paused scene.
  test.setTimeout(ciTimeout(12_000));
  const poll = { timeout: 20_000 };
  await atFiveTen(page);
  const release = await holdNotices(page);
  const first = await page.evaluate((stride) => {
    const t = window.__skeinStore.getState().curr!.tracks;
    const numbers = Array.from({ length: t.length / stride }, (_, i) => t[i * stride + stride - 1]);
    return { numbers, origin: t[0], seq: t[1] };
  }, TRACK_STRIDE);
  expect(first.numbers.length > 0 && first.numbers.every((n) => n > 0)).toBe(true);
  const labels = page.locator(`.label[data-key^="${keyPrefix('track')}"]:not([hidden])`);
  await expect.poll(() => labels.count(), poll).toBeGreaterThan(0);
  for (const text of await labels.allTextContents()) expect(text).toMatch(/^T\d{3,}/);
  await page.evaluate(([origin, seq]) => window.__skeinStore.getState().select({ kind: 'track', origin, seq }), [first.origin, first.seq]);
  await expect(page.getByTestId('panel').locator('h2')).toHaveText(`T${String(first.numbers[0]).padStart(3, '0')}`, poll);
  await page.keyboard.press(']');
  await expect(page.getByTestId('jump-notice')).toHaveText(/^Jumped to T\+/, poll);
  await expect(page.getByTestId('jump-notice')).not.toHaveText(/T\d+\.\d+/);
  await release();
});
```
Run: `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "the cards|refused"`, three
times for the timing, then the full `npm run smoke`.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/trackNames.ts web/src/ui/trackNames.test.ts web/src/scene/marks.ts web/src/scene/symbolWriter.ts web/src/scene/Symbols.tsx web/src/ui/labels.ts web/src/ui/LabelLayer.tsx web/src/ui/reasonText.ts web/src/ui/DronePanel.tsx web/src/ui/TrackPanel.tsx web/src/ui/trackSnapshot.ts web/src/ui/trackHistory.ts web/src/ui/timelineMath.ts web/src/ui/EventStrip.tsx web/src/ui/refusal.ts web/src/state/store.ts web/src/scene/frameCache.ts web/src/fontCoverage.test.ts web/src/ui/LabelLayer.test.ts web/e2e/frame.ts web/e2e/smoke.spec.ts
git commit -m "feat(web): tracks are named by station number, T039, everywhere the view names one; a drone's own identity reads D12·#26"
```
Add the updated unit tests by name.

---

### Task 3: The camera's commands: fly-to, F, zoom buttons, the off-screen chevron

Fly-to (F35), `F`, the zoom buttons and the chevron (F16), a selection its card covers (R10), and
the compass yielding to symbols (CD2, R11).

**Files:**
- Create: `web/src/scene/flight.ts` and `flight.test.ts`; `web/src/ui/furniture.ts` and
  `furniture.test.ts`; `web/src/ui/OffscreenChevron.tsx`.
- Modify: `web/src/scene/{CameraRig.tsx,pace.ts}`, `web/src/state/store.ts`,
  `web/src/ui/{StageChrome.tsx,LabelLayer.tsx,keys.ts,keys.test.ts,icons.tsx,app.css}`, `web/src/main.tsx`,
  `web/e2e/{smoke.spec.ts,frame.ts}`.

**Interfaces:**
- Consumes: `FIT_INSET`, `fitPose`, `easeOutQuart`, `mppAtDistance`, `stageBounds`, `frameCache`,
  `findFleet`, `findTrack`, `tierOf`, `marks`; Task 8b's `requestFrame`, `view.moving` (which
  `keepRendering` reads), the label driver's frame (`LabelDriver`), `readsFurniture` and
  `watchChrome` (8b's fix rounds).
- Produces:
  - `scene/flight.ts`: `FLY_MS`, `MID_TIER_MPP`, `ZOOM_STEP`, `type FlyGoal`, `type Jacobian`,
    `groundOffset`, `stageTarget`, `insetRect`, `insetCentre` and `flightScale`.
  - `CameraRig.tsx`: `flight` (the move's state), `flyTo(goal)`, `flying()`, and `reducedMotion()`
    exported (Task 10 uses it; L9).
  - `ui/furniture.ts`: `CHEVRON_PX`, `chevronAt`, `overSymbols` and `chevronDriver`.
  - The store's `selectSeq` (quiet), bumped by `select` alone (M10).
  - Icons: `ZoomInIcon`, `ZoomOutIcon` and `FlyToIcon`. Keys: `f`.
  - The test hook `window.__skeinFlight`, and the **lists and instruments** smoke test, which Tasks 4
    and 5 extend.

- [ ] **Step 1: Write the failing tests**

Create `web/src/scene/flight.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { FIT_INSET } from './cameraMath';
import { MID_TIER_MPP, flightScale, groundOffset, insetCentre, stageTarget } from './flight';

describe('flying the camera (design §5 F35)', () => {
  test('the camera looks where the goal stands at the inset centre, on a north-up map and on a turned one', () => {
    // North up at 10 m/px: east is +x, north −y. The inset centre is 16 px left of the canvas's and 12 px below it.
    const north: [number, number, number, number] = [0.1, 0, 0, -0.1];
    expect(groundOffset(north, -16, 12)).toEqual({ de: -160, dn: -120 });
    expect(stageTarget({ e: 1000, n: 2000 }, north, -16, 12)).toEqual({ e: 1160, n: 2120 });
    // Turned so north points right and east down.
    const turned: [number, number, number, number] = [0, 0.1, 0.1, 0];
    expect(groundOffset(turned, 10, 0)).toEqual({ de: 0, dn: 100 });
  });

  test("the inset centre is the visible stage's, less the fit's inset", () => {
    // The inset is 56 px at the top (the lens bar's row) and 24 px elsewhere (`FIT_INSET`).
    expect([FIT_INSET.top, FIT_INSET.left, FIT_INSET.right, FIT_INSET.bottom]).toEqual([56, 24, 24, 24]);
    expect(insetCentre(1552, 744, { left: 272, top: 0, right: 1232, bottom: 744 })).toEqual({ dx: -24, dy: 16 });
  });

  test('a fly keeps the scale, except for a badged drone (the middle tier), a box, a fit and a zoom step', () => {
    const at = { mpp: 20, drone: false, insetW: 900, insetH: 660, fitMpp: 15.4, minMpp: 0.5, maxMpp: 23 };
    expect(flightScale({ kind: 'selection' }, at)).toBe(20);
    expect(flightScale({ kind: 'selection' }, { ...at, drone: true })).toBe(MID_TIER_MPP);
    expect(flightScale({ kind: 'selection' }, { ...at, mpp: 8, drone: true })).toBe(8);
    expect(flightScale({ kind: 'box', e0: 0, n0: 0, e1: 900, n1: 330 }, at)).toBe(1.25);
    expect(flightScale({ kind: 'fit' }, at)).toBe(15.4);
    expect([flightScale({ kind: 'zoom', factor: 2 }, at), flightScale({ kind: 'zoom', factor: 0.5 }, at)]).toEqual([10, 23]);
  });
});
```
Create `web/src/ui/furniture.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { chevronAt, overSymbols } from './furniture';

describe('the off-screen chevron (design §4.4 F16)', () => {
  const inside = { left: 0, top: 0, right: 400, bottom: 300 };

  test('none while the selection is in sight; else on the edge toward it, pointing at it', () => {
    expect(chevronAt(inside, 200, 150, [], 28)).toBeNull();
    const right = chevronAt(inside, 900, 150, [], 28)!;
    expect([right.x, right.y, right.angle]).toEqual([386, 150, 0]);
    const up = chevronAt(inside, 200, -500, [], 28)!;
    expect(up.x).toBe(200);
    expect(up.y).toBeCloseTo(14, 9);
    expect(up.angle).toBeCloseTo(-Math.PI / 2, 9);
  });

  test('it steps along its edge, toward the centre, clear of a piece of furniture', () => {
    const low = chevronAt(inside, 900, 290, [{ left: 340, top: 200, right: 400, bottom: 300 }], 28)!;
    expect(low.x).toBeCloseTo(386, 9);
    expect(low.y).toBe(200 - 14 - 4);
  });

  test('past a stacked cluster, however its pieces are listed, and never out of its rectangle (M12)', () => {
    const [zoom, compass] = [{ left: 340, top: 140, right: 400, bottom: 196 }, { left: 340, top: 200, right: 400, bottom: 300 }];
    // Stepping above the compass lands on the zoom pair, which the first pass had already passed.
    expect(chevronAt(inside, 900, 440, [zoom, compass], 28)!.y).toBe(140 - 14 - 4);
    expect(chevronAt(inside, 900, 440, [compass, zoom], 28)!.y).toBe(140 - 14 - 4);
    const tall = chevronAt(inside, 900, 290, [{ left: 340, top: 10, right: 400, bottom: 300 }], 28)!;
    expect(tall.y).toBe(14);
  });
});

test('an instrument yields while a symbol stands under it (CD2)', () => {
  const ob = new Float32Array([10, 10, 30, 30, 500, 500, 520, 520]);
  expect(overSymbols({ left: 25, top: 25, right: 60, bottom: 60 }, ob, 2)).toBe(true);
  expect(overSymbols({ left: 40, top: 40, right: 60, bottom: 60 }, ob, 2)).toBe(false);
  // Only the first `count` boxes are symbols; the rest are the chrome's own.
  expect(overSymbols({ left: 505, top: 505, right: 510, bottom: 510 }, ob, 1)).toBe(false);
});
```
In `keys.test.ts`:
- `'each key is bound once…'` holds as it stands, once `f` leaves `KEY_PLAN`.
- Add:
```ts
  test('F flies to the selection, or fits the exercise area with nothing selected (F35)', () => {
    useStore.setState({ selection: null });
    press('f');
    expect(flight.asked).toEqual({ kind: 'fit' });
    useStore.setState({ selection: { kind: 'drone', id: 3 } });
    press('f');
    expect(flight.asked).toEqual({ kind: 'selection' });
    flight.asked = null;
  });
```
Run: `cd web && npm test -- flight furniture keys`
Expected: FAIL: the modules are missing.

- [ ] **Step 2: Implement the flight math and the furniture math**

Create `web/src/scene/flight.ts`:
```ts
import { tierOf } from '../ui/labels';
import type { StageRect } from '../ui/layout';
import { FIT_INSET } from './cameraMath';

/** An operator-requested camera move lasts at most this long, ms, eased out (design §4.12, F33; main §9 rule 8). */
export const FLY_MS = 400;
/** A drone left to a badge (the far tier) is flown to at this scale, m/px: the middle tier (`tierOf`: 5 < mpp ≤ 16). */
export const MID_TIER_MPP = 12;
/** Each zoom button's step (F16). */
export const ZOOM_STEP = 2;

/** What a fly asks for (F35, F16): the selection, a point (a ghost), a box (an area), the exercise area, or a zoom step. */
export type FlyGoal =
  | { kind: 'selection' }
  | { kind: 'point'; e: number; n: number }
  | { kind: 'box'; e0: number; n0: number; e1: number; n1: number }
  | { kind: 'fit' }
  | { kind: 'zoom'; factor: number };

/** Screen px per metre at a ground point: (∂x/∂e, ∂y/∂e, ∂x/∂n, ∂y/∂n). Exact on the map; the tangent in 3D. */
export type Jacobian = [number, number, number, number];

/** The ground offset, m, whose image is the screen offset (dx, dy), px. */
export function groundOffset(a: Jacobian, dx: number, dy: number): { de: number; dn: number } {
  const det = a[0] * a[3] - a[2] * a[1];
  return { de: (a[3] * dx - a[2] * dy) / det, dn: (a[0] * dy - a[1] * dx) / det };
}

/** Where the camera must look (the ground at the canvas's centre) for `goal` to stand (dx, dy) px from that centre. */
export function stageTarget(goal: { e: number; n: number }, a: Jacobian, dx: number, dy: number): { e: number; n: number } {
  const { de, dn } = groundOffset(a, dx, dy);
  return { e: goal.e - de, n: goal.n - dn };
}

/** The visible stage less the fit's inset (the lens bar's row, 24 px elsewhere): where a fly centres and the chevron stands. */
export function insetRect(v: StageRect): StageRect {
  return { left: v.left + FIT_INSET.left, top: v.top + FIT_INSET.top, right: v.right - FIT_INSET.right, bottom: v.bottom - FIT_INSET.bottom };
}

/** The inset centre's offset from the canvas's centre, px. */
export function insetCentre(canvasW: number, canvasH: number, visible: StageRect): { dx: number; dy: number } {
  const r = insetRect(visible);
  return { dx: (r.left + r.right) / 2 - canvasW / 2, dy: (r.top + r.bottom) / 2 - canvasH / 2 };
}

/** The scale a fly ends at, m/px (F35, R9). */
export function flightScale(
  goal: FlyGoal,
  at: { mpp: number; drone: boolean; insetW: number; insetH: number; fitMpp: number; minMpp: number; maxMpp: number },
): number {
  const clamp = (m: number) => Math.min(at.maxMpp, Math.max(at.minMpp, m));
  switch (goal.kind) {
    case 'selection':
      return at.drone && tierOf(at.mpp) === 'far' ? MID_TIER_MPP : at.mpp;
    case 'point':
      return at.mpp;
    case 'box':
      return clamp(1.25 * Math.max((goal.e1 - goal.e0) / at.insetW, (goal.n1 - goal.n0) / at.insetH));
    case 'fit':
      return clamp(at.fitMpp);
    case 'zoom':
      return clamp(at.mpp / goal.factor);
  }
}
```
Create `web/src/ui/furniture.ts`:
```ts
import type { StageRect } from './layout';

/** The off-screen chevron's button, px. */
export const CHEVRON_PX = 28;
/** Clear space between the chevron and a piece it steps past, px. */
const GAP_PX = 4;

/**
 * Where the off-screen chevron stands (F16): on `inside`'s edge toward (x, y), pointing at it (radians clockwise from
 * right), stepped along the edge toward the centre past each piece it meets; null while (x, y) is in sight.
 */
export function chevronAt(inside: StageRect, x: number, y: number, pieces: readonly StageRect[], size: number): { x: number; y: number; angle: number } | null {
  if (x >= inside.left && x <= inside.right && y >= inside.top && y <= inside.bottom) return null;
  const [cx, cy, half] = [(inside.left + inside.right) / 2, (inside.top + inside.bottom) / 2, size / 2];
  const [dx, dy] = [x - cx, y - cy];
  const sx = dx === 0 ? Infinity : ((dx > 0 ? inside.right - half : inside.left + half) - cx) / dx;
  const sy = dy === 0 ? Infinity : ((dy > 0 ? inside.bottom - half : inside.top + half) - cy) / dy;
  const s = Math.min(sx, sy);
  let [px, py] = [cx + dx * s, cy + dy * s];
  // On a side edge it steps up or down; on the top or bottom edge, left or right; again until clear of a stacked cluster.
  const side = sx <= sy;
  for (let pass = 0, moved = true; moved && pass <= pieces.length; pass++) {
    moved = false;
    for (const p of pieces) {
      if (px + half <= p.left || px - half >= p.right || py + half <= p.top || py - half >= p.bottom) continue;
      if (side) py = (p.top + p.bottom) / 2 > cy ? p.top - half - GAP_PX : p.bottom + half + GAP_PX;
      else px = (p.left + p.right) / 2 > cx ? p.left - half - GAP_PX : p.right + half + GAP_PX;
      moved = true;
    }
  }
  px = Math.min(inside.right - half, Math.max(inside.left + half, px));
  py = Math.min(inside.bottom - half, Math.max(inside.top + half, py));
  return { x: px, y: py, angle: Math.atan2(dy, dx) };
}

/** The chevron's step, run by the label driver after each canvas frame (L10): paused and still, nothing runs. */
export const chevronDriver = { update: null as (() => void) | null };

/** Whether box `b` meets any of the first `count` boxes in `ob` (x0, y0, x1, y1 each): a yielding instrument dims (CD2). */
export function overSymbols(b: StageRect, ob: Float32Array, count: number): boolean {
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    if (ob[o] < b.right && ob[o + 2] > b.left && ob[o + 1] < b.bottom && ob[o + 3] > b.top) return true;
  }
  return false;
}
```
Run: `cd web && npm test -- flight furniture`
Expected: PASS.

- [ ] **Step 3: The rig flies**

In `web/src/scene/CameraRig.tsx`, after `view`:
```ts
/** The camera move asked for (`asked`, begun on the next frame), and the one running. Never React state. */
export const flight = {
  asked: null as FlyGoal | null,
  goal: null as FlyGoal | null,
  start: 0,
  ms: 0,
  /** Where the camera looked, and its scale, when the move began. */
  fromE: 0,
  fromN: 0,
  fromMpp: 1,
  toMpp: 1,
  /** A zoom's or a fit's ground point, fixed at its start. */
  pointE: 0,
  pointN: 0,
  /** When the latest move ended (`performance.now()`), for the tests. */
  doneAt: 0,
};

/** Fly the camera (design §5, F35; F16): the move begins on the next frame (asked for, paused or not), and a hand on the map stops it. */
export function flyTo(goal: FlyGoal): void {
  flight.asked = goal;
  requestFrame();
}

/** Whether a move is asked for or running: the render-on-demand rule keeps frames coming meanwhile. */
export function flying(): boolean {
  return flight.asked !== null || flight.goal !== null;
}
```
Inside `CameraRig` (`requestFrame` from `./demand`; `reducedMotion` becomes `export function`):
- The last line of `useFrame`, `view.moving = tr.running;`, becomes
  `view.moving = tr.running || flying();`: the render pacer's `keepRendering` reads it, so a fly
  draws frame after frame, paused or not, and stops when it ends (8b-1).
- In the controls effect, beside the `change` listeners, a hand on the map stops a fly (F35):
  `const stop = () => { flight.asked = null; flight.goal = null; };`, added as a `'start'` listener
  to `map` and `orbit`, and removed in the cleanup.
- Hoist the `useMemo` factory into `function newRig()`, and `type Rig = ReturnType<typeof newRig>`.
- In `useFrame`, immediately before `if (!tr.running) settleControls(rig.shown === 'map' ? map : orbit);`,
  and so before the ring clamp (`clampToRing`), which runs after it:
  `if (!tr.running && rig.shown !== null) fly(rig, rig.shown === 'map' ? ortho : persp, width, height);`.
  `settleControls`' `controls.update()` dispatches `change` as the fly moves the camera, which asks
  for frames too.

Below the component:
```ts
const P0 = new Vector3();
const P1 = new Vector3();
const P2 = new Vector3();

/** Screen px per metre east and north at ground (e, n, u) through `camera` (matrices current). */
function jacobianAt(camera: THREE.Camera, e: number, n: number, u: number, width: number, height: number): Jacobian {
  P0.set(e, u, -n).project(camera);
  P1.set(e + 1, u, -n).project(camera);
  P2.set(e, u, -n - 1).project(camera);
  const [sx, sy] = [width / 2, -height / 2];
  return [(P1.x - P0.x) * sx, (P1.y - P0.y) * sy, (P2.x - P0.x) * sx, (P2.y - P0.y) * sy];
}

/** Where the goal stands now; null once the selection has left the display frame. */
function goalPoint(goal: FlyGoal): { e: number; n: number } | null {
  if (goal.kind === 'point') return goal;
  if (goal.kind === 'box') return { e: (goal.e0 + goal.e1) / 2, n: (goal.n0 + goal.n1) / 2 };
  if (goal.kind !== 'selection') return { e: flight.pointE, n: flight.pointN };
  const s = useStore.getState().selection;
  const c = frameCache;
  if (s?.kind === 'drone') {
    const i = findFleet(c.fleet, c.fleetCount, s.id);
    return i < 0 ? null : { e: c.fleet[i * FLEET_STRIDE + FLEET.e], n: c.fleet[i * FLEET_STRIDE + FLEET.n] };
  }
  const t = s ? findTrack(c.tracks, c.trackCount, s.origin, s.seq) : -1;
  return t < 0 ? null : { e: c.tracks[t * TRACK_STRIDE + TRACK.e], n: c.tracks[t * TRACK_STRIDE + TRACK.n] };
}

/** One frame of a fly (F35): begin one asked for, then ease toward the goal, re-read so a moving entity ends centred. */
function fly(rig: Rig, camera: THREE.OrthographicCamera | THREE.PerspectiveCamera, width: number, height: number): void {
  const onMap = camera === rig.ortho;
  const controls = onMap ? rig.map! : rig.orbit!;
  const mpp = onMap ? 1 / rig.ortho.zoom : mppAtDistance(rig.orbit!.getDistance(), height);
  const [te, tn, u] = [controls.target.x, -controls.target.z, controls.target.y];
  const { dx, dy } = insetCentre(width, height, stageBounds);
  if (flight.asked) {
    const goal = flight.asked;
    const inset = insetRect(stageBounds);
    const tile = rig.tile!;
    const fit = fitPose({ e: tile.center[0], n: -tile.center[2] }, tile.size, width, height, stageBounds, rig.maxMpp);
    const drone = useStore.getState().selection?.kind === 'drone';
    const here = groundOffset(jacobianAt(camera, te, tn, u, width, height), dx, dy);
    Object.assign(flight, {
      asked: null,
      goal,
      start: performance.now(),
      ms: reducedMotion() ? 0 : FLY_MS,
      fromE: te,
      fromN: tn,
      fromMpp: mpp,
      toMpp: flightScale(goal, { mpp, drone, insetW: inset.right - inset.left, insetH: inset.bottom - inset.top, fitMpp: fit.mpp, minMpp: MIN_MPP, maxMpp: rig.maxMpp }),
      // A zoom holds the ground at the inset centre; a fit centres the tile.
      pointE: goal.kind === 'fit' ? tile.center[0] : te + here.de,
      pointN: goal.kind === 'fit' ? -tile.center[2] : tn + here.dn,
    });
  }
  if (!flight.goal) return;
  const p = goalPoint(flight.goal);
  const t = flight.ms === 0 ? 1 : Math.min(1, (performance.now() - flight.start) / flight.ms);
  if (p) {
    const k = easeOutQuart(t);
    const a = jacobianAt(camera, te, tn, u, width, height).map((v) => (v * mpp) / flight.toMpp) as Jacobian;
    const to = stageTarget(p, a, dx, dy);
    const next = flight.fromMpp * (flight.toMpp / flight.fromMpp) ** k;
    const de = flight.fromE + (to.e - flight.fromE) * k - te;
    const dn = flight.fromN + (to.n - flight.fromN) * k - tn;
    controls.target.x += de;
    controls.target.z -= dn;
    camera.position.x += de;
    camera.position.z -= dn;
    if (onMap) {
      rig.ortho.zoom = 1 / next;
      rig.ortho.updateProjectionMatrix();
    } else {
      P0.subVectors(camera.position, controls.target).multiplyScalar(next / mpp);
      camera.position.copy(controls.target).add(P0);
    }
    camera.updateMatrixWorld();
  }
  if (t === 1 || !p) {
    flight.goal = null;
    flight.doneAt = performance.now();
  }
}
```
Import `Vector3`, the `./flight` names, `useStore`, `frameCache`, `findFleet`, `findTrack` and the
frame offsets. The ring clamp runs after `fly`, so a fly never shows past the ring. `main.tsx`
exposes `flight` as `window.__skeinFlight`.

`store.ts` gains `selectSeq: number` (0; counts the operator's selections, so R10's fly follows a
new selection and never a rename, which `follow` writes without `select`; M10), with `select`
setting `selectSeq: get().selectSeq + 1`. `pace.ts`'s `QUIET_KEYS` gains `'selectSeq'` (H3).

- [ ] **Step 4: F, the zoom buttons, the chevron and the yielding compass**

- In `keys.ts`, add
  `{ key: 'f', label: 'Fly to the selection, or fit the exercise area', run: () => flyTo(s.selection ? { kind: 'selection' } : { kind: 'fit' }) }`
  after `'p'`, and delete `f` from `KEY_PLAN`.
- In `icons.tsx`, after `ChevronRightIcon`:
  ```tsx
  export const ZoomInIcon = stroked(<path d="M8 3.5v9M3.5 8h9" />);
  export const ZoomOutIcon = stroked(<path d="M3.5 8h9" />);
  /** Fly to: a navigation arrow, never a target box or reticle (F7, design §4.12). */
  export const FlyToIcon = stroked(<path d="M13.5 2.5 2.5 7l4.75 1.75L9 13.5z" />);
  ```
- In `StageChrome.tsx`, the instruments become the zoom pair, then the compass and the scale bar,
  both with `data-yield`; `<OffscreenChevron />` goes after `<Toast />`; the doc comment names the
  zoom buttons (F16) and the yielding (CD2). The pair:
  ```tsx
        <div className="zoom" role="group" aria-label="Zoom" data-chrome>
          <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => flyTo({ kind: 'zoom', factor: ZOOM_STEP })}>
            <ZoomInIcon />
          </button>
          <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => flyTo({ kind: 'zoom', factor: 1 / ZOOM_STEP })}>
            <ZoomOutIcon />
          </button>
        </div>
  ```
- Create `web/src/ui/OffscreenChevron.tsx`:
  ```tsx
  import { useEffect, useRef } from 'react';
  import { flyTo, flying } from '../scene/CameraRig';
  import { requestFrame } from '../scene/demand';
  import { insetRect } from '../scene/flight';
  import { MARK, marks } from '../scene/marks';
  import { type Selection, useStore } from '../state/store';
  import { CHEVRON_PX, chevronAt, chevronDriver } from './furniture';
  import { ChevronRightIcon } from './icons';
  import { type StageRect, stageBounds } from './layout';
  import { FIGURE_MS } from './rates';

  /** The mark drawing `s` this frame, or −1. */
  function markOf(s: Selection): number {
    for (let i = 0; i < marks.count; i++) {
      const hit = s.kind === 'drone' ? marks.kind[i] === MARK.drone && marks.a[i] === s.id : marks.kind[i] === MARK.track && marks.a[i] === s.origin && marks.b[i] === s.seq;
      if (hit) return i;
    }
    return -1;
  }

  /** The other furniture in the visible stage, px in the canvas. */
  function piecesBeside(self: HTMLElement): StageRect[] {
    const stage = self.closest('.stage')!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('.visible-stage [data-chrome]')]
      .filter((e) => e !== self)
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ left: r.left - stage.left, top: r.top - stage.top, right: r.right - stage.left, bottom: r.bottom - stage.top }));
  }

  /**
   * The off-screen chevron (design §4.4 F16): furniture pointing at a selection out of sight, which a click flies to (F35).
   * It steps on the canvas's frames (`chevronDriver`, L10). A new selection out of sight is flown to once, two frames on,
   * when its card's bounds have landed (R10), unless a fly runs (M10). Each move asks a frame (`requestFrame`), as the
   * notice and the draw popover do: `watchChrome` sees it show or hide, not a transform, and the labels read the furniture
   * again at their next figures refresh (`readsFurniture`), which a paused canvas's owed frame brings.
   */
  export function OffscreenChevron() {
    const el = useRef<HTMLButtonElement>(null);
    useEffect(() => {
      let [seq, due, readAt, shown] = [useStore.getState().selectSeq, 0, -Infinity, ''];
      let pieces: StageRect[] = [];
      chevronDriver.update = () => {
        const b = el.current;
        const s = useStore.getState();
        if (!b) return;
        if (s.selectSeq !== seq) [seq, due] = [s.selectSeq, s.selection ? 2 : 0];
        const m = s.selection ? markOf(s.selection) : -1;
        const inside = insetRect(stageBounds);
        const [x, y] = m < 0 ? [NaN, NaN] : [marks.x[m], marks.y[m]];
        const out = m >= 0 && (x < inside.left || x > inside.right || y < inside.top || y > inside.bottom);
        if (due > 0) {
          due--;
          if (due === 0 && out && !flying()) flyTo({ kind: 'selection' });
          else requestFrame();
        }
        const now = performance.now();
        if (now - readAt >= FIGURE_MS) [pieces, readAt] = [piecesBeside(b), now];
        const at = m < 0 ? null : chevronAt(inside, x, y, pieces, CHEVRON_PX);
        const place = at === null || flying() ? '' : `translate(${Math.round(at.x - stageBounds.left - CHEVRON_PX / 2)}px, ${Math.round(at.y - stageBounds.top - CHEVRON_PX / 2)}px) rotate(${at.angle.toFixed(3)}rad)`;
        if (place === shown) return;
        shown = place;
        b.hidden = place === '';
        if (place) b.style.transform = place;
        requestFrame();
      };
      return () => {
        chevronDriver.update = null;
      };
    }, []);
    return (
      <button
        ref={el}
        type="button"
        className="offscreen-chevron"
        data-testid="offscreen-chevron"
        data-chrome
        hidden
        aria-label="Fly to the selection (F)"
        title="Fly to the selection (F)"
        onClick={() => flyTo({ kind: 'selection' })}
      >
        <ChevronRightIcon />
      </button>
    );
  }
  ```
- `LabelLayer.tsx`: `LabelDriver`'s `useFrame` calls `chevronDriver.update?.()` after
  `driver.update`, once the labels are placed on the frame's marks. In `readChrome`, inside the loop
  after the four `st.chrome[…]` writes, add:
  ```ts
    // An instrument that yields (the compass and the scale bar: CD2) dims while a symbol stands under it.
    if ('yield' in el.dataset) {
      const box = { left: st.chrome[o], top: st.chrome[o + 1], right: st.chrome[o + 2], bottom: st.chrome[o + 3] };
      const over = overSymbols(box, st.b.ob, st.b.obstacles - st.b.chrome) ? '1' : '0';
      if (el.dataset.over !== over) el.dataset.over = over;
    }
  ```
- In `app.css`, after `.instruments`:
  ```css
  /* The zoom pair (F16): two 28 px quiet buttons, stacked on the pill. */
  .zoom { display: flex; flex-direction: column; border-radius: 4px; overflow: hidden; background: var(--pill); }
  .zoom button { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: none; background: none; color: var(--control); cursor: pointer; }
  .zoom button:hover { background: var(--panel-raised); color: var(--text); }
  /* A yielding instrument over a symbol draws at DIM (palette.ts), so the symbol shows through (CD2). */
  [data-yield][data-over='1'] { opacity: 0.4; }
  /* The off-screen chevron (F16): a 28 px round button, turned toward the selection on the canvas's frames. */
  .offscreen-chevron { position: absolute; left: 0; top: 0; display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: var(--line-rule) solid var(--selection); border-radius: 50%; background: var(--pill); color: var(--selection); cursor: pointer; }
  ```

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 5: The smoke test**

Add to `web/e2e/frame.ts` (importing `EXTENTS` from `../src/scene/symbolGeometry` and the type `Locator`), for this test's
compass and Task 12's CD2 record:
```ts
/** How many drawn symbols' ink boxes (`EXTENTS`) meet `el`'s box: a yielding instrument's `data-over` is 1 when any do (L12, L19). */
export async function symbolsUnder(page: Page, el: Locator): Promise<number> {
  const [stage, box] = [(await page.getByTestId('stage').boundingBox())!, (await el.boundingBox())!];
  return page.evaluate(([b, ext]) => {
    const m = (window as unknown as { __skeinMarks: { count: number; visible: Uint8Array; cell: Uint8Array; x: Float32Array; y: Float32Array } }).__skeinMarks;
    let n = 0;
    for (let i = 0; i < m.count; i++) {
      const e = m.cell[i] * 4;
      if (m.visible[i] && m.x[i] + ext[e] < b.r && m.x[i] + ext[e + 2] > b.l && m.y[i] + ext[e + 1] < b.b && m.y[i] + ext[e + 3] > b.t) n++;
    }
    return n;
  }, [{ l: box.x - stage.x, t: box.y - stage.y, r: box.x - stage.x + box.width, b: box.y - stage.y + box.height }, Array.from(EXTENTS)] as const);
}
```
Append to `web/e2e/smoke.spec.ts` the **lists and instruments** test, which Tasks 4 and 5 extend.
Import `FIT_INSET` from `../src/scene/cameraMath` and `symbolsUnder` from `./frame`; add
`__skeinFlight: { asked: object | null; goal: object | null; doneAt: number }` and `mpp` on
`__skeinView` to the `Window` declaration:
```ts
/** The visible stage's inset centre, px in the stage: the point a fly centres. */
async function insetCentreOf(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate((inset) => {
    const v = window.__skeinStage;
    return { x: (v.left + inset.left + v.right - inset.right) / 2, y: (v.top + inset.top + v.bottom - inset.bottom) / 2 };
  }, FIT_INSET);
}

/** Drag the map by (dx, dy) from open ground, then let the frames settle before anything reads the marks (H8). */
async function dragMap(page: Page, dx: number, dy = 0): Promise<void> {
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const g = (await openGround(page))!;
  await page.mouse.move(stage.x + g.x, stage.y + g.y);
  await page.mouse.down();
  await page.mouse.move(stage.x + g.x + dx, stage.y + g.y + dy, { steps: 8 });
  await page.mouse.up();
  await framesSettled(page);
}

test('lists and instruments: F centres or fits, zoom steps by 2, a hand stops a fly; a covered selection is flown into sight; the chevron points and flies; the compass yields (F35, F16, CD2)', async ({ page }) => {
  // (est.) 24 s here: the load and one seek, then flies and drags in a paused scene, each drag settled.
  test.setTimeout(ciTimeout(24_000));
  const poll = { timeout: 20_000 };
  await atFiveTen(page);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const mpp = () => page.evaluate(() => window.__skeinView.mpp);
  const fit = await mpp();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(mpp, poll).toBeCloseTo(fit / 2, 3);
  // F brings the drone farthest from the inset centre there, at the scale shown.
  const c = await insetCentreOf(page);
  const far = await page.evaluate(([cx, cy]) => {
    const m = window.__skeinMarks;
    let best = { id: -1, d: -1 };
    for (let i = 0; i < m.count; i++) {
      const d = Math.hypot(m.x[i] - cx, m.y[i] - cy);
      if (m.kind[i] === 1 && m.visible[i] && d > best.d) best = { id: m.a[i], d };
    }
    window.__skeinStore.getState().select({ kind: 'drone', id: best.id });
    return best.id;
  }, [c.x, c.y]);
  await page.keyboard.press('f');
  const offCentre = async () => {
    const [p, q] = [await droneAt(page, far), await insetCentreOf(page)];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  await expect.poll(offCentre, poll).toBeLessThan(2);
  expect(await mpp()).toBeCloseTo(fit / 2, 3);
  // With nothing selected, F fits the exercise area.
  await page.keyboard.press('Escape');
  await page.keyboard.press('f');
  await expect.poll(mpp, poll).toBeCloseTo(fit, 3);
  // A wheel in the same task as F stops the fly before its first frame (the controls' `start`).
  const before = await page.evaluate(() => window.__skeinFlight.doneAt);
  await page.evaluate(() => {
    const canvas = document.querySelector('.scene canvas')!;
    window.__skeinStore.getState().select({ kind: 'drone', id: 1 });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));
    canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 1, clientX: 700, clientY: 400 }));
  });
  await expect.poll(() => page.evaluate(() => window.__skeinFlight.asked === null && window.__skeinFlight.goal === null), poll).toBe(true);
  expect(await page.evaluate(() => window.__skeinFlight.doneAt)).toBe(before);
  await page.keyboard.press('Escape');
  // A drone where the card will open (the canvas's last 320 px), clicked, is flown into sight.
  const inSight = async (id: number) => {
    const [p, v] = [await droneAt(page, id), await page.evaluate(() => window.__skeinStage)];
    return p.x >= v.left + FIT_INSET.left && p.x <= v.right - FIT_INSET.right && p.y >= v.top + FIT_INSET.top && p.y <= v.bottom - FIT_INSET.bottom;
  };
  const under = () =>
    page.evaluate((w) => {
      const m = window.__skeinMarks;
      for (let i = 0; i < m.count; i++) if (m.kind[i] === 1 && m.visible[i] && m.x[i] > w - 300 && m.x[i] < w - 40 && m.y[i] > 80 && m.y[i] < 600) return { id: m.a[i], x: m.x[i], y: m.y[i] };
      return null;
    }, stage.width);
  for (let k = 0; k < 6 && !(await under()); k++) await dragMap(page, -150);
  const d = (await under())!;
  // Clicked where it stands now, again until picked (the 8b C1 test's pattern): a runner can still be drawing.
  await expect(async () => {
    const p = await droneAt(page, d.id);
    await page.mouse.click(stage.x + p.x, stage.y + p.y);
    await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', `drone:${d.id}`, { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await expect.poll(() => inSight(d.id), poll).toBe(true);
  // Dragged off the stage, the chevron points at it, clear of every label; its click flies it back.
  await dragMap(page, -1200);
  await expect(page.getByTestId('offscreen-chevron')).toBeVisible(poll);
  await expect.poll(() => labelsOutside(page), poll).toEqual([]);
  await expect.poll(() => furnitureProblems(page), poll).toEqual([]);
  await page.getByTestId('offscreen-chevron').click();
  await expect.poll(() => inSight(d.id), poll).toBe(true);
  await expect(page.getByTestId('offscreen-chevron')).toBeHidden(poll);
  // Dragged under the compass, the drone shows through it; dragged off, `data-over` follows what stands under it.
  await framesSettled(page);
  const [compass, p] = [(await page.locator('.compass').boundingBox())!, await droneAt(page, d.id)];
  await dragMap(page, compass.x + compass.width / 2 - (stage.x + p.x), compass.y + compass.height / 2 - (stage.y + p.y));
  await expect(page.locator('.compass')).toHaveAttribute('data-over', '1', poll);
  await dragMap(page, -200, -200);
  await framesSettled(page);
  await expect(page.locator('.compass')).toHaveAttribute('data-over', (await symbolsUnder(page, page.locator('.compass'))) > 0 ? '1' : '0', poll);
});
```
Run: `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "lists and instruments"`,
three times for the timing, then the full `npm run smoke`.
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add web/e2e/frame.ts web/src/scene/flight.ts web/src/scene/flight.test.ts web/src/scene/CameraRig.tsx web/src/scene/pace.ts web/src/state/store.ts web/src/ui/furniture.ts web/src/ui/furniture.test.ts web/src/ui/OffscreenChevron.tsx web/src/ui/StageChrome.tsx web/src/ui/LabelLayer.tsx web/src/ui/keys.ts web/src/ui/keys.test.ts web/src/ui/icons.tsx web/src/ui/app.css web/src/main.tsx web/e2e/smoke.spec.ts
git commit -m "feat(web): fly-to and F, the zoom buttons and the off-screen chevron; a selection its card covers is flown into sight; the compass yields to symbols"
```

---

### Task 4: The list rail and the Tracks list, in every lens

The list slot opens on Tracks (design §3.1, §4.8). The panel shell is shared by Task 5's lists.
Rows are grouped by R7 and read at 1 Hz from the display frame, so the lenses drive them (F37,
R12). Search, sticky group headers, hover (R8), click or Enter to select and fly, ↑ ↓ Home End, `/`
and the Esc order.

**Files:**
- Create: `web/src/ui/{lists.ts,lists.test.ts,search.ts,search.test.ts,ListPanel.tsx,SymbolGlyph.tsx}`,
  `web/src/state/selection.ts`.
- Modify:
  - `web/src/state/store.ts`, `web/src/App.tsx`;
  - `web/src/ui/{ToolRail.tsx,keys.ts,keys.test.ts,icons.tsx,app.css}`;
  - `web/src/scene/{Symbols.tsx,Symbols.test.ts,palette.ts,symbolAtlas.ts,pace.ts,pace.test.ts}`;
  - `web/src/readability.test.ts`, `web/src/fontCoverage.test.ts`;
  - `web/e2e/{smoke.spec.ts,readability.spec.ts}`.

**Interfaces:**
- Consumes: `frameCache` (the lens's display frame, and its `lens` stamp from Task 2), `numberIndex`,
  `numberName`, `ownName`, `flyTo`, `trackCell`, `cellOf`, `SYMBOLS`, `EXTENTS`, `useSampled`, and the
  lists-and-instruments smoke test (Task 3).
- Produces:
  - `ui/lists.ts`: `ListPanel`, `LIST_HZ`, `ATTENTION_S`, `RowIcon`, `ListRow`, `ListGroup`,
    `ListModel`, `holdersOf`, `stepRows` and `trackModel`.
  - `state/selection.ts`, a leaf module (L13): `selectionKey` and `sameSelection`.
  - `ui/search.ts`: `rowMatches` and `filterGroups`.
  - `ui/ListPanel.tsx`: `ListSlot({ panel })` and `modelOf(panel, s, session)`.
  - `SymbolGlyph({ cell, ink, size })`, and `symbolAtlas.ts` exporting `DASH_PX`.
  - The store's `listPanel` (default `'tracks'`), `setListPanel`, `listQuery`, `setListQuery`,
    `hover` and `setHover`.
  - `COLORS.control`; `writeSymbols(…, f, hover?)`; `focusListSearch()`; the key `/`.
  - Icons: `TracksIcon`, `DronesIcon`, `AreasIcon` and `SearchIcon`.

- [ ] **Step 1: Write the failing tests**

Create `web/src/ui/lists.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { type FrameCache, newFrameCache } from '../scene/frameCache';
import { TRACK, TRACK_STRIDE, VEHICLE_STRIDE } from '../transport/frame';
import { stepRows, trackModel } from './lists';

/** A display frame of `tracks` (each a frame row), custody `links` and truth `vehicles`. */
function cache(tracks: number[][], links: number[][] = [], vehicles: number[][] = []): FrameCache {
  const c = newFrameCache();
  tracks.forEach((t, i) => c.tracks.set(t, i * TRACK_STRIDE));
  vehicles.forEach((v, i) => c.vehicles.set(v, i * VEHICLE_STRIDE));
  Object.assign(c, { trackCount: tracks.length, vehicleCount: vehicles.length, links: new Float32Array(links.flat()) });
  return c;
}

/** A track row: (origin, seq), its station number, `age` s since measured, and its slots. */
function track(origin: number, seq: number, number: number, age: number, slots = 1): number[] {
  const r = new Array<number>(TRACK_STRIDE).fill(0);
  Object.assign(r, { [TRACK.origin]: origin, [TRACK.seq]: seq, [TRACK.number]: number, [TRACK.age]: age, [TRACK.slots]: slots });
  return r;
}

const index = { first: new Map([[1, 0], [2, 995], [3, 0], [4, 0], [5, 0]]), identities: new Map() };
const tracks = [track(1, 0, 1, 1), track(1, 1, 2, 0.5), track(2, 0, 3, 3), track(2, 1, 4, 1, 2), track(3, 0, 5, 12)];
const links = [[5, 1, 0, 0], [6, 2, 1, 0], [7, 3, 0, 0]];

describe('the Tracks list (design §4.8, F23; R7)', () => {
  test('groups by the landed state: needs attention, held, not yet held; rows by number, with a note for the missing', () => {
    const m = trackModel(cache(tracks, links), 1000, 10, index, 'picture', null, 7);
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status} ${r.aside}`)])).toEqual([
      ['Needs attention', ['T003 unheld 3 s', 'T004 1 of 2 · D6 1 s', 'T005 stale 12 s 12 s']],
      ['Held', ['T001 held · D5 1 s']],
      ['Not yet held', ['T002 unheld 0 s']],
    ]);
    expect(m.note).toBe('At least 2 declared vehicles have no track');
    expect(m.groups[0].rows[0].select).toEqual({ kind: 'track', origin: 2, seq: 0 });
  });

  test("Truth adds the evaluator's column and the vehicles not in the picture, which fly to the ghost (F37)", () => {
    const vehicles = [[10, 20, 0, 0, 1, 0], [30, 40, 0, 0, -1, -1]];
    const m = trackModel(cache(tracks, links, vehicles), 1000, 10, index, 'truth', null, 7);
    expect(m.groups.find((g) => g.title === 'Held')!.rows[0].truth).toBe('V1');
    expect(m.groups.find((g) => g.title === 'Needs attention')!.rows[0].truth).toBe('—');
    const absent = m.groups.find((g) => g.title === 'Not in the picture')!.rows[0];
    expect([absent.name, absent.status, absent.select, absent.go]).toEqual(['V2', 'not in picture', null, { kind: 'point', e: 30, n: 40 }]);
  });

  test('the arrows step through the rows that select, clamped at the ends (F3)', () => {
    const rows = trackModel(cache(tracks, links), 1000, 10, index, 'picture', null, 7).groups.flatMap((g) => g.rows);
    expect(stepRows(rows, 'track:2.0', 'ArrowDown')?.name).toBe('T004');
    expect([stepRows(rows, 'track:2.0', 'ArrowUp')?.name, stepRows(rows, null, 'End')?.name, stepRows(rows, null, 'x')]).toEqual(['T003', 'T002', null]);
  });

  test("View as lists the drone's own tracks by its own names, and who it knows claims them (F37)", () => {
    const m = trackModel(cache([track(12, 28, 0, 2)], [[30, 12, 28, 0]]), 1000, 10, index, 'view', 12, 7);
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([['Known to D12', ['D12·#28 claimed by D30']]]);
    expect(m.note).toBeNull();
  });
});
```
Create `web/src/ui/search.test.ts`:
```ts
import { expect, test } from 'vitest';
import { rowMatches } from './search';

test('a search finds a track by its number or an identity it held, a drone by its name, an area by its words (design §4.8)', () => {
  const track = { name: 'T039', number: 39, ids: [{ origin: 12, seq: 26 }] };
  for (const q of ['T039', 't039', '039', '39', 'T03', 'T12.26', '12.26', 'D12 #26', 'D12·#26']) expect(rowMatches(track, q), q).toBe(true);
  for (const q of ['T12.2', '12.27', 'T040', 'D13 #26']) expect(rowMatches(track, q), q).toBe(false);
  expect([rowMatches({ name: 'D12', number: null, ids: [] }, 'd12'), rowMatches({ name: 'D12', number: null, ids: [] }, '12')]).toEqual([true, true]);
  expect(rowMatches({ name: 'Ridge watch', number: null, ids: [] }, 'ridge W')).toBe(true);
});
```
In `keys.test.ts`, add:
```ts
  test('/ opens the Tracks list for its search; Esc clears the search before the selection (design §5)', () => {
    useStore.setState({ listPanel: null, listQuery: '', selection: null });
    press('/');
    expect(useStore.getState().listPanel).toBe('tracks');
    useStore.setState({ listQuery: 'T03', selection: { kind: 'drone', id: 3 } });
    press('escape');
    expect([useStore.getState().listQuery, useStore.getState().selection]).toEqual(['', { kind: 'drone', id: 3 }]);
    press('escape');
    expect(useStore.getState().selection).toBeNull();
  });
```
In `Symbols.test.ts`:
- The worst-case test passes `{ kind: 'drone', id: 1 }` as the hover, and expects
  `SYMBOL_CAPACITY` to be `MAX_VEHICLES + 1 + MAX_DRONES + MAX_TRACKS + MAX_DRONES + 2 + 1`.
- Add:
```ts
  test("a list row's hover rings its entity in the control neutral, and adds nothing to the selection's own ring (R8)", () => {
    const c = fullFrame();
    const s = newSymbolScratch();
    const run = (selection: Selection | null, hover: Selection | null) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0 }, focusOn(c, selection), hover);
      return w;
    };
    const none = run(null, null).finish();
    const w = run(null, { kind: 'drone', id: 7 });
    expect(w.finish()).toBe(none + 1);
    expect([w.cell.getX(none), w.tint.getX(none)]).toEqual([cellOf('selection'), Math.fround(s.control.r)]);
    expect(run({ kind: 'drone', id: 7 }, { kind: 'drone', id: 7 }).finish()).toBe(none + 2);
  });
```

Run: `cd web && npm test -- lists search keys Symbols`
Expected: FAIL: the modules are missing.

- [ ] **Step 2: Implement the rows and the search**

Create `web/src/ui/lists.ts`:
```ts
import type { FrameCache } from '../scene/frameCache';
import type { FlyGoal } from '../scene/flight';
import { FRESH_S } from '../scene/palette';
import { cellOf, trackCell } from '../scene/symbolGeometry';
import type { Lens, Selection } from '../state/store';
import { LINK, LINK_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
import type { TrackId } from '../transport/types';
import { type NumberIndex, numberName, ownName } from './trackNames';

/** The list slot's panels (design §4.8). */
export type ListPanel = 'tracks' | 'drones' | 'areas';
/** Rows are read this often, Hz: a list re-sorts at most once a second (design §4.8). */
export const LIST_HZ = 1;
/** Unheld, short or unmeasured this long, s, a track needs the operator (F25; R7). */
export const ATTENTION_S = 10;

/** A row's mark, drawn by the map's own code: a symbol's atlas cell in its ink (a track's age, s), or an area's outline. */
export type RowIcon = { cell: number; ink: 'friendly' | 'truth' | number } | { weight: number; pending: boolean };

export interface ListRow {
  /** Unique within its panel: `track:39`, `own:12.28`, `vehicle:7`, `drone:12`, `area:2`. */
  key: string;
  /** What a click or Enter selects; null for a row that only flies (a ghost, an area). */
  select: Selection | null;
  /** Where a click or Enter flies. */
  go: FlyGoal;
  icon: RowIcon;
  name: string;
  mono: boolean;
  status: string;
  attention: boolean;
  aside: string;
  /** The Truth lens's evaluator column, `V4` or `—`; null in the other lenses. */
  truth: string | null;
  /** What a search matches besides the name (`rowMatches`): a track's number and every identity it held. */
  number: number | null;
  ids: TrackId[];
}

export interface ListGroup {
  id: string;
  title: string;
  rows: ListRow[];
}

/** A panel's rows: its entity count, its groups top to bottom (none empty), and a muted note. */
export interface ListModel {
  count: number;
  groups: ListGroup[];
  note: string | null;
}

const GHOST = cellOf('ghost');
const drones = (ids: number[]) => ids.map((d) => `D${d}`).join(' ');

/** The row a key moves to among the rows that select (a slot card's ↑ ↓ Home End, F3); null for another key. */
export function stepRows(rows: ListRow[], current: string | null, key: string): ListRow | null {
  const live = rows.filter((r) => r.select !== null);
  const i = live.findIndex((r) => selectionKey(r.select!) === current);
  const to = key === 'Home' ? 0 : key === 'End' ? live.length - 1 : key === 'ArrowDown' ? i + 1 : key === 'ArrowUp' ? i - 1 : NaN;
  return live.length === 0 || Number.isNaN(to) ? null : live[Math.max(0, Math.min(live.length - 1, to))];
}
const byNumber = (a: ListRow, b: ListRow) => (a.number ?? 0) - (b.number ?? 0) || a.key.localeCompare(b.key);

/** The drones holding track (origin, seq) in custody, handovers apart, in drone order; under View as, its claimers. */
export function holdersOf(links: Float32Array, origin: number, seq: number): number[] {
  const out: number[] = [];
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    if (links[i + LINK.origin] === origin && links[i + LINK.seq] === seq && links[i + LINK.kind] === 0) out.push(links[i + LINK.drone]);
  }
  return out;
}

/** The vehicle the evaluator counts track (origin, seq) as holding, `V4`, or `—`. */
function evaluatorOf(c: FrameCache, origin: number, seq: number): string {
  for (let v = 0; v < c.vehicleCount; v++) {
    const o = v * VEHICLE_STRIDE;
    if (c.vehicles[o + VEHICLE.holderOrigin] === origin && c.vehicles[o + VEHICLE.holderSeq] === seq) return `V${v + 1}`;
  }
  return '—';
}

/**
 * The Tracks list (design §4.8, F23, F37) from the display frame the lens filled: its groups by the landed state (R7);
 * Truth's evaluator column and vehicles not in the picture; under View as, the drone's own tracks and their claimers.
 */
export function trackModel(c: FrameCache, tick: number, hz: number, index: Pick<NumberIndex, 'first' | 'identities'>, lens: Lens, viewDrone: number | null, declared: number): ListModel {
  const [attention, held, young, known, absent]: ListRow[][] = [[], [], [], [], []];
  for (let i = 0; i < c.trackCount; i++) {
    const o = i * TRACK_STRIDE;
    const [origin, seq, number, age] = [c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq], c.tracks[o + TRACK.number], c.tracks[o + TRACK.age]];
    const holders = holdersOf(c.links, origin, seq);
    const high = c.tracks[o + TRACK.high] === 1;
    const base = { select: { kind: 'track' as const, origin, seq }, go: { kind: 'selection' as const }, mono: true, aside: `${Math.floor(age)} s` };
    const icon = { cell: trackCell(holders.length > 0, age > FRESH_S, high), ink: age };
    if (lens === 'view') {
      const status = holders.length > 0 ? `claimed by ${drones(holders)}` : 'unclaimed';
      known.push({ ...base, key: `own:${origin}.${seq}`, icon, name: ownName({ origin, seq }), status, attention: false, truth: null, number: null, ids: [{ origin, seq }] });
      continue;
    }
    const slots = c.tracks[o + TRACK.slots];
    const [stale, short] = [age >= ATTENTION_S, holders.length > 0 && holders.length < slots];
    const born = index.first.get(number);
    const fresh = holders.length === 0 && born !== undefined && (tick - born) / hz < ATTENTION_S;
    const needs = !fresh && (holders.length === 0 || stale || short);
    // The status says stale from FRESH_S, as the label does; the group waits for ATTENTION_S (L16).
    const status =
      holders.length === 0 ? 'unheld'
      : age > FRESH_S ? `stale ${Math.floor(age)} s`
      : short ? `${holders.length} of ${slots} · ${drones(holders)}`
      : `held · ${drones(holders)}`;
    const truth = lens === 'truth' ? evaluatorOf(c, origin, seq) : null;
    const ids = index.identities.get(number) ?? [{ origin, seq }];
    (needs ? attention : fresh ? young : held).push({ ...base, key: `track:${number}`, icon, name: numberName(number), status, attention: needs, truth, number, ids });
  }
  for (let v = 0; lens === 'truth' && v < c.vehicleCount; v++) {
    const o = v * VEHICLE_STRIDE;
    if (c.vehicles[o + VEHICLE.holderOrigin] >= 0) continue;
    const go = { kind: 'point' as const, e: c.vehicles[o + VEHICLE.e], n: c.vehicles[o + VEHICLE.n] };
    absent.push({ key: `vehicle:${v}`, select: null, go, icon: { cell: GHOST, ink: 'truth' }, name: `V${v + 1}`, mono: true, status: 'not in picture', attention: false, aside: '', truth: null, number: null, ids: [] });
  }
  const groups =
    lens === 'view'
      ? [{ id: 'known', title: `Known to D${viewDrone}`, rows: known }]
      : [
          { id: 'attention', title: 'Needs attention', rows: attention },
          { id: 'held', title: 'Held', rows: held },
          { id: 'young', title: 'Not yet held', rows: young },
          { id: 'absent', title: 'Not in the picture', rows: absent },
        ];
  const missing = declared - c.trackCount;
  const note = lens !== 'view' && missing > 0 ? `At least ${missing} declared vehicle${missing === 1 ? ' has' : 's have'} no track` : null;
  return { count: c.trackCount, groups: groups.filter((g) => g.rows.length > 0).map((g) => ({ ...g, rows: g.rows.sort(byNumber) })), note };
}
```

Create `web/src/state/selection.ts`, which imports nothing but the `Selection` type, so the store can
use it with no import cycle (L13):
```ts
import type { Selection } from './store';

/** A selection's key, as the inspector's `data-selected` and a row's `data-sel` give it: `drone:12`, `track:12.3`. */
export function selectionKey(s: Selection): string {
  return s.kind === 'drone' ? `drone:${s.id}` : `track:${s.origin}.${s.seq}`;
}

/** Whether two selections name the same drone or track. */
export function sameSelection(a: Selection, b: Selection | null): boolean {
  return b !== null && selectionKey(a) === selectionKey(b);
}
```
`lists.ts` imports `selectionKey` from it.

Create `web/src/ui/search.ts`:
```ts
import type { ListGroup, ListRow } from './lists';

/**
 * Whether `query` finds `row` (design §4.8; notes §4): a track by its number (`T039`, `039`, `39`, `T03`) or by an identity
 * it has held (`T12.26`, `12.26`, `D12 #26`, `D12·#26`); anything else by the words of its name. Case and spaces are ignored.
 */
export function rowMatches(row: Pick<ListRow, 'name' | 'number' | 'ids'>, query: string): boolean {
  const q = query.toLowerCase().replace(/\s+/g, '');
  const ident = /^[td]?(\d+)(?:\.|·?#)(\d+)$/.exec(q);
  if (ident) return row.ids.some((id) => id.origin === Number(ident[1]) && id.seq === Number(ident[2]));
  const digits = /^t?(\d+)$/.exec(q);
  if (digits && row.number !== null) return String(row.number).padStart(3, '0').startsWith(digits[1]) || String(row.number).startsWith(digits[1]);
  return row.name.toLowerCase().replace(/\s+/g, '').includes(q);
}

/** The groups with only the rows `query` finds, and none left empty; all of them for an empty query. */
export function filterGroups(groups: ListGroup[], query: string): ListGroup[] {
  if (query.trim() === '') return groups;
  return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => rowMatches(r, query)) })).filter((g) => g.rows.length > 0);
}
```

- [ ] **Step 3: The store, the keys, the hover ring**

`store.ts` gains, each documented:
- `listPanel: ListPanel | null` (the list slot's panel, `'tracks'` at the start; null collapsed) and
  `setListPanel: (listPanel) => set({ listPanel, listQuery: '' })`;
- `listQuery: string` (the open list's search, `''`) and `setListQuery`;
- `hover: Selection | null` (what a row's hover or focus rings on the map, never selected, R8) and
  `setHover`;
- `setSession` also resets `listQuery` and `hover`.
- In `SkeinState` the actions are methods (`setListPanel(listPanel: ListPanel | null): void;`,
  `setListQuery(query: string): void;`, `setHover(hover: Selection | null): void;`), so the
  declared-keys tripwire reads only the values.
- Classed for Task 8b (H3): `'listPanel'` and `'listQuery'` join `pace.ts`'s `QUIET_KEYS` (a panel
  that opens moves the visible stage, which asks its own frame through `publishStage`); `'hover'`
  joins `pace.test.ts`'s `DRAWN` (the ring).
- `fontCoverage.test.ts`'s `uses` map gains `'ui/lists.ts': 2`, with the reason "a track's name and
  a ghost's (`numberName`, `ownName`, `V2`), in the texts above" (H4).

`keys.ts`:
- Esc's `run` becomes
  `s.keysOpen ? s.setKeysOpen(false) : s.drawing ? s.setDrawing(false) : s.listQuery ? s.setListQuery('') : s.select(null)`,
  labelled `'Close the keys list, cancel a drawing, clear the search, or clear the selection'`.
- Add `{ key: '/', label: 'Search the open list', run: () => focusListSearch() }`, and delete `'/'`
  from `KEY_PLAN`.
- Add:
```ts
/**
 * `/` (design §5): the open list's search, Tracks when no list is open. At the laptop's size a card in the list slot gives
 * way to it, as its back control does.
 */
export function focusListSearch(): void {
  const s = useStore.getState();
  if (s.selection && typeof window !== 'undefined' && window.innerWidth < FRAME.compactBelowPx) s.select(null);
  if (s.listPanel === null) s.setListPanel('tracks');
  if (typeof document !== 'undefined') requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-testid="list-search"]')?.focus());
}
```

`palette.ts` `COLORS`, after `selection`:
`/** Controls that send nothing, and focus rings: a list row's hover ring on the map (R8). */ control: '#aab3bd',`.
`readability.test.ts`'s "the CSS tokens agree with the palette" pairs gain `['control', 'control']`.

`Symbols.tsx`: `SYMBOL_CAPACITY` gains `+ 1`; `newSymbolScratch` gains `control`;
`writeSymbols(w, c, s, station, f, hover: Selection | null = null)`, whose `useFrame` passes
`useStore.getState().hover`, importing `sameSelection` from `../state/selection`. After the selection block, with its
position lookups extracted into an
allocation-free `anchorOf(c, sel)` that both use:
```ts
  // A list row's hover (R8): the entity's ring in the focus ring's neutral, never the selection's white.
  const hovered = hover && !(selection && sameSelection(hover, selection)) ? anchorOf(c, hover) : null;
  if (hovered) w.put(hovered.x, hovered.y, hovered.z, CELL.selection, s.control, 1, 0);
```
`symbolAtlas.ts`: export `DASH_PX`.

Run: `cd web && npm test -- lists search keys Symbols`
Expected: PASS.

- [ ] **Step 4: The list slot**

Create `web/src/ui/SymbolGlyph.tsx`:
```tsx
import { DASH_PX } from '../scene/symbolAtlas';
import { BOX_PX, EXTENTS, SYMBOLS, type Shape } from '../scene/symbolGeometry';

const C = BOX_PX / 2;
const path = (s: Shape) => s.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') + (s.closed ? 'Z' : '');

/**
 * A map symbol drawn from the atlas's own shapes (`SYMBOLS`) for a list row or a card's header (M7). The view box is the
 * symbol's ink (`EXTENTS`) and strokes keep the atlas's widths, so no line thins under rule 9's 1.5 px. `ink` is a class
 * (`friendly`, `truth`: D2's selector test sees the friendly) or a track's ramp colour.
 */
export function SymbolGlyph({ cell, ink, size = 20 }: { cell: number; ink: string; size?: 20 | 28 }) {
  const spec = SYMBOLS[cell];
  const e = cell * 4;
  const [x0, y0] = [C + EXTENTS[e], C + EXTENTS[e + 1]];
  const named = ink === 'friendly' || ink === 'truth';
  return (
    <svg className={named ? `glyph ${ink}` : 'glyph'} style={named ? undefined : { color: ink }} width={size} height={size} viewBox={`${x0} ${y0} ${EXTENTS[e + 2] - EXTENTS[e]} ${EXTENTS[e + 3] - EXTENTS[e + 1]}`} aria-hidden="true">
      {spec.shapes.map((s, i) => (
        <path key={i} d={path(s)} fill={s.fill > 0 ? 'currentColor' : 'none'} fillOpacity={s.fill} stroke="currentColor" strokeWidth={s.width} vectorEffect="non-scaling-stroke" strokeDasharray={s.dashed ? DASH_PX.join(' ') : undefined} />
      ))}
      {spec.attention.map((s, i) => (
        <path key={`a${i}`} className="attention-mark" d={path(s)} fill="currentColor" />
      ))}
    </svg>
  );
}
```
A row's track glyph passes its ramp as `` `#${trackColorInto(scratch, ageS).getHexString()}` ``
(colours stay written only in `palette.ts`). CSS: `.glyph.friendly { color: var(--friendly); }`,
`.glyph.truth { color: var(--truth); }` and `.glyph .attention-mark { color: var(--attention); }`.
`readability.test.ts`'s `FRIENDLY_SELECTORS` gains `'.glyph.friendly'`: own assets, a drone's mark.

Create `web/src/ui/ListPanel.tsx`. Its parts:
- `modelOf(panel, s, session)` returns `trackModel(frameCache, s.curr?.tick ?? 0, session.tickHz, numberIndex(s.events), s.lens, s.viewDrone, session.vehicles)`
  for `'tracks'`; Task 5 adds the other two.
- `ListSlot({ panel })` is a `<section className="list-slot" data-testid="list-slot" data-panel={panel}>`:
  - its model is `useSampled(read, LIST_HZ, sameJson, drawnKey)`. `read` returns the model shown
    (kept in a ref) while `frameCache.lens` and `frameCache.viewDrone` differ from the store's, since
    the display frame is still the old lens's; otherwise it builds `modelOf(…)`. An effect on
    `` lensKey = `${lens}:${viewDrone}` `` checks the stamp each animation frame (at most 60) and sets
    a local `drawnKey = lensKey` once the scene has drawn for the new lens, so the list resamples on
    that frame and never shows a station number under View as (F37; M3);
  - it carries `data-lens={lens}`, for the name column's width (M8);
  - a `list-head` holds `<h2>` with the panel's title, and `data-testid="list-count"` reading
    `n`, or `m of n` while searching;
  - a `list-search` label holds `SearchIcon` and `<input type="search" data-testid="list-search">`
    (`aria-label` "Search tracks" and so on; Esc clears it and blurs, ↓ focuses the first row);
  - the `list-body` (`onKeyDown={moveFocus}`) holds `filterGroups(model.groups, listQuery)`, each a
    `list-group` section with an `<h3>` (title and count) over a `<ul>` of `Row`s, `current` when
    `row.select !== null && sameSelection(row.select, selection)`; then `model.note` as a `list-note`;
  - an effect on `selection` scrolls `[aria-current="true"]` into view (`block: 'nearest'`, notes
    §4.1).
- `TITLES` (`Tracks`, `Drones`, `Areas`) and placeholders (`T039, T12.26`, `D12`, `Name`).
- `moveFocus(e)` moves the focus among `button.list-row` on ↑ ↓ Home End (`preventDefault`), from
  the body only, so the keys act only while the list is focused.
- `Row`: `<button type="button" className="list-row" data-key={row.key} aria-current={current || undefined}>`
  holding `RowMark`, the name (`mono` when `row.mono`), the status (`attention` when
  `row.attention`), the evaluator's `truth` column when not null, and the `aside`. A click does
  `if (row.select) select(row.select); flyTo(row.select ? { kind: 'selection' } : row.go);`;
  pointer enter and focus call `setHover(row.select)`, pointer leave and blur `setHover(null)`.
- `RowMark`: `SymbolGlyph` for a symbol; for an area, a 20 px `svg.swatch` with
  `<path d="M3 15 9 5l8 6" />` stroked `var(--intent)` at the map's area widths
  (`LINE_PX.areaHighOutline` for weight 2, else `areaOutline`), dashed with `DASH_PX` when pending.

`App.tsx` reads `listPanel`, lays out `frameLayout(…, { list: listPanel !== null, card: selected })`,
and renders `{listPanel !== null && layout.card !== 'slot' && <ListSlot key={listPanel} panel={listPanel} />}`
after `<ToolRail />`.

`ToolRail.tsx`: `const PANELS: ListPanel[] = ['tracks'];` (Task 5 adds the others). Above Draw, one
`rail-button` per panel (`aria-label` and `title` its name, `aria-pressed={listPanel === p}`). A click
toggles the panel; at the laptop's size with a card, it first clears the selection and opens the
panel. Then `<hr className="rail-rule" />`. The `<nav>`'s `onKeyDown` moves the focus among its
buttons on ↑ ↓ Home End.

`icons.tsx`:
```tsx
/** Tracks: the unknown ground frame, a quatrefoil. */
export const TracksIcon = stroked(<path d="M8 2.25a2.6 2.6 0 0 1 2.75 2.9 2.6 2.6 0 0 1 2.9 2.85 2.6 2.6 0 0 1-2.9 2.85A2.6 2.6 0 0 1 8 13.75a2.6 2.6 0 0 1-2.75-2.9A2.6 2.6 0 0 1 2.35 8a2.6 2.6 0 0 1 2.9-2.85A2.6 2.6 0 0 1 8 2.25z" />);
/** Drones: the friendly air frame, an arch on its base. */
export const DronesIcon = stroked(<path d="M2.5 12.5V8a5.5 5.5 0 0 1 11 0v4.5z" />);
/** Areas: a watch area's outline. */
export const AreasIcon = stroked(<path d="M2.5 5.5 7 2.5l6.5 3-1.5 7.5-8 1z" />);
export const SearchIcon = stroked(<><circle cx="7" cy="7" r="4.25" /><path d="m10.25 10.25 3.25 3.25" /></>);
```

`app.css`, after `.inspector-head`:
```css
/* The list slot (design §4.8; notes §4.1): a 40 px header, a 32 px search, sticky 24 px group heads, 28 px rows. */
.list-slot { grid-column: 2; grid-row: 3; z-index: 2; display: flex; flex-direction: column; min-height: 0; background: var(--panel); border-right: var(--line-rule) solid var(--line); }
.list-head { flex: none; display: flex; align-items: center; justify-content: space-between; height: 40px; padding: 0 12px; font-size: 12px; line-height: 16px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.list-head h2 { margin: 0; font-size: 12px; line-height: 16px; font-weight: 600; }
.list-search { flex: none; display: flex; gap: 6px; align-items: center; height: 32px; margin: 0 12px 4px; padding: 0 8px; border: var(--line-rule) solid var(--line); border-radius: 4px; background: var(--bg); color: var(--muted); }
.list-search input { flex: 1; min-width: 0; border: none; background: none; font-size: 13px; line-height: 18px; color: var(--text); outline: none; }
.list-search:focus-within { border-color: var(--control); }
.list-body { flex: 1; min-height: 0; overflow-y: auto; }
.list-group h3 { position: sticky; top: 0; z-index: 1; display: flex; justify-content: space-between; height: 24px; margin: 0; padding: 4px 12px; background: var(--panel); font-size: 12px; line-height: 16px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.list-group ul { margin: 0; padding: 0; list-style: none; }
.list-row { display: grid; grid-template-columns: 20px 48px minmax(0, 1fr) auto auto; gap: 8px; align-items: center; width: 100%; height: 28px; padding: 0 12px; border: none; background: none; color: var(--text); text-align: left; font-size: 13px; line-height: 18px; cursor: pointer; }
/* The name column (M8): 48 px holds T1204 and D50; a drone's own names (D12·#28) need 64 px; an area's name takes the room. */
.list-slot[data-lens='view'] .list-row { grid-template-columns: 20px 64px minmax(0, 1fr) auto auto; }
.list-slot[data-panel='areas'] .list-row { grid-template-columns: 20px minmax(0, 1fr) auto auto auto; }
.list-row .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.list-row:hover, .list-row:focus-visible { background: var(--panel-raised); }
.list-row[aria-current='true'] { background: var(--line); }
.list-row .status { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
.list-row .status.attention { color: var(--attention); }
.list-row .aside, .list-row .truth { font-size: 12px; line-height: 16px; color: var(--muted); }
.list-note { margin: 8px 12px; font-size: 12px; line-height: 16px; color: var(--muted); }
.glyph .attention-mark { color: var(--attention); }
.rail-rule { width: 24px; margin: 4px 0; border: none; border-top: var(--line-rule) solid var(--line); }
```

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 5: The smoke test**

The list, open by default, covers the stage's left 272 px and moves the fit 136 px right at
1600 × 900 (M14). These existing smoke tests pick marks or points against the whole stage, and each
takes `__skeinStage`'s left edge (`v.left`) instead:
- the symbol-click test's picker (`const margin = 120`, line 667): `m.x[i] >= v.left + margin`;
- the tactical-map test's fit (line 1727): `10230 / Math.min(v.right - v.left - 48, stage.height - 80)`;
- the docked-card test's picker (line 1899): `m.x[i] > v.left + 120`;
- 8b's selection-ring test's picker (`x >= 120`, line 2765): `x >= v.left + 120`.
`grep -n "margin = 120\|> 120\|>= 120\|stage.width" web/e2e/smoke.spec.ts` lists them (the wheel
test's fractions, 0.4 to 0.6 of the width, and the pickers nearest the stage's middle stay clear of
the list). A capture spec that breaks takes the same edit (Task 12).

`readability.spec.ts`'s `friendlyPixels` picks the most isolated drone whose crop lies on the stage:
with the list open it can pick one under the list, whose crop then holds the list's pixels. Its
bounds become the visible stage's (`__skeinStage`: `m.x[i] < v.left + half`, `m.x[i] > v.right - half`,
and the same for `top` and `bottom`), so rule 2 is measured where drones are seen.

Smoke's `TestStore` gains `hover: object | null` (L17). Then extend the **lists and instruments**
test: its title gains `; the Tracks list: grouped 28 px
rows, hover selects nothing, a click selects and centres, / finds by number or identity (design
§4.8)`, its `(est.)` becomes 30 s, and after its compass step it adds:
```ts
  await page.keyboard.press('Escape');
  const slot = page.getByTestId('list-slot');
  await expect(slot).toHaveAttribute('data-panel', 'tracks', poll);
  const rows = slot.locator('button.list-row');
  await expect.poll(() => rows.count(), poll).toBeGreaterThan(0);
  expect((await rows.first().boundingBox())!.height).toBe(28);
  expect(await slot.locator('.list-group h3').first().textContent()).toMatch(/^(Needs attention|Held|Not yet held) \d+$/);
  // Hover: a ring on the map, nothing selected.
  await rows.first().hover();
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().hover), poll).not.toBeNull();
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
  // Click: selected and flown to the inset centre.
  const key = (await rows.first().getAttribute('data-key'))!;
  await rows.first().click();
  const sel = await page.evaluate(() => window.__skeinStore.getState().selection as { origin: number; seq: number });
  const offCentre = async () => {
    const [q, m] = [await insetCentreOf(page), await page.evaluate(([o, s]) => {
      const k = window.__skeinMarks;
      for (let i = 0; i < k.count; i++) if (k.kind[i] === 2 && k.a[i] === o && k.b[i] === s) return { x: k.x[i], y: k.y[i] };
      return { x: NaN, y: NaN };
    }, [sel.origin, sel.seq])];
    return Math.hypot(m.x - q.x, m.y - q.y);
  };
  await expect.poll(offCentre, poll).toBeLessThan(2);
  await expect(slot.locator(`[data-key="${key}"]`)).toHaveAttribute('aria-current', 'true', poll);
  // `/`, then the identity finds that one row; its number does too; Esc clears the search, then the selection.
  await page.keyboard.press('/');
  await expect(page.getByTestId('list-search')).toBeFocused();
  await page.keyboard.type(`${sel.origin}.${sel.seq}`);
  await expect(slot.locator(`[data-key="${key}"]`)).toBeVisible(poll);
  await page.getByTestId('list-search').fill(key.replace('track:', ''));
  await expect(slot.locator(`[data-key="${key}"]`)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('list-search')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', 'none');
  // ↓ moves the focus through the rows; Enter selects.
  await rows.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('panel')).not.toHaveAttribute('data-selected', 'none', poll);
```
Run: `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "lists and instruments"`,
three times for the timing, then the full `npm run smoke`.
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add web/src/ui/lists.ts web/src/ui/lists.test.ts web/src/ui/search.ts web/src/ui/search.test.ts web/src/ui/ListPanel.tsx web/src/ui/SymbolGlyph.tsx web/src/state/store.ts web/src/App.tsx web/src/ui/ToolRail.tsx web/src/ui/keys.ts web/src/ui/keys.test.ts web/src/ui/icons.tsx web/src/ui/app.css web/src/scene/Symbols.tsx web/src/scene/Symbols.test.ts web/src/scene/palette.ts web/src/scene/symbolAtlas.ts web/src/scene/pace.ts web/src/scene/pace.test.ts web/src/state/selection.ts web/src/readability.test.ts web/src/fontCoverage.test.ts web/e2e/smoke.spec.ts web/e2e/readability.spec.ts
git commit -m "feat(web): the Tracks list, open by default: grouped by what needs the operator, searched by number or identity, hovered and flown to; the lenses drive it"
```

---

### Task 5: The Drones and Areas lists, and the lists' information boundary

Design §4.8 and F23. The Drones panel shows every drone's task and opens its WHY in one click. The
Areas panel frames an area. The M1c poison tests extend to the lists (build notes §7; M2 §10).

**Files:**
- Modify: `web/src/ui/{lists.ts,lists.test.ts,ListPanel.tsx,ToolRail.tsx}`, `web/src/scene/viewLens.test.ts`,
  `web/src/fontCoverage.test.ts`, `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `droneState`, `droneCell`, `altitudeText`, `contains` (`reasonText.ts`),
  `priorityLabel`, `stageAreas` and `areaSources`, `findTrack`, `trackName`.
- Produces: `GUARD_WINDOW_S`, `droneModel(c, events, tick, hz)` and `areaModel(shown, c)`; the rail's
  Drones and Areas buttons.

- [ ] **Step 1: Write the failing tests**

Append to `lists.test.ts`, extending the `cache` helper with a `fleet` argument (rows of
`FLEET_STRIDE`, with `fleetAgl`) and a `drones` argument (activity codes, by id from 1):
```ts
describe('the Drones and Areas lists (design §4.8, F23)', () => {
  test("drones by what needs the operator, then custody, searching, idle; each with its task and height", () => {
    const c = cache([track(2, 0, 3, 1)], [[1, 2, 0, 0]]);
    setFleet(c, [[1, 100, 100, 400, 0.2], [2, 900, 900, 400, 0.2], [3, 50, 50, 300, 0.2]], [250, 180, 0], [ACTIVITY_CODE.Custody, ACTIVITY_CODE.Search, ACTIVITY_CODE.Idle]);
    const guard: SimEvent = { tick: 950, kind: { ClearanceGuard: { drone: 2 } } };
    const m = droneModel(c, [guard], 1000, 10);
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status} ${r.aside}`)])).toEqual([
      ['Needs attention', ['D2 guard 5 s ago · searching 180 m']],
      ['Custody', ['D1 holding T003 250 m']],
      ['Idle', ['D3 idle 0 m']],
    ]);
    // A guard 60 s back no longer counts.
    expect(droneModel(c, [{ ...guard, tick: 400 }], 1000, 10).groups[0].title).toBe('Custody');
  });

  test('areas: the operator\'s newest first, then the scenario\'s, with their rank, the drones inside, and a box to fly to', () => {
    const c = cache([]);
    setFleet(c, [[1, 150, 150, 400, 0], [2, 900, 900, 400, 0]], [0, 0], [0, 0]);
    const square = (name: string, priority: number, x: number) => ({ name, priority, polygon: [{ e: x, n: 0 }, { e: x + 300, n: 0 }, { e: x + 300, n: 300 }, { e: x, n: 300 }] });
    const m = areaModel([{ area: square('Valley', 1, 0), state: 'scenario' }, { area: square('Ridge watch', 2, 0), state: 'applied' }, { area: square('Wash', 2, 600), state: 'pending' }], c);
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status} ${r.aside}`)])).toEqual([
      ['Operator', ['Wash pending 0 inside', 'Ridge watch P1 1 inside']],
      ['Scenario', ['Valley P2 1 inside']],
    ]);
    expect(m.groups[1].rows[0].go).toEqual({ kind: 'box', e0: 0, n0: 0, e1: 300, n1: 300 });
  });
});
```
where:
```ts
function setFleet(c: FrameCache, fleet: number[][], agl: number[], activity: number[]): void {
  fleet.forEach((f, i) => c.fleet.set(f, i * FLEET_STRIDE));
  activity.forEach((a, i) => (c.drones[i * DRONE_STRIDE + DRONE.activity] = a));
  c.fleetAgl.set(agl);
  Object.assign(c, { fleetCount: fleet.length, droneCount: activity.length });
}
```
Append to `web/src/scene/viewLens.test.ts`:
```ts
describe('the lists read the display frame the lens fills (F37; build notes §7, M2 §10)', () => {
  const noIndex = { first: new Map(), identities: new Map() };
  const rows = (c: FrameCache, lens: Lens) => JSON.stringify([trackModel(c, 100, 10, noIndex, lens, 2, 12), droneModel(c, [], 100, 10)]);

  test('under View as no station or truth value reaches a row', () => {
    expect(rows(show('view', result).c, 'view')).not.toMatch(/123456|65432|98765|777|778/);
  });

  test("under Picture the display frame holds no truth for a row to show; Truth's does (a positive control)", () => {
    // Read as Truth would read it, so the check is on the Picture frame's data, not on trackModel's lens switch (M2).
    expect(rows(show('picture', null, null).c, 'truth')).not.toMatch(/"truth":"V|not in picture/);
    expect(rows(show('truth', null, null).c, 'truth')).toMatch(/"truth":"V1"/);
  });
});
```
Run: `cd web && npm test -- lists viewLens`
Expected: FAIL, with `droneModel` and `areaModel` missing.

- [ ] **Step 2: Implement**

Append to `lists.ts`:
```ts
/** A clearance-guard event this recent, s, puts a drone under Needs attention (design §4.8). */
export const GUARD_WINDOW_S = 60;

/** The Drones list (design §4.8, F23): a guard in the last 60 s, custody, searching, idle; each drone's task and height. */
export function droneModel(c: FrameCache, events: SimEvent[], tick: number, hz: number): ListModel {
  const guards = new Map<number, number>();
  for (const e of events) if ('ClearanceGuard' in e.kind && e.tick <= tick && tick - e.tick < GUARD_WINDOW_S * hz) guards.set(e.kind.ClearanceGuard.drone, e.tick);
  const groups: Record<'attention' | DroneState, ListRow[]> = { attention: [], custody: [], handover: [], search: [], idle: [] };
  for (let i = 0; i < c.fleetCount; i++) {
    const id = c.fleet[i * FLEET_STRIDE + FLEET.id];
    const state = droneState(id >= 1 && id <= c.droneCount ? c.drones[(id - 1) * DRONE_STRIDE + DRONE.activity] : 0);
    let held = 'its track';
    for (let l = 0; l + LINK_STRIDE <= c.links.length; l += LINK_STRIDE) {
      if (c.links[l + LINK.drone] !== id) continue;
      const id2 = { origin: c.links[l + LINK.origin], seq: c.links[l + LINK.seq] };
      const t = findTrack(c.tracks, c.trackCount, id2.origin, id2.seq);
      held = trackName(id2, t < 0 ? null : c.tracks[t * TRACK_STRIDE + TRACK.number]);
      break;
    }
    const task = state === 'custody' ? `holding ${held}` : state === 'handover' ? `handing over ${held}` : state === 'search' ? 'searching' : 'idle';
    const guard = guards.get(id);
    const status = guard === undefined ? task : `guard ${Math.floor((tick - guard) / hz)} s ago · ${task}`;
    const row: ListRow = { key: `drone:${id}`, select: { kind: 'drone', id }, go: { kind: 'selection' }, icon: { cell: droneCell(state), ink: 'friendly' }, name: `D${id}`, mono: true, status, attention: guard !== undefined, aside: altitudeText(c.fleetAgl[i]), truth: null, number: null, ids: [] };
    groups[guard !== undefined ? 'attention' : state].push(row);
  }
  const list = [
    { id: 'attention', title: 'Needs attention', rows: groups.attention },
    { id: 'custody', title: 'Custody', rows: [...groups.custody, ...groups.handover].sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true })) },
    { id: 'search', title: 'Searching', rows: groups.search },
    { id: 'idle', title: 'Idle', rows: groups.idle },
  ];
  return { count: c.fleetCount, groups: list.filter((g) => g.rows.length > 0), note: null };
}

/** The Areas list (design §4.8): the operator's (newest first) and the scenario's; rank, drones inside, a box to fly to. */
export function areaModel(shown: ShownArea[], c: FrameCache): ListModel {
  const rows = shown.map((a, i): ListRow => {
    const p = a.area.polygon;
    let inside = 0;
    for (let k = 0; k < c.fleetCount; k++) if (contains(p, { e: c.fleet[k * FLEET_STRIDE + FLEET.e], n: c.fleet[k * FLEET_STRIDE + FLEET.n] })) inside++;
    const [es, ns] = [p.map((v) => v.e), p.map((v) => v.n)];
    const go = { kind: 'box' as const, e0: Math.min(...es), n0: Math.min(...ns), e1: Math.max(...es), n1: Math.max(...ns) };
    const status = a.state === 'pending' ? 'pending' : priorityLabel(a.area.priority);
    return { key: `area:${i}`, select: null, go, icon: { weight: a.area.priority, pending: a.state === 'pending' }, name: a.area.name, mono: false, status, attention: false, aside: `${inside} inside`, truth: null, number: null, ids: [] };
  });
  const operator = rows.filter((_, i) => shown[i].state !== 'scenario').reverse();
  const scenario = rows.filter((_, i) => shown[i].state === 'scenario');
  const groups = [{ id: 'operator', title: 'Operator', rows: operator }, { id: 'scenario', title: 'Scenario', rows: scenario }];
  return { count: rows.length, groups: groups.filter((g) => g.rows.length > 0), note: null };
}
```
(Add the imports: `DRONE`, `DRONE_STRIDE`, `FLEET`, `FLEET_STRIDE`, `droneState`, `type DroneState`,
`droneCell`, `altitudeText`, `contains`, `priorityLabel`, `ShownArea`, `SimEvent` and `trackName`.)

In `ListPanel.tsx` `modelOf`:
- `'drones'` returns `droneModel(frameCache, s.events, tick, session.tickHz)`;
- `'areas'` returns `areaModel(stageAreas(session.scenario.areas ?? [], areaSources(s)), frameCache)`:
  under View as, the drone's own copy of the intent (R12).

`ToolRail.tsx`: `PANELS` becomes `['tracks', 'drones', 'areas']`. `fontCoverage.test.ts`'s `uses`
map reads `'ui/lists.ts': 3`, "and a drone's" joining its reason (H4).

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke test**

Extend the **lists and instruments** test: its title gains `; the Drones and Areas lists; Truth's
column and View as's own tracks (F23, F37)`, its `(est.)` becomes 40 s, and after its Tracks steps it
adds:
```ts
  // The Drones and Areas lists; no name overflows its column (M8).
  await page.keyboard.press('Escape');
  const overflow = () => slot.locator('.list-row .name').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).length);
  await page.getByRole('button', { name: 'Drones' }).click();
  await expect(slot).toHaveAttribute('data-panel', 'drones', poll);
  await expect.poll(() => slot.locator('button.list-row').count(), poll).toBe(50);
  await slot.locator('button.list-row', { hasText: /holding T\d{3,}/ }).first().click();
  await expect(page.getByTestId('reason')).toBeVisible(poll);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Areas' }).click();
  await expect(slot.locator('.list-row .status').first()).toHaveText(/^(P1|P2|pending)$/, poll);
  await expect(slot.locator('.list-row .aside').first()).toHaveText(/^\d+ inside$/, poll);
  expect(await overflow()).toBe(0);
  // Truth: the evaluator's column.
  await page.getByRole('button', { name: 'Tracks' }).click();
  await page.keyboard.press('2');
  await expect.poll(() => slot.locator('.list-row .truth').count(), poll).toBeGreaterThan(0);
  await expect(slot.locator('.list-row .truth').first()).toHaveText(/^(V\d+|—)$/, poll);
  // View as: the drone's own tracks, never a T name.
  await page.keyboard.press('1');
  await page.getByRole('button', { name: 'Drones' }).click();
  await slot.locator('button.list-row', { hasText: /holding T/ }).first().click();
  await page.keyboard.press('3');
  await page.getByRole('button', { name: 'Tracks' }).click();
  await expect(slot.locator('.list-group h3').first()).toHaveText(/^Known to D\d+ \d+$/, poll);
  for (const name of await slot.locator('.list-row .name').allTextContents()) expect(name).toMatch(/^(D\d+|GS)·#\d+$/);
  expect(await overflow()).toBe(0);
  await page.keyboard.press('1');
```
Run: `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "lists and instruments"`,
three times for the timing, then the full smoke suite.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/lists.ts web/src/ui/lists.test.ts web/src/ui/ListPanel.tsx web/src/ui/ToolRail.tsx web/src/scene/viewLens.test.ts web/src/fontCoverage.test.ts web/e2e/smoke.spec.ts
git commit -m "feat(web): the Drones and Areas lists: every drone's task and height, each area's rank and drones inside; the lists keep to the lens's knowledge"
```

---

### Task 6: The card, and the drone card

The card (design §4.7): a header, a summary, a facts grid, sections and an action bar. The drone
card (F20), with WHY restyled (F21): the choice first, and its math under "Show factors" (R14).

**Files:**
- Create: `web/src/ui/{cardText.ts,cardText.test.ts,Card.tsx}`.
- Modify: `web/src/ui/{DronePanel.tsx,TrackPanel.tsx,app.css}`, `web/src/state/store.ts`,
  `web/src/scene/pace.ts`, `web/e2e/{smoke.spec.ts,capture-m1-5.spec.ts}`.

**Interfaces:**
- Consumes: `speedText`, `whyRows`, `choiceOf`, `reasonText`, `slotName`, `namesOf`, `ownName`,
  `gridText`, `localText`, `utmFrameOf`, `findFleet`, `SymbolGlyph`, `droneCell`, `droneState`,
  `ACTIVITY_CODE`, `flyTo`, `session.forecast_s`, and the cards and lists-and-instruments smoke tests.
- Produces:
  - `ui/cardText.ts`: `MIN_HEADING_SPEED`, `droneSummary`, `trackSummary`, `heldSince`,
    `fromGsText`, `altitudeFact`, `motionText` and `agoFact`.
  - `ui/Card.tsx`: `CardHead`, `Facts` (each fact `data-fact`), `CardSection` and `CardActions`.
  - The store's `factorsOpen: { drone: boolean }` and `toggleFactors(kind)`.

- [ ] **Step 1: Write the failing tests**

Create `web/src/ui/cardText.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import type { DecisionRecord, SimEvent } from '../transport/types';
import { agoFact, altitudeFact, droneSummary, fromGsText, heldSince, motionText, trackSummary } from './cardText';
import { ownName } from './trackNames';

const slot = { track: { origin: 12, seq: 3 }, index: 0 };
const hold = { Hold: { slot, priority: 1, visibility: 0.72, travel: 1, continuity: 0.05, score: 0.756 } };
const record = (r: Partial<DecisionRecord>): DecisionRecord => ({
  activity: 'Custody', target: null, slot, reason: { Won: { slot, from: 4 } }, last_change_tick: 2350,
  alternatives: [hold], chosen: 0, claims: [], nis: null, ...r,
});
const name = () => 'T039';

describe('the summaries say it plainly before the math (design §4.7, F20)', () => {
  test('a drone: what it does, since when and why, and its line-of-sight forecast', () => {
    expect(droneSummary(record({}), 10, 20, name)).toBe('Holding T039 since T+03:55, when it outbid D4. It expects to see it about 72 % of the next 20 s, weighted by range.');
    // Under View as the card names the track as the drone knows it, never by a station number (M16).
    expect(droneSummary(record({}), 10, 20, ownName)).toMatch(/^Holding D12·#3 since T\+03:55/);
    expect(droneSummary(record({ reason: { Won: { slot, from: null } } }), 10, 20, name)).toMatch(/^Holding T039 since T\+03:55, which nobody else held\./);
    expect(droneSummary(record({ activity: 'Handover', reason: { Outbid: { by: 9, los_loss_s: 4 } } }), 10, 20, name)).toBe('Handing T039 over to D9 since T+03:55; it watches until D9 reports.');
    expect(droneSummary(record({ activity: 'Search', slot: null, reason: 'ReachedCell', chosen: null }), 10, 20, name)).toBe('Searching since T+03:55. Its search cell was observed; chose the next.');
    expect(droneSummary(record({ activity: 'Idle', reason: 'None' }), 10, 20, name)).toBe('No decision yet.');
  });

  test('a track: its holders since their earliest win, short of its slots, then its last measurement and motion', () => {
    const t = { holders: [37, 30], slots: 2, age: 0.24, speed: 8.2, heading: 44 };
    expect(trackSummary(t, 1890, 10)).toBe('Held by D37 and D30 since T+03:09. Last measured 0.2 s ago, moving NE at 8 m/s.');
    expect(trackSummary({ ...t, holders: [37] }, null, 10)).toBe('Held by D37, 1 of its 2 slots. Last measured 0.2 s ago, moving NE at 8 m/s.');
    expect(trackSummary({ ...t, holders: [], speed: 0.2 }, null, 10)).toBe('Unheld. Last measured 0.2 s ago, stationary.');
  });

  test("the held-since tick is the earliest of the custodians' latest wins on the number, and unknown when one has none", () => {
    const win = (tick: number, drone: number, number: number): SimEvent => ({ tick, kind: { Custody: { drone, track: { origin: 1, seq: 1 }, from: null, number } } });
    const events = [win(1000, 37, 39), win(1890, 30, 39), win(2000, 37, 39), win(2100, 5, 40)];
    expect(heldSince(events, 39, [37, 30], 3000)).toBe(1890);
    expect(heldSince(events, 39, [37, 30], 1900)).toBe(1000);
    expect(heldSince(events, 39, [37, 12], 3000)).toBeNull();
  });

  test('the facts: from the station, height, motion, age', () => {
    expect(fromGsText({ e: 0, n: 0 }, { e: 400, n: 400 })).toBe('570 m · 045° grid');
    expect(fromGsText({ e: 0, n: 0 }, { e: -4200, n: 0 })).toBe('4.2 km · 270° grid');
    expect(altitudeFact(249.4, 861.2)).toBe('249 m AGL · 861 m MSL');
    expect([motionText(8.2, 44.6), motionText(0.2, 44)]).toEqual(['8 m/s · 045° grid', '0 m/s']);
    expect(agoFact(0.46)).toBe('0.4 s ago');
  });
});
```
Run: `cd web && npm test -- cardText`
Expected: FAIL: the module is missing.

- [ ] **Step 2: Implement the texts**

Create `web/src/ui/cardText.ts`:
```ts
import type { DecisionRecord, SimEvent, TrackId, Vec2 } from '../transport/types';
import { formatClock } from './format';
import { reasonText } from './reasonText';

/*
 * The card's words (design §4.7, F20): fixed templates filled from the decision record, the track layer and the event log,
 * and nothing else (notes §4). Pure, so each has its test. Bearings are grid bearings (notes §5).
 */

/** Slower than this, m/s, a track or a drone has no heading worth giving. */
export const MIN_HEADING_SPEED = 0.5;

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const grid = (deg: number) => `${String(Math.round(((deg % 360) + 360) % 360) % 360).padStart(3, '0')}° grid`;
const and = (ids: number[]) => (ids.length === 1 ? `D${ids[0]}` : `${ids.slice(0, -1).map((d) => `D${d}`).join(', ')} and D${ids[ids.length - 1]}`);

/**
 * The drone card's summary: what it does, since when and why, and what its choice expects to see. `visibility` is the
 * range-weighted fraction of the track's forecast path a sensor there observes (`observe.rs`), so the words say so (M5).
 */
export function droneSummary(r: DecisionRecord, hz: number, forecastS: number, name: (id: TrackId) => string): string {
  const since = formatClock(r.last_change_tick, hz);
  const held = r.slot ? name(r.slot.track) : 'its track';
  const why = r.reason;
  const chosen = r.chosen === null ? undefined : r.alternatives[r.chosen];
  switch (r.activity) {
    case 'Custody': {
      const how =
        typeof why === 'object' && 'Won' in why ? (why.Won.from === null ? ', which nobody else held' : `, when it outbid D${why.Won.from}`)
        : typeof why === 'object' && 'LeaseExpired' in why ? ', whose claim had lapsed'
        : '';
      const sight = chosen && 'Hold' in chosen ? ` It expects to see it about ${Math.round(chosen.Hold.visibility * 100)} % of the next ${forecastS} s, weighted by range.` : '';
      return `Holding ${held} since ${since}${how}.${sight}`;
    }
    case 'Handover': {
      const by = typeof why === 'object' && 'Outbid' in why ? `D${why.Outbid.by}` : 'another drone';
      return `Handing ${held} over to ${by} since ${since}; it watches until ${by} reports.`;
    }
    case 'Search':
    case 'Patrol':
      return `Searching since ${since}. ${reasonText(why, r.activity, name)}.`;
    default:
      return 'No decision yet.';
  }
}

/** The track card's summary: who holds it and since when, then its last measurement and motion. */
export function trackSummary(t: { holders: number[]; slots: number; age: number; speed: number; heading: number }, since: number | null, hz: number): string {
  const moving = t.speed < MIN_HEADING_SPEED ? 'stationary' : `moving ${POINTS[Math.round(t.heading / 45) % 8]} at ${Math.round(t.speed)} m/s`;
  const measured = `Last measured ${(Math.floor(t.age * 10) / 10).toFixed(1)} s ago, ${moving}.`;
  if (t.holders.length === 0) return `Unheld. ${measured}`;
  const when = since === null ? '' : ` since ${formatClock(since, hz)}`;
  const short = t.holders.length < t.slots ? `, ${t.holders.length} of its ${t.slots} slots` : '';
  return `Held by ${and(t.holders)}${when}${short}. ${measured}`;
}

/** Since when the custodians have held number `number`: the earliest of each one's latest win on it up to `upTo`; null if one has none. */
export function heldSince(events: SimEvent[], number: number, holders: number[], upTo: number): number | null {
  let since: number | null = null;
  for (const d of holders) {
    let won = -1;
    for (const e of events) if (e.tick <= upTo && 'Custody' in e.kind && e.kind.Custody.number === number && e.kind.Custody.drone === d) won = e.tick;
    if (won < 0) return null;
    since = since === null ? won : Math.min(since, won);
  }
  return since;
}

/** Distance and grid bearing from the ground station: `570 m · 045° grid`, `4.2 km · 270° grid`. */
export function fromGsText(gs: Vec2, p: Vec2): string {
  const d = Math.hypot(p.e - gs.e, p.n - gs.n);
  const far = d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
  return `${far} · ${grid((Math.atan2(p.e - gs.e, p.n - gs.n) * 180) / Math.PI)}`;
}

/** Height above the ground under it, and above sea level: `249 m AGL · 861 m MSL`. */
export function altitudeFact(agl: number, msl: number): string {
  return `${Math.round(agl)} m AGL · ${Math.round(msl)} m MSL`;
}

/** Speed and grid heading, `8 m/s · 045° grid`; the speed alone when too slow to have a heading. */
export function motionText(speed: number, heading: number): string {
  return speed < MIN_HEADING_SPEED ? `${Math.round(speed)} m/s` : `${Math.round(speed)} m/s · ${grid(heading)}`;
}

/** How long ago, truncated to a tenth of a second: `0.4 s ago`. */
export function agoFact(seconds: number): string {
  return `${(Math.floor(seconds * 10) / 10).toFixed(1)} s ago`;
}
```
`TrackPanel.tsx`'s own `MIN_HEADING_SPEED` goes; it imports this one.
Run: `cd web && npm test -- cardText`
Expected: PASS.

- [ ] **Step 3: The card's parts, and the drone card**

Create `web/src/ui/Card.tsx`, four small components the two cards share:
- `CardHead({ glyph, name, eyebrow, chips, fresh })`: a `header.card-head` holding the glyph,
  `<h2 className="mono" tabIndex={-1}>{name}</h2>`, `<span className="chips">`,
  `<p className="eyebrow">` and `<p className="fresh" data-testid="freshness">`.
- `Facts({ facts }: { facts: [label: string, value: string, warn?: boolean][] })`: a
  `<dl className="facts-grid" data-testid="facts">` of `<div className="fact" data-fact>` pairs
  (`<dt>` label, `<dd>` value, `className="attention"` when `warn`).
- `CardSection({ title, action, children })`: a `section.card-section` whose `<h3>` holds the title
  and an optional quiet control at its right.
- `CardActions({ children })`: a `footer.card-actions`, held in view at the card's foot.

`store.ts`: `factorsOpen: { drone: boolean }` ("Show factors stays open per entity type for the
session", design §5), starting `{ drone: false }`, with
`toggleFactors: (kind) => set({ factorsOpen: { ...get().factorsOpen, [kind]: !get().factorsOpen[kind] } })`.
`'factorsOpen'` joins `pace.ts`'s `QUIET_KEYS`: the card draws it, the canvas does not (H3). The
interface declares `toggleFactors(kind: 'drone'): void;`, a method.

`DronePanel.tsx` keeps its data reads and becomes the card; its summary takes Task 2's lens-aware
`name` too (M16). Every test id the panels carry today stays on the part that replaces it: `activity` and `high-line` on their chips or lines, `reason`, `alternatives`
and `held-options` on WHY's parts, `show-footprint` on its button (H5).
- `CardHead`: `<SymbolGlyph cell={droneCell(droneState(ACTIVITY_CODE[r.activity]))} ink="friendly" size={28} />`
  (`.glyph.friendly`, Task 4); `D{id}`; `Drone · friendly air`; the activity chip; and
  `report ${agoFact(fleetAge)}`, the fleet layer's heartbeat age (`findFleet`, `FLEET.age`) sampled
  at 2 Hz.
- `<p className="card-summary" data-testid="summary">`: `droneSummary(r, session.tickHz, session.forecast_s, name)`.
- `Facts`, six:
  - Position: `gridText(pos.e, pos.n, frame, coordFormat)` with `frame = utmFrameOf(session.terrain.header)`,
    else `localText`;
  - Altitude: `altitudeFact(info.agl, info.pos.u)`;
  - Speed: `speedText(info).text`, then its grid heading at `MIN_HEADING_SPEED` or faster, with M1d's
    tooltip;
  - Task: `holding ${slotName(r.slot, name)}`, `searching` or `idle`;
  - From GS: `fromGsText(session.scenario.ground_station, info.pos)`;
  - Last report: `agoFact(fleetAge)`.
- `CardSection` "Why", whose `action` is
  `<button className="btn quiet" aria-expanded={open} data-testid="show-factors" onClick={() => toggleFactors('drone')}>`
  reading Show or Hide factors. `OptionRow` draws `row.factors` only while open; the chosen row keeps
  its friendly bar. Then "Knows" and "Filter", as today.
- `CardActions`: quiet `View as D{id}` (`setLens('view')`), `Fly to` (`FlyToIcon`,
  `flyTo({ kind: 'selection' })`), and `Footprint` (`aria-pressed={showFootprint}`,
  `data-testid="show-footprint"`, disabled under View as with today's tooltip), replacing the
  checkbox.

`app.css`:
- delete `.chip.handover { border-style: dashed; }` (TR1: no symbol state is dashed);
- delete the `.panel-foot.priority` part of the shared quiet-button rule;
- add after `.panel-foot`:
```css
/* The card (design §4.7): a raised header band, a summary, two columns of facts, 16 px between sections, a held action bar. */
.card-head { display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; gap: 2px 8px; align-items: center; margin: -12px -12px 0; padding: 12px; background: var(--panel-raised); }
.card-head h2 { font-size: 15px; line-height: 20px; }
.card-head .chips { display: inline-flex; gap: 4px; }
.card-head .eyebrow, .card-head .fresh { grid-column: 2 / -1; margin: 0; font-size: 12px; line-height: 16px; color: var(--muted); }
.card-head .eyebrow { letter-spacing: 0.08em; text-transform: uppercase; }
.panel .card-summary { margin: 16px 0 0; }
.facts-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px; margin: 16px 0 0; }
.facts-grid dt { font-size: 12px; line-height: 16px; color: var(--muted); }
.facts-grid dd { margin: 0; font-size: 13px; line-height: 18px; overflow-wrap: anywhere; }
.facts-grid dd.attention { color: var(--attention); }
.card-section { margin-top: 16px; }
.panel .card-section > h3 { display: flex; align-items: center; justify-content: space-between; margin: 0 0 8px; }
.card-actions { position: sticky; bottom: -12px; display: flex; flex-wrap: wrap; gap: 8px; margin: 16px -12px -12px; padding: 12px; border-top: var(--line-rule) solid var(--line); background: var(--panel); }
.btn { display: inline-flex; gap: 4px; align-items: center; padding: 4px 8px; border-radius: 4px; font-size: 13px; line-height: 18px; cursor: pointer; }
.btn.quiet { border: var(--line-rule) solid var(--control); background: none; color: var(--control); }
.btn.filled { border: var(--line-rule) solid var(--intent); background: var(--intent); color: var(--bg); font-weight: 600; }
.btn.quiet[aria-pressed='true'] { background: var(--line); color: var(--text); }
.btn:disabled { border-color: var(--muted); background: none; color: var(--muted); cursor: default; }
.chip.attention { border-color: var(--attention); color: var(--attention); }
.chip.neutral { border-color: var(--text); color: var(--text); }
```
Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 4: The smoke tests and the capture**

The panel test (`the panel explains a selected custodian…`, about line 829) takes the card (H5):
- its `li .factors` count (about line 860) becomes `toHaveCount(0)`; then a click on `show-factors`,
  and `toHaveCount(n)`;
- its footprint accent check (about line 886) becomes the quiet-button check: the `View as` button's
  `color` and `border-top-color` are `control`, and `show-footprint`'s `border-top-color` is too
  (it is pressed, so its text takes `--text`).

Extend the **cards** test: its title gains `; the drone card: summary first, six facts, WHY's
choice first and its math behind Show factors, which stays open for the next drone (F20, F21)`, its
`(est.)` becomes 18 s, and before its `]` step it adds:
```ts
  // The drone card: two custodians, handovers apart.
  const two = await page.evaluate(() => {
    const l = window.__skeinStore.getState().curr!.links;
    const out: number[] = [];
    for (let i = 0; i < l.length; i += 4) if (l[i + 3] === 0 && !out.includes(l[i])) out.push(l[i]);
    return out.slice(0, 2);
  });
  await page.evaluate((d) => window.__skeinStore.getState().select({ kind: 'drone', id: d }), two[0]);
  const card = page.getByTestId('panel');
  await expect(card.getByTestId('summary')).toHaveText(/^Holding T\d{3,} since T\+\d\d:\d\d/, poll);
  await expect(card.locator('[data-fact]')).toHaveCount(6, poll);
  await expect(card.locator('.alternatives li').first()).toHaveClass(/chosen/, poll);
  await expect(card.locator('.factors').first()).toBeHidden();
  await card.getByTestId('show-factors').click();
  await expect(card.locator('.factors').first()).toHaveText(/^weight \d\.\d × visibility/, poll);
  await page.evaluate((d) => window.__skeinStore.getState().select({ kind: 'drone', id: d }), two[1]);
  await expect(card.locator('.card-head h2')).toHaveText(`D${two[1]}`, poll);
  await expect(card.locator('.factors').first()).toBeVisible(poll);
```
Extend the **lists and instruments** test's View-as step: before its last `press('1')`, the drone
card names its track as the drone knows it (M16):
```ts
  await expect(page.getByTestId('summary')).toHaveText(/^Holding (D\d+|GS)·#\d+ since/, poll);
```

In `capture-m1-5.spec.ts`, add `@capture b-drone-card-factors` (Valley Watch at T+05:10, the first
custodian selected, Show factors opened, 1600 × 900), in `openAt`'s pattern.

Run: `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "the cards|lists and instruments|the panel explains"`,
three times for the timing, then the full smoke suite.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/ui/cardText.ts web/src/ui/cardText.test.ts web/src/ui/Card.tsx web/src/ui/DronePanel.tsx web/src/ui/TrackPanel.tsx web/src/ui/app.css web/src/state/store.ts web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): the card: a summary before the math, a facts grid, sections and an action bar; the drone card's WHY keeps its factors behind Show factors"
```

---

### Task 7: The track card, and the laptop's list and card

The track card (F20, F38): the station number, a plain summary, the Origin fact, and a filled
`Set high priority` (F22). Below 1500 px wide, the card takes the list's slot with a back control,
↑/↓ step through the list's entities, and focus returns to the row (F3, R10; M1.5a's Minor 4).

**Files:**
- Modify: `web/src/ui/{TrackPanel.tsx,trackSnapshot.ts,trackHistory.ts,trackHistory.test.ts,Panel.tsx,ListPanel.tsx,keys.ts}`,
  `web/src/state/{store.ts,store.test.ts}`, `web/src/scene/pace.ts`, `web/e2e/{smoke.spec.ts,capture-m1-5.spec.ts}`.

**Interfaces:**
- Consumes: `trackSummary`, `heldSince`, `originText`, `numberName`, `Card.tsx`, `modelOf`,
  `stepRows`, `filterGroups`.
- Produces:
  - `identityHistory(events, number, upTo)`;
  - `TrackSnapshot.holders: number[]`;
  - the store's `returnTo: string | null`, the selection key a closed card hands focus back to, and
    `closeCard()`, which alone sets it (M11);


- [ ] **Step 1: Write the failing tests**

`trackHistory.test.ts` gains:
```ts
test("a number's merges and identity changes, newest first, up to the tick shown; the fused identity stays Origin's (the IDENTITY section, M6)", () => {
  const renamed = (tick: number, old: [number, number], to: [number, number], number: number, retired: number | null): SimEvent => ({
    tick,
    kind: { TrackRenamed: { old: { origin: old[0], seq: old[1] }, new: { origin: to[0], seq: to[1] }, number, retired } },
  });
  const events = [renamed(100, [7, 1], [2, 4], 39, null), renamed(200, [9, 9], [2, 4], 39, 44), renamed(300, [2, 4], [1, 1], 12, null)];
  expect(identityHistory(events, 39, 250)).toEqual([
    { tick: 200, text: 'T044 merged in' },
    { tick: 100, text: 'identity changed (see Origin)' },
  ]);
});
```
`store.test.ts` gains:
```ts
test('closing a card hands the focus back to the row of what it showed; a plain deselect moves no focus (design §3.2 F3, M11)', () => {
  useStore.getState().select({ kind: 'track', origin: 12, seq: 3 });
  useStore.getState().select(null);
  expect(useStore.getState().returnTo).toBeNull();
  useStore.getState().select({ kind: 'track', origin: 12, seq: 3 });
  useStore.getState().closeCard();
  expect([useStore.getState().returnTo, useStore.getState().selection]).toEqual(['track:12.3', null]);
  useStore.getState().select({ kind: 'drone', id: 4 });
  expect(useStore.getState().returnTo).toBeNull();
});
```
Run: `cd web && npm test -- trackHistory store`
Expected: FAIL.

- [ ] **Step 2: Implement**

Append to `trackHistory.ts`:
```ts
/** A number's identity history (the track card's IDENTITY section): its merges, and where its identity changed, newest first, up to `upTo`. */
export function identityHistory(events: SimEvent[], number: number, upTo = Infinity): HistoryLine[] {
  const out: HistoryLine[] = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const { tick, kind } = events[i];
    if (tick > upTo || !('TrackRenamed' in kind) || kind.TrackRenamed.number !== number) continue;
    const r = kind.TrackRenamed;
    out.push({ tick, text: r.retired === null ? 'identity changed (see Origin)' : `${numberName(r.retired)} merged in` });
  }
  return out;
}
```
`store.ts` (`selectionKey` from `./selection`, Task 4):
- `returnTo: string | null`, null at the start; `select` sets it to null with the selection.
- `closeCard: () => { const was = get().selection; get().select(null); set({ returnTo: was ? selectionKey(was) : null }); }`.
  The card's close and back controls and Esc (`keys.ts`: `s.closeCard()` where it read
  `s.select(null)`) call it; a click on open ground, a branch or `/` deselect without moving focus.
- `'returnTo'` joins `pace.ts`'s `QUIET_KEYS` (H3); the interface declares `closeCard(): void;`.
`Panel.tsx`'s inline `key` becomes `selectionKey(selection)` (`state/selection.ts`, Task 4).

`trackSnapshot.ts`: `TrackSnapshot` gains `holders: number[]` (custody, handovers apart; `NONE` has
`[]`). The sampled snapshot carries `holdersKey`, `holders.join(' ')`, and no array, so
`shallowEqual` still decides; the card derives the array from it (L14).

`TrackPanel.tsx` becomes the track card:
- `CardHead`:
  - `glyph`: the track's `SymbolGlyph` (`trackCell(held, t.age > FRESH_S, t.high)`), inked with its
    ramp;
  - `name`: `numberName(t.number)`, and `eyebrow="Track · ground vehicle"`;
  - `chips`: `HIGH` (`chip neutral`), then one of `UNHELD`, `SHORT 1 OF 2` or `STALE` (`chip
    attention`), by the row rules of Task 4;
  - `fresh`: `measured ${agoFact(t.age)}`.
- The summary is `trackSummary(t, heldSince(events, t.number, t.holders, tick), session.tickHz)`.
- `Facts`:
  - Position, and Speed and heading (`motionText`);
  - Custodians: `${t.holding} of ${t.slots}`, warned when short;
  - Uncertainty: the 2σ axes, `` `${(2 * sigma.major).toFixed(0)} × ${(2 * sigma.minor).toFixed(0)} m (2σ)` ``;
  - Last measured (`agoFact`), and From GS;
  - Filter: `NIS 1.2 at D37 · bound 5.99`, or `no custodian to ask`, with `nisTitle`;
  - Origin: `originText({ origin, seq })`;
  - in Truth only, Evaluator: `V4` from the vehicle layer's holder, or `no vehicle`.
- Sections:
  - **Covariance:** the ellipse glyph and its σ axes, as today;
  - **Custody history:** `trackHistory`;
  - **Identity:** `identityHistory(events, t.number, tick)`, or `no change since confirmed`.
- `CardActions`: `<button className="btn filled" data-testid="high-priority" disabled={button === 'pending'} onClick={toggleHighPriority} title="H">`,
  with today's three words; then a quiet `Fly to`.
- `HIGH PRIORITY · 2 slots` (`high-line`) stays above the bar when `t.high`.
- The test ids stay on the parts that replace today's (H5): `custody-count` on the Custodians fact's
  `dd`, `track-nis` on the Filter fact's, `history` on the custody history's list.

`Panel.tsx`: the close control calls `closeCard`. With `slot === 'slot'` (the laptop):
- the close control becomes a back control, `<button className="btn quiet back" data-testid="back" onClick={closeCard}>`,
  holding `ChevronLeftIcon` and the open panel's title (`Tracks` by default);
- an effect on the selection's key focuses the card's `h2`, so focus moves to the card;
- its `onKeyDown` takes ↑ ↓ Home End: with
  `rows = filterGroups(modelOf(listPanel ?? 'tracks', state, session).groups, listQuery).flatMap((g) => g.rows)`
  and `to = stepRows(rows, selectionKey(selection), e.key)`, a row that selects is selected and
  flown to (`preventDefault` first).

`ListPanel.tsx`: each row carries `data-sel={row.select ? selectionKey(row.select) : undefined}`. An
effect on `returnTo` focuses the row whose `data-sel` matches, else the rail's button for the open
panel, then clears it: after the back control, Esc or the desktop close, focus returns to the row
(R10).

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke tests and the capture**

The track card changes these existing assertions (H5), each the smallest edit:
- the panel test (about lines 890–905): `.held`'s `held by D…` becomes
  `` panel.getByTestId('summary') `` containing `` `D${link.drone}` ``; `custody-count` reads
  `/^[0-9] of [12]$/`, then `/^[0-9] of 2$/`; `track-nis` contains `` `at D${link.drone} · bound 5.99` ``;
  the high-priority button's check becomes the filled one, its `color` `--bg` and its
  `background-color` `--intent`, each read as `control` is; `.chip.high` becomes `.chip.neutral`;
- the high-priority test (about line 1104): `custody-count` reads `/^[0-9] of 2$/`;
- 8b's C1 test (`play, click a drone (the card opens), pause: …`, line 2698) needs no edit: its Esc
  now runs `closeCard`, and the focus handed back to the rail (a drone's key has no row in Tracks)
  draws nothing; a row's focus would draw one hover frame, inside its settle window.

Extend the **cards** test: its title gains `; the track card: summary, eight facts, a filled Set
high priority (F20, F22)`, its `(est.)` becomes 22 s, and before its `]` step it adds:
```ts
  // The track card: its summary names its holders; eight facts; the filled action.
  await page.evaluate(([origin, seq]) => window.__skeinStore.getState().select({ kind: 'track', origin, seq }), [first.origin, first.seq]);
  await expect(card.getByTestId('summary')).toHaveText(/^(Held by D\d+|Unheld)/, poll);
  await expect(card.locator('[data-fact]')).toHaveCount(8, poll);
  await expect(card.locator('[data-fact]', { hasText: 'Origin' }).locator('dd')).toHaveText(/^origin (D\d+|GS) · #\d+$/, poll);
  await expect(card.getByTestId('high-priority')).toHaveClass(/filled/);
```

Append the **laptop** test:
```ts
test("the laptop: the card takes the list's slot with a back control; ↓ steps to the list's next entity; Esc returns the focus to its row (F3)", async ({ page }) => {
  // (est.) 14 s here: the load, one seek, then keys in a paused scene at 1366 × 768.
  test.setTimeout(ciTimeout(14_000));
  const poll = { timeout: 20_000 };
  await atFiveTen(page, 1366, 768);
  const rows = page.getByTestId('list-slot').locator('button.list-row');
  await expect.poll(() => rows.count(), poll).toBeGreaterThan(1);
  const [first, second] = [await rows.nth(0).getAttribute('data-sel'), await rows.nth(1).getAttribute('data-sel')];
  expect(first).not.toBe(second);
  await rows.nth(0).click();
  const panel = page.getByTestId('panel');
  await expect(panel).toHaveAttribute('data-slot', 'slot', poll);
  await expect(panel.getByTestId('back')).toHaveText('Tracks');
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-testid="panel"]') !== null), poll).toBe(true);
  await page.keyboard.press('ArrowDown');
  await expect(panel).toHaveAttribute('data-selected', second!, poll);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('list-slot')).toBeVisible(poll);
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.sel), poll).toBe(second);
  // A plain deselect moves no focus (M11).
  await page.getByRole('button', { name: 'Zoom in' }).focus();
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Zoom in');
});
```
In `capture-m1-5.spec.ts`, add `@capture b-track-card` (a held track selected from the Tracks list
at 1600 × 900, T+05:10) and `@capture b-search` (`T0` typed in the search, the list filtered).

Run: `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "the cards|the laptop|the panel explains|high priority"`,
three times for the timing, then the full smoke suite.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/TrackPanel.tsx web/src/ui/trackSnapshot.ts web/src/ui/trackHistory.ts web/src/ui/trackHistory.test.ts web/src/ui/Panel.tsx web/src/ui/ListPanel.tsx web/src/ui/keys.ts web/src/state/store.ts web/src/state/store.test.ts web/src/scene/pace.ts web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): the track card by station number with its origin, history and identity; on a laptop the card takes the list's slot, steps with the arrows and hands the focus back"
```

---

### Task 8: Trails

Each track's last 60 s from the station's history (TR3, F18): 1.5 px in the track's ramp ink,
fading from 1.0 to 0.15 with age, and dimmed under focus and context. They are joined to the track's
current position, and break at a merge. Picture and Truth draw them; View as does not.

**Files:**
- Create: `web/src/scene/{trailMath.ts,trailMath.test.ts,Trails.tsx,sceneStats.ts}`.
- Modify: `web/src/scene/{Scene.tsx,lineWidths.ts}`, `web/src/transport/frame.ts`, `web/src/main.tsx`,
  `web/e2e/smoke.spec.ts`, `web/e2e/capture-m1-5.spec.ts`.

**Interfaces:**
- Consumes: the store's `trails` (Task 1), `frameCache`, `focus`, `trackColorInto`, `dimInto`,
  `wideLines`, `LIFT_M`, `grow` (Task 2).
- Produces:
  - `TRAIL_PERIOD_TICKS = 10` in `frame.ts`;
  - `trailAlpha`, `trailSegmentsInto` and `mergeBreaks`;
  - `LINE_PX.trail = 1.5`;
  - `sceneStats` (`trailSegments`, `footprintLoops`, `footprintClipped`, `pulsesDrawn`), as
    `window.__skeinSceneStats`.

- [ ] **Step 1: Write the failing test**

Create `web/src/scene/trailMath.test.ts`:
```ts
import { expect, test } from 'vitest';
import { TRAIL_STRIDE } from '../transport/frame';
import type { SimEvent } from '../transport/types';
import { mergeBreaks, trailAlpha, trailSegmentsInto } from './trailMath';

test('a trail runs from the track to its newest sample, then back, fading with age; it stops at a gap and never crosses a merge (TR3, F18)', () => {
  const data = new Float32Array(TRAIL_STRIDE).fill(NaN);
  data.set([7, 10, 50, 20, 50, 30, 50]); // number 7, samples at ticks 100, 90 and 80, then none
  const layer = { tick: 100, rows: 1, data };
  const [pos, alpha] = [new Float32Array(60), new Float32Array(20)];
  expect(trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, undefined, 10, () => 0)).toBe(3);
  expect(Array.from(pos.subarray(0, 6))).toEqual([5, 0, -50, 10, 0, -50]);
  expect([alpha[0], alpha[1], alpha[5]]).toEqual([1, Math.fround(trailAlpha(0.4)), Math.fround(trailAlpha(2.4))]);
  // A merge into number 7 at tick 85: no segment joins the samples at 90 and 80.
  expect(trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, [85], 10, () => 0)).toBe(2);
  // Two merges within the 60 s: each breaks it, the earlier as well as the later (M9).
  expect(trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, [85, 95], 10, () => 0)).toBe(1);
  expect([trailAlpha(0), trailAlpha(60), trailAlpha(90)]).toEqual([1, 0.15000000000000002, 0.15000000000000002]);
});

test("a number's merges come from the log's renames that retired another number into it, grown as the log grows", () => {
  const merged = (tick: number, number: number, retired: number | null): SimEvent => ({
    tick,
    kind: { TrackRenamed: { old: { origin: 1, seq: 1 }, new: { origin: 1, seq: 2 }, number, retired } },
  });
  const log = [merged(50, 7, 9), merged(80, 7, null)];
  expect(mergeBreaks(log).get(7)).toEqual([50]);
  expect(mergeBreaks([...log, merged(120, 7, 11)]).get(7)).toEqual([50, 120]);
  // A replaced log (a branch, a session) is read afresh.
  expect(mergeBreaks([merged(60, 7, 9)]).get(7)).toEqual([60]);
});
```
Run: `cd web && npm test -- trailMath`
Expected: FAIL: the module is missing.

- [ ] **Step 2: Implement**

`frame.ts`: `/** A trail sample every whole second (`skein_autonomy::ledger::TRAIL_PERIOD_TICKS`). */ export const TRAIL_PERIOD_TICKS = 10;`.
`lineWidths.ts`: `/** A track's trail (design §4.6, F18). */ trail: 1.5,`.
`scene/sceneStats.ts`:
`/** What the scene drew last, for the tests (`window.__skeinSceneStats`): never read by the view. */ export const sceneStats = { trailSegments: 0, footprintLoops: 0, footprintClipped: 0, pulsesDrawn: 0 };`
`main.tsx` exposes it beside `__skeinView`.

Create `web/src/scene/trailMath.ts`:
```ts
import { TRAIL_PERIOD_TICKS, TRAIL_SAMPLES, TRAIL_STRIDE, type TrailLayer } from '../transport/frame';
import type { SimEvent } from '../transport/types';
import { type Grown, grow } from '../ui/trackNames';

/** A trail's opacity at a sample `ageS` old: 1 at the track, falling to 0.15 at 60 s (notes §4.1). */
export function trailAlpha(ageS: number): number {
  return 1 - 0.85 * Math.min(1, Math.max(0, ageS / 60));
}

/** Whether any of `merges` falls in (t, pt]: a segment there would join a merged number's old samples to its new ones. */
function mergedBetween(merges: readonly number[] | undefined, t: number, pt: number): boolean {
  for (let i = 0; merges && i < merges.length; i++) if (merges[i] > t && merges[i] <= pt) return true;
  return false;
}

/**
 * Write row `row` of `layer` as segments into `pos` from segment `at` (three.js coordinates) and each end's opacity into
 * `alpha`: from the track at (e0, n0) to its newest sample, then back, until a NaN or `pos` is full; none crossing
 * any of `merges`, the ticks other numbers merged into this one (notes §2.1). Returns the count; allocates nothing.
 */
export function trailSegmentsInto(pos: Float32Array, alpha: Float32Array, at: number, layer: TrailLayer, row: number, tick: number, e0: number, n0: number, merges: readonly number[] | undefined, hz: number, ground: (e: number, n: number) => number): number {
  const o = row * TRAIL_STRIDE;
  let [pe, pn, pt, k] = [e0, n0, tick, at];
  for (let s = 0; s < TRAIL_SAMPLES && k < pos.length / 6; s++) {
    const [e, n] = [layer.data[o + 1 + 2 * s], layer.data[o + 2 + 2 * s]];
    if (Number.isNaN(e) || Number.isNaN(n)) break;
    const t = layer.tick - s * TRAIL_PERIOD_TICKS;
    if (!mergedBetween(merges, t, pt)) {
      const q = k * 6;
      pos[q] = pe;
      pos[q + 1] = ground(pe, pn);
      pos[q + 2] = -pn;
      pos[q + 3] = e;
      pos[q + 4] = ground(e, n);
      pos[q + 5] = -n;
      alpha[k * 2] = trailAlpha((tick - pt) / hz);
      alpha[k * 2 + 1] = trailAlpha((tick - t) / hz);
      k++;
    }
    [pe, pn, pt] = [e, n, t];
  }
  return k - at;
}

const log: Grown<Map<number, number[]>> = { events: null, n: 0, value: new Map() };
const fresh = () => new Map<number, number[]>();
function addMerge(m: Map<number, number[]>, { tick, kind }: SimEvent): void {
  if (!('TrackRenamed' in kind) || kind.TrackRenamed.retired === null) return;
  const ticks = m.get(kind.TrackRenamed.number);
  if (ticks) ticks.push(tick);
  else m.set(kind.TrackRenamed.number, [tick]);
}

/** Each number's merge ticks (a rename that retired another number into it), in order, grown with the log (M9). */
export function mergeBreaks(events: SimEvent[]): Map<number, number[]> {
  return grow(log, events, fresh, addMerge);
}
```
Create `web/src/scene/Trails.tsx`, modelled on `Tracks.tsx`, allocating nothing per frame:
- `wideLines(MAX_TRACKS * TRAIL_SAMPLES, { color: MASK_INK, widthPx: LINE_PX.trail, opacity: 1, renderOrder: 5, depthTest: false, vertexColors: true })`,
  below the footprint (6, 7), the links (9) and the ellipses (10, 11) (L15), with a scratch `alpha`
  of two floats per segment;
- a `number → row` map, rebuilt when the store's `trails` is a new object;
- in `useFrame`, none with no layer or under View as; else, for each `frameCache` track with a
  number and a row, `trailSegmentsInto(…, frameCache.tick, e, n, mergeBreaks(events).get(number), tickHz, ground)`,
  `ground` a module function over the session's heights (`heightAt(…) + LIFT_M`), so no closure is
  made per frame. A merge after the tick shown lies outside every segment's span, so a seek back
  needs no filtering.
  Each vertex takes the track's ramp ink through
  `dimInto(color, alpha × focusAlpha(focus, trackRelated(focus, origin, seq)))`, as `Tracks.tsx`
  writes its outline colours; then `uploadWideLines`, `showWideLines`, and
  `sceneStats.trailSegments`.

`Scene.tsx` mounts `<Trails session={session} />` before `<Tracks />`.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke test and the capture**

```ts
test('trails survive seeks: the trail layer a seek lands on is the one playing sent at that tick; View as draws none (TR3, notes §2.3)', async ({ page }) => {
  // (est.) 14 s here: 3 s of play at 16×, four seeks, a lens switch.
  test.setTimeout(ciTimeout(14_000));
  await page.goto('/?scenario=/crossing.json&seed=3&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const sent = await page.evaluate(async () => {
    const store = window.__skeinStore;
    const seen: { tick: number; data: string }[] = [];
    const off = store.subscribe((s, p) => {
      if (s.trails && s.trails !== p.trails && s.curr && s.curr.stats.ticksStepped > 0) seen.push({ tick: s.curr.tick, data: JSON.stringify(Array.from(s.trails.data)) });
    });
    store.getState().setRate(160);
    store.getState().play();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    store.getState().pause();
    off();
    return seen;
  });
  expect(sent.length).toBeGreaterThan(3);
  for (const want of [sent[sent.length - 2], sent[Math.floor(sent.length / 2)], sent[1]]) {
    const got = await page.evaluate(async (tick) => {
      await window.__skeinStore.getState().seek(tick);
      return JSON.stringify(Array.from(window.__skeinStore.getState().trails!.data));
    }, want.tick);
    expect(got === want.data, `the trail layer at ${want.tick}`).toBe(true);
  }
  const poll = { timeout: 20_000 };
  await expect.poll(() => page.evaluate(() => window.__skeinSceneStats.trailSegments), poll).toBeGreaterThan(0);
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 1 }));
  await page.keyboard.press('3');
  await expect.poll(() => page.evaluate(() => window.__skeinSceneStats.trailSegments), poll).toBe(0);
});
```
`window.__skeinSceneStats` is declared with the others, and smoke's `TestStore` gains
`trails: { tick: number; rows: number; data: Float32Array } | null` (L17). In `capture-m1-5.spec.ts`, add
`@capture b-trails-4x`: Valley Watch played at 4× from T+04:50 to T+05:10, then paused and zoomed
2× about a held track (`page.mouse.wheel`), at 1600 × 900.

Run three times, then the full smoke suite.
Expected: PASS.

- [ ] **Step 4: The friendly-pixel floor, with trails on (a watch item from M1.5a's Task 10)**

Rule 2's fewest friendly-coloured pixels round a drone fell from 57 (M1d) to 47 in M1.5a, against
the floor of 40; trails may take more. Run the reference scenes, about 8 min:
`cd web && npm run build && READABILITY=1 npx playwright test --grep "@readability the reference scenes" --workers=1`.
Its summary line gives `fewestFriendlyPx`, and `results.json` each map scene's `friendlyPx`. Record
the figure and the viewport that gave it, for the release note.
Expected: PASS, `fewestFriendlyPx` ≥ 40, and `outside` and `underChrome` 0.
**If it is under 40, stop and report to the controller** with the scene and its capture: the floor
is never lowered, and a remedy (the trail's ink, its opacity or its layer) is the controller's call.

- [ ] **Step 5: Commit**

```bash
git add web/src/scene/trailMath.ts web/src/scene/trailMath.test.ts web/src/scene/Trails.tsx web/src/scene/sceneStats.ts web/src/scene/Scene.tsx web/src/scene/lineWidths.ts web/src/transport/frame.ts web/src/main.tsx web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): trails: each track's last 60 s in its ramp ink, fading, broken at a merge, the same after a seek; View as draws none"
```

---

### Task 9: The smoothed footprint

The selected drone's footprint becomes a smoothed outline (F19, R15): marching squares on the cell
mask, then two Chaikin passes, in `--selection` at 60 % over an 8 % fill. The range ring stays
solid, at 40 %, and coverage never takes a hue.

**Files:**
- Create: `web/src/scene/{footprintOutline.ts,footprintOutline.test.ts}`.
- Modify: `web/src/scene/{Footprint.tsx,palette.ts}`, `web/e2e/smoke.spec.ts`, `web/e2e/capture-m1-5.spec.ts`.

**Interfaces:**
- Consumes: `SearchGrid`, `drapedLoop`, `premixed`, `sceneStats`, and the cards smoke test.
- Produces: `outlineLoops(cells, grid)`, `chaikin(loop, passes)`, and `FOOTPRINT_FILL_ALPHA = 0.08`
  in `palette.ts`.

- [ ] **Step 1: Write the failing test**

Create `web/src/scene/footprintOutline.test.ts`:
```ts
import { expect, test } from 'vitest';
import { chaikin, outlineLoops } from './footprintOutline';

const grid = { cell_m: 100, cols: 10, rows: 10 };
const area = (l: { e: number; n: number }[]) => l.reduce((a, p, i) => a + (p.e * l[(i + 1) % l.length].n - l[(i + 1) % l.length].e * p.n), 0) / 2;

test('the outline passes midway between inside and outside cell centres, counter-clockwise round the inside (F19)', () => {
  const [one] = outlineLoops([55], grid);
  expect(one).toHaveLength(4);
  expect(new Set(one.map((p) => `${p.e},${p.n}`))).toEqual(new Set(['550,500', '600,550', '550,600', '500,550']));
  expect(area(one)).toBeGreaterThan(0);
});

test('a ring of cells has an outer loop and a hole turning the other way; diagonal cells stay apart', () => {
  const ring = [44, 45, 46, 54, 56, 64, 65, 66];
  const loops = outlineLoops(ring, grid).sort((a, b) => b.length - a.length);
  expect(loops.map((l) => l.length)).toEqual([12, 4]);
  expect([area(loops[0]) > 0, area(loops[1]) < 0]).toEqual([true, true]);
  expect(outlineLoops([44, 55], grid)).toHaveLength(2);
});

test('each Chaikin pass cuts every corner at a quarter and three quarters, and never grows the area', () => {
  const square = [{ e: 0, n: 0 }, { e: 4, n: 0 }, { e: 4, n: 4 }, { e: 0, n: 4 }];
  const once = chaikin(square, 1);
  expect(once.slice(0, 2)).toEqual([{ e: 1, n: 0 }, { e: 3, n: 0 }]);
  expect([once.length, chaikin(square, 2).length]).toEqual([8, 16]);
  expect(area(chaikin(square, 2))).toBeLessThan(area(once));
});
```
Run: `cd web && npm test -- footprintOutline`
Expected: FAIL: the module is missing.

- [ ] **Step 2: Implement**

Create `web/src/scene/footprintOutline.ts`:
```ts
import type { SearchGrid, Vec2 } from '../transport/types';

/**
 * The outline of a set of search-grid cells (the footprint, F19; notes §4): marching squares' 0.5 contour of the cells'
 * indicator sampled at cell centres, as closed ground loops, counter-clockwise round each inside and clockwise round a
 * hole. Each point is the midpoint of a cell edge between an inside and an outside cell; at a corner where two inside
 * cells meet diagonally, the loop turns left, which keeps them apart (marching squares' separated saddle).
 */
export function outlineLoops(cells: readonly number[], grid: SearchGrid): Vec2[][] {
  const inside = new Set(cells);
  const cols = grid.cols;
  const isIn = (c: number, r: number) => c >= 0 && r >= 0 && c < cols && r < grid.rows && inside.has(r * cols + c);
  // Every boundary edge, corner to corner (corner (i, j) stands at i and j cells east and north), with the inside on its left.
  const edges: [number, number, number, number][] = [];
  for (const cell of cells) {
    const [c, r] = [cell % cols, Math.floor(cell / cols)];
    if (!isIn(c, r - 1)) edges.push([c, r, c + 1, r]);
    if (!isIn(c + 1, r)) edges.push([c + 1, r, c + 1, r + 1]);
    if (!isIn(c, r + 1)) edges.push([c + 1, r + 1, c, r + 1]);
    if (!isIn(c - 1, r)) edges.push([c, r + 1, c, r]);
  }
  const leaving = new Map<string, number[]>();
  edges.forEach(([i, j], k) => leaving.set(`${i},${j}`, [...(leaving.get(`${i},${j}`) ?? []), k]));
  // The edge after edge k: the one leaving its end, turning left where two leave (the largest cross product).
  const next = (k: number) => {
    const [ai, aj, bi, bj] = edges[k];
    const turn = (m: number) => (bi - ai) * (edges[m][3] - bj) - (bj - aj) * (edges[m][2] - bi);
    return leaving.get(`${bi},${bj}`)!.reduce((best, m) => (turn(m) > turn(best) ? m : best));
  };
  const seen = new Uint8Array(edges.length);
  const loops: Vec2[][] = [];
  for (let k = 0; k < edges.length; k++) {
    const loop: Vec2[] = [];
    for (let m = k; !seen[m]; m = next(m)) {
      seen[m] = 1;
      const [ai, aj, bi, bj] = edges[m];
      loop.push({ e: ((ai + bi) / 2) * grid.cell_m, n: ((aj + bj) / 2) * grid.cell_m });
    }
    if (loop.length > 0) loops.push(loop);
  }
  return loops;
}

/** `passes` of Chaikin's corner cutting on closed loop `loop`: each edge gives its points at a quarter and three quarters. */
export function chaikin(loop: readonly Vec2[], passes: number): Vec2[] {
  let pts = [...loop];
  for (let p = 0; p < passes; p++) {
    pts = pts.flatMap((a, i) => {
      const b = pts[(i + 1) % pts.length];
      return [
        { e: 0.75 * a.e + 0.25 * b.e, n: 0.75 * a.n + 0.25 * b.n },
        { e: 0.25 * a.e + 0.75 * b.e, n: 0.25 * a.n + 0.75 * b.n },
      ];
    });
  }
  return pts;
}
```
`palette.ts`: `/** The selected drone's footprint fill (design §4.6 F19): its cells in the selection's white, faint. */ export const FOOTPRINT_FILL_ALPHA = 0.08;`.

`Footprint.tsx`:
- The cells take `COLORS.selection` at `FOOTPRINT_FILL_ALPHA`, drawn whole (`CELL_FILL` 1,
  `CELL_ALPHA` gone), so they read as one area.
- The ring becomes `premixed('selection', RING_ALPHA, 'background')`, `RING_ALPHA` 0.4: told apart
  from the outline by its ink (L15; M1.5d's review may retune it).
- `OUTLINE_ALPHA = 0.6`: a second `wideLines(4096, …)` in `premixed('selection', OUTLINE_ALPHA,
  'background')`, at `LINE_PX.footprint`, render order 7, is the outline.
- In the rebuild effect, before its closing `invalidate()` (8b), so the frame it asks draws the new
  outline: `outlineLoops(list, grid).map((l) => chaikin(l, 2))`, each loop draped with
  `drapedLoop(loop, Infinity, LIFT_M, ground)` and uploaded up to the capacity;
  `sceneStats.footprintLoops` is the loop count and `sceneStats.footprintClipped` the segments past
  the capacity (L15), which the release note records.
- The doc comment says it: the cells it could observe now, outlined in the selection's white at 60 %
  over an 8 % fill; the field of regard solid at 40 %; no hue (F19).

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: Smoke assertion and capture**

Extend the **cards** test: its title gains `; the footprint outlined (F19)`, its `(est.)` becomes
24 s, and after its drone card's first selection (`two[0]`) it adds:
```ts
  await expect.poll(() => page.evaluate(() => window.__skeinSceneStats.footprintLoops), poll).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__skeinSceneStats.footprintClipped)).toBe(0);
```
In `capture-m1-5.spec.ts`, add `@capture b-footprint`: the first custodian selected at T+05:10,
zoomed 2× about it, at 1600 × 900.

Run the cards test three times for the timing; retake `b-footprint` and look at it: a white,
smooth outline, a fainter ring, no blue.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/scene/footprintOutline.ts web/src/scene/footprintOutline.test.ts web/src/scene/Footprint.tsx web/src/scene/palette.ts web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): the selected drone's footprint as a smoothed outline in the selection's white, marching squares then Chaikin; coverage takes no hue"
```

---

### Task 10: Event jumps that select, label and pulse

F34 and cold visitor #7. `[`, `]` and a mark on the strip seek and pause, then select what the
event names (R13). The drones a handoff names are labelled at every tier and pulse once.

**Files:**
- Modify: `web/src/ui/{Timeline.tsx,timelineMath.ts,timelineMath.test.ts,LabelLayer.tsx,LabelLayer.test.ts,EventStrip.tsx,Hud.tsx,rates.ts}`,
  `web/src/scene/{Symbols.tsx,Symbols.test.ts,symbolWriter.ts,pace.ts,pace.test.ts}`, `web/src/state/store.ts`,
  `web/e2e/smoke.spec.ts`, `web/e2e/capture-m1-5.spec.ts`.

**Interfaces:**
- Consumes: `markOf`, `stepEvent`, `PULSE_MS` (moved from `Hud.tsx` into `rates.ts`, React-free, so the store can
  import it), `NOTICE_MS`, `PRIORITY`, `sceneStats`, `reducedMotion` (Task 3), `frameCache.at`, and R10's
  fly into sight.
- Produces:
  - `jumpTarget(events, tick)` and `MAX_NAMED = 8`, in `timelineMath.ts`;
  - the store's `named: { drones: number[]; at: number } | null` and `nameDrones(ids)`; `showJump(null)`
    clears `named` with the notice (H7);
  - `pulsing(named, now)` in `pace.ts`, which `keepRendering` checks through `PaceState.named` (8b);
  - `SymbolWriter.pulse(x, y, z, cell, color, alpha, scale)`;
  - `writeSymbols(…, hover, named?, phase?)`, and `collectLabels(…, inside, named?)`.

- [ ] **Step 1: Write the failing tests**

`timelineMath.test.ts` gains:
```ts
test('a jump selects what its first marked event names and names the drones its handoffs name (F34, R13)', () => {
  const t = { origin: 12, seq: 3 };
  const at = (kind: SimEvent['kind']): SimEvent => ({ tick: 500, kind });
  expect(jumpTarget([at({ Custody: { drone: 7, track: t, from: 4, number: 39 } }), at({ Custody: { drone: 9, track: t, from: 2, number: 39 } })], 500)).toEqual({
    select: { kind: 'track', origin: 12, seq: 3 },
    drones: [7, 4, 9, 2],
  });
  expect(jumpTarget([at({ Custody: { drone: 7, track: t, from: 4, number: null } })], 500).select).toEqual({ kind: 'drone', id: 7 });
  expect(jumpTarget([at({ TrackConfirmed: { track: t, number: 39 } })], 500)).toEqual({ select: { kind: 'track', origin: 12, seq: 3 }, drones: [] });
  expect(jumpTarget([at({ TrackDropped: { track: t, number: 39 } })], 500).select).toBeNull();
});
```
`LabelLayer.test.ts` gains:
```ts
test('a drone a jump names keeps a label of its own at the far tier, with its altitude, where the others are badged (F34)', () => {
  const st = newLabelState(measure);
  const m = scene([0, 1, 2, 3].map((k) => drone(k + 7, 300 + 12 * k, 300, ACTIVITY_CODE.Search)));
  const f = newFocus();
  updateFocus(f, { kind: 'track', origin: 1, seq: 1 }, NO_LINKS);
  collectLabels(st, m, 'far', f, 0, 800, 600, undefined, [7]);
  expect(labelsOf(st, 'drone').map((l) => [l.key - KEY.drone, l.text.line2])).toEqual([[7, '180 m']]);
});
```
`pace.test.ts`: `still` gains `named: null`; `DRAWN` gains `'named'` (H3); it imports `PULSE_MS`
from `../ui/rates`; and:
```ts
  test("while a jump's pulse runs, measured on the display frame's clock (F34)", () => {
    expect(keepRendering({ ...still, named: { drones: [3], at: 1900 } }, false, 2000)).toBe(true);
    expect(keepRendering({ ...still, named: { drones: [3], at: 2000 - PULSE_MS } }, false, 2000)).toBe(false);
  });
```
`Symbols.test.ts`: the worst case passes a hover and `MAX_NAMED` named drones at `phase` 0, and
`SYMBOL_CAPACITY` gains `+ MAX_NAMED`. Add:
```ts
  test('a drone a jump names pulses once: a friendly ring growing and fading, and none once the pulse is over (F34)', () => {
    const c = fullFrame();
    const s = newSymbolScratch();
    const run = (phase: number) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0 }, focusOn(c, null), null, [3, 4], phase);
      return w;
    };
    const none = run(1).finish();
    const w = run(0.5);
    expect(w.finish()).toBe(none + 2);
    expect([w.cell.getX(none), w.size.getX(none), w.alpha.getX(none), w.tint.getX(none)]).toEqual([cellOf('selection'), BOX_PX * 1.4, 0.5, Math.fround(s.friendly.r)]);
  });
```

Run: `cd web && npm test -- timelineMath LabelLayer Symbols pace`
Expected: FAIL.

- [ ] **Step 2: Implement**

`timelineMath.ts`:
```ts
/**
 * What a jump to `tick` selects and names (F34, R13; cold visitor #7). It selects the first marked event's track (a
 * detection, a handoff, a priority input), or a handoff's winning drone when its track has no number, and nothing for a
 * drop or an area input (M1.5c's lost mark and orders take those). It names every drone the tick's handoffs name.
 */
export function jumpTarget(events: SimEvent[], tick: number): { select: Selection | null; drones: number[] } {
  const marked = events.filter((e) => e.tick === tick && markOf(e) !== null);
  const drones = marked.flatMap((e) => ('Custody' in e.kind && e.kind.Custody.from !== null ? [e.kind.Custody.drone, e.kind.Custody.from] : []));
  const k = marked[0]?.kind;
  let select: Selection | null = null;
  if (k && 'TrackConfirmed' in k) select = { kind: 'track', ...k.TrackConfirmed.track };
  else if (k && 'Custody' in k) select = k.Custody.number !== null ? { kind: 'track', ...k.Custody.track } : { kind: 'drone', id: k.Custody.drone };
  else if (k && 'OperatorInput' in k && 'SetTrackPriority' in k.OperatorInput) select = { kind: 'track', ...k.OperatorInput.SetTrackPriority.track };
  return { select, drones: [...new Set(drones)] };
}
```
`Timeline.tsx` `stepEvent`: after the `to === null` return, replace the last two lines with:
```ts
  // A jump pauses, then selects what the event names and names its drones once the seek lands (F34).
  s.pause();
  s.showJump(jumpNotice(s.events, to, hz));
  const target = jumpTarget(s.events, to);
  void s.seek(to).then(() => {
    const now = useStore.getState();
    if (now.curr?.tick !== to) return;
    if (target.select) now.select(target.select);
    now.nameDrones(target.drones);
  });
```
- `EventStrip.tsx`'s mark click, which seeks to a mark, goes through the same path: extract the body
  above into `jumpTo(to)`, which `stepEvent` and the strip both call.

`store.ts`: `named: { drones: number[]; at: number } | null` (null at the start, and in
`setSession`). Add
`nameDrones: (ids) => set({ named: ids.length > 0 ? { drones: ids.slice(0, MAX_NAMED), at: performance.now() } : null })`.
The interface declares `nameDrones(ids: number[]): void;`, a method.
`showJump` clears it with the notice, so the labels go when `JumpNote`'s timeout clears the notice,
and `holdNotices` (which swallows `showJump(null)`) holds both (H7):
`showJump: (jumpNote) => set({ jumpNote, jumpSeq: get().jumpSeq + 1, ...(jumpNote === null ? { named: null } : {}) })`.

`pace.ts` (8b): `PaceState` gains `'named'`, and
```ts
/** Whether a jump's pulse (`named`) still runs at `now`, the display frame's time (`frameCache.at`). */
export function pulsing(named: SkeinState['named'], now: number): boolean {
  return named !== null && now - named.at < PULSE_MS;
}
```
`keepRendering` adds `|| pulsing(s.named, now)`, and its doc comment "while a jump's pulse runs".
`RenderPacer` passes the store's state already, so it is unchanged.

`symbolWriter.ts` gains:
```ts
  /** Draw atlas cell `cell` at `scale` × its size, unrecorded in the marks: a pulse's ring (design §4.12). */
  pulse(x: number, y: number, z: number, cell: number, color: THREE.Color, alpha: number, scale: number): void {
    const k = this.count;
    if (k >= this.capacity) return;
    this.put(x, y, z, cell, color, alpha, 0);
    this.size.setX(k, BOX_PX * scale);
  }
```
`Symbols.tsx`: `writeSymbols(…, hover, named: readonly number[] = [], phase = 1)`. After the hover
ring, for each named drone found in the fleet, while `phase < 1`:
`w.pulse(e, u, -n, CELL.selection, s.friendly, 1 - phase, 1 + 0.8 * phase)`, then
`sceneStats.pulsesDrawn++` (it counts up and is never reset). The `useFrame` computes
`const t = named ? (frameCache.at - named.at) / PULSE_MS : 1; const phase = t >= 1 ? 1 : reducedMotion() ? 0 : t;`,
`reducedMotion` imported from `./CameraRig` (L9).
Under reduced motion the ring holds still for `PULSE_MS` (R13); after it, there is none.

`LabelLayer.tsx` `collectLabels(…, inside, named: readonly number[] = [])`: in the drone branch,
`const namedDrone = named.includes(a);`. Then:
- `textTier` is `'near'` for `selected || namedDrone`, and its text key adds `TEXT_SELECTED` for
  either;
- the label's priority is `selected ? PRIORITY.selected : namedDrone ? PRIORITY.high : text.priority`;
- `dim` is false for a named drone.

The driver passes `useStore.getState().named?.drones ?? []`.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke test and the capture**

```ts
test('] to a handoff pauses, selects the track it names, and labels and pulses both drones at the far tier (F34, cold visitor #7)', async ({ page }) => {
  // (est.) 18 s here: the load, two seeks, a zoom and a jump, settled twice.
  test.setTimeout(ciTimeout(18_000));
  const poll = { timeout: 20_000 };
  await atFiveTen(page);
  const release = await holdNotices(page);
  // At the far tier (`tierOf`: over 16 m/px) a drone is badged, so only the jump's naming labels it (H7).
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(() => page.evaluate(() => window.__skeinView.mpp), poll).toBeGreaterThan(16);
  // The first marked event at its tick is a numbered handoff; the jump starts from the marked tick before it.
  const handoff = await page.evaluate(() => {
    type Kind = { Custody?: { drone: number; from: number | null; number: number | null } } & Record<string, unknown>;
    const marked = (k: Kind) => 'TrackConfirmed' in k || 'TrackDropped' in k || 'OperatorInput' in k || (k.Custody !== undefined && k.Custody.from !== null);
    const firsts: { tick: number; kind: Kind }[] = [];
    for (const e of window.__skeinStore.getState().events) {
      const k = e.kind as Kind;
      if (marked(k) && firsts[firsts.length - 1]?.tick !== e.tick) firsts.push({ tick: e.tick, kind: k });
    }
    const i = firsts.findIndex((e) => e.tick > 1000 && e.kind.Custody !== undefined && e.kind.Custody.number !== null);
    const c = firsts[i].kind.Custody!;
    return { tick: firsts[i].tick, before: firsts[i - 1].tick, drones: [c.drone, c.from!] };
  });
  await page.evaluate((t) => window.__skeinStore.getState().seek(t), handoff.before);
  await framesSettled(page);
  // Playing when `]` is pressed, in one task so no tick passes, so the pause checked below is the jump's.
  await page.evaluate(() => {
    window.__skeinStore.getState().play();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ']' }));
  });
  await expect(page.getByTestId('jump-notice')).toHaveText(/→/, poll);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().curr!.tick), poll).toBe(handoff.tick);
  expect(await page.evaluate(() => window.__skeinStore.getState().playing)).toBe(false);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-selected', /^track:/, poll);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().named?.drones ?? []), poll).toEqual(expect.arrayContaining(handoff.drones));
  for (const d of handoff.drones) await expect(page.locator(`.label[data-key="${KEY.drone + d}"]`)).toBeVisible(poll);
  // A smoke check only: `Symbols.test.ts` proves the pulse, and the count is cumulative.
  await expect.poll(() => page.evaluate(() => window.__skeinSceneStats.pulsesDrawn), poll).toBeGreaterThan(0);
  await expect.poll(() => labelsOutside(page), poll).toEqual([]);
  await release();
});
```
Smoke's `TestStore` gains `named: { drones: number[]; at: number } | null` (L17). In
`capture-m1-5.spec.ts`, add `@capture b-jump`: the same jump at 1600 × 900, captured at once.

Run: `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "to a handoff"`, three times
for the timing, then the full smoke suite.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/Timeline.tsx web/src/ui/timelineMath.ts web/src/ui/timelineMath.test.ts web/src/ui/LabelLayer.tsx web/src/ui/LabelLayer.test.ts web/src/ui/EventStrip.tsx web/src/scene/Symbols.tsx web/src/scene/Symbols.test.ts web/src/scene/symbolWriter.ts web/src/scene/pace.ts web/src/scene/pace.test.ts web/src/state/store.ts web/src/ui/Hud.tsx web/src/ui/rates.ts web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): a jump to an event pauses, selects what it names, and labels and pulses the drones a handoff names"
```

---

### Task 11: The spec amendments M1.5b owns

Design §10 and the texts in notes §12, for what M1.5b builds. M1.5a's Task 9 applied the texts for
the frame and those that bind every slice.

**The later slices own the rest:**
- **M1.5c:**
  - main §4.3's transition events and a drop's last measured position;
  - §7.2's lost mark, §7.5's lanes and order chips, §8.1's slot-map and restore-invariance checks,
    and §9's slot-map validation;
  - M2 §9's placements, alert rows and coverage row, §8, §4.2, §10's alert poison tests, and §14.
- **M1.5d:** main §7.2's two basemaps, §8.1's imagery header, §8.2's remaining rows and §10's NAIP
  line; M2 §12.

**Files:** Modify `docs/specs/2026-09-24-skein-design.md`, `docs/specs/2026-09-28-m2-contested-design.md`
and `docs/specs/2026-09-29-m1-5-c2-frame-design.md`.

If M2a's engine has merged first with its own format bump, `(6 after M1.5)` and the commit message
read the number `SNAPSHOT_FORMAT` has then (L22).

- [ ] **Step 1: Amend the main spec**

- **§4.3, the frame-layer table.**
  - In the Operator picture row, after `age, ID;`, insert
    ` from M1.5, station track numbers and each track's last 60 s at 1 Hz (M1.5 notes §2);`.
  - The Events row's content gains `; from M1.5, each track event carries its station number`.
- **§7.1.** `The panels are a list slot (its lists from M1.5b) and the inspector, whose card takes
  the list slot below 1500 px wide.` (it wraps after `whose`, at line 523; L22) becomes `The panels are the list slot, open on Tracks, with
  Drones and Areas beside it (M1.5 design §4.8), and the inspector, whose card takes the list slot
  below 1500 px wide, with a back control to the list.` Rewrap.
- **§7.2.** After the bullet that begins `- Operator tracks draw 2σ ellipses`, add:
  ```
  - From M1.5 (design §4.6): each operator track draws its last 60 s as a 1.5 px trail in its ramp
    ink, fading with age and broken at a merge; View as draws none. The selected drone's footprint is
    a smoothed outline in the selection's white over a faint fill, inside a solid range ring;
    coverage takes no hue.
  ```
- **§7.3.** After the lens-bar bullet, add:
  ```
  - The lenses drive the lists and the card as they drive the map (M1.5 design §5, F37). Truth adds
    the evaluator's column and the vehicles not in the picture; View as lists the drone's own tracks
    by its own names, never a station number.
  ```
- **§7.4.** After `- Focus and context: selection highlights related entities and dims the rest to ~40%.`, add:
  ```
  - From M1.5 (design §4.7–§4.8): the Tracks, Drones and Areas lists, searchable by station number
    or identity, where a row selects and flies to its entity in at most 400 ms. The selection's card
    runs from a plain summary through a facts grid (grid reference, altitude above ground and sea
    level, range and grid bearing from the ground station, last report) to its sections and an action
    bar. A drone's WHY puts its choice first and its math under Show factors. An operator track is
    named by its station number, `T039`; its fused identity is only its Origin fact.
  ```
- **§7.5.** After the bullet ending `` `E 1270 m N 645 m`. ``, add:
  ```
  - `[`, `]` and a mark on the strip jump to an event: playback pauses, the event's track (or
    drone) is selected, and the drones it names are labelled and pulse once (M1.5 design §5, F34).
  ```
- **§9, rule 8.** `pulse on a state change or alert.` becomes `pulse on a state change or alert,
  and an operator-requested camera move, or one that brings a new selection into sight, of at most
  400 ms.` (R10's fly into sight is the second; M15.)

- [ ] **Step 2: Amend the M2 spec**

- **§10, Tests.** `the exercise list changes nothing drawn.` becomes `the exercise list changes
  nothing drawn, no trail and no list row (from M1.5).` Rewrap.
- **§11, State.** `- **Station:** the interference grid, plus the relay-planning state:` becomes
  `- **Station:** from M1.5, the ledger of track numbers, last measured positions and trails (M2b's
  identity changes keep the numbers: a merge keeps the older one, with its history); the
  interference grid, plus the relay-planning state:`.
- **§11.** `(5 after M1d)` becomes `(6 after M1.5)`.

**The M1.5 design, §4.7's sample summary** (M5, R19): `It expects line of sight for 72 % of the
next 20 s.` becomes `It expects to see it about 72 % of the next 20 s, weighted by range.`

- [ ] **Step 3: Check and commit**

Run: `grep -n "its lists from M1.5b\|5 after M1d\|line of sight for 72" docs/specs/*.md || true`
Expected: it prints nothing (grep's exit status 1 is the pass, hence `|| true`).

```bash
git add docs/specs/2026-09-24-skein-design.md docs/specs/2026-09-28-m2-contested-design.md docs/specs/2026-09-29-m1-5-c2-frame-design.md
git commit -m "docs(spec): the M1.5 amendments M1.5b owns: station numbers and trails in the frame, lists and cards, jumps, the 400 ms fly-to; snapshot format 6"
```

---

### Task 12: M1.5b close-out: the readability suite, captures, axe, budgets, traits and the release note

**Files:**
- Modify: `web/e2e/readability.spec.ts`, `web/e2e/a11y.spec.ts`, `docs/roadmap.md`; the capture specs
  Step 4 names; `.github/workflows/ci.yml` only if Step 2 finds a shard past about 20 min.
- Create: `docs/releases/m1-5b.md`, `docs/perf/m1-5/{b-desktop.json,b-desktop-uncapped.json,b-measurements.md}`.

**Interfaces:**
- **Depends on M1.5a's Task 10 (M13), which has landed** (`b80cfe8`, closed at `7e1f87f`). Its
  anchors, re-checked against it:
  - axe's eight scenes, the last `laptop, card in the list slot` (floor 32; checked 42);
  - the readability suite's four tests: the reference scenes (5 viewports, 75 scenes, `outside` and
    `underChrome` gated at 0), the hidden-alert sweep, the rates, and the banner, Plex and cold-font
    test; `labelFacts()` returns `outside`, `underChrome` and `offStage`; `record` merges into
    `results.json`;
  - `docs/perf/m1-5/`: `a-desktop.json`, `a-desktop-uncapped.json` and `measurements.md`, the probe
    at `m1-5a-1`;
  - the roadmap as Task 10 left it (Step 6);
  - CI in two shards (Step 2).
- Consumes: `framesSettled` and `symbolsUnder` (`e2e/frame.ts`), `sceneStats`, every smoke test's
  measured `ciTimeout`.

- [ ] **Step 1: Extend the readability suite and axe**

`readability.spec.ts`, append:
```ts
test('@readability a card holds at least three facts per 100 px of its facts grid; its labels keep clear; no symbol stands under an opaque instrument (notes §9 items 4, 9; CD2)', async ({ page }) => {
  // (est.) 30 s here: two viewports, a drone and a track card each, each settled. Opt-in, so no CI factor.
  test.setTimeout(300_000);
  const poll = { timeout: 20_000 };
  const [density, underOpaque, underControls]: Record<string, number>[] = [{}, {}, {}];
  // Symbols under a yielding instrument drawn at full opacity: CD2 says none (gated); the zoom pair and the chevron
  // never fade, so theirs are recorded only (L19).
  const opaque = async () => {
    let n = 0;
    for (const el of await page.locator('[data-yield]').all()) if ((await el.getAttribute('data-over')) === '0') n += await symbolsUnder(page, el);
    return n;
  };
  for (const vp of [{ width: 1600, height: 900 }, { width: 1366, height: 768 }]) {
    await open(page, vp.width, vp.height);
    await seek(page, 3100);
    for (const kind of ['drone', 'track'] as const) {
      const scene = `${vp.width}x${vp.height} ${kind}`;
      await page.evaluate((k) => {
        const s = (window as unknown as Win).__skeinStore.getState();
        const l = s.curr!.links;
        s.select(k === 'drone' ? { kind: 'drone', id: l[0] } : { kind: 'track', origin: l[1], seq: l[2] });
      }, kind);
      await expect(page.getByTestId('panel').locator('[data-fact]').first()).toBeVisible(poll);
      await framesSettled(page);
      const { facts, height } = await page.evaluate(() => {
        const grid = document.querySelector('[data-testid="panel"] [data-testid="facts"]')!;
        return { facts: grid.querySelectorAll('[data-fact]').length, height: grid.getBoundingClientRect().height };
      });
      density[scene] = (100 * facts) / height;
      await expect.poll(async () => ((f) => f.outside + f.underChrome)(await labelFacts(page)), poll).toBe(0);
      await expect.poll(opaque, poll).toBe(0);
      underOpaque[scene] = await opaque();
      const chevron = page.getByTestId('offscreen-chevron');
      underControls[scene] = (await symbolsUnder(page, page.locator('.zoom'))) + ((await chevron.isVisible()) ? await symbolsUnder(page, chevron) : 0);
    }
  }
  record({ cardFactsPer100px: density, symbolsUnderOpaqueChrome: underOpaque, symbolsUnderControls: underControls });
  for (const [scene, d] of Object.entries(density)) expect(d, scene).toBeGreaterThanOrEqual(3);
});
```
It adds `framesSettled` and `symbolsUnder` to the spec's `./frame` import (beside `bannerCovered`
and `labelsOutside`), and its `Store` gains
`select(s: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void` (L17).

Density is read over the facts grid's height (notes §9 item 9's "its height"). Over the whole
card it would count the sections too, which no layout of the facts could pass; over the grid it
fails a one-column layout, the waste the check is for.

`a11y.spec.ts`: add two scenes after `laptop, card in the list slot`, the eighth, their floors set on
the first run to the logged `checked − 10`, as the file's comment on `floor` asks. The scene before
them leaves a 1366 × 768 viewport, a drone's card in the list slot and the run seeked back to 1800,
so each sets its own state (M13); the file's `Store` gains `setKeysOpen(open: boolean): void`. The
cards change what the existing card scenes check (`drone selected`, `track selected` and `truth`,
floor 31 each; the laptop's, floor 32): a count under its floor is a finding to trace to the text
axe no longer reads, never a floor to lower.
```ts
    {
      // The list rail (design §4.8): the Tracks list, grouped, with its search.
      name: 'the Tracks list',
      floor: 20,
      within: '[data-testid="list-slot"]',
      show: async () => {
        await page.setViewportSize({ width: 1600, height: 900 });
        await page.evaluate(() => {
          const s = (window as unknown as Win).__skeinStore.getState();
          s.setKeysOpen(false);
          s.select(null);
        });
        await expect(page.getByTestId('list-slot').locator('button.list-row').first()).toBeVisible({ timeout: 20_000 });
      },
    },
    {
      // A drone card with its WHY factors open (notes §9 item 5).
      name: 'a drone card, factors open',
      floor: 30,
      within: '[data-testid="panel"]',
      show: async () => {
        await page.evaluate((drone) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          s.select({ kind: 'drone', id: s.curr!.links[drone] });
        }, LINK.drone);
        await page.getByTestId('show-factors').click();
        await expect(page.getByTestId('panel').locator('.factors').first()).toBeVisible({ timeout: 20_000 });
      },
    },
```
The test's title gains `, the Tracks list, a drone card with its factors open`; its comment's time
is re-measured (17.1 s with eight scenes; × 5.5 × 1.6 stays inside its 240 s).

- [ ] **Step 2: Run the standing gates and the suites**

Check the machine's load first (`docs/perf/m1/measurements.md`). From the repository root:
```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py && bash tools/parity/parity.sh && bash tools/metrics/summaries.sh --check
cargo build --release -p skein-cli && ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
node tools/perf/wasm-tick.mjs scenarios/valley-watch.json
cd web && npm run wasm && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
READABILITY=1 npx playwright test --grep @readability
npx playwright test e2e/a11y.spec.ts --no-deps
```
Expected:
- everything passes; custody is ≥ 0.80, unchanged from M1.5a;
- the readability suite's five tests pass: the 75 reference scenes with `outside` and `underChrome`
  at 0 and `fewestFriendlyPx` ≥ 40, and the banner, Plex and cold-font test with the list and the
  new cards on screen (every text in IBM Plex; the fonts fetched ≤ 250 KB, 88,992 B at M1.5a);
- nothing under `docs/metrics/` changes;
- the mean WASM tick is ≤ 3 ms.

Record in `docs/perf/m1-5/b-measurements.md` (M17), each as its command, the time it ran and its
output line for line, as `docs/perf/m1/measurements.md` does:
- `snapshotBytes`, `peakTracks` and `trailBytes`;
- `cardFactsPer100px`, `symbolsUnderOpaqueChrome` and `symbolsUnderControls`, and the a11y log;
- the smoke report's timings for the five new tests and the suite (`--workers=1`, with the JSON
  reporter, as M1.5a's measurements file ran it). A test whose `ciTimeout` figure was estimated takes
  its measured one.

**CI's shards (H6).** Split the `chromium` project's tests as `--fully-parallel --shard=i/2` splits
them (file order), put the `after` project's time on the second, and multiply each by 5.5. M1.5a's
were 161.0 s and 169.5 s locally, 14.8 and 15.5 min on CI; the five new tests, about 110 s locally
(est.), add about 5 min to each. Keep each shard under about 20 min. If one is not, `ci.yml` goes
to three shards (`shard: [1, 2, 3]`, `--shard=${{ matrix.shard }}/3`, the `after` step on shard 3,
the job's name `of 3`), and the note says so.

- [ ] **Step 3: Measure the budgets on the desktop**

```bash
cd web && for f in dist/assets/index-*.js dist/assets/index-*.css; do printf '%s ' "$f"; gzip -c "$f" | wc -c; done
gzip -c src/wasm/pkg/skein_wasm_bg.wasm | wc -c
PERF=1 npx playwright test --grep @perf --headed
cp captures/perf/probe-desktop.json ../docs/perf/m1-5/b-desktop.json
cp captures/perf/probe-desktop-uncapped.json ../docs/perf/m1-5/b-desktop-uncapped.json
node ../tools/perf/probe-table.mjs ../docs/perf/m1-5/a-desktop.json ../docs/perf/m1-5/b-desktop.json ../docs/perf/m1-5/b-desktop-uncapped.json
```
As M1.5a's close-out did: `dist` is built from the measured commit with the tracked tree clean, so
`buildCommit` has no `-dirty`; the probe stays `m1-5a-1` (M1.5b changes none of its measures); and a
timed run with a `cargo`, `rustc`, `skein`, `clippy-driver` or `wasm-pack` process in its window is
discarded (`measurements.md`'s interference guard).
Expected:
- JS + CSS gzipped ≤ 404,732 B (decimal kB, M1.5a's L10 ruling; L21);
- the WASM gzipped is reported against M1d's 216,323 B;
- the probe's frame p95 at 16× (the list open and trails on, as the app ships) is ≤ 16.7 ms
  (M1.5a: 2.9 ms).

The gzip sizes join `b-measurements.md`, which follows `measurements.md`'s form: the measured
commit, the time, the machine, then each command's output line for line. A miss is reported to the
controller before the note is
written. Design §7's full budget run,
`panelUpdateMs` included, is M1.5d's.

- [ ] **Step 4: Capture, and score the traits this slice claims**

Run `cd web && CAPTURE=1 npx playwright test --grep @capture --workers=1`. That runs every
capture, M1.5a's `a-*` too, which the open list now changes; each waits on `still` (polled) before
its shot, and the `b-*` captures do the same. Fix any capture the lists or cards broke with the smallest
test-only edit (H5, M14). Those likely to:
- `capture-m1d.spec.ts` (about line 197): `track-nis` contains `bound 5.99`, not `95 % bound 5.99`;
- `capture.spec.ts` (about lines 401 and 632): they log `custody-count` and `high-line`, whose ids
  stay, so only the logged text changes;
- a picker that clicks from 120 px in takes `__skeinStage`'s left edge, as Task 4's smoke edits do.

Open the six `b-*` captures and the retaken `a-five-seconds-*`, and score each trait:

| Trait (design Appendix A) | M1.5b's claim | Capture |
|---|---|---|
| L3 One entity model: name, disposition, provenance, freshness | Partial: every track has a station number, an origin and an age; drone freshness from heartbeats is M2's | `b-track-card` |
| L5 A searchable, grouped entity list beside the map | Met | `b-search`, `a-five-seconds-1600` |
| L6 An inspector card from summary to detail, ending on an action | Met | `b-track-card`, `b-drone-card-factors` |
| L7 Freshness explicit for every entity | Partial: tracks' age in rows and cards, and a drone's last report; drone staleness is M2's | `b-track-card` |
| L13 The map is instrumented | Partial: zoom and the off-screen chevron added; measure is M3's, Follow M7's | `b-jump`, `a-five-seconds-1600` |
| L15 Sensor coverage shown in place | Partial: the selected drone's footprint outline; team coverage by age is M2's | `b-footprint` |

Check design §4.13 against the captures: no reference-console palette, icons or microcopy ("Entity Explorer"
is not a panel name here). A capture short of its claim is a finding for the report, never a reason
to change the claim.

- [ ] **Step 5: Write the release note**

Create `docs/releases/m1-5b.md`. Its numbers are copied from Steps 2–4, truncated, never rounded up.
1. **Headline:** design §8's M1.5b sentence; the second of M1.5's four slices.
2. **What changed**, a short paragraph each: the engine step (numbers, trails, format 6; the digest
   changed once and behaviour not at all, per `the_ledger_is_bookkeeping_only` and the unchanged
   summaries); names; lists; cards; trails and the footprint; jumps; the camera's instruments.
   The instruments: the compass and the scale bar fade to 40 % over a symbol, and the zoom pair and
   the chevron, being controls, never fade (owner decision, 2026-09-30; L18). A new selection out of
   sight is flown into sight once, a camera move rule 8 now names (M15).
3. **Measurements**, target against measured, each citing `../perf/m1-5/b-measurements.md` or
   `../perf/m1-5/b-desktop.json` (M17): snapshot bytes before and after (notes §2.2: about +3.7 %,
   est.), `peakTracks`, `trailBytes`, the WASM tick and size, the bundle, the frame p95, the card
   density, the CD2 counts, and `sceneStats.footprintClipped` at the captures.
4. **Checks:** Step 2's commands and results. 5. **Design traits:** Step 4's table and captures.
6. **Honest limits:** Needs attention follows the landed state until M1.5c (R7); a number follows
   a station track, not a vehicle (a split takes a new number, a merge breaks the trail); departure 5
   is inherited by the lists' custody columns; the range ring's 40 % awaits M1.5d's review (R15);
   in 3D or on a tilted map a fly solves at the camera target's height, so it can end a few px off
   centre over high ground (about 5 px for 100 m at 30° and 12 m/px; L8); the laptop and phone are
   not measured (OD5).
7. **Carried:** to M1.5c, alerts and losses in Needs attention, unheld durations, orders, Layers,
   the slot maps and Truth salience; to M1.5d, the study note's marching squares and Chaikin.
   M1.5a's carries to M1.5b (its release note) are each closed by name: the lists with the back
   control and ↑/↓, the card, station numbers and trails, `F` with fly-to, the zoom buttons and the
   chevron, CD2's 40 %, and focus after the card closes (to its row, not the map).

- [ ] **Step 6: The roadmap**

`docs/roadmap.md`:
- the status line's `(M1.5a done)` becomes `(M1.5a and M1.5b done)`;
- the M1.5 row's status becomes
  `In progress: M1.5a and M1.5b done ([M1.5b release note](releases/m1-5b.md)); M1.5c next`;
- the Links list's M1.5 line gains
  `· M1.5b: [plan](plans/2026-09-30-m1-5b-lists-and-cards.md) · [release note](releases/m1-5b.md)`;
- "Next plan"'s item 2 reads `**M1.5b Lists and cards** (done, [release note](releases/m1-5b.md)):`.

Check: `grep -c "releases/m1-5b.md" docs/roadmap.md` prints 3.

- [ ] **Step 7: Commit**

```bash
git add web/e2e/readability.spec.ts web/e2e/a11y.spec.ts docs/releases/m1-5b.md docs/perf/m1-5/b-desktop.json docs/perf/m1-5/b-desktop-uncapped.json docs/perf/m1-5/b-measurements.md docs/roadmap.md
git commit -m "docs(release): M1.5b Lists and cards: station numbers, lists, cards, trails and jumps, with their checks and the traits they claim"
```
Add any capture spec Step 4 fixed, and `ci.yml` if Step 2 sharded it, by name.

## Exit criteria (notes §10, M1.5b)

| Criterion | Where |
|---|---|
| The engine step lands first, with the §9 Rust tests | Task 1: the ledger's tests, `the_ledger_is_bookkeeping_only`, `display_events_carry_the_station_numbers`, the frame tests |
| Parity and resume | Task 1, Steps 5 and 12; Task 12, Step 2 |
| The summaries unchanged except `final_digest` | Task 1, Step 5 (R16) |
| An `autonomy-reviewer` pass | Task 1, Step 13 |
| Smoke: the lists | **lists and instruments**: Tasks 3, 4 and 5 |
| Smoke: the card | **cards**: Tasks 2, 6, 7 and 9 |
| Smoke: trails after a seek | Task 8 |
| Smoke: event jumps | Task 10 |
| Smoke: the laptop's list-card turn-taking | **the laptop**: Task 7 |
| The standing gates (custody ≥ 0.80, parity, the WASM tick, cargo, boundary, web tests and smoke, metrics, readability) | Task 12, Step 2 |

## Self-review

**Coverage** (design §8's M1.5b row; the brief; the M1.5a ledger's carried items):

| Item | Task |
|---|---|
| Station numbers `T039`, the 60 × 1 Hz history, the last measured position, `SNAPSHOT_FORMAT` 6, `TRACK_STRIDE` 14, the trail layer, one digest change | 1 |
| Numbers on screen (F38, cold visitor #2); the Origin fact | 2, 7 |
| Fly-to (F35); `F`; the zoom buttons and the off-screen chevron (F16) | 3 |
| The compass over symbols (CD2); a selection under its own card | 3 |
| The Tracks, Drones and Areas lists; search; hover; fly-to (F23) | 4, 5 |
| Lenses in the lists (F37); the poison tests extended (M2 §10) | 4, 5 |
| The card: summary, facts, sections, actions (F20); WHY and Show factors (F21); buttons (F22) | 6, 7 |
| The laptop's back control and ↑/↓ (F3); focus after closing the card | 7 |
| Trails (TR3, F18) | 8 |
| The smoothed footprint (F19) | 9 |
| Event jumps that pause, select, label and pulse (F34, cold visitor #7) | 10 |
| Keys `F` and `/` (F36); the Esc order (design §5) | 3, 4 |
| Render on demand (8b): a fly, a pulse and the chevron draw while paused; every new store key classed | 1, 3, 4, 6, 7, 10 |
| The pre-flight's rulings: H1–H8, M1–M17, and the lows applied | across 1–12, each marked by its id |
| The amendments M1.5b owns | 11 |
| Readability, axe, captures at 1600 × 900, 1366 × 768 and 1366 × 630, budgets, traits, release note, roadmap | 12 |
| The friendly-pixel floor with trails on (M1.5a's watch item) | 8 |
| M1.5a's carries to M1.5b | 3–7, 10; listed in Task 12's note |

Out of scope, as the slice table puts it: the Truth-lens salience (M1.5c), alerts, orders, Layers,
the slot maps, lanes and imagery.

**Counts.** The smoke suite grows from 57 tests (55 `chromium`, 2 `after`) to 62, the five new ones;
axe from eight scenes to ten; the readability suite from four tests to five.

**Placeholder scan.** Three kinds of value are measurements, each with its source step:
- the smoke tests' `ciTimeout` figures, estimates marked `(est.)` until timed;
- the a11y floors, set on the first run;
- the release note's numbers.

No step says "similar to Task N"; Task 5's `modelOf` branches and Task 7's `stepRows` name their
anchors in Task 4.

**Type consistency.** These names are spelled the same in every task that uses them:
`PictureLedger` and its accessors, `StationBrain::{ledger, clear_ledger}`, `TRAIL_STRIDE`,
`TRAIL_SAMPLES`, `TRAIL_PERIOD_TICKS`, `Sim::{write_trails, trail_tick}`, `TrackNumber`,
`forecast_s`, `WasmSim::{trails, trailTick}`; `TRACK.number`, `TrailLayer`, `Frame.trail`,
`trailDue`; `numberName`, `ownName`, `originText`, `trackName`, `namesOf`, `numberIndex`; `FlyGoal`,
`flight`, `flyTo`, `flying`, `reducedMotion`, `stageTarget`, `flightScale`, `insetRect`, `chevronAt`,
`chevronDriver`, `overSymbols`; `Grown`, `grow`; `ListRow`, `ListModel`, `trackModel`, `droneModel`,
`areaModel`, `selectionKey`, `sameSelection` (`state/selection.ts`), `stepRows`, `rowMatches`,
`filterGroups`, `modelOf`; the store's `trails`, `listPanel`, `listQuery`, `hover`, `factorsOpen`,
`returnTo`, `closeCard`, `selectSeq`, `named`, `nameDrones`; `pulsing`, `PaceState.named`;
`droneSummary`, `trackSummary`, `heldSince`, `identityHistory`; `trailSegmentsInto`, `mergeBreaks`,
`outlineLoops`, `chaikin`, `sceneStats`, `jumpTarget`, `MAX_NAMED`; in `e2e/frame.ts`, `ciTimeout`,
`framesSettled` and `symbolsUnder`.

The test ids are `list-slot` (with `data-panel`), `list-search`, `list-count`, `offscreen-chevron`,
`summary`, `facts`, `freshness`, `show-factors`, `show-footprint`, `high-priority` and `back`, each
created before the first test that reads it; `activity`, `reason`, `alternatives`, `held-options`,
`custody-count`, `track-nis`, `history` and `high-line` stay on the parts that replace today's (H5).

**Departures, each argued above:** R5 (the optional trail field), R7 (provisional groups), R16 (the
summaries check as two checks), R18 (card density over the facts grid), R19 (the summary's words,
IDENTITY's merges, View as's names). R11 is the owner's decision, no longer a departure.
