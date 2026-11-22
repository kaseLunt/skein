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
Appendix A defines the console traits L1–L15 the design review scores, and Appendix B quotes the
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
| 4 | Design review | A fresh design-review agent at M1.5d | Each trait in Appendix A is scored met, partial or missing, citing a capture. The agent is given Appendix A, the capture list and §4.13. It may view the private reference images kept outside the repository, but never copies or cites them. It passes when every trait reaches its target, every partial names its deferred piece and milestone, and §4.13's list is clean |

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
│   ● 11/12 held  1 unheld    ▮▮▮▯ 13 custody · 37 search    3.5 msg/s·drone    (bell) ▲ 2         │ 44
├─────┬──────────────────────┬────────────────────────────────────────────┬────────────────────────┤
│ Trk │ TRACKS 12        [/] │ [Picture|Truth|View as] OPERATOR PICTURE   │ T039         [CUSTODY] │
│ Drn │ NEEDS ATTENTION 1    │                                 [Map|3D]   │ Track · ground vehicle │
│ Are │  ▲ T041 unheld 0:12  │                                            │ Held since T+03:09,    │
│─────│ HELD 11              │   visible stage, 960 × 744 px:             │ now by D37 and D30. …  │
│ Alr │  T039  D37 D30  0.2 s│   the exercise area, its boundary, and     │ Position 11S QA 2231 … │
│ Ord │  …                   │   context terrain beyond it                │ Custodians 2 of 2  …   │
│─────│                      │                                            │ WHY · HISTORY          │
│ Drw │                      │                               [+][-]  (N)  │                        │
│ Lyr │                      │                               |-- 1 km --| │ [Set high priority]    │
│  ?  │ list slot, 272 px    │   one canvas runs under both panels        │ inspector, 320 px      │
├─────┴──────────────────────┴────────────────────────────────────────────┴────────────────────────┤
│ ▶ |◀ ▶|  ▮    ▮   ■     ▮      (Tracks lane)         T+05:10 / 20:00    11S QA 2231 3450         │
│          ▮▮ ▮   ▮  ▮          (Custody lane)        1× 2× 4× 8× 16×    · 612 m MSL               │
│          ▮            ▮       (Orders lane)                                                      │
│          ━━━━━━━━━━━━━●━━━━━━━━━━━━━━  Jumped to T+05:08 · D2 → D20 · T013                       │ 72
└─────────────────────────── UNCLASSIFIED // EXERCISE — SIMULATED DATA ────────────────────────────┘ 20
```

| Zone | Size | Holds |
|---|---|---|
| Banner, top and bottom | 20 px each | `UNCLASSIFIED // EXERCISE — SIMULATED DATA`, white on `#007a33`, 12 px Plex Sans 600 (OD10; both edges, as ruled) |
| Status strip | 44 px | Mission-level state only (§4.3) |
| Tool rail | 48 px | Panel and tool icons, with badges on Alerts and Orders; the Keys button (`?`) at its foot, at every width (OD42) |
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
the fleet bar's tooltip, the date-time group takes its short form, and the rates fold into one menu.
Below 720 px tall, the timeline shrinks to 56 px.

