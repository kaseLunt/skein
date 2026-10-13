# M2a UI Part Implementation Plan: contact on the map, the Mesh readout and the mast

> **OWNER RULINGS (2026-10-01, binding; apply at the pre-flight/sync):**
> - **OD27 (U1, "best C2 approach"):** Truth draws a GHOST at each unheard drone's true position, with an error line to its held symbol. This is the white-cell / after-action convention of ground truth against the perceived picture. As planned.
> - **OD28 (U2, "best C2 approach"): OVERRIDES the plan.** Never-heard drones are listed as ROWS in the Drones list's Out of contact group, status chip `NO REPORT`, in the identity hue (OD22) with the no-contact badge. Fly-to is disabled, with the reason "no position reported". The card shows roster facts only (id, class, tasking known to the station). This is the force-roster convention of fielded C2 systems: a unit not heard from stays listed, marked as having no report. The Mesh tooltip still counts them.
> - **OD29 (U7):** cut links are drawn only at the selected drone, plus the lens-bar count. As planned.
> - **OD30:** the cold-visitor run on OD26's contested scene happens at the M2a UI close-out (private; OD20).
>
> **CONTROLLER RULINGS on the pre-flight (2026-10-02, binding):**
> - **H-1:** Task 4 filters only what enters the operator's log, after the evaluator loop, so the churn count (world
>   truth, in the state) and every digest stay as they are.
> - **H-2:** once departure 5 is retired, a custody link means "the station heard this drone report holding this track in
>   its last heartbeat". Task 5 restates `custody_links_join_custodians_to_operator_tracks` and `custody_quality`'s (c)
>   against the heartbeat's held slot, with a separate reported count of links to silent drones.
> - **Guards from heartbeats:** carried to M2c, with the heartbeat work (a heartbeat flag changes the payload and the
>   digest; the ruling's "M2b" was the old letter, and M2 §14's demo-first slice order moves the heartbeat work to M2c
>   Heal). Task 4's filter is this part's answer; the Picture-side limit stays documented (U10, Task 14's honest limits).
> - **Far Valleys:** F1 → F2 → F3 with the STOP rule stands; the lane's Tasks 1–2 produce the figures, and the owner
>   decides only on STOP (or if F3 is reached).
> - **CI:** `check-mast`'s third gate runner is flagged for the owner at the PR.
> - **The lane:** Tasks 1–3 run first, in a parallel lane cut from `m1-5c-alerts` after M1.5c Task 1's fix round; Task 3's
>   `ci.yml` hunk is held until `main` is merged into the lane's branch (Sync points, "The parallel lane").
>
> Revised 2026-10-02 after a pre-flight against main `3684c3e`, M1.5c Task 1 and the fixed M1.5c plan.


> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal.** Make north-star moments 3 and 4 visible in the C2 frame. Moment 3: drones fall silent and age, the
mesh splits, and the cut-off drones carry on. Moment 4, its mast half: the 90 m mast extends the station's
reach (Far Valleys). M2a's engine part built the knowledge (CONTACT, MESH, RADIO_LINK, the station's card);
this plan draws it:
- the Picture lens draws drones from the station's heartbeats alone, retiring M1c departure 5;
- silent drones keep their hue, step down one tone and carry the amber no-contact badge and `LAST 0:42`;
- out-of-contact groups get outlines, and the status strip gets `Mesh 35/50 · 1 group out`;
- a silent drone's card is the station's frozen record, under an "as last heard" banner; a drone the station has never
  heard is a `NO REPORT` row with a roster card (OD28);
- the Truth lens draws the true radio links (`C`) and the silent drones' true positions;
- the engine front adds fleet groups (D23), a landed engine feature that no committed scenario now uses, and Far
  Valleys, a single 6-drone team alone in the far valley (OD38), with a gate and a parity case across the mast's
  raise (OD18, D2's headline).

**Architecture.**
- **Engine front** (Tasks 1–4; Tasks 1–3 in the parallel lane, before M1.5c merges). Fleet groups are a scenario form
  only: a one-group fleet reads and writes as today, so no digest moves (Task 1). `skein coverage-map` measures the
  station's reach and drone-to-drone links with the model's own loss; Far Valleys is designed from it (Task 2). `skein
  check-mast` gates it, and a parity case resumes across the raise (Task 3). Contact display events and the frame's code
  tables complete the contract (Task 4), the log filtered after the evaluator has counted every transfer. Events are
  outside the digest; no `SNAPSHOT_FORMAT` step.
- **Transport** (Tasks 4–5). The worker posts CONTACT, MESH and RADIO_LINK with every frame. The custody
  links become the station's in the engine: `Sim::custody_holders`, M1.5c's one function behind the LINK
  layer and the custody events (C2, S9), reads the station's heard fleet, the entries CONTACT's held
  columns are written from. The worker posts `custodyLinks()` as before, so the drones' own duties never
  reach the page, and every reader of `curr.links` (through `scene/holders.ts`) follows station knowledge
  unchanged.
- **Display frame** (Task 5). `frameCache` gains `contact` (one row per fleet row), `mesh` and
  `radioLinks`. Picture keeps no drone or vehicle truth (`droneCount` and `vehicleCount` 0) and no radio
  links; Truth keeps all three; View as writes one heard row for the viewed drone.
- **Scene and chrome** (Tasks 6–12). Atlas cells carry the silent tone and the badge; outlines and comms
  are wide-line layers in `useFrame` that ask for no frame of their own; the Mesh readout and the station
  card are React chrome sampled at the figures' rate.

**Tech stack.** Rust 1.93 (edition 2024), wasm-bindgen; React 19, three 0.185, @react-three/fiber 9,
zustand 5, Vite 8, Vitest 4, Playwright 1.61, `@axe-core/playwright` 4.13.0. **No new package.**

**Spec.**
- [M2 design](../specs/2026-09-28-m2-contested-design.md) ("M2 §n"): §1, §3.3, §3.4, §7.2's "heard", §9,
  §10, §11, §12, §13's mesh and picture-age rows, §14 (fleet groups, the slice order, M2a's exit
  criteria), §17 item 1, D1, D2, D12, D15, D23, D25, D27, OD22.
- [M1.5 design](../specs/2026-09-29-m1-5-c2-frame-design.md) ("design §n"): §4.1, §4.3, §4.5, §4.7,
  §4.8, §4.9, §4.11, §6 (M2a's slots), and its [build notes](../specs/2026-09-29-m1-5-c2-frame-build-notes.md)
  ("notes §n") §3 and §7.
- [M2a engine release note](../releases/m2a-radio-engine.md), "Carried forward: to the M2a UI part" and
  "The merge"; [main spec](../specs/2026-09-24-skein-design.md) ("main §n") §5.4 and §9.
- The adopted M1.5c standards rulings (the M1.5b ledger, 05:28): two-level age, the hollow lost square,
  the 2525D frames and badge anchors, Zulu. The private detail stays out of the repository; this plan
  restates what it needs in its own words, and no vendor's material is quoted into it.
- The [M1.5c plan](../plans/2026-10-01-m1-5c-alerts-orders-and-legend.md) (fixed at `d6042fe`), whose table "Settled for
  the M2a UI part (S5–S10)" and Global Constraints ("Lenses (design §5, F37)") this plan builds on. **Tasks 4–14 run after
  M1.5d** (R3), on `main` at `bced299` (M1.5c and M1.5d merged) merged into `m2a-ui`; Tasks 1–3 ran before, in the
  parallel lane (Sync points).
- The [M1.5d plan](../plans/2026-10-05-m1-5d-imagery-and-close.md) (its sync point L1 names what this part shares with
  it) and the [M1.5d release note](../releases/m1-5d.md): R2's strip with OD42's last step and the Keys button at the
  rail's foot, D4's two rates (text figures at 1 Hz, queries at 2 Hz), the Layers panel's Basemap rows (Relief or
  Imagery, the MGRS grid), OD43's area figures, OD44's Space, and PR #10's CI lesson (Global Constraints).
- Owner rulings OD27–OD30 (top of this file); OD22 (constant hue per identity), OD26 (the five-second trouble
  moves to the contested world), US English in every user-facing string.

**North-star check (OD6).** Moment 3 ("the mesh splits, the cut-off drones carry on"): Tasks 5–9 and 12
show it in Picture, and Tasks 10–11 show in Truth that the silent drones keep working. Moment 4's mast
half: Tasks 2, 3, 8 and 13 (Far Valleys: the group outlined, the mast badge, the group back within 5 s).
Moment 1: OD26 moves the five-second test's "trouble" to the contested scene, Cut Off at the cut (Task 13).

## Sync points

**Two lanes** (M2 §14, OD14; the controller's lane ruling). Tasks 1–3 touch only the engine, the CLI, scenarios and
tools, and run first in a **parallel lane** while M1.5c's Tasks 2–16 proceed ("The parallel lane", below). Tasks 4–14
run on the same branch, `m2a-ui`, once M1.5d has merged (R3) and `main` at `bced299` has been merged into it. This revision (2026-10-02)
re-anchored every item against **main at `3684c3e`** (M1.5b, PR #8, on M2a's engine), **M1.5c Task 1 at `004a977`**
and the **fixed M1.5c plan at `d6042fe`** (`docs/plans/2026-10-01-m1-5c-alerts-orders-and-legend.md`). S1–S4 have landed on main; S9 has landed with
M1.5c Task 1; S5–S8 and S10 are settled by the fixed M1.5c plan, so each names its code as that plan writes it.
S9 and Task 4's engine anchors are re-checked at **`313ec0c`**, the head of M1.5c Task 1's fix round (`649eb4f`,
`95b44b3`, `313ec0c`). **The lane was cut at `313ec0c`, the commit the fix round's re-review approved; re-check S5–S10
against the merged M1.5c before Task 4**; where a step depends on one, it says `SYNC Sn`. A few more names from the M1.5c
plan are consumed where a task meets them, all now landed: `custodiansInto` (M1.5c Task 8; Task 5), the lens bar's
`untracked-count` (M1.5c Task 11; Task 11), `alertCount.test.ts` and `c-alerts.json`'s `queueAt0510` (M1.5c Task 14;
Task 5), and the Lenses constraint (Global Constraints).
**Re-checked 2026-10-03 against M1.5c Tasks 1–6 as landed** on `m1-5c-alerts` at `95fc05d`: S5 and S6 have landed there,
as have S7's Task 6 half (the alert derivation and its acknowledgment key) and S10's order and DTG (Task 5). **Re-checked
again against M1.5c Tasks 7–11 and the controller's Task 7a as landed** on `m1-5c-alerts` at `478fd83` (Task 11 still in
review there): S5's `MARK.lost`, S7's Task 7 half and `boxOf`, and S10's bell, `openPanel`, `togglePanel` and `cardInSlot`
have landed, and the scene draws in its own canvas (Global Constraints, "The scene's own canvas"). **Re-checked a third
time against M1.5c Tasks 12–16 as landed** on `m1-5c-alerts` at `d1c2893`, M1.5c complete: S8 has landed (the dotted
tail's dynamic dash, Task 12; the Layers panel, `layerToggles.ts` and the per-layer drawn counts, Task 13), with Task 14's
alert count and staleness on-delay, Task 15's amendments and Task 16's CI step, fixed-start captures and shard figures.
Tasks 4–14 follow that code: every M1.5c name they take is landed code, and no re-check marker remains (Sync log,
2026-10-04). **Re-checked a fourth time against M1.5d as landed** (`main` at `bced299`, PR #10; Sync log, 2026-10-11).
M1.5d changed no file under `crates/`, so S4, S9 and every engine anchor stand as M1.5c left them; it changed much of
the web code Tasks 5–14 build on, and every name they take from it is now the landed one, at the landed file: R2's strip
(`stripLayout.ts`, `useStripForms`, the exercise name leaving below its floor, the Keys button at the rail's foot), D4's
rates (`FIGURE_HZ` 1, `QUERY_HZ` 2) and the cards' sampling, the Layers panel's Basemap rows and `'grid'`, `KEY.grid`
(11) beside M2a's reserved 9 and 10, OD43's area figures and OD44's Space. The finding the 2026-10-04 pass left open
for the controller is closed by its ruling ("The parallel lane", Merge).

| Id | Status | The API this plan builds on | If the merged code differs |
|---|---|---|---|
| S1 | **Landed** at `3684c3e` (M1.5b Task 6, `a74f322`…`766d37c`, and the final-review round) | `ui/Card.tsx`: `CardHead({glyph, name, eyebrow, chips?, fresh?})`, whose `h2` is the focusable heading (`tabIndex` −1); `Facts({facts})` with `Fact {label, value, warn?, title?, testId?, mono?, wide?}`; `CardSection({title, action?, children})`; `CardActions`. `ui/cardText.ts`: `altitudeFact`, `motionText`, `fromGsText`, `agoFact`. `DronePanel.tsx`: the pure `droneCard(info, s, session)`, whose sixth fact is `Last report`; the module-local `CHIP` and `EYEBROW` (`Drone · friendly air`); the actions `View as D12` (`view-as`), **`Center on`** (`center-on`, `CenterOnIcon`, `aria-label="Center on D12"`, `title="Center the view on D12 (F)"`) and `Footprint` (`show-footprint`), which under View as takes `aria-disabled={viewing}` with a guarded `onClick`, styled by `.btn.quiet[aria-disabled='true']`: the focus stays on a control that cannot act (the final review's I-1); `factorsOpen.drone` stays the WHY toggle's, open for the next drone. `Panel.tsx:21`'s `panelCaption`: `D12's own record` under View as, `Operator picture` otherwise. **Since M1.5d (D4, checked at `bced299`)** `DronePanel` reads its words and figures once a second: `useSampled(() => …, FIGURE_HZ, shallowEqual, answers)` with `answers = useStore((s) => answersKey(s, id))` (`state/queryRule.ts`), the drone's answer through `usableInfo`; `readability.test.ts`'s figure-cadence tests pin both, and that the store's answer reaches no card live | Apply the intent at the landed names. `CHIP` and `EYEBROW` are module-local, so Task 9's cards live in `DronePanel.tsx`, and its station card samples as the drone card does (Task 9, Step 4) |
| S2 | **Landed** at `3684c3e` (M1.5b Task 7 and the final-review fix round) | `Panel.tsx`: below 1500 px the card takes the list slot (`data-slot="slot"`) with a back control (`back`, `Back to Drones`); `headingTakesFocus` (`:60`), `rescuesFocus` (`:73`: a control that goes away with the focus hands it to the card's `h2`), `handBack` (`:98`: back to the row, `data-sel`; Esc and close to the opener); ↑ ↓ Home End step the open list's rows (`:182–194` at `bced299`: `stepRows`, then `s.select(to.select)` and `flyTo`). The store's `closeCard()` sets `returnTo` (quiet), `focusReturned()` clears it; `noticeTrackName` (`store.ts:721` at `bced299`); `askedHolder` (`holders.ts:32`). `trackCard.ts` and `TrackPanel.tsx` are the pattern for a pure card and its panel | Task 9's station and roster cards render inside `DronePanel`, so they take the slot rule unchanged. Their Silent↔Heard swap unmounts a focused action button and relies on `rescuesFocus` (Task 13 checks it in the browser) |
| S3 | **Landed** at `3684c3e` (M1.5b Task 9, `2aac318`, `811f3dc`) | `scene/footprintOutline.ts`, position-independent: `outlineLoops(cells, grid)`, `chaikin(loop, passes)`, `CHAIKIN_PASSES` 2, `smoothOutline(cells, grid)`, `drapeLoopsInto(out, capacity, loops, liftM, height)`, `OutlineInputs`, `newOutlineInputs()`, `outlineDue(m, cells, grid, terrain)`. `scene/Footprint.tsx`: `FOOTPRINT_OUTLINE_ALPHA` 0.6, `FOOTPRINT_RING_ALPHA` 0.4, `FOOTPRINT_STYLES { outline, ring }`; `FootprintState = Pick<SkeinState, 'lens' \| 'selection' \| 'showFootprint' \| 'droneInfo' \| 'curr'>`; `drawsFootprint(lens)`; `footprintAnswer(s): DroneInfo \| null` (gated on `drawsFootprint`, a drone selection, `showFootprint` and `usableInfo`), which `Footprint({ session })` reads by `useStore(footprintAnswer)`, skipping a repeat by `sameAnswer(info, res.drawn) && res.drawnFor === session` and drawing the ring at `info.pos`, radius `fieldOfRegardM(session.sensor, info.agl)`. The M1.5b ledger: "M2a swaps footprintAnswer(s)". M1.5d (D11, checked at `bced299`) premixes `FOOTPRINT_STYLES`' inks over `terrainLit`, the ground they are drawn on, and changes nothing `footprintAnswer` reads | Task 9 extends `footprintAnswer` (pre-flight H-3): `FootprintState` adds `'stationInfo'`, and a silent drone's answer is its station record |
| S4 | **Landed** at `3684c3e` (the OD25 merge, `99480c5`; verified at `skein-wasm/src/lib.rs:49–53`, `:187–215`, `frame.rs:1–10`) | `frameStrides()` is `{drone 6, vehicle 6, fleet 5, track 14, link 4, trail 121}`; `SNAPSHOT_FORMAT` 7; `frame.rs` has `write_contact`, `write_radio_links`, `write_mesh`, and its module comment's last sentence still keeps the three layers out of `frameStrides()`; the WASM exports `contact()`, `radioLinks()`, `mesh()`, `stationDroneJson(id)`. M1.5c adds no layer, nor does M1.5d, which changed no crate (`git diff --quiet 5d7f969 bced299 -- crates`). M1.5d's web side adds `QueryResults.resources` (the probe's cold load), which `sim.worker.ts`'s `query` answers before its sim check | Task 4 appends its three entries to the landed set, and its `station` query beside `drone` |
| S5 | **Landed** at `95fc05d` (M1.5c Tasks 3–4 and their fix rounds); `MARK.lost` at `478fd83` (M1.5c Task 8) | `BOX_PX` 48. In `scene/symbolGeometry.ts`: `BADGE_NW` (C − 15, C − 13), `BADGE_NE` (C + 15, C − 13), `BADGE_PX` 10, both anchors `Point`s; `LINE_PX.badge` 1.5 is M1.5c's (M2a reuses it, never redefines it); `archPoints()` and `stationShapes()` exported for `drone-ghost` and `ground-station-mast`; `SymbolSpec.sidc`. Handover is the NW badge; **no cell is dashed**. Drone cells 0–3, track cells 4–11 (`trackCell({ held, high, mark })`, `4 + 4·held + 2·high + mark`), then `ground-station`, `ghost`, `ghost-untracked`, `selection`, `foot`, `lost`: **M2a appends after `lost`**. `scene/slotMaps.ts` (`SLOT_MAPS`) reserves the drone's `no contact` (NE, **broken ring**, `reserved('M2a', 'atlas')`; never a slash, which M1.5c's content-boundary tests reject on any symbol), `silent` (tone, "friendly at 0.78 luminance") and `last heard` (line 2, `LAST 0:42`), and the station's `mast up` (NE) for M2a; M2a moves each live in `slotMaps.ts` and `slotMaps.test.ts`, and the no-contact badge takes the reserved NE slot. `marks.ts`: the landed `MARK` ends at `lost` 5 (M1.5c Task 8), so M2a takes `group` 6 and `droneGhost` 7; M1.5c Task 8 added `MAX_LOST_MARKS` (16) to `MAX_MARKS`, and Task 11 a ghost mark's `state` bit `GHOST_UNTRACKED` 2 (`MARK.ghost`'s alone; Task 11's minor round, `373eab8`, removed `GHOST_RELATED`, which nothing read). `labelKeys.ts`'s `KEY` runs to `lost` (`8 * KEY_SPAN`, M1.5c Task 8), then `grid` (`11 * KEY_SPAN`, M1.5d Task 4, with `GRID_NORTHING`), its comment reserving 9 and 10 for M2a: M2a takes `group` 9 (Task 7) and `droneGhost` 10 (Task 10), no collision (`readability.test.ts` bans selecting labels by a key prefix, since `1…` starts `10…` and `11…` too; `isKey` reads a kind by its span). The landed pins a new live cell extends: `slotMaps.test.ts`'s list of the atlas conditions drawn now ("Seven against a base"), `readability.spec.ts`'s slot-map sprite count (`toHaveLength(7)`, `:1066` at `bced299`), and `symbolGeometry.test.ts`'s count of the atlas's open strokes (`2 * (4 + 2)`). **The `ground-station-mast` cell draws its stalk and ring as one open path** (a separate stalk is a bare two-point stroke and fails M1.5c's collinearity rule; Task 8). `symbolGeometry.test.ts`'s width-role rule, as M1.5c Task 3 rewrites it, names `symbolGhost`, `symbolGhostUntracked`, `symbolHighFrame`, `badge` (the handover's NW badge) and `symbolStroke` by cell name, and checks every attention stroke at `symbolStroke` | **If `BOX_PX` is still 40, STOP**: the badge needs the 48 px cell, and M2a does not resize the atlas. The width-role rule and the open-stroke count learn M2a's cells (Tasks 6, 8, 10), and the two drawn-condition pins its live conditions (Tasks 6, 8) |
| S6 | **Landed** at `95fc05d` (M1.5c Task 2; `lensName` with Task 6) | `FRESH_S` 10 in `scene/trackState.ts`, beside `isStale` and `custodyClassOf(custodians, linked, slots)`, the one age rule and the one custody-class rule (C3; the engine's `custody_class` is the same rule). M2a adds no threshold of its own beyond `MESH_ATTENTION_S`. Map amplifiers are upper case: label line 2 and cluster badges, so M2a's word is `LAST` (`LAST 0:42`), its badge part `3 OUT`, its group label `4 OUT`, the mast `MAST 90 M`, a drone ghost `TRUE POSITION`; panels, cards, tooltips and the strip keep sentence case (`last 0:42` in a list row or a banner). `ageClock(s)` (whole seconds, floored) and `altitudeAmplifier(aglM)` (`250 M AGL`, rounded to 10 m) exist in `ui/labels.ts`: M2a adds no copy. `lensName(own)` in `ui/trackNames.ts` is the one pure track namer (a station number in Picture and Truth, the identity under View as): any M2a surface that names a track calls it. M1.5d (checked at `bced299`) adds `LabelText.heard` (words a screen reader hears after line 1: an area label's figure, OD43) and the priorities `areaPending`, `area`, `boundary` and `grid`; `ageClock`, `altitudeAmplifier`, `droneLabel`, `badgeText`, `ghostLabel` and `PRIORITY.{alert, ghost, station, untracked}` are as M2a reads them | Apply the landed case |
| S7 | Task 6's half **landed** at `95fc05d` (`e525907`, `57351c9`, `95fc05d`); Task 7's at `478fd83` (`3297762`, `6dbe80c`), `boxOf` with Task 9 (`eb28180`) | `ui/alerts.ts`, landed: `alertLog(events, hz)`, `alertsAt(input: AlertInput): AlertView` (`AlertInput { log, tick, duration, acks, place, short?, extra?, own? }`; `short`, M1.5c Task 8's, is optional, so M2a's callers leave it out), `alertsNow(s, extra?)` (memoized on what it reads, `extra` by identity; `s` picks `events`, `landed`, `acks`, `coordFormat`, `session` and `lens`), `custodySince(ep, until)` (the custody entries' one duration rule; M2a's comms rows date from FLEET's age, not from it), `AlertEntry` (with `ackKey`, `annunciated`, `state`, `count`, `counted`), `AlertGo` (`number`, `drone`, `point`, `box`) and `ExternalEntry { key, level, onset, name, message, go, holding }`, which `AlertInput.extra` takes (`cause: 'external'`, `count` 1, `counted` while holding and unacknowledged; `KEEP_S` 60). An acknowledgment names one annunciation, `ackKey` = `key@annunciated`; an entry from outside the log annunciates once, at its onset, so `alertsAt` gives it `` `${key}@${onset}` ``. The store, landed: `landedFrame` (quiet), `acks` (drawn: each `ackKey` with the tick `ackTick` reads after its last `@`) and `ackAlert(ackKey)`, the key alone; `resetEvents` drops an acknowledgment annunciated after the branch. M2a feeds its rows as `ExternalEntry`s from **`landedFrame`**, `holding: level === 'attention'`. Landed with M1.5c Task 7 (`478fd83`): icons in `ui/icons.tsx`, `AlertIcon` and `AttentionIcon`, each `{ hollow? }`, and `InfoIcon` (a ring, no `hollow`); `AlertsPanel.tsx` reads `alertsNow(s)` in **two** places: the one badge reading the bell and the rail share (`sampleBadge`, behind `useAlertBadge()`, which the strip's `Bell` and the rail's badge both call; Task 7 review m-12) and the panel's own (`readPanel`, through `useSampled`; its head count reads the badge's one reading since M1.5c's final review, `c52e2d5`; both names unchanged at `bced299`, `AlertsPanel.tsx:52` and `:112`); a new counted Attention entry is said politely in the toast's live region (`attentionNote`, from the badge reading), and a loss assertively by the red toast alone (`AlertToast.tsx`, M1.5c Task 8, its own region); an entry's name is set in Plex Mono (`alert-name mono`); each row's Acknowledge calls `ackAlert(e.ackKey)`; `goTo(go)` (`ui/goTo.ts`) returns to Picture under View as, then sends a point or a box straight to `flyTo` (no fallback) and selects and centers on a drone; `focusAlert(key, { take })` brings an entry into view, focusing it unless `take` is false (M1.5c Task 10's fix round: a timeline jump shows its entry without taking the focus). `boxOf(polygon)` in `scene/flight.ts` is the one box rule (`Extract<FlyGoal, { kind: 'box' }>`; M1.5c Task 9), which the Areas list and `jumpTarget` read. Since M1.5c Task 14 (`e8da7be`, `2a7fbbd`, checked at `d1c2893`) staleness opens its entry after the same 10 s on-delay as custody, by one rule (`arise()`), the map marking a stale track at once, and `annunciations(ep)` is exported for the alert count; neither touches an entry from outside the log, and the names above are unchanged | Task 12 maps into the landed type and routes both readings through one `queueNow(s)` (Task 12, Step 3), so the bell, the rail and the panel count one queue |
| S8 | **Landed** at `d1c2893`: M1.5c Task 12 (`dd279a5`, `00d75f9`) and Task 13 (`82b46e1`, `8d2417e`); **extended by M1.5d** (Tasks 3 and 4: the basemap and the MGRS grid), checked at `bced299` | **`ui/layerToggles.ts`**, import-free (M1.5c Task 13's D1: the store reads the defaults without importing the legend, which reaches the scene's layers): `LayerToggle = 'contours' \| 'roads' \| 'context' \| 'trails' \| 'links' \| 'errorLines' \| 'grid'` and `LAYER_DEFAULTS` (every one on **but `grid`**, off by default, M1.5d's D3), both re-exported by `layers.ts`; its comment already says M2a adds `'comms'` there, off by default. `ui/layers.ts`: `layerGroups(ctx: LayersContext { lens, viewDrone }): LayerGroup[]`, a group `{ id: 'basemap' \| 'picture' \| 'truth' \| 'view'; title; rows; foot? }`, a row `LayerRow { id, label, caption?, swatch: Swatch, toggle: LayerToggle \| 'footprint' \| 'basemap' \| null }` (`'basemap'` is the Basemap row's Relief or Imagery control, the store's `basemap`, no checkbox); `Swatch` a glyph `{ kind: 'glyph', cell, ink: 'friendly' \| 'truth' \| 'alert' \| number }`, a line `{ kind: 'line', color, widthPx, opacity, dash: { on, gap } \| null }`, a `ground`, a `wash` or a `badge` (M1.5d: a group badge's words on a label pill); the module-local `line(style, color?)`; `toggleOff(toggle, lens, hasGrid = true)` (the footprint's under View as, and the grid's on a terrain with no UTM frame). The groups at `bced299`: **Basemap** `basemap` (`Relief or Imagery (B)`), `contours`, `roads`, `context`, `grid` (`MGRS grid`), `boundary`; **Picture** `drone`, `handover`, `badge`, `track`, `stale`, `attention`, `high`, `ellipse`, `leader`, `links`, `trails`, `deadReckoned`, `areaP1` (its caption says what an area label's figure counts, OD43), `areaP2`, `orders`, `footprint`, `lost` (operator lenses), `station`; **Truth** `ghost`, `untracked`, `errorLines`. The store adds `basemap`, `imagery` (drawn), `imageryState` and `contourMemory` (quiet), `setBasemap` (`B`), and `contoursFor`, which switches `layers.contours` with the basemap shown; `setSession` restores `LAYER_DEFAULTS` and Relief; `GLOSSARY`, rendered as `<dl data-glossary>`. The store's `layers` (drawn, `pace.test.ts`) and `toggleLayer(id)`; `setSession` restores `LAYER_DEFAULTS`. `LayersPanel.tsx` gives each toggled row a checkbox named from its label (`showName`: `Show contours`, `Show error line: vehicle to its track`, by which the smoke test finds it) and passes a glyph's ink to `SymbolGlyph` as it is. Each toggled layer reads `useStore.getState().layers.<id>` in its own frame loop (`TruthLens.tsx` for `errorLines`: off, nothing computed, sent or drawn) and writes what it drew to `sceneStats` (`linkSegments`, `roadSegments`, `contextShown`, `contourAlpha`, `errorLineSegments`, `trailSegments` and `drSegments`; M1.5d adds `imageryOn`, `gridSegments` and `gridStep`), which M1.5c's three-lenses smoke test unchecks to 0 and back (the grid, off by default, proved in reverse: checked on, then off); `layers.test.ts` pins every swatch to its source, the toggled list (`['basemap', 'context', 'contours', 'errorLines', 'footprint', 'grid', 'links', 'roads', 'trails']` at `bced299`), `LAYER_DEFAULTS` equal to the toggled rows less `footprint` and `basemap`, every default on but `grid` (`['grid']` off), and each layer's read of its toggle in `../scene/` (`MgrsGrid.tsx` for `grid` among them). `drawsStationAlerts(lens)` (`Symbols.tsx`), `placeholderOf(panel, lens)` (`ListPanel.tsx`), the `L` key. M1.5c Task 12: `WideLineStyle.dash` (`{ on, gap }` px, at `scaleDashes(w, mpp)`) with `dynamicDash`, a dashed layer rewritten every frame whose distances `segmentDistancesInto(w, count)` writes, each run of joined segments measured from its older end; `DR_STYLE` (`{ on: 1.5, gap: 3 }`, the dotted dead-reckoned tail), `LINE_PX.deadReckoned` 1.5; `drawTrails` (the frame step, unit-tested in Node with real wide lines) and `disposeTrailLayers` (a layer frees its wide-line sets on unmount). M2a adds **`'comms'` to `layerToggles.ts`'s `LayerToggle`** (default off), so the Comms layer is `layers.comms`, not a store key of its own; appends rows to `picture` and `truth`; and draws weak links with the dash | Landed as above: Tasks 10, 11 and 12 use these names |
| S9 | **Landed** at `004a977` (M1.5c Task 1, C2), its fix round at `313ec0c` | `Sim::custody_holders()` (`pub(crate)`, `frame.rs:233`) is **one** function: it feeds `write_custody_links` (`frame.rs:247`) and `track_conditions` (`sim.rs:1002` at `313ec0c`, through the pure `custody_counts`), hence `CustodyShort` / `CustodyMet`; nothing in `SimState` reads it, so the swap moves no digest. The fix round added the pure `custody_class(custodians, linked, slots)` (`sim.rs:273`, the web's `custodyClassOf`) and `custody_counts`, both fed by `custody_holders`. **Task 5 Step 2 swaps its body** to the station's heard fleet (`picture_held_track`), which makes the LINK layer and the custody events station knowledge together. (M1.5c's S9 and C2 call it "Task 5 Step 6", the draft's numbering; it is Step 2 here.) Two engine tests read the links as drone state and are restated by the controller's H-2 ruling | Swap the landed function's body; never add a second rule |
| S10 | Task 5's half **landed** at `95fc05d` (`3b31353`, `6484a79`: the order and the DTG); Task 7's at `478fd83` (the bell, `openPanel`, `togglePanel`, `cardInSlot`); **R2's mechanism and OD42 3 landed with M1.5d** (Task 7, `ce4addd`, `13ac74f`; Task 12b, `baa59ee`, `9991c5f`), checked at `bced299` | The strip is `<header className="status-strip" ref={stripRef} aria-label=…>` (`Hud.tsx:368` at `bced299`), left to right: `SKEIN` · exercise · [clock `T+05:10` · DTG · rate chip · time chip] · spacer · custody · **(Mesh)** · fleet · message rate (and its hidden measuring twin, `.message-rate-twin`) · bell. **The Keys button left the strip** for the tool rail's foot at every width (OD42 3: `ToolRail.tsx:117`, `rail-button rail-foot`, `aria-label="Keys"`, title `Keyboard shortcuts (?)`), so the bell is the strip's last part. `Hud.tsx:412`'s comment reserves the Mesh slot between the custody summary and `<FleetBar>`. Every part that never yields carries `data-strip="fixed"` (`app.css`: `.status-strip > [data-strip='fixed'] { flex: none; }`); the exercise carries `data-form` (`whole`, `cut` or `gone`: visually hidden, still read out, SKEIN's `title` naming it) and its cap (`maxWidth`), the message rate `data-form` (`shown` or `folded`). R2 is **`ui/stripLayout.ts`**, pure: `stripLayout(width, w: StripWidths): StripForms`, `StripWidths { fixed, exercise, messageRate, mesh: { full, compact, icon } \| null }` (each Mesh form with its gap), `StripForms { exercisePx, exercise, messageRate, mesh: 'full' \| 'compact' \| 'icon' \| null, short }`, `EXERCISE_FLOOR_PX` 80; its steps 3 and 4 (the Mesh's compact and icon forms) are written and unit-tested at the M2a plan's stand-in widths (`stripLayout.test.ts`: `mesh = { full: 172, compact: 94.7, icon: 55 }`), and its step 5 takes the exercise out of the row below its floor (OD42 3). `Hud.tsx`'s `useStripForms(compact)` (`:224`) measures the strip alone (one `ResizeObserver` and one `MutationObserver`, both on the strip; a face's `loadingdone`; `stripLayout.test.ts` checks this in the source) and passes `mesh: null` (`:246`). Landed with M1.5c Task 7: the bell (`Hud.tsx`'s `Bell`, reading `useAlertBadge()`, its click `openPanel('alerts')`, its worst level shown by shape too since M1.5d, `bell-level`), and `ToolRail.tsx`'s `openPanel(p: SlotPanel)` opens a slot panel and keeps it open (a second call changes nothing, its search included), a card in the slot giving way first by `cardInSlot(selection)` (`ui/layout.ts`, the one card-in-slot rule); `togglePanel(p)` is the rail's and the keys' (`N`, `O`, `L`), and hands a focus in the list slot to the panel's rail button first (`railButtonOf`, M1.5c Task 9's fix round) | Task 8 puts Mesh in that slot, with no `data-strip="fixed"`, and passes its three measured forms through `useStripForms` into the landed `stripLayout`, writing no second rule; its click is `openPanel('drones')`, with no rule of its own (Global Constraints, R2; Task 8) |

### The parallel lane

| Task | Lane | Branch and checkout |
|---|---|---|
| 1. Fleet groups | **Parallel lane** | `m2a-ui`, in the worktree `skein-m2a-ui` beside the main checkout |
| 2. The coverage map, Far Valleys | **Parallel lane**, after Task 1 | the same |
| 3. The mast gate, parity | **Parallel lane**, after Task 2; its `ci.yml` hunk **held** (Step 5) | the same; Step 5 on `m2a-ui` in the main checkout, after `main` is merged in |
| 4–14 | **Main lane**, after M1.5d merges (R3) | `m2a-ui`, `main` at `bced299` merged in, in the main checkout |

- **When.** The lane started once this revision landed and M1.5c Task 1's fix round was approved: both edit `sim.rs` and
  `frame.rs`. It was cut as `m2a-ui` from `m1-5c-alerts` at `313ec0c`, the commit that closed that round:
  `git worktree add ../skein-m2a-ui -b m2a-ui 313ec0c`.
- **Who.** General-purpose implementers. Serena auto-activates only on the main checkout, where M1.5c's implementers
  work, so a symbolic edit from the worktree would land in the wrong tree; the lane uses Grep, Read and Edit.
- **What.** Tasks 1, 2 and 3, in order. Together they edit only `crates/skein-engine/src/{scenario.rs,sim.rs,
  testworld.rs,frame.rs}`, `crates/skein-cli/{src/lib.rs,src/main.rs,src/coverage.rs,src/mast.rs,tests/cli.rs}`,
  `web/src/transport/types.ts`, `scenarios/far-valleys.json`, `scenarios/inputs/far-valleys-parity.json`,
  `tools/{parity,metrics}/cases.txt`, `docs/metrics/far-valleys.json` and `docs/perf/m2a-ui/*`. M1.5c's Tasks 2–16 edit
  none of these (checked against every per-task Files list at `d6042fe`). The one file both touch is
  `.github/workflows/ci.yml` (M1.5c Task 16, as landed at `d1c2893`, added the alert logs' check to the parity job and
  left both matrices as they were, `gates: [custody, contact]` and four web shards, with the shards' measured figures in a
  comment), so **Task 3's `ci.yml` hunk is held** until the lane merges (Task 3, Step 5).
- **Checks.** Every lane commit passes `cargo test --workspace`, `cargo clippy --workspace --all-targets -- -D warnings`,
  `python tools/check_boundary.py`, `bash tools/parity/parity.sh` and `bash tools/metrics/summaries.sh --check` in the
  worktree, on its own branch and its own `target/`; M1.5c's runs are unaffected. M1.5c's implementers share the machine:
  check the load before any timing (Global Constraints, "Parallel work"). The worktree needs its own `web/node_modules`
  (`cd web && npm ci`) for Task 1's typecheck, and builds its own WASM package for `parity.sh`.
- **Merge** (R3, the controller's ruling of 2026-10-04: after M1.5d, not after M1.5c). The merge is the controller's merge
  step on `m2a-ui`, in the main checkout: `main` at `bced299` (M1.5c's PR #9 and M1.5d's PR #10) merged in, in one merge
  commit, its one conflict, the main spec (the lane's OD39 amendments beside M1.5c's and M1.5d's edits), resolved by
  keeping both sides' text. The worktree `skein-m2a-ui` was switched off `m2a-ui` first (it holds `m2a-ui-plan` for this
  plan's refreshes). Two held steps land at that step, each its own commit: the Far Valleys alert-count ruling (below),
  and Task 3 Step 5's `ci.yml` hunk, the `mast` gate in the `gates` job of M1.5d's `ci.yml` (the web matrix untouched).
  Then Task 4.
- **Far Valleys and M1.5c's alert count: closed** (the controller's ruling of 2026-10-04, applied at the merge step).
  `web/src/alertCount.test.ts` requires every committed world in exactly one list; Far Valleys (Task 2, `fleet.policy`
  custody) joins a third, `CONTESTED_WORLDS`, **reported, not gated**: its team's silence of about 460 s is the scenario's
  design, not the steady-state operation ISA-18.2's rate lines describe. `docs/perf/m1-5/c-alerts.json` is regenerated
  there (`ALERTS=1`), Far Valleys reported apart and every gated world's figures byte-identical. Task 5's alert count
  (Step 2) runs on that file.
- **Far Valleys early.** The lane's Task 2 settles the geometry (F1 → F2 → F3, then STOP) before the main lane starts;
  a STOP, or reaching F3, goes to the owner then (the controller's Far Valleys ruling).

## Global Constraints

- **Repository.** One branch, `m2a-ui`, in two places (Sync points, "The parallel lane"). Tasks 1–3: `m2a-ui`, cut from
  `m1-5c-alerts` at `313ec0c` (M1.5c Task 1's fix round), in the worktree `skein-m2a-ui` beside the main checkout, with
  general-purpose implementers (no Serena there). After M1.5d merged (R3), the controller's merge step merged `main` at
  `bced299` INTO `m2a-ui` in the main checkout, the worktree switched off the branch first. Tasks 4–14: `m2a-ui` in the main
  checkout (`skein`), where Serena is indexed. Git Bash, LF line endings.
- **Content boundary** (`CLAUDE.md`). Sensing, tracking, comms, coordination and supervision only. No
  diamond on the map, no crosshair, reticle or target box. Vehicles stay of unknown affiliation.
- **Determinism** (`CLAUDE.md`). Only `+ − × ÷ sqrt` on f64 in model, autonomy and engine; `libm` for
  transcendentals; no `mul_add`, `powi`, float `%`, HashMap or HashSet, clock, threads, I/O or globals.
  `skein-autonomy` depends only on `skein-model` (`python tools/check_boundary.py`).
- **No digest changes.** Fleet groups, the coverage tool, the check, the frame codes, the display
  events and the station's custody links (`custody_holders`, Task 5) change no state. The evaluator's churn count is in
  the state and hashed: Task 4's log filter applies only to what enters `self.events`, after the evaluator loop has seen
  every transfer (the controller's H-1 ruling), so Cut Off's committed `final_digest` and `evaluation.churn` stay as they
  are. Every commit passes `bash tools/metrics/summaries.sh --check` with nothing regenerated, except Task 3, which adds
  `far-valleys.json` and changes no existing file; if any existing summary changes, stop and report. Parity is never
  loosened (`bash tools/parity/parity.sh`).
- **The frame contract** (one commit, Task 4): `frameStrides()` and the web's `STRIDES` gain
  `"contact": 7, "radioLink": 5, "mesh": 5`. CONTACT is `id, contact, activity, held_origin, held_seq,
  held_kind, group`; RADIO_LINK `a, b, sinr_ab, sinr_ba, flags` (1 a→b up, 2 b→a up, 4 weak, 8 cut);
  MESH `heard, fleet, groups_out, longest_silent_s, station_antenna_m`. `held_kind` is 0 none, 1 custody,
  2 handing over; the custody-link `kind` is 0 custody, 1 handover: the fixture pins both tables.
- **Lenses** (M2 §9, §10; design §5). Picture is station knowledge only. Truth adds the evaluator's view:
  ghosts, error lines, true links. View as is the drone's own knowledge. The named exception narrows to
  the selected drone's footprint and card, and only while the station hears it (D12). One function reads a drone's
  contact by lens, `lensContact(lens, contact, id)` (`scene/contact.ts`, Task 9): the station's in Picture and Truth,
  `heard` under View as.
- **Lenses (design §5, F37), M1.5c's rule, unchanged.** One boundary, checked the same way in every task:
  - the alert panel, the bell and the rail's badge are the operator's queue in every lens, as the status strip's custody
    figure is, and alarms are annunciated whatever the view (ISA-18.2): no lens hides an entry, the count or the red toast;
  - no station number (`T###`) appears on screen under View as; rows and toasts name tracks by identity there (`lensName`);
    the page-wide check reads every visible text and every visible element's `placeholder`, `title` and `aria-label`
    (M1.5c Task 13's fix round: a search placeholder showed `T039` under View as), and the glossary's fixed examples are
    legend text, left out by `[data-glossary]`;
  - every Go to under View as returns to the operator picture first (`goTo`);
  - the map's layers follow the lens the display frame was filled for (`frameCache.lens`).
  Each station-knowledge surface M2a adds takes a side, and its task's test pins it:
  - **the operator's, in every lens:** the Mesh readout (it reads the engine frame `curr`, as the custody figure does), the
    comms rows of the alert queue (drones by id, no track named), and the lens bar's Comms words (a number in Truth only);
  - **Picture and Truth only:** the station and roster cards and the Drones list's Out of contact group; under View as the
    card is the viewed drone's own record (D12), the frame holds one heard row, and no `NO REPORT` row is listed;
  - **by `frameCache.lens`:** the silent tone and badge, the outlines and their `n OUT` labels, the mast badge and
    `MAST 90 M` (the display frame's MESH row is zeros under View as), the drone ghosts and their error lines, and the
    Comms layer: none draws under View as;
  - Task 13's contested smoke test runs M1.5c's page-wide `T###` check under View as with the Alerts panel open.
- **Color** (main §9 rule 1; design §4.1; OD22). Colors only in `scene/palette.ts` and `ui/app.css`'s
  `:root`, held equal by `readability.test.ts`. A silent drone keeps friendly blue at a ×0.78 tone
  (`--friendly-silent` `#4492e5`, linear RGB × 0.78); the no-contact badge and `LAST 0:42` are
  `--attention`, a modifier, never an identity hue. The Mesh readout's amber is a status caution (M2a
  Task 12 ruling). Outlines and links are neutral: outlines in `--link` (design §4.1 reserves `#c3ccd6`, 6.29:1 on lit
  terrain; neither file holds it yet, so Task 7 adds it to both), true links in `--truth`. Red stays the dropped track's
  alone. Design §6 (F41) keeps `--link` and `--truth` out of one lens; Truth with Comms on draws both (outlines and true
  links), which the design-lead rules on before Task 11 (Task 11, Step 3).
- **The scene's own canvas** (M1.5c Task 7a, `64aa8a8` and its fix round to `5ceaebd`). `Scene.tsx` renders the map inside
  `<SkeinCanvas>` (`scene/SkeinCanvas.tsx`), never r3f's `Canvas`, and `SkeinCanvas.tsx` alone calls `extend`, registering
  only `Group`, `InstancedMesh` and `Mesh`, so three's whole catalogue stays out of the bundle (about 53 KB of gzip). A
  scene layer writes three.js objects as `<primitive object={…} />` (each `wideLines` set's `line`, as `Links`,
  `TruthLens`, `Footprint` and `Stalks` do) or as `<group>`, `<mesh>` or `<instancedMesh>`, and no other lowercase tag
  (`<lineSegments>`, `<line>`, `<points>`, `<sprite>` and the rest throw as the scene mounts, in dev and in the built app
  alike); it reads no React context (`useContext`, `use` on a context, a `Consumer`): the canvas carries none into its
  root. `threeIntrinsics.test.ts` fails first: it reads the canvas's tree from what `Scene.tsx` renders inside
  `<SkeinCanvas>`, through the components and `use…` hooks it reaches (`LabelDriver` in `ui/` among them), and fails on an
  unregistered tag there, a class registered and never written, `extend` anywhere else, r3f's `Canvas` imported in any
  form (aliased, lazily, re-exported) and a context read in the canvas. The build fails (`vite.config.ts` over
  `bundleCheck.ts`) when the entry chunk imports another chunk at start (`one-start-chunk`) or a chunk keeps a class only
  the whole catalogue keeps (`no-whole-three`; so never read the `THREE` namespace as a value, as `Object.keys(THREE)`
  would). A `THREE.Color` or a geometry made in code is no tag and needs no registration. M2a's new three.js objects are
  wide-line sets (Tasks 7, 10, 11), each written as `<primitive>`, and atlas cells drawn by `Symbols`' one instanced mesh
  (Tasks 6, 7, 8, 10); no M2a task registers a class, which would be a change to `SkeinCanvas.tsx` and its guard,
  reviewed as a bundle change.
- **Line widths** only in `scene/lineWidths.ts` (none under 1.5 px). New: `groupOutline: 1.5`,
  `radioLink: 1.5`. `badge: 1.5` is M1.5c's (S5); `grid: 1.5` M1.5d's.
- **US English** in every user-facing string (center, color, gray, behavior, acknowledged). Map amplifiers are
  upper case (S6, M1.5c's C14): `LAST 0:42`, `3 OUT`, `4 OUT`, `MAST 90 M`, `TRUE POSITION`, `NO REPORT`; panels,
  cards, banners, tooltips and the strip keep sentence case (`last 0:42 · was holding`, `Mesh 35/50 · 1 group out`).
- **One holder rule** (`web/src/scene/holders.ts`). Every custody or holding state the UI part shows (a track held, a
  drone's held track, the Task fact, the HUD's custody figure, the lists' groups, M1.5c's `custodiansInto`) reads it over
  the frame's links, which Task 5 makes the station's. A track's custody class is M1.5c's `custodyClassOf` over
  `holders.ts`'s counts (S6); M2a writes no custody rule of its own. A silent drone has no link, so `holdingOf` names
  nothing for it: no row or card gives an operator track or station number for a silent drone's slot; the slot by the
  drone's own identity, as last heard (the station card's `holding D12·#3`, from its last heartbeat, `lensName(false)`).
  Activity (the fleet bar, a symbol's fill) reads CONTACT's activity code.
- **Render on demand** (`scene/pace.ts`, `demand.ts`; M1.5a's two idle-redraw bugs). Paused and still,
  the canvas draws nothing beyond the labels' owed frame (`framesWhileStill` ≤ 2, as today):
  - every new store key is classed in its task: **drawn** `stationInfo` (with a `sameAnswer` rule, as
    `droneInfo` has); none quiet. The Comms layer is `layers.comms`, inside M1.5c's drawn `layers` (S8);
  - no new timer, interval or `requestFrame` loop that can invalidate the canvas. The station card's poller runs
    through the existing `usePolledQuery` at its default rate, `QUERY_HZ` (2 Hz: M1.5d's D4 keeps the queries, geometry
    and the footprint at 2 Hz and moves every text figure to `FIGURE_HZ`, 1 Hz; `ui/rates.ts`), and its answer for the
    same drone and tick is no drawn change; the card's words read it at `FIGURE_HZ` (Task 9). Chrome-only samplers are
    allowed: a read at `FIGURE_HZ` that re-renders DOM and never invalidates the canvas, as M1.5c's are (the Alerts panel's
    `useSampled`; the badge reading the bell and the rail share and the Orders panel's `useOrders`, each a `FIGURE_HZ`
    interval behind `useSyncExternalStore`, the badge's polite note a quiet store key, `attentionNote`). Task 11's cut
    count in the lens bar is one, through `useSampled`; `pace.test.ts`'s tripwire is unaffected. No stage chrome runs an
    animation-frame loop of its own (M1.5d Task 10: `readability.test.ts` scans `StageChrome.tsx`, `CursorReadout.tsx`
    and `HoverChevron.tsx` for `requestAnimationFrame(`), so Task 11's lens-bar span adds none. `RenderPacer` asks the
    frames a still canvas owes from outside (the page shown again, a restored WebGL context: three uploads the scene
    again only in a frame drawn, M1.5d's final review m-4); M2a's wide-line sets and atlas cells need no listener of their
    own for it;
  - no scene layer writes the store, and nothing in a frame loop fires an event that asks for the next
    frame (the clamp bug).
- **Readability** (main §9). Labels at the entity's priority (M2 §9): a group's `4 OUT` at
  `PRIORITY.alert` (6); M1.5a's 75 reference scenes, and M1.5d's 27 Imagery scenes over the drape with the grid on,
  keep overlaps, close pairs, hidden alerts and labels `outside` and `underChrome` at 0 (`labelsOutside`), as
  `readability.spec.ts` gates them at `bced299`; `fewestFriendlyPx` stays ≥ 40 (M1.5c's floor). Their attention words
  (`LAST 0:42`; `n OUT` is a line-1 name in plain ink, and line 2 carries the amber: Q2, amended at Task 14) take the
  label pill's attention tone, which the suite's one gated 1472H pair already holds at
  6:1 (`readability.spec.ts`'s MIL-STD-1472H block; `readability.test.ts` pins the pill at 0.86): M2a adds no gated pair. Text only in Plex's covered characters
  (`fontCoverage.test.ts`): a task that sets new text in Plex Mono (a `mono: true`, the `mono` class) adds it to that
  test's Mono list and its per-file count of Mono uses, and a run of drone ids is written with an ASCII hyphen (`D36-D50`),
  since Plex Mono draws no en dash. A new automated check: no two drone states share a stroke or modifier (M2 §9; main §9
  validation).
- **The strip's crowding rule (R2, the controller's ruling, shared with M1.5d; its last step the owner's OD42 3;
  binding).** Landed in M1.5d as `ui/stripLayout.ts` (S10), M2a's two Mesh steps written there and waiting for M2a's
  measured widths. When the status strip lacks room, its parts give way in this order and no other:
  1. the exercise name truncates (an ellipsis, the whole name on its tooltip) down to a floor of **80 px**
     (`EXERCISE_FLOOR_PX`; a name narrower than the floor, as `Valley Watch` below 1500 px, is its own floor);
  2. then the message rate folds into the fleet bar's tooltip and leaves the row (always below 1500 px; at 1500 px and over
     only by this step);
  3. then the Mesh readout takes its compact form (`Mesh 46/50`);
  4. then an **icon-only Mesh**: a glyph and the count of groups out, its full text on its tooltip and in its accessible
     name;
  5. then, rather than stand as a stub under its floor, **the exercise name leaves the strip** (`data-form="gone"`, visually
     hidden, still read out once), `SKEIN`'s tooltip naming it (OD42 3).

  The bell (its icon, its level's shape, its count), `T+` and the DTG never drop (the DTG takes its compact form below
  1500 px, ruling 5); every other part is `flex: none`, so only the exercise shrinks. **The Keys button is no strip part**:
  it stands at the tool rail's foot at every width (OD42 3). Each width shows the most that fits there, a pure function of
  the width alone with no memory of the last (no hysteresis, no resize loop), so the Mesh may show fuller just below
  1500 px than at it, where the compact layout's short DTG and scenario name free about 163 px (the controller's ruling on
  M1.5d Task 7's review: compact at 1500, full from 1499 down at R2's widths; `stripLayout.test.ts` pins it). Measured
  (M1.5 design §3.2, M1.5d Tasks 7 and 12b; Chromium, Valley Watch seed 1 at T+04:20 replayed from T+04:21, the laptop's
  strip test's state): with the Keys button at the rail, the full name is first cut below 1,490.1 px and `Valley Watch`
  leaves the strip below 1,215.3 px; R2's own reference widths with a two-digit bell, less the Keys button's 52 px, are
  1,233.3 px for the parts that never yield at 1500 px and over and 1,178.7 px below (`stripLayout.test.ts`'s `railFull`
  and `railCompact`). The Mesh's widths there, `{ full: 172, compact: 94.7, icon: 55 }` (148.0, 70.7 and about 31 px, each
  with its 24 px gap), are this plan's stand-ins: **the lane re-measures its own Mesh forms** from measuring twins with the
  built readout and restates every breakpoint and test width from them (Task 8). Test widths: either side (±1 px) of
  each breakpoint the re-measured forms give (the exercise's first cut, its floor, the rate's fold, the Mesh's compact and
  icon forms, the name leaving), 1280 (every form, a two-digit bell: OD42 3), 1366, 1499, 1500 and 1550 (the
  non-monotonic ruling and the earlier carry). The rule is chrome only: it sets each part's form in the DOM and never
  invalidates the canvas (Render on demand).
- **Tests** (`CLAUDE.md`). Unit tests for every pure function; poison tests for every new layer; byte-exact
  comparisons only for parity and replay. `onCi(ciTimeout(LOCAL_MS))` on each new smoke test, as every smoke test's
  budget is written (`ciTimeout` in `e2e/frame.ts`: × 5.5 × 1.6, never under 60 s; `smoke.spec.ts`'s `onCi` doubles it on
  CI, whose runners vary about 2× between runs), `(est.)` until timed by the loaded rule the smoke file's comments keep
  since M1.5d (the slowest of three runs on one worker beside a second browser running the smoke suite, the QoS watcher
  on; `docs/perf/m1-5/d-measurements.md`, "Loaded", as the timeouts constraint uses it); an opt-in suite's timeout is its
  slowest loaded run × 1.6. `expect.poll` with `FRAME_WAIT` for anything frame-bound, never a sleep. A smoke test
  that seeks and then waits for still frames pauses first (M1.5c's rule; `atFiveTen`'s `s.pause(); await s.seek(…)`).
  Rust tests run in the debug build (`cargo test --workspace`, as CI's Rust job does, 7.5 min on PR #8): a new test that
  runs a scenario or a coverage map keeps to a short run or a small scratch world, and its commit gives the debug-build
  time.
- **Every browser test proves its rule on any runner** (M1.5d's CI lesson: PR #10's first four runs failed smoke tests on
  timing premises that a runner drawing in software decides, fixed in four rounds; release note, "CI"). CI's runners draw
  every frame in software, about a second a frame, so for each browser test Tasks 4–14 add or extend:
  - it proves its rule on a fast desktop and on a runner a frame a second alike: no check rests on how many frames, landings
    or round trips fit in a wall-clock window;
  - a transient state (a cue that comes and goes, a pill shown for a frame, a pulse) is observed from before it can happen:
    an observer set up before the action (a store subscription, a `MutationObserver`), read in the commit that shows it, as
    the far-seek test reads its pill and the Imagery test records every load state;
  - a rule that is relative to a clock drives that clock through a test hook, never a wall-clock premise: the label layer's
    figure clock is `window.__skeinFigureClock` (`ui/figureClock.ts`, `{ ms, ticks }`; its period `FIGURE_MS` unless a test
    lengthens it or holds it with `Infinity`, never a large finite period), as the jump and swarm tests drive it;
  - its timeout follows the loaded rule in the smoke file's comments (`ciTimeout`, `onCi` doubling it on CI; Tests, above);
  - a long test is tagged `@heavy` and placed by the shard rule `ci.yml`'s web matrix comment states (a CI-only PR right
    after M1.5d's merge adds a fifth web runner and rebalances the `@heavy` tests: refer to the shards as `ci.yml` sets them
    when the task runs, never to a count);
  - a full suite a task runs (smoke and a11y, `@readability`, `@capture`) runs once, at the task's end (OD40), never per
    step; while a task works, it runs the tests it touches (`-g`, `--grep`).
- **CI time is tight.** On PR #10's green fifth run (`38069881529`, head `7ab8d2c`) the engine jobs took rust 8 min 24 s,
  custody 7 min 54 s, contact 5 min 38 s and parity 17 min 1 s, and the four web shards 16 min 43 s, 15 min 50 s,
  19 min 4 s and 18 min 27 s (the `@heavy` shard), every one past the ~15 min a shard (M1.5c's M20 ruling), a shard's
  time following its runner VM by up to about 1.5× (`docs/releases/m1-5d.md`, "CI"). The owner's ruling's condition for a
  fifth web runner is met, and by the owner's decision of 2026-10-11 a CI-only PR right after M1.5d's merge adds it and
  rebalances the `@heavy` tests. M2a adds **two** smoke page loads to the shards (Cut Off at the cut, Far Valleys across
  the raise) and no other: every other browser check extends one of those two tests or an existing test, or runs in an
  opt-in suite (`@capture`, `@readability`, `@perf`). The axe checks on the contested states run inside the contested
  smoke test, not as a second Cut Off load in `a11y.spec.ts`. The parity job gains one case (Task 3); `check-mast` joins
  the `gates` matrix as a third runner at the merge step, flagged for the owner at the PR (the controller's CI ruling).
  Record the minutes each adds in its commit message, against **the shards as `ci.yml` sets them** when the task runs (at
  `bced299`: shards 1–3 split the smoke tests not tagged `@heavy` by count in file order, `--fully-parallel
  --shard=n/3`, the fourth runs the `@heavy` tests, shard 2 also lint, typecheck, `npm test` and the `after` project; the
  CI-only PR changes this), each test at its own CI ÷ local ratio where `docs/perf/m1-5/d-measurements.md` gives one
  (3.21 over M1.5c's suite, 1.91 to 4.18 a shard; frame-bound tests 4–7×, wall-clock ones 1.3–2×), never one factor
  for all. A test whose time puts
  it with the `@heavy` tests by the rule `ci.yml`'s comment states is tagged `@heavy` (Global Constraints, browser tests).
- **Captures** run with `--workers=1` (`CAPTURE=1 npx playwright test … --workers=1`): three workers time out on long
  seeks (the OD25 merge's finding).
- **Code.** Anchors are exact and occur once; if a review has moved one, apply the stated intent. Before
  each commit: `cd web && npm run lint && npm run typecheck`, or `cargo fmt --all && cargo clippy
  --workspace --all-targets -- -D warnings`.
- **Parallel work.** Check the load before a timing or a capture; never stop a process you did not start. A headless run
  on this desktop needs the browser opted out of Windows' execution-speed throttling, or Valley Watch draws about ten times
  slower (`docs/perf/m1-5/d-measurements.md`, "The headless browser and Windows' execution-speed throttling"): check the
  controller's QoS watcher runs before every headless run, and never start or stop it.
- **Commits.** Conventional, staged by file name, **no trailers**.

## Review Focus

Each item is pinned by a test in its owning task.
1. **A silent drone's slot named from a stale match.** Its held position is stale while the picture moves
   on; the engine already blanks the match (M2a Task 12, I-1). No layer may rebuild one: the station's custody
   links (`custody_holders`) give a silent drone no link, whatever its fleet entry's `held` says. Task 5: the
   Rust test holds the LINK layer equal to CONTACT's held rows on every tick of the cut world, with a silent
   custodian linked to nothing; Task 9: while it is silent, the Drones list and the card give no operator track or
   station number for its slot (`holdingOf` names nothing); the slot by the drone's own identity, as last heard (the
   card's `holding D12·#3`).
2. **Idle frames.** A second 2 Hz poller (the station card), the Comms toggle, the outlines and the aging
   labels must leave a paused canvas still. Task 9: `drawnChange` ignores a repeated station answer;
   Task 13: the contested smoke test reads `framesWhileStill` ≤ 2 with every new layer on.
3. **The cut flag.** A cut row keeps bits 1 and 2, so a drawer keyed on "up" draws a link no traffic
   crosses. Task 11: `linkKind(11) === 'cut'`, and a mutant reading bits 1|2 first fails.
4. **Seeks across a cut or a raise.** Contact, outlines, Mesh and the station card follow the landed frame:
   no station answer from another tick is drawn, and the seek frame drops it. Task 9: the store test; Task
   13: the Far Valleys smoke test seeks across the raise both ways.
5. **Never-heard drones (OD28).** They count in N and in `longest_silent_s`, and each is a `NO REPORT` row in
   Out of contact with a roster card, but they have no CONTACT or FLEET row, no position and no symbol. No
   outline may include one; nothing may fly to one (its row selects without flying, the card's Center on and
   Footprint take `aria-disabled` with "No position reported" and do nothing when pressed, keeping the focus as M1.5b's
   Footprint does under View as, `F` says so); and its card shows roster facts only, so a selection of one (also from
   before a seek back) shows no field of any drone record. In a run's first contact time every drone is unheard, so a
   drone is listed as `NO REPORT` only once MESH counts it silent (`longest_silent_s` above 0). Tasks 7, 8 and 9.

## How this plan resolves the spec's open points

Decisions marked **(owner)** change what the owner sees; the rest are technical.
- **U1 (owner). Truth draws a drone ghost for each drone the station does not hear** (silent or never
  heard): the friendly-air frame, hollow and solid, in `--truth`, at its true position, with an error line
  to its held symbol. True links run between true positions, so a silent drone's links end at its ghost.
  This is how the Truth lens shows "the cut-off drones carry on" while Picture holds them (Task 10).
- **U2 (owner; OD28 overrides the draft). Never-heard drones are rows, with no symbol.** Each is a row in the
  Drones list's Out of contact group, after the silent drones (the force-roster convention): the status chip
  `NO REPORT`; its icon the drone's baseline frame (hollow, the slot map's base) with the NE no-contact badge, in the
  identity hue at the silent tone like every row of the group (OD22); no altitude. It has no position, so its row
  selects without flying ("No position reported" in its tooltip), the card's Center on and Footprint are disabled
  with the same reason, and `F` says it in a notice. Its card shows roster facts only: its id, its class, and the
  tasking the station knows from the scenario (its fleet group and that group's policy, D23); never a field of a
  drone record. No symbol, outline, footprint or CONTACT row: the station has nothing to place it by. The Mesh
  tooltip still counts them (Tasks 8, 9).
- **U3. Two tones, not a ramp.** OD22 and the M1.5c ruling replace M2 §9's "ramp by luminance and
  opacity": heard drones in `--friendly`, silent ones in `--friendly-silent` (a 1.23:1 tone step, relative
  luminance 0.3499 against 0.2744, not a code; 3.16:1 on lit terrain). The code is the NE badge, a broken ring (a ring with a gap at the upper right, no slash), and `LAST 0:42` in `--attention` (Task 6). Stalks and
  feet keep the identity tint at their 0.45 opacity, where the step would not show.
- **U4. The outline** is the rounded convex hull of the group's held symbols, padded 16 px on screen,
  solid 1.5 px `--link` (solid: present). Its label reads `4 OUT` over `LAST 0:42` (map amplifiers, upper case
  as M1.5c's cluster badges are), "last" being the newest heartbeat among the members. A one-drone group draws the
  ring but no group label: its own label says it (Task 7).
- **U5. RADIO_LINK is posted with every frame**, as the vehicles are, and copied into the display frame
  only under Truth with the Comms layer on. Its cost is measured (Task 14); the stop rule there gates
  the posting on the layer if it breaks the frame budget. M2 §9's far-tier rule for links ("links inside one count badge
  are omitted", which Truth's row takes as "same filter as Picture") is not built here: Truth draws only weak, one-way
  and selected links, never the mesh's healthy ones, so the clutter the rule answers is already cut, and the rule needs
  the label layer's cluster membership in a scene layer, which nothing reads today. It is carried to M2b, which builds
  Picture's station-known links and the filter both lenses share.
- **U6. The engine's custody links become the station's** (S9; M1.5c's C2). `Sim::custody_holders`, the one function
  behind the LINK layer and the custody events, reads the station's heard fleet (`picture_held_track`), the entries
  CONTACT's held columns are written from; a Rust test holds the two equal on every tick. A link then means "the station
  heard this drone report holding this track in its last heartbeat" (the controller's H-2 ruling), and the two engine
  tests that read a link as the drone's current duty are restated so. The worker posts `custodyLinks()` as before. The drones' own duties never reach the page, so the map, labels, HUD figure, lists,
  track card, probe and M1.5c's alerts all read station knowledge without a change of their own, and no second rule
  is written in the web (Task 5). (The draft derived the links in the worker; with S9 settled, that would be a
  second copy of one rule.)
- **U7 (owner). Scripted cuts.** A cut link is drawn only where it touches the selected drone, as a
  broken `--truth` line; the lens bar counts the rest: `COMMS · 540 links cut by script`. The cut is an
  exercise script, not physics, and the tag says so (Task 11).
- **U8. The silent drone's card** is the station's (`stationDroneJson`) in Picture and Truth; its live
  record shows only in View as (D12). A heard drone's card stays its own record and gains a RADIO section: when it
  last heard the station, as its last heartbeat reported (`Heard GS`). Its last report is already M1.5b's sixth fact,
  so it is not repeated (Task 9). Under the radio a heard drone's intent copy can lag the station's applied areas, which
  its WHY names cells by; the "not yet received" note that would say so needs the drone query to carry its intent, and
  is carried to M2c with intent under loss.
- **U9. Mesh** reads `Mesh 35/50 · 1 group out` (`· 2 groups out`; nothing when none), amber with the
  attention triangle (M1.5c's `AttentionIcon`) while `longest_silent_s` ≥ 30. It stands between the custody
  summary and the fleet bar (S10). A click is M1.5c's `openPanel('drones')`: the Drones list, whose first group is Out of
  contact, a card in the laptop's slot giving way by M1.5c's one rule (`cardInSlot`). When the strip lacks room it gives
  way by R2 (Global Constraints), after the exercise and the message rate: first to `Mesh 35/50`, then to an icon-only
  form with its full text on its tooltip and in its accessible name; only after that does the exercise name leave the
  strip (OD42 3), and the Keys button is no strip part (Task 8).
- **U10. Contact display events** (Task 4): `ContactLost { drone, last }` when a heard drone falls silent,
  `ContactRegained { drone, last }` when a silent drone is heard again (`last` is the sent tick of its
  heartbeat before the gap). A drone's first heartbeat is no event. Neither is a timeline mark (`markOf` returns null),
  so the strip's mark buttons are as many as before. The operator's log also stops naming a custody win or a clearance
  guard of a drone the station does not hear at that tick: those were drone truth on the operator's timeline. The filter
  sits after the evaluator loop, so the churn count still sees every transfer (H-1). A heard drone's guard is still
  timed by the truth step, up to a heartbeat before the station could know it, and View as shows no guard: guards from
  heartbeats change the heartbeat payload and the digest, and are carried to M2c with the heartbeat work (the
  controller's ruling, in the slice order's letters).
- **U11. The fleet bar** counts the drones' last-heard activity (CONTACT); a never-heard drone is in no
  segment, so the bar's width stays N (Task 5). Drone badges at the far tier add `n OUT` (Task 6).
- **U12. The mast badge** on the ground station, in its reserved NE slot (S5), appears once `station_antenna_m`
  reaches the scenario's mast height, and the station's label gains `MAST 90 M` (Task 8).
- **U13. Far Valleys** keeps the Valley of Fire tile (M2 §12: no new data files) and, if a geometry passes,
  Valley Watch's station site, so D2's 54.0 → 90.8 % is Far Valleys' own reach. One fleet group, a single
  6-drone team alone in the far valley (OD38, F3), launched at the radio shadow's edge where the 2 m antenna
  hears it for about 20 s before it falls silent; no committed scenario uses two groups (fleet groups, Task 1,
  stay a landed engine feature). The mast rises at 481 s; parity resumes at 480 s (Tasks 2, 3).
- **U14. URL flags** `?lens=truth`, `?comms=1` and `?at=<s>` (seek to that simulated second, then play as the
  app does), applied once at session start, for tests, captures, the probe and OD30's cold visitor, who is given
  only a URL and must land on OD26's scene (Task 11), listed in `CLAUDE.md`. None collides with a landed flag
  (`scenario`, `seed`, `lookahead`, `snapshotBudget`, `epoch`, `probe`, `coverWait`, at `bced299`).
- **U15. "n inside" from heartbeats** (the roadmap's carry from M1.5d, OD43). An area's label and its Areas row count the
  display frame's fleet (`ui/areaFigures.ts`, the one owner of the count). In Picture and Truth that fleet is the station's
  FLEET layer, its heartbeats' positions (a silent drone where the station holds it), so the figure is already from
  heartbeats; Task 5 pins it against the drone layer's truth. Under View as the frame's fleet is the viewed drone alone
  (OD43): counting its teammates needs a drone-side record of the heartbeats it hears, which the landed engine does not
  keep (a drone broadcasts its heartbeat, `skein-autonomy/src/contact.rs`, and only the station stores those it hears,
  `station.rs`). That is an engine and contract choice this plan does not make; until the controller rules, View as keeps
  OD43's figure and Task 14 lists it among the honest limits.
- **Carried, not done here:**
  - to M2b: the Comms and Exercise timeline lanes; the watch on the timeline's mark buttons over long contested runs
    (M1.5b's carry: the contact events add no mark, so M2b's exercise lane is where the count can grow); the degraded
    modifier, station-known links and the far-tier link filter both lenses share (U5);
  - to M2c: **guards from heartbeats** (a heartbeat guard flag, which changes the payload and the digest; until then a
    heard drone's guard is timed by the truth step and View as shows none: the controller's ruling, carried with the
    heartbeat work); WHY's "not yet received" note on a heard drone whose intent copy lags (U8; intent under loss);
  - to M2d: the timeline's custody wins, timed by the drone's record until then (up to the contact time before the
    station knows them), with the display-event checker the M2a engine part carried there;
  - to M3: WILCO-like receipt;
  - to M4: the delivery-tree cost at 200 drones, and the Drones list's render at 200 rows (M1.5b's carry: `Row` is not
    memoized and has an inline pointer handler), measured with the engine's 200-drone fix (Task 14, Step 3).

## File structure

| File | Responsibility | Task |
|---|---|---|
| `crates/skein-engine/src/{scenario.rs,sim.rs,testworld.rs,frame.rs}`, `crates/skein-cli/{src/lib.rs,src/main.rs,tests/cli.rs}` | `Fleet` and `FleetSpec`; per-group launch and policy | 1 |
| `crates/skein-cli/src/{coverage.rs,lib.rs,main.rs}`, `scenarios/far-valleys.json`, `docs/perf/m2a-ui/far-valleys-design.md`, `docs/perf/m2a-ui/coverage-far-valleys.json` | The coverage tool; Far Valleys | 2 |
| `crates/skein-cli/src/{mast.rs,lib.rs,main.rs}`, `scenarios/inputs/far-valleys-parity.json`, `tools/parity/cases.txt`, `tools/metrics/cases.txt`, `docs/metrics/far-valleys.json`, `docs/perf/m2a-ui/{check-mast.json,far-valleys-mast-off.json}`; `.github/workflows/ci.yml` (held: Step 5, after `main` is merged into `m2a-ui`) | The mast gate, behavior test, parity, metrics | 3 |
| `crates/skein-engine/src/{frame.rs,sim.rs}`, `crates/skein-wasm/src/lib.rs`, `crates/skein-cli/src/fixtures.rs`, `web/src/transport/{frame.ts,types.ts,decode.ts,contract.test.ts,fixtures/*}`, `web/src/worker/{sim.worker.ts,fakeEngine.ts}`, `web/src/ui/timelineMath.ts` | The contract | 4 |
| `crates/skein-engine/src/{sim.rs,frame.rs}` (`custody_holders`), `crates/skein-engine/tests/custody_quality.rs`, `web/src/scene/{contact.ts (new),frameCache.ts,Symbols.tsx,holders.ts}`, `web/src/ui/{hudMath.ts,Hud.tsx,lists.ts}`, `web/src/scene/viewLens.test.ts`, the departure-5 comments, `web/e2e/{smoke.spec.ts,readability.spec.ts}` (re-pinned ticks), `docs/perf/m2a-ui/{unheld-scan.md,alerts.json}` | Station knowledge drives Picture | 5 |
| `web/src/scene/{palette.ts,symbolGeometry.ts,slotMaps.ts,slotMaps.test.ts,Symbols.tsx,marks.ts}`, `web/src/ui/{labels.ts,LabelLayer.tsx,SymbolGlyph.tsx,app.css}` | Silent drones | 6 |
| `web/src/scene/{contact.ts (collectGroups),groupOutlines.ts (new),GroupOutlines.tsx (new),Scene.tsx,symbolWriter.ts}` | Outlines and their labels | 7 |
| `web/src/ui/{meshText.ts (new),stripLayout.test.ts (M1.5d's: the measured Mesh widths),icons.tsx,Hud.tsx (`useStripForms`, the Mesh's twins),app.css}`, `web/src/scene/{symbolGeometry.ts,slotMaps.ts}`, `web/e2e/smoke.spec.ts` (the laptop's strip and the 1280 strip tests) | Mesh in the strip's crowding rule (R2, M1.5d's `stripLayout`); the mast badge | 8 |
| `web/src/ui/{lists.ts,ListPanel.tsx,Panel.tsx,stationCard.ts (new),cardText.ts,trackCard.ts,DronePanel.tsx,useSelectionQuery.ts,keys.ts}`, `web/src/state/{store.ts,queryRule.ts}`, `web/src/scene/{contact.ts,pace.ts,Footprint.tsx}`, `web/src/readability.test.ts` (the cadence pins), `crates/skein-cli/src/fixtures.rs` (`fleet-groups.json`) | Out of contact; the station and roster cards | 9 |
| `web/src/scene/{Symbols.tsx,TruthLens.tsx,symbolGeometry.ts,marks.ts}`, `web/src/ui/labels.ts` | Truth's drone ghosts | 10 |
| `web/src/scene/{radioLinks.ts (new),Comms.tsx (new),frameCache.ts,sceneStats.ts}`, `web/src/ui/{keys.ts,layerToggles.ts,layers.ts,LensSwitch.tsx,StageChrome.tsx}`, `web/src/startParams.ts`, `web/src/App.tsx` | The Comms layer and its Layers row | 11 |
| `web/src/ui/{commsAlerts.ts (new),AlertsPanel.tsx,layers.ts}`, `web/src/fontCoverage.test.ts` | The comms rows of the alert queue; the other Layers rows | 12 |
| `web/e2e/{smoke.spec.ts,capture-m2a.spec.ts (new),readability.spec.ts,frame.ts,a11y.spec.ts}` (`frame.ts` and `a11y.spec.ts`: the muted-text read shared), `docs/perf/m2a-ui/five-seconds-cut-off.md` | Scenes | 13 |
| `web/e2e/perf.spec.ts`, `docs/perf/m2a-ui/{measurements.md,ui-desktop.json}`, `docs/releases/m2a-ui.md`, `docs/study/m2a-radio.md`, `docs/roadmap.md`, `CLAUDE.md`, `docs/specs/{2026-09-28-m2-contested-design.md,2026-09-29-m1-5-c2-frame-design.md}`; the cold visitor's record (private, never committed) | Budgets and close-out; OD30's cold visitor | 14 |

---

### Task 1: Fleet groups (D23)

A scenario's `fleet` may be a list of groups, each a count with its own launch center, radius and policy
(M2 §14, D23). The object form stays one group, read and written byte for byte as today, so every
digest is unchanged. Drone ids run in group order; launch draws stay keyed by drone id; each drone runs its
own group's brain. Reviewed by a fresh `autonomy-reviewer` (it touches `Sim::new`).

**Lane:** parallel (`m2a-ui`, in the worktree `skein-m2a-ui`; Sync points), the first task, cut after M1.5c Task 1's fix
round.

**Files:**
- Modify: `crates/skein-engine/src/scenario.rs` (types, validation, tests), `sim.rs` (`Sim::new`; every
  `fleet.count` read), `testworld.rs` (four `fleet: FleetSpec {…}` literals), `frame.rs` (`write_mesh`),
  `crates/skein-cli/src/lib.rs` (every `fleet.count` read; `bench_steps_on`'s `--drones`), `crates/skein-cli/src/main.rs`
  (`bench` propagates the refusal), `crates/skein-cli/tests/cli.rs` (`:835`'s `fleet.count = 1001`; the bench calls),
  `web/src/transport/types.ts`. The WASM crate reads no `fleet.count` (checked at `004a977`).

**Interfaces:**
- Consumes: `Policy`, `DroneBrain::{Patrol, Custody}`, `rng::draw(seed, Stream::DroneLaunch, id, 0, k)`.
- Produces: `scenario::{FleetSpec, Fleet}`, `Fleet::{groups, count, group_of, one_mut}`; `bench_steps` and
  `bench_steps_on` returning `Result<StepBench, CliError>`; TS `FleetGroupFile` and
  `ScenarioFile.fleet: FleetGroupFile | FleetGroupFile[]`.

- [ ] **Step 1: Write the failing tests**

Append to `scenario.rs`'s `mod tests`:
```rust
    #[test]
    fn a_one_group_fleet_reads_and_writes_as_the_object_it_always_was() {
        let json = r#"{"count":3,"launch_center":{"e":10.0,"n":20.0},"launch_radius":5.0,"policy":"custody"}"#;
        let fleet: Fleet = serde_json::from_str(json).unwrap();
        assert!(matches!(fleet, Fleet::One(ref g) if g.count == 3));
        let back = serde_json::to_value(&fleet).unwrap();
        assert_eq!(back, serde_json::from_str::<serde_json::Value>(json).unwrap());
        // A misspelled field is still named, in either form.
        let typo = r#"{"count":3,"launch_centre":{"e":10.0,"n":20.0},"launch_radius":5.0}"#;
        let err = serde_json::from_str::<Fleet>(typo).unwrap_err().to_string();
        assert!(err.contains("launch_centre"), "{err}");
        let err = serde_json::from_str::<Fleet>(&format!("[{typo}]")).unwrap_err().to_string();
        assert!(err.contains("launch_centre"), "{err}");
    }

    #[test]
    fn a_fleet_of_groups_numbers_its_drones_in_group_order() {
        let fleet: Fleet = serde_json::from_str(
            r#"[{"count":2,"launch_center":{"e":100.0,"n":100.0},"launch_radius":0.0,"policy":"custody"},
                {"count":3,"launch_center":{"e":900.0,"n":900.0},"launch_radius":0.0}]"#,
        )
        .unwrap();
        assert_eq!(fleet.count(), 5);
        let groups: Vec<Option<usize>> = (0..=6).map(|id| fleet.group_of(id)).collect();
        assert_eq!(groups, [None, Some(0), Some(0), Some(1), Some(1), Some(1), None]);
        assert_eq!(fleet.groups()[1].policy, Policy::Patrol, "the policy defaults per group");
    }

    #[test]
    fn fleet_groups_are_validated_one_by_one() {
        let group = |count: u32, e: f64| FleetSpec {
            count,
            launch_center: Vec2::new(e, 500.0),
            launch_radius: 0.0,
            policy: Policy::Patrol,
        };
        let err = |edit: Fleet| with(|s| s.fleet = edit).unwrap_err().to_string();
        assert_eq!(err(Fleet::Groups(vec![])), "invalid scenario: fleet must list at least one group");
        assert_eq!(
            err(Fleet::Groups(vec![group(2, 500.0), group(0, 500.0)])),
            "invalid scenario: fleet[1].count must be at least 1"
        );
        assert!(err(Fleet::Groups(vec![group(2, 500.0), group(1, -50.0)])).contains("fleet[1].launch_center"));
        assert!(err(Fleet::Groups(vec![group(MAX_DRONES, 500.0), group(1, 500.0)])).contains("fleet.count"));
        assert!(with(|s| s.fleet = Fleet::Groups(vec![group(2, 500.0), group(1, 600.0)])).is_ok());
    }
```
Append to `sim.rs`'s tests:
```rust
    #[test]
    fn fleet_groups_launch_from_their_own_area_with_their_own_brain_and_keep_draws_by_id() {
        let one = test_ridges_bundle();
        let g = one.scenario.fleet.groups()[0].clone();
        // The same fleet split in two, same launch area and policy: the same launches and the same run.
        let mut split = one.clone();
        split.scenario.fleet = Fleet::Groups(vec![
            FleetSpec { count: 2, ..g.clone() },
            FleetSpec { count: g.count - 2, ..g.clone() },
        ]);
        let (mut a, mut b) = (Sim::new(Arc::new(one.clone()), 7), Sim::new(Arc::new(split), 7));
        for _ in 0..300 {
            a.step();
            b.step();
        }
        assert_eq!(a.digest(), b.digest(), "launch draws stay keyed by drone id");
        // Test Ridges flies `Policy::Patrol`, so the first group is given custody: each drone must run its own group's
        // brain. The second group, on patrol, launches with no radius at the center: its drone starts exactly there.
        assert_eq!(g.policy, Policy::Patrol, "the world this test changes");
        let mut two = one;
        two.scenario.fleet = Fleet::Groups(vec![
            FleetSpec { count: 2, policy: Policy::Custody, ..g.clone() },
            FleetSpec { count: 1, launch_center: g.launch_center, launch_radius: 0.0, policy: Policy::Patrol },
        ]);
        let sim = Sim::new(Arc::new(two), 7);
        let third = &sim.drones()[2];
        assert_eq!((third.id, third.kin.pos.horiz()), (3, g.launch_center));
        assert!(sim.drones()[..2].iter().all(|d| matches!(d.brain, DroneBrain::Custody(_))), "drones 1–2: group 1's custody");
        assert!(matches!(third.brain, DroneBrain::Patrol(_)), "drone 3: group 2's patrol");
    }
```
Append to `crates/skein-cli/tests/cli.rs` (import `Fleet` and `FleetSpec` from `skein_engine::scenario`):
```rust
#[test]
fn bench_drones_refuses_a_fleet_of_groups() {
    let mut b = test_ridges_bundle();
    let g = b.scenario.fleet.groups()[0].clone();
    b.scenario.fleet = Fleet::Groups(vec![FleetSpec { count: 2, ..g.clone() }, FleetSpec { count: 3, ..g }]);
    let err = bench_steps_on(&b, Some(12), 1, 0, 1, |tick| tick as f64).unwrap_err();
    assert!(err.0.contains("bench --drones needs a one-group fleet"), "{}", err.0);
    assert!(bench_steps_on(&b, None, 1, 0, 1, |tick| tick as f64).is_ok(), "without --drones the groups run as written");
}
```
Run: `cargo test -p skein-engine fleet`
Expected: FAIL to compile: `Fleet` is missing.

- [ ] **Step 2: Implement**

In `scenario.rs`, `FleetSpec` keeps its fields and gains a doc comment ("One launch group of the fleet
(M2 spec §14, D23): `count` drones launched within `launch_radius` of `launch_center`, each running
`policy`'s brain"). Add after it:
```rust
/// The fleet (M2 spec §14, D23): one group, written as an object as every scenario before fleet groups
/// is, or a list of groups. Drone ids run in group order from 1, and launch draws stay keyed by drone
/// id. A one-group fleet serializes as the object it was read from, so no digest moves.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Fleet {
    One(FleetSpec),
    Groups(Vec<FleetSpec>),
}

impl<'de> Deserialize<'de> for Fleet {
    /// An object is one group and an array a list. Read through a JSON value rather than
    /// `#[serde(untagged)]`, whose only error is "did not match any variant", so a misspelled field
    /// is still named.
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let v = serde_json::Value::deserialize(d)?;
        let fleet = if v.is_array() {
            serde_json::from_value(v).map(Fleet::Groups)
        } else {
            serde_json::from_value(v).map(Fleet::One)
        };
        fleet.map_err(serde::de::Error::custom)
    }
}

impl Fleet {
    /// The groups, in id order: one for the object form.
    pub fn groups(&self) -> &[FleetSpec] {
        match self {
            Self::One(g) => std::slice::from_ref(g),
            Self::Groups(v) => v,
        }
    }

    /// N, every group's drones. Validation bounds the sum by `MAX_DRONES`; it saturates only on a file
    /// validation refuses.
    pub fn count(&self) -> u32 {
        self.groups().iter().fold(0u32, |n, g| n.saturating_add(g.count))
    }

    /// The 0-based group of drone `id` (ids from 1, in group order); `None` outside the fleet.
    pub fn group_of(&self, id: NodeId) -> Option<usize> {
        let mut end = 0u32;
        for (i, g) in self.groups().iter().enumerate() {
            end = end.saturating_add(g.count);
            if (1..=end).contains(&id) {
                return Some(i);
            }
        }
        None
    }

    /// An object-form fleet's one group, to change in place (tests and the CLI's arms).
    pub fn one_mut(&mut self) -> Option<&mut FleetSpec> {
        match self {
            Self::One(g) => Some(g),
            Self::Groups(_) => None,
        }
    }
}
```
`Scenario.fleet` becomes `pub fleet: Fleet`. In `validate`:
- the `("fleet.count", s.fleet.count, MAX_DRONES)` entry of the count loop moves out, as:
```rust
        let groups = s.fleet.groups();
        if groups.is_empty() {
            return invalid("fleet must list at least one group".into());
        }
        let total: u64 = groups.iter().map(|g| u64::from(g.count)).sum();
        if total > u64::from(MAX_DRONES) {
            return invalid(format!("fleet.count must be at most {MAX_DRONES}, found {total}"));
        }
        // A group's fields are named `fleet.x` in the object form and `fleet[i].x` in a list.
        let label = |i: usize, field: &str| match s.fleet {
            Fleet::One(_) => format!("fleet.{field}"),
            Fleet::Groups(_) => format!("fleet[{i}].{field}"),
        };
        for (i, g) in groups.iter().enumerate() {
            if matches!(s.fleet, Fleet::Groups(_)) && g.count == 0 {
                return invalid(format!("{} must be at least 1", label(i, "count")));
            }
            if !self.terrain.contains(g.launch_center) {
                return invalid(format!(
                    "{} ({:.0}, {:.0}) is outside the {:.0} × {:.0} m tile",
                    label(i, "launch_center"),
                    g.launch_center.e,
                    g.launch_center.n,
                    self.terrain.width_m(),
                    self.terrain.depth_m()
                ));
            }
            if !(g.launch_radius.is_finite() && g.launch_radius >= 0.0) {
                return invalid(format!("{} must be non-negative, found {}", label(i, "launch_radius"), g.launch_radius));
            }
        }
```
- `("fleet.launch_center", s.fleet.launch_center)` leaves the position loop, and the old radius check
  goes (both now per group). Wherever validation reads `s.fleet.count` (the radio bound), read
  `s.fleet.count()`.

In `sim.rs`, `Sim::new` takes each drone's group:
```rust
        let drones: Vec<DroneSlot> = (1..=sc.fleet.count())
            .map(|id| {
                // Validation guarantees each id from 1 to N a group (`Fleet::group_of`).
                let g = &sc.fleet.groups()[sc.fleet.group_of(id).expect("ids 1..=N run over the groups")];
                let key = u64::from(id);
                let a = rng::unit(rng::draw(seed, Stream::DroneLaunch, key, 0, 0));
                let b = rng::unit(rng::draw(seed, Stream::DroneLaunch, key, 0, 1));
                let offset = Vec2::from_heading(TAU * b) * (g.launch_radius * a.sqrt());
                let p = bundle.terrain.clamp(g.launch_center + offset);
```
and its brain matches `g.policy`. Every other `sc.fleet.count` / `scenario.fleet.count` in the engine and
the CLI becomes `.count()` (the compiler lists them; at `004a977`: `sim.rs` `:532`, `:814`, the snapshot checks
`:1136`–`:1198`, `frame.rs:361`, `scenario.rs`'s `active_cuts` and radio bound, `lib.rs` `:546`, `:584`, `:597`,
`:908`). Tests that set `scenario.fleet.count = n` (or `launch_radius`) write
`scenario.fleet.one_mut().unwrap().count = n`, `crates/skein-cli/tests/cli.rs:835` among them; `testworld.rs` wraps its
four literals in `Fleet::One(…)`.

`bench_steps_on`'s `--drones` (`lib.rs:904`) is production code, so it refuses a fleet of groups rather than unwrap:
`bench_steps` and `bench_steps_on` return `Result<StepBench, CliError>`, and the override reads
```rust
    if let Some(n) = drones {
        let Some(g) = b.scenario.fleet.one_mut() else {
            return Err(CliError("bench --drones needs a one-group fleet".into()));
        };
        g.count = n;
    }
```
`main.rs`'s `bench` arm propagates it (`let result = bench_steps(…)?;`), and `cli.rs`'s three existing calls
(`:237`, `:256`, `:262`) take `.unwrap()`.

`web/src/transport/types.ts`:
```ts
/** One launch group of the fleet (M2 spec §14, D23). */
export interface FleetGroupFile {
  count: number;
  launch_center: Vec2;
  launch_radius: number;
  policy?: 'patrol' | 'custody';
}
```
and `ScenarioFile.fleet: FleetGroupFile | FleetGroupFile[]` ("one group as an object, or a list").

Run: `cargo test --workspace && cargo clippy --workspace --all-targets -- -D warnings && cd web && npm run typecheck`
Expected: PASS.

- [ ] **Step 3: No digest moved**

Run: `bash tools/metrics/summaries.sh --check && python tools/check_boundary.py && bash tools/parity/parity.sh`
Expected: exit 0, `information boundary ok`, every case `parity ok`, nothing regenerated.

- [ ] **Step 4: Commit and review**

```bash
git add crates/skein-engine/src/scenario.rs crates/skein-engine/src/sim.rs crates/skein-engine/src/testworld.rs crates/skein-engine/src/frame.rs crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs crates/skein-cli/tests/cli.rs web/src/transport/types.ts
git commit -m "feat(engine): fleet groups (D23): a scenario's fleet may list groups, each with its own launch area and policy; drone ids run in group order and no digest moves"
```
Review: a fresh `autonomy-reviewer` on the commit (launch draws, policy per drone, digests).

---

### Task 2: The coverage map, and Far Valleys' geometry

M2 §17 item 1: Far Valleys is designed from coverage maps so that the mast changes contact. A routed
mesh relays a shadowed drone through any teammate in reach (M2 §3.3), so the design needs a group the
2 m antenna cannot reach, the 90 m mast can, and no teammate bridges. `skein coverage-map` measures all
three with the model's own loss (`radio::link_loss_db`, the CLI's `station_coverage` path), so the
design is reproducible and honest. The values the design picks are measurements of this task.

**Lane:** parallel (`m2a-ui`, in the worktree `skein-m2a-ui`), after Task 1. Its Step 3 answers the Far Valleys question
before the main lane starts; a STOP, or reaching F3, goes to the owner then.

**Files:**
- Create: `crates/skein-cli/src/coverage.rs`, `scenarios/far-valleys.json`,
  `docs/perf/m2a-ui/far-valleys-design.md`, `docs/perf/m2a-ui/coverage-far-valleys.json`.
- Modify: `crates/skein-cli/src/{lib.rs,main.rs}` (`lib.rs`: `station_coverage` reads `coverage.rs`'s cells and margin).

**Interfaces:**
- Consumes: `radio::link_loss_db(terrain, a, b, radio)`, `RadioParams::{l_max_db(from, to), station_antenna_m,
  hysteresis_db}`, `GROUND_STATION`, `MissionArea::contains(p)`, `Scenario::mast`, `DroneParams::{search_agl,
  observation_agl}`, `Fleet` (Task 1), `station_coverage` (its figures cross-check; its body now reads this task's
  `cell_centers` and `station_margin`, one rule for both).
- Produces: `coverage::{coverage_map, cell_centers, station_margin, reach_margin_db, CoverageMap, CoverageLayer,
  AreaReach, AreaPair, COVERAGE_CELL_M, PAIR_STEP_M}`; `skein coverage-map --scenario FILE --out FILE [--cells true]`;
  `scenarios/far-valleys.json`, whose one area is named `Far valley` (OD38; the plan first named two areas, `Near` and `Far valley`).

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-cli/src/coverage.rs` with its tests first:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::load_bundle;
    use skein_model::mission::MissionArea;
    use std::path::Path;

    /// Valley Watch (radio) flying two altitudes, its areas replaced by `areas`. The debug build runs these tests
    /// (`cargo test --workspace`, CI's Rust job): the station grid is about 10,400 cells, two antennas, two altitudes,
    /// and Valley Watch's own five areas would add the Highway corridor's ~750 lattice points to every pair, so the
    /// table test takes no areas and the structure test two 1 km squares (25 lattice points each).
    fn valley_watch(areas: Vec<MissionArea>) -> ScenarioBundle {
        let mut b = load_bundle(Path::new("../../scenarios/valley-watch-radio.json")).unwrap();
        b.scenario.drone.search_agl = 250.0;
        b.scenario.drone.observation_agl = [150.0, 250.0, 250.0];
        b.scenario.areas = areas;
        b
    }

    fn square(name: &str, e: f64, n: f64) -> MissionArea {
        let p = |de: f64, dn: f64| Vec2::new(e + de, n + dn);
        MissionArea { name: name.into(), priority: 1.0, polygon: vec![p(0.0, 0.0), p(1000.0, 0.0), p(1000.0, 1000.0), p(0.0, 1000.0)] }
    }

    #[test]
    fn the_map_reproduces_the_specs_reach_table() {
        // M2 §3.3, at `station_coverage`'s 0 dB margin: Valley Watch's site, 2 m against the 90 m mast,
        // 50.0 → 82.2 % at 150 m AGL and 54.0 → 90.8 % at 250 m, to the printed digit (the landed table test's ±0.05).
        let m = coverage_map(&valley_watch(Vec::new()), false, 0.0);
        let at = |agl: f64| m.layers.iter().find(|l| l.agl_m == agl).unwrap();
        let near = |share: f64, pct: f64| (100.0 * share - pct).abs() <= 0.05;
        assert!(near(at(150.0).base_share, 50.0) && near(at(150.0).mast_share, 82.2), "{:?}", at(150.0));
        assert!(near(at(250.0).base_share, 54.0) && near(at(250.0).mast_share, 90.8), "{:?}", at(250.0));
        assert_eq!(m.antenna_m, [2.0, 90.0]);
        assert!(m.layers.iter().all(|l| l.base_db.is_empty()), "the summary leaves out the cells");
        assert!(m.areas.is_empty() && m.pairs.is_empty(), "no areas, no pairs");
    }

    #[test]
    fn areas_and_pairs_are_measured_at_every_altitude_the_scenario_flies() {
        let areas = vec![square("West", 2000.0, 5000.0), square("East", 7000.0, 5000.0)];
        let b = valley_watch(areas);
        // The margin is the radio's own hysteresis, not a second constant: a scenario that sets another is read as written.
        let r = RadioParams { hysteresis_db: 3.5, ..b.scenario.radio.clone() };
        assert_eq!((reach_margin_db(&b.scenario.radio), reach_margin_db(&r)), (b.scenario.radio.hysteresis_db, 3.5));
        let m = coverage_map(&b, true, reach_margin_db(&b.scenario.radio));
        assert_eq!(m.layers.iter().map(|l| l.agl_m).collect::<Vec<_>>(), [150.0, 250.0], "deduplicated, ascending");
        let cells = (m.cols * m.rows) as usize;
        assert!(m.layers.iter().all(|l| l.base_db.len() == cells && l.mast_db.len() == cells));
        assert_eq!(m.areas.iter().map(|a| (a.area.as_str(), a.agl_m)).collect::<Vec<_>>(), [("West", 150.0), ("East", 150.0), ("West", 250.0), ("East", 250.0)]);
        assert!(m.areas.iter().all(|a| a.cells == 100), "a 1 km square holds 100 whole cells");
        assert_eq!(m.pairs.len(), 2, "one unordered pair at each altitude");
        assert!(m.pairs.iter().all(|p| p.samples == 25 * 25 && (0.0..=1.0).contains(&p.linked_share)));
    }
}
```
(`Vec2` and `RadioParams` are imported above the tests. A square from (2000, 5000) to
(3000, 6000) holds the 100 cell centers 2050…2950 by 5050…5950, and the 200 m lattice points 2100…2900 by 5100…5900,
five by five; the polygon's edges pass through no cell center or lattice point.)
Run: `cargo test -p skein-cli coverage`
Expected: FAIL to compile: `coverage_map` is missing.

- [ ] **Step 2: Implement the tool**

Above the tests in `coverage.rs`:
```rust
//! `skein coverage-map` (M2 spec §17 item 1): where the station reaches before and after its mast, and
//! where drones reach each other, by the model's own loss (§3.2). Far Valleys is designed from it.

use serde::Serialize;
use skein_engine::ScenarioBundle;
use skein_model::geom::Vec2;
use skein_model::msg::GROUND_STATION;
use skein_model::radio::{self, RadioParams};

/// The map's cells, m: the tile at the center of each whole cell (`cell_centers`), as `station_coverage` samples it.
pub const COVERAGE_CELL_M: f64 = 100.0;
/// The lattice two areas are sampled on for drone-to-drone links, m.
pub const PAIR_STEP_M: f64 = 200.0;

/// The margin, dB, by which a link must clear its budget to count as closed in the design: the radio's own hysteresis
/// (§3.4, `RadioParams::hysteresis_db`, 2 dB by default), so a closed link does not toggle with its refresh.
pub fn reach_margin_db(r: &RadioParams) -> f64 {
    r.hysteresis_db
}

#[derive(Debug, Serialize)]
pub struct CoverageMap {
    pub scenario: String,
    pub station: Vec2,
    /// The station's antenna before and after the mast, m above the ground.
    pub antenna_m: [f64; 2],
    pub cell_m: f64,
    pub cols: u32,
    pub rows: u32,
    pub layers: Vec<CoverageLayer>,
    pub areas: Vec<AreaReach>,
    pub pairs: Vec<AreaPair>,
}

/// The station link at one drone altitude.
#[derive(Debug, Serialize)]
pub struct CoverageLayer {
    pub agl_m: f64,
    /// The share of cells whose drone-to-station link closes (the map's margin to spare) before and
    /// after the mast, and the share closed only after it: the mast's gain region.
    pub base_share: f64,
    pub mast_share: f64,
    pub gain_share: f64,
    /// With `--cells`: each cell's margin, dB (`L_max − L`, positive closed), to 0.1 dB, row-major from
    /// the tile's south-west; empty otherwise.
    pub base_db: Vec<f32>,
    pub mast_db: Vec<f32>,
}

#[derive(Debug, Serialize)]
pub struct AreaReach {
    pub area: String,
    pub agl_m: f64,
    pub cells: u32,
    pub base_share: f64,
    pub mast_share: f64,
}

/// Drone-to-drone links between two areas at one altitude: the share of lattice pairs whose two-way
/// link closes (the map's margin to spare).
#[derive(Debug, Serialize)]
pub struct AreaPair {
    pub a: String,
    pub b: String,
    pub agl_m: f64,
    pub samples: u32,
    pub linked_share: f64,
}

/// The altitudes the scenario's drones fly: its search height and its observation tiers, ascending, once each.
fn altitudes(b: &ScenarioBundle) -> Vec<f64> {
    let d = &b.scenario.drone;
    let mut out: Vec<f64> = std::iter::once(d.search_agl).chain(d.observation_agl).collect();
    out.sort_by(f64::total_cmp);
    out.dedup();
    out
}

/// The tile's whole `COVERAGE_CELL_M` cells: columns, rows and the cells' centers, row-major from the south-west, each
/// center standing for its own cell. `coverage_map` and `station_coverage` (M2 §3.3's table) sample these alone.
pub fn cell_centers(b: &ScenarioBundle) -> (u32, u32, Vec<Vec2>) {
    let t = &b.terrain;
    let (cols, rows) = ((t.width_m() / COVERAGE_CELL_M) as u32, (t.depth_m() / COVERAGE_CELL_M) as u32);
    let center = |i: u32| f64::from(i) * COVERAGE_CELL_M + COVERAGE_CELL_M / 2.0;
    let grid = (0..rows).flat_map(|row| (0..cols).map(move |col| Vec2::new(center(col), center(row)))).collect();
    (cols, rows, grid)
}

/// The margin, dB, by which the drone at `p`, `agl` m up, reaches the station antenna `at` m up, by the
/// weaker direction (drone to station): positive closes, 0 dB the budget exactly. The one station-link rule:
/// `coverage_map` and `station_coverage` both read it.
pub fn station_margin(b: &ScenarioBundle, r: &RadioParams, p: Vec2, agl: f64, at: f64) -> f64 {
    let t = &b.terrain;
    let gs = b.scenario.ground_station;
    let drone = p.with_up(t.height_at(p) + agl);
    let station = gs.with_up(t.height_at(gs) + at);
    r.l_max_db(1, GROUND_STATION) - radio::link_loss_db(t, drone, station, r)
}

/// The map of `b`'s station, mast and areas (`CoverageMap`), a link counting as closed with `margin_db`
/// to spare (the CLI passes `reach_margin_db`, the radio's hysteresis; `station_coverage`'s table is the 0 dB
/// map); `cells` keeps every cell's margins.
pub fn coverage_map(b: &ScenarioBundle, cells: bool, margin_db: f64) -> CoverageMap {
    let (t, r) = (&b.terrain, &b.scenario.radio);
    let sc = &b.scenario;
    let base = r.station_antenna_m;
    let mast = sc.mast.map_or(base, |m| m.height_m);
    let (cols, rows, grid) = cell_centers(b);
    let share = |n: usize, of: usize| if of == 0 { 0.0 } else { n as f64 / of as f64 };
    let (mut layers, mut areas, mut pairs) = (Vec::new(), Vec::new(), Vec::new());
    for agl in altitudes(b) {
        let base_db: Vec<f64> = grid.iter().map(|&p| station_margin(b, r, p, agl, base)).collect();
        let mast_db: Vec<f64> = grid.iter().map(|&p| station_margin(b, r, p, agl, mast)).collect();
        let closed = |m: f64| m >= margin_db;
        let n = grid.len();
        layers.push(CoverageLayer {
            agl_m: agl,
            base_share: share(base_db.iter().filter(|&&m| closed(m)).count(), n),
            mast_share: share(mast_db.iter().filter(|&&m| closed(m)).count(), n),
            gain_share: share(base_db.iter().zip(&mast_db).filter(|&(&a, &m)| !closed(a) && closed(m)).count(), n),
            base_db: if cells { base_db.iter().map(|&m| ((m * 10.0).round() / 10.0) as f32).collect() } else { Vec::new() },
            mast_db: if cells { mast_db.iter().map(|&m| ((m * 10.0).round() / 10.0) as f32).collect() } else { Vec::new() },
        });
        for area in &sc.areas {
            let inside: Vec<usize> = (0..n).filter(|&k| area.contains(grid[k])).collect();
            areas.push(AreaReach {
                area: area.name.clone(),
                agl_m: agl,
                cells: inside.len() as u32,
                base_share: share(inside.iter().filter(|&&k| closed(base_db[k])).count(), inside.len()),
                mast_share: share(inside.iter().filter(|&&k| closed(mast_db[k])).count(), inside.len()),
            });
        }
        let lattice = |a: &skein_model::mission::MissionArea| -> Vec<Vec2> {
            let steps = |len: f64| (len / PAIR_STEP_M) as u32;
            (0..steps(t.depth_m()))
                .flat_map(|j| (0..steps(t.width_m())).map(move |i| Vec2::new((f64::from(i) + 0.5) * PAIR_STEP_M, (f64::from(j) + 0.5) * PAIR_STEP_M)))
                .filter(|&p| a.contains(p))
                .collect()
        };
        for (i, a) in sc.areas.iter().enumerate() {
            for bb in &sc.areas[i + 1..] {
                let (pa, pb) = (lattice(a), lattice(bb));
                let up = |p: Vec2| p.with_up(t.height_at(p) + agl);
                let linked = pa
                    .iter()
                    .flat_map(|&p| pb.iter().map(move |&q| (p, q)))
                    .filter(|&(p, q)| r.l_max_db(1, 2) - radio::link_loss_db(t, up(p), up(q), r) >= margin_db)
                    .count();
                pairs.push(AreaPair { a: a.name.clone(), b: bb.name.clone(), agl_m: agl, samples: (pa.len() * pb.len()) as u32, linked_share: share(linked, pa.len() * pb.len()) });
            }
        }
    }
    CoverageMap { scenario: sc.name.clone(), station: sc.ground_station, antenna_m: [base, mast], cell_m: COVERAGE_CELL_M, cols, rows, layers, areas, pairs }
}
```
`area.name` is `MissionArea`'s name field; if it is spelled otherwise, use it. The design (Step 3) reads
the map at `reach_margin_db` (the radio's hysteresis: 2 dB, the default, in every scenario here); the cross-check reads
it at 0 dB, the margin `station_coverage` uses, so the spec's table holds to its printed digit.

`lib.rs`: `pub mod coverage;` and re-export `coverage_map`. `station_coverage` keeps its signature, its default radio,
its altitudes and antennas, and takes its cells and its closure test from `coverage.rs`, so the spec's table and the map
read one grid and one station-link rule (a cell closes at a margin of 0 dB or more, which is `loss <= l_max` exactly):
```rust
/// Station coverage (M2 spec §3.3's table) at 150 and 250 m AGL for antennas of 2–100 m, with the
/// model's loss and the default radio, on `coverage::cell_centers` by `coverage::station_margin`
/// (a cell closes at 0 dB or more), the one grid and rule `coverage-map` reads too.
pub fn station_coverage(bundle: &ScenarioBundle) -> Vec<StationCoverage> {
    let r = RadioParams::default();
    let (_, _, grid) = coverage::cell_centers(bundle);
    let mut out = Vec::new();
    for drone_agl_m in [150.0, 250.0] {
        for antenna_m in [2.0, 30.0, 60.0, 90.0, 100.0] {
            let closed = grid
                .iter()
                .filter(|&&q| coverage::station_margin(bundle, &r, q, drone_agl_m, antenna_m) >= 0.0)
                .count();
            out.push(StationCoverage {
                drone_agl_m,
                antenna_m,
                share: closed as f64 / grid.len() as f64,
            });
        }
    }
    out
}
```
(drop an import `lib.rs` no longer reads; the compiler names it). `main.rs`: a command `coverage-map` taking
`--scenario`, `--out` and `--cells` (`true` or absent); add it to `USAGE`:
```
  coverage-map  --scenario FILE --out FILE [--cells true]
```
It calls `coverage_map(&bundle, cells, reach_margin_db(&bundle.scenario.radio))` and writes pretty JSON. Run: `cargo
test -p skein-cli coverage` in the debug build, timed (its filter also runs `cli.rs`'s
`station_coverage_on_valley_watch_is_the_specs_table` and `bench_links_times_every_method_and_measures_station_coverage`).
Expected: PASS, the landed table test unchanged (the same cells and the same closure test, now written once). The two
new tests compute about 84,000 loss profiles (41,616 station links each, 1,250 drone pairs); the landed table test
computes about 104,000 in the same build, so they should take less than it. Put their debug-build time in the commit
message; if it is over a minute, report it before the commit.

- [ ] **Step 3: Design Far Valleys from the map**

**Superseded by OD38 (F3).** The rule below, R3, R4 and the `Near` area included, is kept as first written. The
engine bridged the two-team candidate, and the strict reading left no two-team site, so Far Valleys is one 6-drone team
alone in `Far valley`; R1, R2, R5 and R6 hold, R3 and R4 fall away. The landed scenario and the reasoning are in
`docs/perf/m2a-ui/far-valleys-design.md`; where this step and that record differ, the record governs.

The design rule (as first written, superseded). Name the near team's area `Near` and the far team's `Far valley`; read every figure from
`coverage-map` on the candidate scenario (`./target/release/skein`, built first with `cargo build --release -p
skein-cli`), at **every** altitude the scenario flies:
- **R1, the far valley is shadowed at 2 m:** `Far valley`'s `base_share` ≤ 0.10.
- **R2, the mast reaches it:** `Far valley`'s `mast_share` ≥ 0.95.
- **R3, no teammate bridges it:** the `Near`–`Far valley` pair's `linked_share` ≤ 0.02.
- **R4, the near team is heard on the 2 m antenna:** `Near`'s `base_share` ≥ 0.90.
- **R5, there is custody to keep:** at least one road edge crosses each area; `vehicles.start_edges` lists
  edges in both, so vehicles start in each.
- **R6, the far team is heard before it goes silent:** its launch center's own cell closes at 2 m at the
  search altitude, within 1.5 km of `Far valley`.

The search, in order of preference (each is an honest geometry by M2 §3.3: "a sparse team, or low
custodians in the station's radio shadow"):
1. **F1: Valley Watch's site,** `ground_station (5115, 5115)`, so D2's 54.0 → 90.8 % is Far Valleys' own
   reach. Run `coverage-map --cells true` on a scratch copy with no areas; take the cells closed only
   after the mast at every altitude (`base_db < h ≤ mast_db`, `h` the radio's hysteresis, 2 dB by default); draw
   `Far valley` as a polygon of at least 1.5 × 1.5 km inside them, across a road; draw `Near` as a polygon of at
   least 2 × 2 km closed at 2 m on another side of the site; check R1–R6. If R3 fails, try lowering the fleet: `drone.search_agl` 150
   and `observation_agl [150, 150, 150]` (M2 §3.3's "low custodians"; 150 m AGL keeps 86 % of drone pairs
   in sight, against 99 % at 250 m), and re-run.
2. **F2: another site** among (2558, 2558), (5115, 2558), (7673, 2558), (2558, 5115), (7673, 5115),
   (2558, 7673), (5115, 7673), (7673, 7673), the same way. D2's headline then cites both reaches:
   Valley Watch's site and Far Valleys' own (`layers[…].base_share → mast_share`).
3. **F3: a sparse team,** one group in `Far valley` alone, at F1's site (R3 and R4 fall away; the
   five-second picture then reads `Mesh 0/N`).
4. **STOP** if none passes: report the closest candidate's figures. The owner decides before M2a's exit
   criterion is fixed (M2 §17 item 1).

- [ ] **Step 4: Write the scenario**

*Superseded by OD38: the landed file has one group of 6 drones, no `Near` area, and no `drone` or `radio` section; the template below is the first draft.*

`scenarios/far-valleys.json`, from the chosen candidate (the coordinates, polygons and edges are this
step's measurements; the structure is fixed):
```json
{
  "format": "skein-scenario-v1",
  "name": "Far Valleys — Valley of Fire, NV",
  "terrain": "tiles/valley-of-fire/tile.json",
  "roads": "tiles/valley-of-fire/roads.json",
  "duration_s": 960,
  "ground_station": { "e": 5115, "n": 5115 },
  "fleet": [
    { "count": 12, "launch_center": { "e": 5115, "n": 5115 }, "launch_radius": 300, "policy": "custody" },
    { "count": 6, "launch_center": { "e": "<R6's launch point e>", "n": "<…n>" }, "launch_radius": 150, "policy": "custody" }
  ],
  "vehicles": { "count": 6, "start_edges": ["<edges in Near and Far valley, R5>"] },
  "patrol": { "center": { "e": 5115, "n": 5115 }, "radius": 4500 },
  "areas": [
    { "name": "Near", "priority": 1, "polygon": ["<R4's polygon>"] },
    { "name": "Far valley", "priority": 1, "polygon": ["<R1–R3's polygon>"] }
  ],
  "channel": "radio",
  "mast": { "height_m": 90, "up_at_s": 481 }
}
```
The angle-bracketed values are filled from Step 3 before the file is committed; none may remain. F3
writes `fleet` as one group. A `drone` section appears only if Step 3 lowered the fleet.

`docs/perf/m2a-ui/far-valleys-design.md`: the rule (R1–R6), the candidate tried at each step with its
figures, the choice and why, and the command that reproduces it:
`./target/release/skein coverage-map --scenario scenarios/far-valleys.json --out docs/perf/m2a-ui/coverage-far-valleys.json`
(the summary, without `--cells`, is committed).

Run `cargo build --release -p skein-cli`, that command, then `cargo test --workspace`.
Expected: the JSON shows R1–R4 met at every altitude; tests pass.

- [ ] **Step 5: Commit**

```bash
git add crates/skein-cli/src/coverage.rs crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs scenarios/far-valleys.json docs/perf/m2a-ui/far-valleys-design.md docs/perf/m2a-ui/coverage-far-valleys.json
git commit -m "feat(cli): skein coverage-map, the station's reach before and after the mast and the links between areas by the model's own loss; Far Valleys designed from it (M2 §17 item 1)"
```

---

### Task 3: Far Valleys' gate, behavior test and parity across the raise

The exit criterion (M2 §14, M2a): "With the mast down, Far Valleys shows at least one out-of-contact
group … raising the mast brings it back within 5 s". `skein check-mast` gates it on 20 seeds, each
against its own `--mast off` arm, which is the measurable difference: after the raise the team is
heard with the mast and stays silent without it. A Rust test resumes across the raise, and a parity case
resumes 1 s before it. Reviewed by a fresh `autonomy-reviewer`.

**Lane:** parallel (`m2a-ui`, in the worktree `skein-m2a-ui`), after Task 2; Steps 1–4 in the lane. **Step 5, the
`ci.yml` hunk, is held** and lands on `m2a-ui` in the main checkout at the controller's merge step, once `main` at
`bced299` has been merged into it (Sync points), so M1.5c's and M1.5d's `ci.yml` work and this never meet in two branches.

**Files:**
- Create: `crates/skein-cli/src/mast.rs`, `scenarios/inputs/far-valleys-parity.json`,
  `docs/perf/m2a-ui/check-mast.json`, `docs/perf/m2a-ui/far-valleys-mast-off.json`,
  `docs/metrics/far-valleys.json`.
- Modify: `crates/skein-cli/src/{lib.rs,main.rs}`, `tools/parity/cases.txt`, `tools/metrics/cases.txt`;
  `.github/workflows/ci.yml` in Step 5 only (held).

**Interfaces:**
- Consumes: `Arm { mast_off, .. }::apply`, `Sim::{station_contact, write_contact, snapshot, load_snapshot,
  digest}`, `frame::CONTACT_STRIDE`, `scenario::tick_of`, `Fleet::group_of`,
  `per_seed`.
- Produces: `mast::{check_mast, MastCheck, SeedMast, MAST_BOUND_S, MAST_MIN_OUT, MAST_MIN_GAIN}`;
  `skein check-mast --scenario FILE --seeds N`.

- [ ] **Step 1: Write the failing tests**

Create `crates/skein-cli/src/mast.rs`, tests first:
```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::load_bundle;
    use std::path::Path;
    use std::sync::Arc;

    fn far_valleys() -> Arc<ScenarioBundle> {
        Arc::new(load_bundle(Path::new("../../scenarios/far-valleys.json")).unwrap())
    }

    /// Far Valleys cut to the raise + 60 s: the gate's window, both arms, in a run the debug build can afford (the full
    /// 960 s, twice, is the release gate's, Step 3).
    fn far_valleys_to_raise_plus_60() -> Arc<ScenarioBundle> {
        let mut b = (*far_valleys()).clone();
        b.scenario.duration_s = b.scenario.mast.unwrap().up_at_s + 60.0;
        Arc::new(b)
    }

    #[test]
    fn far_valleys_outlines_a_group_before_the_raise_and_hears_it_within_5_s_after() {
        let c = check_mast(&far_valleys_to_raise_plus_60(), 1).unwrap();
        let s = &c.seeds[0];
        assert!(s.out_before >= MAST_MIN_OUT && s.groups_before >= 1, "{s:?}");
        assert!(s.heard_after_s.is_some_and(|h| h <= MAST_BOUND_S) && s.out_after == 0, "{s:?}");
        assert!(s.mesh_after_off + MAST_MIN_GAIN <= s.mesh_after_up, "{s:?}");
        assert!(c.passed);
    }

    #[test]
    fn a_snapshot_taken_around_the_raise_resumes_to_the_same_digests() {
        let b = far_valleys();
        let raise = tick_of(b.scenario.mast.unwrap().up_at_s);
        // Before it, at it, inside the 2 s refresh that follows it (a stagger of 20 ticks), and after. One straight run
        // snapshots at each and keeps every digest after the first, so the debug build steps to the raise once, not four
        // times; each snapshot then resumes for 40 ticks against the straight run's digests.
        let ats = [raise - 1, raise, raise + 7, raise + 25];
        let end = raise + 25 + 40;
        let mut straight = Sim::new(Arc::clone(&b), 1);
        let (mut snaps, mut digests) = (Vec::new(), std::collections::BTreeMap::new());
        while straight.tick() < end {
            straight.step();
            let t = straight.tick();
            if ats.contains(&t) {
                snaps.push((t, straight.snapshot()));
            }
            if t > ats[0] {
                digests.insert(t, straight.digest());
            }
        }
        assert_eq!(snaps.len(), ats.len());
        for (at, snap) in snaps {
            let mut resumed = Sim::new(Arc::clone(&b), 1);
            resumed.load_snapshot(&snap).unwrap();
            for _ in 0..40 {
                resumed.step();
                assert_eq!(Some(&resumed.digest()), digests.get(&resumed.tick()), "resumed at {at}, tick {}", resumed.tick());
            }
        }
    }

    #[test]
    fn a_scenario_the_check_cannot_judge_is_refused() {
        let mut b = (*far_valleys()).clone();
        b.scenario.mast = None;
        assert!(check_mast(&Arc::new(b), 1).unwrap_err().0.contains("needs a mast"));
        let mut early = (*far_valleys()).clone();
        early.scenario.mast.as_mut().unwrap().up_at_s = 3.0;
        assert!(check_mast(&Arc::new(early), 1).unwrap_err().0.contains("raised after"));
        assert!(check_mast(&far_valleys(), 0).unwrap_err().0.contains("a seed"));
    }
}
```
Run: `cargo test -p skein-cli mast`
Expected: FAIL to compile: `check_mast` is missing.

- [ ] **Step 2: Implement the check**

Above the tests:
```rust
//! `skein check-mast` (M2 spec §14, M2a's exit criterion): with the mast down a group is out of
//! contact; raised, it is heard within `MAST_BOUND_S`; and against the paired `--mast off` arm, the
//! station hears measurably more after the raise.

use crate::{Arm, CliError, per_seed};
use serde::Serialize;
use skein_engine::ScenarioBundle;
use skein_engine::frame::CONTACT_STRIDE;
use skein_engine::scenario::tick_of;
use skein_engine::sim::Sim;
use std::sync::Arc;

/// Every drone silent before the raise is heard within this long after it, s (M2 §14, M2a).
pub const MAST_BOUND_S: f64 = 5.0;
/// Silent drones in display groups of two or more the tick before the raise, at least (all 6 are out; OD38).
pub const MAST_MIN_OUT: u32 = 3;
/// After the raise, mesh contact with the mast exceeds the `--mast off` arm's by at least this much, from
/// the raise to the end (measured 0.998 against 0.0 on seeds 1 to 20, set by heartbeat and link-refresh timing
/// rather than the seed; 0.9 keeps clear of it and still fails a slower recovery; never loosened).
pub const MAST_MIN_GAIN: f64 = 0.9;

#[derive(Debug, Serialize)]
pub struct MastCheck {
    pub scenario: String,
    pub raise_tick: u64,
    pub bound_s: f64,
    pub seeds: Vec<SeedMast>,
    pub passed: bool,
}

#[derive(Debug, Serialize)]
pub struct SeedMast {
    pub seed: u64,
    /// The tick before the raise: silent drones in display groups of two or more, and those groups.
    pub out_before: u32,
    pub groups_before: u32,
    /// From the raise until every drone silent before it is heard, s; `None` if one never is.
    pub heard_after_s: Option<f64>,
    /// `MAST_BOUND_S` after the raise: the drones the station does not hear, in any group (the gate: none).
    pub out_after: u32,
    /// Drone-ticks heard over drone-ticks, from the raise to the end: as written, and `--mast off`.
    pub mesh_after_up: f64,
    pub mesh_after_off: f64,
    /// The same per fleet group, `[up, off]`, in group order (one entry under OD38, equal to `mesh_after_*`).
    pub groups_after: Vec<[f64; 2]>,
}

/// One run's contact from `raise` on, and the groups the tick before it.
struct Run {
    out_before: u32,
    groups_before: u32,
    out_after: u32,
    heard_after: Option<u64>,
    heard_ticks: Vec<u64>,
    ticks: u64,
}

/// Silent drones in display groups of two or more, and those groups, by CONTACT's group column (each
/// group labeled by its lowest member); and the silent drones' ids.
fn grouped(contact: &[f32]) -> (u32, u32, Vec<u32>) {
    let mut sizes = std::collections::BTreeMap::new();
    let mut silent = Vec::new();
    for row in contact.chunks(CONTACT_STRIDE) {
        if row[1] == 1.0 {
            *sizes.entry(row[6] as u32).or_insert(0u32) += 1;
            silent.push(row[0] as u32);
        }
    }
    let big = sizes.values().filter(|&&k| k >= 2);
    (big.clone().sum(), big.count() as u32, silent)
}

fn run(b: &Arc<ScenarioBundle>, seed: u64, raise: u64, bound: u64) -> Run {
    let sc = &b.scenario;
    let n = sc.fleet.count() as usize;
    let mut sim = Sim::new(Arc::clone(b), seed);
    let mut contact = Vec::new();
    let mut out = Run { out_before: 0, groups_before: 0, out_after: 0, heard_after: None, heard_ticks: vec![0; sc.fleet.groups().len()], ticks: 0 };
    let mut waiting: Vec<u32> = Vec::new();
    for _ in 0..b.duration_ticks() {
        sim.step();
        let t = sim.tick();
        if t + 1 == raise || t == raise + bound {
            sim.write_contact(&mut contact);
            let (grouped_n, groups, silent) = grouped(&contact);
            if t + 1 == raise {
                (out.out_before, out.groups_before, waiting) = (grouped_n, groups, silent);
            } else {
                out.out_after = silent.len() as u32;
            }
        }
        if t >= raise {
            out.ticks += 1;
            let heard: Vec<bool> = sim.station_contact().map(|c| c.heard).collect();
            for (id, &h) in (1..=n as u32).zip(&heard) {
                if h {
                    out.heard_ticks[sc.fleet.group_of(id).unwrap_or(0)] += 1;
                }
            }
            if out.heard_after.is_none() && waiting.iter().all(|&id| heard[id as usize - 1]) {
                out.heard_after = Some(t - raise);
            }
        }
    }
    out
}

/// `skein check-mast` over seeds `1..=seeds` (`MastCheck`).
pub fn check_mast(b: &Arc<ScenarioBundle>, seeds: u64) -> Result<MastCheck, CliError> {
    let sc = &b.scenario;
    let refuse = |why: &str| Err(CliError(format!("{}: check-mast needs {why}", sc.name)));
    let Some(mast) = sc.mast else { return refuse("a mast") };
    let raise = tick_of(mast.up_at_s);
    let bound = tick_of(MAST_BOUND_S);
    if raise <= tick_of(2.0 * sc.radio.contact_s) {
        return refuse("a mast raised after the fleet's first contact time has run twice");
    }
    if raise + bound > b.duration_ticks() {
        return refuse("the run to last MAST_BOUND_S past the raise");
    }
    if seeds == 0 {
        return refuse("a seed");
    }
    let off = Arc::new(Arm { mast_off: true, ..Arm::default() }.apply(b)?);
    let list: Vec<u64> = (1..=seeds).collect();
    let dt = 1.0 / f64::from(skein_engine::TICK_HZ);
    let rows = per_seed(&list, |seed| {
        let (up, down) = (run(b, seed, raise, bound), run(&off, seed, raise, bound));
        let share = |r: &Run, k: usize| r.heard_ticks[k] as f64 / (r.ticks as f64 * f64::from(sc.fleet.groups()[k].count));
        let all = |r: &Run| r.heard_ticks.iter().sum::<u64>() as f64 / (r.ticks as f64 * f64::from(sc.fleet.count()));
        SeedMast {
            seed,
            out_before: up.out_before,
            groups_before: up.groups_before,
            heard_after_s: up.heard_after.map(|t| t as f64 * dt),
            out_after: up.out_after,
            mesh_after_up: all(&up),
            mesh_after_off: all(&down),
            groups_after: (0..sc.fleet.groups().len()).map(|k| [share(&up, k), share(&down, k)]).collect(),
        }
    });
    let passed = rows.iter().all(|s| {
        s.out_before >= MAST_MIN_OUT
            && s.groups_before >= 1
            && s.heard_after_s.is_some_and(|h| h <= MAST_BOUND_S)
            && s.out_after == 0
            && s.mesh_after_off + MAST_MIN_GAIN <= s.mesh_after_up
    });
    Ok(MastCheck { scenario: sc.name.clone(), raise_tick: raise, bound_s: MAST_BOUND_S, seeds: rows, passed })
}
```
Notes for the implementer: `Arm` derives `Default` (`lib.rs:117`); `per_seed` is the helper `check_contact` uses
(`lib.rs:304`, private to the crate, which `mast` is a module of); the `BTreeMap` is the determinism rule's map.
`TICK_HZ` and `duration_ticks` are the names `check_contact` uses; follow them if spelled otherwise.

`lib.rs`: `pub mod mast;` and re-export `check_mast`. `main.rs`: `check-mast --scenario FILE --seeds N`,
printing the JSON and exiting 1 when `passed` is false, as `check-contact` does; add it to `USAGE`.

Run: `cargo test -p skein-cli mast` in the debug build, timed.
Expected: PASS. **If `far_valleys_outlines_a_group…` fails on seed 1, stop**: Far Valleys' geometry does
not hold in the running model; return to Task 2, Step 3 with the failing figure. Put the debug-build time of the three
tests in the commit message (about 10,800 ticks for the gate's two arms, 4,875 + 160 for the resume test; the fleet is 6 drones, not 18, so the times come out lower); if it is
over two minutes, report it before the commit.

- [ ] **Step 3: The gate's evidence, parity and metrics**

Run:
```bash
cargo build --release -p skein-cli
./target/release/skein check-mast --scenario scenarios/far-valleys.json --seeds 20 > docs/perf/m2a-ui/check-mast.json
./target/release/skein run --scenario scenarios/far-valleys.json --seed 1 --mast off --out docs/perf/m2a-ui/far-valleys-mast-off.json
```
Expected: `"passed": true` on all 20 seeds: a group out before the raise, no drone silent `MAST_BOUND_S` after it. **STOP** if any of the 20 seeds gains less than `MAST_MIN_GAIN` (0.9): report the seed and its figures, and never loosen the threshold. Record the worst `heard_after_s`, the smallest gain, and each
group's `[up, off]` in the commit message.

`scenarios/inputs/far-valleys-parity.json` (identity-free, after the raise, inside the far valley):
```json
[
  { "tick": 6000, "input": { "AddWatchArea": { "name": "Far ridge", "priority": 2.0, "polygon": ["<four corners inside Far valley>"] } } }
]
```
`tools/parity/cases.txt` gains (the run is 9,600 ticks, so parity resumes at 4,800, 480.0 s, a second
before the raise):
```
far-valleys scenarios/far-valleys.json 1 9600 scenarios/inputs/far-valleys-parity.json
```
`tools/metrics/cases.txt` gains `far-valleys scenarios/far-valleys.json 1`. (The CI gate is Step 5's, held.)

Run: `bash tools/metrics/summaries.sh && git status --short docs/metrics && bash tools/parity/parity.sh`
Expected: only `docs/metrics/far-valleys.json` is new; every existing summary is unchanged; 9 cases
`parity ok`.

The parity job ran 15.0 min on PR #8's CI (run 37043697792). Time the new case (`far-valleys` in `parity.sh`'s
output: native, then WASM under Node, as CI runs it) and the 20-seed `check-mast` run locally on the release build.
Estimate the parity case's CI minutes by the parity job's own ratio, its 15.0 min on CI over this machine's
`parity.sh` total for the eight existing cases (not the shards' ×5.5, which is the browser's software rendering);
`check-mast` runs on a gate runner of its own (Step 5), as `check-contact` does (6.7 min on PR #8). Put the local
times and both estimates in the commit message. If the case would add more than 3 min to the parity job, report it
before the commit: the seeds and the case are the gate's, never cut to fit.

- [ ] **Step 4: Commit and review**

```bash
git add crates/skein-cli/src/mast.rs crates/skein-cli/src/lib.rs crates/skein-cli/src/main.rs scenarios/inputs/far-valleys-parity.json docs/perf/m2a-ui/check-mast.json docs/perf/m2a-ui/far-valleys-mast-off.json docs/metrics/far-valleys.json tools/parity/cases.txt tools/metrics/cases.txt
git commit -m "feat(cli): skein check-mast gates Far Valleys: a group out of contact before the raise, heard within 5 s after, against its mast-off arm; parity resumes a second before the raise"
```
Review: a fresh `autonomy-reviewer` (the check's honesty: what "heard" reads, the arm transform, the
resume ticks).

- [ ] **Step 5 (held until `main` is merged into `m2a-ui`): the CI gate**

On `m2a-ui` in the main checkout, at the controller's merge step (R3: after the commit that merges `main` at `bced299`
into it, before Task 4), on M1.5d's `ci.yml` (its `gates` job as M1.5c Task 16 left it, `bced299:.github/workflows/ci.yml:52–70`;
the web matrix is the CI-only PR's, untouched here). The 20-seed gates have their own `gates` matrix job (`3684c3e:.github/workflows/ci.yml:44–66`,
`gate: [custody, contact]`), each taking a whole runner; the parity job runs no gate. The matrix gains `mast`:
```yaml
        gate: [custody, contact, mast]
```
with a step after the contact gate:
```yaml
      - name: Far Valleys mast raise, 20 seeds (M2a UI gate)
        if: matrix.gate == 'mast'
        run: ./target/release/skein check-mast --scenario scenarios/far-valleys.json --seeds 20
```
and the job's comment ("The two 20-seed gates, each on a runner of its own …") names three gates and gives
`check-mast`'s local time from Step 3. A third gate runner is runner minutes: flag it for the owner at the PR (the
controller's CI ruling). If M1.5c Task 16 restructured the `gates` job, add the gate in its new form and say so in the
commit.
```bash
git add .github/workflows/ci.yml
git commit -m "ci: check-mast joins the 20-seed gates on a runner of its own (Far Valleys across the mast's raise)"
```

---

### Task 4: The contract: contact events, code tables, strides and the station card

Two commits, no behavior on screen yet. First the engine's display events (outside the digest) and its
named code tables; then the frame contract in **one commit** across the engine and the web (the M2 §14
rule), with the fixtures pinning both `held_kind` tables and the station card's 13-key nested shape (M2a
Task 12 review, M-2 and M-5). Reviewed by a fresh `autonomy-reviewer` (events read station state only, and the
evaluator still sees every transfer).

**Lane:** main (`m2a-ui`), the first task after the controller's merge step (`main` at `bced299`, M1.5c and M1.5d, merged
into `m2a-ui`, with the Far Valleys alert-count ruling and Task 3 Step 5's `ci.yml` hunk); SYNC S9 (`display_events` as
M1.5c Task 1 and its fix round left it; M1.5d changed no crate).

**Files:**
- Modify: `crates/skein-engine/src/{frame.rs,sim.rs}`, `crates/skein-wasm/src/lib.rs`,
  `crates/skein-cli/src/fixtures.rs`; regenerated `web/src/transport/fixtures/*` (`events.json`; new `frame-codes.json`,
  `station-drone.json`); `web/src/transport/{frame.ts,types.ts,decode.ts,contract.test.ts,frame.test.ts}`,
  `web/src/ui/{timelineMath.ts,timelineMath.test.ts}` (`describe`), `web/src/worker/{sim.worker.ts,fakeEngine.ts}`, and
  every unit test that builds a `Frame` (typecheck lists them); `tools/metrics/mesh-timeline.mjs` (a carry from Task 2: it restates `RADIO_LINK_STRIDE` 5, so it reads the stride from `frameStrides()` (`radioLink`) once Task 4 adds it).

**Interfaces:**
- Consumes: `Sim::{station_contact, station_fleet, write_contact, write_radio_links, write_mesh,
  station_drone_info, evaluation}`, `display_events` and its evaluator loop, `FleetEntry::reported_tick`;
  `timelineMath.ts`'s `describe` and `markOf`; `decode.ts`'s `EVENT_KINDS`.
- Produces:
  - Rust: `EventKind::{ContactLost { drone, last }, ContactRegained { drone, last }}`;
    `frame::{contact_code, held_kind_code, link_kind_code, RADIO_UP_AB, RADIO_UP_BA, RADIO_WEAK,
    RADIO_CUT}`; `frameStrides()` with `contact`, `radioLink`, `mesh`.
  - TS: `CONTACT_STRIDE`, `CONTACT`, `CONTACT_CODE`, `HELD_KIND`, `LINK_KIND`, `RADIO_LINK_STRIDE`,
    `RADIO_LINK`, `RADIO_FLAG`, `MESH_STRIDE`, `MESH`; `Frame.{contact, radioLinks, mesh}`;
    `Held`, `StationDroneInfo`, `QueryResults.station`; `decodeStationDrone`; `SimEventKind`'s
    `ContactLost` and `ContactRegained`.

- [ ] **Step 1: Write the failing engine tests**

Append to `sim.rs`'s tests (the cut world of `frame.rs`'s tests: drones 5 and 6 cut from 20 s to 50 s):
```rust
    #[test]
    fn the_log_follows_the_stations_contact_and_names_no_win_or_guard_it_did_not_hear() {
        let cut = LinkCut { nodes: vec![5, 6], from_s: 20.0, to_s: 50.0 };
        let mut sim = Sim::new(Arc::new(radio_crossing_bundle(vec![cut])), 1);
        let mut log = Vec::new();
        for _ in 0..700 {
            sim.step();
            log.extend(sim.drain_events());
        }
        let lost: Vec<(u64, NodeId, u64)> = log.iter().filter_map(|e| match e.kind {
            EventKind::ContactLost { drone, last } => Some((e.tick, drone, last)),
            _ => None,
        }).collect();
        let back: Vec<(u64, NodeId, u64)> = log.iter().filter_map(|e| match e.kind {
            EventKind::ContactRegained { drone, last } => Some((e.tick, drone, last)),
            _ => None,
        }).collect();
        // Silent within the contact time of the cut's start (tick 200), heard again soon after its end (500).
        assert_eq!(lost.iter().map(|l| l.1).collect::<Vec<_>>(), [5, 6], "{lost:?}");
        assert!(lost.iter().all(|&(t, _, last)| (200..=250).contains(&t) && last < 200), "{lost:?}");
        assert_eq!(back.iter().map(|b| b.1).collect::<Vec<_>>(), [5, 6], "{back:?}");
        assert!(back.iter().all(|&(t, _, last)| (500..=550).contains(&t) && last < 200), "{back:?}");
        // No drone's first heartbeat is an event: every drone is heard by the end, so each had a first heartbeat, and the
        // two lists above name only the cut drones, each once, after the cut. (Without this premise a drone the station
        // never heard would pass the lists with no first heartbeat to judge.)
        assert!(sim.station_contact().all(|c| c.heard), "every drone heard at tick {}", sim.tick());
        // While the station does not hear them, the operator's log names neither a win nor a guard of theirs. A win is
        // judged by the contact at the end of its tick, as `ContactLost` is; a guard by the contact as its tick began
        // (the truth step logs it before the station step), so a guard on the tick a drone falls silent is still heard.
        let silent = |d: NodeId, t: u64| lost.iter().any(|l| l.1 == d && t >= l.0) && !back.iter().any(|b| b.1 == d && t >= b.0);
        let mut transfers = 0;
        for e in &log {
            match e.kind {
                EventKind::Custody { drone, from, .. } => {
                    assert!(!silent(drone, e.tick), "{e:?}");
                    transfers += usize::from(from.is_some());
                }
                EventKind::ClearanceGuard { drone } => assert!(!silent(drone, e.tick - 1), "{e:?}"),
                _ => {}
            }
        }
        // The churn count is world truth, in the state: it sees every transfer, the log only those the station heard
        // (the controller's H-1 ruling). Cut Off's committed `evaluation.churn` and `final_digest` are the exact check
        // (`summaries.sh --check`, Step 2).
        assert!(sim.evaluation().churn.transfers as usize >= transfers, "the evaluator saw every logged transfer");
    }
```
and, beside `display_events_regenerate_identically_after_a_restore` (whose two worlds M1.5c Task 1's fix round, `649eb4f`,
holds to world-specific checks, so the cut world gets a test of its own, in the same shape: snapshots from one straight
run, each loaded into a sim already run past it, a backward seek):
```rust
    #[test]
    fn contact_events_regenerate_identically_after_a_restore() {
        // The cut world, restored before the silence (tick 150) and inside it (tick 230), into a sim already run to tick 600:
        // the events to tick 600 are the straight run's, the regain among them (`load_snapshot` recomputes `contact_before`).
        let make = || Sim::new(Arc::new(radio_crossing_bundle(vec![LinkCut { nodes: vec![5, 6], from_s: 20.0, to_s: 50.0 }])), 1);
        let mut a = make();
        let (mut by_tick, mut snaps) = (vec![Vec::new()], Vec::new());
        for _ in 0..600 {
            a.step();
            if [150, 230].contains(&a.tick()) {
                snaps.push((a.tick(), a.snapshot()));
            }
            by_tick.push(a.drain_events());
        }
        let mut b = make();
        for _ in 0..600 {
            b.step();
        }
        b.drain_events();
        for (t, snap) in snaps.iter().rev() {
            b.load_snapshot(snap).unwrap();
            let mut got = Vec::new();
            while b.tick() < 600 {
                b.step();
                got.extend(b.drain_events());
            }
            let want = by_tick[*t as usize + 1..=600].concat();
            assert!(want.iter().any(|e| matches!(e.kind, EventKind::ContactRegained { .. })), "restored at {t}: the regain is replayed");
            assert_eq!(got, want, "the events after a restore at tick {t}");
        }
    }
```

Run: `cargo test -p skein-engine contact`
Expected: FAIL to compile: `ContactLost` is missing.

- [ ] **Step 2: Implement the events and the code tables**

`sim.rs`, `EventKind` gains:
```rust
    /// The station stopped hearing `drone` (M2 spec §7.2): its newest heartbeat, sent at `last`, passed the
    /// contact time. From the station's fleet entries alone.
    ContactLost { drone: NodeId, last: u64 },
    /// The station hears `drone` again after a silence; `last` is the sent tick of its heartbeat before
    /// the silence. A drone's first heartbeat is no event.
    ContactRegained { drone: NodeId, last: u64 },
```
`Sim` gains `contact_before: Vec<(bool, Option<u64>)>` and `contact_now: Vec<(bool, Option<u64>)>`,
presentation beside `picture_before`, outside `SimState` and the digest; `Sim::new` fills both with
`(false, None)` for each drone. Add:
```rust
    /// Each drone's contact and newest heartbeat's sent tick, by the station's rule, ids 1..=N, into
    /// `out` (reused: no allocation per tick).
    fn contact_into(&self, out: &mut Vec<(bool, Option<u64>)>) {
        out.clear();
        let fleet = self.station_fleet();
        out.extend(self.station_contact().map(|c| (c.heard, fleet.get(&c.id).map(|e| e.reported_tick))));
    }
```
In `display_events(t)`, first, before `let now = self.track_conditions();` (M1.5c's `now`, which the transition loop and
`self.conditions = now` read, so this one is named `contact`):
```rust
        // The station's contact with each drone at the end of this tick (U10), into the reused buffer.
        let mut contact = std::mem::take(&mut self.contact_now);
        self.contact_into(&mut contact);
```
then, after the `TrackConfirmed` loop and before the drones' custody loop:
```rust
        // Contact transitions (U10), against the tick before; `load_snapshot` recomputes the before
        // state, so a resumed run logs what a straight one does.
        for (i, (&(was, before), &(is, reported))) in self.contact_before.iter().zip(&contact).enumerate() {
            let drone = i as NodeId + 1;
            match (was, is, before) {
                (true, false, _) => push(EventKind::ContactLost { drone, last: reported.unwrap_or(0) }),
                (false, true, Some(last)) => push(EventKind::ContactRegained { drone, last }),
                _ => {}
            }
        }
```
The drones' custody loop and the evaluator loop stay as they are: the evaluator's churn count is world truth, in the
state and hashed, and must see every transfer (the controller's H-1 ruling). Only what enters the operator's log is
filtered; `self.events.extend(out);` becomes:
```rust
        // The operator's log names no custody win of a drone the station does not hear (U10): after the evaluator loop,
        // so the churn count, world truth in the state, still counts every transfer and no digest moves (H-1).
        let heard = |d: NodeId| contact.get(d as usize - 1).is_some_and(|c| c.0);
        self.events
            .extend(out.into_iter().filter(|e| !matches!(e.kind, EventKind::Custody { drone, .. } if !heard(drone))));
```
and after `self.conditions = now;`, `self.contact_now = std::mem::replace(&mut self.contact_before, contact);`.

The clearance guard is logged in the truth step, inside `for d in &mut st.drones` with `st = &mut self.state` borrowed
(`sim.rs:684–691` at `313ec0c`), so `self.station_contact()` cannot be called there. It reads `self.contact_before`, a
field beside the state: after the last tick's `display_events` (or `load_snapshot`, or `Sim::new`'s all unheard) it holds
each drone's contact as this tick's step began, which is what `station_contact()` would report there:
```rust
            if kinematics::step(&mut d.kin, d.command.as_ref(), params, terrain, DT) {
                st.metrics.clearance_interventions += 1;
                // The operator's log names a guard only on a drone the station hears as the tick begins (U10); the
                // metric, world truth in the state, counts every one.
                if self.contact_before.get(d.id as usize - 1).is_some_and(|c| c.0) {
                    self.events.push(Event { tick: t, kind: EventKind::ClearanceGuard { drone: d.id } });
                }
            }
```
In `load_snapshot`, after the state is restored:
`let mut contact = Vec::new(); self.contact_into(&mut contact); self.contact_before = contact;`.
In `sim.rs`'s tests, `tally_events`' match panics on a kind it does not list (`other => panic!("unexpected {other:?}")`,
`sim.rs:2056` at `313ec0c`):
add `EventKind::ContactLost { .. } | EventKind::ContactRegained { .. } => {}` beside the transitions (its worlds are on
the ideal channel, where no drone falls silent; the arm keeps a radio world from panicking).

Neither event is a timeline mark: `timelineMath.ts`'s `markOf` returns null for every kind it does not name, so the
strip's mark buttons stay as many as before (M1.5b's carry, "watch MarkButtons on long contested runs", is M2b's, whose
exercise lane adds marks), and no lane draws them: M1.5c Task 10's lanes take marks alone (`LANE_OF`), and a later lane is
one entry in `LANES`, `LANE_OF` and `LANE_NAMES`, the strip's height following (`stripHeightPx`). `describe` narrows
over every kind and ends on `ClearanceGuard`, so two new kinds fail the typecheck until it names them: before its final
`ClearanceGuard` line,
```ts
  if ('ContactLost' in k) return `D${k.ContactLost.drone} out of contact`;
  if ('ContactRegained' in k) return `D${k.ContactRegained.drone} back in contact`;
```
(drones by id: no track named, so no lens rule applies), and `timelineMath.test.ts` gains
`expect([describe({ tick: 3000, kind: { ContactLost: { drone: 37, last: 2980 } } }, () => null, 10), describe({ tick: 3010, kind: { ContactRegained: { drone: 37, last: 2980 } } }, () => null, 10), markOf({ tick: 3000, kind: { ContactLost: { drone: 37, last: 2980 } } })]).toEqual(['D37 out of contact', 'D37 back in contact', null]);`
(`describe(e, at, staleAfterS, own = false)` since M1.5c Task 1's fix round, `95b44b3`, unchanged at `95fc05d`, where
Task 6 folded its private namer into `lensName`, and at `478fd83`: M1.5c Task 10 added the lanes, `markedAt` and
`jumpTarget`'s trailing `lane` beside it, and `describe` still ends on its `ClearanceGuard` line).

`frame.rs` gains, and its writers use (`write_contact`, `write_custody_links`, `radio_link_rows`):
```rust
/// CONTACT's `contact` code (`station::Contact`): 0 heard, 1 silent.
pub fn contact_code(c: Contact) -> u8 {
    match c {
        Contact::Heard => 0,
        Contact::Silent => 1,
    }
}

/// CONTACT's `held_kind` code for a reported slot: 0 none, 1 custody, 2 handing over. The custody-link
/// layer codes the same two states 0 and 1 (`link_kind_code`); the web fixture pins both tables.
pub fn held_kind_code(held: Option<Held>) -> u8 {
    match held {
        None => 0,
        Some(h) if h.handover => 2,
        Some(_) => 1,
    }
}

/// The custody-link layer's `kind`: 0 custody, 1 handing over (make-before-break).
pub fn link_kind_code(handover: bool) -> u8 {
    u8::from(handover)
}

/// RADIO_LINK's `flags` bits. A cut row keeps the radio's bits: a drawer reads `RADIO_CUT` first.
pub const RADIO_UP_AB: u8 = 1;
pub const RADIO_UP_BA: u8 = 2;
pub const RADIO_WEAK: u8 = 4;
pub const RADIO_CUT: u8 = 8;
```
The module comment's last sentence ("The radio-link, contact and mesh layers stay out of
`frameStrides()` until the M2a UI part adds them…") becomes "`frameStrides()` lists every layer". In
`fixtures.rs`, `events()` gains `EventKind::ContactLost { drone: 37, last: 2980 }` and
`EventKind::ContactRegained { drone: 37, last: 2980 }` after `TrackFresh`, and its exhaustive match over `kinds`
(`fixtures.rs:128–140` at `004a977`) gains `| EventKind::ContactLost { .. } | EventKind::ContactRegained { .. }`. In
`web/src/transport/types.ts`, `SimEventKind` gains `| { ContactLost: { drone: number; last: number } } |
{ ContactRegained: { drone: number; last: number } }`; `decode.ts`'s event decoder reads both with `num`, as
`ClearanceGuard` is read, and `EVENT_KINDS` (`decode.ts:309–320`) lists `'ContactLost', 'ContactRegained'` after
`'TrackFresh'`, the Rust declaration order, which `contract.test.ts`'s "both sides list the same kinds" holds.

Run: `cargo test --workspace && cargo clippy --workspace --all-targets -- -D warnings && bash tools/metrics/summaries.sh --check && bash tools/parity/parity.sh && node tools/fixtures/alert-logs.mjs --check && cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures && cd web && npm run typecheck && npm test -- contract timelineMath`
Expected: PASS; `summaries.sh --check` regenerates nothing (Cut Off's `final_digest` and `evaluation.churn` among
them: a filter placed before the evaluator loop fails here), and 9 cases `parity ok`. `alert-logs.mjs --check` (M1.5c's
real logs from the engine: Task 6's custody, reopens and patrol logs, read by `alerts.test.ts`, and Task 8's lost and
likely-duplicate excerpts, read by `Symbols.test.ts` and `store.test.ts`; it runs on the Node package `parity.sh` builds)
should report them current: an excerpt keeps only the events naming its tracks by number, so no guard or contact event;
all but the lost excerpt leave out Custody events; Test Ridges' whole log, on the ideal channel, held no guard or Custody
event at `95fc05d`; and the lost excerpt (Cut Off seed 1, T006's events from 2,900 to its drop at 3,299) keeps its
Custody events through the cut, so the filter changes it only if a cut drone (36 to 50) won T006 while the station did
not hear it (its last custodian, D33, is heard). If it is not current, regenerate it (`node tools/fixtures/alert-logs.mjs`),
run `cd web && npm test -- alerts Symbols store`, and stage `web/src/ui/fixtures/alert-logs.json` with the commit; an
expectation the new log breaks is reported, not edited.

- [ ] **Step 3: Commit the events**

```bash
git add crates/skein-engine/src/sim.rs crates/skein-engine/src/frame.rs crates/skein-cli/src/fixtures.rs web/src/transport/fixtures/events.json web/src/transport/types.ts web/src/transport/decode.ts web/src/ui/timelineMath.ts web/src/ui/timelineMath.test.ts
git commit -m "feat(engine): ContactLost and ContactRegained display events from the station's fleet; the operator's log names no win or guard of a drone the station does not hear, after the churn count has seen every transfer; the frame's code tables named"
```

- [ ] **Step 4: Write the failing contract tests**

Append to `contract.test.ts`, and add `'frame-codes.json': frameCodes` and
`'station-drone.json': each(decodeStationDrone)` to `DECODERS`:
```ts
/** The frame's code tables by name, numbers as written: the app decodes no such file, it codes with the tables below. */
const frameCodes = (raw: unknown) =>
  Object.fromEntries(Object.entries(raw as Record<string, Record<string, unknown>>).map(([k, t]) => [k, Object.fromEntries(Object.entries(t).map(([n, v]) => [n, Number(v)]))]));

describe('the M2a frame layers (M2a Task 12)', () => {
  test("the web app's code tables are the engine's: contact, both held kinds, the radio flags", () => {
    expect(fixture('frame-codes.json')).toStrictEqual({
      contact: { ...CONTACT_CODE },
      held_kind: { ...HELD_KIND },
      link_kind: { ...LINK_KIND },
      radio_flags: { ab_up: RADIO_FLAG.abUp, ba_up: RADIO_FLAG.baUp, weak: RADIO_FLAG.weak, cut: RADIO_FLAG.cut },
    });
  });

  test("the station's card decodes with its 13 keys, a silent drone's slot by its report alone", () => {
    const [silent, heard] = (fixture('station-drone.json') as unknown[]).map((v) => decodeStationDrone(v));
    expect(Object.keys(silent).sort()).toEqual(['activity', 'contact', 'footprint', 'group', 'heard_station', 'held', 'held_track', 'id', 'picture_pos', 'pos', 'reported_tick', 'tick', 'vel']);
    expect([silent.contact, silent.group, silent.held_track, silent.held?.slot.track]).toEqual(['Silent', 36, null, { origin: 12, seq: 3 }]);
    expect([heard.contact, heard.group, heard.held_track, heard.held?.handover]).toEqual(['Heard', null, { origin: 12, seq: 3 }, true]);
  });

  test('the strides the engine reports include the three layers', () => {
    expect([STRIDES.contact, STRIDES.radioLink, STRIDES.mesh]).toEqual([7, 5, 5]);
  });
});
```
Run: `cd web && npm test -- contract`
Expected: FAIL: the fixtures, tables and decoder are missing.

- [ ] **Step 5: Implement the contract**

`crates/skein-wasm/src/lib.rs`: import `CONTACT_STRIDE, RADIO_LINK_STRIDE, MESH_STRIDE`; `frame_strides`
appends `,"contact":{CONTACT_STRIDE},"radioLink":{RADIO_LINK_STRIDE},"mesh":{MESH_STRIDE}` after `trail` (S4,
landed: the merged set is `{drone 6, vehicle 6, fleet 5, track 14, link 4, trail 121}`); its test
`frame_strides_are_json_the_web_app_can_check` expects that object plus `"contact": 7, "radioLink": 5, "mesh": 5`.

`fixtures.rs` (both appended to `web_fixtures()` as `frame-codes.json` and `station-drone.json`):
```rust
/// The frame's code tables (`frame.rs`): CONTACT's `contact` and `held_kind`, the custody-link `kind` and
/// RADIO_LINK's flags; the web app's tables are held to these (M2a Task 12 review M-2).
fn frame_codes() -> serde_json::Value {
    let held = |handover| Held { slot: SlotId { track: TrackId { origin: 1, seq: 1 }, index: 0 }, pos: Vec2::new(0.0, 0.0), handover };
    serde_json::json!({
        "contact": { "heard": contact_code(Contact::Heard), "silent": contact_code(Contact::Silent) },
        "held_kind": { "none": held_kind_code(None), "custody": held_kind_code(Some(held(false))), "handover": held_kind_code(Some(held(true))) },
        "link_kind": { "custody": link_kind_code(false), "handover": link_kind_code(true) },
        "radio_flags": { "ab_up": RADIO_UP_AB, "ba_up": RADIO_UP_BA, "weak": RADIO_WEAK, "cut": RADIO_CUT },
    })
}

/// The station's card (`StationDroneInfo`): a silent drone, its slot shown by its report alone, and a heard
/// one handing over, its slot matched to an operator track. The web decoder pins the 13 keys and the nested
/// `held` (M2a Task 12 review M-5).
fn station_drones() -> Vec<StationDroneInfo> {
    let held = Held { slot: SlotId { track: TrackId { origin: 12, seq: 3 }, index: 0 }, pos: Vec2::new(4100.0, 3900.0), handover: false };
    let silent = StationDroneInfo {
        id: 37,
        tick: 3600,
        reported_tick: 3180,
        contact: Contact::Silent,
        group: Some(36),
        pos: Vec3::new(4000.0, 3800.0, 950.0),
        vel: Vec3::new(4.0, -3.0, 0.0),
        picture_pos: Vec3::new(4020.0, 3785.0, 950.0),
        activity: Activity::Custody,
        held: Some(held),
        held_track: None,
        heard_station: Some(3170),
        footprint: vec![4140, 4141, 4243],
    };
    let heard = StationDroneInfo {
        id: 5,
        reported_tick: 3595,
        contact: Contact::Heard,
        group: None,
        held: Some(Held { handover: true, ..held }),
        held_track: Some(TrackId { origin: 12, seq: 3 }),
        heard_station: Some(3590),
        ..silent.clone()
    };
    vec![silent, heard]
}
```

`web/src/transport/frame.ts`, after `LINK`:
```ts
/** Floats per row of the M2a layers (`skein_engine::frame`): CONTACT, RADIO_LINK and MESH. */
export const CONTACT_STRIDE = 7; // id, contact, activity, held_origin, held_seq, held_kind, group
export const RADIO_LINK_STRIDE = 5; // a, b, sinr_ab, sinr_ba, flags (truth)
export const MESH_STRIDE = 5; // heard, fleet, groups_out, longest_silent_s, station_antenna_m

/**
 * The station's knowledge of each drone it has heard, one row per fleet row in the same order (M2 §9). `heldOrigin` and
 * `heldSeq` name the operator track its last heartbeat's slot matched, only while heard (−1 otherwise); `heldKind` is
 * the slot as reported, heard or silent; `group` a silent drone's display group, labeled by its lowest member (0 heard).
 */
export const CONTACT = { id: 0, contact: 1, activity: 2, heldOrigin: 3, heldSeq: 4, heldKind: 5, group: 6 } as const;
/** `CONTACT.contact` (`station::Contact`), pinned by `frame-codes.json`. */
export const CONTACT_CODE = { heard: 0, silent: 1 } as const;
/** `CONTACT.heldKind`, pinned by `frame-codes.json`: not the custody-link `kind`, which codes the same states 0 and 1. */
export const HELD_KIND = { none: 0, custody: 1, handover: 2 } as const;
/** `LINK.kind`, pinned by the same fixture. */
export const LINK_KIND = { custody: 0, handover: 1 } as const;
/** One true radio link, `a < b` by node id (0 the station): the Truth lens only (M2 D1). */
export const RADIO_LINK = { a: 0, b: 1, sinrAb: 2, sinrBa: 3, flags: 4 } as const;
/** `RADIO_LINK.flags` bits. A cut row keeps bits 1 and 2, so a drawer reads `cut` first (`linkKind`). Bit 16 is M2b's, reserved for a bridge flag. `scene/radioLinks.ts`'s `LINK_STYLES` is the one place a bit maps to a style (Task 11). */
export const RADIO_FLAG = { abUp: 1, baUp: 2, weak: 4, cut: 8 } as const;
/** The one MESH row: the `Mesh 46/50 · 1 group out` readout and the station's antenna, m. `fleet` is N, never-heard drones in it. */
export const MESH = { heard: 0, fleet: 1, groupsOut: 2, longestSilent: 3, antenna: 4 } as const;
```
`STRIDES` gains `contact: CONTACT_STRIDE, radioLink: RADIO_LINK_STRIDE, mesh: MESH_STRIDE`. `Frame` gains:
```ts
  /** The station's knowledge of each fleet row (CONTACT), codes never interpolated. Picture and Truth. */
  contact: Float32Array;
  /** The true radio links (RADIO_LINK): world truth, which only the Truth lens copies into the display frame. */
  radioLinks: Float32Array;
  /** The mesh row (MESH). Picture. */
  mesh: Float32Array;
```
`sim.worker.ts`'s `postFrame` adds `contact: s.contact(), radioLinks: s.radioLinks(), mesh: s.mesh()` and
their buffers to the transfer list; `query` gains, after its `drone` branch and before its last `else` (the `view` query;
M1.5d's `resources` is answered before the sim check, `sim.worker.ts:290` at `bced299`),
`else if (msg.kind === 'station') { const json = s.stationDroneJson(msg.id); result = json ? decodeStationDrone(JSON.parse(json)) : null; }`.
`fakeEngine.ts` gains `contact()`, `radioLinks()` (empty `Float32Array`s), `mesh()` (`[0, 0, 0, 0, 2]`)
and `stationDroneJson()` (`undefined`).

`types.ts`:
```ts
/** Mirrors `skein_model::msg::Held`: the slot a drone reports holding or handing over, and its own estimate of the track. */
export interface Held {
  slot: SlotId;
  pos: Vec2;
  handover: boolean;
}

/** Mirrors `skein_engine::query::StationDroneInfo`: what the station last heard from a drone (M2 §9, D12). Picture. */
export interface StationDroneInfo {
  id: number;
  /** The tick it answers for (`answersFor`); `reported_tick`, its last heartbeat's sent tick, from which `last 0:42` runs. */
  tick: number;
  reported_tick: number;
  contact: 'Heard' | 'Silent';
  group: number | null;
  /** As reported, not dead-reckoned. */
  pos: Vec3;
  vel: Vec3;
  /** Where the station draws it: `pos` dead-reckoned for at most the contact time, then held. */
  picture_pos: Vec3;
  activity: Activity;
  held: Held | null;
  /** The operator track `held` matches, while heard; null while silent. */
  held_track: TrackId | null;
  heard_station: number | null;
  /** The cells its sensor could observe from `picture_pos`. */
  footprint: number[];
}
```
and `QueryResults.station: StationDroneInfo | null` (beside M1.5d's `resources`). `decode.ts`:
```ts
export function decodeStationDrone(v: unknown, p = 'station'): StationDroneInfo {
  const o = obj(v, p);
  const contact = str(o.contact, `${p}.contact`);
  if (contact !== 'Heard' && contact !== 'Silent') fail(`${p}.contact`, '"Heard" or "Silent"', contact);
  return {
    id: num(o.id, `${p}.id`),
    tick: num(o.tick, `${p}.tick`),
    reported_tick: num(o.reported_tick, `${p}.reported_tick`),
    contact,
    group: opt(o.group, `${p}.group`, num),
    pos: vec3(o.pos, `${p}.pos`),
    vel: vec3(o.vel, `${p}.vel`),
    picture_pos: vec3(o.picture_pos, `${p}.picture_pos`),
    activity: decodeActivity(o.activity, `${p}.activity`),
    held: opt(o.held, `${p}.held`, (x, q) => {
      const h = obj(x, q);
      return { slot: slotId(h.slot, `${q}.slot`), pos: vec2(h.pos, `${q}.pos`), handover: bool(h.handover, `${q}.handover`) };
    }),
    held_track: opt(o.held_track, `${p}.held_track`, trackId),
    heard_station: opt(o.heard_station, `${p}.heard_station`, num),
    footprint: arr(o.footprint, `${p}.footprint`, num),
  };
}
```
Every unit test that builds a `Frame` gains `contact`, `radioLinks` and `mesh` (empty arrays, or the rows
the test needs; where a file builds several, one local `const m2a = { … }` spread into each).

Run: `cargo test --workspace && cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures && cd web && npm run wasm && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke`
Expected: PASS; the app looks exactly as before (nothing reads the new fields).

- [ ] **Step 6: Commit the contract**

```bash
git add crates/skein-wasm/src/lib.rs crates/skein-cli/src/fixtures.rs web/src/transport/fixtures/frame-codes.json web/src/transport/fixtures/station-drone.json web/src/transport/frame.ts web/src/transport/types.ts web/src/transport/decode.ts web/src/transport/contract.test.ts web/src/transport/frame.test.ts web/src/worker/sim.worker.ts web/src/worker/fakeEngine.ts
git commit -m "feat(contract): CONTACT, RADIO_LINK and MESH join frameStrides and the web's STRIDES; the fixtures pin the contact, held-kind, link-kind and radio-flag tables and the station card's shape"
```
Add each test file typecheck named, by name. Review: a fresh `autonomy-reviewer` on both commits.

---

### Task 5: Picture draws drones from the station alone (departure 5 retired)

M2 §9: activity and custody links come from heartbeats, links only while the drone is heard; an M2a exit
criterion. Two commits. First the engine (S9): M1.5c's `Sim::custody_holders`, the one function behind the LINK
layer and the custody events (C2), reads the station's heard fleet, so the custody links and `CustodyShort` /
`CustodyMet` become station knowledge together (U6). Then the web: the display frame takes each drone's state from
CONTACT (one row per fleet row), and Picture keeps no drone truth. Moment 3: from here the operator's picture holds
only what reached the station. A fresh `autonomy-reviewer` reviews the engine commit, the two restated tests among it
(the controller's H-2 ruling).

**Lane:** main (`m2a-ui`), after Task 4. SYNC S9.

**Files:**
- Modify (engine): `crates/skein-engine/src/{sim.rs,frame.rs}` (the swap, its tests, the module comment and `:167`'s
  departure-5 note), `crates/skein-engine/tests/custody_quality.rs` ((c) restated); regenerated
  `web/src/ui/fixtures/alert-logs.json` and, where its ticks moved, `web/src/ui/alerts.test.ts` (Step 2).
- Create: `web/src/scene/contact.ts`, `docs/perf/m2a-ui/unheld-scan.md`, `docs/perf/m2a-ui/alerts.json`.
- Modify (web): `web/src/scene/{frameCache.ts,frameCache.test.ts,Symbols.tsx,holders.ts,viewLens.test.ts}`,
  `web/src/ui/{hudMath.ts,hudMath.test.ts,Hud.tsx,lists.ts,lists.test.ts,labels.ts}` (`labels.ts`: a comment),
  `web/src/worker/sim.worker.ts` (a comment), `web/e2e/smoke.spec.ts` and `web/e2e/readability.spec.ts` (re-pinned
  ticks only, Step 6), and the departure-5 comments the grep finds (Step 5): `web/src/scene/{Links.tsx,focus.ts}`,
  `web/src/transport/frame.ts`, `web/src/ui/{LabelLayer.tsx,trackSnapshot.ts,useSelectionQuery.ts}`.

**Interfaces:**
- Consumes: M1.5c's `Sim::custody_holders()` and `write_custody_links` (S9); `Sim::{station_fleet,
  picture_held_track, contact_ticks, write_contact}`; `FleetEntry::{held, contact}`; `LINK_MATCH_M`; Task 4's tables
  and `Frame` fields; `holders.ts` (`heldInto`, `holdersOf`, `holdingOf`, and M1.5c Task 8's `custodiansInto(out,
  tracks, count, links)`, which `Symbols.tsx` reads for the short rule); M1.5c Task 6's real-log fixture
  (`tools/fixtures/alert-logs.mjs`).
- Produces: `custody_holders` over the station's heard fleet; `FrameCache.{contact, contactCount, mesh}`;
  `ContactLayer`; `rowActivity(c, i)`, `rowSilent(c, i)`, `rowGroup(c, i)` (each over a `ContactLayer`),
  `contactOf(contact, id)`; `fleetCounts(contact)`.

- [ ] **Step 1: Write the failing engine tests**

Append to `sim.rs`'s tests (Task 4's cut world: drones 5 and 6 cut from 20 s to 50 s; import `CONTACT_STRIDE`,
`LINK_STRIDE` and `Contact` as the module's tests import their names):
```rust
    #[test]
    fn the_custody_links_are_the_stations_and_match_contacts_held_columns_on_every_tick() {
        let cut = LinkCut { nodes: vec![5, 6], from_s: 20.0, to_s: 50.0 };
        let mut sim = Sim::new(Arc::new(radio_crossing_bundle(vec![cut])), 1);
        let (mut links, mut contact) = (Vec::new(), Vec::new());
        let mut silent_holder_seen = false;
        for _ in 0..700 {
            sim.step();
            sim.write_custody_links(&mut links);
            sim.write_contact(&mut contact);
            // The rows CONTACT's held columns give (M2 §14: links only where contact is 0): heard, matched, kind 1 a handover.
            let expected: Vec<f32> = contact
                .chunks(CONTACT_STRIDE)
                .filter(|r| r[1] == 0.0 && r[3] >= 0.0 && r[5] != 0.0)
                .flat_map(|r| [r[0], r[3], r[4], if r[5] == 2.0 { 1.0 } else { 0.0 }])
                .collect();
            assert_eq!(links, expected, "tick {}", sim.tick());
            // The silent-links check (Review Focus 1): a silent drone whose last heartbeat held a slot is linked to nothing.
            // The premise after the loop makes this radio world silence such a custodian, so the check can fail.
            for (id, e) in sim.station_fleet() {
                if e.held.is_some() && e.contact(sim.tick(), sim.contact_ticks()) == Contact::Silent {
                    silent_holder_seen = true;
                    assert!(!links.chunks(LINK_STRIDE).any(|l| l[0] == *id as f32), "tick {}, drone {id}", sim.tick());
                }
            }
        }
        assert!(silent_holder_seen, "the cut world silences a custodian");
    }
```
and a second, `a_cut_custodians_track_goes_short_at_the_station_within_the_contact_time`: it first asserts that at least
one cut drone (5 or 6) holds a slot by `custody_holders` at tick 200, so the test cannot pass on nothing; then each
track a cut drone held at tick 200 gets a `CustodyShort` within `contact_ticks()` + 10 ticks of the drone's
`ContactLost`, unless heard drones hold all its slots by then (read them from `custody_holders` at that tick).

Run: `cargo test -p skein-engine custody`
Expected: FAIL: the first test, since `custody_holders` reads the drones' duties and a cut custodian keeps its link.

- [ ] **Step 2: Swap `custody_holders`' body (S9)**

Keep M1.5c's signature; replace the body:
```rust
    /// The custody holders the station knows (M2 spec §9; M1c departure 5 retired): each drone it hears whose last
    /// heartbeat's slot it matched to an operator track (`picture_held_track`), the entries CONTACT's held columns are
    /// written from, ascending by drone. One function feeds the LINK layer and the custody events (C2), so the map, the
    /// HUD, the lists and the alerts agree on every tick, and a silent drone is linked to nothing.
    pub(crate) fn custody_holders(&self) -> impl Iterator<Item = (NodeId, TrackId, bool)> + '_ {
        self.station_fleet().iter().filter_map(move |(&id, e)| {
            let track = self.picture_held_track(e)?;
            Some((id, track, e.held?.handover))
        })
    }
```
(`station_fleet()` is a `BTreeMap` by drone id, so the links stay ascending by drone, as the drones' loop wrote them.
The closure is `move`, as the landed body's is: it is returned, and borrows `self` (E0373 otherwise). `use
skein_autonomy::Duty;` at the top of `frame.rs` is then read by nothing outside the tests: drop it, and let a test that
needs it import it.) In `frame.rs`'s module comment, "The custody-link layer still reads the drones' own records (M1c
departure 5); M2 §9 draws Picture's custody links from the heartbeats instead, which the contact layer's held columns
carry." becomes "The custody-link layer is the station's (`Sim::custody_holders`): the drones it hears whose last
heartbeat's slot matched an operator track, as the contact layer's held columns carry them (M2 §9; M1c departure 5
retired)." In `write_operator_tracks`, the comment "(plan departure 5; identities converge in M2)" (`frame.rs:167`)
becomes "(identities converge in M2)": the slots stay the drones' own rule over the station's estimate, which is all
that note was about once the links are the station's.

**What a link promises now, and the two tests that read it otherwise** (the controller's H-2 ruling). A link was a
drone's current custody duty; it is now "the station heard this drone report holding this track in its last
heartbeat". Two landed tests read the link as the drone's duty and its current estimate, which up to a heartbeat (on
the radio, up to the contact time) after a report need not match: a drone that dropped its slot since would panic on
`brain.slot().expect(…)`, and the gap is measured against the wrong estimate. Both are restated against the heartbeat's
held slot, keeping every check they made.

`frame.rs`'s `custody_links_join_custodians_to_operator_tracks` (`:1285–1330` at `004a977`): its loop body over
`links.chunks(LINK_STRIDE)` becomes
```rust
            for l in links.chunks(LINK_STRIDE) {
                // A link is the station's (M2 §9; departure 5 retired): the drone's last heartbeat held a slot, and the
                // linked operator track lies within `LINK_MATCH_M` of the position that slot reported.
                let drone = l[0] as NodeId;
                let e = &s.station_fleet()[&drone];
                let held = e.held.expect("a link names a drone whose last heartbeat held a slot");
                assert_eq!(l[3] == 1.0, held.handover, "tick {}: drone {drone}'s link kind is its heartbeat's", s.tick());
                let id = TrackId {
                    origin: l[1] as u32,
                    seq: l[2] as u32,
                };
                let op = picture
                    .iter()
                    .find(|t| t.id == id)
                    .unwrap_or_else(|| panic!("{id:?} is an operator track"));
                // Nearness is not truth: a neighbouring vehicle's track can still be the nearest (`custody_quality`).
                let gap = (op.est.pos() - held.pos).norm();
                assert!(
                    gap <= LINK_MATCH_M,
                    "tick {}: drone {drone} links to {id:?}, {gap:.0} m from the slot its last heartbeat reported",
                    s.tick()
                );
                handovers += usize::from(l[3] == 1.0);
                seen_links += 1;
            }
```
and the two landed counts after the loop (`seen_links > 1000`, `handovers > 0`) stay. This world is on the ideal
channel, where no drone ever falls silent, so a count of links to silent drones here could not fail: the silent-links
check is Step 1's, on the radio cut world, whose premise (`silent_holder_seen`) makes it silence a custodian. If either
count now fails (a handover shorter than a heartbeat is never reported), stop and report: the restatement keeps the
checks, it never weakens one. Import `Contact` only where a test still reads it.

`tests/custody_quality.rs`'s (c) (`:209–237`, ignored; run with `--release -- --ignored`): wrong links are link-ticks
whose drone's last-heard held slot does not name the linked track (expected 0, the gate), and links to silent drones
are counted on their own (reported). Its loop becomes
```rust
        // (c) Custody links against the slot each linked drone's last heartbeat reported (the station's knowledge, M2 §9;
        // departure 5 retired), and against truth.
        sim.write_custody_links(&mut links);
        for l in links.chunks(LINK_STRIDE) {
            let e = sim.station_fleet().get(&(l[0] as NodeId)).expect("links name drones the station has heard");
            if e.contact(sim.tick(), sim.contact_ticks()) == Contact::Silent {
                q.silent_links += 1;
            }
            let id = TrackId {
                origin: l[1] as u32,
                seq: l[2] as u32,
            };
            let op = sim
                .operator_picture()
                .iter()
                .find(|t| t.id == id)
                .expect("links name operator tracks");
            q.link_ticks += 1;
            // Wrong: the linked track is not the one the drone's last-heard slot names (no slot, or beyond the match).
            let Some(held) = e.held.filter(|h| (op.est.pos() - h.pos).norm() <= LINK_MATCH_M) else {
                q.wrong_links += 1;
                continue;
            };
            let on = |p: Vec2| nearest_vehicle(&truth, p).expect("links need vehicles").0;
            let (reported, linked) = (on(held.pos), on(op.est.pos()));
            if linked != reported {
                q.neighbour_links += 1;
                if (truth[linked] - truth[reported]).norm() <= CLOSE_PAIR_M {
                    q.close_neighbour_links += 1;
                }
            }
        }
```
`Quality` gains `silent_links: u64`, summed and printed beside the others; the module doc's (c) and the printed lines
say "from the slot the drone's last heartbeat reported" for "from the custodian's own estimate", and "links to drones
the station does not hear: n" is printed (reported, not gated). Import `skein_autonomy::station::Contact`; drop an
import left unused.

M1.5c Task 1's fix round added `transition_events_agree_with_the_frame_layers_on_every_tick` (`649eb4f`): it reads the
LINK layer and the events, both `custody_holders`', so it agrees by construction after the swap. Its premise `seen`
needs, among others, a track-tick whose class a drone handing over decides (Crossing seed 5, every track high priority).
Under the station's links a handover shows only once a heartbeat reports it; if the swap leaves a premise unmet, stop and
report (another seed is the autonomy-reviewer's and the controller's call), never drop the premise.

Run: `cargo test --workspace && cargo clippy --workspace --all-targets -- -D warnings && bash tools/metrics/summaries.sh --check && python tools/check_boundary.py && bash tools/parity/parity.sh`, then
`cargo test --release -p skein-engine --test custody_quality -- --ignored --nocapture`.
Expected: PASS; nothing regenerated (links and events are outside the state; if a committed summary reads the LINK
layer and moves, stop and report); 9 cases `parity ok`; custody_quality's wrong links 0 on seeds 1–3, its silent links
printed (0 by construction). Put its (c) lines before and after the swap in the commit message.

Then M1.5c's real-log fixture, which the swap moves: Task 6's custody excerpt (Valley Watch seed 1, T008 to T010 from
2,450 to 3,315) and reopens excerpt (seed 2, T013), and Task 8's lost excerpt (Cut Off seed 1, T006 from 2,900 to its
drop at 3,299, through the cut) and likely-duplicate excerpts, carry `CustodyShort` and `CustodyMet`, which
`custody_holders` now times by the heartbeats. Run `bash tools/parity/parity.sh && node tools/fixtures/alert-logs.mjs
--check`; if it reports the file out of date, as a lag of up to a heartbeat should make it, regenerate it (`node
tools/fixtures/alert-logs.mjs`) and run `cd web && npm test -- alerts alertCount Symbols store` (`alertCount.test.ts`, M1.5c
Task 14, reads the same logs: the reopens excerpt's queue at 4,600 and 4,700, and nothing flagged at 2,500 and 2,600 on
the custody excerpt). Task 8's cases read only their drops
(T006's square, `lost:6:3299`, last measured at 2,999; the three duplicates' Info entries), which the swap cannot move:
if one moves, stop and report. Where a check fails only because a tick moved (a custody spell's key, the one-unheld
scene's `custody:10:2596` among them; the scene tick `at(CUSTODY, 2600)`; their comments), re-pin that tick to the
regenerated log, never the check. If a check's premise no longer holds (a custody spell of seed 1 now outlasts the 10 s
on-delay, or seed 2's from 4,514 no longer does), stop and report. Put the spells before and after in the commit message.
(The browser's one-unheld scene pins the same spell at `95fc05d`; Step 6 re-pins it by its own rule.)

Then M1.5c's opt-in alert count (`web/src/alertCount.test.ts`, landed with M1.5c Task 14 and its rounds, `0dc4e43` to
`2a7fbbd`), whose frame-event check reads the Node build's `custodyLinks()`:
`bash tools/parity/parity.sh && cd web && ALERTS=1 npx vitest run src/alertCount.test.ts` (about 22 min on a loaded
desktop; `ALERTS_SEEDS=n` runs fewer seeds and writes nothing). It steps every committed world over seeds 1 to 20 and
holds the custody worlds (`CUSTODY_WORLDS`) to ISA-18.2's lines: each world's mean at most 2 annunciated entries per
10 minutes, no 10-minute window of any run past 10; the patrol worlds are reported apart. Since M1.5c Task 14's fix
round (`e8da7be`) staleness waits the same 10 s on-delay as custody (`arise()`), which the swap does not touch: it moves
only `CustodyShort` and `CustodyMet`. Its frame-event check must pass on every tick (events and links share the
function), and its last test asserts the gate: if a custody world now fails ISA's lines, stop and report (the gate is
M1.5c's). Far Valleys stands in `CONTESTED_WORLDS`, reported apart and not gated (the controller's ruling, applied at the
merge step; Sync points, "The parallel lane"): put its figures before and after in the commit message too. The run
rewrites `docs/perf/m1-5/c-alerts.json`: copy that to `docs/perf/m2a-ui/alerts.json`,
restore the committed file (`git checkout docs/perf/m1-5/c-alerts.json`, which the committed-report test reads on every
`npm test`), and put the custody worlds' means and busiest windows, and Valley Watch seed 1's figures, before and after
in the commit message. If seed 1 now crosses C17's revisit trigger where M1.5c did not (the report's `revisit` flags; the
station's links lag a record by up to a heartbeat, so a short spell can grow), report it.

- [ ] **Step 3: Commit the engine**

```bash
git add crates/skein-engine/src/sim.rs crates/skein-engine/src/frame.rs crates/skein-engine/tests/custody_quality.rs docs/perf/m2a-ui/alerts.json web/src/ui/fixtures/alert-logs.json
git commit -m "feat(engine): the custody links and the custody alerts are the station's: custody_holders reads the heard fleet whose last heartbeat matched an operator track, as CONTACT's held columns carry it; the link tests restated against the heartbeat's slot; retires M1c departure 5"
```
(With `web/src/ui/alerts.test.ts` in the `git add` if Step 2 re-pinned a tick in it.)
Review: a fresh `autonomy-reviewer` (station knowledge only, the cut world, no digest moved, and that the two restated
tests check what a link now promises, the controller's H-2 ruling).

- [ ] **Step 4: Write the failing web tests**

Append to `viewLens.test.ts`: `poisoned()` gains CONTACT rows for drones 1–3 (station knowledge, valid
codes: `[1, 0, 3, 777, 1, 1, 0, 2, 0, 2, -1, -1, 0, 0, 3, 1, 3, -1, -1, 1, 3]`), `radioLinks` of sentinels
(`[1, 2, S[0], S[1], 3]`) and a `mesh` (`[2, 3, 1, 42, 2]`); then:
```ts
describe('Picture draws drones from the station alone (M2 §9, §10; departure 5 retired)', () => {
  const rowsOf = (c: FrameCache) => JSON.stringify(droneModel(c, [], 100, 10));
  const allCustody = (f: Frame) => ({ ...f, drones: f.drones.map((v, i) => (i % DRONE_STRIDE === DRONE.activity ? ACTIVITY_CODE.Custody : v)) });

  test('poisoned drone truth reaches no symbol state or list row; Picture keeps no drone layer', () => {
    const base = show('picture', null, null);
    const poisonedTruth = show('picture', null, null, undefined, allCustody);
    expect(base.c.droneCount).toBe(0);
    expect(rowsOf(poisonedTruth.c)).toEqual(rowsOf(base.c));
    expect([...poisonedTruth.c.contact.subarray(0, 21)]).toEqual([...base.c.contact.subarray(0, 21)]);
    // The symbol layer's state reads are CONTACT's: the drone layer, sentinel activity in one frame and custody in the
    // other, changes none of them (a reader of `c.drones`' activity would read 98765.25 in one and 3 in the other).
    const state = (c: FrameCache) => [0, 1, 2].map((i) => [rowActivity(c, i), rowSilent(c, i), rowGroup(c, i)]);
    expect(state(poisonedTruth.c)).toEqual(state(base.c));
  });

  test("each fleet row's state is its CONTACT row's; Truth keeps the drone layer for its ghosts (a positive control)", () => {
    const { c } = show('picture', null, null);
    expect([rowActivity(c, 0), rowActivity(c, 1), rowSilent(c, 2), rowGroup(c, 2)]).toEqual([3, 2, true, 3]);
    expect(show('truth', null, null).c.droneCount).toBe(3);
  });

  test('under View as the frame holds one heard row: the viewed drone, its own activity', () => {
    const { c } = show('view', result);
    expect([c.contactCount, ...c.contact.subarray(0, CONTACT_STRIDE)]).toEqual([1, result.view.id, 0, ACTIVITY_CODE[result.view.activity], -1, -1, 0, 0]);
    expect(c.droneCount).toBe(0);
  });
});
```
Append to `hudMath.test.ts`:
```ts
test("the fleet bar counts each drone the station has heard by its last-heard activity; a never-heard drone is in no segment (U11)", () => {
  const contact = new Float32Array([1, 0, 3, 7, 1, 1, 0, 2, 1, 4, -1, -1, 2, 2, 3, 0, 2, -1, -1, 0, 0]);
  expect(fleetCounts(contact)).toEqual({ custody: 1, handover: 1, search: 1, idle: 0 });
});
```
**"n inside" from heartbeats (U15, the roadmap's carry from M1.5d; OD43).** This task is where Picture's drone state
becomes the station's, so it pins the one figure M1.5d gave the drones' places, the drones inside each area, to the same
knowledge. The figure is `ui/areaFigures.ts`'s, one owner for an area's label and its Areas row: `stepAreaFiguresFrom`
counts the display frame's `fleet` (`dronesInside`), which in Picture and Truth is the station's FLEET layer, the drones'
heartbeat positions, a silent drone where the station holds it. `viewLens.test.ts`'s lists block ("the lists show only
what the lens knows") already reads the Areas rows through the owner (`lists()` steps `newAreaFigures()` with
`stepAreaFigures` over the display frame's fleet). It gains, beside its Picture tests:
```ts
  test("the drones inside an area are the station's: FLEET's heartbeat positions in Picture and Truth, never the drone layer's truth (U15; OD43)", () => {
    const areasOf = (lens: Lens, edit?: (f: Frame) => Frame) => JSON.stringify(lists(lens, null, lens, edit)[2]);
    // The drone layer's true positions moved into the areas' middle: Truth holds that layer, and no figure follows it.
    const truthInside = (f: Frame): Frame => ({ ...f, drones: f.drones.map((v, i) => (i % DRONE_STRIDE === DRONE.e || i % DRONE_STRIDE === DRONE.n ? AREA_MIDDLE : v)) });
    for (const lens of ['picture', 'truth'] as const) expect(areasOf(lens, truthInside)).toBe(areasOf(lens));
    // The positive control: FLEET's rows moved there, the figure moves (`Scenario P1 3 inside`).
    const heardInside = (f: Frame): Frame => ({ ...f, fleet: f.fleet.map((v, i) => (i % FLEET_STRIDE === FLEET.e || i % FLEET_STRIDE === FLEET.n ? AREA_MIDDLE : v)) });
    for (const lens of ['picture', 'truth'] as const) expect(areasOf(lens, heardInside)).toMatch(/Scenario P1 3 inside/);
  });
```
(`AREA_MIDDLE` a coordinate inside every test area of the block, 600, where its `storeFrame` already stands the
station's fleet "inside every test area"; the rows read `name status aside`; import `DRONE`, `DRONE_STRIDE`, `FLEET` and
`FLEET_STRIDE` where the file lacks them.)
It passes at `bced299` already and must after Step 5: a pin, not a red test, which kills a figure read from the drone
layer. Under View as the frame's fleet is the viewed drone alone, and the block's View-as test keeps `Drone copy P1 1
inside` as OD43 rules: counting the drone's teammates needs a drone-side record of the heartbeats it hears, which the
landed engine does not keep (U15), a ruling for the controller; nothing here changes it.

Run: `cd web && npm test -- viewLens hudMath`
Expected: FAIL: the contact rows and the new `fleetCounts` are missing (the area-figure pin passes).

- [ ] **Step 5: Implement the display frame**

The worker keeps `links: s.custodyLinks()` (now the station's, Step 2); its comment says so.

Create `web/src/scene/contact.ts`:
```ts
import { CONTACT, CONTACT_CODE, CONTACT_STRIDE } from '../transport/frame';

/*
 * The station's knowledge of each drone the display frame holds: CONTACT, one row per fleet row (M2 §9; departure 5
 * retired). The map, labels, lists and HUD read a drone's state here in Picture and Truth. Under View as the frame holds
 * one heard row for the viewed drone, its own activity (`updateViewFrame`). Custody and holding are not read here: they
 * are the one holder rule's (`holders.ts`), over the frame's links. This module imports nothing from `frameCache.ts`,
 * which imports it.
 */

/** A frame's CONTACT rows and how many it holds: the display frame's (`FrameCache`), or the landed frame's. */
export interface ContactLayer {
  contact: Float32Array;
  contactCount: number;
}

/** Fleet row `i`'s activity code as last heard (`ACTIVITY_CODE`); 0, idle, for a row the frame has no CONTACT for. */
export function rowActivity(c: ContactLayer, i: number): number {
  return i < c.contactCount ? c.contact[i * CONTACT_STRIDE + CONTACT.activity] : 0;
}

/** Whether the station does not hear fleet row `i`'s drone, by its contact rule. */
export function rowSilent(c: ContactLayer, i: number): boolean {
  return i < c.contactCount && c.contact[i * CONTACT_STRIDE + CONTACT.contact] === CONTACT_CODE.silent;
}

/** Fleet row `i`'s display group while silent (its lowest member's id); 0 while heard. */
export function rowGroup(c: ContactLayer, i: number): number {
  return i < c.contactCount ? c.contact[i * CONTACT_STRIDE + CONTACT.group] : 0;
}

/** Drone `id`'s contact in a CONTACT layer (ascending by id): heard, silent, or never heard (no row). */
export function contactOf(contact: Float32Array, id: number): 'heard' | 'silent' | 'never' {
  for (let o = 0; o + CONTACT_STRIDE <= contact.length; o += CONTACT_STRIDE) {
    if (contact[o + CONTACT.id] !== id) continue;
    return contact[o + CONTACT.contact] === CONTACT_CODE.silent ? 'silent' : 'heard';
  }
  return 'never';
}
```
`frameCache.ts`, `newFrameCache()` gains:
```ts
    /** The station's knowledge of each fleet row (CONTACT, in `fleet`'s order), the newer frame's codes; under View as one heard row. */
    contact: new Float32Array(MAX_DRONES * CONTACT_STRIDE),
    contactCount: 0,
    /** The mesh row (MESH), the newer frame's; zeros under View as. */
    mesh: new Float32Array(MESH_STRIDE),
```
`updateFrameCache` adds, after the fleet:
```ts
  // Codes, the newer frame's, never blended: CONTACT has a row per FLEET row of the same frame, in the same order.
  c.contactCount = Math.min(c.fleetCount, Math.floor(curr.contact.length / CONTACT_STRIDE));
  c.contact.set(curr.contact.subarray(0, c.contactCount * CONTACT_STRIDE));
  if (curr.mesh.length === MESH_STRIDE) c.mesh.set(curr.mesh);
```
`updateViewFrame` stops writing the drone layer (its activity is now the contact row's): its `c.drones`
writes and `c.droneCount = v.id` go, `c.droneCount = 0` stays, and it adds:
```ts
  // The viewed drone knows itself: one heard row, its own activity, no slot the station matched. Element by element: this
  // runs every frame, and allocates nothing.
  c.contactCount = v.fleetCount;
  c.contact[CONTACT.id] = v.id;
  c.contact[CONTACT.contact] = CONTACT_CODE.heard;
  c.contact[CONTACT.activity] = v.activity;
  c.contact[CONTACT.heldOrigin] = -1;
  c.contact[CONTACT.heldSeq] = -1;
  c.contact[CONTACT.heldKind] = HELD_KIND.none;
  c.contact[CONTACT.group] = 0;
  c.mesh.fill(0);
```
(The View-as frame's `fleetCount` stays as `updateViewFrame` copies it from the view layers, `v.fleetCount`, 0 until
the viewed drone's answer lands: M1.5d's
`figuresReady` and the lists' `frameGivesRows`/`frameGivesLanding` (`ListPanel.tsx:120`, `:129`) read it to hold the
Tracks and Drones rows and the area figures until that answer, so the contact row follows it and no readiness changes.)
`displayFrame`: Picture zeros `c.droneCount` with `c.vehicleCount` (`if (s.lens !== 'truth') { c.vehicleCount = 0; c.droneCount = 0; }`);
the doc comment's lens list says Picture holds the station's fleet, contact, mesh, tracks and links, and
no truth; Truth adds the vehicles and the drone layer.

`Symbols.tsx`: `activityOf` and `droneCellOf` go. The fleet loop reads
`const activity = rowActivity(c, i);`; the selected drone's redraw uses
`droneCell(droneState(rowActivity(c, row)))`. The comments naming departure 5 say the state is the
station's (CONTACT). `lists.ts`'s `droneModel` reads `droneState(rowActivity(c, i))`, and its comment ("Its activity is
drone state (plan departure 5)") says the station's last-heard activity, as `labels.ts`'s `droneLabel` comment ("The
activity code is drone state, not station knowledge (plan departure 5)") does. `holders.ts`'s header: "The links are drone
state in every lens (plan departure 5); under View as, the claims the viewed drone knows." becomes "In Picture and
Truth the links are the station's (`Sim::custody_holders`: the drones it hears, by their last heartbeat); under View
as, the claims the viewed drone knows." `hudMath.ts`:
```ts
/** The fleet bar's counts from the station's knowledge (U11): each drone it has heard, by its last-heard activity. */
export function fleetCounts(contact: Float32Array): FleetCounts {
  const c: FleetCounts = { custody: 0, handover: 0, search: 0, idle: 0 };
  for (let o = 0; o + CONTACT_STRIDE <= contact.length; o += CONTACT_STRIDE) c[droneState(contact[o + CONTACT.activity])]++;
  return c;
}
```
and `Hud.tsx`'s `readFigures` (`:62` at `bced299`) passes `c.contact` where it spreads `fleetCounts(c.drones)` (`:74`;
`c` is the engine frame `curr`, whose CONTACT array is exactly its rows); its comment (`:69`, "The custody links and the
drones' activity codes are drone state (plan departure 5)") says the links and counts are the station's.

**Every departure-5 comment.** Run `git grep -n "departure 5" -- web crates` and reword each hit to what is now true;
none may survive. At `bced299` (M1.5d merged) the grep finds, besides the ones above (`Symbols.tsx:71`, `lists.ts:265`,
`labels.ts:151`, `holders.ts:8`, `Hud.tsx:69`, `hudMath.ts:22,193`, `frame.rs:7,167,231`): `scene/Links.tsx:48`,
`scene/focus.ts:26`, `scene/frameCache.ts:49`, `transport/frame.ts:46`, `ui/LabelLayer.tsx:433,447` (the drone branch),
`ui/trackSnapshot.ts:36` and `ui/useSelectionQuery.ts:10`. Each says the links or the activity code are "drone state in
every lens"; each becomes "the station's in Picture and Truth (`Sim::custody_holders`, CONTACT's activity); under View as,
the viewed drone's own". Follow the grep, not the numbers.

Run: `cd web && npm run lint && npm run typecheck && npm test && git grep -n "departure 5" -- web crates`
Expected: PASS once the unit tests that pinned drone-record activity are re-pointed at CONTACT rows; the grep finds
nothing.

- [ ] **Step 6: Re-pin the scenes the station's knowledge moved**

The station hears a heartbeat at most a second old, so a custody change reaches Picture up to a second later than the
drone's record did, and a handover shorter than a heartbeat may never show. Keep-station already makes these states
rare (`docs/perf/m2a/unheld-scan.md`: on Valley Watch seed 1, an unheld track at 5 of 1,200 sampled ticks and a
handover at 38; the readability unheld scene's spell is 2,596–2,604), so the station's lag can shift a spell or close
it. Run `cd web && npm run build && npm run smoke`. For each failing scene whose check is about a figure (the unheld
and handover scenes at ticks 310 and 2,600, the HUD counts, the lists' rows):
- re-run `unheld-scan.md`'s pass 1 on the built app, its page and rule unchanged, over the station's links (pass 1 read
  `TRACK_STRIDE` 13 when it was written; the stride is 14 since M1.5b's station numbers, so read it from `frame.ts`);
- re-pin the scene to the first sampled tick where its condition holds, changing only the tick and its comment ("re-pinned
  for the station's links, U6; `docs/perf/m2a-ui/unheld-scan.md`"), never the check;
- record the new spells in `docs/perf/m2a-ui/unheld-scan.md`, in the old file's shape (results, how it was made).

`readability.spec.ts`'s one-unheld scene pins the same spell as the smoke test's unheld scene: `ONE_UNHELD_TICK = 2600`
(`:76` at `bced299`, its comment citing `docs/perf/m2a/unheld-scan.json`), T1.22 unheld from 2,596 to 2,604, and its last
check expects exactly that track (`expect(pinned!.track).toBe('T1.22')`). Since M1.5d the same constant also places the
MIL-STD-1472H block's held-against-hollow track reading (`:1483`, `heldHollow.*.tracks`, reported), which needs held and
unheld tracks at that tick, as exactly one unheld track gives.
If the re-run moves or closes that spell, re-pin the two scenes together, to the first sampled tick where exactly one
track is unheld (the readability scene's condition, which meets the smoke scene's too), changing only the smoke scene's
tick, `ONE_UNHELD_TICK`, the track the readability check expects (the one unheld there, from `unheld-scan.md`) and the
comments that cite the spell (`readability.spec.ts`'s at the constant and at the scene; "re-pinned for the station's
links, U6; `docs/perf/m2a-ui/unheld-scan.md`"), never the checks. It is not one of OD26's fixed scenes (below); Step 8
runs it. If no sampled tick of seed 1 shows the condition under the station's links (for these two scenes: no tick with
exactly one unheld track), stop and report to the owner: a scene moves to another seed or a weaker check only with the
owner. A test that fails on anything but a figure is a bug: stop and report.

**OD26's fixed scenes are never re-pinned.** The scenes at T+01:00 (tick 600) and T+05:10 (tick 3,100) that `cb58c90`
pinned ("Held 11", "11/12 held · 1 untracked"), and M1.5c Task 14's queue at T+05:10 (`c-alerts.json`'s `queueAt0510`,
which M1.5c's North-star check and release note quote: `{ world: 'valley-watch', seed: 1, tick: 3100, clock: 'T+05:10',
counted: 0, worst: null, nothingFlagged: true, active: [] }` at `d1c2893`: T010's stale spells of 6.0 s and 1.2 s are
void since `e8da7be`, each over inside the 10 s on-delay), are the owner's reference ticks: the rule above does not apply to them. Re-measure
each under the station's links; if one moves, stop and report to the owner. The M2a release note quotes the T+05:10 queue from `docs/perf/m2a-ui/alerts.json` (Step 2), as measured. (Picture
at those ticks still shows nothing in trouble, OD26's "all held"; the contested trouble is Task 13's.)

- [ ] **Step 7: The probe and the panels**

`probe/probe.ts` (lines reading `store().curr!.links`), `DronePanel.tsx`'s `heldName(s.curr.links, …)`, the track card,
M1.5c Task 6's Tracks list (its Needs attention reads the custody entries, whose events Step 2 made the station's) and
M1.5c Task 8's `custodiansInto` (the symbol layer's short rule, over the display frame's links) need no change:
`curr.links` is now the station's, read through `holders.ts`.

- [ ] **Step 8: Run everything**

Run: `cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke && READABILITY=1 npx playwright test --grep "@readability the reference scenes" --workers=1`,
and, if Step 6 moved `ONE_UNHELD_TICK`, `READABILITY=1 npx playwright test --grep "@readability MIL-STD-1472H" --workers=1`
(its held-against-hollow reading moves with the constant).
Expected: PASS; the reference scenes keep overlaps, close pairs, hidden alerts and labels `outside` and `underChrome` at 0,
`fewestFriendlyPx` ≥ 40.

- [ ] **Step 9: Commit the web**

```bash
git add web/src/scene/contact.ts web/src/scene/frameCache.ts web/src/scene/frameCache.test.ts web/src/scene/Symbols.tsx web/src/scene/holders.ts web/src/scene/Links.tsx web/src/scene/focus.ts web/src/scene/viewLens.test.ts web/src/transport/frame.ts web/src/ui/hudMath.ts web/src/ui/hudMath.test.ts web/src/ui/Hud.tsx web/src/ui/lists.ts web/src/ui/lists.test.ts web/src/ui/labels.ts web/src/ui/LabelLayer.tsx web/src/ui/trackSnapshot.ts web/src/ui/useSelectionQuery.ts web/src/worker/sim.worker.ts web/e2e/smoke.spec.ts web/e2e/readability.spec.ts docs/perf/m2a-ui/unheld-scan.md
git commit -m "feat(web): Picture draws drones from the station's heartbeats: activity from the last heartbeat, links as the station knows them, no drone truth in the picture; retires M1c departure 5"
```
(Stage any further file the departure-5 grep found on M1.5c's merged tree, by name, with them.)

---

### Task 6: Silent drones on the map: the tone, the badge, `LAST 0:42`

M2 §9's drone-contact row as OD22 and the M1.5c age ruling amend it (U3): a silent drone is held where
the station last placed it (the engine's FLEET), keeps friendly blue at a ×0.78 tone, carries the NE
no-contact badge in the attention ink, and its label's line 2 reads `LAST 0:42` in the attention ink (S6). The
slot map's three reserved M2a drone conditions go live (S5). All of it follows `frameCache.lens`: under View as the
frame holds one heard row, so nothing is drawn silent (Global Constraints, Lenses).

**Lane:** main (`m2a-ui`), after Task 5. SYNC S5, S6.

**Files:**
- Modify: `web/src/scene/{palette.ts,palette.test.ts,symbolGeometry.ts,symbolGeometry.test.ts,slotMaps.ts,
  slotMaps.test.ts,Symbols.tsx,Symbols.test.ts,marks.ts}`, `web/src/ui/{labels.ts,labels.test.ts,LabelLayer.tsx,
  LabelLayer.test.ts,SymbolGlyph.tsx,app.css}`, `web/src/readability.test.ts`, `web/src/fontCoverage.test.ts` (a Mono use counted),
  `web/e2e/readability.spec.ts` (the slot-map sprite count, S5).

**Interfaces:**
- Consumes: `rowSilent`, `rowActivity`, `rowGroup` (Task 5); M1.5c's (S5) `BADGE_NE`, `BADGE_PX`, `LINE_PX.badge`,
  `drone(state)` (the arch, the NW handover badge), `SLOT_MAPS`, `slotBox`; M1.5c's (S6) `ageClock`,
  `altitudeAmplifier`.
- Produces: `COLORS.friendlySilent`, `SILENT_TONE`; `droneCell(state, silent?)`; cells
  `drone-<state>-silent` (appended after `lost`); `DRONE_SILENT`, `DRONE_GROUPED` (a drone mark's `b`); a drone mark's
  `num` is its heartbeat age, s; `TEXT_DRONE_FLAGS` (`LabelLayer.tsx`); `LAST_WORD`; `droneLabel(id, activity, agl, tier, silentS?, grouped?)`;
  `badgeText(custody, searching, idle?, out?)`; the glyph ink `friendly-silent`.

- [ ] **Step 1: Write the failing tests**

`palette.test.ts`:
```ts
test('the silent tone is the friendly hue at ×0.78 in linear light (OD22, U3)', () => {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const srgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  // `parseHex` returns channels in [0, 1] as `{ r, g, b }` (`ui/contrast.ts`).
  const { r, g, b } = parseHex(COLORS.friendly);
  const hex = [r, g, b].map((c) => Math.round(srgb(lin(c) * SILENT_TONE) * 255).toString(16).padStart(2, '0'));
  expect(COLORS.friendlySilent).toBe(`#${hex.join('')}`);
  expect(COLORS.friendlySilent).toBe('#4492e5');
});
```
(import `parseHex` from `../ui/contrast`; recomputed: `#4da3ff` at ×0.78 in linear light is 0x44, 0x92, 0xe5.)
`labels.test.ts`:
```ts
describe('a silent drone says how long since the station heard it (M2 §9, OD22; upper case, S6)', () => {
  test('`LAST 0:42` in the attention ink at the alert priority; with its height at the near tier', () => {
    expect(LAST_WORD).toBe('LAST');
    expect(droneLabel(37, ACTIVITY_CODE.Custody, 251, 'near', 42.9)).toEqual({ line1: 'D37', mono: true, line2: 'LAST 0:42 · 250 M AGL', tone: 'attention', priority: PRIORITY.alert });
    expect(droneLabel(37, ACTIVITY_CODE.Search, 251, 'mid', 42.9)?.line2).toBe('LAST 0:42');
    expect(droneLabel(37, ACTIVITY_CODE.Search, 251, 'mid', 725)?.line2).toBe('LAST 12:05');
  });

  test("a grouped drone leaves the middle tier to its group's label; every drone is badged at the far tier, the silent counted out", () => {
    expect(droneLabel(37, ACTIVITY_CODE.Custody, 251, 'mid', 42.9, true)).toBeNull();
    expect(droneLabel(37, ACTIVITY_CODE.Custody, 251, 'far', 42.9)).toBeNull();
    expect(badgeText(4, 2, 0, 3)).toBe('4 CUSTODY · 2 SEARCHING · 3 OUT');
  });
});
```
`slotMaps.test.ts` (S5): the "reserved" test's last line becomes the live expectation, and the badge branch admits a
badge drawn in the mark channel:
```ts
    const drone = SLOT_MAPS.find((m) => m.symbol === 'drone')!.conditions;
    expect(drone.find((c) => c.name === 'no contact')).toMatchObject({ slot: 'ne', value: 'broken ring', since: 'M2a', cell: droneCell('search', true), base: droneCell('search') });
    expect(drone.filter((c) => c.since === 'M2a').map((c) => c.name).sort()).toEqual(['last heard', 'no contact', 'silent']);
```
with its `live` predicate reading `c.since === 'M1' || c.since === 'M1.5' || c.since === 'M2a'`. In "each live
condition changes its symbol inside its own slot", the attention-equality expectation moves inside the fill, frame and
outer branches, and the `nw`/`ne` branch reads:
```ts
        } else if (key(x.shapes) === key(b.shapes)) {
          // A badge in the mark channel (M2a's no contact, in the attention ink): the frame untouched, its strokes inside the slot.
          const marks = x.attention.filter((s) => !b.attention.some((t) => key(t) === key(s)));
          expect(marks.length > 0 && marks.every((s) => s.points.every((p) => inside(box, p))), what).toBe(true);
        } else {
          // A badge in the frame's ink, or the outer frame: shapes added, all inside the slot, none taken away, the mark untouched.
          expect(key(x.attention) === key(b.attention), what).toBe(true);
          // (the existing added/removed expectations, unchanged)
        }
```
M1.5c Task 4's two pins of the atlas conditions drawn now learn the new one (S5; M1.5c's Task 4 ruling expects M2a to add
this row): `slotMaps.test.ts`'s list gains `['drone: no contact', 'ne', 'drone-search-silent',
'drone-search']` after `drone: handing over`, its "Seven against a base" becomes eight, and `readability.spec.ts`'s "the slot
maps as drawn" expects `toHaveLength(8)`, its comment naming the drone's no contact.
`symbolGeometry.test.ts` (`BADGE_NE`, `BADGE_PX`, `BOX_PX` are M1.5c's):
```ts
test('each drone state has a silent cell: the same frame, fill and NW badge, the no-contact badge (one broken ring) in the mark channel at the NE anchor, inside the cell', () => {
  for (const state of ['search', 'custody', 'handover', 'idle'] as const) {
    const [heard, silent] = [SYMBOLS[droneCell(state)], SYMBOLS[droneCell(state, true)]];
    expect(silent.shapes).toEqual(heard.shapes);
    // One open arc: a ring with a gap, never a slash, a chord or a second stroke (M1.5c's content-boundary rule).
    expect(silent.attention.length).toBe(1);
    const [ring] = silent.attention;
    expect(ring.closed).toBe(false);
    expect(ring.points.length).toBeGreaterThan(3);
    const r = (BADGE_PX - LINE_PX.badge) / 2;
    expect(ring.points.every((p) => Math.abs(Math.hypot(p[0] - BADGE_NE[0], p[1] - BADGE_NE[1]) - r) < 1e-6)).toBe(true);
    // The gap is about 60 degrees, centered on the upper right (screen y down: -45 degrees), and no point lies inside it.
    const ang = (p: Point) => (Math.atan2(p[1] - BADGE_NE[1], p[0] - BADGE_NE[0]) * 180) / Math.PI;
    expect(ring.points.some((p) => ang(p) > -75 + 1e-6 && ang(p) < -15 - 1e-6)).toBe(false);
    const [a0, a1] = [ang(ring.points[0]), ang(ring.points[ring.points.length - 1])];
    expect(Math.abs(a0 - -15)).toBeLessThan(1e-6);
    expect(Math.abs(a1 - -75)).toBeLessThan(1e-6);
    const xs = silent.attention.flatMap((s) => s.points.map((p) => p[0]));
    const ys = silent.attention.flatMap((s) => s.points.map((p) => p[1]));
    // The ink box, its stroke included, is the badge's (the 7.5 degree steps hit every axis, so its box is the full ring's: BADGE_PX − the stroke across).
    expect(Math.max(...xs) - Math.min(...xs) + LINE_PX.badge).toBeCloseTo(BADGE_PX, 1);
    expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(BADGE_NE[0], 1);
    expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(BADGE_NE[1], 1);
    const e = EXTENTS.subarray(droneCell(state, true) * 4, droneCell(state, true) * 4 + 4);
    expect([...e].every((v) => Math.abs(v) <= BOX_PX / 2)).toBe(true);
  }
});
```
and the width-role test (S5, as M1.5c Task 3 rewrites it) learns the silent cells: a silent handover keeps its NW badge
at `badge` (`spec.name.startsWith('drone-handover') && i > 0`, for M1.5c's `spec.name === 'drone-handover' && i > 0`), and
its attention loop reads
`for (const s of spec.attention) expect(s.width, \`${spec.name} attention\`).toBe(spec.name.endsWith('-silent') ? LINE_PX.badge : LINE_PX.symbolStroke);`
(the no-contact badge is a badge stroke in the mark channel; the triangle stays `symbolStroke`). M1.5c Task 3's atlas
test counts the open strokes, `2 * (4 + 2)` (the four arches and the handover badge's two half-arrows, each in the frame's
pass and the halo's): the silent cells add four arches, two half-arrows and four rings, a ring being an attention mark,
stroked in the halo's pass and its own, so it expects `2 * (4 + 2 + 4 + 2 + 4)`, its comment naming them.
`readability.test.ts` (M2 §9: the automated check):
```ts
test('no two drone states share a stroke or modifier (M2 §9; main §9 validation)', () => {
  const sig = (s: SymbolSpec) => JSON.stringify([s.shapes.map((x) => [x.fill, x.dashed, x.width, x.points.length]), s.attention.map((x) => [x.fill, x.width, x.points.length])]);
  const drones = SYMBOLS.filter((s) => s.name.startsWith('drone-') && s.name !== 'drone-ghost');
  expect(new Set(drones.map(sig)).size).toBe(drones.length);
  // The silent tone draws a symbol at 3:1 or more on lit terrain, as the friendly ink does (rule 2): 3.16:1.
  expect(contrast(parseHex(COLORS.friendlySilent), parseHex(COLORS.terrainLit))).toBeGreaterThanOrEqual(3);
});
```
(`contrast` takes two `Rgb`s, as `readability.test.ts:443`'s call does at `478fd83`; `parseHex` and `contrast` are already
imported there.)
`Symbols.test.ts`: a frame cache with two fleet rows, drone 1 heard holding and drone 2 silent holding
(group 2, its fleet age 42): `writeSymbols` puts drone 1 in `droneCell('custody')` tinted friendly with
`b` 0, drone 2 in `droneCell('custody', true)` tinted `friendlySilent` with `b` `DRONE_SILENT` and `num`
42; a second silent row in group 2 sets both rows' `b` to `DRONE_SILENT | DRONE_GROUPED`.

Run: `cd web && npm test -- palette labels symbolGeometry slotMaps readability Symbols`
Expected: FAIL: the token, cells, slot-map conditions and label arguments are missing.

- [ ] **Step 2: Implement**

`palette.ts`, in `COLORS` after `friendly`:
```ts
  /** A friendly drone the station does not hear (OD22, U3): the friendly hue at a ×0.78 tone in linear light. A tone, not a code: the no-contact badge and `LAST 0:42` say it. */
  friendlySilent: '#4492e5',
```
and `export const SILENT_TONE = 0.78;`. `app.css`'s `:root`: `--friendly-silent: #4492e5;`, and
`.glyph.friendly-silent { color: var(--friendly-silent); }` beside `.glyph.friendly`.

`symbolGeometry.ts`, after M1.5c's `handoverBadge` (S5: `BADGE_NE`, `BADGE_PX` and `LINE_PX.badge` are M1.5c's; this
task defines none of them):
```ts
/**
 * The no-contact badge (design §4.5, the NE comms slot; F17): a broken ring, one open arc of `BADGE_PX` across with a gap
 * of 60 degrees at the upper right, drawn in the mark channel, so the attention ink. No slash: a slash across a symbol
 * echoes the damaged marker, which the content boundary bans, and M1.5c's tests reject it.
 */
function noContactBadge(): Shape[] {
  const [cx, cy] = BADGE_NE;
  const r = (BADGE_PX - LINE_PX.badge) / 2;
  // Screen angles, y down: the gap runs from -75 to -15 degrees (centered on -45, the upper right); the arc is the other 300.
  const from = (-15 * Math.PI) / 180;
  const sweep = (300 * Math.PI) / 180;
  const arc = Array.from({ length: 41 }, (_, k): Point => [cx + r * Math.cos(from + (sweep * k) / 40), cy + r * Math.sin(from + (sweep * k) / 40)]);
  return [shape(arc, { closed: false, width: LINE_PX.badge })];
}
```
M1.5c's `drone(state)` gains `silent = false`: the name gains `-silent` and `attention` is `noContactBadge()` when
silent; the arch, its fill, idle's dot and handover's NW badge are unchanged, and `sidc` stays `SIDC.drone`. The four
silent cells are **appended** to `SYMBOLS` after `lost` (S5: no existing cell index moves, `trackCell`'s arithmetic
included):
```ts
  ...(['search', 'custody', 'handover', 'idle'] as const).map((s) => drone(s, true)),
```
and:
```ts
const SILENT_CELLS: Record<DroneState, number> = {
  search: cellOf('drone-search-silent'),
  custody: cellOf('drone-custody-silent'),
  handover: cellOf('drone-handover-silent'),
  idle: cellOf('drone-idle-silent'),
};

/** The atlas cell of a drone in state `state`, silent with the no-contact badge. */
export function droneCell(state: DroneState, silent = false): number {
  return (silent ? SILENT_CELLS : DRONE_CELLS)[state];
}
```
The badge's ink box is `BADGE_PX`, as the NW handover badge's, so `slotBox('ne', …)` holds it with its halo as it
holds M1.5c's.

`slotMaps.ts` (S5), the drone's map: `no contact` becomes
`...live('M2a', 'atlas', droneCell('search', true), droneCell('search'))`, `silent` becomes `...live('M2a', 'tint')` and
`last heard` (`LAST 0:42`) `...live('M2a', 'label')`; the header comment's "(S5: M2a moves "no contact" live)" says it
is live. `degraded`, `deaf` and `jammed` (M2b), `climbed` (M2c) and `relay` (M2e) stay reserved, as M1.5c's map
reserves them.

`marks.ts`:
```ts
/** A drone mark's `b`: the station does not hear it; and it is in a display group of two or more (its label yields to the group's). */
export const DRONE_SILENT = 1;
export const DRONE_GROUPED = 2;
```
and the `num` doc adds "a drone's heartbeat age, s (`LAST 0:42`)".

`Symbols.tsx`: the scratch gains `silent: new THREE.Color(COLORS.friendlySilent)` and
`groupSize: new Uint16Array(MAX_DRONES + 1)`. Before the fleet loop, count each group's silent rows
(`s.groupSize.fill(0)`; for each row, `if (rowSilent(c, i)) s.groupSize[rowGroup(c, i)]++`). (Task 7 replaces this count
with the display frame's groups and its one predicate, `labeledGroup(c, c.rowGroupIndex[i])`, and drops the scratch
array.) In the loop:
```ts
    const silent = rowSilent(c, i);
    const grouped = silent && s.groupSize[rowGroup(c, i)] >= 2;
    const cell = droneCell(droneState(activity), silent);
    const flags = (silent ? DRONE_SILENT : 0) | (grouped ? DRONE_GROUPED : 0);
    w.put(c.fleet[o + FLEET.e], c.fleet[o + FLEET.u], -c.fleet[o + FLEET.n], cell, silent ? s.silent : s.friendly, alpha, MARK.drone, id, flags, activity, c.fleetAgl[i], c.fleet[o + FLEET.age]);
```
and the selected drone's redraw uses the same cell and tint. (`put`'s arguments at `478fd83` are `x, y, z, cell, color,
alpha, kind, a, b, state, value, num`, as here: M1.5c Task 8's lost-mark writer, `s.putLost`, and Task 11's untracked
ghosts call it in that order, the ghosts' flags in `state`, while a drone's `state` keeps its activity, so its flags take
`b`.) The silent cells add no three.js object or tag: they draw through `Symbols`' one instanced mesh
(`<primitive object={res.mesh} />`), and the silent tint is a `THREE.Color` on the scratch, as the friendly one is
(Global Constraints, "The scene's own canvas").

`labels.ts` (S6: `ageClock` and `altitudeAmplifier` are M1.5c's, here already):
```ts
/** Line 2's word for a silent drone's age: a map amplifier, so upper case (2525D §5.3.6; M1.5c's C14). */
export const LAST_WORD = 'LAST';
```
`droneLabel` gains `silentS: number | null = null, grouped = false`, and before its heard branches:
```ts
  if (silentS !== null) {
    // Out of contact (M2 §9, OD22): `LAST 0:42`, the attention ink, the alert priority. In a group, the middle tier leaves it
    // to the group's label (U4); at the far tier every drone is badged.
    if (tier === 'far' || (tier === 'mid' && grouped)) return null;
    const last = `${LAST_WORD} ${ageClock(silentS)}`;
    return { line1, mono: true, line2: tier === 'near' ? `${last} · ${altitudeAmplifier(aglM)}` : last, tone: 'attention', priority: PRIORITY.alert };
  }
```
The silent branch is a new Mono use (`mono: true`), so `fontCoverage.test.ts`'s per-file count of Mono uses for
`ui/labels.ts` grows by one (10 at `bced299`, M1.5d's grid figures among them), its comment naming a silent drone's label
among the first lines; its line 1 is the drone's `D12` form, already in that test's Mono list.

`badgeText` gains `out = 0` (`if (out > 0) parts.push(`${out} OUT`)`). `LabelLayer.tsx`'s drone branch reads
`const flags = m.b[k]` and `const silentS = (flags & DRONE_SILENT) !== 0 ? m.num[k] : null`, passes
`silentS` and `(flags & DRONE_GROUPED) !== 0` to `droneLabel`, puts the flags in its text key (so a drone
that falls silent between figure refreshes is not shown its heard text), and counts a badged silent drone
in a new `st.out[cell]` beside the landed `st.custody`, `st.search` and `st.idle` buckets, instead of its activity's
count; the badge's text passes it. (The drone branch is `LabelLayer.tsx:432–465` at `bced299`, its key
`key + TEXT_TIER[textTier] + (selected || namedDrone ? TEXT_SELECTED : 0)`; the text-key constants stand at `:69–84`:
`TEXT_TIER` 1e8 to 3e8, `TEXT_SELECTED` 5e8, a track's `TEXT_TRACK_STATE` 6e8 and a ghost's `TEXT_UNTRACKED` 1e8.) The
flags go in the text key times a constant above every identity, tier and selection term, as M1.5c Task 11's
`TEXT_UNTRACKED` does for a ghost, never added bare (drone 5 silent, `key + 1`, would read drone 6's heard text):
```ts
/**
 * A drone text's flags in its cache key (`DRONE_SILENT | DRONE_GROUPED`, 0 to 3), times this: above the id (≤ `MAX_DRONES`)
 * plus a tier and the selection (at most 3e8 + 5e8), so the largest key, 3 × 1e9 + 8e8 + 512 ≈ 3.8e9, stays under
 * `KEY_SPAN` (1e10): no two drones or flag sets share a text, nor reach the next kind.
 */
const TEXT_DRONE_FLAGS = 1e9;
```
and `const textKey = key + TEXT_TIER[textTier] + (selected || namedDrone ? TEXT_SELECTED : 0) + flags * TEXT_DRONE_FLAGS;`.
`LabelLayer.test.ts` pins it: in one frame at the near tier, drone 5 silent (`DRONE_SILENT`, heartbeat age 42) and drone 6
heard get their own texts, `LAST 0:42 · …` for drone 5 and the heard line 2 for drone 6, and drone 5 heard in the next
frame reads its heard text.

`SymbolGlyph.tsx`: an attention path keeps its shape's fill, width and closure (M1.5c's `GlyphPath.closed`), filled
when `fill > 0` (the triangle, unchanged), stroked otherwise (the ring):
```ts
  const marks = spec.attention.map((s): GlyphPath => ({ d: path(s), fill: s.fill, width: s.width, dash: null, closed: s.closed, attention: true }));
```
and renders `fill={p.fill > 0 ? 'currentColor' : 'none'}` with `stroke="currentColor" strokeWidth={p.width}`
only when `p.fill === 0`. Its named inks gain `friendly-silent` beside M1.5c Task 6's `alert` (`ink === 'friendly' ||
ink === 'friendly-silent' || ink === 'truth' || ink === 'alert'` takes the class), for the list rows and cards of Task 9.

Run: `cd web && npm run lint && npm run typecheck && npm test`, then
`npm run build && READABILITY=1 npx playwright test --grep "@readability the slot maps" --workers=1`.
Expected: PASS; the slot-map sprites, eight, name `drone: no contact` with pixels inside its NE slot and none outside.

- [ ] **Step 3: See it**

Run `cd web && npm run wasm && npm run dev` and open `/?scenario=/cut-off.json&seed=1&lookahead=0`;
seek to T+06:00. Expected: the cut drones held, a darker blue with an amber broken ring (a gap at the
upper right, no slash), `LAST 0:5x` under them at the near tier; the rest unchanged. Take no capture yet (Task 13).

- [ ] **Step 4: Commit**

```bash
git add web/src/scene/palette.ts web/src/scene/palette.test.ts web/src/scene/symbolGeometry.ts web/src/scene/symbolGeometry.test.ts web/src/scene/slotMaps.ts web/src/scene/slotMaps.test.ts web/src/scene/Symbols.tsx web/src/scene/Symbols.test.ts web/src/scene/marks.ts web/src/ui/labels.ts web/src/ui/labels.test.ts web/src/ui/LabelLayer.tsx web/src/ui/LabelLayer.test.ts web/src/ui/SymbolGlyph.tsx web/src/ui/app.css web/src/readability.test.ts web/src/fontCoverage.test.ts web/e2e/readability.spec.ts
git commit -m "feat(web): a silent drone keeps its hue at a lower tone with the amber no-contact badge and LAST 0:42 (OD22), the slot map's no-contact condition live; no two drone states share a stroke or modifier"
```

---

### Task 7: Out-of-contact groups: outlines and their counts

M2 §9: "a neutral 1.5 px outline round each display group of silent drones, with a count label at
priority 6 (`4 out · last 0:42`)", which this plan draws as `4 OUT` over `LAST 0:42` (S6). The engine groups by
the planning model (CONTACT's `group` column); the web outlines each group (U4). A never-heard drone has no FLEET or
CONTACT row, so no outline includes one (Review Focus 5). One gatherer, `collectGroups` in `contact.ts`, finds the groups:
the display frame runs it once per frame, so the outline layer and the symbol layer read the same, and Task 12's alert
rows run it on the landed frame; under View as no row is silent, so there are none (Lenses).

**Lane:** main (`m2a-ui`), after Task 6.

**Files:**
- Create: `web/src/scene/groupOutlines.ts`, `groupOutlines.test.ts`, `GroupOutlines.tsx`.
- Modify: `web/src/scene/{contact.ts,frameCache.ts,Symbols.tsx,Symbols.test.ts,symbolGeometry.ts,symbolGeometry.test.ts,
  symbolWriter.ts,marks.ts,lineWidths.ts,palette.ts,Scene.tsx}`, `web/src/ui/{labels.ts,labels.test.ts,labelKeys.ts,
  LabelLayer.tsx,app.css}`, `web/src/readability.test.ts` (`--link` held equal).

**Interfaces:**
- Consumes: `ContactLayer`, `rowSilent`, `rowGroup` (Task 5); Task 6's silent symbol loop and its `DRONE_GROUPED` flag;
  `FLEET.age`; `view.mpp`, carried to `writeSymbols` on its scratch (M1.5c's sync point B4 keeps its parameters, which
  read `w, c, s, station, f, hover, named, phase, alerts` at `478fd83` and still at `bced299`: M1.5c Task 8 appended
  `alerts` after `phase`, M1.5d widened `hover` to its `Hover` (a vehicle's ghost or an area besides a selection, E9), and
  M2a appends none); `wideLines`; `SkeinCanvas`'s registered classes (Global Constraints, "The scene's own canvas").
- Produces: in `contact.ts`, `ContactRows`, `SilentGroups`, `newSilentGroups(rows)`, `collectGroups(c)`, `MAX_GROUPS`;
  `FrameCache.{groups, groupLabel, groupSize, groupAge, groupTop, rowGroupIndex}` (a `SilentGroups`); in
  `groupOutlines.ts`, `labeledGroup(c, g)`, `convexHull`, `roundedOutlineInto`, `OUTLINE_PAD_PX`; `SymbolScratch.mpp`;
  `SymbolWriter.mark(…)`; `MARK.group` (6, after M1.5c Task 8's `MARK.lost` 5); `KEY.group` (9, between M1.5c Task 8's
  `KEY.lost` 8 and M1.5d's `KEY.grid` 11, the range `labelKeys.ts` keeps for it); `groupLabel(count, newestS)`; `COLORS.link` and `--link`; `LINE_PX.groupOutline`; the cell `group-anchor`.

- [ ] **Step 1: Write the failing tests**

Create `web/src/scene/groupOutlines.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { FLEET_STRIDE } from '../transport/frame';
import { collectGroups } from './contact';
import { newFrameCache } from './frameCache';
import { convexHull, labeledGroup, roundedOutlineInto } from './groupOutlines';

/** A cache whose fleet rows are (id, e, n, age) and contact rows (id, silent, group). */
function cache(rows: [number, number, number, number, 0 | 1, number][]) {
  const c = newFrameCache();
  rows.forEach(([id, e, n, age, silent, group], i) => {
    c.fleet.set([id, e, n, 300, age], i * FLEET_STRIDE);
    c.contact.set([id, silent, 3, -1, -1, 1, group], i * 7);
  });
  c.fleetCount = c.contactCount = rows.length;
  return c;
}

describe('out-of-contact groups (M2 §9, U4)', () => {
  test("the display frame's groups: each silent group by its label, its size, its newest heartbeat; heard drones in none", () => {
    const c = cache([[1, 0, 0, 0.4, 0, 0], [2, 100, 0, 61, 1, 2], [3, 200, 50, 42, 1, 2], [5, 900, 900, 30, 1, 5]]);
    collectGroups(c);
    expect(c.groups).toBe(2);
    expect([...c.groupLabel.subarray(0, 2)]).toEqual([2, 5]);
    expect([...c.groupSize.subarray(0, 2)]).toEqual([2, 1]);
    expect([...c.groupAge.subarray(0, 2)]).toEqual([42, 30]);
    expect([...c.rowGroupIndex.subarray(0, 4)]).toEqual([-1, 0, 0, 1]);
    // A group label for two or more; a one-drone group's ring has none (its own label says it); a heard row is in none.
    expect([labeledGroup(c, 0), labeledGroup(c, 1), labeledGroup(c, c.rowGroupIndex[0])]).toEqual([true, false, false]);
  });

  test('the hull of a square and a point inside it is the square, counter-clockwise', () => {
    const xs = new Float64Array([0, 10, 10, 0, 5]);
    const ys = new Float64Array([0, 0, 10, 10, 5]);
    const out = new Int32Array(5);
    const h = convexHull(xs, ys, 5, out);
    expect([...out.subarray(0, h)]).toEqual([0, 1, 2, 3]);
  });

  test('the rounded outline keeps every drone inside by the pad: a ring round one, a stadium round two', () => {
    const seg = new Float32Array(6 * 200);
    const one = roundedOutlineInto(seg, 0, new Float64Array([50]), new Float64Array([50]), new Int32Array([0]), 1, 20, 300);
    for (let k = 0; k < one; k++) expect(Math.hypot(seg[k * 6] - 50, -seg[k * 6 + 2] - 50)).toBeCloseTo(20, 6);
    const two = roundedOutlineInto(seg, 0, new Float64Array([0, 100]), new Float64Array([0, 0]), new Int32Array([0, 1]), 2, 20, 300);
    let length = 0;
    for (let k = 0; k < two; k++) length += Math.hypot(seg[k * 6 + 3] - seg[k * 6], seg[k * 6 + 5] - seg[k * 6 + 2]);
    expect(length).toBeGreaterThan(0.97 * (200 + 2 * Math.PI * 20));
    expect(length).toBeLessThan(200 + 2 * Math.PI * 20);
  });
});
```
`labels.test.ts`:
```ts
test("a group's label counts its drones and says when the station last heard any of them (M2 §9)", () => {
  expect(groupLabel(4, 42.2)).toEqual({ line1: '4 OUT', mono: false, line2: 'LAST 0:42', tone: 'attention', priority: PRIORITY.alert });
});
```
Run: `cd web && npm test -- groupOutlines labels`
Expected: FAIL: the module, `collectGroups` and `groupLabel` are missing.

- [ ] **Step 2: Implement the groups and the geometry**

`contact.ts` gains the one gatherer of silent groups (D-6 of the conflict scan): the display frame calls it every frame,
and Task 12's alert rows call it on the landed frame, so the outlines, the symbols, the labels and the comms rows count
one set:
```ts
/** The rows a gather of silent groups reads: CONTACT and FLEET, one row each per drone, in the same order. */
export interface ContactRows extends ContactLayer {
  fleet: Float32Array;
  fleetCount: number;
}

/** Most out-of-contact groups gathered: a group is at least one silent drone. A further group is neither outlined nor alerted. */
export const MAX_GROUPS = 128;

/**
 * The display groups of silent drones (`collectGroups`): how many, each one's label, size and newest heartbeat age, s,
 * where its label anchors (the northmost member, e, n, u), and each fleet row's group index (−1 heard).
 */
export interface SilentGroups {
  groups: number;
  groupLabel: Int32Array;
  groupSize: Uint16Array;
  groupAge: Float32Array;
  groupTop: Float32Array;
  rowGroupIndex: Int16Array;
}

/** Buffers for `MAX_GROUPS` groups over `rows` fleet rows. */
export function newSilentGroups(rows: number): SilentGroups {
  return {
    groups: 0,
    groupLabel: new Int32Array(MAX_GROUPS),
    groupSize: new Uint16Array(MAX_GROUPS),
    groupAge: new Float32Array(MAX_GROUPS),
    groupTop: new Float32Array(MAX_GROUPS * 3),
    rowGroupIndex: new Int16Array(rows),
  };
}

/** Gather `c`'s display groups of silent drones (CONTACT's group column), in order of first row. Allocates nothing. */
export function collectGroups(c: ContactRows & SilentGroups): void {
  c.groups = 0;
  for (let i = 0; i < c.fleetCount; i++) {
    c.rowGroupIndex[i] = -1;
    if (!rowSilent(c, i)) continue;
    const label = rowGroup(c, i);
    let g = 0;
    while (g < c.groups && c.groupLabel[g] !== label) g++;
    if (g === c.groups) {
      if (g >= MAX_GROUPS) continue;
      c.groups++;
      c.groupLabel[g] = label;
      c.groupSize[g] = 0;
      c.groupAge[g] = Infinity;
      c.groupTop[g * 3 + 1] = -Infinity;
    }
    const o = i * FLEET_STRIDE;
    c.rowGroupIndex[i] = g;
    c.groupSize[g]++;
    c.groupAge[g] = Math.min(c.groupAge[g], c.fleet[o + FLEET.age]);
    if (c.fleet[o + FLEET.n] > c.groupTop[g * 3 + 1]) {
      c.groupTop[g * 3] = c.fleet[o + FLEET.e];
      c.groupTop[g * 3 + 1] = c.fleet[o + FLEET.n];
      c.groupTop[g * 3 + 2] = c.fleet[o + FLEET.u];
    }
  }
}
```
(`contact.ts`'s import from `../transport/frame` gains `FLEET` and `FLEET_STRIDE`.) `frameCache.ts`, `newFrameCache()`
gains the groups (and `displayFrame` calls `collectGroups(c)` after filling the frame, in every lens: under View as no
row is silent, so there are none):
```ts
    /** The display groups of silent drones (`collectGroups`): how many, each one's label, size and newest heartbeat age, s,
     *  where its label anchors (the northmost member, e, n, u), and each fleet row's group index (−1 heard). */
    ...newSilentGroups(MAX_DRONES),
```
importing `collectGroups` and `newSilentGroups` from `./contact` (which imports nothing from `frameCache.ts`, so the
module graph has no cycle).
Create `web/src/scene/groupOutlines.ts`:
```ts
import type { SilentGroups } from './contact';

/** An outline stands this far outside its drones' anchors, CSS px: clear of a 48 px cell's frame and halo (U4). */
export const OUTLINE_PAD_PX = 16;
/** Segments on each rounded corner, per quarter turn. */
const ARC_STEPS = 4;

/**
 * Whether display group `g` carries a group label (`4 OUT`, U4): two or more drones. A one-drone group's ring has none,
 * its own label saying it; −1, a heard row's index, is in no group. The one rule the symbol layer's `DRONE_GROUPED` and
 * the label anchors read.
 */
export function labeledGroup(c: Pick<SilentGroups, 'groupSize'>, g: number): boolean {
  return g >= 0 && c.groupSize[g] >= 2;
}

/** The convex hull of points 0..n−1 (Andrew's monotone chain), counter-clockwise, into `out`; returns its size. */
export function convexHull(xs: Float64Array, ys: Float64Array, n: number, out: Int32Array): number {
  // Insertion sort by (x, y) on the indices: n is a group's size, small.
  const idx = out;
  for (let i = 0; i < n; i++) idx[i] = i;
  for (let i = 1; i < n; i++) {
    const v = idx[i];
    let j = i - 1;
    while (j >= 0 && (xs[idx[j]] > xs[v] || (xs[idx[j]] === xs[v] && ys[idx[j]] > ys[v]))) idx[j + 1] = idx[j--];
    idx[j + 1] = v;
  }
  if (n < 3) return n;
  const cross = (o: number, a: number, b: number) => (xs[a] - xs[o]) * (ys[b] - ys[o]) - (ys[a] - ys[o]) * (xs[b] - xs[o]);
  const hull = HULL.length >= 2 * n ? HULL : (HULL = new Int32Array(2 * n));
  let k = 0;
  for (let i = 0; i < n; i++) {
    while (k >= 2 && cross(hull[k - 2], hull[k - 1], idx[i]) <= 0) k--;
    hull[k++] = idx[i];
  }
  for (let i = n - 2, t = k + 1; i >= 0; i--) {
    while (k >= t && cross(hull[k - 2], hull[k - 1], idx[i]) <= 0) k--;
    hull[k++] = idx[i];
  }
  for (let i = 0; i < k - 1; i++) out[i] = hull[i];
  return k - 1;
}
let HULL = new Int32Array(2 * 512);

/**
 * The hull `hull[0..h)` of (xs, ys) grown by `pad` m with rounded corners, as segments in three.js coordinates at height `y`
 * (six floats each), written into `out` from segment `at`; returns the segments written. One point gives a ring, two a
 * stadium. Allocates nothing.
 */
export function roundedOutlineInto(out: Float32Array, at: number, xs: Float64Array, ys: Float64Array, hull: Int32Array, h: number, pad: number, y: number): number {
  let k = at;
  const put = (e0: number, n0: number, e1: number, n1: number) => {
    if ((k + 1) * 6 > out.length) return;
    const o = k++ * 6;
    out[o] = e0;
    out[o + 1] = y;
    out[o + 2] = -n0;
    out[o + 3] = e1;
    out[o + 4] = y;
    out[o + 5] = -n1;
  };
  if (h === 1) {
    const [e, n] = [xs[hull[0]], ys[hull[0]]];
    const steps = 4 * ARC_STEPS;
    for (let s = 0; s < steps; s++) {
      const a0 = (2 * Math.PI * s) / steps;
      const a1 = (2 * Math.PI * (s + 1)) / steps;
      put(e + pad * Math.cos(a0), n + pad * Math.sin(a0), e + pad * Math.cos(a1), n + pad * Math.sin(a1));
    }
    return k - at;
  }
  for (let i = 0; i < h; i++) {
    const p = hull[i];
    const q = hull[(i + 1) % h];
    const len = Math.hypot(xs[q] - xs[p], ys[q] - ys[p]) || 1;
    // The edge's outward normal: right of p → q for a counter-clockwise hull.
    const [nx, ny] = [(ys[q] - ys[p]) / len, -(xs[q] - xs[p]) / len];
    put(xs[p] + nx * pad, ys[p] + ny * pad, xs[q] + nx * pad, ys[q] + ny * pad);
    // The corner at q, from this edge's normal to the next edge's.
    const r = hull[(i + 2) % h];
    const len2 = Math.hypot(xs[r] - xs[q], ys[r] - ys[q]) || 1;
    const a0 = Math.atan2(ny, nx);
    let a1 = Math.atan2(-(xs[r] - xs[q]) / len2, (ys[r] - ys[q]) / len2);
    while (a1 < a0) a1 += 2 * Math.PI;
    const steps = Math.max(1, Math.ceil(((a1 - a0) / (Math.PI / 2)) * ARC_STEPS));
    for (let s = 0; s < steps; s++) {
      const b0 = a0 + ((a1 - a0) * s) / steps;
      const b1 = a0 + ((a1 - a0) * (s + 1)) / steps;
      put(xs[q] + pad * Math.cos(b0), ys[q] + pad * Math.sin(b0), xs[q] + pad * Math.cos(b1), ys[q] + pad * Math.sin(b1));
    }
  }
  return k - at;
}
```
(`HULL` is the one module buffer, grown once past 512 points; `convexHull` reuses `out` for the sorted
indices. A two-point hull is `[p, q]`: the loop draws both sides and both semicircles.)

- [ ] **Step 3: Draw the outlines and their labels**

`palette.ts`: `link: '#c3ccd6'` joins `COLORS` (design §4.1 reserved it for M2): "M2's neutral comms
geometry: out-of-contact outlines (M2a), station-known links (M2b)"; `app.css`'s `:root` gains `--link: #c3ccd6;`
(design §4.1 reserves it; neither file holds it yet at `bced299`, where M1.5d added `GRID_ALPHA` and the grid's premixed
ink, no token), held equal by `readability.test.ts`. `lineWidths.ts`: `groupOutline: 1.5`.

Create `web/src/scene/GroupOutlines.tsx`: two `wideLines(4096, …)` sets in `COLORS.link`,
`widthPx: LINE_PX.groupOutline`, opacity 0.9 and `0.9 × DIM`, `renderOrder: 7`, `depthTest: false`. In
`useFrame`, for each group `g` of `frameCache`, gather its rows' (e, n) into two preallocated
`Float64Array(MAX_DRONES)` and their mean `u`, run `convexHull`, then `roundedOutlineInto` with
`pad = OUTLINE_PAD_PX * view.mpp`, into the full set when any member relates to the selection
(`droneRelated(focus, id)`) or nothing is selected, else the dim set; upload and show both, as `Links`
does, and free both on unmount (`disposeWideLines` in a `useEffect` cleanup, as `TruthLens` does and `Trails` does
through `disposeTrailLayers`; M1.5c Task 12's review found a remount leaking a layer's buffers). It calls no
`requestFrame`, sets no timer and writes no store value. Its JSX is each set's `line` as
`<primitive object={…} />`, as `Links` writes its sets (in a `<group>` if wanted), and no other tag: `SkeinCanvas`
registers only `Group`, `InstancedMesh` and `Mesh` (Global Constraints, "The scene's own canvas"; `threeIntrinsics.test.ts`
reads the new layer once `Scene.tsx` renders it). `Scene.tsx` mounts it inside `<SkeinCanvas>`, after `<Links />`.

`symbolGeometry.ts` appends, after the silent cells, an empty cell `{ name: 'group-anchor', shapes: [], attention: [],
halo: false, backed: false, sidc: null }`, and `EXTENTS` writes `[0, 0, 0, 0]` for a cell with no points (today it would write
infinities). `symbolGeometry.test.ts`'s checks that measure a cell's frame (the 14 px minimum, the foot's reach, the
family and SIDC checks M1.5c Task 3 writes) skip a cell with no shapes, as they skip `lost` beside `foot`; a new line pins
`EXTENTS` of `group-anchor` at `[0, 0, 0, 0]`.

`Symbols.tsx` (pre-flight L-12): Task 6's scratch count goes. A drone's `DRONE_GROUPED` reads the display frame's groups,
`const grouped = labeledGroup(c, c.rowGroupIndex[i]);`, so the symbol layer, the outlines and the labels count one set
(`collectGroups` runs in `displayFrame` before any layer draws). `newSymbolScratch()` gains `mpp: 1`, documented as "the
view's meters per CSS px this frame (`view.mpp`), set by `Symbols` before each `writeSymbols`, whose parameter list B4
keeps", and `Symbols`' `useFrame` sets `res.scratch.mpp = view.mpp;` before it calls `writeSymbols`. `symbolWriter.ts`
gains:
```ts
  /** Record a mark that draws nothing (a group's label anchor): picking skips it, the labels place by it. */
  mark(x: number, y: number, z: number, cell: number, kind: MarkKind, a: number, b: number, value: number): void {
    const m = this.marks;
    if (!this.camera || m.count >= m.kind.length) return;
    const i = m.count++;
    const v = this.v.set(x, y, z).project(this.camera);
    m.kind[i] = kind;
    m.a[i] = a;
    m.b[i] = b;
    m.cell[i] = cell;
    m.state[i] = 0;
    m.value[i] = value;
    m.num[i] = 0;
    m.x[i] = ((v.x + 1) / 2) * this.width;
    m.y[i] = ((1 - v.y) / 2) * this.height;
    m.visible[i] = Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && Math.abs(v.z) <= 1 ? 1 : 0;
    m.behind[i] = 0;
  }
```
`marks.ts`: `MARK.group = 6` (after M1.5c Task 8's `MARK.lost = 5`, where the landed `MARK` ends; `a` the group's label,
`b` its size, `value` its newest heartbeat age); `pick` takes drones and tracks alone, and `pickUnder` (the click's,
behind `mapClick`'s drawing gate, M1.5c Task 8) those and lost squares, so an anchor is never clicked;
`MAX_MARKS` adds `MAX_GROUPS` (imported from `./contact`) beside M1.5c's `MAX_LOST_MARKS`. `CELL` gains `groupAnchor:
cellOf('group-anchor')`. `writeSymbols`, after the fleet loop and before M1.5c's lost marks, for each labeled group,
anchored above its northmost member by the outline's pad (`groupTop` is e, n, u; three.js is x = e, y = u, z = −n):
```ts
  for (let g = 0; g < c.groups; g++) {
    if (!labeledGroup(c, g)) continue;
    const o = g * 3;
    w.mark(c.groupTop[o], c.groupTop[o + 2], -(c.groupTop[o + 1] + OUTLINE_PAD_PX * s.mpp), CELL.groupAnchor, MARK.group, c.groupLabel[g], c.groupSize[g], c.groupAge[g]);
  }
```
`Symbols.test.ts`'s worst case, which fills every mark (`marks.count` equal to `MAX_MARKS`), gains the anchors: its full
frame's drones are silent, in `MAX_GROUPS` display groups of `MAX_DRONES / MAX_GROUPS` (4) each (CONTACT rows
`[id, 1, activity, -1, -1, 0, label]`, the label each group's lowest id, `contactCount` `MAX_DRONES`), with
`collectGroups(c)` run before `writeSymbols`, and it expects `count(MARK.group)` to be `MAX_GROUPS` beside its landed
counts; its `SYMBOL_CAPACITY` expectation is unchanged (an anchor is a mark with no instance). At `478fd83` the test
passes M1.5c Task 8's alert marks (`MAX_LOST_MARKS + 4` losses, `sceneStats.lostUndrawn` 4) and reads the newest lost
marks and then every untracked vehicle's ghost (M1.5c Task 11, all of its full frame's vehicles) from the end of the
marks (`marks.count - MAX_VEHICLES - MAX_LOST_MARKS`): the anchors, recorded before the lost marks, leave that tail as it
is.

`labels.ts`:
```ts
/** An out-of-contact group's label (M2 §9, U4): `4 OUT` over `LAST 0:42`, the newest heartbeat among its drones, at the alert priority. Map amplifiers, so upper case (C14). */
export function groupLabel(count: number, newestS: number): LabelText {
  return { line1: `${count} OUT`, mono: false, line2: `${LAST_WORD} ${ageClock(newestS)}`, tone: 'attention', priority: PRIORITY.alert };
}
```
`labelKeys.ts`, where the label layer's `KEY` lives: `group: 9 * KEY_SPAN`, the range M1.5d's `labelKeys.ts` keeps for it
(`KEY` runs to `lost`, `8 * KEY_SPAN`, then `grid`, `11 * KEY_SPAN`; its comment: "9 and 10 are M2a's (`group`,
`droneGhost`)", which this task and Task 10 make true), a group label's key `KEY.group` plus its label; `labelTarget`
and `alertTarget` take no such key, so a click on a group label selects nothing.
`LabelLayer.tsx`: the mark loop's branch `else if (kind === MARK.group)` adds
`groupLabel(m.b[k], m.value[k])` at its priority at every tier, dimmed when focused and no member relates. At the alert
priority, a group label the solver leaves out counts as a hidden alert (`countsHidden`, M1.5c Task 11's one rule).

Run: `cd web && npm run lint && npm run typecheck && npm test`, then the dev server on Cut Off at T+06:00.
Expected: PASS; each group of the cut drones ringed in a light neutral line with `n OUT` over `LAST 0:5x`
above it; no label overlaps.

- [ ] **Step 4: Commit**

```bash
git add web/src/scene/groupOutlines.ts web/src/scene/groupOutlines.test.ts web/src/scene/GroupOutlines.tsx web/src/scene/contact.ts web/src/scene/frameCache.ts web/src/scene/Symbols.tsx web/src/scene/Symbols.test.ts web/src/scene/symbolGeometry.ts web/src/scene/symbolGeometry.test.ts web/src/scene/symbolWriter.ts web/src/scene/marks.ts web/src/scene/lineWidths.ts web/src/scene/palette.ts web/src/scene/Scene.tsx web/src/ui/labels.ts web/src/ui/labels.test.ts web/src/ui/labelKeys.ts web/src/ui/LabelLayer.tsx web/src/ui/app.css web/src/readability.test.ts
git commit -m "feat(web): each out-of-contact group outlined in the neutral link ink, counted 'n OUT' with the time since the station heard any of it"
```

---

### Task 8: The Mesh readout and the mast-up badge

Design §6's first M2a slot: `Mesh 46/50 · 1 group out` in the status strip; a click opens the Drones list at
Out of contact (M1.5c's `openPanel('drones')`); amber while a drone has been silent for 30 s or more, a status caution
with the attention triangle (U9). The readout is the operator's in every lens: it reads the engine frame `curr`, as the
custody figure does, and names drones by id only (Lenses). The ground station's reserved NE slot (S5) shows the mast
once it is up, and its label says so (U12): moment 4's cue on the map, which follows `frameCache.lens` (the display
frame's MESH row is zeros under View as).

**Lane:** main (`m2a-ui`), after Task 7. SYNC S5, S10; R2 (Global Constraints). Binding carries from M1.5d (the lane
ledger, 2026-10-06 06:20 and 07:15, 2026-10-08 11:10; OD42): the Mesh's three forms pass through `useStripForms` into
the landed `stripLayout`, measured from twins; the Mesh carries no `data-strip="fixed"`; every form is pinned, the
rate's fold above 1500 px among them; the non-monotonic Mesh across 1500 px is pinned as ruled; every form at 1280 with a
two-digit bell, against OD42 3's strip (the exercise leaving below its floor, the Keys button at the rail's foot).

**Files:**
- Create: `web/src/ui/meshText.ts`, `meshText.test.ts`.
- Modify: `web/src/ui/{Hud.tsx,Hud.test.ts,stripLayout.test.ts,icons.tsx,labels.ts,labels.test.ts,LabelLayer.tsx,app.css}`
  (`stripLayout.ts` itself only if a measured form shows the landed rule wrong, which stops for the controller),
  `web/src/scene/{symbolGeometry.ts,symbolGeometry.test.ts,slotMaps.ts,slotMaps.test.ts,Symbols.tsx,Symbols.test.ts}`,
  `web/src/transport/types.ts`, `web/src/readability.test.ts`, `web/src/fontCoverage.test.ts` (Mono uses counted),
  `web/e2e/readability.spec.ts` (the slot-map sprite count, S5), `web/e2e/smoke.spec.ts` (M1.5d's two strip tests learn
  the Mesh; no new test).

**Interfaces:**
- Consumes: `MESH`, `CONTACT` (Task 4); M1.5c's `ageClock` (S6); M1.5c Task 7's `openPanel(p: SlotPanel)`
  (`ui/ToolRail.tsx`, S10) and `AttentionIcon({ hollow? })` (`ui/icons.tsx`, S7), both landed at `478fd83`; the
  strip's reserved Mesh slot (S10, `Hud.tsx:412` at `bced299`), `stationShapes()`, `BADGE_NE`,
  `BADGE_PX`, `LINE_PX.badge`, `SIDC.station` (S5); `writeSymbols`' `station: Anchor`; R2 (Global Constraints) as
  M1.5d landed it (S10): `stripLayout(width, w: StripWidths): StripForms`, `StripWidths.mesh: { full, compact, icon } |
  null`, `StripForms.mesh`, `EXERCISE_FLOOR_PX`, `Hud.tsx`'s `useStripForms(compact)` and its message-rate twin
  (`twinRef`, `.message-rate-twin`); M1.5d's strip smoke tests, "the laptop's strip" (`fit()`, `r2(width)`, `settled`,
  `S10`, `WIDE`, `firstCut`, `firstGone`) and "the strip at 1280 × 720" (`read()`, its `padding` and `keysInStrip`).
- Produces: `MESH_ATTENTION_S`, `neverHeard(contact, fleet)`, `listedNeverHeard(mesh, contact)` (the one L-15 rule),
  `meshReadout(mesh, contact)`, `MeshReadout` (with `groups`);
  `HudFigures.{meshText, meshCompact, meshTitle, meshAttention, meshGroups}`; the Mesh's three measuring twins and its
  `data-form` (`full`, `compact` or `icon`, `StripForms.mesh`); `MeshIcon` (`ui/icons.tsx`); `StationAnchor` (`Anchor`
  and `mastM`); the cell `ground-station-mast`; `stationLabel(mastM)`; `ScenarioFile.mast?`.

- [ ] **Step 1: Write the failing tests**

Create `web/src/ui/meshText.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { MESH_ATTENTION_S, listedNeverHeard, meshReadout, neverHeard } from './meshText';

const contact = (ids: number[]) => new Float32Array(ids.flatMap((id) => [id, 0, 2, -1, -1, 0, 0]));

describe('the Mesh readout (design §6, M2 §9, U9)', () => {
  test('heard over N, with the groups out; the groups only when there are any', () => {
    expect(meshReadout(new Float32Array([35, 50, 1, 42, 90]), contact([...Array(50).keys()].map((i) => i + 1)))).toMatchObject({ text: 'Mesh 35/50 · 1 group out', compact: 'Mesh 35/50', groups: 1, attention: true, neverHeard: [] });
    expect(meshReadout(new Float32Array([33, 50, 2, 12, 90]), contact([...Array(50).keys()].map((i) => i + 1)))?.text).toBe('Mesh 33/50 · 2 groups out');
    expect(meshReadout(new Float32Array([50, 50, 0, 0, 2]), contact([...Array(50).keys()].map((i) => i + 1)))?.text).toBe('Mesh 50/50');
  });

  test('amber from 30 s of silence, not before: a status caution (M2a Task 12 ruling)', () => {
    const all = contact([1, 2, 3]);
    expect(meshReadout(new Float32Array([2, 3, 0, MESH_ATTENTION_S - 0.1, 2]), all)?.attention).toBe(false);
    expect(meshReadout(new Float32Array([2, 3, 0, MESH_ATTENTION_S, 2]), all)?.attention).toBe(true);
  });

  test('never-heard drones count in N and name themselves in the tooltip; the Drones list gives them their rows (OD28)', () => {
    expect(neverHeard(contact([1, 2, 4]), 5)).toEqual([3, 5]);
    const m = meshReadout(new Float32Array([3, 5, 0, 31, 2]), contact([1, 2, 4]))!;
    expect(m.text).toBe('Mesh 3/5');
    expect(m.title).toBe('3 of 5 drones heard · longest silent 0:31 · never heard: D3, D5');
    expect(meshReadout(new Float32Array(0), contact([]))).toBeNull();
  });

  test("in a run's first contact time no drone is heard yet and none is named never heard: MESH counts none silent (L-15)", () => {
    const first = meshReadout(new Float32Array([0, 5, 0, 0, 2]), contact([]))!;
    expect([first.text, first.title, first.neverHeard, first.attention]).toEqual(['Mesh 0/5', '0 of 5 drones heard', [], false]);
    // The one rule the tooltip and the Drones list read: named only once MESH counts a drone silent; none before a MESH row.
    expect([listedNeverHeard(new Float32Array([0, 5, 0, 0, 2]), contact([])), listedNeverHeard(new Float32Array([3, 5, 0, 31, 2]), contact([1, 2, 4])), listedNeverHeard(new Float32Array(0), contact([]))]).toEqual([[], [3, 5], []]);
  });
});
```
`labels.test.ts`:
```ts
test("the station's label says its mast is up (U12)", () => {
  expect(stationLabel(null)).toEqual({ line1: 'GS', mono: true, line2: '', tone: 'plain', priority: PRIORITY.station });
  expect(stationLabel(90).line2).toBe('MAST 90 M');
});
```
`Symbols.test.ts`: with the station anchor's `mastM` 90 (the scenario's `mast: { height_m: 90, up_at_s: 481 }`), a frame
cache whose `mesh[MESH.antenna]` is 2 draws the station in `cellOf('ground-station')` with mark value 0; at 90, in
`cellOf('ground-station-mast')` with value 90; with `mastM` null, at any antenna, `ground-station` and 0.
`slotMaps.test.ts`: the station's map has its own live expectation,
`expect(SLOT_MAPS.find((m) => m.symbol === 'station')!.conditions.find((c) => c.name === 'mast up')).toMatchObject({ slot: 'ne', since: 'M2a', cell: cellOf('ground-station-mast'), base: cellOf('ground-station') });`
(the drone's list of M2a conditions, Task 6's, is the drone's alone; M1.5c's `SLOT_MAPS` names the station's map
`'station'` and reserves `mast up` there as `reserved('M2a', 'atlas')`).
`readability.test.ts`, beside its other `app.css` rule checks (its `cssTokens().rest` rule parser): the rule
`.status-strip .mesh.attention` sets `color: var(--attention)`, and `contrast(parseHex(tokens.attention),
parseHex(tokens.panel))` is at least 6 (1472H's floor for text; 7.35:1).

Run: `cd web && npm test -- meshText labels Symbols`
Expected: FAIL: the module, `stationLabel` and the mast cell are missing.

- [ ] **Step 2: Implement**

Create `web/src/ui/meshText.ts`:
```ts
import { CONTACT, CONTACT_STRIDE, MESH, MESH_STRIDE } from '../transport/frame';
import { ageClock } from './labels';

/** A drone silent this long, s, turns the Mesh readout amber (M2 §9): a status caution, not an identity (M2a Task 12). */
export const MESH_ATTENTION_S = 30;

export interface MeshReadout {
  /** `Mesh 35/50 · 1 group out`; where the strip lacks room (R2's third step), `compact`, `Mesh 35/50`. */
  text: string;
  compact: string;
  /** The display groups out of contact: the count R2's icon-only form shows beside its glyph (none at 0). */
  groups: number;
  title: string;
  attention: boolean;
  /** The drones the station has never heard: in N, with no CONTACT row, position or symbol; `NO REPORT` rows in the Drones list (OD28). */
  neverHeard: number[];
}

/** The drones 1..`fleet` with no CONTACT row: never heard, so nothing to place or group them by. */
export function neverHeard(contact: Float32Array, fleet: number): number[] {
  const known = new Set<number>();
  for (let o = 0; o + CONTACT_STRIDE <= contact.length; o += CONTACT_STRIDE) known.add(contact[o + CONTACT.id]);
  const out: number[] = [];
  for (let id = 1; id <= fleet; id++) if (!known.has(id)) out.push(id);
  return out;
}

/**
 * The drones to name never heard (OD28; pre-flight L-15): `neverHeard`, once MESH counts a drone silent. MESH counts a
 * never-heard drone silent only once the run passes the contact time (`write_mesh`), so before that `longest_silent_s`
 * is 0 and none is named: in a run's first seconds every drone is merely not heard yet. None before a MESH row. The one
 * rule the Mesh tooltip and the Drones list's `NO REPORT` rows read.
 */
export function listedNeverHeard(mesh: Float32Array, contact: Float32Array): number[] {
  return mesh.length >= MESH_STRIDE && mesh[MESH.longestSilent] > 0 ? neverHeard(contact, mesh[MESH.fleet]) : [];
}

/** The status strip's Mesh readout (design §6, U9) from the MESH row and CONTACT; null before a frame carries one. */
export function meshReadout(mesh: Float32Array, contact: Float32Array): MeshReadout | null {
  if (mesh.length < MESH_STRIDE) return null;
  const [heard, fleet, groups, longest] = [mesh[MESH.heard], mesh[MESH.fleet], mesh[MESH.groupsOut], mesh[MESH.longestSilent]];
  const compact = `Mesh ${heard}/${fleet}`;
  const out = `${groups} ${groups === 1 ? 'group' : 'groups'} out`;
  const missing = listedNeverHeard(mesh, contact);
  const title = [
    `${heard} of ${fleet} drones heard`,
    ...(groups > 0 ? [`${out} of contact`] : []),
    ...(longest > 0 ? [`longest silent ${ageClock(longest)}`] : []),
    ...(missing.length > 0 ? [`never heard: ${missing.map((d) => `D${d}`).join(', ')}`] : []),
  ].join(' · ');
  return { text: groups > 0 ? `${compact} · ${out}` : compact, compact, groups, title, attention: longest >= MESH_ATTENTION_S, neverHeard: missing };
}
```
`Hud.tsx`: `HudFigures` gains `meshText`, `meshCompact`, `meshTitle` (strings, `''` for none), `meshAttention`
(boolean) and `meshGroups` (a number), filled in `readFigures` from `meshReadout(c.mesh, c.contact)` (`c` is `curr`, the
engine frame, the same in every lens), so the shallow comparison sees plain values; `NO_FIGURES` gains
`meshText: '', meshCompact: '', meshTitle: '', meshAttention: false, meshGroups: 0`; they are read with the strip's other
figures at `FIGURE_HZ` (`useSampled(() => readFigures(…), FIGURE_HZ, shallowEqual, landings)`, `Hud.tsx:326` at
`bced299`; D4: a text figure once a second, `readability.test.ts`'s cadence test pinning `Hud.tsx` to that one call). In
the strip, in the slot `Hud.tsx:412`'s comment reserves between the custody summary and `<FleetBar>` (S10: … custody ·
Mesh · fleet · message rate · bell; the Keys button is at the rail's foot since OD42 3), the comment giving way to it, in
the form R2 gives it (`mesh`, `crowding?.mesh ?? 'full'` from `useStripForms`, below):
```tsx
{f.meshText !== '' && (
  <button
    type="button"
    className={`mesh${f.meshAttention ? ' attention' : ''}`}
    data-testid="mesh"
    data-form={mesh}
    title={f.meshTitle}
    aria-label={mesh === 'icon' ? f.meshText : undefined}
    onClick={() => openPanel('drones')}
  >
    {mesh === 'icon' ? (
      // R2's fourth step: one glyph and the groups out, the full text on the tooltip and in the accessible name.
      <>
        <MeshIcon />
        {f.meshGroups > 0 && <span>{f.meshGroups}</span>}
      </>
    ) : (
      <>
        {f.meshAttention && <AttentionIcon />}
        <span>{mesh === 'compact' ? f.meshCompact : f.meshText}</span>
      </>
    )}
  </button>
)}
```
with `openPanel`, which `Hud.tsx` already imports from `./ToolRail` for the bell (M1.5c Task 7, S10), and
`MeshIcon` added to its import from `./icons` (`AttentionIcon` is imported there already, for the bell's level).
`openPanel('drones')` opens the Drones list and keeps it open (a second click changes nothing, the search kept), and at
the laptop's size a card in the slot gives way first by M1.5c's one card-in-slot rule (`cardInSlot`). The click writes no
rule of its own. It is a native `button`, so Space presses it where the keyboard brought the focus and plays and pauses
where a click did, as every strip button (`pressesSpace`, OD44's keys; `keys.ts` unchanged).

**The strip's crowding rule (R2, Global Constraints; landed with M1.5d, S10).** M1.5d wrote R2 as one pure function,
`ui/stripLayout.ts`, with the Mesh's two steps (3, compact; 4, icon) already in it and OD42 3's last step (5, the exercise
name leaves the strip); this task writes no second rule. It passes the Mesh's measured forms in and reads the Mesh's
form out:
- **The twins.** `Hud.tsx` renders the Mesh's three forms in hidden measuring twins inside the strip, as the message rate's
  twin is (`aria-hidden`, out of the row: `app.css`'s `.status-strip .message-rate-twin { position: absolute;
  visibility: hidden; pointer-events: none; }` gains a `.mesh-twin` beside it), each the readout's own markup in that form
  (the full text, the compact text, the icon form's glyph and count), so a group going out changes their widths with the
  readout's. `useStripForms(compact)` reads them where it reads the rate's twin (`twinRef`), each twin's width plus the
  strip's `columnGap`, and passes `mesh: { full, compact, icon }` to `stripLayout` in place of `mesh: null` (`Hud.tsx:246`
  at `bced299`), `null` while no MESH row has come (`f.meshText === ''`). It keeps its one `ResizeObserver` and its one
  `MutationObserver`, both on the strip, which already sees the twins' words change (`subtree`, `characterData`):
  `stripLayout.test.ts`'s source test pins exactly that, so no twin is observed on its own (a resize loop). The Mesh
  button carries **no** `data-strip="fixed"`, so it is neither counted in `fixed` nor squeezed: it takes `flex: none` in
  its own rule (`.status-strip .mesh`, below), and its gap comes with its measured widths. Chrome only: no store write, no
  canvas frame (Render on demand).
- **Measure first.** With the readout and its twins built, measure in Chromium, in the laptop's strip test's state (Valley
  Watch seed 1 at T+04:20 replayed from T+04:21, the state M1.5 design §3.2 records) and in R2's reference widths (a
  two-digit bell, the Keys button at the rail: `railFull` 1,233.3 px and `railCompact` 1,178.7 px in
  `stripLayout.test.ts`), the Mesh's three forms in the strip's 13 px Plex Sans (the full with one group out, `Mesh 46/50 ·
  1 group out`; the compact, `Mesh 46/50`; the icon form), each with its gap. Put them in the commit message beside the
  stand-ins they replace (148.0, 70.7 and about 31 px, each plus 24 px: `{ full: 172, compact: 94.7, icon: 55 }`), and
  restate every breakpoint and test width from them (R2, Global Constraints).
- **The icon form**: one glyph and the count of groups out (none at 0), about 31 px, in the readout's level ink; its full
  text on its tooltip and in its accessible name, so it is still read out, as the folded message rate is (this plan's
  reading of R2's "live-region text": the readout has no `aria-live` region of its own, and a group falling silent is
  already said politely by its comms row, Task 12). `MeshIcon` joins `ui/icons.tsx`, stroked as its icons are (design
  §4.12). Which glyph the icon form shows while amber, the mesh glyph in the attention ink or the attention triangle in its
  place (R2 keeps the readout's level ink and shape in about 31 px, room for one glyph, not two), is asked of a fresh
  `design-lead` before the strip's code, with the measured widths and that reading; the code above assumes the mesh glyph.
- **Tests.** `stripLayout.test.ts` (M1.5d's) takes the measured forms in place of its stand-in `mesh` (`{ full: 172,
  compact: 94.7, icon: 55 }`) and restates each Mesh case from them: with the Keys button at the rail (`railFull`,
  `railCompact`), either side (±1 px) of each breakpoint the measured forms give, the exercise whole above its first cut
  and cut below it, to its floor; the message rate folded only with the exercise at its floor, **at 1500 px and over too**
  (the rate's fold in the full layout, which no M1.5d test reached: the carry of 2026-10-06 07:15 (a)); the Mesh compact
  only with the rate folded; its icon form only where the compact one does not fit; the exercise gone only where even the
  icon form would leave it under its floor, never a stub (OD42 3); no part but the exercise ever narrower than its form.
  **The non-monotonic Mesh across 1500 px** (the controller's ruling on M1.5d Task 7's review, carry (b)): at 1500 px and
  just below it, each width's forms a pure function of the width, the Mesh fuller just below 1500 px where the compact
  layout's short DTG and name free the room, pinned at the measured widths (the test M1.5d wrote at R2's stand-ins,
  restated). **At 1280 px** (OD42 3, carry of 2026-10-08): every form with a two-digit bell (`railCompact`), the forms R2
  gives there pinned exactly (with the stand-ins: the name gone, the Mesh's icon form, nothing short), and 1366, 1499, 1500
  and 1550 px pinned as well. The test widths are restated from the measured forms, never kept from the stand-ins.
  In the browser no test is added (CI time is tight, Global Constraints); M1.5d's two strip tests learn the Mesh:
  - **"the laptop's strip"** (Valley Watch, `Mesh 50/50`, no group out, so its full and compact forms read the same
    words): `fit()`'s `named` gains `['mesh', '[data-testid="mesh"]']` between custody and fleet, and `S10` and `WIDE`
    gain `'mesh'` there; `r2(width)`'s `yielding` list gains the Mesh and `mesh-twin` (it fails any child that is neither
    yielding nor `data-strip="fixed"` with `flex: none`), and its problems gain the Mesh's twins never shown, the Mesh
    `data-form` the strip's R2 forms give (no part but the exercise narrower than its form), and the Mesh short of its full
    form only with the rate folded; its fixed rule `rateForm === (w >= 1500 ? 'shown' : 'folded')` becomes R2's (folded
    below 1500 px; at 1500 px and over folded only with the exercise at its floor), since with the Mesh the full layout
    folds the rate at 1500 px in this state by the measured widths; each fixed expectation R2 now decides becomes R2's
    (the expectations `cut: false` at 1600 and 1500 px; the premise that `firstCut` lies below 1500 px and over 1,440 px,
    which the Mesh's width moves above 1500 px, restated from the measured widths as a premise, never dropped; `order:
    WIDE` where the rate folds); and it logs the Mesh's form beside each width's reading (`r2Read`);
  - **"the strip at 1280 × 720"**: `read()`'s `padding` leaves out the Mesh's twins as it leaves out `.message-rate-twin`,
    and records the Mesh's `data-form`, logged beside the exercise's; no stub, nothing in the padding and `keysInStrip`
    false, as before, with the Mesh in the strip.
  Each read waits for the strip to settle (`settled`, `expect.poll`), as both tests do, so neither rests on how fast a
  runner draws (Global Constraints, browser tests). Valley Watch's strip reaches only the Mesh's full and icon forms;
  Task 13's contested test reaches every form, the compact among them, with a group out, at widths read from the page.

`app.css`: the readout is a button reset as `.custody-figure` is (no border, no background, no padding, `cursor:
pointer`), in the strip's quiet segment type, Plex Sans tabular:
`.status-strip .mesh { flex: none; border: none; background: none; padding: 0; display: inline-flex; gap: 6px; align-items: center; font-variant-numeric: tabular-nums; cursor: pointer; }`
(`flex: none` in its own rule: it carries no `data-strip="fixed"`, so `.status-strip > [data-strip='fixed']` does not
reach it), `.status-strip .mesh-twin` beside `.message-rate-twin`, and `.status-strip .mesh.attention { color:
var(--attention); }` (7.35:1 on `--panel`, above 1472H's 6:1 for text; `readability.test.ts` pins it).

`types.ts`: `ScenarioFile` gains `mast?: { height_m: number; up_at_s: number }`.
`symbolGeometry.ts` appends, after `group-anchor`, `{ name: 'ground-station-mast', shapes: [...stationShapes(),
...mastBadge()], attention: [], halo: true, backed: true, sidc: SIDC.station }` (S5): M1.5c's installation frame plus a
mast in the NE slot in the frame's ink. `mastBadge()` returns **one open path** (M1.5c's collinearity rule rejects a
separate vertical stalk, a bare two-point stroke), drawn at `LINE_PX.badge`: it starts at the stalk's foot
`(BADGE_NE[0], BADGE_NE[1] + 5)`, runs straight up to the ring's bottom `(BADGE_NE[0], BADGE_NE[1] − 2)`, then goes once
around the ring (center `(BADGE_NE[0], BADGE_NE[1] − 3.5)`, radius 1.5, 25 points at 15 degree steps from the bottom, the
last on the first) and ends there. The visible result is the same: a stalk `BADGE_PX` tall with a 3 px ring at its top.
The cell has exactly one shape more than `ground-station` (`SYMBOLS[cellOf('ground-station-mast')].shapes.length ===
SYMBOLS[cellOf('ground-station')].shapes.length + 1`), that shape is not collinear (its points do not lie on one
line) and has more than two points, and its ink box is inside the NE badge box. `slotMaps.ts`: the station's `mast up` becomes
`...live('M2a', 'atlas', cellOf('ground-station-mast'), cellOf('ground-station'))`, pinned by its own expectation in
`slotMaps.test.ts` (Step 1; the frame-ink badge branch of "each live condition changes its symbol inside its own slot"
checks its geometry). The two pins of the atlas conditions drawn now (S5) learn it: `slotMaps.test.ts`'s list gains
`['station: mast up', 'ne', 'ground-station-mast', 'ground-station']` after `station: ground station`, its count against a
base becomes nine, and `readability.spec.ts`'s slot-map sprites `toHaveLength(9)`. `symbolGeometry.test.ts`'s width-role
rule classes the mast's one path as `badge`:
`spec.name === 'ground-station-mast' && i >= SYMBOLS[cellOf('ground-station')].shapes.length ? 'badge'`, before its
other branches; its atlas test's open strokes gain the path's two passes, `2 * (4 + 2 + 4 + 2 + 4 + 1)`.
`Symbols.tsx`: `writeSymbols`' `station` parameter (M1.5c's sync point B4 keeps the parameter list, `w, c, s, station, f,
hover, named, phase, alerts` at `478fd83` and at `bced299`, M1.5c Task 8 having appended `alerts` after `phase`) becomes a
`StationAnchor`, `Anchor & { mastM: number | null }`, the scenario's mast height or null without a mast, built in
`Symbols`' `station` memo from `session.scenario.mast?.height_m ?? null`. The station takes the mast cell, and its mark's
`value` the height, while `station.mastM !== null && c.mesh[MESH.antenna] >= station.mastM` (`c` the display frame: its
MESH row is zeros under View as, so no mast is drawn there):
`w.put(station.x, station.y, station.z, up ? CELL.stationMast : CELL.station, s.friendly, focusAlpha(f, false), MARK.station, 0, 0, 0, up ? station.mastM : 0);`
(`CELL.stationMast` is `cellOf('ground-station-mast')`; `put`'s argument order is unchanged at `478fd83`). The mast adds no
three.js object or tag: its cell draws through `Symbols`' one instanced mesh (Global Constraints, "The scene's own
canvas").
`labels.ts`:
```ts
/** The ground station's label (U12): `GS`, and `MAST 90 M` beneath it while its tethered mast is up (a map amplifier, C14). */
export function stationLabel(mastM: number | null): LabelText {
  return { line1: 'GS', mono: true, line2: mastM === null ? '' : `MAST ${Math.round(mastM)} M`, tone: 'plain', priority: PRIORITY.station };
}
```
`LabelLayer.tsx`'s fixed `station` text gives way to `stationLabel(m.value[k] > 0 ? m.value[k] : null)`, and
`newLabelState`'s `station` literal (`LabelLayer.tsx:203` at `bced299`) becomes `stationLabel(null)`, so the station's
words have one source. The Mono use moves with it: `fontCoverage.test.ts`'s per-file count for `ui/labels.ts` grows by one
and for `ui/LabelLayer.tsx` (3 at `bced299`) falls by one, each comment saying so; the text, `GS`, stays in the Mono list
(`newLabelState(() => 0).station.line1`).

Run: `cd web && npm run lint && npm run typecheck && npm test`, then
`npm run build && READABILITY=1 npx playwright test --grep "@readability the slot maps" --workers=1`, then
`npx playwright test e2e/smoke.spec.ts -g "laptop's strip|strip at 1280" --workers=1` three times beside a second browser
running the smoke suite (re-time each budget from the slowest, by the loaded rule its comment keeps), and the full smoke
and a11y suites once at the task's end (OD40).
Expected: PASS; the nine slot-map sprites name `station: mast up` with pixels inside its NE slot and none outside; both
strip tests keep R2's order at every width they open, and log each part's form, the Mesh's among them.

- [ ] **Step 3: Commit**

```bash
git add web/src/ui/meshText.ts web/src/ui/meshText.test.ts web/src/ui/stripLayout.test.ts web/src/ui/icons.tsx web/e2e/smoke.spec.ts web/src/ui/Hud.tsx web/src/ui/Hud.test.ts web/src/ui/labels.ts web/src/ui/labels.test.ts web/src/ui/LabelLayer.tsx web/src/ui/app.css web/src/scene/symbolGeometry.ts web/src/scene/symbolGeometry.test.ts web/src/scene/slotMaps.ts web/src/scene/slotMaps.test.ts web/src/scene/Symbols.tsx web/src/scene/Symbols.test.ts web/src/transport/types.ts web/src/readability.test.ts web/src/fontCoverage.test.ts web/e2e/readability.spec.ts
git commit -m "feat(web): the status strip's Mesh readout, amber after 30 s of silence, opening the Drones list, its three forms measured from twins into the strip's one crowding rule; the ground station shows its mast once it is up"
```
(`stripLayout.ts` is staged only if a measured form showed the landed rule wrong and the controller ruled a change.)

---

### Task 9: The Drones list's Out of contact group, and the station's and roster cards

Design §4.8: "M2a adds Out of contact first". M2 §9 and D12: a selected silent drone's card is frozen at its
last heartbeat under `Out of contact · last 0:42 — as last heard at the station`, its footprint at the
station's position for it; its live record only in View as (U8). OD28 (U2): a drone the station has never heard is a
`NO REPORT` row in the same group, with a roster card and nothing to fly to. A heard drone's card gains a RADIO
section. The cards render inside M1.5b's `DronePanel` (S1), so they keep its focusable heading, its lens caption
(`Operator picture`; `D37's own record` under View as), its actions and the laptop's slot rule (S2) unchanged. The
station and roster cards and the Out of contact group are Picture and Truth only (Lenses): under View as the card is the
viewed drone's own record (D12) and the list lists no `NO REPORT` row. **SYNC S3** (landed): the footprint extends M1.5b's
`footprintAnswer`.

**Lane:** main (`m2a-ui`), after Task 8. SYNC S1, S2, S3.

**Files:**
- Create: `web/src/ui/stationCard.ts`, `stationCard.test.ts`; generated `web/src/transport/fixtures/fleet-groups.json`.
- Modify: `web/src/ui/{lists.ts,lists.test.ts,ListPanel.tsx,Panel.tsx,Card.tsx,DronePanel.tsx,cardText.ts,cardText.test.ts,
  trackCard.ts,useSelectionQuery.ts,useSelectionQuery.test.ts,keys.ts,keys.test.ts,app.css}`,
  `web/src/state/{store.ts,store.test.ts,queryRule.ts,queryRule.test.ts}`, `web/src/scene/{contact.ts,pace.ts,pace.test.ts,
  Footprint.tsx,viewLens.test.ts}`, `web/src/transport/contract.test.ts`, `web/src/readability.test.ts` (the figure-cadence
  pins: the third `usePolledQuery` caller and the station card's sample), `web/src/fontCoverage.test.ts` (Mono uses
  counted), `crates/skein-cli/src/fixtures.rs` (`fleet-groups.json`).

**Interfaces:**
- Consumes: `contactOf`, `rowSilent`, `rowGroup`, `rowActivity` (Task 5); `droneCell(state, true)` and the
  `friendly-silent` ink (Task 6); `MESH_ATTENTION_S`, `listedNeverHeard` (Task 8); `decodeStationDrone`,
  `QueryResults.station` (Task 4); `FleetGroupFile`, `Fleet::{group_of, count}`, `FleetSpec`, `Policy` (Task 1);
  `usePolledQuery` (its rate `QUERY_HZ`, 2 Hz, by default: M1.5d's D4 named it apart from `FIGURE_HZ`), `selectionWatch` (the selection, `seeks` and,
  since M1.5d, `playing`), `queriedDrone`, `answersFor`, `sameAnswer`, `usableInfo`, and M1.5d's `answersKey`,
  `AnswersState` and `standsStill` (`state/queryRule.ts`); `useSampled(read, hz, same, resampleOn)`; M1.5c's `ageClock` and
  `lensName` (S6); M1.5b's card (S1: `CardHead`, `Facts`, `Fact`, `CardSection`, `CardActions`, `altitudeFact`,
  `motionText`, `EYEBROW`, `CHIP`, `CenterOnIcon`, the `view-as`, `center-on` and `show-footprint` actions, the
  `aria-disabled` pattern and `.btn.quiet[aria-disabled='true']`; `trackCard.ts`'s module-local `positionFact`) and slot
  (S2: `Panel.tsx`'s `stepRows` stepping, `closeCard`, `returnTo`, `focusReturned`, `handBack`, `rescuesFocus`); M1.5b's
  footprint (S3: `footprintAnswer`, `FootprintState`, `drawsFootprint`, `Footprint({ session })`, `fieldOfRegardM`,
  `heightAt`).
- Produces: `lensContact(lens, contact, id)` (`scene/contact.ts`: a drone's contact as the lens shows it, the one rule);
  the Drones list's `out` group (silent rows, then `NO REPORT` rows); `ListRow.go: FlyGoal | null`, `ListRow.flyNote?`,
  `ListRow.chip?`; `RowIcon`'s `'friendly-silent'` ink; `NO_POSITION`, `noPosition(selection, lens, contact)`;
  `Facts`'s `testId` prop; `positionFact(e, n, frame, format)` exported from `cardText.ts` (M1.5b's, moved: every card's
  Position fact); the store's `stationInfo`, `setStationInfo`; `useStationQuery()`; `stationCard(info, s, session)`,
  `stationBanner(info, hz)`, `radioFacts(info, hz)`, `lastReportFact(info, hz)`, `rosterCard(id, session)`,
  `fleetGroupOf(fleet, id)`, `ROSTER_CLASS`; `stationAnswersKey(s, drone)` (`state/queryRule.ts`, the station card's
  resample key, beside `answersKey`); the `fleet-groups.json` fixture (`Fleet::group_of`'s ids to groups);
  `FootprintState` with `'stationInfo'`, `footprintAnswer(s): FootprintAnswer | null`, `FootprintAnswer`,
  `isStationRecord(a)`, `footprintCenter(a, terrain)`.

- [ ] **Step 1: Write the failing tests**

`lists.test.ts` (its `cache` helper gains CONTACT rows and the mesh):
```ts
test('Out of contact comes first: each silent drone by group, how long since heard and what it was doing; then each drone never heard, NO REPORT, with nothing to fly to (OD28)', () => {
  const c = cache([]);
  setFleet(c, [[1, 100, 100, 400, 0.3], [2, 900, 900, 400, 42], [3, 950, 950, 300, 12]], [250, 250, 150], [0, 0, 0]);
  c.contact.set([1, 0, 3, -1, -1, 1, 0, 2, 1, 3, -1, -1, 1, 2, 3, 1, 2, -1, -1, 0, 2]);
  c.contactCount = 3;
  c.mesh.set([1, 5, 1, 42, 2]);
  const m = droneModel(c, [], 1000, 10, 'picture');
  const out = m.groups[0];
  expect(out.title).toBe('Out of contact');
  expect(out.rows.map((r) => `${r.name} ${r.chip ?? r.status} ${r.attention}`)).toEqual(['D2 last 0:42 · was holding true', 'D3 last 0:12 · was searching false', 'D4 NO REPORT false', 'D5 NO REPORT false']);
  expect(out.rows.map((r) => r.icon)).toEqual([
    { cell: droneCell('custody', true), ink: 'friendly-silent' },
    { cell: droneCell('search', true), ink: 'friendly-silent' },
    { cell: droneCell('search', true), ink: 'friendly-silent' },
    { cell: droneCell('search', true), ink: 'friendly-silent' },
  ]);
  expect(out.rows.slice(2).map((r) => [r.go, r.flyNote, r.aside, r.select])).toEqual([
    [null, NO_POSITION, '', { kind: 'drone', id: 4 }],
    [null, NO_POSITION, '', { kind: 'drone', id: 5 }],
  ]);
  expect(out.rows.slice(0, 2).every((r) => r.go !== null)).toBe(true);
  expect([m.count, m.note]).toEqual([5, null]);
});

test("in a run's first contact time no drone is listed NO REPORT: MESH counts none silent yet (L-15)", () => {
  const c = cache([]);
  c.contactCount = 0;
  c.mesh.set([0, 5, 0, 0, 2]);
  const rows = droneModel(c, [], 5, 10, 'picture').groups.flatMap((g) => g.rows);
  expect(rows.filter((r) => r.chip === 'NO REPORT')).toEqual([]);
});

test('only a drone the station never heard has no position to center on, and only outside View as (OD28)', () => {
  const contact = new Float32Array([1, 0, 3, -1, -1, 1, 0, 2, 1, 3, -1, -1, 1, 2]);
  const at = (id: number, lens: Lens) => noPosition({ kind: 'drone', id }, lens, contact);
  expect([at(4, 'picture'), at(4, 'truth'), at(2, 'picture'), at(1, 'truth'), at(4, 'view'), noPosition(null, 'picture', contact)]).toEqual([true, true, false, false, false, false]);
  // The one contact-by-lens rule beneath it, the cards', the footprint's and the live query's: the station's outside
  // View as, `heard` under it (the viewed drone knows itself).
  expect([lensContact('picture', contact, 2), lensContact('truth', contact, 1), lensContact('picture', contact, 4), lensContact('view', contact, 2), lensContact('view', contact, 4)]).toEqual(['silent', 'heard', 'never', 'heard', 'heard']);
});
```
(`lensContact` from `../scene/contact`.)
Create `web/src/ui/stationCard.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeStationDrone } from '../transport/decode';
import type { FleetGroupFile } from '../transport/types';
import { ROSTER_CLASS, fleetGroupOf, radioFacts, rosterCard, stationBanner, stationCard } from './stationCard';

const [silent, heard] = (JSON.parse(readFileSync(new URL('../transport/fixtures/station-drone.json', import.meta.url), 'utf8')) as unknown[]).map((v) => decodeStationDrone(v));
const fleet = [
  { count: 36, launch_center: { e: 5115, n: 5115 }, launch_radius: 300, policy: 'custody' as const },
  { count: 14, launch_center: { e: 2000, n: 8000 }, launch_radius: 150 },
];
const session = { tickHz: 10, terrain: { header: { cols: 1024, rows: 1024, cell_m: 10, height_scale_m: 0.1, height_offset_m: 471 } as never, heights: new Uint16Array(1024 * 1024) }, scenario: { ground_station: { e: 5115, n: 5115 }, fleet } };

describe("a silent drone's card is the station's record, frozen (M2 §9, D12, U8)", () => {
  test('the banner, in the past tense and sentence case, with how long since it was heard', () => {
    expect(stationBanner(silent, 10)).toBe('Out of contact · last 0:42 — as last heard at the station');
  });

  test("its summary and facts are its last heartbeat's: the slot by its own name, the station heard when", () => {
    const card = stationCard(silent, { coordFormat: 'mgrs' }, session);
    expect(card.summary).toBe('When last heard, at T+05:18, it was holding D12·#3. It had heard the station at T+05:17.');
    expect(card.facts.map((f) => f.label)).toEqual(['Position', 'Altitude', 'Speed', 'Task', 'Heard GS', 'Last report']);
    expect(card.facts.find((f) => f.label === 'Last report')!.value).toBe('T+05:18 · 0:42 ago');
  });

  test("a heard drone's RADIO section says when it last heard the station; its last report is M1.5b's own sixth fact, not repeated", () => {
    expect(radioFacts(heard, 10).map((f) => `${f.label}: ${f.value}`)).toEqual(['Heard GS: T+05:59']);
  });
});

describe("a never-heard drone's card holds roster facts only (OD28)", () => {
  test('its class and the tasking the scenario gives its fleet group; no position, no report', () => {
    const card = rosterCard(44, session);
    expect(card.summary).toBe('No report from D44 yet: the station knows it from the roster alone.');
    expect(card.facts.map((f) => `${f.label}: ${f.value}`)).toEqual([`Class: ${ROSTER_CLASS}`, 'Tasking: patrol · fleet group 2 of 2', 'Last report: none']);
    expect(rosterCard(3, session).facts[1].value).toBe('custody · fleet group 1 of 2');
    expect(rosterCard(3, { scenario: { fleet: fleet[0] } }).facts[1].value).toBe('custody');
  });

  test("each id's fleet group is the engine's (`Fleet::group_of`, through the `fleet-groups.json` fixture, D23)", () => {
    const pinned = JSON.parse(readFileSync(new URL('../transport/fixtures/fleet-groups.json', import.meta.url), 'utf8')) as { fleet: FleetGroupFile[]; groups: (number | null)[] };
    // Two groups of 3 and 2, ids 0 to 6: none outside the fleet, then group order.
    expect(pinned.groups).toEqual([null, 0, 0, 0, 1, 1, null]);
    expect(pinned.groups.map((_, id) => fleetGroupOf(pinned.fleet, id)?.index ?? null)).toEqual(pinned.groups);
  });
});
```
`cardText.test.ts` (M1.5b's track-card `positionFact`, moved here so every card's Position fact has one source):
```ts
test("every card's Position fact comes from one function, a coordinate set in Plex Mono: without a UTM frame, the tile's own meters", () => {
  expect(positionFact(10230, 10230, null, 'mgrs')).toEqual({ label: 'Position', value: 'E 10230 m N 10230 m', mono: true });
});
```
(`positionFact` joins the file's import from `./cardText`; `E 10230 m N 10230 m` is `localText(10230, 10230)`, as
`fontCoverage.test.ts` pins it.) `contract.test.ts`: `DECODERS` gains `'fleet-groups.json': fleetGroups`, with
```ts
/**
 * Fleet groups (D23): a two-group fleet and each id's group by `Fleet::group_of`, ids 0 to N + 1. The app decodes no
 * such file: the roster card's `fleetGroupOf` is held to it (`stationCard.test.ts`).
 */
const fleetGroups = (raw: unknown) => {
  const r = raw as { fleet: unknown; groups: unknown };
  if (!Array.isArray(r.fleet) || !Array.isArray(r.groups)) throw new Error('fleet-groups: expected a list of groups and a group per id');
  return { fleet: r.fleet, groups: r.groups };
};
```
`store.test.ts`:
```ts
test("the station card is dropped by a seek frame and a new selection, and an answer again for the same drone and tick draws nothing", () => {
  const s = useStore.getState();
  s.setStationInfo(stationFixture(37, 3600));
  s.receiveFrame(frame(3700, { ticksStepped: 0 }), 0);
  expect(useStore.getState().stationInfo).toBeNull();
  s.setStationInfo(stationFixture(37, 3700));
  s.select({ kind: 'drone', id: 5 });
  expect(useStore.getState().stationInfo).toBeNull();
  const prev = useStore.getState();
  const next = { ...prev, stationInfo: stationFixture(5, 3700) };
  const again = { ...next, stationInfo: stationFixture(5, 3700) };
  expect(drawnChange(next as SkeinState, prev)).toBe(true);
  expect(drawnChange(again as SkeinState, next as SkeinState)).toBe(false);
});
```
(`stationFixture(id, tick)` returns the silent fixture with those two fields.) `useSelectionQuery.test.ts`: with drone 2
selected and `curr.contact` holding 1 heard and 2 silent, the live query's subject is null in Picture and Truth and 2
under View as; with drone 4 (no row) selected, null; with drone 1, 1 (D12: the named exception only while heard, so a
silent drone's live record never enters the store outside View as). `keys.test.ts`: `f` with drone 4 selected and no
CONTACT row for it shows the notice `D4: no position reported` and asks for no fly (the landed `F` test, `keys.test.ts`'s
"F centers on the selection…", shows the pattern: `press('f')`, then `flight.asked`). `queryRule.test.ts` (M1.5d's D4: a
card's words once a second, read again at once when its answers change): `stationAnswersKey(s, 37)` changes when the
station's answer for D37 first becomes drawable (`answersFor`), for another drone's answer, at a landed seek (`seeks`)
and at a lens switch, and while playback stands still (`standsStill`) at the pause, at a frame landing after it and when
the answer for the tick shown lands; playing, a later answer about the same drone changes nothing (its words wait for the
next read). `readability.test.ts`'s figure-cadence tests learn the station card (Step 4): the `usePolledQuery` callers read
`['ui/LensSwitch.tsx: 4 arguments', 'ui/useSelectionQuery.ts: 4 arguments', 'ui/useSelectionQuery.ts: 4 arguments']`, every
one at the default `QUERY_HZ`; `ui/DronePanel.tsx`'s rates read `['useSampled FIGURE_HZ', 'useSampled FIGURE_HZ']`, the
drone card's first in the file (the card test reads the file's first `useSampled` as the drone card's, and its one
`answersKey(` call stays one); and the card test's live-selector check names `stationInfo` beside `droneInfo|usableInfo|
cardInfo`, so the station's record reaches a card only through its sample. `viewLens.test.ts` (M2 §10's new
poison cases, D12, OD28; `cardSession` there gains the `fleet` above), through M1.5b's `footprintAnswer` as Step 4
extends it (S3):
```ts
describe("a silent drone's card and footprint come from the station's record alone (M2 §10, D12)", () => {
  const silentCurr = (): Frame => ({ ...poisoned(100), contact: new Float32Array([1, 0, 3, 777, 1, 1, 0, 2, 1, 3, -1, -1, 1, 2, 3, 0, 2, -1, -1, 0, 0]) });
  // Its live record at the frame's tick, every place a sentinel.
  const live = { ...info, id: 2, tick: 100, pos: { e: S[0], n: S[1], u: S[2] }, footprint: [777, 778] };
  const silentFixture = decodeStationDrone((JSON.parse(readFileSync(new URL('../transport/fixtures/station-drone.json', import.meta.url), 'utf8')) as unknown[])[0]);
  const { header } = cardSession.terrain;
  const stationSession = { ...cardSession, terrain: { header, heights: new Uint16Array(header.cols * header.rows) } };
  const answer = (lens: Lens, curr: Frame, droneInfo: DroneInfo | null, stationInfo: StationDroneInfo | null, id = 2, showFootprint = true) =>
    footprintAnswer({ lens, selection: { kind: 'drone', id }, showFootprint, droneInfo, stationInfo, curr });

  test('its live record, poisoned, reaches neither the card nor the footprint in Picture or Truth', () => {
    const station = { ...silentFixture, id: 2, tick: 100, footprint: [41, 42] };
    for (const lens of ['picture', 'truth'] as const) expect(answer(lens, silentCurr(), live, station)?.footprint).toEqual([41, 42]);
    // The store's own record, so `useStore(footprintAnswer)` sees one identity per answer, and its ring stands where the
    // station holds the drone (`picture_pos`), never at the live record's sentinel position.
    const drawn = answer('picture', silentCurr(), live, station)!;
    expect([drawn === station, isStationRecord(drawn), footprintCenter(drawn, stationSession.terrain).e]).toEqual([true, true, station.picture_pos.e]);
    expect(JSON.stringify(stationCard(station, { coordFormat: 'mgrs' }, stationSession))).not.toMatch(/123456|65432|98765|777/);
  });

  test('a hidden footprint is drawn for no drone, silent or heard: the showFootprint gate stands', () => {
    const station = { ...silentFixture, id: 2, tick: 100, footprint: [41, 42] };
    expect(answer('picture', silentCurr(), live, station, 2, false)).toBeNull();
    expect(answer('picture', { ...silentCurr(), contact: new Float32Array([2, 0, 3, 777, 1, 1, 0]) }, live, null, 2, false)).toBeNull();
  });

  test("a never-heard drone's card reads no record at all, and it has no footprint (OD28)", () => {
    expect(answer('picture', silentCurr(), { ...live, id: 9 }, null, 9)).toBeNull();
    expect(JSON.stringify(rosterCard(9, stationSession))).not.toMatch(/123456|65432|98765|777/);
  });

  test('a heard drone keeps its live footprint (the named exception, while heard); View as draws none', () => {
    const heardCurr = { ...silentCurr(), contact: new Float32Array([2, 0, 3, 777, 1, 1, 0]) };
    expect(answer('picture', heardCurr, live, null)?.footprint).toEqual([777, 778]);
    expect(answer('view', heardCurr, live, null)).toBeNull();
  });
});
```
Run: `cd web && npm test -- lists stationCard cardText store viewLens useSelectionQuery keys queryRule readability`
Expected: FAIL: the group, module, store key, guard, `lensContact`, the exported `positionFact`, the `fleet-groups.json`
fixture, `stationAnswersKey`, the station card's sample and `footprintAnswer`'s station branch are missing.

The fixture is the engine's. `crates/skein-cli/src/fixtures.rs` gains (importing `Fleet`, `FleetSpec` and `Policy` from
`skein_engine::scenario`), and `web_fixtures()` lists `("fleet-groups.json", pretty(&fleet_groups()))`:
```rust
/// Fleet groups (D23): a two-group fleet and each id's group by `Fleet::group_of`, ids 0 to N + 1 (`None` outside the
/// fleet). The web's `fleetGroupOf`, which the roster card's tasking reads, is held to it.
fn fleet_groups() -> serde_json::Value {
    let group = |count: u32, policy: Policy| FleetSpec {
        count,
        launch_center: Vec2::new(5115.0, 5115.0),
        launch_radius: 300.0,
        policy,
    };
    let fleet = Fleet::Groups(vec![group(3, Policy::Custody), group(2, Policy::Patrol)]);
    let groups: Vec<Option<usize>> = (0..=fleet.count() + 1).map(|id| fleet.group_of(id)).collect();
    serde_json::json!({ "fleet": fleet, "groups": groups })
}
```
Run: `cargo run --release -p skein-cli -- web-fixtures --out web/src/transport/fixtures && cargo test -p skein-cli
committed_web_fixtures && cd web && npm test -- contract`
Expected: PASS: the fixture is written and current, and `contract.test.ts` decodes it.

- [ ] **Step 2: The list**

`scene/contact.ts` gains the one rule for "this drone's contact, as the lens shows it", which `noPosition`,
`selectedDrone`, `DronePanel`'s choice of card and `footprintAnswer` read (D12, OD28), with `import type { Lens } from
'../state/store';`:
```ts
/**
 * Drone `id`'s contact as the lens shows it (D12, OD28): the station's (`contactOf`) in Picture and Truth; under View as
 * the viewed drone knows itself, so `heard`. Pure.
 */
export function lensContact(lens: Lens, contact: Float32Array, id: number): 'heard' | 'silent' | 'never' {
  return lens === 'view' ? 'heard' : contactOf(contact, id);
}
```
(`stationSubject`, Step 3, reads no contact: the station's card is asked for the selected drone in Picture and Truth
whatever its contact, since a heard drone's card shows its Radio section from it; its lens gate stays its own.)

`lists.ts`:
- `RowIcon`'s ink gains `'friendly-silent'` (the token's name, as `friendly` and `truth` are).
- `ListRow.go` becomes `FlyGoal | null` ("null: the row has no position to fly to, and `flyNote` says why (OD28)");
  `ListRow` gains `flyNote?: string` and `chip?: string` ("a status chip shown in the status's place: `NO REPORT`").
- ```ts
  /** Why a drone the station never heard cannot be flown to (OD28): the reason on its row, its card's disabled actions and `F`'s notice. */
  export const NO_POSITION = 'No position reported';

  /** Whether `selection` is a drone with no position to center on: never heard by the station, outside View as (OD28). */
  export function noPosition(selection: Selection | null, lens: Lens, contact: Float32Array): boolean {
    return selection?.kind === 'drone' && lensContact(lens, contact, selection.id) === 'never';
  }

  /** What a silent drone was doing when last heard, by its last activity (no track: a silent drone has no link, `holdingOf`). */
  const WAS: Readonly<Record<DroneState, string>> = { custody: 'was holding', handover: 'was handing over', search: 'was searching', idle: 'was idle' };
  ```
`droneModel(c, events, tick, hz)` (`lists.ts:255` at `bced299`) gains a fifth argument, `lens: Lens = 'picture'`, which
`modelOf` (`ListPanel.tsx:106`, `droneModel(c, s.lens === 'view' ? [] : s.events, tick, session.tickHz)`) passes as
`s.lens`. In the row loop, once `row` is built (`:273`, with M1.5d's `hover: select`, which a silent row keeps: its ring
stands at the symbol the station holds) and before it is pushed into its group (`:274`):
```ts
    if (rowSilent(c, i)) {
      const age = c.fleet[i * FLEET_STRIDE + FLEET.age];
      out.push({ group: rowGroup(c, i), row: { ...row, icon: { cell: droneCell(state, true), ink: 'friendly-silent' }, status: `last ${ageClock(age)} · ${WAS[state]}`, attention: age >= MESH_ATTENTION_S } });
      continue;
    }
```
with `const out: { group: number; row: ListRow }[] = []`, sorted by `(group, id)`. After the loop, outside View as, the
drones the station never heard (OD28), by id, by Task 8's one rule, `listedNeverHeard`: named only once MESH counts one
silent, so 50 rows do not flash `NO REPORT` at each start (pre-flight L-15):
```ts
  const roster = lens === 'view' ? [] : listedNeverHeard(c.mesh, c.contact.subarray(0, c.contactCount * CONTACT_STRIDE)).map(
    (id): ListRow => ({ key: `drone:${id}`, select: { kind: 'drone', id }, go: null, flyNote: NO_POSITION, icon: { cell: droneCell('search', true), ink: 'friendly-silent' }, name: `D${id}`, mono: true, status: '', chip: 'NO REPORT', attention: false, aside: '', truth: null, number: null, ids: [] }),
  );
```
(A roster row carries no `hover` (`ListRow.hover?`, M1.5d's E9), as a lost track's row carries none: a drone never heard
has no symbol to ring, nor any place for the hover chevron to point to.)
The first group is `{ id: 'out', title: 'Out of contact', rows: [...out.map((o) => o.row), ...roster] }`. `count` is
`lens === 'view' ? c.fleetCount : c.mesh[MESH.fleet] || c.fleetCount`; `note` stays null. (M1.5c Task 6's header count,
`countText` in `ListPanel.tsx`, counts a search's rows less Truth's ghosts and the lost rows, `isGhost` and `isLost` by
key: a `NO REPORT` row, keyed `drone:44`, is a listed drone and counts, so a search reads `n of N` over the whole
roster.) (The icon of a row never heard is the drone's baseline frame, hollow, with the badge: the `NO REPORT` chip, not
the fill, says what it is.) The roster
row is a new Mono use (`mono: true`, its name `D44`, the Drones list's `D12` form already in the Mono list), so
`fontCoverage.test.ts`'s per-file count for `ui/lists.ts` grows by one, its comment naming the `NO REPORT` row.

`ListPanel.tsx`'s `Row` (`:448` at `bced299`, a `role="option"` button of the list's listbox): the click reads
`if (row.select) select(row.select); if (row.go !== null) flyTo(row.select ? { kind: 'selection' } : row.go);`;
the row's `title` takes `row.flyNote` when set; `row.chip` renders in the status's place as
`<span className="chip neutral" data-testid="row-chip">{row.chip}</span>`; `RowMark` passes `friendly-silent` to
`SymbolGlyph` (Task 6 named it). The row stays one of `keys.ts`'s roving controls (`ROVING`, OD44): Enter or a click
selects it, and Space plays and pauses there, selecting nothing, so a `NO REPORT` row needs no key of its own.
`Panel.tsx`'s slot stepping (S2): after `s.select(to.select)`, it flies only when `to.go !== null` (`Panel.tsx:189–194`
at `478fd83` and at `bced299`: M1.5c Task 7 reworked `handBack` for its slot panels, finding the rail's button by
`railButtonOf` and typing the open panel a `SlotPanel`, and left the stepping as it was: `stepRows`, then
`s.select(to.select)` and `flyTo({ kind: 'selection' })`).
`keys.ts`'s `f`: when `noPosition(s.selection, s.lens, s.curr?.contact ?? EMPTY)`, it shows `D${id}: no position
reported` (`showToast`) and flies nowhere. `app.css`: `.list-row .chip` fits the 28 px row.

- [ ] **Step 3: The store and the poller**

`store.ts`:
```ts
  /**
   * The station's card for the selected drone (the `station` query, 2 Hz, Picture and Truth): what it last heard from it
   * (M2 §9, D12). Drawn only by `answersFor`; a seek frame and a new selection drop it.
   */
  stationInfo: StationDroneInfo | null;
  setStationInfo(info: StationDroneInfo | null): void;
```
initialized `null`, `setStationInfo: (stationInfo) => set({ stationInfo })`; `receiveFrame`'s snap spread (`store.ts:568`
at `bced299`) and `select` (`:638`) add `stationInfo: null`; `setSession` resets it. `pace.ts`'s `drawnChange` adds,
beside the `droneInfo` rule (`pace.ts:121`): `if (key === 'stationInfo' && sameAnswer(next.stationInfo, prev.stationInfo)) continue;`
(`stationInfo` is drawn: the footprint reads it). `pace.test.ts`'s tripwire lists it in `DRAWN`, and the per-key loop that
skips `droneInfo` and `viewResult` (their `sameAnswer` rule, `:162`) skips it too, its own case beside theirs.
`useSelectionQuery.ts`:
```ts
/** The drone whose station card is asked for: the selected drone in Picture and Truth; none under View as, which shows its own record (D12). */
const stationSubject = (): number | null => {
  const { selection, lens } = useStore.getState();
  return selection?.kind === 'drone' && lens !== 'view' ? selection.id : null;
};

const setStationInfo = (info: QueryResults['station'] | null) => useStore.getState().setStationInfo(info);

/** Keep the store's `stationInfo` current for the selected drone (U8). */
export function useStationQuery(): void {
  usePolledQuery('station', stationSubject, setStationInfo, selectionWatch);
}
```
mounted beside `useSelectionQuery()` in `Panel.tsx` (`:135` at `bced299`), where M1.5b mounts the live query. It passes
no rate, so it polls at `usePolledQuery`'s default `QUERY_HZ`, as every drone query does (`readability.test.ts` pins the
callers, Step 1), and it watches `selectionWatch`, so a pause or play asks again at once, as the drone card's query does
(M1.5d Task 12d B4). `selectedDrone` (`useSelectionQuery.ts:146`) asks nothing for a drone the station does not hear,
outside View as:
```ts
const selectedDrone = () => {
  const { selection, curr, lens } = useStore.getState();
  // D12: outside View as only a heard drone has a live card and footprint, so a silent or never-heard drone's record is never asked for.
  if (selection?.kind === 'drone' && curr && lensContact(lens, curr.contact, selection.id) !== 'heard') return null;
  return queriedDrone(selection, curr?.links);
};
```
(A selected track's custodian comes from the station's links, so it is heard by construction.)

- [ ] **Step 4: The cards**

Create `web/src/ui/stationCard.ts`:
```ts
import { heightAt } from '../scene/coords';
import { ACTIVITY_CODE, droneState, type DroneState } from '../transport/frame';
import type { Activity, FleetGroupFile, StationDroneInfo, TerrainHeader, Vec2 } from '../transport/types';
import type { Fact } from './Card';
import { altitudeFact, motionText, positionFact } from './cardText';
import { formatClock } from './format';
import { ageClock } from './labels';
import { type CoordFormat, utmFrameOf } from './mgrs';
import { lensName } from './trackNames';

export interface StationCard {
  activity: Activity;
  banner: string;
  summary: string;
  facts: Fact[];
}

export interface StationCardSession {
  tickHz: number;
  terrain: { header: TerrainHeader; heights: Uint16Array };
  scenario: { ground_station: Vec2 };
}

/** What a drone is, by its SIDC (2525D: friend, air, military vertical-takeoff UAV), in words: the roster's class. */
export const ROSTER_CLASS = 'Friend air · UAV, vertical takeoff';

const TASK: Readonly<Record<DroneState, string>> = { custody: 'holding a slot', handover: 'handing a slot over', search: 'searching', idle: 'idle' };
const ago = (info: StationDroneInfo, hz: number) => ageClock((info.tick - info.reported_tick) / hz);

/**
 * What its last heartbeat said it was doing: its slot, else its activity. The slot is named by M1.5c's one track namer
 * (`lensName`, S6) with no station number: a silent drone's slot is matched to no operator track (`held_track` is null),
 * so the namer gives its own identity, `D12·#3`. The card is Picture and Truth only.
 */
function taskOf(info: StationDroneInfo): string {
  if (info.held) return `${info.held.handover ? 'handing over' : 'holding'} ${lensName(false)(info.held.slot.track, null)}`;
  return TASK[droneState(ACTIVITY_CODE[info.activity])];
}

/** The banner over a silent drone's card (M2 §9, D12), in the past tense; sentence case, as cards are (C14). */
export function stationBanner(info: StationDroneInfo, hz: number): string {
  return `Out of contact · last ${ago(info, hz)} — as last heard at the station`;
}

/**
 * When it last heard the station, as its last heartbeat reported: a heard drone's RADIO section, whose last report is
 * already M1.5b's sixth fact (so not repeated), and a silent card's second-last fact.
 */
export function radioFacts(info: StationDroneInfo, hz: number): Fact[] {
  return [{ label: 'Heard GS', value: info.heard_station === null ? 'never' : formatClock(info.heard_station, hz), title: 'When this drone last heard the ground station, as its last heartbeat reported' }];
}

/** A silent card's last fact: when the station last heard it, and how long ago. */
export function lastReportFact(info: StationDroneInfo, hz: number): Fact {
  return { label: 'Last report', value: `${formatClock(info.reported_tick, hz)} · ${ago(info, hz)} ago`, testId: 'last-report' };
}

/** A silent drone's card from the station's record alone (D12): its last heartbeat's fields, frozen. Pure. */
export function stationCard(info: StationDroneInfo, s: { coordFormat: CoordFormat }, session: StationCardSession): StationCard {
  const hz = session.tickHz;
  const frame = utmFrameOf(session.terrain.header);
  const ground = heightAt(session.terrain.header, session.terrain.heights, info.pos.e, info.pos.n);
  const heardGs = info.heard_station === null ? 'never' : formatClock(info.heard_station, hz);
  return {
    activity: info.activity,
    banner: stationBanner(info, hz),
    summary: `When last heard, at ${formatClock(info.reported_tick, hz)}, it was ${taskOf(info)}. It had heard the station at ${heardGs}.`,
    facts: [
      positionFact(info.pos.e, info.pos.n, frame, s.coordFormat),
      { label: 'Altitude', value: altitudeFact(info.pos.u - ground, info.pos.u) },
      { label: 'Speed', value: motionText(Math.hypot(info.vel.e, info.vel.n), (Math.atan2(info.vel.e, info.vel.n) * 180) / Math.PI) },
      { label: 'Task', value: taskOf(info) },
      ...radioFacts(info, hz),
      lastReportFact(info, hz),
    ],
  };
}

/** Drone `id`'s fleet group in the scenario's roster (ids from 1, in group order, D23), its 0-based index and the group count; null outside the fleet. */
export function fleetGroupOf(fleet: FleetGroupFile | FleetGroupFile[], id: number): { index: number; of: number; group: FleetGroupFile } | null {
  const groups = Array.isArray(fleet) ? fleet : [fleet];
  let end = 0;
  for (let i = 0; i < groups.length; i++) {
    end += groups[i].count;
    if (id >= 1 && id <= end) return { index: i, of: groups.length, group: groups[i] };
  }
  return null;
}

/**
 * A never-heard drone's card (OD28): roster facts only, from the scenario, the station's plan of its own fleet: its class
 * and the tasking its fleet group was given (the group's policy, `patrol` when the file names none). It takes no record,
 * so no drone truth can reach it. Pure.
 */
export function rosterCard(id: number, session: { scenario: { fleet: FleetGroupFile | FleetGroupFile[] } }): { summary: string; facts: Fact[] } {
  const g = fleetGroupOf(session.scenario.fleet, id);
  const policy = g?.group.policy ?? 'patrol';
  const tasking = g === null ? 'not in the roster' : g.of === 1 ? policy : `${policy} · fleet group ${g.index + 1} of ${g.of}`;
  return {
    summary: `No report from D${id} yet: the station knows it from the roster alone.`,
    facts: [
      { label: 'Class', value: ROSTER_CLASS },
      { label: 'Tasking', value: tasking, title: "Its fleet group's policy in the scenario: what it was sent to do, not what it does now" },
      { label: 'Last report', value: 'none', testId: 'last-report' },
    ],
  };
}
```
(The fixture's `reported_tick` 3180 reads `T+05:18`, its `heard_station` 3170 `T+05:17`.)

`cardText.ts` (S1): M1.5b's module-local `positionFact` moves here from `trackCard.ts`, exported, so every card's Position
fact has one source (the drone card's copy of its expression goes too):
```ts
/** The Position fact, a coordinate set in Plex Mono (design §4.2, F8): MGRS or latitude and longitude, else the tile's own. */
export function positionFact(e: number, n: number, frame: UtmFrame | null, format: CoordFormat): Fact {
  return { label: 'Position', value: frame ? gridText(e, n, frame, format) : localText(e, n), mono: true };
}
```
with `import type { Fact } from './Card';` and `import { type CoordFormat, type UtmFrame, gridText, localText } from
'./mgrs';`. `trackCard.ts` imports it in place of its own (its two calls unchanged), and `DronePanel.tsx`'s first fact
becomes `positionFact(info.pos.e, info.pos.n, frame, s.coordFormat)`; drop an import either file no longer reads. The
Mono use moves: `fontCoverage.test.ts`'s per-file counts for `ui/DronePanel.tsx` and `ui/trackCard.ts` each fall by one
(an entry at 0 goes), and `ui/cardText.ts` enters at 1, its comment naming every card's Position fact.

`Card.tsx` (S1): `Facts` gains `testId = 'facts'` (its `dl`'s test id), so a card with two grids names each.

`DronePanel.tsx` (S1, S2) chooses by the engine frame's contact for the selected drone, as the lens shows it:
`const contact = useStore((s) => (s.curr ? lensContact(s.lens, s.curr.contact, id) : 'heard'));` (a string, so a frame
re-renders the panel only when it changes). Each branch is a component of its own (`SilentCard`,
`RosterCard`, and M1.5b's body as `HeardCard`, which keeps the landed `DronePanel` body word for word, its `answersKey`
and its `useSampled` call the first in the file), so no hook is called conditionally, and keeps M1.5b's parts and words:
- **silent:** the station card, its words and facts read once a second as the drone card's are (D4; S1), the station's
  answer reaching it through that sample alone, never a live selector:
  ```ts
  const answers = useStore((s) => stationAnswersKey(s, id));
  const sampled = useSampled(
    () => {
      const s = useStore.getState();
      return { info: s.stationInfo?.id === id && answersFor(s.stationInfo.tick, s.curr) ? s.stationInfo : null };
    },
    FIGURE_HZ,
    shallowEqual,
    answers,
  );
  ```
  with `stationAnswersKey` in `state/queryRule.ts` beside `answersKey`, which it follows:
  ```ts
  /**
   * Which station answer the station card shows (D4, as `answersKey` is the drone card's): the lens, whether the station's
   * answer about `drone` may be drawn with `curr` (`answersFor`), the seeks landed, and, while playback stands still
   * (`standsStill`), the landed tick and whether the answer is for it. A change reads the card's words again at once, so
   * `asking the station…` ends as the first answer lands and a landed seek shows at once; playing, a later answer about the
   * same drone waits for the card's next read.
   */
  export function stationAnswersKey(s: Pick<AnswersState, 'lens' | 'curr' | 'seeks' | 'playing' | 'landed' | 'session'> & { stationInfo: StationDroneInfo | null }, drone: number): string {
    const info = s.stationInfo !== null && s.stationInfo.id === drone && answersFor(s.stationInfo.tick, s.curr) ? s.stationInfo : null;
    const still = standsStill(s) ? `:${s.landed}:${info?.tick === s.landed ? 1 : 0}` : '';
    return `${s.lens}:${info === null ? -1 : drone}:${s.seeks}${still}`;
  }
  ```
  `CardHead` with `glyph={<SymbolGlyph cell={droneCell(state, true)} ink="friendly-silent" size={28} />}`, `D37`,
  `EYEBROW`, the chips `<span className="chip neutral" data-testid="contact-chip">OUT OF CONTACT</span>` and the
  activity chip in the text ink (`<span className="chip neutral" data-testid="activity">{CHIP[activity]}</span>`: what it
  was doing, so the only blue on the card head is the glyph's silent tone, OD22; M1.5b's `chip custody` would fill it in
  the full friendly ink), `fresh` `last report T+05:18`; then
  `<p className="card-banner" data-testid="contact-banner">` with the banner; the summary (`data-testid="summary"`);
  `Facts`; no WHY, KNOWS or FILTER (the live record is View as's alone; `factorsOpen` is untouched, so Show factors stays
  as the operator left it for the next heard drone); `CardActions` with M1.5b's three: `View as D37`, `Center on` (to the
  symbol where the station holds it) and `Footprint` (the station's cells). Until the first answer, the header with
  `fresh="asking the station…"`.
- **never (OD28):** the roster card. `CardHead` with the `droneCell('search', true)` glyph in `friendly-silent`, `D44`,
  `EYEBROW`, the chip `<span className="chip neutral" data-testid="contact-chip">NO REPORT</span>`, no `fresh` (no record
  to date); the summary; `Facts` of `rosterCard(id, session)`; `CardActions`: `View as D44` as M1.5b's; `Center on` and
  `Footprint` with M1.5b's pattern for a control that cannot act (S1: Footprint under View as), never `disabled`, which
  would drop the focus to the page and show no tooltip in most browsers (the final review's I-1):
  ```tsx
  <button type="button" className="btn quiet" data-testid="center-on" aria-disabled={true} aria-label={`Center on D${id}: no position reported`} title={NO_POSITION} onClick={() => {}}>
    <CenterOnIcon /> Center on
  </button>
  <button type="button" className="btn quiet" data-testid="show-footprint" aria-disabled={true} aria-pressed={false} title={NO_POSITION} onClick={() => {}}>
    Footprint
  </button>
  ```
  (pressed, each does nothing and keeps the focus; styled by M1.5b's `.btn.quiet[aria-disabled='true']`).
- **heard:** M1.5b's card unchanged, plus, after Filter, `<CardSection title="Radio"><Facts facts={radioFacts(station, hz)} testId="radio-facts" /></CardSection>`
  once the station answers for this drone at the frame's tick: `Heard GS` alone, since `Last report` is already M1.5b's
  sixth fact. The station's answer comes through the card's own sample: its `read` gains `station: s.stationInfo?.id ===
  id && answersFor(s.stationInfo.tick, s.curr) ? s.stationInfo : null`, read at `FIGURE_HZ` with the rest (a text
  figure; the first read after it lands shows it), never a live selector, which the cadence test's widened check refuses. Under the radio its WHY can name cells by areas the drone has not received yet; the note that would say
  so is carried to M2c (U8).
- **The swap.** A frame that turns the selected drone silent (or heard) swaps `HeardCard` for `SilentCard`, unmounting a
  focused action button; M1.5b's `rescuesFocus` (S2) hands the focus to the card's `h2`, not the page. Task 13's contested
  smoke test checks it in the browser (the unit suite has no DOM).
The panel's caption (`panelCaption`) reads `Operator picture` for the station and roster cards in Picture and Truth, which
is whose record they are; in the list slot (S2) both take the slot with the back control, back returns the focus to
the row (`data-sel="drone:37"`, `"drone:44"`), and Esc or close to the opener, with no change to `Panel.tsx` beyond the
stepping rule of Step 2.

`app.css`: `.card-banner { margin: 16px 0 0; padding: 8px; border-left: var(--line-rule) solid var(--attention);
background: var(--panel-raised); }` (the words in text ink; the amber edge is the cue, as ruling 6 keeps
severity inks off words).

`Footprint.tsx` (SYNC S3, landed at `3684c3e`; the M1.5b ledger: "M2a swaps footprintAnswer(s)"): M1.5b's
`footprintAnswer` is extended, not replaced, so its gates stand (a drone selection, `drawsFootprint(lens)`,
`showFootprint`, an answer the frame may draw). It returns the store's own record, never a new object, so
`useStore(footprintAnswer)` sees one identity per answer (zustand 5 compares a selector's result by identity):
```ts
/** What the footprint reads of the store. */
export type FootprintState = Pick<SkeinState, 'lens' | 'selection' | 'showFootprint' | 'droneInfo' | 'stationInfo' | 'curr'>;

/** The record a footprint is drawn from: a heard drone's own query, or a silent drone's station record (D12). */
export type FootprintAnswer = DroneInfo | StationDroneInfo;

/** Whether an answer is the station's record of a silent drone (it carries the station's position for it). */
export const isStationRecord = (a: FootprintAnswer): a is StationDroneInfo => 'picture_pos' in a;

/**
 * The record the footprint draws (design §4.6 F19; M2 §9, §10, D12), in Picture and Truth, while the footprint is shown and
 * a drone is selected: a heard drone's live query (the named exception, while heard; `usableInfo`), a silent drone's
 * station record with a frame at or after the tick it answers for (`answersFor`), and nothing for a drone the station
 * never heard (OD28: no position). Under View as none. Null for none.
 */
export function footprintAnswer(s: FootprintState): FootprintAnswer | null {
  const sel = s.selection;
  if (!drawsFootprint(s.lens) || sel?.kind !== 'drone' || !s.showFootprint || !s.curr) return null;
  const contact = lensContact(s.lens, s.curr.contact, sel.id);
  if (contact === 'heard') return s.droneInfo?.id === sel.id ? usableInfo(s.droneInfo, s.curr) : null;
  if (contact === 'silent') return s.stationInfo?.id === sel.id && answersFor(s.stationInfo.tick, s.curr) ? s.stationInfo : null;
  return null;
}

/**
 * Where the field of regard stands and from how high: a heard drone at its own position and height above the ground; a
 * silent one where the station holds it (`picture_pos`), its height over the tile there.
 */
export function footprintCenter(a: FootprintAnswer, terrain: { header: TerrainHeader; heights: Uint16Array }): { e: number; n: number; agl: number } {
  if (!isStationRecord(a)) return { e: a.pos.e, n: a.pos.n, agl: a.agl };
  const p = a.picture_pos;
  return { e: p.e, n: p.n, agl: p.u - heightAt(terrain.header, terrain.heights, p.e, p.n) };
}
```
`Footprint` keeps its rebuild rule (`Footprint.tsx:117` at `bced299`: `sameAnswer(info, res.drawn) && res.drawnFor ===
session`), `res.drawn` typed `FootprintAnswer | null | undefined`: it skips an answer again for the same drone and tick of
the same kind in the same session (`sameAnswer(info, res.drawn)`, `res.drawnFor === session` and, both present,
`isStationRecord(info) === isStationRecord(res.drawn)`, so a drone that falls silent at the tick its live answer was asked
for still redraws from the station's record). M1.5d's premixed `FOOTPRINT_STYLES` (D11) draw the station's cells and ring
as they draw a heard drone's. The cells read `info?.footprint` as before; the ring reads
`const at = info ? footprintCenter(info, session.terrain) : null;`, its radius `fieldOfRegardM(session.sensor, at.agl)` and
its points about `(at.e, at.n)`. `footprintCenter` is pure and position-independent, as `outlineLoops` is (S3).

Run: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test -p skein-cli && cd web &&
npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add crates/skein-cli/src/fixtures.rs web/src/transport/fixtures/fleet-groups.json web/src/transport/contract.test.ts web/src/ui/stationCard.ts web/src/ui/stationCard.test.ts web/src/ui/lists.ts web/src/ui/lists.test.ts web/src/ui/ListPanel.tsx web/src/ui/Panel.tsx web/src/ui/Card.tsx web/src/ui/DronePanel.tsx web/src/ui/cardText.ts web/src/ui/cardText.test.ts web/src/ui/trackCard.ts web/src/ui/useSelectionQuery.ts web/src/ui/useSelectionQuery.test.ts web/src/ui/keys.ts web/src/ui/keys.test.ts web/src/ui/app.css web/src/state/store.ts web/src/state/store.test.ts web/src/state/queryRule.ts web/src/state/queryRule.test.ts web/src/scene/contact.ts web/src/scene/pace.ts web/src/scene/pace.test.ts web/src/scene/Footprint.tsx web/src/scene/viewLens.test.ts web/src/readability.test.ts web/src/fontCoverage.test.ts
git commit -m "feat(web): the Drones list's Out of contact group: silent drones by group, and drones never heard as NO REPORT rows with roster cards and nothing to fly to (OD28); a silent drone's card frozen at its last heartbeat 'as last heard at the station', its footprint at the station's position; its live record only in View as (D12)"
```

---

### Task 10: Truth's drone ghosts

U1: the Truth lens adds, for each drone the station does not hear, its true position: the friendly-air frame
hollow and solid in `--truth`, labeled `D37` over `TRUE POSITION`, with an error line to its held symbol.
Picture holds them where it last heard them; Truth shows them carrying on (moment 3). Picture never draws one:
it keeps no drone layer (Task 5); View as neither (it follows `frameCache.lens`).

**Lane:** main (`m2a-ui`), after Task 9. SYNC S5, S8.

**Files:**
- Modify: `web/src/scene/{symbolGeometry.ts,symbolGeometry.test.ts,Symbols.tsx,Symbols.test.ts,marks.ts,TruthLens.tsx,
  TruthLens.test.ts,sceneStats.ts}`, `web/src/ui/{labels.ts,labels.test.ts,labelKeys.ts,LabelLayer.tsx,LabelLayer.test.ts}`,
  `web/src/fontCoverage.test.ts` (a Mono use counted).

**Interfaces:**
- Consumes: the drone layer under Truth (`c.drones`, `c.droneCount`); `CONTACT`, `contactCount`;
  `rowSilent`; `LINE_PX.symbolGhost`; `errorLinesInto`; M1.5c's `archPoints()` (S5); M1.5c's `layers.errorLines`
  toggle, which `TruthLens` reads in its frame loop for the vehicles' error lines (`useStore.getState().layers.errorLines`:
  off, nothing computed, sent or drawn), and `sceneStats.errorLineSegments`, what its sets drew (S8, C13; M1.5c Task 13,
  landed at `8d2417e`); `disposeWideLines` in `TruthLens`' unmount cleanup;
  M1.5c Task 11's Truth salience as landed at `478fd83` (`writeSymbols`' two vehicle-ghost loops, `GHOST_UNTRACKED`,
  `PRIORITY.untracked`, `countsHidden`); `SkeinCanvas`'s registered classes (Global Constraints, "The scene's own
  canvas").
- Produces: the cell `drone-ghost`; `MARK.droneGhost` (7, after M1.5c Task 8's `MARK.lost` 5 and Task 7's `MARK.group`
  6); `KEY.droneGhost` (10, after Task 7's `KEY.group` 9, below M1.5d's `KEY.grid` 11); `droneGhostLabel(id)`; `droneErrorLinesInto(full, dim,
  counts, c, f)`; `drawErrorLines(res, c, f, s, width, height)`, `TruthLens`' frame step.

- [ ] **Step 1: Write the failing tests**

`TruthLens.test.ts`:
```ts
test("Truth joins each silent drone's held symbol to its true position; a heard or never-heard drone has no line (U1)", () => {
  const c = newFrameCache();
  // Drones 1–3 true at (10, 0), (500, 500), (900, 0); the station holds 1 heard at (12, 0) and 2 silent at (300, 300); 3 never heard.
  c.drones.set([10, 0, 400, 0, 0, 3, 500, 500, 400, 0, 0, 3, 900, 0, 400, 0, 0, 2]);
  c.droneCount = 3;
  c.fleet.set([1, 12, 0, 400, 0.2, 2, 300, 300, 400, 42]);
  c.fleetCount = 2;
  c.contact.set([1, 0, 3, -1, -1, 1, 0, 2, 1, 3, -1, -1, 1, 2]);
  c.contactCount = 2;
  const full = new Float32Array(60);
  const n = droneErrorLinesInto(full, new Float32Array(60), { full: 0, dim: 0 }, c, newFocus());
  expect(n.full).toBe(1);
  expect([...full.subarray(0, 6)]).toEqual([500, 400, -500, 300, 400, -300]);
});
```
`labels.test.ts`: `expect(droneGhostLabel(37)).toEqual({ line1: 'D37', mono: true, line2: 'TRUE POSITION',
tone: 'truth', priority: PRIORITY.ghost })`. `Symbols.test.ts`: the same cache in Truth puts two
`MARK.droneGhost` marks, for drones 2 and 3, at their true positions in `cellOf('drone-ghost')` tinted
`truth`; with `droneCount` 0 (Picture) none.

Run: `cd web && npm test -- TruthLens labels Symbols`
Expected: FAIL: the function, label and cell are missing.

- [ ] **Step 2: Implement**

`symbolGeometry.ts` appends, after `ground-station-mast`, `{ name: 'drone-ghost', shapes: [shape(archPoints(),
{ closed: false, width: LINE_PX.symbolGhost })], attention: [], halo: true, backed: false, sidc: null }` (S5: the drone
cells' arch, hollow, solid; no SIDC, as M1.5c's ghosts have none: the evaluator's mark is no entity).
`symbolGeometry.test.ts`'s width-role rule classes it as the vehicle ghost is: `spec.name === 'ghost' || spec.name ===
'drone-ghost' ? 'symbolGhost'`, and its atlas test's open strokes gain the arch's two passes, `2 * (4 + 2 + 4 + 2 + 4 + 1 +
1)`; the readability test's "no two drone states" check already leaves `drone-ghost` out (Task 6). `marks.ts`:
`MARK.droneGhost = 7` (`a` the drone's id; its `state` 0: `GHOST_UNTRACKED` is `MARK.ghost`'s, M1.5c Task 11's, the only
ghost bit since its minor round removed `GHOST_RELATED`); neither `pick` nor `pickUnder` takes it, so a click on a drone ghost (behind `mapClick`'s drawing gate,
M1.5c Task 8) selects nothing and `mapClick` needs no change;
`MAX_MARKS` adds `MAX_DRONES`, one mark per ghost, as `SYMBOL_CAPACITY` adds one instance per ghost (below): `put`
records no mark once `MAX_MARKS` are taken, which would drop a ghost's label. `Symbols.tsx`, `writeSymbols`, after the
tracked vehicle ghosts' loop, the first, beneath the picture (M1.5c Task 11 split the vehicle ghosts: the tracked ones
first, the untracked ones in the bold cell after the lost marks, over every picture symbol; a drone ghost is the poorer
layer, as a tracked ghost is, and goes with the first):
```ts
  // Truth's drone ghosts (U1): each drone the station does not hear (silent, or never heard), at its true position, hollow in
  // the truth gray. Only Truth's display frame holds the drone layer (`displayFrame`), so no other lens draws one.
  if (c.droneCount > 0) {
    s.heard.fill(0, 0, c.droneCount + 1);
    for (let i = 0; i < c.contactCount; i++) if (!rowSilent(c, i)) s.heard[c.contact[i * CONTACT_STRIDE + CONTACT.id]] = 1;
    for (let d = 0; d < c.droneCount; d++) {
      const id = d + 1;
      if (s.heard[id] === 1) continue;
      const o = d * DRONE_STRIDE;
      w.put(c.drones[o + DRONE.e], c.drones[o + DRONE.u], -c.drones[o + DRONE.n], CELL.droneGhost, s.truth, focusAlpha(f, droneRelated(f, id)), MARK.droneGhost, id);
    }
  }
```
with `heard: new Uint8Array(MAX_DRONES + 1)` in the scratch and `SYMBOL_CAPACITY` growing by `MAX_DRONES`.
`Symbols.test.ts`'s worst case learns the ghosts: its full frame (every drone silent since Task 7) holds Truth's drone
layer, `droneCount` `MAX_DRONES`, so every drone also has its ghost; its capacity expectation gains `+ MAX_DRONES`,
`count(MARK.droneGhost)` is `MAX_DRONES`, and `marks.count` stays equal to `MAX_MARKS`, now grown by the same. The ghosts,
drawn before the station, leave the tail M1.5c Task 11's test reads from the end of the marks (the newest lost marks,
then every untracked vehicle's ghost) as it is, and the last instance still the last pulse.
`labels.ts`:
```ts
/** A drone ghost's label (U1): its id, `TRUE POSITION` (a map amplifier, C14), in the truth gray at the lowest priority, as a vehicle ghost's. */
export function droneGhostLabel(id: number): LabelText {
  return { line1: `D${id}`, mono: true, line2: 'TRUE POSITION', tone: 'truth', priority: PRIORITY.ghost };
}
```
and `LabelLayer.tsx` labels `MARK.droneGhost` with it (never dimmed, as M1.5c Task 11 made a vehicle ghost's name),
by the tracked vehicle ghosts' tier rule: it leaves the far tier to the operator picture's alerts (`if (tier === 'far')
continue;`, as a tracked ghost's `tier === 'far' && !untracked`), so only an untracked vehicle's ghost keeps its label
there. It goes under its own key: `labelKeys.ts` gains `droneGhost: 10 * KEY_SPAN`, after Task 7's `group` and below
M1.5d's `grid` (11), the range its comment keeps for it, and the label's key is `KEY.droneGhost` plus the drone's id. Never `KEY.ghost`, whose range holds the vehicle ghosts by vehicle index (and their
`TEXT_UNTRACKED` text keys, M1.5c Task 11), nor `KEY.drone`, which a silent drone's own label (`LAST 0:42`) holds: drone 5's
ghost and vehicle 5's, or drone 5's two labels, would share a remembered slot and a cached text. `labelTarget` and
`alertTarget` take no such key, so a click on the label selects nothing, as on its mark. At `PRIORITY.ghost` the label
is neither a hidden alert (`countsHidden`) nor counted among the untracked vehicles (`writeLabels` counts the shown labels
at `PRIORITY.untracked`, and `collectLabels` the `MARK.ghost` marks with `GHOST_UNTRACKED`): the lens bar's `not in
picture` count stays the vehicles'. `LabelLayer.test.ts` pins both, beside its `tiers` tests: in one Truth frame with
drone 5 silent (its own `LAST 0:42` label), drone 5's ghost and vehicle 5's tracked ghost, the near and middle tiers show
three labels under three distinct keys (`KEY.drone + 5`, `KEY.droneGhost + 5`, `KEY.ghost + 5`), and the far tier shows
neither ghost's label. It is a new Mono use, so `fontCoverage.test.ts`'s per-file count for `ui/labels.ts`
grows by one, its comment naming the drone ghost's label (line 1 `D37`, the drone's form, already in the Mono list).
`TruthLens.tsx`:
```ts
/**
 * Truth's drone error lines (U1): from each silent drone's true position (the drone layer) to where the station holds it
 * (its fleet row), at the drones' heights; split by the selection as the vehicles' are. Allocates nothing.
 */
export function droneErrorLinesInto(full: Float32Array, dim: Float32Array, counts: ErrorLineCounts, c: FrameCache, f: Focus): ErrorLineCounts {
  counts.full = 0;
  counts.dim = 0;
  for (let i = 0; i < c.fleetCount; i++) {
    if (!rowSilent(c, i)) continue;
    const id = c.fleet[i * FLEET_STRIDE + FLEET.id];
    if (id < 1 || id > c.droneCount) continue;
    const strong = focusAlpha(f, droneRelated(f, id)) === 1;
    const out = strong ? full : dim;
    const k = strong ? counts.full : counts.dim;
    if ((k + 1) * 6 > out.length) continue;
    const t = (id - 1) * DRONE_STRIDE;
    const o = i * FLEET_STRIDE;
    const at = k * 6;
    out[at] = c.drones[t + DRONE.e];
    out[at + 1] = c.drones[t + DRONE.u];
    out[at + 2] = -c.drones[t + DRONE.n];
    out[at + 3] = c.fleet[o + FLEET.e];
    out[at + 4] = c.fleet[o + FLEET.u];
    out[at + 5] = -c.fleet[o + FLEET.n];
    if (strong) counts.full++;
    else counts.dim++;
  }
  return counts;
}
```
`TruthLens` draws them in two more wide-line sets of `MAX_DRONES` in `ERROR_LINE_STYLE` (and its dim twin), each written
as `<primitive object={set.line} />` beside its two (Global Constraints, "The scene's own canvas") and freed in its
unmount cleanup with them, shown only while `layers.errorLines` is on, read where `TruthLens` reads it for the vehicles'
error lines (C13): one toggle, one Layers row, for every error line Truth draws. (The pure `droneErrorLinesInto` stays
ungated; the gate sits beside the vehicles'.) M1.5c Task 13 put the vehicles' gate in the component's frame loop, which
the unit suite cannot mount, and pinned it by `layers.test.ts`'s source check (each layer reads its own toggle) and the
three-lenses smoke test (`errorLineSegments` 0 with the box unchecked). This task moves the frame loop's body into an
exported pure step, as M1.5c Task 12 did with `drawTrails`: `drawErrorLines(res, c, f, s: Pick<SkeinState, 'layers'>,
width, height)` writes, uploads and shows all four sets while `s.layers.errorLines` is on, else shows 0 and computes
nothing, and sets `sceneStats.errorLineSegments` to all four sets' drawn count (its doc comment in `sceneStats.ts` saying
so; the three-lenses check then covers the drone lines too, with no new browser check); `useFrame` calls it with `useStore.getState()`, which keeps the source check's
`layers.errorLines` read. `TruthLens.test.ts` runs it in Node on real wide lines, as `Trails.test.ts` runs `drawTrails`:
with the silent drone of the test above and `errorLines` on, the drone sets draw its one segment and
`sceneStats.errorLineSegments` counts it; off, every set draws 0 and so does the count.

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add web/src/scene/symbolGeometry.ts web/src/scene/symbolGeometry.test.ts web/src/scene/Symbols.tsx web/src/scene/Symbols.test.ts web/src/scene/marks.ts web/src/scene/TruthLens.tsx web/src/scene/TruthLens.test.ts web/src/scene/sceneStats.ts web/src/ui/labels.ts web/src/ui/labels.test.ts web/src/ui/labelKeys.ts web/src/ui/LabelLayer.tsx web/src/ui/LabelLayer.test.ts web/src/fontCoverage.test.ts
git commit -m "feat(web): the Truth lens shows each drone the station does not hear at its true position, joined to where the picture holds it"
```

---

### Task 11: The Comms layer in Truth (`C`)

M2 §9 and D1: in M2a the Comms layer draws the true links in the Truth lens only, with F41's cues: weak
dotted, one-way solid with a chevron toward the end that hears; healthy links only where they touch the
selected drone (D25). A cut row is read by its flag 8 first (Review Focus 3) and drawn only where it touches
the selection, as a broken line; the lens bar counts the rest (U7). Weak links are drawn whole, in a dashed wide-line set
(M1.5c Task 12's dynamic dash, S8), never as per-frame dot segments. The layer is `layers.comms`, the toggle M2a adds to
M1.5c's `layerToggles.ts` (S8), not a store key of its own, with its Layers row in the Truth group; it follows
`frameCache.lens`, so Picture and View as draw no true link. The URL flags `?lens=truth`, `?comms=1` and `?at=<s>` apply at session start (U14). M2 §9's far-tier omission of
links inside one count badge is not built here (U5: carried to M2b).

**Lane:** main (`m2a-ui`), after Task 10. SYNC S8. The design-lead rules on F41's two inks before Step 3 (below).

**Files:**
- Create: `web/src/scene/radioLinks.ts`, `radioLinks.test.ts`, `Comms.tsx`.
- Create: `web/src/startParams.test.ts` (none at `bced299`; `startParams.ts` holds `DEFAULT_SCENARIO` and
  `startParams(search)`, the scenario and seed).
- Modify: `web/src/scene/{frameCache.ts,lineWidths.ts,sceneStats.ts,viewLens.test.ts,trackState.test.ts,
  trackState.readers.test.ts,Scene.tsx}`, `web/src/ui/{layerToggles.ts,layers.ts,layers.test.ts,keys.ts,keys.test.ts,
  LensSwitch.tsx,LensSwitch.test.ts,StageChrome.tsx,app.css}`, `web/src/state/store.test.ts`, `web/src/startParams.ts`,
  `web/src/App.tsx`; `web/src/scene/GroupOutlines.tsx` only if the design-lead rules (b) or (c) in Step 3. (The Comms
  row lands here with its toggle, not in Task 12: since M1.5c Task 13, `layers.test.ts` holds `LAYER_DEFAULTS` equal to
  the toggled rows and every default on, so the toggle cannot land without its row and its test.)

**Interfaces:**
- Consumes: `RADIO_LINK`, `RADIO_FLAG`, `RADIO_LINK_STRIDE`; the station's anchor (`Symbols`' `station`);
  `view.mpp`; `focus`; M1.5c's `LayerToggle` and `LAYER_DEFAULTS` (`ui/layerToggles.ts`, re-exported by `layers.ts`),
  `layerGroups`' Truth group and its module-local `line`, the store's `layers` (drawn) and `toggleLayer`, `setSession`
  restoring the defaults (S8, landed with M1.5c Task 13); M1.5c Task 12's `WideLineStyle.dash` with `dynamicDash` and
  `segmentDistancesInto` (each run of joined segments measured from its older end) and `scaleDashes` (S8, landed);
  `disposeWideLines`; `StageChrome.tsx`'s lens bar (landed; `StageChrome.tsx:191–204` at `bced299`: `LensSwitch`, the
  `lens-tag`, then in Truth the count) and
  M1.5c Task 11's reserved-width count beside the tag (landed at `478fd83`: in Truth, a `<span className="untracked-count">`
  holding a hidden `reserve` span with the longest words, `notInPictureText(declared)`, and the live
  `<span data-untracked-count data-testid="untracked-count" />`, which the label layer's driver writes on change, never
  through React, on the figures' tick since M1.5d's D7); `useSampled(read, hz, same?, resampleOn?)`, `FIGURE_HZ` (1 Hz
  since M1.5d's D4); `startParams.ts` (`startParams`, `DEFAULT_SCENARIO`) and `App.tsx`'s session start (`setSession(transport,
  s, epoch.epochMs, epoch.ignored)`, `App.tsx:71` at `bced299`); `SkeinCanvas`'s registered classes (Global Constraints,
  "The scene's own canvas").
- Produces: `'comms'` in `LayerToggle` (default off) and its Layers row `comms`; `sceneStats.commsSegments`;
  `COMMS_STYLE`; `FrameCache.radioLinks`; `linkStyle(flags)`, `linkStyleIn(rules, flags)`,
  `LINK_STYLES`, `DEFAULT_KIND_STYLE`, `LinkStyle`, `linkKind(flags)`, `LinkKind`,
  `isWeak(flags)`, `cutCount(rows)`, `commsSegmentsInto(out, c, station, selected, mpp)`, `CommsOut`, `newCommsOut()`,
  `WEAK_DASH_PX`; `commsTag(lens, comms, cut)` (`LensSwitch.tsx`); the lens bar's `comms-count`; `startFlags(search)` with
  `lens`, `comms` and `at`; `LINE_PX.radioLink`.

- [ ] **Step 1: Write the failing tests**

Create `web/src/scene/radioLinks.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { newFrameCache } from './frameCache';
import { DEFAULT_KIND_STYLE, LINK_STYLES, commsSegmentsInto, cutCount, isWeak, linkKind, linkStyle, linkStyleIn, newCommsOut } from './radioLinks';

describe('the true links (M2 §9, D25 and F41; M2a Task 12)', () => {
  test('a cut row is read by its flag 8 first, though it keeps the radio bits 1 and 2', () => {
    expect([linkKind(11), linkKind(9), linkKind(15)]).toEqual(['cut', 'cut', 'cut']);
    expect([linkKind(3), linkKind(7), linkKind(1), linkKind(2), linkKind(0)]).toEqual(['twoWay', 'twoWay', 'oneWayAB', 'oneWayBA', 'down']);
    expect(cutCount(new Float32Array([0, 1, 20, 20, 11, 1, 2, 20, 20, 3, 2, 3, 20, 20, 9]))).toBe(2);
  });

  test('flags map to styles through one table: an unknown or extra bit takes a defined default, and a new flag is one entry', () => {
    // An unknown bit alone (bit 16, M2b's reserved bridge flag) has the default style: not drawn, and not an error.
    expect(linkKind(16)).toBe('down');
    expect(linkStyle(16)).toEqual(DEFAULT_KIND_STYLE);
    expect(linkStyle(0xfff0)).toEqual(DEFAULT_KIND_STYLE);
    // An extra bit beside known ones leaves their style as it was.
    expect([linkKind(16 | 3), linkKind(16 | 1), linkKind(16 | 2), linkKind(16 | 8), linkKind(0x80 | 11)]).toEqual(['twoWay', 'oneWayAB', 'oneWayBA', 'cut', 'cut']);
    expect(isWeak(16)).toBe(false);
    expect(isWeak(16 | 4)).toBe(true);
    // A later slice adds a flag by adding a rule ahead of the others, with no change to the renderer: bit 16 draws as its own style.
    const bridge = { kind: 'twoWay', draw: 'line', chevron: 0, selectedOnly: false, weakShows: false } as const;
    const withBridge = [{ mask: 16, style: bridge }, ...LINK_STYLES];
    expect(linkStyleIn(withBridge, 16 | 3).selectedOnly).toBe(false);
    expect(linkStyleIn(withBridge, 3)).toEqual(linkStyle(3));
    // The table is the only place a flag bit maps to a style: no other non-test source reads RADIO_FLAG, and in radioLinks.ts it appears only between the table's markers.
    const sources = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const readers = Object.keys(sources).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith('/transport/frame.ts') && /RADIO_FLAG/.test(sources[p]));
    expect(readers).toEqual(['../scene/radioLinks.ts']);
    const own = sources['../scene/radioLinks.ts'];
    const table = own.slice(own.indexOf('// LINK_STYLES begin'), own.indexOf('// LINK_STYLES end'));
    expect(table.length).toBeGreaterThan(0);
    expect(own.replace(table, '')).not.toMatch(/RADIO_FLAG/);
  });

  test('a row with an unknown flag bit is drawn as its known bits say, and a bare unknown bit draws nothing', () => {
    const c = newFrameCache();
    c.drones.set([1000, 0, 300, 0, 0, 2]);
    c.droneCount = 1;
    c.radioLinks = new Float32Array([0, 1, 30, 25, 16 | 3, 0, 1, 30, 25, 16]);
    expect({ ...commsSegmentsInto(newCommsOut(), c, { x: 0, y: 0, z: 0 }, null, 10) }).toEqual({ solid: 0, weak: 0, broken: 0 });
    expect({ ...commsSegmentsInto(newCommsOut(), c, { x: 0, y: 0, z: 0 }, 1, 10) }).toEqual({ solid: 1, weak: 0, broken: 0 });
  });

  test('weak links whole in the dashed set, one-way solid with a chevron, healthy and cut ones only at the selected drone', () => {
    const c = newFrameCache();
    // Drones 1–3 at true positions; the station at (0, 0).
    c.drones.set([1000, 0, 300, 0, 0, 2, 0, 1000, 300, 0, 0, 2, 1000, 1000, 300, 0, 0, 2]);
    c.droneCount = 3;
    c.radioLinks = new Float32Array([
      0, 1, 30, 25, 3, // healthy, two-way: not drawn unless selected
      0, 2, 16, 15, 7, // weak, two-way: one whole segment in the dashed set
      1, 2, 20, 9, 1, // one-way 1 → 2: solid, with a chevron's two arms
      2, 3, 25, 25, 11, // cut: only at the selected drone, broken in two
    ]);
    const station = { x: 0, y: 0, z: 0 };
    const out = newCommsOut();
    const none = { ...commsSegmentsInto(out, c, station, null, 10) };
    expect(none).toEqual({ solid: 3, weak: 1, broken: 0 });
    // The weak link lands in the dashed set whole: the station to drone 2's true position (three.js: x = e, y = u, z = −n).
    expect([...out.weak.subarray(0, 6)]).toEqual([0, 0, 0, 0, 300, -1000]);
    expect({ ...commsSegmentsInto(newCommsOut(), c, station, 3, 10) }).toEqual({ solid: 3, weak: 1, broken: 2 });
    // Drone 1 selected: its healthy link to the station is drawn too.
    expect({ ...commsSegmentsInto(newCommsOut(), c, station, 1, 10) }).toEqual({ solid: 4, weak: 1, broken: 0 });
  });
});
```
`LensSwitch.test.ts`:
```ts
test('the lens bar says what the Comms layer shows: the cut count in Truth, true links Truth-only elsewhere (U7)', () => {
  expect([commsTag('truth', true, 540), commsTag('truth', true, 0), commsTag('picture', true, 540), commsTag('view', true, 0), commsTag('truth', false, 540)]).toEqual([
    'COMMS · 540 links cut by script',
    'COMMS',
    'COMMS · true links in Truth only',
    'COMMS · true links in Truth only',
    '',
  ]);
});
```
`viewLens.test.ts`:
```ts
describe('the true links stay in Truth (M2 §10, D1)', () => {
  test('Picture and View as hold none, whatever the frame carries; Truth with the Comms layer on holds them', () => {
    expect(show('picture', null, null).c.radioLinks.length).toBe(0);
    expect(show('view', result).c.radioLinks.length).toBe(0);
    expect(leaks(show('truth', null, null, undefined, undefined, true).c.radioLinks, 5)).toEqual([S[0], S[1]]);
    expect(show('truth', null, null, undefined, undefined, false).c.radioLinks.length).toBe(0);
  });
});
```
(`show` gains a `comms = false` argument, written into `DisplayState`'s `layers.comms`.) `keys.test.ts`: `c` is
bound once, to `toggleLayer('comms')`, and `KEY_PLAN` no longer lists it. **No key collides** (checked at `bced299`): the
bound keys are `m`, `p`, `f`, Esc, `/`, `n`, `o`, `l`, `b` (M1.5d's Relief or Imagery), `1`–`3`, Space, `[`, `]`, `,`, `.`,
`w`, `h` and `?`; the MGRS grid and Go to took no key (the grid is a Layers row, Go to a search row); `KEY_PLAN` holds
`c` ("M2: the Comms layer"), `x`, `a` and `d`; and `c` is the one key M2a adds. Two of the file's lines name `c`: the
check that each still-planned key reads `M2:` or `M3:` (`for (const k of ['c', 'x', 'a', 'd'])`, which becomes `['x',
'a', 'd']`) and M1.5c Task 13's `L` test, whose expected keys (`Object.keys(KEY_PLAN).sort()`, `['a', 'c', 'd', 'x']`)
become `['a', 'd', 'x']` and whose title's list "c, x, a and d" becomes "x, a and d". A new test in M1.5d's `B` test's
pattern: `C` is bound once, to the Comms layer, which it toggles through the store (`shortcutFor('C', false)` and then
`'c'`, `toggleLayer` mocked as `setBasemap` is there), the plan no longer reserves it, and with the keys list open it does
nothing (a modal dialog). "Every key a control's title names is bound" stays true: a title naming `(C)` has its key.
`store.test.ts`: `toggleLayer('comms')` flips it alone, and `setSession` restores `LAYER_DEFAULTS` (comms off).
`startParams.test.ts`: `startFlags('?lens=truth&comms=1&at=360')` is `{ lens: 'truth', comms: true, at: 360 }`,
`startFlags('')` is `{ lens: 'picture', comms: false, at: null }`, `?at=-5` and `?at=x` read `null`, and `?lens=view`
reads `picture` (View as needs a drone).

Run: `cd web && npm test -- radioLinks viewLens keys startParams LensSwitch`
Expected: FAIL.

- [ ] **Step 2: Implement the classification and the segments**

Create `web/src/scene/radioLinks.ts`:
```ts
import { DRONE, DRONE_STRIDE, RADIO_FLAG, RADIO_LINK, RADIO_LINK_STRIDE } from '../transport/frame';
import type { FrameCache } from './frameCache';

export type LinkKind = 'cut' | 'twoWay' | 'oneWayAB' | 'oneWayBA' | 'down';

/** How a row is drawn (M2a Task 11): the renderer reads these fields and never a flag bit. */
export interface LinkStyle {
  kind: LinkKind;
  /** `'none'`: not drawn; `'line'`: one segment; `'broken'`: two halves with a break at the midpoint. */
  draw: 'none' | 'line' | 'broken';
  /** A chevron at the midpoint toward the end that hears: 1 toward `b`, -1 toward `a`, 0 none. */
  chevron: -1 | 0 | 1;
  /** Drawn only where the row touches the selected drone. */
  selectedOnly: boolean;
  /** A weak row of this style is drawn whole anyway (the weak line is the attention signal, D25). */
  weakShows: boolean;
}

// LINK_STYLES begin
/**
 * The one table from RADIO_LINK flag bits to styles (M2 §9, D25, F41). The first rule whose bits are all set wins, so a
 * more specific rule goes first: a cut row keeps the radio's bits 1 and 2 though no traffic crosses it, so `cut` leads.
 * A bit no rule names is ignored; a row no rule matches takes `DEFAULT_KIND_STYLE`. A later slice (M2b reserves bit 16 for
 * a bridge flag) adds a flag by adding a rule here, with no change to the drawing code.
 */
export const LINK_STYLES: readonly { mask: number; style: LinkStyle }[] = [
  { mask: RADIO_FLAG.cut, style: { kind: 'cut', draw: 'broken', chevron: 0, selectedOnly: true, weakShows: false } },
  { mask: RADIO_FLAG.abUp | RADIO_FLAG.baUp, style: { kind: 'twoWay', draw: 'line', chevron: 0, selectedOnly: true, weakShows: true } },
  { mask: RADIO_FLAG.abUp, style: { kind: 'oneWayAB', draw: 'line', chevron: 1, selectedOnly: false, weakShows: true } },
  { mask: RADIO_FLAG.baUp, style: { kind: 'oneWayBA', draw: 'line', chevron: -1, selectedOnly: false, weakShows: true } },
];
/** A row no rule matches (no direction up, or only bits this build does not know): down, not drawn. */
export const DEFAULT_KIND_STYLE: LinkStyle = { kind: 'down', draw: 'none', chevron: 0, selectedOnly: false, weakShows: false };
/** The bits that mark a row weak: its weaker up direction is below the weak line (19 dB, D25), so packet error is non-zero. */
const WEAK_MASK = RADIO_FLAG.weak;
// LINK_STYLES end

/** The style of `flags` in `rules`: the first rule all of whose bits are set, else the default. */
export function linkStyleIn(rules: readonly { mask: number; style: LinkStyle }[], flags: number): LinkStyle {
  for (const r of rules) if ((flags & r.mask) === r.mask) return r.style;
  return DEFAULT_KIND_STYLE;
}

/** A RADIO_LINK row's style (M2a Task 11), from `LINK_STYLES`. */
export const linkStyle = (flags: number): LinkStyle => linkStyleIn(LINK_STYLES, flags);

/** A RADIO_LINK row's kind. */
export const linkKind = (flags: number): LinkKind => linkStyle(flags).kind;

/** Whether the row is weak: below the weak line (D25). */
export const isWeak = (flags: number): boolean => (flags & WEAK_MASK) !== 0;

/** How many rows a script cut (the lens bar's count, U7). */
export function cutCount(rows: Float32Array): number {
  let n = 0;
  for (let o = 0; o + RADIO_LINK_STRIDE <= rows.length; o += RADIO_LINK_STRIDE) if (linkKind(rows[o + RADIO_LINK.flags]) === 'cut') n++;
  return n;
}

/**
 * A weak link's dash, CSS px: dotted, as F41 draws weak links, by M1.5c Task 12's dynamic dash (the dead-reckoned tail's
 * `{ on: 1.5, gap: 3 }`), so a weak link is one segment whatever the zoom and the GPU draws the dots.
 */
export const WEAK_DASH_PX = { on: 1.5, gap: 3 };
/** A one-way link's chevron: its arms' length, CSS px. */
const CHEVRON_PX = 7;
/** A cut link's break at its midpoint, CSS px. */
const BREAK_PX = 12;
/** Most segments per set each frame: a 51-node mesh writes at most 3,825 (all 1,275 rows one-way, at the selection). */
export const MAX_COMMS_SEGMENTS = 16384;

export interface CommsOut {
  /** Healthy and one-way links, chevrons included: drawn solid. */
  solid: Float32Array;
  /** Weak links, each whole: the dashed set (`WEAK_DASH_PX`). */
  weak: Float32Array;
  /** Cut links at the selection, each in two halves. */
  broken: Float32Array;
  counts: { solid: number; weak: number; broken: number };
}

export function newCommsOut(): CommsOut {
  const buf = () => new Float32Array(MAX_COMMS_SEGMENTS * 6);
  return { solid: buf(), weak: buf(), broken: buf(), counts: { solid: 0, weak: 0, broken: 0 } };
}

/**
 * Truth's comms segments (M2 §9, D25 as F41 refined it; U7), three.js coordinates, six floats each, at `mpp` m per px:
 * weak links whole, into the dashed set; one-way links solid with a chevron at the midpoint toward the end that hears;
 * healthy two-way links only where they touch `selected`; cut links only there, broken at the midpoint. Node 0 stands at
 * `station`, a drone at its true position (the drone layer), so a silent drone's links end at its ghost. Returns the
 * counts. Allocates nothing.
 */
export function commsSegmentsInto(out: CommsOut, c: FrameCache, station: { x: number; y: number; z: number }, selected: number | null, mpp: number): CommsOut['counts'] {
  const k = out.counts;
  k.solid = 0;
  k.weak = 0;
  k.broken = 0;
  const rows = c.radioLinks;
  for (let o = 0; o + RADIO_LINK_STRIDE <= rows.length; o += RADIO_LINK_STRIDE) {
    const a = rows[o + RADIO_LINK.a];
    const b = rows[o + RADIO_LINK.b];
    const flags = rows[o + RADIO_LINK.flags];
    const st = linkStyle(flags);
    const weak = isWeak(flags);
    const touches = selected !== null && (a === selected || b === selected);
    if (st.draw === 'none' || (st.selectedOnly && !touches && !(weak && st.weakShows))) continue;
    // Ends: the station's anchor, or a drone's true position; a row naming a drone the frame does not hold is skipped.
    if (a > c.droneCount || b > c.droneCount) continue;
    const x0 = endX(c, station, a);
    const y0 = endY(c, station, a);
    const z0 = endZ(c, station, a);
    const x1 = endX(c, station, b);
    const y1 = endY(c, station, b);
    const z1 = endZ(c, station, b);
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const ux = (x1 - x0) / len;
    const uz = (z1 - z0) / len;
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    const mz = (z0 + z1) / 2;
    if (st.draw === 'broken') {
      const g = (BREAK_PX * mpp) / 2;
      k.broken = put(out.broken, k.broken, x0, y0, z0, mx - ux * g, my, mz - uz * g);
      k.broken = put(out.broken, k.broken, mx + ux * g, my, mz + uz * g, x1, y1, z1);
      continue;
    }
    if (weak) k.weak = put(out.weak, k.weak, x0, y0, z0, x1, y1, z1);
    else k.solid = put(out.solid, k.solid, x0, y0, z0, x1, y1, z1);
    if (st.chevron !== 0) {
      // The chevron points to the end that hears: b for a -> b. Its arms run back from the midpoint, 0.6 of their length aside.
      const sign = st.chevron;
      const dx = ux * sign;
      const dz = uz * sign;
      const arm = CHEVRON_PX * mpp;
      k.solid = put(out.solid, k.solid, mx, my, mz, mx - (dx - dz * 0.6) * arm, my, mz - (dz + dx * 0.6) * arm);
      k.solid = put(out.solid, k.solid, mx, my, mz, mx - (dx + dz * 0.6) * arm, my, mz - (dz - dx * 0.6) * arm);
    }
  }
  return k;
}

/** One segment into `buf` at segment `n`, unless full; the next free segment. */
function put(buf: Float32Array, n: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  if ((n + 1) * 6 > buf.length) return n;
  const o = n * 6;
  buf[o] = x0;
  buf[o + 1] = y0;
  buf[o + 2] = z0;
  buf[o + 3] = x1;
  buf[o + 4] = y1;
  buf[o + 5] = z1;
  return n + 1;
}

/** Where node `id` stands, three.js coordinates: the station's anchor for 0, else the drone's true position. */
const endX = (c: FrameCache, s: { x: number }, id: number) => (id === 0 ? s.x : c.drones[(id - 1) * DRONE_STRIDE + DRONE.e]);
const endY = (c: FrameCache, s: { y: number }, id: number) => (id === 0 ? s.y : c.drones[(id - 1) * DRONE_STRIDE + DRONE.u]);
const endZ = (c: FrameCache, s: { z: number }, id: number) => (id === 0 ? s.z : -c.drones[(id - 1) * DRONE_STRIDE + DRONE.n]);
```
(The test's counts: with nothing selected, the weak link (0, 2) is one dashed segment, the one-way link (1, 2) a solid
segment and two chevron arms, and the healthy (0, 1) and cut (2, 3) rows are not drawn; drone 3 selected adds the cut
row's two halves; drone 1 selected adds its healthy link to the station, a fourth solid segment.)

- [ ] **Step 3: The store, the key, the flags and the layer**

**First, the design-lead's ruling** (design §6, F41: `--link` and `--truth` are 1.9:1 apart, "so a lens never draws
both"). In Truth with Comms on, the outlines (`--link`, Task 7: station knowledge, which Truth keeps from Picture) stand
beside the true links (`--truth`). Ask a fresh `design-lead` before this step's code, with Cut Off at T+06:00 in Truth
with Comms on as the scene: (a) accepted as drawn, a closed hull reading unlike a link; (b) outlines drawn in `--truth`
in the Truth lens; or (c) outlines hidden in Truth while Comms is on. The code below assumes (a); for (b) or (c), change
`GroupOutlines.tsx`'s ink or visibility by `frameCache.lens` and `layers.comms`, add a `viewLens.test.ts` case for it, and
record the ruling in the commit and in Task 14's release note. In the same consult, (d), the controller's ruling of
2026-10-04 (5): the Comms layer stands as a row in the Layers panel's Truth group (the plan's, kept), where design §6
words it as "A Layers group"; the consult may revisit that, and the code below assumes the row (a group of its own would
be a `LayerGroup` id, changing `layerGroups`' groups test, and is recorded the same way).

`layerToggles.ts` (S8; M1.5c Task 13's D1 keeps the toggles there, import-free, and `layers.ts` re-exports them):
`LayerToggle` gains `'comms'` after M1.5d's `'grid'` ("the Comms layer, `C`, off by default (M2 §9): true links in the
Truth lens in M2a"), `LAYER_DEFAULTS.comms` is `false` (beside `grid: false`), and the module's comment, which already
says M2a adds `'comms'` there off by default, says it has, and that two layers start off, the grid and Comms; the store's `layers` record follows from it (M1.5c's `toggleLayer`, `setSession` restoring the defaults),
and `layers` is already drawn, so `pace.test.ts` gains no key. `layers.ts`'s `layerGroups` appends to the Truth group,
after `errorLines`, `{ id: 'comms', label: 'Comms (C)', caption: 'True radio links: weak dotted, one-way with a chevron,
cut by script broken', swatch: line(COMMS_STYLE), toggle: 'comms' }` (`line` takes the style's color, width, opacity and
dash, so the swatch carries no `renderOrder` or `depthTest`). `layers.test.ts` learns it (C-7 of the conflict scan, the
toggled list's edit landing with the row, now lands here with the toggle): the honest legend's `want` gains `comms:
line(COMMS_STYLE)` and the follows-its-constant list `['comms', COMMS_STYLE]`; the Truth lens's toggled rows read
`['basemap', 'comms', 'context', 'contours', 'errorLines', 'footprint', 'grid', 'links', 'roads', 'trails']` (M1.5d's
`basemap` control and `grid` among them at `bced299`); "every layer a toggle names has its row" (`LAYER_DEFAULTS`' keys
equal the toggled rows less `footprint` and `basemap`) holds with `comms` in both, and its next line, every default on but
the MGRS grid, becomes every default on but the grid and Comms
(`expect(Object.entries(LAYER_DEFAULTS).filter(([, on]) => !on).map(([k]) => k)).toEqual(['grid', 'comms'])`: off by
default, D3 and M2 §9), its comment naming both; the footprint test's `others`, which act in every lens, gain `comms`, and
so does its list of toggles that act on a terrain with no UTM frame (`toggleOff(t, 'picture', false)` false: only the
grid's needs a frame); and the frame-loop read check (`../scene/` files) gains `['frameCache.ts', 'comms']`, where
`displayFrame` reads it, and the file writes no store value (the check's second half). `frameCache.ts`: `radioLinks: EMPTY as Float32Array`
(`EMPTY = new Float32Array(0)`); `DisplayState`, which at `d1c2893` and `bced299` still picks `prev`, `curr`, `selection`, `lens` and
`viewResult` (M1.5c's layers read the store in their own frame loops instead), adds `'layers'`, so the two other tests that
build one, `trackState.test.ts` and `trackState.readers.test.ts` (M1.5c Tasks 2 and 12), pass `layers: LAYER_DEFAULTS`;
`displayFrame` sets `c.radioLinks = s.lens === 'truth' && s.layers.comms ? curr.radioLinks : EMPTY`, Picture and View as
never copying it. `lineWidths.ts`: `radioLink: 1.5`.

Create `web/src/scene/Comms.tsx`, with
`export const COMMS_STYLE: WideLineStyle = { color: COLORS.truth, widthPx: LINE_PX.radioLink, opacity: 0.9, renderOrder: 5, depthTest: false };`
and three `wideLines(MAX_COMMS_SEGMENTS, …)` sets: solid and broken in `COMMS_STYLE`, weak in
`{ ...COMMS_STYLE, dash: WEAK_DASH_PX, dynamicDash: true }` (M1.5c Task 12's dynamic dash, S8). In `useFrame`, when
`frameCache.radioLinks.length > 0`, write `commsSegmentsInto(out, frameCache, station, selectedDrone(focus.selection),
view.mpp)` into the three sets' own position buffers, `uploadWideLines(set, count)` each, then for the weak set
`segmentDistancesInto(weak, counts.weak)` and `scaleDashes(weak, view.mpp)`, and show each by its count; else show 0.
Then `sceneStats.commsSegments` takes the three sets' drawn count, as each layer the Layers panel toggles reports what it
drew (M1.5c Task 13's review I-1; `sceneStats.ts`'s comment names it), and Task 13's contested test reads it. The three
sets are freed on unmount (`disposeWideLines` in a `useEffect` cleanup, as `TruthLens` frees its sets). No timer, no
`requestFrame`, no store write. Its JSX is the three sets' `line`s as `<primitive object={…} />`, as `Links`
writes its sets, and no other tag (Global Constraints, "The scene's own canvas": `SkeinCanvas` registers only `Group`,
`InstancedMesh` and `Mesh`, and `threeIntrinsics.test.ts` reads the layer once `Scene.tsx` renders it); it reads no
React context. `Scene.tsx` mounts it inside `<SkeinCanvas>`, under `<TruthLens />`.

`keys.ts`: `shortcuts()` gains `{ key: 'c', label: 'The Comms layer: true radio links (Truth)', run: () =>
s.toggleLayer('comms') }` beside `b` (the keys dialog lists each shortcut by its label, as `B`'s `Relief or Imagery`);
`KEY_PLAN` drops `c`.

`LensSwitch.tsx`, beside `lensTag` (the lens tag's words stay as they are):
```ts
/**
 * What the lens bar says of the Comms layer (U7), after the lens tag: in Truth, `COMMS` and how many links a script cuts
 * (an exercise script, not physics); in Picture and View as, that the true links are Truth's alone (the station knows no
 * link until M2b's neighbor tables). Empty while the layer is off. Map-amplifier case, as the tag's.
 */
export function commsTag(lens: Lens, comms: boolean, cut: number): string {
  if (!comms) return '';
  if (lens !== 'truth') return 'COMMS · true links in Truth only';
  return cut > 0 ? `COMMS · ${cut} links cut by script` : 'COMMS';
}
```
`StageChrome.tsx` renders it in its own span in the lens bar, after the tag and beside M1.5c Task 11's `untracked-count`
(`:197` at `bced299`), in that count's pattern: a box that reserves the width of its longest words, so no label solve and
no count resizes the bar and `watchChrome` never fires from it (Render on demand); no `requestAnimationFrame` (M1.5d's
source check over `StageChrome.tsx`), and `LensSwitch.tsx`, where `commsTag` lives, names no `FIGURE_HZ` or `FIGURE_MS`
(the cadence test keeps that file to the queries' rate). The cut count is sampled at `FIGURE_HZ` by `useSampled`, a
chrome-only sampler, which the Render-on-demand constraint allows: it re-renders the lens bar's DOM and never invalidates
the canvas, as M1.5c's Alerts panel reads its queue (`useSampled` at `FIGURE_HZ`) and the Orders panel and the rail's
badge share `useOrders`' `FIGURE_MS` reading (M1.5c Task 9), none writing a drawn store value. (The `untracked-count`
beside it is written by the label layer's driver instead, since the label solve alone knows which untracked ghosts no
label shows; the cut count needs no solve.)
```tsx
        {comms && (
          <span className={`comms-count ${lens}`}>
            {/* The longest the words can read, unseen: the box keeps its width whatever the count reads. */}
            <span className="reserve" aria-hidden="true">{`COMMS · ${maxLinks} links cut by script`}</span>
            <span className="reserve" aria-hidden="true">COMMS · true links in Truth only</span>
            <span data-testid="comms-count">{commsTag(lens, comms, cut)}</span>
          </span>
        )}
```
with `const comms = useStore((s) => s.layers.comms);`,
`const maxLinks = useStore((s) => { const n = (s.session?.drones ?? 0) + 1; return (n * (n - 1)) / 2; });` (every pair of
nodes, the station among them: 1,275 at 50 drones), and
`const cut = useSampled(() => cutCount(useStore.getState().curr?.radioLinks ?? NO_LINKS), FIGURE_HZ);` (`NO_LINKS` a
module `Float32Array(0)`; the default `Object.is` suits a number). `app.css`: `.comms-count` takes `.untracked-count`'s
rules (`app.css:495–497` at `bced299`: `display: inline-grid`, every child in `grid-area: 1 / 1`, `white-space: nowrap`,
`.reserve` hidden), in the lens
tag's type and `--muted` ink (`.comms-count.truth` in `--truth`, as `.lens-tag.truth`). Check the lens bar's width at
1366 × 768 with both counts shown in Truth (the dev server, Cut Off at T+06:00 with `?lens=truth&comms=1`): it must not
reach the mode switch; if it does, report it before the commit.

`startParams.ts`:
```ts
/**
 * URL flags for tests, captures, devices and the cold visitor (U14), applied once when a session starts: `?lens=truth`,
 * `?comms=1`, and `?at=<s>`, a simulated second to seek to first (OD30's visitor gets only a URL, so OD26's scene must open
 * from one). View as needs a drone, so `?lens=view` is ignored; a negative or unreadable `at` is too.
 */
export function startFlags(search: string = window.location.search): { lens: 'picture' | 'truth'; comms: boolean; at: number | null } {
  const q = new URLSearchParams(search);
  const at = Number(q.get('at') ?? NaN);
  return { lens: q.get('lens') === 'truth' ? 'truth' : 'picture', comms: q.get('comms') === '1', at: Number.isFinite(at) && at >= 0 ? at : null };
}
```
(`startFlags` stands beside the landed `startParams`, the scenario and seed that `App.tsx:61` reads.) `App.tsx`, right after
the session's `setSession` (`:71` at `bced299`): `const f = startFlags(); if (f.lens === 'truth') setLens('truth');
if (f.comms) toggleLayer('comms'); if (f.at !== null) void seek(Math.round(f.at * session.tickHz));` (a seek past the
end clamps; playback then runs as it does at any start).

Run: `cd web && npm run lint && npm run typecheck && npm test`, then the dev server at
`/?scenario=/cut-off.json&seed=1&lookahead=0&lens=truth&comms=1`, seeking to T+06:00.
Expected: PASS; weak links dotted gray at every zoom, the station's one-way links with chevrons, the lens bar's
`comms-count` reading `COMMS · n links cut by script`; selecting a cut drone shows its broken links to the far side.

- [ ] **Step 4: Commit**

```bash
git add web/src/scene/radioLinks.ts web/src/scene/radioLinks.test.ts web/src/scene/Comms.tsx web/src/scene/frameCache.ts web/src/scene/lineWidths.ts web/src/scene/sceneStats.ts web/src/scene/viewLens.test.ts web/src/scene/trackState.test.ts web/src/scene/trackState.readers.test.ts web/src/scene/Scene.tsx web/src/state/store.test.ts web/src/ui/layerToggles.ts web/src/ui/layers.ts web/src/ui/layers.test.ts web/src/ui/keys.ts web/src/ui/keys.test.ts web/src/ui/LensSwitch.tsx web/src/ui/LensSwitch.test.ts web/src/ui/StageChrome.tsx web/src/ui/app.css web/src/startParams.ts web/src/startParams.test.ts web/src/App.tsx
git commit -m "feat(web): the Comms layer (C) draws the true links in Truth: weak dotted, one-way with a chevron, cut links read by their flag first and counted as cut by script; its Layers row, off by default"
```
(With `web/src/scene/GroupOutlines.tsx` in the `git add` if the design-lead ruled (b) or (c).)

---

### Task 12: The silence alert, and the Layers rows (S7, S8)

Design §4.9's M2 rows for M2a: *Attention*, "drones silent for 30 s, one entry per group"; *Info*, "back in
contact". Notes §3.2: alerts are a pure function of the log to the landed tick and the landed frame, so a
seek's preview fires nothing. The comms rows are M1.5c's `ExternalEntry`s (S7), read from the store's `landedFrame` at
the landed tick, and M1.5c's queue applies its own rules to them, its acknowledgment among them: `alertsAt` gives an entry
from outside the log the key `key@onset`, which the store's `ackAlert` takes alone (M1.5c Task 6, landed at `95fc05d`); the
Layers rows join M1.5c's `layerGroups` (S8). The
rows are the operator's queue in every lens (Lenses): they name drones by id and no track, so no lens changes their words,
and their Go to, a point, a box or a drone, returns to Picture under View as through M1.5c's `goTo`.

**Lane:** main (`m2a-ui`), after Task 11. SYNC S7, S8.

**Files:**
- Create: `web/src/ui/commsAlerts.ts`, `commsAlerts.test.ts`.
- Modify: `web/src/ui/AlertsPanel.tsx` (its two readings of the queue, the badge's `sampleBadge` and the panel's
  `readPanel`, through one `queueNow`, S7), `web/src/ui/{layers.ts,layers.test.ts}` (S8, landed with M1.5c Task 13: four
  rows with no toggle; `LayersPanel.tsx` passes a glyph's ink to `SymbolGlyph` as it is, so it needs no change; the
  Comms row and its toggle landed in Task 11), `web/src/scene/GroupOutlines.tsx` (its style exported for the swatch),
  `web/src/fontCoverage.test.ts` (`dronesName`'s text joins the Mono list: the alert row's name is set in Plex Mono).

**Interfaces:**
- Consumes: `ContactRegained` (Task 4); `CONTACT`, `FLEET`; `collectGroups`, `newSilentGroups` (Task 7, `contact.ts`:
  the one gatherer of silent groups); `MESH_ATTENTION_S` (Task 8); M1.5c's
  `ageClock` (S6); M1.5c's `ExternalEntry`, `AlertGo`, `alertLog`, `alertsAt`, `alertsNow`, `AlertEntry.ackKey`, the
  store's `landedFrame`, `landed`, `acks`, `ackAlert(ackKey)` and `resetEvents` (S7, landed at `95fc05d`);
  `AlertsPanel.tsx`'s `sampleBadge` (behind `useAlertBadge`) and `readPanel`, its `attentionNote`, and `goTo` (S7, M1.5c
  Task 7, landed at `478fd83`); M1.5c Task 9's `boxOf` (`scene/flight.ts`, S7); M1.5c's `layerGroups`, `LayerRow`, `Swatch`
  and its module-local `line` helper, and `layers.test.ts` (S8, landed with M1.5c Task 13 at `8d2417e`).
- Produces: `commsEntries(events, contact, fleet, tick, hz): ExternalEntry[]`, `commsExtra(s)`, `dronesName(ids)`,
  `REGAIN_BATCH_S`; `OUTLINE_STYLE` (GroupOutlines); the Layers rows `droneSilent`, `groupOut`, `mast` and `droneGhost`
  (Task 11 added `comms`).

- [ ] **Step 1: Write the failing test**

Create `web/src/ui/commsAlerts.test.ts`:
```ts
import { describe, expect, onTestFinished, test } from 'vitest';
import { useStore } from '../state/store';
import type { SimEvent } from '../transport/types';
import { alertLog, alertsAt } from './alerts';
import { commsEntries, dronesName } from './commsAlerts';

describe("the alert queue's comms rows (design §4.9; notes §3.2)", () => {
  test('one attention row per group silent 30 s or more, from 30 s after its newest heartbeat; one back-in-contact row per batch', () => {
    // Drone 1 heard; drones 2 and 3 a group (newest heartbeat 42 s old); drone 4 alone, 12 s.
    const contact = new Float32Array([1, 0, 3, -1, -1, 1, 0, 2, 1, 3, -1, -1, 1, 2, 3, 1, 2, -1, -1, 0, 2, 4, 1, 2, -1, -1, 0, 4]);
    const fleet = new Float32Array([1, 0, 0, 300, 0.2, 2, 100, 100, 300, 61, 3, 300, 200, 300, 42, 4, 900, 900, 300, 12]);
    const events: SimEvent[] = [
      { tick: 3000, kind: { ContactRegained: { drone: 7, last: 2000 } } },
      { tick: 3010, kind: { ContactRegained: { drone: 8, last: 2001 } } },
      { tick: 3200, kind: { ContactRegained: { drone: 9, last: 3100 } } },
    ];
    const rows = commsEntries(events, contact, fleet, 3600, 10);
    expect(rows.map((r) => [r.level, r.name, r.onset, r.message, r.holding])).toEqual([
      ['attention', 'D2, D3', 3480, 'out of contact for 0:42 · 2 drones', true],
      ['info', 'D7, D8', 3000, 'back in contact after 1:40', false],
    ]);
    expect(rows[0].key).toBe('silent:2:3480');
    // Go to frames the group by M1.5c's one box rule (`boxOf`); drones with no row in the landed frame, by the first.
    expect(rows[0].go).toEqual({ kind: 'box', e0: 100, n0: 100, e1: 300, n1: 200 });
    expect([rows[1].key, rows[1].go]).toEqual(['regained:7:3000', { kind: 'drone', id: 7 }]);
    // An event past the landed tick is not yet history.
    expect(commsEntries(events, contact, fleet, 2999, 10).filter((r) => r.level === 'info')).toEqual([]);
  });

  test("a lone drone's row goes to its point, never a box of no size; no Go to is ever an infinite box", () => {
    const contact = new Float32Array([4, 1, 2, -1, -1, 0, 4]);
    const fleet = new Float32Array([4, 900, 900, 300, 31]);
    const [row] = commsEntries([], contact, fleet, 3600, 10);
    expect([row.name, row.go]).toEqual(['D4', { kind: 'point', e: 900, n: 900 }]);
  });

  test('a run of three or more ids is a range, with an ASCII hyphen (Plex Mono, which sets the name, draws no en dash)', () => {
    expect([dronesName([36, 37, 38, 39]), dronesName([7, 9]), dronesName([2, 3])]).toEqual(['D36-D39', 'D7, D9', 'D2, D3']);
  });

  test("M1.5c's queue takes them as entries from outside the log (S7): the attention row counted, the info row not; acknowledged by key@onset", () => {
    onTestFinished(() => useStore.setState({ acks: new Map(), events: [], pending: [], horizon: 0 }));
    const contact = new Float32Array([2, 1, 3, -1, -1, 1, 2, 3, 1, 2, -1, -1, 0, 2]);
    const fleet = new Float32Array([2, 100, 100, 300, 61, 3, 300, 200, 300, 42]);
    // The regain 70 s before the landed tick, clear of the queue's 60 s keep (`KEEP_S`) on either side of its comparison.
    const extra = commsEntries([{ tick: 2900, kind: { ContactRegained: { drone: 7, last: 2000 } } }], contact, fleet, 3600, 10);
    const at = (acks: ReadonlyMap<string, number>) => alertsAt({ log: alertLog([], 10), tick: 3600, duration: 12_000, acks, place: () => '', extra });
    const v = at(new Map());
    expect([v.count, v.worst, v.active.map((e) => [e.cause, e.level, e.counted])]).toEqual([1, 'attention', [['external', 'attention', true]]]);
    // An entry from outside the log annunciates once, at its onset: its acknowledgment key is `key@onset`, which the row's
    // Acknowledge passes to the store's `ackAlert` alone, and which names its own tick for a branch's rule (M1.5c Task 6).
    const row = v.active[0];
    expect([row.key, row.ackKey, row.annunciated]).toEqual(['silent:2:3480', 'silent:2:3480@3480', 3480]);
    useStore.getState().ackAlert(row.ackKey);
    expect([...useStore.getState().acks]).toEqual([['silent:2:3480@3480', 3480]]);
    const acked = at(useStore.getState().acks);
    expect([acked.count, acked.worst, acked.active[0].state]).toEqual([0, null, 'acknowledged']);
    // A branch before the onset drops it: that future may open another group there.
    useStore.getState().resetEvents([], 3400);
    expect(useStore.getState().acks.size).toBe(0);
  });
});
```
`fontCoverage.test.ts`'s "the text set in Plex Mono draws in Plex Mono" (M1.5c Task 7 sets an alert row's name in Mono,
`<span className="alert-name mono">`, landed at `478fd83`): `shown` gains, after M1.5c's entries, a drone run and a
pair as the comms rows name them, `dronesName(Array.from({ length: 15 }, (_, i) => 36 + i))` and `dronesName([7, 9])`,
and the expected texts gain
`'D36-D50'` and `'D7, D9'` in the same places (import `dronesName` from `./ui/commsAlerts`). An en dash there would fail
the test's `outsideFace(t, 'mono')` check.
Run: `cd web && npm test -- commsAlerts fontCoverage`
Expected: FAIL: the module is missing.

- [ ] **Step 2: Implement**

Create `web/src/ui/commsAlerts.ts`:
```ts
import { collectGroups, newSilentGroups } from '../scene/contact';
import { boxOf } from '../scene/flight';
import type { SkeinState } from '../state/store';
import { CONTACT, CONTACT_STRIDE, FLEET, FLEET_STRIDE } from '../transport/frame';
import type { SimEvent } from '../transport/types';
import type { AlertGo, ExternalEntry } from './alerts';
import { ageClock } from './labels';
import { MESH_ATTENTION_S } from './meshText';

/** Drones heard again within this many seconds of each other share one back-in-contact row. */
export const REGAIN_BATCH_S = 5;

/**
 * `D36-D50` for a run of three or more consecutive ids, `D7, D9` otherwise. The hyphen is ASCII: the alert row sets the
 * name in Plex Mono, which draws no en dash (`fontCoverage.test.ts` holds it).
 */
export function dronesName(ids: number[]): string {
  const s = [...ids].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    if (j - i >= 2) parts.push(`D${s[i]}-D${s[j]}`);
    else for (let k = i; k <= j; k++) parts.push(`D${s[k]}`);
    i = j + 1;
  }
  return parts.join(', ');
}

interface Gather {
  ids: number[];
  newest: number;
  /** Where the landed frame holds its drones: what Go to frames. */
  points: { e: number; n: number }[];
}

const fresh = (newest: number): Gather => ({ ids: [], newest, points: [] });

/**
 * Go to (design §4.9: every entry offers Go to): two or more drones placed, the box round them by M1.5c's one box rule
 * (`boxOf`, S7); one, its point, so the view keeps its scale rather than zoom to a box of no size; none placed (drones the
 * landed frame has no row for), the first drone, which `goTo` selects and centers on. Never an empty box: `goTo` sends a
 * box straight to `flyTo`, which would center one of infinite bounds at NaN.
 */
function goOf(g: Gather): AlertGo {
  if (g.points.length >= 2) return boxOf(g.points);
  if (g.points.length === 1) return { kind: 'point', ...g.points[0] };
  return { kind: 'drone', id: Math.min(...g.ids) };
}

/**
 * The comms rows of the alert queue (design §4.9's M2a rows), as M1.5c's entries from outside the log (S7), pure over the
 * log to the landed tick and the landed frame. Each `key` names its entry, stable across seeks (notes §3.2): cause, the
 * group's label or first drone, onset tick. M1.5c's queue acknowledges it by `key@onset` (`AlertEntry.ackKey`: an entry
 * from outside the log annunciates once, at its onset), so an acknowledgment survives seeks and a branch before the onset
 * drops it. `holding` is true for an attention row (its group is silent now):
 * - Attention, one per display group of silent drones (CONTACT's group column, gathered by the display frame's own
 *   `collectGroups`) whose newest heartbeat is `MESH_ATTENTION_S` old or more (FLEET's age), opening that long after it;
 *   it lasts while the group does, and the Info row that follows the heal records it;
 * - Info, one per batch of drones heard again within `REGAIN_BATCH_S` of each other after a silence of
 *   `MESH_ATTENTION_S` or more (`ContactRegained`).
 * Attention rows first, by onset; then Info rows, by onset.
 */
export function commsEntries(events: SimEvent[], contact: Float32Array, fleet: Float32Array, tick: number, hz: number): ExternalEntry[] {
  // CONTACT has a row per FLEET row of the same frame, in the same order.
  const rows = Math.min(Math.floor(contact.length / CONTACT_STRIDE), Math.floor(fleet.length / FLEET_STRIDE));
  const where = new Map<number, number>();
  for (let i = 0; i < rows; i++) where.set(contact[i * CONTACT_STRIDE + CONTACT.id], i * FLEET_STRIDE);
  // The landed frame's display groups, by the one gatherer the outlines, the symbols and the labels read (D-6).
  const g = { contact, contactCount: rows, fleet, fleetCount: rows, ...newSilentGroups(rows) };
  collectGroups(g);
  const out: ExternalEntry[] = [];
  for (let k = 0; k < g.groups; k++) {
    const members = fresh(g.groupAge[k]);
    if (members.newest < MESH_ATTENTION_S) continue;
    for (let i = 0; i < rows; i++) {
      if (g.rowGroupIndex[i] !== k) continue;
      members.ids.push(contact[i * CONTACT_STRIDE + CONTACT.id]);
      members.points.push({ e: fleet[i * FLEET_STRIDE + FLEET.e], n: fleet[i * FLEET_STRIDE + FLEET.n] });
    }
    const onset = tick - Math.round((members.newest - MESH_ATTENTION_S) * hz);
    const count = `${members.ids.length} ${members.ids.length === 1 ? 'drone' : 'drones'}`;
    out.push({ key: `silent:${g.groupLabel[k]}:${onset}`, level: 'attention', onset, name: dronesName(members.ids), message: `out of contact for ${ageClock(members.newest)} · ${count}`, go: goOf(members), holding: true });
  }
  out.sort((a, b) => a.onset - b.onset);
  let batch: (Gather & { onset: number }) | null = null;
  const flush = () => {
    if (batch) out.push({ key: `regained:${Math.min(...batch.ids)}:${batch.onset}`, level: 'info', onset: batch.onset, name: dronesName(batch.ids), message: `back in contact after ${ageClock(batch.newest)}`, go: goOf(batch), holding: false });
    batch = null;
  };
  for (const e of events) {
    if (e.tick > tick || !('ContactRegained' in e.kind)) continue;
    const { drone, last } = e.kind.ContactRegained;
    const silentS = (e.tick - last) / hz;
    if (silentS < MESH_ATTENTION_S) continue;
    if (!batch || e.tick - batch.onset > REGAIN_BATCH_S * hz) {
      flush();
      batch = { ...fresh(0), onset: e.tick };
    }
    batch.ids.push(drone);
    batch.newest = Math.max(batch.newest, silentS);
    const f = where.get(drone);
    if (f !== undefined) batch.points.push({ e: fleet[f + FLEET.e], n: fleet[f + FLEET.n] });
  }
  flush();
  return out;
}

let memo: { key: readonly unknown[]; rows: readonly ExternalEntry[] } | null = null;

/**
 * The comms rows now (S7): `commsEntries` at the landed tick from the store's `landedFrame`, memoized on what it reads, so
 * `alertsNow`'s identity check on its `extra` holds and the bell, the rail and the panel share one reading per change.
 */
export function commsExtra(s: Pick<SkeinState, 'events' | 'landedFrame' | 'landed' | 'session'>): readonly ExternalEntry[] {
  const key = [s.events, s.landedFrame, s.landed, s.session];
  if (memo && memo.key.every((k, i) => k === key[i])) return memo.rows;
  const f = s.landedFrame;
  const rows = f && s.session ? commsEntries(s.events, f.contact, f.fleet, s.landed ?? f.tick, s.session.tickHz) : [];
  memo = { key, rows };
  return rows;
}
```
(`batch.newest` holds the batch's longest silence. A drone with no row in the landed frame adds no point; `goOf` falls
back to the batch's first drone only when none of its drones is placed. `commsEntries` runs on a change of the landed
frame, not per render frame, so its small arrays, the gather's buffers among them, are no frame-loop allocation. The
group ages are `collectGroups`' `Float32Array`, as FLEET's own ages are, so the onsets are FLEET's to the tick.)

- [ ] **Step 3 (S7): Into the queue**

`ui/alerts.ts` is unchanged. At `478fd83` M1.5c reads `alertsNow(s)` in two places, both in `AlertsPanel.tsx` (M1.5c
Task 7 and its fix round): the one badge reading the bell and the rail share (`sampleBadge`, behind `useAlertBadge()`,
which the rail's badge and the strip's `Bell` both call; it also says a new Attention entry politely, `attentionNote`),
and the panel's own (`readPanel`, sampled by `useSampled`). Both read the queue through one module-local function:
```ts
/** The queue now, as the panel, the bell and the rail read it (`alertsNow`, with M2a's comms rows: one memoized reading per change). */
const queueNow = (s: SkeinState): AlertView => alertsNow(s, commsExtra(s));
```
(with `type SkeinState` beside `useStore` in its import from `../state/store`, and `commsExtra` from `./commsAlerts`).
`sampleBadge`'s `const v = alertsNow(s)` becomes `const v = queueNow(s)`, and `readPanel` returns `{ view: queueNow(s),
seeks: s.seeks }`, so the three surfaces share the comms rows with no change of their own (`ToolRail.tsx` and `Hud.tsx`
stay as M1.5c left them), and the badge never counts a row the panel does not list. `commsExtra` returns the same array
until the landed frame, the log or the session changes, so `alertsNow`'s identity check on `extra` holds for both.
M1.5c's queue then gives them its own: the Attention triangle and the Info ring (ruling 6), `T+` from `onset`, Go to through `goTo(go)` (a box, a point or a drone, back to Picture under View as),
acknowledgment by `ackKey`, `key@onset` for these rows, which each row's Acknowledge passes to `ackAlert` alone and which
survives seeks (the store keeps `ackTick(ackKey)`, the onset, so a branch before it drops the acknowledgment), Info never
counted, Attention counted while holding and unacknowledged, a new counted Attention row said politely in the toast's
live region when the run plays into it (`attentionNote`, never across a landing), and no red toast (only a loss raises
one, `AlertToast.tsx`). M2a writes no acknowledgment or announcement code of its own. The browser check at Cut Off's
landed tick 3600 (the attention row naming the cut's drones) is the contested smoke test's (Task 13), which already
stands there.

- [ ] **Step 4 (S8): The Layers rows**

`layers.ts`'s `layerGroups` (M1.5c Task 13, landed at `8d2417e`, extended by M1.5d's Basemap rows and group badge row;
S8) appends, each swatch the map's own (`layers.test.ts` checks each against its source, and that no swatch field is
written as a literal in `layers.ts`: the rows below take their cells by `droneCell`/`cellOf` and their lines by `line`):
- to **Picture**, after its last landed row, `station` (the lost row before it in the operator's lenses): `{ id: 'droneSilent', label: 'Drone out of contact', caption: 'Held where last heard, a darker tone, the
  no-contact badge, LAST 0:42', swatch: { kind: 'glyph', cell: droneCell('custody', true), ink: 'friendly-silent' },
  toggle: null }` (status: no toggle); `{ id: 'groupOut', label: 'Out-of-contact group', caption: 'The drones the
  station’s model links, N OUT', swatch: line(OUTLINE_STYLE), toggle: null }`;
  `{ id: 'mast', label: 'Ground station, mast up', swatch: { kind: 'glyph', cell: cellOf('ground-station-mast'), ink:
  'friendly' }, toggle: null }`;
- to **Truth** (the Truth lens only), before Task 11's `comms` row: `{ id: 'droneGhost', label: 'Drone ghost', caption:
  'True position of a drone the station does not hear', swatch: { kind: 'glyph', cell: cellOf('drone-ghost'), ink:
  'truth' }, toggle: null }` (ghosts have no toggle, C13).
(`line` is M1.5c's module-local helper in `layers.ts`, which takes a style's color, width, opacity and dash, so a swatch
carries no `renderOrder` or `depthTest`.) M1.5c's `errorLines` row toggles the drone error lines too (Task 10), and its
label, as landed, names vehicles alone (`Error line: vehicle to its track`). The label stays, since its checkbox's name
(`Show error line: vehicle to its track`) is how the smoke tests find it (the three-lenses test, `smoke.spec.ts:1377`,
`:1424` and `:1432` at `bced299`, and M1.5d's focus audit, `:8111`), and the row gains the caption `and from a drone the
station does not hear to where it is held`.
`Swatch`'s glyph ink (`'friendly' | 'truth' | 'alert' | number` at `bced299`) gains `'friendly-silent'`; `LayersPanel.tsx` already passes a glyph's ink to `SymbolGlyph` as it is,
and `SymbolGlyph` names `friendly-silent` since Task 6. `GroupOutlines.tsx` names the style it draws with and exports
it, `export const OUTLINE_STYLE: WideLineStyle = { color: COLORS.link, widthPx: LINE_PX.groupOutline, opacity: 0.9, renderOrder: 7, depthTest: false };`
(Task 7's sets). `layers.test.ts`: the honest legend's `want` gains each new row's swatch, equal to its source
(`droneSilent` the silent custody cell in `friendly-silent`, `groupOut` `line(OUTLINE_STYLE)`, `mast` and `droneGhost`
their cells), and the follows-its-constant list `['groupOut', OUTLINE_STYLE]`; `droneSilent`, `groupOut`, `mast` and
`droneGhost` join the `fixed` rows (the list that holds `badge`, `lost` and `station` at `bced299`), checked for
`toggle === null`; the toggled list is Task 11's, unchanged; the 2525-terms test pins the `errorLines` row's new caption,
and its content-boundary check (no row named as a weapon would name it) reads the new rows too; the never-heard drone has
no row (it draws no symbol).

- [ ] **Step 5: Run and commit**

Run: `cd web && npm run lint && npm run typecheck && npm test`
Expected: PASS.
```bash
git add web/src/ui/commsAlerts.ts web/src/ui/commsAlerts.test.ts web/src/ui/AlertsPanel.tsx web/src/ui/layers.ts web/src/ui/layers.test.ts web/src/scene/GroupOutlines.tsx web/src/fontCoverage.test.ts
git commit -m "feat(web): the alert queue's comms rows, a group out of contact for 30 s and drones back in contact, and the Layers rows for silent drones, groups, the mast and drone ghosts"
```

---

### Task 13: The contested scenes: smoke, OD26, captures, readability

The scenes a reviewer sees: Cut Off at the cut (moment 3; OD26's five-second scene: under keep-station Valley Watch
shows nothing in trouble at T+01:00 and T+05:10, so the trouble is a silent group) and Far Valleys across the raise
(moment 4's mast half). The two smoke tests are M2a's exit criteria in the browser and the only page loads M2a adds to
the CI shards (Global Constraints): the contested test also carries the axe checks on the new chrome, the silence
alert and the laptop's slot, so `a11y.spec.ts` needs no second Cut Off load. The captures and the readability scenes are
the evidence. `capture-m1d.spec.ts:118` at `bced299` (the custodian-hovering capture, "a custodian hovering at its
observation point says so (#9)"; `:114` at `d1c2893`) needs no work here: M1.5b re-pinned it under keep-station
(`35d836c`: D18 hovers at 03:48); Step 3 runs it once beside the M2a captures to confirm it stands on the station's links.
Every browser check here follows the Global Constraints' rule for browser tests (M1.5d's CI lesson): no premise on how
many frames fit a window, a transient state observed from before it can happen, a clock-relative rule driven through its
test hook, the loaded timeout rule, `@heavy` by `ci.yml`'s shard rule.

**Lane:** main (`m2a-ui`), after Task 12.

**Files:**
- Create: `web/e2e/capture-m2a.spec.ts`, `docs/perf/m2a-ui/five-seconds-cut-off.md`.
- Modify: `web/e2e/{smoke.spec.ts,readability.spec.ts,frame.ts,a11y.spec.ts}` (`frame.ts` and `a11y.spec.ts`: the
  muted-text read moved into `frame.ts`, unchanged, so the contested test runs it too).

**Interfaces:**
- Consumes: the test ids `mesh`, `bell` (its class the worst unacknowledged level, `bell alert` or `bell attention`),
  `alerts-panel` and its rows' `alert-row` (`data-key`, `data-level`, `data-state`; the Acknowledge button
  `[data-role="ack"]`) (M1.5c Task 7, landed at `478fd83`), `contact-banner`, `last-report`, `center-on`, `list-slot`,
  `panel`, `back`, `summary` and `comms-count`; the strip's
  `.status-strip` and its parts' `data-form` (R2, Task 8), the Mesh's measuring twins (Task 8); M1.5c's `[data-glossary]`
  and its page-wide View-as read, as landed with M1.5c Task 13's fix round (`8d2417e`: the three-lenses test's `onScreen`,
  `smoke.spec.ts:1504` at `bced299`, reads every visible text and every visible element's `placeholder`, `title` and
  `aria-label`, the glossary left out, with the glossary's `T039` as its positive control, its two reads at `:1518` and
  `:1527`); `sceneStats.commsSegments` (Task 11); `startFlags` (`?lens=truth&comms=1&at=`); `framesDrawn`, `frameMs`,
  `framesWhileStill`, `FRAME_WAIT` (`{ timeout: 20_000 }`, `smoke.spec.ts:6386`), `onCi`, `TestSceneStats` (`:247`),
  and from `e2e/frame.ts` `ciTimeout`, `labelsOutside`, `framesSettled`; `AxeBuilder` (`@axe-core/playwright`, already a
  dependency) and `a11y.spec.ts`'s module-local `mutedText(page, within?)` (muted text at 1472H's 6:1 in each state it
  reads); `capture-m1-5.spec.ts`'s `openAt`, `still`, `shot` and its fixed session start `EPOCH` (M1.5c Task 16;
  `capture-m1-5.spec.ts:72–120` at `bced299`, module-local).
- Produces: two smoke tests, `seekTo` (paused) and `noStationNumberShown`; the captures
  `m2a-five-seconds-cut-off-{1600,1366,1366x630}`, `m2a-far-valleys-{before,after}`, `m2a-station-card`,
  `m2a-truth-comms`; four reference scenes.

- [ ] **Step 1: The contested smoke test**

Append to `smoke.spec.ts` (beside the render-on-demand tests, whose helpers it uses; import `AxeBuilder` as
`a11y.spec.ts` does):
```ts
/**
 * Pause, seek, and wait for the landed frame, drawn and still. The app plays from the start and a seek does not pause, so a
 * test that waits for still frames pauses first (M1.5c's rule; `atFiveTen`'s `s.pause(); await s.seek(…)`): playing,
 * `framesSettled` would never settle and `curr.tick` would race playback.
 */
async function seekTo(page: Page, tick: number): Promise<void> {
  await page.evaluate(async (t) => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  await expect.poll(() => page.evaluate(() => window.__skeinStore.getState().curr?.tick), { timeout: 120_000 }).toBe(tick);
  await framesSettled(page);
}

/**
 * No station number on screen under View as (M1.5c's Lenses constraint), over every visible text on the page, live regions
 * included, and every visible element's placeholder, title and accessible name, which show as text too (M1.5c Task 13
 * review I-2); the glossary's fixed examples are legend text, so `[data-glossary]` is left out. The read M1.5c's
 * three-lenses test made inline (`onScreen`), moved here so both tests call one rule.
 */
async function noStationNumberShown(page: Page): Promise<void> {
  const shown = await page.evaluate(() => {
    const parts: string[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (el && !el.closest('[data-glossary]') && el.checkVisibility()) parts.push(n.textContent ?? '');
    }
    for (const el of document.body.querySelectorAll('[placeholder], [title], [aria-label]')) {
      if (el.closest('[data-glossary]') || !el.checkVisibility()) continue;
      for (const name of ['placeholder', 'title', 'aria-label']) parts.push(el.getAttribute(name) ?? '');
    }
    return parts.join(' ');
  });
  expect(shown).not.toMatch(/\bT\d{3}\b/);
}

/**
 * The two checks `a11y.spec.ts` makes in each of its states, within `selector`: axe's color-contrast rule, no violation, and
 * muted text at 1472H's 6:1 on its ground (`mutedText`, moved from `a11y.spec.ts` into `e2e/frame.ts` unchanged, both specs
 * importing it), with words read (ruling 7).
 */
async function contrastOk(page: Page, selector: string): Promise<void> {
  const r = await new AxeBuilder({ page }).include(selector).withRules(['color-contrast']).analyze();
  expect(r.violations, selector).toEqual([]);
  const muted = await mutedText(page, selector);
  expect(muted.below, `${selector}: muted text under 6:1`).toEqual([]);
}

test('contested, Cut Off at the cut: the group out, outlined and counted, Mesh amber, the silence alert, the station card in both slots and the focus across its swap, no station number under View as, Truth comms and ghosts, contrast; paused, nothing redraws (M2a UI)', async ({ page }) => {
  // (est.) 70 s here: two seeks of Cut Off with no look-ahead (295 s, then 360 s), three contrast checks, the Mesh's forms at
  // widths read from the page and the laptop's resize, the View-as read and two still windows. Timed by the loaded rule
  // this file keeps (the slowest of three runs beside a second browser running the smoke suite, the QoS watcher on),
  // × 5.5 × 1.6 (`ciTimeout`), doubled on CI (`onCi`); tagged `@heavy` if that time puts it with the `@heavy` tests by the
  // rule `ci.yml`'s comment states.
  test.setTimeout(onCi(ciTimeout(70_000)));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/cut-off.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  // Before the cut (300 s) D36 is heard: its own card, the focus on Center on. Across the cut the card swaps for the
  // station's (Task 9), unmounting that button; M1.5b's `rescuesFocus` hands the focus to the card's heading, never the page.
  await seekTo(page, 2950);
  await page.evaluate(() => window.__skeinStore.getState().select({ kind: 'drone', id: 36 }));
  await expect(page.getByTestId('center-on')).toBeVisible(FRAME_WAIT);
  await page.getByTestId('center-on').focus();
  await seekTo(page, 3600);
  await expect(page.getByTestId('contact-banner')).toBeVisible(FRAME_WAIT);
  await expect(page.locator('[data-testid="panel"] h2')).toBeFocused(FRAME_WAIT);
  await page.evaluate(() => window.__skeinStore.getState().select(null));
  // The cut's 15 drones are silent a minute in (check-contact: silent 4.9 s after the cut, no other silence).
  const mesh = page.getByTestId('mesh');
  // Every form carries the full words on its tooltip; at 1600 R2 shows the full or the compact text, never the icon (that
  // form is only below 1500 px).
  await expect(mesh).toHaveAttribute('title', /^35 of 50 drones heard · \d+ groups? out of contact/, FRAME_WAIT);
  await expect(mesh).toHaveText(/^Mesh 35\/50( · \d+ groups? out)?$/);
  await expect(mesh).toHaveClass(/attention/);
  const silent = () => page.evaluate(() => { const c = window.__skeinStore.getState().curr!.contact; const ids: number[] = []; for (let o = 0; o < c.length; o += 7) if (c[o + 1] === 1) ids.push(c[o]); return ids; });
  expect(await silent()).toEqual(Array.from({ length: 15 }, (_, i) => 36 + i));
  // No custody link reaches a silent drone (departure 5 retired): the frame's links name none of them.
  const linked = await page.evaluate(() => { const l = window.__skeinStore.getState().curr!.links; const d: number[] = []; for (let i = 0; i < l.length; i += 4) d.push(l[i]); return d; });
  expect(linked.filter((d) => d >= 36)).toEqual([]);
  await expect.poll(() => page.locator('.label:not([hidden])', { hasText: /^\d+ OUT/ }).count(), FRAME_WAIT).toBeGreaterThan(0);
  expect(await labelsOutside(page)).toEqual([]);
  // The silence alert (Task 12): the queue naming the cut's drones. M1.5c's Alerts panel is its own section
  // (`alerts-panel`), not the list slot.
  await page.keyboard.press('n');
  const panel = page.getByTestId('alerts-panel');
  await expect(panel).toContainText(/out of contact for \d+:\d\d · \d+ drones?/, FRAME_WAIT);
  // The bell shows the worst unacknowledged level (M1.5c Task 7). At 3600 T006's loss (dropped at 3,299: M1.5c Task 8's
  // real case, `lost:6:3299`, its square on the map until 3,898) is unacknowledged, so the bell reads `alert`; each loss
  // acknowledged, the silence alert's level remains: `attention`.
  await expect(panel.locator('[data-testid="alert-row"][data-key="lost:6:3299"]')).toBeVisible(FRAME_WAIT);
  await expect(page.getByTestId('bell')).toHaveClass(/\balert\b/, FRAME_WAIT);
  const losses = panel.locator('[data-testid="alert-row"][data-level="alert"][data-state="active"]');
  for (let n = await losses.count(); n > 0; n--) {
    await losses.first().locator('[data-role="ack"]').click();
    await expect(losses).toHaveCount(n - 1, FRAME_WAIT);
  }
  await expect(page.getByTestId('bell')).toHaveClass(/attention/, FRAME_WAIT);
  // The strip's contrast with Mesh in attention.
  await mesh.focus();
  await contrastOk(page, '.status-strip');
  // R2 with a group out (Task 8; Global Constraints), at widths read from the page, so every form is reached and pinned on
  // any runner (the M1.5d carries: every Mesh form, the rate folded at 1500 px or over beside the full Mesh, the exercise
  // leaving under its floor). The strip's own reading at 1600 px (the full layout) and at 1499 px (the compact): the parts
  // `useStripForms` sums (`data-strip="fixed"`, the gaps and paddings), the exercise's natural width (a Range over its
  // words), the rate's twin and the Mesh's three twins; then `stripLayout` itself (imported from `../src/ui/stripLayout`)
  // gives the widths where its forms change, found by bisection over whole pixels, so the test reads the rule the strip
  // runs, never a width measured in another state.
  const widths = await stripReading(page); // { full: StripWidths; compact: StripWidths }, each read once its strip settles
  const edges = formEdges(widths); // each width at which stripLayout's forms change, 1280 to 1800 px
  const seen = new Set<string>();
  for (const width of [...new Set(edges.flatMap((e) => [Math.floor(e) - 1, Math.ceil(e) + 1]))].sort((a, b) => b - a)) {
    await page.setViewportSize({ width, height: 900 });
    const want = stripLayout(width, widths[width >= 1500 ? 'full' : 'compact']);
    // Settled: the strip shows the forms the rule gives at this width, nothing past its edge.
    await expect.poll(() => page.locator('.status-strip').evaluate((el) => [el.querySelector('[data-testid="mesh"]')!.getAttribute('data-form'), el.querySelector('.exercise')!.getAttribute('data-form'), el.scrollWidth - el.clientWidth]), FRAME_WAIT).toEqual([want.mesh, want.exercise, 0]);
    const r2 = await page.locator('.status-strip').evaluate((el) => {
      const ex = el.querySelector<HTMLElement>('.exercise')!;
      const gone = ex.dataset.form === 'gone';
      const cut = !gone && ex.scrollWidth > ex.clientWidth;
      const whole = (sel: string) => { const e = el.querySelector<HTMLElement>(sel)!; return e.checkVisibility() && e.scrollWidth <= e.clientWidth; };
      return {
        // Cut only down to its 80 px floor (`EXERCISE_FLOOR_PX`), never a stub: under it, gone (OD42 3).
        floorKept: gone || !cut || ex.clientWidth >= 80 - 0.5,
        rateFolded: el.querySelector('[data-testid="message-rate"]')!.getAttribute('data-form') === 'folded',
        whole: ['[data-testid="bell"]', '[data-testid="clock"]', '[data-testid="dtg"]'].every(whole),
      };
    });
    expect([r2.floorKept, r2.whole, r2.rateFolded], `${width} px`).toEqual([true, true, want.messageRate === 'folded']);
    seen.add(`mesh ${want.mesh}`).add(`exercise ${want.exercise}`);
    if (want.messageRate === 'folded' && width >= 1500) seen.add('rate folded at 1500 px or over');
  }
  // Every Mesh form reached, the compact among them, which Valley Watch's strip cannot reach, and the rate's fold in the
  // full layout (Task 8); the exercise's own forms are logged, its leaving pinned by Task 8's tests at 1280 px.
  expect([...seen].sort()).toEqual(expect.arrayContaining(['mesh compact', 'mesh full', 'mesh icon', 'rate folded at 1500 px or over']));
  console.log(`R2 in Cut Off at the cut: ${[...seen].sort().join(', ')}; edges ${edges.map((e) => e.toFixed(1)).join(', ')}`);
  await page.setViewportSize({ width: 1600, height: 900 });
  // The Mesh readout opens the Drones list at Out of contact, 15 rows (M1.5c's `openPanel('drones')`).
  await mesh.click();
  const slot = page.getByTestId('list-slot');
  await expect(slot).toHaveAttribute('data-panel', 'drones', FRAME_WAIT);
  await expect(slot.locator('.list-group h3').first()).toHaveText(/^Out of contact 15$/, FRAME_WAIT);
  await contrastOk(page, '[data-testid="list-slot"]');
  // A silent drone's card is the station's, frozen; its live record only in View as.
  await slot.locator('button.list-row', { hasText: /^D36/ }).click();
  await expect(page.getByTestId('contact-banner')).toHaveText(/^Out of contact · last \d+:\d\d — as last heard at the station$/, FRAME_WAIT);
  await expect(page.getByTestId('last-report')).toHaveText(/^T\+0[45]:\d\d · \d+:\d\d ago$/, FRAME_WAIT);
  await contrastOk(page, '[data-testid="panel"]');
  // The laptop (S2): the card takes the list slot; the Mesh takes the form R2 gives 1366 px in this strip (by the reading
  // above; never assumed from the width alone, since the Mesh may show fuller just below 1500 px than at it), its full words
  // on its tooltip in every form, and in its accessible name as the icon; back hands the focus to D36's row.
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot', FRAME_WAIT);
  await expect(mesh).toHaveAttribute('data-form', stripLayout(1366, widths.compact).mesh!, FRAME_WAIT);
  await expect(mesh).toHaveAttribute('title', /^35 of 50 drones heard · \d+ groups? out of contact/);
  const laptopForm = await mesh.getAttribute('data-form');
  if (laptopForm === 'icon') await expect(mesh).toHaveAccessibleName(/^Mesh 35\/50 · \d+ groups? out$/);
  else await expect(mesh).toHaveText(laptopForm === 'compact' ? /^Mesh 35\/50$/ : /^Mesh 35\/50 · \d+ groups? out$/);
  await page.getByTestId('back').click();
  const row = slot.locator('.list-row[data-sel="drone:36"]');
  await expect(row).toBeFocused(FRAME_WAIT);
  await page.setViewportSize({ width: 1600, height: 900 });
  await row.click();
  await page.keyboard.press('3');
  await expect(page.getByTestId('contact-banner')).toHaveCount(0, FRAME_WAIT);
  await expect(page.getByTestId('summary')).toBeVisible(FRAME_WAIT);
  // Under View as D36 with the Alerts panel open beside its card: the queue stays the operator's (its comms row names
  // drones), and no station number shows anywhere on the page (the Lenses constraint).
  await page.keyboard.press('n');
  await expect(page.getByTestId('alerts-panel')).toContainText(/out of contact for/, FRAME_WAIT);
  await noStationNumberShown(page);
  // Truth with the Comms layer: ghosts for the silent drones, and the cut counted in the lens bar.
  await page.keyboard.press('2');
  await page.keyboard.press('c');
  await expect(page.getByTestId('comms-count')).toHaveText(/^COMMS · \d+ links cut by script$/, FRAME_WAIT);
  // The layer reads its toggle and draws (Task 11's `commsSegments`, M1.5c Task 13's per-layer count).
  await expect.poll(() => page.evaluate(() => window.__skeinSceneStats.commsSegments), FRAME_WAIT).toBeGreaterThan(0);
  await expect.poll(() => page.locator('.label:not([hidden])', { hasText: /TRUE POSITION/ }).count(), FRAME_WAIT).toBeGreaterThan(0);
  // Paused since the first seek, and still with every new layer on, the station card polling: nothing redraws beyond the
  // labels' owed frame.
  const frame = await frameMs(page);
  expect(await framesWhileStill(page, frame), 'frames paused: Truth, Comms, ghosts, a silent drone selected').toBeLessThanOrEqual(2);
  await page.keyboard.press('1');
  expect(await framesWhileStill(page, frame), 'frames paused: Picture, outlines, the station card').toBeLessThanOrEqual(2);
});
```
(`comms-count` is Task 11's live span in the lens bar, beside the tag; `.status-strip` is the strip's class, `Hud.tsx:368`
at `bced299`. The losses are acknowledged before the View-as read and the still windows, so T006's square is off the map
in both; the red toast never rises here, since a paused seek crosses no loss as playback does (M1.5c Task 8).
`smoke.spec.ts`'s `TestStore` type gains what these tests read, where its type lacks it at `bced299`: `curr.contact`,
`curr.mesh` and `session.scenario.mast?: { height_m: number; up_at_s: number }`, and `'comms'` in its `layers` and
`toggleLayer` key unions (`curr.links`, `select`, `pause` and `seek` it holds already); its `TestSceneStats` (`:247`)
gains `commsSegments`. M1.5c's three-lenses test calls
`noStationNumberShown(page)` where it read its inline `onScreen` (`:1504`), both times (`:1518`, `:1527`), its positive
control on the glossary's `T039` kept. Two module-local helpers beside `seekTo` give R2's widths from the page:
`stripReading(page)` resizes to 1600 and to 1499 px and, once each strip settles, reads what `useStripForms` reads (the
fixed parts with the gaps and paddings, the exercise's natural width, the rate's twin with its gap at 1600 px, the Mesh's
three twins with their gaps) into two `StripWidths`; `formEdges(widths)` steps `stripLayout` over whole pixels from 1280
to 1800 px and bisects each change of its forms to its edge. The loop reads only what the rule decides and the page shows
once settled, so it holds on any runner; `stripLayout.test.ts` (Task 8) pins the measured breakpoints themselves.)

- [ ] **Step 2: The Far Valleys smoke test**

```ts
test('Far Valleys: with the mast down a group is out, outlined and counted; raised, the station hears it within 5 s and shows its mast; a seek back brings the group back (M2a exit criterion)', async ({ page }) => {
  // (est.) 40 s here: two seeks of Far Valleys, 6 drones, no look-ahead, and a seek back; timed by the loaded rule this
  // file keeps, × 5.5 × 1.6 (`ciTimeout`), doubled on CI (`onCi`). Every check reads the landed tick's state, never a time.
  test.setTimeout(onCi(ciTimeout(40_000)));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?scenario=/far-valleys.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  const raise = await page.evaluate(() => Math.round(window.__skeinStore.getState().session!.scenario.mast!.up_at_s * 10));
  const mesh = page.getByTestId('mesh');
  const groups = () => page.evaluate(() => window.__skeinStore.getState().curr!.mesh[2]);
  await seekTo(page, raise - 100);
  expect(await groups()).toBeGreaterThanOrEqual(1);
  // The groups out read from the tooltip every R2 form carries; the text is the full or the compact form at 1600.
  await expect(mesh).toHaveAttribute('title', / · \d+ groups? out of contact/, FRAME_WAIT);
  await expect(mesh).toHaveText(/^Mesh \d+\/\d+( · \d+ groups? out)?$/);
  await expect.poll(() => page.locator('.label:not([hidden])', { hasText: /^\d+ OUT/ }).count(), FRAME_WAIT).toBeGreaterThan(0);
  await expect(page.locator('.label:not([hidden])', { hasText: /MAST 90 M/ })).toHaveCount(0);
  // Raised: every drone heard within MAST_BOUND_S (check-mast's out_after), the outline gone, the mast on the station's label.
  await seekTo(page, raise + 50);
  expect(await groups()).toBe(0);
  await expect(mesh).toHaveText(/^Mesh \d+\/\d+$/, FRAME_WAIT);
  await expect(mesh).not.toHaveAttribute('title', /out of contact/);
  await expect(page.locator('.label:not([hidden])', { hasText: /^\d+ OUT/ })).toHaveCount(0);
  await expect(page.locator('.label:not([hidden])', { hasText: /MAST 90 M/ })).toHaveCount(1, FRAME_WAIT);
  // A seek back across the raise: the landed frame's contact again, no answer from the later tick drawn (Review Focus 4).
  await seekTo(page, raise - 100);
  expect(await groups()).toBeGreaterThanOrEqual(1);
  await expect(mesh).toHaveAttribute('title', / · \d+ groups? out of contact/, FRAME_WAIT);
});
```
Run: `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "contested|Far Valleys" --workers=1`, three
times beside a second browser running the smoke suite, the QoS watcher on (the loaded rule: replace each `(est.)` with
the slowest), then the full smoke and a11y suites once, at the task's end (OD40). Put the two tests' local times and
their CI estimate in the commit message, each at a frame-bound test's own CI ÷ local ratio
(`docs/perf/m1-5/d-measurements.md`, "CI's shards, projected again"), with the shard each lands in by **the shards as
`ci.yml` sets them** then (Global Constraints, "CI time is tight": at `bced299` four web runners, shards 1–3 splitting
the tests not tagged `@heavy` by count in file order and the fourth running the `@heavy` tests; the CI-only PR right
after M1.5d's merge adds a fifth and rebalances the `@heavy` tests). A test whose time puts it with the `@heavy` tests by
the rule `ci.yml`'s comment states is tagged `@heavy` (`test(name, { tag: '@heavy' }, …)`, as the focus audit is); the
other lands where `--shard` puts it. Every shard ran past ~15 min on PR #10 (16 min 43 s to 19 min 4 s), so every other
browser check M2a needs extends one of these two tests or an existing one (Task 8's strip checks in M1.5d's two strip
tests, R2's forms, the contrast checks and the laptop's slot here), and none adds a test. Report the minutes against the
shards' measured times on the latest green run where they exist (PR #10's fifth run, or the CI-only PR's), else its
projection; where the tests go past that is the owner's call.
Expected: PASS.

- [ ] **Step 3: OD26's five-second scene, and the captures**

`docs/perf/m2a-ui/five-seconds-cut-off.md`: OD26 moves the five-second test's "trouble" to the contested
world. The scene is Cut Off seed 1 at T+06:00 (tick 3600), 1600 × 900, Picture, nothing selected; its URL for OD30's
visitor is `/?scenario=/cut-off.json&seed=1&at=360` (U14). Record, from that run before any visit, the three expected
answers as design §1's criterion 2 defines them: how many vehicles are held (the strip's custody figure at 3600);
which one is in trouble (the first Out of contact group's drones, with the Tracks list's first Needs-attention row, which
at `d1c2893` holds the tracks stale by the frame's age (at 10 s, as the map marks them, before a stale entry opens 10 s
later: M1.5c Task 14's on-delay), those with an open custody entry and the unacknowledged losses, and the queue's first
row if any: all read from the app at 3600); where the swarm is working (the areas with three or more drones
inside, from the Areas list, the figure each area's label carries since M1.5d, OD43: `Highway corridor · P2 · 44`). The
answers are read off the app as M1.5d's `d-five-seconds` capture reads its own (`capture-m1-5.spec.ts`, writing
`d-five-seconds.json` with the answers and the areas each fit names), before any visit. Since M1.5c Task 8 the scene also holds a loss: T006, dropped at 3,299 (T+05:29), its
hollow red square at its last measured position until 3,898 and its row in the queue, unacknowledged at the scene's load;
the record names it as the app shows it, beside the silent group. The cold visitor's run of it is this plan's close-out
(OD30, Task 14, Step 6); this task fixes the scene and its answers.

Create `web/e2e/capture-m2a.spec.ts`, in `capture-m1-5.spec.ts`'s pattern (`openAt`, `shot`, the `still`
wait), each `@capture`, into `web/captures/m2a/` (beside M1.5d's folders, `m1c/`, `m1d/` and `m1-5/`, the last holding
M1.5d's `d-*` shots; git ignores them all), each opening at the same fixed session start as M1.5c's captures, so
the DTG reads the same in every run (the flag is M1.5c Task 5's; M1.5c Task 16, `94882e6`, gave `capture-m1-5.spec.ts`
a module-local `EPOCH = '2026-09-30T13:59:50Z'` and an `openAt(page, width, height, tick, query = 'seed=1')` that loads
`/?${query}&lookahead=0&epoch=${EPOCH}`, pauses, seeks and waits for `still`, which since M1.5d polls two frame counts
`FIGURE_MS + 100` apart until they agree (no sleep, a runner of any pace; `readability.test.ts` holds its wait to
`FIGURE_MS`); none is exported, so the new file writes its own of each, the same constant, with `query` naming the
world, `scenario=/cut-off.json&seed=1`). The captures run in Relief, the default basemap; M1.5d's Imagery shots stay
its own:

| Capture | Scene |
|---|---|
| `m2a-five-seconds-cut-off-1600`, `-1366`, `-1366x630` | Cut Off seed 1, T+06:00, Picture, nothing selected, at each viewport |
| `m2a-far-valleys-before`, `m2a-far-valleys-after` | Far Valleys seed 1, the raise − 10 s and + 5 s, 1600 × 900; before, the whole 6-drone team silent and outlined at its last-heard positions near the launch island, not inside the valley |
| `m2a-station-card` | Cut Off T+06:00, D36 selected (its card, banner and footprint) |
| `m2a-truth-comms` | Cut Off T+06:00, `?lens=truth&comms=1`, D36 selected (ghosts, error lines, its broken cut links) |

Run: `cd web && npm run build && CAPTURE=1 npx playwright test e2e/capture-m2a.spec.ts --workers=1`, then
`CAPTURE=1 npx playwright test e2e/capture-m1d.spec.ts --grep "hovering" --workers=1`.
Expected: seven PNGs; look at each: no label overlaps, the badge and tone legible at 1×, outlines clear of the
symbols, the banner text in text ink (Cut Off's T+06:00 shots carry T006's hollow red square and its `LOST` label, M1.5c
Task 8's, as the scene does); and `capture-m1d.spec.ts:118` passes (D18 at 03:48 is a heard drone, whose card
reads its own record).

- [ ] **Step 4: Readability**

`readability.spec.ts`'s reference scenes gain Cut Off T+06:00 (Picture; and Truth with `?comms=1`) and Far
Valleys at the raise − 10 s, at its five viewports (`VIEWPORTS`, 1280 × 720 to 1920 × 1080); each is gated as the 75 are
in `@readability the reference scenes` (`:336` at `bced299`): no overlap, no pair closer than `LABEL_GAP_PX`, no hidden
alert, no label outside the visible stage or under its furniture, nothing under 12 px, and `fewestFriendlyPx` at least 40
on the map scenes. The Valley Watch scenes keep their `open` (`/?seed=1…`); the new ones open their world by a query of
the same form, at the spec's fixed session start, `&epoch=2026-09-30T13:59:50Z`, as `open` does since M1.5c Task 16, so
two sweeps compare, and wait `SETTLE_MS` (`FIGURE_MS + 400`) after each seek as the 75 do. They run in Relief: M1.5d's 27
Imagery scenes stay Valley Watch's. (Opt-in, so no CI time; the contested states' contrast checks ran in Step 1, and their
attention words are held by the suite's one gated 1472H pair, Global Constraints, Readability.) The scene count the test
asserts (`TICKS.length * VIEWPORTS.length * MODES.length` at `bced299`) grows by the new scenes, and its budget is
re-timed by the rule its comment states (its measured minutes × 2.74 for a loaded machine × 1.6: 6.2 min × 2.74 × 1.6 =
27.2 min inside the 33.3 min kept, at `bced299`), the comment updated with the new figure. If Task 5 moved
`ONE_UNHELD_TICK`, the 1472H block's held-against-hollow reading moved with it; this run reports it.

Run: `cd web && npm run build && READABILITY=1 npx playwright test --grep @readability --workers=1`
Expected: PASS, every reference scene at 0 on every gated count, `fewestFriendlyPx` ≥ 40, the slot-map sprites clean,
the one gated 1472H pair at 6:1 or more.

- [ ] **Step 5: Commit**

```bash
git add web/e2e/smoke.spec.ts web/e2e/frame.ts web/e2e/a11y.spec.ts web/e2e/capture-m2a.spec.ts web/e2e/readability.spec.ts docs/perf/m2a-ui/five-seconds-cut-off.md
git commit -m "test(web): the contested scenes: Cut Off at the cut and Far Valleys across the raise in smoke (with the new chrome's contrast and the laptop's slot), captures and the readability suite; OD26's five-second scene"
```

---

### Task 14: Budgets and close-out

M2 §12: the new layers' frame cost, measured at 51 drones on the laptop-sized desktop budget; the WASM tick
re-run on the heaviest scenario. Then OD30's cold-visitor run on OD26's scene (Step 6), and the documents: the release
note with D2's headline, the study note's UI
half, the amendments, the roadmap and `CLAUDE.md`.

**Lane:** main (`m2a-ui`), the last task.

**Files:**
- Modify: `web/e2e/perf.spec.ts`, `tools/perf/wasm-tick.mjs`, `docs/specs/2026-09-28-m2-contested-design.md`,
  `docs/specs/2026-09-29-m1-5-c2-frame-design.md`, `docs/study/m2a-radio.md`, `docs/roadmap.md`, `CLAUDE.md`.
- Create: `docs/perf/m2a-ui/{measurements.md,ui-desktop.json,wasm-tick.json}`, `docs/releases/m2a-ui.md`.

- [ ] **Step 1: The frame's bytes and the tick**

`tools/perf/wasm-tick.mjs` gains, beside its snapshot size, `frameBytes`: the largest `contact`,
`radioLinks` and `mesh` arrays over the run, sampled every 100 ticks (bytes). Run, on a quiet machine
(the interference guard in `docs/perf/m1-5/measurements.md`):
```bash
cd web && npm run wasm && cd .. && for s in valley-watch-radio cut-off far-valleys valley-watch; do node tools/perf/wasm-tick.mjs scenarios/$s.json; done
```
and the same Valley Watch (radio) run, three times, at the branch's base (`main` at `bced299`, M1.5d's merge, whose engine
is M1.5c's, `5d7f969`, in a scratch worktree), the comparison's baseline: M2a's 1.544 ms [1.544–1.557] predates M1.5b's
and M1.5c's engine changes, so it is quoted for context only, and M1.5d's Valley Watch figure (1.7569 ms in Node as run,
1.3863 ms with Node freed of Windows' throttling, `docs/releases/m1-5d.md`) shows how much the throttling moves a Node
timing: run every timing with the QoS watcher on (Global Constraints, Parallel work).
Expected: the WASM tick on Valley Watch (radio) within the noise of the base's slowest run (only events and a log filter
were added; a rise over 0.05 ms is investigated before it is reported), and under 3 ms (M2 §12).
`radioLinks` at most 1,275 rows × 20 B = 25.5 KB a frame at 51 nodes. Record all four, and the base's figure, in
`docs/perf/m2a-ui/wasm-tick.json`.

- [ ] **Step 2: The render frame with every layer on**

`perf.spec.ts` gains `@perf frame cost on Cut Off at the cut, Truth and Comms on`, as its uncapped test,
opening `/?scenario=/cut-off.json&seed=1&lens=truth&comms=1&probe=light` and seeking to T+06:00 before the
probe's playback, and the same in Picture. Run headed: `cd web && npm run build && PERF=1 npx playwright
test --grep @perf --headed`. Gates (design §7, main §8.2): the render frame p95 ≤ 16.7 ms at 16× with the
panels open; no long animation frame over 50 ms; label updates p95 ≤ 1 ms. Record each in `measurements.md` and
`ui-desktop.json` beside M1.5d's close-out figures (`docs/perf/m1-5/d-desktop.json` and `d-desktop-uncapped.json`, the
probe `m1-5d-1`, taken quiet with the display at 60 Hz, so a held run's frame interval is the display's and the budget is
judged by dropped frames there and by the uncapped run's frame cost: `docs/perf/m1-5/d-measurements.md`), M1.5c's
(`c-desktop.json`, `c-desktop-uncapped.json`, taken loaded at 359 Hz, so they compare only loosely) and M1.5b's, printed
together by `node tools/perf/probe-table.mjs`. The same headed run's probe records the engine's tick in
the browser's worker (`playback.stepMs`, `probe.ts:347–381` at `bced299`): record it in `measurements.md` as D10's headed-Chromium
tick, its p95 and its slowest step, beside the Node figure of Step 1 (the engine part's carry, release note "Carried
forward: to the M2a UI part"). **Stop rule (U5):** if the p95 misses with
the Comms layer on and meets it off, gate RADIO_LINK's posting on the layer (the worker posts it only after a
`{ type: 'layers', radioLinks: true }` message, and the store asks for one frame when the layer turns on
while paused), and measure again; report either way.

- [ ] **Step 3: The scale note**

Write in `measurements.md` what the frame layers cost as the fleet grows, from the formulas, not a run:
RADIO_LINK is N(N + 1)/2 rows at most (N drones and the station), 20 B a row: 1,275 rows, 25.5 KB a frame at 50 drones;
20,100 rows, 402 KB at 200; 125,250 rows, 2.5 MB at 500. The outline hulls are O(S log S) per group. 200 drones or more
already miss the 3 ms tick (M2a, routed to M4), so the UI's own cost there is M4's to measure with the engine's fix,
the Drones list's render at 200 rows among it (M1.5b's carry: `Row` is not memoized and has an inline pointer handler),
named in the release note's carried-forward list.

- [ ] **Step 4: The release note**

`docs/releases/m2a-ui.md`, in the M2a engine note's shape (a one-screen summary, then the evidence; every
figure from a committed file):
- **Headline (D2):** "Raise the mast and the station's direct reach grows from 54.0 % to 90.8 % of the tile
  at 250 m AGL (`docs/perf/m2a/bench-links.json`); in Far Valleys the group in its radio shadow is heard
  again within X s of the raise on all 20 seeds, and after it the station hears Y of the team's
  drone-seconds against Z with the mast down (`docs/perf/m2a-ui/check-mast.json`)". Far Valleys keeps Valley Watch's
  site, so the 54.0 → 90.8 % is its own reach too (`coverage-far-valleys.json`).
- **What a reviewer sees:** moment 3 (Cut Off at the cut: the group out, outlined, counted, frozen; Truth
  shows it working); moment 4's mast half (Far Valleys); the captures.
- **Departure 5 retired:** the links, the custody alerts and the activity from heartbeats (`custody_holders`, one
  function), what a link now promises ("the station heard this drone report holding this track in its last
  heartbeat"), with the poison tests, the Rust equality test and the two restated link tests named, and the figures that
  moved (the scenes Task 5 re-pinned, with `docs/perf/m2a-ui/unheld-scan.md` behind them; the alert rates in
  `docs/perf/m2a-ui/alerts.json`). OD26's T+01:00 and T+05:10 scenes are quoted as re-measured, and the T+05:10 queue
  from `alerts.json`'s `queueAt0510` (M1.5c Task 14's field: `counted`, `worst`, `nothingFlagged` and the `active` rows), as
  measured, beside M1.5c's (`docs/perf/m1-5/c-alerts.json`: counted 0, nothing flagged); "nothing flagged" only if its
  `nothingFlagged` is true, which needs a count of 0 and nothing listed under Active (OD26).
- **Budgets:** Steps 1–3 (D10's headed tick among them), and the minutes Tasks 3 and 13 added to CI (the parity case,
  the `check-mast` gate runner, the two smoke tests), against the shards as `ci.yml` sets them at the PR, each figure
  from a run's list reporter.
- **Decisions:** U1–U15, each with its owner status (U1 OD27; U2 OD28, which overrode the draft; U7 OD29; U15 the
  controller's ruling on "n inside" under View as), the design-lead's rulings on F41's two inks in Truth with Comms on and
  on the Comms row's group (Task 11), and on the icon-only Mesh's glyph (Task 8); the Mesh's measured widths in the strip
  (Task 8), which replace the stand-ins M1.5d's design §3.2 and `stripLayout.test.ts` carried.
- **Honest limits:** with the mast off, Far Valleys' team holds no custody (`custody_fraction` 0.0 on seeds 1 to 3,
  `docs/perf/m2a-ui/far-valleys-mast-off.json`), because the station hears nobody and the operator picture holds no track; a heard drone's state lags its record by up to the contact time (one heartbeat on the ideal channel;
  on the radio, up to 5 s, the default `radio.contact_s` that Valley Watch (radio) and Cut Off keep), so a handover shorter than that may never
  show; the timeline's custody wins are still timed by the drone's record (at most that lag before the station knows
  them), carried to M2d with the display-event checker; a heard drone's clearance guard is timed by the truth step, and
  View as shows none, until M2c's heartbeat guard flag; a drone never heard has no place on the map, only its
  `NO REPORT` row and roster card (OD28), listed once the run passes the contact time; the scripted cut draws only at the
  selection, and Truth's links keep no far-tier filter (M2b); the Comms and Exercise lanes wait for M2b; stalks keep the
  identity tint; under View as an area's "n inside" still counts the viewed drone alone (OD43), as M1.5d left it, unless
  the controller's ruling on U15 has built a drone-side record of teammates' heartbeats by then. No claim rests on the
  cold visitor's run: its record is private (OD20, OD30).
- **Carried forward:** to M2b (the lanes; the watch on the timeline's mark buttons over long contested runs;
  station-known links, which need its neighbor tables, and the far-tier link filter both lenses share), to M2c (guards
  from heartbeats; WHY's "not yet received" note under intent loss), to M2d (the custody wins' timing, with the
  display-event checker), to M4 (the RADIO_LINK bytes at scale; the Drones list's render at 200 rows), to M7 (a lighter
  friendly blue, the M1.5c ruling's tier-3 proposal).

- [ ] **Step 5: The amendments, the study note, the roadmap, `CLAUDE.md`**

- **M2 spec:** §9's drone-contact row: "two tones at constant hue (OD22 and the M1.5c age ruling): heard
  `--friendly`, silent `--friendly-silent`; the NE no-contact badge and `LAST 0:42` in the attention ink"
  replaces "ages on the one staleness ramp by luminance and opacity"; the selected-silent-drone row adds
  "a RADIO section on a heard drone's card"; never-heard drones: "counted in N, with no symbol; a `NO REPORT` row in
  Out of contact with a roster card (OD28)"; §19's amendment to the main spec's §7.2 says the same where it reads "the
  staleness ramp also ages drones" and "luminance ramp" (M1.5c Task 15's note under §9, "Placed in the M1.5 frame",
  leaves the drone-contact row's and §19's ramp wording to this part's U3); §14's M2a UI part marked done, with the exit
  criteria's evidence; §16(b) gains U1–U15 (U1, U2 and U7 marked owner decisions, with OD27, OD28 and OD29; U15 with the
  controller's ruling).
- **M1.5 design §6:** M2a's rows live, each naming its task; §4.1's `--link` "in use: out-of-contact outlines
  (M2a)", and `--friendly-silent` added to the token table; §3.2's crowding rule, whose *Measured* paragraph calls the
  Mesh's widths "the M2a plan's stand-ins until that lane measures its built readout", restated with Task 8's measured
  forms and the breakpoints and test widths they give.
- **Study note** (`docs/study/m2a-radio.md`), a section "What the operator sees": the station's knowledge
  against truth (why the picture holds a silent drone where it last heard it, and why its slot names no operator
  track or station number, only the drone's own identity as last heard); two tones and a badge rather than a ramp
  (OD22, 1472H's brightness levels); why the outline uses the planning model's links; why the custody links and the
  custody alerts come from one engine function over the heard fleet, and what a link promises since ("the station heard
  this drone report holding this track in its last heartbeat"), while the evaluator's churn still counts every transfer and the log only those the station heard; why a
  drone never heard is a roster row and not a symbol (OD28); the mast's reach and why a mesh hides it (§3.3). Interview
  questions with answers: "Why does a silent custodian's card name its slot by the drone's own identity, and never by
  an operator track or station number?"; "Where could a stale match mislead an operator, and what stops it?"; "Why is
  the Comms layer Truth-only in M2a?"; "Why does Far Valleys need a sparse geometry to show the mast?" (answer from `docs/perf/m2a-ui/far-valleys-design.md`: the strict reading leaves no two-team site, and the paper pass is bridged in the engine, so one 6-drone team stands alone); "What may a
  card say about a drone the station has never heard?".
- **Roadmap:** the M2 row's status ("M2a done: engine and UI"), moment 4's "Built in" ("its mast half in
  M2a's Far Valleys; the climb in M2c"), and OD26's line; the carry table's M2 row, whose M1.5d items name this part
  ("'n inside' under View as from heartbeats, and the area labels' figure with it"; the Mesh's widths in `stripLayout`),
  each marked done or carried as built (U15).
- **`CLAUDE.md`:** the commands `./target/release/skein coverage-map --scenario scenarios/far-valleys.json
  --out FILE`, `./target/release/skein check-mast --scenario scenarios/far-valleys.json --seeds 20`, the
  capture command for `web/captures/m2a/` (`CAPTURE=1 npx playwright test e2e/capture-m2a.spec.ts --workers=1`), and
  the URL flags `?lens=truth`, `?comms=1` and `?at=<s>`.

- [ ] **Step 6: The standing gates, and the reviews**

Run, on the branch's last code:
```bash
cargo fmt --all -- --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py && bash tools/parity/parity.sh && bash tools/metrics/summaries.sh --check
node tools/fixtures/alert-logs.mjs --check
./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
./target/release/skein check-contact --scenario scenarios/cut-off.json --seeds 20
./target/release/skein check-mast --scenario scenarios/far-valleys.json --seeds 20
./target/release/skein handoff --scenario scenarios/ridge-handoff.json --seeds 100
node tools/metrics/arms.mjs --check && node --test 'tools/metrics/*.test.mjs'
cd web && npm run wasm && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
```
Expected: all green; custody byte-identical to `custody-keep.json`; 9 `parity ok`; the bundle's gzip size (JS + CSS, by
the start-load loop) against M1.5d's 366,695 B and the 404,732 B ceiling (OD31). The smoke and a11y suites run once, on
one worker, with the QoS watcher on (Global Constraints).

Then, each fresh: `readability-auditor` on the reference scenes and the M2a captures; `design-lead` on the
seven captures against the slot map and OD22; `autonomy-reviewer` on the branch's engine commits (Tasks 1–5)
for leaks past the station's knowledge.

**OD30: the cold-visitor run, at this close-out.** Serve the built app (`cd web && npm run build && npm run preview`),
check the machine's load, and start a fresh `cold-visitor` with only the URL
`http://localhost:5190/?scenario=/cut-off.json&seed=1&at=360` at 1600 × 900 (OD26's scene, `five-seconds-cut-off.md`).
Save its report verbatim, with its screenshots' paths and the build's commit, in the controller's private notes
(outside the repository, in the shape of the M1d cold-visitor record), and score its five-second answers
against `five-seconds-cut-off.md`'s three. The record stays private (OD20) and is never committed; nothing in the
repository cites it. Bring the owner every confusion it reports before the merge; a fix it calls for is a task of its
own, not a change to this commit.

- [ ] **Step 7: Commit**

```bash
git add web/e2e/perf.spec.ts tools/perf/wasm-tick.mjs docs/perf/m2a-ui/measurements.md docs/perf/m2a-ui/ui-desktop.json docs/perf/m2a-ui/wasm-tick.json docs/releases/m2a-ui.md docs/specs/2026-09-28-m2-contested-design.md docs/specs/2026-09-29-m1-5-c2-frame-design.md docs/study/m2a-radio.md docs/roadmap.md CLAUDE.md
git commit -m "docs(release): M2a UI part: contact on the map, Mesh, the station's card and the mast in Far Valleys, with their budgets and D2's headline"
```

## Exit criteria (M2 §14, M2a; the engine part's carries)

| Criterion | Where |
|---|---|
| With the mast down, Far Valleys shows at least one out-of-contact group, outlined and counted in the HUD; raising the mast brings it back within 5 s (behavior and smoke tests) | Task 3 (`check-mast` and its Rust test; the CI gate in Step 5, after `main` is merged into `m2a-ui`); Task 13, Step 2 |
| Mast coverage, mesh contact and picture age reported, mast up and down | Task 3 (`check-mast.json`, `far-valleys-mast-off.json`, `docs/metrics/far-valleys.json`); Task 14, Step 4 |
| A parity case raising the mast mid-run, with a resume across it | Task 3 (`far-valleys` case resuming at 480 s; the Rust resume test at raise − 1, raise, raise + 7, raise + 25) |
| The Picture poison tests (§10), including the selected silent drone, pass, retiring departure 5 | Task 5 (drone truth; the area figures from the station's FLEET, U15); Task 9 (D12, the footprint's station branch and its `showFootprint` gate, and the roster card, OD28); Task 11 (radio links) |
| Custody links only from CONTACT's held columns where contact is 0 | Task 5 (the Rust test: the LINK layer equals CONTACT's held rows on every tick of the cut world, a silent custodian linked to nothing; the two link tests restated against the heartbeat's slot, H-2); Task 13, Step 1 |
| No digest moves: the churn count sees every transfer, the log only those the station heard | Task 4 (the filter after the evaluator loop, `summaries.sh --check` on Cut Off's `final_digest` and churn, H-1); Tasks 1–5 (`summaries.sh --check`, parity) |
| The Lenses rule (M1.5c's): the operator's queue and Mesh in every lens, no station number under View as, the map's new layers by `frameCache.lens` | Global Constraints; Tasks 6–12 (each surface's side); Task 13, Step 1 (the page-wide View-as read) |
| Guards from heartbeats: Task 4's filter, the limit documented, carried to M2c (the heartbeat work's slice) | Task 4; Task 14, Step 4 (honest limits, carried forward) |
| Headed Chromium for the tick (D10) | Task 14, Step 2 |
| The readability check finds no two drone states sharing a stroke | Task 6 |
| `LAST 0:42` ages from `reported_tick` | Tasks 6, 7 (FLEET's age, the heartbeat's); Task 9 (`reported_tick` on the card) |
| Never-heard drones counted in N; with no symbol or CONTACT row, and a `NO REPORT` row with a roster card (OD28) | Tasks 8, 9 |
| OD22's styling; the strides and fixtures in one commit, pinning both `held_kind` tables and the 13-key card | Task 6; Task 4, Step 6 |
| Fleet groups (D23), built and tested with the `fleet-groups.json` fixture, though no committed scenario now uses two (OD38); D2's headline | Tasks 1, 9, 14 |
| `capture-m1d.spec.ts:118` at `bced299` (`:114` at `d1c2893`, `:113` until M1.5c Task 16) | Re-pinned on M1.5b (`35d836c`, D18 at 03:48); confirmed in Task 13, Step 3 |
| Render on demand: paused, ≤ 2 frames over a still window with every new layer on | Task 13, Step 1 |
| The strip's crowding rule shared with M1.5d (R2, OD42 3): the exercise to 80 px, the rate folded, the Mesh compact, then its icon form, then the exercise name leaving; the bell, `T+` and the DTG never drop; the Keys button at the rail's foot | Task 8 (M1.5d's `stripLayout.test.ts` on the re-measured forms: either side of each breakpoint, the rate's fold at 1500 px and over, the non-monotonic 1500 px, every form at 1280 with a two-digit bell; M1.5d's two strip smoke tests); Task 13, Step 1 (every Mesh form in Cut Off's strip, at widths read from the page) |
| The standing gates: custody ≥ 0.80, parity, the WASM tick, cargo, boundary, web tests and smoke, metrics, readability | Task 14, Step 6 |
| OD30: the cold visitor on OD26's contested scene | Task 14, Step 6 (private record) |

## Self-review

**Coverage** (the brief's items; M2 §14's M2a UI list; the engine release note's carries):

| Item | Task |
|---|---|
| 1. Picture from CONTACT: heard against silent (held at `picture_position`, constant hue, the badge); silent groups; custody links from held columns where contact is 0 (departure 5); `LAST 0:42` from `reported_tick` | 5, 6, 7 |
| 2. The Mesh readout: heard/N, groups out, longest silent, antenna; never-heard drones (`NO REPORT` rows, OD28); amber as status | 8, 9 |
| 3. Truth's RADIO_LINK: up directions, weak, cut, flag 8 first | 11 (and 10's ghosts for the ends) |
| 4. The station card: frozen fields, `picture_pos`, the footprint there; the roster card | 9 |
| 5. Far Valleys (OD18): terrain choice, the mast's measurable difference, the mid-run parity case with a resume, the UI view | 2, 3, 8, 13 |
| 6. Fleet groups (an engine feature, unused by any committed scenario under OD38) and D2's headline | 1, 14 |
| 7. The fixture contract | 4 |
| 8. The information boundary: every new layer poisoned | 5, 9, 11 (and 10's Picture case) |
| 9. Render on demand: no periodic clock owing frames, no clamp-style event per frame | Global Constraints; 9 (`sameAnswer`), 7 and 11 (no timer or `requestFrame`); 13 (the still windows) |
| 10. Readability, a11y, captures; OD26's scene; OD30's run | 6, 13, 14 |
| 11. Budgets at 51 drones; 200+ an engine limit (M4); the CI minutes | 3, 13, 14 |
| The silence alert; the Layers rows | 12 |
| Contact display events; the operator's log keeps to what the station heard, the churn count to every transfer (H-1) | 4 |
| The Lenses rule on every new surface | Global Constraints; 6–12; 13 (View-as read) |
| The ledgers' carries: guards from heartbeats (M2c), the Drones list at 200 (M4), mark buttons on contested runs (M2b), WHY's "not yet received" (M2c), D10's headed tick | U10, U8, "Carried, not done here"; 4; 14 (Steps 2–4) |
| The parallel lane: Tasks 1–3 first, Task 3's `ci.yml` held | Sync points; 1–3 (each task's lane mark) |
| M1.5d's carries: the Mesh's forms through `useStripForms` into `stripLayout`, every form pinned (the rate's fold above 1500 px, the non-monotonic 1500 px, 1280 with a two-digit bell), OD42 3's strip; "n inside" from heartbeats (the roadmap's carry); PR #10's CI lesson | 8, 13 (the strip); 5 and U15 (the area figures; View as's half a ruling for the controller); Global Constraints, 13 (browser tests on any runner) |

Out of scope, as the slice order puts it: the exercise panel and lane, the degraded modifier, station-known
links, the measured region (M2b); receipt chips and the climbed chevron (M2c); relays (M2e).

**Placeholder scan.** Four kinds of value are measurements, each with its source step:
- Far Valleys' coordinates, the one polygon, launch point and start edges (landed, Task 2; one area and one launch under OD38);
- `check-mast`'s figures (Task 3, Step 3), from which Task 14's release note fills its X, Y and Z (Task 14, Step 4);
- the re-pinned smoke ticks (Task 5, Step 6, with `docs/perf/m2a-ui/unheld-scan.md`; OD26's fixed scenes never re-pinned);
- the `(est.)` test timings, the debug-build test times, the CI minutes and the budgets (Tasks 2, 3, 13, 14).
- the Mesh's three widths in the strip and the breakpoints and test widths they give (Task 8), which replace the stand-ins
  M1.5d's `stripLayout.test.ts` and design §3.2 carry.
No step says "similar to Task N". The steps that build on M1.5c's code name the sync point (S5–S10) they use; all of
S1–S10 are landed (S8, the last, with M1.5c Tasks 12 and 13; checked at `d1c2893`, and again, with M1.5d's changes to S1,
S3, S5, S6, S8 and S10, at `bced299`).

**Type consistency.** Spelled the same in every task: `Fleet`, `FleetSpec`, `Fleet::{groups, count,
group_of, one_mut}`, `FleetGroupFile`; `bench_steps`/`bench_steps_on` returning `Result<StepBench, CliError>`;
`coverage_map`, `cell_centers`, `station_margin` (`station_coverage` reads both), `reach_margin_db`, `CoverageMap`;
the `fleet-groups.json` fixture; `check_mast`,
`MastCheck`, `SeedMast`, `MAST_BOUND_S`, `MAST_MIN_OUT`, `MAST_MIN_GAIN`; `EventKind::{ContactLost,
ContactRegained}` with `{ drone, last }`; `contact_code`, `held_kind_code`, `link_kind_code`,
`RADIO_UP_AB`, `RADIO_UP_BA`, `RADIO_WEAK`, `RADIO_CUT`; `CONTACT_STRIDE`, `CONTACT`, `CONTACT_CODE`,
`HELD_KIND`, `LINK_KIND`, `RADIO_LINK_STRIDE`, `RADIO_LINK`, `RADIO_FLAG`, `MESH_STRIDE`, `MESH`;
`Frame.{contact, radioLinks, mesh}`; `Held`, `StationDroneInfo`, `decodeStationDrone`,
`QueryResults.station`; `Sim::custody_holders` (M1.5c's, its body swapped); `ContactLayer`, `rowActivity`, `rowSilent`,
`rowGroup`, `contactOf`, `lensContact`, `ContactRows`, `SilentGroups`, `newSilentGroups`, `collectGroups`, `MAX_GROUPS`
(all `scene/contact.ts`); `FrameCache.{contact, contactCount, mesh, radioLinks, groups, groupLabel, groupSize, groupAge,
groupTop, rowGroupIndex}`; `fleetCounts(contact)`; `COLORS.{friendlySilent, link}`, `SILENT_TONE`; `droneCell(state,
silent)`, `DRONE_SILENT`, `DRONE_GROUPED`, `TEXT_DRONE_FLAGS`, `MARK.{group (6), droneGhost (7)}`, `KEY.{group (9),
droneGhost (10)}`;
`LAST_WORD`, `droneLabel(…, silentS,
grouped)`, `groupLabel`, `stationLabel`, `droneGhostLabel`, `badgeText(…, out)`; `labeledGroup`, `convexHull`,
`roundedOutlineInto`, `OUTLINE_PAD_PX`; `SymbolScratch.mpp`; `SymbolWriter.mark`; `StationAnchor` (`mastM`);
`MESH_ATTENTION_S`, `neverHeard`, `listedNeverHeard`, `meshReadout`, `MeshReadout.groups`, `HudFigures.{meshText,
meshCompact, meshTitle, meshAttention, meshGroups}`; the Mesh's measuring twins (`.mesh-twin`) and its `data-form`;
`MeshIcon`; `stationAnswersKey` (`state/queryRule.ts`); the smoke file's `stripReading` and `formEdges`; `mutedText`
(moved from `a11y.spec.ts` into `e2e/frame.ts`);
`ListRow.{go: FlyGoal | null, flyNote, chip}`, `NO_POSITION`, `noPosition`; the store's `stationInfo`,
`setStationInfo`; `layers.comms` (`'comms'` in M1.5c's `LayerToggle`, `ui/layerToggles.ts`, S8), the Layers row `comms`
(Task 11) and `droneSilent`, `groupOut`, `mast`, `droneGhost` (Task 12); `useStationQuery`; `stationCard`, `stationBanner`,
`radioFacts`, `lastReportFact`, `rosterCard`, `fleetGroupOf`, `ROSTER_CLASS`; `Facts`'s `testId`; `positionFact`
(M1.5b's, moved into `cardText.ts`); `FootprintState` (with
`'stationInfo'`), `footprintAnswer`, `FootprintAnswer`, `isStationRecord`, `footprintCenter`; `droneErrorLinesInto`,
`drawErrorLines`; `sceneStats.commsSegments`;
`linkKind`, `isWeak`, `cutCount`, `commsSegmentsInto`, `newCommsOut`, `CommsOut.{solid, weak, broken}`, `WEAK_DASH_PX`;
`commsTag`; `startFlags` (`lens`, `comms`, `at`); `commsEntries` (returning `ExternalEntry[]`), `commsExtra`,
`queueNow` (`AlertsPanel.tsx`), `dronesName`, `REGAIN_BATCH_S`; `OUTLINE_STYLE`, `COMMS_STYLE`; `LINE_PX.{groupOutline,
radioLink}`; the smoke file's
`seekTo` (paused) and `noStationNumberShown`. M1.5c's, used and never redefined: `BOX_PX`, `BADGE_NE`, `BADGE_PX`,
`LINE_PX.badge`, `LINE_PX.contour`, `archPoints`, `stationShapes`, `SIDC`, `SLOT_MAPS`, `FRESH_S`, `custodyClassOf`,
`ageClock`, `altitudeAmplifier`, `lensName`, `ExternalEntry`, `AlertGo`, `alertLog`, `alertsAt`, `alertsNow`,
`AlertEntry.ackKey`, the store's `acks` and `ackAlert(ackKey)`, `custodySince`, `useAlertBadge`, `sampleBadge`,
`readPanel`, `attentionNote`, `goTo`, `boxOf`, `openPanel`, `togglePanel`, `cardInSlot`, `landedFrame`, `layerGroups`,
`LayerToggle` and `LAYER_DEFAULTS` (`ui/layerToggles.ts`), the store's `layers` and `toggleLayer`, `Swatch`, `line`,
`segmentDistancesInto`, `scaleDashes`, `WideLineStyle.dynamicDash`, `disposeWideLines`, `sceneStats` (its
`errorLineSegments` widened to the drone lines), `AttentionIcon`, `[data-glossary]` and the page-wide View-as read,
`MARK.lost` (5), `KEY.lost` (8), `MAX_LOST_MARKS`, `custodiansInto`, `GHOST_UNTRACKED`, `PRIORITY.untracked`,
`countsHidden`, the `untracked-count` span, `SkeinCanvas` and its three registered classes, `alertCount.test.ts` and its
`queueAt0510`, `onCi` and `ciTimeout`; and the engine's
`custody_class` (M1.5c Task 1's fix round). M1.5d's, used and never redefined: `stripLayout`, `StripWidths`,
`StripForms`, `EXERCISE_FLOOR_PX`, `useStripForms`, the message rate's twin, `KEY.grid` (11, beside M2a's 9 and 10),
`LayerToggle`'s `'grid'`, `toggleOff`'s `hasGrid`, the Basemap rows and the store's `basemap`, `FIGURE_HZ` (1),
`QUERY_HZ` (2), `answersKey`, `AnswersState`, `standsStill`, `cardInfo`, `useSampled`'s `resampleOn`, `frameGivesRows`,
`frameGivesLanding`, `figuresReady`, `areaFigures`/`stepAreaFigures`, `Hover`, `ROVING` and `pressesSpace` (OD44),
`window.__skeinFigureClock`, `RenderPacer`'s restore listener, `imageryLoading`. M1.5b's, extended and never forked:
`footprintAnswer`, `FootprintState`, `rescuesFocus`, the `aria-disabled` action pattern.

The test ids: `mesh`, `contact-banner`, `contact-chip`, `last-report`, `row-chip`, `radio-facts`, `comms-count` (new,
each created before the first test that reads it); `list-slot`, `panel`, `back`, `summary`, `facts`, `activity`,
`view-as`, `center-on`, `show-footprint`, `lens-tag` (kept from M1.5a–b); `bell`, `alerts-panel` (M1.5c's); `bell-level`,
`message-rate` with its `data-form`, the exercise's `data-form`, `lens-view-as` (M1.5d's).

**Review Focus.** Each of the five has its test: 1 in Tasks 5 (Rust) and 9; 2 in Tasks 9 and 13; 3 in Task 11; 4 in
Tasks 9 and 13; 5 in Tasks 8 and 9 (the `NO REPORT` rows and `noPosition` in `lists.test.ts`, the roster card in
`stationCard.test.ts` and its poison case in `viewLens.test.ts`, `F` in `keys.test.ts`).

**Departures, each argued above:** U3 (two tones for the spec's ramp, by OD22 and the ruling); U6 (the custody links
and alerts made the station's in M1.5c's one engine function, S9, and what a link promises restated, H-2); U10 (the
operator's log drops a silent drone's wins and guards, after the evaluator, H-1); U2 (never-heard drones as rows, by
OD28, against the spec's "no row"); U5 (Truth's links without M2 §9's far-tier filter, carried to M2b); the station
card's RADIO section reads the station's copy of `heard_station`, not the drone's live record.

## Sync log

**2026-10-11, M1.5d as landed** (`main` at `bced299`, PR #10; M1.5d's plan, release note, `d-measurements.md` and the
roadmap there; the lane ledger's binding carries of 2026-10-04 22:00 (rulings 4 and 5), 2026-10-06 06:20 and 07:15 and
2026-10-08 11:10 (OD42); this lane at `e165735`). Every name Tasks 4–14 take from the web code checked against `bced299`'s
git objects; M1.5d changed no crate, so Tasks 1–3, S4, S9, the engine sections, every gate, threshold and design ruling
stand. What moved:
- **The merge (R3) and the open item.** The lane merges `main` after M1.5d, at the controller's merge step on `m2a-ui`
  from `bced299` (one conflict, the main spec, both sides kept), with the Far Valleys alert-count ruling
  (`CONTESTED_WORLDS`, reported, not gated) and Task 3 Step 5's `ci.yml` hunk there; "The parallel lane", the Repository
  constraint, Task 3's lane mark and Step 5, Task 4's lane mark and Task 5's alert count say so, and the 2026-10-04 open
  item is closed.
- **R2 as landed** (S10, the Global Constraint, U9, Task 8): `stripLayout.ts` and `useStripForms` are M1.5d's, the Mesh's
  steps written there at this plan's stand-in widths; OD42 3 adds step 5 (the exercise name leaves the strip under its
  floor) and moves the Keys button to the rail's foot; the measured figures are design §3.2's. Task 8 writes no layout:
  it measures the Mesh's three forms from twins, passes them through `useStripForms` (no `data-strip="fixed"`, its own
  `flex: none`), restates `stripLayout.test.ts`'s Mesh cases from them (the rate's fold above 1500 px, the non-monotonic
  1500 px, every form at 1280 with a two-digit bell), and teaches M1.5d's two strip smoke tests the Mesh (`fit`, `r2`,
  `S10`, `WIDE`, the 1280 test's `padding`); Task 13's contested test reaches every Mesh form at widths read from the page
  through `stripLayout` itself.
- **D4's rates** (Render on demand, S1, Task 9): text figures at `FIGURE_HZ` 1, queries at `QUERY_HZ` 2; the station
  card's poller polls at the default `QUERY_HZ`, its words sampled at `FIGURE_HZ` through `useSampled` and a new
  `stationAnswersKey` beside `answersKey`; `readability.test.ts`'s cadence pins learn the third `usePolledQuery` caller,
  the second `useSampled` in `DronePanel.tsx` and the station record's no-live-selector check.
- **The Layers panel** (S8, Tasks 11–12): `'grid'` in `LayerToggle`, off by default, so the off list becomes `['grid',
  'comms']`; the toggled rows add `basemap` and `grid`; `toggleOff`'s `hasGrid`; `Swatch`'s `badge`; the rows Task 12
  appends after `station`; the three-lenses test's and the focus audit's error-line checkbox lines.
- **Keys** (Task 11): no collision. M1.5d bound `b` alone; the grid and Go to took no key; `KEY_PLAN` holds `c`, `x`,
  `a`, `d`; `C` is M2a's one key; the `L` test's list and the planned-key check re-anchored; a `C` test in `B`'s pattern.
- **Label keys** (S5, Tasks 7 and 10): `KEY.grid` is 11 and `labelKeys.ts` reserves 9 and 10 for `group` and `droneGhost`.
- **Lists and keys under OD44** (Task 9): the rows are `ROVING` options (Enter or a click selects; Space plays); roster
  rows carry no `hover`; `droneModel` gains its fifth argument at `modelOf`; View-as readiness (`frameGivesRows`,
  `frameGivesLanding`, `figuresReady`) reads the View-as frame's `fleetCount`, which Task 5 leaves as it is.
- **"n inside" from heartbeats** (U15, Task 5): in Picture and Truth the area figures already count FLEET, the heartbeats'
  positions; Task 5 pins that against the drone layer's truth in `viewLens.test.ts`. Under View as they count the viewed
  drone alone (OD43): a drone keeps no record of the heartbeats it hears in the landed engine, so the View-as half is a
  ruling for the controller, an honest limit in Task 14 until then.
- **Browser tests on any runner** (a Global Constraint from PR #10's CI): no wall-clock premise, transient states observed
  from before, `__skeinFigureClock` for clock-relative rules, the loaded timeout rule, `@heavy` by `ci.yml`'s shard rule,
  full suites once per task (OD40); "CI time is tight" refers to the shards as `ci.yml` sets them, PR #10's measured
  times, and the CI-only PR's fifth runner; the QoS watcher for headless runs.
- **Smaller:** the departure-5 grep re-anchored (`lists.ts:265`, `labels.ts:151`, `Hud.tsx:69`, `LabelLayer.tsx:433,447`,
  `trackSnapshot.ts:36`); `ONE_UNHELD_TICK` also places the 1472H block's held-against-hollow reading; the reference
  scenes' gates and budget rule as landed, the one gated 1472H pair holding M2a's attention words; the contested test's
  contrast check runs axe and `a11y.spec.ts`'s muted-text read (moved to `e2e/frame.ts`); captures beside `m1-5/`'s `d-*`
  shots, Relief only; `capture-m1d.spec.ts:118`; `probe.ts:347–381`; the worker's `station` query beside `drone`
  (`resources` first); `Footprint`'s `res.drawnFor`; `writeSymbols`' `hover` now `Hover`; `startParams.ts` exists (the
  test file is new); the Comms row's group added to Task 11's design-lead consult (ruling 5); Task 14 compares the probe with
  M1.5d's `d-desktop.json` and restates design §3.2's stand-in widths.
- **For the controller** (STOP items, the refresh's report): the View-as half of "n inside" (an engine and contract
  choice); whether Task 12 re-measures Far Valleys' alert rates with the comms rows, as the 2026-10-04 ruling (1) says,
  though `alertCount.test.ts` counts the log's annunciations alone.

**2026-10-04, M1.5c Tasks 12–16 as landed** (`m1-5c-alerts` at `d1c2893`, M1.5c complete, its ledger's rulings and
deviations for Tasks 12–16; this lane at `99e9e62`). Every remaining "re-check at the M1.5c merge" marker (Tasks 12, 13,
14 and 16) resolved against that code and removed: none remains. Tasks 1–3, the engine sections, every gate, threshold and
design ruling unchanged; the lane's binding carries folded in. What changed:
- **S8 landed** (Task 12: the dynamic dash, `segmentDistancesInto` from the older end, `DR_STYLE`, `LINE_PX.deadReckoned`,
  `disposeTrailLayers`; Task 13: `layerToggles.ts`, `layers.ts`, `LayersPanel.tsx`, the per-layer `sceneStats` counters,
  `placeholderOf`, `drawsStationAlerts`, the `L` key, the glossary). The S8 row says what landed; the Comms toggle goes into
  `layerToggles.ts` (Task 13's D1), not `layers.ts` (Task 11).
- **The Comms row moves from Task 12 to Task 11.** `layers.test.ts` now holds `LAYER_DEFAULTS` equal to the toggled rows
  and every default on, so Task 11's toggle cannot land without its row and the test's edits (the default-on line becomes
  every default on but `comms`). C-7's principle, the toggled list's edit landing with the row, is kept; the row now lands
  with the toggle. Task 12 keeps the other four rows; the `errorLines` row keeps its label (the smoke test finds its
  checkbox by it) and gains a caption for the drone lines; `LayersPanel.tsx` needs no change.
- **Task 11** also: `DisplayState` (still five fields at `d1c2893`) gains `layers`, with the two other tests that build one;
  `keys.test.ts`'s two `KEY_PLAN` lines (`l` bound by M1.5c Task 13, so `c` leaves `['a', 'b', 'c', 'd', 'x']`);
  `sceneStats.commsSegments`; the three sets freed on unmount.
- **Task 10:** `GHOST_RELATED` gone (removed by M1.5c Task 11's minor round), here and in S5; the error-line gate's test as
  an extracted pure step, `drawErrorLines`, run in Node as `drawTrails` is, with `errorLineSegments` counting all four sets;
  the drone ghost's label leaves the far tier (the tracked vehicle ghosts' rule); a key-uniqueness test over `KEY.drone`,
  `KEY.droneGhost` and `KEY.ghost`.
- **Task 6:** the drone flags in the label text key times `TEXT_DRONE_FLAGS` (1e9), as `TEXT_UNTRACKED`, so drone 5 silent
  never reads drone 6's text; a `LabelLayer.test.ts` pin.
- **R2, the strip's crowding rule shared with M1.5d** (binding): a Global Constraint, and Task 8's mechanism in place of the
  open item m-10 left (one pure `stripLayout`, or M1.5d's if landed; the measured widths re-measured; the icon form and its
  glyph asked of the design-lead; the seven test widths in the unit test, R2's order in M1.5c's laptop-strip test and in
  Task 13's contested test); U9 follows; Task 13's 1366 check reads the compact or icon form.
- **CI** (Task 16): the shards projected past ~15 min (16.5, 18.3, 17.4, 13.9) with the owner's measure-first ruling, in
  the Global Constraints and Task 13; lane browser checks extend existing tests; the parity job's alert-logs step in Task
  14's gates. `ci.yml`'s `gates` matrix is unchanged, so Task 3 Step 5 applies as written.
- **Task 5:** the alert count as landed (`ALERTS=1`, the custody worlds gated, `ALERTS_SEEDS`, staleness's on-delay out of
  the swap's reach; restore the committed report, which `npm test` reads); `alertCount` joins the tests run when the real
  logs regenerate; the departure-5 grep re-anchored (`Links.tsx:48`, `lists.ts:255`); `queueAt0510` as landed.
- **Task 13:** the page-wide View-as read covers `placeholder`, `title` and `aria-label` (M1.5c Task 13's fix round), one
  helper both tests call; captures and readability scenes at the fixed session start (Task 16's `openAt` and `open`); the
  reference scenes' budget re-timed by `16dd10c`'s rule; `capture-m1d.spec.ts:114`; `onCi(ciTimeout(…))`.
- **Task 14:** `queueAt0510`'s `nothingFlagged`; the probe beside M1.5c's close-out figures; §19's ramp wording, which
  M1.5c Task 15 left to U3; Task 7, 10 and 11's layers free their sets on unmount (M1.5c Task 12's convention).
- **Open for the controller:** Far Valleys is a committed custody world that `alertCount.test.ts`'s world lists do not
  name, so `npm test` fails once `main` is merged in; whether it is gated or reported apart is a gate decision (Sync
  points, "The parallel lane", Merge).

**2026-10-03, M1.5c Tasks 7–11 and 7a as landed** (`m1-5c-alerts` at `478fd83`, Task 11 still in review there; its plan
and ledger as amended; this lane at `ca0fddd`). Every "re-check at the M1.5c merge" marker for M1.5c Tasks 7, 7a, 8, 9,
10 and 11, and every name Tasks 4–14 cite from them, checked against that code; Tasks 1–3, the engine sections, the gates,
the thresholds and the rulings unchanged. What changed:
- **The scene's own canvas** (Task 7a): a Global Constraint, and a line in each task that draws three.js objects (Tasks
  6, 7, 8, 10, 11): wide-line sets as `<primitive>`, atlas cells through `Symbols`' one mesh, no class registered.
- **S5, S7, S10** say what has landed: `MARK.lost`, `MAX_LOST_MARKS`, the ghost bits, `KEY.lost`; the icons (`InfoIcon`
  takes no `hollow`), `AlertInput.short`, `focusAlert(key, { take })`, `boxOf`; the bell, `openPanel`, `togglePanel` and
  its focus hand-off, `cardInSlot`; the strip's lines re-anchored (`Hud.tsx:263`, `:305`).
- **Two readings of the queue, not one** (Task 7's m-12 shares the badge's reading between the bell and the rail; the
  panel reads its own): Task 12 routes `sampleBadge` and `readPanel` through one `queueNow(s)`, and its rows meet Task 7's
  polite Attention note.
- **Truth salience** (Task 11): Task 10's drone ghosts are drawn after the tracked vehicle ghosts, beneath the picture,
  so the worst-case symbol test's tail (lost marks, then the untracked ghosts) holds; their labels take their own key
  range, `KEY.droneGhost` (10), never `KEY.ghost` or `KEY.drone`, and stand clear of `PRIORITY.untracked`'s count.
- **The lost square** (Task 8): Cut Off seed 1's T006 is lost at 3,299 and still unacknowledged at T+06:00, so Task 13's
  contested test reads the bell as `alert` until it acknowledges the losses, then `attention`; the five-second record and
  the captures expect the square. Group anchors and drone ghosts are never clicked (`pickUnder`, behind `mapClick`'s gate).
- **The real-log fixture** (Task 8 added its lost and likely-duplicate excerpts, the lost one Cut Off seed 1's T006
  through the cut, Custody events kept): Task 4's filter can touch it and Task 5's swap moves its custody conditions, so
  both run the `alerts`, `Symbols` and `store` tests when it regenerates, and stop if a drop moves.
- **Smaller:** `custodiansInto` landed (Task 5); the departure-5 grep re-anchored at `478fd83`; `describe` unchanged
  beside Task 10's lanes (Task 4); `Panel.tsx`'s stepping unchanged beside Task 7's `handBack` (Task 9); `KEY_PLAN` without
  `n` and `o` (Task 11); the untracked count's landed form and the chrome samplers' (Task 11, Global Constraints);
  `alert-name mono` (Task 12); the shard split and its pressure (Global Constraints; Task 13).
- **Kept for the controller:** the strip's room at 1500 px in replay (M1.5c Task 7 review m-10, carried to Task 8): a
  crowding rule is a design ruling, written as an open item in Task 8.
- **Markers kept:** M1.5c Tasks 12 (the dynamic dash), 13 (the Layers names and `layers.errorLines`, `DisplayState`,
  `KEY_PLAN`'s `l`, `[data-glossary]` and the page-wide View-as read), 14 (`alertCount.test.ts`, `queueAt0510`) and 16
  (the shard balance, `openAt`'s epoch).

**2026-10-03, M1.5c Tasks 1–6 as landed** (`m1-5c-alerts` at `95fc05d`, its plan as amended at `32ed060`; this lane at
`ace6ce0`, Tasks 1–3 and `export-run` done). Tasks 4–14 checked name by name against that code; Tasks 1–3, the engine's
design, the gates and the rulings unchanged. What changed:
- **S5–S7, S10** say what has landed (S5, S6, S7's Task 6 half, S10's order and DTG) and what the M1.5c plan still
  settles; the Sync points' opening says how a name an unlanded task produces is marked.
- **The acknowledgment key** (M1.5c Task 6's fix round): an entry from outside the log is acknowledged by `key@onset`,
  through `ackAlert(ackKey)` alone, and a branch before the onset drops it. Task 12's comms rows keep their keys
  (`silent:2:3480`, `regained:7:3000`); its doc comment and Step 3 say how the queue acknowledges them, and its queue test
  acknowledges one through the store and branches before it.
- **The real-log fixture** (`tools/fixtures/alert-logs.mjs`, M1.5c Task 6): Task 4 checks it stays current; Task 5's swap
  moves its custody events, so Task 5 regenerates it and re-pins only the ticks `alerts.test.ts` names, stopping if a
  premise breaks.
- **The pins a new live cell extends** (M1.5c Tasks 3–4): the atlas's open-stroke count (Tasks 6, 8, 10) and the two
  pins of the atlas conditions drawn now, in `slotMaps.test.ts` and `readability.spec.ts` (Tasks 6 and 8, which add the
  e2e file and run the sprite check).
- **Smaller:** `SymbolGlyph`'s named inks keep M1.5c's `alert`; `put`'s order confirmed; the departure-5 grep's lines,
  the strip's and the Mesh comment's lines in `Hud.tsx` and `readability.test.ts`'s contrast call re-anchored at
  `95fc05d`; Task 7's `KEY.group` in `labelKeys.ts`, after M1.5c Task 8's `KEY.lost`; the `NO REPORT` rows under M1.5c's
  `countText`; OD26's five-second answers read the Tracks list's Needs attention as M1.5c Task 6 made it.
- **Re-check markers** where a task meets a name an unlanded M1.5c task produces: Task 7 (`openPanel`, `cardInSlot`, the
  icons, `read`, `useAlertBadge`, `goTo`, the bell, `alerts-panel`, `alert-name mono`, `Panel.tsx`), Task 8 (`MARK.lost`,
  `KEY.lost`, `custodiansInto`, `writeSymbols`' `alerts`, the lost-mark writer beside `put`), Task 9 (`boxOf`,
  `OrdersPanel`), Task 10 (`timelineMath.ts`), Task 11 (`untracked-count`), Task 12 (the dynamic dash), Task 13 (the
  Layers names, `errorLines`, `[data-glossary]` and the page-wide View-as read, `KEY_PLAN`, `DisplayState`), Task 14
  (`alertCount.test.ts`, `queueAt0510`), Task 16 (the shard balance, `openAt`'s epoch).
- **No change needed:** `trackModel`'s `index` narrowed to `identities` and the Tracks list's Needs attention (no lane
  task calls `trackModel`); View as naming a number by its identity at the tick read (the queue's, read as it is);
  `lensName`, `custodyClassOf`, `FRESH_S`, `isStale`, `ageClock`, `altitudeAmplifier`, `trackCell`, `stationShapes`,
  `archPoints`, the badge anchors, `SLOT_MAPS`' reserved rows, `QUIET_KEYS` (`landedFrame` quiet, `acks` drawn),
  `droneModel`'s signature, `describe`, `ExternalEntry`; the engine anchors (M1.5c Tasks 2–6 touched no crate).

**2026-10-02, conflict-scan fix pass** (the controller's rulings on the conflict scan of this plan: C-1 and C-4 to C-9,
D-1 to D-12, and the slice-order relabel; C-2 and C-3 stay the lane's carries, C-2's code shown as Task 1 landed it).
Code re-checked at `m2a-ui` `1514cef` (Task 1 landed) and at `m1-5c-alerts` `5840a31` (M1.5c Task 2), with the M1.5c plan
there. What changed:
- **C-1.** The lane is `m2a-ui` in the worktree `skein-m2a-ui`; once M1.5c merges, `main` is merged INTO `m2a-ui`, and the
  worktree is switched off the branch or removed before the main checkout takes it (removal deletes its ignored files).
  Every lane mark, the Repository constraint, the merge bullet and Task 3 Step 5 say so.
- **C-4.** Task 5 adds `readability.spec.ts` to its Files and commit and re-pins `ONE_UNHELD_TICK` (and the track its
  check expects) with the smoke scene; it stops for the owner only if T+01:00 or T+05:10 change or no tick with exactly
  one unheld track remains.
- **C-5.** `mpp` is carried on `SymbolScratch`, set by `Symbols` before each `writeSymbols` (B4 keeps its parameters).
- **C-6.** The One holder rule and Review Focus 1: no operator track or station number for a silent drone's slot; the slot
  by the drone's own identity, as last heard. Task 14's study note follows.
- **C-7.** Task 11 leaves `layers.test.ts` alone; Task 12 adds `comms` to its toggled rows with the row.
- **C-8.** Render on demand allows chrome-only samplers (`useSampled`, DOM, never the canvas); the pace tripwire stands.
- **C-9.** Drone runs are `D36-D50` with an ASCII hyphen; Task 12's test reads `D36-D39`, and `fontCoverage.test.ts`'s Mono
  list gains `dronesName`'s texts. The same issue elsewhere: every task that adds a Mono use (Tasks 6, 8, 9, 10) updates
  that test's per-file count, and the Readability constraint says so.
- **D-1 to D-3.** Each vacuous check became one that can fail: Task 4's premise that every drone is heard by the end;
  Task 5's state readers compared under poisoned drone truth; Task 5's silent-links count left the ideal-channel test
  for the radio cut world's check.
- **D-4, D-11.** One grid and one station-link margin in `coverage.rs` (`cell_centers`, `station_margin`), which
  `station_coverage` now reads; the design margin is the radio's own `hysteresis_db` (`reach_margin_db`). Task 2's table
  test takes the landed ±0.05 tolerance, its import and the release build are written out, and `--cells true` throughout.
- **D-5 to D-10.** One source each: `listedNeverHeard` (L-15's gate); `collectGroups` in `contact.ts`, which Task 12's
  comms rows call; `lensContact`; the `fleet-groups.json` fixture pinning `fleetGroupOf` to `Fleet::group_of`; M1.5b's
  `positionFact`, moved to `cardText.ts`; `labeledGroup`.
- **D-12.** `MAX_MARKS` grows by `MAX_DRONES` for the ghosts (Task 10), and the worst-case symbol test learns the ghosts and,
  in Task 7, the group anchors (the same capacity issue with `MAX_GROUPS`).
- **The slice order** (M2 §14, OD7, OD14): the degraded modifier, station-known links (and their neighbor tables) and the
  far-tier link filter are M2b's; guards from heartbeats move with the heartbeat work to M2c (the controller's ruling in
  the new letters); the slot map's reserved `climbed` is M2c's and `relay` M2e's. The custody wins' timing joins the
  carried list, to M2d with the display-event checker. No content was added for any later slice.

**2026-10-02, pre-flight revision** (a pre-flight scan's 4 High, 15 Medium and 26
Low findings and the controller's rulings on it, all applied). Anchored at main `3684c3e`, M1.5c Task 1 at `004a977`
and its fix round at `313ec0c` (`custody_counts` and `custody_class` beside `custody_holders`; `describe` takes
`staleAfterS`; `track_conditions` at `sim.rs:1002`, the guard at `:684–691`; a new transition test whose handover premise
Task 5 watches), and the fixed M1.5c plan at `d6042fe`. What changed:
- **The lane** (controller): Tasks 1–3 run first on `m2a-ui` in the worktree `skein-m2a-ui`, cut from `m1-5c-alerts`
  after M1.5c Task 1's fix round, with general-purpose implementers; Task 3's `ci.yml` hunk is its held Step 5; Tasks 4–14
  run on `m2a-ui` in the main checkout after M1.5c merges and `main` is merged in. Each task carries a lane mark; the
  Repository constraint names both places.
- **Highs.** H-1 (controller): Task 4 filters only what enters `self.events`, after the evaluator loop; `summaries.sh
  --check` and parity join its run. H-2 (controller): Task 5 restates `custody_links_join_custodians_to_operator_tracks`
  and `custody_quality`'s (c) against the heartbeat's held slot, with a reported count of links to silent drones, and
  both files join its commit. H-3: S3 is landed; Task 9 extends `footprintAnswer` (`'stationInfo'` in `FootprintState`, the
  `showFootprint` gate kept) and drops `footprintCells`. H-4: the smoke tests pause before they seek, read the Alerts panel
  by `alerts-panel`, and run axe on `.status-strip`.
- **Mediums.** M-1 the Mesh click is `openPanel('drones')`, `openOutOfContact` gone; M-2 one `alertsNow` caller (`read`),
  `ToolRail.tsx` and `Hud.tsx` out of Task 12; M-3 `.status-strip .mesh`; M-4 `check-mast` in the `gates` matrix (a third
  runner, flagged at the PR), parity's 15.0 min, no ×5.5 for parity; M-5 `describe`, `EVENT_KINDS`, the fixture match and
  `tally_events` learn the contact events; M-6 small scratch worlds, one straight run and a cut-short Far Valleys for the
  debug build, with times in the commits; M-7 the roster card's `aria-disabled` actions; M-8 every ledger carry planned or
  carried (guards → M2c by the controller's ruling, in the slice order's letters; the Drones list at 200 → M4; mark
  buttons → M2b; WHY's note → M2c;
  D10's headed tick in Task 14); M-9 OD26's T+01:00 and T+05:10 scenes and the T+05:10 queue never re-pinned; M-10
  `parseHex`'s `{ r, g, b }` and `contrast`'s `Rgb`s; M-11 the comms words in `StageChrome.tsx`'s own reserved-width span;
  M-12 `commsEntries` goes by `boxOf`; M-13 drone error lines obey `layers.errorLines`; M-14 weak links whole in a dashed
  set; M-15 M1.5c's Lenses rule restated, each surface's side named, and the contested test's View-as read.
- **Lows.** L-1 re-anchored; L-2 `move`; L-3 `contact`; L-4 the guard reads `contact_before`; L-5 `cli.rs:835` and
  `bench --drones`'s refusal; L-6 a custody first group; L-7 every departure-5 comment by grep; L-8 1.23:1; L-9 402 KB;
  L-10 `D4:`; L-11 the regain off `KEEP_S`'s edge; L-12 one group count; L-13 the station anchor's `mastM`,
  `NO_FIGURES`, `TestStore`; L-14 one `Last report`, a text-ink chip; L-15 no `NO REPORT` flash; L-16 no ×5.5 for parity;
  L-17 `TRACK_STRIDE` 14; L-18 the base commit's tick and `m1-5/measurements.md`; L-19 a non-vacuous cut test; L-20 the
  width-role rule learns the new cells; L-21 the station's own slot-map expectation; L-22 S9's step number; L-23 the
  far-tier filter carried to M2b, with why; L-24 the design-lead's ruling before Task 11's Step 3; L-25 the contact-time
  lag; L-26 the focus across the card swap, checked in the browser.
- **Other.** The owner-rulings block and the Spec bullet name no vendor; the binding M1.5c names (`openPanel`,
  `togglePanel`, `lensName`, `custodyClassOf`, `cardInSlot`, `boxOf`, `useAlertBadge`, `custodySince`, `LINE_PX.contour`,
  `[data-glossary]`, the dynamic dash) are used where M2a meets them, and the self-review's lists follow.

### Pre-flight findings applied differently

| Finding | Proposed | Applied | Why |
|---|---|---|---|
| H-3 | `footprintAnswer` returns a new `FootprintSource { id, tick, footprint, pos, agl }` | It returns the store's own record, `DroneInfo \| StationDroneInfo`; a pure `footprintCenter(answer, terrain)` gives the ring's center and AGL in the component; the rebuild skip also compares the record's kind | `Footprint` reads it by `useStore(footprintAnswer)`: a selector that builds an object on every call returns a new identity on every store change, which zustand 5's hook (no equality function) treats as a change on every read; and the selector has no terrain for the AGL. The kind check stops a drone that falls silent at its live answer's tick from keeping the live footprint |
| H-1 (its test, not the ruling) | Assert churn equals the unfiltered figure, or compare `digest()` with base-commit numbers in the test | The filter is placed as ruled; the test asserts the evaluator saw at least every logged transfer, and Cut Off's committed `final_digest` and `evaluation.churn` are the exact check through `summaries.sh --check` | The unfiltered churn is not observable from a test without a flag, and a digest pinned in a unit test is a byte-exact comparison outside parity and replay (`CLAUDE.md`); the committed summary already pins both |
| M-3 | A `Hud.test.ts` or `contrast.test.ts` line for the rule | A `readability.test.ts` line | `readability.test.ts` holds the `app.css` rule parser (`cssTokens().rest`); `contrast.test.ts` tests only the arithmetic |
| M-11 | `data-testid="comms-count"` on the wrapper span | On the live span inside it; the words come from a pure `commsTag(lens, comms, cut)` beside `lensTag` | The wrapper's text includes the hidden reserve spans, which Playwright's `toHaveText` reads; M1.5c's `untracked-count` puts its test id on the live span for the same reason |
| M-12 | `boxOf(points)` for any point, else the first drone | Two or more points: `boxOf`; one: a `point` goal; none: the first drone | `flightScale` clamps a box of no size to the closest zoom; a point keeps the view's scale |
| L-4 | A scratch `Vec<bool>` filled before the truth step | The guard reads `self.contact_before` | That field already holds each drone's contact as the tick began (the last tick's `display_events`, `load_snapshot`, or `Sim::new`), equal to `station_contact()` there, and is disjoint from `self.state`; no new buffer |
| L-15 | Gate on the run passing the contact time | Gate on MESH's `longest_silent_s` above 0, in the list and the Mesh tooltip alike | MESH counts a never-heard drone silent exactly once the run passes the contact time, so the two are equivalent whenever a never-heard drone exists; the web has no contact time (`ViewConfig` carries none), and adding one is a contract change |
| L-26 | A Task 9 unit test | A browser check in Task 13's contested smoke test, before the seek across the cut | The unit suite has no DOM (no testing library, and no new package without the owner); focus moves only in a browser |
| D-6 (conflict scan) | A new pure gatherer over `(contact, fleet, count)` in `contact.ts`, called by `collectGroups` and `commsEntries` | `collectGroups` itself moves to `contact.ts` as the one gatherer, over a structural `ContactRows & SilentGroups`; the display frame passes itself, `commsEntries` a small object over the landed frame | One function, not a gatherer plus a wrapper; `contact.ts` imports nothing from `frameCache.ts`, so the module graph has no cycle. The comms rows now share `MAX_GROUPS` (128): a further group is neither outlined nor alerted, past any scenario's count here |
| D-7 (conflict scan) | One `lensContact` read by all five sites, `stationSubject` among them | Four sites read it (`noPosition`, `selectedDrone`, `DronePanel`'s choice, `footprintAnswer`); `stationSubject` keeps its own lens gate | `stationSubject` reads no contact: the station's card is asked for the selected drone in Picture and Truth whatever its contact (a heard drone's Radio section needs it), so `lensContact`'s `heard` under View as cannot express its gate |
| D-9 (conflict scan) | A new `positionFact(e, n, header, format)` in `cardText.ts` | M1.5b's module-local `positionFact(e, n, frame, format)` moves from `trackCard.ts` to `cardText.ts`, and the drone, station and track cards all call it | The rule was already written once, for the track card, taking the UTM frame each card computes once; a header parameter would be a second form of it |
| D-11 (conflict scan) | `REACH_MARGIN_DB` reuses the existing hysteresis constant | `reach_margin_db(r)` returns `r.hysteresis_db`; the constant goes | No such constant exists: `RadioParams::default` writes the literal 2.0, so the one source is the scenario's own radio field, which the test proves by setting another |

M-15's View-as read leaves out M1.5c's glossary positive control: the glossary is not on the page in that scene (Layers
closed), so the exclusion is kept for consistency and nothing is asserted about it.

**2026-10-01, sync pass** (backup of the draft: `m2a-ui-plan-pre-sync.md`; superseded where the 2026-10-02 revision
above says otherwise). What changed:
- **Owner rulings applied.** OD27 kept U1. **OD28 replaced U2**: never-heard drones are `NO REPORT` rows in Out of
  contact (the baseline frame with the NE badge, in the identity hue at the silent tone; no altitude), with a
  roster-only card (class, fleet group and its policy), fly-to disabled with "No position reported" (row, Center on,
  Footprint, `F`); Review Focus 5, Tasks 8 and 9, the exit criteria, the release note and the spec amendment rewritten;
  the "Never heard: …" note and the "not heard yet" card are gone. OD29 kept U7. **OD30**: the cold-visitor run is now
  Task 14, Step 6 (private record), which needed U14's new `?at=<s>` flag (the visitor gets only a URL).
- **S5–S10 settled from M1.5c's draft**, the sync table rewritten with its exact names; the UI part runs after M1.5c.
  S5: no own `BADGE_PX` or `LINE_PX.badge`; silent, ghost, anchor and mast cells appended after `lost`; the slot map's
  four M2a conditions moved live, with the slot-map test's badge branch extended to a mark-channel badge; `archPoints()`
  and `stationShapes()` used. S6: `LAST_WORD = 'LAST'`; upper-case map amplifiers (`LAST 0:42`, `3 OUT`, `4 OUT`,
  `MAST 90 M`, `TRUE POSITION`), sentence case in panels (`last 0:42 · was holding`, the banner); M1.5c's `ageClock` and
  `altitudeAmplifier` reused. S7: `commsEntries` returns `ExternalEntry[]`; `commsExtra` feeds `alertsNow`'s three
  callers from `landedFrame`; `alerts.ts` untouched. S8: the Comms layer is `layers.comms` (`'comms'` in `LayerToggle`),
  not a store key; the Layers rows in `layerGroups`' shape. S9: Task 5 swaps `custody_holders`, which made the
  worker-side `stationLinks` a second copy of one rule, so it is dropped (U6 rewritten; a Rust test pins the LINK layer
  to CONTACT's held rows). S10: Mesh in the strip's reserved slot.
- **S1, S2, S4 landed** (`m1-5b-lists` at `3e820e5`): Task 9 anchored on `Card.tsx`, `DronePanel.tsx` ("Center on",
  `EYEBROW`, `panelCaption`, `factorsOpen` untouched), `Panel.tsx`'s slot, back and focus hand-back, with `Facts`
  gaining a `testId`; the live query no longer asks for a drone the station does not hear (D12). S4's merged strides
  confirmed. **S3 stays open.**
- **Other facts.** US English throughout; the one holder rule (`holders.ts`) as a constraint; keep-station's rarity
  folded into Task 5's re-pinning (with its own `unheld-scan.md`, and M1.5c's alert rates re-run); `MARK.group` 6 and
  `MARK.droneGhost` 7 (M1.5c took 5); `--link` added to the CSS (it was only in the spec); the badge-width test fixed
  (stroke included); CI kept lean (two smoke page loads, axe and the laptop folded into the contested test, the parity
  job's added minutes recorded); captures `--workers=1`; `capture-m1d.spec.ts:113` was already re-pinned on M1.5b, so the
  hover scan and its files are gone.
