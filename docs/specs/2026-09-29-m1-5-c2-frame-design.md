# Skein — M1.5 C2 Frame: design language

Status: approved by the owner 2026-09-29 (OD13, with every F-choice confirmed, including the taste choices
F3, F11, F13, F17, F22 and F34). Binding: the owner's decisions OD5–OD12, the
controller's rulings TR1–TR7 and the round-2 rulings (§9). Every other choice is the writer's, marked
with an F-number and listed in §9(c); the owner confirmed them all. The amendments (§10) are applied by
the M1.5 slice plans, each slice applying those it owns.

This is the owner-facing half. The companion [build notes](2026-09-29-m1-5-c2-frame-build-notes.md)
("notes §n") carry the implementation detail the plan cites: the engine and frame contract, data
sources, the alert event rules, measurement, tests, risks and the amendment texts. Both build on the
system design ("main §n") and place the M2 spec's operator view ("M2 §n"); both stay binding.
Appendix A defines the Lattice-class traits L1–L15 the design review scores, and Appendix B quotes the
cold visitor's items relied on. **(est.)** marks an estimate.

## 1. Goal and success

**Goal.** Skein reads as a professional C2 console (OD8): a full-bleed map on real terrain, a list of
every entity, cards that explain before they calculate, and queues for what needs the operator.
- M2 and M3 build their UI into this frame, rather than restyling it later (OD9).
- Skein's own strengths stay at the center: the three lenses, the honest custody figure, "Why?", exact
  seek and branching, the keyboard, collision-free labels.
- The M1.5 plan is checked against the roadmap's north star (OD6).

**Success.** M1.5 is complete when all four criteria pass.

| # | Criterion | Who | Pass rule |
|---|---|---|---|
| 1 | Readability | `readability-auditor` | All nine rules of main §9 pass, with this milestone's added checks (notes §9): slot maps, banner, font coverage, label bounds, axe on every new panel |
| 2 | The five-second test, extended | `cold-visitor` | Two screenshots of Valley Watch seed 1, at T+01:00 and T+05:10. For each it answers how many vehicles are held, which one is in trouble, and where the swarm is working. The expected answers are recorded from the seed-1 run before the visit: the custody figure; the first Needs-attention row, or "nothing flagged"; the areas with three or more drones inside. All three must match in both screenshots. §3.1's sketch data are illustrative |
| 3 | Cold-visitor items | The same visitor | The items routed to M1.5 are resolved: #2, #6, #7 and #14. #1 gets its layer slot (Appendix B) |
| 4 | Design review | A fresh design-review agent at M1.5d | Each trait in Appendix A is scored met, partial or missing, citing a capture. The agent is given Appendix A, the capture list and §4.13. It may view the private Lattice images kept outside the repository, but never copies or cites them. It passes when every trait reaches its target, every partial names its deferred piece and milestone, and §4.13's list is clean |

### 1.1 What M1d delivered

M1d's close-out (Task 6c-1) fixes these on this branch. M1.5 builds on them, and claims none of them.

| M1d fix | Item | Commit | In M1.5 |
|---|---|---|---|
| M1d F1: the header's counts fresh once a seek lands | #13 | `9176433` | Kept in the status strip |
| M1d F2: `0 m/s · hovering at its observation point`, for a custodian within 1 m of its goal | #9 | `de87e4f` | The drone card's Speed fact, as shipped |
| M1d F3: area priority P1 (high, weight 2) and P2 (normal, weight 1); the WHY math reads "weight" | #11 | `18ef332` | Kept everywhere |
| M1d F4: a drawing under way stops when the run ends; refusals say "the run has ended", never "tick". Draw itself has been disabled at the end since M1 (`da2e3a6`) | #10 | `9502203` | Kept; the time chip adds RUN COMPLETE (F9) |
| M1d F5: `— msg/s·drone` until measured, with a tooltip saying when | #8 | `1e79131` | Kept in the status strip |
| M1d F6: WHY puts the choice first; "held by Dn"; look-alike rows told apart | #3 | `aee6f82` | Restyled into the card (§4.7) |
| M1d F7: NIS with its 95 % χ² bound, 5.99, in both panels | #12 | `6091d85` | Kept in both cards: the drone card's FILTER section and the track card's Filter fact (§4.7) |
| M1d F8: View as says what its lighter ground means | #5 | `db8644b` | Repeated in the Layers panel's View-as group; the stage keeps its own legend (as built, M1.5c) |
| M1d D1: the strip's hover tip and the "Jumped to …" notice take turns in one line | Audit, rule 4 | `88b55e9`, `25e6679` | Extended to every text in that line |
| M1d D2: controls use the neutral `--control`; `--friendly` only where it means friendly (a test) | Audit, rule 1 | `2ec2edf` | Scoped in §4.1 |
| M1d D3: a dimmed label's words keep ≥ 4.5:1 (text at 0.65 on a pill dimmed to 40 %) while symbols dim to 40 %; a dimmed ghost's name is a pinned 4.17:1 limit | Audit, rule 7 | `db9ff72`, `abc9369` | Kept in §4.1; the ghost limit closed in §4.5 |
| M1d D4: the fall's capture waits out an earlier pulse (test only) | Audit | `a300e13` | — |
| M1d D5: a capture of Truth in 3D | Audit, rule 2 | `ac43f46` | Re-captured in the frame (`a-truth-3d`) |

## 2. Scope

| | Contents |
|---|---|
| **In (OD9: gaps 1–8)** | 1 a full-bleed map, with a labeled exercise boundary and dimmed context terrain (§4.4) · 2 the card inspector (§4.7) · 3 the list rail, by state, with search and fly-to (§4.8) · 4 the alerts queue (§4.9) · 5 the orders log with lifecycle chips (§4.10) · 6 C2 chrome: banner, `T+` clock, time-state chip, cursor readout (§4.3) · 7 the Layers panel as the legend (§4.11) · 8 track trails and a smoothed footprint (§4.6) |
| **With them** | Tokens, type and icons; the Imagery basemap (OD12); TR1's slot maps for every symbol; one engine and frame change: station track numbers and trail history, plus display events for alerts (notes §2–§3) |
| **Pulled forward** | Cold-visitor #2 (routed to M7), #7 (M3 or M7) and #14 (M2 or M7): cheap once the lists and numbers exist. The audit's routed items: Truth-lens salience (#6), labels outside the frame, and the probe's pill as chrome |
| **Out** | M2 content (coverage by age, drone staleness, its layers: placed only, §6) · M3's command layer (escalations, the dial, new orders, removing an area, measure, the debrief) · M7's polish (TR7: imagery tuning, Follow, per-entity history, place names, and 3D, whose cinematic part is optional, at the very end, OD8) · sounds · a light theme |
| **Constraints** | No new package: the fonts and imagery are data (OD11, OD12). Determinism and parity never loosen. The phone is best-effort (§3.3) |

## 3. Layout

### 3.1 Zones at 1600 × 900

The sketch is illustrative. Its glyphs stand for SVG icons, and the status strip, drawn on two lines
here, is one line on screen.