**The strip's crowding rule** (R2, the controller's ruling; its last step the owner's OD42). At any
width, when the strip lacks room, its parts give way in one order and no other:
1. the exercise name truncates behind an ellipsis, down to a floor of 80 px (below 1500 px the
   scenario's name stands whole while room allows);
2. then the message rate folds into the fleet bar's tooltip and leaves the row, no gap kept for it;
3. then (M2a) the Mesh readout takes its compact form;
4. then (M2a) its icon-only form: the mesh glyph and the count of groups out, its words on its
   tooltip and in its accessible name (as built, M2a Task 8: no live region; the glyph is the design
   batch's radio glyph, Q8, in the readout's ink, with no triangle beside it);
5. then, rather than stand as a stub under its floor, the exercise name leaves the strip. `SKEIN`'s
   tooltip names the exercise whenever the strip does not show it whole, and a screen reader hears
   the name once in every form.

The bell keeps its icon, its level's shape and its count at every width; `T+` and the date-time group
never drop; no part but the exercise name shrinks. The Keys button stands at the tool rail's foot at
every width (§3.1's sketch draws `?` there), so the strip holds it no more. A pure `stripLayout`
decides each part's form from the strip's width and the parts' measured widths (`stripLayout.test.ts`).

*Measured* (Chromium; Valley Watch seed 1 at T+04:20 replayed from T+04:21; M1.5d Tasks 7 and 12b): the
parts that never yield took 1,192.4 px below 1500 px and 1,247.0 px at 1500 px and over with the Keys
button in the strip, which with its gap took 52 px of them; the exercise's full name is 183.7 px,
`Valley Watch` 74.9 px, and the message rate 87.5 px with a 24 px gap. With the Keys button at the rail,
the full name is first cut below 1,490.1 px, and below 1500 px `Valley Watch` leaves the strip below
1,215.3 px; Valley Watch (radio)'s name is first cut below 1,531.7 px and shows 193.6 px at 1500 px (the
laptop's strip smoke test logs both;
[record](../perf/m1-5/d-measurements.md#figures-from-tasks-12c-to-12f)). At 1280 × 720, without the Mesh,
the name stands whole.

*Measured with the Mesh* (M2a Task 8, `6f6282c`; Chromium, the same reference state, a MESH row of 46 of 50
heard, 1 group out and 42 s silent put in the landed frame; 13 px Plex Sans, each form with its 24 px
gap), replacing the M2a plan's stand-ins (148.0, 70.7 and about 31 px): amber, `Mesh 46/50 · 1 group out`
169.97 px, `Mesh 46/50` 92.66 px and the icon form (the mesh glyph and `1`) 29.81 px; quiet (under 30 s of
silence, no triangle), 147.97, 70.66 and 29.81 px; Valley Watch's own `Mesh 50/50` 70.66 px full and
compact, its icon form 16 px (no count at none out). At R2's reference widths (a two-digit bell, the Keys
button at the rail) the amber Mesh gives these breakpoints: in the full layout the exercise is first cut
below 1,722.5 px, the rate folds below 1,618.8 px (the exercise whole again from 1,611.0 px down), and the
Mesh compacts below 1,507.3 px; in the compact layout, with `Valley Watch`, the Mesh is full from
1,447.6 px, compact from 1,370.3 px and icon-only from 1,307.4 px, and the name leaves below that. So at
1280 px the name is gone beside the Mesh's icon form; at 1366 px the Mesh is icon-only; at 1499 px full;
at 1500 px compact, the name cut to 150.0 px (the non-monotonic 1500 px); at 1550 px full, the rate
folded. The quiet Mesh folds the rate below 1,596.8 px, compacts below 1,425.6 px, takes its icon form
below 1,348.3 px, and the name leaves below 1,307.4 px. In the laptop strip test's own state (`Mesh 50/50`,
the bell counting nothing) the full name is first cut below 1,584.8 px (1,490.1 px without the Mesh), the
Mesh takes its icon form below 1,310.0 px, and `Valley Watch` leaves below 1,255.3 px; Valley Watch
(radio)'s name is first cut below 1,626.3 px. In Cut Off at the cut, replayed, its forms change at
1,267.5 px (icon below) and 1,204.5 px (the exercise gone below), so its 1280 px strip shows the compact
form; the 1280 icon form with a group out is pinned by `stripLayout.test.ts` at R2's reference widths
(M2a Tasks 8 and 13).

**Test widths:** `stripLayout.test.ts` reads each breakpoint above 1 px either side, every form at 1280 px
with a two-digit bell, the rate's fold at 1500 px and over, and the non-monotonic 1500 px; `smoke.spec.ts`'s
laptop strip test reads 1366, 1499, 1500 and 1600 px, either side of where the compact name leaves and of
the radio name's first cut, 1 px either side of where the Mesh takes its icon form, and the radio variant
from 1700 px; its 1280 test reads 1280 × 720; the contested smoke test (M2a Task 13) reaches every Mesh form
in Cut Off's strip in replay, 1 px either side of each edge it reads from the page from 1180 px, and at
1280, 1366, 1499, 1500 and 1550 px.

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
| `--friendly-silent` | `#4492e5` (M2a) | A drone the station does not hear: the friendly ink at 0.78 of each channel in linear light (`SILENT_TONE`), the same hue a tone lower (1.23:1, a tone step, not a code; 3.16:1 on lit terrain, 5.58:1 on its halo). Its frame and fill, its card head's glyph and its Drones-list icon; stalks keep the identity tint (OD22, M2 §9; the M2a UI part's U3) |
| `--control` | `#aab3bd` (D2, `2ec2edf`) | Every control that sends nothing: the slider's played track and thumb, checkbox `accent-color`, segmented buttons' pressed state, focus rings, quiet buttons, text selection |
| `--intent` | `#a8c4e0` | Operator geometry and orders, and the filled button that sends an operator input (F22; `--bg` text on it reads 10.6:1) |
| `trackFresh` · `trackStale` | `#e8c547` · `#a78d31` | An unknown ground vehicle: fresh, or stale from 10 s, the same hue at 48 % luminance (OD22) |
| `--attention` · `--alert` | `#f0902a` · `#ff5d3a` | Needs the operator: the triangle, the STALE text, the Attention level · a dropped track only |
| `--selection` · `--truth` | `#ffffff` · `#8a939e` | The selection and its footprint outline · the evaluator |
| `--panel-raised` | `#182230` | Row hover, the card's header band, chip grounds (`--muted` on it: 6.29:1) |
| `--muted` | `#95a4b3` | Secondary text: 6.94:1 on `--panel`, 6.29:1 on `--panel-raised` (MIL-STD-1472H's 6:1 for text); the exercise boundary's ink |
| `--banner`, `--banner-ink` | `#007a33`, `#ffffff` | The classification marking only (5.5:1) |
| Unchanged | — | `--text`, `--line`, `--panel`, `--bg`, and the terrain tones |
| `--link` | `#c3ccd6` | In use: out-of-contact outlines (M2a). Station-known links join it with M2c (6.3:1 on lit terrain, M2 §9) |
| Reserved for M2 | — | `--white-cell` `#e8ecf0`, `--white-cell-ink` `#0b0f14` |

**Rules:**
- Green is a marking, never a state.
- Imagery is luminance only.
- Focus and context dims symbols and lines to 40 %, but label text keeps ≥ 4.5:1 on its dimmed pill
  (D3).
- No diamond anywhere, on the map or in the chrome (2525's hostile frame), and no crosshair, reticle or
  target box drawn anywhere, as a symbol, an icon or a glyph (F7). The rule covers drawn marks: the
  system pointer the draw tool sets while a vertex is placed is the platform's precision cursor and
  carries no targeting meaning (Q8, M1.5d's design review).
- Text contrast ≥ 4.5:1; non-text UI ≥ 3:1.

*As built (M1.5c):* the two track inks, 5.59:1 for the stale one on its halo and 3.16:1 on lit
terrain, and `--muted`'s 6:1 on both panel grounds are checked in `readability.test.ts`; the tokens
live in `scene/palette.ts` and `ui/app.css`'s `:root`, which the same file holds equal.

*As built (M1.5d):* the label pill under map text (`--pill`, the background at 0.86, was 0.85) holds
the attention words at MIL-STD-1472H's 6:1 over every ground the map draws, 6.13:1 over a fresh track's
ellipse outline, the hardest; `readability.test.ts` and the readability suite's 1472H block gate that
pair, and no token or hue was added (Q21 item 4).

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
| Wordmark · exercise | `SKEIN` · `Valley Watch · Valley of Fire, NV`, in muted ink, and the first thing to truncate, to an 80 px floor; below it the name leaves the strip and `SKEIN`'s tooltip names it (§3.2) |
| Mission clock | `T+05:10` in Plex Mono 15 px (TR2), then the Zulu date-time group `301405Z SEP 26` (2525D field W's short form; Plex Mono 13 px, muted; `301405Z` below 1500 px, with the full form in its tooltip), the playhead's instant from the session's UTC start, then the play-state icon and the rate. One clock with the timeline's: the DTG is read in the clock's own sample (`Hud.test.ts`; its format in `dtg.test.ts`). F10 amended: the start is a fact, not an invented date |
| Time state (F9) | `AT HEAD` while the playhead is at the head (the latest tick played). `REPLAY · head T+07:40`, with a chevron icon, while behind it; a click returns to the head. `RUN COMPLETE` at the end, beside M1's disabled Draw. *As built (M1.5d):* at the run's last tick nothing shows it playing: the play control shows Play, `aria-disabled` and titled `The run is complete: seek back to play it again`, and neither it nor Space toggles anything; the rate chip shows the paused icon, titled `The run is complete: nothing plays`; Set high priority is `aria-disabled` as Watch area is, in its words, `The run has ended: nothing more can be applied`. The focus stays where it was (R1), and a seek back plays on if the run was playing (OD43 2, `cc84369`) |
| Custody figure | `● 11/12 held · 1 unheld`, as today. "Untracked" appears only in M1's "at least n" wording |
| Mesh (M2a) · Authority (M3) | Reserved slots |
| Fleet · message rate | The bar and `13 custody · 37 search` · M1d's `3.5 msg/s·drone`, or `— msg/s·drone` |
| Alerts | A bell in the worst unacknowledged level's token and that level's shape (the square or the triangle), and the count (`N` opens the panel). The Keys button (`?`) stands at the tool rail's foot (§3.1, OD42) |

**The other elements:**

| Element | Rule |
|---|---|
| Banner | OD10's text at both edges, never covered. Its tooltip reads "Simulation on public data · no classified information · independent project" (F46) |
| Lens bar (F11) | The lens switch moves to the stage's top left, merged with the lens tag: `[Picture \| Truth \| View as D6] VIEW AS D6 · LOCAL KNOWLEDGE`. The lens frames stay around the visible stage. M2's `COMMS` and `EXERCISE CONTROL OPEN` tags join it |
| Lanes (F32) | Three 8 px lanes above the slider. Tracks: confirmations in track yellow, a lost track as a small red square, a likely duplicate as a muted tick half a lane tall. Custody: handoffs in friendly blue. Orders: marks in `--intent`. Below 720 px tall the lanes fold into one strip (`timelineMath.ts`'s `stripHeightPx`). M2 adds Comms and Exercise |
| Notice line | Under the slider, one text at a time (D1): the jump notice ("Jumped to T+05:08 · …"), the strip's hover tip, a lane's name, "No earlier event", the branch notice |
| Neutral toast (F45) | For operator feedback that is not an alert: `--panel-raised`, no severity icon, 4 s. It carries the refusals (orders, high priority, "the run has ended"), the lens preconditions (View as needs a drone, or is off while drawing), and the worker's notices. With the notice line, it houses today's 11 neutral notices. The red alert toast is the only other toast, and it sits above |
| Cursor readout (F12) | `11S QA 2231 3450 · 612 m MSL`: MGRS to 10 m, truncated, and the elevation above mean sea level, the datum the drone card names. A click switches to latitude and longitude, for every coordinate in the app (TR2). Bearings are labeled "grid": grid north is within about 1.5° of true |

### 4.4 Map treatment

| Element | Rule |
|---|---|
| Relief | The default basemap (OD12): the hillshade and contours, as today |
| Imagery (F14; as built, M1.5d) | USDA NAIP 2022 (public domain), six scenes of 12 June 2022 resampled to 2.5 m per pixel and kept as plain Rec. 709 luma: four 2048 px gray JPEGs over the exercise area, with `imagery.json` beside the tile, which never names it (the scenes, the request, the tone, the quality and the checksums; E2). The quality is the highest from 95 down whose four tiles total ≤ 1.5 MB: 73, 1,473,124 B (`budgets.test.ts`). The terrain's shader stretches each texel through the recorded tone, the mosaic's 0.5th to 99.5th luma percentiles (106.0 to 186.0 of 255, `imagery.json`) and a 1.5 gamma, into Relief's range [`terrainBase`, `terrainLit`] (E1, D2), so no ground is brighter than lit Relief and every symbol-contrast check holds; contours are off by default. Fetched on the first switch into four R8 textures; a failed or missing drape keeps Relief and says so, by a toast while Imagery is the chosen basemap and by the Basemap caption alone once Relief is chosen again during the load; a load that takes longer than 100 ms shows a neutral `Loading imagery…` in the seek's status slot while Imagery is chosen (Q17; §7's 100 ms; the final review's m-5). Never true color: the red-orange sandstone would collide with amber, red and track yellow. At 2.5 m it shows roads, washes and structures, never an identifiable vehicle or person |
| Exercise boundary (F15) | A solid 2 px `--muted` line with corner ticks, labeled `EXERCISE AREA · 10.24 KM` at the lowest label priority. Solid, because it is present. `--muted` is close to the contour ink and to `--truth`, so a Truth capture checks that it still reads as a boundary |
| Context terrain (TR6, F13) | A 30.72 km square at 40 m (1,179,648 B), at half luminance, with no contours, roads or labels. It loads after the first frame, and never reaches the engine. Zoom-out stops about 1.4× past the fit, which is itself clamped so the ring always covers the stage. The seam takes the tile's own edge heights. It stays Relief under Imagery. The budget's reasoning is in notes §6 |
| Instruments (F16; as built, M1.5d) | Zoom buttons, compass and scale; an off-screen chevron for the selection, which flies to it, and a quiet, unfocusable one for an entity hovered out of sight. A zoom button at its limit is spent (`aria-disabled`, its icon faded) and flies nothing. An optional MGRS grid, 1 km and 100 m when close, on the map only, off by default, its ink between the contours and the roads in contrast on lit ground, its figures placed by the label solver at the lowest priority (D3): each centered on its own line where the line comes into the visible stage, each axis at the edge pair its lines cross nearest to a right angle (north up, the eastings along the top and the northings down the left), and a figure whose place is taken stands at its pair's other edge (Q18). Over a symbol the compass and the scale bar yield their ground, never their words: the scale bar's pill and line and the compass's ring fade to DIM (0.4), while the distance and the N keep their ink at 4.5:1 or more (main §9 rule 7; OD42) |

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
| Altitude | Stalk and figure; climbed adds an open up-chevron. *As built (heal console, 2026-11-21):* above the frame, in the symbol's own cell, so the mark stands at every zoom and does not wait on a label | M1 · M2c |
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
  *As built (M1.5d):* the dotted run is drawn at the stale ink's full value, never faded for age
  (3.16:1 on lit terrain, §4.1), since it is the one cue for where the track was last measured; a
  selection's dim alone reaches it (Q4). The solid trail keeps its fade.
- They show in Picture and Truth. View as hides them: they are not a drone's knowledge.
- There are no drone or true-vehicle trails in M1.5.

**The footprint** (F19). The selected drone's footprint becomes a smoothed outline, in `--selection` at
60 % with an 8 % fill. Its range ring is solid, and coverage never takes a hue.
*As built (M1.5b):* the alphas are `FOOTPRINT_OUTLINE_ALPHA` (0.6), `FOOTPRINT_RING_ALPHA` (0.4)
and `FOOTPRINT_FILL_ALPHA` (0.08). The outline is the pure `outlineLoops` (marching squares, then
Chaikin), and M2a swaps `footprintAnswer(s)` (`2aac318`, `811f3dc`).
*As built (M1.5d):* the outline and the ring are premixed over lit terrain, the ground they are drawn
on (D11): as written, 4.85:1 and 3.09:1 there, 1.57:1 apart (`readability.test.ts`); over the
footprint's own fill the ring reads 2.43:1, recorded, not gated. A loop round less than two cells of
area, an island or a hole, is left to the fill, which draws every cell, so no ring a few pixels across
reads as a point mark (`MIN_LOOP_CELLS`; Q3).

### 4.7 The card

A card runs top to bottom through a header, a summary, a facts grid, sections and an action bar.
- **Header:** the symbol, the ID in Plex Mono 15 px, an eyebrow, the chips, and the freshness.
- **Summary:** one or two sentences, built from existing fields only.
- **Facts:** two columns, each a 12 px label over a 13 px value.

| Part | Drone card (F20) | Track card (F20, F38) |
|---|---|---|
| Name | `D6` | The station number, `T039`: the operator's only track name |
| Summary | "Holding T039 since T+03:55, when it outbid D4. It expects to see it about 72 % of the next 20 s, weighted by range." | "Held since T+03:09, now by D37 and D30. Last measured 0.2 s ago, moving NE at 8 m/s." (below) |
| Facts | Position (MGRS) · Altitude (`249 m AGL · 861 m MSL`) · Speed and heading, with M1d's `0 m/s · hovering at its observation point` where it applies · Task · From GS · Last report | Position · Speed and heading · Custodians (`2 of 2`, amber when short; `1 of 1 · +1 holding` past its slots, below) · Uncertainty (2σ) · Last measured · From GS · Filter: NIS at the custodian, with M1d's 5.99 bound · Origin: `origin D12 · #26`, the fused identity, shown only here |
| Sections | WHY · KNOWS · FILTER (NIS with M1d's 5.99 bound) · RADIO from M2 | COVARIANCE (the ellipse glyph and its axes) · CUSTODY HISTORY · IDENTITY (its merges) |
| Actions | Quiet: `View as D6`, `Center on`, Footprint. No filled button until M3 gives drones orders | Filled: `Set high priority` (`H`) or `Clear high priority`. Quiet: `Center on` |

**More custodians than slots** (M1.5d). The Custodians fact never counts more custodians than the
track has slots: past them it reads the slots met and how many more hold it, `1 of 1 · +1 holding`,
not in the attention ink. Its tooltip names the three causes the links cannot tell apart: a handover
under way (the new custodian holds before the old one lets go, make-before-break); drones that claimed
it in the same round, until each hears the other; or drones each holding their own track of the vehicle,
which the ground station's picture joins into one. The summary above names every holder
(`custodiansPastSlots`, `trackState.ts`; `trackSnapshot.test.ts`, `trackCard.test.ts`).

**Held since** (M1.5d, OD43 2; its gap rule is the controller's ruling, open to the owner). The track
summary's time is the track's unbroken custody, never a holder's: the tick its custody last came back
from none held, by the engine's custody transitions for its number (`CustodyShort` with none held,
then `CustodyShort` or `CustodyMet`), else its confirmation, read up to the tick shown. A drone handing
over still holds it, so a handover never breaks the time. The sentence leads with that time and names
the custodians as they are now:
`Held since T+00:00, now by D1 and D49.`, or
`Held since T+03:09, now by D37, 1 of its 2 slots; D12 handing over.` While unheld it reads
`Unheld.`; with no time known, `Held by D11 and D39.`, the form of the past-slots case above. A gap
that ends before the alarms' onset, `ON_DELAY_S` (10 s, F25), raises no alert and keeps the time; one
still unheld at the onset restarts it where custody came back. The summary's tooltip says so:
`Held since: the track's unbroken custody; a gap under 10 s, which raises no alert, does not restart it`.
That boundary is the controller's ruling, open to the owner, who may rule the strict time instead, a
gap of one tick restarting it (`heldSince`, `cardText.ts`; `cardText.test.ts` on a track's own log,
`trackCard.test.ts`; `cc84369`, `26aeffc`).

**A paused card holds still** (M1.5d, OD43 2). While playback stands still, paused or at the run's last
tick, a track card draws only its custodian's answer for the tick shown: until that answer lands its NIS
reads `asking D1…`, as on a first selection, and then it holds (`cardInfo`, `standsStill`,
`queryRule.ts`; `cc84369`). Before, a paused card could show an earlier tick's NIS and then change to the
paused tick's at its next once-a-second read. The drone card keeps its rule, since its whole body is the
drone's answer and asking would blank it at every pause: within about 0.5 s of a pause it catches up, at
most twice, then holds; a track card under View as catches up once, at about +0.44 s
([record](../perf/m1-5/d-measurements.md#figures-from-tasks-12c-to-12f)).

**WHY** (F21) restyles M1d's F6:
- the chosen option first, with the friendly bar;
- "held by Dn" on options another drone holds; *as built (M1.5d, Task 12f)*, `claimed by Dn`, since
  the row reads the drone's own knowledge of another drone's claim, not a station fact: the row
  `hold T012 · claimed by D11` under the caption
  `Claimed by another drone, as it knows: taken only by outbidding it` (`claimedByText`,
  `CLAIMED_CAPTION`, `reasonText.ts`; `259136e`), which wraps to two lines in the 320 px card. No other
  place rendered "held by D…" from a drone's claims, and the station's facts (the Drones list's
  `holding T008`, the track card's custodians and summary) are unchanged. A drone's picture can name
  a vehicle by an identity the station gives to another, so its row can name a track the station's
  lists show held by someone else: an identity matter for the M2 series, each part of the row
  following its own rule (Task 12e);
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
- a search over names, and over identities an operator may type (`T12.26` or `12.26` finds `T039`),
  and from M1.5d over grid references, which add a Go to row (E8); its placeholder is a hint that
  leads with a verb, `Find T039 or D12·#26` (`Find D12·#26` under View as), `Find D12` or
  `Find an area`, in the muted ink, and the field is named by its own label (`Search tracks`);
- sticky group headers;
- 28 px rows.

Groups and rows (F23):

| Panel | Groups, top to bottom | A row |
|---|---|---|
| Tracks | **Needs attention** (active attention entries, and unacknowledged losses, whose Go to reaches the last measured position) · **Held** · **Not yet held** (unheld under 10 s). A muted note, "at least n declared vehicles have no track", appears only when tracks are fewer than declared vehicles | Icon · `T039` · `held · D37 D30`, `unheld 0:12` or `stale 0:12` · age, whole seconds since last measured; the row's accessible description reads `Time since last measured` (`aria-describedby` to one `hidden` element), and the age's `title` says the same to the pointer (M1.5d, Task 12e and its review's fix round) |
| Drones | **Needs attention** (a clearance-guard event in the last 60 s) · **Custody** · **Searching** · **Idle**. M2a adds **Out of contact** first | Icon · `D12` · its task · AGL (`250 m AGL`); a guard row's status in the lists' clock form, `guard 0:05 · holding T039`, cut at the slot's width with the whole row on its tooltip (Q6) |
| Areas | **Operator** · **Scenario** | Swatch · name · `P1` or `P2`, as M1d ships · drones inside now, the figure the area's map label carries (main §9 rule 4, OD43 1); after a switch to View as, no figure until the first figure tick after the viewed drone's answer; within the lens a frame without the answer keeps the figures last read (Task 12e and its review's fix round) |

**Row behavior:**
- Hover highlights the entity on the map, without selecting it.
- A click or Enter selects it and flies to it. Space on a focused row plays and pauses, selects
  nothing and leaves the focus on the row (M1.5d, OD44, §5; it selected the row before).
- Rows re-sort at most once a second.
- Under View as the Tracks and Drones lists read their rows only from a frame that holds the viewed
  drone's answer, after a switch and after a landing; until then a list keeps what it showed, with no row
  and no count after a switch, never an empty read (`frameGivesRows`, `frameGivesLanding`,
  `ListPanel.tsx`; M1.5d, Task 12f, `259136e`). Measured, the rows show 1 frame (Drones) and 2 frames
  (Tracks) after the answer, where before each read empty first and the Tracks rows came 19 frames late
  ([record](../perf/m1-5/d-measurements.md#figures-from-tasks-12c-to-12f)). The Areas rows keep their own
  readiness rule (Task 12e).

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
  unacknowledged. Info entries never count. The panel's head says the same count in words,
  `4 unacknowledged` (`0 unacknowledged` with none), so it never reads as the Active section's count
  of rows (M1.5d, Q13).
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
- **The rail's badge** counts orders still in progress: sent and not yet at the station, not ahead of
  the tick shown. The panel's head says the same count in words, `0 in progress` (`1 in progress`
  while one is SENT), so it never reads as the count of the cards below it (M1.5d, Task 12e).
- **While paused** (M1.5d, OD43 2), an order the station has not applied, and not ahead of the tick
  shown, says it waits for play: its card reads `SENT applies on play`, the words muted beside the chip,
  and the track card's priority button `Pending · applies on play`, its accessible name the same;
  playing, the button reads `Pending…` as before (`priorityWords`, `intent.ts`; `APPLIES_ON_PLAY`,
  `orders.ts`; `cc84369`).

### 4.11 Layers and legend

The Layers panel (`L`) is the legend (F31). Every swatch is drawn by the map's own code, and a row
toggles only where hiding is safe.

| Group | Rows |
|---|---|
| Basemap | As built (M1.5d): the Relief or Imagery control (`B`), a pressed pair under the row's words, its caption the drape's source and date once loaded, or why it could not load · contours (on in Relief, off in Imagery at first, remembered per basemap) · roads · context terrain · the MGRS grid (on the map; 1 km, 100 m when close; off by default, and `aria-disabled` with its reason on a terrain with no UTM frame) · the exercise boundary (always on) |
| Picture | Drones and their badges, and the group badge (`Group badge: 2 CUSTODY · 4 SEARCHING`: the drones without a label of their own inside one square of the screen, counted by task, shown from three; its figures regroup as the camera moves and do not sum to the strip's counts) · tracks: fresh and stale, `HIGH`, the attention mark (the row named "Attention mark", the Tracks list's group keeping "Needs attention", Q16), in 2525's terms the area of uncertainty (2σ) and the speed leader · the pairing line (custody links) · trails, and dead-reckoned (dotted) · watch areas (P1, P2), the first area row's caption saying what an area's label reads, "each area's label: its name, its priority and the drones inside it now, as the Areas list counts them" (OD43 1) · the selected drone's footprint · orders in progress · lost tracks |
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
  8. *As built (M1.5d):* every camera move the operator asks for lasts at most 400 ms, the fly and the
  switch between the map and 3D either way (`moveMs`, held by value in `flight.test.ts`); the switch to
  3D took 500 ms until then.
- Panels open and close without animation.
- One pulse marks an attention onset, and one marks what an event jump reveals: each drone it names,
  and the alert row or order card it opens (main §9 rule 8, amended at M1.5d to name a jump's reveal).
  Each pulse runs its full length from the commit that draws it.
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
| Its palette: dark blue-gray, friendly blue, unknown yellow, the neutral `--control` | The reference console's names or marks, or its palette combination (near-black, cyan friendly, magenta neutral, an amber full-width call to action) |
| IBM Plex and the `SKEIN` wordmark | The reference console's icons, fonts or silhouette entity icons. 2525D's simulation amplifier, an S, is a standard device: Skein leaves it off each symbol under OD23 and says so in the legend |
| 2525 frames and plain C2 words | Its microcopy: "Return to Live", "Assign Task", "Anchored to Track", "Entity Explorer" |
| Its own captures | A screenshot of the reference console anywhere in the repository |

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

*As built (M1.5d, OD44; Task 12f, `259136e`, `b3e7964`; its review's fix round, `5d76622`,
`c0b45c5`).* The owner ruled that outside text fields Space plays and pauses everywhere, list rows
included, and a row selects with Enter or a click. The page's keydowns go through one pure router
(`routeKey`, `keys.ts`), and `pressesSpace` decides who else may take Space first:
- **The two roving controls leave Space to the play key.** A list row (Tracks, Drones, Areas) selects
  with Enter or a click, and an event strip mark jumps with Enter or a click; Space on either plays
  and pauses, selects nothing, and the focus stays where it was (R1). This replaces M1.5b's rule that
  Space selects a focused row (§10.1). Space's keyup is prevented there too (`keyupPrevented`, a
  window listener, captured), and Ctrl, Alt or Meta with Space on a row or mark presses nothing.
- **A held Space toggles once:** a Space keydown that repeats is swallowed wherever the play key
  would take it, on the page, the map, a row and a mark.
- **Text fields keep Space** for typing; the keys dialog keeps its own keys (only `?` and Esc act);
  at the run's last tick Space does nothing (§4.3); a modified Space plays nothing, and Shift+Space
  plays.
- **A native control the keyboard reached keeps Space as its press:** a button, a `summary`, a link, a
  checkbox, a radio, with its own Space keyup and its own Ctrl+Space. Reached by a click, the same
  control leaves Space to the play key, as since Task 6. Space is a button's platform press and the
  only key that toggles a native checkbox, so
  taking it would leave the Layers panel's checkboxes with no key (WCAG 2.1.1). This is as built, and
  the owner kept it (2026-10-09).

Tested in `keys.test.ts` (a row and a strip mark leave Space to the play key, reached by the keyboard
or not; a plain button reached by the keyboard keeps it; the keyup guard, a modified Space and a held
one) and in the smoke suite (Space on a focused Tracks row plays, then pauses, nothing selected, the
focus kept, and Enter then selects it; a Space keyup on the row is cancelled; Ctrl+Space selects
nothing; a held Space toggles once; Space in the search types a space; Space on the red toast's strip
mark plays after its Enter jump, with no second jump). The suite runs Chromium alone: a Gecko-style
click fired from the keyup after a prevented keydown, which the keyup guard insures against, is not
tested.

## 6. What M2 and M3 slot in

| From | Element | Place in the frame | Rule |
|---|---|---|---|
| M2a | `Mesh 46/50 · 1 group out` | **Live (M2a Task 8).** The status strip's slot, between the custody summary and the fleet bar; compact, then icon-only, by §3.2's crowding rule; a click opens Drones at *Out of contact* | Amber with the attention triangle while a drone has been silent for ≥ 30 s (M2 §9); its tooltip names the drones heard, the groups out and the longest silence (`46 of 50 drones heard · 1 group out of contact · longest silent 0:42`) |
| M2a | Silent drones | **Live (M2a Tasks 6, 7 and 9).** Map: the silent tone (`--friendly-silent`, §4.1), the NE no-contact badge, `LAST 0:42` (two tones, not the ramp: the M2a UI part's U3). Drones: an *Out of contact* group, silent drones by group, then each drone never heard as a `NO REPORT` row with a roster card (OD28). Card: the neutral "as last heard" banner, in the past tense, its fields frozen at the last heartbeat; a heard drone's card gains a RADIO section | Slot map (no contact, silent and last heard live) |
| M2a | Group outlines | **Live (M2a Tasks 7, 12 and 12c).** Map: the union of 16 px discs round each member and its badge (X1, the owner's choice), with `n OUT` over `LAST 0:42`; a Layers row in the Picture group. Not drawn in Truth while the Comms layer is on (the design-lead's ruling (c)); drawn only on the top-down map, hidden in 3D and on a tilted map alike, where ground geometry under perspective or tilt crosses the members' symbols (at 30° tilt, frames by up to 1.7 px and badges by up to 5.1 px; the controller's ruling on M2a Task 13's review): 3D and the tilted map keep the badges, the label and the lists | Neutral (`--link`) |
| M2a | Truth's unheard drones | **Live (M2a Task 10).** In Truth, a drone ghost at the true position of each drone the station does not hear, with an error line to its held symbol (OD27); a Layers row in the Truth group | `--truth`; the selected drone's error line in the selection ink |
| M2a | The mast | **Live (M2a Task 8).** The ground station's NE slot and `MAST 90 M` under `GS`, once the antenna is up; a Layers row | Slot map (mast up live) |
| M2a | The silence alerts | **Live (M2a Task 12).** The operator's queue: a group out of contact for 30 s (Attention), drones back in contact (Info), from outside the event log, in every lens | §4.9 |
| M2a, M2c | Comms layer (`C`) | **Live in Truth (M2a Task 11).** A row in the Layers panel's Truth group (the design-lead's ruling (d): its own group lands with the slice that puts station-known links beside true links); its words in the lens bar (`COMMS · 316 weak · 533 cut by script`; in Picture `COMMS · true links in Truth only`). Off by default | Neutral, with three independent cues: the pattern shows weakness (dotted, else solid), a chevron shows a one-way link, and the width shows a bridge (3 px, else 1.5 px). A weak one-way link is dotted with its chevron. Picture draws station-known links in `--link` (6.3:1 on lit terrain); Truth draws true links in `--truth` (3.3:1; at full ink since the design batch, 3.28:1 on lit terrain, unrelated links dimmed under a selection). The two inks are only 1.9:1 apart, so a lens never draws both (the F41 ruling). As built in M2a, a weak two-way link is drawn whole only where an end has no healthy two-way link, else only at the selection, and cut links only at the selection (M2 D25 as the owner amended it, 2026-10-12; OD29) |
| M2b | Order receipt | Orders chips `RECEIVED 31/50` → `DONE`; a receipt bar; a `31/50` badge on the map | Nothing blocks on receipt |
| M2 | Search coverage by age (cold visitor #1) | A Layers row under Picture; `searched 0:42 ago` in Areas | Luminance only, beneath the areas. From M1.5d's close: with it, an emphasis on where the swarm works, custody holders as well as searchers, the five-second test's open "where" (criterion 2, not met at M1.5); M2's review settles what the five-second key's "where" counts |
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
| OD8 | The main objective is a reference-level professional defense C2 presentation, look, feel and UX. Cinematic work is an optional extra, only at the very end |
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
| TR7 | "M7 is the reference-class polish pass (imagery tuning, motion, per-entity history, 3D) plus the application-ready release. No trailer." |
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
| M1.5 plan's docs task | Main §2 principle 6 (OD8: a professional C2 presentation at the reference console's bar is the main goal) · the roadmap: the staleness tint becomes M2, the font decided (OD11), and the M3 items F9 brings forward marked as moved · `CLAUDE.md`'s M1.5 capture command, at M1.5a once captures exist |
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
  focused list row (superseded at M1.5d by OD44: Space on a focused row plays and pauses, §5); the
  pressed state is a 3 px `--control` bar (`e665af8`, `a5d455e`).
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

### 10.3 As built in M1.5d

What M1.5d built where it differs from, or settles, the text above. Commits are on M1.5d's branch,
from `5d7f969` (M1.5c's merge); the plan is `f4b423e`, and the owner's decisions OD41 (D1–D11), OD42,
OD43 and OD44.

- **The imagery** (§4.4; E1–E5, D1, D2). `build_tile.py --imagery` fetches the six USDA scenes of
  12 June 2022 over the tile, keeps Rec. 709 luma, and writes four 2048 px gray JPEGs at 2.5 m with
  `imagery.json` beside the tile, which never names them: the request, the scenes, the tone and each
  tile's checksum, at quality 73, 1,473,124 B (`49643cd`, `a47118f`). The store fetches it on the
  first `B`; the terrain's own shader maps each texel through the tone, the mosaic's 106.0 to 186.0
  luma and a 1.5 gamma, into Relief's range; a failed, stalled or missing drape keeps Relief and says
  why; the context ring stays Relief (`b1be622`, `49fe373`). A load past 100 ms shows `Loading
  imagery…` in the seek's status slot (`2b3602f`, `626a7dc`). The drape's git cost is about 22 % of
  the 6.7 MB pack at its commit, permanent (D1).
- **Contours per basemap** (§4.11; E6). On in Relief and off in Imagery at first, each basemap
  remembering the operator's last choice; while the first load runs the map keeps Relief's contours,
  and they switch in the update that lands the drape (`b1be622`, `49fe373`).
- **The grid** (§4.4; E7, D3). Zone 11's kilometer lines, 100 m once 100 m spans 64 px, straight in
  the map's frame, draped every 50 m and drawn in paint order on the map, never in 3D; its ink
  premixed at 1.67:1 on lit terrain, between the contours and the roads; culled to the ground in view,
  under a twentieth of the 100 m step's 42,230 segments in `grid.test.ts`'s view (`8a2c462`, `8a4f483`,
  `9b89583`). Its figures follow one rule: centered on their own line where it comes into the visible
  stage, each axis at the edge pair its lines cross nearest to a right angle, and at the pair's other
  edge where the first place is taken (Q18; `7614b74`, `273fba2`).
- **Go to** (§4.8; E8). A grid reference typed into a list's search, `11S QA 2231 3450` or a short
  form down to `2234`, offers a Go to row that centers its square, or frames a square of 1 km or
  more, keeps the lens and marks nothing. Only the exercise area is read, since the pan clamp (OD41 D5)
  holds the camera's focus to the tile; a reference elsewhere, malformed, or in another zone or square
  is refused with why (`b2095ef`, `edd8837`, `26bbbb3`, `5ca11f2`).
- **Hover kinds and the hover chevron** (§4.8; E9). A "Not in the picture" row's hover rings its
  ghost, an area row's brightens its outline in `--control`, and an entity hovered out of sight gets a
  quiet chevron at the visible stage's edge: `aria-hidden`, untabbable, never in the pointer's way
  (`cf12a84`, `9745afa`).
- **One focus rule and its audit** (§3.2, §5; E12, R1). Content that leaves under the focus hands it to
  its container's heading; a control that only becomes unavailable is `aria-disabled` and keeps it: Set
  high priority while its order pends, View as with no drone or while drawing, Watch area at the run's
  end, and a spent zoom button. The focus audit (`@heavy`) walks every such path and never finds
  `<body>`; an order card's Go to keeps M1.5c's rescue to the Orders heading (`cf12a84`, `2b0ce75`,
  `9745afa`).
- **Two rates** (main §9 rule 7; D4, E13). Text figures change once a second (`FIGURE_HZ`); the drone
  and View-as queries and the furniture reads keep twice a second (`QUERY_HZ`), so the footprint, the
  coverage wash and the labels' clearance keep their pace, and the clock four times a second; a card
  reads its query's answer with its other figures (`9ac2c70`, `ea7d395`).
- **The Truth count** (§4.5; D7). The lens bar's `n not in picture` writes on the figures' tick, so it
  no longer flickers at 16× (`9ac2c70`, `ea7d395`).
- **The strip** (§3.2, §4.3; R2, OD42). The crowding rule of §3.2 (`ce4addd`, `13ac74f`); the bell
  shows its worst level by the rows' shape as well as hue (`ce4addd`); under its floor the exercise
  name leaves the strip for `SKEIN`'s tooltip, and the Keys button stands at the rail's foot
  (`baa59ee`, `9991c5f`).
- **The carried fixes** (§4.4, §4.6, §4.3; D11, Task 8). The footprint's lines premixed over lit
  terrain; the zoom pair spent at its limits, on a turned map too; the readout's `m MSL`, as the card
  reads; roads and area outlines drawn in paint order on the map, so they never dip under the coarser
  mesh; the pressed states and the rail's as an inset 3 px `--control` bar; the laptop rate menu's
  border in `--muted` (`affb379`, `2c0195e`, `280a93a`). The ground under the pointer, in 3D and on a
  tilted map, is the first ground its ray meets: a bounded march, then halving (`e96e132`, `70af5fc`).
- **Frame hygiene and the probe** (main §8.2; E15). The compass, scale bar, zoom pair, readout and hover
  chevron step with the canvas's frames, so a still page asks for no animation frame; the probe
  (`m1-5d-1`) counts long animation frames, plays in Imagery, times the panels and the basemap switch,
  and measures the cold load on both sides of the worker (`9b89583`, `0a5855a`).
- **The custody fact** (§4.7). Past its slots it reads `1 of 1 · +1 holding`, its tooltip the three
  causes (`da9e58f`, `667756b`, `2260625`).
- **Rule 8** (§4.12). Every camera move the operator asks for is at most 400 ms (`da9e58f`,
  `667756b`).
- **Area labels** (main §9 rule 4; OD42). By points along their own outline as well as their vertex
  mean, never in a neighbor, ranked by the drones inside (`11d4cd1`, `e9e7a2a`).
- **Area labels carry the drones inside** (main §9 rule 4, §4.8, §4.11; OD43 1).
  `Highway corridor · P2 · 44`, heard as `… 44 drones inside`: the Areas list's figure, from one owner
  of the count that reads it at the figures' tick and at once on a new list of areas, a lens's first
  drawn frame and a landing, so a label and its row change on one frame (`areaFigures.ts`; `8e93ab1`,
  `ed3f2d0`). The swarm smoke test reads both on every animation frame, playing, after a seek, under
  View as and while an area pends (`aededa9`). The Layers legend's first area row says what the figure
  counts (`3f2852c`).
- **The second visitor's four small defects** (OD43 2). The track summary's held-since time (§4.7;
  `cc84369`, `26aeffc`); a paused pending order's words (§4.10); the run's end shown ended, the play
  control and Set high priority off (§4.3); a paused track card that holds still (§4.7) (`cc84369`,
  `23eb916`, `138e6d2`).
- **The third visitor's defects** (Task 12e; `533456f`, `c0f3028`). The first frame that shows a
  landing names every track by the landed tick's station number, its figures still waiting for their
  tick, so a jump back never leaves a later moment's number on a track (main §9 rule 7); after a switch
  to View as the area figures read none yet, label and row, until the viewed drone's answer (§4.8); the
  Orders head reads `0 in progress` (§4.10); a track row's age explains itself as
  `Time since last measured` (§4.8). A drone's WHY naming a track the station's lists show held by
  another drone is by design, an identity matter for the M2 series (§4.7).
- **Space, the area figures at a landing, the View-as lists, a claim's words** (OD44; Task 12f,
  `259136e`, `b3e7964`). Space on a list row or an event strip mark plays and pauses, the row selecting
  and the mark jumping with Enter or a click, while a native control the keyboard reached keeps Space
  as its press, as built and kept by the owner (§5); the area figures read a landing at once
  only a quiet `FIGURE_MS` after their last reading, else at the figure tick, so a dragged timeline
  changes them at most once a second (main §9 rule 4); the Tracks and Drones lists under View as read
  their rows only from a frame that holds the viewed drone's answer (§4.8); a drone's alternative names
  another drone's claim as `claimed by Dn` (§4.7).
- **The review of Tasks 12e and 12f, and its fix round** (`5d76622`, `c0b45c5`, `aac56d4`). Approved
  with fixes, one Important and seven Minor. Under View as the area figures read none yet only at a
  switch; within the lens a frame without the drone's answer reads nothing, the figures last read
  standing, never zeros, and a figure tick on it stays on the reading clock, so the answer is read at a
  figure tick and a drag under View as changes the figures at most once a second, label and row
  together; under View as a new list of areas keeps each area's figure (one that left with the answer
  and came back, only since the final review's round, below), while in the operator's lenses it reads
  every figure at once (main §9 rule 4). Space's keyup is prevented on a row or mark, a
  modified Space presses nothing there, and a held Space toggles once (§5). A track row's age is the
  row's accessible description (§4.8). The jump test's premise is asserted; since PR #10's CI fix it
  holds the label layer's figure clock across the jump and asserts no tick struck, so only the landing
  can rename a track on any runner ([record](../perf/m1-5/d-measurements.md#pr-10s-ci-fix)).
- **The final review and its code round** (`2bba4b1`, `4c482a4`, `ad38c8c`, `53a7486`). Needs fixes, two
  Important and seven Minor. Under View as a new list of areas keeps each area's figure as last read, by
  the area's key and apart from the list published (`AreaFigures.kept`), so a watch area of the drone's
  own that leaves with its answer at a landing and comes back keeps its figure until the tick; an area
  new to the lens is given its own figure at once and keeps it too (main §9 rule 4). A restored WebGL
  context asks a frame, so a paused canvas draws again at once. The drape's loading cue and its failure
  toast speak only while Imagery is the chosen basemap (Q17)
  ([record](../perf/m1-5/d-measurements.md#the-final-review-and-its-code-round)).
- **The furniture's yield** (§4.4; OD42). Its ground fades, never its words (`1d3a81c`, `9624e9d`).
- **The polish** (OD42, left to the controller). The dotted tail at the stale ink's full value (Q4);
  the guard row's clock form (Q6); the legend's "Attention mark" (Q16); the pill at 0.86 (Q21 item 4);
  the Alerts head's `N unacknowledged` (Q13) (`e55f38b`); the footprint's small loops left to the fill
  (Q3; `7614b74`, `3099a6c`); the group badge's legend row (`7c56a21`, `ee47927`); the search's
  placeholders as hints (`cbae1bc`); the drape's loading cue (Q17); captures of the Truth group, the
  three lanes each marked and a custody world's alert (Q13–Q15; `9cf9e88`, `e303c4b`).
- **Captures** (§8). Beside the four `d-*` shots of §8, `d-five-seconds-0100` and `-0510` (criterion
  2's two screenshots), `d-offscreen-chevron`, `d-stale-tail`, `d-footprint-imagery` and
  `d-grid-imagery` (`191bbac`, `b9dcd5e`), and `c-layers-truth` and `c-alerts-custody` (`9cf9e88`).
  The captures are git-ignored.
- **The four pass checks** (§1; the M1.5d release note gives each with its evidence). Readability
  passes: the first audit, at `ac82d31`, failed rules 7 and 8, both fixed (the yield and rule 8,
  above); the re-audit, at `aededa9`, passed all nine rules and the five added checks, with four minor
  findings recorded as limits. **The five-second test is not met:** three fresh visitors each answered
  five of six, each missing a different "where". OD42 1 fixed the first visit's miss and OD43 1 the
  second's; the third visitor read the swarm from its search groups and skipped Northwest spur, whose
  four inside held custody. The area emphasis goes to M2's coverage layer (§6's Picture row), and M2's
  review takes up what the key's "where" counts. The cold visitors' routed items passed at all three
  visits. The design review passed: every trait at its target, every partial naming its deferred piece
  and milestone, and §4.13 clean.

## Appendix A. Console traits and M1.5's targets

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
