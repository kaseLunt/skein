# M1.5c Alerts, Orders and Legend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> Revised 2026-10-01 after a pre-flight scan against M1.5b at `048b519`, and re-synced with M1.5b's final-review fix round
> at `e3eb553` (SYNC B7). Committed on `m1-5c-alerts` on 2026-10-02, cut from M1.5b's PR head (#8); main is merged in
> once #8 lands.

**Goal.** "What needs the operator, at a glance" (design §8), drawn to the standards a defense C2 is read against:
- the engine's transition events, and an alert queue derived from them as a pure function of the log, with ISA-18.2
  acknowledgment states, three tiers by shape and token (the Attention mark is a triangle), and a red toast only when
  playback crosses a lost track;
- every symbol's frame redrawn to MIL-STD-2525D through the one atlas (friend-air arch, installation block, a deeper
  quatrefoil), each with its SIDC, slot maps for every symbol and a test that no slot value has two owners;
- track age at constant hue in two levels from one 10 s threshold, read by one predicate in the map, labels, lists, card
  and queue on the same tick; the red `×` retired for a hollow square at the last measured position;
- the orders log with lifecycle chips, the Layers panel as the legend (with a glossary), Truth salience, the timeline's
  three lanes, the Zulu date-time group in the strip, and `--muted` raised to 1472H's 6:1.

**Architecture.**
- **Engine** (Task 1). `display_events` gains `CustodyShort`, `CustodyMet`, `TrackStale` and `TrackFresh`, each by station
  number, and `TrackDropped` gains `last_measured` and `neighbor` (the duplicate rule). The "before" state is
  `Sim::conditions`, recomputed from the restored state on `load_snapshot`, so the events are restore-invariant. Events
  stay outside the state and the digest: no summary changes, no `SNAPSHOT_FORMAT` step.
- **One track state** (Task 2). `scene/trackState.ts` holds `isStale`, `custodyClass` (over its count-based core,
  `custodyClassOf`, which the map's allocation-free loop reads) and `needsMark`, the only places those rules are written, as
  `holders.ts` holds custody. The threshold is the engine's (`ViewConfig.stale_after_s`).
- **The atlas** (Tasks 3–4). `BOX_PX` 48; the 2525D frames; badges at one anchor pair; a lost cell and an untracked-ghost
  cell; every symbol's SIDC beside its shapes. List rows and card headers inherit through `SymbolGlyph`.
- **Alerts** (Tasks 6–8). `ui/alerts.ts` builds episodes from the log once, grown as it grows (`alertLog`), and reads them
  at a tick (`alertsAt`). The queue reads them at the landed tick, sampled at `FIGURE_HZ`; the map reads them at the display
  frame's tick, allocating nothing. No derived alert value enters the store; acknowledgments do (`acks`, drawn). The queue
  is the operator's in every lens and names tracks by identity under View as; the map's alert marks follow the frame's lens
  (the Lenses constraint).
- **Chrome** (Tasks 5, 9–13). The strip's DTG is the clock's own sample; the orders log is the store's record of every
  input sent; the lanes split the event strip; Layers builds every swatch from the map's own constants.

**Tech stack.** Rust 1.93 (edition 2024), wasm-bindgen; React 19, three 0.185, @react-three/fiber 9, zustand 5, Vite 8,
Vitest 4, Playwright 1.61, `@axe-core/playwright` 4.13.0. **No new package.**

**Spec.**
- [Design](../specs/2026-09-29-m1-5-c2-frame-design.md) ("design §n"): §4.1, §4.3, §4.5, §4.9–§4.13, §5, §6, §8, Appendix A.
- [Build notes](../specs/2026-09-29-m1-5-c2-frame-build-notes.md) ("notes §n"): §3, §4.1, §7, §9, §10, §11, §12.
- **The standards rulings (binding; adopted during M1.5b; they implement OD22–OD24).** This plan restates each ruling in
  its own words with its public source key (MIL-STD-2525D, MIL-STD-1472H, ISA-18.2) and cites it as "ruling n". The
  working notes behind them stay outside the repository, and no vendor's material is quoted anywhere.
- Owner decisions: OD22 (constant hue per identity), OD23 (no 2525 "S" amplifier: a documented deviation), OD26 (the
  five-second test's trouble moves to the contested world; M1.5 records "all held" honestly), US English in every
  user-facing string.
- [M1.5b plan](../plans/2026-09-30-m1-5b-lists-and-cards.md), whose final state this plan builds on (**SYNC Bn** below), and
  the M2a UI part's plan (committed with that part), whose sync points S5–S10 this plan settles.

**North-star check (OD6).** Moment 1, "held at a glance", and its second question, "which one is in trouble": the bell, the
queue's first row and the map's mark answer it on one tick. At Valley Watch T+05:10 they answer with the queue Task 14
measures at tick 3,100 of seed 1, quoted as measured (OD26): "nothing flagged" only if that count is 0, since a lost entry
holds until acknowledged and "every track is held" does not imply an empty queue. The frame now reads as standards-conformant to the audience it is for: 2525D frames with SIDCs, ISA-18.2
alarm states and rates, 1472H contrast, a Zulu DTG. It adds no autonomy: the engine change is presentation events only.

## Global Constraints

- **Repository.** `C:\Users\kasel\source\repos\skein`, branch `m1-5c-alerts`, cut from `e3eb553` (M1.5b's PR #8 head) and
  merged with `main` once #8 landed (`0c11778`, main at `3684c3e`). Git Bash, LF line endings.
- **Content boundary** (`CLAUDE.md`). Sensing, tracking, comms, coordination and supervision only.
  - No 2525 hostile, suspect, joker or faker frame, the diamond included, on the map or in the chrome: the Attention icon
    is a triangle (ruling 6), and the diamond leaves the system.
  - No X across any symbol (2525D: destroyed), no slash (damaged), no engagement bar, target designator, guarded-unit,
    combat-effectiveness or signature field, no crosshair, reticle or target box. The lost mark is a hollow square.
  - Vehicles stay of unknown affiliation: a track's SIDC names no vehicle class (entity `000000`). "Lost" means a track
    the station dropped.
- **The standards values** (rulings 1–7), exact:
  - atlas cell `BOX_PX` 40 → 48 (C = 24); badges 10 px at NW (C − 15, C − 13) and NE (C + 15, C − 13);
  - friend air: an arch 14 × 17 px, a semicircle r 7 about (C, C − 1.5) on legs to y = C + 8.5, open at the base, 2 px
    stroke, round caps; fill 0.35 for custody and handover; hollow searching; hollow with a center dot idle;
  - friend installation: `rect(C − 8, C − 5, C + 8, C + 5)` hollow 2 px, with a filled block whose ink is 4 × 3 px,
    `rect(C − 1, C − 7, C + 1, C − 6)` stroked 2 px, its base on the frame stroke's center line (ruling 1's 4 × 3 block,
    as ink; Task 3's `familyOf` test and its extent `[-11, -10, 11, 8]` hold only for this rectangle);
  - unknown ground: lobe centers ±4.6, radius 4.4 (18 px across, notches 2.8 px); held fill 0.35; HIGH outer frame
    `quatrefoil(3)` at 1.5 px; attention triangle 6 px, apex up, above the frame's halo; selection ring r 14;
  - age: two levels at constant hue, one step at 10 s; `trackStale` `#a78d31` (the fresh yellow's chromaticity at 48 %
    luminance, 3.18:1 on lit terrain); label `STALE 0:12` in `--attention`; dashed never means age;
  - lost: a 10 px hollow square in `--alert`, 2 px, haloed, unbacked, at the last measured position, labeled
    `T041` / `LOST · LAST MEASURED T+04:40` in text ink, for 60 s of simulated time or until acknowledged;
  - DTG `301405Z SEP 26` (DDHHMMZ MON YY), Plex Mono 13 px muted, after `T+`, before the rate chip; `301405Z` below
    1500 px with the full form in its tooltip; from the session's UTC start, read in the clock's own sample;
  - alert tiers: Alert a filled square in `--alert`, Attention a filled triangle in `--attention`, Info a hollow ring in
    `--muted`; severity inks on icons only, words in text ink; hollow icons for acknowledged entries;
  - ISA-18.2: annunciated entries (Attention and Alert) per 10 min, mean ≤ 2 (maximum manageable), no window > 10 (flood);
  - `--muted` `#8593a1` → `#95a4b3` (6.94:1 on `--panel`, 6.29:1 on `--panel-raised`); `palette.boundary` follows.
- **Determinism** (`CLAUDE.md`). The new events read station state and the custody-link rule (`Sim::custody_holders`, drone
  state under M1c departure 5, as the LINK layer reads it: C2, S9); their "before" state lives in `Sim`, outside
  `SimState`. `BTreeMap` only; integer `%` only (`tick % TRAIL_PERIOD_TICKS` on `u64`), never float `%`; no clock, no
  I/O. `skein-autonomy` is untouched. **No digest change:** every commit passes `bash tools/metrics/summaries.sh
  --check` with nothing regenerated, and `SNAPSHOT_FORMAT` stays 7; if a summary changes, stop and report. Parity is never
  loosened (`bash tools/parity/parity.sh`).
- **The event contract** (Task 1): `CustodyShort { track, number, held, slots }`, `CustodyMet { track, number }`,
  `TrackStale { track, number }`, `TrackFresh { track, number }`; `TrackDropped` adds `last_measured: { e, n, tick }` and
  `neighbor: { number, distance_m } | null`; `ViewConfig.stale_after_s` 10. None of them is a timeline mark or a jump
  target.
- **Colors** only in `scene/palette.ts` and `ui/app.css`'s `:root`, held equal by `readability.test.ts`; no new hue.
  **Line widths** only in `scene/lineWidths.ts`; new: `badge: 1.5`, `symbolGhostUntracked: 2.5`, `deadReckoned: 1.5`, and
  `contour: 1.5`, the terrain shader's contour width named where it was a literal (Task 13), so the legend's swatch is the
  map's own.
- **US English** in every user-facing string (center, color, gray, behavior, acknowledged). Map amplifiers (label line 2
  and cluster badges) are upper case (2525D §5.3.6); panels and cards keep sentence case.
- **Render on demand** (`scene/pace.ts`, `demand.ts`; M1.5a's two periodic clocks owing frames, M1.5b Task 3's clamp
  firing `change` every frame). Paused and still, the canvas draws nothing beyond the labels' owed frame
  (`framesWhileStill` ≤ 2):
  - every new store key is classed in the task that adds it: **drawn** `acks`, `layers`, `alertToast`; **quiet**
    `landedFrame`, `orders`, `epochMs`, `alertFocus`. `pace.test.ts`'s tripwires stand: every declared property classed
    (actions declared as methods, `ackAlert(…): void;`), and no scene file or `LabelLayer.tsx` names a quiet key;
  - no new interval or animation loop: the DTG is drawn from `useClockTick()`; the queue and the bell are sampled with
    `useSampled` at `FIGURE_HZ`; the onset pulse is CSS on a row and the bell, never on the canvas;
  - no scene layer and no `useFrame` writes the store; derived alert state never enters it;
  - a chrome piece whose words change keeps its box (the lens bar's `not in picture` count, in `StageChrome.tsx`, reserves
    the width of its longest text), so `watchChrome` never fires from a label solve (no solve → resize → solve loop).
- **Lenses (design §5, F37).** One boundary, checked the same way in every task (the controller's ruling on the
  pre-flight's H1):
  - the alert panel, the bell and the rail's badge are the operator's queue in every lens, as the status strip's custody
    figure is, and alarms are annunciated whatever the view (ISA-18.2): no lens hides an entry, the count or the red toast;
  - no station number (`T###`) appears on screen under View as. Alert rows and the red toast name tracks by identity
    there (`ownName`, `D12·#3`), as the timeline does (`describe`'s `own`); an entry's words that would name a second
    track by number (a likely duplicate's) name none. The Orders panel follows the same rule, since its titles and
    refusal words name tracks (Task 9). The glossary's fixed examples (`T039`) are legend text, not a track's number:
    Task 13's page-wide View-as check reads every visible text on the page and leaves out the glossary by its
    `data-glossary` selector, with a comment saying why;
  - every Go to under View as, whatever it goes to (a number, a point, a box, or a guard's drone), returns to the operator
    picture first (`goTo`, Task 7);
  - the map's alert marks follow the lens the display frame was filled for (`frameCache.lens`, as `Trails` reads it), so
    no lost mark and no entry-driven triangle is drawn under View as (Task 8);
  - Task 10's alert and frame jump actions (open an entry, open Orders, frame a point or a box) run only outside View as;
    M1.5b's `viewedTarget` narrowing stands for the selection;
  - poison cases pin each: no lost row and no `T###` in a row (Task 6), no lost mark from a View-as frame (Task 8), Go to
    back to Picture (Task 7), no jump action (Task 10), no `T###` in an order card (Task 9), the alerts smoke test's
    View-as pass (Task 8), and the page-wide View-as check (Task 13).
- **Bundle (design §7).** JS + CSS gzipped stays ≤ 404,732 B; M1.5b measured 388,380 B at `048b519` (16,352 B left; M1.5b
  alone added 19,253 B), and its fix round re-measures it before it merges: Task 1 starts from that figure. Every task's
  report gives `npm run build`'s JS + CSS gzip (Task 16 Step 3's loop) and its delta from the task
  before; the controller tracks the headroom and checks the projection after Task 8 (the checkpoint after it). New
  test-only code loads by dynamic import so it stays out of the main chunk (Task 4's `slotSprites`).
- **Readability** (main §9). M1.5a's reference scenes keep labels `outside` and `underChrome` at 0 (`labelsOutside`);
  `fewestFriendlyPx` ≥ 40 (it was 75 at the OD25 merge, under keep-station); text only in Plex's covered characters
  (`fontCoverage.test.ts`); axe at 0 violations on every new surface.
- **Tests** (`CLAUDE.md`). Unit tests for every pure function; poison tests extend to alerts and list rows; smoke tests
  extend the suite's existing page loads, and only the alerts test is new; `test.setTimeout(onCi(ciTimeout(LOCAL_MS)))`
  on each smoke test it adds or lengthens (`onCi` is `smoke.spec.ts`'s own, as M1.5b's tests use it), `(est.)` until timed
  (the slowest of three local runs); `expect.poll` with `{ timeout: 20_000 }` for anything frame-bound, never a sleep; a
  smoke test that seeks and then waits for still frames pauses first (`App.tsx` plays at session start, and a seek does not
  pause); byte-exact comparisons only for parity and replay.
- **CI** (M1.5b Task 12's split: web shards 1–3 by `--shard=i/3` over the untagged tests, shard 4 the `@heavy` ones, the
  20-seed gates in their own job). Each web shard stays under about 15 min (M1.5b's target; 13.7, 12.6, 14.2 and 14.0 min
  at `048b519`). M1.5c's added time is placed, not left to file order: the alerts test lands in shard 2's span (Task 7),
  and Task 16 rebalances by the list reporter's times; a fifth web runner is allowed if a shard still passes about 15 min,
  flagged for the owner at the PR (runner minutes). The projection at planning puts shard 2's job at about 16.4 min (12.6,
  plus the alerts test's 34 s (est.) × 5.5 ≈ 3.1, plus Task 16's four axe scenes ≈ 0.7), so that rebalance is expected,
  not hypothetical.
- **Captures:** `cd web && npm run build && CAPTURE=1 npx playwright test e2e/capture-m1-5.spec.ts --workers=1` (the
  OD25 merge's finding: three workers time out on long seeks), into `web/captures/m1-5/`, under design §8's names
  (`c-alerts`, `c-lost-track`, `c-orders`, `c-layers`, `c-handover-4x`, `c-truth-ghosts`, `c-lanes`). Every capture
  passes `?epoch=2026-09-30T13:59:50Z`, so its DTG is fixed (`301405Z SEP 26` at T+05:10): the new ones in their URLs,
  and the retaken `a-*` and `b-*` ones through `capture-m1-5.spec.ts`'s `openAt`, which Task 16 gives the parameter.
- **Code.** Anchors are exact and occur once; if a review has moved one, apply the stated intent. Before each commit:
  `cd web && npm run lint && npm run typecheck`, or `cargo fmt --all && cargo clippy --workspace --all-targets -- -D
  warnings`. No file name may differ only in case from a sibling.
- **Parallel work.** Check the machine's load before a timing or a capture (the interference guard,
  `docs/perf/m1-5/measurements.md` § "The interference guard"); never stop a process you did not start.
- **Commits.** Conventional, staged by file name, **no trailers**.

## Review Focus

Each item is pinned by a test in its owning task.
1. **A seek, a seek's preview, a branch or a restore raises no alert and no toast; acknowledgments survive seeks; a branch
   before an entry clears its acknowledgment.** An operator scrubbing back to look at a loss must not be shouted at, nor
   find yesterday's acknowledgment gone. Task 6: `alerts.test.ts`'s landed-tick case, and `store.test.ts`'s landed frame
   (a preview leaves it) and its acknowledgments across a seek and a branch; Task 8: `store.test.ts`'s `watchAlertToasts`
   case (a seek's preview and a seek's landing across a loss raise no toast, a frame that stepped across it raises one) and
   the alerts smoke test (a seek to a drop shows the entry and the mark and no toast; playing across it raises one).
2. **The 10 s boundary on one tick.** A track whose age crosses 10 s between two frames must change ink, mark, label,
   list group, card chip and queue together, though the frame carries its age as f32 seconds: the state on the same
   frame, the figures (`STALE 0:12`) at their 2 Hz. Task 1:
   `transition_events_agree_with_the_frame_layers_on_every_tick` (the engine's integer rule against the web's predicate
   over full runs); Task 2: `isStale` at 99 and 100 ticks in f32, `trackState.test.ts`'s five readers at 9.9, 10.0 and
   12.4 s, and the label's text key carrying the state (`LabelLayer.test.ts`); Task 8: the short track's triangle in its
   symbol, row and card on the tick its entry opens; Task 14 checks every tick of 20 seeds.
3. **Idle frames from the new chrome.** A paused, still canvas with the Alerts panel open, the bell counting, the DTG
   showing, the red toast up, Truth's count shown and a layer toggled draws at most the labels' owed frame. Task 8 extends
   the smoke test "paused and still"; Tasks 5–13 class every key (`pace.test.ts`); Task 11 reserves the count's width in
   the lens bar (`StageChrome.tsx`).
4. **Renames, merges and chattering.** An entry follows its station number through a rename, ends at a merge that retires
   it, and a condition that returns within 30 s reopens its entry (`×2`) unacknowledged, while one that returns later
   opens a new one. Task 6: `alerts.test.ts`'s rename, merge and reopen cases.
5. **The laptop.** At 1366 × 768 and 1366 × 630 the strip keeps `T+`, the compact DTG, the chip and the bell; the Alerts,
   Orders and Layers panels fit the 272 px slot, and a card takes the slot from any of them with its back control, whose
   focus goes back to the panel's rail button by `data-panel`, never to the page. Task 5 extends the laptop's strip smoke
   test; Task 7 the back control (`Panel.tsx`); Task 16 captures and axes the 1366 scenes.
6. **No station number under View as, and no alarm hidden by a lens** (the Lenses constraint). The queue, the bell, the
   badge and the toast stay the operator's in every lens; their words, the order cards and the map do not leak a `T###` or
   a lost mark into View as, and every Go to and jump action leaves it first or does nothing. Tasks 6–10's poison cases,
   the alerts smoke test's View-as pass and Task 13's page-wide View-as check.

## How this plan resolves the spec's open points

- **C1. The transition events' "before" state lives in `Sim`** (`conditions`, by station number), filled at the end of
  every `display_events` and recomputed from the restored state at the end of `load_snapshot`, so a restored run emits
  what a straight run does (notes §3.1). `picture_before` keeps each track's estimate beside its identity (Task 1 review's
  ruling on the coasted estimate), exact after a restore since step 7 refills it from the state. Nothing enters
  `SimState`: no digest change.
- **C2 (settles S9). The custody conditions count the custody-link rule's drones,** the LINK layer's: one function,
  `Sim::custody_holders`, feeds both `write_custody_links` and the events, so on every tick the alert agrees with the map,
  the HUD and the lists, which read the links (`holders.ts`). Under M1c's departure 5 that is drone state, as the held count
  already is. The M2a UI part's Task 5 Step 6 replaces that one function's body with the station's heard fleet
  (`picture_held_track`) when it moves the web's links to the station's; the web derivation then needs no change.
- **C3. One track state** (`scene/trackState.ts`): `FRESH_S` becomes 10 there (the engine's `TrackStale`, pinned by
  `contract.test.ts`, which compares `ViewConfig.stale_after_s` with `FRESH_S` itself), `isStale` counts it in whole ticks
  (`HALF_TICK_S`), and a source scan allows no other comparison with `FRESH_S`. The custody rule is written once there too:
  `custodyClassOf(custodians, linked, slots)`, which `custodyClass` and the map's per-frame loop both call. The View-as coverage wash, which reused `FRESH_S` for its own 5 s, takes its
  own `COVERAGE_FRESH_S = 5`, so its meaning and M1d F8's caption are unchanged.
- **C4. Alerts are built in two layers.** `alertLog(events, hz)` grows a list of episodes with the log (`grow`, as
  `numberIndex` does), rebuilt only for a replaced log (a branch, a session); `alertsAt(input)` reads them at a tick. The
  queue reads the landed tick (`landed`); the map reads the display frame's tick, consistent with the symbols it draws,
  and allocates nothing per frame (`custodyOpenAt`, `forEachLostMark`).
- **C5. Unheld and short are one cause, `custody`: below its slots.** One entry runs through a change between them, so the
  mark, the Needs-attention row and the queue never flicker when a second custodian comes or goes; its words say the
  current state (`unheld for 0:12`, `held by 1 of 2 for 0:10`). A fall from short to unheld re-annunciates it (`×2`,
  unacknowledged). Notes §3.2's two rows become one (Task 15).
- **C6. Stale entries open at `TrackStale`, with no on-delay:** the 10 s is the threshold itself (ruling 3), so the ink
  step, the mark, the `STALE 0:12` text, the list row and the entry change on one tick.
- **C7. A lost mark's card is its alert entry.** A click on the square, or on its label, opens the Alerts panel at its
  entry, whose two lines give the last measured position and time, the last custodian and the drop's time (notes §4.1's
  "small card"). The stage asks `alertTarget` (`LabelLayer.tsx`) before `clickTarget`, which never turns a lost mark into
  a selection. No new selection kind, so focus, the lists and the inspector stay two-kind.
- **C8. The onset pulse is the chrome's:** one CSS pulse on the new row and on the bell (rule 8; none under reduced
  motion). The map's triangle appears without a pulse, so no alert keeps the canvas drawing.
- **C9. Ghosts' draw order.** Tracked ghosts stay under the picture's symbols, as now (a ghost drawn over its own track
  would cut the track's frame with its halo); untracked ghosts draw over every picture symbol and never dim. Design §4.5's
  "above tracks and their ellipses" holds for the ellipses, which every symbol draws above.
- **C10. The lanes collapse to one strip below 720 px tall,** where the timeline is 56 px and three 8 px lanes do not fit.
- **C11. The epoch** is `Date.now()` once at session start (the web layer; the determinism rule binds model, autonomy and
  engine), or `?epoch=` (ISO 8601 with `Z` or an offset, so it never reads as local time) for tests, captures and M3's
  share links. A seek, a branch and a replay never move it.
- **C12. Orders are the store's record of every input sent** (`orders`, quiet), joined to the log for `AT STATION` and
  `ENDED`; a refusal keeps its card with M1d's words, and a branch discards the orders scheduled after it.
- **C13. Layers toggles only what is safe to hide** (design §4.11): contours, roads, context terrain, trails, custody
  links, Truth's error lines and the selected drone's footprint (the existing `showFootprint`). Drones, tracks, attention
  marks, lost marks, ghosts, watch areas, orders and the exercise boundary have no toggle.
- **C14 (settles S6). Map amplifiers are upper case:** label line 2 (`UNHELD`, `STALE 0:12`, `1 OF 2`, `HIGH`,
  `HANDOVER · 180 M AGL`, `180 M AGL`, `NOT IN PICTURE`, `LOST · LAST MEASURED T+04:40`) and cluster badges
  (`4 CUSTODY · 2 SEARCHING`). Every age figure reads `0:12` (`ageClock`, in `labels.ts`).
- **C15. The icon set** gains the three severities (and hollow variants), the bell, orders, layers and acknowledge; the
  lost mark is the square, never a `×`.
- **C16. Jumps** (M1.5b Task 10's R13 carry): a jump to a lost drop opens its entry; to an area input, its order card.
  Both reuse `jumpTo` (`ui/jump.ts`), and both act only outside View as (the Lenses constraint).
- **C17. The alert count's revisit trigger is ISA-18.2's** (ruling 6), replacing notes §3.3's "two attention entries a
  minute": F25/F26 are revisited if seed 1 averages more than 2 annunciated entries per 10 minutes or any 10-minute window
  holds more than 10, or the release note records why a 20-minute, 12-vehicle exercise justifies the gap.
- **C18. The lens rule for the alert chrome** (F37 clarified; the controller's ruling). F37 says the queues are the
  operator's and no lens changes them; M1.5b's invariant says no station number shows under View as. Both hold: the queue
  keeps every entry, its count and its toast in every lens, and names tracks by identity under View as, as the timeline
  does. Everything drawn on the stage follows the frame's lens. Task 15 writes the clarification into design §5.

## Settled for the M2a UI part (S5–S10)

The M2a UI draft's sync points, as this plan lands them. Each names the symbol the UI part builds on.

| Id | Settlement |
|---|---|
| **S5** | `BOX_PX` 48. One anchor pair in `scene/symbolGeometry.ts`: `BADGE_NW` (C − 15, C − 13) and `BADGE_NE` (C + 15, C − 13), `BADGE_PX` 10, both `Point`s. Handover is the NW badge; no cell is dashed. `LINE_PX.badge` 1.5 is defined here (M2a reuses it, never redefines it). `archPoints()` and `stationShapes()` are exported for M2a's `drone-ghost` and `ground-station-mast` cells. Drone cells stay 0–3 and track cells 4–11 (`trackCell({ held, high, mark })`, its arithmetic `4 + 4·held + 2·high + mark`), so M2a appends after `lost`. `marks.ts`: `MARK.lost` is 5 (M2a's `MARK.group` 6, `MARK.droneGhost` 7). `scene/slotMaps.ts` holds the slot maps with the drones' `no contact` (NE, slashed ring) **reserved** since M2a; M2a moves it live in `slotMaps.ts` and its test |
| **S6** | `FRESH_S` 10, in `scene/trackState.ts` (no longer `palette.ts`). Label line 2 is upper case: M2a's `LAST_WORD` is `'LAST'`, and `ageClock` already exists in `ui/labels.ts`. Cluster badges are upper case: M2a's expectation reads `4 CUSTODY · 2 SEARCHING · 3 OUT` |
| **S7** | `ui/alerts.ts`: `alertLog(events, hz)`, `alertsAt(input: AlertInput): AlertView`, `AlertEntry`, `AlertGo` (`number`, `drone`, `point` and `box`), and `ExternalEntry { key, level, onset, name, message, go, holding }`, which `AlertInput.extra` takes. `AlertInput.own` (optional) names tracks by identity under View as; `alertsNow(s, extra?)` reads the lens from the state M2a already passes, so M2a's one caller (the Alerts panel's `read`, which `useAlertBadge` shares) and its `alertsAt` test change nothing. M2a maps `commsEntries(log, landedFrame.contact, landedFrame.fleet, landed, hz)` into `ExternalEntry`s (`holding: level === 'attention'`); the store's `landedFrame` is the landed frame. The icons are `AlertIcon`, `AttentionIcon` and `InfoIcon` in `ui/icons.tsx`, each with a `hollow` prop |
| **S8** | `ui/layers.ts`: `layerGroups(ctx: LayersContext): LayerGroup[]`, a group `{ id: 'basemap' \| 'picture' \| 'truth' \| 'view'; title; rows; foot? }`, a row `{ id, label, caption?, swatch: Swatch, toggle: LayerToggle \| 'footprint' \| null }` (`'footprint'` is the store's `showFootprint`); `LAYER_DEFAULTS`; the store's `layers` (drawn) and `toggleLayer(id)`. M2a appends its rows to the `picture` and `truth` groups and adds `'comms'` to `LayerToggle` (the store's `layers` record gains it, default off) |
| **S9** | `CustodyShort` and `CustodyMet` count the drones of `Sim::custody_holders`, the custody-link rule (C2). M2a's Task 5 Step 6 **runs**: it replaces that function's body with the station's heard fleet, and its cut-world test applies |
| **S10** | The strip, left to right: `SKEIN` · exercise · [`T+05:10` · DTG · rate chip · time chip] · spacer · custody · (M2a's Mesh) · fleet · message rate · bell · keys. The Mesh readout goes between the custody summary and the fleet bar, where `Hud.tsx`'s comment reserves it |

## Sync points with M1.5b (B1–B6 landed at `048b519`; B7 landed at `e3eb553`, PR #8)

B7 was re-checked against the landed fix round at `e3eb553`; confirm its line numbers once PR #8 merges. Where a step depends on one, it says `SYNC Bn`.

| Id | M1.5b work | Landed at `048b519` (what this plan builds on) | Where M1.5c touches it |
|---|---|---|---|
| B1 | Task 7: the track card | **Landed.** `ui/trackCard.ts` `trackCard(id: TrackId, s: TrackCardStore, session: TrackCardSession): TrackCard`; `TrackChip { text, tone }`; `glyph: { cell, age } \| null`; the station card's lines `const held` … `const condition` (`:102–106`) and its glyph `trackCell(held, stale, t.high)` (`:131`); the own card's glyph `trackCell(claimed.length > 0, age > FRESH_S, high)` (`:166`); `TrackCardStore` holds `events`, `TrackCardSession` `tickHz`. `trackInk(age)` in `SymbolGlyph.tsx`; the store's `returnTo` (quiet) and `closeCard()` | Task 2 (the chips read `trackState.ts`), Task 3 (both glyph calls), Task 8 (the glyph's mark from the custody entry) |
| B2 | Task 8: trails | **Landed.** `scene/trailMath.ts` `trailSegmentsInto(pos, alpha, at, layer, row, tick, e0, n0, merges, hz, ground, spans?: Float64Array)`, newest segment first, each segment's two end ticks in `spans` (`[k * 2]` the newer end, `[k * 2 + 1]` the older); `TrailBuffers.spans` allocated; the per-track loop is the pure exported `trailsInto(out, c, f, rows, events, hz, ground)`, run only when `trailsDue(…)` says so; `MIXED_INKS` 4; `LINE_PX.trail` 1.5; `sceneStats.trailSegments`, `sceneStats.trailBuilds` | Task 2 (the two-level ink through `trackColorInto`; the mixes' eviction counter), Task 12 (the dead-reckoned split reads `spans`, inside `trailsInto`) |
| B3 | Task 9: the footprint | **Landed.** `palette.ts` `FOOTPRINT_FILL_ALPHA` 0.08; `scene/Footprint.tsx` exports `FOOTPRINT_OUTLINE_ALPHA` 0.6, `FOOTPRINT_RING_ALPHA` 0.4 and `FOOTPRINT_STYLES { outline, ring }`, each a `WideLineStyle` whose color is premixed over the background at opacity 1 | Task 13 (the footprint row's swatch is `FOOTPRINT_STYLES.outline`) |
| B4 | Task 10: event jumps | **Landed.** `timelineMath.ts` `jumpTarget(events, tick): { select, drones }` (its six assertions in `timelineMath.test.ts`); `ui/jump.ts` `jumpTo(to)` (called by `Timeline.tsx` and `EventStrip.tsx`; `jump.test.ts`), with `viewedTarget` narrowing under View as; `writeSymbols(w, c, s, station, f, hover = null, named = NONE, phase = 1)`; `PULSE_MS` in `ui/rates.ts`; `pulsePhase(named, now, reduced)` in `scene/pace.ts` | Task 8 (`writeSymbols`' `alerts` after `phase`), Task 10 (`jumpTarget`'s `alert` and `frame`; `jumpTo`'s actions) |
| B5 | Task 11: spec amendments | **Landed** (`3b6beaf`, 23 amendments). Design §10.1 "As built in M1.5b"; its "Age ink" bullet leaves §4.1's and §4.6's ramp wording to M1.5c. Routed to M1.5c by its heading: main §4.3, §7.2 (the lost mark), §7.5 (lanes, chips), §8.1, §9 validation; M2 §9 (placements, alert rows, the coverage row), §8, §4.2, §10 (poison tests), §14 | Task 15 applies every routed text still unapplied |
| B6 | Task 12: close-out | **Landed** at `048b519` but for its close-out commit: `e2e/frame.ts` `ciTimeout`, `framesSettled`, `symbolsUnder`; `a11y.spec.ts` has **twelve** scenes (240 s timeout); CI: web shards 1–3 `--grep-invert @heavy --fully-parallel --shard=i/3`, shard 4 `--grep @heavy`, the unit checks and the `after` project on shard 2, the two 20-seed gates in a `gate` matrix job (13.7, 12.6, 14.2, 14.0 min estimated, quiet). `docs/perf/m1-5/b-measurements.md`, `b-desktop.json` and `b-desktop-uncapped.json` were untracked drafts at `048b519`: M1.5b's close-out commits them before its PR (final review m-7) | Task 16 (four more axe scenes, the shard figures, the probe table against `b-desktop.json`) |
| B7 | The M1.5b final-review fix round (LANDED, `5973554`..`e3eb553`, PR #8) | (1) `Panel.tsx`: a `focusout` listener on the `<aside>`; the pure rule `rescuesFocus({ slot, fell, gone, pressed })` (`Panel.tsx:73`) decides, one frame later, to focus the card's `h2`; a capture-phase `pointerdown`/`mousedown` press guard leaves a click's focus alone; Esc/close still go through `handBack` (I-1 a, b); (2) Footprint `aria-disabled={viewing}` with a guarded `onClick`, styled by `.btn.quiet[aria-disabled='true']` (I-1 c); (3) `leftLens` also clears `toast`; refusals name their track by `noticeTrackName(s, id)` (`store.ts:442`), which is `ownName` under View as (m-1); (4) `ListPanel.tsx`: `frameShows(c, s)` and `selectedKeyOf(rows, selection)`; the resample key is `` `${drawnKey}|${landedKey}` `` (`:115`), `landedKey` taking `seeks` once `frameShows`; the scroll keys on `[selection, selectedKey]` (m-2); (5) `timelineMath`'s rename names by `trackName(r.new, r.number)` and `trackName(r.old, r.retired)` (m-3); (6) "Meters" in `CursorReadout.tsx` (m-4); (7) `search.ts` matches a `T` query through `numberName` (m-5); (8) `askedHolder(links, origin, seq)` in `holders.ts:32`, which `queriedDrone` (still in `useSelectionQuery.ts`) calls (m-6) | Task 7 edits `Panel.tsx` (keep the rescue and `rescuesFocus`; `handBack` changes beside it; a new panel's controls get the same rescue for free); Task 6 edits `ListPanel.tsx` (its resample key becomes `` `${drawnKey}|${landedKey}|${acks.size}` ``); Tasks 6, 8 and 9 rely on (3)'s rule: Task 6 writes it once as the pure `lensName(own)` in `trackNames.ts` (a station number in Picture and Truth, the identity under View as), makes `noticeTrackName` a thin store-reading wrapper over it (it reads the store and looks the number up at `curr`'s tick, so the pure derivations cannot call it), and replaces `timelineMath`'s private `namer` with it; the queue's rows (Task 6), the red toast (Task 8) and the order cards and refusals (Task 9) name tracks through it, and no task adds a second namer; Task 1 edits `timelineMath.ts`'s `describe` beside (5); Task 13's search step builds on (7); Tasks 2, 3 and 8 edit `trackCard.ts`, whose `queriedDrone` import from `useSelectionQuery` does NOT move. **Re-check these anchors once PR #8 merges (line numbers at `e3eb553`)** |

If Task 12 slips to M1.5d (ruling 4 allows it), Task 4's `dead-reckoned` condition becomes `reserved('M1.5d', 'layer')`
and `Since` gains `'M1.5d'` (`'M1' | 'M1.5' | 'M1.5d' | 'M2a' | 'M2b' | 'M2c' | 'M2e'`, so the call compiles; the slot test's
`live` rule, M1 or M1.5, already treats it as reserved), Task 13 leaves out the `deadReckoned` row and its swatch test
line, and Task 15's design §4.6 and §4.11 and main §7.2 texts drop the dotted tail.

## File structure

| File | Responsibility | Task |
|---|---|---|
| `crates/skein-engine/src/{sim.rs,frame.rs,query.rs}`, `crates/skein-cli/src/fixtures.rs` | Transition events, `custody_holders`, the duplicate rule, `stale_after_s` | 1 |
| `web/src/transport/{types.ts,decode.ts,contract.test.ts}`, `web/src/transport/fixtures/*` | The event and view-config contract | 1 |
| `web/src/scene/{trackState.ts,trackState.test.ts}` (new), `palette.ts`, `terrainMaterial.ts`, `holders.ts`, `Trails.tsx` | One track state; two-level ink; the wash's own constant | 2, 8 |
| `web/src/ui/{labels.ts,LabelLayer.tsx,lists.ts,trackCard.ts,LensSwitch.tsx,app.css}` | Upper-case amplifiers; the readers of the track state; the lost mark's click | 2, 6, 8, 11 |
| `web/src/scene/{symbolGeometry.ts,symbolAtlas.ts,lineWidths.ts,marks.ts,Symbols.tsx}`, `web/src/ui/{SymbolGlyph.tsx,icons.tsx}` | 2525D frames, badges, cells, SIDCs | 3, 8, 11 |
| `web/src/scene/{slotMaps.ts,slotMaps.test.ts,slotSprites.ts}` (new) | The slot maps and their test | 4 |
| `web/src/ui/{dtg.ts,dtg.test.ts}` (new), `Hud.tsx`, `format.ts`, `App.tsx` | The Zulu DTG, the strip's order, the bell's slot | 5, 7 |
| `web/src/ui/{alerts.ts,alerts.test.ts}` (new), `web/src/ui/trackNames.ts`, `web/src/state/store.ts`, `web/src/scene/pace.ts` | The derivation, acknowledgments, the landed frame; the one lens-aware namer (`lensName`) | 6 |
| `web/src/ui/{AlertsPanel.tsx,SlotPanel.tsx,goTo.ts,AlertToast.tsx}` (new), `ToolRail.tsx`, `Panel.tsx`, `ListPanel.tsx`, `icons.tsx`, `keys.ts`, `layout.ts`, `StageChrome.tsx`, `Overlays.tsx` | Alerts on screen; `openPanel` and `togglePanel`; the one card-in-slot rule | 7, 8 |
| `web/src/ui/{orders.ts,orders.test.ts,OrdersPanel.tsx}` (new), `web/src/scene/flight.ts` | The orders log; a polygon's box (`boxOf`) | 9 |
| `web/src/ui/{timelineMath.ts,EventStrip.tsx,Timeline.tsx,jump.ts}` | The lanes; jumps to drops and area inputs | 10 |
| `web/src/scene/{trailMath.ts,Trails.tsx,wideLines.ts}` | The dead-reckoning tail | 12 |
| `web/src/ui/{layers.ts,layers.test.ts,LayersPanel.tsx,search.ts}` (new but `search.ts`), `scene/{Terrain.tsx,Roads.tsx,ContextTerrain.tsx,Links.tsx,TruthLens.tsx,terrainMaterial.ts,lineWidths.ts}` | The legend and its toggles; the contour width named; the search's 2525 forms | 13 |
| `web/src/alertCount.test.ts` (new, `ALERTS=1`) | ISA-18.2 rates, the frame-event check over 20 seeds, the T+05:10 queue | 14 |
| `docs/specs/*.md` | The amendments M1.5c owns | 15 |
| `web/e2e/*` | Smoke, readability, axe and capture tests | 2, 4–11, 13, 16 |
| `.github/workflows/ci.yml`, `docs/releases/m1-5c.md`, `docs/perf/m1-5/{c-measurements.md,c-desktop.json,c-alerts.json}`, `docs/study/m1-5-c2-frame.md`, `docs/roadmap.md` | Close-out | 14, 16 |

---

### Task 1: The engine's transition events and the duplicate rule

Notes §3.1: four presentation events by station number, and a drop's last measurement and neighbor. The events compare
this tick with the previous one only; the previous one is recomputed after a restore (C1). The custody count is the LINK
layer's own rule (C2, S9). A fresh `autonomy-reviewer` reviews it, since it reads the station's and the drones' state.

**Files:**
- Modify: `crates/skein-engine/src/{sim.rs,frame.rs,query.rs}`, `crates/skein-cli/src/fixtures.rs`;
  `web/src/transport/{types.ts,decode.ts,contract.test.ts}`, the regenerated `web/src/transport/fixtures/*`,
  `web/src/ui/timelineMath.ts`, and every unit test that builds a `TrackDropped` event (typecheck lists them:
  `viewLens.test.ts`, `jump.test.ts`, `timelineMath.test.ts` among them). `web/src/worker/fakeEngine.ts` builds no
  `TrackDropped` and no view config (`fakeEngine.ts:33–36`), so it is untouched.

**Interfaces:**
- Consumes: `StationBrain::{picture, picture_renames, ledger, intent}`, `PictureLedger::{number, dropped, trail,
  trail_tick}`, `skein_autonomy::ledger::{LastMeasured, TRAIL_PERIOD_TICKS}`, `skein_autonomy::custody::track_priority`,
  `Sim::{operator_track_for, operator_picture, drones, mission, bundle}`, `frame::LINK_MATCH_M`, `TrackingParams::ticks`.
  `sim.rs` imports none of `LastMeasured`, `TRAIL_PERIOD_TICKS`, `track_priority` or (outside its test module)
  `LINK_MATCH_M` today; Step 2 adds them.
- Produces:
  - Rust: `sim::TRACK_STALE_S` (10.0), `sim::Neighbor { number, distance_m }`, `sim::LastMeasured` (a re-export, so the
    CLI's fixtures name it without a new dependency), `EventKind::{CustodyShort, CustodyMet, TrackStale, TrackFresh}`,
    `TrackDropped.{last_measured, neighbor}`, `Sim::custody_holders()` (crate), `duplicate_of(...)` (crate),
    `ViewConfig.stale_after_s`;
  - TS: `SimEventKind`'s four new kinds and `TrackDropped`'s two fields (`LastMeasuredAt`, `DropNeighbor`),
    `ViewConfig.stale_after_s`.

- [ ] **Step 1: Write the failing Rust tests**

In `sim.rs`'s test module (it has `sim`, `custody_sim`, `drain_events` and the frame writers), add, importing
`crate::frame::{LINK_STRIDE, TRACK_STRIDE}` (`LastMeasured` comes through `super::*`, from Step 2's re-export):
```rust
    #[test]
    fn the_duplicate_rule_compares_both_tracks_at_the_last_measurement() {
        // The dropped track was last measured at tick 1234 at (500, 500); the newest trail sample is at tick 1300.
        let last = LastMeasured { e: 500.0, n: 500.0, tick: 1234 };
        let coasted = Vec2::new(900.0, 500.0);
        // Number 7's sample at the whole second 1230 (index (1300 − 1230) / 10 = 7) lay 60 m away; it has moved on since.
        let mut near = vec![[0.0f32, 0.0]; 60];
        near[7] = [560.0, 500.0];
        // Number 3 stands 40 m from the coasted estimate now, but at 1230 it lay 400 m from the measurement.
        let mut far = vec![[0.0f32, 0.0]; 60];
        far[7] = [500.0, 900.0];
        let others = [(3, Vec2::new(940.0, 500.0), &far[..]), (7, Vec2::new(2000.0, 0.0), &near[..])];
        assert_eq!(duplicate_of(last, coasted, &others, 1300), Some(Neighbor { number: 7, distance_m: 60.0 }));
        // A track younger than the measurement (no sample that old) is compared at the drop: coasted against its estimate.
        let young = [(9, Vec2::new(950.0, 500.0), &near[..2])];
        assert_eq!(duplicate_of(last, coasted, &young, 1300), Some(Neighbor { number: 9, distance_m: 50.0 }));
        // Beyond the custody links' 100 m, none; at equal distances, the smaller number.
        assert_eq!(duplicate_of(last, coasted, &[(9, Vec2::new(1100.0, 500.0), &near[..2])], 1300), None);
        let tie = [(9, Vec2::new(950.0, 500.0), &near[..2]), (4, Vec2::new(850.0, 500.0), &near[..2])];
        assert_eq!(duplicate_of(last, coasted, &tie, 1300).map(|n| n.number), Some(4));
    }

    #[test]
    fn transition_events_agree_with_the_frame_layers_on_every_tick() {
        // The web reads a track's custody from the LINK layer and its age from the TRACK layer (`trackState.ts`), and its
        // alerts from these events: on every tick they must agree, or the map and the queue disagree (Review Focus 2). The
        // stale test is the web's own predicate on the f32 age, against the engine's count of whole ticks.
        let worlds: [fn(u64) -> Sim; 2] = [sim, custody_sim];
        let mut seen = [0usize; 4];
        let (mut tracks, mut links) = (Vec::new(), Vec::new());
        for make in worlds {
            let mut s = make(1);
            // Per number, from the events alone: 0 met, 1 short, 2 unheld; and stale.
            let mut from_events: BTreeMap<u32, (u8, bool)> = BTreeMap::new();
            for _ in 0..3000 {
                s.step();
                for e in s.drain_events() {
                    match e.kind {
                        EventKind::CustodyShort { number, held, .. } => {
                            from_events.entry(number).or_default().0 = if held == 0 { 2 } else { 1 };
                            seen[0] += 1;
                        }
                        EventKind::CustodyMet { number, .. } => {
                            from_events.entry(number).or_default().0 = 0;
                            seen[1] += 1;
                        }
                        EventKind::TrackStale { number, .. } => {
                            from_events.entry(number).or_default().1 = true;
                            seen[2] += 1;
                        }
                        EventKind::TrackFresh { number, .. } => {
                            from_events.entry(number).or_default().1 = false;
                            seen[3] += 1;
                        }
                        _ => {}
                    }
                }
                s.write_operator_tracks(&mut tracks);
                s.write_custody_links(&mut links);
                // TRACK: origin 0, seq 1, age 10, slots 12, number 13. LINK: drone 0, origin 1, seq 2, kind 3 (1: handover).
                for row in tracks.chunks(TRACK_STRIDE) {
                    let mine: Vec<&[f32]> = links.chunks(LINK_STRIDE).filter(|l| l[1] == row[0] && l[2] == row[1]).collect();
                    let custodians = mine.iter().filter(|l| l[3] == 0.0).count() as f32;
                    let class = if mine.is_empty() { 2 } else if custodians > 0.0 && custodians < row[12] { 1 } else { 0 };
                    let stale = f64::from(row[10]) >= TRACK_STALE_S - DT / 2.0;
                    let number = row[13] as u32;
                    let got = from_events.get(&number).copied().unwrap_or((0, false));
                    assert_eq!(got, (class, stale), "tick {} T{number:03}", s.tick());
                }
            }
        }
        assert!(seen.iter().all(|&n| n > 0), "every kind occurs: {seen:?}");
    }

    #[test]
    fn every_drop_reports_its_last_measurement_and_any_neighbor_within_link_range() {
        let (mut drops, mut neighbors) = (0, 0);
        let mut s = sim(1);
        for _ in 0..3000 {
            s.step();
            let live: Vec<u32> = s.operator_picture().iter().filter_map(|t| s.state.station.ledger().number(t.id)).collect();
            for e in s.drain_events() {
                if let EventKind::TrackDropped { number, last_measured, neighbor, .. } = e.kind {
                    drops += 1;
                    assert!(number > 0 && last_measured.tick < e.tick, "tick {}: {last_measured:?}", e.tick);
                    if let Some(n) = neighbor {
                        neighbors += 1;
                        assert!(n.distance_m <= LINK_MATCH_M && n.number != number && live.contains(&n.number), "{n:?}");
                    }
                }
            }
        }
        assert!(drops > 0, "the patrol world drops tracks");
        // Recorded, not gated: the release note quotes how many drops the rule called likely duplicates.
        println!("drops {drops}, likely duplicates {neighbors}");
    }
```
In `display_events_regenerate_identically_after_a_restore`, after the handoff check and before `assert_eq!(ea, eb, …)`:
```rust
            // The transition events too: the patrol world's unheld tracks and staleness, the custody world's recoveries.
            let any = |k: fn(&EventKind) -> bool| ea.iter().any(|e| k(&e.kind));
            if world == 0 {
                assert!(any(|k| matches!(k, EventKind::CustodyShort { .. })) && any(|k| matches!(k, EventKind::TrackStale { .. })));
            } else {
                assert!(any(|k| matches!(k, EventKind::CustodyMet { .. })), "no custody recovered after the restore");
            }
```

Run: `cargo test -p skein-engine sim::tests`
Expected: FAIL to compile (no `duplicate_of`, `Neighbor`, `TRACK_STALE_S`, the new kinds).

- [ ] **Step 2: The events, the conditions and the duplicate rule**

`sim.rs`'s imports: `use skein_autonomy::ledger::PictureLedger;` becomes
```rust
use skein_autonomy::custody::track_priority;
use skein_autonomy::ledger::{PictureLedger, TRAIL_PERIOD_TICKS};
/// A dropped track's last measurement, in its events: re-exported so the web fixtures (`skein-cli`) name it.
pub use skein_autonomy::ledger::LastMeasured;
```
and `use crate::frame::LINK_MATCH_M;` joins the `crate::` imports (the test module's own import of it goes).
`skein-cli/Cargo.toml` is unchanged: it depends on `skein-engine` and `skein-model` only.

In `sim.rs`, beside `EventKind`:
```rust
/// A track turns stale when its age (ticks since its last measurement) reaches this, s (M1.5 notes §3.1; standards ruling
/// 3): the one threshold every view of age uses (`ViewConfig::stale_after_s`; the web's `trackState.ts`).
pub const TRACK_STALE_S: f64 = 10.0;

/// The nearest other operator track a dropped track lay beside at its last measurement (`duplicate_of`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Neighbor {
    pub number: u32,
    pub distance_m: f64,
}
```
`EventKind::TrackDropped` gains, after `number`:
```rust
        /// Where and when it was last measured (the ledger's record): where the lost mark stands.
        last_measured: LastMeasured,
        /// The nearest other operator track within `LINK_MATCH_M` at that moment: a likely duplicate (`duplicate_of`).
        neighbor: Option<Neighbor>,
```
and `EventKind` gains, after `Custody`:
```rust
    /// A numbered track's custody fell below its slots, it entered the picture below them, or it moved between short and
    /// unheld: `held` custodians (0 when no custody link reaches it at all) of `slots` (M1.5 notes §3.1). Presentation only.
    CustodyShort { track: TrackId, number: u32, held: u32, slots: u32 },
    /// Its custody reached its slots again (a drone handing over alone holds it, so it is not short).
    CustodyMet { track: TrackId, number: u32 },
    /// Its age reached `TRACK_STALE_S`.
    TrackStale { track: TrackId, number: u32 },
    /// A measurement brought its age back under `TRACK_STALE_S`.
    TrackFresh { track: TrackId, number: u32 },
```
Below them:
```rust
/// A track's custody against its slots, as the operator view counts it (the web's `custodyClass`, the same rule): unheld
/// when no custody link reaches it, short with at least one custodian and fewer than its slots, else met. A drone handing
/// over holds the track (make-before-break) but is no custodian.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum CustodyClass {
    Met,
    Short,
    Unheld,
}

/// A numbered track's conditions at the end of a tick: what the next tick's transition events compare with (C1).
#[derive(Clone, Copy, Debug, PartialEq)]
struct TrackCondition {
    track: TrackId,
    class: CustodyClass,
    custodians: u32,
    slots: u32,
    stale: bool,
}

/// The duplicate rule (M1.5 notes §3.1, I-A; F26): the nearest of `others` (number, current estimate, trail newest first
/// at `trail_tick`) within `LINK_MATCH_M` of a dropped track at its last measurement `last`, both at the same moment. The
/// other track stands where its trail sampled it at the last whole second at or before `last.tick` (at most 1 s earlier,
/// under 20 m at 20 m/s); one with no sample that old is compared at the drop instead, the dropped track's coasted estimate
/// `coasted` against its current estimate. Ties go to the smaller number. Presentation only.
pub(crate) fn duplicate_of(
    last: LastMeasured,
    coasted: Vec2,
    others: &[(u32, Vec2, &[[f32; 2]])],
    trail_tick: u64,
) -> Option<Neighbor> {
    let whole = last.tick - last.tick % TRAIL_PERIOD_TICKS;
    let at = Vec2::new(last.e, last.n);
    let mut best: Option<Neighbor> = None;
    for &(number, now, trail) in others {
        let sample = (whole <= trail_tick)
            .then(|| ((trail_tick - whole) / TRAIL_PERIOD_TICKS) as usize)
            .and_then(|k| trail.get(k));
        let distance_m = match sample {
            Some(&[e, n]) => (Vec2::new(f64::from(e), f64::from(n)) - at).norm(),
            None => (now - coasted).norm(),
        };
        if distance_m <= LINK_MATCH_M
            && best.is_none_or(|b| distance_m.total_cmp(&b.distance_m).then(number.cmp(&b.number)).is_lt())
        {
            best = Some(Neighbor { number, distance_m });
        }
    }
    best
}
```
`Sim`: `picture_before` becomes `Vec<(TrackId, Vec2)>` (doc: "the operator picture's identities and estimates before this
tick's station step: a drop's coasted estimate, the duplicate rule's fallback; refilled from the state in step 7, so exact
after a restore"), and a new field follows it:
```rust
    /// Each numbered track's conditions at the end of the latest tick (C1): the transition events' "before". Recomputed
    /// from the state at the end of `load_snapshot`, so a restored run emits what a straight run does. Outside the state.
    conditions: BTreeMap<u32, TrackCondition>,
```
`conditions: BTreeMap::new()` in `new`. Step 7's refill becomes
`self.picture_before.extend(st.station.picture().iter().map(|t| (t.id, t.est.pos())));`. At the end of `load_snapshot`,
before `Ok(())`: `self.conditions = self.track_conditions();`.

In `frame.rs` (`use skein_model::msg::TrackId;` becomes `use skein_model::msg::{NodeId, TrackId};`), above
`write_custody_links`, which is rewritten on it:
```rust
    /// Each drone's custody link (spec §7.2): the drone, the operator track its own held track links to
    /// (`operator_track_for`), and whether it is handing that track over. One rule for the LINK layer and the custody
    /// transition events (M1.5c's C2), so the map and the alert queue agree on every tick. Drone state (M1c departure 5)
    /// until the M2a UI part moves this one function to the station's heard fleet.
    pub(crate) fn custody_holders(&self) -> impl Iterator<Item = (NodeId, TrackId, bool)> + '_ {
        self.drones().iter().filter_map(move |d| {
            let b = d.brain.custody()?;
            let (slot, handover) = match b.duty() {
                Duty::Custody { slot, .. } => (slot, false),
                Duty::Handover { slot, .. } => (slot, true),
                Duty::Search { .. } => return None,
            };
            let own = b.perception().track(slot.track)?;
            self.operator_track_for(own.id, own.est.pos()).map(|id| (d.id, id, handover))
        })
    }

    pub fn write_custody_links(&self, out: &mut Vec<f32>) {
        out.clear();
        for (drone, id, handover) in self.custody_holders() {
            out.extend_from_slice(&[drone as f32, id.origin as f32, id.seq as f32, f32::from(u8::from(handover))]);
        }
    }
```
In `sim.rs`, a method on `Sim` (`track_priority` from the imports above; `TrackingParams` is imported already):
```rust
    /// Each numbered operator track's conditions now (C1, C2): its custody against its slots by the custody-link rule
    /// (`custody_holders`), its slots by the station's own priority rule (as the TRACK layer's), and whether its age has
    /// reached `TRACK_STALE_S`, counted in whole ticks.
    fn track_conditions(&self) -> BTreeMap<u32, TrackCondition> {
        // Per operator track: its custodians, and whether any link (a handover included) reaches it.
        let mut links: BTreeMap<TrackId, (u32, bool)> = BTreeMap::new();
        for (_, id, handover) in self.custody_holders() {
            let l = links.entry(id).or_insert((0, false));
            l.0 += u32::from(!handover);
            l.1 = true;
        }
        let (intent, ledger) = (self.state.station.intent(), self.state.station.ledger());
        let custody = &self.bundle().scenario.custody;
        let stale_ticks = TrackingParams::ticks(TRACK_STALE_S, DT);
        let now = self.tick();
        let mut out = BTreeMap::new();
        for t in self.operator_picture() {
            let Some(number) = ledger.number(t.id) else { continue };
            let (_, slots) = track_priority(intent, &self.mission().areas, custody, t.id, t.est.pos());
            let slots = u32::from(slots);
            let (custodians, linked) = links.get(&t.id).copied().unwrap_or((0, false));
            let class = if !linked {
                CustodyClass::Unheld
            } else if custodians > 0 && custodians < slots {
                CustodyClass::Short
            } else {
                CustodyClass::Met
            };
            let stale = now.saturating_sub(t.meas_tick) >= stale_ticks;
            out.insert(number, TrackCondition { track: t.id, class, custodians, slots, stale });
        }
        out
    }
```
`display_events` becomes (its rename, confirmation, custody and evaluator parts unchanged in substance; the drop part and
the transitions new):
```rust
    fn display_events(&mut self, t: u64) {
        let now = self.track_conditions();
        let station = &self.state.station;
        let (picture, renames, ledger) = (station.picture(), station.picture_renames(), station.ledger());
        let mut out = Vec::new();
        let mut push = |kind| out.push(Event { tick: t, kind });
        for kind in rename_events(renames, ledger) {
            push(kind);
        }
        let has = |id: &TrackId| picture.binary_search_by(|t| t.id.cmp(id)).is_ok();
        // Every operator track after the step, as the duplicate rule compares it (number, estimate, trail): built only on a
        // tick that drops a track, so the other ticks allocate nothing for it (pre-flight L19).
        let mut others: Option<Vec<(u32, Vec2, &[[f32; 2]])>> = None;
        for &(id, coasted) in &self.picture_before {
            if !has(&id) && !renames.iter().any(|(old, _)| *old == id) {
                // Every track of the picture before the step has a number and a last measurement.
                let dropped = ledger.dropped().iter().find(|d| d.id == id);
                let number = dropped.map_or(0, |d| d.number);
                let last_measured = dropped.map_or(LastMeasured { e: coasted.e, n: coasted.n, tick: t }, |d| d.last);
                let others = others.get_or_insert_with(|| {
                    picture.iter().filter_map(|tr| ledger.number(tr.id).map(|n| (n, tr.est.pos(), ledger.trail(n)))).collect()
                });
                let neighbor = duplicate_of(last_measured, coasted, others, ledger.trail_tick());
                push(EventKind::TrackDropped { track: id, number, last_measured, neighbor });
            }
        }
        for tr in picture {
            let was = self.picture_before.binary_search_by(|(id, _)| id.cmp(&tr.id)).is_ok();
            if !was && !renames.iter().any(|(_, new)| *new == tr.id) {
                push(EventKind::TrackConfirmed { track: tr.id, number: ledger.number(tr.id).unwrap_or(0) });
            }
        }
        // … the custody wins, exactly as before …
        // The transitions (M1.5 notes §3.1): each numbered track against its conditions at the end of the last tick. A
        // track new to the picture compares with "met and fresh", so one that enters unheld reports it.
        for (&number, c) in &now {
            let before = self.conditions.get(&number);
            let was = before.map_or(CustodyClass::Met, |b| b.class);
            if c.class != CustodyClass::Met && c.class != was {
                let held = if c.class == CustodyClass::Unheld { 0 } else { c.custodians };
                push(EventKind::CustodyShort { track: c.track, number, held, slots: c.slots });
            } else if c.class == CustodyClass::Met && was != CustodyClass::Met {
                push(EventKind::CustodyMet { track: c.track, number });
            }
            let was_stale = before.is_some_and(|b| b.stale);
            if c.stale && !was_stale {
                push(EventKind::TrackStale { track: c.track, number });
            } else if !c.stale && was_stale {
                push(EventKind::TrackFresh { track: c.track, number });
            }
        }
        // … the evaluator's renames and transfers, exactly as before …
        self.events.extend(out);
        self.conditions = now;
    }
```
A number a merge retired or a drop ended leaves `now` and emits nothing: the web closes its entries at the
`TrackRenamed.retired` or the `TrackDropped` (notes §3.2).

In `query.rs`, `ViewConfig` gains, after `forecast_s`:
```rust
    /// A track turns stale at this age, s (`sim::TRACK_STALE_S`): the web's one age threshold (`trackState.ts`).
    pub stale_after_s: f64,
```
filled with `TRACK_STALE_S` where `Sim::view_config` builds it.

Run: `cargo test -p skein-engine -- --nocapture every_drop && cargo test -p skein-engine && cargo clippy --workspace --all-targets -- -D warnings`
Expected: PASS, the three new tests and the extended restore test among them; the drop test prints its two counts
(record them for the release note).

- [ ] **Step 3: No state moved**

```bash
bash tools/metrics/summaries.sh --check && bash tools/parity/parity.sh && python tools/check_boundary.py
cargo build --release -p skein-cli && ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
./target/release/skein bench --scenario scenarios/valley-watch-radio.json --warm-up 3000 --ticks 300 --drones 200
```
Expected: every summary unchanged; parity identical on every scenario; custody unchanged from the OD25 merge.

The events now run `track_conditions` every tick, seeks and look-ahead included (`custody_holders` is O(drones ×
tracks) through `operator_track_for`), where `write_custody_links` ran per frame. The scale probe is a committed figure:
run the `bench` line above on the commit before this task's (a `git stash` of the work, or a worktree at the base) and
after it, on a quiet machine (the interference guard), and record both per-tick figures in the task's report for
`c-measurements.md` (Task 16). A rise of more than a tenth goes to the controller with the figures before the commit.

- [ ] **Step 4: The web contract**

`crates/skein-cli/src/fixtures.rs`: `use skein_engine::sim::{DroneInfo, Event, EventKind, TrackNumber};` becomes
`use skein_engine::sim::{DroneInfo, Event, EventKind, LastMeasured, Neighbor, TrackNumber};`. In `events()`, the
`TrackDropped` sample gains
`last_measured: LastMeasured { e: 1270.0, n: 645.0, tick: 2800 }, neighbor: None`; add a second drop,
`TrackDropped { track: TrackId { origin: 9, seq: 2 }, number: 44, last_measured: LastMeasured { e: 1300.0, n: 650.0, tick: 2810 }, neighbor: Some(Neighbor { number: 39, distance_m: 40.0 }) }`,
and one each of `CustodyShort { track: TrackId { origin: 12, seq: 3 }, number: 39, held: 1, slots: 2 }`,
`CustodyMet { … number: 39 }`, `TrackStale { … number: 39 }` and `TrackFresh { … number: 39 }`; the exhaustive match
below lists the four new kinds. Regenerate:
`cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures`.

`web/src/transport/types.ts`:
```ts
/** Where and when a track was last measured (`skein_autonomy::ledger::LastMeasured`): a lost track's mark stands there. */
export interface LastMeasuredAt {
  e: number;
  n: number;
  tick: number;
}

/** The nearest other operator track a dropped one lay beside at its last measurement: a likely duplicate (notes §3.1). */
export interface DropNeighbor {
  number: number;
  distance_m: number;
}
```
`SimEventKind`'s `TrackDropped` becomes
`{ TrackDropped: { track: TrackId; number: number; last_measured: LastMeasuredAt; neighbor: DropNeighbor | null } }`, and the
union gains, each with a one-line doc comment as the Rust has:
```ts
  | { CustodyShort: { track: TrackId; number: number; held: number; slots: number } }
  | { CustodyMet: { track: TrackId; number: number } }
  | { TrackStale: { track: TrackId; number: number } }
  | { TrackFresh: { track: TrackId; number: number } }
```
`ViewConfig` gains `stale_after_s: number`. `decode.ts`: `decodeEvents` decodes the four kinds and the two fields as it
decodes the others (each number read as it reads `number`; `neighbor` null or an object of two numbers), `EVENT_KINDS`
lists the four, and `decodeViewConfig` reads `stale_after_s` as it reads `forecast_s`.

`timelineMath.ts` `describe` names the new kinds before its last line, so the union stays exhaustive (they are never
marks, so no strip shows these words), each through the lens's namer as every other kind is (under View as by identity;
`trackName` never writes `T000`, SYNC B7's rename rule):
```ts
  if ('CustodyShort' in k) return `${name(k.CustodyShort.track, k.CustodyShort.number)} short of custody`;
  if ('CustodyMet' in k) return `${name(k.CustodyMet.track, k.CustodyMet.number)} custody restored`;
  if ('TrackStale' in k) return `${name(k.TrackStale.track, k.TrackStale.number)} not measured for 10 s`;
  if ('TrackFresh' in k) return `${name(k.TrackFresh.track, k.TrackFresh.number)} measured again`;
```
The unit tests that build a `TrackDropped` add `last_measured: { e: 0, n: 0, tick: <the event's tick less 300> },
neighbor: null`: placeholders no test reads yet (Task 10 gives `jump.test.ts`'s drop the position its new test frames).

`contract.test.ts`: the station-numbers test's drop expectation gains the two fields, and:
```ts
  test("the transition events and a drop's last measurement decode; the age threshold is the engine's (notes §3.1; C3)", () => {
    const kinds = decodeEvents(fixture('events.json')).map((e) => e.kind);
    expect(kinds.find((k) => 'CustodyShort' in k)).toEqual({ CustodyShort: { track: { origin: 12, seq: 3 }, number: 39, held: 1, slots: 2 } });
    expect(kinds.flatMap((k) => ('TrackDropped' in k ? [k.TrackDropped.neighbor] : []))).toEqual([null, { number: 39, distance_m: 40 }]);
    expect(decodeViewConfig(fixture('view-config.json')).stale_after_s).toBe(10);
  });
```

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 5: Review**

A fresh `autonomy-reviewer` with the commit range: the events read station knowledge and the custody-link rule only, no
decision reads them, the conditions are restore-exact, integer `%` only, no state moved, `check_boundary.py` clean.

- [ ] **Step 6: Commit**

```bash
git add crates/skein-engine/src/sim.rs crates/skein-engine/src/frame.rs crates/skein-engine/src/query.rs crates/skein-cli/src/fixtures.rs web/src/transport/types.ts web/src/transport/decode.ts web/src/transport/contract.test.ts web/src/transport/fixtures web/src/ui/timelineMath.ts
git commit -m "feat(engine): transition events by station number (custody short and met, stale and fresh) and a drop's last measurement and likely duplicate, restore-invariant, outside the digest"
```
Add every unit test file Step 4 touched, by name. The report gives the bundle delta (the Bundle constraint) and Step 3's
two `bench` figures.

---

### Task 2: One track state: two levels of age at constant hue, from one 10 s threshold

OD22 and ruling 3. A track is fresh or stale, one step at 10 s, the hue fixed and the luminance stepped; every view reads
one predicate (C3), as `holders.ts` is the one custody rule. Label line 2 goes upper case (C14, S6). The ramp, its label
tone and the 5 s/10 s drift go.

**Files:**
- Create: `web/src/scene/{trackState.ts,trackState.test.ts}`.
- Modify: `web/src/scene/{palette.ts,palette.test.ts,terrainMaterial.ts,Symbols.tsx,marks.ts,Trails.tsx,Trails.test.ts}`,
  `web/src/ui/{labels.ts,labels.test.ts,LabelLayer.tsx,LabelLayer.test.ts,lists.ts,lists.test.ts,trackCard.ts,
  trackCard.test.ts,LensSwitch.tsx,LensSwitch.test.ts,app.css}`, `web/src/transport/contract.test.ts` (the threshold's
  pin), `web/src/readability.test.ts`, `web/e2e/smoke.spec.ts` (the label texts it reads: Step 4).

**Interfaces:**
- Consumes: `Holders`, `holdersOf`, `heldInto` (`holders.ts`); `trackCard`, `TrackCardStore`, `TrackCardSession` (SYNC B1,
  landed); `trailsInto`, `trailBuffers`, `MIXED_INKS` (SYNC B2, landed); `contrast`, `parseHex`, `toHex`, `Rgb`
  (`ui/contrast.ts`, `Rgb` an object `{ r, g, b }`).
- Produces: `FRESH_S` (10), `HALF_TICK_S`, `isStale(ageS)`, `CustodyClass`, `custodyClassOf(custodians, linked, slots)`,
  `custodyClass(h, slots)`, `needsMark(held, stale, shortOpen)` in `trackState.ts`; `COLORS.trackStale` `#a78d31`; `trackColorInto` in two levels;
  `COVERAGE_FRESH_S` (5) in `terrainMaterial.ts`; `ageClock(s)`, `altitudeAmplifier(aglM)`,
  `trackLabel(number, origin, seq, ageS, held, high, short?)` and `Tone` without `'ramp'` in `labels.ts`; `TRACK_SHORT`
  (4) in `marks.ts`; the label layer's `TEXT_TRACK_STATE`; `Mixes.evictions` in `Trails.tsx`.

- [ ] **Step 1: Write the failing tests**

Create `web/src/scene/trackState.test.ts`:
```ts
import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { FRESH_S, HALF_TICK_S, custodyClass, custodyClassOf, isStale, needsMark } from './trackState';

test('stale from 10 s in whole ticks: the f32 age of 99 ticks is fresh, of 100 stale (OD22; ruling 3; C3)', () => {
  expect([FRESH_S, HALF_TICK_S]).toEqual([10, 0.05]);
  expect([isStale(Math.fround(9.9)), isStale(Math.fround(99 * 0.1)), isStale(Math.fround(100 * 0.1)), isStale(Math.fround(10.000001)), isStale(29.9)]).toEqual([false, false, true, true, true]);
});

test("custody against its slots, the engine's rule: unheld with no link, short with a custodian under its slots; a handover alone is met", () => {
  const h = (custody: number[], handover: number[] = []) => ({ custody, handover });
  expect([custodyClass(h([]), 1), custodyClass(h([4]), 2), custodyClass(h([4], [7]), 2), custodyClass(h([], [7]), 2), custodyClass(h([4, 5]), 2), custodyClass(h([4]), 1)]).toEqual(['unheld', 'short', 'short', 'met', 'met', 'met']);
  // The count-based core the map's per-frame loop reads (custodians, whether any link reaches it, slots): the same answers.
  expect([custodyClassOf(0, false, 1), custodyClassOf(1, true, 2), custodyClassOf(0, true, 2), custodyClassOf(2, true, 2), custodyClassOf(1, true, 1)]).toEqual(['unheld', 'short', 'met', 'met', 'met']);
});

test('the attention mark: at once while unheld, while stale, while short with its entry open (F44)', () => {
  expect([needsMark(false, false, false), needsMark(true, true, false), needsMark(true, false, true), needsMark(true, false, false)]).toEqual([true, true, true, false]);
});

test('no file compares an age with FRESH_S but trackState.ts: one predicate for every view (C3)', () => {
  const root = new URL('../', import.meta.url);
  const files = (dir: URL): URL[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? files(new URL(`${d.name}/`, dir)) : /\.tsx?$/.test(d.name) && !d.name.endsWith('.test.ts') ? [new URL(d.name, dir)] : [],
    );
  const compares = /[<>]=?\s*FRESH_S\b|\bFRESH_S\s*[<>]/;
  const hits = files(root).filter((f) => !f.pathname.endsWith('/scene/trackState.ts') && compares.test(readFileSync(f, 'utf8')));
  expect(hits.map((f) => f.pathname.split('/src/')[1])).toEqual([]);
});
```
`palette.test.ts`'s ramp tests become (with `toHex` and `parseHex` from `../ui/contrast`, and `trackInk` from
`../ui/SymbolGlyph`, which inks the rows and the cards through `trackColorInto`; `Rgb` is an object, so each channel is
scaled by name):
```ts
describe('track age: two levels at constant hue (OD22)', () => {
  test('the stale ink is the fresh yellow at 48 % of its luminance in linear light: the same chromaticity', () => {
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const enc = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
    const f = parseHex(COLORS.trackFresh);
    const s = (c: number) => enc(lin(c) * 0.48);
    expect(toHex({ r: s(f.r), g: s(f.g), b: s(f.b) })).toBe(COLORS.trackStale);
    expect(COLORS.trackStale).toBe('#a78d31');
    expect(COLORS.trackStale).not.toBe(COLORS.attention);
  });

  test('a track is drawn in one of the two inks, by `isStale`, never between', () => {
    const c = new THREE.Color();
    expect(trackColorInto(c, Math.fround(9.9)).equals(new THREE.Color(COLORS.trackFresh))).toBe(true);
    expect(trackColorInto(c, 10).equals(new THREE.Color(COLORS.trackStale))).toBe(true);
    expect(trackColorInto(c, 25).equals(new THREE.Color(COLORS.trackStale))).toBe(true);
  });

  test("one change reaches every reader of the ink: the rows' and cards' glyphs (`trackInk`) and the trails (`trackColorInto`) take the same two (M1.5b final review's carry)", () => {
    expect([trackInk(Math.fround(9.9)), trackInk(10), trackInk(25)]).toEqual([COLORS.trackFresh, COLORS.trackStale, COLORS.trackStale]);
  });
});
```
`labels.test.ts` gains:
```ts
describe('map amplifiers in upper case, one age format (2525D §5.3.6; C14)', () => {
  test("a track's line 2: UNHELD, STALE 0:12, 1 OF 2, HIGH, each with HIGH after it where set; nothing while fresh and met", () => {
    const line2 = (age: number, held: boolean, high = false, short = false) => trackLabel(39, 12, 3, age, held, high, short).line2;
    expect([line2(3, false), line2(12.4, true), line2(3, true, false, true), line2(3, true, true), line2(12.4, true, true), line2(9.9, true)]).toEqual(['UNHELD', 'STALE 0:12', '1 OF 2', 'HIGH', 'STALE 0:12 · HIGH', '']);
    expect(trackLabel(39, 12, 3, 12.4, true, false).tone).toBe('attention');
    expect(ageClock(72.9)).toBe('1:12');
  });

  test("a drone's altitude carries its datum; a handover says so; cluster badges are upper case", () => {
    expect(droneLabel(37, ACTIVITY_CODE.Custody, 251, 'near')?.line2).toBe('250 M AGL');
    expect(droneLabel(37, ACTIVITY_CODE.Handover, 251, 'near')?.line2).toBe('HANDOVER · 250 M AGL');
    expect(badgeText(4, 2, 1)).toBe('4 CUSTODY · 2 SEARCHING · 1 IDLE');
  });
});
```
The tests these replace (the ramp, `stale 12 s`, `handover · 180 m`, lower-case badges) are rewritten to these values, never
loosened.

`LabelLayer.test.ts` (Review Focus 2; the label layer caches a track's text by identity and refreshes it every
`FIGURE_MS`, so a state change would wait up to 500 ms of wall time, 8 s simulated at 16×):
```ts
test("a track's line 2 changes on the frame its state does, between the figures' refreshes; its age figure keeps their 2 Hz (Review Focus 2)", () => {
  const st = newLabelState(measure);
  const line2 = (age: number, now: number) => {
    frame(st, scene([numbered(39, track(1, 3, 300, 300, true, false, age))]), 'near', now);
    return labelsOf(st, 'track')[0].text.line2;
  };
  expect(line2(Math.fround(9.9), 0)).toBe('');
  // 100 ms on, inside the refresh: the step to stale shows at once, since the text key carries the state …
  expect(line2(10, 100)).toBe('STALE 0:10');
  // … while the age figure waits for the next refresh (spec §9 rule 7).
  expect(line2(11.2, 200)).toBe('STALE 0:10');
  expect(line2(11.2, FIGURE_MS)).toBe('STALE 0:11');
});
```
`Trails.test.ts` (M1.5b Task 8 review n-2: the four-slot mix cache thrashed under the continuous ramp, 3.27 ms a frame
at 256 tracks; two inks at two focus levels must fit it):
```ts
test('two inks at two focus levels fit the mixes: 256 tracks at 256 ages build with no slot evicted inside one call (Task 8 review n-2)', () => {
  const out = buffers();
  const c = newFrameCache();
  c.lens = 'picture';
  c.tick = 104;
  c.trackCount = MAX_TRACKS;
  const data = new Float32Array(MAX_TRACKS * TRAIL_STRIDE).fill(NaN);
  for (let i = 0; i < MAX_TRACKS; i++) {
    const o = i * TRACK_STRIDE;
    // A distinct age each, 0 to 25.5 s: under the old ramp, 256 inks; now fresh below 9.95 s and stale from it.
    [c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq], c.tracks[o + TRACK.age], c.tracks[o + TRACK.number]] = [3, i, i * 0.1, i + 1];
    data.set([i + 1, i, 0, i, 10], i * TRAIL_STRIDE);
  }
  const rows = newTrailRows();
  indexTrails(rows, { tick: 100, rows: MAX_TRACKS, data });
  // A selection: one track at full strength, the rest dimmed, so both focus levels mix.
  const f = newFocus();
  updateFocus(f, { kind: 'track', origin: 3, seq: 0 }, new Float32Array(0));
  const t0 = performance.now();
  for (let k = 0; k < 100; k++) expect(trailsInto(out, c, f, rows, [], 10, flat)).toBe(MAX_TRACKS * 2);
  console.log(`trailsInto at 256 tracks: ${((performance.now() - t0) / 100).toFixed(3)} ms a build`);
  expect(out.mixes.evictions).toBe(0);
});
```
(Each row's two samples give two segments: the track to its newest sample, then one back, so 512 a build.)
`readability.test.ts` (Task 8 review concern 4; importing `THREE`, `dimInto` from `./scene/palette` and `trailAlpha`
from `./scene/trailMath`), reported, not gated beyond the rulings:
```ts
  test("a stale trail at its 0.15 floor on lit terrain, and a stale trail's newest part against a fresh one's mid-fade: recorded (Task 8 review concern 4)", () => {
    const hex = (c: THREE.Color) => `#${c.getHexString()}`;
    const floor = hex(dimInto(new THREE.Color(COLORS.trackStale), trailAlpha(60)));
    const freshMid = hex(dimInto(new THREE.Color(COLORS.trackFresh), trailAlpha(30)));
    const lit = parseHex(COLORS.terrainLit);
    console.log(`stale trail at its floor on lit terrain ${contrast(parseHex(floor), lit).toFixed(2)}:1; stale newest against fresh mid-fade ${contrast(parseHex(COLORS.trackStale), parseHex(freshMid)).toFixed(2)}:1`);
    // The one gate the rulings set: the stale ink itself at 3:1 on lit terrain (ruling 3).
    expect(contrast(parseHex(COLORS.trackStale), lit)).toBeGreaterThanOrEqual(3);
  });
```
The two logged ratios go in the task's report and `c-measurements.md` (Task 16); a ratio under 1.2:1 between a stale
trail's newest part and a fresh trail's mid-fade goes to the controller as an M1.5d item, never a gate here.

Run: `cd web && npm test -- trackState palette labels LabelLayer Trails readability`
Expected: FAIL: the module is missing; the old values; the label waits for the refresh; no `evictions`.

- [ ] **Step 2: Implement**

Create `web/src/scene/trackState.ts`:
```ts
import type { Holders } from './holders';

/*
 * A track's state as every view of it reads it (M1.5c, C3; standards ruling 3): its symbol and ink (`Symbols`, `Tracks`,
 * the trails), its label (`labels`), its list row (`lists`), its card (`trackCard`) and the alert derivation (`alerts`).
 * Each rule is written once, here, so every view changes on the same tick, as `holders.ts` is for who holds it.
 */

/**
 * A track is fresh under this age, s, and stale from it: two levels at constant hue, never a ramp (OD22). The engine's
 * `TrackStale` threshold (`ViewConfig.stale_after_s`, pinned by `contract.test.ts`).
 */
export const FRESH_S = 10;

/** Half a tick at the engine's 10 Hz (`skein_engine::TICK_HZ`), s: the frame carries an age as f32 seconds of whole ticks. */
export const HALF_TICK_S = 0.05;

/** Whether a track of age `ageS` (since its last measurement) is stale, counted in whole ticks as the engine counts them. */
export function isStale(ageS: number): boolean {
  return ageS >= FRESH_S - HALF_TICK_S;
}

/** A track's custody against its slots (`skein_engine::sim`'s `CustodyClass`, the same rule). */
export type CustodyClass = 'met' | 'short' | 'unheld';

/**
 * The custody rule, written once (C3): unheld when no custody link reaches the track (`linked` false); short with at least
 * one custodian and fewer than its `slots`; else met. A drone handing over holds the track (make-before-break) but is no
 * custodian: a track only a handover reaches is met (M1.5b Task 4 review I-1); one custodian and a handover of 2 slots is
 * short. The engine's `CustodyShort` and `CustodyMet` follow the same rule
 * (`transition_events_agree_with_the_frame_layers_on_every_tick`). Counts, so the map's per-frame loop (`Symbols`, from
 * `custodiansInto` and `heldInto`) reads it without allocating.
 */
export function custodyClassOf(custodians: number, linked: boolean, slots: number): CustodyClass {
  if (!linked) return 'unheld';
  return custodians > 0 && custodians < slots ? 'short' : 'met';
}

/** A track's custody against its slots from its holders (`holders.ts`): `custodyClassOf` over their counts. */
export function custodyClass(h: Holders, slots: number): CustodyClass {
  return custodyClassOf(h.custody.length, h.custody.length + h.handover.length > 0, slots);
}

/**
 * Whether a track's symbol carries the attention mark (design §4.5, F44): at once while unheld, as in M1; while stale; and
 * while its custody entry is open (`shortOpen`: short of its slots for 10 s, the alert derivation's on-delay).
 */
export function needsMark(held: boolean, stale: boolean, shortOpen: boolean): boolean {
  return !held || stale || shortOpen;
}
```
`palette.ts`:
- `trackStale: '#a78d31'`, its doc comment "The same track once stale (OD22; ruling 3): the fresh yellow's chromaticity at
  48 % of its luminance, so age changes luminance, never hue; 3.18:1 on lit terrain."; `trackFresh`'s comment says "fresh,
  under 10 s"; `attention`'s drops "a handover that timed out".
- `FRESH_S` and `staleness` go; `STALE_S` stays ("the station drops a track at this age, s"); and
  ```ts
  /** A track's color at `ageS` into `out` (OD22): the unknown yellow while fresh, the same hue at 48 % luminance once stale. */
  export function trackColorInto(out: THREE.Color, ageS: number): THREE.Color {
    return out.copy(isStale(ageS) ? stale : fresh);
  }
  ```
  importing `isStale` from `./trackState`.

`terrainMaterial.ts`: `export const COVERAGE_FRESH_S = 5;` ("a cell the viewed drone knows was observed within this many
seconds is washed in full: the View-as wash's own (M1d F8), apart from a track's age"), read by `coverageFreshness` where
it read `FRESH_S`; `LensSwitch.tsx`'s `coverageLegend` and `LensSwitch.test.ts` read `COVERAGE_FRESH_S` (the test's
`[5, 120]` stands).

`labels.ts`:
```ts
/** A time since, `0:12` or `12:05`: whole seconds, minutes unbounded, so it changes at most once a second (rule 7). */
export function ageClock(s: number): string {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** A drone's altitude amplifier on the map (2525D field X): its height above the ground, to 10 m, with its datum. */
export function altitudeAmplifier(aglM: number): string {
  return `${Math.max(0, Math.round(aglM / 10) * 10)} M AGL`;
}

/**
 * A track: named by its station number, `T039` (F38), or by its own identity, `D12·#3`, with none (under View as). Line 2
 * names one condition, the worst (ruling 3): unheld, else stale (from 10 s), else short of its slots, in the attention ink,
 * with `HIGH` after it where set. `1 OF 2` is exact: short means at least one custodian of at most 2 slots.
 */
export function trackLabel(number: number, origin: number, seq: number, ageS: number, held: boolean, high: boolean, short = false): LabelText {
  const line1 = trackName({ origin, seq }, number);
  const priority = high ? PRIORITY.high : PRIORITY.alert;
  const tail = high ? ' · HIGH' : '';
  if (!held) return { line1, mono: true, line2: `UNHELD${tail}`, tone: 'attention', priority };
  if (isStale(ageS)) return { line1, mono: true, line2: `STALE ${ageClock(ageS)}${tail}`, tone: 'attention', priority };
  if (short) return { line1, mono: true, line2: `1 OF 2${tail}`, tone: 'attention', priority };
  if (high) return { line1, mono: true, line2: 'HIGH', tone: 'plain', priority: PRIORITY.high };
  return { line1, mono: true, line2: '', tone: 'plain', priority: PRIORITY.held };
}
```
- `Tone` becomes `'attention' | 'plain' | 'truth'`; `rampS` and the `seconds` helper go.
- `droneLabel`'s near-tier altitude is `altitudeAmplifier(aglM)`, its handover line `HANDOVER · …` (or `HANDOVER`);
  `badgeText` writes `CUSTODY`, `SEARCHING`, `IDLE`. `altitudeText` (`180 m`) stays for the lists and the cards.

`LabelLayer.tsx`: `TONE_CLASS` drops `ramp`; the ramp block in `show` (`const ramp = …`, `p.l2.style.color`) and
`Pooled.ramp` go; the track branch passes `(flags & TRACK_SHORT) !== 0` as `short` (`marks.ts` gains `TRACK_SHORT = 4`
here; Task 8 sets it). The track's text is cached under a key that carries its state, so a step (held, high, short,
stale) shows on its frame while the figures keep their 2 Hz (Review Focus 2); the label's own key, which its remembered
slot follows, is unchanged:
```ts
/**
 * A track text's state in its cache key (Review Focus 2): held, high, short and stale, 0 to 15, times this, above the
 * identity. Origin ≤ `MAX_DRONES` (512), so the identity is under 512 × `TRACK_ORIGIN` = 5.12e8 < 6e8, and the largest key,
 * 15 × 6e8 + 5.13e8 ≈ 9.51e9, stays under `KEY_SPAN` (1e10): no two tracks or states share a key, nor reach the next kind.
 */
const TEXT_TRACK_STATE = 6e8;
```
and in `collectLabels`' track branch:
```ts
      const flags = m.state[k];
      const state = (flags & (TRACK_HELD | TRACK_HIGH | TRACK_SHORT)) | (isStale(m.value[k]) ? 8 : 0);
      const textKey = key + state * TEXT_TRACK_STATE;
      let text = st.cache.get(textKey);
      if (!text) {
        text = trackLabel(m.num[k], a, seq, m.value[k], (flags & TRACK_HELD) !== 0, (flags & TRACK_HIGH) !== 0, (flags & TRACK_SHORT) !== 0);
        st.cache.set(textKey, text);
      }
```
(`TRACK_HELD | TRACK_HIGH | TRACK_SHORT` is 7, and the stale bit 8.) `app.css`: the `.l2.ramp` rule goes, and the dimmed
words' selector reads `.label.dim .l2:not(.attention)`.

`Trails.tsx`: `Mixes` gains `evictions: number` ("slots taken from an ink mixed earlier in the same call: none while the
frame's inks and focus levels fit `MIXED_INKS`; `Trails.test.ts` pins 0 at 256 tracks"), 0 in `trailBuffers`, and
`mixSlot` counts one before it re-keys slot `i`: `if (m.keyCall[i] === m.call) m.evictions++;`. `MIXED_INKS` stays 4
(two inks × two focus levels: the review's floor). The existing test "tracks of one ink share its mixes … more than the
cache holds, focus split" can no longer overflow the cache with two inks: it keeps its per-vertex color check, drops
"more than the cache holds" from its title, and asserts `evictions` 0.

`Symbols.tsx` `trackCellAt`: `isStale(c.tracks[o + TRACK.age])` where it compared with `FRESH_S`.

`lists.ts` `trackModel`: `const stale = isStale(age)`, `const cls = custodyClass(holders, slots)`,
`const short = cls === 'short'`; the icon's stale bit and the status read them (`stale ${ageClock(age)}` where it wrote
`stale ${Math.floor(age)} s`); `ATTENTION_S` stays until Task 6 replaces the groups. `lists.test.ts`'s strings follow.

`trackCard.ts` (SYNC B1), the lines from `const held` to `const condition`:
```ts
  const held = t.holders.length + t.handing.length > 0;
  const stale = isStale(t.age);
  const cls = custodyClass({ custody: t.holders, handover: t.handing }, t.slots);
  // One condition chip, as the label and the row read it (ruling 3): unheld, else stale, else short of its slots.
  const condition = cls === 'unheld' ? 'UNHELD' : stale ? 'STALE' : cls === 'short' ? `SHORT ${t.holders.length} OF ${t.slots}` : null;
```
and the View-as card's `age > FRESH_S` becomes `isStale(age)`.

`trackCard.test.ts` (SYNC B1): its T025 is stale at 7.4 s under the old 5 s rule and fresh under 10 s, so its fixture moves
past the step and the case keeps its meaning, never loosened. The picture's comment (`:40`) reads "its last measurement
12.5 s old", its row (`:50`) `track(2, 5, 25, { age: 12.5 })`, and the stale case expects `stale.fresh` to be
`'measured 12.5 s ago'` (`:138`) and its glyph's `age: 12.5` (`:139`), its chip `attention STALE` kept (`:137`). 12.5 is
exact in f32: `trackSnapshot` and `agoFact` floor the age to 0.1 s, and 12.4 would read 12.3.

`contract.test.ts`: Task 1's `expect(decodeViewConfig(fixture('view-config.json')).stale_after_s).toBe(10)` becomes
`.toBe(FRESH_S)` (importing `FRESH_S` from `../scene/trackState`), so the pin ties the web's threshold to the engine's
from both sides: a change to either fails it.

`readability.test.ts`: the ramp's ages become `[0, FRESH_S, STALE_S]` (the two inks still ground the label checks); the
label-ink list drops the `ramp…` inks (no label is drawn in a track ink now) and keeps `attention`; the dimmed words'
selector expectation reads `['.label.dim:not(.truth) .l1', '.label.dim .l2:not(.attention)']`; the symbol-color test
checks `trackStale` at ≥ 3:1 on its halo and on the lit terrain (5.61 and 3.18, ruling 3).

- [ ] **Step 3: The five readers on one tick (Review Focus 2)**

Append to `trackState.test.ts` a test that builds one display frame and reads it through every view. The frame
(`newFrameCache()`, filled as `Symbols.test.ts` fills one): three tracks, numbers 39, 40 and 41 at ages
`Math.fround(9.9)`, `Math.fround(10)` and `12.4`, slots 2, 1 and 1; one custody link each to 40 and 41, none to 39.
```ts
test('one frame, five readers, one answer at the 10 s step: the symbol, its label, its row, its card and the HUD (Review Focus 2)', () => {
  const { c, f } = threeTracks();
  const ages = [Math.fround(9.9), Math.fround(10), 12.4];
  // The map: the symbol is drawn in the stale ink for 40 and 41 only (its tint; Task 3 leaves the cell's geometry alone).
  const w = new SymbolWriter(SYMBOL_CAPACITY, newMarks());
  w.begin(camera(false), 800, 600);
  writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, null));
  const staleInk = new THREE.Color(COLORS.trackStale);
  const staleCells = [39, 40, 41].map((n) => w.tint.getX(trackInstance(w, n)) === Math.fround(staleInk.r));
  // Its label, its list row's status, its card's chip, and the HUD's unheld list.
  const labels = [39, 40, 41].map((n, i) => trackLabel(n, 1, n, ages[i], i > 0, false).line2);
  const rows = trackModel(c, 3100, 10, emptyIndex, 'picture', null, 3).groups.flatMap((g) => g.rows).map((r) => r.status);
  const chips = [39, 40, 41].map((n) => trackCard({ origin: 1, seq: n }, storeOf(f), session).chips.map((x) => x.text).join(' '));
  expect(staleCells).toEqual([false, true, true]);
  expect(labels).toEqual(['UNHELD', 'STALE 0:10', 'STALE 0:12']);
  expect(rows).toEqual(['unheld', 'stale 0:10', 'stale 0:12']);
  expect(chips).toEqual(['UNHELD', 'STALE', 'STALE']);
  expect(unheldTracks(c.tracks, c.links)).toEqual([{ origin: 1, seq: 39 }]);
});
```
`threeTracks`, `trackInstance` (the instance whose mark is that track), `emptyIndex`, `storeOf` and `session` are local
helpers built as `Symbols.test.ts`, `lists.test.ts` and `trackCard.test.ts` (SYNC B1) build theirs; the rows list Needs
attention first, then by number, which gives the order above. The card reads the engine `Frame`
(`trackSnapshot(s.curr, …)`), not the `FrameCache` the symbols and rows read, so one helper, `threeTracks()`, returns
both from one table of rows: `{ c: FrameCache, f: Frame }`, and `storeOf` puts `f` in `curr`. A difference between the
two would make the five readers disagree for a reason that is the test's.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 4: The smoke tests' words**

`smoke.spec.ts` reads label texts in these places (anchors at `048b519`); each takes the upper-case form, the smallest
edit (H5):
- the reference scenes' badge count, `texts.filter((t) => /searching|custody/.test(t))` (`:816`), becomes
  `/SEARCHING|CUSTODY/`, since the badges read `4 CUSTODY · 2 SEARCHING`;
- their alert check, `alerts.some((t) => t.includes('unheld'))` and `…includes('handover')` (`:854–855`), becomes
  `'UNHELD'` and `'HANDOVER'`;
- the selected drone's altitude, `expect.stringMatching(/^\d*0 m$/)` (`:869`), becomes `/^\d*0 M AGL$/`;
- the jumps test's named drones, `new RegExp(`^D${d}(handover · )?\\d+ m$`)` (`:1552`), becomes
  `` new RegExp(`^D${d}(HANDOVER · )?\\d+ M AGL$`) ``.
Run: `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "reference scenes|symbols are drawn|to a handoff"`.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/scene/trackState.ts web/src/scene/trackState.test.ts web/src/scene/palette.ts web/src/scene/palette.test.ts web/src/scene/terrainMaterial.ts web/src/scene/Symbols.tsx web/src/scene/marks.ts web/src/scene/Trails.tsx web/src/scene/Trails.test.ts web/src/ui/labels.ts web/src/ui/labels.test.ts web/src/ui/LabelLayer.tsx web/src/ui/LabelLayer.test.ts web/src/ui/lists.ts web/src/ui/lists.test.ts web/src/ui/trackCard.ts web/src/ui/trackCard.test.ts web/src/ui/LensSwitch.tsx web/src/ui/LensSwitch.test.ts web/src/ui/app.css web/src/transport/contract.test.ts web/src/readability.test.ts web/e2e/smoke.spec.ts
git commit -m "feat(web): track age in two levels at constant hue from the engine's 10 s threshold, one predicate for map, labels, lists and card; map amplifiers in upper case (OD22)"
```

---

### Task 3: The 2525D frames through the one atlas, each with its SIDC

Rulings 1 and 2, the audit's ranks 3 and 4. The friend-air frame becomes an upright arch open at its base, the
installation a rectangle with a small centered block, the unknown quatrefoil cut deeper; one held fill (0.35) on both
families means custody; handover leaves the dashed stroke for the NW badge (TR1); the cell grows to 48 px for the badges.
Each entity symbol carries its SIDC, and a test reads the frame from its geometry and checks it against the code. List rows
and card headers follow through `SymbolGlyph`, which draws the atlas's own shapes; the rail's Drones icon takes the open
arch too.

`trackCell`'s three booleans change meaning, from `(held, stale, high)` to held, high and the attention mark, which
typecheck alone would not see (a stale flag passed where the mark now goes still compiles). So it takes one object,
`trackCell({ held, high, mark })`: every old call fails to compile until it is rewritten, the arithmetic (S5) unchanged.

**Files:**
- Modify: `web/src/scene/{symbolGeometry.ts,symbolGeometry.test.ts,symbolAtlas.ts,lineWidths.ts,marks.test.ts,Symbols.tsx,
  Symbols.test.ts,viewLens.test.ts}`, `web/src/ui/{SymbolGlyph.tsx,SymbolGlyph.test.ts,lists.ts,lists.test.ts,trackCard.ts,
  trackCard.test.ts,LabelLayer.test.ts,icons.tsx}`, `web/src/readability.test.ts`.

**Interfaces:**
- Consumes: `isStale`, `needsMark` (Task 2); `trackCard`'s two glyph calls (SYNC B1: the station card's `:131`, the own
  card's `:166`).
- Produces (S5): `BOX_PX` 48; `BADGE_PX` 10, `BADGE_NW`, `BADGE_NE`; `ARCH_BASE_PX` 8.5; `HELD_FILL` 0.35;
  `archPoints()`, `stationShapes()`; `SIDC` (`drone`, `track`, `station`); `SymbolSpec.sidc: string | null`;
  `TrackCellOf { held, high, mark }` and `trackCell(c: TrackCellOf)` (cells 4–11); the cells `ghost-untracked` and
  `lost`; `ATLAS_SCALE` (2) in `symbolAtlas.ts`; `LINE_PX.badge` 1.5 and `LINE_PX.symbolGhostUntracked` 2.5;
  `GlyphPath.closed`; the open-arch `DronesIcon`.

- [ ] **Step 1: Write the failing tests**

`symbolGeometry.test.ts`: the sizes, foot, state and extent tests are rewritten to the new figures, and two tests are
added. The rewritten expectations:
```ts
  test('frames have the 2525D sizes: friend air 14 × 17, unknown ground 18, installation 16 wide with its block (rulings 1, 2)', () => {
    const size = (name: string) => frameSize(SYMBOLS[cellOf(name)]);
    expect(size('drone-search')).toEqual({ width: 14, height: 17 });
    const t = size('track-held');
    expect([t.width, t.height].map((v) => Math.round(v * 10) / 10)).toEqual([18, 18]);
    expect(size('ground-station')).toEqual({ width: 16, height: 12 });
  });
```
In the foot test, the arch's base is 8.5 px below the anchor, so `expect(frame).toBeCloseTo(11.5, 6)`; the 4 px gap
holds (`FOOT_MIN_STALK_PX` is 21.5). The extents (each `[x0, y0, x1, y1]` about the anchor, stroke and halo included):
`drone-custody` `[-10, -11.5, 10, 11.5]`; `drone-handover` `[-22.75, -20.75, 10, 11.5]` (its NW badge); `track-held`
`[-12, -12, 12, 12]`; `track-held-high` ±14.75; `track-held-mark`'s top −23.2 (the triangle's halo); `ground-station`
`[-11, -10, 11, 8]`; `selection` ±17; `ghost` ±11.75; `ghost-untracked` ±12.25; `lost` ±8. The 14 px minimum skips `lost`
beside `foot` ("a 10 px point, not a frame: ruling 4"); the width-role test reads
`spec.name === 'ghost' ? 'symbolGhost' : spec.name === 'ghost-untracked' ? 'symbolGhostUntracked' : spec.name.includes('-high') && i === 1 ? 'symbolHighFrame' : spec.name === 'drone-handover' && i > 0 ? 'badge' : 'symbolStroke'`.
The state test becomes:
```ts
  test('state is fill and modifiers, never the stroke: custody fills, handover adds the NW badge, attention the triangle; nothing is dashed (TR1)', () => {
    const s = (i: number) => SYMBOLS[i];
    expect([s(droneCell('search')).shapes[0].fill, s(droneCell('custody')).shapes[0].fill, s(trackCell({ held: true, high: false, mark: false })).shapes[0].fill]).toEqual([0, HELD_FILL, HELD_FILL]);
    expect(HELD_FILL).toBe(0.35);
    expect(s(droneCell('handover')).shapes.slice(1).every((x) => x.points.every(([px, py]) => Math.abs(px - BADGE_NW[0]) <= BADGE_PX / 2 && Math.abs(py - BADGE_NW[1]) <= BADGE_PX / 2))).toBe(true);
    expect([s(trackCell({ held: true, high: false, mark: true })).attention.length, s(trackCell({ held: true, high: false, mark: false })).attention.length]).toEqual([1, 0]);
    expect(SYMBOLS.every((x) => x.shapes.every((sh) => !sh.dashed))).toBe(true);
    expect(s(trackCell({ held: false, high: true, mark: true })).name).toBe('track-unheld-high-mark');
    expect([s(cellOf('ghost')).backed, s(cellOf('ghost-untracked')).shapes[0].fill, s(cellOf('lost')).backed]).toEqual([false, 0.3, false]);
  });
```
The two new tests:
```ts
/** What a symbol's first shapes draw, read from their geometry alone (2525D Table I): never from the spec's name. */
function familyOf(spec: SymbolSpec): 'friend-air' | 'unknown-ground' | 'friend-installation' | 'other' {
  const s = spec.shapes[0];
  const xs = s.points.map((p) => p[0]);
  const ys = s.points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // An arch: open, taller than wide, both its ends standing on its base.
  if (!s.closed && y1 - y0 > x1 - x0 && s.points[0][1] === y1 && s.points[s.points.length - 1][1] === y1) return 'friend-air';
  // A quatrefoil: closed and lobed, its radius about the center dipping between the lobes by more than a stroke.
  const r = s.points.map(([x, y]) => Math.hypot(x - (x0 + x1) / 2, y - (y0 + y1) / 2));
  if (s.closed && s.points.length > 8 && Math.max(...r) - Math.min(...r) > STROKE_PX) return 'unknown-ground';
  // An installation: a closed rectangle, and a filled block on its top edge's middle, no wider than a third of it.
  const b = spec.shapes[1];
  if (s.closed && s.points.length === 4 && b?.fill === 1) {
    const bx = b.points.map((p) => p[0]);
    const by = b.points.map((p) => p[1]);
    const centered = Math.abs((Math.min(...bx) + Math.max(...bx)) / 2 - (x0 + x1) / 2) < 0.01;
    const onTop = Math.max(...by) <= y0 + STROKE_PX && Math.min(...by) < y0;
    if (centered && onTop && Math.max(...bx) - Math.min(...bx) + STROKE_PX <= (x1 - x0) / 3) return 'friend-installation';
  }
  return 'other';
}

/** The frame each (standard identity, symbol set) of a SIDC names (2525D Table I). */
const FAMILY: Record<string, ReturnType<typeof familyOf>> = { '3:01': 'friend-air', '1:15': 'unknown-ground', '3:20': 'friend-installation' };

test('every symbol with a SIDC draws the frame its identity and symbol set name: simulation context, present and solid, no field out of scope (2525D Appendix A; rulings 1, 2)', () => {
  const coded = SYMBOLS.filter((s) => s.sidc !== null);
  expect(new Set(coded.map((s) => s.sidc))).toEqual(new Set(Object.values(SIDC)));
  for (const spec of coded) {
    const d = spec.sidc!;
    expect(d, spec.name).toMatch(/^\d{20}$/);
    const [version, context, identity, set, status, hq, amplifier, entity, mods] = [d.slice(0, 2), d[2], d[3], d.slice(4, 6), d[6], d[7], d.slice(8, 10), d.slice(10, 16), d.slice(16)];
    // 2525D, and simulation: the context the banner declares; OD23 draws no "S" on the frame.
    expect([version, context], spec.name).toEqual(['10', '2']);
    // Unknown or friend only: no hostile, suspect, joker or faker frame anywhere (the content boundary).
    expect(['1', '3'], spec.name).toContain(identity);
    expect(familyOf(spec), spec.name).toBe(FAMILY[`${identity}:${set}`]);
    // Present, so solid; dashed is status 1, planned, which no symbol here is.
    expect(status, spec.name).toBe(spec.shapes.some((s) => s.dashed) ? '1' : '0');
    // No headquarters, task force or dummy, no amplifier or sector modifier.
    expect([hq, amplifier, mods], spec.name).toEqual(['0', '00', '0000']);
    // An unknown names no entity: the sensors classify nothing, and no vehicle class is claimed.
    if (identity === '1') expect(entity, spec.name).toBe('000000');
  }
  // The evaluator's ghosts, the lost point, the selection ring and the foot are no entity symbols.
  expect(['ghost', 'ghost-untracked', 'lost', 'selection', 'foot'].map((n) => SYMBOLS[cellOf(n)].sidc)).toEqual([null, null, null, null, null]);
});

test('the frames read as 2525D draws them at their size: the arch open at its base, four lobes with notches deeper than a stroke, a block not a bar (rulings 1, 2)', () => {
  const arch = SYMBOLS[droneCell('search')].shapes[0];
  expect([arch.closed, arch.points[0], arch.points[arch.points.length - 1]]).toEqual([false, [BOX_PX / 2 - 7, BOX_PX / 2 + ARCH_BASE_PX], [BOX_PX / 2 + 7, BOX_PX / 2 + ARCH_BASE_PX]]);
  const q = SYMBOLS[trackCell({ held: true, high: false, mark: false })].shapes[0].points.map(([x, y]) => Math.hypot(x - BOX_PX / 2, y - BOX_PX / 2));
  expect(Math.max(...q) - Math.min(...q)).toBeGreaterThan(2.7);
  expect(familyOf(SYMBOLS[cellOf('ground-station')])).toBe('friend-installation');
});
```
`marks.test.ts`:
```ts
test("a handover badge is clickable as part of its drone: the 48 px cell's extent covers it (ruling 1)", () => {
  const m = newMarks();
  m.count = 1;
  [m.kind[0], m.a[0], m.x[0], m.y[0], m.visible[0], m.cell[0]] = [MARK.drone, 31, 100, 100, 1, droneCell('handover')];
  expect(pickUnder(m, 100 + BADGE_NW[0] - BOX_PX / 2, 100 + BADGE_NW[1] - BOX_PX / 2)).toBe(0);
});
```
`SymbolGlyph.test.ts` gains: the drone glyph's frame path has no `Z` and `closed: false` (round caps), the station's block
path is filled, and no glyph path carries a dash.

Run: `cd web && npm test -- symbolGeometry marks SymbolGlyph`
Expected: FAIL: the old sizes, no `SIDC`, no `BADGE_NW`, no new cells.

- [ ] **Step 2: Implement**

`lineWidths.ts`, after `symbolGhost`:
```ts
  /** A drone's badge (design §4.5; ruling 1): handover's half-arrows now, M2a's and M2b's comms marks later. At least 10 px across. */
  badge: 1.5,
  /** An untracked truth ghost (design §4.5, cold visitor #6): bolder than a tracked one, so the most salient mark in Truth. */
  symbolGhostUntracked: 2.5,
```
`symbolGeometry.ts`, the head of the file to the `drone` function:
```ts
/** Every symbol cell is this many CSS pixels square (ruling 1): room for the 10 px badges at the frames' top corners. */
export const BOX_PX = 48;
export const STROKE_PX = LINE_PX.symbolStroke;
export const HALO_PX = LINE_PX.symbolHalo;

const C = BOX_PX / 2;

/** The friend-air arch (2525D Table I; ruling 1): a semicircle of this radius on two legs, 14 × 17 px, open at its base. */
const ARCH_R = 7;
/** How far above the anchor the arc's center stands, CSS px. */
const ARCH_ARC_UP_PX = 1.5;
/** How far below the anchor the legs end, at the open base the stalk leaves by (2525D Appendix K's marker post), CSS px. */
export const ARCH_BASE_PX = 8.5;
/** The radius of the dot that marks the ground under a drone, CSS px. */
const FOOT_RADIUS_PX = 2;
const HALO_REACH_PX = STROKE_PX / 2 + HALO_PX;
const FOOT_GAP_PX = 5;
/** A drone's foot is drawn only where its stalk is at least this long on screen, px (halo to halo, `FOOT_GAP_PX` apart). */
export const FOOT_MIN_STALK_PX = ARCH_BASE_PX + HALO_REACH_PX + FOOT_GAP_PX + FOOT_RADIUS_PX + HALO_REACH_PX;

/** One fill for "held" on both families (rulings 1, 2): a drone of ours is on it. 2525D's own translucent-fill opacity. */
export const HELD_FILL = 0.35;
/** An untracked truth ghost's fill (design §4.5). */
const UNTRACKED_FILL = 0.3;

/** A badge's ink box, CSS px (design §4.5: badges at least 10 px). */
export const BADGE_PX = 10;
/**
 * The badge anchors on every frame (ruling 1; S5): north-west for the role (handover now; M2d's relay), north-east for comms
 * (M2a's no contact, M2b's degraded) and the station's mast (M2a). Written once; every badge reads them.
 */
export const BADGE_NW: Point = [C - 15, C - 13];
export const BADGE_NE: Point = [C + 15, C - 13];

/**
 * MIL-STD-2525D symbol identification codes (Appendix A), each in context 2, simulation, and status 0, present. OD23: the
 * simulation frame's "S" amplifier is not drawn; the banner marks the whole display as simulated, and the legend says so.
 */
export const SIDC = {
  /** Friend (3), air (01), military vertical-takeoff UAV (110400). */
  drone: '10230100001104000000',
  /** Unknown (1), land equipment (15), entity unspecified (000000): the sensors classify nothing, so no class is claimed. */
  track: '10211500000000000000',
  /** Friend (3), land installation (20). */
  station: '10232000000000000000',
} as const;
```
`SymbolSpec` gains:
```ts
  /** Its 2525D SIDC (`SIDC`); null for a mark that is no entity: the evaluator's ghosts, the lost point, the ring, the foot. */
  sidc: string | null;
```
The shapes:
```ts
/** Friend air (2525D Table I): an upright arch 14 × 17 px, from the left leg's foot over the top to the right's, open at the base. Exported for M2a's drone ghost (S5). */
export function archPoints(): Point[] {
  const pts: Point[] = [[C - ARCH_R, C + ARCH_BASE_PX]];
  for (let k = 0; k <= 24; k++) {
    const t = Math.PI - (Math.PI * k) / 24;
    pts.push([C + ARCH_R * Math.cos(t), C - ARCH_ARC_UP_PX - ARCH_R * Math.sin(t)]);
  }
  pts.push([C + ARCH_R, C + ARCH_BASE_PX]);
  return pts;
}
```
`quatrefoil` takes `offset = 4.6` and `radius = 4.4 + grow` (18 px across, notches 2.8 px deep at 45°: ruling 2). The
station:
```ts
/**
 * Friend land installation (2525D Table I; ruling 1): a 16 × 10 rectangle with a small filled block on its top edge's middle.
 * The block's ink is 4 × 3 px (a 2 × 1 rect stroked 2 px), its base on the frame stroke's center line, so it stands 2 px proud
 * of the frame's outer edge. Exported for M2a's mast cell (S5).
 */
export function stationShapes(): Shape[] {
  return [shape(rect(C - 8, C - 5, C + 8, C + 5)), shape(rect(C - 1, C - 7, C + 1, C - 6), { fill: 1 })];
}
```
`TRIANGLE` becomes `[[C, C - 20.2], [C + 3, C - 15], [C - 3, C - 15]]` (6 px, apex up, 3 px above the quatrefoil's halo).
The drones and tracks:
```ts
/** The handover badge (design §4.5, the NW slot; F17): two opposed half-arrows filling the NW badge box, in the frame's ink. */
function handoverBadge(): Shape[] {
  const [x, y] = BADGE_NW;
  const h = BADGE_PX / 2;
  return [
    shape([[x - h, y - 2], [x + h, y - 2], [x + 2, y - h]], { closed: false, width: LINE_PX.badge }),
    shape([[x + h, y + 2], [x - h, y + 2], [x - 2, y + h]], { closed: false, width: LINE_PX.badge }),
  ];
}

// Drone states (spec §7.4 activity, `droneState`): the fill and the NW badge carry them; the stroke is always solid (TR1).
function drone(state: DroneState): SymbolSpec {
  const shapes = [shape(archPoints(), { closed: false, fill: state === 'custody' || state === 'handover' ? HELD_FILL : 0 })];
  if (state === 'idle') shapes.push(shape(circle(1.5, 12), { fill: 1 }));
  if (state === 'handover') shapes.push(...handoverBadge());
  return { name: `drone-${state}`, shapes, attention: [], halo: true, backed: true, sidc: SIDC.drone };
}

/** A track: held (any custody link), high priority, and the attention mark (`needsMark`). Age is its ink, never its shape (OD22). */
function track(held: boolean, high: boolean, mark: boolean): SymbolSpec {
  const shapes = [shape(quatrefoil(), { fill: held ? HELD_FILL : 0 })];
  if (high) shapes.push(shape(quatrefoil(3), { width: LINE_PX.symbolHighFrame }));
  return {
    name: `track-${held ? 'held' : 'unheld'}${high ? '-high' : ''}${mark ? '-mark' : ''}`,
    shapes,
    attention: mark ? [shape(TRIANGLE, { fill: 1 })] : [],
    halo: true,
    backed: true,
    sidc: SIDC.track,
  };
}
```
`SYMBOLS`, in cell order:
```ts
export const SYMBOLS: SymbolSpec[] = [
  drone('search'),
  drone('custody'),
  drone('handover'),
  drone('idle'),
  ...[false, true].flatMap((held) => [false, true].flatMap((high) => [false, true].map((mark) => track(held, high, mark)))),
  { name: 'ground-station', shapes: stationShapes(), attention: [], halo: true, backed: true, sidc: SIDC.station },
  // Truth (design §4.5): the unknown frame in the truth gray, solid and hollow: the evaluator's view, neither dashed nor a reticle.
  { name: 'ghost', shapes: [shape(quatrefoil(), { width: LINE_PX.symbolGhost })], attention: [], halo: true, backed: false, sidc: null },
  // A vehicle no operator track holds: bolder and filled, the most salient mark in Truth (cold visitor #6).
  { name: 'ghost-untracked', shapes: [shape(quatrefoil(), { width: LINE_PX.symbolGhostUntracked, fill: UNTRACKED_FILL })], attention: [], halo: true, backed: false, sidc: null },
  // The ring's halo outlines it without hiding the selected symbol inside; it clears the 17 px arch's halo by 2.5 px.
  { name: 'selection', shapes: [shape(circle(14))], attention: [], halo: true, backed: false, sidc: null },
  { name: 'foot', shapes: [shape(circle(FOOT_RADIUS_PX, 12), { fill: 1 })], attention: [], halo: true, backed: true, sidc: null },
  // A lost track (ruling 4): a point, not a frame. A hollow square at its last measured position: nothing is there now.
  { name: 'lost', shapes: [shape(rect(C - 5, C - 5, C + 5, C + 5))], attention: [], halo: true, backed: false, sidc: null },
];
```
and
```ts
/** What a track's cell shows: held (any custody link), high priority, and the attention mark (`needsMark`). Named, so no call can pass them in another order. */
export interface TrackCellOf {
  held: boolean;
  high: boolean;
  mark: boolean;
}

/** The atlas cell of a track (cells 4–11; S5). Age is its ink, never its cell (OD22). */
export function trackCell({ held, high, mark }: TrackCellOf): number {
  return 4 + (held ? 4 : 0) + (high ? 2 : 0) + (mark ? 1 : 0);
}
```
`symbolAtlas.ts`: `SCALE` becomes the exported `ATLAS_SCALE` ("rasterized at this many pixels per CSS pixel: crisp up to a
2× display; the readability suite reads the cells at it"), and `paint` sets `ctx.lineCap = s.closed ? 'butt' : 'round';`
before each stroke (the arch's legs and the badges' strokes end round; ruling 1). An open shape's `fill()` closes it, so
the held fill and the backing close the arch along its base while no stroke does.

`SymbolGlyph.tsx`: `GlyphPath` gains `closed: boolean`; a frame path renders
`strokeLinecap={p.closed ? undefined : 'round'}`.

The readers of `trackCell`, every one rewritten (typecheck lists any missed):
- `Symbols.tsx`'s `trackCellAt(c, i, held)` returns
  `trackCell({ held, high: c.tracks[o + TRACK.high] === 1, mark: needsMark(held, isStale(c.tracks[o + TRACK.age]), false) })`
  (Task 8 passes the custody entry);
- `lists.ts`'s icon: `trackCell({ held: isHeld, high, mark: needsMark(isHeld, isStale(age), false) })` (Task 6 passes the
  custody entry);
- `trackCard.ts`, the station card's glyph (`:131`): `trackCell({ held, high: t.high, mark: needsMark(held, stale, false) })`
  (Task 8 passes the custody entry); the own card's (`:166`):
  `trackCell({ held: claimed.length > 0, high, mark: needsMark(claimed.length > 0, isStale(age), false) })` (the drone's own
  record: no station entry, so no short mark);
- the tests: `Symbols.test.ts:159–160`, `symbolGeometry.test.ts:100–106`, `viewLens.test.ts:625, 630, 636`,
  `LabelLayer.test.ts:67` (its `track` helper: `trackCell({ held, high, mark: needsMark(held, isStale(age), false) })`,
  where it passed `age > 5` as the second boolean), `SymbolGlyph.test.ts:27`, `lists.test.ts:82` and
  `trackCard.test.ts:86, 135, 139, 147` (`:139` is T025, stale at 12.5 s since Task 2). Each expectation is rewritten to the cell the new rule draws (a stale held track
  is `{ held: true, high: false, mark: true }`, its triangle from the stale rule; an unheld one carries the mark at once),
  never loosened.

`icons.tsx`: the rail's `DronesIcon` (`:74`, today a closed dome) draws the open arch the frame now is:
`export const DronesIcon = stroked(<path d="M3.5 13.5V7a4.5 4.5 0 0 1 9 0v6.5" />);` ("Drones: the friend-air frame, an
arch open at its base (2525D)").

`readability.test.ts`: the ghost's stroke test reads both ghost cells (each 3:1 against its halo over the worst ground);
`Symbols.test.ts`'s cell expectations follow the new arithmetic.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: See it, then measure the friendly pixels**

Run `cd web && npm run wasm && npm run dev` and open `/?lookahead=0&epoch=2026-09-30T13:59:50Z`; seek to T+05:10 and
zoom to 2×. Expected: every drone an upright arch, legs open at the base with the stalk leaving between them, the custodians
filled; tracks four-lobed with clear notches; the station a rectangle with a small block on top. Then Valley Watch seed 3
at tick 3879 (`?seed=3`): D11 handing over T010 shows the NW half-arrows. A 2× capture shows the 4 × 3 block as a block.
The block is ruling 1's, exact (the Global Constraints): if it reads as a tick, **stop and report** to the controller with
the capture; it is never widened here, since the `familyOf` test and the extent `[-11, -10, 11, 8]` hold only for it.

The new frame changes rule 2's friendly pixels round a drone. Run the reference scenes, about 8 min:
`cd web && npm run build && READABILITY=1 npx playwright test --grep "@readability the reference scenes" --workers=1`.
Record `fewestFriendlyPx` and its scene for the release note.
Expected: PASS, `fewestFriendlyPx` ≥ 40, `outside` and `underChrome` 0. **Below 40, stop and report** with the scene and
its capture: the floor is never lowered.

- [ ] **Step 4: Commit**

```bash
git add web/src/scene/symbolGeometry.ts web/src/scene/symbolGeometry.test.ts web/src/scene/symbolAtlas.ts web/src/scene/lineWidths.ts web/src/scene/marks.test.ts web/src/scene/Symbols.tsx web/src/scene/Symbols.test.ts web/src/scene/viewLens.test.ts web/src/ui/SymbolGlyph.tsx web/src/ui/SymbolGlyph.test.ts web/src/ui/lists.ts web/src/ui/lists.test.ts web/src/ui/trackCard.ts web/src/ui/trackCard.test.ts web/src/ui/LabelLayer.test.ts web/src/ui/icons.tsx web/src/readability.test.ts
git commit -m "feat(web): the 2525D frames through the one atlas: the friend-air arch open at its base, the installation block, a deeper quatrefoil, the handover badge, a 48 px cell; every entity symbol carries its SIDC, and a test reads its frame against it"
```

---

### Task 4: The slot maps for every symbol, and their test

Design §4.5 and TR1 for every symbol: for each symbol, the slots a condition may change and the value each owns there, as
data. The test holds that no slot value has two owners, that each live condition changes its symbol inside its own slot and
nowhere else, that nothing is dashed, and that M2's conditions are reserved until they are drawn (S5). The rendered check
(notes §9 item 1) reads the atlas's own pixels.

**Files:**
- Create: `web/src/scene/{slotMaps.ts,slotMaps.test.ts,slotSprites.ts}`.
- Modify: `web/src/main.tsx` (a test hook), `web/e2e/readability.spec.ts`.

**Interfaces:**
- Consumes: `SYMBOLS`, `EXTENTS`, `SIDC`, `BADGE_NW`, `BADGE_NE`, `BADGE_PX`, `BOX_PX`, `HALO_PX`, `cellOf`, `droneCell`,
  `trackCell` (Task 3); `buildSymbolAtlas`, `ATLAS_COLS`, `ATLAS_SCALE`.
- Produces: `Since`, `DrawnBy`, `Slot`, `Condition`, `SlotMap`, `SLOT_MAPS`, `slotBox(slot, cell, base)`;
  `slotSprites()` (browser-only), as `window.__skeinSlotSprites`, a promise whose module loads on its first call.

- [ ] **Step 1: Write the failing test**

Create `web/src/scene/slotMaps.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { SLOT_MAPS, slotBox } from './slotMaps';
import { BOX_PX, SYMBOLS, type Shape } from './symbolGeometry';

const C = BOX_PX / 2;
const key = (s: Shape) => JSON.stringify(s);
const inside = (box: number[], [x, y]: [number, number]) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];

describe('the slot maps (design §4.5, TR1 for every symbol)', () => {
  test('no slot value has two owners on one symbol; a condition may own several', () => {
    for (const m of SLOT_MAPS) {
      const owned = m.conditions.map((c) => `${c.slot}=${c.value}`);
      expect(new Set(owned).size, m.symbol).toBe(owned.length);
    }
  });

  test('live conditions are drawn now; reserved ones, a later slice’s, have no cell until they land (S5)', () => {
    for (const m of SLOT_MAPS) {
      for (const c of m.conditions) {
        const live = c.since === 'M1' || c.since === 'M1.5';
        expect(live || c.cell === null, `${m.symbol}: ${c.name}`).toBe(true);
        if (live && c.drawnBy === 'atlas') expect(c.cell, `${m.symbol}: ${c.name}`).not.toBeNull();
      }
    }
    expect(SLOT_MAPS.find((m) => m.symbol === 'drone')!.conditions.find((c) => c.name === 'no contact')).toMatchObject({ slot: 'ne', since: 'M2a', cell: null });
  });

  test('each live condition changes its symbol inside its own slot and nowhere else', () => {
    for (const m of SLOT_MAPS) {
      for (const c of m.conditions) {
        if (c.drawnBy !== 'atlas' || c.cell === null || c.base === null) continue;
        const [x, b] = [SYMBOLS[c.cell], SYMBOLS[c.base]];
        const box = slotBox(c.slot, c.cell, c.base);
        const added = x.shapes.filter((s) => !b.shapes.some((t) => key(t) === key(s)));
        const removed = b.shapes.filter((s) => !x.shapes.some((t) => key(t) === key(s)));
        const what = `${m.symbol}: ${c.name}`;
        if (c.slot === 'mark') {
          // The attention mark alone: the frame untouched, the mark above it.
          expect([added.length, removed.length, b.attention.length, x.attention.length], what).toEqual([0, 0, 0, 1]);
          expect(x.attention[0].points.every((p) => inside(box, p)), what).toBe(true);
          continue;
        }
        expect(key(x.attention) === key(b.attention), what).toBe(true);
        if (c.slot === 'fill' || c.slot === 'frame') {
          // The same outline, its fill or its weight changed; any other shape added lies inside it (idle's center dot).
          const outline = key(b.shapes[0].points);
          expect(key(x.shapes[0].points) === outline, what).toBe(true);
          expect(removed.every((s) => key(s.points) === outline), what).toBe(true);
          const marks = added.filter((s) => key(s.points) !== outline);
          expect(added.length > 0 && marks.every((s) => s.points.every((p) => inside(box, p))), what).toBe(true);
        } else {
          // A badge or the outer frame: shapes added, all inside the slot, none taken away.
          expect([added.length > 0, removed.length], what).toEqual([true, 0]);
          expect(added.every((s) => s.points.every((p) => inside(box, p))), what).toBe(true);
          if (c.slot === 'outer') expect(added.every((s) => s.points.every(([px, py]) => Math.hypot(px - C, py - C) > 9)), what).toBe(true);
        }
      }
    }
  });

  test('no symbol is dashed: dashed is planned, which only previews and pending orders are (TR1)', () => {
    expect(SYMBOLS.flatMap((s) => s.shapes.filter((x) => x.dashed).map(() => s.name))).toEqual([]);
  });

  test("each map's SIDC is its symbols' own", () => {
    for (const m of SLOT_MAPS) {
      for (const c of m.conditions) {
        for (const cell of [c.cell, c.base]) if (cell !== null) expect(SYMBOLS[cell].sidc, `${m.symbol}: ${c.name}`).toBe(m.sidc);
      }
    }
  });
});
```
Run: `cd web && npm test -- slotMaps`
Expected: FAIL: the module is missing.

- [ ] **Step 2: Implement**

Create `web/src/scene/slotMaps.ts`:
```ts
import { LINE_PX } from './lineWidths';
import { BADGE_NE, BADGE_NW, BADGE_PX, BOX_PX, EXTENTS, HALO_PX, SIDC, cellOf, droneCell, trackCell } from './symbolGeometry';

/*
 * The slot maps (design §4.5, TR1 for every symbol; standards rulings 1–4): for each symbol, the slots a condition may
 * change and the value each condition owns there. No slot value has two owners; no symbol is dashed (dashed means planned:
 * previews and pending orders only); a condition a later milestone adds is reserved here, with no cell, until it is drawn
 * (S5: M2a moves "no contact" live). `slotMaps.test.ts` checks the geometry; `slotSprites` the pixels.
 */

/** The milestone a condition comes with: live from M1 or M1.5, or reserved for a later slice (M2's; `'M1.5d'` joins only under the Task 12 contingency). */
export type Since = 'M1' | 'M1.5' | 'M2a' | 'M2b' | 'M2c' | 'M2e';
/** Where a slot is drawn: in the atlas cell (`cell` against `base` shows it), the instance's tint, the label, or a line layer. */
export type DrawnBy = 'atlas' | 'tint' | 'label' | 'layer';
export type Slot = 'fill' | 'frame' | 'nw' | 'ne' | 'mark' | 'outer' | 'ink' | 'tone' | 'altitude' | 'line2' | 'leader' | 'ellipse' | 'trail' | 'ring';

export interface Condition {
  /** What it means, in the legend's words. */
  name: string;
  slot: Slot;
  /** The value it owns in that slot. */
  value: string;
  since: Since;
  drawnBy: DrawnBy;
  /** Drawn in the atlas and live: its symbol in this condition; null otherwise. */
  cell: number | null;
  /** The same symbol without it; null for the symbol's baseline. */
  base: number | null;
}

export interface SlotMap {
  symbol: 'drone' | 'track' | 'ghost' | 'station' | 'lost';
  /** Its 2525D SIDC; null for the evaluator's ghost and the lost point, which are no entity symbols. */
  sidc: string | null;
  conditions: Condition[];
}

const live = (since: Since, drawnBy: DrawnBy, cell: number | null = null, base: number | null = null) => ({ since, drawnBy, cell, base });
const reserved = (since: Since, drawnBy: DrawnBy) => ({ since, drawnBy, cell: null, base: null });
const held = (high: boolean, mark: boolean) => trackCell({ held: true, high, mark });

export const SLOT_MAPS: SlotMap[] = [
  {
    symbol: 'drone',
    sidc: SIDC.drone,
    conditions: [
      { name: 'searching', slot: 'fill', value: 'hollow', ...live('M1', 'atlas', droneCell('search')) },
      { name: 'holding custody', slot: 'fill', value: 'filled 0.35', ...live('M1', 'atlas', droneCell('custody'), droneCell('search')) },
      { name: 'idle', slot: 'fill', value: 'hollow, center dot', ...live('M1', 'atlas', droneCell('idle'), droneCell('search')) },
      { name: 'handing over', slot: 'nw', value: 'two opposed half-arrows', ...live('M1.5', 'atlas', droneCell('handover'), droneCell('custody')) },
      { name: 'handing over', slot: 'line2', value: 'HANDOVER', ...live('M1', 'label') },
      { name: 'relay', slot: 'nw', value: 'R', ...reserved('M2e', 'atlas') },
      { name: 'no contact', slot: 'ne', value: 'slashed ring', ...reserved('M2a', 'atlas') },
      { name: 'degraded', slot: 'ne', value: 'wave with a bar', ...reserved('M2b', 'atlas') },
      { name: 'silent', slot: 'tone', value: 'friendly at 0.78 luminance', ...reserved('M2a', 'tint') },
      { name: 'climbed', slot: 'altitude', value: 'open up-chevron', ...reserved('M2c', 'label') },
      { name: 'altitude', slot: 'line2', value: '180 M AGL', ...live('M1', 'label') },
      { name: 'last heard', slot: 'line2', value: 'LAST 0:42', ...reserved('M2a', 'label') },
      { name: 'deaf', slot: 'line2', value: 'DEAF 0:14', ...reserved('M2b', 'label') },
      { name: 'jammed', slot: 'line2', value: 'JAMMED', ...reserved('M2b', 'label') },
      { name: 'selected', slot: 'ring', value: 'white ring', ...live('M1', 'layer') },
    ],
  },
  {
    symbol: 'track',
    sidc: SIDC.track,
    conditions: [
      { name: 'unheld', slot: 'fill', value: 'hollow', ...live('M1', 'atlas', trackCell({ held: false, high: false, mark: true })) },
      { name: 'held (custody)', slot: 'fill', value: 'filled 0.35', ...live('M1', 'atlas', held(false, true), trackCell({ held: false, high: false, mark: true })) },
      { name: 'stale (not measured for 10 s)', slot: 'ink', value: 'the unknown yellow at 48 % luminance', ...live('M1.5', 'tint') },
      { name: 'needs attention', slot: 'mark', value: 'triangle', ...live('M1', 'atlas', held(false, true), held(false, false)) },
      { name: 'high priority', slot: 'outer', value: 'outer frame', ...live('M1', 'atlas', held(true, false), held(false, false)) },
      { name: 'speed leader (10 s)', slot: 'leader', value: 'line from the center', ...live('M1', 'layer') },
      { name: 'area of uncertainty (2σ)', slot: 'ellipse', value: 'solid ellipse', ...live('M1', 'layer') },
      { name: 'trail', slot: 'trail', value: 'last 60 s, solid', ...live('M1.5', 'layer') },
      { name: 'dead-reckoned', slot: 'trail', value: 'dotted since the last measurement', ...live('M1.5', 'layer') },
      { name: 'unheld', slot: 'line2', value: 'UNHELD', ...live('M1', 'label') },
      { name: 'stale (not measured for 10 s)', slot: 'line2', value: 'STALE 0:12', ...live('M1.5', 'label') },
      { name: 'short of its slots', slot: 'line2', value: '1 OF 2', ...live('M1.5', 'label') },
      { name: 'high priority', slot: 'line2', value: 'HIGH', ...live('M1', 'label') },
      { name: 'selected', slot: 'ring', value: 'white ring', ...live('M1', 'layer') },
    ],
  },
  {
    symbol: 'ghost',
    sidc: null,
    conditions: [
      { name: 'true vehicle, tracked', slot: 'frame', value: '1.5 px, hollow', ...live('M1', 'atlas', cellOf('ghost')) },
      { name: 'true vehicle, not in the picture', slot: 'frame', value: '2.5 px, 30 % fill', ...live('M1.5', 'atlas', cellOf('ghost-untracked'), cellOf('ghost')) },
      { name: 'true vehicle, not in the picture', slot: 'line2', value: 'NOT IN PICTURE', ...live('M1.5', 'label') },
    ],
  },
  {
    symbol: 'station',
    sidc: SIDC.station,
    conditions: [
      { name: 'ground station', slot: 'frame', value: 'rectangle with its block', ...live('M1', 'atlas', cellOf('ground-station')) },
      { name: 'mast up', slot: 'ne', value: 'mast', ...reserved('M2a', 'atlas') },
    ],
  },
  {
    symbol: 'lost',
    sidc: null,
    conditions: [
      { name: 'lost track', slot: 'frame', value: '10 px hollow square, alert ink', ...live('M1.5', 'atlas', cellOf('lost')) },
      { name: 'lost track', slot: 'line2', value: 'LOST · LAST MEASURED T+04:40', ...live('M1.5', 'label') },
    ],
  },
];

const C = BOX_PX / 2;

/**
 * The box a slot's ink lies in, CSS px within the cell (y down), for `cell` against `base`: a badge's box with its stroke;
 * for the mark, the space above the base's frame; for the fill and the frame, the outline's ink in either cell; the whole
 * cell for the outer frame. The test checks the geometry inside it, `slotSprites` the pixels inside and out.
 */
export function slotBox(slot: Slot, cell: number, base: number): [number, number, number, number] {
  const h = BADGE_PX / 2 + LINE_PX.badge;
  if (slot === 'nw') return [BADGE_NW[0] - h, BADGE_NW[1] - h, BADGE_NW[0] + h, BADGE_NW[1] + h];
  if (slot === 'ne') return [BADGE_NE[0] - h, BADGE_NE[1] - h, BADGE_NE[0] + h, BADGE_NE[1] + h];
  if (slot === 'outer') return [0, 0, BOX_PX, BOX_PX];
  const e = (k: number, i: number) => EXTENTS[k * 4 + i];
  if (slot === 'mark') return [C - 5, 0, C + 5, C + e(base, 1) + HALO_PX];
  const pad = HALO_PX;
  return [C + Math.min(e(cell, 0), e(base, 0)) + pad, C + Math.min(e(cell, 1), e(base, 1)) + pad, C + Math.max(e(cell, 2), e(base, 2)) - pad, C + Math.max(e(cell, 3), e(base, 3)) - pad];
}
```
Create `web/src/scene/slotSprites.ts` (browser-only: it rasterizes the atlas):
```ts
import { ATLAS_COLS, ATLAS_SCALE, buildSymbolAtlas } from './symbolAtlas';
import { SLOT_MAPS, slotBox } from './slotMaps';
import { BOX_PX } from './symbolGeometry';

/**
 * The slot maps as drawn (notes §9 item 1): for each live atlas condition, how many atlas pixels of the frame (red) and mark
 * (blue) channels differ between its cell and its base inside its slot's box (widened by 1 CSS px for antialiasing) and
 * outside it. The readability suite expects some inside and none outside. Test use only (`window.__skeinSlotSprites`).
 */
export function slotSprites(): { name: string; inside: number; outside: number }[] {
  const atlas = buildSymbolAtlas();
  const { data, width } = atlas.image as { data: Uint8Array; width: number };
  const cellPx = BOX_PX * ATLAS_SCALE;
  const px = (cell: number, x: number, y: number, ch: number) => data[(((Math.floor(cell / ATLAS_COLS) * cellPx + y) * width + (cell % ATLAS_COLS) * cellPx + x) * 4) + ch];
  const out: { name: string; inside: number; outside: number }[] = [];
  for (const m of SLOT_MAPS) {
    for (const c of m.conditions) {
      if (c.drawnBy !== 'atlas' || c.cell === null || c.base === null) continue;
      const [x0, y0, x1, y1] = slotBox(c.slot, c.cell, c.base).map((v, i) => (i < 2 ? v - 1 : v + 1) * ATLAS_SCALE);
      let [inside, outside] = [0, 0];
      for (let y = 0; y < cellPx; y++) {
        for (let x = 0; x < cellPx; x++) {
          const differs = px(c.cell, x, y, 0) !== px(c.base, x, y, 0) || px(c.cell, x, y, 2) !== px(c.base, x, y, 2);
          if (!differs) continue;
          if (x >= x0 && x <= x1 && y >= y0 && y <= y1) inside++;
          else outside++;
        }
      }
      out.push({ name: `${m.symbol}: ${c.name}`, inside, outside });
    }
  }
  atlas.dispose();
  return out;
}
```
`main.tsx` exposes it with the other hooks, loaded only when a test calls it, so `slotSprites.ts` and `slotMaps.ts` stay
out of the main chunk (the Bundle constraint):
```ts
// Test use only (notes §9 item 1): the slot maps' sprite check, its module fetched on the first call.
(window as unknown as { __skeinSlotSprites: () => Promise<ReturnType<typeof import('./scene/slotSprites').slotSprites>> }).__skeinSlotSprites = () =>
  import('./scene/slotSprites').then((m) => m.slotSprites());
```
(`page.evaluate` awaits the promise.)

`readability.spec.ts`, appended (it opens the app as its other tests do, with `open`):
```ts
test('@readability the slot maps as drawn: each live condition changes its sprite inside its slot and nowhere else (notes §9 item 1)', async ({ page }) => {
  // (est.) 10 s here: one load, the atlas built once in the page. Opt-in, so no CI factor.
  test.setTimeout(120_000);
  await open(page, 1600, 900);
  const sprites = await page.evaluate(() => (window as unknown as { __skeinSlotSprites: () => Promise<{ name: string; inside: number; outside: number }[]> }).__skeinSlotSprites());
  record({ slotSprites: sprites });
  // Every live atlas condition with a base: the drone's custody, idle and handover; the track's held, needs attention and
  // high; the untracked ghost. Exact, so a condition the maps lose fails here.
  expect(sprites.map((s) => s.name)).toHaveLength(7);
  for (const s of sprites) {
    expect(s.inside, s.name).toBeGreaterThan(8);
    expect(s.outside, s.name).toBe(0);
  }
});
```

Run: `cd web && npm run lint && npm run typecheck && npm test -- slotMaps`, then
`npm run build && READABILITY=1 npx playwright test --grep "@readability the slot maps" --workers=1`.
Expected: PASS. A sprite that differs outside its slot names the condition: its shapes spill (fix the shape, never the box).
The build's JS chunk list shows `slotSprites` in a chunk of its own, not in `index-*.js`.

- [ ] **Step 3: Commit**

```bash
git add web/src/scene/slotMaps.ts web/src/scene/slotMaps.test.ts web/src/scene/slotSprites.ts web/src/main.tsx web/e2e/readability.spec.ts
git commit -m "test(web): the slot maps for drones, tracks, ghosts, the station and the lost mark: one owner per slot value, each condition drawn inside its own slot in geometry and in pixels, M2's conditions reserved"
```

---

### Task 5: The status strip: the Zulu DTG, its order, and the muted token

Ruling 5 and ruling 7. `T+05:10` keeps its place, and `301405Z SEP 26` follows it: the same instant from the session's UTC
start, read in the clock's own sample (C11), so no second clock exists (M1.5a's lesson). The strip takes its settled order
(S10) with the bell's place reserved for Task 7. `--muted` rises to 6.94:1, 1472H's 6:1 floor for text.

**Files:**
- Create: `web/src/ui/{dtg.ts,dtg.test.ts}`.
- Modify: `web/src/ui/{Hud.tsx,app.css,format.ts}`, `web/src/startParams.ts`, `web/src/App.tsx`,
  `web/src/state/{store.ts,store.test.ts}`, `web/src/scene/{pace.ts,pace.test.ts,palette.ts}`, `web/src/readability.test.ts`,
  `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `useClockTick`, `formatClock`, `useCompact`.
- Produces: `dtg(epochMs, tick, hz, compact?)`, `dtgTitle(epochMs, tick, hz)`, `epochParam(search)`; the store's `epochMs` (quiet)
  and `setSession(transport, session, epochMs?)`; `--muted` `#95a4b3`, `COLORS.boundary` `#95a4b3`.

- [ ] **Step 1: Write the failing tests**

Create `web/src/ui/dtg.test.ts`:
```ts
import { expect, test } from 'vitest';
import { dtg, dtgTitle, epochParam } from './dtg';

const EPOCH = Date.UTC(2026, 8, 30, 13, 59, 50);

test('the Zulu date-time group of the playhead: DDHHMMZ MON YY from the session’s UTC start, no seconds (2525D field W; ruling 5)', () => {
  expect(dtg(EPOCH, 0, 10)).toBe('301359Z SEP 26');
  expect(dtg(EPOCH, 3100, 10)).toBe('301405Z SEP 26');
  expect(dtg(EPOCH, 3100, 10, true)).toBe('301405Z');
  // It runs at the playback rate, from a real start; months and years roll over in UTC.
  expect(dtg(Date.UTC(2026, 11, 31, 23, 59, 30), 300, 10)).toBe('010000Z JAN 27');
  // The tooltip leads with the playhead's full form, which the compact strip (below 1500 px) shows only as `301405Z`.
  expect(dtgTitle(EPOCH, 3100, 10)).toBe('301405Z SEP 26: the Zulu date-time group of the playhead. The session began 301359Z SEP 26 (UTC); T+ counts from it.');
});

test('a URL may fix the epoch (tests, captures, M3’s share links) in UTC or with an offset; local time or anything else falls back (C11)', () => {
  expect(epochParam('?epoch=2026-09-30T13:59:50Z')).toBe(EPOCH);
  expect(epochParam('?epoch=2026-09-30T15:59:50%2B02:00')).toBe(EPOCH);
  // No zone: `Date.parse` would read it as the browser's local time, so the DTG would move with the machine.
  expect([epochParam(''), epochParam('?epoch=soon'), epochParam('?epoch=2026-09-30T13:59:50')]).toEqual([null, null, null]);
});
```
`store.test.ts`:
```ts
test('the session keeps the epoch it started with; seeks and branches never move it (C11)', () => {
  useStore.getState().setSession(fakeTransport(), fakeSession(), 1_790_000_000_000);
  void useStore.getState().seek(500);
  useStore.getState().resetEvents([], 400);
  expect(useStore.getState().epochMs).toBe(1_790_000_000_000);
});
```
(`fakeTransport` and `fakeSession` as the file's other session tests build them.) `pace.test.ts`: the quiet values gain
`epochMs: 7`. `readability.test.ts` gains:
```ts
  test('muted text reaches 1472H’s 6:1 on the panel and the raised ground, a step under the text ink (ruling 7)', () => {
    expect(tokens.muted).toBe('#95a4b3');
    expect(contrast(parseHex(tokens.muted), parseHex(tokens.panel))).toBeGreaterThanOrEqual(6);
    expect(contrast(parseHex(tokens.muted), parseHex(tokens['panel-raised']))).toBeGreaterThanOrEqual(6);
    expect(contrast(parseHex(tokens.text), parseHex(tokens.muted))).toBeGreaterThan(1.5);
    expect(COLORS.boundary).toBe(tokens.muted);
  });
```
Run: `cd web && npm test -- dtg store pace readability`
Expected: FAIL.

- [ ] **Step 2: Implement**

Create `web/src/ui/dtg.ts`:
```ts
/*
 * The Zulu date-time group beside `T+` (standards ruling 5; 2525D field W's short form): the playhead's instant from the
 * session's real UTC start, so it is a fact rather than an invented date. It runs at the playback rate, which the rate chip
 * beside it declares. Pure; the strip draws it from the clock's own sample (`useClockTick`), never a second clock.
 */

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;
const two = (v: number) => String(v).padStart(2, '0');

/** `301405Z SEP 26` for the epoch `epochMs` (ms, UTC) plus `tick` at `hz`; `compact` gives `301405Z` (below 1500 px). No seconds: they are `T+`'s. */
export function dtg(epochMs: number, tick: number, hz: number, compact = false): string {
  const d = new Date(epochMs + Math.floor((tick * 1000) / hz));
  const day = `${two(d.getUTCDate())}${two(d.getUTCHours())}${two(d.getUTCMinutes())}Z`;
  return compact ? day : `${day} ${MONTHS[d.getUTCMonth()]} ${two(d.getUTCFullYear() % 100)}`;
}

/** The DTG's tooltip: the playhead's full form first (the compact strip shows `301405Z` alone), what it is, and when the session began. */
export function dtgTitle(epochMs: number, tick: number, hz: number): string {
  return `${dtg(epochMs, tick, hz)}: the Zulu date-time group of the playhead. The session began ${dtg(epochMs, 0, 1)} (UTC); T+ counts from it.`;
}

/**
 * The epoch a URL fixes, `?epoch=2026-09-30T13:59:50Z` (ISO 8601 with `Z` or an offset), in ms; null for none, one without
 * a zone (`Date.parse` would read it as local time) or one that does not parse.
 */
export function epochParam(search: string): number | null {
  const v = new URLSearchParams(search).get('epoch');
  if (v === null || !/(?:Z|[+-]\d\d:\d\d)$/.test(v)) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}
```
`store.ts`: `epochMs: number` ("the session's start, ms since the Unix epoch, UTC: the strip's DTG counts from it (C11).
Set by `setSession` alone"), `0` at the start; `setSession(transport, session, epochMs = Date.now())` sets it with the rest.
`App.tsx` passes `epochParam(window.location.search) ?? Date.now()`. `pace.ts`'s `QUIET_KEYS` gains `'epochMs'` ("the
strip's DTG reads it; the canvas never").

`Hud.tsx`, the mission time:
```tsx
      <span className="mission-time">
        <span className="clock mono" data-testid="clock">
          {formatClock(tick, session.tickHz)}
        </span>
        <span className="dtg mono" data-testid="dtg" title={dtgTitle(epochMs, tick, session.tickHz)}>
          {dtg(epochMs, tick, session.tickHz, compact)}
        </span>
        <span className="rate-chip" title={playing ? 'Playing' : 'Paused'}>
```
with `const epochMs = useStore((s) => s.epochMs);`. The comment `{/* M1.5c's alerts bell stands here. */}` stays where it
is, between the message rate and the keys button (S10); Task 7 fills it.

`app.css`: `:root`'s `--muted: #95a4b3;`; `.status-strip .mission-time` takes `align-items: baseline` (its `gap: 12px`
and the strip's `gap: 24px` between segments are ruling 8's spacing already, kept); and
`.status-strip .dtg { font-size: 13px; line-height: 18px; color: var(--muted); }`. `palette.ts`: `boundary: '#95a4b3'`
with its comment's ratio ("4.01:1 on lit terrain, still a quiet 2 px line"). `readability.test.ts`'s boundary test reads
the new ratio (≥ 3:1 stands).

`format.ts`: `formatClock`'s comment drops "No Zulu date (F10): the run has no wall-clock time" and reads "The mission's
own clock, primary everywhere; the strip adds the Zulu date-time group from the session's real start beside it (`dtg`,
ruling 5)".

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke tests**

Extend **the header and the timeline show one clock** test: it loads `/?seed=1&lookahead=0&epoch=2026-09-30T13:59:50Z`;
its title gains `; the Zulu DTG beside it is the same instant, 12 px after it (ruling 5)`; after its `pause()`, it adds:
```ts
  const at = await page.evaluate(() => window.__skeinStore.getState().curr!.tick);
  await expect(page.getByTestId('dtg')).toHaveText(dtg(Date.UTC(2026, 8, 30, 13, 59, 50), at, 10), { timeout: 20_000 });
  // Its tooltip leads with the same instant in full, then the session's start (the Global Constraints' DTG).
  await expect(page.getByTestId('dtg')).toHaveAttribute('title', dtgTitle(Date.UTC(2026, 8, 30, 13, 59, 50), at, 10));
  // One baseline group (ruling 8): the DTG stands the group's 12 px after `T+`.
  const [clock, group] = [(await page.getByTestId('clock').boundingBox())!, (await page.getByTestId('dtg').boundingBox())!];
  expect(Math.round(group.x - (clock.x + clock.width))).toBe(12);
```
(`dtg` and `dtgTitle` imported from `../src/ui/dtg`.) Its timeout comment's figure is re-timed. Extend **the laptop's
strip** test: at 1366 the DTG reads `/^\d{6}Z$/` and its title begins with the full form (`/^\d{6}Z [A-Z]{3} \d\d: /`);
`T+`, the time chip and the keys button stay in the strip's box, and nothing in the strip overflows it (each child's right
edge ≤ the strip's). Run both three times for the timing.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/dtg.ts web/src/ui/dtg.test.ts web/src/ui/Hud.tsx web/src/ui/app.css web/src/ui/format.ts web/src/startParams.ts web/src/App.tsx web/src/state/store.ts web/src/state/store.test.ts web/src/scene/pace.ts web/src/scene/pace.test.ts web/src/scene/palette.ts web/src/readability.test.ts web/e2e/smoke.spec.ts
git commit -m "feat(web): the Zulu date-time group beside T+, the same instant from the session's UTC start in one clock sample; muted text at 1472H's 6:1"
```
(`startParams.ts` only if `epochParam` is re-exported there for the boot code; otherwise leave it out.)

---

### Task 6: The alert derivation: episodes from the log, read at a tick

> Fix round 1 (57351c9) changed the acknowledgment key to `key@annunciated` and `ackAlert` to take the key alone;
> Tasks 7–16 follow the landed API.

Notes §3.2 with C4–C6: a pure function of the log, the tick and the view's configuration. `alertLog` turns the log into
episodes once, growing with it; `alertsAt` reads them at the landed tick for the queue; the map's helpers read them at the
display frame's tick without allocating. ISA-18.2's states and practices: the on-delay, one entry per entity and cause,
the reopen counter, acknowledgment that survives seeks, return to normal by condition (ruling 6). The Tracks list's Needs
attention swaps to the entries (M1.5b's R7 carry), with unacknowledged losses beside them (F23). Under View as the queue
names tracks by identity, never by station number (the Lenses constraint), and the list shows no lost row.

**Files:**
- Create: `web/src/ui/{alerts.ts,alerts.test.ts}`.
- Modify: `web/src/state/{store.ts,store.test.ts}`, `web/src/scene/{pace.ts,pace.test.ts,viewLens.test.ts,trackState.test.ts}`,
  `web/src/ui/{lists.ts,lists.test.ts,ListPanel.tsx,SymbolGlyph.tsx,trackNames.ts,trackNames.test.ts,timelineMath.ts,
  trackCard.test.ts,app.css}`, `web/e2e/smoke.spec.ts` (the lists test's status read).

**Interfaces:**
- Consumes: the four events and `TrackDropped`'s fields (Task 1); `FRESH_S`, `isStale`, `custodyClass`, `needsMark`
  (Task 2); `trackCell({ held, high, mark })`, `cellOf('lost')` (Task 3); `ageClock`; `grow`, `Grown`, `numberName`,
  `ownName`, `trackName`, `numberIndex`; `noticeTrackName` (SYNC B7 (3), landed: `store.ts:442`) and `timelineMath`'s
  private `namer` (`:104`), the two lens namers this task folds into one; `formatClock`; `STALE_S`; `ListStore`, `modelOf`
  and the list's resample key (SYNC B7, landed: `` `${drawnKey}|${landedKey}` ``, where `landedKey` takes `seeks` once
  `frameShows(frameCache, store)`).
- Produces (S7):
  - constants `ON_DELAY_S` 10, `REOPEN_S` 30, `KEEP_S` 60, `LOST_MARK_S` 60, `TOAST_GROUP_S` 5, `TOAST_MS` 8000;
  - types `AlertLevel`, `AlertCause`, `AlertGo`, `EpisodeDetail`, `Episode` (with `track`, the identity its first event
    named), `AlertLog`, `ExternalEntry`, `AlertEntry`, `AlertView`, `AlertInput` (with `own?`);
  - `alertLog(events, hz)`, `alertsAt(input)`, `alertsNow(s, extra?)`, `custodyOpenAt(log, number, tick)`,
    `custodyAt(log, number, tick)`, `custodySince(ep, until)`, `forEachLostMark(log, tick, acks, max, put)`,
    `lostCrossed(log, from, to)`, `lostRows(log, tick, acks)`;
  - `lensName(own)` in `trackNames.ts`, the one pure lens-aware track namer (D2; SYNC B7 (3)): `noticeTrackName` becomes its
    thin store-reading wrapper and `timelineMath`'s `namer` goes;
  - the store's `landedFrame` (quiet), `acks` (drawn) and `ackAlert(ackKey, onset)`; `resetEvents` clears the
    acknowledgments a branch removes;
  - `trackModel(…, alerts)`; `RowIcon`'s and `SymbolGlyph`'s `'alert'` ink.

- [ ] **Step 1: Write the failing test**

Create `web/src/ui/alerts.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import type { DropNeighbor, SimEvent, SimEventKind } from '../transport/types';
import { type AlertView, alertLog, alertsAt, custodyAt, custodyOpenAt, custodySince, forEachLostMark, lostCrossed } from './alerts';

const T = { origin: 1, seq: 9 };
const ev = (tick: number, kind: SimEventKind): SimEvent => ({ tick, kind });
const short = (tick: number, number: number, held: number, slots = 2) => ev(tick, { CustodyShort: { track: T, number, held, slots } });
const met = (tick: number, number: number) => ev(tick, { CustodyMet: { track: T, number } });
const stale = (tick: number, number: number) => ev(tick, { TrackStale: { track: T, number } });
const fresh = (tick: number, number: number) => ev(tick, { TrackFresh: { track: T, number } });
const drop = (tick: number, number: number, neighbor: DropNeighbor | null = null) =>
  ev(tick, { TrackDropped: { track: T, number, last_measured: { e: 1270, n: 645, tick: tick - 300 }, neighbor } });
const renamed = (tick: number, number: number, retired: number | null) => ev(tick, { TrackRenamed: { old: T, new: { origin: 1, seq: 10 }, number, retired } });
const at = (events: SimEvent[], tick: number, acks: Map<string, number> = new Map(), duration = 12_000, own = false): AlertView =>
  alertsAt({ log: alertLog(events, 10), tick, duration, acks, place: (e, n) => `E ${e} N ${n}`, own });
const one = (v: AlertView) => [...v.active, ...v.earlier].map((e) => [e.name, e.message, e.state, e.counted]);

describe('the alert derivation (design §4.9; notes §3.2; ruling 6)', () => {
  test('an unheld track opens its entry 10 s after CustodyShort, unless custody returns first: the on-delay (F25)', () => {
    expect(at([short(100, 39, 0)], 199).active).toEqual([]);
    const v = at([short(100, 39, 0)], 200);
    expect(one(v)).toEqual([['T039', 'unheld for 0:10', 'active', true]]);
    expect([v.worst, v.count, v.active[0].level, v.active[0].onset, v.active[0].go]).toEqual(['attention', 1, 'attention', 200, { kind: 'number', number: 39 }]);
    expect(at([short(100, 39, 0), met(150, 39)], 300).active).toEqual([]);
  });

  test('custody below its slots is one entry through short and unheld; a fall to unheld re-annunciates it, unacknowledged (C5)', () => {
    const log = [short(100, 39, 1), short(250, 39, 0)];
    expect(one(at(log, 240))).toEqual([['T039', 'held by 1 of 2 for 0:14', 'active', true]]);
    const later = at(log, 260);
    expect([later.active[0].message, later.active[0].count, later.active[0].ackKey]).toEqual(['unheld for 0:01', 2, 'custody:39:100#2']);
    const acks = new Map([['custody:39:100#1', 200]]);
    expect([at(log, 240, acks).active[0].state, at(log, 240, acks).count]).toEqual(['acknowledged', 0]);
    expect([at(log, 260, acks).active[0].state, at(log, 260, acks).count]).toEqual(['active', 1]);
  });

  test("one duration rule: the words and the Tracks list's row count from when the current state began, the fall to unheld here (D8)", () => {
    const log = alertLog([short(100, 39, 1), short(250, 39, 0)], 10);
    // Short from 100, unheld from 250: at 260 both read 0:01 (`custodySince`), not 0:16 from the entry's start.
    expect([custodySince(custodyAt(log, 39, 240)!, 240), custodySince(custodyAt(log, 39, 260)!, 260)]).toEqual([
      { since: 100, held: 1, slots: 2 },
      { since: 250, held: 0, slots: 2 },
    ]);
  });

  test('a cleared entry stays under Active for 60 s; a return within 30 s reopens it, counted; a later one opens a new entry', () => {
    const cleared = [short(100, 39, 0), met(300, 39)];
    expect([at(cleared, 350).active[0].state, at(cleared, 350).active[0].at, at(cleared, 350).count]).toEqual(['cleared', 300, 0]);
    expect([at(cleared, 901).active.length, at(cleared, 901).earlier.length]).toEqual([0, 1]);
    const back = [...cleared, short(500, 39, 0)];
    expect([at(back, 510).active[0].count, at(back, 510).active[0].ackKey, at(back, 510).active[0].state]).toEqual([2, 'custody:39:100#2', 'active']);
    const anew = [...cleared, short(700, 39, 0)];
    expect(at(anew, 799).active.map((e) => e.state)).toEqual(['cleared']);
    expect(at(anew, 800).active.map((e) => e.key)).toEqual(['custody:39:700', 'custody:39:100']);
  });

  test('stale opens at TrackStale with no on-delay and clears at TrackFresh: one tick for every view (C6)', () => {
    expect(one(at([stale(100, 40)], 100))).toEqual([['T040', 'not measured for 0:10', 'active', true]]);
    expect(at([stale(100, 40)], 150).active[0].message).toBe('not measured for 0:15');
    expect(at([stale(100, 40), fresh(200, 40)], 210).active[0].state).toBe('cleared');
  });

  test('a drop ends its number’s entries; a lost track holds until acknowledged; a likely duplicate is info, never counted', () => {
    const log = [ev(90, { Custody: { drone: 37, track: T, from: null, number: 41 } }), short(100, 41, 0), drop(400, 41)];
    const v = at(log, 400);
    expect(v.active.map((e) => [e.cause, e.state, e.level])).toEqual([
      ['lost', 'active', 'alert'],
      ['custody', 'ended', 'attention'],
    ]);
    expect(v.active[0].message).toBe('lost: no measurement for 30 s · last measured E 1270 N 645 at T+00:10 · last held by D37');
    expect([v.worst, v.count, v.active[0].go]).toEqual(['alert', 1, { kind: 'point', e: 1270, n: 645 }]);
    const acked = at(log, 400, new Map([['lost:41:400#1', 400]]));
    expect([acked.count, acked.earlier.map((e) => [e.cause, e.state])]).toEqual([0, [['lost', 'acknowledged']]]);
    const dup = at([drop(400, 44, { number: 39, distance_m: 40.4 })], 400);
    expect(one(dup)).toEqual([['T044', 'dropped: likely duplicate of T039, 40 m away', 'active', false]]);
    expect([dup.worst, dup.active[0].go]).toEqual([null, { kind: 'number', number: 39 }]);
  });

  test('a rename keeps a number’s entries; a merge that retires it ends them', () => {
    expect(at([short(100, 39, 0), renamed(300, 39, null)], 310).active[0].state).toBe('active');
    expect(at([short(100, 44, 0), renamed(300, 39, 44)], 310).active[0].state).toBe('ended');
  });

  test('the queue is read at a tick: an event after it is not yet history, and an acknowledgment holds across a seek (Review Focus 1)', () => {
    const log = [drop(400, 41)];
    const acks = new Map([['lost:41:400#1', 400]]);
    expect(at(log, 399, acks).active).toEqual([]);
    expect(at(log, 500, acks).earlier[0].state).toBe('acknowledged');
    expect(at(log, 12_000, new Map(), 12_000).active.find((e) => e.cause === 'complete')?.message).toBe('the run is complete');
  });

  test('a guard is a one-off attention entry, under Active for 60 s', () => {
    const log = [ev(100, { ClearanceGuard: { drone: 12 } })];
    expect(one(at(log, 100))).toEqual([['D12', 'terrain clearance guard intervened', 'active', true]]);
    expect([at(log, 700).active.length, at(log, 700).count]).toEqual([0, 0]);
  });

  test('entries from outside the log (M2a, S7) follow the same acknowledgment and badge rules', () => {
    const extra = [{ key: 'silent:2:3480', level: 'attention' as const, onset: 3480, name: 'D2, D3', message: 'out of contact for 0:42 · 2 drones', go: null, holding: true }];
    const v = alertsAt({ log: alertLog([], 10), tick: 3600, duration: 12_000, acks: new Map(), place: () => '', extra });
    expect([v.count, v.active[0].cause, v.active[0].ackKey]).toEqual([1, 'external', 'silent:2:3480']);
  });

  test("the map's helpers agree with the queue at a tick", () => {
    const log = alertLog([short(100, 39, 1), met(400, 39), drop(500, 41)], 10);
    expect([custodyOpenAt(log, 39, 199), custodyOpenAt(log, 39, 200), custodyOpenAt(log, 39, 399), custodyOpenAt(log, 39, 400)]).toEqual([false, true, true, false]);
    const marks = (tick: number, acks = new Map<string, number>()) => {
      const out: number[] = [];
      forEachLostMark(log, tick, acks, 16, (ep) => out.push(ep.number));
      return out;
    };
    expect([marks(499), marks(500), marks(1099), marks(1100), marks(600, new Map([['lost:41:500#1', 500]]))]).toEqual([[], [41], [41], [], []]);
    expect([lostCrossed(log, 499, 500).length, lostCrossed(log, 500, 600).length]).toEqual([1, 0]);
  });

  test('the map takes at most `max` lost marks, the newest: the writer reserves that many, so the rings drawn after them always fit', () => {
    // Twenty losses one tick apart, numbers 41 to 60 at ticks 500 to 519.
    const log = alertLog(Array.from({ length: 20 }, (_, i) => drop(500 + i, 41 + i)), 10);
    const out: number[] = [];
    forEachLostMark(log, 519, new Map(), 16, (ep) => out.push(ep.number));
    // Newest first: 60 down to 45, sixteen of them.
    expect(out).toEqual(Array.from({ length: 16 }, (_, i) => 60 - i));
  });

  test('under View as no station number names an entry: tracks by the identity their events carry, a duplicate names no second track (the Lenses constraint)', () => {
    const log = [short(100, 39, 0), stale(150, 40), drop(400, 44, { number: 39, distance_m: 40.4 }), drop(410, 41)];
    const v = at(log, 410, new Map(), 12_000, true);
    // T is origin 1, seq 9: `D1·#9`. The queue keeps every entry, its count and its levels: no lens hides an alarm.
    expect(JSON.stringify(v)).not.toMatch(/\bT\d{3}\b/);
    expect(v.active.map((e) => [e.cause, e.name])).toEqual([
      ['lost', 'D1·#9'],
      ['duplicate', 'D1·#9'],
      ['custody', 'D1·#9'],
      ['stale', 'D1·#9'],
    ]);
    expect(v.active.find((e) => e.cause === 'duplicate')!.message).toBe('dropped: likely duplicate of another track, 40 m away');
    // The positive control: in the operator's names the same queue says T039, T040, T041 and T044.
    const picture = at(log, 410);
    expect([picture.count, picture.worst]).toEqual([v.count, v.worst]);
    expect(JSON.stringify(picture)).toMatch(/T039/);
  });
});
```
`store.test.ts`:
```ts
test('acknowledgments survive seeks; a branch clears those whose onset lies after it; acknowledging twice changes nothing (notes §3.2)', () => {
  const s = useStore.getState();
  s.ackAlert('lost:41:400#1', 400);
  s.ackAlert('custody:39:100#1', 200);
  const once = useStore.getState().acks;
  s.ackAlert('lost:41:400#1', 400);
  expect(useStore.getState().acks).toBe(once);
  void s.seek(100);
  expect([...useStore.getState().acks.keys()]).toEqual(['lost:41:400#1', 'custody:39:100#1']);
  s.resetEvents([], 300);
  expect([...useStore.getState().acks.keys()]).toEqual(['custody:39:100#1']);
});

test('the landed frame is the latest frame that was no preview: a seek’s previews leave it', () => {
  const s = useStore.getState();
  s.receiveFrame(frameAt(500, { preview: false }), 1);
  s.receiveFrame(frameAt(900, { preview: true, ticksStepped: 0 }), 2);
  expect(useStore.getState().landedFrame?.tick).toBe(500);
});
```
(`frameAt` as the file builds frames.) `pace.test.ts`: `DRAWN` gains `'acks'` ("the map's lost marks go when acknowledged");
the quiet values gain `landedFrame: {}`. `lists.test.ts`:
```ts
test('Needs attention holds the tracks with an open entry and the unacknowledged losses; unheld under 10 s is Not yet held (F23; C5, C6)', () => {
  const c = frameOf([track(39, { age: 3, links: [] }), track(40, { age: 3, links: [] }), track(41, { age: 12, links: [7] })]);
  const events = [short(2000, 39, 0), short(2095, 40, 0), stale(2000, 41), drop(2050, 44)];
  const m = trackModel(c, 2100, 10, emptyIndex, 'picture', null, 4, { log: alertLog(events, 10), acks: new Map() });
  expect(m.groups.map((g) => [g.id, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([
    ['attention', ['T039 unheld 0:10', 'T041 stale 0:12', 'T044 lost 0:05']],
    ['young', ['T040 unheld 0:00']],
  ]);
  const acked = trackModel(c, 2100, 10, emptyIndex, 'picture', null, 4, { log: alertLog(events, 10), acks: new Map([['lost:44:2050#1', 2050]]) });
  expect(acked.groups[0].rows.map((r) => r.name)).toEqual(['T039', 'T041']);
  // Short, then unheld: the row counts from the fall, as the entry's words do (`custodySince`; D8), not from the entry's start.
  const fell = trackModel(c, 2100, 10, emptyIndex, 'picture', null, 4, { log: alertLog([short(2000, 39, 1), short(2090, 39, 0)], 10), acks: new Map() });
  expect(fell.groups[0].rows.map((r) => `${r.name} ${r.status}`)).toEqual(['T039 unheld 0:01', 'T041 stale 0:12']);
});
```
(`frameOf`, `track` and `emptyIndex` as `lists.test.ts` builds its frames; the event helpers copied from `alerts.test.ts`.)

Run: `cd web && npm test -- alerts store pace lists`
Expected: FAIL: the module is missing.

- [ ] **Step 2: Implement the derivation**

First the one lens namer (D2; SYNC B7 (3)), which the queue's names read. `trackNames.ts`:
```ts
const byNumber = (id: TrackId, number: number | null): string => trackName(id, number);
const byIdentity = (id: TrackId): string => ownName(id);

/**
 * How a lens names a track (F38; the Lenses constraint): in Picture and Truth by its station number (`trackName`: its own
 * identity when it has none, never `T000`), under View as (`own`) by its identity alone, never a number. The one
 * lens-aware namer: the timeline (`describe`, `markName`), the notices (`noticeTrackName`), the alert queue, the red toast
 * and the order cards name tracks through it. Allocates nothing: two namers, made once.
 */
export function lensName(own: boolean): (id: TrackId, number: number | null) => string {
  return own ? byIdentity : byNumber;
}
```
`trackNames.test.ts`:
```ts
test('one lens-aware namer: the station number in Picture and Truth, the identity where there is none, the identity alone under View as (D2)', () => {
  const id = { origin: 12, seq: 3 };
  expect([lensName(false)(id, 39), lensName(false)(id, 0), lensName(false)(id, null), lensName(true)(id, 39)]).toEqual(['T039', 'D12·#3', 'D12·#3', 'D12·#3']);
});
```
`store.ts`'s `noticeTrackName` becomes its thin wrapper (it reads the store and looks the number up at `curr`'s tick, which
the pure derivations cannot), its import `{ lensName, numberIndex }`:
```ts
export function noticeTrackName(s: Pick<SkeinState, 'lens' | 'events' | 'curr'>, id: TrackId): string {
  const own = s.lens === 'view';
  // Under View as no number is looked up: the lens names the identity alone.
  return lensName(own)(id, own ? null : numberIndex(s.events).at(id, s.curr?.tick ?? 0));
}
```
`timelineMath.ts`: the private `namer` (`:103–107`) and its comment go; `describe` and `markName` read
`const name = lensName(own);`, importing `lensName`. Every expectation of `timelineMath.test.ts` and `store.test.ts`'s
refusal cases stands: the words are the same.

Create `web/src/ui/alerts.ts`:
```ts
import { STALE_S } from '../scene/palette';
import { FRESH_S } from '../scene/trackState';
import type { SkeinState } from '../state/store';
import type { SimEvent, TrackId } from '../transport/types';
import { formatClock } from './format';
import { ageClock } from './labels';
import { gridText, localText, utmFrameOf } from './mgrs';
import { type Grown, grow, lensName, numberName } from './trackNames';

/*
 * The alert queue (design §4.9; notes §3.2; standards ruling 6): a pure function of the event log, the tick it is read at
 * and the view's configuration. A seek's preview is never an input, so nothing flickers while a seek settles, and a seek,
 * a branch or a restore raises nothing (Review Focus 1). Two layers (C4): `alertLog` turns the log into episodes once,
 * growing with it; `alertsAt` reads them at a tick. ISA-18.2's states: unacknowledged (counted), acknowledged (kept while
 * the condition holds, not counted), returned to normal (CLEARED, kept 60 s); and its practices: an on-delay, one entry
 * per entity and cause, a reopen counter for chattering. Info entries are a log, never counted.
 */

/** Unheld or short this long, s, before the entry opens (F25): ISA's on-delay. Stale has none: 10 s is its threshold (C6). */
export const ON_DELAY_S = 10;
/** A condition back within this many seconds of clearing reopens its entry, counted (`×2`) and unacknowledged. */
export const REOPEN_S = 30;
/** A cleared or ended entry, or a one-off (a guard, a likely duplicate, the run's end), stays under Active this long, s. */
export const KEEP_S = 60;
/** A lost track's mark stays on the map this long, s, unless acknowledged first (design §4.9). */
export const LOST_MARK_S = 60;
/** Lost tracks whose onsets lie within this many seconds of the first share one red toast (notes §3.2). */
export const TOAST_GROUP_S = 5;
/** The red toast closes after this long, ms (notes §4.1). */
export const TOAST_MS = 8000;

export type AlertLevel = 'alert' | 'attention' | 'info';
export type AlertCause = 'lost' | 'custody' | 'stale' | 'guard' | 'duplicate' | 'complete';

/** Where an entry's Go to takes the view: a track by its station number, a drone, a point, or a box (M2a's groups, S7). */
export type AlertGo =
  | { kind: 'number'; number: number }
  | { kind: 'drone'; id: number }
  | { kind: 'point'; e: number; n: number }
  | { kind: 'box'; e0: number; n0: number; e1: number; n1: number };

/** What an episode's words need. */
export type EpisodeDetail =
  | { kind: 'custody'; changes: { tick: number; held: number; slots: number }[] }
  | { kind: 'stale' }
  | { kind: 'guard' }
  | { kind: 'lost'; last: { e: number; n: number; tick: number }; holder: number | null }
  | { kind: 'duplicate'; of: number; distanceM: number }
  | { kind: 'complete' };

/** One condition of one entity, from the log alone: its spans of holding, reopened within `REOPEN_S`, until its number ends. */
export interface Episode {
  /** Stable across seeks: its cause, its number (or drone) and the tick it began. */
  key: string;
  /** `key#1`, its first acknowledgment's key, made once: the map's lost marks read it every frame. */
  firstAck: string;
  cause: AlertCause;
  level: AlertLevel;
  /** The station number it names; 0 for a guard and the run's end. */
  number: number;
  /** The identity the event that began it carried: how View as names it, as the timeline names each event (`ownName`). Null for a guard and the run's end. */
  track: TrackId | null;
  /** The drone a guard names; 0 otherwise. */
  drone: number;
  /** When the condition began. */
  start: number;
  /** When it became an entry: `start` and the on-delay for custody, else `start`. */
  onset: number;
  /** Its spans: [on, off], `off` null while it holds. The first opens at `start`; each later one is a reopen. */
  spans: [number, number | null][];
  /** The ticks it fell from short to unheld while it was an entry: re-annunciated (C5). */
  worse: number[];
  /** When its number ended (a drop, or a merge that retired it); null while it lives. */
  ended: number | null;
  /** Never an entry: it cleared or ended before its onset. */
  void: boolean;
  detail: EpisodeDetail;
}

/** The log as episodes, grown with it: what `alertsAt` and the map's helpers read. */
export interface AlertLog {
  hz: number;
  episodes: Episode[];
  /** Each number's episodes, in order. */
  byNumber: Map<number, Episode[]>;
  /** The lost entries, in onset order: the map's marks and the toasts read them. */
  lost: Episode[];
  /** The open episode of each cause and number (`custody:39`), while it holds. */
  open: Map<string, Episode>;
  /** Each number's latest custodian, from the `Custody` events: a lost entry's words. */
  holder: Map<number, number>;
}

type Begin = Pick<Episode, 'cause' | 'level' | 'number' | 'track' | 'drone' | 'start' | 'onset' | 'detail'>;
type CustodyDetail = Extract<EpisodeDetail, { kind: 'custody' }>;

function newLog(hz: number): AlertLog {
  return { hz, episodes: [], byNumber: new Map(), lost: [], open: new Map(), holder: new Map() };
}

/** Start an episode; a one-off (a guard, a drop) holds no span open. */
function begin(log: AlertLog, b: Begin, oneOff: boolean): Episode {
  const key = `${b.cause}:${b.number || b.drone}:${b.start}`;
  const ep: Episode = { ...b, key, firstAck: `${key}#1`, spans: [[b.start, oneOff ? b.start : null]], worse: [], ended: null, void: false };
  log.episodes.push(ep);
  if (ep.number > 0) {
    const list = log.byNumber.get(ep.number);
    if (list) list.push(ep);
    else log.byNumber.set(ep.number, [ep]);
  }
  if (!oneOff) log.open.set(`${ep.cause}:${ep.number}`, ep);
  return ep;
}

/** Clear the open episode `slot` (`custody:39`) at `tick`; one cleared before its onset was never an entry. */
function clear(log: AlertLog, slot: string, tick: number): Episode | undefined {
  const ep = log.open.get(slot);
  if (!ep) return undefined;
  ep.spans[ep.spans.length - 1][1] = tick;
  if (tick < ep.onset) ep.void = true;
  log.open.delete(slot);
  return ep;
}

/** Number `number`'s latest episode of `cause`, if it was an entry, its number lives, and it cleared within `REOPEN_S` of `tick`. */
function reopenable(log: AlertLog, cause: AlertCause, number: number, tick: number): Episode | null {
  const list = log.byNumber.get(number) ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const ep = list[i];
    if (ep.cause !== cause) continue;
    const off = ep.spans[ep.spans.length - 1][1];
    return !ep.void && ep.ended === null && off !== null && tick - off <= Math.round(REOPEN_S * log.hz) ? ep : null;
  }
  return null;
}

/** Reopen `ep` at `tick`, holding again. */
function reopen(log: AlertLog, ep: Episode, tick: number): void {
  ep.spans.push([tick, null]);
  log.open.set(`${ep.cause}:${ep.number}`, ep);
}

/** Number `number` ended at `tick` (a drop, or a merge that retired it): its open episodes close there, ended. */
function end(log: AlertLog, number: number, tick: number): void {
  for (const cause of ['custody', 'stale'] as const) {
    const ep = clear(log, `${cause}:${number}`, tick);
    if (ep) ep.ended = tick;
  }
}

/** Follow one event (`grow`'s step): the log is in tick order. */
function add(log: AlertLog, { tick, kind }: SimEvent): void {
  if ('Custody' in kind) {
    if (kind.Custody.number !== null) log.holder.set(kind.Custody.number, kind.Custody.drone);
  } else if ('CustodyShort' in kind) {
    const { number, held, slots, track } = kind.CustodyShort;
    const change = { tick, held, slots };
    const open = log.open.get(`custody:${number}`);
    if (open) {
      // Already below its slots: new words, and a fall from short to unheld re-annunciates (C5).
      const d = open.detail as CustodyDetail;
      if (held === 0 && d.changes[d.changes.length - 1].held > 0 && tick >= open.onset) open.worse.push(tick);
      d.changes.push(change);
      return;
    }
    const again = reopenable(log, 'custody', number, tick);
    if (again) {
      reopen(log, again, tick);
      (again.detail as CustodyDetail).changes.push(change);
    } else {
      const onset = tick + Math.round(ON_DELAY_S * log.hz);
      begin(log, { cause: 'custody', level: 'attention', number, track, drone: 0, start: tick, onset, detail: { kind: 'custody', changes: [change] } }, false);
    }
  } else if ('CustodyMet' in kind) {
    clear(log, `custody:${kind.CustodyMet.number}`, tick);
  } else if ('TrackStale' in kind) {
    const { number, track } = kind.TrackStale;
    const again = reopenable(log, 'stale', number, tick);
    if (again) reopen(log, again, tick);
    else begin(log, { cause: 'stale', level: 'attention', number, track, drone: 0, start: tick, onset: tick, detail: { kind: 'stale' } }, false);
  } else if ('TrackFresh' in kind) {
    clear(log, `stale:${kind.TrackFresh.number}`, tick);
  } else if ('ClearanceGuard' in kind) {
    begin(log, { cause: 'guard', level: 'attention', number: 0, track: null, drone: kind.ClearanceGuard.drone, start: tick, onset: tick, detail: { kind: 'guard' } }, true);
  } else if ('TrackDropped' in kind) {
    const { number, track, last_measured: last, neighbor } = kind.TrackDropped;
    end(log, number, tick);
    const base = { number, track, drone: 0, start: tick, onset: tick };
    if (neighbor === null) log.lost.push(begin(log, { ...base, cause: 'lost', level: 'alert', detail: { kind: 'lost', last, holder: log.holder.get(number) ?? null } }, true));
    else begin(log, { ...base, cause: 'duplicate', level: 'info', detail: { kind: 'duplicate', of: neighbor.number, distanceM: neighbor.distance_m } }, true);
  } else if ('TrackRenamed' in kind && kind.TrackRenamed.retired !== null) {
    end(log, kind.TrackRenamed.retired, tick);
  }
}

const cache: Grown<AlertLog> = { events: null, n: 0, value: newLog(10) };

/** The log as episodes (C4), grown as the log grows; a replaced log (a branch, a session) or another rate is read afresh. */
export function alertLog(events: SimEvent[], hz: number): AlertLog {
  if (cache.value.hz !== hz) cache.events = null;
  return grow(cache, events, () => newLog(hz), add);
}
```
then the reading at a tick:
```ts
/** An entry from outside the log (M2a's comms rows, S7), read at the same tick from the landed frame. */
export interface ExternalEntry {
  key: string;
  level: AlertLevel;
  onset: number;
  name: string;
  message: string;
  go: AlertGo | null;
  /** Its condition holds now (an attention row while its group is silent); false for a one-off. */
  holding: boolean;
}

export interface AlertEntry {
  key: string;
  /** What an acknowledgment names: `key#count`, so a reopened entry is unacknowledged again (ISA-18.2). */
  ackKey: string;
  level: AlertLevel;
  cause: AlertCause | 'external';
  /** When it became an entry: its time, which a click seeks to. */
  onset: number;
  name: string;
  message: string;
  go: AlertGo | null;
  /** Holding and unacknowledged, holding and acknowledged, returned to normal, or ended with its number. */
  state: 'active' | 'acknowledged' | 'cleared' | 'ended';
  /** When it cleared or ended; null while it holds. */
  at: number | null;
  /** How often it opened by the tick read: reopens and falls to unheld (`×2`). */
  count: number;
  /** In the badge: attention or alert, holding, unacknowledged. */
  counted: boolean;
}

export interface AlertView {
  /** Holding entries, and those cleared, ended or one-off within `KEEP_S`; newest first. */
  active: AlertEntry[];
  /** The rest, newest first. */
  earlier: AlertEntry[];
  /** The worst level among the counted entries: the bell's ink; null for none. */
  worst: AlertLevel | null;
  /** The counted entries: the bell's number. */
  count: number;
}

export interface AlertInput {
  log: AlertLog;
  /** The tick it is read at: the landed tick for the queue (notes §3.2), never a preview's. */
  tick: number;
  /** The run's last tick, where the run-complete entry opens. */
  duration: number;
  acks: ReadonlyMap<string, number>;
  /** A position in the operator's coordinates (`gridText` or `localText`). */
  place: (e: number, n: number) => string;
  extra?: readonly ExternalEntry[];
  /**
   * Under View as: tracks named by the identity their events carry (`ownName`), never by station number, and a likely
   * duplicate's second track by none (the Lenses constraint). The entries, their states and the count are the same.
   */
  own?: boolean;
}

const ONE_OFF: ReadonlySet<AlertCause> = new Set<AlertCause>(['guard', 'duplicate', 'complete']);

function completeEpisode(duration: number): Episode {
  const key = `complete:0:${duration}`;
  return { key, firstAck: `${key}#1`, cause: 'complete', level: 'info', number: 0, track: null, drone: 0, start: duration, onset: duration, spans: [[duration, duration]], worse: [], ended: null, void: false, detail: { kind: 'complete' } };
}

/** An entry's name: its track as the lens names it (`lensName`: by station number, under View as by its identity); a guard's drone; the run. */
function nameOf(ep: Episode, own: boolean): string {
  // Every episode of a track carries the identity its first event named; a guard's and the run's carry none.
  if (ep.track !== null) return lensName(own)(ep.track, ep.number);
  return ep.drone > 0 ? `D${ep.drone}` : 'Run';
}

function goOf(ep: Episode): AlertGo | null {
  const d = ep.detail;
  if (d.kind === 'lost') return { kind: 'point', e: d.last.e, n: d.last.n };
  if (d.kind === 'duplicate') return { kind: 'number', number: d.of };
  if (d.kind === 'guard') return { kind: 'drone', id: ep.drone };
  if (d.kind === 'complete') return null;
  return { kind: 'number', number: ep.number };
}

/**
 * A custody episode's current state by `until` (when it cleared or ended, else the tick read), and when that state began:
 * back through the changes of its span then while it stayed unheld, or stayed short (C5). The one duration rule (D8): the
 * entry's words (`unheld for 0:12`) and the Tracks list's row (`unheld 0:12`) both count from it. Null for any other cause.
 */
export function custodySince(ep: Episode, until: number): { since: number; held: number; slots: number } | null {
  const d = ep.detail;
  if (d.kind !== 'custody') return null;
  const changes = d.changes;
  let spanOn = ep.spans[0][0];
  for (const [on] of ep.spans) if (on <= until) spanOn = on;
  let i = changes.length - 1;
  while (i > 0 && changes[i].tick > until) i--;
  const now = changes[i];
  let since = now.tick;
  for (let j = i - 1; j >= 0 && changes[j].tick >= spanOn && (changes[j].held === 0) === (now.held === 0); j--) since = changes[j].tick;
  return { since, held: now.held, slots: now.slots };
}

/** The entry's second line (notes §4.1): what holds, and for how long by `until` (when it cleared or ended, else `tick`). */
function messageOf(ep: Episode, tick: number, until: number, hz: number, place: AlertInput['place'], own: boolean): string {
  const d = ep.detail;
  switch (d.kind) {
    case 'custody': {
      const { since, held, slots } = custodySince(ep, until)!;
      const span = ageClock((until - since) / hz);
      return held === 0 ? `unheld for ${span}` : `held by ${held} of ${slots} for ${span}`;
    }
    case 'stale': {
      const spanOn = ep.spans.filter(([on]) => on <= tick).at(-1)![0];
      return `not measured for ${ageClock(FRESH_S + (until - spanOn) / hz)}`;
    }
    case 'guard':
      return 'terrain clearance guard intervened';
    case 'lost':
      return `lost: no measurement for ${STALE_S} s · last measured ${place(d.last.e, d.last.n)} at ${formatClock(d.last.tick, hz)}${d.holder === null ? '' : ` · last held by D${d.holder}`}`;
    case 'duplicate':
      // The neighbor is known by its number alone: under View as no second track is named.
      return `dropped: likely duplicate of ${own ? 'another track' : numberName(d.of)}, ${Math.round(d.distanceM)} m away`;
    case 'complete':
      return 'the run is complete';
  }
}

/** The queue at `input.tick` (notes §3.2): every entry by then, its state, and the badge. Allocates; read at `FIGURE_HZ`. */
export function alertsAt(input: AlertInput): AlertView {
  const { log, tick, acks } = input;
  const own = input.own === true;
  const hz = log.hz;
  const keep = Math.round(KEEP_S * hz);
  const rows: { entry: AlertEntry; active: boolean }[] = [];
  const episodes = tick >= input.duration ? [...log.episodes, completeEpisode(input.duration)] : log.episodes;
  for (const ep of episodes) {
    if (ep.void || ep.onset > tick) continue;
    const spans = ep.spans.filter(([on]) => on <= tick);
    const count = spans.length + ep.worse.filter((w) => w <= tick).length;
    const ackKey = `${ep.key}#${count}`;
    const acked = acks.has(ackKey);
    let holding: boolean;
    let at: number | null = null;
    let ended = false;
    if (ep.cause === 'lost') {
      // A lost track holds until it is acknowledged (notes §3.2), then moves to Earlier.
      holding = !acked;
    } else if (ONE_OFF.has(ep.cause)) {
      holding = tick - ep.onset < keep;
      at = holding ? null : ep.onset + keep;
    } else {
      const off = spans[spans.length - 1][1];
      const endAt = ep.ended !== null && ep.ended <= tick ? ep.ended : null;
      at = endAt ?? (off !== null && off <= tick ? off : null);
      ended = endAt !== null;
      holding = at === null;
    }
    const active = holding || (!ONE_OFF.has(ep.cause) && ep.cause !== 'lost' && tick - at! < keep);
    const state = holding ? (acked ? 'acknowledged' : 'active') : ep.cause === 'lost' ? 'acknowledged' : ended ? 'ended' : 'cleared';
    const entry: AlertEntry = { key: ep.key, ackKey, level: ep.level, cause: ep.cause, onset: ep.onset, name: nameOf(ep, own), message: messageOf(ep, tick, at ?? tick, hz, input.place, own), go: goOf(ep), state, at, count, counted: holding && !acked && ep.level !== 'info' };
    rows.push({ entry, active });
  }
  for (const x of input.extra ?? []) {
    const acked = acks.has(x.key);
    const holding = x.holding || tick - x.onset < keep;
    const entry: AlertEntry = { ...x, ackKey: x.key, cause: 'external', state: holding ? (acked ? 'acknowledged' : 'active') : 'cleared', at: null, count: 1, counted: x.holding && !acked && x.level !== 'info' };
    rows.push({ entry, active: holding });
  }
  const newest = (a: AlertEntry, b: AlertEntry) => b.onset - a.onset || a.key.localeCompare(b.key);
  const active = rows.filter((r) => r.active).map((r) => r.entry).sort(newest);
  const earlier = rows.filter((r) => !r.active).map((r) => r.entry).sort(newest);
  const counted = active.filter((e) => e.counted);
  return { active, earlier, worst: counted.some((e) => e.level === 'alert') ? 'alert' : counted.length > 0 ? 'attention' : null, count: counted.length };
}
```
and the helpers the map, the lists and the toasts read:
```ts
/** Whether a span of `ep` covers `tick` while its number lives. Allocates nothing. */
function covers(ep: Episode, tick: number): boolean {
  if (ep.ended !== null && ep.ended <= tick) return false;
  for (let i = ep.spans.length - 1; i >= 0; i--) {
    const s = ep.spans[i];
    if (s[0] <= tick && (s[1] === null || s[1] > tick)) return true;
  }
  return false;
}

/** Number `number`'s custody episode holding at `tick`, an entry yet or not (the list's `unheld 0:05`); null for none. */
export function custodyAt(log: AlertLog, number: number, tick: number): Episode | null {
  const list = log.byNumber.get(number);
  for (let i = (list?.length ?? 0) - 1; i >= 0; i--) if (list![i].cause === 'custody' && covers(list![i], tick)) return list![i];
  return null;
}

/** Whether number `number`'s custody entry is open at `tick` (F44's short mark from 10 s; C5). Allocates nothing. */
export function custodyOpenAt(log: AlertLog, number: number, tick: number): boolean {
  const ep = custodyAt(log, number, tick);
  return ep !== null && !ep.void && ep.onset <= tick;
}

/**
 * Calls `put` for each lost mark at `tick` (ruling 4), newest first: a lost entry from its onset for `LOST_MARK_S`, until
 * acknowledged, at most `max` of them (the writer reserves `MAX_LOST_MARKS`, so the selection's and the hover's rings drawn
 * after them always fit). Allocates nothing.
 */
export function forEachLostMark(log: AlertLog, tick: number, acks: ReadonlyMap<string, number>, max: number, put: (ep: Episode) => void): void {
  const span = Math.round(LOST_MARK_S * log.hz);
  let n = 0;
  for (let i = log.lost.length - 1; i >= 0 && n < max; i--) {
    const ep = log.lost[i];
    if (ep.onset > tick) continue;
    if (tick - ep.onset >= span) break;
    if (acks.has(ep.firstAck)) continue;
    put(ep);
    n++;
  }
}

/** The lost entries playback crossed from `from` to `to` (from < onset ≤ to): what a red toast names (notes §3.2). */
export function lostCrossed(log: AlertLog, from: number, to: number): Episode[] {
  return log.lost.filter((ep) => ep.onset > from && ep.onset <= to);
}

/** The unacknowledged lost entries at `tick`: the Tracks list's lost rows (design §4.8). */
export function lostRows(log: AlertLog, tick: number, acks: ReadonlyMap<string, number>): Episode[] {
  return log.lost.filter((ep) => ep.onset <= tick && !acks.has(ep.firstAck));
}

let memo: { key: unknown[]; view: AlertView } | null = null;
/** No entries from outside the log: one array, so a caller without M2a's `extra` keeps the memo's identity check true. */
const NO_EXTRA: readonly ExternalEntry[] = [];

/**
 * The queue now: `alertsAt` at the landed tick (notes §3.2), in the operator's coordinates, memoized on what it reads, so
 * the bell, the rail and the panel share one reading per change. Never a store value: derived alert state stays out of it.
 * The operator's queue in every lens; under View as it names tracks by identity (`own`, the Lenses constraint).
 */
export function alertsNow(s: Pick<SkeinState, 'events' | 'landed' | 'acks' | 'coordFormat' | 'session' | 'lens'>, extra: readonly ExternalEntry[] = NO_EXTRA): AlertView {
  const key = [s.events, s.landed, s.acks, s.coordFormat, s.session, s.lens, extra];
  if (memo && memo.key.every((k, i) => k === key[i])) return memo.view;
  const session = s.session;
  const frame = session ? utmFrameOf(session.terrain.header) : null;
  const place = (e: number, n: number) => (frame ? gridText(e, n, frame, s.coordFormat) : localText(e, n));
  const view = session
    ? alertsAt({ log: alertLog(s.events, session.tickHz), tick: s.landed ?? 0, duration: session.durationTicks, acks: s.acks, place, extra, own: s.lens === 'view' })
    : { active: [], earlier: [], worst: null, count: 0 };
  memo = { key, view };
  return view;
}
```
(M2a's caller passes its `extra` array memoized on the landed frame, so the identity check holds.)

- [ ] **Step 3: The store, and the Tracks list's groups**

`store.ts`:
- `landedFrame: Frame | null` ("the latest frame that was not a seek's preview: the queue's frame; M2a's comms rows read it,
  S7"), null at the start and in `setSession`; `receiveFrame` sets it beside `landed`:
  `landedFrame: frame.stats.preview ? get().landedFrame : frame`.
- `acks: ReadonlyMap<string, number>` ("acknowledged entries, each `ackKey` with its onset tick: they survive seeks; a branch
  clears those whose onset lies after it, since a new future can make the same key mean another event"), `new Map()` at the
  start and in `setSession`;
- `ackAlert(ackKey: string, onset: number): void;` declared as a method:
  `ackAlert: (ackKey, onset) => { if (!get().acks.has(ackKey)) set({ acks: new Map(get().acks).set(ackKey, onset) }); }`;
- `resetEvents` also sets `acks: kept`, where
  `const kept = [...get().acks].some(([, onset]) => onset > tick) ? new Map([...get().acks].filter(([, onset]) => onset <= tick)) : get().acks;`
  (the same map when nothing goes, so a branch draws nothing for it).
`pace.ts` `QUIET_KEYS` gains `'landedFrame'` ("the queue's frame: it changes with `curr`, which is drawn").

`lists.ts`: `trackModel` gains `alerts: { log: AlertLog; acks: ReadonlyMap<string, number> }` after `declared`. Its group
rule (C5, C6) replaces R7's:
```ts
    const open = number > 0 && custodyOpenAt(alerts.log, number, tick);
    // Needs attention: an open entry, stale or below its slots for 10 s (F23); unheld under 10 s is Not yet held.
    const needs = stale || open;
    const isYoung = !isHeld && !needs;
    // Unheld since the state began, as the entry's words count it (`custodySince`, the one duration rule; D8).
    const ep = number > 0 ? custodyAt(alerts.log, number, tick) : null;
    const since = ep ? custodySince(ep, tick)!.since : tick;
    const status =
      !isHeld ? `unheld ${ageClock((tick - since) / hz)}`
      : stale ? `stale ${ageClock(age)}`
      : short ? `${custody.length} of ${slots} · ${drones(custody)}`
      : custody.length === 0 ? `handing over · ${drones(holders.handover)}`
      : `held · ${drones(custody)}`;
```
and the row goes to `(needs ? attention : isYoung ? young : kept)`, the function's existing arrays. The row's icon carries
the triangle the map draws, the short rule's included (the map's own rule, so a short track's row and its symbol agree):
`const icon = { cell: trackCell({ held: isHeld, high, mark: needsMark(isHeld, stale, open) }), ink: age };`, computed
after `open` in the operator's lenses; the View-as branch keeps Task 3's `needsMark(isHeld, isStale(age), false)` (its
frame numbers nothing, so no entry is open there). In Picture and Truth, after the tracks, the unacknowledged
losses join Needs attention:
```ts
  for (const ep of lens === 'view' ? [] : lostRows(alerts.log, tick, alerts.acks)) {
    const d = ep.detail as { kind: 'lost'; last: { e: number; n: number } };
    attention.push({ key: `lost:${ep.number}:${ep.onset}`, select: null, go: { kind: 'point', e: d.last.e, n: d.last.n }, icon: { cell: LOST, ink: 'alert' }, name: numberName(ep.number), mono: true, status: `lost ${ageClock((tick - ep.onset) / hz)}`, attention: true, aside: '', truth: null, number: ep.number, ids: [] });
  }
```
(`const LOST = cellOf('lost')`; `RowIcon`'s ink gains `'alert'`.) `ATTENTION_S` and the `born` reading go.
`ListPanel.tsx`'s `ListStore` gains `'acks'`, and `modelOf` passes
`{ log: alertLog(s.events, session.tickHz), acks: s.acks }` (`ListSession` gains `durationTicks` only if a later task needs
it). The list's resample key (SYNC B7, landed: `` `${drawnKey}|${landedKey}` ``, `ListPanel.tsx:115`) gains the
acknowledgments, so an acknowledged loss leaves its row at once rather than at the next 1 Hz read:
`useSampled(read, LIST_HZ, sameJson, `${drawnKey}|${landedKey}|${acks.size}`)` with `const acks = useStore((s) => s.acks);`
(`acks` only grows between branches, and a branch replaces the log, which the landed tick follows). `SymbolGlyph.tsx`'s
named inks gain `'alert'` (class `glyph alert`), and `app.css` `.glyph.alert { color: var(--alert); }`.

Every caller of `trackModel` passes its alerts; a test with no events passes `{ log: alertLog([], 10), acks: new Map() }`.
`trackState.test.ts`'s five-readers test (Task 2) does so, and its rows read `['stale 0:10', 'stale 0:12', 'unheld 0:00']`:
with no event in its log, T039 is unheld under 10 s, so Not yet held, below Needs attention. `trackCard.test.ts`'s
handover case (`:156`, SYNC B1) passes `{ log: alertLog(log, 10), acks: new Map() }` (importing `alertLog` from
`./alerts`), its own log: no `CustodyShort` in it, so no entry opens, and its expectation stands as written, T010 in
Held as `handing over · D11` with the card's glyph cell.

`viewLens.test.ts`, the lists' boundary (its `lists()` helper's store gains `acks: new Map()`). Its log already carries a
poisoned `TrackDropped` (number 778 at tick 94, `neighbor: null` since Task 1), so in Picture the Tracks list now holds a
lost row, and under View as it must not:
- the View-as case adds `expect(JSON.stringify(tracks)).not.toMatch(/"status":"lost /);` beside its regex, which already
  forbids `778` and any `T###`;
- the Picture positive control adds `expect(text).toMatch(/"name":"T778","mono":true,"status":"lost 0:00"/);` (tick 100,
  6 ticks after the drop: `ageClock(0.6)` is `0:00`), so the View-as check is not vacuous;
- the Picture poison case also passes the alert log; its rows are unchanged with the vehicle truth poisoned (the queue
  reads the log alone, station knowledge and the guards the log carries).

`smoke.spec.ts`, the lists test (`@heavy`), compares the HUD's held count with the rows not unheld:
`statuses.filter((t) => t !== 'unheld')` (`:3372`) becomes `statuses.filter((t) => !/^(unheld|lost)\b/.test(t))`,
since an unheld row now reads `unheld 0:12` and an unacknowledged loss sits in Needs attention as `lost 0:05`.

Run: `cd web && npm run lint && npm run typecheck && npm test`, then
`npm run build && npx playwright test e2e/smoke.spec.ts -g "lists and instruments"`.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/alerts.ts web/src/ui/alerts.test.ts web/src/state/store.ts web/src/state/store.test.ts web/src/scene/pace.ts web/src/scene/pace.test.ts web/src/scene/viewLens.test.ts web/src/scene/trackState.test.ts web/src/ui/lists.ts web/src/ui/lists.test.ts web/src/ui/ListPanel.tsx web/src/ui/SymbolGlyph.tsx web/src/ui/trackNames.ts web/src/ui/trackNames.test.ts web/src/ui/timelineMath.ts web/src/ui/trackCard.test.ts web/src/ui/app.css web/e2e/smoke.spec.ts
git commit -m "feat(web): the alert derivation, a pure function of the log read at the landed tick: the on-delay, one custody entry through short and unheld, reopen counts, ISA acknowledgment states; Needs attention lists the open entries and the losses"
```

---

### Task 7: Alerts on screen: the queue, the bell and the rail

Design §4.9, notes §4.1, ruling 6. The Alerts panel in the list slot: Active (newest first) and Earlier, 44 px two-line
rows (severity icon, name, the time that seeks there, Go to, Acknowledge; the message beneath); the strip's bell in the
worst unacknowledged level's token with the count; the rail's Alerts button with the same badge; `N`. Severity is shape and
token together (square, triangle, ring), on the icon only; words stay in text ink, muted once acknowledged or cleared. The
card's slot code (`Panel.tsx`) learns the new panels, and the focus never falls to the page (design §10.1's as-built
rule): an acknowledged row keeps its focus, a row that moves between Active and Earlier takes it with it. Under View as the
queue stays and names tracks by identity (Task 6), and every Go to returns to the operator picture first (the Lenses
constraint).

**Files:**
- Create: `web/src/ui/{AlertsPanel.tsx,SlotPanel.tsx,goTo.ts,goTo.test.ts}`.
- Modify: `web/src/ui/{icons.tsx,Hud.tsx,ToolRail.tsx,keys.ts,keys.test.ts,lists.ts,ListPanel.tsx,Panel.tsx,Panel.test.ts,
  layout.ts,layout.test.ts,app.css}`, `web/src/App.tsx`, `web/src/state/store.ts`, `web/src/scene/{pace.ts,pace.test.ts}`,
  `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `alertsNow`, `AlertEntry`, `AlertGo` (Task 6); `dtg`, the store's `epochMs` (Task 5); `flyTo`; `moveFocusIn`;
  `useSampled`, `shallowEqual`; `FIGURE_HZ`, `PULSE_MS`; `formatClock`; `CenterOnIcon`; `FRAME.compactBelowPx` (through Step 2's `compactNow`); `TITLES`
  (`ListPanel.tsx`); `Panel.tsx`'s `handBack` and the B7 focus rescue beside it (SYNC B7); `keys.ts`'s private
  `cardInSlot()` (`:58–60`), which moves to `layout.ts`; `ToolRail.tsx`'s hook-bound `open`, which `togglePanel` replaces.
- Produces: `AlertIcon`, `AttentionIcon`, `InfoIcon` (each `{ hollow?: boolean }`), `BellIcon`, `AckIcon` (S7);
  `SlotPanel` (`ListPanel | 'alerts'`; Tasks 9 and 13 add `'orders'` and `'layers'`) and `isListPanel(p)` in `lists.ts`;
  `TITLES: Record<SlotPanel, string>`; `railButtonOf(p)`; `openPanel(p)` (opens, idempotent) and `togglePanel(p)` (the
  rail's buttons and the panel keys) in `ToolRail.tsx`, each rail button's `data-panel`; `compactNow()` and
  `cardInSlot(selection)`, the one card-in-slot rule, in `layout.ts`; `useAlertBadge()` in `AlertsPanel.tsx`;
  `goTo(go: AlertGo)`; the store's `alertFocus` (quiet) and `focusAlert(key)`.

- [ ] **Step 1: Write the failing tests**

Create `web/src/ui/goTo.test.ts`:
```ts
import { beforeEach, expect, test, vi } from 'vitest';
import { useStore } from '../state/store';
import { goTo } from './goTo';

vi.mock('../scene/CameraRig', () => ({ flyTo: vi.fn() }));

beforeEach(() => useStore.setState({ curr: frameWith([{ origin: 12, seq: 3, number: 39 }]), selection: null, lens: 'picture', toast: null }));

test("an entry's Go to selects a track by its station number and centers on it; a number no longer in the picture says so", async () => {
  const { flyTo } = await import('../scene/CameraRig');
  goTo({ kind: 'number', number: 39 });
  expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 12, seq: 3 });
  expect(flyTo).toHaveBeenLastCalledWith({ kind: 'selection' });
  goTo({ kind: 'number', number: 41 });
  expect(useStore.getState().toast).toBe('T041 is no longer in the picture');
  goTo({ kind: 'point', e: 1270, n: 645 });
  expect(flyTo).toHaveBeenLastCalledWith({ kind: 'point', e: 1270, n: 645 });
});

test('from View as, every Go to returns to the operator picture first, before it moves the camera or names anything (the Lenses constraint)', async () => {
  const { flyTo } = await import('../scene/CameraRig');
  // A track by its number; a point (a lost track's last measurement), a box (an area order), a guard's drone; a number gone.
  const goes = [
    { kind: 'number', number: 39 },
    { kind: 'point', e: 1270, n: 645 },
    { kind: 'box', e0: 0, n0: 0, e1: 10, n1: 20 },
    { kind: 'drone', id: 4 },
    { kind: 'number', number: 41 },
  ] as const;
  for (const go of goes) {
    useStore.setState({ lens: 'view', viewDrone: 4, selection: { kind: 'drone', id: 4 } });
    // The lens is the operator's by the time the camera is asked to move.
    vi.mocked(flyTo).mockImplementationOnce(() => expect(useStore.getState().lens).toBe('picture'));
    goTo(go);
    expect(useStore.getState().lens, go.kind).toBe('picture');
  }
  // The last, a number no longer in the picture, says so in the operator's names: the lens switched first.
  expect(useStore.getState().toast).toBe('T041 is no longer in the picture');
});
```
(`frameWith` builds a `Frame` whose track layer holds those rows, as `store.test.ts` builds frames.) `Panel.test.ts`:
```ts
test('every slot panel has a title, and its rail button is found by data-panel, never by its label (the Alerts button reads "Alerts: 2 active")', () => {
  expect(Object.keys(TITLES).sort()).toEqual(['alerts', 'areas', 'drones', 'tracks']);
  expect(railButtonOf('alerts')).toBe('.tool-rail button[data-panel="alerts"]');
});
```
`keys.test.ts`: `n` is bound once, to the Alerts panel, and `KEY_PLAN` no longer names it; and (importing `openPanel` and
`togglePanel` from `./ToolRail`; with no window here, no card is in the slot):
```ts
test('the rail and N toggle a panel; the bell, an entry and the jumps open it and never collapse it (P38)', () => {
  useStore.setState({ listPanel: 'tracks', listQuery: '', selection: null });
  onTestFinished(() => useStore.setState({ listPanel: 'tracks', listQuery: '' }));
  openPanel('alerts');
  openPanel('alerts');
  expect(useStore.getState().listPanel).toBe('alerts');
  press('n');
  expect(useStore.getState().listPanel).toBeNull();
  press('n');
  togglePanel('tracks');
  expect(useStore.getState().listPanel).toBe('tracks');
  // Opening the panel that is open keeps its search: `setListPanel` would clear it.
  useStore.setState({ listQuery: 'T03' });
  openPanel('tracks');
  expect(useStore.getState().listQuery).toBe('T03');
});
```
`layout.test.ts` (importing `vi` and `onTestFinished` from vitest, `cardInSlot` and `compactNow` from `./layout`):
```ts
test('a card stands in the list slot below 1500 px while something is selected, and nowhere without a window (F3; one rule)', () => {
  expect([compactNow(), cardInSlot({ kind: 'drone', id: 1 })]).toEqual([false, false]);
  onTestFinished(() => vi.unstubAllGlobals());
  vi.stubGlobal('window', { innerWidth: 1366 });
  expect([compactNow(), cardInSlot({ kind: 'drone', id: 1 }), cardInSlot(null)]).toEqual([true, true, false]);
  vi.stubGlobal('window', { innerWidth: 1600 });
  expect(cardInSlot({ kind: 'drone', id: 1 })).toBe(false);
});
```
`pace.test.ts`: the quiet values gain `alertFocus: 'lost:41:400'`.

Run: `cd web && npm test -- goTo keys pace Panel layout`
Expected: FAIL.

- [ ] **Step 2: Implement**

`icons.tsx` (16 px grid, 1.5 px strokes, `currentColor`; ruling 6: 10 px shapes):
```tsx
/** The Alert level (design §4.9; ruling 6): a square, filled; hollow once acknowledged. A dropped track's, and nothing else's. */
export function AlertIcon({ hollow = false }: { hollow?: boolean }) {
  return (
    <svg className="icon severity alert" width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="3" width="10" height="10" fill={hollow ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth={LINE_PX.icon} />
    </svg>
  );
}

/** The Attention level: a triangle, apex up, the map's own mark; hollow once acknowledged (ruling 6: the diamond leaves the system). */
export function AttentionIcon({ hollow = false }: { hollow?: boolean }) {
  return (
    <svg className="icon severity attention" width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 3 13 12H3z" fill={hollow ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth={LINE_PX.icon} strokeLinejoin="round" />
    </svg>
  );
}

/** The Info level: a ring, in the muted ink. A log, never counted. */
export function InfoIcon(_: { hollow?: boolean }) {
  return (
    <svg className="icon severity info" width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="4.25" fill="none" stroke="currentColor" strokeWidth={LINE_PX.icon} />
    </svg>
  );
}

/** Alerts: a bell (design §4.12). */
export const BellIcon = stroked(<><path d="M4 11.5V7.5a4 4 0 0 1 8 0v4l1 1H3z" /><path d="M6.75 14h2.5" /></>);
/** Acknowledge: a check. */
export const AckIcon = stroked(<path d="m3.5 8.5 3 3 6-7" />);
```
`app.css`: `.severity.alert { color: var(--alert); } .severity.attention { color: var(--attention); } .severity.info { color: var(--muted); }`.

`lists.ts`: `export type SlotPanel = ListPanel | 'alerts';` and
`export function isListPanel(p: SlotPanel): p is ListPanel { return p === 'tracks' || p === 'drones' || p === 'areas'; }`.
`store.ts`: `listPanel: SlotPanel | null`, `setListPanel(listPanel: SlotPanel | null)`; and
- `alertFocus: string | null` ("the entry the Alerts panel brings into view and focuses: a click on a lost mark, a jump to a
  drop (C7, C16); the panel clears it"), null at the start and in `setSession`;
- `focusAlert(key: string | null): void;`, a card in the slot giving way first below 1500 px (the one rule, `cardInSlot`):
  ```ts
  focusAlert: (alertFocus) => {
    if (alertFocus !== null && cardInSlot(get().selection)) get().select(null);
    set(alertFocus === null ? { alertFocus } : { alertFocus, listPanel: 'alerts' });
  },
  ```
`layout.ts` gains the card-in-slot rule, moved from `keys.ts` (`:58–60`, private there) so the keys, the rail and the store
read one copy; it takes the selection, so `layout.ts` imports no store (`store.ts` imports it):
```ts
/** The laptop's layout now, for code outside React (F3): false where no window is, as in the unit tests. */
export function compactNow(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < FRAME.compactBelowPx;
}

/**
 * Whether a card stands in the list slot now, where the list would be (below 1500 px, F3): the list is hidden. The one
 * rule: `keys.ts` (Esc and `/`), `openPanel` and `togglePanel` (`ToolRail.tsx`) and the store's `focusAlert` read it.
 */
export function cardInSlot(selection: Selection | null): boolean {
  return selection !== null && compactNow();
}
```
(`import type { Selection } from '../state/store'`: a type, so no import at run time.) `keys.ts`'s private `cardInSlot`
goes; its two callers, Esc's and `focusListSearch`'s, read `cardInSlot(s.selection)`, and its import from `./layout`
becomes `{ cardInSlot }` (it read `FRAME` for that rule alone).
`pace.ts` `QUIET_KEYS` gains `'alertFocus'`. Every reader of `listPanel` that needs a list takes `isListPanel` first:
`keys.ts`'s `focusListSearch` (`/` opens Tracks when the open panel is no list), and `App.tsx`'s slot (below). The card's
own ↑ ↓ stepping needs no change: `Panel` steps through `cardList(selection.kind)`, never through the open panel.

The card's slot code (`Panel.tsx`, `ListPanel.tsx`), which every new panel touches:
- `ListPanel.tsx`: `export const TITLES: Record<SlotPanel, string> = { tracks: 'Tracks', drones: 'Drones', areas: 'Areas', alerts: 'Alerts' };`
  (Task 9 adds `orders: 'Orders'`, Task 13 `layers: 'Layers'`, each updating `Panel.test.ts`'s expected keys; `PLACEHOLDERS`
  stays `Record<ListPanel, string>`), and
  ```ts
  /** The rail's button for panel `p` (`ToolRail`'s `data-panel`): never by its label, which a badge changes (`Alerts: 2 active`). */
  export function railButtonOf(p: SlotPanel): string {
    return `.tool-rail button[data-panel="${p}"]`;
  }
  ```
- `Panel.tsx`: `handBack(key: string, listPanel: SlotPanel | null)` finds the rail's button with
  `document.querySelector<HTMLElement>(railButtonOf(listPanel ?? 'tracks'))`; `TITLES[listPanel ?? 'tracks']` types as
  it is. The back control's words follow (`Back to Alerts`). Everything else in `Panel.tsx` stays: the heading's focus on
  a selection at the laptop, the `aria-describedby` caption on every card `h2` (M1.5b Task 7), and SYNC B7's `focusout`
  rescue to the `h2`, which lands before this task: re-read `Panel.tsx` after M1.5b merges and edit beside it.

Create `web/src/ui/goTo.ts`:
```ts
import { flyTo } from '../scene/CameraRig';
import { useStore } from '../state/store';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import type { AlertGo } from './alerts';
import { numberName } from './trackNames';

/**
 * An entry's or an order card's Go to (design §4.9, §4.10): a point or a box is framed; a drone is selected and centered on;
 * a track is found by its station number in the engine frame (the operator's, in every lens), selected and centered on.
 * Every one names or shows station knowledge, so under View as it returns to the operator picture first, whatever it goes
 * to, as the custody figure's click does (the Lenses constraint): a View-as camera never flies to a station-known place.
 * A number no longer in the picture says so in a neutral notice, in the operator's names.
 */
export function goTo(go: AlertGo): void {
  const s = useStore.getState();
  if (s.lens === 'view') s.setLens('picture');
  if (go.kind === 'point' || go.kind === 'box') {
    flyTo(go);
    return;
  }
  if (go.kind === 'drone') {
    s.select({ kind: 'drone', id: go.id });
    flyTo({ kind: 'selection' });
    return;
  }
  const t = s.curr?.tracks;
  let row = -1;
  for (let o = 0; t && o + TRACK_STRIDE <= t.length; o += TRACK_STRIDE) if (t[o + TRACK.number] === go.number) row = o;
  if (!t || row < 0) {
    s.showToast(`${numberName(go.number)} is no longer in the picture`);
    return;
  }
  s.select({ kind: 'track', origin: t[row + TRACK.origin], seq: t[row + TRACK.seq] });
  flyTo({ kind: 'selection' });
}
```
Create `web/src/ui/AlertsPanel.tsx`:
```tsx
import { type CSSProperties, type FocusEvent, useEffect, useLayoutEffect, useRef } from 'react';
import { useStore } from '../state/store';
import { type AlertEntry, type AlertLevel, alertsNow } from './alerts';
import { dtg } from './dtg';
import { formatClock } from './format';
import { goTo } from './goTo';
import { AckIcon, AlertIcon, AttentionIcon, CenterOnIcon, InfoIcon } from './icons';
import { moveFocusIn } from './ListPanel';
import { FIGURE_HZ, PULSE_MS } from './rates';
import { shallowEqual, useSampled } from './useSampled';

const SEVERITY: Record<AlertLevel, typeof AlertIcon> = { alert: AlertIcon, attention: AttentionIcon, info: InfoIcon };
const LEVEL_WORD: Record<AlertLevel, string> = { alert: 'Alert', attention: 'Needs attention', info: 'Info' };
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The queue now, as the panel, the bell and the rail read it (`alertsNow`: one memoized reading per change). */
const read = () => alertsNow(useStore.getState());

/**
 * The bell's and the rail's badge (design §4.3, §4.9; ruling 6): the counted entries and the worst level, sampled at
 * `FIGURE_HZ` and read again at once on an acknowledgment. One hook, so the two never disagree. It carries no name, so no
 * lens changes it.
 */
export function useAlertBadge(): { count: number; worst: AlertLevel | null } {
  const acks = useStore((s) => s.acks);
  return useSampled(
    () => {
      const v = read();
      return { count: v.count, worst: v.worst };
    },
    FIGURE_HZ,
    shallowEqual,
    acks,
  );
}

/** A seek to an entry's time (design §4.9: "its time seeks there"): paused, as a jump to an event is (F34). */
function seekTo(tick: number): void {
  const s = useStore.getState();
  s.pause();
  void s.seek(tick);
}

/**
 * The Alerts panel (design §4.9; notes §4.1; ruling 6): Active, newest first (holding entries, and those cleared or ended in
 * the last minute), then Earlier. The queue is the operator's in every lens, read at the landed tick and sampled at
 * `FIGURE_HZ` (F37); under View as its rows name tracks by identity (the Lenses constraint). An entry's time seeks there; Go
 * to selects or frames what it names; Acknowledge dims it and lowers the count, never deletes it. A row's icon carries its
 * level by shape and token; its words stay in the text ink. A row new since the panel opened pulses once (C8). The focus
 * never falls to the page (design §10.1): a row that moves between Active and Earlier is mounted again there, and the
 * control that had the focus takes it back; a row gone hands it to the panel's heading.
 */
export function AlertsPanel() {
  const acks = useStore((s) => s.acks);
  const lens = useStore((s) => s.lens);
  const focusKey = useStore((s) => s.alertFocus);
  const hz = useStore((s) => s.session?.tickHz ?? 10);
  const epochMs = useStore((s) => s.epochMs);
  const view = useSampled(read, FIGURE_HZ, sameJson, `${acks.size}:${lens}`);
  const body = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  // The rows seen since the panel opened: a key not among them is new, and pulses once (rule 8; C8).
  const seen = useRef<Set<string> | null>(null);
  const fresh = new Set<string>();
  for (const e of view.active) if (seen.current !== null && !seen.current.has(e.key)) fresh.add(e.key);
  useEffect(() => {
    seen.current = new Set([...view.active, ...view.earlier].map((e) => e.key));
  }, [view]);
  // The control that had the focus in the list: its row's key and its role.
  const focused = useRef<{ key: string; role: string } | null>(null);
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    const row = t.closest<HTMLElement>('[data-key]');
    focused.current = row ? { key: row.dataset.key!, role: t.dataset.role ?? '' } : null;
  };
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    // Moved elsewhere on purpose: forgotten. A control removed under the focus blurs with no related target: kept.
    if (e.relatedTarget !== null && !body.current?.contains(e.relatedTarget as Node)) focused.current = null;
  };
  useLayoutEffect(() => {
    const f = focused.current;
    if (f === null || (document.activeElement !== null && document.activeElement !== document.body)) return;
    const row = body.current?.querySelector<HTMLElement>(`[data-key="${f.key}"]`);
    (row?.querySelector<HTMLElement>(`[data-role="${f.role}"]`) ?? head.current)?.focus();
  }, [view]);
  // A lost mark clicked or a drop jumped to (C7, C16): its row in view and focused, then the request cleared.
  useEffect(() => {
    if (focusKey === null) return;
    const row = body.current?.querySelector<HTMLElement>(`[data-key="${focusKey}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    row.querySelector<HTMLElement>('.alert-time')?.focus();
    useStore.getState().focusAlert(null);
  }, [focusKey, view]);
  const empty = view.active.length + view.earlier.length === 0;
  return (
    <section className="list-slot alerts-panel" data-testid="alerts-panel" aria-label="Alerts" style={{ '--pulse': `${PULSE_MS}ms` } as CSSProperties}>
      <div className="list-head">
        <h2 ref={head} tabIndex={-1}>
          Alerts
        </h2>
        <span data-testid="alerts-count" title="Active and unacknowledged">
          {view.count}
        </span>
      </div>
      <div ref={body} className="list-body" onFocus={onFocus} onBlur={onBlur} onKeyDown={(e) => moveFocusIn(e.currentTarget, '.alert-time', e)}>
        {empty && <p className="list-note">Nothing flagged</p>}
        {(['active', 'earlier'] as const).map((part) =>
          view[part].length === 0 ? null : (
            <div key={part} className="list-group" role="group" aria-labelledby={`alerts-${part}`}>
              <h3 id={`alerts-${part}`}>
                {part === 'active' ? 'Active' : 'Earlier'} <span>{view[part].length}</span>
              </h3>
              <ul className="alert-rows">
                {view[part].map((e) => (
                  <AlertRow key={e.key} e={e} hz={hz} epochMs={epochMs} onset={fresh.has(e.key)} />
                ))}
              </ul>
            </div>
          ),
        )}
      </div>
    </section>
  );
}

function AlertRow({ e, hz, epochMs, onset }: { e: AlertEntry; hz: number; epochMs: number; onset: boolean }) {
  const Icon = SEVERITY[e.level];
  const quiet = e.state !== 'active';
  const ackable = e.state === 'active';
  return (
    <li className={`alert-row ${e.state}${onset ? ' onset' : ''}`} data-testid="alert-row" data-key={e.key} data-level={e.level} data-state={e.state}>
      <div className="line1">
        <span className="severity-slot" title={LEVEL_WORD[e.level]}>
          <Icon hollow={e.state === 'acknowledged'} />
          <span className="visually-hidden">{LEVEL_WORD[e.level]}</span>
        </span>
        <span className="alert-name mono">{e.name}</span>
        {/* T+ on the row; the full DTG on the time's tooltip (ruling 5). */}
        <button type="button" className="alert-time mono quiet" data-role="time" title={`Go to this time · ${dtg(epochMs, e.onset, hz)}`} onClick={() => seekTo(e.onset)}>
          {formatClock(e.onset, hz)}
        </button>
        {e.count > 1 && <span className="chip neutral">×{e.count}</span>}
        {e.at !== null && <span className="chip neutral">{`${e.state === 'ended' ? 'ENDED' : 'CLEARED'} ${formatClock(e.at, hz)}`}</span>}
        <span className="spacer" />
        <button type="button" className="icon-button quiet" data-role="go" aria-label={`Go to ${e.name}`} title="Go to" disabled={e.go === null} onClick={() => e.go && goTo(e.go)}>
          <CenterOnIcon />
        </button>
        {/* Acknowledged, it stays in the tab order (aria-disabled, as M1.5b's Prev and Next): the focus never drops. */}
        <button
          type="button"
          className="icon-button quiet"
          data-role="ack"
          aria-label={`Acknowledge ${e.name}`}
          title={ackable ? 'Acknowledge' : 'Acknowledged'}
          aria-disabled={!ackable}
          onClick={() => ackable && useStore.getState().ackAlert(e.ackKey)}
        >
          <AckIcon />
        </button>
      </div>
      <div className={quiet ? 'line2 muted' : 'line2'} title={e.message}>
        {e.message}
      </div>
    </li>
  );
}
```
`app.css`: `.alert-row` 44 px,
two lines (24 px and 18 px, 12 px side padding), hover `--panel-raised`; `.alert-row .line2` 13 px, truncating with an
ellipsis; `.alert-row .muted, .alert-row.cleared .alert-name, .alert-row.ended .alert-name` in `--muted` (6.29:1 on the
raised ground, ruling 7); `.alert-row .icon-button` 28 px, `[aria-disabled='true']` in `--muted` with the default cursor;
`.alert-row.onset { animation: onset var(--pulse) ease-out; }` with `@keyframes onset { from { background-color:
var(--panel-raised); } to { background-color: transparent; } }` (one pulse, no blink; `--pulse` is set inline on the
panel from `PULSE_MS`, as `Hud.tsx` sets it on the custody figure; `@media (prefers-reduced-motion: reduce)` none; C8).
`.alerts-panel h2:focus-visible` takes the focus ring. The panel's list rule (`.list-body`, `.list-group h3` sticky) is
the lists' own.

Create `web/src/ui/SlotPanel.tsx`:
```tsx
import { AlertsPanel } from './AlertsPanel';
import { ListSlot } from './ListPanel';
import { type SlotPanel as Panel, isListPanel } from './lists';

/** The list slot's panel (design §3.1): a list (Tracks, Drones, Areas), or Alerts; Orders and Layers join it (Tasks 9, 13). */
export function SlotPanel({ panel }: { panel: Panel }) {
  if (isListPanel(panel)) return <ListSlot panel={panel} />;
  return <AlertsPanel />;
}
```
`App.tsx` renders `{listPanel !== null && layout.card !== 'slot' && <SlotPanel key={listPanel} panel={listPanel} />}` where
it rendered `ListSlot`.

`ToolRail.tsx`: the rail reads Tracks, Drones, Areas, a rule, Alerts, a rule, Draw (Task 9 adds Orders after Alerts, and
Task 13 Layers after Draw). Every panel button carries `data-panel={p}` (`railButtonOf`). The hook-bound `open` becomes two
exported functions that read the store directly, with the one card-in-slot rule (`cardInSlot`), so the keys, the bell, an
entry's focus request and Task 10's jumps share them: a press toggles, a request opens.
```ts
/**
 * Open panel `p` in the list slot (design §3.1) and keep it open: a second call changes nothing, its search included, so the
 * bell and Task 10's jumps never collapse the slot. At the laptop's size a card in the slot hides the list, so the card
 * closes first (F3). Outside React.
 */
export function openPanel(p: SlotPanel): void {
  const s = useStore.getState();
  if (cardInSlot(s.selection)) s.select(null);
  if (s.listPanel !== p) s.setListPanel(p);
}

/**
 * A rail button's press and a panel key (`N`; Task 9's `O`, Task 13's `L`): open panel `p`, or collapse the slot when it
 * is open and shown. At the laptop's size a card in the slot hides the list, so the card closes and the panel opens (F3):
 * the rail's behavior as M1.5b built it.
 */
export function togglePanel(p: SlotPanel): void {
  const s = useStore.getState();
  if (cardInSlot(s.selection)) {
    s.select(null);
    s.setListPanel(p);
  } else s.setListPanel(s.listPanel === p ? null : p);
}
```
The rail's own buttons call `togglePanel`; `useCompact()` stays for `aria-pressed`. The Alerts button:
```tsx
      <button type="button" className="rail-button" data-panel="alerts" aria-label={`Alerts: ${badge.count} active`} title="Alerts (N)" aria-pressed={listPanel === 'alerts' && !cardTakesSlot} onClick={() => togglePanel('alerts')}>
        <BellIcon size={20} />
        {badge.count > 0 && (
          <span className="rail-badge" data-testid="rail-alerts">
            {badge.worst === 'alert' ? <AlertIcon /> : <AttentionIcon />}
            <span className="mono">{badge.count}</span>
          </span>
        )}
      </button>
```
with `const badge = useAlertBadge();` (`AlertsPanel.tsx`, the bell's hook too). The rail's local `cardInSlot` constant
(`useCompact() && selected`, for `aria-pressed`) is the hook form of the same rule: it stays, renamed `cardTakesSlot` so it
does not shadow the imported `cardInSlot`, and every button's `aria-pressed` reads it (`listPanel === p && !cardTakesSlot`).

`Hud.tsx`, the bell, where the comment reserved it (S10):
```tsx
/** The strip's bell (design §4.3; ruling 6): the worst unacknowledged level's token and the count; a click opens Alerts (`N` toggles it). */
function Bell() {
  const v = useAlertBadge();
  const label = v.count === 0 ? 'Alerts: nothing flagged' : `Alerts: ${v.count} active, the worst ${v.worst === 'alert' ? 'a lost track' : 'needing attention'}`;
  // One pulse when the count rises (rule 8; C8): CSS, so no canvas frame; none under reduced motion.
  const [pulse, setPulse] = useState(0);
  const last = useRef(v.count);
  useEffect(() => {
    if (v.count > last.current) setPulse((n) => n + 1);
    last.current = v.count;
  }, [v.count]);
  return (
    <button type="button" className={`bell ${v.worst ?? 'none'}`} data-testid="bell" aria-label={label} title={`${label} (N)`} onClick={() => openPanel('alerts')} style={{ '--pulse': `${PULSE_MS}ms` } as CSSProperties}>
      <span key={pulse} className={pulse > 0 ? 'onset' : undefined}>
        <BellIcon />
      </span>
      {v.count > 0 && <span className="count mono">{v.count}</span>}
    </button>
  );
}
```
`app.css`: `.bell.alert .icon { color: var(--alert); } .bell.attention .icon { color: var(--attention); } .bell.none .icon { color: var(--muted); }`,
the count Mono 12 tabular in the text ink; `.bell .onset { animation: onset var(--pulse) ease-out; }` reuses the rows'
keyframes, its duration from the `--pulse` the bell sets inline (`PULSE_MS`, as the custody figure's), none under reduced
motion.

`keys.ts`: `{ key: 'n', label: 'The Alerts panel', run: () => togglePanel('alerts') }`, and `KEY_PLAN` drops `n`.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The alerts smoke test (the new page load)**

```ts
test('alerts: a seek to a lost track shows its entry and the bell, and no toast; acknowledging dims it, keeps the focus and lowers the count; a seek before it hides it and after it shows it acknowledged; a branch before it clears the acknowledgment (design §4.9; notes §3.2; Review Focus 1)', async ({ page }) => {
  // (est.) 22 s here: the load, six seeks and an input. Task 8 extends it. Re-timed from the slowest of three runs.
  test.setTimeout(onCi(ciTimeout(22_000)));
  const poll = { timeout: 20_000 };
  // 1600 px: a selected drone's card docks at the right and leaves the Alerts panel in the slot (Task 8's View-as pass).
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0&epoch=2026-09-30T13:59:50Z');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // The app plays at session start and a seek does not pause: paused, the seeks below settle and stay still.
  await page.evaluate(() => window.__skeinStore.getState().pause());
  await page.evaluate(() => window.__skeinStore.getState().seek(6000));
  await framesSettled(page);
  const lost = await page.evaluate(() => {
    for (const e of window.__skeinStore.getState().events) {
      type Drop = { number: number; track: { origin: number; seq: number }; last_measured: { e: number; n: number }; neighbor: unknown };
      const k = e.kind as { TrackDropped?: Drop };
      const d = k.TrackDropped;
      if (d && d.neighbor === null) return { tick: e.tick, number: d.number, track: d.track, e: d.last_measured.e, n: d.last_measured.n };
    }
    return null;
  });
  expect(lost, 'the test world loses a track with no neighbor by T+10:00').not.toBeNull();
  const name = `T${String(lost!.number).padStart(3, '0')}`;
  const key = `lost:${lost!.number}:${lost!.tick}`;
  const row = page.locator(`[data-testid="alert-row"][data-key="${key}"]`);
  await page.evaluate((t) => window.__skeinStore.getState().seek(t), lost!.tick);
  await page.keyboard.press('n');
  await expect(row).toHaveAttribute('data-state', 'active', poll);
  await expect(row).toContainText(name);
  await expect(row).toContainText(/^.*lost: no measurement for 30 s · last measured /);
  await expect(page.getByTestId('bell')).toHaveClass(/\balert\b/, poll);
  // A seek never toasts (notes §3.2).
  expect(await page.getByTestId('alert-toast').count()).toBe(0);
  const before = Number(await page.getByTestId('alerts-count').textContent());
  await row.getByRole('button', { name: `Acknowledge ${name}` }).click();
  await expect(row).toHaveAttribute('data-state', 'acknowledged', poll);
  await expect(page.getByTestId('alerts-count')).toHaveText(String(before - 1), poll);
  // The row moved from Active to Earlier and was mounted again there: its Acknowledge, now aria-disabled, keeps the focus
  // (design §10.1: focus never lands on the page).
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.role ?? document.activeElement?.tagName), poll).toBe('ack');
  await expect(row.getByRole('button', { name: `Acknowledge ${name}` })).toHaveAttribute('aria-disabled', 'true');
  await page.evaluate((t) => window.__skeinStore.getState().seek(t - 50), lost!.tick);
  await expect(row).toHaveCount(0, poll);
  await page.evaluate((t) => window.__skeinStore.getState().seek(t + 50), lost!.tick);
  await expect(row).toHaveAttribute('data-state', 'acknowledged', poll);
  // A branch before the drop (an input behind the horizon) discards that future, and the acknowledgment with it.
  await page.evaluate((t) => window.__skeinStore.getState().seek(t - 100), lost!.tick);
  await framesSettled(page);
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    const t = s.curr!.tracks;
    return s.sendInput({ SetTrackPriority: { track: { origin: t[0], seq: t[1] }, high: true } });
  });
  await expect.poll(() => page.evaluate((k) => window.__skeinStore.getState().acks.has(k), `${key}@${lost!.tick}`), poll).toBe(false);
});
```
Smoke's `TestStore` gains `acks: Map<string, number>`, `alertFocus: string | null`, `ackAlert(key: string): void`,
`epochMs: number`. Its place in `smoke.spec.ts` sets its CI shard (the CI constraint): shard 2 is the lightest by far
(6.2 min of tests against 12.1 and 12.6; its job, 12.6 min with the unit checks and the `after` specs, is still the
lightest, and projects to about 16.4 min with this test and Task 16's axe scenes, which Task 16 rebalances), so insert it
between two tests that
`npx playwright test --list --grep-invert @heavy --fully-parallel --shard=2/3` lists, and list the three shards again
after: the alerts test in shard 2, every other test in exactly one shard, and the one test the insertion pushed across a
boundary named in the task's report. Run it three times for its timeout, then the full smoke suite and the laptop test
(`-g "the laptop: the card takes"`, whose back control now finds the rail's button by `data-panel`).
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/AlertsPanel.tsx web/src/ui/SlotPanel.tsx web/src/ui/goTo.ts web/src/ui/goTo.test.ts web/src/ui/icons.tsx web/src/ui/Hud.tsx web/src/ui/ToolRail.tsx web/src/ui/keys.ts web/src/ui/keys.test.ts web/src/ui/lists.ts web/src/ui/ListPanel.tsx web/src/ui/Panel.tsx web/src/ui/Panel.test.ts web/src/ui/layout.ts web/src/ui/layout.test.ts web/src/ui/app.css web/src/App.tsx web/src/state/store.ts web/src/scene/pace.ts web/src/scene/pace.test.ts web/e2e/smoke.spec.ts
git commit -m "feat(web): the Alerts panel, the strip's bell and the rail's badge: three levels by shape and token, the triangle for attention, entries that seek, go to and acknowledge; N opens it"
```
The report gives the bundle delta (the Bundle constraint) and the shard placement.

---

### Task 8: Alerts on the map: the attention mark, the lost square, and the red toast

F44, ruling 4, notes §3.2. The map reads the queue at the display frame's tick (C4): a track's triangle shows at once while
unheld, while stale and once its custody entry has opened (the short rule's 10 s); a lost track leaves the hollow red square
at its last measured position for 60 s or until acknowledged, labeled `T041` / `LOST · LAST MEASURED T+04:40`, and a click
on it or its label opens its entry (C7). The short rule's triangle reaches the track's list row (Task 6) and its card here,
so the five readers agree on it. The red toast rises only when playback crosses a loss. None of it writes the store from a
frame loop or keeps the canvas drawing (Review Focus 3). The map's alert marks follow the display frame's lens, so View as
draws none; the toast stays up in every lens and names tracks by identity there (the Lenses constraint); a toast that
closes with the focus in it hands the focus back, never to the page.

**Files:**
- Create: `web/src/ui/AlertToast.tsx`.
- Modify: `web/src/scene/{Symbols.tsx,Symbols.test.ts,holders.ts,holders.test.ts,marks.ts,Scene.tsx,viewLens.test.ts,
  trackState.test.ts,pace.test.ts}`, `web/src/ui/{labels.ts,labels.test.ts,labelKeys.ts,LabelLayer.tsx,LabelLayer.test.ts,
  trackCard.ts,StageChrome.tsx,Overlays.tsx,app.css}`, `web/src/App.tsx`, `web/src/state/{store.ts,store.test.ts}`,
  `web/e2e/smoke.spec.ts`. (`pace.ts` is untouched: `alertToast` is drawn, so only `pace.test.ts`'s `DRAWN` changes.)

**Interfaces:**
- Consumes: `alertLog`, `custodyOpenAt`, `forEachLostMark`, `lostCrossed`, `Episode` (its `track`), `ackTick`,
  `TOAST_GROUP_S`, `TOAST_MS`, `lensName` (Task 6); `needsMark`, `isStale`, `custodyClassOf` (Task 2); `trackCell`, `cellOf('lost')`
  (Task 3); `goTo`, `focusAlert`, `AlertIcon` (Task 7); `writeSymbols(…, hover, named, phase)`, `FrameCache.lens` (SYNC B4, landed); `clickTarget`,
  `labelHits`, `pickUnder` (landed); `Overlays.tsx`'s `keepClear` (landed, module-private until this task exports it);
  `trackCard`'s glyph (SYNC B1).
- Produces: `custodiansInto(out, tracks, count, links)` in `holders.ts`; `TRACK_MARK = 8`, `MARK.lost = 5`, `MAX_LOST_MARKS = 16`
  in `marks.ts` (M2a's draft takes `MARK.group` 6 and `MARK.droneGhost` 7); `AlertMarks` and `writeSymbols(…, alerts)`;
  the symbol scratch's `custodians`, `trackMarks`, `alert`, `lost` and `putLost`; `trackCellAt(c, i, held, mark)`;
  `lostLabel(number, measuredTick, hz)`; `KEY.lost`; `alertTarget(st, m, x, y)` in `LabelLayer.tsx`; the store's
  `alertToast` (drawn) and `showAlertToast(t)`; `watchAlertToasts()`, `AlertToast`; `keepClear` exported.

- [ ] **Step 1: Write the failing tests**

`holders.test.ts`:
```ts
test('custodians per track count custody links alone: a drone handing over holds it but is no custodian (the short rule)', () => {
  const tracks = trackRows([[1, 1], [1, 2]]);
  const links = new Float32Array([4, 1, 1, 0, 5, 1, 1, 1, 6, 1, 2, 0]);
  expect(Array.from(custodiansInto(new Uint8Array(2), tracks, 2, links))).toEqual([1, 1]);
});
```
`Symbols.test.ts`:
```ts
  test('a short track carries the attention mark once its custody entry is open, not before (F44; C5)', () => {
    const c = frameOneTrack({ number: 39, slots: 2, custodians: [7] });
    const log = alertLog([{ tick: 100, kind: { CustodyShort: { track: { origin: 1, seq: 1 }, number: 39, held: 1, slots: 2 } } }], 10);
    const cellAt = (tick: number) => {
      c.tick = tick;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, null), null, [], 1, { log, acks: new Map(), ground: () => 0 });
      return [w.cell.getX(trackInstanceOf(w)), marks.state[markOf(MARK.track)]];
    };
    expect(cellAt(199)).toEqual([trackCell({ held: true, high: false, mark: false }), TRACK_HELD | TRACK_SHORT]);
    expect(cellAt(200)).toEqual([trackCell({ held: true, high: false, mark: true }), TRACK_HELD | TRACK_SHORT | TRACK_MARK]);
  });

  test('a lost track leaves a hollow square in the alert ink at its last measured position for 60 s, until acknowledged (ruling 4)', () => {
    const c = fullFrame();
    const drop = { tick: 500, kind: { TrackDropped: { track: { origin: 9, seq: 9 }, number: 41, last_measured: { e: 1270, n: 645, tick: 200 }, neighbor: null } } } as SimEvent;
    const log = alertLog([drop], 10);
    const lostAt = (tick: number, acks = new Map<string, number>()) => {
      c.tick = tick;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, null), null, [], 1, { log, acks, ground: () => 600 });
      const k = Array.from({ length: marks.count }, (_, i) => i).find((i) => marks.kind[i] === MARK.lost);
      return k === undefined ? null : [marks.a[k], marks.b[k], marks.value[k], marks.cell[k]];
    };
    expect(lostAt(500)).toEqual([41, 500, 200, cellOf('lost')]);
    expect([lostAt(1099) !== null, lostAt(1100), lostAt(600, new Map([['lost:41:500@500', 500]]))]).toEqual([true, null, null]);
  });
```
(`frameOneTrack`, `trackInstanceOf` and `markOf` are local helpers over the file's `fullFrame` pattern; the worst-case
capacity test passes `MAX_LOST_MARKS + 4` losses within 60 s, of which the cap draws `MAX_LOST_MARKS`, and
`SYMBOL_CAPACITY` gains `+ MAX_LOST_MARKS`, so the selection's ring, the hover's and the pulses still fit after them.)
`labels.test.ts`:
```ts
test("a lost track's label: its number, then LOST · LAST MEASURED and the time, in text ink at the alert priority (ruling 4)", () => {
  expect(lostLabel(41, 2800, 10)).toEqual({ line1: 'T041', mono: true, line2: 'LOST · LAST MEASURED T+04:40', tone: 'plain', priority: PRIORITY.alert });
});
```
`viewLens.test.ts`, the frame path's boundary (its `show(lens, …)` helper gives the display frame a lens filled):
```ts
test('a display frame filled for View as draws no lost mark and no triangle from an entry, even with the alert log handed in (the Lenses constraint)', () => {
  const drop = { tick: 95, kind: { TrackDropped: { track: { origin: 5, seq: 1 }, number: 777, last_measured: { e: S[0], n: S[1], tick: 60 }, neighbor: null } } } as SimEvent;
  const short = { tick: 0, kind: { CustodyShort: { track: { origin: 5, seq: 1 }, number: 777, held: 1, slots: 2 } } } as SimEvent;
  const alerts = { log: alertLog([short, drop], 10), acks: new Map<string, number>(), ground: () => 0 };
  const lostMarks = (lens: Lens) => {
    const { c } = show(lens, lens === 'view' ? result : null, lens === 'view' ? { kind: 'drone', id: 2 } : null);
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, newFocus(), null, [], 1, alerts);
    return Array.from(marks.kind.subarray(0, marks.count)).filter((k) => k === MARK.lost).length;
  };
  // The positive control: the operator's lenses draw the poisoned loss.
  expect([lostMarks('picture'), lostMarks('truth'), lostMarks('view')]).toEqual([1, 1, 0]);
});
```
(`camera()` is the file's own, or `Symbols.test.ts`'s copied; `S` the file's sentinel point. The View-as frame numbers
nothing, so no entry's number matches a track there either way; the lens gate is what keeps the lost mark out.)
`LabelLayer.test.ts`:
```ts
test('a click on a lost mark, or on its label, opens its entry and selects nothing; clickTarget never makes it a track (C7)', () => {
  const st = newLabelState(measure);
  const lost: Mark = { kind: MARK.lost, a: 41, b: 500, x: 300, y: 300, cell: cellOf('lost'), value: 200 };
  const m = scene([lost, drone(5, 600, 400, ACTIVITY_CODE.Search)]);
  frame(st, m, 'near', 0);
  expect([alertTarget(st, m, 300, 300), clickTarget(st, m, 300, 300, 14)]).toEqual(['lost:41:500', null]);
  // Its label, wherever the solver put it.
  const i = st.keys.indexOf(labelsOf(st, 'lost')[0].key);
  const [lx, ly] = [st.b.x[i] + 2, st.b.y[i] + 2];
  expect([alertTarget(st, m, lx, ly), clickTarget(st, m, lx, ly, 14)]).toEqual(['lost:41:500', null]);
  // Elsewhere it is no alert: the drone is still selected as before.
  expect([alertTarget(st, m, 600, 400), clickTarget(st, m, 600, 400, 14)]).toEqual([null, { kind: 'drone', id: 5 }]);
});
```
(`Mark`'s `b` carries the onset, `value` the measured tick, as `writeSymbols` writes them.) `trackState.test.ts` (the
short rule's triangle in every reader that draws the symbol):
```ts
test('a short track carries the triangle in its symbol, its row and its card from the tick its custody entry opens, not before (F44; C5)', () => {
  // T042: two slots, one custodian (drone 7), short since tick 3000; its entry opens 10 s later, at 3100.
  const log = [{ tick: 3000, kind: { CustodyShort: { track: { origin: 1, seq: 42 }, number: 42, held: 1, slots: 2 } } }] as SimEvent[];
  for (const [tick, mark] of [[3099, false], [3100, true]] as const) {
    const { c, f } = oneShortTrack(tick);
    const want = trackCell({ held: true, high: false, mark });
    const w = new SymbolWriter(SYMBOL_CAPACITY, newMarks());
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, null), null, [], 1, { log: alertLog(log, 10), acks: new Map(), ground: () => 0 });
    const row = trackModel(c, tick, 10, emptyIndex, 'picture', null, 1, { log: alertLog(log, 10), acks: new Map() }).groups.flatMap((g) => g.rows)[0];
    const card = trackCard({ origin: 1, seq: 42 }, { ...storeOf(f), events: log }, session);
    expect([w.cell.getX(trackInstance(w, 42)), (row.icon as { cell: number }).cell, card.glyph?.cell], `tick ${tick}`).toEqual([want, want, want]);
  }
});
```
(`oneShortTrack(tick)` builds `{ c, f }` from one row as `threeTracks` does: T042 at age 1 s, slots 2, one custody link
from drone 7, the frame's tick `tick`, `c.lens` `'picture'`.) `pace.test.ts`: `DRAWN` gains `'alertToast'` ("as `toast`: the labels keep clear
of it").

`store.test.ts` (importing `watchAlertToasts` from `../ui/AlertToast`; `frameAt` as Task 6's cases build frames):
```ts
const lostEntry = (num: number) => ({ ackKey: `lost:${num}:400@400`, key: `lost:${num}:400`, number: num, track: { origin: 1, seq: num }, onset: 400, e: 0, n: 0 });

test('acknowledging a toast entry drops it from the red toast, which closes when none is left (notes §3.2; D7)', () => {
  useStore.setState({ alertToast: null, acks: new Map() });
  onTestFinished(() => useStore.setState({ alertToast: null, acks: new Map() }));
  useStore.getState().showAlertToast({ entries: [lostEntry(41), lostEntry(42)], onset: 400 });
  useStore.getState().ackAlert('lost:41:400@400');
  expect(useStore.getState().alertToast?.entries.map((x) => x.number)).toEqual([42]);
  useStore.getState().ackAlert('lost:42:400@400');
  expect(useStore.getState().alertToast).toBeNull();
});

test("the red toast rises only for a frame that stepped across a loss: never for a seek's preview or its landing (Review Focus 1)", () => {
  const drop: SimEvent = { tick: 500, kind: { TrackDropped: { track: { origin: 9, seq: 9 }, number: 41, last_measured: { e: 1270, n: 645, tick: 200 }, neighbor: null } } };
  useStore.setState({ session: { tickHz: 10, durationTicks: 12_000 } as SessionInfo, events: [drop], curr: frameAt(450, { preview: false }), alertToast: null });
  const stop = watchAlertToasts();
  onTestFinished(() => {
    stop();
    useStore.setState({ alertToast: null, session: null, events: [], curr: null });
  });
  // Each guard alone: a seek's landing (no ticks stepped), then a preview that stepped, each from before the loss to past it.
  useStore.setState({ curr: frameAt(530, { preview: false, ticksStepped: 0 }) });
  expect(useStore.getState().alertToast).toBeNull();
  useStore.setState({ curr: frameAt(450, { preview: false, ticksStepped: 0 }) });
  useStore.setState({ curr: frameAt(520, { preview: true, ticksStepped: 70 }) });
  expect(useStore.getState().alertToast).toBeNull();
  // Back before it, then playing across it: one toast, naming the loss.
  useStore.setState({ curr: frameAt(450, { preview: false, ticksStepped: 0 }) });
  useStore.setState({ curr: frameAt(510, { preview: false, ticksStepped: 60 }) });
  expect(useStore.getState().alertToast?.entries.map((x) => x.key)).toEqual(['lost:41:500']);
});
```

Run: `cd web && npm test -- holders Symbols labels viewLens LabelLayer trackState pace store`
Expected: FAIL.

- [ ] **Step 2: Implement the map's marks**

`holders.ts`:
```ts
/** How many custodians (custody links, not handovers) reach each of `tracks` (its first `count`), into `out`: the short rule's count. Allocates nothing. */
export function custodiansInto(out: Uint8Array, tracks: Float32Array, count: number, links: Float32Array): Uint8Array {
  out.fill(0, 0, count);
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    if (links[i + LINK.kind] === 1) continue;
    const t = findTrack(tracks, count, links[i + LINK.origin], links[i + LINK.seq]);
    if (t >= 0) out[t]++;
  }
  return out;
}
```
`marks.ts`: `MARK.lost: 5` ("a lost track's square: labeled, and a click opens its entry"; its `a` the number, `b` the onset,
`value` the measured tick); `TRACK_MARK = 8`; `MAX_LOST_MARKS = 16`, added to `MAX_MARKS`; `pickUnder` takes `MARK.lost`
beside drones and tracks (`pick`, the nearest-within-radius, does not).

`Symbols.tsx`:
```ts
/** What the map draws from the alert queue (C4): the log's episodes, the acknowledgments, and the ground under a lost mark. */
export interface AlertMarks {
  log: AlertLog;
  acks: ReadonlyMap<string, number>;
  ground: (e: number, n: number) => number;
}
```
`newSymbolScratch` gains `custodians: new Uint8Array(MAX_TRACKS)` ("per track: its custodians, handovers apart: the short
rule's count"), `trackMarks: new Uint8Array(MAX_TRACKS)` ("per track: 1 when the loop drew its attention mark: the
selected track's redraw reads it"), `alert: new THREE.Color(COLORS.alert)`, and the lost marks' writer, made once so no
closure is made per frame:
```ts
    /** The frame the lost-mark writer draws into (`putLost` reads it). */
    lost: { w: null as SymbolWriter | null, ground: (_e: number, _n: number) => 0 },
    putLost: null as ((ep: Episode) => void) | null,
```
`writeSymbols` takes `alerts: AlertMarks | null = null` after SYNC B4's `phase`, and reads it only in the lenses that
draw the station's picture: the lens the display frame was filled for decides (`c.lens`, as `trailsInto` reads it), so the
frame a switch to View as lands in draws no lost mark and no entry-driven triangle, whatever the caller passes (the
Lenses constraint). Its head:
```ts
  // Station alerts only where the frame is the station's picture (the Lenses constraint): never under View as.
  const a = c.lens === 'view' ? null : alerts;
```
The track loop:
```ts
  heldInto(s.held, c.tracks, c.trackCount, c.links);
  custodiansInto(s.custodians, c.tracks, c.trackCount, c.links);
  for (let i = 0; i < c.trackCount; i++) {
    const o = i * TRACK_STRIDE;
    const age = c.tracks[o + TRACK.age];
    const number = c.tracks[o + TRACK.number];
    const held = s.held[i] === 1;
    const high = c.tracks[o + TRACK.high] === 1;
    // The custody rule from its counts (`custodyClassOf`, `trackState.ts`): written once, never again here.
    const short = custodyClassOf(s.custodians[i], held, c.tracks[o + TRACK.slots]) === 'short';
    // The triangle (F44): at once while unheld, while stale, and once the custody entry has opened (the queue's own rule).
    const mark = needsMark(held, isStale(age), a !== null && number > 0 && custodyOpenAt(a.log, number, c.tick));
    s.trackMarks[i] = mark ? 1 : 0;
    const flags = (held ? TRACK_HELD : 0) | (high ? TRACK_HIGH : 0) | (short ? TRACK_SHORT : 0) | (mark ? TRACK_MARK : 0);
    trackColorInto(s.trackColor, age);
    // … the put as before, with `trackCellAt(c, i, held, mark)` and `flags` …
  }
```
`trackCellAt(c, i, held, mark)` takes the mark the loop decided (`trackCell({ held, high: c.tracks[o + TRACK.high] === 1,
mark })`), and the selected track's redraw passes the one the loop drew, `trackCellAt(c, row, s.held[row] === 1,
s.trackMarks[row] === 1)`, so the ring's symbol never differs from the track's. After the fleet, before the selected
symbol's redraw:
```ts
  // Lost tracks (ruling 4): a hollow square at each last measured position, over the tracks, the trails and the fleet, under
  // the selection's ring. An alert: never dimmed. At most `MAX_LOST_MARKS`, the newest, so the rings after them fit.
  if (a !== null) {
    s.lost.w = w;
    s.lost.ground = a.ground;
    s.putLost ??= (ep) => {
      const d = ep.detail as Extract<EpisodeDetail, { kind: 'lost' }>;
      s.lost.w!.put(d.last.e, s.lost.ground(d.last.e, d.last.n) + LIFT_M, -d.last.n, CELL.lost, s.alert, 1, MARK.lost, ep.number, ep.onset, 0, d.last.tick);
    };
    forEachLostMark(a.log, c.tick, a.acks, MAX_LOST_MARKS, s.putLost);
  }
```
`CELL` gains `lost: cellOf('lost')`; `SYMBOL_CAPACITY` gains `+ MAX_LOST_MARKS`. The `Symbols` component keeps one
`AlertMarks` in its `useMemo` (`{ log: alertLog([], session.tickHz), acks: new Map(), ground: groundOf(session) }`, `ground`
a function over the session's heights) and refreshes it in `useFrame` without allocating, passing it in every lens (the
frame's own lens gates it, so a lens the store switched to before the frame was filled for it draws nothing stale):
```ts
    const st = useStore.getState();
    res.alerts.log = alertLog(st.events, session.tickHz);
    res.alerts.acks = st.acks;
    writeSymbols(res.writer, frameCache, res.scratch, station, focus, st.hover, named?.drones ?? NONE, pulsePhase(named, frameCache.at, reducedMotion()), res.alerts);
```
(Under View as the map is the drone's knowledge: no station number, so no entry and no lost mark.)

`trackCard.ts` (SYNC B1), the station card's glyph takes the custody entry as the symbol does (the five readers agree on
the short triangle): `const open = t.number > 0 && custodyOpenAt(alertLog(s.events, session.tickHz), t.number, tick);` and
`glyph: { cell: trackCell({ held, high: t.high, mark: needsMark(held, stale, open) }), age: t.age }`. The own card keeps
Task 3's (the drone's record has no station entry).

`labels.ts`:
```ts
/** A lost track's label (ruling 4): its number, and `LOST · LAST MEASURED T+04:40` in the text ink (the red is the square's alone, 5.9:1 under 1472H's 6:1 as words), at the alert priority. */
export function lostLabel(number: number, measuredTick: number, hz: number): LabelText {
  return { line1: numberName(number), mono: true, line2: `LOST · LAST MEASURED ${formatClock(measuredTick, hz)}`, tone: 'plain', priority: PRIORITY.alert };
}
```
`labelKeys.ts`'s `KEY` gains `lost: 8 * KEY_SPAN` (the next free range; a lost label's key is `KEY.lost` plus its number).
`LabelLayer.tsx`: `LabelState` gains `hz` (10 until the driver sets it from the session), and `collectLabels` labels a lost
mark, never dimmed:
```ts
    } else if (kind === MARK.lost) {
      const key = KEY.lost + a;
      let text = st.cache.get(key);
      if (!text) {
        text = lostLabel(a, m.value[k], st.hz);
        st.cache.set(key, text);
      }
      addFor(st, key, text, text.priority, x, y, own, false);
    }
```
The click path is `clickTarget` (`LabelLayer.tsx`), which `Scene.tsx` asks on a click and for the cursor; its
`selectionOf` maps any picked mark that is no drone to a track, so a `MARK.lost` from `pickUnder` would become a bogus
track selection (`origin` the number, `seq` the onset). `LabelLayer.tsx`:
```ts
/**
 * The alert entry a click at (x, y), stage px, opens (C7): a lost mark drawn under the pointer, or a lost mark's label under
 * it, by its entry's key (`lost:41:500`); null for anything else. The stage asks this before `clickTarget`.
 */
export function alertTarget(st: LabelState | null, m: Marks, x: number, y: number): string | null {
  const under = pickUnder(m, x, y);
  if (under >= 0) return m.kind[under] === MARK.lost ? `lost:${m.a[under]}:${m.b[under]}` : null;
  if (!st) return null;
  const b = st.b;
  for (let i = 0; i < b.count; i++) {
    if (b.slot[i] < 0 || x < b.x[i] || x > b.x[i] + b.w[i] || y < b.y[i] || y > b.y[i] + b.h[i]) continue;
    if (!isKey(st.keys[i], 'lost')) return null;
    const number = st.keys[i] - KEY.lost;
    for (let k = 0; k < m.count; k++) if (m.kind[k] === MARK.lost && m.a[k] === number) return `lost:${number}:${m.b[k]}`;
    return null;
  }
  return null;
}
```
and `clickTarget`'s first line becomes `if (under >= 0) return m.kind[under] === MARK.lost ? null : selectionOf(m, under);`
(a lost mark selects nothing; `alertTarget` opens it). `Scene.tsx`'s `onPointerUp`, AFTER its existing `if (drawing) {…}` early return and before its `select(…)`. That early return is the map's one input-ownership gate: whatever tool owns the map (today the draw tool) suppresses this click as it suppresses selection, so generalizing the gate later stays a one-place change:
```ts
    // A lost mark or its label opens its entry in the Alerts panel and selects nothing (C7).
    const alert = alertTarget(labelHits.st, marks, x, y);
    if (alert) {
      select(null);
      useStore.getState().focusAlert(alert);
      return;
    }
```
and its cursor reads `clickTarget(…) || alertTarget(labelHits.st, marks, x, y) ? 'pointer' : ''` (the drawing branch still returns its crosshair first). A Scene test pins the gate: with `drawing` true, a pointer-up on a lost mark leaves `focusAlert` uncalled and the selection unchanged.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The red toast**

`store.ts`:
- `alertToast: { entries: { ackKey: string; key: string; number: number; track: TrackId; onset: number; e: number; n: number }[]; onset: number; seq: number } | null`
  ("the red toast, design §4.9: the losses playback crossed, and the first one's onset; each entry's identity names it
  under View as"), null at the start and in `setSession`. A lens switch leaves it up: an alarm is annunciated in every
  view (the Lenses constraint), and its words follow the lens. (SYNC B7's `leftLens` clears the neutral `toast` only.)
- `showAlertToast(t: { entries: …; onset: number } | null): void;`:
  `showAlertToast: (t) => set({ alertToast: t === null ? null : { ...t, seq: (get().alertToast?.seq ?? 0) + 1 } })`;
- `ackAlert` also drops the acknowledged entry from the toast, closing it when none is left (its `seq` kept, so the live
  region announces nothing new). It still stores the tick the key names (`ackTick`, Task 6), which a branch's rule reads:
  ```ts
  ackAlert: (ackKey) => {
    const { acks, alertToast } = get();
    if (acks.has(ackKey)) return;
    const left = alertToast?.entries.filter((x) => x.ackKey !== ackKey) ?? [];
    const toast = alertToast === null || left.length === alertToast.entries.length ? {} : { alertToast: left.length > 0 ? { ...alertToast, entries: left } : null };
    set({ acks: new Map(acks).set(ackKey, ackTick(ackKey)), ...toast });
  },
  ```

`Overlays.tsx`: `keepClear` is exported, and takes `ignore = ''`, a selector of furniture it does not step below:
`.filter((el) => el !== pill && !(ignore !== '' && el.matches(ignore)))`. The red toast passes `'.toast'`, so it holds the
top and the neutral notice, whose own `keepClear` sees the red toast as furniture, steps below it: the red one above,
always, with no two pills stepping round each other.

Create `web/src/ui/AlertToast.tsx`:
```tsx
import { useEffect, useLayoutEffect, useRef } from 'react';
import { type SkeinState, useStore } from '../state/store';
import type { TrackId } from '../transport/types';
import { type EpisodeDetail, TOAST_GROUP_S, TOAST_MS, alertLog, lostCrossed } from './alerts';
import { goTo } from './goTo';
import { AckIcon, AlertIcon, CenterOnIcon } from './icons';
import { keepClear } from './Overlays';
import { lensName } from './trackNames';

/**
 * Raise the red toast when playback crosses a lost track (notes §3.2): only on a frame that stepped ticks forward, so never
 * for a seek, a seek's preview, a branch or a restore. Losses within `TOAST_GROUP_S` of the toast's first share it. A store
 * subscription, not a frame loop: it never draws. In every lens: an alarm is never hidden by the view.
 */
export function watchAlertToasts(): () => void {
  return useStore.subscribe((s: SkeinState, p: SkeinState) => {
    const f = s.curr;
    if (!f || f === p.curr || !p.curr || f.stats.preview || f.stats.ticksStepped === 0 || !s.session) return;
    const crossed = lostCrossed(alertLog(s.events, s.session.tickHz), p.curr.tick, f.tick);
    if (crossed.length === 0) return;
    const entries = crossed.map((ep) => {
      const d = ep.detail as Extract<EpisodeDetail, { kind: 'lost' }>;
      return { ackKey: ep.firstAck, key: ep.key, number: ep.number, track: ep.track!, onset: ep.onset, e: d.last.e, n: d.last.n };
    });
    const shown = s.alertToast;
    const group = Math.round(TOAST_GROUP_S * s.session.tickHz);
    if (shown && crossed[0].onset - shown.onset <= group) s.showAlertToast({ entries: [...shown.entries, ...entries], onset: shown.onset });
    else s.showAlertToast({ entries, onset: crossed[0].onset });
  });
}

/**
 * The red toast (design §4.9; notes §4.1): above the neutral one, `role="alert"`, 8 s, closing on Go to or Acknowledge. It
 * names tracks by station number, and under View as by identity, live region included (the Lenses constraint). A toast
 * that closes with the focus in it hands the focus back where it came from, else to the bell: never to the page (design
 * §10.1).
 */
export function AlertToast() {
  const toast = useStore((s) => s.alertToast);
  const own = useStore((s) => s.lens === 'view');
  const pill = useRef<HTMLDivElement>(null);
  // Where the focus came from when it entered the toast.
  const before = useRef<HTMLElement | null>(null);
  const handBack = () => {
    if (!pill.current?.contains(document.activeElement)) return;
    const to = before.current?.isConnected ? before.current : document.querySelector<HTMLElement>('[data-testid="bell"]');
    to?.focus();
  };
  const close = useRef(() => {});
  close.current = () => {
    handBack();
    useStore.getState().showAlertToast(null);
  };
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => close.current(), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);
  // Clear of the stage furniture while it shows, as the neutral notice is; the neutral notice steps below it.
  useLayoutEffect(() => (pill.current ? keepClear(pill.current, '.toast') : undefined), [toast]);
  // The one lens namer (`lensName`, Task 6): the queue's and the timeline's rule, never a second one.
  const name = (x: { number: number; track: TrackId }) => lensName(own)(x.track, x.number);
  const text = toast ? `Track lost: ${toast.entries.map(name).join(', ')}` : '';
  return (
    <>
      {/* The live region mounts empty and stays, so each toast is announced (the CI lesson); its words follow the lens. */}
      <div className="visually-hidden" role="alert" data-testid="alert-toast-announce">
        {toast && <span key={toast.seq}>{text}</span>}
      </div>
      {toast && (
        <div
          ref={pill}
          className="alert-toast"
          data-testid="alert-toast"
          data-seq={toast.seq}
          data-chrome
          onFocus={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) before.current = e.relatedTarget as HTMLElement | null;
          }}
        >
          <AlertIcon />
          <span>{text}</span>
          <button
            type="button"
            className="icon-button quiet"
            aria-label="Go to"
            title="Go to"
            onClick={() => {
              const first = toast.entries[0];
              handBack();
              // Under View as, Go to returns to the operator picture first (`goTo`); the panel then focuses the entry's row.
              goTo({ kind: 'point', e: first.e, n: first.n });
              useStore.getState().focusAlert(first.key);
              useStore.getState().showAlertToast(null);
            }}
          >
            <CenterOnIcon />
          </button>
          <button
            type="button"
            className="icon-button quiet"
            aria-label="Acknowledge"
            title="Acknowledge"
            onClick={() => {
              handBack();
              const s = useStore.getState();
              for (const x of toast.entries) s.ackAlert(x.ackKey);
            }}
          >
            <AckIcon />
          </button>
        </div>
      )}
    </>
  );
}
```
`StageChrome.tsx` mounts `<AlertToast />` beside the neutral `<Toast />`, before it, inside `.visible-stage` (its comment
gains "a lost track's red toast above the neutral notice (`AlertToast`, design §4.9)"). `App.tsx` starts
`watchAlertToasts()` in an effect, returning its unsubscribe. `app.css`: `.alert-toast` positioned as `.toast` is (the
visible stage's top center), above it, on the `--panel-raised` ground, its words in the text ink, a 2 px `--alert` left
rule (`--line-rule`), the buttons 28 px.

- [ ] **Step 4: The smoke tests**

Extend the **alerts** test (Task 7): its title gains `; playing across a loss raises one red toast and puts its square
on the map at the last measured position; under View as the queue and the toast stay, naming the track by identity, the
map draws no lost mark, and Go to returns to the operator picture with the focus on the entry; acknowledging takes the
square away (ruling 4; the Lenses constraint)`, and its `(est.)` becomes 34 s (its `lost` finder already returns the
drop's identity and last measurement). Right after its `a seek never toasts` check it adds:
```ts
  // Playing across the loss: one toast, and the square on the map at the last measured position (ruling 4).
  const onMap = () =>
    page.evaluate(([n, lostKind]) => {
      const m = window.__skeinMarks;
      return Array.from({ length: m.count }, (_, i) => i).some((i) => m.kind[i] === lostKind && m.a[i] === n);
    }, [lost!.number, MARK.lost] as const);
  await page.evaluate((t) => window.__skeinStore.getState().seek(t - 30), lost!.tick);
  await framesSettled(page);
  await page.evaluate(() => {
    const s = window.__skeinStore.getState();
    s.setRate(40);
    s.play();
  });
  await expect(page.getByTestId('alert-toast')).toBeVisible(poll);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  expect(await page.getByTestId('alert-toast').getAttribute('data-seq')).toBe('1');
  await expect.poll(onMap, poll).toBe(true);
  // View as (the Lenses constraint): the queue, the bell and the toast stay; no station number shows; no lost mark is drawn.
  await page.evaluate((l) => {
    const s = window.__skeinStore.getState();
    s.select({ kind: 'drone', id: 1 });
    s.setLens('view');
    // The first toast may have timed out (8 s): raise the same one again.
    s.showAlertToast({ entries: [{ ackKey: `lost:${l.number}:${l.tick}@${l.tick}`, key: `lost:${l.number}:${l.tick}`, number: l.number, track: l.track, onset: l.tick, e: l.e, n: l.n }], onset: l.tick });
  }, lost!);
  await expect(row).toHaveAttribute('data-state', 'active', poll);
  await expect(page.getByTestId('bell')).toHaveClass(/\balert\b/, poll);
  await expect(page.getByTestId('alerts-panel')).not.toContainText(/\bT\d{3}\b/, poll);
  await expect(page.getByTestId('alert-toast')).toContainText(/Track lost: (GS|D\d+)·#\d+/, poll);
  await expect(page.getByTestId('alert-toast-announce')).not.toContainText(/\bT\d{3}\b/);
  await expect.poll(onMap, poll).toBe(false);
  // The toast's Go to from the keyboard: back to the operator picture, the toast closed, the focus on the entry's time.
  await page.getByTestId('alert-toast').getByRole('button', { name: 'Go to' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().lens), poll).toBe('picture');
  await expect(page.getByTestId('alert-toast')).toHaveCount(0, poll);
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.role ?? document.activeElement?.tagName), poll).toBe('time');
  await expect.poll(onMap, poll).toBe(true);
  // The toast's Go to closed it: raised again, so the check after the row's Acknowledge sees `ackAlert` close it (D7).
  await page.evaluate((l) => {
    window.__skeinStore.getState().showAlertToast({ entries: [{ ackKey: `lost:${l.number}:${l.tick}@${l.tick}`, key: `lost:${l.number}:${l.tick}`, number: l.number, track: l.track, onset: l.tick, e: l.e, n: l.n }], onset: l.tick });
  }, lost!);
  await expect(page.getByTestId('alert-toast')).toBeVisible(poll);
```
and right after its acknowledgment's `data-state` check (the toast just raised, closed by the row's Acknowledge; the store
test pins the same rule without the 8 s timer):
```ts
  await expect(page.getByTestId('alert-toast')).toHaveCount(0, poll);
  await expect.poll(onMap, poll).toBe(false);
```
(The spec imports `MARK` from `../src/scene/marks` as the capture spec does.) Extend **paused and still, the canvas draws
at most 2 frames a second**: after its "the selection cleared" window and before its closing `play()` (its last lines),
it opens the Alerts panel (`n`), raises a toast through the store
(`showAlertToast({ entries: [{ ackKey: 'lost:1:1@1', key: 'lost:1:1', number: 1, track: { origin: 1, seq: 1 }, onset: 1, e: 0, n: 0 }], onset: 1 })`),
waits for the toast, and takes one more window with the same bound (`'frames paused, the Alerts panel and a toast up'`;
Review Focus 3); its timeout comment's figure is re-timed. Smoke's `TestStore` gains `alertToast` and
`showAlertToast(t: unknown): void`.

Run each three times for the timing, then the full smoke suite.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/ui/AlertToast.tsx web/src/scene/Symbols.tsx web/src/scene/Symbols.test.ts web/src/scene/holders.ts web/src/scene/holders.test.ts web/src/scene/marks.ts web/src/scene/Scene.tsx web/src/scene/viewLens.test.ts web/src/scene/trackState.test.ts web/src/ui/labels.ts web/src/ui/labels.test.ts web/src/ui/labelKeys.ts web/src/ui/LabelLayer.tsx web/src/ui/LabelLayer.test.ts web/src/ui/trackCard.ts web/src/ui/StageChrome.tsx web/src/ui/Overlays.tsx web/src/ui/app.css web/src/App.tsx web/src/state/store.ts web/src/state/store.test.ts web/src/scene/pace.test.ts web/e2e/smoke.spec.ts
git commit -m "feat(web): alerts on the map: the triangle once a custody entry opens, the lost track's hollow square at its last measured position until acknowledged, and a red toast only when playback crosses a loss; none of the map's alert marks under View as, where the toast names the track by identity"
```
The report gives the bundle delta (the Bundle constraint).

---

### Checkpoint after the alerts tasks (controller): the bundle

Before Task 9 is dispatched, the controller adds up the JS + CSS gzip deltas Tasks 1–8 reported (the Bundle constraint)
and projects Tasks 9–16 from them (Tasks 9, 10 and 13 carry the most new UI: the orders, the lanes, the Layers panel and
its glossary). If the projection reaches the 404,732 B ceiling (design §7), the first remedy is moving code that only the
test hooks reach out of the main chunk by dynamic import, as Task 4's `slotSprites` is behind `__skeinSlotSprites`
(pulling M7's carry forward), in a task of its own with its measured saving. The `__skein*` lines themselves
(`main.tsx:19–31`) alias objects the app already uses (the store, the marks, the scene's stats, the camera's flight), so
moving them behind an import saves only those lines: the projection must not count on them. Raising the ceiling is the
owner's call, never the plan's. The checkpoint's
figures go in the ledger and, at Task 16, in `c-measurements.md`.

---

### Task 9: The orders log

Design §4.10 (F30), notes §4.1, C12. One card per operator input sent this session, newest first, refusals included, each
with its lifecycle chip: `SENT` → `AT STATION`, `REFUSED` with M1d's words, `ENDED` (high priority cleared, or its track
dropped or merged). Orders sent after the tick shown read `AHEAD`; a branch discards those scheduled after it and the notice
line says how many. The rail's badge counts the orders in progress; `O` opens the panel. On the map an order's geometry
stays dashed until it is at the station, as today. The panel is the operator's in every lens, as the queue is; its titles
and refusal words name tracks, so under View as they name them by identity (the Lenses constraint): the store keeps each
refusal's reason as the engine gave it, and the card words it in the lens's names when it is read.

**Files:**
- Create: `web/src/ui/{orders.ts,orders.test.ts,OrdersPanel.tsx}`.
- Modify: `web/src/state/{store.ts,store.test.ts}`, `web/src/scene/{pace.ts,pace.test.ts,flight.ts,flight.test.ts}`,
  `web/src/ui/{ToolRail.tsx,SlotPanel.tsx,lists.ts,ListPanel.tsx,Panel.test.ts,keys.ts,keys.test.ts,icons.tsx,app.css}`,
  `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `sameInput`, `priorityLabel`, `numberIndex`, `formatClock`, `refusalText(message, name?)` (`ui/refusal.ts`);
  `lensName` (Task 6); `AlertGo`, `goTo`, `togglePanel`, `TITLES`, `railButtonOf` (Task 7); `FlyGoal` (`scene/flight.ts`)
  and `areaModel`'s box (`lists.ts:240–241`, landed), which `boxOf` replaces; the refusal toast's View-as naming (SYNC B7);
  the store's `pendingSeq`, whose ids the orders share.
- Produces: `OrderRecord` (its `refused` the engine's reason), `OrderState`, `ORDER_CHIP`, `OrderCard`,
  `orderCards(orders, events, tick, hz, own?)`, `inProgress(cards)`; `boxOf(polygon)` in `scene/flight.ts`, the one
  polygon-to-box rule (Task 10's jumps read it too); the store's `orders` (quiet); `OrdersIcon`; `SlotPanel` and `TITLES`
  gain `'orders'`.

- [ ] **Step 1: Write the failing test**

Create `web/src/ui/orders.test.ts`:
```ts
import { expect, test } from 'vitest';
import type { OperatorInput, SimEvent } from '../transport/types';
import { type OrderRecord, inProgress, orderCards } from './orders';

const watch: OperatorInput = { AddWatchArea: { name: 'Ridge watch', priority: 2, polygon: [{ e: 100, n: 100 }, { e: 300, n: 100 }, { e: 300, n: 400 }] } };
const high = (h: boolean): OperatorInput => ({ SetTrackPriority: { track: { origin: 12, seq: 3 }, high: h } });
const applied = (tick: number, input: OperatorInput): SimEvent => ({ tick, kind: { OperatorInput: input } });
const confirmed: SimEvent = { tick: 50, kind: { TrackConfirmed: { track: { origin: 12, seq: 3 }, number: 39 } } };
const order = (id: number, input: OperatorInput, sent: number, tick: number | null, refused: string | null = null): OrderRecord => ({ id, input, sent, tick, refused });

test('one card per input, newest first: SENT until the station applies it, then AT STATION, its past in muted words (F30)', () => {
  const cards = orderCards([order(1, watch, 100, 101), order(2, high(true), 200, null)], [confirmed, applied(101, watch)], 300, 10);
  expect(cards.map((c) => [c.title, c.state, c.past, c.ahead])).toEqual([
    ['High priority · T039', 'sent', '', false],
    ['Watch area · Ridge watch · P1', 'at-station', 'sent T+00:10', false],
  ]);
  expect(cards[1].go).toEqual({ kind: 'box', e0: 100, n0: 100, e1: 300, n1: 400 });
  expect(inProgress(cards)).toBe(1);
});

test("a refusal keeps its card with M1d's words; an order sent after the tick shown is ahead and not in progress", () => {
  // The engine's reason, as the store keeps it; the card words it (`refusalText`).
  const cards = orderCards([order(1, watch, 100, null, 'the run ends at tick 12000; an input for tick 12001 would never be applied'), order(2, high(true), 900, 901)], [confirmed], 300, 10);
  expect(cards.map((c) => [c.state, c.detail, c.ahead])).toEqual([
    ['sent', null, true],
    ['refused', 'the run has ended, so nothing more can be applied', false],
  ]);
  expect(inProgress(cards)).toBe(0);
});

test('under View as no card names a station number: titles, refusals and endings name tracks by identity (the Lenses constraint)', () => {
  const merged: SimEvent = { tick: 400, kind: { TrackRenamed: { old: { origin: 12, seq: 3 }, new: { origin: 7, seq: 2 }, number: 41, retired: 39 } } };
  const refusal = 'invalid operator input: SetTrackPriority.track T12.3 is not in the operator picture';
  const orders = [order(1, high(true), 200, 201), order(2, high(true), 300, null, refusal)];
  const events = [confirmed, applied(201, high(true)), merged];
  const own = orderCards(orders, events, 500, 10, true);
  expect(JSON.stringify(own)).not.toMatch(/\bT\d{3}\b/);
  expect(own.map((c) => [c.title, c.detail])).toEqual([
    ['High priority · D12·#3', 'D12·#3 is not in the operator picture'],
    ['High priority · D12·#3', 'its track merged into D7·#2 at T+00:40'],
  ]);
  // The positive control: the operator's names.
  expect(orderCards(orders, events, 500, 10).map((c) => c.detail)).toEqual(['T039 is not in the operator picture', 'its track merged into T041 at T+00:40']);
});

test('high priority ends when it is cleared, or its track drops or merges away', () => {
  const set = [order(1, high(true), 200, 201)];
  const cleared = orderCards(set, [confirmed, applied(201, high(true)), applied(400, high(false))], 500, 10)[0];
  expect([cleared.state, cleared.detail, cleared.past]).toEqual(['ended', 'high priority cleared at T+00:40', 'sent T+00:20 · at station T+00:20']);
  const dropped: SimEvent = { tick: 450, kind: { TrackDropped: { track: { origin: 12, seq: 3 }, number: 39, last_measured: { e: 0, n: 0, tick: 150 }, neighbor: null } } };
  expect(orderCards(set, [confirmed, applied(201, high(true)), dropped], 500, 10)[0].detail).toBe('its track dropped at T+00:45');
  expect(orderCards(set, [confirmed, applied(201, high(true))], 300, 10)[0].state).toBe('at-station');
});
```
`store.test.ts`:
```ts
test('every input sent is an order: scheduled, refused with its words, and dropped by a branch before its tick (C12)', async () => {
  useStore.getState().setSession(transportScheduling([501, new Error('invalid operator input: area outside the tile')]), fakeSession());
  await useStore.getState().sendInput(watchInput());
  await useStore.getState().sendInput(watchInput());
  expect(useStore.getState().orders.map((o) => [o.tick, o.refused !== null])).toEqual([[501, false], [null, true]]);
  // An order's id is its pending entry's (`pendingSeq + 1`), which no session resets: read relative to the first.
  const [first, second] = useStore.getState().orders.map((o) => o.id);
  expect(second).toBe(first + 1);
  useStore.getState().resetEvents([], 400);
  expect(useStore.getState().orders.map((o) => o.id)).toEqual([second]);
});
```
(`transportScheduling` answers each `send` with the next value, resolving a tick or rejecting an error, as the file's pending
tests build their transports with `transportWith`.) `flight.test.ts` (its import from `./flight` gains `boxOf`):
```ts
test("a polygon's box is the one goal an area's row, its order card and a jump to its input fly to (D5)", () => {
  expect(boxOf([{ e: 100, n: 100 }, { e: 300, n: 100 }, { e: 300, n: 400 }])).toEqual({ kind: 'box', e0: 100, n0: 100, e1: 300, n1: 400 });
});
```
`Panel.test.ts`: the slot panels' titles expect `['alerts', 'areas', 'drones', 'orders', 'tracks']`. `pace.test.ts`: the
quiet values gain `orders: [{}]`. `keys.test.ts`: `o` is bound once.

Run: `cd web && npm test -- orders store pace keys flight Panel`
Expected: FAIL.

- [ ] **Step 2: Implement**

Create `web/src/ui/orders.ts`:
```ts
import { boxOf } from '../scene/flight';
import type { OperatorInput, SimEvent } from '../transport/types';
import type { AlertGo } from './alerts';
import { formatClock } from './format';
import { sameInput } from './intent';
import { priorityLabel } from './priority';
import { refusalText } from './refusal';
import { type NumberIndex, lensName, numberIndex } from './trackNames';

/*
 * The orders log (design §4.10, F30; C12): one card per operator input sent this session, from the store's record joined to
 * the event log at the tick shown. Pure. M2b adds receipts (`RECEIVED 31/50`, `DONE`), M3 acceptance and drafts.
 */

/** An operator input sent this session and what became of it (the store's `orders`). */
export interface OrderRecord {
  id: number;
  input: OperatorInput;
  /** The tick shown when it was sent. */
  sent: number;
  /** The tick the worker scheduled it for; null until then, and for a refusal. */
  tick: number | null;
  /** The engine's reason for refusing it, as it gave it (the card words it with `refusalText`, in the lens's names), or null. */
  refused: string | null;
}

export type OrderState = 'sent' | 'at-station' | 'refused' | 'ended';
export const ORDER_CHIP: Readonly<Record<OrderState, string>> = { sent: 'SENT', 'at-station': 'AT STATION', refused: 'REFUSED', ended: 'ENDED' };

export interface OrderCard {
  id: number;
  title: string;
  state: OrderState;
  /** The states before the current one and when, in muted words beside the chip. */
  past: string;
  /** The refusal's words, or what ended it; null otherwise. */
  detail: string | null;
  /** Sent after the tick shown (after a seek back): muted, `AHEAD`. */
  ahead: boolean;
  go: AlertGo | null;
}

/**
 * When high priority on number `number`, applied at `from`, ended by `tick`, and why: cleared, or its track dropped or merged
 * (the survivor named as the lens names it, `lensName`: by number, or under View as, `own`, by its identity).
 */
function endOf(events: SimEvent[], index: NumberIndex, number: number, from: number, tick: number, hz: number, own: boolean): { at: number; why: string } | null {
  for (const e of events) {
    if (e.tick <= from || e.tick > tick) continue;
    const k = e.kind;
    if ('TrackDropped' in k && k.TrackDropped.number === number) return { at: e.tick, why: `its track dropped at ${formatClock(e.tick, hz)}` };
    if ('TrackRenamed' in k && k.TrackRenamed.retired === number) {
      const into = lensName(own)(k.TrackRenamed.new, k.TrackRenamed.number);
      return { at: e.tick, why: `its track merged into ${into} at ${formatClock(e.tick, hz)}` };
    }
    if ('OperatorInput' in k && 'SetTrackPriority' in k.OperatorInput && !k.OperatorInput.SetTrackPriority.high && index.at(k.OperatorInput.SetTrackPriority.track, e.tick) === number) {
      return { at: e.tick, why: `high priority cleared at ${formatClock(e.tick, hz)}` };
    }
  }
  return null;
}

function cardOf(o: OrderRecord, events: SimEvent[], index: NumberIndex, tick: number, hz: number, own: boolean): OrderCard {
  const i = o.input;
  const applied = o.tick === null ? undefined : events.find((e) => e.tick === o.tick && 'OperatorInput' in e.kind && sameInput(e.kind.OperatorInput, i));
  const appliedAt = applied !== undefined && applied.tick <= tick ? applied.tick : null;
  let title = 'Patrol area';
  let go: AlertGo | null = null;
  let end: { at: number; why: string } | null = null;
  // The track an input names, as the lens names it: the refusal's words take it too.
  let name: string | undefined;
  if ('AddWatchArea' in i) {
    const a = i.AddWatchArea;
    title = `Watch area · ${a.name} · ${priorityLabel(a.priority)}`;
    go = boxOf(a.polygon);
  } else if ('SetTrackPriority' in i) {
    const { track, high } = i.SetTrackPriority;
    const number = index.at(track, o.tick ?? o.sent);
    name = lensName(own)(track, number);
    title = `${high ? 'High priority' : 'Clear high priority'} · ${name}`;
    go = number === null ? null : { kind: 'number', number };
    if (high && number !== null && appliedAt !== null) end = endOf(events, index, number, appliedAt, tick, hz, own);
  }
  const state: OrderState = o.refused !== null ? 'refused' : end !== null ? 'ended' : appliedAt !== null ? 'at-station' : 'sent';
  const past = [state !== 'sent' ? `sent ${formatClock(o.sent, hz)}` : '', state === 'ended' ? `at station ${formatClock(appliedAt!, hz)}` : ''].filter((x) => x !== '').join(' · ');
  const detail = o.refused !== null ? refusalText(o.refused, name) : (end?.why ?? null);
  return { id: o.id, title, state, past, detail, ahead: o.sent > tick, go };
}

/**
 * The Orders panel's cards at `tick`, newest first (design §4.10). Under View as (`own`) every track is named by its
 * identity, never by station number (the Lenses constraint); the cards and their states are the same.
 */
export function orderCards(orders: readonly OrderRecord[], events: SimEvent[], tick: number, hz: number, own = false): OrderCard[] {
  const index = numberIndex(events);
  return orders.map((o) => cardOf(o, events, index, tick, hz, own)).reverse();
}

/** The orders in progress (the rail's badge): sent, not yet at the station, and not ahead of the tick shown. */
export function inProgress(cards: readonly OrderCard[]): number {
  return cards.filter((c) => c.state === 'sent' && !c.ahead).length;
}
```
`store.ts`: `orders: OrderRecord[]` ("every input sent this session, with what became of it: the Orders panel's record
(C12); the map draws pending geometry from `pending`, so the canvas never reads this"), `[]` at the start and in
`setSession`. `sendInput` appends `{ id, input, sent: curr?.tick ?? 0, tick: null, refused: null }` beside its pending entry,
`id` the pending entry's own (`pendingSeq + 1`; verified at `e3eb553`: `setSession` resets `pending` but not `pendingSeq`,
so ids never restart, and an old session's late answer, which `sendInput` matches by id, never reaches a new session's
order), sets `tick` where it schedules the pending one, and sets `refused` to the engine's reason as it came
(`e instanceof Error ? e.message : String(e)`), the message its toast words with `refusalText` (the toast stays, named as
SYNC B7 names it under View as). A reason worded once would keep the lens it was refused in: a refusal made in Picture
would read `T039` after a switch to View as. `resetEvents(events, tick)` also keeps `orders.filter((o) => o.tick === null || o.tick <= tick)`;
`applyBranch` counts the orders it discards first and its notice reads
`Timeline branched at T+05:00; the earlier future is discarded, with 2 orders` (the tail only when any; `order` for one).
`pace.ts` `QUIET_KEYS` gains `'orders'`.

`icons.tsx`: `export const OrdersIcon = stroked(<><rect x="3" y="2.5" width="10" height="11" rx="1" /><path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" /></>);`.
`lists.ts`: `SlotPanel` gains `'orders'`; `ListPanel.tsx`'s `TITLES` gains `orders: 'Orders'`.

`scene/flight.ts`, beside `FlyGoal`, the polygon's box written once (D5): the Areas list's rows (`areaModel`, whose
`lists.ts:240–241` pair of lines it replaces with `const go = boxOf(p);`), the order cards and Task 10's jumps read it:
```ts
/** The box a fly frames for a polygon (an area, an area order, a jump to an area input): its bounds, written once. */
export function boxOf(polygon: readonly { e: number; n: number }[]): Extract<FlyGoal, { kind: 'box' }> {
  const [es, ns] = [polygon.map((v) => v.e), polygon.map((v) => v.n)];
  return { kind: 'box', e0: Math.min(...es), n0: Math.min(...ns), e1: Math.max(...es), n1: Math.max(...ns) };
}
```

Create `web/src/ui/OrdersPanel.tsx`: the list slot's head (`Orders` and the in-progress count, `data-testid="orders-count"`),
then one card per `orderCards(s.orders, s.events, s.landed ?? 0, hz, s.lens === 'view')`, sampled with `useSampled` at
`FIGURE_HZ` (the Render-on-demand constraint) and read again at once on the key `` `${orders.length}:${seeks}:${lens}` ``:
a new order, a seek landed (`seeks`, as `ListPanel` reads it, SYNC B7 (4)) or a lens switch. Never on `landed`, which
moves on every frame while playing and would resample at the frame rate; an order's schedule or refusal shows at the next
2 Hz read.
```tsx
function OrderCardView({ c }: { c: OrderCard }) {
  return (
    <li className={c.ahead ? 'order-card ahead' : 'order-card'} data-testid="order-card" data-state={c.state}>
      <div className="line1">
        <span className="order-title">{c.title}</span>
        <span className="spacer" />
        <button type="button" className="icon-button quiet" aria-label={`Go to ${c.title}`} title="Go to" disabled={c.go === null} onClick={() => c.go && goTo(c.go)}>
          <CenterOnIcon />
        </button>
      </div>
      <div className="line2">
        <span className={c.state === 'refused' ? 'chip attention' : 'chip neutral filled'} data-testid="order-chip">{c.ahead ? 'AHEAD' : ORDER_CHIP[c.state]}</span>
        {c.past && <span className="past muted">{c.past}</span>}
      </div>
      {c.detail && <div className="detail">{c.detail}</div>}
    </li>
  );
}
```
(`REFUSED` is outlined in the attention ink, as notes §4.1's chips say; every other state a filled neutral chip on
`--panel-raised`.) The panel with no orders reads `No orders sent this session`. `SlotPanel.tsx` renders it for
`'orders'`. `ToolRail.tsx` adds Orders after Alerts (`data-panel="orders"`), its badge the in-progress count in Mono 12
(`data-testid="rail-orders"`), its press `togglePanel('orders')`; `keys.ts` binds
`{ key: 'o', label: 'The Orders panel', run: () => togglePanel('orders') }` and drops `o` from `KEY_PLAN`. `app.css`: `.order-card` (12 px padding, a `--line` rule between cards), `.order-card.ahead`
words in `--muted`, `.past` 12 px.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke tests**

Extend **an operator draws a watch area and sets a track to high priority, each pending until the ground station applies
it**: its title gains `; each is an order card that reads SENT, then AT STATION (F30)`; once the area is placed it presses
`o` and checks the newest card's chip `SENT` (while pending) and then `AT STATION` (polled), and the high-priority card
likewise. Extend **an input the engine refuses** (the "degenerate outline" test, `smoke.spec.ts:1179`): after its refusal
notice, the Orders panel's newest card reads `REFUSED` with the same words. That test has no timeout of its own (it runs
under the config's 60 s), so it gains one at its head, as the Tests constraint asks of every lengthened test:
```ts
  // (est.) 12 s here: the load, the drawing refused, the input refused and the Orders panel. Re-timed from the slowest of three runs.
  test.setTimeout(onCi(ciTimeout(12_000)));
```
Run both three times for the timing; the watch-area test's timeout comment is re-timed, and the refusal test's `(est.)`
figure replaced by its measured one.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/orders.ts web/src/ui/orders.test.ts web/src/ui/OrdersPanel.tsx web/src/state/store.ts web/src/state/store.test.ts web/src/scene/pace.ts web/src/scene/pace.test.ts web/src/scene/flight.ts web/src/scene/flight.test.ts web/src/ui/ToolRail.tsx web/src/ui/SlotPanel.tsx web/src/ui/lists.ts web/src/ui/ListPanel.tsx web/src/ui/Panel.test.ts web/src/ui/keys.ts web/src/ui/keys.test.ts web/src/ui/icons.tsx web/src/ui/app.css web/e2e/smoke.spec.ts
git commit -m "feat(web): the orders log: one card per input sent, SENT to AT STATION, refusals in M1d's words, high priority ENDED when cleared or its track goes; a branch says how many it discards; O opens it"
```
The report gives the bundle delta (the Bundle constraint).

---

### Task 10: The timeline's three lanes, and jumps to a loss or an area

Design §4.3 (F32), notes §4.1, C10, C16. The event strip becomes three 8 px lanes above the slider: **Tracks**
(confirmations in track yellow, a lost track as a small red square, a likely duplicate as a muted tick), **Custody**
(handoffs in friendly blue) and **Orders** (inputs applied, in `--intent`). Below 720 px tall they fold into one strip.
Hovering a lane with no mark names it in the notice line; the keys list names them top to bottom. A jump to a loss opens its
entry and frames its last position; to an area input, the Orders panel and the area (M1.5b R13's carry), through M1.5b's
`jumpTo` (`ui/jump.ts`). Those actions run only outside View as (the Lenses constraint): under View as a jump selects what
the viewed drone knows (`viewedTarget`, landed) and nothing more.

**Files:**
- Modify: `web/src/ui/{timelineMath.ts,timelineMath.test.ts,jump.ts,jump.test.ts,EventStrip.tsx,Timeline.tsx,Overlays.tsx,
  app.css}` (`Overlays.tsx` holds the keys list and its legend; `Timeline.tsx` the `.scrub` container the lanes' height is
  set on), `web/src/scene/palette.ts` (a comment), `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `markOf`, `stripX`, `eventsToDraw`, `MARK_INK`, `MARK_NAMES`, `describe`'s `own`; `jumpTarget` and its six
  assertions, `jumpTo` and `viewedTarget` in `ui/jump.ts` (SYNC B4, landed); `focusAlert`, `openPanel` (Task 7: it opens and
  never collapses, so a jump to an area input with Orders open keeps it open); `boxOf` (Task 9); `flyTo`, `FlyGoal`;
  `useViewport`, `FRAME.shortBelowPx`; `numberName`.
- Produces: `Mark` gains `'duplicate'`; `Lane`, `LANES`, `LANE_OF`, `LANE_NAMES`, `LANE_PX`, `LANE_GAP_PX`, `DROP_PX`,
  `laneBox(mark, lanes, heightPx)`, `laneAt(y, lanes, heightPx)`, `marksInAppended(events, from)`; `jumpTarget`'s
  `alert: string | null` and `frame: FlyGoal | null`; the `--lanes-h` custom property.

- [ ] **Step 1: Write the failing tests**

`timelineMath.test.ts`; the six existing `jumpTarget` expectations (`:144, 149, 155, 157, 165, 166`, each
`toEqual({ select, drones })`) gain `alert: null, frame: null`, since the result now carries both:
```ts
test('each mark has its lane: a loss is a drop, a likely duplicate its own mark; the strip folds to one lane on a short screen (F32; C10)', () => {
  const drop = (neighbor: { number: number; distance_m: number } | null): SimEvent => ({ tick: 400, kind: { TrackDropped: { track: { origin: 1, seq: 1 }, number: 41, last_measured: { e: 0, n: 0, tick: 100 }, neighbor } } });
  expect([markOf(drop(null)), markOf(drop({ number: 39, distance_m: 40 }))]).toEqual(['drop', 'duplicate']);
  expect(LANES).toEqual(['tracks', 'custody', 'orders']);
  expect([LANE_OF.detection, LANE_OF.drop, LANE_OF.duplicate, LANE_OF.handoff, LANE_OF.input]).toEqual(['tracks', 'tracks', 'tracks', 'custody', 'orders']);
  // Three 8 px lanes 2 px apart in a 28 px strip; a drop a 6 px square centered in its lane; one lane fills a 12 px strip.
  expect([laneBox('handoff', 3, 28), laneBox('drop', 3, 28), laneBox('input', 1, 12)]).toEqual([
    { top: 10, height: 8, width: null },
    { top: 1, height: 6, width: 6 },
    { top: 2, height: 8, width: null },
  ]);
  // The lane under a pointer: y 0–8 Tracks, 10–18 Custody, 20–28 Orders, the 2 px gaps none; one lane holds everything.
  expect([laneAt(4, 3, 28), laneAt(9, 3, 28), laneAt(14, 3, 28), laneAt(27, 3, 28), laneAt(6, 1, 12)]).toEqual(['tracks', null, 'custody', 'orders', null]);
  // Under View as a likely duplicate's neighbor is named by no number.
  expect([describe(drop({ number: 39, distance_m: 40 }), () => 41), describe(drop({ number: 39, distance_m: 40 }), () => 41, true)]).toEqual(['T041 dropped · likely duplicate of T039', 'D1·#1 dropped · likely duplicate']);
});

test('a jump to a lost track opens its entry and frames its last position; to an area input, the area (C16)', () => {
  const lost: SimEvent = { tick: 400, kind: { TrackDropped: { track: { origin: 1, seq: 1 }, number: 41, last_measured: { e: 1270, n: 645, tick: 100 }, neighbor: null } } };
  expect(jumpTarget([lost], 400)).toMatchObject({ select: null, alert: 'lost:41:400', frame: { kind: 'point', e: 1270, n: 645 } });
  const area: SimEvent = { tick: 500, kind: { OperatorInput: { AddWatchArea: { name: 'R', priority: 1, polygon: [{ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 20 }] } } } };
  expect(jumpTarget([area], 500)).toMatchObject({ select: null, alert: null, frame: { kind: 'box', e0: 0, n0: 0, e1: 10, n1: 20 } });
});

test('an appended run of events with no mark needs no redraw of the strip', () => {
  const met: SimEvent = { tick: 10, kind: { CustodyMet: { track: { origin: 1, seq: 1 }, number: 39 } } };
  const confirmed: SimEvent = { tick: 11, kind: { TrackConfirmed: { track: { origin: 1, seq: 1 }, number: 39 } } };
  expect([marksInAppended([confirmed, met], 1), marksInAppended([met, confirmed], 1)]).toEqual([false, true]);
});
```
`jump.test.ts`: its log's drop at 900 carries Task 1's placeholder, `last_measured: { e: 0, n: 0, tick: 600 }, neighbor:
null`; this task sets it to `last_measured: { e: 1270, n: 645, tick: 600 }`, the position the test below frames. The file
has no mock of the camera rig at `e3eb553` (`jump.ts` imports `flyTo` from this task on), so it adds one beside its
imports, `vi.mock('../scene/CameraRig', () => ({ flyTo: vi.fn() }));`, and:
```ts
test('a jump to a drop opens its entry and frames its last position; under View as it does neither (the Lenses constraint)', async () => {
  const { flyTo } = await import('../scene/CameraRig');
  useStore.setState({ listPanel: 'tracks', alertFocus: null });
  await jumpTo(900);
  expect([useStore.getState().listPanel, useStore.getState().alertFocus]).toEqual(['alerts', 'lost:41:900']);
  expect(flyTo).toHaveBeenLastCalledWith({ kind: 'point', e: 1270, n: 645 });
  vi.mocked(flyTo).mockClear();
  useStore.setState({ lens: 'view', viewDrone: 12, listPanel: 'tracks', alertFocus: null, selection: { kind: 'drone', id: 12 } });
  await jumpTo(900);
  expect([useStore.getState().listPanel, useStore.getState().alertFocus, useStore.getState().lens]).toEqual(['tracks', null, 'view']);
  expect(flyTo).not.toHaveBeenCalled();
});
```
Run: `cd web && npm test -- timelineMath jump`
Expected: FAIL.

- [ ] **Step 2: Implement**

`timelineMath.ts`:
```ts
/** What an event is on the strip: a detection, a handoff, a drop (lost), a likely duplicate's drop, or an operator input. */
export type Mark = 'detection' | 'handoff' | 'drop' | 'duplicate' | 'input';

/** The timeline's lanes, top to bottom (design §4.3, F32); M2 adds Comms and Exercise. */
export type Lane = 'tracks' | 'custody' | 'orders';
export const LANES: readonly Lane[] = ['tracks', 'custody', 'orders'];
export const LANE_OF: Readonly<Record<Mark, Lane>> = { detection: 'tracks', drop: 'tracks', duplicate: 'tracks', handoff: 'custody', input: 'orders' };
/** Each lane's name: the notice line shows it on a hover, and the keys list names them top to bottom (notes §4.1). */
export const LANE_NAMES: Readonly<Record<Lane, string>> = {
  tracks: 'Tracks lane: confirmations; a red square where a track was lost',
  custody: 'Custody lane: handoffs between drones',
  orders: 'Orders lane: operator inputs the station applied',
};
/** A lane's height and the gap between lanes, CSS px; a lost track's square, CSS px. */
export const LANE_PX = 8;
export const LANE_GAP_PX = 2;
export const DROP_PX = 6;

/** Where mark `mark` draws in a strip of `lanes` lanes, `heightPx` tall, CSS px: its top, its height, and its width (null: the mark's line width). */
export function laneBox(mark: Mark, lanes: number, heightPx: number): { top: number; height: number; width: number | null } {
  const lane = lanes === 1 ? 0 : LANES.indexOf(LANE_OF[mark]);
  const top = lanes === 1 ? (heightPx - LANE_PX) / 2 : lane * (LANE_PX + LANE_GAP_PX);
  return mark === 'drop' ? { top: top + (LANE_PX - DROP_PX) / 2, height: DROP_PX, width: DROP_PX } : { top, height: LANE_PX, width: null };
}

/** The lane at `y` px down a strip of `lanes` lanes: null in a gap, and with one lane, where no lane is named. */
export function laneAt(y: number, lanes: number, heightPx: number): Lane | null {
  if (lanes === 1 || y < 0 || y > heightPx) return null;
  const i = Math.floor(y / (LANE_PX + LANE_GAP_PX));
  return i < LANES.length && y - i * (LANE_PX + LANE_GAP_PX) <= LANE_PX ? LANES[i] : null;
}

/** Whether any of `events` from `from` on is a mark: a run of transition events alone draws nothing new on the strip. */
export function marksInAppended(events: SimEvent[], from: number): boolean {
  for (let i = from; i < events.length; i++) if (markOf(events[i]) !== null) return true;
  return false;
}
```
(`laneAt(27, 3, 28)`: `Math.floor(27 / 10)` is lane 2, 7 px into it, ≤ 8: Orders; `laneAt(9, 3, 28)`: lane 0, 9 px in,
past its 8: the gap.) `markOf`: `if ('TrackDropped' in k) return k.TrackDropped.neighbor === null ? 'drop' : 'duplicate';`.
`MARK_NAMES` gains `duplicate: 'Track dropped: likely duplicate'` and `input` becomes `'Operator input applied'`; the keys
list's legend (`Overlays.tsx`) reads `MARK_NAMES` and `MARK_INK` as it does, so it gains the duplicate's row and the new
words, and no test reads the legend's words (`grep -n "Operator input" web/e2e` finds none at `048b519`). `describe` adds,
to a drop with a neighbor, `` ` · likely duplicate of ${numberName(neighbor.number)}` `` in the operator's lenses and
`' · likely duplicate'` under View as (`own`), so no station number reaches that lens.

`jumpTarget` (SYNC B4) gains, for the first marked event, after its `select` branches:
```ts
  let alert: string | null = null;
  let frame: FlyGoal | null = null;
  if (k && 'TrackDropped' in k && k.TrackDropped.neighbor === null) {
    alert = `lost:${k.TrackDropped.number}:${tick}`;
    frame = { kind: 'point', e: k.TrackDropped.last_measured.e, n: k.TrackDropped.last_measured.n };
  } else if (k && 'OperatorInput' in k && 'AddWatchArea' in k.OperatorInput) {
    frame = boxOf(k.OperatorInput.AddWatchArea.polygon);
  }
```
returning `{ select, drones, alert, frame }` (its type `{ select: Selection | null; drones: number[]; alert: string | null;
frame: FlyGoal | null }`, its comment's "keep its result's shape" now "M1.5c added `alert` and `frame`"), importing
`type FlyGoal` and `boxOf` from `../scene/flight`.

`jump.ts`'s `jumpTo`, once the seek lands (after its `if (!now) return;`), runs the new actions in the operator's lenses
only, before its View-as narrowing:
```ts
  // A loss opens its entry and frames its last position; an area input opens Orders and frames the area (C16). Station
  // knowledge, so only outside View as (the Lenses constraint), where the jump selects what the drone knows and no more.
  if (now.lens !== 'view') {
    if (target.alert) now.focusAlert(target.alert);
    else if (target.frame?.kind === 'box') openPanel('orders');
    if (target.frame) flyTo(target.frame);
  }
```
(importing `flyTo` from `../scene/CameraRig` and `openPanel` from `./ToolRail`).

`EventStrip.tsx`:
- `MARK_INK` gains `duplicate: COLORS.boundary` (the muted ink, a tick) and `input` becomes `COLORS.intent` (design §4.3:
  orders in `--intent`); `palette.ts`'s `selection` comment drops "and operator inputs on the timeline".
- `Marks` takes `lanes` (`useViewport().height < FRAME.shortBelowPx ? 1 : LANES.length`), its height
  `lanes > 1 ? lanes * LANE_PX + (lanes - 1) * LANE_GAP_PX : 12` (28 or 12 CSS px with three lanes; derived from `LANES` so a later lane is one entry in `LANES`, `LANE_OF` and `LANE_NAMES`, with no layout constant to change), and draws each mark at `laneBox(mark, lanes, height)`
  in device pixels: a drop a filled square, the rest `LINE_PX.eventMark` wide; the canvas carries `data-lanes`. A draw plan
  that only appends (`!plan.clear`) and whose appended events hold no mark (`!marksInAppended(events, plan.from)`) takes the
  new list as drawn and returns before drawing: the transition events arrive far more often than marks, and each would
  otherwise run a drawing pass over nothing (`data-draws` counts only real passes).
- `MarkButtons` places each button at its first event's `laneBox` (inline `top` and `height`), so its focus ring rings
  the mark in its lane.
- The hover is lane-aware: `nearest(x, y, width, duration, lanes)` takes only marks within `HOVER_PX` whose lane is
  `laneAt(y, lanes, height)` when three lanes show (any lane with one); with no such mark over a lane, the tip is that
  lane's name (the tip and the jump notice keep taking turns in the notice line: D1).
- `Timeline.tsx` sets `--lanes-h` on `.scrub`, beside `--thumb`: `${lanes === 3 ? 28 : 12}px`, from the same viewport test.
  `app.css`: `.event-strip` and its canvas take `height: var(--lanes-h)`; `.scrub .head-mark`'s `top` becomes
  `calc(var(--lanes-h) + 2px)`; `.strip-marks button` loses its fixed `top: 0` and `height: 12px` (set inline);
  `.strip-tip`'s `top` becomes `calc(var(--lanes-h) + 2px + var(--thumb) + 2px)`. (`--strip-h` is the status strip's
  height, `layout.ts`: the lanes take a name of their own.)
- The keys list's legend (`Overlays.tsx`) lists the three lanes top to bottom with `LANE_NAMES` before the marks' swatches.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: The smoke tests**

Extend **the HUD sums up custody and the timeline marks and steps through events**: at 1600 × 900 the strip's canvas has
`data-lanes="3"` and is 28 px tall; it then hovers the Orders lane (24 px down the strip) at a tick that holds no mark in any
lane, found from the log as the first whole tick past the first marked one with no marked event within 8 strip pixels
(`stripX` of each marked tick against the hovered x), and expects `Orders lane: operator inputs the station applied` in the
notice line. Extend **the laptop's strip**: at 1366 × 630 the canvas has `data-lanes="1"` and is 12 px tall, and the
timeline still fits its 56 px. Extend **the event strip neither re-renders nor redraws its marks on frames without new
events**: after its frames without events, a frame whose one new event is a `CustodyMet` renders the strip once more (the
log changed) and draws nothing (`data-draws` unchanged); its closing `TrackConfirmed` frame then draws once, as now. Run
each three times; each timeout comment is re-timed.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/timelineMath.ts web/src/ui/timelineMath.test.ts web/src/ui/jump.ts web/src/ui/jump.test.ts web/src/ui/EventStrip.tsx web/src/ui/Timeline.tsx web/src/ui/Overlays.tsx web/src/ui/app.css web/src/scene/palette.ts web/e2e/smoke.spec.ts
git commit -m "feat(web): the timeline's three lanes, tracks with the lost track's red square, custody and orders, folded to one on a short screen; a jump to a loss opens its entry, to an area its order, outside View as"
```
The report gives the bundle delta (the Bundle constraint).

---

### Task 11: Truth salience: the untracked vehicle as the most salient mark in Truth

Design §4.5's ghosts and cold visitor #6. A tracked ghost stays a solid 1.5 px hollow quatrefoil in `--truth`, under the
picture's symbols (C9); an untracked one (no operator track holds it, by the evaluator's rule) is the 2.5 px, 30 %-filled
cell, drawn once, over every picture symbol, never dimmed, labeled `V8` / `NOT IN PICTURE` just below a selected or
`HIGH` label, with the solver's cover fallback. Those the solver cannot place, or that lie off the visible stage, are
counted in the lens bar (`2 not in picture`, in `StageChrome.tsx`), whose box keeps the width of its longest text (Review
Focus 3), and never as hidden alerts: the lens bar's count is where an untracked vehicle out of sight is reported. A
ghost's name never dims, which closes D3's pinned 4.17:1 limit.

M1.5b Task 4's review m-9 (a "Not in the picture" row sets no hover, so its ghost is not ringed; a hovered entity under the
list gets an invisible ring) is not built here: a ghost has no selection kind (C7 keeps the selection two-kind), and a ring
under the list needs the off-screen chevron's reasoning. It goes to M1.5d's focus and hover audit, named in the release
note's carries (Task 16).

**Files:**
- Modify: `web/src/scene/{Symbols.tsx,Symbols.test.ts,marks.ts}`, `web/src/ui/{labels.ts,labels.test.ts,LabelLayer.tsx,
  LabelLayer.test.ts,StageChrome.tsx,lists.ts,app.css}`, `web/src/readability.test.ts`, `web/e2e/readability.spec.ts`.

**Interfaces:**
- Consumes: `cellOf('ghost-untracked')`, `LINE_PX.symbolGhostUntracked` (Task 3); `MARK.ghost`; `COVER_PRIORITY` (6);
  `PRIORITY.alert` (6); the lens bar `.lens-bar` in `StageChrome.tsx` (landed; `LensSwitch.tsx` renders only the segmented
  control); the session's `scenario.vehicles.count`.
- Produces: `GHOST_RELATED = 1`, `GHOST_UNTRACKED = 2` (a ghost mark's `state` bits); `PRIORITY.untracked = 7`;
  `ghostLabel(vehicle, untracked?)`; `countsHidden(priority)`; `LabelState.untracked`, `LabelState.untrackedHidden` and
  `LabelState.shownUntracked` (the count the driver last wrote into the lens bar); the lens bar's `[data-untracked-count]`.

- [ ] **Step 1: Write the failing tests**

`labels.test.ts`:
```ts
test('an untracked ghost reads V8 · NOT IN PICTURE, just below a selected or HIGH label; a tracked one V4 at the lowest (design §4.5)', () => {
  expect(ghostLabel(7, true)).toEqual({ line1: 'V8', mono: true, line2: 'NOT IN PICTURE', tone: 'truth', priority: PRIORITY.untracked });
  expect(ghostLabel(3)).toEqual({ line1: 'V4', mono: true, line2: '', tone: 'truth', priority: PRIORITY.ghost });
  expect(PRIORITY.high > PRIORITY.untracked && PRIORITY.untracked > PRIORITY.alert).toBe(true);
});
```
`LabelLayer.test.ts` (a `ghost(v, x, y, untracked = false)` helper beside `drone` and `track`: a `MARK.ghost` mark whose
`state` carries `GHOST_UNTRACKED` when asked, its cell the untracked or the tracked ghost's):
```ts
test("a ghost's name never dims; an untracked ghost keeps its label at the far tier (design §4.5; D3)", () => {
  const st = newLabelState(measure);
  const m = scene([ghost(0, 300, 300, true), ghost(1, 340, 300), track(1, 5, 320, 300, true)]);
  const dimOf = (key: number) => st.dim[st.keys.indexOf(key)] === 1;
  frame(st, m, 'far', 0, { kind: 'track', origin: 1, seq: 5 });
  expect(labelsOf(st, 'ghost').map((l) => [l.text.line1, dimOf(l.key)])).toEqual([['V1', false]]);
  frame(st, m, 'near', 1, { kind: 'track', origin: 1, seq: 5 });
  expect(labelsOf(st, 'ghost').every((l) => !dimOf(l.key))).toBe(true);
  expect(st.untracked).toBe(1);
});

test('an untracked ghost that finds no place counts for the lens bar, never as a hidden alert (design §4.5; the Truth smoke reads hiddenHigh 0)', () => {
  expect([countsHidden(PRIORITY.alert), countsHidden(PRIORITY.high), countsHidden(PRIORITY.untracked), countsHidden(PRIORITY.held)]).toEqual([true, true, false, false]);
  const writes = { n: 0 };
  const pool = fakePool(writes);
  const host = node(writes) as unknown as HTMLElement;
  const st = newLabelState(measure);
  // A 30 px stage holds no two-line label: the ghost's finds no place.
  frame(st, scene([ghost(7, 15, 15, true)]), 'near', 0, null, 30, 30);
  writeLabels(st, pool, host, 'near');
  expect([st.b.slot[0], st.untrackedHidden, host.dataset.hiddenHigh]).toEqual([-1, 1, '0']);
});
```
`Symbols.test.ts`, on a frame of its own (`fullFrame()` has every vehicle untracked and every drone in custody, which
would make the order vacuous):
```ts
  test('in Truth an untracked vehicle draws its bold cell once, over every picture symbol, undimmed; a tracked one its own cell beneath them (C9)', () => {
    // Two vehicles, 0 held by track (1, 0) and 1 by none; that one track, unheld; two searching drones; nothing selected.
    const c = newFrameCache();
    c.trackCount = 1;
    [c.tracks[TRACK.origin], c.tracks[TRACK.seq]] = [1, 0];
    c.droneCount = c.fleetCount = 2;
    for (let i = 0; i < 2; i++) {
      [c.fleet[i * FLEET_STRIDE + FLEET.id], c.fleet[i * FLEET_STRIDE + FLEET.e], c.fleet[i * FLEET_STRIDE + FLEET.u]] = [i + 1, 100 * i, 500];
      c.drones[i * DRONE_STRIDE + DRONE.activity] = 2;
    }
    c.vehicleCount = 2;
    [c.vehicles[VEHICLE.holderOrigin], c.vehicles[VEHICLE.holderSeq]] = [1, 0];
    c.vehicles[VEHICLE_STRIDE + VEHICLE.holderOrigin] = -1;
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(true), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0 }, focusOn(c, null));
    const cells = Array.from({ length: w.finish() }, (_, i) => w.cell.getX(i));
    const [tracked, untracked] = [cells.indexOf(cellOf('ghost')), cells.indexOf(cellOf('ghost-untracked'))];
    expect([cells.filter((x) => x === cellOf('ghost')).length, cells.filter((x) => x === cellOf('ghost-untracked')).length]).toEqual([1, 1]);
    expect(tracked).toBeLessThan(cells.indexOf(trackCell({ held: false, high: false, mark: true })));
    expect(untracked).toBeGreaterThan(cells.lastIndexOf(droneCell('search')));
    expect(w.alpha.getX(untracked)).toBe(1);
  });
```
(Activity 2 is search; the unheld, fresh track carries the triangle at once.) `readability.test.ts`'s ghost-stroke test
(Task 3) stands; the D3 test drops its dimmed-ghost-name case (no ghost label is `.dim` now) and adds that a ghost's words
on the pill reach 4.5:1 over every ground (5.81:1, as before, undimmed).

Run: `cd web && npm test -- labels LabelLayer Symbols readability`
Expected: FAIL.

- [ ] **Step 2: Implement**

`marks.ts`: `export const GHOST_RELATED = 1; export const GHOST_UNTRACKED = 2;` (a ghost's `state` bits).
`labels.ts`: `PRIORITY.untracked: 7` ("an untracked ghost, design §4.5: just below a selected or HIGH label, hidden last
among the rest"), and
```ts
/** A truth ghost's label (design §4.5): `V4`, the evaluator's ink, the lowest priority; untracked, `V8` / `NOT IN PICTURE` at `PRIORITY.untracked`. */
export function ghostLabel(vehicle: number, untracked = false): LabelText {
  return { line1: `V${vehicle + 1}`, mono: true, line2: untracked ? 'NOT IN PICTURE' : '', tone: 'truth', priority: untracked ? PRIORITY.untracked : PRIORITY.ghost };
}
```
`Symbols.tsx` `writeSymbols`: the ghost loop, which today draws every vehicle, now skips the untracked ones
(`if (origin < 0) continue;`), with `state` `related ? GHOST_RELATED : 0`, so each vehicle draws once. After the lost marks
(Task 8) and before the selected symbol's redraw:
```ts
  // Untracked vehicles (design §4.5, cold visitor #6): the bold cell, over every picture symbol, never dimmed.
  for (let v = 0; v < c.vehicleCount; v++) {
    const o = v * VEHICLE_STRIDE;
    if (c.vehicles[o + VEHICLE.holderOrigin] >= 0) continue;
    w.put(c.vehicles[o + VEHICLE.e], c.vehicles[o + VEHICLE.u] + LIFT_M, -c.vehicles[o + VEHICLE.n], CELL.ghostUntracked, s.truth, 1, MARK.ghost, v, 0, GHOST_UNTRACKED);
  }
```
(`CELL.ghostUntracked = cellOf('ghost-untracked')`; the worst case is unchanged: still one ghost per vehicle.)
`LabelLayer.tsx`:
- `countsHidden`, the one rule for what `dropped` and `data-hidden-high` count:
  ```ts
  /** Whether a label left out counts as a hidden alert: alert priority or more, but an untracked ghost, which the lens bar counts instead (design §4.5). */
  export function countsHidden(priority: number): boolean {
    return priority >= PRIORITY.alert && priority !== PRIORITY.untracked;
  }
  ```
  read by `add` (its two `if (… >= PRIORITY.alert) st.dropped++` become `if (countsHidden(…)) st.dropped++`) and
  `writeLabels` (`if (i < b.count && countsHidden(st.base[i])) hiddenHigh++;`);
- before the `visible` check of each mark, an untracked ghost is counted: `if (kind === MARK.ghost && (m.state[k] & GHOST_UNTRACKED) !== 0) st.untracked++;`
  (`st.untracked` reset with the badges);
- the ghost branch: `const untracked = (m.state[k] & GHOST_UNTRACKED) !== 0;` skips the far tier only when tracked, keys
  its text `KEY.ghost + a`, makes it `ghostLabel(a, untracked)`, and calls `addFor(…, false)`: a ghost's name never dims;
- `writeLabels` counts the placed untracked labels (`b.slot[i] >= 0 && st.base[i] === PRIORITY.untracked`) and sets
  `st.untrackedHidden = st.untracked − placed`; the layer's driver (browser-only) writes it into the stage's
  `[data-untracked-count]` element when it changes (`st.shownUntracked`), its text `` `${n} not in picture` `` or empty, and
  looks the element up again only when the cached one is disconnected. `writeLabels` itself touches no document, so the
  unit test reads `st.untrackedHidden`.

`StageChrome.tsx`: in Truth the lens bar (`.lens-bar`, after the lens tag) holds the count, its box reserving the width of
its longest text (`12 not in picture` on Valley Watch, 17 characters, where `16ch` would not hold it), so it never changes
with its words:
```tsx
        {lens === 'truth' && (
          <span className="untracked-count">
            {/* The longest the count can read, unseen: the box keeps its width, so no label solve resizes the lens bar. */}
            <span className="reserve" aria-hidden="true">{`${declared} not in picture`}</span>
            <span data-untracked-count data-testid="untracked-count" />
          </span>
        )}
```
with `const declared = useStore((s) => s.session?.scenario.vehicles.count ?? 0);`. `app.css`:
`.untracked-count { display: inline-grid; } .untracked-count > span { grid-area: 1 / 1; white-space: nowrap; } .untracked-count .reserve { visibility: hidden; }`
(both spans share one grid cell, so the box is as wide as the reserved text whatever the live one reads, and the furniture
watcher never fires from a label solve). `lists.ts`: Truth's "Not in the picture" rows take the `ghost-untracked` glyph.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: Every untracked vehicle labeled or counted, over the whole run**

`readability.spec.ts`'s **hidden alerts over the whole run** test gains a Truth pass: in Truth, at its sampled ticks (with
the cover fallback on), the count of vehicles no track holds (`curr.vehicles`' holder −1) equals the labels reading
`NOT IN PICTURE` plus the number in `[data-untracked-count]` (0 when empty); it records the largest count it saw. Its
hidden-alert count is unchanged by the Truth pass: untracked ghosts never count there (`countsHidden`).
Run: `cd web && npm run build && READABILITY=1 npx playwright test --grep "@readability hidden alerts" --workers=1`.
Expected: PASS at every sampled tick. The smoke reference scenes' Truth check (`truth.hiddenHigh` is `'0'`,
`smoke.spec.ts:849`) still passes: run `npx playwright test e2e/smoke.spec.ts -g "reference scenes"`.

- [ ] **Step 4: Commit**

```bash
git add web/src/scene/Symbols.tsx web/src/scene/Symbols.test.ts web/src/scene/marks.ts web/src/ui/labels.ts web/src/ui/labels.test.ts web/src/ui/LabelLayer.tsx web/src/ui/LabelLayer.test.ts web/src/ui/StageChrome.tsx web/src/ui/lists.ts web/src/ui/app.css web/src/readability.test.ts web/e2e/readability.spec.ts
git commit -m "feat(web): Truth salience: an untracked vehicle in a bold filled frame over every symbol, labeled NOT IN PICTURE or counted in the lens bar; a ghost's name never dims"
```

---

### Task 12: The dead-reckoning tail (SYNC B2)

Ruling 4 and 2525D's dead-reckoning trailer (amplifier AI): once a track is stale, held or not, the part of its trail
since its last measurement, where the station's estimate coasts, draws dotted in its stale ink; the measured part stays
solid. "Old but still in the picture" and "lost" then differ by the
standard's own grammar. No frame data is new: the track's age gives the last
measurement, and M1.5b's trails already write each segment's end ticks (`spans`, SYNC B2, landed for this). It is the one
task that may slip to M1.5d (ruling 4); if it does, the contingency beside the SYNC table applies.

**Files:**
- Modify: `web/src/scene/{wideLines.ts,trailMath.ts,trailMath.test.ts,Trails.tsx,Trails.test.ts,sceneStats.ts,lineWidths.ts}`.

**Interfaces:**
- Consumes: `trailSegmentsInto`'s `spans` and `TrailBuffers.spans` (two ticks a segment: `[k * 2]` the newer end,
  `[k * 2 + 1]` the older), `trailsInto`, `trailsDue`, `TrailInputs`, `trailBuffers` (SYNC B2, landed); `isStale`;
  `scaleDashes`; `view.mpp`.
- Produces: `LINE_PX.deadReckoned` 1.5; `WideLineStyle.dynamicDash`, `WideLines.distances`, `segmentDistancesInto(w, count)`;
  `deadReckonedCount(spans, at, n, measuredTick)`; `DR_STYLE`; `DeadReckonedBuffers`, `deadReckonedBuffers(lines)`;
  `trailsInto(…, dr?)`; `TrailInputs.drDrawn`; `sceneStats.drSegments`.

- [ ] **Step 1: Write the failing tests**

`trailMath.test.ts`:
```ts
test("a stale track's dead-reckoned segments are those whose older end is at or after its last measurement (2525D AI; ruling 4)", () => {
  const data = new Float32Array(TRAIL_STRIDE).fill(NaN);
  data.set([7, 10, 50, 20, 50, 30, 50, 40, 50]); // number 7, samples at ticks 100, 90, 80 and 70
  const layer = { tick: 100, rows: 1, data };
  const [pos, alpha, spans] = [new Float32Array(60), new Float32Array(20), new Float64Array(20)];
  const n = trailSegmentsInto(pos, alpha, 0, layer, 0, 104, 5, 50, undefined, 10, () => 0, spans);
  // Each segment's older end (`spans[k * 2 + 1]`, SYNC B2): its sample's tick. The newer ends are 104, 100, 90, 80.
  expect(Array.from({ length: n }, (_, k) => spans[k * 2 + 1])).toEqual([100, 90, 80, 70]);
  // Last measured at tick 85: the segments ending at 100 and 90 are dead-reckoned; the one through 85 stays solid.
  expect([deadReckonedCount(spans, 0, n, 85), deadReckonedCount(spans, 0, n, 200), deadReckonedCount(spans, 0, n, 70)]).toEqual([2, 0, 4]);
});
```
`Trails.test.ts` (its `frame()`, `buffers()`, `ink()` and `flat`):
```ts
test("a stale track's segments since its last measurement move to the dotted layer in its own ink; the rest stay solid, each drawn once; View as draws neither (2525D AI; ruling 4)", () => {
  const out = buffers();
  const dr = deadReckonedBuffers(wideLines(MAX_TRACKS * TRAIL_SAMPLES, DR_STYLE));
  const c = frame();
  // T007 stale at the display tick 104, 10 s since measured: its last measurement at tick 104 − 100 = 4.
  c.tracks[TRACK.age] = 10;
  const data = new Float32Array(2 * TRAIL_STRIDE).fill(NaN);
  // T007 sampled at ticks 100, 90, …, 0 (eleven samples, e = 10 to 20); T009 once.
  data.set([7, ...Array.from({ length: 11 }, (_, s) => [10 + s, 50]).flat()], 0);
  data.set([9, 900, 890], TRAIL_STRIDE);
  const rows = newTrailRows();
  indexTrails(rows, { tick: 100, rows: 2, data });
  const f = newFocus();
  updateFocus(f, null, new Float32Array(0));
  // T007: the track to tick 100, then ten back to 0, eleven segments; the ten whose older end is at tick 4 or later are
  // dotted, and the last (tick 10 to 0) stays solid beside T009's one.
  expect([trailsInto(out, c, f, rows, [], 10, flat, dr), dr.count]).toEqual([2, 10]);
  expect(Array.from(out.positions.subarray(0, 6))).toEqual([19, 0, -50, 20, 0, -50]);
  expect(Array.from(dr.positions.subarray(0, 6))).toEqual([5, 0, -50, 10, 0, -50]);
  // In the stale ink, at the track's end full strength: the same mixes the solid layer takes.
  expect(Array.from(dr.colors.subarray(0, 3))).toEqual(ink(10, 1));
  c.lens = 'view';
  expect([trailsInto(out, c, f, rows, [], 10, flat, dr), dr.count]).toEqual([0, 0]);
});
```
Run: `cd web && npm test -- trailMath Trails`
Expected: FAIL.

- [ ] **Step 2: Implement**

`lineWidths.ts`: `/** A stale track's dead-reckoned trail (ruling 4): dotted at the trail's weight. */ deadReckoned: 1.5,`.

`wideLines.ts`: `WideLineStyle` gains `dynamicDash?: boolean` ("a dashed layer rewritten every frame: its distances are
written per segment by `segmentDistancesInto`, each segment's dashes starting afresh"), and `WideLines` gains
`distances: Float32Array | null`. In `wideLines`, when `style.dash && style.dynamicDash`:
```ts
    distances = new Float32Array(Math.max(1, capacity) * 2);
    const buffer = new InstancedInterleavedBuffer(distances, 2, 1);
    buffer.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('instanceDistanceStart', new InterleavedBufferAttribute(buffer, 1, 0));
    geometry.setAttribute('instanceDistanceEnd', new InterleavedBufferAttribute(buffer, 1, 1));
```
and:
```ts
/**
 * A dynamic dashed layer's line distances (the dead-reckoning tail): each of the first `count` segments from 0 to its length
 * in meters, so its dashes start afresh, written into the buffer `wideLines` made once (`computeLineDistances` would
 * allocate on every call). Call after rewriting the segments; allocates nothing.
 */
export function segmentDistancesInto(w: WideLines, count: number): void {
  const d = w.distances;
  if (d === null) return;
  const p = w.positions;
  for (let k = 0; k < count && k < w.capacity; k++) {
    const o = k * 6;
    const dx = p[o + 3] - p[o];
    const dy = p[o + 4] - p[o + 1];
    const dz = p[o + 5] - p[o + 2];
    d[k * 2] = 0;
    d[k * 2 + 1] = Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  (w.geometry.getAttribute('instanceDistanceStart') as InterleavedBufferAttribute).data.needsUpdate = true;
}
```
`trailMath.ts`, beside `trailSegmentsInto` (unchanged: its `spans` already carry what the split needs):
```ts
/**
 * How many of the `n` segments from `at` (newest first) are dead-reckoned (2525D amplifier AI; ruling 4): those whose older
 * end (`spans[(at + k) * 2 + 1]`, as `trailSegmentsInto` writes it) is at or after `measuredTick`, the track's last
 * measurement, so the station's estimate coasted along all of them. The segment through the measurement stays solid (at most
 * 1 s of it coasted). Allocates nothing.
 */
export function deadReckonedCount(spans: Float64Array, at: number, n: number, measuredTick: number): number {
  let k = 0;
  while (k < n && spans[(at + k) * 2 + 1] >= measuredTick) k++;
  return k;
}
```
`Trails.tsx`:
```ts
/** The dead-reckoning tail (2525D AI; ruling 4): a stale track's trail since its last measurement, dotted, in its stale ink. */
export const DR_STYLE: WideLineStyle = { color: MASK_INK, widthPx: LINE_PX.deadReckoned, opacity: 1, renderOrder: 5, depthTest: false, vertexColors: true, dash: { on: 1.5, gap: 3 }, dynamicDash: true };

/** The dotted layer's scratch: its lines' own buffers (six floats a segment), and how many segments the last build moved there. */
export interface DeadReckonedBuffers {
  positions: Float32Array;
  colors: Float32Array;
  count: number;
}

export function deadReckonedBuffers(lines: WideLines): DeadReckonedBuffers {
  if (!lines.colors) throw new Error('the dead-reckoned tail is drawn vertex-colored');
  return { positions: lines.positions, colors: lines.colors, count: 0 };
}
```
`trailsInto` takes `dr: DeadReckonedBuffers | null = null` last. It sets `if (dr) dr.count = 0;` before its View-as return
(so View as draws neither layer), and after each track's color loop, the split, in the same pure, allocation-free pass:
```ts
    // The dead-reckoning tail (2525D AI; ruling 4): a stale track's segments since its last measurement move to the dotted
    // layer, in the inks just mixed; the rest close up behind them, so each segment draws once, solid or dotted.
    const age = c.tracks[o + TRACK.age];
    if (dr !== null && isStale(age)) {
      const d = deadReckonedCount(spans, from, k - from, c.tick - Math.round(age * hz));
      for (let j = 0; j < d * 6; j++) {
        dr.positions[dr.count * 6 + j] = positions[from * 6 + j];
        dr.colors[dr.count * 6 + j] = colors[from * 6 + j];
      }
      dr.count += d;
      positions.copyWithin(from * 6, (from + d) * 6, k * 6);
      colors.copyWithin(from * 6, (from + d) * 6, k * 6);
      k -= d;
    }
```
(`trailsInto`'s doc gains "and, with `dr`, moves a stale track's dead-reckoned segments to the dotted layer".) The
`Trails` component makes a second layer once, `wideLines(MAX_TRACKS * TRAIL_SAMPLES, DR_STYLE)`, with its
`deadReckonedBuffers`, disposed beside the first. Both are rebuilt and uploaded only when `trailsDue` says so, as the
solid layer is (Task 8 review m-4); `TrailInputs` gains `drDrawn`:
```ts
    if (trailsDue(inputs, frameCache, focus, res.rows.layer, s.events, session.tickHz, session.terrain)) {
      inputs.drawn = trailsInto(res.out, frameCache, focus, res.rows, s.events, session.tickHz, ground, res.dr);
      inputs.drDrawn = res.dr.count;
      uploadWideLines(res.lines, inputs.drawn);
      segmentDistancesInto(res.drLines, inputs.drDrawn);
      uploadWideLines(res.drLines, inputs.drDrawn);
      sceneStats.trailBuilds++;
    }
    showWideLines(res.lines, inputs.drawn, state.size.width, state.size.height);
    scaleDashes(res.drLines, view.mpp);
    showWideLines(res.drLines, inputs.drDrawn, state.size.width, state.size.height);
    sceneStats.trailSegments = inputs.drawn;
    sceneStats.drSegments = inputs.drDrawn;
```
(`scaleDashes` follows the zoom each frame, as the pending areas' dashes do, and uploads nothing.) `sceneStats` gains
`drSegments: 0`.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS. Then see it: `npm run dev`, a stale track in `test-ridges.json` seed 1 (Tracks list, `stale` rows):
the tail from its symbol back to its last measurement dotted, the older part solid. Record `sceneStats.drSegments` at that
scene for the release note.

- [ ] **Step 3: Commit**

```bash
git add web/src/scene/wideLines.ts web/src/scene/trailMath.ts web/src/scene/trailMath.test.ts web/src/scene/Trails.tsx web/src/scene/Trails.test.ts web/src/scene/sceneStats.ts web/src/scene/lineWidths.ts
git commit -m "feat(web): the dead-reckoning tail: a stale track's trail since its last measurement dotted in its stale ink, 2525D's own device for a track old but still in the picture"
```

---

### Task 13: The Layers panel as the legend, with the glossary

Design §4.11 (F31), notes §9 item 8, the audit's glossary (1472H §5.17.14.2.7). Every swatch is built from the map's own
constants (the cell it draws, the style its layer draws with); rows are named in 2525's terms; a row toggles only where
hiding is safe (C13). The Picture group ends with the simulation note (OD23), the Basemap group with the sources, and the
panel with the glossary of every abbreviation the view shows. `L` opens it. The View-as group repeats the coverage legend;
the visible legend on the stage stays as M1.5b landed it (the controller's ruling on the pre-flight's M14). The Tracks
search learns 2525's track-number forms beside the glossary that defines them (ruling 8's inventory).

**Files:**
- Create: `web/src/ui/{layers.ts,layers.test.ts,LayersPanel.tsx}`.
- Modify: `web/src/state/{store.ts,store.test.ts}`, `web/src/scene/{pace.test.ts,Terrain.tsx,Roads.tsx,ContextTerrain.tsx,
  Links.tsx,TruthLens.tsx,Trails.tsx,terrainMaterial.ts,lineWidths.ts}`, `web/src/ui/{SlotPanel.tsx,ToolRail.tsx,
  ListPanel.tsx,Panel.test.ts,StageChrome.tsx,keys.ts,keys.test.ts,lists.ts,icons.tsx,search.ts,search.test.ts,app.css}`,
  `web/src/fontCoverage.test.ts` (only if a glossary character is new to it), `web/e2e/smoke.spec.ts`,
  `web/e2e/capture-m1-5.spec.ts` (its `b-search` row check, Step 2). (`SymbolGlyph.tsx` needs no edit: its `'truth'` and
  `'alert'` inks exist by now.)

**Interfaces:**
- Consumes: `LINK_STYLES`, `TRACK_STYLES`, `ERROR_LINE_STYLE`, `PENDING_DASH_PX`, `DR_STYLE` (Task 12), `LINE_PX`,
  `COLORS` (its `terrainBase` and `terrainLit` among them), `CONTOUR_ALPHA`, `CONTEXT_LUMINANCE`, `FOOTPRINT_STYLES` and
  `drawsFootprint(lens)` (`scene/Footprint.tsx`, SYNC B3, landed), the terrain shader's contour falloff
  (`terrainMaterial.ts`, a literal `1.5` at `e3eb553`), `droneCell`, `trackCell`, `cellOf`, `SIDC`, `FRESH_S`,
  `coverageLegend`, `trackInk`, `togglePanel`, `TITLES`, `railButtonOf` (Task 7); `rowMatches` (`search.ts`, after SYNC
  B7's `numberName` rule), `numberName`.
- Produces (S8): `Swatch`, `LayerToggle`, `LAYER_DEFAULTS`, `LayerRow`, `LayerGroup`, `LayersContext`,
  `layerGroups(ctx)`, `GLOSSARY`, `SOURCES`, `SIMULATED`; the store's `layers` (drawn) and `toggleLayer(id)`; `LayersIcon`;
  `LINE_PX.contour` (1.5); the glossary's `[data-glossary]`; `SlotPanel` and `TITLES` gain `'layers'`; `rowMatches`
  accepts `TN:00039`, `TN 39` and `T39`.

- [ ] **Step 1: Write the failing test**

Create `web/src/ui/layers.test.ts`:
```ts
import { expect, test } from 'vitest';
import { PENDING_DASH_PX } from '../scene/Areas';
import { FOOTPRINT_STYLES } from '../scene/Footprint';
import { LINE_PX } from '../scene/lineWidths';
import { LINK_STYLES } from '../scene/Links';
import { COLORS, CONTOUR_ALPHA } from '../scene/palette';
import { cellOf, droneCell, trackCell } from '../scene/symbolGeometry';
import { DR_STYLE } from '../scene/Trails';
import { TRACK_STYLES } from '../scene/Tracks';
import { ERROR_LINE_STYLE } from '../scene/TruthLens';
import { GLOSSARY, layerGroups } from './layers';

const rows = (lens: 'picture' | 'truth' | 'view') => new Map(layerGroups({ lens, viewDrone: 6 }).flatMap((g) => g.rows).map((r) => [r.id, r]));

test("an honest legend: each swatch is the map's own cell or style (notes §9 item 8)", () => {
  const r = rows('truth');
  // The contours at the width the terrain shader draws them (`LINE_PX.contour`, its falloff), not a road's.
  expect(r.get('contours')!.swatch).toEqual({ kind: 'line', color: COLORS.contour, widthPx: LINE_PX.contour, opacity: CONTOUR_ALPHA, dash: null });
  expect(r.get('drone')!.swatch).toEqual({ kind: 'glyph', cell: droneCell('custody'), ink: 'friendly' });
  expect(r.get('handover')!.swatch).toEqual({ kind: 'glyph', cell: droneCell('handover'), ink: 'friendly' });
  expect(r.get('track')!.swatch).toEqual({ kind: 'glyph', cell: trackCell({ held: true, high: false, mark: false }), ink: 0 });
  expect(r.get('lost')!.swatch).toEqual({ kind: 'glyph', cell: cellOf('lost'), ink: 'alert' });
  expect(r.get('untracked')!.swatch).toEqual({ kind: 'glyph', cell: cellOf('ghost-untracked'), ink: 'truth' });
  expect(r.get('links')!.swatch).toEqual({ kind: 'line', color: LINK_STYLES.custody.color, widthPx: LINK_STYLES.custody.widthPx, opacity: LINK_STYLES.custody.opacity, dash: null });
  expect(r.get('ellipse')!.swatch).toEqual({ kind: 'line', color: COLORS.trackFresh, widthPx: TRACK_STYLES.outline.widthPx, opacity: TRACK_STYLES.outline.opacity, dash: null });
  expect(r.get('leader')!.swatch).toEqual({ kind: 'line', color: COLORS.trackFresh, widthPx: TRACK_STYLES.leader.widthPx, opacity: TRACK_STYLES.leader.opacity, dash: null });
  expect(r.get('errorLines')!.swatch).toEqual({ kind: 'line', color: ERROR_LINE_STYLE.color, widthPx: ERROR_LINE_STYLE.widthPx, opacity: ERROR_LINE_STYLE.opacity, dash: null });
  expect(r.get('deadReckoned')!.swatch).toEqual({ kind: 'line', color: COLORS.trackStale, widthPx: DR_STYLE.widthPx, opacity: DR_STYLE.opacity, dash: DR_STYLE.dash });
  expect(r.get('orders')!.swatch).toMatchObject({ color: COLORS.intent, dash: PENDING_DASH_PX });
  // The footprint as the map draws it: its outline's premixed ink at opacity 1 (SYNC B3), not the selection's white at 0.6.
  const fp = FOOTPRINT_STYLES.outline;
  expect(r.get('footprint')!.swatch).toEqual({ kind: 'line', color: fp.color, widthPx: fp.widthPx, opacity: fp.opacity, dash: null });
});

test("Truth's group shows only in Truth, View as's only under View as; a toggle only where hiding is safe (C13)", () => {
  expect(layerGroups({ lens: 'picture', viewDrone: null }).map((g) => g.id)).toEqual(['basemap', 'picture']);
  expect(layerGroups({ lens: 'truth', viewDrone: null }).map((g) => g.id)).toEqual(['basemap', 'picture', 'truth']);
  expect(layerGroups({ lens: 'view', viewDrone: 6 }).map((g) => g.id)).toEqual(['basemap', 'picture', 'view']);
  const toggled = [...rows('truth').values()].filter((r) => r.toggle !== null).map((r) => r.id);
  expect(toggled.sort()).toEqual(['context', 'contours', 'errorLines', 'footprint', 'links', 'roads', 'trails']);
  expect(['drone', 'track', 'attention', 'lost', 'untracked', 'boundary', 'areaP1', 'orders'].every((id) => rows('truth').get(id)!.toggle === null)).toBe(true);
});

test('the glossary defines every abbreviation and code the view shows (1472H §5.17.14.2.7)', () => {
  expect(GLOSSARY.map(([term]) => term)).toEqual(['T039', 'D12·#26', 'GS', 'AGL · MSL', 'P1 · P2', '2σ', 'NIS', 'T+05:10', '301405Z SEP 26', 'SIDC', 'MGRS']);
});
```
`search.test.ts` (SYNC B7: a `T` query matches through `numberName`, so `T1` no longer finds `T012`; ruling 8 adds 2525's
track-number forms, which name the number whole):
```ts
test("2525's track-number forms find the number they name: TN:00039, TN 39, TN39 and T39 find T039; T1 finds T001 by its number and still not T012 (ruling 8)", () => {
  const rows = [1, 12, 39, 390].map((number) => ({ name: numberName(number), number, ids: [] }));
  const found = (q: string) => rows.filter((r) => rowMatches(r, q)).map((r) => r.number);
  expect([found('TN:00039'), found('TN 39'), found('TN39'), found('T39'), found('T03'), found('T1')]).toEqual([[39], [39], [39], [39, 390], [39], [1]]);
});
```
(`T39` finds 390 too by its prefix, `T390`; `T03` is a prefix of `T039` alone; the `TN` forms are exact.) The number-whole
rule changes two expectations of SYNC B7's m-5 test ("a number typed with its T matches the names it begins"), whose point
stands, `T1` never finds `T012`: its comment reads "`T1` begins T120 and T1204, and names T001 whole (2525's form,
ruling 8); never T012", and `finds('T1')` and `finds('T01')` expect `[1, 120, 1204]` and `[1, 12, 19]` (`T00` stays `[1]`:
no track is number 0). Its other expectations, and the first test's and `filterGroups`', stand as they are.
`store.test.ts`: `toggleLayer('roads')` flips it, leaves the rest, and `setSession` restores `LAYER_DEFAULTS`.
`pace.test.ts`: `DRAWN` gains `'layers'`. `keys.test.ts`: `l` is bound once, and `KEY_PLAN` keeps only `b`, `c`, `x`, `a`, `d`.
`Panel.test.ts`: the slot panels' titles expect `['alerts', 'areas', 'drones', 'layers', 'orders', 'tracks']`.

Run: `cd web && npm test -- layers store pace keys search Panel`
Expected: FAIL.

- [ ] **Step 2: Implement**

Create `web/src/ui/layers.ts`:
```ts
import { PENDING_DASH_PX } from '../scene/Areas';
import { FOOTPRINT_STYLES } from '../scene/Footprint';
import { LINE_PX } from '../scene/lineWidths';
import { LINK_STYLES } from '../scene/Links';
import { COLORS, CONTEXT_LUMINANCE, CONTOUR_ALPHA } from '../scene/palette';
import { cellOf, droneCell, trackCell } from '../scene/symbolGeometry';
import { FRESH_S } from '../scene/trackState';
import { DR_STYLE } from '../scene/Trails';
import { TRACK_STYLES } from '../scene/Tracks';
import { ERROR_LINE_STYLE } from '../scene/TruthLens';
import type { Lens } from '../state/store';
import { coverageLegend } from './LensSwitch';

/*
 * The Layers panel is the legend (design §4.11, F31): every swatch built from the map's own constants (`layers.test.ts`
 * checks each against its source), every row named in 2525's terms where 2525 has one, a toggle only where hiding is safe
 * (C13). M2a appends its rows to the Picture and Truth groups and adds `'comms'` to `LayerToggle` (S8).
 */

/** A swatch drawn by the map's own code: a symbol cell in its ink (a number: a track's age), a line in its layer's style, the context ground, or the View-as wash. */
export type Swatch =
  | { kind: 'glyph'; cell: number; ink: 'friendly' | 'truth' | 'alert' | number }
  | { kind: 'line'; color: string; widthPx: number; opacity: number; dash: { on: number; gap: number } | null }
  | { kind: 'ground'; luminance: number }
  | { kind: 'wash' };

/** What a row may hide (C13). The footprint keeps its own store value (`showFootprint`). */
export type LayerToggle = 'contours' | 'roads' | 'context' | 'trails' | 'links' | 'errorLines';
export const LAYER_DEFAULTS: Readonly<Record<LayerToggle, boolean>> = { contours: true, roads: true, context: true, trails: true, links: true, errorLines: true };

export interface LayerRow {
  id: string;
  label: string;
  caption?: string;
  swatch: Swatch;
  toggle: LayerToggle | 'footprint' | null;
}

export interface LayerGroup {
  id: 'basemap' | 'picture' | 'truth' | 'view';
  title: string;
  rows: LayerRow[];
  foot?: string;
}

export interface LayersContext {
  lens: Lens;
  viewDrone: number | null;
}

/** The data's sources (design §4.11); M1.5d adds the imagery's. */
export const SOURCES = 'Elevation USGS 3DEP · Roads US Census TIGER/Line';
/** OD23: the documented deviation from 2525D's simulation frames. */
export const SIMULATED = 'Every symbol is in simulation context (2525D context 2, in each SIDC). The banner marks the whole display as simulated, so no S is drawn on each symbol (OD23).';

const line = (s: { color: string; widthPx: number; opacity: number; dash?: { on: number; gap: number } }, color = s.color): Swatch => ({ kind: 'line', color, widthPx: s.widthPx, opacity: s.opacity, dash: s.dash ?? null });

/** The legend's groups for the lens shown (design §4.11): Basemap and Picture always, Truth in Truth, View as under View as. */
export function layerGroups(ctx: LayersContext): LayerGroup[] {
  const groups: LayerGroup[] = [
    {
      id: 'basemap',
      title: 'Basemap',
      foot: SOURCES,
      rows: [
        { id: 'contours', label: 'Contours', caption: 'every 50 m', swatch: { kind: 'line', color: COLORS.contour, widthPx: LINE_PX.contour, opacity: CONTOUR_ALPHA, dash: null }, toggle: 'contours' },
        { id: 'roads', label: 'Roads', swatch: { kind: 'line', color: COLORS.road, widthPx: LINE_PX.road, opacity: 1, dash: null }, toggle: 'roads' },
        { id: 'context', label: 'Terrain beyond the exercise area', caption: 'at half brightness; nothing moves there', swatch: { kind: 'ground', luminance: CONTEXT_LUMINANCE }, toggle: 'context' },
        { id: 'boundary', label: 'Exercise boundary', caption: 'always shown', swatch: { kind: 'line', color: COLORS.boundary, widthPx: LINE_PX.boundary, opacity: 1, dash: null }, toggle: null },
      ],
    },
    {
      id: 'picture',
      title: 'Picture',
      foot: SIMULATED,
      rows: [
        { id: 'drone', label: 'Drone: friend air', caption: 'filled holding custody · hollow searching · a center dot idle', swatch: { kind: 'glyph', cell: droneCell('custody'), ink: 'friendly' }, toggle: null },
        { id: 'handover', label: 'Handing over', caption: 'the north-west badge', swatch: { kind: 'glyph', cell: droneCell('handover'), ink: 'friendly' }, toggle: null },
        { id: 'track', label: 'Track: unknown ground vehicle', caption: 'filled when held (custody); named by station number', swatch: { kind: 'glyph', cell: trackCell({ held: true, high: false, mark: false }), ink: 0 }, toggle: null },
        { id: 'stale', label: 'Stale track', caption: 'not measured for 10 s: darker, the triangle, STALE 0:12', swatch: { kind: 'glyph', cell: trackCell({ held: true, high: false, mark: true }), ink: FRESH_S }, toggle: null },
        { id: 'attention', label: 'Needs attention', caption: 'unheld at once; short of its slots or stale from 10 s', swatch: { kind: 'glyph', cell: trackCell({ held: false, high: false, mark: true }), ink: 0 }, toggle: null },
        { id: 'high', label: 'High priority', caption: 'the outer frame', swatch: { kind: 'glyph', cell: trackCell({ held: true, high: true, mark: false }), ink: 0 }, toggle: null },
        { id: 'ellipse', label: 'Area of uncertainty (2σ)', swatch: line(TRACK_STYLES.outline, COLORS.trackFresh), toggle: null },
        { id: 'leader', label: 'Speed leader (10 s)', swatch: line(TRACK_STYLES.leader, COLORS.trackFresh), toggle: null },
        { id: 'links', label: 'Pairing line (custody)', swatch: line(LINK_STYLES.custody), toggle: 'links' },
        { id: 'trails', label: 'Trail: the last 60 s', swatch: { kind: 'line', color: COLORS.trackFresh, widthPx: LINE_PX.trail, opacity: 1, dash: null }, toggle: 'trails' },
        { id: 'deadReckoned', label: 'Dead-reckoned since the last measurement', caption: 'dotted', swatch: line(DR_STYLE, COLORS.trackStale), toggle: null },
        { id: 'areaP1', label: 'Watch area P1 (high)', swatch: { kind: 'line', color: COLORS.intent, widthPx: LINE_PX.areaHighOutline, opacity: 1, dash: null }, toggle: null },
        { id: 'areaP2', label: 'Watch area P2 (normal)', swatch: { kind: 'line', color: COLORS.intent, widthPx: LINE_PX.areaOutline, opacity: 1, dash: null }, toggle: null },
        { id: 'orders', label: 'Order in progress', caption: 'dashed until at the station', swatch: { kind: 'line', color: COLORS.intent, widthPx: LINE_PX.areaOutline, opacity: 1, dash: PENDING_DASH_PX }, toggle: null },
        { id: 'footprint', label: "The selected drone's footprint", swatch: line(FOOTPRINT_STYLES.outline), toggle: 'footprint' },
        { id: 'lost', label: 'Lost track: its last measured position', caption: 'until acknowledged, or for 60 s', swatch: { kind: 'glyph', cell: cellOf('lost'), ink: 'alert' }, toggle: null },
        { id: 'station', label: 'Ground station: friend land installation', swatch: { kind: 'glyph', cell: cellOf('ground-station'), ink: 'friendly' }, toggle: null },
      ],
    },
  ];
  if (ctx.lens === 'truth') {
    groups.push({
      id: 'truth',
      title: 'Truth',
      foot: "The evaluator's view of where the vehicles are; no SIDC: these are not operator symbols.",
      rows: [
        { id: 'ghost', label: 'Vehicle, held by a track', swatch: { kind: 'glyph', cell: cellOf('ghost'), ink: 'truth' }, toggle: null },
        { id: 'untracked', label: 'Vehicle not in the picture', swatch: { kind: 'glyph', cell: cellOf('ghost-untracked'), ink: 'truth' }, toggle: null },
        { id: 'errorLines', label: 'Error line: vehicle to its track', swatch: line(ERROR_LINE_STYLE), toggle: 'errorLines' },
      ],
    });
  }
  if (ctx.lens === 'view') groups.push({ id: 'view', title: 'View as', rows: [{ id: 'coverage', label: coverageLegend(ctx.viewDrone), swatch: { kind: 'wash' }, toggle: null }] });
  return groups;
}

/** Every abbreviation and code the view shows, defined (1472H §5.17.14.2.7): the Layers panel's foot. */
export const GLOSSARY: readonly [string, string][] = [
  ['T039', 'Station track number (2525 field T): the ground station numbers its own picture and never reuses a number'],
  ['D12·#26', "A drone's own name for a track: drone 12's 26th"],
  ['GS', 'The ground station'],
  ['AGL · MSL', 'Height above the ground · above mean sea level'],
  ['P1 · P2', 'Area priority: high (weight 2) · normal (weight 1)'],
  ['2σ', 'Two standard deviations: the area of uncertainty holds the vehicle about 86 % of the time'],
  ['NIS', "Normalized innovation squared, the filter's consistency check; 5.99 is its 95 % bound (χ², 2 degrees of freedom)"],
  ['T+05:10', 'Mission time since the run began'],
  ['301405Z SEP 26', 'Date-time group in Zulu (UTC): the 30th, 14:05, September 2026'],
  ['SIDC', 'The 2525D code each symbol carries: its identity, symbol set and status'],
  ['MGRS', 'Military Grid Reference System: 11S QA 2231 3450 is to 10 m'],
];
```
(The footprint's swatch is `FOOTPRINT_STYLES.outline` itself, SYNC B3: the outline's color premixed over the background at
opacity 1, as the map draws it, so the legend cannot drift from the map.)

The contours are drawn in the terrain shader, whose line falls off over a literal `1.5` px (`1.5 * fwidth(f)`). It gets a
name, so the swatch is the map's own and the Line-widths constraint holds there too. `lineWidths.ts`:
```ts
  /** A terrain contour (the terrain shader's falloff, px; design §4.11's legend draws its swatch at this width). */
  contour: 1.5,
```
and `terrainMaterial.ts`'s fragment shader reads it, importing `LINE_PX`:
`float line = 1.0 - smoothstep(0.0, ${LINE_PX.contour.toFixed(1)} * fwidth(f), abs(fract(f - 0.5) - 0.5));`. The drawn
contour is unchanged (1.5 is 1.5), so no capture or test moves.

`store.ts`: `layers: Readonly<Record<LayerToggle, boolean>>` ("the Layers panel's toggles, C13: drawn, so a toggle draws one
frame"), `LAYER_DEFAULTS` at the start and in `setSession`; `toggleLayer(id: LayerToggle): void;`:
`toggleLayer: (id) => set({ layers: { ...get().layers, [id]: !get().layers[id] } })`. Each layer reads its toggle in its
frame loop or render, never writing the store: `Terrain.tsx` sets `uContourAlpha` to `layers.contours ? CONTOUR_ALPHA : 0`;
`Roads.tsx`, `ContextTerrain.tsx`, `Links.tsx`, `TruthLens.tsx` (error lines) and `Trails.tsx` (both layers) draw nothing
while theirs is off. `icons.tsx`: `export const LayersIcon = stroked(<><path d="M8 2.5 14 5.5 8 8.5 2 5.5z" /><path d="m2 8.5 6 3 6-3M2 11.5l6 3 6-3" /></>);`.

Create `web/src/ui/LayersPanel.tsx`: the slot's head (`Layers`), then each group of `layerGroups({ lens, viewDrone })` with
its sticky head, its rows (a 28 × 16 swatch, the label, the caption beneath in `--muted` 12 px, and, for a toggled row, a
checkbox labeled `Show <label>` that calls `toggleLayer` or `toggleFootprint`), the group's foot in `--muted` 12 px, and
at the panel's foot the glossary as a `<dl data-glossary>` (the selector Step 3's page-wide View-as check leaves out:
its `T039` is legend text, not a track's number) and the sources. The footprint row follows the card's Footprint control
(SYNC B7 (2)) by the map's own rule, `drawsFootprint(lens)` (`Footprint.tsx`): where the lens draws no footprint its
checkbox is `aria-disabled`, keeps the focus, and does nothing when pressed:
```tsx
/** A toggled row's checkbox (C13); the footprint's follows the card's Footprint control (SYNC B7 (2)) by the map's rule. */
function RowToggle({ label, toggle }: { label: string; toggle: LayerToggle | 'footprint' }) {
  const lens = useStore((s) => s.lens);
  const shown = useStore((s) => (toggle === 'footprint' ? s.showFootprint : s.layers[toggle]));
  const off = toggle === 'footprint' && !drawsFootprint(lens);
  return (
    <input
      type="checkbox"
      aria-label={`Show ${label}`}
      checked={shown}
      aria-disabled={off || undefined}
      title={off ? 'Not drawn under View as: the stage shows the drone’s own coverage' : undefined}
      onChange={() => {
        const s = useStore.getState();
        if (toggle !== 'footprint') s.toggleLayer(toggle);
        else if (!off) s.toggleFootprint();
      }}
    />
  );
}
```
(rendered for each row whose `toggle` is not null; a controlled checkbox, so a press that changes nothing leaves it as the
store has it; `app.css` gives `input[aria-disabled='true']` the muted ink and the default cursor, as
`.btn.quiet[aria-disabled='true']` is styled). The swatch:
```tsx
function SwatchView({ s }: { s: Swatch }) {
  if (s.kind === 'glyph') return <SymbolGlyph cell={s.cell} ink={typeof s.ink === 'number' ? trackInk(s.ink) : s.ink} />;
  if (s.kind === 'line')
    return (
      <svg className="swatch" width={28} height={16} viewBox="0 0 28 16" aria-hidden="true">
        <line x1="3" y1="8" x2="25" y2="8" stroke={s.color} strokeOpacity={s.opacity} strokeWidth={s.widthPx} strokeLinecap="round" strokeDasharray={s.dash ? `${s.dash.on} ${s.dash.gap}` : undefined} />
      </svg>
    );
  // The ground and the wash from the map's own terrain colors (`COLORS`; `:root` holds no terrain token): the context ground
  // at its luminance, the View-as wash as the lit ground beside the unlit, the lighter half where the drone's coverage is.
  if (s.kind === 'ground') return <span className="swatch ground" style={{ background: COLORS.terrainLit, filter: `brightness(${s.luminance})` }} aria-hidden="true" />;
  return <span className="swatch wash" style={{ background: `linear-gradient(90deg, ${COLORS.terrainBase} 50%, ${COLORS.terrainLit} 50%)` }} aria-hidden="true" />;
}
```
(`.swatch.ground` and `.swatch.wash` are 28 × 16 boxes in `app.css`, with no color of their own; `SymbolGlyph`'s inks
already take `'alert'`. The glossary's `<dl>` sets its terms in Plex Sans, not Mono: `σ` and `χ` are in Plex Sans's Greek
subset, and the shipped Mono files cover Latin-1 alone, `fontCoverage.test.ts`.)
`SlotPanel.tsx` renders it for `'layers'`; `lists.ts`'s `SlotPanel` gains `'layers'` and `ListPanel.tsx`'s `TITLES`
`layers: 'Layers'`; `ToolRail.tsx` puts Layers after Draw (`data-panel="layers"`, its press `togglePanel('layers')`);
`keys.ts` binds `{ key: 'l', label: 'The Layers panel: the legend', run: () => togglePanel('layers') }` and drops `l`
from `KEY_PLAN`.
View as's coverage legend (M1d F8) shows in the Layers panel's View-as group, and the visible `div.coverage-legend` on the
stage stays as M1.5b landed it (the controller's ruling: no tooltip, and the tests that read it, `smoke.spec.ts:990,
2334, 2342` and `capture-m1d.spec.ts:211`, are untouched). `StageChrome.tsx`'s comment, "until the Layers panel takes it
(M1.5c)", reads "repeated in the Layers panel's View-as group (M1.5c)".

`search.ts` (SYNC B7's version, where a `T` query matches through `numberName`): 2525's track-number forms (ruling 8's
inventory; the glossary's `T039` row), one rule for a `T` query, folded into the digits branch's existing `t` arm rather
than a second branch before it (which would leave that arm unreachable). The `TN` forms come before the digits branch, and
its `t` arm also takes the number whole:
```ts
  // 2525's track number (field T): `TN:00039`, `TN 39`, `TN39` name the number whole (the spaces are gone by here).
  const tn = /^tn:?(\d+)$/.exec(q);
  if (tn) return row.number !== null && row.number === Number(tn[1]);
  const digits = /^(t?)(\d+)$/.exec(q);
  if (digits && row.number !== null) {
    const name = numberName(row.number).toLowerCase();
    // With its `T`: the names it begins (`T1` finds T120, not T012), and the number whole, 2525's `T39` (T039).
    return digits[1] ? name.startsWith(q) || row.number === Number(digits[2]) : name.slice(1).startsWith(digits[2]) || String(row.number).startsWith(digits[2]);
  }
```
and `rowMatches`' doc comment names the forms (`TN:00039`, `TN 39`, `T39`) beside the others. (`T1` finds `T001` by its
number, and still not `T012`: `t012` does not begin `t1`, and 12 is not 1.)

`capture-m1-5.spec.ts`'s `b-search` capture (`:186–192`) types `T01` at T+05:10, when the numbers run T001 to T011, and
expects every row's name to begin `T01`. `T01` now also finds T001 by its number, so its row check becomes
`expect(name).toMatch(/^T(01|001$)/)` and its comment says why (T010 and T011 by their names, T001 by its number, 2525's
`T1` form); its count check (`of 11`, fewer than 11) still holds at 3 of 11.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS (the font-coverage test sees `σ`, `χ`, `²`, `·`, all covered).

- [ ] **Step 3: The smoke test**

Extend **the three lenses: picture, truth with ghosts, and one drone's own knowledge**: its title gains `; Layers, the
legend, shows the Truth group in Truth alone and toggles a layer with one frame (F31)`; in Picture it presses `l` and
checks the groups `Basemap` and `Picture`; in Truth the `Truth` group too; it unchecks `Show Pairing line (custody)`, sees
`layers.links` false in the store, and `framesSettled` returns (the canvas draws and stops). Every Layers check in Picture
and Truth runs before the test selects its drone. Under View as, after the test's existing View-as card checks, it presses
`l` and expects the Layers panel shown: the test runs at Desktop Chrome's 1280 × 720, where the drone's card holds the list
slot (`layout.ts:42`) and `App.tsx` renders no slot panel beside it, so `togglePanel` gives the slot back to Layers, and View
as holds (`select` leaves the lens alone, `store.ts:400`). Then the View-as group shows the coverage legend's words, and the
stage's own legend (`coverage-legend`) still shows. Still under View as, with Layers open, the footprint row's checkbox
reads `aria-disabled="true"` and a click on it leaves `showFootprint` as it was, and the page-wide View-as check the Lenses
constraint names (its one place):
```ts
  // No station number on screen under View as (the Lenses constraint), read over every visible text on the page, live
  // regions included. The glossary's fixed examples (`T039`) are legend text, not a track's number, so its
  // `[data-glossary]` is left out of the read, and nothing else is.
  const shown = await page.evaluate(() => {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (el && !el.closest('[data-glossary]') && el.checkVisibility()) parts.push(n.textContent ?? '');
    }
    return parts.join(' ');
  });
  expect(shown).not.toMatch(/\bT\d{3}\b/);
  // The positive control: the glossary itself shows `T039`, so the read above left out what it had to.
  await expect(page.locator('[data-glossary]')).toContainText('T039');
```
(Text nodes joined with a space, so no two pieces run together into a false `T###`; `checkVisibility()` leaves out what
is not drawn, `display: none` included, as a label the pool keeps hidden, while a visually hidden live region still
counts.) Run it three times; its timeout comment is re-timed.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/ui/layers.ts web/src/ui/layers.test.ts web/src/ui/LayersPanel.tsx web/src/state/store.ts web/src/state/store.test.ts web/src/scene/pace.test.ts web/src/scene/Terrain.tsx web/src/scene/Roads.tsx web/src/scene/ContextTerrain.tsx web/src/scene/Links.tsx web/src/scene/TruthLens.tsx web/src/scene/Trails.tsx web/src/scene/terrainMaterial.ts web/src/scene/lineWidths.ts web/src/ui/SlotPanel.tsx web/src/ui/ToolRail.tsx web/src/ui/ListPanel.tsx web/src/ui/Panel.test.ts web/src/ui/StageChrome.tsx web/src/ui/keys.ts web/src/ui/keys.test.ts web/src/ui/lists.ts web/src/ui/icons.tsx web/src/ui/search.ts web/src/ui/search.test.ts web/src/ui/app.css web/e2e/smoke.spec.ts
git commit -m "feat(web): the Layers panel as the legend: every swatch the map's own, rows in 2525's terms, toggles only where hiding is safe, the simulation note and a glossary; L opens it"
```
The report gives the bundle delta (the Bundle constraint).

---

### Task 14: The alert count against ISA-18.2, and the events checked against the frames

Notes §3.3 with ruling 6 and C17. An opt-in vitest runs the WASM Node build over Valley Watch seeds 1–20 at full length,
applies the web's own derivation, and reports ISA-18.2's figures; on every tick it also checks that the transition events
and the frame layers agree through `trackState.ts` (Review Focus 2). It also measures the queue at tick 3,100 of seed 1,
the T+05:10 scene, so the North-star check and the release note quote a figure rather than assert one (OD26; the
controller's ruling on the pre-flight's M22). The figures are reported, not gated; the revisit is the controller's
(F25, F26).

**Files:**
- Create: `web/src/alertCount.test.ts`; `docs/perf/m1-5/c-alerts.json` (its output).

**Interfaces:**
- Consumes: `alertLog`, `alertsAt`, `Episode` (Task 6); `custodyClass`, `isStale` (Task 2); `holdersOf`; the frame's `TRACK`,
  `TRACK_STRIDE`, `VEHICLE`, `VEHICLE_STRIDE`; the Node build `crates/skein-wasm/pkg-node/skein_wasm.js` (built by
  `bash tools/parity/parity.sh`, as `tools/perf/wasm-tick.mjs` uses it).
- Produces: the report and its JSON.

- [ ] **Step 1: Write the harness**

Create `web/src/alertCount.test.ts`:
```ts
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { holdersOf } from './scene/holders';
import { custodyClass, isStale } from './scene/trackState';
import { TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from './transport/frame';
import type { SimEvent } from './transport/types';
import { type Episode, alertLog, alertsAt } from './ui/alerts';

/*
 * The alert count (notes §3.3; standards ruling 6; C17), opt-in, as the perf and readability suites are:
 *   bash tools/parity/parity.sh && cd web && ALERTS=1 npx vitest run src/alertCount.test.ts
 * It runs the WASM Node build over Valley Watch seeds 1–20 at full length through the web's own derivation and reports
 * ISA-18.2's figures: annunciated entries (Attention and Alert; Info is a log) per 10 minutes, the busiest 10-minute
 * window, the tier split, reopens, the mean time an entry holds, red toasts and their busiest two minutes, and the likely
 * duplicates the evaluator shows were real losses. On every tick it checks that the events and the frame agree. At tick
 * 3,100 of seed 1 (T+05:10, the five-second test's scene) it records the queue as the operator would find it, nothing
 * acknowledged: the honest figure behind "nothing flagged" (OD26).
 */
const T0510 = 3100;
const ALERTS = process.env.ALERTS === '1';
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const HZ = 10;

/** Every tick an episode annunciated: its onset, each reopen, each fall to unheld (ISA counts each). */
const annunciations = (ep: Episode) => [ep.onset, ...ep.spans.slice(1).map((s) => s[0]), ...ep.worse];
/** The most of `ticks` inside any window `span` ticks long. */
function busiest(ticks: number[], span: number): number {
  const t = [...ticks].sort((a, b) => a - b);
  let [best, lo] = [0, 0];
  for (let hi = 0; hi < t.length; hi++) {
    while (t[hi] - t[lo] >= span) lo++;
    best = Math.max(best, hi - lo + 1);
  }
  return best;
}

describe.skipIf(!ALERTS)('the alert count over Valley Watch seeds 1–20 (notes §3.3; ISA-18.2)', () => {
  test('ISA-18.2 figures per seed; the events agree with the frames on every tick', { timeout: 7_200_000 }, () => {
    const require = createRequire(import.meta.url);
    const { WasmSim } = require(join(root, 'crates/skein-wasm/pkg-node/skein_wasm.js'));
    const path = join(root, 'scenarios/valley-watch.json');
    const scenarioJson = readFileSync(path, 'utf8');
    const scenario = JSON.parse(scenarioJson);
    const headerPath = join(dirname(path), scenario.terrain);
    const headerJson = readFileSync(headerPath, 'utf8');
    const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
    const roadsJson = readFileSync(join(dirname(path), scenario.roads), 'utf8');
    const ticks = Math.round(scenario.duration_s * HZ);
    const seeds = [];
    const mismatches: string[] = [];
    let queueAt0510: { counted: number; worst: string | null; entries: [string, string, string][] } | null = null;
    for (let seed = 1; seed <= 20; seed++) {
      const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, BigInt(seed));
      const events: SimEvent[] = [];
      const state = new Map<number, { cls: string; stale: boolean }>();
      // A likely duplicate's vehicle, watched for 30 s: real when no track holds it again in that time.
      const watched: { vehicle: number; until: number; held: boolean }[] = [];
      let vehiclesBefore = new Float32Array(0);
      for (let t = 1; t <= ticks; t++) {
        sim.step();
        const fresh: SimEvent[] = JSON.parse(sim.drainEventsJson());
        events.push(...fresh);
        const vehicles: Float32Array = sim.vehicles();
        for (const { kind } of fresh) {
          if ('CustodyShort' in kind) state.set(kind.CustodyShort.number, { cls: kind.CustodyShort.held === 0 ? 'unheld' : 'short', stale: state.get(kind.CustodyShort.number)?.stale ?? false });
          else if ('CustodyMet' in kind) state.set(kind.CustodyMet.number, { cls: 'met', stale: state.get(kind.CustodyMet.number)?.stale ?? false });
          else if ('TrackStale' in kind) state.set(kind.TrackStale.number, { cls: state.get(kind.TrackStale.number)?.cls ?? 'met', stale: true });
          else if ('TrackFresh' in kind) state.set(kind.TrackFresh.number, { cls: state.get(kind.TrackFresh.number)?.cls ?? 'met', stale: false });
          else if ('TrackDropped' in kind && kind.TrackDropped.neighbor !== null) {
            const { origin, seq } = kind.TrackDropped.track;
            for (let v = 0; v * VEHICLE_STRIDE < vehiclesBefore.length; v++) {
              const o = v * VEHICLE_STRIDE;
              if (vehiclesBefore[o + VEHICLE.holderOrigin] === origin && vehiclesBefore[o + VEHICLE.holderSeq] === seq) watched.push({ vehicle: v, until: t + 30 * HZ, held: false });
            }
          }
        }
        for (const w of watched) if (t <= w.until && vehicles[w.vehicle * VEHICLE_STRIDE + VEHICLE.holderOrigin] >= 0) w.held = true;
        vehiclesBefore = vehicles.slice();
        if (seed === 1 && t === T0510) {
          const v = alertsAt({ log: alertLog(events, HZ), tick: t, duration: ticks, acks: new Map(), place: () => '' });
          queueAt0510 = { counted: v.count, worst: v.worst, entries: v.active.map((e) => [e.cause, e.level, e.state]) };
        }
        // The frame's custody and age, read as every view reads them, against the events (Review Focus 2).
        const tracks: Float32Array = sim.operatorTracks();
        const links: Float32Array = sim.custodyLinks();
        for (let o = 0; o + TRACK_STRIDE <= tracks.length; o += TRACK_STRIDE) {
          const number = tracks[o + TRACK.number];
          const want = { cls: custodyClass(holdersOf(links, tracks[o + TRACK.origin], tracks[o + TRACK.seq]), tracks[o + TRACK.slots]), stale: isStale(tracks[o + TRACK.age]) };
          const got = state.get(number) ?? { cls: 'met', stale: false };
          if (got.cls !== want.cls || got.stale !== want.stale) mismatches.push(`seed ${seed} tick ${t} T${number}: events ${JSON.stringify(got)}, frame ${JSON.stringify(want)}`);
        }
      }
      const log = alertLog(events, HZ);
      const entries = log.episodes.filter((ep) => !ep.void);
      const loud = entries.filter((ep) => ep.level !== 'info');
      const ann = loud.flatMap(annunciations);
      const minutes = ticks / HZ / 60;
      // Red toasts: losses grouped within 5 s of each group's first (notes §3.2).
      const toasts: number[] = [];
      for (const ep of log.lost) if (toasts.length === 0 || ep.onset - toasts[toasts.length - 1] > 5 * HZ) toasts.push(ep.onset);
      const held = (ep: Episode) => ((ep.spans.at(-1)![1] ?? ep.ended ?? ticks) - ep.onset) / HZ;
      const lasting = loud.filter((ep) => ep.cause === 'custody' || ep.cause === 'stale');
      const downgraded = watched.length;
      seeds.push({
        seed,
        annunciatedPer10Min: (ann.length / minutes) * 10,
        busiest10Min: busiest(ann, 600 * HZ),
        windowsOver10: ann.length === 0 ? 0 : busiest(ann, 600 * HZ) > 10 ? 1 : 0,
        tiers: { alert: entries.filter((e) => e.level === 'alert').length, attention: entries.filter((e) => e.level === 'attention').length, info: entries.filter((e) => e.level === 'info').length },
        reopens: loud.reduce((n, ep) => n + ep.spans.length - 1 + ep.worse.length, 0),
        meanHeldS: lasting.length === 0 ? 0 : lasting.reduce((s, ep) => s + held(ep), 0) / lasting.length,
        redToasts: toasts.length,
        busiestToasts2Min: busiest(toasts, 120 * HZ),
        downgraded,
        downgradedRealLosses: watched.filter((w) => !w.held).length,
      });
      sim.free?.();
    }
    const s1 = seeds[0];
    const real = seeds.reduce((n, s) => n + s.downgradedRealLosses, 0);
    const down = seeds.reduce((n, s) => n + s.downgraded, 0);
    // C17: revisit F25/F26 if seed 1 is past ISA's manageable rate or floods, toasts twice in two minutes, or one in five
    // downgraded drops was a real loss. Reported for the controller, never gated.
    const revisit = { isaRate: s1.annunciatedPer10Min > 2, isaFlood: s1.busiest10Min > 10, toasts: s1.busiestToasts2Min > 1, downgrades: down > 0 && real / down > 0.2 };
    const report = { scenario: 'valley-watch', seeds, revisit, queueAt0510, generated: 'web/src/alertCount.test.ts (ALERTS=1)' };
    writeFileSync(join(root, 'docs/perf/m1-5/c-alerts.json'), `${JSON.stringify(report, null, 2)}\n`);
    console.table(seeds.map((s) => ({ seed: s.seed, per10min: s.annunciatedPer10Min.toFixed(2), busiest: s.busiest10Min, toasts: s.redToasts, reopens: s.reopens, downgraded: `${s.downgradedRealLosses}/${s.downgraded}` })));
    console.log('revisit F25/F26:', JSON.stringify(revisit));
    console.log('the queue at T+05:10, seed 1:', JSON.stringify(queueAt0510));
    expect(mismatches.slice(0, 10)).toEqual([]);
  });
});
```
(`describe.skipIf` keeps it out of the default `npm test`; the `windowsOver10` field is the per-seed flag the report's
"share of windows over 10" sums over seeds.)

- [ ] **Step 2: Run it**

Check the machine's load first. Run: `bash tools/parity/parity.sh && cd web && ALERTS=1 npx vitest run src/alertCount.test.ts`
(tens of minutes). Expected: PASS (no mismatch on any tick of any seed), `docs/perf/m1-5/c-alerts.json` written, the table
printed, and the queue at T+05:10 logged. **If any `revisit` flag is true, stop and report to the controller** with the
figures: the fix is in F25's thresholds or a deadband (ruling 6), or the release note's argued gap, never in hiding
entries. The report quotes `queueAt0510` (counted entries, worst level, the active entries' causes): the release note and
the study note say "nothing flagged" at T+05:10 only if `counted` is 0 and `entries` is empty, and otherwise say what the
queue holds.

- [ ] **Step 3: Commit**

```bash
git add web/src/alertCount.test.ts docs/perf/m1-5/c-alerts.json
git commit -m "test(web): the alert count over Valley Watch seeds 1-20 against ISA-18.2's rates, with every tick's events checked against the frames"
```

---

### Task 15: The spec amendments M1.5c owns (SYNC B5)

Design §10 and notes §12, for what M1.5c builds, and the standards rulings as amendments. Each is restated in the spec's own
words with the public source key; nothing is quoted from the private rulings or the audit, and no vendor's material.
M1.5b's Task 11 applied its own (SYNC B5); apply every text its heading routed here that is still unapplied, and the
ramp-era wording design §10.1 left for M1.5c.

**Files:** Modify `docs/specs/2026-09-24-skein-design.md`, `docs/specs/2026-09-28-m2-contested-design.md`,
`docs/specs/2026-09-29-m1-5-c2-frame-design.md`, `docs/specs/2026-09-29-m1-5-c2-frame-build-notes.md`.

**Interfaces:**
- Consumes: the measured figures of Tasks 1, 3, 12 and 14 (`docs/perf/m1-5/c-alerts.json`'s `queueAt0510` among them) for
  §10.2; the landed names of Tasks 1–13.

- [ ] **Step 1: The M1.5 design**

- **§2's table**, the row "M1d F8: View as says what its lighter ground means": its last cell, "Moves into the Layers
  panel", reads "Repeated in the Layers panel's View-as group; the stage keeps its own legend (as built, M1.5c)".
- **§3's wireframe**: the attention icon drawn as `◆` (the strip's `(bell) ◆ 2` and the row `◆ T041 unheld 0:12`) is drawn
  `▲`: the diamond leaves the system.
- **§4.1 tokens.** The `trackFresh` → `trackStale` row becomes
  `| trackFresh · trackStale | #e8c547 · #a78d31 | An unknown ground vehicle: fresh, or stale from 10 s, the same hue at 48 % luminance (OD22) |`;
  `--attention`'s meaning reads "Needs the operator: the triangle, the STALE text, the Attention level"; `--panel-raised`'s
  parenthesis reads "(`--muted` on it: 6.29:1)". `--muted` leaves the Unchanged row for a row of its own:
  `| --muted | #95a4b3 | Secondary text: 6.94:1 on --panel, 6.29:1 on --panel-raised (MIL-STD-1472H's 6:1 for text); the exercise boundary's ink |`.
  The rule "No diamond on the map" reads "No diamond anywhere, on the map or in the chrome (2525's hostile frame)".
- **§4.2.** The glyph list drops `◆`.
- **§4.3.** The mission clock: "`T+05:10` in Plex Mono 15 px (TR2), then the Zulu date-time group `301405Z SEP 26`
  (2525D field W's short form; Plex Mono 13 px, muted; `301405Z` below 1500 px), the playhead's instant from the session's
  UTC start, then the play-state icon and the rate. F10 amended: the start is a fact, not an invented date." The lanes:
  "Tracks: confirmations in track yellow, a lost track as a small red square, a likely duplicate as a muted tick … Below
  720 px tall the lanes fold into one strip." The alerts segment: "A bell in the worst unacknowledged level's token, and
  the count".
- **§4.5.** The slot tables follow `scene/slotMaps.ts`:
  - drones: the frame "the 2525D friend-air arch, 14 × 17 px, open at its base, solid"; handover the NW badge; label line 2
    upper case (`180 M AGL` · `LAST 0:42` · `DEAF 0:14` · `JAMMED`); the row "Luminance and opacity | The staleness ramp
    while silent | M2a" becomes "Tone | The friendly hue at 0.78 luminance while silent (OD22) | M2a";
  - tracks: "Ink · fill | Age: fresh, or stale from 10 s, the same hue at 48 % luminance · held (0.35 fill) or unheld
    (hollow)"; the attention mark "at once when unheld; while stale; from 10 s when short"; label line 2 `UNHELD`,
    `STALE 0:12`, `1 OF 2`, `HIGH`; the sentence "The stale cue is now the ramp ink, the `stale` text, and, from 10 s, the
    attention mark." becomes "One stale state from 10 s: the stale ink, the triangle and the STALE text, on the tick the
    alert entry opens.";
  - ghosts: the untracked label reads `V8 · NOT IN PICTURE` (a map amplifier, upper case); the draw order reads "Tracked
    ghosts beneath the picture's symbols, whose frames their halos would cut; untracked ones above every symbol and its
    ellipse (C9)";
  - the station: "a rectangle with a small filled block centered on its top edge";
  - and a closing paragraph: "Each entity symbol carries its 2525D SIDC, in context 2 (simulation), with a test that its
    frame matches; OD23 leaves the simulation frames' S off each symbol, a documented deviation, since the banner marks the
    whole display."
- **§4.6.** "They are 1.5 px in the track's ramp ink, fade with age, and dim under focus and context." reads "They are
  1.5 px in the track's age ink (fresh, or stale from 10 s: OD22), fade with age, and dim under focus and context. A stale
  track's trail since its last measurement is dotted: 2525D's dead-reckoning trailer." Its *As built (M1.5b)* note's
  "so the color pin is the ramp's" reads "so the two-level age reached the trails with it in M1.5c".
- **§4.9.** The Attention icon is a "filled triangle, `--attention`"; add "Acknowledgment follows ISA-18.2's states:
  unacknowledged (filled, counted), acknowledged (hollow, muted, kept while it holds), returned to normal (`CLEARED`, kept
  60 s)"; "unheld" and "short" are one entry, custody below its slots (C5); the lost mark's sentence reads "A lost track
  leaves a hollow red square at its last measured position, labeled `T041 · LOST · LAST MEASURED T+04:40`, for 60 s or
  until acknowledged; a click opens its entry."
- **§4.11.** The Picture row's "tracks: the ramp strip" reads "tracks: fresh and stale"; Picture gains "dead-reckoned
  (dotted)" and names the rows in 2525's terms (area of uncertainty, speed leader, pairing line); the View-as row adds
  "the stage keeps its own legend too"; the panel ends with the glossary (1472H §5.17.14.2.7) and the simulation note.
- **§4.12.** The marks: "the three severities (square, triangle, ring), the handover badge, the climbed chevron, the lost
  square".
- **§4.13.** In the "It never uses" column, the second row's last item (an "S" badge) goes, and the row gains the sentence
  "2525D's simulation amplifier, an S, is a standard device: Skein leaves it off each symbol under OD23 and says so in the
  legend."
- **§5, Lenses** (F37 clarified; the Lenses constraint). After "The queues are the operator's, and no lens changes them
  (F37).", add: "Under View as they keep every entry, the count and the red toast, so no alarm is hidden by the view, and
  they name tracks by identity (`D12·#3`), as the timeline does: no station number shows in that lens. Every Go to from
  them returns to the operator picture first, a jump's alert and frame actions run only outside View as, and the map's alert
  marks follow the lens, so none is drawn under View as (M1.5c)." The lens table gains a row
  `| Alerts · Orders | The operator's queue | The same | The same queue, tracks named by identity |`.
- **§10.1**, its "Age ink" bullet: "and §4.1's and §4.6's ramp wording stands until then" reads "and M1.5c did (§10.2)".
- **§10.2 As built in M1.5c**, a new section after §10.1, in its style (each bullet a sentence or three and its commits):
  the two-level age from one 10 s threshold and `trackState.ts`; the 2525D frames, the 48 px cell and the SIDC test; the
  transition events outside the digest and restore-invariant; the queue as a pure function of the log, its one custody entry
  (C5) and its ISA-18.2 states; the lens rule for the alert chrome (§5 above); the lost square and its click (C7); the
  Zulu DTG beside `T+`; the lanes folding below 720 px (C10); the visible View-as legend kept beside the Layers panel's;
  the focus rules for the new panels and the toast (never `<body>`); and the queue Task 14 measured at T+05:10 on seed 1
  (`c-alerts.json`'s `queueAt0510`, quoted as measured: "nothing flagged" only if it counts 0).

- [ ] **Step 2: The build notes**

- **§3.1:** `TrackDropped` carries `last_measured` and `neighbor` as built; "The custody conditions count the drones of the
  custody-link rule, the LINK layer's (one function), so the alert agrees with the map; the M2a UI part moves that function
  to the station's heard fleet."
- **§3.2:** the entries table's Unheld and Short rows become one row, Custody (attention), "10 s after a `CustodyShort`, held
  0 or short; one entry through both; a fall to unheld re-annunciates"; acknowledgments key on one annunciation,
  `key@annunciated` (its onset, a reopen or a fall to unheld), and a branch at tick b clears those annunciated after b;
  "a lost mark's card is its entry (C7)"; "under View as the queue names tracks by identity (design §5)".
- **§3.3:** the revisit trigger becomes ISA-18.2's: "seed 1 above 2 annunciated entries per 10 minutes, or any 10-minute
  window above 10".

- [ ] **Step 3: The main spec and the M2 spec**

Main spec:
- **§4.3**, the Events row: "transition events for alerts (custody short and met, stale and fresh), and a dropped track's
  last measured position and likely duplicate (M1.5 notes §3)".
- **§7.2:**
  - the stroke bullet drops "which M1.5c builds; until then M1's dashed handover, stale-track and ghost frames stay", so it
    reads "… use the slot maps of M1.5 design §4.5. Only previews and pending order geometry are dashed …";
  - "Age maps to one staleness ramp used everywhere: fresh under 5 s, fading to amber by 30 s, removed when the ground
    station drops the track. From M2 the same ramp ages drones by heartbeat age; drones are never removed." reads "Age shows
    in two levels at constant hue (OD22): fresh under 10 s, stale from it at 48 % of the fresh luminance, with `STALE 0:12`
    and the attention mark; the ground station drops a track at 30 s. From M2 a silent drone keeps its friendly hue at a
    darker tone (×0.78 in linear light) with `LAST 0:42`; drones are never removed.";
  - the trails bullet's "a 1.5 px trail in its ramp ink" reads "a 1.5 px trail in its age ink";
  - a bullet: "Symbols are drawn to MIL-STD-2525D: the friend-air arch open at its base, the installation block, the
    unknown quatrefoil; each carries its SIDC. A lost track is a hollow red square at its last measured position; a stale
    track's trail since its last measurement is dotted (2525D's dead-reckoning trailer)."
- **§7.5:** "Three lanes above the slider: Tracks, Custody, Orders"; "The Orders panel shows each input's chips, `SENT` →
  `AT STATION`, `REFUSED`, `ENDED`."
- **§8.1:** the slot-map test, the frame-matches-SIDC test, the restore-invariance of the display events, and the alert
  count against ISA-18.2.
- **§9 rule 1:** "One staleness ramp everywhere." reads "Track age in two levels at constant hue (OD22)."; the validation
  gains "the slot maps for every symbol".
- **§9 rule 7:** "symbols such as ▶, ◆ and ✓" reads "symbols such as ▶, ▲ and ✓".

M2 spec:
- **§4.2:** the sentence on what the operator sees of a receipt reads "The operator sees the order card's chips,
  `AT STATION` → `RECEIVED 31/50` → `DONE` (§9; M1.5 design §4.10); a WILCO-like state is M3."
- **§8**, presentation: "The white-cell panel floats at the visible stage's bottom left, with its hatched frame, its
  lens-bar tag, its own log and the Exercise lane. It never appears in Alerts or Orders."
- **§9:** the placements as M1.5 design §6 gives them; the M2a alert rows join the queue as entries from outside the log
  (S7), named by drone, so they keep the Lenses rule; a Search coverage (age) row, fed by the station's merged coverage grid
  once a simulated second (10,609 `u16` cells: 21,218 B per send). Silent drones' tone stays the M2a UI part's own amendment
  (U3), and so do the drone-contact row's and §19's "staleness ramp" wording, which U3 rewrites.
- **§10:** "the poison tests extend to trails, alerts and list rows" (the queue reads the log alone; under View as it names
  no station number).
- **§14:** "M2a, M2b, M2c and M2e each move their conditions from reserved to live in `scene/slotMaps.ts`".

- [ ] **Step 4: Check and commit**

Run (case-insensitive: main §9 rule 1 reads "One staleness ramp"; and over the texts M1.5c owns, since the M2 spec's
drone-ramp wording is U3's):
```bash
grep -inE "staleness ramp|ramp ink|filled diamond|red .×.|invented zulu|◆" docs/specs/2026-09-24-skein-design.md docs/specs/2026-09-29-m1-5-c2-frame-design.md docs/specs/2026-09-29-m1-5-c2-frame-build-notes.md || true
grep -inE "filled diamond|red .×.|◆" docs/specs/2026-09-28-m2-contested-design.md || true
```
Expected: both print nothing (grep's exit status 1 is the pass).

```bash
git add docs/specs/2026-09-24-skein-design.md docs/specs/2026-09-28-m2-contested-design.md docs/specs/2026-09-29-m1-5-c2-frame-design.md docs/specs/2026-09-29-m1-5-c2-frame-build-notes.md
git commit -m "docs(spec): the M1.5 amendments M1.5c owns: 2525D frames and SIDCs, two-level age, the lost square, alert states and ISA-18.2 rates, the lens rule for the queue, the Zulu DTG, lanes, orders and the legend"
```

---

### Task 16: M1.5c close-out: readability, axe, captures, budgets, traits, the release note

**Files:**
- Modify: `web/e2e/{a11y.spec.ts,capture-m1-5.spec.ts}`, `.github/workflows/ci.yml` (its shard figures always, its matrix
  if Step 2 moves tests or adds a runner), `docs/roadmap.md`; the capture specs Step 4 names.
- Create: `docs/releases/m1-5c.md`, `docs/perf/m1-5/{c-desktop.json,c-measurements.md}`, `docs/study/m1-5-c2-frame.md`
  (M1.5c's sections; M1.5d completes it, notes §9).

**Interfaces:**
- Consumes: the M1.5b close-out's state (SYNC B6): the a11y scenes (twelve) and their floors, the readability suite, the
  CI shards and their figures, `docs/perf/m1-5/b-measurements.md` and `docs/perf/m1-5/b-desktop.json`, which M1.5b's
  close-out commits before its PR (untracked drafts at `048b519`); the checkpoint's bundle figures; Task 14's
  `c-alerts.json`.

- [ ] **Step 1: Axe on every new surface**

`a11y.spec.ts` gains four scenes after the last, each setting its own state, floors set on the first run to the logged
`checked − 10`: **the Alerts panel** (`test-ridges.json` seed 1 at its first loss plus 30 s, with one active, one
acknowledged and one cleared row), **the Orders panel** (a watch area at the station and a refused input), **the Layers
panel in Truth**, and **the red toast** (raised through `showAlertToast`). The 1366 × 768 scene's card-in-the-slot check
reruns with the Alerts panel the one it replaced. A count under a floor is a finding to trace, never a floor to lower. Its
timeout is re-derived for sixteen scenes: the twelve took 22.4 s here at the slowest of three, and the four new ones about
8 s (est.), so `(22.4 + 8.0) × 5.5 × 1.6 = 267.5 s`, past the 240 s kept today: `test.setTimeout(300_000)`, its comment
giving the measured slowest of three runs and the product, and the timeout rounded up from that product if it moves.

- [ ] **Step 2: The standing gates and the suites**

Check the machine's load first (the interference guard). From the repository root:
```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py && bash tools/parity/parity.sh && bash tools/metrics/summaries.sh --check
cargo build --release -p skein-cli && ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
node tools/perf/wasm-tick.mjs scenarios/valley-watch.json
cd web && npm run wasm && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
READABILITY=1 npx playwright test --grep @readability --workers=1
npx playwright test e2e/a11y.spec.ts --no-deps
```
Expected: everything passes; nothing under `docs/metrics/` changes; custody unchanged from the OD25 merge; the readability
suite's tests pass, the 75 reference scenes with `outside` and `underChrome` 0 and `fewestFriendlyPx` ≥ 40, the slot-map
sprites 0 outside, every untracked vehicle labeled or counted; the WASM tick ≤ 3 ms.

**CI's shards** (the CI constraint; the controller's ruling on the pre-flight's M20). Each web shard stays under about
15 min, M1.5b's target. M1.5c adds one page load (the alerts test, placed in shard 2's span by Task 7) and lengthens eight
tests, plus the four axe scenes on shard 2's `after` project. From one-worker local times (the list reporter's, or the
slowest of three runs per test), each shard's time is its tests' sum × 5.5 plus the runner's setup (about 1.6 min, 2.4 on
shard 2 with the unit checks), as `ci.yml`'s comment derives M1.5b's 13.7, 12.6, 14.2 and 14.0 min. The projection at
planning already passes it on shard 2: 12.6 min, plus the alerts test (34 s (est.) × 5.5 ≈ 3.1 min), plus the four axe
scenes (≈ 0.7 min), about 16.4 min before the lengthened tests, so plan the rebalance from the measured times rather than
expect none. If a shard passes about 15 min, rebalance by time: move tests across the `--shard=i/3` span boundaries by their order in `smoke.spec.ts`, or
tag one more heavy test `@heavy` for shard 4, and list every shard again (`--list`, as M1.5b's final review did: every test
in exactly one shard, their union the unsharded list). If no rebalance brings every shard under about 15 min, add a fifth
web runner (the untagged tests at `--shard=i/4`), which the controller allowed, and **flag it for the owner at the PR**
(runner minutes). In every case `ci.yml`'s comment gives the new figures and the measurement they come from
(`c-measurements.md`).

- [ ] **Step 3: The budgets on the desktop**

```bash
cd web && for f in dist/assets/index-*.js dist/assets/index-*.css; do printf '%s ' "$f"; gzip -c "$f" | wc -c; done
gzip -c src/wasm/pkg/skein_wasm_bg.wasm | wc -c
PERF=1 npx playwright test --grep @perf --headed
cp captures/perf/probe-desktop.json ../docs/perf/m1-5/c-desktop.json
node ../tools/perf/probe-table.mjs ../docs/perf/m1-5/b-desktop.json ../docs/perf/m1-5/c-desktop.json
```
Expected: JS + CSS gzipped ≤ 404,732 B (design §7: the base + 50 KB), against the checkpoint's projection after Task 8;
the WASM gzipped reported (the events add a little); the frame p95 at 16× ≤ 16.7 ms with the Alerts panel open. Record
each, with the command, time and output, in `docs/perf/m1-5/c-measurements.md`, with `fewestFriendlyPx`, the drop test's
two counts and the `bench` per-tick figures before and after (Task 1), `trailsInto`'s build time at 256 tracks and the two
trail ratios (Task 2), `sceneStats.drSegments` (Task 12), the alert count's table and the T+05:10 queue (Task 14), the
bundle per task (the reports), and the CI shard figures (Step 2). A miss of the bundle or the frame budget goes to the
controller before the note is written: the bundle's first remedy is the checkpoint's (code only the test hooks reach,
out of the main chunk; the `__skein*` aliases save nothing), and raising its ceiling is the owner's call.

- [ ] **Step 4: Captures, and the traits**

`capture-m1-5.spec.ts`'s `openAt` loads `/?seed=1&lookahead=0&epoch=2026-09-30T13:59:50Z`, so the retaken `a-*` and `b-*`
captures carry the fixed DTG too. It gains, each with `&epoch=2026-09-30T13:59:50Z` and `still` before its shot, at
1600 × 900:
- `@capture c-alerts`: `test-ridges.json` seed 1, 30 s after its first loss, the Alerts panel open with an active, an
  acknowledged and a cleared row, the bell red;
- `@capture c-lost-track`: the same tick, zoomed 2× about the lost square and its label;
- `@capture c-orders`: Valley Watch at T+05:10, a watch area placed and at the station, a high priority set, the Orders
  panel open;
- `@capture c-layers`: Valley Watch at T+05:10 in Truth, the Layers panel open;
- `@capture c-handover-4x`: Valley Watch seed 3 at tick 3879, zoomed 4× about D11 handing T010 over (the NW badge);
- `@capture c-truth-ghosts`: Valley Watch at T+05:10 in Truth, the untracked vehicle labeled `NOT IN PICTURE`;
- `@capture c-lanes`: Valley Watch at T+10:00, the timeline magnified 2× (`magnify`).
Run `cd web && CAPTURE=1 npx playwright test --grep @capture --workers=1`: every `a-*` and `b-*` capture is retaken too (the
frames changed), each fixed with the smallest test-only edit if the new chrome moved what it clicks (H5). Open the seven
`c-*` captures and the retaken `a-five-seconds-*` and score:

| Trait (design Appendix A) | M1.5c's claim | Capture |
|---|---|---|
| L4 Disposition first; symbol status follows 2525 | Met: 2525D frames with SIDCs and a frame-matches test, solid for present, age at constant hue | `c-handover-4x`, `a-five-seconds-1600` |
| L9 Tasks with a visible lifecycle | Partial: `SENT` → `AT STATION`, `REFUSED`, `ENDED`; receipts are M2b's, acceptance M3's | `c-orders` |
| L11 Alerts in their own channel with a severity discipline | Met: three tiers by shape and token, ISA-18.2 states and rates | `c-alerts`, `c-lost-track` |
| L12 Layers managed in a panel that is the legend | Met (Imagery joins at M1.5d) | `c-layers` |
| L14 Dense, calm, dark chrome; hue only for status | Met: muted at 6:1, red for a loss alone | `c-alerts`, `c-lanes` |

Check design §4.13 against the captures: nothing its right-hand column lists (palette, icons, microcopy); no diamond, no
`×`, no hostile frame. A capture short of its claim is a finding, never a reason to change the claim.

- [ ] **Step 5: The release note and the study note's sections**

Create `docs/releases/m1-5c.md`, its numbers copied from Steps 2–4 and Task 14, truncated:
1. **Headline:** design §8's M1.5c sentence; the third of M1.5's four slices.
2. **What changed**, a short paragraph each: the transition events (no state, no digest change, restore-invariant); the
   2525D frames and SIDCs; age in two levels; the alert queue (ISA-18.2 states, the triangle, the lost square, the toast,
   the queue's lens rule); orders; Layers and the glossary; Truth salience; the lanes; the Zulu DTG; the muted token.
3. **Standards conformance, cited:** 2525D (Table I frames, Appendix A SIDCs, the solid present status, the area of
   uncertainty, speed leader, pairing line and dead-reckoning devices, field T and W); MIL-STD-1472H (6:1 text contrast; a
   glossary); ISA-18.2 (the rates measured, the on-delay, the reopen counter, acknowledgment states, alarms annunciated in
   every view). The documented deviations: no S on each symbol (OD23), no sound and no blinking (a demo choice; one pulse at
   onset).
4. **Measurements**, target against measured, each citing `../perf/m1-5/c-measurements.md` or `c-alerts.json`.
5. **Checks:** Step 2's commands and results. 6. **Design traits:** Step 4's table.
7. **Honest limits:** "likely duplicate" is a station heuristic (the evaluator's figures are the arbiter, and Task 14 counts
   its misses); the duplicate rule's fallback compares a coasted estimate, which can lie hundreds of meters from the last
   measurement, so it rarely matches; the lost mark is not where the symbol vanished; custody conditions inherit M1c
   departure 5 until the M2a UI part; at Valley Watch T+05:10 the queue holds what Task 14 measured on seed 1
   (`queueAt0510`: its counted entries and worst level, quoted as measured), and the note says "nothing flagged" only if
   that count is 0 (OD26); the 5–10 s "warming" of the old ramp is gone by design (ruling 3); the laptop and phone are
   unmeasured (OD5).
8. **Carried:** to M1.5d, the 1472H conformance table, the imagery, MGRS Go to, the focus audit of every "content changes
   under a focused control" path (M1.5b's final review), M1.5b Task 4's m-9 (a "Not in the picture" row's hover rings no
   ghost; a hovered entity under the list gets an invisible ring), and the Drones list's guard row's cut (M1.5b Task 5's
   concern 4); to the M2a UI part, S5–S10 as settled here; to M7, a
   lighter friendly blue (the TIER-3 proposal), an opt-in sound for the red level, and any code only the test hooks reach
   still in the main chunk, if the checkpoint did not move it sooner.

Create `docs/study/m1-5-c2-frame.md` with M1.5c's sections, modeled on `m1a-sense-and-track.md` (the idea, key equations,
tuning, measured results, limits, interview questions with answers): **2525D frames and SIDCs** (the digit fields, why
entity `000000`, the simulation context and OD23; solid stale is "present", 2525D §5.3.6.12.2); **age at constant hue**
(linear-light scaling, `#a78d31` from the fresh yellow at 0.48, why two levels and not a ramp: 1472H's brightness coding);
**alerts as a pure function of the log** (episodes, the on-delay, reopen counts, restore-invariance, why previews fire
nothing, the lens rule: one queue in every lens, named by identity under View as); **ISA-18.2's rates** (the measured
figures and the T+05:10 queue); **dead reckoning** (the trailer as the honest gap between measurement and estimate). Its
citations, each with its public source key: the banner (MIL-STD-1472H §5.16.6.3), leader-lined labels (2525D §5.3.11), the
glossary (1472H §5.17.14.2.7). M1.5d adds its own sections and closes the note (notes §9).

- [ ] **Step 6: The roadmap**

`docs/roadmap.md`: the status line's `(M1.5a and M1.5b done)` becomes `(M1.5a, M1.5b and M1.5c done)`; the M1.5 row reads
`In progress: M1.5a, M1.5b and M1.5c done ([M1.5c release note](releases/m1-5c.md)); M1.5d next`; the Links line gains
`· M1.5c: [plan](plans/2026-10-01-m1-5c-alerts-orders-and-legend.md) · [release note](releases/m1-5c.md)` (the file the
controller commits this plan as). Check: `grep -c "releases/m1-5c.md" docs/roadmap.md` prints 2 or more.

- [ ] **Step 7: Commit**

```bash
git add web/e2e/a11y.spec.ts web/e2e/capture-m1-5.spec.ts .github/workflows/ci.yml docs/releases/m1-5c.md docs/perf/m1-5/c-desktop.json docs/perf/m1-5/c-measurements.md docs/study/m1-5-c2-frame.md docs/roadmap.md
git commit -m "docs(release): M1.5c Alerts, orders and legend: 2525D frames and SIDCs, two-level age, the queue against ISA-18.2, orders, the legend, with their checks and the traits they claim"
```
Add any capture spec Step 4 fixed by name. A fifth web runner, if Step 2 added one, is named in the PR description for the
owner.

## Exit criteria (notes §10, M1.5c)

| Criterion | Where |
|---|---|
| The display events are restore-invariant | Task 1: `display_events_regenerate_identically_after_a_restore`, extended to the new kinds |
| The events agree with the frames on every tick | Task 1: `transition_events_agree_with_the_frame_layers_on_every_tick`; Task 14 over 20 seeds |
| No state moved: summaries unchanged, `SNAPSHOT_FORMAT` 7, parity identical | Task 1, Step 3; Task 16, Step 2 |
| The derivation tests pass | Task 6: `alerts.test.ts` |
| The orders tests pass | Task 9: `orders.test.ts` |
| The slot-map tests pass, with the frame-matches-SIDC test | Tasks 3, 4: `symbolGeometry.test.ts`, `slotMaps.test.ts`, the sprite check |
| Smoke: alerts | Tasks 7, 8: the **alerts** test |
| Smoke: orders | Task 9: the watch-area and refusal tests extended |
| Smoke: layers | Task 13: the three-lenses test extended |
| No idle frames with the new chrome | Task 8: **paused and still** extended; every key classed (`pace.test.ts`) |
| The alert count is reported against ISA-18.2, and F25/F26 revisited if it trips | Task 14 |
| The standing gates (custody ≥ 0.80, parity, the WASM tick, cargo, boundary, web tests and smoke, metrics, readability) | Task 16, Step 2 |
| Captures, axe, budgets, traits, the release note | Task 16 |
| No station number under View as; no alarm hidden by a lens (the Lenses constraint; design §5 as Task 15 amends it) | Tasks 6–10's poison cases (`alerts.test.ts`, `viewLens.test.ts`, `goTo.test.ts`, `orders.test.ts`, `jump.test.ts`), the alerts smoke test's View-as pass (Task 8) and the page-wide View-as check, the glossary left out by `data-glossary` (Task 13) |
| The T+05:10 queue is measured, not asserted (OD26) | Task 14's `queueAt0510`; Task 16's release note |
| CI shards each under about 15 min; the bundle within 404,732 B | Task 16, Steps 2 and 3; the checkpoint after Task 8 |

## Self-review

**Coverage** (design §8's M1.5c row; the standards rulings; the brief's must-haves):

| Item | Task |
|---|---|
| The display events (`CustodyShort`, `CustodyMet`, `TrackStale`, `TrackFresh`; a drop's last measurement and neighbor) | 1 |
| Every frame to the rulings through the one atlas (arch, block, quatrefoil, badges, 48 px); the list glyphs and the rail icon inherit | 3 |
| A frame-matches-SIDC test | 3 |
| Slot maps for every symbol, with their test (geometry and pixels) | 4 |
| Two-level age at constant hue, `FRESH_S` 10, `#a78d31`, `STALE 0:12`, dashed never age; one shared predicate; the label's state on its frame | 2 |
| The LOST mark (the square), its label, its click and its entry; the dotted dead-reckoning tail | 8, 12 |
| Zulu DTG in the strip, from the session's UTC start, one clock sample | 5 |
| Alert tiers by shape and token, the triangle; ISA states; the queue, the bell, the rail; the toast | 6, 7, 8 |
| The lens rule for the alert chrome: the operator's queue in every lens, no `T###` under View as | 6–10, 13 (the page-wide check), 15 |
| ISA-18.2 rate scoring as the revisit trigger; the T+05:10 queue measured | 14 |
| The orders log | 9 |
| The Layers panel as the legend, with the glossary and the S deviation; the search's 2525 forms | 13 |
| Truth salience | 11 |
| The lanes | 10 |
| `--muted` → `#95a4b3` | 5 |
| Readability and axe on every new surface | 2–13 (unit), 16 (suites) |
| Render on demand, the key tripwire and the quiet-key scan | 5–9, 11, 13 (keys classed), 8 (smoke) |
| Focus never on `<body>` from the new chrome (acknowledged rows, rows that move, the toast, the back control) | 7, 8 |
| Lean smoke: one new page load, eight tests extended, three with word edits | 2, 5–10, 13 |
| Captures and reference scenes for the new symbology | 3 (fpx), 16 |
| The bundle tracked per task, the checkpoint after the alerts tasks; CI shards under about 15 min | every task's report, the checkpoint, 16 |
| The release note | 16 |
| The content boundary: no diamond, no `×`, no hostile frame, no vehicle class | 3 (SIDC test), 7 (icons), 15, 16 |
| S5–S10 settled for the M2a UI part | the settlement table; 1, 3, 5, 6, 13 |

TIER-3's lighter friendly blue is M7's, and the 1472H conformance table M1.5d's (the rulings' routing).

**Placeholder scan.** The measured values are each named with the step that measures them: the smoke tests' timeouts
(`(est.)` until timed), the a11y floors (first run) and its timeout, `fewestFriendlyPx`, the drop counts, the `bench`
figures, `trailsInto`'s build time and the trail ratios, `drSegments`, the alert count, the T+05:10 queue, the bundle
per task and the CI shard figures. The SYNC rows name the landed code at `048b519` (B1–B6) and the fix round still to land
(B7), and where each task touches them.

**Type consistency.** These names are spelled the same in every task: `TRACK_STALE_S`, `Neighbor`, `LastMeasured` (the
re-export), `custody_holders`, `track_conditions`, `duplicate_of`, `stale_after_s`; `LastMeasuredAt`, `DropNeighbor`;
`FRESH_S`, `HALF_TICK_S`, `isStale`, `CustodyClass`, `custodyClassOf`, `custodyClass`, `needsMark`; `COVERAGE_FRESH_S`;
`ageClock`, `altitudeAmplifier`, `trackLabel(…, short)`, `ghostLabel(…, untracked)`, `lostLabel`; `TEXT_TRACK_STATE`; `BOX_PX`,
`BADGE_PX`, `BADGE_NW`, `BADGE_NE`, `ARCH_BASE_PX`, `HELD_FILL`, `archPoints`, `stationShapes`, `SIDC`, `TrackCellOf`,
`trackCell({ held, high, mark })`, `ATLAS_SCALE`; `SLOT_MAPS`, `slotBox`, `slotSprites`; `dtg`, `dtgTitle(epochMs, tick,
hz)`, `epochParam`; `alertLog`, `alertsAt` (with `own`), `alertsNow`, `custodyAt`, `custodyOpenAt`, `custodySince(ep,
until)`, `forEachLostMark(log, tick, acks, max, put)`, `lostCrossed`, `lostRows`, `AlertGo`, `AlertEntry`, `AlertView`,
`ExternalEntry`, `Episode` (with `track`); `lensName(own)` and `noticeTrackName` (its wrapper); `goTo`; `SlotPanel`,
`isListPanel`, `TITLES`, `railButtonOf`, `openPanel`, `togglePanel`, `compactNow`, `cardInSlot(selection)`,
`useAlertBadge`; `custodiansInto`; the scratch's `custodians` and `trackMarks`, `trackCellAt(c, i, held, mark)`;
`TRACK_SHORT`, `TRACK_MARK`, `MARK.lost`, `MAX_LOST_MARKS`, `KEY.lost`, `alertTarget`, `GHOST_RELATED`, `GHOST_UNTRACKED`,
`countsHidden`, `LabelState.shownUntracked`; `AlertMarks`; `watchAlertToasts`, `AlertToast`, `keepClear` (exported, with
`ignore`); `OrderRecord`, `orderCards(…, own)`, `inProgress`, `ORDER_CHIP`, `boxOf`; `Lane`, `LANES`, `LANE_OF`,
`LANE_NAMES`, `laneBox`, `laneAt`, `marksInAppended`; `DR_STYLE`, `DeadReckonedBuffers`, `deadReckonedBuffers`,
`segmentDistancesInto`, `deadReckonedCount(spans, …)`; `Mixes.evictions`; `layerGroups`, `LayerToggle`, `LAYER_DEFAULTS`,
`GLOSSARY`, `LINE_PX.contour`, `[data-glossary]`. The store's new keys: `epochMs`, `landedFrame`, `orders`,
`alertFocus` (quiet); `acks`, `alertToast`, `layers` (drawn); actions `ackAlert`, `focusAlert`, `showAlertToast`,
`toggleLayer`. Test ids: `dtg`, `bell`, `alerts-panel`, `alerts-count`, `alert-row` (with `data-key`, `data-level`,
`data-state`; its controls' `data-role`), `rail-alerts`, `alert-toast`, `alert-toast-announce`, `order-card`,
`order-chip`, `orders-count`, `rail-orders`, `untracked-count`; the rail's `data-panel`.

**Consumes, in order.** Each task's Consumes are produced by an earlier task or landed at `048b519` (B1–B6), or by the
fix round SYNC B7 names (Tasks 6, 7, 9 and 13 say where). Task 4's dynamic import, Task 6's `own`, Task 7's `compactNow`
and Task 8's `keepClear` export are produced where they are first read; so are Task 2's `custodyClassOf` (Task 8's map
loop), Task 6's `lensName` and `custodySince` (Tasks 8 and 9 name tracks through the one), Task 7's `openPanel`,
`togglePanel` and `cardInSlot` (Tasks 9, 10 and 13), and Task 9's `boxOf` (Task 10's jumps).

**Review Focus.** Each of its six lines has its test in its owning task: 1 in Tasks 6–8, 2 in Tasks 1, 2, 8 and 14, 3 in
Tasks 5–13 and 8's smoke, 4 in Task 6, 5 in Tasks 5, 7 and 16, 6 in Tasks 6–10 and 13.

**Departures, each argued above** (the controller's to accept, none the owner's): C5 (one custody entry), C7 (the lost
mark's card is its entry), C8 (no pulse on the canvas), C9 (tracked ghosts under the symbols), C10 (one lane on a short
screen), C14 (upper-case cluster badges), C17 (ISA-18.2's trigger, adopted with ruling 6). F10's reversal (the DTG) is ruling
5's, adopted by the controller under the owner's "match a real C2" direction. C18 (the lens rule for the alert chrome) is
the controller's ruling, written into design §5 by Task 15.

## Carries

The carries recorded after drafting, the pre-flight's carries checklist and the M1.5b final review's M1.5c carries are now
planned, each with a test, or routed with a reason: the dash support for the dotted tail (Task 12); the mix cache's
eviction check at 256 tracks and its build time (Task 2); one ink per trail and the two-level age through `trackColorInto`
and `trackInk` to the map, trails, rows and cards (Task 2's palette and five-readers tests); the stale trail's floor and
its newest part against a fresh one's mid-fade, recorded (Task 2); the footprint's landed tokens (Task 13); the card's
`aria-describedby` caption, "Center on" and "Operator picture" kept (Task 7); the focus rules for the new panels and the
toast (Tasks 7, 8); alerts reusing `jumpTo`, with the focus rescue and the toast rule for notices that name a track (Tasks
7, 8, 10, and the Lenses constraint); the search's 2525 forms (Task 13) and the time group's spacing (Task 5); the
study-note citations (Task 16); M1.5b Task 4's m-9 and the focus audit to M1.5d (Task 11's reason; Task 16's carries).
M1.5b Task 5's concern 4 (the Drones list's guard row, `guard 5 s ago · holding T039`) stays unplanned, as the pre-flight
left it: the alert rulings shape the queue's rows (Task 7), where a guard is an Attention entry (Task 6), not the list's;
the row's cut is M1.5d's design review's, which Task 16's carries name.

## Pre-flight and scan findings applied differently

None was declined on evidence, from the pre-flight or from the conflict scan run on this plan before Task 1 (every row of
which is applied, the controller's rulings as settled). Four pre-flight findings were applied in another form than
proposed, each consistent with its evidence:
- **M3:** `TITLES` stays in `ListPanel.tsx`, typed `Record<SlotPanel, string>`, rather than moving to `lists.ts` or
  `SlotPanel.tsx`: `Panel.tsx` already imports it from there, so one import changes nothing.
- **M6:** the stage asks a new `alertTarget` before `clickTarget`, and `clickTarget` returns null for a lost mark, rather
  than `clickTarget` returning `{ select, alert }`: the cursor test and the existing `clickTarget` tests keep their shape,
  and a lost mark's label is covered too.
- **L7:** `forEachLostMark` takes the cap as a parameter (`max`) instead of reading `MAX_LOST_MARKS` itself: Task 6, which
  writes it, precedes Task 8's `marks.ts` constant, and `ui/alerts.ts` stays free of the scene's mark layout.
- **M14:** the lens bar's count reserves its longest text's width with a hidden twin in one grid cell, rather than a
  `min-width` in `ch`, which proportional letters would not hold; the visible View-as legend stays (the controller's ruling).

From the conflict scan, four were applied in another form than proposed, and one finding came up while applying it:
- **P8 (Task 2):** T025's fixture moves to 12.5 s, not 12.4: `trackSnapshot` and `agoFact` floor the f32 age to 0.1 s, and
  `Math.fround(12.4)` (12.3999996…) would read `measured 12.3 s ago`; 12.5 is exact in f32.
- **P38 (Task 7):** `togglePanel` keeps the rail's M1.5b body exactly, the search cleared whenever it opens a panel, and
  `openPanel` leaves a panel already open alone, its search included, since `setListPanel` clears `listQuery`: a request
  that opens must be idempotent in what the operator typed too.
- **D4 (Task 7):** `cardInSlot` moves to `layout.ts` taking the selection (`cardInSlot(selection)`) rather than reading the
  store: `store.ts` imports `layout.ts` for `focusAlert`, so a store import there would make a cycle.
- **Task 9 (d):** the scan asked to state that order ids restart at 1 on `setSession`. They do not, by design: an order's id
  is its pending entry's (`pendingSeq + 1`), and `setSession` resets `pending` but not `pendingSeq` (checked at `e3eb553`),
  so an old session's late answer, matched by id, never reaches a new session's order. The store test reads the ids
  relative to the first, and Task 9's text says why.
- **Found while applying D3 (Task 13):** the number-whole rule for a `T` query (2525's `T39` finds `T039`) also makes `T1`
  find `T001` and `T01` find `T001`, which SYNC B7's m-5 test (`search.test.ts`) expects not to. Its point, `T1` never
  finds `T012`, stands; Task 13 updates its two expectations to `[1, 120, 1204]` and `[1, 12, 19]` with its comment, since
  under ruling 8 `T1` names track 1.