```
┌─────────────────────────── UNCLASSIFIED // EXERCISE — SIMULATED DATA ────────────────────────────┐ 20
│ SKEIN  Valley Watch · Valley of Fire, NV    T+05:10 ▶ 4×  [AT HEAD]                              │
│   ● 11/12 held  1 unheld    ▮▮▮▯ 13 custody · 37 search    3.5 msg/s·drone    (bell) ▲ 2    ?    │ 44
├─────┬──────────────────────┬────────────────────────────────────────────┬────────────────────────┤
│ Trk │ TRACKS 12        [/] │ [Picture|Truth|View as] OPERATOR PICTURE   │ T039         [CUSTODY] │
│ Drn │ NEEDS ATTENTION 1    │                                 [Map|3D]   │ Track · ground vehicle │
│ Are │  ▲ T041 unheld 0:12  │                                            │ Held by D37 and D30    │
│─────│ HELD 11              │   visible stage, 960 × 744 px:             │ since T+03:09. …       │
│ Alr │  T039  D37 D30  0.2 s│   the exercise area, its boundary, and     │ Position 11S QA 2231 … │
│ Ord │  …                   │   context terrain beyond it                │ Custodians 2 of 2  …   │
│─────│                      │                                            │ WHY · HISTORY          │
│ Drw │                      │                               [+][-]  (N)  │                        │
│ Lyr │                      │                               |-- 1 km --| │ [Set high priority]    │
│  ?  │ list slot, 272 px    │   one canvas runs under both panels        │ inspector, 320 px      │
├─────┴──────────────────────┴────────────────────────────────────────────┴────────────────────────┤
│ ▶ |◀ ▶|  ▮    ▮   ■     ▮      (Tracks lane)         T+05:10 / 20:00    11S QA 2231 3450         │
│          ▮▮ ▮   ▮  ▮          (Custody lane)        1× 2× 4× 8× 16×    · 612 m                   │
│          ▮            ▮       (Orders lane)                                                      │
│          ━━━━━━━━━━━━━●━━━━━━━━━━━━━━  Jumped to T+05:08 · D2 → D20 · T013                       │ 72
└─────────────────────────── UNCLASSIFIED // EXERCISE — SIMULATED DATA ────────────────────────────┘ 20
```

| Zone | Size | Holds |
|---|---|---|
| Banner, top and bottom | 20 px each | `UNCLASSIFIED // EXERCISE — SIMULATED DATA`, white on `#007a33`, 12 px Plex Sans 600 (OD10; both edges, as ruled) |
| Status strip | 44 px | Mission-level state only (§4.3) |
| Tool rail | 48 px | Panel and tool icons, with badges on Alerts and Orders |
| List slot | 272 px, collapsible | One panel at a time: Tracks, Drones, Areas, Alerts, Orders or Layers |
| Stage | The rest | One full-bleed canvas, running under the list slot and the inspector |
| Inspector | 320 px | The selection's card; absent with no selection |
| Timeline band | 72 px | Transport, lanes, the slider, the notice line, the clock, rates and the cursor readout |
| Stage furniture | In the visible stage | Top left, the lens bar. Top right, Map/3D. Bottom right, zoom, compass and scale. Bottom center, the seek status, with the probe's pill above it, clear of the banner and the strip. Top center, the draw banner, then toasts. Bottom left, M2's exercise control |

**The visible stage** is the canvas less the panels over it: 960 × 744 px with both panels open (60 %
of 1600), 1,280 px wide with the list only, and 1,552 px with neither.

**Rules** (F1, F2, F5):
- The map keeps at least 60 % of the width at 1600 px.
- Panels are opaque and docked; the one floating panel is M2's white cell.
- Fit, fly-to and the label solver use the visible stage, and treat the furniture and the off-screen
  chevrons as obstacles.
- Toggling a panel never resizes the canvas.
- By default, the list opens on Tracks, and there is no inspector until something is selected.

### 3.2 The laptop: 1366 × 768

**Below 1500 px wide** (F3), the inspector opens in the list slot at 320 px, with a back control (a
chevron icon and "Tracks"). Focus moves to the card, and ↑ and ↓ there step through the list's
entities; the back control or Esc returns focus to the list at the same row. The map keeps 1,046 px
(77 %) with the list, and 998 px (73 %) with the card.

*As built (M1.5b), focus:* Back returns focus to the list row; Esc and Close return it to the
opener, else the row, else the rail. A rename re-focuses the new card's heading only when focus had
fallen from the card, and focus never lands on `<body>` unless a press puts it there (the map takes no
focus) (`6b3e3ef`, `e963fc2`; the card's heading is the `h2`): a focused control that goes away while
the card stays hands it to the `h2` (the final review's I-1, `5973554`).

**What else changes:** the exercise name shortens to the scenario's name, the message rate moves into
the fleet bar's tooltip, and the rates fold into one menu. Below 720 px tall, the timeline shrinks to
56 px.

**What is gated:** the layout, through emulated captures at 1366 × 768 and at 1366 × 630 (what a
1366 × 768 screen shows after the taskbar and browser chrome). The laptop's performance is reported
only if the owner runs the probe on the device, and is never gated (OD5).

### 3.3 The phone

Best-effort (main §8.2): the picture renders, and it is measured and reported, never gated. No design
choice is made for the phone's sake.

## 4. The design language

### 4.1 Color and tokens

Every M1 token keeps its meaning. M1.5 adds neutrals only, and never a new hue for a state.

| Token | Value | Meaning |
|---|---|---|
| `--friendly` | `#4da3ff` | Own assets. On the map: drones, their stalks, the ground station, custody links; the Custody lane's marks. In the chrome, only D2's tested selectors: the custody dot and fleet bar, drone activity chips, a drone's chosen option, View as a drone |
| `--control` | `#aab3bd` (D2, `2ec2edf`) | Every control that sends nothing: the slider's played track and thumb, checkbox `accent-color`, segmented buttons' pressed state, focus rings, quiet buttons, text selection |
| `--intent` | `#a8c4e0` | Operator geometry and orders, and the filled button that sends an operator input (F22; `--bg` text on it reads 10.6:1) |
| `trackFresh` · `trackStale` | `#e8c547` · `#a78d31` | An unknown ground vehicle: fresh, or stale from 10 s, the same hue at 48 % luminance (OD22) |
| `--attention` · `--alert` | `#f0902a` · `#ff5d3a` | Needs the operator: the triangle, the STALE text, the Attention level · a dropped track only |
| `--selection` · `--truth` | `#ffffff` · `#8a939e` | The selection and its footprint outline · the evaluator |
| `--panel-raised` | `#182230` | Row hover, the card's header band, chip grounds (`--muted` on it: 6.29:1) |
| `--muted` | `#95a4b3` | Secondary text: 6.94:1 on `--panel`, 6.29:1 on `--panel-raised` (MIL-STD-1472H's 6:1 for text); the exercise boundary's ink |
| `--banner`, `--banner-ink` | `#007a33`, `#ffffff` | The classification marking only (5.5:1) |
| Unchanged | — | `--text`, `--line`, `--panel`, `--bg`, and the terrain tones |
| Reserved for M2 | — | `--link` `#c3ccd6`, `--white-cell` `#e8ecf0`, `--white-cell-ink` `#0b0f14` |

**Rules:**
- Green is a marking, never a state.
- Imagery is luminance only.
- Focus and context dims symbols and lines to 40 %, but label text keeps ≥ 4.5:1 on its dimmed pill
  (D3).
- No diamond anywhere, on the map or in the chrome (2525's hostile frame), and no crosshair, reticle or
  target box anywhere (F7).
- Text contrast ≥ 4.5:1; non-text UI ≥ 3:1.

*As built (M1.5c):* the two track inks, 5.59:1 for the stale one on its halo and 3.16:1 on lit
terrain, and `--muted`'s 6:1 on both panel grounds are checked in `readability.test.ts`; the tokens
live in `scene/palette.ts` and `ui/app.css`'s `:root`, which the same file holds equal.

### 4.2 Type and glyphs

| Aspect | Rule |
|---|---|
| Family | IBM Plex, self-hosted from IBM's release with the OFL text (OD11) |
| Faces and roles (F8) | Sans 400 and 600, Mono 400 and 600. Mono for identifiers (`D12`, `T039`), clocks, coordinates and the timeline readout. Sans with tabular figures for everything else |
| Ramp | 12 px: labels, chips, uppercase section heads · 13 px: body and values · 15 px: card titles, the clock · 20 px: the custody figure. Nothing below 12 px |
| Loading | The three faces of the first paint (Sans 400, Sans 600, Mono 400) are preloaded, with metric-matched fallbacks, so the swap shifts nothing |
| Glyphs | Every non-letter mark is an SVG icon from the hand-built set, or an atlas glyph in map labels. That includes ▶ ❚❚ ■ ○ ▮ ▲ ⇄ ✓ ▾ ▸ ▹ › ‹ |
| Text code points | Only those the shipped font files cover: Latin-1, plus — – − … → σ χ ≥ ’. A unit test reads the committed files' character tables, and checks every character the UI renders as text (notes §6) |
| Spacing | A 4 px grid; 12 px panel padding; 28 px list rows (≥ 20 visible at 1600 × 900); 16 px between card sections |

### 4.3 Chrome

**The status strip,** left to right:

| Segment | Content |
|---|---|
| Wordmark · exercise | `SKEIN` · `Valley Watch · Valley of Fire, NV`, in muted ink, and the first thing to truncate |
| Mission clock | `T+05:10` in Plex Mono 15 px (TR2), then the Zulu date-time group `301405Z SEP 26` (2525D field W's short form; Plex Mono 13 px, muted; `301405Z` below 1500 px, with the full form in its tooltip), the playhead's instant from the session's UTC start, then the play-state icon and the rate. One clock with the timeline's: the DTG is read in the clock's own sample (`Hud.test.ts`; its format in `dtg.test.ts`). F10 amended: the start is a fact, not an invented date |
| Time state (F9) | `AT HEAD` while the playhead is at the head (the latest tick played). `REPLAY · head T+07:40`, with a chevron icon, while behind it; a click returns to the head. `RUN COMPLETE` at the end, beside M1's disabled Draw |
| Custody figure | `● 11/12 held · 1 unheld`, as today. "Untracked" appears only in M1's "at least n" wording |
| Mesh (M2a) · Authority (M3) | Reserved slots |
| Fleet · message rate | The bar and `13 custody · 37 search` · M1d's `3.5 msg/s·drone`, or `— msg/s·drone` |
| Alerts · keys | A bell in the worst unacknowledged level's token, and the count (`N` opens the panel) · `?` |

**The other elements:**

| Element | Rule |
|---|---|
| Banner | OD10's text at both edges, never covered. Its tooltip reads "Simulation on public data · no classified information · independent project" (F46) |
| Lens bar (F11) | The lens switch moves to the stage's top left, merged with the lens tag: `[Picture \| Truth \| View as D6] VIEW AS D6 · LOCAL KNOWLEDGE`. The lens frames stay around the visible stage. M2's `COMMS` and `EXERCISE CONTROL OPEN` tags join it |
| Lanes (F32) | Three 8 px lanes above the slider. Tracks: confirmations in track yellow, a lost track as a small red square, a likely duplicate as a muted tick half a lane tall. Custody: handoffs in friendly blue. Orders: marks in `--intent`. Below 720 px tall the lanes fold into one strip (`timelineMath.ts`'s `stripHeightPx`). M2 adds Comms and Exercise |
| Notice line | Under the slider, one text at a time (D1): the jump notice ("Jumped to T+05:08 · …"), the strip's hover tip, a lane's name, "No earlier event", the branch notice |
| Neutral toast (F45) | For operator feedback that is not an alert: `--panel-raised`, no severity icon, 4 s. It carries the refusals (orders, high priority, "the run has ended"), the lens preconditions (View as needs a drone, or is off while drawing), and the worker's notices. With the notice line, it houses today's 11 neutral notices. The red alert toast is the only other toast, and it sits above |
| Cursor readout (F12) | `11S QA 2231 3450 · 612 m`: MGRS to 10 m, and elevation above sea level. A click switches to latitude and longitude, for every coordinate in the app (TR2). Bearings are labeled "grid": grid north is within about 1.5° of true |

### 4.4 Map treatment

| Element | Rule |
|---|---|
| Relief | The default basemap (OD12): the hillshade and contours, as today |
| Imagery (F14) | USDA NAIP 2022 (public domain), resampled to 2.5 m per pixel and converted to luminance only. Four 2048 px tiles over the exercise area, about 1.5 MB, at the JPEG quality the build tool picks. Remapped into Relief's luminance range, so every symbol-contrast check holds, with contours off by default. Fetched on the first switch. Never true color: the red-orange sandstone would collide with amber, red and track yellow. At 2.5 m it shows roads, washes and structures, never an identifiable vehicle or person |
| Exercise boundary (F15) | A solid 2 px `--muted` line with corner ticks, labeled `EXERCISE AREA · 10.24 KM` at the lowest label priority. Solid, because it is present. `--muted` is close to the contour ink and to `--truth`, so a Truth capture checks that it still reads as a boundary |
| Context terrain (TR6, F13) | A 30.72 km square at 40 m (1,179,648 B), at half luminance, with no contours, roads or labels. It loads after the first frame, and never reaches the engine. Zoom-out stops about 1.4× past the fit, which is itself clamped so the ring always covers the stage. The seam takes the tile's own edge heights. It stays Relief under Imagery. The budget's reasoning is in notes §6 |
| Instruments (F16) | Zoom buttons, compass and scale; an off-screen chevron for the selection, which flies to it; an optional MGRS 1 km grid, off by default |

### 4.5 Symbology: the slot maps (TR1)

A frame's stroke keeps its 2525 meaning: **solid is present; dashed is planned or proposed.** No symbol
owns the dashed stroke; only previews (a drawing in progress, M3's proposals) and pending order
geometry are dashed.
- **Ownership.** Each condition owns one or more slot values, and no slot value belongs to two
  conditions.
- **The test** (`slotMaps.test.ts`, with `slotSprites` for the pixels) covers drones, tracks, ghosts,
  the ground station and the lost mark, with M2's conditions reserved. The tables below follow
  `scene/slotMaps.ts`; a reserved row names the M2 slice that makes it live, in M2's demo-first order
  (M2 §14).
- **Badges** are atlas-drawn marks of at least 10 px: symbols, not text. The glyphs are F17.

**Drones** (friendly air):

| Slot | Values | From |
|---|---|---|
| Frame | The 2525D friend-air arch, 14 × 17 px, open at its base, solid | M1.5 (handover's dashes retired) |
| Fill | Filled (0.35): holds a slot, including during a handover · hollow: searching · hollow with a center dot: idle | M1 |
| North-west badge (role) | Handover: two opposed half-arrows · relay: an `R` mark | M1.5 · M2e |
| North-east badge (comms) | No contact: a broken ring · degraded: a wave with a bar | M2a · M2b |
| Altitude | Stalk and figure; climbed adds an open up-chevron before the figure | M1 · M2c |
| Label line 2 | `180 M AGL` (`HANDOVER · 180 M AGL` while handing over) · `LAST 0:42` · `DEAF 0:14` · `JAMMED` | M1 · M2a · M2b |
| Tone | The friendly hue at 0.78 luminance while silent (OD22) | M2a |
| Halo ring · emphasis | Selection · focus and context (symbols 40 %; text ≥ 4.5:1) | M1 |

**Tracks** (unknown ground):

| Slot | Values |
|---|---|
| Frame stroke | Solid, always: a stale track is no longer dashed |
| Ink · fill | Age: fresh, or stale from 10 s, the same hue at 48 % luminance · held (0.35 fill) or unheld (hollow) |
| Attention mark, above | A small triangle while the track needs attention: at once when unheld; while stale; from 10 s when short (F44) |
| Outer frame · leader · ellipse | High priority · speed leader (direction of movement) · area of uncertainty (2σ) |
| Trail | The last 60 s, solid; dotted since the last measurement while stale (§4.6) |
| Label line 2 | `UNHELD`, `STALE 0:12`, `1 OF 2`, `HIGH` |

One stale state from 10 s: the stale ink, the triangle, the STALE text and the dotted tail, all on one
tick. Its alert entry waits 10 s more, ISA-18.2's on-delay, as a custody entry does (§4.9).

**Truth ghosts** (true vehicles, in the Truth lens only; cold visitor #6):

| Slot | Values |
|---|---|
| Frame | A solid 1.5 px hollow quatrefoil in `--truth`: neither dashed nor a reticle |
| Untracked | A vehicle no operator track holds, by the evaluator's rule: a 2.5 px stroke, a 30 % `--truth` fill, drawn above every picture symbol |
| Label | `V4` at 12 px on a pill at ≥ 4.5:1, in `--truth` ink, never amber or red. A ghost's name never dims under focus and context, closing the 4.17:1 limit D3 pinned. An untracked ghost reads `V8 · NOT IN PICTURE` (a map amplifier, upper case, on label line 2) and is hidden last: it ranks just below a selected or HIGH label and uses the solver's cover fallback. Any the solver still cannot place are counted in the lens bar (`2 not in picture`); a test checks that every untracked ghost is labeled or counted over the whole run |
| Draw order | Tracked ghosts beneath the picture's symbols, whose frames their halos would cut; untracked ones above every symbol and its ellipse (C9) |

An untracked vehicle becomes the most salient mark in Truth, not the least.

**The ground station** (friendly installation):

| Slot | Values | From |
|---|---|---|
| Frame | A rectangle with a small filled block centered on its top edge, in `--friendly` | M1 |
| North-east badge | Reserved: the mast-up modifier (the 90 m tethered mast) | M2a |
| Halo ring · label | Selection · `GS` | M1 |

Each entity symbol carries its 2525D SIDC, in context 2 (simulation), with a test that its frame
matches (`symbolGeometry.ts`'s `SIDC`; `symbolGeometry.test.ts`). OD23 leaves the simulation frames'
S off each symbol, a documented deviation, since the banner marks the whole display.

### 4.6 Trails and coverage

**Trails** (TR3, F18) show each track's last 60 s from the station's history.
- They are 1.5 px in the track's age ink (fresh, or stale from 10 s: OD22), fade with age, and dim
  under focus and context. A stale track's trail since its last measurement is dotted: 2525D's
  dead-reckoning trailer.
  *As built (M1.5b):* one ink per trail, from `trackColorInto` (the track's own age ink, so the
  two-level age reached the trails with it in M1.5c), and the fade is by opacity (`1d04b35`). In 3D the trails keep the
  followed view's depth testing, so they draw through ridges; one depth policy for all ground
  overlays is M7's.
- They show in Picture and Truth. View as hides them: they are not a drone's knowledge.
- There are no drone or true-vehicle trails in M1.5.

**The footprint** (F19). The selected drone's footprint becomes a smoothed outline, in `--selection` at
60 % with an 8 % fill. Its range ring is solid, and coverage never takes a hue.
*As built (M1.5b):* the alphas are `FOOTPRINT_OUTLINE_ALPHA` (0.6), `FOOTPRINT_RING_ALPHA` (0.4)
and `FOOTPRINT_FILL_ALPHA` (0.08). The outline is the pure `outlineLoops` (marching squares, then
Chaikin), and M2a swaps `footprintAnswer(s)` (`2aac318`, `811f3dc`).

### 4.7 The card

A card runs top to bottom through a header, a summary, a facts grid, sections and an action bar.
- **Header:** the symbol, the ID in Plex Mono 15 px, an eyebrow, the chips, and the freshness.
- **Summary:** one or two sentences, built from existing fields only.
- **Facts:** two columns, each a 12 px label over a 13 px value.

| Part | Drone card (F20) | Track card (F20, F38) |
|---|---|---|
| Name | `D6` | The station number, `T039`: the operator's only track name |
| Summary | "Holding T039 since T+03:55, when it outbid D4. It expects to see it about 72 % of the next 20 s, weighted by range." | "Held by D37 and D30 since T+03:09. Last measured 0.2 s ago, moving NE at 8 m/s." |
| Facts | Position (MGRS) · Altitude (`249 m AGL · 861 m MSL`) · Speed and heading, with M1d's `0 m/s · hovering at its observation point` where it applies · Task · From GS · Last report | Position · Speed and heading · Custodians (`2 of 2`, amber when short) · Uncertainty (2σ) · Last measured · From GS · Filter: NIS at the custodian, with M1d's 5.99 bound · Origin: `origin D12 · #26`, the fused identity, shown only here |
| Sections | WHY · KNOWS · FILTER (NIS with M1d's 5.99 bound) · RADIO from M2 | COVARIANCE (the ellipse glyph and its axes) · CUSTODY HISTORY · IDENTITY (its merges) |
| Actions | Quiet: `View as D6`, `Center on`, Footprint. No filled button until M3 gives drones orders | Filled: `Set high priority` (`H`) or `Clear high priority`. Quiet: `Center on` |

**WHY** (F21) restyles M1d's F6:
- the chosen option first, with the friendly bar;
- "held by Dn" on options another drone holds;
- look-alike rows told apart;
- the math, `weight 1.0 × visibility 0.72 × travel 1.00 × (1 + 0.05)`, under "Show factors", closed by
  default.

**Chips** are uppercase 12 px, in token colors: filled for the current state, outlined for a secondary
one.

**Buttons** (F22). A filled button always sends an operator input, in `--intent`. Every other action
is a quiet button in `--control`.

### 4.8 The list rail

The Tracks, Drones and Areas panels share one pattern:
- a header with its count;
- a search over names, and over identities an operator may type (`T12.26` or `12.26` finds `T039`);
- sticky group headers;
- 28 px rows.

Groups and rows (F23):

| Panel | Groups, top to bottom | A row |
|---|---|---|
| Tracks | **Needs attention** (active attention entries, and unacknowledged losses, whose Go to reaches the last measured position) · **Held** · **Not yet held** (unheld under 10 s). A muted note, "at least n declared vehicles have no track", appears only when tracks are fewer than declared vehicles | Icon · `T039` · `held · D37 D30`, `unheld 0:12` or `stale 0:12` · age |
| Drones | **Needs attention** (a clearance-guard event in the last 60 s) · **Custody** · **Searching** · **Idle**. M2a adds **Out of contact** first | Icon · `D12` · its task · AGL |
| Areas | **Operator** · **Scenario** | Swatch · name · `P1` or `P2`, as M1d ships · drones inside now |

**Row behavior:**
- Hover highlights the entity on the map, without selecting it.
- A click or Enter selects it and flies to it.
- Rows re-sort at most once a second.

The Drones panel shows every drone's task, and opens its WHY in one click. That partly answers OD6's
note that "Why?" is discoverable only by clicking a drone; the rest stays with M3 and M7.

### 4.9 Alerts (TR5)

Three levels, each shown by icon shape and color together. Red is a dropped track, and nothing else.
The derivation rules are in notes §3 (F40).

| Level | Icon, ink | M1.5 triggers | M2 adds | M3 adds |
|---|---|---|---|---|
| **Alert** | Filled square, `--alert` | A track dropped with no other track within 100 m of it at the same moment, its last measurement (F26) | — | — |
| **Attention** | Filled triangle, `--attention` | For 10 s, a track below its slots (unheld or short) or stale; any terrain-clearance guard event (F25) | Drones silent for 30 s, one entry per group · a degraded sole custodian | A decision needed · an order refused by a drone |
| **Info** | Hollow ring, `--muted` | A drop with another track within 100 m of it at that moment ("likely duplicate") · the run complete | Back in contact · an order done · interference first measured · a relay formed | A decision answered or defaulted · an order superseded |

**Rules** (F27–F29):
- **Every entry** names its entity, and offers Go to. Its time seeks there.
- **The badge** shows the worst active level, and the count of active entries: those unresolved and
  unacknowledged. Info entries never count.
- **Acknowledgment** dims an entry and never deletes it. Attention entries resolve by themselves when
  their condition clears. Repeats merge into one open entry per entity and condition.
- **Acknowledgment follows ISA-18.2's states:** unacknowledged (filled, counted), acknowledged
  (hollow, muted, kept while it holds), returned to normal (`CLEARED`, kept 60 s).
- **"Unheld" and "short" are one entry,** custody below its slots (C5): its words say the current
  state, and a fall from short to unheld annunciates it again.
- **The red toast** fires only when playback crosses a drop. A seek, a seek's preview or a branch never
  raises one. Drops within 5 s share a toast. There are no sounds.
- **The queue follows the landed playhead.** Preview frames during a seek fire nothing.
  Acknowledgments survive seeks; one whose event a branch removed is cleared.
- **A lost track** leaves a hollow red square at its last measured position, labeled
  `T041 · LOST · LAST MEASURED T+04:40`, for 60 s or until acknowledged; a click opens its entry.

### 4.10 Orders

The Orders panel holds one card per operator input in the session, newest first, including inputs the
engine refused.

| Stage | Lifecycle chips (F30) |
|---|---|
| M1.5 | `SENT` (queued) → `AT STATION` (applied) · `REFUSED`, with M1d's wording · `ENDED` (high priority cleared, or its track dropped) |
| M2b | `RECEIVED 31/50` → `DONE`, with a receipt bar |
| M3 | `DRAFT`, `ACCEPTED 29 · REFUSED 2`, `SUPERSEDED`, `CANCELED` |

- **The chips.** The current state is a filled neutral chip, with past states in muted text beside it.
  A card's title reads, for example, `Watch area · Ridge watch · P1`.
- **On the map,** an order's geometry is dashed until `AT STATION`.
- **The rail's badge** counts orders still in progress.

### 4.11 Layers and legend

The Layers panel (`L`) is the legend (F31). Every swatch is drawn by the map's own code, and a row
toggles only where hiding is safe.

| Group | Rows |
|---|---|
| Basemap | Relief or Imagery (`B`) · contours (on in Relief, off in Imagery) · roads · context terrain · the MGRS grid (off) · the exercise boundary (always on) |
| Picture | Drones and their badges · tracks: fresh and stale, `HIGH`, the attention mark, in 2525's terms the area of uncertainty (2σ) and the speed leader · the pairing line (custody links) · trails, and dead-reckoned (dotted) · watch areas (P1, P2) · the selected drone's footprint · orders in progress · lost tracks |
| Truth (Truth lens only) | Ghosts, tracked and untracked · error lines |
| View as (View-as only) | The drone's search coverage, in M1d's F8 wording; the stage keeps its own legend too |

The Basemap group ends with the sources: "Elevation USGS 3DEP · Imagery USDA NAIP 2022 · Roads US
Census TIGER/Line". The Picture group ends with the simulation note: every symbol is in 2525D's
simulation context, and no S is drawn on each (OD23). The panel ends with the glossary
(MIL-STD-1472H §5.17.14.2.7). The rows and their swatches are `ui/layers.ts`'s, each drawn from its
map layer's own style (`layers.test.ts`).

### 4.12 Motion and icons

**Motion** (F33). Main §9 rule 8 holds.
- The camera's fly-to (at most 400 ms, eased out) is the only new transition, and §10 names it in rule
  8.
- Panels open and close without animation.
- One pulse marks an attention onset, and one marks each drone an event jump names.
- Reduced motion turns camera moves into cuts.

**Icons** (TR4) are a hand-built SVG set in `web/src/ui/icons.tsx`.
- **The grid:** 16 px, or 20 px in the tool rail, with 1.5 px strokes, in `currentColor`. Each icon's
  button carries its name and key.
- **The set:**
  - panels: tracks, drones, areas, alerts (a bell), orders, layers;
  - tools: draw, keys, zoom, search, close;
  - controls: acknowledge, chevrons, visibility, the play state and transport;
  - marks: the three severities (square, triangle, ring), the handover badge, the climbed chevron, the
    lost square;
  - **Center on:** a navigation arrow, never a target box or reticle (F7).

### 4.13 Skein's own identity

| Skein keeps its own | It never uses |
|---|---|
| Its palette: dark blue-gray, friendly blue, unknown yellow, the neutral `--control` | Anduril's names or marks, or Lattice's palette combination (near-black, cyan friendly, magenta neutral, an amber full-width call to action) |
| IBM Plex and the `SKEIN` wordmark | Lattice's icons, fonts or silhouette entity icons. 2525D's simulation amplifier, an S, is a standard device: Skein leaves it off each symbol under OD23 and says so in the legend |
| 2525 frames and plain C2 words | Its microcopy: "Return to Live", "Assign Task", "Anchored to Track", "Entity Explorer" |
| Its own captures | A screenshot of Lattice anywhere in the repository |

## 5. Interaction

- **Selection** comes from the map, a label, a list row, an alert's or an order's Go to, or an event
  jump. Esc backs out in order: the keys list, a drawing, the search, the selection.
- **Center on** (F35; "Fly to" until M1.5b) centers the entity in the visible stage and keeps the
  zoom, unless the entity sits inside an aggregate badge (then it zooms to the middle tier). It starts on the next frame, and a pan
  interrupts it. `F` with nothing selected fits the exercise area.
- **Show factors** opens WHY's math, and stays open per entity type for the session.
- **Event jumps** (F34, cold visitor #7) come from `[`, `]`, a mark, or an alert's time. Each seeks and
  pauses, selects the event's track (or drone, or order), and labels and pulses the drones it names.
  The alert transition events are neither marks nor jump targets.

**Lenses** drive the map, the lists and the card. The queues are the operator's, and no lens changes
them (F37). Under View as they keep every entry, the count and the red toast, so no alarm is hidden by
the view, and they name tracks by identity (`D12·#3`), as the timeline does: no station number shows
in that lens. Every Go to from them returns to the operator picture first, a jump's alert and frame
actions run only outside View as, and the map's alert marks follow the lens, so none is drawn under
View as (M1.5c).

| | Picture | Truth | View as Dnn |
|---|---|---|---|
| Map | Station knowledge, with trails | Adds ghosts (§4.5) and error lines | The drone's own tracks, claims and coverage; no trails |
| Tracks panel | Station numbers | Adds an evaluator column, and a **Not in the picture** group, with Go to the ghost | The drone's own tracks, labeled `D12·#28`, never a `T` name |
| Card · status strip | §4.7 · the operator's figure | Adds the evaluator's pairing · the evaluator's figure | The drone's own record · the operator's figure |
| Alerts · Orders | The operator's queue | The same | The same queue, tracks named by identity |

**Keys** (F36). Every M1 key keeps its action. The new ones:

| Key | Action |
|---|---|
| `L` · `/` | The Layers panel · search the open list |
| `F` | Center on the selection, or fit the exercise area |
| `B` | Switch between Relief and Imagery |
| `N` · `O` | The Alerts panel · the Orders panel |
| `↑` `↓` `Home` `End` `Enter` | Move within a focused list, the rail, or a card that replaced the list; only while focused |
| Reserved | `C` and `X` for M2; `A` and `D` for M3 |

A test asserts that every key is bound once.

## 6. What M2 and M3 slot in

| From | Element | Place in the frame | Rule |
|---|---|---|---|
| M2a | `Mesh 46/50 · 1 group out` | The status strip's slot; a click opens Drones at *Out of contact* | Amber while a drone has been silent for ≥ 30 s (M2 §9) |
| M2a | Silent drones | Map: the no-contact badge, the ramp, `last 0:42`. Drones: an *Out of contact* group. Card: the neutral "as last heard" banner, in the past tense | Slot map |
| M2a | Group outlines | Map; a Layers row | Neutral |
| M2a, M2c | Comms layer (`C`) | A Layers group; a `COMMS` tag in the lens bar | Neutral, with three independent cues: the pattern shows weakness (dotted, else solid), a chevron shows a one-way link, and the width shows a bridge (3 px, else 1.5 px). A weak one-way link is dotted with its chevron. Picture draws station-known links in `--link` (6.3:1 on lit terrain); Truth draws true links in `--truth` (3.3:1). The two inks are only 1.9:1 apart, so a lens never draws both (the F41 ruling) |
| M2b | Order receipt | Orders chips `RECEIVED 31/50` → `DONE`; a receipt bar; a `31/50` badge on the map | Nothing blocks on receipt |
| M2 | Search coverage by age (cold visitor #1) | A Layers row under Picture; `searched 0:42 ago` in Areas | Luminance only, beneath the areas |
| M2c | Degraded drones · interference (measured) | The north-east badge and a RADIO card section · a hatched neutral Layers row, on by default | Never a threat ring (M2 §6.6) |
| M2c | Exercise control (`X`) | Floating at the visible stage's bottom left: the only light surface, with its white-cell band, a hatched stage frame and tag, its own log, and the *Exercise* lane. Never in Alerts or Orders | M2 §8 |
| M2 | Alerts and lanes | The rows of §4.9; the *Comms* and *Exercise* lanes | §4.3 |
| M2d | Relays and climbs | The north-west `R`; the climbed chevron; the relay option in WHY | Slot map |
| M3 | Escalations | *Attention* entries with a `DECISION n` count. The inspector shows a decision card: the question, why, a dashed map preview, the recommended option as the filled button, the alternative, "Keep current plan", and the default's countdown. `A` or `D` answers | §4.7, F22 |
| M3 | Orders and approvals · the dial · measure · debrief | M3's chips on order cards, and new tools under Draw · an *Authority* panel and the strip's slot · measure in the tool rail · the debrief in the inspector at RUN COMPLETE | §4.10 |

## 7. Budgets

Main §8.2 holds with the new chrome (F42). Notes §8 gives the measurement methods.

| Budget | Target |
|---|---|
| Render frame, p95, desktop | ≤ 16.7 ms at 16×, with the panels open, a track selected and trails on, in Relief and in Imagery |
| Long animation frames, desktop | None over 50 ms during 16× playback |
| Label and panel updates, p95, desktop | ≤ 1 ms and ≤ 2 ms (labels: 0.1 ms at `897b3cc`) |
| Interaction | A visible response ≤ 100 ms; INP ≤ 200 ms; fly-to done within 400 ms |
| TTI · LCP · layout shift | ≤ 3 s · ≤ 2.5 s · ≤ 0.1 |
| Fonts · context · imagery | ≤ 250 KB committed (about 120 KB fetched, est.) · ≤ 1.2 MB · ≤ 1.6 MB (about 1.5 MB, OD12), fetched only on a switch |
| Default cold load | ≤ 5 MB transferred (about 4.0 MB, est.) |
| Main bundle, gzipped | ≤ +50 KB over today's 355 KB |
| WASM · engine tick · seek | As main §8.2 (216,323 B at M1d · ≤ 3 ms · ≤ 500 ms) |
| Laptop · phone | Reported only if the owner runs the probe; not gated (OD5) · best-effort, reported |

## 8. Slices

The order is **canvas, entities, queues, imagery**: each slice changes the first screenshot more than
the next would (F43).
- **Sizes:** S is 2 days or less, M is 3–6 days, L is 1–2 weeks, for one developer.
- **Gates:** every slice passes M1's standing gates, and its exit criteria are in notes §10.
- **Captures** go in `web/captures/m1-5/`.

| Slice | Headline and contents | Size | Captures |
|---|---|---|---|
| **M1.5a** Canvas and chrome | "The map fills the screen: a labeled boundary with real terrain beyond it, the banner, and a status strip with a mission clock." Tokens, Plex, icons, the tool rail, the boundary, context terrain, the strip, the lens bar, the cursor readout, the notices, the laptop layout | L | `a-five-seconds-1600`, `a-five-seconds-1366`, `a-five-seconds-1366x630`, `a-3d-context`, `a-truth-3d`, `a-boundary-truth`, `a-replay`, `a-cursor-2x` |
| **M1.5b** Lists and cards | "Find any track or drone, fly to it, and read its card." The engine change first, as its own reviewed step (station numbers, trail history), then the lists, the card, trails, the footprint, and event jumps | L | `b-track-card`, `b-drone-card-factors`, `b-trails-4x`, `b-footprint`, `b-jump`, `b-search` |
| **M1.5c** Alerts, orders and legend | "What needs the operator, at a glance." The display events, alerts, orders, Layers, the slot maps for every symbol with their test, Truth salience, the lanes | L | `c-alerts`, `c-lost-track`, `c-orders`, `c-layers`, `c-handover-4x`, `c-truth-ghosts`, `c-lanes` |
| **M1.5d** Imagery and close | "Imagery under the same symbols; the frame audited and visited cold." NAIP, the grid, the budgets, the re-audit, the cold visitor, the design review, the notes | M | `d-imagery-1600`, `d-imagery-1366`, `d-imagery-selected`, `d-grid` |

In all, about 5–7 weeks (est.).

## 9. Decisions

### (a) Owner decisions

| # | Decision |
|---|---|
| OD5 | Skip the laptop and phone probe runs for M1; the release note says "not measured" |
| OD6 | No showing before M7. Development keeps a short north star, and every milestone plan is checked against it. "Why? is discoverable only by clicking a drone, and the first screen reads empty" stays recorded for M3 and M7 |
| OD7 | The M2 plan is demo-first. §6 gives every beat of its story a place |
| OD8 | The main objective is a Lattice-level professional defense C2 presentation, look, feel and UX. Cinematic work is an optional extra, only at the very end |
| OD9 | A new milestone, M1.5 C2 Frame, before M2: "A short 'Skein C2 design language' spec goes to the owner for approval first. Then the frame is built." Gaps 1–8 |
| OD10 | The banner reads `UNCLASSIFIED // EXERCISE — SIMULATED DATA`, in the standard green |
| OD11 | IBM Plex Sans and Plex Mono: self-hosted font files under the OFL, no npm package |
| OD12 | A luminance-only (greyscale) NAIP imagery layer, switchable, with Relief as the default; about 1.5 MB; no new dependency |

### (b) Controller rulings (quoted as recorded)

| # | Ruling |
|---|---|
| TR1 | "Dashed frames take their MIL-STD-2525 meaning (planned or proposed). Handover moves to a modifier, in a fixed slot map for drone modifiers." Round 2 extends it to all symbols |
| TR2 | "The default readout is MGRS, with lat/long on toggle. The clock is a mission-elapsed `T+` in Plex Mono." |
| TR3 | "Station-side track history in the frame (60 s at 1 Hz), so trails survive seeks." |
| TR4 | "A hand-built SVG set; no icon library." |
| TR5 | "Three levels. Red is reserved for a dropped track only. Severity shows by shape and colour." |
| TR6 | "Display-only terrain beyond the exercise boundary, within an asset-size budget the frame spec sets." |
| TR7 | "M7 is the Lattice-class polish pass (imagery tuning, motion, per-entity history, 3D) plus the application-ready release. No trailer." |
| Round 2 (2026-09-29) | M1d's fixes recorded as §1.1 · F24 dropped: P1 and P2 kept · D1, D2, D3 and D5 carried · TR1 for every symbol, with Truth salience · glyphs as icons, with a font-coverage test · the traits in Appendix A, with a named reviewer · the document split · F4 kept: the banner at both edges · F38: the station number is the operator's track name, and the fused identity only a fact · F41: weak links dotted, one-way solid with a chevron, refining M2's D25 · the laptop gated on its layout, its performance reported only · the phone best-effort · main §3, M7 and M8, and the roadmap left to Task 6c · the alert edge cases · a drop's mark at its last measured position |

### (c) The writer's choices, for the owner to confirm

**Taste** choices shape what the owner sees; please decide those one by one. The **technical** ones
can be confirmed as a batch.

| # | Choice | Kind |
|---|---|---|
| F3 | On a laptop, the card replaces the list, with a back control, and ↑/↓ keep stepping | **Taste** |
| F11 | The lens switch moves to the map's top left, merged with its label | **Taste** |
| F13 | Terrain beyond the boundary at half brightness, staying relief even under Imagery | **Taste** |
| F17 | How the states look: handover and relay badges, a climbed chevron, solid gray ghosts, and a filled, bolder ghost for an untracked vehicle | **Taste** |
| F22 | A filled button, in pale intent blue, only for sending an order | **Taste** |
| F34 | Jumping to an event pauses playback and selects what it names | **Taste** |
| F1, F2, F5 | The rail, list and inspector widths; one canvas under docked panels; the list open by default | Technical |
| F6, F7, F8, F10 | The new neutral tokens (`--panel-raised`, the banner pair); no diamond on the map, and no reticle; Plex roles and sizes; `T+` time only. Amended in M1.5c: no diamond anywhere (§4.1), and the Zulu DTG beside `T+` (§4.3) | Technical |
| F9, F45, F46 | The time chip; where neutral notices go; the banner's tooltip | Technical |
| F12, F14, F15, F16 | Coordinates; imagery processing; the boundary line; the map's instruments | Technical |
| F18, F19, F20, F21 | Trails; the footprint outline; the cards' sentences and facts; WHY restyled from M1d | Technical |
| F23, F25, F26, F44 | The list groups; the 10 s attention thresholds; a drop beside another track as info, checked against the evaluator; the stale track's cue | Technical |
| F27, F28, F29, F30 | The lost mark; acknowledgment across seeks; toasts only for red and never on a seek; the order states | Technical |
| F31, F32, F33, F35, F36, F37 | Layers rows; timeline lanes; motion; fly-to; new keys; lenses driving the lists | Technical |
| F39, F40, F42, F43 | Where the numbers and trails live (notes §2); alerts from the event log; the budgets; the slices | Technical |

## 10. Amendments (applied after approval; texts in notes §12)

| Spec | Sections touched |
|---|---|
| Main | §4.3 frame layers · §5.6 display-only context and imagery · §7.1 the C2 frame, and the staleness tint becomes M2's coverage layer · §7.2 TR1 for every symbol, trails, the lost mark, the boundary, basemaps, the footprint · §7.3–§7.6 the lens bar, card, lanes, time chip, order chips, status strip · §8.1–§8.2 the new checks and budgets, and the emulated layout gates at 1366 × 768 and 1366 × 630 · §9 rule 1 (imagery, the banner's green, `--control`), rule 7 (IBM Plex; glyphs as icons), rule 8 (the fly-to), validation (every symbol's slot map; "where the swarm is") · §10 NAIP and Plex |
| M2 | D15 and §9's drone row (handover as a modifier) · D25 and §9's Comms and Truth rows, refined by the F41 ruling · §9's placements, the M2 alert rows and the coverage row · §8 the white-cell panel · §4.2 the receipt chips · §10 the poison tests · §11 `SNAPSHOT_FORMAT` (7 after M2a's engine), and the numbers kept through M2b · §12 · §14 the slot-map test · §17 item 7 |
| M1.5 plan's docs task | Main §2 principle 6 (OD8: a professional C2 presentation at Lattice's bar is the main goal) · the roadmap: the staleness tint becomes M2, the font decided (OD11), and the M3 items F9 brings forward marked as moved · `CLAUDE.md`'s M1.5 capture command, at M1.5a once captures exist |
| M1d's Task 6c (referenced) | Main §1 and §3 (the M1.5 row, M7 and M8), and the roadmap's M1.5, M7 and M8 rows and north star (OD8, OD9, TR7). Not repeated here |

### 10.1 As built in M1.5b

What M1.5b built where it differs from, or settles, the text above. Commits are on `m1-5b-lists`.

- **Focus order** (§3.2, §5). Back returns focus to the list row; Esc and Close return it to the
  opener, else the row, else the rail. A rename re-focuses the new card's heading only when focus
  had fallen from the card. Focus never lands on `<body>` unless a press puts it there (the map
  takes no focus): a focused control that goes away while the card stays, as the drone card asks
  again after a seek or a track card's track leaves the picture, hands the focus to the card's `h2`,
  and Footprint under View as is `aria-disabled`, not disabled (the final review's I-1,
  `5973554`). After "Operator picture" it goes to the card's `h2` (`6b3e3ef`, `220f2a0`,
  `e963fc2`).
- **The card under View as** (§4.7, §5). A track card is the drone's own record: its caption reads
  "D12's own record", a track the drone does not hold reads "Not in D12's picture", and the priority
  action is replaced by a quiet "Operator picture" button that returns to the operator's lens. The
  caption is linked to the card's `h2` by `aria-describedby` (`3e820e5`, `f5c4b2f`, `e963fc2`).
- **One holder rule** (§4.8). `scene/holders.ts` is read by the map, labels, status strip, card and
  list. A track reached only by a handover link is held, and its status reads "handing over · D__"
  (`a39d5f7`). Under keep-station such tracks are rare (seed 3, ticks 3879 and 3883-3884).
- **No clearance guards under View as** (§4.8). The engine logs them from world kinematics, so a
  drone does not know them; a drone-side source waits for M2a's heartbeats (`7296a04`).
- **Center on** (§4.7, §5). "Fly to" became "Center on", the C2 word for a view move that does not
  read as an order to the drone (`766d37c`). Space presses a keyboard-focused button, and selects a
  focused list row; the pressed state is a 3 px `--control` bar (`e665af8`, `a5d455e`).
- **Camera** (§5). The 3D aim is closed-form (`aimAt`), the 3D focus height stays within reach of
  high drones, the zoom ends exactly inside its limits, and `whenMoved` compares exactly, including
  the controls' target, so a paused canvas draws no frames (`522046e`, `f4239da`, `58ba4ce`).
  Symbols under furniture are recorded, not gated, in the readability measure (`f8dd3f1`).
- **Event jumps** (§4.12, §5, F34). Under reduced motion there is no pulse ring, and the named
  drones' labels alone show. Any new notice clears the jump's names. At the ends, `[` and `]` say
  "No earlier event" and "No later event" and clear the names; an aria-disabled Previous or Next
  does nothing. A switch of lens clears the notice, the names and the strip's tip (`eb33ff4`,
  `f04e860`, `171ce42`).
- **Age ink** (§4.1, §4.6; OD22). The owner decided a constant hue per identity, with age shown by
  luminance and text. M1.5b shipped the yellow-to-orange ramp; M1.5c was to replace it with a
  two-level age, and M1.5c did (§10.2).
- **Held counts** (OD26). Under keep-station unheld tracks are rare, so the T+05:10 scenes record
  "all held" honestly (`11/12 held · 1 untracked`). The readability scene for an unheld track pins
  tick 2,600, and the contested trouble scene moves to M2a's UI part (`cb58c90`).
- **Engine** (OD25). M2a's engine merged into M1.5b (`99480c5`), and `SNAPSHOT_FORMAT` is 7.
- **Wording.** All user-facing strings are US English (owner, 2026-10-01).

### 10.2 As built in M1.5c

What M1.5c built where it differs from, or settles, the text above. Commits are on `m1-5c-alerts`.

- **Track age** (§4.1, §4.5, §4.6; OD22). Two levels at constant hue from one 10 s threshold, the
  engine's `TrackStale`. `scene/trackState.ts` writes the stale predicate and the custody rule once,
  and the map, labels, lists, card and queue read them, so all of them change on one tick; a moved
  threshold and a source scan hold every reader to it (`66c0e3b`, `d9eb98d`, `5840a31`).
- **The 2525D frames** (§4.5). The friend-air arch open at its base, the installation's block and a
  deeper quatrefoil, in a 48 px cell with the handover badge. Each entity symbol carries its SIDC, and
  `symbolGeometry.test.ts` reads its frame against it and checks every cell for a diamond, an X or
  crossing strokes (`8e27971`, `3da25de`, `4124de4`). The slot maps live in `scene/slotMaps.ts`, with
  their test (`9b0b97f`, `65abe3d`, `9769590`).
- **Transition events** (notes §3.1). Custody short and met, stale and fresh, and a drop's last
  measurement and likely duplicate, emitted outside the state and the digest.
  `display_events_regenerate_identically_after_a_restore` holds them restore-invariant, and
  `transition_events_agree_with_the_frame_layers_on_every_tick` in step with the frame (`004a977`,
  `649eb4f`, `313ec0c`).
- **The queue** (§4.9; notes §3.2). A pure function of the event log read at the landed tick
  (`ui/alerts.ts`): one custody entry through short and unheld (C5), ISA-18.2's acknowledgment states,
  reopen counts, and acknowledgments that name one annunciation (`e525907`, `57351c9`, `95fc05d`).
  Staleness waits custody's 10 s on-delay before it alarms, by one rule for both, while the map still
  shows a stale track at once (`e8da7be`). The Alerts panel, the strip's bell and the rail's badge show
  the queue (`3297762`, `6dbe80c`). Every custody world is inside ISA-18.2's lines: notes §3.3 gives the
  rates (`docs/perf/m1-5/c-alerts.json`, `0fc3197`).
- **The lens rule for the alert chrome** (§5; F37 clarified). Every lens keeps the operator's queue,
  its count and the red toast. Under View as they name tracks by identity, Go to returns to the
  operator picture first, a jump's alert and frame actions run only outside it, and no alert mark is
  drawn (`e525907`, `3297762`, `d7a79d2`, `60a5184`). The Orders panel follows the same rule
  (`eb28180`), and a page-wide check reads every visible text and attribute under View as for a
  station number (`8d2417e`).
- **The lost square** (§4.9; C7). A hollow red square at the last measured position, kept 60 s or
  until acknowledged. A click on it or its label opens its entry, which carries the small card's facts:
  the last measured position and time, the last custodian, the drop's time (`d7a79d2`, `89db516`).
- **The Zulu DTG** (§4.3; F10 amended). `301405Z SEP 26` after `T+`: the playhead's instant from the
  session's UTC start, read in the clock's own sample. `?epoch=` fixes the start for tests and
  captures, and a refused one says so in the tooltip (`3b31353`, `6484a79`).
- **Lanes** (§4.3; C10). Tracks, Custody and Orders above the slider, folded into one strip below
  720 px tall. A jump to a loss opens its entry, and one to an area input its order card (`1903833`,
  `60a5184`).
- **Orders** (§4.10). One card per input sent: `SENT` → `AT STATION`, `REFUSED` in M1d's words,
  `ENDED` when high priority is cleared or its track drops. A merge carries the order to the survivor,
  as the engine carries high priority, and a branch discards the orders and refusals after it and
  counts them (`eb28180`, `7787be8`, `a5bcfe8`).
- **The dotted tail** (§4.6). A stale track's trail since its last measurement is dotted in its stale
  ink, each dotted run measured from its older end, so the dots stay on the ground while the track
  coasts on (`dd279a5`, `00d75f9`).
- **Truth salience** (§4.5). An untracked vehicle is drawn bold and filled over every symbol, labeled
  `NOT IN PICTURE` or counted in the lens bar (`478fd83`, `373eab8`).
- **The legend** (§2, §4.11). The visible View-as legend on the stage is kept beside the Layers
  panel's View-as group. The panel draws every swatch from its layer's own style, toggles only what is
  safe to hide, and ends with the glossary (`82b46e1`, `8d2417e`).
- **Focus** (§3.2, §5). The new panels and the red toast never leave the focus on `<body>`. A key
  that collapses a panel holding the focus hands it to the panel's rail button; a closing toast hands
  it back where it came from, else to the bell; a jump shows its entry or order card without taking
  the focus (`6dbe80c`, `7787be8`, `89db516`, `60a5184`).
- **The queue at T+05:10** (OD26). Valley Watch seed 1 at tick 3,100, nothing acknowledged: nothing
  flagged. `c-alerts.json`'s `queueAt0510` records
  `{"counted":0,"worst":null,"nothingFlagged":true,"active":[]}`, so the bell reads "Alerts: nothing
  flagged" and the Active list is empty (`e8da7be`, `0fc3197`).

## Appendix A. Lattice-class traits and M1.5's targets

This is Skein's own summary of what a professional C2 shows, drawn from public sources. The text lives
here, and no image is part of the repository.

| # | Trait | M1.5 target | Deferred part |
|---|---|---|---|
| L1 | The map is the full-bleed canvas; everything else is chrome at its edges | Met | — |
| L2 | A real geographic basemap, with switchable styles | Met | Imagery tuning: M7 |
| L3 | One entity model: every entity has a name, a disposition, provenance and freshness | Partial | Drone freshness from heartbeats: M2 |
| L4 | Disposition is the first visual channel, and symbol status follows 2525 | Met | — |
| L5 | A searchable, grouped entity list beside the map | Met | — |
| L6 | An inspector card that runs from summary to detail, and ends on an action | Met | — |
| L7 | Freshness is explicit for every entity | Partial | Drone staleness: M2 |
| L8 | Time is a first-class control, with the live edge always visible | Partial | Per-entity history scrub: M7 |
| L9 | Tasks are objects with a visible lifecycle and delivery state | Partial | Receipts: M2b · acceptance: M3 |
| L10 | The system proposes and the operator approves, within set bounds | Missing (planned) | Escalations and the dial: M3 |
| L11 | Alerts have their own channel and a severity discipline | Met | — |
| L12 | Layers are managed in a panel that is also the legend | Met | — |
| L13 | The map is instrumented: compass, scale, zoom, coordinates, off-screen cues | Partial | Measure: M3 · Follow: M7 |
| L14 | Dense, calm, dark chrome, with hue only for status and a classification marking | Met | — |
| L15 | Sensor coverage is shown in place | Partial | Team coverage by age: M2 |

## Appendix B. The cold visitor's items (M1 build, 2026-09-29)

| # | Quoted | In M1.5 |
|---|---|---|
| 1 | "the operator map has no coverage or staleness layer" | M2's layer, with its slot here |
| 2 | "'T12.26' and 'T12.28' appear together … I never learned what the numbers mean" | Station numbers (§4.7) |
| 6 | "the untracked vehicles are thin dashed circles I nearly missed" | Ghosts (§4.5) |
| 7 | "D40 and D19 are neither labelled nor highlighted on the map" | Event jumps (§5) |
| 14 | "The left roughly 20 % of the screen is empty … Some labels spill outside the map frame" | §3 and §4.4 |

M1d fixed #3, #5, #8, #9, #10, #11, #12 and #13 (§1.1).
